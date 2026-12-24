import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  buildCourseBatches, classLabel, filterOffers, sharedOfferIds, suggestCourse,
  type CourseBatch, type CourseOption, type Offer, type OfferView, type ParsedAllocationFile,
} from '@/lib/professor-turma';
import {
  confirmBatch, decideOffer, listOffers, previewBatch, readAllocationFile, revertOffer,
  type BatchPreview,
} from '@/lib/professor-turma-api';
import { paginateTranscripts } from '@/lib/historicos-lista';

const STATUS_LABEL: Record<string, string> = {
  automatico: 'Localizada na matriz', por_matriz: 'Localizada em mais de uma matriz',
  validado: 'Confirmada manualmente', pendencia: 'Pendente', revertido: 'Revertida',
};
const REASON_LABEL: Record<string, string> = {
  periodo_divergente: 'período da turma diferente do período na matriz',
  ambiguo: 'mais de um componente possível na mesma matriz',
  sem_componente: 'disciplina não encontrada nas matrizes publicadas',
  sem_matriz: 'curso sem matriz publicada',
  docente_ambiguo: 'docente com nome repetido no cadastro',
};
const VIEWS: [OfferView, string][] = [
  ['todas', 'Todas'], ['pendencia', 'Pendentes'],
  ['titularidade', 'Mais de um vínculo na turma'], ['sem_cadastro', 'Docente sem cadastro'],
];
const PAGE_SIZE = 25;
const message = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
const hoursLabel = (o: Offer) => (o.hoursMin == null ? '—'
  : o.hoursMin === o.hoursMax ? `${o.hoursMin}h` : `${o.hoursMin}h a ${o.hoursMax}h, conforme a matriz`);

/** Professor × turma (Vértice Gestão, fatia 1.3): importa a alocação do
 * semestre com prévia por curso e mostra quem leciona o quê, em qual
 * turma. É a base do diário de classe. */
