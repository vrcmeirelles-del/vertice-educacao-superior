// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HistoricosAluno from './HistoricosAluno';

const api = vi.hoisted(() => ({
  list: vi.fn(), get: vi.fn(), import: vi.fn(),
  decide: vi.fn(), revert: vi.fn(), readPdf: vi.fn(),
  rematchPreview: vi.fn(), rematchApply: vi.fn(),
  migrationPreview: vi.fn(), migrationApply: vi.fn(),
}));
vi.mock('@/lib/historicos-aluno-api', () => ({
  listTranscripts: api.list,
  getTranscript: api.get,
  importTranscript: api.import,
  decidePendency: api.decide,
  revertMatch: api.revert,
  readTranscriptPdf: api.readPdf,
  previewRematch: api.rematchPreview,
  applyRematch: api.rematchApply,
  previewMatrixMigration: api.migrationPreview,
  applyMatrixMigration: api.migrationApply,
}));

const REMATCH_PREVIEW = {
  matrixId: 'm1', courseId: 'c1', courseName: 'Direito',
  matrixLabel: 'Grade 02', matrixVersion: 1,
  totalPending: 28, resolvable: 22, stillPending: 6,
  byRule: { codigo_exato: 3, equivalencia_publicada: 0, code_period: 10, code_name: 5, name_cross_code: 4 },
  equivalenceConflicts: 0,
  samples: {
    codigo_exato: [],
    equivalencia_publicada: [],
    code_period: [{ enrollment: '90000004', studentName: 'Aluno 004',
      entryCode: 'FONO17', entryName: 'Práticas de Extensão na Saúde', entryPeriod: 5, entryHours: 68,
      componentCode: 'FONO17', componentName: 'Práticas de Extensão na Saúde', componentPeriod: 5, componentHours: 68 }],
    code_name: [],
    name_cross_code: [{ enrollment: '90000005', studentName: 'Aluno 005',
      entryCode: 'FONO01', entryName: 'Anatomia Humana', entryPeriod: 1, entryHours: 102,
      componentCode: 'F07', componentName: 'Anatomia Humana', componentPeriod: 1, componentHours: 102 }],
  },
};
const MATRIX_M1 = {
  id: 'm1', courseId: 'c1', courseName: 'Direito', label: 'Grade 02', shift: 'Noturno',
  modality: 'Presencial', validFromSemester: '2026/1', validToSemester: null,
  status: 'published', version: 1,
} as never;

// Massa sintética: 60 históricos — 40 de Direito (matriz m1) e 20 de
// Administração (matriz m2); pendência quando i % 3 === 0; reprovação
// quando i % 4 === 0. Nomes e matrículas fictícios.
const summary = (i: number) => {
  const adm = i >= 40;
  return {
    id: `t${i}`, matrixId: adm ? 'm2' : 'm1', courseId: adm ? 'c2' : 'c1',
    courseName: adm ? 'Administração' : 'Direito',
    matrixLabel: adm ? 'Grade 06' : 'Grade 02', matrixVersion: 1,
    studentName: `Aluno ${String(i + 1).padStart(3, '0')}`,
    enrollment: `9000${String(i + 1).padStart(4, '0')}`,
    entrySemester: '2024/1', entryMode: 'Vestibular', declaredCompletedHours: 300,
    entryCount: 12, pendingCount: i % 3 === 0 ? 2 : 0, createdAt: '2026-12-19T00:00:00Z',
    classGroup: null, overallAverage: 8.5, failureCount: i % 4 === 0 ? 1 : 0,
    enrollmentSemesters: 4,
  };
};
const ALL = Array.from({ length: 60 }, (_, i) => summary(i));

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  api.list.mockReset().mockResolvedValue({ canWrite: false, transcripts: ALL });
  api.get.mockReset().mockImplementation(async (_institutionId: string, id: string) => {
    const t = ALL.find(x => x.id === id)!;
    return { canWrite: false, transcript: t, entries: [], components: [], enrichmentProposals: [], auditEvents: [] };
  });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

