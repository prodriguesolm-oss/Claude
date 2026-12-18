"""Usuário e senha do CMD, guardados no Gerenciador de Credenciais do Windows.

Nunca coloque a senha no config.toml nem no código.
"""
from __future__ import annotations

import getpass
import os

from .config import ErroConfig


def obter(servico: str) -> tuple[str, str]:
    usuario = os.environ.get("LIFE11_CMD_USUARIO")
    senha = os.environ.get("LIFE11_CMD_SENHA")
    if usuario and senha:
        return usuario, senha
    try:
        import keyring

        usuario = keyring.get_password(servico, "usuario")
        senha = keyring.get_password(servico, "senha")
    except Exception:
        usuario = senha = None
    if not usuario or not senha:
        raise ErroConfig(
            "Credenciais do CMD não configuradas. No computador: python -m life11 --configurar-credenciais. "
            "Na nuvem: variáveis LIFE11_CMD_USUARIO e LIFE11_CMD_SENHA nas configurações do ambiente."
        )
    return usuario, senha


def configurar(servico: str) -> None:
    import keyring

    print("Credenciais do CMD (ficam no Gerenciador de Credenciais do Windows).")
    usuario = input("Usuário do CMD: ").strip()
    senha = getpass.getpass("Senha do CMD (não aparece ao digitar): ")
    if not usuario or not senha:
        raise SystemExit("Usuário e senha são obrigatórios.")
    keyring.set_password(servico, "usuario", usuario)
    keyring.set_password(servico, "senha", senha)
    print(f"Credenciais salvas (serviço '{servico}').")
