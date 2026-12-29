// Layout 3 — Explorar em cartões grandes com foto (a "galeria").
// O visual é do css/layout3-gallery.css (só vale com html[data-layout="3"]): cada linha de Locais e de Eventos vira
// um cartão com a foto do local em cima. Aqui fica o que o CSS não resolve: a miniatura gravada tem só 192px e fica
// borrada num cartão desse tamanho (tela 3x). Então cada cartão troca a miniatura pela foto cheia do local:
//  - um MutationObserver na tela Explorar acha as fotos novas (a lista é redesenhada a cada mudança nos dados);
//  - um IntersectionObserver só pede as que estão na tela ou até 1 tela à frente, no máximo 4 ao mesmo tempo;
//  - a miniatura continua na tela até a foto cheia estar carregada e decodificada (sem piscar, sem quadro em branco);
//    na tela, a foto cheia aparece por cima da miniatura e abre suavemente até o enquadramento dela (com "Reduzir
//    movimento" ligado no iPhone, troca direto, sem animação);
//  - as fotos já trocadas ficam lembradas (pela foto principal de cada local): quando a lista é redesenhada
//    (ex.: tocou na ★), os cartões novos já entram com a foto cheia.
// Só lê (nunca grava nada) e só mexe nos cartões da tela Explorar do Layout 3.
import { state, getPhoto, mainPhotoId } from './store.js';

const MAX_LOADS = 4; // fotos cheias carregando ao mesmo tempo
const KEEP = 60; // fotos cheias lembradas (ficam as usadas por último)
const RATIO = 3 / 4; // altura ÷ largura da foto do cartão (o aspect-ratio: 4 / 3 do CSS)
const FADE_MS = 270; // a troca na tela: a foto cheia aparece por cima e abre até o enquadramento dela
const RETRY_MS = 60_000; // uma foto que não carregou só é tentada de novo depois disso

let started = false;

