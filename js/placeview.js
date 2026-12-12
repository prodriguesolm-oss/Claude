// Ficha do local: foto, região, observações, ações rápidas e três abas —
//  - Visitas: todas as idas ao local (agenda + marcação "visitado"), com totais no topo;
//  - Fotos: várias fotos, e qual é a principal (a usada em todas as outras telas);
//  - Notas: notas de visita, cada uma com a data em que foi criada (e editada).
import {
  state, subscribe, toggleFavorite, toggleDate, setPlaceVisitedDate, setPlaceVisited, getPhoto, getPhotoThumb,
  placePhotoIds, mainPhotoId, addPlacePhotos, setMainPhoto, deletePlacePhoto, addPlaceNote, updatePlaceNote, deletePlaceNote,
} from './store.js';
import { openSheet, confirmDialog, alertDialog, toast, html, ic, setHTML, shake } from './ui.js';
import { placeThumb, catBadge } from './widgets.js';
import { openPlaceForm, openEventForm, openVisitForm } from './forms.js';
import { openOccurrenceSheet } from './sheets.js';
import { occRow } from './rows.js';
import { expand, colorOf } from './schedule.js';
import { placeArea, placeVisits } from './places.js';
import { processPhoto } from './photo.js';
import { haptic } from './util.js';
import { KIND_ICON } from './icons.js';
import { MIN, DAY, fmtDateShort, fmtRange, fmtDur, fmtHM, dayLabel, dateKey, atMinutes } from './time.js';

const TABS = [['visits', 'Visitas'], ['photos', 'Fotos'], ['notes', 'Notas']];

/** "3h30" a partir de milissegundos */
const dur = (ms) => fmtDur(Math.round(ms / MIN));

/** "Hoje · 15:40", "Sáb, 22 nov · 15:40" */
const stamp = (t, now) => `${dayLabel(t, now)} · ${fmtHM(t)}`;

