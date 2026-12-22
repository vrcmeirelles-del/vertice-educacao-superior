import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_EQ_POLICY,
  autoMatchFundamento,
  generateCandidates,
  logicalMatches,
  simulateEquivalence,
  type EqCandidate,
  type EqComponent,
} from '@/lib/equivalencias-matrizes';
import { getMatrix, type MatrixDetail, type MatrixSummary } from '@/lib/matrizes-integralizacao-api';
import {
  archiveEquivalenceSet,
  getEquivalenceSet,
  listEquivalenceSets,
  newEquivalenceSetVersion,
  publishEquivalenceSet,
  saveEquivalenceSet,
  type EquivalenceItemInput,
  type EquivalencePurpose,
  type EquivalenceSetSummary,
} from '@/lib/equivalencias-matrizes-api';

const PURPOSE_LABEL: Record<EquivalencePurpose, string> = {
  migracao: 'Migração de matriz',
  aproveitamento: 'Aproveitamento',
  alinhamento: 'Alinhamento/correção',
};
const SET_STATUS_LABEL: Record<string, string> = {
  draft: 'Rascunho',
  published: 'Publicado',
  archived: 'Arquivado',
};

type DecisionState = 'candidata' | 'homologada' | 'indeferida';
interface Decision {
  candidate: EqCandidate;
  state: DecisionState;
  fundamento: string;
  complementDescription: string;
  /** Casado automaticamente pela regra lógica (auditado, reversível). */
  auto?: boolean;
}
interface GroupDecision {
  sourceCode: string;
  groupKind: 'optativas' | 'atividades_complementares' | 'extensao';
  fundamento: string;
}

function toEq(detail: MatrixDetail): EqComponent[] {
  return detail.components.map(c => ({
    id: c.id,
    code: c.code,
    name: c.name,
    nameNorm: c.nameNorm,
    period: c.period,
    kind: c.kind,
    classCode: c.classCode,
    hoursTotal: c.hoursTotal,
    repeatable: c.repeatable,
  }));
}

function matrixOptionLabel(m: MatrixSummary): string {
  return `${m.courseName} — ${m.label} v${m.version} (${m.status === 'draft' ? 'rascunho' : m.status === 'published' ? 'publicada' : 'arquivada'}, ${m.componentCount} comp., ${m.hoursSum}h)`;
}

