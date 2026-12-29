// Layout 3: tela "Hoje" — o que importa agora, num olhar só. Em ordem:
//  1) Agora: o que está acontecendo (tempo que falta, "Terminei agora") — ou "Livre agora";
//  2) A seguir: os próximos 1–2 da agenda de hoje (ou o próximo dos 7 dias seguintes), com contagem regressiva;
//  3) Ir para…: as regiões mais usadas no "Ir para", com um toque (+ "Outra região…");
//  4) Hoje na agenda: a lista do dia; 5) Tarefas que vencem em até 3 dias (ou atrasadas);
//  6) Ideias para sair: locais ainda não visitados (★ > 👍 > ♥ > mais novos); 7) Sua semana (horas em programas);
//  8) Última nota.
// Só leitura dos dados: tudo o que muda é feito pelas mesmas funções das outras telas, e só por um toque seu.
// Esta tela só existe no Layout 3 (o app.js só a monta lá); o visual fica em css/layout3-today.css.
import { state, setTaskDone, newUndoStep, getPhoto, mainPhotoId, updateSettings, undo, redo, canUndo, canRedo, onUndoChange } from '../store.js';
import { html, ic, setHTML, toast, shake, confirmDialog } from '../ui.js';
import { expand, occByKey, colorOf, FREQ_LABEL } from '../schedule.js';
import { summarize, mergeAcc, fmtHours, CAT_IDS, CAT_NAMES, periodRange } from '../summary.js';
import { catsOf, dueInfo, subtasksOf, isTopTask, doneChanges, progressOf, noteTitle, noteExcerpt, blockerOf } from '../tasks.js';
import { regionById, regionsOf, subsOf, placeArea } from '../places.js';
import { KIND_ICON } from '../icons.js';
import { haptic, hueOf, initials, catLabel, collator, isIOS, isStandalone } from '../util.js';
import {
  MIN, startOfDay, addDays, roundUp, dateKey, fmtHM, fmtRange, fmtDur, dayLabel, dayDiff, WD_LONG, WD_LETTER, MONTHS,
} from '../time.js';
import { openOccurrenceSheet, openPlaceDetail, doExport } from '../sheets.js';
import { createGotoItem, lastGotoMinutes } from '../forms.js';
import { finishNow, addInSlot, findGap, openGapSheet, getGapHint, setGapHint, onGapHint } from '../reorg.js';
import { openRegionsManager } from '../regions.js';
import { upcomingByPlace } from '../rows.js';
import { openTaskForm } from './tasks.js';
import { openNoteEditor } from './notes.js';
import { openSearch } from '../search.js';

const SECS = ['greet', 'hint', 'now', 'next', 'goto', 'day', 'tasks', 'ideas', 'week', 'note'];
const MAX_CHIPS = 6;
const MAX_TASKS = 5;
const MAX_IDEAS = 8;
const short = (t, n = 26) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const reducedMotion = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

// ---------- textos de tempo ----------

/** "Bom dia" (5–12h), "Boa tarde" (12–18h), "Boa noite" */
function greeting(now) {
  const h = new Date(now).getHours();
  if (h >= 5 && h < 12) return 'Bom dia';
  if (h >= 12 && h < 18) return 'Boa tarde';
  return 'Boa noite';
}

/** "terça-feira, 29 de dezembro" */
function longDate(now) {
  const d = new Date(now);
  return `${WD_LONG[d.getDay()]}, ${d.getDate()} de ${MONTHS[d.getMonth()]}`;
}

/** quanto falta para começar: "em 45 min", "em 2h10", "amanhã, 09:00", "qui, 31 dez · 09:00" */
function untilPhrase(t, now) {
  const dd = dayDiff(t, now);
  if (dd <= 0) {
    const m = Math.ceil((t - now) / MIN);
    return m <= 0 ? 'agora' : `em ${fmtDur(m)}`;
  }
  if (dd === 1) return `amanhã, ${fmtHM(t)}`;
  return `${dayLabel(t, now).toLowerCase()} · ${fmtHM(t)}`;
}

/** quanto falta para terminar: "termina em 40 min", "até amanhã, 07:00", "até qui, 31 dez, 18:00" */
function endPhrase(end, now) {
  const m = Math.ceil((end - now) / MIN);
  if (m <= 0) return 'terminando';
  if (m <= 12 * 60) return `termina em ${fmtDur(m)}`;
  const dd = dayDiff(end, now);
  if (dd === 0) return `até ${fmtHM(end)}`;
  if (dd === 1) return `até amanhã, ${fmtHM(end)}`;
  return `até ${dayLabel(end, now).toLowerCase()}, ${fmtHM(end)}`;
}

/** "hoje, 14:32", "ontem, 09:10", "sáb, 26 dez" */
function relWhen(t, now) {
  const d = dayLabel(t, now);
  return d === 'Hoje' || d === 'Ontem' ? `${d.toLowerCase()}, ${fmtHM(t)}` : d.toLowerCase();
}

// ---------- o que mostrar ----------

