// Layout 2 (Prático) — To do: nova tarefa e prazo sem formulário.
//  - Barra presa logo acima do teclado: [Categoria ▾] [Nova tarefa…] [↑] e, embaixo, o prazo em botões
//    (Sem prazo · Hoje · Amanhã · Sáb · Próx. seg · Data… · Mais opções). Confirmar (tecla do teclado ou ↑) grava
//    e deixa a barra aberta e vazia para a próxima, com a mesma categoria e o mesmo prazo. Tocar fora fecha; o que
//    ficou digitado volta quando a barra abrir de novo. "Mais opções" abre o formulário completo com o que já foi
//    digitado. Dentro de uma tarefa, "+ Etapa" / "+ Subtarefa" usam a mesma barra, sem os prazos.
//  - Menuzinho do prazo (tocar no prazo de uma tarefa): Hoje · Amanhã · Próxima semana · Escolher data… · Sem prazo
//    ("Próxima semana" some no domingo, quando a segunda é amanhã).
// Só é usado no Layout 2 (js/views/tasks.js chama atrás de isL2()). Toda gravação passa pelas funções de sempre do
// store.js, com newUndoStep() antes: o ↶ desfaz cada tarefa, cada etapa e cada troca de prazo. Sem avisos: a tarefa
// aparece na lista com um leve destaque.
import { state, saveTask, applyTaskChanges, setCatCollapsed, newUndoStep } from './store.js';
import { html, ic, setHTML } from './ui.js';
import { catsOf, subtasksOf, isTopTask, quickDueDates, dueShort } from './tasks.js';
import { haptic } from './util.js';
import { parseDateKey, MONTHS_SHORT } from './time.js';

const reduced = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const layer = () => document.getElementById('overlays');

// ---------- destaque de 1 s na linha que acabou de mudar (sem aviso) ----------

/** rola a lista só o necessário para a linha ficar à vista (entre o cabeçalho e a barra / o teclado / as abas) */
function reveal(el) {
  const view = el?.closest('.view');
  if (!view) return;
  const r = el.getBoundingClientRect();
  const vv = window.visualViewport;
  const head = Math.max(view.querySelector('.vh')?.getBoundingClientRect().bottom ?? 0, vv ? vv.offsetTop : 0);
  const limits = [vv ? vv.offsetTop + vv.height : window.innerHeight, document.querySelector('.tabbar')?.getBoundingClientRect().top ?? Infinity];
  const tb = bar?.el.getBoundingClientRect();
  if (tb) limits.push(tb.top);
  const bottom = Math.min(...limits) - 8;
  const behavior = reduced() ? 'auto' : 'smooth';
  if (r.top < head + 8) view.scrollBy({ top: r.top - head - 8, behavior });
  else if (r.bottom > bottom) view.scrollBy({ top: Math.min(r.bottom - bottom, r.top - head - 8), behavior });
}

/** leve destaque (1 s) numa linha do To do (ou num cartão das Notas) e a deixa à vista */
export function flashRow(sel) {
  const el = typeof sel === 'string' ? document.querySelector(sel) : sel;
  if (!el) return;
  el.classList.remove('l2-flash');
  void el.offsetWidth;
  el.classList.add('l2-flash');
  setTimeout(() => el.classList.remove('l2-flash'), 1000);
  reveal(el);
}
const flashTask = (id) => flashRow(`[data-view="tasks"] .trow[data-id="${id}"]`);

// ---------- barra de nova tarefa ----------

let bar = null; // a barra aberta: { wrap, el, input, key, parent, catId, due, onMore }
const drafts = new Map(); // o que ficou digitado e não foi gravado: 'task' | 'sub:<id>' -> { text, catId, due }

// Os rascunhos ficam também na sessão (sessionStorage): quando uma versão nova do app assume, a página recarrega
// logo depois que a barra fecha, e o texto tem de voltar mesmo assim. Lidos só quando a barra abre (este módulo
// também carrega no Layout 1, que nunca mexe nisso) e gravados a cada mudança (fechar, gravar, "Mais opções").
const DRAFTS_KEY = 'ag-l2-tb-drafts';
let draftsLoaded = false;
function loadDrafts() {
  if (draftsLoaded) return;
  draftsLoaded = true;
  try {
    for (const [k, v] of JSON.parse(window.sessionStorage.getItem(DRAFTS_KEY) || '[]')) if (!drafts.has(k) && v) drafts.set(k, v);
  } catch { /* sem sessão (ou dado estranho): fica só na memória */ }
}
function storeDrafts() {
  try {
    if (drafts.size) window.sessionStorage.setItem(DRAFTS_KEY, JSON.stringify([...drafts]));
    else window.sessionStorage.removeItem(DRAFTS_KEY);
  } catch { /* idem */ }
}

