import { describe, expect, it } from 'vitest';
import {
  analyzeGhosts, classifyGhostRecord, filterGhostFindings, paginateGhostFindings,
  situationCountsFromEntries, GHOST_CATEGORIES,
  type GhostRecordInput, type GhostSituationCounts,
} from './historicos-fantasmas';

const base = (over: Partial<GhostRecordInput> = {}): GhostRecordInput => ({
  id: 't1', enrollment: '02700337', studentName: 'Aluno Teste',
  courseId: 'c1', courseName: 'Direito', matrixId: 'm1', matrixLabel: 'GRADE 01', matrixVersion: 1,
  entryCount: 40, overallAverage: 7.5, failureCount: 1, situations: null,
  ...over,
});

const sit = (over: Partial<GhostSituationCounts> = {}): GhostSituationCounts => ({
  total: 20, approved: 10, inProgress: 2, rf: 1, ...over,
});

describe('matrícula anômala', () => {
  it('matrícula de 8 dígitos não é anômala', () => {
    expect(classifyGhostRecord(base())).toEqual([]);
  });

  it('os 4 truncados identificados (7 dígitos) caem na categoria', () => {
    for (const enrollment of ['0770021', '1200021', '4700001', '2300021']) {
      expect(classifyGhostRecord(base({ enrollment }))).toContain('matricula_anomala');
    }
  });

  it('tamanho maior que 8 também é anômalo', () => {
    expect(classifyGhostRecord(base({ enrollment: '027003370' }))).toContain('matricula_anomala');
  });

  it('caso 2300021: anômala com histórico íntegro não ganha nenhum sinal', () => {
    // É o ÚNICO histórico da aluna (46 disciplinas, conteúdo correto):
    // a categoria marca o formato do registro, não o aluno — e nenhum
    // sinal de inatividade pode acompanhá-la.
    const cats = classifyGhostRecord(base({
      enrollment: '2300021', entryCount: 46, overallAverage: 6.8, failureCount: 2,
      situations: sit({ total: 46, approved: 40, inProgress: 0, rf: 2 }),
    }));
    expect(cats).toEqual(['matricula_anomala']);
  });
});

describe('sinal forte', () => {
  it('média global 0,00 entra pelo ramo da média, mesmo sem contagens por situação', () => {
    expect(classifyGhostRecord(base({ overallAverage: 0 }))).toEqual(['sinal_forte']);
  });

  it('média 0,00 entra mesmo com aprovadas (a definição é a união dos ramos)', () => {
    const cats = classifyGhostRecord(base({
      overallAverage: 0, situations: sit({ approved: 3, inProgress: 1 }),
    }));
    expect(cats).toContain('sinal_forte');
    expect(cats).not.toContain('sinal_fraco');
  });

  it('sem aprovadas e sem curso entra pelo ramo das contagens', () => {
    const cats = classifyGhostRecord(base({
      overallAverage: null, situations: sit({ approved: 0, inProgress: 0, rf: 5 }),
    }));
    expect(cats).toEqual(['sinal_forte']);
  });

  it('média null (sem nenhuma nota) sem contagens não inventa sinal', () => {
    expect(classifyGhostRecord(base({ overallAverage: null }))).toEqual([]);
  });

  it('com aprovadas e média normal não entra', () => {
    expect(classifyGhostRecord(base({ situations: sit() }))).toEqual([]);
  });
});

describe('todas RF', () => {
  it('todas as disciplinas RF: entra em todas_rf e, contido, no sinal forte', () => {
    const cats = classifyGhostRecord(base({
      overallAverage: 0, situations: sit({ total: 10, approved: 0, inProgress: 0, rf: 10 }),
    }));
    expect(cats).toEqual(['sinal_forte', 'todas_rf']);
  });

  it('quase todas RF (uma RN no meio) não é todas_rf, mas segue sinal forte', () => {
    const cats = classifyGhostRecord(base({
      overallAverage: 0, situations: sit({ total: 10, approved: 0, inProgress: 0, rf: 9 }),
    }));
    expect(cats).toEqual(['sinal_forte']);
  });

  it('sem contagens por situação, todas_rf nunca é inferido do snapshot RF+RN', () => {
    // failureCount soma RF+RN: dele não se pode concluir "todas RF".
    const cats = classifyGhostRecord(base({ overallAverage: 0, failureCount: 40, entryCount: 40 }));
    expect(cats).toEqual(['sinal_forte']);
  });
});

