import { describe, expect, it } from 'vitest';
import {
  coursesWithoutTranscripts, EMPTY_TRANSCRIPT_FILTERS, filterTranscripts, lookupStudents, paginateTranscripts,
  STUDENT_LOOKUP_LIMIT, summarizeTranscripts,
  TRANSCRIPT_PAGE_SIZE, withMigrationTargetRows,
  type MatrixTranscriptSummary, type MatrixVersionRef, type TranscriptListItem,
} from '@/lib/historicos-lista';

const item = (over: Partial<TranscriptListItem> = {}): TranscriptListItem => ({
  id: 't1', matrixId: 'm1', courseId: 'c1', courseName: 'Direito',
  matrixLabel: 'Grade 02', matrixVersion: 1, studentName: 'Aluno 001',
  enrollment: '90000001', entryCount: 10, pendingCount: 0, failureCount: 0,
  ...over,
});

describe('resumo da lista de históricos', () => {
  it('agrega totais por curso e por matriz, com pendências separadas', () => {
    const list = [
      item({ id: 'a', pendingCount: 2 }),
      item({ id: 'b', enrollment: '90000002', pendingCount: 0 }),
      item({ id: 'c', enrollment: '90000003', pendingCount: 3, matrixId: 'm2', matrixLabel: 'Grade 01' }),
      item({ id: 'd', enrollment: '90000004', courseId: 'c2', courseName: 'Administração', matrixId: 'm3', matrixLabel: 'Grade 06' }),
    ];
    const s = summarizeTranscripts(list);
    expect(s.total).toBe(4);
    expect(s.studentsWithPendencies).toBe(2);
    expect(s.pendingCount).toBe(5);
    expect(s.courseCount).toBe(2);
    expect(s.byCourse.map(c => [c.courseName, c.transcripts, c.pendingCount])).toEqual([
      ['Administração', 1, 0], ['Direito', 3, 5],
    ]);
    expect(s.byMatrix.map(m => [m.matrixLabel, m.transcripts, m.studentsWithPendencies])).toEqual([
      ['Grade 06', 1, 0], ['Grade 01', 1, 1], ['Grade 02', 2, 1],
    ]);
  });

  it('lista vazia gera resumo zerado', () => {
    const s = summarizeTranscripts([]);
    expect(s).toMatchObject({ total: 0, studentsWithPendencies: 0, pendingCount: 0, courseCount: 0 });
    expect(s.byCourse).toEqual([]);
    expect(s.byMatrix).toEqual([]);
  });
});

describe('filtros da lista de históricos', () => {
  const list = [
    item({ id: 'a', studentName: 'José Ávila', enrollment: '90000001', pendingCount: 2, failureCount: 1 }),
    item({ id: 'b', studentName: 'Aluno 002', enrollment: '90000002', pendingCount: 0, failureCount: 0 }),
    item({ id: 'c', studentName: 'Aluno 003', enrollment: '90000003', pendingCount: 1, failureCount: null, courseId: 'c2', courseName: 'Administração', matrixId: 'm3' }),
  ];
  const f = (over: Partial<typeof EMPTY_TRANSCRIPT_FILTERS>) => ({ ...EMPTY_TRANSCRIPT_FILTERS, ...over });

  it('busca por matrícula e por nome sem acento/caixa', () => {
    expect(filterTranscripts(list, f({ query: '0002' })).map(t => t.id)).toEqual(['b']);
    expect(filterTranscripts(list, f({ query: 'jose avila' })).map(t => t.id)).toEqual(['a']);
    expect(filterTranscripts(list, f({ query: 'ÁVILA' })).map(t => t.id)).toEqual(['a']);
  });

  it('filtra por curso e por matriz', () => {
    expect(filterTranscripts(list, f({ courseId: 'c2' })).map(t => t.id)).toEqual(['c']);
    expect(filterTranscripts(list, f({ matrixId: 'm3' })).map(t => t.id)).toEqual(['c']);
    expect(filterTranscripts(list, f({ courseId: 'c1', matrixId: 'm3' }))).toEqual([]);
  });

  it('filtro de pendências e de situação por reprovações do snapshot', () => {
    expect(filterTranscripts(list, f({ onlyPending: true })).map(t => t.id)).toEqual(['a', 'c']);
    expect(filterTranscripts(list, f({ situation: 'com_reprovacoes' })).map(t => t.id)).toEqual(['a']);
    // failureCount null (registro antigo, sem snapshot) não conta como reprovação.
    expect(filterTranscripts(list, f({ situation: 'sem_reprovacoes' })).map(t => t.id)).toEqual(['b', 'c']);
  });
});

