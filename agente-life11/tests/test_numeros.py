from decimal import Decimal

from life11.numeros import casas_decimais, detectar_separador, formatar, iguais, para_decimal


def test_para_decimal_formatos():
    assert para_decimal("98,123456") == Decimal("98.123456")
    assert para_decimal("1.234,56") == Decimal("1234.56")
    assert para_decimal("1,234.56") == Decimal("1234.56")
    assert para_decimal("98.123456") == Decimal("98.123456")
    assert para_decimal("1.234", ",") == Decimal("1234")
    assert para_decimal(98.12345678) == Decimal("98.12345678")
    for vazio in ("nd", "ND", "", "-", None, "n/d"):
        assert para_decimal(vazio) is None


def test_detectar_separador():
    assert detectar_separador(["nd", "101,234567"]) == ","
    assert detectar_separador(["nd", "101.234567"]) == "."
    assert detectar_separador(["nd", ""]) == "."


def test_formatar():
    assert formatar(Decimal("98.12345678"), ",") == "98,12345678"
    assert formatar(Decimal("98.10"), ".") == "98.1"
    assert formatar(Decimal("98.123456789"), ",", 6) == "98,123457"
    assert formatar(Decimal("100"), ",") == "100"


def test_iguais_tolera_arredondamento_da_tela():
    assert casas_decimais("98,123457") == 6
    assert iguais(Decimal("98.12345678"), Decimal("98.123457"), "98,123457")
    assert not iguais(Decimal("98.12355678"), Decimal("98.123457"), "98,123457")
