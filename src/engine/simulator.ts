import { SeededRandom } from './prng';
import type {
  Action,
  AgentState,
  AiDeciderFn,
  AiDecisionRequestItem,
  AiDecisionResult,
  AiThoughtLog,
  BatchRunOutcome,
  BatchSummary,
  EncounterRecord,
  GenerationFrame,
  GenerationSnapshot,
  RoundEvent,
  RoundOutcome,
  SimulationRules,
  SpeciesConfig,
} from './types';

function computeGini(values: number[]): { gini: number; top10Share: number; median: number; max: number } {
  if (values.length === 0) return { gini: 0, top10Share: 0, median: 0, max: 0 };
  const sorted = [...values].map((v) => Math.max(0, v)).sort((a, b) => a - b);
  const n = sorted.length;
  const total = sorted.reduce((acc, v) => acc + v, 0);
  const median = n % 2 === 1 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  const max = sorted[n - 1];
  if (total <= 0) return { gini: 0, top10Share: 0, median, max };

  let weightedSum = 0;
  for (let i = 0; i < n; i++) {
    weightedSum += (2 * (i + 1) - n - 1) * sorted[i];
  }
  const gini = weightedSum / (n * total);

  const topCount = Math.max(1, Math.ceil(n * 0.1));
  let topSum = 0;
  for (let i = n - topCount; i < n; i++) topSum += sorted[i];
  const top10Share = topSum / total;

  return { gini, top10Share, median, max };
}

function decideFixedAction(
  species: SpeciesConfig,
  myHistory: Action[],
  partnerHistory: Action[],
  rng: SeededRandom,
): { action: Action; forgave: boolean } {
  const round = myHistory.length;
  switch (species.behavior) {
    case 'always-cooperate':
      return { action: 'cooperate', forgave: false };
    case 'always-defect':
      return { action: 'defect', forgave: false };
    case 'tit-for-tat': {
      if (round === 0) return { action: 'cooperate', forgave: false };
      return { action: partnerHistory[round - 1], forgave: false };
    }
    case 'generous-tft': {
      if (round === 0) return { action: 'cooperate', forgave: false };
      const lastPartner = partnerHistory[round - 1];
      if (lastPartner === 'cooperate') return { action: 'cooperate', forgave: false };
      const p = species.forgiveProb ?? 1 / 3;
      if (rng.next() < p) {
        return { action: 'cooperate', forgave: true };
      }
      return { action: 'defect', forgave: false };
    }
    case 'pavlov': {
      if (round === 0) return { action: 'cooperate', forgave: false };
      const lastMe = myHistory[round - 1];
      const lastThem = partnerHistory[round - 1];
      // Win-Stay, Lose-Shift: mutual coop (C,C) or successful exploit (D,C) -> stay; else shift
      const won = (lastMe === 'cooperate' && lastThem === 'cooperate') || (lastMe === 'defect' && lastThem === 'cooperate');
      return { action: won ? lastMe : lastMe === 'cooperate' ? 'defect' : 'cooperate', forgave: false };
    }
    case 'grim-trigger': {
      if (partnerHistory.includes('defect')) {
        return { action: 'defect', forgave: false };
      }
      return { action: 'cooperate', forgave: false };
    }
    case 'random': {
      const p = species.cooperateProb ?? 0.5;
      return { action: rng.next() < p ? 'cooperate' : 'defect', forgave: false };
    }
    case 'ai-agent': {
      // Heuristic fallback when running headless/sync or when LLM is disabled
      if (round === 0) {
        const looksAggressive = (species.aiPrompt || '').toLowerCase().includes('oportunista') ||
          (species.aiPrompt || '').toLowerCase().includes('calculista');
        return { action: looksAggressive && rng.next() < 0.45 ? 'defect' : 'cooperate', forgave: false };
      }
      const lastPartner = partnerHistory[round - 1];
      if (lastPartner === 'defect') {
        const forgives = rng.next() < 0.25;
        return { action: forgives ? 'cooperate' : 'defect', forgave: forgives };
      }
      return { action: 'cooperate', forgave: false };
    }
  }
}

function applyNoise(intended: Action, errorRate: number, rng: SeededRandom): { actual: Action; mistake: boolean } {
  if (errorRate > 0 && intended === 'cooperate' && rng.next() < errorRate) {
    return { actual: 'defect', mistake: true };
  }
  return { actual: intended, mistake: false };
}

