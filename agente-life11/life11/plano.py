"""Regras de negócio: o que preencher no CMD e como marcar a rotina.

Este módulo não acessa Outlook, navegador nem Excel: recebe os dados já
lidos e decide. Por isso é o que os testes cobrem com mais detalhe.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

from .config import ConfigRegras
from .dias_uteis import dias_uteis_entre, eh_dia_util
from .numeros import iguais


@dataclass
class LinhaSerie:
    """Uma linha da tabela da série no CMD."""
    data: date
    valor_atual: Decimal | None  # None quando o CMD mostra "nd"
    texto_atual: str = ""
    marcador: str | None = None  # identifica o campo "Novo Valor" da linha
    nome_campo: str = ""

    @property
    def editavel(self) -> bool:
        return self.marcador is not None


@dataclass
class Plano:
    hoje: date
    ultima_data_cmd: date | None
    valor_ultima_cmd: Decimal | None
    ultima_data_planilha: date | None
    a_preencher: list[tuple[date, Decimal]] = field(default_factory=list)
    sem_preco: list[date] = field(default_factory=list)
    sem_linha_no_cmd: list[date] = field(default_factory=list)
    sem_campo: list[date] = field(default_factory=list)
    lacunas: list[date] = field(default_factory=list)
    divergencias: list[tuple[date, Decimal, Decimal]] = field(default_factory=list)
    saltos: list[tuple[date, Decimal, Decimal, Decimal]] = field(default_factory=list)
    atraso_dias_uteis: int | None = None

    @property
    def bloqueado(self) -> bool:
        """Há algo que impede gravar com segurança."""
        return bool(self.saltos or self.sem_campo)

    @property
    def ultima_data_atualizada(self) -> date | None:
        datas = [d for d, _ in self.a_preencher] + ([self.ultima_data_cmd] if self.ultima_data_cmd else [])
        return max(datas) if datas else None

    def descrever(self) -> list[str]:
        f = lambda d: d.strftime("%d/%m/%Y") if d else "—"  # noqa: E731
        linhas = [
            f"Última data com valor no CMD: {f(self.ultima_data_cmd)}"
            + (f" (valor {self.valor_ultima_cmd})" if self.valor_ultima_cmd is not None else ""),
            f"Último preço na planilha do administrador: {f(self.ultima_data_planilha)}"
            + (f" ({self.atraso_dias_uteis} dia(s) útil(eis) atrás)" if self.atraso_dias_uteis is not None else ""),
        ]
        if self.a_preencher:
            linhas.append("Preços a preencher no CMD:")
            linhas += [f"  {f(d)}: {v}" for d, v in self.a_preencher]
        else:
            linhas.append("Nenhum preço novo a preencher no CMD.")
        if self.lacunas:
            linhas.append("Lacunas recentes no CMD que serão preenchidas: "
                          + ", ".join(map(f, self.lacunas)))
        if self.sem_preco:
            linhas.append(f"Datas 'nd' no CMD ainda sem preço na planilha: {', '.join(map(f, self.sem_preco[-10:]))}")
        return linhas


def montar_plano(precos: dict[date, Decimal], serie: list[LinhaSerie], hoje: date,
                 regras: ConfigRegras) -> Plano:
    serie = sorted(serie, key=lambda l: l.data)
    com_valor = [l for l in serie if l.valor_atual is not None]
    ultima = com_valor[-1] if com_valor else None

    plano = Plano(
        hoje=hoje,
        ultima_data_cmd=ultima.data if ultima else None,
        valor_ultima_cmd=ultima.valor_atual if ultima else None,
        ultima_data_planilha=max(precos) if precos else None,
    )
    if plano.ultima_data_planilha:
        plano.atraso_dias_uteis = dias_uteis_entre(plano.ultima_data_planilha, hoje)

    # 1) Linhas "nd" posteriores à última data preenchida no CMD e, entre as
    #    últimas linhas da tabela, lacunas em dias úteis que a planilha cobre
    #    (ex.: um salvamento anterior que ficou pela metade).
    recentes = {l.data for l in serie[-regras.janela_conferencia:]}
    for linha in serie:
        if linha.valor_atual is not None or linha.data > hoje:
            continue
        if ultima and linha.data <= ultima.data:
            if not (linha.data in recentes and linha.data in precos and eh_dia_util(linha.data)):
                continue  # lacunas antigas não são mexidas
            plano.lacunas.append(linha.data)
        if linha.data in precos:
            if linha.editavel:
                plano.a_preencher.append((linha.data, precos[linha.data]))
            else:
                plano.sem_campo.append(linha.data)
        else:
            plano.sem_preco.append(linha.data)

    # 2) Datas que a planilha tem mas o CMD nem lista (só dias úteis interessam).
    datas_cmd = {l.data for l in serie}
    inicio = ultima.data if ultima else date.min
    plano.sem_linha_no_cmd = [
        d for d in precos
        if inicio < d <= hoje and d not in datas_cmd and eh_dia_util(d)
    ]

    # 3) Conferência das últimas datas já gravadas contra a planilha.
    for linha in com_valor[-regras.janela_conferencia:]:
        p = precos.get(linha.data)
        if p is not None and not iguais(p, linha.valor_atual, linha.texto_atual):
            plano.divergencias.append((linha.data, p, linha.valor_atual))

    # 4) Variações diárias suspeitas (provável erro de digitação/arquivo), comparando
    #    cada preço novo com o dia anterior na série já completada.
    plano.a_preencher.sort()
    completa = {l.data: l.valor_atual for l in com_valor}
    completa.update(dict(plano.a_preencher))
    datas = sorted(completa)
    novos = dict(plano.a_preencher)
    limite = Decimal(str(regras.variacao_maxima_pct))
    for i, d in enumerate(datas):
        if d not in novos or i == 0:
            continue
        anterior, v = completa[datas[i - 1]], novos[d]
        if anterior:
            pct = (v / anterior - 1) * 100
            if abs(pct) > limite:
                plano.saltos.append((d, anterior, v, pct.quantize(Decimal("0.01"))))
    return plano


@dataclass
class Avaliacao:
    ok: bool
    observacao: date | str
    problemas: list[str] = field(default_factory=list)
    avisos: list[str] = field(default_factory=list)


def _f(d: date | None) -> str:
    return d.strftime("%d/%m/%Y") if d else "—"


def avaliar(plano: Plano, regras: ConfigRegras) -> Avaliacao:
    """Decide ✔/✖ e o texto da coluna Observações, como na rotina manual."""
    problemas: list[str] = []
    avisos: list[str] = []

    if plano.saltos:
        d, ant, novo, pct = plano.saltos[0]
        problemas.append(
            f"Variação de {pct}% em {_f(d)} ({ant} -> {novo}), acima do limite de "
            f"{regras.variacao_maxima_pct}%. Nada foi gravado no CMD; confirme o preço com o administrador."
        )
        return Avaliacao(False, f"Não atualizado: variação de {pct}% em {_f(d)} - confirmar preço", problemas)

    if plano.sem_campo:
        problemas.append(
            "Não encontrei o campo 'Novo Valor' no CMD para: "
            + ", ".join(_f(d) for d in plano.sem_campo) + ". Nada foi gravado."
        )
        return Avaliacao(False, "Não atualizado: campo Novo Valor não encontrado no CMD", problemas)

    if plano.ultima_data_atualizada is None:
        problemas.append("A série no CMD não tem nenhum valor e não havia preço a preencher.")
        return Avaliacao(False, "Série vazia no CMD", problemas)

    for d, p, c in plano.divergencias:
        avisos.append(f"Divergência em {_f(d)}: planilha {p} x CMD {c} (valor no CMD não foi alterado).")
    if plano.sem_linha_no_cmd:
        avisos.append(
            "A planilha tem preço para dias úteis que não aparecem na tabela do CMD: "
            + ", ".join(_f(d) for d in plano.sem_linha_no_cmd)
        )

    atraso = plano.atraso_dias_uteis
    if atraso is not None and atraso > regras.limite_dias_uteis:
        problemas.append(
            f"Preço desatualizado: o último preço recebido do administrador é de "
            f"{_f(plano.ultima_data_planilha)} ({atraso} dias úteis, limite {regras.limite_dias_uteis}). "
            "Cobrar o envio de preços recentes."
        )
        return Avaliacao(
            False,
            f"Atraso: último preço recebido {_f(plano.ultima_data_planilha)} ({atraso} d.u.) "
            f"· CMD atualizado até {_f(plano.ultima_data_atualizada)}",
            problemas, avisos,
        )

    if plano.divergencias:
        return Avaliacao(
            True,
            f"{_f(plano.ultima_data_atualizada)} · divergência planilha x CMD em "
            + ", ".join(d.strftime("%d/%m") for d, _, _ in plano.divergencias),
            problemas, avisos,
        )
    return Avaliacao(True, plano.ultima_data_atualizada, problemas, avisos)


def conferir_gravacao(itens: list[tuple[date, Decimal]], serie: list[LinhaSerie]) -> list[str]:
    """Depois de salvar, confere se o CMD passou a mostrar cada valor gravado."""
    por_data = {l.data: l for l in serie}
    falhas = []
    for d, v in itens:
        l = por_data.get(d)
        if l is None or l.valor_atual is None:
            falhas.append(f"{_f(d)}: continua sem valor no CMD")
        elif not iguais(v, l.valor_atual, l.texto_atual):
            falhas.append(f"{_f(d)}: CMD mostra {l.texto_atual}, esperado {v}")
    return falhas
