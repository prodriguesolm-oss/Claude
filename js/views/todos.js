// "Afazeres" (dentro da aba Agenda, no alternador Dia | Afazeres): tudo o que está marcado na agenda, dia a
// dia, numa lista fácil de ler — visitas, eventos, compromissos e horários avulsos. Compromissos e avulsos
// marcados com "Não incluir em Afazeres" ficam de fora. Abre em Hoje — rolando para baixo, o que vem; para
// cima, o que já passou.
import { state, subscribe } from '../store.js';
import { html, ic } from '../ui.js';
import { createListView } from './listview.js';
import { occRow } from '../rows.js';
import { openOccurrenceSheet } from '../sheets.js';
import { expand } from '../schedule.js';
import { matchScore } from '../util.js';
import { DAY, startOfDay, dayLabel, fmtDateShort } from '../time.js';
// Layout 2 — Prático (só roda com isL2()): ✓ de um toque, "Agora · faltam 40 min" e "em 40 min"
import { isL2 } from '../layout.js';
import { newUndoStep, setOccStatus, undo, undoTop } from '../store.js';
import { occByKey, colorOf, FREQ_LABEL } from '../schedule.js';
import { markDone } from '../reorg.js';
import { KIND_ICON } from '../icons.js';
import { haptic } from '../util.js';
import { MIN, fmtHM, fmtDur } from '../time.js';

const PAST_DAYS = 60; // compromissos repetidos: de 2 meses para trás…
const NEXT_DAYS = 90; // …até 3 meses para frente (visitas, eventos e avulsos aparecem todos)

let memo = null; // o mesmo cálculo serve para a lista, os filtros e o contador
subscribe(() => { memo = null; });

/** tudo o que entra em Afazeres (ocorrências da agenda) */
export function todoOccs(now = Date.now()) {
  if (memo && Math.abs(now - memo.at) < 30_000) return memo.val;
  const sub = {
    ...state,
    commitments: state.commitments.filter((c) => !c.noTodo),
    items: (state.items || []).filter((i) => !i.noTodo),
  };
  const winFrom = startOfDay(now) - PAST_DAYS * DAY;
  const winTo = startOfDay(now) + NEXT_DAYS * DAY;
  const out = new Map();
  for (const o of expand(sub, winFrom, winTo, now)) out.set(o.key, o);
  // visitas, eventos e avulsos fora da janela também (são poucos); compromissos repetidos, só na janela
  let from = winFrom;
  let to = winTo;
  for (const x of [...state.events, ...state.visits, ...sub.items]) {
    if (x.start == null) continue;
    from = Math.min(from, x.start);
    to = Math.max(to, x.end + 1);
  }
  const rest = { ...sub, commitments: [] };
  if (from < winFrom) for (const o of expand(rest, from, winFrom, now)) if (!out.has(o.key)) out.set(o.key, o);
  if (to > winTo) for (const o of expand(rest, winTo, to, now)) if (!out.has(o.key)) out.set(o.key, o);
  const val = [...out.values()];
  memo = { at: now, val };
  return val;
}

const KIND_FACETS = [
  { id: 'status', label: 'Status', mode: 'any', options: [['pending', 'Pendentes', (o) => o.status !== 'done' && o.status !== 'missed'], ['done', 'Feitos', (o) => o.status === 'done']] },
  { id: 'kind', label: 'Tipo', mode: 'any', options: [['visit', 'Locais', (o) => o.kind === 'visit'], ['event', 'Eventos', (o) => o.kind === 'event'], ['commitment', 'Compromissos', (o) => o.kind === 'commitment'], ['item', 'Avulsos', (o) => o.kind === 'item']] },
];

const TODO_SORTS = [
  ['asc', 'Data: do mais próximo ao mais distante', '↓'],
  ['desc', 'Data: do mais distante ao mais próximo', '↑'],
];

