// Layout 3: área "Você" — Resumo, To do, Notas, Histórico, Compromissos e Ajustes num lugar só.
// Cada cartão já mostra os números de agora (sem precisar entrar para ver) e leva à tela dele;
// lá, o botão "‹ Você" (ou a aba Você) volta para cá. Embaixo, o estado do backup.
// Só leitura: nada aqui grava dados (o "Fazer backup" só exporta uma cópia, como nos Ajustes).
import { state } from '../store.js';
import { html, ic, setHTML, alertDialog } from '../ui.js';
import { openSearch } from '../search.js';
import { openSettings, doExport } from '../sheets.js';
import { summarize, mergeAcc, fmtHours, CAT_IDS, periodRange } from '../summary.js';
import { isTopTask, effectiveDue, daysToDue } from '../tasks.js';
import { commitmentOccs, inHistory } from '../schedule.js';
import { allPlaceVisitStats, agoLabel } from '../places.js';
import { DAY, startOfDay, addDays, dateKey, dayLabel, fmtHM, fmtDateShort, WD_LETTER } from '../time.js';
import { haptic } from '../util.js';

const HUB = ['summary', 'tasks', 'notes', 'history', 'commitments']; // telas que abrem daqui
// o iPhone só mostra o efeito de toque (:active) onde há um ouvinte de toque; este não faz nada além disso
const TOUCH_FEEDBACK = () => {};
const STALE_BACKUP = 14 * DAY; // o mesmo prazo do lembrete de backup da Agenda
const n1 = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const word = (n, one, many) => (n === 1 ? one : many);
/** "hoje", "ontem", "22 dez" */
const whenShort = (t, now) => {
  const d = dayLabel(t, now);
  return d === 'Hoje' || d === 'Ontem' ? d.toLowerCase() : fmtDateShort(t, now);
};

// ---------- os números (baratos: só contas em memória) ----------

/** horas em programas (locais e eventos) nos últimos 7 dias — o mesmo período com que a tela Resumo abre — e por dia */
function weekPrograms(now) {
  const { from } = periodRange('7d', now);
  const cur = summarize(state, from, now, now);
  const acc = mergeAcc([...CAT_IDS, 'none'].map((c) => cur.get(`cat:${c}`)));
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(from, i);
    return { d, ms: acc.byDay.get(dateKey(d)) || 0, future: d > startOfDay(now), today: d === startOfDay(now) };
  });
  return { ms: acc.ms, count: acc.count, days };
}

/** To do: pendentes (só as tarefas principais, como na aba) e o que vence logo */
function todoStats(now) {
  const kids = new Map();
  for (const t of state.tasks) if (t.parentId) { if (!kids.has(t.parentId)) kids.set(t.parentId, []); kids.get(t.parentId).push(t); }
  const pending = state.tasks.filter((t) => isTopTask(t) && !t.done);
  let late = 0;
  let today = 0;
  let tomorrow = 0;
  for (const t of pending) {
    const due = effectiveDue(t, kids.get(t.id) || []);
    if (!due) continue;
    const d = daysToDue({ due }, now);
    if (d < 0) late++;
    else if (d === 0) today++;
    else if (d === 1) tomorrow++;
  }
  return { pending: pending.length, late, today, tomorrow };
}

/** Histórico: os mesmos números do topo da aba (locais visitados, eventos feitos) e o último registro */
function historyStats(now) {
  const visited = state.places.filter((p) => p.visited).length;
  const events = state.history.filter((h) => h.kind === 'event').length;
  let last = null;
  for (const h of state.history) if (inHistory(h.kind) && h.source !== 'import' && (!last || h.at > last.at)) last = h;
  let lastName = '';
  if (last) {
    const ev = last.kind === 'event' ? state.events.find((e) => e.id === last.refId) : null;
    const place = last.kind !== 'event' ? state.places.find((p) => p.id === (last.placeId || last.refId)) : null;
    lastName = ev?.name || place?.name || last.title || '';
  }
  const ago = last ? agoLabel(Math.max(0, Math.round((startOfDay(now) - startOfDay(last.at)) / DAY))) : '';
  return { visited, events, lastName, ago };
}

/** Compromissos: os ativos e o próximo que ainda vai começar ("Terapia hoje 19:00") */
function commitmentStats(now) {
  const active = state.commitments.filter((c) => !c.ended);
  let next = null;
  for (const c of active) {
    for (const o of commitmentOccs(c, now, now + 32 * DAY, now)) {
      if (o.start <= now || o.status === 'missed' || o.status === 'done') continue;
      if (!next || o.start < next.start) next = o;
    }
  }
  return { active: active.length, next };
}

