"""Servidor que imita a página de série do CMD, para testar a automação do navegador.

Imita: tela de login, tabela Data / Valor Atual / Novo Valor com "nd",
botão Salvar com confirm() de recotização e mensagem de sucesso.
"""
from __future__ import annotations

import html
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs

USUARIO, SENHA = "teste", "segredo"


class EstadoCMD:
    def __init__(self, valores: dict[str, str]):
        self.valores = dict(valores)  # "dd/mm/aaaa" -> texto exibido ("nd" ou número)
        self.envios: list[dict] = []
        self.logins = 0


def _pagina_login(erro=""):
    return f"""<html><body><h1>ComDinheiro</h1>{erro}
<form method="post" action="/login.php">
  <input type="hidden" name="origem" value="x">
  Usuário <input name="usuario"> Senha <input type="password" name="senha">
  <input type="submit" value="Entrar">
</form><a href="#">Esqueci minha senha</a></body></html>"""


def _pagina_serie(estado: EstadoCMD, mensagem=""):
    linhas = []
    for data, valor in estado.valores.items():
        d, m, a = data.split("/")
        linhas.append(
            f"<tr><td><input type='checkbox' name='sel_{a}{m}{d}'></td><td>{data}</td>"
            f"<td>{html.escape(valor)}</td>"
            f"<td><input type='text' name='valor_{a}{m}{d}' size='12'></td></tr>"
        )
    return f"""<html><body>
<table id="layout"><tr><td>Menu</td><td>Atualizado em 18/12/2026</td></tr>
<tr><td>Minhas Séries</td><td>
  <div>{mensagem}</div>
  <form method="post" action="/MinhaSerie001.php?operacao=atualizar">
    <table class="serie" border="1">
      <tr><th></th><th>Data</th><th>Valor Atual</th><th>Novo Valor</th></tr>
      {''.join(linhas)}
    </table>
    <input type="button" value="Salvar" onclick="if (confirm('Esta operação pode recotizar as carteiras que possuem a série. Deseja continuar?')) {{ this.form.submit(); }}">
  </form>
</td></tr></table></body></html>"""


def criar_servidor(estado: EstadoCMD):
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _logado(self):
            return "sess=ok" in (self.headers.get("Cookie") or "")

        def _responder(self, corpo: str, cabecalhos=None, codigo=200):
            dados = corpo.encode("utf-8")
            self.send_response(codigo)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            for k, v in (cabecalhos or {}).items():
                self.send_header(k, v)
            self.send_header("Content-Length", str(len(dados)))
            self.end_headers()
            self.wfile.write(dados)

        def _form(self):
            n = int(self.headers.get("Content-Length") or 0)
            return {k: v[0] for k, v in parse_qs(self.rfile.read(n).decode("utf-8")).items()}

        def do_GET(self):
            if self.path.startswith("/MinhaSerie001.php"):
                if not self._logado():
                    return self._responder("", {"Location": "/login.php"}, 302)
                return self._responder(_pagina_serie(estado))
            if self.path.startswith("/login.php"):
                return self._responder(_pagina_login())
            return self._responder("<html><body>Início</body></html>")

        def do_POST(self):
            form = self._form()
            if self.path.startswith("/login.php"):
                if form.get("usuario") == USUARIO and form.get("senha") == SENHA:
                    estado.logins += 1
                    return self._responder("", {"Location": "/home.php", "Set-Cookie": "sess=ok; Path=/"}, 302)
                return self._responder(_pagina_login("<b>Usuário ou senha inválidos</b>"))
            if self.path.startswith("/MinhaSerie001.php"):
                if not self._logado():
                    return self._responder("", {"Location": "/login.php"}, 302)
                novos = {k: v for k, v in form.items() if k.startswith("valor_") and v.strip()}
                estado.envios.append(novos)
                for k, v in novos.items():
                    a, m, d = k[6:10], k[10:12], k[12:14]
                    estado.valores[f"{d}/{m}/{a}"] = v.strip()
                return self._responder(_pagina_serie(estado, "Cotas atualizadas com sucesso!"))
            return self._responder("", codigo=404)

    servidor = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=servidor.serve_forever, daemon=True).start()
    return servidor, f"http://127.0.0.1:{servidor.server_address[1]}"