function classifyOutcome(a: Action, b: Action): RoundOutcome {
  if (a === 'cooperate' && b === 'cooperate') return 'coop-coop';
  if (a === 'defect' && b === 'cooperate') return 'a-exploits-b';
  if (a === 'cooperate' && b === 'defect') return 'b-exploits-a';
  return 'fight';
}

export class SimulationEngine {
  public rules: SimulationRules;
  public speciesList: SpeciesConfig[];
  public speciesMap: Map<string, SpeciesConfig>;
  public agents: AgentState[] = [];
  public generation = 0;
  public history: GenerationSnapshot[] = [];
  public recentAiThoughts: AiThoughtLog[] = [];
  private nextAgentId = 1;
  private rng: SeededRandom;

  constructor(rules: SimulationRules, species: SpeciesConfig[]) {
    this.rules = structuredClone(rules);
    this.speciesList = structuredClone(species);
    this.speciesMap = new Map(this.speciesList.map((s) => [s.id, s]));
    this.rng = new SeededRandom(rules.seed ?? Math.floor(Math.random() * 0xffffffff));
    this.reset();
  }

  public updateConfig(rules: SimulationRules, species: SpeciesConfig[], resetPopulation = false): void {
    this.rules = structuredClone(rules);
    this.speciesList = structuredClone(species);
    this.speciesMap = new Map(this.speciesList.map((s) => [s.id, s]));
    if (resetPopulation) {
      this.rng = new SeededRandom(rules.seed ?? Math.floor(Math.random() * 0xffffffff));
      this.reset();
    }
  }

  public reset(): GenerationSnapshot {
    this.generation = 0;
    this.nextAgentId = 1;
    this.agents = [];
    this.history = [];
    this.recentAiThoughts = [];

    for (const sp of this.speciesList) {
      if (!sp.enabled) continue;
      for (let i = 0; i < sp.initialCount; i++) {
        this.agents.push(this.createAgent(sp.id, 0));
      }
    }

    const snap = this.buildSnapshot(0, 0, 0, 0, 0, 0, 0, 0, []);
    this.history.push(snap);
    return snap;
  }

  private createAgent(speciesId: string, birthGen: number, mutatedFrom?: string): AgentState {
    return {
      id: this.nextAgentId++,
      speciesId,
      birthGen,
      age: 0,
      alive: true,
      wealth: this.rules.economy.initialWealth,
      lastScore: 1,
      totalCoops: 0,
      totalDefects: 0,
      totalMistakes: 0,
      totalForgives: 0,
      spotIndex: -1,
      partnerId: null,
      slotInSpot: 0,
      justBorn: birthGen > 0,
      mutatedFrom,
    };
  }

  public injectAgents(speciesId: string, count: number): AgentState[] {
    const sp = this.speciesMap.get(speciesId);
    if (!sp) return [];
    sp.enabled = true;
    const added: AgentState[] = [];
    for (let i = 0; i < count; i++) {
      const a = this.createAgent(speciesId, this.generation);
      this.agents.push(a);
      added.push(a);
    }
    if (this.history.length > 0) {
      const last = this.history[this.history.length - 1];
      last.counts[speciesId] = (last.counts[speciesId] || 0) + count;
      last.totalAlive = this.agents.length;
    }
    return added;
  }

  private assignToSpots(): Array<{ spotIndex: number; members: AgentState[] }> {
    const spotCount = Math.max(4, this.rules.foodSpots);
    const spots: Array<{ spotIndex: number; members: AgentState[] }> = Array.from(
      { length: spotCount },
      (_, i) => ({ spotIndex: i, members: [] }),
    );

    const shuffled = this.rng.shuffle([...this.agents]);
    // Randomly distribute up to 2 agents per spot, prioritizing spots with <2 agents
    const openIndices: number[] = [];
    for (let i = 0; i < spotCount; i++) {
      openIndices.push(i, i);
    }
    this.rng.shuffle(openIndices);

    let cursor = 0;
    for (const agent of shuffled) {
      agent.justBorn = false;
      if (cursor < openIndices.length) {
        const spotIdx = openIndices[cursor++];
        const slot = spots[spotIdx].members.length as 0 | 1;
        agent.spotIndex = spotIdx;
        agent.slotInSpot = slot;
        spots[spotIdx].members.push(agent);
      } else {
        // Excess population beyond 2 * foodSpots cannot find food this day
        agent.spotIndex = -1;
        agent.partnerId = null;
      }
    }

    for (const spot of spots) {
      if (spot.members.length === 2) {
        spot.members[0].partnerId = spot.members[1].id;
        spot.members[1].partnerId = spot.members[0].id;
      } else if (spot.members.length === 1) {
        spot.members[0].partnerId = null;
      }
    }

    return spots;
  }

