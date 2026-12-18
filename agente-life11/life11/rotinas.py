"""Marcação da rotina na planilha de Rotinas (Excel, via automação COM no Windows).

A planilha fica no SharePoint e é editada por várias pessoas; por isso ela é
alterada pelo próprio Excel (que mantém formatação, validações e coautoria),
e não por bibliotecas que regravam o arquivo inteiro.
"""
from __future__ import annotations

import os
import re
import unicodedata
from datetime import date
from pathlib import Path
from urllib.parse import unquote

from .config import ConfigRotinas

DIAS_SEMANA = ["SEGUNDA FEIRA", "TERCA FEIRA", "QUARTA FEIRA", "QUINTA FEIRA", "SEXTA FEIRA"]


class ErroRotinas(Exception):
    pass


def normalizar(texto) -> str:
    if texto is None:
        return ""
    t = unicodedata.normalize("NFKD", str(texto)).encode("ascii", "ignore").decode()
    t = re.sub(r"[-\u2013\u2014_]", " ", t)
    return re.sub(r"\s+", " ", t).strip().upper()


def localizar_linha(valores_coluna: list, dia_semana: int, texto_rotina: str) -> int:
    """Número da linha (1 = primeira) da rotina no bloco do dia da semana.

    `valores_coluna` são os textos da coluna de descrição, de cima para baixo.
    A planilha tem um bloco por dia ("SEGUNDA-FEIRA", "TERÇA-FEIRA", ...) e,
    dentro de cada bloco, uma linha por rotina.
    """
    if dia_semana > 4:
        raise ErroRotinas("Hoje é fim de semana: a planilha só tem blocos de segunda a sexta.")
    textos = [normalizar(v) for v in valores_coluna]
    cabecalhos = {i: t for i, t in enumerate(textos) if t in DIAS_SEMANA}
    alvo_dia = DIAS_SEMANA[dia_semana]
    inicio = next((i for i, t in cabecalhos.items() if t == alvo_dia), None)
    if inicio is None:
        raise ErroRotinas(f"Não achei o bloco '{alvo_dia}' na planilha de rotinas.")
    fim = min((i for i in cabecalhos if i > inicio), default=len(textos))
    alvo = normalizar(texto_rotina)
    for i in range(inicio + 1, fim):
        if alvo in textos[i]:
            return i + 1
    raise ErroRotinas(f"Não achei a rotina '{texto_rotina}' no bloco '{alvo_dia}'.")


_PASTAS_IGNORADAS = {"appdata", "node_modules", ".venv", "venv", "$recycle.bin"}


def procurar_copia_sincronizada(nome_arquivo: str, raiz: Path | None = None, profundidade: int = 7) -> Path | None:
    """Procura a planilha nas pastas do SharePoint/OneDrive sincronizadas no computador."""
    raiz = Path(raiz or os.environ.get("USERPROFILE") or Path.home())
    alvo = nome_arquivo.lower()

    def andar(pasta: Path, nivel: int):
        try:
            itens = list(os.scandir(pasta))
        except OSError:
            return None
        for item in itens:
            if item.is_file() and item.name.lower() == alvo:
                return Path(item.path)
        if nivel >= profundidade:
            return None
        for item in itens:
            nome = item.name.lower()
            if item.is_dir(follow_symlinks=False) and not nome.startswith(".") and nome not in _PASTAS_IGNORADAS:
                achado = andar(Path(item.path), nivel + 1)
                if achado:
                    return achado
        return None

    return andar(raiz, 0)


def _serial_excel(d: date) -> int:
    return (d - date(1899, 12, 30)).days


def _mesmo_arquivo(nome_completo: str, caminho: str) -> bool:
    a = unquote(nome_completo).replace("\\", "/").rstrip("/").lower()
    b = unquote(caminho).replace("\\", "/").rstrip("/").lower()
    return a == b


