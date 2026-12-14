/**
 * Famílias de mecânica do motor. Todo cenário é um jogo repetido de duas jogadas
 * (branda × dura); o que muda é o nome das jogadas e a consequência delas:
 * - food-dilemma: sobrevivência e filhotes (os mundos originais)
 * - economy-100: troca de riqueza
 * - territory: facções disputam e convertem território (domínio)
 * - debate: bancadas mudam de posição por convencimento (argumentação)
 * - politics: economia com imposto, governo e escolha de líder (modelos políticos)
 */
export type ScenarioId = 'food-dilemma' | 'economy-100' | 'territory' | 'debate' | 'politics';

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

/** Plataforma de governo aplicada quando o grupo está no poder (cenário de política). */
export interface PolicyPlatform {
  name: string;
  /** Fração da renda do ciclo recolhida como imposto. */
  taxRate: number;
  /** Fração da arrecadação devolvida em partes iguais para todos. */
  redistribution: number;
  /** Fração da arrecadação desviada para o grupo do líder. */
  favoritism: number;
  /** Chance de um sonegador ser pego e multado. */
  enforcement: number;
}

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
  /** Posição, doutrina ou manifesto do grupo; entra no prompt dos agentes de IA. */
  stance?: string;
  /** Debate: força de argumentação (0–1). */
  persuasion?: number;
  /** Debate: resistência a mudar de ideia (0–1). */
  stubbornness?: number;
  /** Debate: convicção inicial própria do grupo (0–1); sem valor usa a regra geral. */
  initialConviction?: number;
  /** Política: plataforma aplicada quando o grupo governa. */
  platform?: PolicyPlatform;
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

export interface TerritoryRules {
  /** Força inicial de cada agente. */
  initialPower: number;
  /** Ganho de força de cada lado quando os dois firmam tratado. */
  allianceGain: number;
  /** Fração da força do pacífico saqueada por quem ataca. */
  plunderPct: number;
  /** Fração de força perdida pelos dois numa batalha. */
  battleCostPct: number;
  /** Bônus de combate para quem luta no próprio território. */
  homeBonus: number;
  /** Bônus de combate por território que a facção já controla. */
  supportPerSpot: number;
  /** Chance de o derrotado morrer. */
  lethality: number;
  /** Chance de o derrotado que sobrevive passar para a facção vencedora. */
  assimilationProb: number;
  /** Chance de o vencedor (ou colonos em paz) gerar um novo membro. */
  growthProb: number;
  /** Membros da mesma facção não se atacam. */
  kinPeace: boolean;
  /** Fatia dos territórios que caracteriza domínio total. */
  dominationPct: number;
}

export interface DebateRules {
  /** Tema em disputa. */
  topic: string;
  initialConviction: number;
  /** Convicção perdida por quem perde uma troca de argumentos honesta. */
  dialogShift: number;
  /** Convicção perdida por quem dialoga e é atacado. */
  attackShift: number;
  /** Convicção ganha pelos dois quando ambos atacam (polarização). */
  entrenchGain: number;
  /** Convicção ganha ao conversar só com quem pensa igual. */
  echoGain: number;
  /** Convicção de quem acabou de mudar de posição. */
  convertedConviction: number;
  /** Fatia da população que caracteriza consenso. */
  consensusPct: number;
}

export type RegimeKind =
  | 'democracia'
  | 'oligarquia'
  | 'autocracia'
  | 'sorteio'
  | 'tecnocracia'
  | 'anarquia';

export interface PoliticsRules {
  regime: RegimeKind;
  /** Ciclos entre uma escolha de líder e a próxima. */
  termLength: number;
  /** Chance de votar no próprio grupo sem pesar propostas. */
  loyalty: number;
  /** Oligarquia: fatia mais rica que tem direito a voto. */
  oligarchyPct: number;
  /** Autocracia: aprovação abaixo disso derruba o líder. */
  revoltThreshold: number;
  /** Fração de riqueza que todos perdem num golpe. */
  revoltCostPct: number;
  /** Retorno do investimento público sobre a produtividade. */
  publicReturn: number;
  /** Líder de IA escolhe a plataforma do mandato em vez de usar a do grupo. */
  aiLeaderChoosesPolicy: boolean;
  /** Autocracia: grupo que começa no poder (sem isso, o mais rico toma). */
  rulingSpeciesId?: string;
}

