import {useMemo, useRef, useState} from 'react';
import {readSheet} from 'read-excel-file/browser';
import {parseEscolaQuestionRows} from './question-spreadsheet';
import {buildEscolaQuestionTemplate, parseEscolaHeaderRows, type EscolaHeaderValues} from './question-template';
import type {EscolaQuestion} from './question';

type Props = {
  disciplineId: string;
  /** Dados do cabeçalho na tela: vão preenchidos no modelo. */
  header: EscolaHeaderValues;
  onImport: (questions: EscolaQuestion[], header: EscolaHeaderValues) => void;
};

/** Importação de questões pela planilha-modelo escolar (etapa/habilidade BNCC). */
export default function EscolaSpreadsheetImport({disciplineId, header, onImport}: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [sheet, setSheet] = useState<{rows: unknown[][]; header: EscolaHeaderValues} | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const pending = useMemo(() => {
    if (!sheet) return null;
    try {
      const discipline = disciplineId.trim() || sheet.header['Disciplina'] || '';
      return parseEscolaQuestionRows(sheet.rows, discipline);
    } catch (error) {
      return {questions: [] as EscolaQuestion[], warnings: [] as string[], errors: [
        error instanceof Error ? error.message : 'Não foi possível ler a aba Questões.']};
    }
  }, [sheet, disciplineId]);
  const download = () => {
    const bytes = buildEscolaQuestionTemplate({header});
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
    const a = document.createElement('a'); a.href = url;
    a.download = `modelo-questoes-avalia-escolar${header['Disciplina'] ? '-' + header['Disciplina'].normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase() : ''}.xlsx`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const open = async (file: File) => {
    setSheet(null);
    setMessage('');
    if (!/\.xlsx$/i.test(file.name) || file.size > 5 * 1024 * 1024) {
      setMessage('Selecione uma planilha .xlsx de até 5 MB.');
      return;
    }
    setBusy(true);
    try {
      const rows = await readSheet(file, 'Questões');
      let sheetHeader: EscolaHeaderValues = {};
      try { sheetHeader = parseEscolaHeaderRows(await readSheet(file, 'Cabeçalho')); } catch { /* planilhas sem a aba Cabeçalho */ }
      setSheet({rows, header: sheetHeader});
    } catch {
      setMessage('Não foi possível abrir a aba Questões. Confira se o arquivo .xlsx abre no Excel e contém essa aba.');
    } finally { setBusy(false); }
  };
  return <>
    <button type="button" onClick={download}>Baixar modelo da planilha</button>
    <button type="button" onClick={() => input.current?.click()} disabled={busy}>
      {busy ? 'Lendo planilha…' : 'Importar questões do Excel'}
    </button>
    <input hidden ref={input} type="file" accept=".xlsx" aria-label="Planilha de questões"
      onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void open(file);
      }} />
    {message && <p role="status" style={{flexBasis: '100%'}}>{message}</p>}
    {pending && sheet && <div style={{flexBasis: '100%', minWidth: 0, padding: 12, background: '#eff5fc', borderRadius: 8}}>
      <strong>{pending.questions.length} questão(ões) pronta(s) para acrescentar</strong>
      {Object.keys(sheet.header).length > 0 && <p style={{margin: '6px 0'}}>Cabeçalho da planilha: {Object.entries(sheet.header).map(([k, v]) => `${k}: ${v}`).join(' · ')}</p>}
      {pending.errors.length > 0 && <div role="alert">
        <p>Confira os itens abaixo antes de acrescentar questões ao caderno.</p>
        <ul>{pending.errors.map((error, i) => <li key={i}>{error}</li>)}</ul>
      </div>}
      {pending.warnings.length > 0 && <ul>{pending.warnings.map((warning, i) => <li key={i}>{warning}</li>)}</ul>}
      {pending.questions.length > 0 && <ol style={{maxHeight: 200, overflow: 'auto', overflowWrap: 'anywhere'}}>
        {pending.questions.map(q => <li key={q.id}>{q.kind === 'objetiva' ? 'Objetiva' : 'Discursiva'} · {q.points} ponto(s) · {q.statement}</li>)}
      </ol>}
      <button type="button" disabled={pending.errors.length > 0 || !pending.questions.length} onClick={() => {
        onImport(pending.questions, sheet.header);
        setMessage(`${pending.questions.length} questão(ões) acrescentada(s) ao caderno.`);
        setSheet(null);
      }}>Acrescentar ao caderno</button>{' '}
      <button type="button" onClick={() => setSheet(null)}>Cancelar importação</button>
    </div>}
  </>;
}
