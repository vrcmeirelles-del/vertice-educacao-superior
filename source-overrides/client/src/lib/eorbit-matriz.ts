/**
 * Matriz oficial do e-ORBIT — importador nativo (PDF de impressão).
 *
 * Fonte: Graduação > Relatórios > Matriz Curricular do e-ORBIT (imprime.php).
 * É a matriz oficial com códigos reais de disciplina; substitui a grade do
 * site (Word) como referência de cruzamento com os históricos.
 *
 * A impressão é gerada pelo navegador (Skia): a extração de texto entrega
 * fragmentos por célula — nomes quebram no meio da palavra e continuam no
 * fragmento seguinte, sem espaço. O parser trabalha sobre o fluxo de
 * fragmentos: localiza "Nº (CÓDIGO)", junta os fragmentos do nome até o
 * token de período ("1º Per.") e lê a CH seguinte. A forma de linha única
 * (texto montado da mesma impressão) também é aceita — é ela que a leitura
 * por posição (extractPdfTextByPosition) entrega, reconstruindo cada linha
 * visual da tabela a partir das coordenadas dos fragmentos.
 * Nada é inferido: pré-requisito só entra quando a coluna vem preenchida, e
 * a CH total é a soma conferida dos componentes — divergência é da
 * curadoria, nunca correção silenciosa.
 *
 * Há grade cuja impressão sai com o cabeçalho EM BRANCO — "GRADE
 * CURRICULAR VERSÃO DO CURSO DE" sem o número da versão e sem o nome do
 * curso (Direito, grade 01: o portal imprime assim). A matriz continua
 * reconhecível pela frase do cabeçalho e pelos componentes (código,
 * período, CH): o parse devolve courseName vazio com
 * courseNameFromFile=false, e o curso da matriz passa a ser o selecionado
 * pelo usuário no diálogo de importação — a prévia avisa. Sem a frase do
 * cabeçalho ou sem nenhuma linha de componente, não é matriz do e-ORBIT
 * e o parse devolve null. Única convenção: a disciplina cuja
 * célula de período diz "Optativa" (a fonte não declara período numérico)
 * entra como optativa no último período da grade, só como posição de
 * exibição — a curadoria do rascunho pode mover.
 */
import {
  inferComponentKind,
  normalizeName,
  type MatrixComponentInput,
  type ParsedCourseGrid,
  type RequirementGroupInput,
} from '@/lib/matrizes-integralizacao';

/** Cabeçalho da impressão. Versão e nome do curso são opcionais: há
 * grade que o portal imprime com os dois em branco ("GRADE CURRICULAR
 * VERSÃO DO CURSO DE" e nada depois) — quem reconhece a matriz é a frase
 * do cabeçalho somada às linhas de componentes, não o nome do curso. */
const HEADER_RE = /GRADE CURRICULAR VERS[ÃA]O(?:\s+(\d+))?\s+DO CURSO DE\s*(.*)/i;
/** Título com as palavras coladas ("CURRICULARVERSÃO", "DEADMINISTRAÇÃO"):
 * acontece quando o espaço entre fragmentos é só o avanço do Td e a
 * reconstrução por posição junta os fragmentos sem espaço. */
const HEADER_GLUE_RE = /GRADE\s*CURRICULAR\s*VERS[ÃA]O\s*(\d+)?\s*DO\s*CURSO\s*DE\s*(.*)/i;
/** Código da disciplina na fonte: prefixo alfabético + dígitos, com
 * letra final opcional (D01, DIR26, ADM08, AD100). O prefixo NÃO tem
 * teto de letras: a fonte traz códigos fora do padrão do curso, como
 * LIBRA01 (LIBRAS, Agronomia grade 02) — com teto de 4 letras a linha
 * era descartada em silêncio e a matriz entrava incompleta. Exigir ao
 * menos um dígito é o que separa o código de siglas entre parênteses
 * que fazem parte do nome (ex.: "(CE)", "(EAD)").
 * A fonte também cadastra códigos com SEPARADORES "." e "-" entre os
 * grupos de letras e dígitos: G.C-03 (Gestão Comercial EAD desativado —
 * grade cujos 13 componentes o leitor recusava por inteiro, "Nenhuma
 * matriz do e-ORBIT reconhecida"), LD.GE.164. e LD.GN.004 (códigos com
 * ponto entre todos os grupos e até ponto final) e F-50 (Fisioterapia).
 * O padrão aceita os grupos separados por "." ou "-", com ponto final
 * opcional, e mantém a exigência de ao menos um dígito (o lookahead):
 * sigla sem dígito continua fora. O corpo NÃO aceita espaço: código com
 * espaço dentro é artefato da quebra da célula na leitura por posição e
 * é tolerado só nas formas de linha da matriz (LINE_CODE_SRC).
 * Exportada e compartilhada com o parser de históricos
 * (historicos-aluno.ts): o vocabulário de códigos da fonte é um só para
 * matriz e histórico — uma constante única, para os dois leitores não
 * divergirem de novo (o teto de 4 letras existia nos dois e a LIBRA01
 * caía nos dois). */
