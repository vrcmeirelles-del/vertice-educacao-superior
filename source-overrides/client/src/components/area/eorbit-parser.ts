/**
 * eorbit-parser — Agregação determinística de planilhas brutas do e-ORBIT.
 *
 * O e-ORBIT entrega uma linha por (matrícula × disciplina × período). Para o BI
 * da Vértice, precisamos traduzir isso em indicadores agregados no formato
 * {indicador, periodo, valor, unidade}. Esta tradução é 100% determinística:
 * sem IA, sem julgamento, pura contagem e média. Assim, uma vez que a Secretaria
 * homologou os dados brutos na origem, a agregação dispensa curadoria humana
 * dentro do sistema.
 *
 * Reconhece o CSV pela assinatura das colunas (Semestre consultado | Curso |
 * Grade | Turma / Período | Matrícula | Código | Per. Letivo | Período |
 * Disciplina | 1º NVA | 2º NVA | NEF | Média | Faltas | Tipo | Situação),
 * delimitador ponto-e-vírgula.
 */

export type EOrbitRow = {
  semestre: string;
  curso: string;
  turma: string;
  matricula: string;
  codigoDisc: string;
  perLetivo: string;
  disciplina: string;
  media: number | null;
  faltas: number | null;
  tipo: string;
  situacao: string;
};

export type AggregatedIndicator = {
  indicador: string;
  periodo: string;
  valor: number;
  unidade: string;
};

const EXPECTED_HEADERS = [
  "semestre consultado",
  "curso",
  "grade",
  "turma / período",
  "matrícula",
  "código",
  "per. letivo",
  "período",
  "disciplina",
  "1º nva",
  "2º nva",
  "nef",
  "média",
  "faltas",
  "tipo",
  "situação",
];

function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    // º and ª are standalone characters, not diacritics: map them explicitly.
    .replace(/[º]/g, "o")
    .replace(/[ª]/g, "a")
    .toLowerCase()
    .trim();
}

/** Returns true when the CSV header line matches the e-ORBIT signature. */
export function isEOrbitSignature(headerLine: string): boolean {
  const cells = headerLine.split(";").map((c) => normalize(c));
  const expected = EXPECTED_HEADERS.map((e) => normalize(e));
  if (cells.length < expected.length) return false;
  for (let i = 0; i < expected.length; i++) {
    if (cells[i] !== expected[i]) return false;
  }
  return true;
}

function parseNumberPtBR(s: string | undefined): number | null {
  if (!s || s === "-" || s.trim() === "") return null;
  const cleaned = s.trim().replace(",", ".");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/** Splits CSV content by semicolon; respects quotes. */
function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQ = !inQ;
      continue;
    }
    if (ch === ";" && !inQ) {
      out.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  out.push(cur);
  return out;
}

export function parseEOrbitCsv(text: string): { rows: EOrbitRow[]; headerOk: boolean } {
  const lines = text.split(/\r?\n/).filter((l) => l.length > 0);
  if (lines.length === 0) return { rows: [], headerOk: false };
  const header = lines[0];
  if (!isEOrbitSignature(header)) return { rows: [], headerOk: false };
  const cellsList = lines.slice(1).map(splitCsvLine);
  return { rows: cellsListToEOrbitRows(cellsList), headerOk: true };
}

/** Converte uma matriz já desprovida de header (vinda do XLSX, por exemplo) em EOrbitRow[]. */
export function cellsListToEOrbitRows(matrix: string[][]): EOrbitRow[] {
  const rows: EOrbitRow[] = [];
  for (const cells of matrix) {
    if (cells.length < 16) continue;
    rows.push({
      semestre: (cells[0] ?? "").trim(),
      curso: (cells[1] ?? "").trim(),
      turma: (cells[3] ?? "").trim(),
      matricula: (cells[4] ?? "").trim(),
      codigoDisc: (cells[5] ?? "").trim(),
      perLetivo: (cells[6] ?? "").trim(),
      disciplina: (cells[8] ?? "").trim(),
      media: parseNumberPtBR(cells[12]),
      faltas: parseNumberPtBR(cells[13]),
      tipo: (cells[14] ?? "").trim(),
      situacao: (cells[15] ?? "").trim(),
    });
  }
  return rows;
}

/** Agrega a aba "Cobertura" (metadados de extração do e-ORBIT) em indicadores
 *  de rastreio: quantas turmas foram extraídas, quantas estão faltando, quantas
 *  linhas por curso×período. Útil para o coordenador ver a saúde da sincronização
 *  junto com o BI dos próprios dados.  */
