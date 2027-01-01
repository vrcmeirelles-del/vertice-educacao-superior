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
