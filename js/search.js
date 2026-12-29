// Layout 3 — "Buscar em tudo": uma busca só para locais (e regiões), eventos, agenda, compromissos, tarefas e notas.
//
// Abre uma folha alta com o campo fixo no topo, já com o teclado aberto. Sem nada digitado: as buscas recentes
// e o que dá para buscar. Digitando: os resultados em grupos, com a contagem e até 5 de cada (o resto em "Ver mais");
// o grupo com o melhor resultado vem primeiro (empate: Locais, Eventos, Na agenda, Compromissos, Tarefas, Notas).
// A pontuação é a mesma de matchScore (util.js: sem acento e sem maiúscula; "começa com" vale mais que "contém")
// e os campos são os mesmos de cada lista do app:
//   Locais       — nome, região, sub-região e observações (placeSearchFields): o nome de uma região traz os locais dela;
//   Eventos      — nome do evento e do local;
//   Na agenda    — horários avulsos, visitas e eventos com data (título e subtítulo, como em Afazeres);
//   Compromissos — nome (só os ativos, como na aba Compromissos);
//   Tarefas      — título, observações e subtarefas;  Notas — título e texto.
// Os textos de busca são preparados uma vez por abertura (sem acento, minúsculos); a cada letra só se pontua e
// se desenham as linhas que aparecem. O trecho achado é marcado pelos índices do texto normalizado, sempre escapado.
// Tocar num resultado fecha a busca, abre a ficha dele e guarda a busca nas "Recentes" (as 6 últimas, só neste
// aparelho, no localStorage — nunca no banco de dados). A busca não grava nada nos seus dados.
import { state, subscribe } from './store.js';
import { html, ic, openSheet, setHTML } from './ui.js';
import { norm, collator } from './util.js';
import { placeThumb, catBadge } from './widgets.js';
import { placeSearchFields, regionById, allPlaceVisitStats, agoLabel } from './places.js';
import { placeMap, optGroups, eventOcc, visitOcc, itemOcc, colorOf, nextOccurrence, occByKey } from './schedule.js';
import { slotsSummary } from './rows.js';
import { isTopTask, dueInfo, effectiveDue, progressOf, noteTitle, noteExcerpt } from './tasks.js';
import { dayLabel, dayDiff, dateKey, fmtHM, fmtRange, fmtDateShort, cap, MONTHS_SHORT, WD_CAP } from './time.js';
import { KIND_ICON } from './icons.js';
import { openPlaceDetail, openOccurrenceSheet } from './sheets.js';
import { openEventForm, openCommitmentForm } from './forms.js';
import { openTaskForm } from './views/tasks.js';
import { openNoteEditor } from './views/notes.js';

const LIMIT = 5; // linhas por grupo antes do "Ver mais"
const STEP = 40; // grupos enormes: quantas linhas a mais a cada "Ver mais"
const DEBOUNCE = 80; // ms depois da última letra
const RECENT_KEY = 'agentonator.search.recent';
const RECENT_MAX = 6;
const QUERY_MAX = 80;

const GROUPS = [
  { id: 'places', title: 'Locais', icon: 'pin', tone: 'green', hint: 'Nome, região, sub-região e observações' },
  { id: 'events', title: 'Eventos', icon: 'ticket', tone: 'orange', hint: 'Nome do evento e do local' },
  { id: 'agenda', title: 'Na agenda', icon: 'calendar', tone: 'accent', hint: 'Avulsos, visitas e eventos com data' },
  { id: 'commitments', title: 'Compromissos', icon: 'repeat', tone: 'blue', hint: 'Sua rotina, pelo nome' },
  { id: 'tasks', title: 'Tarefas', icon: 'checklist', tone: 'yellow', hint: 'Título, observações e subtarefas' },
  { id: 'notes', title: 'Notas', icon: 'notebook', tone: 'teal', hint: 'Título e texto do diário e das notas' },
];
const GROUP = Object.fromEntries(GROUPS.map((g) => [g.id, g]));
const FREQ_TONE = { daily: 'teal', weekly: 'blue', monthly: 'purple', once: 'orange' };

// ---------- pontuação (a mesma de matchScore, com os campos já normalizados) ----------

const SEP = /[\s,.\-/]/; // os separadores de palavra de matchScore
const HAS_SEP = /[\s,.\-/]/;

