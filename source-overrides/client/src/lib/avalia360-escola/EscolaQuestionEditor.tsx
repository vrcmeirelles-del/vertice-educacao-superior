import {QuestionImageField} from '../avalia360/QuestionImageField';
import {BLOOM_LABELS, type BloomLevel} from '../avalia360/bloom';
import {normalizeSkillPart, skillKeyOf, type EscolaPurpose, type EscolaQuestion, type EscolaQuestionKind} from './question';
import type {EscolaCatalogSkillOption} from './bncc';

const OPTION_IDS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
const labelStyle = {display: 'grid', gap: 5, fontWeight: 600, fontSize: 13} as const;
const inputStyle = {padding: '9px 11px', border: '1px solid #DCE7F4', borderRadius: 8, minWidth: 0, width: '100%', background: '#fff'} as const;

interface Props {
  question: EscolaQuestion;
  onChange: (question: EscolaQuestion) => void;
  disabled?: boolean;
  /** Habilidades do Catálogo BNCC publicado da escola (etapa/disciplina do caderno); vazio mantém o código livre. */
  catalogSkills?: EscolaCatalogSkillOption[];
}

/**
 * Editor de uma questão do caderno escolar: objetiva (alternativas, gabarito,
 * justificativa e mapa de erros por alternativa) ou discursiva (linhas,
 * padrão de resposta e rubrica em texto e em critérios), com habilidade
 * BNCC opcional e imagem privada pelo campo compartilhado do Avalia.
 */
