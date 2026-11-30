// Cálculo da aba Resumo (lógica pura, sem tela): quantas horas foram feitas em cada tipo de programa
// (aventura, cultura, bares e restaurantes, outros) e em cada compromisso com "Incluir no resumo",
// num período, com média por dia corrido e por dia útil. A fonte é a própria agenda.
import { expand } from './schedule.js';
import { HOUR, DAY, dateKey, parseDateKey, startOfDay, addDays } from './time.js';
import { norm } from './util.js';

// ---------- nomes de compromisso (o mesmo nome conta como um só no resumo) ----------
export const nameKey = (s) => norm(s).replace(/\s+/g, ' ');

/** compromissos com o mesmo nome (sem diferenciar maiúsculas/acentos), menos `exceptId` */
export function sameNameCommitments(state, name, exceptId = null) {
  const k = nameKey(name);
  if (!k) return [];
  return state.commitments.filter((c) => c.id !== exceptId && nameKey(c.name) === k);
}

// ---------- dias úteis ----------
// Fins de semana e feriados nacionais não são dias úteis. Entram também Carnaval (segunda e terça)
// e Corpus Christi, que quase todo mundo folga (oficialmente são "ponto facultativo").

/** domingo de Páscoa (algoritmo de Meeus/Jones/Butcher, calendário gregoriano) */
export function easter(y) {
  const a = y % 19; const b = Math.floor(y / 100); const c = y % 100;
  const d = Math.floor(b / 4); const e = b % 4; const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3); const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4); const k = c % 4; const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(y, month - 1, day);
}

const FIXED = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'];
const holidayCache = new Map();
/** feriados do ano: Map dateKey -> nome */
export function holidaysOf(y) {
  if (holidayCache.has(y)) return holidayCache.get(y);
  const m = new Map();
  const names = { '01-01': 'Ano Novo', '04-21': 'Tiradentes', '05-01': 'Dia do Trabalho', '09-07': 'Independência', '10-12': 'Nossa Senhora Aparecida', '11-02': 'Finados', '11-15': 'Proclamação da República', '11-20': 'Consciência Negra', '12-25': 'Natal' };
  for (const md of FIXED) m.set(`${y}-${md}`, names[md]);
  const e = easter(y).getTime();
  const rel = (n, label) => m.set(dateKey(addDays(e, n)), label);
  rel(-48, 'Carnaval'); rel(-47, 'Carnaval'); rel(-2, 'Sexta-feira Santa'); rel(60, 'Corpus Christi');
  holidayCache.set(y, m);
  return m;
}

export function isBusinessDay(dk) {
  const d = parseDateKey(dk);
  const wd = d.getDay();
  if (wd === 0 || wd === 6) return false;
  return !holidaysOf(d.getFullYear()).has(dk);
}

/** dias (chaves) que tocam [from, to) */
export function daysIn(from, to) {
  const out = [];
  for (let d = startOfDay(from); d < to; d = addDays(d, 1)) out.push(dateKey(d));
  return out;
}

// ---------- períodos ----------
/**
 * kind: '7d' | '30d' | 'custom' (custom: { from: 'AAAA-MM-DD', to: 'AAAA-MM-DD' }).
 * O fim nunca passa de agora (o futuro ainda não foi feito). prev = período anterior do mesmo tamanho.
 */
export function periodRange(kind, now = Date.now(), custom = null) {
  const today = startOfDay(now);
  let from;
  let end; // fim do período (exclusivo), antes de cortar em "agora"
  if (kind === 'custom' && custom?.from) {
    from = startOfDay(parseDateKey(custom.from).getTime());
    const t = custom.to ? startOfDay(parseDateKey(custom.to).getTime()) : today;
    end = addDays(Math.max(t, from), 1);
  } else {
    const n = kind === '30d' ? 30 : 7;
    from = addDays(today, -(n - 1));
    end = addDays(today, 1);
  }
  const to = Math.min(end, now);
  const dayKeys = to > from ? daysIn(from, to) : [];
  const n = dayKeys.length;
  const prevFrom = addDays(from, -Math.max(n, 1));
  return {
    kind, from, to, end, days: n, dayKeys,
    bizDays: dayKeys.filter(isBusinessDay).length,
    prevFrom, prevTo: from,
  };
}

// ---------- o que entra no resumo ----------
export const CAT_IDS = ['aventura', 'cultura', 'bares', 'outros'];
export const CAT_NAMES = { aventura: 'Aventura', cultura: 'Cultura', bares: 'Bares e restaurantes', outros: 'Outros', none: 'Sem classificação' };

/**
 * Compromissos com "Incluir no resumo", agrupados pelo nome (um "Trabalho" semanal + um "Trabalho" único
 * contam juntos). Um grupo entra se qualquer compromisso dele estiver marcado. Ordem fixa: pelo mais
 * antigo cadastrado — assim a cor de cada um não muda quando outro entra ou sai.
 */
