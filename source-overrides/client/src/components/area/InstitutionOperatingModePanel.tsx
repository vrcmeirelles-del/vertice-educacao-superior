import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { supabase } from '@/lib/supabase';
import {
  MODE_LABEL, MODE_SHORT, evidenceHint, sourceLabel, validateDraft,
  type OperatingModeDraft, type OperatingModeState, type SourceSystem,
} from '@/lib/operating-mode';

type Inst = { id: string; name: string; acronym: string | null; tier: string };
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : '');

export default function InstitutionOperatingModePanel({ institutions }: { institutions: Inst[] }) {
  const [states, setStates] = useState<Record<string, OperatingModeState>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<OperatingModeDraft>({ mode: 'apoio', source: '', label: '', note: '' });
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    const next: Record<string, OperatingModeState> = {}; const errs: Record<string, string> = {};
    await Promise.all(institutions.map(async (i) => {
      const { data, error } = await supabase.rpc('vertice_institution_operating_mode_get', { p_institution: i.id });
      if (error || !data) errs[i.id] = 'Não foi possível ler o modo de operação.'; else next[i.id] = data as OperatingModeState;
    }));
    setStates(next); setErrors(errs);
  }, [institutions]);
  useEffect(() => { void load(); }, [load]);

  function open(i: Inst) {
    const s = states[i.id];
    setEditing(i.id); setFormError(''); setNotice('');
    setDraft({ mode: s?.operatingMode ?? 'apoio', source: s?.sourceSystem ?? '', label: s?.sourceSystemLabel ?? '', note: '' });
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const invalid = validateDraft(draft);
    if (invalid) { setFormError(invalid); return; }
    setBusy(true); setFormError('');
    const { data, error } = await supabase.rpc('vertice_institution_operating_mode_set', {
      p_institution: editing, p_mode: draft.mode, p_source_system: draft.source || null,
      p_source_system_label: draft.source === 'outro' ? draft.label.trim() : null, p_note: draft.note.trim(),
    });
    setBusy(false);
    if (error) { setFormError(error.message || 'Não foi possível registrar a decisão.'); return; }
    setStates((p) => ({ ...p, [editing]: data as OperatingModeState }));
    setNotice('Decisão registrada no histórico.'); setEditing(null);
  }

  if (!institutions.length) return null;
  return (
    <section className="master-invites" aria-labelledby="operating-mode-title">
      <div className="master-invites-head">
        <div>
          <h3 id="operating-mode-title">Modo de operação das instituições</h3>
          <p>A IES decide: Vértice como sistema oficial ou como apoio ao sistema acadêmico dela. O Sapiens cruza os dados nos dois modos.
            Cada mudança exige justificativa e fica no histórico.</p>
        </div>
      </div>
      {notice && <p role="status" style={{ color: '#166534', fontSize: 13 }}>{notice}</p>}
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead><tr style={{ textAlign: 'left', color: '#475569' }}><th>Instituição</th><th>Modo</th><th>Sistema de origem</th><th>Decisão</th><th /></tr></thead>
        <tbody>
          {institutions.map((i) => {
            const s = states[i.id]; const hint = s ? evidenceHint(s) : null;
            return (
              <tr key={i.id} style={{ borderTop: '1px solid #e5e7eb', verticalAlign: 'top' }}>
                <td style={{ padding: '8px 4px' }}><strong>{i.acronym || i.name}</strong>{i.tier === 'escolas' ? ' · Escola' : ''}</td>
                {errors[i.id] ? <td colSpan={4} role="alert" style={{ color: '#991b1b' }}>{errors[i.id]}</td> : !s ? <td colSpan={4}>Carregando…</td> : (<>
                  <td style={{ padding: '8px 4px' }}>{MODE_SHORT[s.operatingMode]}</td>
                  <td style={{ padding: '8px 4px' }}>{sourceLabel(s.sourceSystem, s.sourceSystemLabel)}
                    {hint && <div style={{ fontSize: 12, color: s.sourceSystem === 'eorbit' ? '#475569' : '#92400e' }}>{hint}</div>}</td>
                  <td style={{ padding: '8px 4px' }}>{s.decided ? `Registrada em ${fmt(s.updatedAt)}` : 'Sem decisão registrada (apoio por padrão)'}</td>
                  <td style={{ padding: '8px 4px' }}>{s.canEdit && <button type="button" onClick={() => open(i)}>Definir</button>}</td>
                </>)}
              </tr>
            );
          })}
        </tbody>
      </table>
      {editing && (
        <form onSubmit={save} aria-label="Definir modo de operação" style={{ display: 'grid', gap: 10, marginTop: 14, padding: 14, border: '1px solid #bfdbfe', borderRadius: 8, background: '#f8fafc' }}>
          <strong>{institutions.find((i) => i.id === editing)?.name}</strong>
          <fieldset style={{ border: 0, padding: 0, display: 'grid', gap: 4 }}>
            <legend style={{ fontWeight: 600, fontSize: 13 }}>Modo</legend>
            {(['apoio', 'oficial'] as const).map((m) => (
              <label key={m} style={{ fontSize: 13 }}><input type="radio" name="mode" value={m} checked={draft.mode === m}
                onChange={() => setDraft((d) => ({ ...d, mode: m }))} /> {MODE_LABEL[m]}</label>
            ))}
          </fieldset>
          <label style={{ fontSize: 13, fontWeight: 600 }}>Sistema acadêmico de origem
            <select name="source" value={draft.source} onChange={(e) => setDraft((d) => ({ ...d, source: e.target.value as SourceSystem | '' }))} style={{ display: 'block', marginTop: 4 }}>
              <option value="">{draft.mode === 'oficial' ? 'Nenhum (a Vértice é a origem)' : 'Selecione'}</option>
              <option value="eorbit">e-ORBIT</option>
              <option value="outro">Outro sistema</option>
            </select>
          </label>
          {draft.source === 'outro' && (
            <label style={{ fontSize: 13, fontWeight: 600 }}>Nome do sistema
              <input name="label" value={draft.label} maxLength={80} onChange={(e) => setDraft((d) => ({ ...d, label: e.target.value }))} style={{ display: 'block', marginTop: 4 }} />
            </label>
          )}
          {draft.mode === 'oficial' && <p style={{ fontSize: 12, color: '#92400e', margin: 0 }}>
            As telas de lançamento do modo oficial (diário, notas, frequência, secretaria) entram por etapas. Registrar o modo agora não apaga dados importados.</p>}
          <label style={{ fontSize: 13, fontWeight: 600 }}>Justificativa da decisão
            <textarea name="note" value={draft.note} maxLength={500} rows={2} onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))}
              placeholder="Ex.: Contrato 2027 — a IES mantém o e-ORBIT como sistema oficial." style={{ display: 'block', width: '100%', marginTop: 4 }} />
          </label>
          {formError && <p role="alert" style={{ color: '#991b1b', fontSize: 13, margin: 0 }}>{formError}</p>}
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" disabled={busy}>{busy ? 'Registrando…' : 'Registrar decisão'}</button>
            <button type="button" onClick={() => setEditing(null)}>Cancelar</button>
          </div>
          {!!states[editing]?.history.length && (
            <details><summary style={{ fontSize: 13 }}>Histórico ({states[editing].history.length})</summary>
              <ul style={{ fontSize: 12, paddingLeft: 18 }}>
                {states[editing].history.map((h, n) => (
                  <li key={n}>{fmt(h.changedAt)}: {MODE_SHORT[h.operatingMode]} · {sourceLabel(h.sourceSystem, h.sourceSystemLabel)} — {h.note}</li>
                ))}
              </ul>
            </details>
          )}
        </form>
      )}
    </section>
  );
}
