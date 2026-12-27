import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isFullAccess, type Role } from '@/lib/area';
import {
  matrixHoursSum,
  normalizeName,
  planComplementaryAdjustment,
  validateMatrixDraft,
  type ComponentKind,
  type MatrixComponentInput,
  type ParsedCourseGrid,
} from '@/lib/matrizes-integralizacao';
import {
  archiveMatrix,
  getMatrix,
  listMatrices,
  newMatrixVersion,
  publishMatrix,
  readEorbitMatrixPdf,
  readGradesDocx,
  saveMatrixDraft,
  updateMatrixMetadata,
  updateMatrixSourceNote,
  type MatrixDetail,
  type MatrixSummary,
} from '@/lib/matrizes-integralizacao-api';
import EquivalenciasMatrizes from '@/components/area/EquivalenciasMatrizes';
import HistoricosAluno from '@/components/area/HistoricosAluno';
import ProfessorTurma from '@/components/area/ProfessorTurma';
import PlanilhaIesImportacao from '@/components/area/PlanilhaIesImportacao';
import EnsalamentoDemanda from '@/components/area/EnsalamentoDemanda';

type Course = { id: string; name: string; code?: string | null };

const STATUS_LABEL: Record<string, string> = {
  draft: 'Rascunho',
  published: 'Publicada',
  archived: 'Arquivada',
};
const KIND_LABEL: Record<ComponentKind, string> = {
  obrigatoria: 'Obrigatória',
  optativa: 'Optativa',
  atividades_complementares: 'Ativ. complementares',
  estagio: 'Estágio',
  tcc: 'TCC',
  extensao: 'Extensão',
};


/* Leitura clara do módulo: sistema visual único (Matrizes + Equivalências). */
const MAT360_CSS = `
.mat360{--m-ink:#17233b;--m-soft:#475569;--m-line:#dbe3ef;--m-card:#fff;--m-bg:#f6f8fc;--m-accent:#1d4ed8;--m-accent-bg:#e3ecfd;--m-ok:#166534;--m-ok-bg:#dcfce7;--m-warn:#92400e;--m-warn-bg:#fef3c7;--m-bad:#b91c1c;--m-bad-bg:#fee2e2;--m-mut:#64748b;--m-mut-bg:#e8edf5;color:var(--m-ink);font-size:15px;line-height:1.5}
.mat360 h2{font-size:24px;line-height:1.2;margin:0 0 6px;letter-spacing:-.01em}
.mat360 h3{font-size:18px;margin:26px 0 10px}
.mat360 h4{font-size:16px;margin:0}
.mat360 p{margin:6px 0}
.mat360 .m-soft{color:var(--m-soft)}
.mat360 .m-tabs{display:inline-flex;gap:4px;background:var(--m-mut-bg);border:1px solid var(--m-line);border-radius:999px;padding:4px;margin:14px 0 4px;flex-wrap:wrap}
.mat360 .m-tabs button{border:0;background:transparent;color:var(--m-soft);font:inherit;font-weight:600;padding:8px 18px;border-radius:999px;cursor:pointer;min-height:40px}
.mat360 .m-tabs button[aria-pressed="true"]{background:var(--m-accent);color:#fff}
.mat360 .m-summary{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin:14px 0}
.mat360 .m-stat{background:var(--m-card);border:1px solid var(--m-line);border-top:4px solid var(--m-mut);border-radius:12px;padding:12px 14px}
.mat360 .m-stat b{display:block;font-size:26px;line-height:1.1}
.mat360 .m-stat span{color:var(--m-soft);font-size:13px;font-weight:600;text-transform:uppercase;letter-spacing:.04em}
.mat360 .m-stat.ok{border-top-color:var(--m-ok)}.mat360 .m-stat.warn{border-top-color:#d97706}.mat360 .m-stat.bad{border-top-color:var(--m-bad)}.mat360 .m-stat.info{border-top-color:var(--m-accent)}
.mat360 .m-toolbar{display:flex;gap:10px;flex-wrap:wrap;align-items:end;background:var(--m-bg);border:1px solid var(--m-line);border-radius:12px;padding:12px;margin:12px 0}
.mat360 .m-field{display:flex;flex-direction:column;gap:4px;font-size:13px;font-weight:600;color:var(--m-soft)}
.mat360 input,.mat360 select{font:inherit;color:var(--m-ink);background:#fff;border:1px solid #b6c2d6;border-radius:8px;padding:8px 10px;min-height:40px;max-width:100%}
.mat360 textarea{font:inherit;color:var(--m-ink);background:#fff;border:1px solid #b6c2d6;border-radius:8px;padding:8px 10px;width:100%;box-sizing:border-box}
.mat360 input[type="checkbox"]{min-height:auto;width:18px;height:18px;accent-color:var(--m-accent)}
.mat360 input[type="radio"]{min-height:auto;width:18px;height:18px;accent-color:var(--m-accent);flex:none;margin-top:2px}
.mat360 .m-planos{display:flex;flex-direction:column;gap:8px;margin:10px 0}
.mat360 .m-plano{display:flex;gap:8px;align-items:flex-start;background:#fff;border:1px solid var(--m-line);border-radius:10px;padding:10px 12px;font-size:14px;font-weight:500;color:var(--m-ink);cursor:pointer}
.mat360 .m-plano small{display:block;color:var(--m-soft);font-weight:500}
.mat360 .m-chips{display:flex;gap:6px;flex-wrap:wrap}
.mat360 .m-chip{border:1px solid #b6c2d6;background:#fff;color:var(--m-soft);font:inherit;font-weight:600;padding:7px 14px;border-radius:999px;cursor:pointer;min-height:38px}
.mat360 .m-chip[aria-pressed="true"]{background:var(--m-ink);border-color:var(--m-ink);color:#fff}
.mat360 .m-course{margin:20px 0 8px;font-size:16px;display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}
.mat360 .m-course small{color:var(--m-soft);font-weight:500}
.mat360 .m-card{background:var(--m-card);border:1px solid var(--m-line);border-radius:14px;padding:14px 16px;margin:8px 0;display:flex;gap:14px;flex-wrap:wrap;align-items:center;box-shadow:0 1px 2px rgba(23,35,59,.05)}
.mat360 .m-card-main{flex:1 1 320px;min-width:0}
.mat360 .m-card-title{font-weight:700;font-size:16px}
.mat360 .m-meta{color:var(--m-soft);font-size:13.5px;margin-top:2px}
.mat360 .m-nums{display:flex;gap:16px;flex-wrap:wrap;text-align:right}
.mat360 .m-nums div b{display:block;font-size:17px}
.mat360 .m-nums div span{font-size:12px;color:var(--m-soft);text-transform:uppercase;letter-spacing:.04em;font-weight:600}
.mat360 .m-actions{display:flex;gap:8px;flex-wrap:wrap;margin-left:auto}
.mat360 button{font:inherit}
.mat360 .m-btn{border:1px solid #b6c2d6;background:#fff;color:var(--m-ink);font-weight:600;padding:8px 16px;border-radius:9px;cursor:pointer;min-height:40px}
.mat360 .m-btn:hover:not(:disabled){border-color:var(--m-accent);color:var(--m-accent)}
.mat360 .m-btn.primary{background:var(--m-accent);border-color:var(--m-accent);color:#fff}
.mat360 .m-btn.primary:hover:not(:disabled){background:#1e40af;color:#fff}
.mat360 .m-btn.ghost{border-color:transparent;color:var(--m-soft)}
.mat360 .m-btn:disabled{opacity:.5;cursor:not-allowed}
.mat360 button:focus-visible,.mat360 input:focus-visible,.mat360 select:focus-visible{outline:3px solid #93c5fd;outline-offset:2px}
.mat360 .m-pill{display:inline-block;padding:2px 10px;border-radius:999px;font-size:12.5px;font-weight:700;vertical-align:middle}
.mat360 .m-pill.draft{background:var(--m-warn-bg);color:var(--m-warn)}
.mat360 .m-pill.published{background:var(--m-ok-bg);color:var(--m-ok)}
.mat360 .m-pill.archived{background:var(--m-mut-bg);color:var(--m-mut)}
.mat360 .m-pill.div{background:var(--m-bad-bg);color:var(--m-bad)}
.mat360 .m-pill.ok{background:var(--m-ok-bg);color:var(--m-ok)}
.mat360 .m-pill.info{background:var(--m-accent-bg);color:var(--m-accent)}
.mat360 .m-notice{background:var(--m-ok-bg);color:var(--m-ok);border:1px solid #86efac;border-radius:10px;padding:10px 14px;font-weight:600}
.mat360 .m-error{background:var(--m-bad-bg);color:var(--m-bad);border:1px solid #fca5a5;border-radius:10px;padding:10px 14px;font-weight:600}
.mat360 .m-warnbox{background:var(--m-warn-bg);color:var(--m-warn);border:1px solid #fcd34d;border-radius:10px;padding:10px 14px;margin:10px 0}
.mat360 .m-panel{background:var(--m-card);border:1px solid var(--m-line);border-radius:14px;padding:16px;margin-top:16px}
.mat360 .m-scroll{overflow:auto;border:1px solid var(--m-line);border-radius:12px;margin-top:10px}
.mat360 table{border-collapse:collapse;width:100%;font-size:14px}
.mat360 th{position:sticky;top:0;background:#eef2f9;color:var(--m-ink);text-align:left;font-size:12px;text-transform:uppercase;letter-spacing:.05em;padding:10px 12px;border-bottom:2px solid var(--m-line);z-index:1;white-space:nowrap}
.mat360 td{padding:9px 12px;border-bottom:1px solid #e8edf5;vertical-align:top}
.mat360 tbody tr:nth-child(even){background:#f8fafc}
.mat360 tbody tr:hover{background:#eff4fe}
.mat360 .m-period{background:var(--m-bg);border:1px solid var(--m-line);border-radius:12px;padding:12px 14px;margin:12px 0}
.mat360 .m-period h5{margin:0 0 8px;font-size:15px;display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}
.mat360 .m-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;margin:12px 0}
.mat360 .m-empty{background:var(--m-bg);border:1px dashed #b6c2d6;border-radius:12px;padding:20px;text-align:center;color:var(--m-soft)}
.mat360 .m-overlay{position:fixed;inset:0;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;padding:16px;z-index:60}
.mat360 .m-dialog{background:#fff;border-radius:16px;max-width:560px;width:100%;max-height:90vh;overflow:auto;padding:20px;box-shadow:0 20px 50px rgba(15,23,42,.35)}
.mat360 .m-dialog h4{font-size:18px;margin-bottom:8px}
.mat360 .m-dialog textarea{font:inherit;color:var(--m-ink);background:#fff;border:1px solid #b6c2d6;border-radius:8px;padding:8px 10px;width:100%;box-sizing:border-box}
.mat360 .m-dialog .m-actions{margin-top:16px;justify-content:flex-end}
.mat360 .m-kv{display:grid;grid-template-columns:1fr auto;gap:4px 16px;background:var(--m-bg);border:1px solid var(--m-line);border-radius:12px;padding:12px 14px;margin:12px 0}
.mat360 .m-kv dt{color:var(--m-soft)} .mat360 .m-kv dd{margin:0;font-weight:700;text-align:right}
@media (max-width:640px){.mat360{font-size:14.5px}.mat360 h2{font-size:20px}.mat360 .m-nums{text-align:left}.mat360 .m-actions{margin-left:0;width:100%}.mat360 .m-actions .m-btn{flex:1}.mat360 td,.mat360 th{padding:8px}}
`;

