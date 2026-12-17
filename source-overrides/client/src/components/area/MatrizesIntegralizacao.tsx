import { useCallback, useEffect, useMemo, useState } from 'react';
import { isFullAccess, type Role } from '@/lib/area';
import {
  matrixHoursSum,
  normalizeName,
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
  readGradesDocx,
  saveMatrixDraft,
  type MatrixDetail,
  type MatrixSummary,
} from '@/lib/matrizes-integralizacao-api';
import EquivalenciasMatrizes from '@/components/area/EquivalenciasMatrizes';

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

interface ImportState {
  filename: string;
  sha256: string;
  grids: ParsedCourseGrid[];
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
  const [imported, setImported] = useState<ImportState | null>(null);
  const [importError, setImportError] = useState('');
  const [detail, setDetail] = useState<MatrixDetail | null>(null);
  const [areaInterna, setAreaInterna] = useState<'matrizes' | 'equivalencias'>('matrizes');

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

  const visible = useMemo(
    () => (matrices ?? []).filter(m => !courseFilter || m.courseId === courseFilter),
    [matrices, courseFilter],
  );

  async function onImportFile(file: File | undefined) {
    if (!file) return;
    setImportError('');
    setNotice('');
    setBusy(true);
    try {
      const { courses: grids, sha256 } = await readGradesDocx(file);
      setImported({ filename: file.name, sha256, grids });
      setNotice(`Pré-visualização pronta: ${grids.length} curso(s) lidos de ${file.name}. Nada foi salvo ainda.`);
    } catch (e) {
      setImported(null);
      setImportError(e instanceof Error ? e.message : 'Não foi possível ler o arquivo de grades.');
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

  return (
    <section aria-label="Matrizes e Integralização 360°" style={{ padding: '4px 0 24px' }}>
      <header>
        <h2>🧭 Matrizes e Integralização 360°</h2>
        <p style={{ color: 'var(--ink-soft)' }}>
          Hospedagem das matrizes curriculares oficiais por curso, com importação das grades em Word,
          curadoria antes de publicar e versão imutável após a publicação.
        </p>
      </header>

      <nav aria-label="Áreas do módulo" style={{ display: 'flex', gap: 8, margin: '12px 0' }}>
        <button type="button" aria-pressed={areaInterna === 'matrizes'}
          onClick={() => setAreaInterna('matrizes')}>Matrizes</button>
        <button type="button" aria-pressed={areaInterna === 'equivalencias'}
          onClick={() => setAreaInterna('equivalencias')}>Equivalências</button>
      </nav>

      {areaInterna === 'equivalencias' ? (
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
      {notice && <p role="status" style={{ background: 'var(--accent-light)', borderRadius: 8, padding: '10px 12px' }}>{notice}</p>}
      {loadError && <p role="alert" style={{ color: '#b91c1c' }}>{loadError}</p>}

      <h3>Matrizes hospedadas</h3>
      <label style={{ display: 'block', marginBottom: 10 }}>
        <span>Filtrar por curso </span>
        <select value={courseFilter} onChange={e => setCourseFilter(e.target.value)}>
          <option value="">Todos os cursos</option>
          {courses.map(c => (
            <option key={c.id} value={c.id}>{c.code ? `${c.code} · ` : ''}{c.name}</option>
          ))}
        </select>
      </label>

      {matrices === null && !loadError && <p role="status">Carregando matrizes…</p>}
      {matrices !== null && visible.length === 0 && (
        <p role="status" style={{ color: 'var(--ink-soft)' }}>
          Nenhuma matriz hospedada ainda{courseFilter ? ' para este curso' : ''}. Importe o arquivo de grades abaixo para começar pela curadoria.
        </p>
      )}
      {visible.length > 0 && (
        <div style={{ overflowX: 'auto' }}>
          <table>
            <thead>
              <tr>
                <th>Curso</th><th>Rótulo</th><th>Turno</th><th>Vigência</th><th>Estado</th>
                <th>Versão</th><th>Componentes</th><th>CH somada</th><th>CH declarada</th><th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {visible.map(m => (
                <tr key={m.id}>
                  <td>{m.courseName}</td>
                  <td>{m.label}</td>
                  <td>{m.shift || '—'}</td>
                  <td>{m.validFromSemester ?? 'a informar'}{m.validToSemester ? ` a ${m.validToSemester}` : ''}</td>
                  <td>{STATUS_LABEL[m.status] ?? m.status}</td>
                  <td>v{m.version}</td>
                  <td>{m.componentCount}</td>
                  <td>{m.hoursSum}h</td>
                  <td>{m.totalHoursDeclared ? `${m.totalHoursDeclared}h` : '—'}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    <button type="button" disabled={busy} onClick={() => void run(async () => {
                      setDetail(await getMatrix(institutionId, m.id));
                      return `Matriz ${m.label} v${m.version} aberta para conferência.`;
                    })}>Conferir</button>{' '}
                    {canWrite && m.status === 'draft' && (
                      <button type="button" disabled={busy} onClick={() => {
                        if (!window.confirm(`Publicar ${m.label} v${m.version} (${m.componentCount} componentes, ${m.hoursSum}h)? Matriz publicada é imutável; correção abre nova versão.`)) return;
                        void run(async () => {
                          const r = await publishMatrix(institutionId, m.id);
                          return `Publicada: ${m.label} v${r.version}, ${r.componentCount} componentes, ${r.hoursSum}h.`;
                        });
                      }}>Publicar</button>
                    )}{' '}
                    {canWrite && m.status !== 'draft' && (
                      <button type="button" disabled={busy} onClick={() => void run(async () => {
                        const r = await newMatrixVersion(institutionId, m.id);
                        return `Nova versão em rascunho criada (v${r.version}) a partir de ${m.label}.`;
                      })}>Nova versão</button>
                    )}{' '}
                    {canWrite && m.status !== 'archived' && (
                      <button type="button" disabled={busy} onClick={() => {
                        if (!window.confirm(`Arquivar ${m.label} v${m.version}? O conteúdo é preservado.`)) return;
                        void run(async () => {
                          await archiveMatrix(institutionId, m.id);
                          return `Arquivada: ${m.label} v${m.version}.`;
                        });
                      }}>Arquivar</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {detail && (
        <MatrixDetailView detail={detail} onClose={() => setDetail(null)} />
      )}

      <h3 style={{ marginTop: 28 }}>Importar grades em Word (.docx)</h3>
      {!canWriteRole ? (
        <p style={{ color: 'var(--ink-soft)' }}>Seu perfil pode consultar as matrizes; importação e publicação são da gestão, coordenação ou NDE.</p>
      ) : (
        <>
          <p style={{ color: 'var(--ink-soft)' }}>
            A leitura acontece no seu navegador e gera pré-visualização por curso com validações.
            Rótulo, turno, modalidade e vigência são informados por você — nunca inferidos do arquivo.
          </p>
          <input
            type="file"
            accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            disabled={busy}
            aria-label="Arquivo de grades em Word"
            onChange={e => void onImportFile(e.target.files?.[0])}
          />
          {busy && <p role="status">Lendo o arquivo…</p>}
          {importError && <p role="alert" style={{ color: '#b91c1c' }}>{importError}</p>}
          {imported && (
            <ImportPreview
              imported={imported}
              courses={courses}
              busy={busy}
              onSave={async (grid, meta) => {
                await run(async () => {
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
                    components: meta.components,
                    groups: grid.groups,
                  });
                  return `Rascunho salvo: ${grid.courseName} — ${meta.label} v${r.version}. Publique curso a curso após conferir.`;
                });
              }}
            />
          )}
        </>
      )}
      </>
      )}
    </section>
  );
}

function MatrixDetailView({ detail, onClose }: { detail: MatrixDetail; onClose: () => void }) {
  const m = detail.matrix;
  return (
    <div style={{ border: '1px solid var(--border, #e2e8f0)', borderRadius: 10, padding: 14, marginTop: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h4 style={{ margin: 0 }}>
          {m.label} · v{m.version} · {STATUS_LABEL[m.status]} · {detail.components.length} componentes ·{' '}
          {matrixHoursSum(detail.components)}h{m.totalHoursDeclared ? ` de ${m.totalHoursDeclared}h declaradas` : ''}
        </h4>
        <button type="button" onClick={onClose}>Fechar</button>
      </div>
      {m.sourceFilename && (
        <p style={{ color: 'var(--ink-soft)', fontSize: 13 }}>
          Fonte: {m.sourceFilename}{m.sourceSha256 ? ` · SHA-256 ${m.sourceSha256.slice(0, 12)}…` : ''}
        </p>
      )}
      <div style={{ overflowX: 'auto', maxHeight: 420, overflowY: 'auto' }}>
        <table>
          <thead>
            <tr><th>Per.</th><th>Código</th><th>Componente</th><th>Tipo</th><th>Classe</th><th>CH</th><th>Pré-requisito</th></tr>
          </thead>
          <tbody>
            {detail.components.map(c => (
              <tr key={c.id}>
                <td>{c.period}º</td>
                <td>{c.code}</td>
                <td>{c.name}{c.repeatable ? ' (repetível)' : ''}</td>
                <td>{KIND_LABEL[c.kind]}</td>
                <td>{c.classCode ?? '—'}</td>
                <td>{c.hoursTotal}h</td>
                <td>{c.prerequisites.map(pr => `${pr.rawText}${pr.resolved ? '' : ' (não resolvido)'}`).join('; ') || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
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
  onSave,
}: {
  imported: ImportState;
  courses: Course[];
  busy: boolean;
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

  function selectGrid(index: number) {
    setSelected(index);
    setComponents(imported.grids[index].components);
    setCourseId(matchCourse(imported.grids[index].courseName, courses));
  }

  const issues = useMemo(
    () => validateMatrixDraft(components, grid.totalHoursDeclared, grid.periodTotalsDeclared),
    [components, grid],
  );
  const errors = issues.filter(i => i.level === 'error');
  const warnings = issues.filter(i => i.level === 'warning');

  function patchComponent(index: number, patch: Partial<MatrixComponentInput>) {
    setComponents(prev => prev.map((c, i) => (i === index ? { ...c, ...patch } : c)));
  }

  return (
    <div style={{ border: '1px solid var(--border, #e2e8f0)', borderRadius: 10, padding: 14, marginTop: 14 }}>
      <label>
        <span>Curso lido do arquivo </span>
        <select value={selected} onChange={e => selectGrid(Number(e.target.value))}>
          {imported.grids.map((g, i) => (
            <option key={`${g.courseName}-${i}`} value={i}>
              {g.courseName} — {g.components.length} componentes · {matrixHoursSum(g.components)}h
              {g.totalHoursDeclared ? ` de ${g.totalHoursDeclared}h declaradas` : ''}
            </option>
          ))}
        </select>
      </label>

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', margin: '12px 0' }}>
        <label>Curso no portal{' '}
          <select value={courseId} onChange={e => setCourseId(e.target.value)}>
            <option value="">Selecione</option>
            {courses.map(c => <option key={c.id} value={c.id}>{c.code ? `${c.code} · ` : ''}{c.name}</option>)}
          </select>
        </label>
        <label>Rótulo{' '}
          <input value={label} onChange={e => setLabel(e.target.value)} placeholder="Ex.: Matriz 3" />
        </label>
        <label>Turno{' '}
          <input value={shift} onChange={e => setShift(e.target.value)} placeholder="Ex.: Noturno" />
        </label>
        <label>Modalidade{' '}
          <input value={modality} onChange={e => setModality(e.target.value)} />
        </label>
        <label>Vigência inicial{' '}
          <input value={validFrom} onChange={e => setValidFrom(e.target.value)} placeholder="AAAA/1" size={7} />
        </label>
        <label>Vigência final{' '}
          <input value={validTo} onChange={e => setValidTo(e.target.value)} placeholder="opcional" size={7} />
        </label>
      </div>

      {errors.length > 0 && (
        <div role="alert" style={{ color: '#b91c1c' }}>
          <strong>Impede publicar (corrija na curadoria):</strong>
          <ul>{errors.map((i, idx) => <li key={idx}>{i.message}</li>)}</ul>
        </div>
      )}
      {warnings.length > 0 && (
        <div style={{ color: '#92400e' }}>
          <strong>Conferir antes de publicar ({warnings.length}):</strong>
          <ul>{warnings.slice(0, 30).map((i, idx) => <li key={idx}>{i.message}</li>)}</ul>
          {warnings.length > 30 && <p>… e mais {warnings.length - 30} itens.</p>}
        </div>
      )}
      {issues.length === 0 && <p role="status">Validações limpas: totais fecham e pré-requisitos resolvem.</p>}

      <div style={{ overflowX: 'auto', maxHeight: 460, overflowY: 'auto' }}>
        <table>
          <thead>
            <tr><th>Per.</th><th>Componente</th><th>Tipo</th><th>Classe</th><th>CH</th><th>Repetível</th><th>Pré-requisito (fonte)</th><th /></tr>
          </thead>
          <tbody>
            {components.map((c, i) => (
              <tr key={`${c.code}-${i}`}>
                <td>
                  <input type="number" min={1} max={12} value={c.period} style={{ width: 52 }}
                    aria-label={`Período de ${c.name}`}
                    onChange={e => patchComponent(i, { period: Number(e.target.value) })} />
                </td>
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
                  <button type="button" disabled={busy}
                    onClick={() => setComponents(prev => prev.filter((_, idx) => idx !== i))}>
                    Remover
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div style={{ display: 'flex', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
        <button type="button" disabled={busy} onClick={() => setComponents(prev => [...prev, {
          code: `CMP-${String(prev.length + 1).padStart(3, '0')}`,
          name: '', period: 1, kind: 'obrigatoria', hoursTotal: 0,
          repeatable: false, sortOrder: prev.length + 1, prerequisites: [],
        }])}>
          Adicionar componente
        </button>
        <button
          type="button"
          disabled={busy || !courseId || !label.trim()}
          onClick={() => void onSave(grid, {
            courseId, label: label.trim(), shift: shift.trim(), modality: modality.trim(),
            validFromSemester: validFrom.trim(), validToSemester: validTo.trim(), components,
          })}
        >
          Salvar como rascunho ({components.length} componentes · {matrixHoursSum(components)}h)
        </button>
        {(!courseId || !label.trim()) && (
          <span style={{ color: 'var(--ink-soft)' }}>Informe o curso no portal e o rótulo para salvar.</span>
        )}
      </div>
    </div>
  );
}
