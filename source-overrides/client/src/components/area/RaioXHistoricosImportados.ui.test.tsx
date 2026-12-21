// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CourseTranscriptSummary } from '@/lib/historicos-aluno-api';
import RaioXHistoricosImportados from './RaioXHistoricosImportados';

let host: HTMLDivElement;
let root: Root;

const summary = (over: Partial<CourseTranscriptSummary> = {}): CourseTranscriptSummary => ({
  courseId: 'c1', courseName: 'Ciências Contábeis',
  transcripts: 72, totalEntries: 2600,
  automaticEntries: 1900, validatedEntries: 40, rejectedEntries: 2,
  pendingEntries: 640, studentsWithPending: 60, unmatchedEntries: 658,
  failuresRf: 25, failuresRn: 40, studentsWithFailures: 38,
  avgOverall: 7.85, studentsWithAverage: 70, studentsNoAverage: 2, studentsZeroAverage: 1,
  jubilamento: { regular: 66, lastYear: 4, exceeded: 1, noData: 1 },
  coverageByPeriod: [
    { period: 1, entries: 500, students: 70 },
    { period: 2, entries: 480, students: 68 },
  ],
  disciplines: [
    { code: 'C105', name: 'Contabilidade Geral', period: 1, entries: 70, graded: 69, avgGrade: 7.12, rf: 9, rn: 14 },
  ],
  latestImportAt: '2026-12-20T20:00:00Z',
  ...over,
});

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.restoreAllMocks(); });

async function render(s: CourseTranscriptSummary, onOpenMatrizes?: () => void) {
  await act(async () => root.render(
    <RaioXHistoricosImportados summary={s} onOpenMatrizes={onOpenMatrizes} />,
  ));
}

describe('Raio-X — bloco de históricos importados', () => {
  it('mostra fonte, históricos analisados e os indicadores do curso', async () => {
    await render(summary());
    const text = host.textContent ?? '';
    expect(text).toContain('Indicadores acadêmicos — Históricos importados (e-ORBIT)');
    expect(text).toContain('Matrizes e Integralização 360°');
    expect(text).toContain('Históricos analisados');
    expect(text).toContain('72');
    expect(text).toContain('7,85'); // média global formatada pt-BR
    expect(text).toContain('Reprovações (RF + RN)');
    expect(text).toContain('65'); // 25 RF + 40 RN
    expect(text).toContain('RF 25 · RN 40');
    expect(text).toContain('Pendências de validação');
    expect(text).toContain('640');
    expect(text).toContain('1º e 2º períodos');
  });

  it('mostra jubilamento com o parâmetro declarado e a tabela de disciplinas casadas', async () => {
    await render(summary());
    const text = host.textContent ?? '';
    expect(text).toContain('Limite excedido');
    expect(text).toContain('duração regular da matriz × 1,5');
    expect(text).toContain('sem desconto de trancamentos');
    expect(text).toContain('Contabilidade Geral');
    expect(text).toContain('C105');
    expect(text).toContain('7,12');
    // registros sem casamento ficam fora da tabela, com o aviso
    expect(text).toContain('658 registros sem casamento');
  });

  it('sem disciplinas casadas, não renderiza a tabela', async () => {
    await render(summary({ disciplines: [] }));
    expect(host.querySelector('table')).toBeNull();
    expect(host.textContent ?? '').toContain('Históricos analisados');
  });

  it('com os campos novos, mostra a tabela completa de reprovações por disciplina', async () => {
    await render(summary({
      disciplines: [
        { code: 'C105', name: 'Contabilidade Geral', period: 1, entries: 70, graded: 69, avgGrade: 7.12, rf: 9, rn: 14, students: 68, approved: 45, failureRate: 32.9 },
      ],
    }));
    const text = host.textContent ?? '';
    expect(text).toContain('Reprovações por disciplina');
    expect(text).toContain('Cursaram');
    expect(text).toContain('Aprovados');
    expect(text).toContain('% reprov.');
    expect(text).toContain('68'); // alunos distintos
    expect(text).toContain('45'); // aprovados
    expect(text).toContain('32,9%'); // taxa formatada pt-BR
    // pendências fora da tabela, com o aviso e a explicação das contagens
    expect(text).toContain('658 registros sem casamento');
    expect(text).toContain('Cursaram = alunos distintos');
  });

  it('sem os campos novos (pré-migração), mantém a tabela compacta anterior', async () => {
    await render(summary());
    const text = host.textContent ?? '';
    expect(text).toContain('Disciplinas casadas com mais reprovações');
    expect(text).toContain('Registros');
    expect(text).not.toContain('Reprovações por disciplina');
    expect(text).not.toContain('Cursaram');
  });

  it('curso com muitos componentes: mostra 15 e expande para a lista completa', async () => {
    const disciplines = Array.from({ length: 20 }, (_, i) => ({
      code: `C${100 + i}`, name: `Disciplina ${i + 1}`, period: 1,
      entries: 40, graded: 40, avgGrade: 7, rf: 20 - i, rn: 0,
      students: 40, approved: 20 + i, failureRate: (20 - i) * 2.5,
    }));
    await render(summary({ disciplines }));
    expect(host.querySelectorAll('tbody tr')).toHaveLength(15);
    const btn = [...host.querySelectorAll('button')]
      .find(b => b.textContent?.includes('Mostrar todas as 20 disciplinas'));
    expect(btn).toBeTruthy();
    await act(async () => btn!.click());
    expect(host.querySelectorAll('tbody tr')).toHaveLength(20);
    const less = [...host.querySelectorAll('button')]
      .find(b => b.textContent?.includes('Mostrar menos'));
    expect(less).toBeTruthy();
  });

  it('botão "Abrir aba" chama a navegação para as matrizes', async () => {
    const onOpen = vi.fn();
    await render(summary(), onOpen);
    const btn = [...host.querySelectorAll('button')].find(b => b.textContent?.includes('Abrir aba'));
    expect(btn).toBeTruthy();
    await act(async () => btn!.click());
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
