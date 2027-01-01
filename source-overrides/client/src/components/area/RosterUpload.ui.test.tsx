import {beforeEach,afterEach,it,expect,vi} from 'vitest';
import {act} from 'react';
import {createRoot,type Root} from 'react-dom/client';

// CPFs sintéticos de exemplo (dígitos verificadores válidos), sem titular real.
const CPF1='111.444.777-35',CPF2='529.982.247-25';
const INST='11111111-1111-4111-8111-111111111111';
const COURSE='22222222-2222-4222-8222-222222222222';
const IMPORT='33333333-3333-4333-8333-333333333333';

const mocks=vi.hoisted(()=>({invoke:vi.fn(),calls:[] as {fn:string;body:Record<string,any>}[]}));
const chain=(singleData?:unknown)=>{
  const self:any={
    select:()=>self,eq:()=>self,order:()=>self,limit:()=>self,
    insert:()=>self,update:()=>self,delete:()=>self,
    single:()=>Promise.resolve({data:singleData??null,error:null}),
    then:(onF:any,onR:any)=>Promise.resolve({data:[],error:null}).then(onF,onR),
  };
  return self;
};
vi.mock('@/lib/supabase',()=>({supabase:{
  auth:{getUser:()=>Promise.resolve({data:{user:{id:'user-1'}}})},
  from:(table:string)=>chain(table==='vertice_roster_imports'?{id:IMPORT}:undefined),
  functions:{invoke:(fn:string,opts:{body:Record<string,any>})=>{
    mocks.calls.push({fn,body:opts.body});
    return mocks.invoke(fn,opts);
  }},
}}));
vi.mock('@/components/ContextHelp',()=>({
  ContextHelp:()=>null,
  HelpLabel:({children}:{children:unknown})=><label>{children as never}</label>,
}));
import RosterUpload from './RosterUpload';

let host:HTMLDivElement,root:Root;
const courses=[{id:COURSE,name:'Direito'}] as never[];
const flush=async(ms=60)=>{await act(async()=>{await new Promise(r=>setTimeout(r,ms));});};
const until=async(cond:()=>boolean,tries=40)=>{for(let i=0;i<tries&&!cond();i++)await flush();expect(cond()).toBe(true);};

const HEADER='Matrícula*,Nome completo*,Curso*,Grade do aluno,Período atual,Status (Matriculado/Trancado/Cancelado/Formado)*,Ano/semestre de ingresso,Forma de ingresso,CPF,E-mail,Telefone';
const csv=(rows:string[])=>[HEADER,...rows].join('\n');
const row=(mat:string,nome:string,cpf:string)=>`${mat},${nome},DIREITO,01,3,Matriculado,2025/1,Vestibular,${cpf},aluno@example.com,63999990001`;
const CSV2=csv([row('2026001','ALUNA SINTETICA UM',CPF1),row('2026002','ALUNO SINTETICO DOIS',CPF2)]);

const render=async(role='gestor')=>act(async()=>root.render(
  <RosterUpload institutionId={INST} courses={courses} role={role as never}/>));
const loadFile=async(text:string,name='alunos.csv')=>{
  const input=host.querySelector('input[type=file]') as HTMLInputElement;
  const file=new File([text],name,{type:'text/csv'});
  Object.defineProperty(input,'files',{configurable:true,value:[file]});
  await act(async()=>{input.dispatchEvent(new Event('change',{bubbles:true}));});
  await until(()=>host.textContent?.includes('registros')??false);
};
const importButton=()=>[...host.querySelectorAll('button')].find(b=>b.textContent?.startsWith('Importar'));
const clickImport=async()=>{
  const btn=importButton();expect(btn).toBeTruthy();
  await act(async()=>{(btn as HTMLButtonElement).click();});
  await until(()=>host.textContent?.includes('Importação concluída')??false);
};

