/**
 * Históricos e trajetória do aluno — parte pura e testável.
 * Parser do texto nativo do PDF, casamento lógico com a matriz publicada e
 * cálculo de integralização/o que falta. Divergência nunca é corrigida aqui:
 * vira pendência de validação humana com evidência.
 */
import { normalizeName, type MatrixComponentInput } from '@/lib/matrizes-integralizacao';

export type SituationCode = 'AD'|'AF'|'RF'|'RN'|'AC'|'EQ'|'TR'|'DP'|'CU'|'OU';
export interface TranscriptEntryInput {
  period: number; semester: string; code: string; name: string;
  hours: number; grade: number | null; situation: SituationCode; rawLine: string;
}
export interface ParsedTranscript {
  studentName: string; enrollment: string; courseName: string;
  entrySemester: string; entryMode: string; declaredCompletedHours: number | null;
  entries: TranscriptEntryInput[]; warnings: string[];
}
export const APPROVED_SITUATIONS: SituationCode[] = ['AD','AF','AC','EQ','TR'];
export function situationLabel(s: string): string {
  return ({AD:'Aprovado',AF:'Aprovado por frequência',RF:'Reprovado por falta',RN:'Reprovado por nota',
    AC:'Aproveitamento',EQ:'Equivalência',TR:'Transferência',DP:'Dependência',CU:'Cursando',OU:'Outra'} as Record<string,string>)[s] ?? s;
}
export function entryCategory(s: string): 'aprovada'|'aproveitada'|'equivalente'|'nao_cumprida' {
  if (s==='AC'||s==='TR') return 'aproveitada';
  if (s==='EQ') return 'equivalente';
  if (APPROVED_SITUATIONS.includes(s as SituationCode)) return 'aprovada';
  return 'nao_cumprida';
}

/** Linha típica: "1 2023/1 D01 Introdução ao Direito 60 8,5 AD" (ordens toleradas). */
const ENTRY_RE = /^(\d{1,2})\s+(\d{4}\/[12])\s+([A-Za-z]{1,4}\d{1,4}[A-Za-z]?)\s+(.+?)\s+(\d{1,4})\s+(\d{1,2}(?:[.,]\d{1,2})?|-)\s+(AD|AF|RF|RN|AC|EQ|TR|DP|CU)\b/i;

export function parseTranscriptText(text: string): ParsedTranscript {
  const lines = text.split(/\r?\n/).map(l=>l.replace(/\s+/g,' ').trim()).filter(Boolean);
  const warnings: string[] = [];
  const grab = (re: RegExp) => { for (const l of lines) { const m=l.match(re); if(m) return m[1].trim(); } return ''; };
  const studentName = grab(/(?:aluno|acad[êe]mico|nome)\s*:\s*(.+)/i);
  const enrollment = grab(/(?:matr[íi]cula|registro acad[êe]mico|ra)\s*:\s*([A-Za-z0-9.-]+)/i);
  const courseName = grab(/curso\s*:\s*(.+)/i);
  const entrySemester = grab(/ingresso\s*:\s*(\d{4}\/[12])/i);
  const entryMode = grab(/(?:forma|modo) de ingresso\s*:\s*(.+)/i);
  const declaredRaw = grab(/(?:ch|carga hor[áa]ria) (?:cursada|integralizada|conclu[íi]da)\s*:\s*([\d.]+)/i);
  const entries: TranscriptEntryInput[] = [];
  for (const line of lines) {
    const m = line.match(ENTRY_RE);
    if (!m) continue;
    entries.push({ period:Number(m[1]), semester:m[2], code:m[3].toUpperCase(), name:m[4].trim(),
      hours:Number(m[5]), grade:m[6]==='-'?null:Number(m[6].replace(',','.')),
      situation:m[7].toUpperCase() as SituationCode, rawLine:line });
  }
  if (!entries.length) warnings.push('Nenhuma disciplina reconhecida: confira se o PDF tem texto nativo no formato esperado.');
  if (!studentName) warnings.push('Nome do aluno não localizado no PDF: informe na confirmação.');
  if (!enrollment) warnings.push('Matrícula não localizada no PDF: informe na confirmação.');
  return { studentName, enrollment, courseName, entrySemester, entryMode,
    declaredCompletedHours: declaredRaw?Number(declaredRaw.replace(/\./g,'')):null, entries, warnings };
}

