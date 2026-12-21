"""Leitura do arquivo de configuração (config.toml)."""
from __future__ import annotations

import os
import tomllib
from dataclasses import dataclass, field, fields
from pathlib import Path

PASTA_PROJETO = Path(__file__).resolve().parent.parent
CONFIG_PADRAO = PASTA_PROJETO / "config.toml"


class ErroConfig(Exception):
    pass


PREFIXO_AMBIENTE = "LIFE11__"  # ex.: LIFE11__EMAIL__REMETENTE sobrepõe [email] remetente


@dataclass
class ConfigGeral:
    pasta_dados: str = "dados"
    # "local": Outlook + Excel do Windows; "nuvem": Microsoft Graph + Power Automate
    modo: str = "local"
    fuso_horario: str = "America/Sao_Paulo"


@dataclass
class ConfigGraph:
    """Acesso ao Microsoft 365 pela API Graph (modo nuvem)."""
    tenant_id: str = ""
    client_id: str = ""
    caixa: str = ""  # e-mail da caixa onde chegam as planilhas e de onde saem os avisos
    assunto_marcacao: str = "[Agente LIFE11] MARCAR ROTINA"
    url_login: str = "https://login.microsoftonline.com"
    url_graph: str = "https://graph.microsoft.com/v1.0"


@dataclass
class ConfigEmail:
    remetente: str
    assunto_contem: str = "LIFE"
    dias_busca: int = 30
    extensoes: list[str] = field(default_factory=lambda: [".xlsx", ".xlsm", ".xls"])


@dataclass
class ConfigPlanilhaPrecos:
    aba: str = "Diário"
    coluna_data: str = "A"
    coluna_cota: str = "B"


@dataclass
class ConfigCMD:
    url_serie: str
    # "msedge" ou "chrome" usam o navegador já instalado no Windows;
    # "chromium" usa o Chromium do Playwright (ou caminho_navegador).
    navegador: str = "msedge"
    caminho_navegador: str = ""
    headless: bool = True
    # "auto" detecta pelo que a página já mostra; ou force "," / "."
    separador_decimal: str = "auto"
    # -1 = mantém todas as casas da planilha do administrador
    casas_decimais: int = -1
    timeout_segundos: int = 60
    # Salvar recotiza as carteiras que usam a série e pode demorar vários minutos.
    timeout_salvar_segundos: int = 600
    servico_credencial: str = "agente-life11-cmd"


@dataclass
class ConfigRotinas:
    caminho: str = ""  # só no modo local (no modo nuvem quem marca é o Power Automate)
    aba: str = "Rotinas Semanais"
    texto_rotina: str = "Precificação LIFE11"
    coluna_descricao: str = "B"
    coluna_status: str = "C"
    coluna_obs: str = "D"
    simbolo_ok: str = "✔"
    simbolo_falha: str = "✖"


@dataclass
class ConfigRegras:
    limite_dias_uteis: int = 7
    # Variação diária acima disso bloqueia a gravação (provável erro de preço).
    variacao_maxima_pct: float = 5.0
    # Quantas datas já gravadas no CMD conferir contra a planilha.
    janela_conferencia: int = 10


@dataclass
class ConfigNotificacao:
    destinatarios: list[str] = field(default_factory=list)
    enviar_quando_ok: bool = False
    prefixo_assunto: str = "[Agente LIFE11]"


@dataclass
class Config:
    geral: ConfigGeral
    graph: ConfigGraph
    email: ConfigEmail
    planilha_precos: ConfigPlanilhaPrecos
    cmd: ConfigCMD
    rotinas: ConfigRotinas
    regras: ConfigRegras
    notificacao: ConfigNotificacao
    pasta_dados: Path

    @property
    def nuvem(self) -> bool:
        return self.geral.modo == "nuvem"

    @property
    def pasta_logs(self) -> Path:
        return self.pasta_dados / "logs"

    @property
    def pasta_anexos(self) -> Path:
        return self.pasta_dados / "anexos"

    @property
    def pasta_diagnostico(self) -> Path:
        return self.pasta_dados / "diagnostico"


def _montar(cls, dados: dict, secao: str):
    validos = {f.name for f in fields(cls)}
    desconhecidos = set(dados) - validos
    if desconhecidos:
        raise ErroConfig(f"[{secao}] chaves desconhecidas: {', '.join(sorted(desconhecidos))}")
    try:
        return cls(**dados)
    except TypeError as e:
        raise ErroConfig(f"[{secao}] configuração incompleta: {e}") from None


