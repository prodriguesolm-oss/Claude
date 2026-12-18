"""Leitura da planilha de cotas enviada pelo administrador (aba "Diário")."""
from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from decimal import Decimal
from pathlib import Path

from .numeros import para_decimal

_DATA_BR = re.compile(r"^\s*(\d{1,2})/(\d{1,2})/(\d{4})\s*$")
_DATA_ISO = re.compile(r"^\s*(\d{4})-(\d{2})-(\d{2})")


class ErroPlanilhaPrecos(Exception):
    pass


@dataclass
class PrecosPlanilha:
    valores: dict[date, Decimal]
    aba: str
    avisos: list[str] = field(default_factory=list)

    @property
    def ultima_data(self) -> date | None:
        return max(self.valores) if self.valores else None


def _normalizar(texto: str) -> str:
    sem_acento = unicodedata.normalize("NFKD", texto).encode("ascii", "ignore").decode()
    return sem_acento.strip().lower()


def para_data(valor) -> date | None:
    if valor is None:
        return None
    if isinstance(valor, datetime):
        return valor.date()
    if isinstance(valor, date):
        return valor
    if isinstance(valor, (int, float)) and not isinstance(valor, bool):
        if 20000 < valor < 80000:  # número serial do Excel
            return date(1899, 12, 30) + timedelta(days=int(valor))
        return None
    texto = str(valor)
    m = _DATA_BR.match(texto)
    if m:
        d, mth, a = map(int, m.groups())
        try:
            return date(a, mth, d)
        except ValueError:
            return None
    m = _DATA_ISO.match(texto)
    if m:
        a, mth, d = map(int, m.groups())
        try:
            return date(a, mth, d)
        except ValueError:
            return None
    return None


def _indice_coluna(letra: str) -> int:
    n = 0
    for ch in letra.strip().upper():
        n = n * 26 + (ord(ch) - 64)
    return n - 1


def _linhas_xlsx(caminho: Path, aba_desejada: str, avisos: list[str]):
    import openpyxl

    wb = openpyxl.load_workbook(caminho, read_only=True, data_only=True)
    try:
        alvo = _normalizar(aba_desejada)
        ws = next((s for s in wb.worksheets if _normalizar(s.title) == alvo), None)
        if ws is None:
            ws = wb.worksheets[0]
            avisos.append(f"Aba '{aba_desejada}' não encontrada; usei a primeira aba ('{ws.title}').")
        return ws.title, [list(r) for r in ws.iter_rows(values_only=True)]
    finally:
        wb.close()


def _linhas_xls(caminho: Path, aba_desejada: str, avisos: list[str]):
    try:
        import xlrd
    except ImportError:
        raise ErroPlanilhaPrecos(
            "A planilha veio em formato .xls antigo; instale o pacote 'xlrd' (pip install xlrd)."
        ) from None
    wb = xlrd.open_workbook(str(caminho))
    alvo = _normalizar(aba_desejada)
    sh = next((s for s in wb.sheets() if _normalizar(s.name) == alvo), None)
    if sh is None:
        sh = wb.sheet_by_index(0)
        avisos.append(f"Aba '{aba_desejada}' não encontrada; usei a primeira aba ('{sh.name}').")
    linhas = []
    for i in range(sh.nrows):
        linha = []
        for c in sh.row(i):
            if c.ctype == xlrd.XL_CELL_DATE:
                linha.append(xlrd.xldate.xldate_as_datetime(c.value, wb.datemode))
            else:
                linha.append(c.value)
        linhas.append(linha)
    return sh.name, linhas


def ler_precos(caminho: Path | str, aba: str = "Diário", coluna_data: str = "A",
               coluna_cota: str = "B") -> PrecosPlanilha:
    caminho = Path(caminho)
    avisos: list[str] = []
    if caminho.suffix.lower() == ".xls":
        nome_aba, linhas = _linhas_xls(caminho, aba, avisos)
    else:
        nome_aba, linhas = _linhas_xlsx(caminho, aba, avisos)

    i_data, i_cota = _indice_coluna(coluna_data), _indice_coluna(coluna_cota)
    valores: dict[date, Decimal] = {}
    for linha in linhas:
        if len(linha) <= max(i_data, i_cota):
            continue
        d = para_data(linha[i_data])
        v = para_decimal(linha[i_cota])
        if d is None or v is None:
            continue  # cabeçalho, linha em branco, total etc.
        if v <= 0:
            avisos.append(f"Cota não positiva ignorada em {d:%d/%m/%Y}: {v}")
            continue
        if d in valores and valores[d] != v:
            avisos.append(f"Data repetida na planilha: {d:%d/%m/%Y} (usei o último valor)")
        valores[d] = v
    if not valores:
        raise ErroPlanilhaPrecos(
            f"Nenhuma cota válida na aba '{nome_aba}' (coluna {coluna_data} = data, {coluna_cota} = cota)."
        )
    return PrecosPlanilha(valores=dict(sorted(valores.items())), aba=nome_aba, avisos=avisos)
