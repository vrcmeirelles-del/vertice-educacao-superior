/**
 * Consultas aos dados espelhados do e-ORBIT (Supabase).
 *
 * Cada função retorna dados já filtrados por instituição e,
 * opcionalmente, por semestre. RLS ativo no banco.
 */

import { supabase } from '@/lib/supabase';
import type {
  Semestre, CursoEorbit, CursoNormalizado, Quantitativo, Enade,
  CompliancePlano, CompliancePlanoDetalhe, ComplianceNotas, ComplianceNotasDetalhe,
  DiarioClasse, FrequenciaConteudo, Professor,
  VestibularEdital, VestibularCurso,
  BibliotecaResumo, BibliotecaCDD, BibliotecaDecada,
  FiltroEorbit, ResumoQuantitativo, ResumoCompliance, ResumoDiario,
} from './types';

// ---------------------------------------------------------------- helper
type Raw = Record<string, unknown>;
const num = (v: unknown) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0);
const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));

/**
 * Os dados do e-ORBIT são gravados com o id da instituição no e-ORBIT, que é
 * diferente do id da instituição na Vértice. O de-para fica em
 * vertice_eorbit_institution_map e é resolvido pela RPC abaixo. Sem a RPC
 * (ambiente antigo), o id recebido é usado como está.
 */
export async function resolveEorbitInstituicao(instId: string): Promise<string> {
  if (!instId) throw new Error('Instituição não informada');
  const { data, error } = await supabase.rpc('vertice_eorbit_instituicao', { p_institution_id: instId });
  // Legacy deployments only: missing RPC. Permission/network failures must not look like empty data.
  if (error && error.code === 'PGRST202') return instId;
  if (error) throw error;
  if (typeof data !== 'string' || !data) throw new Error('Instituição não autorizada ou mapeamento ambíguo');
  return data;
}

