// Layout 2: atalhos do que você mais usa na Agenda (regiões do "Ir para", locais, títulos de avulsos) e o
// menu de adicionar mais baixo: a fileira "Atalhos" (um toque já cria, sem formulário) e as 5 opções de
// sempre numa fileira só. Vale para os três menus de adicionar da Agenda: horário vazio, o + e
// "O que você fez nesse horário?". Só é chamado no Layout 2 (sheets.js e reorg.js checam isL2()).
// Nada aqui anuncia mudança: o bloco aparece na agenda e o ↶ desfaz (newUndoStep antes de cada criação).
import { state, newUndoStep } from './store.js';
import { createGotoItem, createVisitAt, createItemAt } from './forms.js';
import { regionById } from './places.js';
import { placeMap, optGroups, visitOcc, eventOcc } from './schedule.js';
import { actionSheet, html, ic } from './ui.js';
import { placeThumb } from './widgets.js';
import { norm } from './util.js';
import { MIN, DAY, fmtDur } from './time.js';

const WINDOW = 60 * DAY; // "mais usados" = nos últimos 60 dias
const MAX_REGIONS = 4;
const MAX_PLACES = 3;
const MAX_TITLES = 3;
const MAX_ALL = 8;

/** legenda curta das 5 opções de sempre (na fileira de botões do menu) */
export const KIND_SHORT = { goto: 'Ir para…', item: 'Avulso', visit: 'Local', event: 'Evento', commitment: 'Compromisso' };

const createdOf = (x) => x.createdAt ?? x.start ?? 0;
const minutesOf = (x) => Math.max(5, Math.round((x.end - x.start) / MIN));
// mais usado primeiro; no empate, o usado mais recentemente
const byUse = (a, b) => b.n - a.n || b.last - a.last;

/**
 * Atalhos, na ordem: regiões do "Ir para" (até 4), locais mais visitados (até 3), títulos de avulsos
 * repetidos (até 3) — no máximo 8. Regiões e locais apagados não aparecem.
 * -> [{ type: 'region'|'place'|'title', id?, title?, name, minutes, place?, noTodo?, remind? }]
 */
export function agendaShortcuts(st = state, now = Date.now()) {
  const since = now - WINDOW;
  const items = (st.items || []).filter((i) => i.start != null && i.end != null && i.end > i.start && i.status !== 'missed');

  // 1) regiões que você mais usou no "Ir para" (com a duração do último "Ir para" criado; sem histórico, 30 min)
  const gotos = items.filter((i) => i.goto);
  const lastGoto = gotos.reduce((a, b) => (!a || createdOf(b) > createdOf(a) ? b : a), null);
  const gotoMin = lastGoto ? minutesOf(lastGoto) : 30;
  const regs = new Map();
  for (const i of gotos) {
    if (i.start < since) continue;
    const r = regionById(st, i.goto);
    if (!r) continue; // região apagada (o item continua com o id antigo)
    const x = regs.get(r.id) || { n: 0, last: -Infinity, r };
    x.n += 1;
    x.last = Math.max(x.last, i.start);
    regs.set(r.id, x);
  }
  const regions = [...regs.values()].sort(byUse).slice(0, MAX_REGIONS)
    .map(({ r }) => ({ type: 'region', id: r.id, name: r.name, minutes: gotoMin }));

  // 2) locais que você mais visitou (visitas e eventos feitos, com horário); o tempo médio é o seu tempo lá
  //    (só idas com horário na agenda: a marcação "visitado" sem horário não entra na média; sem horário, 2h)
  const places = placeMap(st);
  const groups = optGroups(st);
  const byPlace = new Map();
  const add = (o) => {
    if (o.status !== 'done' || !o.placeId || !places.has(o.placeId)) return;
    const x = byPlace.get(o.placeId) || { n: 0, last: -Infinity, ms: 0, all: 0, p: places.get(o.placeId) };
    x.ms += o.end - o.start;
    x.all += 1;
    if (o.start >= since && o.start <= now) { x.n += 1; x.last = Math.max(x.last, o.start); }
    byPlace.set(o.placeId, x);
  };
  for (const v of st.visits) if (v.start != null && v.end != null) add(visitOcc(v, places, now, groups));
  for (const e of st.events) if (e.start != null && e.end != null && e.placeId) add(eventOcc(e, places, now, groups));
  const topPlaces = [...byPlace.values()].filter((x) => x.n > 0).sort(byUse).slice(0, MAX_PLACES)
    .map((x) => {
      const avg = x.all ? x.ms / x.all / MIN : 120;
      return { type: 'place', id: x.p.id, name: x.p.name, place: x.p, minutes: Math.max(15, Math.round(avg / 15) * 15) };
    });

  // 3) títulos de horários avulsos que você repete (2 vezes ou mais): o mesmo avulso da última vez — a duração,
  //    "Não incluir em Afazeres" e a notificação do mais recente com esse título (a observação não vem junto)
  const byTitle = new Map();
  for (const i of items) {
    if (i.goto || i.start < since) continue;
    const t = String(i.title || '').trim();
    const k = norm(t);
    if (!k) continue;
    const x = byTitle.get(k) || { n: 0, last: -Infinity, recent: null };
    x.n += 1;
    x.last = Math.max(x.last, i.start);
    if (!x.recent || createdOf(i) > createdOf(x.recent)) x.recent = i;
    byTitle.set(k, x);
  }
  const titles = [...byTitle.values()].filter((x) => x.n >= 2).sort(byUse).slice(0, MAX_TITLES)
    .map((x) => ({
      type: 'title', title: String(x.recent.title).trim(), name: String(x.recent.title).trim(), minutes: minutesOf(x.recent),
      noTodo: !!x.recent.noTodo, remind: x.recent.remind ?? null,
    }));

  return [...regions, ...topPlaces, ...titles].slice(0, MAX_ALL);
}

