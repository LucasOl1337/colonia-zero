import type {
  DebateRules,
  EconomyRules,
  FoodPayoffs,
  PolicyPlatform,
  PoliticsRules,
  RegimeKind,
  ScenarioId,
  ScenarioVocab,
  SimulationRules,
  SocietyRules,
  TerritoryRules,
} from './types';

export const VIDEO_PAYOFFS: FoodPayoffs = {
  soloReproduceProb: 1.0,
  coopCoopSurvive: 1.0,
  coopCoopReproduce: 0.0,
  defectVsCoopSurvive: 1.0,
  defectVsCoopReproduce: 0.5,
  coopVsDefectSurvive: 0.0,
  defectVsDefectSurvive: 0.25,
};

export const HAWK_DOVE_PAYOFFS: FoodPayoffs = {
  soloReproduceProb: 1.0,
  coopCoopSurvive: 1.0,
  coopCoopReproduce: 0.15,
  defectVsCoopSurvive: 1.0,
  defectVsCoopReproduce: 0.55,
  coopVsDefectSurvive: 0.65,
  defectVsDefectSurvive: 0.2,
};

export const DEFAULT_ECONOMY: EconomyRules = {
  initialWealth: 100,
  tradeStakePct: 0.2,
  coopSurplusPct: 0.06,
  defectStealMultiplier: 1.35,
  fightLossPct: 0.14,
  enableReproduction: false,
};

/** Economia do cenário político: cresce devagar, para o efeito do governo aparecer. */
export const POLITICS_ECONOMY: EconomyRules = {
  initialWealth: 100,
  tradeStakePct: 0.2,
  coopSurplusPct: 0.03,
  defectStealMultiplier: 0.5,
  fightLossPct: 0.004,
  enableReproduction: false,
};

export function defaultEconomy(scenario: ScenarioId): EconomyRules {
  return scenario === 'politics' ? POLITICS_ECONOMY : DEFAULT_ECONOMY;
}

export const DEFAULT_TERRITORY: TerritoryRules = {
  initialPower: 10,
  allianceGain: 0.15,
  plunderPct: 0.12,
  battleCostPct: 0.16,
  homeBonus: 0.3,
  supportPerSpot: 0.01,
  lethality: 0.3,
  assimilationProb: 0.5,
  growthProb: 0.3,
  kinPeace: true,
  dominationPct: 0.75,
};

export const DEFAULT_DEBATE: DebateRules = {
  topic: 'A inteligência artificial deve ser regulada pelo governo?',
  initialConviction: 0.6,
  dialogShift: 0.16,
  attackShift: 0.1,
  entrenchGain: 0.08,
  echoGain: 0.04,
  convertedConviction: 0.35,
  consensusPct: 0.8,
};

export const DEFAULT_POLITICS: PoliticsRules = {
  regime: 'democracia',
  termLength: 8,
  loyalty: 0.35,
  oligarchyPct: 0.1,
  revoltThreshold: 0.3,
  revoltCostPct: 0.12,
  publicReturn: 3,
  aiLeaderChoosesPolicy: true,
};

export const DEFAULT_SOCIETIES: SocietyRules = {
  contactYear: 40,
  valleyShare: 0.25,
  valleyRichness: 1.6,
  initialWealth: 4,
  termYears: 5,
  allowTrade: true,
  allowMigration: true,
  allowWar: true,
  tributeRate: 0.2,
  revoltThreshold: 0.45,
};

/** Plataformas prontas: servem aos grupos e são as opções de um líder de IA. */
export const POLICY_PRESETS: PolicyPlatform[] = [
  { name: 'Estado mínimo', taxRate: 0.08, redistribution: 0.1, favoritism: 0, enforcement: 0.2 },
  { name: 'Social-democracia', taxRate: 0.32, redistribution: 0.7, favoritism: 0, enforcement: 0.55 },
  { name: 'Desenvolvimentismo', taxRate: 0.25, redistribution: 0.2, favoritism: 0, enforcement: 0.5 },
  { name: 'Populismo clientelista', taxRate: 0.3, redistribution: 0.4, favoritism: 0.45, enforcement: 0.2 },
  { name: 'Cleptocracia', taxRate: 0.4, redistribution: 0.05, favoritism: 0.8, enforcement: 0.7 },
  { name: 'Igualitarismo radical', taxRate: 0.55, redistribution: 0.95, favoritism: 0, enforcement: 0.8 },
  { name: 'Renda básica universal', taxRate: 0.45, redistribution: 1, favoritism: 0, enforcement: 0.6 },
  { name: 'Bolsa já', taxRate: 0.35, redistribution: 0.9, favoritism: 0.15, enforcement: 0.25 },
];

export const DEFAULT_PLATFORM: PolicyPlatform = POLICY_PRESETS[2];

