// Aba "Resumo": quantas horas foram para cada tipo de programa e para os compromissos marcados com
// "Incluir no resumo", nos últimos 7 dias, 30 dias ou num período escolhido — total, por dia ou por dia útil.
// Tocar num número abre o que foi contado (como no Histórico, com horário).
import { state } from '../store.js';
import { html, ic, setHTML, openSheet, esc } from '../ui.js';
import { placeThumb } from '../widgets.js';
import { openOccurrenceSheet } from '../sheets.js';
import { FREQ_LABEL } from '../schedule.js';
import {
  periodRange, summarize, summaryGroups, measure, mergeAcc, buckets, fmtHours, daysIn, isBusinessDay, holidaysOf,
  CAT_IDS, CAT_NAMES,
} from '../summary.js';
import { DAY, HOUR, dateKey, parseDateKey, startOfDay, addDays, fmtRange, dayLabel, fmtDateShort, MONTHS_SHORT, WD_CAP, pad } from '../time.js';

// Cores dos gráficos (modo escuro, superfície #1c1c1e), validadas com o verificador de paletas
// (faixa de luminosidade, croma, separação para daltonismo e contraste):
// - barra "Seu tempo", nesta ordem fixa: Programas (magenta) → até 3 compromissos (azul, laranja, violeta)
//   → demais compromissos (cinza) → sem registro (cinza escuro). Qualquer prefixo dessa ordem passa.
// - categorias (só em gráficos de uma série, nunca lado a lado): verde, amarelo, vermelho, água.
const PROG = '#e24d8b';
const GRP = ['#338ced', '#e76624', '#9887ef'];
const GRAY = '#8e8e93';
const TRACK = '#3a3a3c';
const CAT_COLOR = { aventura: '#0aac23', cultura: '#d28e05', bares: '#eb6263', outros: '#00a888', none: GRAY };

const PERIODS = [['7d', '7 dias'], ['30d', '30 dias'], ['custom', 'Período']];
const MODES = [['total', 'Total'], ['day', 'Por dia'], ['biz', 'Por dia útil']];

const unit = (mode) => (mode === 'day' ? '/dia' : mode === 'biz' ? '/dia útil' : '');
const shortDate = (k) => { const d = parseDateKey(k); return `${d.getDate()}/${pad(d.getMonth() + 1)}`; };
const rangeText = (p) => {
  if (!p.days) return 'nada no período';
  const a = new Date(p.from);
  const b = new Date(p.to - 1);
  const same = a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear();
  return same ? `${a.getDate()} – ${b.getDate()} ${MONTHS_SHORT[b.getMonth()]}` : `${a.getDate()} ${MONTHS_SHORT[a.getMonth()]} – ${b.getDate()} ${MONTHS_SHORT[b.getMonth()]}`;
};
const periodName = (p) => (p.kind === '7d' ? 'últimos 7 dias' : p.kind === '30d' ? 'últimos 30 dias' : rangeText(p));

/** as entidades do painel, com cor fixa (a cor segue o item, não a posição) */
function entities(cur) {
  const groups = summaryGroups(state).map((g, i) => ({
    id: `grp:${g.key}`, label: g.label, color: GRP[i] || GRAY, kind: 'grp', members: g.members,
  }));
  const cats = CAT_IDS.map((c) => ({ id: `cat:${c}`, label: CAT_NAMES[c], color: CAT_COLOR[c], kind: 'cat' }));
  if (cur.has('cat:none')) cats.push({ id: 'cat:none', label: CAT_NAMES.none, color: CAT_COLOR.none, kind: 'cat' });
  return { groups, cats };
}

