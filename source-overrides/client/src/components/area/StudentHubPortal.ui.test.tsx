import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
const state = vi.hoisted(() => ({ calls: [] as any[], fail: '' as string, rpc: [] as any[] }));
const hub = {
  student: { full_name: 'Aluna Sintética', enrollment_code: 'M1', course_name: 'Direito', current_semester: 5, enrollment_date: '2024-02-01' },
  modules: { ac: true, estagio: false, trilha: true, conecta: true },
  history: {
    transcript: { courseName: 'Direito', matrixLabel: 'Direito 2024', entrySemester: '2024/1', entryMode: 'Vestibular', declaredCompletedHours: null,
      enrollmentSemesters: 6, overallAverage: 7.5, failureCount: 0, importedAt: '2026-12-01T10:00:00Z' },
    entries: [{ period: 1, semester: '2024/1', code: 'D1', name: 'TEORIA DO ESTADO', hours: 60, grade: 8.5, absences: 2, situation: 'AD', matchStatus: 'automatico', componentCode: 'D1' }],
    components: [{ code: 'D1', name: 'Teoria do Estado', period: 1, kind: 'obrigatoria', hoursTotal: 60, repeatable: false, prerequisites: [] },
      { code: 'D2', name: 'Direito Constitucional I', period: 2, kind: 'obrigatoria', hoursTotal: 60, repeatable: false, prerequisites: [{ rawText: 'Teoria do Estado', prerequisiteCode: 'D1' }] }],
  },
  activities: { ac: { credited_minutes: 600, required_minutes: 12000, pending: 1, submissions: [{ title: 'Seminário', status: 'credited', created_at: '2026-10-05T12:00:00Z', documentary_minutes: 240 }] },
    internships: [], extension: [{ title: 'Projeto Cidadania', semester: '2026/2' }] },
};
vi.mock('@/lib/supabase', () => ({ supabase: {
  functions: { invoke: vi.fn(async (_n: string, { body }: any) => {
    state.calls.push(body);
    if (state.fail) return { error: { context: new Response(JSON.stringify({ error: state.fail }), { status: 401 }) }, data: null };
    if (body.action === 'code_redeem' || body.action === 'redeem') return { error: null, data: { session: 'c'.repeat(64), expires_at: new Date(Date.now() + 8 * 3600000).toISOString(), data: hub } };
    if (body.action === 'hub' || body.action === 'request_open' || body.action === 'request_action') return { error: null, data: { data: hub } };
    return { error: null, data: { ok: true } };
  }) },
  rpc: vi.fn(async (name: string, args: any) => { state.rpc.push([name, args]); return { data: { code: 'ABCD-2345', expiresAt: '2027-01-03T12:00:00Z', studentName: 'Aluna Sintética', enrollment: 'M1', revokedPrevious: 1 }, error: null }; }),
} }));
import StudentHubPortal from './StudentHubPortal';
import StudentAccessCodePanel from './StudentAccessCodePanel';

