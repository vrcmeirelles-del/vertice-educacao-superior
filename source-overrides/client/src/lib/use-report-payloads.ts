import { useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase';
import {
  fetchReportPayloads,
  mergeReportPayloads,
  reportPayloadMissing,
  type DashboardClient,
} from './dashboard-data';

const client = supabase as unknown as DashboardClient;

// A carga inicial do painel traz os relatórios acadêmicos sem o payload jsonb
// (ver dashboard-data.ts). Este hook busca o payload, sob demanda e uma única
// vez por relatório, das linhas que a tela realmente vai exibir, e devolve a
// lista com os payloads preenchidos. Enquanto o payload não chega — ou se a
// busca falhar — a lista volta como veio, com o payload vazio.
export function useReportPayloads<T extends { id: string; payload?: Record<string, unknown> | null }>(
  reports: readonly T[],
): T[] {
  const [payloads, setPayloads] = useState<ReadonlyMap<string, Record<string, unknown>>>(new Map());
  const missingKey = reports
    .filter((report) => reportPayloadMissing(report) && !payloads.has(report.id))
    .map((report) => report.id)
    .sort()
    .join(',');
  useEffect(() => {
    if (!missingKey) return;
    let active = true;
    fetchReportPayloads(client, missingKey.split(','))
      .then((rows) => {
        if (!active || !rows.length) return;
        setPayloads((previous) => {
          const next = new Map(previous);
          for (const row of rows) next.set(row.id, row.payload);
          return next;
        });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [missingKey]);
  return useMemo(() => {
    if (!payloads.size) return [...reports];
    return mergeReportPayloads(
      reports,
      [...payloads].map(([id, payload]) => ({ id, payload })),
    );
  }, [reports, payloads]);
}
