import { describe, expect, it } from 'vitest';
import { chargeStatusLabel, formatDateBR, hasFinance, historyBySemester, minutesLabel, normalizeAccessCode, studentTrajectory, type HubData, type HubHistory } from './student-hub';

const history: HubHistory = {
  transcript: { courseName: 'Direito', matrixLabel: 'Direito 2024', entrySemester: '2024/1', entryMode: 'Vestibular', declaredCompletedHours: null,
    enrollmentSemesters: 6, overallAverage: 7.5, failureCount: 1, importedAt: '2026-12-01T10:00:00Z' },
  entries: [
    { period: 2, semester: '2024/2', code: 'D3', name: 'DIREITO CIVIL I', hours: 80, grade: 3, absences: null, situation: 'RN', matchStatus: 'automatico', componentCode: 'D3' },
    { period: 1, semester: '2024/1', code: 'D1', name: 'TEORIA DO ESTADO', hours: 60, grade: 8.5, absences: 2, situation: 'AD', matchStatus: 'automatico', componentCode: 'D1' },
    { period: 2, semester: '2024/2', code: 'D2X', name: 'CONSTITUCIONAL I', hours: 80, grade: 9, absences: 0, situation: 'AD', matchStatus: 'pendencia', componentCode: 'D2' },
    { period: 1, semester: null, code: 'EXT', name: 'APROVEITAMENTO', hours: 40, grade: null, absences: null, situation: 'AC', matchStatus: 'pendencia', componentCode: null },
  ],
  components: [
    { code: 'D1', name: 'Teoria do Estado', period: 1, kind: 'obrigatoria', hoursTotal: 60, repeatable: false, prerequisites: [] },
    { code: 'D2', name: 'Direito Constitucional I', period: 2, kind: 'obrigatoria', hoursTotal: 80, repeatable: false, prerequisites: [{ rawText: 'Teoria do Estado', prerequisiteCode: 'D1' }] },
    { code: 'D3', name: 'Direito Civil I', period: 2, kind: 'obrigatoria', hoursTotal: 80, repeatable: false, prerequisites: [] },
  ],
};

describe('Área do Estudante: lógica pura', () => {
  it('normaliza o código de acesso e recusa caracteres ambíguos', () => {
    expect(normalizeAccessCode(' abcd-2345 ')).toBe('ABCD2345');
    expect(normalizeAccessCode('ABCD 2345')).toBe('ABCD2345');
    expect(normalizeAccessCode('ABCD-O123')).toBeNull();
    expect(normalizeAccessCode('ABC')).toBeNull();
  });
  it('agrupa o histórico por semestre, com semestre não informado no fim', () => {
    const g = historyBySemester(history.entries!);
    expect(g.map((x) => x.semester)).toEqual(['2024/1', '2024/2', 'Semestre não informado']);
    expect(g[1].entries.map((e) => e.code)).toEqual(['D2X', 'D3']);
  });
  it('trajetória: disciplina em conferência não conta; reprovada não cumpre; pré-requisito pendente aparece', () => {
    const t = studentTrajectory(history)!;
    expect(t.completedHours).toBe(60);
    expect(t.matrixTotalHours).toBe(220);
    expect(t.percent).toBe(27.3);
    expect(t.inReview).toBe(2);
    expect(t.missing.map((m) => m.code)).toEqual(['D2', 'D3']);
    expect(t.missing[0].prerequisites).toEqual([]);
  });
  it('sem histórico ou sem matriz não inventa trajetória', () => {
    expect(studentTrajectory({ transcript: null })).toBeNull();
    expect(studentTrajectory({ ...history, components: [] })).toBeNull();
  });
  it('formatos de horas e datas', () => {
    expect(minutesLabel(90)).toBe('1h30');
    expect(minutesLabel(120)).toBe('2h');
    expect(minutesLabel(null)).toBe('0h');
    expect(formatDateBR('2026-12-01T10:00:00Z')).toBe('01/12/2026');
    expect(formatDateBR(null)).toBe('—');
  });
});

describe('extrato financeiro', () => {
  it('situação do título usa só o que o servidor calculou', () => {
    expect(chargeStatusLabel({ status: 'pago', daysLate: 0, dueToday: null })).toBe('Pago');
    expect(chargeStatusLabel({ status: 'aberto', daysLate: 0, dueToday: 950 })).toBe('A vencer');
    expect(chargeStatusLabel({ status: 'aberto', daysLate: 1, dueToday: 1000 })).toBe('Vencido há 1 dia');
    expect(chargeStatusLabel({ status: 'aberto', daysLate: 30, dueToday: 1030 })).toBe('Vencido há 30 dias');
    expect(chargeStatusLabel({ status: 'aberto', daysLate: 30, dueToday: 0 })).toBe('Sem saldo a pagar');
  });
  it('aba só com lançamentos', () => {
    const base = { finance: undefined } as unknown as HubData;
    expect(hasFinance(base)).toBe(false);
    expect(hasFinance({ ...base, finance: { state: 'sem_lancamentos' } })).toBe(false);
    expect(hasFinance({ ...base, finance: { state: 'indisponivel' } })).toBe(false);
  });
});

describe('Área do Estudante: requerimentos', () => {
  const base = { student: {}, modules: {}, history: {}, activities: {} } as never as import('./student-hub').HubData;
  it('aba só com tipo liberado ou protocolo existente; indisponível não mostra', async () => {
    const { hasRequests, lastStudentNote } = await import('./student-hub');
    expect(hasRequests(base)).toBe(false);
    expect(hasRequests({ ...base, requests: { unavailable: true } })).toBe(false);
    expect(hasRequests({ ...base, requests: { types: [], requests: [] } })).toBe(false);
    expect(hasRequests({ ...base, requests: { types: [{ code: 'x', label: 'X', slaDays: 2 }], requests: [] } })).toBe(true);
    expect(lastStudentNote({ events: [{ kind: 'status', noteStudent: 'Anexe o RG.' }, { kind: 'resposta_aluno', noteStudent: 'Entregue' }, { kind: 'status', noteStudent: null }] })).toBe('Anexe o RG.');
    expect(lastStudentNote({ events: [{ kind: 'aberto', noteStudent: null }] })).toBeNull();
  });
});