/**
 * Um toque no atalho: cria já no horário escolhido, sem formulário (com a mesma pergunta de conflito dos
 * formulários). Com `end` (ex.: "O que você fez nesse horário?"), ocupa o mesmo horário que ficou vazio.
 * -> o registro criado, ou undefined se desistiu (cancelou a pergunta de conflito)
 */
export async function createFromShortcut(sc, { start, end = null, prefill = {} } = {}) {
  if (!sc || start == null) return undefined;
  newUndoStep(); // cada atalho é um passo próprio no ↶
  const minutes = end && end > start ? Math.round((end - start) / MIN) : sc.minutes;
  if (sc.type === 'region') return createGotoItem(sc.id, { start, minutes, prefill });
  if (sc.type === 'place') return createVisitAt(sc.id, { start, minutes, prefill });
  return createItemAt(sc.title, { start, minutes, prefill, noTodo: !!sc.noTodo, remind: sc.remind ?? null });
}

function chipHtml(sc, i) {
  const lead = sc.type === 'region' ? ic('map', 'i')
    : sc.type === 'place' ? placeThumb(sc.place, 'l2-sc-ph')
      : ic('note', 'i');
  const tail = sc.type === 'region' ? '' : html` <small>· ${fmtDur(sc.minutes)}</small>`;
  const hint = sc.type === 'region' ? `Ir para ${sc.name}, ${fmtDur(sc.minutes)}` : sc.type === 'place' ? `Visita a ${sc.name}, ${fmtDur(sc.minutes)}` : `${sc.name}, ${fmtDur(sc.minutes)}`;
  return html`<button type="button" class="l2-chip l2-sc-b" data-i="${i}" data-sc="${sc.type}" aria-label="${hint}">${lead}<span class="l2-sc-l">${sc.name}${tail}</span></button>`;
}

/**
 * Menu de adicionar do Layout 2 (no lugar do menu alto de 5 linhas):
 *  - o topo de sempre (título e o horário escolhido);
 *  - a fileira "Atalhos" (desliza para o lado; some sem histórico);
 *  - as 5 opções de sempre numa fileira só, na mesma ordem, cada uma abrindo o fluxo de sempre;
 *  - linhas extras (ex.: "Adiantar…" quando há espaço livre depois), iguais às de hoje.
 * kinds: as 5 opções (KIND_ACTIONS); extra: linhas a mais ({label, value, icon, hint}).
 * -> null (cancelou) | { value } (uma opção ou linha extra) | { shortcut: true, result } (atalho já criado)
 */
export async function addMenuL2({ title, message, kinds, extra = [], cancel, start = null, end = null, prefill = {} }) {
  const scs = start != null ? agendaShortcuts() : [];
  const actions = [
    ...kinds.map((a) => ({ value: a.value, icon: a.icon, label: KIND_SHORT[a.value] || a.label, style: 'l2-kind' })),
    ...extra.map((a) => ({ ...a, style: `${a.style || ''} l2-row`.trim() })),
  ];
  const first = actions.length;
  // os atalhos também viram ações (escondidas): o toque no botão da fileira resolve o menu pelo mesmo caminho
  scs.forEach((sc, i) => actions.push({ value: `sc:${i}`, label: sc.name, style: 'l2-hide' }));
  const row = scs.length
    ? String(html`<div class="l2-sc"><div class="l2-sc-h">Atalhos</div><div class="l2-sc-row" role="group" aria-label="Atalhos">${scs.map((sc, i) => chipHtml(sc, first + i))}</div></div>`)
    : undefined;
  const pending = actionSheet({ title, message, messageHtml: row, actions, cancel });
  document.getElementById('overlays')?.lastElementChild?.classList.add('l2-add'); // (o menu acabou de entrar)
  const v = await pending;
  if (v == null) return null;
  if (typeof v === 'string' && v.startsWith('sc:')) {
    const sc = scs[Number(v.slice(3))];
    return { shortcut: true, result: await createFromShortcut(sc, { start, end, prefill }) };
  }
  return { value: v };
}
