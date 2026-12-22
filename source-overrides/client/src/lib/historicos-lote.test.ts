import { describe, expect, it, vi } from 'vitest';
import {
  BATCH_MAX_CONSECUTIVE_FAILURES, buildRefreshInput, classifyBatchFiles, classifyRefreshPreview,
  isTimeoutFailure, runBatchApply, summarizeBatch, summarizeBatchApply,
  type BatchPreviewItem,
} from './historicos-lote';
import type { ParsedTranscript } from './historicos-aluno';
import type {
  TranscriptRefreshPreview, TranscriptRefreshResult, TranscriptSummary,
} from './historicos-aluno-api';

const parsed = (enrollment: string, entries = 3): ParsedTranscript => ({
  studentName: 'Aluno Teste', enrollment, courseName: 'Farmácia',
  entrySemester: '2023/2', entryMode: 'Vestibular', declaredCompletedHours: 1200,
  referenceSemester: '2026/2', enrollmentSemesters: 7, declaredTotalHours: 4031,
  overallAverage: 8.4, failureCount: 1, warnings: [],
  entries: Array.from({ length: entries }, (_, i) => ({
    period: 1, semester: '2023/2', code: `F${i}`, name: `DISCIPLINA ${i}`, hours: 60,
    grade: 8, absences: 0, situation: 'AD' as const, rawLine: `linha ${i}`,
  })),
});

const transcript = (id: string, enrollment: string, matrixLabel = 'Grade 01'): TranscriptSummary => ({
  id, matrixId: `m-${id}`, courseId: 'c1', courseName: 'Farmácia', matrixLabel,
  matrixVersion: 1, studentName: 'Aluno Teste', enrollment, entrySemester: '2023/2',
  entryMode: 'Vestibular', declaredCompletedHours: 1200, entryCount: 32, pendingCount: 3,
  createdAt: '2026-12-20T00:00:00Z', classGroup: null, overallAverage: 8.4,
  failureCount: 1, enrollmentSemesters: 7,
});

const preview = (over: Partial<TranscriptRefreshPreview> = {}): TranscriptRefreshPreview => ({
  transcriptId: 't1', enrollment: '01200002', studentName: 'Aluno Teste',
  courseId: 'c1', courseName: 'Farmácia', matrixId: 'm-t1', matrixLabel: 'Grade 01', matrixVersion: 1,
  existing: 32, read: 40, kept: 29, preservedHuman: 2, added: 8, addedAutomatic: 8,
  addedPending: 0, codeCorrections: 1, missing: 0,
  samples: { added: [], corrected: [], missing: [] }, ...over,
});

const result = (over: Partial<TranscriptRefreshResult> = {}): TranscriptRefreshResult => ({
  transcriptId: 't1', existing: 32, read: 40, kept: 29, updated: 5, codeCorrections: 1,
  preservedHuman: 2, added: 8, addedAutomatic: 8, addedPending: 0, missing: 0,
  proposals: 0, ...over,
});

describe('buildRefreshInput', () => {
  it('usa transcriptId e matrícula do histórico GRAVADO e os snapshots do PDF', () => {
    const input = buildRefreshInput(transcript('t9', '01200009'), parsed('01200009'), 'hist.pdf', 'b'.repeat(64));
    expect(input.transcriptId).toBe('t9');
    expect(input.enrollment).toBe('01200009');
    expect(input.entrySemester).toBe('2023/2');
    expect(input.declaredCompletedHours).toBe(1200);
    expect(input.overallAverage).toBe(8.4);
    expect(input.sourceFilename).toBe('hist.pdf');
    expect(input.sourceSha256).toBe('b'.repeat(64));
    expect(input.entries).toHaveLength(3);
  });
});

