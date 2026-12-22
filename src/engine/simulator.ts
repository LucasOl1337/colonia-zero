import { mainMetric } from './metrics';
import { SeededRandom } from './prng';
import type { EngineSaveState, SocietyMetricKey, SocietyMetrics, SocietyStat } from './types';
import { SocietyWorld, type SocietyHost, type SocietyWorldState } from './societies';
import {
  DEFAULT_PLATFORM,
  POLICY_PRESETS,
  REGIME_INFO,
  describePlatform,
  hasFixedPopulation,
  normalizeRules,
  usesWealth,
} from './scenarios';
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
  GovernmentState,
  RoundEvent,
  RoundOutcome,
  SimulationRules,
  SpeciesConfig,
  WorldEvent,
  WorldEventKind,
} from './types';

/** Fração do patrimônio que serve de base para o imposto de cada ciclo. */
const LEVY_BASE = 0.03;
/** Multa de quem é pego sonegando, em fração do patrimônio. */
const FINE_PCT = 0.06;
/** Teto do ganho de produtividade vindo do investimento público. */
const PUBLIC_BOOST_CAP = 0.08;
/** Abaixo desta fração da riqueza inicial o cidadão está na miséria e desaprova o governo. */
const POVERTY_LINE = 0.25;
/** Teto de força no cenário de território, em múltiplos da força inicial. */
const POWER_CAP_MULT = 8;

function round2(v: number): number {
  return Number(v.toFixed(2));
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function computeGini(values: number[]): { gini: number; top10Share: number; median: number; max: number } {
  const n = values.length;
  if (n === 0) return { gini: 0, top10Share: 0, median: 0, max: 0 };
  const sorted = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const v = values[i];
    sorted[i] = v > 0 ? v : 0;
  }
  return computeGiniFromSorted(sorted);
}

let giniScratch = new Float64Array(0);

function computeGiniFromAgents(agents: AgentState[]): { gini: number; top10Share: number; median: number; max: number } {
  const n = agents.length;
  if (n === 0) return { gini: 0, top10Share: 0, median: 0, max: 0 };
  if (giniScratch.length < n) giniScratch = new Float64Array(n);
  const sorted = giniScratch.subarray(0, n);
  for (let i = 0; i < n; i++) {
    const v = agents[i].wealth;
    sorted[i] = v > 0 ? v : 0;
  }
  return computeGiniFromSorted(sorted);
}