export const CODE_SRC = '(?=[A-Za-z0-9.\\-]*\\d)[A-Za-z][A-Za-z0-9]*(?:[.\\-][A-Za-z0-9]+)*\\.?';
/** Variante das formas de LINHA da matriz: na leitura por posição, a
 * célula estreita do código quebra no meio — "(G.C-" numa sub-linha e
 * "03)" na seguinte — e a montagem da faixa junta as sub-linhas da
 * coluna com um espaço: "(G.C- 03)". A variante tolera UM espaço logo
 * após um separador; o código capturado é normalizado sem espaços em
 * rowsFromLines, voltando à forma da fonte ("G.C-03").
 * Dois acréscimos das formas de linha (a posição ancorada — parênteses
 * logo após o nº da linha, com nome, período e CH na mesma linha — é
 * quem separa código de sigla do nome, não o dígito):
 * - UM espaço simples entre grupos do código ("PED EAD13", Pedagogia
 *   EAD grade 03): no máximo um grupo após o espaço, para o código não
 *   engolir o nome quando a quebra entremeia os dois (esse caso tem
 *   forma própria, LINE_ROW_SPLIT_CODE_RE);
 * - ramo SEM dígito, mas exigindo separador "." ou "-" entre grupos
 *   ("LD.GN", Tec. Gestão Pública EAD grade 01): é a única ocorrência
 *   do corpus sem sufixo numérico (cf. LD.GN.004, LD.GN.069.); sigla
 *   sem separador e sem dígito ("(CE)", "(EAD)") continua fora. */
const LINE_CODE_SRC = '(?:(?=[A-Za-z0-9.\\-\\s]*\\d)[A-Za-z][A-Za-z0-9]*(?:[.\\-]\\s?[A-Za-z0-9]+)*\\.?(?:\\s[A-Za-z0-9]+)?|[A-Za-z][A-Za-z0-9]*(?:[.\\-][A-Za-z0-9]+)+\\.?)';
/** Código PURAMENTE NUMÉRICO da fonte: a Enfermagem cadastra parte das
 * disciplinas só com dígitos — (06) FISIOLOGIA, (07) IMUNOLOGIA e
 * (62)–(66) PROJETOS INTEGRADORES I–V. O formato que a fonte usa é
 * SEMPRE 2 dígitos (com zero à esquerda: 06, 07, 62–66), confirmado nas
 * matrizes e nos históricos reais do curso; é só esse formato que vira
 * código numérico. Número puro solto no documento é nº da linha, CH,
 * crédito ou nota — código numérico só é aceito onde a posição ancora:
 * na matriz, entre parênteses na coluna de código (CODE_TOKEN_RE e as
 * formas de linha); nos históricos, na célula/linha da coluna de código
 * (historicos-aluno.ts usa esta mesma constante). */
export const NUMERIC_CODE_SRC = '\\d{2}';
/** Código da fonte, alfabético ou puramente numérico: vocabulário único
 * de matriz e histórico, como o CODE_SRC. */
export const ANY_CODE_SRC = `(?:${CODE_SRC}|${NUMERIC_CODE_SRC})`;
/** Código numérico das formas de LINHA da matriz: a Gestão de Recursos
 * Humanos presencial cadastra um componente com código numérico de
 * TRÊS dígitos — (118) RESPONSABILIDADE SÓCIO-AMBIENTAL, grade 01 —
 * e a linha era descartada em silêncio. Nas formas de linha a posição
 * ancora (parênteses na coluna de código, nome/período/CH na linha),
 * então 2–3 dígitos são aceitos; a constante compartilhada com os
 * históricos segue em 2 dígitos, que é o formato confirmado lá. */
