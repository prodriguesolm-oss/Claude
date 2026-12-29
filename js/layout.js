// Layouts do app (versão 26): o mesmo app e os mesmos dados, com "molduras" diferentes.
//  - Layout 1 — Clássico: o de sempre (padrão). Nada muda nele.
//  - Layout 2 — Moderno: as mesmas telas com visual novo e gestos.
//  - Layout 3 — Repensado: tela Hoje, área Você, botão + central e busca em tudo.
// A escolha é só uma preferência deste aparelho: fica no localStorage e NUNCA toca no banco de dados
// (trocar de layout não grava, não apaga e não muda nenhum dado). O <html> recebe data-layout="1|2|3"
// antes de desenhar a tela; o CSS e o JS de cada layout só valem com esse marcador.

export const LAYOUTS = [
  { id: '1', name: 'Layout 1 — Clássico', hint: 'O de sempre, com as 7 abas embaixo (padrão).' },
  { id: '2', name: 'Layout 2 — Moderno', hint: 'As mesmas telas com visual novo: barra flutuante, títulos que encolhem, fotos maiores e ações por deslizar.' },
  { id: '3', name: 'Layout 3 — Repensado', hint: 'Tela Hoje com o que importa agora, área Você, botão + para anotar qualquer coisa e busca em tudo.' },
];

// enquanto os layouts 2 e 3 estão em construção, o grupo "Aparência" fica escondido nos Ajustes
// (dá para testar com ?layout=2 ou ?layout=3 no endereço). Vira true quando estiverem prontos.
export const LAYOUTS_READY = true;

const KEY = 'agentonator.layout';
const BAD_KEY = 'agentonator.layout.failed'; // o layout que não conseguiu abrir (para não ficar em laço)
const NOTICE_KEY = 'agentonator.layout.fellBack'; // o layout que falhou e fez o app voltar ao 1 (para avisar uma vez)
const ids = new Set(LAYOUTS.map((l) => l.id));

/** layout escolhido neste aparelho ('1' se nada foi escolhido ou se o valor for inválido) */
export function currentLayout() {
  try {
    const u = new URL(location.href);
    const q = u.searchParams.get('layout'); // saída de emergência: ?layout=1
    if (q != null) {
      if (ids.has(q)) localStorage.setItem(KEY, q);
      // já ficou gravado: tira do endereço, senão o "recarregar" de uma troca nos Ajustes voltaria para ele
      u.searchParams.delete('layout');
      try { history.replaceState(history.state, '', `${u.pathname}${u.search}${u.hash}`); } catch { /* sem history: segue */ }
    }
    const v = localStorage.getItem(KEY);
    return v && ids.has(v) ? v : '1';
  } catch {
    return '1';
  }
}

/** marca o <html> com o layout atual (chamado antes de montar a tela) */
export function applyLayout() {
  const id = currentLayout();
  document.documentElement.dataset.layout = id;
  return id;
}

/** troca de layout: grava a preferência e recarrega o app já no novo layout (os dados não mudam) */
export function setLayout(id, { reload = true } = {}) {
  if (!ids.has(id)) return;
  try {
    localStorage.setItem(KEY, id);
    localStorage.removeItem(BAD_KEY);
  } catch { /* sem localStorage: fica no layout atual */ }
  if (reload) location.reload();
}

/**
 * Rede de segurança: se um layout novo falhar ao abrir, o app volta sozinho para o Layout 1.
 * Devolve true se trocou (e vai recarregar).
 */
export function fallBackToClassic(err) {
  const id = currentLayout();
  if (id === '1') return false;
  console.error(`Layout ${id} falhou ao abrir — voltando para o Layout 1`, err);
  try {
    if (localStorage.getItem(BAD_KEY) === id) return false; // já tentou: não fica recarregando
    localStorage.setItem(BAD_KEY, id);
    localStorage.setItem(KEY, '1');
    localStorage.setItem(NOTICE_KEY, id);
  } catch { return false; }
  location.reload();
  return true;
}

/** o layout 2/3 abriu bem: esquece uma falha antiga dele (se um dia falhar de novo, a volta para o 1 vale outra vez) */
export function layoutOpened() {
  try {
    if (localStorage.getItem(BAD_KEY) === currentLayout()) localStorage.removeItem(BAD_KEY);
  } catch { /* sem localStorage: nada a limpar */ }
}

/** o app voltou sozinho para o Layout 1? devolve qual layout falhou (uma vez só, para avisar) ou null */
export function takeFallbackNotice() {
  try {
    const v = localStorage.getItem(NOTICE_KEY);
    if (v) localStorage.removeItem(NOTICE_KEY);
    return v && ids.has(v) && v !== '1' ? v : null;
  } catch { return null; }
}

export const isLayout = (id) => document.documentElement.dataset.layout === id;
