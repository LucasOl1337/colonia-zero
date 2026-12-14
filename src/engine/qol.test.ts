import { describe, expect, it } from 'vitest';
import { configFromPreset, sanitizeConfig } from './configStore';
import { PRESETS } from './presets';
import { buildSave, parseSave, saveToJson } from './saveState';
import { DEFAULT_SETTINGS, nextSpeed, sanitizeSettings, SPEED_OPTIONS } from './settings';
import { SimulationEngine } from './simulator';
import type { GenerationSnapshot } from './types';

const AI = { enabled: false, defaultModel: '' };

function strip(h: GenerationSnapshot[]) {
  // Pensamentos de IA têm ids com relógio; o resto tem de bater exatamente
  return h.map(({ aiThoughts: _t, ...rest }) => rest);
}

function run(presetId: string, seed: number, gens: number) {
  const p = PRESETS.find((x) => x.id === presetId)!;
  const eng = new SimulationEngine({ ...p.rules, seed }, p.species);
  for (let g = 0; g < gens && eng.agents.length > 0; g++) eng.stepGenerationSync();
  return eng;
}

describe('Determinismo por semente', () => {
  // Um cenário de cada família, mais os novos
  const ids = [
    'mundo-4',
    'pd-torneio',
    'falcao-pomba',
    'epidemia-confianca',
    'economia-100',
    'economia-impostos',
    'bens-publicos-punicao',
    'dominio-imperios',
    'migracao-territorios',
    'debate-polarizacao',
    'politica-autocracia',
    'arena-ia-politica',
  ];
  for (const id of ids) {
    it(`${id}: mesma semente, mesma história; semente diferente, outra história`, () => {
      const a = run(id, 4242, 60);
      const b = run(id, 4242, 60);
      expect(strip(a.history)).toEqual(strip(b.history));
      expect(a.agents).toEqual(b.agents);
      const c = run(id, 9001, 60);
      expect(strip(c.history)).not.toEqual(strip(a.history));
    });
  }
});

describe('Salvar e carregar estado', () => {
  for (const id of ['mundo-4', 'dominio-imperios', 'politica-democracia', 'debate-regular-ia', 'bens-publicos-punicao']) {
    it(`${id}: carregar continua exatamente igual a não ter parado`, () => {
      const p = PRESETS.find((x) => x.id === id)!;
      const straight = run(id, 77, 70);

      const half = run(id, 77, 30);
      const cfg = configFromPreset(p, AI);
      const text = saveToJson(buildSave(cfg, half, []));
      const { engine: loaded, save } = parseSave(text);
      expect(save.config.name).toBe(p.name);
      expect(loaded.generation).toBe(30);
      for (let g = 0; g < 40 && loaded.agents.length > 0; g++) loaded.stepGenerationSync();

      expect(strip(loaded.history)).toEqual(strip(straight.history));
      expect(loaded.agents).toEqual(straight.agents);
      expect(loaded.spotOwners).toEqual(straight.spotOwners);
    });
  }

  it('recusa arquivo que não é estado salvo', () => {
    expect(() => parseSave('{"app":"colonia-zero","rules":{}}')).toThrow(/não é um estado salvo/);
    expect(() => parseSave('nada')).toThrow(/JSON válido/);
  });
});

