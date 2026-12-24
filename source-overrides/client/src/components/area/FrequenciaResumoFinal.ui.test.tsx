// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import FrequenciaResumoFinal, { FrequenciaAlunoPanel } from './FrequenciaResumoFinal';

const api = vi.hoisted(() => ({
  preview: vi.fn(), confirm: vi.fn(), list: vi.fn(), read: vi.fn(), student: vi.fn(),
}));
vi.mock('@/lib/frequencia-resumo-final-api', () => ({
  previewAttendanceImport: api.preview,
  confirmAttendanceImport: api.confirm,
  listCourseAttendance: api.list,
  readAttendanceSummaryFile: api.read,
  getStudentAttendance: api.student,
}));

const COURSES = [{ id: 'c1', name: 'Direito - Bacharelado' }];
const PARSED = {
  courseName: 'Direito - Bacharelado', semester: '2026/2',
  disciplineCode: 'DIR15', disciplineName: 'TEORIA DO CRIME',
  teacherName: 'PROFESSOR SINTETICO UM', classCode: 'DIR-3A', lessonsTotal: 40,
  warnings: [],
  entries: [
    { enrollment: '02700001', studentName: 'ALUNO SINTETICO ALFA', absences: 4, av1: 7, av2: 8, ef: null, mf: 7.5, rfGrade: null, situation: 'AP', rawLine: 'l1' },
    { enrollment: '02700002', studentName: 'ALUNA SINTETICA BETA', absences: 22, av1: 5, av2: 4, ef: 6, mf: 5, rfGrade: null, situation: 'RF', rawLine: 'l2' },
    { enrollment: '02700003', studentName: 'ALUNO SINTETICO GAMA', absences: null, av1: null, av2: null, ef: null, mf: null, rfGrade: null, situation: 'TR', rawLine: 'l3' },
  ],
};
const PREVIEW = {
  courseId: 'c1', courseName: 'Direito - Bacharelado', semester: '2026/2',
  disciplineCode: 'DIR15', disciplineName: 'TEORIA DO CRIME',
  teacherName: 'PROFESSOR SINTETICO UM', classCode: 'DIR-3A', lessonsTotal: 40,
  students: 3, totalAbsences: 26, bySituation: { AP: 1, RF: 1, TR: 1 },
  match: {
    status: 'automatico', rule: 'codigo_exato', componentId: 'k1',
    componentCode: 'DIR15', componentName: 'TEORIA DO CRIME', componentHours: 60,
    matrixLabel: 'Grade 02', matrixVersion: 1, reason: null, candidates: 1,
  },
  existing: null, issues: [],
};
const RESULT = {
  importId: 'imp1', students: 3, totalAbsences: 26,
  bySituation: { AP: 1, RF: 1, TR: 1 }, matchStatus: 'automatico',
  componentId: 'k1', replaced: false,
};
const LIST_EMPTY = {
  canWrite: true, courseId: 'c1', courseName: 'Direito - Bacharelado',
  imports: [], summary: { imports: 0, students: 0, totalAbsences: 0 },
};
const LIST_ONE = {
  canWrite: true, courseId: 'c1', courseName: 'Direito - Bacharelado',
  imports: [{
    id: 'imp1', semester: '2026/2', disciplineCode: 'DIR15', disciplineName: 'TEORIA DO CRIME',
    teacherName: 'PROFESSOR SINTETICO UM', classCode: 'DIR-3A', lessonsTotal: 40,
    componentId: 'k1', componentCode: 'DIR15', componentName: 'TEORIA DO CRIME', componentHours: 60,
    matrixLabel: 'Grade 02', matrixVersion: 1, matchStatus: 'automatico', matchRule: 'codigo_exato',
    students: 3, totalAbsences: 26, bySituation: { AP: 1, RF: 1, TR: 1 },
    sourceFilename: 'resumo.pdf', createdAt: '2026-12-23T10:00:00Z', updatedAt: '2026-12-23T10:00:00Z',
  }],
  summary: { imports: 1, students: 3, totalAbsences: 26 },
};
const STUDENT = {
  canWrite: true, enrollment: '02700002',
  rows: [{
    importId: 'imp1', courseId: 'c1', courseName: 'Direito - Bacharelado', semester: '2026/2',
    disciplineCode: 'DIR15', disciplineName: 'TEORIA DO CRIME',
    teacherName: 'PROFESSOR SINTETICO UM', classCode: 'DIR-3A', lessonsTotal: 40,
    componentId: 'k1', componentCode: 'DIR15', componentHours: 60,
    enrollment: '02700002', studentName: 'ALUNA SINTETICA BETA',
    absences: 22, av1: 5, av2: 4, ef: 6, mf: 5, rfGrade: null, situation: 'RF',
  }],
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  api.preview.mockReset().mockResolvedValue(PREVIEW);
  api.confirm.mockReset().mockResolvedValue(RESULT);
  api.list.mockReset().mockResolvedValue(LIST_EMPTY);
  api.read.mockReset().mockResolvedValue({ parsed: PARSED, sha256: 'b'.repeat(64) });
  api.student.mockReset().mockResolvedValue(STUDENT);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

const button = (text: string) => [...host.querySelectorAll('button')].find(b => b.textContent === text);

async function setSelectValue(select: HTMLSelectElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
async function pickFile() {
  const input = host.querySelector('input[aria-label="Arquivo do Resumo final"]') as HTMLInputElement;
  expect(input).toBeTruthy();
  const file = new File(['%PDF'], 'resumo-dir15.pdf', { type: 'application/pdf' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
}

describe('Frequência — Resumo final (importação)', () => {
  it('fluxo completo: curso → leitura → prévia do servidor → confirmação → lista', async () => {
    await act(async () => root.render(
      <FrequenciaResumoFinal institutionId="i1" courses={COURSES} canWrite={true} />));
    const select = host.querySelector('select[aria-label="Curso do Resumo final"]') as HTMLSelectElement;
    await setSelectValue(select, 'c1');
    expect(api.list).toHaveBeenCalledWith('i1', 'c1');
    expect(host.textContent).toContain('Nenhum Resumo final importado para este curso ainda.');

    await pickFile();
    expect(api.read).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain('DIR15 · TEORIA DO CRIME');
    expect(host.textContent).toContain('Reprovados por falta (situação)');

    api.list.mockResolvedValue(LIST_ONE);
    await act(async () => { button('Calcular prévia')!.click(); });
    expect(api.preview).toHaveBeenCalledWith('i1', 'c1', expect.objectContaining({
      semester: '2026/2', disciplineCode: 'DIR15', sourceSha256: 'b'.repeat(64),
    }));
    expect(host.textContent).toContain('Disciplina casada com a matriz publicada');

    await act(async () => { button('Confirmar importação')!.click(); });
    expect(api.confirm).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain('Importação confirmada: 3 aluno(s) gravados.');
    expect(host.textContent).toContain('Resumos finais importados — Direito - Bacharelado');
  });

  it('prévia com pendência de casamento e substituição avisadas', async () => {
    api.preview.mockResolvedValue({
      ...PREVIEW,
      match: { ...PREVIEW.match, status: 'pendencia', rule: null, componentId: null,
        componentCode: null, componentName: null, componentHours: null,
        matrixLabel: null, matrixVersion: null, reason: 'sem_componente', candidates: 0 },
      existing: { importId: 'imp0', students: 47, createdAt: '2026-12-20T10:00:00Z' },
    });
    await act(async () => root.render(
      <FrequenciaResumoFinal institutionId="i1" courses={COURSES} canWrite={true} />));
    const select = host.querySelector('select[aria-label="Curso do Resumo final"]') as HTMLSelectElement;
    await setSelectValue(select, 'c1');
    await pickFile();
    await act(async () => { button('Calcular prévia')!.click(); });
    expect(host.textContent).toContain('Disciplina SEM casamento único');
    expect(host.textContent).toContain('SUBSTITUI as linhas dela');
  });

  it('sem permissão de escrita, não oferece arquivo nem botões', async () => {
    await act(async () => root.render(
      <FrequenciaResumoFinal institutionId="i1" courses={COURSES} canWrite={false} />));
    expect(host.querySelector('input[aria-label="Arquivo do Resumo final"]')).toBeNull();
    expect(button('Calcular prévia')).toBeUndefined();
  });
});

describe('FrequenciaAlunoPanel (trajetória)', () => {
  it('carrega sob demanda e mostra faltas, percentual e situação', async () => {
    await act(async () => root.render(
      <FrequenciaAlunoPanel institutionId="i1" enrollment="02700002" />));
    expect(api.student).not.toHaveBeenCalled();
    await act(async () => { button('Carregar frequência e situação')!.click(); });
    expect(api.student).toHaveBeenCalledWith('i1', '02700002');
    // 22 faltas ÷ 40 aulas dadas = 55,0%
    expect(host.textContent).toContain('55,0%');
    expect(host.textContent).toContain('Reprovado por falta (RF)');
    expect(host.textContent).toContain('TEORIA DO CRIME');
  });

  it('sem importação para a matrícula, mostra a mensagem vazia', async () => {
    api.student.mockResolvedValue({ canWrite: true, enrollment: '02700009', rows: [] });
    await act(async () => root.render(
      <FrequenciaAlunoPanel institutionId="i1" enrollment="02700009" />));
    await act(async () => { button('Carregar frequência e situação')!.click(); });
    expect(host.textContent).toContain('Nenhum Resumo final importado para esta matrícula.');
  });
});

describe('casamento por aluno', () => {
  const text = () => host.textContent ?? '';
  async function openPreview(studentMatch: unknown) {
    api.preview.mockResolvedValue({ ...PREVIEW, studentMatch,
      match: { ...PREVIEW.match, status: 'pendencia', rule: null, componentId: null, reason: 'ambiguo', candidates: 2 } });
    await act(async () => { root.render(<FrequenciaResumoFinal institutionId="i1" courses={COURSES} canWrite />); });
    const select = host.querySelector('select[aria-label="Curso do Resumo final"]') as HTMLSelectElement;
    await act(async () => { select.value = 'c1'; select.dispatchEvent(new Event('change', { bubbles: true })); });
    const input = host.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [new File(['x'], 'r.pdf')], configurable: true });
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
    const button = Array.from(host.querySelectorAll('button')).find(b => b.textContent === 'Calcular prévia')!;
    await act(async () => { button.click(); });
  }
  it('todos com histórico: não mostra a pendência do curso', async () => {
    await openPreview({ matched: 3, pending: 0, withoutTranscript: 0, byRule: { codigo_nome: 3 }, byReason: {} });
    expect(text()).toContain('3 de 3');
    expect(text()).not.toContain('SEM casamento único');
  });
  it('divergência entre código e nome aparece com o motivo', async () => {
    await openPreview({ matched: 2, pending: 1, withoutTranscript: 0, byRule: { codigo: 2 }, byReason: { codigo_nome_divergem: 1 } });
    expect(text()).toContain('código e nome apontam disciplinas diferentes na matriz do aluno: 1');
  });
  it('aluno sem histórico mantém o aviso do casamento pelo curso', async () => {
    await openPreview({ matched: 2, pending: 0, withoutTranscript: 1, byRule: { nome: 2 }, byReason: { sem_historico: 1 } });
    expect(text()).toContain('SEM casamento único');
  });
});
