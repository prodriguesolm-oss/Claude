// Estado do app + todas as ações que alteram dados.
// Regra de ouro: grava no IndexedDB primeiro; só depois atualiza a memória e a tela.
// Uma cópia de segurança (sem fotos) também fica no localStorage para recuperação.

import * as db from './db.js';
import { sweep, applyMove, historyFor, historyId, optGroups, optMembers, occByKey, inHistory, ruleOf, sameRule, startedBefore } from './schedule.js';
import { sameNameCommitments } from './summary.js';
import { placeArea } from './places.js';
import { uid, norm } from './util.js';
import { thumbFromDataURL } from './photo.js';
import { doneChanges, subtasksOf } from './tasks.js';

export const DEFAULT_SETTINGS = {
  // 'ask' (pergunta, com prévia de cada opção) | 'cascade' (adiar o que vem depois, no mesmo dia)
  // | 'trim' (só encurtar o vizinho) | 'push-new' | 'overlap'  ('push-existing' = nome antigo de 'cascade')
  conflictPolicy: 'ask',
  installHintDismissed: false,
  lastBackupAt: null, // data do último "Exportar backup"
  backupSnoozeUntil: 0, // lembrete de backup adiado até
  // notificações
  pushServer: '', // endereço do servidor (Cloudflare Worker)
  pushEnabled: false,
  pushDevice: '', // código aleatório deste aparelho no servidor
  defaultRemind: 60, // antecedência padrão (min) ao ligar a notificação de um item
};

// regions: regiões e sub-regiões · cats: categorias do To do e das Notas · tasks: To do · notes: Notas
const COLLECTIONS = ['places', 'events', 'visits', 'commitments', 'history', 'items', 'regions', 'cats', 'tasks', 'notes'];
const MIRROR_KEY = 'agentonator.mirror.v1';

export const state = {
  places: [], events: [], visits: [], commitments: [], history: [], items: [],
  regions: [], cats: [], tasks: [], notes: [],
  settings: { ...DEFAULT_SETTINGS },
  lastSweep: 0,
  persisted: null,
  restoredFromMirror: false,
};

const photoCache = new Map();
const listeners = new Set();

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit() {
  for (const fn of [...listeners]) {
    try { fn(); } catch (e) { console.error(e); }
  }
}

const put = (store, value) => ({ type: 'put', store, value });
const del = (store, key) => ({ type: 'delete', store, key });

function applyOp(op) {
  if (op.store === 'meta') {
    if (op.type !== 'put') return;
    if (op.value.key === 'settings') state.settings = { ...DEFAULT_SETTINGS, ...op.value.value };
    if (op.value.key === 'lastSweep') state.lastSweep = op.value.value;
    return;
  }
  if (op.store === 'photos') {
    if (op.type === 'put') photoCache.set(op.value.id, op.value.full);
    else photoCache.delete(op.key);
    return;
  }
  const arr = state[op.store];
  if (op.type === 'put') {
    const i = arr.findIndex((x) => x.id === op.value.id);
    if (i >= 0) arr[i] = op.value; else arr.push(op.value);
  } else if (op.type === 'delete') {
    const i = arr.findIndex((x) => x.id === op.key);
    if (i >= 0) arr.splice(i, 1);
  }
}

function writeMirror() {
  try {
    const snap = {
      v: 1, savedAt: Date.now(),
      places: state.places.map(({ thumb, ...p }) => p),
      events: state.events, visits: state.visits, commitments: state.commitments,
      history: state.history, items: state.items, settings: state.settings, lastSweep: state.lastSweep,
      regions: state.regions, cats: state.cats, tasks: state.tasks, notes: state.notes.map(({ thumb, ...n }) => n),
    };
    localStorage.setItem(MIRROR_KEY, JSON.stringify(snap));
  } catch { /* cota cheia: o IndexedDB continua sendo a fonte principal */ }
}

let persistAskedThisSession = false;

// ---------- desfazer / refazer ----------
// Toda gravação de dados é registrada automaticamente. Gravações feitas em sequência imediata
// (uma ação que mexe em vários itens + a conclusão automática que ela dispara) viram um passo só;
// um novo gesto na agenda sempre começa um passo novo (newUndoStep).
const UNDOABLE = new Set(['places', 'events', 'visits', 'commitments', 'items', 'history', 'photos', 'regions', 'cats', 'tasks', 'notes']);
const GROUP_MS = 400;
const MAX_STEPS = 40;
const undoStack = [];
const redoStack = [];
let openGroup = null;
const undoListeners = new Set();
export function onUndoChange(fn) { undoListeners.add(fn); return () => undoListeners.delete(fn); }
export const canUndo = () => undoStack.length > 0;
export const canRedo = () => redoStack.length > 0;
/** o passo que está no topo do ↶ (só leitura: o ✓ de Afazeres do Layout 2 confere se o passo dele ainda é o último) */
export const undoTop = () => undoStack[undoStack.length - 1] || null;
function notifyUndo() { for (const fn of [...undoListeners]) { try { fn(); } catch (e) { console.error(e); } } }
/** o próximo registro começa um passo novo de desfazer (chamado no início de cada gesto) */
export function newUndoStep() { openGroup = null; }
function resetUndo() { undoStack.length = 0; redoStack.length = 0; openGroup = null; notifyUndo(); }
const recKey = (store, id) => `${store}\u0000${id}`;
const opId = (op) => (op.type === 'put' ? op.value.id : op.key);

async function captureBefore(ops) {
  const out = new Map();
  for (const op of ops) {
    if (!UNDOABLE.has(op.store) || op.type === 'clear') continue;
    const id = opId(op);
    const k = recKey(op.store, id);
    if (out.has(k)) continue;
    let before = null;
    if (op.store === 'photos') { // o registro inteiro (foto, miniatura, de qual local/nota) para o desfazer devolver igual
      const rec = await db.get('photos', id);
      before = rec || (photoCache.has(id) ? { id, full: photoCache.get(id) } : null);
    } else {
      before = state[op.store].find((x) => x.id === id) || null;
    }
    out.set(k, before);
  }
  return out;
}

function recordStep(ops, befores) {
  const now = Date.now();
  if (!openGroup || now - openGroup.t > GROUP_MS) {
    openGroup = { map: new Map(), t: now };
    undoStack.push(openGroup);
    if (undoStack.length > MAX_STEPS) undoStack.shift();
  }
  openGroup.t = now;
  redoStack.length = 0;
  for (const op of ops) {
    if (!UNDOABLE.has(op.store) || op.type === 'clear') continue;
    const id = opId(op);
    const k = recKey(op.store, id);
    if (!openGroup.map.has(k)) openGroup.map.set(k, { store: op.store, id, before: befores.get(k) ?? null });
    openGroup.map.get(k).after = op.type === 'put' ? op.value : null;
  }
  notifyUndo();
}

/** nome curto do que um passo mudou (para o aviso "Desfeito: …") */
function describeStep(g) {
  const names = [];
  for (const { store, before, after } of g.map.values()) {
    const r = after || before;
    if (!r) continue;
    let n = null;
    if (store === 'events' || store === 'commitments' || store === 'places') n = r.name;
    else if (store === 'items') n = r.title;
    else if (store === 'visits') n = state.places.find((p) => p.id === r.placeId)?.name || 'Visita';
    if (n && !names.includes(n)) names.push(n);
  }
  if (!names.length) return '';
  return names.length === 1 ? names[0] : `${names[0]} e mais ${names.length - 1}`;
}

