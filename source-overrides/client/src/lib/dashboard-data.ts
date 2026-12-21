// Carga de dados do painel Master (OwnerDashboard).
//
// Contexto (produção, 2026-12-21): a carga inicial baixava, sem recorte para o
// Master, TODOS os snapshots de matrícula e TODOS os relatórios acadêmicos com
// o payload jsonb completo, paginando via OFFSET — cada página repetia a
// varredura + ordenação da tabela inteira. Sob pressão de Disk IO no Supabase,
// uma dessas consultas estourava o statement_timeout e, como a tela só
// publicava as instituições depois de TODAS as consultas, o painel abria com
// "0 instituições" ou preso em "Verificando acesso…".
//
// Este módulo concentra as leituras pesadas com três correções:
//  1. Paginação por cursor (keyset) sobre (coluna de ordenação, id), que usa os
//     índices de ordenação da migração 20261221160000 em vez de repetir
//     varreduras a cada página OFFSET.
//  2. Relatórios acadêmicos entram na carga inicial SEM o payload jsonb
//     (REPORT_SUMMARY_COLUMNS); o payload é buscado sob demanda, no ponto de
//     uso, via fetchReportPayloads/useReportPayloads.
//  3. As funções lançam erro por consulta, para o chamador isolar a falha:
//     instituições são publicadas primeiro e uma carga pesada que falha vira
//     aviso localizado, não tela vazia.

export interface RowsResult<R> {
  data: R[] | null;
  error: { message: string } | null;
}

// Superfície mínima do query builder do PostgREST usada aqui. O cliente real
// do Supabase satisfaz esta forma; os testes usam um cliente falso com a
// mesma interface.
export interface TableQuery<R> extends PromiseLike<RowsResult<R>> {
  select(columns: string): TableQuery<R>;
  eq(column: string, value: string): TableQuery<R>;
  in(column: string, values: readonly string[]): TableQuery<R>;
  order(column: string, options?: { ascending?: boolean }): TableQuery<R>;
  or(filter: string): TableQuery<R>;
  limit(count: number): TableQuery<R>;
}

export interface DashboardClient {
  from<R>(table: string): TableQuery<R>;
}

export const SNAPSHOT_COLUMNS =
  'id,course_id,semester,class_label,enrolled,capacity,available,source_report_at,reported_total,student_status';

// Colunas leves do relatório: tudo o que as telas usam para listar, filtrar e
// agrupar — sem o payload jsonb, que é a parte pesada da linha.
export const REPORT_SUMMARY_COLUMNS = 'id,institution_id,course_id,kind,source_label,source_report_at';
export const REPORT_PAYLOAD_COLUMNS = 'id,payload';

export interface ReportSummary {
  id: string;
  institution_id: string;
  course_id: string;
  kind: string;
  source_label: string;
  source_report_at: string;
  // A carga inicial preenche com objeto vazio; o payload real chega sob
  // demanda (useReportPayloads) e substitui este valor no ponto de uso.
  payload: Record<string, unknown>;
}

export interface ReportPayloadRow {
  id: string;
  payload: Record<string, unknown>;
}

const PAGE_SIZE = 1000;

// Filtro de cursor para a próxima página: linhas depois de (valor, id) na
// ordenação (coluna, id crescente). O desempate é sempre por id crescente,
// que é a segunda chave de ordenação de todas as consultas daqui.
export function keysetFilter(column: string, ascending: boolean, lastValue: string, lastId: string): string {
  const op = ascending ? 'gt' : 'lt';
  const quoted = (value: string) => `"${value}"`;
  return `${column}.${op}.${quoted(lastValue)},and(${column}.eq.${quoted(lastValue)},id.gt.${quoted(lastId)})`;
}

interface KeysetOptions {
  table: string;
  columns: string;
  orderColumn: string;
  ascending: boolean;
  scope?: { column: string; id: string };
  inFilter?: { column: string; values: readonly string[] };
}

