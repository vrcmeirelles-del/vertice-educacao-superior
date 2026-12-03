// Roteiros comerciais da Vértice (venda B2B a IES, grupos e investidores). Fonte: docs/comercial/ABORDAGENS-B2B-VERTICE.md.
// Conteúdo estático da interface: nada é enviado automaticamente nem gravado no banco. O responsável copia, revisa e envia.
// Variáveis: {{nome}} e {{instituicao}} (vindas do contato confirmado na demonstração). Trechos entre [colchetes] são
// preenchidos pela pessoa com dados verificados (fato público, preço, prazo, caso autorizado).
import type { DemoTrack } from './commercial-demo';

export type EtapaRoteiro = 'primeiro_contato' | 'follow_up' | 'objecao' | 'proposta' | 'pos_venda';
export type FrenteRoteiro = DemoTrack | 'todas';
export type SituacaoAtendimento = 'novo' | 'em_contato' | 'concluido';
// prospeccao: abordagem ativa a quem não pediu contato. Exige base legal registrada, fato público com fonte e data, e respeito
// a qualquer pedido de não contato. Nunca é sugerida a contatos da demonstração (que pediram conversa: atendimento receptivo).
export type Roteiro = { id: string; etapa: EtapaRoteiro; frentes: FrenteRoteiro[]; titulo: string; quando: string; texto: string; evitar?: string; prospeccao?: true };

export const etapasRoteiro: Record<EtapaRoteiro, string> = {
  primeiro_contato: 'Primeiro contato',
  follow_up: 'Follow-up',
  objecao: 'Objeção',
  proposta: 'Proposta',
  pos_venda: 'Pós-venda',
};