let undoBusy = false;
async function replay(from, to, pick) {
  if (undoBusy || !from.length) return null;
  undoBusy = true;
  const g = from.pop();
  try {
    openGroup = null;
    const ops = [...g.map.values()].map((x) => (pick(x) ? put(x.store, pick(x)) : del(x.store, x.id)));
    await commit(ops, { record: false });
    to.push(g);
    return describeStep(g) || 'alteração';
  } catch (e) {
    from.push(g);
    throw e;
  } finally {
    undoBusy = false;
    notifyUndo();
  }
}
/** volta o último passo. Retorna o nome do que mudou (ou null se não havia nada) */
export const undo = () => replay(undoStack, redoStack, (x) => x.before);
/** refaz o passo desfeito */
export const redo = () => replay(redoStack, undoStack, (x) => x.after);

/**
 * record: true = registra para desfazer; 'attach' = só se juntar a uma ação do usuário recém-feita
 * (ex.: a conclusão automática disparada por ela); false = não registra.
 */
async function commit(ops, { silent = false, record = true } = {}) {
  if (!ops.length) return;
  if (ops.some((o) => o.type === 'clear')) { resetUndo(); record = false; }
  const rec = record === true || (record === 'attach' && openGroup && Date.now() - openGroup.t <= GROUP_MS);
  const undoable = rec && ops.some((o) => UNDOABLE.has(o.store));
  const befores = undoable ? await captureBefore(ops) : null;
  await db.tx(ops); // lança erro se não gravou -> nada muda na tela
  for (const op of ops) applyOp(op);
  if (undoable) recordStep(ops, befores);
  writeMirror();
  if (!silent) {
    emit();
    // reforça o pedido de "não apagar meus dados" ao iOS depois de uma gravação feita pelo usuário
    if (state.persisted !== true && !persistAskedThisSession) {
      persistAskedThisSession = true;
      db.requestPersist().then((p) => { state.persisted = p; });
    }
  }
}

// ---------- inicialização ----------

export async function init() {
  const data = await db.loadAll();
  for (const c of COLLECTIONS) state[c] = data[c] || [];
  for (const m of data.meta || []) applyOp(put('meta', m));

  const empty = COLLECTIONS.every((c) => !state[c].length);
  if (empty) {
    // IndexedDB vazio mas existe cópia de segurança? Restaura.
    try {
      const snap = JSON.parse(localStorage.getItem(MIRROR_KEY) || 'null');
      const has = snap && COLLECTIONS.some((c) => (snap[c] || []).length);
      if (has) {
        const ops = [];
        for (const c of COLLECTIONS) for (const v of snap[c] || []) ops.push(put(c, v));
        if (snap.settings) ops.push(put('meta', { key: 'settings', value: snap.settings }));
        if (snap.lastSweep) ops.push(put('meta', { key: 'lastSweep', value: snap.lastSweep }));
        await commit(ops, { silent: true, record: false });
        state.restoredFromMirror = true;
      }
    } catch (e) { console.warn('mirror', e); }
  }

  // Padrão de conflitos: perguntar, mostrando a prévia de cada opção. Aplica uma única vez a quem já usava o app.
  const rawSettings = (data.meta || []).find((m) => m.key === 'settings')?.value;
  if (!rawSettings || (rawSettings.policyRev || 0) < 3) {
    await commit([put('meta', { key: 'settings', value: { ...state.settings, conflictPolicy: 'ask', policyRev: 3 } })], { silent: true, record: false });
  }

  if (!state.lastSweep) await commit([put('meta', { key: 'lastSweep', value: Date.now() })], { silent: true, record: false });
  // o Histórico guarda só locais e eventos (compromissos saíram na versão 10, horários avulsos na 11)
  const notHist = state.history.filter((h) => !inHistory(h.kind));
  if (notHist.length) await commit(notHist.map((h) => del('history', h.id)), { silent: true, record: false });
  await migratePlaces();
  await migrateLikes();
  await runSweep();
  db.requestPersist().then((p) => { state.persisted = p; });
}

/**
 * Versão 18 (só muda o que precisa, pode rodar de novo sem efeito):
 * - o antigo "Endereço" vira "Observações" (nada se perde e continua entrando na busca);
 * - a foto que o local já tinha vira a foto principal da galeria.
 */
/**
 * Versão 22 (uma vez só): os favoritos de até agora eram, na prática, "gostei" — viram 👍 Gostei e saem
 * de Favoritos. Depois disso, favorito volta a ser algo além de "gostei" (e marca o Gostei junto).
 */
async function migrateLikes() {
  if (state.settings.likesFromFavorites) return;
  const now = Date.now();
  const ops = [];
  for (const store of ['places', 'events']) {
    for (const x of state[store]) if (x.favorite) ops.push(put(store, { ...x, favorite: false, liked: true, disliked: false, updatedAt: now }));
  }
  ops.push(put('meta', { key: 'settings', value: { ...state.settings, likesFromFavorites: true } }));
  await commit(ops, { silent: true, record: false });
}

/** regras das marcas de locais e eventos: ★ favorito também é 👍 gostei; 👎 não gostei tira ★ e 👍 */
export function normalizeOpinion(x) {
  if (x.favorite) { x.liked = true; x.disliked = false; }
  if (x.disliked) { x.liked = false; x.favorite = false; }
  return x;
}

async function migratePlaces() {
  const ops = [];
  for (const p of state.places) {
    let next = null;
    if (p.address && !p.notes) next = { ...p, notes: p.address, address: '' };
    if (p.hasPhoto && !p.photoIds) next = { ...(next || p), photoIds: [p.id], mainPhotoId: p.id };
    if (next) ops.push(put('places', next));
  }
  if (ops.length) await commit(ops, { silent: true, record: false });
}

let sweeping = false;
/** marca como feito tudo que já passou e registra no histórico */
export async function runSweep() {
  if (sweeping) return;
  sweeping = true;
  try {
    const now = Date.now();
    const r = sweep(state, now, state.lastSweep);
    const ops = [
      ...r.events.map((v) => put('events', v)),
      ...r.visits.map((v) => put('visits', v)),
      ...r.items.map((v) => put('items', v)),
      ...r.places.map((v) => put('places', v)),
      ...r.history.filter((h) => !state.history.some((x) => x.id === h.id)).map((v) => put('history', v)),
    ];
    const changed = ops.length > 0;
    ops.push(put('meta', { key: 'lastSweep', value: now }));
    await commit(ops, { silent: !changed, record: 'attach' });
  } finally {
    sweeping = false;
  }
}

// ---------- fotos ----------

/** foto em tamanho cheio pelo id (a foto que um local já tinha antes da galeria tem o id do próprio local) */
export async function getPhoto(id) {
  if (!id) return null;
  if (photoCache.has(id)) return photoCache.get(id);
  const rec = await db.get('photos', id);
  const full = rec?.full || null;
  if (full) photoCache.set(id, full);
  return full;
}

/** miniatura de uma foto (as antigas não têm: é gerada a partir da foto cheia) */
export async function getPhotoThumb(id) {
  const rec = id ? await db.get('photos', id) : null;
  if (!rec) return null;
  if (rec.thumb) return rec.thumb;
  try { return await thumbFromDataURL(rec.full); } catch { return rec.full; }
}

/** ids das fotos de um local, na ordem da galeria */
export const placePhotoIds = (p) => (p?.photoIds ? [...p.photoIds] : p?.hasPhoto ? [p.id] : []);
export const mainPhotoId = (p) => (p?.hasPhoto ? p.mainPhotoId || placePhotoIds(p)[0] || p.id : null);

