"""Conversão de números entre texto (formato BR ou US) e Decimal."""
from __future__ import annotations

import re
from decimal import Decimal, InvalidOperation

_SO_NUMERO = re.compile(r"^[+-]?[\d.,]+$")


def detectar_separador(textos) -> str:
    """Retorna "," se algum valor da página usa vírgula decimal; senão ".".

    O CMD é um site brasileiro; se qualquer valor exibido tiver vírgula
    (ex.: "98,123456" ou "1.234,56"), a página usa vírgula como decimal.
    """
    for t in textos:
        if t and "," in t and _SO_NUMERO.match(t.strip().replace(" ", "")):
            return ","
    return "."


def para_decimal(valor, separador: str = "auto") -> Decimal | None:
    """Converte número (ou texto) em Decimal. "nd", vazio etc. viram None."""
    if valor is None:
        return None
    if isinstance(valor, bool):
        return None
    if isinstance(valor, Decimal):
        return valor
    if isinstance(valor, int):
        return Decimal(valor)
    if isinstance(valor, float):
        return Decimal(repr(valor))
    texto = str(valor).strip().replace("\xa0", "").replace(" ", "")
    if not texto or not _SO_NUMERO.match(texto):
        return None
    if separador == "auto":
        if "," in texto and "." in texto:
            separador = "," if texto.rfind(",") > texto.rfind(".") else "."
        elif "," in texto:
            separador = ","
        else:
            separador = "."
    if separador == ",":
        texto = texto.replace(".", "").replace(",", ".")
    else:
        texto = texto.replace(",", "")
    try:
        return Decimal(texto)
    except InvalidOperation:
        return None


def casas_decimais(texto: str | None) -> int | None:
    """Quantas casas decimais um valor exibido tem (para comparar com tolerância)."""
    if not texto:
        return None
    t = texto.strip()
    pos = max(t.rfind(","), t.rfind("."))
    if pos < 0:
        return 0
    return len(t) - pos - 1


def formatar(valor: Decimal, separador: str = ",", casas: int = -1) -> str:
    """Formata para digitar no campo (sem separador de milhar)."""
    if casas is not None and casas >= 0:
        valor = valor.quantize(Decimal(1).scaleb(-casas))
    texto = format(valor, "f")
    if "." in texto:
        texto = texto.rstrip("0").rstrip(".") if casas is None or casas < 0 else texto
    if separador == ",":
        texto = texto.replace(".", ",")
    return texto


def iguais(planilha: Decimal, exibido: Decimal, texto_exibido: str | None) -> bool:
    """Compara o valor da planilha com o exibido no CMD, tolerando arredondamento de exibição."""
    casas = casas_decimais(texto_exibido)
    tolerancia = Decimal("1e-9")
    if casas is not None:
        tolerancia = max(tolerancia, Decimal(1).scaleb(-casas) / 2)
    return abs(planilha - exibido) <= tolerancia
