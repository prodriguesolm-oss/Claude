// Aba "Resumo": quantas horas foram para cada tipo de programa e para os compromissos marcados com
// "Incluir no resumo", nos últimos 7 dias, 30 dias ou num período escolhido — total, por dia ou por dia útil.
// Tela principal enxuta (uma barra "Seu tempo" e duas listas com uma barra por item); comparação com o
// período anterior, contagens, gráfico por dia e a lista do que foi contado ficam nos detalhes (tocar na linha).
import { state } from '../store.js';
import { html, ic, setHTML, openSheet } from '../ui.js';
import { placeThumb } from '../widgets.js';
import { openOccurrenceSheet } from '../sheets.js';
import { FREQ_LABEL } from '../schedule.js';
import {
  periodRange, summarize, summaryGroups, measure, mergeAcc, buckets, fmtHours, daysIn, isBusinessDay, holidaysOf,
  CAT_IDS, CAT_NAMES,
} from '../summary.js';
import { HOUR, dateKey, parseDateKey, startOfDay, addDays, fmtRange, dayLabel, MONTHS_SHORT, WD_CAP, pad } from '../time.js';
import { isL2 } from '../layout.js';

// Cores dos gráficos (modo escuro, superfície #1c1c1e), validadas com o verificador de paletas
// (faixa de luminosidade, croma, separação para daltonismo e contraste):
// - barra "Seu tempo", nesta ordem fixa: Programas (magenta) → até 3 compromissos (azul, laranja, violeta)
//   → demais compromissos (cinza) → sem registro (cinza escuro). Qualquer prefixo dessa ordem passa.
// - categorias: verde, amarelo, vermelho, água — sempre com o nome ao lado (nunca só pela cor).
const PROG = '#e24d8b';
const GRP = ['#338ced', '#e76624', '#9887ef'];
const GRAY = '#8e8e93';
const TRACK = '#3a3a3c';
const CAT_COLOR = { aventura: '#0aac23', cultura: '#d28e05', bares: '#eb6263', outros: '#00a888', none: GRAY };

const PERIODS = [['7d', '7 dias'], ['30d', '30 dias'], ['custom', 'Período']];
const MODES = [['total', 'Total'], ['day', 'Por dia'], ['biz', 'Por dia útil']];
const EMPTY = () => ({ ms: 0, bizMs: 0, count: 0, byDay: new Map(), items: [] });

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
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** as entidades do painel, com cor fixa (a cor segue o item, não a posição).
 *  prev (só no Layout 2, que compara na própria linha): "Sem classificação" aparece também se só o período anterior teve */
function entities(cur, prev = null) {
  const groups = summaryGroups(state).map((g, i) => ({ id: `grp:${g.key}`, label: g.label, color: GRP[i] || GRAY }));
  const cats = CAT_IDS.map((c) => ({ id: `cat:${c}`, label: CAT_NAMES[c], color: CAT_COLOR[c] }));
  if (cur.has('cat:none') || prev?.has('cat:none')) cats.push({ id: 'cat:none', label: CAT_NAMES.none, color: CAT_COLOR.none });
  return { groups, cats };
}

/** "▲ 2h vs 7 dias antes" (cor neutra: mais horas não é bom nem ruim por si) */
function deltaText(curV, prevV, p, mode) {
  if (curV == null || prevV == null || (!curV && !prevV)) return '';
  const d = curV - prevV;
  const span = `${p.days} ${p.days === 1 ? 'dia' : 'dias'} antes`;
  if (Math.abs(d) < 60_000) return `= igual aos ${span}`;
  return `${d > 0 ? '▲' : '▼'} ${fmtHours(Math.abs(d))}${unit(mode)} vs ${span}`;
}

