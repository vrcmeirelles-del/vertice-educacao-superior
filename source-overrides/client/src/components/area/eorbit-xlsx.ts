/**
 * eorbit-xlsx — Leitor dedicado de planilhas XLSX do e-ORBIT (abas Históricos e Cobertura).
 *
 * Reusa o XlsxArchive conservador de `lib/xlsx-preview.ts` (que valida o ZIP contra
 * expansão abusiva e entidades externas), mas aplica as regras específicas do e-ORBIT:
 *   - Procura a aba "Históricos" por nome (fallback: primeira aba que bater a assinatura).
 *   - Procura a aba "Cobertura" por nome (opcional).
 *   - Pula preâmbulo de qualquer tamanho até encontrar a linha de cabeçalho conhecida.
 *   - Devolve matrizes de strings por aba, prontas para a lógica de agregação.
 */
import { XlsxArchive, type WorkbookSheet } from "@/lib/xlsx-preview";

/**
 * Lista abas visíveis do workbook — com tolerância a namespaces prefixados (`x:workbook`,
 * `x:sheet`), que o Excel ocasionalmente emite e que `xlsxSheets` do xlsx-preview
 * (que busca por nome local sem namespace) não detecta.
 *
 * Usa getElementsByTagNameNS() com os namespaces oficiais do OOXML:
 *   - sheet: http://schemas.openxmlformats.org/spreadsheetml/2006/main
 *   - r:id : http://schemas.openxmlformats.org/officeDocument/2006/relationships
 */
const NS_MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

async function listSheets(archive: XlsxArchive): Promise<WorkbookSheet[]> {
  const workbookXml = await archive.read("xl/workbook.xml");
  const relsXml = await archive.read("xl/_rels/workbook.xml.rels");
  const parser = new DOMParser();
  const workbook = parser.parseFromString(workbookXml, "application/xml");
  const rels = parser.parseFromString(relsXml, "application/xml");
  if (workbook.querySelector("parsererror") || rels.querySelector("parsererror")) {
    throw new Error("XML interno da planilha inválido.");
  }

  // Mapa id -> caminho normalizado
  const targets = new Map<string, string>();
  for (const r of Array.from(rels.getElementsByTagName("Relationship"))) {
    const target = r.getAttribute("Target") ?? "";
    if (r.getAttribute("TargetMode") === "External" || target.includes("..")) continue;
    const path = target.startsWith("/")
      ? target.slice(1)
      : "xl/" + target.replace(/^\/+/, "").replace(/^xl\//, "");
    targets.set(r.getAttribute("Id") ?? "", path);
  }

  // Busca <sheet> no namespace principal (cobre tanto <sheet> quanto <x:sheet>).
  const sheetNodes = Array.from(workbook.getElementsByTagNameNS(NS_MAIN, "sheet"));
  const visible = sheetNodes.filter(
    (s) =>
      s.getAttribute("state") !== "hidden" && s.getAttribute("state") !== "veryHidden",
  );
  return visible
    .map((s) => {
      const name = s.getAttribute("name") ?? "Planilha";
      const rid =
        s.getAttributeNS(NS_REL, "id") ??
        s.getAttribute("r:id") ??
        s.getAttribute("id") ??
        "";
      return { name, path: targets.get(rid) ?? "" } as WorkbookSheet;
    })
    .filter((s) => s.path.startsWith("xl/worksheets/"));
}

/** Normalização para comparação de cabeçalhos (acentos, ordinais º/ª, caixa). */
function norm(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[º]/g, "o")
    .replace(/[ª]/g, "a")
    .toLowerCase()
    .trim();
}

export const EORBIT_HEADER = [
  "semestre consultado",
  "curso",
  "grade",
  "turma / periodo",
  "matricula",
  "codigo",
  "per. letivo",
  "periodo",
  "disciplina",
  "1o nva",
  "2o nva",
  "nef",
  "media",
  "faltas",
  "tipo",
  "situacao",
].map(norm);

export const COBERTURA_HEADER = [
  "semestre",
  "curso",
  "codigo do curso no e-orbit",
  "grade",
  "turma",
  "codigo da turma no e-orbit",
  "situacao",
  "linhas no relatorio",
  "linhas no csv",
].map(norm);

/** Converte uma coluna "A", "AA" em índice zero-based. */
function colIndex(label: string): number {
  let v = 0;
  for (const c of label.toUpperCase()) v = v * 26 + c.charCodeAt(0) - 64;
  return v - 1;
}

/**
 * Lê uma aba como matriz bruta de strings. Diferente de `readXlsxRows` do
 * xlsx-preview, NÃO assume header na primeira linha — devolve tudo.
 */
