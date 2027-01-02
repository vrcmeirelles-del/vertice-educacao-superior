import { ContextHelp } from '@/components/ContextHelp';
import { HelpLabel } from '@/components/ContextHelp';
// Aquisicoes360.tsx — Módulo de Gestão de Aquisições
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import "./aquisicoes360.css";

type View = 'fornecedores' | 'requisicoes' | 'cotacoes' | 'ordens';

interface Supplier { id: string; name: string; cnpj: string; contact_name: string; contact_email: string; category: string; status: string; rating: number; }
interface PurchaseRequest { id: string; request_number: string; requester_name: string; department: string; description: string; category: string; quantity: number; unit: string; estimated_total: number; justification: string; urgency: string; status: string; approved_by: string; created_at: string; }
interface Quotation { id: string; request_id: string; supplier_id: string | null; supplier_name: string; unit_price: number; total_price: number; delivery_days: number; payment_conditions: string; is_winner: boolean; quoted_at: string; }
interface PurchaseOrder { id: string; request_id: string | null; quotation_id: string | null; order_number: string; description: string; quantity: number; unit_price: number; total_price: number; status: string; expected_delivery: string; received_at: string; payment_status: string; issued_at: string; }

const STATUS_COLORS: Record<string, string> = {
  pendente: '#f59e0b', em_cotacao: '#3b82f6', aprovada: '#22c55e', reprovada: '#ef4444',
  em_compra: '#8b5cf6', entregue: '#10b981', cancelada: '#6b7280',
  emitida: '#3b82f6', enviada: '#f59e0b', confirmada: '#8b5cf6', em_transito: '#06b6d4',
  recebida: '#22c55e', paga: '#10b981', pago: '#10b981', parcial: '#f59e0b', alta: '#ea580c', emergencial: '#ef4444',
  ativo: '#22c55e', inativo: '#6b7280', bloqueado: '#ef4444',
};

const STATUS_LABELS: Record<string, string> = {
  pendente: 'Pendente', em_cotacao: 'Em Cotação', aprovada: 'Aprovada', reprovada: 'Reprovada',
  em_compra: 'Em Compra', entregue: 'Entregue', cancelada: 'Cancelada',
  emitida: 'Emitida', enviada: 'Enviada', confirmada: 'Confirmada', em_transito: 'Em Trânsito',
  recebida: 'Recebida', paga: 'Paga',
  ativo: 'Ativo', inativo: 'Inativo', bloqueado: 'Bloqueado',
  baixa: 'Baixa', normal: 'Normal', alta: 'Alta', emergencial: 'Emergencial',
  pago: 'Pago', parcial: 'Parcial',
};
const REQUEST_STATUS = ['pendente', 'em_cotacao', 'aprovada', 'reprovada', 'em_compra', 'entregue', 'cancelada'];
const ORDER_STATUS = ['emitida', 'enviada', 'confirmada', 'em_transito', 'recebida', 'paga', 'cancelada'];
const PAYMENT_STATUS = ['pendente', 'parcial', 'pago'];
const hoje = () => new Date().toLocaleDateString('sv-SE');
const numero = (prefixo: string) => `${prefixo}-${Date.now().toString(36).toUpperCase()}`;

function Badge({ status }: { status: string }) {
  return <span className="aq-badge" style={{ background: (STATUS_COLORS[status] || '#888') + '18', color: STATUS_COLORS[status] || '#888' }}>
    {STATUS_LABELS[status] || status}
  </span>;
}