/** junta fotos à galeria de um local (a primeira vira a principal se ainda não houver) */
export async function addPlacePhotos(placeId, photos) {
  const p = findPlace(placeId);
  if (!p || !photos.length) return;
  const now = Date.now();
  const ids = placePhotoIds(p);
  const ops = [];
  for (const ph of photos) {
    const id = uid();
    ids.push(id);
    ops.push(put('photos', { id, placeId, full: ph.full, thumb: ph.thumb, createdAt: now }));
  }
  const next = { ...p, photoIds: ids, updatedAt: now };
  if (!p.hasPhoto) Object.assign(next, { hasPhoto: true, mainPhotoId: ids[ids.length - photos.length], thumb: photos[0].thumb });
  ops.push(put('places', next));
  await commit(ops);
}

/** escolhe a foto principal (a usada em todas as outras telas) */
export async function setMainPhoto(placeId, photoId) {
  const p = findPlace(placeId);
  if (!p) return;
  const thumb = await getPhotoThumb(photoId);
  await commit([put('places', { ...p, hasPhoto: true, mainPhotoId: photoId, thumb, photoIds: placePhotoIds(p), updatedAt: Date.now() })]);
}

export async function deletePlacePhoto(placeId, photoId) {
  const p = findPlace(placeId);
  if (!p) return;
  const ids = placePhotoIds(p).filter((x) => x !== photoId);
  const wasMain = mainPhotoId(p) === photoId;
  const nextMain = wasMain ? ids[0] || null : mainPhotoId(p);
  const next = { ...p, photoIds: ids, mainPhotoId: nextMain, hasPhoto: !!nextMain, updatedAt: Date.now() };
  if (wasMain) next.thumb = nextMain ? await getPhotoThumb(nextMain) : null;
  await commit([del('photos', photoId), put('places', next)]);
}

// ---------- locais ----------

const findPlace = (id) => state.places.find((p) => p.id === id);

/** photo: undefined = mantém, null = remove, {full, thumb} = substitui */
export async function savePlace(input, photo) {
  const now = Date.now();
  const prev = input.id ? findPlace(input.id) : null;
  const place = {
    favorite: false, visited: false, visitedAt: null, visitedVia: null, category: null, thumb: null, hasPhoto: false,
    ...prev, ...input,
    id: prev?.id || input.id || uid(),
    createdAt: prev?.createdAt || now, updatedAt: now,
  };
  normalizeOpinion(place);
  const ops = [];
  if (photo === null) { // tira a foto principal (a próxima da galeria, se houver, passa a ser a principal)
    const main = mainPhotoId(prev || place);
    const ids = placePhotoIds(prev || place).filter((x) => x !== main);
    if (main) ops.push(del('photos', main));
    place.photoIds = ids;
    place.mainPhotoId = ids[0] || null;
    place.hasPhoto = !!ids[0];
    place.thumb = ids[0] ? await getPhotoThumb(ids[0]) : null;
  } else if (photo) { // foto nova: entra na galeria como a principal
    const pid = uid();
    ops.push(put('photos', { id: pid, placeId: place.id, full: photo.full, thumb: photo.thumb, createdAt: now }));
    place.photoIds = [pid, ...placePhotoIds(prev || {})];
    place.mainPhotoId = pid;
    place.thumb = photo.thumb;
    place.hasPhoto = true;
  }
  ops.push(put('places', place));
  await commit(ops);
  return place;
}

// ---------- notas de visita (dentro do local) ----------

/** audio (opcional): { data, mime, dur } — a nota pode ser só o áudio */
export async function addPlaceNote(placeId, text, audio = null) {
  const p = findPlace(placeId);
  const t = String(text || '').trim();
  if (!p || (!t && !audio)) return null;
  const now = Date.now();
  const ops = [];
  const note = { id: uid(), text: t, createdAt: now, updatedAt: now };
  if (audio) {
    const aid = uid();
    ops.push(put('photos', { id: aid, placeId, kind: 'audio', audio: audio.data, mime: audio.mime, dur: audio.dur, createdAt: now }));
    note.audioIds = [aid];
    note.audioDur = audio.dur;
  }
  ops.push(put('places', { ...p, visitNotes: [note, ...(p.visitNotes || [])], updatedAt: now }));
  await commit(ops);
  return note;
}

/** áudio gravado (data URL) pelo id */
export async function getAudio(id) {
  const rec = id ? await db.get('photos', id) : null;
  return rec?.audio || null;
}

export async function updatePlaceNote(placeId, noteId, text) {
  const p = findPlace(placeId);
  const t = String(text || '').trim();
  const has = (p?.visitNotes || []).find((n) => n.id === noteId);
  if (!p || !has || (!t && !(has.audioIds || []).length)) return; // nota só com áudio pode ficar sem texto
  const now = Date.now();
  await commit([put('places', { ...p, visitNotes: (p.visitNotes || []).map((n) => (n.id === noteId ? { ...n, text: t, updatedAt: now } : n)), updatedAt: now })]);
}

export async function deletePlaceNote(placeId, noteId) {
  const p = findPlace(placeId);
  if (!p) return;
  const n = (p.visitNotes || []).find((x) => x.id === noteId);
  await commit([...(n?.audioIds || []).map((aid) => del('photos', aid)), put('places', { ...p, visitNotes: (p.visitNotes || []).filter((x) => x.id !== noteId), updatedAt: Date.now() })]);
}

// ---------- regiões e sub-regiões ----------

/** input: { id?, name, kind: 'region' | 'sub', regionIds? (sub: ao menos uma) } */
export async function saveRegion(input) {
  const now = Date.now();
  const prev = input.id ? state.regions.find((r) => r.id === input.id) : null;
  const r = { ...prev, ...input, name: String(input.name ?? prev?.name ?? '').trim(), id: prev?.id || input.id || uid(), createdAt: prev?.createdAt || now, updatedAt: now };
  if (r.kind === 'sub') r.regionIds = [...new Set(r.regionIds || [])];
  else delete r.regionIds;
  await commit([put('regions', r)]);
  return r;
}

/**
 * Exclui uma região ou sub-região: some do cadastro de todos os locais que a usavam (o resto do local
 * fica igual). Excluindo uma região, ela também sai das sub-regiões ligadas a ela.
 */
export async function deleteRegion(id) {
  const r = state.regions.find((x) => x.id === id);
  if (!r) return;
  const now = Date.now();
  const field = r.kind === 'sub' ? 'subRegionId' : 'regionId';
  const ops = [del('regions', id)];
  for (const p of state.places) if (p[field] === id) ops.push(put('places', { ...p, [field]: null, updatedAt: now }));
  if (r.kind === 'region') {
    for (const s of state.regions) {
      if (s.kind === 'sub' && (s.regionIds || []).includes(id)) ops.push(put('regions', { ...s, regionIds: s.regionIds.filter((x) => x !== id), updatedAt: now }));
    }
  }
  await commit(ops);
}

// ---------- categorias (To do e Notas) ----------

/** input: { id?, scope: 'task' | 'note', name, order? } */
export async function saveCat(input) {
  const now = Date.now();
  const prev = input.id ? state.cats.find((c) => c.id === input.id) : null;
  const scope = input.scope || prev?.scope;
  const order = input.order ?? prev?.order ?? Math.max(-1, ...state.cats.filter((c) => c.scope === scope).map((c) => c.order ?? 0)) + 1;
  const c = { ...prev, ...input, scope, order, name: String(input.name ?? prev?.name ?? '').trim(), id: prev?.id || input.id || uid(), createdAt: prev?.createdAt || now, updatedAt: now };
  await commit([put('cats', c)]);
  return c;
}

/** ids na nova ordem (um passo só no desfazer) */
export async function reorderCats(ids) {
  const now = Date.now();
  const ops = [];
  ids.forEach((id, i) => {
    const c = state.cats.find((x) => x.id === id);
    if (c && c.order !== i) ops.push(put('cats', { ...c, order: i, updatedAt: now }));
  });
  if (ops.length) await commit(ops);
}

