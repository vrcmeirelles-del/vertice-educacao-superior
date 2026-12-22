import { describe, expect, it } from 'vitest';
import {
  filterRelinkRows, paginateRelinkRows, relinkDestinationOptions, relinkOriginOptions,
  relinkRowNeedsAttention, summarizeRelinkRows, validateRelinkPair,
  type RelinkDetailRow, type RelinkMatrixRef,
} from '@/lib/historicos-revinculacao';
import type { MatrixTranscriptSummary } from '@/lib/historicos-lista';

/**
 * Re-vinculação direta de históricos a outra matriz (migração
 * 20261222200000). Caso real que motiva a operação: Direito — os
 * históricos estão vinculados à GRADE 01 (98 históricos, 1.543
 * pendências), mas os alunos são da GRADE 02 publicada do mesmo
 * curso. A migração entre versões não serve (exige o mesmo rótulo)
 * e equivalência seria aproveitamento entre currículos, não erro de
 * vínculo. As guardas e as opções abaixo são o espelho do cliente
 * para as do servidor; o detalhe por histórico da prévia só traz
 * matrículas e contadores.
 */
const mat = (id: string, courseId: string, label: string, version: number, status = 'published'): RelinkMatrixRef =>
  ({ id, courseId, courseName: courseId === 'dir' ? 'Direito' : 'Administração', label, version, status });

const DIR_G01 = mat('dir-g01', 'dir', 'GRADE 01', 1);
const DIR_G02 = mat('dir-g02', 'dir', 'GRADE 02', 1);
const DIR_G02_RASCUNHO = mat('dir-g02-d', 'dir', 'GRADE 02', 2, 'draft');
const DIR_G01_ARQ = mat('dir-g01-a', 'dir', 'GRADE 01', 2, 'archived');
const ADM_G01 = mat('adm-g01', 'adm', 'GRADE 01', 1);
const ALL = [DIR_G01, DIR_G02, DIR_G02_RASCUNHO, DIR_G01_ARQ, ADM_G01];

describe('validateRelinkPair — guardas do par origem → destino', () => {
  it('par válido: mesmo curso, grades diferentes, destino publicado', () => {
    expect(validateRelinkPair(DIR_G01, DIR_G02)).toBeNull();
  });

  it('origem arquivada é aceita (a grade errada pode estar arquivada)', () => {
    expect(validateRelinkPair(DIR_G01_ARQ, DIR_G02)).toBeNull();
  });

  it('sem origem ou sem destino, recusa pedindo a seleção', () => {
    expect(validateRelinkPair(null, DIR_G02)).toMatch(/Selecione/);
    expect(validateRelinkPair(DIR_G01, undefined)).toMatch(/Selecione/);
  });

  it('origem igual ao destino recusa', () => {
    expect(validateRelinkPair(DIR_G01, DIR_G01)).toMatch(/mesma matriz/);
  });

  it('curso diferente recusa — troca de curso é outro ato acadêmico', () => {
    expect(validateRelinkPair(DIR_G01, ADM_G01)).toMatch(/mesmo curso/);
  });

  it('destino não publicado recusa (rascunho ou arquivada)', () => {
    expect(validateRelinkPair(DIR_G01, DIR_G02_RASCUNHO)).toMatch(/publicada/);
    expect(validateRelinkPair(DIR_G02, DIR_G01_ARQ)).toMatch(/publicada/);
  });
});

describe('relinkDestinationOptions — destino é publicada do mesmo curso, rótulo livre', () => {
  it('para a GRADE 01 do Direito, oferece a GRADE 02 publicada — e só ela', () => {
    const options = relinkDestinationOptions(ALL, 'dir-g01');
    expect(options.map(o => o.id)).toEqual(['dir-g02']);
  });

  it('origem inexistente não oferece destino nenhum', () => {
    expect(relinkDestinationOptions(ALL, 'nao-existe')).toEqual([]);
  });

  it('ordena por rótulo e versão quando há várias publicadas do curso', () => {
    const g03 = mat('dir-g03', 'dir', 'GRADE 03', 1);
    const g02v2 = mat('dir-g02-v2', 'dir', 'GRADE 02', 2);
    const options = relinkDestinationOptions([...ALL, g03, g02v2], 'dir-g01');
    expect(options.map(o => o.id)).toEqual(['dir-g02', 'dir-g02-v2', 'dir-g03']);
  });
});