  public stepGenerationSync(): GenerationFrame {
    return this.executeGenerationSync();
  }

  public async stepGenerationAsync(aiDecider?: AiDeciderFn): Promise<GenerationFrame> {
    const hasAi = this.agents.some((a) => this.speciesMap.get(a.speciesId)?.behavior === 'ai-agent');
    if (!hasAi || !aiDecider) {
      return this.executeGenerationSync();
    }
    return this.executeGenerationWithAi(aiDecider);
  }

  private executeGenerationSync(): GenerationFrame {
    this.generation += 1;
    const spots = this.assignToSpots();
    const encounters: EncounterRecord[] = [];
    let fights = 0;
    let cooperations = 0;
    let exploitations = 0;
    let mistakes = 0;
    let forgives = 0;

    const numRounds = Math.max(1, this.rules.roundsPerEncounter);

    for (const spot of spots) {
      if (spot.members.length === 0) continue;

      if (spot.members.length === 1) {
        const a = spot.members[0];
        const rounds: RoundEvent[] = [
          {
            roundIndex: 0,
            intendedA: 'cooperate',
            actualA: 'cooperate',
            mistakeA: false,
            forgaveA: false,
            outcome: 'solo',
          },
        ];
        encounters.push(this.resolveSoloEncounter(spot.spotIndex, a, rounds));
        continue;
      }

      const [a, b] = spot.members;
      const spA = this.speciesMap.get(a.speciesId)!;
      const spB = this.speciesMap.get(b.speciesId)!;
      const histA: Action[] = [];
      const histB: Action[] = [];
      const rounds: RoundEvent[] = [];

      for (let r = 0; r < numRounds; r++) {
        const decA = decideFixedAction(spA, histA, histB, this.rng);
        const decB = decideFixedAction(spB, histB, histA, this.rng);
        const resA = applyNoise(decA.action, this.rules.errorRate, this.rng);
        const resB = applyNoise(decB.action, this.rules.errorRate, this.rng);

        histA.push(resA.actual);
        histB.push(resB.actual);
        const outcome = classifyOutcome(resA.actual, resB.actual);

        if (resA.mistake) mistakes++;
        if (resB.mistake) mistakes++;
        if (decA.forgave) forgives++;
        if (decB.forgave) forgives++;
        if (outcome === 'coop-coop') cooperations++;
        else if (outcome === 'fight') fights++;
        else exploitations++;

        a.lastAction = resA.actual;
        b.lastAction = resB.actual;
        if (resA.actual === 'cooperate') a.totalCoops++; else a.totalDefects++;
        if (resB.actual === 'cooperate') b.totalCoops++; else b.totalDefects++;
        if (resA.mistake) a.totalMistakes++;
        if (resB.mistake) b.totalMistakes++;
        if (decA.forgave) a.totalForgives++;
        if (decB.forgave) b.totalForgives++;

        const wealthDeltas = this.rules.scenario === 'economy-100'
          ? this.applyEconomyRound(a, b, outcome)
          : undefined;

        rounds.push({
          roundIndex: r,
          intendedA: decA.action,
          actualA: resA.actual,
          mistakeA: resA.mistake,
          forgaveA: decA.forgave,
          intendedB: decB.action,
          actualB: resB.actual,
          mistakeB: resB.mistake,
          forgaveB: decB.forgave,
          outcome,
          wealthDeltaA: wealthDeltas?.deltaA,
          wealthDeltaB: wealthDeltas?.deltaB,
        });
      }

      encounters.push(this.resolvePairEncounter(spot.spotIndex, a, b, rounds));
    }

    return this.finalizeGeneration(encounters, fights, cooperations, exploitations, mistakes, forgives, []);
  }