/** a categoria do + da tela: a da última tarefa criada (se ainda existe), senão a primeira */
function lastUsedCat() {
  const cats = catsOf(state, 'task');
  const ids = new Set(cats.map((c) => c.id));
  const last = state.tasks.filter((t) => isTopTask(t) && ids.has(t.catId)).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
  return last?.catId || cats[0]?.id || null;
}
const validCat = (id) => (id && catsOf(state, 'task').some((c) => c.id === id) ? id : null);

export const taskBarOpen = () => !!bar;

function duesHTML(b) {
  const q = quickDueDates();
  const opts = [['', 'Sem prazo'], [q.today, 'Hoje'], [q.tomorrow, 'Amanhã']];
  if (q.sat) opts.push([q.sat, 'Sáb']);
  if (q.mon) opts.push([q.mon, 'Próx. seg']);
  const cur = b.due || '';
  const custom = !!cur && !opts.some(([v]) => v === cur);
  return html`${opts.map(([v, l]) => html`<button type="button" class="l2-tb-due ${v === cur ? 'on' : ''}" data-due="${v}" aria-pressed="${v === cur ? 'true' : 'false'}">${l}</button>`)}<label class="l2-tb-due l2-tb-date ${custom ? 'on' : ''}">${ic('calendar', 'i xs')}<span>${custom ? dueShort(cur) : 'Data…'}</span><input type="date" data-tb="date" value="${cur}" aria-label="Escolher a data do prazo"></label><button type="button" class="l2-tb-more" data-tb="more">Mais opções</button>`;
}

function catBtnHTML(b) {
  const cats = catsOf(state, 'task');
  const cat = cats.find((c) => c.id === b.catId);
  const many = cats.length > 1;
  return html`<button type="button" class="l2-tb-cat ${many ? '' : 'solo'}" data-tb="cat" ${many ? html`aria-haspopup="menu" aria-expanded="false"` : ''} aria-label="Categoria: ${cat?.name || ''}${many ? ' (tocar para trocar)' : ''}"><span>${cat?.name || ''}</span>${many ? ic('chevDown', 'i xs') : ''}</button>`;
}

function catMenuHTML(b) {
  return html`${catsOf(state, 'task').map((c) => html`<button type="button" class="l2-tb-mopt ${c.id === b.catId ? 'on' : ''}" role="menuitemradio" aria-checked="${c.id === b.catId ? 'true' : 'false'}" data-catpick="${c.id}"><span class="grow">${c.name}</span>${c.id === b.catId ? ic('check', 'i xs') : ''}</button>`)}`;
}

/**
 * Abre a barra. Nova tarefa: { catId (do + de uma categoria; senão a última usada), onMore(draft) -> Promise }.
 * Etapa/subtarefa: { parentId }. Chame dentro do próprio toque: o campo ganha o foco ali (o iPhone abre o teclado).
 * Devolve false se não deu para abrir (sem categorias / tarefa que não existe mais).
 */
