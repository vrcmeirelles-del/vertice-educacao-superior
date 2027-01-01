/**
 * historico-pdf.ts — Histórico escolar parcial emitido pela secretaria (vertice_gestao_sec_transcript_issue, regra sec-historico-v1).
 * Imprime a cópia do histórico importado gravada no documento: linhas e totais como estão na fonte, sem recalcular nada.
 * Nota, faltas ou semestre ausentes ficam com "—". O QR leva à mesma verificação pública dos certificados.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import QRCode from 'qrcode';
import { VERIFY_BASE, center, safe, verifyUrl, wrap } from './certificate-pdf';
import { situationLabel } from './historicos-aluno';
import type { DeclarationData } from './declaracao-pdf';

export type TranscriptEntry = { semester: string | null; period: number | null; code: string | null; name: string; hours: number | null;
  grade: number | string | null; absences: number | null; situation: string };
export type TranscriptSnapshot = { importedAt: string; matrixLabel: string | null; entrySemester: string | null; entryMode: string | null;
  declaredCompletedHours: number | null; overallAverage: number | string | null; failureCount: number | null; disciplines: number; entries: TranscriptEntry[] };

const dia = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');
const num = (v: number | string | null, casas: number) => (v === null || v === '' || Number.isNaN(Number(v)) ? '—'
  : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }));
const txt = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? '—' : String(v));

/** Linhas da tabela, na ordem gravada (semestre; sem semestre por último). */
export function transcriptRows(s: TranscriptSnapshot): string[][] {
  return s.entries.map((e) => [txt(e.semester), txt(e.code), e.name, txt(e.hours), num(e.grade, 1), txt(e.absences), situationLabel(e.situation)]);
}

/** Cabeçalho: só o que o cadastro e a fonte registram. */
export function transcriptHeader(d: DeclarationData, s: TranscriptSnapshot): string[] {
  return [
    `Estudante: ${d.holderName}${d.enrollmentCode ? ` · Matrícula ${d.enrollmentCode}` : ''}`,
    `Curso: ${d.courseName ?? '—'}${s.matrixLabel ? ` · Matriz curricular: ${s.matrixLabel}` : ''}`,
    `Ingresso: ${s.entrySemester ?? '—'}${s.entryMode ? ` (${s.entryMode})` : ''}`,
    `Totais declarados no histórico de origem: carga horária integralizada ${s.declaredCompletedHours ?? '—'} h · média geral ${num(s.overallAverage, 2)} · reprovações ${s.failureCount ?? '—'}`,
  ];
}

const COLS = [{ t: 'Semestre', w: 52 }, { t: 'Código', w: 52 }, { t: 'Disciplina', w: 170 }, { t: 'CH', w: 30 }, { t: 'Nota', w: 34 }, { t: 'Faltas', w: 36 }, { t: 'Situação', w: 111 }];

function fit(text: string, font: PDFFont, size: number, width: number): string {
  const s = safe(text);
  if (font.widthOfTextAtSize(s, size) <= width) return s;
  let cut = s;
  while (cut.length > 1 && font.widthOfTextAtSize(`${cut}...`, size) > width) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}...`;
}

export async function buildTranscriptPdf(d: DeclarationData & { transcript?: TranscriptSnapshot | null }): Promise<Uint8Array> {
  if (d.status !== 'emitido') throw new Error('Documento revogado não é impresso.');
  const s = d.transcript;
  if (!s || !s.entries?.length) throw new Error('Histórico sem disciplinas.');
  const doc = await PDFDocument.create();
  doc.setTitle(`Histórico escolar parcial ${d.code}`); doc.setProducer('Vértice'); doc.setCreator('Vértice');
  const regular = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, X = 40, azul = rgb(0.12, 0.31, 0.56), cinza = rgb(0.3, 0.37, 0.45);
  const qr = await doc.embedPng(await QRCode.toDataURL(verifyUrl(d.code), { width: 200, margin: 0, errorCorrectionLevel: 'M' }));
  const pages: PDFPage[] = [];
  const newPage = (first: boolean) => {
    const p = doc.addPage([W, H]); pages.push(p);
    center(p, safe(d.institution.toUpperCase()), H - 50, bold, 11, azul);
    center(p, 'HISTÓRICO ESCOLAR PARCIAL', H - 72, bold, 15);
    let y = H - 96;
    if (first) for (const line of transcriptHeader(d, s)) { p.drawText(fit(line, regular, 9, W - 2 * X), { x: X, y, size: 9, font: regular }); y -= 13; }
    y -= 6;
    let x = X;
    for (const c of COLS) { p.drawText(c.t, { x, y, size: 8, font: bold }); x += c.w; }
    p.drawLine({ start: { x: X, y: y - 3 }, end: { x: W - X, y: y - 3 }, thickness: 0.6, color: cinza });
    return { p, y: y - 14 };
  };
  let { p, y } = newPage(true);
  for (const row of transcriptRows(s)) {
    if (y < 150) ({ p, y } = newPage(false));
    let x = X;
    row.forEach((cell, i) => { p.drawText(fit(cell, regular, 8, COLS[i].w - 4), { x, y, size: 8, font: regular }); x += COLS[i].w; });
    y -= 12;
  }
  const fins = d.purpose ? ` Finalidade: ${d.purpose}.` : '';
  const note = `Extrato parcial do histórico importado pela instituição em ${dia(s.importedAt)}, com ${s.disciplines} registro(s) de disciplina; não é o histórico final de conclusão.${fins}`;
  const last = pages[pages.length - 1];
  wrap(safe(note), regular, 8, W - 2 * X).slice(0, 3).forEach((line, i) => last.drawText(line, { x: X, y: 138 - i * 10, size: 8, font: regular, color: cinza }));
  last.drawLine({ start: { x: X, y: 100 }, end: { x: X + 220, y: 100 }, thickness: 0.8, color: rgb(0.2, 0.2, 0.2) });
  last.drawText(fit(d.signerName, bold, 10, 260), { x: X, y: 86, size: 10, font: bold });
  last.drawText(fit(`${d.signerRole} · emitido em ${dia(d.issuedAt)}`, regular, 9, 300), { x: X, y: 73, size: 9, font: regular });
  pages.forEach((pg, i) => {
    pg.drawImage(qr, { x: W - 110, y: 40, width: 70, height: 70 });
    pg.drawText(`Código de verificação: ${d.code} · página ${i + 1} de ${pages.length}`, { x: X, y: 52, size: 8, font: bold, color: azul });
    pg.drawText(safe(`Confira em ${VERIFY_BASE}. A identificação do signatário não é assinatura digital ICP-Brasil.`), { x: X, y: 40, size: 7, font: regular, color: cinza });
  });
  return doc.save();
}
