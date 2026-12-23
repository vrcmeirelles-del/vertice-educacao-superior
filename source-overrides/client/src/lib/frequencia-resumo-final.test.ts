import { describe, expect, it } from 'vitest';
import {
  computeAbsencePercent, htmlToText, parseAttendanceSummaryText, summarizeAttendanceEntries,
  type AttendanceEntryInput,
} from './frequencia-resumo-final';

/** Fixture sintética da página de impressão do Resumo final
 * (rfin/imprime.php), forma de linha única: cabeçalho com rótulos,
 * tabela Nº | MATRÍCULA | ALUNO | FALTAS | AV1 | AV2 | EF | MF | RF |
 * SITUAÇÃO e rodapé com o total da turma. Nomes e matrículas fictícios. */
const RESUMO_LINHA_UNICA = `
UNIVERSIDADE EXEMPLO
Graduação — Diário Eletrônico
Resumo Final
CURSO: Direito - Bacharelado
DISCIPLINA: DIR15 - TEORIA DO CRIME
PROFESSOR: PROFESSOR SINTETICO UM
SEMESTRE LETIVO: 2026/2
TURMA: DIR-3A
AULAS DADAS: 40
Nº MATRÍCULA ALUNO FALTAS AV1 AV2 EF MF RF SITUAÇÃO
1 02700001 ALUNO SINTETICO ALFA 4 7,0 8,0 - 7,5 - AP
2 02700002 ALUNA SINTETICA BETA 22 5,0 4,0 6,0 5,0 - RF
3 02700003 ALUNO SINTETICO GAMA - - - - - - TR
TOTAL DE ALUNOS: 3
`;

/** Mesma página na forma célula por linha (extração nativa). */
const RESUMO_CELULAS = [
  'Resumo Final', 'CURSO:', 'Direito - Bacharelado',
  'DISCIPLINA:', 'DIR15 - TEORIA DO CRIME',
  'PROFESSOR:', 'PROFESSOR SINTETICO UM',
  'SEMESTRE LETIVO:', '2026/2', 'TURMA:', 'DIR-3A',
  'Nº', 'MATRÍCULA', 'ALUNO', 'FALTAS', 'AV1', 'AV2', 'EF', 'MF', 'RF', 'SITUAÇÃO',
  '1', '02700001', 'ALUNO SINTETICO ALFA', '4', '7,0', '8,0', '-', '7,5', '-', 'AP',
  '2', '02700002', 'ALUNA SINTETICA BETA', '22', '5,0', '4,0', '6,0', '5,0', '-', 'RF',
  '3', '02700003', 'ALUNO SINTETICO GAMA', '-', '-', '-', '-', '-', '-', 'TR',
  'TOTAL DE ALUNOS: 3',
].join('\n');

describe('parseAttendanceSummaryText — linha única', () => {
  const parsed = parseAttendanceSummaryText(RESUMO_LINHA_UNICA);
  it('reconhece a página e o cabeçalho', () => {
    expect(parsed).not.toBeNull();
    expect(parsed!.courseName).toBe('Direito - Bacharelado');
    expect(parsed!.semester).toBe('2026/2');
    expect(parsed!.disciplineCode).toBe('DIR15');
    expect(parsed!.disciplineName).toBe('TEORIA DO CRIME');
    expect(parsed!.teacherName).toBe('PROFESSOR SINTETICO UM');
    expect(parsed!.classCode).toBe('DIR-3A');
    expect(parsed!.lessonsTotal).toBe(40);
    expect(parsed!.warnings).toEqual([]);
  });
  it('lê as linhas com faltas, notas e situação', () => {
    const [a, b, c] = parsed!.entries;
    expect(parsed!.entries).toHaveLength(3);
    expect(a).toMatchObject({ enrollment: '02700001', absences: 4, av1: 7, av2: 8, ef: null, mf: 7.5, rfGrade: null, situation: 'AP' });
    expect(b).toMatchObject({ enrollment: '02700002', absences: 22, ef: 6, mf: 5, situation: 'RF' });
    // "-" nunca vira zero: faltas e notas sem declaração ficam null.
    expect(c).toMatchObject({ enrollment: '02700003', absences: null, mf: null, situation: 'TR' });
  });
});

describe('parseAttendanceSummaryText — célula por linha', () => {
  it('lê a mesma página na extração célula por linha', () => {
    const parsed = parseAttendanceSummaryText(RESUMO_CELULAS);
    expect(parsed).not.toBeNull();
    expect(parsed!.entries).toHaveLength(3);
    expect(parsed!.entries[0]).toMatchObject({ enrollment: '02700001', absences: 4, mf: 7.5, situation: 'AP' });
    expect(parsed!.entries[1].situation).toBe('RF');
    expect(parsed!.semester).toBe('2026/2');
    expect(parsed!.disciplineCode).toBe('DIR15');
  });
});