describe('sinal fraco', () => {
  it('sem aprovadas mas com disciplinas em curso: só sinal fraco', () => {
    const cats = classifyGhostRecord(base({
      overallAverage: null, situations: sit({ approved: 0, inProgress: 3, rf: 2 }),
    }));
    expect(cats).toEqual(['sinal_fraco']);
  });

  it('é disjunto do sinal forte pelo ramo das contagens', () => {
    const cats = classifyGhostRecord(base({
      overallAverage: 5.2, situations: sit({ approved: 0, inProgress: 1, rf: 0 }),
    }));
    expect(cats).toEqual(['sinal_fraco']);
  });
});

describe('sem disciplinas lidas', () => {
  it('entryCount 0 é falha de leitura, sem nenhum sinal de inatividade', () => {
    const cats = classifyGhostRecord(base({
      entryCount: 0, overallAverage: null, failureCount: null,
      situations: sit({ total: 0, approved: 0, inProgress: 0, rf: 0 }),
    }));
    expect(cats).toEqual(['sem_disciplinas']);
  });

  it('contagens zeradas (total 0) não disparam os ramos por situação', () => {
    const cats = classifyGhostRecord(base({
      entryCount: 5, overallAverage: null,
      situations: sit({ total: 0, approved: 0, inProgress: 0, rf: 0 }),
    }));
    expect(cats).toEqual([]);
  });
});

describe('sobreposições', () => {
  it('um registro pode acumular categorias, na ordem canônica', () => {
    const cats = classifyGhostRecord(base({
      enrollment: '0770021', entryCount: 0, overallAverage: 0, failureCount: 0,
    }));
    expect(cats).toEqual(['matricula_anomala', 'sinal_forte', 'sem_disciplinas']);
    const order = GHOST_CATEGORIES.map(c => c.id);
    expect([...cats].sort((a, b) => order.indexOf(a) - order.indexOf(b))).toEqual(cats);
  });
});

describe('situationCountsFromEntries', () => {
  it('conta aprovadas (AD/AF/AC/EQ/TR), em curso (CU) e RF separados', () => {
    const counts = situationCountsFromEntries([
      { situation: 'AD' }, { situation: 'AF' }, { situation: 'AC' }, { situation: 'EQ' },
      { situation: 'TR' }, { situation: 'CU' }, { situation: 'RF' }, { situation: 'RN' },
      { situation: 'DP' }, { situation: 'OU' },
    ]);
    expect(counts).toEqual({ total: 10, approved: 5, inProgress: 1, rf: 1 });
  });

  it('lista vazia zera tudo', () => {
    expect(situationCountsFromEntries([])).toEqual({ total: 0, approved: 0, inProgress: 0, rf: 0 });
  });
});

