/**
 * declaracao-pdf.ts — Declarações emitidas pela secretaria: matrícula (vertice_gestao_sec_declaration_issue) e
 * frequência (vertice_gestao_sec_attendance_declaration_issue, regra sec-frequencia-v1).
 * O PDF só imprime o que o banco registrou; o QR leva à mesma verificação pública dos certificados.
 */
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import QRCode from 'qrcode';
import { VERIFY_BASE, center, safe, verifyUrl, wrap } from './certificate-pdf';

export type DeclarationData = {
  code: string; status: 'emitido' | 'revogado'; holderName: string; enrollmentCode: string | null; courseName: string | null; semester: number | null;
  academicPeriod: string; purpose: string | null; signerName: string; signerRole: string; issuedAt: string; institution: string;
  kind?: 'declaracao_matricula' | 'declaracao_frequencia' | 'historico_parcial'; attendanceBasis?: 'importada' | 'atestada' | null;
  attendancePct?: number | null; attendanceDisciplines?: number | null;
  transcript?: import('./historico-pdf').TranscriptSnapshot | null;
};
export const DECLARATION_TITLE = { declaracao_matricula: 'Declaração de matrícula', declaracao_frequencia: 'Declaração de frequência',
  historico_parcial: 'Histórico escolar parcial' } as const;
const kindOf = (d: DeclarationData) => d.kind ?? 'declaracao_matricula';
const pct = (n: number) => `${n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const dia = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');

/** Frase-padrão. Sem semestre ou curso no cadastro, o trecho é omitido; nada é presumido. */
export function fraseDeclaracao(d: DeclarationData): string {
  const fins = d.purpose ? `, para fins de ${d.purpose.replace(/\.$/, '')},` : ' para os devidos fins';
  const mat = d.enrollmentCode ? `, matrícula ${d.enrollmentCode},` : '';
  const curso = d.courseName ? ` no curso de ${d.courseName}` : '';
  const sem = d.semester ? `, ${d.semester}º semestre,` : '';
  const base = `Declaramos${fins} que ${d.holderName}${mat} está regularmente matriculado(a)${curso}${sem}`;
  if (kindOf(d) === 'declaracao_frequencia') {
    if (d.attendanceBasis === 'importada' && d.attendancePct != null) {
      const n = d.attendanceDisciplines ?? 0;
      return `${base} e registra frequência de ${pct(d.attendancePct)} no período letivo ${d.academicPeriod}, apurada em ${n} `
        + `${n === 1 ? 'disciplina' : 'disciplinas'} do resumo de frequência desta instituição disponível na data de emissão.`;
    }
    return `${base} e frequenta regularmente as atividades acadêmicas do período letivo ${d.academicPeriod}, `
      + `conforme atestado pela secretaria acadêmica desta instituição na data de emissão.`;
  }
  return `${base} no período letivo ${d.academicPeriod}, conforme o registro acadêmico desta instituição na data de emissão.`;
}

export async function buildDeclarationPdf(d: DeclarationData): Promise<Uint8Array> {
  if (d.status !== 'emitido') throw new Error('Documento revogado não é impresso.');
  if (kindOf(d) === 'historico_parcial') throw new Error('Histórico parcial usa buildTranscriptPdf.');
  const doc = await PDFDocument.create();
  doc.setTitle(`${DECLARATION_TITLE[kindOf(d)]} ${d.code}`); doc.setProducer('Vértice'); doc.setCreator('Vértice');
  const regular = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, azul = rgb(0.12, 0.31, 0.56), cinza = rgb(0.3, 0.37, 0.45);
  const page = doc.addPage([W, H]);
  center(page, safe(d.institution.toUpperCase()), H - 90, bold, 13, azul);
  center(page, safe(DECLARATION_TITLE[kindOf(d)].toUpperCase()), H - 160, bold, 20);
  let y = H - 230;
  for (const line of wrap(safe(fraseDeclaracao(d)), regular, 13, W - 150)) { page.drawText(line, { x: 75, y, size: 13, font: regular }); y -= 21; }
  page.drawText(safe(`Emitida em ${dia(d.issuedAt)}.`), { x: 75, y: y - 20, size: 11, font: regular, color: cinza });
  const sy = 300;
  page.drawLine({ start: { x: W / 2 - 140, y: sy }, end: { x: W / 2 + 140, y: sy }, thickness: 0.8, color: rgb(0.2, 0.2, 0.2) });
  center(page, safe(d.signerName), sy - 18, bold, 12);
  center(page, safe(d.signerRole), sy - 34, regular, 11);
  const qr = await doc.embedPng(await QRCode.toDataURL(verifyUrl(d.code), { width: 240, margin: 0, errorCorrectionLevel: 'M' }));
  page.drawImage(qr, { x: W - 150, y: 60, width: 90, height: 90 });
  page.drawText(`Código de verificação: ${d.code}`, { x: 60, y: 110, size: 10, font: bold, color: azul });
  page.drawText(safe(`Confira a autenticidade em ${VERIFY_BASE}`), { x: 60, y: 94, size: 9, font: regular, color: cinza });
  page.drawText(safe('Documento emitido eletronicamente pela Vértice. A identificação do signatário não é assinatura digital ICP-Brasil.'), { x: 60, y: 70, size: 7.5, font: regular, color: cinza });
  return doc.save();
}

export async function downloadDeclaration(d: DeclarationData) {
  const bytes = kindOf(d) === 'historico_parcial' ? await (await import('./historico-pdf')).buildTranscriptPdf(d) : await buildDeclarationPdf(d);
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/pdf' }));
  const a = document.createElement('a'); a.href = url; a.download = `${kindOf(d).replace('_', '-')}-${d.code}.pdf`;
  a.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
}
