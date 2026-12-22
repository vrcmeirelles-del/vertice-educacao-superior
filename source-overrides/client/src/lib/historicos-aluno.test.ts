import { describe, expect, it } from 'vitest';
import { addSemesters, admissionSemesterFromText, computeJubilamentoControl, computeStudentStats, computeTrajectory, countSemestersInclusive, extractPdfText, extractPdfTextByPosition, matchEntries, parseEorbitDetailedTranscript, parseEorbitTranscript, parseTranscriptText, regularDurationSemesters, semesterFromDateBR } from '@/lib/historicos-aluno';
import { parseEorbitMatrixText } from '@/lib/eorbit-matriz';
import type { MatrixComponentInput } from '@/lib/matrizes-integralizacao';

const comp = (code: string, name: string, hoursTotal: number, period = 1): MatrixComponentInput => ({
  code, name, period, kind: 'obrigatoria', hoursTotal, repeatable: false, sortOrder: 1, prerequisites: [] });
const TEXT = [
  'Aluno: Maria Exemplo', 'Matrícula: 02700123', 'Curso: Direito',
  'Ingresso: 2023/1', 'Forma de ingresso: Vestibular', 'CH cursada: 180',
  '1 2023/1 D01 Introdução ao Direito 60 8,5 AD',
  '1 2023/1 D02 Direito Civil I 60 7,0 EQ',
  '2 2023/2 D99 Disciplina Divergente 60 - AC',
  '2 2023/2 D03 Direito Penal I 60 4,0 RN',
].join('\n');

describe('histórico do aluno', () => {
  it('lê cabeçalho e linhas do texto nativo', () => {
    const p = parseTranscriptText(TEXT);
    expect(p.studentName).toBe('Maria Exemplo');
    expect(p.enrollment).toBe('02700123');
    expect(p.declaredCompletedHours).toBe(180);
    expect(p.entries).toHaveLength(4);
    expect(p.entries[0]).toMatchObject({ code: 'D01', hours: 60, grade: 8.5, situation: 'AD' });
    // Layout genérico não declara faltas: absences null, sem invenção.
    expect(p.entries.every(e => e.absences === null)).toBe(true);
    // Snapshot: média das notas lançadas (8,5; 7,0; 4,0 — o AC sem nota fica
    // fora) = 6,5; reprovações: só o RN = 1.
    expect(p.overallAverage).toBe(6.5);
    expect(p.failureCount).toBe(1);
  });
  it('extrai texto de PDF sintético com stream comprimido', async () => {
    const content = 'BT /F1 12 Tf (1 2023/1 D01 Introducao ao Direito 60 8,5 AD) Tj ET';
    const stream = new Blob([content]).stream().pipeThrough(new CompressionStream('deflate'));
    const compressed = new Uint8Array(await new Response(stream).arrayBuffer());
    const head = new TextEncoder().encode('%PDF-1.4\n1 0 obj<</Length 999/Filter/FlateDecode>>stream\n');
    const tail = new TextEncoder().encode('\nendstream endobj %%EOF');
    const pdf = new Uint8Array(head.length + compressed.length + tail.length);
    pdf.set(head); pdf.set(compressed, head.length); pdf.set(tail, head.length + compressed.length);
    const text = await extractPdfText(pdf.buffer);
    expect(parseTranscriptText(text).entries).toHaveLength(1);
  });
  it('casamento lógico automático e divergente em pendência', () => {
    const components = [comp('D01', 'Introdução ao Direito', 60), comp('CMP-002', 'Direito Civil I', 60),
      comp('D03', 'Direito Penal I', 60, 2)];
    const matches = matchEntries(parseTranscriptText(TEXT).entries, components);
    expect(matches.map(m => m.status)).toEqual(['automatico', 'automatico', 'pendencia', 'automatico']);
    expect(matches[1].rule).toBe('nome_ch');
  });
  it('extrai texto de PDF Type0/CID (hex + ToUnicode, impressão do navegador)', async () => {
    const cmap = [
      '/CIDInit /ProcSet findresource begin', '12 dict begin', 'begincmap',
      '1 begincodespacerange', '<0000> <FFFF>', 'endcodespacerange',
      '3 beginbfchar', '<0001> <0041>', '<0002> <0042>', '<0003> <0020>', 'endbfchar',
      '1 beginbfrange', '<0010> <0012> <0030>', 'endbfrange', 'endcmap',
    ].join('\n');
    const content = 'BT /F1 12 Tf <00010002> Tj ET\nBT /F1 12 Tf [<00100011> 120 <0012>] TJ ET';
    const enc = new TextEncoder();
    const pdf = [
      '%PDF-1.4',
      '1 0 obj<</Type /Catalog /Pages 2 0 R>>endobj',
      '2 0 obj<</Type /Page /Resources <</Font <</F1 3 0 R>>>> /Contents 6 0 R>>endobj',
      '3 0 obj<</Type /Font /Subtype /Type0 /BaseFont /Teste /Encoding /Identity-H /DescendantFonts [4 0 R] /ToUnicode 5 0 R>>endobj',
      '4 0 obj<</Type /Font /Subtype /CIDFontType2 /BaseFont /Teste>>endobj',
      `5 0 obj<</Length ${enc.encode(cmap).length}>>stream\n${cmap}\nendstream endobj`,
      `6 0 obj<</Length ${enc.encode(content).length}>>stream\n${content}\nendstream endobj`,
      '%%EOF',
    ].join('\n');
    const bytes = enc.encode(pdf);
    const text = await extractPdfText(bytes.buffer as ArrayBuffer);
    expect(text).toContain('AB');
    expect(text).toContain('012');
    expect(parseTranscriptText(text).entries).toHaveLength(0);
  });
  it('trajetória: integralizada, percentual e o que falta', () => {
    const components = [comp('D01', 'Introdução ao Direito', 60), comp('CMP-002', 'Direito Civil I', 60),
      comp('D03', 'Direito Penal I', 60, 2), comp('D04', 'Direito Processual I', 60, 2)];
    const entries = parseTranscriptText(TEXT).entries;
    const traj = computeTrajectory(components, entries, matchEntries(entries, components));
    expect(traj.completedHours).toBe(120);
    expect(traj.percent).toBe(50);
    expect(traj.remainingHours).toBe(120);
    expect(traj.missing.map(m => m.code)).toEqual(['D03', 'D04']);
    expect(traj.pendingCount).toBe(1);
    expect(traj.byCategory.equivalente.hours).toBe(60);
  });
});

/**
 * Fixture anonimizada do Histórico Escolar do e-ORBIT: uma célula por linha,
 * como a extração de texto nativo entrega. Nome e matrícula são fictícios;
 * disciplinas, códigos, CH e médias reproduzem o layout real do documento.
 */
const EORBIT_CELL_LINES = [
  'Histórico Escolar',
  'Estabelecimento:', 'CENTRO UNIVERSITÁRIO ITOP - UNITOP',
  'MATRÍCULA:', '00000000',
  'ALUNO:', 'ALUNO EXEMPLO DA SILVA',
  'DATA NASCIMENTO:', '01/01/2000',
  'CURSO:', 'DIREITO',
  'HABILITAÇÃO:', 'HABILITAÇÃO EM DIREITO',
  'TIPO:', 'BACHARELADO',
  'MODALIDADE:', 'PRESENCIAL',
  'CARGA HORÁRIA:', '3780',
  'DATA DE INGRESSO:', 'DEZEMBRO de 2025',
  'FORMA DE INGRESSO:', 'VESTIBULAR',
  'PERÍODO', 'ANO/SEMESTRE', 'DISCIPLINA', 'CÓDIGO', 'CH', 'MÉDIA', 'SITUAÇÃO',
  '1º', '2026/01', 'CIÊNCIA POLÍTICA E TEORIA GERAL DO ESTADO', 'D01', '60', '7.8', 'AD',
  '1º', '2026/01', 'FUNDAMENTOS DA FILOSOFIA, SOCIOLOGIA E ANTROPOLOGIA JURÍDICA', 'D02', '60', '8.8', 'AD',
  '1º', '2026/01', 'INTRODUÇÃO AO ESTUDO DO DIREITO', 'D03', '60', '8.3', 'AD',
  '1º', '2026/01', 'LINGUAGEM JURÍDICA E ASPECTOS METODOLÓGICOS DA PESQUISA CIENTÍFICA', 'D04', '60', '9.5', 'AD',
  '1º', '2026/01', 'PROJETO INTEGRADOR I (CE)', 'D05', '60', '10.0', 'AD',
  '2º', '2026/02', 'DIREITO CIVIL I (PARTE GERAL)', 'D06', '60', '7.0', 'AD',
  '2º', '2026/02', 'DIREITO CONSTITUCIONAL I', 'D07', '60', '9.1', 'AD',
  '2º', '2026/02', 'DIREITO DIGITAL E TECONOLOGIAS EMERGENTES', 'D08', '60', '7.0', 'AD',
  '2º', '2026/02', 'DIREITO PENAL I (TEORIA DO CRIME)', 'D09', '60', '7.9', 'AD',
  '2º', '2026/02', 'PROJETO INTEGRADOR II (CE)', 'D10', '60', '10.0', 'AD',
  'CARGA HORÁRIA CURSADA:', '600',
  'SITUAÇÃO DO ACADÊMICO(A):', 'MATRICULADO',
  'Legenda:', 'CR - Cursando; AD - Aprovado direto; AF - Aprovado após prova final; TR - Trancado; AC - Dispensado - Aproveitamento de créditos; EQ - Equivalência.',
];

