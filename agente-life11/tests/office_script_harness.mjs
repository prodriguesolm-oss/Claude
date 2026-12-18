// Roda o Office Script com uma pasta de trabalho falsa (para os testes em Python).
// Uso: node --experimental-strip-types office_script_harness.mjs <script.ts> <coluna_b.json> <mensagem>
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const [scriptTs, colunaJson, mensagem] = process.argv.slice(2);
const pasta = mkdtempSync(join(tmpdir(), "officescript-"));
const modulo = join(pasta, "script.ts");
writeFileSync(modulo, readFileSync(scriptTs, "utf8") + "\nexport { main };\n");
globalThis.ExcelScript = { SheetVisibility: { visible: "Visible", hidden: "Hidden" } };

const coluna = JSON.parse(readFileSync(colunaJson, "utf8"));
const escritas = {};
const formatos = { };
const range = (end) => ({
  getValues: () => coluna.map((v) => [v ?? ""]),
  setValue: (v) => { escritas[end] = v; },
  getNumberFormat: () => formatos[end] ?? "General",
  setNumberFormat: (f) => { formatos[end] = f; },
});
const aba = {
  getVisibility: () => "Visible",
  getUsedRange: () => ({ getLastRow: () => ({ getRowIndex: () => coluna.length - 1 }) }),
  getRange: (end) => range(end),
};
const workbook = {
  getWorksheet: (nome) => (nome === "Rotinas Semanais" ? aba : undefined),
  getWorksheets: () => [aba],
};
const { main } = await import(pathToFileURL(modulo).href);
try {
  const retorno = main(workbook, mensagem);
  console.log(JSON.stringify({ retorno, escritas, formatos }));
} catch (e) {
  console.log(JSON.stringify({ erro: String(e.message) }));
}