let el: HTMLDivElement, root: Root;
beforeEach(() => { (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true; state.calls = []; state.rpc = []; state.fail = ''; sessionStorage.clear();
  window.history.replaceState(null, '', '/acesso-estudante?ies=ies-a'); el = document.createElement('div'); document.body.append(el); root = createRoot(el); });
afterEach(async () => { await act(async () => root.unmount()); el.remove(); });
const fill = (name: string, v: string) => { (el.querySelector(`input[name=${name}]`) as HTMLInputElement).value = v; };
const submit = async () => act(async () => { el.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
const click = async (text: string) => act(async () => { [...el.querySelectorAll('button')].find((b) => b.textContent === text)!.click(); });

it('oferece link por e-mail e código da coordenação; o e-mail pede matrícula, CPF e endereço para o link', async () => {
  await act(async () => root.render(<StudentHubPortal institutionId="ies-a" institutionName="IES sintética" token={null} />));
  expect(el.textContent).toContain('Área do Estudante');
  expect(el.querySelector('input[name=cpf]')?.hasAttribute('required')).toBe(true);
  fill('enrollment_code', 'M1'); fill('cpf', '12345678909'); fill('email', 'a@b.test');
  await submit();
  expect(state.calls[0]).toMatchObject({ action: 'request', module: 'hub', institution_id: 'ies-a', enrollment_code: 'M1' });
  expect(el.textContent).toContain('Confira seu e-mail');
});

it('código da coordenação: valida o formato, abre a área e compartilha a sessão com os módulos', async () => {
  await act(async () => root.render(<StudentHubPortal institutionId="ies-a" institutionName="IES sintética" token={null} />));
  await click('Tenho um código da coordenação');
  fill('enrollment_code', 'M1'); fill('code', 'abcd-0000');
  await submit();
  expect(state.calls).toHaveLength(0);
  expect(el.textContent).toContain('8 letras e números');
  fill('code', 'abcd-2345');
  await submit();
  expect(state.calls[0]).toEqual({ action: 'code_redeem', institution_id: 'ies-a', enrollment_code: 'M1', code: 'ABCD2345' });
  expect(el.textContent).toContain('Aluna Sintética');
  for (const k of ['vx-student-session', 'vx-student-trail-session']) expect(JSON.parse(sessionStorage.getItem(k)!).ies).toBe('ies-a');
  const links = [...el.querySelectorAll('a')].map((a) => a.getAttribute('href'));
  expect(links).toContain('/acesso-estudante?ies=ies-a&mod=ac');
  expect(links).toContain('/acesso-estudante?ies=ies-a&mod=trilha');
  expect(links.some((h) => h?.includes('mod=estagio'))).toBe(false);
});

it('código recusado mostra erro genérico', async () => {
  state.fail = 'code_invalid';
  await act(async () => root.render(<StudentHubPortal institutionId="ies-a" institutionName="IES sintética" token={null} />));
  await click('Tenho um código da coordenação');
  fill('enrollment_code', 'M1'); fill('code', 'ABCD2345');
  await submit();
  expect(el.textContent).toContain('Matrícula ou código não conferem');
});

it('histórico e trajetória: espelho com aviso de não oficial, o que falta cursar e atividades', async () => {
  await act(async () => root.render(<StudentHubPortal institutionId="ies-a" institutionName="IES sintética" token={'d'.repeat(64)} />));
  expect(state.calls[0]).toMatchObject({ action: 'redeem', module: 'hub' });
  expect(window.location.search).toBe('?ies=ies-a');
  await click('Meu histórico');
  expect(el.textContent).toContain('TEORIA DO ESTADO');
  expect(el.textContent).toContain('Não substitui o histórico oficial');
  expect(el.textContent).toContain('Aprovado');
  await click('Minha trajetória');
  expect(el.textContent).toContain('50% da matriz');
  expect(el.textContent).toContain('Direito Constitucional I');
  expect(el.textContent).toContain('Seminário');
  expect(el.textContent).toContain('Projeto Cidadania');
});

it('sem histórico importado, a área avisa e não mostra percentual', async () => {
  const saved = hub.history; (hub as any).history = { transcript: null };
  try {
    sessionStorage.setItem('vx-student-session', JSON.stringify({ key: 'c'.repeat(64), ies: 'ies-a', exp: new Date(Date.now() + 3600000).toISOString() }));
    await act(async () => root.render(<StudentHubPortal institutionId="ies-a" institutionName="IES sintética" token={null} />));
    expect(state.calls[0]).toMatchObject({ action: 'hub' });
    expect(el.textContent).toContain('ainda não importou o seu histórico');
    expect(el.textContent).not.toContain('Integralização');
  } finally { (hub as any).history = saved; }
});

it('sem mensalidades lançadas, não há aba nem resumo financeiro', async () => {
  (hub as any).finance = { state: 'sem_lancamentos', asOf: '2027-01-01' };
  try {
    await act(async () => root.render(<StudentHubPortal institutionId="ies-a" institutionName="IES sintética" token={'d'.repeat(64)} />));
    expect(el.textContent).not.toContain('Meu financeiro');
    expect(el.querySelector('[aria-label="Resumo financeiro"]')).toBeNull();
  } finally { delete (hub as any).finance; }
});

it('extrato financeiro: resumo no início, títulos, pagamentos e regras do plano', async () => {
  (hub as any).finance = { state: 'ok', asOf: '2026-12-10', rulesVersion: 'fin-aluno-extrato-v1',
    summary: { openToday: 1030, overdueToday: 1030, overdueCount: 1, paidTotal: 950, next: { dueDate: '2027-01-10', description: 'Parcela 4/6', amountUntilDue: 950 } },
    plans: [{ name: 'Direito 2027.1', referencePeriod: '2027.1', lateFeePct: 2, interestMonthPct: 1, punctualityPct: 5 }],
    charges: [
      { description: 'Mensalidade 2027.1 · parcela 1/6', dueDate: '2026-10-10', gross: 1000, discount: 0, net: 1000, punctuality: 50, status: 'pago', settledOn: '2026-10-10', paid: 950, dueToday: null, daysLate: 0, payments: [{ paidOn: '2026-10-10', amount: 950, method: 'pix' }] },
      { description: 'Mensalidade 2027.1 · parcela 2/6', dueDate: '2026-11-10', gross: 1000, discount: 0, net: 1000, punctuality: 50, status: 'aberto', settledOn: null, paid: 0, dueToday: 1030, daysLate: 30, payments: [] }] };
  try {
    await act(async () => root.render(<StudentHubPortal institutionId="ies-a" institutionName="IES sintética" token={'d'.repeat(64)} />));
    const resumo = el.querySelector('[aria-label="Resumo financeiro"]')!;
    expect(resumo.textContent).toContain('1 mensalidade(s) vencida(s)');
    expect(resumo.textContent).toContain('10/01/2027');
    await click('Meu financeiro');
    const f = el.querySelector('[aria-label="Meu financeiro"]')!;
    expect(f.textContent).toContain('Vencido há 30 dias');
    expect(f.textContent).toContain('Pago');
    expect(f.textContent).toContain('Pix');
    expect(f.textContent).toContain('multa de 2%');
    expect(f.textContent).toContain('juros de 1% ao mês');
    expect(f.textContent).toContain('Procure o financeiro da instituição');
  } finally { delete (hub as any).finance; }
});

it('requerimentos: abre pelo portal, mostra a orientação da secretaria e responde a pendência', async () => {
  const reqs = { rulesVersion: 'sec-protocolo-v1', types: [{ code: 'declaracao_matricula', label: 'Declaração de matrícula', slaDays: 2 }],
    requests: [{ id: 'q1', number: '2027/000003', typeLabel: 'Trancamento de matrícula', description: 'Mudança de cidade', status: 'pendente_aluno',
      openedAt: '2027-01-04T12:00:00Z', dueDate: '2027-01-18', closedAt: null,
      events: [{ kind: 'aberto', toStatus: 'aberto', noteStudent: null, createdAt: '2027-01-04T12:00:00Z' },
        { kind: 'status', toStatus: 'pendente_aluno', noteStudent: 'Anexe o comprovante de residência.', createdAt: '2027-01-05T12:00:00Z' }] }] };
  (hub as any).requests = reqs;
  try {
    await act(async () => root.render(<StudentHubPortal institutionId="ies-a" institutionName="IES sintética" token={'d'.repeat(64)} />));
    await click('Requerimentos');
    const sec = el.querySelector('[aria-label="Requerimentos"]')!;
    expect(sec.textContent).toContain('Aguardando você');
    expect(sec.textContent).toContain('Anexe o comprovante de residência.');
    const setVal = (n: HTMLSelectElement | HTMLTextAreaElement, v: string) => { const proto = n instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLTextAreaElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(n, v); n.dispatchEvent(new Event(n instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); };
    await act(async () => { setVal(sec.querySelector('select')!, 'declaracao_matricula'); });
    expect(sec.textContent).toContain('até 2 dia(s) útil(eis)');
    await act(async () => { setVal(sec.querySelector('textarea')!, 'Declaração para o estágio no TJ'); });
    await act(async () => { sec.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(state.calls.at(-1)).toMatchObject({ action: 'request_open', type: 'declaracao_matricula', description: 'Declaração para o estágio no TJ', module: 'hub' });
    await click('Responder pendência');
    const forms = el.querySelectorAll('[aria-label="Requerimentos"] form');
    await act(async () => { setVal(forms[1].querySelector('textarea')!, 'Comprovante entregue'); });
    await act(async () => { forms[1].dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(state.calls.at(-1)).toMatchObject({ action: 'request_action', request: 'q1', operation: 'responder', text: 'Comprovante entregue' });
    // Erro conhecido vira mensagem clara.
    state.fail = 'request_limit';
    await act(async () => { setVal(el.querySelector('[aria-label="Requerimentos"] select')!, 'declaracao_matricula'); setVal(el.querySelector('[aria-label="Requerimentos"] textarea')!, 'Outro pedido de teste'); });
    await act(async () => { el.querySelector('[aria-label="Requerimentos"] form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
    expect(el.querySelector('[role=alert]')?.textContent).toContain('Limite de 5 requerimentos');
  } finally { delete (hub as any).requests; state.fail = ''; }
});

it('requerimento atendido com declaração: baixa o PDF; revogada avisa', async () => {
  const doc = { code: 'ABCD-EFGH-JKLM', status: 'emitido', holderName: 'Aluna Sintética', enrollmentCode: 'M1', courseName: 'Direito', semester: 5, academicPeriod: '2027.1',
    purpose: null, signerName: 'Maria', signerRole: 'Secretária', issuedAt: '2027-01-04T12:00:00Z', institution: 'IES sintética' };
  (hub as any).requests = { types: [], requests: [{ id: 'q2', number: '2027/000004', typeLabel: 'Declaração de matrícula', description: 'Para estágio', status: 'atendido',
    openedAt: '2027-01-04T12:00:00Z', dueDate: '2027-01-06', closedAt: '2027-01-04T15:00:00Z', events: [], document: doc }] };
  try {
    await act(async () => root.render(<StudentHubPortal institutionId="ies-a" institutionName="IES sintética" token={'d'.repeat(64)} />));
    await click('Requerimentos');
    expect(el.textContent).toContain('Código ABCD-EFGH-JKLM');
    expect([...el.querySelectorAll('button')].some((b) => b.textContent === 'Baixar declaração (PDF)')).toBe(true);
    await act(async () => root.unmount()); root = createRoot(el);
    (hub as any).requests.requests[0].document = { ...doc, status: 'revogado' };
    await act(async () => root.render(<StudentHubPortal institutionId="ies-a" institutionName="IES sintética" token={'d'.repeat(64)} />));
    await click('Requerimentos');
    expect(el.textContent).toContain('foi revogada pela instituição');
  } finally { delete (hub as any).requests; }
});

it('sem tipos liberados e sem protocolos, não há aba de requerimentos', async () => {
  (hub as any).requests = { types: [], requests: [] };
  try {
    await act(async () => root.render(<StudentHubPortal institutionId="ies-a" institutionName="IES sintética" token={'d'.repeat(64)} />));
    expect([...el.querySelectorAll('[role=tab]')].map((b) => b.textContent)).not.toContain('Requerimentos');
  } finally { delete (hub as any).requests; }
});

it('coordenação: busca o aluno, emite o código pela RPC e mostra uma única vez', async () => {
  await act(async () => root.render(<StudentAccessCodePanel institutionId="ies-a" students={[
    { id: 's1', enrollment_code: 'M1', full_name: 'Aluna Sintética', academic_status: 'active' },
    { id: 's2', enrollment_code: 'M2', full_name: 'Aluno Formado', academic_status: 'graduated' }]} />));
  const search = el.querySelector('input[aria-label="Buscar aluno"]') as HTMLInputElement;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => { setter.call(search, 'alun'); search.dispatchEvent(new Event('input', { bubbles: true })); });
  const buttons = [...el.querySelectorAll('button')];
  expect(buttons).toHaveLength(2);
  expect(buttons[1].disabled).toBe(true);
  await act(async () => { buttons[0].click(); });
  expect(state.rpc[0]).toEqual(['vertice_student_access_code_issue', { p_institution: 'ies-a', p_student: 's1', p_note: null }]);
  expect(el.textContent).toContain('ABCD-2345');
  expect(el.textContent).toContain('código anterior deste aluno foi cancelado');
});
