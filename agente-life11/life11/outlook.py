"""Acesso ao Outlook da área de trabalho (Windows, via automação COM).

- busca o e-mail mais recente do administrador com a planilha de cotas;
- envia os avisos do agente.
"""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from datetime import datetime, timedelta
from pathlib import Path

from .config import ConfigEmail

OL_MAIL_ITEM = 43  # MailItem.Class
OL_PASTA_DE_EMAIL = 0  # Folder.DefaultItemType de pastas de e-mail


@dataclass
class EmailPrecos:
    assunto: str
    recebido_em: datetime
    remetente: str
    nome_anexo: str
    caminho_anexo: Path


def _norm(t: str) -> str:
    return unicodedata.normalize("NFKD", t or "").encode("ascii", "ignore").decode().lower()


def _naive(dt) -> datetime:
    return datetime(dt.year, dt.month, dt.day, dt.hour, dt.minute, dt.second)


def _pastas(raiz):
    pilha = [raiz]
    while pilha:
        pasta = pilha.pop()
        yield pasta
        try:
            subs = pasta.Folders
            pilha.extend(subs.Item(i) for i in range(1, subs.Count + 1))
        except Exception:
            continue


def _endereco_remetente(item) -> str:
    try:
        if item.SenderEmailType == "EX":
            return item.Sender.GetExchangeUser().PrimarySmtpAddress or ""
    except Exception:
        pass
    return item.SenderEmailAddress or ""


def _outlook():
    import pythoncom
    import win32com.client as win32

    pythoncom.CoInitialize()
    app = win32.Dispatch("Outlook.Application")
    return app, app.GetNamespace("MAPI")


def buscar_email_mais_recente(cfg: ConfigEmail, pasta_destino: Path, log) -> EmailPrecos | None:
    """Procura em todas as pastas da caixa principal (como a busca do Outlook)."""
    _, ns = _outlook()
    remetente = cfg.remetente.strip().lower()
    assunto = _norm(cfg.assunto_contem)
    extensoes = tuple(e.lower() for e in cfg.extensoes)
    corte = datetime.now() - timedelta(days=cfg.dias_busca)
    filtro = f"@SQL=\"urn:schemas:httpmail:fromemail\" LIKE '%{remetente.replace(chr(39), '')}%'"

    melhor = None  # (recebido_em, item, anexo)
    raiz = ns.DefaultStore.GetRootFolder()
    for pasta in _pastas(raiz):
        try:
            if pasta.DefaultItemType != OL_PASTA_DE_EMAIL:
                continue
            itens = pasta.Items
            try:
                itens = itens.Restrict(filtro)
            except Exception:
                pass  # sem o filtro, a verificação abaixo continua valendo
            itens.Sort("[ReceivedTime]", True)
        except Exception:
            continue
        for item in itens:
            try:
                if item.Class != OL_MAIL_ITEM:
                    continue
                recebido = _naive(item.ReceivedTime)
                if recebido < corte:
                    break  # ordenado do mais novo para o mais antigo
                if _endereco_remetente(item).strip().lower() != remetente:
                    continue
                if assunto not in _norm(item.Subject):
                    continue
                anexo = next(
                    (item.Attachments.Item(i) for i in range(1, item.Attachments.Count + 1)
                     if item.Attachments.Item(i).FileName.lower().endswith(extensoes)),
                    None,
                )
                if anexo is None:
                    continue
                if melhor is None or recebido > melhor[0]:
                    melhor = (recebido, item, anexo)
                break  # o mais recente desta pasta já foi encontrado
            except Exception as e:  # item corrompido, sem permissão etc.
                log.debug("Item ignorado na pasta %s: %s", getattr(pasta, "Name", "?"), e)
                continue

    if melhor is None:
        return None
    recebido, item, anexo = melhor
    pasta_destino.mkdir(parents=True, exist_ok=True)
    nome_seguro = re.sub(r'[<>:"/\\|?*]', "_", anexo.FileName)
    destino = pasta_destino / f"{recebido:%Y%m%d_%H%M%S}_{nome_seguro}"
    anexo.SaveAsFile(str(destino))
    log.info("E-mail encontrado: '%s' recebido em %s; anexo salvo em %s", item.Subject, recebido, destino)
    return EmailPrecos(
        assunto=item.Subject,
        recebido_em=recebido,
        remetente=_endereco_remetente(item),
        nome_anexo=anexo.FileName,
        caminho_anexo=destino,
    )


def _meu_endereco(ns) -> str:
    try:
        return ns.CurrentUser.AddressEntry.GetExchangeUser().PrimarySmtpAddress
    except Exception:
        return ns.Accounts.Item(1).SmtpAddress


def enviar_email(destinatarios: list[str], assunto: str, corpo: str, anexos=()) -> None:
    app, ns = _outlook()
    msg = app.CreateItem(0)
    msg.To = "; ".join(destinatarios) if destinatarios else _meu_endereco(ns)
    msg.Subject = assunto
    msg.Body = corpo
    for a in anexos:
        if a and Path(a).exists():
            msg.Attachments.Add(str(a))
    msg.Send()