describe('Cenários novos', () => {
  const byId = (id: string) => PRESETS.find((p) => p.id === id);

  it('existem e têm descrição, duração e grupos ativos', () => {
    for (const id of [
      'pd-torneio',
      'falcao-pomba',
      'epidemia-confianca',
      'economia-impostos',
      'bens-publicos-punicao',
      'migracao-territorios',
      'arena-ia-politica',
    ]) {
      const p = byId(id);
      expect(p, id).toBeDefined();
      expect(p!.tagline.length).toBeGreaterThan(20);
      expect(p!.recommendedGenerations).toBeGreaterThan(0);
      expect(p!.species.filter((s) => s.enabled && s.initialCount > 0).length).toBeGreaterThanOrEqual(3);
    }
  });

  it('ids de preset são únicos', () => {
    const ids = PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('Torneio do Dilema: 7 estratégias diferentes e cooperadoras condicionais sobrevivem', () => {
    const p = byId('pd-torneio')!;
    expect(new Set(p.species.map((s) => s.behavior)).size).toBe(7);
    let reciprocal = 0;
    let total = 0;
    for (const seed of [1, 2, 3, 4]) {
      const e = run('pd-torneio', seed, 150);
      const last = e.history[e.history.length - 1];
      reciprocal += (last.counts.pavlov ?? 0) + (last.counts.olho_por_olho ?? 0) + (last.counts.generoso ?? 0) + (last.counts.rancoroso ?? 0);
      total += last.totalAlive;
      // Quem sempre trai não domina um torneio com memória
      expect(last.counts.briguento ?? 0).toBeLessThan(last.totalAlive * 0.2);
    }
    expect(reciprocal / total).toBeGreaterThan(0.75);
  });

  it('Falcão e Pomba: os dois tipos tendem a coexistir (equilíbrio misto)', () => {
    let both = 0;
    for (const seed of [2, 3, 5, 8, 13]) {
      const e = run('falcao-pomba', seed, 150);
      const last = e.history[e.history.length - 1];
      if ((last.counts.briguento ?? 0) > 0 && (last.counts.bonzinho ?? 0) > 0) both++;
    }
    expect(both).toBeGreaterThanOrEqual(3);
  });

  it('Bens públicos: fiscalização forte reduz a vantagem do carona', () => {
    const p = byId('bens-publicos-punicao')!;
    const gap = (enforcement: number) => {
      const species = p.species.map((s) => ({ ...s, platform: { ...s.platform!, enforcement } }));
      let ratio = 0;
      for (const seed of [1, 2, 3]) {
        const e = new SimulationEngine({ ...p.rules, seed }, species);
        for (let g = 0; g < 120; g++) e.stepGenerationSync();
        const s = e.history[e.history.length - 1];
        const per = (id: string) => s.wealthBySpecies[id] / Math.max(1, s.counts[id]);
        ratio += per('caronas') / Math.max(1, per('contribuintes'));
      }
      return ratio / 3;
    };
    expect(gap(0.85)).toBeLessThan(gap(0.1) * 0.5);
  });

  it('Imposto e Redistribuição: há troca de governo pelo voto', () => {
    const e = run('economia-impostos', 3, 150);
    const leaders = new Set(e.history.map((h) => h.government?.leaderSpeciesId).filter(Boolean));
    expect(leaders.size).toBeGreaterThanOrEqual(2);
  });

  it('Migração: o mapa termina ocupado e alguém se integra a outro povo', () => {
    const e = run('migracao-territorios', 1, 150);
    const conversions = e.history.reduce((n, h) => n + h.conversions, 0);
    const last = e.history[e.history.length - 1];
    const owned = Object.values(last.territoryBySpecies).reduce((a, b) => a + b, 0);
    expect(conversions).toBeGreaterThan(0);
    expect(owned).toBeGreaterThan(30);
  });

  it('Arena de IA política: GPT, Claude e Gemini, cada um com seu modelo', () => {
    const p = byId('arena-ia-politica')!;
    const ai = p.species.filter((s) => s.behavior === 'ai-agent');
    expect(ai.map((s) => s.id).sort()).toEqual(['ia_claude', 'ia_codex', 'ia_gemini']);
    expect(new Set(ai.map((s) => s.aiModel)).size).toBe(3);
    // Sem IA ao vivo, roda pela regra local e elege alguém
    const e = run('arena-ia-politica', 5, 40);
    expect(e.history.some((h) => h.government?.leaderSpeciesId)).toBe(true);
  });
});

describe('Configuração e preferências', () => {
  it('preset leva a duração recomendada e ela sobrevive a exportar/importar', () => {
    const p = PRESETS.find((x) => x.id === 'pd-torneio')!;
    const cfg = configFromPreset(p, AI);
    expect(cfg.generations).toBe(p.recommendedGenerations);
    const back = sanitizeConfig(JSON.parse(JSON.stringify({ ...cfg, generations: 333 })));
    expect(back.generations).toBe(333);
  });

  it('preferências inválidas voltam ao padrão', () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    const s = sanitizeSettings({ quality: 'ultra', volume: 9, advanceN: -5, startSpeed: 7, sound: false });
    expect(s.quality).toBe(DEFAULT_SETTINGS.quality);
    expect(s.volume).toBe(1);
    expect(s.advanceN).toBe(1);
    expect(s.startSpeed).toBe(DEFAULT_SETTINGS.startSpeed);
    expect(s.sound).toBe(false);
  });

  it('velocidade vai de 0,5× até a máxima', () => {
    expect(SPEED_OPTIONS[0]).toBe(0.5);
    expect(nextSpeed(SPEED_OPTIONS[SPEED_OPTIONS.length - 1], 1)).toBe(SPEED_OPTIONS[SPEED_OPTIONS.length - 1]);
    expect(nextSpeed(0.5, -1)).toBe(0.5);
    expect(nextSpeed(1, 1)).toBe(2);
  });
});
