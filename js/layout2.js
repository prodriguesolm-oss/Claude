// Layout 2 — Moderno, e a "pele" moderna que o Layout 3 também usa.
// O app.js só chama initLayout2 quando o layout escolhido NÃO é o 1 (Clássico): no Layout 1 nada daqui roda
// (este arquivo é carregado, mas não faz nada sozinho). Aqui é tudo visual e gesto: nenhum dado muda por conta
// própria — os botões continuam chamando as mesmas ações de sempre (favoritar, gostei, date, visitado).
//  - Ajustes (⚙) em toda tela: uma linha de navegação no topo de cada cabeçalho (título compacto + ⚙)
//  - títulos grandes que encolhem ao rolar: o título grande passa por baixo da linha de navegação (rolagem
//    nativa, sem mexer na posição da rolagem) e o título compacto aparece no meio
//  - só no Layout 2: Explorar com fotos maiores, ícones do que está marcado e ações por deslizar (★ 👍 ♥ ✓)
//  - transições suaves ao trocar de tela
import { html, ic, setHTML, toast } from './ui.js';
import { openSettings } from './sheets.js';
import { haptic } from './util.js';

const SCROLLED = 24; // mínimo de px rolados para o título grande dar lugar ao compacto
const NAMES = { agenda: 'Agenda', explore: 'Explorar', commitments: 'Compromissos', history: 'Histórico', summary: 'Resumo', tasks: 'To do', notes: 'Diário e Notas', today: 'Hoje', you: 'Você' };
const HINT_KEY = 'agentonator.l2.swipeHint'; // quantas vezes a dica de deslizar já apareceu (para de aparecer na 3ª)
const ROWS = '.list .row[data-act="open-place"], .list .row[data-act="open-event"]';
const NEW_ROWS = '.list .row[data-act="open-place"]:not([data-l2g]), .list .row[data-act="open-event"]:not([data-l2g])';

let inited = false;
let LAYOUT = '2';
let viewsEl = null;
let lastShown = null;
let measureRaf = 0;
const scrollPending = new Set();
let scrollRaf = 0;

const reduceMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const exploreEl = () => viewsEl?.querySelector(':scope > [data-view="explore"]');

/**
 * Liga o visual moderno (Layouts 2 e 3). Chamado uma vez pelo app.js antes da primeira tela;
 * chamar de novo não faz nada. Também cuida da tela que já estiver à vista.
 * api: { show, current, layout }
 */
export function initLayout2(api = {}) {
  if (inited) return;
  const layout = String(api.layout || document.documentElement.dataset.layout || '1');
  if (layout === '1') return;
  viewsEl = document.getElementById('views');
  if (!viewsEl) return;
  inited = true;
  LAYOUT = layout;
  cleanUrl();

  // ⚙ de qualquer tela abre os Ajustes; trocar Locais | Eventos mede o cabeçalho que apareceu
  document.addEventListener('click', (e) => {
    const t = e.target;
    if (!t?.closest) return;
    if (t.closest('.l2-gear') && viewsEl.contains(t)) { openSettings(); return; }
    if (t.closest('[data-act="side"]')) scheduleMeasure();
  });
  // título que encolhe: cada aba (section.view) é a que rola
  document.addEventListener('scroll', onAnyScroll, { capture: true, passive: true });
  window.addEventListener('resize', scheduleMeasure);
  document.addEventListener('ag:show', onShow);
  // no iPhone o efeito de toque (:active) dos botões só aparece se houver um ouvinte de toque; este não faz mais nada
  document.addEventListener('touchstart', () => {}, { passive: true });
  if (LAYOUT === '2') bindSwipe();
  // telas montadas depois (cada aba monta na 1ª vez que aparece) e listas redesenhadas
  new MutationObserver(onMutations).observe(viewsEl, { childList: true, subtree: true });

  syncAll();
  const cur = typeof api.current === 'function' ? api.current() : null;
  const el = cur && viewsEl.querySelector(`:scope > [data-view="${cur}"]`);
  if (el && !el.hidden) onShow({ detail: { id: cur, el } });
}

// O ?layout=2 do endereço já ficou gravado neste aparelho (layout.js). Tirando ele do endereço, o "recarregar"
// da troca de layout (Ajustes → Aparência) respeita a nova escolha em vez de voltar para a do endereço.
function cleanUrl() {
  try {
    const u = new URL(location.href);
    if (!u.searchParams.has('layout')) return;
    u.searchParams.delete('layout');
    history.replaceState(history.state, '', `${u.pathname}${u.search}${u.hash}`);
  } catch { /* sem history: tudo bem, só o recarregar segue o endereço */ }
}

