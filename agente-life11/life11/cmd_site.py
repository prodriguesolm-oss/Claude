"""Automação da página de atualização de série do CMD (ComDinheiro) com Playwright.

A página não tem API documentada para isso, então o agente faz o que uma
pessoa faria: entra com usuário e senha, lê a tabela (Data / Valor atual /
Novo Valor), digita os preços nas linhas "nd", clica em Salvar, confirma o
aviso de recotização e espera a mensagem de sucesso.

Os seletores são genéricos (procuram a tabela pelo formato das datas e o
botão pelo texto "Salvar"), para resistir a pequenas mudanças de layout.
Use `python -m life11 --inspecionar` para ver o que o agente enxerga.
"""
from __future__ import annotations

import glob
import os
import time
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path

from .config import ConfigCMD
from .numeros import detectar_separador, formatar, para_decimal
from .planilha_precos import para_data
from .plano import LinhaSerie


class ErroCMD(Exception):
    pass


# Login do CMD: o próprio site envia este formulário para LogIn001.php e lê o
# código que vem depois de "C0md1nh3ir0:" na resposta.
_MARCA_LOGIN = "C0md1nh3ir0:"
_RECUSAS_LOGIN = {
    "falha": "usuário ou senha inválidos",
    "falha_start_recaptcha": "usuário ou senha inválidos (e o CMD passou a pedir reCAPTCHA)",
    "falha_caractere": "caracteres inválidos no campo usuário",
    "ativar": "usuário registrado porém não ativado",
    "falha_ip": "acesso bloqueado para o IP de origem (Erro f12d47)",
    "falha_captcha": "o CMD exigiu reCAPTCHA",
    "go_to_2fa": "o CMD pediu verificação em duas etapas (2FA) para este usuário",
}


_JS_LER_TABELA = r"""
() => {
  const reData = /^\s*(\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2})\s*$/;
  const norm = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const editavel = el => {
    const t = (el.getAttribute('type') || 'text').toLowerCase();
    return ['text', 'number', 'tel', ''].includes(t) && !el.disabled && !el.readOnly;
  };
  // Coluna "Novo Valor" e "Valor Atual" pelo cabeçalho, quando existir.
  let colNovo = -1, colAtual = -1;
  for (const cel of document.querySelectorAll('th, td')) {
    const t = norm(cel.innerText).trim();
    if (t.length > 40) continue;
    if (colNovo < 0 && /novo\s*valor/.test(t)) colNovo = cel.cellIndex;
    else if (colAtual < 0 && /valor\s*atual|^valor$/.test(t)) colAtual = cel.cellIndex;
  }
  const saida = [];
  // Layout atual do CMD (Minha Série de Dados): cada linha tem um campo oculto
  // "data_valorN" com a data, um rótulo com o valor atual e o campo "novo_valorN".
  const ocultos = Array.from(document.querySelectorAll('input[name^="data_valor"]'));
  if (ocultos.length) {
    for (const oc of ocultos) {
      const n = oc.name.replace('data_valor', '');
      const campo = document.querySelector(`input[name="novo_valor${n}"]`);
      const caixa = oc.closest('div[style*="display:none"], div[style*="display: none"]') || oc.parentElement;
      let atual = '';
      for (let el = caixa.nextElementSibling; el; el = el.nextElementSibling) {
        if (el.querySelector('input')) break;
        const t = (el.innerText || el.textContent || '').trim();
        if (t !== '') { atual = t; break; }
      }
      let marcador = null;
      if (campo && editavel(campo)) { marcador = 'n' + n; campo.setAttribute('data-agente-life11', marcador); }
      saida.push({data: (oc.value || '').trim(), atual: atual, marcador: marcador,
                  nome: campo ? campo.name : ''});
    }
    return saida;
  }
  // Layout genérico: tabela com linhas Data | Valor atual | Novo valor.
  document.querySelectorAll('tr').forEach((tr, i) => {
    const cels = Array.from(tr.cells || []);
    if (cels.length < 2) return;
    let iData = -1, txtData = null;
    for (let k = 0; k < cels.length; k++) {
      const t = (cels[k].innerText || '').trim();
      if (reData.test(t)) { iData = k; txtData = t; break; }
    }
    if (iData < 0) return;
    let campo = null;
    if (colNovo >= 0 && cels[colNovo]) {
      campo = Array.from(cels[colNovo].querySelectorAll('input')).find(editavel) || null;
    }
    if (!campo) {
      const todos = Array.from(tr.querySelectorAll('input')).filter(editavel);
      campo = todos.length ? todos[todos.length - 1] : null;
    }
    let atual = null;
    if (colAtual >= 0 && colAtual !== iData && cels[colAtual] &&
        !cels[colAtual].querySelector('input')) {
      const t = (cels[colAtual].innerText || '').trim();
      if (!reData.test(t)) atual = t;
    }
    if (atual === null) {
      atual = '';
      for (let k = iData + 1; k < cels.length; k++) {
        if (cels[k].querySelector('input, select, button')) continue;
        const t = (cels[k].innerText || '').trim();
        if (t !== '') { atual = t; break; }
      }
    }
    let marcador = null;
    if (campo) { marcador = 'l' + i; campo.setAttribute('data-agente-life11', marcador); }
    saida.push({data: txtData, atual: atual, marcador: marcador,
                nome: campo ? (campo.name || campo.id || '') : ''});
  });
  return saida;
}
"""

