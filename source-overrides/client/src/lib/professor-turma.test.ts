import { describe, expect, it } from 'vitest';
import {
  buildCourseBatches, classLabel, filterOffers, isAllocationSheet, isTeacherSheet,
  parseAllocationRows, sharedOfferIds, suggestCourse, type Offer,
} from './professor-turma';

const row = (over: Record<string, unknown> = {}) => ({
  Curso: 'CURSO A', 'Período': '1º', Turma: 'CA-1A2026/02', Disciplina: 'DISCIPLINA UM',
  Professor: 'DOCENTE SINTÉTICO', 'Matrícula': '10', 'Cód. vínculo': '900', ...over });
const teacher = { Professor: 'Docente Sintético', 'Código principal (proposto)': '10',
  'Outros códigos a unificar': '11, 12', 'Coordenação no cadastro': 'GRADUAÇÃO', 'E-mail': 'a@exemplo.test' };

describe('planilha de alocação', () => {
  it('reconhece a aba ativa e nunca a de vínculos retirados', () => {
    expect(isAllocationSheet([row()])).toBe(true);
    expect(isAllocationSheet([{ ...row(), 'Motivo da retirada na limpeza': 'teste' }])).toBe(false);
    expect(isTeacherSheet([teacher])).toBe(true);
    expect(isAllocationSheet([teacher])).toBe(false);
  });
  it('lê vínculo, período, semestre e unifica os códigos do docente', () => {
    const r = parseAllocationRows([row(), row({ 'Cód. vínculo': 901, 'Matrícula': '13', Turma: 'CA-2A-2026/02' })], [teacher]);
    expect(r.semester).toBe('2026/2');
    expect(r.problems).toEqual([]);
    expect(r.allocations[0]).toMatchObject({ period: 1, allocationCode: '900', teacherName: 'DOCENTE SINTÉTICO' });
    expect(r.teachers).toEqual([{ name: 'Docente Sintético', email: 'a@exemplo.test', coordination: 'GRADUAÇÃO', codes: ['10', '11', '12', '13'] }]);
  });
  it('linha incompleta e código repetido viram problema, não somem', () => {
    const r = parseAllocationRows([row(), row(), row({ Professor: '', 'Cód. vínculo': '902' })], []);
    expect(r.allocations).toHaveLength(1);
    expect(r.problems).toEqual(['Linha 3: código de vínculo 900 repetido.', 'Linha 4: falta professor.']);
  });
  it('semestres divergentes não são adivinhados', () => {
    expect(parseAllocationRows([row(), row({ 'Cód. vínculo': '2', Turma: 'CA-1A2026/01' })], []).semester).toBe('');
  });
});

describe('suggestCourse', () => {
  const c = (id: string, name: string, hasPublishedMatrix = true) => ({ id, name, hasPublishedMatrix });
  it('nome igual e repetido: vale o único com matriz publicada', () => {
    expect(suggestCourse('ENFERMAGEM', [c('1', 'Enfermagem', false), c('2', 'ENFERMAGEM')])).toEqual({ courseId: '2', exact: true });
    expect(suggestCourse('GESTÃO', [c('1', 'GESTÃO'), c('2', 'GESTÃO')])).toBeNull();
  });
  it('nome parecido é só sugestão', () => {
    expect(suggestCourse('DIREITO', [c('1', 'Direito – Bacharelado'), c('2', 'Direito Público', false)])).toEqual({ courseId: '1', exact: false });
    expect(suggestCourse('MÚSICA', [c('1', 'Direito')])).toBeNull();
  });
});

describe('pacotes por curso', () => {
  it('separa por curso, leva só os docentes do curso e declara o que ficou fora', () => {
    const file = parseAllocationRows([row(), row({ Curso: 'CURSO B', 'Cód. vínculo': '2', Professor: 'OUTRO' })], [teacher]);
    const { batches, unmapped } = buildCourseBatches(file, { 'CURSO A': 'a' });
    expect(batches).toHaveLength(1);
    expect(batches[0]).toMatchObject({ courseId: 'a', courseNames: ['CURSO A'] });
    expect(batches[0].teachers).toHaveLength(1);
    expect(unmapped).toEqual(['CURSO B']);
  });
});

const offer = (id: string, over: Partial<Offer> = {}): Offer => ({
  id, semester: '2026/2', courseId: 'a', courseName: 'Curso A', period: 1, classCode: 'CA-1A2026/02',
  disciplineName: 'Disciplina Um', teacherId: id, teacherName: `Docente ${id}`, teacherRegistered: true,
  allocationCode: id, status: 'automatico', reason: null, hoursMin: 60, hoursMax: 60, candidates: null, updatedAt: '', ...over });
describe('lista', () => {
  const list = [offer('1'), offer('2', { disciplineName: 'DISCIPLINA  UM' }), offer('3', { classCode: 'CA-1B2026/02', status: 'pendencia', teacherRegistered: false })];
  it('aponta mais de um vínculo na mesma turma e disciplina', () => {
    expect([...sharedOfferIds(list)]).toEqual(['1', '2']);
  });
  it('filtra por visão e busca sem acento', () => {
    const base = { query: '', courseId: '', classCode: '', view: 'todas' as const };
    const shared = sharedOfferIds(list);
    expect(filterOffers(list, { ...base, view: 'pendencia' }, shared).map(o => o.id)).toEqual(['3']);
    expect(filterOffers(list, { ...base, view: 'titularidade' }, shared)).toHaveLength(2);
    expect(filterOffers(list, { ...base, view: 'sem_cadastro' }, shared)).toHaveLength(1);
    expect(filterOffers(list, { ...base, query: 'docente 2' }, shared).map(o => o.id)).toEqual(['2']);
  });
  it('rótulo da turma sem o semestre', () => {
    expect(['DIR-2B2026/02', 'ENF-2A-2026/02', 'EST-COS2A2026/02-MIG', null].map(classLabel)).toEqual(['DIR-2B', 'ENF-2A', 'EST-COS2A-MIG', '—']);
  });
});
