/**
 * Amostra REAL do arquivo da UNITOP (modelo IES preenchido pelo
 * e-ORBIT, 2026-12-27) — linhas verbatim das abas do arquivo
 * entregue, com os cabeçalhos EXATOS do modelo (os mesmos de
 * MODEL_SHEETS) e apenas os identificadores pessoais trocados:
 * matrículas remapeadas no mesmo formato (prefixo do curso
 * preservado), nomes de alunos substituídos e CPF/e-mail/
 * telefone em branco. Todo o resto — códigos, nomes de
 * disciplina, CH, situações e, sobretudo, a coluna
 * "Ano/semestre cursado" VAZIA em 100% das linhas de históricos
 * (o documento hisd não declara semestre por disciplina e a
 * regra do preenchimento é não projetar) — é o arquivo real.
 *
 * É desta forma — e não da forma sintética da suíte SQL, com
 * semestre preenchido em todas as linhas — que o payload do
 * importador precisa dar conta. Os payloads derivados desta
 * amostra são gerados pelo código do cliente (buildSetPayload,
 * slicePlanilhaRows e chunkPayload) por
 * scripts/gerar-fixture-planilha-ies-real.test.ts e ficam em
 * supabase/tests/fixtures/planilha_ies_payload_real.{json,sql}.
 */
import type { PlanilhaSheetInput } from './planilha-ies';

const CURSOS: Record<string, unknown>[] = [
  {
    "Curso*": "ADMINISTRAÇÃO",
    "Código do curso no sistema": "12",
    "Modalidade (Presencial/EAD/Semipresencial)*": "Presencial",
    "Turno": "",
    "Grau (Bacharelado/Licenciatura/Tecnólogo)": "Bacharelado",
    "CH total declarada do curso*": "3000",
    "Grade vigente": "06",
    "Semestre de referência*": "2026/2"
  },
  {
    "Curso*": "CIÊNCIAS CONTÁBEIS",
    "Código do curso no sistema": "13",
    "Modalidade (Presencial/EAD/Semipresencial)*": "Presencial",
    "Turno": "",
    "Grau (Bacharelado/Licenciatura/Tecnólogo)": "Bacharelado",
    "CH total declarada do curso*": "3000",
    "Grade vigente": "05",
    "Semestre de referência*": "2026/2"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Código do curso no sistema": "28",
    "Modalidade (Presencial/EAD/Semipresencial)*": "EAD",
    "Turno": "",
    "Grau (Bacharelado/Licenciatura/Tecnólogo)": "Bacharelado",
    "CH total declarada do curso*": "",
    "Grade vigente": "11",
    "Semestre de referência*": "2026/2"
  },
  {
    "Curso*": "TECNOLOGIA EM LOGÍSTICA",
    "Código do curso no sistema": "18",
    "Modalidade (Presencial/EAD/Semipresencial)*": "Presencial",
    "Turno": "",
    "Grau (Bacharelado/Licenciatura/Tecnólogo)": "Tecnólogo",
    "CH total declarada do curso*": "",
    "Grade vigente": "01",
    "Semestre de referência*": "2026/2"
  }
];

const ALUNOS: Record<string, unknown>[] = [
  {
    "Matrícula*": "01490001",
    "Nome completo*": "ALUNO 1 DA AMOSTRA",
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade do aluno": "",
    "Período atual": "",
    "Status (Matriculado/Trancado/Cancelado/Formado)*": "Matriculado",
    "Ano/semestre de ingresso": "",
    "Forma de ingresso": "",
    "CPF": "",
    "E-mail": "",
    "Telefone": ""
  },
  {
    "Matrícula*": "00290004",
    "Nome completo*": "ALUNO 2 DA AMOSTRA",
    "Curso*": "CIÊNCIAS CONTÁBEIS",
    "Grade do aluno": "",
    "Período atual": "",
    "Status (Matriculado/Trancado/Cancelado/Formado)*": "Matriculado",
    "Ano/semestre de ingresso": "",
    "Forma de ingresso": "",
    "CPF": "",
    "E-mail": "",
    "Telefone": ""
  },
  {
    "Matrícula*": "00192389",
    "Nome completo*": "ALUNO 3 DA AMOSTRA",
    "Curso*": "ADMINISTRAÇÃO",
    "Grade do aluno": "",
    "Período atual": "",
    "Status (Matriculado/Trancado/Cancelado/Formado)*": "Matriculado",
    "Ano/semestre de ingresso": "",
    "Forma de ingresso": "",
    "CPF": "",
    "E-mail": "",
    "Telefone": ""
  }
];

