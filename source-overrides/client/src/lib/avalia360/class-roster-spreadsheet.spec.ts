import {describe,expect,it} from 'vitest';
import {parseClassRosterRows,readClassRosterFile} from './class-roster-spreadsheet';
import {buildXlsx} from './xlsx';

describe('lista para cadernos individuais',()=>{
 it('importa nomes de uma aba de alunos, preservando acentos e zeros à esquerda',async()=>{
  const workbook=buildXlsx([
   {name:'Orientações',rows:[['Preencha a aba Alunos']]},
   {name:'Alunos',rows:[['Turma A'],['Nome do aluno','RA'],['Érica Lima','0007'],['João Rocha','']]},
  ]);
  const file=new File([workbook as BlobPart],'turma.xlsx');
  expect(await readClassRosterFile(file)).toEqual([
   {name:'Érica Lima',registration:'0007'},{name:'João Rocha'},
  ]);
 });

 it('importa CSV UTF-8 com BOM e ponto e vírgula',async()=>{
  const file=new File(['\ufeffAluno;Matrícula\r\n"João Rocha";0009\r\n"Ana Lima";\r\n'],'turma.csv');
  expect(await readClassRosterFile(file)).toEqual([
   {name:'João Rocha',registration:'0009'}, {name:'Ana Lima'},
  ]);
 });

 it('exige matrículas distintas quando há homônimos',()=>{
  expect(()=>parseClassRosterRows([['Nome'],['Ana Lima'],['ANA LIMA']])).toThrow(/Linha 3.*mesmo nome/);
  expect(parseClassRosterRows([['Nome','Matrícula'],['Ana Lima','001'],['Ana Lima','002']])).toHaveLength(2);
  expect(()=>parseClassRosterRows([['Nome','Matrícula'],['Ana Lima','001'],['Maria Melo','001']])).toThrow(/Linha 3.*repetida/);
 });
});
