"""Dados de teste: planilha de cotas no formato do administrador."""
from datetime import date, timedelta

import openpyxl


def criar_planilha_precos(caminho, valores: dict, aba="Diário", titulo=True):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = aba
    if titulo:
        ws.append(["COTA FII LIFE"])
        ws.append([])
    ws.append(["DATA", "COTA", "PL"])
    for d, v in sorted(valores.items()):
        ws.append([d, v, v * 1_000_000])
    wb.create_sheet("Mensal").append(["outra aba"])
    wb.save(caminho)
    return caminho


def cotas_dezembro(ate: date = date(2026, 12, 16)):
    """Cotas diárias (dias corridos) de 01/12 até `ate`."""
    valores, d, v = {}, date(2026, 12, 1), 101.0
    while d <= ate:
        valores[d] = round(v, 8)
        v += 0.0123456
        d += timedelta(days=1)
    return valores
