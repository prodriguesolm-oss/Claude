// Formulários de cadastro/edição: local, evento, visita a local e compromisso.
import {
  state, savePlace, saveEvent, saveVisit, saveCommitment, deleteEvent, deleteVisit, deleteCommitment,
  applyMoves, getPhoto, mainPhotoId, placePhotoIds, deletePlace, placeDependents, saveItem, deleteItem, linkOption,
} from './store.js';
import { openSheet, html, ic, raw, toast, shake, confirmDialog, alertDialog, setHTML } from './ui.js';
import {
  segHTML, switchCell, textCell, dateTimeCells, durationCell, readStart, placePickerCell,
  bindFormWidgets, searchBar, placeThumb, remindCells, readRemind, chipBar, catBadge,
  facetBar, facetPass, facetTap, setFacetHTML, sortButton,
} from './widgets.js';
import { placeFacets, PLACE_SORTS, placeComparator, sortOf, chooseSort } from './facets.js';
import { pushReady } from './push.js';
import { resolveConflicts, confirmSeries } from './conflicts.js';
import { processPhoto } from './photo.js';
import { uid, matchScore, byName } from './util.js';
import { sameNameCommitments } from './summary.js';
import { placeArea, placeSearchFields, regionsOf, subsOf, regionById } from './places.js';
import { comboHTML, bindRegionCombos } from './regions.js';
import {
  MIN, DAY, roundUp, minutesOfDay, fmtMin, parseHM, atMinutes, dateKey, WD_CAP, fmtDayLong, fmtRange, fmtDateShort, fmtHM, dayLabel,
} from './time.js';

// ---------- 👍 Gostei / 👎 Não gostei (locais e eventos) ----------

/** campo "Avaliação": dois botões (tocar de novo na escolhida tira) */
function opinionField(x) {
  const v = x?.disliked ? 'dislike' : x?.liked || x?.favorite ? 'like' : '';
  return html`<div class="cell op-cell"><span class="cell-ic">${ic('thumbUp', 'i sm')}</span><span class="lbl">Avaliação</span>${segHTML('opinion', [['like', '👍 Gostei'], ['dislike', '👎 Não gostei']], v, 'opseg')}</div>`;
}

/**
 * Liga o campo "Avaliação" ao "Favorito": favorito marca 👍; 👎 (ou tirar o 👍) desliga o favorito.
 * Tocar de novo no botão escolhido tira a avaliação.
 */
function bindOpinion(root) {
  const seg = root.querySelector('.opseg');
  const fav = root.querySelector('input[name=favorite]');
  if (!seg) return;
  const input = seg.querySelector('input[type=hidden]');
  const set = (v) => {
    input.value = v;
    seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
  };
  root.addEventListener('click', (e) => {
    const b = e.target.closest('.opseg button');
    if (!b) return;
    e.stopPropagation();
    set(b.classList.contains('on') ? '' : b.dataset.v);
    if (fav && input.value !== 'like' && fav.checked) { fav.checked = false; fav.dispatchEvent(new Event('change', { bubbles: true })); }
  }, true);
  fav?.addEventListener('change', () => { if (fav.checked) set('like'); });
}

/** lê o campo "Avaliação" do formulário */
const readOpinion = (f) => ({ liked: f.elements.opinion?.value === 'like', disliked: f.elements.opinion?.value === 'dislike' });

/** "semanal (seg, qua)", "único (30 nov)" — para avisos sobre compromissos com o mesmo nome */
function describeCommitment(c) {
  if (c.kind === 'once') return `único${c.start ? ` (${fmtDateShort(c.start)})` : ''}`;
  if (c.kind === 'daily') return 'diário';
  if (c.kind === 'monthly') {
    const md = [...new Set((c.slots || []).flatMap((s) => s.monthDays || []))].sort((a, b) => a - b);
    return `mensal${md.length ? ` (dia ${md.join(', ')})` : ''}`;
  }
  const order = [1, 2, 3, 4, 5, 6, 0];
  const days = [...new Set((c.slots || []).flatMap((s) => s.days || []))].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return `semanal${days.length ? ` (${days.map((d) => WD_CAP[d].toLowerCase()).join(', ')})` : ''}`;
}

const CAT_OPTIONS = [['', 'Nenhuma'], ['cultura', 'Cultura'], ['aventura', 'Aventura'], ['bares', 'Bares e restaurantes'], ['outros', 'Outros']];

export const defaultStart = () => roundUp(Date.now() + 15 * MIN, 30);

// prefill.optionOf: criando um Plano B para esta ocorrência (mesmo horário, sem checar conflito; liga como opção)
// prefill.replacing: preenchendo um horário que ficou vazio ("o que você fez?"): sem checar conflito
const freeSlot = (prefill) => !!(prefill.optionOf || prefill.replacing);
const durFrom = (prefill, start, fallback) => (prefill.end && prefill.end > start ? Math.round((prefill.end - start) / MIN) : fallback);
async function afterSave(prefill, key) {
  if (!prefill.optionOf) return false;
  const g = await linkOption(prefill.optionOf, key);
  return !!g;
}

function remindGroup(value, note = '') {
  return html`<div class="group-label">Notificação</div>
    <div class="form-group">${remindCells(value ?? null, { defaultLead: state.settings.defaultRemind ?? 60, ready: pushReady(), note })}</div>`;
}

function deleteButton(label) {
  return html`<div class="form-group"><button type="button" class="cell danger center" data-act="delete">${ic('trash', 'i sm')} ${label}</button></div>`;
}

// ---------- seletores com busca e filtros (mesma facilidade das abas Locais/Eventos) ----------

/**
 * Folha de escolha genérica: busca + chips de filtro + lista + ação "criar novo" no topo.
 * cfg: { title, placeholder, items, filters: [[v, label, pass]], initial, fields(it), sort(a,b), row(it), newLabel, onNew(q) }
 * -> Promise<id escolhido | undefined>
 */