/** a ocorrência é um "Ir para…" (horário avulso de deslocamento)? */
const isGoto = (o, items) => o.kind === 'item' && !!items.get(o.refId)?.goto;

function kindOf(o, items) {
  if (o.kind === 'event') return { icon: KIND_ICON.event, label: 'Evento' };
  if (o.kind === 'visit') return { icon: KIND_ICON.visit, label: 'Visita' };
  if (o.kind === 'item') return isGoto(o, items) ? { icon: 'map', label: 'Deslocamento' } : { icon: KIND_ICON.item, label: 'Horário avulso' };
  return { icon: KIND_ICON.commitment, label: o.recurring ? `Compromisso · ${(FREQ_LABEL[o.freq] || '').toLowerCase()}` : 'Compromisso' };
}

/** segunda linha de um item da agenda (como na lista de Afazeres) */
function subOf(o, items, places) {
  if (o.kind === 'event') return o.subtitle;
  if (o.kind === 'visit') return placeArea(state, places.get(o.placeId)) || 'Visita ao local';
  if (o.kind === 'item') return isGoto(o, items) ? 'Deslocamento' : o.subtitle || 'Horário avulso';
  return o.recurring ? `Compromisso ${(FREQ_LABEL[o.freq] || '').toLowerCase()}` : 'Compromisso';
}

const optTag = (o) => (o.opt && o.opt.of > 1 ? html`<span class="td-opt" title="Opção ${o.opt.letter} do Plano B">${o.opt.letter}</span>` : '');

/** a agenda de hoje e dos próximos 7 dias (uma expansão só, barata) */
function gather(now) {
  const t0 = startOfDay(now);
  const t1 = addDays(t0, 1);
  const occs = expand(state, t0, addDays(t0, 8), now).filter((o) => o.status !== 'missed');
  const today = occs.filter((o) => o.start < t1 && o.end > t0);
  // o que está acontecendo: o que começou por último vem primeiro (ex.: a reunião dentro do trabalho)
  const ongoing = today.filter((o) => o.status === 'ongoing').sort((a, b) => b.start - a.start || a.end - b.end);
  const upcoming = occs.filter((o) => o.status === 'planned' && o.start > now);
  const nextToday = upcoming.filter((o) => o.start < t1);
  return {
    t0, t1, today, ongoing, nextToday,
    next: nextToday.length ? nextToday.slice(0, 2) : upcoming.slice(0, 1),
    items: new Map((state.items || []).map((i) => [i.id, i])),
    places: new Map(state.places.map((p) => [p.id, p])),
  };
}

/** regiões mais usadas no "Ir para…" (as que ainda existem); sem histórico, as primeiras regiões */
function gotoRegions() {
  const count = new Map();
  const last = new Map();
  for (const it of state.items || []) {
    if (!it.goto || it.status === 'missed' || !regionById(state, it.goto)) continue;
    count.set(it.goto, (count.get(it.goto) || 0) + 1);
    last.set(it.goto, Math.max(last.get(it.goto) || 0, it.start || it.createdAt || 0));
  }
  const name = (id) => regionById(state, id)?.name || '';
  const used = [...count.keys()].sort((a, b) => count.get(b) - count.get(a) || last.get(b) - last.get(a) || collator.compare(name(a), name(b)));
  const ids = used.length ? used : [...regionsOf(state), ...subsOf(state)].map((r) => r.id);
  return ids.slice(0, MAX_CHIPS).map((id) => regionById(state, id));
}

/**
 * Tarefas que vencem em até 3 dias (ou atrasadas), só as de primeiro nível. O prazo é o da tarefa; se ela não
 * tiver, vale o da subtarefa pendente mais próxima — e aí a linha mostra essa subtarefa (é ela que vence).
 */
function dueTasks(now) {
  const out = [];
  for (const t of state.tasks || []) {
    if (!isTopTask(t) || t.done) continue;
    const subs = subtasksOf(state, t.id);
    if (t.due) {
      const info = dueInfo(t, now);
      if (info && info.n <= 3) out.push({ task: t, info, subs, parent: null });
      continue;
    }
    const s = subs.filter((x) => !x.done && x.due).sort((a, b) => a.due.localeCompare(b.due))[0];
    const info = s && dueInfo(s, now);
    if (info && info.n <= 3) out.push({ task: s, info, subs, parent: t });
  }
  return out.sort((a, b) => a.info.n - b.info.n || (b.task.favorite ? 1 : 0) - (a.task.favorite ? 1 : 0) || (a.task.createdAt || 0) - (b.task.createdAt || 0));
}

/**
 * Locais ainda não visitados: ★ favoritos, depois 👍, depois ♥ Date, depois os cadastrados mais recentemente.
 * Ficam de fora os 👎 e os que já estão marcados na agenda (aí já não são só uma ideia).
 */
function ideaPlaces(now) {
  const planned = upcomingByPlace(now);
  const rank = (p) => (p.favorite ? 4 : 0) + (p.liked ? 2 : 0) + (p.isDate ? 1 : 0);
  return state.places.filter((p) => !p.visited && !p.disliked && !planned.has(p.id))
    .sort((a, b) => rank(b) - rank(a) || (b.createdAt || 0) - (a.createdAt || 0))
    .slice(0, MAX_IDEAS);
}

