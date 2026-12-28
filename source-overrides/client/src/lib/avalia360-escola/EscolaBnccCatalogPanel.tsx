import {useEffect, useMemo, useState} from 'react';
import {
  BNCC_COMPONENTS, BNCC_STAGE_LABELS, BNCC_YEARS, filterBnccSkills, validateBnccSkill,
  type BnccStage, type EscolaBnccCatalogData, type EscolaBnccReferenceItem, type EscolaBnccSkill,
} from './bncc';
import {
  getEscolaBnccCatalog, importEscolaBnccReference, publishEscolaBnccCatalog,
  saveEscolaBnccCatalog, searchEscolaBnccReference,
} from './bncc-api';

const blue = '#164B92', line = '#DCE7F4';
const btn = (primary: boolean) => ({padding: '9px 14px', borderRadius: 9, border: '1px solid ' + blue,
  background: primary ? blue : '#fff', color: primary ? '#fff' : blue, fontWeight: 700, cursor: 'pointer'} as const);
const inputStyle = {padding: '9px 11px', border: '1px solid #c8d5e4', borderRadius: 8, minWidth: 0, width: '100%', background: '#fff'} as const;
const labelStyle = {display: 'grid', gap: 5, fontWeight: 600, fontSize: 13} as const;
const cardStyle = {background: '#fff', border: '1px solid ' + line, borderRadius: 14, padding: 18, marginBottom: 16} as const;

interface Props { institutionId: string; }

const emptyLocal = (): EscolaBnccSkill => ({
  code: '', title: '', description: '', stage: 'EF', component: 'Matemática', yearLabel: '', origin: 'local',
});

const STATUS_LABELS: Record<string, string> = {draft: 'Rascunho', published: 'Publicado', archived: 'Arquivado'};

/**
 * Catálogo BNCC da escola: habilidades por etapa/componente/ano, de duas
 * origens — a referência nacional do produto (bncc_items, carga oficial do
 * MEC feita pelo produto) e o complemento local da escola. O catálogo é
 * versionado (rascunho → publicado) e é a fonte da escolha de habilidade no
 * editor de questões do Avalia Escolar; sem catálogo publicado, o editor
 * mantém o código livre.
 */