function openFilterPicker(cfg) {
  let q = '';
  let filter = cfg.initial || 'all';
  let sel = {};
  let fopen = null; // menu de filtro aberto
  const ctl = openSheet({
    title: cfg.title,
    className: 'picker-sheet',
    body: html`<div class="sticky-search">${searchBar(cfg.placeholder)}<div class="fwrap" data-ref="chips"></div>${cfg.sorts ? html`<div class="pick-tools" data-ref="ptools"></div>` : ''}</div>
      ${cfg.newLabel ? html`<div class="form-group"><button type="button" class="cell" data-act="new"><span class="cell-ic accent">${ic('plus', 'i sm')}</span><span class="accent grow">${cfg.newLabel}</span></button></div>` : ''}
      <div class="group" data-ref="plist"></div>`,
  });
  const chipsEl = ctl.body.querySelector('[data-ref="chips"]');
  const listEl = ctl.body.querySelector('[data-ref="plist"]');
  const toolsEl = ctl.body.querySelector('[data-ref="ptools"]');
  const passOf = (v) => (cfg.filters.find((f) => f[0] === v) || cfg.filters[0])[2];
  const renderChips = () => {
    setFacetHTML(chipsEl, cfg.facets ? facetBar(cfg.facets, sel, cfg.items, fopen)
      : chipBar(cfg.filters.map(([v, label, pass]) => [v, label, cfg.items.filter(pass).length]), filter));
  };
  const render = () => {
    if (toolsEl) setHTML(toolsEl, sortButton(cfg.sorts, sortOf(cfg.sortKey, cfg.sorts)));
    if (!cfg.items.length) { setHTML(listEl, html`<div class="note">${cfg.emptyText || 'Nada cadastrado ainda.'}</div>`); return; }
    const pass = cfg.facets ? facetPass(cfg.facets, sel) : passOf(filter);
    const sort = cfg.sorts ? cfg.sortBy(sortOf(cfg.sortKey, cfg.sorts)) : cfg.sort;
    const list = cfg.items
      .filter(pass)
      .map((it) => ({ it, sc: matchScore(q, ...cfg.fields(it)) }))
      .filter((x) => x.sc > 0)
      .sort((a, b) => (q ? b.sc - a.sc : 0) || sort(a.it, b.it))
      .map((x) => x.it);
    setHTML(listEl, list.length ? html`${list.map((it) => cfg.row(it))}` : html`<div class="note">Nada encontrado${q ? html` para “${q}”` : ' com este filtro'}.</div>`);
  };
  renderChips();
  render();
  ctl.body.addEventListener('input', (e) => {
    if (e.target.name === 'q') { q = e.target.value; e.target.closest('.search').classList.toggle('has', !!q); render(); }
  });
  ctl.body.addEventListener('click', async (e) => {
    if (cfg.facets) {
      const r = facetTap(e.target, cfg.facets, sel, fopen);
      if (r.handled) { sel = r.sel; fopen = r.open; renderChips(); if (r.changed) render(); return; }
    }
    const chip = e.target.closest('[data-chip]');
    if (chip) { filter = chip.dataset.chip; renderChips(); render(); return; }
    if (e.target.closest('[data-act="sort"]') && cfg.sorts) { if (await chooseSort(cfg.sortKey, cfg.sorts)) render(); return; }
    const pick = e.target.closest('[data-pick]');
    if (pick) { ctl.close(pick.dataset.pick); return; }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'clear-q') { const i = ctl.body.querySelector('input[name=q]'); i.value = ''; q = ''; i.closest('.search').classList.remove('has'); render(); }
    if (act === 'new' && cfg.onNew) {
      const id = await cfg.onNew(q);
      if (id) ctl.close(id);
    }
  });
  return ctl.result;
}

const CAT_FILTERS = [
  ['cultura', 'Cultura', (x) => x.category === 'cultura'],
  ['aventura', 'Aventura', (x) => x.category === 'aventura'],
  ['bares', 'Bares e restaurantes', (x) => x.category === 'bares'],
  ['outros', 'Outros', (x) => x.category === 'outros'],
];

export function openPlacePicker(selectedId, { title = 'Escolher local' } = {}) {
  return openFilterPicker({
    title,
    placeholder: 'Buscar locais',
    items: state.places,
    // mesmos filtros da aba Locais (numa linha, vários ao mesmo tempo)
    get facets() { return placeFacets(); }, // mesmos menus da aba Locais (com região e sub-região)
    sorts: PLACE_SORTS,
    sortKey: 'places',
    sortBy: placeComparator,
    fields: (p) => placeSearchFields(state, p),
    emptyText: 'Nenhum local cadastrado ainda. Cadastre o primeiro acima — ele já fica selecionado.',
    newLabel: 'Cadastrar novo local',
    onNew: async (q) => (await openPlaceForm({ prefill: { name: q } }))?.id,
    row: (p) => html`<button type="button" class="row pick-row" data-pick="${p.id}">${placeThumb(p, 'thumb sm')}
      <div class="row-main"><div class="row-title">${p.name}</div>${placeArea(state, p) ? html`<div class="row-sub">${placeArea(state, p)}</div>` : ''}
        <div class="row-meta">${catBadge(p.category)}${p.visited ? html`<span class="badge ok">${ic('check', 'i xs')} Visitado</span>` : ''}${p.favorite ? html`<span class="badge star-b">${ic('star', 'i xs', true)}</span>` : ''}${!p.favorite && p.liked ? html`<span class="badge like-b">${ic('thumbUp', 'i xs', true)}</span>` : ''}${p.disliked ? html`<span class="badge dislike-b">${ic('thumbDown', 'i xs', true)}</span>` : ''}${p.isDate ? html`<span class="badge heart-b">${ic('heart', 'i xs', true)}</span>` : ''}</div>
      </div>${p.id === selectedId ? ic('check', 'i accent') : ''}</button>`,
  });
}

/** escolher um evento já cadastrado (ex.: "Quebra-Nozes", ainda sem data) ou criar um novo */
export function openEventPicker({ title = 'Escolher evento' } = {}) {
  const now = Date.now();
  const done = (e) => e.status === 'done' || e.status === 'missed' || (e.start != null && e.end <= now);
  const nodate = (e) => e.start == null && !done(e);
  const placeName = (e) => state.places.find((p) => p.id === e.placeId)?.name || '';
  return openFilterPicker({
    title,
    placeholder: 'Buscar eventos ou locais',
    items: state.events,
    initial: state.events.some(nodate) ? 'nodate' : 'all',
    filters: [
      ['nodate', 'Sem data', nodate],
      ['all', 'Todos', () => true],
      ['upcoming', 'Próximos', (e) => e.start != null && !done(e)],
      ['fav', 'Favoritos', (e) => e.favorite],
      ['date', '♥ Date', (e) => e.isDate],
      ...CAT_FILTERS.map(([v, l]) => [v, l, (e) => (e.category || state.places.find((p) => p.id === e.placeId)?.category) === v]),
      ['done', 'Já feitos', done],
    ],
    fields: (e) => [e.name, placeName(e)],
    sort: (a, b) => (a.start ?? Infinity) - (b.start ?? Infinity) || byName(a, b),
    emptyText: 'Nenhum evento cadastrado ainda. Crie o primeiro acima.',
    newLabel: 'Criar novo evento',
    onNew: async () => 'new',
    row: (e) => {
      const pl = state.places.find((p) => p.id === e.placeId);
      const cat = e.category || pl?.category;
      return html`<button type="button" class="row pick-row" data-pick="${e.id}">
        <span class="pick-dot c-${cat || 'none'}"></span>
        <div class="row-main"><div class="row-title">${e.name}</div>
          <div class="row-sub">${ic('pin', 'i xs')} ${pl?.name || 'Local removido'}</div>
          <div class="row-meta">${catBadge(cat)}${e.start != null ? html`<span class="badge">${fmtDayLong(e.start).split(',')[0]}, ${new Date(e.start).getDate()}/${new Date(e.start).getMonth() + 1} · ${fmtRange(e.start, e.end)}</span>` : html`<span class="badge">sem data</span>`}${done(e) ? html`<span class="badge ok">Feito</span>` : ''}</div>
        </div></button>`;
    },
  });
}