// ---------- foto nítida nos cartões de ideias ----------
// A miniatura gravada tem 192px (fica borrada num cartão de 150px numa tela 3x). Carrega a foto cheia uma vez,
// reduz para ~600px e guarda só essa versão em memória; até lá, fica a miniatura.
const cardPhotos = new Map(); // id da foto -> dataURL ('' = não deu, fica a miniatura)
const photoQueue = [];
const photoPending = new Set(); // na fila ou carregando
let photoBusy = false;

function shrink(src, max) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * s));
      c.height = Math.max(1, Math.round(img.naturalHeight * s));
      const ctx = c.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => reject(new Error('foto'));
    img.src = src;
  });
}

function swapPhotos(root, pid, url) {
  root.querySelectorAll('img[data-ph]').forEach((img) => { if (img.dataset.ph === pid && img.getAttribute('src') !== url) img.src = url; });
}

async function pumpPhotos(root) {
  if (photoBusy) return;
  photoBusy = true;
  try {
    while (photoQueue.length) {
      const pid = photoQueue.shift();
      let url = '';
      try {
        const full = await getPhoto(pid);
        if (full) {
          url = await shrink(full, 600);
          const pre = new Image(); // decodifica antes de trocar (sem piscar)
          pre.src = url;
          await pre.decode?.().catch(() => {});
        }
      } catch { url = ''; }
      cardPhotos.set(pid, url);
      photoPending.delete(pid);
      if (url) swapPhotos(root, pid, url);
      await sleep(30); // uma de cada vez, sem travar a rolagem
    }
  } finally {
    photoBusy = false;
  }
}

function upgradePhotos(root) {
  root.querySelectorAll('img[data-ph]').forEach((img) => {
    const pid = img.dataset.ph;
    const url = cardPhotos.get(pid);
    if (url) { if (img.getAttribute('src') !== url) img.src = url; return; }
    if (url === undefined && !photoPending.has(pid)) { photoPending.add(pid); photoQueue.push(pid); }
  });
  if (photoQueue.length) pumpPhotos(root);
}

// ---------- tela ----------

