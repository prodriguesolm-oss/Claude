// Aba "Diário e Notas": notas organizadas em categorias criadas por você (Filosofia, Trabalho, Vida
// pessoal…), com fotos. Cada nota guarda quando foi criada e quando foi editada pela última vez.
// Ordem: por categoria (padrão), "Diário" (mês a mês, pela data em que foi criada), editadas
// recentemente ou A–Z. Categorias: ⚙ (ordem, nomes, excluir).
import { state, saveNote, deleteNote, setCatCollapsed, getPhoto, getPhotoThumb, newUndoStep } from '../store.js';
import { html, ic, openSheet, setHTML, confirmDialog, alertDialog } from '../ui.js';
import { createListView } from './listview.js';
import { viewHeader } from '../widgets.js';
import { catsOf, sortNotes, noteTitle, noteExcerpt } from '../tasks.js';
import { openCatManager, createCat } from '../cats.js';
import { processPhoto } from '../photo.js';
import { recordAudio, audioHTML, prepareAudios, pending as pendingAudio, fmtClip } from '../audio.js';
import { matchScore, haptic } from '../util.js';
import { MONTHS, dayLabel, fmtHM, fmtDayLong } from '../time.js';
import { isL2 } from '../layout.js';
import { flashRow } from '../l2-taskbar.js';

// ---------- Layout 2 (Prático) ----------
/** Categorias (ordem, nomes): no Layout 2 com o ícone de etiqueta (o de "controles" é dos Ajustes ⚙) */
const catsBtnL2 = () => html`<button type="button" class="icon-btn l2-ic l2-cats" data-act="cats" aria-label="Categorias (ordem, nomes)">${ic('tag', 'i sm')}</button>`;
/** duração total dos áudios de uma nota (ms) */
const audioMs = (n) => (n.audioIds || []).reduce((s, id) => s + (Number(n.audioDurs?.[id]) || 0), 0);

const SORTS = [
  ['cat', 'Por categoria (editadas recentemente primeiro)', 'Categorias'],
  ['diary', 'Diário: pela data em que foram criadas, mês a mês', 'Diário'],
  ['edited', 'Editadas recentemente (todas juntas)', 'Editadas'],
  ['title', 'Título (A–Z)', 'A–Z'],
];

const SUGGESTED = ['Diário', 'Filosofia', 'Trabalho', 'Vida pessoal'];

/** filtros: as categorias (as que você criou), "Sem categoria" e "Com fotos" */
function noteFacets() {
  const cats = catsOf(state, 'note');
  return [
    { id: 'cat', label: 'Categoria', mode: 'any', options: [...cats.map((c) => [c.id, c.name, (n) => n.catId === c.id]), ['none', 'Sem categoria', (n) => !n.catId || !cats.some((c) => c.id === n.catId)]] },
    { id: 'ph', label: 'Com fotos', mode: 'all', options: [['ph', 'Com fotos', (n) => (n.photoIds || []).length > 0]] },
  ];
}

/** "Hoje 14:32", "Ontem 09:10", "Sáb, 22 nov" */
const when = (t, now) => {
  const d = dayLabel(t, now);
  return d === 'Hoje' || d === 'Ontem' ? `${d} ${fmtHM(t)}` : d;
};

const wasEdited = (n) => n.updatedAt && n.updatedAt - n.createdAt > 60e3;

function noteCard(n, now, { showCat = false, by = 'edited' } = {}) {
  const ex = noteExcerpt(n);
  const cat = showCat && n.catId ? state.cats.find((c) => c.id === n.catId) : null;
  const nPh = (n.photoIds || []).length;
  const nAu = (n.audioIds || []).length;
  const stamp = by === 'created' || !wasEdited(n) ? `criada ${when(n.createdAt, now).toLowerCase()}` : `editada ${when(n.updatedAt, now).toLowerCase()}`;
  return html`<button type="button" class="ncard" data-act="open-note" data-id="${n.id}">
    <div class="ncard-main">
      <div class="ncard-title">${noteTitle(n)}</div>
      ${ex ? html`<div class="ncard-ex">${ex}</div>` : ''}
      <div class="ncard-meta">${cat ? html`<span class="badge info">${cat.name}</span>` : ''}<span>${stamp}</span>${nPh ? html`<span>${ic('image', 'i xxs')} ${nPh}</span>` : ''}${nAu ? (isL2() ? html`<span class="l2-ndur l2-num">${ic('mic', 'i xxs')} ${nAu > 1 ? `${nAu} · ` : ''}${fmtClip(audioMs(n))}</span>` : html`<span>${ic('mic', 'i xxs')} ${nAu}</span>`) : ''}</div>
    </div>
    ${n.thumb ? html`<img class="ncard-ph" src="${n.thumb}" alt="" loading="lazy" decoding="async">` : ''}
  </button>`;
}