function bindPlacePicker(root, onPicked) {
  root.addEventListener('click', async (e) => {
    const cell = e.target.closest('[data-act="pick-place"]');
    if (!cell) return;
    const current = cell.querySelector('input[name=placeId]').value;
    const id = await openPlacePicker(current);
    if (!id) return;
    const place = state.places.find((p) => p.id === id);
    cell.outerHTML = String(placePickerCell(place));
    onPicked?.(place);
  });
}

// ---------- local ----------

export function openPlaceForm({ id = null, prefill = {} } = {}) {
  const prev = id ? state.places.find((p) => p.id === id) : null;
  const p = prev || { name: prefill.name || '', notes: '', regionId: null, subRegionId: null, category: null, favorite: false, hasPhoto: false };
  let photo; // undefined = mantém | null = remover | {full, thumb}
  const start = prefill.start || defaultStart();

  // foto principal: quadrado ao lado do nome (a galeria completa fica na ficha do local, aba Fotos)
  const previewHtml = (src) => (src
    ? html`<img src="${src}" alt="Foto do local">`
    : html`<span class="pf-noph">${ic('camera', 'i')}<small>Foto</small></span>`);
  const others = Math.max(0, placePhotoIds(p).length - 1);

  const ctl = openSheet({
    title: prev ? 'Editar local' : 'Novo local',
    right: 'Salvar',
    className: 'pf-sheet',
    body: html`<form class="form pf" novalidate autocomplete="off">
      <input type="file" accept="image/*" data-ref="file" hidden>
      <div class="pf-top">
        <button type="button" class="pf-photo" data-act="pick-photo" aria-label="Escolher foto principal">${previewHtml(p.thumb)}</button>
        <div class="pf-top-main">
          <input type="text" name="name" class="pf-name" value="${p.name}" placeholder="Nome do local" required autocomplete="off" autocapitalize="words" enterkeyhint="next" aria-label="Nome do local">
          <div class="pf-photo-acts" data-ref="photoActions">
            <button type="button" class="pf-link" data-act="pick-photo">${ic('camera', 'i xs')} <span>${p.hasPhoto ? 'Trocar foto principal' : 'Adicionar foto'}</span></button>
            <button type="button" class="pf-link danger-text" data-act="remove-photo" ${p.hasPhoto ? '' : 'hidden'}>Remover</button>
          </div>
          ${others ? html`<div class="pf-hint">+${others} ${others === 1 ? 'foto' : 'fotos'} na aba Fotos do local</div>` : ''}
        </div>
      </div>
      <div class="group-label">Onde</div>
      <div class="form-group combo-group">${comboHTML('region', p.regionId)}${comboHTML('sub', p.subRegionId)}</div>
      <div class="group-label">Observações</div>
      <div class="form-group"><label class="cell top pf-notes"><textarea name="notes" rows="3" placeholder="Endereço, dicas, como chegar… (entra na busca)">${p.notes || p.address || ''}</textarea></label></div>
      <div class="group-label">Categoria <span class="req">toque de novo para tirar</span></div>
      <div class="pf-cats">${segHTML('category', CAT_OPTIONS.filter(([v]) => v), p.category || '', 'wrap catseg')}</div>
      <div class="group-label">Marcar</div>
      <div class="form-group">${opinionField(p)}${switchCell('favorite', 'Favorito', p.favorite, 'star')}${switchCell('isDate', 'Date ♥', !!p.isDate, 'heart')}</div>
      <div class="group-foot">Favorito é o que vai além de “gostei” (e já conta como 👍).</div>
      ${prev ? '' : html`<div class="group-label">Agenda (opcional)</div>
        <div class="form-group">
          ${switchCell('schedule', 'Agendar visita', !!prefill.schedule, 'calendar')}
          <div data-show-when="schedule">${dateTimeCells('v', start)}${durationCell('duration', 120, 'v')}</div>
        </div>
        <div class="group-foot">Marque um horário para conhecer o local sem precisar criar um evento.</div>`}
      ${prev ? deleteButton('Excluir local') : ''}
    </form>`,
    onRight: async (c) => {
      const f = c.body.querySelector('form');
      combos.settle();
      const name = f.elements.name.value.trim();
      if (!name) { shake(f.elements.name); f.elements.name.focus(); toast('Dê um nome ao local', { icon: 'alert' }); return false; }
      const data = {
        id: prev?.id, name,
        regionId: f.elements.regionId.value || null,
        subRegionId: f.elements.subRegionId.value || null,
        notes: f.elements.notes.value.trim(),
        ...(prev?.address ? { address: '' } : {}), // o endereço antigo já está nas observações
        category: f.elements.category.value || null,
        favorite: f.elements.favorite.checked,
        isDate: f.elements.isDate.checked,
        ...readOpinion(f),
      };
      let res = null;
      let vStart = null;
      if (!prev && f.elements.schedule?.checked) {
        vStart = readStart(f, 'v');
        if (vStart == null) { toast('Informe data e horário da visita', { icon: 'alert' }); return false; }
        const vEnd = vStart + Number(f.elements.duration.value) * MIN;
        res = await resolveConflicts({ key: 'new', start: vStart, end: vEnd, title: name });
        if (!res) return false;
      }
      const saved = await savePlace(data, photo);
      if (res) {
        await saveVisit({ placeId: saved.id, start: res.start, end: res.end });
        await applyMoves(res.moves);
      }
      return saved;
    },
  });

  const fileInput = ctl.body.querySelector('[data-ref="file"]');
  const preview = ctl.body.querySelector('.pf-photo');
  // categoria: tocar de novo na escolhida tira a categoria (antes do seletor padrão marcar)
  ctl.body.addEventListener('click', (e) => {
    const b = e.target.closest('.catseg button');
    if (!b || !b.classList.contains('on')) return;
    e.stopPropagation();
    b.classList.remove('on');
    b.closest('.catseg').querySelector('input[type=hidden]').value = '';
  }, true);
  const actions = ctl.body.querySelector('[data-ref="photoActions"]');
  bindOpinion(ctl.body);
  bindFormWidgets(ctl.body);
  const combos = bindRegionCombos(ctl.body);

  if (prev?.hasPhoto) getPhoto(mainPhotoId(prev)).then((full) => { if (full && photo === undefined) setHTML(preview, previewHtml(full)); });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    preview.classList.add('loading');
    try {
      photo = await processPhoto(file);
      setHTML(preview, previewHtml(photo.full));
      actions.querySelector('[data-act="pick-photo"] span').textContent = 'Trocar foto principal';
      actions.querySelector('[data-act="remove-photo"]').hidden = false;
    } catch (err) {
      alertDialog({ title: 'Foto não carregada', message: err.message });
    } finally {
      preview.classList.remove('loading');
      fileInput.value = '';
    }
  });

  ctl.body.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'pick-photo') fileInput.click();
    if (act === 'remove-photo') {
      photo = null;
      // se o local tem outras fotos, a próxima da galeria passa a ser a principal (mostra ela)
      const next = prev ? placePhotoIds(prev).filter((x) => x !== mainPhotoId(prev))[0] : null;
      setHTML(preview, previewHtml(null));
      if (next) getPhoto(next).then((full) => { if (full && photo === null) setHTML(preview, previewHtml(full)); });
      actions.querySelector('[data-act="pick-photo"] span').textContent = next ? 'Trocar foto principal' : 'Adicionar foto';
      actions.querySelector('[data-act="remove-photo"]').hidden = true;
    }
    if (act === 'delete' && prev) {
      const dep = placeDependents(prev.id);
      const extra = dep.events.length || dep.visits.length
        ? ` Também serão excluídos ${dep.events.length} evento(s) e ${dep.visits.length} visita(s) agendadas neste local. O histórico é mantido.`
        : ' O histórico é mantido.';
      const ok = await confirmDialog({ title: `Excluir “${prev.name}”?`, message: `Esta ação não pode ser desfeita.${extra}`, ok: 'Excluir', destructive: true });
      if (!ok) return;
      await deletePlace(prev.id);
      ctl.close();
    }
  });
  return ctl.result;
}