export function createTodayView({ show } = {}) {
  let root;
  const els = {};
  const last = new Map(); // seção -> último HTML (só reescreve o que mudou: sem piscar, sem perder a rolagem)
  let lastMinute = -1;
  let stale = false;
  let showPast = false; // "Hoje na agenda": mostrar também os itens que já passaram, mais cedo
  // o que cria ou muda horários vai um de cada vez (um toque duplo não cria dois "Ir para");
  // as tarefas têm a trava de cada uma (dá para marcar duas seguidas, rápido)
  const LOCKED = new Set(['finish', 'goto-other', 'gap']);
  let busy = false;
  // o que acabou de ser criado por um toque aqui (o "Ir para…"): pisca no lugar onde aparece, sem aviso de mudança
  let flashKey = null;
  let flashUntil = 0;
  const checking = new Set();

  const head = (title, link = null, extra = '', cap = '') => html`<div class="td-h"><h2>${title}${extra}</h2>${link ? html`<button type="button" class="td-link" data-act="${link[0]}">${link[1]}</button>` : cap ? html`<span class="td-cap">${cap}</span>` : ''}</div>`;

  // 0) Avisos que a Agenda mostra ao abrir o app (no Layout 3 o app abre aqui): instalar, dados recuperados, backup
  function hintHTML(now) {
    const parts = [];
    const st = state.settings;
    if (isIOS() && !isStandalone() && !st.installHintDismissed) {
      parts.push(html`<div class="hint-card">
        <div class="hint-ic">${ic('share', 'i')}</div>
        <div class="hint-txt"><b>Instale no iPhone:</b> toque em <b>Compartilhar</b> ${ic('share', 'i xs')} e depois em <b>“Adicionar à Tela de Início”</b>. Use sempre pelo ícone — os dados do Safari e do app instalado ficam separados.</div>
        <button type="button" class="hint-x" data-act="dismiss-hint" aria-label="Fechar aviso">${ic('x', 'i sm')}</button>
      </div>`);
    }
    if (state.restoredFromMirror) {
      parts.push(html`<div class="hint-card ok"><div class="hint-ic">${ic('shield', 'i')}</div><div class="hint-txt">Seus dados foram recuperados da cópia de segurança local.</div><button type="button" class="hint-x" data-act="dismiss-restored" aria-label="Fechar aviso">${ic('x', 'i sm')}</button></div>`);
    }
    // lembrete de backup: só depois de já haver bastante coisa cadastrada (as mesmas regras da Agenda)
    const total = state.places.length + state.events.length + state.commitments.length + state.items.length;
    const stale = !st.lastBackupAt || now - st.lastBackupAt > 14 * 24 * 3600e3;
    if (!parts.length && total >= 8 && stale && now > (st.backupSnoozeUntil || 0)) {
      parts.push(html`<div class="hint-card">
        <div class="hint-ic">${ic('shield', 'i')}</div>
        <div class="hint-txt"><b>Hora de um backup.</b> ${st.lastBackupAt ? 'Faz mais de 2 semanas desde o último.' : 'Você ainda não fez nenhum.'} Seus dados ficam só neste iPhone — guarde uma cópia no app Arquivos / iCloud Drive.
          <div class="hint-actions"><button type="button" class="btn tinted sm" data-act="backup-now">Fazer backup</button><button type="button" class="btn plain sm" data-act="backup-later">Depois</button></div>
        </div>
      </div>`);
    }
    return parts.length ? html`${parts}` : '';
  }

  // 1) Agora
  function nowHTML(d, now) {
    if (!d.ongoing.length) {
      const nx = d.nextToday[0];
      const night = new Date(now).getHours() >= 18 || new Date(now).getHours() < 5;
      return html`${head('Agora')}
        <div class="td-free ${night ? 'night' : 'day'}">
          <span class="td-free-ic">${ic(night ? 'moon' : 'sun', 'i')}</span>
          <div class="td-free-txt"><div class="td-free-t">Livre agora</div>
            <div class="td-free-s">${nx ? html`Até ${fmtHM(nx.start)} · ${nx.title}` : 'Nada mais na agenda hoje'}</div></div>
        </div>`;
    }
    const [o, ...others] = d.ongoing;
    const place = (o.kind === 'visit' || o.kind === 'event') && o.placeId ? d.places.get(o.placeId) : null;
    const k = kindOf(o, d.items);
    const sub = o.kind === 'event' ? o.subtitle : o.kind === 'visit' ? placeArea(state, place) : o.kind === 'item' && !isGoto(o, d.items) ? o.subtitle : '';
    const pct = Math.round(Math.min(1, Math.max(0, (now - o.start) / Math.max(1, o.end - o.start))) * 1000) / 10;
    return html`${head('Agora', null, html`<span class="td-live" aria-hidden="true"></span>`)}
      <div class="td-hero c-${colorOf(o)} ${place?.thumb ? 'has-ph' : ''}" role="button" tabindex="0" data-key="${o.key}" aria-label="${o.title}: agora, ${endPhrase(o.end, now)}">
        ${place?.thumb ? html`<img class="td-amb" src="${place.thumb}" alt="" aria-hidden="true">` : ''}
        <div class="td-kind">${ic(k.icon, 'i xs')}<span>${k.label}</span>${optTag(o)}</div>
        <div class="td-hero-main">
          <div class="td-hero-txt">
            <div class="td-hero-title">${o.title}</div>
            ${sub ? html`<div class="td-hero-sub">${o.kind === 'event' ? ic('pin', 'i xs') : ''}<span>${sub}</span></div>` : ''}
          </div>
          ${place?.thumb ? html`<img class="td-hero-ph" src="${place.thumb}" alt="">` : ''}
        </div>
        <div class="td-hero-time"><span class="td-range">${fmtRange(o.start, o.end)}</span><span class="td-left">${endPhrase(o.end, now)}</span></div>
        <div class="td-prog" role="progressbar" aria-label="Tempo decorrido" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}"><i style="width:${pct}%"></i></div>
        <div class="td-hero-acts">
          <button type="button" class="td-finish" data-act="finish" data-key="${o.key}">${ic('stop', 'i sm', true)}<span>Terminei agora</span></button>
        </div>
        ${others.length ? html`<div class="td-also">${others.map((x) => html`<button type="button" class="td-also-row c-${colorOf(x)}" data-key="${x.key}">
            <span class="td-dot"></span><span class="td-also-t">${optTag(x)}${x.title}</span><span class="td-also-e">${endPhrase(x.end, now)}</span>${ic('chevR', 'i xs muted')}</button>`)}</div>` : ''}
      </div>`;
  }

  // 2) A seguir
  function nextHTML(d, now) {
    let gap = '';
    const gh = getGapHint(); // depois de "Terminei agora": dá para adiantar o que vem depois (como na agenda)
    if (gh) {
      const g = findGap(gh.from, { excludeKey: gh.excludeKey });
      // só se o espaço for de hoje e o próximo ainda não tiver começado (o tempo passa; outro dia é na Agenda)
      if (g && g.from === gh.from && dayDiff(g.from, now) === 0 && g.next && g.next.start > now) {
        gap = html`<div class="td-gap"><button type="button" class="td-gap-go" data-act="gap">${ic('arrowUp', 'i sm')}<span>Adiantar “${short(g.next.title, 22)}”</span><small>${fmtDur(g.gap / MIN)} livres</small></button>
          <button type="button" class="td-gap-x" data-act="gap-close" aria-label="Deixar o espaço">${ic('x', 'i sm')}</button></div>`;
      }
    }
    if (!d.next.length) {
      return html`${head('A seguir')}${gap}<div class="td-empty">${ic('calendar', 'i')}<span>Nada na agenda nos próximos 7 dias. Para marcar algo, toque no +.</span></div>`;
    }
    return html`${head('A seguir')}${gap}
      <div class="td-next n${d.next.length}">${d.next.map((o) => {
        const sameDay = dayDiff(o.start, now) === 0;
        // onde (só para locais e eventos): compromissos e "Ir para" já dizem tudo no título
        const where = o.kind === 'event' ? o.subtitle : o.kind === 'visit' ? placeArea(state, d.places.get(o.placeId)) : '';
        return html`<button type="button" class="td-tile c-${colorOf(o)}" data-key="${o.key}">
          <span class="td-tile-when">${untilPhrase(o.start, now)}</span>
          <span class="td-tile-title">${optTag(o)}${o.title}</span>
          <span class="td-tile-sub"><span class="td-tile-time">${sameDay ? fmtRange(o.start, o.end) : `até ${fmtHM(o.end)}`}</span>${where ? html`<span class="td-tile-where">${ic('pin', 'i xxs')}<span>${where}</span></span>` : ''}</span>
        </button>`;
      })}</div>`;
  }

  // 3) Ir para…
  function gotoHTML(now) {
    if (!(state.regions || []).length) {
      return html`${head('Ir para…')}
        <button type="button" class="td-card td-hint" data-act="regions">
          <span class="td-hint-ic">${ic('map', 'i')}</span>
          <span class="td-hint-txt"><b>Cadastre suas regiões</b><span>Em Ajustes → Regiões. As mais usadas no “Ir para…” ficam aqui, a um toque.</span></span>
          ${ic('chevR', 'i sm muted')}
        </button>`;
    }
    // o que um toque cria: "Ir para <região>" a partir de agora, com a última duração escolhida
    const cap = `${fmtHM(roundUp(now, 5))} · ${fmtDur(lastGotoMinutes())}`;
    return html`${head('Ir para…', null, '', cap)}
      <div class="td-chips" data-hscroll="chips">${gotoRegions().map((r) => html`<button type="button" class="td-chip" data-goto="${r.id}">${ic(r.kind === 'sub' ? 'pin' : 'map', 'i sm')}<span>${r.name}</span></button>`)}
        <button type="button" class="td-chip more" data-act="goto-other">${ic('search', 'i sm')}<span>Outra região…</span></button></div>`;
  }

  // 4) Hoje na agenda
  function dayHTML(d, now) {
    if (!d.today.length) return '';
    const past = d.today.filter((o) => o.end <= now);
    const hide = !showPast && d.today.length > 6 && past.length > 2 ? new Set(past.slice(0, past.length - 2).map((o) => o.key)) : null;
    const rows = hide ? d.today.filter((o) => !hide.has(o.key)) : d.today;
    const nHidden = hide ? hide.size : 0;
    const canFold = showPast && d.today.length > 6 && past.length > 2;
    return html`${head('Hoje na agenda', ['agenda', 'Ver agenda'])}
      <div class="td-card td-list">
        ${nHidden || canFold ? html`<button type="button" class="td-row td-fold ${canFold ? 'open' : ''}" data-act="more-done" aria-expanded="${canFold ? 'true' : 'false'}">
            <span class="td-fold-ic">${ic('chevDown', 'i xs')}</span><span class="td-fold-t">${canFold ? 'Esconder os de mais cedo' : plural(nHidden, 'item mais cedo', 'itens mais cedo')}</span></button>` : ''}
        ${rows.map((o) => {
          const st = o.status === 'done' ? ic('checkCircleFill', 'i ok')
            : o.status === 'ongoing' ? html`<span class="badge live">Agora</span>`
              : o.status === 'choose' ? html`<span class="td-choose">Escolha</span>` : '';
          return html`<button type="button" class="td-row st-${o.status} c-${colorOf(o)}" data-key="${o.key}">
            <span class="td-row-time"><b>${fmtHM(o.start)}</b><small>${fmtHM(o.end)}</small></span>
            <span class="td-row-bar"></span>
            <span class="td-row-main"><span class="td-row-title">${optTag(o)}${o.title}</span><span class="td-row-sub">${ic(kindOf(o, d.items).icon, 'i xxs')}<span>${subOf(o, d.items, d.places)}</span></span></span>
            ${st}</button>`;
        })}
      </div>`;
  }

  // 5) Tarefas
  function tasksHTML(now) {
    const list = dueTasks(now);
    if (!list.length) return '';
    const cats = new Map(catsOf(state, 'task').map((c) => [c.id, c.name]));
    return html`${head('Tarefas', ['tasks', 'Ver To do'])}
      <div class="td-card td-tasks">${list.slice(0, MAX_TASKS).map((x) => {
        const t = x.task;
        let ctx = '';
        if (x.parent) {
          const i = x.subs.findIndex((s) => s.id === t.id);
          ctx = x.parent.steps ? `${x.parent.title} · etapa ${i + 1} de ${x.subs.length}` : x.parent.title;
        } else {
          const pr = progressOf(x.subs);
          ctx = [cats.get(t.catId), pr.total ? `${pr.done}/${pr.total}` : ''].filter(Boolean).join(' · ');
        }
        const blocker = x.parent ? blockerOf(x.parent, x.subs, t.id) : null; // etapa que ainda não pode ser marcada
        return html`<div class="td-task ${blocker ? 'locked' : ''}" role="button" tabindex="0" data-act="open-task" data-id="${t.id}" aria-label="${t.title}, ${x.info.label}${blocker ? `, depois de ${blocker.title}` : ''}">
          ${blocker
            ? html`<span class="td-chk td-lock" aria-hidden="true">${ic('lock', 'i sm')}</span>`
            : html`<button type="button" class="td-chk" data-act="task-done" data-id="${t.id}" aria-label="Marcar “${t.title}” como feita"><span class="off">${ic('checkCircle', 'i')}</span><span class="on">${ic('checkCircleFill', 'i')}</span></button>`}
          <span class="td-task-main"><span class="td-task-title">${t.title}</span>
            <span class="td-task-sub"><span class="td-due ${x.info.tone}">${x.info.label}</span>${blocker ? html`<span class="td-task-ctx">depois de “${blocker.title}” · ${x.parent.title}</span>` : ctx ? html`<span class="td-task-ctx">${ctx}</span>` : ''}</span></span>
          ${t.favorite ? html`<span class="td-task-fav" aria-label="Favorita">${ic('star', 'i xs', true)}</span>` : ''}
        </div>`;
      })}</div>`;
  }

  // 6) Ideias para sair
  function ideasHTML(now) {
    const list = ideaPlaces(now);
    if (!list.length) return '';
    return html`${head('Ideias para sair', ['explore', 'Ver locais'])}
      <div class="td-ideas" data-hscroll="ideas">${list.map((p) => {
        const pid = p.thumb ? mainPhotoId(p) : null;
        const meta = catLabel(p.category) || placeArea(state, p) || 'Sem categoria';
        return html`<button type="button" class="td-idea c-${p.category || 'none'}" data-act="place" data-id="${p.id}" aria-label="${p.name}">
          <span class="td-idea-ph">${p.thumb
            ? html`<img src="${p.thumb}" alt="" ${pid ? html`data-ph="${pid}"` : ''} loading="lazy" decoding="async">`
            : html`<span class="td-idea-init" style="--h:${hueOf(p.name)}">${initials(p.name)}</span>`}
            ${p.favorite || p.isDate ? html`<span class="td-marks">${p.favorite ? html`<span class="td-mark star" aria-label="Favorito">${ic('star', 'i xxs', true)}</span>` : ''}${p.isDate ? html`<span class="td-mark heart" aria-label="Date">${ic('heart', 'i xxs', true)}</span>` : ''}</span>` : ''}
          </span>
          <span class="td-idea-body"><span class="td-idea-name">${p.name}</span><span class="td-idea-meta"><span class="td-dot"></span><span>${meta}</span></span></span>
        </button>`;
      })}</div>`;
  }

  // 7) Últimos 7 dias (programas: locais e eventos, por classificação — o mesmo período com que o Resumo abre)
  function weekHTML(now) {
    const { from } = periodRange('7d', now);
    const cur = summarize(state, from, now, now);
    const cats = [...CAT_IDS, 'none'].map((c) => ({ c, acc: cur.get(`cat:${c}`) })).filter((x) => x.acc?.ms > 0).sort((a, b) => b.acc.ms - a.acc.ms);
    const total = mergeAcc(cats.map((x) => x.acc));
    if (!total.ms) return '';
    const max = cats[0].acc.ms;
    // um tracinho por dia (os 7 últimos, terminando hoje), empilhado pelas classificações
    const days = [];
    for (let i = 0; i < 7; i++) days.push(addDays(from, i));
    const dayMax = Math.max(...days.map((t) => total.byDay.get(dateKey(t)) || 0), 1);
    const todayKey = dateKey(now);
    return html`${head('Últimos 7 dias', ['summary', 'Ver resumo'])}
      <div class="td-card td-week" role="button" tabindex="0" data-act="summary" aria-label="Últimos 7 dias: ${fmtHours(total.ms)} em programas. Abrir o Resumo">
        <div class="td-week-top">
          <div><div class="td-week-total">${fmtHours(total.ms)}</div><div class="td-week-cap">em programas · ${plural(total.count, 'saída', 'saídas').replace(' ', '\u00a0')}</div></div>
          <div class="td-spark" aria-hidden="true">${days.map((t) => {
            const k = dateKey(t);
            const future = t > now;
            const segs = cats.map((x) => ({ c: x.c, ms: x.acc.byDay.get(k) || 0 })).filter((s) => s.ms > 0);
            return html`<span class="td-spark-d ${k === todayKey ? 'today' : ''} ${future ? 'future' : ''}">
              <span class="td-spark-bar">${segs.map((s) => html`<i class="c-${s.c}" style="height:${Math.max(6, Math.round((s.ms / dayMax) * 100))}%"></i>`)}</span>
              <small>${WD_LETTER[new Date(t).getDay()]}</small></span>`;
          })}</div>
        </div>
        <div class="td-cats">${cats.slice(0, 3).map((x) => html`<div class="td-cat c-${x.c}">
            <span class="td-cat-n"><span class="td-dot"></span>${CAT_NAMES[x.c]}</span>
            <span class="td-cat-bar"><i style="width:${Math.max(3, Math.round((x.acc.ms / max) * 100))}%"></i></span>
            <b>${fmtHours(x.acc.ms)}</b></div>`)}</div>
      </div>`;
  }

  // 8) Última nota
  function noteHTML(now) {
    const n = (state.notes || []).reduce((a, b) => ((b.updatedAt || b.createdAt || 0) > (a?.updatedAt || a?.createdAt || 0) ? b : a), null);
    if (!n) return '';
    const ex = noteExcerpt(n, 160);
    const edited = n.updatedAt && n.updatedAt - n.createdAt > 60e3;
    return html`${head('Última nota', ['notes', 'Ver notas'])}
      <button type="button" class="td-card td-note" data-act="note" data-id="${n.id}">
        <span class="td-note-ic">${ic('notebook', 'i sm')}</span>
        <span class="td-note-main">
          <span class="td-note-title">${noteTitle(n)}</span>
          ${ex ? html`<span class="td-note-ex">${ex}</span>` : ''}
          <span class="td-note-when">${edited ? 'editada' : 'criada'} ${relWhen(edited ? n.updatedAt : n.createdAt, now)}</span>
        </span>
        ${n.thumb ? html`<img class="td-note-ph" src="${n.thumb}" alt="" loading="lazy" decoding="async">` : ''}
      </button>`;
  }

  function render() {
    if (!root) return;
    const now = Date.now();
    const d = gather(now);
    const out = {
      greet: html`<b>${greeting(now)}</b> · ${longDate(now)}`,
      hint: hintHTML(now),
      now: nowHTML(d, now),
      next: nextHTML(d, now),
      goto: gotoHTML(now),
      day: dayHTML(d, now),
      tasks: tasksHTML(now),
      ideas: ideasHTML(now),
      week: weekHTML(now),
      note: noteHTML(now),
    };
    const changed = SECS.filter((k) => last.get(k) !== String(out[k] || ''));
    // listas que rolam para o lado (regiões, ideias) não voltam para o começo quando a seção é redesenhada
    const keep = new Map();
    for (const k of changed) els[k].querySelectorAll('[data-hscroll]').forEach((x) => { if (x.scrollLeft) keep.set(x.dataset.hscroll, x.scrollLeft); });
    for (const k of changed) {
      const h = String(out[k] || '');
      last.set(k, h);
      els[k].hidden = !h;
      setHTML(els[k], h);
      els[k].querySelectorAll('[data-hscroll]').forEach((x) => { if (keep.has(x.dataset.hscroll)) x.scrollLeft = keep.get(x.dataset.hscroll); });
      if (k === 'ideas' && h) upgradePhotos(els.ideas);
    }
    lastMinute = Math.floor(now / MIN);
    stale = false;
    flashNew();
  }

  /** destaca (por 1,6 s) os cartões/linhas do item recém-criado: em "A seguir" e em "Hoje na agenda" */
  function flashNew() {
    if (!flashKey || !root) return;
    if (Date.now() > flashUntil) { flashKey = null; return; }
    root.querySelectorAll('[data-key]').forEach((x) => { if (x.dataset.key === flashKey) x.classList.add('td-flash'); });
  }

  // ---------- ações (sempre por um toque seu) ----------

  async function finish(key) {
    const occ = occByKey(state, key, Date.now());
    if (!occ || occ.status !== 'ongoing') return;
    newUndoStep();
    const end = await finishNow(occ); // encurta até agora; se abrir um espaço, "A seguir" oferece adiantar
    if (end == null) { toast(`“${short(occ.title)}” já está no fim (termina às ${fmtHM(occ.end)})`, { icon: 'clock' }); return; }
    haptic();
  }

  async function gotoRegion(id) {
    newUndoStep();
    const saved = await createGotoItem(id, { start: roundUp(Date.now(), 5) }); // pergunta se bater com outro horário
    if (!saved) return;
    haptic();
    flashKey = `item:${saved.id}`; // aparece em "A seguir" e em "Hoje na agenda" e pisca ali (sem aviso: há ↶ na Agenda)
    flashUntil = Date.now() + 1600;
    flashNew();
  }

  async function checkTask(id, btn) {
    const t = state.tasks.find((x) => x.id === id);
    if (!t || t.done || checking.has(id)) return;
    const row = btn.closest('.td-task');
    const blocked = (b) => { shake(row || btn); toast(`Primeiro: “${b.title}”`, { icon: 'lock' }); };
    const r = doneChanges(state, id, true);
    if (r.blocked) { blocked(r.blocked); return; }
    checking.add(id);
    try {
      if (r.extra.length) { // como no To do: marcar a tarefa marca também as subtarefas que faltam — pergunta antes
        const names = r.extra.map((s) => `“${s.title}”`).join(', ');
        const ok = await confirmDialog({
          title: 'Marcar tudo como feito?',
          message: `${r.extra.length === 1 ? 'Falta a subtarefa' : `Faltam ${r.extra.length} subtarefas`}: ${names}. ${r.extra.length === 1 ? 'Ela também fica feita' : 'Elas também ficam feitas'}.`,
          ok: 'Marcar tudo',
        });
        if (!ok) return;
      }
      row?.classList.add('doing'); // o ✓ preenche antes de a linha sair
      if (!reducedMotion()) await sleep(280);
      newUndoStep();
      const res = await setTaskDone(id, true);
      if (res?.blocked) { row?.classList.remove('doing'); blocked(res.blocked); return; }
      haptic();
    } finally {
      checking.delete(id);
    }
  }

  async function onAct(act, el) {
    const id = el.dataset.id;
    switch (act) {
      case 'search': openSearch({ show }); return;
      case 'finish': await finish(el.dataset.key); return;
      case 'goto-other': await addInSlot('goto', { start: roundUp(Date.now(), 5) }); return;
      case 'regions': openRegionsManager(); return;
      case 'agenda': show?.('agenda', { date: Date.now() }); return; // "Ver agenda": o dia de hoje (no modo Dia)
      case 'explore': show?.('explore', { side: 'places' }); return; // "Ver locais": o lado Locais
      case 'tasks': case 'summary': case 'notes': show?.(act); return;
      case 'undo': setGapHint(null); haptic(); await undo(); return;
      case 'redo': setGapHint(null); haptic(); await redo(); return;
      case 'dismiss-hint': await updateSettings({ installHintDismissed: true }); return;
      case 'dismiss-restored': state.restoredFromMirror = false; render(); return;
      case 'backup-now': await doExport(); render(); return;
      case 'backup-later': await updateSettings({ backupSnoozeUntil: Date.now() + 7 * 24 * 3600e3 }); return;
      case 'task-done': await checkTask(id, el); return;
      case 'open-task': openTaskForm({ id }); return;
      case 'place': openPlaceDetail(id); return;
      case 'note': openNoteEditor({ id }); return;
      case 'more-done': showPast = !showPast; render(); return;
      case 'gap': {
        const h = getGapHint();
        const g = h && findGap(h.from, { excludeKey: h.excludeKey });
        const now = Date.now();
        // conferido na hora do toque: o espaço é de hoje e o próximo ainda não começou (senão a oferta só some)
        if (!g || dayDiff(g.from, now) !== 0 || !g.next || g.next.start <= now) { render(); return; }
        setGapHint(null);
        await openGapSheet(g);
        return;
      }
      case 'gap-close': setGapHint(null); return;
      default:
    }
  }

  async function onClick(e) {
    const t = e.target.closest('[data-act],[data-key],[data-goto]');
    if (!t || !root.contains(t)) return;
    const lock = !!t.dataset.goto || LOCKED.has(t.dataset.act);
    if (lock) {
      if (busy) return;
      busy = true;
    }
    try {
      if (t.dataset.act) await onAct(t.dataset.act, t);
      else if (t.dataset.goto) await gotoRegion(t.dataset.goto);
      else if (t.dataset.key) openOccurrenceSheet(t.dataset.key);
    } finally {
      if (lock) busy = false;
    }
  }

  return {
    id: 'today',
    mount(el) {
      root = el;
      root.classList.add('today-view');
      setHTML(root, html`<header class="vh">
          <div class="vh-row"><h1>Hoje</h1><div class="vh-right"><button type="button" class="icon-btn td-search" data-act="search" aria-label="Buscar">${ic('search')}</button></div></div>
          <span class="td-undo" data-ref="undo"><button type="button" class="icon-btn" data-act="undo" aria-label="Desfazer">${ic('undo')}</button><button type="button" class="icon-btn" data-act="redo" aria-label="Refazer">${ic('redo')}</button></span>
        </header>
        <div class="td intro">${SECS.map((k, i) => html`<div class="td-sec td-s-${k}" data-sec="${k}" style="--i:${i}" hidden></div>`)}</div>`);
      for (const k of SECS) els[k] = root.querySelector(`[data-sec="${k}"]`);
      root.addEventListener('click', onClick);
      root.addEventListener('touchstart', () => {}, { passive: true }); // no iPhone, o :active (toque afunda) só aparece com isto
      root.addEventListener('keydown', (e) => { // linhas que não são <button>: Enter/Espaço também abrem
        if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('[role=button]')) { e.preventDefault(); e.target.click(); }
      });
      onGapHint(() => { if (root.hidden) stale = true; else render(); });
      const syncUndo = () => { // ↶ ↷ só aparecem quando há o que desfazer/refazer
        const box = root.querySelector('[data-ref="undo"]');
        const [u, r] = box.querySelectorAll('button');
        u.disabled = !canUndo();
        r.disabled = !canRedo();
        box.hidden = !canUndo() && !canRedo();
      };
      onUndoChange(syncUndo);
      syncUndo();
      setTimeout(() => root.querySelector('.td')?.classList.remove('intro'), 900);
    },
    update: render,
    tick: render, // a cada minuto: contagem regressiva, barra do "Agora", saudação
    onShow() { if (stale || Math.floor(Date.now() / MIN) !== lastMinute) render(); },
  };
}
