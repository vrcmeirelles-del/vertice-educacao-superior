import ModuleSourceStatus from '../bi/ModuleSourceStatus';
import { ContextHelp } from '@/components/ContextHelp';
/**
 * VerticeBI.tsx — BI unificado da plataforma Vértice
 * Visão cross-tier: Universidades + Escolas
 *
 * Fonte única com as demais telas: MRR de v_mrr_by_tier (visão financeira,
 * como Master e Financeiro); documentos e achados com a mesma definição das
 * páginas de instituição (exigências do repositório e diagnóstico), via
 * @/lib/platform-kpis. A view legada v_doc_health segue só como fonte do
 * Score IA, a mesma do gerenciador de documentos.
 */
import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { listAllRepository } from '@/lib/repository-data';
import {
  avgTicket,
  institutionDocHealth,
  isActiveContractStatus,
  isTrialContractStatus,
  mrrByTier,
  platformDocTotals,
  type InstitutionDocHealth,
} from '@/lib/platform-kpis';
import type { Row } from '@/lib/area';

interface Props {
  onBack: () => void;
}

interface TierSummary {
  tier: string;
  institutions: number;
  contracts: number;
  mrr: number | null;
  avg_ticket: number | null;
  trials: number;
  modules_active: number;
}

interface Institution {
  id: string;
  name: string;
  tier: string;
  acronym: string | null;
  city: string | null;
  state: string | null;
}

async function listAllDiagnosis(): Promise<Row[]> {
  const all: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('vertice_diagnosis_items')
      .select('id, institution_id, status')
      .order('id')
      .range(from, from + 999);
    if (error) throw error;
    all.push(...((data ?? []) as Row[]));
    if (!data || data.length < 1000) return all;
  }
}

