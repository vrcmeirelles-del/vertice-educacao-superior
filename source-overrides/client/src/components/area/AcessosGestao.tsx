// Acessos da instituição: quem está, com que nível, cargo e funções de curso; convites e o que falta para
// cada um virar acesso; regra de MFA da instituição; trilha de quem concedeu, alterou ou retirou.
// A tela não é barreira de segurança: as RPCs conferem papel e escopo (migração 20261230100000).
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { ACOES, CARGOS, ESTADOS, FUNCOES, NIVEIS, mensagemAcesso, parsePainelAcessos, resumoAcessos, rotuloCargo, rotuloNivel,
  type Cargo, type Convite, type Membro, type Nivel, type PainelAcessos } from '@/lib/acessos';
import type { Role } from '@/lib/area';
import PortalInvitations from '../communications/PortalInvitations';
import './acessos-gestao.css';

const quando = (v: string | null) => v ? new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(new Date(v)) : 'Nunca';
const dia = (v: string) => new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeZone: 'America/Sao_Paulo' }).format(new Date(v));
const diasDesde = (v: string) => Math.floor((Date.now() - new Date(v).getTime()) / 864e5);

type Props = { institutionId: string; role: Role | null; secao?: 'tudo' | 'equipe' | 'auditoria' | 'resumo' };

export function RessalvaMfa({ compacta = false }: { compacta?: boolean }) {
  return <p className="acg-ressalva" role="note"><strong>Segurança:</strong> sem o segundo fator, quem descobrir a senha entra com o mesmo acesso da pessoa
    {compacta ? '.' : ' e pode ver dados pessoais de estudantes e docentes, protegidos pela LGPD. Recomendamos ativá-lo, sobretudo para gestores.'}</p>;
}