// ---------- evento ----------

export function openEventForm({ id = null, prefill = {}, requireSchedule = false } = {}) {
  const prev = id ? state.events.find((e) => e.id === id) : null;
  const e = prev || { name: '', placeId: prefill.placeId || null, category: null, favorite: false, start: null };
  const place = state.places.find((p) => p.id === e.placeId);
  const isDone = prev?.status === 'done';
  const scheduled = prev ? prev.start != null : true;
  // evento já feito e sem data: sugere uma data no passado (para não "desfazer" sem querer)
  // vindo da agenda (horário tocado / Plano B), o horário escolhido vale mesmo para um evento que já tinha data
  const start = (requireSchedule && prefill.start) || (prev?.start ?? prefill.start ?? (isDone ? roundUp(Date.now() - 3 * 60 * MIN, 30) : defaultStart()));
  const dur = durFrom(prefill, start, prev?.start != null ? Math.round((prev.end - prev.start) / MIN) : 120);

  const statusLine = isDone
    ? 'Concluído — está no Histórico. Você pode mudar a data em que foi; ele continua como feito.'
    : prev?.status === 'missed' ? 'Marcado como “não aconteceu”.' : '';

  const ctl = openSheet({
    title: prev ? (requireSchedule && prefill.start && prev.start !== prefill.start ? 'Agendar evento' : 'Editar evento') : prefill.optionOf ? 'Plano B: evento' : 'Novo evento',
    right: 'Salvar',
    body: html`<form class="form" novalidate autocomplete="off">
      <div class="group-label">Local do evento <span class="req">obrigatório</span></div>
      <div class="form-group">${placePickerCell(place)}</div>
      <div class="group-label">Evento</div>
      <div class="form-group">${textCell('name', 'Nome', e.name, { placeholder: 'Opcional — usa o nome do local' })}</div>
      <div class="group-label">${isDone ? 'Quando foi' : 'Quando'}</div>
      <div class="form-group">
        ${requireSchedule ? raw('<input type="checkbox" name="schedule" checked hidden>') : switchCell('schedule', isDone ? 'Tem data' : 'Agendar', scheduled, 'calendar')}
        <div data-show-when="schedule">${dateTimeCells('e', start)}${durationCell('duration', dur, 'e')}</div>
      </div>
      <div class="group-foot">${statusLine || 'Eventos com horário entram automaticamente na Agenda.'}</div>
      <div data-show-when="schedule">${remindGroup(e.remind)}</div>
      <div class="group-label">Classificação (opcional)</div>
      <div class="form-group pad">${segHTML('category', CAT_OPTIONS, e.category || '', 'wrap')}</div>
      <div class="form-group">${opinionField(e)}${switchCell('favorite', 'Favorito', e.favorite, 'star')}${switchCell('isDate', 'Date ♥', !!e.isDate, 'heart')}</div>
      ${prev ? deleteButton('Excluir evento') : ''}
    </form>`,
    onRight: async (c) => {
      const f = c.body.querySelector('form');
      const placeId = f.elements.placeId.value;
      if (!placeId) { shake(c.body.querySelector('.picker')); toast('Escolha um local cadastrado', { icon: 'pin' }); return false; }
      const pl = state.places.find((p) => p.id === placeId);
      const name = f.elements.name.value.trim() || pl?.name || 'Evento';
      const data = { id: prev?.id, placeId, name, category: f.elements.category.value || null, favorite: f.elements.favorite.checked, isDate: f.elements.isDate.checked, ...readOpinion(f), start: null, end: null, remind: readRemind(f) };
      let res = null;
      let reqStart = null;
      if (f.elements.schedule.checked) {
        reqStart = readStart(f, 'e');
        if (reqStart == null) { toast('Informe data e horário', { icon: 'alert' }); return false; }
        const end = reqStart + Number(f.elements.duration.value) * MIN;
        const sameTime = prev && prev.start === reqStart && prev.end === end;
        const pastDone = isDone && end <= Date.now(); // só corrigindo a data de algo já feito: sem checar conflito
        if (!sameTime && (pastDone || freeSlot(prefill))) { data.start = reqStart; data.end = end; } else if (!sameTime) {
          res = await resolveConflicts({ key: prev ? `event:${prev.id}` : 'new', start: reqStart, end, title: name });
          if (!res) return false;
          data.start = res.start; data.end = res.end;
        } else { data.start = prev.start; data.end = prev.end; }
      }
      const saved = await saveEvent(data);
      if (res) await applyMoves(res.moves);
      if (await afterSave(prefill, `event:${saved.id}`)) return saved;
      return saved;
    },
  });
  bindOpinion(ctl.body);
  bindFormWidgets(ctl.body);
  bindPlacePicker(ctl.body);
  ctl.body.addEventListener('click', async (ev) => {
    if (ev.target.closest('[data-act="delete"]') && prev) {
      const ok = await confirmDialog({ title: `Excluir “${prev.name}”?`, message: 'O evento sai da agenda. O que já está no histórico é mantido.', ok: 'Excluir', destructive: true });
      if (!ok) return;
      await deleteEvent(prev.id);
      ctl.close();
    }
  });
  return ctl.result;
}

// ---------- visita a local (local na agenda, sem evento) ----------

