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
import { initLayout2 } from './l2.js';

const TABS = [
  { id: 'agenda', label: 'Agenda', icon: 'calendar', make: createAgendaView },
  { id: 'explore', label: 'Explorar', icon: 'compass', make: createExploreView }, // Locais | Eventos
  { id: 'commitments', label: 'Compromissos', icon: 'repeat', make: createCommitmentsView },
  { id: 'history', label: 'Histórico', icon: 'history', make: createHistoryView },
  { id: 'summary', label: 'Resumo', icon: 'chart', make: createSummaryView },
  { id: 'tasks', label: 'To do', icon: 'checklist', make: createTasksView },
  { id: 'notes', label: 'Notas', icon: 'notebook', make: createNotesView }, // Diário e Notas
];
let LAYOUT = '1';
// cada layout além do 1 registra aqui como se monta (o Layout 1 não precisa de nada)
const LAYOUT_INIT = { 2: initLayout2 };

const views = new Map(); // id -> { view, el, dirty }
let current = null;

function shell() {
  const app = document.getElementById('app');
  setHTML(app, html`
    <main id="views">${TABS.map((t) => html`<section class="view" data-view="${t.id}" hidden></section>`)}</main>
    <nav class="tabbar" role="tablist" aria-label="Abas">
      ${TABS.map((t) => html`<button type="button" class="tab" role="tab" data-tab="${t.id}" aria-label="${t.label}">${ic(t.icon, 'i tab-ic')}<span>${t.label}</span></button>`)}
    </nav>
    <div class="tabbar-fade l" aria-hidden="true"></div><div class="tabbar-fade r" aria-hidden="true"></div>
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
}

function ensure(id) {
  if (views.has(id)) return views.get(id);
  const tab = TABS.find((t) => t.id === id);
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
  current = id;
  document.querySelectorAll('.tab[data-tab]').forEach((b) => {
    const on = b.dataset.tab === id;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
    if (on) { // a aba escolhida fica inteira à vista na barra
      const bar = b.parentElement;
      const l = b.offsetLeft; const r = l + b.offsetWidth;
      if (l < bar.scrollLeft) bar.scrollTo({ left: l - 8, behavior: 'smooth' });
      else if (r > bar.scrollLeft + bar.clientWidth) bar.scrollTo({ left: r - bar.clientWidth + 8, behavior: 'smooth' });
    }
  });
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
      // (Layout 2: a barra de nova tarefa do To do não é janela, mas tem texto sendo digitado — espera também)
      if (overlayCount() || document.documentElement.classList.contains('l2-tb-on')) { setTimeout(tryReload, 1500); return; }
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
  LAYOUT = applyLayout(); // <html data-layout="..."> antes de desenhar (preferência deste aparelho)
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
      LAYOUT_INIT[LAYOUT]?.({ show, current: () => current, layout: LAYOUT });
      show('agenda');
      layoutOpened(); // abriu bem: uma falha antiga deste layout não vale mais
    } catch (err) { if (fallBackToClassic(err)) return; fatal(err, { layout: true }); return; }
  }
  scheduleSync(800);

  // a cada minuto: conclui o que passou e atualiza a linha do "agora"
  setInterval(async () => {
    await runSweep().catch(console.error);
    if (current === 'agenda' && !overlayCount()) views.get('agenda')?.view.tick();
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
