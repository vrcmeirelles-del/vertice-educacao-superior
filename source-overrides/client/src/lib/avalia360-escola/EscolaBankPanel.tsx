import {useEffect, useState} from 'react';
import {ESCOLA_BANK_STATUS_LABELS, reuseEscolaBankQuestion, type EscolaBankQuestion, type EscolaBankStatus} from './bank';
import {listEscolaBank, saveEscolaBank, setEscolaBankStatus} from './bank-api';
import type {EscolaQuestion} from './question';

const btn = {border: '1px solid #164b92', borderRadius: 9, padding: '9px 13px', cursor: 'pointer', fontWeight: 650, background: '#fff', color: '#164b92'} as const;
const inputStyle = {padding: '9px 11px', border: '1px solid #c8d5e4', borderRadius: 8, minWidth: 0, background: '#fff'} as const;

interface Props {
  institutionId: string; segmentId: string; discipline: string;
  currentQuestion?: EscolaQuestion;
  onReuse: (q: EscolaQuestion, record: EscolaBankQuestion) => void;
}

/**
 * Banco de Questões Escolar: guarda questões para reutilização, com curadoria
 * simples (rascunho → em curadoria → validada) feita pela gestão da escola.
 * Questões com imagem não são arquivadas no banco (mídia privada do caderno).
 */
