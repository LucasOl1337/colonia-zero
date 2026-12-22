import { describe, expect, it } from 'vitest';
import { PRESETS } from './presets';
import { makeRules } from './scenarios';
import { SimulationEngine, runBatchMonteCarlo } from './simulator';
import { SYSTEM_PRESETS, SocietyWorld, societyScores, systemPreset } from './societies';
import { societyBatchCsv, societyBatchHighlights } from './societyReport';
import type { AiDecisionRequestItem, EconomicSystem, SpeciesConfig } from './types';

const group = (id: string, sys: EconomicSystem, n = 30): SpeciesConfig => ({
  id,
  name: id,
  shortDesc: '',
  color: '#888888',
  accessory: 'none',
  behavior: 'always-cooperate',
  initialCount: n,
  enabled: true,
  system: { ...sys },
});

const three = () => [
  group('cap', systemPreset('Capitalismo')),
  group('com', systemPreset('Comunismo')),
  group('ana', systemPreset('Anarquismo')),
];

function run(contactYear: number, seed: number, years: number, species = three()) {
  const eng = new SimulationEngine(
    makeRules('societies', { foodSpots: 48, maxPopulation: 300, seed, societies: { contactYear } }),
    species,
  );
  const frames = [];
  for (let i = 0; i < years; i++) frames.push(eng.stepGenerationSync());
  return { eng, frames };
}

