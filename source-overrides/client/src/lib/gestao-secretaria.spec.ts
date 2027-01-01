import { describe, expect, it } from 'vitest';
import { deadlineLabel, needsStudentNote, nextStatuses, parseReqList, parseSecOverview, parseSecSetup, secMessage } from './gestao-secretaria';

describe('Secretaria acadêmica: regras puras', () => {
  it('transições espelham o banco (sec-protocolo-v1)', () => {
    expect(nextStatuses('aberto', 'decisao')).toEqual(['em_analise', 'cancelado']);
    expect(nextStatuses('em_analise', 'decisao')).toEqual(['pendente_aluno', 'deferido', 'indeferido', 'cancelado']);
    expect(nextStatuses('em_analise', 'atendimento')).toEqual(['pendente_aluno', 'atendido', 'indeferido', 'cancelado']);
    expect(nextStatuses('pendente_aluno', 'atendimento')).toEqual(['em_analise', 'cancelado']);
    for (const s of ['deferido', 'indeferido', 'atendido', 'cancelado'] as const) expect(nextStatuses(s, 'decisao')).toEqual([]);
    expect(['indeferido', 'cancelado', 'pendente_aluno'].every((s) => needsStudentNote(s as never))).toBe(true);
    expect(needsStudentNote('deferido')).toBe(false);
  });
  it('prazo: atrasado, vence hoje, perto e encerrados', () => {
    const open = (dueDate: string) => ({ status: 'aberto' as const, dueDate, closedAt: null });
    expect(deadlineLabel(open('2027-01-05'), '2027-01-08')).toEqual({ text: 'Atrasado há 3 dias', tone: 'atraso' });
    expect(deadlineLabel(open('2027-01-07'), '2027-01-08').text).toBe('Atrasado há 1 dia');
    expect(deadlineLabel(open('2027-01-08'), '2027-01-08')).toEqual({ text: 'Vence hoje', tone: 'alerta' });
    expect(deadlineLabel(open('2027-01-09'), '2027-01-08')).toEqual({ text: 'Vence em 1 dia', tone: 'alerta' });
    expect(deadlineLabel(open('2027-01-20'), '2027-01-08').tone).toBe('ok');
    expect(deadlineLabel({ status: 'deferido', dueDate: '2027-01-10', closedAt: '2027-01-09T15:00:00Z' }, '2027-01-20').text).toBe('Encerrado no prazo');
    expect(deadlineLabel({ status: 'deferido', dueDate: '2027-01-10', closedAt: '2027-01-12T15:00:00Z' }, '2027-01-20').text).toBe('Encerrado após o prazo');
  });
  it('respostas são verificadas; sem protocolos não vira zero', () => {
    expect(() => parseSecSetup({ level: 'x', types: [] })).toThrow();
    expect(parseSecSetup({ level: 'consulta', types: [], staff: null }).staff).toBeNull();
    expect(parseSecOverview({ state: 'sem_protocolos', asOf: '2027-01-01' }).state).toBe('sem_protocolos');
    expect(() => parseSecOverview({ state: 'ok' })).toThrow();
    expect(() => parseReqList({})).toThrow();
    expect(secMessage({ code: '42501', message: '' })).toBe('Sem permissão para esta ação.');
    expect(secMessage(null)).toBe('Não foi possível concluir. Nada foi alterado.');
  });
});

describe('prévia da declaração de frequência', () => {
  it('diz antes de emitir se haverá percentual ou atestação; nunca percentual parcial', async () => {
    const { attendanceText } = await import('./gestao-secretaria');
    expect(attendanceText({ state: 'ok', semester: '2027/1', disciplines: 2, absences: 9, lessons: 120, pct: 92.5 }))
      .toBe('Resumo de frequência de 2027/1: 2 disciplina(s), 9 falta(s) em 120 aula(s) dadas. A declaração sairá com frequência de 92,5%.');
    const inc = attendanceText({ state: 'incompleto', semester: '2027/1', disciplines: 3, missing: 1 });
    expect(inc).toContain('1 de 3 disciplina(s)'); expect(inc).not.toMatch(/%/);
    expect(attendanceText({ state: 'sem_dados', semester: '2027/1' })).toContain('Não há resumo de frequência importado para 2027/1');
    expect(attendanceText(null)).toContain('Informe o período letivo');
  });
});

describe('prévia do histórico parcial', () => {
  it('diz de quando é o histórico importado; sem histórico, orienta importar ou indeferir', async () => {
    const { transcriptText } = await import('./gestao-secretaria');
    expect(transcriptText({ state: 'ok', importedAt: '2026-12-20T12:00:00Z', disciplines: 4, matrixLabel: 'Matriz 2024', declaredCompletedHours: 1200 }))
      .toContain('histórico importado em 20/12/2026: 4 registro(s) de disciplina, matriz Matriz 2024, carga horária integralizada declarada 1200 h');
    expect(transcriptText({ state: 'sem_historico' })).toContain('Não há histórico importado');
    expect(transcriptText({ state: 'sem_linhas', importedAt: '2026-12-20T00:00:00Z' })).toContain('não tem disciplinas');
    expect(transcriptText(null, true)).toContain('Consultando');
  });
});