describe('histórico do e-ORBIT', () => {
  it('lê cabeçalho por rótulos e as 10 disciplinas (célula por linha)', () => {
    const p = parseTranscriptText(EORBIT_CELL_LINES.join('\n'));
    expect(p.studentName).toBe('ALUNO EXEMPLO DA SILVA');
    expect(p.enrollment).toBe('00000000');
    expect(p.courseName).toBe('DIREITO');
    expect(p.entryMode).toBe('VESTIBULAR');
    expect(p.declaredTotalHours).toBe(3780);
    expect(p.declaredCompletedHours).toBe(600);
    expect(p.entries).toHaveLength(10);
    expect(p.entries.map(e => e.code)).toEqual(['D01', 'D02', 'D03', 'D04', 'D05', 'D06', 'D07', 'D08', 'D09', 'D10']);
    expect(p.entries[0]).toMatchObject({ period: 1, semester: '2026/1', hours: 60, grade: 7.8, situation: 'AD' });
    expect(p.entries[9]).toMatchObject({ period: 2, semester: '2026/2', grade: 10 });
    // O layout simples (hist) não tem coluna de faltas: absences null.
    expect(p.entries.every(e => e.absences === null)).toBe(true);
    // Snapshot de ingresso: "DATA DE INGRESSO: DEZEMBRO de 2025" → 2025/2.
    // O semestre das disciplinas NÃO muda: é o declarado na coluna
    // ANO/SEMESTRE do documento. Sem data de emissão na fixture, os
    // semestres de vínculo ficam null.
    expect(p.entrySemester).toBe('2025/2');
    expect(p.referenceSemester).toBe('');
    expect(p.enrollmentSemesters).toBeNull();
    expect(p.warnings).toEqual([]);
  });

  it('lê a forma de linha única da mesma impressão', () => {
    const lines = [
      'MATRÍCULA: 00000000 ALUNO: ALUNO EXEMPLO DA SILVA',
      'CURSO: DIREITO CARGA HORÁRIA: 3780',
      '1º 2026/01 CIÊNCIA POLÍTICA E TEORIA GERAL DO ESTADO D01 60 7.8 AD',
      '2º 2026/02 DIREITO CIVIL I (PARTE GERAL) D06 60 7,0 AD',
      'CARGA HORÁRIA CURSADA: 120',
    ];
    const p = parseTranscriptText(lines.join('\n'));
    expect(p.entries).toHaveLength(2);
    expect(p.entries[0]).toMatchObject({ code: 'D01', semester: '2026/1', grade: 7.8 });
    expect(p.entries[1]).toMatchObject({ code: 'D06', semester: '2026/2', grade: 7 });
    expect(p.declaredTotalHours).toBe(3780);
    expect(p.declaredCompletedHours).toBe(120);
  });

  it('mapeia siglas da legenda do e-ORBIT sem inventar aproveitamento', () => {
    const lines = [...EORBIT_CELL_LINES.slice(0, 27),
      '3º', '2026/03'.replace('03', '01'), 'DISCIPLINA EM CURSO', 'D11', '60', '-', 'CR',
      '3º', '2026/01', 'DISCIPLINA TRANCADA', 'D12', '60', '-', 'TR'];
    const parsed = parseEorbitTranscript(lines);
    expect(parsed?.entries).toHaveLength(2);
    expect(parsed?.entries[0]).toMatchObject({ situation: 'CU', sourceSituation: 'CR', grade: null });
    // TR no e-ORBIT é Trancado: não vira "transferência" aproveitada.
    expect(parsed?.entries[1]).toMatchObject({ situation: 'OU', sourceSituation: 'TR' });
  });

  it('o layout simples (hist) não é capturado pelo parser detalhado (hisd)', () => {
    expect(parseEorbitDetailedTranscript(EORBIT_CELL_LINES)).toBeNull();
  });

  it('casa com a matriz oficial do e-ORBIT por código exato; total divergente fica visível', () => {
    const grid = parseEorbitMatrixText([
      'GRADE CURRICULAR VERSÃO 02 DO CURSO DE DIREITO',
      '01 (D01) CIÊNCIA POLÍTICA E TEORIA GERAL DO ESTADO 1º Per. 60',
      '02 (D02) FUNDAMENTOS DA FILOSOFIA, SOCIOLOGIA E ANTROPOLOGIA JURÍDICA 1º Per. 60',
    ].join('\n'));
    const p = parseTranscriptText(EORBIT_CELL_LINES.join('\n'));
    const matches = matchEntries(p.entries, grid!.components);
    expect(matches[0]).toMatchObject({ status: 'automatico', rule: 'codigo_exato', componentCode: 'D01' });
    expect(matches[1]).toMatchObject({ status: 'automatico', rule: 'codigo_exato', componentCode: 'D02' });
    // 3.780h declaradas no histórico × 3.690h da matriz oficial: a divergência
    // é exibida na pré-visualização (componente), nunca corrigida no parser.
    expect(p.declaredTotalHours).toBe(3780);
  });
});

/**
 * Fixture anonimizada do Histórico Escolar DETALHADO do e-ORBIT (hisd):
 * uma célula por linha, com rótulos e nomes fatiados em fragmentos que se
 * completam sem espaço, como a extração nativa da impressão entrega.
 * Nome e matrícula são fictícios; códigos, CH e notas reproduzem o layout
 * real (código antes do nome, MÉDIA como 4ª coluna de notas, AC sem FALTAS
 * e com a sigla fatiada em "A"+"C", rodapé "CARGA HORÁRIA"+"CURSADA:" em
 * fragmentos com o valor depois).
 */
const EORBIT_DETAILED_CELL_LINES = [
  'HIS', 'T', 'ÓRICO ESCOLAR',
  'MA', 'TRÍCULA:', '00000001',
  'ALUNO:', 'ALUNO EXEMPLO DA SIL', 'V', 'A',
  'CPF:', '000.000.000-00',
  'FORMA', 'INGRESSO:', 'VES', 'TIBULAR',
  'CURSO:', 'DIREIT', 'O',
  'TIPO', 'CURSO:', 'BACHARELADO',
  'MODALIDADE:', 'PRESENCIAL',
  'CAR', 'GA HORÁRIA:', '3780',
  'PERÍODO', 'CÓDIGO', 'DISCIPLINA', 'TIPO', 'CRÉDIT', 'OS', 'C.H.',
  '1º', 'NV', 'A', '2º', 'NV', 'A', 'NEF', 'MÉDIA', 'F', 'AL', 'T', 'AS', 'SITU', 'AÇÃ', 'O',
  '1º', 'D01', 'CIÊNCIA POLÍTICA E TEORIA GERAL DO ES', 'T', 'ADO', 'Reg', '18', '60', '7.4', '8.8', '-', '8.1', '6', 'AD',
  '1º', 'D02', 'FUND', 'AMENT', 'OS DA FILOSOFIA', 'Reg', '18', '60', '-', '-', '-', '7.5', 'A', 'C',
  '2º', 'D06', 'DIREITO CIVIL I (PARTE GERAL)', 'Reg', '18', '60', '-', '-', '-', '-', '0', 'TR',
  'CAR', 'GA HORÁRIA', 'CURS', 'AD', 'A:', '180',
  'SITU', 'AÇÃ', 'O DO', 'ACADÊMICO:', 'MATRICULADO',
  'LEGENDA:', 'CR - Cursando; AD - Aprovado direto; AC - Dispensado - Aproveitamento de créditos; TR - Trancado.',
];