export function openPlaceDetail(id, { tab: firstTab = 'visits' } = {}) {
  let tab = firstTab;
  let hero = { id: null, src: null }; // foto principal em tamanho cheio (carrega depois)
  const thumbs = new Map(); // id da foto -> miniatura
  const loading = new Set();
  let adding = null; // "Carregando 2 de 5…" enquanto entram fotos novas
  const place = () => state.places.find((x) => x.id === id);

  const ctl = openSheet({
    title: '', left: 'Fechar', right: 'Editar', className: 'detail-sheet',
    onRight: () => { openPlaceForm({ id }); return false; },
  });

  function visitsPane(p, now) {
    const { list, stats } = placeVisits(state, id, now);
    if (!list.length) {
      return html`<div class="pv-empty">${ic('history', 'i lg')}<div>Nenhuma visita registrada ainda.</div><small>Entram aqui as visitas e os eventos da agenda feitos neste local, e a marcação “Já fui”.</small></div>`;
    }
    const last = stats.last != null
      ? (stats.daysSince === 0 ? 'hoje' : stats.daysSince === 1 ? 'ontem' : `há ${stats.daysSince} dias`) : null;
    const facts = [
      stats.first != null ? `Primeira: ${fmtDateShort(stats.first, now)}` : null,
      last ? `Última: ${last}` : null,
      stats.count > 1 ? `Mais longa: ${dur(stats.longestMs)}` : null,
    ].filter(Boolean);
    const rows = list.map((v) => {
      const sub = v.kind === 'mark'
        ? `${v.start != null ? `Marcado como visitado às ${fmtHM(v.start)}` : 'Marcado como visitado (sem data)'} · conta 1h`
        : v.assumed
          ? `Evento “${v.title}” · feito, sem horário · conta 1h`
          : `${fmtRange(v.start, v.end)} · ${dur(v.ms)} · ${v.kind === 'event' ? `evento “${v.title}”` : 'visita na agenda'}`;
      const day = v.start != null ? dayLabel(v.start, now) : 'Antes do Agentonator';
      const occ = { kind: v.kind === 'mark' ? 'visit' : v.kind, category: p.category };
      return html`<div class="row mini pv-row ${v.key ? '' : 'static'}" ${v.key ? html`data-key="${v.key}" role="button" tabindex="0"` : ''}>
        <span class="kicon sm c-${colorOf(occ)}">${ic(v.kind === 'mark' ? 'checkCircle' : KIND_ICON[v.kind], 'i xs')}</span>
        <div class="row-main"><div class="row-title">${day}</div><div class="row-sub">${sub}</div></div>
        ${v.key ? ic('chevR', 'i sm muted') : ''}
      </div>`;
    });
    return html`<div class="pv-stats">
        <div class="pv-stat"><b>${stats.count}</b><span>${stats.count === 1 ? 'visita' : 'visitas'}</span></div>
        <div class="pv-stat"><b>${dur(stats.totalMs)}</b><span>no total</span></div>
        <div class="pv-stat"><b>${dur(stats.avgMs)}</b><span>por visita</span></div>
      </div>
      ${facts.length ? html`<div class="pv-facts">${facts.join(' · ')}</div>` : ''}
      <div class="group">${rows}</div>
      <div class="pv-foot">Visitas e eventos da agenda já feitos aqui, mais a marcação “Já fui”. Se ela cair no mesmo dia de uma visita da agenda, não conta de novo; sozinha, conta como 1 hora.</div>`;
  }

  function photosPane(p) {
    const ids = placePhotoIds(p);
    const main = mainPhotoId(p);
    if (main && p.thumb && !thumbs.has(main)) thumbs.set(main, p.thumb);
    return html`<input type="file" accept="image/*" multiple hidden data-ref="addfiles">
      <div class="pv-grid">
        <button type="button" class="pv-add" data-act="add-photos" ${adding ? 'disabled' : ''}>${adding ? html`<span class="spin"></span><span>${adding}</span>` : html`${ic('camera', 'i')}<span>Adicionar</span>`}</button>
        ${ids.map((pid) => html`<button type="button" class="pv-ph ${pid === main ? 'main' : ''}" data-photo="${pid}" aria-label="${pid === main ? 'Foto principal' : 'Foto'}">
          ${thumbs.get(pid) ? html`<img src="${thumbs.get(pid)}" alt="" decoding="async">` : html`<span class="pv-ph-load"></span>`}
          ${pid === main ? html`<span class="pv-main">${ic('star', 'i xxs', true)} Principal</span>` : ''}
        </button>`)}
      </div>
      <div class="pv-foot">${ids.length ? 'A principal aparece na Agenda, nas listas e no Histórico. Toque numa foto para ver, escolher outra principal ou excluir.' : 'Adicione quantas fotos quiser. A primeira vira a principal (dá para trocar depois).'}</div>`;
  }

  function notesPane(p, now) {
    const notes = p.visitNotes || [];
    return html`<div class="pv-newnote">
        <textarea data-ref="newnote" rows="3" placeholder="Como foi? O que pedir, com quem foi, dicas para a próxima…"></textarea>
        <div class="pv-newnote-bar"><button type="button" class="btn tinted sm" data-act="add-note">${ic('plus', 'i xs')} Salvar nota</button></div>
      </div>
      ${notes.length ? notes.map((n) => html`<button type="button" class="pv-note" data-note="${n.id}">
          <div class="pv-note-date">${ic('note', 'i xxs')} ${stamp(n.createdAt, now)}${n.updatedAt && n.updatedAt - n.createdAt > 60e3 ? html`<span> · editada ${dayLabel(n.updatedAt, now).toLowerCase()}</span>` : ''}</div>
          <div class="pv-note-text">${n.text}</div>
        </button>`) : html`<div class="pv-empty small">Nenhuma nota ainda. Cada nota guarda a data em que foi criada.</div>`}`;
  }

  const render = () => {
    const p = place();
    if (!p) { ctl.close(); return; }
    ctl.setTitle(p.name);
    const now = Date.now();
    // o texto de uma nota sendo escrita sobrevive às atualizações da tela
    const ta = ctl.body.querySelector('[data-ref="newnote"]');
    const draft = ta ? ta.value : '';
    const focused = !!ta && document.activeElement === ta;
    const area = placeArea(state, p);
    const upcoming = expand(state, now, now + 400 * DAY, now).filter((o) => o.placeId === id && o.end > now && o.status !== 'missed');
    const main = mainPhotoId(p);
    const counts = { visits: placeVisits(state, id, now).stats.count, photos: placePhotoIds(p).length, notes: (p.visitNotes || []).length };
    const q = encodeURIComponent([p.name, area].filter(Boolean).join(', '));
    setHTML(ctl.body, html`
      <div class="hero ${p.hasPhoto ? '' : 'nophoto'}" ${p.hasPhoto ? html`data-act="hero" role="button" aria-label="Ver foto"` : ''}>${p.hasPhoto ? html`<img data-ref="heroimg" src="${hero.id === main && hero.src ? hero.src : p.thumb}" alt="Foto de ${p.name}">` : placeThumb(p, 'hero-ph')}</div>
      <h2 class="detail-title">${p.name}</h2>
      ${area ? html`<div class="detail-addr">${ic('pin', 'i xs')} <span>${area}</span></div>` : ''}
      ${p.notes ? html`<div class="detail-notes">${p.notes}</div>` : ''}
      <div class="row-meta center">${catBadge(p.category)}${p.visited
        ? html`<span class="badge ok">${ic('check', 'i xs')} Visitado${p.visitedAt ? ` em ${fmtDateShort(p.visitedAt, now)}` : ''}</span>`
        : html`<span class="badge">Ainda não visitado</span>`}</div>
      <div class="quick3 four">
        <button type="button" class="${p.favorite ? 'on star' : ''}" data-act="fav">${ic('star', 'i', p.favorite)}<span>${p.favorite ? 'Favorito' : 'Favoritar'}</span></button>
        <button type="button" class="${p.isDate ? 'on heart' : ''}" data-act="date">${ic('heart', 'i', p.isDate)}<span>Date</span></button>
        <button type="button" class="${p.visited ? 'on check' : ''}" data-act="visited">${ic(p.visited ? 'checkCircleFill' : 'checkCircle')}<span>${p.visited ? 'Visitado' : 'Já fui'}</span></button>
        <button type="button" data-act="visit">${ic('calendar')}<span>Agendar</span></button>
      </div>
      ${p.visited ? html`<div class="form-group"><label class="cell"><span class="cell-ic ok-ic">${ic('check', 'i sm')}</span><span class="lbl grow">Visitado em</span><input type="date" data-ref="visitedDate" value="${p.visitedAt ? dateKey(p.visitedAt) : ''}" max="${dateKey(now)}"></label></div>
        <div class="group-foot">${p.visitedAt ? 'Toque na data para alterar.' : 'Sem data — toque para informar quando você foi.'}</div>` : ''}
      ${upcoming.length ? html`<div class="group-label">Na agenda</div><div class="group pv-upcoming">${upcoming.slice(0, 8).map((o) => html`<div class="occ-day-label">${dayLabel(o.start, now)}</div>${occRow(o)}`)}</div>` : ''}
      <div class="seg2 pv-tabs" role="tablist">${TABS.map(([t, label]) => html`<button type="button" class="seg2-btn ${t === tab ? 'on' : ''}" data-tab="${t}" role="tab" aria-selected="${t === tab ? 'true' : 'false'}">${label} <small>${counts[t]}</small></button>`)}</div>
      <div class="pv-pane" data-pane="${tab}">${tab === 'visits' ? visitsPane(p, now) : tab === 'photos' ? photosPane(p) : notesPane(p, now)}</div>
      <div class="group-label" style="margin-top:26px">Mais</div>
      <div class="form-group">
        <button type="button" class="cell" data-act="event"><span class="cell-ic">${ic('ticket', 'i sm')}</span><span class="grow">Criar evento neste local</span>${ic('chevR', 'i sm muted')}</button>
        <a class="cell" href="https://maps.apple.com/?q=${q}" target="_blank" rel="noopener"><span class="cell-ic">${ic('map', 'i sm')}</span><span class="grow">Abrir no Apple Maps</span>${ic('chevR', 'i sm muted')}</a>
        <a class="cell" href="https://www.google.com/maps/search/?api=1&query=${q}" target="_blank" rel="noopener"><span class="cell-ic">${ic('map', 'i sm')}</span><span class="grow">Abrir no Google Maps</span>${ic('chevR', 'i sm muted')}</a>
      </div>`);
    const ta2 = ctl.body.querySelector('[data-ref="newnote"]');
    if (ta2 && draft) ta2.value = draft;
    if (ta2 && focused) ta2.focus({ preventScroll: true });
    loadImages(p);
  };

  /** carrega a foto principal em tamanho cheio e as miniaturas que faltam */
  function loadImages(p) {
    const main = mainPhotoId(p);
    if (main && hero.id !== main) {
      const want = main;
      hero = { id: want, src: null };
      getPhoto(want).then((full) => {
        if (hero.id !== want || !full) return;
        hero.src = full;
        const img = ctl.body.querySelector('[data-ref="heroimg"]');
        if (img) img.src = full;
      });
    }
    if (tab !== 'photos') return;
    for (const pid of placePhotoIds(p)) {
      if (thumbs.has(pid) || loading.has(pid)) continue;
      loading.add(pid);
      getPhotoThumb(pid).then((t) => {
        loading.delete(pid);
        if (!t) return;
        thumbs.set(pid, t);
        const cell = ctl.body.querySelector(`[data-photo="${pid}"]`);
        if (!cell) return;
        const ph = cell.querySelector('.pv-ph-load');
        if (ph) ph.outerHTML = `<img src="${t}" alt="" decoding="async">`;
      });
    }
  }

  async function addFiles(files) {
    const list = [...files];
    if (!list.length) return;
    const ok = [];
    const failed = [];
    for (let i = 0; i < list.length; i++) {
      adding = list.length > 1 ? `${i + 1} de ${list.length}…` : 'Carregando…';
      render();
      try { ok.push(await processPhoto(list[i])); } catch (err) { failed.push(err.message); }
    }
    adding = null;
    if (ok.length) await addPlacePhotos(id, ok);
    else render();
    if (failed.length) alertDialog({ title: failed.length === 1 ? 'Uma foto não carregou' : `${failed.length} fotos não carregaram`, message: failed[0] });
  }

  render();
  const unsub = subscribe(() => { if (!ctl.closed) render(); });
  ctl.result.then(unsub);

  ctl.body.addEventListener('change', async (e) => {
    if (e.target.dataset.ref === 'addfiles') {
      const files = e.target.files;
      await addFiles(files || []);
      return;
    }
    if (e.target.dataset.ref !== 'visitedDate' || !e.target.value) return;
    await setPlaceVisitedDate(id, atMinutes(e.target.value, 12 * 60));
    haptic();
  });
  ctl.body.addEventListener('click', async (e) => {
    const tb = e.target.closest('[data-tab]');
    if (tb) { tab = tb.dataset.tab; render(); return; }
    const key = e.target.closest('[data-key]')?.dataset.key;
    if (key) { openOccurrenceSheet(key); return; }
    const ph = e.target.closest('[data-photo]');
    if (ph) { openPhotoViewer(id, ph.dataset.photo); return; }
    const note = e.target.closest('[data-note]');
    if (note) { openNoteEditor(id, note.dataset.note); return; }
    const act = e.target.closest('[data-act]')?.dataset.act;
    const p = place();
    if (!p) return;
    if (act === 'fav') { await toggleFavorite('place', id); haptic(); }
    if (act === 'date') { await toggleDate('place', id); haptic(); }
    if (act === 'visited') { await setPlaceVisited(id, !p.visited); haptic(); }
    if (act === 'visit') openVisitForm({ prefill: { placeId: id } });
    if (act === 'event') openEventForm({ prefill: { placeId: id } });
    if (act === 'hero' && mainPhotoId(p)) openPhotoViewer(id, mainPhotoId(p));
    if (act === 'add-photos') ctl.body.querySelector('[data-ref="addfiles"]')?.click();
    if (act === 'add-note') {
      const ta = ctl.body.querySelector('[data-ref="newnote"]');
      const text = ta?.value.trim();
      if (!text) { shake(ta); ta?.focus(); return; }
      ta.value = '';
      ta.blur();
      await addPlaceNote(id, text);
      haptic();
    }
  });
  return ctl.result;
}