export default function EquivalenciasMatrizes({
  institutionId,
  matrices,
  canWrite,
}: {
  institutionId: string;
  matrices: MatrixSummary[];
  canWrite: boolean;
}) {
  const [sets, setSets] = useState<EquivalenceSetSummary[] | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [sourceId, setSourceId] = useState('');
  const [targetId, setTargetId] = useState('');
  const [purpose, setPurpose] = useState<EquivalencePurpose>('alinhamento');
  const [sourceDetail, setSourceDetail] = useState<MatrixDetail | null>(null);
  const [targetDetail, setTargetDetail] = useState<MatrixDetail | null>(null);
  const [setId, setSetId] = useState<string | null>(null);
  const [setStatus, setSetStatus] = useState<string | null>(null);
  const [aliases, setAliases] = useState<{ nameNormOrigem: string; targetCode: string }[]>([]);
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [groupDecisions, setGroupDecisions] = useState<GroupDecision[]>([]);
  const [filter, setFilter] = useState<'todos' | 'revisar' | 'sem-candidato' | 'homologadas'>('todos');
  const [showAutoReport, setShowAutoReport] = useState(false);
  // Confirmação dentro da tela (não window.confirm): o diálogo nativo é
  // cancelado sozinho pelo navegador automatizado e trava a operação.
  const [pendingConfirm, setPendingConfirm] = useState<'publish' | 'archive' | null>(null);

  const reloadSets = useCallback(async () => {
    try {
      const result = await listEquivalenceSets(institutionId);
      setSets(result.sets);
    } catch (e) {
      setSets(null);
      setError(e instanceof Error ? e.message : 'Não foi possível carregar os conjuntos de equivalências.');
    }
  }, [institutionId]);

  useEffect(() => { void reloadSets(); }, [reloadSets]);

  const sourceComponents = useMemo(() => (sourceDetail ? toEq(sourceDetail) : []), [sourceDetail]);
  const targetComponents = useMemo(() => (targetDetail ? toEq(targetDetail) : []), [targetDetail]);

  const existing = useMemo(
    () =>
      Object.values(decisions)
        .filter(d => d.state === 'homologada')
        .map(d => ({ targetCode: d.candidate.targetCode, sourceCodes: d.candidate.sourceCodes, state: 'homologada' as const })),
    [decisions],
  );

  const generated = useMemo(() => {
    if (!sourceComponents.length || !targetComponents.length) return { candidates: [] as EqCandidate[], conflicts: [] };
    return generateCandidates(sourceComponents, targetComponents, aliases, DEFAULT_EQ_POLICY, existing);
  }, [sourceComponents, targetComponents, aliases, existing]);

  const candidatesByTarget = useMemo(() => {
    const map = new Map<string, EqCandidate[]>();
    for (const c of generated.candidates) map.set(c.targetCode, [...(map.get(c.targetCode) ?? []), c]);
    return map;
  }, [generated]);

  const simulation = useMemo(
    () =>
      simulateEquivalence(sourceComponents, targetComponents, [
        ...Object.values(decisions).map(d => ({
          targetCode: d.candidate.targetCode,
          sourceCodes: d.candidate.sourceCodes,
          outcome: d.candidate.outcome,
          state: d.state,
        })),
        ...groupDecisions.map(g => ({
          targetCode: null,
          targetGroupKind: g.groupKind,
          sourceCodes: [g.sourceCode],
          outcome: 'grupo_ch' as const,
          state: 'homologada' as const,
          hoursRecognized: sourceComponents.find(s => s.code === g.sourceCode)?.hoursTotal ?? 0,
        })),
      ]),
    [sourceComponents, targetComponents, decisions, groupDecisions],
  );

  /** Regra do Virgilio: lógico casa sozinho (auditado); divergente é pendência. */
  function applyLogicalMatches(
    src: MatrixDetail,
    tgt: MatrixDetail,
    pairAliases: { nameNormOrigem: string; targetCode: string }[],
    into: Record<string, Decision>,
  ): number {
    if (!canWrite) return 0;
    const { candidates } = generateCandidates(toEq(src), toEq(tgt), pairAliases, DEFAULT_EQ_POLICY);
    let applied = 0;
    for (const c of logicalMatches(candidates)) {
      if (into[c.targetCode]) continue;
      into[c.targetCode] = {
        candidate: c,
        state: 'homologada',
        auto: true,
        fundamento: autoMatchFundamento(c),
        complementDescription: '',
      };
      applied += 1;
    }
    return applied;
  }

  async function loadPair(nextSourceId: string, nextTargetId: string, nextPurpose: EquivalencePurpose) {
    setError('');
    setNotice('');
    setDecisions({});
    setGroupDecisions([]);
    setSetId(null);
    setSetStatus(null);
    setAliases([]);
    setShowAutoReport(false);
    if (!nextSourceId || !nextTargetId) {
      setSourceDetail(null);
      setTargetDetail(null);
      return;
    }
    setBusy(true);
    try {
      const [src, tgt] = await Promise.all([
        getMatrix(institutionId, nextSourceId),
        getMatrix(institutionId, nextTargetId),
      ]);
      setSourceDetail(src);
      setTargetDetail(tgt);
      const found = (sets ?? []).find(
        s => s.sourceMatrixId === nextSourceId && s.targetMatrixId === nextTargetId && s.purpose === nextPurpose,
      );
      if (found) {
        const detail = await getEquivalenceSet(institutionId, found.id);
        setSetId(detail.set.id);
        setSetStatus(detail.set.status);
        setAliases(detail.aliases);
        const loaded: Record<string, Decision> = {};
        const groups: GroupDecision[] = [];
        for (const item of detail.items) {
          if (item.state === 'revogada') continue;
          if (item.targetGroupKind) {
            for (const o of item.sources) {
              groups.push({
                sourceCode: o.code,
                groupKind: item.targetGroupKind as GroupDecision['groupKind'],
                fundamento: item.fundamento ?? '',
              });
            }
            continue;
          }
          if (!item.targetCode) continue;
          loaded[item.targetCode] = {
            candidate: {
              targetCode: item.targetCode,
              sourceCodes: item.sources.map(o => o.code),
              matchKind: (item.matchKind as EqCandidate['matchKind']) ?? 'similaridade',
              confidence: item.confidence ?? 0,
              hoursRatio: 0,
              outcome: item.outcome,
              exact: false,
              needsReview: item.state === 'candidata',
              evidence: ['item já registrado neste conjunto'],
            },
            state: item.state,
            auto: Boolean(item.autoRule),
            fundamento: item.fundamento ?? '',
            complementDescription: item.complementDescription ?? '',
          };
        }
        const autoCount = applyLogicalMatches(src, tgt, detail.aliases, loaded);
        setDecisions(loaded);
        setGroupDecisions(groups);
        setNotice(`Conjunto ${SET_STATUS_LABEL[detail.set.status]} v${detail.set.version} carregado com ${detail.items.length} item(ns)${autoCount ? `; ${autoCount} casamento(s) lógico(s) aplicado(s) automaticamente` : ''}. Divergências aguardam validação na fila.`);
      } else {
        const loaded: Record<string, Decision> = {};
        const autoCount = applyLogicalMatches(src, tgt, [], loaded);
        setDecisions(loaded);
        setNotice(`Par carregado: ${autoCount} casamento(s) lógico(s) aplicado(s) automaticamente, sem revisão. O restante é pendência de validação humana — decida na fila e salve o conjunto como rascunho.`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível carregar o par de matrizes.');
    } finally {
      setBusy(false);
    }
  }

  function decide(targetCode: string, candidate: EqCandidate, patch: Partial<Decision>) {
    setDecisions(prev => ({
      ...prev,
      [targetCode]: {
        candidate,
        state: prev[targetCode]?.state ?? 'candidata',
        fundamento: prev[targetCode]?.fundamento ?? '',
        complementDescription: prev[targetCode]?.complementDescription ?? '',
        auto: prev[targetCode]?.auto,
        ...patch,
        // Decisão manual sobre item automático vira decisão humana registrada.
        ...(patch.state && patch.state !== prev[targetCode]?.state ? { auto: false } : {}),
      },
    }));
  }

  const autoDecisions = useMemo(
    () => Object.values(decisions).filter(d => d.auto && d.state === 'homologada'),
    [decisions],
  );
  const pendingCount = useMemo(
    () => targetComponents.filter(t => decisions[t.code]?.state !== 'homologada').length,
    [targetComponents, decisions],
  );
  const targetByCode = useMemo(
    () => new Map(targetComponents.map(t => [t.code, t])),
    [targetComponents],
  );
  const sourceByCode = useMemo(
    () => new Map(sourceComponents.map(s => [s.code, s])),
    [sourceComponents],
  );

  function undoAutoMatches() {
    setDecisions(prev => {
      const next = { ...prev };
      for (const [code, d] of Object.entries(next)) {
        if (d.auto && d.state === 'homologada') {
          next[code] = { ...d, state: 'candidata', auto: false, fundamento: '' };
        }
      }
      return next;
    });
    setNotice('Casamentos automáticos desfeitos: voltaram a pendência de validação. Salve o conjunto para registrar a reversão.');
  }

  async function save() {
    if (!sourceDetail || !targetDetail) return;
    const items: EquivalenceItemInput[] = [];
    for (const d of Object.values(decisions)) {
      const target = targetByCode.get(d.candidate.targetCode);
      if (!target?.id) continue;
      items.push({
        targetComponentId: target.id,
        outcome: d.candidate.outcome,
        state: d.state,
        fundamento: d.fundamento.trim() || undefined,
        complementDescription: d.complementDescription.trim() || undefined,
        complementHours:
          d.candidate.outcome === 'parcial_complementacao'
            ? Math.max(0, target.hoursTotal - d.candidate.sourceCodes.reduce(
                (sum, code) => sum + (sourceByCode.get(code)?.hoursTotal ?? 0), 0))
            : undefined,
        hoursRecognized: Math.min(
          target.hoursTotal,
          d.candidate.sourceCodes.reduce((sum, code) => sum + (sourceByCode.get(code)?.hoursTotal ?? 0), 0),
        ),
        autoRule: d.auto && d.state === 'homologada' ? d.candidate.autoRule : undefined,
        matchKind: d.candidate.matchKind,
        confidence: d.candidate.confidence || undefined,
        sources: d.candidate.sourceCodes
          .map(code => sourceByCode.get(code)?.id)
          .filter((id): id is string => Boolean(id))
          .map(id => ({ sourceComponentId: id })),
      });
    }
    for (const g of groupDecisions) {
      const source = sourceByCode.get(g.sourceCode);
      if (!source?.id) continue;
      items.push({
        targetGroupKind: g.groupKind,
        outcome: 'grupo_ch',
        state: 'homologada',
        fundamento: g.fundamento.trim() || undefined,
        hoursRecognized: source.hoursTotal,
        matchKind: 'grupo',
        sources: [{ sourceComponentId: source.id }],
      });
    }
    setBusy(true);
    setError('');
    try {
      const r = await saveEquivalenceSet(institutionId, {
        setId: setId ?? undefined,
        sourceMatrixId: sourceDetail.matrix.id,
        targetMatrixId: targetDetail.matrix.id,
        purpose,
        policy: DEFAULT_EQ_POLICY,
        items,
      });
      setSetId(r.setId);
      setSetStatus(r.status);
      setNotice(`Conjunto salvo em rascunho v${r.version}: ${r.homologatedCount} item(ns) homologado(s).`);
      await reloadSets();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Operação recusada pelo servidor.');
    } finally {
      setBusy(false);
    }
  }

  async function publish() {
    if (!setId) return;
    setPendingConfirm(null);
    setBusy(true);
    setError('');
    try {
      const r = await publishEquivalenceSet(institutionId, setId);
      setSetStatus(r.status);
      setNotice(`Conjunto publicado v${r.version} com ${r.homologatedCount} item(ns) homologado(s).`);
      await reloadSets();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Publicação recusada pelo servidor.');
    } finally {
      setBusy(false);
    }
  }

  async function archive() {
    if (!setId) return;
    setPendingConfirm(null);
    setBusy(true);
    setError('');
    try {
      await archiveEquivalenceSet(institutionId, setId);
      setSetStatus('archived');
      setNotice('Conjunto arquivado.');
      await reloadSets();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Operação recusada.');
    } finally {
      setBusy(false);
    }
  }

  const rows = targetComponents.filter(t => {
    const decision = decisions[t.code];
    const hasCandidate = (candidatesByTarget.get(t.code) ?? []).length > 0 || Boolean(decision);
    if (filter === 'sem-candidato') return !hasCandidate;
    if (filter === 'homologadas') return decision?.state === 'homologada';
    if (filter === 'revisar') return hasCandidate && decision?.state !== 'homologada';
    return true;
  });

  const bothImmutable =
    sourceDetail && targetDetail &&
    ['published', 'archived'].includes(sourceDetail.matrix.status) &&
    ['published', 'archived'].includes(targetDetail.matrix.status);

  return (
    <div>
      <h3>Equivalências entre matrizes</h3>
      <p className="m-soft">
        Confronto origem × destino: o que for lógico (código ou nome exato, mesma CH, período compatível,
        sem ambiguidade) casa automaticamente, com auditoria e reversível; o que for divergente fica como
        pendência de validação humana, com fundamento obrigatório.
        Entre matrizes em rascunho, candidatas e simulação; publicar o conjunto exige as duas matrizes publicadas ou arquivadas.
      </p>
      {notice && <p role="status" className="m-notice">{notice}</p>}
      {error && <p role="alert" className="m-error">{error}</p>}
      {sets === null && !error && <p role="status">Carregando conjuntos…</p>}
      {sets !== null && sets.length > 0 && (
        <p className="m-soft">
          Conjuntos existentes: {sets.map(s =>
            `${s.sourceCourseName} (${s.sourceLabel}) → ${s.targetCourseName} (${s.targetLabel}) · ${PURPOSE_LABEL[s.purpose]} · ${SET_STATUS_LABEL[s.status]} v${s.version}`,
          ).join(' · ')}
        </p>
      )}

      <div className="m-toolbar">
        <label className="m-field">Matriz de origem
          <select value={sourceId} disabled={busy} onChange={e => { setSourceId(e.target.value); void loadPair(e.target.value, targetId, purpose); }}>
            <option value="">Selecione</option>
            {matrices.map(m => <option key={m.id} value={m.id}>{matrixOptionLabel(m)}</option>)}
          </select>
        </label>
        <label className="m-field">Matriz de destino
          <select value={targetId} disabled={busy} onChange={e => { setTargetId(e.target.value); void loadPair(sourceId, e.target.value, purpose); }}>
            <option value="">Selecione</option>
            {matrices.map(m => <option key={m.id} value={m.id}>{matrixOptionLabel(m)}</option>)}
          </select>
        </label>
        <label className="m-field">Finalidade
          <select value={purpose} disabled={busy} onChange={e => {
            const next = e.target.value as EquivalencePurpose;
            setPurpose(next);
            void loadPair(sourceId, targetId, next);
          }}>
            {Object.entries(PURPOSE_LABEL).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select>
        </label>
      </div>

      {busy && <p role="status">Carregando…</p>}
      {sourceDetail && targetDetail && (
        <>
          <p role="status">
            Simulação do que está homologado: {simulation.coveredTargets}/{simulation.totalTargets} destinos cobertos
            ({simulation.coveragePercent}%) · {simulation.hoursRecognized}h aproveitadas · {simulation.hoursPending}h pendentes ·
            residual de origem {simulation.residualSourceHours}h.
            {setStatus ? ` Conjunto: ${SET_STATUS_LABEL[setStatus]}.` : ' Conjunto ainda não salvo.'}
          </p>
          {generated.conflicts.length > 0 && (
            <div className="m-warnbox">
              <strong>Conflitos para revisão ({generated.conflicts.length}):</strong>
              <ul>
                {generated.conflicts.slice(0, 20).map((c, i) => (
                  <li key={i}>{c.sourceCodes.join(' + ')} → {c.targetCode}: {c.reason}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="m-panel">
            <strong>Casamentos automáticos:</strong> {autoDecisions.length} aplicado(s) pela regra lógica
            (código ou nome exato, mesma CH, período compatível, sem ambiguidade), com auditoria e reversíveis.{' '}
            <strong>Pendências de validação:</strong> {pendingCount} destino(s) divergente(s) na fila abaixo.{' '}
            {autoDecisions.length > 0 && (
              <>
                <button type="button" className="m-btn" disabled={busy} onClick={() => setShowAutoReport(v => !v)}>
                  {showAutoReport ? 'Ocultar relatório' : 'Ver relatório para conferência'}
                </button>{' '}
                {canWrite && (
                  <button type="button" className="m-btn" disabled={busy} onClick={undoAutoMatches}>
                    Desfazer casamentos automáticos
                  </button>
                )}
              </>
            )}
            {showAutoReport && autoDecisions.length > 0 && (
              <ul>
                {autoDecisions.map(d => (
                  <li key={d.candidate.targetCode}>
                    {d.candidate.sourceCodes.map(code => sourceByCode.get(code)?.name ?? code).join(' + ')}
                    {' → '}{targetByCode.get(d.candidate.targetCode)?.name ?? d.candidate.targetCode}
                    {' '}({d.candidate.autoRule ?? 'casamento lógico'}; {d.candidate.evidence.join('; ')})
                  </li>
                ))}
              </ul>
            )}
          </div>

          <label className="m-field">Filtrar fila
            <select value={filter} onChange={e => setFilter(e.target.value as typeof filter)}>
              <option value="todos">Todos os destinos</option>
              <option value="revisar">Pendências de validação</option>
              <option value="sem-candidato">Sem candidato</option>
              <option value="homologadas">Homologadas</option>
            </select>
          </label>

          <div className="m-scroll" style={{ maxHeight: 560 }}>
            <table>
              <thead>
                <tr>
                  <th>Destino</th><th>Candidato de origem</th><th>Confiança</th>
                  <th>Evidências</th><th>Estado</th><th>Fundamento</th><th>Decisão</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(t => {
                  const options = candidatesByTarget.get(t.code) ?? [];
                  const decision = decisions[t.code];
                  const selected = decision?.candidate ?? options[0];
                  return (
                    <tr key={t.code}>
                      <td>{t.period}º · {t.name}<br /><small>{t.code} · {t.hoursTotal}h · {t.kind}</small></td>
                      <td>
                        {options.length === 0 && !decision && <span className="m-soft">sem candidato</span>}
                        {options.length > 0 && (
                          <select
                            aria-label={`Candidato para ${t.name}`}
                            disabled={!canWrite || busy}
                            value={selected ? selected.sourceCodes.join('+') : ''}
                            onChange={e => {
                              const c = options.find(o => o.sourceCodes.join('+') === e.target.value);
                              if (c) decide(t.code, c, {});
                            }}
                          >
                            {options.map(o => (
                              <option key={o.sourceCodes.join('+')} value={o.sourceCodes.join('+')}>
                                {o.sourceCodes.map(code => sourceByCode.get(code)?.name ?? code).join(' + ')}
                                {o.needsReview ? ' (pendência)' : ' (lógico)'}
                              </option>
                            ))}
                          </select>
                        )}
                        {decision && options.length === 0 && (
                          <span>{decision.candidate.sourceCodes.map(code => sourceByCode.get(code)?.name ?? code).join(' + ')}</span>
                        )}
                        {canWrite && (
                          <div>
                            <select
                              aria-label={`Origem manual para ${t.name}`}
                              disabled={busy}
                              value=""
                              onChange={e => {
                                const s = sourceByCode.get(e.target.value);
                                if (!s) return;
                                decide(t.code, {
                                  targetCode: t.code,
                                  sourceCodes: [s.code],
                                  matchKind: 'similaridade',
                                  confidence: 0,
                                  hoursRatio: t.hoursTotal ? s.hoursTotal / t.hoursTotal : 0,
                                  outcome: s.hoursTotal >= t.hoursTotal * 0.75 ? 'integral' : 'parcial_complementacao',
                                  exact: false,
                                  needsReview: true,
                                  evidence: ['origem escolhida manualmente'],
                                }, { state: 'candidata' });
                              }}
                            >
                              <option value="">Escolher origem manualmente…</option>
                              {sourceComponents.map(s => (
                                <option key={s.code} value={s.code}>{s.period}º · {s.name} ({s.hoursTotal}h)</option>
                              ))}
                            </select>
                          </div>
                        )}
                      </td>
                      <td>{selected ? `${Math.round(selected.confidence * 100)}%` : '—'}</td>
                      <td><small>{selected?.evidence.join('; ') ?? '—'}</small></td>
                      <td>{decision || selected ? <span className={`m-pill ${decision?.state === 'homologada' ? 'published' : decision?.state === 'indeferida' ? 'div' : 'draft'}`}>{decision ? decision.state : 'candidata'}</span> : '—'}</td>
                      <td>
                        {selected && canWrite && (
                          <>
                            <input
                              aria-label={`Fundamento para ${t.name}`}
                              value={decision?.fundamento ?? ''}
                              placeholder="Fundamento da decisão"
                              onChange={e => decide(t.code, selected, { fundamento: e.target.value })}
                            />
                            {selected.outcome === 'parcial_complementacao' && (
                              <input
                                aria-label={`Complementação para ${t.name}`}
                                value={decision?.complementDescription ?? ''}
                                placeholder="Complementação exigida"
                                onChange={e => decide(t.code, selected, { complementDescription: e.target.value })}
                              />
                            )}
                          </>
                        )}
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {selected && canWrite && (
                          <>
                            <button type="button" className="m-btn primary" disabled={busy}
                              onClick={() => decide(t.code, selected, { state: 'homologada' })}>Homologar</button>{' '}
                            <button type="button" className="m-btn" disabled={busy}
                              onClick={() => decide(t.code, selected, { state: 'indeferida' })}>Indeferir</button>{' '}
                            <button type="button" className="m-btn" disabled={busy}
                              onClick={() => decide(t.code, selected, { state: 'candidata' })}>Candidata</button>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {canWrite && (
            <GroupForm
              residual={simulation.residualSources
                .map(code => sourceByCode.get(code))
                .filter((s): s is EqComponent => Boolean(s))}
              busy={busy}
              onAdd={g => setGroupDecisions(prev => [...prev, g])}
            />
          )}
          {groupDecisions.length > 0 && (
            <ul>
              {groupDecisions.map((g, i) => (
                <li key={i}>
                  {sourceByCode.get(g.sourceCode)?.name ?? g.sourceCode} → grupo {g.groupKind}
                  {g.fundamento ? ` — ${g.fundamento}` : ' — sem fundamento (obrigatório para salvar homologado)'}
                </li>
              ))}
            </ul>
          )}

          {canWrite && (
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 14 }}>
              <button type="button" className="m-btn primary" disabled={busy} onClick={() => void save()}>
                Salvar conjunto em rascunho
              </button>
              <button type="button" className="m-btn primary" disabled={busy || !setId || setStatus !== 'draft'} onClick={() => setPendingConfirm('publish')}>
                Publicar conjunto
              </button>
              {setId && setStatus === 'published' && (
                <button type="button" className="m-btn" disabled={busy} onClick={() => void (async () => {
                  setBusy(true);
                  try {
                    const r = await newEquivalenceSetVersion(institutionId, setId);
                    setNotice(`Nova versão em rascunho criada (v${r.version}). Recarregue o par para editar.`);
                    await reloadSets();
                  } catch (e) {
                    setError(e instanceof Error ? e.message : 'Operação recusada.');
                  } finally { setBusy(false); }
                })()}>
                  Nova versão
                </button>
              )}
              {setId && setStatus !== 'archived' && (
                <button type="button" className="m-btn" disabled={busy} onClick={() => setPendingConfirm('archive')}>
                  Arquivar
                </button>
              )}
              {!bothImmutable && (
                <span className="m-soft">
                  Publicação indisponível enquanto origem ou destino estiver em rascunho — candidatas e simulação já funcionam.
                </span>
              )}
            </div>
          )}
          {canWrite && pendingConfirm && (
            <div role="alertdialog" aria-label={pendingConfirm === 'publish' ? 'Confirmar publicação do conjunto' : 'Confirmar arquivamento do conjunto'} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginTop: 12 }}>
              <span>
                {pendingConfirm === 'publish'
                  ? 'Publicar este conjunto de equivalências? Publicado é imutável; correção abre nova versão. As duas matrizes precisam estar publicadas ou arquivadas.'
                  : 'Arquivar este conjunto? O conteúdo é preservado.'}
              </span>
              <button
                type="button"
                className="m-btn primary"
                disabled={busy}
                onClick={() => void (pendingConfirm === 'publish' ? publish() : archive())}
              >
                {pendingConfirm === 'publish' ? 'Confirmar publicação' : 'Confirmar arquivamento'}
              </button>
              <button type="button" className="m-btn" disabled={busy} onClick={() => setPendingConfirm(null)}>
                Cancelar
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function GroupForm({
  residual,
  busy,
  onAdd,
}: {
  residual: EqComponent[];
  busy: boolean;
  onAdd: (g: GroupDecision) => void;
}) {
  const [sourceCode, setSourceCode] = useState('');
  const [groupKind, setGroupKind] = useState<GroupDecision['groupKind']>('optativas');
  const [fundamento, setFundamento] = useState('');
  if (!residual.length) return null;
  return (
    <div style={{ marginTop: 14 }}>
      <strong>Residual para grupo de CH:</strong>{' '}
      <select aria-label="Origem residual" value={sourceCode} onChange={e => setSourceCode(e.target.value)}>
        <option value="">Selecione a origem sem destino</option>
        {residual.map(s => <option key={s.code} value={s.code}>{s.name} ({s.hoursTotal}h)</option>)}
      </select>{' '}
      <select aria-label="Grupo de destino" value={groupKind}
        onChange={e => setGroupKind(e.target.value as GroupDecision['groupKind'])}>
        <option value="optativas">Optativas</option>
        <option value="atividades_complementares">Atividades complementares</option>
        <option value="extensao">Extensão</option>
      </select>{' '}
      <input aria-label="Fundamento do grupo" value={fundamento} placeholder="Fundamento"
        onChange={e => setFundamento(e.target.value)} />{' '}
      <button type="button" className="m-btn" disabled={busy || !sourceCode}
        onClick={() => { onAdd({ sourceCode, groupKind, fundamento: fundamento.trim() }); setSourceCode(''); setFundamento(''); }}>
        Destinar ao grupo
      </button>
    </div>
  );
}
