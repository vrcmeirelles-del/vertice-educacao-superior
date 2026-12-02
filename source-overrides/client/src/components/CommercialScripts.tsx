import { useState } from 'react';
import { demoTracks, type DemoTrack } from '@/lib/commercial-demo';
import { etapasRoteiro, preencherRoteiro, roteirosComerciais, roteirosSugeridos, type EtapaRoteiro, type Roteiro } from '@/lib/commercial-scripts';

type Contato = { name?: string | null; institution?: string | null } | null | undefined;

// Um roteiro com o texto já preenchido e o botão de copiar. Nada é enviado: a pessoa revisa os [colchetes] e envia pelo próprio canal.
function RoteiroItem({ r, contato }: { r: Roteiro; contato?: Contato }) {
  const [aviso, setAviso] = useState('');
  const texto = preencherRoteiro(r.texto, contato);
  return (
    <li className="commercial-script">
      <p><strong>{r.titulo}</strong> · <span>{etapasRoteiro[r.etapa]}</span></p>
      <p><em>Quando usar:</em> {r.quando}</p>
      <blockquote style={{ whiteSpace: 'pre-line', margin: '6px 0', paddingLeft: 10, borderLeft: '3px solid #cbd5e1' }}>{texto}</blockquote>
      {r.evitar && <p><strong>Evite:</strong> {r.evitar}</p>}
      <button type="button" className="repo-secondary" onClick={async () => {
        try { await navigator.clipboard.writeText(texto); setAviso('Texto copiado. Complete os [colchetes] com dados verificados antes de enviar.'); }
        catch { setAviso('Selecione e copie o texto acima.'); }
      }}>Copiar roteiro</button>
      {aviso && <span role="status" style={{ marginLeft: 8 }}>{aviso}</span>}
    </li>
  );
}

// Roteiros sugeridos para um contato da demonstração, pela frente escolhida e pela situação do atendimento.
export function RoteirosSugeridos({ track, situacao, contato }: { track?: DemoTrack; situacao?: string | null; contato?: Contato }) {
  const lista = roteirosSugeridos(track, situacao);
  if (!lista.length) return null;
  return (
    <details>
      <summary>Roteiros sugeridos ({lista.length})</summary>
      <p>Sugestões para {track ? demoTracks[track]?.label : 'a frente a definir'} na situação "{situacao === 'em_contato' ? 'Em contato' : situacao === 'concluido' ? 'Concluído' : 'Novo'}". Revise antes de enviar; nada é enviado pelo sistema.</p>
      <ul style={{ listStyle: 'none', padding: 0 }}>{lista.map((r) => <RoteiroItem key={r.id} r={r} contato={contato} />)}</ul>
    </details>
  );
}

// Biblioteca completa, com filtro por etapa e por frente.
export function BibliotecaRoteiros() {
  const [etapa, setEtapa] = useState<EtapaRoteiro | ''>('');
  const [frente, setFrente] = useState<DemoTrack | ''>('');
  const lista = roteirosComerciais.filter((r) => (!etapa || r.etapa === etapa) && (!frente || r.frentes.includes('todas') || r.frentes.includes(frente)));
  return (
    <details>
      <summary>Biblioteca de roteiros comerciais ({roteirosComerciais.length})</summary>
      <p>Abordagens, follow-ups, objeções, proposta e pós-venda para a venda da Vértice. Cada abordagem cita um fato público verificável e nenhuma promete conceito, nota ou resultado. Material completo: docs/comercial/ABORDAGENS-B2B-VERTICE.md.</p>
      <div className="demo-leads-controls">
        <label>Etapa <select value={etapa} onChange={(e) => setEtapa(e.target.value as EtapaRoteiro | '')}><option value="">Todas</option>
          {(Object.keys(etapasRoteiro) as EtapaRoteiro[]).map((k) => <option key={k} value={k}>{etapasRoteiro[k]}</option>)}</select></label>
        <label>Frente <select value={frente} onChange={(e) => setFrente(e.target.value as DemoTrack | '')}><option value="">Todas</option>
          {(Object.keys(demoTracks) as DemoTrack[]).map((k) => <option key={k} value={k}>{demoTracks[k].label}</option>)}</select></label>
      </div>
      <ul style={{ listStyle: 'none', padding: 0 }}>{lista.map((r) => <RoteiroItem key={r.id} r={r} />)}</ul>
    </details>
  );
}