beforeEach(()=>{
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT=true;
  mocks.calls.length=0;
  mocks.invoke.mockReset().mockImplementation(async(_fn:string,opts:{body:Record<string,any>})=>{
    const body=opts.body;
    if(body.operation==='batch_link')return{data:{total:body.students.length,matched:body.students.length,linked:body.students.length,skipped:0},error:null};
    if(body.operation==='import_roster')return{data:{ok:true,accepted:body.rows.length,rawCpfStored:false},error:null};
    return{data:{},error:null};
  });
  host=document.createElement('div');document.body.append(host);root=createRoot(host);
});
afterEach(async()=>{await act(async()=>root.unmount());host.remove();});

it('lê a planilha no modelo IES (cabeçalhos com *), mostra matrícula e CPF mascarado',async()=>{
  await render();await loadFile(CSV2);
  expect(host.textContent).toContain('2 registros');
  expect(host.textContent).toContain('2 com matrícula');
  expect(host.textContent).toContain('2026001');
  expect(host.textContent).toContain('111.***.**77-35');
  expect(host.textContent).not.toContain('11144477735');
  expect(host.textContent).not.toContain(CPF1);
  expect(importButton()?.disabled).toBe(false);
});

it('com a conferência marcada, importa vínculos e registra as matrículas de aprendizagem em lotes de 100',async()=>{
  await render();await loadFile(CSV2);
  const box=host.querySelector('.roster-attest input[type=checkbox]') as HTMLInputElement;
  await act(async()=>{box.click();});
  await clickImport();
  const ops=mocks.calls.map(c=>c.body.operation);
  expect(ops).toEqual(['batch_link','import_roster']);
  const roster=mocks.calls[1].body;
  expect(roster.sourceAttested).toBe(true);
  expect(roster.institutionId).toBe(INST);
  expect(roster.rows).toHaveLength(2);
  expect(roster.rows[0]).toEqual({cpf:CPF1,courseId:COURSE,enrollmentRef:'2026001',sourceLabel:'Planilha alunos.csv'});
  expect(roster.rows[1].enrollmentRef).toBe('2026002');
  expect(host.textContent).toContain('Matrículas de aprendizagem registradas para o Sapiens: 2');
});

it('sem a conferência, vincula mas NÃO registra as matrículas de aprendizagem e avisa a consequência',async()=>{
  await render();await loadFile(CSV2);
  await clickImport();
  expect(mocks.calls.map(c=>c.body.operation)).toEqual(['batch_link']);
  expect(host.textContent).toContain('NÃO foram registradas');
  expect(host.textContent).toContain('Sinais dos alunos seguirá sem a lista nominal');
});

// Gera um CPF sintético com dígitos verificadores válidos a partir de uma base.
const cpfValido=(base:number)=>{
  const d=String(base).padStart(9,'0').split('').map(Number);
  const dv=(arr:number[])=>{let s=0;for(let i=0;i<arr.length;i++)s+=arr[i]*(arr.length+1-i);const r=(s*10)%11;return r===10?0:r;};
  const d1=dv(d);const d2=dv([...d,d1]);
  return [...d,d1,d2].join('');
};

it('reparte 205 alunos em lotes de 200 (vínculo) e de 100 (aprendizagem)',async()=>{
  const rows=Array.from({length:205},(_,i)=>row(String(2026001+i),'ALUNO SINTETICO '+(i+1),cpfValido(100000001+i)));
  await render();await loadFile(csv(rows),'lote.csv');
  const box=host.querySelector('.roster-attest input[type=checkbox]') as HTMLInputElement;
  await act(async()=>{box.click();});
  await clickImport();
  const links=mocks.calls.filter(c=>c.body.operation==='batch_link');
  const rosters=mocks.calls.filter(c=>c.body.operation==='import_roster');
  expect(links.map(c=>c.body.students.length)).toEqual([200,5]);
  expect(rosters.map(c=>c.body.rows.length)).toEqual([100,100,5]);
  expect(host.textContent).toContain('Matrículas de aprendizagem registradas para o Sapiens: 205');
});

