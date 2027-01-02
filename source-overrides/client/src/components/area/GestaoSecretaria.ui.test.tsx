import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
const state = vi.hoisted(() => ({ rpc: [] as any[], level: 'gestao', empty: false, setupError: '', decl: false, freq: false, hist: false, tp: null as any, att: null as any, docs: [] as any[] }));
const TYPES = [{ code: 'declaracao_matricula', label: 'Declaração de matrícula', kind: 'atendimento', slaDays: 2, studentCanOpen: true, active: true },
  { code: 'trancamento', label: 'Trancamento de matrícula', kind: 'decisao', slaDays: 10, studentCanOpen: true, active: true }];
const ROWS = [{ id: 'r1', number: '2027/000001', student: 'Aluna Sintética Um', enrollmentCode: 'D001', course: 'Direito', type: 'trancamento', typeLabel: 'Trancamento de matrícula',
  status: 'em_analise', channel: 'area_estudante', openedAt: '2026-12-20T12:00:00Z', dueDate: '2000-01-05', closedAt: null, assignedTo: null, daysOverdue: 3 }];
const DETAIL = { ...ROWS[0], kind: 'decisao', description: 'Trancamento por mudança de cidade', slaDays: 10, assignedEmail: null,
  student: { id: 's1', name: 'Aluna Sintética Um', enrollmentCode: 'D001', academicStatus: 'active', course: 'Direito' },
  events: [{ kind: 'aberto', fromStatus: null, toStatus: 'aberto', noteInternal: null, noteStudent: null, actorKind: 'aluno', actor: null, createdAt: '2026-12-20T12:00:00Z' },
    { kind: 'status', fromStatus: 'aberto', toStatus: 'em_analise', noteInternal: 'Conferir débitos', noteStudent: null, actorKind: 'equipe', actor: 'operador@exemplo.edu.br', createdAt: '2026-12-21T12:00:00Z' }] };
const DOC = { id: 'doc1', code: 'ABCD-EFGH-JKLM', status: 'emitido', holderName: 'Aluna Sintética Um', enrollmentCode: 'D001', courseName: 'Direito', semester: 5,
  academicPeriod: '2027.1', purpose: null, signerName: 'Maria', signerRole: 'Secretária acadêmica', issuedAt: '2027-01-04T12:00:00Z', institution: 'IES', revokedAt: null, revokedReason: null };
const pdf = vi.hoisted(() => ({ calls: [] as any[] }));
vi.mock('@/lib/declaracao-pdf', () => ({ DECLARATION_TITLE: { declaracao_matricula: 'Declaração de matrícula', declaracao_frequencia: 'Declaração de frequência', historico_parcial: 'Histórico escolar parcial' },
  downloadDeclaration: vi.fn(async (d: any) => { pdf.calls.push(d); }) }));