/** mini-gráfico de barras de um cartão: cinza, com o último dia (hoje) na cor de destaque */
function sparkline(p, acc) {
  const bs = buckets(p, acc?.byDay);
  if (!bs.length) return '';
  const W = 100; const Hh = 26; const n = bs.length;
  const slot = W / n; const bw = Math.max(1, Math.min(slot * 0.62, 7));
  const max = Math.max(...bs.map((b) => b.ms), 1);
  const bars = bs.map((b, i) => {
    if (!b.ms) return '';
    const h = Math.max(1.5, (b.ms / max) * (Hh - 2));
    const x = i * slot + (slot - bw) / 2;
    const last = i === n - 1;
    return html`<rect x="${x.toFixed(2)}" y="${(Hh - h).toFixed(2)}" width="${bw.toFixed(2)}" height="${h.toFixed(2)}" rx="${Math.min(1.5, bw / 2)}" class="${last ? 'sp-now' : 'sp'}"/>`;
  });
  return html`<svg class="spark" viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" aria-hidden="true"><line x1="0" y1="${Hh - 0.5}" x2="${W}" y2="${Hh - 0.5}" class="sp-base"/>${bars}</svg>`;
}

/** "▲ 2h vs 7 dias antes" (cor neutra: mais horas não é bom nem ruim por si) */
function deltaText(curV, prevV, p, mode) {
  if (curV == null || prevV == null) return '';
  if (!curV && !prevV) return '';
  const d = curV - prevV;
  const span = `${p.days} ${p.days === 1 ? 'dia' : 'dias'} antes`;
  if (Math.abs(d) < 60_000) return `= igual aos ${span}`;
  return `${d > 0 ? '▲' : '▼'} ${fmtHours(Math.abs(d))}${unit(mode)} vs ${span}`;
}

function tile(e, acc, prevAcc, p, prevP, mode, sub) {
  const v = measure(acc, p, mode);
  const pv = measure(prevAcc, prevP, mode);
  const delta = deltaText(v, pv, p, mode);
  return html`<button type="button" class="kpi" data-kpi="${e.id}" aria-label="${e.label}: ${fmtHours(v)}${unit(mode)}, ${sub}">
    <div class="kpi-h"><span class="sw" style="background:${e.color}"></span><span class="kpi-l">${e.label}</span></div>
    <div class="kpi-v">${fmtHours(v)}<small>${unit(mode)}</small></div>
    <div class="kpi-s">${sub}</div>
    ${delta ? html`<div class="kpi-d">${delta}</div>` : ''}
    ${sparkline(p, acc)}
  </button>`;
}

const progSub = (acc) => {
  const n = acc?.count || 0;
  if (!n) return 'nenhum programa';
  const v = acc.items.filter((x) => x.occ.kind === 'visit').length;
  const ev = n - v;
  return `${n} ${n === 1 ? 'programa' : 'programas'}${v && ev ? ` · ${v} ${v === 1 ? 'local' : 'locais'}, ${ev} ${ev === 1 ? 'evento' : 'eventos'}` : ''}`;
};
const timesSub = (acc) => { const n = acc?.count || 0; return n ? `${n} ${n === 1 ? 'vez' : 'vezes'}` : 'nenhuma vez'; };

