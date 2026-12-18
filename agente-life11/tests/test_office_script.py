"""Testa o Office Script (TypeScript) com Node, numa pasta de trabalho falsa."""
import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

from test_rotinas import ROTINA, _coluna

RAIZ = Path(__file__).resolve().parent.parent
SCRIPT = RAIZ / "scripts" / "office-script-marcar-rotina.ts"
HARNESS = Path(__file__).with_name("office_script_harness.mjs")
pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="Node.js não disponível")


def rodar(coluna, mensagem, tmp_path):
    arq = tmp_path / "coluna.json"
    arq.write_text(json.dumps(coluna), encoding="utf-8")
    r = subprocess.run(["node", "--experimental-strip-types", "--no-warnings", str(HARNESS), str(SCRIPT),
                        str(arq), mensagem], capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr
    return json.loads(r.stdout.strip().splitlines()[-1])


def test_marca_ok_com_data(tmp_path):
    msg = "<html><body><p>LIFE11|data=2026-12-18|status=OK|obs=16/12/2026|fim</p><p>Mensagem</p></body></html>"
    r = rodar(_coluna(), msg, tmp_path)
    assert r["escritas"] == {"C31": "✔", "D31": 46372}      # sexta-feira, serial de 16/12/2026
    assert r["formatos"] == {"D31": "dd/mm/yyyy"}


def test_marca_falha_com_texto(tmp_path):
    msg = "LIFE11|data=2026-12-14|status=FALHA|obs=Atraso: último preço recebido 01/12/2026 (9 d.u.)|fim\nresto"
    r = rodar(_coluna(), msg, tmp_path)
    assert r["escritas"] == {"C7": "✖", "D7": "Atraso: último preço recebido 01/12/2026 (9 d.u.)"}


def test_fim_de_semana_e_mensagem_invalida(tmp_path):
    assert rodar(_coluna(), "LIFE11|data=2026-12-19|status=OK|obs=x|fim", tmp_path)["escritas"] == {}
    assert "não tem a linha" in rodar(_coluna(), "texto qualquer", tmp_path)["erro"]


@pytest.mark.skipif(not os.environ.get("LIFE11_ROTINAS_XLSX"), reason="planilha real não informada")
def test_planilha_real(tmp_path):
    import openpyxl

    ws = openpyxl.load_workbook(os.environ["LIFE11_ROTINAS_XLSX"], data_only=True)["Rotinas Semanais"]
    coluna = [ws.cell(row=r, column=2).value for r in range(1, ws.max_row + 1)]
    for dia, linha in zip(range(14, 19), [7, 27, 47, 67, 87]):
        r = rodar(coluna, f"LIFE11|data=2026-12-{dia}|status=OK|obs=11/12/2026|fim", tmp_path)
        assert r["escritas"] == {f"C{linha}": "✔", f"D{linha}": 46367}


def test_mensagem_html_do_outlook_com_quebra_de_linha(tmp_path):
    msg = ('<html><head><meta charset="utf-8"></head><body><div>LIFE11|data=2026-12-15|status=OK|'
           'obs=16/12/2026 · divergência planilha x CMD em 10/12|fim<br>Mensagem automática</div></body></html>')
    r = rodar(_coluna(), msg, tmp_path)
    assert r["escritas"] == {"C13": "✔", "D13": "16/12/2026 · divergência planilha x CMD em 10/12"}