const LINE_NUMERIC_CODE_SRC = '\\d{2,3}';
const LINE_ANY_CODE_SRC = `(?:${LINE_CODE_SRC}|${LINE_NUMERIC_CODE_SRC})`;
const CODE_TOKEN_RE = new RegExp(`^\\((${ANY_CODE_SRC})\\)$`);
const NUMBER_TOKEN_RE = /^\d{1,3}$/;
const PERIOD_TOKEN_RE = /^(\d{1,2})\s*[ºo°]\s*Per\.?$/i;
const PERIOD_SPLIT_RE = /^(\d{1,2})\s*[ºo°]$/;
const OPTATIVA_TOKEN_RE = /^Optativa$/i;
const HOURS_TOKEN_RE = /^\d{1,4}$/;
const LINE_ROW_RE = new RegExp(`^(\\d{1,3})\\s+\\((${LINE_ANY_CODE_SRC})\\)\\s+(.+?)\\s+(\\d{1,2})\\s*[ºo°]\\s*Per\\.?\\s+(\\d{1,4})\\s*(.*)$`, 'i');
const LINE_OPTATIVA_RE = new RegExp(`^(\\d{1,3})\\s+\\((${LINE_ANY_CODE_SRC})\\)\\s+(.+?)\\s+Optativa\\s+(\\d{1,4})\\s*(.*)$`, 'i');
/** Código partido ao redor do nome (Pedagogia EAD grade 03, nº 15): a
 * célula do código quebra em duas sub-linhas ("PED" / "EAD11") e a
 * reconstrução por posição entremeia a 1ª linha do nome DENTRO dos
 * parênteses — "(PED ENSINO DE CIÊNCIAS E MEIO  EAD11) AMBIENTE". O
 * código é o primeiro grupo + o último (que tem dígito) de dentro dos
 * parênteses; o nome é o miolo + a continuação após os parênteses.
 * Tentada só quando as formas normais falham. */
const LINE_ROW_SPLIT_CODE_RE = /^(\d{1,3})\s+\(([A-Za-z][A-Za-z0-9]*)\s+(.+?)\s+([A-Za-z]*\d[A-Za-z0-9]*)\)\s+(.+?)\s+(\d{1,2})\s*[ºo°]\s*Per\.?\s+(\d{1,4})\s*(.*)$/i;
/** Linha de componente SEM nome na própria linha (Farmácia grade 03,
 * nº 49): a célula do nome quebra e a reconstrução por posição põe a
 * 1ª linha do nome ACIMA da linha do componente e a continuação
 * ABAIXO — a linha sai como "49 (12) 8º Per. 90 (E61) (E39)". O nome
 * é recuperado das linhas órfãs vizinhas em rowsFromLines; sem linha
 * órfã vizinha, a linha continua descartada (nada é inventado). */
const LINE_ROW_NO_NAME_RE = new RegExp(`^(\\d{1,3})\\s+\\((${LINE_ANY_CODE_SRC})\\)\\s+(\\d{1,2})\\s*[ºo°]\\s*Per\\.?\\s+(\\d{1,4})\\s*(.*)$`, 'i');
const TABLE_HEADER_TOKENS = new Set(['nº', 'no', 'código', 'codigo', 'disciplina', 'período', 'periodo', 'c.h.', 'pré-', 'pre-', 'requisitos']);
const PAGE_NOISE_RE = /^(centr|universit|ário|ario|itop|unitop|página|pagina|usuário|usuario|data\/hora)/i;

export function isEorbitMatrixText(text: string): boolean {
  if (HEADER_RE.test(text.replace(/\s+/g, ' '))) return true;
  // Fragmentos da impressão quebram até dentro de "VERSÃO": sem espaços, casa.
  // A versão pode faltar (cabeçalho em branco): \d* em vez de \d+.
  return /GRADECURRICULARVERS[ÃA]O\d*DOCURSODE/i.test(text.replace(/\s+/g, ''));
}

interface RawRow {
  sortOrder: number;
  code: string;
  name: string;
  period: number;
  hours: number;
  prerequisiteRaw: string;
  /** Célula de período com o literal "Optativa": a fonte não declara
   * período numérico; o período é resolvido na montagem da grade. */
  optativa?: boolean;
}

/** Linha órfã de nome: fragmento da célula de disciplina que a leitura
 * por posição separou da linha do componente (nome quebrado ao redor
 * da linha — LINE_ROW_NO_NAME_RE). Não é linha de componente, não é
 * cabeçalho/rodapé de página e não é derramamento de pré-requisitos
 * (esses começam com "("). */