/** lista com uma barra por item (o maior da lista ocupa a largura toda) */
function meterList(rows, mode) {
  const max = Math.max(...rows.map((r) => r.v || 0), 0);
  return html`<div class="group mlist">${rows.map((r) => {
    const w = max > 0 ? Math.max((r.v || 0) / max, r.v ? 0.015 : 0) * 100 : 0;
    return html`<button type="button" class="mrow" data-kpi="${r.id}" aria-label="${r.label}: ${fmtHours(r.v)}${unit(mode)}">
      <span class="mrow-top"><span class="swatch" style="background:${r.color}"></span><span class="mrow-l">${r.label}</span><b class="mrow-v">${fmtHours(r.v)}<small>${unit(mode)}</small></b>${ic('chevR', 'i sm mrow-go')}</span>
      <span class="mbar"><i style="width:${w.toFixed(2)}%;background:${r.color}"></i></span>
    </button>`;
  })}</div>`;
}

// ---------- Layout 2 — Prático: comparação na própria linha ----------
const MODE_SHORT = { biz: 'Dia útil' }; // rótulo curto do botão "Total ⇅" em telas estreitas

/**
 * Diferença curta para o período anterior do mesmo tamanho: { t: '▲ 7h' | '▼ 30 min' | '= igual', say }.
 * null quando os dois períodos são zero ou não dá para comparar (ex.: por dia útil sem dia útil).
 * Mesma conta do "▲ 2h vs 7 dias antes" dos detalhes, para a linha e os detalhes nunca discordarem.
 */
function deltaShort(curV, prevV) {
  if (curV == null || prevV == null || (!curV && !prevV)) return null;
  const d = curV - prevV;
  if (Math.abs(d) < 60_000) return { t: '= igual', say: 'igual ao período anterior' };
  const v = fmtHours(Math.abs(d));
  return d > 0 ? { t: `▲ ${v}`, say: `${v} a mais que no período anterior` } : { t: `▼ ${v}`, say: `${v} a menos que no período anterior` };
}

/** a lista com uma barra por item, com a diferença em cinza logo abaixo do valor (no fim da linha da barra).
 *  A diferença tem um espaço fixo no fim de toda barra, então as barras continuam comparáveis entre si. */
function meterListL2(rows, mode) {
  const max = Math.max(...rows.map((r) => r.v || 0), 0);
  return html`<div class="group mlist l2s-list ${mode === 'total' ? '' : 'per'}">${rows.map((r) => {
    const w = max > 0 ? Math.max((r.v || 0) / max, r.v ? 0.015 : 0) * 100 : 0;
    return html`<button type="button" class="mrow" data-kpi="${r.id}" aria-label="${r.label}: ${fmtHours(r.v)}${unit(mode)}${r.d ? `, ${r.d.say}` : ''}">
      <span class="mrow-top"><span class="swatch" style="background:${r.color}"></span><span class="mrow-l">${r.label}</span><b class="mrow-v">${fmtHours(r.v)}<small>${unit(mode)}</small></b>${ic('chevR', 'i sm mrow-go')}</span>
      <span class="l2s-barline"><span class="mbar"><i style="width:${w.toFixed(2)}%;background:${r.color}"></i></span><span class="l2s-dl" aria-hidden="true">${r.d ? r.d.t : ''}</span></span>
    </button>`;
  })}</div>`;
}

/** "23 – 29 dez · 4 dias úteis · vs 16 – 22 dez" (o "vs" diz com o que o ▲ ▼ de cada linha compara).
 *  Cada pedaço fica inteiro: numa tela estreita a quebra de linha cai entre eles, nunca no meio de uma data. */