/** Extrai texto de PDF com texto nativo: streams FlateDecode + Tj/TJ. Sem OCR. */
export async function extractPdfText(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  let latin=''; for(let i=0;i<bytes.length;i+=8192) latin+=String.fromCharCode(...bytes.subarray(i,i+8192));
  if (!latin.startsWith('%PDF')) throw new Error('Arquivo não é um PDF válido.');
  const chunks: string[] = [];
  const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let m: RegExpExecArray | null;
  while ((m = streamRe.exec(latin)) !== null) {
    const raw = m[1];
    let content = raw;
    try {
      const data = Uint8Array.from(raw, c=>c.charCodeAt(0)&0xff);
      const ds = new DecompressionStream('deflate');
      const out = await new Response(new Blob([data]).stream().pipeThrough(ds)).arrayBuffer();
      const ob=new Uint8Array(out); content=''; for(let i=0;i<ob.length;i+=8192) content+=String.fromCharCode(...ob.subarray(i,i+8192));
    } catch { /* stream sem compressão */ }
    if (!/(Tj|TJ|BT)/.test(content)) continue;
    const textRe = /\((?:\\.|[^\\()])*\)\s*Tj|\[(?:[^\]])*\]\s*TJ|T\*|Td|TD/g;
    let t: RegExpExecArray | null; let line='';
    const unescape = (s:string)=>s.replace(/\\([nrt()\\])/g,(_,c)=>({n:'\n',r:'',t:' ', '(': '(',')':')','\\':'\\'} as Record<string,string>)[c])
      .replace(/\\(\d{1,3})/g,(_,o)=>String.fromCharCode(parseInt(o,8)));
    while ((t=textRe.exec(content))!==null) {
      const tok=t[0];
      if (/^(T\*|Td|TD)$/.test(tok)) { if(line.trim()) chunks.push(line.trim()); line=''; continue; }
      const parts=[...tok.matchAll(/\((?:\\.|[^\\()])*\)/g)].map(x=>unescape(x[0].slice(1,-1)));
      line += (line && !line.endsWith(' ') ? ' ' : '') + parts.join('');
    }
    if (line.trim()) chunks.push(line.trim());
  }
  const text = chunks.join('\n');
  if (!text.trim()) throw new Error('PDF sem texto nativo extraível (digitalizado?). OCR não é feito nesta etapa.');
  return text;
}

export interface MatchResult {
  entryIndex: number; status: 'automatico'|'pendencia';
  componentCode: string | null; rule: 'codigo_exato'|'nome_ch'|'divergente';
  evidence: string;
}
/** Regra de Virgilio: lógico automático auditado; divergente = pendência. */
export function matchEntries(entries: TranscriptEntryInput[], components: MatrixComponentInput[]): MatchResult[] {
  return entries.map((e,i)=>{
    const byCode = components.filter(c=>c.code.trim().toUpperCase()===e.code);
    if (byCode.length===1) return {entryIndex:i,status:'automatico',componentCode:byCode[0].code,rule:'codigo_exato',
      evidence:`Código ${e.code} exato na matriz.`};
    const byNameHours = components.filter(c=>normalizeName(c.name)===normalizeName(e.name)&&c.hoursTotal===e.hours);
    if (byNameHours.length===1) return {entryIndex:i,status:'automatico',componentCode:byNameHours[0].code,rule:'nome_ch',
      evidence:`Nome exato e mesma CH (${e.hours}h), candidato único.`};
    const near = components.filter(c=>normalizeName(c.name)===normalizeName(e.name));
    return {entryIndex:i,status:'pendencia',componentCode:null,rule:'divergente',
      evidence: near.length?`Nome igual com CH divergente ou candidato não único (${near.map(c=>`${c.code} ${c.hoursTotal}h`).join(', ')}).`
        :'Sem candidato por código nem por nome+CH na matriz publicada.'};
  });
}

export interface Trajectory {
  matrixTotalHours: number; completedHours: number; remainingHours: number; percent: number;
  byCategory: Record<string,{count:number;hours:number}>;
  bySemester: {semester:string;count:number;hours:number}[];
  missing: {code:string;name:string;period:number;hours:number;prerequisites:string[]}[];
  pendingCount: number;
}
export function computeTrajectory(
  components: MatrixComponentInput[], entries: TranscriptEntryInput[], matches: MatchResult[],
  decided: Record<number,string|null> = {},
): Trajectory {
  const doneCodes = new Set<string>(); const byCategory: Trajectory['byCategory']={};
  const sem = new Map<string,{semester:string;count:number;hours:number}>();
  let pendingCount=0;
  entries.forEach((e,i)=>{
    const code = decided[i]!==undefined ? decided[i] : matches[i]?.componentCode;
    if (matches[i]?.status==='pendencia' && decided[i]===undefined) pendingCount++;
    if (!code || entryCategory(e.situation)==='nao_cumprida') return;
    const comp = components.find(c=>c.code===code); if(!comp) return;
    if (!comp.repeatable && doneCodes.has(code)) return;
    doneCodes.add(code);
    const cat=entryCategory(e.situation);
    byCategory[cat]=byCategory[cat]??{count:0,hours:0};
    byCategory[cat].count++; byCategory[cat].hours+=comp.hoursTotal;
    const s=sem.get(e.semester)??{semester:e.semester,count:0,hours:0};
    s.count++; s.hours+=comp.hoursTotal; sem.set(e.semester,s);
  });
  const matrixTotalHours=components.reduce((s,c)=>s+c.hoursTotal,0);
  const completedHours=Object.values(byCategory).reduce((s,v)=>s+v.hours,0);
  const missing=components.filter(c=>!doneCodes.has(c.code)).map(c=>({
    code:c.code,name:c.name,period:c.period,hours:c.hoursTotal,
    prerequisites:c.prerequisites.filter(p=>!p.prerequisiteCode||!doneCodes.has(p.prerequisiteCode)).map(p=>p.rawText),
  })).sort((a,b)=>a.period-b.period);
  return { matrixTotalHours, completedHours, remainingHours:Math.max(0,matrixTotalHours-completedHours),
    percent: matrixTotalHours?Math.round(completedHours/matrixTotalHours*1000)/10:0,
    byCategory, bySemester:[...sem.values()].sort((a,b)=>a.semester.localeCompare(b.semester)), missing, pendingCount };
}
