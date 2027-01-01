import { HelpLabel } from '@/components/ContextHelp';
import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'wouter';
import { LockKeyhole, ShieldCheck } from 'lucide-react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { hasUnverifiedOnlyTotpFactors, mfaVerifyErrorMessage, selectVerifiedTotpFactorId, MFA_SETUP_REQUIRED_MESSAGE } from '@/lib/mfa';
import ResetPassword from './ResetPassword';

export default function Login({institutionPath, institutionalOnly = false, extensionEntry = false}: {
  institutionPath?: string;
  institutionalOnly?: boolean;
  extensionEntry?: boolean;
} = {}) {
  const destination = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("destino") : null;
  const conviteId = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("convite") : null;
  const dashboard = institutionPath ?? ( destination === "reitor" ? "/reitor/reservado" : destination === "mobile" ? "/mobile" : destination === "integracao" ? "/integracao" : destination === "rede" ? "/rede" : null);
  // Se veio com convite, armazenar para aceitar após login
  useEffect(() => { if (conviteId) { try { localStorage.setItem("vertice_pending_invite", conviteId); } catch {} } }, [conviteId]);
  const specificDestination = institutionPath ?? (institutionalOnly ? null : dashboard);
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [factor, setFactor] = useState('');
  const [message, setMessage] = useState('');
  const [recovery, setRecovery] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [privacyRead, setPrivacyRead] = useState(false);
  useEffect(() => {
    let active = true;
    supabase.auth.getUser().then(async ({data, error}) => {
      if (!active) return;
      if (error || !data.user) {setSession(null); setChecking(false); return;}
      const {data: current} = await supabase.auth.getSession();
      if(active) {setSession(current.session); setChecking(false);}
    }).catch(() => {if(active) {setSession(null);setChecking(false);}});
    const {data} = supabase.auth.onAuthStateChange((_event, current) => {if(active) {setSession(current); if(_event === 'PASSWORD_RECOVERY') setResetting(true);}});
    return () => {active = false; data.subscription.unsubscribe();};
  }, []);
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setMessage('');
    try {
      if (factor) {
        const {error} = await supabase.auth.mfa.challengeAndVerify({factorId: factor, code});
        if(error) throw error;
        setFactor(''); setCode(''); setMessage('Segundo fator confirmado. Você pode abrir seu painel.');
      } else if(recovery) {
        const {error} = await supabase.auth.resetPasswordForEmail(email.trim(), {redirectTo: 'https://www.verticesuperior.com.br/redefinir-senha'});
        if(error) throw error;
        setMessage('Se houver uma conta habilitada para este e-mail, você receberá as instruções de recuperação.');
      } else {
        const {error} = await supabase.auth.signInWithPassword({email: email.trim(), password});
        setPassword(''); if(error) throw error;
        const {data, error: mfaError} = await supabase.auth.mfa.listFactors();
        if(mfaError) throw mfaError;
        const verifiedFactorId = selectVerifiedTotpFactorId(data.totp);
        if(verifiedFactorId) setFactor(verifiedFactorId);
        else if(hasUnverifiedOnlyTotpFactors(data.totp)) setMessage(MFA_SETUP_REQUIRED_MESSAGE);
      }
    } catch(error) {
      setMessage(recovery ? 'Não foi possível solicitar a recuperação. Tente novamente mais tarde.' : factor ? mfaVerifyErrorMessage(error) : 'E-mail ou senha não validados. Tente novamente ou use Esqueci minha senha.');
    }
    finally {setBusy(false);}
  }
  if (resetting) return <ResetPassword />;
  return <section className="corp-section corp-login-section"><div className="corp-container corp-login-grid">
    <div className="corp-login-intro"><span className="corp-eyebrow">ÁREA RESTRITA</span><h1>Seu espaço<br/>de gestão.</h1><p>Acesse as instituições autorizadas para sua conta.</p><div className="corp-login-trust"><ShieldCheck size={24}/><p>Acesso protegido por senha e, se você ativar, por segundo fator no aplicativo autenticador. O que você vê depende das permissões da sua conta.</p></div><div className="corp-login-shortcuts"><a href="/acesso-estudante"><strong>Sou estudante</strong><span>Histórico, trajetória e serviços, sem senha.</span></a><Link href="/demonstracao"><strong>Conhecer a demonstração</strong><span>Dados ilustrativos, sem cadastro.</span></Link></div></div>
    <div className="corp-login-card"><LockKeyhole size={30}/><h2>{resetting ? 'Definir nova senha' : factor ? 'Confirme seu acesso' : recovery ? 'Recuperar acesso' : 'Entrar no Vértice'}</h2>
    {(checking || (busy && session && !factor)) ? <p role="status">Verificando sessão…</p> : session && !factor && !resetting ? <><p>Conectado como <strong>{session.user.email}</strong>.</p>{specificDestination
      ? <a className="corp-button" href={specificDestination}>Abrir minha área</a>
      : <InstitutionDestinations key={session.user.id} userId={session.user.id} showMaster={!institutionalOnly} extensionEntry={extensionEntry} />}<button className="corp-login-text-button" onClick={()=>{setMessage('');setResetting(true);setPassword('');}}>Definir ou alterar minha senha</button><button className="corp-login-text-button" onClick={async()=>{const {error}=await supabase.auth.signOut(); setMessage(error?'Não foi possível sair. Tente novamente.':'Sessão encerrada.');}}>Sair</button></> : <form onSubmit={submit} className="access-form">
    {factor ? <HelpLabel>Código do autenticador<input autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={e=>setCode(e.target.value)}/></HelpLabel> : <>
    <HelpLabel>E-mail<input type="email" autoComplete="username" required maxLength={254} value={email} onChange={e=>setEmail(e.target.value)}/></HelpLabel>
    {!recovery && <HelpLabel>Senha<input type="password" autoComplete="current-password" required maxLength={256} value={password} onChange={e=>setPassword(e.target.value)}/></HelpLabel>}
    {!recovery && <HelpLabel className="access-check"><input type="checkbox" checked={privacyRead} onChange={e=>setPrivacyRead(e.target.checked)}/>Li o <Link href="/privacidade.html">aviso de privacidade</Link>. Esta ciência não autoriza publicidade.</HelpLabel>}
    </>}
    <button className="corp-button corp-login-submit" disabled={busy || (!factor && !recovery && !privacyRead)}>{busy?'Aguarde…':resetting?'Salvar nova senha':factor?'Validar código':recovery?'Enviar instruções':'Entrar'}</button>
    {!factor && !resetting && <button className="corp-login-text-button" type="button" onClick={()=>{setRecovery(!recovery);setMessage('');}}>{recovery?'Voltar ao login':'Esqueci minha senha'}</button>}
    </form>}
    {message && <p role="status">{message}</p>}
    <p className="corp-login-privacy">Acesso por convite. Cadastros públicos permanecem fechados durante a organização do serviço. A sessão é armazenada neste navegador. Use Sair ao concluir, especialmente em computadores compartilhados. <Link href="/privacidade.html">Privacidade e uso dos dados</Link>.</p>
    </div></div></section>;
}


