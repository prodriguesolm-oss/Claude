// Filtros em seções e ordenações compartilhados: aba Locais, escolha de local (agenda / formulários) e Histórico.
import { state } from './store.js';
import { actionSheet } from './ui.js';
import { byName, collator } from './util.js';
import { regionsOf, subsOf, allPlaceVisitStats } from './places.js';

export const CAT_OPTIONS = [
  ['cultura', 'Cultura'],
  ['aventura', 'Aventura'],
  ['bares', 'Bares e restaurantes'],
  ['outros', 'Outros'],
];
const CAT_ORDER = ['cultura', 'aventura', 'bares', 'outros', null];
export const catRank = (c) => { const i = CAT_ORDER.indexOf(c || null); return i < 0 ? CAT_ORDER.length : i; };

/** grupo de categorias (vale qualquer uma das ligadas) a partir de uma função que diz a categoria do item */
export const catSection = (catOf) => ({ id: 'cat', label: 'Categoria', mode: 'any', options: CAT_OPTIONS.map(([v, l]) => [v, l, (x) => catOf(x) === v]) });

/**
 * Região e Sub-região (do próprio local, ou do local do evento / do registro). Só aparecem se houver
 * regiões (ou sub-regiões) cadastradas. Na lista de sub-regiões, as que não teriam nenhum item somem
 * (ex.: escolhida a região Zona Sul, só aparecem as sub-regiões da Zona Sul).
 */
export function regionSections(placeOf) {
  const regs = regionsOf(state);
  const subs = subsOf(state);
  const out = [];
  if (regs.length) {
    out.push({ id: 'region', label: 'Região', mode: 'any', options: [...regs.map((r) => [r.id, r.name, (x) => placeOf(x)?.regionId === r.id]), ['none', 'Sem região', (x) => !placeOf(x)?.regionId]] });
  }
  if (subs.length) {
    out.push({ id: 'sub', label: 'Sub-região', mode: 'any', hideZero: true, options: [...subs.map((r) => [r.id, r.name, (x) => placeOf(x)?.subRegionId === r.id]), ['none', 'Sem sub-região', (x) => !placeOf(x)?.subRegionId]] });
  }
  return out;
}

/**
 * Avaliação (v23, um menu só): ★ Favorito, 👍 Gostei, 👎 Não gostei e ♥ Date.
 * Favorito / Gostei / Não gostei: vale qualquer um marcado (favorito conta como gostei).
 * Date soma com os outros: Gostei + Date = os que você gostou e são date.
 * of(x): de onde vêm as marcas (o próprio item, ou o local/evento de um registro do Histórico).
 */
export const opinionSection = (of = (x) => x) => ({
  id: 'mark', label: 'Avaliação', mode: 'mixed',
  hint: 'Favorito, Gostei e Não gostei: vale qualquer um. Date soma com os outros (Gostei + Date = os dois).',
  options: [
    ['fav', '★ Favorito', (x) => !!of(x)?.favorite],
    ['like', '👍 Gostei', (x) => !!(of(x)?.liked || of(x)?.favorite)],
    ['dislike', '👎 Não gostei', (x) => !!of(x)?.disliked],
    ['date', '♥ Date', (x) => !!of(x)?.isDate, { and: true }],
  ],
});

// ---------- Locais ----------
// um menu por tipo: Status (visitados / não visitados) · Favorito/Date · Categoria · Região · Sub-região
export const placeFacets = () => [
  { id: 'visit', label: 'Status', mode: 'any', options: [['todo', 'Não visitados', (p) => !p.visited], ['visited', 'Visitados', (p) => !!p.visited]] },
  opinionSection(),
  catSection((p) => p.category || null),
  ...regionSections((p) => p),
];