describe('histórico DETALHADO do e-ORBIT (hisd)', () => {
  it('lê cabeçalho fatiado e as disciplinas (código antes do nome, MÉDIA é a 4ª nota)', () => {
    const p = parseTranscriptText(EORBIT_DETAILED_CELL_LINES.join('\n'));
    expect(p.studentName).toBe('ALUNO EXEMPLO DA SILVA');
    expect(p.enrollment).toBe('00000001');
    expect(p.courseName).toBe('DIREITO');
    expect(p.entryMode).toBe('VESTIBULAR');
    expect(p.declaredTotalHours).toBe(3780);
    // Rodapé fatiado: "CARGA HORÁRIA" + "CURSADA:" em fragmentos, valor depois.
    expect(p.declaredCompletedHours).toBe(180);
    expect(p.entries).toHaveLength(3);
    // Parciais 7.4/8.8 e NEF "-" vêm antes: a nota gravada é a MÉDIA (8.1).
    expect(p.entries[0]).toMatchObject({ period: 1, semester: null, code: 'D01', hours: 60, grade: 8.1, situation: 'AD' });
    expect(p.entries[0].name).toBe('CIÊNCIA POLÍTICA E TEORIA GERAL DO ESTADO');
    // FALTAS da âncora é persistida: D01 tem 6 faltas declaradas.
    expect(p.entries[0].absences).toBe(6);
    // AC: sem FALTAS na fonte e com a sigla fatiada ("A"+"C"); média 7.5.
    expect(p.entries[1]).toMatchObject({ code: 'D02', hours: 60, grade: 7.5, situation: 'AC' });
    expect(p.entries[1].absences).toBeNull();
    // TR do e-ORBIT é Trancado: vira OU com a sigla original preservada;
    // a linha traz FALTAS 0, que é dado da fonte e é gravado.
    expect(p.entries[2]).toMatchObject({ code: 'D06', grade: null, situation: 'OU', sourceSituation: 'TR' });
    expect(p.entries[2].absences).toBe(0);
    // Snapshot do hisd: média de 8,1 e 7,5 (D06 sem nota fica fora) = 7,8;
    // nenhuma reprovação (TR/OU não conta).
    expect(p.overallAverage).toBe(7.8);
    expect(p.failureCount).toBe(0);
    // Esta fixture NÃO traz DATA DE INGRESSO: sem ingresso legível, o
    // semestre das disciplinas fica null e a importação avisa — nada é
    // derivado nem os semestres de vínculo são calculados.
    expect(p.entrySemester).toBe('');
    expect(p.enrollmentSemesters).toBeNull();
    expect(p.warnings).toEqual([
      'Data de ingresso não legível no histórico: o semestre das disciplinas sem termo declarado ficou em branco e os semestres de vínculo não foram calculados (nada foi inventado).',
    ]);
  });

  it('lê a forma de linha única do mesmo relatório detalhado', () => {
    const lines = [
      'HISTÓRICO ESCOLAR DETALHADO',
      'MATRÍCULA: 00000002 ALUNO: ALUNA EXEMPLO DE SOUZA',
      'CURSO: DIREITO CARGA HORÁRIA: 3780',
      'PERÍODO CÓDIGO DISCIPLINA TIPO CRÉDITOS C.H. 1º NVA 2º NVA NEF MÉDIA FALTAS SITUAÇÃO',
      '1º D01 CIÊNCIA POLÍTICA E TEORIA GERAL DO ESTADO Reg 18 60 7.4 8.8 - 8.1 6 AD',
      '1º DIR08 HISTÓRIA DO DIREITO Reg 9 30 - - - 7.0 AC',
      'CARGA HORÁRIA CURSADA: 90',
    ];
    const p = parseTranscriptText(lines.join('\n'));
    expect(p.enrollment).toBe('00000002');
    expect(p.courseName).toBe('DIREITO');
    expect(p.declaredTotalHours).toBe(3780);
    expect(p.declaredCompletedHours).toBe(90);
    expect(p.entries).toHaveLength(2);
    expect(p.entries[0]).toMatchObject({ code: 'D01', hours: 60, grade: 8.1, situation: 'AD' });
    expect(p.entries[0].absences).toBe(6);
    expect(p.entries[1]).toMatchObject({ code: 'DIR08', hours: 30, grade: 7, situation: 'AC' });
    // Linha AC sem a coluna FALTAS preenchida: absences null.
    expect(p.entries[1].absences).toBeNull();
  });

  it('casa as disciplinas do hisd com a matriz por código exato', () => {
    const components = [comp('D01', 'Ciência Política e Teoria Geral do Estado', 60),
      comp('D02', 'Fundamentos da Filosofia', 60), comp('D06', 'Direito Civil I (Parte Geral)', 60, 2)];
    const p = parseTranscriptText(EORBIT_DETAILED_CELL_LINES.join('\n'));
    const matches = matchEntries(p.entries, components);
    expect(matches.map(m => m.status)).toEqual(['automatico', 'automatico', 'automatico']);
    expect(matches.every(m => m.rule === 'codigo_exato')).toBe(true);
  });

  it('registro a salvar: hisd sem data de ingresso legível grava semester null (sem termo inventado); hist mantém o semestre da fonte', () => {
    // A regra do banco (migração do semestre opcional) é: semester NULL é
    // aceito; valor preenchido precisa casar com AAAA/1 ou AAAA/2. Antes da
    // correção o hisd enviava '' e a confirmação violava a check
    // vertice_student_transcript_entries_semester_check em produção.
    // Com a data de ingresso legível, o hisd passa a gravar o semestre
    // DERIVADO (ver describe próprio); esta fixture não a traz.
    const dbAccepts = (semester: string | null) => semester === null || /^\d{4}\/[12]$/.test(semester);
    const detailed = parseTranscriptText(EORBIT_DETAILED_CELL_LINES.join('\n'));
    expect(detailed.entries.length).toBeGreaterThan(0);
    expect(detailed.entries.every(e => e.semester === null)).toBe(true);
    expect(detailed.entries.every(e => dbAccepts(e.semester))).toBe(true);
    // O payload da RPC viaja em JSON: null precisa sobreviver à serialização
    // (a RPC lê e->>'semester', que devolve NULL no banco para JSON null).
    const payload = JSON.parse(JSON.stringify({ entries: detailed.entries })) as typeof detailed;
    expect(payload.entries.every(e => e.semester === null)).toBe(true);
    // Layout simples (hist): o semestre vem da coluna ANO/SEMESTRE do próprio
    // documento e continua gravado como antes, nunca null.
    const simple = parseTranscriptText(EORBIT_CELL_LINES.join('\n'));
    expect(simple.entries.length).toBeGreaterThan(0);
    expect(simple.entries.every(e => dbAccepts(e.semester))).toBe(true);
    expect(simple.entries[0].semester).toBe('2026/1');
    expect(simple.entries[9].semester).toBe('2026/2');
  });

  it('registro a salvar: faltas, média global e reprovações sobrevivem ao payload JSON da RPC', () => {
    // A regra do banco (migração das faltas/média/reprovações): absences é
    // NULL ou inteiro >= 0; overall_average é NULL ou 0..10 com 2 casas.
    const detailed = parseTranscriptText(EORBIT_DETAILED_CELL_LINES.join('\n'));
    const payload = JSON.parse(JSON.stringify({
      entries: detailed.entries, overallAverage: detailed.overallAverage, failureCount: detailed.failureCount,
    })) as typeof detailed & { overallAverage: number | null; failureCount: number };
    expect(payload.entries.every(e => e.absences === null
      || (Number.isInteger(e.absences) && (e.absences as number) >= 0))).toBe(true);
    expect(payload.entries[0].absences).toBe(6);
    expect(payload.overallAverage).toBe(7.8);
    expect(payload.failureCount).toBe(0);
  });

  it('trajetória com disciplinas sem semestre (hisd): agrupa sem quebrar', () => {
    const components = [comp('D01', 'Ciência Política e Teoria Geral do Estado', 60),
      comp('D02', 'Fundamentos da Filosofia', 60), comp('D06', 'Direito Civil I (Parte Geral)', 60, 2)];
    const p = parseTranscriptText(EORBIT_DETAILED_CELL_LINES.join('\n'));
    const traj = computeTrajectory(components, p.entries, matchEntries(p.entries, components));
    // D01 aprovada (60h) + D02 aproveitada (60h); D06 trancada (OU) não conta.
    expect(traj.completedHours).toBe(120);
    expect(traj.bySemester).toEqual([{ semester: 'não informado', count: 2, hours: 120 }]);
  });
});

/**
 * Código FATIADO no fluxo do hisd (auditoria de semestres 2026-12-21, G1):
 * a célula do código sai em fragmentos consecutivos e nenhuma metade,
 * sozinha, é código válido — o parser descartava a disciplina inteira
 * (1.824 perdidas em 529 históricos do corpus real). Padrões reais
 * anonimizados: "F"+"ARM07" (Farmácia), "MA"+"T04" (Matemática), código
 * numérico "1"+"1", dígito do sufixo migrado para o nome ("E1"+"1" = E11,
 * lido antes como código E1 e nome "1BIOSSEGURANÇA…") e fatiamento
 * profundo "B1"+"151"+"13" = B115113 (Fisioterapia).
 */
const EORBIT_DETAILED_SLICED_CODE_LINES = [
  'HISTÓRICO ESCOLAR',
  'MA', 'TRÍCULA:', '00000003',
  'ALUNO:', 'ALUNA EXEMPLO DE SOUZA',
  'CPF:', '000.000.000-00',
  'FORMA', 'INGRESSO:', 'VESTIBULAR',
  'CURSO:', 'FARMÁCIA',
  'TIPO', 'CURSO:', 'BACHARELADO',
  'MODALIDADE:', 'PRESENCIAL',
  'CAR', 'GA HORÁRIA:', '4031',
  'PERÍODO', 'CÓDIGO', 'DISCIPLINA', 'TIPO', 'CRÉDIT', 'OS', 'C.H.',
  '1º', 'NV', 'A', '2º', 'NV', 'A', 'NEF', 'MÉDIA', 'F', 'AL', 'T', 'AS', 'SITU', 'AÇÃ', 'O',
  '1º', 'F', 'ARM07', 'QUÍMICA ANALÍTICA', 'Reg', '18', '68', '7.0', '8.0', '-', '7.5', '0', 'AD',
  '5º', 'MA', 'T04', 'CÁLCULO I', 'Reg', '18', '120', '9.0', '9.0', '-', '9.0', '0', 'AD',
  '2º', 'E1', '1', 'BIOSSEGURANÇA', 'Reg', '9', '34', '8.0', '8.0', '-', '8.0', '0', 'AD',
  '2º', 'B1', '151', '13', 'ANATOMOFISIOLOGIA II', 'Reg', '27', '102', '7.0', '8.4', '-', '7.7', '4', 'AD',
  '1º', '1', '1', 'MATEMÁTICA BÁSICA', 'Reg', '9', '34', '10.0', '10.0', '-', '10.0', '0', 'AD',
  '1º', 'E01', 'ANATOMIA HUMANA', 'Reg', '27', '102', '7.3', '8.5', '-', '7.9', '0', 'AD',
  '1º', 'B01', 'CITOLOGIA', 'Reg', '27', '102', '-', '-', '-', '-', '1', '16', 'RF',
  'CAR', 'GA HORÁRIA', 'CURS', 'AD', 'A:', '560',
];

