import { useCallback, useEffect, useState } from 'react';
import {
  confirmAttendanceImport, getStudentAttendance, listCourseAttendance, previewAttendanceImport,
  readAttendanceSummaryFile,
  type AttendanceImportPreview, type AttendanceImportResult, type CourseAttendanceList,
  type StudentAttendanceRow,
} from '@/lib/frequencia-resumo-final-api';
import {
  computeAbsencePercent, summarizeAttendanceEntries,
  type ParsedAttendanceSummary,
} from '@/lib/frequencia-resumo-final';

/** Rótulos das situações do Resumo final (AP/RF/TR na fonte; RF aqui é
 * SITUAÇÃO — reprovado por falta —, distinto da nota RF). */
const ATTENDANCE_SITUATION_LABEL: Record<string, string> = {
  AP: 'Aprovado', RF: 'Reprovado por falta', RN: 'Reprovado por nota',
  TR: 'Trancado', CU: 'Cursando', DP: 'Dependência', OU: 'Outra',
};
const MATCH_REASON_LABEL: Record<string, string> = {
  sem_componente: 'nenhum componente das matrizes publicadas do curso casa por código nem por nome',
  ambiguo: 'mais de um componente casa — casamento ambíguo',
};

const STUDENT_MATCH_REASON_LABEL: Record<string, string> = {
  codigo_nome_divergem: 'código e nome apontam disciplinas diferentes na matriz do aluno',
  ambiguo: 'mais de um componente possível na matriz do aluno',
  sem_componente: 'disciplina não encontrada na matriz do aluno',
  mais_de_uma_matriz: 'aluno com históricos em mais de uma matriz',
  sem_historico: 'aluno sem histórico importado',
};

function situationSummary(bySituation: Record<string, number>): string {
  return Object.entries(bySituation)
    .map(([s, n]) => `${ATTENDANCE_SITUATION_LABEL[s] ?? s}: ${n}`).join(' · ');
}

/** Frequência consolidada — importação do Resumo final do e-ORBIT
 * (Fase 0.1 do roadmap 360). Uma página do Resumo final = uma
 * disciplina (curso × semestre × turma × professor): a leitura é
 * local, a prévia é do servidor (casamento da disciplina com as
 * matrizes publicadas) e a confirmação substitui a importação
 * anterior da mesma chave. Sem a migração 20261223120000, as chamadas
 * devolvem o erro do servidor e nada é alterado. */