/** = matchScore(q, ...campos), mas com nq = norm(q) e cada campo já passado por norm() */
function scoreNorm(nq, fields) {
  const wordOk = !HAS_SEP.test(nq); // com espaço ou hífen na busca, "início de palavra" nunca vale (como em matchScore)
  let best = 0;
  for (let i = 0; i < fields.length; i++) {
    const nf = fields[i];
    if (!nf) continue;
    const primary = i === 0;
    let s;
    if (nf.startsWith(nq)) s = primary ? 4 : 2;
    else {
      let at = nf.indexOf(nq);
      if (at < 0) continue;
      s = primary ? 2.5 : 1;
      if (wordOk) {
        for (; at >= 0; at = nf.indexOf(nq, at + 1)) {
          if (SEP.test(nf[at - 1])) { s = primary ? 3 : 1.5; break; }
        }
      }
    }
    if (s > best) best = s;
    if (best === 4) break;
  }
  return best;
}

// ---------- marcar o trecho achado (pelos índices do texto normalizado) ----------

const MARKS = /[\u0300-\u036f]/g;
const PLAIN = /^[\x20-\x7e]*$/;

/** texto normalizado letra a letra (como norm, sem o trim) + de que posição do original veio cada letra */
function normMap(s) {
  if (PLAIN.test(s)) { // só ASCII: mesma posição
    const at = new Array(s.length + 1);
    for (let i = 0; i <= s.length; i++) at[i] = i;
    return { out: s.toLowerCase(), at };
  }
  let out = '';
  const at = [];
  for (let i = 0; i < s.length;) {
    const len = s.codePointAt(i) > 0xffff ? 2 : 1;
    const n = s.slice(i, i + len).normalize('NFD').replace(MARKS, '').toLowerCase();
    for (let k = 0; k < n.length; k++) at.push(i);
    out += n;
    i += len;
  }
  at.push(s.length);
  return { out, at };
}

/** onde marcar: a ocorrência no começo de uma palavra (a que pontuou), senão a primeira */
function bestIndex(out, nq) {
  const first = out.indexOf(nq);
  if (first <= 0 || HAS_SEP.test(nq)) return first;
  for (let i = first; i >= 0; i = out.indexOf(nq, i + 1)) if (SEP.test(out[i - 1])) return i;
  return first;
}

/**
 * O texto com a busca em <mark> — tudo escapado (o html`` escapa cada pedaço). Com 3 letras ou mais, marca
 * cada ocorrência; com 1 ou 2, só a que pontuou (senão a linha fica cheia de marcas).
 */
function hl(text, nq) {
  const s = String(text ?? '');
  if (!nq || !s) return html`${s}`;
  const { out, at } = normMap(s);
  const parts = [];
  let last = 0;
  const one = nq.length < 3;
  for (let i = one ? bestIndex(out, nq) : out.indexOf(nq); i >= 0; i = one ? -1 : out.indexOf(nq, i + nq.length)) {
    const a = at[i];
    let b = at[i + nq.length];
    if (b <= a) b = a + (s.codePointAt(a) > 0xffff ? 2 : 1); // a letra do fim virou mais de uma ao normalizar
    if (a < last) continue;
    parts.push(html`${s.slice(last, a)}<mark class="sr-hl">${s.slice(a, b)}</mark>`);
    last = b;
  }
  if (!parts.length) return html`${s}`;
  parts.push(html`${s.slice(last)}`);
  return html`${parts}`;
}

/** trecho de um texto longo em volta da ocorrência (com … nas pontas), já marcado; null se não achou */
function snippet(text, nq, { before = 28, after = 120 } = {}) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!s || !nq) return null;
  const { out, at } = normMap(s);
  const i = bestIndex(out, nq);
  if (i < 0) return null;
  const a = at[i];
  const b = at[Math.min(i + nq.length, at.length - 1)];
  let start = a - before <= 12 ? 0 : a - before; // perto do começo: mostra desde o começo (sem um "…" para poucas letras)
  if (start > 0) { const sp = s.indexOf(' ', start); if (sp >= 0 && sp < a) start = sp + 1; }
  let end = Math.min(s.length, b + after);
  if (end < s.length) { const sp = s.lastIndexOf(' ', end); if (sp > b) end = sp; }
  return html`${start > 0 ? '…' : ''}${hl(s.slice(start, end), nq)}${end < s.length ? '…' : ''}`;
}

/** junta pedaços ("Zona Sul · Leblon") marcando a busca em cada um */
const hlJoin = (parts, nq, sep = ' · ') => html`${parts.map((p, i) => html`${i ? sep : ''}${hl(p, nq)}`)}`;

// ---------- buscas recentes (só neste aparelho) ----------

