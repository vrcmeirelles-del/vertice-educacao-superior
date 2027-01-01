// Public identity is shared with the header; academic authentication remains in the existing portals.
import {useState} from 'react';
import {supabase} from '@/lib/supabase';
import {InstitutionAccessState, PublicInstitutionBoundary, usePublicInstitution} from '@/lib/public-institution';
import StudentAccessPortal from '@/components/area/StudentAccessPortal';
import ConectaStudentPortal from '@/components/area/ConectaStudentPortal';
import StudentTrailPortal from '@/components/area/StudentTrailPortal';
import StudentHubPortal from '@/components/area/StudentHubPortal';
export default function StudentAccess() { return <PublicInstitutionBoundary><StudentAccessContent/></PublicInstitutionBoundary>; }
function StudentAccessContent() {
  const identity = usePublicInstitution()!;
  const params = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search);
  const mod = params.get('mod') ?? 'hub', token = params.get('token');
  const purpose = mod === 'estagio' || mod === 'mandatory_internship' ? 'mandatory_internship' : 'complementary_activities';
  // Só o endereço sem ?ies= abre a busca pelo endereço da IES; um ?ies= vazio ou malformado continua recusado.
  if (identity.status === 'missing' && mod === 'hub' && !params.has('ies')) return <StudentInstitutionFinder/>;
  if (identity.status !== 'ready' || !identity.institution) return <InstitutionAccessState audience="student"/>;
  const props = {institutionId: identity.institutionId, institutionName: identity.institution.name, token};
  if (mod === 'hub') return <StudentHubPortal key={identity.institutionId} {...props}/>;
  if (mod === 'trilha') return <StudentTrailPortal key={identity.institutionId} {...props}/>;
  if (mod === 'conecta') return <ConectaStudentPortal key={identity.institutionId} {...props}/>;
  return <StudentAccessPortal key={identity.institutionId} {...props} purpose={purpose}/>;
}

/** Sem instituição no endereço: o aluno digita o endereço da IES (ex.: unitop). Consulta só um endereço por vez, sem listar instituições. */
function StudentInstitutionFinder() {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function find(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (busy) return;
    const raw = String(new FormData(e.currentTarget).get('slug') || '').trim().toLowerCase();
    const slug = raw.replace(/^https?:\/\/[^/]+\//, '').replace(/^\/+|\/+$/g, '').split('/')[0];
    if (!/^[a-z0-9-]{2,60}$/.test(slug)) { setMessage('Informe o endereço da instituição, por exemplo: unitop.'); return; }
    setBusy(true); setMessage('');
    const {data, error} = await supabase.from('vertice_institution_addresses').select('institution_id, tier').eq('slug', slug).eq('active', true).maybeSingle();
    setBusy(false);
    if (error) { setMessage('Não foi possível consultar agora. Tente novamente em instantes.'); return; }
    if (!data || data.tier !== 'superior') { setMessage('Endereço não encontrado. Confira com a coordenação do seu curso.'); return; }
    window.location.assign(`/acesso-estudante?ies=${encodeURIComponent(data.institution_id)}`);
  }
  return <main className="corp-container corp-section" style={{maxWidth: 560}}>
    <h1 style={{fontSize: '1.5rem'}}>Área do Estudante</h1>
    <p>Informe o endereço da sua instituição na Vértice. Ele aparece no link enviado pela coordenação, logo depois de verticesuperior.com.br/.</p>
    <form onSubmit={find}>
      <label>Endereço da instituição<input name="slug" required maxLength={120} placeholder="ex.: unitop" autoComplete="off"
        style={{display: 'block', width: '100%', padding: '.5rem .75rem', border: '1px solid #e2e8f0', borderRadius: 6, marginTop: 4}}/></label>
      {message && <p role="alert">{message}</p>}
      <button type="submit" className="corp-button" disabled={busy} style={{marginTop: 12}}>{busy ? 'Procurando…' : 'Continuar'}</button>
    </form>
  </main>;
}
