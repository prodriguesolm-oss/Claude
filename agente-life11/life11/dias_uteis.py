"""Calendário de dias úteis (feriados nacionais + Carnaval e Corpus Christi, como a ANBIMA)."""
from __future__ import annotations

from datetime import date, timedelta
from functools import lru_cache


@lru_cache(maxsize=None)
def _feriados(ano: int) -> frozenset[date]:
    try:
        import holidays
    except ImportError:  # sem o pacote: considera só fins de semana
        return frozenset()
    # Calendário da B3, menos 24/12 e 31/12 (fechamentos da bolsa que não são
    # feriados ANBIMA). O resultado: feriados nacionais + Carnaval + Corpus Christi.
    b3 = holidays.BVMF(years=ano)
    return frozenset(d for d in b3 if not (d.month == 12 and d.day in (24, 31)))


def eh_dia_util(d: date) -> bool:
    return d.weekday() < 5 and d not in _feriados(d.year)


def dias_uteis_entre(inicio: date, fim: date) -> int:
    """Dias úteis após `inicio` até `fim` (inclusive). Ex.: quinta -> sexta = 1."""
    if fim <= inicio:
        return 0
    n = 0
    d = inicio + timedelta(days=1)
    while d <= fim:
        if eh_dia_util(d):
            n += 1
        d += timedelta(days=1)
    return n
