// Regiões e sub-regiões dos locais:
//  - o campo com lista e busca do cadastro de local (digitar filtra; a setinha abre a lista inteira;
//    dá para cadastrar uma nova ali mesmo);
//  - a tela "Regiões" dos Ajustes (cadastrar, renomear, excluir, ligar sub-regiões a regiões).
// Regras:
//  - toda sub-região é ligada a pelo menos uma região;
//  - sem região escolhida, a lista de sub-regiões mostra todas; ao escolher uma, a região dela é
//    preenchida (se forem várias, a primeira em ordem alfabética);
//  - com região escolhida, a lista de sub-regiões mostra só as ligadas a ela;
//  - excluir uma região (ou sub-região) só a tira dos locais; o resto de cada local fica igual.
import { state, subscribe, saveRegion, deleteRegion } from './store.js';
import { html, ic, setHTML, openSheet, toast, shake, confirmDialog } from './ui.js';
import { textCell } from './widgets.js';
import { regionsOf, subsOf, regionById, defaultRegionFor } from './places.js';
import { matchScore, norm, collator } from './util.js';

const KIND = {
  region: { label: 'Região', one: 'região', a: 'uma região', the: 'esta região', new: 'Nova região', field: 'regionId' },
  sub: { label: 'Sub-região', one: 'sub-região', a: 'uma sub-região', the: 'esta sub-região', new: 'Nova sub-região', field: 'subRegionId' },
};

/** outra região/sub-região com o mesmo nome (sem diferenciar acentos e maiúsculas) */
const sameName = (kind, name, exceptId = null) => (state.regions || [])
  .find((r) => r.kind === kind && r.id !== exceptId && norm(r.name) === norm(name)) || null;

/** nomes das regiões de uma sub-região, em ordem alfabética */
const regionNames = (sub) => (sub?.regionIds || []).map((id) => regionById(state, id))
  .filter((r) => r && r.kind === 'region').map((r) => r.name).sort(collator.compare);

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const placesWith = (field, id) => state.places.filter((p) => p[field] === id).length;

// ---------- o campo do cadastro de local ----------

/** HTML do campo (kind: 'region' | 'sub'); o id escolhido vai num campo escondido regionId / subRegionId */
export function comboHTML(kind, selectedId) {
  const k = KIND[kind];
  const r = regionById(state, selectedId);
  return html`<div class="combo" data-combo="${kind}">
    <input type="hidden" name="${k.field}" value="${r?.id || ''}">
    <div class="cell combo-cell">
      <span class="lbl">${k.label}</span>
      <input type="text" class="combo-in" value="${r?.name || ''}" placeholder="${kind === 'sub' ? 'Opcional' : 'Escolher'}" autocomplete="off" autocorrect="off" autocapitalize="words" spellcheck="false" enterkeyhint="done" role="combobox" aria-expanded="false" aria-label="${k.label}">
      <button type="button" class="combo-x" data-combo-act="clear" aria-label="Tirar a ${k.one}" ${r ? '' : 'hidden'}>${ic('xCircle', 'i sm')}</button>
      <button type="button" class="combo-chev" data-combo-act="toggle" aria-label="Mostrar a lista de ${k.one === 'região' ? 'regiões' : 'sub-regiões'}">${ic('chevDown', 'i sm')}</button>
    </div>
    <div class="combo-list" role="listbox" hidden></div>
  </div>`;
}

/**
 * Liga os dois campos (região e sub-região) de um formulário.
 * Devolve { settle() }: chame antes de ler os valores (resolve um nome digitado e não escolhido).
 */
