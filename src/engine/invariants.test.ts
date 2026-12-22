import { describe, expect, it } from 'vitest';
import { configFromPreset, exportConfigJson, importConfigJson } from './configStore';
import { PRESETS } from './presets';
import { buildSave, parseSave, saveToJson } from './saveState';
import { makeRules } from './scenarios';
import { SimulationEngine } from './simulator';
import { systemPreset } from './societies';
import type { SpeciesConfig } from './types';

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

  it('sociedades: comércio de comida com vários parceiros nunca exporta mais do que existe', () => {
    const baseSys = { ...systemPreset('Capitalismo'), tradeOpenness: 1, exitFreedom: 0, militarism: 0, aggression: 0 };
    const mk = (id: string, initialCount: number): SpeciesConfig => ({
      id,
      name: id,
      shortDesc: '',
      color: '#888888',
      accessory: 'none',
      behavior: 'always-cooperate',
      initialCount,
      enabled: true,
      system: { ...baseSys },
    });
    // Uma sociedade pequena com excedente e seis sociedades populosas em déficit de comida
    const species = [
      mk('exp', 6),
      mk('imp1', 250),
      mk('imp2', 250),
      mk('imp3', 250),
      mk('imp4', 250),
      mk('imp5', 250),
      mk('imp6', 250),
    ];
    const eng = new SimulationEngine(
      makeRules('societies', {
        foodSpots: 28,
        maxPopulation: 1600,
        seed: 7,
        societies: {
          contactYear: 3,
          valleyShare: 0,
          allowTrade: true,
          allowMigration: false,
          allowWar: false,
        },
      }),
      species,
    );
    let sawExport = false;
    for (let y = 0; y < 5; y++) {
      const popBefore: Record<string, number> = {};
      for (const sp of species) popBefore[sp.id] = eng.agents.filter((a) => a.speciesId === sp.id).length;
      eng.stepGenerationSync();
      const expL = eng.lastSocietyLedger.exp;
      if (expL.foodExported > 0) sawExport = true;
      for (const [id, l] of Object.entries(eng.lastSocietyLedger)) {
        const availableAfterTrade = l.foodProduced + l.granaryBefore + l.foodImported - l.foodExported;
        const surplus = Math.max(0, l.foodProduced + l.granaryBefore - popBefore[id]);
        expect(Number.isFinite(availableAfterTrade), `${id} ano ${y + 1}`).toBe(true);
        expect(availableAfterTrade, `${id} ano ${y + 1} exportou mais comida do que tinha`).toBeGreaterThanOrEqual(0);
        expect(l.foodExported, `${id} ano ${y + 1} exportou além do excedente`).toBeLessThanOrEqual(surplus + 1e-6);
        expect(l.foodEaten + l.granaryBefore + l.granaryDelta, `${id} ano ${y + 1}`).toBeLessThanOrEqual(availableAfterTrade + 1e-6);
      }
    }
    expect(sawExport).toBe(true);
  });

  it('injectAgents ignora quantidade negativa ou NaN sem corromper contagem de população', () => {
    const preset = PRESETS.find((p) => p.id === 'mundo-1')!;
    const eng = new SimulationEngine({ ...preset.rules, seed: 42 }, preset.species);
    const spId = preset.species[0].id;
    const before = eng.history[0].counts[spId];
    const totalBefore = eng.history[0].totalAlive;

    expect(eng.injectAgents(spId, -50)).toEqual([]);
    expect(eng.history[0].counts[spId]).toBe(before);
    expect(eng.history[0].counts[spId]).toBeGreaterThanOrEqual(0);
    expect(eng.history[0].totalAlive).toBe(totalBefore);

    expect(eng.injectAgents(spId, Number.NaN)).toEqual([]);
    expect(Number.isNaN(eng.history[0].counts[spId])).toBe(false);
    expect(eng.history[0].counts[spId]).toBe(before);
  });

  it('importar JSON exportado de configuração e estado salvo não perde campos', () => {
    const ai = { enabled: true, defaultModel: 'cx/gpt-6-luna', routerId: 'hostinger' };
    for (const preset of PRESETS) {
      const cfg = {
        ...configFromPreset(preset, ai),
        seedAuto: true,
        rules: { ...preset.rules, seed: 42 },
      };
      const imported = importConfigJson(exportConfigJson(cfg));
      expect(imported, preset.id).toEqual(cfg);
    }

    const p = PRESETS.find((x) => x.id === 'politica-democracia')!;
    const cfg = { ...configFromPreset(p, ai), seedAuto: true, rules: { ...p.rules, seed: 77 } };
    const eng = new SimulationEngine(cfg.rules, cfg.species);
    for (let i = 0; i < 10; i++) eng.stepGenerationSync();
    const save = buildSave(cfg, eng, eng.recentEvents, 1700000000000);
    const { save: loadedSave, engine: loadedEngine } = parseSave(saveToJson(save));

    expect(loadedSave.config.seedAuto).toBe(true);
    expect(loadedEngine.rules.seed).toBe(77);
    expect(loadedEngine.exportState().rules.seed).toBe(77);
  });
});
