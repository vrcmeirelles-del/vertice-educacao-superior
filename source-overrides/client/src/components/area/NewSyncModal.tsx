/**
 * NewSyncModal — "Nova sincronização" em 3 passos
 *
 * Passo 1: Escolher origem (e-ORBIT, e-MEC, Censo, ENADE, Secretaria, Site, Outro)
 * Passo 2: Anexar arquivo OU link do Drive + metadados (competência, data, observações)
 * Passo 3: Confirmação visual + envio
 *
 * Replica integralmente a lógica de upload que existia em SourceUpload.tsx:
 * mesma tabela (vertice_source_uploads), mesmo bucket (vertice-fontes-ies),
 * mesma validação de MIME, mesmo registro de link em vertice_source_links.
 * Zero mudança no backend.
 */
import { useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import "./sync-center.css";

const SOURCES: ReadonlyArray<readonly [string, string, string, string]> = [
  ["eorbit", "e-ORBIT", "Sistema acadêmico e-ORBIT", "Sistema acadêmico"],
  ["emec", "e-MEC", "Cadastro e-MEC", "Cadastro oficial"],
  ["censo", "Censo da Educação Superior", "Censo da Educação Superior — INEP", "Censo INEP"],
  ["enade", "ENADE / INEP", "Indicadores ENADE — INEP", "Avaliação"],
  ["secretaria", "Secretaria / sistema acadêmico", "Secretaria acadêmica", "Secretaria"],
  ["site_institucional", "Site institucional", "Site oficial da instituição", "Site"],
  ["outro", "Outro site ou sistema", "", "Outro"],
];

const MIME: Record<string, string> = {
  pdf: "application/pdf",
  csv: "text/csv",
  json: "application/json",
  txt: "text/plain",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  html: "text/html",
  htm: "text/html",
  xml: "application/xml",
};

const LIMIT = 25 * 1024 * 1024;

function allowedDrive(value: string): boolean {
  try {
    const u = new URL(value);
    const h = u.hostname.toLowerCase();
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      (!u.port || u.port === "443") &&
      (["drive.google.com", "docs.google.com", "onedrive.live.com", "1drv.ms"].includes(h) ||
        h.endsWith(".sharepoint.com")) &&
      value.length <= 1800
    );
  } catch {
    return false;
  }
}

type Step = 1 | 2 | 3;

