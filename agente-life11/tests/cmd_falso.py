"""Servidor que imita a página de série do CMD, para testar a automação do navegador.

Imita: tela de login, tabela Data / Valor Atual / Novo Valor com "nd",
botão Salvar com confirm() de recotização e mensagem de sucesso.
"""
from __future__ import annotations

import html
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs

USUARIO, SENHA = "teste", "segredo"


class EstadoCMD:
    def __init__(self, valores: dict[str, str], layout: str = "tabela"):
        self.valores = dict(valores)  # "dd/mm/aaaa" -> texto exibido ("nd" ou número)
        self.layout = layout          # "tabela" (genérico) ou "cmd" (igual ao site real)
        self.atraso_salvar = 0.0      # segundos que o Salvar demora (recotização)
        self.mensagem_sucesso = True  # se a página mostra "sucesso" depois de salvar
        self.so_primeira = False      # simula um salvamento interrompido no meio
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


def _pagina_serie_cmd(estado: EstadoCMD, mensagem=""):
    """Mesmo formato do CMD real: linhas em <div>, data em campo oculto data_valorN."""
    linhas = []
    itens = sorted(estado.valores.items(), key=lambda kv: kv[0][6:] + kv[0][3:5] + kv[0][:2], reverse=True)
    for n, (data, valor) in zip(range(len(itens), 0, -1), itens):
        linhas.append(
            f'<br clear="all"><div style="float: left; width: 90px;"><label>{data}</label></div>'
            f'<div style="display:none;"><div><label for="data_valor{n}"></label></div>'
            f'<div><input type="text" value="{data}" name="data_valor{n}" size="1"></div></div>'
            f'<div style="float: left; width: 190px; text-align: right;"><label>{html.escape(valor)}</label></div>'
            f'<div style="float: left; width: 0px;"><label for="novo_valor{n}"></label></div>'
            f'<div style="float: left;"><input type="text" value="" name="novo_valor{n}" class="precos"></div>'
        )
    return f"""<html><body><div class="menu">Fixed Income Screener 11/12/2026</div>
<div id="aviso">{mensagem}</div>
<form name="MinhaSerie001" action="#" method="POST" enctype="multipart/form-data">
<table id="TABLE_8"><tbody><tr><th>Série de Preços: X</th></tr><tr><td>
  <div><label>Data</label></div><div><label>Valor Atual</label></div><div><label>Novo Valor</label></div>
  <div><input type="submit" name="CRIA_SALVA_SERIE" id="CRIA_SALVA_SERIE" value="Salvar" onclick=""></div>
  {''.join(linhas)}
</td></tr></tbody></table></form>
<script>
  if (false) {{ data_json.status == 'sucesso' }}
  document.getElementById('CRIA_SALVA_SERIE').addEventListener('click', function (e) {{
    if (!confirm("Esta operação pode recotizar as carteiras que possuem a série. Deseja continuar?")) e.preventDefault();
  }});
</script></body></html>"""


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
            bruto = self.rfile.read(n)
            tipo = self.headers.get("Content-Type", "")
            if tipo.startswith("multipart/form-data"):
                from email.parser import BytesParser
                from email.policy import default
                msg = BytesParser(policy=default).parsebytes(
                    b"Content-Type: " + tipo.encode() + b"\r\n\r\n" + bruto)
                return {parte.get_param("name", header="content-disposition"): parte.get_content().strip()
                        for parte in msg.iter_parts()}
            return {k: v[0] for k, v in parse_qs(bruto.decode("utf-8")).items()}

        def do_GET(self):
            if self.path.startswith("/MinhaSerie001.php"):
                if not self._logado():
                    return self._responder("", {"Location": "/login.php"}, 302)
                pagina = _pagina_serie_cmd if estado.layout == "cmd" else _pagina_serie
                return self._responder(pagina(estado))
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
                if estado.layout == "cmd":
                    novos = {form[f"data_valor{k[10:]}"]: v for k, v in form.items()
                             if k.startswith("novo_valor") and v.strip()}
                    estado.envios.append(novos)
                    if estado.so_primeira:
                        primeira = min(novos, key=lambda d: d[6:] + d[3:5] + d[:2])
                        novos = {primeira: novos[primeira]}
                    time.sleep(estado.atraso_salvar)
                    estado.valores.update(novos)
                    msg = "Cotas atualizadas com sucesso!" if estado.mensagem_sucesso else ""
                    return self._responder(_pagina_serie_cmd(estado, msg))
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
