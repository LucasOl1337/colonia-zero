export type ScenarioId = 'food-dilemma' | 'economy-100';

export type Action = 'cooperate' | 'defect';

export type BehaviorKind =
  | 'always-cooperate'
  | 'always-defect'
  | 'tit-for-tat'
  | 'generous-tft'
  | 'pavlov'
  | 'grim-trigger'
  | 'random'
  | 'ai-agent';

export type AccessoryKind =
  | 'none'
  | 'horns'
  | 'brows'
  | 'halo'
  | 'antenna'
  | 'crown'
  | 'neural-ring'
  | 'glasses';

export interface SpeciesConfig {
  id: string;
  name: string;
  shortDesc: string;
  color: string;
  accessory: AccessoryKind;
  behavior: BehaviorKind;
  initialCount: number;
  forgiveProb?: number;
  cooperateProb?: number;
  aiPrompt?: string;
  aiModel?: string;
  aiTemperature?: number;
  enabled: boolean;
}

export interface FoodPayoffs {
  soloReproduceProb: number;
  coopCoopSurvive: number;
  coopCoopReproduce: number;
  defectVsCoopSurvive: number;
  defectVsCoopReproduce: number;
  coopVsDefectSurvive: number;
  defectVsDefectSurvive: number;
}

export interface EconomyRules {
  initialWealth: number;
  tradeStakePct: number;
  coopSurplusPct: number;
  defectStealMultiplier: number;
  fightLossPct: number;
  enableReproduction: boolean;
}

export interface SimulationRules {
  scenario: ScenarioId;
  foodSpots: number;
  roundsPerEncounter: number;
  errorRate: number;
  mutationRate: number;
  maxPopulation: number;
  payoffs: FoodPayoffs;
  economy: EconomyRules;
  seed?: number;
}

export interface PresetConfig {
  id: string;
  name: string;
  badge: string;
  tagline: string;
  rules: SimulationRules;
  species: SpeciesConfig[];
  recommendedGenerations: number;
}

export interface AgentState {
  id: number;
  speciesId: string;
  birthGen: number;
  age: number;
  alive: boolean;
  wealth: number;
  lastScore: number;
  totalCoops: number;
  totalDefects: number;
  totalMistakes: number;
  totalForgives: number;
  lastAction?: Action;
  lastThought?: string;
  spotIndex: number;
  partnerId: number | null;
  slotInSpot: 0 | 1;
  justBorn?: boolean;
  mutatedFrom?: string;
}

export type RoundOutcome =
  | 'solo'
  | 'coop-coop'
  | 'a-exploits-b'
  | 'b-exploits-a'
  | 'fight';

export interface RoundEvent {
  roundIndex: number;
  intendedA: Action;
  actualA: Action;
  mistakeA: boolean;
  forgaveA: boolean;
  thoughtA?: string;
  intendedB?: Action;
  actualB?: Action;
  mistakeB?: boolean;
  forgaveB?: boolean;
  thoughtB?: string;
  outcome: RoundOutcome;
  wealthDeltaA?: number;
  wealthDeltaB?: number;
}

export interface EncounterRecord {
  spotIndex: number;
  agentAId: number;
  speciesAId: string;
  agentBId: number | null;
  speciesBId: string | null;
  rounds: RoundEvent[];
  survivedA: boolean;
  reproducedA: boolean;
  survivedB?: boolean;
  reproducedB?: boolean;
  finalScoreA: number;
  finalScoreB?: number;
}

export interface AiThoughtLog {
  id: string;
  generation: number;
  round: number;
  agentId: number;
  speciesId: string;
  speciesName: string;
  partnerSpeciesName: string;
  action: Action;
  thought: string;
  model: string;
  usedFallback?: boolean;
}

export interface GenerationSnapshot {
  generation: number;
  counts: Record<string, number>;
  wealthBySpecies: Record<string, number>;
  totalAlive: number;
  deaths: number;
  births: number;
  fights: number;
  cooperations: number;
  exploitations: number;
  mistakes: number;
  forgives: number;
  gini: number;
  top10Share: number;
  medianWealth: number;
  maxWealth: number;
  aiThoughts: AiThoughtLog[];
}

export interface GenerationFrame {
  generation: number;
  encounters: EncounterRecord[];
  bornAgents: AgentState[];
  diedAgentIds: number[];
  snapshot: GenerationSnapshot;
  agentsAfter: AgentState[];
}

export interface AiDecisionRequestItem {
  requestId: string;
  agentId: number;
  speciesId: string;
  speciesName: string;
  partnerSpeciesName: string;
  systemPrompt: string;
  model: string;
  temperature: number;
  scenario: ScenarioId;
  generation: number;
  roundIndex: number;
  totalRounds: number;
  myHistory: Action[];
  partnerHistory: Action[];
  myWealth: number;
  partnerWealth: number;
  errorRate: number;
}

export interface AiDecisionResult {
  requestId: string;
  action: Action;
  thought: string;
  model: string;
  usedFallback?: boolean;
}

export type AiDeciderFn = (
  items: AiDecisionRequestItem[],
) => Promise<AiDecisionResult[]>;

export interface BatchRunOutcome {
  runIndex: number;
  winnerSpeciesId: string | null;
  winnerName: string;
  winnerColor: string;
  finalCounts: Record<string, number>;
  extinctSpeciesIds: string[];
  generationsRun: number;
  finalAlive: number;
  finalGini: number;
}

export interface BatchSummary {
  totalRuns: number;
  completedRuns: number;
  outcomes: BatchRunOutcome[];
  winsBySpecies: Record<string, number>;
  avgShareBySpecies: Record<string, number>;
  extinctionCountBySpecies: Record<string, number>;
  avgFinalAlive: number;
  avgGini: number;
}