describe('classifyBatchFiles', () => {
  const transcripts = [transcript('t1', '01200002'), transcript('t2', '01200003')];

  it('falha de leitura do PDF vira erro com o motivo', () => {
    const [c] = classifyBatchFiles(
      [{ filename: 'a.pdf', read: { ok: false, message: 'Selecione o histórico em PDF.' } }], transcripts);
    expect(c).toMatchObject({ kind: 'erro_leitura', filename: 'a.pdf', message: 'Selecione o histórico em PDF.' });
  });

  it('PDF sem matrícula legível vira erro de leitura (não há como localizar o histórico)', () => {
    const [c] = classifyBatchFiles(
      [{ filename: 'a.pdf', read: { ok: true, parsed: parsed(''), sha256: 'x' } }], transcripts);
    expect(c.kind).toBe('erro_leitura');
    if (c.kind === 'erro_leitura') expect(c.message).toContain('Matrícula não localizada');
  });

  it('matrícula sem histórico gravado é sem_historico — o lote nunca cria registro', () => {
    const [c] = classifyBatchFiles(
      [{ filename: 'a.pdf', read: { ok: true, parsed: parsed('99999999'), sha256: 'x' } }], transcripts);
    expect(c).toMatchObject({ kind: 'sem_historico', enrollment: '99999999' });
  });

  it('matrícula com históricos em mais de uma matriz é ambígua', () => {
    const dup = [transcript('t1', '01200002', 'Grade 01'), transcript('t7', '01200002', 'Grade 02')];
    const [c] = classifyBatchFiles(
      [{ filename: 'a.pdf', read: { ok: true, parsed: parsed('01200002'), sha256: 'x' } }], dup);
    expect(c).toMatchObject({ kind: 'ambiguo', enrollment: '01200002', count: 2 });
  });

  it('exatamente um histórico vira unico, com o input do refresh montado', () => {
    const [c] = classifyBatchFiles(
      [{ filename: 'hist-01200002.pdf', read: { ok: true, parsed: parsed('01200002'), sha256: 'c'.repeat(64) } }],
      transcripts);
    expect(c.kind).toBe('unico');
    if (c.kind === 'unico') {
      expect(c.transcript.id).toBe('t1');
      expect(c.input.transcriptId).toBe('t1');
      expect(c.input.sourceSha256).toBe('c'.repeat(64));
    }
  });

  it('dois arquivos para a mesma matrícula: o primeiro é unico, o segundo é duplicado no lote', () => {
    const cs = classifyBatchFiles([
      { filename: 'a.pdf', read: { ok: true, parsed: parsed('01200002'), sha256: 'x' } },
      { filename: 'b.pdf', read: { ok: true, parsed: parsed('01200002'), sha256: 'y' } },
    ], transcripts);
    expect(cs.map(c => c.kind)).toEqual(['unico', 'duplicado_lote']);
  });

  it('preserva a ordem dos arquivos e ignora espaços ao redor da matrícula', () => {
    const cs = classifyBatchFiles([
      { filename: 'a.pdf', read: { ok: true, parsed: parsed(' 01200003 '), sha256: 'x' } },
      { filename: 'b.pdf', read: { ok: false, message: 'falhou' } },
    ], transcripts);
    expect(cs.map(c => c.kind)).toEqual(['unico', 'erro_leitura']);
  });
});

describe('classifyRefreshPreview', () => {
  it('missing > 0 bloqueia, mesmo com disciplinas para entrar', () => {
    expect(classifyRefreshPreview(preview({ missing: 2, added: 8 }))).toBe('bloqueado');
  });
  it('sem novidade (nada entra, nenhum código corrigido) é ja_atualizado', () => {
    expect(classifyRefreshPreview(preview({ added: 0, codeCorrections: 0 }))).toBe('ja_atualizado');
  });
  it('missing = 0 com disciplinas entrando é aplicavel', () => {
    expect(classifyRefreshPreview(preview({ added: 8, codeCorrections: 0 }))).toBe('aplicavel');
  });
  it('missing = 0 só com código corrigido também é aplicavel', () => {
    expect(classifyRefreshPreview(preview({ added: 0, codeCorrections: 3 }))).toBe('aplicavel');
  });
});