export function summaryGroups(state) {
  const groups = new Map();
  for (const c of state.commitments) {
    const k = nameKey(c.name);
    if (!k) continue;
    if (!groups.has(k)) groups.set(k, { key: k, members: [], included: false, first: Infinity, label: '' });
    const g = groups.get(k);
    g.members.push(c);
    if (c.resumo) g.included = true;
    if ((c.createdAt || 0) < g.first) g.first = c.createdAt || 0;
  }
  for (const g of groups.values()) { // o nome como está escrito no compromisso ativo mais antigo
    const byAge = [...g.members].sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    g.label = ((byAge.find((c) => !c.ended) || byAge[0]).name || '').trim();
  }
  return [...groups.values()].filter((g) => g.included).sort((a, b) => a.first - b.first || a.key.localeCompare(b.key));
}

/** quebra [s, e) por dia: [[dateKey, ms], ...] (itens que atravessam a meia-noite contam em cada dia) */
export function splitByDay(s, e) {
  const out = [];
  for (let d = startOfDay(s); d < e; d = addDays(d, 1)) {
    const a = Math.max(s, d);
    const b = Math.min(e, addDays(d, 1));
    if (b > a) out.push([dateKey(d), b - a]);
  }
  return out;
}

/**
 * Horas feitas em [from, to): por entidade -> { ms, bizMs, count, byDay: Map, items: [{ occ, start, end, ms }] }.
 * Conta o que aconteceu: feito (ou em andamento, até agora). Fica de fora: "não aconteceu", o futuro,
 * Plano B ainda sem escolha e horários avulsos.
 * Entidades: 'cat:aventura' | 'cat:cultura' | 'cat:bares' | 'cat:outros' | 'cat:none' | 'grp:<nome>'
 */
export function summarize(state, from, to, now = Date.now()) {
  const end = Math.min(to, now);
  const out = new Map();
  if (end <= from) return out;
  const groupOf = new Map(); // id do compromisso -> chave do grupo incluído
  for (const g of summaryGroups(state)) for (const c of g.members) groupOf.set(c.id, g.key);
  for (const o of expand(state, from, end, now)) {
    if (o.status === 'missed' || o.status === 'choose' || o.status === 'planned') continue;
    let id = null;
    if (o.kind === 'visit' || o.kind === 'event') id = `cat:${CAT_IDS.includes(o.category) ? o.category : 'none'}`;
    else if (o.kind === 'commitment' && groupOf.has(o.refId)) id = `grp:${groupOf.get(o.refId)}`;
    if (!id) continue;
    const s = Math.max(o.start, from);
    const e = Math.min(o.end, end);
    if (e <= s) continue;
    if (!out.has(id)) out.set(id, { ms: 0, bizMs: 0, count: 0, byDay: new Map(), items: [] });
    const acc = out.get(id);
    acc.count += 1;
    acc.items.push({ occ: o, start: s, end: e, ms: e - s });
    for (const [dk, ms] of splitByDay(s, e)) {
      acc.ms += ms;
      if (isBusinessDay(dk)) acc.bizMs += ms;
      acc.byDay.set(dk, (acc.byDay.get(dk) || 0) + ms);
    }
  }
  return out;
}

/** valor mostrado conforme o modo: 'total' | 'day' (por dia corrido) | 'biz' (por dia útil: horas dos dias úteis ÷ dias úteis) */
export function measure(acc, period, mode) {
  const ms = acc?.ms || 0;
  if (mode === 'day') return period.days ? ms / period.days : null;
  if (mode === 'biz') return period.bizDays ? (acc?.bizMs || 0) / period.bizDays : null;
  return ms;
}

/** soma de várias entidades (ex.: todos os programas) */
export function mergeAcc(list) {
  const m = { ms: 0, bizMs: 0, count: 0, byDay: new Map(), items: [] };
  for (const a of list) {
    if (!a) continue;
    m.ms += a.ms; m.bizMs += a.bizMs; m.count += a.count; m.items.push(...a.items);
    for (const [k, v] of a.byDay) m.byDay.set(k, (m.byDay.get(k) || 0) + v);
  }
  return m;
}

/** horas por "balde" para os mini-gráficos: por dia até 31 dias, por semana até ~6 meses, senão por mês */
export function buckets(period, byDay) {
  const keys = period.dayKeys;
  if (keys.length <= 31) return keys.map((k) => ({ key: k, from: k, to: k, ms: byDay?.get(k) || 0 }));
  const out = [];
  const weekly = keys.length <= 186;
  for (const k of keys) {
    const d = parseDateKey(k);
    const id = weekly ? dateKey(addDays(startOfDay(d.getTime()), -((d.getDay() + 6) % 7))) : `${d.getFullYear()}-${d.getMonth()}`;
    let b = out[out.length - 1];
    if (!b || b.key !== id) { b = { key: id, from: k, to: k, ms: 0 }; out.push(b); }
    b.to = k;
    b.ms += byDay?.get(k) || 0;
  }
  return out;
}

/** "12h30", "45 min", "152h" (com minutos só abaixo de 100h) */
export function fmtHours(ms) {
  if (ms == null) return '—';
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const r = min % 60;
  if (h >= 100 || !r) return `${h}h`;
  return `${h}h${String(r).padStart(2, '0')}`;
}

export { HOUR, DAY };