/** pendentes de hoje (aparece ao lado de "Hoje") */
function todayPending(now = Date.now()) {
  const t0 = startOfDay(now);
  return todoOccs(now).filter((o) => o.start < t0 + DAY && o.end > t0 && o.status !== 'done' && o.status !== 'missed').length;
}

let firstShow = true;

// ---------- Layout 2 ----------

const leftText = (end, now) => { const m = Math.ceil((end - now) / MIN); return m <= 5 ? 'termina já' : `faltam ${fmtDur(m)}`; };
const inText = (start, now) => { const m = Math.ceil((start - now) / MIN); return m <= 0 ? 'agora' : `em ${fmtDur(m)}`; };
let shownDay = null; // o dia de "Hoje" da última vez que a lista foi desenhada (vira a meia-noite: redesenha)

/** os 2 próximos de hoje (mostram "em 40 min") */
function nextToday(all, now) {
  const t0 = startOfDay(now);
  return new Set(all.filter((o) => o.status === 'planned' && o.start > now && o.start < t0 + DAY)
    .sort((a, b) => a.start - b.start).slice(0, 2).map((o) => o.key));
}

/**
 * Linha de Afazeres no Layout 2: a de sempre, com o círculo ○ de 44 px na ponta direita nos pendentes de hoje
 * em diante (um toque marca como feito; de novo desfaz, se o horário ainda não passou). No que está acontecendo,
 * o "Agora" vai para a linha de baixo com quanto falta; os 2 próximos de hoje mostram "em 40 min".
 * (A linha é um div: o círculo é um botão de verdade dentro dela.)
 */
function occRowL2(o, now, soon) {
  const t0 = startOfDay(now);
  const place = (o.kind === 'visit' || o.kind === 'event') && o.placeId ? state.places.find((p) => p.id === o.placeId) : null;
  const sub = o.kind === 'commitment' ? (o.recurring ? `Compromisso ${(FREQ_LABEL[o.freq] || '').toLowerCase()}` : 'Compromisso')
    : o.kind === 'event' ? o.subtitle
      : o.kind === 'item' ? (o.subtitle ? `Avulso · ${o.subtitle}` : 'Horário avulso')
        : 'Visita ao local';
  const isOpt = !!o.opt && o.opt.of > 1;
  const pending = (o.status === 'planned' || o.status === 'ongoing' || o.status === 'choose') && o.end > t0;
  const early = o.status === 'done' && o.end > now; // feito antes da hora: dá para desfazer
  const ck = pending || early;
  let line;
  if (o.status === 'ongoing') line = html`<span class="l2-live" aria-hidden="true"></span><span class="l2-now">Agora · <span class="l2-num" data-l2-left="${o.end}">${leftText(o.end, now)}</span></span>`;
  else if (soon.has(o.key)) line = html`<span class="l2-soon l2-num" data-l2-soon="${o.start}">${inText(o.start, now)}</span><span class="l2-sep">·</span>${ic(KIND_ICON[o.kind], 'i xs')} ${sub}`;
  else line = html`${ic(KIND_ICON[o.kind], 'i xs')} ${sub}${o.overridden ? ' · alterado só desta vez' : ''}`;
  const ckLabel = early ? `Desfazer conclusão: ${o.title}` : isOpt ? `Fiz esta opção: ${o.title}` : `Marcar como feito: ${o.title}`;
  const right = ck
    ? html`<button type="button" class="l2-ck ${early ? 'on' : ''}" data-l2-ck="${o.key}" aria-label="${ckLabel}" aria-pressed="${early ? 'true' : 'false'}">${early ? ic('checkCircleFill', 'i') : html`<span class="l2-ck-o"></span>`}</button>`
    : o.status === 'done' ? ic('checkCircleFill', 'i ok') : o.status === 'missed' ? ic('ban', 'i muted') : '';
  return html`<div class="row occ-row st-${o.status} ${ck ? 'l2-ckrow' : ''}" data-key="${o.key}" role="button" tabindex="0">
    <span class="occ-bar c-${colorOf(o)}"></span>
    <div class="occ-times"><b>${fmtHM(o.start)}</b><span>${fmtHM(o.end)}</span></div>
    <div class="row-main"><div class="row-title">${isOpt ? html`<span class="opt-tag">${o.opt.letter}</span>` : ''}${o.title}</div><div class="row-sub">${line}</div></div>
    ${place?.thumb ? html`<img class="occ-ph" src="${place.thumb}" alt="" loading="lazy" decoding="async">` : ''}
    ${right}
  </div>`;
}