export const roteirosComerciais: Roteiro[] = [
  // primeiro contato depois da solicitação feita na demonstração
  { id: 'retorno-regulacao', etapa: 'primeiro_contato', frentes: ['regulacao'], titulo: 'Retorno à solicitação: regulação e gestão',
    quando: 'Visitante da frente de regulação pediu conversa.',
    texto: 'Olá, {{nome}}. Aqui é [seu nome], da Vértice. Obrigado por explorar a demonstração e pedir contato. Vi que o interesse da {{instituicao}} está em [evidências / metas / plano de ação]. Podemos conversar 20 minutos em [dia e horário] para entender o curso ou o processo prioritário e mostrar como isso fica com os dados de vocês?',
    evitar: 'Prometer conceito, nota ou resultado de avaliação.' },
  { id: 'retorno-aquisicoes', etapa: 'primeiro_contato', frentes: ['aquisicoes'], titulo: 'Retorno à solicitação: aquisições',
    quando: 'Visitante da frente de aquisições pediu conversa.',
    texto: 'Olá, {{nome}}. Aqui é [seu nome], da Vértice. Obrigado pelo interesse no módulo de aquisições. Antes de qualquer detalhe da operação, podemos assinar um termo de confidencialidade. Na primeira conversa, alinhamos o lado da operação (compra ou venda), as frentes da diligência e quem terá acesso. Qual dia é melhor para você?',
    evitar: 'Pedir nome do alvo, valores ou documentos antes do termo de confidencialidade.' },
  { id: 'retorno-captacao', etapa: 'primeiro_contato', frentes: ['captacao'], titulo: 'Retorno à solicitação: captação e permanência',
    quando: 'Visitante da frente de captação pediu conversa.',
    texto: 'Olá, {{nome}}. Aqui é [seu nome], da Vértice. Vi que a {{instituicao}} explorou a jornada de captação e permanência. Para começar pelo que mais pesa: hoje vocês perdem mais interessados antes da inscrição, entre a inscrição e a matrícula, ou depois que o aluno entra? Com isso, preparo uma conversa de 20 minutos focada nessa etapa.',
    evitar: 'Prometer número de matrículas ou redução de evasão.' },
  { id: 'gatilho-reconhecimento', prospeccao: true, etapa: 'primeiro_contato', frentes: ['regulacao'], titulo: 'Abordagem por gatilho: reconhecimento ou renovação',
    quando: 'Prospecção ativa: processo de reconhecimento ou renovação visto no e-MEC (conferir fonte e data).',
    texto: 'Olá, {{nome}}. Sou [seu nome], da Vértice. Vi no e-MEC que o curso de [curso] da {{instituicao}} está com o processo de [reconhecimento/renovação] em andamento. Trabalhamos com instituições nessa fase organizando as evidências por indicador do instrumento, para a visita não depender de uma corrida de última hora. Faz sentido eu te mostrar em 20 minutos como funciona?',
    evitar: 'Citar supervisão, medida cautelar ou fragilidade da instituição.' },
  { id: 'gatilho-enade', prospeccao: true, etapa: 'primeiro_contato', frentes: ['regulacao'], titulo: 'Abordagem por gatilho: ano de ENADE',
    quando: 'Prospecção ativa: ano de ENADE da área do curso (conferir calendário oficial).',
    texto: '{{nome}}, [ano] é ano de ENADE para [área]. O ENADE 360 organiza a preparação e, depois, a leitura do resultado por competência e por questão, para o curso agir no que pesou. Quer ver como fica com um curso da sua área?' },
  { id: 'gatilho-mantenedor', prospeccao: true, etapa: 'primeiro_contato', frentes: ['aquisicoes', 'regulacao'], titulo: 'Abordagem ao mantenedor ou grupo',
    quando: 'Prospecção ativa: mantenedor, CEO ou controladoria de grupo educacional.',
    texto: '{{nome}}, na Vértice o mantenedor vê numa tela só o regulatório, a evasão, a captação e o resultado financeiro de cada mantida, inclusive o EBITDA por instituição. Você pode testar o cálculo agora, sem cadastro, em [link da área do reitor]. Se ajudar, te mostro a versão completa com a {{instituicao}}.' },
  // follow-up
  { id: 'visualizou', etapa: 'follow_up', frentes: ['todas'], titulo: 'Visualizou e não respondeu',
    quando: 'Mensagem lida, sem resposta, depois de 2 ou 3 dias úteis.',
    texto: '{{nome}}, sei que a rotina é puxada. Para facilitar: prefere que eu mande um resumo de uma página ou uma conversa de 15 minutos na [dia]? Se agora não for o momento, me diga quando faz sentido voltar.',
    evitar: 'Repetir a mesma mensagem ou cobrar a resposta.' },
  { id: 'nao-decisor', etapa: 'follow_up', frentes: ['todas'], titulo: 'A conversa parou em quem não decide',
    quando: 'Quem respondeu precisa levar a outra pessoa.',
    texto: '{{nome}}, obrigado pelo retorno. Para eu não tomar o seu tempo à toa: quem mais participa dessa decisão na {{instituicao}}? Posso preparar um resumo para você encaminhar ou apresentar para vocês juntos.',
    evitar: 'Passar por cima de quem respondeu.' },
  { id: 'proposta-sumiu', etapa: 'follow_up', frentes: ['todas'], titulo: 'Pediu proposta e sumiu',
    quando: 'Proposta enviada, sem retorno há uma semana.',
    texto: '{{nome}}, enviei a proposta em [data]. Ficou alguma dúvida de escopo ou de prazo? Se ajudar, ajusto para começarmos por [módulo de entrada] e ampliamos depois.',
    evitar: 'Oferecer desconto antes de entender o silêncio.' },
  { id: 'encerramento', etapa: 'follow_up', frentes: ['todas'], titulo: 'Encerramento gentil (fim da cadência)',
    quando: 'Depois de cerca de 21 dias sem resposta.',
    texto: '{{nome}}, não quero ocupar a sua caixa de entrada e vou encerrar o contato por aqui. Se em algum momento [visita, ENADE, planejamento, operação] entrar na pauta, é só me chamar. Boa sorte com [tema citado na conversa].' },
  // objeções
  { id: 'comite', etapa: 'objecao', frentes: ['todas'], titulo: '"Precisa passar pela mantenedora / pelo comitê"',
    quando: 'A decisão é colegiada.',
    texto: 'Faz todo sentido, {{nome}}. Para facilitar, monto a proposta em duas camadas: um resumo executivo de uma página para a mantenedora e o detalhamento técnico para a equipe. Quando é a próxima reunião? Posso apresentar em 15 minutos, se for útil.' },
  { id: 'consultoria', etapa: 'objecao', frentes: ['regulacao'], titulo: '"Já temos consultoria regulatória"',
    quando: 'A instituição já tem fornecedor.',
    texto: 'Ótimo, é sinal de que a {{instituicao}} leva isso a sério. A Vértice não substitui a consultoria: ela dá à equipe e à consultoria um lugar único para evidências, prazos e planos, com histórico. Vale uma conversa com vocês e a consultoria juntas?',
    evitar: 'Criticar o fornecedor atual.' },
  { id: 'interno', etapa: 'objecao', frentes: ['regulacao', 'captacao'], titulo: '"Fazemos internamente / temos PI"',
    quando: 'A equipe acha que não precisa de ferramenta.',
    texto: 'Perfeito, {{nome}}. A Vértice foi pensada justamente para o PI e a coordenação: tira o controle de planilha e e-mail e coloca tudo num fluxo com responsáveis, prazos e histórico. Como vocês controlam hoje os prazos do e-MEC e as evidências da visita?' },
  { id: 'preco', etapa: 'objecao', frentes: ['todas'], titulo: '"Está caro / sem orçamento este ano"',
    quando: 'Objeção de preço ou de orçamento.',
    texto: 'Entendo, {{nome}}. Para comparar com o que está em jogo: [custo de refazer evidências na véspera da visita / da evasão de X alunos por semestre / de uma diligência incompleta]. Podemos começar só por [módulo de entrada], com investimento de [valor], e ampliar quando o resultado aparecer. Quando vocês fecham o orçamento do próximo ano?',
    evitar: 'Dizer que a Vértice garante conceito, nota ou resultado.' },
  { id: 'depois', etapa: 'objecao', frentes: ['regulacao'], titulo: '"Agora não, depois da visita / do ENADE"',
    quando: 'O momento parece ruim para o cliente.',
    texto: 'Entendo a prioridade. Só um ponto: o que mais ajuda na visita é organizar antes. Se a visita é em [mês], ainda dá para estruturar os indicadores mais sensíveis. Se não for possível agora, combinamos de conversar logo depois, para usar o resultado no plano do próximo ciclo. Que data fica boa?' },
  { id: 'lgpd', etapa: 'objecao', frentes: ['todas'], titulo: '"Nossos dados são sensíveis / e a LGPD?"',
    quando: 'Preocupação com segurança e privacidade.',
    texto: 'Pergunta muito pertinente, {{nome}}. Na Vértice, cada instituição só vê os próprios dados, o acesso exige login com segundo fator, os documentos ficam em armazenamento privado e os perfis são separados. Posso enviar o resumo de segurança e o modelo de contrato de tratamento de dados [anexo] para a TI e o jurídico de vocês?' },
  { id: 'sistema-academico', etapa: 'objecao', frentes: ['regulacao', 'captacao'], titulo: '"Já temos sistema acadêmico"',
    quando: 'O cliente acha que a Vértice concorre com o sistema acadêmico.',
    texto: 'Ótimo. A Vértice não substitui o sistema acadêmico: ela usa os relatórios dele para gestão, regulação e decisão. Hoje vocês conseguem ver numa tela só a evasão por curso, os indicadores do MEC e o resultado financeiro?' },
  { id: 'ia', etapa: 'objecao', frentes: ['todas'], titulo: '"IA? Isso é arriscado"',
    quando: 'Receio com inteligência artificial.',
    texto: 'Concordo com a cautela. Os indicadores e alertas da Vértice são feitos por regras e cálculos explicados, sem IA. Onde há IA, ela é opcional, não toma decisão e não recebe dados de alunos [conferir a política vigente antes de enviar].' },
  { id: 'sigilo', etapa: 'objecao', frentes: ['aquisicoes'], titulo: '"É confidencial" (aquisições)',
    quando: 'Operação de compra ou venda em sigilo.',
    texto: 'Claro, {{nome}}. Podemos assinar um termo de confidencialidade antes de qualquer conversa sobre a operação. O módulo de aquisições guarda os documentos em cofre, com acesso por mandato, separado do restante da plataforma. Quer que eu envie o termo?' },
  // proposta e pós-venda
  { id: 'proposta-camadas', etapa: 'proposta', frentes: ['todas'], titulo: 'Envio da proposta em camadas',
    quando: 'Ao enviar a proposta a mais de um decisor.',
    texto: '{{nome}}, segue a proposta. A primeira página é o resumo para a mantenedora: problema, o que muda em 90 dias, investimento e próximo passo. Depois vêm o escopo regulatório e acadêmico, o financeiro, a segurança e a implantação semana a semana. Posso apresentar em 15 minutos para quem decide?' },
  { id: 'primeira-entrega', etapa: 'pos_venda', frentes: ['todas'], titulo: 'Primeira entrega (30 dias)',
    quando: 'Primeiro mês do contrato.',
    texto: '{{nome}}, a primeira entrega está pronta: [painel, plano ou relatório]. Que tal 20 minutos para revisarmos juntos e definirmos as prioridades dos próximos 60 dias?' },
  { id: 'indicacao', etapa: 'pos_venda', frentes: ['todas'], titulo: 'Pedido de indicação',
    quando: 'Depois de uma entrega concreta reconhecida pelo cliente.',
    texto: '{{nome}}, que bom que [resultado concreto] ajudou a {{instituicao}}. Você conhece outra instituição que está passando pelo mesmo momento e poderia se beneficiar? Se puder nos apresentar, cuidamos do contato com o mesmo cuidado.',
    evitar: 'Divulgar o cliente como caso sem autorização por escrito.' },
];