vi.mock('@/lib/supabase', () => ({ supabase: {
  rpc: vi.fn(async (name: string, args: any) => {
    state.rpc.push([name, args]);
    if (name === 'vertice_gestao_sec_setup') return state.setupError ? { data: null, error: { message: state.setupError, code: '42501' } }
      : { data: { level: state.level, rulesVersion: 'sec-protocolo-v1', types: TYPES, staff: state.level === 'gestao' ? [] : null, team: [{ userId: 'u3', email: 'operador@exemplo.edu.br' }] }, error: null };
    if (name === 'vertice_gestao_sec_overview') return { data: state.empty ? { state: 'sem_protocolos', asOf: '2027-01-01' }
      : { state: 'ok', asOf: '2027-01-08', rulesVersion: 'sec-protocolo-v1', totals: { open: 1, overdue: 1, waitingStudent: 0, unassigned: 1, closed180: 4 },
        withinSlaPct: 75, avgDaysToClose: 3.5, byStatus: { em_analise: 1 }, byType: [{ code: 'trancamento', label: 'Trancamento de matrícula', total: 2, open: 1, overdue: 1 }] }, error: null };
    if (name === 'vertice_gestao_sec_requests') return { data: state.empty ? [] : ROWS, error: null };
    if (name === 'vertice_gestao_sec_request' && state.hist) return { data: { ...DETAIL, type: 'historico_parcial', typeLabel: 'Histórico escolar parcial', kind: 'atendimento' }, error: null };
    if (name === 'vertice_gestao_sec_transcript_preview') return { data: state.tp, error: null };
    if (name === 'vertice_gestao_sec_transcript_issue') { state.docs = [{ ...DOC, kind: 'historico_parcial' }]; return { data: DOC, error: null }; }
    if (name === 'vertice_gestao_sec_request' && state.freq) return { data: { ...DETAIL, type: 'declaracao_frequencia', typeLabel: 'Declaração de frequência ou vínculo', kind: 'atendimento' }, error: null };
    if (name === 'vertice_gestao_sec_attendance_preview') return { data: state.att, error: null };
    if (name === 'vertice_gestao_sec_attendance_declaration_issue') { state.docs = [{ ...DOC, kind: 'declaracao_frequencia' }]; return { data: DOC, error: null }; }
    if (name === 'vertice_gestao_sec_request') return { data: state.decl ? { ...DETAIL, type: 'declaracao_matricula', typeLabel: 'Declaração de matrícula', kind: 'atendimento' } : DETAIL, error: null };
    if (name === 'vertice_gestao_sec_declarations') return { data: state.docs, error: null };
    if (name === 'vertice_gestao_sec_declaration_issue') { state.docs = [{ ...DOC }]; return { data: DOC, error: null }; }
    if (name === 'vertice_gestao_sec_request_open') return { data: { id: 'r9', number: '2027/000009', dueDate: '2027-01-12', slaDays: 2 }, error: null };
    return { data: { ok: true }, error: null };
  }),
  from: () => { const q: any = { select: () => q, eq: () => q, order: () => q, limit: () => Promise.resolve({ data: [
    { id: 's1', full_name: 'Aluna Sintética Um', enrollment_code: 'D001' }, { id: 's2', full_name: 'Aluno Sintético Dois', enrollment_code: 'D002' }], error: null }) }; return q; },
} }));
import GestaoSecretaria from './GestaoSecretaria';

let el: HTMLDivElement, root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; Object.assign(state, { rpc: [], level: 'gestao', empty: false, setupError: '', decl: false, freq: false, hist: false, tp: null, att: null, docs: [] }); pdf.calls = []; localStorage.clear();
  el = document.createElement('div'); document.body.append(el); root = createRoot(el); });
afterEach(async () => { await act(async () => root.unmount()); el.remove(); });
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const click = async (text: string) => act(async () => { [...el.querySelectorAll('button')].find((b) => b.textContent?.startsWith(text))!.click(); });
const type = async (node: HTMLInputElement | HTMLTextAreaElement, v: string) => act(async () => {
  const proto = node instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(node, v); node.dispatchEvent(new Event('input', { bubbles: true })); });
const select = async (node: HTMLSelectElement, v: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(node, v); node.dispatchEvent(new Event('change', { bubbles: true })); });
const render = async () => { await act(async () => root.render(<GestaoSecretaria institutionId="ies"/>)); await flush(); await flush(); };