// Dois toques rápidos valem um: depois de um toque num círculo (e enquanto ele grava), por 600 ms nenhum outro toque
// na MESMA FAIXA da tela vale — a linha tocada pode sumir (filtro "Pendentes") ou a outra opção do Plano B sair, e o
// 2º toque cairia na linha que subiu para o lugar dela (marcaria outra coisa ou abriria a ficha dela). Um toque noutra
// linha é de propósito e vale na hora (marcar várias seguidas, abrir outra).
const CK_QUIET = 600;
const CK_AGAIN = 400; // um toque ignorado (o dedo ainda batendo) estica a espera: uma rajada inteira vale um toque
let ckUntil = 0; // até quando (performance.now()) os toques não valem
let ckSlot = null; // faixa vertical (na tela) da linha do último ○: { top, bottom }
const rowBox = (el) => el?.closest?.('[data-key]')?.getBoundingClientRect?.() || null;
/** o toque (em `el`) cai na espera? Enquanto grava, nenhum vale; depois, só os da mesma faixa da linha do último ○
 *  (e esses esticam a espera a partir deste toque) */
function ckIgnored(el) {
  const now = performance.now();
  if (now >= ckUntil) return false;
  if (ckUntil === Infinity) return true;
  const r = rowBox(el);
  if (ckSlot && r) {
    const c = (r.top + r.bottom) / 2;
    if (c < ckSlot.top || c > ckSlot.bottom) return false; // outra linha: vale
  }
  ckUntil = Math.max(ckUntil, now + CK_AGAIN);
  return true;
}
const ckSteps = new Map(); // ocorrência -> o passo do ↶ que o ○ dela criou (tocar de novo no ✓ desfaz esse passo)

/** ✓ do Layout 2: marca como feito (numa opção de Plano B, "Fiz esta opção"); de novo, desfaz (se ainda não passou) */
async function toggleDoneL2(key, el = null) {
  if (ckIgnored(el)) return;
  const occ = occByKey(state, key);
  if (!occ) return;
  const r = rowBox(el);
  ckSlot = r ? { top: r.top, bottom: r.bottom } : null; // (sem a linha: a espera vale para qualquer toque, como antes)
  ckUntil = Infinity; // enquanto grava, outro toque não vale
  try {
    newUndoStep(); // cada toque é um passo próprio no ↶
    haptic();
    if (occ.status === 'done') {
      if (occ.end <= Date.now()) return;
      // o passo do ○ ainda é o último do ↶: desfaz ele inteiro, como o ↶ (o local volta a "não visitado", a outra
      // opção do Plano B volta); senão, só volta a "planejado", como antes
      const step = ckSteps.get(key);
      ckSteps.delete(key);
      if (step && undoTop() === step) await undo();
      else await setOccStatus(occ, 'planned');
      return;
    }
    if (occ.status === 'missed') return;
    const before = undoTop();
    await markDone(occ);
    const step = undoTop();
    if (step && step !== before) {
      ckSteps.set(key, step);
      if (ckSteps.size > 40) ckSteps.delete(ckSteps.keys().next().value); // (o ↶ guarda 40 passos)
    }
  } finally {
    ckUntil = performance.now() + CK_QUIET;
  }
}

/**
 * A cada minuto (Layout 2): atualiza só os textos "faltam"/"em" de Afazeres, sem redesenhar a lista.
 * -> true quando algo começou ou terminou (ou virou o dia): aí a lista precisa ser redesenhada.
 */