_SEL_SALVAR = (
    'input[type="submit"][value*="Salvar" i], input[type="button"][value*="Salvar" i], '
    'button:has-text("Salvar"), a:has-text("Salvar")'
)
_SEL_USUARIO = 'input[type="text"], input[type="email"], input:not([type])'
_SEL_ENTRAR = (
    'button[type="submit"], input[type="submit"], input[type="image"], '
    'button:has-text("Entrar"), button:has-text("Login"), a:has-text("Entrar")'
)


def _chromium_preinstalado() -> str:
    """Chromium que já vem no contêiner da nuvem (se houver)."""
    achados = sorted(glob.glob("/opt/pw-browsers/chromium-*/chrome-linux64/chrome"))
    return achados[-1] if achados else ""


class SessaoCMD:
    def __init__(self, cfg: ConfigCMD, usuario: str, senha: str, pasta_diagnostico: Path, log):
        self.cfg = cfg
        self._usuario = usuario
        self._senha = senha
        self.pasta_diagnostico = pasta_diagnostico
        self.log = log
        self.timeout_ms = cfg.timeout_segundos * 1000
        self.dialogos: list[str] = []
        self.arquivos_diagnostico: list[Path] = []
        self._aceitar_dialogos = False
        self.frame = None
        self.separador = "."
        self._pw = self._navegador = self.page = None

    # ---------------------------------------------------------------- ciclo
    def __enter__(self):
        from playwright.sync_api import sync_playwright

        self._pw = sync_playwright().start()
        opcoes = {"headless": self.cfg.headless}
        caminho = self.cfg.caminho_navegador or _chromium_preinstalado()
        if self.cfg.navegador in ("msedge", "chrome") and not self.cfg.caminho_navegador:
            opcoes["channel"] = self.cfg.navegador
        elif caminho:
            opcoes["executable_path"] = caminho
        proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
        if proxy and self.cfg.navegador == "chromium":
            # Na nuvem, toda saída para a internet passa pelo proxy do ambiente.
            opcoes["proxy"] = {"server": proxy, "bypass": "localhost,127.0.0.1"}
        self._navegador = self._pw.chromium.launch(**opcoes)
        self._contexto = self._navegador.new_context(locale="pt-BR", viewport={"width": 1400, "height": 900})
        self.page = self._contexto.new_page()
        self.page.set_default_timeout(self.timeout_ms)
        self.page.on("dialog", self._ao_dialogo)
        return self

    def __exit__(self, tipo, erro, tb):
        if erro is not None and self.page is not None:
            try:
                arquivos = self.salvar_diagnostico("erro")
                self.log.error("Diagnóstico do CMD salvo em: %s", ", ".join(map(str, arquivos)))
            except Exception as e:  # pragma: no cover
                self.log.warning("Não consegui salvar diagnóstico do CMD: %s", e)
        try:
            if self._navegador:
                self._navegador.close()
        finally:
            if self._pw:
                self._pw.stop()
        return False

    def _ao_dialogo(self, dialogo):
        self.dialogos.append(dialogo.message)
        self.log.info("Aviso do CMD: %s", dialogo.message)
        if self._aceitar_dialogos or dialogo.type == "alert":
            dialogo.accept()
        else:
            dialogo.dismiss()

    # ---------------------------------------------------------------- login
    def _campo_senha_visivel(self):
        for fr in self.page.frames:
            try:
                campos = fr.locator('input[type="password"]')
                for i in range(campos.count()):
                    if campos.nth(i).is_visible():
                        return fr, campos.nth(i)
            except Exception:
                continue
        return None, None

    def _aguardar_carregar(self):
        try:
            self.page.wait_for_load_state("networkidle", timeout=self.timeout_ms)
        except Exception:
            pass

    def _entrar(self, fr, campo_senha):
        self.log.info("Fazendo login no CMD")
        form = campo_senha.locator("xpath=ancestor::form[1]")
        escopo = form if form.count() else fr.locator("body")
        candidatos = escopo.locator(_SEL_USUARIO)
        campo_usuario = next(
            (candidatos.nth(i) for i in range(candidatos.count()) if candidatos.nth(i).is_visible()),
            None,
        )
        if campo_usuario is None:
            raise ErroCMD("Não encontrei o campo de usuário na tela de login do CMD.")
        campo_usuario.fill(self._usuario)
        campo_senha.fill(self._senha)
        # Caixas obrigatórias (ex.: aceite de termos) precisam estar marcadas.
        caixas = escopo.locator('input[type="checkbox"][required]')
        for i in range(caixas.count()):
            if caixas.nth(i).is_visible() and not caixas.nth(i).is_checked():
                caixas.nth(i).check()
        botoes = escopo.locator(_SEL_ENTRAR)
        botao = next((botoes.nth(i) for i in range(botoes.count()) if botoes.nth(i).is_visible()), None)
        if botao is not None:
            botao.click()
        else:
            campo_senha.press("Enter")
        self._aguardar_carregar()

    def _entrar_pelo_formulario_do_site(self) -> bool:
        """Faz, de dentro da página de login, o mesmo pedido que o botão Entrar do CMD faz.

        Roda no próprio navegador (mesmos cookies e proxy do Windows/da nuvem).
        Retorna False se a resposta não tiver o formato esperado (aí tenta pela tela).
        """
        try:
            resposta = self.page.evaluate(
                """async ([usuario, senha]) => {
                    let recaptcha = false;
                    try {
                        const r = await fetch('/home4/api/recaptcha.php');
                        if (r.ok) recaptcha = !!(await r.json()).use_recaptcha;
                    } catch (e) {}
                    if (recaptcha) return {recaptcha: true, texto: ''};
                    const r = await fetch(`/LogIn001.php?h=${window.innerHeight}&w=${window.innerWidth}`, {
                        method: 'POST',
                        headers: {'Content-Type': 'application/x-www-form-urlencoded'},
                        body: new URLSearchParams({textUser: usuario, textSenha: senha,
                                                   Login: 'login', 'g-recaptcha-response': ''}),
                    });
                    return {recaptcha: false, texto: await r.text()};
                }""",
                [self._usuario, self._senha],
            )
        except Exception as e:
            self.log.warning("Login direto no CMD indisponível (%s); tentando pela tela", e)
            return False
        if resposta.get("recaptcha"):
            raise ErroCMD("O CMD está exigindo reCAPTCHA no login; o agente não consegue entrar sozinho.")
        corpo = resposta.get("texto") or ""
        pos = corpo.rfind(_MARCA_LOGIN)
        if pos < 0:
            return False
        codigo = corpo[pos + len(_MARCA_LOGIN):].strip()
        if codigo in _RECUSAS_LOGIN:
            raise ErroCMD(f"Login no CMD recusado: {_RECUSAS_LOGIN[codigo]}.")
        self.log.info("Login no CMD aceito")
        return True

    def abrir_serie(self):
        self.page.goto(self.cfg.url_serie, wait_until="domcontentloaded")
        self._aguardar_carregar()
        fr, senha = self._campo_senha_visivel()
        if senha is not None:
            if not self._entrar_pelo_formulario_do_site():
                self._entrar(fr, senha)
            self.page.goto(self.cfg.url_serie, wait_until="domcontentloaded")
            self._aguardar_carregar()
            if self._campo_senha_visivel()[1] is not None:
                raise ErroCMD("Login no CMD falhou: a tela de login continua aparecendo (usuário/senha?).")

    # ---------------------------------------------------------------- leitura
    def ler_serie(self, pagina=None) -> list[LinhaSerie]:
        melhor_frame, melhor = None, []
        for fr in (pagina or self.page).frames:
            try:
                linhas = fr.evaluate(_JS_LER_TABELA)
            except Exception:
                continue
            if len(linhas) > len(melhor):
                melhor_frame, melhor = fr, linhas
        self.frame = melhor_frame
        if self.cfg.separador_decimal in (",", "."):
            self.separador = self.cfg.separador_decimal
        else:
            self.separador = detectar_separador(l["atual"] for l in melhor)
        serie = []
        for bruto in melhor:
            d = para_data(bruto["data"])
            if d is None:
                continue
            serie.append(LinhaSerie(
                data=d,
                valor_atual=para_decimal(bruto["atual"], self.separador),
                texto_atual=bruto["atual"],
                marcador=bruto["marcador"],
                nome_campo=bruto["nome"],
            ))
        self.log.info("CMD: %d linhas lidas na tabela da série (separador decimal '%s')",
                      len(serie), self.separador)
        return serie

    # ---------------------------------------------------------------- gravação
    def preencher_e_salvar(self, itens: list[tuple[date, Decimal]]):
        por_data = {l.data: l for l in self.ler_serie()}
        for d, valor in itens:
            linha = por_data.get(d)
            if linha is None or not linha.editavel:
                raise ErroCMD(f"Campo 'Novo Valor' de {d:%d/%m/%Y} não encontrado na página.")
            texto = formatar(valor, self.separador, self.cfg.casas_decimais)
            campo = self.frame.locator(f'[data-agente-life11="{linha.marcador}"]')
            campo.fill(texto)
            campo.dispatch_event("change")
            lido = campo.input_value()
            if para_decimal(lido, self.separador) != para_decimal(texto, self.separador):
                raise ErroCMD(f"O campo de {d:%d/%m/%Y} ficou com '{lido}' em vez de '{texto}'.")
            self.log.info("CMD: %s <- %s", d.strftime("%d/%m/%Y"), texto)

        botao = self._botao_salvar()
        self.dialogos.clear()
        self._aceitar_dialogos = True
        respostas = []

        def ao_responder(resposta):
            pedido = resposta.request
            if pedido.method == "POST" and pedido.resource_type == "document":
                respostas.append(resposta)

        self.page.on("response", ao_responder)
        inicio = time.monotonic()
        try:
            botao.click(no_wait_after=True)
            self._aguardar_fim_do_salvamento(respostas, inicio)
        finally:
            self._aceitar_dialogos = False
            self.page.remove_listener("response", ao_responder)
        if not any("recotizar" in m.lower() for m in self.dialogos):
            self.log.warning("O CMD não mostrou o aviso de recotização esperado (avisos: %s)", self.dialogos)

    def _botao_salvar(self):
        frames = [self.frame] + [f for f in self.page.frames if f is not self.frame]
        for fr in frames:
            if fr is None:
                continue
            botoes = fr.locator(_SEL_SALVAR)
            for i in range(botoes.count()):
                if botoes.nth(i).is_visible():
                    return botoes.nth(i)
        raise ErroCMD("Não encontrei o botão 'Salvar' na página do CMD.")

    def _aguardar_fim_do_salvamento(self, respostas: list, inicio: float):
        """Espera o CMD responder ao Salvar (a página recarrega quando termina).

        Salvar recotiza as carteiras que usam a série e pode levar minutos. Fechar
        o navegador antes da resposta pode interromper a gravação no meio, então
        a espera é longa. Quem confirma de verdade a gravação é a releitura da
        série depois (Agente), não a mensagem da tela.
        """
        limite = inicio + self.cfg.timeout_salvar_segundos
        proximo_log = inicio + 60
        while time.monotonic() < limite:
            if respostas:
                resposta = respostas[-1]
                try:
                    self.page.wait_for_load_state("load", timeout=max(1000, int((limite - time.monotonic()) * 1000)))
                except Exception:
                    pass
                segundos = int(time.monotonic() - inicio)
                if resposta.status >= 400:
                    raise ErroCMD(f"O CMD respondeu HTTP {resposta.status} ao salvar (após {segundos}s).")
                self.log.info("CMD terminou de salvar em %ss%s", segundos, self._mensagem_da_tela())
                return
            if any("sucesso" in m.lower() for m in self.dialogos):
                self.log.info("CMD confirmou a gravação em um aviso: %s", self.dialogos[-1])
                return
            if time.monotonic() >= proximo_log:
                self.log.info("Aguardando o CMD terminar de salvar (%ss)...", int(time.monotonic() - inicio))
                proximo_log += 60
            self.page.wait_for_timeout(1000)
        raise ErroCMD(
            f"O CMD não terminou de salvar em {self.cfg.timeout_salvar_segundos // 60} min."
        )

    def _mensagem_da_tela(self) -> str:
        """Linha da página que fale do resultado (só para o log)."""
        chaves = ("sucesso", "atualizad", "salv", "gravad", "erro", "falha")
        for fr in self.page.frames:
            try:
                for linha in fr.locator("body").inner_text(timeout=5000).splitlines():
                    texto = linha.strip()
                    if 0 < len(texto) < 200 and any(c in texto.lower() for c in chaves):
                        return f"; tela: {texto}"
            except Exception:
                continue
        return ""

    def reler_serie(self) -> list[LinhaSerie]:
        """Abre a série numa aba nova (sem interromper a aba onde foi feito o Salvar) e lê."""
        aba = self._contexto.new_page()
        frame_original = self.frame
        try:
            aba.goto(self.cfg.url_serie, wait_until="domcontentloaded")
            try:
                aba.wait_for_load_state("networkidle", timeout=self.timeout_ms)
            except Exception:
                pass
            return self.ler_serie(aba)
        finally:
            self.frame = frame_original
            aba.close()

    # ---------------------------------------------------------------- diagnóstico
    def salvar_diagnostico(self, rotulo: str) -> list[Path]:
        self.pasta_diagnostico.mkdir(parents=True, exist_ok=True)
        base = self.pasta_diagnostico / f"cmd_{datetime.now():%Y%m%d_%H%M%S}_{rotulo}"
        arquivos = []
        png = base.with_suffix(".png")
        self.page.screenshot(path=str(png))
        arquivos.append(png)
        for i, fr in enumerate(self.page.frames):
            try:
                html = base.parent / f"{base.name}_frame{i}.html"
                html.write_text(fr.content(), encoding="utf-8")
                arquivos.append(html)
            except Exception:
                continue
        self.arquivos_diagnostico += arquivos
        return arquivos
