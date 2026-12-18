/**
 * Office Script "Marcar rotina LIFE11" (Excel > Automatizar > Novo script).
 *
 * Chamado pelo fluxo do Power Automate quando chega o e-mail
 * "[Agente LIFE11] MARCAR ROTINA dd/mm/aaaa". Lê a linha
 *     LIFE11|data=AAAA-MM-DD|status=OK|obs=16/12/2026|fim
 * e marca a rotina "Precificação LIFE11" no bloco do dia da semana:
 * coluna C = ✔ (OK) ou ✖ (FALHA); coluna D = observação (data, se for uma data).
 *
 * Por rodar dentro do Excel Online, funciona com a planilha aberta por outras
 * pessoas (coautoria) e preserva formatação e validações.
 */

const ABA = "Rotinas Semanais";
const TEXTO_ROTINA = "PRECIFICACAO LIFE11";
const COL_DESCRICAO = "B";
const COL_STATUS = "C";
const COL_OBS = "D";
const DIAS = ["SEGUNDA FEIRA", "TERCA FEIRA", "QUARTA FEIRA", "QUINTA FEIRA", "SEXTA FEIRA"];

interface Pedido {
  ano: number;
  mes: number;
  dia: number;
  ok: boolean;
  obs: string;
}

function main(workbook: ExcelScript.Workbook, mensagem: string): string {
  const pedido = lerMensagem(mensagem);
  const diaSemana = new Date(Date.UTC(pedido.ano, pedido.mes - 1, pedido.dia)).getUTCDay(); // 0 = domingo
  if (diaSemana === 0 || diaSemana === 6) {
    return "Fim de semana: nada a marcar.";
  }

  let aba = workbook.getWorksheet(ABA);
  if (!aba) {
    aba = workbook.getWorksheets().find(
      (w: ExcelScript.Worksheet) => w.getVisibility() === ExcelScript.SheetVisibility.visible
    );
  }
  if (!aba) {
    throw new Error(`Aba "${ABA}" não encontrada.`);
  }

  const ultima = aba.getUsedRange(true).getLastRow().getRowIndex() + 1;
  const valores = aba.getRange(`${COL_DESCRICAO}1:${COL_DESCRICAO}${ultima}`).getValues();
  const textos: string[] = valores.map((linha: (string | number | boolean)[]) => String(linha[0] ?? ""));
  const linha = localizarLinha(textos, diaSemana - 1);

  aba.getRange(`${COL_STATUS}${linha}`).setValue(pedido.ok ? "✔" : "✖");
  const celula = aba.getRange(`${COL_OBS}${linha}`);
  const data = pedido.obs.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (data) {
    const serial = (Date.UTC(Number(data[3]), Number(data[2]) - 1, Number(data[1])) - Date.UTC(1899, 11, 30)) / 86400000;
    celula.setValue(serial);
    if (!/[dmy]/i.test(celula.getNumberFormat())) {
      celula.setNumberFormat("dd/mm/yyyy");
    }
  } else {
    celula.setValue(pedido.obs);
  }
  return `Linha ${linha} marcada: ${pedido.ok ? "✔" : "✖"} ${pedido.obs}`;
}

function lerMensagem(mensagem: string): Pedido {
  const texto = mensagem
    .replace(/<\/(p|div|tr|li)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#124;/g, "|");
  const m = texto.match(/LIFE11\|data=(\d{4})-(\d{2})-(\d{2})\|status=(OK|FALHA)\|obs=([^\r\n]*?)\|fim/);
  if (!m) {
    throw new Error("A mensagem não tem a linha LIFE11|data=...|status=...|obs=...|fim");
  }
  return {
    ano: Number(m[1]),
    mes: Number(m[2]),
    dia: Number(m[3]),
    ok: m[4] === "OK",
    obs: m[5].replace(/\s+/g, " ").trim(),
  };
}

function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[-\u2013\u2014_]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();
}

function localizarLinha(textos: string[], indiceDia: number): number {
  const norm = textos.map(normalizar);
  const inicio = norm.indexOf(DIAS[indiceDia]);
  if (inicio < 0) {
    throw new Error(`Bloco "${DIAS[indiceDia]}" não encontrado na coluna ${COL_DESCRICAO}.`);
  }
  let fim = norm.length;
  for (let i = inicio + 1; i < norm.length; i++) {
    if (DIAS.indexOf(norm[i]) >= 0) {
      fim = i;
      break;
    }
  }
  for (let i = inicio + 1; i < fim; i++) {
    if (norm[i].indexOf(TEXTO_ROTINA) >= 0) {
      return i + 1;
    }
  }
  throw new Error(`Rotina "${TEXTO_ROTINA}" não encontrada no bloco "${DIAS[indiceDia]}".`);
}
