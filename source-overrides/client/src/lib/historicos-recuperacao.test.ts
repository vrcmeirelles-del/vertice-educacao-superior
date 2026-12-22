import { describe, expect, it } from 'vitest';
import { planTranscriptRefresh, type RefreshStoredEntry, type TranscriptEntryInput } from '@/lib/historicos-aluno';

/**
 * Recuperação de leitura de histórico já importado (migração
 * 20261221230000, ações refresh_preview/refresh_apply) — espelho puro
 * planTranscriptRefresh. Caso real: Farmácia, matrícula 01200002,
 * histórico hisd com 40 disciplinas no documento. A leitura ANTES do
 * PR #398 (código fatiado no fluxo do PDF) gravou 32; a leitura
 * corrigida traz 40 — as 8 que faltam são exatamente as de código
 * fatiado (F+AR010, F+AR19, F+ARM03/05/06/07/08/09). As duas leituras
 * abaixo foram geradas pelos parsers reais (antes × depois do #398)
 * sobre o PDF real hist-01200002.pdf, conferidas linha a linha.
 */
export const HISD_01200002_OLD = [
 {
  "period": 1,
  "semester": "2023/2",
  "code": "E01",
  "name": "ANATOMIAHUMANA",
  "hours": 102,
  "grade": 7.9,
  "absences": 0,
  "situation": "AD",
  "rawLine": "1º E01 ANA T OMIA HUMANA Reg 27 102 7.3 8.5 - 7.9 0 AD"
 },
 {
  "period": 1,
  "semester": "2023/2",
  "code": "A108",
  "name": "ANTROPOLOGIAE SOCIOLOGIA",
  "hours": 34,
  "grade": 8.5,
  "absences": 4,
  "situation": "AD",
  "rawLine": "1º A108 ANTROPOLOGIA E SOCIOLOGIA Reg 9 34 8.0 9.0 - 8.5 4 AD"
 },
 {
  "period": 1,
  "semester": "2023/2",
  "code": "N06",
  "name": "BIOLOGIAMOLECULAR E GENÉTICA",
  "hours": 68,
  "grade": 8.5,
  "absences": 0,
  "situation": "AD",
  "rawLine": "1º N06 BIOLOGIA MOLECULAR E GENÉTICA Reg 18 68 7.0 10.0 - 8.5 0 AD"
 },
 {
  "period": 1,
  "semester": "2023/2",
  "code": "A101",
  "name": "INTRODUÇÃO FARMÁCIA",
  "hours": 34,
  "grade": 8.3,
  "absences": 0,
  "situation": "AD",
  "rawLine": "1º A101 INTRODUÇÃO F ARMÁCIA Reg 9 34 8.3 8.3 - 8.3 0 AD"
 },
 {
  "period": 1,
  "semester": "2023/2",
  "code": "A102",
  "name": "METODOLOGIACIENTÍFICA",
  "hours": 34,
  "grade": 9.5,
  "absences": 4,
  "situation": "AD",
  "rawLine": "1º A102 MET ODOLOGIA CIENTÍFICA Reg 9 34 9.5 9.5 - 9.5 4 AD"
 },
 {
  "period": 1,
  "semester": "2023/2",
  "code": "F141",
  "name": "QUÍMICAGERALE INORGÂNICA",
  "hours": 68,
  "grade": 7.5,
  "absences": 0,
  "situation": "AD",
  "rawLine": "1º F141 QUÍMICA GERAL E INORGÂNICA Reg 18 68 7.7 7.2 - 7.5 0 AD"
 },
 {
  "period": 2,
  "semester": "2024/1",
  "code": "E1",
  "name": "1BIOSSEGURANÇAAPLICADAASAÚDE (EAD)",
  "hours": 34,
  "grade": 8.5,
  "absences": 0,
  "situation": "AD",
  "rawLine": "2º E1 1 BIOSSEGURANÇA APLICADA A SAÚDE (EAD) Reg 9 34 8.5 8.5 - 8.5 0 AD"
 },
 {
  "period": 2,
  "semester": "2024/1",
  "code": "06",
  "name": "FISIOLOGIAHUMANA",
  "hours": 68,
  "grade": 8,
  "absences": 0,
  "situation": "AD",
  "rawLine": "2º 06 FISIOLOGIA HUMANA Reg 18 68 8.5 7.5 - 8.0 0 AD"
 },
 {
  "period": 2,
  "semester": "2024/1",
  "code": "E51",
  "name": "HISTOLOGIAE EMBRIOLOGIA",
  "hours": 68,
  "grade": 9.2,
  "absences": 4,
  "situation": "AD",
  "rawLine": "2º E51 HIST OLOGIA E EMBRIOLOGIA Reg 18 68 8.9 9.5 - 9.2 4 AD"
 },
 {
  "period": 2,
  "semester": "2024/1",
  "code": "E27",
  "name": "MATEMÁTICAAPLICADA",
  "hours": 34,
  "grade": 10,
  "absences": 0,
  "situation": "AD",
  "rawLine": "2º E27 MA TEMÁTICA APLICADA Reg 9 34 10.0 10.0 - 10.0 0 AD"
 },
 {
  "period": 2,
  "semester": "2024/1",
  "code": "E39",
  "name": "POLÍTICAS DE SAÚDE",
  "hours": 34,
  "grade": 9,
  "absences": 1,
  "situation": "AD",
  "rawLine": "2º E39 POLÍTICAS DE SAÚDE Reg 9 34 9.0 9.0 - 9.0 1 AD"
 },
 {
  "period": 2,
  "semester": "2024/1",
  "code": "E16",
  "name": "QUíMICAORGÂNICA",
  "hours": 68,
  "grade": 8.3,
  "absences": 0,
  "situation": "AD",
  "rawLine": "2º E16 QUíMICA ORGÂNICA Reg 18 68 9.4 7.2 - 8.3 0 AD"
 },
 {
  "period": 2,
  "semester": "2024/1",
  "code": "E55",
  "name": "SAÚDE COLETIVAEPIDEMIOLOGIA",
  "hours": 68,
  "grade": 8.9,
  "absences": 4,
  "situation": "AD",
  "rawLine": "2º E55 SAÚDE COLETIV A EPIDEMIOLOGIA Reg 18 68 8.8 9.0 - 8.9 4 AD"
 },
 {
  "period": 3,
  "semester": "2024/2",
  "code": "E32",
  "name": "BIOESTATÍSTICAEAD",
  "hours": 34,
  "grade": 9.5,
  "absences": 0,
  "situation": "AD",
  "rawLine": "3º E32 BIOEST A TÍSTICA EAD Reg 9 34 9.5 9.5 - 9.5 0 AD"
 },
 {
  "period": 3,
  "semester": "2024/2",
  "code": "E09",
  "name": "BIOQUÍMICAESTRUTURALE METABÓLICA",
  "hours": 68,
  "grade": 8.8,
  "absences": 4,
  "situation": "AD",
  "rawLine": "3º E09 BIOQUÍMICA ESTRUTURAL E MET ABÓLICA Reg 18 68 7.8 9.7 - 8.8 4 AD"
 },
 {
  "period": 3,
  "semester": "2024/2",
  "code": "E45",
  "name": "ESTÁGIO FARMACÊUTICO - I (OBSERVACIONAL)",
  "hours": 34,
  "grade": 9,
  "absences": 0,
  "situation": "AD",
  "rawLine": "3º E45 ESTÁGIO F ARMACÊUTICO - I (OBSER V ACIONAL) Reg 9 34 9.0 9.0 - 9.0 0 AD"
 },
 {
  "period": 3,
  "semester": "2024/2",
  "code": "E30",
  "name": "FARMACOLOGIACLÍNICAI",
  "hours": 102,
  "grade": 7.4,
  "absences": 0,
  "situation": "AD",
  "rawLine": "3º E30 F ARMACOLOGIA CLÍNICA I Reg 27 102 8.8 6.0 - 7.4 0 AD"
 },
 {
  "period": 3,
  "semester": "2024/2",
  "code": "E09",
  "name": "PRÁTICAS DE PESQUISADAÁREADASAÚDE",
  "hours": 34,
  "grade": 9.8,
  "absences": 4,
  "situation": "AD",
  "rawLine": "3º E09 PRÁTICAS DE PESQUISA DA ÁREA DA SAÚDE Reg 9 34 9.8 9.8 - 9.8 4 AD"
 },
 {
  "period": 4,
  "semester": "2025/1",
  "code": "E42",
  "name": "BROMATOLOGIA",
  "hours": 68,
  "grade": 8.5,
  "absences": 0,
  "situation": "AD",
  "rawLine": "4º E42 BROMA T OLOGIA Reg 18 68 8.4 8.5 - 8.5 0 AD"
 },
 {
  "period": 4,
  "semester": "2025/1",
  "code": "E53",
  "name": "DEONTOLOGIAE LEGISLAÇÃO FARMACÊUTICA",
  "hours": 34,
  "grade": 7.5,
  "absences": 0,
  "situation": "AD",
  "rawLine": "4º E53 DEONT OLOGIA E LEGISLAÇÃO F ARMACÊUTICA Reg 9 34 7.5 7.5 - 7.5 0 AD"
 },
 {
  "period": 4,
  "semester": "2025/1",
  "code": "E35",
  "name": "FARMACOTÉCNICAE COSMETOLOGIA- I",
  "hours": 68,
  "grade": 9.4,
  "absences": 0,
  "situation": "AD",
  "rawLine": "4º E35 F ARMACOTÉCNICA E COSMET OLOGIA - I Reg 18 68 9.3 9.6 - 9.4 0 AD"
 },
 {
  "period": 4,
  "semester": "2025/1",
  "code": "E42",
  "name": "MICROBIOLOGIACLINICA",
  "hours": 68,
  "grade": 9.5,
  "absences": 0,
  "situation": "AD",
  "rawLine": "4º E42 MICROBIOLOGIA CLINICA Reg 18 68 9.5 9.5 - 9.5 0 AD"
 },
 {
  "period": 5,
  "semester": "2025/2",
  "code": "E40",
  "name": "BIOQUÍMICACLíNICA",
  "hours": 68,
  "grade": 9.1,
  "absences": 0,
  "situation": "AD",
  "rawLine": "5º E40 BIOQUÍMICA CLíNICA Reg 18 68 9.0 9.3 - 9.1 0 AD"
 },
 {
  "period": 5,
  "semester": "2025/2",
  "code": "A126",
  "name": "EMPREENDEDORISMO (EAD)",
  "hours": 34,
  "grade": 9.5,
  "absences": 0,
  "situation": "AD",
  "rawLine": "5º A126 EMPREENDEDORISMO (EAD) Reg 9 34 10.0 9.0 - 9.5 0 AD"
 },
 {
  "period": 5,
  "semester": "2025/2",
  "code": "E12",
  "name": "FARMACOBOTANICA",
  "hours": 68,
  "grade": 8.6,
  "absences": 2,
  "situation": "AD",
  "rawLine": "5º E12 F ARMACOBOT ANICA Reg 18 68 7.9 9.2 - 8.6 2 AD"
 },
 {
  "period": 5,
  "semester": "2025/2",
  "code": "E42",
  "name": "FARMACOTÉCNICAE COSMETOLOGIA- II",
  "hours": 68,
  "grade": 9.1,
  "absences": 4,
  "situation": "AD",
  "rawLine": "5º E42 F ARMACOTÉCNICA E COSMET OLOGIA - II Reg 18 68 10.0 8.1 - 9.1 4 AD"
 },
 {
  "period": 5,
  "semester": "2025/2",
  "code": "E41",
  "name": "HEMATOLOGIA",
  "hours": 34,
  "grade": 10,
  "absences": 0,
  "situation": "AD",
  "rawLine": "5º E41 HEMA T OLOGIA Reg 9 34 10.0 10.0 - 10.0 0 AD"
 },
 {
  "period": 5,
  "semester": "2025/2",
  "code": "E59",
  "name": "IMUNOLOGIA",
  "hours": 34,
  "grade": 9.5,
  "absences": 0,
  "situation": "AD",
  "rawLine": "5º E59 IMUNOLOGIA Reg 9 34 9.5 9.5 - 9.5 0 AD"
 },
 {
  "period": 5,
  "semester": "2025/2",
  "code": "E61",
  "name": "SEMIOLOGIAFARMACÊUTICAEASSISTÊNCIAFARMACÊUTICA",
  "hours": 34,
  "grade": 9.3,
  "absences": 4,
  "situation": "AD",
  "rawLine": "5º E61 SEMIOLOGIA F ARMACÊUTICA E ASSISTÊNCIA F ARMACÊUTICA Reg 9 34 9.3 9.3 - 9.3 4 AD"
 },
 {
  "period": 5,
  "semester": "2025/2",
  "code": "E39",
  "name": "TECNOLOGIADEALIMENTOS",
  "hours": 34,
  "grade": 9.1,
  "absences": 4,
  "situation": "AD",
  "rawLine": "5º E39 TECNOLOGIA DE ALIMENT OS Reg 9 34 9.1 9.1 - 9.1 4 AD"
 },
 {
  "period": 6,
  "semester": "2026/1",
  "code": "E41",
  "name": "ESTÁGIO FARMACÊUTICO II - FARMÁCIAMAGISTRAL",
  "hours": 160,
  "grade": 8.5,
  "absences": 0,
  "situation": "AD",
  "rawLine": "6º E41 ESTÁGIO F ARMACÊUTICO II - F ARMÁCIA MAGISTRAL Reg 42 160 8.5 8.5 - 8.5 0 AD"
 },
 {
  "period": 6,
  "semester": "2026/1",
  "code": "E61",
  "name": "QUÍMICAFARMACÊUTICA",
  "hours": 68,
  "grade": 9.5,
  "absences": 8,
  "situation": "AD",
  "rawLine": "6º E61 QUÍMICA F ARMACÊUTICA Reg 18 68 9.2 9.8 - 9.5 8 AD"
 }
];
export const HISD_01200002_NEW = [
 {
  "period": 1,
  "semester": "2023/2",
  "code": "E01",
  "name": "ANATOMIAHUMANA",
  "hours": 102,
  "grade": 7.9,
  "absences": 0,
  "situation": "AD",
  "rawLine": "1º E01 ANA T OMIA HUMANA Reg 27 102 7.3 8.5 - 7.9 0 AD"
 },
 {
  "period": 1,
  "semester": "2023/2",
  "code": "A108",
  "name": "ANTROPOLOGIAE SOCIOLOGIA",
  "hours": 34,
  "grade": 8.5,
  "absences": 4,
  "situation": "AD",
  "rawLine": "1º A108 ANTROPOLOGIA E SOCIOLOGIA Reg 9 34 8.0 9.0 - 8.5 4 AD"
 },
 {
  "period": 1,
  "semester": "2023/2",
  "code": "N06",
  "name": "BIOLOGIAMOLECULAR E GENÉTICA",
  "hours": 68,
  "grade": 8.5,
  "absences": 0,
  "situation": "AD",
  "rawLine": "1º N06 BIOLOGIA MOLECULAR E GENÉTICA Reg 18 68 7.0 10.0 - 8.5 0 AD"
 },
 {
  "period": 1,
  "semester": "2023/2",
  "code": "FAR010",
  "name": "COMUNICAÇÃO E EXPRESSÃO EAD",
  "hours": 34,
  "grade": 7.3,
  "absences": 0,
  "situation": "AD",
  "rawLine": "1º F AR010 COMUNICAÇÃO E EXPRESSÃO EAD Reg 9 34 7.5 7.0 - 7.3 0 AD"
 },
 {
  "period": 1,
  "semester": "2023/2",
  "code": "A101",
  "name": "INTRODUÇÃO FARMÁCIA",
  "hours": 34,
  "grade": 8.3,
  "absences": 0,
  "situation": "AD",
  "rawLine": "1º A101 INTRODUÇÃO F ARMÁCIA Reg 9 34 8.3 8.3 - 8.3 0 AD"
 },
 {
  "period": 1,
  "semester": "2023/2",
  "code": "A102",
  "name": "METODOLOGIACIENTÍFICA",
  "hours": 34,
  "grade": 9.5,
  "absences": 4,
  "situation": "AD",
  "rawLine": "1º A102 MET ODOLOGIA CIENTÍFICA Reg 9 34 9.5 9.5 - 9.5 4 AD"
 },
 {
  "period": 1,
  "semester": "2023/2",
  "code": "F141",
  "name": "QUÍMICAGERALE INORGÂNICA",
  "hours": 68,
  "grade": 7.5,
  "absences": 0,
  "situation": "AD",
  "rawLine": "1º F141 QUÍMICA GERAL E INORGÂNICA Reg 18 68 7.7 7.2 - 7.5 0 AD"
 },
 {
  "period": 2,
  "semester": "2024/1",
  "code": "E11",
  "name": "BIOSSEGURANÇAAPLICADAASAÚDE (EAD)",
  "hours": 34,
  "grade": 8.5,
  "absences": 0,
  "situation": "AD",
  "rawLine": "2º E1 1 BIOSSEGURANÇA APLICADA A SAÚDE (EAD) Reg 9 34 8.5 8.5 - 8.5 0 AD"
 },
 {
  "period": 2,
  "semester": "2024/1",
  "code": "06",
  "name": "FISIOLOGIAHUMANA",
  "hours": 68,
  "grade": 8,
  "absences": 0,
  "situation": "AD",
  "rawLine": "2º 06 FISIOLOGIA HUMANA Reg 18 68 8.5 7.5 - 8.0 0 AD"
 },
 {
  "period": 2,
  "semester": "2024/1",
  "code": "E51",
  "name": "HISTOLOGIAE EMBRIOLOGIA",
  "hours": 68,
  "grade": 9.2,
  "absences": 4,
  "situation": "AD",
  "rawLine": "2º E51 HIST OLOGIA E EMBRIOLOGIA Reg 18 68 8.9 9.5 - 9.2 4 AD"
 },
 {
  "period": 2,
  "semester": "2024/1",
  "code": "E27",
  "name": "MATEMÁTICAAPLICADA",
  "hours": 34,
  "grade": 10,
  "absences": 0,
  "situation": "AD",
  "rawLine": "2º E27 MA TEMÁTICA APLICADA Reg 9 34 10.0 10.0 - 10.0 0 AD"
 },
 {
  "period": 2,
  "semester": "2024/1",
  "code": "E39",
  "name": "POLÍTICAS DE SAÚDE",
  "hours": 34,
  "grade": 9,
  "absences": 1,
  "situation": "AD",
  "rawLine": "2º E39 POLÍTICAS DE SAÚDE Reg 9 34 9.0 9.0 - 9.0 1 AD"
 },
 {
  "period": 2,
  "semester": "2024/1",
  "code": "E16",
  "name": "QUíMICAORGÂNICA",
  "hours": 68,
  "grade": 8.3,
  "absences": 0,
  "situation": "AD",
  "rawLine": "2º E16 QUíMICA ORGÂNICA Reg 18 68 9.4 7.2 - 8.3 0 AD"
 },
 {
  "period": 2,
  "semester": "2024/1",
  "code": "E55",
  "name": "SAÚDE COLETIVAEPIDEMIOLOGIA",
  "hours": 68,
  "grade": 8.9,
  "absences": 4,
  "situation": "AD",
  "rawLine": "2º E55 SAÚDE COLETIV A EPIDEMIOLOGIA Reg 18 68 8.8 9.0 - 8.9 4 AD"
 },
 {
  "period": 3,
  "semester": "2024/2",
  "code": "E32",
  "name": "BIOESTATÍSTICAEAD",
  "hours": 34,
  "grade": 9.5,
  "absences": 0,
  "situation": "AD",
  "rawLine": "3º E32 BIOEST A TÍSTICA EAD Reg 9 34 9.5 9.5 - 9.5 0 AD"
 },
 {
  "period": 3,
  "semester": "2024/2",
  "code": "E09",
  "name": "BIOQUÍMICAESTRUTURALE METABÓLICA",
  "hours": 68,
  "grade": 8.8,
  "absences": 4,
  "situation": "AD",
  "rawLine": "3º E09 BIOQUÍMICA ESTRUTURAL E MET ABÓLICA Reg 18 68 7.8 9.7 - 8.8 4 AD"
 },
 {
  "period": 3,
  "semester": "2024/2",
  "code": "E45",
  "name": "ESTÁGIO FARMACÊUTICO - I (OBSERVACIONAL)",
  "hours": 34,
  "grade": 9,
  "absences": 0,
  "situation": "AD",
  "rawLine": "3º E45 ESTÁGIO F ARMACÊUTICO - I (OBSER V ACIONAL) Reg 9 34 9.0 9.0 - 9.0 0 AD"
 },
 {
  "period": 3,
  "semester": "2024/2",
  "code": "E30",
  "name": "FARMACOLOGIACLÍNICAI",
  "hours": 102,
  "grade": 7.4,
  "absences": 0,
  "situation": "AD",
  "rawLine": "3º E30 F ARMACOLOGIA CLÍNICA I Reg 27 102 8.8 6.0 - 7.4 0 AD"
 },
 {
  "period": 3,
  "semester": "2024/2",
  "code": "FAR19",
  "name": "PATOLOGIA",
  "hours": 68,
  "grade": 7,
  "absences": 0,
  "situation": "AD",
  "rawLine": "3º F AR19 P A T OLOGIA Reg 18 68 6.5 7.5 - 7.0 0 AD"
 },
 {
  "period": 3,
  "semester": "2024/2",
  "code": "E09",
  "name": "PRÁTICAS DE PESQUISADAÁREADASAÚDE",
  "hours": 34,
  "grade": 9.8,
  "absences": 4,
  "situation": "AD",
  "rawLine": "3º E09 PRÁTICAS DE PESQUISA DA ÁREA DA SAÚDE Reg 9 34 9.8 9.8 - 9.8 4 AD"
 },
 {
  "period": 3,
  "semester": "2024/2",
  "code": "FARM07",
  "name": "QUÍMICAANALÍTICAE FíSICO QUÍMICA",
  "hours": 68,
  "grade": 8.2,
  "absences": 0,
  "situation": "AD",
  "rawLine": "3º F ARM07 QUÍMICA ANALÍTICA E FíSICO QUÍMICA Reg 18 68 7.3 9.1 - 8.2 0 AD"
 },
 {
  "period": 4,
  "semester": "2025/1",
  "code": "E42",
  "name": "BROMATOLOGIA",
  "hours": 68,
  "grade": 8.5,
  "absences": 0,
  "situation": "AD",
  "rawLine": "4º E42 BROMA T OLOGIA Reg 18 68 8.4 8.5 - 8.5 0 AD"
 },
 {
  "period": 4,
  "semester": "2025/1",
  "code": "E53",
  "name": "DEONTOLOGIAE LEGISLAÇÃO FARMACÊUTICA",
  "hours": 34,
  "grade": 7.5,
  "absences": 0,
  "situation": "AD",
  "rawLine": "4º E53 DEONT OLOGIA E LEGISLAÇÃO F ARMACÊUTICA Reg 9 34 7.5 7.5 - 7.5 0 AD"
 },
 {
  "period": 4,
  "semester": "2025/1",
  "code": "FARM09",
  "name": "FARMACOLOGIACLINICA-II",
  "hours": 102,
  "grade": 9.4,
  "absences": 0,
  "situation": "AD",
  "rawLine": "4º F ARM09 F ARMACOLOGIA CLINICA -II Reg 27 102 10.0 8.8 - 9.4 0 AD"
 },
 {
  "period": 4,
  "semester": "2025/1",
  "code": "E35",
  "name": "FARMACOTÉCNICAE COSMETOLOGIA- I",
  "hours": 68,
  "grade": 9.4,
  "absences": 0,
  "situation": "AD",
  "rawLine": "4º E35 F ARMACOTÉCNICA E COSMET OLOGIA - I Reg 18 68 9.3 9.6 - 9.4 0 AD"
 },
 {
  "period": 4,
  "semester": "2025/1",
  "code": "E42",
  "name": "MICROBIOLOGIACLINICA",
  "hours": 68,
  "grade": 9.5,
  "absences": 0,
  "situation": "AD",
  "rawLine": "4º E42 MICROBIOLOGIA CLINICA Reg 18 68 9.5 9.5 - 9.5 0 AD"
 },
 {
  "period": 4,
  "semester": "2025/1",
  "code": "FARM06",
  "name": "PROJETO INTEGRADO MULTIDISCIPLINAR I",
  "hours": 34,
  "grade": 9,
  "absences": 0,
  "situation": "AD",
  "rawLine": "4º F ARM06 PROJET O INTEGRADO MUL TIDISCIPLINAR I Reg 9 34 9.0 9.0 - 9.0 0 AD"
 },
 {
  "period": 5,
  "semester": "2025/2",
  "code": "E40",
  "name": "BIOQUÍMICACLíNICA",
  "hours": 68,
  "grade": 9.1,
  "absences": 0,
  "situation": "AD",
  "rawLine": "5º E40 BIOQUÍMICA CLíNICA Reg 18 68 9.0 9.3 - 9.1 0 AD"
 },
 {
  "period": 5,
  "semester": "2025/2",
  "code": "A126",
  "name": "EMPREENDEDORISMO (EAD)",
  "hours": 34,
  "grade": 9.5,
  "absences": 0,
  "situation": "AD",
  "rawLine": "5º A126 EMPREENDEDORISMO (EAD) Reg 9 34 10.0 9.0 - 9.5 0 AD"
 },
 {
  "period": 5,
  "semester": "2025/2",
  "code": "E12",
  "name": "FARMACOBOTANICA",
  "hours": 68,
  "grade": 8.6,
  "absences": 2,
  "situation": "AD",
  "rawLine": "5º E12 F ARMACOBOT ANICA Reg 18 68 7.9 9.2 - 8.6 2 AD"
 },
 {
  "period": 5,
  "semester": "2025/2",
  "code": "E42",
  "name": "FARMACOTÉCNICAE COSMETOLOGIA- II",
  "hours": 68,
  "grade": 9.1,
  "absences": 4,
  "situation": "AD",
  "rawLine": "5º E42 F ARMACOTÉCNICA E COSMET OLOGIA - II Reg 18 68 10.0 8.1 - 9.1 4 AD"
 },
 {
  "period": 5,
  "semester": "2025/2",
  "code": "E41",
  "name": "HEMATOLOGIA",
  "hours": 34,
  "grade": 10,
  "absences": 0,
  "situation": "AD",
  "rawLine": "5º E41 HEMA T OLOGIA Reg 9 34 10.0 10.0 - 10.0 0 AD"
 },
 {
  "period": 5,
  "semester": "2025/2",
  "code": "E59",
  "name": "IMUNOLOGIA",
  "hours": 34,
  "grade": 9.5,
  "absences": 0,
  "situation": "AD",
  "rawLine": "5º E59 IMUNOLOGIA Reg 9 34 9.5 9.5 - 9.5 0 AD"
 },
 {
  "period": 5,
  "semester": "2025/2",
  "code": "E61",
  "name": "SEMIOLOGIAFARMACÊUTICAEASSISTÊNCIAFARMACÊUTICA",
  "hours": 34,
  "grade": 9.3,
  "absences": 4,
  "situation": "AD",
  "rawLine": "5º E61 SEMIOLOGIA F ARMACÊUTICA E ASSISTÊNCIA F ARMACÊUTICA Reg 9 34 9.3 9.3 - 9.3 4 AD"
 },
 {
  "period": 5,
  "semester": "2025/2",
  "code": "E39",
  "name": "TECNOLOGIADEALIMENTOS",
  "hours": 34,
  "grade": 9.1,
  "absences": 4,
  "situation": "AD",
  "rawLine": "5º E39 TECNOLOGIA DE ALIMENT OS Reg 9 34 9.1 9.1 - 9.1 4 AD"
 },
 {
  "period": 6,
  "semester": "2026/1",
  "code": "E41",
  "name": "ESTÁGIO FARMACÊUTICO II - FARMÁCIAMAGISTRAL",
  "hours": 160,
  "grade": 8.5,
  "absences": 0,
  "situation": "AD",
  "rawLine": "6º E41 ESTÁGIO F ARMACÊUTICO II - F ARMÁCIA MAGISTRAL Reg 42 160 8.5 8.5 - 8.5 0 AD"
 },
 {
  "period": 6,
  "semester": "2026/1",
  "code": "FARM03",
  "name": "FARMÁCIAHOSPITALAR",
  "hours": 34,
  "grade": 8.8,
  "absences": 4,
  "situation": "AD",
  "rawLine": "6º F ARM03 F ARMÁCIA HOSPIT ALAR Reg 9 34 8.8 8.8 - 8.8 4 AD"
 },
 {
  "period": 6,
  "semester": "2026/1",
  "code": "FARM08",
  "name": "HEMATOLOGIACLÍNICAE BANCO DE SANGUE",
  "hours": 68,
  "grade": 9.5,
  "absences": 4,
  "situation": "AD",
  "rawLine": "6º F ARM08 HEMA T OLOGIA CLÍNICA E BANCO DE SANGUE Reg 18 68 10.0 9.0 - 9.5 4 AD"
 },
 {
  "period": 6,
  "semester": "2026/1",
  "code": "FARM05",
  "name": "HOMEOPATIA",
  "hours": 68,
  "grade": 9.6,
  "absences": 4,
  "situation": "AD",
  "rawLine": "6º F ARM05 HOMEOP A TIA Reg 18 68 9.8 9.3 - 9.6 4 AD"
 },
 {
  "period": 6,
  "semester": "2026/1",
  "code": "E61",
  "name": "QUÍMICAFARMACÊUTICA",
  "hours": 68,
  "grade": 9.5,
  "absences": 8,
  "situation": "AD",
  "rawLine": "6º E61 QUÍMICA F ARMACÊUTICA Reg 18 68 9.2 9.8 - 9.5 8 AD"
 }
];