export default function EscolaBankPanel({institutionId, segmentId, discipline, currentQuestion, onReuse}: Props) {
  const [saved, setSaved] = useState<EscolaBankQuestion[]>([]);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<EscolaBankStatus | ''>('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const scopeReady = Boolean(institutionId && segmentId && discipline.trim());
  useEffect(() => { setSaved([]); setLoaded(false); setNotice(''); }, [institutionId, segmentId, discipline]);
  const search = async () => {
    if (!scopeReady || busy) return;
    setBusy(true); setNotice('');
    try {
      setSaved(await listEscolaBank(institutionId, segmentId, discipline, query, statusFilter));
      setLoaded(true);
    } catch (e) { setNotice(e instanceof Error ? e.message : 'Não foi possível consultar o Banco de Questões.'); }
    finally { setBusy(false); }
  };
  const save = async () => {
    if (!scopeReady || !currentQuestion || busy) return;
    setBusy(true); setNotice('');
    try {
      const record = await saveEscolaBank({institutionId, segmentId, discipline, question: currentQuestion,
        bankId: crypto.randomUUID(), createdAt: new Date().toISOString()});
      setNotice('Questão salva no Banco de Questões da escola como rascunho. Código: ' + record.bankId.slice(0, 8) + '.');
      if (loaded) setSaved(await listEscolaBank(institutionId, segmentId, discipline, query, statusFilter));
    } catch (e) { setNotice(e instanceof Error ? e.message : 'Falha ao salvar questão.'); }
    finally { setBusy(false); }
  };
  const curate = async (record: EscolaBankQuestion, status: EscolaBankStatus) => {
    if (busy || status === record.status) return;
    setBusy(true); setNotice('');
    try {
      const updated = await setEscolaBankStatus({institutionId, segmentId, discipline, bankId: record.bankId, status});
      setSaved(all => all.map(r => r.bankId === updated.bankId ? updated : r));
      setNotice('Curadoria atualizada: questão ' + updated.bankId.slice(0, 8) + ' agora está ' + ESCOLA_BANK_STATUS_LABELS[status] + '.');
    } catch (e) { setNotice(e instanceof Error ? e.message : 'Não foi possível atualizar a curadoria.'); }
    finally { setBusy(false); }
  };
  const reuse = (record: EscolaBankQuestion) => {
    try {
      onReuse(reuseEscolaBankQuestion(record, crypto.randomUUID(), discipline), record);
      setNotice('Cópia incluída na avaliação. O registro original permanece inalterado.');
    } catch (e) { setNotice(e instanceof Error ? e.message : 'Não foi possível reutilizar a questão.'); }
  };
  return <section aria-label="Banco de Questões Escolar" style={{border: '1px solid #bfd3eb', borderRadius: 12, padding: 16, background: '#f5f9ff', marginTop: 14}}>
    <h4 style={{margin: '0 0 5px', fontSize: 17, color: '#164b92'}}>Banco de Questões</h4>
    <p style={{margin: 0, fontSize: 13, color: '#42556c'}}>Guarde questões desta etapa e disciplina para reutilização em avaliações futuras. A curadoria é da direção e da coordenação pedagógica.</p>
    <p style={{fontSize: 12, color: '#795317', margin: '10px 0 0'}}>Questões gravadas no banco da escola, visíveis à gestão autorizada desta etapa e disciplina. Questões com imagem não são arquivadas no banco.</p>
    {!scopeReady && <p role="note" style={{fontSize: 12}}>Selecione etapa e disciplina para usar o Banco de Questões.</p>}
    {notice && <p role="status" style={{padding: '9px 12px', background: '#fff', borderRadius: 8, fontSize: 13}}>{notice}</p>}
    <button type="button" style={{...btn, marginTop: 14, background: '#164b92', color: '#fff', opacity: scopeReady && currentQuestion ? 1 : .55}}
      onClick={() => void save()} disabled={!scopeReady || !currentQuestion || busy}>
      Salvar questão atual no banco
    </button>
    <div style={{marginTop: 14, borderTop: '1px solid #bfd3eb', paddingTop: 14}}>
      <div style={{display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end'}}>
        <label style={{fontSize: 13, fontWeight: 650, flex: '1 1 240px'}}>Pesquisar por enunciado, tema ou habilidade BNCC
          <input type="search" value={query} disabled={!scopeReady}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); void search(); } }}
            placeholder="Ex.: multiplicação, EF05MA01" style={{...inputStyle, display: 'block', width: '100%', marginTop: 6}} />
        </label>
        <label style={{fontSize: 13, fontWeight: 650}}>Situação na curadoria
          <select style={{...inputStyle, display: 'block', marginTop: 6}} value={statusFilter}
            onChange={e => setStatusFilter(e.target.value as EscolaBankStatus | '')} disabled={!scopeReady}>
            <option value="">Todas</option>
            {(Object.keys(ESCOLA_BANK_STATUS_LABELS) as EscolaBankStatus[]).map(s =>
              <option key={s} value={s}>{ESCOLA_BANK_STATUS_LABELS[s]}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => void search()} disabled={!scopeReady || busy} style={btn}>{busy ? 'Consultando…' : 'Buscar questões'}</button>
      </div>
      {loaded && (saved.length === 0
        ? <p role="status" style={{fontSize: 13}}>Nenhuma questão encontrada para esta etapa e disciplina no banco da escola.</p>
        : <div style={{display: 'grid', gap: 9, marginTop: 12}}>
          {saved.map(record => <article key={record.bankId} style={{border: '1px solid #d6e2f1', borderRadius: 9, padding: 12, background: '#fff'}}>
            <strong style={{display: 'block', fontSize: 13}}>{record.question.kind === 'objetiva' ? 'Objetiva' : 'Discursiva'} · {record.question.estimatedDifficulty}/5 · {record.question.points} ponto(s)</strong>
            <p style={{fontSize: 13, whiteSpace: 'pre-wrap', margin: '8px 0'}}>{record.question.statement}</p>
            {record.skill && <p style={{fontSize: 12, margin: '4px 0', color: '#164b92'}}>Habilidade BNCC: {record.skill.code} — {record.skill.title}</p>}
            <small>Versão {record.revision} · {new Date(record.createdAt).toLocaleDateString('pt-BR')} · ID {record.bankId.slice(0, 8)}</small>
            <div style={{display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginTop: 9}}>
              <label style={{fontSize: 12}}>Curadoria
                <select style={{...inputStyle, marginLeft: 6, padding: '6px 8px'}} value={record.status} disabled={busy}
                  onChange={e => void curate(record, e.target.value as EscolaBankStatus)}>
                  {(Object.keys(ESCOLA_BANK_STATUS_LABELS) as EscolaBankStatus[]).map(s =>
                    <option key={s} value={s}>{ESCOLA_BANK_STATUS_LABELS[s]}</option>)}
                </select>
              </label>
              <button type="button" style={{...btn, background: '#164b92', color: '#fff'}} onClick={() => reuse(record)}>Inserir cópia na prova</button>
            </div>
          </article>)}
        </div>)}
    </div>
  </section>;
}