describe('hisd: código fatiado no fluxo (auditoria G1)', () => {
  it('recompõe o código fatiado e recupera as disciplinas antes descartadas', () => {
    const p = parseTranscriptText(EORBIT_DETAILED_SLICED_CODE_LINES.join('\n'));
    expect(p.enrollment).toBe('00000003');
    expect(p.entries.map(e => [e.period, e.code])).toEqual([
      [1, 'FARM07'], [5, 'MAT04'], [2, 'E11'], [2, 'B115113'], [1, '11'], [1, 'E01'], [1, 'B01'],
    ]);
    // O dígito migrado volta ao código: o nome não carrega o "1" espúrio.
    expect(p.entries[2].name).toBe('BIOSSEGURANÇA');
    expect(p.entries[2]).toMatchObject({ hours: 34, grade: 8.0, situation: 'AD' });
    // Fatiamento profundo: nome começa no fragmento alfabético, sem dígitos.
    expect(p.entries[3].name).toBe('ANATOMOFISIOLOGIA II');
    expect(p.entries[3].absences).toBe(4);
    // Código intacto vizinho não é alterado pela recomposição.
    expect(p.entries[5]).toMatchObject({ code: 'E01', name: 'ANATOMIA HUMANA', hours: 102 });
    // Cauda com FALTAS fatiada "1"+"16" = 116 (padrão real da Biomedicina,
    // código B01): sem a âncora do fatiamento a disciplina era descartada.
    expect(p.entries[6]).toMatchObject({ code: 'B01', name: 'CITOLOGIA', hours: 102, situation: 'RF' });
    expect(p.entries[6].absences).toBe(116);
  });
});

describe('código com prefixo alfabético longo (LIBRA01) nos históricos', () => {
  // Mesmo defeito corrigido no parser de matrizes (PR #377): os padrões de
  // código dos históricos limitavam o prefixo alfabético a 4 letras, e a
  // disciplina LIBRA01 (LIBRAS — prefixo LIBRA, 5 letras) era descartada
  // em silêncio na importação, nos dois layouts (hist simples e hisd) e
  // nas duas formas de cada um (célula por linha e linha única), além do
  // formato genérico de texto colado.
  it('hisd célula por linha: lê a LIBRA01 como as demais disciplinas', () => {
    const end = EORBIT_DETAILED_CELL_LINES.indexOf('TR') + 1;
    const lines = [...EORBIT_DETAILED_CELL_LINES.slice(0, end),
      '2º', 'LIBRA01', 'LIBRAS – LÍNGUA BRASILEIRA DE SINAIS', 'Reg', '18', '68', '-', '-', '-', '8.0', '4', 'AD',
      ...EORBIT_DETAILED_CELL_LINES.slice(end)];
    const p = parseTranscriptText(lines.join('\n'));
    expect(p.entries).toHaveLength(4);
    expect(p.entries[3]).toMatchObject({ period: 2, code: 'LIBRA01', hours: 68, grade: 8, situation: 'AD' });
    expect(p.entries[3].name).toBe('LIBRAS – LÍNGUA BRASILEIRA DE SINAIS');
    expect(p.entries[3].absences).toBe(4);
  });

  it('hisd linha única: lê a LIBRA01', () => {
    const lines = [
      'HISTÓRICO ESCOLAR DETALHADO',
      'MATRÍCULA: 00000003 ALUNO: ALUNO EXEMPLO DA SILVA',
      'CURSO: AGRONOMIA CARGA HORÁRIA: 4482',
      'PERÍODO CÓDIGO DISCIPLINA TIPO CRÉDITOS C.H. 1º NVA 2º NVA NEF MÉDIA FALTAS SITUAÇÃO',
      '7º LIBRA01 LIBRAS – LÍNGUA BRASILEIRA DE SINAIS Reg 18 68 - - - 8.0 4 AD',
      'CARGA HORÁRIA CURSADA: 68',
    ];
    const p = parseTranscriptText(lines.join('\n'));
    expect(p.entries).toHaveLength(1);
    expect(p.entries[0]).toMatchObject({ period: 7, code: 'LIBRA01', hours: 68, grade: 8, situation: 'AD' });
    expect(p.entries[0].absences).toBe(4);
  });

  it('hist simples célula por linha: lê a LIBRA01', () => {
    const cut = EORBIT_CELL_LINES.indexOf('CARGA HORÁRIA CURSADA:');
    const lines = [...EORBIT_CELL_LINES.slice(0, cut),
      '2º', '2026/02', 'LIBRAS – LÍNGUA BRASILEIRA DE SINAIS', 'LIBRA01', '68', '8.0', 'AD',
      ...EORBIT_CELL_LINES.slice(cut)];
    const p = parseTranscriptText(lines.join('\n'));
    expect(p.entries).toHaveLength(11);
    expect(p.entries[10]).toMatchObject({ period: 2, semester: '2026/2', code: 'LIBRA01', hours: 68, grade: 8, situation: 'AD' });
  });

  it('hist simples linha única: lê a LIBRA01', () => {
    const lines = [
      'MATRÍCULA: 00000000 ALUNO: ALUNO EXEMPLO DA SILVA',
      'CURSO: AGRONOMIA CARGA HORÁRIA: 4482',
      '2º 2026/02 LIBRAS – LÍNGUA BRASILEIRA DE SINAIS LIBRA01 68 8.0 AD',
      'CARGA HORÁRIA CURSADA: 68',
    ];
    const p = parseTranscriptText(lines.join('\n'));
    expect(p.entries).toHaveLength(1);
    expect(p.entries[0]).toMatchObject({ code: 'LIBRA01', semester: '2026/2', hours: 68, grade: 8, situation: 'AD' });
  });

  it('texto genérico: lê a LIBRA01', () => {
    const text = [
      'Aluno: Maria Exemplo', 'Matrícula: 02700123', 'Curso: Agronomia',
      'Ingresso: 2026/1', 'Forma de ingresso: Vestibular', 'CH cursada: 68',
      '7 2026/1 LIBRA01 Libras – Língua Brasileira de Sinais 68 8,0 AD',
    ].join('\n');
    const p = parseTranscriptText(text);
    expect(p.entries).toHaveLength(1);
    expect(p.entries[0]).toMatchObject({ code: 'LIBRA01', hours: 68, grade: 8, situation: 'AD' });
  });

  it('casa a LIBRA01 do hisd com o componente LIBRA01 da matriz por código exato', () => {
    const components = [comp('LIBRA01', 'Libras – Língua Brasileira de Sinais', 68, 7)];
    const lines = [
      'HISTÓRICO ESCOLAR DETALHADO',
      'MATRÍCULA: 00000003 ALUNO: ALUNO EXEMPLO DA SILVA',
      'CURSO: AGRONOMIA CARGA HORÁRIA: 4482',
      'PERÍODO CÓDIGO DISCIPLINA TIPO CRÉDITOS C.H. 1º NVA 2º NVA NEF MÉDIA FALTAS SITUAÇÃO',
      '7º LIBRA01 LIBRAS – LÍNGUA BRASILEIRA DE SINAIS Reg 18 68 - - - 8.0 4 AD',
      'CARGA HORÁRIA CURSADA: 68',
    ];
    const matches = matchEntries(parseTranscriptText(lines.join('\n')).entries, components);
    expect(matches[0]).toMatchObject({ status: 'automatico', rule: 'codigo_exato', componentCode: 'LIBRA01' });
  });

  it('sigla sem dígito na posição do código continua fora (não vira disciplina)', () => {
    const lines = [
      'HISTÓRICO ESCOLAR DETALHADO',
      'MATRÍCULA: 00000003 ALUNO: ALUNO EXEMPLO DA SILVA',
      'CURSO: AGRONOMIA CARGA HORÁRIA: 4482',
      'PERÍODO CÓDIGO DISCIPLINA TIPO CRÉDITOS C.H. 1º NVA 2º NVA NEF MÉDIA FALTAS SITUAÇÃO',
      '7º LIBRAS LÍNGUA BRASILEIRA DE SINAIS Reg 18 68 - - - 8.0 4 AD',
      'CARGA HORÁRIA CURSADA: 68',
    ];
    expect(parseTranscriptText(lines.join('\n')).entries).toHaveLength(0);
  });
});