describe('analyzeGhosts', () => {
  it('conta por categoria com sobreposição e sinalizados distintos', () => {
    const a = analyzeGhosts([
      base({ id: 'a', enrollment: '0770021', overallAverage: 0 }),
      base({ id: 'b', enrollment: '02700001', entryCount: 0, overallAverage: null, failureCount: null }),
      base({ id: 'c', enrollment: '02700002' }),
    ]);
    expect(a.totalRecords).toBe(3);
    expect(a.flagged).toBe(2);
    expect(a.counts).toEqual({
      matricula_anomala: 1, sinal_forte: 1, todas_rf: 0, sinal_fraco: 0, sem_disciplinas: 1,
    });
    expect(a.findings.map(f => f.id)).toEqual(['a', 'b']);
  });

  it('sem nenhuma contagem por situação: todas_rf/sinal_fraco não calculáveis e sinal_forte parcial', () => {
    const a = analyzeGhosts([base(), base({ id: 'b', enrollment: '02700009' })]);
    expect(a.recordsWithSituations).toBe(0);
    expect(a.unavailableCategories).toEqual(['todas_rf', 'sinal_fraco']);
    expect(a.partialCategories).toEqual(['sinal_forte']);
  });

  it('com contagens em toda a lista: nada indisponível nem parcial', () => {
    const a = analyzeGhosts([
      base({ situations: sit() }),
      base({ id: 'b', enrollment: '02700009', situations: sit({ approved: 0, inProgress: 0, rf: 20 }) }),
    ]);
    expect(a.recordsWithSituations).toBe(2);
    expect(a.unavailableCategories).toEqual([]);
    expect(a.partialCategories).toEqual([]);
    expect(a.counts.todas_rf).toBe(1);
    expect(a.counts.sinal_forte).toBe(1);
  });

  it('com contagens em parte da lista: categorias por situação ficam parciais', () => {
    const a = analyzeGhosts([base({ situations: sit() }), base({ id: 'b', enrollment: '02700009' })]);
    expect(a.unavailableCategories).toEqual([]);
    expect(a.partialCategories).toEqual(['sinal_forte', 'todas_rf', 'sinal_fraco']);
  });

  it('ordena por gravidade: anômala antes de sinal forte, antes de sem disciplinas', () => {
    const a = analyzeGhosts([
      base({ id: 'sem', enrollment: '02700001', entryCount: 0, overallAverage: null, failureCount: null }),
      base({ id: 'forte', enrollment: '02700002', overallAverage: 0 }),
      base({ id: 'anom', enrollment: '123', overallAverage: 8 }),
    ]);
    expect(a.findings.map(f => f.id)).toEqual(['anom', 'forte', 'sem']);
  });

  it('lista vazia: totais zerados e nenhuma indisponibilidade declarada', () => {
    const a = analyzeGhosts([]);
    expect(a.totalRecords).toBe(0);
    expect(a.flagged).toBe(0);
    expect(a.unavailableCategories).toEqual([]);
    expect(a.partialCategories).toEqual([]);
  });
});

describe('filterGhostFindings e paginateGhostFindings', () => {
  const findings = analyzeGhosts([
    base({ id: 'a', enrollment: '0770021', studentName: 'José Ávila', courseId: 'fono', courseName: 'Fonoaudiologia' }),
    base({
      id: 'b', enrollment: '12000211', studentName: 'Maria Clara', courseId: 'farm', courseName: 'Farmácia',
      matrixId: 'm2', matrixLabel: 'GRADE 02', overallAverage: 0,
    }),
    base({ id: 'c', enrollment: '2300021', studentName: 'Ana', courseId: 'bio', courseName: 'Biomedicina', overallAverage: 6 }),
  ]).findings;

  it('busca por trecho da matrícula e por nome sem acento', () => {
    expect(filterGhostFindings(findings, { query: '077002', category: '', courseId: '', matrixId: '' }).map(f => f.id)).toEqual(['a']);
    expect(filterGhostFindings(findings, { query: 'jose avila', category: '', courseId: '', matrixId: '' }).map(f => f.id)).toEqual(['a']);
  });

  it('filtra por categoria, curso e matriz', () => {
    expect(filterGhostFindings(findings, { query: '', category: 'matricula_anomala', courseId: '', matrixId: '' }).map(f => f.id)).toEqual(['c', 'a']);
    expect(filterGhostFindings(findings, { query: '', category: 'sinal_forte', courseId: '', matrixId: '' }).map(f => f.id)).toEqual(['b']);
    expect(filterGhostFindings(findings, { query: '', category: '', courseId: 'farm', matrixId: '' }).map(f => f.id)).toEqual(['b']);
    expect(filterGhostFindings(findings, { query: '', category: '', courseId: '', matrixId: 'm2' }).map(f => f.id)).toEqual(['b']);
  });

  it('pagina com clamp e posições 1-based', () => {
    const page = paginateGhostFindings(findings, 9, 2);
    expect(page.pageCount).toBe(2);
    expect(page.page).toBe(2);
    expect(page.items).toHaveLength(1);
    expect(page.from).toBe(3);
    expect(page.to).toBe(3);
    expect(page.total).toBe(3);
  });
});