/** barra "Seu tempo": como as horas do período se dividem (≤ 6 partes, ordem e cores fixas) */
function timeBar(p, cur, ents, mode) {
  const total = Math.max(0, p.to - p.from);
  if (!total) return '';
  const parts = [];
  const prog = mergeAcc(ents.cats.map((c) => cur.get(c.id)));
  parts.push({ id: 'programas', label: 'Programas (locais e eventos)', color: PROG, acc: prog });
  ents.groups.slice(0, 3).forEach((g) => parts.push({ id: g.id, label: g.label, color: g.color, acc: cur.get(g.id) }));
  const rest = ents.groups.slice(3);
  if (rest.length) parts.push({ id: 'grp-rest', label: 'Outros compromissos', color: GRAY, acc: mergeAcc(rest.map((g) => cur.get(g.id))) });
  const used = parts.reduce((s, x) => s + (x.acc?.ms || 0), 0);
  const whole = Math.max(total, used); // sobreposições não passam de 100%
  parts.push({ id: 'none', label: 'Sem registro', color: TRACK, acc: { ms: Math.max(0, total - used), bizMs: 0, count: 0, byDay: new Map(), items: [] }, track: true });
  const barW = Math.min(window.innerWidth || 390, 480) - 60;
  const segs = parts.filter((x) => (x.acc?.ms || 0) > 0);
  const share = (x) => (x.acc?.ms || 0) / whole;
  const pct = (x) => `${Math.round(share(x) * 100)}%`;
  const valueOf = (x) => (mode === 'total' ? x.acc?.ms || 0 : (x.acc?.ms || 0) / Math.max(p.days, 1));
  return html`<div class="card tbar-card">
    <div class="card-h"><b>Seu tempo</b><span>${mode === 'total' ? `${fmtHours(total)} no período` : '24h por dia, em média'}</span></div>
    <div class="tbar" role="img" aria-label="${segs.map((x) => `${x.label} ${pct(x)}`).join(', ')}">${segs.map((x) => {
      const w = share(x) * 100;
      const fits = (w / 100) * barW >= 38;
      return html`<button type="button" class="tseg ${x.track ? 'track' : ''}" data-seg="${x.id}" style="flex:${w.toFixed(3)} 1 0;background:${x.color}" aria-label="${x.label}: ${fmtHours(valueOf(x))}${mode === 'total' ? '' : '/dia'} (${pct(x)})">${fits ? pct(x) : ''}</button>`;
    })}</div>
    <div class="tbar-tip" data-ref="tip" hidden></div>
    <div class="legend">${parts.map((x) => html`<div class="lg-row" data-lg="${x.id}"><span class="sw sq" style="background:${x.color}"></span><span class="lg-l">${x.label}</span><span class="lg-v">${fmtHours(valueOf(x))}${mode === 'total' ? '' : '/dia'}</span><span class="lg-p">${pct(x)}</span></div>`)}</div>
  </div>`;
}