function isOrphanNameLine(line: string): boolean {
  if (!line || line.startsWith('(')) return false;
  if (PAGE_NOISE_RE.test(line) || /GRADE\s*CURRICULAR/i.test(line)) return false;
  if (TABLE_HEADER_TOKENS.has(line.split(' ')[0].toLowerCase())) return false;
  if (LINE_ROW_RE.test(line) || LINE_OPTATIVA_RE.test(line)
    || LINE_ROW_SPLIT_CODE_RE.test(line) || LINE_ROW_NO_NAME_RE.test(line)) return false;
  return true;
}

function rowsFromLines(lines: string[]): RawRow[] {
  const rows: RawRow[] = [];
  const consumed = new Set<number>();
  for (let idx = 0; idx < lines.length; idx += 1) {
    if (consumed.has(idx)) continue;
    const line = lines[idx];
    const m = line.match(LINE_ROW_RE);
    if (m) {
      rows.push({
        // Sem espaços: a leitura por posição pode entregar o código com
        // um espaço após o separador ("G.C- 03"), artefato da quebra da
        // célula — a forma da fonte é "G.C-03" (LINE_CODE_SRC).
        sortOrder: Number(m[1]), code: m[2].toUpperCase().replace(/\s+/g, ''), name: m[3].trim(),
        period: Number(m[4]), hours: Number(m[5]), prerequisiteRaw: m[6].trim(),
      });
      continue;
    }
    const o = line.match(LINE_OPTATIVA_RE);
    if (o) {
      rows.push({
        sortOrder: Number(o[1]), code: o[2].toUpperCase().replace(/\s+/g, ''), name: o[3].trim(),
        period: 0, hours: Number(o[4]), prerequisiteRaw: o[5].trim(), optativa: true,
      });
      continue;
    }
    const s = line.match(LINE_ROW_SPLIT_CODE_RE);
    if (s) {
      rows.push({
        sortOrder: Number(s[1]),
        code: `${s[2]}${s[4]}`.toUpperCase().replace(/\s+/g, ''),
        name: `${s[3]} ${s[5]}`.replace(/\s+/g, ' ').trim(),
        period: Number(s[6]), hours: Number(s[7]), prerequisiteRaw: s[8].trim(),
      });
      continue;
    }
    const n = line.match(LINE_ROW_NO_NAME_RE);
    if (n) {
      // Nome quebrado ao redor da linha: 1ª parte na linha órfã
      // imediatamente anterior, continuação na linha órfã curta
      // imediatamente seguinte. Sem as duas âncoras vizinhas, nada é
      // inventado — a linha só entra com nome recuperado.
      let name = '';
      const prev = lines[idx - 1];
      if (prev && !consumed.has(idx - 1) && isOrphanNameLine(prev)) {
        name = prev;
        consumed.add(idx - 1);
      }
      const next = lines[idx + 1];
      if (next && isOrphanNameLine(next) && next.split(' ').length <= 4) {
        name = `${name} ${next}`.replace(/\s+/g, ' ').trim();
        consumed.add(idx + 1);
      }
      if (name) {
        rows.push({
          sortOrder: Number(n[1]), code: n[2].toUpperCase().replace(/\s+/g, ''), name,
          period: Number(n[3]), hours: Number(n[4]), prerequisiteRaw: n[5].trim(),
        });
      }
    }
  }
  return rows;
}

function rowsFromFragments(lines: { token: string; raw: string }[]): RawRow[] {
  const tokens = lines.map(l => l.token);
  const rows: RawRow[] = [];
  let i = 0;
  while (i < tokens.length) {
    const codeMatch = (tokens[i + 1] ?? '').match(CODE_TOKEN_RE);
    if (!NUMBER_TOKEN_RE.test(tokens[i]) || !codeMatch) { i += 1; continue; }
    const sortOrder = Number(tokens[i]);
    const code = codeMatch[1].toUpperCase();
    let j = i + 2;
    const nameParts: string[] = [];
    let period = 0;
    let optativa = false;
    while (j < tokens.length) {
      const p = tokens[j].match(PERIOD_TOKEN_RE);
      if (p) { period = Number(p[1]); j += 1; break; }
      const split = tokens[j].match(PERIOD_SPLIT_RE);
      if (split && /^Per\.?$/i.test(tokens[j + 1] ?? '')) { period = Number(split[1]); j += 2; break; }
      if (OPTATIVA_TOKEN_RE.test(tokens[j])) { optativa = true; j += 1; break; }
      // raw preserva o espaço de fim de fragmento (palavra separada na fonte).
      nameParts.push(lines[j].raw);
      j += 1;
    }
    if ((!period && !optativa) || !HOURS_TOKEN_RE.test(tokens[j] ?? '')) { i += 1; continue; }
    const hours = Number(tokens[j]);
    j += 1;
    // Pré-requisitos: tokens até a próxima linha da tabela. Ruído de quebra
    // de página (cabeçalho repetido/rodapé) invalida a coleta — a coluna é
    // vazia na fonte quando isso acontece.
    const preParts: string[] = [];
    let noise = false;
    while (j < tokens.length) {
      const nextCode = (tokens[j + 1] ?? '').match(CODE_TOKEN_RE);
      if (NUMBER_TOKEN_RE.test(tokens[j]) && nextCode) break;
      if (TABLE_HEADER_TOKENS.has(tokens[j].toLowerCase()) || PAGE_NOISE_RE.test(tokens[j])) { noise = true; break; }
      preParts.push(tokens[j]);
      j += 1;
      if (preParts.length > 4) { noise = true; break; }
    }
    rows.push({
      sortOrder, code, name: nameParts.join('').replace(/\s+/g, ' ').trim(),
      period, hours, prerequisiteRaw: noise ? '' : preParts.join(' ').trim(),
      ...(optativa ? { optativa: true } : {}),
    });
    i = j;
  }
  return rows;
}