it('aluno sem matrícula entra no vínculo, fica fora do registro de aprendizagem e é contado',async()=>{
  const semMatricula=',ALUNO SINTETICO TRES,DIREITO,01,3,Matriculado,2025/1,Vestibular,'+CPF2+',tres@example.com,63999990003';
  await render();await loadFile(csv([row('2026001','ALUNA SINTETICA UM',CPF1),semMatricula]));
  expect(host.textContent).toContain('1 com matrícula');
  const box=host.querySelector('.roster-attest input[type=checkbox]') as HTMLInputElement;
  await act(async()=>{box.click();});
  await clickImport();
  const roster=mocks.calls.find(c=>c.body.operation==='import_roster');
  expect(roster?.body.rows).toHaveLength(1);
  expect(host.textContent).toContain('1 aluno(s) sem matrícula na planilha ficaram fora desse registro');
});

it('papel fora da gestão não vê a importação',async()=>{
  await render('coordenador');
  expect(host.textContent).toBe('');
  expect(mocks.calls).toHaveLength(0);
});

it('CPF com dígito verificador inválido é separado como pendência da fonte e não bloqueia os demais',async()=>{
  const invalido=row('2026009','ALUNO SINTETICO CPF RUIM','111.444.777-36');
  await render();await loadFile(csv([row('2026001','ALUNA SINTETICA UM',CPF1),invalido,row('2026002','ALUNO SINTETICO DOIS',CPF2)]));
  const box=host.querySelector('.roster-attest input[type=checkbox]') as HTMLInputElement;
  await act(async()=>{box.click();});
  await clickImport();
  const rosters=mocks.calls.filter(c=>c.body.operation==='import_roster');
  expect(rosters).toHaveLength(1);
  expect(rosters[0].body.rows.map((r:{enrollmentRef:string})=>r.enrollmentRef)).toEqual(['2026001','2026002']);
  expect(host.textContent).toContain('Matrículas de aprendizagem registradas para o Sapiens: 2');
  expect(host.textContent).toContain('1 aluno(s) com CPF inválido');
  expect(host.textContent).toContain('Pendências da fonte');
  expect(host.textContent).toContain('2026009');
});

it('falha no registro de um curso não interrompe o registro dos cursos seguintes',async()=>{
  const COURSE_B='44444444-4444-4444-8444-444444444444';
  const cursos=[{id:COURSE,name:'Direito'},{id:COURSE_B,name:'Medicina'}] as never[];
  const rowCur=(mat:string,nome:string,cpf:string,curso:string)=>`${mat},${nome},${curso},01,3,Matriculado,2025/1,Vestibular,${cpf},aluno@example.com,63999990001`;
  const text=csv([
    rowCur('2026001','ALUNA SINTETICA UM',CPF1,'DIREITO'),
    rowCur('2026002','ALUNO SINTETICO DOIS',CPF2,'DIREITO'),
    rowCur('2026003','ALUNO SINTETICO TRES',cpfValido(100000777),'DIREITO'),
    rowCur('2027001','ALUNA SINTETICA MED UM',cpfValido(100000888),'MEDICINA'),
    rowCur('2027002','ALUNO SINTETICO MED DOIS',cpfValido(100000999),'MEDICINA'),
  ]);
  mocks.invoke.mockImplementation(async(_fn:string,opts:{body:Record<string,any>})=>{
    const body=opts.body;
    if(body.operation==='batch_link')return{data:{total:body.students.length,matched:body.students.length,linked:body.students.length,skipped:0},error:null};
    if(body.operation==='import_roster'){
      if(body.rows[0].courseId===COURSE)return{data:null,error:{message:'Edge Function returned a non-2xx status code'}};
      return{data:{ok:true,accepted:body.rows.length,rawCpfStored:false},error:null};
    }
    return{data:{},error:null};
  });
  await act(async()=>root.render(<RosterUpload institutionId={INST} courses={cursos} role={'gestor' as never}/>));
  await loadFile(text);
  const box=host.querySelector('.roster-attest input[type=checkbox]') as HTMLInputElement;
  await act(async()=>{box.click();});
  await clickImport();
  const rosters=mocks.calls.filter(c=>c.body.operation==='import_roster');
  expect(rosters.map(c=>c.body.rows[0].courseId)).toEqual([COURSE,COURSE_B]);
  expect(host.textContent).toContain('Matrículas de aprendizagem registradas para o Sapiens: 2');
  expect(host.textContent).toContain('Falha no registro de aprendizagem em 1 curso(s)');
  expect(host.textContent).toContain('DIREITO');
});