function loadRecents() {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).slice(0, RECENT_MAX) : [];
  } catch {
    return [];
  }
}

function saveRecent(q) {
  const t = String(q ?? '').replace(/\s+/g, ' ').trim().slice(0, QUERY_MAX);
  if (!norm(t)) return;
  const k = norm(t);
  const list = [t, ...loadRecents().filter((x) => norm(x) !== k)].slice(0, RECENT_MAX);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch { /* sem espaço: sem recentes */ }
}

function clearRecents() {
  try { localStorage.removeItem(RECENT_KEY); } catch { /* nada a fazer */ }
}

// ---------- índice (montado uma vez por abertura; refeito só se os dados mudarem) ----------

function buildIndex(now = Date.now()) {
  const places = placeMap(state);
  const groups = optGroups(state);
  const nf = (arr) => arr.map((s) => norm(s));
  const rname = (id) => regionById(state, id)?.name || '';

  const subsBy = new Map();
  for (const t of state.tasks || []) {
    if (!t.parentId) continue;
    if (!subsBy.has(t.parentId)) subsBy.set(t.parentId, []);
    subsBy.get(t.parentId).push(t);
  }
  for (const l of subsBy.values()) l.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.createdAt || 0) - (b.createdAt || 0));

  const agenda = [];
  for (const e of state.events) if (e.start != null && e.end != null) agenda.push(eventOcc(e, places, now, groups));
  for (const v of state.visits) if (v.start != null && v.end != null) agenda.push(visitOcc(v, places, now, groups));
  for (const it of state.items || []) if (it.start != null && it.end != null) agenda.push(itemOcc(it, now, groups));

  return {
    now,
    places,
    vstats: allPlaceVisitStats(state, now),
    lists: {
      places: state.places.map((p) => {
        // local só com sub-região: a região dela também vale (buscar a região traz o local)
        const sub = p.regionId ? null : regionById(state, p.subRegionId);
        const parents = sub ? (sub.regionIds || []).map(rname).filter(Boolean) : [];
        return { p, parents, f: nf([...placeSearchFields(state, p), ...parents]) };
      }),
      events: state.events.map((e) => {
        const place = places.get(e.placeId) || null;
        return { e, place, f: nf([e.name, place?.name || '']) };
      }),
      agenda: agenda.map((o) => ({ o, f: nf([o.title, o.subtitle]) })),
      commitments: state.commitments.filter((c) => !c.ended).map((c) => ({ c, f: nf([c.name]) })),
      tasks: state.tasks.filter(isTopTask).map((t) => {
        const subs = subsBy.get(t.id) || [];
        return { t, subs, f: nf([t.title, t.notes, ...subs.map((s) => s.title)]) };
      }),
      notes: state.notes.map((n) => ({ n, f: nf([n.title, n.body]) })),
    },
  };
}

// próximos (e o que está acontecendo) primeiro, do mais perto ao mais longe; depois sem data; depois o passado, do mais recente
const whenRank = (start, end, now) => (start == null ? 1 : end > now ? 0 : 2);
const whenCmp = (a, b, now) => whenRank(a.start, a.end, now) - whenRank(b.start, b.end, now)
  || (a.start == null || b.start == null ? 0 : a.end > now ? a.start - b.start : b.start - a.start);
const dueKey = (x) => effectiveDue(x.t, x.subs) || '9999';

const SORTS = {
  places: (a, b) => b.s - a.s || collator.compare(a.x.p.name || '', b.x.p.name || ''),
  events: (a, b, now) => b.s - a.s || whenCmp(a.x.e, b.x.e, now) || collator.compare(a.x.e.name || '', b.x.e.name || ''),
  // agenda: o que bateu no título vem antes; dentro disso, pela data (próximos primeiro)
  agenda: (a, b, now) => (b.s >= 2.5) - (a.s >= 2.5) || whenCmp(a.x.o, b.x.o, now) || collator.compare(a.x.o.title, b.x.o.title),
  commitments: (a, b) => b.s - a.s || collator.compare(a.x.c.name || '', b.x.c.name || ''),
  tasks: (a, b) => b.s - a.s || !!a.x.t.done - !!b.x.t.done || dueKey(a.x).localeCompare(dueKey(b.x)) || collator.compare(a.x.t.title || '', b.x.t.title || ''),
  notes: (a, b) => b.s - a.s || (b.x.n.updatedAt || 0) - (a.x.n.updatedAt || 0) || collator.compare(noteTitle(a.x.n), noteTitle(b.x.n)),
};