/** recolher/abrir uma categoria na tela (só aparência: não entra no desfazer) */
export async function setCatCollapsed(id, collapsed) {
  const c = state.cats.find((x) => x.id === id);
  if (!c || !!c.collapsed === !!collapsed) return;
  await commit([put('cats', { ...c, collapsed: !!collapsed })], { record: false });
}

/**
 * Exclui uma categoria. To do: as tarefas dela também saem. Notas: as notas ficam, "sem categoria".
 */
export async function deleteCat(id) {
  const c = state.cats.find((x) => x.id === id);
  if (!c) return;
  const now = Date.now();
  const ops = [del('cats', id)];
  if (c.scope === 'task') for (const t of state.tasks) if (t.catId === id) ops.push(del('tasks', t.id));
  if (c.scope === 'note') for (const n of state.notes) if (n.catId === id) ops.push(put('notes', { ...n, catId: null, updatedAt: n.updatedAt || now }));
  await commit(ops);
}

// ---------- To do ----------

/** input: { id?, catId, title, notes?, due? ('AAAA-MM-DD' ou null), favorite? } */
export async function saveTask(input) {
  const now = Date.now();
  const prev = input.id ? state.tasks.find((t) => t.id === input.id) : null;
  const t = {
    done: false, doneAt: null, favorite: false, notes: '', due: null,
    ...prev, ...input,
    title: String(input.title ?? prev?.title ?? '').trim(),
    id: prev?.id || input.id || uid(), createdAt: prev?.createdAt || now, updatedAt: now,
  };
  const ops = [put('tasks', t)];
  // trocou a tarefa de categoria: as subtarefas vão junto
  if (prev && prev.catId !== t.catId) for (const s of subtasksOf(state, t.id)) ops.push(put('tasks', { ...s, catId: t.catId, updatedAt: now }));
  await commit(ops);
  return t;
}

/** grava várias marcações de feito / não feito de uma vez (um passo só no desfazer) */
export async function applyTaskChanges(changes) {
  const now = Date.now();
  const ops = [];
  for (const { id, done } of changes) {
    const t = state.tasks.find((x) => x.id === id);
    if (t && !!t.done !== !!done) ops.push(put('tasks', { ...t, done: !!done, doneAt: done ? now : null, updatedAt: now }));
  }
  if (ops.length) await commit(ops);
}

/**
 * Marca ou desmarca seguindo as regras das subtarefas/etapas (ver tasks.js → doneChanges).
 * Devolve { blocked } se a etapa ainda depende de uma anterior (nada muda).
 */
export async function setTaskDone(id, done) {
  const r = doneChanges(state, id, !!done);
  if (r.blocked) return { blocked: r.blocked };
  await applyTaskChanges(r.changes);
  return { blocked: null };
}

/**
 * Salva a tarefa e as subtarefas dela de uma vez. subs: [{ id?, title }] na ordem; as que saíram da lista
 * são excluídas. steps: true = em etapas (uma depois da outra).
 */
export async function saveTaskTree(input, subs, steps) {
  const now = Date.now();
  const prev = input.id ? state.tasks.find((t) => t.id === input.id) : null;
  const t = {
    done: false, doneAt: null, favorite: false, notes: '', due: null,
    ...prev, ...input, steps: !!steps && subs.length > 0,
    title: String(input.title ?? prev?.title ?? '').trim(),
    id: prev?.id || input.id || uid(), createdAt: prev?.createdAt || now, updatedAt: now,
  };
  const ops = [put('tasks', t)];
  const keep = new Set();
  subs.forEach((x, i) => {
    const old = x.id ? state.tasks.find((k) => k.id === x.id) : null;
    const s = {
      done: false, doneAt: null, favorite: false, notes: '', due: null,
      ...old, title: String(x.title || '').trim(), parentId: t.id, catId: t.catId, order: i,
      id: old?.id || uid(), createdAt: old?.createdAt || now + i, updatedAt: now,
    };
    keep.add(s.id);
    ops.push(put('tasks', s));
  });
  for (const old of subtasksOf(state, t.id)) if (!keep.has(old.id)) ops.push(del('tasks', old.id));
  await commit(ops);
  return t;
}

/** abrir/fechar as subtarefas de uma tarefa na lista (só aparência: não entra no desfazer) */
export async function setTaskCollapsed(id, collapsed) {
  const t = state.tasks.find((x) => x.id === id);
  if (!t || !!t.subCollapsed === !!collapsed) return;
  await commit([put('tasks', { ...t, subCollapsed: !!collapsed })], { record: false });
}

/** exclui a tarefa (e as subtarefas dela) */
export async function deleteTask(id) {
  await commit([...subtasksOf(state, id).map((s) => del('tasks', s.id)), del('tasks', id)]);
}

// ---------- Notas ----------

/**
 * input: { id?, catId, title, body }. addPhotos: [{full, thumb}] novas fotos; removePhotoIds: fotos tiradas.
 * Guarda quando a nota foi criada e a última vez que foi editada.
 */
export async function saveNote(input, { addPhotos = [], removePhotoIds = [], addAudios = [], removeAudioIds = [] } = {}) {
  const now = Date.now();
  const prev = input.id ? state.notes.find((n) => n.id === input.id) : null;
  const n = { title: '', body: '', catId: null, photoIds: [], ...prev, ...input, id: prev?.id || input.id || uid(), createdAt: prev?.createdAt || now };
  const ops = [];
  const ids = (n.photoIds || []).filter((x) => !removePhotoIds.includes(x));
  for (const pid of removePhotoIds) ops.push(del('photos', pid));
  const newThumbs = new Map();
  for (const ph of addPhotos) {
    const id = uid();
    ids.push(id);
    newThumbs.set(id, ph.thumb);
    ops.push(put('photos', { id, noteId: n.id, full: ph.full, thumb: ph.thumb, createdAt: now }));
  }
  n.photoIds = ids;
  // áudios: { data, mime, dur } novos; os tirados saem do banco
  const aids = (n.audioIds || []).filter((x) => !removeAudioIds.includes(x));
  const durs = { ...(n.audioDurs || {}) };
  for (const aid of removeAudioIds) { ops.push(del('photos', aid)); delete durs[aid]; }
  for (const a of addAudios) {
    const aid = uid();
    aids.push(aid);
    durs[aid] = a.dur;
    ops.push(put('photos', { id: aid, noteId: n.id, kind: 'audio', audio: a.data, mime: a.mime, dur: a.dur, createdAt: now }));
  }
  n.audioIds = aids;
  n.audioDurs = durs;
  // miniatura da nota (a da primeira foto), para a lista não precisar abrir o banco de fotos
  if (!ids.length) n.thumb = null;
  else if (!n.thumb || ids[0] !== (prev?.photoIds || [])[0]) n.thumb = newThumbs.get(ids[0]) || await getPhotoThumb(ids[0]);
  // "editada" = mudou o texto ou as fotos (só trocar de categoria não conta)
  const changed = !prev || prev.title !== n.title || prev.body !== n.body || addPhotos.length || removePhotoIds.length || addAudios.length || removeAudioIds.length;
  n.updatedAt = changed ? now : prev.updatedAt;
  ops.push(put('notes', n));
  await commit(ops);
  return n;
}

export async function deleteNote(id) {
  const n = state.notes.find((x) => x.id === id);
  if (!n) return;
  await commit([...[...(n.photoIds || []), ...(n.audioIds || [])].map((pid) => del('photos', pid)), del('notes', id)]);
}

export function placeDependents(id) {
  return {
    events: state.events.filter((e) => e.placeId === id),
    visits: state.visits.filter((v) => v.placeId === id),
  };
}