async function render() {
  await act(async () => root.render(<HistoricosAluno institutionId="i1" matrices={[]} canWrite={false} />));
}

function setValue(el: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
}

async function setControl(el: HTMLInputElement | HTMLSelectElement, value: string) {
  await act(async () => setValue(el, value));
}

const cards = () => host.querySelectorAll('.m-card');
const button = (text: string) => [...host.querySelectorAll('button')].find(b => b.textContent === text)!;

describe('Históricos e trajetória — lista escalável', () => {
  it('abre com resumo por curso/matriz e só a primeira página de 25 alunos', async () => {
    await render();
    expect(host.querySelector('[aria-label="Resumo dos históricos"]')).toBeTruthy();
    expect(host.textContent).toContain('Alunos com pendências');
    // Tabela por curso e matriz: 2 linhas (Direito/Grade 02 e Administração/Grade 06).
    const rows = host.querySelectorAll('table[aria-label="Históricos por curso e matriz"] tbody tr');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('Administração');
    expect(rows[1].textContent).toContain('Direito');
    // Paginação: 25 cartões, nunca os 60 de uma vez.
    expect(cards()).toHaveLength(25);
    expect(host.textContent).toContain('Mostrando 1–25 de 60');
    expect(host.textContent).toContain('Página 1 de 3');
  });

  it('navega pelas páginas sem perder o total', async () => {
    await render();
    await act(async () => button('Próxima').click());
    expect(cards()).toHaveLength(25);
    expect(host.textContent).toContain('Mostrando 26–50 de 60');
    expect(host.textContent).toContain('Página 2 de 3');
    await act(async () => button('Próxima').click());
    expect(cards()).toHaveLength(10);
    expect(host.textContent).toContain('Mostrando 51–60 de 60');
    expect(button('Próxima').disabled).toBe(true);
    await act(async () => button('Anterior').click());
    expect(host.textContent).toContain('Página 2 de 3');
  });

  it('busca por matrícula e por nome recorta a lista e volta à página 1', async () => {
    await render();
    await act(async () => button('Próxima').click());
    const search = host.querySelector<HTMLInputElement>('input[aria-label="Buscar na lista por nome ou matrícula"]')!;
    await setControl(search, ALL[59].enrollment);
    expect(cards()).toHaveLength(1);
    expect(host.textContent).toContain(ALL[59].enrollment);
    await setControl(search, 'aluno 007');
    expect(cards()).toHaveLength(1);
    expect(host.textContent).toContain(ALL[6].enrollment);
  });

  it('filtra por curso, por matriz e pelo chip de pendências', async () => {
    await render();
    const course = host.querySelector<HTMLSelectElement>('select[aria-label="Filtrar por curso"]')!;
    await setControl(course, 'c2');
    expect(cards()).toHaveLength(20);
    expect(host.textContent).toContain('Mostrando 1–20 de 20');
    await setControl(course, '');
    const matrix = host.querySelector<HTMLSelectElement>('select[aria-label="Filtrar por matriz"]')!;
    await setControl(matrix, 'm1');
    expect(cards()).toHaveLength(25);
    expect(host.textContent).toContain('de 40 histórico(s)');
    await setControl(matrix, '');
    await act(async () => button('Com pendências').click());
    // i % 3 === 0 em 0..59 → 20 alunos com pendência.
    expect(cards()).toHaveLength(20);
    expect(host.textContent).toContain('Mostrando 1–20 de 20');
  });

  it('filtro de situação usa as reprovações do snapshot', async () => {
    await render();
    const situation = host.querySelector<HTMLSelectElement>('select[aria-label="Filtrar por situação"]')!;
    await setControl(situation, 'com_reprovacoes');
    // i % 4 === 0 em 0..59 → 15 alunos.
    expect(cards()).toHaveLength(15);
  });

  it('abre a trajetória do aluno a partir do cartão paginado', async () => {
    await render();
    const first = cards()[0];
    const open = [...first.querySelectorAll('button')].find(b => b.textContent === 'Trajetória e o que falta')!;
    await act(async () => open.click());
    expect(api.get).toHaveBeenCalledWith('i1', 't0');
    expect(host.textContent).toContain('Integralizada');
    expect(host.textContent).toContain('Nenhuma pendência.');
  });

  it('sem históricos, mostra o estado vazio sem resumo nem paginação', async () => {
    api.list.mockResolvedValue({ canWrite: false, transcripts: [] });
    await render();
    expect(host.textContent).toContain('Nenhum histórico importado ainda.');
    expect(host.querySelector('[aria-label="Resumo dos históricos"]')).toBeNull();
    expect(cards()).toHaveLength(0);
  });
});

