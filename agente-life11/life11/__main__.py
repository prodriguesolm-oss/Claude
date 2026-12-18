"""Linha de comando do agente.

    python -m life11                       roda a rotina completa (é o que o agendador chama)
    python -m life11 --simular             faz tudo, mas não salva no CMD, não marca a planilha e não envia e-mail
    python -m life11 --inspecionar         só entra no CMD e mostra o que leu da tabela (gera print e HTML)
    python -m life11 --testar-email        só procura o e-mail no Outlook e lê a planilha anexa
    python -m life11 --configurar-credenciais
"""
from __future__ import annotations

import argparse
import sys
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from . import config as config_mod
from . import credenciais, registro


def _parse_data(texto: str) -> date:
    return date.fromisoformat(texto)


def main(argv=None) -> int:
    p = argparse.ArgumentParser(prog="python -m life11", description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--config", help="caminho do config.toml (padrão: o da pasta do projeto)")
    p.add_argument("--simular", action="store_true")
    p.add_argument("--inspecionar", action="store_true")
    p.add_argument("--testar-email", action="store_true")
    p.add_argument("--configurar-credenciais", action="store_true")
    p.add_argument("--anexo", help="usa esta planilha de preços em vez de buscar no Outlook")
    p.add_argument("--data", type=_parse_data, help="data de referência AAAA-MM-DD (padrão: hoje)")
    args = p.parse_args(argv)

    try:
        cfg = config_mod.carregar(args.config)
    except config_mod.ErroConfig as e:
        print(f"Erro de configuração: {e}", file=sys.stderr or sys.stdout)
        return 2

    if args.configurar_credenciais:
        credenciais.configurar(cfg.cmd.servico_credencial)
        return 0

    log, caminho_log = registro.configurar(cfg.pasta_logs)
    hoje = args.data or datetime.now(ZoneInfo(cfg.geral.fuso_horario)).date()

    from .cmd_site import SessaoCMD

    def abrir_cmd():
        usuario, senha = credenciais.obter(cfg.cmd.servico_credencial)
        return SessaoCMD(cfg.cmd, usuario, senha, cfg.pasta_diagnostico, log)

    if args.inspecionar:
        with abrir_cmd() as cmd:
            cmd.abrir_serie()
            serie = cmd.ler_serie()
            arquivos = cmd.salvar_diagnostico("inspecao")
        com_valor = [l for l in serie if l.valor_atual is not None]
        print(f"Linhas lidas: {len(serie)} | com valor: {len(com_valor)} | "
              f"com campo 'Novo Valor': {sum(l.editavel for l in serie)} | separador: '{cmd.separador}'")
        for l in sorted(serie, key=lambda l: l.data)[-15:]:
            print(f"  {l.data:%d/%m/%Y}  atual='{l.texto_atual}'  campo={'sim' if l.editavel else 'NÃO'} {l.nome_campo}")
        print("Print e HTML da página:", *map(str, arquivos), sep="\n  ")
        return 0

    if cfg.nuvem:
        from .graph import ClienteGraph, MarcacaoPorEmail

        graph = ClienteGraph(cfg.graph, log, cfg.geral.fuso_horario)

        def buscar_email():
            return graph.buscar_email_mais_recente(cfg.email, cfg.pasta_anexos)

        def enviar(destinatarios, assunto, corpo, anexos=()):
            graph.enviar_email(destinatarios, assunto, corpo, anexos)

        def criar_marcador():
            return MarcacaoPorEmail(graph, cfg.graph, log).marcar
    else:
        from . import outlook

        def buscar_email():
            return outlook.buscar_email_mais_recente(cfg.email, cfg.pasta_anexos, log)

        def enviar(destinatarios, assunto, corpo, anexos=()):
            outlook.enviar_email(destinatarios, assunto, corpo, anexos)

        def criar_marcador():
            from .rotinas import PlanilhaRotinasExcel
            return PlanilhaRotinasExcel(cfg.rotinas, log).marcar

    if args.testar_email:
        from .planilha_precos import ler_precos

        email = buscar_email()
        if email is None:
            print("Nenhum e-mail encontrado com os critérios do config.toml.")
            return 1
        print(f"E-mail: {email.assunto} | {email.recebido_em:%d/%m/%Y %H:%M} | {email.remetente}")
        pp = cfg.planilha_precos
        precos = ler_precos(email.caminho_anexo, pp.aba, pp.coluna_data, pp.coluna_cota)
        for d, v in list(precos.valores.items())[-10:]:
            print(f"  {d:%d/%m/%Y}  {v}")
        for a in precos.avisos:
            print("Aviso:", a)
        return 0

    from .agente import Agente

    agente = Agente(
        cfg, log,
        buscar_email=buscar_email,
        abrir_cmd=abrir_cmd,
        marcar_rotina=criar_marcador(),
        notificar=lambda assunto, corpo, anexos: enviar(
            cfg.notificacao.destinatarios, assunto, corpo, anexos),
        simular=args.simular,
        anexo_manual=Path(args.anexo) if args.anexo else None,
        caminho_log=caminho_log,
    )
    resultado = agente.executar(hoje)
    print(resultado.relatorio())
    return resultado.codigo_saida


if __name__ == "__main__":
    sys.exit(main())