describe('snapshot de desempenho (média global e reprovações)', () => {
  const entry = (grade: number | null, situation: string) => ({
    period: 1, semester: null, code: 'D01', name: 'Disciplina', hours: 60,
    grade, situation: situation as never, rawLine: '', absences: null,
  });
  it('média aritmética só das disciplinas com nota; AC/EQ sem nota fora da média', () => {
    const stats = computeStudentStats([entry(8, 'AD'), entry(6, 'RN'), entry(null, 'AC'), entry(null, 'EQ'), entry(10, 'AF')]);
    expect(stats.overallAverage).toBe(8);
    expect(stats.gradedCount).toBe(3);
    expect(stats.failureCount).toBe(1);
  });
  it('sem nenhuma nota, a média é null (não zero) e reprovações contam RF e RN', () => {
    const stats = computeStudentStats([entry(null, 'RF'), entry(null, 'CU'), entry(null, 'OU')]);
    expect(stats.overallAverage).toBeNull();
    expect(stats.failureCount).toBe(1);
  });
  it('RA do e-ORBIT (reprovado após prova final) conta como reprovação: chega gravado como RN', () => {
    const lines = [...EORBIT_CELL_LINES.slice(0, 27),
      '3º', '2026/01', 'DISCIPLINA REPROVADA APÓS PROVA FINAL', 'D11', '60', '4.5', 'RA',
      '3º', '2026/01', 'DISCIPLINA REPROVADA POR FALTAS', 'D12', '60', '-', 'RF'];
    const p = parseTranscriptText(lines.join('\n'));
    expect(p.entries[0]).toMatchObject({ situation: 'RN', sourceSituation: 'RA' });
    expect(p.failureCount).toBe(2);
    // A média inclui a nota do reprovado após prova final (4,5): é média
    // final lançada. O RF sem nota fica fora.
    expect(p.overallAverage).toBe(4.5);
  });
  it('arredonda a média global a 2 casas', () => {
    const stats = computeStudentStats([entry(7.4, 'AD'), entry(8.8, 'AD'), entry(8.1, 'AD')]);
    expect(stats.overallAverage).toBe(8.1);
  });
});

/**
 * Fixture anonimizada do hisd COM data de ingresso e data de emissão
 * (fragmentos, como a extração nativa entrega): "DATA"+"INGRESSO:" com o
 * valor "JULHO de 2025" e "DATA"+"EMISS"+"Ã"+"O:" com "18/12/2026 ...".
 * Ingresso jul/2025 → 2025/2; emissão dez/2026 → referência 2026/2.
 */
const EORBIT_DETAILED_WITH_ENTRY_LINES = [
  'HIS', 'T', 'ÓRICO ESCOLAR',
  'MA', 'TRÍCULA:', '00000004',
  'ALUNO:', 'ALUNO EXEMPLO DA SIL', 'V', 'A',
  'CPF:', '000.000.000-00',
  'FORMA', 'INGRESSO:', 'VES', 'TIBULAR',
  'D', 'A', 'T', 'A', 'INGRESSO:', 'JULHO de 2025',
  'CURSO:', 'DIREIT', 'O',
  'CAR', 'GA HORÁRIA:', '3780',
  'PERÍODO', 'CÓDIGO', 'DISCIPLINA', 'TIPO', 'CRÉDIT', 'OS', 'C.H.',
  '1º', 'NV', 'A', '2º', 'NV', 'A', 'NEF', 'MÉDIA', 'F', 'AL', 'T', 'AS', 'SITU', 'AÇÃ', 'O',
  '1º', 'D01', 'CIÊNCIA POLÍTICA E TEORIA GERAL DO ES', 'T', 'ADO', 'Reg', '18', '60', '7.4', '8.8', '-', '8.1', '6', 'AD',
  '1º', 'D02', 'FUND', 'AMENT', 'OS DA FILOSOFIA', 'Reg', '18', '60', '-', '-', '-', '7.5', 'A', 'C',
  '2º', 'D06', 'DIREITO CIVIL I (PARTE GERAL)', 'Reg', '18', '60', '-', '-', '-', '-', '0', 'TR',
  '3º', 'D11', 'DIREITO CIVIL II (OBRIGAÇÕES)', 'Reg', '18', '60', '8.9', '7.0', '-', '7.9', '0', 'AD',
  'CAR', 'GA HORÁRIA', 'CURS', 'AD', 'A:', '240',
  'D', 'A', 'T', 'A', 'EMISS', 'Ã', 'O:', '18/12/2026 09:35:08',
  'SITU', 'AÇÃ', 'O DO', 'ACADÊMICO:', 'MATRICULADO',
];

describe('semestre DERIVADO do hisd (período + ingresso)', () => {
  it('deriva o semestre das disciplinas cursadas na UNITOP; AC fica null', () => {
    const p = parseTranscriptText(EORBIT_DETAILED_WITH_ENTRY_LINES.join('\n'));
    expect(p.entryMode).toBe('VESTIBULAR');
    expect(p.entrySemester).toBe('2025/2');
    expect(p.referenceSemester).toBe('2026/2');
    // Vínculo: 2025/2 (ingresso = 1º), 2026/1, 2026/2 → 3 semestres.
    expect(p.enrollmentSemesters).toBe(3);
    expect(p.entries).toHaveLength(4);
    const byCode = Object.fromEntries(p.entries.map(e => [e.code, e]));
    // 1º período no ingresso; 2º no semestre seguinte; 3º em 2026/2.
    expect(byCode.D01.semester).toBe('2025/2');
    expect(byCode.D06.semester).toBe('2026/1'); // TR (trancado) também deriva: é vínculo com a UNITOP
    expect(byCode.D11.semester).toBe('2026/2');
    // AC é aproveitamento de origem externa: semestre desconhecido, null.
    expect(byCode.D02.semester).toBeNull();
    expect(p.warnings).toEqual([]);
  });

  it('registro a salvar: semestres derivados casam com o formato do banco e sobrevivem ao JSON', () => {
    const dbAccepts = (semester: string | null) => semester === null || /^\d{4}\/[12]$/.test(semester);
    const p = parseTranscriptText(EORBIT_DETAILED_WITH_ENTRY_LINES.join('\n'));
    const payload = JSON.parse(JSON.stringify({ entries: p.entries })) as typeof p;
    expect(payload.entries.every(e => dbAccepts(e.semester))).toBe(true);
    expect(payload.entries.filter(e => e.semester !== null)).toHaveLength(3);
  });

  it('transferido com ingresso recente e períodos altos: derivação NÃO projeta além da emissão — semestre null e aviso explícito; AC null', () => {
    const lines = [
      'HISTÓRICO ESCOLAR DETALHADO',
      'MATRÍCULA: 00000003 ALUNO: ALUNO TRANSFERIDO EXEMPLO',
      'CURSO: DIREITO CARGA HORÁRIA: 3780',
      'FORMA DE INGRESSO: TRANSFERÊNCIA',
      'DATA INGRESSO: JULHO de 2026',
      'DATA EMISSÃO: 18/12/2026 09:35:08',
      'PERÍODO CÓDIGO DISCIPLINA TIPO CRÉDITOS C.H. 1º NVA 2º NVA NEF MÉDIA FALTAS SITUAÇÃO',
      '1º D02 FUNDAMENTOS DA FILOSOFIA Reg 18 60 - - - 7.0 AC',
      '5º D24 DIREITO PROCESSUAL CIVIL I Reg 18 60 9.0 9.0 - 9.0 3 AD',
      'CARGA HORÁRIA CURSADA: 120',
    ];
    const p = parseTranscriptText(lines.join('\n'));
    expect(p.entryMode).toBe('TRANSFERÊNCIA');
    expect(p.entrySemester).toBe('2026/2');
    // Vínculo NÃO muda com o teto: ingresso e emissão no mesmo semestre →
    // 1 semestre de vínculo (o teto é da derivação por disciplina).
    expect(p.enrollmentSemesters).toBe(1);
    const byCode = Object.fromEntries(p.entries.map(e => [e.code, e]));
    expect(byCode.D02.semester).toBeNull(); // AC de origem: sem derivação
    // Correção do usuário (2026-12-18): período 5 com ingresso 2026/2
    // projetaria 2028/2 — semestre FUTURO em relação à emissão (2026/2).
    // Projeção não é semestre cursado: fica null, sem inventar outro termo.
    expect(byCode.D24.semester).toBeNull();
    expect(p.warnings).toEqual([
      '1 disciplina(s) ficaram sem semestre: pela fórmula ingresso + período, o semestre cairia depois da emissão do histórico (2026/2) — projeção futura não é semestre cursado. É o caso de ingresso recente em período avançado (ex.: transferência): o semestre dessas disciplinas não é determinável pela fórmula e ficou em branco (nada foi inventado).',
    ]);
  });

  it('teto na emissão: disciplinas dentro do teto derivam normalmente; só as projetadas ficam null; EQ não entra na contagem do aviso', () => {
    const lines = [
      'HISTÓRICO ESCOLAR DETALHADO',
      'MATRÍCULA: 00000006 ALUNO: ALUNO MISTO EXEMPLO',
      'CURSO: DIREITO CARGA HORÁRIA: 3780',
      'FORMA DE INGRESSO: TRANSFERÊNCIA',
      'DATA INGRESSO: FEVEREIRO de 2026',
      'DATA EMISSÃO: 18/12/2026 09:35:08',
      'PERÍODO CÓDIGO DISCIPLINA TIPO CRÉDITOS C.H. 1º NVA 2º NVA NEF MÉDIA FALTAS SITUAÇÃO',
      '1º D01 CIÊNCIA POLÍTICA Reg 18 60 8.0 8.0 - 8.0 0 AD',
      '2º D06 DIREITO CIVIL I Reg 18 60 8.0 8.0 - 8.0 0 AD',
      '3º D11 DIREITO CIVIL II Reg 18 60 8.0 8.0 - 8.0 0 AD',
      '7º D40 DIREITO TRIBUTÁRIO Reg 18 60 - - - - EQ',
      'CARGA HORÁRIA CURSADA: 240',
    ];
    const p = parseTranscriptText(lines.join('\n'));
    // Ingresso 2026/1, emissão 2026/2: vínculo de 2 semestres, intacto.
    expect(p.entrySemester).toBe('2026/1');
    expect(p.enrollmentSemesters).toBe(2);
    const byCode = Object.fromEntries(p.entries.map(e => [e.code, e]));
    expect(byCode.D01.semester).toBe('2026/1'); // ingresso + 0
    expect(byCode.D06.semester).toBe('2026/2'); // ingresso + 1 = emissão (no teto, vale)
    expect(byCode.D11.semester).toBeNull(); // ingresso + 2 = 2027/1 > emissão: projetado
    expect(byCode.D40.semester).toBeNull(); // EQ: origem externa, null como sempre
    // O aviso conta SÓ a disciplina projetada (D11); a EQ null não é caso
    // de teto e não entra na contagem.
    expect(p.warnings).toHaveLength(1);
    expect(p.warnings[0]).toContain('1 disciplina(s) ficaram sem semestre');
    expect(p.warnings[0]).toContain('(2026/2)');
  });

  it('sem data de ingresso legível, nada é derivado (tudo null) e não há vínculo', () => {
    const p = parseTranscriptText(EORBIT_DETAILED_CELL_LINES.join('\n'));
    expect(p.entrySemester).toBe('');
    expect(p.enrollmentSemesters).toBeNull();
    expect(p.entries.every(e => e.semester === null)).toBe(true);
  });
});

