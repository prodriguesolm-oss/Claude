"""Testes de ponta a ponta com um CMD falso (navegador de verdade, via Playwright)."""
import logging
import os
from datetime import date
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace

import pytest

from life11 import config as config_mod
from life11.agente import Agente
from life11.cmd_site import ErroCMD, SessaoCMD

from cmd_falso import SENHA, USUARIO, EstadoCMD, criar_servidor
from fabrica import cotas_dezembro, criar_planilha_precos

CHROMIUM = os.environ.get("LIFE11_TEST_CHROMIUM", "/opt/pw-browsers/chromium-1243/chrome-linux64/chrome")
pytestmark = pytest.mark.skipif(not Path(CHROMIUM).exists(), reason="Chromium não disponível")
LOG = logging.getLogger("teste")


def _estado_inicial():
    """CMD com valores até 11/12 e 'nd' de 14/12 a 18/12 (dias úteis)."""
    cotas = cotas_dezembro()
    valores = {}
    for d in sorted(cotas):
        if d.weekday() < 5:
            valores[d.strftime("%d/%m/%Y")] = (
                f"{cotas[d]:.6f}".replace(".", ",") if d <= date(2026, 12, 11) else "nd"
            )
    valores["17/12/2026"] = "nd"
    valores["18/12/2026"] = "nd"
    return EstadoCMD(valores)


def _cfg(tmp_path, base_url, **cmd_extra):
    return config_mod.de_dicionario({
        "geral": {"pasta_dados": str(tmp_path / "dados")},
        "email": {"remetente": "adm@exemplo.com"},
        "cmd": {"url_serie": f"{base_url}/MinhaSerie001.php?operacao=atualizar&nome_serie=X",
                "navegador": "chromium", "caminho_navegador": CHROMIUM, "timeout_segundos": 15,
                **cmd_extra},
        "rotinas": {"caminho": "C:/rotinas.xlsx"},
    })


@pytest.fixture
def cmd_falso():
    estado = _estado_inicial()
    servidor, url = criar_servidor(estado)
    yield estado, url
    servidor.shutdown()


def _agente(cfg, tmp_path, anexo, marcas, avisos, usuario=USUARIO, senha=SENHA, simular=False):
    email = SimpleNamespace(assunto="COTA FII LIFE - 16/12/2026", recebido_em=date(2026, 12, 17),
                            nome_anexo="cota.xlsx", caminho_anexo=anexo)
    import datetime as dt
    email.recebido_em = dt.datetime(2026, 12, 17, 18, 5)
    return Agente(
        cfg, LOG,
        buscar_email=lambda: email,
        abrir_cmd=lambda: SessaoCMD(cfg.cmd, usuario, senha, cfg.pasta_diagnostico, LOG),
        marcar_rotina=lambda hoje, ok, obs: marcas.append((hoje, ok, obs)) or "'Rotinas Semanais'!C87:D87",
        notificar=lambda assunto, corpo, anexos: avisos.append((assunto, corpo)),
        simular=simular,
    )


def test_rotina_completa(cmd_falso, tmp_path):
    estado, url = cmd_falso
    cfg = _cfg(tmp_path, url)
    anexo = criar_planilha_precos(tmp_path / "cota.xlsx", cotas_dezembro())
    marcas, avisos = [], []

    res = _agente(cfg, tmp_path, anexo, marcas, avisos).executar(date(2026, 12, 18))

    assert res.ok and not res.problemas, res.relatorio()
    assert [d for d, _ in res.gravados] == [date(2026, 12, 14), date(2026, 12, 15), date(2026, 12, 16)]
    assert len(estado.envios) == 1                      # um único Salvar, confirmado
    assert set(estado.envios[0]) == {"valor_20261214", "valor_20261215", "valor_20261216"}
    assert estado.valores["14/12/2026"] == "101,1604928"  # vírgula, como a página exibe
    assert estado.valores["17/12/2026"] == "nd"
    assert marcas == [(date(2026, 12, 18), True, date(2026, 12, 16))]
    assert avisos == []                                  # sem problema, sem e-mail


def test_simulacao_nao_grava_nada(cmd_falso, tmp_path):
    estado, url = cmd_falso
    cfg = _cfg(tmp_path, url)
    anexo = criar_planilha_precos(tmp_path / "cota.xlsx", cotas_dezembro())
    marcas, avisos = [], []
    res = _agente(cfg, tmp_path, anexo, marcas, avisos, simular=True).executar(date(2026, 12, 18))
    assert res.ok and estado.envios == [] and marcas == [] and avisos == []
    assert "SIMULAÇÃO" in res.relatorio()


def test_preco_atrasado_grava_o_que_tem_e_marca_x(cmd_falso, tmp_path):
    estado, url = cmd_falso
    cfg = _cfg(tmp_path, url)
    anexo = criar_planilha_precos(tmp_path / "cota.xlsx", cotas_dezembro())
    marcas, avisos = [], []
    res = _agente(cfg, tmp_path, anexo, marcas, avisos).executar(date(2026, 12, 29))
    assert not res.ok
    assert len(estado.envios) == 1
    hoje, ok, obs = marcas[0]
    assert ok is False and "16/12/2026" in obs and "d.u." in obs
    assert avisos and "NÃO concluída" in avisos[0][0] and "desatualizado" in avisos[0][1]


def test_variacao_suspeita_nao_grava(cmd_falso, tmp_path):
    estado, url = cmd_falso
    cfg = _cfg(tmp_path, url)
    cotas = cotas_dezembro()
    cotas[date(2026, 12, 15)] = 150.0
    anexo = criar_planilha_precos(tmp_path / "cota.xlsx", cotas)
    marcas, avisos = [], []
    res = _agente(cfg, tmp_path, anexo, marcas, avisos).executar(date(2026, 12, 18))
    assert not res.ok and estado.envios == []
    assert marcas[0][1] is False and avisos