export default function ProfessorTurma({ institutionId, courses, canWrite }: {
  institutionId: string; courses: CourseOption[]; canWrite: boolean;
}) {
  const [offers, setOffers] = useState<Offer[] | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<ParsedAllocationFile | null>(null);
  const [filename, setFilename] = useState('');
  const [semester, setSemester] = useState('');
  const [courseMap, setCourseMap] = useState<Record<string, string>>({});
  const [previews, setPreviews] = useState<{ batch: CourseBatch; preview: BatchPreview }[] | null>(null);
  const [query, setQuery] = useState('');
  const [courseId, setCourseId] = useState('');
  const [classCode, setClassCode] = useState('');
  const [view, setView] = useState<OfferView>('todas');
  const [page, setPage] = useState(1);

  const reload = useCallback(async () => {
    try { setOffers((await listOffers(institutionId)).offers); }
    catch (e) { setError(message(e, 'Falha ao listar os vínculos.')); }
  }, [institutionId]);
  useEffect(() => { void reload(); }, [reload]);

  async function run(fn: () => Promise<string>) {
    setBusy(true); setError(''); setNotice('');
    try { setNotice(await fn()); } catch (e) { setError(message(e, 'Operação recusada.')); }
    finally { setBusy(false); }
  }

  const courseName = (id: string) => courses.find(c => c.id === id)?.name ?? id;
  const fileCourses = useMemo(() => Array.from(new Set((file?.allocations ?? []).map(a => a.courseName)))
    .map(name => ({ name, count: file!.allocations.filter(a => a.courseName === name).length,
      suggestion: suggestCourse(name, courses) })), [file, courses]);
  const packed = useMemo(() => (file ? buildCourseBatches(file, courseMap) : null), [file, courseMap]);
  const semesterOk = /^\d{4}\/[12]$/.test(semester);

  const onFile = (f: File) => run(async () => {
    setPreviews(null); setFile(null);
    const parsed = await readAllocationFile(f);
    setFile(parsed); setFilename(f.name); setSemester(parsed.semester);
    const map: Record<string, string> = {};
    for (const a of parsed.allocations) {
      const s = suggestCourse(a.courseName, courses);
      if (s?.exact) map[a.courseName] = s.courseId;
    }
    setCourseMap(map);
    return `Leitura pronta: ${parsed.allocations.length} vínculo(s) e ${parsed.teachers.length} docente(s). Nada foi salvo.`;
  });

  const onPreview = () => run(async () => {
    setPreviews(null);
    const out: { batch: CourseBatch; preview: BatchPreview }[] = [];
    for (const batch of packed!.batches) out.push({ batch, preview: await previewBatch(institutionId, semester, batch) });
    setPreviews(out);
    return 'Prévia calculada pelo servidor. Confira antes de confirmar.';
  });

  const onConfirm = () => run(async () => {
    const saved: string[] = [];
    try {
      for (const { batch } of previews!) {
        await confirmBatch(institutionId, semester, batch);
        saved.push(courseName(batch.courseId));
      }
    } catch (e) {
      await reload();
      throw new Error(`${message(e, 'Falha na gravação.')} Confirmados antes da falha: ${saved.length} de ${previews!.length} curso(s)`
        + `${saved.length ? ` (${saved.join('; ')})` : ''}. Repetir a importação é seguro: não duplica vínculos.`);
    }
    const total = previews!.reduce((n, p) => n + p.batch.allocations.length, 0);
    setPreviews(null); setFile(null);
    await reload();
    return `Importação confirmada: ${total} vínculo(s) em ${saved.length} curso(s).`;
  });

  const shared = useMemo(() => sharedOfferIds(offers ?? []), [offers]);
  const offerCourses = useMemo(() => Array.from(new Map((offers ?? []).map(o => [o.courseId, o.courseName]))), [offers]);
  const classes = useMemo(() => Array.from(new Set((offers ?? [])
    .filter(o => o.courseId === courseId && o.classCode).map(o => o.classCode!))).sort(), [offers, courseId]);
  const filtered = useMemo(() => filterOffers(offers ?? [], { query, courseId, classCode, view }, shared),
    [offers, query, courseId, classCode, view, shared]);
  const paged = paginateTranscripts(filtered, page, PAGE_SIZE);
  const count = (fn: (o: Offer) => unknown) => new Set((offers ?? []).map(fn).filter(Boolean)).size;
  const filter = (apply: () => void) => { apply(); setPage(1); };

  return (
    <section aria-label="Professores e turmas">
      <p className="m-soft">Quem leciona o quê, em qual turma. A planilha de alocação é a fonte: divergência vira
        pendência, e nada é corrigido em silêncio. O e-ORBIT não é alterado.</p>
      {error && <p role="alert" className="m-error">{error}</p>}
      {notice && <p role="status" className="m-notice">{notice}</p>}

      {canWrite && (
        <div className="m-panel" aria-label="Importar alocação">
          <h4>Importar alocação do semestre</h4>
          <div className="m-actions" style={{ flexWrap: 'wrap', gap: 12, marginLeft: 0 }}>
            <label className="m-field">Planilha (.xlsx)
              <input type="file" accept=".xlsx" disabled={busy} aria-label="Planilha de alocação"
                onChange={e => { const f = e.target.files?.[0]; if (f) void onFile(f); }} /></label>
            {file && <label className="m-field">Semestre letivo
              <input value={semester} aria-label="Semestre da alocação" placeholder="2026/2" disabled={busy}
                onChange={e => { setSemester(e.target.value.trim()); setPreviews(null); }} /></label>}
          </div>
          {file && packed && (
            <>
              {file.problems.length > 0 && (
                <div role="alert" className="m-error">
                  A planilha tem {file.problems.length} problema(s). Corrija e envie de novo:
                  <ul>{file.problems.slice(0, 10).map(p => <li key={p}>{p}</li>)}</ul>
                  {file.problems.length > 10 && <>e mais {file.problems.length - 10}.</>}
                </div>)}
              <h4 style={{ marginTop: 16 }}>Cursos da planilha</h4>
              <div className="m-scroll"><table>
                <thead><tr><th>Na planilha</th><th>Vínculos</th><th>Curso no portal</th></tr></thead>
                <tbody>{fileCourses.map(c => (
                  <tr key={c.name}><td>{c.name}</td><td>{c.count}</td><td>
                    <select aria-label={`Curso no portal para ${c.name}`} value={courseMap[c.name] ?? ''} disabled={busy}
                      onChange={e => { setCourseMap(m => ({ ...m, [c.name]: e.target.value })); setPreviews(null); }}>
                      <option value="">Não importar</option>
                      {courses.map(o => <option key={o.id} value={o.id}>{o.name}{o.code ? ` · cód. ${o.code}` : ''}{o.hasPublishedMatrix ? '' : ' (sem matriz publicada)'}</option>)}
                    </select>
                    {!courseMap[c.name] && c.suggestion && (
                      <button type="button" className="m-btn" disabled={busy}
                        onClick={() => { setCourseMap(m => ({ ...m, [c.name]: c.suggestion!.courseId })); setPreviews(null); }}>
                        Usar sugestão: {courseName(c.suggestion.courseId)}</button>)}
                  </td></tr>))}</tbody>
              </table></div>
              {packed.unmapped.length > 0 && (
                <p className="m-warnbox">Sem curso definido, não serão importados: {packed.unmapped.join('; ')}.</p>)}
              <div className="m-actions" style={{ marginLeft: 0 }}>
                <button type="button" className="m-btn" onClick={() => void onPreview()}
                  disabled={busy || !semesterOk || file.problems.length > 0 || packed.batches.length === 0}>Calcular prévia</button>
                {previews && <button type="button" className="m-btn primary" disabled={busy}
                  onClick={() => void onConfirm()}>Confirmar importação</button>}
              </div>
              {!semesterOk && <p className="m-soft">Informe o semestre no formato 2026/2.</p>}
            </>
          )}
          {previews && (
            <div className="m-scroll" aria-label="Prévia por curso"><table>
              <caption>{filename} · {semester} · nada foi salvo ainda</caption>
              <thead><tr><th>Curso</th><th>Vínculos</th><th>Em uma matriz</th><th>Em várias matrizes</th><th>Pendentes</th><th>Já gravados</th><th>Gravados e ausentes do arquivo</th></tr></thead>
              <tbody>{previews.map(({ batch, preview }) => (
                <tr key={batch.courseId}><td>{courseName(batch.courseId)}</td><td>{batch.allocations.length}</td>
                  <td>{preview.plan.summary.automatic}</td><td>{preview.plan.summary.perMatrix ?? '—'}</td>
                  <td>{preview.plan.summary.pendency}</td><td>{preview.alreadySaved ?? '—'}</td>
                  <td>{preview.missingFromFile ?? '—'}</td></tr>))}</tbody>
            </table></div>)}
        </div>)}

      {offers === null ? (!error && <p role="status">Carregando vínculos…</p>) : offers.length === 0 ? (
        <p role="status" className="m-empty">Nenhum vínculo importado ainda.</p>
      ) : (
        <div className="m-panel" aria-label="Vínculos professor e turma" style={{ marginTop: 12 }}>
          <div className="m-summary" aria-label="Resumo dos vínculos">
            <div className="m-stat info"><b>{offers.length}</b><span>Vínculos</span></div>
            <div className="m-stat info"><b>{count(o => `${o.semester}|${o.courseId}|${o.classCode}`)}</b><span>Turmas</span></div>
            <div className="m-stat info"><b>{count(o => o.teacherId)}</b><span>Docentes</span></div>
            <div className="m-stat warn"><b>{offers.filter(o => o.status === 'pendencia').length}</b><span>Pendentes</span></div>
            <div className="m-stat warn"><b>{shared.size}</b><span>Vínculos com titular a definir</span></div>
          </div>
          <div className="m-toolbar">
            <label className="m-field">Buscar disciplina, professor ou turma
              <input type="search" value={query} aria-label="Buscar vínculos" onChange={e => filter(() => setQuery(e.target.value))} /></label>
            <label className="m-field">Curso
              <select value={courseId} aria-label="Filtrar vínculos por curso"
                onChange={e => filter(() => { setCourseId(e.target.value); setClassCode(''); })}>
                <option value="">Todos os cursos</option>
                {offerCourses.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
              </select></label>
            {courseId && <label className="m-field">Turma
              <select value={classCode} aria-label="Filtrar vínculos por turma" onChange={e => filter(() => setClassCode(e.target.value))}>
                <option value="">Todas as turmas</option>
                {classes.map(c => <option key={c} value={c}>{classLabel(c)}</option>)}
              </select></label>}
            <label className="m-field">Situação
              <select value={view} aria-label="Filtrar vínculos por situação" onChange={e => filter(() => setView(e.target.value as OfferView))}>
                {VIEWS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
              </select></label>
          </div>
          <p className="m-soft" role="status">{filtered.length === 0 ? 'Nenhum vínculo neste recorte.'
            : `Mostrando ${paged.from}–${paged.to} de ${paged.total}.`}</p>
          {paged.items.map(o => (
            <article key={o.id} className="m-card">
              <div className="m-card-main">
                <div className="m-card-title">{o.disciplineName}</div>
                <div className="m-meta">{o.courseName} · Turma {classLabel(o.classCode)}{o.period ? ` · ${o.period}º período` : ''} · {o.semester}</div>
                <div className="m-meta"><b>{o.teacherName ?? 'Docente a definir'}</b>
                  {!o.teacherRegistered && ' · docente sem cadastro na fonte'}
                  {shared.has(o.id) && ' · mais de um vínculo nesta turma e disciplina: titular a definir'}</div>
                <div className="m-meta">{STATUS_LABEL[o.status] ?? o.status}
                  {o.status === 'pendencia' && `: ${REASON_LABEL[o.reason ?? ''] ?? 'vínculo desfeito, aguarda decisão'}`} · vínculo {o.allocationCode}</div>
                {canWrite && o.status === 'pendencia' && (o.candidates ?? []).map(c => (
                  <button key={c.componentId} type="button" className="m-btn" disabled={busy}
                    onClick={() => void run(async () => { await decideOffer(institutionId, o.id, c.componentId); await reload(); return 'Vínculo confirmado e registrado na auditoria.'; })}>
                    Confirmar {c.code} · {c.name} ({c.period ?? '—'}º período, {c.hours ?? '—'}h, {c.matrixLabel} v{c.matrixVersion})</button>))}
                {canWrite && o.status === 'validado' && (
                  <button type="button" className="m-btn" disabled={busy}
                    onClick={() => void run(async () => { await revertOffer(institutionId, o.id); await reload(); return 'Confirmação desfeita e registrada na auditoria.'; })}>
                    Desfazer confirmação</button>)}
              </div>
              <div className="m-nums"><div><b>{hoursLabel(o)}</b><span>Carga horária</span></div></div>
            </article>))}
          {paged.pageCount > 1 && (
            <nav className="m-actions" aria-label="Paginação dos vínculos" style={{ marginLeft: 0, alignItems: 'center' }}>
              <button type="button" className="m-btn" disabled={paged.page <= 1} onClick={() => setPage(paged.page - 1)}>Anterior</button>
              <span className="m-soft">Página {paged.page} de {paged.pageCount}</span>
              <button type="button" className="m-btn" disabled={paged.page >= paged.pageCount} onClick={() => setPage(paged.page + 1)}>Próxima</button>
            </nav>)}
        </div>)}
    </section>
  );
}
