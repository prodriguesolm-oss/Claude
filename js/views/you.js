// Layout 3: área "Você" — Resumo, Histórico, Compromissos, To do, Notas e Ajustes num lugar só (em construção).
import { html, setHTML } from '../ui.js';

export function createYouView() {
  let root;
  return {
    id: 'you',
    mount(el) { root = el; root.classList.add('you-view'); setHTML(root, html`<div class="l3-page"><h1>Você</h1></div>`); },
    update() {},
  };
}
