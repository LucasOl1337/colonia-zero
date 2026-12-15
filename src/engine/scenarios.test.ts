import { describe, expect, it } from 'vitest';
import { PRESETS, aiGroup } from './presets';
import { makeRules, normalizeRules, POLICY_PRESETS, switchScenario } from './scenarios';
import { SimulationEngine, runBatchMonteCarlo } from './simulator';
import type { AiDecisionRequestItem, AiDecisionResult, SimulationRules, SpeciesConfig, WorldEvent } from './types';

function preset(id: string) {
  const found = PRESETS.find((p) => p.id === id);
  if (!found) throw new Error(`preset ${id} não existe`);
  return found;
}

function group(id: string, behavior: SpeciesConfig['behavior'], initialCount: number, extra: Partial<SpeciesConfig> = {}): SpeciesConfig {
  return {
    id,
    name: id,
    shortDesc: '',
    color: '#888888',
    accessory: 'none',
    behavior,
    initialCount,
    enabled: true,
    ...extra,
  };
}

function run(engine: SimulationEngine, generations: number): WorldEvent[] {
  const events: WorldEvent[] = [];
  for (let g = 0; g < generations; g++) events.push(...engine.stepGenerationSync().events);
  return events;
}

describe('presets', () => {
  it('todo preset roda algumas gerações sem quebrar e tem categoria', () => {
    for (const p of PRESETS) {
      expect(p.category, p.id).toBeTruthy();
      const engine = new SimulationEngine({ ...p.rules, seed: 7 }, p.species);
      for (let g = 0; g < 6; g++) {
        const frame = engine.stepGenerationSync();
        expect(frame.snapshot.totalAlive, p.id).toBeGreaterThan(0);
        expect(frame.spotOwners.length, p.id).toBe(Math.max(4, p.rules.foodSpots));
      }
    }
  });

  it('regras antigas ou parciais são completadas sem trocar o cenário', () => {
    const old = { scenario: 'economy-100', foodSpots: 20, roundsPerEncounter: 3, errorRate: 0, mutationRate: 0, maxPopulation: 80 } as unknown as SimulationRules;
    const fixed = normalizeRules(old);
    expect(fixed.scenario).toBe('economy-100');
    expect(fixed.foodSpots).toBe(20);
    expect(fixed.territory.initialPower).toBeGreaterThan(0);
    expect(fixed.vocab.coopLabel).toBe('Negociar justo');
    expect(switchScenario(fixed, 'debate').vocab.coopLabel).toBe('Dialogar');
  });
});

describe('domínio de território', () => {
  it('facção que só ataca toma a ilha de pacifistas, mas saque sem batalha não mata ninguém', () => {
    const rules = makeRules('territory', { foodSpots: 20, roundsPerEncounter: 3, maxPopulation: 60, seed: 11 });
    const engine = new SimulationEngine(rules, [
      group('imperio', 'always-defect', 12),
      group('mercadores', 'always-cooperate', 12),
    ]);
    let deaths = 0;
    const events: WorldEvent[] = [];
    for (let g = 0; g < 40; g++) {
      const frame = engine.stepGenerationSync();
      deaths += frame.diedAgentIds.length;
      events.push(...frame.events);
      expect(frame.snapshot.totalAlive).toBeLessThanOrEqual(60);
      for (const owner of frame.spotOwners) expect([null, 'imperio', 'mercadores']).toContain(owner);
    }
    const last = engine.history[engine.history.length - 1];
    expect(deaths).toBe(0);
    expect(last.counts.mercadores).toBeGreaterThanOrEqual(12);
    expect(last.territoryBySpecies.imperio).toBeGreaterThanOrEqual(15);
    expect(last.dominantSpeciesId).toBe('imperio');
    expect(events.some((e) => e.kind === 'domination' && e.speciesId === 'imperio')).toBe(true);
  });

  it('batalhas assimilam e matam, e a mesma facção não se ataca', () => {
    const p = preset('dominio-imperios');
    const engine = new SimulationEngine({ ...p.rules, seed: 3 }, p.species);
    let conversions = 0;
    let deaths = 0;
    for (let g = 0; g < 30; g++) {
      const frame = engine.stepGenerationSync();
      conversions += frame.convertedAgentIds.length;
      deaths += frame.diedAgentIds.length;
      for (const enc of frame.encounters) {
        if (enc.agentBId !== null && enc.speciesAId === enc.speciesBId) {
          expect(enc.rounds.every((r) => r.outcome === 'coop-coop')).toBe(true);
        }
      }
    }
    expect(conversions).toBeGreaterThan(5);
    expect(deaths).toBeGreaterThan(5);
  });

  it('o lote aponta vencedor por território', async () => {
    const p = preset('dominio-invasao');
    const summary = await runBatchMonteCarlo({ ...p.rules, seed: 5 }, p.species, 6, 60);
    expect(summary.completedRuns).toBe(6);
    const wins = Object.values(summary.winsBySpecies).reduce((a, b) => a + b, 0);
    expect(wins).toBe(6);
  });
});