export async function deletePlace(id) {
  const { events, visits } = placeDependents(id);
  await commit([
    ...events.map((e) => del('events', e.id)),
    ...visits.map((v) => del('visits', v.id)),
    ...[...new Set([id, ...placePhotoIds(findPlace(id)), ...(findPlace(id)?.visitNotes || []).flatMap((n) => n.audioIds || [])])].map((pid) => del('photos', pid)),
    del('places', id),
  ]);
}

export async function setPlaceVisited(id, visited) {
  const p = findPlace(id);
  if (!p) return;
  const now = Date.now();
  if (visited) {
    await commit([
      put('places', { ...p, visited: true, visitedAt: now, visitedVia: 'manual', updatedAt: now }),
      put('history', {
        id: `h:place:${id}`, kind: 'place', refId: id, placeId: id, title: p.name, subtitle: placeArea(state, p) || '',
        category: p.category || null, start: null, end: null, at: now, source: 'manual',
      }),
    ]);
  } else {
    await commit([
      put('places', { ...p, visited: false, visitedAt: null, visitedVia: null, updatedAt: now }),
      del('history', `h:place:${id}`),
    ]);
  }
}

// ---------- favoritos ----------

const STORE_OF = { place: 'places', event: 'events', task: 'tasks' }; // compromissos não têm favorito

async function toggleFlag(kind, id, field) {
  const store = STORE_OF[kind];
  const item = store && state[store].find((x) => x.id === id);
  if (!item) return false;
  const on = !item[field];
  const next = { ...item, [field]: on, updatedAt: Date.now() };
  if (kind === 'place' || kind === 'event') normalizeOpinion(next); // ★ marca o 👍 junto
  await commit([put(store, next)]);
  return on;
}

export const toggleFavorite = (kind, id) => toggleFlag(kind, id, 'favorite');

/**
 * 👍 Gostei / 👎 Não gostei de um local ou evento. v: 'like' | 'dislike' | null (sem avaliação).
 * Não gostei tira o ★; tirar o Gostei de um favorito tira o ★ também (favorito é sempre "gostei").
 */
export async function setOpinion(kind, id, v) {
  const store = STORE_OF[kind];
  const item = (kind === 'place' || kind === 'event') && state[store].find((x) => x.id === id);
  if (!item) return;
  const next = { ...item, liked: v === 'like', disliked: v === 'dislike', updatedAt: Date.now() };
  if (v !== 'like') next.favorite = false;
  await commit([put(store, normalizeOpinion(next))]);
}

/** o botão 👍 das listas: sem avaliação → 👍 → 👎 → sem avaliação */
export const opinionOf = (x) => (x?.disliked ? 'dislike' : x?.liked || x?.favorite ? 'like' : null);
export const cycleOpinion = (kind, id) => {
  const item = state[STORE_OF[kind]]?.find((x) => x.id === id);
  const cur = opinionOf(item);
  return setOpinion(kind, id, cur === null ? 'like' : cur === 'like' ? 'dislike' : null);
};
/** marca/desmarca um local ou evento como "Date" */
export const toggleDate = (kind, id) => toggleFlag(kind, id, 'isDate');

/** muda a data em que um local foi visitado (ts = meio-dia do dia escolhido) */
export async function setPlaceVisitedDate(id, ts) {
  const p = findPlace(id);
  if (!p) return;
  const now = Date.now();
  const via = !p.visitedVia || p.visitedVia === 'import' ? 'manual' : p.visitedVia;
  const ops = [put('places', { ...p, visited: true, visitedAt: ts, visitedVia: via, updatedAt: now })];
  const hid = `h:place:${id}`;
  const h = state.history.find((x) => x.id === hid);
  if (h || via === 'manual') {
    ops.push(put('history', {
      ...(h || { id: hid, kind: 'place', refId: id, placeId: id, title: p.name, subtitle: placeArea(state, p) || '', category: p.category || null, start: null, end: null }),
      at: ts, source: 'manual', dateOnly: true,
    }));
  }
  await commit(ops);
}

// ---------- eventos e visitas ----------

async function saveScheduled(store, kind, input, defaults) {
  const now = Date.now();
  const prev = input.id ? state[store].find((x) => x.id === input.id) : null;
  const rec = { ...defaults, status: 'planned', doneAt: null, ...prev, ...input, id: prev?.id || input.id || uid(), createdAt: prev?.createdAt || now, updatedAt: now };
  if (store === 'events') normalizeOpinion(rec);
  if (rec.start == null) { rec.start = null; rec.end = null; }
  const ops = [];
  const timeChanged = prev && (prev.start !== rec.start || prev.end !== rec.end);
  const hid = `h:${kind}:${rec.id}`;
  const hist = state.history.find((x) => x.id === hid);
  const newTitle = kind === 'event' ? rec.name : kind === 'item' ? rec.title : null;
  if (timeChanged && prev.status !== 'planned') {
    const stillPast = rec.start == null || rec.end <= now;
    if (prev.status === 'done' && stillPast) {
      // continua feito: só muda a data em que foi feito (e o registro no Histórico acompanha)
      rec.doneAt = rec.end ?? prev.doneAt ?? null;
      if (hist) {
        ops.push(put('history', {
          ...hist, start: rec.start, end: rec.end, at: rec.end ?? hist.at,
          source: rec.start != null ? 'manual' : hist.source, dateOnly: false, ...(newTitle ? { title: newTitle } : {}),
        }));
      }
    } else {
      rec.status = 'planned'; rec.doneAt = null; // remarcado para o futuro
      ops.push(del('history', hid));
    }
  } else if (hist && newTitle && hist.title !== newTitle) {
    ops.push(put('history', { ...hist, title: newTitle }));
  }
  ops.push(put(store, rec));
  await commit(ops);
  await runSweep();
  return rec;
}

export const saveEvent = (input) => saveScheduled('events', 'event', input, { favorite: false, category: null });
export const saveVisit = (input) => saveScheduled('visits', 'visit', input, { note: '' });

export async function deleteEvent(id) { await commit([del('events', id)]); }
export async function deleteVisit(id) { await commit([del('visits', id)]); }

// ---------- horários avulsos (só título e hora) ----------

export const saveItem = (input) => saveScheduled('items', 'item', input, { note: '' });
export async function deleteItem(id) { await commit([del('items', id)]); }

// ---------- compromissos ----------

/**
 * opts.syncResumo: "Incluir no resumo" vale para todos os compromissos com o mesmo nome —
 * os outros com esse nome passam a ter o mesmo valor (na mesma gravação, um passo só no ↶).
 */
export async function saveCommitment(input, { syncResumo = false } = {}) {
  const now = Date.now();
  const prev = input.id ? state.commitments.find((x) => x.id === input.id) : null;
  const c = {
    favorite: false, overrides: {}, status: null, untilDate: null,
    ...prev, ...input,
    id: prev?.id || input.id || uid(), createdAt: prev?.createdAt || now, updatedAt: now,
  };
  delete c.favorite; delete c.category; // não se aplicam a compromissos
  // mudou dias/horários de algo que já vinha acontecendo: o que já começou fica com a regra antiga
  if (prev && prev.kind !== 'once' && !sameRule(prev, c) && startedBefore(prev, now)) {
    c.past = [...(prev.past || []), { ...ruleOf(prev), until: now }];
  }
  if (c.kind !== 'once') { c.start = null; c.end = null; }
  else { c.slots = []; if (!c.past?.length) c.overrides = {}; }
  const ops = [put('commitments', c)];
  if (syncResumo) {
    for (const o of sameNameCommitments(state, c.name, c.id)) {
      if (!!o.resumo !== !!c.resumo) ops.push(put('commitments', { ...o, resumo: !!c.resumo, updatedAt: now }));
    }
  }
  await commit(ops);
  await runSweep();
  return c;
}