/** Vocabulário do cenário: nomeia as jogadas e dá o contexto usado nos prompts de IA. */
export interface ScenarioVocab {
  /** Jogada branda, no infinitivo ("Dividir"). */
  coopLabel: string;
  /** Jogada dura, no infinitivo ("Tomar"). */
  defectLabel: string;
  /** Jogada branda no passado ("dividiu"). */
  coopPast: string;
  /** Jogada dura no passado ("tomou"). */
  defectPast: string;
  /** Como chamar um grupo ("Espécie", "Facção", "Bancada", "Partido"). */
  groupLabel: string;
  groupLabelPlural: string;
  /** Como chamar o ponto de encontro ("Montinho", "Território", "Tribuna"). */
  spotLabel: string;
  /** Como chamar o passo de tempo ("Geração", "Rodada", "Ano"). */
  timeLabel: string;
  /** Situação descrita aos agentes de IA. */
  context: string;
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
  territory: TerritoryRules;
  debate: DebateRules;
  politics: PoliticsRules;
  vocab: ScenarioVocab;
  seed?: number;
}

export type PresetCategory =
  | 'cooperacao'
  | 'economia'
  | 'dominio'
  | 'debate'
  | 'politica'
  | 'ia'
  | 'meus';

export interface PresetConfig {
  id: string;
  name: string;
  badge: string;
  tagline: string;
  category: PresetCategory;
  rules: SimulationRules;
  species: SpeciesConfig[];
  recommendedGenerations: number;
  /** Cenário criado pelo usuário e salvo no navegador. */
  custom?: boolean;
}

export interface AgentState {
  id: number;
  speciesId: string;
  birthGen: number;
  age: number;
  alive: boolean;
  /** Recurso do agente: riqueza (economia e política) ou força (território). */
  wealth: number;
  /** Debate: o quanto o agente está firme na posição atual (0–1). */
  conviction: number;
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
  /** Grupo anterior, quando o agente mudou de lado neste ciclo. */
  convertedFrom?: string;
  isLeader?: boolean;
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
  /** Grupo para o qual A passou ao fim do encontro (conversão ou assimilação). */
  convertedATo?: string;
  convertedBTo?: string;
  /** Território: lado que tomou o ponto. */
  conqueredBy?: 'A' | 'B';
}

export interface AiThoughtLog {
  id: string;
  generation: number;
  round: number;
  agentId: number;
  speciesId: string;
  speciesName: string;
  partnerSpeciesName: string;
  /** Jogada escolhida; ausente em votos e escolhas de governo. */
  action?: Action;
  /** Texto curto da escolha ("Dividiu", "Votou em X", "Plataforma Y"). */
  choiceLabel: string;
  kind: AiRequestKind;
  thought: string;
  model: string;
  usedFallback?: boolean;
}

export interface GovernmentState {
  regime: RegimeKind;
  leaderAgentId: number | null;
  leaderSpeciesId: string | null;
  platform: PolicyPlatform | null;
  termStartGen: number;
  nextElectionGen: number;
  /** Fatia da população que melhorou de vida sob o governo atual (0–1). */
  approval: number;
  termsCount: number;
  coups: number;
  /** Fatia de votos por grupo na última escolha. */
  lastVoteShare: Record<string, number>;
  /** Arrecadação do último ciclo. */
  lastRevenue: number;
}

export type WorldEventKind = 'election' | 'coup' | 'domination' | 'consensus' | 'policy';

export interface WorldEvent {
  kind: WorldEventKind;
  generation: number;
  text: string;
  speciesId?: string;
}

export interface GenerationSnapshot {
  generation: number;
  counts: Record<string, number>;
  wealthBySpecies: Record<string, number>;
  /** Pontos controlados por grupo (território). */
  territoryBySpecies: Record<string, number>;
  totalAlive: number;
  totalWealth: number;
  deaths: number;
  births: number;
  fights: number;
  cooperations: number;
  exploitations: number;
  mistakes: number;
  forgives: number;
  /** Agentes que mudaram de grupo neste ciclo. */
  conversions: number;
  /** Convicção média (debate): quanto maior, mais polarizado. */
  avgConviction: number;
  gini: number;
  top10Share: number;
  medianWealth: number;
  maxWealth: number;
  /** Grupo que atingiu domínio total ou consenso; nulo enquanto houver disputa. */
  dominantSpeciesId: string | null;
  government: GovernmentState | null;
  aiThoughts: AiThoughtLog[];
}

