"""Leitura do arquivo de configuração (config.toml)."""
from __future__ import annotations

import tomllib
from dataclasses import dataclass, field, fields
from pathlib import Path

PASTA_PROJETO = Path(__file__).resolve().parent.parent
CONFIG_PADRAO = PASTA_PROJETO / "config.toml"


class ErroConfig(Exception):
    pass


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
    servico_credencial: str = "agente-life11-cmd"


@dataclass
class ConfigRotinas:
    caminho: str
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
    email: ConfigEmail
    planilha_precos: ConfigPlanilhaPrecos
    cmd: ConfigCMD
    rotinas: ConfigRotinas
    regras: ConfigRegras
    notificacao: ConfigNotificacao
    pasta_dados: Path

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


def carregar(caminho: Path | str | None = None) -> Config:
    caminho = Path(caminho) if caminho else CONFIG_PADRAO
    if not caminho.exists():
        raise ErroConfig(
            f"Arquivo de configuração não encontrado: {caminho}. "
            "Copie config.example.toml para config.toml e preencha."
        )
    dados = caminho.read_bytes()
    try:
        texto = dados.decode("utf-8-sig")  # aceita arquivo salvo com BOM pelo Bloco de Notas
    except UnicodeDecodeError:
        texto = dados.decode("cp1252")    # salvo como ANSI
    try:
        bruto = tomllib.loads(texto)
    except tomllib.TOMLDecodeError as e:
        raise ErroConfig(f"config.toml inválido: {e}") from None
    return de_dicionario(bruto, base=caminho.parent)


def de_dicionario(bruto: dict, base: Path = PASTA_PROJETO) -> Config:
    pasta = Path(bruto.get("geral", {}).get("pasta_dados", "dados"))
    if not pasta.is_absolute():
        pasta = base / pasta
    cfg = Config(
        email=_montar(ConfigEmail, bruto.get("email", {}), "email"),
        planilha_precos=_montar(ConfigPlanilhaPrecos, bruto.get("planilha_precos", {}), "planilha_precos"),
        cmd=_montar(ConfigCMD, bruto.get("cmd", {}), "cmd"),
        rotinas=_montar(ConfigRotinas, bruto.get("rotinas", {}), "rotinas"),
        regras=_montar(ConfigRegras, bruto.get("regras", {}), "regras"),
        notificacao=_montar(ConfigNotificacao, bruto.get("notificacao", {}), "notificacao"),
        pasta_dados=pasta,
    )
    for texto, nome in [
        (cfg.email.remetente, "email.remetente"),
        (cfg.cmd.url_serie, "cmd.url_serie"),
        (cfg.rotinas.caminho, "rotinas.caminho"),
    ]:
        if not texto or texto.startswith("<"):
            raise ErroConfig(f"Preencha {nome} no config.toml")
    return cfg