describe('parseAttendanceSummaryText — recusas e avisos', () => {
  it('não reconhece o Relatório de faltas (só matrícula e faltas)', () => {
    const rfal = ['Relatório de Faltas', 'CURSO: Direito', 'Nº MATRÍCULA FALTAS', '1 02700001 12'].join('\n');
    expect(parseAttendanceSummaryText(rfal)).toBeNull();
  });
  it('não reconhece texto qualquer', () => {
    expect(parseAttendanceSummaryText('Resumo Final\nsem tabela de alunos')).toBeNull();
  });
  it('avisa quando o rodapé diverge das linhas lidas', () => {
    const parsed = parseAttendanceSummaryText(RESUMO_LINHA_UNICA.replace('TOTAL DE ALUNOS: 3', 'TOTAL DE ALUNOS: 47'));
    expect(parsed!.warnings.some(w => w.includes('47'))).toBe(true);
  });
  it('avisa matrícula duplicada na página', () => {
    const dup = RESUMO_LINHA_UNICA.replace('3 02700003', '3 02700001');
    const parsed = parseAttendanceSummaryText(dup);
    expect(parsed!.warnings.some(w => w.includes('02700001'))).toBe(true);
  });
  it('disciplina sem código: nome inteiro, código vazio', () => {
    const parsed = parseAttendanceSummaryText(
      RESUMO_LINHA_UNICA.replace('DISCIPLINA: DIR15 - TEORIA DO CRIME', 'DISCIPLINA: TEORIA DO CRIME'));
    expect(parsed!.disciplineCode).toBe('');
    expect(parsed!.disciplineName).toBe('TEORIA DO CRIME');
  });
});

describe('summarizeAttendanceEntries', () => {
  it('agrega totais sem confundir a nota RF com a situação RF', () => {
    const parsed = parseAttendanceSummaryText(RESUMO_LINHA_UNICA)!;
    const totals = summarizeAttendanceEntries(parsed.entries);
    expect(totals.students).toBe(3);
    expect(totals.totalAbsences).toBe(26);
    expect(totals.absencesMissing).toBe(1);
    expect(totals.rfCount).toBe(1);
    expect(totals.approvedCount).toBe(1);
    expect(totals.bySituation).toEqual({ AP: 1, RF: 1, TR: 1 });
    expect(totals.averageFinalGrade).toBe(6.25);
  });
});

describe('computeAbsencePercent', () => {
  it('usa as aulas dadas declaradas na fonte', () => {
    expect(computeAbsencePercent(4, 40, 60)).toBe(10);
    expect(computeAbsencePercent(22, 40, 60)).toBe(55);
  });
  it('sem aulas dadas, usa a CH do componente casado', () => {
    expect(computeAbsencePercent(15, null, 60)).toBe(25);
  });
  it('sem denominador ou sem faltas declaradas, é null (nunca inventado)', () => {
    expect(computeAbsencePercent(4, null, null)).toBeNull();
    expect(computeAbsencePercent(null, 40, 60)).toBeNull();
    expect(computeAbsencePercent(4, 0, 0)).toBeNull();
  });
});

describe('htmlToText + parse (HTML salvo da página)', () => {
  it('converte a tabela HTML para a forma célula por linha e lê', () => {
    const html = `<html><body><h1>Resumo Final</h1>
      <p>CURSO: Direito - Bacharelado</p><p>DISCIPLINA: DIR15 - TEORIA DO CRIME</p>
      <p>SEMESTRE LETIVO: 2026/2</p>
      <table><tr><th>Nº</th><th>MATRÍCULA</th><th>ALUNO</th><th>FALTAS</th><th>AV1</th><th>AV2</th><th>EF</th><th>MF</th><th>RF</th><th>SITUAÇÃO</th></tr>
      <tr><td>1</td><td>02700001</td><td>ALUNO SINTETICO ALFA</td><td>4</td><td>7,0</td><td>8,0</td><td>-</td><td>7,5</td><td>-</td><td>AP</td></tr>
      <tr><td>2</td><td>02700002</td><td>ALUNA SINTETICA BETA</td><td>22</td><td>5,0</td><td>4,0</td><td>6,0</td><td>5,0</td><td>-</td><td>RF</td></tr></table>
      <p>TOTAL DE ALUNOS: 2</p></body></html>`;
    const parsed = parseAttendanceSummaryText(htmlToText(html));
    expect(parsed).not.toBeNull();
    expect(parsed!.entries).toHaveLength(2);
    expect(parsed!.entries[1]).toMatchObject({ enrollment: '02700002', absences: 22, situation: 'RF' });
    expect(parsed!.semester).toBe('2026/2');
  });
  it('decodifica entidades comuns', () => {
    expect(htmlToText('<p>SITUAÇÃO&nbsp;&amp;&nbsp;NOTAS</p>')).toContain('SITUAÇÃO & NOTAS');
  });
});

describe('tipos das linhas', () => {
  it('AttendanceEntryInput aceita a linha mínima', () => {
    const e: AttendanceEntryInput = {
      enrollment: '02700001', studentName: 'X', absences: 0,
      av1: null, av2: null, ef: null, mf: null, rfGrade: null,
      situation: 'AP', rawLine: 'linha',
    };
    expect(e.situation).toBe('AP');
  });
});
