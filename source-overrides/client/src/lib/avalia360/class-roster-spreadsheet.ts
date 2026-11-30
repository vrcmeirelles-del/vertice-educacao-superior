import {parseCsv} from './answer-entry';

export type RosterImportRow = {name: string; registration?: string};

const normalize = (value: unknown) => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '')
 .trim().replace(/\s+/g, ' ').toLowerCase();
const nameHeaders = ['nome', 'nome completo', 'aluno', 'nome do aluno', 'nome completo do aluno', 'nome do discente', 'discente', 'estudante', 'nome do estudante'];
const registrationHeaders = ['matricula', 'numero de matricula', 'numero da matricula', 'codigo de matricula', 'ra', 'registro academico'];

export const rosterNameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

export function parseClassRosterRows(rows: unknown[][]): RosterImportRow[] {
 const headerIndex = rows.findIndex(row => row.some(value => nameHeaders.includes(normalize(value))));
 if (headerIndex < 0) throw Error('Inclua uma coluna Nome ou Aluno no cabeçalho da planilha.');
 const header = rows[headerIndex].map(normalize);
 const nameIndex = header.findIndex(value => nameHeaders.includes(value));
 const registrationIndex = header.findIndex(value => registrationHeaders.includes(value));
 const result: RosterImportRow[] = [];
 const registrations = new Set<string>();
 const names = new Map<string, boolean>();
 for (let i = headerIndex + 1; i < rows.length; i++) {
  const row = rows[i];
  const name = typeof row[nameIndex] === 'string' ? row[nameIndex].trim().replace(/[ \t]+/g, ' ') : '';
  const value = row[registrationIndex];
  if (!String(row[nameIndex] ?? '').trim() && !String(value ?? '').trim()) continue;
  if (!name || name.length > 120 || /[\u0000-\u001f]/u.test(name))
   throw Error(`Linha ${i + 1}: informe o nome do aluno (até 120 caracteres).`);
  const registration = typeof value === 'string' ? value.trim() :
   typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? String(value) : '';
  if (String(value ?? '').trim() && !/^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$/.test(registration))
   throw Error(`Linha ${i + 1}: confira a matrícula. Use texto para manter zeros à esquerda.`);
  const key = registration.toLowerCase();
  const nameKey = rosterNameKey(name);
  if (key && registrations.has(key)) throw Error(`Linha ${i + 1}: matrícula repetida na planilha.`);
  if (names.has(nameKey) && (!registration || !names.get(nameKey)))
   throw Error(`Linha ${i + 1}: há alunos com o mesmo nome. Informe a matrícula de cada um.`);
  if (key) registrations.add(key);
  names.set(nameKey, Boolean(registration));
  result.push(registration ? {name, registration} : {name});
 }
 if (!result.length) throw Error('Inclua pelo menos um aluno abaixo do cabeçalho.');
 return result;
}


export async function readClassRosterFile(file: File): Promise<RosterImportRow[]> {
 if (file.size > 5 * 1024 * 1024) throw Error('Selecione uma lista de alunos de até 5 MB.');
 if (/\.csv$/i.test(file.name)) {
  const bytes = await file.arrayBuffer();
  let text: string;
  try { text = new TextDecoder('utf-8', {fatal: true}).decode(bytes); }
  catch { text = new TextDecoder('windows-1252').decode(bytes); }
  return parseClassRosterRows(parseCsv(text.trimStart()));
 }
 if (!/\.xlsx$/i.test(file.name)) throw Error('Selecione uma lista Excel (.xlsx) ou CSV.');
 const {default: readWorkbook} = await import('read-excel-file/browser');
 const sheets = await readWorkbook(file);
 const matching = sheets.filter(sheet => sheet.data.some(row => row.some(value => nameHeaders.includes(normalize(value)))));
 const preferred = matching.find(sheet => ['alunos', 'turma', 'estudantes', 'discentes'].includes(normalize(sheet.sheet)));
 const selected = preferred || matching[0];
 if (!selected) throw Error('Inclua uma coluna Nome ou Aluno em uma das abas da planilha.');
 return parseClassRosterRows(selected.data);
}