export function bindRegionCombos(root) {
  const box = { region: root.querySelector('[data-combo="region"]'), sub: root.querySelector('[data-combo="sub"]') };
  const typed = { region: null, sub: null }; // texto digitado desde que o campo abriu (null = nada digitado)
  const hidden = (kind) => box[kind].querySelector('input[type=hidden]');
  const input = (kind) => box[kind].querySelector('.combo-in');
  const list = (kind) => box[kind].querySelector('.combo-list');
  const idOf = (kind) => hidden(kind).value || null;
  const isOpen = (kind) => !list(kind).hidden;

  function setValue(kind, id) {
    const r = regionById(state, id);
    hidden(kind).value = r?.id || '';
    input(kind).value = r?.name || '';
    input(kind).placeholder = kind === 'sub' ? 'Opcional' : 'Escolher';
    box[kind].querySelector('.combo-x').hidden = !r;
    typed[kind] = null;
  }

  /** escolheu (ou tirou) um valor: aplica as regras entre os dois campos */
  function apply(kind, id) {
    setValue(kind, id);
    if (kind === 'region') {
      const sub = regionById(state, idOf('sub'));
      if (sub && id && !(sub.regionIds || []).includes(id)) setValue('sub', null); // a sub-região precisa ser desta região
      if (isOpen('sub')) render('sub');
    } else if (id && !idOf('region')) {
      const def = defaultRegionFor(state, regionById(state, id));
      if (def) setValue('region', def.id);
    }
  }

  function choose(kind, id) {
    apply(kind, id);
    hide(kind);
    input(kind).blur();
  }

  /** opções da lista: com texto digitado, as que batem (melhores primeiro); sem texto, todas */
  function options(kind) {
    const regionId = kind === 'sub' ? idOf('region') : null;
    const all = kind === 'sub' ? subsOf(state, regionId) : regionsOf(state);
    const q = (typed[kind] || '').trim();
    if (!q) return { all, shown: all, q, regionId };
    const shown = all.map((r) => ({ r, sc: matchScore(q, r.name) })).filter((x) => x.sc > 0)
      .sort((a, b) => b.sc - a.sc || collator.compare(a.r.name, b.r.name)).map((x) => x.r);
    return { all, shown, q, regionId };
  }

  function render(kind) {
    const k = KIND[kind];
    const { all, shown, q, regionId } = options(kind);
    const sel = idOf(kind);
    const reg = regionById(state, regionId);
    const rows = shown.map((r) => {
      const where = kind === 'sub' && !regionId ? regionNames(r).join(', ') || 'sem região' : '';
      return html`<button type="button" class="combo-opt ${r.id === sel ? 'on' : ''}" data-combo-pick="${r.id}" role="option" aria-selected="${r.id === sel ? 'true' : 'false'}">
        <span class="grow">${r.name}${where ? html`<small>${where}</small>` : ''}</span>${r.id === sel ? ic('check', 'i sm accent') : ''}</button>`;
    });
    let extra = '';
    if (q) {
      const exactHere = shown.find((r) => norm(r.name) === norm(q));
      const exactAny = sameName(kind, q);
      if (!exactHere && exactAny && kind === 'sub' && reg) {
        // já existe com esse nome, mas ligada a outra região: liga também a esta
        extra = html`<button type="button" class="combo-opt new" data-combo-act="link" data-id="${exactAny.id}">${ic('plus', 'i sm')}<span class="grow">Usar “${exactAny.name}” também em ${reg.name}<small>hoje em ${regionNames(exactAny).join(', ') || 'nenhuma região'}</small></span></button>`;
      } else if (!exactHere && !exactAny) {
        extra = html`<button type="button" class="combo-opt new" data-combo-act="create">${ic('plus', 'i sm')}<span class="grow">Cadastrar ${k.one} “${q}”</span></button>`;
      }
    } else {
      extra = html`<button type="button" class="combo-opt new" data-combo-act="new">${ic('plus', 'i sm')}<span class="grow">${k.new}…</span></button>`;
    }
    let note = '';
    if (!all.length && !q) {
      note = kind === 'sub' && reg ? `Nenhuma sub-região em ${reg.name} ainda.` : `Nenhuma ${k.one} cadastrada ainda.`;
    } else if (q && !shown.length && kind === 'sub' && reg) note = `Nenhuma sub-região de ${reg.name} com “${q}”.`;
    else if (q && !shown.length) note = `Nenhuma ${k.one} com “${q}”.`;
    setHTML(list(kind), html`${note ? html`<div class="combo-empty">${note}</div>` : ''}${rows}${extra}`);
  }

  function show(kind) {
    for (const other of Object.keys(box)) if (other !== kind) hide(other);
    if (!isOpen(kind)) {
      list(kind).hidden = false;
      box[kind].classList.add('open');
      input(kind).setAttribute('aria-expanded', 'true');
    }
    render(kind);
    place(kind);
  }

  /**
   * A lista é um menu flutuante (não empurra a tela): abre embaixo do campo, ou em cima se embaixo não
   * couber (ex.: teclado aberto), com a altura que couber na parte visível da folha.
   */
  function place(kind) {
    const l = list(kind);
    const scroller = root.closest('.sheet-body');
    const cellEl = box[kind].querySelector('.combo-cell');
    if (!scroller || !cellEl) return;
    const vv = window.visualViewport;
    const viewTop = Math.max(scroller.getBoundingClientRect().top, vv ? vv.offsetTop : 0) + 8;
    const viewBottom = Math.min(scroller.getBoundingClientRect().bottom, vv ? vv.offsetTop + vv.height : window.innerHeight) - 8;
    let c = cellEl.getBoundingClientRect();
    let below = viewBottom - c.bottom;
    let above = c.top - viewTop;
    if (below < 190 && above < 190) { // pouco espaço dos dois lados: sobe o campo para perto do topo
      scroller.scrollTop += c.top - viewTop - 12;
      c = cellEl.getBoundingClientRect();
      below = viewBottom - c.bottom;
      above = c.top - viewTop;
    }
    const up = below < 190 && above > below;
    box[kind].classList.toggle('up', up);
    l.style.maxHeight = `${Math.round(Math.max(140, Math.min(300, (up ? above : below) - 6)))}px`;
  }
  // teclado abrindo/fechando muda o espaço visível: reposiciona (e se desliga quando a folha fechou)
  const onViewport = () => {
    if (!root.isConnected) { window.visualViewport?.removeEventListener('resize', onViewport); return; }
    for (const kind of Object.keys(box)) if (isOpen(kind)) place(kind);
  };
  window.visualViewport?.addEventListener('resize', onViewport);

  /** fecha a lista; um nome digitado igual ao de uma existente vira a escolha, campo vazio tira, o resto volta ao que estava */
  function hide(kind) {
    if (isOpen(kind)) {
      list(kind).hidden = true;
      box[kind].classList.remove('open');
      input(kind).setAttribute('aria-expanded', 'false');
    }
    const t = typed[kind];
    if (t == null) { setValue(kind, idOf(kind)); return; }
    const q = t.trim();
    if (!q) { apply(kind, null); return; }
    const exact = options(kind).shown.find((r) => norm(r.name) === norm(q));
    if (exact) apply(kind, exact.id);
    else setValue(kind, idOf(kind));
  }

  async function create(kind) {
    const name = (typed[kind] || '').trim();
    if (!name) return;
    input(kind).blur();
    if (kind === 'region') {
      const r = await saveRegion({ name, kind: 'region' });
      choose('region', r.id);
      return;
    }
    // sub-região nova: precisa ser ligada a pelo menos uma região
    const s = await openRegionEditor({ kind: 'sub', name, regionIds: idOf('region') ? [idOf('region')] : [] });
    if (s) choose('sub', s.id);
    else show('sub');
  }

  for (const kind of Object.keys(box)) {
    const inp = input(kind);
    inp.addEventListener('focus', () => {
      typed[kind] = null;
      show(kind);
      requestAnimationFrame(() => { try { inp.setSelectionRange(0, inp.value.length); } catch { /* ok */ } });
    });
    inp.addEventListener('input', () => {
      typed[kind] = inp.value;
      if (!isOpen(kind)) show(kind); else { render(kind); place(kind); }
    });
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { hide(kind); inp.blur(); return; }
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const first = list(kind).querySelector('[data-combo-pick], [data-combo-act="create"], [data-combo-act="link"]');
      if (typed[kind] && first) first.click();
      else { hide(kind); inp.blur(); }
    });
    box[kind].addEventListener('click', async (e) => {
      const pick = e.target.closest('[data-combo-pick]');
      if (pick) { choose(kind, pick.dataset.comboPick); return; }
      const act = e.target.closest('[data-combo-act]')?.dataset.comboAct;
      if (act === 'toggle') { if (isOpen(kind)) { hide(kind); inp.blur(); } else show(kind); return; }
      if (act === 'clear') { apply(kind, null); hide(kind); inp.blur(); return; }
      if (act === 'new') { // limpa o campo para digitar o nome (sem digitar nada, volta ao que estava)
        inp.value = '';
        inp.placeholder = `Nome da nova ${KIND[kind].one}`;
        inp.focus();
        typed[kind] = null;
        render(kind);
        return;
      }
      if (act === 'create') { await create(kind); return; }
      if (act === 'link') {
        const s = regionById(state, e.target.closest('[data-id]').dataset.id);
        const rid = idOf('region');
        if (s && rid) {
          await saveRegion({ id: s.id, regionIds: [...(s.regionIds || []), rid] });
          choose('sub', s.id);
        }
      }
    });
  }

  // tocar (ou focar) fora de um campo fecha a lista dele
  const outside = (e) => {
    if (!e.target.isConnected) return; // o toque foi numa opção que a própria lista acabou de redesenhar
    for (const kind of Object.keys(box)) if (isOpen(kind) && !box[kind].contains(e.target)) hide(kind);
  };
  root.addEventListener('focusin', outside);
  root.addEventListener('click', outside);

  return {
    settle() { for (const kind of Object.keys(box)) hide(kind); },
  };
}

