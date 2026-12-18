import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

// IDs das campanhas UNITOP 2026/2, conferidos em produção em 17/12/2026.
// A disponibilidade é consultada pelo mesmo endpoint público utilizado pelos formulários.
const items = [
  {
    "group": "Estudantes",
    "title": "Curso e Instituição",
    "description": "Avalie ensino, infraestrutura, serviços, atendimento, inclusão e experiência acadêmica.",
    "id": "0f075661-4566-4292-88db-9be11fd95972"
  },
  {
    "group": "Estudantes",
    "title": "EaD e Semipresencial",
    "description": "Para estudantes dessas modalidades: ambiente virtual, tutoria, recursos e suporte.",
    "id": "acae7184-3644-461a-b42a-6f12caada147"
  },
  {
    "group": "Estudantes",
    "title": "Avaliação da Docência",
    "description": "Avaliação das práticas pedagógicas dos professores.",
    "id": "c7d3c158-73bc-4b57-ba5f-9b087fb8dc7a"
  },
  {
    "group": "Docentes",
    "title": "Coordenação e Instituição",
    "description": "Avalie a gestão acadêmica, condições de trabalho e apoio institucional.",
    "id": "f19325a9-5168-4d01-8eba-89a34ce684b6"
  },
  {
    "group": "Docentes",
    "title": "Autoavaliação Docente",
    "description": "Reflita sobre suas práticas de ensino e desenvolvimento profissional.",
    "id": "69ed7821-0e4f-4427-a101-01a0f7c32e53"
  },
  {
    "group": "Técnico-administrativos",
    "title": "Corpo Técnico-Administrativo",
    "description": "Avalie os processos, condições de trabalho e serviços institucionais.",
    "id": "8291734d-b958-4dba-bb71-dde807825e31"
  },
  {
    "group": "Sociedade civil",
    "title": "Sociedade Civil Organizada",
    "description": "Avalie a relação da UNITOP com a comunidade e seu impacto social.",
    "id": "ddb4fea0-a6b7-4956-922d-5c335d4174f1"
  }
] as const;
const logo = "data:image/png;base64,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";
type Availability = 'checking' | 'available' | 'unavailable';
const profiles = [
  {
    "slug": "alunos",
    "group": "Estudantes",
    "label": "Alunos",
    "heading": "Sua experiência ajuda a transformar a UNITOP.",
    "intro": "Você vive a UNITOP todos os dias. Conte como estão as aulas, o apoio acadêmico, a acessibilidade, os serviços e a estrutura do seu curso. Sua opinião ajuda a definir as melhorias que mais importam para a sua formação.",
    "purpose": "A Comissão Própria de Avaliação (CPA) ouve os estudantes para identificar o que funciona bem e o que precisa melhorar no ensino, na aprendizagem e na vida acadêmica.",
    "impact": "As contribuições orientam prioridades dos cursos, da infraestrutura, dos serviços de apoio e das ações de inclusão e permanência.",
    "access": "Tenha sua matrícula acadêmica em mãos e selecione seu curso. Não é necessário informar CPF.",
    "selection": "Responda à avaliação de Curso e Instituição. Se você estuda na modalidade EaD ou semipresencial, responda também ao instrumento específico. Na avaliação da docência, selecione sua turma e responda por disciplina e professor.",
    "help": "Em caso de dúvida ou dificuldade de acesso, procure sua coordenação ou a CPA."
  },
  {
    "slug": "docentes",
    "group": "Docentes",
    "label": "Docentes",
    "heading": "Sua prática docente constrói a qualidade da UNITOP.",
    "intro": "Professor(a), sua experiência em sala de aula e na gestão acadêmica é essencial para aprimorar as condições de ensino, o apoio institucional, a inclusão e a formação dos nossos estudantes.",
    "purpose": "A Comissão Própria de Avaliação (CPA) ouve o corpo docente para compreender as condições de trabalho pedagógico, a gestão acadêmica e as oportunidades de desenvolvimento profissional.",
    "impact": "As contribuições orientam ações de formação docente, apoio pedagógico, acessibilidade curricular e aperfeiçoamento da gestão acadêmica.",
    "access": "Informe o e-mail cadastrado na UNITOP, conforme solicitado na tela de acesso.",
    "selection": "Responda aos dois instrumentos: Coordenação e Instituição e Autoavaliação Docente. Considere sua experiência no semestre 2026/2.",
    "help": "Em caso de dúvida ou dificuldade de acesso, procure a CPA ou a coordenação do seu curso."
  },
  {
    "slug": "administrativo",
    "group": "Técnico-administrativos",
    "label": "Corpo técnico-administrativo",
    "heading": "Quem faz a UNITOP acontecer tem voz na avaliação.",
    "intro": "Sua atuação no atendimento, na gestão e nos serviços de apoio faz diferença na experiência de toda a comunidade acadêmica. Compartilhe sua percepção sobre as condições de trabalho, os processos e o ambiente institucional.",
    "purpose": "A Comissão Própria de Avaliação (CPA) ouve os colaboradores técnico-administrativos para compreender a realidade de trabalho e identificar oportunidades de melhoria na organização e nos serviços.",
    "impact": "As contribuições orientam prioridades de capacitação, comunicação interna, acessibilidade, estrutura de trabalho e qualidade do atendimento.",
    "access": "Quando o instrumento estiver disponível, utilize o identificador solicitado na tela de acesso, conforme as orientações da CPA.",
    "selection": "Responda ao instrumento Corpo Técnico-Administrativo, considerando sua experiência no semestre 2026/2.",
    "help": "Em caso de dúvida ou dificuldade de acesso, procure a CPA ou seu setor."
  },
  {
    "slug": "sociedade-civil",
    "group": "Sociedade civil",
    "label": "Sociedade civil organizada",
    "heading": "A UNITOP quer ouvir quem está além dos nossos muros.",
    "intro": "Representantes de organizações, entidades, instituições parceiras e da comunidade: sua percepção ajuda a compreender o papel da UNITOP na sociedade, sua atuação regional e a relação com as necessidades da comunidade.",
    "purpose": "A Comissão Própria de Avaliação (CPA) ouve a sociedade civil organizada para compreender como a UNITOP se relaciona com a comunidade e contribui para o desenvolvimento regional.",
    "impact": "As contribuições orientam ações de extensão, responsabilidade social, acessibilidade, parcerias e diálogo com a sociedade.",
    "access": "O acesso é público e não exige CPF, matrícula, e-mail ou identificação pessoal. Responda apenas uma vez.",
    "selection": "Responda à avaliação da Sociedade Civil Organizada com base no contato e na experiência da sua organização com a UNITOP.",
    "help": "Em caso de dúvida ou dificuldade de acesso, procure a CPA."
  }
] as const;
const homeUrl = '/cpa-avaliacao?instituicao=unitop';
const groups = profiles.map(profile => profile.group);
const profileUrl = (slug: string) => homeUrl + '&publico=' + slug;
export default function CpaUnitopInicio() {
  const audience = new URLSearchParams(window.location.search).get('publico');
  const profile = profiles.find(option => option.slug === audience);
  const visibleGroups = profile ? [profile.group] : groups;
  const [availability, setAvailability] = useState<Record<string, Availability>>({});
  const [revision, setRevision] = useState(0);
  const [acReady,setAcReady] = useState(false);
  useEffect(() => {
    let live = true;
    setAvailability({}); setAcReady(false);
    for (const item of items.filter(item => !profile || item.group === profile.group)) {
      void (async () => {
        let next: Availability = 'unavailable';
        try {
          const result = await supabase.functions.invoke('vertice-student-portal', { body: { action: 'cpa_info', campaign_id: item.id } });
          if (!result.error && result.data?.ok && ['student','person','legacy','anonymous'].includes(result.data.mode)) next = 'available';
          if(live && item.id==='0f075661-4566-4292-88db-9be11fd95972' && next==='available') setAcReady(result.data.ac_enabled===true);
        } catch { /* A avaliação não pode ser anunciada como disponível sem confirmação. */ }
        if (live) setAvailability(prev => ({ ...prev, [item.id]: next }));
      })();
    }
    return () => { live = false; };
  }, [revision, profile]);
  useEffect(() => { document.title = `CPA UNITOP | ${profile ? profile.label + ' | ' : ''}Avaliação Institucional 2026/2`; }, [profile]);
  return <main className="cpa-unitop-home">
    <style>{`
      .cpa-unitop-home{background:#f6f8f7;color:#183629;min-height:100vh;font-family:system-ui,sans-serif;line-height:1.55}
      .cpa-unitop-home *{box-sizing:border-box}
      .cpa-unitop-home .shell{width:min(1120px,calc(100% - 40px));margin:0 auto}
      .cpa-unitop-home .mast{background:white;border-bottom:1px solid #d9e2db;padding:16px 0}
      .cpa-unitop-home .mast .shell{display:flex;align-items:center;justify-content:space-between;gap:20px}
      .cpa-unitop-home .brand{display:flex;align-items:center;gap:16px;font-weight:700;font-size:14px;min-width:0}
      .cpa-unitop-home .brand img{display:block;width:210px;height:auto;max-width:100%}
      .cpa-unitop-home .hero{background:#104d35;color:white;padding:64px 0 56px;border-bottom:7px solid #d92c31}
      .cpa-unitop-home .hero h1{font-size:clamp(2rem,5vw,3.4rem);line-height:1.12;letter-spacing:-.045em;margin:12px 0 18px;color:white;max-width:800px}
      .cpa-unitop-home .hero p{font-size:1.12rem;max-width:730px;color:#edf8f0;margin:0 0 24px}
      .cpa-unitop-home .overline{font-size:.8rem;font-weight:750;letter-spacing:.09em;text-transform:uppercase}
      .cpa-unitop-home .deadline{font-size:.95rem;background:#e9f5ec;color:#11412c;padding:9px 13px;border-radius:8px;display:inline-block;font-weight:700}
      .cpa-unitop-home .hero a{display:inline-block;margin:12px 0 0 12px;color:white;font-weight:750}
      .cpa-unitop-home .section{padding:36px 0}
      .cpa-unitop-home h2{font-size:1.65rem;line-height:1.2;margin:0 0 14px;color:#183629}
      .cpa-unitop-home h3{font-size:1.15rem;line-height:1.3;margin:0 0 10px;color:#183629}
      .cpa-unitop-home .intro{display:grid;grid-template-columns:1fr 1.2fr;gap:24px}
      .cpa-unitop-home .panel,.cpa-unitop-home .questionnaire{background:#fff;border:1px solid #d7e2da;border-radius:14px;padding:24px}
      .cpa-unitop-home .panel p,.cpa-unitop-home .questionnaire p{margin:0 0 12px;color:#394b42}
      .cpa-unitop-home ol{padding-left:22px;margin:0;color:#394b42}
      .cpa-unitop-home li+li{margin-top:8px}
      .cpa-unitop-home .group{margin:28px 0 12px}
      .cpa-unitop-home .audience-nav{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:12px;margin:0 0 26px}
      .cpa-unitop-home .audience-nav a{display:flex;align-items:center;justify-content:space-between;gap:12px;background:white;color:#135638;border:1px solid #9ab4a1;border-radius:10px;padding:16px;font-weight:750;text-decoration:none;min-height:56px}
      .cpa-unitop-home .audience-nav a:hover{background:#e4f3e7}
      .cpa-unitop-home .mast nav{display:flex;align-items:center;gap:16px;flex-wrap:wrap}
      .cpa-unitop-home .mast nav a{color:#135638;font-weight:700}
      .cpa-unitop-home .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:16px}
      .cpa-unitop-home .questionnaire{display:flex;flex-direction:column;align-items:flex-start;gap:8px;min-height:215px}
      .cpa-unitop-home .questionnaire p{flex:1}
      .cpa-unitop-home .chip{font-size:.78rem;font-weight:750;background:#edf1ee;color:#46564c;border-radius:5px;padding:4px 8px}
      .cpa-unitop-home .chip.open{background:#e4f3e7;color:#13552c}
      .cpa-unitop-home .link{display:inline-block;background:#135638;color:#fff;text-decoration:none;border-radius:8px;padding:11px 16px;font-weight:750;min-height:44px}
      .cpa-unitop-home .link:hover{background:#0b3e28}
      .cpa-unitop-home button{font:inherit;color:#185435;border:1px solid #9ab4a1;border-radius:8px;padding:8px 12px;background:white;cursor:pointer}
      .cpa-unitop-home a:focus-visible,.cpa-unitop-home button:focus-visible{outline:3px solid #d52e35;outline-offset:4px}
      .cpa-unitop-home footer{background:#e4ede6;padding:24px 0;color:#274735;font-size:.92rem}
      @media(max-width:680px){.cpa-unitop-home .shell{width:calc(100% - 28px)}.cpa-unitop-home .intro{grid-template-columns:1fr}.cpa-unitop-home .hero{padding:36px 0}.cpa-unitop-home .brand{gap:10px}.cpa-unitop-home .brand img{width:145px}.cpa-unitop-home .mast .shell{gap:10px;flex-wrap:wrap}.cpa-unitop-home .mast a{font-size:.85rem}.cpa-unitop-home .hero a{margin-left:0;display:block}.cpa-unitop-home .panel,.cpa-unitop-home .questionnaire{padding:18px}}
    `}</style>
    <header className="mast"><div className="shell"><div className="brand"><img src={logo} width={300} height={120} alt="Centro Universitário UNITOP"/><span>Comissão Própria de Avaliação<br/>CPA UNITOP</span></div><nav aria-label="Navegação da CPA">{profile && <a href={homeUrl}>Todos os públicos</a>}<a href="#formularios">Questionários ↓</a></nav></div></header>
    <section className="hero"><div className="shell"><p className="overline" style={{fontSize:'.8rem',margin:0}}>Ciclo de autoavaliação • 2026/2{profile ? ' • ' + profile.label : ''}</p><h1>{profile?.heading || 'A sua participação transforma a UNITOP.'}</h1><p>{profile?.intro || 'Avalie a sua experiência e ajude a identificar prioridades para melhorar a qualidade do ensino, a acessibilidade, os serviços e a vida acadêmica.'}</p><span className="deadline">Prazo de participação: 29/12/2026, às 23h59 (Palmas)</span><a href="#formularios">Escolher meu questionário →</a></div></section>
    <div className="shell">
      {acReady && (!profile || profile.slug === 'alunos') && <section className="section" style={{paddingBottom:0}} aria-label="Atividades complementares"><article className="panel" style={{borderLeft:'6px solid #135638',background:'#eaf5ed'}}><h2>Estudante: sua participação vale 3 horas de atividades complementares!</h2><p>Conclua todos os instrumentos discentes aplicáveis ao seu curso e à sua modalidade de ensino, no ciclo 2026/2. Informe um e-mail válido no formulário para receber sua declaração ao finalizar.</p><p>As 3 horas são concedidas uma única vez no semestre. A coordenação receberá a relação de estudantes que concluíram a avaliação para lançamento manual no portal acadêmico.</p><a href={profile ? '#formularios' : profileUrl(profiles[0].slug)} className="link">Participar da avaliação discente →</a></article></section>}
      <section className="section intro" aria-label="Informações e instruções">
        <article className="panel"><h2>O que é a avaliação institucional?</h2><p>{profile?.purpose || 'É um processo de escuta da comunidade acadêmica e da sociedade, coordenado pela Comissão Própria de Avaliação (CPA), para identificar pontos fortes, necessidades e oportunidades de melhoria da instituição.'}</p><p>{profile?.impact || 'As contribuições orientam o planejamento institucional, o aperfeiçoamento dos cursos, a infraestrutura, o atendimento e as ações de inclusão.'}</p></article>
        <article className="panel"><h2>Como responder</h2><ol>{profile ? <><li>{profile.selection}</li><li>{profile.access}{acReady && profile.slug==='alunos' ? ' Informe e confirme um e-mail válido para receber a declaração.' : ''}</li></> : <li>Escolha o questionário correspondente ao seu perfil. Estudantes informam matrícula e selecionam o curso; docentes e demais participantes seguem as instruções de acesso exibidas no formulário.</li>}<li>Leia cada pergunta e escolha a alternativa que melhor represente sua experiência. Observe a escala apresentada.</li><li>Quando disponíveis, utilize “Não sei avaliar” ou “Não se aplica” apenas nas situações pertinentes.</li><li>Responda às questões obrigatórias e use os campos abertos para sugestões objetivas, sem identificar pessoas.</li><li>Ao final, clique em “Enviar avaliação” e aguarde a confirmação de envio.</li></ol></article>
      </section>
      <section className="section" id="formularios" aria-labelledby="questionarios-title" style={{paddingTop:0,scrollMarginTop:16}}>
        <h2 id="questionarios-title">{profile ? 'Seus questionários' : 'Escolha sua avaliação'}</h2><p style={{color:'#394b42'}}>{profile ? 'Responda aos instrumentos disponíveis abaixo. Os demais serão habilitados pela CPA.' : 'Selecione seu público para acessar as orientações e os instrumentos correspondentes.'}</p>
        {!profile && <nav className="audience-nav" aria-label="Páginas por público">{profiles.map(option => <a key={option.slug} href={profileUrl(option.slug)}>{option.label} <span aria-hidden="true">→</span></a>)}</nav>}
        <button type="button" onClick={()=>setRevision(value=>value+1)}>Atualizar disponibilidade</button>
        {visibleGroups.map(group=><section key={group} aria-label={group}><h3 className="group">{group}</h3><div className="grid">{items.filter(item=>item.group===group).map(item=>{
          const state=availability[item.id] || 'checking';
          return <article key={item.id} className="questionnaire"><span className={'chip'+(state==='available'?' open':'')}>{state==='available'?'Disponível':state==='checking'?'Verificando disponibilidade':'Indisponível no momento'}</span><h3>{item.title}</h3><p>{item.description}</p>{state==='available'?<a className="link" href={'/cpa-avaliacao?campanha='+item.id}>Responder avaliação →</a>:<span style={{fontSize:'.88rem',color:'#46564c'}}>{state==='checking'?'Aguarde a consulta.':'Consulte a CPA sobre a liberação.'}</span>}</article>;
        })}</div></section>)}
      </section>
      <section className="section" style={{paddingTop:0}}><article className="panel"><h2>Privacidade e uso das respostas</h2><p>Os dados de acesso são utilizados para verificar a elegibilidade e controlar a participação. O identificador de acesso não é gravado junto às respostas nos instrumentos com validação individual. Os resultados são analisados de forma agregada pela CPA. {acReady && 'Na avaliação discente, o e-mail e o registro nominal de conclusão são utilizados separadamente para emitir a declaração e subsidiar o lançamento das horas pela coordenação; não são associados às respostas.'}</p><p>Não informe nomes, CPF, matrícula ou outros dados pessoais nas respostas abertas. {profile?.help || 'Em caso de dúvida ou dificuldade de acesso, procure a CPA ou sua coordenação.'}</p></article></section>
    </div><footer><div className="shell">Centro Universitário UNITOP · Comissão Própria de Avaliação · Ciclo 2026/2<br/>Tecnologia Vértice Educação Superior</div></footer>
  </main>;
}