describe('summarizeBatch', () => {
  it('conta cada situação e soma recuperadas/corrigidos só dos aplicáveis', () => {
    const unico = (p: TranscriptRefreshPreview): BatchPreviewItem => ({
      classification: { kind: 'unico', filename: 'a.pdf', enrollment: p.enrollment,
        transcript: transcript(p.transcriptId, p.enrollment),
        input: buildRefreshInput(transcript(p.transcriptId, p.enrollment), parsed(p.enrollment), 'a.pdf', 'x') },
      preview: p,
      previewStatus: p.missing > 0 ? 'bloqueado' : (p.added === 0 && p.codeCorrections === 0 ? 'ja_atualizado' : 'aplicavel'),
    });
    const items: BatchPreviewItem[] = [
      unico(preview({ added: 8, codeCorrections: 1 })),
      unico(preview({ transcriptId: 't2', enrollment: '01200003', added: 2, codeCorrections: 0 })),
      unico(preview({ transcriptId: 't3', enrollment: '01200004', added: 0, codeCorrections: 0 })),
      unico(preview({ transcriptId: 't4', enrollment: '01200005', added: 5, codeCorrections: 2, missing: 1 })),
      { classification: { kind: 'sem_historico', filename: 'b.pdf', enrollment: '1' } },
      { classification: { kind: 'ambiguo', filename: 'c.pdf', enrollment: '2', count: 2 } },
      { classification: { kind: 'duplicado_lote', filename: 'd.pdf', enrollment: '3' } },
      { classification: { kind: 'erro_leitura', filename: 'e.pdf', enrollment: '', message: 'x' } },
    ];
    const s = summarizeBatch(items);
    expect(s.totalArquivos).toBe(8);
    expect(s.aplicaveis).toBe(2);
    expect(s.jaAtualizados).toBe(1);
    expect(s.bloqueados).toBe(1);
    expect(s.semHistorico).toBe(1);
    expect(s.ambiguos).toBe(1);
    expect(s.duplicadosNoLote).toBe(1);
    expect(s.errosLeitura).toBe(1);
    // O bloqueado (5 a entrar) NÃO entra na soma: só os aplicáveis contam.
    expect(s.disciplinasRecuperadas).toBe(10);
    expect(s.codigosCorrigidos).toBe(1);
  });
});

describe('runBatchApply', () => {
  const item = (status?: 'aplicavel' | 'ja_atualizado' | 'bloqueado', id = 't1'): BatchPreviewItem => ({
    classification: { kind: 'unico', filename: `${id}.pdf`, enrollment: '01200002',
      transcript: transcript(id, '01200002'),
      input: buildRefreshInput(transcript(id, '01200002'), parsed('01200002'), `${id}.pdf`, 'x') },
    preview: preview({ transcriptId: id }), previewStatus: status,
  });

  it('aplica só os aplicáveis; os demais são pulados com motivo', async () => {
    const applyOne = vi.fn(async () => result());
    const outcomes = await runBatchApply(
      [item('aplicavel'), item('ja_atualizado', 't2'), item('bloqueado', 't3')], applyOne);
    expect(applyOne).toHaveBeenCalledTimes(1);
    expect(outcomes.map(o => o.status)).toEqual(['aplicado', 'pulado', 'pulado']);
    expect(outcomes[1].message).toContain('já está atualizada');
    expect(outcomes[2].message).toContain('missing > 0');
  });

  it('a falha de um item é registrada nele e NÃO interrompe os seguintes', async () => {
    const applyOne = vi.fn()
      .mockRejectedValueOnce(new Error('Operação inválida.'))
      .mockResolvedValue(result({ transcriptId: 't2' }));
    const outcomes = await runBatchApply([item('aplicavel'), item('aplicavel', 't2')], applyOne);
    expect(applyOne).toHaveBeenCalledTimes(2);
    expect(outcomes[0]).toMatchObject({ status: 'falhou', message: 'Operação inválida.' });
    expect(outcomes[1].status).toBe('aplicado');
    expect(outcomes[1].result?.transcriptId).toBe('t2');
  });

  it('itens sem histórico único são pulados sem chamar a aplicação', async () => {
    const applyOne = vi.fn(async () => result());
    const outcomes = await runBatchApply([
      { classification: { kind: 'sem_historico', filename: 'a.pdf', enrollment: '1' } },
      { classification: { kind: 'ambiguo', filename: 'b.pdf', enrollment: '2', count: 3 } },
    ], applyOne);
    expect(applyOne).not.toHaveBeenCalled();
    expect(outcomes.map(o => o.status)).toEqual(['pulado', 'pulado']);
  });

  it('avisa início e progresso item a item, na ordem', async () => {
    const events: string[] = [];
    await runBatchApply([item('aplicavel'), item('ja_atualizado', 't2')],
      async () => result(),
      { onStart: i => events.push(`start:${i}`), onProgress: (d, t) => events.push(`done:${d}/${t}`) });
    expect(events).toEqual(['start:0', 'done:1/2', 'start:1', 'done:2/2']);
  });
});