export function openVisitForm({ id = null, prefill = {} } = {}) {
  const prev = id ? state.visits.find((v) => v.id === id) : null;
  const placeId = prev?.placeId || prefill.placeId || null;
  const place = state.places.find((p) => p.id === placeId);
  const start = prev?.start ?? prefill.start ?? defaultStart();
  const dur = prev ? Math.round((prev.end - prev.start) / MIN) : durFrom(prefill, start, 120);

  const ctl = openSheet({
    title: prev ? 'Editar visita' : prefill.optionOf ? 'Plano B: local' : 'Agendar visita',
    right: 'Salvar',
    body: html`<form class="form" novalidate autocomplete="off">
      <div class="group-label">Local <span class="req">obrigatório</span></div>
      <div class="form-group">${placePickerCell(place)}</div>
      <div class="group-label">Quando</div>
      <div class="form-group">${dateTimeCells('v', start)}${durationCell('duration', dur, 'v')}</div>
      <div class="group-foot">Quando o horário passar sem alterações, o local é marcado como visitado e vai para o Histórico.</div>
      ${remindGroup(prev?.remind)}
      ${prev ? deleteButton('Excluir visita') : ''}
    </form>`,
    onRight: async (c) => {
      const f = c.body.querySelector('form');
      const pid = f.elements.placeId.value;
      if (!pid) { shake(c.body.querySelector('.picker')); toast('Escolha um local cadastrado', { icon: 'pin' }); return false; }
      const s = readStart(f, 'v');
      if (s == null) { toast('Informe data e horário', { icon: 'alert' }); return false; }
      const end = s + Number(f.elements.duration.value) * MIN;
      const pl = state.places.find((p) => p.id === pid);
      let res = { start: s, end, moves: [], policy: null };
      if (!(prev && prev.start === s && prev.end === end) && !(prev?.status === 'done' && end <= Date.now()) && !freeSlot(prefill)) {
        res = await resolveConflicts({ key: prev ? `visit:${prev.id}` : 'new', start: s, end, title: pl?.name || 'Visita' });
        if (!res) return false;
      }
      const saved = await saveVisit({ id: prev?.id, placeId: pid, start: res.start, end: res.end, remind: readRemind(f) });
      await applyMoves(res.moves);
      if (await afterSave(prefill, `visit:${saved.id}`)) return saved;
      return saved;
    },
  });
  bindFormWidgets(ctl.body);
  bindPlacePicker(ctl.body);
  ctl.body.addEventListener('click', async (ev) => {
    if (ev.target.closest('[data-act="delete"]') && prev) {
      const ok = await confirmDialog({ title: 'Excluir esta visita?', message: 'Ela sai da agenda. O local continua cadastrado.', ok: 'Excluir', destructive: true });
      if (!ok) return;
      await deleteVisit(prev.id);
      ctl.close();
    }
  });
  return ctl.result;
}

// ---------- compromisso ----------

const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
const FREQS = [['daily', 'Diário'], ['weekly', 'Semanal'], ['monthly', 'Mensal'], ['once', 'Único']];
const MONTH_DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

function slotHTML(slot, canDelete) {
  const days = slot.days || [];
  const mdays = slot.monthDays || [];
  return html`<div class="form-group slot" data-slot="${slot.id}">
    <div class="slot-days only-weekly">${WEEK_ORDER.map((d) => html`<button type="button" class="dchip ${days.includes(d) ? 'on' : ''}" data-day="${d}" aria-pressed="${days.includes(d)}">${WD_CAP[d]}</button>`)}</div>
    <div class="slot-mdays only-monthly">${MONTH_DAYS.map((d) => html`<button type="button" class="dchip mchip ${mdays.includes(d) ? 'on' : ''}" data-mday="${d}" aria-pressed="${mdays.includes(d)}">${d}</button>`)}</div>
    <div class="slot-times">
      <label class="tfield"><span>Das</span><input type="time" data-f="start" value="${fmtMin(slot.startMin)}" step="300"></label>
      <label class="tfield"><span>às</span><input type="time" data-f="end" value="${fmtMin(slot.endMin)}" step="300"></label>
      <button type="button" class="slot-del" data-act="del-slot" aria-label="Remover horário" ${canDelete ? '' : 'hidden'}>${ic('trash', 'i sm')}</button>
    </div>
  </div>`;
}

