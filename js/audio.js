// Áudios (v23): gravar pelo microfone do iPhone, guardar no banco (junto com as fotos, no backup também)
// e tocar dentro do app. Usado no Diário e Notas e nas Notas de visita dos locais.
import { getAudio } from './store.js';
import { openSheet, alertDialog, html, ic, setHTML, shake } from './ui.js';

const MAX_MS = 10 * 60 * 1000; // até 10 minutos por áudio

export const canRecord = () => !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);

/** "0:42", "12:05" */
export const fmtClip = (ms) => {
  const s = Math.max(0, Math.round((ms || 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const pickMime = () => ['audio/mp4', 'audio/aac', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']
  .find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || '';

const blobToDataURL = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error || new Error('Não foi possível ler o áudio'));
  r.readAsDataURL(blob);
});

// ---------- tocar ----------
// Um tocador só para o app inteiro. As gravações ainda não salvas ficam em `pending` (id temporário).
export const pending = new Map();
const urls = new Map(); // id -> URL do áudio (pronta antes do toque: o iPhone só toca se for no próprio toque)
const player = { el: null, id: null };

async function urlFor(id) {
  if (urls.has(id)) return urls.get(id);
  const data = pending.get(id)?.data || await getAudio(id);
  if (!data) return null;
  const blob = await (await fetch(data)).blob();
  const u = URL.createObjectURL(blob);
  urls.set(id, u);
  return u;
}

/** prepara os áudios de um trecho da tela (chame depois de desenhar) */
export function prepareAudios(root) {
  root.querySelectorAll('[data-audio]').forEach((box) => { urlFor(box.dataset.audio).catch(() => {}); });
  sync();
}

function sync() {
  const el = player.el;
  document.querySelectorAll('[data-audio]').forEach((box) => {
    const on = !!el && box.dataset.audio === player.id;
    const playing = on && !el.paused;
    box.classList.toggle('playing', playing);
    const b = box.querySelector('[data-act="aud-play"]');
    if (b) setHTML(b, ic(playing ? 'pause' : 'play', 'i sm', true));
    const bar = box.querySelector('.aud-bar i');
    if (bar) bar.style.width = on && el.duration ? `${Math.min(100, (el.currentTime / el.duration) * 100)}%` : '0%';
    const t = box.querySelector('.aud-t');
    if (t) t.textContent = on && el.currentTime > 0 ? fmtClip(el.currentTime * 1000) : fmtClip(Number(box.dataset.dur));
  });
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act="aud-play"]');
  if (!b) return;
  e.stopPropagation();
  e.preventDefault();
  const id = b.closest('[data-audio]')?.dataset.audio;
  if (!id) return;
  if (!player.el) {
    player.el = new Audio();
    player.el.addEventListener('timeupdate', sync);
    player.el.addEventListener('pause', sync);
    player.el.addEventListener('ended', () => { player.el.currentTime = 0; sync(); });
  }
  const el = player.el;
  if (player.id === id) { if (el.paused) el.play().catch(() => {}); else el.pause(); sync(); return; }
  const go = (u) => { el.src = u; player.id = id; el.play().catch(() => {}); sync(); };
  const ready = urls.get(id);
  if (ready) go(ready); else urlFor(id).then((u) => u && go(u));
}, true);

/** um áudio na tela: ▶, barra, tempo (e ✕ para tirar, se removable) */
export const audioHTML = (id, dur, { removable = false } = {}) => html`<div class="aud" data-audio="${id}" data-dur="${dur || 0}">
  <button type="button" class="aud-play" data-act="aud-play" aria-label="Tocar áudio">${ic('play', 'i sm', true)}</button>
  <span class="aud-bar"><i></i></span><span class="aud-t">${fmtClip(dur)}</span>
  ${removable ? html`<button type="button" class="aud-x" data-act="aud-rm" data-id="${id}" aria-label="Tirar áudio">${ic('x', 'i xs')}</button>` : ''}
</div>`;

// ---------- gravar ----------

/**
 * Folha de gravação: toque para gravar, toque para parar, ouça e "Usar".
 * Layout 2: autoStart = já abre gravando (chame dentro do próprio toque: o microfone é pedido ali; se não der, fica
 * no "Toque para gravar" de sempre); right = rótulo do botão que para e entrega ("Salvar"); recHint = texto enquanto grava.
 * -> Promise<{ data (data URL), mime, dur (ms) } | undefined>
 */