/** pontua tudo; order = os grupos com resultado, o de melhor resultado primeiro (empate: a ordem de sempre) */
function runQuery(ix, q) {
  const nq = norm(q);
  const res = {};
  const best = {};
  let total = 0;
  for (const g of GROUPS) {
    const out = [];
    let top = 0;
    for (const x of ix.lists[g.id]) {
      const s = scoreNorm(nq, x.f);
      if (s > 0) { out.push({ x, s }); if (s > top) top = s; }
    }
    out.sort((a, b) => SORTS[g.id](a, b, ix.now));
    res[g.id] = out;
    best[g.id] = top;
    total += out.length;
  }
  const order = GROUPS.filter((g) => res[g.id].length).sort((a, b) => best[b.id] - best[a.id]); // sort estável: empate fica na ordem de GROUPS
  return { q, nq, res, order, total };
}

// ---------- linhas ----------

const tile = (icon, tone, filled = false) => html`<span class="sr-media sr-tile t-${tone}">${ic(icon, 'i', filled)}</span>`;
const has = (nf, nq) => !!nf && nf.includes(nq);

/** dia de um item da agenda, perto de hoje: "Hoje", "Amanhã", "Qui", "Há 3 dias", "Em 9 dias" (a data fica no quadradinho) */
function relDay(t, now) {
  const n = dayDiff(t, now);
  if (n === 0) return 'Hoje';
  if (n === 1) return 'Amanhã';
  if (n === -1) return 'Ontem';
  if (n > 1 && n < 7) return WD_CAP[new Date(t).getDay()];
  if (n < 0) return cap(agoLabel(-n));
  return n < 60 ? `Em ${n} dias` : n < 730 ? `Em ${Math.round(n / 30)} meses` : `Em ${Math.round(n / 365)} anos`;
}

/** dia curto (coluna da direita): "Hoje", "Amanhã", "Sex", "12 jan" */
function shortDay(t, now) {
  const n = dayDiff(t, now);
  if (n === 0) return 'Hoje';
  if (n === 1) return 'Amanhã';
  if (n > 1 && n < 7) return WD_CAP[new Date(t).getDay()];
  return fmtDateShort(t, now);
}