  private async executeGenerationWithAi(aiDecider: AiDeciderFn): Promise<GenerationFrame> {
    this.generation += 1;
    const spots = this.assignToSpots();
    const encounters: EncounterRecord[] = [];
    const aiThoughts: AiThoughtLog[] = [];
    let fights = 0;
    let cooperations = 0;
    let exploitations = 0;
    let mistakes = 0;
    let forgives = 0;

    const numRounds = Math.max(1, this.rules.roundsPerEncounter);

    // Prepare pairs state so we can batch LLM calls per round across all active AI agents!
    interface PairTrack {
      spotIndex: number;
      a: AgentState;
      b: AgentState;
      spA: SpeciesConfig;
      spB: SpeciesConfig;
      histA: Action[];
      histB: Action[];
      rounds: RoundEvent[];
    }

    const pairs: PairTrack[] = [];

    for (const spot of spots) {
      if (spot.members.length === 0) continue;
      if (spot.members.length === 1) {
        const a = spot.members[0];
        encounters.push(
          this.resolveSoloEncounter(spot.spotIndex, a, [
            {
              roundIndex: 0,
              intendedA: 'cooperate',
              actualA: 'cooperate',
              mistakeA: false,
              forgaveA: false,
              outcome: 'solo',
            },
          ]),
        );
        continue;
      }
      const [a, b] = spot.members;
      pairs.push({
        spotIndex: spot.spotIndex,
        a,
        b,
        spA: this.speciesMap.get(a.speciesId)!,
        spB: this.speciesMap.get(b.speciesId)!,
        histA: [],
        histB: [],
        rounds: [],
      });
    }

    for (let r = 0; r < numRounds; r++) {
      const aiRequests: AiDecisionRequestItem[] = [];
      for (const pair of pairs) {
        if (pair.spA.behavior === 'ai-agent') {
          aiRequests.push({
            requestId: `${pair.spotIndex}-A-${r}`,
            agentId: pair.a.id,
            speciesId: pair.spA.id,
            speciesName: pair.spA.name,
            partnerSpeciesName: pair.spB.name,
            systemPrompt: pair.spA.aiPrompt || 'Sobreviva e maximize seu sucesso.',
            model: pair.spA.aiModel || '',
            temperature: pair.spA.aiTemperature ?? 0.4,
            scenario: this.rules.scenario,
            generation: this.generation,
            roundIndex: r,
            totalRounds: numRounds,
            myHistory: [...pair.histA],
            partnerHistory: [...pair.histB],
            myWealth: pair.a.wealth,
            partnerWealth: pair.b.wealth,
            errorRate: this.rules.errorRate,
          });
        }
        if (pair.spB.behavior === 'ai-agent') {
          aiRequests.push({
            requestId: `${pair.spotIndex}-B-${r}`,
            agentId: pair.b.id,
            speciesId: pair.spB.id,
            speciesName: pair.spB.name,
            partnerSpeciesName: pair.spA.name,
            systemPrompt: pair.spB.aiPrompt || 'Sobreviva e maximize seu sucesso.',
            model: pair.spB.aiModel || '',
            temperature: pair.spB.aiTemperature ?? 0.4,
            scenario: this.rules.scenario,
            generation: this.generation,
            roundIndex: r,
            totalRounds: numRounds,
            myHistory: [...pair.histB],
            partnerHistory: [...pair.histA],
            myWealth: pair.b.wealth,
            partnerWealth: pair.a.wealth,
            errorRate: this.rules.errorRate,
          });
        }
      }

      const aiMap = new Map<string, AiDecisionResult>();
      if (aiRequests.length > 0) {
        try {
          const results = await aiDecider(aiRequests);
          for (const res of results) {
            aiMap.set(res.requestId, res);
          }
        } catch {
          // Graceful fallback handled below
        }
      }

      for (const pair of pairs) {
        const aiResA = aiMap.get(`${pair.spotIndex}-A-${r}`);
        const aiResB = aiMap.get(`${pair.spotIndex}-B-${r}`);

        const decA = aiResA
          ? { action: aiResA.action, forgave: pair.histB[r - 1] === 'defect' && aiResA.action === 'cooperate' }
          : decideFixedAction(pair.spA, pair.histA, pair.histB, this.rng);
        const decB = aiResB
          ? { action: aiResB.action, forgave: pair.histA[r - 1] === 'defect' && aiResB.action === 'cooperate' }
          : decideFixedAction(pair.spB, pair.histB, pair.histA, this.rng);

        const resA = applyNoise(decA.action, this.rules.errorRate, this.rng);
        const resB = applyNoise(decB.action, this.rules.errorRate, this.rng);

        pair.histA.push(resA.actual);
        pair.histB.push(resB.actual);
        const outcome = classifyOutcome(resA.actual, resB.actual);

        if (resA.mistake) mistakes++;
        if (resB.mistake) mistakes++;
        if (decA.forgave) forgives++;
        if (decB.forgave) forgives++;
        if (outcome === 'coop-coop') cooperations++;
        else if (outcome === 'fight') fights++;
        else exploitations++;

        pair.a.lastAction = resA.actual;
        pair.b.lastAction = resB.actual;
        if (aiResA) {
          pair.a.lastThought = aiResA.thought;
          aiThoughts.push({
            id: `g${this.generation}-r${r}-a${pair.a.id}`,
            generation: this.generation,
            round: r + 1,
            agentId: pair.a.id,
            speciesId: pair.spA.id,
            speciesName: pair.spA.name,
            partnerSpeciesName: pair.spB.name,
            action: decA.action,
            thought: aiResA.thought,
            model: aiResA.model,
            usedFallback: aiResA.usedFallback,
          });
        }
        if (aiResB) {
          pair.b.lastThought = aiResB.thought;
          aiThoughts.push({
            id: `g${this.generation}-r${r}-a${pair.b.id}`,
            generation: this.generation,
            round: r + 1,
            agentId: pair.b.id,
            speciesId: pair.spB.id,
            speciesName: pair.spB.name,
            partnerSpeciesName: pair.spA.name,
            action: decB.action,
            thought: aiResB.thought,
            model: aiResB.model,
            usedFallback: aiResB.usedFallback,
          });
        }

        if (resA.actual === 'cooperate') pair.a.totalCoops++; else pair.a.totalDefects++;
        if (resB.actual === 'cooperate') pair.b.totalCoops++; else pair.b.totalDefects++;
        if (resA.mistake) pair.a.totalMistakes++;
        if (resB.mistake) pair.b.totalMistakes++;
        if (decA.forgave) pair.a.totalForgives++;
        if (decB.forgave) pair.b.totalForgives++;

        const wealthDeltas = this.rules.scenario === 'economy-100'
          ? this.applyEconomyRound(pair.a, pair.b, outcome)
          : undefined;

        pair.rounds.push({
          roundIndex: r,
          intendedA: decA.action,
          actualA: resA.actual,
          mistakeA: resA.mistake,
          forgaveA: decA.forgave,
          thoughtA: aiResA?.thought,
          intendedB: decB.action,
          actualB: resB.actual,
          mistakeB: resB.mistake,
          forgaveB: decB.forgave,
          thoughtB: aiResB?.thought,
          outcome,
          wealthDeltaA: wealthDeltas?.deltaA,
          wealthDeltaB: wealthDeltas?.deltaB,
        });
      }
    }

    for (const pair of pairs) {
      encounters.push(this.resolvePairEncounter(pair.spotIndex, pair.a, pair.b, pair.rounds));
    }

    this.recentAiThoughts = [...aiThoughts.slice(-30), ...this.recentAiThoughts].slice(0, 80);
    return this.finalizeGeneration(encounters, fights, cooperations, exploitations, mistakes, forgives, aiThoughts);
  }

