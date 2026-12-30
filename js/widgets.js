// Componentes reutilizáveis (cabeçalhos, busca, filtros, campos de formulário).
import { html, ic, raw } from './ui.js';
import { catLabel, hueOf, initials } from './util.js';
import { fmtDur, fmtHM, parseHM, atMinutes, MIN, LEAD_OPTIONS, leadLabel } from './time.js';
import { isL2 } from './layout.js';

export function viewHeader(title, { right = '' } = {}) {
  return html`<div class="vh-row"><h1>${title}</h1><div class="vh-right">${right}</div></div>`;
}

export function searchBar(placeholder) {
  return html`<label class="search">${ic('search', 'i sm')}<input type="search" name="q" placeholder="${placeholder}" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search"><button type="button" class="clear" data-act="clear-q" aria-label="Limpar busca">${ic('xCircle', 'i sm')}</button></label>`;
}

/** options: [[valor, rótulo, contagem?]] */
export function chipBar(options, active) {
  return html`<div class="chips" role="tablist">${options.map(([v, label, n]) => html`<button type="button" class="chip ${v === active ? 'on' : ''}" data-chip="${v}" role="tab">${label}${n != null ? html`<small>${n}</small>` : ''}</button>`)}</div>`;
}

// ---------- filtros múltiplos (uma linha só; dá para ligar vários; tocar de novo tira) ----------
// Os chips vêm em grupos: sections: [{ id, mode: 'any' | 'all', options: [[valor, rótulo, pass(item)]] }]
//  - 'any': vale qualquer um dos ligados do grupo (ex.: Cultura OU Aventura; Visitados OU Não visitados)
//  - 'all': precisa ter todos os ligados do grupo (ex.: ★ Favorito E ♥ Date)
//  - 'mixed': as opções comuns valem "qualquer uma"; as marcadas com { and: true } somam com "E"
//    (ex.: Avaliação — ★ Favorito / 👍 Gostei / 👎 Não gostei = qualquer uma; ♥ Date soma: Gostei + Date = os dois)
// Entre grupos diferentes vale "E" (ex.: Cultura/Aventura E favorito). sel = { [idDoGrupo]: [valores] }

const optPass = (s, v) => s.options.find((o) => o[0] === v)?.[2] || (() => true);
const isAnd = (s, v) => !!s.options.find((o) => o[0] === v)?.[3]?.and;

/** um grupo com estes valores ligados aceita o item? */
function sectionPass(s, vals, it) {
  if (s.mode === 'all') return vals.every((v) => optPass(s, v)(it));
  if (s.mode === 'mixed') {
    const ors = vals.filter((v) => !isAnd(s, v));
    const ands = vals.filter((v) => isAnd(s, v));
    return (!ors.length || ors.some((v) => optPass(s, v)(it))) && ands.every((v) => optPass(s, v)(it));
  }
  return vals.some((v) => optPass(s, v)(it));
}

/** função que diz se um item passa por todos os filtros escolhidos */
export function facetPass(sections, sel) {
  const active = sections.map((s) => [s, sel[s.id] || []]).filter(([, vals]) => vals.length);
  return (it) => active.every(([s, vals]) => sectionPass(s, vals, it));
}

export const facetActive = (sel) => Object.values(sel || {}).some((v) => v && v.length);

/** liga/desliga um filtro (os outros ligados continuam) */
export function toggleFacet(sections, sel, id, v) {
  if (!sections.some((x) => x.id === id)) return sel;
  const cur = sel[id] || [];
  return { ...sel, [id]: cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v] };
}

