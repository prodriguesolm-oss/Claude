// Lógica pura dos locais: regiões e sub-regiões, texto de busca e histórico de visitas.
import { visitOcc, eventOcc, optGroups } from './schedule.js';
import { HOUR, dateKey, startOfDay } from './time.js';
import { collator } from './util.js';

const byNm = (a, b) => collator.compare(a.name || '', b.name || '');

// ---------- regiões e sub-regiões ----------
// Uma sub-região é sempre ligada a uma ou mais regiões (regionIds). Um local tem regionId e/ou subRegionId.

export const regionsOf = (state) => (state.regions || []).filter((r) => r.kind === 'region').sort(byNm);

/** sub-regiões; com regionId, só as ligadas a essa região */
export const subsOf = (state, regionId = null) => (state.regions || [])
  .filter((r) => r.kind === 'sub' && (!regionId || (r.regionIds || []).includes(regionId)))
  .sort(byNm);

export const regionById = (state, id) => (id ? (state.regions || []).find((r) => r.id === id) || null : null);

/** ao escolher uma sub-região sem região: a região dela (se forem várias, a primeira em ordem alfabética) */
export function defaultRegionFor(state, sub) {
  if (!sub) return null;
  return (sub.regionIds || []).map((id) => regionById(state, id)).filter((r) => r && r.kind === 'region').sort(byNm)[0] || null;
}

/** "Zona Sul · Copacabana" (região · sub-região) */
export function placeArea(state, p) {
  if (!p) return '';
  const r = regionById(state, p.regionId);
  const s = regionById(state, p.subRegionId);
  return [r?.name, s?.name].filter(Boolean).join(' · ');
}

/** campos usados na busca de locais: nome, região, sub-região, observações (e o endereço antigo, se houver) */
export function placeSearchFields(state, p) {
  return [p.name, regionById(state, p.regionId)?.name, regionById(state, p.subRegionId)?.name, p.notes, p.address];
}

// ---------- histórico de visitas de um local ----------
// Conta as visitas e os eventos da agenda feitos naquele local, e a marcação "visitado". A marcação é
// ignorada se no mesmo dia houver uma visita/evento da agenda no local (é a mesma ida); senão conta
// como uma ida de 1 hora. Sem data (ex.: importado), conta uma ida de 1 hora "antes do Agentonator".

const MARK_MS = HOUR;

export function placeVisits(state, placeId, now = Date.now()) {
  const place = state.places.find((p) => p.id === placeId);
  if (!place) return { list: [], stats: emptyStats() };
  const places = new Map(state.places.map((p) => [p.id, p]));
  const list = collectVisits(place, state.visits, state.events, places, optGroups(state), now);
  return { list, stats: visitStats(list, now) };
}

/**
 * Os mesmos números da aba Visitas, de todos os locais de uma vez (para as listas):
 * Map id do local -> { count, totalMs, last, daysSince, …, estimated } — só os que têm alguma ida.
 * estimated: entra alguma ida sem horário na agenda (contada como 1 hora).
 */
export function allPlaceVisitStats(state, now = Date.now()) {
  const places = new Map(state.places.map((p) => [p.id, p]));
  const groups = optGroups(state);
  const by = (arr) => {
    const m = new Map();
    for (const x of arr) { if (!x.placeId) continue; if (!m.has(x.placeId)) m.set(x.placeId, []); m.get(x.placeId).push(x); }
    return m;
  };
  const vBy = by(state.visits);
  const eBy = by(state.events);
  const out = new Map();
  for (const p of state.places) {
    const list = collectVisits(p, vBy.get(p.id) || [], eBy.get(p.id) || [], places, groups, now);
    if (list.length) out.set(p.id, { ...visitStats(list, now), estimated: list.some((x) => x.assumed) });
  }
  return out;
}

/** "hoje", "ontem", "há 5 dias", "há 3 meses" */
export function agoLabel(days) {
  if (days == null) return '';
  if (days === 0) return 'hoje';
  if (days === 1) return 'ontem';
  if (days < 60) return `há ${days} dias`;
  const m = Math.round(days / 30);
  return m < 24 ? `há ${m} meses` : `há ${Math.round(days / 365)} anos`;
}

function collectVisits(place, visits, events, places, groups, now) {
  const placeId = place.id;
  const timed = [];
  const marks = [];
  for (const v of visits) {
    if (v.placeId !== placeId || v.start == null) continue;
    const o = visitOcc(v, places, now, groups);
    if (o.status === 'done') timed.push({ kind: 'visit', key: o.key, title: 'Visita', start: o.start, end: o.end, ms: o.end - o.start });
  }
  for (const e of events) {
    if (e.placeId !== placeId) continue;
    if (e.start != null) {
      const o = eventOcc(e, places, now, groups);
      if (o.status === 'done') timed.push({ kind: 'event', key: o.key, title: e.name, start: o.start, end: o.end, ms: o.end - o.start });
    } else if (e.status === 'done') { // evento sem data marcado como feito: conta como uma ida de 1h
      marks.push({ kind: 'event', title: e.name, start: e.doneAt || null, end: e.doneAt ? e.doneAt + MARK_MS : null, ms: MARK_MS, assumed: true });
    }
  }
  if (place.visited) {
    const at = place.visitedAt ?? null;
    marks.push({ kind: 'mark', title: at == null ? 'Visitado antes do Agentonator' : 'Marcado como visitado', start: at, end: at == null ? null : at + MARK_MS, ms: MARK_MS, assumed: true });
  }
  const days = new Set();
  for (const t of timed) { days.add(dateKey(t.start)); days.add(dateKey(t.end - 1)); }
  const list = [...timed];
  for (const m of marks) {
    if (m.start != null && days.has(dateKey(m.start))) continue; // mesma ida já contada pela agenda
    if (m.start != null) days.add(dateKey(m.start));
    list.push(m);
  }
  list.sort((a, b) => (b.start ?? -Infinity) - (a.start ?? -Infinity));
  return list;
}

function emptyStats() { return { count: 0, totalMs: 0, avgMs: 0, first: null, last: null, daysSince: null, longestMs: 0 }; }

function visitStats(list, now) {
  if (!list.length) return emptyStats();
  const dated = list.filter((x) => x.start != null).map((x) => x.start);
  const totalMs = list.reduce((s, x) => s + x.ms, 0);
  const last = dated.length ? Math.max(...dated) : null;
  return {
    count: list.length,
    totalMs,
    avgMs: totalMs / list.length,
    first: dated.length ? Math.min(...dated) : null,
    last,
    // em dias do calendário: algo de anteontem às 20h é "há 2 dias" mesmo à 1h da manhã
    daysSince: last == null ? null : Math.max(0, Math.round((startOfDay(now) - startOfDay(last)) / (24 * HOUR))),
    longestMs: Math.max(...list.map((x) => x.ms)),
  };
}
