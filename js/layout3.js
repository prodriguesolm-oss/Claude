// Layout 3 — Repensado: comportamentos extras que só rodam com o Layout 3 escolhido
// (o visual moderno vem do Layout 2, que o 3 também usa; aqui ficam só as coisas do 3).
import { initGallery } from './l3-gallery.js';

export function initLayout3(api) {
  initGallery(api); // Explorar em cartões grandes com foto
}
