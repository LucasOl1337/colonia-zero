import { describe, expect, it } from 'vitest';
import { PRESETS } from './presets';
import { runBatchMonteCarlo, summarizeBatch } from './simulator';
import type { BatchSummary } from './types';

function preset(id: string) {
  const found = PRESETS.find((p) => p.id === id);
  if (!found) throw new Error(`preset ${id} não existe`);
  return found;
}

async function batch(id: string, runs = 10, seed = 11): Promise<{ summary: BatchSummary; gens: number; ids: string[] }> {
  const p = preset(id);
  const gens = p.recommendedGenerations ?? 100;
  const summary = await runBatchMonteCarlo({ ...p.rules, seed }, p.species, runs, gens);
  const ids = p.species.filter((s) => s.enabled && s.initialCount > 0).map((s) => s.id);
  return { summary, gens, ids };
}

const sum = (rec: Record<string, number>) => Object.values(rec).reduce((a, b) => a + b, 0);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

describe('lote: campos por mundo', () => {
  it('todo mundo registra fim, eventos, métrica principal e convicção', async () => {
    const { summary, gens, ids } = await batch('dominio-imperios', 6);
    for (const o of summary.outcomes) {
      expect(o.endGeneration).toBe(o.generationsRun);
      expect(o.endGeneration).toBeGreaterThan(0);
      expect(o.endGeneration).toBeLessThanOrEqual(gens);
      expect(Object.keys(o.eventCounts).sort()).toEqual(
        ['alliance', 'consensus', 'contact', 'coup', 'crisis', 'domination', 'election', 'famine', 'peace', 'policy', 'revolt', 'war'],
      );
      expect(Object.keys(o.finalMetricBySpecies).sort()).toEqual([...ids].sort());
      expect(o.finalAvgConviction).toBeGreaterThanOrEqual(0);
      expect(o.finalAvgConviction).toBeLessThanOrEqual(1);
      expect(o.totalConversions).toBeGreaterThanOrEqual(0);
    }
  });

  it('summarizeBatch recalcula o mesmo resumo a partir dos mundos', async () => {
    const p = preset('dominio-imperios');
    const { summary } = await batch('dominio-imperios', 6);
    const active = p.species.filter((s) => s.enabled && s.initialCount > 0);
    expect(summarizeBatch(summary.totalRuns, active, summary.outcomes)).toEqual(summary);
  });
});

describe('lote: território (dominio-imperios)', () => {
  it('mede taxa de domínio, mediana do tempo e quem domina', async () => {
    const { summary, gens } = await batch('dominio-imperios');
    expect(summary.completedRuns).toBe(10);

    const dominated = summary.outcomes.filter((o) => o.dominatedAt != null);
    expect(dominated.length).toBeGreaterThan(0);
    expect(summary.dominationRate).toBeCloseTo(dominated.length / 10, 4);

    // Domínio encerra o mundo: o ciclo do domínio é o último ciclo
    for (const o of dominated) {
      expect(o.dominatedAt).toBe(o.endGeneration);
      expect(o.dominantSpeciesId).toBeTruthy();
      expect(o.eventCounts.domination).toBe(1);
    }
    for (const o of summary.outcomes.filter((x) => x.dominatedAt == null)) {
      expect(o.dominantSpeciesId).toBeNull();
    }

    const times = dominated.map((o) => o.dominatedAt as number).sort((a, b) => a - b);
    const mid = Math.floor(times.length / 2);
    const expectedMedian = times.length % 2 ? times[mid] : (times[mid - 1] + times[mid]) / 2;
    expect(summary.medianDominatedAt).toBe(expectedMedian);
    expect(summary.medianDominatedAt!).toBeLessThanOrEqual(gens);

    expect(sum(summary.dominationsBySpecies)).toBe(dominated.length);
    expect(summary.avgEventCounts.domination).toBeCloseTo(summary.dominationRate, 2);
    expect(summary.avgEventCounts.coup).toBe(0);
    expect(summary.avgEndGeneration).toBeCloseTo(mean(summary.outcomes.map((o) => o.endGeneration)), 1);

    // Métrica principal do território: fatias somam 1 nos mundos com terra ocupada
    expect(sum(summary.avgMetricShareBySpecies)).toBeGreaterThan(0.9);
    expect(sum(summary.avgMetricShareBySpecies)).toBeLessThanOrEqual(1.0001);
  });
});

describe('lote: debate (debate-polarizacao)', () => {
  it('mede consenso, conversões e convicção final', async () => {
    const { summary } = await batch('debate-polarizacao');
    expect(summary.completedRuns).toBe(10);

    const consensus = summary.outcomes.filter((o) => o.dominatedAt != null).length;
    expect(summary.dominationRate).toBeCloseTo(consensus / 10, 4);
    expect(summary.avgEventCounts.consensus).toBeCloseTo(summary.dominationRate, 2);
    if (consensus === 0) expect(summary.medianDominatedAt).toBeNull();
    expect(summary.avgEventCounts.domination).toBe(0);

    expect(summary.avgConversions).toBeGreaterThan(0);
    expect(summary.avgConversions).toBeCloseTo(mean(summary.outcomes.map((o) => o.totalConversions)), 1);

    // Câmara polarizada: lados entrincheirados terminam com convicção alta
    expect(summary.avgFinalConviction).toBeGreaterThan(0.5);
    expect(summary.avgFinalConviction).toBeLessThanOrEqual(1);

    // No debate a métrica principal é o número de adeptos
    for (const o of summary.outcomes) expect(o.finalMetricBySpecies).toEqual(o.finalCounts);
  });
});

describe('lote: política (politica-autocracia)', () => {
  it('mede tempo no poder por grupo, golpes por mundo e riqueza', async () => {
    const { summary, ids } = await batch('politica-autocracia');
    expect(summary.completedRuns).toBe(10);

    // Sem domínio em política; todo mundo roda até o fim
    expect(summary.dominationRate).toBe(0);
    expect(summary.medianDominatedAt).toBeNull();

    // A autocracia cai: há golpes, e a média bate com os mundos
    expect(summary.coupsPerRun).toBeGreaterThan(0);
    expect(summary.coupsPerRun).toBeCloseTo(mean(summary.outcomes.map((o) => o.eventCounts.coup)), 2);
    expect(summary.electionsPerRun).toBe(summary.avgEventCounts.election);

    // Cada ciclo tem no máximo um grupo no poder
    for (const o of summary.outcomes) {
      expect(sum(o.leaderTerms)).toBeLessThanOrEqual(o.endGeneration);
    }
    const power = sum(summary.powerShareBySpecies);
    expect(power).toBeGreaterThan(0.5);
    expect(power).toBeLessThanOrEqual(1.0001);
    // O clã começa no trono, então governa parte do tempo
    expect(summary.powerShareBySpecies.cla).toBeGreaterThan(0);
    // Mais de um grupo passa pelo poder ao longo dos golpes
    expect(ids.filter((id) => summary.powerShareBySpecies[id] > 0).length).toBeGreaterThan(1);

    // Riqueza: fatias somam 1, e a métrica principal é a riqueza
    expect(sum(summary.wealthShareBySpecies)).toBeCloseTo(1, 2);
    expect(summary.avgMetricShareBySpecies).toEqual(summary.wealthShareBySpecies);
    expect(summary.avgGini).toBeGreaterThan(0);
    expect(summary.avgTop10Share).toBeGreaterThan(0.1);
  });
});
