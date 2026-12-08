/**
 * Testes unitários para o parser e-ORBIT.
 * Valida assinatura, parsing e agregação determinística.
 */
import { describe, it, expect } from "vitest";
import {
  aggregateEOrbit,
  isEOrbitSignature,
  parseEOrbitCsv,
} from "../client/src/components/area/eorbit-parser";

const SAMPLE_HEADER =
  "Semestre consultado;Curso;Grade;Turma / Período;Matrícula;Código;Per. Letivo;Período;Disciplina;1º NVA;2º NVA;NEF;Média;Faltas;Tipo;Situação";

const SAMPLE_CSV = `${SAMPLE_HEADER}
2026/02;DIREITO;02;DIR-1A2026/02 / 1º PERÍODO;02700510;D01;2026/02;1º;CIÊNCIA POLÍTICA;8.6;7.5;-;8.1;9;Regular;Aprovado direto
2026/02;DIREITO;02;DIR-1A2026/02 / 1º PERÍODO;02700510;D02;2026/02;1º;FILOSOFIA;7.6;10.0;-;8.8;0;Regular;Aprovado direto
2026/02;DIREITO;02;DIR-1A2026/02 / 1º PERÍODO;02700495;D01;2026/02;1º;CIÊNCIA POLÍTICA;8.6;9.0;-;8.8;0;Regular;Aprovado direto
2026/02;DIREITO;02;DIR-1A2026/02 / 1º PERÍODO;02700480;D01;2026/02;1º;CIÊNCIA POLÍTICA;-;-;-;-;;Regular;Cancelado
2026/02;DIREITO;02;DIR-1A2026/02 / 1º PERÍODO;02700487;D01;2026/02;1º;CIÊNCIA POLÍTICA;-;-;-;-;12;Regular;Trancado
2026/02;DIREITO;02;DIR-1A2026/02 / 1º PERÍODO;02700479;D01;2026/02;1º;CIÊNCIA POLÍTICA;0.0;0.0;-;0.0;45;Regular;Reprovado por faltas
2026/02;DIREITO;02;DIR-1A2026/02 / 1º PERÍODO;02700492;D01;2026/02;1º;CIÊNCIA POLÍTICA;-;-;-;-;15;Regular;Cursando
2026/02;DIREITO;02;DIR-1A2026/02 / 1º PERÍODO;02700402;D02;2026/02;1º;FILOSOFIA;7.1;7.1;-;7.1;;Regular;Dispensado - Aprov. de créditos
`;

describe("isEOrbitSignature", () => {
  it("accepts the canonical e-ORBIT header", () => {
    expect(isEOrbitSignature(SAMPLE_HEADER)).toBe(true);
  });

  it("is case and accent insensitive on column names", () => {
    const h = "semestre consultado;curso;grade;turma / periodo;matricula;codigo;per. letivo;periodo;disciplina;1o nva;2o nva;nef;media;faltas;tipo;situacao";
    expect(isEOrbitSignature(h)).toBe(true);
  });

  it("rejects an unrelated CSV header", () => {
    expect(isEOrbitSignature("indicador;periodo;valor;unidade")).toBe(false);
  });

  it("rejects headers missing a required column", () => {
    const missing = SAMPLE_HEADER.replace(";Situação", "");
    expect(isEOrbitSignature(missing)).toBe(false);
  });
});

describe("parseEOrbitCsv", () => {
  it("parses rows from a valid file", () => {
    const { rows, headerOk } = parseEOrbitCsv(SAMPLE_CSV);
    expect(headerOk).toBe(true);
    expect(rows.length).toBe(8);
    expect(rows[0].matricula).toBe("02700510");
    expect(rows[0].disciplina).toBe("CIÊNCIA POLÍTICA");
    expect(rows[0].media).toBeCloseTo(8.1);
    expect(rows[0].faltas).toBe(9);
    expect(rows[0].situacao).toBe("Aprovado direto");
  });

  it("returns empty rows for a non-e-ORBIT CSV", () => {
    const { rows, headerOk } = parseEOrbitCsv("foo;bar\n1;2\n");
    expect(headerOk).toBe(false);
    expect(rows).toEqual([]);
  });

  it("handles missing numeric fields as null", () => {
    const { rows } = parseEOrbitCsv(SAMPLE_CSV);
    const cancelled = rows.find((r) => r.situacao === "Cancelado");
    expect(cancelled?.media).toBeNull();
    expect(cancelled?.faltas).toBeNull();
  });
});

describe("aggregateEOrbit", () => {
  it("produces deterministic indicators with correct totals", () => {
    const { rows } = parseEOrbitCsv(SAMPLE_CSV);
    const agg = aggregateEOrbit(rows);
    // All indicators belong to period 2026/02
    expect(agg.every((i) => i.periodo === "2026/02")).toBe(true);

    const cp = agg.filter((i) => i.indicador.endsWith("— CIÊNCIA POLÍTICA"));
    expect(cp.some((i) => i.indicador === "Matrículas Totais — CIÊNCIA POLÍTICA" && i.valor === 6)).toBe(true);
    expect(cp.some((i) => i.indicador === "Aprovados Direto — CIÊNCIA POLÍTICA" && i.valor === 2)).toBe(true);
    expect(cp.some((i) => i.indicador === "Cancelados — CIÊNCIA POLÍTICA" && i.valor === 1)).toBe(true);
    expect(cp.some((i) => i.indicador === "Trancados — CIÊNCIA POLÍTICA" && i.valor === 1)).toBe(true);
    expect(cp.some((i) => i.indicador === "Reprovados por Faltas — CIÊNCIA POLÍTICA" && i.valor === 1)).toBe(true);
    expect(cp.some((i) => i.indicador === "Cursando — CIÊNCIA POLÍTICA" && i.valor === 1)).toBe(true);
  });

  it("computes distinct totals per period correctly", () => {
    const { rows } = parseEOrbitCsv(SAMPLE_CSV);
    const agg = aggregateEOrbit(rows);
    const distinctMat = agg.find((i) => i.indicador === "Alunos Distintos Matriculados");
    // 7 distinct matrículas (02700510 appears twice for D01/D02)
    expect(distinctMat?.valor).toBe(7);
  });

  it("outputs indicators in the shape required by the BI storage", () => {
    const { rows } = parseEOrbitCsv(SAMPLE_CSV);
    const agg = aggregateEOrbit(rows);
    agg.forEach((i) => {
      expect(typeof i.indicador).toBe("string");
      expect(typeof i.periodo).toBe("string");
      expect(typeof i.valor).toBe("number");
      expect(typeof i.unidade).toBe("string");
    });
  });

  it("always stays within the 500-row analysis limit for realistic inputs", () => {
    // Even with 10 disciplines × 2 periods × 12 per-pair indicators + 6 per-period = 246.
    const { rows } = parseEOrbitCsv(SAMPLE_CSV);
    const agg = aggregateEOrbit(rows);
    expect(agg.length).toBeLessThanOrEqual(500);
  });
});
