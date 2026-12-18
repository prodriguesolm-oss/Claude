"""Microsoft 365 pela API Graph (modo nuvem): busca do e-mail e envio de mensagens.

Autenticação de aplicativo (client credentials). O segredo do aplicativo NUNCA
fica no código nem em variável de ambiente na nuvem: ele é guardado como
"network secret" do ambiente e o proxy da nuvem o injeta (HTTP Basic,
client_id:segredo) nas chamadas a login.microsoftonline.com. Para testes no
próprio computador, a variável LIFE11_GRAPH_SEGREDO também é aceita.
"""
from __future__ import annotations

import base64
import os
import re
import time
import unicodedata
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote
from zoneinfo import ZoneInfo

import requests

from .config import ConfigEmail, ConfigGraph
from .outlook import EmailPrecos

LIMITE_ANEXOS_BYTES = 2_500_000  # sendMail aceita até ~3 MB de anexos na mesma chamada


class ErroGraph(Exception):
    pass


def _norm(t: str) -> str:
    return unicodedata.normalize("NFKD", t or "").encode("ascii", "ignore").decode().lower()


class ClienteGraph:
    def __init__(self, cfg: ConfigGraph, log, fuso: str = "America/Sao_Paulo"):
        self.cfg = cfg
        self.log = log
        self.fuso = ZoneInfo(fuso)
        self._token: str | None = None
        self._expira = 0.0
        self.sessao = requests.Session()

    # ------------------------------------------------------------ autenticação
    def token(self) -> str:
        if self._token and time.monotonic() < self._expira - 60:
            return self._token
        url = f"{self.cfg.url_login}/{self.cfg.tenant_id}/oauth2/v2.0/token"
        dados = {
            "client_id": self.cfg.client_id,
            "scope": "https://graph.microsoft.com/.default",
            "grant_type": "client_credentials",
        }
        segredo = os.environ.get("LIFE11_GRAPH_SEGREDO")
        if segredo:
            dados["client_secret"] = segredo
        r = self.sessao.post(url, data=dados, timeout=60)
        if r.status_code != 200:
            detalhe = ""
            try:
                detalhe = r.json().get("error_description", "").splitlines()[0]
            except Exception:
                pass
            if r.status_code in (400, 401) and "client" in detalhe.lower():
                detalhe += (" — confira o segredo do aplicativo salvo no ambiente da nuvem "
                            "(host login.microsoftonline.com) e se ele não expirou")
            raise ErroGraph(f"Microsoft recusou o login do aplicativo (HTTP {r.status_code}): {detalhe}")
        corpo = r.json()
        self._token = corpo["access_token"]
        self._expira = time.monotonic() + int(corpo.get("expires_in", 3599))
        return self._token

    def _pedir(self, metodo: str, caminho: str, **kw) -> requests.Response:
        url = caminho if caminho.startswith("http") else self.cfg.url_graph + caminho
        for tentativa in range(4):
            r = self.sessao.request(metodo, url, headers={"Authorization": f"Bearer {self.token()}"},
                                    timeout=120, **kw)
            if r.status_code in (429, 503, 504) and tentativa < 3:
                espera = int(r.headers.get("Retry-After", 5 * (tentativa + 1)))
                self.log.warning("Graph pediu para aguardar %ss (HTTP %s)", espera, r.status_code)
                time.sleep(min(espera, 60))
                continue
            if r.status_code >= 400:
                try:
                    erro = r.json().get("error", {})
                    msg = f"{erro.get('code')}: {erro.get('message')}"
                except Exception:
                    msg = r.text[:300]
                if r.status_code == 403:
                    msg += " — o aplicativo não tem permissão para esta caixa/ação (ver pedido à TI no README)"
                raise ErroGraph(f"{metodo} {caminho.split('?')[0]} -> HTTP {r.status_code}: {msg}")
            return r
        raise ErroGraph(f"{metodo} {caminho.split('?')[0]}: Graph indisponível")

    def _caixa(self) -> str:
        return "/users/" + quote(self.cfg.caixa)

    # ------------------------------------------------------------ e-mail
    def buscar_email_mais_recente(self, cfg: ConfigEmail, pasta_destino: Path) -> EmailPrecos | None:
        remetente = cfg.remetente.strip().lower()
        assunto = _norm(cfg.assunto_contem)
        extensoes = tuple(e.lower() for e in cfg.extensoes)
        desde = (datetime.now(timezone.utc) - timedelta(days=cfg.dias_busca)).strftime("%Y-%m-%dT%H:%M:%SZ")
        # $orderby exige que a mesma propriedade venha primeiro no $filter.
        filtro = (f"receivedDateTime ge {desde} and "
                  f"from/emailAddress/address eq '{remetente.replace(chr(39), '')}'")
        url = (f"{self._caixa()}/messages?$filter={quote(filtro)}"
               f"&$orderby=receivedDateTime desc&$top=50"
               f"&$select=id,subject,receivedDateTime,from,hasAttachments")
        while url:
            pagina = self._pedir("GET", url).json()
            for msg in pagina.get("value", []):
                if not msg.get("hasAttachments") or assunto not in _norm(msg.get("subject")):
                    continue
                anexos = self._pedir(
                    "GET", f"{self._caixa()}/messages/{msg['id']}/attachments?$select=id,name,size"
                ).json().get("value", [])
                anexo = next((a for a in anexos if a.get("name", "").lower().endswith(extensoes)), None)
                if anexo is None:
                    continue
                conteudo = self._pedir(
                    "GET", f"{self._caixa()}/messages/{msg['id']}/attachments/{anexo['id']}/$value"
                ).content
                recebido = (datetime.fromisoformat(msg["receivedDateTime"].replace("Z", "+00:00"))
                            .astimezone(self.fuso).replace(tzinfo=None))
                pasta_destino.mkdir(parents=True, exist_ok=True)
                nome = re.sub(r'[<>:"/\\|?*]', "_", anexo["name"])
                destino = pasta_destino / f"{recebido:%Y%m%d_%H%M%S}_{nome}"
                destino.write_bytes(conteudo)
                self.log.info("E-mail encontrado: '%s' recebido em %s; anexo salvo em %s",
                              msg.get("subject"), recebido, destino)
                return EmailPrecos(
                    assunto=msg.get("subject", ""),
                    recebido_em=recebido,
                    remetente=msg.get("from", {}).get("emailAddress", {}).get("address", ""),
                    nome_anexo=anexo["name"],
                    caminho_anexo=destino,
                )
            url = pagina.get("@odata.nextLink")
        return None

    def enviar_email(self, destinatarios: list[str], assunto: str, corpo: str, anexos=()) -> None:
        anexos_json, total = [], 0
        for caminho in anexos:
            p = Path(caminho) if caminho else None
            if not p or not p.exists():
                continue
            dados = p.read_bytes()
            if total + len(dados) > LIMITE_ANEXOS_BYTES:
                self.log.warning("Anexo %s não enviado (tamanho)", p.name)
                continue
            total += len(dados)
            anexos_json.append({
                "@odata.type": "#microsoft.graph.fileAttachment",
                "name": p.name,
                "contentBytes": base64.b64encode(dados).decode(),
            })
        para = destinatarios or [self.cfg.caixa]
        mensagem = {
            "subject": assunto,
            "body": {"contentType": "Text", "content": corpo},
            "toRecipients": [{"emailAddress": {"address": a}} for a in para],
        }
        if anexos_json:
            mensagem["attachments"] = anexos_json
        self._pedir("POST", f"{self._caixa()}/sendMail", json={"message": mensagem, "saveToSentItems": True})