describe('relinkOriginOptions — origem é matriz com históricos', () => {
  const row = (matrixId: string, transcripts: number): MatrixTranscriptSummary => ({
    matrixId, courseId: 'dir', courseName: 'Direito', matrixLabel: 'GRADE 01',
    matrixVersion: 1, transcripts, studentsWithPendencies: 0, pendingCount: 0,
  });

  it('matriz sem histórico não é origem de re-vinculação', () => {
    const options = relinkOriginOptions([row('a', 98), row('b', 0), row('c', 3)]);
    expect(options.map(o => o.matrixId)).toEqual(['a', 'c']);
  });
});

const detail = (enrollment: string, extra: Partial<RelinkDetailRow> = {}): RelinkDetailRow => ({
  transcriptId: `t-${enrollment}`, enrollment, conflict: false,
  entries: 40, matched: 38, stillPending: 2,
  validatedKept: 0, validatedUnmatched: 0, rejectedPreserved: 0, ...extra,
});

describe('detalhe por histórico — atenção, busca e resumo', () => {
  const rows = [
    detail('02700001'),
    detail('02700002', { validatedUnmatched: 1, validatedKept: 2 }),
    detail('02700003', { conflict: true, matched: 0, stillPending: 0 }),
    detail('02700004', { rejectedPreserved: 1 }),
  ];

  it('pede atenção: conflito ou validação sem correspondente; o resto, não', () => {
    expect(rows.map(relinkRowNeedsAttention)).toEqual([false, true, true, false]);
  });

  it('busca por trecho da matrícula', () => {
    expect(filterRelinkRows(rows, { query: '0003' }).map(r => r.enrollment)).toEqual(['02700003']);
    expect(filterRelinkRows(rows, { query: ' 027 ' })).toHaveLength(4);
    expect(filterRelinkRows(rows, {})).toHaveLength(4);
  });

  it('recorte "só atenção" deixa conflito e validação sinalizada', () => {
    expect(filterRelinkRows(rows, { onlyAttention: true }).map(r => r.enrollment))
      .toEqual(['02700002', '02700003']);
  });

  it('resumo soma as linhas e conta os históricos com validação sinalizada', () => {
    const s = summarizeRelinkRows(rows);
    expect(s).toMatchObject({
      transcripts: 4, conflicts: 1, relinkable: 3,
      matched: 38 + 38 + 0 + 38, validatedKept: 2, validatedUnmatched: 1,
      rejectedPreserved: 1, transcriptsWithValidatedUnmatched: 1,
    });
  });

  it('resumo de lista vazia é zero em tudo', () => {
    expect(summarizeRelinkRows([])).toMatchObject({ transcripts: 0, entries: 0, matched: 0 });
  });
});

describe('paginateRelinkRows — 25 por página, com clamp', () => {
  const rows = Array.from({ length: 60 }, (_, i) => detail(`0270${String(i).padStart(4, '0')}`));

  it('página 1 cheia, página 3 com o resto', () => {
    const p1 = paginateRelinkRows(rows, 1);
    expect(p1.items).toHaveLength(25);
    expect(p1).toMatchObject({ page: 1, pageCount: 3, total: 60, from: 1, to: 25 });
    const p3 = paginateRelinkRows(rows, 3);
    expect(p3.items).toHaveLength(10);
    expect(p3).toMatchObject({ from: 51, to: 60 });
  });

  it('página além do fim cai na última válida', () => {
    expect(paginateRelinkRows(rows, 99).page).toBe(3);
  });
});