export function openCommitmentForm({ id = null, prefill = {} } = {}) {
  const prev = id ? state.commitments.find((c) => c.id === id) : null;
  const kind = prev?.kind || prefill.kind || 'weekly';
  const pStart = prefill.start || defaultStart();
  const startMin = minutesOfDay(pStart);
  const slots = prev?.slots?.length
    ? prev.slots
    : [{ id: uid(), days: [new Date(pStart).getDay()], monthDays: [new Date(pStart).getDate()], startMin, endMin: (startMin + 60) % 1440 }];
  const onceStart = prev?.kind === 'once' && prev.start ? prev.start : pStart;
  const onceEnd = prev?.kind === 'once' && prev.end ? prev.end : (prefill.end && prefill.end > pStart ? prefill.end : pStart + 60 * MIN);
  const startDate = prev?.startDate || dateKey(Date.now());
  const untilDate = prev?.untilDate || '';
  const REC = 'kind=daily|weekly|monthly';
  // "Incluir no resumo" vale para o nome: se outro compromisso com este nome já está no resumo, este também está
  const resumoOn = !!prev && (!!prev.resumo || sameNameCommitments(state, prev.name, prev.id).some((o) => o.resumo));
  const RESUMO_FOOT = 'Soma as horas na aba Resumo (ex.: trabalho, dormir).';

  const ctl = openSheet({
    title: prev ? 'Editar compromisso' : prefill.optionOf ? 'Plano B: compromisso' : 'Novo compromisso',
    right: 'Salvar',
    body: html`<form class="form" novalidate autocomplete="off">
      <div class="form-group">${textCell('name', 'Nome', prev?.name || '', { placeholder: 'Ex.: Terapia, Trabalho, Academia', required: true })}</div>
      <div class="form-group">${switchCell('noTodo', 'Não incluir em Afazeres', !!prev?.noTodo, 'checklist')}</div>
      <div class="group-foot">Afazeres mostra tudo o que está na agenda. Ligue para deixar de fora rotina como dormir e trabalho.</div>
      <div class="form-group">${switchCell('resumo', 'Incluir no resumo', resumoOn, 'chart')}</div>
      <div class="group-foot" data-ref="resumo-foot">${RESUMO_FOOT}</div>
      <div class="group-label">Frequência</div>
      <div class="form-group pad">${segHTML('kind', FREQS, kind)}</div>
      <div data-show-when="${REC}">
        <div class="group-label">
          <span data-show-when="kind=daily">Horários (todos os dias)</span>
          <span data-show-when="kind=weekly">Dias da semana e horários</span>
          <span data-show-when="kind=monthly">Dias do mês e horários</span>
        </div>
        <div class="slots" data-ref="slots" data-kind="${kind}">${slots.map((s) => slotHTML(s, slots.length > 1))}</div>
        <button type="button" class="btn tinted full" data-act="add-slot">${ic('plus', 'i sm')} Adicionar outro horário</button>
        <div class="group-foot slot-foot" data-show-when="kind=monthly">Dias 29, 30 e 31: nos meses mais curtos, vale o último dia do mês.</div>
        <div class="group-label" style="margin-top:22px">Período</div>
        <div class="form-group">
          <label class="cell"><span class="cell-ic">${ic('calendar', 'i sm')}</span><span class="lbl grow">Começa em</span><input type="date" name="startDate" value="${startDate}"></label>
          ${switchCell('hasUntil', 'Tem data para acabar', !!untilDate, 'ban')}
          <div data-show-when="hasUntil"><label class="cell"><span class="cell-ic">${ic('calendar', 'i sm')}</span><span class="lbl grow">Termina em</span><input type="date" name="untilDate" value="${untilDate}"></label></div>
        </div>
        <div class="group-foot">Para mudar só uma vez (ex.: adiar a terapia de amanhã em 24h), toque no compromisso na Agenda. As outras ocorrências continuam iguais.</div>
      </div>
      <div data-show-when="kind=once">
        <div class="group-label">Quando</div>
        <div class="form-group">
          ${dateTimeCells('o', onceStart)}
          <label class="cell"><span class="cell-ic">${ic('clock', 'i sm')}</span><span class="lbl grow">Fim</span><input type="time" name="oEnd" value="${fmtMin(minutesOfDay(onceEnd))}" step="300"></label>
        </div>
      </div>
      ${remindGroup(prev?.remind, 'Vale para todas as ocorrências deste compromisso.')}
      ${prev ? deleteButton('Excluir compromisso') : ''}
    </form>`,
    onRight: async (c) => {
      const f = c.body.querySelector('form');
      const name = f.elements.name.value.trim();
      if (!name) { shake(f.elements.name.closest('.cell')); toast('Dê um nome ao compromisso', { icon: 'alert' }); return false; }
      const k = f.elements.kind.value;
      // "Incluir no resumo" vale para todos com o mesmo nome: se mudou para o grupo, avisa quem mais muda
      const wantResumo = !!f.elements.resumo?.checked;
      const sameName = sameNameCommitments(state, name, prev?.id);
      const syncResumo = sameName.some((o) => !!o.resumo !== wantResumo);
      const activeSame = sameName.filter((o) => !o.ended);
      if (syncResumo && activeSame.length) {
        const n = activeSame.length;
        const ok = await confirmDialog({
          title: wantResumo ? `Os outros “${name}” também vão entrar no resumo` : `Os outros “${name}” também vão sair do resumo`,
          message: `${n === 1 ? 'Existe outro compromisso' : `Existem outros ${n} compromissos`} com esse nome: ${activeSame.map(describeCommitment).join(' · ')}. No resumo, compromissos com o mesmo nome contam juntos, então ${wantResumo ? 'todos passam a entrar' : 'todos saem'}.`,
          ok: wantResumo ? `Incluir ${n === 1 ? 'os dois' : `os ${n + 1}`}` : `Tirar ${n === 1 ? 'os dois' : `os ${n + 1}`}`,
          cancel: 'Voltar',
        });
        if (!ok) return false;
      }
      const data = { id: prev?.id, name, kind: k, remind: readRemind(f), noTodo: !!f.elements.noTodo?.checked, resumo: wantResumo };
      if (k !== 'once') {
        const readSlots = [...c.body.querySelectorAll('.slot')].map((el) => {
          const slot = { id: el.dataset.slot, startMin: parseHM(el.querySelector('[data-f=start]').value), endMin: parseHM(el.querySelector('[data-f=end]').value) };
          if (k === 'weekly') slot.days = [...el.querySelectorAll('.slot-days .dchip.on')].map((b) => Number(b.dataset.day)).sort();
          if (k === 'monthly') slot.monthDays = [...el.querySelectorAll('.slot-mdays .dchip.on')].map((b) => Number(b.dataset.mday)).sort((a, b) => a - b);
          return slot;
        });
        const bad = readSlots.findIndex((s) => s.startMin == null || s.endMin == null || s.startMin === s.endMin
          || (k === 'weekly' && !s.days.length) || (k === 'monthly' && !s.monthDays.length));
        if (bad >= 0) {
          shake(c.body.querySelectorAll('.slot')[bad]);
          toast(k === 'daily' ? 'Confira os horários' : k === 'weekly' ? 'Escolha ao menos um dia da semana' : 'Escolha ao menos um dia do mês', { icon: 'alert' });
          return false;
        }
        data.slots = readSlots;
        data.startDate = f.elements.startDate.value || dateKey(Date.now());
        data.untilDate = f.elements.hasUntil.checked ? (f.elements.untilDate.value || null) : null;
        if (data.untilDate && data.untilDate < data.startDate) { toast('A data final é antes do início', { icon: 'alert' }); return false; }
        if (prev && prev.kind !== 'once') data.overrides = prev.overrides || {};
        const ok = await confirmSeries({ ...prev, ...data, id: prev?.id || 'new', overrides: data.overrides || {} });
        if (!ok) return false;
        const saved = await saveCommitment(data, { syncResumo });
        return saved;
      }
      const s = readStart(f, 'o');
      const endMin = parseHM(f.elements.oEnd.value);
      if (s == null || endMin == null) { toast('Informe data, início e fim', { icon: 'alert' }); return false; }
      let end = atMinutes(dateKey(s), endMin);
      if (end <= s) end += DAY;
      let res = { start: s, end, moves: [], policy: null };
      if (!(prev && prev.kind === 'once' && prev.start === s && prev.end === end) && !freeSlot(prefill)) {
        res = await resolveConflicts({ key: prev ? `commitment:${prev.id}:once` : 'new', start: s, end, title: name });
        if (!res) return false;
      }
      const saved = await saveCommitment({ ...data, start: res.start, end: res.end, status: null }, { syncResumo });
      await applyMoves(res.moves);
      if (await afterSave(prefill, `commitment:${saved.id}:once`)) return saved;
      return saved;
    },
  });
  bindFormWidgets(ctl.body);
  // nome igual ao de outro compromisso: mostra quais e acompanha o "Incluir no resumo" deles (se você não mexeu)
  const resumoEl = ctl.body.querySelector('input[name=resumo]');
  const resumoFoot = ctl.body.querySelector('[data-ref="resumo-foot"]');
  let resumoTouched = false;
  resumoEl.addEventListener('change', () => { resumoTouched = true; });
  const refreshResumo = () => {
    const nm = ctl.body.querySelector('input[name=name]').value.trim();
    const same = sameNameCommitments(state, nm, prev?.id);
    const active = same.filter((o) => !o.ended);
    if (!active.length) { resumoFoot.textContent = RESUMO_FOOT; return; }
    if (!resumoTouched && !prev) resumoEl.checked = same.some((o) => o.resumo);
    resumoFoot.textContent = `Também se chama “${nm}”: ${active.map(describeCommitment).join(' · ')}. No resumo, compromissos com o mesmo nome contam juntos — ligar ou desligar vale para todos.`;
  };
  ctl.body.querySelector('input[name=name]').addEventListener('input', refreshResumo);
  refreshResumo();
  const slotsEl = ctl.body.querySelector('[data-ref="slots"]');
  const refreshDel = () => {
    const all = slotsEl.querySelectorAll('.slot');
    all.forEach((s) => { s.querySelector('[data-act="del-slot"]').hidden = all.length < 2; });
  };
  ctl.body.addEventListener('change', (e) => {
    if (e.target.name === 'kind' || e.target.closest?.('[data-seg="kind"]')) slotsEl.dataset.kind = ctl.body.querySelector('input[name=kind]').value;
  });
  ctl.body.addEventListener('click', async (e) => {
    const chip = e.target.closest('.dchip');
    if (chip) { chip.classList.toggle('on'); chip.setAttribute('aria-pressed', chip.classList.contains('on')); return; }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'add-slot') {
      const last = slotsEl.querySelector('.slot:last-child');
      const sm = parseHM(last?.querySelector('[data-f=start]').value) ?? 600;
      const em = parseHM(last?.querySelector('[data-f=end]').value) ?? 660;
      slotsEl.insertAdjacentHTML('beforeend', String(slotHTML({ id: uid(), days: [], monthDays: [], startMin: sm, endMin: em }, true)));
      refreshDel();
    }
    if (act === 'del-slot') { e.target.closest('.slot').remove(); refreshDel(); }
    if (act === 'delete' && prev) {
      const ok = await confirmDialog({ title: `Excluir “${prev.name}”?`, message: prev.kind !== 'once' ? 'As próximas ocorrências saem da agenda. As que já aconteceram continuam nela.' : 'Ele sai da agenda.', ok: 'Excluir', destructive: true });
      if (!ok) return;
      await deleteCommitment(prev.id);
      ctl.close();
    }
  });
  return ctl.result;
}