describe('Históricos — recasamento de pendências (PR A + PR B)', () => {
  async function renderWritable() {
    await act(async () => root.render(
      <HistoricosAluno institutionId="i1" matrices={[MATRIX_M1]} canWrite />));
  }
  const matrixRow = (name: string) =>
    [...host.querySelectorAll('table[aria-label="Históricos por curso e matriz"] tbody tr')]
      .find(r => r.textContent!.includes(name))!;
  const rowButton = (name: string, text: string) =>
    [...matrixRow(name).querySelectorAll('button')].find(b => b.textContent === text)!;

  beforeEach(() => {
    api.rematchPreview.mockReset().mockResolvedValue(REMATCH_PREVIEW);
    api.rematchApply.mockReset().mockResolvedValue({
      matrixId: 'm1', matched: 22,
      byRule: { codigo_exato: 3, equivalencia_publicada: 0, code_period: 10, code_name: 5, name_cross_code: 4 },
      proposals: 1, stillPending: 6,
    });
  });

  it('sem permissão de escrita, a tabela por matriz não oferece recasamento', async () => {
    await render();
    expect(rowButton('Direito', 'Recasar pendências')).toBeUndefined();
  });

  it('prévia mostra contagens por regra e amostras, sem aplicar', async () => {
    await renderWritable();
    await act(async () => rowButton('Direito', 'Recasar pendências').click());
    expect(api.rematchPreview).toHaveBeenCalledWith('i1', 'm1');
    expect(api.rematchApply).not.toHaveBeenCalled();
    const panel = host.querySelector('[aria-label="Prévia do recasamento"]')!;
    expect(panel.textContent).toContain('Recasamento de pendências — Direito · Grade 02 v1');
    expect(panel.textContent).toContain('Código duplicado → período cursado');
    expect(panel.textContent).toContain('Aluno 004');
    expect(panel.textContent).toContain('Práticas de Extensão na Saúde');
    // Regra nova (PR B): rótulo próprio e amostra com os códigos
    // divergentes lado a lado (histórico FONO01 × componente F07).
    expect(panel.textContent).toContain('Nome + CH + período (código de outra geração)');
    expect(panel.textContent).toContain('FONO01 · Anatomia Humana');
    expect(panel.textContent).toContain('F07 · Anatomia Humana');
    // Cancelar fecha a prévia sem aplicar nada.
    await act(async () => button('Cancelar').click());
    expect(host.querySelector('[aria-label="Prévia do recasamento"]')).toBeNull();
    expect(api.rematchApply).not.toHaveBeenCalled();
  });

  it('aplicar chama o servidor, avisa o resultado e recarrega a lista', async () => {
    await renderWritable();
    const callsBefore = api.list.mock.calls.length;
    await act(async () => rowButton('Direito', 'Recasar pendências').click());
    await act(async () => button('Aplicar recasamento').click());
    expect(api.rematchApply).toHaveBeenCalledWith('i1', 'm1');
    expect(host.textContent).toContain('Recasamento aplicado: 22 disciplina(s) casada(s)');
    expect(host.textContent).toContain('4 por nome+CH+período com código de outra geração');
    expect(host.textContent).toContain('6 pendência(s) restante(s) nesta matriz');
    expect(host.querySelector('[aria-label="Prévia do recasamento"]')).toBeNull();
    expect(api.list.mock.calls.length).toBeGreaterThan(callsBefore);
  });

  it('equivalência publicada: contador próprio, amostra com o conjunto e aviso de conflito', async () => {
    // Caso do Direito (2026-12-22): D09 do histórico é DIR15 na GRADE 01
    // pelo conjunto publicado v1 — os nomes diferem entre codificações
    // ("DIREITO PENAL I" × "TEORIA DO CRIME") e nenhuma regra por nome
    // casaria. 3 pendências têm o código em conflito entre conjuntos.
    api.rematchPreview.mockReset().mockResolvedValue({
      ...REMATCH_PREVIEW,
      totalPending: 30, resolvable: 24, stillPending: 6,
      byRule: { codigo_exato: 3, equivalencia_publicada: 2, code_period: 10, code_name: 5, name_cross_code: 4 },
      equivalenceConflicts: 3,
      samples: {
        ...REMATCH_PREVIEW.samples,
        equivalencia_publicada: [{ enrollment: '02700005', studentName: 'Aluno 098',
          entryCode: 'D09', entryName: 'DIREITO PENAL I', entryPeriod: 2, entryHours: 60,
          componentCode: 'DIR15', componentName: 'TEORIA DO CRIME', componentPeriod: 2, componentHours: 60,
          equivalenceSetId: 'set-1', equivalenceSetVersion: 1 }],
      },
    });
    await renderWritable();
    await act(async () => rowButton('Direito', 'Recasar pendências').click());
    const panel = host.querySelector('[aria-label="Prévia do recasamento"]')!;
    expect(panel.textContent).toContain('Equivalência publicada (conjunto homologado)');
    expect(panel.textContent).toContain('D09 · DIREITO PENAL I');
    expect(panel.textContent).toContain('DIR15 · TEORIA DO CRIME');
    expect(panel.textContent).toContain('(conjunto v1)');
    expect(panel.textContent).toContain('Com conflito entre conjuntos publicados');
    expect(api.rematchApply).not.toHaveBeenCalled();
  });
});

