// Acessos da gestão: nível de permissão (gestor, equipe, leitor), cargo institucional (identificação, sem
// permissão própria) e funções de curso. Lê a RPC vertice_access_panel (migração 20261230100000).
export type Nivel = 'gestor' | 'equipe' | 'leitor';
export type Cargo = 'reitor' | 'vice_reitor' | 'pro_reitor' | 'diretor_geral' | 'diretor_academico' | 'diretor_pedagogico' | 'procurador_institucional'
  | 'coordenador_cpa' | 'membro_cpa' | 'secretaria_academica' | 'coordenador_curso' | 'docente' | 'tecnico_administrativo' | 'outro';
export type EstadoConvite = 'sem_conta' | 'email_nao_confirmado' | 'sem_mfa' | 'pronto';
export type Membro = { userId: string; email: string; role: Nivel; cargo: Cargo | null; since: string; lastSignIn: string | null; mfa: boolean;
  functions: { courseId: string; course: string; role: 'coordenador' | 'nde' }[]; manageable: boolean };
export type Convite = { id: string; email: string; role: Nivel; cargo: Cargo | null; createdAt: string; state: EstadoConvite; lastSignIn: string | null; manageable: boolean };
export type Registro = { at: string; actor: string | null; target: string | null; entity: 'vinculo' | 'convite' | 'funcao_curso' | 'seguranca'; action: string;
  roleBefore: string | null; roleAfter: string | null; cargoBefore: string | null; cargoAfter: string | null; course: string | null };
export type PainelAcessos = { members: Membro[]; invites: Convite[]; audit: Registro[]; canInviteGestor: boolean };

export const NIVEIS: Record<Nivel, { label: string; descricao: string }> = {
  gestor: { label: 'Gestor', descricao: 'Vê toda a instituição, cadastra cursos, define metas, gere a equipe (equipe e leitura) e remove registros.' },
  equipe: { label: 'Equipe', descricao: 'Registra medições, ações 5W2H, documentos e critérios; não altera metas nem remove registros.' },
  leitor: { label: 'Leitura', descricao: 'Apenas consulta.' },
};
export const CARGOS: Record<Cargo, string> = {
  reitor: 'Reitor(a)', vice_reitor: 'Vice-reitor(a)', pro_reitor: 'Pró-reitor(a)', diretor_geral: 'Diretor(a) geral', diretor_academico: 'Diretor(a) acadêmico(a)',
  diretor_pedagogico: 'Diretor(a) pedagógico(a)', procurador_institucional: 'Procurador(a) institucional', coordenador_cpa: 'Coordenador(a) da CPA',
  membro_cpa: 'Membro da CPA', secretaria_academica: 'Secretaria acadêmica', coordenador_curso: 'Coordenador(a) de curso', docente: 'Docente',
  tecnico_administrativo: 'Técnico(a) administrativo(a)', outro: 'Outro',
};
export const FUNCOES: Record<'coordenador' | 'nde', string> = { coordenador: 'Coordenação', nde: 'NDE' };
/** O que falta para o convite virar acesso, em linguagem da gestão. */
export const ESTADOS: Record<EstadoConvite, { label: string; acao: string }> = {
  sem_conta: { label: 'Ainda não criou a conta', acao: 'Reenvie o convite ou copie o link e mande por outro canal.' },
  email_nao_confirmado: { label: 'Não confirmou o e-mail', acao: 'Peça para abrir o e-mail de confirmação (ver também a caixa de spam) ou reenvie.' },
  sem_mfa: { label: 'Conta criada, aguardando primeiro acesso', acao: 'O convite vira acesso no próximo login. Se a instituição exigir MFA, a pessoa precisa ativá-lo antes.' },
  pronto: { label: 'Pronto para aceitar', acao: 'O convite vira acesso no próximo login.' },
};
export const ACOES: Record<string, string> = {
  concedido: 'Acesso concedido', alterado: 'Alterado', retirado: 'Acesso retirado', convidado: 'Convite enviado', convite_alterado: 'Convite alterado',
  convite_cancelado: 'Convite cancelado', convite_aceito: 'Convite aceito',
};
export const rotuloCargo = (c: string | null | undefined) => c ? (CARGOS[c as Cargo] ?? 'Cargo não reconhecido') : 'Sem cargo informado';
export const rotuloNivel = (r: string | null | undefined) => r ? (NIVEIS[r as Nivel]?.label ?? (r === 'mfa_obrigatorio' ? 'MFA obrigatório' : r === 'mfa_opcional' ? 'MFA opcional' : r)) : '—';

/** Valida a resposta da RPC; contrato inesperado vira erro, nunca lista vazia. */
export function parsePainelAcessos(raw: unknown): PainelAcessos {
  const d = raw as PainelAcessos;
  if (!d || !Array.isArray(d.members) || !Array.isArray(d.invites) || !Array.isArray(d.audit) || typeof d.canInviteGestor !== 'boolean') throw Error('painel inválido');
  for (const m of d.members) if (typeof m.userId !== 'string' || !(m.role in NIVEIS) || !Array.isArray(m.functions)) throw Error('membro inválido');
  for (const i of d.invites) if (typeof i.id !== 'string' || !(i.state in ESTADOS)) throw Error('convite inválido');
  return d;
}

export function resumoAcessos(p: PainelAcessos) {
  const porNivel = { gestor: 0, equipe: 0, leitor: 0 } as Record<Nivel, number>;
  for (const m of p.members) porNivel[m.role]++;
  const porEstado = { sem_conta: 0, email_nao_confirmado: 0, sem_mfa: 0, pronto: 0 } as Record<EstadoConvite, number>;
  for (const i of p.invites) porEstado[i.state]++;
  const semMfa = p.members.filter((m) => !m.mfa).length;
  const nuncaEntrou = p.members.filter((m) => !m.lastSignIn).length;
  const semCargo = p.members.filter((m) => !m.cargo).length;
  return { total: p.members.length, porNivel, convites: p.invites.length, porEstado, semMfa, nuncaEntrou, semCargo };
}

export function mensagemAcesso(e: { message?: string } | null | undefined): string {
  const m = e?.message ?? '';
  if (/segundo fator ativo/.test(m)) return 'Para mudar a regra de MFA, ative antes o seu próprio segundo fator.';
  if (/sem permissão/.test(m)) return 'Seu perfil não pode alterar este acesso. Gestores não alteram outros gestores nem o próprio acesso; isso cabe ao Master.';
  if (/inválido/.test(m)) return 'Nível ou cargo inválido.';
  if (/acesso negado|MFA/.test(m)) return 'Esta área é da gestão da instituição.';
  if (/inexistente/.test(m)) return 'O registro mudou. Atualize a lista.';
  return 'Não foi possível concluir. Nada foi alterado.';
}