it('fila com prazo e responsável; detalhe com linha do tempo; indeferir exige mensagem ao aluno', async () => {
  await render();
  expect(el.textContent).toContain('Gestão da secretaria');
  const item = el.querySelector('.gs-lista')!;
  expect(item.textContent).toContain('2027/000001 · Trancamento de matrícula');
  expect(item.textContent).toMatch(/Atrasado há \d+ dias/);
  expect(item.textContent).toContain('Sem responsável');
  await click('2027/000001'); await flush();
  expect(el.textContent).toContain('Trancamento por mudança de cidade');
  expect(el.textContent).toContain('Conferir débitos');
  expect(el.textContent).not.toContain('Marcar como atendido'); // trancamento é decisão
  await click('Indeferir');
  await act(async () => { el.querySelector('form.gf-form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  expect(el.querySelector('[role=alert]')?.textContent).toContain('10 a 1.000');
  expect(state.rpc.some(([n]) => n === 'vertice_gestao_sec_request_transition')).toBe(false);
  await type(el.querySelector('form.gf-form textarea') as HTMLTextAreaElement, 'Prazo para trancamento encerrado no calendário.');
  await act(async () => { el.querySelector('form.gf-form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); }); await flush();
  expect(state.rpc.find(([n]) => n === 'vertice_gestao_sec_request_transition')![1]).toMatchObject({ p_request: 'r1', p_to: 'indeferido', p_note_student: 'Prazo para trancamento encerrado no calendário.' });
  await click('Deferir');
  expect(el.textContent).toContain('não altera a situação acadêmica');
});

it('indicadores; sem protocolos não vira zero; balcão registra com número e prazo', async () => {
  await render();
  await click('Indicadores');
  expect(el.textContent).toContain('75%');
  expect(el.textContent).toContain('feriados não são descontados');
  await click('Registrar no balcão'); await flush();
  await type(el.querySelector('input[placeholder="Digite ao menos 2 letras"]') as HTMLInputElement, 'dois');
  await click('Aluno Sintético Dois');
  await select(el.querySelector('form select') as HTMLSelectElement, 'declaracao_matricula');
  await type(el.querySelector('form textarea') as HTMLTextAreaElement, 'Declaração para estágio');
  await act(async () => { el.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); }); await flush();
  expect(state.rpc.find(([n]) => n === 'vertice_gestao_sec_request_open')![1]).toMatchObject({ p_student: 's2', p_type: 'declaracao_matricula' });
  expect(el.textContent).toContain('Protocolo 2027/000009 registrado. Prazo: 12/01/2027.');

  await act(async () => root.unmount()); root = createRoot(el); state.empty = true;
  await render(); await click('Indicadores');
  expect(el.textContent).toContain('Sem protocolos registrados');
});

it('consulta só lê: sem balcão, sem ações; sem permissão mostra o erro do banco', async () => {
  state.level = 'consulta';
  await render();
  expect(el.textContent).not.toContain('Registrar no balcão');
  expect(el.textContent).not.toContain('Tipos e prazos');
  await click('2027/000001'); await flush();
  expect(el.textContent).not.toContain('Indeferir');
  expect(el.textContent).not.toContain('Anotar');
  await act(async () => root.unmount()); root = createRoot(el); state.setupError = 'Sem permissão na Secretaria acadêmica desta instituição.';
  await render();
  expect(el.querySelector('[role=alert]')?.textContent).toContain('Sem permissão na Secretaria acadêmica');
});

it('declaração de matrícula: emite pelo protocolo com período, signatário e conferência; depois baixa o PDF', async () => {
  state.decl = true;
  await render();
  await click('2027/000001'); await flush();
  await click('Emitir declaração de matrícula');
  const form = el.querySelector('form.gf-form') as HTMLFormElement;
  expect(form.textContent).toContain('matrícula D001');
  const inputs = [...form.querySelectorAll('input:not([type=checkbox])')] as HTMLInputElement[];
  expect(inputs[0].value).toMatch(/^\d{4}\.[12]$/);
  await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  expect(el.querySelector('[role=alert]')?.textContent).toContain('signatário');
  await type(inputs[0], '2027.1'); await type(inputs[2], 'Maria'); await type(inputs[3], 'Secretária acadêmica');
  await act(async () => { (form.querySelector('input[type=checkbox]') as HTMLInputElement).click(); });
  await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); }); await flush(); await flush();
  expect(state.rpc.find(([n]) => n === 'vertice_gestao_sec_declaration_issue')![1]).toMatchObject({ p_request: 'r1', p_academic_period: '2027.1',
    p_signer_name: 'Maria', p_signer_role: 'Secretária acadêmica', p_official_checked: true, p_purpose: null });
  expect(el.textContent).toContain('Código ABCD-EFGH-JKLM');
  expect(JSON.parse(localStorage.getItem('vx-sec-signer')!)).toEqual({ signer: 'Maria', role: 'Secretária acadêmica' });
  await click('Baixar PDF');
  expect(pdf.calls[0].code).toBe('ABCD-EFGH-JKLM');
  expect(el.textContent).toContain('Revogar');
});

it('declaração de frequência: prévia do resumo; sem resumo completo exige atestação e não envia percentual', async () => {
  state.freq = true; state.att = { state: 'sem_dados', semester: '2027/1' };
  await render();
  await click('2027/000001'); await flush();
  await click('Emitir declaração de frequência'); await flush();
  const form = el.querySelector('form.gf-form') as HTMLFormElement;
  expect(form.textContent).toContain('Não há resumo de frequência importado para 2027/1');
  expect(state.rpc.some(([n]) => n === 'vertice_gestao_sec_attendance_preview')).toBe(true);
  const inputs = [...form.querySelectorAll('input:not([type=checkbox])')] as HTMLInputElement[];
  await type(inputs[0], '2027.1'); await type(inputs[2], 'Maria'); await type(inputs[3], 'Secretária acadêmica');
  const boxes = () => [...form.querySelectorAll('input[type=checkbox]')] as HTMLInputElement[];
  await act(async () => { boxes().at(-1)!.click(); }); // conferência no sistema oficial
  await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  expect(el.querySelector('[role=alert]')?.textContent).toContain('atestação');
  await act(async () => { boxes()[0].click(); }); // atestação
  await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); }); await flush(); await flush();
  expect(state.rpc.find(([n]) => n === 'vertice_gestao_sec_attendance_declaration_issue')![1]).toMatchObject({ p_request: 'r1', p_academic_period: '2027.1',
    p_attest: true, p_official_checked: true });
  expect(state.rpc.some(([n]) => n === 'vertice_gestao_sec_declaration_issue')).toBe(false);
  expect(el.textContent).toContain('Código ABCD-EFGH-JKLM');
});