describe('Sociedades: motor de sistemas econômicos', () => {
  it('é determinístico pela semente (mesma semente, mesma história)', () => {
    const a = run(20, 77, 60);
    const b = run(20, 77, 60);
    expect(JSON.stringify(a.frames.map((f) => f.snapshot))).toBe(JSON.stringify(b.frames.map((f) => f.snapshot)));
    const c = run(20, 78, 60);
    expect(JSON.stringify(c.frames.at(-1)!.snapshot.societies)).not.toBe(JSON.stringify(a.frames.at(-1)!.snapshot.societies));
  });

  it('salvar e carregar no meio continua exatamente igual', () => {
    const full = run(15, 5, 50);
    const half = run(15, 5, 25);
    const restored = SimulationEngine.fromState(JSON.parse(JSON.stringify(half.eng.exportState())));
    let last = half.frames.at(-1)!;
    for (let i = 0; i < 25; i++) last = restored.stepGenerationSync();
    expect(JSON.stringify(last.snapshot.societies)).toBe(JSON.stringify(full.frames.at(-1)!.snapshot.societies));
  });

  it('invariantes: ninguém com riqueza negativa, terra conservada, contas fecham, métricas no intervalo', () => {
    const { eng, frames } = run(25, 11, 90);
    const spots = eng.spotOwners.length;
    for (const f of frames) {
      expect(f.spotOwners.length).toBe(spots);
      expect(f.spotLevels!.length).toBe(spots);
      for (const a of f.agentsAfter) {
        expect(a.wealth).toBeGreaterThanOrEqual(0);
        expect(Number.isFinite(a.wealth)).toBe(true);
        expect(a.fed!).toBeGreaterThanOrEqual(0);
        expect(a.fed!).toBeLessThanOrEqual(1.15 + 1e-9);
      }
      const s = f.snapshot.societies!;
      let territory = 0;
      let pop = 0;
      for (const m of Object.values(s)) {
        territory += m.territory;
        pop += m.population;
        for (const v of [m.gini, m.hungerRate, m.unrest, m.wellbeing]) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
        expect(m.tech).toBeGreaterThanOrEqual(1);
      }
      // Toda parcela tem dono único ou está livre; soma das terras não passa do total
      expect(territory).toBeLessThanOrEqual(spots);
      expect(territory).toBe(f.spotOwners.filter(Boolean).length);
      // População dos indicadores = agentes vivos
      expect(pop).toBe(f.snapshot.totalAlive);
      expect(f.snapshot.totalAlive).toBeLessThanOrEqual(eng.rules.maxPopulation);
    }
    // Contas do último ano: o que foi produzido tem destino (renda, tesouro, pesquisa, investimento, tributo)
    for (const l of Object.values(eng.lastSocietyLedger)) {
      const inflow = l.output + l.tradeGain + l.tributeIn;
      const outflow = l.incomes + l.research + l.publicInvested + l.treasuryDelta + l.tributeOut;
      if (inflow > 0) expect(Math.abs(inflow - outflow) / inflow).toBeLessThan(1e-6);
      // Comida: o que se comeu mais o estoque novo não passa do que havia (colheita + estoque + comércio)
      const had = l.foodProduced + l.granaryBefore + l.foodImported - l.foodExported;
      expect(l.foodEaten + l.granaryBefore + l.granaryDelta).toBeLessThanOrEqual(had + 1e-6);
    }
  });

  it('isoladas, nenhuma sociedade toca a terra da outra nem há migração ou guerra', () => {
    const { frames } = run(0, 3, 80);
    const first = frames[0].spotOwners;
    for (const f of frames) {
      expect(f.spotOwners).toEqual(first);
      expect(f.events.some((e) => e.kind === 'war' || e.kind === 'contact')).toBe(false);
      expect(f.convertedAgentIds.length).toBe(0);
    }
  });

  it('mecanismos: propriedade e incentivo concentram renda; piso de comida segura a fome; plano erra mais a alocação', () => {
    const { frames } = run(0, 21, 60);
    const avg = (id: string, key: 'gini' | 'gdpPerCapita' | 'hungerRate') =>
      frames.slice(10).reduce((s, f) => s + f.snapshot.societies![id][key], 0) / (frames.length - 10);
    expect(avg('cap', 'gini')).toBeGreaterThan(avg('ana', 'gini'));
    expect(avg('cap', 'gini')).toBeGreaterThan(avg('com', 'gini'));
    expect(avg('cap', 'gdpPerCapita')).toBeGreaterThan(avg('com', 'gdpPerCapita'));
    expect(avg('ana', 'hungerRate')).toBeLessThanOrEqual(avg('cap', 'hungerRate') + 0.02);
  });

  it('mudar um parâmetro muda o resultado: anarquismo com incentivo e investimento altos cresce mais', () => {
    const base = systemPreset('Anarquismo');
    const tuned = { ...base, payForWork: 0.7, research: 0.02, publicInvestment: 0.7 };
    const a = run(0, 9, 70, [group('x', base)]);
    const b = run(0, 9, 70, [group('x', tuned)]);
    expect(b.frames.at(-1)!.snapshot.societies!.x.gdpPerCapita).toBeGreaterThan(a.frames.at(-1)!.snapshot.societies!.x.gdpPerCapita);
  });

  it('contato: vale ocupado, comércio, guerra e conquista acontecem ao longo de várias sementes', () => {
    const kinds = new Set<string>();
    let valleyTaken = 0;
    for (const seed of [1, 2, 3, 4]) {
      const { frames } = run(20, seed, 110);
      for (const f of frames) for (const e of f.events) kinds.add(e.kind);
      const last = frames.at(-1)!;
      if (last.spotOwners.every(Boolean)) valleyTaken++;
      expect(frames.some((f) => f.snapshot.cooperations > 0)).toBe(true); // comércio
    }
    expect(kinds.has('contact')).toBe(true);
    expect(kinds.has('war')).toBe(true);
    expect(valleyTaken).toBeGreaterThan(0);
  });

  it('sem guerra permitida, só comércio e migração', () => {
    const eng = new SimulationEngine(
      makeRules('societies', { foodSpots: 48, maxPopulation: 300, seed: 4, societies: { contactYear: 10, allowWar: false } }),
      three(),
    );
    let migrants = 0;
    for (let i = 0; i < 100; i++) {
      const f = eng.stepGenerationSync();
      expect(f.events.some((e) => e.kind === 'war')).toBe(false);
      migrants += f.convertedAgentIds.length;
    }
    expect(migrants).toBeGreaterThan(0);
  });

  it('lote: compara indicadores por sociedade com média, desvio e "melhor em"', async () => {
    const preset = PRESETS.find((p) => p.id === 'sistemas-isolados')!;
    const summary = await runBatchMonteCarlo({ ...preset.rules, seed: 100 }, preset.species, 6, 60);
    expect(summary.completedRuns).toBe(6);
    const st = summary.societyStats!;
    for (const id of ['capitalistas', 'comunistas', 'anarquistas']) {
      expect(st[id].gdpPerCapita!.mean).toBeGreaterThan(0);
      expect(st[id].gdpPerCapita!.sd).toBeGreaterThanOrEqual(0);
    }
    const bests = ['capitalistas', 'comunistas', 'anarquistas'].reduce((s, id) => s + st[id].gdpPerCapita!.best, 0);
    expect(bests).toBeLessThanOrEqual(6);
    expect(summary.societyRunStats!.capitalistas.population!.mean).toBeGreaterThan(0);
  });

  it('relatório do lote: CSV com uma linha por mundo × sociedade e resumo em frases', async () => {
    const preset = PRESETS.find((p) => p.id === 'sistemas-vale')!;
    const summary = await runBatchMonteCarlo({ ...preset.rules, seed: 7 }, preset.species, 3, 50);
    const csv = societyBatchCsv(summary, preset.species).split('\n');
    expect(csv[0]).toContain('final_gdpPerCapita');
    expect(csv.length).toBe(1 + 3 * 3);
    const hl = societyBatchHighlights(summary, preset.species);
    expect(hl.length).toBeGreaterThan(5);
    expect(hl[0]).toMatch(/melhor em \d+\/3 mundos/);
  });

  it('IA de governo: pede uma decisão por sociedade de IA por mandato e aplica a escolha', async () => {
    const preset = PRESETS.find((p) => p.id === 'sistemas-ia')!;
    const eng = new SimulationEngine({ ...preset.rules, seed: 8, societies: { ...preset.rules.societies, contactYear: 2 } }, preset.species);
    const seen: AiDecisionRequestItem[] = [];
    for (let i = 0; i < 12; i++) {
      await eng.stepGenerationAsync(async (items) => {
        seen.push(...items);
        return items.map((it) => {
          const attack = it.options.find((o) => o.id.startsWith('atacar:'));
          return { requestId: it.requestId, choice: it.speciesId === 'capitalistas' && attack ? attack.id : 'pesquisa', thought: 'teste', model: 'fake' };
        });
      });
    }
    expect(seen.length).toBeGreaterThan(0);
    expect(new Set(seen.map((s) => s.speciesId)).size).toBe(4);
    // Um pedido por sociedade por mandato (5 anos): em 12 anos, no máximo 3 por sociedade
    for (const id of ['capitalistas', 'comunistas', 'anarquistas', 'nordicos']) {
      expect(seen.filter((s) => s.speciesId === id).length).toBeLessThanOrEqual(3);
    }
    const snap = eng.history.at(-1)!;
    expect(snap.societies!.comunistas.policy).toBe('pesquisa');
    expect(eng.recentAiThoughts.length).toBeGreaterThan(0);
    expect(eng.recentEvents.some((e) => e.kind === 'war')).toBe(true);
  });

  it('presets de sistema têm todos os campos dentro do intervalo', () => {
    for (const s of SYSTEM_PRESETS) {
      for (const [k, v] of Object.entries(s)) {
        if (typeof v !== 'number' || k === 'planLag') continue;
        expect(v, `${s.name}.${k}`).toBeGreaterThanOrEqual(0);
        expect(v, `${s.name}.${k}`).toBeLessThanOrEqual(1);
      }
    }
    expect(SocietyWorld.parseAiChoice({ requestId: 'x', choice: 'atacar:b', thought: '', model: '' })).toEqual({ policy: 'atacar', target: 'b' });
    expect(SocietyWorld.parseAiChoice({ requestId: 'x', choice: 'voar', thought: '', model: '' })).toBeNull();
  });

  it('guerra: com o mesmo exército permanente, nenhum sistema convoca mais gente por ideologia', () => {
    const share: Record<string, number[]> = { cap: [], ana: [] };
    const army = { militarism: 0.06, aggression: 0.6 };
    for (let seed = 1; seed <= 12; seed++) {
      const { frames } = run(15, seed, 100, [group('cap', { ...systemPreset('Capitalismo'), ...army }), group('ana', { ...systemPreset('Anarquismo'), ...army })]);
      for (let i = 1; i < frames.length; i++) {
        const [before, now] = [frames[i - 1].snapshot.societies!, frames[i].snapshot.societies!];
        for (const id of ['cap', 'ana'])
          if (before[id].atWarWith.length && now[id].atWarWith.length && now[id].population >= 80) share[id].push(now[id].soldiers / now[id].population);
      }
    }
    const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
    expect(Math.min(share.cap.length, share.ana.length)).toBeGreaterThan(20);
    expect(Math.abs(mean(share.ana) - mean(share.cap))).toBeLessThan(0.03);
  });

  it('fronteira fechada segura gente e acumula revolta; regime que cai adota as regras do vizinho', () => {
    let fell = 0;
    let left = 0;
    let trapped = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const { frames, eng } = run(15, seed, 120, [group('com', systemPreset('Comunismo')), group('nor', systemPreset('Social-democracia'))]);
      const last = frames.at(-1)!.snapshot.societies!;
      left += last.com.emigrants;
      trapped = Math.max(trapped, ...frames.map((f) => f.snapshot.societies!.com.trapped));
      if (last.com.regimeFell === null) continue;
      fell++;
      expect(last.com.regimeFell).toBeGreaterThanOrEqual(15);
      expect(frames.some((f) => f.events.some((e) => e.kind === 'coup'))).toBe(true);
      expect(societyScores(last).com).toBe(0);
      // Salvar depois da queda mantém o regime novo
      const again = SimulationEngine.fromState(JSON.parse(JSON.stringify(eng.exportState())));
      expect(JSON.stringify(again.stepGenerationSync().snapshot.societies)).toBe(JSON.stringify(eng.stepGenerationSync().snapshot.societies));
    }
    expect(left).toBeGreaterThan(0);
    expect(trapped).toBeGreaterThan(0.1);
    expect(fell).toBeGreaterThan(0);
  });

  it('placar geral: líder nos quatro critérios soma 100 e os outros recebem a proporção', () => {
    const { frames } = run(0, 4, 40);
    const m = structuredClone(frames.at(-1)!.snapshot.societies!);
    for (const id of ['cap', 'com', 'ana']) Object.assign(m[id], { population: 100, territory: 10, gdpPerCapita: 4, wellbeing: 0.8 });
    Object.assign(m.com, { population: 50, gdpPerCapita: 2 });
    const s = societyScores(m);
    expect(s.cap).toBe(100);
    expect(s.com).toBe(75);
  });

  it('governo por regras explica cada decisão', () => {
    const { frames } = run(20, 6, 80);
    for (const f of frames) for (const s of Object.values(f.snapshot.societies!)) if (!s.gone) expect(s.policyWhy.length).toBeGreaterThan(3);
  });

  it('todos os cenários de sistemas rodam a duração recomendada sem erro', () => {
    for (const p of PRESETS.filter((x) => x.rules.scenario === 'societies')) {
      const eng = new SimulationEngine({ ...p.rules, seed: 1 }, p.species);
      for (let i = 0; i < p.recommendedGenerations; i++) eng.stepGenerationSync();
      expect(eng.history.length).toBeGreaterThan(1);
    }
  });
});