describe('aritmética de semestres letivos', () => {
  it('soma semestres cruzando o ano', () => {
    expect(addSemesters('2025/2', 0)).toBe('2025/2');
    expect(addSemesters('2025/2', 1)).toBe('2026/1');
    expect(addSemesters('2025/2', 2)).toBe('2026/2');
    expect(addSemesters('2026/2', 4)).toBe('2028/2');
  });
  it('conta semestres de vínculo incluindo os dois extremos', () => {
    expect(countSemestersInclusive('2025/2', '2026/2')).toBe(3);
    expect(countSemestersInclusive('2026/2', '2026/2')).toBe(1);
    expect(countSemestersInclusive('2026/2', '2025/2')).toBeNull();
    expect(countSemestersInclusive('', '2026/2')).toBeNull();
  });
  it('converte a data de ingresso por extenso e a data de emissão', () => {
    expect(admissionSemesterFromText('JULHO de 2025')).toBe('2025/2');
    expect(admissionSemesterFromText('FEVEREIRO de 2026')).toBe('2026/1');
    expect(admissionSemesterFromText('MARÇO de 2024')).toBe('2024/1');
    expect(admissionSemesterFromText('DEZEMBRO de 2025')).toBe('2025/2');
    expect(admissionSemesterFromText('2025')).toBeNull();
    expect(semesterFromDateBR('18/12/2026 09:35:08')).toBe('2026/2');
    expect(semesterFromDateBR('03/02/2026')).toBe('2026/1');
    expect(semesterFromDateBR('sem data')).toBeNull();
  });
});

/**
 * Fixture anonimizada do hisd que falhou em produção (matrícula real
 * 02700552, a única das 166 do Direito 2026/2 com "0 disciplina(s)
 * lidas"): aluna de TRANSFERÊNCIA com 6 disciplinas AD e o cabeçalho da
 * tabela na variante com as colunas NEF e NVA sobre as notas. Nome,
 * matrícula e CPF são fictícios; códigos, períodos, CH, notas e faltas
 * reproduzem o documento real, célula por linha e com os fragmentos da
 * extração nativa. A causa da falha NÃO era o layout: era a extração
 * (ver o teste de stream logo abaixo) — sem os valores, nem o cabeçalho
 * era localizado. Este teste trava o comportamento do parser sobre as
 * linhas que a extração corrigida entrega.
 */
const EORBIT_DETAILED_TRANSFER_LINES = [
  'HIS', 'T', 'ÓRICO ESCOLAR',
  'MA', 'TRÍCULA:', '00000005',
  'ALUNO:', 'ALUNA EXEMPLO DOS S', 'ANT', 'OS',
  'CPF:', '000.000.000-00',
  'FORMA', 'INGRESSO:', 'TRANSFERêNCIA',
  'D', 'A', 'T', 'A', 'INGRESSO:', 'SETEMBR', 'O de 2026',
  'CURSO:', 'DIREIT', 'O',
  'TIPO', 'CURSO:', 'B', 'A', 'CHARELADO',
  'MOD', 'ALID', 'ADE:', 'PRESENCIAL',
  'CAR', 'GA HORÁRIA:', '3780',
  'PERÍODO', 'CÓDIGO', 'DISCIPLINA', 'TIPO', 'CRÉDIT', 'OS', 'C.H.',
  '1º', 'NV', 'A', '2º', 'NV', 'A', 'NEF', 'MÉDIA', 'F', 'AL', 'T', 'AS', 'SITU', 'AÇÃ', 'O',
  '4º', 'D16', 'DIREIT', 'O CIVIL III (CONTRA', 'T', 'OS)', 'Reg', '18', '60', '8.7', '9.0', '-', '8.9', '0', 'AD',
  '5º', 'D24', 'DIREIT', 'O D', 'A INTEGRA', 'çãO', 'Reg', '18', '60', '8.6', '8.5', '-', '8.6', '3', 'AD',
  '6º', 'D31', 'DIREIT', 'O PR', 'OCESSU', 'AL CIVIL III (MEIOS DE IMPUGNA', 'çãO D', 'AS DECISõES JUDICIAIS E', 'PR', 'OCEDIMENT', 'OS ESPECIAIS)', 'Reg', '18', '60', '6.5', '7.5', '-', '7.0', '0', 'AD',
  '6º', 'D35', 'PRáTICA JURíDICA - SIMULAD', 'A I (CíVEL)', 'Reg', '18', '60', '7.7', '10.0', '-', '8.8', '3', 'AD',
  '8º', 'D45', 'DIREIT', 'O TRIBUT', 'áRIO I', 'Reg', '18', '60', '7.8', '8.5', '-', '8.2', '0', 'AD',
  '8º', 'D47', 'PRáTICA JURíDICA – REAL I', 'Reg', '27', '90', '8.5', '10.0', '-', '9.3', '0', 'AD',
  'CAR', 'GA HORÁRIA', 'CURS', 'AD', 'A:', '390',
  'D', 'A', 'T', 'A', 'EMISS', 'Ã', 'O:', '18/12/2026 10:11:31',
  'SITU', 'AÇÃ', 'O DO', 'A', 'CADÊMICO:', 'MA', 'TRICULADO',
];

describe('hisd de transferência com cabeçalho NEF/NVA (caso 02700552)', () => {
  it('lê cabeçalho e as 6 disciplinas com a MÉDIA da 4ª coluna de notas', () => {
    const p = parseTranscriptText(EORBIT_DETAILED_TRANSFER_LINES.join('\n'));
    expect(p.studentName).toBe('ALUNA EXEMPLO DOS SANTOS');
    expect(p.enrollment).toBe('00000005');
    expect(p.courseName).toBe('DIREITO');
    expect(p.entryMode).toBe('TRANSFERêNCIA');
    expect(p.declaredTotalHours).toBe(3780);
    expect(p.declaredCompletedHours).toBe(390);
    // Ingresso SETEMBRO de 2026 → 2026/2; emissão 18/12/2026 → 2026/2:
    // 1 semestre de vínculo.
    expect(p.entrySemester).toBe('2026/2');
    expect(p.enrollmentSemesters).toBe(1);
    expect(p.entries).toHaveLength(6);
    const byCode = Object.fromEntries(p.entries.map(e => [e.code, e]));
    // código: [período, CH, MÉDIA, faltas] — as parciais (1º/2º NVA) e o
    // NEF ("-") vêm antes da MÉDIA e não são a nota gravada.
    expect(byCode.D16).toMatchObject({ period: 4, hours: 60, grade: 8.9, absences: 0, situation: 'AD' });
    expect(byCode.D24).toMatchObject({ period: 5, hours: 60, grade: 8.6, absences: 3, situation: 'AD' });
    expect(byCode.D31).toMatchObject({ period: 6, hours: 60, grade: 7, absences: 0, situation: 'AD' });
    expect(byCode.D35).toMatchObject({ period: 6, hours: 60, grade: 8.8, absences: 3, situation: 'AD' });
    expect(byCode.D45).toMatchObject({ period: 8, hours: 60, grade: 8.2, absences: 0, situation: 'AD' });
    expect(byCode.D47).toMatchObject({ period: 8, hours: 90, grade: 9.3, absences: 0, situation: 'AD' });
    expect(byCode.D16.name).toBe('DIREITO CIVIL III (CONTRATOS)');
    expect(byCode.D31.name).toContain('DIREITO PROCESSUAL CIVIL III');
    // Soma lida (390h) = CH cursada declarada: nenhum aviso de soma.
    expect(p.entries.reduce((s, e) => s + e.hours, 0)).toBe(390);
    // Média global pela fórmula do snapshot: média aritmética das MÉDIA
    // (8,9 + 8,6 + 7,0 + 8,8 + 8,2 + 9,3) / 6 = 50,8 / 6 ≈ 8,47.
    expect(p.overallAverage).toBe(8.47);
    expect(p.failureCount).toBe(0);
    // Correção do usuário (2026-12-18): com ingresso 2026/2 e emissão
    // 2026/2, TODAS as 6 disciplinas (períodos 4–8) projetariam semestres
    // futuros (2028/1…2030/1) pela fórmula do PR #363. Projeção não é
    // semestre cursado: as 6 ficam null e a prévia avisa com a contagem.
    expect(p.entries.every(e => e.semester === null)).toBe(true);
    expect(p.warnings).toHaveLength(1);
    expect(p.warnings[0]).toContain('6 disciplina(s) ficaram sem semestre');
    expect(p.warnings[0]).toContain('(2026/2)');
  });
});