describe('debate', () => {
  it('ninguém nasce nem morre; indecisos mudam de bancada e forma-se consenso', () => {
    const rules = makeRules('debate', { foodSpots: 20, roundsPerEncounter: 4, seed: 9 });
    const engine = new SimulationEngine(rules, [
      group('pro', 'tit-for-tat', 14, { persuasion: 0.7, stubbornness: 0.4 }),
      group('indecisos', 'always-cooperate', 20, { persuasion: 0.2, stubbornness: 0.05, initialConviction: 0.2 }),
    ]);
    const events = run(engine, 40);
    const last = engine.history[engine.history.length - 1];
    expect(last.totalAlive).toBe(34);
    expect(last.counts.pro).toBeGreaterThan(27);
    expect(last.dominantSpeciesId).toBe('pro');
    expect(events.some((e) => e.kind === 'consensus')).toBe(true);
    expect(engine.history.reduce((acc, s) => acc + s.conversions, 0)).toBeGreaterThan(10);
  });

  it('quem só ataca não é convencido', () => {
    const p = preset('debate-polarizacao');
    const engine = new SimulationEngine({ ...p.rules, seed: 2 }, p.species);
    run(engine, 60);
    const last = engine.history[engine.history.length - 1];
    expect(last.counts.militantes_a).toBeGreaterThanOrEqual(18);
    expect(last.counts.militantes_b).toBeGreaterThanOrEqual(18);
    expect(last.counts.centro).toBeLessThan(22);
    expect(last.totalAlive).toBe(58);
  });
});