// ---------- tela "Regiões" (Ajustes) ----------

export function openRegionsManager() {
  const ctl = openSheet({
    title: 'Regiões',
    left: 'Fechar',
    className: 'regions-sheet',
    body: html`<div data-ref="rg"></div>`,
  });
  const el = ctl.body.querySelector('[data-ref="rg"]');
  const render = () => {
    const regs = regionsOf(state);
    const subs = subsOf(state);
    setHTML(el, html`
      <div class="rg-intro">Usadas no cadastro de cada local e na busca. Excluir aqui só tira a região dos locais — o resto deles não muda.</div>
      <div class="group-label">Regiões <span class="rg-n">${regs.length}</span></div>
      <div class="form-group">
        <button type="button" class="cell" data-act="new-region"><span class="cell-ic">${ic('plus', 'i sm')}</span><span class="accent grow">Nova região</span></button>
        ${regs.map((r) => {
          const nSubs = subsOf(state, r.id).length;
          return html`<button type="button" class="cell rg-cell" data-act="edit" data-id="${r.id}"><span class="grow"><span class="cell-title">${r.name}</span><span class="cell-hint">${plural(placesWith('regionId', r.id), 'local', 'locais')}${nSubs ? ` · ${plural(nSubs, 'sub-região', 'sub-regiões')}` : ''}</span></span>${ic('chevR', 'i sm muted')}</button>`;
        })}
      </div>
      <div class="group-label">Sub-regiões <span class="rg-n">${subs.length}</span></div>
      <div class="form-group">
        <button type="button" class="cell" data-act="new-sub"><span class="cell-ic">${ic('plus', 'i sm')}</span><span class="accent grow">Nova sub-região</span></button>
        ${subs.map((s) => {
          const names = regionNames(s);
          return html`<button type="button" class="cell rg-cell" data-act="edit" data-id="${s.id}"><span class="grow"><span class="cell-title">${s.name}</span><span class="cell-hint">${names.length ? names.join(', ') : html`<span class="warn-text">${ic('alert', 'i xxs')} sem região — toque para ligar</span>`} · ${plural(placesWith('subRegionId', s.id), 'local', 'locais')}</span></span>${ic('chevR', 'i sm muted')}</button>`;
        })}
      </div>
      <div class="group-foot">Cada sub-região fica ligada a uma ou mais regiões. No cadastro do local, com a região escolhida, só aparecem as sub-regiões dela.</div>`);
  };
  render();
  const off = subscribe(render);
  ctl.result.then(off);
  ctl.body.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-act]');
    if (!t) return;
    if (t.dataset.act === 'new-region') await openRegionEditor({ kind: 'region' });
    else if (t.dataset.act === 'new-sub') await openRegionEditor({ kind: 'sub' });
    else if (t.dataset.act === 'edit') await openRegionEditor({ id: t.dataset.id });
  });
  return ctl.result;
}

