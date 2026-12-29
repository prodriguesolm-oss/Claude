// Layout 3: o botão + do meio da barra — anotar qualquer coisa de um lugar só.
// Cada opção fecha esta folha e abre o caminho de sempre (os mesmos formulários das outras telas),
// então nada muda no jeito de gravar: é só um atalho para o que já existe.
import { state, saveNote } from './store.js';
import { openSheet, alertDialog, html, ic, raw } from './ui.js';
import { addInSlot } from './reorg.js';
import { openPlaceForm } from './forms.js';
import { openCatManager } from './cats.js';
import { catsOf } from './tasks.js';
import { openTaskForm } from './views/tasks.js';
import { openNoteEditor } from './views/notes.js';
import { recordAudio } from './audio.js';
import { roundUp } from './time.js';
import { haptic } from './util.js';

// alfinete com + (cadastrar um local novo), no mesmo traço dos ícones do app
const PIN_PLUS = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20 10c0 5.5-8 12-8 12s-8-6.5-8-12a8 8 0 0 1 16 0Z"/><path d="M12 7v6M9 10h6"/></svg>';

/** To do: sem categorias ainda, primeiro cria uma (como o + da aba To do); criada, segue para a tarefa */
async function addTask() {
  if (!catsOf(state, 'task').length) {
    await openCatManager('task');
    if (!catsOf(state, 'task').length) return undefined;
  }
  return openTaskForm({});
}

/**
 * grava pelo microfone e guarda como uma nota nova (sem título). Em seguida a nota abre, com o áudio:
 * dá para pôr título/categoria ou só fechar — e fica claro onde ela foi parar, sem aviso de mudança.
 */
async function addAudioNote() {
  const clip = await recordAudio({ title: 'Nota de áudio' });
  if (!clip) return undefined;
  const note = await saveNote({ title: '', body: '', catId: null }, { addAudios: [clip] });
  openNoteEditor({ id: note.id });
  return note;
}

export const CAPTURE_OPTIONS = [
  { id: 'goto', label: 'Ir para…', hint: 'deslocamento', icon: 'map', tone: 'teal', run: () => addInSlot('goto', { start: roundUp(Date.now(), 5) }) },
  { id: 'item', label: 'Horário', hint: 'avulso', icon: 'clock', tone: 'purple', run: () => addInSlot('item', {}) },
  { id: 'visit', label: 'Visita', hint: 'a um local', icon: 'pin', tone: 'green', run: () => addInSlot('visit', {}) },
  { id: 'event', label: 'Evento', hint: 'show, peça', icon: 'ticket', tone: 'pink', run: () => addInSlot('event', {}) },
  { id: 'commitment', label: 'Compromisso', hint: 'rotina', icon: 'repeat', tone: 'blue', run: () => addInSlot('commitment', {}) },
  { id: 'place', label: 'Novo local', hint: 'para explorar', svg: PIN_PLUS, tone: 'indigo', run: () => openPlaceForm({}) },
  { id: 'task', label: 'Tarefa', hint: 'To do', icon: 'checkCircle', tone: 'orange', run: addTask },
  { id: 'note', label: 'Nota', hint: 'diário', icon: 'pencil', tone: 'yellow', run: () => openNoteEditor({}) },
  { id: 'audio', label: 'Áudio', hint: 'nota de voz', icon: 'mic', tone: 'red', run: addAudioNote },
];

let sheetOpen = false;
const TAP_GUARD_MS = 350; // um toque duplo no + não "cai" na opção que surge embaixo do dedo

/**
 * O + próprio da tela aberta (Agenda, Explorar, Compromissos, To do, Notas). No Layout 3 ele fica escondido —
 * um + só, o do meio — e a ação dele vira a 1ª opção desta folha ("nesta tela"): é o mesmo botão, só que daqui.
 */
function screenAdd() {
  const view = document.querySelector('#views > .view:not([hidden])');
  const fab = view && [...view.querySelectorAll('.fab')].find((f) => !f.closest('[hidden]'));
  return fab ? { fab, label: fab.getAttribute('aria-label') || 'Adicionar' } : null;
}
// o iPhone só mostra o efeito de toque (:active) onde há um ouvinte de toque; este não faz nada além disso
const TOUCH_FEEDBACK = () => {};

/**
 * Folha "Adicionar" com as opções em blocos grandes. Escolher uma fecha a folha e abre o caminho dela.
 * -> Promise com o que a opção devolveu (o item salvo…) ou undefined se fechou sem escolher.
 */
export function openCapture() {
  if (sheetOpen) return Promise.resolve(undefined);
  sheetOpen = true;
  document.addEventListener('touchstart', TOUCH_FEEDBACK, { passive: true }); // (repetir não acumula: é o mesmo ouvinte)
  const openedAt = performance.now();
  const here = screenAdd();
  let pick = null;
  let ctl;
  try {
    ctl = openSheet({
      title: 'Adicionar',
      left: 'Fechar',
      className: 'capture-sheet',
      body: html`${here ? html`<button type="button" class="cap-here" data-cap="here" aria-label="${here.label} (nesta tela)">
          <span class="cap-ic">${ic('plus', 'i')}</span><span class="cap-here-t"><span class="cap-l">${here.label}</span><span class="cap-h">nesta tela</span></span>${ic('chevR', 'i sm muted')}</button>` : ''}
        <div class="cap-grid">${CAPTURE_OPTIONS.map((o, i) => html`<button type="button" class="cap-tile ck-${o.tone}" data-cap="${o.id}" style="--i:${i}" aria-label="${o.label} (${o.hint})">
        <span class="cap-ic">${o.svg ? raw(o.svg) : ic(o.icon, 'i')}</span>
        <span class="cap-l">${o.label}</span>
        <span class="cap-h">${o.hint}</span>
      </button>`)}</div>`,
    });
  } catch (err) {
    sheetOpen = false;
    throw err;
  }
  ctl.body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cap]');
    if (!b || pick) return;
    if (performance.now() - openedAt < TAP_GUARD_MS) return; // o 2º toque de um toque duplo no +
    pick = b.dataset.cap === 'here' && here ? { id: 'here', run: () => here.fab.click() } : CAPTURE_OPTIONS.find((o) => o.id === b.dataset.cap) || null;
    if (!pick) return;
    haptic();
    ctl.close();
  });
  return ctl.result.then(async () => {
    sheetOpen = false;
    if (!pick) return undefined;
    try {
      return await pick.run();
    } catch (err) {
      console.error(err);
      alertDialog({ title: 'Não foi possível concluir', message: err?.message || String(err) });
      return undefined;
    }
  });
}
