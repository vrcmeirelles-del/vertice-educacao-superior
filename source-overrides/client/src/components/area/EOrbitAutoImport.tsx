/**
 * EOrbitAutoImport — Agregação automática de CSV e-ORBIT para o BI.
 *
 * Para arquivos `vertice_source_uploads` com source_kind='eorbit', detecta a
 * assinatura das colunas, parseia, agrega em indicadores determinísticos e
 * envia a análise já pré-preenchida (state='analisado'). O revisor distinto
 * confirma no caminho normal (BI homologado), garantindo a trilha de auditoria.
 *
 * O gestor não precisa mapear coluna a coluna. Vê o preview da agregação e,
 * se bater com a verdade da Secretaria, clica em "Enviar para aprovação".
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import {
  aggregateCobertura,
  aggregateEOrbit,
  cellsListToEOrbitRows,
  parseEOrbitCsv,
  type AggregatedIndicator,
} from "./eorbit-parser";
import { readEOrbitXlsx } from "./eorbit-xlsx";

type Upload = {
  id: string;
  institution_id: string;
  source_kind: string;
  source_name: string;
  original_name: string;
  storage_path: string;
  upload_status: string;
  reference_period: string | null;
  created_at: string;
};

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  const bytes = new Uint8Array(digest);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export default function EOrbitAutoImport({
  institutionId,
}: {
  institutionId: string;
}) {
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [analyzedIds, setAnalyzedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, setSelected] = useState<Upload | null>(null);
  const [indicators, setIndicators] = useState<AggregatedIndicator[]>([]);
  const [parsing, setParsing] = useState(false);
  const [parseStage, setParseStage] = useState("");
  const [fileSha, setFileSha] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [filterPeriod, setFilterPeriod] = useState("todos");

  const load = useCallback(async () => {
    const [u, a] = await Promise.all([
      supabase
        .from("vertice_source_uploads")
        .select("*")
        .eq("institution_id", institutionId)
        .eq("source_kind", "eorbit")
        .eq("upload_status", "recebido")
        .order("created_at", { ascending: false })
        .limit(50),
      supabase
        .from("vertice_source_analyses")
        .select("upload_id")
        .eq("institution_id", institutionId)
        .limit(500),
    ]);
    if (u.error) throw u.error;
    if (a.error) throw a.error;
    setUploads((u.data ?? []) as Upload[]);
    setAnalyzedIds(new Set((a.data ?? []).map((r) => String(r.upload_id))));
  }, [institutionId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void load()
      .catch(() =>
        active && setError("Não foi possível listar arquivos e-ORBIT recebidos."),
      )
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [load]);

  const pending = useMemo(
    () => uploads.filter((u) => !analyzedIds.has(u.id)),
    [uploads, analyzedIds],
  );

  async function openPreview(u: Upload) {
    setSelected(u);
    setIndicators([]);
    setFileSha("");
    setError("");
    setNotice("");
    setParsing(true);
    setParseStage("Baixando arquivo do armazenamento privado…");
    try {
      const { data, error: dErr } = await supabase.storage
        .from("vertice-fontes-ies")
        .download(u.storage_path);
      if (dErr || !data) throw dErr ?? new Error("Arquivo indisponível");

      setParseStage("Lendo e verificando assinatura das colunas…");
      const buf = await data.arrayBuffer();
      const sha = await sha256Hex(buf);

      const name = (u.original_name ?? "").toLowerCase();
      const isXlsx = name.endsWith(".xlsx") || name.endsWith(".xlsm");

      let eorbitRows: ReturnType<typeof cellsListToEOrbitRows> = [];
      let coberturaMatrix: string[][] | null = null;

      if (isXlsx) {
        setParseStage("Extraindo abas Históricos e Cobertura do XLSX…");
        const tabs = await readEOrbitXlsx(buf);
        eorbitRows = cellsListToEOrbitRows(tabs.historicos.rows);
        coberturaMatrix = tabs.cobertura?.rows ?? null;
      } else {
        // CSV: UTF-8 preferencial; fallback para Latin-1 nas exports legadas.
        let text = new TextDecoder("utf-8", { fatal: false }).decode(buf);
        let parsed = parseEOrbitCsv(text);
        if (!parsed.headerOk) {
          text = new TextDecoder("windows-1252").decode(buf);
          parsed = parseEOrbitCsv(text);
        }
        if (!parsed.headerOk) {
          throw new Error(
            "Este arquivo não tem a assinatura padrão do e-ORBIT. Use o caminho manual de curadoria.",
          );
        }
        eorbitRows = parsed.rows;
      }

      setParseStage(
        `Agregando ${eorbitRows.length} linhas de histórico${
          coberturaMatrix ? " + " + coberturaMatrix.length + " linhas de cobertura" : ""
        }…`,
      );
      const histIndicators = aggregateEOrbit(eorbitRows);
      const covIndicators = coberturaMatrix ? aggregateCobertura(coberturaMatrix) : [];
      const agg = [...histIndicators, ...covIndicators];

      if (agg.length === 0) {
        throw new Error("Nenhum indicador pôde ser calculado a partir deste arquivo.");
      }
      if (agg.length > 10000) {
        throw new Error(
          `A agregação gerou ${agg.length} indicadores (limite 10.000 por análise). Divida o arquivo por período ou por curso antes de enviar.`,
        );
      }
      setFileSha(sha);
      setIndicators(agg);
      setParseStage("");
    } catch (e) {
      setError((e as { message?: string })?.message ?? "Falha ao analisar o arquivo.");
      setParseStage("");
    } finally {
      setParsing(false);
    }
  }

  async function submitForApproval() {
    if (!selected || indicators.length === 0 || !fileSha) return;
    setSubmitting(true);
    setError("");
    setNotice("");
    try {
      const { error: insErr } = await supabase.from("vertice_source_analyses").insert({
        upload_id: selected.id,
        institution_id: institutionId,
        file_sha256: fileSha,
        candidate_rows: indicators,
        row_count: indicators.length,
        analysis_note:
          "Agregação automática determinística a partir de planilha e-ORBIT homologada pela Secretaria da IES na origem (CSV ou XLSX, inclusive aba 'Cobertura' quando presente). Sem julgamento humano no sistema — conferência contra sistema acadêmico feita antes do upload.",
      });
      if (insErr) throw insErr;
      setNotice(
        `Análise enviada: ${indicators.length} indicadores pré-calculados aguardando aprovação do revisor distinto.`,
      );
      setSelected(null);
      setIndicators([]);
      setFileSha("");
      await load();
    } catch (e) {
      setError((e as { message?: string })?.message ?? "Falha ao enviar a análise.");
    } finally {
      setSubmitting(false);
    }
  }

  const periodsShown = useMemo(() => {
    const s = new Set<string>();
    indicators.forEach((i) => s.add(i.periodo));
    return Array.from(s).sort().reverse();
  }, [indicators]);

  const indicatorsShown = useMemo(() => {
    if (filterPeriod === "todos") return indicators;
    return indicators.filter((i) => i.periodo === filterPeriod);
  }, [indicators, filterPeriod]);

  return (
    <section className="vx-eorbit-auto" aria-label="Importação automática e-ORBIT">
      <header className="vx-eorbit-header">
        <div>
          <span className="vx-eorbit-tag">ETAPA 3 — AGREGAÇÃO AUTOMÁTICA</span>
          <h3>Importação automática · e-ORBIT</h3>
          <p>
            Planilhas homologadas pela Secretaria viram indicadores agregados
            sem conferência linha a linha. Você confere a tradução; o revisor
            distinto aprova para o BI.
          </p>
        </div>
      </header>

      {error && <p role="alert" className="vx-sc-error">{error}</p>}
      {notice && <p role="status" className="vx-sc-notice">{notice}</p>}

      <div className="vx-eorbit-body">
        <aside className="vx-eorbit-list">
          <h4>Arquivos e-ORBIT aguardando agregação</h4>
          {loading ? (
            <p className="vx-sc-empty">Carregando…</p>
          ) : pending.length === 0 ? (
            <p className="vx-sc-empty">
              Nenhum arquivo e-ORBIT pendente. Envie um via "Nova sincronização"
              com origem "e-ORBIT".
            </p>
          ) : (
            <ul>
              {pending.map((u) => (
                <li key={u.id}>
                  <button
                    type="button"
                    className={
                      selected?.id === u.id
                        ? "vx-eorbit-item selected"
                        : "vx-eorbit-item"
                    }
                    onClick={() => void openPreview(u)}
                    aria-pressed={selected?.id === u.id}
                  >
                    <strong>{u.original_name}</strong>
                    <small>
                      {u.reference_period || "Sem competência"} ·{" "}
                      {new Date(u.created_at).toLocaleDateString("pt-BR")}
                    </small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <div className="vx-eorbit-preview">
          {!selected ? (
            <p className="vx-sc-empty">
              Escolha um arquivo à esquerda para ver o preview dos indicadores.
            </p>
          ) : parsing ? (
            <p role="status" className="vx-eorbit-parsing">
              <strong>Andamento:</strong> {parseStage}
            </p>
          ) : indicators.length === 0 ? (
            <p className="vx-sc-empty">Nenhum indicador para exibir.</p>
          ) : (
            <>
              <div className="vx-eorbit-summary">
                <div>
                  <small>Arquivo</small>
                  <strong>{selected.original_name}</strong>
                </div>
                <div>
                  <small>Indicadores gerados</small>
                  <strong>{indicators.length}</strong>
                </div>
                <div>
                  <small>Períodos</small>
                  <strong>{periodsShown.length}</strong>
                </div>
                <div>
                  <small>Hash do arquivo (SHA-256)</small>
                  <code>{fileSha.slice(0, 12)}…</code>
                </div>
              </div>

              <div className="vx-eorbit-filters">
                <label>
                  Filtrar por período:
                  <select
                    value={filterPeriod}
                    onChange={(e) => setFilterPeriod(e.target.value)}
                  >
                    <option value="todos">Todos</option>
                    {periodsShown.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className="vx-sc-btn vx-sc-btn-primary"
                  disabled={submitting}
                  onClick={() => void submitForApproval()}
                >
                  {submitting
                    ? "Enviando…"
                    : "Enviar para aprovação do revisor distinto"}
                </button>
              </div>

              <div className="vx-eorbit-table-wrap">
                <table className="vx-sc-table">
                  <thead>
                    <tr>
                      <th>Indicador</th>
                      <th>Período</th>
                      <th className="right">Valor</th>
                      <th>Unidade</th>
                    </tr>
                  </thead>
                  <tbody>
                    {indicatorsShown.map((i, idx) => (
                      <tr key={idx}>
                        <td>{i.indicador}</td>
                        <td>{i.periodo}</td>
                        <td className="right">
                          {i.valor.toLocaleString("pt-BR", {
                            maximumFractionDigits: 2,
                          })}
                        </td>
                        <td className="muted">{i.unidade}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className="vx-sc-aux-hint">
                A agregação foi calculada de forma determinística (contagem e
                média, sem IA). Se a Secretaria homologou os dados brutos antes
                do upload, esses indicadores são a tradução fiel da verdade
                declarada. O revisor distinto da sua IES vê essa mesma lista e
                clica em "Aprovar e publicar no BI".
              </p>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
