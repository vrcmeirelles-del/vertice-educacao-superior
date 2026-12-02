/**
 * Radar Regulatório — normas, decisões e prazos da regulação da educação superior e da educação básica.
 * Base comum a todas as instituições (tabela vertice_regulatory_radar); leitura para usuários autenticados,
 * inclusão pelo Master. Atualizada a partir do Diário de Classe e da busca semanal.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import './radar-regulatorio.css';

type RadarItem = {
  id: string; published_on: string; kind: 'norma' | 'decisao' | 'prazo' | 'artigo'; level: 'superior' | 'basica' | 'ambos';
  issuer: string; title: string; summary: string; impact: string | null; modules: string[]; tags: string[];
  source_url: string | null; source_name: string | null; deadline_start: string | null; deadline_end: string | null;
  relevance: number; origin: string; verified: boolean;
};

const KIND: Record<RadarItem['kind'], { label: string; color: string; icon: string }> = {
  norma: { label: 'Norma', color: '#6366f1', icon: '📜' },
  decisao: { label: 'Decisão', color: '#ec4899', icon: '⚖️' },
  prazo: { label: 'Prazo', color: '#f59e0b', icon: '⏰' },
  artigo: { label: 'Análise', color: '#0ea5e9', icon: '📰' },
};
const LEVEL: Record<RadarItem['level'], string> = { superior: 'Educação superior', basica: 'Educação básica', ambos: 'Superior e básica' };
const ORIGIN: Record<string, string> = { diario_de_classe: 'Diário de Classe', busca_semanal: 'Busca semanal', manual: 'Inclusão manual' };
const MODULE_LABEL: Record<string, string> = {
  enade: 'ENADE', avaliacao: 'Avaliação', regulacao: 'Regulação', ead: 'EaD', direito: 'Direito', 'pos-graduacao': 'Pós-graduação',
  pesquisa: 'Pesquisa', secretaria: 'Secretaria', juridico: 'Jurídico', financeiro: 'Financeiro', 'educacao-basica': 'Educação básica',
};
const fmt = (d: string | null) => d ? new Date(`${d}T12:00:00`).toLocaleDateString('pt-BR') : '';
const today = () => new Date().toISOString().slice(0, 10);

function deadlineState(item: RadarItem) {
  if (!item.deadline_end) return null;
  const t = today();
  if (item.deadline_end < t) return { label: 'Prazo encerrado', tone: 'past' };
  if (item.deadline_start && item.deadline_start > t) return { label: `Abre em ${fmt(item.deadline_start)}`, tone: 'soon' };
  const days = Math.ceil((new Date(`${item.deadline_end}T23:59:59`).getTime() - Date.now()) / 86400000);
  return { label: days <= 0 ? 'Último dia' : `Aberto · faltam ${days} dia${days === 1 ? '' : 's'}`, tone: days <= 3 ? 'urgent' : 'open' };
}

export default function RadarRegulatorio() {
  const [items, setItems] = useState<RadarItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [level, setLevel] = useState('todos');
  const [kind, setKind] = useState('todos');
  const [issuer, setIssuer] = useState('todos');
  const [period, setPeriod] = useState('90');

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error: e } = await supabase.from('vertice_regulatory_radar').select('*')
      .order('published_on', { ascending: false }).order('relevance', { ascending: false }).limit(500);
    setError(e ? e.message : '');
    setItems((data || []) as RadarItem[]);
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const issuers = useMemo(() => [...new Set(items.map(i => i.issuer))].sort(), [items]);
  const needle = query.trim().toLocaleLowerCase('pt-BR');
  const since = period === 'todos' ? '' : new Date(Date.now() - Number(period) * 86400000).toISOString().slice(0, 10);
  const visible = items.filter(i =>
    (level === 'todos' || i.level === level || i.level === 'ambos') &&
    (kind === 'todos' || i.kind === kind) &&
    (issuer === 'todos' || i.issuer === issuer) &&
    (!since || i.published_on >= since) &&
    (!needle || [i.title, i.summary, i.impact, i.issuer, ...i.tags].some(v => v?.toLocaleLowerCase('pt-BR').includes(needle))));
  const deadlines = items.filter(i => { const s = deadlineState(i); return s && s.tone !== 'past'; })
    .sort((a, b) => (a.deadline_end || '').localeCompare(b.deadline_end || ''));
  const lastUpdate = items[0]?.published_on;
  const byDay = visible.reduce<Record<string, RadarItem[]>>((acc, i) => { (acc[i.published_on] ||= []).push(i); return acc; }, {});

  return (
    <section className="rr" aria-labelledby="rr-title">
      <header className="rr-head">
        <div>
          <h3 id="rr-title">🛰️ Radar Regulatório</h3>
          <p>Normas, pareceres, editais e decisões judiciais da educação superior e da educação básica, com prazos e impacto para a instituição.</p>
        </div>
        {lastUpdate && <span className="rr-updated">Última atualização: {fmt(lastUpdate)}</span>}
      </header>

      <div className="rr-kpis">
        <div style={{ background: 'linear-gradient(135deg,#6366f1,#8b5cf6)' }}><span>Normas</span><strong>{items.filter(i => i.kind === 'norma').length}</strong></div>
        <div style={{ background: 'linear-gradient(135deg,#ec4899,#f43f5e)' }}><span>Decisões</span><strong>{items.filter(i => i.kind === 'decisao').length}</strong></div>
        <div style={{ background: 'linear-gradient(135deg,#f59e0b,#f97316)' }}><span>Prazos em curso</span><strong>{deadlines.length}</strong></div>
        <div style={{ background: 'linear-gradient(135deg,#10b981,#0ea5e9)' }}><span>Alta relevância</span><strong>{items.filter(i => i.relevance === 3).length}</strong></div>
      </div>

      {deadlines.length > 0 && (
        <div className="rr-deadlines" role="region" aria-label="Prazos em curso">
          <strong>⏰ Prazos em curso</strong>
          <ul>
            {deadlines.map(i => { const s = deadlineState(i)!; return (
              <li key={i.id} className={`rr-dl ${s.tone}`}>
                <span>{i.title}</span>
                <small>{i.deadline_start ? `${fmt(i.deadline_start)} a ` : 'até '}{fmt(i.deadline_end)}</small>
                <em>{s.label}</em>
              </li>); })}
          </ul>
        </div>
      )}

      <div className="rr-filters">
        <input type="search" placeholder="Buscar por tema, órgão, curso, palavra-chave" value={query} onChange={e => setQuery(e.target.value)} aria-label="Buscar no Radar Regulatório" />
        <select value={level} onChange={e => setLevel(e.target.value)} aria-label="Nível de ensino">
          <option value="todos">Todos os níveis</option><option value="superior">Educação superior</option><option value="basica">Educação básica</option>
        </select>
        <select value={kind} onChange={e => setKind(e.target.value)} aria-label="Tipo">
          <option value="todos">Todos os tipos</option>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <select value={issuer} onChange={e => setIssuer(e.target.value)} aria-label="Órgão">
          <option value="todos">Todos os órgãos</option>{issuers.map(o => <option key={o} value={o}>{o}</option>)}
        </select>
        <select value={period} onChange={e => setPeriod(e.target.value)} aria-label="Período">
          <option value="7">Últimos 7 dias</option><option value="30">Últimos 30 dias</option><option value="90">Últimos 90 dias</option><option value="todos">Todo o acervo</option>
        </select>
      </div>

      {error && <p className="rr-error" role="alert">Não foi possível carregar o radar: {error}</p>}
      {loading ? <p className="rr-muted">Carregando…</p> : visible.length === 0 ? <p className="rr-empty">Nada encontrado com esses filtros.</p> : (
        Object.entries(byDay).map(([day, list]) => (
          <div key={day} className="rr-day">
            <h4>{fmt(day)} <small>{list.length} {list.length > 1 ? 'itens' : 'item'}</small></h4>
            <div className="rr-list">
              {list.map(i => { const k = KIND[i.kind]; const s = deadlineState(i); return (
                <article key={i.id} className="rr-card" style={{ ['--rr-c' as string]: k.color }}>
                  <header>
                    <span className="rr-kind">{k.icon} {k.label}</span>
                    <span className="rr-issuer">{i.issuer}</span>
                    <span className="rr-level">{LEVEL[i.level]}</span>
                    {i.relevance === 3 && <span className="rr-hot">Alta relevância</span>}
                  </header>
                  <h5>{i.title}</h5>
                  <p>{i.summary}</p>
                  {i.impact && <p className="rr-impact"><b>Impacto para a IES:</b> {i.impact}</p>}
                  {s && <p className={`rr-dl-inline ${s.tone}`}>⏰ {i.deadline_start ? `${fmt(i.deadline_start)} a ` : 'até '}{fmt(i.deadline_end)} · {s.label}</p>}
                  <footer>
                    <span className="rr-tags">{i.modules.map(m => <i key={m}>{MODULE_LABEL[m] ?? m}</i>)}</span>
                    <span className="rr-src">
                      {ORIGIN[i.origin] ?? i.origin}{!i.verified && ' · texto oficial não conferido'}
                      {i.source_url && <> · <a href={i.source_url} target="_blank" rel="noopener noreferrer">Ler na fonte{i.source_name ? ` (${i.source_name})` : ''}</a></>}
                    </span>
                  </footer>
                </article>); })}
            </div>
          </div>
        ))
      )}
    </section>
  );
}