describe('paginação da lista de históricos', () => {
  it('página padrão tem 25 itens e a navegação cobre o total', () => {
    const list = Array.from({ length: 60 }, (_, i) => item({ id: `t${i}` }));
    expect(TRANSCRIPT_PAGE_SIZE).toBe(25);
    const p1 = paginateTranscripts(list, 1);
    expect(p1.items).toHaveLength(25);
    expect([p1.page, p1.pageCount, p1.from, p1.to]).toEqual([1, 3, 1, 25]);
    const p3 = paginateTranscripts(list, 3);
    expect(p3.items).toHaveLength(10);
    expect([p3.from, p3.to]).toEqual([51, 60]);
  });

  it('página fora do intervalo é corrigida (clamp) e lista vazia não quebra', () => {
    const list = Array.from({ length: 30 }, (_, i) => item({ id: `t${i}` }));
    expect(paginateTranscripts(list, 99).page).toBe(2);
    expect(paginateTranscripts(list, 0).page).toBe(1);
    const empty = paginateTranscripts([], 5);
    expect([empty.items.length, empty.page, empty.pageCount, empty.from, empty.to]).toEqual([0, 1, 1, 0, 0]);
  });

  it('escala: 3.000 históricos resumem, filtram e paginam sem listar tudo', () => {
    const list = Array.from({ length: 3000 }, (_, i) => item({
      id: `t${i}`, enrollment: `9${String(i).padStart(7, '0')}`,
      studentName: `Aluno ${i}`, pendingCount: i % 5 === 0 ? 1 : 0,
      courseId: i % 2 ? 'c2' : 'c1', courseName: i % 2 ? 'Administração' : 'Direito',
      matrixId: i % 2 ? 'm3' : 'm1',
    }));
    const s = summarizeTranscripts(list);
    expect(s.total).toBe(3000);
    expect(s.studentsWithPendencies).toBe(600);
    const pending = filterTranscripts(list, { ...EMPTY_TRANSCRIPT_FILTERS, onlyPending: true });
    expect(pending).toHaveLength(600);
    const page = paginateTranscripts(list, 1);
    expect(page.items).toHaveLength(25);
    expect(page.pageCount).toBe(120);
  });
});

describe('cursos sem alunos (zero históricos importados)', () => {
  const courses = [
    { id: 'c1', name: 'Direito' },
    { id: 'c2', name: 'Serviço Social' },
    { id: 'c3', name: 'Psicologia' },
    { id: 'c4', name: 'Arquitetura e Urbanismo' },
    { id: 'c5', name: 'Medicina' },
  ];
  const matrices = [
    { courseId: 'c2', status: 'published' },
    { courseId: 'c3', status: 'draft' },
    { courseId: 'c4', status: 'archived' },
    { courseId: 'c5', status: 'draft' },
    { courseId: 'c5', status: 'published' },
  ];
  const list = [item({ courseId: 'c1' })];

  it('lista só os cursos sem nenhum histórico, com o estado da matriz de cada um', () => {
    const empty = coursesWithoutTranscripts(courses, matrices, list);
    expect(empty.map(c => [c.courseName, c.matrixState])).toEqual([
      ['Arquitetura e Urbanismo', 'arquivada'],
      ['Medicina', 'publicada'],
      ['Psicologia', 'rascunho'],
      ['Serviço Social', 'publicada'],
    ]);
  });

  it('curso sem nenhuma matriz entra como sem_matriz; publicada vence rascunho', () => {
    const empty = coursesWithoutTranscripts(
      [...courses, { id: 'c6', name: 'Teologia' }], matrices, list);
    expect(empty.find(c => c.courseId === 'c6')).toMatchObject({ matrixState: 'sem_matriz', matrixCount: 0 });
    expect(empty.find(c => c.courseId === 'c5')).toMatchObject({ matrixState: 'publicada', matrixCount: 2 });
  });

  it('sem históricos importados, todos os cursos do cadastro aparecem', () => {
    expect(coursesWithoutTranscripts(courses, matrices, [])).toHaveLength(5);
  });

  it('cadastro vazio ou ids duplicados não quebram nem repetem curso', () => {
    expect(coursesWithoutTranscripts([], matrices, list)).toEqual([]);
    const dup = coursesWithoutTranscripts([courses[1], courses[1]], matrices, list);
    expect(dup).toHaveLength(1);
  });
});