type RawEntry = { period: number; semester: string | null; code: string; name: string;
  hours: number; grade: number | null; absences: number | null; situation: string; rawLine: string };
const asInput = (e: RawEntry): TranscriptEntryInput => ({
  period: e.period, semester: e.semester, code: e.code, name: e.name, hours: e.hours,
  grade: e.grade, absences: e.absences, situation: e.situation as TranscriptEntryInput['situation'],
  rawLine: e.rawLine,
});
/** As 32 disciplinas como ficaram GRAVADAS pela leitura antiga: ids
 * estáveis; a 1ª (E01) marcada como validada e a 2ª (A108) como
 * rejeitada por decisão humana, para provar a preservação; a de
 * código E1 (dígito migrado) como automática. */
const stored01200002 = (): RefreshStoredEntry[] =>
  (HISD_01200002_OLD as RawEntry[]).map((e, i) => ({
    id: `stored-${i + 1}`, period: e.period, semester: e.semester, code: e.code,
    name: e.name, hours: e.hours, rawLine: e.rawLine,
    matchStatus: i === 0 ? 'validado' : i === 1 ? 'rejeitado' : 'automatico',
  }));

describe('planTranscriptRefresh — caso real 01200002 (Farmácia, 32 → 40)', () => {
  const plan = planTranscriptRefresh(stored01200002(), (HISD_01200002_NEW as RawEntry[]).map(asInput));

  it('contadores: 32 gravadas × 40 lidas = 30 mantidas + 2 preservadas + 8 adicionadas, 0 ausentes', () => {
    expect(plan.existing).toBe(32);
    expect(plan.read).toBe(40);
    expect(plan.kept).toBe(30);
    expect(plan.preservedHuman).toBe(2);
    expect(plan.added).toBe(8);
    expect(plan.missing).toEqual([]);
  });

  it('as 8 adicionadas são exatamente as de código fatiado (F+AR…)', () => {
    const addedCodes = plan.decisions.filter(d => d.action === 'adicionada')
      .map(d => (HISD_01200002_NEW as RawEntry[])[d.entryIndex].code).sort();
    expect(addedCodes).toEqual(['FAR010', 'FAR19', 'FARM03', 'FARM05', 'FARM06', 'FARM07', 'FARM08', 'FARM09']);
  });

  it('validação humana é preservada: E01 (validado) e A108 (rejeitado) não são tocadas', () => {
    const byCode = new Map(plan.decisions.map(d => [(HISD_01200002_NEW as RawEntry[])[d.entryIndex].code, d]));
    expect(byCode.get('E01')?.action).toBe('preservada');
    expect(byCode.get('A108')?.action).toBe('preservada');
  });

  it('correção de código do dígito migrado: E1 → E11 conta 1 correção, na mantida', () => {
    expect(plan.codeCorrections).toBe(1);
    const e11 = plan.decisions.find(d => (HISD_01200002_NEW as RawEntry[])[d.entryIndex].code === 'E11');
    expect(e11?.action).toBe('mantida');
    expect(e11?.codeChanged).toBe(true);
  });

  it('toda mantida/preservada aponta para a linha gravada correspondente (mesmo id)', () => {
    const stored = stored01200002();
    for (const d of plan.decisions) {
      if (d.action === 'adicionada') { expect(d.existingId).toBeNull(); continue; }
      const old = stored.find(s => s.id === d.existingId);
      expect(old).toBeTruthy();
      expect(old!.rawLine).toBe((HISD_01200002_NEW as RawEntry[])[d.entryIndex].rawLine);
    }
  });
});

