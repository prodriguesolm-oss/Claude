// Ficha do local (redesenhada na versão 19), pensada para a tela do iPhone:
//  - no topo, a foto grande (desliza entre as fotos do local), com o nome, a região e as marcas por cima;
//  - ✕ e ✎ flutuando sobre a foto; ao rolar, a barra fica sólida e mostra o nome;
//  - uma fileira de ações (★ Favorito, ♥ Date, ✓ Já fui, Agendar, Mapas) e o resumo das visitas;
//  - quatro abas que ficam presas no topo ao rolar:
//      Sobre   — o que vem na agenda, detalhes (região, categoria, visitado em…), observações e eventos;
//      Visitas — todas as idas ao local, com totais e uma linha do tempo por ano;
//      Fotos   — a galeria e a foto principal (a usada em todas as outras telas);
//      Notas   — notas de visita, com a data em que foram criadas.
import {
  state, subscribe, toggleFavorite, toggleDate, setOpinion, opinionOf, setPlaceVisitedDate, setPlaceVisited, getPhoto, getPhotoThumb,
  placePhotoIds, mainPhotoId, addPlacePhotos, setMainPhoto, deletePlacePhoto, addPlaceNote, updatePlaceNote, deletePlaceNote,
} from './store.js';
import { openSheet, actionSheet, confirmDialog, alertDialog, toast, html, ic, setHTML, shake } from './ui.js';
import { catBadge } from './widgets.js';
import { openPlaceForm, openEventForm, openVisitForm } from './forms.js';
import { openOccurrenceSheet } from './sheets.js';
import { occRow } from './rows.js';
import { expand, colorOf } from './schedule.js';
import { regionById, placeArea, placeVisits } from './places.js';
import { processPhoto } from './photo.js';
import { recordAudio, audioHTML, prepareAudios } from './audio.js';
import { haptic, hueOf, initials, catLabel } from './util.js';
import { KIND_ICON } from './icons.js';
import { MIN, DAY, fmtDateShort, fmtRange, fmtDur, fmtHM, dayLabel, dateKey, atMinutes, MONTHS_SHORT, WD_CAP } from './time.js';

const TABS = [['about', 'Sobre'], ['visits', 'Visitas'], ['photos', 'Fotos'], ['notes', 'Notas']];
const BAR_H = 52; // altura da barra de cima (✕ nome ✎)

/** "3h30" a partir de milissegundos */
const dur = (ms) => fmtDur(Math.round(ms / MIN));

/** "Hoje · 15:40", "Sáb, 22 nov · 15:40" */
const stamp = (t, now) => `${dayLabel(t, now)} · ${fmtHM(t)}`;

/** "Hoje", "Ontem", "Seg, 30 nov" (sem o ano: a linha do tempo já separa por ano) */
function dayShort(t, now) {
  const d = dayLabel(t, now);
  if (d === 'Hoje' || d === 'Ontem' || d === 'Amanhã') return d;
  const x = new Date(t);
  return `${WD_CAP[x.getDay()]}, ${x.getDate()} ${MONTHS_SHORT[x.getMonth()]}`;
}

/** "há 12 dias", "hoje", "ontem" */
function ago(days) {
  if (days == null) return '';
  if (days === 0) return 'hoje';
  if (days === 1) return 'ontem';
  if (days < 60) return `há ${days} dias`;
  const m = Math.round(days / 30);
  return m < 24 ? `há ${m} meses` : `há ${Math.round(days / 365)} anos`;
}