// ---------- ver uma foto ----------

function openPhotoViewer(placeId, photoId) {
  let cur = photoId;
  const ctl = openSheet({ title: 'Foto', left: 'Fechar', className: 'photo-sheet' });
  const render = async () => {
    const p = state.places.find((x) => x.id === placeId);
    const ids = placePhotoIds(p);
    if (!p || !ids.length) { ctl.close(); return; }
    if (!ids.includes(cur)) cur = ids[0];
    const i = ids.indexOf(cur);
    const isMain = mainPhotoId(p) === cur;
    ctl.setTitle(ids.length > 1 ? `Foto ${i + 1} de ${ids.length}` : 'Foto');
    setHTML(ctl.body, html`<div class="pv-viewer">
        <img data-ref="full" alt="Foto de ${p.name}">
        ${ids.length > 1 ? html`<button type="button" class="pv-nav l" data-act="prev" aria-label="Foto anterior" ${i === 0 ? 'disabled' : ''}>${ic('chevL', 'i')}</button>
          <button type="button" class="pv-nav r" data-act="next" aria-label="Próxima foto" ${i === ids.length - 1 ? 'disabled' : ''}>${ic('chevR', 'i')}</button>` : ''}
      </div>
      <div class="form-group" style="margin-top:16px">
        ${isMain ? html`<div class="cell"><span class="cell-ic star-ic">${ic('star', 'i sm', true)}</span><span class="grow">É a foto principal</span></div>`
          : html`<button type="button" class="cell" data-act="main"><span class="cell-ic star-ic">${ic('star', 'i sm')}</span><span class="grow accent">Definir como principal</span></button>`}
        <button type="button" class="cell danger" data-act="delete"><span class="cell-ic">${ic('trash', 'i sm')}</span><span class="grow">Excluir foto</span></button>
      </div>
      <div class="group-foot">A principal é a que aparece na Agenda, nas listas e no Histórico.</div>`);
    const want = cur;
    const full = await getPhoto(want);
    const img = ctl.body.querySelector('[data-ref="full"]');
    if (img && cur === want) img.src = full || (await getPhotoThumb(want)) || '';
  };
  render();
  const unsub = subscribe(() => { if (!ctl.closed) render(); });
  ctl.result.then(unsub);
  // deslizar para os lados troca de foto
  let sx = null;
  ctl.body.addEventListener('touchstart', (e) => { sx = e.touches.length === 1 && e.target.closest('.pv-viewer') ? e.touches[0].clientX : null; }, { passive: true });
  ctl.body.addEventListener('touchend', (e) => {
    if (sx == null) return;
    const dx = e.changedTouches[0].clientX - sx;
    sx = null;
    if (Math.abs(dx) > 60) step(dx < 0 ? 1 : -1);
  });
  function step(d) {
    const p = state.places.find((x) => x.id === placeId);
    const ids = placePhotoIds(p);
    const i = ids.indexOf(cur) + d;
    if (i < 0 || i >= ids.length) return;
    cur = ids[i];
    render();
  }
  ctl.body.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'prev') step(-1);
    if (act === 'next') step(1);
    if (act === 'main') { await setMainPhoto(placeId, cur); haptic(); }
    if (act === 'delete') {
      const p = state.places.find((x) => x.id === placeId);
      const isMain = mainPhotoId(p) === cur;
      const rest = placePhotoIds(p).length - 1;
      const ok = await confirmDialog({
        title: 'Excluir esta foto?',
        message: isMain && rest ? 'Ela é a principal — a próxima da galeria passa a ser a principal.' : 'A foto sai do local.',
        ok: 'Excluir', destructive: true,
      });
      if (!ok) return;
      await deletePlacePhoto(placeId, cur);
      if (!rest) ctl.close();
    }
  });
  return ctl.result;
}

