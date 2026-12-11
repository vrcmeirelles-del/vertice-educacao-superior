import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditar, exemplo, validarEntrada } from '../../source-overrides/client/src/components/area/auditoria-curricular.ts';
const status=(x=exemplo)=>auditar(x).linhas.map(r=>r.situacao);
test('demonstração distingue cumprida, pendente, em curso e futura; ignora eletiva',()=>assert.deepEqual(status(),['Cumprida','Pendente','Em curso','Futura']));
test('aprovação futura não altera fechamento anterior',()=>assert.deepEqual(status({...exemplo,historico:[...exemplo.historico,{codigo:'DEMO02',semestre:'2027/1',estado:'aprovada'}]}),status()));
test('dados incompletos ou código não mapeado não geram aviso',()=>{
 assert.equal(status({...exemplo,historicoCompleto:false})[1],'Conferir');
 assert.equal(status({...exemplo,historico:[...exemplo.historico,{codigo:'FORA',semestre:'2026/1',estado:'aprovada'}]})[1],'Conferir');
});
test('rejeita duplicação de código e lançamento não reconhecido',()=>{
 assert.throws(()=>validarEntrada({...exemplo,matriz:[...exemplo.matriz,{...exemplo.matriz[0],codigo:' demo01 '}]}),/repetido/);
 assert.throws(()=>validarEntrada({...exemplo,historico:[{codigo:'DEMO01',semestre:'2026/1',estado:'equivalência pendente'}]}),/inválida/);
});
test('disciplina sem registro só é pendência em histórico declarado completo',()=>{
 const historico=exemplo.historico.filter(h=>h.codigo!=='DEMO02');
 assert.equal(status({...exemplo,historico})[1],'Pendente');
 assert.equal(status({...exemplo,historico,historicoCompleto:false})[1],'Conferir');
});