export default function FrequenciaResumoFinal({ institutionId, courses = [], canWrite }: {
  institutionId: string; courses?: { id: string; name: string }[]; canWrite: boolean;
}) {
  const [courseId, setCourseId] = useState('');
  const [semester, setSemester] = useState('');
  const [fileState, setFileState] = useState<{ parsed: ParsedAttendanceSummary; sha256: string; filename: string } | null>(null);
  const [preview, setPreview] = useState<AttendanceImportPreview | null>(null);
  const [result, setResult] = useState<AttendanceImportResult | null>(null);
  const [list, setList] = useState<CourseAttendanceList | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const reloadList = useCallback(async (course: string) => {
    if (!course) { setList(null); return; }
    try { setList(await listCourseAttendance(institutionId, course)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Falha ao listar os Resumos finais do curso.'); }
  }, [institutionId]);

  useEffect(() => { setList(null); if (courseId) void reloadList(courseId); }, [courseId, reloadList]);

  async function run(fn: () => Promise<string>) {
    setBusy(true); setError('');
    try { setNotice(await fn()); } catch (e) { setError(e instanceof Error ? e.message : 'Operação recusada.'); }
    finally { setBusy(false); }
  }

  async function onFile(file: File) {
    setPreview(null); setResult(null); setNotice('');
    await run(async () => {
      const { parsed, sha256 } = await readAttendanceSummaryFile(file);
      setFileState({ parsed, sha256, filename: file.name });
      if (!semester && parsed.semester) setSemester(parsed.semester);
      return `Leitura pronta: ${parsed.entries.length} aluno(s) — ${parsed.disciplineCode ? `${parsed.disciplineCode} · ` : ''}${parsed.disciplineName || 'disciplina sem nome'}.`;
    });
  }

  function buildInput() {
    if (!fileState) return null;
    const p = fileState.parsed;
    return {
      semester: semester || p.semester,
      disciplineCode: p.disciplineCode, disciplineName: p.disciplineName,
      teacherName: p.teacherName || undefined, classCode: p.classCode || undefined,
      lessonsTotal: p.lessonsTotal, sourceFilename: fileState.filename,
      sourceSha256: fileState.sha256, entries: p.entries,
    };
  }

  const totals = fileState ? summarizeAttendanceEntries(fileState.parsed.entries) : null;
  const blockedByIssues = (preview?.issues.length ?? 0) > 0;

  return (
    <div className="m-panel" aria-label="Frequência — Resumo final do e-ORBIT" style={{ marginTop: 12 }}>
      <h4>📋 Frequência — Resumo final do e-ORBIT</h4>
      <p className="m-soft">
        Consolidação da frequência por disciplina (Fase 0.1): importe a página
        “Imprimir - Resumo final” do diário eletrônico (PDF da impressão ou HTML salvo) —
        uma página por disciplina/turma. Traz faltas totais, AV1, AV2, EF, MF, a nota RF e a
        situação de cada aluno; o percentual de faltas é calculado das aulas dadas declaradas
        na página ou, sem elas, da CH do componente casado. Reimportar a mesma
        disciplina/turma/professor no semestre substitui a leitura anterior.
      </p>
      {error && <p role="alert" className="m-error">{error}</p>}
      {notice && <p role="status" className="m-notice">{notice}</p>}

      <div className="m-actions" style={{ flexWrap: 'wrap', gap: 12 }}>
        <label className="m-field">Curso
          <select aria-label="Curso do Resumo final" value={courseId}
            onChange={e => { setCourseId(e.target.value); setPreview(null); setResult(null); }}>
            <option value="">Selecione…</option>
            {courses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>
        <label className="m-field">Semestre letivo
          <input aria-label="Semestre letivo do Resumo final" value={semester}
            onChange={e => setSemester(e.target.value)} placeholder="2026/2" /></label>
        {canWrite && (
          <label className="m-field">Arquivo do Resumo final (PDF ou HTML)
            <input type="file" accept=".pdf,.html,.htm,.txt,application/pdf,text/html" disabled={busy}
              aria-label="Arquivo do Resumo final"
              onChange={e => { const f = e.target.files?.[0]; if (f) void onFile(f); }} /></label>
        )}
      </div>

      {fileState && totals && (
        <div aria-label="Leitura do Resumo final">
          <div className="m-summary">
            <div className="m-stat info"><b>{totals.students}</b><span>Alunos lidos</span></div>
            <div className="m-stat warn"><b>{totals.totalAbsences}</b><span>Faltas (soma)</span></div>
            <div className="m-stat bad"><b>{totals.rfCount}</b><span>Reprovados por falta (situação)</span></div>
            <div className="m-stat info"><b>{totals.averageFinalGrade != null ? totals.averageFinalGrade.toFixed(2) : '—'}</b><span>Média das MF</span></div>
          </div>
          <p className="m-soft">
            {fileState.parsed.disciplineCode ? `${fileState.parsed.disciplineCode} · ` : ''}
            {fileState.parsed.disciplineName}
            {fileState.parsed.teacherName ? ` · Prof. ${fileState.parsed.teacherName}` : ''}
            {fileState.parsed.classCode ? ` · Turma ${fileState.parsed.classCode}` : ''}
            {fileState.parsed.lessonsTotal ? ` · ${fileState.parsed.lessonsTotal} aulas dadas` : ' · aulas dadas não declaradas na página'}
            {' · '}{situationSummary(totals.bySituation)}
          </p>
          {fileState.parsed.warnings.map(w => <p key={w} className="m-warnbox">{w}</p>)}
          {canWrite && (
            <div className="m-actions">
              <button type="button" className="m-btn" disabled={busy || !courseId || !(semester || fileState.parsed.semester)}
                onClick={() => void run(async () => {
                  const input = buildInput(); if (!input) return 'Nada para prever.';
                  setResult(null);
                  setPreview(await previewAttendanceImport(institutionId, courseId, input));
                  return 'Prévia calculada pelo servidor — confira o casamento da disciplina antes de confirmar.';
                })}>Calcular prévia</button>
              {preview && (
                <button type="button" className="m-btn primary" disabled={busy || blockedByIssues}
                  onClick={() => void run(async () => {
                    const input = buildInput(); if (!input) return 'Nada para confirmar.';
                    const r = await confirmAttendanceImport(institutionId, courseId, input);
                    setResult(r); setPreview(null);
                    await reloadList(courseId);
                    return r.replaced
                      ? `Importação substituída: ${r.students} aluno(s) gravados.`
                      : `Importação confirmada: ${r.students} aluno(s) gravados.`;
                  })}>Confirmar importação</button>
              )}
            </div>
          )}
        </div>
      )}

      {preview && (
        <div aria-label="Prévia da importação do Resumo final">
          <h4 style={{ marginTop: 16 }}>Prévia do servidor</h4>
          <p className="m-soft">
            {preview.courseName} · {preview.semester} · {preview.students} aluno(s) · {preview.totalAbsences} falta(s) no total
            {' · '}{situationSummary(preview.bySituation)}
          </p>
          {preview.studentMatch && (
            <p className={preview.studentMatch.pending > 0 ? 'm-warnbox' : 'm-soft'} aria-label="Casamento por aluno">
              Casamento pela matriz de cada aluno: <b>{preview.studentMatch.matched} de {preview.students}</b>.
              {Object.entries(preview.studentMatch.byReason).map(([reason, n]) =>
                ` ${STUDENT_MATCH_REASON_LABEL[reason] ?? reason}: ${n}.`)}
              {preview.studentMatch.pending > 0 && ' As faltas e notas desses alunos são gravadas; o vínculo com a matriz fica pendente.'}
            </p>)}
          {preview.studentMatch && preview.studentMatch.withoutTranscript === 0 ? null
            : preview.match.status === 'automatico' ? (
            <p className="m-soft">
              Disciplina casada com a matriz publicada: <b>{preview.match.componentCode} · {preview.match.componentName}</b>
              {preview.match.componentHours ? ` (${preview.match.componentHours}h` : ''}
              {preview.match.matrixLabel ? ` — ${preview.match.matrixLabel} v${preview.match.matrixVersion}` : ''}
              {preview.match.componentHours ? ')' : ''} — regra: {preview.match.rule === 'codigo_exato' ? 'código exato único' : 'nome + candidato único'}.
            </p>
          ) : (
            <p className="m-warnbox">
              Disciplina SEM casamento único com a matriz publicada
              ({MATCH_REASON_LABEL[preview.match.reason ?? ''] ?? preview.match.reason ?? 'motivo não informado'}).
              A importação grava mesmo assim, como pendência de casamento: as faltas e as notas
              ficam na trajetória, sem percentual calculado pela CH até o casamento existir.
            </p>
          )}
          {preview.existing && (
            <p className="m-warnbox">
              Já existe uma importação desta disciplina/turma/professor neste semestre
              ({preview.existing.students} aluno(s)). Confirmar SUBSTITUI as linhas dela —
              a auditoria guarda os contadores de cada importação.
            </p>
          )}
          {preview.issues.length > 0 && (
            <p role="alert" className="m-error">
              A leitura tem problemas e a confirmação fica bloqueada: {preview.issues.map(i =>
                i.kind === 'matricula_duplicada_no_arquivo' ? `matrícula ${i.enrollment ?? ''} duplicada no arquivo`
                : i.kind === 'sem_matricula' ? 'linha sem matrícula'
                : i.kind === 'sem_nome' ? `linha sem nome (${i.enrollment ?? '?'})`
                : `situação desconhecida (${i.enrollment ?? '?'})`).join('; ')}.
            </p>
          )}
          {result && <p role="status" className="m-notice">Importação gravada: {result.students} aluno(s), casamento {result.matchStatus}.</p>}
        </div>
      )}

      {list && (
        <div aria-label="Resumos finais importados do curso">
          <h4 style={{ marginTop: 16 }}>Resumos finais importados — {list.courseName}</h4>
          {list.imports.length === 0
            ? <p className="m-soft">Nenhum Resumo final importado para este curso ainda.</p> : (
            <div className="m-scroll"><table>
              <thead><tr><th>Semestre</th><th>Disciplina</th><th>Professor</th><th>Turma</th><th>Componente</th><th>Alunos</th><th>Casados pela matriz do aluno</th><th>Faltas</th><th>Situações</th><th>Importado em</th></tr></thead>
              <tbody>{list.imports.map(i => (
                <tr key={i.id}><td>{i.semester}</td>
                  <td>{i.disciplineCode ? `${i.disciplineCode} · ` : ''}{i.disciplineName}</td>
                  <td>{i.teacherName ?? '—'}</td><td>{i.classCode ?? '—'}</td>
                  <td>{i.componentCode ? `${i.componentCode} (${i.componentHours ?? '—'}h)`
                    : i.matchedStudents ? 'Varia conforme a matriz do aluno' : 'Pendente de casamento'}</td>
                  <td>{i.students}</td><td>{i.matchedStudents ?? '—'}</td><td>{i.totalAbsences}</td>
                  <td>{situationSummary(i.bySituation)}</td>
                  <td>{new Date(i.updatedAt).toLocaleDateString('pt-BR')}</td></tr>))}
              </tbody></table></div>
            )}
          <p className="m-soft">{list.summary.imports} importação(ões) · {list.summary.students} aluno(s) distinto(s) · {list.summary.totalAbsences} falta(s) no total.</p>
        </div>
      )}
    </div>
  );
}

/** Visão por aluno na trajetória: disciplinas do Resumo final da
 * matrícula (faltas, percentual, notas e situação por disciplina).
 * A carga é sob demanda (botão) — sem a migração ou sem importação,
 * mostra a mensagem e não interfere no restante da trajetória.
 * É a mesma fonte (ação student_view) que a fatia seguinte da área de
 * Fantasmas consumirá por matrícula. */
export function FrequenciaAlunoPanel({ institutionId, enrollment }: {
  institutionId: string; enrollment: string;
}) {
  const [rows, setRows] = useState<StudentAttendanceRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function load() {
    setBusy(true); setError('');
    try { setRows((await getStudentAttendance(institutionId, enrollment)).rows); }
    catch (e) { setError(e instanceof Error ? e.message : 'Falha ao carregar a frequência.'); }
    finally { setBusy(false); }
  }

  return (
    <div aria-label="Frequência e situação — Resumo final">
      <h4 style={{ marginTop: 16 }}>Frequência e situação (Resumo final do e-ORBIT)</h4>
      {rows === null ? (
        <>
          <button type="button" className="m-btn" disabled={busy} onClick={() => void load()}>
            Carregar frequência e situação</button>
          {error && <p role="alert" className="m-error">{error}</p>}
        </>
      ) : rows.length === 0 ? (
        <p className="m-soft">Nenhum Resumo final importado para esta matrícula.</p>
      ) : (
        <div className="m-scroll"><table>
          <thead><tr><th>Semestre</th><th>Curso</th><th>Disciplina</th><th>Faltas</th><th>% faltas</th><th>AV1</th><th>AV2</th><th>EF</th><th>MF</th><th>RF (nota)</th><th>Situação</th></tr></thead>
          <tbody>{rows.map(r => {
            const pct = computeAbsencePercent(r.absences, r.lessonsTotal, r.componentHours);
            return (
              <tr key={`${r.importId}-${r.disciplineCode}-${r.semester}`}>
                <td>{r.semester}</td><td>{r.courseName}</td>
                <td>{r.disciplineCode ? `${r.disciplineCode} · ` : ''}{r.disciplineName}</td>
                <td>{r.absences ?? '—'}</td>
                <td>{pct != null ? `${pct.toFixed(1).replace('.', ',')}%` : '—'}
                  {r.matchReason && r.matchReason !== 'sem_historico' && (
                    <span className="m-soft"> (pendente: {STUDENT_MATCH_REASON_LABEL[r.matchReason] ?? r.matchReason})</span>)}</td>
                <td>{r.av1 ?? '—'}</td><td>{r.av2 ?? '—'}</td><td>{r.ef ?? '—'}</td>
                <td>{r.mf ?? '—'}</td><td>{r.rfGrade ?? '—'}</td>
                <td>{ATTENDANCE_SITUATION_LABEL[r.situation] ?? r.situation} ({r.situation})</td></tr>);
          })}
          </tbody></table></div>
      )}
      {rows !== null && rows.length > 0 && (
        <p className="m-soft">Percentual de faltas = faltas ÷ aulas dadas declaradas no Resumo final; sem elas, ÷ CH do componente casado. Sem denominador, o percentual não é calculado.</p>
      )}
    </div>
  );
}