const HISTORICOS: Record<string, unknown>[] = [
  {
    "Matrícula*": "01490001",
    "Código da disciplina cursada*": "A110",
    "Nome da disciplina*": "CONTABILIDADE BÁSICA",
    "CH cursada*": "140",
    "Período cursado": "1",
    "Ano/semestre cursado*": "",
    "Nota/MF": "7,1",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "01490001",
    "Código da disciplina cursada*": "ADM06",
    "Nome da disciplina*": "EMPREENDEDORISMO",
    "CH cursada*": "140",
    "Período cursado": "1",
    "Ano/semestre cursado*": "",
    "Nota/MF": "7",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "01490001",
    "Código da disciplina cursada*": "A103",
    "Nome da disciplina*": "TEORIAGERALDAADMINISTRAÇÃO",
    "CH cursada*": "120",
    "Período cursado": "1",
    "Ano/semestre cursado*": "",
    "Nota/MF": "7",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "01490001",
    "Código da disciplina cursada*": "ADM09",
    "Nome da disciplina*": "ECONOMIA",
    "CH cursada*": "120",
    "Período cursado": "2",
    "Ano/semestre cursado*": "",
    "Nota/MF": "7",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "01490001",
    "Código da disciplina cursada*": "ADM09",
    "Nome da disciplina*": "GESTÃO DO DESEMPENHO",
    "CH cursada*": "140",
    "Período cursado": "2",
    "Ano/semestre cursado*": "",
    "Nota/MF": "8,5",
    "Faltas": "",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "01490001",
    "Código da disciplina cursada*": "ADM10",
    "Nome da disciplina*": "MATEMÁTICAFINANCEIRA",
    "CH cursada*": "140",
    "Período cursado": "2",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9,9",
    "Faltas": "",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "01490001",
    "Código da disciplina cursada*": "ADM11",
    "Nome da disciplina*": "ATRAÇÃO E SELEÇÃO DETALENTOS",
    "CH cursada*": "120",
    "Período cursado": "3",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9,8",
    "Faltas": "",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "01490001",
    "Código da disciplina cursada*": "ADM10",
    "Nome da disciplina*": "CULTURAORGANIZACIONAL",
    "CH cursada*": "140",
    "Período cursado": "3",
    "Ano/semestre cursado*": "",
    "Nota/MF": "8,8",
    "Faltas": "",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "01490001",
    "Código da disciplina cursada*": "ADM12",
    "Nome da disciplina*": "ESTATÍSTICAECONÔMICA",
    "CH cursada*": "120",
    "Período cursado": "3",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9,8",
    "Faltas": "",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "01490001",
    "Código da disciplina cursada*": "ADM13",
    "Nome da disciplina*": "COMPORTAMENTO DO CONSUMIDOR",
    "CH cursada*": "140",
    "Período cursado": "4",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9,5",
    "Faltas": "",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "01490001",
    "Código da disciplina cursada*": "ADM14",
    "Nome da disciplina*": "ESTRATÉGIADE MARKETING",
    "CH cursada*": "140",
    "Período cursado": "4",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9,8",
    "Faltas": "",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "01490001",
    "Código da disciplina cursada*": "ADM15",
    "Nome da disciplina*": "GESTÃO DEVENDAS",
    "CH cursada*": "120",
    "Período cursado": "4",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9,5",
    "Faltas": "",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "01490001",
    "Código da disciplina cursada*": "ADM16",
    "Nome da disciplina*": "CADEIADE SUPRIMENTOS",
    "CH cursada*": "120",
    "Período cursado": "5",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9",
    "Faltas": "",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "01490001",
    "Código da disciplina cursada*": "ADM16",
    "Nome da disciplina*": "GESTÃO DAPRODUÇÃO E DAQUALIDADE",
    "CH cursada*": "120",
    "Período cursado": "5",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9,6",
    "Faltas": "",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "01490001",
    "Código da disciplina cursada*": "ADM17",
    "Nome da disciplina*": "GESTÃO DE ESTOQUES E PESQUISAOPERACIONAIS",
    "CH cursada*": "100",
    "Período cursado": "5",
    "Ano/semestre cursado*": "",
    "Nota/MF": "7",
    "Faltas": "",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "01490001",
    "Código da disciplina cursada*": "ADM19",
    "Nome da disciplina*": "ADMINISTRAÇÃO FINANCEIRA",
    "CH cursada*": "120",
    "Período cursado": "6",
    "Ano/semestre cursado*": "",
    "Nota/MF": "",
    "Faltas": "",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "CU"
  },
  {
    "Matrícula*": "01490001",
    "Código da disciplina cursada*": "ADM19",
    "Nome da disciplina*": "CONTABILIDADE GERENCIAL",
    "CH cursada*": "140",
    "Período cursado": "6",
    "Ano/semestre cursado*": "",
    "Nota/MF": "",
    "Faltas": "",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "CU"
  },
  {
    "Matrícula*": "01490001",
    "Código da disciplina cursada*": "ADM18",
    "Nome da disciplina*": "ORÇAMENTO EMPRESARIAL",
    "CH cursada*": "140",
    "Período cursado": "6",
    "Ano/semestre cursado*": "",
    "Nota/MF": "",
    "Faltas": "",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "CU"
  },
  {
    "Matrícula*": "00192389",
    "Código da disciplina cursada*": "A101",
    "Nome da disciplina*": "COMUNICAÇÃO E EXPRESSÃO",
    "CH cursada*": "34",
    "Período cursado": "1",
    "Ano/semestre cursado*": "",
    "Nota/MF": "",
    "Faltas": "",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "OU"
  },
  {
    "Matrícula*": "00192389",
    "Código da disciplina cursada*": "A104",
    "Nome da disciplina*": "TEORIAE GESTÃO DAS ORGANIZAÇÕES",
    "CH cursada*": "68",
    "Período cursado": "1",
    "Ano/semestre cursado*": "",
    "Nota/MF": "7,5",
    "Faltas": "8",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00192389",
    "Código da disciplina cursada*": "A107",
    "Nome da disciplina*": "TEORIAGERALDAADMINISTRAÇÃO II",
    "CH cursada*": "68",
    "Período cursado": "2",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00192389",
    "Código da disciplina cursada*": "ADM04",
    "Nome da disciplina*": "ATIVIDADES EXTENSIONISTAS III",
    "CH cursada*": "34",
    "Período cursado": "3",
    "Ano/semestre cursado*": "",
    "Nota/MF": "8,5",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00192389",
    "Código da disciplina cursada*": "A131",
    "Nome da disciplina*": "CIÊNCIAS POLÍTICA",
    "CH cursada*": "68",
    "Período cursado": "3",
    "Ano/semestre cursado*": "",
    "Nota/MF": "10",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00192389",
    "Código da disciplina cursada*": "C115",
    "Nome da disciplina*": "ESTATÍSTICAE MÉTODOS QUANTITATIVOS",
    "CH cursada*": "34",
    "Período cursado": "3",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9,5",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00192389",
    "Código da disciplina cursada*": "A132",
    "Nome da disciplina*": "GESTÃO DE PESSOAS",
    "CH cursada*": "68",
    "Período cursado": "3",
    "Ano/semestre cursado*": "",
    "Nota/MF": "8,8",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00192389",
    "Código da disciplina cursada*": "A133",
    "Nome da disciplina*": "MERCADO E MARKETING",
    "CH cursada*": "68",
    "Período cursado": "3",
    "Ano/semestre cursado*": "",
    "Nota/MF": "8,3",
    "Faltas": "8",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00192389",
    "Código da disciplina cursada*": "A130",
    "Nome da disciplina*": "TECNOLOGIADAINFORMAÇÃO E DACOMUNICAÇÃO",
    "CH cursada*": "68",
    "Período cursado": "3",
    "Ano/semestre cursado*": "",
    "Nota/MF": "10",
    "Faltas": "4",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00192389",
    "Código da disciplina cursada*": "ADM05",
    "Nome da disciplina*": "ATIVIDADES EXTENSIONISTAS IV",
    "CH cursada*": "34",
    "Período cursado": "4",
    "Ano/semestre cursado*": "",
    "Nota/MF": "10",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00192389",
    "Código da disciplina cursada*": "A117",
    "Nome da disciplina*": "GESTÃO DAPRODUÇÃO",
    "CH cursada*": "68",
    "Período cursado": "4",
    "Ano/semestre cursado*": "",
    "Nota/MF": "8",
    "Faltas": "12",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00192389",
    "Código da disciplina cursada*": "A119",
    "Nome da disciplina*": "GESTÃO DE SISTEMAS DE INFORMAÇÃO",
    "CH cursada*": "34",
    "Período cursado": "4",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00192389",
    "Código da disciplina cursada*": "A121",
    "Nome da disciplina*": "LOGÍSTICAE RECURSOS MATERIAIS",
    "CH cursada*": "68",
    "Período cursado": "4",
    "Ano/semestre cursado*": "",
    "Nota/MF": "8,5",
    "Faltas": "12",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00192389",
    "Código da disciplina cursada*": "A120",
    "Nome da disciplina*": "MATEMÁTICAFINANCEIRA",
    "CH cursada*": "68",
    "Período cursado": "4",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9",
    "Faltas": "6",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00192389",
    "Código da disciplina cursada*": "A118",
    "Nome da disciplina*": "PSICOLOGIAORGANIZACIONAL",
    "CH cursada*": "68",
    "Período cursado": "4",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9,8",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "CC01",
    "Nome da disciplina*": "ATIVIDADES EXTENSIONISTAS I",
    "CH cursada*": "34",
    "Período cursado": "1",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C101",
    "Nome da disciplina*": "COMUNICAÇÃO E EXPRESSÃO",
    "CH cursada*": "34",
    "Período cursado": "1",
    "Ano/semestre cursado*": "",
    "Nota/MF": "7,1",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C103",
    "Nome da disciplina*": "CONTABILIDADE BÁSICA",
    "CH cursada*": "68",
    "Período cursado": "1",
    "Ano/semestre cursado*": "",
    "Nota/MF": "8",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C106",
    "Nome da disciplina*": "LABORATÓRIO CONTÁBILI - CONSTITUIÇÃO EMPRESA",
    "CH cursada*": "68",
    "Período cursado": "1",
    "Ano/semestre cursado*": "",
    "Nota/MF": "7",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C104",
    "Nome da disciplina*": "METODOLOGIACIENTÍFICA",
    "CH cursada*": "68",
    "Período cursado": "1",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9,2",
    "Faltas": "1",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C102",
    "Nome da disciplina*": "SOCIOLOGIAEANTROPOLOGIA",
    "CH cursada*": "34",
    "Período cursado": "1",
    "Ano/semestre cursado*": "",
    "Nota/MF": "7",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C105",
    "Nome da disciplina*": "TEORIAGERALDAADMINISTRAÇÃO",
    "CH cursada*": "34",
    "Período cursado": "1",
    "Ano/semestre cursado*": "",
    "Nota/MF": "10",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "CC02",
    "Nome da disciplina*": "ATIVIDADES EXTENSIONISTAS II",
    "CH cursada*": "34",
    "Período cursado": "2",
    "Ano/semestre cursado*": "",
    "Nota/MF": "7",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C108",
    "Nome da disciplina*": "CONTABILIDADE COMERCIAL",
    "CH cursada*": "68",
    "Período cursado": "2",
    "Ano/semestre cursado*": "",
    "Nota/MF": "8",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AF"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C112",
    "Nome da disciplina*": "DIREITO COMERCIALE LEGISLAÇÃO SOCIETÁRIA",
    "CH cursada*": "34",
    "Período cursado": "2",
    "Ano/semestre cursado*": "",
    "Nota/MF": "7,3",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C110",
    "Nome da disciplina*": "ECONOMIAE MERCADOS GLOBALIZADOS",
    "CH cursada*": "68",
    "Período cursado": "2",
    "Ano/semestre cursado*": "",
    "Nota/MF": "7,7",
    "Faltas": "4",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "CONT101",
    "Nome da disciplina*": "LABORATÓRIO CONTÁBIL- II - REGISTROS CONTÁBEIS",
    "CH cursada*": "68",
    "Período cursado": "2",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9,2",
    "Faltas": "4",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C114",
    "Nome da disciplina*": "LEGISLAÇÃOTRIBUTÁRIA",
    "CH cursada*": "34",
    "Período cursado": "2",
    "Ano/semestre cursado*": "",
    "Nota/MF": "7,5",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C102",
    "Nome da disciplina*": "MATEMÁTICAAPLICADA",
    "CH cursada*": "34",
    "Período cursado": "2",
    "Ano/semestre cursado*": "",
    "Nota/MF": "7,7",
    "Faltas": "7",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "CC03",
    "Nome da disciplina*": "ATIVIDADES EXTENSIONISTAS III",
    "CH cursada*": "34",
    "Período cursado": "3",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C117",
    "Nome da disciplina*": "CONTABILIDADE E PLANEJAMENTOTRIBUTÁRIO",
    "CH cursada*": "68",
    "Período cursado": "3",
    "Ano/semestre cursado*": "",
    "Nota/MF": "7,8",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C115",
    "Nome da disciplina*": "ESTATÍSTICAE MÉTODOS QUANTITATIVOS",
    "CH cursada*": "34",
    "Período cursado": "3",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C113",
    "Nome da disciplina*": "ESTRUTURADAS DEMONSTRAÇÕES CONTÁBEIS I",
    "CH cursada*": "68",
    "Período cursado": "3",
    "Ano/semestre cursado*": "",
    "Nota/MF": "7,4",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "CONT102",
    "Nome da disciplina*": "LABORATÓRIO CONTÁBIL-III - REGISTROSTRABALHISTA",
    "CH cursada*": "68",
    "Período cursado": "3",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9,6",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "CC05",
    "Nome da disciplina*": "ATIVIDADES EXTENSIONISTAS IV",
    "CH cursada*": "34",
    "Período cursado": "4",
    "Ano/semestre cursado*": "",
    "Nota/MF": "8,5",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C118",
    "Nome da disciplina*": "CONTABILIDADE E SISTEMAS DE CUSTOS",
    "CH cursada*": "68",
    "Período cursado": "4",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9,8",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C120",
    "Nome da disciplina*": "ESTRUTURADAS DEMONSTRAÇÕES CONTÁBEIS II",
    "CH cursada*": "68",
    "Período cursado": "4",
    "Ano/semestre cursado*": "",
    "Nota/MF": "8,8",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "CONT103",
    "Nome da disciplina*": "LABORATÓRIO CONTÁBIL-IV- REGISTROS FISCAIS",
    "CH cursada*": "68",
    "Período cursado": "4",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C119",
    "Nome da disciplina*": "MATEMÁTICAFINANCEIRA",
    "CH cursada*": "68",
    "Período cursado": "4",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9,3",
    "Faltas": "4",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C109",
    "Nome da disciplina*": "PSICOLOGIADAS ORGANIZACOES",
    "CH cursada*": "68",
    "Período cursado": "4",
    "Ano/semestre cursado*": "",
    "Nota/MF": "8,1",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C149",
    "Nome da disciplina*": "ANÁLISE DAS DEMONSTRAÇÕES CONTÁBEIS",
    "CH cursada*": "68",
    "Período cursado": "5",
    "Ano/semestre cursado*": "",
    "Nota/MF": "0",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "OU"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C149",
    "Nome da disciplina*": "ANÁLISE DAS DEMONSTRAÇÕES CONTÁBEIS",
    "CH cursada*": "68",
    "Período cursado": "5",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9,5",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C125",
    "Nome da disciplina*": "CONTABILIDADE RURAL",
    "CH cursada*": "68",
    "Período cursado": "5",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9,3",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C140",
    "Nome da disciplina*": "LABORATÓRIO CONTÁBILV– SIMPLES NACIONAL",
    "CH cursada*": "68",
    "Período cursado": "5",
    "Ano/semestre cursado*": "",
    "Nota/MF": "8,8",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C129",
    "Nome da disciplina*": "CONTABILIDADE GERENCIALE CONTROLADORIA",
    "CH cursada*": "34",
    "Período cursado": "6",
    "Ano/semestre cursado*": "",
    "Nota/MF": "8,5",
    "Faltas": "4",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C1262",
    "Nome da disciplina*": "PERÍCIACONTÁBILEARBITRAGEM",
    "CH cursada*": "68",
    "Período cursado": "6",
    "Ano/semestre cursado*": "",
    "Nota/MF": "8,5",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "CC01",
    "Nome da disciplina*": "AUDITORIA",
    "CH cursada*": "68",
    "Período cursado": "7",
    "Ano/semestre cursado*": "",
    "Nota/MF": "8,5",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C148",
    "Nome da disciplina*": "LABORATóRIO CONTáBILVII – LUCRO REAL",
    "CH cursada*": "68",
    "Período cursado": "7",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "A132",
    "Nome da disciplina*": "PESQUISAEANÁLISE MERCADOLÓGICA",
    "CH cursada*": "68",
    "Período cursado": "7",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9,5",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "CONT69",
    "Nome da disciplina*": "AUDITORIAPUBLICAE PRESTAÇÃO DE CONTA",
    "CH cursada*": "68",
    "Período cursado": "8",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C133",
    "Nome da disciplina*": "CONTABILIDADEAPLICADAAOUTRAS EMPRESAS",
    "CH cursada*": "68",
    "Período cursado": "8",
    "Ano/semestre cursado*": "",
    "Nota/MF": "8,3",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C142",
    "Nome da disciplina*": "CONTABILIDADEAVANÇADA",
    "CH cursada*": "68",
    "Período cursado": "8",
    "Ano/semestre cursado*": "",
    "Nota/MF": "7",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C136",
    "Nome da disciplina*": "GESTÃO FINANCEIRAE ORÇAMENTÁRIA",
    "CH cursada*": "34",
    "Período cursado": "8",
    "Ano/semestre cursado*": "",
    "Nota/MF": "9,5",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C137",
    "Nome da disciplina*": "SISTEMAFINANCEIRO E MERCADO DE CAPITAIS",
    "CH cursada*": "34",
    "Período cursado": "8",
    "Ano/semestre cursado*": "",
    "Nota/MF": "7,5",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  },
  {
    "Matrícula*": "00290004",
    "Código da disciplina cursada*": "C135",
    "Nome da disciplina*": "TRABALHO DE CONCLUSãO DE CURSO –ARTIGO",
    "CH cursada*": "68",
    "Período cursado": "8",
    "Ano/semestre cursado*": "",
    "Nota/MF": "10",
    "Faltas": "0",
    "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)": "AD"
  }
];