export default function EscolaBnccCatalogPanel({institutionId}: Props) {
  const [data, setData] = useState<EscolaBnccCatalogData | null>(null);
  const [skills, setSkills] = useState<EscolaBnccSkill[]>([]);
  const [referenceNote, setReferenceNote] = useState('');
  const [stageFilter, setStageFilter] = useState<BnccStage | ''>('');
  const [componentFilter, setComponentFilter] = useState('');
  const [yearFilter, setYearFilter] = useState('');
  const [query, setQuery] = useState('');
  const [localForm, setLocalForm] = useState<EscolaBnccSkill>(emptyLocal());
  const [refStage, setRefStage] = useState<BnccStage | ''>('EF');
  const [refComponent, setRefComponent] = useState('');
  const [refQuery, setRefQuery] = useState('');
  const [refItems, setRefItems] = useState<EscolaBnccReferenceItem[] | null>(null);
  const [refTotal, setRefTotal] = useState(0);
  const [selectedRef, setSelectedRef] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const applyData = (d: EscolaBnccCatalogData) => {
    setData(d); setSkills(d.skills); setReferenceNote(d.catalog?.referenceNote ?? '');
  };

  useEffect(() => {
    let active = true;
    void (async () => {
      const r = await getEscolaBnccCatalog(institutionId);
      if (!active) return;
      if (r.ok) applyData(r.value);
      else setError(r.error.message);
    })();
    return () => { active = false; };
  }, [institutionId]);

  const filtered = useMemo(
    () => filterBnccSkills(skills, {stage: stageFilter, component: componentFilter, yearLabel: yearFilter, query}),
    [skills, stageFilter, componentFilter, yearFilter, query]);
  const componentOptions = useMemo(
    () => [...new Set(skills.map(s => s.component))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [skills]);
  const yearOptions = useMemo(
    () => [...new Set(skills.map(s => s.yearLabel).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [skills]);
  const catalogCodes = useMemo(() => new Set(skills.map(s => s.code.toLowerCase())), [skills]);
  const isDraft = data?.catalog?.status === 'draft';

  const save = async () => {
    setBusy(true); setError(''); setNotice('');
    const r = await saveEscolaBnccCatalog(institutionId, skills, referenceNote, isDraft ? data?.catalog?.id : null);
    setBusy(false);
    if (r.ok) { applyData(r.value); setNotice('Rascunho do catálogo salvo (versão ' + (r.value.catalog?.version ?? '') + ').'); }
    else setError(r.error.message);
  };

  const publish = async () => {
    setBusy(true); setError(''); setNotice('');
    const r = await publishEscolaBnccCatalog(institutionId, isDraft ? data?.catalog?.id : null);
    setBusy(false);
    if (r.ok) { applyData(r.value); setNotice('Catálogo publicado (versão ' + (r.value.publishedVersion ?? '') + '). O Avalia Escolar já oferece estas habilidades no editor de questões.'); }
    else setError(r.error.message);
  };

  const addLocal = () => {
    const problem = validateBnccSkill(localForm);
    if (problem) { setError(problem); return; }
    if (catalogCodes.has(localForm.code.trim().toLowerCase())) { setError('Este código já está no catálogo.'); return; }
    setError(''); setSkills([...skills, {...localForm, code: localForm.code.trim(), title: localForm.title.trim()}]);
    setLocalForm(emptyLocal());
    setNotice('Habilidade local adicionada à lista. Salve o rascunho para registrar no servidor.');
  };

  const searchReference = async () => {
    setBusy(true); setError('');
    const r = await searchEscolaBnccReference(institutionId, {stage: refStage, component: refComponent, query: refQuery});
    setBusy(false);
    if (r.ok) { setRefItems(r.value.items); setRefTotal(r.value.total); setSelectedRef(new Set()); }
    else setError(r.error.message);
  };

  const importSelected = async () => {
    if (!selectedRef.size) return;
    setBusy(true); setError(''); setNotice('');
    const r = await importEscolaBnccReference(institutionId, [...selectedRef]);
    setBusy(false);
    if (r.ok) {
      applyData(r.value);
      setNotice('Importação concluída: ' + r.value.imported + ' habilidade(s) nova(s), ' + r.value.skipped + ' já estava(m) no catálogo.');
    } else setError(r.error.message);
  };

  if (!data && !error) return <div style={cardStyle}><p role="status">Carregando o Catálogo BNCC…</p></div>;

  return <div style={cardStyle} aria-label="Catálogo BNCC da escola">
    <h3 style={{marginTop: 0}}>Catálogo BNCC da escola</h3>
    <p style={{fontSize: 13, marginTop: 4}}>
      Habilidades por etapa, componente e ano — da <strong>referência nacional</strong> (carga oficial da BNCC feita
      pelo produto) e do <strong>complemento local</strong> da escola. O catálogo publicado é a fonte da escolha de
      habilidade no editor de questões do Avalia Escolar; sem catálogo publicado, o editor mantém o código livre.
    </p>
    {data?.catalog
      ? <p style={{fontSize: 13}}>Versão {data.catalog.version} · {STATUS_LABELS[data.catalog.status]}
          {data.publishedVersion ? ' · publicada atual: versão ' + data.publishedVersion : ' · nada publicado ainda'}
          {' · ' + skills.length + ' habilidade(s) nesta versão'}</p>
      : <p style={{fontSize: 13}}>Esta escola ainda não tem catálogo. Importe da referência nacional ou cadastre o complemento local e salve o primeiro rascunho.</p>}
    {data && !isDraft && data.catalog?.status === 'published' &&
      <p style={{fontSize: 12, color: '#64748b'}}>Ao salvar ou importar, uma nova versão em rascunho nasce desta publicada — a publicada nunca é editada no lugar.</p>}

    <label style={labelStyle}>Referência do catálogo (BNCC e projeto pedagógico da escola)
      <input style={inputStyle} type="text" value={referenceNote} maxLength={2000}
        placeholder="Ex.: BNCC homologada (MEC, 2018) e projeto pedagógico da escola"
        onChange={e => setReferenceNote(e.target.value)} />
    </label>

    <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,160px),1fr))', gap: 12, marginTop: 14}}>
      <label style={labelStyle}>Etapa
        <select style={inputStyle} value={stageFilter} onChange={e => setStageFilter(e.target.value as BnccStage | '')}>
          <option value="">Todas</option>
          {(Object.keys(BNCC_STAGE_LABELS) as BnccStage[]).map(s => <option key={s} value={s}>{BNCC_STAGE_LABELS[s]}</option>)}
        </select>
      </label>
      <label style={labelStyle}>Componente
        <select style={inputStyle} value={componentFilter} onChange={e => setComponentFilter(e.target.value)}>
          <option value="">Todos</option>
          {componentOptions.map(c => <option key={c} value={c}>{c}</option>)}
        </select>
      </label>
      <label style={labelStyle}>Ano/série
        <select style={inputStyle} value={yearFilter} onChange={e => setYearFilter(e.target.value)}>
          <option value="">Todos</option>
          {yearOptions.map(y => <option key={y} value={y}>{y}</option>)}
        </select>
      </label>
      <label style={labelStyle}>Buscar por código ou texto
        <input style={inputStyle} type="text" value={query} placeholder="Ex.: EF05MA01 ou frações"
          onChange={e => setQuery(e.target.value)} />
      </label>
    </div>

    {filtered.length === 0
      ? <p style={{fontSize: 13, marginTop: 12}}>Nenhuma habilidade neste recorte.</p>
      : <ul style={{listStyle: 'none', padding: 0, margin: '12px 0 0', display: 'grid', gap: 8}}>
          {filtered.map((s, i) => <li key={s.id ?? s.code + '-' + i} style={{border: '1px solid ' + line, borderRadius: 10, padding: 10}}>
            <strong>{s.code}</strong> · {s.title}{' '}
            <span style={{fontSize: 11, fontWeight: 700, color: s.origin === 'nacional' ? '#1C6B3A' : '#8a6d00'}}>
              {s.origin === 'nacional' ? 'NACIONAL' : 'LOCAL'}</span>
            <div style={{fontSize: 12, color: '#475569'}}>{BNCC_STAGE_LABELS[s.stage]} · {s.component}{s.yearLabel ? ' · ' + s.yearLabel : ''}</div>
            {s.description && s.description !== s.title && <div style={{fontSize: 12, marginTop: 4}}>{s.description}</div>}
            <button type="button" style={{...btn(false), padding: '5px 10px', marginTop: 6}} disabled={busy}
              onClick={() => setSkills(skills.filter(x => x !== s))}>Remover da lista</button>
          </li>)}
        </ul>}

    <div style={{display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 14}}>
      <button type="button" style={btn(true)} disabled={busy} onClick={() => void save()}>{busy ? 'Salvando…' : 'Salvar rascunho'}</button>
      <button type="button" style={btn(false)} disabled={busy || !isDraft} onClick={() => void publish()}>Publicar catálogo</button>
    </div>
    {!isDraft && <p style={{fontSize: 12, color: '#64748b', marginTop: 6}}>A publicação parte do rascunho vigente: salve ou importe para criar um.</p>}

    <fieldset style={{border: '1px solid ' + line, borderRadius: 10, padding: 12, marginTop: 16}}>
      <legend style={{fontWeight: 600, fontSize: 13}}>Complemento local — nova habilidade da escola</legend>
      <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,170px),1fr))', gap: 12}}>
        <label style={labelStyle}>Código
          <input style={inputStyle} type="text" value={localForm.code} placeholder="Código próprio da escola"
            onChange={e => setLocalForm({...localForm, code: e.target.value})} />
        </label>
        <label style={labelStyle}>Título
          <input style={inputStyle} type="text" value={localForm.title} placeholder="Título da habilidade"
            onChange={e => setLocalForm({...localForm, title: e.target.value})} />
        </label>
        <label style={labelStyle}>Etapa
          <select style={inputStyle} value={localForm.stage}
            onChange={e => setLocalForm({...localForm, stage: e.target.value as BnccStage, component: BNCC_COMPONENTS[e.target.value as BnccStage][0], yearLabel: ''})}>
            {(Object.keys(BNCC_STAGE_LABELS) as BnccStage[]).map(s => <option key={s} value={s}>{BNCC_STAGE_LABELS[s]}</option>)}
          </select>
        </label>
        <label style={labelStyle}>Componente
          <select style={inputStyle} value={localForm.component} onChange={e => setLocalForm({...localForm, component: e.target.value})}>
            {BNCC_COMPONENTS[localForm.stage].map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label style={labelStyle}>Ano/série
          <select style={inputStyle} value={localForm.yearLabel} onChange={e => setLocalForm({...localForm, yearLabel: e.target.value})}>
            <option value="">—</option>
            {BNCC_YEARS[localForm.stage].map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
      </div>
      <label style={{...labelStyle, marginTop: 10}}>Descrição
        <textarea style={inputStyle} rows={3} value={localForm.description}
          onChange={e => setLocalForm({...localForm, description: e.target.value})} />
      </label>
      <button type="button" style={{...btn(false), marginTop: 10}} disabled={busy} onClick={addLocal}>Adicionar à lista</button>
      <p style={{fontSize: 12, color: '#64748b', marginTop: 8}}>Código que já existe na referência nacional não entra como local: importe-o da referência, para o texto oficial ser o mesmo em todas as escolas.</p>
    </fieldset>

    <fieldset style={{border: '1px solid ' + line, borderRadius: 10, padding: 12, marginTop: 16}}>
      <legend style={{fontWeight: 600, fontSize: 13}}>Referência nacional BNCC (carga do produto)</legend>
      {data && data.referenceCount === 0 &&
        <p style={{fontSize: 13}}>A referência nacional ainda está <strong>vazia</strong>: a carga dos códigos oficiais da BNCC é feita pelo produto a partir do texto oficial do MEC e ainda não foi executada. Enquanto isso, o catálogo funciona com o complemento local da escola.</p>}
      <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,170px),1fr))', gap: 12}}>
        <label style={labelStyle}>Etapa
          <select style={inputStyle} value={refStage} onChange={e => { setRefStage(e.target.value as BnccStage | ''); setRefComponent(''); }}>
            <option value="">Todas</option>
            {(Object.keys(BNCC_STAGE_LABELS) as BnccStage[]).map(s => <option key={s} value={s}>{BNCC_STAGE_LABELS[s]}</option>)}
          </select>
        </label>
        <label style={labelStyle}>Componente
          <select style={inputStyle} value={refComponent} onChange={e => setRefComponent(e.target.value)}>
            <option value="">Todos</option>
            {(refStage ? BNCC_COMPONENTS[refStage] : []).map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label style={labelStyle}>Buscar por código ou texto
          <input style={inputStyle} type="text" value={refQuery} placeholder="Ex.: EF05MA01"
            onChange={e => setRefQuery(e.target.value)} />
        </label>
      </div>
      <button type="button" style={{...btn(false), marginTop: 10}} disabled={busy} onClick={() => void searchReference()}>Consultar a referência</button>
      {refItems !== null && <>
        <p style={{fontSize: 12, marginTop: 10}}>{refItems.length} item(ns) neste recorte · {refTotal} habilidade(s) na referência nacional.</p>
        {refItems.length > 0 && <ul style={{listStyle: 'none', padding: 0, margin: '8px 0 0', display: 'grid', gap: 8}}>
          {refItems.map(item => <li key={item.id} style={{border: '1px solid ' + line, borderRadius: 10, padding: 10}}>
            <label style={{display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer'}}>
              <input type="checkbox" checked={selectedRef.has(item.id)} disabled={catalogCodes.has(item.code.toLowerCase())}
                onChange={e => { const next = new Set(selectedRef); if (e.target.checked) next.add(item.id); else next.delete(item.id); setSelectedRef(next); }} />
              <span><strong>{item.code}</strong> · {item.component}{item.yearLabel ? ' · ' + item.yearLabel : ''}
                <div style={{fontSize: 12, marginTop: 2}}>{item.description}</div>
                {catalogCodes.has(item.code.toLowerCase()) && <div style={{fontSize: 12, color: '#1C6B3A'}}>Já está no catálogo da escola.</div>}
              </span>
            </label>
          </li>)}
        </ul>}
        <button type="button" style={{...btn(true), marginTop: 10}} disabled={busy || !selectedRef.size}
          onClick={() => void importSelected()}>Importar selecionadas para o rascunho</button>
      </>}
    </fieldset>

    {notice && <p role="status" style={{fontSize: 13, marginTop: 12}}>{notice}</p>}
    {error && <p role="alert" style={{fontSize: 13, marginTop: 12, color: '#982F2F'}}>{error}</p>}
  </div>;
}