// ---------- editar uma nota de visita ----------

function openNoteEditor(placeId, noteId) {
  const p = state.places.find((x) => x.id === placeId);
  const n = (p?.visitNotes || []).find((x) => x.id === noteId);
  if (!n) return Promise.resolve();
  const now = Date.now();
  const ctl = openSheet({
    title: 'Nota de visita',
    right: 'Salvar',
    body: html`<form class="form" novalidate>
      <div class="form-group"><label class="cell top"><textarea name="text" rows="7" class="pv-edit">${n.text}</textarea></label></div>
      <div class="group-foot">Criada ${dayLabel(n.createdAt, now).toLowerCase()} às ${fmtHM(n.createdAt)}${n.updatedAt && n.updatedAt - n.createdAt > 60e3 ? ` · editada ${dayLabel(n.updatedAt, now).toLowerCase()} às ${fmtHM(n.updatedAt)}` : ''}</div>
      <div class="form-group"><button type="button" class="cell danger center" data-act="delete">Excluir nota</button></div>
    </form>`,
    onRight: async (c) => {
      const ta = c.body.querySelector('textarea');
      const text = ta.value.trim();
      if (!text) { shake(ta.closest('.cell')); toast('A nota está vazia', { icon: 'alert' }); return false; }
      if (text !== n.text) await updatePlaceNote(placeId, noteId, text);
      return true;
    },
  });
  ctl.body.addEventListener('click', async (e) => {
    if (e.target.closest('[data-act]')?.dataset.act !== 'delete') return;
    const ok = await confirmDialog({ title: 'Excluir esta nota?', message: 'Esta ação não pode ser desfeita.', ok: 'Excluir', destructive: true });
    if (!ok) return;
    await deletePlaceNote(placeId, noteId);
    ctl.close();
  });
  return ctl.result;
}

