/**
 * ExtensaoTrilhas — trilha do projeto extensionista em 5 etapas, com avaliação por rubrica.
 * Etapas: Uma comunidade, um projeto → A sua comunidade → Comunidade e desafio →
 * Organizando a prestação de serviço → Resultados e reflexão.
 * Avaliação: 4 critérios (0–2,5 cada), nota 0–10, pré-avaliação por algoritmo de completude.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import {
  CRITERIA, TRAIL_STAGES, TRAIL_STATUS, fieldState, preEvaluate, stageProgress, trailProgress,
  type Answers, type CriterionKey, type PreEvaluation,
} from '@/lib/extension-trails';
import './extensao-trilhas.css';

type TrailProject = { id: string; title: string; code?: string; coordinator_name?: string; coordinator_email?: string; semester?: string; owner_id?: string | null };
type TrailStudent = { id: string; project_id: string; full_name: string; registration_number?: string };
type Evaluation = Partial<Record<CriterionKey, { score: number | null; feedback: string }>>;
type Trail = {
  id?: string; project_id: string; class_label: string | null; answers: Answers; status: string;
  submitted_at: string | null; evaluation: Evaluation; grade: number | null; general_comment: string | null;
  evaluator_email: string | null; evaluated_at: string | null; updated_at?: string;
};

const emptyTrail = (projectId: string): Trail => ({
  project_id: projectId, class_label: null, answers: {}, status: 'em_andamento', submitted_at: null,
  evaluation: {}, grade: null, general_comment: null, evaluator_email: null, evaluated_at: null,
});
const fmt = (n: number | null | undefined) => n == null ? '—' : n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
const progressColor = (pct: number) => pct >= 100 ? '#10b981' : pct >= 60 ? '#0ea5e9' : pct >= 30 ? '#f59e0b' : '#ef4444';

export default function ExtensaoTrilhas({ institutionId, projects, students, canManage, canEvaluate }: {
  institutionId: string;
  projects: TrailProject[];
  students: TrailStudent[];
  canManage: (projectId: string) => boolean;
  canEvaluate: (projectId: string) => boolean;
}) {
  const [trails, setTrails] = useState<Record<string, Trail>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('todos');
  const [classFilter, setClassFilter] = useState('todas');
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: e } = await supabase.from('vertice_extension_trails').select('*').eq('institution_id', institutionId);
    setError(e ? e.message : '');
    setTrails(Object.fromEntries(((data || []) as Trail[]).map(row => [row.project_id, row])));
    setLoading(false);
  }, [institutionId]);
  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => projects.map(project => {
    const trail = trails[project.id] ?? emptyTrail(project.id);
    return { project, trail, progress: trailProgress(trail.answers) };
  }), [projects, trails]);
  const classes = useMemo(() => [...new Set(rows.map(r => r.trail.class_label).filter(Boolean) as string[])].sort(), [rows]);
  const needle = query.trim().toLocaleLowerCase('pt-BR');
  const visible = rows.filter(r =>
    (statusFilter === 'todos' || r.trail.status === statusFilter) &&
    (classFilter === 'todas' || r.trail.class_label === classFilter) &&
    (!needle || [r.project.title, r.project.code, r.project.coordinator_name, r.trail.class_label].some(v => v?.toLocaleLowerCase('pt-BR').includes(needle))));

  const graded = rows.filter(r => r.trail.grade != null);
  const avgGrade = graded.length ? graded.reduce((s, r) => s + (r.trail.grade || 0), 0) / graded.length : null;
  const avgProgress = rows.length ? Math.round(rows.reduce((s, r) => s + r.progress.pct, 0) / rows.length) : 0;
  const count = (status: string) => rows.filter(r => r.trail.status === status).length;

  const open = openId ? rows.find(r => r.project.id === openId) : null;
  if (open) {
    return <TrailEditor key={open.project.id} institutionId={institutionId} project={open.project}
      initial={open.trail} students={students.filter(s => s.project_id === open.project.id)}
      canEdit={canManage(open.project.id)} canEvaluate={canEvaluate(open.project.id)}
      onSaved={row => setTrails(prev => ({ ...prev, [row.project_id]: row }))}
      onClose={() => setOpenId(null)} />;
  }

  return (
    <section className="trl" aria-labelledby="trl-title">
      <header className="trl-head">
        <div>
          <h3 id="trl-title">🧭 Trilhas de Extensão</h3>
          <p>Cada projeto percorre 5 etapas, da leitura da comunidade à reflexão final, e recebe avaliação por rubrica (nota 0–10).</p>
        </div>
      </header>

      <StudentLinkBox institutionId={institutionId} />

      <div className="trl-kpis">
        <div style={{ background: 'linear-gradient(135deg,#6366f1,#8b5cf6)' }}><span>Trilhas</span><strong>{rows.length}</strong></div>
        <div style={{ background: 'linear-gradient(135deg,#0ea5e9,#06b6d4)' }}><span>Progresso médio</span><strong>{avgProgress}%</strong></div>
        <div style={{ background: 'linear-gradient(135deg,#f59e0b,#f97316)' }}><span>Aguardando avaliação</span><strong>{count('enviado') + count('em_avaliacao')}</strong></div>
        <div style={{ background: 'linear-gradient(135deg,#ef4444,#ec4899)' }}><span>Devolvidas</span><strong>{count('devolvido')}</strong></div>
        <div style={{ background: 'linear-gradient(135deg,#10b981,#22c55e)' }}><span>Avaliadas · média</span><strong>{count('avaliado')} · {fmt(avgGrade)}</strong></div>
      </div>

      <div className="trl-stagebar" aria-label="Etapas da trilha">
        {TRAIL_STAGES.map(stage => (
          <div key={stage.key} style={{ ['--trl-c' as string]: stage.color }}>
            <span>{stage.icon}</span><strong>{stage.order}. {stage.title}</strong><small>{stage.subtitle}</small>
          </div>
        ))}
      </div>

      <div className="trl-filters">
        <input type="search" placeholder="Buscar projeto, código, coordenador ou turma" value={query} onChange={e => setQuery(e.target.value)} aria-label="Buscar trilhas" />
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Filtrar por situação">
          <option value="todos">Todas as situações</option>
          {Object.entries(TRAIL_STATUS).map(([key, meta]) => <option key={key} value={key}>{meta.label}</option>)}
        </select>
        <select value={classFilter} onChange={e => setClassFilter(e.target.value)} aria-label="Filtrar por turma">
          <option value="todas">Todas as turmas</option>
          {classes.map(label => <option key={label} value={label}>{label}</option>)}
        </select>
      </div>

      {error && <p className="trl-error" role="alert">Não foi possível carregar as trilhas: {error}</p>}
      {loading ? <p className="trl-muted">Carregando trilhas…</p> : visible.length === 0 ? (
        <p className="trl-empty">{projects.length ? 'Nenhuma trilha corresponde aos filtros.' : 'Cadastre um projeto em “Projetos” para iniciar a trilha.'}</p>
      ) : (
        <ul className="trl-list">
          {visible.map(({ project, trail, progress }) => {
            const meta = TRAIL_STATUS[trail.status] ?? TRAIL_STATUS.em_andamento;
            return (
              <li key={project.id}>
                <button type="button" className="trl-card" onClick={() => setOpenId(project.id)}>
                  <span className="trl-ring" style={{ ['--p' as string]: progress.pct, ['--c' as string]: progressColor(progress.pct) }}><b>{progress.pct}%</b></span>
                  <span className="trl-card-main">
                    <strong>{project.title}</strong>
                    <small>{[project.code, trail.class_label, project.coordinator_name].filter(Boolean).join(' · ') || 'Sem turma informada'}</small>
                    <span className="trl-mini-stages">
                      {TRAIL_STAGES.map(stage => {
                        const p = stageProgress(stage, trail.answers);
                        return <i key={stage.key} title={`${stage.title}: ${p.done}/${p.total}`} style={{ background: p.pct === 100 ? stage.color : p.pct > 0 ? `color-mix(in srgb, ${stage.color} 45%, #fff)` : '#e5e7eb' }} />;
                      })}
                    </span>
                  </span>
                  <span className="trl-card-side">
                    <span className="trl-badge" style={{ background: meta.color }}>{meta.label}</span>
                    {trail.grade != null && <span className="trl-grade">Nota {fmt(trail.grade)}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function TrailEditor({ institutionId, project, initial, students, canEdit, canEvaluate, onSaved, onClose }: {
  institutionId: string; project: TrailProject; initial: Trail; students: TrailStudent[];
  canEdit: boolean; canEvaluate: boolean; onSaved: (row: Trail) => void; onClose: () => void;
}) {
  const [trail, setTrail] = useState<Trail>(initial);
  const [stageIndex, setStageIndex] = useState(0);
  const [tab, setTab] = useState<'trilha' | 'avaliacao'>(initial.status === 'enviado' || initial.status === 'em_avaliacao' ? (canEvaluate ? 'avaliacao' : 'trilha') : 'trilha');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [dirty, setDirty] = useState(false);
  const [suggestion, setSuggestion] = useState<PreEvaluation | null>(null);

  const locked = !canEdit || trail.status === 'enviado' || trail.status === 'em_avaliacao' || trail.status === 'avaliado';
  const progress = trailProgress(trail.answers);
  const stage = TRAIL_STAGES[stageIndex];

  async function persist(patch: Partial<Trail>, okMessage: string) {
    setSaving(true); setMessage('');
    const next = { ...trail, ...patch };
    const payload = {
      institution_id: institutionId, project_id: project.id, class_label: next.class_label?.trim() || null,
      answers: next.answers, status: next.status, submitted_at: next.submitted_at, evaluation: next.evaluation,
      grade: next.grade, general_comment: next.general_comment, evaluator_email: next.evaluator_email, evaluated_at: next.evaluated_at,
    };
    const { data, error } = await supabase.from('vertice_extension_trails').upsert(payload, { onConflict: 'project_id' }).select('*').single();
    setSaving(false);
    if (error) { setMessage(`Não foi possível salvar: ${error.message}`); return false; }
    setTrail(data as Trail); onSaved(data as Trail); setDirty(false); setMessage(okMessage);
    return true;
  }

  const setAnswer = (key: string, value: string) => { setTrail(t => ({ ...t, answers: { ...t.answers, [key]: value } })); setDirty(true); };
  const setCriterion = (key: CriterionKey, patch: { score?: number | null; feedback?: string }) => {
    setTrail(t => {
      const current = t.evaluation[key] ?? { score: null, feedback: '' };
      const evaluation = { ...t.evaluation, [key]: { ...current, ...patch } };
      const scores = CRITERIA.map(c => evaluation[c.key]?.score);
      const grade = scores.every(s => s != null) ? Math.min(10, scores.reduce((s, v) => s + (v || 0), 0)) : t.grade;
      return { ...t, evaluation, grade };
    });
    setDirty(true);
  };

  async function evaluatorEmail() { const { data } = await supabase.auth.getUser(); return data.user?.email ?? null; }

  return (
    <section className="trl trl-editor" aria-labelledby="trl-editor-title">
      <button type="button" className="trl-back" onClick={() => { if (!dirty || confirm('Há alterações não salvas. Sair mesmo assim?')) onClose(); }}>← Voltar às trilhas</button>
      <header className="trl-editor-head">
        <span className="trl-ring big" style={{ ['--p' as string]: progress.pct, ['--c' as string]: progressColor(progress.pct) }}><b>{progress.pct}%</b></span>
        <div>
          <h3 id="trl-editor-title">{project.title}</h3>
          <p>{[project.code, project.semester, project.coordinator_name].filter(Boolean).join(' · ')}</p>
          <span className="trl-badge" style={{ background: (TRAIL_STATUS[trail.status] ?? TRAIL_STATUS.em_andamento).color }}>{(TRAIL_STATUS[trail.status] ?? TRAIL_STATUS.em_andamento).label}</span>
          {trail.grade != null && <span className="trl-grade">Nota {fmt(trail.grade)}</span>}
        </div>
      </header>

      <div className="trl-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'trilha'} onClick={() => setTab('trilha')}>Etapas do projeto</button>
        <button role="tab" aria-selected={tab === 'avaliacao'} onClick={() => setTab('avaliacao')}>Avaliação {trail.status === 'avaliado' ? '✓' : ''}</button>
      </div>

      {message && <p className={message.startsWith('Não') ? 'trl-error' : 'trl-ok'} role="status">{message}</p>}
      {trail.status === 'devolvido' && trail.general_comment && tab === 'trilha' && (
        <div className="trl-returned"><strong>Devolvido para ajustes</strong><p>{trail.general_comment}</p></div>
      )}

      {tab === 'trilha' ? (
        <div className="trl-layout">
          <nav className="trl-steps" aria-label="Etapas do projeto">
            <p className="trl-steps-title">Etapas do projeto <b>{TRAIL_STAGES.filter(s => stageProgress(s, trail.answers).pct === 100).length}/{TRAIL_STAGES.length}</b></p>
            {TRAIL_STAGES.map((s, i) => {
              const p = stageProgress(s, trail.answers);
              return (
                <button key={s.key} type="button" aria-current={i === stageIndex ? 'step' : undefined} onClick={() => setStageIndex(i)} style={{ ['--trl-c' as string]: s.color }}>
                  <span className="trl-step-icon">{p.pct === 100 ? '✓' : s.icon}</span>
                  <span><strong>{s.order}. {s.title}</strong><small>{p.done}/{p.total} campos</small></span>
                </button>
              );
            })}
          </nav>

          <div className="trl-stage" style={{ ['--trl-c' as string]: stage.color }}>
            <h4>{stage.icon} {stage.title}<small>{stage.subtitle}</small></h4>

            {stage.key === 'apresentacao' && (
              <div className="trl-cover">
                <div><span>Título</span><strong>{project.title}</strong></div>
                <div><span>Código</span><strong>{project.code || '—'}</strong></div>
                <div><span>Orientação</span><strong>{project.coordinator_name || '—'}</strong></div>
                <div><span>Semestre</span><strong>{project.semester || '—'}</strong></div>
                <label className="trl-class">
                  <span>Turma / grupo</span>
                  <input value={trail.class_label ?? ''} disabled={locked} placeholder="Ex.: Grupo 02 — Extensão 3"
                    onChange={e => { setTrail(t => ({ ...t, class_label: e.target.value })); setDirty(true); }} />
                </label>
                <div className="trl-students">
                  <span>Alunos envolvidos ({students.length})</span>
                  {students.length ? <ul>{students.map(s => <li key={s.id}>{s.full_name}{s.registration_number ? ` · ${s.registration_number}` : ''}</li>)}</ul>
                    : <p className="trl-muted">Vincule os alunos na aba “Alunos”.</p>}
                </div>
              </div>
            )}

            {stage.fields.map(field => {
              const state = fieldState(field, trail.answers[field.key]);
              const id = `trl-${field.key}`;
              return (
                <div key={field.key} className="trl-field">
                  <label htmlFor={id}>{field.label}<span className={`trl-state ${state}`}>{state === 'desenvolvido' ? 'Desenvolvido' : state === 'inicial' ? 'Em construção' : 'Não preenchido'}</span></label>
                  <small>{field.hint}</small>
                  <textarea id={id} rows={field.rows ?? 4} value={trail.answers[field.key] ?? ''} disabled={locked} onChange={e => setAnswer(field.key, e.target.value)} />
                </div>
              );
            })}

            <div className="trl-actions">
              <button type="button" className="trl-btn ghost" disabled={stageIndex === 0} onClick={() => setStageIndex(i => i - 1)}>← Etapa anterior</button>
              {!locked && <button type="button" className="trl-btn" disabled={saving} onClick={() => void persist({}, 'Trilha salva.')}>{saving ? 'Salvando…' : 'Salvar'}</button>}
              {stageIndex < TRAIL_STAGES.length - 1
                ? <button type="button" className="trl-btn ghost" onClick={() => setStageIndex(i => i + 1)}>Próxima etapa →</button>
                : !locked && <button type="button" className="trl-btn send" disabled={saving}
                    onClick={() => {
                      const missing = progress.total - progress.done;
                      if (missing && !confirm(`${missing} campo(s) ainda não estão desenvolvidos. Enviar para avaliação mesmo assim?`)) return;
                      void persist({ status: 'enviado', submitted_at: new Date().toISOString() }, 'Trilha enviada para avaliação.');
                    }}>Enviar para avaliação</button>}
            </div>
          </div>
        </div>
      ) : (
        <EvaluationPanel trail={trail} canEvaluate={canEvaluate} saving={saving} suggestion={suggestion}
          onSuggest={() => setSuggestion(preEvaluate(trail.answers))}
          onUseGrade={() => {
            if (!suggestion) return;
            setTrail(t => ({ ...t, grade: suggestion.grade, evaluation: Object.fromEntries(suggestion.criteria.map(c => [c.key, { score: c.score, feedback: t.evaluation[c.key]?.feedback || c.excellence.join('\n') }])) as Evaluation }));
            setDirty(true);
          }}
          onUseComment={() => { if (suggestion) { setTrail(t => ({ ...t, general_comment: suggestion.comment })); setDirty(true); } }}
          onCriterion={setCriterion}
          onGrade={grade => { setTrail(t => ({ ...t, grade })); setDirty(true); }}
          onComment={text => { setTrail(t => ({ ...t, general_comment: text })); setDirty(true); }}
          onSaveDraft={async () => void persist({ status: trail.status === 'enviado' ? 'em_avaliacao' : trail.status }, 'Avaliação salva como rascunho.')}
          onReturn={async () => {
            if (!trail.general_comment?.trim()) { setMessage('Não foi possível devolver: escreva o comentário com os ajustes esperados.'); return; }
            void persist({ status: 'devolvido', evaluator_email: await evaluatorEmail(), evaluated_at: new Date().toISOString() }, 'Trilha devolvida para ajustes.');
          }}
          onConclude={async () => {
            if (trail.grade == null) { setMessage('Não foi possível concluir: informe a nota do projeto.'); return; }
            void persist({ status: 'avaliado', evaluator_email: await evaluatorEmail(), evaluated_at: new Date().toISOString() }, 'Avaliação concluída.');
          }}
          onReopen={() => void persist({ status: 'em_avaliacao' }, 'Avaliação reaberta.')} />
      )}
    </section>
  );
}

function EvaluationPanel({ trail, canEvaluate, saving, suggestion, onSuggest, onUseGrade, onUseComment, onCriterion, onGrade, onComment, onSaveDraft, onReturn, onConclude, onReopen }: {
  trail: Trail; canEvaluate: boolean; saving: boolean; suggestion: PreEvaluation | null;
  onSuggest: () => void; onUseGrade: () => void; onUseComment: () => void;
  onCriterion: (key: CriterionKey, patch: { score?: number | null; feedback?: string }) => void;
  onGrade: (grade: number | null) => void; onComment: (text: string) => void;
  onSaveDraft: () => void; onReturn: () => void; onConclude: () => void; onReopen: () => void;
}) {
  const closed = trail.status === 'avaliado';
  const readOnly = !canEvaluate || closed;
  if (!canEvaluate && trail.status !== 'avaliado' && trail.status !== 'devolvido') {
    return <p className="trl-empty">A avaliação fica disponível para o professor orientador e a coordenação. {trail.status === 'em_andamento' ? 'Envie a trilha quando as etapas estiverem completas.' : 'A trilha já foi enviada e aguarda avaliação.'}</p>;
  }
  return (
    <div className="trl-eval">
      {canEvaluate && !closed && (
        <div className="trl-pre">
          <div className="trl-pre-head">
            <div>
              <strong>✨ Pré-avaliação do projeto</strong>
              <small>Sugestão calculada pelo preenchimento e desenvolvimento de cada campo da trilha. Não substitui a leitura do professor.</small>
            </div>
            <button type="button" className="trl-btn" onClick={onSuggest}>{suggestion ? 'Recalcular' : 'Gerar pré-avaliação'}</button>
          </div>
          {suggestion && (
            <>
              <div className="trl-pre-grid">
                {suggestion.criteria.map(c => (
                  <article key={c.key}>
                    <header><strong>{c.title}</strong><span>{fmt(c.score)} / {fmt(c.max)}</span></header>
                    {c.strengths.length > 0 && <p className="trl-strength">Pontos fortes: {c.strengths.join(', ')}.</p>}
                    {c.excellence.length > 0 && <><p className="trl-excellence-title">Caminho para a excelência</p><ul>{c.excellence.map(x => <li key={x}>{x}</li>)}</ul></>}
                  </article>
                ))}
              </div>
              <div className="trl-pre-foot">
                <span>Sugestão de nota: <b>{fmt(suggestion.grade)}</b></span>
                <button type="button" className="trl-btn ghost" onClick={onUseGrade}>Usar nota sugerida</button>
                <button type="button" className="trl-btn ghost" onClick={onUseComment}>Usar comentário sugerido</button>
              </div>
            </>
          )}
        </div>
      )}

      <h4>Critérios de avaliação <small>4 critérios · 0 a 2,5 pontos cada</small></h4>
      <div className="trl-criteria">
        {CRITERIA.map(c => {
          const value = trail.evaluation[c.key];
          return (
            <div key={c.key} className="trl-criterion">
              <label htmlFor={`crit-${c.key}`}>{c.title}</label>
              <select id={`crit-${c.key}`} disabled={readOnly} value={value?.score ?? ''} onChange={e => onCriterion(c.key, { score: e.target.value === '' ? null : Number(e.target.value) })}>
                <option value="">—</option>
                {[0, 0.5, 1, 1.5, 2, 2.5].map(n => <option key={n} value={n}>{fmt(n)}</option>)}
              </select>
              <textarea aria-label={`Devolutiva — ${c.title}`} rows={3} disabled={readOnly} placeholder="Devolutiva deste critério"
                value={value?.feedback ?? ''} onChange={e => onCriterion(c.key, { feedback: e.target.value })} />
            </div>
          );
        })}
      </div>

      <div className="trl-final">
        <label htmlFor="trl-grade">Nota do projeto <small>escala de 0 a 10</small></label>
        <input id="trl-grade" type="number" min={0} max={10} step={0.25} disabled={readOnly} value={trail.grade ?? ''}
          onChange={e => onGrade(e.target.value === '' ? null : Math.max(0, Math.min(10, Number(e.target.value))))} />
        <label htmlFor="trl-comment">Comentários e observações</label>
        <textarea id="trl-comment" rows={6} disabled={readOnly} value={trail.general_comment ?? ''} onChange={e => onComment(e.target.value)}
          placeholder="Orientações construtivas ao grupo: o que está bom, o que falta e o caminho para a excelência." />
        {trail.evaluated_at && <p className="trl-muted">Última avaliação: {new Date(trail.evaluated_at).toLocaleString('pt-BR')}{trail.evaluator_email ? ` · ${trail.evaluator_email}` : ''}</p>}
      </div>

      {canEvaluate && (
        <div className="trl-actions">
          {closed ? <button type="button" className="trl-btn ghost" disabled={saving} onClick={onReopen}>Reabrir avaliação</button> : (
            <>
              <button type="button" className="trl-btn ghost" disabled={saving} onClick={onSaveDraft}>Salvar rascunho</button>
              <button type="button" className="trl-btn warn" disabled={saving} onClick={onReturn}>Devolver para ajustes</button>
              <button type="button" className="trl-btn send" disabled={saving} onClick={onConclude}>Concluir avaliação</button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function StudentLinkBox({ institutionId }: { institutionId: string }) {
  const [copied, setCopied] = useState(false);
  const origin = typeof window === 'undefined' ? 'https://www.verticesuperior.com.br' : window.location.origin;
  const link = `${origin}/acesso-estudante?ies=${encodeURIComponent(institutionId)}&mod=trilha`;
  return (
    <div className="trl-link">
      <strong>🔗 Link do aluno</strong>
      <code>{link}</code>
      <button type="button" className="trl-btn ghost" onClick={() => { void navigator.clipboard?.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2500); }); }}>{copied ? 'Copiado ✓' : 'Copiar link'}</button>
      <small className="trl-muted" style={{ flexBasis: '100%' }}>O aluno se identifica pela matrícula e pelo CPF (cruzados com a base da instituição) e informa um e-mail só para receber o link pessoal. Ele vê apenas os projetos em que está vinculado em “Alunos” — cadastre a matrícula do aluno no projeto.</small>
    </div>
  );
}