describe('extração de PDF: stream fatiado pelo /Length', () => {
  it('stream comprimido terminado em 0x0D não perde o byte final (CMap e conteúdo decodificam)', async () => {
    // Reproduz o hist-02700552: o dado comprimido do stream do CMap
    // /ToUnicode da fonte dos valores terminava no byte "\r" (0x0D). A
    // busca do fim do stream por "\nendstream" casava esse "\r" com o
    // separador e capturava o stream SEM o último byte; a descompressão
    // falhava em silêncio, o CMap vinha vazio e TODOS os valores do
    // documento decodificavam para "" — a extração só entregava os
    // rótulos (outra fonte) e o parser lia 0 disciplinas, sem nome nem
    // matrícula. A fatia correta é o /Length declarado no dicionário.
    const enc = new TextEncoder();
    const deflate = async (text: string) => {
      const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    };
    // Comprime variando um comentário até o dado terminar em 0x0D, como
    // no arquivo real (o byte final do deflate é o checksum Adler-32).
    const deflateEndingCR = async (base: string) => {
      for (let pad = 0; pad < 1000; pad += 1) {
        const bytes = await deflate(base + '%'.repeat(pad));
        if (bytes[bytes.length - 1] === 0x0d) return bytes;
      }
      throw new Error('fixture: nenhum padding terminou em 0x0D');
    };
    const cmap = [
      '/CIDInit /ProcSet findresource begin', '12 dict begin', 'begincmap',
      '1 begincodespacerange', '<0000> <FFFF>', 'endcodespacerange',
      '1 beginbfrange', '<0010> <0019> <0030>', 'endbfrange', 'endcmap',
    ].join('\n');
    // "02700552" em CIDs: 0→0010, 2→0012, 7→0017, 5→0015.
    const content = 'BT /F1 12 Tf <00100012001700100010001500150012> Tj ET';
    const cmapBytes = await deflateEndingCR(cmap);
    const contentBytes = await deflateEndingCR(content);
    const parts: Uint8Array[] = [];
    const pushText = (s: string) => parts.push(enc.encode(s));
    pushText('%PDF-1.4\n');
    pushText('1 0 obj<</Type /Catalog /Pages 2 0 R>>endobj\n');
    pushText('2 0 obj<</Type /Page /Resources <</Font <</F1 3 0 R>>>> /Contents 6 0 R>>endobj\n');
    pushText('3 0 obj<</Type /Font /Subtype /Type0 /BaseFont /Teste /Encoding /Identity-H /DescendantFonts [4 0 R] /ToUnicode 5 0 R>>endobj\n');
    pushText('4 0 obj<</Type /Font /Subtype /CIDFontType2 /BaseFont /Teste>>endobj\n');
    pushText(`5 0 obj<</Length ${cmapBytes.length}/Filter/FlateDecode>>stream\n`);
    parts.push(cmapBytes);
    pushText('\nendstream endobj\n');
    pushText(`6 0 obj<</Length ${contentBytes.length}/Filter/FlateDecode>>stream\n`);
    parts.push(contentBytes);
    pushText('\nendstream endobj\n%%EOF');
    const pdf = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
    let off = 0;
    for (const p of parts) { pdf.set(p, off); off += p.length; }
    const text = await extractPdfText(pdf.buffer as ArrayBuffer);
    expect(text).toContain('02700552');
  });
});

describe('controle de jubilamento (tempo de integralização)', () => {
  it('duração regular é o maior período da matriz; limite = regular + 50%', () => {
    expect(regularDurationSemesters([{ period: 1 }, { period: 10 }, { period: 5 }])).toBe(10);
    const ctl = computeJubilamentoControl(3, 10);
    // Direito: 10 períodos → limite de 15 semestres (parâmetro documentado).
    expect(ctl.maxSemesters).toBe(15);
    expect(ctl.remainingSemesters).toBe(12);
    expect(ctl.status).toBe('regular');
  });
  it('alerta no último ano do limite e acima dele', () => {
    expect(computeJubilamentoControl(12, 10).status).toBe('regular'); // restam 3
    expect(computeJubilamentoControl(13, 10)).toMatchObject({ remainingSemesters: 2, status: 'ultimo_ano' });
    expect(computeJubilamentoControl(14, 10)).toMatchObject({ remainingSemesters: 1, status: 'ultimo_ano' });
    expect(computeJubilamentoControl(15, 10)).toMatchObject({ remainingSemesters: 0, status: 'ultimo_ano' });
    expect(computeJubilamentoControl(16, 10)).toMatchObject({ remainingSemesters: -1, status: 'excedido' });
  });
  it('sem semestres de vínculo, o controle fica sem dados (nunca chuta)', () => {
    const ctl = computeJubilamentoControl(null, 10);
    expect(ctl.status).toBe('sem_dados');
    expect(ctl.remainingSemesters).toBeNull();
    expect(ctl.maxSemesters).toBe(15);
  });
});

describe('leitura de PDF por posição (matriz do e-ORBIT)', () => {
  it('reconstrói as linhas pela posição quando o stream vem agrupado por coluna', async () => {
    // Geometria da impressão real (Skia): cada célula é um BT com a origem
    // absoluta no Tm. Os runs são emitidos FORA da ordem visual — agrupados
    // por coluna (todos os Nº, depois os códigos, os nomes, os períodos e
    // as CH), como na matriz de Administração (grade 06) — e o "Per." sai
    // separado do número por um Td dentro do mesmo bloco. A leitura por
    // fluxo não monta linha nenhuma; a por posição reconstrói a tabela.
    // O nome da linha 02 quebra em duas sub-linhas (acima/abaixo do centro
    // da linha, onde ficam Nº/código/período/CH), como nas células reais.
    const lit = (s: string) => s.replace(/([()\\])/g, '\\$1');
    const run = (x: number, y: number, text: string, size = 14) =>
      `BT /F1 ${size} Tf 1 0 0 -1 ${x} ${y} Tm (${lit(text)}) Tj ET`;
    const periodSplit = (x: number, y: number, num: string) =>
      `BT /F1 14 Tf 1 0 0 -1 ${x} ${y} Tm (${num}o Per) Tj 30 0 Td (.) Tj ET`;
    const content = [
      run(166, 40, 'GRADE CURRICULAR VERSAO 06 DO CURSO DE DIREITO', 10),
      run(578, 82, 'Pré-'), run(578, 98, 'requisitos'),
      run(11, 90, 'Nº'), run(39, 90, 'Código'), run(98, 90, 'Disciplina'),
      run(472, 90, 'Período'), run(538, 90, 'C.H.'),
      run(8, 200, '01'), run(8, 237, '02'), run(8, 266, '03'),
      run(45, 200, '(A101)'), run(45, 237, '(A102)'), run(45, 266, '(A103)'),
      run(95, 200, 'COMUNICACAO E EXPRESSAO'),
      run(95, 229, 'TEORIA GERAL DA'), run(95, 245, 'ADMINISTRACAO I'),
      run(95, 266, 'SOCIOLOGIA E ANTROPOLOGIA'),
      periodSplit(478, 200, '1'),
      run(478, 237, '1o Per.'), run(478, 266, '2o Per.'),
      run(545, 200, '34'), run(545, 237, '68'), run(545, 266, '34'),
    ].join('\n');
    const pdf = [
      '%PDF-1.4',
      '1 0 obj<</Type /Catalog /Pages 2 0 R>>endobj',
      '2 0 obj<</Type /Page /Resources <</Font <</F1 3 0 R>>>> /Contents 4 0 R>>endobj',
      '3 0 obj<</Type /Font /Subtype /Type1 /BaseFont /Helvetica>>endobj',
      `4 0 obj<</Length ${content.length}>>stream\n${content}\nendstream endobj`,
      '%%EOF',
    ].join('\n');
    // Bytes em latin-1 (um byte por caractere), como o Skia emite os glifos.
    const bytes = Uint8Array.from(pdf, c => c.charCodeAt(0) & 0xff);
    const byStream = await extractPdfText(bytes.buffer as ArrayBuffer);
    expect(parseEorbitMatrixText(byStream)).toBeNull();
    const byPosition = await extractPdfTextByPosition(bytes.buffer as ArrayBuffer);
    const grid = parseEorbitMatrixText(byPosition);
    expect(grid).not.toBeNull();
    expect(grid!.courseName).toBe('DIREITO');
    expect(grid!.components).toHaveLength(3);
    expect(grid!.components.map(c => c.code)).toEqual(['A101', 'A102', 'A103']);
    expect(grid!.components[1].name).toBe('TEORIA GERAL DA ADMINISTRACAO I');
    expect(grid!.components.reduce((s, c) => s + c.hoursTotal, 0)).toBe(136);
  });
});