export function recordAudio({ title = 'Gravar áudio', right = 'Usar', autoStart = false, recHint = '' } = {}) {
  if (!canRecord()) {
    alertDialog({ title: 'Gravação não disponível', message: 'Este aparelho não deixa o app gravar áudio. Atualize o iOS para uma versão mais nova e tente de novo.' });
    return Promise.resolve(undefined);
  }
  let stream = null;
  let rec = null;
  let chunks = [];
  let t0 = 0;
  let timer = 0;
  let result = null;
  let waiter = null; // "Usar" no meio da gravação: para e usa o que gravou
  // (Layout 2, autoStart) enquanto o microfone ainda abre, outro toque no botão (ou outro start) não abre um segundo
  let opening = false;
  // (Layout 2, autoStart) todo microfone e relógio que esta folha abriu: Salvar/Usar/Cancelar soltam todos
  const mine = { streams: new Set(), timers: new Set() };
  const tmpId = `tmp-${Date.now()}`;
  const ctl = openSheet({
    title,
    right,
    className: 'rec-sheet',
    body: html`<div class="rec">
      <div class="rec-time" data-ref="time">0:00</div>
      <button type="button" class="rec-btn" data-act="rec-toggle" aria-label="Gravar"><span></span></button>
      <div class="rec-hint" data-ref="hint">Toque para gravar</div>
      <div class="rec-prev" data-ref="prev"></div>
    </div>`,
    onRight: async () => {
      if (rec && rec.state === 'recording') await new Promise((r) => { waiter = r; stop(); });
      if (!result) { shake(ctl.body.querySelector('.rec-btn')); return false; }
      return result;
    },
    onClose: () => { stopAll(); pending.delete(tmpId); },
  });
  const el = (r) => ctl.body.querySelector(`[data-ref="${r}"]`);
  const btn = ctl.body.querySelector('.rec-btn');
  function stopAll() {
    clearInterval(timer);
    try { if (rec && rec.state !== 'inactive') rec.stop(); } catch { /* ok */ }
    stream?.getTracks().forEach((t) => t.stop());
    stream = null;
    // (Layout 2) e qualquer um que tenha sobrado: fechada a folha, nada continua gravando nem contando
    mine.timers.forEach((id) => clearInterval(id));
    mine.streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
  }
  async function start() {
    if (autoStart) { if (opening) return; opening = true; } // (Layout 2) já está abrindo: ignora
    result = null;
    setHTML(el('prev'), '');
    if (autoStart) el('hint').textContent = 'Abrindo o microfone…';
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      opening = false;
      const denied = err?.name === 'NotAllowedError' || err?.name === 'SecurityError';
      if (autoStart) el('hint').textContent = 'Toque para gravar'; // não começou sozinha: fica como sempre
      alertDialog({ title: denied ? 'Sem acesso ao microfone' : 'Não foi possível gravar', message: denied ? 'Permita o microfone para o Agentonator (o iPhone pergunta na primeira vez; se negou, libere em Ajustes do iPhone → Safari → Microfone, ou nos ajustes do app).' : (err?.message || String(err)) });
      return;
    }
    opening = false;
    if (autoStart) mine.streams.add(stream);
    // (Layout 2) a folha foi fechada enquanto o iPhone ainda abria o microfone: solta o microfone e não grava
    if (autoStart && ctl.closed) { stream.getTracks().forEach((t) => t.stop()); stream = null; return; }
    const mime = pickMime();
    chunks = [];
    rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: 64000 });
    rec.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };
    rec.onstop = async () => {
      if (autoStart && ctl.closed && !waiter) return; // (Layout 2) "Cancelar" no meio da gravação: descarta, nada fica guardado
      const dur = Date.now() - t0;
      const blob = new Blob(chunks, { type: rec.mimeType || mime || 'audio/mp4' });
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
      if (!blob.size) { el('hint').textContent = 'Não gravou nada — toque para tentar de novo'; btn.classList.remove('on'); waiter?.(); waiter = null; return; }
      const data = await blobToDataURL(blob);
      result = { data, mime: blob.type, dur };
      pending.set(tmpId, result);
      urls.delete(tmpId);
      setHTML(el('prev'), audioHTML(tmpId, dur));
      prepareAudios(el('prev'));
      el('hint').textContent = `Toque em “${right}” — ou no botão para gravar de novo`;
      btn.classList.remove('on');
      waiter?.();
      waiter = null;
    };
    rec.start(1000);
    t0 = Date.now();
    btn.classList.add('on');
    el('hint').textContent = recHint || 'Gravando… toque para parar';
    timer = setInterval(() => {
      const ms = Date.now() - t0;
      el('time').textContent = fmtClip(ms);
      if (ms >= MAX_MS) stop();
    }, 250);
    if (autoStart) mine.timers.add(timer);
  }
  function stop() {
    clearInterval(timer);
    if (rec && rec.state !== 'inactive') rec.stop();
  }
  btn.addEventListener('click', () => { if (rec && rec.state === 'recording') stop(); else start(); });
  // Layout 2: já começa gravando (ainda dentro do toque que abriu a folha: o iPhone pede o microfone ali)
  if (autoStart) start();
  return ctl.result;
}