describe('Históricos — migração entre versões da mesma grade', () => {
  // Piloto real (Matemática Semi, 2026-12-21): a GRADE 01 v1 foi
  // arquivada na republicação e a v3 publicada, mas os históricos
  // ficaram na v1. A linha da v1 não pode oferecer recasamento (o
  // servidor exige matriz publicada); a linha da v3 oferece migrar.
  const MIG_MATRICES = [
    { id: 'mv1', courseId: 'c9', courseName: 'Matemática', label: 'GRADE 01', shift: 'A confirmar',
      modality: 'Semipresencial', validFromSemester: '2026/1', validToSemester: null,
      status: 'archived', version: 1 } as never,
    { id: 'mv3', courseId: 'c9', courseName: 'Matemática', label: 'GRADE 01', shift: 'A confirmar',
      modality: 'Semipresencial', validFromSemester: '2026/1', validToSemester: null,
      status: 'published', version: 3 } as never,
  ];
  const MIG_TRANSCRIPTS = [
    { ...summary(0), id: 'mt1', matrixId: 'mv1', courseId: 'c9', courseName: 'Matemática',
      matrixLabel: 'GRADE 01', matrixVersion: 1, enrollment: '10500098', pendingCount: 9 },
    { ...summary(1), id: 'mt2', matrixId: 'mv1', courseId: 'c9', courseName: 'Matemática',
      matrixLabel: 'GRADE 01', matrixVersion: 1, enrollment: '10500099', pendingCount: 3 },
    { ...summary(2), id: 'mt3', matrixId: 'mv3', courseId: 'c9', courseName: 'Matemática',
      matrixLabel: 'GRADE 01', matrixVersion: 3, enrollment: '10500100', pendingCount: 1 },
  ];
  const MIGRATION_PREVIEW = {
    fromMatrixId: 'mv1', fromVersion: 1, toMatrixId: 'mv3', toVersion: 3,
    courseId: 'c9', courseName: 'Matemática', matrixLabel: 'GRADE 01',
    transcripts: 2, conflicts: 0, migratable: 2,
    automaticKept: 5, automaticUnmatched: 1, validatedKept: 0, validatedUnmatched: 0,
    rejectedPreserved: 0, pendingBefore: 12, pendingResolved: 7, pendingAfter: 6,
    byRule: { codigo_exato: 2, code_period: 0, code_name: 0, name_cross_code: 5 },
    samples: {
      codigo_exato: [], code_period: [], code_name: [],
      name_cross_code: [{ enrollment: '10500098', studentName: 'Aluno 001',
        entryCode: '01', entryName: 'SOCIOLOGIAEANTROPOLOGIADAEDUCAÇÃO', entryPeriod: 1, entryHours: 120,
        componentCode: 'LDGE120234', componentName: 'SOCIOLOGIA E ANTROPOLOGIA DA EDUCAÇÃO', componentPeriod: 1, componentHours: 120 }],
    },
  };
  const matrixRow = (version: string) =>
    [...host.querySelectorAll('table[aria-label="Históricos por curso e matriz"] tbody tr')]
      .find(r => r.textContent!.includes(`v${version}`))!;
  const rowButton = (version: string, text: string) =>
    [...matrixRow(version).querySelectorAll('button')].find(b => b.textContent === text);

  beforeEach(() => {
    api.list.mockReset().mockResolvedValue({ canWrite: true, transcripts: MIG_TRANSCRIPTS });
    api.migrationPreview.mockReset().mockResolvedValue(MIGRATION_PREVIEW);
    api.migrationApply.mockReset().mockResolvedValue({
      fromMatrixId: 'mv1', fromVersion: 1, toMatrixId: 'mv3', toVersion: 3,
      transcriptsMigrated: 2, conflictsSkipped: 0, automaticKept: 5, automaticUnmatched: 1,
      validatedKept: 0, validatedUnmatched: 0, matched: 7,
      byRule: { codigo_exato: 2, code_period: 0, code_name: 0, name_cross_code: 5 },
      proposals: 3, stillPending: 7,
    });
  });
  async function renderMigration() {
    await act(async () => root.render(
      <HistoricosAluno institutionId="i1" matrices={MIG_MATRICES} canWrite />));
  }

  it('matriz arquivada NÃO oferece recasamento; a publicada oferece migrar os históricos da v1', async () => {
    await renderMigration();
    expect(rowButton('1', 'Recasar pendências')).toBeUndefined();
    expect(rowButton('3', 'Migrar históricos da v1')).toBeTruthy();
    // A publicada também segue oferecendo o recasamento das próprias pendências.
    expect(rowButton('3', 'Recasar pendências')).toBeTruthy();
  });

  it('prévia da migração mostra contadores e amostra; aplicar chama o servidor e avisa', async () => {
    await renderMigration();
    await act(async () => rowButton('3', 'Migrar históricos da v1')!.click());
    expect(api.migrationPreview).toHaveBeenCalledWith('i1', 'mv1', 'mv3');
    expect(api.migrationApply).not.toHaveBeenCalled();
    const panel = host.querySelector('[aria-label="Prévia da migração de históricos"]')!;
    expect(panel.textContent).toContain('Migração de históricos — Matemática · GRADE 01 v1 → v3');
    expect(panel.textContent).toContain('Históricos na v1');
    expect(panel.textContent).toContain('Pendências resolvidas');
    expect(panel.textContent).toContain('LDGE120234 · SOCIOLOGIA E ANTROPOLOGIA DA EDUCAÇÃO');
    await act(async () => button('Aplicar migração').click());
    expect(api.migrationApply).toHaveBeenCalledWith('i1', 'mv1', 'mv3');
    expect(host.textContent).toContain('Migração aplicada: 2 histórico(s) movido(s) da v1 para a v3');
    expect(host.textContent).toContain('7 pendência(s) resolvida(s)');
    expect(host.querySelector('[aria-label="Prévia da migração de históricos"]')).toBeNull();
  });
});

