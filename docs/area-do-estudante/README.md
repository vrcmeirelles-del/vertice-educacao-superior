# Área do Estudante (porta única)

Estado em 01/01/2027: em produção. Migração `20270101140000_estudante_porta_unica.sql` aplicada (sha256 f3a87ee8…2a43) e registrada; função de borda `vertice-student-portal` versão 19, publicada como ponto de entrada que importa o código do commit 2c2098f (o revisado no PR #435).

## Como o aluno entra
- **Endereços:**
  - pelo botão "Sou estudante" na página da instituição (ex.: `/unitop`);
  - pelo link "Sou estudante" em `/entrar`: o aluno digita o endereço da instituição, consultado um por vez, sem listar instituições;
  - ou direto em `/acesso-estudante?ies=<id>`.
- **Forma 1, link por e-mail:** matrícula + CPF conferidos no cadastro da IES. O e-mail só entrega o link, de uso único, válido por 30 minutos.
- **Forma 2, código da coordenação:** matrícula + código de 8 caracteres, no formato XXXX-XXXX.
  - Uso único, válido por 48 horas, e só funciona com a matrícula do aluno.
  - Emitido em Atividades Complementares › Configurações.
  - Podem emitir a gestão e a coordenação do curso do aluno.
  - Um código novo cancela o anterior. Limite de 10 códigos por aluno em 24 horas.
  - Auditoria na própria linha do código: quem emitiu, quando, observação, quando foi usado e de qual IP.
- **Sessão:** acadêmica, de 8 horas. Na mesma aba, abre Atividades Complementares, Estágio e Trilhas sem novo login. O Conecta 360° mantém a entrada própria.

## O que o aluno vê
- **Início:**
  - módulos liberados para ele, conforme regulamento de AC, regras de estágio e vínculo em projeto de extensão;
  - resumo: ingresso, média geral e integralização.
- **Meu histórico:** espelho do último histórico importado do e-ORBIT, por semestre: disciplina, CH, nota, faltas e situação.
  - Aviso de que não substitui o histórico oficial da secretaria.
  - Disciplina sem casamento com a matriz aparece como "em conferência pela coordenação".
- **Minha trajetória:**
  - Integralização pelo mesmo cálculo da coordenação (`computeTrajectory`). A diferença: disciplina em conferência não conta para o aluno.
  - Semestre a semestre; o que falta cursar, com pré-requisito pendente.
  - Linha do tempo de atividades complementares, estágio e extensão.
- **O que não aparece:** linha bruta do PDF, evidência do casamento, quem decidiu, sinais de risco, controle de jubilamento e notas internas do Avalia.

## Dependências operacionais
- E-mail: em 01/01/2027, nenhum envio do portal teve recibo do provedor (87 de 87 sem confirmação). Enquanto isso não for corrigido, o código da coordenação é o caminho que funciona.
- Base de alunos: 250 alunos cadastrados, de um único curso. Quem não está na base não entra por nenhuma das duas formas.
- Históricos: 3.235 importados; 249 dos 250 alunos da base têm histórico.