export const REGIME_INFO: Record<RegimeKind, { label: string; how: string }> = {
  democracia: {
    label: 'Democracia',
    how: 'Todos votam a cada mandato; vence o grupo mais votado.',
  },
  oligarquia: {
    label: 'Oligarquia',
    how: 'Só a fatia mais rica vota e decide quem governa.',
  },
  autocracia: {
    label: 'Autocracia',
    how: 'O mais rico toma o poder e fica até a aprovação cair e vir um golpe.',
  },
  sorteio: {
    label: 'Sorteio (demarquia)',
    how: 'Um cidadão qualquer é sorteado para governar a cada mandato.',
  },
  tecnocracia: {
    label: 'Tecnocracia',
    how: 'Governa quem tem o melhor histórico de contribuição.',
  },
  anarquia: {
    label: 'Anarquia',
    how: 'Sem governo, sem imposto e sem fiscalização.',
  },
};

export const SCENARIO_INFO: Record<ScenarioId, { label: string; summary: string }> = {
  'food-dilemma': {
    label: 'Dilema de sobrevivência',
    summary: 'Duplas disputam um recurso; o resultado decide quem vive e quem deixa filhotes.',
  },
  'economy-100': {
    label: 'Economia de trocas',
    summary: 'Ninguém morre: as jogadas movem riqueza e mostram a desigualdade surgir.',
  },
  territory: {
    label: 'Domínio de território',
    summary: 'Facções conquistam pontos, assimilam ou eliminam rivais até uma dominar.',
  },
  debate: {
    label: 'Debate e argumentação',
    summary: 'IAs na mesma mesa: abertura, réplica e síntese, sem times fixos.',
  },
  politics: {
    label: 'Política e escolha de líder',
    summary: 'Economia com imposto e governo: o regime define quem manda e como.',
  },
  societies: {
    label: 'Sociedades e sistemas econômicos',
    summary: 'Sociedades inteiras (capitalismo, plano central, comunas...) produzem, comem, inovam e depois disputam o vale.',
  },
};

export const DEFAULT_VOCAB: Record<ScenarioId, ScenarioVocab> = {
  'food-dilemma': {
    coopLabel: 'Dividir',
    defectLabel: 'Tomar',
    coopPast: 'dividiu',
    defectPast: 'tomou',
    groupLabel: 'Espécie',
    groupLabelPlural: 'Espécies',
    spotLabel: 'Montinho',
    timeLabel: 'Geração',
    context:
      'Ilha com comida limitada: cada montinho tem 2 pães e recebe até dois habitantes por dia. Se os dois dividem, ambos sobrevivem. Se um toma e o outro divide, quem tomou come bem e pode ter filhote, e quem dividiu passa fome. Se os dois tomam, brigam e quase sempre os dois perdem.',
  },
  'economy-100': {
    coopLabel: 'Negociar justo',
    defectLabel: 'Levar vantagem',
    coopPast: 'negociou justo',
    defectPast: 'levou vantagem',
    groupLabel: 'Grupo',
    groupLabelPlural: 'Grupos',
    spotLabel: 'Banca',
    timeLabel: 'Rodada',
    context:
      'Economia de trocas: todos começam com o mesmo dinheiro e negociam em duplas. Negócio justo dos dois lados gera um pequeno excedente para ambos. Quem leva vantagem sobre quem negocia justo fica com parte do dinheiro dele. Se os dois tentam levar vantagem, os dois perdem dinheiro.',
  },
  territory: {
    coopLabel: 'Propor tratado',
    defectLabel: 'Atacar',
    coopPast: 'propôs tratado',
    defectPast: 'atacou',
    groupLabel: 'Facção',
    groupLabelPlural: 'Facções',
    spotLabel: 'Território',
    timeLabel: 'Ciclo',
    context:
      'Disputa de domínio: facções encontram rivais em territórios da ilha. Tratado dos dois lados rende comércio: ambos ficam mais fortes e podem crescer. Quem ataca um lado que propôs tratado saqueia parte da força dele. Se os dois atacam, há batalha: os dois perdem força e vence quem estiver mais forte, com vantagem para quem defende a própria terra. Quem vence mais batalhas toma o território; sem batalha, quem só saqueou toma. O derrotado pode morrer ou ser assimilado pela facção vencedora.',
  },
  debate: {
    coopLabel: 'Dialogar',
    defectLabel: 'Atacar',
    coopPast: 'dialogou',
    defectPast: 'atacou',
    groupLabel: 'Bancada',
    groupLabelPlural: 'Bancadas',
    spotLabel: 'Tribuna',
    timeLabel: 'Sessão',
    context:
      'Debate público: defensores de posições diferentes se encontram em tribunas. Dialogar é argumentar com honestidade e ouvir o outro: quem tiver o argumento mais fraco perde convicção. Atacar é pressionar com retórica agressiva: abala quem está dialogando, mas quando os dois atacam ninguém convence ninguém e cada um sai mais radical. Quem perde toda a convicção muda de bancada.',
  },
  politics: {
    coopLabel: 'Contribuir',
    defectLabel: 'Sonegar',
    coopPast: 'contribuiu',
    defectPast: 'sonegou',
    groupLabel: 'Partido',
    groupLabelPlural: 'Partidos',
    spotLabel: 'Posto',
    timeLabel: 'Ano',
    context:
      'Sociedade com governo: os cidadãos produzem em duplas. Contribuir é trabalhar e pagar imposto; quando os dois contribuem, ambos ganham. Sonegar é levar vantagem sobre o parceiro e fugir do imposto, com risco de multa se o governo fiscalizar. O governo cobra de cada um um imposto proporcional ao que tem e decide quanto redistribui, quanto investe em produtividade e quanto desvia para o próprio grupo.',
  },
  societies: {
    coopLabel: 'Trabalhar junto',
    defectLabel: 'Lutar',
    coopPast: 'trabalhou',
    defectPast: 'lutou',
    groupLabel: 'Sociedade',
    groupLabelPlural: 'Sociedades',
    spotLabel: 'Parcela',
    timeLabel: 'Ano',
    context:
      'Ilha com várias sociedades, cada uma com o seu sistema econômico e político. Cada parcela de terra produz comida; pessoas, terra e capital produzem comida e bens. Quem come pouco pode morrer; quem come bem tem filhos. Depois do contato as sociedades podem comerciar, receber migrantes, disputar o vale fértil do centro, fazer guerra, firmar alianças e submeter umas às outras.',
  },
};

