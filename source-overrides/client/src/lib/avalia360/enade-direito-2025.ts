/**
 * ENADE Direito 2025 — itens da Portaria Inep nº 347, de 28/05/2025 (DOU 30/05/2025, Seção 1, p. 83),
 * transcritos do texto oficial (docs/enade-360/fontes/portarias/portaria-inep-347-2025-direito.pdf).
 *  - art. 5º: 2 competências com 5 habilidades cada (códigos ENADE-DIR-H1.1 a H2.5);
 *  - art. 6º: 20 objetos de conhecimento (códigos ENADE-DIR-OC01 a OC20).
 * A portaria não distribui questões nem pesos por objeto. Os pesos do modelo (formação geral 25%,
 * componente específico 75%) são um ponto de partida editável e o colegiado confere antes de validar.
 * A formação geral tem portaria própria, ainda não transcrita: a área vai sem competências.
 * Para a cobertura contar, as competências entram na Construção Curricular com o mesmo código e
 * título (chave 'cmp:código|título') e são importadas nos cadernos de prova.
 */
import {competencyKeyOf} from './competency-key';
import type {ExamArea} from './readiness';

export const ENADE_DIREITO_2025_SOURCE='Portaria Inep nº 347, de 28/05/2025 (DOU 30/05/2025, Seção 1, p. 83)';
export const ENADE_DIREITO_2025_EDITION='2025';

export interface EnadeItem {code:string;title:string;kind:'habilidade'|'objeto'}

const H=(code:string,title:string):EnadeItem=>({code,title,kind:'habilidade'});
const O=(n:number,title:string):EnadeItem=>({code:'ENADE-DIR-OC'+String(n).padStart(2,'0'),title,kind:'objeto'});

/** Habilidades do art. 5º, no texto da portaria. */
export const ENADE_DIREITO_2025_HABILIDADES:EnadeItem[]=[
 H('ENADE-DIR-H1.1','Identificar o fenômeno jurídico e os efeitos de sua aplicação, considerando os aspectos contextuais e as implicações legais'),
 H('ENADE-DIR-H1.2','Classificar situações jurídicas de acordo com as normas e princípios aplicáveis, distinguindo suas características fundamentais e respectivas consequências legais'),
 H('ENADE-DIR-H1.3','Desenvolver argumentações jurídicas coerentes, com base em raciocínios lógicos e análise crítica das normas, doutrina e jurisprudência pertinentes'),
 H('ENADE-DIR-H1.4','Analisar e interpretar textos jurídicos, normativos e decisões judiciais, empregando instrumentos de metodologia jurídica e técnicas de pesquisas adequadas para extrair informações essenciais e compreender o alcance das normas'),
 H('ENADE-DIR-H1.5','Avaliar as implicações de diferentes interpretações legais, considerando as consequências para os indivíduos, a sociedade e a ordem jurídica'),
 H('ENADE-DIR-H2.1','Definir os fenômenos políticos, sociais e econômicos, analisando-os de forma interdisciplinar, para embasar a criação, interpretação e aplicação das normas jurídicas'),
 H('ENADE-DIR-H2.2','Classificar os diferentes tipos de processos, atos e procedimentos jurídicos conforme a instância em que se inserem, com base nos princípios e normas pertinentes'),
 H('ENADE-DIR-H2.3','Organizar estratégias jurídicas para a atuação técnico-jurídica eficaz, utilizando os procedimentos e instrumentos legais de forma sistemática e clara'),
 H('ENADE-DIR-H2.4','Aplicar, de forma inovadora, métodos adequados de solução de controvérsias'),
 H('ENADE-DIR-H2.5','Analisar os impactos das tecnologias no direito e as transformações causadas por inovações tecnológicas nos processos jurídicos nas relações sociais'),
];

/** Objetos de conhecimento do art. 6º, na ordem da portaria. */
export const ENADE_DIREITO_2025_OBJETOS:EnadeItem[]=[
 'Antropologia e sociologia jurídicas','Psicologia jurídica','Filosofia do direito e ética','História do direito','Teoria geral do direito',
 'Teoria do estado e ciência política','Direito constitucional','Direito ambiental','Direito administrativo','Direito tributário',
 'Direito penal','Direito civil','Direito econômico e economia política','Direito empresarial','Direito do consumidor',
 'Direito do trabalho','Direito internacional','Direitos humanos','Direito processual e formas consensuais de solução de conflitos','Direito previdenciário',
].map((t,i)=>O(i+1,t));

export const ENADE_DIREITO_2025_ITEMS:EnadeItem[]=[...ENADE_DIREITO_2025_HABILIDADES,...ENADE_DIREITO_2025_OBJETOS];

/** Nome legível de uma chave da matriz (código e título), quando ela vem desta portaria. */
export const enadeItemName=(key:string)=>{const i=ENADE_DIREITO_2025_ITEMS.find(x=>competencyKeyOf(x)===key);return i?i.code+' '+i.title:null;};

/** Modelo editável da matriz: formação geral (sem itens) e componente específico com os 30 itens da portaria. */
export const enadeDireito2025Areas=():ExamArea[]=>[
 {key:'formacao-geral',label:'Formação Geral',weight:25,competencies:[]},
 {key:'componente-especifico',label:'Componente Específico · Direito',weight:75,competencies:ENADE_DIREITO_2025_ITEMS.map(competencyKeyOf)},
];
