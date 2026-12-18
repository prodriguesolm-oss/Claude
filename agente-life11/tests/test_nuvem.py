"""Modo nuvem: configuração por variáveis de ambiente e cliente do Microsoft Graph (com servidor falso)."""
import json
import logging
import threading
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, unquote, urlsplit

import pytest

from life11 import config as config_mod
from life11.config import ConfigEmail, ConfigGraph
from life11.graph import ClienteGraph, MarcacaoPorEmail, linha_marcacao
from life11.planilha_precos import ler_precos

from fabrica import cotas_dezembro, criar_planilha_precos

LOG = logging.getLogger("teste")
CAIXA = "pessoa@empresa.com"


def test_config_so_por_variaveis_de_ambiente(tmp_path):
    amb = {
        "LIFE11__GERAL__MODO": "nuvem",
        "LIFE11__EMAIL__REMETENTE": "adm@exemplo.com",
        "LIFE11__EMAIL__DIAS_BUSCA": "15",
        "LIFE11__CMD__URL_SERIE": "https://cmd.exemplo/serie",
        "LIFE11__CMD__HEADLESS": "true",
        "LIFE11__GRAPH__TENANT_ID": "t", "LIFE11__GRAPH__CLIENT_ID": "c", "LIFE11__GRAPH__CAIXA": CAIXA,
        "LIFE11__REGRAS__VARIACAO_MAXIMA_PCT": "4,5",
        "LIFE11__NOTIFICACAO__DESTINATARIOS": "a@x.com; b@x.com",
    }
    cfg = config_mod.carregar(tmp_path / "nao_existe.toml", ambiente=amb)
    assert cfg.nuvem and cfg.email.dias_busca == 15 and cfg.cmd.headless is True
    assert cfg.regras.variacao_maxima_pct == 4.5
    assert cfg.notificacao.destinatarios == ["a@x.com", "b@x.com"]
    assert cfg.rotinas.caminho == ""          # não exigido na nuvem


def test_config_nuvem_exige_dados_do_graph(tmp_path):
    amb = {"LIFE11__GERAL__MODO": "nuvem", "LIFE11__EMAIL__REMETENTE": "a@b.c",
           "LIFE11__CMD__URL_SERIE": "https://x"}
    with pytest.raises(config_mod.ErroConfig, match="LIFE11__GRAPH__TENANT_ID"):
        config_mod.carregar(tmp_path / "x.toml", ambiente=amb)
    with pytest.raises(config_mod.ErroConfig, match="não reconhecida"):
        config_mod.carregar(tmp_path / "x.toml", ambiente={**amb, "LIFE11__CMD__INEXISTENTE": "1"})


def test_linha_marcacao():
    assert linha_marcacao(date(2026, 12, 18), True, date(2026, 12, 16)) == \
        "LIFE11|data=2026-12-18|status=OK|obs=16/12/2026|fim"
    assert linha_marcacao(date(2026, 12, 18), False, "Atraso: a | b\nc") == \
        "LIFE11|data=2026-12-18|status=FALHA|obs=Atraso: a / b c|fim"