export function initGallery() {
  if (started || document.documentElement.dataset.layout !== '3') return;
  const sec = document.querySelector('#views [data-view="explore"]');
  if (!sec || typeof MutationObserver !== 'function') return;
  started = true;

  const ready = new Map(); // id da foto -> { src, img, size, zoom } já carregada e decodificada (a usada por último no fim)
  const failed = new Map(); // id da foto -> quando falhou (o cartão fica com a miniatura)
  const queue = new Set(); // fotos esperando a vez, na ordem em que chegaram perto da tela
  const loading = new Set();
  const waiting = new Map(); // id da foto -> imgs de cartões ainda com a miniatura
  const photoOf = new WeakMap(); // img -> id da foto
  const near = new WeakSet(); // imgs na tela ou perto dela
  const seen = new WeakSet(); // imgs já vistas
  let active = 0;
  const calm = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const io = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver(onIntersect, { root: sec, rootMargin: '100% 0px' })
    : { observe: (img) => onIntersect([{ target: img, isIntersecting: true }]), unobserve() {} };

  const isFailed = (pid) => {
    const t = failed.get(pid);
    if (t == null) return false;
    if (Date.now() - t < RETRY_MS) return true;
    failed.delete(pid);
    return false;
  };

  /** cartões novos na tela Explorar: os que já têm a foto cheia lembrada trocam na hora; os outros esperam a vez */
  function scan() {
    let places = null;
    let events = null;
    for (const img of sec.querySelectorAll('.list .row img.thumb')) {
      if (seen.has(img)) continue;
      seen.add(img);
      const row = img.closest('.row');
      let placeId = null;
      if (row?.dataset.act === 'open-place') placeId = row.dataset.id;
      else if (row?.dataset.act === 'open-event') {
        events ??= new Map(state.events.map((e) => [e.id, e]));
        placeId = events.get(row.dataset.id)?.placeId; // o cartão do evento usa a foto do local dele
      }
      if (!placeId) continue;
      places ??= new Map(state.places.map((p) => [p.id, p]));
      const pid = mainPhotoId(places.get(placeId));
      if (!pid || isFailed(pid)) continue;
      const hit = ready.get(pid);
      if (hit) { use(pid, hit); swap(img, hit, false); continue; } // já lembrada: entra antes de a tela ser desenhada
      photoOf.set(img, pid);
      if (!waiting.has(pid)) waiting.set(pid, new Set());
      waiting.get(pid).add(img);
      io.observe(img);
    }
    prune();
    pump();
  }

  /** esquece os cartões que saíram da tela com o redesenho da lista */
  function prune() {
    for (const [pid, imgs] of waiting) {
      for (const img of imgs) if (!img.isConnected) { imgs.delete(img); io.unobserve(img); }
      if (!imgs.size) { waiting.delete(pid); queue.delete(pid); }
    }
  }

  function onIntersect(entries) {
    for (const { target: img, isIntersecting } of entries) {
      const pid = photoOf.get(img);
      if (!pid || !img.isConnected) { io.unobserve(img); continue; }
      if (isIntersecting) { near.add(img); queue.add(pid); } else near.delete(img);
    }
    pump();
  }

  /** começa as próximas da fila (até MAX_LOADS ao mesmo tempo); as que saíram de perto da tela perdem a vez */
  function pump() {
    for (const pid of queue) {
      if (ready.has(pid)) { finish(pid); continue; }
      if (active >= MAX_LOADS) return;
      queue.delete(pid);
      if (loading.has(pid) || isFailed(pid)) continue;
      if ([...(waiting.get(pid) || [])].some((img) => near.has(img))) load(pid);
    }
  }

  async function load(pid) {
    active++;
    loading.add(pid);
    try {
      const src = await getPhoto(pid); // do banco (a store guarda em memória para as próximas vezes)
      if (!src) throw new Error('foto cheia não encontrada');
      const img = new Image();
      img.decoding = 'async';
      img.src = src;
      await decoded(img);
      const k = thumbShare(img.naturalWidth, img.naturalHeight);
      use(pid, { src, img, size: `${(k * 100).toFixed(3)}% auto`, zoom: 1 / k });
    } catch {
      failed.set(pid, Date.now()); // ex.: foto apagada enquanto carregava — o cartão continua com a miniatura
    }
    active--;
    loading.delete(pid);
    finish(pid);
    pump();
  }

  /** espera a foto estar pronta para desenhar (decodificada), para a troca não piscar */
  async function decoded(img) {
    try { await img.decode(); return; } catch { /* alguns Safaris recusam o decode(): vale o carregamento normal */ }
    if (!img.complete) await new Promise((res) => { img.onload = res; img.onerror = res; });
    if (!img.naturalWidth) throw new Error('foto ilegível');
  }

  /** a foto chegou (ou falhou): troca em todos os cartões dela que ainda estão na tela */
  function finish(pid) {
    const imgs = waiting.get(pid);
    waiting.delete(pid);
    queue.delete(pid);
    if (!imgs) return;
    const hit = ready.get(pid);
    let view = null;
    for (const img of imgs) {
      io.unobserve(img);
      near.delete(img);
      if (!hit || !img.isConnected) continue;
      view ??= sec.getBoundingClientRect();
      const r = img.getBoundingClientRect();
      swap(img, hit, r.width > 0 && r.bottom > view.top && r.top < view.bottom && !calm?.matches);
    }
  }

  function swap(img, hit, fade) {
    if (img.getAttribute('src') === hit.src) return;
    const thumb = img.getAttribute('src') || '';
    // a miniatura fica de fundo, cobrindo o mesmo pedaço da foto: se o navegador ainda estiver decodificando a foto
    // cheia na hora de desenhar (ex.: voltando a rolar até ela), aparece a miniatura — nunca um quadro em branco
    if (thumb.startsWith('data:image/')) {
      img.style.backgroundImage = `url("${thumb}")`;
      img.style.backgroundSize = hit.size;
    }
    if (!fade || typeof img.animate !== 'function') { show(img, hit.src); return; }
    // na tela: a foto cheia entra por cima, primeiro no mesmo enquadramento da miniatura (o quadrado do meio da
    // foto, ampliado) e logo abre até o enquadramento dela — as duas nunca aparecem desencontradas ("foto dupla")
    const box = document.createElement('div');
    box.className = 'g-fade';
    const top = new Image();
    top.alt = '';
    top.decoding = 'async';
    top.src = hit.src;
    box.append(top);
    img.after(box);
    let done = false;
    const end = () => {
      if (done) return;
      done = true;
      show(img, hit.src);
      requestAnimationFrame(() => requestAnimationFrame(() => box.remove()));
    };
    // primeiro ela cobre a miniatura (90ms, ainda no enquadramento dela); só depois abre (220ms)
    box.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 90, easing: 'ease-out', fill: 'both' });
    top.animate([{ transform: `scale(${hit.zoom})` }, { transform: 'scale(1)' }], { duration: FADE_MS - 50, delay: 50, easing: 'cubic-bezier(.35, 0, .2, 1)', fill: 'both' })
      .finished.then(end, end);
    setTimeout(end, FADE_MS + 250); // se a animação não terminar (ex.: app em segundo plano), troca do mesmo jeito
  }

  function show(img, src) {
    img.loading = 'eager'; // já está na memória: nada de esperar o "carregar quando aparecer"
    img.src = src;
  }

  /** lembra a foto (as usadas por último ficam; acima de KEEP, sai a mais antiga) */
  function use(pid, hit) {
    ready.delete(pid);
    ready.set(pid, hit);
    if (ready.size > KEEP) ready.delete(ready.keys().next().value);
  }

  // a miniatura é o quadrado do meio da foto. No cartão (4:3, object-fit: cover), quanto da largura do cartão esse
  // quadrado ocupa na foto cheia: 0,75 numa foto deitada 4:3 (a miniatura aparece ampliada 1,33×), 1 numa foto
  // de pé ou quadrada (mesmo enquadramento). Serve para o fundo e para o começo da troca baterem com a foto cheia.
  const thumbShare = (w, h) => Math.min(w, h) * Math.max(1 / w, RATIO / h);

  new MutationObserver(scan).observe(sec, { childList: true, subtree: true });
  // no iPhone, o :active (o cartão afunda um pouco ao tocar) só aparece se a tela escutar o toque
  sec.addEventListener('touchstart', () => {}, { passive: true });
  scan();
}