/** backup: "Backup: hoje", "Backup: há 3 dias", "Sem backup ainda" (curto, cabe ao lado do botão) */
function backupStats(now) {
  const t = state.settings.lastBackupAt;
  if (!t) return { label: 'Sem backup ainda', stale: true };
  const days = Math.max(0, Math.round((startOfDay(now) - startOfDay(t)) / DAY));
  return { label: `Backup: ${days === 0 ? 'hoje' : days === 1 ? 'ontem' : `há ${days} dias`}`, stale: now - t > STALE_BACKUP };
}

function noteStats(now) {
  let last = 0;
  for (const n of state.notes) last = Math.max(last, n.updatedAt || n.createdAt || 0);
  return { count: state.notes.length, last: last ? whenShort(last, now) : '' };
}

function glanceStats(now) {
  let visits = 0;
  for (const v of allPlaceVisitStats(state, now).values()) visits += v.count;
  return { places: state.places.length, visits, notes: state.notes.length };
}

// ---------- desenho ----------

const stat = (n, label) => html`<span class="yh-stat"><b>${n}</b><small>${label}</small></span>`;

function tile({ go, kind, icon, name, stats, detail = '', tone = '', label }) {
  return html`<button type="button" class="yh-tile yk-${kind}" data-you="${go}" aria-label="${label}">
    <span class="yh-head">${ic(icon, 'i')}<span class="yh-name">${name}</span></span>
    <span class="yh-stats">${stats}</span>
    ${detail ? html`<span class="yh-detail ${tone ? `tone-${tone}` : ''}">${detail}</span>` : ''}
  </button>`;
}

function heroTile(w) {
  const value = w.ms < 60_000 ? '0h' : fmtHours(w.ms);
  const max = Math.max(...w.days.map((d) => d.ms), 60 * 60_000); // 1h no mínimo: pouca coisa não enche a barra
  const what = w.count ? `em ${n1(w.count, 'programa', 'programas')}` : 'em programas';
  return html`<button type="button" class="yh-tile yh-hero yk-summary" data-you="summary" aria-label="Resumo: ${value} ${what} nos últimos 7 dias">
    <span class="yh-head">${ic('chart', 'i')}<span class="yh-name">Resumo</span></span>
    <span class="yh-hero-body">
      <span class="yh-hero-v"><b>${value}</b><small>${what}</small><span class="yh-detail">últimos 7 dias</span></span>
      <span class="yh-bars" aria-hidden="true">${w.days.map((d) => {
        const h = d.ms ? Math.max(8, Math.round((d.ms / max) * 100)) : 0;
        return html`<span class="yh-bar ${d.today ? 'today' : ''} ${d.future ? 'future' : ''}"><span class="yh-bar-t"><i style="height:${h}%"></i></span><small>${WD_LETTER[new Date(d.d).getDay()]}</small></span>`;
      })}</span>
    </span>
  </button>`;
}

function todoDetail(t) {
  if (t.late) return { detail: `${n1(t.late, 'atrasada', 'atrasadas')}${t.today ? ` · ${t.today} hoje` : ''}`, tone: 'late' };
  if (t.today) return { detail: `${t.today} ${word(t.today, 'vence', 'vencem')} hoje`, tone: 'today' };
  if (t.tomorrow) return { detail: `${t.tomorrow} ${word(t.tomorrow, 'vence', 'vencem')} amanhã`, tone: 'soon' };
  return { detail: t.pending ? 'nada vence hoje' : 'tudo em dia', tone: '' };
}

