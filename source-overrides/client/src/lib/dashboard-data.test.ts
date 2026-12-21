import { describe, it, expect } from 'vitest';
import {
  REPORT_SUMMARY_COLUMNS,
  SNAPSHOT_COLUMNS,
  fetchAllSnapshots,
  fetchReportPayloads,
  fetchReportSummaries,
  keysetFilter,
  mergeReportPayloads,
  reportPayloadMissing,
  type DashboardClient,
  type RowsResult,
  type TableQuery,
} from './dashboard-data';

// Cliente falso com a mesma superfície do query builder do PostgREST:
// encadeia select/eq/in/order/or/limit e resolve a próxima página da fila.
class FakeQuery<R> implements TableQuery<R> {
  readonly calls: { method: string; args: unknown[] }[] = [];
  constructor(private readonly result: RowsResult<R>) {}
  private record(method: string, ...args: unknown[]): TableQuery<R> {
    this.calls.push({ method, args });
    return this;
  }
  select(columns: string) {
    return this.record('select', columns);
  }
  eq(column: string, value: string) {
    return this.record('eq', column, value);
  }
  in(column: string, values: readonly string[]) {
    return this.record('in', column, values);
  }
  order(column: string, options?: { ascending?: boolean }) {
    return this.record('order', column, options);
  }
  or(filter: string) {
    return this.record('or', filter);
  }
  limit(count: number) {
    return this.record('limit', count);
  }
  then<TResult1 = RowsResult<R>, TResult2 = never>(
    onfulfilled?: ((value: RowsResult<R>) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.result).then(onfulfilled, onrejected);
  }
}

class FakeClient implements DashboardClient {
  readonly queries: FakeQuery<never>[] = [];
  constructor(private readonly pages: RowsResult<never>[]) {}
  from<R>(table: string): TableQuery<R> {
    const query = new FakeQuery<R>(this.pages[this.queries.length] ?? { data: [], error: null });
    this.queries.push(query as FakeQuery<never>);
    void table;
    return query;
  }
}

type SnapRow = { id: string; source_report_at: string };
const snap = (n: number, at: string): SnapRow => ({ id: `snap-${n}`, source_report_at: at });

describe('keysetFilter', () => {
  it('builds the descending cursor with the id tiebreak', () => {
    expect(keysetFilter('source_report_at', false, '2026-12-20T10:00:00+00:00', 'abc')).toBe(
      'source_report_at.lt."2026-12-20T10:00:00+00:00",and(source_report_at.eq."2026-12-20T10:00:00+00:00",id.gt."abc")',
    );
  });
  it('builds the ascending cursor', () => {
    expect(keysetFilter('name', true, 'UNITOP', 'id-1')).toBe(
      'name.gt."UNITOP",and(name.eq."UNITOP",id.gt."id-1")',
    );
  });
});

describe('fetchAllSnapshots', () => {
  it('pages by cursor instead of offset, using the last row of each page', async () => {
    const firstPage = Array.from({ length: 1000 }, (_, i) => snap(i, `2026-12-${String(20 - Math.floor(i / 100)).padStart(2, '0')}T00:00:00+00:00`));
    const client = new FakeClient([
      { data: firstPage as never[], error: null },
      { data: [snap(1000, '2026-12-01T00:00:00+00:00')] as never[], error: null },
    ]);
    const rows = await fetchAllSnapshots<SnapRow>(client);
    expect(rows).toHaveLength(1001);
    expect(client.queries).toHaveLength(2);
    // Primeira página: sem cursor; segunda: cursor sobre a última linha.
    expect(client.queries[0].calls.some((c) => c.method === 'or')).toBe(false);
    const orCall = client.queries[1].calls.find((c) => c.method === 'or');
    const last = firstPage[firstPage.length - 1];
    expect(orCall?.args[0]).toBe(keysetFilter('source_report_at', false, last.source_report_at, last.id));
    // Colunas leves e limite de página explícito.
    expect(client.queries[0].calls.find((c) => c.method === 'select')?.args[0]).toBe(SNAPSHOT_COLUMNS);
    expect(client.queries[0].calls.find((c) => c.method === 'limit')?.args[0]).toBe(1000);
  });

  it('applies the course filter and returns [] without querying for an empty course list', async () => {
    const client = new FakeClient([{ data: [snap(1, '2026-12-20T00:00:00+00:00')] as never[], error: null }]);
    await fetchAllSnapshots<SnapRow>(client, ['curso-1', 'curso-2']);
    const inCall = client.queries[0].calls.find((c) => c.method === 'in');
    expect(inCall?.args).toEqual(['course_id', ['curso-1', 'curso-2']]);

    const emptyClient = new FakeClient([]);
    await expect(fetchAllSnapshots<SnapRow>(emptyClient, [])).resolves.toEqual([]);
    expect(emptyClient.queries).toHaveLength(0);
  });

  it('propagates a page error instead of returning partial rows silently', async () => {
    const client = new FakeClient([{ data: null, error: { message: 'canceling statement due to statement timeout' } }]);
    await expect(fetchAllSnapshots<SnapRow>(client)).rejects.toThrow('statement timeout');
  });
});