export default function AcessosGestao({ institutionId, role, secao = 'tudo' }: Props) {
  const [painel, setPainel] = useState<PainelAcessos | null>(null), [erro, setErro] = useState(''), [aviso, setAviso] = useState('');
  const [mfa, setMfa] = useState<boolean | null>(null), [ocupado, setOcupado] = useState(false);
  const [edicao, setEdicao] = useState<Record<string, { role: Nivel; cargo: Cargo | '' }>>({});

  const carregar = useCallback(async () => {
    setErro('');
    const [p, s] = await Promise.all([
      supabase.rpc('vertice_access_panel', { p_institution: institutionId }),
      supabase.rpc('vertice_institution_security_get', { p_institution: institutionId }),
    ]);
    if (p.error) { setPainel(null); setErro(mensagemAcesso(p.error)); return; }
    try { setPainel(parsePainelAcessos(p.data)); } catch { setPainel(null); setErro('A resposta não pôde ser verificada. Nada é exibido como zero.'); }
    if (!s.error && s.data) setMfa(Boolean(s.data.mfaRequired));
  }, [institutionId]);
  useEffect(() => { void carregar(); }, [carregar]);

  async function executar(fn: () => PromiseLike<{ error: { message?: string } | null }>, ok: string) {
    setOcupado(true); setAviso('');
    const r = await fn();
    setOcupado(false);
    if (r.error) { setAviso(mensagemAcesso(r.error)); return; }
    setAviso(ok); setEdicao({}); void carregar();
  }
  const valor = (k: string, role: Nivel, cargo: Cargo | null) => edicao[k] ?? { role, cargo: cargo ?? '' };
  const editar = (k: string, v: { role: Nivel; cargo: Cargo | '' }) => setEdicao((e) => ({ ...e, [k]: v }));
  const niveisPermitidos = (atual: Nivel): Nivel[] => painel?.canInviteGestor ? ['gestor', 'equipe', 'leitor'] : atual === 'gestor' ? ['gestor'] : ['equipe', 'leitor'];

  const salvarMembro = (m: Membro) => { const v = valor(m.userId, m.role, m.cargo);
    return executar(() => supabase.rpc('vertice_member_update', { p_institution: institutionId, p_user: m.userId, p_role: v.role, p_cargo: v.cargo || null }), `Acesso de ${m.email} atualizado.`); };
  const retirar = (m: Membro) => { if (!window.confirm(`Retirar o acesso de ${m.email}? As funções de curso dessa pessoa também serão retiradas.`)) return;
    return executar(() => supabase.rpc('vertice_member_remove', { p_institution: institutionId, p_user: m.userId }), `Acesso de ${m.email} retirado.`); };
  const salvarConvite = (c: Convite) => { const v = valor(c.id, c.role, c.cargo);
    return executar(() => supabase.rpc('vertice_invite_update', { p_invite: c.id, p_role: v.role, p_cargo: v.cargo || null }), `Convite de ${c.email} atualizado.`); };
  const cancelar = (c: Convite) => { if (!window.confirm(`Cancelar o convite de ${c.email}?`)) return;
    return executar(async () => supabase.from('vertice_invites').delete().eq('id', c.id), `Convite de ${c.email} cancelado.`); };
  const copiar = (c: Convite) => { void navigator.clipboard?.writeText(`${window.location.origin}/entrar?convite=${c.id}`).then(() => setAviso(`Link copiado para ${c.email}.`), () => setAviso('Não foi possível copiar o link.')); };
  const regraMfa = (exigir: boolean) => {
    if (!exigir && !window.confirm('Dispensar o segundo fator da equipe? Gestores, equipe e leitores poderão entrar só com senha, com menor proteção para os dados da instituição.')) return;
    return executar(() => supabase.rpc('vertice_institution_set_mfa', { p_institution: institutionId, p_required: exigir }), exigir ? 'MFA passa a ser obrigatório para a equipe desta instituição.' : 'MFA passa a ser opcional nesta instituição.');
  };

  if (erro) return <p className="acg-erro" role="alert">{erro}</p>;
  if (!painel) return <p role="status">Carregando acessos…</p>;
  const r = resumoAcessos(painel);
  const seletorCargo = (k: string, v: { role: Nivel; cargo: Cargo | '' }, rotulo: string, desabilitado: boolean) => (
    <select aria-label={`Cargo de ${rotulo}`} value={v.cargo} disabled={desabilitado || ocupado} onChange={(e) => editar(k, { ...v, cargo: e.target.value as Cargo | '' })}>
      <option value="">Sem cargo informado</option>{Object.entries(CARGOS).map(([c, l]) => <option key={c} value={c}>{l}</option>)}</select>);
  const seletorNivel = (k: string, atual: Nivel, v: { role: Nivel; cargo: Cargo | '' }, rotulo: string, desabilitado: boolean) => (
    <select aria-label={`Nível de ${rotulo}`} value={v.role} disabled={desabilitado || ocupado} onChange={(e) => editar(k, { ...v, role: e.target.value as Nivel })}>
      {niveisPermitidos(atual).map((n) => <option key={n} value={n}>{NIVEIS[n].label}</option>)}</select>);

  return (
    <section className="acg" aria-label="Acessos da instituição">
      {secao !== 'auditoria' && <>
        <div className="acg-cards" role="list" aria-label="Resumo de acessos">
          <div role="listitem"><strong>{r.total}</strong><span>pessoas com acesso</span><small>{r.porNivel.gestor} gestor(es) · {r.porNivel.equipe} equipe · {r.porNivel.leitor} leitura</small></div>
          <div role="listitem" className={r.convites ? 'acg-atencao' : ''}><strong>{r.convites}</strong><span>convites pendentes</span><small>{r.porEstado.sem_conta} sem conta · {r.porEstado.email_nao_confirmado} sem confirmar e-mail · {r.porEstado.sem_mfa + r.porEstado.pronto} aguardando login</small></div>
          <div role="listitem" className={r.semMfa ? 'acg-atencao' : ''}><strong>{r.semMfa}</strong><span>sem segundo fator</span><small>{mfa ? 'MFA obrigatório nesta IES' : 'MFA opcional nesta IES'}</small></div>
          <div role="listitem"><strong>{r.nuncaEntrou}</strong><span>nunca entraram</span><small>{r.semCargo} sem cargo informado</small></div>
        </div>

        <div className="acg-bloco">
          <h3>Segundo fator (MFA)</h3>
          <p>{mfa ? 'Obrigatório: ninguém da equipe vê dados da instituição sem o segundo fator.' : 'Opcional: a equipe pode entrar só com senha. O Master da Vértice sempre usa o segundo fator.'}</p>
          {!mfa && <RessalvaMfa />}
          {(role === 'master' || role === 'gestor') && mfa !== null && <button type="button" disabled={ocupado} onClick={() => regraMfa(!mfa)}>{mfa ? 'Tornar o MFA opcional' : 'Exigir MFA da equipe'}</button>}
        </div>

        {secao !== 'resumo' && <>
        <div className="acg-bloco">
          <h3>Convidar pessoa</h3>
          <p className="acg-nota">O convite chega por e-mail. Depois de enviado, defina o cargo na lista de convites abaixo; ele acompanha a pessoa quando ela entrar.</p>
          <PortalInvitations institutionId={institutionId} role={role} teamEntry onSent={() => void carregar()} />
        </div>

        <div className="acg-bloco">
          <h3>Pessoas com acesso ({painel.members.length})</h3>
          <dl className="acg-niveis">{(Object.keys(NIVEIS) as Nivel[]).map((n) => <div key={n}><dt>{NIVEIS[n].label}</dt><dd>{NIVEIS[n].descricao}</dd></div>)}</dl>
          <p className="acg-nota">O cargo identifica a pessoa na instituição e não concede permissão; quem decide o que ela pode fazer é o nível. Coordenação e NDE são atribuídos por curso, logo abaixo.</p>
          <div className="acg-rolagem" tabIndex={0} role="region" aria-label="Pessoas com acesso">
            <table><caption>Nível, cargo, funções de curso, segundo fator e último acesso de cada pessoa.</caption>
              <thead><tr><th scope="col">Pessoa</th><th scope="col">Nível</th><th scope="col">Cargo</th><th scope="col">Funções de curso</th><th scope="col">MFA</th><th scope="col">Último acesso</th><th scope="col">Ações</th></tr></thead>
              <tbody>{painel.members.map((m) => { const v = valor(m.userId, m.role, m.cargo); const mudou = v.role !== m.role || (v.cargo || null) !== m.cargo;
                return <tr key={m.userId}>
                  <td>{m.email}<br /><small>desde {dia(m.since)}</small></td>
                  <td>{m.manageable ? seletorNivel(m.userId, m.role, v, m.email, false) : NIVEIS[m.role].label}</td>
                  <td>{m.manageable ? seletorCargo(m.userId, v, m.email, false) : rotuloCargo(m.cargo)}</td>
                  <td>{m.functions.length ? m.functions.map((f) => `${FUNCOES[f.role]} · ${f.course}`).join('; ') : '—'}</td>
                  <td>{m.mfa ? <span className="acg-ok">Ativo</span> : <span className="acg-alerta" title="Sem segundo fator: a conta fica protegida só pela senha.">Sem MFA</span>}</td>
                  <td>{quando(m.lastSignIn)}</td>
                  <td>{m.manageable && <>
                    <button type="button" disabled={!mudou || ocupado} onClick={() => salvarMembro(m)}>Salvar</button>
                    <button type="button" className="acg-perigo" disabled={ocupado} onClick={() => retirar(m)}>Retirar acesso</button></>}
                    {!m.manageable && <small>Só o Master altera</small>}</td>
                </tr>; })}</tbody>
            </table>
          </div>
        </div>

        <div className="acg-bloco">
          <h3>Convites pendentes ({painel.invites.length})</h3>
          {painel.invites.length === 0 ? <p>Nenhum convite pendente.</p> :
          <div className="acg-rolagem" tabIndex={0} role="region" aria-label="Convites pendentes">
            <table><caption>O que falta para cada convite virar acesso.</caption>
              <thead><tr><th scope="col">Convidado</th><th scope="col">Nível</th><th scope="col">Cargo</th><th scope="col">Situação</th><th scope="col">Ações</th></tr></thead>
              <tbody>{painel.invites.map((c) => { const v = valor(c.id, c.role, c.cargo); const mudou = v.role !== c.role || (v.cargo || null) !== c.cargo;
                return <tr key={c.id}>
                  <td>{c.email}<br /><small>convidado em {dia(c.createdAt)} · há {diasDesde(c.createdAt)} dia(s)</small></td>
                  <td>{c.manageable ? seletorNivel(c.id, c.role, v, c.email, false) : NIVEIS[c.role].label}</td>
                  <td>{c.manageable ? seletorCargo(c.id, v, c.email, false) : rotuloCargo(c.cargo)}</td>
                  <td><strong>{ESTADOS[c.state].label}</strong><br /><small>{ESTADOS[c.state].acao}</small></td>
                  <td>{c.manageable && <>
                    <button type="button" disabled={!mudou || ocupado} onClick={() => salvarConvite(c)}>Salvar</button>
                    <button type="button" disabled={ocupado} onClick={() => copiar(c)}>Copiar link</button>
                    <button type="button" className="acg-perigo" disabled={ocupado} onClick={() => cancelar(c)}>Cancelar</button></>}</td>
                </tr>; })}</tbody>
            </table>
          </div>}
        </div>
        </>}
      </>}

      {(secao === 'tudo' || secao === 'auditoria') && <div className="acg-bloco">
        <h3>Trilha de acessos</h3>
        {painel.audit.length === 0 ? <p>Nenhuma concessão, alteração ou retirada registrada desde a ativação da trilha.</p> :
        <ol className="acg-trilha">{painel.audit.map((a, i) => <li key={i}>
          <time>{quando(a.at)}</time> · <strong>{a.entity === 'seguranca' ? 'Regra de MFA' : ACOES[a.action] ?? a.action}</strong>
          {a.target && <> · {a.target}</>}
          {a.entity === 'funcao_curso' ? <> · {FUNCOES[(a.roleAfter ?? a.roleBefore) as 'coordenador' | 'nde'] ?? ''}{a.course && ` em ${a.course}`}</>
            : (a.roleBefore !== a.roleAfter || a.cargoBefore !== a.cargoAfter) && <> · {[a.roleBefore !== a.roleAfter && `${rotuloNivel(a.roleBefore)} → ${rotuloNivel(a.roleAfter)}`,
              a.cargoBefore !== a.cargoAfter && `${rotuloCargo(a.cargoBefore)} → ${rotuloCargo(a.cargoAfter)}`].filter(Boolean).join('; ')}</>}
          <small> · por {a.actor ?? 'sistema'}</small></li>)}</ol>}
      </div>}
      {aviso && <p className="acg-aviso" role="status">{aviso}</p>}
    </section>
  );
}