function computeGiniFromSorted(sorted: Float64Array): { gini: number; top10Share: number; median: number; max: number } {
  const n = sorted.length;
  sorted.sort();
  let total = 0;
  for (let i = 0; i < n; i++) total += sorted[i];
  const median = n % 2 === 1 ? sorted[(n - 1) >> 1] : (sorted[(n >> 1) - 1] + sorted[n >> 1]) / 2;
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

// Codificação sem alocação de objeto no laço quente:
// 0 = cooperate (sem perdão), 1 = defect, 2 = cooperate (perdoou)
function decideFixedCode(
  species: SpeciesConfig,
  myHistory: Action[],
  partnerHistory: Action[],
  rng: SeededRandom,
  partnerDefected: boolean,
): 0 | 1 | 2 {
  const round = myHistory.length;
  switch (species.behavior) {
    case 'always-cooperate':
      return 0;
    case 'always-defect':
      return 1;
    case 'tit-for-tat':
      return round === 0 || partnerHistory[round - 1] === 'cooperate' ? 0 : 1;
    case 'generous-tft': {
      if (round === 0) return 0;
      if (partnerHistory[round - 1] === 'cooperate') return 0;
      return rng.next() < (species.forgiveProb ?? 1 / 3) ? 2 : 1;
    }
    case 'pavlov': {
      if (round === 0) return 0;
      const lastMe = myHistory[round - 1];
      const lastThem = partnerHistory[round - 1];
      const won = (lastMe === 'cooperate' && lastThem === 'cooperate') || (lastMe === 'defect' && lastThem === 'cooperate');
      const next = won ? lastMe : lastMe === 'cooperate' ? 'defect' : 'cooperate';
      return next === 'cooperate' ? 0 : 1;
    }
    case 'grim-trigger':
      return partnerDefected ? 1 : 0;
    case 'random':
      return rng.next() < (species.cooperateProb ?? 0.5) ? 0 : 1;
    case 'ai-agent': {
      if (round === 0) {
        const prompt = (species.aiPrompt || '').toLowerCase();
        const looksAggressive = prompt.includes('oportunista') || prompt.includes('calculista');
        return looksAggressive && rng.next() < 0.45 ? 1 : 0;
      }
      if (partnerHistory[round - 1] === 'defect') {
        return rng.next() < 0.25 ? 2 : 1;
      }
      return 0;
    }
  }
}

function classifyOutcome(a: Action, b: Action): RoundOutcome {
  if (a === 'cooperate' && b === 'cooperate') return 'coop-coop';
  if (a === 'defect' && b === 'cooperate') return 'a-exploits-b';
  if (a === 'cooperate' && b === 'defect') return 'b-exploits-a';
  return 'fight';
}

function hasChoice(res: AiDecisionResult): boolean {
  return Boolean(res.choice || res.action);
}

function actionFromResult(res: AiDecisionResult): Action {
  if (res.action === 'cooperate' || res.action === 'defect') return res.action;
  return res.choice === 'defect' ? 'defect' : 'cooperate';
}

interface PairTrack {
  spotIndex: number;
  a: AgentState;
  b: AgentState;
  /** Grupo de cada lado no momento do encontro (antes de qualquer conversão). */
  spA: SpeciesConfig;
  spB: SpeciesConfig;
  histA: Action[];
  histB: Action[];
  aDefected: boolean;
  bDefected: boolean;
  rounds: RoundEvent[];
  /** Território: batalhas vencidas nas rodadas. */
  scoreA: number;
  scoreB: number;
  /** Território: saques feitos sobre um lado que propôs tratado. */
  plundersA: number;
  plundersB: number;
  lastSayA?: string;
  lastSayB?: string;
  /** Mesma facção em paz ou mesma bancada: ninguém decide nada. */
  auto: boolean;
}

interface GenStats {
  fights: number;
  cooperations: number;
  exploitations: number;
  mistakes: number;
  forgives: number;
}

function emptyStats(): GenStats {
  return { fights: 0, cooperations: 0, exploitations: 0, mistakes: 0, forgives: 0 };
}

const SOLO_ROUND: RoundEvent = {
  roundIndex: 0,
  intendedA: 'cooperate',
  actualA: 'cooperate',
  mistakeA: false,
  forgaveA: false,
  outcome: 'solo',
};

export class SimulationEngine {
  public rules: SimulationRules;
  public speciesList: SpeciesConfig[];
  public speciesMap: Map<string, SpeciesConfig>;
  public agents: AgentState[] = [];
  public generation = 0;
  public history: GenerationSnapshot[] = [];
  public recentAiThoughts: AiThoughtLog[] = [];
  public recentEvents: WorldEvent[] = [];
  /** Dono de cada ponto (cenário de território). */
  public spotOwners: Array<string | null> = [];
  public government: GovernmentState | null = null;

  private nextAgentId = 1;
  private rng: SeededRandom;
  private publicCapital = 0;
  private publicBoost = 0;
  /** Ganho de cada cidadão no ciclo vindo do investimento público. */
  private genPublicGain = new Map<number, number>();
  private termStartWealth = new Map<number, number>();
  private genCoops = new Map<number, number>();
  private genDefects = new Map<number, number>();
  private genConverted: number[] = [];
  private genEvents: WorldEvent[] = [];
  private genAiThoughts: AiThoughtLog[] = [];
  private territoryCount = new Map<string, number>();
  private dominanceAnnounced: string | null = null;
  /** Cenário "Sociedades": estado das sociedades e da terra. */
  public societyWorld: SocietyWorld | null = null;
  /** Último livro-caixa do ano (sociedades), para testes de conservação. */
  public lastSocietyLedger: Record<string, import('./societies').SocietyLedger> = {};

  constructor(rules: SimulationRules, species: SpeciesConfig[]) {
    this.rules = normalizeRules(structuredClone(rules));
    this.speciesList = structuredClone(species);
    this.speciesMap = new Map(this.speciesList.map((s) => [s.id, s]));
    this.rng = new SeededRandom(rules.seed ?? Math.floor(Math.random() * 0xffffffff));
    this.reset();
  }

  /**
   * Fotografia completa do motor: com ela a simulação continua exatamente de onde parou,
   * com a mesma sequência aleatória (salvar e carregar estado).
   */
  public exportState(): EngineSaveState {
    return structuredClone({
      version: 1 as const,
      rules: this.rules,
      species: this.speciesList,
      agents: this.agents,
      generation: this.generation,
      history: this.history,
      spotOwners: this.spotOwners,
      government: this.government,
      nextAgentId: this.nextAgentId,
      rngState: this.rng.getState(),
      publicCapital: this.publicCapital,
      publicBoost: this.publicBoost,
      termStartWealth: [...this.termStartWealth.entries()],
      dominanceAnnounced: this.dominanceAnnounced,
      societyWorld: this.societyWorld ? this.societyWorld.state : undefined,
    });
  }

  public static fromState(state: EngineSaveState): SimulationEngine {
    if (!state || state.version !== 1 || !Array.isArray(state.agents) || !Array.isArray(state.species)) {
      throw new Error('Arquivo de estado inválido ou de outra versão.');
    }
    const eng = new SimulationEngine(state.rules, state.species);
    const s = structuredClone(state);
    eng.agents = s.agents;
    eng.generation = s.generation;
    eng.history = s.history.length > 0 ? s.history : eng.history;
    eng.spotOwners = s.spotOwners;
    eng.government = s.government;
    eng.nextAgentId = s.nextAgentId;
    eng.rng.setState(s.rngState);
    eng.publicCapital = s.publicCapital;
    eng.publicBoost = s.publicBoost;
    eng.termStartWealth = new Map(s.termStartWealth);
    eng.dominanceAnnounced = s.dominanceAnnounced;
    if (eng.rules.scenario === 'societies' && s.societyWorld) {
      eng.societyWorld = new SocietyWorld(s.societyWorld as SocietyWorldState);
    }
    eng.syncSpotOwners();
    return eng;
  }

  public updateConfig(rules: SimulationRules, species: SpeciesConfig[], resetPopulation = false): void {
    this.rules = normalizeRules(structuredClone(rules));
    this.speciesList = structuredClone(species);
    this.speciesMap = new Map(this.speciesList.map((s) => [s.id, s]));
    if (resetPopulation) {
      this.rng = new SeededRandom(rules.seed ?? Math.floor(Math.random() * 0xffffffff));
      this.reset();
    } else {
      this.syncSpotOwners();
    }
  }

  public reset(): GenerationSnapshot {
    if (this.rules.seed !== undefined) {
      this.rng = new SeededRandom(this.rules.seed);
    }
    this.generation = 0;
    this.nextAgentId = 1;
    this.agents = [];
    this.history = [];
    this.recentAiThoughts = [];
    this.recentEvents = [];
    this.spotOwners = new Array<string | null>(this.spotCount()).fill(null);
    this.government = null;
    this.publicCapital = 0;
    this.publicBoost = 0;
    this.genPublicGain.clear();
    this.termStartWealth.clear();
    this.genConverted = [];
    this.genEvents = [];
    this.genAiThoughts = [];
    this.pendingSocietyThoughts = [];
    this.lastSocietyLedger = {};
    this.dominanceAnnounced = null;

    for (const sp of this.speciesList) {
      if (!sp.enabled) continue;
      for (let i = 0; i < sp.initialCount; i++) {
        this.agents.push(this.createAgent(sp.id, 0));
      }
    }

    this.societyWorld = null;
    if (this.rules.scenario === 'societies') {
      this.societyWorld = new SocietyWorld();
      this.spotOwners = this.societyWorld.init(this.societyHost(), this.spotCount());
      // Idade espalhada: a população inicial não envelhece toda junta
      for (const a of this.agents) a.age = Math.floor(this.rng.next() * 40);
    }

    const snap = this.buildSnapshot(0, 0, 0, emptyStats(), []);
    this.history.push(snap);
    return snap;
  }

  /** Ponte para o mundo das sociedades: o mesmo gerador, os mesmos agentes e os mesmos eventos. */
  private societyHost(): SocietyHost {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const eng = this;
    return {
      get rules() {
        return eng.rules;
      },
      get speciesList() {
        return eng.speciesList;
      },
      get speciesMap() {
        return eng.speciesMap;
      },
      get agents() {
        return eng.agents;
      },
      set agents(v: AgentState[]) {
        eng.agents = v;
      },
      get generation() {
        return eng.generation;
      },
      rng: this.rng,
      createAgent: (speciesId: string, birthGen: number) => eng.createAgent(speciesId, birthGen),
      pushEvent: (kind: WorldEventKind, text: string, speciesId?: string) => eng.pushEvent(kind, text, speciesId),
    };
  }

  private spotCount(): number {
    return Math.max(4, this.rules.foodSpots);
  }

  private syncSpotOwners(): void {
    const n = this.spotCount();
    if (this.spotOwners.length === n) return;
    const next = new Array<string | null>(n).fill(null);
    for (let i = 0; i < Math.min(n, this.spotOwners.length); i++) next[i] = this.spotOwners[i];
    this.spotOwners = next;
  }

  private initialResource(): number {
    return this.rules.scenario === 'territory'
      ? this.rules.territory.initialPower
      : this.rules.economy.initialWealth;
  }

  private createAgent(speciesId: string, birthGen: number, mutatedFrom?: string): AgentState {
    let conviction = 1;
    if (this.rules.scenario === 'debate') {
      const base = this.speciesMap.get(speciesId)?.initialConviction ?? this.rules.debate.initialConviction;
      conviction = Math.max(0.05, Math.min(1, base + (this.rng.next() - 0.5) * 0.16));
    }
    return {
      id: this.nextAgentId++,
      speciesId,
      birthGen,
      age: 0,
      alive: true,
      wealth: this.initialResource(),
      conviction,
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
    const n = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
    if (!sp || n === 0) return [];
    sp.enabled = true;
    const added: AgentState[] = [];
    for (let i = 0; i < n; i++) {
      const a = this.createAgent(speciesId, this.generation);
      this.agents.push(a);
      added.push(a);
    }
    if (this.history.length > 0) {
      const last = this.history[this.history.length - 1];
      last.counts[speciesId] = (last.counts[speciesId] || 0) + added.length;
      last.totalAlive = this.agents.length;
    }
    return added;
  }

  private assignToSpots(): Array<{ spotIndex: number; members: AgentState[] }> {
    const spotCount = this.spotCount();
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
      agent.convertedFrom = undefined;
      if (cursor < openIndices.length) {
        const spotIdx = openIndices[cursor++];
        const slot = spots[spotIdx].members.length as 0 | 1;
        agent.spotIndex = spotIdx;
        agent.slotInSpot = slot;
        spots[spotIdx].members.push(agent);
      } else {
        // Excess population beyond 2 * foodSpots cannot find a spot this cycle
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
    if (this.rules.scenario === 'societies') return this.executeSocietyYear(new Map());
    return this.executeGenerationSync();
  }

  public async stepGenerationAsync(aiDecider?: AiDeciderFn): Promise<GenerationFrame> {
    if (this.rules.scenario === 'societies') {
      const choices = new Map<string, { policy: import('./types').SocietyPolicyId; target: string | null }>();
      if (aiDecider && this.societyWorld) {
        const items = this.societyWorld.buildAiRequests(this.societyHost(), this.generation + 1);
        if (items.length > 0) {
          const map = await this.askAi(aiDecider, items);
          for (const req of items) {
            const res = map.get(req.requestId);
            const parsed = SocietyWorld.parseAiChoice(res);
            if (!parsed) continue;
            choices.set(req.speciesId, parsed);
            const label = req.options.find((o) => o.id === res!.choice)?.label ?? res!.choice ?? '';
            this.pendingSocietyThoughts.push({
              id: `g${this.generation + 1}-soc-${req.speciesId}`,
              generation: this.generation + 1,
              round: 0,
              agentId: 0,
              speciesId: req.speciesId,
              speciesName: req.speciesName,
              partnerSpeciesName: '',
              choiceLabel: label.split(':')[0],
              kind: 'policy',
              thought: res!.thought,
              model: res!.model,
              usedFallback: res!.usedFallback,
            });
          }
        }
      }
      return this.executeSocietyYear(choices);
    }
    const hasAi = this.agents.some((a) => this.speciesMap.get(a.speciesId)?.behavior === 'ai-agent');
    if (!hasAi || !aiDecider) {
      return this.executeGenerationSync();
    }
    return this.executeGenerationWithAi(aiDecider);
  }

  // ---------------------------------------------------------------------------
  // Ciclo de uma geração
  // ---------------------------------------------------------------------------

  private pendingSocietyThoughts: AiThoughtLog[] = [];

  /** Um ano do cenário "Sociedades". */
  private executeSocietyYear(
    choices: Map<string, { policy: import('./types').SocietyPolicyId; target: string | null }>,
  ): GenerationFrame {
    this.beginGeneration();
    this.genAiThoughts.push(...this.pendingSocietyThoughts);
    this.pendingSocietyThoughts = [];
    if (!this.societyWorld) {
      this.societyWorld = new SocietyWorld();
      this.spotOwners = this.societyWorld.init(this.societyHost(), this.spotCount());
    }
    for (const a of this.agents) {
      a.justBorn = false;
      a.convertedFrom = undefined;
    }
    const world = this.societyWorld;
    const res = world.step(this.societyHost(), choices);
    this.lastSocietyLedger = res.ledger;
    this.spotOwners = world.spotOwners();
    for (const id of res.converted) this.genConverted.push(id);
    const stats = emptyStats();
    stats.fights = res.fights;
    stats.cooperations = res.cooperations;
    const died = [...new Set(res.died)];
    const snapshot = this.buildSnapshot(this.generation, died.length, res.born.length, stats, this.genAiThoughts);
    if (snapshot.dominantSpeciesId && snapshot.dominantSpeciesId !== this.dominanceAnnounced) {
      const name = this.speciesMap.get(snapshot.dominantSpeciesId)?.name ?? snapshot.dominantSpeciesId;
      this.pushEvent('domination', `${name}: domínio sobre a ilha inteira`, snapshot.dominantSpeciesId);
    }
    this.dominanceAnnounced = snapshot.dominantSpeciesId;
    this.history.push(snapshot);
    if (this.history.length > 2500) this.history.shift();
    if (this.genAiThoughts.length > 0) {
      this.recentAiThoughts = [...this.genAiThoughts.slice(-30), ...this.recentAiThoughts].slice(0, 80);
    }
    return {
      generation: this.generation,
      encounters: res.encounters,
      bornAgents: res.born.map((a) => ({ ...a })),
      diedAgentIds: died,
      convertedAgentIds: [...this.genConverted],
      spotOwners: [...this.spotOwners],
      spotLevels: world.spotLevels(),
      events: [...this.genEvents],
      snapshot,
      agentsAfter: this.agents.map((a) => ({ ...a })),
    };
  }

  private beginGeneration(): void {
    this.generation += 1;
    this.genConverted = [];
    this.genEvents = [];
    this.genAiThoughts = [];
    this.genCoops.clear();
    this.genDefects.clear();

    const scenario = this.rules.scenario;
    if (scenario === 'territory') {
      this.syncSpotOwners();
      this.territoryCount = this.countTerritory();
    }
    if (scenario === 'politics') {
      this.genPublicGain.clear();
      let total = 0;
      for (const a of this.agents) total += a.wealth;
      this.publicBoost = Math.min(
        PUBLIC_BOOST_CAP,
        (this.publicCapital / Math.max(1, total)) * this.rules.politics.publicReturn,
      );
      if (this.government && this.government.regime !== this.rules.politics.regime) {
        // O regime foi trocado no meio da simulação: o governo anterior cai sem evento de golpe
        this.clearGovernment();
      }
    }
  }

  private makePair(spotIndex: number, a: AgentState, b: AgentState): PairTrack {
    const scenario = this.rules.scenario;
    const sameGroup = a.speciesId === b.speciesId;
    const auto =
      sameGroup &&
      (scenario === 'debate' || (scenario === 'territory' && this.rules.territory.kinPeace));
    return {
      spotIndex,
      a,
      b,
      spA: this.speciesMap.get(a.speciesId)!,
      spB: this.speciesMap.get(b.speciesId)!,
      histA: [],
      histB: [],
      aDefected: false,
      bDefected: false,
      rounds: [],
      scoreA: 0,
      scoreB: 0,
      plundersA: 0,
      plundersB: 0,
      auto,
    };
  }

  private executeGenerationSync(): GenerationFrame {
    this.beginGeneration();
    if (this.rules.scenario === 'politics' && this.needsLeaderSelection()) {
      this.selectLeader(new Map());
    }

    const spots = this.assignToSpots();
    const encounters: EncounterRecord[] = [];
    const stats = emptyStats();
    const numRounds = Math.max(1, this.rules.roundsPerEncounter);

    for (const spot of spots) {
      if (spot.members.length === 0) continue;

      if (spot.members.length === 1) {
        encounters.push(this.resolveSoloEncounter(spot.spotIndex, spot.members[0], [{ ...SOLO_ROUND }]));
        continue;
      }

      const pair = this.makePair(spot.spotIndex, spot.members[0], spot.members[1]);
      for (let r = 0; r < numRounds; r++) {
        this.playPairRound(pair, r, stats);
      }
      encounters.push(this.resolvePairEncounter(pair));
    }

    return this.finalizeGeneration(encounters, stats);
  }

  private async executeGenerationWithAi(aiDecider: AiDeciderFn): Promise<GenerationFrame> {
    this.beginGeneration();
    if (this.rules.scenario === 'politics' && this.needsLeaderSelection()) {
      await this.selectLeaderWithAi(aiDecider);
    }

    const spots = this.assignToSpots();
    const encounters: EncounterRecord[] = [];
    const stats = emptyStats();
    const numRounds = Math.max(1, this.rules.roundsPerEncounter);
    const pairs: PairTrack[] = [];

    for (const spot of spots) {
      if (spot.members.length === 0) continue;
      if (spot.members.length === 1) {
        encounters.push(this.resolveSoloEncounter(spot.spotIndex, spot.members[0], [{ ...SOLO_ROUND }]));
        continue;
      }
      pairs.push(this.makePair(spot.spotIndex, spot.members[0], spot.members[1]));
    }

    // Uma leva de chamadas por rodada, com todos os agentes de IA ativos juntos
    for (let r = 0; r < numRounds; r++) {
      const aiRequests: AiDecisionRequestItem[] = [];
      for (const pair of pairs) {
        if (pair.auto) continue;
        if (pair.spA.behavior === 'ai-agent') aiRequests.push(this.buildMoveRequest(pair, 'A', r, numRounds));
        if (pair.spB.behavior === 'ai-agent') aiRequests.push(this.buildMoveRequest(pair, 'B', r, numRounds));
      }

      const aiMap = await this.askAi(aiDecider, aiRequests);
      for (const pair of pairs) {
        this.playPairRound(
          pair,
          r,
          stats,
          aiMap.get(`${pair.spotIndex}-A-${r}`),
          aiMap.get(`${pair.spotIndex}-B-${r}`),
        );
      }
    }

    for (const pair of pairs) {
      encounters.push(this.resolvePairEncounter(pair));
    }

    return this.finalizeGeneration(encounters, stats);
  }

  private async askAi(
    aiDecider: AiDeciderFn,
    items: AiDecisionRequestItem[],
  ): Promise<Map<string, AiDecisionResult>> {
    const map = new Map<string, AiDecisionResult>();
    if (items.length === 0) return map;
    try {
      const results = await aiDecider(items);
      for (const res of results) map.set(res.requestId, res);
    } catch {
      // Sem resposta: cada agente cai na heurística local
    }
    return map;
  }

  private playPairRound(
    pair: PairTrack,
    r: number,
    stats: GenStats,
    aiResA?: AiDecisionResult,
    aiResB?: AiDecisionResult,
  ): void {
    const { a, b } = pair;
    let intendedA: Action = 'cooperate';
    let forgaveA = false;
    let actualA: Action = 'cooperate';
    let mistakeA = false;
    let intendedB: Action = 'cooperate';
    let forgaveB = false;
    let actualB: Action = 'cooperate';
    let mistakeB = false;

    if (!pair.auto) {
      // Resposta sem escolha (modelo falhou): o agente decide pela regra local
      const usableA = aiResA && hasChoice(aiResA) ? aiResA : undefined;
      const usableB = aiResB && hasChoice(aiResB) ? aiResB : undefined;
      if (usableA) {
        intendedA = actionFromResult(usableA);
        forgaveA = pair.histB[r - 1] === 'defect' && intendedA === 'cooperate';
      } else {
        const codeA = decideFixedCode(pair.spA, pair.histA, pair.histB, this.rng, pair.bDefected);
        intendedA = codeA === 1 ? 'defect' : 'cooperate';
        forgaveA = codeA === 2;
      }
      if (usableB) {
        intendedB = actionFromResult(usableB);
        forgaveB = pair.histA[r - 1] === 'defect' && intendedB === 'cooperate';
      } else {
        const codeB = decideFixedCode(pair.spB, pair.histB, pair.histA, this.rng, pair.aDefected);
        intendedB = codeB === 1 ? 'defect' : 'cooperate';
        forgaveB = codeB === 2;
      }
      const err = this.rules.errorRate;
      if (err > 0 && intendedA === 'cooperate' && this.rng.next() < err) {
        actualA = 'defect';
        mistakeA = true;
      } else {
        actualA = intendedA;
      }
      if (err > 0 && intendedB === 'cooperate' && this.rng.next() < err) {
        actualB = 'defect';
        mistakeB = true;
      } else {
        actualB = intendedB;
      }
    }

    pair.histA.push(actualA);
    pair.histB.push(actualB);
    if (actualA === 'defect') pair.aDefected = true;
    if (actualB === 'defect') pair.bDefected = true;
    const outcome = classifyOutcome(actualA, actualB);

    if (mistakeA) stats.mistakes++;
    if (mistakeB) stats.mistakes++;
    if (forgaveA) stats.forgives++;
    if (forgaveB) stats.forgives++;
    if (outcome === 'coop-coop') stats.cooperations++;
    else if (outcome === 'fight') stats.fights++;
    else stats.exploitations++;

    a.lastAction = actualA;
    b.lastAction = actualB;
    if (actualA === 'cooperate') a.totalCoops++;
    else a.totalDefects++;
    if (actualB === 'cooperate') b.totalCoops++;
    else b.totalDefects++;
    if (mistakeA) a.totalMistakes++;
    if (mistakeB) b.totalMistakes++;
    if (forgaveA) a.totalForgives++;
    if (forgaveB) b.totalForgives++;

    if (aiResA) this.logMoveThought(pair, 'A', r, intendedA, aiResA);
    if (aiResB) this.logMoveThought(pair, 'B', r, intendedB, aiResB);

    let deltas: { deltaA: number; deltaB: number } | undefined;
    switch (this.rules.scenario) {
      case 'economy-100':
        deltas = this.applyEconomyRound(a, b, outcome, 0);
        break;
      case 'politics':
        this.bumpCycleCount(a, actualA);
        this.bumpCycleCount(b, actualB);
        if (outcome === 'coop-coop' && this.publicBoost > 0) {
          const extra =
            Math.max(1, Math.min(a.wealth, b.wealth) * this.rules.economy.tradeStakePct) * this.publicBoost;
          this.genPublicGain.set(a.id, (this.genPublicGain.get(a.id) ?? 0) + extra);
          this.genPublicGain.set(b.id, (this.genPublicGain.get(b.id) ?? 0) + extra);
        }
        deltas = this.applyEconomyRound(a, b, outcome, this.publicBoost);
        break;
      case 'territory':
        deltas = this.applyTerritoryRound(pair, outcome);
        break;
      case 'debate':
        this.applyDebateRound(pair, outcome, aiResA?.persuaded, aiResB?.persuaded);
        break;
      default:
        break;
    }

    pair.rounds.push({
      roundIndex: r,
      intendedA,
      actualA,
      mistakeA,
      forgaveA,
      thoughtA: aiResA?.thought,
      intendedB,
      actualB,
      mistakeB,
      forgaveB,
      thoughtB: aiResB?.thought,
      outcome,
      wealthDeltaA: deltas?.deltaA,
      wealthDeltaB: deltas?.deltaB,
    });
  }

  private bumpCycleCount(agent: AgentState, action: Action): void {
    const map = action === 'cooperate' ? this.genCoops : this.genDefects;
    map.set(agent.id, (map.get(agent.id) ?? 0) + 1);
  }

  private logMoveThought(pair: PairTrack, side: 'A' | 'B', r: number, action: Action, res: AiDecisionResult): void {
    const me = side === 'A' ? pair.a : pair.b;
    const spMe = side === 'A' ? pair.spA : pair.spB;
    const spOther = side === 'A' ? pair.spB : pair.spA;
    me.lastThought = res.thought;
    if (side === 'A') pair.lastSayA = res.thought;
    else pair.lastSayB = res.thought;
    const v = this.rules.vocab;
    this.genAiThoughts.push({
      id: `g${this.generation}-r${r}-a${me.id}`,
      generation: this.generation,
      round: r + 1,
      agentId: me.id,
      speciesId: spMe.id,
      speciesName: spMe.name,
      partnerSpeciesName: spOther.name,
      action,
      choiceLabel: action === 'cooperate' ? v.coopPast : v.defectPast,
      kind: 'move',
      thought: res.thought,
      model: res.model,
      usedFallback: res.usedFallback,
    });
  }

  // ---------------------------------------------------------------------------
  // Pedidos para agentes de IA
  // ---------------------------------------------------------------------------

  private buildMoveRequest(pair: PairTrack, side: 'A' | 'B', r: number, numRounds: number): AiDecisionRequestItem {
    const me = side === 'A' ? pair.a : pair.b;
    const other = side === 'A' ? pair.b : pair.a;
    const spMe = side === 'A' ? pair.spA : pair.spB;
    const spOther = side === 'A' ? pair.spB : pair.spA;
    const histMe = side === 'A' ? pair.histA : pair.histB;
    const histOther = side === 'A' ? pair.histB : pair.histA;
    const otherSay = side === 'A' ? pair.lastSayB : pair.lastSayA;
    const v = this.rules.vocab;
    const scenario = this.rules.scenario;
    const fmt = (h: Action[]) =>
      h.length === 0 ? 'nenhuma ainda' : h.map((x) => (x === 'cooperate' ? v.coopPast : v.defectPast)).join(', ');
    const who = (sp: SpeciesConfig) => `"${sp.name}"${sp.stance ? ` (${sp.stance})` : ''}`;

    const lines: string[] = [
      v.context,
      `${v.timeLabel} ${this.generation}, rodada ${r + 1} de ${numRounds} com o mesmo parceiro.`,
      `Você é do grupo ${who(spMe)}. O outro é do grupo ${who(spOther)}.`,
    ];
    let bucket = '';

    if (usesWealth(scenario)) {
      lines.push(`Seu saldo: R$ ${me.wealth.toFixed(0)}. Saldo do outro: R$ ${other.wealth.toFixed(0)}.`);
      bucket = String(Math.round(me.wealth / 50));
    }
    if (scenario === 'politics') {
      lines.push(this.describeGovernment());
      bucket += `|${this.government?.leaderSpeciesId ?? '-'}`;
    }
    if (scenario === 'territory') {
      const owner = this.spotOwners[pair.spotIndex];
      const ownerName = owner ? this.speciesMap.get(owner)?.name ?? owner : 'ninguém';
      const total = this.spotOwners.length;
      lines.push(
        `Sua força: ${me.wealth.toFixed(1)}. Força do outro: ${other.wealth.toFixed(1)}. Este território pertence a: ${ownerName}.`,
        `Sua facção controla ${this.territoryCount.get(spMe.id) ?? 0} de ${total} territórios; a do outro controla ${this.territoryCount.get(spOther.id) ?? 0}.`,
      );
      bucket = `${me.wealth >= other.wealth ? 'F' : 'f'}${owner === spMe.id ? 'C' : owner === spOther.id ? 'I' : 'N'}`;
    }
    if (scenario === 'debate') {
      lines.push(
        `Tema em debate: "${this.rules.debate.topic}".`,
        `Sua convicção na própria posição: ${Math.round(clamp01(me.conviction) * 100)}%.`,
      );
      if (otherSay) lines.push(`Último argumento do outro: "${otherSay}"`);
      bucket = String(Math.round(clamp01(me.conviction) * 4));
    }
    if (this.rules.errorRate > 0) {
      lines.push(
        `Há ${(this.rules.errorRate * 100).toFixed(0)}% de chance de uma jogada "${v.coopLabel}" sair trocada sem querer.`,
      );
    }
    lines.push(`Suas jogadas até aqui: ${fmt(histMe)}. Jogadas do outro: ${fmt(histOther)}.`);

    const model = spMe.aiModel || '';
    return {
      requestId: `${pair.spotIndex}-${side}-${r}`,
      agentId: me.id,
      speciesId: spMe.id,
      speciesName: spMe.name,
      partnerSpeciesName: spOther.name,
      systemPrompt: spMe.aiPrompt || 'Sobreviva e maximize o sucesso do seu grupo.',
      model,
      temperature: spMe.aiTemperature ?? 0.4,
      scenario,
      kind: 'move',
      situation: lines.join('\n'),
      options: [
        { id: 'cooperate', label: v.coopLabel },
        { id: 'defect', label: v.defectLabel },
      ],
      dedupKey: [spMe.id, model, spOther.id, r, histMe.join(''), histOther.join(''), bucket].join('|'),
      askPersuaded: scenario === 'debate' && Boolean(otherSay),
      generation: this.generation,
      roundIndex: r,
      totalRounds: numRounds,
    };
  }

  private describeGovernment(): string {
    const gov = this.government;
    const regime = this.rules.politics.regime;
    if (!gov || gov.leaderSpeciesId === null || !gov.platform) {
      return regime === 'anarquia'
        ? 'Não há governo (anarquia): ninguém cobra imposto nem fiscaliza.'
        : 'Ainda não há governo formado.';
    }
    const leaderName = this.speciesMap.get(gov.leaderSpeciesId)?.name ?? gov.leaderSpeciesId;
    return `Governo atual (${REGIME_INFO[gov.regime].label}): grupo "${leaderName}", plataforma "${gov.platform.name}" (${describePlatform(gov.platform)}), aprovação ${Math.round(gov.approval * 100)}%.`;
  }

  // ---------------------------------------------------------------------------
  // Economia e política
  // ---------------------------------------------------------------------------

  private applyEconomyRound(
    a: AgentState,
    b: AgentState,
    outcome: RoundOutcome,
    extraSurplusPct: number,
  ): { deltaA: number; deltaB: number } {
    const eco = this.rules.economy;
    // Yard-sale / trade model blended with cooperation surplus & predatory theft
    const stake = Math.max(1, Math.min(a.wealth, b.wealth) * eco.tradeStakePct);
    let deltaA = 0;
    let deltaB = 0;

    if (outcome === 'coop-coop') {
      // Mutual trade with small random luck swing + cooperation surplus!
      const luck = (this.rng.next() < 0.5 ? 1 : -1) * stake * 0.55;
      const surplus = stake * (eco.coopSurplusPct + extraSurplusPct);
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

  private clearGovernment(): void {
    this.government = null;
    for (const a of this.agents) a.isLeader = false;
  }

  private needsLeaderSelection(): boolean {
    if (this.rules.politics.regime === 'anarquia' || this.agents.length === 0) return false;
    const gov = this.government;
    if (!gov || gov.leaderAgentId === null) return true;
    if (!this.agents.some((a) => a.id === gov.leaderAgentId)) return true;
    return this.generation >= gov.nextElectionGen;
  }

  private livingCandidates(): SpeciesConfig[] {
    const alive = new Set(this.agents.map((a) => a.speciesId));
    return this.speciesList.filter((s) => alive.has(s.id));
  }

  private eligibleVoters(): AgentState[] {
    if (this.rules.politics.regime !== 'oligarquia') return this.agents;
    const sorted = [...this.agents].sort((x, y) => y.wealth - x.wealth || x.id - y.id);
    const n = Math.max(1, Math.ceil(sorted.length * this.rules.politics.oligarchyPct));
    return sorted.slice(0, n);
  }

  private meanWealth(): number {
    if (this.agents.length === 0) return 0;
    return this.agents.reduce((acc, a) => acc + a.wealth, 0) / this.agents.length;
  }

  /** O mais rico da lista; empate é decidido por sorteio para não favorecer o primeiro grupo. */
  private richestOf(list: AgentState[]): AgentState | null {
    if (list.length === 0) return null;
    let best = -Infinity;
    for (const a of list) best = Math.max(best, a.wealth);
    const top = list.filter((a) => a.wealth >= best - 1e-9);
    return top.length === 1 ? top[0] : this.rng.pick(top);
  }

  private ruleVote(
    agent: AgentState,
    candidates: SpeciesConfig[],
    meanWealth: number,
    incumbentId: string | null,
    groupSizes: Map<string, number>,
  ): string {
    const pol = this.rules.politics;
    const own = candidates.find((c) => c.id === agent.speciesId);
    if (own && this.rng.next() < pol.loyalty) return own.id;

    const w = meanWealth > 0 ? agent.wealth / meanWealth : 1;
    const evader = agent.totalDefects > agent.totalCoops;
    const startW = this.termStartWealth.get(agent.id);
    const betterOff = startW === undefined ? 0.5 : agent.wealth >= startW ? 1 : 0;
    const groupSize = groupSizes.get(agent.speciesId) ?? 0;
    const groupFactor = Math.min(4, this.agents.length / Math.max(1, groupSize));

    let bestId = candidates[0].id;
    let bestU = -Infinity;
    for (const c of candidates) {
      const p = c.platform ?? DEFAULT_PLATFORM;
      const net = p.taxRate * (1 - p.favoritism);
      let u =
        -p.taxRate * w + // o que paga, proporcional ao patrimônio
        net * p.redistribution + // o que recebe de volta, igual para todos
        net * (1 - p.redistribution) * (pol.publicReturn - 0.4) + // retorno do investimento público
        (c.id === agent.speciesId ? p.taxRate * p.favoritism * groupFactor : 0) + // desvio para o próprio grupo
        (evader ? -0.3 : 0.03) * p.enforcement;
      if (c.id === incumbentId) u += (betterOff - 0.5) * 0.4;
      u += this.rng.next() * 0.04;
      if (u > bestU) {
        bestU = u;
        bestId = c.id;
      }
    }
    return bestId;
  }

  private pushEvent(kind: WorldEventKind, text: string, speciesId?: string): void {
    const ev: WorldEvent = { kind, generation: this.generation, text, speciesId };
    this.genEvents.push(ev);
    this.recentEvents = [ev, ...this.recentEvents].slice(0, 40);
  }

  private selectLeader(aiVotes: Map<number, string>): void {
    const pol = this.rules.politics;
    const regime = pol.regime;
    if (regime === 'anarquia' || this.agents.length === 0) {
      this.clearGovernment();
      return;
    }

    const prev = this.government;
    const nameOf = (id: string) => this.speciesMap.get(id)?.name ?? id;
    const voteShare: Record<string, number> = {};
    let leader: AgentState | null = null;
    let eventKind: WorldEventKind = 'election';
    let text = '';
    let coups = prev?.coups ?? 0;

    if (regime === 'democracia' || regime === 'oligarquia') {
      const candidates = this.livingCandidates();
      const voters = this.eligibleVoters();
      const mean = this.meanWealth();
      const groupSizes = new Map<string, number>();
      for (const a of this.agents) groupSizes.set(a.speciesId, (groupSizes.get(a.speciesId) ?? 0) + 1);
      const tally = new Map<string, number>();
      for (const voter of voters) {
        const aiVote = aiVotes.get(voter.id);
        const vote =
          aiVote && candidates.some((c) => c.id === aiVote)
            ? aiVote
            : this.ruleVote(voter, candidates, mean, prev?.leaderSpeciesId ?? null, groupSizes);
        tally.set(vote, (tally.get(vote) ?? 0) + 1);
      }
      let best = -1;
      let winners: string[] = [];
      for (const [id, n] of tally) {
        if (n > best) {
          best = n;
          winners = [id];
        } else if (n === best) {
          winners.push(id);
        }
        voteShare[id] = Number((n / voters.length).toFixed(3));
      }
      const winnerId = winners.length === 1 ? winners[0] : this.rng.pick(winners);
      leader = this.richestOf(this.agents.filter((a) => a.speciesId === winnerId));
      const pct = Math.round((best / Math.max(1, voters.length)) * 100);
      text =
        regime === 'oligarquia'
          ? `A elite (${voters.length} mais ricos) escolheu ${nameOf(winnerId)} com ${pct}% dos votos`
          : `Eleição: ${nameOf(winnerId)} venceu com ${pct}% dos votos`;
    } else if (regime === 'sorteio') {
      leader = this.rng.pick(this.agents);
      text = `Sorteio: um cidadão de ${nameOf(leader.speciesId)} assume o governo`;
    } else if (regime === 'tecnocracia') {
      let bestRatio = -1;
      let top: AgentState[] = [];
      for (const a of this.agents) {
        const plays = a.totalCoops + a.totalDefects;
        const ratio = plays === 0 ? 0.5 : a.totalCoops / plays;
        if (ratio > bestRatio + 1e-9) {
          bestRatio = ratio;
          top = [a];
        } else if (Math.abs(ratio - bestRatio) <= 1e-9) {
          top.push(a);
        }
      }
      leader = this.richestOf(top);
      if (leader) text = `Tecnocracia: o maior contribuinte, de ${nameOf(leader.speciesId)}, assume o governo`;
    } else {
      // Autocracia: o líder só sai por golpe
      const current =
        prev && prev.regime === 'autocracia'
          ? this.agents.find((a) => a.id === prev.leaderAgentId)
          : undefined;
      if (!current) {
        const founders = pol.rulingSpeciesId
          ? this.agents.filter((a) => a.speciesId === pol.rulingSpeciesId)
          : [];
        leader = this.richestOf(founders.length > 0 ? founders : this.agents);
        if (leader) text = `Autocracia: ${nameOf(leader.speciesId)} toma o poder`;
      } else if (prev && prev.approval < pol.revoltThreshold) {
        for (const a of this.agents) {
          a.wealth = Math.max(1, round2(a.wealth * (1 - pol.revoltCostPct)));
        }
        const rivals = this.agents.filter((a) => a.speciesId !== current.speciesId);
        leader =
          this.richestOf(rivals.length > 0 ? rivals : this.agents.filter((a) => a.id !== current.id)) ??
          current;
        coups += 1;
        eventKind = 'coup';
        text = `Golpe: com ${Math.round(prev.approval * 100)}% de aprovação, ${nameOf(current.speciesId)} cai e ${nameOf(leader.speciesId)} toma o poder`;
      } else {
        leader = current;
      }
    }

    if (!leader) {
      this.clearGovernment();
      return;
    }

    const sameLeader = prev?.leaderAgentId === leader.id;
    const sp = this.speciesMap.get(leader.speciesId);
    this.government = {
      regime,
      leaderAgentId: leader.id,
      leaderSpeciesId: leader.speciesId,
      platform: { ...(sp?.platform ?? DEFAULT_PLATFORM) },
      termStartGen: this.generation,
      nextElectionGen: this.generation + Math.max(1, pol.termLength),
      approval: sameLeader && prev ? prev.approval : 0.5,
      termsCount: sameLeader && regime === 'autocracia' && prev ? prev.termsCount : (prev?.termsCount ?? 0) + 1,
      coups,
      lastVoteShare: voteShare,
      lastRevenue: prev?.lastRevenue ?? 0,
    };
    for (const a of this.agents) a.isLeader = a.id === leader.id;
    this.termStartWealth = new Map(this.agents.map((a) => [a.id, a.wealth]));
    if (text) this.pushEvent(eventKind, text, leader.speciesId);
  }

  private async selectLeaderWithAi(aiDecider: AiDeciderFn): Promise<void> {
    const voteRequests = this.buildVoteRequests();
    const voteMap = await this.askAi(aiDecider, voteRequests);
    const aiVotes = new Map<number, string>();
    const logged = new Set<string>();
    for (const req of voteRequests) {
      const res = voteMap.get(req.requestId);
      if (!res?.choice) continue;
      aiVotes.set(req.agentId, res.choice);
      // Um registro por situação: agentes na mesma condição votam igual
      if (logged.has(req.dedupKey)) continue;
      logged.add(req.dedupKey);
      const label = req.options.find((o) => o.id === res.choice)?.label ?? res.choice;
      this.genAiThoughts.push({
        id: `g${this.generation}-vote-a${req.agentId}`,
        generation: this.generation,
        round: 0,
        agentId: req.agentId,
        speciesId: req.speciesId,
        speciesName: req.speciesName,
        partnerSpeciesName: '',
        choiceLabel: `votou em ${label}`,
        kind: 'vote',
        thought: res.thought,
        model: res.model,
        usedFallback: res.usedFallback,
      });
    }

    this.selectLeader(aiVotes);

    const policyRequest = this.buildPolicyRequest();
    if (!policyRequest || !this.government) return;
    const policyMap = await this.askAi(aiDecider, [policyRequest]);
    const res = policyMap.get(policyRequest.requestId);
    const idx = res?.choice ? Number(res.choice.replace(/^p/, '')) : NaN;
    const chosen = Number.isInteger(idx) ? POLICY_PRESETS[idx] : undefined;
    if (!res || !chosen || res.usedFallback) return;
    this.government.platform = { ...chosen };
    this.pushEvent(
      'policy',
      `${policyRequest.speciesName} governa com a plataforma "${chosen.name}"`,
      policyRequest.speciesId,
    );
    this.genAiThoughts.push({
      id: `g${this.generation}-policy-a${policyRequest.agentId}`,
      generation: this.generation,
      round: 0,
      agentId: policyRequest.agentId,
      speciesId: policyRequest.speciesId,
      speciesName: policyRequest.speciesName,
      partnerSpeciesName: '',
      choiceLabel: `plataforma ${chosen.name}`,
      kind: 'policy',
      thought: res.thought,
      model: res.model,
      usedFallback: res.usedFallback,
    });
  }

  private buildVoteRequests(): AiDecisionRequestItem[] {
    const regime = this.rules.politics.regime;
    if (regime !== 'democracia' && regime !== 'oligarquia') return [];
    const candidates = this.livingCandidates();
    if (candidates.length < 2) return [];
    const prev = this.government;
    const mean = this.meanWealth();
    const v = this.rules.vocab;
    const items: AiDecisionRequestItem[] = [];

    for (const voter of this.eligibleVoters()) {
      const sp = this.speciesMap.get(voter.speciesId);
      if (!sp || sp.behavior !== 'ai-agent') continue;
      const start = this.termStartWealth.get(voter.id);
      const trend = start === undefined ? 'n' : voter.wealth >= start ? 'm' : 'p';
      const lines = [
        v.context,
        `${v.timeLabel} ${this.generation}: é hora de escolher quem governa (${REGIME_INFO[regime].label}: ${REGIME_INFO[regime].how})`,
        `Você é do grupo "${sp.name}"${sp.stance ? ` (${sp.stance})` : ''}. Seu saldo: R$ ${voter.wealth.toFixed(0)}; a média da população é R$ ${mean.toFixed(0)}.`,
        this.describeGovernment(),
      ];
      if (trend !== 'n') {
        lines.push(`Desde o início do mandato atual, você ${trend === 'm' ? 'melhorou' : 'piorou'} de vida.`);
      }
      lines.push('Candidatos e plataformas:');
      for (const c of candidates) {
        lines.push(
          `- ${c.name}: ${describePlatform(c.platform ?? DEFAULT_PLATFORM)}${c.stance ? ` — ${c.stance}` : ''}`,
        );
      }
      lines.push('Vote em um candidato.');
      const model = sp.aiModel || '';
      items.push({
        requestId: `vote-${voter.id}`,
        agentId: voter.id,
        speciesId: sp.id,
        speciesName: sp.name,
        partnerSpeciesName: '',
        systemPrompt: sp.aiPrompt || 'Vote no que for melhor para você e para o seu grupo.',
        model,
        temperature: sp.aiTemperature ?? 0.4,
        scenario: 'politics',
        kind: 'vote',
        situation: lines.join('\n'),
        options: candidates.map((c) => ({ id: c.id, label: c.name })),
        dedupKey: [
          'vote',
          sp.id,
          model,
          voter.wealth >= mean ? 'rico' : 'pobre',
          trend,
          prev?.leaderSpeciesId ?? '-',
          candidates.map((c) => c.id).join(','),
        ].join('|'),
        generation: this.generation,
        roundIndex: 0,
        totalRounds: 1,
      });
    }
    return items;
  }

  private buildPolicyRequest(): AiDecisionRequestItem | null {
    const gov = this.government;
    if (!gov || gov.leaderAgentId === null || gov.leaderSpeciesId === null) return null;
    if (!this.rules.politics.aiLeaderChoosesPolicy) return null;
    const sp = this.speciesMap.get(gov.leaderSpeciesId);
    if (!sp || sp.behavior !== 'ai-agent') return null;
    const stats = computeGiniFromAgents(this.agents);
    const v = this.rules.vocab;
    const lines = [
      v.context,
      `${v.timeLabel} ${this.generation}: você, do grupo "${sp.name}"${sp.stance ? ` (${sp.stance})` : ''}, acaba de assumir o governo (${REGIME_INFO[gov.regime].label}).`,
      `A sociedade tem ${this.agents.length} cidadãos, riqueza média de R$ ${this.meanWealth().toFixed(0)} e desigualdade (Gini) de ${stats.gini.toFixed(2)}.`,
      'Escolha a plataforma do seu mandato:',
      ...POLICY_PRESETS.map((p) => `- ${p.name}: ${describePlatform(p)}`),
    ];
    const model = sp.aiModel || '';
    return {
      requestId: `policy-${gov.leaderAgentId}`,
      agentId: gov.leaderAgentId,
      speciesId: sp.id,
      speciesName: sp.name,
      partnerSpeciesName: '',
      systemPrompt: sp.aiPrompt || 'Governe de acordo com os interesses que você defende.',
      model,
      temperature: sp.aiTemperature ?? 0.4,
      scenario: 'politics',
      kind: 'policy',
      situation: lines.join('\n'),
      options: POLICY_PRESETS.map((p, i) => ({ id: `p${i}`, label: p.name })),
      dedupKey: `policy|${sp.id}|${model}|${this.generation}`,
      generation: this.generation,
      roundIndex: 0,
      totalRounds: 1,
    };
  }

  /** Imposto, multas, repasses e investimento do ciclo; depois atualiza a aprovação. */
  private applyGovernmentCycle(): void {
    const gov = this.government;
    const n = this.agents.length;
    if (n === 0) return;

    if (!gov || !gov.platform || gov.leaderSpeciesId === null) {
      this.publicCapital *= 0.5;
      return;
    }

    const p = gov.platform;
    // Saldo de cada cidadão com o governo no ciclo: o que recebeu menos o que pagou
    const balance = new Map<number, number>();
    let revenue = 0;
    for (const a of this.agents) {
      let tax = a.wealth * LEVY_BASE * p.taxRate;
      const evader = (this.genDefects.get(a.id) ?? 0) > (this.genCoops.get(a.id) ?? 0);
      if (evader) {
        // Sonegador só paga se for pego, e aí paga o imposto mais a multa
        tax = this.rng.next() < p.enforcement ? tax + a.wealth * FINE_PCT : 0;
      }
      tax = Math.max(0, Math.min(tax, a.wealth - 1));
      a.wealth -= tax;
      revenue += tax;
      balance.set(a.id, (this.genPublicGain.get(a.id) ?? 0) - tax);
    }

    const leaderGroup = this.agents.filter((a) => a.speciesId === gov.leaderSpeciesId);
    const favor = leaderGroup.length > 0 ? revenue * p.favoritism : 0;
    const rest = revenue - favor;
    const transfers = rest * p.redistribution;
    const invest = rest - transfers;

    if (favor > 0) {
      const each = favor / leaderGroup.length;
      for (const a of leaderGroup) {
        a.wealth += each;
        balance.set(a.id, (balance.get(a.id) ?? 0) + each);
      }
    }
    const perCapita = transfers / n;
    const povertyLine = this.rules.economy.initialWealth * POVERTY_LINE;
    let satisfied = 0;
    for (const a of this.agents) {
      a.wealth = round2(a.wealth + perCapita);
      if (a.wealth >= povertyLine && (balance.get(a.id) ?? 0) + perCapita >= -1e-9) satisfied++;
    }

    this.publicCapital = this.publicCapital * 0.5 + invest;
    gov.lastRevenue = round2(revenue);
    // Aprovação: fatia que não está na miséria e recebeu do governo pelo menos o que pagou,
    // com memória dos ciclos anteriores
    gov.approval = Number((gov.approval * 0.6 + (satisfied / n) * 0.4).toFixed(4));
  }

  // ---------------------------------------------------------------------------
  // Território
  // ---------------------------------------------------------------------------

  private countTerritory(): Map<string, number> {
    const map = new Map<string, number>();
    for (const owner of this.spotOwners) {
      if (owner) map.set(owner, (map.get(owner) ?? 0) + 1);
    }
    return map;
  }

  /** Força em batalha. Defende quem é dono do ponto ou quem propôs tratado e foi atacado primeiro. */
  private effectivePower(agent: AgentState, spotIndex: number, betrayed: boolean): number {
    const t = this.rules.territory;
    const defending = betrayed || this.spotOwners[spotIndex] === agent.speciesId;
    const support = t.supportPerSpot * (this.territoryCount.get(agent.speciesId) ?? 0);
    return agent.wealth * (1 + (defending ? t.homeBonus : 0) + support);
  }

  private applyTerritoryRound(pair: PairTrack, outcome: RoundOutcome): { deltaA: number; deltaB: number } {
    const t = this.rules.territory;
    const { a, b } = pair;
    const cap = t.initialPower * POWER_CAP_MULT;
    let deltaA = 0;
    let deltaB = 0;

    if (outcome === 'coop-coop') {
      // Tratado entre facções diferentes rende comércio; a mesma facção só guarnece o ponto
      if (!pair.auto) {
        deltaA = t.initialPower * t.allianceGain;
        deltaB = t.initialPower * t.allianceGain;
      }
    } else if (outcome === 'a-exploits-b') {
      const gain = b.wealth * t.plunderPct;
      deltaA = gain;
      deltaB = -gain;
      pair.plundersA += 1;
    } else if (outcome === 'b-exploits-a') {
      const gain = a.wealth * t.plunderPct;
      deltaA = -gain;
      deltaB = gain;
      pair.plundersB += 1;
    } else {
      const firstStrike = pair.rounds.find((r) => r.outcome !== 'coop-coop')?.outcome;
      const powA =
        this.effectivePower(a, pair.spotIndex, firstStrike === 'b-exploits-a') * (0.6 + this.rng.next() * 0.8);
      const powB =
        this.effectivePower(b, pair.spotIndex, firstStrike === 'a-exploits-b') * (0.6 + this.rng.next() * 0.8);
      deltaA = -a.wealth * t.battleCostPct;
      deltaB = -b.wealth * t.battleCostPct;
      if (powA >= powB) pair.scoreA += 1;
      else pair.scoreB += 1;
    }

    a.wealth = Math.max(1, Math.min(cap, round2(a.wealth + deltaA)));
    b.wealth = Math.max(1, Math.min(cap, round2(b.wealth + deltaB)));
    return { deltaA: round2(deltaA), deltaB: round2(deltaB) };
  }

  private convertAgent(agent: AgentState, toSpeciesId: string): void {
    if (agent.speciesId === toSpeciesId) return;
    agent.convertedFrom = agent.speciesId;
    agent.speciesId = toSpeciesId;
    this.genConverted.push(agent.id);
  }

  private resolveTerritoryPair(pair: PairTrack): EncounterRecord {
    const t = this.rules.territory;
    const { a, b, spotIndex } = pair;
    const record: EncounterRecord = {
      spotIndex,
      agentAId: a.id,
      speciesAId: pair.spA.id,
      agentBId: b.id,
      speciesBId: pair.spB.id,
      rounds: pair.rounds,
      survivedA: true,
      reproducedA: false,
      survivedB: true,
      reproducedB: false,
      finalScoreA: pair.scoreA,
      finalScoreB: pair.scoreB,
    };
    a.lastScore = pair.scoreA;
    b.lastScore = pair.scoreB;

    // Batalha decide o ponto. Sem batalha nenhuma, quem saqueou um lado pacífico toma o ponto.
    let aWins: boolean | null = null;
    if (pair.scoreA !== pair.scoreB) {
      aWins = pair.scoreA > pair.scoreB;
    } else if (pair.scoreA + pair.scoreB === 0 && pair.plundersA !== pair.plundersB) {
      aWins = pair.plundersA > pair.plundersB;
    }

    if (aWins === null) {
      // Impasse ou paz: o dono do ponto não muda; aliados da mesma facção firmam o ponto
      const kin = a.speciesId === b.speciesId;
      if (kin) this.spotOwners[spotIndex] = a.speciesId;
      if (pair.rounds.every((r) => r.outcome === 'coop-coop')) {
        // Comércio entre facções faz as duas crescerem; guarnição da mesma facção cresce menos
        const p = kin ? t.growthProb * 0.5 : t.growthProb;
        record.reproducedA = this.rng.next() < p;
        record.reproducedB = this.rng.next() < p;
      }
      return record;
    }

    const winner = aWins ? a : b;
    const loser = aWins ? b : a;
    this.spotOwners[spotIndex] = winner.speciesId;
    record.conqueredBy = aWins ? 'A' : 'B';

    // Só batalha mata ou assimila: quem foi apenas saqueado perde o ponto e segue vivo
    const foughtBattle = pair.scoreA + pair.scoreB > 0;
    let loserSurvives = true;
    let convertedTo: string | undefined;
    let winnerReproduces = false;
    if (foughtBattle) {
      if (this.rng.next() < t.lethality) {
        loserSurvives = false;
      } else if (loser.speciesId !== winner.speciesId && this.rng.next() < t.assimilationProb) {
        convertedTo = winner.speciesId;
        this.convertAgent(loser, winner.speciesId);
      }
      winnerReproduces = this.rng.next() < t.growthProb * 0.5;
    }

    if (aWins) {
      record.reproducedA = winnerReproduces;
      record.survivedB = loserSurvives;
      record.convertedBTo = convertedTo;
    } else {
      record.reproducedB = winnerReproduces;
      record.survivedA = loserSurvives;
      record.convertedATo = convertedTo;
    }
    return record;
  }

  // ---------------------------------------------------------------------------
  // Debate
  // ---------------------------------------------------------------------------

  private applyDebateRound(
    pair: PairTrack,
    outcome: RoundOutcome,
    persuadedA?: number,
    persuadedB?: number,
  ): void {
    const d = this.rules.debate;
    const { a, b, spA, spB } = pair;

    if (pair.auto) {
      // Câmara de eco: conversar só com quem concorda reforça a posição
      a.conviction += d.echoGain * (1 - clamp01(a.conviction));
      b.conviction += d.echoGain * (1 - clamp01(b.conviction));
      return;
    }

    const openA = 1 - clamp01(spA.stubbornness ?? 0.3);
    const openB = 1 - clamp01(spB.stubbornness ?? 0.3);
    const powA = (spA.persuasion ?? 0.5) * (0.5 + this.rng.next());
    const powB = (spB.persuasion ?? 0.5) * (0.5 + this.rng.next());
    const aAttacks = outcome === 'a-exploits-b' || outcome === 'fight';
    const bAttacks = outcome === 'b-exploits-a' || outcome === 'fight';
    // Agente de IA diz o quanto o argumento do outro pesou; sem isso vale a regra fixa
    const felt = (p?: number) => (typeof p === 'number' && Number.isFinite(p) ? 0.3 + 1.4 * clamp01(p / 10) : 1);

    // Quem ataca quase não escuta; quem teve o melhor argumento cede só um pouco
    const loss = (meAttacks: boolean, otherAttacks: boolean, open: number, iWon: boolean, weight: number) =>
      (otherAttacks ? d.attackShift : d.dialogShift) * (meAttacks ? 0.25 : 1) * open * (iWon ? 0.25 : 1) * weight;
    // Atacar radicaliza, com retorno cada vez menor para quem já está convicto
    const gain = (meAttacks: boolean, otherAttacks: boolean, conviction: number) =>
      meAttacks ? d.entrenchGain * (otherAttacks ? 1 : 0.5) * (1 - clamp01(conviction)) : 0;

    const nextA = a.conviction + gain(aAttacks, bAttacks, a.conviction) - loss(aAttacks, bAttacks, openA, powA >= powB, felt(persuadedA));
    const nextB = b.conviction + gain(bAttacks, aAttacks, b.conviction) - loss(bAttacks, aAttacks, openB, powB > powA, felt(persuadedB));
    a.conviction = Math.min(1, nextA);
    b.conviction = Math.min(1, nextB);
  }

  private resolveDebatePair(pair: PairTrack): EncounterRecord {
    const d = this.rules.debate;
    const { a, b } = pair;
    const record: EncounterRecord = {
      spotIndex: pair.spotIndex,
      agentAId: a.id,
      speciesAId: pair.spA.id,
      agentBId: b.id,
      speciesBId: pair.spB.id,
      rounds: pair.rounds,
      survivedA: true,
      reproducedA: false,
      survivedB: true,
      reproducedB: false,
      finalScoreA: 0,
      finalScoreB: 0,
    };

    if (!pair.auto) {
      const aOut = a.conviction <= 0;
      const bOut = b.conviction <= 0;
      if (aOut && (!bOut || a.conviction <= b.conviction)) {
        this.convertAgent(a, pair.spB.id);
        a.conviction = d.convertedConviction;
        record.convertedATo = pair.spB.id;
        if (bOut) b.conviction = 0.1;
      } else if (bOut) {
        this.convertAgent(b, pair.spA.id);
        b.conviction = d.convertedConviction;
        record.convertedBTo = pair.spA.id;
        if (aOut) a.conviction = 0.1;
      }
    }

    a.conviction = Number(Math.max(0.02, a.conviction).toFixed(4));
    b.conviction = Number(Math.max(0.02, b.conviction).toFixed(4));
    a.lastScore = a.conviction;
    b.lastScore = b.conviction;
    record.finalScoreA = a.conviction;
    record.finalScoreB = b.conviction;
    return record;
  }

  // ---------------------------------------------------------------------------
  // Resolução dos encontros
  // ---------------------------------------------------------------------------

  private resolveSoloEncounter(spotIndex: number, a: AgentState, rounds: RoundEvent[]): EncounterRecord {
    const scenario = this.rules.scenario;
    const record: EncounterRecord = {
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

    if (usesWealth(scenario) || scenario === 'debate') {
      a.lastScore = scenario === 'debate' ? a.conviction : 1;
      record.finalScoreA = a.lastScore;
      return record;
    }

    if (scenario === 'territory') {
      // Território sem defensor é ocupado por quem chega
      if (this.spotOwners[spotIndex] !== a.speciesId) {
        this.spotOwners[spotIndex] = a.speciesId;
        record.conqueredBy = 'A';
      }
      record.reproducedA = this.rng.next() < this.rules.territory.growthProb;
      a.lastScore = 1;
      return record;
    }

    const rep = this.rng.next() < this.rules.payoffs.soloReproduceProb;
    a.lastScore = rep ? 2 : 1;
    record.reproducedA = rep;
    record.finalScoreA = a.lastScore;
    return record;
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

  private resolvePairEncounter(pair: PairTrack): EncounterRecord {
    const scenario = this.rules.scenario;
    if (scenario === 'territory') return this.resolveTerritoryPair(pair);
    if (scenario === 'debate') return this.resolveDebatePair(pair);

    const { a, b, rounds, spotIndex } = pair;
    if (usesWealth(scenario)) {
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

  private finalizeGeneration(encounters: EncounterRecord[], stats: GenStats): GenerationFrame {
    const scenario = this.rules.scenario;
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

    const fixedPopulation = hasFixedPopulation(scenario);
    // No território quem fica sem ponto não morre, então o teto conta todos os sobreviventes
    let birthRoom = Infinity;
    if (scenario === 'territory') {
      let survivors = 0;
      for (const agent of this.agents) {
        if (survivalMap.get(agent.id)?.survived ?? true) survivors++;
      }
      birthRoom = Math.max(0, this.rules.maxPopulation - survivors);
    }
    const nextAgents: AgentState[] = [];
    const bornAgents: AgentState[] = [];
    const diedAgentIds: number[] = [];

    for (const agent of this.agents) {
      const outcome = survivalMap.get(agent.id);
      if (fixedPopulation) {
        agent.age += 1;
        nextAgents.push(agent);
        continue;
      }

      // Sem ponto: no dilema da comida passa fome; no território apenas fica de fora do ciclo
      const survived = outcome ? outcome.survived : scenario === 'territory';
      if (!survived) {
        agent.alive = false;
        diedAgentIds.push(agent.id);
        continue;
      }

      agent.age += 1;
      nextAgents.push(agent);

      if (
        outcome?.reproduced &&
        bornAgents.length < birthRoom &&
        nextAgents.length + bornAgents.length < this.rules.maxPopulation
      ) {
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

    for (let i = 0; i < bornAgents.length; i++) nextAgents.push(bornAgents[i]);
    this.agents = nextAgents;

    if (scenario === 'politics') {
      this.applyGovernmentCycle();
    }

    const snapshot = this.buildSnapshot(
      this.generation,
      diedAgentIds.length,
      bornAgents.length,
      stats,
      this.genAiThoughts,
    );

    if (snapshot.dominantSpeciesId && snapshot.dominantSpeciesId !== this.dominanceAnnounced) {
      const name = this.speciesMap.get(snapshot.dominantSpeciesId)?.name ?? snapshot.dominantSpeciesId;
      if (scenario === 'territory') {
        this.pushEvent('domination', `Domínio total: ${name} controla a ilha`, snapshot.dominantSpeciesId);
      } else if (scenario === 'debate') {
        this.pushEvent('consensus', `Consenso: ${name} convenceu a maioria`, snapshot.dominantSpeciesId);
      }
    }
    this.dominanceAnnounced = snapshot.dominantSpeciesId;

    this.history.push(snapshot);
    if (this.history.length > 2500) {
      this.history.shift();
    }
    if (this.genAiThoughts.length > 0) {
      this.recentAiThoughts = [...this.genAiThoughts.slice(-30), ...this.recentAiThoughts].slice(0, 80);
    }

    return {
      generation: this.generation,
      encounters,
      bornAgents,
      diedAgentIds,
      convertedAgentIds: [...this.genConverted],
      spotOwners: [...this.spotOwners],
      events: [...this.genEvents],
      snapshot,
      agentsAfter: this.agents.map((a) => ({ ...a })),
    };
  }

  private detectDominance(counts: Record<string, number>, territory: Record<string, number>): string | null {
    const scenario = this.rules.scenario;
    if (this.generation === 0) return null;

    if (scenario === 'territory') {
      const total = this.spotOwners.length;
      for (const [id, n] of Object.entries(territory)) {
        if (total > 0 && n / total >= this.rules.territory.dominationPct) return id;
      }
      const alive = Object.entries(counts).filter(([, n]) => n > 0);
      return alive.length === 1 ? alive[0][0] : null;
    }

    if (scenario === 'societies') {
      return this.societyWorld?.dominant() ?? null;
    }

    if (scenario === 'debate') {
      const total = this.agents.length;
      if (total === 0) return null;
      for (const [id, n] of Object.entries(counts)) {
        if (n / total >= this.rules.debate.consensusPct) return id;
      }
    }
    return null;
  }

  private buildSnapshot(
    generation: number,
    deaths: number,
    births: number,
    stats: GenStats,
    aiThoughts: AiThoughtLog[],
  ): GenerationSnapshot {
    const counts: Record<string, number> = {};
    const wealthBySpecies: Record<string, number> = {};
    const territoryBySpecies: Record<string, number> = {};
    for (const sp of this.speciesList) {
      counts[sp.id] = 0;
      wealthBySpecies[sp.id] = 0;
      territoryBySpecies[sp.id] = 0;
    }
    let convictionSum = 0;
    let totalWealth = 0;
    if (this.rules.scenario === 'societies') {
      for (const a of this.agents) {
        counts[a.speciesId] = (counts[a.speciesId] || 0) + 1;
        wealthBySpecies[a.speciesId] = Number(((wealthBySpecies[a.speciesId] || 0) + a.wealth).toFixed(2));
        convictionSum += a.conviction;
        totalWealth += a.wealth;
      }
    } else {
      for (const a of this.agents) {
        counts[a.speciesId] = (counts[a.speciesId] || 0) + 1;
        wealthBySpecies[a.speciesId] = (wealthBySpecies[a.speciesId] || 0) + a.wealth;
        convictionSum += a.conviction;
        totalWealth += a.wealth;
      }
      for (const id of Object.keys(wealthBySpecies)) {
        wealthBySpecies[id] = round2(wealthBySpecies[id]);
      }
    }
    if (this.rules.scenario === 'territory' || this.rules.scenario === 'societies') {
      for (const owner of this.spotOwners) {
        if (owner) territoryBySpecies[owner] = (territoryBySpecies[owner] || 0) + 1;
      }
    }

    const wealthStats = computeGiniFromAgents(this.agents);
    const gov = this.government;
    let societies: Record<string, SocietyMetrics> | undefined;
    if (this.rules.scenario === 'societies' && this.societyWorld) {
      societies = {};
      for (const [id, soc] of Object.entries(this.societyWorld.state.societies)) {
        societies[id] = { ...soc.metrics, atWarWith: [...soc.metrics.atWarWith], allies: [...soc.metrics.allies] };
      }
    }

    return {
      generation,
      counts,
      wealthBySpecies,
      territoryBySpecies,
      totalAlive: this.agents.length,
      totalWealth: round2(totalWealth),
      deaths,
      births,
      fights: stats.fights,
      cooperations: stats.cooperations,
      exploitations: stats.exploitations,
      mistakes: stats.mistakes,
      forgives: stats.forgives,
      conversions: this.genConverted.length,
      avgConviction: this.agents.length > 0 ? Number((convictionSum / this.agents.length).toFixed(4)) : 0,
      gini: Number(wealthStats.gini.toFixed(4)),
      top10Share: Number(wealthStats.top10Share.toFixed(4)),
      medianWealth: Number(wealthStats.median.toFixed(2)),
      maxWealth: Number(wealthStats.max.toFixed(2)),
      dominantSpeciesId: this.detectDominance(counts, territoryBySpecies),
      government: gov
        ? { ...gov, platform: gov.platform ? { ...gov.platform } : null, lastVoteShare: { ...gov.lastVoteShare } }
        : null,
      aiThoughts: [...aiThoughts],
      ...(societies ? { societies } : {}),
    };
  }
}

/** Medida que decide o "vencedor" de um mundo no lote, de acordo com o cenário. */
function winnerMetric(rules: SimulationRules, snap: GenerationSnapshot, speciesId: string): number {
  if (usesWealth(rules.scenario)) return snap.wealthBySpecies[speciesId] || 0;
  if (rules.scenario === 'societies') {
    // Produção total (pessoas × produção por pessoa) decide; território desempata
    const m = snap.societies?.[speciesId];
    if (!m || m.gone) return 0;
    return m.population * m.gdpPerCapita * 100 + m.territory;
  }
  if (rules.scenario === 'territory') {
    // Território decide; população desempata enquanto ninguém ocupou nada
    return (snap.territoryBySpecies[speciesId] || 0) * 1000 + (snap.counts[speciesId] || 0);
  }
  return snap.counts[speciesId] || 0;
}

const EVENT_KINDS: WorldEventKind[] = [
  'election',
  'coup',
  'domination',
  'consensus',
  'policy',
  'contact',
  'war',
  'peace',
  'alliance',
  'revolt',
  'famine',
  'crisis',
];

function emptyEventCounts(): Record<WorldEventKind, number> {
  const out = {} as Record<WorldEventKind, number>;
  for (const k of EVENT_KINDS) out[k] = 0;
  return out;
}

/** Indicadores do lote de sociedades e se "maior é melhor" em cada um. */
export const SOCIETY_METRIC_INFO: Record<SocietyMetricKey, { label: string; higherIsBetter: boolean; digits: number }> = {
  population: { label: 'População', higherIsBetter: true, digits: 0 },
  gdpPerCapita: { label: 'Produção por pessoa', higherIsBetter: true, digits: 2 },
  hungerRate: { label: 'Fome', higherIsBetter: false, digits: 3 },
  gini: { label: 'Desigualdade (Gini)', higherIsBetter: false, digits: 3 },
  wellbeing: { label: 'Bem-estar', higherIsBetter: true, digits: 3 },
  tech: { label: 'Tecnologia', higherIsBetter: true, digits: 2 },
  unrest: { label: 'Descontentamento', higherIsBetter: false, digits: 3 },
  military: { label: 'Poder militar', higherIsBetter: true, digits: 0 },
  territory: { label: 'Território', higherIsBetter: true, digits: 1 },
  capital: { label: 'Capital', higherIsBetter: true, digits: 0 },
  soil: { label: 'Solo', higherIsBetter: true, digits: 2 },
  revolts: { label: 'Revoltas', higherIsBetter: false, digits: 2 },
  famines: { label: 'Anos de fome', higherIsBetter: false, digits: 2 },
  battlesWon: { label: 'Batalhas vencidas', higherIsBetter: true, digits: 2 },
  emigrants: { label: 'Emigrantes', higherIsBetter: false, digits: 1 },
  survived: { label: 'Sobreviveu independente', higherIsBetter: true, digits: 2 },
};

export const SOCIETY_METRIC_KEYS = Object.keys(SOCIETY_METRIC_INFO) as SocietyMetricKey[];

function societyValue(m: SocietyMetrics | undefined, key: SocietyMetricKey): number {
  if (!m) return 0;
  if (key === 'survived') return !m.gone && m.population > 0 && !m.overlord ? 1 : 0;
  return (m as unknown as Record<string, number>)[key] ?? 0;
}

function societyStats(
  activeSpecies: SpeciesConfig[],
  rows: Array<Record<string, Partial<Record<SocietyMetricKey, number>>> | undefined>,
): Record<string, Partial<Record<SocietyMetricKey, SocietyStat>>> | undefined {
  const valid = rows.filter((r): r is Record<string, Partial<Record<SocietyMetricKey, number>>> => Boolean(r));
  if (valid.length === 0) return undefined;
  const out: Record<string, Partial<Record<SocietyMetricKey, SocietyStat>>> = {};
  for (const sp of activeSpecies) out[sp.id] = {};
  for (const key of SOCIETY_METRIC_KEYS) {
    const info = SOCIETY_METRIC_INFO[key];
    const best: Record<string, number> = {};
    for (const row of valid) {
      // Quem já não existe não conta como "melhor" em fome ou desigualdade
      const candidates = activeSpecies.filter((sp) => (row[sp.id]?.population ?? 0) > 0 || key === 'population' || key === 'survived');
      let bestId: string | null = null;
      let bestVal = info.higherIsBetter ? -Infinity : Infinity;
      let tie = false;
      for (const sp of candidates) {
        const v = row[sp.id]?.[key] ?? 0;
        if (info.higherIsBetter ? v > bestVal : v < bestVal) {
          bestVal = v;
          bestId = sp.id;
          tie = false;
        } else if (v === bestVal) {
          tie = true;
        }
      }
      if (bestId && !tie) best[bestId] = (best[bestId] ?? 0) + 1;
    }
    for (const sp of activeSpecies) {
      const vals = valid.map((r) => r[sp.id]?.[key] ?? 0);
      const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
      const sd = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length);
      out[sp.id][key] = { mean: round(mean, 4), sd: round(sd, 4), best: best[sp.id] ?? 0 };
    }
  }
  return out;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const round = (v: number, digits: number) => Number(v.toFixed(digits));

/** Agrega os mundos já rodados num resumo do lote (puro: dá para recalcular a qualquer momento). */
export function summarizeBatch(
  totalRuns: number,
  activeSpecies: SpeciesConfig[],
  outcomes: BatchRunOutcome[],
): BatchSummary {
  const n = Math.max(1, outcomes.length);
  const winsBySpecies: Record<string, number> = {};
  const shareSum: Record<string, number> = {};
  const extinctionCountBySpecies: Record<string, number> = {};
  const dominationsBySpecies: Record<string, number> = {};
  const termsSum: Record<string, number> = {};
  const metricShareSum: Record<string, number> = {};
  const wealthShareSum: Record<string, number> = {};
  for (const sp of activeSpecies) {
    winsBySpecies[sp.id] = 0;
    shareSum[sp.id] = 0;
    extinctionCountBySpecies[sp.id] = 0;
    dominationsBySpecies[sp.id] = 0;
    termsSum[sp.id] = 0;
    metricShareSum[sp.id] = 0;
    wealthShareSum[sp.id] = 0;
  }

  const eventSum = emptyEventCounts();
  let aliveSum = 0;
  let giniSum = 0;
  let endGenSum = 0;
  let convictionSum = 0;
  let conversionsSum = 0;
  let top10Sum = 0;
  const dominatedAts: number[] = [];

  for (const o of outcomes) {
    if (o.winnerSpeciesId) winsBySpecies[o.winnerSpeciesId] = (winsBySpecies[o.winnerSpeciesId] || 0) + 1;
    for (const id of o.extinctSpeciesIds) extinctionCountBySpecies[id] = (extinctionCountBySpecies[id] || 0) + 1;
    if (o.dominatedAt != null) {
      dominatedAts.push(o.dominatedAt);
      if (o.dominantSpeciesId) {
        dominationsBySpecies[o.dominantSpeciesId] = (dominationsBySpecies[o.dominantSpeciesId] || 0) + 1;
      }
    }
    const metricTotal = Object.values(o.finalMetricBySpecies).reduce((a, b) => a + b, 0);
    const wealthTotal = Object.values(o.finalWealthBySpecies).reduce((a, b) => a + b, 0);
    for (const sp of activeSpecies) {
      const c = o.finalCounts[sp.id] || 0;
      shareSum[sp.id] += o.finalAlive > 0 ? c / o.finalAlive : 0;
      termsSum[sp.id] += o.leaderTerms[sp.id] || 0;
      metricShareSum[sp.id] += metricTotal > 0 ? (o.finalMetricBySpecies[sp.id] || 0) / metricTotal : 0;
      wealthShareSum[sp.id] += wealthTotal > 0 ? Math.max(0, o.finalWealthBySpecies[sp.id] || 0) / wealthTotal : 0;
    }
    for (const k of EVENT_KINDS) eventSum[k] += o.eventCounts[k] || 0;
    aliveSum += o.finalAlive;
    giniSum += o.finalGini;
    endGenSum += o.endGeneration;
    convictionSum += o.finalAvgConviction;
    conversionsSum += o.totalConversions;
    top10Sum += o.finalTop10Share;
  }

  const avgShareBySpecies: Record<string, number> = {};
  const powerShareBySpecies: Record<string, number> = {};
  const avgMetricShareBySpecies: Record<string, number> = {};
  const wealthShareBySpecies: Record<string, number> = {};
  for (const sp of activeSpecies) {
    avgShareBySpecies[sp.id] = round(shareSum[sp.id] / n, 4);
    powerShareBySpecies[sp.id] = endGenSum > 0 ? round(termsSum[sp.id] / endGenSum, 4) : 0;
    avgMetricShareBySpecies[sp.id] = round(metricShareSum[sp.id] / n, 4);
    wealthShareBySpecies[sp.id] = round(wealthShareSum[sp.id] / n, 4);
  }
  const avgEventCounts = emptyEventCounts();
  for (const k of EVENT_KINDS) avgEventCounts[k] = round(eventSum[k] / n, 2);

  return {
    totalRuns,
    completedRuns: outcomes.length,
    outcomes: [...outcomes],
    winsBySpecies,
    avgShareBySpecies,
    extinctionCountBySpecies,
    avgFinalAlive: round(aliveSum / n, 1),
    avgGini: round(giniSum / n, 3),
    avgEndGeneration: round(endGenSum / n, 1),
    dominationRate: outcomes.length > 0 ? round(dominatedAts.length / outcomes.length, 4) : 0,
    medianDominatedAt: median(dominatedAts),
    dominationsBySpecies,
    avgEventCounts,
    coupsPerRun: avgEventCounts.coup,
    electionsPerRun: avgEventCounts.election,
    powerShareBySpecies,
    avgMetricShareBySpecies,
    wealthShareBySpecies,
    avgFinalConviction: round(convictionSum / n, 4),
    avgConversions: round(conversionsSum / n, 1),
    avgTop10Share: round(top10Sum / n, 4),
    societyStats: societyStats(
      activeSpecies,
      outcomes.map((o) =>
        o.societyFinal
          ? Object.fromEntries(
              Object.entries(o.societyFinal).map(([id, m]) => [
                id,
                Object.fromEntries(SOCIETY_METRIC_KEYS.map((k) => [k, societyValue(m, k)])) as Partial<Record<SocietyMetricKey, number>>,
              ]),
            )
          : undefined,
      ),
    ),
    societyRunStats: societyStats(activeSpecies, outcomes.map((o) => o.societyRunAvg)),
  };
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
  const metricKey = mainMetric(rules.scenario).key;
  const outcomes: BatchRunOutcome[] = [];
  const chunkSize = generationsPerRun > 300 ? 2 : 8;

  for (let run = 0; run < totalRuns; run++) {
    if (signal?.aborted) break;

    const eng = new SimulationEngine(
      { ...rules, seed: ((rules.seed ?? 1337) + run * 7919) >>> 0 },
      species,
    );

    let lastSnap = eng.history[0];
    let dominatedAt: number | null = null;
    const socSum: Record<string, Partial<Record<SocietyMetricKey, number>>> = {};
    let socYears = 0;
    let totalConversions = 0;
    const eventCounts = emptyEventCounts();
    const leaderTerms: Record<string, number> = {};
    for (const sp of activeSpecies) leaderTerms[sp.id] = 0;

    for (let g = 0; g < generationsPerRun; g++) {
      const frame = eng.stepGenerationSync();
      lastSnap = frame.snapshot;
      totalConversions += lastSnap.conversions || 0;
      for (const ev of frame.events) eventCounts[ev.kind] = (eventCounts[ev.kind] || 0) + 1;
      const leader = lastSnap.government?.leaderSpeciesId;
      if (leader) leaderTerms[leader] = (leaderTerms[leader] || 0) + 1;
      if (lastSnap.societies) {
        socYears++;
        for (const [id, m] of Object.entries(lastSnap.societies)) {
          const row = (socSum[id] ??= {});
          for (const k of SOCIETY_METRIC_KEYS) row[k] = (row[k] ?? 0) + societyValue(m, k);
        }
      }
      if (lastSnap.totalAlive === 0) break;
      // Domínio total ou consenso encerram o mundo: o que importa é quem chegou lá
      if (lastSnap.dominantSpeciesId) {
        dominatedAt = lastSnap.generation;
        break;
      }
    }

    let winnerId: string | null = null;
    let bestVal = -1;
    const extinctSpeciesIds: string[] = [];

    for (const sp of activeSpecies) {
      if ((lastSnap.counts[sp.id] || 0) === 0) extinctSpeciesIds.push(sp.id);
      const metric = winnerMetric(rules, lastSnap, sp.id);
      if (metric > bestVal && metric > 0) {
        bestVal = metric;
        winnerId = sp.id;
      }
    }

    const finalMetricBySpecies: Record<string, number> = {};
    const finalWealthBySpecies: Record<string, number> = {};
    for (const sp of activeSpecies) {
      finalMetricBySpecies[sp.id] = lastSnap[metricKey]?.[sp.id] ?? 0;
      finalWealthBySpecies[sp.id] = lastSnap.wealthBySpecies?.[sp.id] ?? 0;
    }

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
      endGeneration: lastSnap.generation,
      dominatedAt,
      dominantSpeciesId: dominatedAt != null ? lastSnap.dominantSpeciesId : null,
      eventCounts,
      leaderTerms,
      finalMetricBySpecies,
      finalWealthBySpecies,
      finalAvgConviction: lastSnap.avgConviction ?? 0,
      finalTop10Share: lastSnap.top10Share ?? 0,
      totalConversions,
      ...(lastSnap.societies
        ? {
            societyFinal: structuredClone(lastSnap.societies),
            societyRunAvg: Object.fromEntries(
              Object.entries(socSum).map(([id, row]) => [
                id,
                Object.fromEntries(SOCIETY_METRIC_KEYS.map((k) => [k, round((row[k] ?? 0) / Math.max(1, socYears), 4)])),
              ]),
            ),
          }
        : {}),
    });

    if ((run + 1) % chunkSize === 0 || run === totalRuns - 1) {
      onProgress?.(summarizeBatch(totalRuns, activeSpecies, outcomes));
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  return summarizeBatch(totalRuns, activeSpecies, outcomes);
}