describe('fetchReportSummaries', () => {
  it('selects the summary columns without the payload and fills an empty payload placeholder', async () => {
    const row = {
      id: 'rep-1',
      institution_id: 'ies-1',
      course_id: 'curso-1',
      kind: 'cohorts',
      source_label: 'e-ORBIT',
      source_report_at: '2026-12-20T00:00:00+00:00',
    };
    const client = new FakeClient([{ data: [row] as never[], error: null }]);
    const rows = await fetchReportSummaries(client);
    const selectCall = client.queries[0].calls.find((c) => c.method === 'select');
    expect(selectCall?.args[0]).toBe(REPORT_SUMMARY_COLUMNS);
    expect(String(selectCall?.args[0])).not.toMatch(/(^|,)payload(,|$)/);
    expect(rows).toEqual([{ ...row, payload: {} }]);
    expect(reportPayloadMissing(rows[0])).toBe(true);
  });

  it('applies the institution scope when given', async () => {
    const client = new FakeClient([{ data: [] as never[], error: null }]);
    await fetchReportSummaries(client, { column: 'institution_id', id: 'ies-9' });
    const eqCall = client.queries[0].calls.find((c) => c.method === 'eq');
    expect(eqCall?.args).toEqual(['institution_id', 'ies-9']);
  });
});

describe('fetchReportPayloads', () => {
  it('selects only id and payload for the requested ids', async () => {
    const client = new FakeClient([
      { data: [{ id: 'rep-1', payload: { cohorts: [] } }] as never[], error: null },
    ]);
    const rows = await fetchReportPayloads(client, ['rep-1']);
    expect(client.queries[0].calls.find((c) => c.method === 'select')?.args[0]).toBe('id,payload');
    expect(client.queries[0].calls.find((c) => c.method === 'in')?.args).toEqual(['id', ['rep-1']]);
    expect(rows).toEqual([{ id: 'rep-1', payload: { cohorts: [] } }]);
  });
});

describe('payload helpers', () => {
  it('detects missing payloads', () => {
    expect(reportPayloadMissing({ payload: {} })).toBe(true);
    expect(reportPayloadMissing({ payload: null })).toBe(true);
    expect(reportPayloadMissing({})).toBe(true);
    expect(reportPayloadMissing({ payload: { cohorts: [] } })).toBe(false);
  });

  it('merges fetched payloads by id and leaves the rest untouched', () => {
    const reports = [
      { id: 'a', payload: {} as Record<string, unknown> },
      { id: 'b', payload: {} as Record<string, unknown> },
    ];
    const merged = mergeReportPayloads(reports, [{ id: 'b', payload: { series: [1] } }]);
    expect(merged[0]).toBe(reports[0]);
    expect(merged[1].payload).toEqual({ series: [1] });
    expect(mergeReportPayloads(reports, [])).toEqual(reports);
  });
});