describe('Históricos — migração quando a nova versão ainda NÃO tem históricos (caso real)', () => {
  // Produção, Matemática Semi GRADE 01 (2026-12-21): a v3 foi
  // publicada na republicação e a v1 arquivada com os 9 históricos —
  // a v3 ficou com ZERO. O resumo por matriz só lista quem tem
  // históricos, então a v3 não tinha linha e o botão de migrar não
  // aparecia justamente no caso para o qual a migração existe.
  const ZERO_MATRICES = [
    { id: 'mv1', courseId: 'c9', courseName: 'Matemática', label: 'GRADE 01', shift: 'A confirmar',
      modality: 'Semipresencial', validFromSemester: '2026/1', validToSemester: null,
      status: 'archived', version: 1 } as never,
    { id: 'mv3', courseId: 'c9', courseName: 'Matemática', label: 'GRADE 01', shift: 'A confirmar',
      modality: 'Semipresencial', validFromSemester: '2026/1', validToSemester: null,
      status: 'published', version: 3 } as never,
  ];
  // As 9 matrículas e pendências do piloto real (soma 67).
  const PEND: [string, number][] = [
    ['10500284', 6], ['10500174', 7], ['10500288', 6], ['10500257', 9], ['10500269', 9],
    ['10500282', 6], ['10500281', 6], ['10500098', 9], ['10500252', 9],
  ];
  const ZERO_TRANSCRIPTS = PEND.map(([enrollment, pendingCount], i) => ({
    ...summary(i), id: `zt${i}`, matrixId: 'mv1', courseId: 'c9', courseName: 'Matemática',
    matrixLabel: 'GRADE 01', matrixVersion: 1, enrollment, pendingCount,
  }));
  const ZERO_PREVIEW = {
    fromMatrixId: 'mv1', fromVersion: 1, toMatrixId: 'mv3', toVersion: 3,
    courseId: 'c9', courseName: 'Matemática', matrixLabel: 'GRADE 01',
    transcripts: 9, conflicts: 0, migratable: 9,
    automaticKept: 40, automaticUnmatched: 3, validatedKept: 0, validatedUnmatched: 0,
    rejectedPreserved: 0, pendingBefore: 67, pendingResolved: 21, pendingAfter: 49,
    byRule: { codigo_exato: 4, code_period: 2, code_name: 6, name_cross_code: 9 },
    samples: {
      codigo_exato: [], code_period: [], code_name: [],
      name_cross_code: [{ enrollment: '10500098', studentName: 'Aluno 008',
        entryCode: '02', entryName: 'HISTÓRIAE FILOSOFIADAEDUCAÇÃO', entryPeriod: 1, entryHours: 100,
        componentCode: 'LDGE021234', componentName: 'HISTÓRIA E FILOSOFIA DA EDUCAÇÃO', componentPeriod: 1, componentHours: 100 }],
    },
  };
  const matrixRow = (version: string) =>
    [...host.querySelectorAll('table[aria-label="Históricos por curso e matriz"] tbody tr')]
      .find(r => r.textContent!.includes(`v${version}`));
  const rowButton = (version: string, text: string) => {
    const row = matrixRow(version);
    return row ? [...row.querySelectorAll('button')].find(b => b.textContent === text) : undefined;
  };

  beforeEach(() => {
    api.list.mockReset().mockResolvedValue({ canWrite: true, transcripts: ZERO_TRANSCRIPTS });
    api.migrationPreview.mockReset().mockResolvedValue(ZERO_PREVIEW);
    api.migrationApply.mockReset().mockResolvedValue({
      fromMatrixId: 'mv1', fromVersion: 1, toMatrixId: 'mv3', toVersion: 3,
      transcriptsMigrated: 9, conflictsSkipped: 0, automaticKept: 40, automaticUnmatched: 3,
      validatedKept: 0, validatedUnmatched: 0, matched: 21,
      byRule: { codigo_exato: 4, code_period: 2, code_name: 6, name_cross_code: 9 },
      proposals: 5, stillPending: 49,
    });
  });
  async function renderZero() {
    await act(async () => root.render(
      <HistoricosAluno institutionId="i1" matrices={ZERO_MATRICES} canWrite />));
  }

  it('a v3 publicada ganha linha zerada na tabela e oferece migrar os históricos da v1', async () => {
    await renderZero();
    const rows = host.querySelectorAll('table[aria-label="Históricos por curso e matriz"] tbody tr');
    expect(rows).toHaveLength(2);
    // Linha da v3: 0 históricos, mas com a ação de migrar.
    expect(matrixRow('3')).toBeTruthy();
    expect(matrixRow('3')!.textContent).toContain('Matemática');
    expect(rowButton('3', 'Migrar históricos da v1')).toBeTruthy();
    // A v3 não tem pendências próprias: nada de recasamento nela.
    expect(rowButton('3', 'Recasar pendências')).toBeUndefined();
    // A v1 arquivada segue sem ação nenhuma.
    expect(rowButton('1', 'Migrar históricos da v1')).toBeUndefined();
    expect(rowButton('1', 'Recasar pendências')).toBeUndefined();
  });

  it('clicar abre a prévia (9 migráveis, 0 conflitos) e aplicar chama o servidor', async () => {
    await renderZero();
    await act(async () => rowButton('3', 'Migrar históricos da v1')!.click());
    expect(api.migrationPreview).toHaveBeenCalledWith('i1', 'mv1', 'mv3');
    expect(api.migrationApply).not.toHaveBeenCalled();
    const panel = host.querySelector('[aria-label="Prévia da migração de históricos"]')!;
    expect(panel.textContent).toContain('Migração de históricos — Matemática · GRADE 01 v1 → v3');
    expect(panel.textContent).toContain('Históricos na v1');
    expect(panel.textContent).toContain('Migráveis');
    expect(panel.textContent).toContain('Em conflito (já na v3)');
    expect(panel.textContent).toContain('LDGE021234 · HISTÓRIA E FILOSOFIA DA EDUCAÇÃO');
    await act(async () => button('Aplicar migração').click());
    expect(api.migrationApply).toHaveBeenCalledWith('i1', 'mv1', 'mv3');
    expect(host.textContent).toContain('Migração aplicada: 9 histórico(s) movido(s) da v1 para a v3');
    expect(host.textContent).toContain('21 pendência(s) resolvida(s)');
    expect(host.querySelector('[aria-label="Prévia da migração de históricos"]')).toBeNull();
  });
});