function syncAll() {
  syncHeaders();
  if (LAYOUT === '2') { const ex = exploreEl(); if (ex) syncGlyphs(ex); }
}

const ours = (n) => n.nodeType === 1 && (n.classList.contains('l2-nav') || n.classList.contains('l2-glyphs'));
function onMutations(records) {
  // ignora o que nós mesmos acabamos de pôr (a linha de navegação e os ícones das linhas) e os redesenhos da
  // linha do tempo e da faixa de dias da Agenda (frequentes ao arrastar; lá não há cabeçalho nem linha do Explorar)
  const relevant = records.some((r) => {
    if (r.target.nodeType === 1 && r.target.closest('.ag-body, .ag-week, .l2-nav')) return false;
    return r.removedNodes.length > 0 || ![...r.addedNodes].every(ours);
  });
  if (!relevant) return;
  syncAll();
  if (LAYOUT === '2') afterRender();
  scheduleMeasure();
}

// ---------- cabeçalhos: linha de navegação (título compacto + ⚙) ----------

function syncHeaders() {
  for (const h of viewsEl.querySelectorAll('header.vh')) ensureNav(h);
  // Agenda (Dia): o botão de Ajustes que já existe ganha o ícone de engrenagem (sem botão novo)
  for (const b of viewsEl.querySelectorAll('.ag-tools [data-act="settings"]:not([data-l2-gear])')) {
    b.dataset.l2Gear = '1';
    setHTML(b, ic('gear', 'i sm'));
  }
}

function ensureNav(h) {
  let nav = h.firstElementChild;
  if (!nav?.classList.contains('l2-nav')) {
    nav = h.querySelector(':scope > .l2-nav');
    if (!nav) {
      nav = document.createElement('div');
      nav.className = 'l2-nav';
      setHTML(nav, html`<span class="l2-nav-t" aria-hidden="true"></span><button type="button" class="l2-gear" aria-label="Ajustes">${ic('gear', 'i')}</button>`);
    }
    h.insertBefore(nav, h.firstChild); // sempre o 1º filho direto do cabeçalho
  }
  for (const x of h.querySelectorAll(':scope > .l2-nav')) if (x !== nav) x.remove(); // nunca duplicada
  const t = titleOf(h);
  const span = nav.querySelector('.l2-nav-t');
  if (span && span.textContent !== t) span.textContent = t;
  const big = bigRowOf(h);
  if (big && !big.classList.contains('l2-big')) big.classList.add('l2-big');
}

/** o título da tela (o do título grande; o Explorar não tem: usa o nome da aba) */
function titleOf(h) {
  const t = h.querySelector(':scope > :not(.l2-nav) h1, :scope > h1')?.textContent.trim();
  if (t) return t;
  const sec = h.closest('#views > [data-view]');
  return NAMES[sec?.dataset.view] || '';
}

/** a linha do título grande: a 1ª depois da linha de navegação ([data-ref=title] das listas, .vh-row das outras) */
function bigRowOf(h) {
  for (const c of h.children) {
    if (c.classList.contains('l2-nav')) continue;
    return c.matches('[data-ref="title"], .vh-row') ? c : null;
  }
  return null;
}

// O cabeçalho continua preso no topo (como no Layout 1). Encolher é só transform/opacidade (ver layout2.css):
// mede a altura do título grande (--l2-t) e guarda na aba o quanto rolar para ele sair (sem deixar buraco).
function scheduleMeasure() { if (!measureRaf) measureRaf = requestAnimationFrame(measureVisible); }
function measureVisible() {
  measureRaf = 0;
  if (!viewsEl) return;
  for (const h of viewsEl.querySelectorAll(':scope > .view:not([hidden]) header.vh')) measure(h);
}
function measure(h) {
  if (!h.offsetParent) return; // escondido (outra aba / outro lado do Explorar)
  const big = h.querySelector(':scope > .l2-big');
  if (big) fitTitle(h, big);
  // Afazeres (dentro da Agenda) abre no meio da lista e tem o alternador Dia | Afazeres no título: fica parado
  const t = big && !h.closest('.ag-todos') ? big.offsetHeight : 0;
  const v = `${t}px`;
  if (h.style.getPropertyValue('--l2-t') !== v) h.style.setProperty('--l2-t', v);
  // o título grande só sai quando a lista já andou a altura dele: o conteúdo fica colado no cabeçalho menor
  const sec = h.closest('#views > .view');
  if (sec) { sec.l2Threshold = Math.max(SCROLLED, t); syncScrolled(sec); }
}