function StatusPill({ status }: { status: string }) {
  return <span className={`m-pill ${status}`}>{STATUS_LABEL[status] ?? status}</span>;
}

function DivergencePill({ hoursSum, declared }: { hoursSum: number; declared: number | null }) {
  if (!declared) return <span className="m-pill info">CH declarada a informar</span>;
  const diff = hoursSum - declared;
  if (diff === 0) return <span className="m-pill ok">CH fecha ✓</span>;
  return (
    <span className="m-pill div">
      Divergência de {diff > 0 ? '+' : ''}{diff}h
    </span>
  );
}

interface ImportState {
  filename: string;
  sha256: string;
  grids: ParsedCourseGrid[];
  /** Fluxo que leu o arquivo: 'eorbit' (PDF oficial) ou 'word' (grades .docx). */
  sourceKind: 'eorbit' | 'word';
}

export default function MatrizesIntegralizacao({
  institutionId,
  courses,
  role,
}: {
  institutionId: string;
  courses: Course[];
  role: Role | null;
}) {
  const canWriteRole = isFullAccess(role) || role === 'coordenador' || role === 'nde';
  const [matrices, setMatrices] = useState<MatrixSummary[] | null>(null);
  const [canWrite, setCanWrite] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [courseFilter, setCourseFilter] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'published' | 'archived' | 'divergent'>('all');
  const [imported, setImported] = useState<ImportState | null>(null);
  const [importError, setImportError] = useState('');
  const [detail, setDetail] = useState<MatrixDetail | null>(null);
  const [areaInterna, setAreaInterna] = useState<'matrizes' | 'equivalencias' | 'historicos' | 'ensalamento' | 'professores' | 'planilhas'>('matrizes');
  const [confirming, setConfirming] = useState<ConfirmState | null>(null);
  const [editing, setEditing] = useState<{ matrix: MatrixSummary; opener: HTMLElement } | null>(null);

  const reload = useCallback(async () => {
    setLoadError('');
    try {
      const result = await listMatrices(institutionId);
      setMatrices(result.matrices);
      setCanWrite(result.canWrite);
    } catch (e) {
      setMatrices(null);
      setLoadError(e instanceof Error ? e.message : 'Não foi possível carregar as matrizes.');
    }
  }, [institutionId]);

  useEffect(() => { void reload(); }, [reload]);

  const summary = useMemo(() => {
    const all = matrices ?? [];
    return {
      total: all.length,
      published: all.filter(m => m.status === 'published').length,
      draft: all.filter(m => m.status === 'draft').length,
      archived: all.filter(m => m.status === 'archived').length,
      divergent: all.filter(m => m.totalHoursDeclared && m.hoursSum !== m.totalHoursDeclared).length,
    };
  }, [matrices]);

  const visible = useMemo(() => {
    const term = normalizeName(search.trim());
    return (matrices ?? []).filter(m => {
      if (courseFilter && m.courseId !== courseFilter) return false;
      if (statusFilter === 'divergent') {
        if (!m.totalHoursDeclared || m.hoursSum === m.totalHoursDeclared) return false;
      } else if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      if (term && !normalizeName(`${m.courseName} ${m.label} ${m.shift}`).includes(term)) return false;
      return true;
    });
  }, [matrices, courseFilter, statusFilter, search]);

  const grouped = useMemo(() => {
    const groups = new Map<string, MatrixSummary[]>();
    for (const m of visible) {
      const list = groups.get(m.courseName) ?? [];
      list.push(m);
      groups.set(m.courseName, list);
    }
    return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'));
  }, [visible]);

  async function onImportFile(file: File | undefined) {
    if (!file) return;
    setImportError('');
    setNotice('');
    setBusy(true);
    try {
      const { courses: grids, sha256 } = await readGradesDocx(file);
      setImported({ filename: file.name, sha256, grids, sourceKind: 'word' });
      setNotice(`Pré-visualização pronta: ${grids.length} curso(s) lidos de ${file.name}. Nada foi salvo ainda.`);
    } catch (e) {
      setImported(null);
      setImportError(e instanceof Error ? e.message : 'Não foi possível ler o arquivo de grades.');
    } finally {
      setBusy(false);
    }
  }

  async function onImportEorbitFile(file: File | undefined) {
    if (!file) return;
    setImportError('');
    setNotice('');
    setBusy(true);
    try {
      const { courses: grids, sha256 } = await readEorbitMatrixPdf(file);
      setImported({ filename: file.name, sha256, grids, sourceKind: 'eorbit' });
      const grid = grids[0];
      setNotice(grid.courseName
        ? `Pré-visualização pronta: matriz oficial do e-ORBIT de ${grid.courseName} — ${grid.components.length} componentes com código, ${matrixHoursSum(grid.components)}h somadas. Nada foi salvo ainda.`
        : `Pré-visualização pronta: matriz oficial do e-ORBIT — ${grid.components.length} componentes com código, ${matrixHoursSum(grid.components)}h somadas. O arquivo não traz o nome do curso no cabeçalho (o portal imprime assim para esta grade): vale o curso que você selecionar em "Curso no portal". Nada foi salvo ainda.`);
    } catch (e) {
      setImported(null);
      setImportError(e instanceof Error ? e.message : 'Não foi possível ler o PDF da matriz do e-ORBIT.');
    } finally {
      setBusy(false);
    }
  }

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setNotice('');
    setLoadError('');
    try {
      setNotice(await action());
      await reload();
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Operação recusada.');
    } finally {
      setBusy(false);
    }
  }

  async function openPublishConfirm(m: MatrixSummary, opener: HTMLElement) {
    setConfirming({ kind: 'publish', matrix: m, opener, detail: null, loadError: '' });
    try {
      const loaded = await getMatrix(institutionId, m.id);
      setConfirming(prev => (prev?.kind === 'publish' && prev.matrix.id === m.id
        ? { ...prev, detail: loaded } : prev));
    } catch (e) {
      setConfirming(prev => (prev?.kind === 'publish' && prev.matrix.id === m.id
        ? { ...prev, loadError: e instanceof Error ? e.message : 'Não foi possível conferir a matriz.' } : prev));
    }
  }

  return (
    <section aria-label="Matrizes e Integralização 360°" className="mat360" style={{ padding: '4px 0 24px' }}>
      <style>{MAT360_CSS}</style>
      <header>
        <h2>🧭 Matrizes e Integralização 360°</h2>
        <p className="m-soft">
          Hospedagem das matrizes curriculares oficiais por curso, com importação da matriz oficial
          do e-ORBIT em PDF e das grades em Word, curadoria antes de publicar e versão imutável
          após a publicação.
        </p>
      </header>

      <nav aria-label="Áreas do módulo" className="m-tabs">
        <button type="button" aria-pressed={areaInterna === 'matrizes'}
          onClick={() => setAreaInterna('matrizes')}>Matrizes</button>
        <button type="button" aria-pressed={areaInterna === 'equivalencias'}
          onClick={() => setAreaInterna('equivalencias')}>Equivalências</button>
        <button type="button" aria-pressed={areaInterna === 'historicos'}
          onClick={() => setAreaInterna('historicos')}>Históricos e trajetória</button>
        <button type="button" aria-pressed={areaInterna === 'ensalamento'}
          onClick={() => setAreaInterna('ensalamento')}>Ensalamento</button>
        <button type="button" aria-pressed={areaInterna === 'professores'}
          onClick={() => setAreaInterna('professores')}>Professores e turmas</button>
        <button type="button" aria-pressed={areaInterna === 'planilhas'}
          onClick={() => setAreaInterna('planilhas')}>Importação de planilhas</button>
      </nav>

      {areaInterna === 'historicos' ? (
        matrices === null && !loadError ? (
          <p role="status">Carregando matrizes…</p>
        ) : (
          <HistoricosAluno institutionId={institutionId} matrices={matrices ?? []} canWrite={canWrite} courses={courses} />
        )
      ) : areaInterna === 'ensalamento' ? (
        <EnsalamentoDemanda institutionId={institutionId} courses={courses} />
      ) : areaInterna === 'professores' ? (
        matrices === null && !loadError ? (
          <p role="status">Carregando matrizes…</p>
        ) : (
          <ProfessorTurma institutionId={institutionId} canWrite={canWrite}
            courses={courses.map(c => ({ id: c.id, name: c.name, code: c.code,
              hasPublishedMatrix: (matrices ?? []).some(m => m.courseId === c.id && m.status === 'published') }))} />
        )
      ) : areaInterna === 'planilhas' ? (
        <PlanilhaIesImportacao institutionId={institutionId} canWrite={canWrite} />
      ) : areaInterna === 'equivalencias' ? (
        matrices === null && !loadError ? (
          <p role="status">Carregando matrizes…</p>
        ) : (
          <EquivalenciasMatrizes
            institutionId={institutionId}
            matrices={matrices ?? []}
            canWrite={canWrite}
          />
        )
      ) : (
      <>
      {notice && <p role="status" className="m-notice">{notice}</p>}
      {loadError && <p role="alert" className="m-error">{loadError}</p>}

      {matrices !== null && (
        <div className="m-summary" aria-label="Resumo das matrizes">
          <div className="m-stat info"><b>{summary.total}</b><span>Matrizes</span></div>
          <div className="m-stat ok"><b>{summary.published}</b><span>Publicadas</span></div>
          <div className="m-stat warn"><b>{summary.draft}</b><span>Em rascunho</span></div>
          <div className="m-stat"><b>{summary.archived}</b><span>Arquivadas</span></div>
          <div className="m-stat bad"><b>{summary.divergent}</b><span>Com divergência de CH</span></div>
        </div>
      )}

      <h3>Matrizes hospedadas</h3>
      <div className="m-toolbar">
        <label className="m-field">Buscar curso ou rótulo
          <input type="search" value={search} placeholder="Ex.: Direito, Matriz 3…"
            onChange={e => setSearch(e.target.value)} />
        </label>
        <label className="m-field">Curso
          <select value={courseFilter} onChange={e => setCourseFilter(e.target.value)}>
            <option value="">Todos os cursos</option>
            {courses.map(c => (
              <option key={c.id} value={c.id}>{c.code ? `${c.code} · ` : ''}{c.name}</option>
            ))}
          </select>
        </label>
        <div className="m-field">Estado
          <div className="m-chips" role="group" aria-label="Filtrar por estado">
            {([
              ['all', 'Todas'], ['published', 'Publicadas'], ['draft', 'Rascunhos'],
              ['archived', 'Arquivadas'], ['divergent', 'Divergência de CH'],
            ] as const).map(([value, text]) => (
              <button key={value} type="button" className="m-chip"
                aria-pressed={statusFilter === value}
                onClick={() => setStatusFilter(value)}>{text}</button>
            ))}
          </div>
        </div>
      </div>

      {matrices === null && !loadError && <p role="status">Carregando matrizes…</p>}
      {matrices !== null && visible.length === 0 && (
        <p role="status" className="m-empty">
          Nenhuma matriz neste recorte. Ajuste a busca/filtros ou importe o arquivo de grades abaixo para começar pela curadoria.
        </p>
      )}
      {matrices !== null && visible.length > 0 && (
        <p className="m-soft" role="status">
          Mostrando {visible.length} de {summary.total} matriz(es), agrupadas por curso.
        </p>
      )}
      {grouped.map(([courseName, items]) => (
        <div key={courseName}>
          <h4 className="m-course">{courseName}
            <small>{items.length} matriz(es) · {items.filter(m => m.status === 'published').length} publicada(s)</small>
          </h4>
          {items.map(m => (
            <article key={m.id} className="m-card">
              <div className="m-card-main">
                <div className="m-card-title">
                  {m.label} <span className="m-soft">· v{m.version}</span>{' '}
                  <StatusPill status={m.status} />{' '}
                  <DivergencePill hoursSum={m.hoursSum} declared={m.totalHoursDeclared} />
                </div>
                <div className="m-meta">
                  {m.shift || 'Turno a informar'} · {m.modality || 'Modalidade a informar'} · Vigência{' '}
                  {m.validFromSemester ?? 'a informar'}{m.validToSemester ? ` a ${m.validToSemester}` : ''}
                </div>
              </div>
              <div className="m-nums" aria-label="Números da matriz">
                <div><b>{m.componentCount}</b><span>Componentes</span></div>
                <div><b>{m.hoursSum}h</b><span>CH somada</span></div>
                <div><b>{m.totalHoursDeclared ? `${m.totalHoursDeclared}h` : '—'}</b><span>CH declarada</span></div>
              </div>
              <div className="m-actions">
                <button type="button" className="m-btn" disabled={busy} onClick={() => void run(async () => {
                  setDetail(await getMatrix(institutionId, m.id));
                  return `Matriz ${m.label} v${m.version} aberta para conferência.`;
                })}>Conferir</button>
                {canWrite && m.status === 'draft' && (
                  <button type="button" className="m-btn" disabled={busy}
                    onClick={e => setEditing({ matrix: m, opener: e.currentTarget })}>Editar</button>
                )}
                {canWrite && m.status === 'draft' && (
                  <button type="button" className="m-btn primary" disabled={busy}
                    onClick={e => void openPublishConfirm(m, e.currentTarget)}>Publicar</button>
                )}
                {canWrite && m.status !== 'draft' && (
                  <button type="button" className="m-btn" disabled={busy} onClick={() => void run(async () => {
                    const r = await newMatrixVersion(institutionId, m.id);
                    return `Nova versão em rascunho criada (v${r.version}) a partir de ${m.label}.`;
                  })}>Nova versão</button>
                )}
                {canWrite && m.status !== 'archived' && (
                  <button type="button" className="m-btn ghost" disabled={busy}
                    onClick={e => setConfirming({ kind: 'archive', matrix: m, opener: e.currentTarget })}>Arquivar</button>
                )}
              </div>
            </article>
          ))}
        </div>
      ))}

      {detail && (
        <MatrixDetailView
          detail={detail}
          onClose={() => setDetail(null)}
          onSaveNote={detail.canWrite ? async (note: string) => {
            await updateMatrixSourceNote(institutionId, detail.matrix.id, note);
            setDetail(await getMatrix(institutionId, detail.matrix.id));
          } : undefined}
        />
      )}

      <h3>Importar matriz oficial do e-ORBIT (.pdf)</h3>
      {!canWriteRole ? (
        <p style={{ color: 'var(--m-soft)' }}>Seu perfil pode consultar as matrizes; importação e publicação são da gestão, coordenação ou NDE.</p>
      ) : (
        <>
          <p style={{ color: 'var(--m-soft)' }}>
            Fonte oficial: no e-ORBIT, Graduação &gt; Relatórios &gt; Matriz Curricular, imprima a grade
            do curso em PDF e envie o arquivo aqui. Os códigos reais das disciplinas entram como código
            do componente — é esta matriz que conversa com os históricos. A leitura acontece no seu
            navegador e gera pré-visualização com a soma de CH conferida; salvar continua sendo
            decisão de curadoria, sempre como rascunho.
          </p>
          <input
            type="file"
            accept=".pdf,application/pdf"
            disabled={busy}
            aria-label="Arquivo PDF da matriz oficial do e-ORBIT"
            onChange={e => void onImportEorbitFile(e.target.files?.[0])}
          />
        </>
      )}

      <h3>Importar grades em Word (.docx)</h3>
      {!canWriteRole ? (
        <p style={{ color: 'var(--m-soft)' }}>Seu perfil pode consultar as matrizes; importação e publicação são da gestão, coordenação ou NDE.</p>
      ) : (
        <>
          <p style={{ color: 'var(--m-soft)' }}>
            Grades do site em Word: leitura no navegador, pré-visualização por curso com validações.
            Sem códigos de disciplina na fonte — para cruzamento com históricos, prefira a matriz
            oficial do e-ORBIT acima. Rótulo, turno, modalidade e vigência são informados por você —
            nunca inferidos do arquivo.
          </p>
          <input
            type="file"
            accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            disabled={busy}
            aria-label="Arquivo de grades em Word"
            onChange={e => void onImportFile(e.target.files?.[0])}
          />
        </>
      )}
      {busy && <p role="status">Lendo o arquivo…</p>}
      {importError && <p role="alert" className="m-error">{importError}</p>}
      {imported && (
        <ImportPreview
          imported={imported}
          courses={courses}
          busy={busy}
          officialSource={imported.sourceKind === 'eorbit'}
          onSave={async (grid, meta) => {
            // Sem o `run` genérico: a falha precisa PROPAGAR para a prévia
            // exibir o erro junto ao botão de salvar (o `run` só escrevia
            // no alerta do topo do módulo, longe do clique — na prática,
            // falha silenciosa, como no caso dos códigos repetidos da
            // matriz de Administração grade 06). O erro também fica no
            // alerta principal; nunca some sem rastro.
            setBusy(true);
            setNotice('');
            setLoadError('');
            try {
              const r = await saveMatrixDraft(institutionId, {
                courseId: meta.courseId,
                label: meta.label,
                shift: meta.shift,
                modality: meta.modality,
                validFromSemester: meta.validFromSemester || undefined,
                validToSemester: meta.validToSemester || undefined,
                totalHoursDeclared: grid.totalHoursDeclared,
                sourceFilename: imported.filename,
                sourceSha256: imported.sha256,
                sourceKind: imported.sourceKind,
                components: meta.components,
                groups: grid.groups,
              });
              // Nome do arquivo quando ele identifica o curso; quando o
              // arquivo NÃO identifica (cabeçalho em branco), o nome
              // exibido é o do curso SELECIONADO — é ele que vale.
              const savedCourseName = grid.courseName
                || courses.find(c => c.id === meta.courseId)?.name
                || '';
              setNotice(`Rascunho salvo: ${savedCourseName} — ${meta.label} v${r.version}. Publique curso a curso após conferir.`);
              await reload();
            } catch (e) {
              setLoadError(e instanceof Error ? e.message : 'Não foi possível salvar o rascunho.');
              throw e;
            } finally {
              setBusy(false);
            }
          }}
        />
      )}
      </>
      )}
      {editing && (
        <EditMetadataDialog
          matrix={editing.matrix}
          opener={editing.opener}
          busy={busy}
          onClose={() => setEditing(null)}
          onSave={async (meta) => {
            const m = editing.matrix;
            setBusy(true);
            try {
              const r = await updateMatrixMetadata(institutionId, m.id, meta);
              setNotice(`Metadados atualizados: ${meta.label} v${r.version} (${m.courseName}) — turno ${meta.shift || 'a informar'}, vigência ${meta.validFromSemester || 'a informar'}.`);
              setEditing(null);
              await reload();
              return '';
            } catch (e) {
              return e instanceof Error ? e.message : 'Edição recusada.';
            } finally {
              setBusy(false);
            }
          }}
        />
      )}
      {confirming && (
        <ConfirmDialog
          state={confirming}
          busy={busy}
          onClose={() => setConfirming(null)}
          onArchive={async () => {
            const m = confirming.matrix;
            await run(async () => {
              await archiveMatrix(institutionId, m.id);
              return `Arquivada: ${m.label} v${m.version}.`;
            });
            setConfirming(null);
          }}
          onPublish={async (options) => {
            const m = confirming.matrix;
            setBusy(true);
            try {
              const r = await publishMatrix(institutionId, m.id, options);
              const dup = r.duplicateCodes ?? [];
              const pendency = dup.length > 0
                ? ` Pendência da fonte oficial registrada para conferência: código(s) repetido(s) ${dup.join(', ')}.`
                : '';
              const chPendency = r.chDivergencePendency
                ? ` Pendência da fonte oficial registrada: soma dos componentes ${r.chDivergencePendency.hoursSum}h × CH declarada ${r.chDivergencePendency.totalHoursDeclared}h (divergência de ${r.chDivergencePendency.divergence}h), sem ajuste nas Atividades Complementares.`
                : '';
              setNotice((r.adjustment
                ? `Publicada com ajuste nas Atividades Complementares (${r.adjustment.acHoursBefore}h → ${r.adjustment.acHoursAfter}h): ${m.label} v${r.version}, ${r.componentCount} componentes, ${r.hoursSum}h.`
                : `Publicada: ${m.label} v${r.version}, ${r.componentCount} componentes, ${r.hoursSum}h.`) + pendency + chPendency);
              setConfirming(null);
              await reload();
              return '';
            } catch (e) {
              return e instanceof Error ? e.message : 'Publicação recusada.';
            } finally {
              setBusy(false);
            }
          }}
        />
      )}
    </section>
  );
}