export interface GenerationFrame {
  generation: number;
  encounters: EncounterRecord[];
  bornAgents: AgentState[];
  diedAgentIds: number[];
  convertedAgentIds: number[];
  /** Dono de cada ponto ao fim do ciclo (território). */
  spotOwners: Array<string | null>;
  events: WorldEvent[];
  snapshot: GenerationSnapshot;
  agentsAfter: AgentState[];
}

export type AiRequestKind = 'move' | 'vote' | 'policy';

export interface AiOption {
  id: string;
  label: string;
}

export interface AiDecisionRequestItem {
  requestId: string;
  agentId: number;
  speciesId: string;
  speciesName: string;
  partnerSpeciesName: string;
  /** Personalidade do agente. */
  systemPrompt: string;
  model: string;
  temperature: number;
  scenario: ScenarioId;
  kind: AiRequestKind;
  /** Situação completa, já escrita pelo motor para este agente. */
  situation: string;
  options: AiOption[];
  /** Situações com a mesma chave recebem a mesma resposta (uma chamada só). */
  dedupKey: string;
  /** Pedir também o quanto o último argumento do outro lado convenceu (0–10). */
  askPersuaded?: boolean;
  generation: number;
  roundIndex: number;
  totalRounds: number;
}

export interface AiDecisionResult {
  requestId: string;
  /** Resposta reaproveitada do cache do servidor. */
  cached?: boolean;
  /** Id da opção escolhida. */
  choice?: string;
  /** Compatibilidade: jogada direta, quando o decisor já devolve a ação. */
  action?: Action;
  thought: string;
  persuaded?: number;
  model: string;
  usedFallback?: boolean;
  error?: string;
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
  /** Último ciclo rodado neste mundo (domínio/consenso ou extinção encerram antes). */
  endGeneration: number;
  /** Ciclo do primeiro domínio total ou consenso; nulo se ninguém chegou lá. */
  dominatedAt: number | null;
  /** Grupo que dominou ou chegou ao consenso. */
  dominantSpeciesId: string | null;
  /** Quantos eventos de cada tipo aconteceram no mundo. */
  eventCounts: Record<WorldEventKind, number>;
  /** Política: ciclos em que cada grupo esteve no governo. */
  leaderTerms: Record<string, number>;
  /** Métrica principal do cenário no fim (adeptos, territórios ou riqueza). */
  finalMetricBySpecies: Record<string, number>;
  /** Riqueza de cada grupo no fim. */
  finalWealthBySpecies: Record<string, number>;
  finalAvgConviction: number;
  finalTop10Share: number;
  /** Soma das mudanças de grupo ao longo do mundo. */
  totalConversions: number;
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
  /** Média do último ciclo rodado. */
  avgEndGeneration: number;
  /** Fatia dos mundos (0–1) que terminaram em domínio total ou consenso. */
  dominationRate: number;
  /** Mediana do ciclo de domínio/consenso entre os mundos que chegaram lá. */
  medianDominatedAt: number | null;
  /** Quantos mundos cada grupo dominou (ou levou ao consenso). */
  dominationsBySpecies: Record<string, number>;
  /** Média de eventos por mundo, por tipo. */
  avgEventCounts: Record<WorldEventKind, number>;
  coupsPerRun: number;
  electionsPerRun: number;
  /** Política: fatia do tempo total (0–1) em que cada grupo governou. */
  powerShareBySpecies: Record<string, number>;
  /** Fatia média (0–1) da métrica principal do cenário no fim. */
  avgMetricShareBySpecies: Record<string, number>;
  /** Fatia média (0–1) da riqueza total no fim. */
  wealthShareBySpecies: Record<string, number>;
  avgFinalConviction: number;
  avgConversions: number;
  avgTop10Share: number;
}

/** Estado salvo do motor (versão 1): continua a simulação exatamente de onde parou. */
export interface EngineSaveState {
  version: 1;
  rules: SimulationRules;
  species: SpeciesConfig[];
  agents: AgentState[];
  generation: number;
  history: GenerationSnapshot[];
  spotOwners: Array<string | null>;
  government: GovernmentState | null;
  nextAgentId: number;
  rngState: number;
  publicCapital: number;
  publicBoost: number;
  termStartWealth: Array<[number, number]>;
  dominanceAnnounced: string | null;
}