def _converter(valor: str, tipo: str):
    tipo = str(tipo)
    if tipo == "bool":
        return valor.strip().lower() in ("1", "true", "sim", "s", "yes")
    if tipo == "int":
        return int(valor)
    if tipo == "float":
        return float(valor.replace(",", "."))
    if tipo.startswith("list"):
        return [v.strip() for v in valor.replace(",", ";").split(";") if v.strip()]
    return valor


_SECOES = {
    "geral": ConfigGeral, "graph": ConfigGraph, "email": ConfigEmail,
    "planilha_precos": ConfigPlanilhaPrecos, "cmd": ConfigCMD, "rotinas": ConfigRotinas,
    "regras": ConfigRegras, "notificacao": ConfigNotificacao,
}


def aplicar_ambiente(bruto: dict, ambiente=None) -> dict:
    """Variáveis LIFE11__SECAO__CHAVE sobrepõem o config.toml (usado na nuvem)."""
    ambiente = os.environ if ambiente is None else ambiente
    for nome, valor in ambiente.items():
        if not nome.startswith(PREFIXO_AMBIENTE):
            continue
        partes = nome[len(PREFIXO_AMBIENTE):].lower().split("__")
        if len(partes) != 2 or partes[0] not in _SECOES:
            raise ErroConfig(f"Variável de ambiente não reconhecida: {nome}")
        secao, chave = partes
        tipos = {f.name: f.type for f in fields(_SECOES[secao])}
        if chave not in tipos:
            raise ErroConfig(f"Variável de ambiente não reconhecida: {nome}")
        bruto.setdefault(secao, {})[chave] = _converter(valor, tipos[chave])
    return bruto


def carregar(caminho: Path | str | None = None, ambiente=None) -> Config:
    caminho = Path(caminho) if caminho else CONFIG_PADRAO
    ambiente = os.environ if ambiente is None else ambiente
    tem_ambiente = any(n.startswith(PREFIXO_AMBIENTE) for n in ambiente)
    bruto: dict = {}
    if caminho.exists():
        dados = caminho.read_bytes()
        try:
            texto = dados.decode("utf-8-sig")  # aceita arquivo salvo com BOM pelo Bloco de Notas
        except UnicodeDecodeError:
            texto = dados.decode("cp1252")    # salvo como ANSI
        try:
            bruto = tomllib.loads(texto)
        except tomllib.TOMLDecodeError as e:
            raise ErroConfig(f"config.toml inválido: {e}") from None
    elif not tem_ambiente:
        raise ErroConfig(
            f"Arquivo de configuração não encontrado: {caminho}. "
            "Copie config.example.toml para config.toml e preencha."
        )
    return de_dicionario(aplicar_ambiente(bruto, ambiente), base=caminho.parent)


def de_dicionario(bruto: dict, base: Path = PASTA_PROJETO) -> Config:
    geral = _montar(ConfigGeral, bruto.get("geral", {}), "geral")
    pasta = Path(geral.pasta_dados)
    if not pasta.is_absolute():
        pasta = base / pasta
    cfg = Config(
        geral=geral,
        graph=_montar(ConfigGraph, bruto.get("graph", {}), "graph"),
        email=_montar(ConfigEmail, bruto.get("email", {}), "email"),
        planilha_precos=_montar(ConfigPlanilhaPrecos, bruto.get("planilha_precos", {}), "planilha_precos"),
        cmd=_montar(ConfigCMD, bruto.get("cmd", {}), "cmd"),
        rotinas=_montar(ConfigRotinas, bruto.get("rotinas", {}), "rotinas"),
        regras=_montar(ConfigRegras, bruto.get("regras", {}), "regras"),
        notificacao=_montar(ConfigNotificacao, bruto.get("notificacao", {}), "notificacao"),
        pasta_dados=pasta,
    )
    if geral.modo not in ("local", "nuvem"):
        raise ErroConfig("[geral] modo deve ser \"local\" ou \"nuvem\"")
    obrigatorios = [(cfg.email.remetente, "email.remetente"), (cfg.cmd.url_serie, "cmd.url_serie")]
    if cfg.nuvem:
        obrigatorios += [(cfg.graph.tenant_id, "graph.tenant_id"), (cfg.graph.client_id, "graph.client_id"),
                         (cfg.graph.caixa, "graph.caixa")]
    else:
        obrigatorios += [(cfg.rotinas.caminho, "rotinas.caminho")]
    for texto, nome in obrigatorios:
        if not texto or texto.startswith("<"):
            secao, chave = nome.split(".")
            raise ErroConfig(
                f"Preencha {nome} (no config.toml ou na variável {PREFIXO_AMBIENTE}{secao.upper()}__{chave.upper()})"
            )
    return cfg