export function createNotesView() {
  let view;
  const l2 = isL2();
  let lastSel = {}; // filtros ligados (para a nota de voz ir para a categoria filtrada)
  const emptyAll = () => html`<div class="empty">
      <div class="empty-ic">${ic('notebook', 'i xl')}</div>
      <div class="empty-title">Seu diário e suas notas</div>
      <div class="empty-text">Escreva ideias, reflexões, o que aconteceu no dia — com fotos, se quiser. Crie categorias para organizar, ou comece direto no <b>+</b>.</div>
      <div class="quick-cats">${SUGGESTED.map((n) => html`<button type="button" class="chip" data-act="quick-cat" data-name="${n}">${ic('plus', 'i xs')} ${n}</button>`)}</div>
      <button type="button" class="btn tinted sm" data-act="add">${ic('plus', 'i xs')} Escrever uma nota</button>
    </div>`;

  view = createListView({
    id: 'notes',
    title: 'Diário e Notas',
    placeholder: 'Buscar nas notas',
    get facets() { return noteFacets(); },
    facetItems: () => state.notes,
    sorts: SORTS,
    addLabel: 'Nova nota',
    onAdd: () => openNoteEditor({}),
    subtitle: (c) => (c && c.filtered && c.shown != null ? `${c.shown}` : `${state.notes.length || ''}`),
    titleRow: (c, { sortBtn }) => html`<div class="vh-row notes-head"><h1>Diário e Notas</h1><div class="vh-right">${sortBtn}${isL2() ? catsBtnL2() : html`<button type="button" class="icon-btn" data-act="cats" aria-label="Categorias (ordem, nomes)">${ic('sliders', 'i sm')}</button>`}</div></div>`,
    // Layout 2: botões extras do cabeçalho de 2 linhas (o de Categorias, à esquerda da 🔍), se o cabeçalho os pedir
    ...(l2 ? { l2Tools: () => catsBtnL2() } : {}),
    renderList: (c) => {
      if (l2) lastSel = c.sel || {};
      const now = Date.now();
      const cats = catsOf(state, 'note');
      if (!state.notes.length && !cats.length) { c.shown = null; return emptyAll(); }
      const list = state.notes.filter(c.pass).filter((n) => matchScore(c.q, n.title, n.body) > 0);
      c.shown = list.length;
      const found = c.filtered ? html`<div class="list-meta">${list.length ? `${list.length} ${list.length === 1 ? 'nota' : 'notas'}` : 'Nenhuma nota encontrada'}</div>` : '';
      if (c.sort === 'diary') {
        const by = new Map();
        for (const n of sortNotes(list, 'created')) {
          const d = new Date(n.createdAt);
          const k = `${d.getFullYear()}-${d.getMonth()}`;
          if (!by.has(k)) by.set(k, { d, notes: [] });
          by.get(k).notes.push(n);
        }
        return html`${found}${[...by.values()].map(({ d, notes }) => html`<div class="sec-h"><span>${MONTHS[d.getMonth()]} ${d.getFullYear()}</span><small>${notes.length}</small></div>
          <div class="ncards">${notes.map((n) => noteCard(n, now, { showCat: true, by: 'created' }))}</div>`)}`;
      }
      if (c.sort === 'edited' || c.sort === 'title') {
        return html`${found}<div class="ncards flat">${sortNotes(list, c.sort).map((n) => noteCard(n, now, { showCat: true }))}</div>`;
      }
      // por categoria (na ordem escolhida em ⚙), "Sem categoria" por último
      const known = new Set(cats.map((x) => x.id));
      const groups = [...cats.map((cat) => ({ cat, notes: list.filter((n) => n.catId === cat.id) })), { cat: null, notes: list.filter((n) => !n.catId || !known.has(n.catId)) }];
      const out = groups.map(({ cat, notes }) => {
        if (!cat && !notes.length) return '';
        if (c.filtered && !notes.length) return '';
        const collapsed = !!cat?.collapsed && !c.filtered;
        return html`<section class="tcat ${collapsed ? 'collapsed' : ''}">
          <div class="tcat-h">
            ${cat ? html`<button type="button" class="tcat-toggle" data-act="cat-toggle" data-id="${cat.id}" aria-expanded="${collapsed ? 'false' : 'true'}">${ic('chevDown', 'i sm tcat-chev')}<span class="tcat-name">${cat.name}</span><small>${notes.length || ''}</small></button>`
              : html`<div class="tcat-toggle static"><span class="tcat-name">Sem categoria</span><small>${notes.length}</small></div>`}
            <button type="button" class="tcat-add" data-act="note-add" data-id="${cat?.id || ''}" aria-label="Nova nota${cat ? ` em ${cat.name}` : ''}">${ic('plus', 'i sm')}</button>
          </div>
          ${collapsed ? '' : notes.length ? html`<div class="ncards">${sortNotes(notes, 'edited').map((n) => noteCard(n, now))}</div>`
            : html`<button type="button" class="tcat-empty solo" data-act="note-add" data-id="${cat?.id || ''}">${ic('plus', 'i xs')} Escrever a primeira nota</button>`}
        </section>`;
      });
      return out.some(Boolean) ? html`${found}${out}` : html`${found}<div class="note center">Nenhuma nota com esses filtros.</div>`;
    },
    onClick: (t) => {
      const { act, id } = t.dataset || {};
      switch (act) {
        case 'open-note': openNoteEditor({ id }); return true;
        case 'note-add': openNoteEditor({ catId: id || null }); return true;
        case 'cat-toggle': {
          const cat = state.cats.find((k) => k.id === id);
          if (cat) setCatCollapsed(id, !cat.collapsed);
          return true;
        }
        case 'cats': openCatManager('note'); return true;
        case 'quick-cat': createCat('note', t.dataset.name); haptic(); return true;
        case 'voice-note': if (l2) recordVoiceNote(); return true; // Layout 2: 🎙 ao lado do +
        default: return false;
      }
    },
  });

  /** a categoria filtrada, se for uma só (senão "Sem categoria") */
  const voiceCat = () => {
    const v = lastSel.cat || [];
    return v.length === 1 && catsOf(state, 'note').some((c) => c.id === v[0]) ? v[0] : null;
  };

  /**
   * Layout 2 — nota de voz em 2 toques: 🎙 abre o gravador já gravando; "Salvar" para e cria uma nota só com o
   * áudio ("Nota de voz"), que aparece no topo do grupo. "Cancelar" descarta (nada é criado). Chamado dentro do
   * toque no 🎙 (o microfone é pedido ali).
   */
  async function recordVoiceNote() {
    const clip = await recordAudio({ title: 'Nota de voz', right: 'Salvar', autoStart: true, recHint: 'Gravando… “Salvar” para e guarda a nota' });
    if (!clip) return;
    newUndoStep();
    const n = await saveNote({ title: 'Nota de voz', body: '', catId: voiceCat() }, { addAudios: [clip] });
    haptic();
    flashRow(`[data-view="notes"] .ncard[data-id="${n.id}"]`);
  }

  if (l2) {
    // 🎙 redondo à esquerda do +, na mesma altura; some e volta junto com o +
    const mount = view.mount;
    view.mount = (el) => {
      mount(el);
      el.insertAdjacentHTML('beforeend', String(html`<button type="button" class="l2-mic" data-act="voice-note" aria-label="Gravar nota de voz">${ic('mic', 'i')}</button>`));
      const mic = el.querySelector(':scope > .l2-mic');
      const fab = el.querySelector(':scope > .fab');
      const sync = () => {
        let off = !fab || !fab.isConnected || fab.hidden;
        if (!off) {
          const cs = getComputedStyle(fab);
          off = cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) < 0.05 || fab.getBoundingClientRect().top >= window.innerHeight;
        }
        mic.classList.toggle('l2-off', off);
      };
      if (fab) {
        new MutationObserver(sync).observe(fab, { attributes: true });
        fab.addEventListener('transitionend', sync);
      }
      sync();
    };
  }
  return view;
}

