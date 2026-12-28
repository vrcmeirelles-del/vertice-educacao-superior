/**
 * Avalia360Escolar.tsx — Avalia 360° para Escolas (fundação, Etapa 0)
 *
 * Nesta etapa entra apenas a fundação: tabelas e RPCs próprias do tier
 * escolas (vertice_avalia_escola_*) e esta aba registrada na Gestão
 * Pedagógica. O estúdio de edição de cadernos e o banco de questões
 * chegam na Etapa 1; esta tela declara o escopo do módulo.
 */
interface Props { institutionId: string; }

const ETAPAS: { titulo: string; descricao: string; estado: string }[] = [
  { titulo: 'Fundação (Etapa 0)', descricao: 'Base de dados própria do tier escolas: cadernos, revisões, banco de questões e mídia privada, com acesso restrito à direção e à coordenação pedagógica (com segundo fator).', estado: 'Nesta entrega' },
  { titulo: 'Estúdio escolar (Etapa 1)', descricao: 'Editor de questões objetivas e discursivas, importação por planilha-modelo com etapa e habilidade BNCC, banco de questões com curadoria e checklist técnico.', estado: 'Próxima' },
  { titulo: 'Validação e aplicação (Etapa 2)', descricao: 'Validação pela coordenação pedagógica, lista de alunos da turma escolar (ou importada por planilha), cadernos com QR e planilha de resultados.', estado: 'Planejada' },
  { titulo: 'Análises (Etapa 3)', descricao: 'Análise de itens (TCT), mapa de erros, plano de recuperação e diagnóstico por habilidade (chave hab:) com recorte por etapa, turma e disciplina.', estado: 'Planejada' },
  { titulo: 'Qualidade (Etapa 4)', descricao: 'Dupla correção cega de discursivas e justiça entre versões de cadernos.', estado: 'Planejada' },
  { titulo: 'BI escolar (Etapa 5)', descricao: 'Volume por ano letivo e bimestre, desempenho por etapa, turma e disciplina no BI do módulo.', estado: 'Planejada' },
];

export default function Avalia360Escolar({ institutionId }: Props) {
  void institutionId;
  return (
    <section aria-label="Avalia 360° Escolar — fundação">
      <p>
        O <strong>Avalia 360°</strong> da educação básica está em construção por etapas.
        A fundação já está de pé: os cadernos e o banco de questões da escola vivem em
        tabelas próprias do ambiente Escolas, organizados por <strong>etapa</strong>,{' '}
        <strong>disciplina</strong> e <strong>habilidade BNCC</strong>, com período
        estruturado (<strong>ano letivo</strong> e <strong>bimestre/trimestre</strong>) —
        sem cursos fictícios e sem compartilhar dados com o ensino superior.
      </p>
      <p>
        Nesta versão, o acesso é restrito à <strong>direção</strong> e à{' '}
        <strong>coordenação pedagógica</strong>, com segundo fator. O estúdio de edição
        abre na próxima etapa.
      </p>
      <ul>
        {ETAPAS.map((e) => (
          <li key={e.titulo} style={{ marginBottom: 12 }}>
            <strong>{e.titulo}</strong> — <em>{e.estado}</em>
            <br />
            {e.descricao}
          </li>
        ))}
      </ul>
    </section>
  );
}
