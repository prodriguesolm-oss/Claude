from datetime import date

from life11.dias_uteis import dias_uteis_entre, eh_dia_util


def test_feriados_anbima():
    assert not eh_dia_util(date(2026, 12, 25))   # Natal
    assert not eh_dia_util(date(2026, 2, 16))    # Carnaval
    assert not eh_dia_util(date(2026, 6, 4))     # Corpus Christi
    assert eh_dia_util(date(2026, 12, 24))       # véspera de Natal é dia útil ANBIMA
    assert eh_dia_util(date(2026, 12, 31))
    assert not eh_dia_util(date(2026, 12, 19))   # sábado


def test_contagem():
    assert dias_uteis_entre(date(2026, 12, 17), date(2026, 12, 18)) == 1
    assert dias_uteis_entre(date(2026, 12, 18), date(2026, 12, 21)) == 1   # sexta -> segunda
    assert dias_uteis_entre(date(2026, 12, 18), date(2026, 12, 18)) == 0
    # 23/12 -> 05/01: 24, 28, 29, 30, 31, 04, 05 (25/12 e 01/01 são feriados)
    assert dias_uteis_entre(date(2026, 12, 23), date(2027, 1, 5)) == 7
