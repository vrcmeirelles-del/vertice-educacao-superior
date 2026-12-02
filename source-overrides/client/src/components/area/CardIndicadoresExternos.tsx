// source-overrides/client/src/components/area/CardIndicadoresExternos.tsx
// Card "Indicadores externos homologados" para o Raio-X do Curso.
// Lê a view public.v_course_external_indicators (migração 09_mapa_eorbit_curso.sql).
// Segue o padrão do repositório: cliente @/lib/supabase + estilo inline dos cards.

import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

type ViewRow = {
  periodo: string;
  indicador_tipo: 'matriculados' | 'nao_matriculados' | 'outro';
  valor: number;
  homologado_em: string | null;
};

type Linha = { periodo: string; matriculados: number; nao: number };

const line = 'var(--vx-border, #e2e8f0)';
const muted = 'var(--vx-muted, #64748b)';

export default function CardIndicadoresExternos({
  institutionId,
  courseId,
}: {
  institutionId: string;
  courseId: string;
}) {
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [homologadoEm, setHomologadoEm] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!courseId) return;
    setLoading(true);
    supabase
      .from('v_course_external_indicators')
      .select('periodo, indicador_tipo, valor, homologado_em')
      .eq('institution_id', institutionId)
      .eq('course_id', courseId)
      .order('periodo', { ascending: true })
      .then(({ data }) => {
        const porPeriodo = new Map<string, Linha>();
        let ultima: string | null = null;
        for (const r of (data ?? []) as ViewRow[]) {
          const l = porPeriodo.get(r.periodo) ?? { periodo: r.periodo, matriculados: 0, nao: 0 };
          if (r.indicador_tipo === 'matriculados') l.matriculados += Number(r.valor);
          if (r.indicador_tipo === 'nao_matriculados') l.nao += Number(r.valor);
          porPeriodo.set(r.periodo, l);
          if (r.homologado_em && (!ultima || r.homologado_em > ultima)) ultima = r.homologado_em;
        }
        setLinhas([...porPeriodo.values()]);
        setHomologadoEm(ultima);
        setLoading(false);
      });
  }, [institutionId, courseId]);

  if (loading || linhas.length === 0) return null;

  return (
    <section
      style={{
        background: '#fff',
        border: '1px solid ' + line,
        borderRadius: 12,
        padding: '1rem 1.25rem',
      }}
    >
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <h3 style={{ margin: '0 0 2px' }}>📥 Indicadores externos homologados</h3>
        {homologadoEm && (
          <span style={{ fontSize: '.75rem', color: muted }}>
            Homologado em {new Date(homologadoEm).toLocaleDateString('pt-BR')}
          </span>
        )}
      </header>

      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '.8125rem', marginTop: 8 }}>
        <thead>
          <tr style={{ color: muted, textAlign: 'left' }}>
            <th style={{ padding: '4px 0' }}>Semestre</th>
            <th style={{ padding: '4px 0', textAlign: 'right' }}>Matriculados</th>
            <th style={{ padding: '4px 0', textAlign: 'right' }}>Não matriculados</th>
          </tr>
        </thead>
        <tbody>
          {linhas.map((l) => (
            <tr key={l.periodo} style={{ borderTop: '1px solid ' + line }}>
              <td style={{ padding: '4px 0' }}>{l.periodo}</td>
              <td style={{ padding: '4px 0', textAlign: 'right' }}>{l.matriculados}</td>
              <td style={{ padding: '4px 0', textAlign: 'right' }}>{l.nao}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <p style={{ fontSize: '.75rem', color: muted, margin: '8px 0 0' }}>
        Fonte externa homologada (e-ORBIT). Exibido separadamente dos KPIs acadêmicos oficiais.
      </p>
    </section>
  );
}