  private applyEconomyRound(
    a: AgentState,
    b: AgentState,
    outcome: RoundOutcome,
  ): { deltaA: number; deltaB: number } {
    const eco = this.rules.economy;
    // Yard-sale / trade model blended with cooperation surplus & predatory theft
    const stake = Math.max(1, Math.min(a.wealth, b.wealth) * eco.tradeStakePct);
    let deltaA = 0;
    let deltaB = 0;

    if (outcome === 'coop-coop') {
      // Mutual trade with small random luck swing + cooperation surplus!
      const luck = (this.rng.next() < 0.5 ? 1 : -1) * stake * 0.55;
      const surplus = stake * eco.coopSurplusPct;
      deltaA = luck + surplus;
      deltaB = -luck + surplus;
    } else if (outcome === 'a-exploits-b') {
      const gain = Math.min(b.wealth * 0.6, stake * eco.defectStealMultiplier);
      deltaA = gain;
      deltaB = -gain;
    } else if (outcome === 'b-exploits-a') {
      const gain = Math.min(a.wealth * 0.6, stake * eco.defectStealMultiplier);
      deltaA = -gain;
      deltaB = gain;
    } else {
      // Mutual conflict burns wealth on both sides
      deltaA = -a.wealth * eco.fightLossPct;
      deltaB = -b.wealth * eco.fightLossPct;
    }

    a.wealth = Math.max(1, Number((a.wealth + deltaA).toFixed(2)));
    b.wealth = Math.max(1, Number((b.wealth + deltaB).toFixed(2)));
    return { deltaA: Number(deltaA.toFixed(2)), deltaB: Number(deltaB.toFixed(2)) };
  }