const MATRIZES: Record<string, unknown>[] = [
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "01",
    "Código do componente*": "A101",
    "Nome do componente*": "COMUNICAÇÃO E EXPRESSÃO",
    "Período na grade*": "1",
    "CH do componente*": "68",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "01",
    "Código do componente*": "16",
    "Nome do componente*": "CONTABILIDADE GERAL",
    "Período na grade*": "1",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "01",
    "Código do componente*": "A106",
    "Nome do componente*": "ÉTICA PROFISSIONAL E FILOSOFIA",
    "Período na grade*": "1",
    "CH do componente*": "34",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "01",
    "Código do componente*": "A102",
    "Nome do componente*": "METODOLOGIA CIENTÍFICA",
    "Período na grade*": "1",
    "CH do componente*": "68",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "01",
    "Código do componente*": "A105",
    "Nome do componente*": "SOCIOLOGIA E ANTROPOLOGIA",
    "Período na grade*": "1",
    "CH do componente*": "34",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "01",
    "Código do componente*": "A104",
    "Nome do componente*": "TEORIA E GESTÃO DAS ORGANIZAÇÕES",
    "Período na grade*": "1",
    "CH do componente*": "68",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "01",
    "Código do componente*": "A103",
    "Nome do componente*": "TEORIA GERAL DA ADMINISTRAÇÃO I",
    "Período na grade*": "1",
    "CH do componente*": "68",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "01",
    "Código do componente*": "A110",
    "Nome do componente*": "CONTABILIDADE BÁSICA",
    "Período na grade*": "2",
    "CH do componente*": "68",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "01",
    "Código do componente*": "A109",
    "Nome do componente*": "ECONOMIA E MERCADOS GLOBALIZADOS",
    "Período na grade*": "2",
    "CH do componente*": "68",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "01",
    "Código do componente*": "A111",
    "Nome do componente*": "INSTITUIÇÕES DE DIREITO PÚBLICO E PRIVADO",
    "Período na grade*": "2",
    "CH do componente*": "68",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "01",
    "Código do componente*": "A108",
    "Nome do componente*": "MATEMÁTICA APLICADA",
    "Período na grade*": "2",
    "CH do componente*": "68",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "01",
    "Código do componente*": "A107",
    "Nome do componente*": "TEORIA GERAL DA ADMINISTRAÇÃO II",
    "Período na grade*": "2",
    "CH do componente*": "68",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "A110",
    "Nome do componente*": "CONTABILIDADE BÁSICA",
    "Período na grade*": "1",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM06",
    "Nome do componente*": "EMPREENDEDORISMO",
    "Período na grade*": "1",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "A103",
    "Nome do componente*": "TEORIA GERAL DA ADMINISTRAÇÃO",
    "Período na grade*": "1",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM09",
    "Nome do componente*": "ECONOMIA",
    "Período na grade*": "2",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM09",
    "Nome do componente*": "GESTÃO DO DESEMPENHO",
    "Período na grade*": "2",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM10",
    "Nome do componente*": "MATEMÁTICA FINANCEIRA",
    "Período na grade*": "2",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM11",
    "Nome do componente*": "ATRAÇÃO E SELEÇÃO DE TALENTOS",
    "Período na grade*": "3",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM10",
    "Nome do componente*": "CULTURA ORGANIZACIONAL",
    "Período na grade*": "3",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM12",
    "Nome do componente*": "ESTATÍSTICA ECONÔMICA",
    "Período na grade*": "3",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM13",
    "Nome do componente*": "COMPORTAMENTO DO CONSUMIDOR",
    "Período na grade*": "4",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM14",
    "Nome do componente*": "ESTRATÉGIA DE MARKETING",
    "Período na grade*": "4",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM15",
    "Nome do componente*": "GESTÃO DE VENDAS",
    "Período na grade*": "4",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM16",
    "Nome do componente*": "CADEIA DE SUPRIMENTOS",
    "Período na grade*": "5",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM16",
    "Nome do componente*": "GESTÃO DA PRODUÇÃO",
    "Período na grade*": "5",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM17",
    "Nome do componente*": "GESTÃO DE ESTOQUES E PESQUISA OPERACIONAIS",
    "Período na grade*": "5",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM19",
    "Nome do componente*": "ADMINISTRAÇÃO FINANCEIRA",
    "Período na grade*": "6",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM19",
    "Nome do componente*": "CONTABILIDADE GERENCIAL",
    "Período na grade*": "6",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM18",
    "Nome do componente*": "ORÇAMENTO EMPRESARIAL",
    "Período na grade*": "6",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM22",
    "Nome do componente*": "ADMINISTRAÇÃO DE SISTEMA DE INFORMAÇÃO",
    "Período na grade*": "7",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM21",
    "Nome do componente*": "ALGORÍTIMOS E ESTRUTURA DE DADOS",
    "Período na grade*": "7",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM21",
    "Nome do componente*": "ANáLISE DE INVESTIMENTOS E MERCADO DE CAPITAIS",
    "Período na grade*": "7",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM31",
    "Nome do componente*": "CONTABILIDADE PÚBLICA",
    "Período na grade*": "7",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM29",
    "Nome do componente*": "ESTATÍSTICA APLICADA",
    "Período na grade*": "7",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM23",
    "Nome do componente*": "ADMINISTRAÇÃO ESTRATÉGICA",
    "Período na grade*": "8",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM20",
    "Nome do componente*": "ASPECTOS JURÍDICOS",
    "Período na grade*": "8",
    "CH do componente*": "80",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM28",
    "Nome do componente*": "ESTÁGIO SUPERVISIONADO",
    "Período na grade*": "8",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Estágio"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM27",
    "Nome do componente*": "MERCADO INTERNACIONAL",
    "Período na grade*": "8",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "02",
    "Código do componente*": "ADM26",
    "Nome do componente*": "LIBRAS",
    "Período na grade*": "",
    "CH do componente*": "40",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Optativa"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM01",
    "Nome do componente*": "EMPREENDEDORISMO",
    "Período na grade*": "1",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "16",
    "Nome do componente*": "METODOLOGIA CIENTÍFICA",
    "Período na grade*": "1",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM02",
    "Nome do componente*": "TEORIA GERAL DA ADMINISTRAÇÃO",
    "Período na grade*": "1",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM27",
    "Nome do componente*": "EDUCAÇÃO, DIREITOS HUMANOS E DIVERSIDADE",
    "Período na grade*": "2",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM22",
    "Nome do componente*": "GOVERNANÇA, SUSTENTABILIDADE E MEIO AMBIENTE",
    "Período na grade*": "2",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM12",
    "Nome do componente*": "LÍNGUA PORTUGUESA",
    "Período na grade*": "2",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "02",
    "Nome do componente*": "ECONOMIA",
    "Período na grade*": "3",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "03",
    "Nome do componente*": "GESTÃO DO DESEMPENHO",
    "Período na grade*": "3",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM28",
    "Nome do componente*": "PLANO ESTRATÉGICO",
    "Período na grade*": "3",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM28",
    "Nome do componente*": "ATRAÇÃO E SELEÇÃO DE TALENTOS",
    "Período na grade*": "4",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM32",
    "Nome do componente*": "COMPORTAMENTO DO CONSUMIDOR",
    "Período na grade*": "4",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM10",
    "Nome do componente*": "CULTURA ORGANIZACIONAL",
    "Período na grade*": "4",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM14",
    "Nome do componente*": "ESTRATÉGIA DE MARKETING",
    "Período na grade*": "4",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM27",
    "Nome do componente*": "FORMAÇÃO DE LÍDERES E GESTÃO DE EQUIPES",
    "Período na grade*": "4",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM15",
    "Nome do componente*": "GESTÃO DE VENDAS",
    "Período na grade*": "4",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM16",
    "Nome do componente*": "CADEIA DE SUPRIMENTOS",
    "Período na grade*": "5",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM29",
    "Nome do componente*": "ESTATÍSTICA ECONÔMICA",
    "Período na grade*": "5",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM16",
    "Nome do componente*": "GESTÃO DA PRODUÇÃO E DA QUALIDADE",
    "Período na grade*": "5",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM17",
    "Nome do componente*": "GESTÃO DE ESTOQUES E PESQUISA OPERACIONAIS",
    "Período na grade*": "5",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM19",
    "Nome do componente*": "ADMINISTRAÇÃO FINANCEIRA",
    "Período na grade*": "6",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM24",
    "Nome do componente*": "ASPECTOS JURÍDICOS",
    "Período na grade*": "6",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM11",
    "Nome do componente*": "ATRAÇÃO E SELEÇÃO DE TALENTOS",
    "Período na grade*": "6",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM19",
    "Nome do componente*": "CONTABILIDADE GERENCIAL",
    "Período na grade*": "6",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM31",
    "Nome do componente*": "CONTABILIDADE PÚBLICA",
    "Período na grade*": "6",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM18",
    "Nome do componente*": "ORÇAMENTO EMPRESARIAL",
    "Período na grade*": "6",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM21",
    "Nome do componente*": "ANáLISE DE INVESTIMENTOS E MERCADO DE CAPITAIS",
    "Período na grade*": "7",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM28",
    "Nome do componente*": "ESTÁGIO SUPERVISIONADO",
    "Período na grade*": "7",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Estágio"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM10",
    "Nome do componente*": "MATEMÁTICA FINANCEIRA",
    "Período na grade*": "7",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM23",
    "Nome do componente*": "ADMINISTRAÇÃO ESTRATÉGICA",
    "Período na grade*": "8",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM27",
    "Nome do componente*": "MERCADO INTERNACIONAL",
    "Período na grade*": "8",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "03",
    "Código do componente*": "ADM26",
    "Nome do componente*": "LIBRAS",
    "Período na grade*": "",
    "CH do componente*": "40",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Optativa"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "ADM01",
    "Nome do componente*": "EMPREENDEDORISMO",
    "Período na grade*": "1",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "16",
    "Nome do componente*": "METODOLOGIA CIENTÍFICA",
    "Período na grade*": "1",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "ADM02",
    "Nome do componente*": "TEORIA GERAL DA ADMINISTRAÇÃO",
    "Período na grade*": "1",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "ADM27",
    "Nome do componente*": "EDUCAÇÃO, DIREITOS HUMANOS E DIVERSIDADE",
    "Período na grade*": "2",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "ADM22",
    "Nome do componente*": "GOVERNANÇA, SUSTENTABILIDADE E MEIO AMBIENTE",
    "Período na grade*": "2",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "ADM12",
    "Nome do componente*": "LÍNGUA PORTUGUESA",
    "Período na grade*": "2",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "02",
    "Nome do componente*": "ECONOMIA",
    "Período na grade*": "3",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "03",
    "Nome do componente*": "GESTÃO DO DESEMPENHO",
    "Período na grade*": "3",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "ADM28",
    "Nome do componente*": "PLANO ESTRATÉGICO",
    "Período na grade*": "3",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "ADM28",
    "Nome do componente*": "ATRAÇÃO E SELEÇÃO DE TALENTOS",
    "Período na grade*": "4",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "ADM32",
    "Nome do componente*": "COMPORTAMENTO DO CONSUMIDOR",
    "Período na grade*": "4",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "ADM14",
    "Nome do componente*": "ESTRATÉGIA DE MARKETING E GESTÃO DE VENDAS",
    "Período na grade*": "4",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "ADM27",
    "Nome do componente*": "FORMAÇÃO DE LÍDERES E GESTÃO DE EQUIPES",
    "Período na grade*": "4",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "ADM19",
    "Nome do componente*": "ADMINISTRAÇÃO FINANCEIRA",
    "Período na grade*": "5",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "ADM19",
    "Nome do componente*": "CONTABILIDADE GERENCIAL",
    "Período na grade*": "5",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "ADM16",
    "Nome do componente*": "MATEMÁTICA FINANCEIRA",
    "Período na grade*": "5",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "ADM24",
    "Nome do componente*": "ASPECTOS JURÍDICOS",
    "Período na grade*": "6",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "ADM31",
    "Nome do componente*": "CONTABILIDADE PÚBLICA",
    "Período na grade*": "6",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "ADM18",
    "Nome do componente*": "ORÇAMENTO EMPRESARIAL",
    "Período na grade*": "6",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "ADM21",
    "Nome do componente*": "CADEIA DE SUPRIMENTOS",
    "Período na grade*": "7",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "ADM28",
    "Nome do componente*": "GESTÃO DA PRODUÇÃO E DA QUALIDADE",
    "Período na grade*": "7",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "ADM10",
    "Nome do componente*": "GESTÃO DE ESTOQUES E PESQUISA OPERACIONAIS",
    "Período na grade*": "7",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "ADM23",
    "Nome do componente*": "ADMINISTRAÇÃO ESTRATÉGICA",
    "Período na grade*": "8",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "ADM31",
    "Nome do componente*": "ANáLISE DE INVESTIMENTOS E MERCADO DE CAPITAIS",
    "Período na grade*": "8",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "ADM30",
    "Nome do componente*": "ESTÁGIO SUPERVISIONADO",
    "Período na grade*": "8",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Estágio"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "ADM27",
    "Nome do componente*": "MERCADO INTERNACIONAL",
    "Período na grade*": "8",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "04",
    "Código do componente*": "ADM26",
    "Nome do componente*": "LIBRAS",
    "Período na grade*": "",
    "CH do componente*": "40",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Optativa"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "03",
    "Nome do componente*": "ATRAÇÃO E SELEÇÃO DE TALENTOS",
    "Período na grade*": "1",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "03",
    "Nome do componente*": "CONTABILIDADE GERAL",
    "Período na grade*": "1",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "02",
    "Nome do componente*": "EMPREENDEDORISMO",
    "Período na grade*": "1",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "10",
    "Nome do componente*": "EMPREENDEDORISMO",
    "Período na grade*": "1",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "04",
    "Nome do componente*": "METODOLOGIA CIENTÍFICA",
    "Período na grade*": "1",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "01",
    "Nome do componente*": "TEORIA GERAL DA ADMINISTRAÇÃO",
    "Período na grade*": "1",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "02",
    "Nome do componente*": "ECONOMIA",
    "Período na grade*": "2",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "12",
    "Nome do componente*": "EDUCAÇÃO, DIREITOS HUMANOS E DIVERSIDADE",
    "Período na grade*": "2",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "01",
    "Nome do componente*": "GESTÃO DO DESEMPENHO",
    "Período na grade*": "2",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "05",
    "Nome do componente*": "GESTÃO DO DESEMPENHO",
    "Período na grade*": "2",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "02",
    "Nome do componente*": "GOVERNANÇA, SUSTENTABILIDADE E MEIO AMBIENTE",
    "Período na grade*": "2",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "11",
    "Nome do componente*": "GOVERNANÇA, SUSTENTABILIDADE E MEIO AMBIENTE",
    "Período na grade*": "2",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "10",
    "Nome do componente*": "LÍNGUA PORTUGUESA",
    "Período na grade*": "2",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "01",
    "Nome do componente*": "MATEMÁTICA FINANCEIRA",
    "Período na grade*": "2",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "03",
    "Nome do componente*": "MATEMÁTICA FINANCEIRA",
    "Período na grade*": "2",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "05",
    "Nome do componente*": "ATRAÇÃO E SELEÇÃO DE TALENTOS",
    "Período na grade*": "3",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "03",
    "Nome do componente*": "CULTURA ORGANIZACIONAL",
    "Período na grade*": "3",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "06",
    "Nome do componente*": "ESTATÍSTICA ECONÔMICA",
    "Período na grade*": "3",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "01",
    "Nome do componente*": "COMPORTAMENTO DO CONSUMIDOR",
    "Período na grade*": "4",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "06",
    "Nome do componente*": "COMPORTAMENTO DO CONSUMIDOR",
    "Período na grade*": "4",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "06",
    "Nome do componente*": "ESTRATÉGIA DE MARKETING",
    "Período na grade*": "4",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "06",
    "Nome do componente*": "GESTÃO DE VENDAS",
    "Período na grade*": "4",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "07",
    "Nome do componente*": "CADEIA DE SUPRIMENTOS",
    "Período na grade*": "5",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "08",
    "Nome do componente*": "GESTÃO DA PRODUÇÃO E DA QUALIDADE",
    "Período na grade*": "5",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "08",
    "Nome do componente*": "GESTÃO DE ESTOQUES E PESQUISA OPERACIONAIS",
    "Período na grade*": "5",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "01",
    "Nome do componente*": "GESTÃO DE ESTOQUES E PESQUISA OPERACIONAIS",
    "Período na grade*": "5",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "09",
    "Nome do componente*": "CONTABILIDADE GERENCIAL",
    "Período na grade*": "6",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "09",
    "Nome do componente*": "ORÇAMENTO EMPRESARIAL",
    "Período na grade*": "6",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "10",
    "Nome do componente*": "ESTÁGIO SUPERVISIONADO",
    "Período na grade*": "7",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Estágio"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "11",
    "Nome do componente*": "ADMINISTRAÇÃO ESTRATÉGICA",
    "Período na grade*": "8",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "12",
    "Nome do componente*": "ASPECTOS JURÍDICOS",
    "Período na grade*": "8",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "11",
    "Código do componente*": "13",
    "Nome do componente*": "MERCADO INTERNACIONAL",
    "Período na grade*": "8",
    "CH do componente*": "140",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "20",
    "Código do componente*": "ADM61",
    "Nome do componente*": "ADMINISTRACAO",
    "Período na grade*": "4",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "20",
    "Código do componente*": "ADM11",
    "Nome do componente*": "ATRAÇÃO E SELEÇÃO DE TALENTOS",
    "Período na grade*": "4",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "20",
    "Código do componente*": "ADM60",
    "Nome do componente*": "COMPORTAMENTO DO CONSUMIDOR",
    "Período na grade*": "4",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "20",
    "Código do componente*": "ADM10",
    "Nome do componente*": "CULTURA ORGANIZACIONAL",
    "Período na grade*": "4",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "20",
    "Código do componente*": "ADM14",
    "Nome do componente*": "ESTRATÉGIA DE MARKETING",
    "Período na grade*": "4",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "20",
    "Código do componente*": "ADM30",
    "Nome do componente*": "ESTRATÉGIAS DE MARKETING E VENDAS",
    "Período na grade*": "4",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "20",
    "Código do componente*": "ADM13",
    "Nome do componente*": "FORMAÇÃO DE LÍDERES E GESTÃO DE EQUIPES",
    "Período na grade*": "4",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "20",
    "Código do componente*": "ADM15",
    "Nome do componente*": "GESTÃO DE VENDAS",
    "Período na grade*": "4",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "20",
    "Código do componente*": "ADM16",
    "Nome do componente*": "CADEIA DE SUPRIMENTOS",
    "Período na grade*": "5",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "20",
    "Código do componente*": "ADM29",
    "Nome do componente*": "ESTATÍSTICA ECONÔMICA",
    "Período na grade*": "5",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "20",
    "Código do componente*": "ADM16",
    "Nome do componente*": "GESTÃO DA PRODUÇÃO E DA QUALIDADE",
    "Período na grade*": "5",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "20",
    "Código do componente*": "ADM17",
    "Nome do componente*": "GESTÃO DE ESTOQUES E PESQUISA OPERACIONAIS",
    "Período na grade*": "5",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "20",
    "Código do componente*": "ADM19",
    "Nome do componente*": "ADMINISTRAÇÃO FINANCEIRA",
    "Período na grade*": "6",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "20",
    "Código do componente*": "ADM11",
    "Nome do componente*": "ATRAÇÃO E SELEÇÃO DE TALENTOS",
    "Período na grade*": "6",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "20",
    "Código do componente*": "ADM18",
    "Nome do componente*": "ORÇAMENTO EMPRESARIAL",
    "Período na grade*": "6",
    "CH do componente*": "120",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "20",
    "Código do componente*": "ADM23",
    "Nome do componente*": "ADMINISTRAÇÃO ESTRATÉGICA",
    "Período na grade*": "8",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "20",
    "Código do componente*": "ADM24",
    "Nome do componente*": "ASPECTOS JURÍDICOS",
    "Período na grade*": "8",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO - EAD",
    "Grade*": "20",
    "Código do componente*": "ADM27",
    "Nome do componente*": "MERCADO INTERNACIONAL",
    "Período na grade*": "8",
    "CH do componente*": "100",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Obrigatória"
  },
  {
    "Curso*": "ADMINISTRAÇÃO",
    "Grade*": "06",
    "Código do componente*": "A141",
    "Nome do componente*": "LINGUAGEM BRASILEIRA DE SINAIS",
    "Período na grade*": "",
    "CH do componente*": "68",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Optativa"
  },
  {
    "Curso*": "CIÊNCIAS CONTÁBEIS",
    "Grade*": "02",
    "Código do componente*": "C149",
    "Nome do componente*": "LINGUAGEM BRASILEIRA DE SINAIS",
    "Período na grade*": "",
    "CH do componente*": "72",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Optativa"
  },
  {
    "Curso*": "CIÊNCIAS CONTÁBEIS",
    "Grade*": "03",
    "Código do componente*": "C149",
    "Nome do componente*": "LINGUAGEM BRASILEIRA DE SINAIS",
    "Período na grade*": "",
    "CH do componente*": "68",
    "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)": "Optativa"
  }
];