/**
 * Excluir: um compromisso recorrente que já aconteceu é só encerrado — as próximas ocorrências saem da
 * agenda, as que já começaram continuam nela (e em Afazeres). Os outros são apagados.
 */
export async function deleteCommitment(id) {
  const c = state.commitments.find((x) => x.id === id);
  if (!c) return;
  const now = Date.now();
  if (!c.ended && ((c.past || []).length || (c.kind !== 'once' && startedBefore(c, now)))) { // já aconteceu (nesta ou numa versão anterior)
    await commit([put('commitments', { ...c, past: [...(c.past || []), { ...ruleOf(c), until: now }], ended: true, endedAt: now, updatedAt: now })]);
  } else {
    await commit([del('commitments', id)]);
  }
}

// ---------- ações sobre ocorrências da agenda ----------

/** moves: [{occ, start, end}] aplicados numa única transação (um passo de desfazer) */
export async function applyMoves(moves) {
  if (!moves.length) return false;
  const now = Date.now();
  const working = { ...state, events: [...state.events], visits: [...state.visits], items: [...state.items], commitments: [...state.commitments] };
  const changed = new Map();
  const ops = [];
  for (const m of moves) {
    const { store, value, clearedHistory } = applyMove(working, m.occ, m.start, m.end, now);
    working[store] = working[store].map((x) => (x.id === value.id ? value : x));
    changed.set(`${store}:${value.id}`, put(store, value));
    if (clearedHistory) ops.push(del('history', clearedHistory));
  }
  await commit([...changed.values(), ...ops]);
  await runSweep();
  return true;
}

function markPlaceVisitedOps(placeId, at, via) {
  const p = placeId && findPlace(placeId);
  if (!p || p.visited) return [];
  return [put('places', { ...p, visited: true, visitedAt: at, visitedVia: via, updatedAt: Date.now() })];
}

/** o local só estava "visitado" por causa deste evento/visita? então volta a não visitado */
function unvisitOps(placeId, kind, refId) {
  const p = placeId && findPlace(placeId);
  if (!p?.visited || (p.visitedVia !== 'event' && p.visitedVia !== 'visit')) return [];
  const otherDone = state.events.some((e) => e.placeId === p.id && !(kind === 'event' && e.id === refId) && e.status === 'done')
    || state.visits.some((v) => v.placeId === p.id && !(kind === 'visit' && v.id === refId) && v.status === 'done');
  return otherDone ? [] : [put('places', { ...p, visited: false, visitedAt: null, visitedVia: null, updatedAt: Date.now() })];
}

/**
 * ✓ de "feito" direto na lista de eventos (com ou sem data).
 * Desmarcar um evento cuja data já passou vira "não aconteceu" (senão a conclusão automática marcaria de novo).
 */
export async function setEventDone(id, done) {
  const e = state.events.find((x) => x.id === id);
  if (!e) return;
  const now = Date.now();
  const p = findPlace(e.placeId);
  const hid = `h:event:${id}`;
  if (done) {
    const at = e.start != null ? Math.min(now, e.end) : now;
    await commit([
      put('events', { ...e, status: 'done', doneAt: at, updatedAt: now }),
      put('history', {
        id: hid, kind: 'event', refId: id, subKey: null, placeId: e.placeId || null, title: e.name, subtitle: p?.name || '',
        category: e.category || p?.category || null, start: e.start ?? null, end: e.end ?? null, at, source: 'manual',
      }),
      ...markPlaceVisitedOps(e.placeId, at, 'event'),
    ]);
  } else {
    const past = e.start != null && e.end <= now;
    await commit([
      put('events', { ...e, status: past ? 'missed' : 'planned', doneAt: null, updatedAt: now }),
      del('history', hid),
      ...unvisitOps(e.placeId, 'event', id),
    ]);
  }
}

/** status: 'done' | 'missed' | 'planned' */
export async function setOccStatus(occ, status) {
  const now = Date.now();
  const ops = [];
  const store = { event: 'events', visit: 'visits', item: 'items' }[occ.kind];
  if (store) {
    const rec = state[store].find((x) => x.id === occ.refId);
    ops.push(put(store, { ...rec, status, doneAt: status === 'done' ? Math.min(now, rec.end) : null, updatedAt: now }));
  } else {
    const c = state.commitments.find((x) => x.id === occ.refId);
    if (c.kind === 'once') {
      ops.push(put('commitments', { ...c, status: status === 'planned' ? null : status, updatedAt: now }));
    } else {
      const ov = { ...(c.overrides || {}) };
      const o = { ...(ov[occ.subKey] || {}) };
      if (status === 'planned') delete o.status; else o.status = status;
      if (Object.keys(o).length) ov[occ.subKey] = o; else delete ov[occ.subKey];
      ops.push(put('commitments', { ...c, overrides: ov, updatedAt: now }));
    }
  }
  if (status === 'done' && inHistory(occ.kind)) { // compromissos e horários avulsos não vão para o Histórico
    const at = Math.min(now, occ.end);
    ops.push(put('history', historyFor(occ, 'manual', at)));
    ops.push(...markPlaceVisitedOps(occ.placeId, at, occ.kind));
  } else {
    ops.push(del('history', historyId(occ)));
  }
  await commit(ops);
}

/** cancela só esta ocorrência de um compromisso recorrente */
export async function cancelOccurrence(occ) {
  const c = state.commitments.find((x) => x.id === occ.refId);
  if (!c || c.kind === 'once') return;
  const ov = { ...(c.overrides || {}), [occ.subKey]: { cancelled: true } };
  await commit([put('commitments', { ...c, overrides: ov, updatedAt: Date.now() }), del('history', historyId(occ))]);
}

export async function restoreOccurrence(occ) {
  const c = state.commitments.find((x) => x.id === occ.refId);
  if (!c) return;
  const ov = { ...(c.overrides || {}) };
  const o = { ...(ov[occ.subKey] || {}) };
  delete o.start; delete o.end; delete o.cancelled;
  if (Object.keys(o).length) ov[occ.subKey] = o; else delete ov[occ.subKey];
  await commit([put('commitments', { ...c, overrides: ov, updatedAt: Date.now() })]);
  await runSweep();
}

// ---------- Plano B (opções para o mesmo horário) ----------

const STORE_BY_KIND = { event: 'events', visit: 'visits', item: 'items' };

/** ops que colocam (g) ou tiram (g = null) uma ocorrência de um grupo de opções */
function optOps(occ, g, r = 0) {
  const now = Date.now();
  const strip = (rec) => { const { optGroup, optRank, ...rest } = rec; return rest; };
  const store = STORE_BY_KIND[occ.kind];
  if (store) {
    const rec = state[store].find((x) => x.id === occ.refId);
    if (!rec) return [];
    return [put(store, g ? { ...rec, optGroup: g, optRank: r, updatedAt: now } : { ...strip(rec), updatedAt: now })];
  }
  const c = state.commitments.find((x) => x.id === occ.refId);
  if (!c) return [];
  if (c.kind === 'once') return [put('commitments', g ? { ...c, optGroup: g, optRank: r, updatedAt: now } : { ...strip(c), updatedAt: now })];
  const ov = { ...(c.overrides || {}) };
  const o = strip({ ...(ov[occ.subKey] || {}) });
  if (g) { o.optGroup = g; o.optRank = r; }
  if (Object.keys(o).length) ov[occ.subKey] = o; else delete ov[occ.subKey];
  return [put('commitments', { ...c, overrides: ov, updatedAt: now })];
}