export const PLACE_SORTS = [
  ['default', 'Padrão: não visitados, depois visitados', 'Padrão'],
  ['name', 'Nome (A–Z)', 'A–Z'],
  ['recent', 'Adicionados recentemente', 'Recentes'],
  ['old', 'Adicionados há mais tempo', 'Antigos'],
  ['visited', 'Visitados recentemente', 'Visitados'],
  ['most', 'Mais visitados (vezes, depois horas)', 'Mais idas'],
  ['next', 'Próximos na agenda', 'Agenda'],
  ['cat', 'Por categoria', 'Categoria'],
];

/** próximo evento/visita agendado de cada local */
export function nextByPlace(now = Date.now()) {
  const m = new Map();
  for (const x of [...state.events, ...state.visits]) {
    if (x.start == null || x.end <= now || x.status === 'missed' || x.status === 'done') continue;
    const cur = m.get(x.placeId);
    if (!cur || x.start < cur.start) m.set(x.placeId, x.start);
  }
  return m;
}

/** comparador de locais para a ordem escolhida */
export function placeComparator(sort) {
  const created = (p) => p.createdAt || 0;
  switch (sort) {
    case 'recent': return (a, b) => created(b) - created(a) || byName(a, b);
    case 'old': return (a, b) => created(a) - created(b) || byName(a, b);
    case 'visited': return (a, b) => (b.visited ? b.visitedAt || 1 : 0) - (a.visited ? a.visitedAt || 1 : 0) || byName(a, b);
    case 'next': {
      const nx = nextByPlace();
      return (a, b) => (nx.get(a.id) ?? Infinity) - (nx.get(b.id) ?? Infinity) || byName(a, b);
    }
    case 'most': {
      const vs = allPlaceVisitStats(state);
      const n = (p) => vs.get(p.id)?.count || 0;
      const h = (p) => vs.get(p.id)?.totalMs || 0;
      return (a, b) => n(b) - n(a) || h(b) - h(a) || byName(a, b);
    }
    case 'cat': return (a, b) => catRank(a.category) - catRank(b.category) || byName(a, b);
    case 'name': return byName;
    default: return (a, b) => (!!a.visited - !!b.visited) || byName(a, b); // padrão: não visitados primeiro
  }
}

// ---------- Eventos ----------
// "Visitado" (feito) = marcado como feito, ou a data já passou (e não foi "não aconteceu")
export const evVisited = (e, now = Date.now()) => e.status === 'done' || (e.status !== 'missed' && e.start != null && e.end <= now);
const evPlace = (e) => state.places.find((p) => p.id === e.placeId);
export const evCat = (e) => e.category || evPlace(e)?.category || null;

export const eventFacets = () => [
  { id: 'visit', label: 'Status', mode: 'any', options: [['todo', 'Não visitados', (e) => !evVisited(e)], ['visited', 'Visitados', (e) => evVisited(e)]] },
  opinionSection(),
  catSection(evCat),
  ...regionSections(evPlace),
];

export const EVENT_SORTS = [
  ['default', 'Padrão: não visitados, depois visitados', 'Padrão'],
  ['date', 'Por data: próximos, sem data, passados', 'Data'],
  ['name', 'Nome (A–Z)', 'A–Z'],
  ['recent', 'Adicionados recentemente', 'Recentes'],
  ['old', 'Adicionados há mais tempo', 'Antigos'],
  ['visited', 'Feitos recentemente', 'Feitos'],
  ['cat', 'Por categoria', 'Categoria'],
];

/** ordem dentro dos "não visitados": com data (mais próximos primeiro), sem data (A–Z), "não aconteceu" por último */
export function eventPendingCmp(now = Date.now()) {
  const rank = (e) => (e.start != null && e.end > now ? 0 : e.start == null ? 1 : 2);
  return (a, b) => rank(a) - rank(b) || (rank(a) === 0 ? a.start - b.start : rank(a) === 2 ? b.start - a.start : 0) || byName(a, b);
}
const doneAtOf = (e) => e.doneAt ?? e.end ?? 0;

