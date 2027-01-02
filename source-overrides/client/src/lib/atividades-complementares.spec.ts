import { beforeEach, describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('./supabase', () => ({ supabase: { rpc: state.rpc, from: state.from } }));
import { approveAcSubmission, decideAcSubmission, type AcSubmission } from './atividades-complementares';

const sub = { id: 's1', institution_id: 'i1', student_id: 'a1', rule_id: 'r1', category_id: 'c1', documentary_minutes: 600, teaching_activity_id: null } as unknown as AcSubmission;

describe('Atividades Complementares: decisão pelo servidor', () => {
  beforeEach(() => { state.rpc.mockReset(); state.from.mockReset(); });
  it('deferir chama vertice_ac_decide e não grava decisão nem lançamento pelo navegador', async () => {
    state.rpc.mockResolvedValue({ data: { decisionId: 'd1', decision: 'partially_approved', status: 'credited', convertedMinutes: 300, awardedMinutes: 240, capped: true, limits: ['item'] }, error: null });
    await expect(approveAcSubmission(sub)).resolves.toEqual({ awarded: 240, capped: true, limits: ['item'], status: 'credited' });
    expect(state.rpc).toHaveBeenCalledWith('vertice_ac_decide', { p_institution: 'i1', p_submission: 's1', p_decision: 'approved', p_reason: null });
    expect(state.from).not.toHaveBeenCalled();
  });
  it('indeferir envia a justificativa e traduz as recusas do servidor', async () => {
    state.rpc.mockResolvedValue({ data: { status: 'denied' }, error: null });
    await decideAcSubmission(sub, 'denied', '  Certificado sem carga horária.  ');
    expect(state.rpc).toHaveBeenLastCalledWith('vertice_ac_decide', expect.objectContaining({ p_decision: 'denied', p_reason: 'Certificado sem carga horária.' }));
    state.rpc.mockResolvedValue({ data: null, error: { message: 'sem_permissao' } });
    await expect(decideAcSubmission(sub, 'denied', 'x')).rejects.toThrow('Só o gestor da instituição ou a coordenação do curso');
    state.rpc.mockResolvedValue({ data: null, error: { message: 'revisao_manual: carga documental nao comprovada' } });
    await expect(approveAcSubmission(sub)).rejects.toThrow('Revisão manual necessária');
  });
  it('atividade de ensino não é decidida por aqui', async () => {
    await expect(approveAcSubmission({ ...sub, teaching_activity_id: 't1' } as AcSubmission)).rejects.toThrow('Atividades de Ensino');
    expect(state.rpc).not.toHaveBeenCalled();
  });
});
