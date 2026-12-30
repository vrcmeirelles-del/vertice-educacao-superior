// Painel de controle da gestão: o que espera decisão, os indicadores da instituição, a equipe e a trilha
// de acessos. Números vêm das tabelas de origem (vertice_management_overview); fonte ausente aparece como
// "não verificado", nunca como zero.
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import type { Role, Tab } from '@/lib/area';
import AcessosGestao from './AcessosGestao';
import './acessos-gestao.css';

type Visao = {
  pending: { documentsToValidate: number; overdueRequests: number; overdueActions: number; overdueGoals: number; cpaWithoutEvidence: number;
    automationAlerts: number | null; certificatesToIssue: number | null };
  indicators: { courses: { active: number; phasingOut: number }; goals: { active: number; planned: number; done: number };
    actions: { total: number; done: number; running: number }; documentCoverage: { section: string; applicable: number; validated: number }[] };
  generatedAt: string;
};
const SECOES: Record<string, string> = { instrumento: 'Reconhecimento de curso (2017)', recredenciamento_2017: 'Recredenciamento (2017)',
  novo_instrumento_2026_curso: 'Novo Instrumento 2026 · curso', novo_instrumento_2026_institucional: 'Novo Instrumento 2026 · instituição' };
const PENDENCIAS: { key: keyof Visao['pending']; label: string; ajuda: string; tab: Tab }[] = [
  { key: 'documentsToValidate', label: 'Documentos aguardando validação', ajuda: 'Solicitações com arquivo enviado e ainda nenhum validado.', tab: 'repositorio' },
  { key: 'overdueRequests', label: 'Solicitações de documento vencidas', ajuda: 'Prazo passado, sem arquivo enviado nem "não se aplica".', tab: 'repositorio' },
  { key: 'overdueActions', label: 'Ações 5W2H vencidas', ajuda: 'Não iniciadas, em andamento ou bloqueadas com prazo passado.', tab: 'plano' },
  { key: 'overdueGoals', label: 'Metas com prazo vencido', ajuda: 'Metas ativas ou planejadas com data final passada.', tab: 'metas' },
  { key: 'cpaWithoutEvidence', label: 'Ações da CPA sem evidência', ajuda: 'Marcadas como executadas, sem descrição nem link de evidência.', tab: 'cpa-autoavaliacao' },
  { key: 'automationAlerts', label: 'Propostas da Automação 360°', ajuda: 'Aguardando revisão, execução ou verificação na fila operacional.', tab: 'automacao360' },
  { key: 'certificatesToIssue', label: 'Certificados a emitir', ajuda: 'Participantes com carga validada e sem certificado vigente (Extensão e Ensino).', tab: 'atividades-ensino' },
];
const pct = (a: number, b: number) => b ? `${Math.round((a / b) * 100)}%` : '—';

export default function PainelGestao({ institutionId, role, onOpen }: { institutionId: string; role: Role | null; onOpen?: (tab: Tab) => void }) {
  const [aba, setAba] = useState<'visao' | 'equipe' | 'auditoria'>('visao');
  const [visao, setVisao] = useState<Visao | null>(null), [erro, setErro] = useState('');
  const carregar = useCallback(async () => {
    setErro('');
    const r = await supabase.rpc('vertice_management_overview', { p_institution: institutionId });
    if (r.error || !r.data?.pending || !r.data?.indicators) { setVisao(null); setErro(/acesso negado|MFA/.test(r.error?.message ?? '') ? 'Este painel é da gestão da instituição.' : 'Não foi possível consultar o painel agora. Nada é exibido como zero.'); return; }
    setVisao(r.data as Visao);
  }, [institutionId]);
  useEffect(() => { if (aba === 'visao') void carregar(); }, [aba, carregar]);

  return (
    <section className="acg" aria-labelledby="pg-titulo">
      <header><h2 id="pg-titulo">Painel de controle da gestão</h2>
        <p className="acg-nota">O que espera decisão, os indicadores da instituição, quem tem acesso e quem concedeu cada acesso.</p></header>
      <div role="tablist" aria-label="Seções do painel" className="area-tabs">
        {([['visao', 'Visão geral'], ['equipe', 'Equipe e acessos'], ['auditoria', 'Trilha de acessos']] as const).map(([k, l]) =>
          <button key={k} role="tab" aria-selected={aba === k} className={aba === k ? 'active' : ''} onClick={() => setAba(k)}>{l}</button>)}
      </div>
      {aba === 'visao' && <>
        {erro && <p className="acg-erro" role="alert">{erro}</p>}
        {!visao && !erro && <p role="status">Consultando o painel…</p>}
        {visao && <>
          <div className="acg-bloco">
            <h3>Pendências da gestão</h3>
            <div className="acg-cards" role="list" aria-label="Pendências">
              {PENDENCIAS.map((p) => { const v = visao.pending[p.key];
                return <div role="listitem" key={p.key} className={v ? 'acg-atencao' : ''}>
                  <strong>{v === null ? '—' : v}</strong><span>{p.label}</span><small>{v === null ? 'Fonte não disponível nesta instituição.' : p.ajuda}</small>
                  {onOpen && v ? <button type="button" onClick={() => onOpen(p.tab)}>Abrir</button> : null}
                </div>; })}
            </div>
          </div>
          <div className="acg-bloco">
            <h3>Indicadores institucionais</h3>
            <div className="acg-cards" role="list" aria-label="Indicadores">
              <div role="listitem"><strong>{visao.indicators.courses.active}</strong><span>cursos ativos</span><small>{visao.indicators.courses.phasingOut} em extinção</small></div>
              <div role="listitem"><strong>{visao.indicators.goals.active}</strong><span>metas ativas</span><small>{visao.indicators.goals.planned} planejadas · {visao.indicators.goals.done} concluídas</small></div>
              <div role="listitem"><strong>{pct(visao.indicators.actions.done, visao.indicators.actions.total)}</strong><span>ações 5W2H concluídas</span><small>{visao.indicators.actions.done} de {visao.indicators.actions.total} · {visao.indicators.actions.running} em andamento</small></div>
            </div>
            <h4>Cobertura documental dos instrumentos</h4>
            {visao.indicators.documentCoverage.length === 0 ? <p>Nenhuma solicitação de documento de instrumento cadastrada.</p> :
            <table><caption>Solicitações aplicáveis com pelo menos um documento validado pela gestão. Enviado sem validação não conta.</caption>
              <thead><tr><th scope="col">Instrumento</th><th scope="col">Aplicáveis</th><th scope="col">Validadas</th><th scope="col">Cobertura</th></tr></thead>
              <tbody>{visao.indicators.documentCoverage.map((c) => <tr key={c.section}><td>{SECOES[c.section] ?? c.section}</td><td>{c.applicable}</td><td>{c.validated}</td><td>{pct(c.validated, c.applicable)}</td></tr>)}</tbody>
            </table>}
            <p className="acg-nota">Atualizado em {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(new Date(visao.generatedAt))}. Cobertura documental não equivale a conceito do INEP.</p>
          </div>
        </>}
        <AcessosGestao institutionId={institutionId} role={role} secao="resumo" />
      </>}
      {aba === 'equipe' && <AcessosGestao institutionId={institutionId} role={role} secao="equipe" />}
      {aba === 'auditoria' && <AcessosGestao institutionId={institutionId} role={role} secao="auditoria" />}
    </section>
  );
}