/**
 * Cadastrar ou editar uma região/sub-região. Para sub-região, escolhe as regiões (pelo menos uma)
 * e dá para cadastrar uma região nova ali mesmo. -> Promise<registro salvo | undefined>
 */
export function openRegionEditor({ id = null, kind = 'region', name = '', regionIds = [] } = {}) {
  const prev = id ? regionById(state, id) : null;
  if (id && !prev) return Promise.resolve(undefined);
  const kd = prev?.kind || kind;
  const k = KIND[kd];
  const checked = new Set(prev ? prev.regionIds || [] : regionIds);
  const usage = () => {
    if (!prev) return '';
    const n = placesWith(k.field, prev.id);
    const subs = kd === 'region' ? subsOf(state, prev.id).map((s) => s.name) : [];
    return `${n ? `Usada em ${plural(n, 'local', 'locais')}.` : 'Nenhum local usa ainda.'}${subs.length ? ` Sub-regiões: ${subs.join(', ')}.` : ''}`;
  };
  const ctl = openSheet({
    title: prev ? `Editar ${k.one}` : k.new,
    right: 'Salvar',
    body: html`<form class="form" novalidate autocomplete="off">
      <div class="form-group">${textCell('name', 'Nome', prev?.name || name, { placeholder: kd === 'sub' ? 'Ex.: Vista Chinesa' : 'Ex.: Floresta da Tijuca', required: true })}</div>
      ${prev ? html`<div class="group-foot">${usage()}</div>` : ''}
      ${kd === 'sub' ? html`<div class="group-label">Regiões desta sub-região<span class="req">pelo menos 1</span></div>
        <div class="form-group" data-ref="regs"></div>
        <div class="group-foot">Ao escolher esta sub-região num local ainda sem região, a região é preenchida sozinha (se forem várias, a primeira em ordem alfabética).</div>` : ''}
      ${prev ? html`<div class="form-group"><button type="button" class="cell danger center" data-act="delete">Excluir ${k.one}</button></div>` : ''}
    </form>`,
    onRight: async (c) => {
      const f = c.body.querySelector('form');
      const nm = f.elements.name.value.trim();
      if (!nm) { shake(f.elements.name.closest('.cell')); toast('Dê um nome', { icon: 'alert' }); return false; }
      const dup = sameName(kd, nm, prev?.id);
      if (dup) { shake(f.elements.name.closest('.cell')); toast(`Já existe ${k.a} “${dup.name}”`, { icon: 'alert' }); return false; }
      const ids = [...checked].filter((x) => regionById(state, x)?.kind === 'region');
      if (kd === 'sub' && !ids.length) { shake(c.body.querySelector('[data-ref="regs"]')); toast('Escolha pelo menos uma região', { icon: 'alert' }); return false; }
      return saveRegion({ ...(prev ? { id: prev.id } : {}), kind: kd, name: nm, ...(kd === 'sub' ? { regionIds: ids } : {}) });
    },
  });

  const regsEl = ctl.body.querySelector('[data-ref="regs"]');
  const renderRegs = () => {
    if (!regsEl) return;
    const regs = regionsOf(state);
    setHTML(regsEl, html`${regs.map((r) => html`<label class="cell check-cell"><span class="grow">${r.name}</span><input type="checkbox" class="chk" data-rid="${r.id}" ${checked.has(r.id) ? 'checked' : ''}><span class="chk-ui">${ic('check', 'i xs')}</span></label>`)}
      <div class="cell newreg-cell"><input type="text" class="newreg-in" data-ref="newreg" placeholder="${regs.length ? 'Outra região (nova)' : 'Nome da primeira região'}" autocomplete="off" autocapitalize="words" enterkeyhint="done"><button type="button" class="btn tinted sm" data-act="add-region">Adicionar</button></div>`);
  };
  renderRegs();

  const addRegion = async () => {
    const inp = regsEl.querySelector('[data-ref="newreg"]');
    const nm = inp.value.trim();
    if (!nm) { shake(inp.closest('.cell')); return; }
    const r = sameName('region', nm) || await saveRegion({ name: nm, kind: 'region' });
    checked.add(r.id);
    renderRegs();
  };

  ctl.body.addEventListener('change', (e) => {
    const cb = e.target.closest('input.chk');
    if (!cb) return;
    if (cb.checked) checked.add(cb.dataset.rid); else checked.delete(cb.dataset.rid);
  });
  ctl.body.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches('[data-ref="newreg"]')) { e.preventDefault(); addRegion(); }
  });
  ctl.body.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'add-region') { await addRegion(); return; }
    if (act === 'delete' && prev) {
      const n = placesWith(k.field, prev.id);
      let msg = n ? `${n === 1 ? 'O local' : `Os ${n} locais`} com ${k.the} ${n === 1 ? 'fica' : 'ficam'} sem ela; o resto ${n === 1 ? 'dele' : 'deles'} não muda.` : `Nenhum local usa ${k.the}.`;
      if (kd === 'region') {
        const orphans = subsOf(state, prev.id).filter((s) => (s.regionIds || []).length === 1);
        if (orphans.length) msg += ` ${orphans.map((s) => `“${s.name}”`).join(', ')} ${orphans.length === 1 ? 'fica' : 'ficam'} sem região (dá para ligar a outra depois).`;
      }
      const ok = await confirmDialog({ title: `Excluir “${prev.name}”?`, message: msg, ok: 'Excluir', destructive: true });
      if (!ok) return;
      await deleteRegion(prev.id);
      ctl.close();
    }
  });
  return ctl.result;
}
