import { describe, expect, it } from 'vitest';
import { PRESETS } from './presets';
import { SimulationEngine } from './simulator';

describe('Invariantes do motor de simulação', () => {
  it('reset() com semente fixa repete exatamente a mesma história', () => {
    for (const presetId of ['mundo-4', 'economia-100', 'sistemas-isolados']) {
      const preset = PRESETS.find((p) => p.id === presetId)!;
      const eng = new SimulationEngine({ ...preset.rules, seed: 12345 }, preset.species);
      for (let i = 0; i < 20; i++) eng.stepGenerationSync();
      const firstHistory = structuredClone(eng.history);
      const firstAgents = structuredClone(eng.agents);

      eng.reset();
      for (let i = 0; i < 20; i++) eng.stepGenerationSync();

      expect(eng.history, presetId).toEqual(firstHistory);
      expect(eng.agents, presetId).toEqual(firstAgents);
    }
  });
});
