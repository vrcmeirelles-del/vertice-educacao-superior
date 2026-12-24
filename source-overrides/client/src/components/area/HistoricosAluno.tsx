import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MatrixSummary } from '@/lib/matrizes-integralizacao-api';
import {
  computeJubilamentoControl, computeTrajectory, entryCategory, matchEntries, regularDurationSemesters, situationLabel,
  type MatchResult, type ParsedTranscript,
} from '@/lib/historicos-aluno';
import {
  applyMatrixMigration, applyRematch, applyTranscriptRefresh, applyTranscriptRelink, decidePendency, getTranscript, importTranscript, listTranscripts,
  previewMatrixMigration, previewTranscriptRefresh, previewTranscriptRelink, previewRematch, readTranscriptPdf, revertMatch,
  type MatrixMigrationPreview, type RematchPreview, type RematchRule, type RematchRuleFull, type TranscriptDetail,
  type TranscriptRefreshInput, type TranscriptRefreshPreview, type TranscriptRefreshResult,
  type TranscriptRelinkPreview, type TranscriptSummary,
} from '@/lib/historicos-aluno-api';
import {
  classifyBatchFiles, classifyRefreshPreview, runBatchApply, summarizeBatch, summarizeBatchApply,
  type BatchClassification, type BatchFileInput, type BatchPreviewItem,
} from '@/lib/historicos-lote';

/** Linha da prévia consolidada do lote: a classificação do arquivo
 * (lib historicos-lote), a prévia do servidor quando há, e a fase da
 * linha na tela (prévia em cálculo → pronta → aplicando → desfecho). */
interface BatchRowState {
  key: string;
  item: BatchPreviewItem;
  phase: 'previa' | 'pronto' | 'aplicando' | 'aplicado' | 'falhou' | 'pulado' | 'nao_tentado';
  /** Motivo quando a prévia foi recusada ou o item falhou/foi pulado. */
  message?: string;
  result?: TranscriptRefreshResult;
}
const BATCH_KIND_LABEL: Record<Exclude<BatchClassification['kind'], 'unico'>, string> = {
  erro_leitura: 'Erro de leitura',
  sem_historico: 'Sem histórico — usar a importação normal',
  ambiguo: 'Ambíguo — mais de um histórico com esta matrícula; tratar individualmente',
  duplicado_lote: 'Matrícula repetida neste lote — um arquivo por matrícula',
};
function batchStatusLabel(row: BatchRowState): string {
  if (row.phase === 'aplicado') {
    return `Aplicado — ${row.result?.added ?? 0} recuperada(s), ${row.result?.codeCorrections ?? 0} código(s) corrigido(s)`;
  }
  if (row.phase === 'falhou') return `Falhou — ${row.message ?? 'operação recusada'}`;
  if (row.phase === 'nao_tentado') return row.message ?? 'Não tentado — lote interrompido';
  if (row.phase === 'pulado') return row.message ?? 'Pulado';
  if (row.phase === 'aplicando') return 'Aplicando…';
  const c = row.item.classification;
  if (c.kind !== 'unico') {
    return c.kind === 'erro_leitura' ? `Erro de leitura — ${c.message}` : BATCH_KIND_LABEL[c.kind];
  }
  if (row.phase === 'previa') return 'Calculando prévia…';
  if (row.message) return `Prévia recusada — ${row.message}`;
  switch (row.item.previewStatus) {
    case 'aplicavel': return 'Pronto para aplicar';
    case 'ja_atualizado': return 'Já atualizado — nada a recuperar';
    case 'bloqueado': return 'Bloqueado — disciplina(s) não reencontrada(s); conferir individualmente';
    default: return '—';
  }
}

const REMATCH_RULE_LABEL: Record<RematchRule, string> = {
  codigo_exato: 'Código exato único',
  code_period: 'Código duplicado → período cursado',
  code_name: 'Código duplicado → nome + CH',
  name_cross_code: 'Nome + CH + período (código de outra geração)',
};
/** Rótulos do RECASAMENTO: as 4 regras + equivalência publicada
 * (migração 20261222210000). Migração e re-vinculação não leem
 * conjuntos e seguem com REMATCH_RULE_LABEL. */
const REMATCH_RULE_LABEL_FULL: Record<RematchRuleFull, string> = {
  ...REMATCH_RULE_LABEL,
  equivalencia_publicada: 'Equivalência publicada (conjunto homologado)',
};
const MATCH_RULE_LABEL: Record<string, string> = {
  codigo_exato: 'Código exato', nome_ch: 'Nome + CH',
  code_period: 'Código + período', code_name: 'Código + nome/CH',
  name_cross_code: 'Nome + CH + período', divergente: 'Divergente',
  equivalencia_publicada: 'Equivalência publicada',
};
import {
  coursesWithoutTranscripts, filterTranscripts, lookupStudents, paginateTranscripts, summarizeTranscripts,
  withMigrationTargetRows,
  type EmptyCourseMatrixState, type MatrixTranscriptSummary, type SituationFilter,
} from '@/lib/historicos-lista';
import {
  analyzeGhosts, filterGhostFindings, paginateGhostFindings, GHOST_CATEGORIES, GHOST_CATEGORY_META,
  type GhostCategoryId,
} from '@/lib/historicos-fantasmas';
import {
  describeGhostEvidence, readGhostEvidence, withGhostSituations,
  EVIDENCE_READINGS, EVIDENCE_READING_LABEL, type EvidenceReading, type GhostEvidence,
} from '@/lib/historicos-fantasmas-evidencia';
import { getGhostEvidence } from '@/lib/historicos-fantasmas-evidencia-api';
import {
  filterRelinkRows, paginateRelinkRows, relinkDestinationOptions, relinkOriginOptions,
  summarizeRelinkRows, validateRelinkPair,
} from '@/lib/historicos-revinculacao';
import FrequenciaResumoFinal, { FrequenciaAlunoPanel } from '@/components/area/FrequenciaResumoFinal';

const EMPTY_COURSE_MATRIX_LABEL: Record<EmptyCourseMatrixState, string> = {
  publicada: 'Matriz publicada',
  rascunho: 'Matriz em rascunho',
  arquivada: 'Só matriz arquivada',
  sem_matriz: 'Sem matriz',
};

