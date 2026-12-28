import { useCallback, useEffect, useState } from 'react';
import {
  PLANILHA_SETS, SET_SPEC,
  type ParsedPlanilhaFile, type ParsedSet, type PlanilhaSetKey,
} from '@/lib/planilha-ies';
import {
  applyPlanilhaSetChunked, buildSetPayload, listPlanilhaImports,
  previewPlanilhaSetChunked, readPlanilhaIesFile,
  type PlanilhaImportsOverview, type PlanilhaProgress, type PlanilhaSetPlan,
  type PlanilhaSetResult,
} from '@/lib/planilha-ies-api';

const REASON_LABEL: Record<string, string> = {
  curso_nao_resolvido: 'curso sem correspondência única no portal (código ou nome)',
  matriz_publicada: 'já existe matriz publicada com esta grade — nada foi tocado',
  rascunho_outra_origem: 'já existe rascunho desta grade criado por outra via — nada foi tocado',
  sem_nome_aluno: 'nome do aluno não veio no arquivo nem foi encontrado nos cadastros',
  sem_componente: 'disciplina sem componente nas matrizes publicadas do curso',
  sem_casamento_por_nome: 'disciplina sem componente com esse nome nas matrizes publicadas do curso',
  nome_ambiguo_no_curso: 'nome da disciplina com mais de um componente nas matrizes publicadas do curso',
  ambiguo: 'mais de um componente possível nas matrizes publicadas',
  docente_ambiguo: 'docente com nome repetido no cadastro',
  campo_obrigatorio: 'campo obrigatório vazio ou inválido no arquivo',
  chave_repetida: 'chave repetida dentro do próprio arquivo',
  ch_declarada_ausente: 'CH total declarada em branco no arquivo',
  codigo_repetido_na_grade: 'código repetido dentro da mesma grade',
  periodo_ausente_optativa: 'optativa sem período na grade',
  nome_duplicado_cadastro: 'nome repetido no cadastro (códigos iguais ou diferentes) — cadastros não unidos',
};
const reasonLabel = (reason: string | null) =>
  reason ? (REASON_LABEL[reason] ?? reason) : '';
const message = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

interface FileState { parsed: ParsedPlanilhaFile; sha256: string; filename: string }

/** Importação de planilhas (modelo IES): a instituição preenche o
 * modelo oficial (abas 1_Cursos a 7_Frequencia) e a Vértice importa
 * conjunto a conjunto, sempre com prévia do servidor antes de gravar.
 * Cada conjunto tem o seu destino: matrizes viram rascunho, professores
 * e alocações alimentam o módulo Professor × Turma, frequência entra
 * no receptor do Resumo final; cursos, alunos e históricos ficam na
 * área de staging do importador, com o casamento calculado como
 * evidência — nada é corrigido em silêncio e divergência vira
 * pendência rotulada. Reimportar o mesmo conjunto substitui a leitura
 * anterior dele, com auditoria. */