const PROFESSORES: Record<string, unknown>[] = [
  {
    "Código do professor": "581",
    "Nome completo*": "ADRIANO ALVES DA SILVA",
    "Titulação (Graduado/Especialista/Mestre/Doutor)": "",
    "Regime (Horista/Parcial/Integral)": "",
    "Coordenação vinculada": "GRADUAÇÃO",
    "E-mail": "",
    "Telefone": ""
  },
  {
    "Código do professor": "582",
    "Nome completo*": "ADRIANO ALVES DA SILVA",
    "Titulação (Graduado/Especialista/Mestre/Doutor)": "",
    "Regime (Horista/Parcial/Integral)": "",
    "Coordenação vinculada": "GRADUAÇÃO",
    "E-mail": "",
    "Telefone": ""
  }
];

const ALOCACOES: Record<string, unknown>[] = [
  {
    "Curso*": "ADMINISTRAÇÃO",
    "Ano/semestre*": "2026/2",
    "Período": "1º",
    "Turma": "ADM-1A2026/02",
    "Código da disciplina*": "",
    "Disciplina*": "ATIVIDADES EXTENSIONISTAS I",
    "Professor*": "LIDIANE RODRIGUES DA ROCHA",
    "Código do professor": "875"
  },
  {
    "Curso*": "ADMINISTRAÇÃO",
    "Ano/semestre*": "2026/2",
    "Período": "1º",
    "Turma": "ADM-1A2026/02",
    "Código da disciplina*": "",
    "Disciplina*": "COMUNICAÇÃO E EXPRESSÃO",
    "Professor*": "MARIA VERôNICA DE CARVALHO SILVA",
    "Código do professor": "1194"
  },
  {
    "Curso*": "ADMINISTRAÇÃO",
    "Ano/semestre*": "2026/2",
    "Período": "1º",
    "Turma": "ADM-1A2026/02",
    "Código da disciplina*": "",
    "Disciplina*": "FILOSOFIA E ÉTICA",
    "Professor*": "AURICELIA MARIA DA CRUZ E SILVA MOREIRA",
    "Código do professor": "448"
  },
  {
    "Curso*": "ADMINISTRAÇÃO",
    "Ano/semestre*": "2026/2",
    "Período": "1º",
    "Turma": "ADM-1A2026/02",
    "Código da disciplina*": "",
    "Disciplina*": "METODOLOGIA CIENTÍFICA",
    "Professor*": "DORIANE BRAGA NUNES BILAC",
    "Código do professor": "120"
  },
  {
    "Curso*": "ADMINISTRAÇÃO",
    "Ano/semestre*": "2026/2",
    "Período": "1º",
    "Turma": "ADM-1A2026/02",
    "Código da disciplina*": "",
    "Disciplina*": "SOCIOLOGIA E ANTROPOLOGIA",
    "Professor*": "AURICELIA MARIA DA CRUZ E SILVA MOREIRA",
    "Código do professor": "448"
  },
  {
    "Curso*": "ADMINISTRAÇÃO",
    "Ano/semestre*": "2026/2",
    "Período": "1º",
    "Turma": "ADM-1A2026/02",
    "Código da disciplina*": "",
    "Disciplina*": "TEORIA E GESTÃO DAS ORGANIZAÇÕES",
    "Professor*": "ROBERTO MAURO GUARDA",
    "Código do professor": "332"
  },
  {
    "Curso*": "ADMINISTRAÇÃO",
    "Ano/semestre*": "2026/2",
    "Período": "1º",
    "Turma": "ADM-1A2026/02",
    "Código da disciplina*": "",
    "Disciplina*": "TEORIA GERAL DA ADMINISTRAÇÃO I",
    "Professor*": "CLAUDIA NOLETO MACIEL LUZ",
    "Código do professor": "299 / 260"
  },
  {
    "Curso*": "ADMINISTRAÇÃO",
    "Ano/semestre*": "2026/2",
    "Período": "2º",
    "Turma": "ADM-2A2026/02",
    "Código da disciplina*": "",
    "Disciplina*": "CONTABILIDADE BÁSICA",
    "Professor*": "DORIANE BRAGA NUNES BILAC",
    "Código do professor": "120"
  },
  {
    "Curso*": "ADMINISTRAÇÃO",
    "Ano/semestre*": "2026/2",
    "Período": "2º",
    "Turma": "ADM-2A2026/02",
    "Código da disciplina*": "",
    "Disciplina*": "ECONOMIA E MERCADOS GLOBALIZADOS",
    "Professor*": "HIGOR DE SOUSA FRANCO",
    "Código do professor": "489 / 491"
  },
  {
    "Curso*": "ADMINISTRAÇÃO",
    "Ano/semestre*": "2026/2",
    "Período": "2º",
    "Turma": "ADM-2A2026/02",
    "Código da disciplina*": "",
    "Disciplina*": "INSTITUIÇÕES DE DIREITO PÚBLICO E PRIVADO",
    "Professor*": "AGNELO ROCHA NOGUEIRA SOARES",
    "Código do professor": "377"
  },
  {
    "Curso*": "ADMINISTRAÇÃO",
    "Ano/semestre*": "2026/2",
    "Período": "2º",
    "Turma": "ADM-2A2026/02",
    "Código da disciplina*": "",
    "Disciplina*": "TEORIA GERAL DA ADMINISTRAÇÃO II",
    "Professor*": "CLAUDIA NOLETO MACIEL LUZ",
    "Código do professor": "299 / 260"
  },
  {
    "Curso*": "ADMINISTRAÇÃO",
    "Ano/semestre*": "2026/2",
    "Período": "4º",
    "Turma": "ADM-4A2026/02",
    "Código da disciplina*": "",
    "Disciplina*": "ATIVIDADES EXTENSIONISTAS IV",
    "Professor*": "LIDIANE RODRIGUES DA ROCHA",
    "Código do professor": "875"
  },
  {
    "Curso*": "FARMACIA",
    "Ano/semestre*": "2026/2",
    "Período": "1º",
    "Turma": "FARM1A2026/02",
    "Código da disciplina*": "",
    "Disciplina*": "ANATOMIA HUMANA",
    "Professor*": "PLINIO AZEVEDO JACUNDA DE PAULA",
    "Código do professor": ""
  },
  {
    "Curso*": "FISIOTERAPIA",
    "Ano/semestre*": "2026/2",
    "Período": "10º",
    "Turma": "FISIO-10A-2026/02",
    "Código da disciplina*": "",
    "Disciplina*": "TRABALHO DE CONCLUSÃO DE CURSO (TCC) II",
    "Professor*": "QUEZIA CATHARINNE CAVALCANTE DE MELO",
    "Código do professor": ""
  },
  {
    "Curso*": "FISIOTERAPIA",
    "Ano/semestre*": "2026/2",
    "Período": "3º",
    "Turma": "FISIO3A2026/02",
    "Código da disciplina*": "",
    "Disciplina*": "SAÚDE COLETIVA E EPIDEMIOLOGIA",
    "Professor*": "QUEZIA CATHARINNE CAVALCANTE DE MELO",
    "Código do professor": ""
  },
  {
    "Curso*": "FISIOTERAPIA",
    "Ano/semestre*": "2026/2",
    "Período": "8º",
    "Turma": "FISIO8A2026/02",
    "Código da disciplina*": "",
    "Disciplina*": "TCC I",
    "Professor*": "QUEZIA CATHARINNE CAVALCANTE DE MELO",
    "Código do professor": ""
  }
];

export const REAL_SAMPLE_SHEETS: PlanilhaSheetInput[] = [
  { name: '1_Cursos', rows: CURSOS },
  { name: '2_Alunos', rows: ALUNOS },
  { name: '3_Historicos', rows: HISTORICOS },
  { name: '4_Matrizes', rows: MATRIZES },
  { name: '5_Professores', rows: PROFESSORES },
  { name: '6_Alocacoes', rows: ALOCACOES },
];
