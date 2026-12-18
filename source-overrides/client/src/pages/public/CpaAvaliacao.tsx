// CpaAvaliacao.tsx — Portal público de resposta CPA
import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import CpaUnitopInicio from './CpaUnitopInicio';
import CpaUnitopHomologacao from './CpaUnitopHomologacao';

const box: React.CSSProperties = { padding: 16, borderRadius: 10, background: '#fff', border: '1px solid #e2e8f0' };
const btn: React.CSSProperties = { padding: '10px 20px', borderRadius: 8, border: 'none', fontWeight: 700, cursor: 'pointer', fontSize: '.9rem' };

interface Question { id: string; stable_code: string; sort_order: number; question_text: string; question_type: string; scale_config: any; required: boolean; sinaes_axis?: string; sinaes_dimension?: string; }
interface TeacherTarget { id:string; turma:string; periodo:string; disciplina:string; docente:string; completed:boolean; }
interface Campaign { id: string; title: string; target_audience: string; status: string; opens_at: string; closes_at: string; instrument_id: string; institution_id: string; }

export default function CpaAvaliacao() {
  const params = new URLSearchParams(window.location.search);
  if (params.get('instituicao')?.toLowerCase()==='unitop' && params.get('modo')==='homologacao' && !params.has('campanha')) return <CpaUnitopHomologacao />;
  if (!params.has('campanha') && params.get('instituicao')?.toLowerCase() === 'unitop') return <CpaUnitopInicio />;
  return <CpaQuestionario />;
}