class GraphFalso:
    def __init__(self, xlsx: bytes):
        self.xlsx = xlsx
        self.enviados = []
        self.tokens = 0

    def iniciar(self):
        estado = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def _json(self, obj, codigo=200):
                dados = json.dumps(obj).encode()
                self.send_response(codigo)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(dados)))
                self.end_headers()
                self.wfile.write(dados)

            def _autorizado(self):
                return self.headers.get("Authorization") == "Bearer tok"

            def do_POST(self):
                corpo = self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode()
                if self.path.endswith("/oauth2/v2.0/token"):
                    form = {k: v[0] for k, v in parse_qs(corpo).items()}
                    assert form["grant_type"] == "client_credentials" and form["client_id"] == "cli"
                    estado.tokens += 1
                    return self._json({"access_token": "tok", "expires_in": 3600})
                if self.path.endswith("/sendMail") and self._autorizado():
                    estado.enviados.append(json.loads(corpo))
                    self.send_response(202)
                    self.end_headers()
                    return
                self._json({"error": {"code": "x", "message": "y"}}, 403)

            def do_GET(self):
                if not self._autorizado():
                    return self._json({"error": {"code": "InvalidAuthenticationToken", "message": "x"}}, 401)
                caminho = unquote(urlsplit(self.path).path)
                q = parse_qs(urlsplit(self.path).query)
                if caminho == f"/v1.0/users/{CAIXA}/messages":
                    assert q["$filter"][0].startswith("receivedDateTime ge ")
                    assert "from/emailAddress/address eq 'adm@exemplo.com'" in q["$filter"][0]
                    return self._json({"value": [
                        {"id": "m3", "subject": "RE: outro assunto", "hasAttachments": True,
                         "receivedDateTime": "2026-12-17T22:00:00Z"},
                        {"id": "m2", "subject": "COTA FII LIFE – 16/12/2026", "hasAttachments": True,
                         "receivedDateTime": "2026-12-17T21:05:00Z",
                         "from": {"emailAddress": {"address": "adm@exemplo.com"}}},
                        {"id": "m1", "subject": "COTA FII LIFE – 15/12/2026", "hasAttachments": True,
                         "receivedDateTime": "2026-12-16T21:05:00Z"},
                    ]})
                if caminho == f"/v1.0/users/{CAIXA}/messages/m2/attachments":
                    return self._json({"value": [{"id": "a0", "name": "logo.png"},
                                                 {"id": "a1", "name": "COTA LIFE.xlsx"}]})
                if caminho == f"/v1.0/users/{CAIXA}/messages/m2/attachments/a1/$value":
                    self.send_response(200)
                    self.send_header("Content-Length", str(len(estado.xlsx)))
                    self.end_headers()
                    self.wfile.write(estado.xlsx)
                    return
                self._json({"error": {"code": "NotFound", "message": caminho}}, 404)

        self.servidor = ThreadingHTTPServer(("127.0.0.1", 0), H)
        threading.Thread(target=self.servidor.serve_forever, daemon=True).start()
        return f"http://127.0.0.1:{self.servidor.server_address[1]}"


@pytest.fixture
def graph(tmp_path):
    xlsx = criar_planilha_precos(tmp_path / "c.xlsx", cotas_dezembro()).read_bytes()
    falso = GraphFalso(xlsx)
    base = falso.iniciar()
    cfg = ConfigGraph(tenant_id="ten", client_id="cli", caixa=CAIXA, url_login=base, url_graph=base + "/v1.0")
    yield falso, ClienteGraph(cfg, LOG), cfg
    falso.servidor.shutdown()


def test_busca_email_mais_recente_e_baixa_anexo(graph, tmp_path):
    falso, cliente, _ = graph
    email = cliente.buscar_email_mais_recente(ConfigEmail(remetente="adm@exemplo.com"), tmp_path / "anexos")
    assert email.assunto == "COTA FII LIFE – 16/12/2026"
    assert email.nome_anexo == "COTA LIFE.xlsx"
    assert email.recebido_em.hour == 18          # 21:05 UTC = 18:05 em São Paulo
    assert ler_precos(email.caminho_anexo).ultima_data == date(2026, 12, 16)
    assert falso.tokens == 1                     # token reaproveitado entre chamadas


def test_envio_e_marcacao(graph, tmp_path):
    falso, cliente, cfg = graph
    log = tmp_path / "agente.log"
    log.write_text("linha de log")
    cliente.enviar_email([], "[Agente LIFE11] ✖ teste", "corpo", [log])
    MarcacaoPorEmail(cliente, cfg, LOG).marcar(date(2026, 12, 18), True, date(2026, 12, 16))
    aviso, marcacao = falso.enviados
    assert aviso["message"]["toRecipients"] == [{"emailAddress": {"address": CAIXA}}]
    assert aviso["message"]["attachments"][0]["name"] == "agente.log"
    assert marcacao["message"]["subject"] == "[Agente LIFE11] MARCAR ROTINA 18/12/2026"
    assert marcacao["message"]["body"]["content"].startswith("LIFE11|data=2026-12-18|status=OK|obs=16/12/2026|fim")
