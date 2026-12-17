// Categorias criadas pelo usuário — as do To do (scope 'task') e as das Notas (scope 'note'):
// cadastrar, renomear, mudar a ordem (a ordem em que aparecem na aba) e excluir.
import { state, subscribe, saveCat, reorderCats, deleteCat } from './store.js';
import { html, ic, setHTML, openSheet, toast, shake, confirmDialog } from './ui.js';
import { textCell } from './widgets.js';
import { catsOf } from './tasks.js';
import { norm } from './util.js';

const SCOPE = {
  task: { tab: 'To do', items: (c) => state.tasks.filter((t) => t.catId === c.id), one: 'tarefa', many: 'tarefas', eg: 'Ex.: Livros, Cursos, Filmes' },
  note: { tab: 'Notas', items: (c) => state.notes.filter((n) => n.catId === c.id), one: 'nota', many: 'notas', eg: 'Ex.: Filosofia, Trabalho, Vida pessoal' },
};

const sameName = (scope, name, exceptId = null) => catsOf(state, scope).find((c) => c.id !== exceptId && norm(c.name) === norm(name)) || null;

/** cria uma categoria pelo nome (sem repetir nomes); devolve a categoria (nova ou a que já existia) */
export async function createCat(scope, name) {
  const nm = String(name || '').trim();
  if (!nm) return null;
  return sameName(scope, nm) || saveCat({ scope, name: nm });
}

/** tela "Categorias": ordem (↑ ↓), renomear (tocar no nome), excluir e criar */
export function openCatManager(scope) {
  const sc = SCOPE[scope];
  const ctl = openSheet({ title: 'Categorias', left: 'Fechar', className: 'cats-sheet', body: html`<div data-ref="cm"></div>` });
  const el = ctl.body.querySelector('[data-ref="cm"]');
  const render = () => {
    const cats = catsOf(state, scope);
    setHTML(el, html`
      <div class="rg-intro">A ordem daqui é a ordem em que as categorias aparecem na aba ${sc.tab}. Toque no nome para renomear ou excluir.</div>
      <div class="form-group">
        ${cats.map((c, i) => {
          const n = sc.items(c).length;
          return html`<div class="cell cm-cell">
            <button type="button" class="grow cm-name" data-act="edit" data-id="${c.id}"><span class="cell-title">${c.name}</span><span class="cell-hint">${n} ${n === 1 ? sc.one : sc.many}</span></button>
            <button type="button" class="cm-mv" data-act="up" data-id="${c.id}" aria-label="Subir ${c.name}" ${i === 0 ? 'disabled' : ''}>${ic('chevDown', 'i sm up')}</button>
            <button type="button" class="cm-mv" data-act="down" data-id="${c.id}" aria-label="Descer ${c.name}" ${i === cats.length - 1 ? 'disabled' : ''}>${ic('chevDown', 'i sm')}</button>
          </div>`;
        })}
        <div class="cell newreg-cell"><input type="text" class="newreg-in" data-ref="newcat" placeholder="${cats.length ? 'Nova categoria' : sc.eg}" autocomplete="off" autocapitalize="sentences" enterkeyhint="done"><button type="button" class="btn tinted sm" data-act="add">Adicionar</button></div>
      </div>`);
  };
  render();
  const off = subscribe(() => { if (!ctl.closed) render(); });
  ctl.result.then(off);
  const add = async () => {
    const inp = el.querySelector('[data-ref="newcat"]');
    const nm = inp.value.trim();
    if (!nm) { shake(inp.closest('.cell')); return; }
    if (sameName(scope, nm)) { toast(`Já existe “${sameName(scope, nm).name}”`, { icon: 'alert' }); return; }
    await saveCat({ scope, name: nm });
    el.querySelector('[data-ref="newcat"]')?.focus();
  };
  ctl.body.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('[data-ref="newcat"]')) { e.preventDefault(); add(); } });
  ctl.body.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'add') { await add(); return; }
    if (act === 'edit') { await openCatEditor(scope, b.dataset.id); return; }
    if (act === 'up' || act === 'down') {
      const ids = catsOf(state, scope).map((c) => c.id);
      const i = ids.indexOf(b.dataset.id);
      const j = act === 'up' ? i - 1 : i + 1;
      if (i < 0 || j < 0 || j >= ids.length) return;
      [ids[i], ids[j]] = [ids[j], ids[i]];
      await reorderCats(ids);
    }
  });
  return ctl.result;
}

/** renomear ou excluir uma categoria */
export function openCatEditor(scope, id) {
  const sc = SCOPE[scope];
  const c = state.cats.find((x) => x.id === id);
  if (!c) return Promise.resolve();
  const ctl = openSheet({
    title: 'Categoria',
    right: 'Salvar',
    body: html`<form class="form" novalidate autocomplete="off">
      <div class="form-group">${textCell('name', 'Nome', c.name, { placeholder: sc.eg, required: true })}</div>
      <div class="form-group"><button type="button" class="cell danger center" data-act="delete">Excluir categoria</button></div>
      <div class="group-foot">${scope === 'task' ? 'Excluir a categoria exclui também as tarefas dela (as feitas também).' : 'Excluir a categoria não apaga as notas: elas ficam em “Sem categoria”.'}</div>
    </form>`,
    onRight: async (x) => {
      const inp = x.body.querySelector('input[name=name]');
      const nm = inp.value.trim();
      if (!nm) { shake(inp.closest('.cell')); toast('Dê um nome', { icon: 'alert' }); return false; }
      const dup = sameName(scope, nm, c.id);
      if (dup) { shake(inp.closest('.cell')); toast(`Já existe “${dup.name}”`, { icon: 'alert' }); return false; }
      if (nm !== c.name) await saveCat({ id: c.id, name: nm });
      return true;
    },
  });
  ctl.body.addEventListener('click', async (e) => {
    if (e.target.closest('[data-act]')?.dataset.act !== 'delete') return;
    const n = sc.items(c).length;
    const msg = scope === 'task'
      ? (n === 1 ? 'A tarefa dela também será excluída.' : n ? `As ${n} tarefas dela também serão excluídas.` : 'Ela não tem tarefas.')
      : (n === 1 ? 'A nota dela continua, em “Sem categoria”.' : n ? `As ${n} notas dela continuam, em “Sem categoria”.` : 'Ela não tem notas.');
    const ok = await confirmDialog({ title: `Excluir “${c.name}”?`, message: msg, ok: 'Excluir', destructive: true });
    if (!ok) return;
    await deleteCat(c.id);
    ctl.close();
  });
  return ctl.result;
}