/** contagens de cada opção de um grupo: quantos sobram se você ligar aquela opção (os outros filtros valem) */
function facetRows(sections, s, sel, items) {
  const others = facetPass(sections.filter((x) => x !== s), sel);
  const vals = sel[s.id] || [];
  if (s.mode === 'mixed') {
    // opção comum: conta junto com as "E" ligadas; opção "E": conta junto com o resto ligado do grupo
    const base = items.filter(others);
    return s.options.map(([v, label, pass]) => {
      const rest = vals.filter((x) => x !== v && (isAnd(s, v) || isAnd(s, x)));
      return { v, label, on: vals.includes(v), n: base.filter((it) => pass(it) && (!rest.length || sectionPass(s, rest, it))).length };
    });
  }
  const own = s.mode === 'all' ? vals : [];
  const base = items.filter((it) => others(it) && own.every((v) => optPass(s, v)(it)));
  return s.options.map(([v, label, pass]) => ({ v, label, on: vals.includes(v), n: base.filter(pass).length }));
}

/**
 * Filtros como menus (v20): uma linha de botões — um por tipo de filtro (Status, Favorito/Date, Categoria,
 * Região, Sub-região…). Tocar abre a lista daquele tipo, onde dá para marcar vários; o botão mostra o que
 * está ligado ("Cultura", ou "Categoria · 2"). Grupo de uma opção só (ex.: ★ Favoritas) liga/desliga direto.
 * Cada grupo pode ter: label (título), hideZero (esconde opções que não teriam nenhum item).
 * open: id do grupo com o menu aberto (ou null).
 * lead (Layout 2): botão que vai no começo da linha quando nenhum filtro está ligado (o "filtro de antes");
 * com algum ligado, nesse lugar fica o "Limpar" de sempre.
 */
export function facetBar(sections, sel, items, open = null, { lead = '' } = {}) {
  const any = facetActive(sel);
  const pills = sections.map((s) => {
    const vals = sel[s.id] || [];
    const on = vals.length > 0;
    const opts = s.options.map((o) => o[0]).join(' ');
    if (s.options.length === 1) {
      const [row] = facetRows(sections, s, sel, items);
      return html`<button type="button" class="fdrop solo ${on ? 'on' : ''}" data-fdrop="${s.id}" data-opts="${opts}" aria-pressed="${on ? 'true' : 'false'}">${row.label}${on ? '' : html`<small>${row.n}</small>`}</button>`;
    }
    const names = vals.map((v) => s.options.find((o) => o[0] === v)?.[1]).filter(Boolean);
    const text = !names.length ? s.label || 'Filtro' : names.length === 1 ? names[0] : `${s.label} · ${names.length}`;
    return html`<button type="button" class="fdrop ${on ? 'on' : ''} ${open === s.id ? 'open' : ''}" data-fdrop="${s.id}" data-opts="${opts}" aria-haspopup="true" aria-expanded="${open === s.id ? 'true' : 'false'}">${text}${ic('chevDown', 'i xs fdrop-chev')}</button>`;
  });
  const menuSec = open ? sections.find((s) => s.id === open && s.options.length > 1) : null;
  return html`<div class="fdrops facets">${any ? html`<button type="button" class="fdrop clear" data-act="clear-facets">${ic('x', 'i xs')} Limpar</button>` : lead}${pills}</div>${menuSec ? facetMenu(menuSec, facetRows(sections, menuSec, sel, items)) : ''}`;
}

/** Layout 2: o "filtro de antes" — redondo e lilás como todo atalho que o app lembra; um toque liga tudo de novo */
export function recallChip(label) {
  return html`<button type="button" class="l2-chip l2-recall" data-act="l2-recall" aria-label="Filtro de antes: ${label}">${ic('clock', 'i xs')}<span>${label}</span></button>`;
}