/** "em 3 dias", "amanhã", "hoje" */
function ahead(t, now) {
  const d = Math.round((new Date(t).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / DAY);
  if (d <= 0) return 'hoje';
  if (d === 1) return 'amanhã';
  return `em ${d} dias`;
}

export function openPlaceDetail(id, { tab: firstTab = 'about' } = {}) {
  let tab = TABS.some(([t]) => t === firstTab) ? firstTab : 'about';
  const thumbs = new Map(); // id da foto -> miniatura
  const fulls = new Map(); // id da foto -> foto em tamanho cheio (as do topo)
  const loading = new Set();
  let heroSig = null; // o que o topo está mostrando (para não redesenhar as fotos à toa)
  let heroOrder = [];
  let heroIndex = 0;
  let adding = null; // "2 de 5…" enquanto entram fotos novas
  const place = () => state.places.find((x) => x.id === id);

  const ctl = openSheet({
    title: '', left: 'Fechar', className: 'place-sheet',
    body: html`<input type="file" accept="image/*" multiple hidden data-ref="addfiles">
      <div class="pd-hero" data-ref="hero"></div>
      <div class="pd-main" data-ref="main"></div>`,
  });
  ctl.el.insertAdjacentHTML('beforeend', String(html`<div class="pd-bar" data-ref="bar">
      <button type="button" class="pd-round" data-act="close" aria-label="Fechar">${ic('x', 'i sm')}</button>
      <div class="pd-bar-title" data-ref="bartitle"></div>
      <button type="button" class="pd-round" data-act="edit" aria-label="Editar local">${ic('pencil', 'i sm')}</button>
    </div>`));
  const body = ctl.body;
  const heroEl = body.querySelector('[data-ref="hero"]');
  const mainEl = body.querySelector('[data-ref="main"]');
  const bar = ctl.el.querySelector('[data-ref="bar"]');

  // ao rolar: a barra fica sólida (com o nome) quando a foto sai de cena
  const syncBar = () => bar.classList.toggle('solid', body.scrollTop > heroEl.offsetHeight - BAR_H - 70);
  body.addEventListener('scroll', syncBar, { passive: true });

  // ---------- topo: fotos + nome ----------

  function renderHero(p) {
    const ids = placePhotoIds(p);
    const main = mainPhotoId(p);
    const order = main ? [main, ...ids.filter((x) => x !== main)] : ids; // a principal primeiro
    const sig = order.length ? order.join(',') : `none:${p.name}`;
    if (sig !== heroSig) {
      heroSig = sig;
      heroOrder = order;
      heroIndex = 0;
      if (main && p.thumb && !thumbs.has(main)) thumbs.set(main, p.thumb);
      setHTML(heroEl, order.length
        ? html`<div class="pd-photos" data-ref="photos">${order.map((pid, i) => html`<button type="button" class="pd-slide" data-photo="${pid}" aria-label="Foto ${i + 1} de ${order.length}">${slideImg(pid)}</button>`)}</div>
          ${order.length > 1 ? html`<span class="pd-count" data-ref="count">1/${order.length}</span>` : ''}
          <div class="pd-shade"></div><div class="pd-over" data-ref="over"></div>`
        : html`<div class="pd-nophoto" style="--h:${hueOf(p.name)}"><span class="pd-initials">${initials(p.name)}</span></div>
          <button type="button" class="pd-addphoto" data-act="add-photos">${ic('camera', 'i sm')} Adicionar foto</button>
          <div class="pd-shade"></div><div class="pd-over" data-ref="over"></div>`);
      const track = heroEl.querySelector('[data-ref="photos"]');
      if (track) {
        let raf = 0;
        track.addEventListener('scroll', () => {
          cancelAnimationFrame(raf);
          raf = requestAnimationFrame(() => {
            heroIndex = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
            const c = heroEl.querySelector('[data-ref="count"]');
            if (c) c.textContent = `${heroIndex + 1}/${heroOrder.length}`;
            loadAround(heroIndex);
          });
        }, { passive: true });
      }
      loadAround(0);
    }
    const area = placeArea(state, p);
    const over = heroEl.querySelector('[data-ref="over"]');
    setHTML(over, html`<div class="pd-chips">
        ${p.category ? html`<span class="pd-chip cat-${p.category}">${catLabel(p.category)}</span>` : ''}
        ${p.favorite ? html`<span class="pd-chip star">${ic('star', 'i xxs', true)} Favorito</span>` : ''}
        ${!p.favorite && (p.liked) ? html`<span class="pd-chip like">${ic('thumbUp', 'i xxs', true)} Gostei</span>` : ''}
        ${p.disliked ? html`<span class="pd-chip dislike">${ic('thumbDown', 'i xxs', true)} Não gostei</span>` : ''}
        ${p.isDate ? html`<span class="pd-chip heart">${ic('heart', 'i xxs', true)} Date</span>` : ''}
        ${p.visited ? html`<span class="pd-chip ok">${ic('check', 'i xxs')} Visitado</span>` : ''}
      </div>
      <h2 class="pd-name">${p.name}</h2>
      ${area ? html`<div class="pd-area">${ic('pin', 'i xs')} ${area}</div>` : ''}`);
    bar.querySelector('[data-ref="bartitle"]').textContent = p.name;
  }

  function slideImg(pid) {
    const src = fulls.get(pid) || thumbs.get(pid);
    return src ? html`<img src="${src}" alt="" decoding="async" draggable="false">` : html`<span class="pv-ph-load"></span>`;
  }

  /** foto cheia da que está na tela e das vizinhas (as outras só quando chegar nelas) */
  function loadAround(i) {
    for (const j of [i, i + 1, i - 1]) {
      const pid = heroOrder[j];
      if (!pid || fulls.has(pid) || loading.has(`f:${pid}`)) continue;
      loading.add(`f:${pid}`);
      getPhoto(pid).then(async (full) => {
        loading.delete(`f:${pid}`);
        const src = full || await getPhotoThumb(pid);
        if (!src) return;
        fulls.set(pid, src);
        const slide = heroEl.querySelector(`.pd-slide[data-photo="${pid}"]`);
        if (slide) setHTML(slide, slideImg(pid));
      });
    }
  }

  // ---------- abas ----------

  function aboutPane(p, now) {
    const upcoming = expand(state, now, now + 400 * DAY, now).filter((o) => o.placeId === id && o.end > now && o.status !== 'missed');
    const next = upcoming[0];
    const region = regionById(state, p.regionId);
    const sub = regionById(state, p.subRegionId);
    const evs = state.events
      .filter((e) => e.placeId === id && e.status !== 'done' && e.status !== 'missed' && (e.start == null || e.end > now))
      .sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity));
    const info = (icon, label, value, act = 'edit') => html`<button type="button" class="cell pd-irow" data-act="${act}">
        <span class="cell-ic">${ic(icon, 'i sm')}</span><span class="grow">${label}</span>
        <span class="pd-ival ${value ? '' : 'unset'}">${value || 'Definir'}</span>${ic('chevR', 'i xs muted')}</button>`;
    return html`
      ${next ? html`<button type="button" class="pd-next" data-key="${next.key}">
          <span class="pd-next-date c-${colorOf(next)}"><b>${new Date(next.start).getDate()}</b><small>${MONTHS_SHORT[new Date(next.start).getMonth()]}</small></span>
          <span class="pd-next-main"><small>Próximo na agenda · ${ahead(next.start, now)}</small>
            <span class="pd-next-title">${next.kind === 'event' ? next.title : 'Visita'}</span>
            <span class="pd-next-time">${dayShort(next.start, now)} · ${fmtRange(next.start, next.end)}</span></span>
          ${ic('chevR', 'i sm muted')}</button>`
        : html`<button type="button" class="pd-plan" data-act="visit"><span class="pd-plan-ic">${ic('calendar', 'i sm')}</span><span class="grow"><b>Agendar uma visita</b><small>Nada marcado aqui na agenda.</small></span>${ic('chevR', 'i sm muted')}</button>`}
      ${upcoming.length > 1 ? html`<div class="group-label pd-gl">Também na agenda</div><div class="group">${upcoming.slice(1, 6).map((o) => html`<div class="occ-day-label">${dayLabel(o.start, now)}</div>${occRow(o)}`)}</div>` : ''}
      <div class="group-label pd-gl">Detalhes</div>
      <div class="form-group pd-info">
        ${info('map', 'Região', region?.name)}
        ${info('pin', 'Sub-região', sub?.name)}
        <button type="button" class="cell pd-irow" data-act="edit"><span class="cell-ic">${ic('sparkle', 'i sm')}</span><span class="grow">Categoria</span>${p.category ? catBadge(p.category) : html`<span class="pd-ival unset">Definir</span>`}${ic('chevR', 'i xs muted')}</button>
        ${p.visited ? html`<label class="cell pd-irow"><span class="cell-ic ok-ic">${ic('check', 'i sm')}</span><span class="grow">Visitado em</span><input type="date" data-ref="visitedDate" value="${p.visitedAt ? dateKey(p.visitedAt) : ''}" max="${dateKey(now)}"></label>`
          : html`<button type="button" class="cell pd-irow" data-act="visited"><span class="cell-ic">${ic('checkCircle', 'i sm')}</span><span class="grow">Visitado</span><span class="pd-ival unset">Ainda não · marcar</span></button>`}
        <div class="cell pd-irow"><span class="cell-ic">${ic('clock', 'i sm')}</span><span class="grow">Adicionado em</span><span class="pd-ival">${p.createdAt ? fmtDateShort(p.createdAt, now) : '—'}</span></div>
      </div>
      <div class="group-label pd-gl">Observações</div>
      ${p.notes ? html`<button type="button" class="pd-obs" data-act="edit">${p.notes}</button>`
        : html`<button type="button" class="pd-obs unset" data-act="edit">${ic('plus', 'i xs')} Endereço, dicas, como chegar…</button>`}
      <div class="group-label pd-gl">Eventos neste local</div>
      <div class="group pd-evs">
        ${evs.map((e) => html`<button type="button" class="row mini pd-ev" data-event="${e.id}">
            <span class="kicon sm c-${colorOf({ kind: 'event', category: e.category || p.category })}">${ic('ticket', 'i xs')}</span>
            <span class="row-main"><span class="row-title">${e.name}</span><span class="row-sub">${e.start != null ? `${dayShort(e.start, now)} · ${fmtHM(e.start)}` : 'sem data'}</span></span>${ic('chevR', 'i sm muted')}</button>`)}
        <button type="button" class="cell pd-newev" data-act="event"><span class="cell-ic">${ic('plus', 'i sm')}</span><span class="grow accent">Criar evento neste local</span></button>
      </div>`;
  }

  function visitsPane(p, now) {
    const { list, stats } = placeVisits(state, id, now);
    if (!list.length) {
      return html`<div class="pv-empty">${ic('history', 'i lg')}<div>Nenhuma visita registrada ainda.</div><small>Entram aqui as visitas e os eventos da agenda feitos neste local, e a marcação “Já fui”.</small></div>`;
    }
    const byYear = new Map();
    for (const v of list) {
      const y = v.start != null ? new Date(v.start).getFullYear() : 'antes';
      if (!byYear.has(y)) byYear.set(y, []);
      byYear.get(y).push(v);
    }
    const item = (v) => {
      const what = v.kind === 'mark' ? (v.start != null ? `marcado como visitado às ${fmtHM(v.start)}` : 'marcado como visitado')
        : v.assumed ? `evento “${v.title}”, sem horário`
          : `${fmtRange(v.start, v.end)} · ${v.kind === 'event' ? `evento “${v.title}”` : 'visita'}`;
      const occ = { kind: v.kind === 'mark' ? 'visit' : v.kind, category: p.category };
      return html`<div class="pd-tl-item ${v.key ? 'tap' : ''}" ${v.key ? html`data-key="${v.key}" role="button" tabindex="0"` : ''}>
        <span class="pd-tl-dot c-${colorOf(occ)}">${ic(v.kind === 'mark' ? 'check' : KIND_ICON[v.kind], 'i xxs')}</span>
        <span class="pd-tl-main"><span class="pd-tl-date">${v.start != null ? dayShort(v.start, now) : 'Antes do Agentonator'}</span><span class="pd-tl-sub">${what}</span></span>
        <span class="pd-tl-dur ${v.assumed || v.kind === 'mark' ? 'assumed' : ''}">${dur(v.ms)}</span>
      </div>`;
    };
    const facts = [
      stats.first != null ? `Primeira: ${fmtDateShort(stats.first, now)}` : null,
      stats.last != null ? `Última: ${ago(stats.daysSince)}` : null,
    ].filter(Boolean);
    return html`<div class="pd-kpis">
        <div class="pd-kpi"><b>${stats.count}</b><span>${stats.count === 1 ? 'visita' : 'visitas'}</span></div>
        <div class="pd-kpi"><b>${dur(stats.totalMs)}</b><span>no total</span></div>
        <div class="pd-kpi"><b>${dur(stats.avgMs)}</b><span>por visita</span></div>
        <div class="pd-kpi"><b>${dur(stats.longestMs)}</b><span>a mais longa</span></div>
      </div>
      ${facts.length ? html`<div class="pv-facts">${facts.join(' · ')}</div>` : ''}
      ${[...byYear.entries()].map(([y, vs]) => html`<div class="pd-year"><span>${y === 'antes' ? 'Sem data' : y}</span><small>${vs.length} ${vs.length === 1 ? 'visita' : 'visitas'} · ${dur(vs.reduce((s, v) => s + v.ms, 0))}</small></div>
        <div class="pd-tl">${vs.map(item)}</div>`)}
      <div class="pv-foot">Visitas e eventos da agenda já feitos aqui, mais a marcação “Já fui”. Se ela cair no mesmo dia de uma visita da agenda, não conta de novo; sozinha, conta como 1 hora.</div>`;
  }

  function photosPane(p) {
    const ids = placePhotoIds(p);
    const main = mainPhotoId(p);
    if (main && p.thumb && !thumbs.has(main)) thumbs.set(main, p.thumb);
    return html`<div class="pv-grid">
        <button type="button" class="pv-add" data-act="add-photos" ${adding ? 'disabled' : ''}>${adding ? html`<span class="spin"></span><span>${adding}</span>` : html`${ic('camera', 'i')}<span>Adicionar</span>`}</button>
        ${ids.map((pid) => html`<button type="button" class="pv-ph ${pid === main ? 'main' : ''}" data-photo="${pid}" aria-label="${pid === main ? 'Foto principal' : 'Foto'}">
          ${thumbs.get(pid) ? html`<img src="${thumbs.get(pid)}" alt="" decoding="async">` : html`<span class="pv-ph-load"></span>`}
          ${pid === main ? html`<span class="pv-main">${ic('star', 'i xxs', true)} Principal</span>` : ''}
        </button>`)}
      </div>
      <div class="pv-foot">${ids.length ? 'A principal aparece na Agenda, nas listas, no Histórico e no Resumo. Toque numa foto para ver, escolher outra principal ou excluir.' : 'Adicione quantas fotos quiser. A primeira vira a principal (dá para trocar depois).'}</div>`;
  }

  function notesPane(p, now) {
    const notes = p.visitNotes || [];
    return html`<div class="pv-newnote">
        <textarea data-ref="newnote" rows="3" placeholder="Como foi? O que pedir, com quem foi, dicas para a próxima…"></textarea>
        <div class="pv-newnote-bar"><button type="button" class="btn plain sm" data-act="add-audio-note">${ic('mic', 'i xs')} Gravar áudio</button><button type="button" class="btn tinted sm" data-act="add-note">${ic('plus', 'i xs')} Salvar nota</button></div>
      </div>
      ${notes.length ? notes.map((n) => html`<div class="pv-note" data-note="${n.id}" role="button" tabindex="0">
          <div class="pv-note-date">${ic((n.audioIds || []).length ? 'mic' : 'note', 'i xxs')} ${stamp(n.createdAt, now)}${n.updatedAt && n.updatedAt - n.createdAt > 60e3 ? html`<span> · editada ${dayLabel(n.updatedAt, now).toLowerCase()}</span>` : ''}</div>
          ${n.text ? html`<div class="pv-note-text">${n.text}</div>` : ''}
          ${(n.audioIds || []).map((aid) => audioHTML(aid, n.audioDur))}
        </div>`) : html`<div class="pv-empty small">Nenhuma nota ainda. Escreva ou grave um áudio — cada nota guarda a data em que foi criada.</div>`}`;
  }

  // ---------- tela ----------

  const render = () => {
    const p = place();
    if (!p) { ctl.close(); return; }
    const now = Date.now();
    // o texto de uma nota sendo escrita sobrevive às atualizações da tela
    const ta = mainEl.querySelector('[data-ref="newnote"]');
    const draft = ta ? ta.value : '';
    const focused = !!ta && document.activeElement === ta;
    renderHero(p);
    const { stats } = placeVisits(state, id, now);
    const counts = { about: '', visits: stats.count || '', photos: placePhotoIds(p).length || '', notes: (p.visitNotes || []).length || '' };
    setHTML(mainEl, html`
      <div class="pd-actions">
        <button type="button" class="pd-act ${opinionOf(p) === 'like' ? 'on like' : ''}" data-act="like" aria-pressed="${opinionOf(p) === 'like' ? 'true' : 'false'}"><span class="pd-act-ic">${ic('thumbUp', 'i', opinionOf(p) === 'like')}</span><span>Gostei</span></button>
        <button type="button" class="pd-act ${p.disliked ? 'on dislike' : ''}" data-act="dislike" aria-pressed="${p.disliked ? 'true' : 'false'}"><span class="pd-act-ic">${ic('thumbDown', 'i', !!p.disliked)}</span><span>Não gostei</span></button>
        <button type="button" class="pd-act ${p.favorite ? 'on star' : ''}" data-act="fav" aria-pressed="${p.favorite ? 'true' : 'false'}"><span class="pd-act-ic">${ic('star', 'i', p.favorite)}</span><span>Favorito</span></button>
        <button type="button" class="pd-act ${p.isDate ? 'on heart' : ''}" data-act="date" aria-pressed="${p.isDate ? 'true' : 'false'}"><span class="pd-act-ic">${ic('heart', 'i', p.isDate)}</span><span>Date</span></button>
        <button type="button" class="pd-act ${p.visited ? 'on check' : ''}" data-act="visited" aria-pressed="${p.visited ? 'true' : 'false'}"><span class="pd-act-ic">${ic(p.visited ? 'checkCircleFill' : 'checkCircle', 'i')}</span><span>${p.visited ? 'Visitado' : 'Já fui'}</span></button>
        <button type="button" class="pd-act" data-act="visit"><span class="pd-act-ic">${ic('calendar', 'i')}</span><span>Agendar</span></button>
        <button type="button" class="pd-act" data-act="maps"><span class="pd-act-ic">${ic('map', 'i')}</span><span>Mapas</span></button>
      </div>
      ${stats.count ? html`<button type="button" class="pd-strip" data-tab="visits">
          <span><b>${stats.count}</b> ${stats.count === 1 ? 'visita' : 'visitas'}</span><i></i>
          <span><b>${dur(stats.totalMs)}</b> no total</span><i></i>
          <span>última <b>${ago(stats.daysSince) || '—'}</b></span>${ic('chevR', 'i xs muted')}
        </button>` : ''}
      <div class="pd-tabs-wrap" data-ref="tabs"><div class="seg2 pd-tabs" role="tablist">${TABS.map(([t, label]) => html`<button type="button" class="seg2-btn ${t === tab ? 'on' : ''}" data-tab="${t}" role="tab" aria-selected="${t === tab ? 'true' : 'false'}">${label}${counts[t] ? html` <small>${counts[t]}</small>` : ''}</button>`)}</div></div>
      <div class="pd-pane" data-pane="${tab}">${tab === 'about' ? aboutPane(p, now) : tab === 'visits' ? visitsPane(p, now) : tab === 'photos' ? photosPane(p) : notesPane(p, now)}</div>`);
    const ta2 = mainEl.querySelector('[data-ref="newnote"]');
    if (ta2 && draft) ta2.value = draft;
    if (ta2 && focused) ta2.focus({ preventScroll: true });
    if (tab === 'photos') loadThumbs(p);
    if (tab === 'notes') prepareAudios(mainEl);
    syncBar();
  };

  function loadThumbs(p) {
    for (const pid of placePhotoIds(p)) {
      if (thumbs.has(pid) || loading.has(pid)) continue;
      loading.add(pid);
      getPhotoThumb(pid).then((t) => {
        loading.delete(pid);
        if (!t) return;
        thumbs.set(pid, t);
        const ph = mainEl.querySelector(`.pv-ph[data-photo="${pid}"] .pv-ph-load`);
        if (ph) ph.outerHTML = `<img src="${t}" alt="" decoding="async">`;
      });
    }
  }

  /** troca de aba; se as abas estavam presas no topo, a aba nova começa logo abaixo delas */
  function showTab(t, { reveal = false } = {}) {
    if (!TABS.some(([x]) => x === t)) return;
    tab = t;
    const tabsEl = mainEl.querySelector('[data-ref="tabs"]');
    // abas já presas no topo (ou quase): a aba nova começa logo abaixo delas
    const near = tabsEl && tabsEl.getBoundingClientRect().top - body.getBoundingClientRect().top < BAR_H + 140;
    render();
    const tabs2 = mainEl.querySelector('[data-ref="tabs"]');
    if (tabs2 && near) body.scrollTop = Math.max(0, tabs2.offsetTop - BAR_H);
    else if (tabs2 && reveal) body.scrollTo({ top: Math.max(0, tabs2.offsetTop - BAR_H), behavior: 'smooth' }); // veio do resumo: mostra a aba
  }

  async function addFiles(files) {
    const list = [...files];
    if (!list.length) return;
    const ok = [];
    const failed = [];
    if (tab !== 'photos') showTab('photos');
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

  function openMaps(p) {
    const q = encodeURIComponent([p.name, placeArea(state, p)].filter(Boolean).join(', '));
    actionSheet({
      title: p.name,
      actions: [
        { label: 'Abrir no Apple Maps', icon: 'map', href: `https://maps.apple.com/?q=${q}` },
        { label: 'Abrir no Google Maps', icon: 'map', href: `https://www.google.com/maps/search/?api=1&query=${q}` },
      ],
    });
  }

  render();
  const unsub = subscribe(() => { if (!ctl.closed) render(); });
  ctl.result.then(unsub);

  body.addEventListener('change', async (e) => {
    if (e.target.dataset.ref === 'addfiles') {
      const files = [...(e.target.files || [])];
      e.target.value = '';
      await addFiles(files);
      return;
    }
    if (e.target.dataset.ref !== 'visitedDate' || !e.target.value) return;
    await setPlaceVisitedDate(id, atMinutes(e.target.value, 12 * 60));
    haptic();
  });
  ctl.el.addEventListener('click', async (e) => {
    const tb = e.target.closest('[data-tab]');
    if (tb) { showTab(tb.dataset.tab, { reveal: tb.classList.contains('pd-strip') }); return; }
    const key = e.target.closest('[data-key]')?.dataset.key;
    if (key) { openOccurrenceSheet(key); return; }
    const ph = e.target.closest('[data-photo]');
    if (ph) { openPhotoViewer(id, ph.dataset.photo); return; }
    const note = e.target.closest('[data-note]');
    if (note) { openNoteEditor(id, note.dataset.note); return; }
    const ev = e.target.closest('[data-event]');
    if (ev) { openEventForm({ id: ev.dataset.event }); return; }
    const act = e.target.closest('[data-act]')?.dataset.act;
    const p = place();
    if (!act || !p) return;
    if (act === 'close') ctl.close();
    if (act === 'edit') openPlaceForm({ id });
    if (act === 'fav') { await toggleFavorite('place', id); haptic(); }
    if (act === 'like') { await setOpinion('place', id, opinionOf(p) === 'like' ? null : 'like'); haptic(); }
    if (act === 'dislike') { await setOpinion('place', id, p.disliked ? null : 'dislike'); haptic(); }
    if (act === 'date') { await toggleDate('place', id); haptic(); }
    if (act === 'visited') { await setPlaceVisited(id, !p.visited); haptic(); }
    if (act === 'visit') openVisitForm({ prefill: { placeId: id } });
    if (act === 'event') openEventForm({ prefill: { placeId: id } });
    if (act === 'maps') openMaps(p);
    if (act === 'add-photos') body.querySelector('[data-ref="addfiles"]')?.click();
    if (act === 'add-audio-note') { // nota de áudio (o texto que estiver escrito vai junto)
      const a = await recordAudio({ title: 'Áudio da visita' });
      if (!a) return;
      const ta = mainEl.querySelector('[data-ref="newnote"]');
      const text = ta?.value.trim() || '';
      if (ta) ta.value = '';
      await addPlaceNote(id, text, a);
      haptic();
      return;
    }
    if (act === 'add-note') {
      const ta = mainEl.querySelector('[data-ref="newnote"]');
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

// ---------- ver as fotos (tela escura, desliza entre elas) ----------

function openPhotoViewer(placeId, photoId) {
  let cur = photoId;
  let sig = null;
  const fulls = new Map();
  const ctl = openSheet({ title: 'Foto', left: 'Fechar', className: 'viewer-sheet', body: html`<div class="pv2-track" data-ref="track"></div><div class="pv2-bar" data-ref="vbar"></div>` });
  const track = ctl.body.querySelector('[data-ref="track"]');
  const vbar = ctl.body.querySelector('[data-ref="vbar"]');
  const ids = () => placePhotoIds(state.places.find((x) => x.id === placeId));

  const load = (pid) => {
    if (fulls.has(pid)) return;
    fulls.set(pid, null);
    getPhoto(pid).then(async (full) => {
      const src = full || await getPhotoThumb(pid);
      fulls.set(pid, src);
      const img = track.querySelector(`[data-v="${pid}"] img`);
      if (img && src) img.src = src;
    });
  };
  const renderBar = () => {
    const p = state.places.find((x) => x.id === placeId);
    const list = ids();
    if (!p || !list.length) return;
    const i = Math.max(0, list.indexOf(cur));
    const isMain = mainPhotoId(p) === cur;
    ctl.setTitle(list.length > 1 ? `${i + 1} de ${list.length}` : 'Foto');
    setHTML(vbar, html`${isMain ? html`<span class="pv2-main">${ic('star', 'i sm', true)} Foto principal</span>`
      : html`<button type="button" class="pv2-btn" data-act="main">${ic('star', 'i sm')} Tornar principal</button>`}
      <button type="button" class="pv2-btn danger" data-act="delete" aria-label="Excluir foto">${ic('trash', 'i sm')}</button>`);
  };
  const render = () => {
    const p = state.places.find((x) => x.id === placeId);
    const list = ids();
    if (!p || !list.length) { ctl.close(); return; }
    if (!list.includes(cur)) cur = list[0];
    const s = list.join(',');
    if (s !== sig) {
      sig = s;
      setHTML(track, html`${list.map((pid) => html`<div class="pv2-slide" data-v="${pid}"><img alt="" decoding="async" draggable="false"></div>`)}`);
      for (const pid of list) { const src = fulls.get(pid); if (src) track.querySelector(`[data-v="${pid}"] img`).src = src; }
      track.scrollLeft = list.indexOf(cur) * track.clientWidth;
    }
    const i = list.indexOf(cur);
    for (const pid of [list[i], list[i + 1], list[i - 1]]) if (pid) load(pid);
    renderBar();
  };
  requestAnimationFrame(render);
  let raf = 0;
  track.addEventListener('scroll', () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const list = ids();
      const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
      if (list[i] && list[i] !== cur) {
        cur = list[i];
        for (const pid of [list[i], list[i + 1], list[i - 1]]) if (pid) load(pid);
        renderBar();
      }
    });
  }, { passive: true });
  const unsub = subscribe(() => { if (!ctl.closed) render(); });
  ctl.result.then(unsub);
  ctl.body.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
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
      ${(n.audioIds || []).length ? html`<div class="pv-edit-audio">${(n.audioIds || []).map((aid) => audioHTML(aid, n.audioDur))}</div>` : ''}
      <div class="form-group"><label class="cell top"><textarea name="text" rows="7" class="pv-edit" placeholder="${(n.audioIds || []).length ? 'Texto (opcional)' : ''}">${n.text}</textarea></label></div>
      <div class="group-foot">Criada ${dayLabel(n.createdAt, now).toLowerCase()} às ${fmtHM(n.createdAt)}${n.updatedAt && n.updatedAt - n.createdAt > 60e3 ? ` · editada ${dayLabel(n.updatedAt, now).toLowerCase()} às ${fmtHM(n.updatedAt)}` : ''}</div>
      <div class="form-group"><button type="button" class="cell danger center" data-act="delete">Excluir nota</button></div>
    </form>`,
    onRight: async (c) => {
      const ta = c.body.querySelector('textarea');
      const text = ta.value.trim();
      if (!text && !(n.audioIds || []).length) { shake(ta.closest('.cell')); toast('A nota está vazia', { icon: 'alert' }); return false; }
      if (text !== n.text) await updatePlaceNote(placeId, noteId, text);
      return true;
    },
  });
  prepareAudios(ctl.body);
  ctl.body.addEventListener('click', async (e) => {
    if (e.target.closest('[data-act]')?.dataset.act !== 'delete') return;
    const ok = await confirmDialog({ title: 'Excluir esta nota?', message: 'Esta ação não pode ser desfeita.', ok: 'Excluir', destructive: true });
    if (!ok) return;
    await deletePlaceNote(placeId, noteId);
    ctl.close();
  });
  return ctl.result;
}