// Título grande comprido + botões do lado (ex.: "Diário e Notas" + ordenar + categorias): em vez de cortar o
// título, tenta nesta ordem — título um pouco menor; "ordenar" só com o ícone; os dois; sem a contagem; menor ainda.
const FIT_CLS = ['l2-fit1', 'l2-fit2', 'l2-fit3', 'l2-fit4'];
const FIT_STEPS = [[], ['l2-fit1'], ['l2-fit2'], ['l2-fit1', 'l2-fit2'], ['l2-fit1', 'l2-fit2', 'l2-fit3'], FIT_CLS];
function fitTitle(h, big) {
  const h1 = big.querySelector('h1');
  if (!h1) return;
  const sig = `${big.textContent}|${h.clientWidth}`; // só refaz quando o texto da linha ou a largura mudam
  if (h.dataset.l2fit === sig) return;
  h.dataset.l2fit = sig;
  for (const step of FIT_STEPS) {
    for (const c of FIT_CLS) h.classList.toggle(c, step.includes(c));
    if (h1.scrollWidth <= h1.clientWidth + 1) return;
  }
}

function onAnyScroll(e) {
  const el = e.target;
  if (el?.nodeType !== 1 || !el.classList.contains('view')) return;
  scrollPending.add(el);
  if (!scrollRaf) scrollRaf = requestAnimationFrame(flushScroll);
  if (sw.open && el.contains(sw.open.row) && !sw.g) closeOpen(); // rolar a lista fecha a linha aberta
}
function flushScroll() {
  scrollRaf = 0;
  for (const el of scrollPending) syncScrolled(el);
  scrollPending.clear();
}
/** .l2-moved: o conteúdo já passa por baixo do cabeçalho (vidro); .l2-scrolled: o título grande saiu (compacto) */
function syncScrolled(el) {
  const y = el.scrollTop;
  const moved = y > 1;
  const on = y > (el.l2Threshold || SCROLLED);
  if (moved !== el.classList.contains('l2-moved')) el.classList.toggle('l2-moved', moved);
  if (on !== el.classList.contains('l2-scrolled')) el.classList.toggle('l2-scrolled', on);
}

// ---------- troca de tela ----------

function onShow(e) {
  const { id, el } = e.detail || {};
  if (!el) return;
  syncAll();
  measureVisible();
  syncScrolled(el);
  if (sw.open && !el.contains(sw.open.row)) closeOpen();
  if (lastShown && lastShown !== id) enter(el);
  lastShown = id;
  if (LAYOUT === '2' && id === 'explore') maybeHint(el);
}

/** a tela que aparece surge suave (só opacidade e um leve subir do conteúdo; nada muda de tamanho) */
function enter(el) {
  if (reduceMotion()) return;
  el.classList.remove('l2-enter');
  void el.offsetWidth; // reinicia a animação
  el.classList.add('l2-enter');
  clearTimeout(el.l2EnterTimer);
  el.l2EnterTimer = setTimeout(() => el.classList.remove('l2-enter'), 340);
}

// ---------- Layout 2: Explorar — ícones do que está marcado (no lugar da coluna de botões) ----------

const GLYPH = (b) => (b.classList.contains('star') ? 'star' : b.classList.contains('heart') ? 'heart'
  : b.classList.contains('check') ? 'check' : b.classList.contains('dislike') ? 'dislike' : 'like');

/** cada linha nova ganha, no canto de cima, os ícones (só de ver) do que está ligado: ★ 👍/👎 ♥ ✓ */
function syncGlyphs(sec) {
  for (const row of sec.querySelectorAll(NEW_ROWS)) {
    row.dataset.l2g = '1'; // a linha é refeita a cada mudança: aí ela volta sem a marca e ganha os ícones de novo
    const main = row.querySelector(':scope > .row-main');
    const on = row.querySelectorAll(':scope > .tgls > .tgl.on');
    if (!main || !on.length) continue;
    const span = document.createElement('span');
    span.className = 'l2-glyphs';
    span.setAttribute('aria-hidden', 'true');
    for (const b of on) {
      const svg = b.querySelector('svg');
      if (!svg) continue;
      const g = svg.cloneNode(true);
      g.classList.add('l2-g', `l2-g-${GLYPH(b)}`);
      span.appendChild(g);
    }
    main.appendChild(span);
  }
}

// ---------- Layout 2: Explorar — deslizar a linha para a esquerda mostra ★ 👍 ♥ ✓ ----------
// A bandeja é a própria coluna de botões da linha (.tgls.v), redesenhada quando a linha tem .l2-open: os toques
// nela seguem pelo caminho de sempre (handleRowAction) e a lista redesenhada já volta fechada.

