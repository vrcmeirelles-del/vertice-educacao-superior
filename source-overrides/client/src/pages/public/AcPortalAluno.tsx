// /ac-aluno foi unificado ao portal do estudante: login por matrícula + CPF com link pessoal por e-mail.
// Esta rota apenas redireciona para /acesso-estudante (módulo Atividades Complementares).
import { useEffect } from 'react';

const INST_ID = '1f5fd5b4-93c6-4626-834d-136884915587';

export default function AcPortalAluno() {
  const target = `/acesso-estudante?ies=${encodeURIComponent(INST_ID)}&mod=ac`;
  useEffect(() => { try { window.location.replace(target); } catch { /* noop */ } }, [target]);
  return <main style={{ padding: 40 }} role="status">Redirecionando para o portal do estudante… <a href={target}>Abrir agora</a></main>;
}