type ConfirmState =
  | { kind: 'archive'; matrix: MatrixSummary; opener: HTMLElement }
  | { kind: 'publish'; matrix: MatrixSummary; opener: HTMLElement; detail: MatrixDetail | null; loadError: string };

/**
 * Confirmação em modal próprio acessível. Diálogo nativo (confirm/prompt) é
 * cancelado automaticamente por automação e some sem deixar rastro — foi o
 * que travou o Publicar em produção. Aqui o erro fica visível no modal.
 */
function ConfirmDialog({ state, busy, onClose, onArchive, onPublish }: {
  state: ConfirmState;
  busy: boolean;
  onClose: () => void;
  onArchive: () => Promise<void>;
  onPublish: (options: { adjustComplementary?: boolean; justification?: string; totalHoursDeclared?: number; registerChDivergencePendency?: boolean }) => Promise<string>;
}) {
  const m = state.matrix;
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [justification, setJustification] = useState(
    'Divergência atribuída às Atividades Complementares conforme validação da coordenação.');
  const [declaredInput, setDeclaredInput] = useState('');
  const [planChoice, setPlanChoice] = useState<'ajuste-ac' | 'pendencia-fonte'>('ajuste-ac');
  const [error, setError] = useState('');

  const detail = state.kind === 'publish' ? state.detail : null;
  const declared = m.totalHoursDeclared ?? (declaredInput ? Number(declaredInput) : null);
  const plan = detail
    ? planComplementaryAdjustment(detail.components, declared, {
      officialSource: detail.matrix.sourceKind === 'eorbit',
    })
    : null;
  const blocked = state.kind === 'publish' && (!plan || plan.status === 'bloqueado' || plan.status === 'sem-declarada');
  // Matriz OFICIAL do e-ORBIT com divergência que CABE no ajuste das AC:
  // quem publica escolhe entre ajustar as AC e registrar a divergência
  // como pendência da fonte — a escolha é de quem publica, não do
  // tamanho da divergência (decisão de Virgilio, 2026-12-19). Acima do
  // teto, o plano já é 'pendencia-fonte' e nada muda. Manual/Word não
  // têm a opção de pendência.
  const canChoosePendency = detail?.matrix.sourceKind === 'eorbit' && plan?.status === 'ajustavel';
  const isChPendency = plan?.status === 'pendencia-fonte'
    || (canChoosePendency && planChoice === 'pendencia-fonte');
  const needsJustification = plan?.status === 'ajustavel' && !isChPendency;
  const pendencyReason = plan?.totalHoursDeclared
    ? `Pendência da fonte oficial (e-ORBIT): a soma dos componentes (${plan.hoursSum.toLocaleString('pt-BR')}h) diverge da CH declarada (${plan.totalHoursDeclared.toLocaleString('pt-BR')}h) em ${(plan.divergence ?? 0).toLocaleString('pt-BR')}h; a matriz será publicada com a divergência registrada, sem ajuste nas Atividades Complementares.`
    : '';

  useEffect(() => {
    cancelRef.current?.focus();
    const opener = state.opener;
    return () => { opener.focus?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape' && !busy) { e.stopPropagation(); onClose(); return; }
    if (e.key !== 'Tab' || !dialogRef.current) return;
    const focusable = [...dialogRef.current.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled)')];
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  async function confirm() {
    setError('');
    if (state.kind === 'archive') { await onArchive(); return; }
    if (!plan || blocked) return;
    const message = await onPublish({
      adjustComplementary: needsJustification,
      justification: needsJustification ? justification.trim() : undefined,
      totalHoursDeclared: m.totalHoursDeclared ? undefined : Number(declaredInput),
      registerChDivergencePendency: isChPendency || undefined,
    });
    if (message) setError(message);
  }

  return (
    <div className="m-overlay" onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div ref={dialogRef} className="m-dialog" role="dialog" aria-modal="true"
        aria-labelledby="mat360-confirm-title" onKeyDown={onKeyDown}>
        <h4 id="mat360-confirm-title">
          {state.kind === 'archive' ? 'Arquivar matriz' : 'Publicar matriz'}
        </h4>
        <p><strong>{m.courseName}</strong> — {m.label} · v{m.version}</p>
        {state.kind === 'archive' ? (
          <p className="m-soft">O conteúdo é preservado e a matriz sai do uso corrente. Continuar?</p>
        ) : state.loadError ? (
          <p role="alert" className="m-error">{state.loadError}</p>
        ) : !detail || !plan ? (
          <p role="status">Conferindo componentes e carga horária…</p>
        ) : (
          <>
            <dl className="m-kv">
              <dt>Componentes</dt><dd>{detail.components.length}</dd>
              <dt>CH somada</dt><dd>{plan.hoursSum}h</dd>
              <dt>CH declarada</dt><dd>{plan.totalHoursDeclared ? `${plan.totalHoursDeclared}h` : 'a informar'}</dd>
              <dt>Atividades Complementares</dt>
              <dd>{plan.acComponentCount ? `${plan.acHours}h em ${plan.acComponentCount} componente(s)` : 'sem componente'}</dd>
              {plan.status === 'ajustavel' && !isChPendency && (<>
                <dt>Ajuste nas AC</dt><dd>{plan.adjustment > 0 ? '+' : ''}{plan.adjustment}h → {plan.newAcHours}h</dd>
              </>)}
            </dl>
            {!m.totalHoursDeclared && (
              <label className="m-field">CH total declarada do curso (h)
                <input type="number" min={1} value={declaredInput}
                  onChange={e => setDeclaredInput(e.target.value)} placeholder="Ex.: 3200" />
              </label>
            )}
            {canChoosePendency && (
              <div className="m-planos" role="radiogroup" aria-label="Como tratar a divergência de carga horária">
                <label className="m-plano">
                  <input type="radio" name="mat360-plano-publicacao" value="ajuste-ac"
                    checked={planChoice === 'ajuste-ac'}
                    onChange={() => setPlanChoice('ajuste-ac')} />
                  <span>Ajustar AC e publicar
                    <small>Atribui a divergência às Atividades Complementares, com fundamento registrado em auditoria.</small>
                  </span>
                </label>
                <label className="m-plano">
                  <input type="radio" name="mat360-plano-publicacao" value="pendencia-fonte"
                    checked={planChoice === 'pendencia-fonte'}
                    onChange={() => setPlanChoice('pendencia-fonte')} />
                  <span>Registrar divergência como pendência da fonte e publicar
                    <small>Publica sem mexer nas Atividades Complementares; a divergência fica registrada como pendência da fonte oficial (e-ORBIT).</small>
                  </span>
                </label>
              </div>
            )}
            {plan.status === 'bloqueado' || plan.status === 'sem-declarada' ? (
              <p role="alert" className="m-error">Publicação bloqueada: {plan.reason}</p>
            ) : (
              <p className={needsJustification || isChPendency ? 'm-warnbox' : 'm-notice'}>
                {isChPendency && plan.status === 'ajustavel' ? pendencyReason : plan.reason}
              </p>
            )}
            {needsJustification && (
              <label className="m-field">Fundamento da atribuição às Atividades Complementares (auditoria)
                <textarea rows={3} value={justification}
                  onChange={e => setJustification(e.target.value)} />
              </label>
            )}
            <p className="m-soft">
              Matriz publicada é imutável; correção abre nova versão. A publicação
              {needsJustification ? ' e o ajuste' : isChPendency ? ' e a pendência de divergência' : ''} ficam registrados em auditoria.
            </p>
          </>
        )}
        {error && <p role="alert" className="m-error">{error}</p>}
        <div className="m-actions">
          <button ref={cancelRef} type="button" className="m-btn" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="m-btn primary"
            disabled={busy || blocked || (needsJustification && justification.trim().length < 10)}
            onClick={() => void confirm()}>
            {busy ? 'Aguarde…' : state.kind === 'archive' ? 'Arquivar' : needsJustification ? 'Ajustar AC e publicar' : 'Publicar'}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Edição de metadados de matriz em RASCUNHO (rótulo, turno, modalidade e
 * vigências). Nasce da trava dos rascunhos importados do e-ORBIT sem
 * turno/vigência: a publicação exige os quatro campos e não havia como
 * preenchê-los num rascunho já salvo — a matriz ficava presa. A gravação
 * vai pela ação 'update_metadata' da RPC, que só aceita rascunho e
 * registra a edição em auditoria; publicada/arquivada segue imutável.
 * Turno e modalidade vazios abrem com os valores-padrão do módulo
 * ("A confirmar" / "Presencial") como sugestão editável — nada é
 * gravado sem o clique em salvar.
 */
function EditMetadataDialog({ matrix: m, opener, busy, onClose, onSave }: {
  matrix: MatrixSummary;
  opener: HTMLElement;
  busy: boolean;
  onClose: () => void;
  onSave: (meta: {
    label: string; shift: string; modality: string;
    validFromSemester?: string; validToSemester?: string;
  }) => Promise<string>;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLInputElement>(null);
  const [label, setLabel] = useState(m.label);
  const [shift, setShift] = useState(m.shift || 'A confirmar');
  const [modality, setModality] = useState(m.modality || 'Presencial');
  const [validFrom, setValidFrom] = useState(m.validFromSemester ?? '');
  const [validTo, setValidTo] = useState(m.validToSemester ?? '');
  const [error, setError] = useState('');
  const usedDefaults = !m.shift || !m.modality;

  useEffect(() => {
    labelRef.current?.focus();
    labelRef.current?.select?.();
    return () => { opener.focus?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape' && !busy) { e.stopPropagation(); onClose(); return; }
    if (e.key !== 'Tab' || !dialogRef.current) return;
    const focusable = [...dialogRef.current.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled)')];
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  async function save() {
    setError('');
    const message = await onSave({
      label: label.trim(),
      shift: shift.trim(),
      modality: modality.trim(),
      validFromSemester: validFrom.trim() || undefined,
      validToSemester: validTo.trim() || undefined,
    });
    if (message) setError(message);
  }

  return (
    <div className="m-overlay" onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div ref={dialogRef} className="m-dialog" role="dialog" aria-modal="true"
        aria-labelledby="mat360-edit-title" onKeyDown={onKeyDown}>
        <h4 id="mat360-edit-title">Editar metadados do rascunho</h4>
        <p><strong>{m.courseName}</strong> — {m.label} · v{m.version} · <StatusPill status={m.status} /></p>
        <p className="m-soft">
          Só o rascunho aceita edição; matriz publicada é imutável. A publicação
          continua exigindo rótulo, turno, modalidade e vigência inicial — é aqui
          que eles são preenchidos. Componentes e CH declarada não mudam aqui.
        </p>
        <div className="m-grid">
          <label className="m-field">Rótulo
            <input ref={labelRef} value={label} onChange={e => setLabel(e.target.value)} />
          </label>
          <label className="m-field">Turno
            <input value={shift} onChange={e => setShift(e.target.value)} placeholder="Ex.: Noturno" />
          </label>
          <label className="m-field">Modalidade
            <input value={modality} onChange={e => setModality(e.target.value)} placeholder="Ex.: Presencial" />
          </label>
          <label className="m-field">Vigência inicial
            <input value={validFrom} onChange={e => setValidFrom(e.target.value)} placeholder="AAAA/1" size={7} />
          </label>
          <label className="m-field">Vigência final
            <input value={validTo} onChange={e => setValidTo(e.target.value)} placeholder="opcional" size={7} />
          </label>
        </div>
        {usedDefaults && (
          <p className="m-soft">
            Turno/modalidade estavam vazios e abrem com o padrão do módulo
            (“A confirmar” / “Presencial”): ajuste antes de salvar, se for o caso.
          </p>
        )}
        {error && <p role="alert" className="m-error">{error}</p>}
        <div className="m-actions">
          <button type="button" className="m-btn" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="m-btn primary"
            disabled={busy || !label.trim()}
            onClick={() => void save()}>
            {busy ? 'Aguarde…' : 'Salvar metadados'}
          </button>
        </div>
      </div>
    </div>
  );
}

function MatrixDetailView({ detail, onClose, onSaveNote }: {
  detail: MatrixDetail;
  onClose: () => void;
  /** Presente só para quem pode escrever: grava a observação de pendência da fonte. */
  onSaveNote?: (note: string) => Promise<void>;
}) {
  const m = detail.matrix;
  const [noteEditing, setNoteEditing] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteBusy, setNoteBusy] = useState(false);
  const [noteError, setNoteError] = useState('');
  // Autor/data da observação vigente: o evento 'source_note' mais
  // recente da auditoria (o servidor também devolve autor e instante
  // nos campos sourceNoteBy/sourceNoteAt da matriz).
  const noteEvent = useMemo(
    () => [...(detail.auditEvents ?? [])].reverse().find(ev => ev.action === 'source_note'),
    [detail.auditEvents]);
  const noteWhen = m.sourceNoteAt ?? noteEvent?.createdAt ?? null;
  const noteRole = typeof noteEvent?.details?.actorRole === 'string' ? noteEvent.details.actorRole : null;
  const saveNote = async () => {
    if (!onSaveNote) return;
    setNoteBusy(true);
    setNoteError('');
    try {
      await onSaveNote(noteDraft.trim());
      setNoteEditing(false);
    } catch (e) {
      setNoteError(e instanceof Error ? e.message : 'Não foi possível gravar a observação.');
    } finally {
      setNoteBusy(false);
    }
  };
  const periods = useMemo(() => {
    const groups = new Map<number, typeof detail.components>();
    for (const c of detail.components) {
      const list = groups.get(c.period) ?? [];
      list.push(c);
      groups.set(c.period, list);
    }
    return [...groups.entries()].sort((a, b) => a[0] - b[0]);
  }, [detail.components]);
  // Códigos repetidos presentes na matriz (exibição fiel às linhas da fonte).
  const duplicateCodes = useMemo(() => {
    const counts = new Map<string, { code: string; count: number }>();
    for (const c of detail.components) {
      const key = c.code.trim().toLowerCase();
      const entry = counts.get(key) ?? { code: c.code, count: 0 };
      entry.count += 1;
      counts.set(key, entry);
    }
    return [...counts.values()].filter(e => e.count > 1).map(e => `${e.code} (×${e.count})`);
  }, [detail.components]);
  const officialDuplicates = m.sourceKind === 'eorbit' && duplicateCodes.length > 0;
  const detailHoursSum = matrixHoursSum(detail.components);
  const officialChDivergence = m.sourceKind === 'eorbit' && m.totalHoursDeclared
    && detailHoursSum !== m.totalHoursDeclared
    ? {
      hoursSum: detailHoursSum,
      totalHoursDeclared: m.totalHoursDeclared,
      divergence: detailHoursSum - m.totalHoursDeclared,
    }
    : null;
  return (
    <div className="m-panel">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h4>{m.label} · v{m.version} <StatusPill status={m.status} />{' '}
            <DivergencePill hoursSum={matrixHoursSum(detail.components)} declared={m.totalHoursDeclared} />
          </h4>
          <p className="m-meta">
            {detail.components.length} componentes · {matrixHoursSum(detail.components)}h somadas
            {m.totalHoursDeclared ? ` de ${m.totalHoursDeclared}h declaradas` : ''} · {periods.length} período(s)
          </p>
          {m.sourceFilename && (
            <p className="m-meta">
              Fonte: {m.sourceFilename}{m.sourceSha256 ? ` · SHA-256 ${m.sourceSha256.slice(0, 12)}…` : ''}
            </p>
          )}
        </div>
        <button type="button" className="m-btn" onClick={onClose}>Fechar</button>
      </div>
      {(officialDuplicates || officialChDivergence) && (
        <div className="m-warnbox" role="note">
          <strong>Pendência da fonte oficial (e-ORBIT):</strong>
          {officialDuplicates && (
            <> esta matriz traz código(s) de componente repetido(s) na fonte — {duplicateCodes.join(', ')}.
              As linhas estão preservadas como vieram da fonte, sem deduplicar nem renomear.</>
          )}
          {officialChDivergence && (
            <> A soma dos componentes ({officialChDivergence.hoursSum}h) diverge da CH declarada
              ({officialChDivergence.totalHoursDeclared}h) em {officialChDivergence.divergence}h,
              sem ajuste nas Atividades Complementares.</>
          )}
          {m.status === 'published'
            ? ' A matriz foi publicada com a pendência registrada em auditoria para conferência da curadoria (decisão de 2026-12-18).'
            : ' Na publicação, a pendência fica registrada em auditoria para conferência da curadoria.'}
        </div>
      )}
      <div className="m-warnbox" role="note">
        <strong>Observação de pendência da fonte — registro manual da curadoria:</strong>{' '}
        anotação sobre a fonte desta matriz; não altera componentes, metadados nem o estado da matriz.
        {m.sourceNote ? (
          <>
            <p style={{ whiteSpace: 'pre-wrap', margin: '8px 0 4px' }}>{m.sourceNote}</p>
            <p className="m-meta">
              Registrada{noteRole ? ` por perfil ${noteRole}` : ''}
              {noteWhen ? ` em ${new Date(noteWhen).toLocaleString('pt-BR')}` : ''}
              {m.sourceNoteBy ? ` · autor ${m.sourceNoteBy}` : ''}.
              Edições anteriores ficam na auditoria abaixo.
            </p>
          </>
        ) : (
          <p className="m-meta" style={{ margin: '8px 0 4px' }}>
            Nenhuma observação registrada para esta matriz.
          </p>
        )}
        {onSaveNote && !noteEditing && (
          <button type="button" className="m-btn" disabled={noteBusy}
            onClick={() => { setNoteDraft(m.sourceNote ?? ''); setNoteError(''); setNoteEditing(true); }}>
            {m.sourceNote ? 'Editar observação' : 'Registrar observação'}
          </button>
        )}
        {onSaveNote && noteEditing && (
          <div style={{ marginTop: 8 }}>
            <label className="m-field" htmlFor="matriz-observacao-fonte">Observação de pendência da fonte
              <textarea id="matriz-observacao-fonte" rows={4} maxLength={2000}
                value={noteDraft} disabled={noteBusy}
                onChange={e => setNoteDraft(e.target.value)}
                placeholder="Ex.: a impressão da fonte traz só os períodos 1 a 5; a secretaria deve completar a matriz no e-ORBIT." />
            </label>
            {noteError && <p role="alert" className="m-error">{noteError}</p>}
            <div className="m-actions" style={{ marginLeft: 0, marginTop: 8 }}>
              <button type="button" className="m-btn" disabled={noteBusy}
                onClick={() => setNoteEditing(false)}>Cancelar</button>
              <button type="button" className="m-btn primary"
                disabled={noteBusy || !noteDraft.trim()}
                onClick={() => void saveNote()}>
                {noteBusy ? 'Aguarde…' : 'Salvar observação'}
              </button>
            </div>
          </div>
        )}
      </div>
      {(detail.auditEvents?.length ?? 0) > 0 && (
        <div className="m-warnbox">
          <strong>Auditoria:</strong>
          <ul>
            {detail.auditEvents!.map(ev => (
              <li key={ev.id}>
                {new Date(ev.createdAt).toLocaleString('pt-BR')} — {ev.action}
                {ev.action === 'ac_adjustment' && (
                  <>: Atividades Complementares {String(ev.details.acHoursBefore)}h → {String(ev.details.acHoursAfter)}h
                  {' '}({String(ev.details.justification ?? '')})</>
                )}
                {ev.action === 'update_metadata' && (
                  <>: metadados do rascunho atualizados (rótulo, turno, modalidade e vigências, com antes/depois no registro)</>
                )}
                {ev.action === 'source_note' && (
                  <>: observação de pendência da fonte {ev.details.from ? 'atualizada' : 'registrada'} —{' '}
                  {String(ev.details.to ?? '')}</>
                )}
                {ev.action === 'duplicate_codes_pendency' && (
                  <>: código(s) repetido(s) da fonte oficial publicado(s) como pendência —{' '}
                  {Array.isArray(ev.details.codes) ? (ev.details.codes as string[]).join(', ') : ''}</>
                )}
                {ev.action === 'ch_divergence_pendency' && (
                  <>: divergência de CH da fonte oficial publicada como pendência — soma{' '}
                  {String(ev.details.hoursSum)}h × declarada {String(ev.details.totalHoursDeclared)}h
                  {' '}(divergência de {String(ev.details.divergence)}h), sem ajuste nas Atividades Complementares</>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {periods.map(([period, components]) => (
        <div key={period} className="m-period">
          <h5><span>{period}º período</span>
            <span className="m-soft">{components.length} componente(s) · {matrixHoursSum(components)}h</span>
          </h5>
          <div className="m-scroll" style={{ marginTop: 0 }}>
            <table>
              <thead>
                <tr><th>Código</th><th>Componente</th><th>Tipo</th><th>Classe</th><th>CH</th><th>Pré-requisito</th></tr>
              </thead>
              <tbody>
                {components.map(c => (
                  <tr key={c.id}>
                    <td>{c.code}</td>
                    <td><strong>{c.name}</strong>{c.repeatable ? ' (repetível)' : ''}</td>
                    <td>{KIND_LABEL[c.kind]}</td>
                    <td>{c.classCode ?? '—'}</td>
                    <td><strong>{c.hoursTotal}h</strong></td>
                    <td>{c.prerequisites.map(pr => `${pr.rawText}${pr.resolved ? '' : ' (não resolvido)'}`).join('; ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
}

interface DraftMeta {
  courseId: string;
  label: string;
  shift: string;
  modality: string;
  validFromSemester: string;
  validToSemester: string;
  components: MatrixComponentInput[];
}

function matchCourse(gridName: string, courses: Course[]): string {
  const target = normalizeName(gridName);
  // Nome vazio (arquivo sem curso identificado) NÃO casa com nada: sem a
  // guarda, o casamento parcial por includes('') devolveria o primeiro
  // curso da lista e a matriz nasceria pré-selecionada no curso errado.
  if (!target) return '';
  const exact = courses.find(c => normalizeName(c.name) === target);
  if (exact) return exact.id;
  const partial = courses.find(c => {
    const name = normalizeName(c.name);
    return name.includes(target) || target.includes(name);
  });
  return partial?.id ?? '';
}

function ImportPreview({
  imported,
  courses,
  busy,
  officialSource,
  onSave,
}: {
  imported: ImportState;
  courses: Course[];
  busy: boolean;
  /** Matriz oficial do e-ORBIT: código repetido é pendência, não impeditivo. */
  officialSource: boolean;
  onSave: (grid: ParsedCourseGrid, meta: DraftMeta) => Promise<void>;
}) {
  const [selected, setSelected] = useState(0);
  const grid = imported.grids[selected];
  const [components, setComponents] = useState<MatrixComponentInput[]>(grid.components);
  const [courseId, setCourseId] = useState(() => matchCourse(grid.courseName, courses));
  const [label, setLabel] = useState('');
  const [shift, setShift] = useState('');
  const [modality, setModality] = useState('Presencial');
  const [validFrom, setValidFrom] = useState('');
  const [validTo, setValidTo] = useState('');
  // Erro do salvamento exibido JUNTO ao botão (role="alert" + foco):
  // antes ele só aparecia no topo do módulo e o clique parecia sem
  // efeito — falha silenciosa no caso dos códigos repetidos.
  const [saveError, setSaveError] = useState('');
  const saveErrorRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (saveError) {
      // Nem todo ambiente implementa scrollIntoView: a guarda evita que
      // o próprio aviso de erro vire uma exceção.
      saveErrorRef.current?.scrollIntoView?.({ block: 'nearest' });
      saveErrorRef.current?.focus?.();
    }
  }, [saveError]);

  function selectGrid(index: number) {
    setSelected(index);
    setComponents(imported.grids[index].components);
    setCourseId(matchCourse(imported.grids[index].courseName, courses));
    setSaveError('');
  }

  const issues = useMemo(
    () => validateMatrixDraft(components, grid.totalHoursDeclared, grid.periodTotalsDeclared, { officialSource }),
    [components, grid, officialSource],
  );
  const errors = issues.filter(i => i.level === 'error');
  const warnings = issues.filter(i => i.level === 'warning');

  function patchComponent(index: number, patch: Partial<MatrixComponentInput>) {
    setSaveError('');
    setComponents(prev => prev.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  }

  return (
    <div className="m-panel">
      <label className="m-field">Curso lido do arquivo
        <select value={selected} onChange={e => selectGrid(Number(e.target.value))}>
          {imported.grids.map((g, i) => (
            <option key={`${g.courseName}-${i}`} value={i}>
              {g.courseName || '(curso não identificado no arquivo)'} — {g.components.length} componentes · {matrixHoursSum(g.components)}h
              {g.totalHoursDeclared ? ` de ${g.totalHoursDeclared}h declaradas` : ''}
            </option>
          ))}
        </select>
      </label>

      <div className="m-grid">
        <label className="m-field">Curso no portal
          <select value={courseId} onChange={e => setCourseId(e.target.value)}>
            <option value="">Selecione</option>
            {courses.map(c => <option key={c.id} value={c.id}>{c.code ? `${c.code} · ` : ''}{c.name}</option>)}
          </select>
        </label>
        <label className="m-field">Rótulo
          <input value={label} onChange={e => setLabel(e.target.value)} placeholder="Ex.: Matriz 3" />
        </label>
        <label className="m-field">Turno
          <input value={shift} onChange={e => setShift(e.target.value)} placeholder="Ex.: Noturno" />
        </label>
        <label className="m-field">Modalidade
          <input value={modality} onChange={e => setModality(e.target.value)} />
        </label>
        <label className="m-field">Vigência inicial
          <input value={validFrom} onChange={e => setValidFrom(e.target.value)} placeholder="AAAA/1" size={7} />
        </label>
        <label className="m-field">Vigência final
          <input value={validTo} onChange={e => setValidTo(e.target.value)} placeholder="opcional" size={7} />
        </label>
      </div>

      {grid.courseNameFromFile === false && (
        <div className="m-warnbox">
          <strong>Curso não identificado no arquivo:</strong> o cabeçalho desta
          impressão do e-ORBIT veio em branco — sem a versão da grade e sem o
          nome do curso (o portal imprime assim para esta grade). A matriz será
          salva no curso selecionado em <strong>Curso no portal</strong>, não
          num nome lido do arquivo: confira a seleção antes de salvar.
        </div>
      )}

      {errors.length > 0 && (
        <div role="alert" className="m-error">
          <strong>Impede publicar (corrija na curadoria):</strong>
          <ul>{errors.map((i, idx) => <li key={idx}>{i.message}</li>)}</ul>
        </div>
      )}
      {warnings.length > 0 && (
        <div className="m-warnbox">
          <strong>Conferir antes de publicar ({warnings.length}):</strong>
          <ul>{warnings.slice(0, 30).map((i, idx) => <li key={idx}>{i.message}</li>)}</ul>
          {warnings.length > 30 && <p>… e mais {warnings.length - 30} itens.</p>}
        </div>
      )}
      {issues.length === 0 && <p role="status" className="m-notice">Validações limpas: totais fecham e pré-requisitos resolvem.</p>}

      <div className="m-scroll" style={{ maxHeight: 460 }}>
        <table>
          <thead>
            <tr><th>Per.</th><th>Código</th><th>Componente</th><th>Tipo</th><th>Classe</th><th>CH</th><th>Repetível</th><th>Pré-requisito (fonte)</th><th /></tr>
          </thead>
          <tbody>
            {components.map((c, i) => (
              <tr key={`${c.code}-${i}`}>
                <td>
                  <input type="number" min={1} max={12} value={c.period} style={{ width: 52 }}
                    aria-label={`Período de ${c.name}`}
                    onChange={e => patchComponent(i, { period: Number(e.target.value) })} />
                </td>
                <td>{c.code}</td>
                <td>
                  <input value={c.name} style={{ minWidth: 260 }} aria-label="Nome do componente"
                    onChange={e => patchComponent(i, { name: e.target.value })} />
                </td>
                <td>
                  <select value={c.kind} aria-label={`Tipo de ${c.name}`}
                    onChange={e => patchComponent(i, { kind: e.target.value as ComponentKind })}>
                    {Object.entries(KIND_LABEL).map(([value, text]) => (
                      <option key={value} value={value}>{text}</option>
                    ))}
                  </select>
                </td>
                <td>
                  <input value={c.classCode ?? ''} style={{ width: 56 }} aria-label={`Classe de ${c.name}`}
                    onChange={e => patchComponent(i, { classCode: e.target.value || undefined })} />
                </td>
                <td>
                  <input type="number" min={0} value={c.hoursTotal} style={{ width: 64 }}
                    aria-label={`CH de ${c.name}`}
                    onChange={e => patchComponent(i, { hoursTotal: Number(e.target.value) })} />
                </td>
                <td>
                  <input type="checkbox" checked={c.repeatable} aria-label={`${c.name} repetível`}
                    onChange={e => patchComponent(i, { repeatable: e.target.checked })} />
                </td>
                <td>{c.prerequisites.map(pr => pr.rawText).join('; ') || '—'}</td>
                <td>
                  <button type="button" className="m-btn ghost" disabled={busy}
                    onClick={() => setComponents(prev => prev.filter((_, idx) => idx !== i))}>
                    Remover
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {saveError && (
        <p role="alert" className="m-error" ref={saveErrorRef} tabIndex={-1} style={{ marginTop: 12 }}>
          Não foi possível salvar o rascunho: {saveError}
        </p>
      )}

      <div style={{ display: 'flex', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
        <button type="button" className="m-btn" disabled={busy} onClick={() => setComponents(prev => [...prev, {
          code: `CMP-${String(prev.length + 1).padStart(3, '0')}`,
          name: '', period: 1, kind: 'obrigatoria', hoursTotal: 0,
          repeatable: false, sortOrder: prev.length + 1, prerequisites: [],
        }])}>
          Adicionar componente
        </button>
        <button
          type="button"
          className="m-btn primary"
          disabled={busy || !courseId || !label.trim()}
          onClick={async () => {
            setSaveError('');
            try {
              await onSave(grid, {
                courseId, label: label.trim(), shift: shift.trim(), modality: modality.trim(),
                validFromSemester: validFrom.trim(), validToSemester: validTo.trim(), components,
              });
            } catch (e) {
              setSaveError(e instanceof Error ? e.message : 'Operação recusada pelo servidor.');
            }
          }}
        >
          Salvar como rascunho ({components.length} componentes · {matrixHoursSum(components)}h)
        </button>
        {(!courseId || !label.trim()) && (
          <span style={{ color: 'var(--m-soft)' }}>Informe o curso no portal e o rótulo para salvar.</span>
        )}
      </div>
    </div>
  );
}