export default function PlanilhaIesImportacao({ institutionId, canWrite }: {
  institutionId: string; canWrite: boolean;
}) {
  const [overview, setOverview] = useState<PlanilhaImportsOverview | null>(null);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<FileState | null>(null);
  const [previews, setPreviews] = useState<Partial<Record<PlanilhaSetKey, PlanilhaSetPlan>>>({});
  const [applied, setApplied] = useState<Partial<Record<PlanilhaSetKey, PlanilhaSetResult>>>({});
  /** Progresso da execução fatiada em curso (ou interrompida):
   * quantas fatias de quantas entraram, e em qual fase. */
  const [progress, setProgress] = useState<
    { set: PlanilhaSetKey; phase: 'prévia' | 'aplicação' } & PlanilhaProgress | null>(null);

  const reload = useCallback(async () => {
    try { setOverview(await listPlanilhaImports(institutionId)); }
    catch (e) { setLoadError(message(e, 'Não foi possível carregar as importações de planilhas.')); }
  }, [institutionId]);
  useEffect(() => { void reload(); }, [reload]);

  async function run(fn: () => Promise<string>) {
    setBusy(true); setError(''); setNotice('');
    try { setNotice(await fn()); } catch (e) { setError(message(e, 'Operação recusada.')); }
    finally { setBusy(false); }
  }

  const onFile = (f: File | undefined) => {
    if (!f) return;
    void run(async () => {
      setFile(null); setPreviews({}); setApplied({}); setProgress(null);
      const { parsed, sha256 } = await readPlanilhaIesFile(f);
      setFile({ parsed, sha256, filename: f.name });
      const found = PLANILHA_SETS.filter(s => parsed[s.key]).map(s => s.label);
      if (!found.length) {
        throw new Error('Nenhum conjunto do modelo foi reconhecido neste arquivo. Confira se é a planilha do modelo IES, com as abas 1_Cursos a 7_Frequencia.');
      }
      return `Leitura pronta: ${found.join(', ')}. Nada foi salvo — calcule a prévia de cada conjunto antes de aplicar.`;
    });
  };

  const onPreview = (set: PlanilhaSetKey) => run(async () => {
    setProgress(null);
    const plan = await previewPlanilhaSetChunked(institutionId, set,
      buildSetPayload(set, file!.parsed, file!),
      p => setProgress({ set, phase: 'prévia', ...p }));
    setPreviews(prev => ({ ...prev, [set]: plan }));
    return `Prévia de ${SET_SPEC[set].label} calculada pelo servidor: ${plan.promovido} promovido(s), ${plan.staging} em staging, ${plan.pendencia} pendência(s). Nada foi gravado.`;
  });

  const onApply = (set: PlanilhaSetKey) => run(async () => {
    setProgress(null);
    const result = await applyPlanilhaSetChunked(institutionId, set,
      buildSetPayload(set, file!.parsed, file!),
      p => setProgress({ set, phase: 'aplicação', ...p }));
    setApplied(prev => ({ ...prev, [set]: result }));
    await reload();
    return `${SET_SPEC[set].label} aplicado: ${result.promovido} promovido(s), ${result.staging} em staging, ${result.pendencia} pendência(s)`
      + (result.replacedRows ? `; ${result.replacedRows} linha(s) da leitura anterior substituída(s).` : '.');
  });

  const setOf = (set: PlanilhaSetKey) => file?.parsed[set] as ParsedSet<unknown> | undefined;

  return (
    <div>
      <h3>Importação de planilhas (modelo IES)</h3>
      <p className="m-soft">
        A instituição (ou a plataforma dela) preenche o modelo oficial da Vértice — abas
        1_Cursos, 2_Alunos, 3_Historicos, 4_Matrizes, 5_Professores, 6_Alocacoes e
        7_Frequencia — e o arquivo é importado aqui, conjunto a conjunto. A leitura é
        feita no navegador; a prévia é calculada pelo servidor e nada grava antes da
        aplicação. Matrizes entram como rascunho, professores e alocações alimentam
        Professor × Turma, frequência entra no receptor do Resumo final; cursos, alunos
        e históricos ficam na área de staging do importador, com o casamento calculado
        como evidência. Curso sem correspondência única vira pendência — nenhum curso
        é criado em silêncio.
      </p>
      {notice && <p role="status" className="m-notice">{notice}</p>}
      {error && <p role="alert" className="m-error">{error}</p>}
      {loadError && <p role="alert" className="m-error">{loadError}</p>}

      {overview && overview.sets.length > 0 && (
        <div className="m-summary" aria-label="Estado atual da staging do importador">
          {overview.sets.map(s => (
            <div key={s.set} className="m-stat info">
              <b>{s.rows}</b><span>{SET_SPEC[s.set].label} na leitura atual</span>
            </div>
          ))}
        </div>
      )}

      <div className="m-toolbar">
        <label className="m-field">Planilha do modelo IES (.xlsx)
          <input type="file" accept=".xlsx" disabled={busy || !canWrite}
            onChange={e => onFile(e.target.files?.[0])} />
        </label>
        {!canWrite && <p className="m-soft">Seu perfil só consulta; a importação é da gestão, coordenação ou NDE.</p>}
      </div>

      {file?.parsed.brokenSheets.map(b => (
        <p key={b.sheet} role="alert" className="m-error">
          {b.reason
            ? <>A aba {b.sheet} ({SET_SPEC[b.set].label}) não foi lida: {b.reason}</>
            : <>A aba {b.sheet} tem o nome do conjunto {SET_SPEC[b.set].label}, mas não traz as
              colunas obrigatórias do modelo — ela não foi lida. Confira o arquivo e tente de novo.</>}
        </p>
      ))}
      {file && file.parsed.ignoredSheets.length > 0 && (
        <p className="m-soft">Abas fora do modelo, ignoradas: {file.parsed.ignoredSheets.join(', ')}.</p>
      )}

      {file && PLANILHA_SETS.filter(s => setOf(s.key)).map(spec => {
        const parsed = setOf(spec.key)!;
        const plan = previews[spec.key];
        const done = applied[spec.key];
        const isEmpty = parsed.inputs.length === 0 && parsed.problems.length === 0;
        const pendencias = (plan ?? done)?.outcomes.filter(o => o.outcome === 'pendencia') ?? [];
        return (
          <article key={spec.key} className="m-card">
            <div className="m-card-main">
              <div className="m-card-title">{spec.label}
                <span className="m-soft"> · {parsed.inputs.length} linha(s) válida(s)</span>
                {done && <span className="m-pill ok"> aplicado</span>}
              </div>
              <div className="m-meta">
                {isEmpty && (
                  <span>Conjunto vazio neste arquivo — a aba veio só com o cabeçalho, sem linhas. Nada a importar. </span>
                )}
                {parsed.problems.length > 0 && (
                  <span>{parsed.problems.length} problema(s) de leitura — as linhas com problema não são enviadas. </span>
                )}
                {(plan ?? done) && (
                  <span>Prévia do servidor: {(plan ?? done)!.promovido} promovido(s), {(plan ?? done)!.staging} em staging, {(plan ?? done)!.pendencia} pendência(s).</span>
                )}
                {progress?.set === spec.key && (
                  <span> Execução fatiada ({progress.phase}): fatia {progress.done} de {progress.total} concluída(s)
                    {progress.done < progress.total
                      ? ' — se parar aqui, o que entrou fica gravado e relatado; na aplicação, o lote fica marcado como incompleto e recomeçar o conjunto conclui a leitura.'
                      : '.'}
                  </span>
                )}
              </div>
              {parsed.problems.length > 0 && (
                <details>
                  <summary>Problemas de leitura</summary>
                  <ul>{parsed.problems.slice(0, 50).map((p, i) => <li key={i}>{p}</li>)}</ul>
                  {parsed.problems.length > 50 && <p className="m-soft">… e mais {parsed.problems.length - 50}.</p>}
                </details>
              )}
              {pendencias.length > 0 && (
                <details>
                  <summary>Pendências ({pendencias.length})</summary>
                  <ul>{pendencias.slice(0, 50).map((o, i) => (
                    <li key={i}>{o.key} — {reasonLabel(o.reason)}</li>))}
                  </ul>
                  {pendencias.length > 50 && <p className="m-soft">… e mais {pendencias.length - 50}.</p>}
                </details>
              )}
            </div>
            <div className="m-actions">
              <button type="button" className="m-btn" disabled={busy || !canWrite || isEmpty}
                onClick={() => void onPreview(spec.key)}>Prévia</button>
              <button type="button" className="m-btn primary" disabled={busy || !canWrite || isEmpty || !plan || !!done}
                onClick={() => void onApply(spec.key)}>Aplicar</button>
            </div>
          </article>
        );
      })}

      {overview && overview.batches.length > 0 && (
        <>
          <h4>Importações já aplicadas</h4>
          <div className="m-scroll">
            <table>
              <thead><tr><th>Conjunto</th><th>Arquivo</th><th>Linhas</th><th>Promovidos</th><th>Staging</th><th>Pendências</th><th>Quando</th></tr></thead>
              <tbody>
                {overview.batches.map(b => (
                  <tr key={b.id}>
                    <td>{SET_SPEC[b.set].label}
                      {b.summary.complete === false && (
                        <span className="m-pill draft"> incompleta — fatia {b.summary.chunks?.done ?? 0} de {b.summary.chunks?.total ?? 0}</span>
                      )}
                    </td>
                    <td>{b.sourceFilename ?? '—'}</td>
                    <td>{b.summary.rows}</td>
                    <td>{b.summary.promovido}</td>
                    <td>{b.summary.staging}</td>
                    <td>{b.summary.pendencia}</td>
                    <td>{new Date(b.createdAt).toLocaleString('pt-BR')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