describe('isTimeoutFailure', () => {
  it('reconhece o AbortError do navegador (fetch abortado pelo prazo)', () => {
    const e = new Error('signal is aborted without reason');
    e.name = 'AbortError';
    expect(isTimeoutFailure(e)).toBe(true);
  });

  it('reconhece o TimeoutError pelo nome', () => {
    const e = new Error('The operation timed out');
    e.name = 'TimeoutError';
    expect(isTimeoutFailure(e)).toBe(true);
  });

  it('reconhece o RequestTimeoutError da camada de API pelo nome', () => {
    const e = new Error('Tempo esgotado (25 s) — resultado desconhecido no servidor; confira a prévia antes de reaplicar.');
    e.name = 'RequestTimeoutError';
    expect(isTimeoutFailure(e)).toBe(true);
  });

  it('reconhece a mensagem com o aborto embutido (embrulho do PostgREST)', () => {
    expect(isTimeoutFailure(new Error('AbortError: signal is aborted without reason'))).toBe(true);
  });

  it('erro comum do servidor NÃO é timeout — o servidor respondeu e recusou', () => {
    expect(isTimeoutFailure(new Error('Operação inválida.'))).toBe(false);
    expect(isTimeoutFailure(new Error('duplicate key value violates unique constraint'))).toBe(false);
  });

  it('valores que não são erro não são timeout', () => {
    expect(isTimeoutFailure(null)).toBe(false);
    expect(isTimeoutFailure(undefined)).toBe(false);
    expect(isTimeoutFailure('abort')).toBe(false);
  });
});