  private resolveSoloEncounter(spotIndex: number, a: AgentState, rounds: RoundEvent[]): EncounterRecord {
    if (this.rules.scenario === 'economy-100') {
      a.lastScore = 1;
      return {
        spotIndex,
        agentAId: a.id,
        speciesAId: a.speciesId,
        agentBId: null,
        speciesBId: null,
        rounds,
        survivedA: true,
        reproducedA: false,
        finalScoreA: 1,
      };
    }

    const rep = this.rng.next() < this.rules.payoffs.soloReproduceProb;
    a.lastScore = rep ? 2 : 1;
    return {
      spotIndex,
      agentAId: a.id,
      speciesAId: a.speciesId,
      agentBId: null,
      speciesBId: null,
      rounds,
      survivedA: true,
      reproducedA: rep,
      finalScoreA: a.lastScore,
    };
  }

  private scoreFromPayoff(outcome: RoundOutcome, side: 'A' | 'B'): number {
    const p = this.rules.payoffs;
    if (outcome === 'coop-coop') return p.coopCoopSurvive + p.coopCoopReproduce;
    if (outcome === 'fight') return p.defectVsDefectSurvive;
    if (outcome === 'a-exploits-b') {
      return side === 'A'
        ? p.defectVsCoopSurvive + p.defectVsCoopReproduce
        : p.coopVsDefectSurvive;
    }
    // b-exploits-a
    return side === 'B'
      ? p.defectVsCoopSurvive + p.defectVsCoopReproduce
      : p.coopVsDefectSurvive;
  }

  private resolveSurvivalAndRepro(avgExpectedOffspring: number): { survived: boolean; reproduced: boolean } {
    if (avgExpectedOffspring <= 0) return { survived: false, reproduced: false };
    if (avgExpectedOffspring < 1) {
      return { survived: this.rng.next() < avgExpectedOffspring, reproduced: false };
    }
    const extra = Math.min(1, avgExpectedOffspring - 1);
    return { survived: true, reproduced: this.rng.next() < extra };
  }

  private resolvePairEncounter(
    spotIndex: number,
    a: AgentState,
    b: AgentState,
    rounds: RoundEvent[],
  ): EncounterRecord {
    if (this.rules.scenario === 'economy-100') {
      a.lastScore = a.wealth;
      b.lastScore = b.wealth;
      return {
        spotIndex,
        agentAId: a.id,
        speciesAId: a.speciesId,
        agentBId: b.id,
        speciesBId: b.speciesId,
        rounds,
        survivedA: true,
        reproducedA: false,
        survivedB: true,
        reproducedB: false,
        finalScoreA: a.wealth,
        finalScoreB: b.wealth,
      };
    }

    let sumA = 0;
    let sumB = 0;
    for (const r of rounds) {
      sumA += this.scoreFromPayoff(r.outcome, 'A');
      sumB += this.scoreFromPayoff(r.outcome, 'B');
    }
    const avgA = sumA / rounds.length;
    const avgB = sumB / rounds.length;
    a.lastScore = avgA;
    b.lastScore = avgB;

    const resA = this.resolveSurvivalAndRepro(avgA);
    const resB = this.resolveSurvivalAndRepro(avgB);

    return {
      spotIndex,
      agentAId: a.id,
      speciesAId: a.speciesId,
      agentBId: b.id,
      speciesBId: b.speciesId,
      rounds,
      survivedA: resA.survived,
      reproducedA: resA.reproduced,
      survivedB: resB.survived,
      reproducedB: resB.reproduced,
      finalScoreA: avgA,
      finalScoreB: avgB,
    };
  }