/** "Amanhã, 30 dez · 21:00" (o mesmo jeito das linhas de evento) */
function whenShort(t, now) {
  const d = new Date(t);
  const day = dayLabel(t, now);
  return `${day}${day.includes(',') ? '' : `, ${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`} · ${fmtHM(t)}`;
}

function placeRow({ p, parents, f }, nq, ix) {
  const inName = has(f[0], nq);
  const parentHit = parents.filter((r) => has(norm(r), nq));
  const area = [regionById(state, p.regionId)?.name || parentHit.join(', '), regionById(state, p.subRegionId)?.name].filter(Boolean);
  const inArea = has(f[1], nq) || has(f[2], nq) || parentHit.length > 0;
  const extra = inName || inArea ? '' : has(f[3], nq) ? p.notes : has(f[4], nq) ? p.address : '';
  const vs = ix.vstats.get(p.id);
  return html`<button type="button" class="sr-row" data-kind="place" data-id="${p.id}">
    ${placeThumb(p, 'sr-media sr-thumb')}
    <span class="sr-main">
      <span class="sr-title">${hl(p.name, nq)}</span>
      ${area.length ? html`<span class="sr-sub">${hlJoin(area, nq)}</span>` : ''}
      ${extra ? html`<span class="sr-snip">${snippet(extra, nq)}</span>` : ''}
      <span class="sr-meta">${catBadge(p.category)}${p.favorite ? html`<span class="badge star-b">${ic('star', 'i xxs', true)}<span class="sr-vh">Favorito</span></span>` : ''}${p.isDate ? html`<span class="badge heart-b">${ic('heart', 'i xxs', true)}<span class="sr-vh">Date</span></span>` : ''}${vs?.count ? html`<span class="sr-stat ok">${ic('check', 'i xxs')}${vs.count} ${vs.count === 1 ? 'visita' : 'visitas'}</span>` : ''}</span>
    </span>
  </button>`;
}

function eventRow({ e, place }, nq, ix) {
  const now = ix.now;
  const sched = e.start != null;
  const done = e.status === 'done' || (sched && e.end <= now && e.status !== 'missed');
  const live = sched && !done && e.status !== 'missed' && e.start <= now && e.end > now;
  return html`<button type="button" class="sr-row" data-kind="event" data-id="${e.id}">
    ${place ? placeThumb(place, 'sr-media sr-thumb') : tile('ticket', 'orange')}
    <span class="sr-main">
      <span class="sr-title">${hl(e.name || place?.name || 'Evento', nq)}</span>
      <span class="sr-sub">${ic('pin', 'i xs')} ${place ? hl(place.name, nq) : 'Local removido'}</span>
      <span class="sr-meta">${sched ? html`<span class="badge ${done || e.status === 'missed' ? '' : 'info'}">${ic('calendar', 'i xs')} ${whenShort(e.start, now)}</span>` : html`<span class="badge">sem data</span>`}${catBadge(e.category || place?.category)}${e.status === 'missed' ? html`<span class="badge">Não aconteceu</span>` : ''}${live ? html`<span class="badge live">Agora</span>` : ''}</span>
    </span>
  </button>`;
}

const AG_KIND = { event: 'Evento', visit: 'Visita', item: 'Horário avulso' };

function agendaRow({ o }, nq, ix) {
  const now = ix.now;
  const d = new Date(o.start);
  const sub = o.kind === 'visit' && o.subtitle === 'Visita ao local' ? '' : o.subtitle; // o texto padrão da visita não ajuda
  const status = o.status === 'ongoing' ? html`<span class="badge live">Agora</span>`
    : o.status === 'done' ? html`<span class="sr-st ok">${ic('checkCircleFill', 'i')}<span class="sr-vh">Feito</span></span>`
      : o.status === 'missed' ? html`<span class="sr-st">${ic('ban', 'i')}<span class="sr-vh">Não aconteceu</span></span>`
        : o.status === 'choose' ? html`<span class="badge info">Escolher</span>` : '';
  return html`<button type="button" class="sr-row ${o.end <= now ? 'past' : ''}" data-kind="agenda" data-id="${o.key}">
    <span class="sr-media sr-date c-${colorOf(o)}"><small>${MONTHS_SHORT[d.getMonth()]}</small><b>${d.getDate()}</b></span>
    <span class="sr-main">
      <span class="sr-title">${o.opt && o.opt.of > 1 ? html`<span class="opt-tag">${o.opt.letter}</span>` : ''}${hl(o.title, nq)}</span>
      <span class="sr-sub sr-when">${relDay(o.start, now)} · ${fmtRange(o.start, o.end)}</span>
      <span class="sr-sub">${ic(KIND_ICON[o.kind], 'i xs')} ${AG_KIND[o.kind] || ''}${sub ? html` · ${hl(sub, nq)}` : ''}</span>
    </span>
    ${status ? html`<span class="sr-right">${status}</span>` : ''}
  </button>`;
}

function commitmentRow({ c }, nq, ix) {
  const now = ix.now;
  const once = c.kind === 'once';
  const next = once ? (c.start != null && c.end > now ? { start: c.start } : null) : nextOccurrence(c, now);
  const ended = once ? !next : !!(c.untilDate && c.untilDate < dateKey(now));
  const summary = once ? (c.start != null ? `${fmtDateShort(c.start, now)} · ${fmtRange(c.start, c.end)}` : 'Compromisso único') : slotsSummary(c);
  return html`<button type="button" class="sr-row ${ended ? 'past' : ''}" data-kind="commitment" data-id="${c.id}">
    ${tile('repeat', FREQ_TONE[c.kind] || 'blue')}
    <span class="sr-main">
      <span class="sr-title">${hl(c.name || 'Compromisso', nq)}</span>
      <span class="sr-sub sr-wrap">${summary}</span>
    </span>
    <span class="sr-right">${ended ? html`<span>Encerrado</span>` : next ? html`<b>${shortDay(next.start, now)}</b><span>${fmtHM(next.start)}</span>` : ''}</span>
  </button>`;
}

function taskRow({ t, subs, f }, nq, ix) {
  const now = ix.now;
  const cat = (state.cats || []).find((c) => c.id === t.catId);
  const di = t.done ? null : dueInfo({ ...t, due: effectiveDue(t, subs) }, now);
  const pr = progressOf(subs);
  let extra = '';
  if (!has(f[0], nq)) {
    if (has(f[1], nq)) extra = html`<span class="sr-snip">${snippet(t.notes, nq)}</span>`;
    else {
      const st = subs.find((s) => has(norm(s.title), nq));
      if (st) extra = html`<span class="sr-sub">${ic(t.steps ? 'steps' : 'checklist', 'i xs')} ${t.steps ? 'etapa' : 'subtarefa'}: ${hl(st.title, nq)}</span>`;
    }
  }
  return html`<button type="button" class="sr-row ${t.done ? 'done' : ''}" data-kind="task" data-id="${t.id}">
    ${t.done ? tile('checkCircleFill', 'green') : tile('checklist', 'yellow')}
    <span class="sr-main">
      <span class="sr-title">${hl(t.title, nq)}</span>
      ${extra}
      <span class="sr-meta">${cat ? html`<span class="badge">${cat.name}</span>` : ''}${t.done ? html`<span class="tdue done">${ic('check', 'i xxs')} feita</span>` : di ? html`<span class="tdue ${di.tone}">${ic('clock', 'i xxs')} ${di.label}</span>` : ''}${subs.length ? html`<span class="tprog ${pr.done === pr.total ? 'full' : ''}">${ic(t.steps ? 'steps' : 'checklist', 'i xxs')} ${pr.done}/${pr.total}</span>` : ''}</span>
    </span>
  </button>`;
}

/** "editada hoje 14:32", "criada sáb, 22 nov" (como nos cartões de nota) */
function noteStamp(n, now) {
  const edited = n.updatedAt && n.createdAt && n.updatedAt - n.createdAt > 60e3;
  const t = edited ? n.updatedAt : n.createdAt;
  if (!t) return '';
  const d = dayLabel(t, now);
  return `${edited ? 'editada' : 'criada'} ${(d === 'Hoje' || d === 'Ontem' ? `${d} ${fmtHM(t)}` : d).toLowerCase()}`;
}

function noteRow({ n, f }, nq, ix) {
  const title = noteTitle(n);
  const titled = !!(n.title || '').trim();
  let snip = null;
  if (has(f[1], nq)) {
    // sem título, a primeira linha do texto já é o título: o trecho vem do resto (ou da primeira linha, se o título cortou)
    const body = String(n.body || '').trim();
    const [first, ...rest] = body.split('\n');
    const tries = titled ? [body] : [rest.join('\n'), has(norm(title), nq) ? '' : first];
    for (const s of tries) if (!snip && s) snip = snippet(s, nq);
  }
  const ex = snip || noteExcerpt(n, 140);
  const cat = n.catId ? (state.cats || []).find((c) => c.id === n.catId) : null;
  return html`<button type="button" class="sr-row" data-kind="note" data-id="${n.id}">
    ${n.thumb ? html`<img class="sr-media sr-thumb" src="${n.thumb}" alt="" loading="lazy" decoding="async">` : tile('notebook', 'teal')}
    <span class="sr-main">
      <span class="sr-title">${hl(title, nq)}</span>
      ${ex ? html`<span class="sr-snip">${ex}</span>` : ''}
      <span class="sr-meta">${cat ? html`<span class="badge">${cat.name}</span>` : ''}<span class="sr-stat">${noteStamp(n, ix.now)}</span></span>
    </span>
  </button>`;
}

const ROWS = { places: placeRow, events: eventRow, agenda: agendaRow, commitments: commitmentRow, tasks: taskRow, notes: noteRow };

// ---------- blocos da folha ----------

function sectionHTML(g, list, nq, n, ix) {
  const vis = list.slice(0, n);
  const hidden = list.length - vis.length;
  return html`<section class="sr-sec" data-sec="${g.id}">
    <div class="sr-sec-h"><span class="sr-sec-ic t-${g.tone}" aria-hidden="true">${ic(g.icon, 'i')}</span><h3 class="sr-sec-t">${g.title}</h3><span class="sr-sec-n">${list.length}<span class="sr-vh"> ${list.length === 1 ? 'resultado' : 'resultados'}</span></span></div>
    <div class="sr-card">${vis.map((x) => ROWS[g.id](x.x, nq, ix))}${hidden > 0
  ? html`<button type="button" class="sr-more" data-more="${g.id}">Ver mais (${hidden})${ic('chevDown', 'i sm')}</button>`
  : list.length > LIMIT ? html`<button type="button" class="sr-more less" data-less="${g.id}">Ver menos${ic('chevDown', 'i sm')}</button>` : ''}</div>
  </section>`;
}

function noneHTML(q) {
  return html`<div class="sr-none">
    <div class="sr-none-ic">${ic('search', 'i')}</div>
    <div class="sr-none-t">Nada encontrado</div>
    <div class="sr-none-d">Nenhum resultado para “<b>${q.trim()}</b>”. Tente outra palavra, ou só o começo do nome.</div>
  </div>`;
}

function idleHTML(recents) {
  const counts = {
    places: state.places.length,
    events: state.events.length,
    agenda: state.events.filter((e) => e.start != null).length + state.visits.filter((v) => v.start != null).length + (state.items || []).filter((i) => i.start != null).length,
    commitments: state.commitments.filter((c) => !c.ended).length,
    tasks: state.tasks.filter(isTopTask).length,
    notes: state.notes.length,
  };
  return html`${recents.length ? html`<section class="sr-sec sr-recents">
      <div class="sr-sec-h"><h3 class="sr-sec-t">Recentes</h3><button type="button" class="sr-link" data-act="clear-recents">Limpar</button></div>
      <div class="sr-card">${recents.map((r, i) => html`<button type="button" class="sr-rec" data-recent="${i}">${ic('history', 'i sm')}<span class="sr-rec-t">${r}</span>${ic('arrowUp', 'i sm sr-fill')}</button>`)}</div>
    </section>` : ''}
    <section class="sr-sec sr-tips">
      <div class="sr-sec-h"><h3 class="sr-sec-t">Dá para buscar em</h3></div>
      <div class="sr-card">${GROUPS.map((g) => html`<div class="sr-tip">${tile(g.icon, g.tone)}<span class="sr-main"><span class="sr-tip-t">${g.title}</span><span class="sr-tip-d">${g.hint}</span></span><span class="sr-tip-n">${counts[g.id] || ''}</span></div>`)}</div>
      <p class="sr-foot">Acento e maiúscula não fazem diferença: “sisifo” acha “Sísifo”.</p>
    </section>`;
}

/** o resultado ainda existe? (pode ter sido apagado com a busca aberta) */
function stillThere(kind, id) {
  const inList = (arr) => (arr || []).some((x) => x.id === id);
  switch (kind) {
    case 'place': return inList(state.places);
    case 'event': return inList(state.events);
    case 'agenda': return !!occByKey(state, id);
    case 'commitment': return inList(state.commitments);
    case 'task': return inList(state.tasks);
    case 'note': return inList(state.notes);
    default: return false;
  }
}

function toEl(h) {
  const t = document.createElement('template');
  t.innerHTML = String(h);
  return t.content.firstElementChild;
}

// ---------- a folha ----------

/**
 * Abre a busca em tudo. show (o show() do app) vem de quem chama — aqui os resultados abrem fichas, não telas.
 * Resolve quando a folha fecha.
 */
export function openSearch({ show } = {}) {
  // dois toques rápidos no botão de busca: não abre outra por cima
  const already = document.querySelector('.sheet-wrap:not(.closing) > .sheet.search-sheet');
  if (already) { already.querySelector('.sr-input')?.focus({ preventScroll: true }); return Promise.resolve(); }

  const ctl = openSheet({
    title: 'Buscar',
    left: 'Fechar',
    className: 'search-sheet',
    body: html`<div class="sr-bar" data-ref="bar">
        <label class="sr-field">${ic('search', 'i sm')}<input type="search" class="sr-input" name="q" placeholder="Locais, eventos, tarefas, notas…" aria-label="Buscar em tudo" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" maxlength="${QUERY_MAX}"><button type="button" class="sr-clear" data-act="clear" aria-label="Limpar busca" hidden>${ic('xCircle', 'i sm')}</button></label>
      </div>
      <div class="sr-vh" role="status" aria-live="polite" data-ref="live"></div>
      <div class="sr-results" data-ref="results"></div>`,
  });
  const body = ctl.body;
  const bar = body.querySelector('[data-ref="bar"]');
  const input = body.querySelector('.sr-input');
  const clearBtn = body.querySelector('.sr-clear');
  const live = body.querySelector('[data-ref="live"]');
  const results = body.querySelector('[data-ref="results"]');

  let ix = null; // índice da busca (montado na primeira letra, ou logo depois de abrir)
  let last = null; // a busca desenhada agora: { q, nq, res, total }
  let recents = [];
  const shown = new Map(); // grupo -> quantas linhas aparecem ("Ver mais")
  let timer = 0;
  const index = () => { if (!ix) ix = buildIndex(); return ix; };

  const render = () => {
    clearTimeout(timer);
    const q = input.value;
    clearBtn.hidden = !q;
    if (!norm(q)) {
      last = null;
      shown.clear();
      recents = loadRecents();
      setHTML(results, idleHTML(recents));
      live.textContent = '';
      return;
    }
    const r = runQuery(index(), q);
    const fresh = !last || last.nq !== r.nq;
    if (fresh) shown.clear(); // busca nova: cada grupo volta a mostrar 5
    last = r;
    setHTML(results, r.total ? html`${r.order.map((g) => sectionHTML(g, r.res[g.id], r.nq, shown.get(g.id) || LIMIT, ix))}` : noneHTML(q));
    live.textContent = r.total ? `${r.total} ${r.total === 1 ? 'resultado' : 'resultados'}` : 'Nada encontrado';
    if (fresh && body.scrollTop > 0) body.scrollTop = 0; // busca nova começa do topo
  };

  const expand = (gid, more) => {
    const list = last?.res[gid];
    const sec = results.querySelector(`[data-sec="${gid}"]`);
    if (!list || !sec) return;
    const cur = shown.get(gid) || LIMIT;
    const n = more ? (list.length - cur <= STEP + 10 ? list.length : cur + STEP) : LIMIT;
    shown.set(gid, n);
    const el = toEl(sectionHTML(GROUP[gid], list, last.nq, n, index()));
    sec.replaceWith(el);
    if (!more) { // voltou para 5: o título do grupo fica à vista, logo abaixo do campo
      const gap = el.getBoundingClientRect().top - bar.getBoundingClientRect().bottom;
      if (gap < 0) body.scrollTop += gap - 6;
    }
  };

  const openResult = (kind, id) => {
    if (!stillThere(kind, id)) { ix = null; render(); return; } // foi apagado agora há pouco: só atualiza a lista
    saveRecent(input.value);
    ctl.close();
    if (kind === 'place') openPlaceDetail(id);
    else if (kind === 'event') openEventForm({ id });
    else if (kind === 'agenda') openOccurrenceSheet(id);
    else if (kind === 'commitment') openCommitmentForm({ id });
    else if (kind === 'task') openTaskForm({ id });
    else if (kind === 'note') openNoteEditor({ id });
  };

  input.addEventListener('input', () => {
    clearBtn.hidden = !input.value;
    clearTimeout(timer);
    if (!norm(input.value)) render(); // apagou tudo: volta já para as recentes
    else timer = setTimeout(render, DEBOUNCE);
  });
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter') { // "buscar" do teclado: mostra tudo (sem o teclado na frente) e guarda nas recentes
      e.preventDefault();
      render();
      if (last?.total) saveRecent(input.value);
      input.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      if (input.value) { input.value = ''; render(); } else ctl.close();
    }
  });
  clearBtn.addEventListener('mousedown', (e) => e.preventDefault()); // não tira o foco do campo
  body.addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest('[data-act="clear"]')) { input.value = ''; render(); input.focus({ preventScroll: true }); return; }
    const rec = t.closest('[data-recent]');
    if (rec) {
      const r = recents[Number(rec.dataset.recent)];
      if (r) { input.value = r; render(); input.blur(); }
      return;
    }
    if (t.closest('[data-act="clear-recents"]')) { clearRecents(); render(); return; }
    const more = t.closest('[data-more]');
    if (more) { input.blur(); expand(more.dataset.more, true); return; } // quer ver a lista: sem o teclado na frente
    const less = t.closest('[data-less]');
    if (less) { expand(less.dataset.less, false); return; }
    const row = t.closest('.sr-row[data-kind]');
    if (row) openResult(row.dataset.kind, row.dataset.id);
  });
  // arrastar a lista esconde o teclado (como no iPhone)
  let y0 = null;
  body.addEventListener('touchstart', (e) => { y0 = e.target.closest('.sr-field') ? null : e.touches[0].clientY; }, { passive: true });
  body.addEventListener('touchmove', (e) => {
    if (y0 == null || document.activeElement !== input) return;
    if (Math.abs(e.touches[0].clientY - y0) > 10) { input.blur(); y0 = null; }
  }, { passive: true });
  // o campo ganha fundo de vidro quando a lista passa por baixo dele
  body.addEventListener('scroll', () => bar.classList.toggle('stuck', body.scrollTop > 2), { passive: true });

  // os dados mudaram com a busca aberta (ex.: a varredura de cada minuto): refaz o índice e a lista
  const unsub = subscribe(() => { ix = null; clearTimeout(timer); timer = setTimeout(render, 150); });
  const warm = setTimeout(index, 260); // monta o índice depois da animação de abrir: a primeira letra já sai na hora
  ctl.result.then(() => { unsub(); clearTimeout(timer); clearTimeout(warm); });

  render();
  // foco agora, ainda dentro do toque — senão o iPhone não abre o teclado. A folha entra quase no lugar (sem subir
  // de baixo), então o campo já está onde vai ficar e a tela não pula.
  input.focus({ preventScroll: true });
  return ctl.result;
}
