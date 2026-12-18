from datetime import date
from decimal import Decimal

import openpyxl

from life11.planilha_precos import ler_precos, para_data

from fabrica import cotas_dezembro, criar_planilha_precos


def test_le_aba_diario(tmp_path):
    caminho = criar_planilha_precos(tmp_path / "cota.xlsx", cotas_dezembro())
    precos = ler_precos(caminho)
    assert precos.aba == "Diário"
    assert precos.ultima_data == date(2026, 12, 16)
    assert len(precos.valores) == 16
    assert precos.valores[date(2026, 12, 1)] == Decimal("101.0")
    assert not precos.avisos


def test_datas_em_texto_e_virgula(tmp_path):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Diario"
    ws.append(["Data", "COTA"])
    ws.append(["15/12/2026", "101,12345678"])
    ws.append(["16/12/2026", "101,22345678"])
    ws.append(["Total", None])
    wb.save(tmp_path / "c.xlsx")
    precos = ler_precos(tmp_path / "c.xlsx", aba="Diário")
    assert precos.valores == {
        date(2026, 12, 15): Decimal("101.12345678"),
        date(2026, 12, 16): Decimal("101.22345678"),
    }


def test_aba_inexistente_usa_primeira_com_aviso(tmp_path):
    caminho = criar_planilha_precos(tmp_path / "c.xlsx", cotas_dezembro(), aba="Cotas")
    precos = ler_precos(caminho)
    assert precos.avisos and "Diário" in precos.avisos[0]


def test_para_data():
    assert para_data("05/01/2027") == date(2027, 1, 5)
    assert para_data("2027-01-05") == date(2027, 1, 5)
    assert para_data(46374) == date(2026, 12, 18)
    assert para_data("COTA") is None