describe('busca direta do aluno (atalho da trajetória)', () => {
  const list = [
    item({ id: 'a', studentName: 'José Ávila', enrollment: '04300001' }),
    item({ id: 'b', studentName: 'Maria José Silva', enrollment: '04300002' }),
    item({ id: 'c', studentName: 'Josefa Ramos', enrollment: '02700337' }),
  ];

  it('busca vazia não casa nada', () => {
    expect(lookupStudents(list, '')).toEqual({ matches: [], totalMatches: 0, exactEnrollment: null });
    expect(lookupStudents(list, '   ')).toEqual({ matches: [], totalMatches: 0, exactEnrollment: null });
  });

  it('matrícula exata vem marcada e em primeiro, apta a abrir direto', () => {
    const r = lookupStudents(list, '04300002');
    expect(r.exactEnrollment?.id).toBe('b');
    expect(r.matches[0].id).toBe('b');
    expect(r.totalMatches).toBe(1);
  });

  it('trecho de matrícula e nome sem acento casam como na lista', () => {
    expect(lookupStudents(list, '2700').matches.map(t => t.id)).toEqual(['c']);
    expect(lookupStudents(list, 'jose').totalMatches).toBe(3);
    // Nome que COMEÇA com a busca vem antes de quem só contém o trecho.
    expect(lookupStudents(list, 'jose').matches.map(t => t.id)).toEqual(['a', 'c', 'b']);
    expect(lookupStudents(list, 'jose').exactEnrollment).toBeNull();
  });

  it('limita a exibição sem perder o total', () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      item({ id: `t${i}`, studentName: `Aluno ${i}`, enrollment: `9000${String(i).padStart(4, '0')}` }));
    const r = lookupStudents(many, 'aluno');
    expect(r.totalMatches).toBe(12);
    expect(r.matches).toHaveLength(STUDENT_LOOKUP_LIMIT);
    expect(lookupStudents(many, 'aluno', 3).matches).toHaveLength(3);
  });

  it('sem casamento, devolve vazio (a tela mostra o estado vazio)', () => {
    expect(lookupStudents(list, 'xyz')).toEqual({ matches: [], totalMatches: 0, exactEnrollment: null });
  });
});

describe('destinos de migração sem históricos (linha da tabela por curso e matriz)', () => {
  // Cenário real (Matemática Semi, 2026-12-21): a GRADE 01 foi
  // republicada — v1 arquivada com os 9 históricos, v3 publicada com
  // ZERO. O resumo só traz a v1; sem a linha sintética da v3, o botão
  // "Migrar históricos da v1" não aparece em lugar nenhum.
  const byMatrix: MatrixTranscriptSummary[] = [
    { matrixId: 'mv1', courseId: 'c9', courseName: 'Matemática', matrixLabel: 'GRADE 01',
      matrixVersion: 1, transcripts: 9, studentsWithPendencies: 9, pendingCount: 67 },
    { matrixId: 'm1', courseId: 'c1', courseName: 'Direito', matrixLabel: 'Grade 02',
      matrixVersion: 1, transcripts: 40, studentsWithPendencies: 14, pendingCount: 28 },
  ];
  const ref = (over: Partial<MatrixVersionRef> = {}): MatrixVersionRef => ({
    id: 'mv3', courseId: 'c9', courseName: 'Matemática', label: 'GRADE 01',
    version: 3, status: 'published', ...over,
  });

  it('inclui a publicada sem históricos que tem origem com históricos, zerada e ao lado da origem', () => {
    const rows = withMigrationTargetRows(byMatrix, [ref(),
      ref({ id: 'mv1', version: 1, status: 'archived' })]);
    expect(rows.map(r => [r.courseName, r.matrixVersion, r.transcripts])).toEqual([
      ['Direito', 1, 40], ['Matemática', 1, 9], ['Matemática', 3, 0],
    ]);
    const target = rows.find(r => r.matrixId === 'mv3')!;
    expect(target).toMatchObject({ studentsWithPendencies: 0, pendingCount: 0, matrixLabel: 'GRADE 01' });
  });

  it('não inclui rascunho nem arquivada sem históricos', () => {
    expect(withMigrationTargetRows(byMatrix, [ref({ status: 'draft' })])).toHaveLength(2);
    expect(withMigrationTargetRows(byMatrix, [ref({ status: 'archived' })])).toHaveLength(2);
  });

  it('não inclui publicada sem origem migrável (nenhuma outra versão com históricos)', () => {
    expect(withMigrationTargetRows(byMatrix, [
      ref({ id: 'mx', courseId: 'c7', courseName: 'Psicologia', label: 'Grade 01', version: 1 }),
    ])).toHaveLength(2);
    // Outra versão da mesma grade, mas também sem históricos, não é origem:
    // sem nenhuma versão com históricos no resumo, a publicada não entra.
    const onlyDireito = byMatrix.filter(r => r.courseId === 'c1');
    expect(withMigrationTargetRows(onlyDireito, [
      ref(), ref({ id: 'mv1', version: 1, status: 'archived' }),
    ])).toHaveLength(1);
  });

  it('não duplica a publicada que já está no resumo', () => {
    const withTarget = [...byMatrix,
      { matrixId: 'mv3', courseId: 'c9', courseName: 'Matemática', matrixLabel: 'GRADE 01',
        matrixVersion: 3, transcripts: 2, studentsWithPendencies: 1, pendingCount: 4 }];
    const rows = withMigrationTargetRows(withTarget, [ref()]);
    expect(rows).toHaveLength(3);
    expect(rows.find(r => r.matrixId === 'mv3')!.transcripts).toBe(2);
  });

  it('sem destino novo, devolve as linhas do resumo intactas', () => {
    expect(withMigrationTargetRows(byMatrix, [])).toEqual(byMatrix);
  });
});