  private pickMutatedSpecies(parentSpeciesId: string): string {
    const enabledIds = this.speciesList.filter((s) => s.enabled).map((s) => s.id);
    if (enabledIds.length <= 1) return parentSpeciesId;
    if (this.rng.next() >= this.rules.mutationRate) return parentSpeciesId;
    const others = enabledIds.filter((id) => id !== parentSpeciesId);
    return this.rng.pick(others);
  }

  private finalizeGeneration(
    encounters: EncounterRecord[],
    fights: number,
    cooperations: number,
    exploitations: number,
    mistakes: number,
    forgives: number,
    aiThoughts: AiThoughtLog[],
  ): GenerationFrame {
    const survivalMap = new Map<number, { survived: boolean; reproduced: boolean }>();
    for (const enc of encounters) {
      survivalMap.set(enc.agentAId, { survived: enc.survivedA, reproduced: enc.reproducedA });
      if (enc.agentBId !== null) {
        survivalMap.set(enc.agentBId, {
          survived: Boolean(enc.survivedB),
          reproduced: Boolean(enc.reproducedB),
        });
      }
    }

    const nextAgents: AgentState[] = [];
    const bornAgents: AgentState[] = [];
    const diedAgentIds: number[] = [];

    for (const agent of this.agents) {
      const outcome = survivalMap.get(agent.id);
      if (this.rules.scenario === 'economy-100') {
        agent.age += 1;
        nextAgents.push(agent);
        continue;
      }

      if (!outcome || !outcome.survived) {
        agent.alive = false;
        diedAgentIds.push(agent.id);
        continue;
      }

      agent.age += 1;
      nextAgents.push(agent);

      if (outcome.reproduced && nextAgents.length + bornAgents.length < this.rules.maxPopulation) {
        const childSpeciesId = this.pickMutatedSpecies(agent.speciesId);
        const child = this.createAgent(
          childSpeciesId,
          this.generation,
          childSpeciesId !== agent.speciesId ? agent.speciesId : undefined,
        );
        child.spotIndex = agent.spotIndex;
        bornAgents.push(child);
      }
    }

    this.agents = [...nextAgents, ...bornAgents];

    const snapshot = this.buildSnapshot(
      this.generation,
      diedAgentIds.length,
      bornAgents.length,
      fights,
      cooperations,
      exploitations,
      mistakes,
      forgives,
      aiThoughts,
    );

    this.history.push(snapshot);
    if (this.history.length > 2500) {
      this.history.shift();
    }

    return {
      generation: this.generation,
      encounters,
      bornAgents,
      diedAgentIds,
      snapshot,
      agentsAfter: this.agents.map((a) => ({ ...a })),
    };
  }

  private buildSnapshot(
    generation: number,
    deaths: number,
    births: number,
    fights: number,
    cooperations: number,
    exploitations: number,
    mistakes: number,
    forgives: number,
    aiThoughts: AiThoughtLog[],
  ): GenerationSnapshot {
    const counts: Record<string, number> = {};
    const wealthBySpecies: Record<string, number> = {};
    for (const sp of this.speciesList) {
      counts[sp.id] = 0;
      wealthBySpecies[sp.id] = 0;
    }
    for (const a of this.agents) {
      counts[a.speciesId] = (counts[a.speciesId] || 0) + 1;
      wealthBySpecies[a.speciesId] = Number(((wealthBySpecies[a.speciesId] || 0) + a.wealth).toFixed(2));
    }

    const wealthStats = computeGini(this.agents.map((a) => a.wealth));

    return {
      generation,
      counts,
      wealthBySpecies,
      totalAlive: this.agents.length,
      deaths,
      births,
      fights,
      cooperations,
      exploitations,
      mistakes,
      forgives,
      gini: Number(wealthStats.gini.toFixed(4)),
      top10Share: Number(wealthStats.top10Share.toFixed(4)),
      medianWealth: Number(wealthStats.median.toFixed(2)),
      maxWealth: Number(wealthStats.max.toFixed(2)),
      aiThoughts,
    };
  }
}