def linha_marcacao(hoje, ok: bool, observacao) -> str:
    """Linha que o script do Excel (Office Script) lê para marcar a planilha de rotinas."""
    if hasattr(observacao, "strftime"):
        obs = observacao.strftime("%d/%m/%Y")
    else:
        obs = " ".join(str(observacao or "").split()).replace("|", "/")
    return f"LIFE11|data={hoje:%Y-%m-%d}|status={'OK' if ok else 'FALHA'}|obs={obs}|fim"


class MarcacaoPorEmail:
    """Modo nuvem: pede ao fluxo do Power Automate para marcar a planilha de rotinas.

    A edição de células do Excel pelo Graph não aceita login de aplicativo, então
    quem edita é um fluxo do Power Automate (com a conta do usuário), disparado
    por este e-mail, rodando o Office Script `scripts/office-script-marcar-rotina.ts`.
    """

    def __init__(self, cliente: ClienteGraph, cfg: ConfigGraph, log):
        self.cliente = cliente
        self.cfg = cfg
        self.log = log

    def marcar(self, hoje, ok: bool, observacao) -> str:
        linha = linha_marcacao(hoje, ok, observacao)
        corpo = (f"{linha}\n\nMensagem automática do agente LIFE11 para o fluxo do Power Automate "
                 "marcar a planilha de rotinas. Pode ser apagada.")
        self.cliente.enviar_email([self.cfg.caixa], f"{self.cfg.assunto_marcacao} {hoje:%d/%m/%Y}", corpo)
        self.log.info("Pedido de marcação enviado ao Power Automate: %s", linha)
        return "pedido enviado ao Power Automate (" + linha + ")"