export default function VerticeBI({ onBack }: Props) {
  const [tiers, setTiers] = useState<TierSummary[]>([]);
  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [health, setHealth] = useState<Record<string, InstitutionDocHealth>>({});
  const [scores, setScores] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [error,setError]=useState(''),[updatedAt,setUpdatedAt]=useState(''),[selected,setSelected]=useState(''),[revision,setRevision]=useState(0);

  const load = useCallback(async () => {
    setLoading(true);setError('');
    try{
    const [instRes, contractRes, modulesRes, docRes, mrrRes, requests, files, diagnosis] = await Promise.all([
      supabase.from('vertice_institutions').select('id, name, tier, acronym, city, state').eq('status', 'ativa'),
      supabase.rpc('vertice_platform_bi_contract_counts'),
      supabase.from('vertice_module_activations').select('institution_id, module_code, status'),
      supabase.from('v_doc_health').select('institution_id, avg_compliance_score'),
      supabase.from('v_mrr_by_tier').select('*'),
      listAllRepository('vertice_repository_requests'),
      listAllRepository('vertice_repository_files'),
      listAllDiagnosis(),
    ]);

    for(const r of [instRes,contractRes,modulesRes,docRes,mrrRes])if(r.error)throw r.error;
    const insts = instRes.data || [];
    setInstitutions(insts);

    const contracts: {institution_id:string;status:string;total:number}[] = Array.isArray(contractRes.data)?contractRes.data:[];
    const modules = modulesRes.data || [];
    const mrr = mrrByTier(mrrRes.data);

    // Documentos/achados por instituição, mesma definição da página dela.
    const healthByInstitution: Record<string, InstitutionDocHealth> = {};
    for (const inst of insts) {
      healthByInstitution[inst.id] = institutionDocHealth(inst.id, requests, files, diagnosis);
    }
    setHealth(healthByInstitution);

    const scoreByInstitution: Record<string, number> = {};
    for (const row of docRes.data || []) {
      if (row.avg_compliance_score != null)
        scoreByInstitution[row.institution_id] = Number(row.avg_compliance_score);
    }
    setScores(scoreByInstitution);

    // Agrupar por tier
    const tierMap: Record<string, TierSummary> = {};
    for (const tier of ['superior', 'escolas']) {
      const tierInsts = insts.filter(i => i.tier === tier);
      const tierContracts = contracts.filter(c =>
        tierInsts.some(i => i.id === c.institution_id) && isActiveContractStatus(c.status)
      );
      const tierTrials = contracts.filter(c =>
        tierInsts.some(i => i.id === c.institution_id) && isTrialContractStatus(c.status)
      );
      const tierModules = modules.filter(m =>
        tierInsts.some(i => i.id === m.institution_id) && (m.status === 'ativo' || m.status === 'active')
      );
      const activeContracts = tierContracts.reduce((sum,c)=>sum+Number(c.total||0),0);
      const tierMrr = tier === 'superior' ? mrr.superior : mrr.escolas;

      tierMap[tier] = {
        tier,
        institutions: tierInsts.length,
        contracts: activeContracts,
        mrr: tierMrr,
        avg_ticket: avgTicket(tierMrr, activeContracts),
        trials: tierTrials.reduce((sum,c)=>sum+Number(c.total||0),0),
        modules_active: tierModules.length,
      };
    }
    setTiers(Object.values(tierMap));
    setUpdatedAt(new Date().toISOString());setRevision(n=>n+1);
    }catch(e){setError((e as Error).message||'Falha ao consultar BI Vértice');setTiers([]);setInstitutions([]);setHealth({});setScores({});}
    finally{setLoading(false);}
  }, []);

  useEffect(() => { load(); }, [load]);

  const totalInst = tiers.reduce((s, t) => s + t.institutions, 0);
  const totalContracts = tiers.reduce((s, t) => s + t.contracts, 0);
  const totalModules = tiers.reduce((s, t) => s + t.modules_active, 0);
  const totalMRR = tiers.length&&tiers.every(t=>t.mrr!=null)?tiers.reduce((s,t)=>s+(t.mrr??0),0):null;

  const docTotals = platformDocTotals(
    institutions.map(i => health[i.id]).filter(Boolean),
  );
  const scoreValues = institutions
    .map(i => scores[i.id])
    .filter((value): value is number => value != null);
  const avgCompliance = scoreValues.length > 0
    ? scoreValues.reduce((s, value) => s + value, 0) / scoreValues.length
    : null;

  const KPI = ({ label, value, color, sub }: { label: string; value: string | number; color: string; sub?: string }) => (
    <div style={{
      background: 'var(--bg-card, #fff)', borderRadius: 10, padding: '16px 14px',
      borderLeft: `4px solid ${color}`, boxShadow: '0 1px 4px rgba(0,0,0,.06)',
    }}>
      <div style={{ fontSize: 10, color: '#888', textTransform: 'uppercase', letterSpacing: '.6px', fontWeight: 600 }}>{label}</div>
      <div style={{ fontSize: 26, fontWeight: 800, color, marginTop: 2 }}>{value}</div>
      {sub && <div style={{ fontSize: 11, color: '#999', marginTop: 2 }}>{sub}</div>}
    </div>
  );

  const TierCard = ({ t }: { t: TierSummary }) => (
    <div style={{
      background: 'var(--bg-card, #fff)', borderRadius: 10, padding: 20,
      borderTop: `4px solid ${t.tier === 'superior' ? '#2563eb' : '#7c3aed'}`,
      boxShadow: '0 1px 4px rgba(0,0,0,.06)',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <span style={{ fontSize: 22 }}>{t.tier === 'superior' ? '🏛️' : '🏫'}</span>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
          {t.tier === 'superior' ? 'Educação Superior' : 'Escolas'}
        </h3>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
        <div><div style={{ fontSize: 10, color: '#999', textTransform: 'uppercase' }}>Instituições</div><div style={{ fontSize: 20, fontWeight: 700 }}>{t.institutions}</div></div>
        <div><div style={{ fontSize: 10, color: '#999', textTransform: 'uppercase' }}>Contratos</div><div style={{ fontSize: 20, fontWeight: 700 }}>{t.contracts}</div></div>
        <div><div style={{ fontSize: 10, color: '#999', textTransform: 'uppercase' }}>Trials</div><div style={{ fontSize: 20, fontWeight: 700, color: '#0891b2' }}>{t.trials}</div></div>
        <div><div style={{ fontSize: 10, color: '#999', textTransform: 'uppercase' }}>Módulos ativos</div><div style={{ fontSize: 20, fontWeight: 700 }}>{t.modules_active}</div></div>
        <div><div style={{ fontSize: 10, color: '#999', textTransform: 'uppercase' }}>MRR</div><div style={{ fontSize: 20, fontWeight: 700, color: '#16a34a' }}>{t.mrr==null?'Não calculado':'R$ '+t.mrr.toLocaleString('pt-BR')}</div></div>
        <div><div style={{ fontSize: 10, color: '#999', textTransform: 'uppercase' }}>Ticket médio</div><div style={{ fontSize: 20, fontWeight: 700 }}>{t.avg_ticket==null?'Não calculado':'R$ '+t.avg_ticket.toLocaleString('pt-BR')}</div></div>
      </div>
    </div>
  );

  if (loading) return <div style={{ textAlign: 'center', padding: 60, color: '#999' }}>Carregando BI Vértice...</div>;

  if(error)return <section><p role="alert">Não foi possível consultar o BI: {error}</p><button type="button" className="area-btn secondary" onClick={load}>Tentar novamente</button><button type="button" className="area-btn secondary" onClick={onBack}>Voltar ao painel</button></section>;

  return (
    <div style={{ fontFamily: 'Inter, system-ui, sans-serif', maxWidth: 1100, margin: '0 auto', padding: '24px 16px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24 }}>
        <button onClick={onBack} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 18, color: '#2563eb' }}>←</button>
        <div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800, color: '#1a1a2e' }}>BI Vértice</h1>
          <p style={{ margin: 0, fontSize: 13, color: '#666' }}>Visão unificada da plataforma</p>
        </div>
      </div>

      <div style={{display:'flex',gap:12,alignItems:'center',flexWrap:'wrap',marginBottom:16}}><button type="button" className="area-btn secondary" onClick={load}>Atualizar BI Vértice</button><span>Consulta: {updatedAt?new Date(updatedAt).toLocaleString('pt-BR'):'não concluída'}</span></div>
      {error&&<p role="alert">Não foi possível consultar o BI: {error}</p>}
      <label>Fontes dos módulos por instituição <select aria-label="Instituição das fontes do BI" value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Selecione uma instituição</option>{institutions.map(i=><option key={i.id} value={i.id}>{i.name} · {i.tier==='escolas'?'Escolas':'Ensino Superior'}</option>)}</select></label>
      {selected&&institutions.some(i=>i.id===selected)&&<ModuleSourceStatus institutionId={selected} revision={revision}/>}
      <p style={{fontSize:12,color:'#617383'}}>Os totais incluem ambientes de demonstração cadastrados, identificados pelo nome. MRR vem da visão financeira (a mesma do Master e do Financeiro); documentos são as exigências do repositório (validados/total) e achados os do diagnóstico, como nas páginas das instituições.</p>
      {/* KPIs globais */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, marginBottom: 24 }}>
        <KPI label="Instituições" value={totalInst} color="#333" sub={`${tiers.find(t=>t.tier==='superior')?.institutions||0} IES · ${tiers.find(t=>t.tier==='escolas')?.institutions||0} escolas`} />
        <KPI label="MRR Total" value={totalMRR==null?'Não calculado':`R$ ${totalMRR.toLocaleString('pt-BR')}`} color="#16a34a" />
        <KPI label="Contratos" value={totalContracts} color="#ea580c" />
        <KPI label="Módulos ativos" value={totalModules} color="#2563eb" />
        <KPI label="Documentos" value={docTotals.total} color="#7c3aed" sub={docTotals.total===0?'Sem exigências na fonte':`${docTotals.validated} validados · ${docTotals.late} em atraso`} />
        <KPI label="Score IA médio" value={avgCompliance ? avgCompliance.toFixed(0) : '—'} color={avgCompliance && avgCompliance >= 70 ? '#16a34a' : '#ca8a04'} />
        <KPI label="Achados abertos" value={docTotals.openFindings} color={docTotals.openFindings > 0 ? '#dc2626' : '#16a34a'} />
      </div>

      {/* Cards por tier */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 24 }}>
        {tiers.map(t => <TierCard key={t.tier} t={t} />)}
      </div>

      {/* Todas as instituições */}
      <h3 style={{ margin: '0 0 12px', fontSize: 14, fontWeight: 700, color: '#666' }}>
        Todas as instituições ({institutions.length})
      </h3>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead>
          <tr style={{ borderBottom: '2px solid #eee', textAlign: 'left' }}>
            <th style={{ padding: '8px 6px', fontSize: 11, fontWeight: 600, color: '#666' }}>INSTITUIÇÃO<ContextHelp title="INSTITUIÇÃO" /></th>
            <th style={{ padding: '8px 6px', fontSize: 11, fontWeight: 600, color: '#666' }}>TIPO</th>
            <th style={{ padding: '8px 6px', fontSize: 11, fontWeight: 600, color: '#666' }}>CIDADE/UF</th>
            <th style={{ padding: '8px 6px', fontSize: 11, fontWeight: 600, color: '#666' }}>DOCS VALIDADOS/TOTAL</th>
            <th style={{ padding: '8px 6px', fontSize: 11, fontWeight: 600, color: '#666' }}>SCORE IA</th>
          </tr>
        </thead>
        <tbody>
          {institutions.map(i => {
            const dh = health[i.id];
            const score = scores[i.id];
            return (
              <tr key={i.id} style={{ borderBottom: '1px solid #f0f0f0' }}>
                <td style={{ padding: '8px 6px', fontWeight: 600 }}>
                  {i.tier === 'escolas' ? '🏫' : '🏛️'} {i.acronym || i.name}
                </td>
                <td style={{ padding: '8px 6px' }}>
                  <span style={{
                    padding: '2px 8px', borderRadius: 10, fontSize: 11, fontWeight: 600,
                    background: i.tier === 'superior' ? '#dbeafe' : '#ede9fe',
                    color: i.tier === 'superior' ? '#2563eb' : '#7c3aed',
                  }}>{i.tier === 'superior' ? 'IES' : 'Escola'}</span>
                </td>
                <td style={{ padding: '8px 6px', color: '#666' }}>{i.city}/{i.state}</td>
                <td style={{ padding: '8px 6px' }}>{dh ? `${dh.validated}/${dh.total}` : '0/0'}</td>
                <td style={{ padding: '8px 6px', fontWeight: 700, color: score != null && score >= 70 ? '#16a34a' : score != null ? '#ca8a04' : '#999' }}>
                  {score != null ? score.toFixed(0) : '—'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