function CpaQuestionario() {
  const params = new URLSearchParams(window.location.search);
  const campaignId = params.get('campanha') || '';

  const [accessMode, setAccessMode] = useState<'student' | 'person' | 'legacy' | 'anonymous' | null>(null);
  const [identifierType,setIdentifierType] = useState<'employee_id'|'cpf'|'invite_code'|'email'>('employee_id');
  const [accessTitle, setAccessTitle] = useState('');
  const [publicRevision,setPublicRevision] = useState('');
  const [teacherTargets,setTeacherTargets] = useState<TeacherTarget[] | null>(null);
  const [teacherTurma,setTeacherTurma] = useState('');
  const [teacherTarget,setTeacherTarget] = useState<TeacherTarget | null>(null);
  const [enrollment, setEnrollment] = useState('');
  const [course, setCourse] = useState('');
  const [courseOptions, setCourseOptions] = useState<string[]>([]);
  const [cpaSession, setCpaSession] = useState('');
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [instName, setInstName] = useState('');
  const [answers, setAnswers] = useState<Record<string, { value: string; text: string; is_na: boolean; is_dk: boolean }>>({});
  const [page, setPage] = useState(0);
  const [submitted, setSubmitted] = useState(false);
  const [acEnabled,setAcEnabled] = useState(false);
  const [declarationEmail,setDeclarationEmail] = useState('');
  const [confirmDeclarationEmail,setConfirmDeclarationEmail] = useState('');
  const [acStatus,setAcStatus] = useState('');
  const [acMail,setAcMail] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const QUESTIONS_PER_PAGE = 5;

  useEffect(() => {
    if (!campaignId) { setError('Link inválido.'); setLoading(false); return; }
    (async () => {
      // O modo é determinado no servidor, nunca por parâmetros controlados pelo visitante.
      try {
        const intro = await supabase.functions.invoke('vertice-student-portal', { body: { action: 'cpa_info', campaign_id: campaignId } });
        if (intro.error || !intro.data?.ok) throw new Error('unavailable');
        if (intro.data.mode === 'student') {
          if (!Array.isArray(intro.data.courses) || !intro.data.courses.length ||
              !intro.data.courses.every((value: unknown) => typeof value === 'string' && value.length > 0 && value.length <= 120)) throw new Error('unavailable');
          setCourseOptions(intro.data.courses); setAccessMode('student'); setAcEnabled(intro.data.ac_enabled === true);
          setAccessTitle(intro.data.title || 'Autoavaliação institucional'); setLoading(false); return;
        }
        if (intro.data.mode === 'person') {
          if (!['employee_id','cpf','invite_code','email'].includes(intro.data.identifier_type)) throw new Error('unavailable');
          setIdentifierType(intro.data.identifier_type); setAccessMode('person');
          setAccessTitle(intro.data.title || 'Autoavaliação institucional'); setLoading(false); return;
        }
        if (intro.data.mode === 'anonymous') {
          if (!intro.data.campaign || !Array.isArray(intro.data.questions) || !intro.data.questions.length || typeof intro.data.revision !== 'string') throw new Error('unavailable');
          setAccessMode('anonymous'); setCampaign(intro.data.campaign); setQuestions(intro.data.questions);
          setInstName(intro.data.institution_name || 'UNITOP'); setPublicRevision(intro.data.revision); setLoading(false); return;
        }
        if (intro.data.mode !== 'legacy') throw new Error('unavailable');
        setAccessMode('legacy');
      } catch {
        setError('Esta avaliação não está disponível no momento. Consulte a CPA.'); setLoading(false); return;
      }
      const { data: camp } = await supabase.from('vertice_cpa_campaigns').select('*').eq('id', campaignId).single();
      if (!camp || camp.status !== 'ativa') { setError('Esta avaliação não está ativa no momento.'); setLoading(false); return; }
      const now = new Date();
      if (new Date(camp.closes_at) < now) { setError('O período de coleta desta avaliação já encerrou.'); setLoading(false); return; }
      if (new Date(camp.opens_at) > now) { setError(`Esta avaliação abre em ${new Date(camp.opens_at).toLocaleDateString('pt-BR')}.`); setLoading(false); return; }
      setCampaign(camp as Campaign);

      const { data: inst } = await supabase.from('vertice_institutions').select('name').eq('id', camp.institution_id).single();
      if (inst) setInstName(inst.name);

      const { data: qs, error: questionsError } = await supabase.from('vertice_cpa_questions').select('*').eq('instrument_id', camp.instrument_id).order('sort_order');
      if (questionsError || !qs?.length) {
        setCampaign(null); setError('Não foi possível carregar as perguntas desta avaliação. Entre em contato com a CPA.'); setLoading(false); return;
      }
      setQuestions(qs as Question[]);
      setLoading(false);
    })();
  }, [campaignId]);

  const validateStudent = async () => {
    if (saving || !enrollment.trim() || (accessMode === 'student' && !courseOptions.includes(course))) {
      setError(accessMode === 'student' ? 'Informe sua matrícula e selecione seu curso.' : 'Informe seu identificador de elegibilidade.'); return;
    }
    setSaving(true); setError('');
    try {
      const { data, error: validationError } = await supabase.functions.invoke('vertice-student-portal', {
        body: { action: 'cpa_login', campaign_id: campaignId, enrollment_code: enrollment.trim(), ...(accessMode === 'student' ? { course } : {}) }
      });
      if (validationError || !data?.ok || !data.session || !data.campaign || !data.questions?.length) {
        setError('Não foi possível validar seu acesso. Confira seus dados ou consulte a CPA, inclusive se já respondeu.'); return;
      }
      setCpaSession(data.session); setCampaign(data.campaign); setQuestions(data.questions); setAcEnabled(data.ac_enabled === true);
      setInstName(data.institution_name || ''); setPage(0);
      if(Array.isArray(data.teacher_targets)){setTeacherTargets(data.teacher_targets);const turmaList=[...new Set<string>(data.teacher_targets.map((t:TeacherTarget)=>t.turma))];setTeacherTurma(turmaList.length===1?turmaList[0]:'');}
    } catch {
      setError('Não foi possível validar seu acesso. Tente novamente mais tarde ou consulte a CPA.');
    } finally {
      // Não persistir matrícula, curso ou sessão no navegador.
      setCourse(''); setEnrollment(''); setSaving(false);
    }
  };

  const totalPages = Math.ceil(questions.length / QUESTIONS_PER_PAGE);
  const pageQuestions = questions.slice(page * QUESTIONS_PER_PAGE, (page + 1) * QUESTIONS_PER_PAGE);
  const progress = questions.length > 0 ? Math.round(100 * Object.keys(answers).length / questions.length) : 0;

  const setAnswer = (qId: string, field: string, val: any) => {
    setAnswers(prev => {
      const curr = prev[qId] || { value: '', text: '', is_na: false, is_dk: false };
      if (field === 'is_na' && val) return { ...prev, [qId]: { ...curr, value: '', is_na: true, is_dk: false } };
      if (field === 'is_dk' && val) return { ...prev, [qId]: { ...curr, value: '', is_na: false, is_dk: true } };
      return { ...prev, [qId]: { ...curr, [field]: val, is_na: false, is_dk: false } };
    });
  };

  const handleSubmit = async () => {
    if (saving || !campaign || questions.length === 0 || (teacherTargets && !teacherTarget)) return;
    if(acEnabled && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(declarationEmail.trim()) || declarationEmail.trim().toLowerCase() !== confirmDeclarationEmail.trim().toLowerCase())){
      setError('Informe e confirme um e-mail válido para receber a declaração.'); return;
    }
    // Check required
    const unanswered = questions.filter(q => q.required && !answers[q.id]?.value && !answers[q.id]?.text && !answers[q.id]?.is_na && !answers[q.id]?.is_dk);
    if (unanswered.length > 0) {
      const first = unanswered[0];
      const pg = Math.floor(questions.indexOf(first) / QUESTIONS_PER_PAGE);
      setPage(pg);
      setError(`Responda a pergunta obrigatória: "${first.question_text.substring(0, 60)}..."`);
      return;
    }

    setSaving(true); setError('');
    try {
      if (accessMode === 'student' || accessMode === 'person') {
        if (!cpaSession) { setError('Seu acesso expirou. Reabra a avaliação para validar novamente.'); return; }
        const payload = questions.flatMap(q => {
          const a = answers[q.id];
          return a && (a.value || a.text.trim() || a.is_na || a.is_dk) ? [{
            question_id: q.id, value: a.value, text: a.text, is_na: a.is_na, is_dk: a.is_dk
          }] : [];
        });
        const result = await supabase.functions.invoke('vertice-student-portal', {
          body: { action: 'cpa_submit', campaign_id: campaign.id, session: cpaSession, answers: payload, ...(acEnabled ? {declaration_email:declarationEmail.trim()} : {}), ...(teacherTarget ? { target_id:teacherTarget.id } : {}) }
        });
        if (result.error || !result.data?.ok) {
          setError('Não foi possível concluir o envio. Confira as respostas e tente novamente; se o acesso expirou, reabra a avaliação.'); return;
        }
        if(teacherTarget && teacherTargets && !result.data.all_done){setTeacherTargets(teacherTargets.filter(t=>t.turma===teacherTarget.turma).map(t=>t.id===teacherTarget.id?{...t,completed:true}:t));setTeacherTurma(teacherTarget.turma);setTeacherTarget(null);setAnswers({});setPage(0);return;}
        setAcStatus(result.data.ac_status || ''); setAcMail(result.data.ac_mail || ''); setDeclarationEmail(''); setConfirmDeclarationEmail('');
        setCpaSession(''); setAnswers({}); setSubmitted(true); return;
      }
      if (accessMode === 'anonymous') {
        const payload = questions.flatMap(q => {
          const a = answers[q.id];
          return a && (a.value || a.text.trim() || a.is_na || a.is_dk) ? [{
            question_id: q.id, value: a.value, text: a.text, is_na: a.is_na, is_dk: a.is_dk
          }] : [];
        });
        const result = await supabase.functions.invoke('vertice-student-portal', {
          body: { action: 'cpa_public_submit', campaign_id: campaign.id, revision:publicRevision, answers:payload }
        });
        if (result.error || !result.data?.ok) { setError('Não foi possível concluir o envio. Confira as respostas e tente novamente.'); return; }
        setAnswers({}); setSubmitted(true); return;
      }
      if (accessMode !== 'legacy') return;
      // Fluxo preexistente dos demais públicos.
      // Create response
      const { data: resp, error: respErr } = await supabase.from('vertice_cpa_responses').insert({
        campaign_id: campaign.id, instrument_id: campaign.instrument_id,
        status: 'concluido', started_at: new Date().toISOString(), completed_at: new Date().toISOString(),
        channel_used: 'portal', progress_pct: 100,
      }).select().single();
      if (respErr) throw respErr;

      // Insert answers
      const answerRows = questions.map(q => {
        const a = answers[q.id] || { value: '', text: '', is_na: false, is_dk: false };
        return {
          response_id: resp.id, question_id: q.id,
          answer_value: a.value || null, answer_text: a.text || null,
          is_na: a.is_na, is_dk: a.is_dk, is_pnr: false,
          answered_at: new Date().toISOString(),
        };
      }).filter(a => a.answer_value || a.answer_text || a.is_na || a.is_dk);

      if (answerRows.length > 0) {
        const { error: ansErr } = await supabase.from('vertice_cpa_answers').insert(answerRows);
        if (ansErr) throw ansErr;
      }

      setSubmitted(true);
    } catch (err) {
      setError('Erro ao enviar: ' + (err as Error).message);
    } finally { setSaving(false); }
  };

  if (loading) return <div style={{ padding: 40, textAlign: 'center' }}>Carregando avaliação…</div>;

  if (submitted) return (
    <div style={{ maxWidth: 600, margin: '40px auto', padding: 20 }}>
      <div style={{ ...box, textAlign: 'center', background: '#f0fdf4', border: '2px solid #16a34a' }}>
        <div style={{ fontSize: '3rem', marginBottom: 12 }}>✅</div>
        <h2 style={{ margin: '0 0 8px', color: '#16a34a' }}>Avaliação enviada!</h2>
        <p style={{ color: '#475569' }}>Obrigado pela sua participação. As respostas contribuem para a melhoria da instituição e não incluem o identificador utilizado para validação.</p>
        {acStatus==='pending' && <p style={{color:'#14532d'}}>Sua participação neste instrumento foi registrada. Conclua os demais questionários aplicáveis para obter as 3 horas. <a href="/cpa-avaliacao?instituicao=unitop&publico=alunos">Voltar aos questionários</a></p>}
        {acStatus==='issued' && <p style={{color:'#14532d'}}><strong>Parabéns! Você concluiu os instrumentos aplicáveis e faz jus a 3 horas de atividades complementares.</strong> {acMail==='accepted'?'O envio da sua declaração foi aceito pelo serviço de e-mail. Confira também o spam.':'Sua declaração está registrada, mas o envio por e-mail ainda não foi confirmado. Procure a CPA para regularizar, sem responder novamente.'}</p>}
        {instName && <p style={{ fontSize: '.85rem', color: '#64748b', marginTop: 12 }}>{instName}</p>}
      </div>
    </div>
  );

  if ((accessMode === 'student' || accessMode === 'person') && !campaign) return (
    <div style={{ maxWidth: 440, margin: '40px auto', padding: 16, fontFamily: 'system-ui, sans-serif' }}>
      <div style={{ ...box, padding: 24 }}>
        <h1 style={{ fontSize: '1.25rem', color: '#0f172a', margin: '0 0 8px' }}>CPA 360° · {accessMode === 'student' ? 'Acesso do estudante' : 'Acesso do participante'}</h1>
        <p style={{ color: '#475569', marginBottom: 20 }}>{accessTitle}</p>
        <form onSubmit={e => { e.preventDefault(); if (!saving) void validateStudent(); }} style={{ display: 'grid', gap: 14 }}>
          <label style={{ display: 'grid', gap: 6, fontWeight: 600 }}>{accessMode === 'student' ? 'Matrícula' : identifierType === 'email' ? 'E-mail cadastrado' : identifierType === 'cpf' ? 'CPF' : identifierType === 'invite_code' ? 'Código individual de convite' : 'Matrícula funcional ou código docente'}
            <input required value={enrollment} onChange={e => setEnrollment(e.target.value)} type={identifierType==='email' ? 'email' : 'text'} autoComplete={identifierType==='email' ? 'email' : 'off'} maxLength={identifierType==='email' ? 254 : 60}
              style={{ width: '100%', padding: 12, border: '1px solid #cbd5e1', borderRadius: 8, fontSize: '1rem', boxSizing: 'border-box' }} />
          </label>
          {accessMode === 'student' && <label style={{ display: 'grid', gap: 6, fontWeight: 600 }}>Curso
            <select required value={course} onChange={e => setCourse(e.target.value)}
              style={{ width: '100%', padding: 12, color: '#0f172a', background: '#fff', border: '1px solid #cbd5e1', borderRadius: 8, fontSize: '1rem', boxSizing: 'border-box' }}>
              <option value="">Selecione seu curso</option>
              {courseOptions.map(label => <option key={label} value={label}>{label}</option>)}
            </select>
          </label>}
          {error && <p role="alert" style={{ color: '#b91c1c', fontSize: '.85rem', margin: 0 }}>{error}</p>}
          <button type="submit" disabled={saving} style={{ ...btn, background: '#2563eb', color: '#fff', padding: 14, opacity: saving ? .6 : 1 }}>
            {saving ? 'Validando…' : 'Iniciar avaliação'}
          </button>
        </form>
        <p style={{ color: '#64748b', fontSize: '.8rem', lineHeight: 1.5, marginBottom: 0 }}>Seus dados são utilizados exclusivamente para conferir a elegibilidade e evitar respostas duplicadas. O identificador de acesso não é gravado junto às respostas. Não informe dados pessoais nas perguntas abertas.</p>
      </div>
    </div>
  );

  if (error && !campaign) return (
    <div style={{ maxWidth: 600, margin: '40px auto', padding: 20 }}>
      <div style={{ ...box, textAlign: 'center', background: '#fef2f2', border: '1px solid #fecaca' }}>
        <p style={{ color: '#dc2626', fontWeight: 600 }}>{error}</p>
      </div>
    </div>
  );

  if (!campaign) return null;
  if (teacherTargets && !teacherTarget) {
    const turmas=[...new Set(teacherTargets.map(t=>t.turma))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
    const selected=teacherTargets.filter(t=>t.turma===teacherTurma);
    return <main style={{maxWidth:740,margin:'24px auto',padding:16,fontFamily:'system-ui,sans-serif'}}>
      <h1 style={{fontSize:'1.45rem',color:'#104d35'}}>Avaliação da Docência — UNITOP</h1>
      <p>Selecione a turma que você frequentou em 2026/2. Após o primeiro envio, a turma ficará vinculada à sua participação nesta avaliação.</p>
      <label style={{display:'grid',gap:8,fontWeight:600}}>Turma
        <select value={teacherTurma} onChange={e=>setTeacherTurma(e.target.value)} disabled={turmas.length===1 || teacherTargets.some(t=>t.completed)} style={{padding:12,border:'1px solid #cbd5e1',borderRadius:8,fontSize:'1rem'}}>
          <option value="">Selecione sua turma</option>{turmas.map(t=><option key={t} value={t}>{t}</option>)}
        </select>
      </label>
      {teacherTurma && <><p>{selected.filter(t=>t.completed).length} de {selected.length} avaliações concluídas. Responda a cada disciplina e professor listados.</p>
        <div style={{display:'grid',gap:12}}>{selected.map(t=><article key={t.id} style={box}><h2 style={{fontSize:'1rem',margin:'0 0 6px'}}>{t.disciplina}</h2><p style={{margin:'0 0 12px'}}>{t.docente} · {t.periodo}</p>
          {t.completed?<strong style={{color:'#166534'}}>Avaliação concluída</strong>:<button type="button" style={{...btn,background:'#104d35',color:'#fff'}} onClick={()=>{setTeacherTarget(t);setAnswers({});setPage(0);setError('');}}>Avaliar disciplina</button>}</article>)}</div></>}
      <p style={{fontSize:'.85rem',color:'#475569'}}>As respostas não incluem matrícula nem identificador de acesso. Avalie apenas disciplinas e docentes que você conhece.</p>
    </main>;
  }

  const AUDIENCES: Record<string,string> = { estudante:'Estudante', docente:'Docente', tecnico:'Técnico-Administrativo', sociedade:'Sociedade Civil', egresso:'Egresso', gestao:'Gestão' };

  return (
    <div style={{ maxWidth: 700, margin: '0 auto', padding: '20px 16px', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' }}>
      {/* Header */}
      <div style={{ textAlign: 'center', marginBottom: 24 }}>
        <h1 style={{ fontSize: '1.3rem', fontWeight: 800, color: '#0f172a', margin: '0 0 4px' }}>VÉRTICE</h1>
        {instName && <p style={{ fontSize: '.85rem', color: '#64748b', margin: '0 0 8px' }}>{instName}</p>}
        <h2 style={{ fontSize: '1.1rem', fontWeight: 700, margin: '0 0 4px' }}>{campaign.title}</h2>
        {teacherTarget && <div style={{...box,background:'#f0fdf4',marginTop:12,textAlign:'left'}}><strong>{teacherTarget.disciplina}</strong><p style={{margin:'4px 0'}}>Professor(a): {teacherTarget.docente} · Turma: {teacherTarget.turma}</p><button type="button" disabled={saving} style={{...btn,background:'#e2e8f0',color:'#183629'}} onClick={()=>{setTeacherTarget(null);setAnswers({});setPage(0);setError('');}}>Voltar às disciplinas (descarta respostas não enviadas)</button></div>}
        <p style={{ fontSize: '.8rem', color: '#64748b' }}>{AUDIENCES[campaign.target_audience] || campaign.target_audience} · {questions.length} perguntas · Respostas confidenciais</p>
      </div>

      {/* Barra de progresso */}
      <div style={{ marginBottom: 20 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '.75rem', marginBottom: 4 }}>
          <span>Página {page + 1} de {totalPages}</span>
          <span style={{ fontWeight: 700 }}>{progress}% respondido</span>
        </div>
        <div style={{ height: 6, background: '#e2e8f0', borderRadius: 3, overflow: 'hidden' }}>
          <div style={{ height: '100%', width: `${progress}%`, background: '#2563eb', borderRadius: 3, transition: 'width .3s' }} />
        </div>
      </div>

      {/* Perguntas da página */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {pageQuestions.map((q, idx) => {
          const a = answers[q.id] || { value: '', text: '', is_na: false, is_dk: false };
          const globalIdx = page * QUESTIONS_PER_PAGE + idx + 1;

          return (
            <div key={q.id} style={{ ...box, borderLeft: a.value || a.text || a.is_na || a.is_dk ? '4px solid #16a34a' : '4px solid #e2e8f0' }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                <span style={{ width: 28, height: 28, borderRadius: '50%', background: '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '.75rem', fontWeight: 700, color: '#2563eb', flexShrink: 0 }}>{globalIdx}</span>
                <div style={{ flex: 1 }}>
                  <p style={{ fontSize: '.9rem', fontWeight: 600, margin: '0 0 10px' }}>
                    {q.question_text} {q.required && <span style={{ color: '#dc2626' }}>*</span>}
                  </p>

                  {q.question_type === 'likert' && q.scale_config && (
                    <div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                        {(q.scale_config.labels || ['1','2','3','4','5']).map((label: string, i: number) => {
                          const val = String((q.scale_config.min ?? 1) + i);
                          const selected = a.value === val;
                          return <button key={val} type="button" onClick={() => setAnswer(q.id, 'value', val)}
                            style={{ ...btn, padding: '8px 14px', fontSize: '.8rem', background: selected ? '#2563eb' : '#f1f5f9', color: selected ? '#fff' : '#475569', border: selected ? '2px solid #2563eb' : '2px solid #e2e8f0', minWidth: 50 }}>
                            <div style={{ fontWeight: 800 }}>{val}</div>
                            <div style={{ fontSize: '.6rem', marginTop: 2 }}>{label}</div>
                          </button>;
                        })}
                      </div>
                      <div style={{ display: 'flex', gap: 12 }}>
                        {q.scale_config.allow_dk && <label style={{ fontSize: '.75rem', display: 'flex', alignItems: 'center', gap: 4, color: '#64748b', cursor: 'pointer' }}>
                          <input type="checkbox" checked={a.is_dk} onChange={e => setAnswer(q.id, 'is_dk', e.target.checked)} /> Não sei avaliar
                        </label>}
                        {q.scale_config.allow_na && <label style={{ fontSize: '.75rem', display: 'flex', alignItems: 'center', gap: 4, color: '#64748b', cursor: 'pointer' }}>
                          <input type="checkbox" checked={a.is_na} onChange={e => setAnswer(q.id, 'is_na', e.target.checked)} /> Não se aplica
                        </label>}
                      </div>
                    </div>
                  )}

                  {q.question_type === 'text' && (
                    <textarea value={a.text} onChange={e => setAnswer(q.id, 'text', e.target.value)} rows={3} maxLength={accessMode === 'student' || accessMode === 'person' ? 2000 : undefined}
                      placeholder="Descreva a situação ou melhoria, sem informar nomes ou dados pessoais."
                      style={{ width: '100%', padding: 10, borderRadius: 8, border: '1px solid #e2e8f0', fontSize: '.85rem', resize: 'vertical', fontFamily: 'inherit' }} />
                  )}

                  {q.question_type === 'boolean' && (
                    <div style={{ display: 'flex', gap: 8 }}>
                      {['Sim', 'Não'].map(opt => (
                        <button key={opt} type="button" onClick={() => setAnswer(q.id, 'value', opt)}
                          style={{ ...btn, padding: '8px 20px', background: a.value === opt ? '#2563eb' : '#f1f5f9', color: a.value === opt ? '#fff' : '#475569', border: a.value === opt ? '2px solid #2563eb' : '2px solid #e2e8f0' }}>{opt}</button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {error && <p style={{ color: '#dc2626', fontSize: '.85rem', margin: '12px 0', fontWeight: 600 }}>{error}</p>}

      {acEnabled && page===totalPages-1 && <div style={{...box,border:'1px solid #86b69a',background:'#f0fdf4',marginTop:16}}>
        <h3 style={{margin:'0 0 8px',color:'#14532d'}}>Declaração de participação — 3 horas</h3>
        <p>Informe o e-mail em que deseja receber sua declaração após concluir todos os instrumentos discentes aplicáveis. Esse endereço não será associado às suas respostas.</p>
        <label style={{display:'grid',gap:4,marginBottom:12}}>E-mail para declaração
          <input type="email" autoComplete="email" maxLength={254} required value={declarationEmail} onChange={e=>setDeclarationEmail(e.target.value)} style={{padding:10,border:'1px solid #94a3b8',borderRadius:8,width:'100%',boxSizing:'border-box'}}/>
        </label>
        <label style={{display:'grid',gap:4}}>Confirme seu e-mail
          <input type="email" autoComplete="off" maxLength={254} required value={confirmDeclarationEmail} onChange={e=>setConfirmDeclarationEmail(e.target.value)} style={{padding:10,border:'1px solid #94a3b8',borderRadius:8,width:'100%',boxSizing:'border-box'}}/>
        </label>
        <p style={{fontSize:'.85rem'}}>A coordenação receberá apenas a relação nominal de concluintes para lançamento manual. Suas respostas permanecem separadas.</p>
      </div>}
      {/* Navegação */}
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 20, gap: 8 }}>
        <button disabled={page === 0} onClick={() => { setPage(p => p - 1); setError(''); }}
          style={{ ...btn, background: '#f1f5f9', color: '#475569', opacity: page === 0 ? .4 : 1 }}>← Anterior</button>

        {page < totalPages - 1 ? (
          <button onClick={() => { setPage(p => p + 1); setError(''); }}
            style={{ ...btn, background: '#2563eb', color: '#fff' }}>Próxima →</button>
        ) : (
          <button disabled={saving} onClick={handleSubmit}
            style={{ ...btn, background: '#16a34a', color: '#fff', opacity: saving ? .6 : 1 }}>{saving ? 'Enviando…' : '✅ Enviar avaliação'}</button>
        )}
      </div>

      <p style={{ textAlign: 'center', fontSize: '.7rem', color: '#94a3b8', marginTop: 20 }}>
        Resultados serão divulgados de forma agregada pela CPA. Não inclua informações que identifiquem você ou outras pessoas nas respostas abertas.
      </p>
    </div>
  );
}