// ---------- escrever / editar uma nota ----------

/**
 * Editor da nota (tela quase inteira): título, categoria, texto e fotos.
 * Salvar grava; fechar deslizando também grava o que mudou (para não perder texto); Cancelar descarta.
 */
export function openNoteEditor({ id = null, catId = null } = {}) {
  const prev = id ? state.notes.find((n) => n.id === id) : null;
  if (id && !prev) return Promise.resolve();
  const cats = catsOf(state, 'note');
  let cat = prev ? (prev.catId && cats.some((c) => c.id === prev.catId) ? prev.catId : null) : catId;
  const addPhotos = []; // fotos novas (ainda não gravadas)
  const addAudios = []; // áudios novos: { tmp, data, mime, dur }
  const removeAudios = new Set(); // áudios tirados
  const removeIds = new Set(); // fotos tiradas
  const thumbs = new Map();
  let saved = false;
  let discarded = false;
  const now = Date.now();
  // Layout 2: 📷 e 🎙 fixos no começo da fileira de categorias (logo abaixo do título, à vista com o teclado aberto)
  const l2 = isL2();
  const catsRow = l2
    ? html`<div class="l2-nrow"><div class="l2-nmedia"><button type="button" class="l2-nmb" data-act="add-photo" aria-label="Pôr foto">${ic('camera', 'i sm')}</button><button type="button" class="l2-nmb mic" data-act="add-audio" aria-label="Gravar áudio">${ic('mic', 'i sm')}</button></div><div class="chips note-cats" data-ref="cats"></div></div>`
    : html`<div class="chips note-cats" data-ref="cats"></div>`;

  const ctl = openSheet({
    title: prev ? 'Nota' : 'Nova nota',
    left: 'Cancelar',
    right: 'Salvar',
    className: 'note-sheet',
    backdropClose: false,
    body: html`<form class="note-form" novalidate autocomplete="off">
      <input type="text" name="title" class="note-title-in" value="${prev?.title || ''}" placeholder="Título (opcional)" autocapitalize="sentences" enterkeyhint="next">
      ${catsRow}
      <textarea name="body" class="note-body" placeholder="Escreva aqui…" autocapitalize="sentences">${prev?.body || ''}</textarea>
      <input type="file" accept="image/*" multiple hidden data-ref="files">
      <div class="note-audios" data-ref="audios"></div>
      <div class="note-photos" data-ref="photos"></div>
      <div class="note-stamps">${prev ? html`Criada em ${fmtDayLong(prev.createdAt).toLowerCase()} às ${fmtHM(prev.createdAt)}${wasEdited(prev) ? html`<br>Editada ${when(prev.updatedAt, now).toLowerCase()}${dayLabel(prev.updatedAt, now) === 'Hoje' || dayLabel(prev.updatedAt, now) === 'Ontem' ? '' : ` às ${fmtHM(prev.updatedAt)}`}` : ''}` : 'A data de criação e a da última edição ficam guardadas.'}</div>
      ${prev ? html`<div class="form-group" style="margin-top:18px"><button type="button" class="cell danger center" data-act="delete">Excluir nota</button></div>` : ''}
    </form>`,
    onRight: async () => {
      const r = await save();
      return r === null ? false : r || true;
    },
    onClose: () => {
      // fechou deslizando (não por Salvar nem Cancelar): grava o que mudou para não perder o texto
      if (!saved && !discarded && changed()) save();
    },
  });

  const f = ctl.body.querySelector('form');
  const catsEl = ctl.body.querySelector('[data-ref="cats"]');
  const photosEl = ctl.body.querySelector('[data-ref="photos"]');
  const body = f.elements.body;

  const renderCats = () => {
    const list = catsOf(state, 'note');
    setHTML(catsEl, html`<button type="button" class="chip sm ${!cat ? 'on' : ''}" data-cat="">Sem categoria</button>${list.map((c) => html`<button type="button" class="chip sm ${cat === c.id ? 'on' : ''}" data-cat="${c.id}">${c.name}</button>`)}<button type="button" class="chip sm add" data-act="new-cat">${ic('plus', 'i xs')} Categoria</button>`);
  };
  const keptIds = () => (prev?.photoIds || []).filter((x) => !removeIds.has(x));
  const audiosEl = ctl.body.querySelector('[data-ref="audios"]');
  const renderAudios = () => {
    const kept = (prev?.audioIds || []).filter((x) => !removeAudios.has(x));
    setHTML(audiosEl, html`${kept.map((aid) => audioHTML(aid, prev?.audioDurs?.[aid], { removable: true }))}${addAudios.map((a) => audioHTML(a.tmp, a.dur, { removable: true }))}`);
    prepareAudios(audiosEl);
  };
  const renderPhotos = () => {
    setHTML(photosEl, html`${keptIds().map((pid) => html`<div class="note-ph" data-pid="${pid}">${thumbs.get(pid) ? html`<img src="${thumbs.get(pid)}" alt="">` : html`<span class="pv-ph-load"></span>`}<button type="button" class="note-ph-x" data-act="rm-photo" data-pid="${pid}" aria-label="Tirar foto">${ic('x', 'i xs')}</button></div>`)}
      ${addPhotos.map((ph, i) => html`<div class="note-ph" data-new="${i}"><img src="${ph.thumb}" alt=""><button type="button" class="note-ph-x" data-act="rm-new" data-i="${i}" aria-label="Tirar foto">${ic('x', 'i xs')}</button></div>`)}
      ${l2 ? '' : html`<button type="button" class="note-ph-add" data-act="add-photo">${ic('camera', 'i')}<span>Foto</span></button>
      <button type="button" class="note-ph-add" data-act="add-audio">${ic('mic', 'i')}<span>Áudio</span></button>`}`);
    for (const pid of keptIds()) {
      if (thumbs.has(pid)) continue;
      thumbs.set(pid, null);
      getPhotoThumb(pid).then((t) => {
        thumbs.set(pid, t);
        const ph = photosEl.querySelector(`[data-pid="${pid}"] .pv-ph-load`);
        if (ph && t) ph.outerHTML = String(html`<img src="${t}" alt="">`); // (escapado: o valor vem do banco/backup)
      });
    }
  };
  const grow = () => { body.style.height = 'auto'; body.style.height = `${Math.max(220, body.scrollHeight + 2)}px`; };
  const changed = () => {
    const title = f.elements.title.value.trim();
    const text = body.value.replace(/\s+$/, '');
    if (!prev) return !!(title || text.trim() || addPhotos.length || addAudios.length);
    return title !== (prev.title || '') || text !== (prev.body || '').replace(/\s+$/, '') || (cat || null) !== (prev.catId || null) || addPhotos.length > 0 || removeIds.size > 0 || addAudios.length > 0 || removeAudios.size > 0;
  };

  /** grava; devolve a nota, ou null se não havia o que gravar (nota nova vazia) */
  async function save() {
    if (saved) return undefined;
    const title = f.elements.title.value.trim();
    const text = body.value.replace(/\s+$/, '');
    if (!prev && !title && !text.trim() && !addPhotos.length && !addAudios.length) { saved = true; return undefined; } // nada escrito: não cria nota vazia
    if (prev && !changed()) { saved = true; return prev; }
    saved = true;
    return saveNote({ id: prev?.id, title, body: text, catId: cat || null }, { addPhotos, removePhotoIds: [...removeIds], addAudios: addAudios.map(({ data, mime, dur }) => ({ data, mime, dur })), removeAudioIds: [...removeAudios] });
  }

  renderCats();
  renderPhotos();
  renderAudios();
  requestAnimationFrame(grow);
  if (!prev) setTimeout(() => body.focus(), 380);
  body.addEventListener('input', grow);

  // Cancelar com alterações: pergunta antes de descartar
  ctl.wrap.addEventListener('click', async (e) => {
    if (!e.target.closest('[data-sheet="left"]')) return;
    if (!changed()) { discarded = true; return; }
    e.stopPropagation();
    const ok = await confirmDialog({ title: 'Descartar alterações?', message: 'O que você escreveu desde a última vez que salvou será perdido.', ok: 'Descartar', destructive: true });
    if (ok) { discarded = true; ctl.close(); }
  }, true);

  ctl.body.querySelector('[data-ref="files"]').addEventListener('change', async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    const failed = [];
    for (const file of files) {
      try { addPhotos.push(await processPhoto(file)); } catch (err) { failed.push(err.message); }
    }
    renderPhotos();
    if (failed.length) alertDialog({ title: 'Foto não carregada', message: failed[0] });
  });

  ctl.body.addEventListener('click', async (e) => {
    const chip = e.target.closest('[data-cat]');
    if (chip) { cat = chip.dataset.cat || null; renderCats(); return; }
    const b = e.target.closest('[data-act]');
    if (!b) {
      const ph = e.target.closest('.note-ph');
      if (ph) openNotePhoto(ph);
      return;
    }
    const act = b.dataset.act;
    if (act === 'add-photo') ctl.body.querySelector('[data-ref="files"]').click();
    if (act === 'add-audio') {
      // Layout 2: o gravador já abre gravando ("Usar" para e põe o áudio na nota)
      const a = await recordAudio(l2 ? { title: 'Áudio na nota', autoStart: true, recHint: 'Gravando… “Usar” para e põe na nota' } : { title: 'Áudio na nota' });
      if (a) { const tmp = `new-${Date.now()}`; pendingAudio.set(tmp, a); addAudios.push({ tmp, ...a }); renderAudios(); }
    }
    if (act === 'aud-rm') {
      const id = b.dataset.id;
      const i = addAudios.findIndex((x) => x.tmp === id);
      if (i >= 0) addAudios.splice(i, 1); else removeAudios.add(id);
      renderAudios();
    }
    if (act === 'rm-photo') { removeIds.add(b.dataset.pid); renderPhotos(); }
    if (act === 'rm-new') { addPhotos.splice(Number(b.dataset.i), 1); renderPhotos(); }
    if (act === 'new-cat') {
      const c = await promptCatName();
      if (c) { cat = c.id; renderCats(); }
    }
    if (act === 'delete' && prev) {
      const ok = await confirmDialog({ title: 'Excluir esta nota?', message: (prev.photoIds || []).length ? 'As fotos dela também saem. Esta ação não pode ser desfeita.' : 'Esta ação não pode ser desfeita.', ok: 'Excluir', destructive: true });
      if (!ok) return;
      discarded = true;
      await deleteNote(prev.id);
      ctl.close();
    }
  });

  async function openNotePhoto(el) {
    const src = el.dataset.pid ? await getPhoto(el.dataset.pid) : addPhotos[Number(el.dataset.new)]?.full;
    if (!src) return;
    openSheet({ title: 'Foto', left: 'Fechar', className: 'photo-sheet', body: html`<div class="pv-viewer"><img src="${src}" alt=""></div>` });
  }

  return ctl.result;
}

/** pede o nome de uma categoria nova de Notas (folha pequena) */
function promptCatName() {
  return new Promise((resolve) => {
    let out = null;
    const ctl = openSheet({
      title: 'Nova categoria',
      right: 'Criar',
      body: html`<form class="form" novalidate autocomplete="off"><div class="form-group"><label class="cell"><span class="lbl">Nome</span><input type="text" name="name" placeholder="Ex.: Filosofia" autocapitalize="sentences" enterkeyhint="done"></label></div></form>`,
      onRight: async (c) => {
        const nm = c.body.querySelector('input[name=name]').value.trim();
        if (!nm) return false;
        out = await createCat('note', nm);
        return out;
      },
      onClose: () => resolve(out),
    });
    setTimeout(() => ctl.body.querySelector('input[name=name]')?.focus(), 350);
    ctl.body.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ctl.wrap.querySelector('[data-sheet="right"]').click(); } });
  });
}