export default function EscolaQuestionEditor({question: q, onChange, disabled = false, catalogSkills = []}: Props) {
  const patch = (part: Partial<EscolaQuestion>) => onChange({...q, ...part});
  const togglePurpose = (value: EscolaPurpose, checked: boolean) =>
    patch({purpose: checked ? [...q.purpose, value] : q.purpose.filter(p => p !== value)});
  const skill = q.skill ?? {code: '', title: ''};
  const setSkill = (part: Partial<{code: string; title: string}>) => {
    const next = {...skill, ...part};
    if (!next.code.trim() && !next.title.trim()) {
      const rest = {...q};
      delete rest.skill;
      delete rest.skillKey;
      onChange(rest);
    } else patch({skill: next, skillKey: skillKeyOf(next)});
  };
  const criteria = q.rubricCriteria ?? [];
  const criteriaTotal = Math.round(criteria.reduce((s, c) => s + (Number(c.points) || 0), 0) * 100) / 100;
  return <fieldset disabled={disabled} style={{border: '1px solid #DCE7F4', borderRadius: 12, padding: 16, margin: 0}}>
    <legend style={{fontWeight: 700, color: '#164B92'}}>Questão</legend>
    <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,170px),1fr))', gap: 12}}>
      <label style={labelStyle}>Tipo de questão
        <select style={inputStyle} value={q.kind} onChange={e => patch({kind: e.target.value as EscolaQuestionKind})}>
          <option value="objetiva">Objetiva</option>
          <option value="discursiva">Discursiva</option>
        </select>
      </label>
      <label style={labelStyle}>Dificuldade estimada
        <select style={inputStyle} value={q.estimatedDifficulty} onChange={e => patch({estimatedDifficulty: Number(e.target.value) as EscolaQuestion['estimatedDifficulty']})}>
          {[1, 2, 3, 4, 5].map(level => <option key={level} value={level}>Nível {level} · {['muito fácil', 'fácil', 'média', 'difícil', 'muito difícil'][level - 1]}</option>)}
        </select>
      </label>
      <label style={labelStyle}>Pontuação
        <input style={inputStyle} type="number" min="0.01" step="0.01" value={q.points}
          onChange={e => patch({points: Number(e.target.value)})} />
      </label>
      <label style={labelStyle}>Nível de Bloom (opcional)
        <select style={inputStyle} value={q.bloomLevel ?? ''} onChange={e => patch({bloomLevel: e.target.value ? Number(e.target.value) as BloomLevel : undefined})}>
          <option value="">Automático pelo verbo do enunciado</option>
          {([1, 2, 3, 4, 5, 6] as BloomLevel[]).map(level => <option key={level} value={level}>{level} · {BLOOM_LABELS[level]}</option>)}
        </select>
      </label>
    </div>
    <label style={{...labelStyle, marginTop: 12}}>Enunciado
      <textarea style={inputStyle} rows={5} value={q.statement} onChange={e => patch({statement: e.target.value})}
        placeholder="Escreva o enunciado completo da questão. As figuras são adicionadas no campo de imagens." />
    </label>
    {q.kind === 'objetiva' ? <>
      <fieldset style={{border: '1px solid #DCE7F4', borderRadius: 10, padding: 12, marginTop: 12}}>
        <legend style={{fontWeight: 600, fontSize: 13}}>Alternativas, gabarito e mapa de erros</legend>
        {q.options.map(option => <div key={option.id} style={{display: 'grid', gap: 6, marginBottom: 10}}>
          <label style={{display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, fontWeight: 600}}>
            <input type="radio" name={q.id + '-gabarito'} checked={q.correctOptionId === option.id}
              onChange={() => patch({correctOptionId: option.id})} />
            {option.id} — alternativa correta
          </label>
          <input style={inputStyle} type="text" value={option.text} placeholder={`Texto da alternativa ${option.id}`}
            onChange={e => patch({options: q.options.map(x => x.id === option.id ? {...x, text: e.target.value} : x)})} />
          {q.correctOptionId !== option.id && <input style={inputStyle} type="text"
            value={q.distractorNotes?.[option.id] ?? ''}
            placeholder="Mapa de erros: o que esta alternativa errada revela (opcional)"
            onChange={e => patch({distractorNotes: {...(q.distractorNotes ?? {}), [option.id]: e.target.value}})} />}
        </div>)}
        <button type="button" disabled={q.options.length <= 2}
          onClick={() => { const options = q.options.slice(0, -1); patch({options, correctOptionId: options.some(x => x.id === q.correctOptionId) ? q.correctOptionId : ''}); }}>
          Remover última alternativa
        </button>{' '}
        <button type="button" disabled={q.options.length >= 8}
          onClick={() => patch({options: [...q.options, {id: OPTION_IDS[q.options.length], text: ''}]})}>
          Adicionar alternativa
        </button>
      </fieldset>
      <label style={{...labelStyle, marginTop: 12}}>Justificativa do gabarito correto
        <textarea style={inputStyle} rows={3} value={q.answerJustification || ''}
          onChange={e => patch({answerJustification: e.target.value})}
          placeholder="Fundamente por que a alternativa selecionada está correta. Informação reservada à curadoria; não aparece no caderno do estudante." />
      </label>
    </> : <>
      <label style={{...labelStyle, marginTop: 12}}>Quantidade de linhas para resposta
        <input style={inputStyle} type="number" min={3} max={60} step={1} value={q.answerLines ?? 8}
          onChange={e => patch({answerLines: Number(e.target.value)})} />
        <span style={{fontWeight: 400, fontSize: 12}}>O caderno apresenta pautas com espaçamento 1,5.</span>
      </label>
      <label style={{...labelStyle, marginTop: 12}}>Padrão de resposta esperado
        <textarea style={inputStyle} rows={4} value={q.expectedAnswer || ''} onChange={e => patch({expectedAnswer: e.target.value})}
          placeholder="Resposta-modelo e argumentos esperados do estudante. Não substitui a rubrica." />
      </label>
      <label style={{...labelStyle, marginTop: 12}}>Rubrica de correção (texto)
        <textarea style={inputStyle} rows={3} value={q.rubric} onChange={e => patch({rubric: e.target.value})}
          placeholder="Critérios de correção em texto livre, quando não usar os critérios estruturados abaixo." />
      </label>
      <fieldset style={{border: '1px solid #DCE7F4', borderRadius: 10, padding: 12, marginTop: 12}}>
        <legend style={{fontWeight: 600, fontSize: 13}}>Critérios da rubrica (opcional)</legend>
        {criteria.map(c => <div key={c.id} style={{display: 'flex', gap: 8, marginBottom: 8, flexWrap: 'wrap'}}>
          <input style={{...inputStyle, flex: '1 1 220px'}} type="text" value={c.label} placeholder="Descrição do critério"
            onChange={e => patch({rubricCriteria: criteria.map(x => x.id === c.id ? {...x, label: e.target.value} : x)})} />
          <input style={{...inputStyle, width: 110}} type="number" min="0.01" step="0.01" value={c.points}
            onChange={e => patch({rubricCriteria: criteria.map(x => x.id === c.id ? {...x, points: Number(e.target.value)} : x)})} />
          <button type="button" onClick={() => patch({rubricCriteria: criteria.filter(x => x.id !== c.id)})}>Remover</button>
        </div>)}
        <button type="button" onClick={() => patch({rubricCriteria: [...criteria, {id: crypto.randomUUID(), label: '', points: 0}]})}>
          Adicionar critério
        </button>
        {criteria.length > 0 && <p style={{fontSize: 12, margin: '8px 0 0', color: Math.abs(criteriaTotal - q.points) > 0.001 ? '#982F2F' : '#1C6B3A'}}>
          Soma dos critérios: {String(criteriaTotal).replace('.', ',')} de {String(q.points).replace('.', ',')} ponto(s) da questão.
        </p>}
      </fieldset>
    </>}
    <fieldset style={{border: '1px solid #DCE7F4', borderRadius: 10, padding: 12, marginTop: 12}}>
      <legend style={{fontWeight: 600, fontSize: 13}}>Habilidade BNCC (opcional)</legend>
      {catalogSkills.length > 0 && <label style={{...labelStyle, marginBottom: 10}}>Escolher do Catálogo BNCC da escola
        <select style={inputStyle} value="" onChange={e => {
          const picked = catalogSkills.find(s => s.code === e.target.value);
          if (picked) setSkill({code: picked.code, title: picked.title});
        }}>
          <option value="">Selecione uma habilidade do catálogo…</option>
          {catalogSkills.map(s => <option key={s.code} value={s.code}>{s.code} — {s.title}</option>)}
        </select>
      </label>}
      <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,170px),1fr))', gap: 12}}>
        <label style={labelStyle}>Código
          <input style={inputStyle} type="text" value={skill.code} placeholder="Ex.: EF05MA01"
            onChange={e => setSkill({code: e.target.value})} />
        </label>
        <label style={labelStyle}>Título
          <input style={inputStyle} type="text" value={skill.title} placeholder="Título da habilidade na BNCC"
            onChange={e => setSkill({title: e.target.value})} />
        </label>
      </div>
      {normalizeSkillPart(skill.code) && normalizeSkillPart(skill.title)
        ? <p style={{fontSize: 12, margin: '8px 0 0'}}>Chave da habilidade: <code>{skillKeyOf(skill)}</code></p>
        : <p style={{fontSize: 12, margin: '8px 0 0', color: '#64748b'}}>Preencha código e título juntos, ou deixe os dois em branco: questão sem habilidade continua utilizável.{catalogSkills.length > 0 ? ' Preferir a escolha pelo catálogo mantém o código governado pela escola.' : ''}</p>}
    </fieldset>
    <fieldset style={{border: '1px solid #DCE7F4', borderRadius: 10, padding: 12, marginTop: 12}}>
      <legend style={{fontWeight: 600, fontSize: 13}}>Finalidade pedagógica da questão</legend>
      {(['diagnostica', 'formativa', 'somativa'] as EscolaPurpose[]).map(p => <label key={p} style={{marginRight: 14, fontSize: 13}}>
        <input type="checkbox" checked={q.purpose.includes(p)} onChange={e => togglePurpose(p, e.target.checked)} />{' '}
        {p === 'diagnostica' ? 'Diagnóstica' : p === 'formativa' ? 'Formativa' : 'Somativa'}
      </label>)}
    </fieldset>
    <div style={{marginTop: 12}}>
      <QuestionImageField questionId={q.id} value={q.images}
        onChange={images => patch({images})} disabled={disabled} />
    </div>
  </fieldset>;
}