function hubHTML(now) {
  const g = glanceStats(now);
  const w = weekPrograms(now);
  const t = todoStats(now);
  const n = noteStats(now);
  const h = historyStats(now);
  const c = commitmentStats(now);
  const bk = backupStats(now);
  const td = todoDetail(t);
  const nextTxt = c.next ? `${c.next.title} ${dayLabel(c.next.start, now).toLowerCase()} ${fmtHM(c.next.start)}` : '';
  const histTxt = h.lastName ? `último: ${h.lastName}${h.ago ? `, ${h.ago}` : ''}` : 'o que você fizer aparece lá';
  return html`
    <div class="yh-glance" role="group" aria-label="Seus números">
      <span><b>${g.places}</b> ${word(g.places, 'local', 'locais')}</span>
      <span><b>${g.visits}</b> ${word(g.visits, 'visita', 'visitas')}</span>
      <span><b>${g.notes}</b> ${word(g.notes, 'nota', 'notas')}</span>
    </div>
    ${heroTile(w)}
    <div class="yh-grid">
      ${tile({ go: 'tasks', kind: 'tasks', icon: 'checklist', name: 'To do', stats: stat(t.pending, word(t.pending, 'pendente', 'pendentes')), ...td, label: `To do: ${n1(t.pending, 'pendente', 'pendentes')}, ${td.detail}` })}
      ${tile({ go: 'notes', kind: 'notes', icon: 'notebook', name: 'Notas', stats: stat(n.count, word(n.count, 'nota', 'notas')), detail: n.count ? `última ${n.last}` : 'escreva a primeira', label: `Notas: ${n1(n.count, 'nota', 'notas')}${n.count ? `, última ${n.last}` : ''}` })}
      ${tile({ go: 'history', kind: 'history', icon: 'history', name: 'Histórico', stats: html`${stat(h.visited, word(h.visited, 'local', 'locais'))}${stat(h.events, word(h.events, 'evento', 'eventos'))}`, detail: histTxt, label: `Histórico: ${n1(h.visited, 'local visitado', 'locais visitados')} e ${n1(h.events, 'evento feito', 'eventos feitos')}` })}
      ${tile({ go: 'commitments', kind: 'commitments', icon: 'repeat', name: 'Compromissos', stats: stat(c.active, word(c.active, 'ativo', 'ativos')), detail: nextTxt || (c.active ? 'nada nos próximos dias' : 'cadastre sua rotina'), label: `Compromissos: ${n1(c.active, 'ativo', 'ativos')}${nextTxt ? `, próximo: ${nextTxt}` : ''}` })}
    </div>
    <div class="yh-list">
      <button type="button" class="yh-row" data-you="settings">
        <span class="yh-ic yk-settings">${ic('gear', 'i')}</span>
        <span class="yh-row-main"><span class="yh-row-t">Ajustes</span><span class="yh-row-s">Layout, backup e notificações</span></span>
        ${ic('chevR', 'i sm yh-chev')}
      </button>
      <div class="yh-row yh-backup ${bk.stale ? 'stale' : ''}">
        <span class="yh-ic yk-backup">${ic(bk.stale ? 'alert' : 'shield', 'i')}</span>
        <span class="yh-row-main"><span class="yh-row-t">${bk.label}</span>${bk.stale ? html`<span class="yh-row-s">Guarde uma cópia</span>` : ''}</span>
        <button type="button" class="btn tinted sm yh-bk-btn" data-you="backup">Fazer backup</button>
      </div>
    </div>`;
}

export function createYouView({ show } = {}) {
  let root;
  let hub;
  let renderedAt = 0;
  const render = () => {
    renderedAt = Date.now();
    setHTML(hub, hubHTML(renderedAt));
  };

  async function onClick(e) {
    if (e.target.closest('button[data-act="search"]')) { openSearch({ show }); return; }
    const b = e.target.closest('[data-you]');
    if (!b) return;
    const go = b.dataset.you;
    if (go === 'settings') { openSettings(); return; }
    if (go === 'backup') {
      if (b.disabled) return;
      b.disabled = true;
      try { await doExport(); } catch (err) { alertDialog({ title: 'Falha ao exportar', message: err?.message || String(err) }); } finally { b.disabled = false; }
      return;
    }
    if (HUB.includes(go)) { haptic(); show?.(go); }
  }

  return {
    id: 'you',
    mount(el) {
      root = el;
      root.classList.add('you-view');
      // o cabeçalho é desenhado uma vez só (o visual moderno acrescenta coisas nele); só os cartões mudam
      setHTML(root, html`<header class="vh"><div class="vh-row"><h1>Você</h1><div class="vh-right"><button type="button" class="icon-btn yh-search" data-act="search" aria-label="Buscar">${ic('search', 'i sm')}</button></div></div></header>
        <div class="yh" data-ref="hub"></div>`);
      hub = root.querySelector('[data-ref="hub"]');
      root.addEventListener('click', onClick);
      document.addEventListener('touchstart', TOUCH_FEEDBACK, { passive: true }); // cartões, barra e "‹ Você"
    },
    update() { render(); },
    // voltando de uma das telas: números de agora (o "próximo compromisso" muda com a hora)
    onShow() { if (Date.now() - renderedAt > 20_000) render(); },
  };
}
