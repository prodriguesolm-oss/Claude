// Ponto de entrada: monta a estrutura, abas, inicia o armazenamento e a varredura periódica.
import { init, subscribe, runSweep } from './store.js';
import { scheduleSync } from './push.js';
import { html, ic, setHTML, overlayCount, alertDialog, toast } from './ui.js';
import { createAgendaView } from './views/agenda.js';
import { createCommitmentsView, createHistoryView } from './views/lists.js';
import { createExploreView } from './views/explore.js';
import { createSummaryView } from './views/summary.js';
import { createTasksView } from './views/tasks.js';
import { createNotesView } from './views/notes.js';
import { applyLayout, fallBackToClassic, setLayout, layoutOpened, takeFallbackNotice } from './layout.js';
import { createTodayView } from './views/today.js';
import { createYouView } from './views/you.js';
import { openCapture } from './capture.js';
import { initLayout2 } from './layout2.js';
import { initLayout3 } from './layout3.js';

// Layouts 1 e 2: as 7 abas de sempre. Layout 3: Hoje · Agenda · + · Explorar · Você (as outras ficam dentro de Você).
const STD_TABS = [
  { id: 'agenda', label: 'Agenda', icon: 'calendar', make: createAgendaView },
  { id: 'explore', label: 'Explorar', icon: 'compass', make: createExploreView }, // Locais | Eventos
  { id: 'commitments', label: 'Compromissos', icon: 'repeat', make: createCommitmentsView },
  { id: 'history', label: 'Histórico', icon: 'history', make: createHistoryView },
  { id: 'summary', label: 'Resumo', icon: 'chart', make: createSummaryView },
  { id: 'tasks', label: 'To do', icon: 'checklist', make: createTasksView },
  { id: 'notes', label: 'Notas', icon: 'notebook', make: createNotesView }, // Diário e Notas
];
const HUB = ['commitments', 'history', 'summary', 'tasks', 'notes']; // no Layout 3, ficam dentro de "Você"
const L3_TABS = [
  { id: 'today', label: 'Hoje', icon: 'sun', make: () => createTodayView({ show }) },
  STD_TABS[0], // Agenda
  { id: 'capture', label: 'Adicionar', icon: 'plus', capture: true }, // botão + no meio (não é uma tela)
  STD_TABS[1], // Explorar
  { id: 'you', label: 'Você', icon: 'user', make: () => createYouView({ show }) },
];
let LAYOUT = '1';
let TABS = STD_TABS; // botões da barra
let VIEWS = STD_TABS; // telas montáveis

const views = new Map(); // id -> { view, el, dirty }
let current = null;
let hubFrom = 'you'; // Layout 3: de onde se abriu a tela de dentro de "Você" ('you' ou 'today'), para o "‹ Voltar"