export function openTaskBar({ catId = null, parentId = null, onMore = null } = {}) {
  closeDueMenu();
  closeTaskBar();
  const parent = parentId ? state.tasks.find((t) => t.id === parentId) || null : null;
  if (parentId && !parent) return false;
  if (!parent && !catsOf(state, 'task').length) return false;
  const key = parent ? `sub:${parent.id}` : 'task';
  loadDrafts();
  const d = drafts.get(key) || {};
  const b = {
    key, parent, onMore,
    catId: parent ? parent.catId : validCat(catId) || validCat(d.catId) || lastUsedCat(),
    due: parent ? null : d.due || null,
    busy: false,
  };
  const n = parent ? subtasksOf(state, parent.id).length + 1 : 0;
  const place = parent ? (parent.steps ? `Etapa ${n}…` : 'Nova subtarefa…') : 'Nova tarefa…';
  const wrap = document.createElement('div');
  wrap.className = 'l2-tb-wrap';
  setHTML(wrap, html`<div class="l2-tb-scrim" data-tb="scrim"></div>
    <div class="l2-tb ${parent ? 'sub' : ''}" role="group" aria-label="${parent ? `${parent.steps ? 'Nova etapa' : 'Nova subtarefa'} em ${parent.title}` : 'Nova tarefa'}">
      <div class="l2-tb-r1">
        ${parent ? html`<span class="l2-tb-ctx">${ic(parent.steps ? 'steps' : 'checklist', 'i xs')}<span>${parent.title}</span></span>` : html`<span data-ref="cat">${catBtnHTML(b)}</span>`}
        <input type="text" class="l2-tb-in" data-tb="in" placeholder="${place}" aria-label="${place.replace('…', '')}" enterkeyhint="send" autocapitalize="sentences" autocomplete="off">
        <button type="button" class="l2-tb-go" data-tb="go" aria-label="${parent ? 'Adicionar' : 'Adicionar tarefa'}">${ic('arrowUp', 'i sm')}</button>
      </div>
      ${parent ? '' : html`<div class="l2-tb-r2" data-ref="dues">${duesHTML(b)}</div>`}
    </div>
    <div class="l2-tb-menu" data-ref="catmenu" role="menu" aria-label="Categoria" hidden></div>`);
  layer().appendChild(wrap);
  document.documentElement.classList.add('l2-tb-on'); // o + da tela sai da frente enquanto a barra está aberta
  b.wrap = wrap;
  b.el = wrap.querySelector('.l2-tb');
  b.input = wrap.querySelector('[data-tb="in"]');
  b.input.value = d.text || '';
  bar = b;
  syncGo();
  // o foco ainda dentro do toque que abriu: o iPhone abre o teclado (e a barra sobe com ele)
  b.input.focus({ preventScroll: true });
  syncKeyboard();
  requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('open')));

  // botões da barra não tiram o foco do campo (o teclado continua aberto)
  wrap.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
  wrap.addEventListener('click', onBarClick);
  b.input.addEventListener('input', syncGo);
  b.input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closeTaskBar(); return; }
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    submit({ fromKey: true });
  });
  wrap.addEventListener('change', (e) => {
    if (!e.target.matches('[data-tb="date"]') || !bar) return;
    if (e.target.value) setDue(e.target.value);
  });
  window.visualViewport?.addEventListener('resize', syncKeyboard);
  return true;
}

/** fecha a barra; o que estava digitado fica guardado para a próxima vez */
export function closeTaskBar() {
  if (!bar) return;
  const b = bar;
  bar = null;
  const text = b.input.value;
  if (text.trim()) drafts.set(b.key, { text, catId: b.catId, due: b.due });
  else drafts.delete(b.key);
  storeDrafts();
  window.visualViewport?.removeEventListener('resize', syncKeyboard);
  document.documentElement.classList.remove('l2-tb-on');
  if (document.activeElement && b.wrap.contains(document.activeElement)) document.activeElement.blur();
  b.wrap.classList.remove('open');
  b.wrap.classList.add('closing');
  setTimeout(() => b.wrap.remove(), reduced() ? 0 : 220);
}

/** teclado aberto: a barra encosta nele; fechado: fica acima da área do indicador de início */
function syncKeyboard() {
  if (!bar) return;
  const vv = window.visualViewport;
  bar.wrap.classList.toggle('kb', !!vv && window.innerHeight - vv.height > 120);
}

function syncGo() {
  if (!bar) return;
  bar.wrap.querySelector('[data-tb="go"]').classList.toggle('ready', !!bar.input.value.trim());
}

