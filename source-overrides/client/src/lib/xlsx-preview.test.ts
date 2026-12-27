/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import { XlsxArchive, readXlsxRows, readXlsxSheet, xlsxSheets } from './xlsx-preview';

/** ZIP "stored" mínimo, montado em memória: o XlsxArchive lê o
 * diretório central (método, tamanhos, deslocamento) e o cabeçalho
 * local — CRC não é conferido pelo leitor. */
function zipStored(files: Record<string, string>): ArrayBuffer {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBytes = enc.encode(name);
    const data = enc.encode(content);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(8, 0, true);
    local.setUint32(18, data.byteLength, true);
    local.setUint32(22, data.byteLength, true);
    local.setUint16(26, nameBytes.byteLength, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(10, 0, true);
    cen.setUint32(20, data.byteLength, true);
    cen.setUint32(24, data.byteLength, true);
    cen.setUint16(28, nameBytes.byteLength, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), nameBytes);
    offset += 30 + nameBytes.byteLength + data.byteLength;
  }
  const centralSize = central.reduce((n, c) => n + c.byteLength, 0);
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(8, Object.keys(files).length, true);
  eocd.setUint16(10, Object.keys(files).length, true);
  eocd.setUint32(12, centralSize, true);
  eocd.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(eocd.buffer)];
  const out = new Uint8Array(all.reduce((n, c) => n + c.byteLength, 0));
  let p = 0;
  for (const c of all) { out.set(c, p); p += c.byteLength; }
  return out.buffer as ArrayBuffer;
}

function workbookWithSheet(sheetXml: string): ArrayBuffer {
  return zipStored({
    'xl/workbook.xml':
      '<?xml version="1.0" encoding="UTF-8"?>'
      + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
      + 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + '<sheets><sheet name="Dados" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<?xml version="1.0" encoding="UTF-8"?>'
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
      + '</Relationships>',
    'xl/worksheets/sheet1.xml':
      '<?xml version="1.0" encoding="UTF-8"?>'
      + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
      + `<sheetData>${sheetXml}</sheetData></worksheet>`,
  });
}

const rowXml = (n: number, a: string, b: string) =>
  `<row r="${n}"><c r="A${n}"><v>${a}</v></c><c r="B${n}"><v>${b}</v></c></row>`;

describe('readXlsxSheet / readXlsxRows', () => {
  it('lê aba com mais de 10.000 linhas de dados (escala real de históricos)', async () => {
    const total = 10_002;
    let xml = rowXml(1, 'Matricula', 'Disciplina');
    for (let i = 1; i <= total; i++) xml += rowXml(i + 1, `0010${1000 + i}`, `DIR${i}`);
    const archive = new XlsxArchive(workbookWithSheet(xml));
    const [sheet] = await xlsxSheets(archive);
    const rows = await readXlsxRows(archive, sheet);
    expect(rows).toHaveLength(total);
    expect(rows[0]).toEqual({ Matricula: '00101001', Disciplina: 'DIR1' });
    expect(rows[total - 1]).toEqual({ Matricula: '001011002', Disciplina: `DIR${total}` });
  });

  it('aba só com o cabeçalho é leitura válida em readXlsxSheet (rows vazio)', async () => {
    const archive = new XlsxArchive(workbookWithSheet(rowXml(1, 'Matricula', 'Faltas')));
    const [sheet] = await xlsxSheets(archive);
    const data = await readXlsxSheet(archive, sheet);
    expect(data.header).toEqual(['Matricula', 'Faltas']);
    expect(data.rows).toEqual([]);
  });

  it('readXlsxRows mantém o contrato antigo: aba sem linhas de dados é recusada', async () => {
    const archive = new XlsxArchive(workbookWithSheet(rowXml(1, 'Matricula', 'Faltas')));
    const [sheet] = await xlsxSheets(archive);
    await expect(readXlsxRows(archive, sheet))
      .rejects.toThrow('Planilha vazia ou sem linhas de dados.');
  });
});