function capTextL2(p, prevP) {
  if (!p.days) return rangeText(p);
  // um dia só: "27 dez" (no lugar de "27 – 27 dez")
  const range = (x) => (x.days === 1 ? fmtDayShort(x.from) : rangeText(x));
  const parts = [range(p)];
  if (p.kind === 'custom') parts.push(plural(p.days, 'dia', 'dias'));
  parts.push(plural(p.bizDays, 'dia útil', 'dias úteis'));
  parts.push(`vs ${range({ days: prevP.days, from: p.prevFrom, to: p.prevTo })}`);
  return parts.map((x, i) => html`${i ? '\u00a0· ' : ''}<span>${x}</span>`);
}
const fmtDayShort = (t) => { const d = new Date(t); return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`; };

/** barra "Seu tempo": como as horas do período se dividem (≤ 6 partes, ordem e cores fixas) */
function timeBar(p, cur, ents, mode) {
  const total = Math.max(0, p.to - p.from);
  if (!total) return '';
  const parts = [];
  parts.push({ id: 'programas', label: 'Programas', color: PROG, acc: mergeAcc(ents.cats.map((c) => cur.get(c.id))) });
  ents.groups.slice(0, 3).forEach((g) => parts.push({ id: g.id, label: g.label, color: g.color, acc: cur.get(g.id) }));
  const rest = ents.groups.slice(3);
  if (rest.length) parts.push({ id: 'grp-rest', label: 'Outros compromissos', color: GRAY, acc: mergeAcc(rest.map((g) => cur.get(g.id))) });
  const used = parts.reduce((s, x) => s + (x.acc?.ms || 0), 0);
  const whole = Math.max(total, used); // sobreposições não passam de 100%
  parts.push({ id: 'none', label: 'Sem registro', color: TRACK, acc: { ...EMPTY(), ms: Math.max(0, total - used) }, track: true });
  const barW = Math.min(window.innerWidth || 390, 480) - 60;
  const segs = parts.filter((x) => (x.acc?.ms || 0) > 0);
  const share = (x) => (x.acc?.ms || 0) / whole;
  const pct = (x) => `${Math.round(share(x) * 100)}%`;
  const per = mode === 'total' ? '' : '/dia';
  const valueOf = (x) => (mode === 'total' ? x.acc?.ms || 0 : (x.acc?.ms || 0) / Math.max(p.days, 1));
  return html`<div class="card tbar-card">
    <div class="card-h"><b>Seu tempo</b><span>${mode === 'total' ? `${fmtHours(total)} no período` : '24h por dia'}</span></div>
    <div class="tbar" role="img" aria-label="${segs.map((x) => `${x.label} ${pct(x)}`).join(', ')}">${segs.map((x) => {
      const w = share(x) * 100;
      const fits = (w / 100) * barW >= 38;
      return html`<button type="button" class="tseg ${x.track ? 'track' : ''}" data-seg="${x.id}" style="flex:${w.toFixed(3)} 1 0;background:${x.color}" aria-label="${x.label}: ${fmtHours(valueOf(x))}${per} (${pct(x)})">${fits ? pct(x) : ''}</button>`;
    })}</div>
    <div class="legend">${parts.map((x) => html`<span class="lg-i"><span class="swatch sq" style="background:${x.color}"></span>${x.label} <b>${pct(x)}</b></span>`)}</div>
    <div class="tbar-tip" data-ref="tip" hidden></div>
  </div>`;
}

export function createSummaryView() {
  let root;
  let period = '7d';
  let mode = 'total';
  const today = () => startOfDay(Date.now());
  let custom = { from: dateKey(addDays(today(), -13)), to: dateKey(today()) };
  const els = {};
  let last = null; // último cálculo (para os detalhes)

  function mount(el) {
    root = el;
    if (isL2()) mountL2();
    else {
      setHTML(root, html`<header class="vh">
        <div class="vh-row"><h1>Resumo</h1><div class="vh-right"><button type="button" class="info-btn sm-info" data-act="info" aria-label="Como o resumo é calculado">${ic('info', 'i')}</button></div></div>
        <div class="chips sm-periods" data-ref="periods"></div>
        <div class="sm-custom" data-ref="custom" hidden>
          <label>De <input type="date" name="from"></label><label>até <input type="date" name="to"></label>
        </div>
        <div class="seg sm-mode" data-ref="mode"></div>
        <div class="sm-cap" data-ref="cap"></div>
      </header>
      <div class="sm-body" data-ref="body"></div>`);
    }
    for (const k of ['periods', 'custom', 'mode', 'cap', 'body']) els[k] = root.querySelector(`[data-ref="${k}"]`);
    root.addEventListener('click', (e) => {
      // Layout 2: "Total ⇅" passa por Total → Por dia → Por dia útil → Total
      if (isL2() && e.target.closest('[data-act="mode-next"]')) {
        const i = MODES.findIndex(([v]) => v === mode);
        mode = MODES[(i + 1) % MODES.length][0];
        update();
        return;
      }
      const pc = e.target.closest('[data-period]');
      if (pc) { period = pc.dataset.period; update(); return; }
      const mc = e.target.closest('[data-mode]');
      if (mc) { mode = mc.dataset.mode; update(); return; }
      const seg = e.target.closest('[data-seg]');
      if (seg) { showTip(seg); return; }
      if (e.target.closest('[data-act="info"]')) { openInfo(); return; }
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

  /** Layout 2: cabeçalho de 2 linhas (~94 px no lugar de ~179). Linha 1: "Resumo" ⓘ … ⚙ (o ⚙ é tratado pelo
   *  js/l2.js). Linha 2: [7 dias] [30 dias] [Período] … "Total ⇅". As datas De/até aparecem abaixo só no "Período";
   *  o intervalo ("23 – 29 dez · 4 dias úteis") desce para o corpo, logo acima de "Seu tempo", e rola junto. */
  function mountL2() {
    setHTML(root, html`<header class="vh l2s-head">
        <div class="l2s-top">
          <h1>Resumo</h1>
          <button type="button" class="info-btn l2s-info" data-act="info" aria-label="Como o resumo é calculado">${ic('info', 'i')}</button>
          <button type="button" class="l2-ic" data-act="l2-settings" aria-label="Ajustes">${ic('gear', 'i')}</button>
        </div>
        <div class="l2s-bar">
          <div class="l2s-periods" data-ref="periods" role="group" aria-label="Período"></div>
          <button type="button" class="l2s-mode" data-act="mode-next" data-ref="mode"></button>
        </div>
        <div class="sm-custom" data-ref="custom" hidden>
          <label>De <input type="date" name="from"></label><label>até <input type="date" name="to"></label>
        </div>
      </header>
      <div class="sm-body" data-ref="body"></div>`);
  }

  /** Layout 2: o mesmo painel, com a diferença para o período anterior em cada linha */
  function renderL2({ p, prevP, cur, prev, ents }) {
    setHTML(els.periods, html`${PERIODS.map(([v, l]) => html`<button type="button" class="chip ${v === period ? 'on' : ''}" data-period="${v}" aria-pressed="${v === period ? 'true' : 'false'}">${l}</button>`)}`);
    els.custom.hidden = period !== 'custom';
    if (period === 'custom') { els.custom.querySelector('[name=from]').value = custom.from; els.custom.querySelector('[name=to]').value = custom.to; }
    const mi = MODES.findIndex(([v]) => v === mode);
    const label = MODES[mi][1];
    const short = MODE_SHORT[mode];
    els.mode.classList.toggle('has-s', !!short);
    els.mode.setAttribute('aria-label', `Valores: ${label}. Toque para mostrar ${MODES[(mi + 1) % MODES.length][1].toLowerCase()}`);
    setHTML(els.mode, html`<span class="l2s-mode-l">${label}</span>${short ? html`<span class="l2s-mode-s">${short}</span>` : ''}${ic('sort', 'i xs')}`);

    const dl = (a, b) => deltaShort(measure(a, p, mode), measure(b, prevP, mode));
    const prog = mergeAcc(ents.cats.map((c) => cur.get(c.id)));
    const progD = dl(prog, mergeAcc(ents.cats.map((c) => prev.get(c.id))));
    const row = (e) => ({ ...e, v: measure(cur.get(e.id), p, mode), d: dl(cur.get(e.id), prev.get(e.id)) });
    setHTML(els.body, html`
      <div class="l2s-cap" data-ref="cap">${capTextL2(p, prevP)}</div>
      ${timeBar(p, cur, ents, mode)}
      <div class="sec-h sm-sec l2s-sec"><span>Programas</span><button type="button" class="sm-total l2s-total" data-kpi="programas" aria-label="Programas: ${fmtHours(measure(prog, p, mode))}${unit(mode)}, ${plural(prog.count, 'programa', 'programas')}${progD ? `, ${progD.say}` : ''}"><span class="l2s-tv l2-num">${fmtHours(measure(prog, p, mode))}${unit(mode)}</span>${mode === 'total' ? html`<span class="l2s-cnt">&nbsp;· ${plural(prog.count, 'programa', 'programas')}</span>` : ''}${ic('chevR', 'i xs')}${progD ? html`<span class="l2s-tdl l2-num">${progD.t}</span>` : ''}</button></div>
      ${meterListL2(ents.cats.map(row), mode)}
      <div class="sec-h sm-sec"><span>Compromissos</span></div>
      ${ents.groups.length ? meterListL2(ents.groups.map(row), mode)
        : html`<div class="note sm-empty">Nenhum ainda. No cadastro de um compromisso (ex.: trabalho, dormir), ligue <b>Incluir no resumo</b>.</div>`}`);
  }

  function showTip(seg) {
    const tip = root.querySelector('[data-ref="tip"]');
    if (!tip) return;
    root.querySelectorAll('.tseg.on').forEach((x) => x.classList.remove('on'));
    seg.classList.add('on');
    tip.textContent = seg.getAttribute('aria-label');
    tip.hidden = false;
  }

  function update() {
    if (!root) return;
    const now = Date.now();
    const p = periodRange(period, now, custom);
    const l2 = isL2();
    // Layout 2 (comparação em toda linha): o período anterior vai até o mesmo dia e hora em que este está agora
    // (ex.: às 10:00 de terça, até as 10:00 da terça anterior) — o dia de hoje, que ainda não acabou, não pesa contra
    const prevTo = l2 ? Math.min(p.prevTo, addDays(p.to, -Math.max(p.days, 1))) : p.prevTo;
    const prevKeys = daysIn(p.prevFrom, prevTo);
    const prevP = { days: prevKeys.length, bizDays: prevKeys.filter(isBusinessDay).length };
    const cur = summarize(state, p.from, p.to, now);
    const prev = summarize(state, p.prevFrom, prevTo, now);
    const ents = entities(cur, l2 ? prev : null);
    last = { p, prevP, cur, prev, ents };
    if (l2) { renderL2(last); return; }

    setHTML(els.periods, html`${PERIODS.map(([v, l]) => html`<button type="button" class="chip ${v === period ? 'on' : ''}" data-period="${v}" aria-pressed="${v === period ? 'true' : 'false'}">${l}</button>`)}`);
    els.custom.hidden = period !== 'custom';
    if (period === 'custom') { els.custom.querySelector('[name=from]').value = custom.from; els.custom.querySelector('[name=to]').value = custom.to; }
    setHTML(els.mode, html`${MODES.map(([v, l]) => html`<button type="button" class="${v === mode ? 'on' : ''}" data-mode="${v}" aria-pressed="${v === mode ? 'true' : 'false'}">${l}</button>`)}`);
    els.cap.textContent = `${rangeText(p)} · ${plural(p.days, 'dia', 'dias')} · ${plural(p.bizDays, 'dia útil', 'dias úteis')}`;

    const prog = mergeAcc(ents.cats.map((c) => cur.get(c.id)));
    const row = (e) => ({ ...e, v: measure(cur.get(e.id), p, mode) });
    setHTML(els.body, html`
      ${timeBar(p, cur, ents, mode)}
      <div class="sec-h sm-sec"><span>Programas</span><button type="button" class="sm-total" data-kpi="programas">${fmtHours(measure(prog, p, mode))}${unit(mode)} · ${plural(prog.count, 'programa', 'programas')} ${ic('chevR', 'i xs')}</button></div>
      ${meterList(ents.cats.map(row), mode)}
      <div class="sec-h sm-sec"><span>Compromissos</span></div>
      ${ents.groups.length ? meterList(ents.groups.map(row), mode)
        : html`<div class="note sm-empty">Nenhum ainda. No cadastro de um compromisso (ex.: trabalho, dormir), ligue <b>Incluir no resumo</b>.</div>`}`);
  }

  function openInfo() {
    const p = last?.p;
    const holidays = p ? p.dayKeys.filter((k) => { const d = parseDateKey(k).getDay(); return d > 0 && d < 6 && !isBusinessDay(k); }) : [];
    openSheet({
      title: isL2() ? 'Como é calculado' : 'Como o resumo é calculado', // no Layout 2, o título cabe inteiro ao lado do "Fechar"
      left: 'Fechar',
      className: 'auto-sheet',
      body: html`<div class="sm-help">
        <p><b>De onde vêm as horas:</b> da agenda. Conta o que aconteceu — visitas, eventos e compromissos feitos (ou em andamento, até agora). Ficam de fora: “não aconteceu”, o que ainda vai acontecer, Plano B sem escolha e horários avulsos. O que passa da meia-noite conta as horas em cada dia.</p>
        <p><b>Total, por dia e por dia útil:</b> por dia = total ÷ dias do período. Por dia útil = horas feitas em dias úteis ÷ número de dias úteis (segunda a sexta, sem feriados nacionais, Carnaval, Sexta-feira Santa e Corpus Christi)${holidays.length ? `. Neste período: ${holidays.map((k) => `${shortDate(k)} (${holidaysOf(parseDateKey(k).getFullYear()).get(k)})`).join(', ')}` : ''}.</p>
        <p><b>Compromissos:</b> entram os que têm “Incluir no resumo” ligado. Os que têm o mesmo nome contam juntos (ex.: um “Trabalho” semanal e um “Trabalho” único).</p>
        <p><b>Seu tempo:</b> como as horas do período se dividiram entre programas, compromissos e o que ficou sem registro.</p>
        ${isL2() ? html`<p><b>Total ⇅:</b> cada toque troca a conta: total, por dia e por dia útil.</p>
        <p><b>▲ ▼ em cada linha:</b> a diferença para o período anterior do mesmo tamanho${p?.days ? ` (${rangeText({ days: p.days, from: p.prevFrom, to: p.prevTo })}${p.to < p.end ? ', até o mesmo dia e hora de agora — assim o dia de hoje, que ainda não acabou, não pesa contra' : ''})` : ''}, na mesma conta (total, por dia ou por dia útil). “=&nbsp;igual” quando não mudou; some quando os dois períodos estão zerados.</p>
        <p><b>Detalhes:</b> toque em uma linha para ver os números, um gráfico por dia e tudo o que foi contado.</p>`
        : html`<p><b>Detalhes:</b> toque em uma linha para ver a comparação com o período anterior, um gráfico por dia e tudo o que foi contado.</p>`}
      </div>`,
    });
  }

  /** detalhes de uma linha: números, comparação, gráfico por dia e a lista do que foi contado */
  function openDetail(id) {
    if (!last) return;
    const { p, prevP, cur, prev, ents } = last;
    let label; let color; let acc; let prevAcc;
    if (id === 'programas') {
      label = 'Programas'; color = PROG;
      acc = mergeAcc(ents.cats.map((c) => cur.get(c.id)));
      prevAcc = mergeAcc(ents.cats.map((c) => prev.get(c.id)));
    } else {
      const e = [...ents.cats, ...ents.groups].find((x) => x.id === id);
      if (!e) return;
      label = e.label; color = e.color; acc = cur.get(id); prevAcc = prev.get(id);
    }
    acc = acc || EMPTY();
    const delta = deltaText(measure(acc, p, mode), measure(prevAcc || EMPTY(), prevP, mode), p, mode);
    // cada item fica no dia em que COMEÇOU (uma noite que começou antes do período não vai para o 1º dia dele)
    const items = [...acc.items].sort((a, b) => b.occ.start - a.occ.start);
    const byDay = new Map();
    for (const it of items) { const k = dateKey(it.occ.start); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(it); }
    const now = Date.now();
    const fromKey = dateKey(p.from);
    const ctl = openSheet({
      title: `${label} · ${periodName(p)}`,
      left: 'Fechar',
      className: 'sm-detail',
      body: html`<div class="dt-sum">
          <div><b>${fmtHours(acc.ms)}</b><span>total</span></div>
          <div><b>${fmtHours(measure(acc, p, 'day'))}</b><span>por dia</span></div>
          <div><b>${fmtHours(measure(acc, p, 'biz'))}</b><span>por dia útil</span></div>
          <div><b>${acc.count}</b><span>${acc.count === 1 ? 'vez' : 'vezes'}</span></div>
        </div>
        ${delta ? html`<div class="dt-delta">${delta}</div>` : ''}
        ${columnChart(p, acc, color)}
        <div class="dt-tip" data-ref="dtip" aria-live="polite"></div>
        ${items.length ? [...byDay.entries()].map(([k, its]) => html`<div class="sec-h"><span>${dayLabel(parseDateKey(k).getTime(), now)}</span><small>${k < fromKey ? 'começou antes do período' : fmtHours(its.reduce((s, x) => s + x.ms, 0))}</small></div>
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
      const r = e.target.closest('[data-occ]');
      if (r) openOccurrenceSheet(r.dataset.occ);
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
  const l2 = isL2();
  return html`<figure class="colchart"><svg viewBox="0 0 ${W} ${Hh}" role="img" aria-label="Horas por ${weekly ? 'semana' : 'dia'}">
    ${ticks.map((v) => html`<line x1="${L}" x2="${W}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="${v === 0 ? 'cc-base' : 'cc-grid'}"/><text x="${L - 6}" y="${(y(v) + 3.5).toFixed(1)}" class="cc-tick" text-anchor="end">${v === 0 ? '0' : `${Number.isInteger(v) ? v : v.toFixed(1).replace('.', ',')}h`}</text>`)}
    ${bs.map((b, i) => {
      // Layout 2: a data da última coluna não sai cortada pela borda (com muitas colunas, ela encosta na direita)
      let lx = L + i * slot + slot / 2;
      let anchor = 'middle';
      if (l2 && i === n - 1 && lx + 13 > W) { lx = W; anchor = 'end'; }
      const h = b.ms / HOUR;
      const x = L + i * slot + (slot - bw) / 2;
      const yy = y(h); const hh = Math.max(0, T + plotH - yy);
      const r = Math.min(4, bw / 2, hh);
      // 4px arredondado no topo, reto na base
      const path = hh > 0 ? `M${x.toFixed(2)} ${(T + plotH).toFixed(2)} V${(yy + r).toFixed(2)} Q${x.toFixed(2)} ${yy.toFixed(2)} ${(x + r).toFixed(2)} ${yy.toFixed(2)} H${(x + bw - r).toFixed(2)} Q${(x + bw).toFixed(2)} ${yy.toFixed(2)} ${(x + bw).toFixed(2)} ${(yy + r).toFixed(2)} V${(T + plotH).toFixed(2)} Z` : '';
      return html`${path ? html`<path d="${path}" fill="${color}"/>` : ''}
        <rect class="col-hit" data-col="${i}" x="${(L + i * slot).toFixed(2)}" y="${T}" width="${slot.toFixed(2)}" height="${plotH}" tabindex="0" aria-label="${lbl(b)}: ${fmtHours(b.ms)}"/>
        ${xLabels.has(i) ? html`<text x="${lx.toFixed(1)}" y="${Hh - 4}" class="cc-tick" text-anchor="${anchor}">${shortDate(b.from)}</text>` : ''}`;
    })}
  </svg><figcaption>Horas em cada dia (o que passa da meia-noite conta nos dois). Toque numa coluna para ver o valor.</figcaption></figure>`;
}

function detailRow(it) {
  const o = it.occ;
  const place = o.placeId ? state.places.find((x) => x.id === o.placeId) : null;
  const sub = o.kind === 'visit' ? `Visita${place?.category ? ` · ${CAT_NAMES[place.category] || ''}` : ''}`
    : o.kind === 'event' ? `Evento · ${o.subtitle || place?.name || ''}`
      : `Compromisso ${o.recurring ? (FREQ_LABEL[o.freq] || '').toLowerCase() : 'único'}`;
  const clipped = it.ms < o.end - o.start - 30_000;
  return html`<button type="button" class="row hrow dt-row" data-occ="${o.key}">
    ${place ? placeThumb(place, 'thumb md') : html`<span class="thumb md ph empty-ph">${ic(o.kind === 'commitment' ? 'repeat' : 'pin', 'i sm')}</span>`}
    <div class="row-main"><div class="row-title">${o.title}</div><div class="row-sub">${sub}</div></div>
    <div class="row-right"><b>${fmtRange(o.start, o.end)}</b><span>${clipped ? `${fmtHours(it.ms)} no período` : fmtHours(it.ms)}</span></div>
  </button>`;
}
