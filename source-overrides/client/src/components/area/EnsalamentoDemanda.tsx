// EnsalamentoDemanda.tsx — aba "Ensalamento" do módulo Matrizes e
// Integralização 360° (Etapa 1: demanda e dimensionamento).
// Fonte: leitura 'course_demand' da RPC vertice_student_transcripts
// (migração 20261221100000) — por matriz publicada do curso com
// históricos importados, quantos alunos ainda devem cada componente
// (não aprovaram) e quantas turmas do tamanho ideal essa demanda
// pede. Sem a migração, a leitura é recusada e a aba mostra
// indisponibilidade, sem quebrar o módulo.
// O tamanho ideal é parâmetro único (lib ensalamento-demanda; padrão
// 35, decisão do usuário de 2026-12-20) e ajustável na tela: as
// turmas são recalculadas no cliente, pela mesma fórmula do servidor.
import { useEffect, useMemo, useState } from 'react';
import { getCourseDemand, type CourseDemand } from '@/lib/historicos-aluno-api';
import {
  IDEAL_CLASS_SIZE_PADRAO, classesNeeded, courseTotals, hasDemandData,
  matrixTotals, normalizeIdealClassSize,
} from '@/lib/ensalamento-demanda';

type Course = { id: string; name: string; code?: string | null };

const fmt = (n: number) => n.toLocaleString('pt-BR');