export default function NewSyncModal({
  institutionId,
  institutionName,
  onClose,
  onSubmitted,
}: {
  institutionId: string;
  institutionName: string;
  onClose: () => void;
  onSubmitted: () => Promise<void> | void;
}) {
  const [step, setStep] = useState<Step>(1);
  const [source, setSource] = useState("eorbit");
  const [sourceName, setSourceName] = useState("Sistema acadêmico e-ORBIT");
  const [sourceUrl, setSourceUrl] = useState("");
  const [period, setPeriod] = useState("");
  const [date, setDate] = useState("");
  const [description, setDescription] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [driveUrl, setDriveUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [stage, setStage] = useState("");

  function pickSource(k: string) {
    setSource(k);
    setSourceName(SOURCES.find((row) => row[0] === k)?.[2] ?? "");
  }

  function canAdvanceFromStep2(): boolean {
    if (!file && !driveUrl.trim()) return false;
    if (driveUrl.trim() && !allowedDrive(driveUrl.trim())) return false;
    if (sourceName.trim().length < 2) return false;
    if (sourceUrl.trim() && !/^https?:\/\//i.test(sourceUrl.trim())) return false;
    if (file) {
      const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
      if (!MIME[ext]) return false;
      if (file.size <= 0 || file.size > LIMIT) return false;
    }
    return true;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError("");

    // Caso A: apenas link
    if (!file) {
      setBusy(true);
      setStage("Registrando referência…");
      try {
        const { error: linkError } = await supabase.from("vertice_source_links").insert({
          institution_id: institutionId,
          source_kind: source,
          source_name: sourceName.trim(),
          drive_url: driveUrl.trim(),
          reference_period: period.trim() || null,
          extracted_on: date || null,
          description: description.trim() || null,
        });
        if (linkError) throw linkError;
        setStage("Link registrado");
        await onSubmitted();
      } catch (e) {
        setError((e as { message?: string })?.message ?? "Falha ao registrar a referência.");
      } finally {
        setBusy(false);
      }
      return;
    }

    // Caso B: arquivo (+ link opcional)
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    const mime = MIME[ext];
    const name = file.name.split(/[\\/]/).pop()?.replace(/[\x00-\x1f]/g, "").trim();
    if (!name || name.length > 250) {
      setError("Nome de arquivo inválido.");
      return;
    }
    const id = crypto.randomUUID();
    const path = institutionId + "/" + id + "/" + name;
    setBusy(true);
    setStage("1/3 · Registrando arquivo…");
    try {
      const { error: insertError } = await supabase.from("vertice_source_uploads").insert({
        id,
        institution_id: institutionId,
        source_kind: source,
        source_name: sourceName.trim(),
        source_url: sourceUrl.trim() || null,
        reference_period: period.trim() || null,
        extracted_on: date || null,
        original_name: name,
        mime_type: mime,
        bytes: file.size,
        storage_path: path,
        description: description.trim() || null,
        drive_url: driveUrl.trim() || null,
      });
      if (insertError) throw insertError;
      setStage("2/3 · Transferindo arquivo para armazenamento privado…");
      const { error: storageError } = await supabase.storage
        .from("vertice-fontes-ies")
        .upload(path, file, { contentType: mime, upsert: false });
      if (storageError) {
        await supabase
          .from("vertice_source_uploads")
          .update({ upload_status: "falhou" })
          .eq("id", id);
        throw storageError;
      }
      setStage("3/3 · Confirmando recebimento…");
      const { data: confirmed, error: stateError } = await supabase
        .from("vertice_source_uploads")
        .update({ upload_status: "recebido" })
        .eq("id", id)
        .select("id")
        .single();
      if (stateError || !confirmed) throw stateError ?? new Error("Recebimento não confirmado");
      setStage("Arquivo recebido");
      await onSubmitted();
    } catch (err) {
      setError((err as { message?: string })?.message ?? "Falha ao enviar o arquivo.");
    } finally {
      setBusy(false);
    }
  }

  const sourceLabel = SOURCES.find((s) => s[0] === source)?.[1] ?? "—";

  return (
    <div
      className="vx-sc-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Nova sincronização"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="vx-sc-modal">
        <header className="vx-sc-modal-head">
          <h3>Nova sincronização</h3>
          <p>
            {institutionName} · passo {step} de 3
          </p>
          <button
            type="button"
            className="vx-sc-modal-close"
            aria-label="Fechar"
            onClick={() => !busy && onClose()}
          >
            ×
          </button>
        </header>

        <div className="vx-sc-steps">
          <span className={step >= 1 ? "done" : ""}>1 · Origem</span>
          <span className={step >= 2 ? "done" : ""}>2 · Arquivo</span>
          <span className={step >= 3 ? "done" : ""}>3 · Confirmar</span>
        </div>

        <form onSubmit={submit} className="vx-sc-modal-body">
          {step === 1 && (
            <div className="vx-sc-sources-grid">
              {SOURCES.map(([k, label, , hint]) => (
                <button
                  key={k}
                  type="button"
                  className={`vx-sc-source-card ${source === k ? "selected" : ""}`}
                  onClick={() => pickSource(k)}
                >
                  <strong>{label}</strong>
                  <small>{hint}</small>
                </button>
              ))}
            </div>
          )}

          {step === 2 && (
            <>
              <label>
                Nome da fonte
                <input
                  value={sourceName}
                  maxLength={180}
                  required
                  minLength={2}
                  onChange={(e) => setSourceName(e.target.value)}
                  placeholder="Nome do sistema ou site"
                />
              </label>
              <label>
                Endereço da página de origem (opcional)
                <input
                  type="url"
                  value={sourceUrl}
                  maxLength={1000}
                  onChange={(e) => setSourceUrl(e.target.value)}
                  placeholder="https://..."
                />
              </label>
              <div className="vx-sc-row">
                <label>
                  Competência / semestre
                  <input
                    value={period}
                    maxLength={35}
                    onChange={(e) => setPeriod(e.target.value)}
                    placeholder="Ex.: 2026/02"
                  />
                </label>
                <label>
                  Data da extração
                  <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
                </label>
              </div>
              <label>
                Arquivo (opcional quando houver link)
                <input
                  id="vx-sc-file"
                  type="file"
                  accept=".pdf,.csv,.xlsx,.json,.txt,.html,.htm,.xml"
                  onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                />
                <small>
                  PDF, CSV, XLSX, JSON, TXT, HTML ou XML — até 25 MB. Não envie credenciais nem
                  dados pessoais desnecessários.
                </small>
              </label>
              <label>
                Link de Google Drive ou OneDrive / SharePoint (opcional)
                <input
                  type="url"
                  maxLength={1800}
                  value={driveUrl}
                  onChange={(e) => setDriveUrl(e.target.value)}
                  placeholder="https://drive.google.com/... ou https://...sharepoint.com/..."
                />
                <small>
                  Um link sozinho não copia arquivos. Para OneDrive autorizado, use "Consultar
                  pasta" na tela principal.
                </small>
              </label>
              <label>
                Observações (opcional)
                <textarea
                  rows={2}
                  value={description}
                  maxLength={1500}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Ex.: Relatório completo do semestre; conferir total de matrículas."
                />
              </label>
            </>
          )}

          {step === 3 && (
            <div className="vx-sc-summary">
              <h4>Confira antes de enviar</h4>
              <dl>
                <div>
                  <dt>Origem</dt>
                  <dd>{sourceLabel}</dd>
                </div>
                <div>
                  <dt>Nome da fonte</dt>
                  <dd>{sourceName || "—"}</dd>
                </div>
                <div>
                  <dt>Competência</dt>
                  <dd>{period || "—"}</dd>
                </div>
                <div>
                  <dt>Data da extração</dt>
                  <dd>{date || "—"}</dd>
                </div>
                <div>
                  <dt>Arquivo</dt>
                  <dd>
                    {file
                      ? `${file.name} (${(file.size / 1024 / 1024).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} MB)`
                      : "— apenas link"}
                  </dd>
                </div>
                <div>
                  <dt>Link</dt>
                  <dd>{driveUrl || "—"}</dd>
                </div>
                {description && (
                  <div>
                    <dt>Observações</dt>
                    <dd>{description}</dd>
                  </div>
                )}
              </dl>
              <p className="vx-sc-aux-hint">
                O envio registra o arquivo em área privada e disparará a etapa seguinte
                (curadoria). Nenhum dado é publicado automaticamente no BI.
              </p>
            </div>
          )}

          {error && <p role="alert" className="vx-sc-error">{error}</p>}
          {stage && <p role="status" className="vx-sc-notice"><strong>Andamento:</strong> {stage}</p>}

          <footer className="vx-sc-modal-footer">
            {step > 1 && (
              <button
                type="button"
                className="vx-sc-btn vx-sc-btn-ghost"
                disabled={busy}
                onClick={() => setStep((step - 1) as Step)}
              >
                Voltar
              </button>
            )}
            {step < 3 && (
              <button
                type="button"
                className="vx-sc-btn vx-sc-btn-primary"
                disabled={step === 2 && !canAdvanceFromStep2()}
                onClick={() => setStep((step + 1) as Step)}
              >
                Próximo →
              </button>
            )}
            {step === 3 && (
              <button
                type="submit"
                className="vx-sc-btn vx-sc-btn-primary"
                disabled={busy}
              >
                {busy ? "Enviando…" : "Enviar para curadoria"}
              </button>
            )}
          </footer>
        </form>
      </div>
    </div>
  );
}