/** liga um item recém-criado como mais uma opção do horário de `baseOcc` (vira Opção B, C...) */
export async function linkOption(baseOcc, newKey) {
  const groups = optGroups(state);
  const g = baseOcc.opt?.g || `g${uid()}`;
  const ranks = groups.get(g) || [];
  const ops = [];
  if (!baseOcc.opt) ops.push(...optOps(baseOcc, g, 0));
  const next = occByKey(state, newKey);
  if (!next) return null;
  ops.push(...optOps(next, g, (ranks.length ? Math.max(...ranks) : 0) + 1));
  await commit(ops);
  return g;
}

/**
 * Tira uma ocorrência da agenda (deslizar para a esquerda / "não fiz"):
 * evento volta para "sem data"; visita, avulso e compromisso único saem; compromisso recorrente
 * é cancelado só naquela vez. O registro no Histórico some e, se o local só estava "visitado"
 * por causa deste item, volta a não visitado. Se era uma opção de Plano B e sobrou uma só,
 * a que sobrou vira um item normal. -> { remaining }
 */
export async function removeFromAgenda(occ) {
  const now = Date.now();
  const ops = [del('history', historyId(occ))];
  if (occ.kind === 'event') {
    const e = state.events.find((x) => x.id === occ.refId);
    if (e) {
      const { optGroup, optRank, ...rest } = e;
      ops.push(put('events', { ...rest, start: null, end: null, status: 'planned', doneAt: null, updatedAt: now }));
    }
  } else if (occ.kind === 'visit') {
    ops.push(del('visits', occ.refId));
  } else if (occ.kind === 'item') {
    ops.push(del('items', occ.refId));
  } else {
    const c = state.commitments.find((x) => x.id === occ.refId);
    if (c?.kind === 'once') ops.push(del('commitments', c.id));
    else if (c) ops.push(put('commitments', { ...c, overrides: { ...(c.overrides || {}), [occ.subKey]: { cancelled: true } }, updatedAt: now }));
  }
  if (occ.kind === 'event' || occ.kind === 'visit') ops.push(...unvisitOps(occ.placeId, occ.kind, occ.refId));
  let remaining = null;
  if (occ.opt) {
    const rest = optMembers(state, occ.opt.g, now).filter((o) => o.key !== occ.key);
    if (rest.length === 1) {
      remaining = rest[0];
      ops.push(...optOps(remaining, null));
    }
  }
  await commit(ops);
  await runSweep();
  return { remaining: remaining ? occByKey(state, remaining.key, now) : null };
}

/** "fiz esta opção": tira as outras opções do grupo e deixa só esta */
export async function keepOnlyOption(occ) {
  if (!occ.opt) return occ;
  const others = optMembers(state, occ.opt.g).filter((o) => o.key !== occ.key);
  for (const o of others) {
    const fresh = occByKey(state, o.key);
    if (fresh) await removeFromAgenda(fresh);
  }
  return occByKey(state, occ.key);
}

export async function unscheduleEvent(id) {
  const e = state.events.find((x) => x.id === id);
  if (!e) return;
  await commit([put('events', { ...e, start: null, end: null, status: 'planned', doneAt: null, updatedAt: Date.now() }), del('history', `h:event:${id}`)]);
}

// ---------- notificação de um item ----------

/** minutes: null = sem notificação; número = minutos antes do início */
export async function setRemind(kind, id, minutes) {
  const store = { event: 'events', visit: 'visits', item: 'items', commitment: 'commitments' }[kind];
  const rec = store && state[store].find((x) => x.id === id);
  if (!rec) return;
  await commit([put(store, { ...rec, remind: minutes, updatedAt: Date.now() })]);
}

// ---------- histórico ----------

export async function deleteHistory(id) {
  await commit([del('history', id)]);
}

// ---------- ajustes ----------

export async function updateSettings(patch) {
  await commit([put('meta', { key: 'settings', value: { ...state.settings, ...patch } })]);
}

// ---------- backup ----------

export async function exportData() {
  const photos = await db.getAll('photos');
  return {
    app: 'agentonator', format: 1, exportedAt: new Date().toISOString(),
    places: state.places, events: state.events, visits: state.visits,
    commitments: state.commitments, history: state.history, items: state.items,
    regions: state.regions, cats: state.cats, tasks: state.tasks, notes: state.notes,
    settings: state.settings, lastSweep: state.lastSweep, photos,
  };
}

/** registra que um backup foi exportado agora */
export async function markBackupDone() {
  await updateSettings({ lastBackupAt: Date.now(), backupSnoozeUntil: 0 });
}

export async function importData(data) {
  if (!data || data.app !== 'agentonator') throw new Error('Arquivo não é um backup do Agentonator.');
  const ops = [];
  for (const s of [...COLLECTIONS, 'photos']) ops.push({ type: 'clear', store: s });
  for (const s of COLLECTIONS) for (const v of data[s] || []) if (v && v.id && !(s === 'history' && !inHistory(v.kind))) ops.push(put(s, v)); // Histórico: só locais e eventos
  for (const p of data.photos || []) if (p && p.id && (p.full || p.audio)) ops.push(put('photos', p)); // fotos e áudios
  ops.push(put('meta', { key: 'settings', value: { ...DEFAULT_SETTINGS, ...(data.settings || {}) } }));
  ops.push(put('meta', { key: 'lastSweep', value: data.lastSweep || Date.now() }));
  await db.tx(ops);
  photoCache.clear();
  resetUndo();
  const fresh = await db.loadAll();
  for (const c of COLLECTIONS) state[c] = fresh[c] || [];
  for (const m of fresh.meta || []) applyOp(put('meta', m));
  await migratePlaces(); // backups antigos: endereço → observações, foto → galeria
  await migrateLikes(); // backups de antes da versão 22: favoritos → 👍 Gostei
  writeMirror();
  emit();
  await runSweep();
}

/** resumo do que um arquivo de lista vai adicionar (para a confirmação) */
export function previewMerge(data) {
  const places = data.places || [];
  const events = data.events || [];
  return {
    title: data.title || 'Lista',
    places: places.length,
    visited: places.filter((p) => p.visited).length,
    events: events.length,
    done: events.filter((e) => e.done).length,
    visits: (data.visits || []).length,
    merges: (data.mergePlaces || []).map((m) => ({ keep: m.keep, names: m.names || [] })),
  };
}

/**
 * Junta locais repetidos num só (nome final = `keep`). Eventos, visitas e histórico dos repetidos
 * passam para o local que fica; favorito/Date/visitado/foto/endereço são aproveitados de qualquer um deles.
 * Retorna quantos grupos foram juntados.
 */