async function readSheetMatrix(
  archive: XlsxArchive,
  sheet: WorkbookSheet,
): Promise<string[][]> {
  const shared: string[] = [];
  try {
    const dom = await archive.read("xl/sharedStrings.xml");
    const doc = new DOMParser().parseFromString(dom, "application/xml");
    if (doc.querySelector("parsererror")) {
      throw new Error("sharedStrings.xml inválido.");
    }
    for (const node of Array.from(doc.getElementsByTagName("si"))) {
      const texts = Array.from(node.getElementsByTagName("t")).map(
        (t) => t.textContent ?? "",
      );
      shared.push(texts.join(""));
    }
  } catch (e) {
    // sharedStrings pode estar ausente se o XLSX usa apenas inline strings.
    if (!(e instanceof Error) || !e.message.includes("Parte XLSX ausente")) {
      // outros erros propagam; parte ausente é tolerada.
    }
  }

  const sheetXml = await archive.read(sheet.path);
  const doc = new DOMParser().parseFromString(sheetXml, "application/xml");
  if (doc.querySelector("parsererror")) {
    throw new Error(`XML interno da aba "${sheet.name}" inválido.`);
  }
  const xmlRows = Array.from(doc.getElementsByTagName("row"));
  const matrix: string[][] = [];
  for (const r of xmlRows) {
    const row: string[] = [];
    for (const cell of Array.from(r.getElementsByTagName("c"))) {
      const location = cell.getAttribute("r") ?? "";
      const column = /^[A-Z]+/.exec(location)?.[0] ?? "";
      const index = colIndex(column);
      if (index < 0 || index > 100) continue;
      const kind = cell.getAttribute("t") ?? "";
      const raw = cell.getElementsByTagName("v")[0]?.textContent ?? "";
      const inline = cell.getElementsByTagName("is")[0]?.textContent ?? "";
      if (cell.getElementsByTagName("f").length && !raw) continue;
      const value =
        kind === "s"
          ? shared[Number(raw)] ?? ""
          : kind === "inlineStr"
            ? inline
            : raw;
      row[index] = value;
    }
    // Preenche gaps com strings vazias para preservar índices
    for (let i = 0; i < row.length; i++) if (row[i] === undefined) row[i] = "";
    matrix.push(row);
  }
  return matrix;
}

/** Procura, em qualquer linha da matriz, a sequência de cabeçalhos informada.
 *  Retorna o índice da linha e o offset de coluna onde o header começa.
 *  Devolve null se nenhum match for encontrado. */
function findHeader(
  matrix: string[][],
  expected: string[],
): { row: number; colOffset: number } | null {
  for (let i = 0; i < Math.min(matrix.length, 30); i++) {
    const normalized = matrix[i].map((c) => norm(c ?? ""));
    for (let offset = 0; offset < normalized.length; offset++) {
      const window = normalized.slice(offset, offset + expected.length);
      if (window.length < expected.length) continue;
      let hit = true;
      for (let j = 0; j < expected.length; j++) {
        if (window[j] !== expected[j]) {
          hit = false;
          break;
        }
      }
      if (hit) return { row: i, colOffset: offset };
    }
  }
  return null;
}

export type EOrbitTabs = {
  historicos: { rows: string[][]; colOffset: number };
  cobertura: { rows: string[][]; colOffset: number } | null;
};

/** Lê um XLSX do e-ORBIT e devolve as linhas de dados das abas conhecidas
 *  (Históricos obrigatória, Cobertura opcional). Pula preâmbulo. Retorna as linhas
 *  JÁ sem o header — prontas para agregação. */
export async function readEOrbitXlsx(buffer: ArrayBuffer): Promise<EOrbitTabs> {
  const archive = new XlsxArchive(buffer);
  const sheets = await listSheets(archive);
  if (sheets.length === 0) throw new Error("Arquivo XLSX sem abas visíveis.");

  // Procura a aba Históricos por nome; se não encontrar, tenta qualquer aba cujo
  // conteúdo bate com a assinatura e-ORBIT.
  let histSheet = sheets.find((s) => norm(s.name) === "historicos") ?? null;
  let histMatrix: string[][] = [];
  let histLoc: { row: number; colOffset: number } | null = null;
  if (histSheet) {
    histMatrix = await readSheetMatrix(archive, histSheet);
    histLoc = findHeader(histMatrix, EORBIT_HEADER);
  }
  if (!histLoc) {
    // Fallback: varre todas as abas procurando a assinatura.
    for (const s of sheets) {
      const m = await readSheetMatrix(archive, s);
      const loc = findHeader(m, EORBIT_HEADER);
      if (loc) {
        histSheet = s;
        histMatrix = m;
        histLoc = loc;
        break;
      }
    }
  }
  if (!histLoc || !histSheet) {
    throw new Error(
      "Não encontrei a assinatura das colunas e-ORBIT em nenhuma aba. Verifique se o arquivo veio do e-ORBIT.",
    );
  }

  const historicosRows = histMatrix
    .slice(histLoc.row + 1)
    .map((r) => r.slice(histLoc!.colOffset, histLoc!.colOffset + EORBIT_HEADER.length))
    .filter((r) => r.some((c) => (c ?? "").trim() !== ""));

  // Cobertura é opcional.
  let cobertura: EOrbitTabs["cobertura"] = null;
  const covSheet = sheets.find((s) => norm(s.name) === "cobertura");
  if (covSheet) {
    const m = await readSheetMatrix(archive, covSheet);
    const loc = findHeader(m, COBERTURA_HEADER);
    if (loc) {
      const covRows = m
        .slice(loc.row + 1)
        .map((r) => r.slice(loc.colOffset, loc.colOffset + COBERTURA_HEADER.length))
        .filter((r) => r.some((c) => (c ?? "").trim() !== ""));
      cobertura = { rows: covRows, colOffset: loc.colOffset };
    }
  }

  return {
    historicos: { rows: historicosRows, colOffset: histLoc.colOffset },
    cobertura,
  };
}
