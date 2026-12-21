from datetime import date, timedelta
from decimal import Decimal

from life11.config import ConfigRegras
from life11.plano import LinhaSerie, avaliar, conferir_gravacao, montar_plano

REGRAS = ConfigRegras()
D = lambda dia, mes=12, ano=2026: date(ano, mes, dia)  # noqa: E731


def serie_cmd(valores: dict, ate: date, editavel=True):
    """Série do CMD com todos os dias úteis de 01/12 até `ate`."""
    linhas, d = [], D(1)
    while d <= ate:
        if d.weekday() < 5:
            v = valores.get(d)
            linhas.append(LinhaSerie(
                data=d,
                valor_atual=Decimal(v) if v else None,
                texto_atual=v.replace(".", ",") if v else "nd",
                marcador=f"m{d:%d}" if editavel else None,
            ))
        d += timedelta(days=1)
    return linhas


def precos_ate(ultimo: date):
    out, d, v = {}, D(1), Decimal("101.00000000")
    while d <= ultimo:
        out[d] = v
        v += Decimal("0.01234567")
        d += timedelta(days=1)
    return out


def test_preenche_datas_nd_apos_ultima_registrada():
    precos = precos_ate(D(16))
    cmd = {d: str(precos[d]) for d in precos if d <= D(11)}
    plano = montar_plano(precos, serie_cmd(cmd, D(18)), D(18), REGRAS)
    assert plano.ultima_data_cmd == D(11)
    assert [d for d, _ in plano.a_preencher] == [D(14), D(15), D(16)]
    assert plano.a_preencher[0][1] == precos[D(14)]
    assert plano.sem_preco == [D(17), D(18)]
    assert not plano.bloqueado
    av = avaliar(plano, REGRAS)
    assert av.ok and av.observacao == D(16) and not av.problemas


def test_nada_novo_mantem_ultima_data_do_cmd():
    precos = precos_ate(D(11))
    cmd = {d: str(precos[d]) for d in precos}
    plano = montar_plano(precos, serie_cmd(cmd, D(18)), D(18), REGRAS)
    assert plano.a_preencher == []
    av = avaliar(plano, REGRAS)
    assert av.ok and av.observacao == D(11)


def test_lacunas_antigas_nao_sao_mexidas():
    precos = precos_ate(D(16))
    cmd = {d: str(precos[d]) for d in precos if d <= D(11) and d != D(3)}
    plano = montar_plano(precos, serie_cmd(cmd, D(18)), D(18), REGRAS)
    assert D(3) not in [d for d, _ in plano.a_preencher]


def test_atraso_acima_de_7_dias_uteis_marca_x():
    precos = precos_ate(D(4))
    cmd = {d: str(precos[d]) for d in precos if d <= D(2)}
    plano = montar_plano(precos, serie_cmd(cmd, D(18)), D(18), REGRAS)
    assert plano.atraso_dias_uteis == 10
    assert [d for d, _ in plano.a_preencher] == [D(3), D(4)]  # grava o que tem
    av = avaliar(plano, REGRAS)
    assert not av.ok
    assert "04/12/2026" in av.observacao and "10 d.u." in av.observacao
    assert "desatualizado" in av.problemas[0]


def test_atraso_exatamente_no_limite_ainda_ok():
    precos = precos_ate(D(9))   # 09/12 -> 18/12 = 7 dias úteis
    cmd = {d: str(precos[d]) for d in precos}
    plano = montar_plano(precos, serie_cmd(cmd, D(18)), D(18), REGRAS)
    assert plano.atraso_dias_uteis == 7
    assert avaliar(plano, REGRAS).ok


def test_variacao_suspeita_bloqueia():
    precos = precos_ate(D(16))
    precos[D(15)] = Decimal("120")
    cmd = {d: str(precos[d]) for d in precos if d <= D(11)}
    plano = montar_plano(precos, serie_cmd(cmd, D(18)), D(18), REGRAS)
    assert plano.bloqueado
    av = avaliar(plano, REGRAS)
    assert not av.ok and "15/12/2026" in av.observacao


def test_sem_campo_novo_valor_bloqueia():
    precos = precos_ate(D(16))
    cmd = {d: str(precos[d]) for d in precos if d <= D(11)}
    plano = montar_plano(precos, serie_cmd(cmd, D(18), editavel=False), D(18), REGRAS)
    assert plano.bloqueado and not avaliar(plano, REGRAS).ok


def test_divergencia_vira_aviso():
    precos = precos_ate(D(16))
    cmd = {d: str(precos[d]) for d in precos if d <= D(11)}
    cmd[D(10)] = "99.5"
    plano = montar_plano(precos, serie_cmd(cmd, D(18)), D(18), REGRAS)
    av = avaliar(plano, REGRAS)
    assert av.ok and av.avisos
    assert isinstance(av.observacao, str) and "10/12" in av.observacao


def test_conferir_gravacao():
    serie = [LinhaSerie(D(14), Decimal("101.123457"), "101,123457"), LinhaSerie(D(15), None, "nd")]
    falhas = conferir_gravacao([(D(14), Decimal("101.12345678")), (D(15), Decimal("101.2"))], serie)
    assert len(falhas) == 1 and "15/12/2026" in falhas[0]


def test_lacuna_recente_tambem_e_preenchida():
    """Ex.: salvamento interrompido gravou 16/12 mas não 14/12 e 15/12."""
    precos = precos_ate(D(16))
    cmd = {d: str(precos[d]) for d in precos if d <= D(11) or d == D(16)}
    plano = montar_plano(precos, serie_cmd(cmd, D(18)), D(18), REGRAS)
    assert plano.ultima_data_cmd == D(16)
    assert [d for d, _ in plano.a_preencher] == [D(14), D(15)]
    assert plano.lacunas == [D(14), D(15)]
    av = avaliar(plano, REGRAS)
    assert av.ok and av.observacao == D(16)   # a data mais recente da série segue sendo 16/12


def test_variacao_comparada_com_o_dia_anterior_real():
    precos = precos_ate(D(16))
    cmd = {d: str(precos[d]) for d in precos if d <= D(11) or d == D(16)}
    precos[D(14)] = precos[D(11)] * Decimal("1.08")   # salto de 8% sobre 11/12
    plano = montar_plano(precos, serie_cmd(cmd, D(18)), D(18), REGRAS)
    assert [d for d, *_ in plano.saltos][0] == D(14)