function InstitutionDestinations({userId, showMaster, extensionEntry}: {
  userId: string;
  showMaster: boolean;
  extensionEntry: boolean;
}) {
  const [links, setLinks] = useState<{href: string; label: string}[]>([]);
  const [status, setStatus] = useState<'loading'|'ready'|'error'>('loading');

  useEffect(() => {
    let active = true;
    async function resolve() {
      await supabase.rpc('vertice_accept_invites');
      const [memberships, admin] = await Promise.all([
        supabase.from('vertice_memberships').select('institution_id').eq('user_id', userId),
        showMaster ? supabase.from('vertice_admins').select('user_id').eq('user_id', userId).maybeSingle() : Promise.resolve({data:null,error:null}),
      ]);
      if (memberships.error || admin.error) throw new Error('Acesso indisponível');
      const ids = [...new Set((memberships.data ?? []).map(row => row.institution_id))];
      const addresses = ids.length
        ? await supabase.from('vertice_institution_addresses').select('institution_id,slug,display_name').eq('active',true).in('institution_id',ids).order('display_name')
        : {data:[],error:null};
      if (addresses.error) throw new Error('Endereços indisponíveis');
      if (!active) return;
      const previousRoute = new URLSearchParams(window.location.hash.slice(1));
      const previousSection = previousRoute.get('aba');
      const previousInstitution = previousRoute.get('instituicao');
      const destinations = (addresses.data ?? []).filter(row => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.slug)).map(row => ({
        href: '/' + row.slug + (extensionEntry ? '/extensao-360' :
          row.institution_id === previousInstitution && previousSection && /^[a-z0-9_]+(?:-[a-z0-9_]+)*$/.test(previousSection)
            ? '/' + (previousSection === 'extensao' ? 'extensao-360' : previousSection)
            : ''),
        label: row.display_name,
      }));
      if (admin.data) destinations.push({href:'/master',label:'Administração da Vértice'});
      setLinks(destinations);
      setStatus('ready');
    }
    void resolve().catch(() => { if (active) setStatus('error'); });
    return () => { active = false; };
  }, [userId, showMaster, extensionEntry]);

  if (status === 'loading') return <p role="status">Localizando suas instituições…</p>;
  if (status === 'error') return <p role="alert">Não foi possível localizar sua área. Recarregue a página para tentar novamente.</p>;
  if (!links.length) return <p role="status">Sua conta ainda não possui um endereço institucional disponível.</p>;
  return <nav aria-label="Áreas disponíveis"><ul>{links.map(link => <li key={link.href}><a className="corp-button" href={link.href}>{link.label}</a></li>)}</ul></nav>;
}