describe('Históricos — cursos sem alunos em 2026/2', () => {
  // Cadastro da instituição: Direito (c1) e Administração (c2) têm
  // históricos na massa ALL; Serviço Social (c3) não tem matriz nem
  // histórico; Psicologia (c4) tem só uma matriz em rascunho.
  const COURSES = [
    { id: 'c1', name: 'Direito' },
    { id: 'c2', name: 'Administração' },
    { id: 'c3', name: 'Serviço Social' },
    { id: 'c4', name: 'Psicologia' },
  ];
  const MATRICES = [
    MATRIX_M1,
    { id: 'm9', courseId: 'c4', courseName: 'Psicologia', label: 'Grade 01', shift: 'Noturno',
      modality: 'Presencial', validFromSemester: '2026/1', validToSemester: null,
      status: 'draft', version: 1 } as never,
  ];
  async function renderWithCourses() {
    await act(async () => root.render(
      <HistoricosAluno institutionId="i1" matrices={MATRICES} canWrite={false} courses={COURSES} />));
  }
  const emptyTable = () => host.querySelector('table[aria-label="Cursos sem alunos em 2026/2"]');

  it('o chip lista os cursos sem históricos, com o estado da matriz, e esconde os cartões', async () => {
    await renderWithCourses();
    expect(cards()).toHaveLength(25);
    await act(async () => button('Sem alunos em 2026/2').click());
    expect(cards()).toHaveLength(0);
    expect(host.textContent).toContain('2 curso(s) sem alunos em 2026/2');
    const rows = emptyTable()!.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('Psicologia');
    expect(rows[0].textContent).toContain('Matriz em rascunho');
    expect(rows[1].textContent).toContain('Serviço Social');
    expect(rows[1].textContent).toContain('Sem matriz');
    // Voltar ao recorte normal restaura os cartões paginados.
    await act(async () => button('Com alunos').click());
    expect(emptyTable()).toBeNull();
    expect(cards()).toHaveLength(25);
  });

  it('sem o cadastro de cursos (chamadas antigas), o chip não aparece', async () => {
    await render();
    expect([...host.querySelectorAll('button')].some(b => b.textContent === 'Sem alunos em 2026/2')).toBe(false);
  });
});