describe('planTranscriptRefresh — regras de identidade e preservação', () => {
  const base = (over: Partial<RefreshStoredEntry>): RefreshStoredEntry => ({
    id: 'x1', period: 1, semester: '2024/1', code: 'A01', name: 'ALGEBRA', hours: 60,
    rawLine: 'linha A01', matchStatus: 'automatico', ...over,
  });
  const input = (over: Partial<TranscriptEntryInput>): TranscriptEntryInput => ({
    period: 1, semester: '2024/1', code: 'A01', name: 'ALGEBRA', hours: 60,
    grade: 8, absences: 0, situation: 'AD', rawLine: 'linha A01', ...over,
  });

  it('gravada ausente na nova leitura vira "missing" — nunca é apagada nem entra nas decisões', () => {
    const plan = planTranscriptRefresh(
      [base({}), base({ id: 'x2', code: 'B02', name: 'BIOLOGIA', rawLine: 'linha B02' })],
      [input({})]);
    expect(plan.missing.map(m => m.id)).toEqual(['x2']);
    expect(plan.decisions).toHaveLength(1);
  });

  it('linhas duplicadas exatas no documento casam um-para-um: 2 lidas × 1 gravada = 1 mantida + 1 adicionada', () => {
    const plan = planTranscriptRefresh([base({})], [input({}), input({})]);
    expect(plan.decisions.map(d => d.action)).toEqual(['mantida', 'adicionada']);
    expect(plan.missing).toEqual([]);
  });

  it('sem rawLine igual, o código corrigido ainda pareia por nome+CH+período+semestre (E1 → E11)', () => {
    const plan = planTranscriptRefresh(
      [base({ code: 'E1', name: 'BIOSSEGURANÇA', rawLine: 'linha antiga divergente' })],
      [input({ code: 'E11', name: 'BIOSSEGURANÇA', rawLine: 'linha nova divergente' })]);
    expect(plan.decisions[0].action).toBe('mantida');
    expect(plan.decisions[0].codeChanged).toBe(true);
    expect(plan.codeCorrections).toBe(1);
  });

  it('preservada com código divergente NÃO conta como correção (a linha não é tocada)', () => {
    const plan = planTranscriptRefresh(
      [base({ code: 'E1', name: 'BIOSSEGURANÇA', matchStatus: 'validado', rawLine: 'outra linha' })],
      [input({ code: 'E11', name: 'BIOSSEGURANÇA', rawLine: 'linha diferente' })]);
    expect(plan.decisions[0].action).toBe('preservada');
    expect(plan.decisions[0].codeChanged).toBe(true);
    expect(plan.codeCorrections).toBe(0);
  });

  it('pendência gravada reencontrada é mantida (o servidor refaz o casamento dela)', () => {
    const plan = planTranscriptRefresh([base({ matchStatus: 'pendencia' })], [input({})]);
    expect(plan.decisions[0].action).toBe('mantida');
  });
});