async function fetchAll<T>(
  table: string,
  filters: Record<string, unknown>,
  order = 'id',
): Promise<T[]> {
  const f = { ...filters };
  if (typeof f.instituicao_id === 'string') f.instituicao_id = await resolveEorbitInstituicao(f.instituicao_id);
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    let q = supabase.from(table).select('*').order(order, { ascending: true });
    for (const [k, v] of Object.entries(f)) {
      if (v !== undefined && v !== null && v !== '') q = q.eq(k, v);
    }
    const { data, error } = await q.range(from, from + 999);
    if (error) throw error;
    rows.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

// ---------------------------------------------------------------- Semestres
export async function getSemestres(instId: string): Promise<Semestre[]> {
  const rows = await fetchAll<Raw>('vertice_eorbit_semestres', { instituicao_id: instId }, 'semestre');
  // Um mesmo código pode aparecer com mais de um id (cargas diferentes): todos são mantidos,
  // e o resumo agrupa pelo código, não pelo id.
  return rows.map(r => ({
    id: num(r.id),
    codigo: str(r.codigo ?? r.semestre),
    descricao: str(r.descricao ?? r.semestre),
    instituicao_id: str(r.instituicao_id),
  }));
}

// ---------------------------------------------------------------- Cursos
export async function getCursos(instId: string): Promise<CursoEorbit[]> {
  const rows = await fetchAll<Raw>('vertice_eorbit_cursos', { instituicao_id: instId }, 'nome');
  return rows.map(r => ({
    id: num(r.id), codigo: num(r.codigo ?? r.id), nome: str(r.nome),
    grau: (r.grau as string) ?? null, modalidade: (r.modalidade as string) ?? null,
    situacao: (r.situacao as string) ?? (r.ativo === false ? 'inativo' : r.ativo === true ? 'ativo' : null),
    instituicao_id: str(r.instituicao_id),
  }));
}

export async function getCursosNormalizados(instId: string): Promise<CursoNormalizado[]> {
  const rows = await fetchAll<Raw>('vertice_eorbit_cursos_normalizados', { instituicao_id: instId }, 'curso_canonico');
  return rows.map(r => ({
    id: num(r.id), nome_eorbit: str(r.nome_eorbit ?? r.curso_canonico),
    nome_normalizado: str(r.nome_normalizado ?? r.curso_canonico),
    codigo_eorbit: r.id_canonico != null && r.id_canonico !== '' ? num(r.id_canonico) : null,
    instituicao_id: str(r.instituicao_id),
  }));
}

// ---------------------------------------------------------------- Quantitativo
export async function getQuantitativo(filtro: FiltroEorbit): Promise<Quantitativo[]> {
  const filters: Record<string, unknown> = { instituicao_id: filtro.instituicaoId };
  if (filtro.semestreId) filters.semestre_id = filtro.semestreId;
  if (filtro.cursoId) filters.curso_id = filtro.cursoId;
  const rows = await fetchAll<Raw>('vertice_eorbit_quantitativo', filters, 'semestre_id');
  return rows.filter(r => !str(r.fonte).startsWith('DEMO')).map(r => ({
    ...(r as unknown as Quantitativo),
    total_vinculos: num(r.total_vinculos), total_matriculados: num(r.total_matriculados),
    pre_matriculado: num(r.pre_matriculado), transferido: num(r.transferido), trancado: num(r.trancado),
    abandono: num(r.abandono), concluido: num(r.concluido), graduado: num(r.graduado), cancelado: num(r.cancelado),
    // Prefer the historical contract for JSON and REL2; use the alias only when absent.
    // Never select a value by magnitude. Provenance must be reconciled with source reports.
    troca_de_curso: num(r.troca_de_curso ?? r.troca_curso), falecido: num(r.falecido),
  }));
}

export async function getResumoQuantitativo(
  instId: string,
  semestres: Semestre[],
): Promise<ResumoQuantitativo[]> {
  const all = await getQuantitativo({ instituicaoId: instId });
  const semMap = new Map(semestres.map(s => [s.id, s.codigo]));

  // Agrupa pelo código do semestre: o mesmo semestre pode ter ids diferentes em cargas diferentes.
  const bySem = new Map<string, { id: number; rows: Quantitativo[] }>();
  for (const q of all) {
    const code = semMap.get(q.semestre_id) ?? `sem_${q.semestre_id}`;
    if (!bySem.has(code)) bySem.set(code, { id: q.semestre_id, rows: [] });
    bySem.get(code)!.rows.push(q);
  }

  return [...bySem.entries()]
    .map(([code, { id: semId, rows }]) => ({
      semestreId: semId,
      semestre: code,
      totalMatriculados: rows.reduce((s, r) => s + r.total_matriculados, 0),
      totalVinculos: rows.reduce((s, r) => s + r.total_vinculos, 0),
      preMatriculado: rows.reduce((s, r) => s + r.pre_matriculado, 0),
      trancado: rows.reduce((s, r) => s + r.trancado, 0),
      abandono: rows.reduce((s, r) => s + r.abandono, 0),
      concluido: rows.reduce((s, r) => s + r.concluido, 0),
      transferido: rows.reduce((s, r) => s + r.transferido, 0),
      cancelado: rows.reduce((s, r) => s + r.cancelado, 0),
    }))
    .sort((a, b) => a.semestre.localeCompare(b.semestre));
}

// ---------------------------------------------------------------- ENADE
export async function getEnade(instId: string): Promise<Enade[]> {
  const rows = await fetchAll<Raw>('vertice_eorbit_enade', { instituicao_id: instId }, 'semestre');
  return rows.map(r => ({ ...(r as unknown as Enade), curso_id: num(r.curso_id), habilitados: num(r.habilitados) }));
}

// ---------------------------------------------------------------- Compliance
export async function getCompliancePlano(filtro: FiltroEorbit): Promise<CompliancePlano[]> {
  const filters: Record<string, unknown> = { instituicao_id: filtro.instituicaoId };
  if (filtro.semestreId) filters.semestre_id = filtro.semestreId;
  const rows = await fetchAll<Raw>('vertice_eorbit_compliance_plano', filters, 'semestre_id');
  // Banco: plano_postado / plano_enviado / plano_nao_enviado / percentual_conformidade.
  // "Conforme" = plano postado ou enviado.
  return rows.map(r => {
    const total = num(r.total_disciplinas);
    const enviados = r.enviados != null ? num(r.enviados) : num(r.plano_postado) + num(r.plano_enviado);
    return {
      id: num(r.id), semestre_id: num(r.semestre_id), curso_id: num(r.curso_id), total_disciplinas: total,
      enviados, nao_enviados: r.nao_enviados != null ? num(r.nao_enviados) : num(r.plano_nao_enviado),
      percentual_envio: r.percentual_envio != null ? num(r.percentual_envio) : (r.percentual_conformidade != null ? num(r.percentual_conformidade) : (total ? enviados / total * 100 : 0)),
      instituicao_id: str(r.instituicao_id),
    };
  });
}

export async function getCompliancePlanoDetalhe(filtro: FiltroEorbit): Promise<CompliancePlanoDetalhe[]> {
  const filters: Record<string, unknown> = { instituicao_id: filtro.instituicaoId };
  if (filtro.semestreId) filters.semestre_id = filtro.semestreId;
  if (filtro.cursoId) filters.curso_id = filtro.cursoId;
  return fetchAll<CompliancePlanoDetalhe>('vertice_eorbit_compliance_plano_detalhe', filters, 'semestre_id');
}

export async function getComplianceNotas(filtro: FiltroEorbit): Promise<ComplianceNotas[]> {
  const filters: Record<string, unknown> = { instituicao_id: filtro.instituicaoId };
  if (filtro.semestreId) filters.semestre_id = filtro.semestreId;
  const rows = await fetchAll<Raw>('vertice_eorbit_compliance_notas', filters, 'semestre_id');
  // Banco: notas_postadas / notas_nao_postadas / notas_nao_cadastrado / percentual_conformidade.
  return rows.map(r => {
    const total = num(r.total_disciplinas);
    const postadas = r.postadas != null ? num(r.postadas) : num(r.notas_postadas);
    return {
      id: num(r.id), semestre_id: num(r.semestre_id), curso_id: num(r.curso_id), total_disciplinas: total,
      postadas, nao_postadas: r.nao_postadas != null ? num(r.nao_postadas) : num(r.notas_nao_postadas) + num(r.notas_nao_cadastrado),
      percentual_postagem: r.percentual_postagem != null ? num(r.percentual_postagem) : (r.percentual_conformidade != null ? num(r.percentual_conformidade) : (total ? postadas / total * 100 : 0)),
      instituicao_id: str(r.instituicao_id),
    };
  });
}

export async function getComplianceNotasDetalhe(filtro: FiltroEorbit): Promise<ComplianceNotasDetalhe[]> {
  const filters: Record<string, unknown> = { instituicao_id: filtro.instituicaoId };
  if (filtro.semestreId) filters.semestre_id = filtro.semestreId;
  if (filtro.cursoId) filters.curso_id = filtro.cursoId;
  return fetchAll<ComplianceNotasDetalhe>('vertice_eorbit_compliance_notas_detalhe', filters, 'semestre_id');
}

export async function getResumoCompliance(
  instId: string,
  semestres: Semestre[],
): Promise<ResumoCompliance[]> {
  const [planos, notas] = await Promise.all([
    getCompliancePlano({ instituicaoId: instId }),
    getComplianceNotas({ instituicaoId: instId }),
  ]);
  const semMap = new Map(semestres.map(s => [s.id, s.codigo]));
  const result: ResumoCompliance[] = [];

  // Plano
  const planosBySem = new Map<number, CompliancePlano[]>();
  for (const p of planos) {
    if (!planosBySem.has(p.semestre_id)) planosBySem.set(p.semestre_id, []);
    planosBySem.get(p.semestre_id)!.push(p);
  }
  for (const [semId, rows] of planosBySem) {
    const total = rows.reduce((s, r) => s + r.total_disciplinas, 0);
    const env = rows.reduce((s, r) => s + r.enviados, 0);
    result.push({
      tipo: 'plano',
      semestreId: semId,
      semestre: semMap.get(semId) ?? `sem_${semId}`,
      totalDisciplinas: total,
      conformes: env,
      naoConformes: total - env,
      percentual: total > 0 ? (env / total) * 100 : 0,
    });
  }

  // Notas
  const notasBySem = new Map<number, ComplianceNotas[]>();
  for (const n of notas) {
    if (!notasBySem.has(n.semestre_id)) notasBySem.set(n.semestre_id, []);
    notasBySem.get(n.semestre_id)!.push(n);
  }
  for (const [semId, rows] of notasBySem) {
    const total = rows.reduce((s, r) => s + r.total_disciplinas, 0);
    const post = rows.reduce((s, r) => s + r.postadas, 0);
    result.push({
      tipo: 'notas',
      semestreId: semId,
      semestre: semMap.get(semId) ?? `sem_${semId}`,
      totalDisciplinas: total,
      conformes: post,
      naoConformes: total - post,
      percentual: total > 0 ? (post / total) * 100 : 0,
    });
  }

  return result.sort((a, b) => a.semestre.localeCompare(b.semestre) || a.tipo.localeCompare(b.tipo));
}

// ---------------------------------------------------------------- Diário de Classe
export async function getDiarioClasse(filtro: FiltroEorbit): Promise<DiarioClasse[]> {
  const filters: Record<string, unknown> = { instituicao_id: filtro.instituicaoId };
  if (filtro.semestreId) filters.semestre_id = filtro.semestreId;
  if (filtro.cursoId) filters.curso_id = filtro.cursoId;
  return fetchAll<DiarioClasse>('vertice_eorbit_diario_classe', filters, 'semestre_id');
}

export async function getResumoDiario(
  instId: string,
  semestres: Semestre[],
): Promise<ResumoDiario[]> {
  const all = await getDiarioClasse({ instituicaoId: instId });
  const semMap = new Map(semestres.map(s => [s.id, s.codigo]));

  const bySem = new Map<number, DiarioClasse[]>();
  for (const d of all) {
    if (!bySem.has(d.semestre_id)) bySem.set(d.semestre_id, []);
    bySem.get(d.semestre_id)!.push(d);
  }

  return [...bySem.entries()].map(([semId, rows]) => ({
    semestreId: semId,
    semestre: semMap.get(semId) ?? `sem_${semId}`,
    totalRegistros: rows.length,
    planoOk: rows.filter(r => r.status_plano === 'p').length,
    notasOk: rows.filter(r => r.status_notas === 'p').length,
    conteudoOk: rows.filter(r => r.status_conteudo === 'p').length,
    cadastroOk: rows.filter(r => r.status_cadastro === 'm').length,
  })).sort((a, b) => a.semestre.localeCompare(b.semestre));
}

// ---------------------------------------------------------------- Frequência de Conteúdo
export async function getFrequenciaConteudo(filtro: FiltroEorbit): Promise<FrequenciaConteudo[]> {
  const filters: Record<string, unknown> = { instituicao_id: filtro.instituicaoId };
  if (filtro.semestreId) {
    const semestres = await getSemestres(filtro.instituicaoId);
    const semestre = semestres.find(s => s.id === filtro.semestreId);
    if (!semestre) return [];
    filters.semestre = semestre.codigo;
  }
  return fetchAll<FrequenciaConteudo>('vertice_eorbit_frequencia_conteudo', filters, 'semestre');
}

// ---------------------------------------------------------------- Professores
export async function getProfessores(instId: string): Promise<Professor[]> {
  const rows = await fetchAll<Raw>('vertice_eorbit_professores', { instituicao_id: instId }, 'nome');
  // O e-ORBIT não traz titulação nem regime: ficam nulos (não inventar).
  return rows.map(r => ({
    id: num(r.id), codigo: num(r.codigo ?? r.professor_id), nome: str(r.nome),
    email: (r.email as string) ?? null, titulacao: (r.titulacao as string) ?? null, regime: (r.regime as string) ?? null,
    instituicao_id: str(r.instituicao_id),
  }));
}

// ---------------------------------------------------------------- Vestibular
export async function getVestibularEditais(instId: string): Promise<VestibularEdital[]> {
  const rows = await fetchAll<Raw>('vertice_eorbit_vestibular_editais', { instituicao_id: instId }, 'edital_id');
  // Banco: edital_id, edital_nome e totais (sem datas nem situação).
  return rows.map(r => ({
    id: num(r.id), codigo: str(r.codigo ?? r.edital_id), descricao: str(r.descricao ?? r.edital_nome),
    data_inicio: (r.data_inicio as string) ?? null, data_fim: (r.data_fim as string) ?? null,
    situacao: (r.situacao as string) ?? (r.total_inscritos != null
      ? `${num(r.total_vagas)} vagas · ${num(r.total_inscritos)} inscritos · ${num(r.total_aprovados)} aprovados` : null),
    instituicao_id: str(r.instituicao_id),
  }));
}

export async function getVestibularCursos(instId: string): Promise<VestibularCurso[]> {
  const rows = await fetchAll<Raw>('vertice_eorbit_vestibular_cursos', { instituicao_id: instId }, 'curso');
  return rows.map(r => ({
    id: num(r.id), edital_id: num(r.edital_id), curso_nome: str(r.curso_nome ?? r.curso),
    turno: (r.turno as string) ?? null, vagas: num(r.vagas),
    inscritos: r.inscritos != null ? num(r.inscritos) : null, aprovados: r.aprovados != null ? num(r.aprovados) : null,
    matriculados: r.matriculados != null ? num(r.matriculados) : null, instituicao_id: str(r.instituicao_id),
  }));
}

// ---------------------------------------------------------------- Biblioteca
export async function getBibliotecaResumo(instId: string): Promise<BibliotecaResumo | null> {
  const rows = await fetchAll<BibliotecaResumo>('vertice_eorbit_biblioteca_resumo', { instituicao_id: instId });
  return rows[0] ?? null;
}

export async function getBibliotecaCDD(instId: string): Promise<BibliotecaCDD[]> {
  const rows = await fetchAll<Raw>('vertice_eorbit_biblioteca_cdd', { instituicao_id: instId }, 'quantidade');
  return rows.map(r => ({
    id: num(r.id), codigo_cdd: str(r.codigo_cdd ?? r.area_cdd), descricao: str(r.descricao ?? r.area_cdd),
    quantidade: num(r.quantidade), instituicao_id: str(r.instituicao_id),
  }));
}

export async function getBibliotecaDecada(instId: string): Promise<BibliotecaDecada[]> {
  return fetchAll<BibliotecaDecada>('vertice_eorbit_biblioteca_decada', { instituicao_id: instId }, 'decada');
}