function facetMenu(s, rows) {
  const anyOn = rows.some((r) => r.on);
  const shown = rows.filter((r) => !(s.hideZero && !r.on && !r.n));
  return html`<div class="fmenu" data-fmenu="${s.id}" role="dialog" aria-label="${s.label || 'Filtro'}">
    <div class="fmenu-h"><b>${s.label || 'Filtro'}</b>${anyOn ? html`<button type="button" class="fmenu-clear" data-fclear="${s.id}">Limpar</button>` : ''}</div>
    <div class="fmenu-hint">${s.hint || (s.mode === 'all' ? 'Marcando mais de um, mostra só o que tem todos.' : 'Dá para marcar mais de um.')}</div>
    <div class="fmenu-list">${shown.map((r) => html`<button type="button" class="fopt ${r.on ? 'on' : ''} ${!r.on && !r.n ? 'zero' : ''}" data-facet="${s.id}" data-chip="${r.v}" role="menuitemcheckbox" aria-checked="${r.on ? 'true' : 'false'}"><span class="fchk">${ic('check', 'i xs')}</span><span class="grow">${r.label}</span><small>${r.n}</small></button>`)}
      ${shown.length ? '' : html`<div class="fmenu-empty">Nada para filtrar aqui.</div>`}</div>
    <button type="button" class="fmenu-done" data-fclose="1">Pronto</button>
  </div>`;
}

/**
 * Trata um toque nos filtros. Devolve { handled, sel, open, changed }:
 *  - botão de um tipo: abre/fecha o menu dele (grupo de uma opção só: liga/desliga direto);
 *  - opção do menu: liga/desliga (o menu continua aberto para marcar outras);
 *  - Limpar (do menu ou da linha), Pronto, ou tocar fora do menu aberto: fecha / limpa.
 */
export function facetTap(target, sections, sel, open) {
  const drop = target.closest('[data-fdrop]');
  if (drop) {
    const s = sections.find((x) => x.id === drop.dataset.fdrop);
    if (s && s.options.length === 1) return { handled: true, sel: toggleFacet(sections, sel, s.id, s.options[0][0]), open: null, changed: true };
    return { handled: true, sel, open: open === drop.dataset.fdrop ? null : drop.dataset.fdrop, changed: false };
  }
  const opt = target.closest('[data-facet][data-chip]');
  if (opt) return { handled: true, sel: toggleFacet(sections, sel, opt.dataset.facet, opt.dataset.chip), open, changed: true };
  const clr = target.closest('[data-fclear]');
  if (clr) return { handled: true, sel: { ...sel, [clr.dataset.fclear]: [] }, open, changed: true };
  if (target.closest('[data-act="clear-facets"]')) return { handled: true, sel: {}, open: null, changed: true };
  if (target.closest('[data-fclose]')) return { handled: true, sel, open: null, changed: false };
  if (target.closest('.fmenu')) return { handled: true, sel, open, changed: false };
  if (open) return { handled: true, sel, open: null, changed: false }; // tocar fora fecha (e não faz mais nada)
  return { handled: false };
}

/** redesenha a linha de filtros sem perder a rolagem (da linha e da lista do menu) e ajusta a altura do menu */
export function setFacetHTML(container, h) {
  const rowX = [...container.querySelectorAll('.chips, .fdrops')].map((c) => c.scrollLeft);
  const listY = container.querySelector('.fmenu-list')?.scrollTop || 0;
  container.innerHTML = String(h);
  container.querySelectorAll('.chips, .fdrops').forEach((c, i) => { if (rowX[i]) c.scrollLeft = rowX[i]; });
  const menu = container.querySelector('.fmenu');
  if (!menu) return;
  const list = menu.querySelector('.fmenu-list');
  list.scrollTop = listY;
  // o menu vai até pouco acima da barra de abas (ou do fim da folha, na escolha de local)
  const sheet = container.closest('.sheet-body');
  const tabbar = document.querySelector('.tabbar');
  const vv = window.visualViewport;
  const bottom = Math.min(
    sheet ? sheet.getBoundingClientRect().bottom : tabbar ? tabbar.getBoundingClientRect().top : window.innerHeight,
    vv ? vv.offsetTop + vv.height : window.innerHeight,
  ) - 12;
  menu.style.maxHeight = `${Math.max(220, bottom - menu.getBoundingClientRect().top)}px`;
  // o botão do menu aberto fica à vista na linha
  const pill = container.querySelector('.fdrop.open');
  pill?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
}