/** Monta regras completas a partir do cenário e do que o preset quiser mudar. */
export function makeRules(
  scenario: ScenarioId,
  overrides: Partial<Omit<SimulationRules, 'scenario' | 'payoffs' | 'economy' | 'territory' | 'debate' | 'politics' | 'societies' | 'vocab'>> & {
    payoffs?: Partial<FoodPayoffs>;
    economy?: Partial<EconomyRules>;
    territory?: Partial<TerritoryRules>;
    debate?: Partial<DebateRules>;
    politics?: Partial<PoliticsRules>;
    societies?: Partial<SocietyRules>;
    vocab?: Partial<ScenarioVocab>;
  } = {},
): SimulationRules {
  const { payoffs, economy, territory, debate, politics, societies, vocab, ...rest } = overrides;
  return {
    foodSpots: 40,
    roundsPerEncounter: 1,
    errorRate: 0,
    mutationRate: 0,
    maxPopulation: 160,
    ...rest,
    // Por último: um objeto de regras antigo espalhado em `rest` não troca a mecânica pedida.
    scenario,
    payoffs: { ...VIDEO_PAYOFFS, ...payoffs },
    economy: { ...defaultEconomy(scenario), ...economy },
    territory: { ...DEFAULT_TERRITORY, ...territory },
    debate: { ...DEFAULT_DEBATE, ...debate },
    politics: { ...DEFAULT_POLITICS, ...politics },
    societies: { ...DEFAULT_SOCIETIES, ...societies },
    vocab: { ...DEFAULT_VOCAB[scenario], ...vocab },
  };
}

/** Completa regras antigas ou parciais (cenários salvos antes de um campo existir). */
export function normalizeRules(rules: SimulationRules): SimulationRules {
  const partial = rules as Partial<SimulationRules> & { scenario: ScenarioId };
  const scenario: ScenarioId = partial.scenario in DEFAULT_VOCAB ? partial.scenario : 'food-dilemma';
  return makeRules(scenario, { ...partial });
}

/** Troca a mecânica mantendo população e ajustes; vocabulário e economia voltam ao padrão do novo cenário. */
export function switchScenario(rules: SimulationRules, scenario: ScenarioId): SimulationRules {
  return {
    ...rules,
    scenario,
    economy: { ...defaultEconomy(scenario) },
    vocab: { ...DEFAULT_VOCAB[scenario] },
  };
}

/** Cenários em que o recurso do agente (riqueza) é a medida principal. */
export function usesWealth(scenario: ScenarioId): boolean {
  return scenario === 'economy-100' || scenario === 'politics';
}

/** Cenários em que ninguém nasce nem morre: a população só muda de grupo ou de saldo. */
export function hasFixedPopulation(scenario: ScenarioId): boolean {
  return scenario === 'economy-100' || scenario === 'politics' || scenario === 'debate';
}

export function describePlatform(p: PolicyPlatform): string {
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const parts = [`imposto ${pct(p.taxRate)}`, `redistribui ${pct(p.redistribution)}`];
  if (p.favoritism > 0.01) parts.push(`desvia ${pct(p.favoritism)} para o próprio grupo`);
  parts.push(`fiscalização ${pct(p.enforcement)}`);
  return parts.join(', ');
}