export function aggregateCobertura(matrix: string[][]): AggregatedIndicator[] {
  if (!matrix || matrix.length === 0) return [];
  // Colunas: 0 Semestre | 1 Curso | 2 CodCurso | 3 Grade | 4 Turma | 5 CodTurma
  //          | 6 Situação | 7 Linhas_relatório | 8 Linhas_csv
  type CovRow = {
    semestre: string;
    curso: string;
    situacao: string;
    linhasCsv: number | null;
  };
  const rows: CovRow[] = matrix
    .filter((r) => (r[0] ?? "").trim() !== "")
    .map((r) => ({
      semestre: (r[0] ?? "").trim(),
      curso: (r[1] ?? "").trim(),
      situacao: (r[6] ?? "").trim(),
      linhasCsv: parseNumberPtBR(r[8] ?? ""),
    }));

  const periods = new Set<string>();
  rows.forEach((r) => r.semestre && periods.add(r.semestre));
  const indicators: AggregatedIndicator[] = [];

  for (const period of periods) {
    const inPeriod = rows.filter((r) => r.semestre === period);
    // Totais por período (visão global)
    indicators.push({
      indicador: "Cobertura — Turmas listadas",
      periodo: period,
      valor: inPeriod.length,
      unidade: "turmas",
    });
    indicators.push({
      indicador: "Cobertura — Turmas extraídas",
      periodo: period,
      valor: inPeriod.filter((r) => /extraida/i.test(r.situacao.normalize("NFD"))).length,
      unidade: "turmas",
    });
    indicators.push({
      indicador: "Cobertura — Turmas sem dados",
      periodo: period,
      valor: inPeriod.filter((r) => /sem dados/i.test(r.situacao)).length,
      unidade: "turmas",
    });
    indicators.push({
      indicador: "Cobertura — Turmas sem listagem",
      periodo: period,
      valor: inPeriod.filter((r) => /sem turma/i.test(r.situacao)).length,
      unidade: "turmas",
    });

    // Por curso
    const courses = new Set<string>();
    inPeriod.forEach((r) => r.curso && courses.add(r.curso));
    for (const curso of courses) {
      const subset = inPeriod.filter((r) => r.curso === curso);
      const extraidas = subset.filter((r) =>
        /extraida/i.test(r.situacao.normalize("NFD")),
      );
      indicators.push({
        indicador: `Cobertura — Turmas extraídas — ${curso}`,
        periodo: period,
        valor: extraidas.length,
        unidade: "turmas",
      });
      const totalLinhas = extraidas.reduce(
        (sum, r) => sum + (r.linhasCsv ?? 0),
        0,
      );
      if (totalLinhas > 0) {
        indicators.push({
          indicador: `Cobertura — Linhas extraídas — ${curso}`,
          periodo: period,
          valor: totalLinhas,
          unidade: "linhas",
        });
      }
    }
  }
  return indicators;
}

/** Normalizes a discipline name for pretty display (title case, Portuguese). */
function cleanDiscipline(d: string): string {
  const fixed = d
    // e-ORBIT often emits "CIêNCIA", "FILOSOFIA, SOCIOLOGIA" etc. Preserve as-is
    // after upper-casing to keep consistency across periods.
    .toUpperCase();
  return fixed;
}

type SituationGroup =
  | "aprovado_direto"
  | "aprovado_apos_final"
  | "em_prova_final"
  | "reprovado_faltas"
  | "reprovado_notas"
  | "cursando"
  | "trancado"
  | "cancelado"
  | "dispensado"
  | "outro";

function classify(situacao: string): SituationGroup {
  const s = normalize(situacao);
  if (s === "aprovado direto") return "aprovado_direto";
  if (s === "aprovado apos prova final") return "aprovado_apos_final";
  if (s === "esta de prova final") return "em_prova_final";
  if (s === "reprovado por faltas") return "reprovado_faltas";
  if (s === "reprovado por notas") return "reprovado_notas";
  if (s === "cursando") return "cursando";
  if (s === "trancado") return "trancado";
  if (s === "cancelado") return "cancelado";
  if (s.startsWith("dispensado")) return "dispensado";
  return "outro";
}