describe('runBatchApply — disjuntor', () => {
  const item = (id: string, status: 'aplicavel' | 'ja_atualizado' | 'bloqueado' = 'aplicavel'): BatchPreviewItem => ({
    classification: { kind: 'unico', filename: `${id}.pdf`, enrollment: '01200002',
      transcript: transcript(id, '01200002'),
      input: buildRefreshInput(transcript(id, '01200002'), parsed('01200002'), `${id}.pdf`, 'x') },
    preview: preview({ transcriptId: id }), previewStatus: status,
  });
  const abortError = () => {
    const e = new Error('AbortError: signal is aborted without reason');
    e.name = 'AbortError';
    return e;
  };

  it('um timeout dispara o disjuntor na hora: os aplicáveis seguintes NÃO são tentados', async () => {
    const applyOne = vi.fn(async () => result());
    applyOne.mockRejectedValueOnce(abortError());
    const outcomes = await runBatchApply(
      [item('t1'), item('t2'), item('t3')], applyOne);
    expect(applyOne).toHaveBeenCalledTimes(1);
    expect(outcomes.map(o => o.status)).toEqual(['falhou', 'nao_tentado', 'nao_tentado']);
    // O item que falhou diz timeout com honestidade: tempo esgotado e
    // resultado DESCONHECIDO no servidor — não um "falhou" genérico.
    expect(outcomes[0].timeout).toBe(true);
    expect(outcomes[0].message).toContain('Tempo esgotado');
    expect(outcomes[0].message).toContain('desconhecido');
    // Os restantes são "não tentados" — distintos de falhou e de pulado —
    // com a explicação e a saída (rodar de novo; o que atualizou não reaplica).
    expect(outcomes[1].message).toContain('Não tentado — lote interrompido');
    expect(outcomes[1].message).toContain('não reaplica');
    expect(outcomes[2].message).toContain('Não tentado — lote interrompido');
  });

  it(`${BATCH_MAX_CONSECUTIVE_FAILURES} falhas comuns consecutivas disparam o disjuntor`, async () => {
    const applyOne = vi.fn(async () => { throw new Error('Operação inválida.'); });
    const outcomes = await runBatchApply(
      [item('t1'), item('t2'), item('t3'), item('t4'), item('t5')], applyOne);
    expect(applyOne).toHaveBeenCalledTimes(BATCH_MAX_CONSECUTIVE_FAILURES);
    expect(outcomes.map(o => o.status)).toEqual(['falhou', 'falhou', 'falhou', 'nao_tentado', 'nao_tentado']);
    expect(outcomes[0].timeout).toBe(false);
    expect(outcomes[3].message).toContain(`${BATCH_MAX_CONSECUTIVE_FAILURES} falhas consecutivas`);
  });

  it('sucesso zera o contador: falhas intercaladas com acertos nunca disparam o disjuntor', async () => {
    const plan = ['F', 'F', 'S', 'F', 'F', 'S', 'F'];
    let calls = 0;
    const applyOne = vi.fn(async () => {
      const step = plan[calls]; calls += 1;
      if (step === 'F') throw new Error('Operação inválida.');
      return result();
    });
    const outcomes = await runBatchApply(plan.map((_, i) => item(`t${i}`)), applyOne);
    expect(applyOne).toHaveBeenCalledTimes(plan.length);
    expect(outcomes.map(o => o.status)).toEqual(
      ['falhou', 'falhou', 'aplicado', 'falhou', 'falhou', 'aplicado', 'falhou']);
    expect(outcomes.some(o => o.status === 'nao_tentado')).toBe(false);
  });

  it('após o disparo, item não aplicável continua pulado com o próprio motivo — não vira nao_tentado', async () => {
    const applyOne = vi.fn(async () => result());
    applyOne.mockRejectedValueOnce(abortError());
    const outcomes = await runBatchApply([
      item('t1'),
      item('t2', 'bloqueado'),
      item('t3', 'ja_atualizado'),
      { classification: { kind: 'sem_historico', filename: 's.pdf', enrollment: '9' } },
    ], applyOne);
    expect(applyOne).toHaveBeenCalledTimes(1);
    expect(outcomes.map(o => o.status)).toEqual(['falhou', 'pulado', 'pulado', 'pulado']);
    expect(outcomes[1].message).toContain('missing > 0');
    expect(outcomes[2].message).toContain('já está atualizada');
  });

  it('a mensagem honesta do RequestTimeoutError é preservada no item que falhou', async () => {
    const e = new Error('Tempo esgotado (25 s) — resultado desconhecido no servidor; confira a prévia antes de reaplicar.');
    e.name = 'RequestTimeoutError';
    const applyOne = vi.fn(async () => { throw e; });
    const outcomes = await runBatchApply([item('t1'), item('t2')], applyOne);
    expect(outcomes[0]).toMatchObject({ status: 'falhou', timeout: true, message: e.message });
    expect(outcomes[1].status).toBe('nao_tentado');
  });
});

describe('summarizeBatchApply', () => {
  it('conta os desfechos, soma recuperadas/corrigidos dos aplicados e deriva a interrupção por timeout', () => {
    const s = summarizeBatchApply([
      { status: 'aplicado', result: result({ added: 8, codeCorrections: 1 }) },
      { status: 'falhou', timeout: true, message: 'Tempo esgotado…' },
      { status: 'nao_tentado', message: 'Não tentado…' },
      { status: 'pulado', message: 'Pulado…' },
    ]);
    expect(s).toMatchObject({
      aplicados: 1, falharam: 1, pulados: 1, naoTentados: 1,
      interrompido: true, motivoInterrupcao: 'timeout', houveTimeout: true,
      disciplinasRecuperadas: 8, codigosCorrigidos: 1,
    });
  });

  it('interrupção sem timeout é por falhas consecutivas; sem nao_tentado não há interrupção', () => {
    const porFalhas = summarizeBatchApply([
      { status: 'falhou', timeout: false }, { status: 'nao_tentado' },
    ]);
    expect(porFalhas).toMatchObject({ interrompido: true, motivoInterrupcao: 'falhas', houveTimeout: false });
    const completo = summarizeBatchApply([
      { status: 'aplicado', result: result() }, { status: 'falhou', timeout: false },
    ]);
    expect(completo).toMatchObject({ interrompido: false, motivoInterrupcao: null, naoTentados: 0 });
  });
});