async function fetchAllKeyset<R extends { id: string }>(
  client: DashboardClient,
  options: KeysetOptions,
  cursorOf: (row: R) => string,
): Promise<R[]> {
  const all: R[] = [];
  let cursor: { value: string; id: string } | null = null;
  for (;;) {
    let query = client.from<R>(options.table).select(options.columns);
    if (options.scope) query = query.eq(options.scope.column, options.scope.id);
    if (options.inFilter) query = query.in(options.inFilter.column, options.inFilter.values);
    if (cursor) query = query.or(keysetFilter(options.orderColumn, options.ascending, cursor.value, cursor.id));
    const { data, error } = await query
      .order(options.orderColumn, { ascending: options.ascending })
      .order('id')
      .limit(PAGE_SIZE);
    if (error) throw new Error(error.message);
    const rows = data ?? [];
    all.push(...rows);
    if (rows.length < PAGE_SIZE) break;
    const last = rows[rows.length - 1];
    cursor = { value: cursorOf(last), id: String(last.id) };
  }
  return all;
}

// Todos os snapshots de matrícula (ou só os dos cursos dados), do mais
// recente para o mais antigo, com paginação por cursor.
export function fetchAllSnapshots<R extends { id: string; source_report_at: string }>(
  client: DashboardClient,
  courseIds?: string[],
): Promise<R[]> {
  if (courseIds && courseIds.length === 0) return Promise.resolve([]);
  return fetchAllKeyset<R>(
    client,
    {
      table: 'vertice_enrollment_snapshots',
      columns: SNAPSHOT_COLUMNS,
      orderColumn: 'source_report_at',
      ascending: false,
      inFilter: courseIds ? { column: 'course_id', values: courseIds } : undefined,
    },
    (row) => row.source_report_at,
  );
}

// Relatórios acadêmicos SEM o payload (ver REPORT_SUMMARY_COLUMNS). O payload
// de cada relatório é buscado depois, só pelas telas que o exibem.
export async function fetchReportSummaries(
  client: DashboardClient,
  scope?: { column: string; id: string },
): Promise<ReportSummary[]> {
  type SummaryRow = Omit<ReportSummary, 'payload'>;
  const rows = await fetchAllKeyset<SummaryRow>(
    client,
    {
      table: 'vertice_academic_reports',
      columns: REPORT_SUMMARY_COLUMNS,
      orderColumn: 'source_report_at',
      ascending: false,
      scope,
    },
    (row) => row.source_report_at,
  );
  return rows.map((row) => ({ ...row, payload: {} }));
}

// Payload completo de relatórios específicos, sob demanda.
export async function fetchReportPayloads(
  client: DashboardClient,
  ids: readonly string[],
): Promise<ReportPayloadRow[]> {
  const out: ReportPayloadRow[] = [];
  for (let from = 0; from < ids.length; from += 200) {
    const { data, error } = await client
      .from<ReportPayloadRow>('vertice_academic_reports')
      .select(REPORT_PAYLOAD_COLUMNS)
      .in('id', ids.slice(from, from + 200));
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
  }
  return out;
}

// Um relatório está sem payload quando ele ainda é o objeto vazio da carga
// inicial (ou está ausente). Payloads reais importados nunca são vazios.
export function reportPayloadMissing(report: { payload?: Record<string, unknown> | null }): boolean {
  return !report.payload || Object.keys(report.payload).length === 0;
}

// Devolve os relatórios com o payload preenchido onde ele foi buscado;
// relatórios sem linha correspondente seguem como estavam.
export function mergeReportPayloads<T extends { id: string; payload?: Record<string, unknown> | null }>(
  reports: readonly T[],
  payloadRows: readonly ReportPayloadRow[],
): T[] {
  if (!payloadRows.length) return [...reports];
  const byId = new Map(payloadRows.map((row) => [row.id, row.payload]));
  return reports.map((report) => (byId.has(report.id) ? { ...report, payload: byId.get(report.id) } : report));
}
