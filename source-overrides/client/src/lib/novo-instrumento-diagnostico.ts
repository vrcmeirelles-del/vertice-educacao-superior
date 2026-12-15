// Diagnóstico interno de presença e revisão de documentos. Não calcula conceito.
export type EstadoDocumental = "validado" | "revisar" | "ajustar" | "nsa" | "sem_envio";
type Solicitacao = { id: string; document_code: string | null; not_applicable: boolean | null; nsa_reason: string | null };
type Arquivo = { id: string; request_id: string; status: string; created_at: string };

export const ESTADOS_DOCUMENTAIS: readonly [EstadoDocumental, string][] = [
  ["validado", "Validado pela gestão"], ["revisar", "A revisar"], ["ajustar", "Devolvido para ajustes"],
  ["nsa", "Não se aplica (justificado)"], ["sem_envio", "Sem envio no recorte"],
];

export function diagnosticoInstitucional(
  codigos: readonly string[], semestre: string, requests: readonly Solicitacao[], files: readonly Arquivo[],
): Map<string, EstadoDocumental> {
  return diagnosticoPorPrefixo("NI26I", codigos, semestre, requests, files);
}

type SolicitacaoCurso = Solicitacao & { course_id: string | null; semester: string | null };

export function diagnosticoCurso(
  courseId: string, codigos: readonly string[], semestre: string,
  requests: readonly SolicitacaoCurso[], files: readonly Arquivo[],
): Map<string, EstadoDocumental> {
  if (!courseId) return new Map();
  return diagnosticoPorPrefixo("NI26C", codigos, semestre,
    requests.filter(request => request.course_id === courseId && request.semester === semestre), files);
}

function diagnosticoPorPrefixo(
  prefixo: "NI26I" | "NI26C", codigos: readonly string[], semestre: string,
  requests: readonly Solicitacao[], files: readonly Arquivo[],
): Map<string, EstadoDocumental> {
  const requestsByCode = new Map<string, Solicitacao>();
  for (const request of requests) {
    if (request.document_code && !requestsByCode.has(request.document_code)) requestsByCode.set(request.document_code, request);
  }
  const latest = new Map<string, Arquivo>();
  const timestamp = (file: Arquivo) => Date.parse(file.created_at) || 0;
  for (const file of files) {
    const previous = latest.get(file.request_id);
    if (!previous || timestamp(file) > timestamp(previous) || (timestamp(file) === timestamp(previous) && file.id > previous.id)) {
      latest.set(file.request_id, file);
    }
  }
  return new Map(codigos.map((codigo): [string, EstadoDocumental] => {
    const request = requestsByCode.get(`${prefixo}:${codigo}:${semestre}`);
    if (!request) return [codigo, "sem_envio"];
    if (request.not_applicable) return [codigo, request.nsa_reason?.trim() ? "nsa" : "revisar"];
    const file = latest.get(request.id);
    if (!file) return [codigo, "sem_envio"];
    if (file.status === "validado") return [codigo, "validado"];
    if (file.status === "devolvido") return [codigo, "ajustar"];
    return [codigo, "revisar"];
  }));
}