// ---------- "Ir para…": horário avulso de deslocamento, escolhendo a região ----------

let gotoMin = 30; // a última duração escolhida (vale enquanto o app está aberto)

/** a duração do "Ir para…" usada por último (padrão 30 min) */
export const lastGotoMinutes = () => gotoMin;

/**
 * Cria o horário avulso "Ir para <região>" (o mesmo que tocar numa região no "Ir para…"), perguntando
 * o que fazer se bater com outro horário. -> o item salvo, ou undefined se desistiu.
 * minutes: duração (padrão: a última usada). prefill: { optionOf?, replacing? } como nos formulários.
 */
export async function createGotoItem(regionId, { start = defaultStart(), minutes = gotoMin, prefill = {} } = {}) {
  const r = regionById(state, regionId);
  if (!r) return undefined;
  const title = `Ir para ${r.name}`;
  const end = start + minutes * MIN;
  let res = { start, end, moves: [] };
  if (!freeSlot(prefill)) {
    res = await resolveConflicts({ key: 'new', start, end, title });
    if (!res) return undefined;
  }
  const saved = await saveItem({ title, note: 'Deslocamento', start: res.start, end: res.end, goto: r.id });
  await applyMoves(res.moves);
  await afterSave(prefill, `item:${saved.id}`);
  return saved;
}

/**
 * Cria uma visita ao local (o mesmo que salvar o "Agendar visita"), perguntando o que fazer se bater com
 * outro horário. Usado pelos atalhos do Layout 2. -> a visita salva, ou undefined se desistiu.
 */
export async function createVisitAt(placeId, { start = defaultStart(), minutes = 120, prefill = {} } = {}) {
  const pl = state.places.find((p) => p.id === placeId);
  if (!pl) return undefined;
  const end = start + minutes * MIN;
  let res = { start, end, moves: [] };
  if (!freeSlot(prefill)) {
    res = await resolveConflicts({ key: 'new', start, end, title: pl.name });
    if (!res) return undefined;
  }
  const saved = await saveVisit({ placeId, start: res.start, end: res.end });
  await applyMoves(res.moves);
  await afterSave(prefill, `visit:${saved.id}`);
  return saved;
}

/**
 * Cria um horário avulso só com o título (o mesmo que salvar o "Horário avulso"), perguntando o que fazer
 * se bater com outro horário. Usado pelos atalhos do Layout 2. -> o item salvo, ou undefined se desistiu.
 * noTodo / remind: "Não incluir em Afazeres" e a notificação (o atalho repete os do último avulso com esse título).
 */
export async function createItemAt(title, { start = defaultStart(), minutes = 60, prefill = {}, noTodo = false, remind = null } = {}) {
  const t = String(title || '').trim();
  if (!t) return undefined;
  const end = start + minutes * MIN;
  let res = { start, end, moves: [] };
  if (!freeSlot(prefill)) {
    res = await resolveConflicts({ key: 'new', start, end, title: t });
    if (!res) return undefined;
  }
  const saved = await saveItem({ title: t, note: '', start: res.start, end: res.end, remind, noTodo: !!noTodo });
  await applyMoves(res.moves);
  await afterSave(prefill, `item:${saved.id}`);
  return saved;
}

/**
 * Lista das regiões e sub-regiões (com busca) e a duração do deslocamento. Tocar numa delas cria o
 * horário avulso "Ir para <região>" no horário escolhido — sem digitar nada.
 */