export function parseEorbitMatrixText(text: string): ParsedCourseGrid | null {
  const lines = text.split(/\r?\n/)
    .map(t => ({ raw: t.replace(/\s+/g, ' '), token: t.replace(/\s+/g, ' ').trim() }))
    .filter(l => l.token);
  const tokens = lines.map(l => l.token);
  // Cabeçalho: os fragmentos se completam sem espaço ("DIREIT" + "O").
  const headerJoined = tokens.slice(0, 20).join('');
  const header = headerJoined.match(HEADER_RE) ?? text.replace(/\s+/g, ' ').match(HEADER_RE)
    ?? headerJoined.match(HEADER_GLUE_RE) ?? text.replace(/\s+/g, '').match(HEADER_GLUE_RE);
  if (!header) return null;
  // Nome do curso lido do cabeçalho; na impressão de cabeçalho em branco
  // ele vem vazio e NÃO é inventado: courseNameFromFile=false registra
  // que o curso vale pela seleção do usuário na importação.
  const courseName = (header[2] ?? '').replace(/\s*(Nº|N\.º|Código|Disciplina|Período|C\.H\.|Pré-).*$/i, '').trim();
  const lineRows = rowsFromLines(tokens);
  const fragmentRows = rowsFromFragments(lines);
  const rawRows = lineRows.length >= fragmentRows.length ? lineRows : fragmentRows;
  if (!rawRows.length) return null;

  const nameCounts = new Map<string, number>();
  for (const r of rawRows) {
    const key = normalizeName(r.name);
    nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
  }
  // "Optativa" na célula de período: a fonte não declara período numérico.
  // A disciplina entra como optativa no último período da grade — posição
  // de exibição, visível e ajustável na curadoria do rascunho.
  const lastPeriod = Math.max(1, ...rawRows.filter(r => !r.optativa).map(r => r.period));
  const components: MatrixComponentInput[] = rawRows.map(r => {
    const kind = r.optativa ? 'optativa' : inferComponentKind(r.name);
    return {
      code: r.code,
      name: r.name,
      period: r.optativa ? lastPeriod : r.period,
      kind,
      hoursTotal: r.hours,
      repeatable:
        kind === 'atividades_complementares' || kind === 'extensao' ||
        (nameCounts.get(normalizeName(r.name)) ?? 0) > 1,
      sortOrder: r.sortOrder,
      prerequisites: r.prerequisiteRaw
        ? [{ rawText: r.prerequisiteRaw, kind: 'pre' as const }]
        : [],
    };
  });
  const groups: RequirementGroupInput[] = [];
  const optativas = components.filter(c => c.kind === 'optativa');
  if (optativas.length) {
    groups.push({
      kind: 'optativas',
      minComponents: optativas.length,
      minHours: optativas.reduce((sum, c) => sum + c.hoursTotal, 0),
    });
  }
  const ac = components.filter(c => c.kind === 'atividades_complementares');
  if (ac.length) {
    groups.push({ kind: 'atividades_complementares', minHours: ac.reduce((sum, c) => sum + c.hoursTotal, 0) });
  }
  return {
    courseName,
    courseNameFromFile: courseName !== '',
    components, periodTotalsDeclared: {}, groups,
  };
}
