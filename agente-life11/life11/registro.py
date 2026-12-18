"""Log em arquivo (um por dia) e, quando houver console, também na tela."""
from __future__ import annotations

import logging
import sys
import time
from datetime import date
from pathlib import Path

DIAS_GUARDAR_LOGS = 90


def configurar(pasta_logs: Path) -> tuple[logging.Logger, Path]:
    pasta_logs.mkdir(parents=True, exist_ok=True)
    caminho = pasta_logs / f"agente_{date.today():%Y-%m-%d}.log"
    log = logging.getLogger("life11")
    log.setLevel(logging.INFO)
    log.handlers.clear()
    formato = logging.Formatter("%(asctime)s %(levelname)s %(message)s", "%d/%m/%Y %H:%M:%S")
    arquivo = logging.FileHandler(caminho, encoding="utf-8")
    arquivo.setFormatter(formato)
    log.addHandler(arquivo)
    if sys.stderr is not None:  # pythonw (Agendador de Tarefas) não tem console
        tela = logging.StreamHandler(sys.stderr)
        tela.setFormatter(formato)
        log.addHandler(tela)
    limite = time.time() - DIAS_GUARDAR_LOGS * 86400
    for antigo in pasta_logs.glob("agente_*.log"):
        try:
            if antigo.stat().st_mtime < limite:
                antigo.unlink()
        except OSError:
            pass
    return log, caminho
