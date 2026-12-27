// Fixture gerada do modelo real (your_files/vertice-modelo-planilha-ies.xlsx):
// nomes das abas e cabeçalhos EXATOS do arquivo entregue às IES.
export const MODEL_SHEETS: Record<string, string[]> = {
  "LEIA-ME": ["MODELO DE DADOS — VÉRTICE EDUCAÇÃO SUPERIOR"],
  "1_Cursos": ["Curso*", "Código do curso no sistema", "Modalidade (Presencial/EAD/Semipresencial)*", "Turno", "Grau (Bacharelado/Licenciatura/Tecnólogo)", "CH total declarada do curso*", "Grade vigente", "Semestre de referência*"],
  "2_Alunos": ["Matrícula*", "Nome completo*", "Curso*", "Grade do aluno", "Período atual", "Status (Matriculado/Trancado/Cancelado/Formado)*", "Ano/semestre de ingresso", "Forma de ingresso", "CPF", "E-mail", "Telefone"],
  "3_Historicos": ["Matrícula*", "Código da disciplina cursada*", "Nome da disciplina*", "CH cursada*", "Período cursado", "Ano/semestre cursado*", "Nota/MF", "Faltas", "Situação* (AP/RN/RF/AD/AF/AC/EQ/TR/CU)"],
  "4_Matrizes": ["Curso*", "Grade*", "Código do componente*", "Nome do componente*", "Período na grade*", "CH do componente*", "Tipo (Obrigatória/Optativa/AC/Estágio/TCC)"],
  "5_Professores": ["Código do professor", "Nome completo*", "Titulação (Graduado/Especialista/Mestre/Doutor)", "Regime (Horista/Parcial/Integral)", "Coordenação vinculada", "E-mail", "Telefone"],
  "6_Alocacoes": ["Curso*", "Ano/semestre*", "Período", "Turma", "Código da disciplina*", "Disciplina*", "Professor*", "Código do professor"],
  "7_Frequencia": ["Matrícula*", "Curso*", "Código da disciplina*", "Disciplina", "Turma", "Professor", "Ano/semestre*", "Faltas*", "Aulas dadas", "AV1", "AV2", "EF", "MF", "Situação (AP/RF/TR)"],
};