// Roteiros sugeridos para um contato da demonstração: pela frente escolhida e pela situação do atendimento.
// Só atendimento receptivo (a pessoa pediu conversa): roteiros de prospecção ativa nunca entram na sugestão.
// "Concluído" não diz se houve contrato, perda ou pedido para não ser contatado: nada é sugerido. Pós-venda fica na biblioteca,
// para uso manual quando a contratação estiver confirmada.
export function roteirosSugeridos(track: DemoTrack | undefined, situacao: SituacaoAtendimento | string | null | undefined): Roteiro[] {
  if (situacao === 'concluido') return [];
  const etapas: EtapaRoteiro[] = situacao === 'em_contato' ? ['follow_up', 'objecao', 'proposta'] : ['primeiro_contato', 'follow_up'];
  const daFrente = (r: Roteiro) => r.frentes.includes('todas') || (track ? r.frentes.includes(track) : true);
  const lista = roteirosComerciais.filter((r) => !r.prospeccao && etapas.includes(r.etapa) && daFrente(r));
  return lista.sort((a, b) => etapas.indexOf(a.etapa) - etapas.indexOf(b.etapa) || Number(b.id.startsWith('retorno-')) - Number(a.id.startsWith('retorno-')));
}

// Campos entre [colchetes] que ainda precisam de dado verificado antes do envio (sem repetição, na ordem em que aparecem).
export function camposPendentes(texto: string): string[] {
  return [...new Set([...texto.matchAll(/\[([^\[\]]{1,80})\]/g)].map((m) => m[1].trim()))];
}

export function preencherRoteiro(texto: string, contato?: { name?: string | null; institution?: string | null } | null): string {
  const nome = contato?.name?.trim().split(/\s+/)[0] || '[nome]';
  const instituicao = contato?.institution?.trim() || '[instituição]';
  return texto.replaceAll('{{nome}}', nome).replaceAll('{{instituicao}}', instituicao);
}