/** redesenha os chips sem o chip tocado "pular" de lugar (o "Limpar" entra/sai no começo da linha) */
export function keepChipPlace(scope, chipEl, rerender) {
  const key = chipEl && `[data-facet="${chipEl.dataset.facet}"][data-chip="${chipEl.dataset.chip}"]`;
  const x0 = chipEl ? chipEl.getBoundingClientRect().left : null;
  rerender();
  if (!key) return;
  const now = scope.querySelector(key);
  const row = now?.closest('.chips');
  if (row) row.scrollLeft += now.getBoundingClientRect().left - x0;
}

/** botão "ordenar" (mostra a ordem atual numa palavra). sorts: [[valor, rótulo, curto]] */
export function sortButton(sorts, current) {
  const cur = sorts.find((x) => x[0] === current) || sorts[0];
  return html`<button type="button" class="sort-btn" data-act="sort" aria-label="Ordenar: ${cur[1]}">${ic('sort', 'i xs')}<span>${cur[2] || cur[1]}</span></button>`;
}

export function setActiveChip(root, v) {
  root.querySelectorAll('[data-chip]').forEach((b) => b.classList.toggle('on', b.dataset.chip === v));
}

export function fab(label) {
  return html`<button type="button" class="fab" data-act="add" aria-label="${label}">${ic('plus', 'i lg')}</button>`;
}

export function emptyState({ icon, title, text, actionLabel }) {
  return html`<div class="empty">
    <div class="empty-ic">${ic(icon, 'i xl')}</div>
    <div class="empty-title">${title}</div>
    ${text ? html`<div class="empty-text">${text}</div>` : ''}
    ${actionLabel ? html`<button type="button" class="btn primary" data-act="add">${ic('plus', 'i sm')} ${actionLabel}</button>` : ''}
  </div>`;
}

export function catBadge(cat) {
  return cat ? html`<span class="badge cat-${cat}">${catLabel(cat)}</span>` : '';
}

export function placeThumb(p, cls = 'thumb') {
  if (p?.thumb) return html`<img class="${cls}" src="${p.thumb}" alt="" loading="lazy" decoding="async">`;
  return html`<div class="${cls} ph" style="--h:${hueOf(p?.name)}">${initials(p?.name)}</div>`;
}

/** botão ♥ "Date" (mesmo jeito simples da estrela) */
export function dateBtn(kind, item) {
  return html`<button type="button" class="tgl heart ${item.isDate ? 'on' : ''}" data-act="date" data-kind="${kind}" data-id="${item.id}" aria-label="${item.isDate ? 'Desmarcar Date' : 'Marcar como Date'}" aria-pressed="${item.isDate ? 'true' : 'false'}">${ic('heart', 'i', item.isDate)}</button>`;
}

/** botão 👍 das listas: toque cicla sem avaliação → 👍 Gostei → 👎 Não gostei → sem avaliação */
export function likeBtn(kind, item) {
  const v = item.disliked ? 'dislike' : item.liked || item.favorite ? 'like' : null;
  const label = v === 'like' ? 'Gostei (tocar: não gostei)' : v === 'dislike' ? 'Não gostei (tocar: tirar avaliação)' : 'Avaliar: gostei';
  return html`<button type="button" class="tgl like ${v ? `on ${v}` : ''}" data-act="opinion" data-kind="${kind}" data-id="${item.id}" aria-label="${label}">${ic(v === 'dislike' ? 'thumbDown' : 'thumbUp', 'i', !!v)}</button>`;
}

export function starBtn(kind, item) {
  return html`<button type="button" class="tgl star ${item.favorite ? 'on' : ''}" data-act="fav" data-kind="${kind}" data-id="${item.id}" aria-label="${item.favorite ? 'Remover dos favoritos' : 'Favoritar'}" aria-pressed="${item.favorite ? 'true' : 'false'}">${ic('star', 'i', item.favorite)}</button>`;
}

