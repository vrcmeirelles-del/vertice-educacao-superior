import { describe, it, expect } from 'vitest';
import { evidenceHint, sourceLabel, validateDraft } from './operating-mode';

describe('modo de operação', () => {
  it('rótulo do sistema de origem sem inventar valor', () => {
    expect(sourceLabel('eorbit', null)).toBe('e-ORBIT');
    expect(sourceLabel('outro', ' Lyceum ')).toBe('Lyceum');
    expect(sourceLabel(null, null)).toBe('Não informado');
  });
  it('evidência só sugere conferir; não decide', () => {
    expect(evidenceHint({ sourceSystem: null, evidence: { eorbitMapped: false, eorbitTranscripts: 0 } })).toBeNull();
    expect(evidenceHint({ sourceSystem: null, evidence: { eorbitMapped: true, eorbitTranscripts: 3235 } })).toMatch(/3\.235 histórico\(s\).*Confira/);
    expect(evidenceHint({ sourceSystem: 'eorbit', evidence: { eorbitMapped: true, eorbitTranscripts: 0 } })).toBe('Confere com vínculo com o e-ORBIT.');
  });
  it('valida como o banco', () => {
    const ok = { mode: 'apoio' as const, source: 'eorbit' as const, label: '', note: 'Decisão da reitoria.' };
    expect(validateDraft(ok)).toBeNull();
    expect(validateDraft({ ...ok, source: '' })).toMatch(/modo apoio/);
    expect(validateDraft({ ...ok, mode: 'oficial', source: '' })).toBeNull();
    expect(validateDraft({ ...ok, source: 'outro', label: 'x' })).toMatch(/nome do sistema/);
    expect(validateDraft({ ...ok, note: 'curta' })).toMatch(/justificativa/);
  });
});
