// Layout 3: tela "Hoje" — o que importa agora (em construção nesta versão).
import { html, setHTML } from '../ui.js';

export function createTodayView() {
  let root;
  return {
    id: 'today',
    mount(el) { root = el; root.classList.add('today-view'); setHTML(root, html`<div class="l3-page"><h1>Hoje</h1></div>`); },
    update() {},
    tick() {},
  };
}