it('histórico parcial: prévia do histórico importado, sem período; emite pela RPC própria; sem histórico não envia', async () => {
  state.hist = true; state.tp = { state: 'sem_historico' };
  await render();
  await click('2027/000001'); await flush();
  await click('Emitir histórico escolar parcial'); await flush();
  let form = el.querySelector('form.gf-form') as HTMLFormElement;
  expect(form.textContent).toContain('Não há histórico importado');
  expect(form.textContent).not.toContain('Período letivo');
  let inputs = [...form.querySelectorAll('input:not([type=checkbox])')] as HTMLInputElement[];
  await type(inputs[1], 'Maria'); await type(inputs[2], 'Secretária acadêmica');
  await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  expect(el.querySelector('[role=alert]')?.textContent).toContain('Não há histórico importado');
  expect(state.rpc.some(([n]) => n === 'vertice_gestao_sec_transcript_issue')).toBe(false);

  await click('Voltar');
  state.tp = { state: 'ok', importedAt: '2026-12-20T12:00:00Z', disciplines: 4, matrixLabel: 'Matriz 2024', declaredCompletedHours: 1200 };
  await click('Emitir histórico escolar parcial'); await flush();
  form = el.querySelector('form.gf-form') as HTMLFormElement;
  expect(form.textContent).toContain('histórico importado em 20/12/2026: 4 registro(s)');
  inputs = [...form.querySelectorAll('input:not([type=checkbox])')] as HTMLInputElement[];
  await type(inputs[0], 'transferência'); await type(inputs[1], 'Maria'); await type(inputs[2], 'Secretária acadêmica');
  await act(async () => { (form.querySelector('input[type=checkbox]') as HTMLInputElement).click(); });
  await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); }); await flush(); await flush();
  expect(state.rpc.find(([n]) => n === 'vertice_gestao_sec_transcript_issue')![1]).toEqual({ p_institution: 'ies', p_request: 'r1', p_purpose: 'transferência',
    p_signer_name: 'Maria', p_signer_role: 'Secretária acadêmica', p_official_checked: true });
  expect(el.textContent).toContain('Histórico escolar parcial ABCD-EFGH-JKLM');
  expect(el.textContent).toContain('Histórico parcial emitido. Código ABCD-EFGH-JKLM');
  expect(el.textContent).not.toContain('Declaração emitida');
});
