// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MatrizesIntegralizacao from './MatrizesIntegralizacao';

const api = vi.hoisted(() => ({
  list: vi.fn(), get: vi.fn(), publish: vi.fn(), archive: vi.fn(),
  save: vi.fn(), readEorbit: vi.fn(), update: vi.fn(), updateSourceNote: vi.fn(),
}));
vi.mock('@/lib/matrizes-integralizacao-api', () => ({
  listMatrices: api.list,
  getMatrix: api.get,
  publishMatrix: api.publish,
  newMatrixVersion: vi.fn(),
  archiveMatrix: api.archive,
  readEorbitMatrixPdf: api.readEorbit,
  readGradesDocx: vi.fn(),
  saveMatrixDraft: api.save,
  updateMatrixMetadata: api.update,
  updateMatrixSourceNote: api.updateSourceNote,
}));
vi.mock('@/lib/area', () => ({ isFullAccess: () => false }));
vi.mock('@/components/area/EquivalenciasMatrizes', () => ({ default: () => <p>Equivalências</p> }));

let host: HTMLDivElement;
let root: Root;

const matrix = (over: Record<string, unknown> = {}) => ({
  id: 'm1', courseId: 'c1', courseName: 'Direito', label: 'Grade site UNITOP (a confirmar)',
  shift: 'Noturno', modality: 'Presencial', validFromSemester: '2026/1', validToSemester: null,
  status: 'draft', version: 1, totalHoursDeclared: 4200, sourceFilename: null, sourceSha256: null, sourceKind: null,
  publishedAt: null, updatedAt: '2026-12-17T00:00:00Z', componentCount: 87, hoursSum: 4140, ...over,
});

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  api.list.mockReset().mockResolvedValue({
    canWrite: true,
    matrices: [
      matrix(),
      matrix({ id: 'm2', courseId: 'c2', courseName: 'Administração', status: 'published', hoursSum: 3000, totalHoursDeclared: 3000 }),
    ],
  });
  api.get.mockReset(); api.publish.mockReset(); api.archive.mockReset();
  api.save.mockReset(); api.readEorbit.mockReset(); api.update.mockReset();
  api.updateSourceNote.mockReset();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

async function render() {
  await act(async () => root.render(
    <MatrizesIntegralizacao institutionId="i1" role={null}
      courses={[{ id: 'c1', name: 'Direito' }, { id: 'c2', name: 'Administração' }]} />,
  ));
}