export async function runBatchMonteCarlo(
  rules: SimulationRules,
  species: SpeciesConfig[],
  totalRuns: number,
  generationsPerRun: number,
  onProgress?: (summary: BatchSummary) => void,
  signal?: AbortSignal,
): Promise<BatchSummary> {
  const activeSpecies = species.filter((s) => s.enabled && s.initialCount > 0);
  const speciesById = new Map(species.map((s) => [s.id, s]));
  const outcomes: BatchRunOutcome[] = [];
  const winsBySpecies: Record<string, number> = {};
  const shareSumBySpecies: Record<string, number> = {};
  const extinctionCountBySpecies: Record<string, number> = {};

  for (const sp of activeSpecies) {
    winsBySpecies[sp.id] = 0;
    shareSumBySpecies[sp.id] = 0;
    extinctionCountBySpecies[sp.id] = 0;
  }

  let totalFinalAlive = 0;
  let totalGini = 0;
  const chunkSize = generationsPerRun > 300 ? 2 : 8;

  for (let run = 0; run < totalRuns; run++) {
    if (signal?.aborted) break;

    const eng = new SimulationEngine(
      { ...rules, seed: ((rules.seed ?? 1337) + run * 7919) >>> 0 },
      species,
    );

    let lastSnap = eng.history[0];
    for (let g = 0; g < generationsPerRun; g++) {
      const frame = eng.stepGenerationSync();
      lastSnap = frame.snapshot;
      if (lastSnap.totalAlive === 0) break;
    }

    // Winner: species with highest count (or highest total wealth in economy mode)
    let winnerId: string | null = null;
    let bestVal = -1;
    const extinctSpeciesIds: string[] = [];

    for (const sp of activeSpecies) {
      const c = lastSnap.counts[sp.id] || 0;
      if (c === 0) {
        extinctSpeciesIds.push(sp.id);
        extinctionCountBySpecies[sp.id] = (extinctionCountBySpecies[sp.id] || 0) + 1;
      }
      const share = lastSnap.totalAlive > 0 ? c / lastSnap.totalAlive : 0;
      shareSumBySpecies[sp.id] = (shareSumBySpecies[sp.id] || 0) + share;

      const metric = rules.scenario === 'economy-100'
        ? (lastSnap.wealthBySpecies[sp.id] || 0)
        : c;
      if (metric > bestVal && metric > 0) {
        bestVal = metric;
        winnerId = sp.id;
      }
    }

    if (winnerId) {
      winsBySpecies[winnerId] = (winsBySpecies[winnerId] || 0) + 1;
    }

    totalFinalAlive += lastSnap.totalAlive;
    totalGini += lastSnap.gini;

    const winnerSp = winnerId ? speciesById.get(winnerId) : undefined;
    outcomes.push({
      runIndex: run,
      winnerSpeciesId: winnerId,
      winnerName: winnerSp?.name ?? 'Extinção',
      winnerColor: winnerSp?.color ?? '#64748B',
      finalCounts: { ...lastSnap.counts },
      extinctSpeciesIds,
      generationsRun: lastSnap.generation,
      finalAlive: lastSnap.totalAlive,
      finalGini: lastSnap.gini,
    });

    if ((run + 1) % chunkSize === 0 || run === totalRuns - 1) {
      const completed = outcomes.length;
      const avgShareBySpecies: Record<string, number> = {};
      for (const sp of activeSpecies) {
        avgShareBySpecies[sp.id] = Number(((shareSumBySpecies[sp.id] || 0) / completed).toFixed(4));
      }
      onProgress?.({
        totalRuns,
        completedRuns: completed,
        outcomes: [...outcomes],
        winsBySpecies: { ...winsBySpecies },
        avgShareBySpecies,
        extinctionCountBySpecies: { ...extinctionCountBySpecies },
        avgFinalAlive: Number((totalFinalAlive / completed).toFixed(1)),
        avgGini: Number((totalGini / completed).toFixed(3)),
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  const completed = Math.max(1, outcomes.length);
  const avgShareBySpecies: Record<string, number> = {};
  for (const sp of activeSpecies) {
    avgShareBySpecies[sp.id] = Number(((shareSumBySpecies[sp.id] || 0) / completed).toFixed(4));
  }

  return {
    totalRuns,
    completedRuns: outcomes.length,
    outcomes,
    winsBySpecies,
    avgShareBySpecies,
    extinctionCountBySpecies,
    avgFinalAlive: Number((totalFinalAlive / completed).toFixed(1)),
    avgGini: Number((totalGini / completed).toFixed(3)),
  };
}