function shell() {
  const app = document.getElementById('app');
  setHTML(app, html`
    <main id="views">${VIEWS.map((t) => html`<section class="view" data-view="${t.id}" hidden></section>`)}</main>
    <nav class="tabbar" role="tablist" aria-label="Abas">
      ${TABS.map((t) => (t.capture
    ? html`<button type="button" class="tab tab-capture" data-capture="1" aria-label="${t.label}">${ic(t.icon, 'i tab-ic')}</button>`
    : html`<button type="button" class="tab" role="tab" data-tab="${t.id}" aria-label="${t.label}">${ic(t.icon, 'i tab-ic')}<span>${t.label}</span></button>`))}
    </nav>
    <div class="tabbar-fade l" aria-hidden="true"></div><div class="tabbar-fade r" aria-hidden="true"></div>
    ${LAYOUT === '3' ? html`<button type="button" class="l3-back" data-act="hub-back" hidden>${ic('chevL', 'i sm')}<span>Você</span></button>` : ''}
    <div id="overlays"></div>`);
  // se as abas não couberem, a barra desliza para os lados; um esmaecido na borda mostra que tem mais
  const bar = app.querySelector('.tabbar');
  const fadeL = app.querySelector('.tabbar-fade.l');
  const fadeR = app.querySelector('.tabbar-fade.r');
  const syncFades = () => {
    const more = bar.scrollWidth - bar.clientWidth;
    fadeL.classList.toggle('show', more > 2 && bar.scrollLeft > 2);
    fadeR.classList.toggle('show', more > 2 && bar.scrollLeft < more - 2);
  };
  bar.addEventListener('scroll', syncFades, { passive: true });
  window.addEventListener('resize', syncFades);
  requestAnimationFrame(syncFades);
  app.querySelector('.tabbar').addEventListener('click', (e) => {
    if (e.target.closest('[data-capture]')) { openCapture(); return; } // Layout 3: + no meio da barra
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    if (b.dataset.tab === current) {
      // tocar na aba atual volta ao topo (como no iOS)
      const el = views.get(current)?.el;
      el?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    show(b.dataset.tab);
  });
  app.querySelector('.l3-back')?.addEventListener('click', () => show(hubFrom)); // Layout 3: volta para "Você" (ou "Hoje")
}

function ensure(id) {
  if (views.has(id)) return views.get(id);
  const tab = VIEWS.find((t) => t.id === id);
  const el = document.querySelector(`[data-view="${id}"]`);
  const view = tab.make();
  view.mount(el);
  const entry = { view, el, dirty: true };
  views.set(id, entry);
  return entry;
}

export function show(id, opts = {}) {
  const entry = ensure(id);
  for (const [vid, v] of views) v.el.hidden = vid !== id;
  entry.el.hidden = false;
  const prev = current;
  current = id;
  const inHub = LAYOUT === '3' && HUB.includes(id); // Layout 3: telas de dentro de "Você" acendem a aba Você
  if (LAYOUT === '3') {
    // aberta pelo Hoje (os links "Ver …"): o voltar diz "‹ Hoje" e volta para lá; pelo Você, "‹ Você"
    if (inHub && !HUB.includes(prev)) hubFrom = prev === 'today' ? 'today' : 'you';
    document.body.classList.toggle('hub-child', inHub);
    const back = document.querySelector('.l3-back');
    if (back) {
      back.hidden = !inHub;
      const label = back.querySelector('span');
      if (label) label.textContent = hubFrom === 'today' ? 'Hoje' : 'Você';
    }
  }
  const tabId = inHub ? hubFrom : id;
  document.querySelectorAll('.tab[data-tab]').forEach((b) => {
    const on = b.dataset.tab === tabId;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
    if (on) { // a aba escolhida fica inteira à vista na barra
      const bar = b.parentElement;
      const l = b.offsetLeft; const r = l + b.offsetWidth;
      if (l < bar.scrollLeft) bar.scrollTo({ left: l - 8, behavior: 'smooth' });
      else if (r > bar.scrollLeft + bar.clientWidth) bar.scrollTo({ left: r - bar.clientWidth + 8, behavior: 'smooth' });
    }
  });
  if (opts.side && entry.view.showSide) entry.view.showSide(opts.side); // Explorar: Locais ou Eventos
  if (opts.date != null && entry.view.goToDate) entry.view.goToDate(opts.date);
  else if (entry.dirty) { entry.view.update(); }
  entry.dirty = false;
  entry.view.onShow?.();
  if (LAYOUT !== '1') document.dispatchEvent(new CustomEvent('ag:show', { detail: { id, el: entry.el } }));
}

function onStoreChange() {
  for (const [id, v] of views) {
    if (id === current) v.view.update();
    else v.dirty = true;
  }
}

// mantém as folhas acima do teclado do iPhone
function trackVisualViewport() {
  const vv = window.visualViewport;
  if (!vv) return;
  const apply = () => {
    const root = document.documentElement;
    root.style.setProperty('--vv-h', `${vv.height}px`);
    root.style.setProperty('--vv-top', `${vv.offsetTop}px`);
  };
  vv.addEventListener('resize', apply);
  vv.addEventListener('scroll', apply);
  apply();
}

function fatal(err, { layout = false } = {}) {
  console.error(err);
  const app = document.getElementById('app');
  // layout = foi o Layout 2/3 que não abriu (os dados estão bem): diz isso, e o caminho é voltar ao Layout 1
  setHTML(app, layout && LAYOUT !== '1' ? html`<div class="fatal">
    <div class="empty-ic">${ic('alert', 'i xl')}</div>
    <h2>O Layout ${LAYOUT} não conseguiu abrir</h2>
    <p>${err?.message || String(err)}</p>
    <p class="muted">Seus dados estão intactos: só este jeito de ver falhou neste iPhone.</p>
    <button type="button" class="btn primary" data-act="layout1">Voltar ao Layout 1</button>
    <button type="button" class="btn plain" onclick="location.reload()">Tentar novamente</button>
  </div>` : html`<div class="fatal">
    <div class="empty-ic">${ic('alert', 'i xl')}</div>
    <h2>Não foi possível abrir seus dados</h2>
    <p>${err?.message || String(err)}</p>
    <p class="muted">Seus dados não foram apagados. Feche o app por completo (deslize para cima no seletor de apps) e abra de novo.</p>
    <button type="button" class="btn primary" onclick="location.reload()">Tentar novamente</button>
    ${LAYOUT !== '1' ? html`<button type="button" class="btn plain" data-act="layout1">Voltar ao Layout 1</button>` : ''}
  </div>`);
  app.querySelector('[data-act=layout1]')?.addEventListener('click', () => setLayout('1'));
}

// Se alguma gravação falhar fora de um formulário (ex.: favoritar), avisa em vez de falhar em silêncio.
let lastErrorAt = 0;
window.addEventListener('unhandledrejection', (e) => {
  console.error(e.reason);
  if (Date.now() - lastErrorAt < 3000) return;
  lastErrorAt = Date.now();
  alertDialog({
    title: 'Não foi possível concluir',
    message: `A última ação não foi gravada. O que já estava salvo continua salvo.\n\nDetalhe: ${e.reason?.message || e.reason}`,
  });
});

// ---------- atualizações ----------
// O iPhone costuma só "acordar" o app (sem recarregar), e aí ele nunca procura versão nova.
// Por isso: procura atualização sempre que o app volta para a tela e, quando a nova versão
// assume, recarrega sozinho (esperando fechar qualquer janela aberta, para não perder nada).
function setupUpdates() {
  const sw = navigator.serviceWorker;
  const wasControlled = !!sw.controller;
  let reloading = false;
  sw.addEventListener('controllerchange', () => {
    if (!wasControlled || reloading) return; // 1ª instalação: nada a recarregar
    reloading = true;
    const tryReload = () => {
      if (overlayCount()) { setTimeout(tryReload, 1500); return; }
      location.reload();
    };
    tryReload();
  });
  sw.register('./sw.js').then((reg) => {
    const check = () => { if (reg) reg.update().catch(() => {}); }; // (sem registro, p.ex. com service worker bloqueado: nada a checar)
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    setInterval(check, 30 * 60_000);
    window.__agentonatorCheckUpdate = async () => {
      await reg.update();
      return !!(reg.installing || reg.waiting);
    };
  }).catch((e) => console.warn('SW', e));
}

async function boot() {
  LAYOUT = applyLayout(); // <html data-layout="1|2|3"> antes de desenhar (preferência deste aparelho)
  if (LAYOUT === '3') {
    TABS = L3_TABS;
    VIEWS = [...L3_TABS.filter((t) => !t.capture), ...STD_TABS.filter((t) => HUB.includes(t.id))];
  }
  if (LAYOUT === '1') shell();
  else {
    try { shell(); } catch (err) { if (fallBackToClassic(err)) return; fatal(err, { layout: true }); return; }
  }
  trackVisualViewport();
  try {
    await init();
  } catch (err) {
    fatal(err);
    return;
  }
  document.documentElement.classList.add('ready');
  subscribe(onStoreChange);
  subscribe(() => scheduleSync()); // qualquer mudança -> atualiza os avisos no servidor
  if (LAYOUT === '1') {
    show('agenda');
    // voltou sozinho para cá porque um layout novo não abriu: avisa uma vez (os dados estão bem)
    const failed = takeFallbackNotice();
    if (failed) toast(`O Layout ${failed} não conseguiu abrir neste iPhone e o app voltou para o Layout 1. Seus dados estão intactos.`, { icon: 'alert', ms: 7000 });
  } else {
    // rede de segurança: se o layout novo não abrir, volta sozinho para o Layout 1
    try {
      initLayout2({ show, current: () => current, layout: LAYOUT }); // visual moderno (Layouts 2 e 3)
      if (LAYOUT === '3') initLayout3({ show, current: () => current });
      show(LAYOUT === '3' ? 'today' : 'agenda');
      layoutOpened(); // abriu bem: uma falha antiga deste layout não vale mais
    } catch (err) { if (fallBackToClassic(err)) return; fatal(err, { layout: true }); return; }
  }
  scheduleSync(800);

  // a cada minuto: conclui o que passou e atualiza a linha do "agora"
  setInterval(async () => {
    await runSweep().catch(console.error);
    if ((current === 'agenda' || current === 'today') && !overlayCount()) views.get(current)?.view.tick?.();
  }, 60_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      runSweep().then(() => { const v = views.get(current); if (v && !overlayCount()) v.view.update(); }).catch(console.error);
      scheduleSync(300);
    }
  });

  if ('serviceWorker' in navigator && location.protocol !== 'file:') setupUpdates();
}

boot();