export function eventComparator(sort, now = Date.now()) {
  const created = (e) => e.createdAt || 0;
  const pending = eventPendingCmp(now);
  switch (sort) {
    case 'name': return byName;
    case 'recent': return (a, b) => created(b) - created(a) || byName(a, b);
    case 'old': return (a, b) => created(a) - created(b) || byName(a, b);
    case 'visited': return (a, b) => (evVisited(b, now) - evVisited(a, now)) || (evVisited(a, now) ? doneAtOf(b) - doneAtOf(a) : pending(a, b));
    case 'cat': return (a, b) => catRank(evCat(a)) - catRank(evCat(b)) || byName(a, b);
    case 'date': return pending;
    default: return (a, b) => (evVisited(a, now) - evVisited(b, now)) || (evVisited(a, now) ? doneAtOf(b) - doneAtOf(a) : pending(a, b));
  }
}

// ---------- ordem escolhida ----------
// Vale enquanto o app está aberto (trocar de aba mantém); ao abrir o app de novo, toda lista volta à ordem padrão.
const chosen = new Map();
export const sortOf = (key, sorts) => {
  const v = chosen.get(key);
  return sorts.some((s) => s[0] === v) ? v : sorts[0][0];
};

/** abre o menu "Ordenar por". Retorna a ordem escolhida (ou null se não mudou) */
export async function chooseSort(key, sorts) {
  const cur = sortOf(key, sorts);
  const v = await actionSheet({
    title: 'Ordenar por',
    actions: sorts.map(([value, label]) => ({ label: `${value === cur ? '✓ ' : ''}${label}`, value })),
  });
  if (!v || v === cur) return null;
  chosen.set(key, v);
  return v;
}

// ---------- Layout 2: "filtro de antes" ----------
// O último conjunto de filtros usado em cada lista (Locais, Eventos, Histórico, To do, Notas, Afazeres) vira um
// botão de um toque quando nenhum filtro está ligado. A lista continua abrindo sem filtro. A lembrança fica só
// neste aparelho (localStorage), fora dos dados: não vai para o backup e não muda nada no banco.
const LAST_KEY = 'agentonator.l2.lastFilters';
const readLast = () => {
  try { const v = JSON.parse(localStorage.getItem(LAST_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
};

/** guarda o conjunto de filtros ligados de uma lista (só quando há algum ligado: "Limpar" não apaga a lembrança).
 *  Seções com recall: false (ex.: "Para já", que já é um botão de um toque) não entram na lembrança. */
export function rememberFacets(key, sel, sections = null) {
  const skip = new Set((sections || []).filter((s) => s.recall === false).map((s) => s.id));
  const clean = Object.fromEntries(Object.entries(sel || {}).filter(([k, v]) => !skip.has(k) && Array.isArray(v) && v.length).map(([k, v]) => [k, v.map(String)]));
  if (!Object.keys(clean).length) return;
  try {
    const all = readLast();
    all[key] = clean;
    localStorage.setItem(LAST_KEY, JSON.stringify(all));
  } catch { /* sem localStorage (ou cheio): fica sem a lembrança, a lista funciona igual */ }
}

/** o último conjunto usado naquela lista, só com as opções que ainda existem (região ou categoria apagada some); null se não sobrar nada */
export function lastFacets(key, sections) {
  const saved = readLast()[key];
  if (!saved || typeof saved !== 'object') return null;
  const out = {};
  for (const s of sections) {
    if (s.recall === false) continue;
    const vals = Array.isArray(saved[s.id]) ? saved[s.id].filter((v) => s.options.some((o) => o[0] === v)) : [];
    if (vals.length) out[s.id] = vals;
  }
  return Object.keys(out).length ? out : null;
}

/** nome do conjunto: "Não visitados · Aventura" (1 ou 2 escolhas) ou "Date + 2" (3 ou mais), na ordem dos menus */
export function facetsLabel(sections, sel) {
  const names = [];
  for (const s of sections) {
    for (const [v, label] of s.options) if ((sel[s.id] || []).includes(v)) names.push(String(label).replace(/^[^\p{L}\p{N}]+/u, '') || String(label));
  }
  return names.length > 2 ? `${names[0]} + ${names.length - 1}` : names.join(' · ');
}

export { collator };