export function todosTick(root, now = Date.now()) {
  if (!root || root.hidden) return false;
  // o redesenho tem de recalcular: o cálculo guardado (até 30 s) ainda teria o que começou como "planejado"
  if (shownDay != null && startOfDay(now) !== shownDay) { memo = null; return true; }
  let stale = false;
  root.querySelectorAll('[data-l2-left]').forEach((el) => {
    const end = Number(el.dataset.l2Left);
    if (end <= now) stale = true; else el.textContent = leftText(end, now);
  });
  root.querySelectorAll('[data-l2-soon]').forEach((el) => {
    const start = Number(el.dataset.l2Soon);
    if (start <= now) stale = true; else el.textContent = inText(start, now);
  });
  if (stale) memo = null;
  return stale;
}

/** Layout 2: a contagem ("5 itens") fica presa logo abaixo do cabeçalho enquanto a lista está filtrada -> a altura dela */
function pinnedMeta(root) {
  const m = root.querySelector('.list > .list-meta');
  return m && getComputedStyle(m).position === 'sticky' ? m.getBoundingClientRect().height : 0;
}

/**
 * Layout 2: depois de buscar, filtrar ou limpar, a lista fica perto de agora (como ao abrir): o dia de hoje no topo;
 * se hoje não tem resultado, o próximo dia que tem; sem nada à frente, o mais recente que passou (nas duas ordens).
 * Se depois desse dia não houver mais nada, o fim do resultado fica no pé da tela (o dia continua inteiro à vista e o
 * resto aparece acima dele, em vez de uma tela vazia). Sem resultado, o começo da lista. (Antes a lista ficava rolada
 * lá embaixo, onde não sobrou nada, e a tela parecia vazia.)
 */
function revealNow(root) {
  const scroller = root.closest('.view') || root;
  const head = root.querySelector('.vh');
  const list = root.querySelector('.list');
  if (!list) return;
  const today = startOfDay(Date.now());
  let best = null;
  let rank = Infinity;
  for (const el of list.querySelectorAll('.sec-h[data-l2-day]')) {
    const d = Number(el.dataset.l2Day);
    const r = d === today ? 0 : d > today ? d - today : 1e15 + (today - d); // hoje, o mais perto à frente, o mais recente
    if (r < rank) { rank = r; best = el; }
  }
  const under = scroller.getBoundingClientRect().top + (head ? head.offsetHeight : 0);
  if (!best) { // nada encontrado: o começo da lista (com o "Nada encontrado") logo abaixo do cabeçalho
    const d = list.getBoundingClientRect().top - under;
    if (d < 0) scroller.scrollTop = Math.max(0, scroller.scrollTop + d);
    return;
  }
  const toTop = best.getBoundingClientRect().top - under - pinnedMeta(root) - 4;
  // o pé da tela: a barra de abas (ou o teclado aberto)
  const tail = list.querySelector('.todo-tail');
  const last = (tail ? tail.previousElementSibling : list.lastElementChild) || best;
  const tabbar = document.querySelector('.tabbar');
  const vv = window.visualViewport;
  const foot = Math.min(scroller.getBoundingClientRect().bottom, tabbar ? tabbar.getBoundingClientRect().top : Infinity,
    vv ? vv.offsetTop + vv.height : Infinity) - 8;
  const toEnd = last.getBoundingClientRect().bottom - foot;
  scroller.scrollTop = Math.max(0, scroller.scrollTop + Math.min(toTop, toEnd));
}