export default function EnsalamentoDemanda({ institutionId, courses }: {
  institutionId: string; courses: Course[];
}) {
  const [courseId, setCourseId] = useState('');
  const [idealText, setIdealText] = useState(String(IDEAL_CLASS_SIZE_PADRAO));
  const [data, setData] = useState<CourseDemand | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'unavailable'>('loading');

  const ideal = normalizeIdealClassSize(idealText === '' ? Number.NaN : Number(idealText));
  const selectedCourseId = courseId || courses[0]?.id || '';

  useEffect(() => {
    if (!selectedCourseId) { setData(null); setState('ready'); return; }
    let alive = true;
    setState('loading');
    getCourseDemand(institutionId, selectedCourseId).then(result => {
      if (!alive) return;
      if (result === null) { setData(null); setState('unavailable'); }
      else { setData(result); setState('ready'); }
    });
    return () => { alive = false; };
  }, [institutionId, selectedCourseId]);

  const totals = useMemo(
    () => (hasDemandData(data) ? courseTotals(data, ideal) : null),
    [data, ideal],
  );

  return (
    <div>
      <h3 style={{ marginTop: 18 }}>Ensalamento — demanda e dimensionamento</h3>
      <p className="m-soft" style={{ maxWidth: 860 }}>
        Quantos alunos de cada curso ainda devem cada disciplina da matriz publicada
        e quantas turmas do tamanho ideal essa demanda pede — o ponto de partida
        para montar a oferta do próximo semestre.
      </p>

      <div className="m-warnbox" role="note">
        ⚠️ <strong>Demanda potencial derivada dos históricos importados</strong> — conta quem
        ainda não aprovou cada componente (reprovados + quem nunca cursou) entre os alunos
        com histórico importado. <strong>Não é a oferta oficial do semestre</strong>: ingressantes
        futuros, trancamentos e a oferta real do e-ORBIT não entram nesta conta, e disciplinas
        ainda em pendência de validação não contam como cursadas.
      </div>

      <div className="m-toolbar">
        <label className="m-field">Curso
          <select value={selectedCourseId} onChange={e => setCourseId(e.target.value)}
            aria-label="Curso do dimensionamento">
            {courses.map(c => (
              <option key={c.id} value={c.id}>{c.code ? `${c.code} · ` : ''}{c.name}</option>
            ))}
          </select>
        </label>
        <label className="m-field">Alunos por turma (ideal)
          <input type="number" min={1} max={500} step={1} value={idealText}
            onChange={e => setIdealText(e.target.value)}
            aria-label="Tamanho ideal de turma" style={{ width: 130 }} />
        </label>
        <p className="m-soft" style={{ margin: 0, fontSize: 13 }}>
          Parâmetro único do dimensionamento (padrão: {IDEAL_CLASS_SIZE_PADRAO} alunos por turma).
          Turmas de cada disciplina = teto da demanda ÷ ideal.
        </p>
      </div>

      {courses.length === 0 && (
        <p role="status" className="m-empty">Nenhum curso cadastrado nesta instituição.</p>
      )}
      {state === 'loading' && <p role="status">Calculando a demanda…</p>}
      {state === 'unavailable' && (
        <p role="status" className="m-empty">
          Dimensionamento indisponível para este curso no momento: a leitura de demanda
          ainda não foi habilitada no servidor (migração pendente). Os históricos e as
          demais abas seguem funcionando normalmente.
        </p>
      )}
      {state === 'ready' && data !== null && !hasDemandData(data) && (
        <p role="status" className="m-empty">
          Este curso ainda não tem históricos importados em matriz publicada — sem base
          para dimensionar. Importe os históricos na aba “Históricos e trajetória”.
        </p>
      )}

      {state === 'ready' && hasDemandData(data) && totals && (
        <>
          <div className="m-summary" aria-label="Resumo do dimensionamento do curso">
            <div className="m-stat info"><b>{fmt(totals.students)}</b><span>Alunos com histórico</span></div>
            <div className="m-stat warn"><b>{fmt(totals.demand)}</b><span>Demanda total (aluno×disciplina)</span></div>
            <div className="m-stat ok"><b>{fmt(totals.classesNeeded)}</b><span>Turmas necessárias (÷ {ideal})</span></div>
            <div className="m-stat"><b>{fmt(data.matrices.length)}</b><span>Matrizes no cálculo</span></div>
          </div>

          {data.matrices.map(m => {
            const t = matrixTotals(m, ideal);
            return (
              <section key={m.matrixId} aria-label={`Dimensionamento de ${m.matrixLabel}`}>
                <h4 className="m-course">
                  {m.matrixLabel} <span className="m-pill published">Publicada v{m.matrixVersion}</span>
                  <small>{fmt(m.students)} alunos com histórico nesta matriz</small>
                </h4>
                <div className="m-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Componente</th><th>Período</th><th>CH</th>
                        <th>Já aprovaram</th><th>Reprovaram (sem aprovar)</th>
                        <th>Não cursaram</th><th>Demanda</th><th>Turmas</th>
                      </tr>
                    </thead>
                    <tbody>
                      {m.components.map(c => (
                        <tr key={c.componentId}>
                          <td><strong>{c.name}</strong> <span className="m-soft">({c.code})</span></td>
                          <td>{c.period}º</td>
                          <td>{fmt(c.hoursTotal)}h</td>
                          <td>{fmt(c.approved)}</td>
                          <td>{fmt(c.failed)}</td>
                          <td>{fmt(c.notTaken)}</td>
                          <td><strong>{fmt(c.demand)}</strong></td>
                          <td><strong>{fmt(classesNeeded(c.demand, ideal))}</strong></td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td colSpan={3}><strong>Total da matriz</strong></td>
                        <td><strong>{fmt(t.approved)}</strong></td>
                        <td><strong>{fmt(t.failed)}</strong></td>
                        <td><strong>{fmt(t.notTaken)}</strong></td>
                        <td><strong>{fmt(t.demand)}</strong></td>
                        <td><strong>{fmt(t.classesNeeded)}</strong></td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
                {m.complementary.length > 0 && (
                  <p className="m-soft" style={{ fontSize: 13.5 }}>
                    Atividades complementares não formam turma e ficam fora do cálculo acima
                    (contadas à parte): {m.complementary.map(ac =>
                      `${ac.name} — ${fmt(ac.approved)} aluno(s) já cumpriram`).join(' · ')}.
                  </p>
                )}
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}