describe('Históricos — busca direta da trajetória (atalho no topo da aba)', () => {
  const lookupPanel = () => host.querySelector('[aria-label="Trajetória do aluno — busca direta"]')!;
  const lookupInput = () => lookupPanel().querySelector<HTMLInputElement>('input[type="search"]')!;
  let scrollSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    scrollSpy = vi.fn();
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView',
      { value: scrollSpy, configurable: true, writable: true });
  });
  afterEach(() => {
    delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  async function submitLookup() {
    const form = lookupPanel().querySelector('form')!;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
  }

  it('matrícula exata + enviar abre a trajetória direto e rola até o painel', async () => {
    await render();
    await setControl(lookupInput(), ALL[41].enrollment);
    await submitLookup();
    expect(api.get).toHaveBeenCalledWith('i1', ALL[41].id);
    const panel = host.querySelector('[aria-label="Trajetória do aluno"]');
    expect(panel).toBeTruthy();
    expect(panel!.textContent).toContain(ALL[41].studentName);
    expect(panel!.textContent).toContain('Integralizada');
    expect(scrollSpy).toHaveBeenCalled();
  });

  it('nome parcial lista o aluno no bloco e o botão da linha abre a trajetória', async () => {
    await render();
    await setControl(lookupInput(), 'aluno 007');
    const rows = lookupPanel().querySelectorAll('.m-card');
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain(ALL[6].enrollment);
    const open = [...rows[0].querySelectorAll('button')].find(b => b.textContent === 'Ver trajetória')!;
    await act(async () => open.click());
    expect(api.get).toHaveBeenCalledWith('i1', ALL[6].id);
    expect(host.querySelector('[aria-label="Trajetória do aluno"]')).toBeTruthy();
    expect(scrollSpy).toHaveBeenCalled();
  });

  it('vários casamentos sem matrícula exata não abrem nada no enviar — só listam', async () => {
    await render();
    await setControl(lookupInput(), 'aluno');
    expect(lookupPanel().querySelectorAll('.m-card')).toHaveLength(8);
    expect(lookupPanel().textContent).toContain('Mostrando 8 de 60');
    await submitLookup();
    expect(api.get).not.toHaveBeenCalled();
  });

  it('sem casamento, mostra o estado vazio da busca e não chama o detalhe', async () => {
    await render();
    await setControl(lookupInput(), 'zzz-ninguem');
    expect(lookupPanel().textContent).toContain('Nenhum aluno encontrado');
    expect(lookupPanel().querySelectorAll('.m-card')).toHaveLength(0);
    expect(api.get).not.toHaveBeenCalled();
  });

  it('fechar a trajetória esconde o painel', async () => {
    await render();
    await setControl(lookupInput(), ALL[0].enrollment);
    await submitLookup();
    expect(host.querySelector('[aria-label="Trajetória do aluno"]')).toBeTruthy();
    await act(async () => button('Fechar trajetória').click());
    expect(host.querySelector('[aria-label="Trajetória do aluno"]')).toBeNull();
  });
});