describe('política', () => {
  it('democracia elege um líder a cada mandato e o governo arrecada', () => {
    const p = preset('politica-democracia');
    const engine = new SimulationEngine({ ...p.rules, seed: 4 }, p.species);
    const events = run(engine, 40);
    const elections = events.filter((e) => e.kind === 'election');
    expect(elections.map((e) => e.generation)).toEqual([1, 9, 17, 25, 33]);
    const gov = engine.history[engine.history.length - 1].government;
    expect(gov).not.toBeNull();
    expect(gov!.regime).toBe('democracia');
    expect(gov!.lastRevenue).toBeGreaterThan(0);
    expect(gov!.approval).toBeGreaterThan(0);
    expect(gov!.approval).toBeLessThanOrEqual(1);
    const share = Object.values(gov!.lastVoteShare).reduce((a, b) => a + b, 0);
    expect(share).toBeCloseTo(1, 1);
    expect(engine.agents.filter((a) => a.isLeader).length).toBe(1);
    expect(engine.history[engine.history.length - 1].totalAlive).toBe(62);
  });

  it('autocracia que governa para si cai por golpe', () => {
    const p = preset('politica-autocracia');
    const engine = new SimulationEngine({ ...p.rules, seed: 1 }, p.species);
    const events = run(engine, 80);
    expect(engine.history[1].government?.leaderSpeciesId).toBe('cla');
    const coup = events.find((e) => e.kind === 'coup');
    expect(coup).toBeDefined();
    const gov = engine.history[engine.history.length - 1].government!;
    expect(gov.coups).toBeGreaterThanOrEqual(1);
    expect(gov.leaderSpeciesId).not.toBe('cla');
  });

  it('anarquia não tem governo e concentra mais riqueza que a democracia', () => {
    const p = preset('politica-democracia');
    const democracy = new SimulationEngine({ ...p.rules, seed: 6 }, p.species);
    const anarchy = new SimulationEngine(
      { ...p.rules, seed: 6, politics: { ...p.rules.politics, regime: 'anarquia' } },
      p.species,
    );
    run(democracy, 120);
    run(anarchy, 120);
    const dem = democracy.history[democracy.history.length - 1];
    const ana = anarchy.history[anarchy.history.length - 1];
    expect(ana.government).toBeNull();
    expect(ana.gini).toBeGreaterThan(dem.gini);
  });

  it('agentes de IA votam, e o líder de IA escolhe a plataforma', async () => {
    const rules = makeRules('politics', {
      foodSpots: 10,
      roundsPerEncounter: 2,
      seed: 21,
      politics: { regime: 'democracia', termLength: 3, loyalty: 0, aiLeaderChoosesPolicy: true },
    });
    const species = [
      aiGroup('codex', 6, { platform: { ...POLICY_PRESETS[0] } }),
      aiGroup('claude', 6, { platform: { ...POLICY_PRESETS[1] } }),
    ];
    const engine = new SimulationEngine(rules, species);
    const kinds = new Set<string>();
    const decider = async (items: AiDecisionRequestItem[]): Promise<AiDecisionResult[]> =>
      items.map((item) => {
        kinds.add(item.kind);
        expect(item.situation.length).toBeGreaterThan(40);
        expect(item.options.length).toBeGreaterThanOrEqual(2);
        let choice = 'cooperate';
        if (item.kind === 'vote') choice = 'ia_claude';
        if (item.kind === 'policy') choice = 'p5';
        return { requestId: item.requestId, choice, thought: `escolhi ${choice}`, model: 'mock' };
      });

    const frame = await engine.stepGenerationAsync(decider);
    expect(kinds).toEqual(new Set(['vote', 'policy', 'move']));
    expect(frame.snapshot.government?.leaderSpeciesId).toBe('ia_claude');
    expect(frame.snapshot.government?.platform?.name).toBe(POLICY_PRESETS[5].name);
    expect(frame.events.map((e) => e.kind)).toEqual(['election', 'policy']);
    const thoughtKinds = new Set(frame.snapshot.aiThoughts.map((t) => t.kind));
    expect(thoughtKinds).toEqual(new Set(['vote', 'policy', 'move']));
    expect(frame.snapshot.cooperations).toBeGreaterThan(0);
  });
});

/** Roda um preset inteiro (gerações recomendadas) com uma semente e junta o que aconteceu. */
function runPreset(id: string, seed: number) {
  const p = preset(id);
  const engine = new SimulationEngine({ ...p.rules, seed }, p.species);
  const events: WorldEvent[] = [];
  const leaderGens: Record<string, number> = {};
  const giniDeltaByLeader: Record<string, number> = {};
  const conversionsByGen: number[] = [];
  let prevGini = 0;
  for (let g = 0; g < p.recommendedGenerations; g++) {
    const frame = engine.stepGenerationSync();
    events.push(...frame.events);
    conversionsByGen.push(frame.snapshot.conversions);
    const leader = frame.snapshot.government?.leaderSpeciesId;
    if (leader) {
      leaderGens[leader] = (leaderGens[leader] ?? 0) + 1;
      giniDeltaByLeader[leader] = (giniDeltaByLeader[leader] ?? 0) + frame.snapshot.gini - prevGini;
    }
    prevGini = frame.snapshot.gini;
  }
  const last = engine.history[engine.history.length - 1];
  const share = (id: string) => (last.wealthBySpecies[id] ?? 0) / Math.max(1, last.totalWealth);
  return { p, engine, events, last, leaderGens, giniDeltaByLeader, conversionsByGen, share };
}

const SEEDS = [101, 202, 303, 404, 505, 606, 707, 808];