function fmtBRL(v: number | null) {
  if (v == null) return '—';
  return 'R$ ' + v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function fmtDate(d: string | null) {
  if (!d) return '—';
  // Datas sem hora não têm fuso; o meio-dia evita exibir o dia anterior.
  return new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString('pt-BR');
}

export default function Aquisicoes360({ institutionId, role }: { institutionId: string; role: string }) {
  const [view, setView] = useState<View>('requisicoes');
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [requests, setRequests] = useState<PurchaseRequest[]>([]);
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [loading, setLoading] = useState(true);

  // Forms
  const [showForm, setShowForm] = useState(false);
  const [formData, setFormData] = useState<any>({});
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const [s, r, q, o] = await Promise.all([
      supabase.from('vertice_suppliers').select('*').eq('institution_id', institutionId).order('name'),
      supabase.from('vertice_purchase_requests').select('*').eq('institution_id', institutionId).order('created_at', { ascending: false }),
      supabase.from('vertice_quotations').select('*').eq('institution_id', institutionId).order('quoted_at', { ascending: false }),
      supabase.from('vertice_purchase_orders').select('*').eq('institution_id', institutionId).order('issued_at', { ascending: false }),
    ]);
    const falha = s.error || r.error || q.error || o.error;
    if (falha) setErro('Não foi possível carregar todos os dados: ' + falha.message);
    setSuppliers((s.data || []) as Supplier[]);
    setRequests((r.data || []) as PurchaseRequest[]);
    setQuotations((q.data || []) as Quotation[]);
    setOrders((o.data || []) as PurchaseOrder[]);
    setLoading(false);
  }, [institutionId]);

  useEffect(() => { load(); }, [load]);

  const canEdit = role === 'master' || role === 'gestor';

  // KPIs
  const pendentes = requests.filter(r => r.status === 'pendente').length;
  const emAndamento = requests.filter(r => ['em_cotacao', 'aprovada', 'em_compra'].includes(r.status)).length;
  const totalOrdens = orders.reduce((s, o) => s + (o.total_price || 0), 0);
  const entregues = orders.filter(o => o.status === 'recebida' || o.status === 'paga').length;

  function abrir(dados: any) { setErro(''); setFormData(dados); setShowForm(true); }

  /** Executa a gravação, mostra a falha na tela e só fecha o formulário quando o banco confirma. */
  async function gravar(acao: () => Promise<void>) {
    setErro(''); setSalvando(true);
    try { await acao(); setShowForm(false); setFormData({}); await load(); }
    catch (e) { setErro('Não foi possível salvar: ' + ((e as { message?: string })?.message || 'tente novamente.')); await load(); }
    finally { setSalvando(false); }
  }

  /** Atualiza um registro e confirma que o banco alterou a linha. */
  async function atualizar(tabela: string, id: string, campos: Record<string, unknown>) {
    const { data, error } = await supabase.from(tabela).update(campos).eq('id', id).select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('registro não atualizado (verifique sua permissão).');
  }

  function saveSupplier() {
    const f = formData;
    if (!f.name?.trim()) { setErro('Informe o nome ou a razão social do fornecedor.'); return; }
    const campos = {
      name: f.name.trim(), cnpj: f.cnpj || null, contact_name: f.contact_name || null, contact_email: f.contact_email || null,
      contact_phone: f.contact_phone || null, category: f.category || null, status: f.status || 'ativo',
    };
    return gravar(async () => {
      if (f.id) return atualizar('vertice_suppliers', f.id, campos);
      const { error } = await supabase.from('vertice_suppliers').insert({ ...campos, institution_id: institutionId });
      if (error) throw error;
    });
  }

  function saveRequest() {
    const f = formData;
    const falta = [['requester_name', 'solicitante'], ['department', 'setor'], ['description', 'descrição'], ['justification', 'justificativa']]
      .filter(([k]) => !f[k]?.trim()).map(([, nome]) => nome);
    if (!(f.quantity > 0)) falta.push('quantidade');
    if (falta.length) { setErro('Preencha: ' + falta.join(', ') + '.'); return; }
    const campos = {
      requester_name: f.requester_name.trim(), department: f.department.trim(), description: f.description.trim(),
      justification: f.justification.trim(), category: f.category || null, quantity: f.quantity, unit: f.unit || 'un',
      estimated_unit_price: f.estimated_unit_price ?? null, estimated_total: f.quantity * (f.estimated_unit_price || 0),
      urgency: f.urgency || 'normal', status: f.status || 'pendente',
    };
    return gravar(async () => {
      if (f.id) return atualizar('vertice_purchase_requests', f.id, campos);
      const { error } = await supabase.from('vertice_purchase_requests').insert({ ...campos, institution_id: institutionId, request_number: numero('REQ') });
      if (error) throw error;
    });
  }

  function saveQuotation() {
    const f = formData;
    const pedido = requests.find(r => r.id === f.request_id);
    const fornecedor = suppliers.find(s => s.id === f.supplier_id);
    if (!pedido || !fornecedor || !(f.unit_price > 0)) { setErro('Selecione a requisição e o fornecedor e informe o preço unitário.'); return; }
    return gravar(async () => {
      const { error } = await supabase.from('vertice_quotations').insert({
        institution_id: institutionId, request_id: pedido.id, supplier_id: fornecedor.id, supplier_name: fornecedor.name,
        unit_price: f.unit_price, total_price: f.unit_price * pedido.quantity, delivery_days: f.delivery_days || null,
        payment_conditions: f.payment_conditions || null, is_winner: false, quoted_at: hoje(),
      });
      if (error) throw error;
      if (pedido.status === 'pendente') await atualizar('vertice_purchase_requests', pedido.id, { status: 'em_cotacao' });
    });
  }

  const ordemDo = (requestId: string) => orders.find(o => o.request_id === requestId && o.status !== 'cancelada');

  function escolherVencedora(q: Quotation) {
    return gravar(async () => {
      for (const outra of quotations.filter(x => x.request_id === q.request_id && x.is_winner && x.id !== q.id)) {
        await atualizar('vertice_quotations', outra.id, { is_winner: false });
      }
      await atualizar('vertice_quotations', q.id, { is_winner: true });
      await atualizar('vertice_purchase_requests', q.request_id, { status: 'aprovada', approved_at: new Date().toISOString() });
    });
  }

  function emitirOrdem(q: Quotation) {
    const pedido = requests.find(r => r.id === q.request_id);
    if (!pedido || ordemDo(pedido.id)) return;
    const entrega = new Date(); entrega.setDate(entrega.getDate() + (q.delivery_days || 0));
    return gravar(async () => {
      const { error } = await supabase.from('vertice_purchase_orders').insert({
        institution_id: institutionId, request_id: pedido.id, quotation_id: q.id, supplier_id: q.supplier_id,
        order_number: numero('OC'), description: pedido.description, quantity: pedido.quantity,
        unit_price: q.unit_price, total_price: q.total_price, status: 'emitida', payment_status: 'pendente',
        issued_at: hoje(), expected_delivery: q.delivery_days ? entrega.toLocaleDateString('sv-SE') : null,
      });
      if (error) throw error;
      await atualizar('vertice_purchase_requests', pedido.id, { status: 'em_compra' });
      setView('ordens');
    });
  }

  function mudarOrdem(o: PurchaseOrder, campos: { status?: string; payment_status?: string }) {
    return gravar(async () => {
      const recebida = campos.status === 'recebida' && !o.received_at;
      await atualizar('vertice_purchase_orders', o.id, recebida ? { ...campos, received_at: hoje() } : campos);
      if (campos.status === 'recebida' && o.request_id) await atualizar('vertice_purchase_requests', o.request_id, { status: 'entregue' });
    });
  }

  return (
    <div className="aq-container">
      <div className="aq-header">
        <div>
          <h2>Aquisições 360°<ContextHelp title="Aquisições 360°" /></h2>
          <p>Gestão de compras, fornecedores, cotações e ordens de compra</p>
        </div>
      </div>

      <div className="aq-kpis">
        <div className="aq-kpi"><strong>{suppliers.length}</strong><span>Fornecedores</span></div>
        <div className="aq-kpi warn"><strong>{pendentes}</strong><span>Requisições pendentes</span></div>
        <div className="aq-kpi info"><strong>{emAndamento}</strong><span>Em andamento</span></div>
        <div className="aq-kpi"><strong>{orders.length}</strong><span>Ordens emitidas</span></div>
        <div className="aq-kpi success"><strong>{entregues}</strong><span>Entregues</span></div>
        <div className="aq-kpi"><strong>{fmtBRL(totalOrdens)}</strong><span>Total em ordens</span></div>
      </div>

      <div className="aq-tabs">
        {(['requisicoes', 'fornecedores', 'cotacoes', 'ordens'] as View[]).map(v => (
          <button key={v} className={view === v ? 'active' : ''} onClick={() => { setView(v); setShowForm(false); setErro(''); }}>
            {v === 'requisicoes' ? `Requisições (${requests.length})` :
             v === 'fornecedores' ? `Fornecedores (${suppliers.length})` :
             v === 'cotacoes' ? `Cotações (${quotations.length})` :
             `Ordens de Compra (${orders.length})`}
          </button>
        ))}
      </div>

      {erro && <p className="aq-error" role="alert">{erro}</p>}
      {loading ? <p className="aq-loading">Carregando dados...</p> : (
        <>
          {/* REQUISIÇÕES */}
          {view === 'requisicoes' && (
            <div className="aq-section">
              {canEdit && <button className="aq-add-btn" onClick={() => abrir({ urgency: 'normal', status: 'pendente', unit: 'un' })}>+ Nova requisição</button>}
              {showForm && (
                <div className="aq-form">
                  <h3>{formData.id ? 'Editar' : 'Nova'} Requisição</h3>
                  <div className="aq-form-grid">
                    <HelpLabel>Solicitante<input value={formData.requester_name || ''} onChange={e => setFormData({ ...formData, requester_name: e.target.value })} /></HelpLabel>
                    <HelpLabel>Setor<input value={formData.department || ''} onChange={e => setFormData({ ...formData, department: e.target.value })} /></HelpLabel>
                    <HelpLabel>Descrição<input value={formData.description || ''} onChange={e => setFormData({ ...formData, description: e.target.value })} /></HelpLabel>
                    <HelpLabel>Categoria<input value={formData.category || ''} onChange={e => setFormData({ ...formData, category: e.target.value })} placeholder="Ex: material_didatico, TI" /></HelpLabel>
                    <HelpLabel>Qtd<input type="number" value={formData.quantity || ''} onChange={e => setFormData({ ...formData, quantity: +e.target.value })} /></HelpLabel>
                    <HelpLabel>Unidade<input value={formData.unit || 'un'} onChange={e => setFormData({ ...formData, unit: e.target.value })} /></HelpLabel>
                    <HelpLabel>Preço unitário estimado<input type="number" step="0.01" value={formData.estimated_unit_price || ''} onChange={e => setFormData({ ...formData, estimated_unit_price: +e.target.value })} /></HelpLabel>
                    <HelpLabel>Urgência
                      <select value={formData.urgency || 'normal'} onChange={e => setFormData({ ...formData, urgency: e.target.value })}>
                        <option value="baixa">Baixa</option>
                        <option value="normal">Normal</option>
                        <option value="alta">Alta</option>
                        <option value="emergencial">Emergencial</option>
                      </select>
                    </HelpLabel>
                    {formData.id && <HelpLabel>Situação
                      <select value={formData.status || 'pendente'} onChange={e => setFormData({ ...formData, status: e.target.value })}>
                        {REQUEST_STATUS.map(x => <option key={x} value={x}>{STATUS_LABELS[x]}</option>)}
                      </select>
                    </HelpLabel>}
                  </div>
                  <HelpLabel className="aq-form-full">Justificativa<textarea value={formData.justification || ''} onChange={e => setFormData({ ...formData, justification: e.target.value })} rows={3} /></HelpLabel>
                  <div className="aq-form-actions">
                    <button className="aq-btn-save" disabled={salvando} onClick={saveRequest}>Salvar</button>
                    <button className="aq-btn-cancel" onClick={() => setShowForm(false)}>Cancelar</button>
                  </div>
                </div>
              )}
              {requests.length === 0 ? <p className="aq-empty">Nenhuma requisição registrada.</p> : (
                <div className="aq-table-wrap"><table className="aq-table">
                  <thead><tr><th>Nº</th><th>Descrição</th><th>Solicitante</th><th>Setor</th><th>Urgência</th><th>Estimativa</th><th>Status</th><th>Data</th></tr></thead>
                  <tbody>
                    {requests.map(r => (
                      <tr key={r.id} className={canEdit ? 'clickable' : ''} onClick={() => { if (canEdit) abrir(r); }}>
                        <td className="mono">{r.request_number}</td>
                        <td>{r.description}</td>
                        <td>{r.requester_name}</td>
                        <td>{r.department}</td>
                        <td><Badge status={r.urgency} /></td>
                        <td className="num">{fmtBRL(r.estimated_total)}</td>
                        <td><Badge status={r.status} /></td>
                        <td>{fmtDate(r.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
              )}
            </div>
          )}

          {/* FORNECEDORES */}
          {view === 'fornecedores' && (
            <div className="aq-section">
              {canEdit && <button className="aq-add-btn" onClick={() => abrir({ status: 'ativo' })}>+ Novo fornecedor</button>}
              {showForm && (
                <div className="aq-form">
                  <h3>{formData.id ? 'Editar' : 'Novo'} Fornecedor</h3>
                  <div className="aq-form-grid">
                    <HelpLabel>Nome/Razão Social<input value={formData.name || ''} onChange={e => setFormData({ ...formData, name: e.target.value })} /></HelpLabel>
                    <HelpLabel>CNPJ<input value={formData.cnpj || ''} onChange={e => setFormData({ ...formData, cnpj: e.target.value })} /></HelpLabel>
                    <HelpLabel>Contato<input value={formData.contact_name || ''} onChange={e => setFormData({ ...formData, contact_name: e.target.value })} /></HelpLabel>
                    <HelpLabel>E-mail<input value={formData.contact_email || ''} onChange={e => setFormData({ ...formData, contact_email: e.target.value })} /></HelpLabel>
                    <HelpLabel>Telefone<input value={formData.contact_phone || ''} onChange={e => setFormData({ ...formData, contact_phone: e.target.value })} /></HelpLabel>
                    <HelpLabel>Categoria<input value={formData.category || ''} onChange={e => setFormData({ ...formData, category: e.target.value })} placeholder="material_didatico, servicos, TI" /></HelpLabel>
                  </div>
                  <div className="aq-form-actions">
                    <button className="aq-btn-save" disabled={salvando} onClick={saveSupplier}>Salvar</button>
                    <button className="aq-btn-cancel" onClick={() => setShowForm(false)}>Cancelar</button>
                  </div>
                </div>
              )}
              {suppliers.length === 0 ? <p className="aq-empty">Nenhum fornecedor cadastrado.</p> : (
                <div className="aq-table-wrap"><table className="aq-table">
                  <thead><tr><th>Nome</th><th>CNPJ<ContextHelp title="CNPJ" /></th><th>Contato</th><th>E-mail<ContextHelp title="E-mail" /></th><th>Categoria</th><th>Status</th></tr></thead>
                  <tbody>
                    {suppliers.map(s => (
                      <tr key={s.id} className={canEdit ? 'clickable' : ''} onClick={() => { if (canEdit) abrir(s); }}>
                        <td><strong>{s.name}</strong></td>
                        <td className="mono">{s.cnpj || '—'}</td>
                        <td>{s.contact_name || '—'}</td>
                        <td>{s.contact_email || '—'}</td>
                        <td>{s.category || '—'}</td>
                        <td><Badge status={s.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
              )}
            </div>
          )}

          {/* COTAÇÕES */}
          {view === 'cotacoes' && (
            <div className="aq-section">
              {canEdit && <button className="aq-add-btn" onClick={() => abrir({})}>+ Nova cotação</button>}
              {showForm && (
                <div className="aq-form">
                  <h3>Nova Cotação</h3>
                  <div className="aq-form-grid">
                    <HelpLabel>Requisição
                      <select value={formData.request_id || ''} onChange={e => setFormData({ ...formData, request_id: e.target.value })}>
                        <option value="">Selecione</option>
                        {requests.filter(r => ['pendente', 'em_cotacao'].includes(r.status)).map(r => <option key={r.id} value={r.id}>{r.request_number} · {r.description}</option>)}
                      </select>
                    </HelpLabel>
                    <HelpLabel>Fornecedor
                      <select value={formData.supplier_id || ''} onChange={e => setFormData({ ...formData, supplier_id: e.target.value })}>
                        <option value="">Selecione</option>
                        {suppliers.filter(s => s.status === 'ativo').map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    </HelpLabel>
                    <HelpLabel>Preço unitário<input type="number" min="0" step="0.01" value={formData.unit_price || ''} onChange={e => setFormData({ ...formData, unit_price: +e.target.value })} /></HelpLabel>
                    <HelpLabel>Prazo de entrega (dias)<input type="number" min="0" value={formData.delivery_days || ''} onChange={e => setFormData({ ...formData, delivery_days: +e.target.value })} /></HelpLabel>
                    <HelpLabel>Condições de pagamento<input value={formData.payment_conditions || ''} onChange={e => setFormData({ ...formData, payment_conditions: e.target.value })} placeholder="Ex: 30 dias" /></HelpLabel>
                  </div>
                  <div className="aq-form-actions">
                    <button className="aq-btn-save" disabled={salvando} onClick={saveQuotation}>Salvar</button>
                    <button className="aq-btn-cancel" onClick={() => setShowForm(false)}>Cancelar</button>
                  </div>
                </div>
              )}
              {quotations.length === 0 ? <p className="aq-empty">Nenhuma cotação registrada. Cadastre o fornecedor e vincule a cotação a uma requisição aberta.</p> : (
                <div className="aq-table-wrap"><table className="aq-table">
                  <thead><tr><th>Requisição</th><th>Fornecedor</th><th>Total</th><th>Prazo</th><th>Decisão</th><th>Preço Unit.</th><th>Condições</th><th>Data</th></tr></thead>
                  <tbody>
                    {quotations.map(q => (
                      <tr key={q.id} className={q.is_winner ? 'winner' : ''}>
                        <td>{requests.find(r => r.id === q.request_id)?.description || '—'}</td>
                        <td><strong>{q.supplier_name}</strong></td>
                        <td className="num">{fmtBRL(q.total_price)}</td>
                        <td>{q.delivery_days ? `${q.delivery_days} dias` : '—'}</td>
                        <td>
                          {q.is_winner && <div>✅ Vencedora</div>}
                          {canEdit && !ordemDo(q.request_id) && (q.is_winner
                            ? <button className="aq-btn-row" disabled={salvando} onClick={() => emitirOrdem(q)}>Emitir ordem</button>
                            : <button className="aq-btn-row secondary" disabled={salvando} onClick={() => escolherVencedora(q)}>Escolher</button>)}
                          {!q.is_winner && (!canEdit || ordemDo(q.request_id)) && '—'}
                        </td>
                        <td className="num">{fmtBRL(q.unit_price)}</td>
                        <td>{q.payment_conditions || '—'}</td>
                        <td>{fmtDate(q.quoted_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
              )}
            </div>
          )}

          {/* ORDENS DE COMPRA */}
          {view === 'ordens' && (
            <div className="aq-section">
              {orders.length === 0 ? <p className="aq-empty">Nenhuma ordem de compra emitida. Ordens são geradas a partir de cotações vencedoras.</p> : (
                <div className="aq-table-wrap"><table className="aq-table">
                  <thead><tr><th>Nº</th><th>Descrição</th><th>Qtd</th><th>Total</th><th>Status</th><th>Entrega Prevista</th><th>Recebido</th><th>Pagamento</th></tr></thead>
                  <tbody>
                    {orders.map(o => (
                      <tr key={o.id}>
                        <td className="mono">{o.order_number}</td>
                        <td>{o.description}</td>
                        <td className="num">{o.quantity}</td>
                        <td className="num">{fmtBRL(o.total_price)}</td>
                        <td>{canEdit ? <select className="aq-select-row" aria-label={`Situação da ordem ${o.order_number}`} disabled={salvando} value={o.status} onChange={e => mudarOrdem(o, { status: e.target.value })}>
                          {ORDER_STATUS.map(x => <option key={x} value={x}>{STATUS_LABELS[x]}</option>)}
                        </select> : <Badge status={o.status} />}</td>
                        <td>{fmtDate(o.expected_delivery)}</td>
                        <td>{fmtDate(o.received_at)}</td>
                        <td>{canEdit ? <select className="aq-select-row" aria-label={`Pagamento da ordem ${o.order_number}`} disabled={salvando} value={o.payment_status} onChange={e => mudarOrdem(o, { payment_status: e.target.value })}>
                          {PAYMENT_STATUS.map(x => <option key={x} value={x}>{STATUS_LABELS[x]}</option>)}
                        </select> : <Badge status={o.payment_status} />}</td>
                      </tr>
                    ))}
                  </tbody>
                </table></div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