// ---------- campos de formulário ----------

export function segHTML(name, options, value, cls = '') {
  return html`<div class="seg ${cls}" data-seg="${name}"><input type="hidden" name="${name}" value="${value ?? ''}">${options.map(([v, label]) => html`<button type="button" data-v="${v}" class="${String(v) === String(value ?? '') ? 'on' : ''}">${label}</button>`)}</div>`;
}

export function switchCell(name, label, checked, iconName) {
  return html`<label class="cell">${iconName ? html`<span class="cell-ic">${ic(iconName, 'i sm')}</span>` : ''}<span class="lbl grow">${label}</span><span class="sw"><input type="checkbox" name="${name}" ${checked ? 'checked' : ''}><i></i></span></label>`;
}

export function textCell(name, label, value, { placeholder = '', required = false, multiline = false } = {}) {
  return multiline
    ? html`<label class="cell top"><span class="lbl">${label}</span><textarea name="${name}" rows="2" placeholder="${placeholder}">${value || ''}</textarea></label>`
    : html`<label class="cell"><span class="lbl">${label}</span><input type="text" name="${name}" value="${value || ''}" placeholder="${placeholder}" ${required ? 'required' : ''} autocomplete="off"></label>`;
}

export function dateTimeCells(prefix, start) {
  const d = new Date(start);
  const pad = (n) => String(n).padStart(2, '0');
  const dv = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return html`<label class="cell"><span class="cell-ic">${ic('calendar', 'i sm')}</span><span class="lbl grow">Data</span><input type="date" name="${prefix}Date" value="${dv}" required></label>
    <label class="cell"><span class="cell-ic">${ic('clock', 'i sm')}</span><span class="lbl grow">Início</span><input type="time" name="${prefix}Time" value="${fmtHM(start)}" step="300" required></label>`;
}

const DUR_CHIPS = [30, 60, 90, 120, 180, 240, 300, 420];

export function durationCell(name, minutes, prefix) {
  return html`<div class="cell dur" data-dur="${name}" data-prefix="${prefix}">
      <span class="cell-ic">${ic('history', 'i sm')}</span><span class="lbl grow">Duração</span>
      <input type="hidden" name="${name}" value="${minutes}">
      <div class="stepper"><button type="button" data-step="-15" aria-label="Menos 15 minutos">−</button><output>${fmtDur(minutes)}</output><button type="button" data-step="15" aria-label="Mais 15 minutos">+</button></div>
    </div>
    <div class="cell chips-cell"><div class="chips inset">${DUR_CHIPS.map((m) => html`<button type="button" class="chip sm ${m === minutes ? 'on' : ''}" data-durset="${name}" data-v="${m}">${fmtDur(m)}</button>`)}</div></div>
    <div class="cell muted-cell" data-durend="${name}"></div>`;
}

/**
 * Campo de notificação: liga/desliga + antecedência (chips).
 * value: null (desligado) ou minutos antes; defaultLead: antecedência ao ligar.
 */
export function remindCells(value, { defaultLead = 60, ready = false, note = '' } = {}) {
  const on = value != null;
  const v = on ? value : defaultLead;
  return html`${switchCell('remindOn', 'Notificar antes', on, 'bell')}
    <div data-show-when="remindOn">
      <input type="hidden" name="remind" value="${v}">
      <div class="cell chips-cell"><div class="chips inset">${LEAD_OPTIONS.map((m) => html`<button type="button" class="chip sm ${m === v ? 'on' : ''}" data-remset="${m}">${leadLabel(m)}</button>`)}</div></div>
      ${note ? html`<div class="cell muted-cell">${note}</div>` : ''}
      ${ready ? '' : html`<div class="cell muted-cell warnish">Para o aviso chegar, ative as notificações em Ajustes ${isL2() ? '(⚙, no alto de qualquer tela)' : '(Agenda → botão de ajustes)'}.</div>`}
    </div>`;
}

