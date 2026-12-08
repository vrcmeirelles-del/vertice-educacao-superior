/**
 * SyncCenter — Central de Sincronização (v2)
 *
 * Substitui o layout de rolagem única de SourceUpload por:
 *   - 4 cards de status no topo (última sync, pendências, publicados, próxima sync)
 *   - Abas por etapa do ciclo (Recebidos / Em análise / Aguardando aprovação / Publicados)
 *   - Linha de arquivo com semáforo horizontal de progresso
 *   - Modal "Nova sincronização" em 3 passos (NewSyncModal)
 *   - Seções auxiliares (OneDrive, Links Drive) em acordeão colapsado
 *
 * Mantém todos os endpoints Supabase existentes. Nenhuma mudança de permissão
 * ou de fluxo de curadoria. Compatível com SourceUpload (pode conviver via flag).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import SourceCuration from "./SourceCuration";
import ApprovedSourcesBI from "./ApprovedSourcesBI";
import OneDriveFolderImporter from "./OneDriveFolderImporter";
import NewSyncModal from "./NewSyncModal";
import EOrbitAutoImport from "./EOrbitAutoImport";
import "./sync-center.css";

type UploadRow = {
  id: string;
  institution_id: string;
  source_kind: string;
  source_name: string;
  source_url: string | null;
  drive_url?: string | null;
  reference_period: string | null;
  extracted_on: string | null;
  original_name: string;
  bytes: number;
  storage_path: string;
  upload_status: string;
  review_status: string;
  created_at: string;
  description: string | null;
};

type AnalysisRow = {
  upload_id: string;
  state: "analisado" | "submetido" | "aprovado" | "devolvido";
};

type SourceLink = {
  id: string;
  source_name: string;
  drive_url: string;
  source_kind: string;
  reference_period: string | null;
  created_at: string;
};

type SyncStatus = {
  last_sync_at: string | null;
  awaiting_curation: number;
  in_analysis: number;
  awaiting_approval: number;
  published_sources: number;
  oldest_pending: string | null;
  next_scheduled_at: string | null;
  schedule_active: boolean;
  schedule_frequency: "diaria" | "semanal" | "mensal" | null;
};

type Lifecycle = "recebido" | "analisado" | "submetido" | "aprovado" | "devolvido" | "falhou";

type Tab = "recebidos" | "analise" | "aprovacao" | "publicados" | "todos";

const STAGE_LABELS: Record<Lifecycle, string> = {
  recebido: "Aguarda curadoria",
  analisado: "Em análise",
  submetido: "Aguarda aprovação",
  aprovado: "Publicado no BI",
  devolvido: "Devolvido para ajuste",
  falhou: "Falha no envio",
};

function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  } catch {
    return "—";
  }
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString("pt-BR");
  } catch {
    return "—";
  }
}

function bytesToMb(bytes: number): string {
  return (bytes / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + " MB";
}

function lifecycleOf(upload: UploadRow, analysisByUpload: Map<string, AnalysisRow>): Lifecycle {
  if (upload.upload_status === "falhou") return "falhou";
  const a = analysisByUpload.get(upload.id);
  if (!a) return "recebido";
  return a.state;
}

function LifecycleBadge({ stage }: { stage: Lifecycle }) {
  const stages: Lifecycle[] = ["recebido", "analisado", "submetido", "aprovado"];
  if (stage === "falhou") {
    return <span className="vx-sc-badge vx-sc-badge-error">Falha no envio</span>;
  }
  if (stage === "devolvido") {
    return <span className="vx-sc-badge vx-sc-badge-warn">Devolvido para ajuste</span>;
  }
  const currentIdx = stages.indexOf(stage);
  return (
    <div className="vx-sc-lifecycle" role="progressbar" aria-valuemin={0} aria-valuemax={3} aria-valuenow={currentIdx} aria-valuetext={STAGE_LABELS[stage]}>
      {stages.map((s, i) => {
        const done = i < currentIdx;
        const active = i === currentIdx;
        return (
          <span key={s} className="vx-sc-step-wrap">
            <span className={`vx-sc-dot ${done ? "done" : active ? "active" : "pending"}`} />
            <span className={`vx-sc-step-label ${active ? "active" : ""}`}>
              {i === 0 ? "Recebido" : i === 1 ? "Em análise" : i === 2 ? "Aprovação" : "Publicado"}
            </span>
            {i < stages.length - 1 && <span className="vx-sc-arrow">→</span>}
          </span>
        );
      })}
    </div>
  );
}

function StatusCard({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: string;
  detail?: string;
  tone?: "ok" | "warn" | "muted";
}) {
  return (
    <div className={`vx-sc-card vx-sc-card-${tone ?? "default"}`}>
      <div className="vx-sc-card-label">{label}</div>
      <div className="vx-sc-card-value">{value}</div>
      {detail && <div className="vx-sc-card-detail">{detail}</div>}
    </div>
  );
}

export default function SyncCenter({
  institutionId,
  institutionName,
  onBackups,
}: {
  institutionId: string;
  institutionName: string;
  onBackups?: () => void;
}) {
  const [uploads, setUploads] = useState<UploadRow[]>([]);
  const [analyses, setAnalyses] = useState<AnalysisRow[]>([]);
  const [links, setLinks] = useState<SourceLink[]>([]);
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [tab, setTab] = useState<Tab>("recebidos");
  const [query, setQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState("todas");
  const [periodFilter, setPeriodFilter] = useState("todos");
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [showOneDrive, setShowOneDrive] = useState(false);
  const [showLinks, setShowLinks] = useState(false);

  const load = useCallback(async () => {
    const [u, a, l, s] = await Promise.all([
      supabase
        .from("vertice_source_uploads")
        .select("*")
        .eq("institution_id", institutionId)
        .order("created_at", { ascending: false })
        .limit(100),
      supabase
        .from("vertice_source_analyses")
        .select("upload_id,state")
        .eq("institution_id", institutionId)
        .limit(500),
      supabase
        .from("vertice_source_links")
        .select("*")
        .eq("institution_id", institutionId)
        .order("created_at", { ascending: false })
        .limit(100),
      supabase.rpc("vertice_sync_status", { p_institution: institutionId }),
    ]);
    if (u.error) throw u.error;
    if (a.error) throw a.error;
    if (l.error) throw l.error;
    setUploads((u.data ?? []) as UploadRow[]);
    setAnalyses((a.data ?? []) as AnalysisRow[]);
    setLinks((l.data ?? []) as SourceLink[]);
    if (!s.error && s.data) setStatus(s.data as SyncStatus);
  }, [institutionId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    void load()
      .catch(() => {
        if (active) setError("Não foi possível consultar os dados. Confirme sua permissão.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [load]);

  const analysisByUpload = useMemo(() => {
    const m = new Map<string, AnalysisRow>();
    analyses.forEach((a) => m.set(a.upload_id, a));
    return m;
  }, [analyses]);

  const enriched = useMemo(
    () => uploads.map((u) => ({ upload: u, stage: lifecycleOf(u, analysisByUpload) })),
    [uploads, analysisByUpload],
  );

  const counts = useMemo(() => {
    const c = { recebidos: 0, analise: 0, aprovacao: 0, publicados: 0 };
    enriched.forEach(({ stage }) => {
      if (stage === "recebido") c.recebidos++;
      else if (stage === "analisado" || stage === "devolvido") c.analise++;
      else if (stage === "submetido") c.aprovacao++;
      else if (stage === "aprovado") c.publicados++;
    });
    return c;
  }, [enriched]);

  const sourcesOnList = useMemo(() => {
    const s = new Set<string>();
    uploads.forEach((u) => s.add(u.source_name));
    return Array.from(s).sort();
  }, [uploads]);

  const periodsOnList = useMemo(() => {
    const s = new Set<string>();
    uploads.forEach((u) => u.reference_period && s.add(u.reference_period));
    return Array.from(s).sort().reverse();
  }, [uploads]);

  const filtered = useMemo(() => {
    return enriched.filter(({ upload, stage }) => {
      if (tab === "recebidos" && stage !== "recebido") return false;
      if (tab === "analise" && stage !== "analisado" && stage !== "devolvido") return false;
      if (tab === "aprovacao" && stage !== "submetido") return false;
      if (tab === "publicados" && stage !== "aprovado") return false;
      if (query && !upload.original_name.toLowerCase().includes(query.toLowerCase())) return false;
      if (sourceFilter !== "todas" && upload.source_name !== sourceFilter) return false;
      if (periodFilter !== "todos" && upload.reference_period !== periodFilter) return false;
      return true;
    });
  }, [enriched, tab, query, sourceFilter, periodFilter]);

  async function download(row: UploadRow) {
    setError("");
    try {
      const { data, error: dErr } = await supabase.storage
        .from("vertice-fontes-ies")
        .download(row.storage_path);
      if (dErr || !data) throw dErr ?? new Error("Arquivo indisponível");
      const url = URL.createObjectURL(data);
      const link = document.createElement("a");
      link.href = url;
      link.download = row.original_name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError((e as { message?: string })?.message ?? "Não foi possível baixar a fonte.");
    }
  }

  const lastSyncLabel = status?.last_sync_at ? fmtDateTime(status.last_sync_at) : "Nenhuma";
  const nextSyncLabel = status?.schedule_active && status.next_scheduled_at
    ? fmtDateTime(status.next_scheduled_at)
    : "Não agendada";

  return (
    <section className="vx-sync-center" aria-label="Central de Sincronização">
      {/* Cabeçalho + ação principal */}
      <header className="vx-sc-header">
        <div>
          <span className="vx-sc-breadcrumb">{institutionName}</span>
          <h3>Central de Sincronização</h3>
          <p>
            Receba e acompanhe arquivos extraídos de sistemas acadêmicos, Censo, e-MEC,
            ENADE e Drive. Cada arquivo segue o ciclo:{" "}
            <strong>Recebido → Em análise → Aprovação → Publicado no BI</strong>.
          </p>
        </div>
        <div className="vx-sc-header-actions">
          {onBackups && (
            <button type="button" className="vx-sc-btn vx-sc-btn-ghost" onClick={onBackups}>
              Backups acadêmicos
            </button>
          )}
          <button
            type="button"
            className="vx-sc-btn vx-sc-btn-primary"
            onClick={() => setNewModalOpen(true)}
          >
            + Nova sincronização
          </button>
        </div>
      </header>

      {/* Cards de status */}
      <div className="vx-sc-cards">
        <StatusCard
          label="Última sincronização"
          value={lastSyncLabel}
          detail={status?.last_sync_at ? "Último arquivo recebido" : "Nenhum arquivo ainda"}
          tone={status?.last_sync_at ? "ok" : "muted"}
        />
        <StatusCard
          label="Aguardando curadoria"
          value={`${status?.awaiting_curation ?? 0} ${status?.awaiting_curation === 1 ? "arquivo" : "arquivos"}`}
          detail={status?.oldest_pending ? `Mais antigo: ${fmtDate(status.oldest_pending)}` : "—"}
          tone={status && status.awaiting_curation > 0 ? "warn" : "muted"}
        />
        <StatusCard
          label="Publicados no BI"
          value={`${status?.published_sources ?? 0} ${status?.published_sources === 1 ? "fonte" : "fontes"}`}
          detail="Indicadores externos homologados"
          tone={status && status.published_sources > 0 ? "ok" : "muted"}
        />
        <StatusCard
          label="Próxima sincronização automática"
          value={nextSyncLabel}
          detail={
            status?.schedule_active
              ? `Frequência: ${status.schedule_frequency ?? "—"}`
              : "Configurável em breve"
          }
          tone="muted"
        />
      </div>

      {/* Mensagens */}
      {error && <p role="alert" className="vx-sc-error">{error}</p>}
      {notice && <p role="status" className="vx-sc-notice">{notice}</p>}

      {/* Lista com abas */}
      <div className="vx-sc-panel">
        <nav className="vx-sc-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "recebidos"}
            className={tab === "recebidos" ? "active" : ""}
            onClick={() => setTab("recebidos")}
          >
            Aguarda curadoria <span className="vx-sc-tab-count">{counts.recebidos}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "analise"}
            className={tab === "analise" ? "active" : ""}
            onClick={() => setTab("analise")}
          >
            Em análise <span className="vx-sc-tab-count">{counts.analise}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "aprovacao"}
            className={tab === "aprovacao" ? "active" : ""}
            onClick={() => setTab("aprovacao")}
          >
            Aguarda aprovação <span className="vx-sc-tab-count">{counts.aprovacao}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "publicados"}
            className={tab === "publicados" ? "active" : ""}
            onClick={() => setTab("publicados")}
          >
            Publicados <span className="vx-sc-tab-count">{counts.publicados}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "todos"}
            className={tab === "todos" ? "active" : ""}
            onClick={() => setTab("todos")}
          >
            Todos <span className="vx-sc-tab-count">{uploads.length}</span>
          </button>
        </nav>

        <div className="vx-sc-filters">
          <input
            type="text"
            placeholder="Buscar arquivo pelo nome…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
            <option value="todas">Todas as fontes</option>
            {sourcesOnList.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select value={periodFilter} onChange={(e) => setPeriodFilter(e.target.value)}>
            <option value="todos">Todos os períodos</option>
            {periodsOnList.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>

        <div className="vx-sc-table-wrap">
          {loading ? (
            <p className="vx-sc-empty">Carregando…</p>
          ) : filtered.length === 0 ? (
            <p className="vx-sc-empty">
              {uploads.length === 0
                ? "Ainda não há arquivos recebidos. Use \"Nova sincronização\" para começar."
                : "Nenhum arquivo nesta etapa."}
            </p>
          ) : (
            <table className="vx-sc-table">
              <thead>
                <tr>
                  <th>Arquivo</th>
                  <th>Fonte</th>
                  <th>Competência</th>
                  <th>Progresso</th>
                  <th>Recebido</th>
                  <th className="right">Ação</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(({ upload, stage }) => (
                  <tr key={upload.id}>
                    <td>
                      <strong>{upload.original_name}</strong>
                      <small>{bytesToMb(upload.bytes)}</small>
                    </td>
                    <td>{upload.source_name}</td>
                    <td>{upload.reference_period || "A classificar"}</td>
                    <td>
                      <LifecycleBadge stage={stage} />
                    </td>
                    <td className="muted">{fmtDateTime(upload.created_at)}</td>
                    <td className="right">
                      {upload.upload_status === "recebido" && (
                        <button
                          type="button"
                          className="vx-sc-link"
                          onClick={() => void download(upload)}
                        >
                          Baixar
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Seções auxiliares (colapsadas) */}
      <div className="vx-sc-aux">
        <details
          className="vx-sc-aux-section"
          open={showOneDrive}
          onToggle={(e) => setShowOneDrive((e.target as HTMLDetailsElement).open)}
        >
          <summary>
            <span className="chev">▸</span> OneDrive / SharePoint
            <span className="muted"> · pasta autorizada</span>
          </summary>
          <div className="vx-sc-aux-body">
            <OneDriveFolderImporter institutionId={institutionId} onImported={load} />
          </div>
        </details>

        {links.length > 0 && (
          <details
            className="vx-sc-aux-section"
            open={showLinks}
            onToggle={(e) => setShowLinks((e.target as HTMLDetailsElement).open)}
          >
            <summary>
              <span className="chev">▸</span> Referências do Drive
              <span className="muted"> · {links.length} link{links.length === 1 ? "" : "s"} registrado{links.length === 1 ? "" : "s"}</span>
            </summary>
            <div className="vx-sc-aux-body">
              <p className="vx-sc-aux-hint">
                Links registrados não disparam cópia automática. Para importar, use
                "Consultar pasta OneDrive autorizada" acima ou anexe o arquivo via
                "Nova sincronização".
              </p>
              <ul className="vx-sc-link-list">
                {links.map((l) => (
                  <li key={l.id}>
                    <strong>{l.source_name}</strong>{" "}
                    · {l.reference_period || "Sem competência"}
                    <a
                      href={l.drive_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="vx-sc-link"
                    >
                      Abrir ↗
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </details>
        )}
      </div>

      {/* Agregação automática para e-ORBIT (planilhas homologadas pela Secretaria) */}
      <div className="vx-sc-stage-3">
        <EOrbitAutoImport institutionId={institutionId} />
      </div>

      {/* Curadoria manual (demais fontes que exigem mapeamento) */}
      <div className="vx-sc-stage-3">
        <SourceCuration institutionId={institutionId} files={uploads} />
      </div>

      {/* BI publicado (etapa 4) */}
      <div className="vx-sc-stage-4">
        <ApprovedSourcesBI institutionId={institutionId} />
      </div>

      {/* Modal nova sincronização */}
      {newModalOpen && (
        <NewSyncModal
          institutionId={institutionId}
          institutionName={institutionName}
          onClose={() => setNewModalOpen(false)}
          onSubmitted={async () => {
            setNewModalOpen(false);
            setNotice("Arquivo recebido · aguardando curadoria.");
            await load();
          }}
        />
      )}
    </section>
  );
}
