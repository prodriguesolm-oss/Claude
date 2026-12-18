import os

import pytest

from life11.rotinas import ErroRotinas, localizar_linha

ROTINA = "IMPORTAÇÕES - CMD - Precificação LIFE11 (Administrador)"


def _coluna():
    """Coluna B no mesmo formato da aba 'Rotinas Semanais'."""
    col = [None, "SEGUNDA-FEIRA", "Descrição", "VERIFICAÇÕES - SG", "CONFIRMAÇÕES - API XP",
           "GERAÇÃO DE ORDENS", ROTINA, "IMPORTAÇÕES - CMD - Bloomberg", None]
    for dia in ["TERÇA-FEIRA", "QUARTA-FEIRA", "QUINTA-FEIRA", "SEXTA-FEIRA"]:
        col += [dia, "Descrição", "VERIFICAÇÕES - SG", ROTINA, "IMPORTAÇÕES - CMD - Bloomberg", None]
    return col


def test_localiza_bloco_de_cada_dia():
    col = _coluna()
    assert localizar_linha(col, 0, "Precificação LIFE11") == 7
    linhas = [localizar_linha(col, d, "precificacao life11") for d in range(5)]
    assert linhas == [7, 13, 19, 25, 31]
    for n in linhas:
        assert col[n - 1] == ROTINA


def test_fim_de_semana_e_rotina_ausente():
    with pytest.raises(ErroRotinas):
        localizar_linha(_coluna(), 5, "Precificação LIFE11")
    with pytest.raises(ErroRotinas):
        localizar_linha(_coluna(), 0, "Rotina que não existe")


@pytest.mark.skipif(not os.environ.get("LIFE11_ROTINAS_XLSX"), reason="planilha real não informada")
def test_planilha_real():
    import openpyxl

    wb = openpyxl.load_workbook(os.environ["LIFE11_ROTINAS_XLSX"], data_only=True)
    ws = wb["Rotinas Semanais"]
    col = [ws.cell(row=r, column=2).value for r in range(1, ws.max_row + 1)]
    linhas = [localizar_linha(col, d, "Precificação LIFE11") for d in range(5)]
    assert linhas == [7, 27, 47, 67, 87]