export const readRemind = (form) => (form.elements.remindOn?.checked ? Number(form.elements.remind.value) : null);

export function readStart(form, prefix) {
  const ds = form.elements[`${prefix}Date`]?.value;
  const ts = form.elements[`${prefix}Time`]?.value;
  if (!ds || !ts) return null;
  return atMinutes(ds, parseHM(ts));
}

export function placePickerCell(place) {
  return html`<button type="button" class="cell picker" data-act="pick-place">
      <input type="hidden" name="placeId" value="${place?.id || ''}">
      ${place ? placeThumb(place, 'thumb sm') : html`<span class="thumb sm ph empty-ph">${ic('pin', 'i sm')}</span>`}
      <span class="grow picker-label ${place ? '' : 'placeholder'}">${place ? place.name : 'Escolher local cadastrado'}</span>
      ${ic('chevR', 'i sm muted')}
    </button>`;
}

/** liga os comportamentos dos campos (segmented, duração, seções condicionais) */
export function bindFormWidgets(root) {
  const form = root.querySelector('form') || root;
  const updateDurEnd = () => {
    root.querySelectorAll('[data-durend]').forEach((el) => {
      const name = el.dataset.durend;
      const dur = Number(form.elements[name]?.value || 0);
      const prefix = root.querySelector(`[data-dur="${name}"]`)?.dataset.prefix;
      const start = prefix ? readStart(form, prefix) : null;
      if (start == null) { el.textContent = ''; return; }
      const end = start + dur * MIN;
      const nextDay = new Date(end - 1).getDate() !== new Date(start).getDate();
      el.innerHTML = String(html`Termina às <b>${fmtHM(end)}</b>${nextDay ? ' (dia seguinte)' : ''}`);
    });
  };
  const setDur = (name, v) => {
    const input = form.elements[name];
    const val = Math.min(24 * 60, Math.max(15, v));
    input.value = val;
    const box = root.querySelector(`[data-dur="${name}"]`);
    box.querySelector('output').textContent = fmtDur(val);
    root.querySelectorAll(`[data-durset="${name}"]`).forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === val));
    updateDurEnd();
  };
  const syncShow = () => {
    root.querySelectorAll('[data-show-when]').forEach((el) => {
      const [name, val] = el.dataset.showWhen.split('=');
      const input = form.elements[name];
      let on;
      if (!input) on = false;
      else if (input.type === 'checkbox') on = input.checked;
      else on = String(val).split('|').includes(String(input.value));
      el.hidden = !on;
    });
  };
  root.addEventListener('click', (e) => {
    const segBtn = e.target.closest('.seg[data-seg] button');
    if (segBtn) {
      const seg = segBtn.closest('.seg');
      seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === segBtn));
      seg.querySelector('input').value = segBtn.dataset.v;
      syncShow();
      seg.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    const step = e.target.closest('[data-step]');
    if (step) {
      const box = step.closest('[data-dur]');
      const name = box.dataset.dur;
      setDur(name, Number(form.elements[name].value) + Number(step.dataset.step));
      return;
    }
    const ds = e.target.closest('[data-durset]');
    if (ds) setDur(ds.dataset.durset, Number(ds.dataset.v));
    const rs = e.target.closest('[data-remset]');
    if (rs) {
      form.elements.remind.value = rs.dataset.remset;
      root.querySelectorAll('[data-remset]').forEach((b) => b.classList.toggle('on', b === rs));
    }
  });
  root.addEventListener('change', () => { syncShow(); updateDurEnd(); });
  root.addEventListener('input', updateDurEnd);
  // rola o campo focado para a área visível quando o teclado do iPhone abre
  root.addEventListener('focusin', (e) => {
    if (e.target.matches('input,textarea')) setTimeout(() => e.target.scrollIntoView({ block: 'center', behavior: 'smooth' }), 320);
  });
  syncShow();
  updateDurEnd();
  return { syncShow, updateDurEnd };
}

export { raw };