const sw = {
  g: null, // gesto em andamento
  open: null, // { row, key } — a linha aberta (só uma por vez)
  swallowUntil: 0, // engole o clique que termina um deslize (ou o toque que só fecha a linha aberta)
  pending: null, // { key, x, until } — botão da bandeja tocado: a linha redesenhada fecha devagar
  hinted: false,
};

const keyOf = (row) => `${row.dataset.act}:${row.dataset.id}`;
const dxOf = (row) => parseFloat(row.style.getPropertyValue('--l2-dx')) || 0;
const setDx = (row, x) => row.style.setProperty('--l2-dx', `${Math.round(x * 10) / 10}px`);
const trayW = (row) => row.querySelector(':scope > .tgls')?.offsetWidth || 236;
const swallow = () => { sw.swallowUntil = performance.now() + 650; };

function bindSwipe() {
  const sec = exploreEl();
  if (!sec) return;
  sec.addEventListener('pointerdown', onDown, { passive: true });
  sec.addEventListener('pointermove', onMove, { passive: true });
  sec.addEventListener('pointerup', onUp, { passive: true });
  sec.addEventListener('pointercancel', onCancel, { passive: true });
  document.addEventListener('pointerdown', onDocDown, { capture: true, passive: true });
  document.addEventListener('click', onDocClick, true);
}

/** leva a linha (com mola) até x: < 0 fica aberta; 0 fecha e, depois da animação, esconde a bandeja */
function settle(row, x) {
  row.classList.remove('l2-drag');
  clearTimeout(row.l2Timer);
  if (x < 0) {
    row.classList.remove('l2-peek');
    row.classList.add('l2-open', 'l2-held');
    setDx(row, x);
    sw.open = { row, key: keyOf(row) };
    return;
  }
  row.classList.remove('l2-held');
  setDx(row, 0);
  if (sw.open?.row === row) sw.open = null;
  row.l2Timer = setTimeout(() => { if (sw.g?.row !== row && sw.open?.row !== row) row.classList.remove('l2-open', 'l2-peek'); }, 460);
}

function closeOpen() {
  const o = sw.open;
  sw.open = null;
  if (o?.row.isConnected) settle(o.row, 0);
}

function onDocDown(e) {
  sw.swallowUntil = 0; // um toque novo começou: o "engolir" anterior não vale mais
  const o = sw.open;
  if (!o) return;
  if (!o.row.isConnected) { sw.open = null; return; }
  if (o.row.contains(e.target)) {
    // botão da bandeja: deixa o toque seguir; quando a lista for redesenhada, a linha fecha devagar
    if (e.target.closest('.tgls')) sw.pending = { key: o.key, x: dxOf(o.row), until: Date.now() + 1500 };
    return; // no resto da própria linha, onDown decide (arrastar de volta ou tocar para fechar)
  }
  closeOpen();
  if (e.target.closest?.('[data-view="explore"] .list')) swallow(); // tocar em outra linha só fecha a aberta (como no iOS)
}

function onDocClick(e) {
  if (!sw.swallowUntil || performance.now() > sw.swallowUntil) return;
  sw.swallowUntil = 0;
  e.preventDefault();
  e.stopPropagation();
}