/** Históricos em PDF e trajetória do aluno (aba do módulo Matrizes 360°). */
export default function HistoricosAluno({ institutionId, matrices, canWrite, courses = [] }: {
  institutionId: string; matrices: MatrixSummary[]; canWrite: boolean;
  /** Cadastro de cursos da instituição (para o recorte "sem alunos"). */
  courses?: { id: string; name: string }[];
}) {
  const published = useMemo(() => matrices.filter(m => m.status === 'published'), [matrices]);
  const [list, setList] = useState<TranscriptSummary[] | null>(null);
  const [detail, setDetail] = useState<TranscriptDetail | null>(null);
  const [preview, setPreview] = useState<{ parsed: ParsedTranscript; sha256: string; filename: string } | null>(null);
  const [matrixId, setMatrixId] = useState('');
  const [studentName, setStudentName] = useState('');
  const [enrollment, setEnrollment] = useState('');
  const [classGroup, setClassGroup] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [justification, setJustification] = useState('');
  const [linkChoice, setLinkChoice] = useState<Record<string, string>>({});
  const [query, setQuery] = useState('');
  const [courseFilter, setCourseFilter] = useState('');
  const [matrixFilter, setMatrixFilter] = useState('');
  const [onlyPending, setOnlyPending] = useState(false);
  const [onlyEmptyCourses, setOnlyEmptyCourses] = useState(false);
  const [situation, setSituation] = useState<SituationFilter>('todas');
  const [page, setPage] = useState(1);
  const [ghostQuery, setGhostQuery] = useState('');
  const [ghostCategory, setGhostCategory] = useState<GhostCategoryId | ''>('');
  const [ghostCourse, setGhostCourse] = useState('');
  const [ghostMatrix, setGhostMatrix] = useState('');
  const [ghostPage, setGhostPage] = useState(1);
  const [ghostEvidence, setGhostEvidence] = useState<GhostEvidence | null>(null);
  const [ghostEvidenceError, setGhostEvidenceError] = useState('');
  const [ghostReading, setGhostReading] = useState<EvidenceReading | ''>('');
  const [rematch, setRematch] = useState<RematchPreview | null>(null);
  const [migration, setMigration] = useState<MatrixMigrationPreview | null>(null);
  const [relinkFrom, setRelinkFrom] = useState('');
  const [relinkTo, setRelinkTo] = useState('');
  const [relink, setRelink] = useState<TranscriptRelinkPreview | null>(null);
  /** Histórico da prévia individual de re-vinculação (null = lote). */
  const [relinkSingleId, setRelinkSingleId] = useState<string | null>(null);
  const [relinkQuery, setRelinkQuery] = useState('');
  const [relinkOnlyAttention, setRelinkOnlyAttention] = useState(false);
  const [relinkPage, setRelinkPage] = useState(1);
  const [refresh, setRefresh] = useState<TranscriptRefreshPreview | null>(null);
  const [refreshInput, setRefreshInput] = useState<TranscriptRefreshInput | null>(null);
  const [batchRows, setBatchRows] = useState<BatchRowState[] | null>(null);
  const [batchPhase, setBatchPhase] = useState<'ocioso' | 'previa' | 'pronta' | 'aplicando' | 'concluido'>('ocioso');
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [lookup, setLookup] = useState('');
  const detailRef = useRef<HTMLDivElement>(null);

  const reload = useCallback(async () => {
    try { setList((await listTranscripts(institutionId)).transcripts); }
    catch (e) { setError(e instanceof Error ? e.message : 'Falha ao listar históricos.'); }
  }, [institutionId]);
  useEffect(() => { void reload(); }, [reload]);
  /** Evidência de frequência: acompanha a lista. Falha aqui não derruba a
   * aba — a análise de fantasmas segue parcial, com aviso. */
  useEffect(() => {
    if (!list) return undefined;
    let active = true;
    getGhostEvidence(institutionId).then(
      e => { if (active) { setGhostEvidence(e); setGhostEvidenceError(''); } },
      e => { if (active) { setGhostEvidence(null);
        setGhostReading('');
        setGhostEvidenceError(e instanceof Error ? e.message : 'Evidência de frequência indisponível.'); } });
    return () => { active = false; };
  }, [institutionId, list]);

  async function run(fn: () => Promise<string>) {
    setBusy(true); setError('');
    try { setNotice(await fn()); } catch (e) { setError(e instanceof Error ? e.message : 'Operação recusada.'); }
    finally { setBusy(false); }
  }
  const summary = useMemo(() => (list ? summarizeTranscripts(list) : null), [list]);
  /** Status de cada matriz (para só oferecer recasamento em publicada). */
  const matrixStatusById = useMemo(() => new Map(matrices.map(x => [x.id, x.status])), [matrices]);
  /** Linhas da tabela "Por curso e matriz": o resumo (só matrizes COM
   * históricos) mais os destinos de migração ainda sem históricos —
   * sem eles, a republicação (nova versão publicada com zero históricos
   * e todos presos na versão anterior) não tem linha onde o botão de
   * migrar possa aparecer. */
  const matrixRows = useMemo(() => (summary
    ? withMigrationTargetRows(summary.byMatrix, matrices) : []), [summary, matrices]);
  /** Migração entre versões: para cada matriz PUBLICADA, as outras
   * versões da mesma grade (mesmo curso e rótulo) que ainda têm
   * históricos vinculados — são as origens migráveis para ela. */
  const migrationOriginsByTarget = useMemo(() => {
    const map = new Map<string, MatrixTranscriptSummary[]>();
    if (!summary) return map;
    for (const target of matrixRows) {
      if (matrixStatusById.get(target.matrixId) !== 'published') continue;
      const origins = summary.byMatrix.filter(o => o.courseId === target.courseId
        && o.matrixLabel === target.matrixLabel && o.matrixId !== target.matrixId && o.transcripts > 0);
      if (origins.length) map.set(target.matrixId, origins);
    }
    return map;
  }, [summary, matrixRows, matrixStatusById]);
  const emptyCourses = useMemo(() => (list ? coursesWithoutTranscripts(courses, matrices, list) : []),
    [list, courses, matrices]);
  /** Re-vinculação direta (erro de vínculo de grade): origem é matriz
   * COM históricos; destino é matriz PUBLICADA do mesmo curso, de
   * qualquer grade (lib historicos-revinculacao — o servidor valida de
   * novo). O detalhe por histórico da prévia é paginado no cliente. */
  const relinkOrigins = useMemo(() => relinkOriginOptions(matrixRows), [matrixRows]);
  const relinkDestinations = useMemo(() => relinkDestinationOptions(matrices, relinkFrom),
    [matrices, relinkFrom]);
  const relinkPairError = useMemo(() => validateRelinkPair(
    matrices.find(m => m.id === relinkFrom), matrices.find(m => m.id === relinkTo)),
    [matrices, relinkFrom, relinkTo]);
  const relinkFiltered = useMemo(() => (relink ? filterRelinkRows(relink.transcriptsDetail, {
    query: relinkQuery, onlyAttention: relinkOnlyAttention,
  }) : []), [relink, relinkQuery, relinkOnlyAttention]);
  const relinkPageData = useMemo(() => paginateRelinkRows(relinkFiltered, relinkPage),
    [relinkFiltered, relinkPage]);
  const relinkDetailSummary = useMemo(() => (relink ? summarizeRelinkRows(relink.transcriptsDetail) : null),
    [relink]);
  const applyRelinkFilter = (apply: () => void) => { apply(); setRelinkPage(1); };
  const courseOptions = useMemo(() => (summary ? summary.byCourse : []), [summary]);
  const matrixOptions = useMemo(() => (summary
    ? summary.byMatrix.filter(m => !courseFilter || m.courseId === courseFilter) : []), [summary, courseFilter]);
  const filtered = useMemo(() => (list ? filterTranscripts(list, {
    query, courseId: courseFilter, matrixId: matrixFilter, onlyPending, situation,
  }) : []), [list, query, courseFilter, matrixFilter, onlyPending, situation]);
  const pageData = useMemo(() => paginateTranscripts(filtered, page), [filtered, page]);
  const applyFilter = (apply: () => void) => { apply(); setPage(1); };
  const lookupResult = useMemo(() => (list ? lookupStudents(list, lookup) : null), [list, lookup]);
  /** Fantasmas e anomalias: classificação somente leitura dos resumos já
   * carregados (lib historicos-fantasmas). As opções de curso/matriz dos
   * filtros saem dos próprios sinalizados — só cursos com achado têm o
   * que filtrar. */
  const evidenceById = useMemo(
    () => new Map((ghostEvidence?.records ?? []).map(e => [e.id, e])), [ghostEvidence]);
  const ghostAnalysis = useMemo(
    () => (list ? analyzeGhosts(withGhostSituations(list, evidenceById)) : null), [list, evidenceById]);
  /** Leitura da frequência só dos candidatos do sinal forte. */
  const strongReadings = useMemo(() => {
    const counts = Object.fromEntries(EVIDENCE_READINGS.map(k => [k, 0])) as Record<EvidenceReading, number>;
    for (const f of ghostAnalysis?.findings ?? []) {
      const e = evidenceById.get(f.id);
      if (e && f.categories.includes('sinal_forte')) counts[readGhostEvidence(e)] += 1;
    }
    return counts;
  }, [ghostAnalysis, evidenceById]);
  const ghostCourseOptions = useMemo(() => {
    if (!ghostAnalysis) return [];
    const seen = new Map<string, string>();
    for (const f of ghostAnalysis.findings) if (!seen.has(f.courseId)) seen.set(f.courseId, f.courseName);
    return [...seen.entries()].map(([courseId, courseName]) => ({ courseId, courseName }))
      .sort((a, b) => a.courseName.localeCompare(b.courseName, 'pt-BR'));
  }, [ghostAnalysis]);
  const ghostMatrixOptions = useMemo(() => {
    if (!ghostAnalysis) return [];
    const seen = new Map<string, { matrixId: string; courseName: string; matrixLabel: string; matrixVersion: number }>();
    for (const f of ghostAnalysis.findings) {
      if (ghostCourse && f.courseId !== ghostCourse) continue;
      if (!seen.has(f.matrixId)) seen.set(f.matrixId, {
        matrixId: f.matrixId, courseName: f.courseName, matrixLabel: f.matrixLabel, matrixVersion: f.matrixVersion,
      });
    }
    return [...seen.values()].sort((a, b) => a.courseName.localeCompare(b.courseName, 'pt-BR')
      || a.matrixLabel.localeCompare(b.matrixLabel, 'pt-BR') || a.matrixVersion - b.matrixVersion);
  }, [ghostAnalysis, ghostCourse]);
  const ghostFiltered = useMemo(() => (ghostAnalysis ? filterGhostFindings(ghostAnalysis.findings, {
    query: ghostQuery, category: ghostCategory, courseId: ghostCourse, matrixId: ghostMatrix,
  }).filter(f => {
    if (!ghostReading) return true;
    const e = evidenceById.get(f.id);
    return !!e && f.categories.includes('sinal_forte') && readGhostEvidence(e) === ghostReading;
  }) : []), [ghostAnalysis, ghostQuery, ghostCategory, ghostCourse, ghostMatrix, ghostReading, evidenceById]);
  const ghostPageData = useMemo(() => paginateGhostFindings(ghostFiltered, ghostPage), [ghostFiltered, ghostPage]);
  const applyGhostFilter = (apply: () => void) => { apply(); setGhostPage(1); };

  /** Abre a trajetória de um aluno (busca direta, cartão da lista ou
   * pós-importação) — um único caminho para a rolagem até o painel valer
   * para todas as origens. */
  const openTrajectory = useCallback((transcriptId: string) => {
    void (async () => {
      setBusy(true); setError('');
      try { setDetail(await getTranscript(institutionId, transcriptId)); setNotice('Trajetória aberta.'); }
      catch (e) { setError(e instanceof Error ? e.message : 'Falha ao abrir a trajetória.'); }
      finally { setBusy(false); }
    })();
  }, [institutionId]);

  /* O painel da trajetória fica no fim da página: sem rolar até ele, o
   * clique parece não fazer nada. Ao abrir (ou trocar de aluno), rola o
   * painel para a vista. */
  useEffect(() => {
    if (!detail) return;
    const el = detailRef.current;
    if (el && typeof el.scrollIntoView === 'function') {
      try { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch { /* ambiente sem rolagem */ }
    }
  }, [detail]);

  /** Lote de atualização de leitura: lê todos os PDFs no navegador,
   * classifica cada um contra os históricos gravados (lib
   * historicos-lote) e calcula a prévia do servidor item a item,
   * atualizando a tabela linha a linha. Nada é gravado nesta fase. */
  async function startBatch(files: File[]) {
    if (!list || files.length === 0) return;
    setError(''); setNotice('');
    setRematch(null); setMigration(null); setRelink(null); setRelinkSingleId(null); setRefresh(null); setRefreshInput(null);
    setBatchPhase('previa'); setBatchProgress(null); setBatchRows([]);
    const reads: BatchFileInput[] = [];
    for (const f of files) {
      try {
        const r = await readTranscriptPdf(f);
        reads.push({ filename: f.name, read: { ok: true, parsed: r.parsed, sha256: r.sha256 } });
      } catch (e) {
        reads.push({ filename: f.name,
          read: { ok: false, message: e instanceof Error ? e.message : 'Falha ao ler o PDF.' } });
      }
    }
    let rows: BatchRowState[] = classifyBatchFiles(reads, list).map((c, i) => ({
      key: `${i}-${c.filename}`, item: { classification: c },
      phase: c.kind === 'unico' ? 'previa' : 'pronto',
    }));
    setBatchRows(rows);
    for (let i = 0; i < rows.length; i++) {
      const c = rows[i].item.classification;
      if (c.kind !== 'unico') continue;
      try {
        const p = await previewTranscriptRefresh(institutionId, c.input);
        const status = classifyRefreshPreview(p);
        rows = rows.map((r, j) => (j === i
          ? { ...r, item: { ...r.item, preview: p, previewStatus: status }, phase: 'pronto' } : r));
      } catch (e) {
        rows = rows.map((r, j) => (j === i
          ? { ...r, phase: 'pronto', message: e instanceof Error ? e.message : 'Prévia recusada pelo servidor.' } : r));
      }
      setBatchRows(rows);
    }
    setBatchPhase('pronta');
  }

  /** Aplica o lote: só os itens aplicáveis (missing = 0 e com
   * novidade), um a um via refresh_apply, com o disjuntor da lib
   * historicos-lote — um timeout ou 3 falhas seguidas interrompem a
   * aplicação e os restantes ficam "não tentados", para não insistir
   * contra um banco que parou de responder. */
  async function applyBatch() {
    if (!batchRows || batchPhase !== 'pronta') return;
    setBatchPhase('aplicando'); setError(''); setBatchProgress({ done: 0, total: batchRows.length });
    const outcomes = await runBatchApply(batchRows.map(r => r.item),
      item => applyTranscriptRefresh(institutionId, item.classification.input),
      {
        onStart: i => setBatchRows(prev => (prev
          ? prev.map((r, j) => (j === i && r.item.previewStatus === 'aplicavel' ? { ...r, phase: 'aplicando' } : r))
          : prev)),
        onSettled: (i, outcome) => setBatchRows(prev => (prev
          ? prev.map((r, j) => (j === i
            ? { ...r, phase: outcome.status, message: outcome.message, result: outcome.result } : r))
          : prev)),
        onProgress: (done, total) => setBatchProgress({ done, total }),
      });
    const s = summarizeBatchApply(outcomes);
    setBatchPhase('concluido');
    await reload();
    if (s.interrompido) {
      setNotice(`Lote interrompido: ${s.motivoInterrupcao === 'timeout'
        ? 'o banco parou de responder (tempo esgotado) e o lote parou para não insistir contra ele'
        : 'três falhas seguidas e o lote parou para não insistir contra o banco'}. `
        + `${s.aplicados} histórico(s) com a leitura atualizada, ${s.disciplinasRecuperadas} disciplina(s) recuperada(s), `
        + `${s.codigosCorrigidos} código(s) corrigido(s), ${s.falharam} falha(s), ${s.naoTentados} não tentado(s). `
        + 'Rode o lote de novo mais tarde: o que já foi atualizado não reaplica. O resultado de cada item está na tabela do lote.');
      return;
    }
    setNotice(`Lote concluído: ${s.aplicados} histórico(s) com a leitura atualizada, `
      + `${s.disciplinasRecuperadas} disciplina(s) recuperada(s), ${s.codigosCorrigidos} código(s) corrigido(s)`
      + `${s.falharam ? `, ${s.falharam} falha(s)` : ''}${s.pulados ? `, ${s.pulados} pulado(s)` : ''}. `
      + 'O resultado de cada item está na tabela do lote.');
  }

  const submitLookup = () => {
    if (!lookupResult) return;
    const target = lookupResult.exactEnrollment
      ?? (lookupResult.totalMatches === 1 ? lookupResult.matches[0] : null);
    if (target) openTrajectory(target.id);
  };

  const trajectory = useMemo(() => {
    if (!detail) return null;
    const components = detail.components.map((c, idx) => ({ ...c, kind: c.kind as never, sortOrder: idx + 1, prerequisites: c.prerequisites.map(p => ({
      rawText: p.rawText, kind: 'pre' as const, prerequisiteCode: p.prerequisiteCode ?? undefined })) }));
    const matches: MatchResult[] = detail.entries.map((e, i) => ({
      entryIndex: i, status: e.matchStatus === 'pendencia' ? 'pendencia' : 'automatico',
      componentCode: e.componentCode, rule: 'divergente', evidence: e.evidence }));
    return computeTrajectory(components, detail.entries, matches);
  }, [detail]);

  return (
    <div>
      <h3>Históricos e trajetória do aluno</h3>
      <p className="m-soft">Importe o histórico em PDF (texto nativo), confira a pré-visualização e confirme o vínculo
        com a matriz publicada. Casamento lógico entra automático com auditoria; divergência vira pendência.
        A lista de alunos abre resumida por curso e matriz e é paginada — use a busca e os filtros para chegar ao aluno.</p>

      <div className="m-panel" aria-label="Trajetória do aluno — busca direta" style={{ marginTop: 12, borderColor: 'var(--m-accent)' }}>
        <h4>🎓 Trajetória do aluno</h4>
        <p className="m-soft">Digite a matrícula ou o nome do aluno e abra a trajetória na hora — cumpridas,
          o que falta, % integralizada, média e reprovações — sem passar pela lista completa.</p>
        <form onSubmit={e => { e.preventDefault(); submitLookup(); }}>
          <div className="m-toolbar" style={{ margin: '8px 0 0' }}>
            <label className="m-field" style={{ flex: '1 1 280px' }}>Matrícula ou nome do aluno
              <input type="search" value={lookup} placeholder="Ex.: 04300001 ou parte do nome…"
                aria-label="Buscar aluno por matrícula ou nome"
                onChange={e => setLookup(e.target.value)} disabled={list === null} />
            </label>
            <div className="m-actions" style={{ marginLeft: 0 }}>
              <button type="submit" className="m-btn primary"
                disabled={busy || list === null || !lookup.trim()}>Ver trajetória</button>
            </div>
          </div>
        </form>
        {list === null && !error && <p role="status" className="m-soft">Carregando históricos…</p>}
        {list !== null && list.length === 0 && (
          <p className="m-soft" role="status">Nenhum histórico importado ainda — importe o primeiro histórico abaixo para ver trajetórias.</p>
        )}
        {lookupResult && lookup.trim() && list !== null && list.length > 0 && (
          lookupResult.totalMatches === 0 ? (
            <p role="status" className="m-empty" style={{ marginTop: 10 }}>
              Nenhum aluno encontrado para “{lookup.trim()}”. Confira a matrícula ou tente parte do nome.</p>
          ) : (
            <>
              {lookupResult.matches.map(t => (
                <article key={t.id} className="m-card">
                  <div className="m-card-main">
                    <div className="m-card-title">{t.studentName} <span className="m-soft">· {t.enrollment}</span></div>
                    <div className="m-meta">{t.courseName} · {t.matrixLabel} v{t.matrixVersion}
                      {t.overallAverage != null && <> · média global {t.overallAverage.toFixed(2)}</>}
                      {t.pendingCount > 0 && <> · {t.pendingCount} pendência(s)</>}</div>
                  </div>
                  <div className="m-actions">
                    <button type="button" className="m-btn primary" disabled={busy}
                      onClick={() => openTrajectory(t.id)}>Ver trajetória</button>
                  </div>
                </article>
              ))}
              {lookupResult.totalMatches > lookupResult.matches.length && (
                <p className="m-soft" role="status">Mostrando {lookupResult.matches.length} de {lookupResult.totalMatches} aluno(s) —
                  refine a busca (matrícula completa abre direto).</p>
              )}
            </>
          )
        )}
      </div>
      {notice && <p role="status" className="m-notice">{notice}</p>}
      {error && <p role="alert" className="m-error">{error}</p>}

      {canWrite && (
        <div className="m-toolbar">
          <label className="m-field">Histórico em PDF
            <input type="file" accept=".pdf,application/pdf" disabled={busy} aria-label="Histórico do aluno em PDF"
              onChange={e => { const f = e.target.files?.[0]; if (!f) return;
                void run(async () => { const r = await readTranscriptPdf(f);
                  setPreview({ ...r, filename: f.name }); setStudentName(r.parsed.studentName);
                  setEnrollment(r.parsed.enrollment);
                  return `Pré-visualização: ${r.parsed.entries.length} disciplina(s) lidas. Confira e confirme.`; }); }} />
          </label>
          <label className="m-field">Matriz publicada do aluno
            <select value={matrixId} onChange={e => setMatrixId(e.target.value)}>
              <option value="">Selecione…</option>
              {published.map(m => <option key={m.id} value={m.id}>{m.courseName} · {m.label} v{m.version}</option>)}
            </select>
          </label>
          <label className="m-field">Aluno
            <input value={studentName} onChange={e => setStudentName(e.target.value)} /></label>
          <label className="m-field">Matrícula
            <input value={enrollment} onChange={e => setEnrollment(e.target.value)} /></label>
          <label className="m-field">Turma/sala (opcional)
            <input value={classGroup} onChange={e => setClassGroup(e.target.value)}
              placeholder="Da relação de alunos/ensalamento" /></label>
        </div>
      )}
      {preview && (
        <div className="m-panel">
          <h4>Pré-visualização — {preview.filename}</h4>
          {preview.parsed.warnings.map(w => <p key={w} className="m-warnbox">{w}</p>)}
          <p className="m-soft">Ingresso {preview.parsed.entrySemester || '—'} {preview.parsed.entryMode} ·
            CH cursada declarada {preview.parsed.declaredCompletedHours ?? '—'}h
            {preview.parsed.declaredTotalHours !== null && <> · CH total do curso declarada no histórico {preview.parsed.declaredTotalHours}h</>}
            {' '}· Média global {preview.parsed.overallAverage !== null ? preview.parsed.overallAverage.toFixed(2) : '—'}
            {' '}· Reprovações {preview.parsed.failureCount}
            {preview.parsed.enrollmentSemesters !== null && <> · Vínculo {preview.parsed.enrollmentSemesters} semestre(s) (ingresso {preview.parsed.entrySemester} → emissão {preview.parsed.referenceSemester})</>}</p>
          {(() => {
            const selected = published.find(m => m.id === matrixId);
            const matrixTotal = selected ? (selected.totalHoursDeclared ?? selected.hoursSum) : null;
            if (!selected || matrixTotal === null || preview.parsed.declaredTotalHours === null
              || preview.parsed.declaredTotalHours === matrixTotal) return null;
            return (
              <p className="m-warnbox">Divergência de CH: o histórico declara {preview.parsed.declaredTotalHours}h
                para o curso e a matriz vinculada soma {matrixTotal}h. Nada é corrigido automaticamente:
                a divergência fica como pendência de conferência da coordenação.</p>
            );
          })()}
          <div className="m-scroll"><table>
            <thead><tr><th>Per.</th><th>Semestre</th><th>Código</th><th>Disciplina</th><th>CH</th><th>Média</th><th>Faltas</th><th>Situação</th></tr></thead>
            <tbody>{preview.parsed.entries.map((e, i) => (
              <tr key={i}><td>{e.period}º</td><td>{e.semester}</td><td>{e.code}</td><td>{e.name}</td>
                <td>{e.hours}h</td><td>{e.grade ?? '—'}</td><td>{e.absences ?? '—'}</td><td>{e.sourceSituation && e.sourceSituation !== e.situation
                  ? `${e.sourceSituation} → ${e.situation} · ${situationLabel(e.situation)}`
                  : `${e.situation} · ${situationLabel(e.situation)}`}</td></tr>))}
            </tbody></table></div>
          {(() => {
            const existingSame = list?.find(t => t.enrollment === enrollment.trim() && t.matrixId === matrixId) ?? null;
            const existingOther = !existingSame
              ? (list?.find(t => t.enrollment === enrollment.trim()) ?? null) : null;
            if (existingSame) return (
              <>
                <p className="m-warnbox">Esta matrícula já tem histórico NESTA matriz ({existingSame.entryCount} disciplina(s)
                  gravadas). Confirmar como importação nova apagaria todas as linhas dele — inclusive validações
                  humanas já feitas. Para trazer as disciplinas que a leitura antiga descartou (ex.: código
                  fatiado no PDF), use a atualização de leitura: ela mantém as linhas e as decisões humanas,
                  adiciona só o que faltava e registra tudo na auditoria.</p>
                <div className="m-actions" style={{ marginTop: 12 }}>
                  <button type="button" className="m-btn primary" disabled={busy}
                    onClick={() => void run(async () => {
                      const input: TranscriptRefreshInput = { transcriptId: existingSame.id, enrollment: existingSame.enrollment,
                        entrySemester: preview.parsed.entrySemester || undefined, entryMode: preview.parsed.entryMode || undefined,
                        declaredCompletedHours: preview.parsed.declaredCompletedHours,
                        overallAverage: preview.parsed.overallAverage, failureCount: preview.parsed.failureCount,
                        enrollmentSemesters: preview.parsed.enrollmentSemesters,
                        sourceFilename: preview.filename, sourceSha256: preview.sha256, entries: preview.parsed.entries };
                      setRematch(null); setMigration(null);
                      setRefreshInput(input);
                      setRefresh(await previewTranscriptRefresh(institutionId, input));
                      return `Prévia da atualização de leitura de ${existingSame.enrollment} pronta: confira antes de aplicar.`;
                    })}>Atualizar a leitura deste histórico</button>
                </div>
              </>);
            return (
              <>
                {existingOther && (
                  <p className="m-warnbox">Esta matrícula já tem histórico em outra matriz
                    ({existingOther.courseName} · {existingOther.matrixLabel} v{existingOther.matrixVersion}).
                    Confirmar aqui cria um SEGUNDO registro para o aluno. Se é outra versão da mesma grade,
                    o caminho é a migração de históricos (botão na linha da matriz publicada, na tabela
                    “Por curso e matriz”), que move o registro existente sem duplicar.</p>)}
                <div className="m-actions" style={{ marginTop: 12 }}>
                  <button type="button" className="m-btn primary" disabled={busy || !matrixId || !studentName.trim() || !enrollment.trim()}
                    onClick={() => void run(async () => {
                      const r = await importTranscript(institutionId, { matrixId, studentName, enrollment,
                        entrySemester: preview.parsed.entrySemester || undefined, entryMode: preview.parsed.entryMode || undefined,
                        declaredCompletedHours: preview.parsed.declaredCompletedHours,
                        classGroup: classGroup.trim() || undefined,
                        overallAverage: preview.parsed.overallAverage, failureCount: preview.parsed.failureCount,
                        enrollmentSemesters: preview.parsed.enrollmentSemesters,
                        sourceFilename: preview.filename, sourceSha256: preview.sha256, entries: preview.parsed.entries });
                      setPreview(null); await reload(); setDetail(await getTranscript(institutionId, r.transcriptId));
                      return `Histórico confirmado: ${r.automatic} casamento(s) automático(s), ${r.pending} pendência(s), ${r.proposals} proposta(s) de enriquecimento da matriz.`;
                    })}>Confirmar importação e vincular à matriz</button>
                </div>
              </>);
          })()}
        </div>
      )}

      {canWrite && (
        <div className="m-panel" aria-label="Atualização de leitura em lote" style={{ marginTop: 12 }}>
          <h4>Atualização de leitura em lote</h4>
          <p className="m-soft">Para recuperar de uma vez os históricos lidos pelo leitor antigo (ex.: código
            fatiado no PDF), selecione vários PDFs: cada arquivo é lido aqui no navegador, a matrícula é
            extraída do próprio documento e localizada entre os históricos já gravados, e a prévia de cada
            um é calculada no servidor — sem gravar nada. O lote NUNCA cria histórico novo: arquivo sem
            histórico gravado, com matrícula em mais de uma matriz ou repetido no lote é só listado, para
            tratamento individual. “Aplicar lote” atualiza apenas os itens prontos (nenhuma disciplina
            gravada pode ficar sem reencontro — missing = 0 — e há disciplina entrando ou código
            corrigido), um a um, com a mesma auditoria do fluxo individual; decisões humanas nunca são
            tocadas e nenhuma linha é apagada. A falha de um item fica registrada nele; mas se o banco
            parar de responder (tempo esgotado) ou houver três falhas seguidas, o lote é interrompido
            para não insistir contra o banco — os itens restantes ficam marcados como “não tentados” e
            basta rodar o lote de novo mais tarde (o que já foi atualizado não reaplica).</p>
          <div className="m-toolbar" style={{ margin: '8px 0 0' }}>
            <label className="m-field">Históricos em PDF (vários arquivos)
              <input type="file" accept=".pdf,application/pdf" multiple
                aria-label="Históricos em PDF para atualização em lote"
                disabled={list === null || batchPhase === 'previa' || batchPhase === 'aplicando'}
                onChange={e => { const files = Array.from(e.target.files ?? []); e.target.value = '';
                  if (files.length) void startBatch(files); }} />
            </label>
          </div>
          {list === null && <p className="m-soft" role="status">Carregando os históricos gravados para liberar o lote…</p>}
          {batchRows && batchRows.length > 0 && (() => {
            const s = summarizeBatch(batchRows.map(r => r.item));
            const pendingPreviews = batchRows.filter(r => r.phase === 'previa').length;
            return (
              <>
                <div className="m-summary" aria-label="Resumo da prévia do lote">
                  <div className="m-stat info"><b>{s.totalArquivos}</b><span>Arquivos no lote</span></div>
                  <div className="m-stat ok"><b>{s.aplicaveis}</b><span>Prontos para aplicar</span></div>
                  <div className="m-stat ok"><b>{s.disciplinasRecuperadas}</b><span>Disciplinas a recuperar</span></div>
                  <div className="m-stat"><b>{s.codigosCorrigidos}</b><span>Códigos a corrigir</span></div>
                  <div className="m-stat warn"><b>{s.bloqueados}</b><span>Bloqueados (missing &gt; 0)</span></div>
                  <div className="m-stat"><b>{s.jaAtualizados}</b><span>Já atualizados</span></div>
                </div>
                {(s.semHistorico > 0 || s.ambiguos > 0 || s.duplicadosNoLote > 0 || s.errosLeitura > 0) && (
                  <p className="m-soft" role="status">Fora do lote: {[
                    s.semHistorico ? `${s.semHistorico} sem histórico gravado` : null,
                    s.ambiguos ? `${s.ambiguos} ambíguo(s)` : null,
                    s.duplicadosNoLote ? `${s.duplicadosNoLote} repetido(s) no lote` : null,
                    s.errosLeitura ? `${s.errosLeitura} com erro de leitura` : null,
                  ].filter(Boolean).join(' · ')} — ver o motivo na linha de cada arquivo.</p>)}
                {batchPhase === 'previa' && (
                  <p className="m-soft" role="status">Calculando as prévias no servidor… {pendingPreviews} restante(s).</p>)}
                {batchPhase === 'aplicando' && batchProgress && (
                  <p className="m-soft" role="status">Aplicando o lote… {batchProgress.done} de {batchProgress.total} item(ns) concluído(s).</p>)}
                <div className="m-scroll" style={{ maxHeight: 420, overflowY: 'auto' }}>
                  <table aria-label="Prévia consolidada do lote">
                    <thead><tr><th>Arquivo</th><th>Matrícula</th><th>Matriz</th><th>Gravadas</th><th>Lidas</th>
                      <th>Entram</th><th>Códigos corrigidos</th><th>Não reencontradas</th><th>Status</th></tr></thead>
                    <tbody>{batchRows.map(r => {
                      const c = r.item.classification;
                      const t = c.kind === 'unico' ? c.transcript : null;
                      const p = r.item.preview;
                      return (
                        <tr key={r.key}><td>{c.filename}</td><td>{c.enrollment || '—'}</td>
                          <td>{t ? `${t.courseName} · ${t.matrixLabel} v${t.matrixVersion}` : '—'}</td>
                          <td>{p ? p.existing : '—'}</td><td>{p ? p.read : '—'}</td>
                          <td>{p ? p.added : '—'}</td><td>{p ? p.codeCorrections : '—'}</td>
                          <td>{p ? p.missing : '—'}</td><td>{batchStatusLabel(r)}</td></tr>);
                    })}
                    </tbody></table></div>
                <div className="m-actions" style={{ marginTop: 12 }}>
                  <button type="button" className="m-btn primary"
                    disabled={batchPhase !== 'pronta' || s.aplicaveis === 0}
                    onClick={() => void applyBatch()}>Aplicar lote ({s.aplicaveis})</button>
                  <button type="button" className="m-btn ghost"
                    disabled={batchPhase === 'previa' || batchPhase === 'aplicando'}
                    onClick={() => { setBatchRows(null); setBatchPhase('ocioso'); setBatchProgress(null); }}>Limpar lote</button>
                </div>
              </>
            );
          })()}
        </div>
      )}

      <div className="m-panel" aria-label="Fantasmas e anomalias" style={{ marginTop: 12 }}>
        <h4>Fantasmas e anomalias</h4>
        <p className="m-soft">Área SOMENTE DE LEITURA, calculada no navegador a partir dos históricos já
          carregados nesta aba — nada aqui exclui, corrige ou altera registros. As categorias de sinal são
          <b> candidatos</b>: a frequência e a situação da fonte, quando carregadas, reforçam ou enfraquecem
          o sinal, mas a confirmação é humana e o financeiro não está nesta lista. “Matrícula anômala” é anomalia do formato do registro (tamanho diferente de 8
          dígitos), não veredito sobre o aluno: pode ser duplicata de um registro correto ou o ÚNICO
          histórico do aluno — é o caso do registro exibido como 2300021 (Biomedicina), cuja matrícula
          real é 23000211; excluí-lo apagaria o histórico dela. Cada caso é conferido individualmente
          (o botão de cada linha abre a trajetória, sem alterar nada).</p>
        {list === null && !error && <p role="status" className="m-soft">Carregando históricos…</p>}
        {ghostAnalysis && (
          <>
            <div className="m-summary" aria-label="Resumo de fantasmas e anomalias">
              <div className="m-stat info"><b>{ghostAnalysis.totalRecords}</b><span>Históricos analisados</span></div>
              <div className="m-stat bad"><b>{ghostAnalysis.counts.matricula_anomala}</b><span>Matrículas anômalas</span></div>
              <div className="m-stat warn"><b>{ghostAnalysis.counts.sinal_forte}</b>
                <span>Sinal forte — candidatos{ghostAnalysis.partialCategories.includes('sinal_forte') ? ' (parcial: só média 0,00)' : ''}</span></div>
              <div className="m-stat bad"><b>{ghostAnalysis.unavailableCategories.includes('todas_rf') ? '—' : ghostAnalysis.counts.todas_rf}</b>
                <span>Todas RF — candidatos</span></div>
              <div className="m-stat"><b>{ghostAnalysis.unavailableCategories.includes('sinal_fraco') ? '—' : ghostAnalysis.counts.sinal_fraco}</b>
                <span>Sinal fraco — candidatos</span></div>
              <div className="m-stat warn"><b>{ghostAnalysis.counts.sem_disciplinas}</b><span>Sem disciplinas lidas (falha de leitura)</span></div>
              <div className="m-stat info"><b>{ghostAnalysis.flagged}</b><span>Registros sinalizados</span></div>
            </div>
            {ghostEvidence && (
              <p className="m-soft" role="status" aria-label="Leitura da frequência dos candidatos">
                <b>Frequência dos {ghostAnalysis.counts.sinal_forte} candidatos do sinal forte</b> (fontes: histórico
                importado e Resumo final; leitura de {new Date(ghostEvidence.generatedAt).toLocaleString('pt-BR')}):{' '}
                {EVIDENCE_READINGS.filter(k => strongReadings[k] > 0)
                  .map(k => `${EVIDENCE_READING_LABEL[k]}: ${strongReadings[k]}`).join(' · ')}.
              </p>)}
            {ghostEvidenceError && (
              <p className="m-warnbox" role="status">Evidência de frequência não carregada ({ghostEvidenceError}).
                A análise abaixo está parcial.</p>)}
            {ghostAnalysis.unavailableCategories.length > 0 && (
              <p className="m-soft" role="status">As categorias “Todas RF” e “Sinal fraco” — e o ramo “nenhuma
                aprovada e nenhuma em curso” do sinal forte — dependem das contagens por situação de cada
                histórico, que a lista de resumos não carrega nesta versão: aparecem como “—” (não
                calculadas), não como zero. O sinal forte acima conta só o ramo da média global 0,00.
                A categoria “mesmo CPF em 2 matrículas” também fica fora: o CPF do documento não é lido
                para o registro nem devolvido nesta lista.</p>)}
            <div className="m-toolbar">
              <label className="m-field">Buscar por nome ou matrícula
                <input type="search" value={ghostQuery} placeholder="Ex.: 0770021 ou parte do nome…"
                  aria-label="Buscar entre os registros sinalizados"
                  onChange={e => applyGhostFilter(() => setGhostQuery(e.target.value))} />
              </label>
              <label className="m-field">Categoria
                <select value={ghostCategory} aria-label="Filtrar por categoria"
                  onChange={e => applyGhostFilter(() => setGhostCategory(e.target.value as GhostCategoryId | ''))}>
                  <option value="">Todas as categorias</option>
                  {GHOST_CATEGORIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select>
              </label>
              <label className="m-field">Curso
                <select value={ghostCourse} aria-label="Filtrar sinalizados por curso"
                  onChange={e => applyGhostFilter(() => { setGhostCourse(e.target.value); setGhostMatrix(''); })}>
                  <option value="">Todos os cursos</option>
                  {ghostCourseOptions.map(c => <option key={c.courseId} value={c.courseId}>{c.courseName}</option>)}
                </select>
              </label>
              <label className="m-field">Matriz/grade
                <select value={ghostMatrix} aria-label="Filtrar sinalizados por matriz"
                  onChange={e => applyGhostFilter(() => setGhostMatrix(e.target.value))}>
                  <option value="">Todas as matrizes</option>
                  {ghostMatrixOptions.map(m => <option key={m.matrixId} value={m.matrixId}>{m.courseName} · {m.matrixLabel} v{m.matrixVersion}</option>)}
                </select>
              </label>
            </div>
            {ghostEvidence && (
              <div className="m-toolbar">
                <label className="m-field">Leitura da frequência (sinal forte)
                  <select value={ghostReading} aria-label="Filtrar por leitura da frequência"
                    onChange={e => applyGhostFilter(() => setGhostReading(e.target.value as EvidenceReading | ''))}>
                    <option value="">Todas</option>
                    {EVIDENCE_READINGS.map(k => <option key={k} value={k}>{EVIDENCE_READING_LABEL[k]}</option>)}
                  </select>
                </label>
              </div>)}
            {ghostFiltered.length === 0
              ? <p role="status" className="m-empty">Nenhum registro sinalizado neste recorte.</p>
              : <p className="m-soft" role="status">
                  Mostrando {ghostPageData.from}–{ghostPageData.to} de {ghostPageData.total} registro(s)
                  sinalizado(s) neste recorte · {ghostAnalysis.flagged} no total · um registro pode estar
                  em mais de uma categoria.</p>}
            {ghostPageData.items.map(f => (
              <article key={f.id} className="m-card">
                <div className="m-card-main">
                  <div className="m-card-title">{f.studentName} <span className="m-soft">· {f.enrollment}</span></div>
                  <div className="m-meta">{f.courseName} · {f.matrixLabel} v{f.matrixVersion}
                    {f.overallAverage != null && <> · média global {f.overallAverage.toFixed(2)}</>}
                    {f.failureCount != null && f.failureCount > 0 && <> · {f.failureCount} reprovação(ões)</>}</div>
                  <div className="m-meta">{f.categories.map(c => GHOST_CATEGORY_META[c].label).join(' · ')}</div>
                  {(() => {
                    const e = evidenceById.get(f.id);
                    if (!e) return null;
                    return <div className="m-meta">
                      {f.categories.includes('sinal_forte') && <><b>{EVIDENCE_READING_LABEL[readGhostEvidence(e)]}</b> · </>}
                      {describeGhostEvidence(e)}</div>;
                  })()}
                </div>
                <div className="m-nums">
                  <div><b>{f.entryCount}</b><span>Disciplinas</span></div>
                </div>
                <div className="m-actions">
                  <button type="button" className="m-btn" disabled={busy}
                    onClick={() => openTrajectory(f.id)}>
                    Trajetória e o que falta</button>
                </div>
              </article>
            ))}
            {ghostPageData.pageCount > 1 && (
              <nav className="m-actions" aria-label="Paginação de fantasmas e anomalias" style={{ marginTop: 12, marginLeft: 0, alignItems: 'center' }}>
                <button type="button" className="m-btn" disabled={ghostPageData.page <= 1}
                  onClick={() => setGhostPage(ghostPageData.page - 1)}>Anterior</button>
                <span className="m-soft">Página {ghostPageData.page} de {ghostPageData.pageCount}</span>
                <button type="button" className="m-btn" disabled={ghostPageData.page >= ghostPageData.pageCount}
                  onClick={() => setGhostPage(ghostPageData.page + 1)}>Próxima</button>
              </nav>
            )}
            <h4 style={{ marginTop: 16 }}>Como cada categoria é calculada</h4>
            {GHOST_CATEGORIES.map(c => (
              <p key={c.id} className="m-soft"><b>{c.label}.</b> {c.description}</p>
            ))}
          </>
        )}
      </div>

      {canWrite && (
        <div className="m-panel" aria-label="Re-vinculação de históricos a outra matriz" style={{ marginTop: 12 }}>
          <h4>Re-vinculação de históricos a outra matriz</h4>
          <p className="m-soft">Para ERRO DE VÍNCULO de grade: o aluno foi vinculado a uma grade, mas as
            disciplinas do histórico são as de OUTRA grade publicada do mesmo curso (ex.: históricos na
            GRADE 01 de alunos que são da GRADE 02). A re-vinculação troca a matriz do histórico NO LUGAR —
            nenhum histórico novo é criado — e refaz o casamento das disciplinas contra o destino, com a
            classificação do recasamento. Não é a migração entre versões (que exige a mesma grade) nem o
            conjunto de equivalências (que é aproveitamento entre currículos): aqui nenhum aproveitamento é
            criado, só o vínculo é corrigido. Validação humana é preservada: disciplina validada remapeada
            mantém a decisão; validada sem correspondente no destino vira pendência SINALIZADA, com a
            decisão anterior registrada na auditoria; disciplina rejeitada não é tocada; e disciplina sem
            correspondente NUNCA é apagada — segue pendência. Histórico cuja matrícula já tem registro no
            destino é pulado (conflito): a re-vinculação nunca duplica nem funde registros. Tudo fica na
            auditoria de cada histórico (eventos “matrix_relink”) e a reversão é a mesma operação no
            sentido inverso, com a matriz de origem publicada.</p>
          <div className="m-toolbar">
            <label className="m-field">Matriz de origem (onde os históricos estão)
              <select value={relinkFrom} aria-label="Matriz de origem da re-vinculação"
                onChange={e => { setRelinkFrom(e.target.value); setRelinkTo(''); setRelink(null); setRelinkSingleId(null); }}>
                <option value="">Selecione a origem…</option>
                {relinkOrigins.map(m => (
                  <option key={m.matrixId} value={m.matrixId}>
                    {m.courseName} · {m.matrixLabel} v{m.matrixVersion} — {m.transcripts} histórico(s)
                  </option>))}
              </select>
            </label>
            <label className="m-field">Matriz de destino (publicada, mesmo curso)
              <select value={relinkTo} aria-label="Matriz de destino da re-vinculação"
                onChange={e => { setRelinkTo(e.target.value); setRelink(null); setRelinkSingleId(null); }}>
                <option value="">Selecione o destino…</option>
                {relinkDestinations.map(m => (
                  <option key={m.id} value={m.id}>{m.label} v{m.version}</option>))}
              </select>
            </label>
          </div>
          {relinkFrom && relinkDestinations.length === 0 && (
            <p className="m-soft" role="status">Nenhuma matriz publicada deste curso pode receber a
              re-vinculação — publique a matriz de destino antes.</p>)}
          {relinkPairError && (relinkFrom || relinkTo) && (
            <p className="m-soft" role="status">{relinkPairError}</p>)}
          <div className="m-actions" style={{ marginTop: 12, marginLeft: 0 }}>
            <button type="button" className="m-btn" disabled={busy || !!relinkPairError}
              onClick={() => void run(async () => {
                setRelinkSingleId(null); setRelinkPage(1);
                const p = await previewTranscriptRelink(institutionId, relinkFrom, relinkTo);
                setRelink(p);
                return `Prévia da re-vinculação de ${p.courseName} · ${p.fromLabel} v${p.fromVersion} → ${p.toLabel} v${p.toVersion} pronta: confira antes de aplicar.`;
              })}>Calcular prévia</button>
          </div>
          {relink && (
            <>
              <h4 style={{ marginTop: 16 }}>
                Prévia — {relink.courseName} · {relink.fromLabel} v{relink.fromVersion} → {relink.toLabel} v{relink.toVersion}
                {relinkSingleId && <> · histórico {relink.transcriptsDetail[0]?.enrollment}</>}
              </h4>
              <p className="m-soft">Prévia calculada no servidor, sem gravar nada.</p>
              <div className="m-summary" aria-label="Resumo da prévia da re-vinculação">
                <div className="m-stat info"><b>{relink.transcripts}</b><span>Históricos na origem</span></div>
                <div className="m-stat ok"><b>{relink.relinkable}</b><span>Re-vinculáveis</span></div>
                <div className="m-stat warn"><b>{relink.conflicts}</b><span>Em conflito (já no destino)</span></div>
                <div className="m-stat ok"><b>{relink.automaticKept + relink.validatedKept}</b><span>Casamentos mantidos</span></div>
                <div className="m-stat warn"><b>{relink.automaticUnmatched + relink.validatedUnmatched}</b><span>Voltam a pendência</span></div>
                <div className="m-stat bad"><b>{relink.pendingBefore}</b><span>Pendências hoje (no recorte)</span></div>
                <div className="m-stat ok"><b>{relink.pendingResolved}</b><span>Pendências resolvidas</span></div>
                <div className="m-stat warn"><b>{relink.pendingAfter}</b><span>Pendências após (no recorte)</span></div>
                <div className="m-stat info"><b>{relink.coursePendingBefore} → {relink.coursePendingAfter}</b><span>Pendências do curso (projeção)</span></div>
              </div>
              {relink.validatedUnmatched > 0 && relinkDetailSummary && (
                <p className="m-warnbox">{relink.validatedUnmatched} disciplina(s) validada(s) por decisão
                  humana, em {relinkDetailSummary.transcriptsWithValidatedUnmatched} histórico(s), NÃO têm
                  correspondente no destino: elas viram pendência sinalizada — a decisão anterior
                  (componente, autor e justificativa) fica preservada na auditoria do histórico, para nova
                  decisão. Confira as linhas marcadas no detalhe abaixo antes de aplicar.</p>)}
              {(Object.keys(REMATCH_RULE_LABEL) as RematchRule[]).some(rule => relink.samples[rule].length > 0) && (
                <>
                  <h4 style={{ marginTop: 16 }}>Amostras das pendências que serão resolvidas</h4>
                  <div className="m-scroll"><table aria-label="Amostras da re-vinculação">
                    <thead><tr><th>Regra</th><th>Aluno</th><th>Disciplina do histórico</th><th>Componente do destino</th></tr></thead>
                    <tbody>{(Object.keys(REMATCH_RULE_LABEL) as RematchRule[]).flatMap(rule =>
                      relink.samples[rule].map((s, i) => (
                        <tr key={`${rule}-${i}`}><td>{REMATCH_RULE_LABEL[rule]}</td>
                          <td>{s.studentName} · {s.enrollment}</td>
                          <td>{s.entryCode} · {s.entryName} ({s.entryPeriod}º · {s.entryHours}h)</td>
                          <td>{s.componentCode} · {s.componentName} ({s.componentPeriod}º · {s.componentHours}h)</td></tr>)))}
                    </tbody></table></div>
                </>)}
              <div className="m-toolbar">
                <label className="m-field">Buscar por matrícula
                  <input type="search" value={relinkQuery} placeholder="Ex.: 02700337…"
                    aria-label="Buscar no detalhe da re-vinculação por matrícula"
                    onChange={e => applyRelinkFilter(() => setRelinkQuery(e.target.value))} />
                </label>
                <div className="m-field">Detalhe por histórico
                  <div className="m-chips" role="group" aria-label="Recorte do detalhe da re-vinculação">
                    <button type="button" className="m-chip" aria-pressed={!relinkOnlyAttention}
                      onClick={() => applyRelinkFilter(() => setRelinkOnlyAttention(false))}>Todos</button>
                    <button type="button" className="m-chip" aria-pressed={relinkOnlyAttention}
                      onClick={() => applyRelinkFilter(() => setRelinkOnlyAttention(true))}>Só os que pedem atenção</button>
                  </div>
                </div>
              </div>
              {relinkFiltered.length === 0
                ? <p role="status" className="m-empty">Nenhum histórico neste recorte do detalhe.</p>
                : <p className="m-soft" role="status">
                    Mostrando {relinkPageData.from}–{relinkPageData.to} de {relinkPageData.total} histórico(s)
                    no detalhe · “pedem atenção” = conflito ou validação humana sem correspondente no destino.</p>}
              {relinkPageData.items.length > 0 && (
                <div className="m-scroll"><table aria-label="Detalhe por histórico da re-vinculação">
                  <thead><tr><th>Matrícula</th><th>Disciplinas</th><th>Casam no destino</th><th>Seguem pendência</th>
                    <th>Validações mantidas</th><th>Validações sinalizadas</th><th>Rejeitadas preservadas</th><th>Situação</th></tr></thead>
                  <tbody>{relinkPageData.items.map(r => (
                    <tr key={r.transcriptId}>
                      <td>{r.enrollment}</td><td>{r.entries}</td><td>{r.matched}</td><td>{r.stillPending}</td>
                      <td>{r.validatedKept}</td><td>{r.validatedUnmatched}</td><td>{r.rejectedPreserved}</td>
                      <td>{r.conflict
                        ? 'Conflito — já tem histórico no destino (fica fora)'
                        : relinkSingleId
                          ? 'Prévia individual'
                          : <button type="button" className="m-btn" disabled={busy}
                              onClick={() => void run(async () => {
                                setRelinkPage(1);
                                const p = await previewTranscriptRelink(institutionId,
                                  relink.fromMatrixId, relink.toMatrixId, r.transcriptId);
                                setRelink(p); setRelinkSingleId(r.transcriptId);
                                return `Prévia individual da matrícula ${r.enrollment} pronta: confira antes de aplicar.`;
                              })}>Prévia individual</button>}</td>
                    </tr>))}
                  </tbody></table></div>)}
              {relinkPageData.pageCount > 1 && (
                <nav className="m-actions" aria-label="Paginação do detalhe da re-vinculação" style={{ marginTop: 12, marginLeft: 0, alignItems: 'center' }}>
                  <button type="button" className="m-btn" disabled={relinkPageData.page <= 1}
                    onClick={() => setRelinkPage(relinkPageData.page - 1)}>Anterior</button>
                  <span className="m-soft">Página {relinkPageData.page} de {relinkPageData.pageCount}</span>
                  <button type="button" className="m-btn" disabled={relinkPageData.page >= relinkPageData.pageCount}
                    onClick={() => setRelinkPage(relinkPageData.page + 1)}>Próxima</button>
                </nav>)}
              <div className="m-actions" style={{ marginTop: 12 }}>
                <button type="button" className="m-btn primary" disabled={busy || relink.relinkable === 0}
                  onClick={() => void run(async () => {
                    const r = await applyTranscriptRelink(institutionId,
                      relink.fromMatrixId, relink.toMatrixId, relinkSingleId ?? undefined);
                    setRelink(null); setRelinkSingleId(null); await reload();
                    return `Re-vinculação aplicada: ${r.transcriptsRelinked} histórico(s) movido(s) de `
                      + `${r.fromLabel} v${r.fromVersion} para ${r.toLabel} v${r.toVersion} `
                      + `(${r.conflictsSkipped} pulado(s) por conflito), ${r.automaticKept + r.validatedKept} casamento(s) mantido(s), `
                      + `${r.matched} pendência(s) resolvida(s), ${r.automaticUnmatched + r.validatedUnmatched} devolvida(s) a pendência `
                      + `(${r.validatedUnmatched} validação(ões) sinalizada(s)), ${r.proposals} proposta(s) de enriquecimento, `
                      + `${r.stillPending} pendência(s) restante(s) no destino e ${r.coursePendingAfter} no curso.`;
                  })}>Aplicar re-vinculação{relinkSingleId ? ' deste histórico' : ''}</button>
                <button type="button" className="m-btn ghost" disabled={busy}
                  onClick={() => { setRelink(null); setRelinkSingleId(null); }}>Cancelar</button>
              </div>
            </>
          )}
        </div>
      )}

      <h4 style={{ marginTop: 20 }}>Alunos com histórico</h4>
      {list === null && !error && <p role="status">Carregando históricos…</p>}
      {list?.length === 0 && <p className="m-empty">Nenhum histórico importado ainda.</p>}
      {summary && list && list.length > 0 && (
        <>
          <div className="m-summary" aria-label="Resumo dos históricos">
            <div className="m-stat info"><b>{summary.total}</b><span>Históricos</span></div>
            <div className="m-stat warn"><b>{summary.studentsWithPendencies}</b><span>Alunos com pendências</span></div>
            <div className="m-stat bad"><b>{summary.pendingCount}</b><span>Pendências</span></div>
            <div className="m-stat"><b>{summary.courseCount}</b><span>Cursos</span></div>
          </div>
          <h4>Por curso e matriz</h4>
          <div className="m-scroll"><table aria-label="Históricos por curso e matriz">
            <thead><tr><th>Curso</th><th>Matriz</th><th>Históricos</th><th>Alunos com pendência</th><th>Pendências</th><th>Ações</th></tr></thead>
            <tbody>{matrixRows.map(m => {
              const isPublished = matrixStatusById.get(m.matrixId) === 'published';
              const origins = migrationOriginsByTarget.get(m.matrixId) ?? [];
              const hasActions = canWrite && ((isPublished && m.pendingCount > 0) || origins.length > 0);
              return (
              <tr key={m.matrixId}><td>{m.courseName}</td><td>{m.matrixLabel} v{m.matrixVersion}</td>
                <td>{m.transcripts}</td><td>{m.studentsWithPendencies}</td><td>{m.pendingCount}</td>
                <td>{hasActions
                  ? <>
                      {isPublished && m.pendingCount > 0 && (
                        <button type="button" className="m-btn" disabled={busy}
                          onClick={() => void run(async () => {
                            setMigration(null); setRelink(null); setRelinkSingleId(null); setRefresh(null); setRefreshInput(null);
                            setRematch(await previewRematch(institutionId, m.matrixId));
                            return `Prévia do recasamento de ${m.courseName} · ${m.matrixLabel} v${m.matrixVersion} pronta: confira antes de aplicar.`;
                          })}>Recasar pendências</button>)}
                      {origins.map(o => (
                        <button key={o.matrixId} type="button" className="m-btn" disabled={busy}
                          onClick={() => void run(async () => {
                            setRematch(null); setRefresh(null); setRefreshInput(null);
                            setMigration(await previewMatrixMigration(institutionId, o.matrixId, m.matrixId));
                            return `Prévia da migração de ${m.courseName} · ${m.matrixLabel} v${o.matrixVersion} → v${m.matrixVersion} pronta: confira antes de aplicar.`;
                          })}>Migrar históricos da v{o.matrixVersion}</button>))}
                    </>
                  : '—'}</td></tr>);
            })}
            </tbody></table></div>
          {rematch && (
            <div className="m-panel" aria-label="Prévia do recasamento">
              <h4>Recasamento de pendências — {rematch.courseName} · {rematch.matrixLabel} v{rematch.matrixVersion}</h4>
              <p className="m-soft">Prévia calculada no servidor, sem gravar nada. O recasamento reprocessa apenas as
                disciplinas hoje em pendência desta matriz, nesta ordem: código exato único; equivalência
                publicada (o código do histórico é origem de item homologado de um conjunto de equivalências
                publicado com destino nesta matriz — nas amostras dessa regra, o conjunto usado vem
                identificado); código duplicado
                desambiguado pelo período cursado; código duplicado desambiguado por nome + mesma CH;
                código ausente na matriz com nome, mesma CH e mesmo período (codificação de outra
                geração — nas amostras dessa regra, o código do histórico e o do componente são diferentes).
                Nas regras de nome, a comparação ignora os espaços, porque o histórico pode trazer o nome
                com as palavras fundidas.
                O que continuar ambíguo segue como pendência de validação humana. Cada casamento aplicado fica
                registrado na auditoria do histórico e pode ser revertido na trajetória do aluno.</p>
              <div className="m-summary">
                <div className="m-stat bad"><b>{rematch.totalPending}</b><span>Pendências na matriz</span></div>
                <div className="m-stat ok"><b>{rematch.resolvable}</b><span>Resolvidas pelo recasamento</span></div>
                <div className="m-stat warn"><b>{rematch.stillPending}</b><span>Seguem em pendência</span></div>
                {rematch.equivalenceConflicts > 0 && (
                  <div className="m-stat warn"><b>{rematch.equivalenceConflicts}</b><span>Com conflito entre conjuntos publicados (a regra de equivalência não resolve; revise os conjuntos)</span></div>)}
              </div>
              <div className="m-scroll"><table aria-label="Recasamento por regra">
                <thead><tr><th>Regra</th><th>Disciplinas</th></tr></thead>
                <tbody>{(Object.keys(REMATCH_RULE_LABEL_FULL) as RematchRuleFull[]).map(rule => (
                  <tr key={rule}><td>{REMATCH_RULE_LABEL_FULL[rule]}</td><td>{rematch.byRule[rule]}</td></tr>))}
                </tbody></table></div>
              {(Object.keys(REMATCH_RULE_LABEL_FULL) as RematchRuleFull[]).some(rule => rematch.samples[rule].length > 0) && (
                <>
                  <h4 style={{ marginTop: 16 }}>Amostras do que será casado</h4>
                  <div className="m-scroll"><table aria-label="Amostras do recasamento">
                    <thead><tr><th>Regra</th><th>Aluno</th><th>Disciplina do histórico</th><th>Componente da matriz</th></tr></thead>
                    <tbody>{(Object.keys(REMATCH_RULE_LABEL_FULL) as RematchRuleFull[]).flatMap(rule =>
                      rematch.samples[rule].map((s, i) => (
                        <tr key={`${rule}-${i}`}><td>{REMATCH_RULE_LABEL_FULL[rule]}
                          {rule === 'equivalencia_publicada' && s.equivalenceSetVersion != null
                            ? ` (conjunto v${s.equivalenceSetVersion})` : ''}</td>
                          <td>{s.studentName} · {s.enrollment}</td>
                          <td>{s.entryCode} · {s.entryName} ({s.entryPeriod}º · {s.entryHours}h)</td>
                          <td>{s.componentCode} · {s.componentName} ({s.componentPeriod}º · {s.componentHours}h)</td></tr>)))}
                    </tbody></table></div>
                </>)}
              <div className="m-actions" style={{ marginTop: 12 }}>
                <button type="button" className="m-btn primary" disabled={busy || rematch.resolvable === 0}
                  onClick={() => void run(async () => {
                    const r = await applyRematch(institutionId, rematch.matrixId);
                    setRematch(null); await reload();
                    return `Recasamento aplicado: ${r.matched} disciplina(s) casada(s) `
                      + `(${r.byRule.codigo_exato} por código exato, ${r.byRule.equivalencia_publicada} por equivalência publicada, ${r.byRule.code_period} por período, `
                      + `${r.byRule.code_name} por nome+CH, ${r.byRule.name_cross_code} por nome+CH+período `
                      + `com código de outra geração), ${r.proposals} proposta(s) de enriquecimento da matriz, `
                      + `${r.stillPending} pendência(s) restante(s) nesta matriz.`;
                  })}>Aplicar recasamento</button>
                <button type="button" className="m-btn ghost" disabled={busy}
                  onClick={() => setRematch(null)}>Cancelar</button>
              </div>
            </div>
          )}
          {migration && (
            <div className="m-panel" aria-label="Prévia da migração de históricos">
              <h4>Migração de históricos — {migration.courseName} · {migration.matrixLabel} v{migration.fromVersion} → v{migration.toVersion}</h4>
              <p className="m-soft">Prévia calculada no servidor, sem gravar nada. A migração re-vincula os
                históricos da versão antiga à publicada e refaz o casamento das disciplinas contra os
                componentes da nova versão, no lugar — nenhum histórico novo é criado. Disciplinas já
                casadas apontam para o componente correspondente; pendências passam pelo recasamento
                (código exato → período → nome+CH → nome+CH+período, nomes sem espaços). Validação humana
                é preservada: disciplina validada remapeada mantém a decisão; validada sem correspondente
                na nova versão volta a pendência, com a decisão anterior registrada na auditoria;
                disciplina rejeitada não é tocada. Histórico cuja matrícula já tem registro na nova
                versão é pulado (conflito) — a migração nunca duplica registros. Tudo fica na auditoria
                de cada histórico.</p>
              <div className="m-summary">
                <div className="m-stat info"><b>{migration.transcripts}</b><span>Históricos na v{migration.fromVersion}</span></div>
                <div className="m-stat ok"><b>{migration.migratable}</b><span>Migráveis</span></div>
                <div className="m-stat warn"><b>{migration.conflicts}</b><span>Em conflito (já na v{migration.toVersion})</span></div>
                <div className="m-stat ok"><b>{migration.automaticKept + migration.validatedKept}</b><span>Casamentos mantidos</span></div>
                <div className="m-stat warn"><b>{migration.automaticUnmatched + migration.validatedUnmatched}</b><span>Voltam a pendência</span></div>
                <div className="m-stat bad"><b>{migration.pendingBefore}</b><span>Pendências hoje</span></div>
                <div className="m-stat ok"><b>{migration.pendingResolved}</b><span>Pendências resolvidas</span></div>
                <div className="m-stat warn"><b>{migration.pendingAfter}</b><span>Pendências após</span></div>
              </div>
              {(Object.keys(REMATCH_RULE_LABEL) as RematchRule[]).some(rule => migration.samples[rule].length > 0) && (
                <>
                  <h4 style={{ marginTop: 16 }}>Amostras das pendências que serão resolvidas</h4>
                  <div className="m-scroll"><table aria-label="Amostras da migração">
                    <thead><tr><th>Regra</th><th>Aluno</th><th>Disciplina do histórico</th><th>Componente da nova versão</th></tr></thead>
                    <tbody>{(Object.keys(REMATCH_RULE_LABEL) as RematchRule[]).flatMap(rule =>
                      migration.samples[rule].map((s, i) => (
                        <tr key={`${rule}-${i}`}><td>{REMATCH_RULE_LABEL[rule]}</td>
                          <td>{s.studentName} · {s.enrollment}</td>
                          <td>{s.entryCode} · {s.entryName} ({s.entryPeriod}º · {s.entryHours}h)</td>
                          <td>{s.componentCode} · {s.componentName} ({s.componentPeriod}º · {s.componentHours}h)</td></tr>)))}
                    </tbody></table></div>
                </>)}
              <div className="m-actions" style={{ marginTop: 12 }}>
                <button type="button" className="m-btn primary" disabled={busy || migration.migratable === 0}
                  onClick={() => void run(async () => {
                    const r = await applyMatrixMigration(institutionId, migration.fromMatrixId, migration.toMatrixId);
                    setMigration(null); await reload();
                    return `Migração aplicada: ${r.transcriptsMigrated} histórico(s) movido(s) da v${r.fromVersion} para a v${r.toVersion} `
                      + `(${r.conflictsSkipped} pulado(s) por conflito), ${r.automaticKept + r.validatedKept} casamento(s) mantido(s), `
                      + `${r.matched} pendência(s) resolvida(s), ${r.automaticUnmatched + r.validatedUnmatched} devolvida(s) a pendência, `
                      + `${r.proposals} proposta(s) de enriquecimento, ${r.stillPending} pendência(s) restante(s) na matriz.`;
                  })}>Aplicar migração</button>
                <button type="button" className="m-btn ghost" disabled={busy}
                  onClick={() => setMigration(null)}>Cancelar</button>
              </div>
            </div>
          )}
          {refresh && refreshInput && (
            <div className="m-panel" aria-label="Prévia da atualização de leitura do histórico">
              <h4>Atualização de leitura — {refresh.studentName} · {refresh.enrollment} ({refresh.courseName} · {refresh.matrixLabel} v{refresh.matrixVersion})</h4>
              <p className="m-soft">Prévia calculada no servidor, sem gravar nada. A atualização confronta a
                leitura nova do PDF com as disciplinas já gravadas DESTE histórico: as que a leitura antiga
                descartou (ex.: código fatiado no fluxo do PDF) entram como disciplinas novas, com o
                casamento da importação (código exato → nome + CH); as já gravadas são mantidas na mesma
                linha, com leitura e casamento recalculados; as que têm decisão humana (validada ou
                rejeitada) NÃO são tocadas; e nenhuma disciplina gravada é apagada — a que a leitura nova
                não reencontrar é só contada abaixo, para conferência. Tudo fica na auditoria do histórico
                (eventos “refresh”), e casamentos refeitos podem ser revertidos um a um na trajetória.</p>
              <div className="m-summary">
                <div className="m-stat info"><b>{refresh.existing}</b><span>Disciplinas gravadas</span></div>
                <div className="m-stat info"><b>{refresh.read}</b><span>Lidas agora</span></div>
                <div className="m-stat ok"><b>{refresh.added}</b><span>Entram (não havia)</span></div>
                <div className="m-stat"><b>{refresh.kept}</b><span>Mantidas</span></div>
                <div className="m-stat"><b>{refresh.codeCorrections}</b><span>Códigos corrigidos</span></div>
                <div className="m-stat warn"><b>{refresh.preservedHuman}</b><span>Decisões humanas preservadas</span></div>
                <div className="m-stat bad"><b>{refresh.missing}</b><span>Não reencontradas (ficam)</span></div>
              </div>
              <p className="m-soft">Das que entram: {refresh.addedAutomatic} casam automaticamente e {refresh.addedPending} viram
                pendência de validação humana.</p>
              {refresh.samples.added.length > 0 && (
                <>
                  <h4 style={{ marginTop: 16 }}>Disciplinas que entram (amostra)</h4>
                  <div className="m-scroll"><table aria-label="Amostras da atualização de leitura">
                    <thead><tr><th>Código</th><th>Disciplina</th><th>Período</th><th>CH</th><th>Casamento</th></tr></thead>
                    <tbody>{refresh.samples.added.map((s, i) => (
                      <tr key={i}><td>{s.code}</td><td>{s.name}</td><td>{s.period}º</td><td>{s.hours}h</td>
                        <td>{s.rule === 'codigo_exato' ? 'Código exato' : s.rule === 'nome_ch' ? 'Nome + CH' : 'Pendência'}</td></tr>))}
                    </tbody></table></div>
                </>)}
              {refresh.samples.corrected.length > 0 && (
                <>
                  <h4 style={{ marginTop: 16 }}>Códigos corrigidos pela leitura nova (amostra)</h4>
                  <div className="m-scroll"><table aria-label="Correções de código da atualização">
                    <thead><tr><th>De</th><th>Para</th><th>Disciplina</th></tr></thead>
                    <tbody>{refresh.samples.corrected.map((s, i) => (
                      <tr key={i}><td>{s.fromCode}</td><td>{s.toCode}</td><td>{s.name} ({s.period}º)</td></tr>))}
                    </tbody></table></div>
                </>)}
              {refresh.missing > 0 && (
                <p className="m-warnbox">{refresh.missing} disciplina(s) gravada(s) não foi(ram) reencontrada(s)
                  nesta leitura — ela(s) NÃO será(ão) apagada(s); confira depois na trajetória
                  {refresh.samples.missing.length > 0 && <> (amostra: {refresh.samples.missing.map(s => `${s.code} · ${s.name}`).join('; ')})</>}.</p>)}
              <div className="m-actions" style={{ marginTop: 12 }}>
                <button type="button" className="m-btn primary" disabled={busy || (refresh.added === 0 && refresh.codeCorrections === 0)}
                  onClick={() => void run(async () => {
                    const r = await applyTranscriptRefresh(institutionId, refreshInput);
                    const transcriptId = r.transcriptId;
                    setRefresh(null); setRefreshInput(null); setPreview(null);
                    await reload(); setDetail(await getTranscript(institutionId, transcriptId));
                    return `Leitura atualizada: ${r.added} disciplina(s) recuperada(s) `
                      + `(${r.addedAutomatic} casada(s), ${r.addedPending} em pendência), `
                      + `${r.updated} linha(s) atualizada(s) (${r.codeCorrections} código(s) corrigido(s)), `
                      + `${r.preservedHuman} decisão(ões) humana(s) preservada(s), `
                      + `${r.missing} não reencontrada(s) (mantidas), ${r.proposals} proposta(s) de enriquecimento.`;
                  })}>Aplicar atualização de leitura</button>
                <button type="button" className="m-btn ghost" disabled={busy}
                  onClick={() => { setRefresh(null); setRefreshInput(null); }}>Cancelar</button>
              </div>
            </div>
          )}

          <div className="m-toolbar">
            <label className="m-field">Buscar por nome ou matrícula
              <input type="search" value={query} placeholder="Ex.: 02700337 ou parte do nome…"
                aria-label="Buscar na lista por nome ou matrícula"
                onChange={e => applyFilter(() => setQuery(e.target.value))} />
            </label>
            <label className="m-field">Curso
              <select value={courseFilter} aria-label="Filtrar por curso"
                onChange={e => applyFilter(() => { setCourseFilter(e.target.value); setMatrixFilter(''); })}>
                <option value="">Todos os cursos</option>
                {courseOptions.map(c => <option key={c.courseId} value={c.courseId}>{c.courseName}</option>)}
              </select>
            </label>
            <label className="m-field">Matriz/grade
              <select value={matrixFilter} aria-label="Filtrar por matriz"
                onChange={e => applyFilter(() => setMatrixFilter(e.target.value))}>
                <option value="">Todas as matrizes</option>
                {matrixOptions.map(m => <option key={m.matrixId} value={m.matrixId}>{m.courseName} · {m.matrixLabel} v{m.matrixVersion}</option>)}
              </select>
            </label>
            <label className="m-field">Situação (reprovações)
              <select value={situation} aria-label="Filtrar por situação"
                onChange={e => applyFilter(() => setSituation(e.target.value as SituationFilter))}>
                <option value="todas">Todas</option>
                <option value="com_reprovacoes">Com reprovações</option>
                <option value="sem_reprovacoes">Sem reprovações</option>
              </select>
            </label>
            <div className="m-field">Pendências
              <div className="m-chips" role="group" aria-label="Filtrar por pendências">
                <button type="button" className="m-chip" aria-pressed={!onlyPending}
                  onClick={() => applyFilter(() => setOnlyPending(false))}>Todos</button>
                <button type="button" className="m-chip" aria-pressed={onlyPending}
                  onClick={() => applyFilter(() => setOnlyPending(true))}>Com pendências</button>
              </div>
            </div>
            {courses.length > 0 && (
              <div className="m-field">Alunos em 2026/2
                <div className="m-chips" role="group" aria-label="Filtrar por alunos em 2026/2">
                  <button type="button" className="m-chip" aria-pressed={!onlyEmptyCourses}
                    onClick={() => applyFilter(() => setOnlyEmptyCourses(false))}>Com alunos</button>
                  <button type="button" className="m-chip" aria-pressed={onlyEmptyCourses}
                    onClick={() => applyFilter(() => setOnlyEmptyCourses(true))}>Sem alunos em 2026/2</button>
                </div>
              </div>
            )}
          </div>
          {onlyEmptyCourses
            ? <p className="m-soft" role="status">
                {emptyCourses.length} curso(s) sem alunos em 2026/2 — nenhum histórico importado no semestre.
              </p>
            : filtered.length === 0
              ? <p role="status" className="m-empty">Nenhum histórico neste recorte. Ajuste a busca/filtros.</p>
              : <p className="m-soft" role="status">
                  Mostrando {pageData.from}–{pageData.to} de {pageData.total} histórico(s) neste recorte · {summary.total} no total.
                </p>}
          {onlyEmptyCourses && (
            <>
              <h4>Cursos sem alunos em 2026/2 ({emptyCourses.length})</h4>
              <p className="m-soft">Cursos do cadastro da instituição sem nenhum histórico importado em 2026/2.
                Matriz publicada com zero históricos indica o provável curso sem alunos no semestre;
                “sem matriz” ou só com rascunho indica curso ainda não trabalhado nesta esteira.</p>
              {emptyCourses.length === 0
                ? <p className="m-empty">Todos os cursos da instituição têm históricos importados.</p>
                : <div className="m-scroll"><table aria-label="Cursos sem alunos em 2026/2">
                    <thead><tr><th>Curso</th><th>Matriz</th><th>Históricos</th></tr></thead>
                    <tbody>{emptyCourses.map(c => (
                      <tr key={c.courseId}><td>{c.courseName}</td>
                        <td>{EMPTY_COURSE_MATRIX_LABEL[c.matrixState]}</td><td>0</td></tr>))}
                    </tbody></table></div>}
            </>
          )}
        </>
      )}
      {!onlyEmptyCourses && pageData.items.map(t => (
        <article key={t.id} className="m-card">
          <div className="m-card-main">
            <div className="m-card-title">{t.studentName} <span className="m-soft">· {t.enrollment}</span></div>
            <div className="m-meta">{t.courseName} · {t.matrixLabel} v{t.matrixVersion} · ingresso {t.entrySemester ?? '—'}
              {t.classGroup && <> · turma {t.classGroup}</>}
              {t.overallAverage != null && <> · média global {t.overallAverage.toFixed(2)}</>}
              {t.failureCount != null && t.failureCount > 0 && <> · {t.failureCount} reprovação(ões)</>}
              {t.enrollmentSemesters != null && <> · vínculo {t.enrollmentSemesters} semestre(s)</>}</div>
          </div>
          <div className="m-nums">
            <div><b>{t.entryCount}</b><span>Disciplinas</span></div>
            <div><b>{t.pendingCount}</b><span>Pendências</span></div>
          </div>
          <div className="m-actions">
            <button type="button" className="m-btn" disabled={busy}
              onClick={() => openTrajectory(t.id)}>
              Trajetória e o que falta</button>
          </div>
        </article>
      ))}
      {summary && !onlyEmptyCourses && pageData.pageCount > 1 && (
        <nav className="m-actions" aria-label="Paginação dos históricos" style={{ marginTop: 12, marginLeft: 0, alignItems: 'center' }}>
          <button type="button" className="m-btn" disabled={pageData.page <= 1}
            onClick={() => setPage(pageData.page - 1)}>Anterior</button>
          <span className="m-soft">Página {pageData.page} de {pageData.pageCount}</span>
          <button type="button" className="m-btn" disabled={pageData.page >= pageData.pageCount}
            onClick={() => setPage(pageData.page + 1)}>Próxima</button>
        </nav>
      )}

      <FrequenciaResumoFinal institutionId={institutionId} courses={courses} canWrite={canWrite} />

      {detail && trajectory && (
        <div className="m-panel" ref={detailRef} tabIndex={-1} aria-label="Trajetória do aluno">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
            <h4>{detail.transcript.studentName} — {detail.transcript.courseName} · {detail.transcript.matrixLabel} v{detail.transcript.matrixVersion}</h4>
            <button type="button" className="m-btn ghost" onClick={() => setDetail(null)}>Fechar trajetória</button>
          </div>
          {detail.transcript.classGroup && <p className="m-soft">Turma/sala: {detail.transcript.classGroup}</p>}
          <div className="m-summary">
            <div className="m-stat ok"><b>{trajectory.completedHours}h</b><span>Integralizada</span></div>
            <div className="m-stat info"><b>{trajectory.percent}%</b><span>Da matriz ({trajectory.matrixTotalHours}h)</span></div>
            <div className="m-stat warn"><b>{trajectory.remainingHours}h</b><span>Restante</span></div>
            <div className="m-stat bad"><b>{trajectory.pendingCount}</b><span>Pendências</span></div>
            <div className="m-stat info"><b>{detail.transcript.overallAverage != null ? detail.transcript.overallAverage.toFixed(2) : '—'}</b><span>Média global</span></div>
            <div className="m-stat bad"><b>{detail.transcript.failureCount ?? '—'}</b><span>Reprovações</span></div>
          </div>
          {(() => {
            const jub = computeJubilamentoControl(detail.transcript.enrollmentSemesters, regularDurationSemesters(detail.components));
            if (jub.status === 'sem_dados') return null;
            const text = <>Tempo de integralização (jubilamento): <b>{jub.enrollmentSemesters} semestre(s) de vínculo</b>
              {' '}· duração regular {jub.regularSemesters} semestres · limite máximo {jub.maxSemesters} semestres
              {' '}(parâmetro: duração regular + 50%, a confirmar no regimento) · restam {jub.remainingSemesters} semestre(s).
              {' '}Tempo corrido desde o ingresso, sem desconto de trancamentos.</>;
            if (jub.status === 'excedido') return <p role="alert" className="m-error">{text} <b>Vínculo acima do limite máximo.</b></p>;
            if (jub.status === 'ultimo_ano') return <p className="m-warnbox">{text} <b>Aluno no último ano do limite.</b></p>;
            return <p className="m-soft">{text}</p>;
          })()}
          <p className="m-soft">
            {Object.entries(trajectory.byCategory).map(([k, v]) => `${k}: ${v.count} (${v.hours}h)`).join(' · ') || 'Nada integralizado ainda.'}
          </p>
          <p className="m-soft">Por semestre: {trajectory.bySemester.map(s => `${s.semester}: ${s.hours}h`).join(' · ') || '—'}</p>

          <h4 style={{ marginTop: 16 }}>Pendências de validação</h4>
          {detail.entries.filter(e => e.matchStatus === 'pendencia').length === 0
            ? <p className="m-soft">Nenhuma pendência.</p> : (
            <>
              <label className="m-field">Fundamento da decisão
                <input value={justification} onChange={e => setJustification(e.target.value)}
                  placeholder="Ex.: conferido no histórico oficial e na matriz vigente" /></label>
              <div className="m-scroll"><table>
                <thead><tr><th>Código</th><th>Disciplina do histórico</th><th>CH</th><th>Evidência</th><th>Vincular a</th><th>Ação</th></tr></thead>
                <tbody>{detail.entries.filter(e => e.matchStatus === 'pendencia').map(e => (
                  <tr key={e.id}><td>{e.code}</td><td>{e.name} ({e.semester ?? '—'})</td><td>{e.hours}h</td><td>{e.evidence}</td>
                    <td><select aria-label={`Componente para ${e.name}`} value={linkChoice[e.id] ?? ''}
                      onChange={ev => setLinkChoice({ ...linkChoice, [e.id]: ev.target.value })}>
                      <option value="">Selecione…</option>
                      {detail.components.map(c => <option key={c.id} value={c.id}>{c.period}º · {c.code} · {c.name} ({c.hoursTotal}h)</option>)}
                    </select></td>
                    <td><div className="m-actions">
                      <button type="button" className="m-btn primary" disabled={busy || !linkChoice[e.id] || justification.trim().length < 10}
                        onClick={() => void run(async () => { await decidePendency(institutionId, e.id, linkChoice[e.id], justification);
                          setDetail(await getTranscript(institutionId, detail.transcript.id)); await reload(); return 'Pendência validada e vinculada.'; })}>Validar vínculo</button>
                      <button type="button" className="m-btn ghost" disabled={busy || justification.trim().length < 10}
                        onClick={() => void run(async () => { await decidePendency(institutionId, e.id, null, justification);
                          setDetail(await getTranscript(institutionId, detail.transcript.id)); await reload(); return 'Pendência rejeitada com fundamento.'; })}>Rejeitar</button>
                    </div></td></tr>))}
                </tbody></table></div>
            </>)}

          <h4 style={{ marginTop: 16 }}>O que falta ({trajectory.missing.length} componentes · {trajectory.remainingHours}h)</h4>
          <div className="m-scroll"><table>
            <thead><tr><th>Per.</th><th>Código</th><th>Componente</th><th>CH</th><th>Pré-requisitos pendentes</th></tr></thead>
            <tbody>{trajectory.missing.map(c => (
              <tr key={c.code}><td>{c.period}º</td><td>{c.code}</td><td>{c.name}</td><td>{c.hours}h</td>
                <td>{c.prerequisites.join('; ') || '—'}</td></tr>))}
            </tbody></table></div>

          <h4 style={{ marginTop: 16 }}>Casamentos registrados</h4>
          <div className="m-scroll"><table>
            <thead><tr><th>Semestre</th><th>Disciplina</th><th>Média</th><th>Faltas</th><th>Situação</th><th>Componente</th><th>Regra</th><th>Ação</th></tr></thead>
            <tbody>{detail.entries.filter(e => e.componentCode).map(e => (
              <tr key={e.id}><td>{e.semester}</td><td>{e.code} · {e.name}</td><td>{e.grade ?? '—'}</td><td>{e.absences ?? '—'}</td>
                <td>{situationLabel(e.situation)} ({entryCategory(e.situation)})</td><td>{e.componentCode}</td><td>{MATCH_RULE_LABEL[e.matchRule] ?? e.matchRule}</td>
                <td>{canWrite && <button type="button" className="m-btn ghost" disabled={busy || justification.trim().length < 10}
                  onClick={() => void run(async () => { await revertMatch(institutionId, e.id, justification);
                    setDetail(await getTranscript(institutionId, detail.transcript.id)); await reload();
                    return 'Casamento revertido para pendência.'; })}>Reverter</button>}</td></tr>))}
            </tbody></table></div>
          {canWrite && <p className="m-soft">Para reverter um casamento, informe o fundamento no campo das pendências.</p>}

          <FrequenciaAlunoPanel institutionId={institutionId} enrollment={detail.transcript.enrollment} />

          {detail.enrichmentProposals.length > 0 && (<>
            <h4 style={{ marginTop: 16 }}>Propostas de enriquecimento da matriz (pendentes)</h4>
            <div className="m-scroll"><table>
              <thead><tr><th>Componente</th><th>Campo</th><th>Atual</th><th>Proposto</th><th>Evidência</th><th>Estado</th></tr></thead>
              <tbody>{detail.enrichmentProposals.map(p => (
                <tr key={p.id}><td>{p.componentCode ?? '—'}</td><td>{p.field === 'code' ? 'Código' : 'CH'}</td>
                  <td>{p.currentValue ?? '—'}</td><td>{p.proposedValue}</td><td>{p.evidence}</td><td>{p.status}</td></tr>))}
              </tbody></table></div>
          </>)}
        </div>
      )}
    </div>
  );
}
export { matchEntries };