def test_senha_errada_vira_x_e_aviso(cmd_falso, tmp_path):
    estado, url = cmd_falso
    cfg = _cfg(tmp_path, url)
    anexo = criar_planilha_precos(tmp_path / "cota.xlsx", cotas_dezembro())
    marcas, avisos = [], []
    res = _agente(cfg, tmp_path, anexo, marcas, avisos, senha="errada").executar(date(2026, 12, 18))
    assert not res.ok and res.erro_tecnico and res.codigo_saida == 2
    assert "Login no CMD falhou" in res.problemas[0]
    assert marcas[0][1] is False and avisos
    assert list((cfg.pasta_diagnostico).glob("*.png"))  # print da tela para investigar


def test_sem_email_marca_x(tmp_path):
    cfg = _cfg(tmp_path, "http://127.0.0.1:9")
    marcas, avisos = [], []
    agente = Agente(cfg, LOG, buscar_email=lambda: None, abrir_cmd=None,
                    marcar_rotina=lambda h, ok, obs: marcas.append((ok, obs)),
                    notificar=lambda a, c, x: avisos.append(a))
    res = agente.executar(date(2026, 12, 18))
    assert not res.ok and marcas[0][0] is False and "Nenhum e-mail" in marcas[0][1] and avisos


def test_leitura_da_tabela(cmd_falso, tmp_path):
    estado, url = cmd_falso
    cfg = _cfg(tmp_path, url)
    with SessaoCMD(cfg.cmd, USUARIO, SENHA, cfg.pasta_diagnostico, LOG) as cmd:
        cmd.abrir_serie()
        serie = cmd.ler_serie()
    assert cmd.separador == ","
    assert len(serie) == len(estado.valores)
    assert serie[0].data == date(2026, 12, 1) and serie[0].valor_atual == Decimal("101.000000")
    assert all(l.editavel for l in serie)
    assert all(l.nome_campo.startswith("valor_") for l in serie)   # não confundiu com o checkbox
    assert estado.logins == 1


def test_rotina_completa_no_layout_real_do_cmd(tmp_path):
    estado = _estado_inicial()
    estado.layout = "cmd"
    servidor, url = criar_servidor(estado)
    try:
        cfg = _cfg(tmp_path, url)
        anexo = criar_planilha_precos(tmp_path / "cota.xlsx", cotas_dezembro())
        marcas, avisos = [], []
        res = _agente(cfg, tmp_path, anexo, marcas, avisos).executar(date(2026, 12, 18))
        assert res.ok and not res.problemas, res.relatorio()
        assert estado.envios == [{"14/12/2026": "101,1604928", "15/12/2026": "101,1728384",
                                  "16/12/2026": "101,185184"}]
        assert marcas == [(date(2026, 12, 18), True, date(2026, 12, 16))]
    finally:
        servidor.shutdown()


def _rodar_layout_real(tmp_path, ajustar, **cmd_extra):
    estado = _estado_inicial()
    estado.layout = "cmd"
    ajustar(estado)
    servidor, url = criar_servidor(estado)
    try:
        cfg = _cfg(tmp_path, url, **cmd_extra)
        anexo = criar_planilha_precos(tmp_path / "cota.xlsx", cotas_dezembro())
        marcas, avisos = [], []
        res = _agente(cfg, tmp_path, anexo, marcas, avisos).executar(date(2026, 12, 18))
        return estado, res, marcas, avisos
    finally:
        servidor.shutdown()


def test_salvar_demorado_e_sem_mensagem_de_sucesso_ainda_conclui(tmp_path):
    def ajustar(e):
        e.atraso_salvar = 4
        e.mensagem_sucesso = False
    estado, res, marcas, avisos = _rodar_layout_real(tmp_path, ajustar, timeout_salvar_segundos=60)
    assert res.ok and not res.problemas, res.relatorio()
    assert estado.valores["16/12/2026"] == "101,185184"
    assert marcas == [(date(2026, 12, 18), True, date(2026, 12, 16))]
    assert avisos == []


def test_salvamento_pela_metade_diz_o_que_foi_e_o_que_nao_foi_gravado(tmp_path):
    def ajustar(e):
        e.so_primeira = True
        e.mensagem_sucesso = False
    estado, res, marcas, avisos = _rodar_layout_real(tmp_path, ajustar)
    assert not res.ok
    assert [d for d, _ in res.gravados] == [date(2026, 12, 14)]
    obs = marcas[0][2]
    assert "Gravadas no CMD: 14/12" in obs and "NÃO gravadas: 15/12, 16/12" in obs
    assert avisos


def test_cmd_que_nao_termina_de_salvar_no_prazo(tmp_path):
    def ajustar(e):
        e.atraso_salvar = 6
    estado, res, marcas, avisos = _rodar_layout_real(tmp_path, ajustar, timeout_salvar_segundos=2)
    assert not res.ok and res.erro_tecnico
    assert "não terminou de salvar" in res.problemas[0]
    assert "NÃO gravadas: 14/12, 15/12, 16/12" in res.problemas[0]


def test_dia_seguinte_completa_o_que_faltou(tmp_path):
    """Depois de um salvamento pela metade, a próxima execução preenche o restante."""
    def ajustar(e):
        e.valores["14/12/2026"] = "101,1604928"
    estado, res, marcas, avisos = _rodar_layout_real(tmp_path, ajustar)
    assert res.ok, res.relatorio()
    assert estado.envios == [{"15/12/2026": "101,1728384", "16/12/2026": "101,185184"}]