describe('código puramente numérico (06, 07, 62–66) nos históricos — Enfermagem', () => {
  // Mesmo defeito da LIBRA01, outra forma: a Enfermagem tem disciplinas
  // cadastradas no e-ORBIT com código só de dígitos — (06) FISIOLOGIA,
  // (07) IMUNOLOGIA e (62)–(66) PROJETOS INTEGRADORES na matriz; no hisd
  // o código vem SEM parênteses, na coluna CÓDIGO ("2º 06 FISIOLOGIA Reg
  // 18 68 ..."), confirmado nos históricos reais do curso (06 em 251
  // linhas; 63/65/66 também aparecem). O formato da fonte é sempre 2
  // dígitos com zero à esquerda quando cabe — é só esse formato que os
  // padrões aceitam como código numérico, ancorado na posição da coluna
  // de código de cada layout, para nº de linha, CH e notas não virarem
  // código.
  it('hisd célula por linha: lê o código 06 como as demais disciplinas', () => {
    const end = EORBIT_DETAILED_CELL_LINES.indexOf('TR') + 1;
    const lines = [...EORBIT_DETAILED_CELL_LINES.slice(0, end),
      '2º', '06', 'FISIOLOGIA', 'Reg', '18', '68', '6.0', '5.3', '3.5', '3.5', '16', 'RA',
      ...EORBIT_DETAILED_CELL_LINES.slice(end)];
    const p = parseTranscriptText(lines.join('\n'));
    expect(p.entries).toHaveLength(4);
    // RA do e-ORBIT é "reprovado após prova final": vira RN com a sigla
    // original preservada; a nota gravada é a MÉDIA (3.5), faltas 16.
    expect(p.entries[3]).toMatchObject({ period: 2, code: '06', hours: 68, grade: 3.5, situation: 'RN', sourceSituation: 'RA' });
    expect(p.entries[3].name).toBe('FISIOLOGIA');
    expect(p.entries[3].absences).toBe(16);
  });

  it('hisd linha única: lê o código 06', () => {
    const lines = [
      'HISTÓRICO ESCOLAR DETALHADO',
      'MATRÍCULA: 00000004 ALUNO: ALUNO EXEMPLO DA SILVA',
      'CURSO: ENFERMAGEM CARGA HORÁRIA: 4030',
      'PERÍODO CÓDIGO DISCIPLINA TIPO CRÉDITOS C.H. 1º NVA 2º NVA NEF MÉDIA FALTAS SITUAÇÃO',
      '2º 06 FISIOLOGIA Reg 18 68 6.6 10.0 - 8.3 12 AD',
      'CARGA HORÁRIA CURSADA: 68',
    ];
    const p = parseTranscriptText(lines.join('\n'));
    expect(p.entries).toHaveLength(1);
    expect(p.entries[0]).toMatchObject({ period: 2, code: '06', hours: 68, grade: 8.3, situation: 'AD' });
    expect(p.entries[0].absences).toBe(12);
  });

  it('hist simples célula por linha: lê o código 06', () => {
    const cut = EORBIT_CELL_LINES.indexOf('CARGA HORÁRIA CURSADA:');
    const lines = [...EORBIT_CELL_LINES.slice(0, cut),
      '2º', '2026/02', 'FISIOLOGIA', '06', '68', '8.3', 'AD',
      ...EORBIT_CELL_LINES.slice(cut)];
    const p = parseTranscriptText(lines.join('\n'));
    expect(p.entries).toHaveLength(11);
    expect(p.entries[10]).toMatchObject({ period: 2, semester: '2026/2', code: '06', hours: 68, grade: 8.3, situation: 'AD' });
  });

  it('hist simples linha única: lê o código 06', () => {
    const lines = [
      'MATRÍCULA: 00000000 ALUNO: ALUNO EXEMPLO DA SILVA',
      'CURSO: ENFERMAGEM CARGA HORÁRIA: 4030',
      '2º 2026/02 FISIOLOGIA 06 68 8.3 AD',
      'CARGA HORÁRIA CURSADA: 68',
    ];
    const p = parseTranscriptText(lines.join('\n'));
    expect(p.entries).toHaveLength(1);
    expect(p.entries[0]).toMatchObject({ code: '06', semester: '2026/2', hours: 68, grade: 8.3, situation: 'AD' });
  });

  it('texto genérico: lê o código 06', () => {
    const text = [
      'Aluno: Maria Exemplo', 'Matrícula: 01300123', 'Curso: Enfermagem',
      'Ingresso: 2026/1', 'Forma de ingresso: Vestibular', 'CH cursada: 68',
      '2 2026/1 06 Fisiologia 68 8,3 AD',
    ].join('\n');
    const p = parseTranscriptText(text);
    expect(p.entries).toHaveLength(1);
    expect(p.entries[0]).toMatchObject({ code: '06', hours: 68, grade: 8.3, situation: 'AD' });
  });

  it('casa o código 06 do hisd com o componente 06 da matriz por código exato', () => {
    const components = [comp('06', 'Fisiologia', 68, 2)];
    const lines = [
      'HISTÓRICO ESCOLAR DETALHADO',
      'MATRÍCULA: 00000004 ALUNO: ALUNO EXEMPLO DA SILVA',
      'CURSO: ENFERMAGEM CARGA HORÁRIA: 4030',
      'PERÍODO CÓDIGO DISCIPLINA TIPO CRÉDITOS C.H. 1º NVA 2º NVA NEF MÉDIA FALTAS SITUAÇÃO',
      '2º 06 FISIOLOGIA Reg 18 68 6.6 10.0 - 8.3 12 AD',
      'CARGA HORÁRIA CURSADA: 68',
    ];
    const matches = matchEntries(parseTranscriptText(lines.join('\n')).entries, components);
    expect(matches[0]).toMatchObject({ status: 'automatico', rule: 'codigo_exato', componentCode: '06' });
  });

  it('hisd célula por linha: FALTAS fatiada dígito a dígito ("1"+"1") não funde a linha do 06 com a seguinte', () => {
    // Caso real (hisd da Enfermagem): as faltas 11 da FISIOLOGIA saem em
    // dois fragmentos de um dígito; sem a âncora para esse fatiamento, a
    // cauda da linha não casa, a varredura segue e funde a FISIOLOGIA com
    // a IMUNOLOGIA seguinte numa entry só, com o nome contaminado.
    const end = EORBIT_DETAILED_CELL_LINES.indexOf('TR') + 1;
    const lines = [...EORBIT_DETAILED_CELL_LINES.slice(0, end),
      '2º', '06', 'FISIOLOGIA', 'Reg', '18', '68', '4.5', '7.8', '9.5', '9.5', '1', '1', 'AF',
      '2º', 'E12', 'IMUNOLOGIA', 'Reg', '9', '34', '-', '-', '-', '-', '6', 'CR',
      ...EORBIT_DETAILED_CELL_LINES.slice(end)];
    const p = parseTranscriptText(lines.join('\n'));
    expect(p.entries).toHaveLength(5);
    expect(p.entries[3]).toMatchObject({ period: 2, code: '06', hours: 68, grade: 9.5, situation: 'AF' });
    expect(p.entries[3].name).toBe('FISIOLOGIA');
    expect(p.entries[3].absences).toBe(11);
    expect(p.entries[4]).toMatchObject({ period: 2, code: 'E12', hours: 34, grade: null, situation: 'CU', sourceSituation: 'CR' });
    expect(p.entries[4].name).toBe('IMUNOLOGIA');
  });

  it('guarda: linha do hisd sem nome/tipo não vira disciplina — número solto não é código', () => {
    const lines = [
      'HISTÓRICO ESCOLAR DETALHADO',
      'MATRÍCULA: 00000004 ALUNO: ALUNO EXEMPLO DA SILVA',
      'CURSO: ENFERMAGEM CARGA HORÁRIA: 4030',
      'PERÍODO CÓDIGO DISCIPLINA TIPO CRÉDITOS C.H. 1º NVA 2º NVA NEF MÉDIA FALTAS SITUAÇÃO',
      '2º 18 68 - - - 8.0 4 AD',
      'CARGA HORÁRIA CURSADA: 0',
    ];
    expect(parseTranscriptText(lines.join('\n')).entries).toHaveLength(0);
  });

  it('guarda: hist simples sem a coluna de código não inventa código a partir da CH', () => {
    const lines = [
      'MATRÍCULA: 00000000 ALUNO: ALUNO EXEMPLO DA SILVA',
      'CURSO: ENFERMAGEM CARGA HORÁRIA: 4030',
      '2º 2026/02 FISIOLOGIA 68 8.3 AD',
      'CARGA HORÁRIA CURSADA: 68',
    ];
    expect(parseTranscriptText(lines.join('\n')).entries).toHaveLength(0);
  });

  it('guarda: código numérico de um dígito só (6) não é o formato da fonte — continua fora', () => {
    const lines = [
      'HISTÓRICO ESCOLAR DETALHADO',
      'MATRÍCULA: 00000004 ALUNO: ALUNO EXEMPLO DA SILVA',
      'CURSO: ENFERMAGEM CARGA HORÁRIA: 4030',
      'PERÍODO CÓDIGO DISCIPLINA TIPO CRÉDITOS C.H. 1º NVA 2º NVA NEF MÉDIA FALTAS SITUAÇÃO',
      '2º 6 FISIOLOGIA Reg 18 68 - - - 8.0 4 AD',
      'CARGA HORÁRIA CURSADA: 68',
    ];
    expect(parseTranscriptText(lines.join('\n')).entries).toHaveLength(0);
  });
});