export function openGotoPicker({ prefill = {} } = {}) {
  const start = prefill.start ?? defaultStart();
  let q = '';
  const DURS = [15, 30, 45, 60, 90];
  const ctl = openSheet({
    title: prefill.optionOf ? 'Plano B: ir para…' : 'Ir para…',
    className: 'picker-sheet goto-sheet',
    body: html`<div class="sticky-search">
        <div class="goto-when">${ic('clock', 'i xs')}<span>${dayLabel(start)}, ${fmtHM(start)} · <span data-ref="until"></span></span></div>
        <div class="chips inset goto-durs" data-ref="durs"></div>
        ${searchBar('Buscar região ou sub-região')}
      </div>
      <div data-ref="glist"></div>`,
  });
  const listEl = ctl.body.querySelector('[data-ref="glist"]');
  const dursEl = ctl.body.querySelector('[data-ref="durs"]');
  const untilEl = ctl.body.querySelector('[data-ref="until"]');
  const renderDurs = () => {
    setHTML(dursEl, html`${DURS.map((m) => html`<button type="button" class="chip sm ${m === gotoMin ? 'on' : ''}" data-dur="${m}">${m < 60 ? `${m} min` : m === 60 ? '1 h' : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`}</button>`)}`);
    untilEl.textContent = `até ${fmtHM(start + gotoMin * MIN)}`;
  };
  const render = () => {
    const regs = regionsOf(state);
    const subs = subsOf(state);
    if (!regs.length && !subs.length) {
      setHTML(listEl, html`<div class="note center">Nenhuma região cadastrada ainda.<br><br><button type="button" class="btn tinted sm" data-act="regions">Cadastrar regiões</button></div>`);
      return;
    }
    const hit = (r) => matchScore(q, r.name, ...(r.kind === 'sub' ? (r.regionIds || []).map((id) => regionById(state, id)?.name) : [])) > 0;
    const groups = regs.map((r) => ({ r, subs: subsOf(state, r.id).filter(hit) })).filter((g) => hit(g.r) || g.subs.length);
    const orphans = subs.filter((x) => !(x.regionIds || []).some((id) => regionById(state, id)) && hit(x));
    const row = (r, sub = false) => html`<button type="button" class="row pick-row goto-row ${sub ? 'sub' : ''}" data-goto="${r.id}">
        <span class="goto-ic">${ic(sub ? 'pin' : 'map', 'i sm')}</span>
        <span class="row-main"><span class="row-title">${r.name}</span>${sub ? '' : html`<span class="row-sub">${(() => { const n = subsOf(state, r.id).length; return n ? `${n} ${n === 1 ? 'sub-região' : 'sub-regiões'}` : 'região'; })()}</span>`}</span>
        ${ic('chevR', 'i sm muted')}</button>`;
    setHTML(listEl, groups.length || orphans.length
      ? html`${groups.map((g) => html`<div class="group goto-group">${row(g.r)}${g.subs.map((x) => row(x, true))}</div>`)}${orphans.length ? html`<div class="group goto-group">${orphans.map((x) => row(x, true))}</div>` : ''}`
      : html`<div class="note">Nada encontrado para “${q}”.</div>`);
  };
  renderDurs();
  render();
  ctl.body.addEventListener('input', (e) => {
    if (e.target.name === 'q') { q = e.target.value; e.target.closest('.search').classList.toggle('has', !!q); render(); }
  });
  ctl.body.addEventListener('click', async (e) => {
    const d = e.target.closest('[data-dur]');
    if (d) { gotoMin = Number(d.dataset.dur); renderDurs(); return; }
    if (e.target.closest('[data-act="clear-q"]')) { const i = ctl.body.querySelector('input[name=q]'); i.value = ''; q = ''; i.closest('.search').classList.remove('has'); render(); return; }
    if (e.target.closest('[data-act="regions"]')) { const { openRegionsManager } = await import('./regions.js'); await openRegionsManager(); render(); return; }
    const g = e.target.closest('[data-goto]');
    if (!g) return;
    const saved = await createGotoItem(g.dataset.goto, { start, minutes: gotoMin, prefill });
    if (saved) ctl.close(saved);
  });
  return ctl.result;
}

// ---------- horário avulso (só título e hora) ----------

export function openItemForm({ id = null, prefill = {} } = {}) {
  const prev = id ? state.items.find((i) => i.id === id) : null;
  const start = prev?.start ?? prefill.start ?? defaultStart();
  const dur = prev ? Math.round((prev.end - prev.start) / MIN) : durFrom(prefill, start, 60);
  const ctl = openSheet({
    title: prev ? 'Editar horário' : prefill.optionOf ? 'Plano B: horário avulso' : 'Horário avulso',
    right: 'Salvar',
    body: html`<form class="form" novalidate autocomplete="off">
      <div class="form-group">
        ${textCell('title', 'Título', prev?.title || '', { placeholder: 'Ex.: Shopping Leblon, comprar roupa', required: true })}
        ${textCell('note', 'Obs.', prev?.note || '', { placeholder: 'Opcional', multiline: true })}
      </div>
      <div class="group-label">Quando</div>
      <div class="form-group">${dateTimeCells('i', start)}${durationCell('duration', dur, 'i')}</div>
      <div class="group-foot">Só um título e um horário na agenda — sem precisar cadastrar local, evento ou compromisso.</div>
      <div class="form-group" style="margin-top:14px">${switchCell('noTodo', 'Não incluir em Afazeres', !!prev?.noTodo, 'checklist')}</div>
      ${remindGroup(prev?.remind)}
      ${prev ? deleteButton('Excluir horário') : ''}
    </form>`,
    onRight: async (c) => {
      const f = c.body.querySelector('form');
      const title = f.elements.title.value.trim();
      if (!title) { shake(f.elements.title.closest('.cell')); toast('Dê um título', { icon: 'alert' }); return false; }
      const s = readStart(f, 'i');
      if (s == null) { toast('Informe data e horário', { icon: 'alert' }); return false; }
      const end = s + Number(f.elements.duration.value) * MIN;
      let res = { start: s, end, moves: [], policy: null };
      if (!(prev && prev.start === s && prev.end === end) && !(prev?.status === 'done' && end <= Date.now()) && !freeSlot(prefill)) {
        res = await resolveConflicts({ key: prev ? `item:${prev.id}` : 'new', start: s, end, title });
        if (!res) return false;
      }
      const saved = await saveItem({ id: prev?.id, title, note: f.elements.note.value.trim(), start: res.start, end: res.end, remind: readRemind(f), noTodo: !!f.elements.noTodo?.checked });
      await applyMoves(res.moves);
      if (await afterSave(prefill, `item:${saved.id}`)) return saved;
      return saved;
    },
  });
  bindFormWidgets(ctl.body);
  ctl.body.addEventListener('click', async (ev) => {
    if (ev.target.closest('[data-act="delete"]') && prev) {
      const ok = await confirmDialog({ title: `Excluir “${prev.title}”?`, message: 'Ele sai da agenda. O histórico é mantido.', ok: 'Excluir', destructive: true });
      if (!ok) return;
      await deleteItem(prev.id);
      ctl.close();
    }
  });
  return ctl.result;
}

/** formulário curto de "alterar data e horário" de uma ocorrência */
export function openRescheduleForm(occ, onSubmit) {
  const dur = Math.round((occ.end - occ.start) / MIN);
  const ctl = openSheet({
    title: 'Alterar horário',
    right: 'Aplicar',
    body: html`<form class="form" novalidate>
      <div class="occ-mini k-${occ.kind}"><b>${occ.title}</b><span>Atual: ${fmtDayLong(occ.start)} · ${fmtRange(occ.start, occ.end)}</span></div>
      <div class="form-group">${dateTimeCells('r', occ.start)}${durationCell('duration', dur, 'r')}</div>
      ${occ.recurring ? html`<div class="group-foot">Vale <b>somente para esta ocorrência</b>. As outras continuam no horário de sempre.</div>` : ''}
    </form>`,
    onRight: async (c) => {
      const f = c.body.querySelector('form');
      const s = readStart(f, 'r');
      if (s == null) return false;
      const r = await onSubmit(s, s + Number(f.elements.duration.value) * MIN);
      return r === false ? false : true;
    },
  });
  bindFormWidgets(ctl.body);
  return ctl.result;
}
