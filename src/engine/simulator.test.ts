import { describe, expect, it } from 'vitest';
import { PRESETS } from './presets';
import { SimulationEngine, runBatchMonteCarlo } from './simulator';

describe('SimulationEngine — validação científica dos mundos', () => {
  it('Mundo 1 (sem memória): briguentos dominam e extinguem bonzinhos na imensa maioria dos testes', async () => {
    const preset = PRESETS.find((p) => p.id === 'mundo-1')!;
    const summary = await runBatchMonteCarlo(
      { ...preset.rules, seed: 42 },
      preset.species,
      40,
      70,
    );
    const briguentoWins = summary.winsBySpecies['briguento'] || 0;
    expect(briguentoWins).toBeGreaterThanOrEqual(35);
    expect(summary.avgFinalAlive).toBeLessThan(65); // Tragédia dos comuns: cai de 80 para ~45
  });

  it('Mundo 2 (10 rodadas, memória): Olho por Olho derruba briguentos e salva bonzinhos', async () => {
    const preset = PRESETS.find((p) => p.id === 'mundo-2')!;
    const summary = await runBatchMonteCarlo(
      { ...preset.rules, seed: 101 },
      preset.species,
      40,
      45,
    );
    const tftWins = summary.winsBySpecies['olho_por_olho'] || 0;
    expect(tftWins).toBeGreaterThanOrEqual(32);
    expect(summary.extinctionCountBySpecies['briguento']).toBeGreaterThanOrEqual(30);
  });

  it('Mundo 3 (5% de erro): Generoso vence Olho por Olho de lavada', async () => {
    const preset = PRESETS.find((p) => p.id === 'mundo-3')!;
    const summary = await runBatchMonteCarlo(
      { ...preset.rules, seed: 202 },
      preset.species,
      40,
      65,
    );
    const genWins = summary.winsBySpecies['generoso'] || 0;
    expect(genWins).toBeGreaterThanOrEqual(34);
  });

  it('Mundo 4 (mutação + erro por 400 gerações): mantém diversidade com Generosos/Bonzinhos dominando e briguentos minoritários', () => {
    const preset = PRESETS.find((p) => p.id === 'mundo-4')!;
    const eng = new SimulationEngine({ ...preset.rules, seed: 777 }, preset.species);
    let genSum = 0;
    let briguentoSum = 0;
    let totalSum = 0;
    for (let i = 0; i < 400; i++) {
      const f = eng.stepGenerationSync();
      genSum += (f.snapshot.counts['generoso'] || 0) + (f.snapshot.counts['bonzinho'] || 0);
      briguentoSum += f.snapshot.counts['briguento'] || 0;
      totalSum += f.snapshot.totalAlive;
    }
    expect(genSum / totalSum).toBeGreaterThan(0.5);
    expect(briguentoSum / totalSum).toBeLessThan(0.25);
  });

  it('Economia dos R$ 100: desigualdade (Gini) cresce a partir de igualdade perfeita (Gini 0)', () => {
    const preset = PRESETS.find((p) => p.id === 'economia-100')!;
    const eng = new SimulationEngine({ ...preset.rules, seed: 99 }, preset.species);
    expect(eng.history[0].gini).toBe(0);
    for (let i = 0; i < 60; i++) {
      eng.stepGenerationSync();
    }
    const last = eng.history[eng.history.length - 1];
    expect(last.gini).toBeGreaterThan(0.2);
    expect(last.top10Share).toBeGreaterThan(0.2);
  });

  it('stepGenerationAsync invoca aiDecider e registra pensamentos da IA', async () => {
    const preset = PRESETS.find((p) => p.id === 'arena-ia')!;
    const eng = new SimulationEngine({ ...preset.rules, seed: 55 }, preset.species);
    let calls = 0;
    const frame = await eng.stepGenerationAsync(async (items) => {
      calls += items.length;
      return items.map((it) => ({
        requestId: it.requestId,
        action: it.roundIndex === 0 ? 'cooperate' : 'defect',
        thought: `Decisão teste rodada ${it.roundIndex + 1}`,
        model: 'mock/test',
      }));
    });
    expect(calls).toBeGreaterThan(0);
    expect(frame.snapshot.aiThoughts.length).toBeGreaterThan(0);
    expect(frame.snapshot.aiThoughts[0].thought).toContain('Decisão teste');
  });
});