export function createSummaryView() {
  let root;
  let period = '7d';
  let mode = 'total';
  const today = () => startOfDay(Date.now());
  let custom = { from: dateKey(addDays(today(), -13)), to: dateKey(today()) };
  const els = {};
  let last = null; // último cálculo (para os detalhes e o toque nas partes da barra)

  function mount(el) {
    root = el;
    setHTML(root, html`<header class="vh">
        <div class="vh-row"><h1>Resumo</h1><div class="vh-right"><span class="vh-count" data-ref="range"></span></div></div>
        <div class="chips facets" data-ref="periods"></div>
        <div class="sm-custom" data-ref="custom" hidden>
          <label>De <input type="date" name="from"></label><label>até <input type="date" name="to"></label>
        </div>
        <div class="seg sm-mode" data-ref="mode"></div>
        <div class="sm-cap" data-ref="cap"></div>
      </header>
      <div class="sm-body" data-ref="body"></div>`);
    for (const k of ['range', 'periods', 'custom', 'mode', 'cap', 'body']) els[k] = root.querySelector(`[data-ref="${k}"]`);
    root.addEventListener('click', (e) => {
      const pc = e.target.closest('[data-period]');
      if (pc) { period = pc.dataset.period; update(); return; }
      const mc = e.target.closest('[data-mode]');
      if (mc) { mode = mc.dataset.mode; update(); return; }
      const seg = e.target.closest('[data-seg]');
      if (seg) { showTip(seg); return; }
      const k = e.target.closest('[data-kpi]');
      if (k) openDetail(k.dataset.kpi);
    });
    els.custom.addEventListener('change', (e) => {
      if (!e.target.value) return;
      custom = { ...custom, [e.target.name]: e.target.value };
      if (custom.to < custom.from) custom = e.target.name === 'from' ? { ...custom, to: custom.from } : { ...custom, from: custom.to };
      update();
    });
  }

  function showTip(seg) {
    const tip = root.querySelector('[data-ref="tip"]');
    if (!tip) return;
    const bar = seg.closest('.tbar');
    root.querySelectorAll('.tseg.on').forEach((x) => x.classList.remove('on'));
    seg.classList.add('on');
    tip.textContent = seg.getAttribute('aria-label');
    tip.hidden = false;
    void bar;
  }

  function update() {
    if (!root) return;
    const now = Date.now();
    const p = periodRange(period, now, custom);
    const prevKeys = daysIn(p.prevFrom, p.prevTo);
    const prevP = { days: prevKeys.length, bizDays: prevKeys.filter(isBusinessDay).length };
    const cur = summarize(state, p.from, p.to, now);
    const prev = summarize(state, p.prevFrom, p.prevTo, now);
    const ents = entities(cur);
    last = { p, prevP, cur, prev, ents };

    els.range.textContent = rangeText(p);
    setHTML(els.periods, html`${PERIODS.map(([v, l]) => html`<button type="button" class="chip ${v === period ? 'on' : ''}" data-period="${v}" aria-pressed="${v === period ? 'true' : 'false'}">${l}</button>`)}`);
    els.custom.hidden = period !== 'custom';
    if (period === 'custom') { els.custom.querySelector('[name=from]').value = custom.from; els.custom.querySelector('[name=to]').value = custom.to; }
    setHTML(els.mode, html`${MODES.map(([v, l]) => html`<button type="button" class="${v === mode ? 'on' : ''}" data-mode="${v}" aria-pressed="${v === mode ? 'true' : 'false'}">${l}</button>`)}`);
    const holidays = p.dayKeys.filter((k) => { const d = parseDateKey(k).getDay(); return d > 0 && d < 6 && !isBusinessDay(k); });
    els.cap.textContent = mode === 'total' ? `Total de horas feitas no período (${p.days} ${p.days === 1 ? 'dia' : 'dias'}, até agora).`
      : mode === 'day' ? `Média por dia: o total dividido por ${p.days} ${p.days === 1 ? 'dia' : 'dias'}.`
        : `Média por dia útil: só seg a sex, sem feriados — horas desses dias ÷ ${p.bizDays} ${p.bizDays === 1 ? 'dia útil' : 'dias úteis'}${holidays.length ? ` (feriado: ${holidays.map((k) => holidaysOf(parseDateKey(k).getFullYear()).get(k)).join(', ')})` : ''}.`;

    const prog = mergeAcc(ents.cats.map((c) => cur.get(c.id)));
    const progPrev = mergeAcc(ents.cats.map((c) => prev.get(c.id)));
    const pv = measure(prog, p, mode);
    const hd = deltaText(pv, measure(progPrev, prevP, mode), p, mode);
    setHTML(els.body, html`
      <button type="button" class="card sm-hero" data-kpi="programas" aria-label="Programas: ${fmtHours(pv)}${unit(mode)}, ${progSub(prog)}">
        <div class="kpi-h"><span class="sw" style="background:${PROG}"></span><span class="kpi-l">Programas</span><span class="hero-go">${ic('chevR', 'i sm')}</span></div>
        <div class="hero-v">${fmtHours(pv)}<small>${unit(mode)}</small></div>
        <div class="kpi-s">${progSub(prog)}</div>
        ${hd ? html`<div class="kpi-d">${hd}</div>` : ''}
      </button>
      ${timeBar(p, cur, ents, mode)}
      <div class="sec-h"><span>Programas por categoria</span><small>toque para ver</small></div>
      <div class="kpis">${ents.cats.map((e) => tile(e, cur.get(e.id), prev.get(e.id), p, prevP, mode, progSub(cur.get(e.id))))}</div>
      <div class="sec-h"><span>Compromissos no resumo</span></div>
      ${ents.groups.length
        ? html`<div class="kpis">${ents.groups.map((e) => tile(e, cur.get(e.id), prev.get(e.id), p, prevP, mode, timesSub(cur.get(e.id))))}</div>`
        : html`<div class="note sm-empty">Nenhum ainda. No cadastro de um compromisso (ex.: trabalho, dormir), ligue <b>Incluir no resumo</b> para ver as horas dele aqui.</div>`}
      <div class="sm-foot">Conta o que aconteceu na agenda: visitas, eventos e compromissos feitos (ou em andamento, até agora). “Não aconteceu”, o que ainda vai acontecer, Plano B sem escolha e horários avulsos ficam de fora. Compromissos com o mesmo nome contam juntos.</div>`);
  }

  /** detalhes de um número: gráfico por dia + a lista do que foi contado (como o Histórico, com horário) */
  function openDetail(id) {
    if (!last) return;
    const { p, cur, ents } = last;
    let label; let color; let acc;
    if (id === 'programas') { label = 'Programas'; color = PROG; acc = mergeAcc(ents.cats.map((c) => cur.get(c.id))); }
    else {
      const e = [...ents.cats, ...ents.groups].find((x) => x.id === id);
      if (!e) return;
      label = e.label; color = e.color === GRAY && id.startsWith('cat:') ? GRAY : e.color; acc = cur.get(id);
    }
    acc = acc || { ms: 0, bizMs: 0, count: 0, byDay: new Map(), items: [] };
    const perDay = measure(acc, p, 'day');
    const perBiz = measure(acc, p, 'biz');
    const items = [...acc.items].sort((a, b) => b.start - a.start);
    const byDay = new Map();
    for (const it of items) { const k = dateKey(it.start); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(it); }
    const now = Date.now();
    const ctl = openSheet({
      title: `${label} · ${periodName(p)}`,
      left: 'Fechar',
      className: 'sm-detail',
      body: html`<div class="dt-sum">
          <div><b>${fmtHours(acc.ms)}</b><span>total</span></div>
          <div><b>${fmtHours(perDay)}</b><span>por dia</span></div>
          <div><b>${fmtHours(perBiz)}</b><span>por dia útil</span></div>
          <div><b>${acc.count}</b><span>${acc.count === 1 ? 'vez' : 'vezes'}</span></div>
        </div>
        ${columnChart(p, acc, color)}
        <div class="dt-tip" data-ref="dtip" aria-live="polite"></div>
        ${items.length ? [...byDay.entries()].map(([k, its]) => html`<div class="sec-h"><span>${dayLabel(parseDateKey(k).getTime(), now)}</span><small>${fmtHours(its.reduce((s, x) => s + x.ms, 0))}</small></div>
          <div class="group">${its.map((it) => detailRow(it))}</div>`)
          : html`<div class="note center">Nada contado neste período.</div>`}`,
    });
    ctl.body.addEventListener('click', (e) => {
      const col = e.target.closest('[data-col]');
      if (col) {
        ctl.body.querySelectorAll('.col-hit.on').forEach((x) => x.classList.remove('on'));
        col.classList.add('on');
        ctl.body.querySelector('[data-ref="dtip"]').textContent = col.getAttribute('aria-label');
        return;
      }
      const row = e.target.closest('[data-occ]');
      if (row) openOccurrenceSheet(row.dataset.occ);
    });
  }

  return { id: 'summary', mount, update };
}