class PlanilhaRotinasExcel:
    """Abre a planilha no Excel (ou usa a que já está aberta), marca e salva."""

    def __init__(self, cfg: ConfigRotinas, log):
        self.cfg = cfg
        self.log = log

    def marcar(self, hoje: date, ok: bool, observacao: date | str) -> str:
        import pythoncom
        import win32com.client as win32

        pythoncom.CoInitialize()
        excel, criado = None, False
        try:
            excel = win32.GetActiveObject("Excel.Application")
        except Exception:
            excel = win32.DispatchEx("Excel.Application")
            excel.Visible = False
            excel.DisplayAlerts = False
            criado = True

        try:
            wb, aberto_aqui = self._abrir(excel)
        except Exception:
            if criado:
                excel.Quit()
            raise
        try:
            if wb.ReadOnly:
                raise ErroRotinas(
                    "A planilha de rotinas abriu como somente leitura (bloqueada ou sem permissão)."
                )
            ws = self._aba(wb)
            c = self.cfg
            xl_up = -4162
            ultima = ws.Cells(ws.Rows.Count, c.coluna_descricao).End(xl_up).Row
            bruto = ws.Range(f"{c.coluna_descricao}1:{c.coluna_descricao}{ultima}").Value
            valores = [r[0] for r in bruto] if isinstance(bruto, tuple) else [bruto]
            linha = localizar_linha(valores, hoje.weekday(), c.texto_rotina)

            ws.Range(f"{c.coluna_status}{linha}").Value = c.simbolo_ok if ok else c.simbolo_falha
            cel = ws.Range(f"{c.coluna_obs}{linha}")
            if isinstance(observacao, date):
                cel.Value2 = _serial_excel(observacao)
                formato = str(cel.NumberFormat or "")
                if not any(ch in formato.lower() for ch in "dmy"):
                    cel.NumberFormat = "dd/mm/yyyy"
            else:
                cel.Value = str(observacao)
            wb.Save()
            ref = f"'{ws.Name}'!{c.coluna_status}{linha}:{c.coluna_obs}{linha}"
            self.log.info("Planilha de rotinas marcada em %s", ref)
            return ref
        finally:
            if aberto_aqui:
                wb.Close(SaveChanges=False)
            if criado and excel.Workbooks.Count == 0:
                excel.Quit()

    def _abrir(self, excel):
        alvo = self.cfg.caminho
        nome = unquote(alvo.replace("\\", "/").rstrip("/").split("/")[-1]).lower()
        por_nome = None
        for i in range(1, excel.Workbooks.Count + 1):
            wb = excel.Workbooks.Item(i)
            if _mesmo_arquivo(wb.FullName, alvo):
                self.log.info("Planilha de rotinas já estava aberta no Excel")
                return wb, False
            if wb.Name.lower() == nome:
                por_nome = wb
        if por_nome is not None:
            self.log.info("Usando a planilha de rotinas aberta no Excel (%s)", por_nome.FullName)
            return por_nome, False
        self.log.info("Abrindo a planilha de rotinas: %s", alvo)
        try:
            return excel.Workbooks.Open(alvo, UpdateLinks=0, ReadOnly=False), True
        except Exception as e:
            erro = e
        # Plano B: a cópia sincronizada do SharePoint no computador (OneDrive).
        nome_original = unquote(alvo.replace("\\", "/").rstrip("/").split("/")[-1])
        local = procurar_copia_sincronizada(nome_original)
        if local is not None:
            self.log.info("Abrindo a cópia sincronizada da planilha de rotinas: %s", local)
            try:
                return excel.Workbooks.Open(str(local), UpdateLinks=0, ReadOnly=False), True
            except Exception as e:
                erro = e
        raise ErroRotinas(
            f"Não consegui abrir a planilha de rotinas ({alvo}): {erro}. Abra a planilha no Excel, "
            "use Arquivo > Informações > Copiar caminho e cole em [rotinas] caminho no config.toml."
        ) from None

    def _aba(self, wb):
        alvo = normalizar(self.cfg.aba)
        primeira_visivel = None
        for i in range(1, wb.Worksheets.Count + 1):
            ws = wb.Worksheets.Item(i)
            if normalizar(ws.Name) == alvo:
                return ws
            if primeira_visivel is None and ws.Visible == -1:
                primeira_visivel = ws
        if primeira_visivel is None:
            raise ErroRotinas(f"Aba '{self.cfg.aba}' não encontrada na planilha de rotinas.")
        self.log.warning("Aba '%s' não encontrada; usando a primeira aba visível '%s'",
                         self.cfg.aba, primeira_visivel.Name)
        return primeira_visivel