describe('presets de histórias (domínio, debate, política e IA)', () => {
  it('Guerra Fria: os neutros quase sempre somem e um bloco chega a dominar o mundo', () => {
    const runs = SEEDS.slice(0, 6).map((s) => runPreset('dominio-guerra-fria', s));
    expect(runs.filter((r) => r.last.counts.nao_alinhados === 0).length).toBeGreaterThanOrEqual(4);
    expect(runs.some((r) => r.events.some((e) => e.kind === 'domination'))).toBe(true);
    expect(runs.some((r) => r.last.counts.bloco_oeste > 0 && r.last.counts.bloco_leste > 0)).toBe(true);
  });

  it('Davi contra Golias: o azarão às vezes toma a ilha, às vezes some', () => {
    const winners = SEEDS.map((s) => runPreset('dominio-davi-golias', s).last.dominantSpeciesId);
    expect(winners).toContain('davi');
    expect(winners).toContain('golias');
  });

  it('Fake news vs. checagem: a família escolhe lado, boateiros nunca mudam e os checadores às vezes ganham a maioria', () => {
    const runs = SEEDS.map((s) => runPreset('debate-fake-news', s));
    for (const r of runs) {
      expect(r.last.counts.indecisos).toBe(0);
      expect(r.last.counts.boateiros).toBeGreaterThanOrEqual(12);
    }
    expect(runs.some((r) => r.events.some((e) => e.kind === 'consensus' && e.speciesId === 'checadores'))).toBe(true);
  });

  it('Câmara de eco: as conversões acontecem no começo e depois as bolhas congelam', () => {
    const runs = SEEDS.slice(0, 6).map((s) => runPreset('debate-camara-eco', s));
    for (const r of runs) {
      const early = r.conversionsByGen.slice(0, 15).reduce((a, b) => a + b, 0);
      const late = r.conversionsByGen.slice(-40).reduce((a, b) => a + b, 0);
      expect(early).toBeGreaterThanOrEqual(15);
      expect(late).toBeLessThan(early);
    }
    const frozen = runs.filter((r) => r.last.dominantSpeciesId === null && r.last.avgConviction > 0.75);
    expect(frozen.length).toBeGreaterThanOrEqual(4);
  });

  it('Revolução sem fim: o trono cai várias vezes e passa por mais de um grupo', () => {
    for (const s of SEEDS.slice(0, 4)) {
      const r = runPreset('politica-revolucao', s);
      const coups = r.events.filter((e) => e.kind === 'coup');
      expect(coups.length).toBeGreaterThanOrEqual(3);
      expect(new Set(coups.map((e) => e.speciesId)).size).toBeGreaterThanOrEqual(2);
    }
  });

  it('Oligarquia: os barões governam a maior parte do tempo e concentram a riqueza', () => {
    for (const s of SEEDS.slice(0, 4)) {
      const r = runPreset('politica-oligarquia', s);
      expect(r.leaderGens.baroes ?? 0).toBeGreaterThan(r.p.recommendedGenerations / 2);
      expect(r.share('baroes')).toBeGreaterThan(0.5);
      expect(r.last.gini).toBeGreaterThan(0.5);
    }
  });

  it('Tecnocracia vs. populismo: os dois lados chegam ao poder e a desigualdade sobe mais com os técnicos', () => {
    let tecDelta = 0;
    let tecGens = 0;
    let popDelta = 0;
    let popGens = 0;
    for (const s of SEEDS.slice(0, 6)) {
      const r = runPreset('politica-tecnocracia-populismo', s);
      expect(r.leaderGens.tecnocratas ?? 0).toBeGreaterThan(0);
      expect(r.leaderGens.populistas ?? 0).toBeGreaterThan(0);
      tecDelta += r.giniDeltaByLeader.tecnocratas ?? 0;
      tecGens += r.leaderGens.tecnocratas ?? 0;
      popDelta += r.giniDeltaByLeader.populistas ?? 0;
      popGens += r.leaderGens.populistas ?? 0;
    }
    expect(tecDelta / tecGens).toBeGreaterThan(popDelta / popGens);
  });

  it('Sorteio de Atenas: vários grupos são sorteados, inclusive os oportunistas', () => {
    const drawn = new Set<string>();
    let corrupt = 0;
    for (const s of SEEDS.slice(0, 4)) {
      const r = runPreset('politica-sorteio', s);
      for (const id of Object.keys(r.leaderGens)) drawn.add(id);
      corrupt += r.leaderGens.clientelistas ?? 0;
      expect(r.events.filter((e) => e.kind === 'election').length).toBe(24);
    }
    expect(drawn.size).toBeGreaterThanOrEqual(3);
    expect(corrupt).toBeGreaterThan(0);
  });

  it('Tribos: só as duas tribos grandes governam e a menor fica mais pobre do que o seu tamanho', () => {
    const rulers = new Set<string>();
    for (const s of SEEDS.slice(0, 4)) {
      const r = runPreset('politica-tribos', s);
      for (const id of Object.keys(r.leaderGens)) rulers.add(id);
      expect(r.share('tribo_deserto')).toBeLessThan(8 / 56);
    }
    expect([...rulers].sort()).toEqual(['tribo_rio', 'tribo_serra']);
  });

  it('Renda básica: o partido ganha eleições e a desigualdade cai quando ele governa', () => {
    let rbDelta = 0;
    let otherDelta = 0;
    let rbGens = 0;
    for (const s of SEEDS.slice(0, 6)) {
      const r = runPreset('economia-renda-basica', s);
      rbGens += r.leaderGens.renda_basica ?? 0;
      for (const [id, d] of Object.entries(r.giniDeltaByLeader)) {
        if (id === 'renda_basica') rbDelta += d;
        else otherDelta += d;
      }
    }
    expect(rbGens).toBeGreaterThan(0);
    expect(rbDelta).toBeLessThan(0);
    expect(otherDelta).toBeGreaterThan(0);
  });

  it('IAs no Trono: sem IA ao vivo, o imperador desvia, perde aprovação e cai num golpe', () => {
    const r = runPreset('ia-trono', 101);
    expect(r.engine.history[1].government?.leaderSpeciesId).toBe('ia_grok');
    expect(r.events.some((e) => e.kind === 'coup')).toBe(true);
    expect(r.last.government?.leaderSpeciesId).not.toBe('ia_grok');
  });

  it('IAs com personas: a plateia é convencida e as bancadas mudam de tamanho', () => {
    const r = runPreset('ia-debate-personas', 101);
    expect(r.last.counts.indecisos).toBe(0);
    expect(r.conversionsByGen.reduce((a, b) => a + b, 0)).toBeGreaterThan(12);
  });

  it('presets com IA ao vivo usam grupos pequenos (no máximo 6 agentes por modelo)', () => {
    // Em "Sociedades" a IA governa a sociedade inteira com uma chamada por mandato
    for (const p of PRESETS.filter((x) => x.rules.scenario !== 'societies')) {
      for (const s of p.species) {
        if (s.behavior === 'ai-agent' && s.enabled) expect(s.initialCount, `${p.id}/${s.id}`).toBeLessThanOrEqual(6);
      }
    }
  });

  it('ids de grupo são únicos dentro de cada preset', () => {
    for (const p of PRESETS) {
      const ids = p.species.map((s) => s.id);
      expect(new Set(ids).size, p.id).toBe(ids.length);
    }
  });
});

