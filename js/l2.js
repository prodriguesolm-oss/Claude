// Layout 2 — Prático: o que vale para o Layout 2 inteiro (o resto fica em cada tela, atrás de isL2()).
// Só roda com <html data-layout="2"> (o app.js chama initLayout2 apenas no Layout 2).
//  - ⚙ de qualquer tela: botões [data-act="l2-settings"] abrem os Ajustes de sempre;
//  - efeito de toque (:active) no iPhone (o Safari só mostra com algum ouvinte de toque).
import { openSettings } from './sheets.js';

let started = false;

export function initLayout2() {
  if (started || document.documentElement.dataset.layout !== '2') return;
  started = true;
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-act="l2-settings"]');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation(); // a tela não trata este toque (ex.: a linha atrás do botão)
    openSettings();
  }, true);
  document.addEventListener('touchstart', () => {}, { passive: true });
}