describe('Matrizes e Integralização — leitura', () => {
  it('mostra resumo, agrupamento por curso e selos de estado/divergência', async () => {
    await render();
    expect(host.textContent).toContain('Com divergência de CH');
    expect(host.textContent).toContain('Divergência de -60h');
    expect(host.textContent).toContain('CH fecha');
    expect(host.querySelectorAll('.m-card')).toHaveLength(2);
    expect(host.querySelector('.m-pill.draft')?.textContent).toBe('Rascunho');
    expect(host.querySelector('.m-pill.published')?.textContent).toBe('Publicada');
  });

  it('filtra por estado e busca sem perder as ações', async () => {
    await render();
    const chip = [...host.querySelectorAll('button')].find(b => b.textContent === 'Divergência de CH')!;
    await act(async () => chip.click());
    expect(host.querySelectorAll('.m-card')).toHaveLength(1);
    expect(host.textContent).toContain('Publicar');
    const search = host.querySelector<HTMLInputElement>('input[type="search"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'administração');
      search.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(host.querySelectorAll('.m-card')).toHaveLength(0);
    expect(host.textContent).toContain('Nenhuma matriz neste recorte');
  });
});

describe('Matrizes e Integralização — publicação em modal próprio', () => {
  const detail = (components: unknown[], declared = 4200) => ({
    canWrite: true,
    matrix: { ...matrix(), totalHoursDeclared: declared },
    components, groups: [], auditEvents: [],
  });
  const comp = (name: string, kind: string, hoursTotal: number, i: number) => ({
    id: `k${i}`, code: `CMP-00${i}`, name, nameNorm: name.toLowerCase(), period: 1, kind,
    hoursTotal, repeatable: false, sortOrder: i, prerequisites: [],
  });

  it('publica com ajuste nas AC pelo modal, sem diálogo nativo', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    api.get.mockResolvedValue(detail([
      comp('Direito Civil', 'obrigatoria', 4020, 1),
      comp('Atividades Complementares', 'atividades_complementares', 120, 2),
    ]));
    api.publish.mockResolvedValue({
      matrixId: 'm1', status: 'published', version: 1, componentCount: 2, hoursSum: 4200,
      adjustment: { adjustment: 60, acHoursBefore: 120, acHoursAfter: 180, createdComponentCode: null, justification: 'x' },
    });
    await render();
    const publishBtn = [...host.querySelectorAll('button')].find(b => b.textContent === 'Publicar')!;
    await act(async () => publishBtn.click());
    const dialog = host.querySelector('[role="dialog"]')!;
    expect(dialog).toBeTruthy();
    expect(dialog.textContent).toContain('Ajuste nas AC');
    expect(dialog.textContent).toContain('+60h → 180h');
    const confirmBtn = [...dialog.querySelectorAll('button')]
      .find(b => b.textContent === 'Ajustar AC e publicar')!;
    await act(async () => confirmBtn.click());
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(api.publish).toHaveBeenCalledWith('i1', 'm1', expect.objectContaining({
      adjustComplementary: true,
      justification: expect.stringContaining('Atividades Complementares'),
    }));
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(host.textContent).toContain('Publicada com ajuste nas Atividades Complementares (120h → 180h)');
  });

  it('bloqueia no modal divergência que não cabe nas AC (Estética)', async () => {
    api.list.mockResolvedValue({
      canWrite: true,
      matrices: [matrix({ courseName: 'Estética e Cosmética', hoursSum: 2346, totalHoursDeclared: 2992 })],
    });
    api.get.mockResolvedValue(detail([
      comp('Prática', 'obrigatoria', 2244, 1),
      comp('Atividades Complementares', 'atividades_complementares', 102, 2),
    ], 2992));
    await render();
    const publishBtn = [...host.querySelectorAll('button')].find(b => b.textContent === 'Publicar')!;
    await act(async () => publishBtn.click());
    const dialog = host.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Publicação bloqueada');
    expect(dialog.textContent).toContain('teto de plausibilidade');
    const confirmBtn = [...dialog.querySelectorAll('button')]
      .find(b => b.textContent === 'Publicar') as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(true);
    expect(api.publish).not.toHaveBeenCalled();
  });

  it('arquiva pelo modal próprio e fecha com Escape', async () => {
    api.archive.mockResolvedValue({ matrixId: 'm1', status: 'archived', version: 1 });
    await render();
    const archiveBtn = [...host.querySelectorAll('button')].find(b => b.textContent === 'Arquivar')!;
    await act(async () => archiveBtn.click());
    let dialog = host.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Arquivar matriz');
    await act(async () => {
      dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    await act(async () => archiveBtn.click());
    dialog = host.querySelector('[role="dialog"]')!;
    const confirmBtn = [...dialog.querySelectorAll('button')]
      .filter(b => b.textContent === 'Arquivar').at(-1)!;
    await act(async () => confirmBtn.click());
    expect(api.archive).toHaveBeenCalledWith('i1', 'm2');
  });
});

describe('Matrizes e Integralização — editar metadados do rascunho', () => {
  // Miniatura dos rascunhos reais presos em produção (Administração
  // grade 06 e Direito grade 01): importados do e-ORBIT sem turno,
  // modalidade e vigência — a publicação exige os quatro campos e não
  // havia onde preenchê-los.
  const incompleteDraft = matrix({
    id: 'm-inc', label: 'Matriz oficial e-ORBIT — grade 01 (nativa)',
    shift: '', modality: '', validFromSemester: null, validToSemester: null,
    totalHoursDeclared: 1880, hoursSum: 1880, componentCount: 41, sourceKind: 'eorbit',
  });
  const comp = (name: string, kind: string, hoursTotal: number, i: number) => ({
    id: `k${i}`, code: `CMP-00${i}`, name, nameNorm: name.toLowerCase(), period: 1, kind,
    hoursTotal, repeatable: false, sortOrder: i, prerequisites: [],
  });
  const setInput = async (input: HTMLInputElement, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const fieldInput = (dialog: Element, label: string) =>
    [...dialog.querySelectorAll('label')]
      .find(l => l.textContent?.startsWith(label))!.querySelector('input')!;

  it('edita turno e vigência do rascunho e publica em seguida (fluxo completo)', async () => {
    const completed = {
      ...incompleteDraft, shift: 'A confirmar', modality: 'Presencial', validFromSemester: '2026/1',
    };
    api.list
      .mockResolvedValueOnce({ canWrite: true, matrices: [incompleteDraft] })
      .mockResolvedValue({ canWrite: true, matrices: [completed] });
    api.update.mockResolvedValue({ matrixId: 'm-inc', status: 'draft', version: 1 });
    api.get.mockResolvedValue({
      canWrite: true, matrix: { ...completed },
      components: [comp('Direito Civil', 'obrigatoria', 1880, 1)], groups: [], auditEvents: [],
    });
    api.publish.mockResolvedValue({
      matrixId: 'm-inc', status: 'published', version: 1, componentCount: 1, hoursSum: 1880,
      adjustment: null, duplicateCodes: [],
    });
    await render();
    // O cartão expõe a falta: turno a informar, vigência a informar.
    expect(host.textContent).toContain('Turno a informar');
    const editBtn = [...host.querySelectorAll('button')].find(b => b.textContent === 'Editar')!;
    await act(async () => editBtn.click());
    const dialog = host.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Editar metadados do rascunho');
    // Turno/modalidade vazios abrem com o padrão do módulo, editável.
    expect(fieldInput(dialog, 'Turno').value).toBe('A confirmar');
    expect(fieldInput(dialog, 'Modalidade').value).toBe('Presencial');
    expect(fieldInput(dialog, 'Vigência inicial').value).toBe('');
    await setInput(fieldInput(dialog, 'Vigência inicial'), '2026/1');
    const saveBtn = [...dialog.querySelectorAll('button')]
      .find(b => b.textContent === 'Salvar metadados')!;
    await act(async () => saveBtn.click());
    expect(api.update).toHaveBeenCalledWith('i1', 'm-inc', expect.objectContaining({
      label: 'Matriz oficial e-ORBIT — grade 01 (nativa)',
      shift: 'A confirmar', modality: 'Presencial', validFromSemester: '2026/1',
    }));
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    expect(host.textContent).toContain('Metadados atualizados');
    // Com os metadados gravados, a publicação conclui na sequência.
    const publishBtn = [...host.querySelectorAll('button')].find(b => b.textContent === 'Publicar')!;
    await act(async () => publishBtn.click());
    const publishDialog = host.querySelector('[role="dialog"]')!;
    const confirmBtn = [...publishDialog.querySelectorAll('button')]
      .find(b => b.textContent === 'Publicar') as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(false);
    await act(async () => confirmBtn.click());
    expect(api.publish).toHaveBeenCalledWith('i1', 'm-inc', expect.anything());
    expect(host.textContent).toContain('Publicada:');
  });

  it('matriz publicada ou arquivada NÃO oferece Editar (imutável)', async () => {
    api.list.mockResolvedValue({
      canWrite: true,
      matrices: [
        matrix({ id: 'm-pub', status: 'published' }),
        matrix({ id: 'm-arq', status: 'archived', courseId: 'c2', courseName: 'Administração' }),
      ],
    });
    await render();
    expect([...host.querySelectorAll('button')].some(b => b.textContent === 'Editar')).toBe(false);
    expect(api.update).not.toHaveBeenCalled();
  });

  it('publicar rascunho sem turno/vigência segue bloqueado: a recusa do servidor fica visível no modal', async () => {
    api.list.mockResolvedValue({ canWrite: true, matrices: [incompleteDraft] });
    api.get.mockResolvedValue({
      canWrite: true, matrix: { ...incompleteDraft },
      components: [comp('Direito Civil', 'obrigatoria', 1880, 1)], groups: [], auditEvents: [],
    });
    api.publish.mockRejectedValue(
      new Error('Antes de publicar, informe rótulo, turno, modalidade e vigência inicial.'));
    await render();
    const publishBtn = [...host.querySelectorAll('button')].find(b => b.textContent === 'Publicar')!;
    await act(async () => publishBtn.click());
    const dialog = host.querySelector('[role="dialog"]')!;
    const confirmBtn = [...dialog.querySelectorAll('button')]
      .find(b => b.textContent === 'Publicar') as HTMLButtonElement;
    await act(async () => confirmBtn.click());
    expect(api.publish).toHaveBeenCalledTimes(1);
    // Nada foi afrouxado: sem metadados, não publica — e o motivo aparece.
    expect(host.querySelector('[role="dialog"]')).toBeTruthy();
    expect(dialog.textContent).toContain('Antes de publicar, informe rótulo, turno, modalidade e vigência inicial.');
    expect(host.textContent).not.toContain('Publicada:');
  });
});

describe('Matrizes e Integralização — salvar rascunho da matriz do e-ORBIT', () => {
  // Miniatura fiel da Administração grade 06: código repetido na fonte
  // (A131 em disciplinas distintas) preservado como linhas distintas.
  const compIn = (code: string, name: string, period: number, hoursTotal: number, i: number) => ({
    code, name, period, kind: 'obrigatoria' as const, hoursTotal,
    repeatable: false, sortOrder: i, prerequisites: [],
  });
  const gridAdm = {
    courseName: 'ADMINISTRAÇÃO',
    totalHoursDeclared: 272,
    periodTotalsDeclared: {},
    groups: [],
    components: [
      compIn('A131', 'CIÊNCIAS POLÍTICA', 3, 68, 1),
      compIn('A131', 'PESQUISA OPERACIONAL', 7, 68, 2),
      compIn('A126', 'DIREITO TRABALHISTA E PREVIDENCIÁRIO', 6, 34, 3),
      compIn('A126', 'EMPREENDEDORISMO', 6, 34, 4),
      compIn('A101', 'COMUNICAÇÃO E EXPRESSÃO', 1, 68, 5),
    ],
  };

  async function renderPreview() {
    api.readEorbit.mockResolvedValue({ courses: [gridAdm], sha256: 'abc' });
    // A área de importação só aparece para perfil com escrita
    // (canWriteRole): renderiza como coordenação, não com role=null.
    await act(async () => root.render(
      <MatrizesIntegralizacao institutionId="i1" role="coordenador"
        courses={[{ id: 'c1', name: 'Direito' }, { id: 'c2', name: 'Administração' }]} />,
    ));
    const input = host.querySelector<HTMLInputElement>(
      'input[aria-label="Arquivo PDF da matriz oficial do e-ORBIT"]')!;
    const file = new File(['%PDF-1.4'], 'administracao-grade-06.pdf', { type: 'application/pdf' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const panel = host.querySelector('.m-panel')!;
    expect(panel.textContent).toContain('Salvar como rascunho (5 componentes · 272h)');
    // Rótulo é obrigatório para habilitar o botão.
    const labelInput = [...panel.querySelectorAll('label')]
      .find(l => l.textContent?.startsWith('Rótulo'))!.querySelector('input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
        .call(labelInput, 'Matriz oficial e-ORBIT — grade 06 (nativa)');
      labelInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    return panel;
  }

  it('salva o rascunho com códigos repetidos, sem deduplicar — na fonte oficial, o repetido é pendência a conferir, não impeditivo', async () => {
    api.save.mockResolvedValue({ matrixId: 'm9', status: 'draft', version: 1 });
    const panel = await renderPreview();
    // A prévia é da importação oficial do e-ORBIT: o repetido entra como
    // "Conferir antes de publicar" (pendência), NÃO como "Impede publicar"
    // — decisão de Virgilio, 2026-12-18.
    expect(panel.textContent).toContain('Conferir antes de publicar');
    expect(panel.textContent).not.toContain('Impede publicar');
    expect(panel.textContent).toContain('Código de componente repetido: A131.');
    const saveBtn = [...panel.querySelectorAll('button')]
      .find(b => b.textContent?.startsWith('Salvar como rascunho')) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(false);
    await act(async () => saveBtn.click());
    expect(api.save).toHaveBeenCalledTimes(1);
    const payload = api.save.mock.calls[0][1];
    // As 5 linhas vão distintas, com os códigos exatamente como na fonte.
    expect(payload.components.map((c: { code: string }) => c.code))
      .toEqual(['A131', 'A131', 'A126', 'A126', 'A101']);
    // A origem oficial acompanha o salvamento: é ela que libera a
    // publicação com pendência no servidor.
    expect(payload.sourceKind).toBe('eorbit');
    expect(host.textContent).toContain('Rascunho salvo: ADMINISTRAÇÃO');
  });

  it('falha de salvamento aparece como alerta junto ao botão, nunca silenciosa', async () => {
    api.save.mockRejectedValue(new Error('Códigos de componente repetidos na matriz.'));
    const panel = await renderPreview();
    const saveBtn = [...panel.querySelectorAll('button')]
      .find(b => b.textContent?.startsWith('Salvar como rascunho')) as HTMLButtonElement;
    await act(async () => saveBtn.click());
    expect(api.save).toHaveBeenCalledTimes(1);
    // Há outros blocos na prévia; o alerta do salvamento é o que traz a
    // mensagem da falha, junto ao botão.
    const alert = [...panel.querySelectorAll('[role="alert"]')]
      .find(a => a.textContent?.includes('Não foi possível salvar o rascunho'))!;
    expect(alert).toBeTruthy();
    expect(alert.textContent).toContain('Códigos de componente repetidos na matriz.');
    // O alerta fica no painel da prévia, ao lado da ação — e dá para tentar de novo.
    expect(saveBtn.disabled).toBe(false);
    expect(host.textContent).not.toContain('Rascunho salvo');
  });
});

describe('Matrizes e Integralização — matriz do e-ORBIT sem curso no arquivo (grade 01)', () => {
  const compIn = (code: string, name: string, period: number, hoursTotal: number, i: number) => ({
    code, name, period, kind: 'obrigatoria' as const, hoursTotal,
    repeatable: false, sortOrder: i, prerequisites: [],
  });
  // Miniatura da grade 01 do Direito: o portal imprime o cabeçalho em
  // branco (sem versão e sem nome do curso), então a grade chega com
  // courseName vazio e courseNameFromFile=false.
  const gridSemCurso = {
    courseName: '',
    courseNameFromFile: false,
    periodTotalsDeclared: {},
    groups: [],
    components: [
      compIn('DIR09', 'ATIVIDADES COMPLEMENTARES I', 1, 20, 1),
      compIn('DIR01', 'CIÊNCIAS POLÍTICA', 1, 30, 2),
    ],
  };

  async function renderPreview() {
    api.readEorbit.mockResolvedValue({ courses: [gridSemCurso], sha256: 'def' });
    await act(async () => root.render(
      <MatrizesIntegralizacao institutionId="i1" role="coordenador"
        courses={[{ id: 'c1', name: 'Direito' }, { id: 'c2', name: 'Administração' }]} />,
    ));
    const input = host.querySelector<HTMLInputElement>(
      'input[aria-label="Arquivo PDF da matriz oficial do e-ORBIT"]')!;
    const file = new File(['%PDF-1.4'], 'direito-grade-01.pdf', { type: 'application/pdf' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    return host.querySelector('.m-panel')!;
  }

  function courseSelect(panel: Element) {
    return [...panel.querySelectorAll('label')]
      .find(l => l.textContent?.startsWith('Curso no portal'))!.querySelector('select')!;
  }

  it('prévia avisa que o curso vem da seleção e NÃO pré-seleciona curso nenhum', async () => {
    const panel = await renderPreview();
    expect(host.textContent).toContain('não traz o nome do curso no cabeçalho');
    expect(panel.textContent).toContain('Curso não identificado no arquivo');
    expect(panel.textContent).toContain('(curso não identificado no arquivo)');
    // Sem a guarda no matchCourse, o nome vazio casaria com o primeiro
    // curso da lista (includes('') é sempre verdade) — pré-seleção errada.
    expect(courseSelect(panel).value).toBe('');
    const saveBtn = [...panel.querySelectorAll('button')]
      .find(b => b.textContent?.startsWith('Salvar como rascunho')) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);
  });

  it('salva no curso SELECIONADO pelo usuário, com o nome dele no aviso', async () => {
    api.save.mockResolvedValue({ matrixId: 'm10', status: 'draft', version: 1 });
    const panel = await renderPreview();
    const select = courseSelect(panel);
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, 'c2');
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(select.value).toBe('c2');
    const labelInput = [...panel.querySelectorAll('label')]
      .find(l => l.textContent?.startsWith('Rótulo'))!.querySelector('input')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
        .call(labelInput, 'Matriz oficial e-ORBIT — grade 01 (nativa)');
      labelInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const saveBtn = [...panel.querySelectorAll('button')]
      .find(b => b.textContent?.startsWith('Salvar como rascunho')) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(false);
    await act(async () => saveBtn.click());
    expect(api.save).toHaveBeenCalledTimes(1);
    expect(api.save.mock.calls[0][1]).toMatchObject({ courseId: 'c2' });
    expect(host.textContent).toContain('Rascunho salvo: Administração');
  });
});

describe('Matrizes e Integralização — matriz oficial com divergência de CH acima do teto: publica com pendência', () => {
  // Miniatura fiel da grade 01 do Direito: fonte parcial (soma 1.880h)
  // contra 4.200h declaradas; o ajuste jogaria as AC de 60h a 2.380h,
  // acima do teto de 420h.
  const chComponents = [
    { id: 'k1', code: 'DIR01', name: 'CIÊNCIA POLÍTICA', period: 1, kind: 'obrigatoria', hoursTotal: 1820, hoursTheory: null, hoursPractice: null, hoursExtension: null, credits: null, repeatable: false, sortOrder: 1, prerequisites: [] },
    { id: 'k2', code: 'DIR09', name: 'ATIVIDADES COMPLEMENTARES I', period: 1, kind: 'atividades_complementares', hoursTotal: 60, hoursTheory: null, hoursPractice: null, hoursExtension: null, credits: null, repeatable: true, sortOrder: 2, prerequisites: [] },
  ];
  const officialDraft = {
    ...matrix({
      id: 'm-ch', courseId: 'c1', label: 'Matriz oficial e-ORBIT — grade 01 (nativa)',
      totalHoursDeclared: 4200, hoursSum: 1880, componentCount: 41,
    }),
    sourceFilename: 'direito-grade-01-matriz-eorbit.pdf', sourceKind: 'eorbit' as const,
  };

  it('publica a oficial sem ajuste nas AC, com a pendência registrada no aviso', async () => {
    api.list.mockResolvedValue({ canWrite: true, matrices: [officialDraft] });
    api.get.mockResolvedValue({
      canWrite: true, matrix: { ...officialDraft }, components: chComponents, groups: [], auditEvents: [],
    });
    api.publish.mockResolvedValue({
      matrixId: 'm-ch', status: 'published', version: 1, componentCount: 41, hoursSum: 1880,
      adjustment: null, duplicateCodes: [],
      chDivergencePendency: {
        hoursSum: 1880, totalHoursDeclared: 4200, divergence: -2320,
        divergencePercent: -55.2, sourceKind: 'eorbit',
      },
    });
    await render();
    const publishBtn = [...host.querySelectorAll('button')].find(b => b.textContent === 'Publicar')!;
    await act(async () => publishBtn.click());
    const dialog = host.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Pendência da fonte oficial (e-ORBIT)');
    expect(dialog.textContent).toContain('1.880h');
    expect(dialog.textContent).toContain('4.200h');
    expect(dialog.textContent).toContain('-2.320h');
    expect(dialog.textContent).toContain('sem ajuste nas Atividades Complementares');
    expect(dialog.textContent).not.toContain('Ajuste nas AC');
    const confirmBtn = [...dialog.querySelectorAll('button')]
      .find(b => b.textContent === 'Publicar') as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(false);
    await act(async () => confirmBtn.click());
    expect(api.publish).toHaveBeenCalledWith('i1', 'm-ch', expect.objectContaining({
      adjustComplementary: false, registerChDivergencePendency: true,
    }));
    expect(host.textContent).toContain('Publicada:');
    expect(host.textContent).toContain('Pendência da fonte oficial registrada: soma dos componentes 1880h × CH declarada 4200h');
  });

  it('matriz de Word com a mesma divergência segue bloqueada no modal', async () => {
    const wordDraft = { ...officialDraft, id: 'm-word', sourceKind: 'word' as const };
    api.list.mockResolvedValue({ canWrite: true, matrices: [wordDraft] });
    api.get.mockResolvedValue({
      canWrite: true, matrix: { ...wordDraft }, components: chComponents, groups: [], auditEvents: [],
    });
    await render();
    const publishBtn = [...host.querySelectorAll('button')].find(b => b.textContent === 'Publicar')!;
    await act(async () => publishBtn.click());
    const dialog = host.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Publicação bloqueada');
    expect(dialog.textContent).toContain('teto de plausibilidade');
    const confirmBtn = [...dialog.querySelectorAll('button')]
      .find(b => b.textContent === 'Publicar') as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(true);
    expect(api.publish).not.toHaveBeenCalled();
  });

  it('a tela da matriz oficial publicada exibe a pendência de divergência e o registro de auditoria', async () => {
    api.list.mockResolvedValue({ canWrite: true, matrices: [{ ...officialDraft, status: 'published' }] });
    api.get.mockResolvedValue({
      matrix: { ...officialDraft, status: 'published' },
      components: chComponents,
      groups: [],
      auditEvents: [{
        id: 'ev-ch', action: 'ch_divergence_pendency', createdAt: '2026-12-18T23:00:00Z',
        details: {
          hoursSum: 1880, totalHoursDeclared: 4200, divergence: -2320,
          divergencePercent: -55.2, sourceKind: 'eorbit',
        },
      }],
    });
    await render();
    const detailBtn = [...host.querySelectorAll('button')]
      .find(b => b.textContent === 'Conferir') as HTMLButtonElement;
    await act(async () => detailBtn.click());
    expect(host.textContent).toContain('Pendência da fonte oficial (e-ORBIT)');
    expect(host.textContent).toContain('A soma dos componentes (1880h) diverge da CH declarada');
    expect(host.textContent).toContain('(4200h) em -2320h');
    expect(host.textContent).toContain('ch_divergence_pendency');
    expect(host.textContent).toContain('divergência de CH da fonte oficial publicada como pendência');
  });
});

describe('Matrizes e Integralização — caso real da grade 01: CH declarada digitada no diálogo (defeito de 2026-12-19)', () => {
  // Reprodução fiel do caso que falhou em produção em 2026-12-19: a
  // matriz oficial da grade 01 do Direito está com a CH declarada
  // "a informar" (null) e os 4.200h são DIGITADOS no diálogo de
  // publicação — diferente do bloco anterior, em que a declarada já
  // vinha gravada na matriz. É este caminho que precisa mostrar só a
  // caixa de pendência e submeter com registerChDivergencePendency.
  const chComponents = [
    { id: 'k1', code: 'DIR01', name: 'CIÊNCIA POLÍTICA', period: 1, kind: 'obrigatoria', hoursTotal: 1820, hoursTheory: null, hoursPractice: null, hoursExtension: null, credits: null, repeatable: false, sortOrder: 1, prerequisites: [] },
    { id: 'k2', code: 'DIR09', name: 'ATIVIDADES COMPLEMENTARES I', period: 1, kind: 'atividades_complementares', hoursTotal: 60, hoursTheory: null, hoursPractice: null, hoursExtension: null, credits: null, repeatable: true, sortOrder: 2, prerequisites: [] },
  ];
  const draftSemDeclarada = {
    ...matrix({
      id: 'm-g01', courseId: 'c1', label: 'Matriz oficial e-ORBIT — grade 01 (nativa)',
      totalHoursDeclared: null, hoursSum: 1880, componentCount: 41,
    }),
    sourceFilename: 'direito-grade-01-matriz-eorbit.pdf', sourceKind: 'eorbit' as const,
  };

  async function openPublishAndTypeDeclared() {
    const publishBtn = [...host.querySelectorAll('button')].find(b => b.textContent === 'Publicar')!;
    await act(async () => publishBtn.click());
    const dialog = host.querySelector('[role="dialog"]')!;
    const input = dialog.querySelector<HTMLInputElement>('input[type="number"]')!;
    expect(input).toBeTruthy();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '4200');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    return dialog;
  }

  it('oficial: só a caixa de pendência aparece e o Publicar submete com a flag e a declarada digitada', async () => {
    api.list.mockResolvedValue({ canWrite: true, matrices: [draftSemDeclarada] });
    api.get.mockResolvedValue({
      canWrite: true, matrix: { ...draftSemDeclarada }, components: chComponents, groups: [], auditEvents: [],
    });
    api.publish.mockResolvedValue({
      matrixId: 'm-g01', status: 'published', version: 1, componentCount: 41, hoursSum: 1880,
      adjustment: null, duplicateCodes: [],
      chDivergencePendency: {
        hoursSum: 1880, totalHoursDeclared: 4200, divergence: -2320,
        divergencePercent: -55.2, sourceKind: 'eorbit',
      },
    });
    await render();
    const dialog = await openPublishAndTypeDeclared();
    expect(dialog.textContent).toContain('Pendência da fonte oficial (e-ORBIT)');
    expect(dialog.textContent).toContain('sem ajuste nas Atividades Complementares');
    expect(dialog.textContent).not.toContain('Publicação bloqueada');
    expect(dialog.textContent).not.toContain('Valide a divergência atribuindo');
    expect(dialog.textContent).not.toContain('Ajustar AC e publicar');
    const confirmBtn = [...dialog.querySelectorAll('button')]
      .find(b => b.textContent === 'Publicar') as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(false);
    await act(async () => confirmBtn.click());
    expect(api.publish).toHaveBeenCalledWith('i1', 'm-g01', expect.objectContaining({
      totalHoursDeclared: 4200, registerChDivergencePendency: true, adjustComplementary: false,
    }));
    expect(host.textContent).toContain('Publicada:');
    expect(host.textContent).toContain('Pendência da fonte oficial registrada: soma dos componentes 1880h × CH declarada 4200h');
  });

  it('Word: mesmo caso, com a declarada digitada, segue bloqueado e não chama a publicação', async () => {
    const wordDraft = { ...draftSemDeclarada, id: 'm-g01w', sourceKind: 'word' as const, sourceFilename: 'grades-site.docx' };
    api.list.mockResolvedValue({ canWrite: true, matrices: [wordDraft] });
    api.get.mockResolvedValue({
      canWrite: true, matrix: { ...wordDraft }, components: chComponents, groups: [], auditEvents: [],
    });
    await render();
    const dialog = await openPublishAndTypeDeclared();
    expect(dialog.textContent).toContain('Publicação bloqueada');
    expect(dialog.textContent).toContain('teto de plausibilidade');
    expect(dialog.textContent).not.toContain('Pendência da fonte oficial (e-ORBIT): a soma dos componentes');
    const confirmBtn = [...dialog.querySelectorAll('button')]
      .find(b => b.textContent === 'Publicar') as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(true);
    expect(api.publish).not.toHaveBeenCalled();
  });
});

describe('Matrizes e Integralização — oficial com divergência PEQUENA: quem publica escolhe o plano (decisão de 2026-12-19)', () => {
  // Miniatura fiel da Agronomia grade 01: soma 3.598h × 3.752h
  // declaradas (divergência de −154h). O ajuste cabe nas AC (68h →
  // 222h, teto de 376h), então o plano é 'ajustavel' — antes desta
  // decisão o diálogo só oferecia o ajuste e a matriz ficou presa em
  // rascunho; agora quem publica escolhe entre ajustar as AC e
  // registrar a divergência como pendência da fonte.
  const agroComponents = [
    { id: 'k1', code: 'AGR01', name: 'INTRODUÇÃO À AGRONOMIA', period: 1, kind: 'obrigatoria', hoursTotal: 3530, hoursTheory: null, hoursPractice: null, hoursExtension: null, credits: null, repeatable: false, sortOrder: 1, prerequisites: [] },
    { id: 'k2', code: 'AGR64', name: 'ATIVIDADES COMPLEMENTARES', period: 10, kind: 'atividades_complementares', hoursTotal: 68, hoursTheory: null, hoursPractice: null, hoursExtension: null, credits: null, repeatable: true, sortOrder: 2, prerequisites: [] },
  ];
  const agroDraft = {
    ...matrix({
      id: 'm-agro', courseId: 'c1', courseName: 'Agronomia',
      label: 'Matriz oficial e-ORBIT — grade 01 (nativa)',
      totalHoursDeclared: 3752, hoursSum: 3598, componentCount: 64,
    }),
    sourceFilename: 'agronomia-grade-01-matriz-eorbit.pdf', sourceKind: 'eorbit' as const,
  };

  async function openDialog(draft: Record<string, unknown>) {
    api.list.mockResolvedValue({ canWrite: true, matrices: [draft] });
    api.get.mockResolvedValue({
      canWrite: true, matrix: { ...draft }, components: agroComponents, groups: [], auditEvents: [],
    });
    await render();
    const publishBtn = [...host.querySelectorAll('button')].find(b => b.textContent === 'Publicar')!;
    await act(async () => publishBtn.click());
    return host.querySelector('[role="dialog"]')!;
  }

  it('mostra as duas opções e publica como pendência, sem ajuste e sem fundamento', async () => {
    const dialog = await openDialog(agroDraft);
    // As duas opções estão lá, com o ajuste pré-selecionado (padrão atual).
    const radioAc = dialog.querySelector<HTMLInputElement>('input[type="radio"][value="ajuste-ac"]')!;
    const radioPend = dialog.querySelector<HTMLInputElement>('input[type="radio"][value="pendencia-fonte"]')!;
    expect(radioAc).toBeTruthy();
    expect(radioPend).toBeTruthy();
    expect(dialog.textContent).toContain('Registrar divergência como pendência da fonte e publicar');
    expect(radioAc.checked).toBe(true);
    expect(radioPend.checked).toBe(false);
    expect(dialog.textContent).toContain('Fundamento da atribuição às Atividades Complementares');
    // Quem publica escolhe a pendência: some o fundamento, entra a
    // caixa de pendência e o botão volta a ser "Publicar".
    await act(async () => radioPend.click());
    expect(radioPend.checked).toBe(true);
    expect(dialog.textContent).not.toContain('Fundamento da atribuição às Atividades Complementares');
    expect(dialog.textContent).toContain('Pendência da fonte oficial (e-ORBIT)');
    expect(dialog.textContent).toContain('sem ajuste nas Atividades Complementares');
    expect(dialog.textContent).not.toContain('Ajuste nas AC');
    api.publish.mockResolvedValue({
      matrixId: 'm-agro', status: 'published', version: 1, componentCount: 64, hoursSum: 3598,
      adjustment: null, duplicateCodes: [],
      chDivergencePendency: {
        hoursSum: 3598, totalHoursDeclared: 3752, divergence: -154,
        divergencePercent: -4.1, sourceKind: 'eorbit',
      },
    });
    const confirmBtn = [...dialog.querySelectorAll('button')]
      .find(b => b.textContent === 'Publicar') as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(false);
    await act(async () => confirmBtn.click());
    expect(api.publish).toHaveBeenCalledTimes(1);
    expect(api.publish).toHaveBeenCalledWith('i1', 'm-agro', expect.objectContaining({
      adjustComplementary: false, registerChDivergencePendency: true,
    }));
    expect(api.publish.mock.calls[0][2].justification).toBeUndefined();
    expect(host.textContent).toContain('Publicada:');
    expect(host.textContent).not.toContain('Publicada com ajuste');
    expect(host.textContent).toContain('Pendência da fonte oficial registrada: soma dos componentes 3598h × CH declarada 3752h');
  });

  it('sem trocar a opção, publica com o ajuste nas AC e o fundamento (comportamento anterior)', async () => {
    const dialog = await openDialog(agroDraft);
    api.publish.mockResolvedValue({
      matrixId: 'm-agro', status: 'published', version: 1, componentCount: 64, hoursSum: 3752,
      adjustment: {
        adjustment: 154, acHoursBefore: 68, acHoursAfter: 222,
        createdComponentCode: null, justification: 'x',
      },
      duplicateCodes: [], chDivergencePendency: null,
    });
    const confirmBtn = [...dialog.querySelectorAll('button')]
      .find(b => b.textContent === 'Ajustar AC e publicar') as HTMLButtonElement;
    expect(confirmBtn).toBeTruthy();
    await act(async () => confirmBtn.click());
    expect(api.publish).toHaveBeenCalledWith('i1', 'm-agro', expect.objectContaining({
      adjustComplementary: true,
      justification: expect.stringContaining('Atividades Complementares'),
    }));
    expect(api.publish.mock.calls[0][2].registerChDivergencePendency).toBeUndefined();
    expect(host.textContent).toContain('Publicada com ajuste nas Atividades Complementares (68h → 222h)');
  });

  it('matriz de Word com a MESMA divergência pequena não mostra a opção de pendência', async () => {
    const wordDraft = { ...agroDraft, id: 'm-agro-w', sourceKind: 'word' as const, sourceFilename: 'grades-site.docx' };
    const dialog = await openDialog(wordDraft);
    expect(dialog.querySelectorAll('input[type="radio"]')).toHaveLength(0);
    expect(dialog.textContent).not.toContain('Registrar divergência como pendência da fonte');
    const confirmBtn = [...dialog.querySelectorAll('button')]
      .find(b => b.textContent === 'Ajustar AC e publicar') as HTMLButtonElement;
    expect(confirmBtn).toBeTruthy();
    expect(confirmBtn.disabled).toBe(false);
  });
});

describe('Matrizes e Integralização — matriz oficial com código repetido: publica com pendência', () => {
  const dupComponents = [
    { id: 'k1', code: 'A131', name: 'CIÊNCIAS POLÍTICA', period: 3, kind: 'obrigatoria', hoursTotal: 68, hoursTheory: null, hoursPractice: null, hoursExtension: null, credits: null, repeatable: false, sortOrder: 1, prerequisites: [] },
    { id: 'k2', code: 'A131', name: 'PESQUISA OPERACIONAL', period: 7, kind: 'obrigatoria', hoursTotal: 68, hoursTheory: null, hoursPractice: null, hoursExtension: null, credits: null, repeatable: false, sortOrder: 2, prerequisites: [] },
    { id: 'k3', code: 'A101', name: 'COMUNICAÇÃO E EXPRESSÃO', period: 1, kind: 'obrigatoria', hoursTotal: 68, hoursTheory: null, hoursPractice: null, hoursExtension: null, credits: null, repeatable: false, sortOrder: 3, prerequisites: [] },
  ];
  const officialDraft = {
    ...matrix({ id: 'm-of', courseId: 'c2', label: 'Matriz oficial e-ORBIT — grade 06 (nativa)', totalHoursDeclared: 204 }),
    sourceFilename: 'administracao-grade-06.pdf', sourceKind: 'eorbit' as const,
  };

  it('publicar oficial com duplicados conclui e o aviso registra a pendência', async () => {
    api.list.mockResolvedValue({ canWrite: true, matrices: [officialDraft] });
    api.get.mockResolvedValue({
      canWrite: true,
      matrix: { ...officialDraft, componentsCount: 3, hoursSum: 204 },
      components: dupComponents, groups: [], auditEvents: [],
    });
    api.publish.mockResolvedValue({
      matrixId: 'm-of', status: 'published', version: 1,
      componentCount: 3, hoursSum: 204, adjustment: null, duplicateCodes: ['A131'],
    });
    await act(async () => root.render(
      <MatrizesIntegralizacao institutionId="i1" role="coordenador"
        courses={[{ id: 'c2', name: 'Administração' }]} />,
    ));
    const publishBtn = [...host.querySelectorAll('button')]
      .find(b => b.textContent === 'Publicar') as HTMLButtonElement;
    await act(async () => publishBtn.click());
    const dialog = host.querySelector('[role="dialog"]')!;
    const confirmBtn = [...dialog.querySelectorAll('button')]
      .find(b => b.textContent === 'Publicar') as HTMLButtonElement;
    await act(async () => confirmBtn.click());
    expect(api.publish).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain('Publicada:');
    expect(host.textContent).toContain('Pendência da fonte oficial registrada para conferência');
    expect(host.textContent).toContain('A131');
  });

  it('a tela da matriz oficial publicada exibe a pendência e o registro de auditoria', async () => {
    api.list.mockResolvedValue({ canWrite: true, matrices: [{ ...officialDraft, status: 'published' }] });
    api.get.mockResolvedValue({
      matrix: { ...officialDraft, status: 'published', componentsCount: 3, hoursSum: 204 },
      components: dupComponents,
      groups: [],
      auditEvents: [{
        id: 'ev1', action: 'duplicate_codes_pendency', createdAt: '2026-12-18T20:00:00Z',
        details: { codes: ['A131'], sourceKind: 'eorbit' },
      }],
    });
    await act(async () => root.render(
      <MatrizesIntegralizacao institutionId="i1" role="coordenador"
        courses={[{ id: 'c2', name: 'Administração' }]} />,
    ));
    const detailBtn = [...host.querySelectorAll('button')]
      .find(b => b.textContent === 'Conferir') as HTMLButtonElement;
    await act(async () => detailBtn.click());
    expect(host.textContent).toContain('Pendência da fonte oficial (e-ORBIT)');
    expect(host.textContent).toContain('A131 (×2)');
    expect(host.textContent).toContain('duplicate_codes_pendency');
    expect(host.textContent).toContain('publicado(s) como pendência');
  });
});

describe('Matrizes e Integralização — observação de pendência da fonte', () => {
  const comp = (name: string, hoursTotal: number, i: number) => ({
    id: `k${i}`, code: `DIR0${i}`, name, nameNorm: name.toLowerCase(), period: i, kind: 'obrigatoria',
    hoursTotal, repeatable: false, sortOrder: i, prerequisites: [],
  });
  const noteDetail = (over: Record<string, unknown> = {}) => ({
    canWrite: true,
    matrix: {
      ...matrix({ id: 'm2', courseId: 'c2', status: 'published', hoursSum: 1880, totalHoursDeclared: 4200 }),
      sourceKind: 'eorbit',
      sourceNote: 'A impressão da fonte traz só os períodos 1 a 5.',
      sourceNoteBy: 'u-autor',
      sourceNoteAt: '2026-12-23T03:00:00Z',
      ...over,
    },
    components: [comp('Ciência Política', 940, 1), comp('Teoria do Crime', 940, 2)],
    groups: [],
    auditEvents: [{
      id: 'ev-note', action: 'source_note', actorId: 'u-autor', createdAt: '2026-12-23T03:00:00Z',
      details: { from: null, to: 'A impressão da fonte traz só os períodos 1 a 5.', actorRole: 'coordenador' },
    }],
  });
  const openDetail = async () => {
    await render();
    const btn = [...host.querySelectorAll('button')].filter(b => b.textContent === 'Conferir')[1];
    await act(async () => btn.click());
  };
  const setTextarea = async (ta: HTMLTextAreaElement, value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(ta, value);
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  it('exibe a observação com autor e data, separada do texto automático da fonte', async () => {
    api.get.mockResolvedValue(noteDetail());
    await openDetail();
    expect(host.textContent).toContain('Observação de pendência da fonte — registro manual da curadoria');
    expect(host.textContent).toContain('A impressão da fonte traz só os períodos 1 a 5.');
    expect(host.textContent).toContain('perfil coordenador');
    expect(host.textContent).toContain('autor u-autor');
    expect(host.textContent).toContain('observação de pendência da fonte registrada');
    expect([...host.querySelectorAll('button')].some(b => b.textContent === 'Editar observação')).toBe(true);
  });

  it('edita a observação e recarrega o detalhe sem tocar nos demais dados exibidos', async () => {
    api.get.mockResolvedValueOnce(noteDetail())
      .mockResolvedValue(noteDetail({ sourceNote: 'Texto atualizado pela curadoria.' }));
    api.updateSourceNote.mockResolvedValue({
      matrixId: 'm2', status: 'published', version: 1,
      sourceNote: 'Texto atualizado pela curadoria.', sourceNoteBy: 'u-autor', sourceNoteAt: '2026-12-23T04:00:00Z',
    });
    await openDetail();
    const editBtn = [...host.querySelectorAll('button')].find(b => b.textContent === 'Editar observação')!;
    await act(async () => editBtn.click());
    const ta = host.querySelector<HTMLTextAreaElement>('#matriz-observacao-fonte')!;
    expect(ta.value).toBe('A impressão da fonte traz só os períodos 1 a 5.');
    await setTextarea(ta, 'Texto atualizado pela curadoria.');
    const saveBtn = [...host.querySelectorAll('button')].find(b => b.textContent === 'Salvar observação')!;
    await act(async () => saveBtn.click());
    expect(api.updateSourceNote).toHaveBeenCalledWith('i1', 'm2', 'Texto atualizado pela curadoria.');
    expect(host.textContent).toContain('Texto atualizado pela curadoria.');
    // A matriz continua publicada, com os mesmos componentes e CH.
    expect(host.textContent).toContain('Publicada');
    expect(host.textContent).toContain('1880h somadas');
  });

  it('sem observação, oferece registrar para quem pode escrever', async () => {
    api.get.mockResolvedValue(noteDetail({ sourceNote: null, sourceNoteBy: null, sourceNoteAt: null }));
    await openDetail();
    expect(host.textContent).toContain('Nenhuma observação registrada para esta matriz.');
    expect([...host.querySelectorAll('button')].some(b => b.textContent === 'Registrar observação')).toBe(true);
  });

  it('quem só lê enxerga a observação, sem botão de registrar ou editar', async () => {
    api.list.mockResolvedValue({
      canWrite: false,
      matrices: [matrix({ id: 'm2', courseId: 'c2', status: 'published', hoursSum: 1880, totalHoursDeclared: 4200 })],
    });
    api.get.mockResolvedValue({ ...noteDetail(), canWrite: false });
    await render();
    const btn = [...host.querySelectorAll('button')].filter(b => b.textContent === 'Conferir')[0];
    await act(async () => btn.click());
    expect(host.textContent).toContain('A impressão da fonte traz só os períodos 1 a 5.');
    expect([...host.querySelectorAll('button')].some(b => b.textContent === 'Editar observação')).toBe(false);
    expect([...host.querySelectorAll('button')].some(b => b.textContent === 'Registrar observação')).toBe(false);
  });
});
