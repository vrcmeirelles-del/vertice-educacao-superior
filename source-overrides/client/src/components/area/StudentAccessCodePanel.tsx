// Emissão de código de acesso à Área do Estudante (alternativa ao link por e-mail).
// Quem emite: gestão ou coordenação do curso do aluno; o servidor confere o perfil, a situação do aluno
// e o limite diário. O código aparece uma única vez nesta tela para ser entregue pessoalmente.
import { useState } from 'react';
import { supabase } from '@/lib/supabase';

export interface AccessCodeStudent { id: string; enrollment_code: string; full_name: string; academic_status: string }
interface Issued { code: string; expiresAt: string; studentName: string; enrollment: string; revokedPrevious: number }

export default function StudentAccessCodePanel({ institutionId, students }: { institutionId: string; students: AccessCodeStudent[] }) {
  const [query, setQuery] = useState('');
  const [note, setNote] = useState('');
  const [issued, setIssued] = useState<Issued | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const q = query.trim().toLowerCase();
  const matches = q.length < 3 ? [] : students.filter((s) => s.enrollment_code.toLowerCase().includes(q) || s.full_name.toLowerCase().includes(q)).slice(0, 8);

  async function issue(s: AccessCodeStudent) {
    if (busy) return;
    setBusy(s.id); setError(''); setIssued(null);
    const { data, error: err } = await supabase.rpc('vertice_student_access_code_issue', { p_institution: institutionId, p_student: s.id, p_note: note.trim() || null });
    setBusy(null);
    if (err) { setError(err.message || 'Não foi possível emitir o código.'); return; }
    setIssued(data as Issued); setNote('');
  }

  return <div className="alumni-section" style={{ marginBottom: '1rem' }}>
    <h3 className="alumni-section-title">Código de acesso à Área do Estudante</h3>
    <p style={{ fontSize: '.8rem' }}>Para o aluno que não recebe o link por e-mail. O código vale uma vez, por 48 horas, e só com a matrícula do aluno.
      Emitir outro código cancela o anterior. Cada emissão fica registrada com quem emitiu e quando.</p>
    <label style={{ fontSize: '.8rem', fontWeight: 600 }}>Buscar aluno por matrícula ou nome
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="mínimo de 3 caracteres" aria-label="Buscar aluno"
        style={{ display: 'block', width: '100%', padding: '.5rem .75rem', border: '1px solid var(--vx-border,#e2e8f0)', borderRadius: 6, marginTop: 4 }} /></label>
    <label style={{ fontSize: '.8rem', fontWeight: 600, display: 'block', marginTop: 8 }}>Observação (opcional)
      <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="ex.: atendimento presencial na secretaria"
        style={{ display: 'block', width: '100%', padding: '.5rem .75rem', border: '1px solid var(--vx-border,#e2e8f0)', borderRadius: 6, marginTop: 4 }} /></label>
    {matches.length > 0 && <ul style={{ listStyle: 'none', padding: 0, marginTop: 8 }}>
      {matches.map((s) => <li key={s.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: '1px solid #f1f5f9' }}>
        <span>{s.full_name} · {s.enrollment_code}{s.academic_status !== 'active' ? ' · inativo' : ''}</span>
        <button type="button" disabled={!!busy || s.academic_status !== 'active'} onClick={() => issue(s)}
          style={{ padding: '.35rem .75rem', borderRadius: 6, border: '1px solid var(--vx-border,#e2e8f0)', cursor: 'pointer' }}>
          {busy === s.id ? 'Emitindo…' : 'Gerar código'}</button>
      </li>)}
    </ul>}
    {q.length >= 3 && matches.length === 0 && <p style={{ fontSize: '.8rem' }}>Nenhum aluno encontrado na base importada.</p>}
    {error && <p role="alert" style={{ color: '#b91c1c', fontSize: '.85rem' }}>{error}</p>}
    {issued && <div role="status" style={{ marginTop: 10, padding: '12px 16px', background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 8 }}>
      <p style={{ margin: 0 }}>Código para <strong>{issued.studentName}</strong> (matrícula {issued.enrollment}):</p>
      <p style={{ fontSize: '1.6rem', fontFamily: 'monospace', letterSpacing: 3, margin: '6px 0' }}>{issued.code}</p>
      <p style={{ fontSize: '.78rem', margin: 0 }}>Válido até {new Date(issued.expiresAt).toLocaleString('pt-BR')}. Entregue pessoalmente; ele não volta a aparecer.
        O aluno entra em {window.location.origin}/acesso-estudante?ies={institutionId}, na opção "Tenho um código da coordenação".
        {issued.revokedPrevious > 0 ? ' O código anterior deste aluno foi cancelado.' : ''}</p>
    </div>}
  </div>;
}