/** troca o prazo escolhido na barra (no lugar: o campo de data continua o mesmo, com o seletor do iPhone aberto ou não) */
function setDue(v) {
  bar.due = v || null;
  const cur = bar.due || '';
  const row = bar.wrap.querySelector('[data-ref="dues"]');
  let known = false;
  row.querySelectorAll('[data-due]').forEach((x) => {
    const on = x.dataset.due === cur;
    if (on) known = true;
    x.classList.toggle('on', on);
    x.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
  const dt = row.querySelector('.l2-tb-date');
  const custom = !!cur && !known;
  dt.classList.toggle('on', custom);
  dt.querySelector('span').textContent = custom ? dueShort(cur) : 'Data…';
  const inp = dt.querySelector('input');
  if (inp.value !== cur) inp.value = cur;
}

function toggleCatMenu(force) {
  const m = bar.wrap.querySelector('[data-ref="catmenu"]');
  const btn = bar.wrap.querySelector('[data-tb="cat"]');
  const open = force ?? m.hidden;
  if (open) {
    setHTML(m, catMenuHTML(bar));
    m.hidden = false;
    const wr = bar.wrap.getBoundingClientRect();
    const br = btn.getBoundingClientRect();
    m.style.left = `${Math.max(8, br.left - wr.left)}px`;
    m.style.bottom = `${wr.bottom - bar.el.getBoundingClientRect().top + 6}px`;
    m.style.maxHeight = `${Math.max(132, bar.el.getBoundingClientRect().top - wr.top - 56)}px`;
  } else m.hidden = true;
  btn?.setAttribute('aria-expanded', open ? 'true' : 'false');
}

/** o campo continua com o foco (se um toque o tirou, volta ainda dentro do toque: o teclado não fecha) */
function keepFocus() {
  if (bar && document.activeElement !== bar.input) bar.input.focus({ preventScroll: true });
}

function onBarClick(e) {
  if (!bar) return;
  const b = e.target.closest('[data-tb], [data-due], [data-catpick]');
  const menu = bar.wrap.querySelector('[data-ref="catmenu"]');
  if (!b) { if (!menu.hidden && !e.target.closest('[data-ref="catmenu"]')) toggleCatMenu(false); return; }
  if (b.dataset.catpick) {
    bar.catId = b.dataset.catpick;
    toggleCatMenu(false);
    setHTML(bar.wrap.querySelector('[data-ref="cat"]'), catBtnHTML(bar));
    haptic();
    keepFocus();
    return;
  }
  if (b.dataset.due != null) { setDue(b.dataset.due); haptic(); if (!menu.hidden) toggleCatMenu(false); keepFocus(); return; }
  switch (b.dataset.tb) {
    case 'scrim': closeTaskBar(); return;
    case 'go': keepFocus(); submit(); return;
    case 'cat': if (!b.classList.contains('solo')) toggleCatMenu(); keepFocus(); return;
    case 'more': more(); return;
    default: if (!menu.hidden) toggleCatMenu(false);
  }
}

/** grava e deixa a barra pronta para a próxima (mesma categoria e prazo). Vazio + tecla do teclado = fechar. */
async function submit({ fromKey = false } = {}) {
  const b = bar;
  if (!b || b.busy) return;
  const typed = b.input.value;
  const title = typed.trim();
  if (!title) { if (fromKey) closeTaskBar(); return; }
  b.busy = true;
  try {
    newUndoStep(); // cada tarefa (ou etapa) é um passo próprio no ↶
    let saved;
    if (b.parent) {
      const parent = state.tasks.find((t) => t.id === b.parent.id);
      if (!parent) { closeTaskBar(); return; }
      const subs = subtasksOf(state, parent.id);
      const order = Math.max(-1, ...subs.map((x) => x.order ?? 0)) + 1;
      saved = await saveTask({ parentId: parent.id, catId: parent.catId, order, title, due: null, notes: '' });
      if (parent.done) await applyTaskChanges([{ id: parent.id, done: false }]); // tarefa feita ganhou mais uma parte
      if (bar === b) {
        const left = subtasksOf(state, parent.id).length + 1;
        if (parent.steps) { b.input.placeholder = `Etapa ${left}…`; b.input.setAttribute('aria-label', `Etapa ${left}`); }
      }
    } else {
      const cat = state.cats.find((c) => c.id === b.catId);
      if (!cat) { closeTaskBar(); return; }
      if (cat.collapsed) await setCatCollapsed(cat.id, false); // a tarefa nova aparece (só aparência: fora do ↶)
      saved = await saveTask({ title, catId: cat.id, due: b.due || null });
    }
    // limpa o que foi gravado (o que der tempo de digitar enquanto grava fica para a próxima)
    if (bar === b) { b.input.value = b.input.value.startsWith(typed) ? b.input.value.slice(typed.length).trimStart() : ''; syncGo(); }
    drafts.delete(b.key);
    storeDrafts();
    haptic();
    flashTask(saved.id);
  } finally {
    b.busy = false;
  }
}

/** "Mais opções": o formulário completo, com o que já foi digitado (se ele for cancelado, o texto volta à barra) */
function more() {
  const b = bar;
  if (!b?.onMore) return;
  const d = { text: b.input.value.trim(), catId: b.catId, due: b.due };
  closeTaskBar(); // guarda o rascunho
  Promise.resolve(b.onMore(d)).then((saved) => { if (saved) { drafts.delete(b.key); storeDrafts(); } }).catch(console.error);
}

// ---------- menuzinho do prazo ----------

let menu = null; // { wrap, id }

const shortDate = (k) => { const d = parseDateKey(k); return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`; };

/** abre o menu do prazo preso ao botão do prazo (embaixo dele; se não couber, em cima) */
export function openDueMenu(anchor, task) {
  closeDueMenu();
  if (!anchor || !task) return;
  const q = quickDueDates();
  const cur = task.due || '';
  // "Próxima semana" só quando não é amanhã (no domingo a segunda é amanhã: a mesma regra do "Próx. seg" da barra)
  const opts = [['Hoje', q.today], ['Amanhã', q.tomorrow], ...(q.mon ? [['Próxima semana', q.mon]] : [])];
  const onIdx = opts.findIndex(([, v]) => v === cur); // uma opção marcada só
  const custom = !!cur && onIdx < 0;
  const opt = (label, v, on, extra = '') => html`<button type="button" class="l2-dm-opt ${on ? 'on' : ''}" role="menuitemradio" aria-checked="${on ? 'true' : 'false'}" data-dv="${v}"><span class="l2-dm-chk">${on ? ic('check', 'i xs') : ''}</span><span class="grow">${label}</span><small>${extra}</small></button>`;
  const wrap = document.createElement('div');
  wrap.className = 'l2-dm-wrap';
  setHTML(wrap, html`<div class="l2-dm-scrim" data-dv-close="1"></div>
    <div class="l2-dm" role="menu" aria-label="Prazo de ${task.title}">
      ${opts.map(([l, v], i) => opt(l, v, i === onIdx, shortDate(v)))}
      <label class="l2-dm-opt ${custom ? 'on' : ''}" role="menuitemradio" aria-checked="${custom ? 'true' : 'false'}"><span class="l2-dm-chk">${custom ? ic('check', 'i xs') : ''}</span><span class="grow">Escolher data…</span><small>${custom ? shortDate(cur) : ''}</small><input type="date" data-dm="date" value="${cur}" aria-label="Escolher a data do prazo"></label>
      ${opt('Sem prazo', '', !cur)}
    </div>`);
  layer().appendChild(wrap);
  menu = { wrap, id: task.id };
  const m = wrap.querySelector('.l2-dm');
  // posição: presa ao prazo, sem passar da barra de abas nem do teclado
  const ov = layer().getBoundingClientRect();
  const r = anchor.getBoundingClientRect();
  const H = m.offsetHeight;
  const W = m.offsetWidth;
  const tabTop = document.querySelector('.tabbar')?.getBoundingClientRect().top ?? ov.bottom;
  const limitB = Math.min(tabTop, ov.bottom) - 8;
  let top = r.bottom + 4;
  const up = top + H > limitB;
  if (up) top = Math.max(ov.top + 48, r.top - 4 - H);
  const left = Math.min(Math.max(8, r.left - ov.left - 6), ov.width - W - 8); // (em telas largas #overlays fica no meio)
  m.style.left = `${left}px`;
  m.style.top = `${top - ov.top}px`;
  m.classList.toggle('up', up);
  requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('open')));
  wrap.addEventListener('click', (e) => {
    if (e.target.closest('[data-dv-close]')) { closeDueMenu(); return; }
    const b = e.target.closest('[data-dv]');
    if (b) pickDue(task.id, b.dataset.dv);
  });
  wrap.addEventListener('change', (e) => { if (e.target.matches('[data-dm="date"]') && e.target.value) pickDue(task.id, e.target.value); });
  document.addEventListener('keydown', escMenu, true);
}

function escMenu(e) { if (e.key === 'Escape') closeDueMenu(); }

export function closeDueMenu() {
  if (!menu) return;
  const { wrap } = menu;
  menu = null;
  document.removeEventListener('keydown', escMenu, true);
  wrap.classList.remove('open');
  wrap.classList.add('closing');
  setTimeout(() => wrap.remove(), reduced() ? 0 : 180);
}

/** muda o prazo (um passo no ↶); o texto do prazo atualiza no lugar e a linha pisca de leve */
async function pickDue(id, v) {
  closeDueMenu();
  const t = state.tasks.find((x) => x.id === id);
  const due = v || null;
  if (!t || (t.due || null) === due) return;
  newUndoStep();
  await saveTask({ id, due });
  haptic();
  flashTask(id);
}

// trocar de aba fecha a barra e o menu (o Layout 2 avisa cada troca com 'ag:show')
document.addEventListener('ag:show', (e) => {
  if (e.detail?.id === 'tasks') return;
  closeDueMenu();
  closeTaskBar();
});