/** gráfico de colunas de uma série (horas por dia/semana/mês), com eixo de horas e toque para ver o valor */
function columnChart(p, acc, color) {
  const bs = buckets(p, acc.byDay);
  if (!bs.length) return '';
  const W = 340; const Hh = 150; const L = 30; const B = 18; const T = 8;
  const max = Math.max(...bs.map((b) => b.ms), 0);
  const stepH = max <= 2 * HOUR ? 0.5 : max <= 6 * HOUR ? 1 : max <= 12 * HOUR ? 2 : max <= 24 * HOUR ? 4 : max <= 60 * HOUR ? 10 : 20;
  const top = Math.max(stepH, Math.ceil((max / HOUR) / stepH) * stepH);
  const ticks = [];
  for (let v = 0; v <= top + 1e-9; v += stepH) ticks.push(v);
  const plotH = Hh - B - T;
  const y = (h) => T + plotH - (h / top) * plotH;
  const n = bs.length; const slot = (W - L) / n; const bw = Math.min(24, Math.max(2, slot * 0.6));
  const weekly = p.dayKeys.length > 31;
  const lbl = (b) => {
    if (!weekly) { const d = parseDateKey(b.from); return `${WD_CAP[d.getDay()]}, ${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`; }
    return `${shortDate(b.from)} a ${shortDate(b.to)}`;
  };
  const xLabels = new Set([0, n - 1, Math.floor((n - 1) / 2)]);
  return html`<figure class="colchart"><svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Horas por ${weekly ? 'período' : 'dia'}">
    ${ticks.map((v) => html`<line x1="${L}" x2="${W}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="${v === 0 ? 'cc-base' : 'cc-grid'}"/><text x="${L - 6}" y="${(y(v) + 3.5).toFixed(1)}" class="cc-tick" text-anchor="end">${v === 0 ? '0' : `${Number.isInteger(v) ? v : v.toFixed(1).replace('.', ',')}h`}</text>`)}
    ${bs.map((b, i) => {
      const h = (b.ms / HOUR);
      const x = L + i * slot + (slot - bw) / 2;
      const yy = y(h); const hh = Math.max(0, T + plotH - yy);
      const r = Math.min(4, bw / 2, hh);
      // 4px arredondado no topo, reto na base
      const path = hh > 0 ? `M${x.toFixed(2)} ${(T + plotH).toFixed(2)} V${(yy + r).toFixed(2)} Q${x.toFixed(2)} ${yy.toFixed(2)} ${(x + r).toFixed(2)} ${yy.toFixed(2)} H${(x + bw - r).toFixed(2)} Q${(x + bw).toFixed(2)} ${yy.toFixed(2)} ${(x + bw).toFixed(2)} ${(yy + r).toFixed(2)} V${(T + plotH).toFixed(2)} Z` : '';
      return html`${path ? html`<path d="${path}" fill="${color}"/>` : ''}
        <rect class="col-hit" data-col="${i}" x="${(L + i * slot).toFixed(2)}" y="${T}" width="${slot.toFixed(2)}" height="${plotH}" tabindex="0" aria-label="${lbl(b)}: ${fmtHours(b.ms)}"/>
        ${xLabels.has(i) ? html`<text x="${(L + i * slot + slot / 2).toFixed(1)}" y="${Hh - 4}" class="cc-tick" text-anchor="middle">${shortDate(b.from)}</text>` : ''}`;
    })}
  </svg><figcaption>Toque numa coluna para ver o valor.</figcaption></figure>`;
}

function detailRow(it) {
  const o = it.occ;
  const place = o.placeId ? state.places.find((x) => x.id === o.placeId) : null;
  const sub = o.kind === 'visit' ? `Visita${place?.category ? ` · ${CAT_NAMES[place.category] || ''}` : ''}`
    : o.kind === 'event' ? `Evento · ${o.subtitle || place?.name || ''}`
      : `Compromisso ${o.recurring ? (FREQ_LABEL[o.freq] || '').toLowerCase() : 'único'}`;
  const clipped = it.ms < o.end - o.start;
  return html`<button type="button" class="row hrow dt-row" data-occ="${o.key}">
    ${place ? placeThumb(place, 'thumb md') : html`<span class="thumb md ph empty-ph">${ic(o.kind === 'commitment' ? 'repeat' : 'pin', 'i sm')}</span>`}
    <div class="row-main"><div class="row-title">${o.title}</div><div class="row-sub">${sub}</div></div>
    <div class="row-right"><b>${fmtRange(o.start, o.end)}</b><span>${fmtHours(it.ms)}${clipped ? ' no período' : ''}</span></div>
  </button>`;
}

export { DAY, esc };