/** opts.titleRow: a linha de cima (na Agenda, com o alternador Dia | Afazeres) */
export const createTodosView = (opts = {}) => createListView(Object.assign({
  id: 'todos',
  title: 'Afazeres',
  placeholder: 'Buscar nos afazeres',
  facets: KIND_FACETS,
  facetItems: () => todoOccs(),
  sorts: TODO_SORTS,
  subtitle: (c) => {
    const n = todayPending();
    if (c && c.filtered && c.shown != null) return `${c.shown} ${c.shown === 1 ? 'item' : 'itens'}`;
    return n ? `${n} para hoje` : 'nada para hoje';
  },
  renderList: (c) => {
    const now = Date.now();
    const today = startOfDay(now);
    const all = todoOccs(now);
    const list = all.filter(c.pass).filter((o) => matchScore(c.q, o.title, o.subtitle) > 0)
      .sort((a, b) => (c.sort === 'desc' ? b.start - a.start : a.start - b.start));
    c.shown = list.length;
    if (!all.length) {
      return html`<div class="empty"><div class="empty-ic">${ic('checklist', 'i xl')}</div><div class="empty-title">Nada em Afazeres ainda</div><div class="empty-text">Aparece aqui tudo o que está na agenda: visitas, eventos, compromissos e horários avulsos. Para deixar algo de fora (ex.: dormir, trabalho), ligue “Não incluir em Afazeres” no cadastro dele.</div></div>`;
    }
    const days = new Map();
    for (const o of list) {
      const k = startOfDay(o.start);
      if (!days.has(k)) days.set(k, []);
      days.get(k).push(o);
    }
    if (!c.q && !days.has(today)) days.set(today, []); // "Hoje" sempre aparece (é onde a aba abre)
    const keys = [...days.keys()].sort((a, b) => (c.sort === 'desc' ? b - a : a - b));
    const found = c.filtered ? html`<div class="list-meta">${list.length ? `${list.length} ${list.length === 1 ? 'item' : 'itens'}` : 'Nada encontrado'}</div>` : '';
    const l2 = isL2();
    const soon = l2 ? nextToday(all, now) : null;
    if (l2) shownDay = today;
    return html`${found}${keys.map((k) => {
      const os = days.get(k);
      const rel = dayLabel(k, now);
      const isToday = k === today;
      const title = isToday ? 'Hoje' : rel;
      const pend = isToday ? todayPending(now) : 0;
      return html`<div class="sec-h ${k < today ? 'past' : ''} ${isToday ? 'today' : ''}" ${isToday ? html`data-today="1"` : ''}${l2 ? html` data-l2-day="${k}"` : ''}><span>${title}</span><small>${fmtDateShort(k, now)}${k < today ? ' · passado' : ''}${isToday ? ` · ${pend ? `${pend} para hoje` : 'nada pendente'}` : ''}</small></div>
        <div class="group">${os.length ? os.map((o) => (l2 ? occRowL2(o, now, soon) : occRow(o))) : html`<div class="note todo-empty">Nada marcado para hoje.</div>`}</div>`;
    })}<div class="todo-tail" aria-hidden="true"></div>`; // espaço no fim: "Hoje" sempre consegue ficar no topo
  },
  onClick: (t) => {
    if (isL2()) {
      const ck = t.closest?.('[data-l2-ck]');
      if (ck) { toggleDoneL2(ck.dataset.l2Ck, ck); return true; }
      if (t.closest?.('[data-key]') && ckIgnored(t)) return true; // logo depois de um ○, na mesma faixa: não abre a ficha
    }
    const row = t.closest?.('[data-key]');
    if (!row) return false;
    openOccurrenceSheet(row.dataset.key);
    return true;
  },
  // ao entrar na aba: começa em "Hoje" (o passado fica para cima)
  onShow: (root) => {
    const scroller = root.closest('.view') || root;
    const go = () => {
      const h = root.querySelector('[data-today]');
      const head = root.querySelector('.vh');
      if (!h) return;
      const pin = isL2() ? pinnedMeta(root) : 0; // Layout 2: "Hoje" fica embaixo da contagem presa (lista filtrada)
      const delta = h.getBoundingClientRect().top - scroller.getBoundingClientRect().top - (head ? head.offsetHeight : 0) - pin - 4;
      scroller.scrollTop = Math.max(0, scroller.scrollTop + delta);
    };
    if (firstShow) { firstShow = false; requestAnimationFrame(go); } else go();
  },
  // Layout 2: depois de buscar, filtrar ou limpar, a lista volta para perto de agora
  l2Reveal: (root) => revealNow(root),
}, opts));