async function applyPlaceMerges(groups) {
  let merged = 0;
  for (const m of groups || []) {
    const wanted = new Set([...(m.names || []), m.keep].map(norm));
    const targets = state.places.filter((p) => wanted.has(norm(p.name)));
    if (!targets.length) continue;
    const score = (p) => (p.hasPhoto ? 8 : 0) + (p.address || p.notes || p.regionId ? 4 : 0) + (norm(p.name) === norm(m.keep) ? 2 : 0)
      + state.events.filter((e) => e.placeId === p.id).length * 0.01;
    targets.sort((a, b) => score(b) - score(a));
    const [keep, ...others] = targets;
    const now = Date.now();
    const pick = (f) => keep[f] || others.map((o) => o[f]).find(Boolean) || null;
    const visitedAt = [keep, ...others].map((p) => p.visitedAt).filter(Boolean).sort((a, b) => a - b)[0] || null;
    const survivor = {
      ...keep, name: m.keep,
      address: pick('address') || '', category: pick('category'),
      notes: [...new Set(targets.map((p) => (p.notes || '').trim()).filter(Boolean))].join('\n'),
      regionId: pick('regionId'), subRegionId: pick('subRegionId'),
      visitNotes: targets.flatMap((p) => p.visitNotes || []).sort((a, b) => b.createdAt - a.createdAt),
      photoIds: [...new Set(targets.flatMap((p) => placePhotoIds(p)))],
      favorite: targets.some((p) => p.favorite), isDate: targets.some((p) => p.isDate),
      liked: targets.some((p) => p.liked || p.favorite), disliked: !targets.some((p) => p.liked || p.favorite) && targets.some((p) => p.disliked),
      visited: targets.some((p) => p.visited), visitedAt,
      visitedVia: keep.visitedVia || others.map((o) => o.visitedVia).find(Boolean) || null,
      updatedAt: now,
    };
    const ops = [];
    // as fotos de todos vão para a galeria do que fica (a principal é a dele, ou a do primeiro que tiver)
    const withPhoto = keep.hasPhoto ? keep : others.find((o) => o.hasPhoto);
    if (withPhoto) Object.assign(survivor, { hasPhoto: true, thumb: withPhoto.thumb, mainPhotoId: mainPhotoId(withPhoto) });
    ops.push(put('places', survivor));
    const ids = new Set(others.map((o) => o.id));
    for (const e of state.events) if (ids.has(e.placeId)) ops.push(put('events', { ...e, placeId: keep.id, updatedAt: now }));
    for (const v of state.visits) if (ids.has(v.placeId)) ops.push(put('visits', { ...v, placeId: keep.id, updatedAt: now }));
    const keepHist = state.history.find((h) => h.id === `h:place:${keep.id}`);
    for (const h of state.history) {
      if (!ids.has(h.placeId)) continue;
      if (h.kind === 'place') {
        ops.push(del('history', h.id));
        if (!keepHist && survivor.visited && !ops.some((o) => o.value?.id === `h:place:${keep.id}`)) {
          ops.push(put('history', { ...h, id: `h:place:${keep.id}`, refId: keep.id, placeId: keep.id, title: survivor.name }));
        }
      } else {
        ops.push(put('history', { ...h, placeId: keep.id, subtitle: h.kind === 'event' ? survivor.name : h.subtitle }));
      }
    }
    if (keepHist) ops.push(put('history', { ...keepHist, title: survivor.name }));
    for (const o of others) ops.push(del('places', o.id)); // as fotos deles continuam (agora na galeria do que fica)
    await commit(ops);
    if (others.length) merged++;
  }
  return merged;
}

/**
 * Importa uma lista ADICIONANDO ao que já existe (nada é apagado).
 * Itens com o mesmo nome (sem diferenciar acentos/maiúsculas) são ignorados — importar 2x não duplica.
 * Formato: { app:'agentonator', kind:'merge', places:[{name, category, address?, visited?}],
 *            events:[{name, place, category?, done?, start?: 'YYYY-MM-DDTHH:mm', durationMin?}],
 *            visits:[{place, start, durationMin?}] }
 */
export async function mergeImport(data) {
  if (!data || data.app !== 'agentonator' || data.kind !== 'merge') throw new Error('Este arquivo não é uma lista do Agentonator.');
  const now = Date.now();
  const ops = [];
  const summary = { placesAdded: 0, placesSkipped: 0, eventsAdded: 0, eventsSkipped: 0, visitsAdded: 0, visitsSkipped: 0, merged: 0 };
  summary.merged = await applyPlaceMerges(data.mergePlaces);
  const CATS = ['cultura', 'aventura', 'bares', 'outros'];
  const toTime = (s) => { if (!s) return null; const t = new Date(s).getTime(); return Number.isFinite(t) ? t : null; };

  const placeByName = new Map(state.places.map((p) => [norm(p.name), p]));
  const resolved = new Map(); // nome normalizado -> local (existente ou novo)
  for (const ip of data.places || []) {
    const name = String(ip.name || '').trim();
    if (!name) continue;
    const key = norm(name);
    if (resolved.has(key)) continue;
    const existing = placeByName.get(key);
    if (existing) { resolved.set(key, existing); summary.placesSkipped++; continue; }
    const p = {
      id: uid(), name, address: '', notes: String(ip.notes || ip.address || '').trim(), category: CATS.includes(ip.category) ? ip.category : null,
      favorite: !!ip.favorite, liked: !!(ip.favorite || ip.liked), disliked: !ip.favorite && !ip.liked && !!ip.disliked, isDate: !!ip.isDate, visited: !!ip.visited, visitedAt: null, visitedVia: ip.visited ? 'import' : null,
      thumb: null, hasPhoto: false, createdAt: now, updatedAt: now,
    };
    ops.push({ type: 'put', store: 'places', value: p });
    if (p.visited) {
      ops.push({ type: 'put', store: 'history', value: {
        id: `h:place:${p.id}`, kind: 'place', refId: p.id, placeId: p.id, title: p.name, subtitle: '',
        category: p.category, start: null, end: null, at: now, source: 'import',
      } });
    }
    resolved.set(key, p);
    summary.placesAdded++;
  }
  const findPlace = (name) => resolved.get(norm(name)) || placeByName.get(norm(name)) || null;

  const eventKeys = new Set(state.events.map((e) => `${e.placeId}|${norm(e.name)}`));
  for (const ie of data.events || []) {
    const name = String(ie.name || '').trim();
    const place = findPlace(ie.place);
    if (!name || !place) { summary.eventsSkipped++; continue; }
    const k = `${place.id}|${norm(name)}`;
    if (eventKeys.has(k)) { summary.eventsSkipped++; continue; }
    eventKeys.add(k);
    const start = toTime(ie.start);
    const e = {
      id: uid(), name, placeId: place.id, category: CATS.includes(ie.category) ? ie.category : null, favorite: !!ie.favorite, liked: !!(ie.favorite || ie.liked), disliked: !ie.favorite && !ie.liked && !!ie.disliked, isDate: !!ie.isDate,
      start, end: start != null ? start + (Number(ie.durationMin) || 120) * 60_000 : null,
      status: ie.done ? 'done' : 'planned', doneAt: null, createdAt: now, updatedAt: now,
    };
    ops.push({ type: 'put', store: 'events', value: e });
    if (ie.done) {
      ops.push({ type: 'put', store: 'history', value: {
        id: `h:event:${e.id}`, kind: 'event', refId: e.id, placeId: place.id, title: e.name, subtitle: place.name,
        category: e.category, start: e.start, end: e.end, at: now, source: 'import',
      } });
    }
    summary.eventsAdded++;
  }

  const visitKeys = new Set(state.visits.map((v) => `${v.placeId}|${v.start}`));
  for (const iv of data.visits || []) {
    const place = findPlace(iv.place);
    const start = toTime(iv.start);
    if (!place || start == null || visitKeys.has(`${place.id}|${start}`)) { summary.visitsSkipped++; continue; }
    visitKeys.add(`${place.id}|${start}`);
    ops.push({ type: 'put', store: 'visits', value: {
      id: uid(), placeId: place.id, start, end: start + (Number(iv.durationMin) || 120) * 60_000,
      status: 'planned', doneAt: null, note: '', createdAt: now, updatedAt: now,
    } });
    summary.visitsAdded++;
  }

  await commit(ops); // uma única transação: entra tudo ou nada
  await runSweep();
  return summary;
}

export async function wipeAll() {
  const ops = [...COLLECTIONS, 'photos', 'meta'].map((s) => ({ type: 'clear', store: s }));
  await db.tx(ops);
  photoCache.clear();
  for (const c of COLLECTIONS) state[c] = [];
  state.settings = { ...DEFAULT_SETTINGS };
  try { localStorage.removeItem(MIRROR_KEY); } catch { /* ignore */ }
  await commit([put('meta', { key: 'lastSweep', value: Date.now() })]);
}

export { db };