function onDown(e) {
  if (sw.g || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const row = e.target.closest?.(ROWS);
  if (!row || e.target.closest('.tgls')) return; // botão da bandeja: é um toque normal
  const wasOpen = sw.open?.row === row;
  sw.g = { row, id: e.pointerId, x0: e.clientX, y0: e.clientY, base: wasOpen ? dxOf(row) : 0, wasOpen, dir: null, w: 0, x: 0, lastX: e.clientX, lastT: e.timeStamp, v: 0, raf: 0 };
}

function onMove(e) {
  const g = sw.g;
  if (!g || e.pointerId !== g.id) return;
  const dx = e.clientX - g.x0;
  const dy = e.clientY - g.y0;
  if (!g.dir) {
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
    if (Math.abs(dx) <= Math.abs(dy) * 1.15) { // é rolagem: fica com o navegador
      sw.g = null;
      if (g.wasOpen) closeOpen();
      return;
    }
    g.dir = 'h';
    g.w = trayW(g.row);
    if (sw.open && sw.open.row !== g.row) closeOpen();
    clearTimeout(g.row.l2Timer);
    g.row.classList.remove('l2-held', 'l2-peek');
    g.row.classList.add('l2-open', 'l2-drag');
    try { g.row.setPointerCapture(e.pointerId); } catch { /* o dedo já está "preso" à linha */ }
  }
  let x = g.base + dx;
  if (x > 0) x = Math.min(22, x * 0.3); // para a direita, fechada: só um pouco (resistência)
  else if (x < -g.w) x = -g.w - (-g.w - x) * 0.3; // além da bandeja: resistência
  g.x = x;
  const dt = e.timeStamp - g.lastT;
  if (dt > 0) {
    g.v = 0.65 * ((e.clientX - g.lastX) / dt) + 0.35 * g.v;
    g.lastX = e.clientX;
    g.lastT = e.timeStamp;
  }
  if (!g.raf) g.raf = requestAnimationFrame(() => { g.raf = 0; if (sw.g === g) setDx(g.row, g.x); });
}

function onUp(e) {
  const g = sw.g;
  if (!g || e.pointerId !== g.id) return;
  sw.g = null;
  if (g.raf) cancelAnimationFrame(g.raf);
  if (g.dir !== 'h') {
    if (g.wasOpen) { settle(g.row, 0); swallow(); } // tocar na linha aberta: só fecha
    return; // toque simples: o clique abre o local, como sempre
  }
  swallow();
  if (e.timeStamp - g.lastT > 120) g.v = 0; // parou antes de soltar: sem "arremesso"
  const fling = g.v < -0.45 ? 'open' : g.v > 0.45 ? 'close' : null;
  const open = fling ? fling === 'open' : g.x < (g.wasOpen ? -g.w * 0.7 : -g.w / 3);
  if (open) {
    settle(g.row, -g.w);
    if (!g.wasOpen) { haptic(); doneHint(); }
  } else settle(g.row, 0);
}

function onCancel(e) {
  const g = sw.g;
  if (!g || e.pointerId !== g.id) return;
  sw.g = null;
  if (g.raf) cancelAnimationFrame(g.raf);
  if (g.dir === 'h') settle(g.row, g.base < 0 ? g.base : 0);
}

/** depois de cada redesenho da lista: esquece linhas que sumiram; a que mudou por um botão da bandeja fecha devagar */
function afterRender() {
  if (sw.open && !sw.open.row.isConnected) sw.open = null;
  if (sw.g && !sw.g.row.isConnected) sw.g = null;
  const p = sw.pending;
  if (!p) return;
  if (Date.now() > p.until) { sw.pending = null; return; }
  const sec = exploreEl();
  const row = sec && [...sec.querySelectorAll(ROWS)].find((r) => keyOf(r) === p.key && r.offsetParent);
  if (!row || row.classList.contains('l2-open')) return;
  sw.pending = null;
  if (reduceMotion()) return;
  row.classList.add('l2-open', 'l2-drag');
  setDx(row, p.x);
  void row.offsetWidth; // a animação parte da posição aberta (já com o novo estado nos botões)
  requestAnimationFrame(() => { if (row.isConnected && !sw.g) settle(row, 0); });
}

// ---------- dica (3 primeiras vezes): a 1ª linha "espia" a bandeja e um aviso explica ----------

function maybeHint(sec) {
  if (sw.hinted) return;
  let n = 0;
  try { n = Number(localStorage.getItem(HINT_KEY) || 0); } catch { return; }
  if (n >= 3) { sw.hinted = true; return; }
  setTimeout(() => {
    if (sw.hinted || lastShown !== 'explore' || sw.open || sw.g || document.querySelector('#overlays > *')) return;
    const pane = [...sec.querySelectorAll(':scope > .xpane')].find((p) => !p.hidden) || sec;
    const bottom = innerHeight - 120;
    const row = [...pane.querySelectorAll(ROWS)].find((r) => { const b = r.getBoundingClientRect(); return b.top > 60 && b.bottom < bottom; });
    if (!row) return; // sem linhas à vista: fica para a próxima
    sw.hinted = true;
    try { localStorage.setItem(HINT_KEY, String(n + 1)); } catch { /* ok */ }
    toast(`Dica: deslize ${pane.dataset.pane === 'events' ? 'um evento' : 'um local'} para a esquerda e marque ★ 👍 ♥ ✓`, { icon: 'back', ms: 4200 });
    if (reduceMotion()) return;
    clearTimeout(row.l2Timer);
    row.classList.remove('l2-drag');
    row.classList.add('l2-open', 'l2-peek'); // só uma espiada: a bandeja aparece mas não recebe toques
    setDx(row, -Math.min(84, trayW(row) / 2.6));
    row.l2Timer = setTimeout(() => { if (sw.open?.row !== row && sw.g?.row !== row) settle(row, 0); }, 700);
  }, 650);
}

function doneHint() {
  sw.hinted = true;
  try { localStorage.setItem(HINT_KEY, '3'); } catch { /* ok */ }
}