/** Computes aggregated indicators from parsed e-ORBIT rows. */
export function aggregateEOrbit(rows: EOrbitRow[]): AggregatedIndicator[] {
  if (rows.length === 0) return [];

  // Per-period grouping
  const periods = new Set<string>();
  rows.forEach((r) => periods.add(r.perLetivo || r.semestre));

  const byPeriod = new Map<string, EOrbitRow[]>();
  for (const p of periods) byPeriod.set(p, []);
  rows.forEach((r) => {
    const p = r.perLetivo || r.semestre;
    byPeriod.get(p)!.push(r);
  });

  const indicators: AggregatedIndicator[] = [];

  for (const [period, periodRows] of byPeriod.entries()) {
    // Per (discipline × period)
    const disciplines = new Set<string>();
    periodRows.forEach((r) => r.disciplina && disciplines.add(r.disciplina));

    for (const d of disciplines) {
      const discRows = periodRows.filter((r) => r.disciplina === d);
      const dName = cleanDiscipline(d);
      const label = (name: string) => `${name} — ${dName}`;

      const countBy = (g: SituationGroup) =>
        discRows.filter((r) => classify(r.situacao) === g).length;

      indicators.push({
        indicador: label("Matrículas Totais"),
        periodo: period,
        valor: discRows.length,
        unidade: "quantidade",
      });
      indicators.push({
        indicador: label("Aprovados Direto"),
        periodo: period,
        valor: countBy("aprovado_direto"),
        unidade: "quantidade",
      });
      indicators.push({
        indicador: label("Aprovados após Prova Final"),
        periodo: period,
        valor: countBy("aprovado_apos_final"),
        unidade: "quantidade",
      });
      indicators.push({
        indicador: label("Em Prova Final"),
        periodo: period,
        valor: countBy("em_prova_final"),
        unidade: "quantidade",
      });
      indicators.push({
        indicador: label("Reprovados por Faltas"),
        periodo: period,
        valor: countBy("reprovado_faltas"),
        unidade: "quantidade",
      });
      indicators.push({
        indicador: label("Reprovados por Notas"),
        periodo: period,
        valor: countBy("reprovado_notas"),
        unidade: "quantidade",
      });
      indicators.push({
        indicador: label("Cursando"),
        periodo: period,
        valor: countBy("cursando"),
        unidade: "quantidade",
      });
      indicators.push({
        indicador: label("Trancados"),
        periodo: period,
        valor: countBy("trancado"),
        unidade: "quantidade",
      });
      indicators.push({
        indicador: label("Cancelados"),
        periodo: period,
        valor: countBy("cancelado"),
        unidade: "quantidade",
      });
      indicators.push({
        indicador: label("Dispensados por Crédito"),
        periodo: period,
        valor: countBy("dispensado"),
        unidade: "quantidade",
      });

      // Média geral das notas — considerando apenas aprovados (direto + após final)
      const approved = discRows.filter((r) => {
        const g = classify(r.situacao);
        return g === "aprovado_direto" || g === "aprovado_apos_final";
      });
      const medias = approved
        .map((r) => r.media)
        .filter((n): n is number => n !== null);
      if (medias.length > 0) {
        const avg = medias.reduce((a, b) => a + b, 0) / medias.length;
        indicators.push({
          indicador: label("Média Geral das Notas (aprovados)"),
          periodo: period,
          valor: Math.round(avg * 100) / 100,
          unidade: "nota",
        });
      }

      // Média de faltas — regulares com faltas informadas
      const faltas = discRows
        .filter((r) => r.tipo === "Regular")
        .map((r) => r.faltas)
        .filter((n): n is number => n !== null);
      if (faltas.length > 0) {
        const avg = faltas.reduce((a, b) => a + b, 0) / faltas.length;
        indicators.push({
          indicador: label("Média de Faltas"),
          periodo: period,
          valor: Math.round(avg * 100) / 100,
          unidade: "faltas",
        });
      }
    }

    // Per-period totals (across all disciplines of this period)
    const distinctMatriculas = new Set(periodRows.map((r) => r.matricula)).size;
    const distinctTrancados = new Set(
      periodRows.filter((r) => classify(r.situacao) === "trancado").map((r) => r.matricula),
    ).size;
    const distinctCancelados = new Set(
      periodRows.filter((r) => classify(r.situacao) === "cancelado").map((r) => r.matricula),
    ).size;

    indicators.push({
      indicador: "Alunos Distintos Matriculados",
      periodo: period,
      valor: distinctMatriculas,
      unidade: "quantidade",
    });
    indicators.push({
      indicador: "Trancados Distintos",
      periodo: period,
      valor: distinctTrancados,
      unidade: "quantidade",
    });
    indicators.push({
      indicador: "Cancelados Distintos",
      periodo: period,
      valor: distinctCancelados,
      unidade: "quantidade",
    });

    const totalNonDispensado = periodRows.filter(
      (r) => classify(r.situacao) !== "dispensado",
    ).length;
    const totalApproved = periodRows.filter((r) => {
      const g = classify(r.situacao);
      return g === "aprovado_direto" || g === "aprovado_apos_final";
    }).length;
    const totalReproved = periodRows.filter((r) => {
      const g = classify(r.situacao);
      return g === "reprovado_faltas" || g === "reprovado_notas";
    }).length;

    if (totalNonDispensado > 0) {
      indicators.push({
        indicador: "Taxa de Aprovação",
        periodo: period,
        valor: Math.round((totalApproved / totalNonDispensado) * 10000) / 100,
        unidade: "percentual",
      });
      indicators.push({
        indicador: "Taxa de Reprovação",
        periodo: period,
        valor: Math.round((totalReproved / totalNonDispensado) * 10000) / 100,
        unidade: "percentual",
      });
    }
    if (distinctMatriculas > 0) {
      indicators.push({
        indicador: "Taxa de Trancamento",
        periodo: period,
        valor: Math.round((distinctTrancados / distinctMatriculas) * 10000) / 100,
        unidade: "percentual",
      });
    }
  }

  return indicators;
}