describe('IA no debate', () => {
  it('o quanto a IA diz ter sido convencida pesa na perda de convicção', async () => {
    const make = (persuaded: number) => {
      const rules = makeRules('debate', { foodSpots: 4, roundsPerEncounter: 3, seed: 30 });
      const engine = new SimulationEngine(rules, [
        aiGroup('claude', 4, { persuasion: 0.5, stubbornness: 0.2 }),
        aiGroup('grok', 4, { persuasion: 0.5, stubbornness: 0.2 }),
      ]);
      const decider = async (items: AiDecisionRequestItem[]): Promise<AiDecisionResult[]> =>
        items.map((item) => ({
          requestId: item.requestId,
          choice: 'cooperate',
          thought: 'argumento',
          persuaded,
          model: 'mock',
        }));
      return { engine, decider };
    };
    const open = make(10);
    const closed = make(0);
    for (let g = 0; g < 3; g++) {
      await open.engine.stepGenerationAsync(open.decider);
      await closed.engine.stepGenerationAsync(closed.decider);
    }
    const lastOpen = open.engine.history[open.engine.history.length - 1];
    const lastClosed = closed.engine.history[closed.engine.history.length - 1];
    const convOpen = open.engine.history.reduce((acc, s) => acc + s.conversions, 0);
    const convClosed = closed.engine.history.reduce((acc, s) => acc + s.conversions, 0);
    expect(convOpen).toBeGreaterThan(convClosed);
    expect(lastClosed.avgConviction).toBeGreaterThan(0);
    expect(lastOpen.totalAlive).toBe(8);
  });
});
