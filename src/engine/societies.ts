/**
 * Motor do cenário "Sociedades": populações inteiras com um sistema econômico e político
 * próprio, cada uma na sua região da ilha, que depois entram em contato e disputam o vale.
 *
 * Cada ano: alocação do trabalho (mercado, plano ou comuns), produção Cobb-Douglas com terra,
 * trabalho e capital, distribuição (renda do capital, salário, imposto, desvio da elite,
 * transferências, piso de bem-estar), fome, nascimentos e mortes, acumulação, tecnologia,
 * desgaste do solo, descontentamento e revolta. Depois do contato: comércio, migração,
 * ocupação do vale, guerra (lei quadrática de Lanchester), alianças, submissão e anexação.
 *
 * Os mecanismos e as fontes estão em docs/pesquisa-sistemas-economicos.md. Tudo é
 * determinístico pela semente: o motor só usa o gerador aleatório que recebe.
 */
import type { SeededRandom } from './prng';
import { hexMap, sectorAngle } from './hexMap';
import type {
  AgentState,
  AiDecisionRequestItem,
  AiDecisionResult,
  EconomicSystem,
  EncounterRecord,
  SimulationRules,
  SocietyMetrics,
  SocietyPolicyId,
  SpeciesConfig,
  WorldEventKind,
} from './types';

// ---------------------------------------------------------------------------
// Sistemas prontos
// ---------------------------------------------------------------------------

const base: EconomicSystem = {
  name: 'Sistema',
  allocation: 'market',
  privateProperty: 0.5,
  payForWork: 0.5,
  infoQuality: 0.6,
  planLag: 2,
  taxRate: 0.2,
  redistribution: 0.3,
  welfareFloor: 0.3,
  publicInvestment: 0.3,
  research: 0.01,
  researchYield: 1,
  investRate: 0.15,
  credit: 0.2,
  eliteCapture: 0.05,
  monitoring: 0.4,
  solidarity: 0.3,
  repression: 0.1,
  exitFreedom: 0.6,
  tradeOpenness: 0.6,
  militarism: 0.06,
  aggression: 0.3,
};

/** Presets de sistema: só pontos de partida, todos os números podem ser mudados. */
export const SYSTEM_PRESETS: EconomicSystem[] = [
  {
    ...base,
    name: 'Capitalismo de mercado',
    allocation: 'market',
    privateProperty: 0.95,
    payForWork: 0.9,
    infoQuality: 0.8,
    planLag: 0,
    taxRate: 0.1,
    redistribution: 0.15,
    welfareFloor: 0.05,
    publicInvestment: 0.45,
    research: 0.006,
    investRate: 0.22,
    credit: 0.6,
    eliteCapture: 0.04,
    monitoring: 0.3,
    solidarity: 0.1,
    repression: 0.1,
    exitFreedom: 0.9,
    tradeOpenness: 0.9,
    militarism: 0.05,
    aggression: 0.35,
  },
  {
    ...base,
    name: 'Comunismo (plano central)',
    allocation: 'plan',
    privateProperty: 0.05,
    payForWork: 0.2,
    infoQuality: 0.45,
    planLag: 2,
    taxRate: 0.3,
    redistribution: 0.35,
    welfareFloor: 0.75,
    publicInvestment: 0.7,
    research: 0.02,
    researchYield: 0.5,
    investRate: 0.05,
    credit: 0,
    eliteCapture: 0.08,
    monitoring: 0.55,
    solidarity: 0.4,
    repression: 0.5,
    exitFreedom: 0.1,
    tradeOpenness: 0.3,
    militarism: 0.09,
    aggression: 0.4,
  },
  {
    ...base,
    name: 'Anarquismo (comunas e ajuda mútua)',
    allocation: 'commons',
    privateProperty: 0.1,
    payForWork: 0.15,
    infoQuality: 0.75,
    planLag: 0,
    taxRate: 0.08,
    redistribution: 0.6,
    welfareFloor: 0.85,
    publicInvestment: 0.4,
    research: 0.006,
    investRate: 0.06,
    credit: 0,
    eliteCapture: 0,
    monitoring: 0.6,
    solidarity: 0.85,
    repression: 0,
    exitFreedom: 1,
    tradeOpenness: 0.6,
    militarism: 0.02,
    aggression: 0.05,
  },
  {
    ...base,
    name: 'Social-democracia',
    allocation: 'market',
    privateProperty: 0.8,
    payForWork: 0.7,
    infoQuality: 0.8,
    planLag: 0,
    taxRate: 0.35,
    redistribution: 0.35,
    welfareFloor: 0.6,
    publicInvestment: 0.45,
    research: 0.009,
    investRate: 0.17,
    credit: 0.3,
    eliteCapture: 0.02,
    monitoring: 0.45,
    solidarity: 0.35,
    repression: 0.05,
    exitFreedom: 0.8,
    tradeOpenness: 0.85,
    militarism: 0.04,
    aggression: 0.15,
  },
  {
    ...base,
    name: 'Feudalismo',
    allocation: 'market',
    privateProperty: 0.9,
    payForWork: 0.25,
    infoQuality: 0.4,
    planLag: 1,
    taxRate: 0.4,
    redistribution: 0.05,
    welfareFloor: 0.1,
    publicInvestment: 0.15,
    research: 0.001,
    investRate: 0.06,
    credit: 0.05,
    eliteCapture: 0.45,
    monitoring: 0.5,
    solidarity: 0.25,
    repression: 0.6,
    exitFreedom: 0,
    tradeOpenness: 0.3,
    militarism: 0.12,
    aggression: 0.6,
  },
  {
    ...base,
    name: 'Cleptocracia',
    allocation: 'market',
    privateProperty: 0.7,
    payForWork: 0.5,
    infoQuality: 0.5,
    planLag: 0,
    taxRate: 0.35,
    redistribution: 0.05,
    welfareFloor: 0.05,
    publicInvestment: 0.1,
    research: 0.002,
    investRate: 0.1,
    credit: 0.3,
    eliteCapture: 0.6,
    monitoring: 0.3,
    solidarity: 0.05,
    repression: 0.55,
    exitFreedom: 0.2,
    tradeOpenness: 0.4,
    militarism: 0.08,
    aggression: 0.45,
  },
];

export function systemPreset(name: string): EconomicSystem {
  const found = SYSTEM_PRESETS.find((s) => s.name === name || s.name.startsWith(name));
  return { ...(found ?? SYSTEM_PRESETS[0]) };
}

export const ALLOCATION_LABEL: Record<EconomicSystem['allocation'], string> = {
  market: 'Mercado (preços)',
  plan: 'Plano central',
  commons: 'Comuns (assembleias)',
};

export function describeSystem(s: EconomicSystem): string {
  const p = (v: number) => `${Math.round(v * 100)}%`;
  return [
    ALLOCATION_LABEL[s.allocation],
    `propriedade privada ${p(s.privateProperty)}`,
    `pagamento por produção ${p(s.payForWork)}`,
    `imposto ${p(s.taxRate)}`,
    `piso de comida ${p(s.welfareFloor)}`,
    `exército ${p(s.militarism)}`,
  ].join(' · ');
}

export const POLICY_INFO: Record<SocietyPolicyId, { label: string; how: string }> = {
  manter: { label: 'Manter o rumo', how: 'Nada muda neste mandato.' },
  investir: { label: 'Investir', how: 'Mais investimento público e poupança.' },
  'bem-estar': { label: 'Bem-estar', how: 'Piso de comida e redistribuição mais altos.' },
  pesquisa: { label: 'Pesquisa', how: 'Mais gasto em pesquisa (tecnologia).' },
  armar: { label: 'Armar', how: 'Mais gente no exército.' },
  comerciar: { label: 'Abrir comércio', how: 'Fronteiras e comércio abertos.' },
  fechar: { label: 'Fechar fronteiras', how: 'Sem comércio e sem migração.' },
  paz: { label: 'Pedir paz', how: 'Tenta encerrar as guerras.' },
  atacar: { label: 'Atacar', how: 'Declara guerra a uma sociedade.' },
  alianca: { label: 'Aliança', how: 'Propõe aliança de defesa.' },
};

// ---------------------------------------------------------------------------
// Constantes do modelo
// ---------------------------------------------------------------------------

/** Comida que uma pessoa precisa por ano. */
const NEED = 1;
/** Fatia do produto que remunera o capital (o resto remunera o trabalho). */
const CAPITAL_SHARE = 0.3;
/** Tamanho em que a solidariedade e a decisão em assembleia perdem metade da força. */
const SCALE_REF = 60;
/** Trabalhadores efetivos por parcela a partir dos quais o solo se desgasta. */
const PRESSURE_REF = 4;
const DEPRECIATION = 0.05;
const MAX_AGE = 70;
/** Quanto o esforço responde ao que sobra depois do imposto. */
const TAX_ELASTICITY = 0.25;
/** Chance de uma revolta derrubar o regime quando o vizinho vive visivelmente melhor. */
const REGIME_FALL_CHANCE = 0.5;
/** Fatia extra da população convocada em guerra, igual para todos os sistemas. */
const WAR_DRAFT = 0.08;
/** Gasto em equipamento por soldado que dobra a força dele. */
const EQUIP_REF = 4;
/** Chance anual de emigrar por unidade de diferença de vida, com fronteiras abertas dos dois lados. */
const MIGRATION_RATE = 0.2;
/** Diferença de bem-estar a partir da qual alguém quer ir embora. */
const MIGRATION_GAP = 0.12;
/** Diferença de bem-estar com o vizinho a partir da qual uma revolta derruba o regime. */
const REGIME_GAP = 0.08;
/** Preço mínimo da comida (em unidades de produto): abaixo disso ninguém vende. */
const FOOD_PRICE_MIN = 0.55;
/** Pessoas que uma parcela inteira sustenta com a tecnologia inicial (cidades densas vêm com técnica). */
const CAPACITY_PER_PARCEL = 6;

/** Quanta gente cabe na terra que a sociedade controla: solo, fertilidade e tecnologia. */
export function carryingCapacity(parcels: Parcel[], id: string, tech: number): number {
  let land = 0;
  for (const p of parcels) if (p.owner === id) land += p.richness * p.soil;
  return Math.round(CAPACITY_PER_PARCEL * land * Math.sqrt(Math.max(0, tech)));
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const r4 = (v: number) => Math.round(v * 10000) / 10000;

/** Bem-estar (0–1): comida pesa mais; bens contam com retorno decrescente (escala log). */
export function wellbeingOf(fed: number, goods: number): number {
  return 0.55 * Math.min(1, fed) + 0.45 * Math.min(1, Math.log1p(Math.max(0, goods)) / Math.log1p(12));
}

/** Os quatro critérios do placar geral, todos com o mesmo peso. */
export const SCORE_CRITERIA = ['population', 'territory', 'gdpPerCapita', 'wellbeing'] as const;
export type ScoreCriterion = (typeof SCORE_CRITERIA)[number];

/**
 * Placar geral de 0 a 100: em cada critério o líder leva 25 pontos e os outros, a proporção do que alcançaram.
 * Sociedade que sumiu ou cujo regime original caiu fica com zero: o sistema dela não está mais de pé.
 */
export function societyScores(metrics: Record<string, SocietyMetrics>): Record<string, number> {
  const ids = Object.keys(metrics);
  const alive = (id: string) => metrics[id].population > 0 && metrics[id].regimeFell == null;
  const out: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0]));
  for (const c of SCORE_CRITERIA) {
    const best = Math.max(0, ...ids.map((id) => metrics[id][c]));
    if (best <= 0) continue;
    for (const id of ids) if (alive(id)) out[id] += (25 * metrics[id][c]) / best;
  }
  for (const id of ids) out[id] = Math.round(out[id] * 10) / 10;
  return out;
}

let socGiniScratch = new Float64Array(0);

function giniFromIncomes(members: AgentState[]): number {
  const n = members.length;
  if (n < 2) return 0;
  if (socGiniScratch.length < n) socGiniScratch = new Float64Array(n);
  const sorted = socGiniScratch.subarray(0, n);
  for (let i = 0; i < n; i++) {
    const v = members[i].income ?? 0;
    sorted[i] = v > 0 ? v : 0;
  }
  sorted.sort();
  let sum = 0;
  let weighted = 0;
  for (let i = 0; i < n; i++) {
    sum += sorted[i];
    weighted += (i + 1) * sorted[i];
  }
  if (sum <= 0) return 0;
  return clamp((2 * weighted) / (n * sum) - (n + 1) / n, 0, 1);
}

function groupAgentsBySpecies(agents: AgentState[]): Map<string, AgentState[]> {
  const map = new Map<string, AgentState[]>();
  for (let i = 0; i < agents.length; i++) {
    const a = agents[i];
    let list = map.get(a.speciesId);
    if (!list) {
      list = [];
      map.set(a.speciesId, list);
    }
    list.push(a);
  }
  return map;
}

// ---------------------------------------------------------------------------
// Estado
// ---------------------------------------------------------------------------

export interface Parcel {
  owner: string | null;
  /** Fertilidade natural (terras de casa = 1; vale = valleyRichness). */
  richness: number;
  /** Estado do solo (0,2–1,2): cai com uso excessivo e se recupera. */
  soil: number;
  /** Região de origem (sociedade dona no início) ou nulo para o vale. */
  home: string | null;
}

export interface SocietyState {
  id: string;
  treasury: number;
  publicCapital: number;
  tech: number;
  unrest: number;
  leverage: number;
  granary: number;
  equip: number;
  foodShare: number;
  /** Fatia ideal de trabalho na comida dos anos anteriores (o plano usa dados atrasados). */
  idealHistory: number[];
  lastGdp: number;
  overlord: string | null;
  wars: string[];
  allies: string[];
  policy: SocietyPolicyId;
  policyTarget: string | null;
  nextPolicyYear: number;
  revolts: number;
  famines: number;
  crises: number;
  battlesWon: number;
  battlesLost: number;
  lossStreak: number;
  emigrants: number;
  immigrants: number;
  warYears: Record<string, number>;
  gone: boolean;
  /** Regras em vigor depois que o regime original caiu (nulo = as do grupo). */
  regime: EconomicSystem | null;
  regimeFell: number | null;
  /** Fatia da população que quer sair e não consegue (fronteira fechada). */
  trapped: number;
  policyWhy: string;
  metrics: SocietyMetrics;
}

export interface SocietyWorldState {
  parcels: Parcel[];
  societies: Record<string, SocietyState>;
  contacted: boolean;
  /** Ano da última decisão por IA de cada sociedade (para não pedir duas vezes). */
  aiAsked: Record<string, number>;
}

/** O que o motor principal empresta ao mundo das sociedades. */
export interface SocietyHost {
  rules: SimulationRules;
  speciesList: SpeciesConfig[];
  speciesMap: Map<string, SpeciesConfig>;
  agents: AgentState[];
  generation: number;
  rng: SeededRandom;
  createAgent: (speciesId: string, birthGen: number) => AgentState;
  pushEvent: (kind: WorldEventKind, text: string, speciesId?: string) => void;
}

export interface SocietyStepResult {
  encounters: EncounterRecord[];
  born: AgentState[];
  died: number[];
  converted: number[];
  fights: number;
  cooperations: number;
  /** Contabilidade do ano por sociedade (para os testes de conservação). */
  ledger: Record<string, SocietyLedger>;
}

/** Contas de um ano: tudo o que foi produzido tem destino. */
export interface SocietyLedger {
  output: number;
  incomes: number;
  research: number;
  publicInvested: number;
  treasuryDelta: number;
  tributeOut: number;
  tributeIn: number;
  plunderIn: number;
  plunderOut: number;
  tradeGain: number;
  foodProduced: number;
  foodEaten: number;
  granaryDelta: number;
  granaryBefore: number;
  foodImported: number;
  foodExported: number;
}

function emptyMetrics(): SocietyMetrics {
  return {
    population: 0,
    gdpPerCapita: 0,
    foodPerCapita: 0,
    hungerRate: 0,
    gini: 0,
    wellbeing: 0,
    tech: 1,
    unrest: 0,
    military: 0,
    soldiers: 0,
    territory: 0,
    capital: 0,
    soil: 1,
    foodLaborShare: 0.6,
    overlord: null,
    atWarWith: [],
    allies: [],
    policy: 'manter',
    policyTarget: null,
    policyWhy: '',
    regimeFell: null,
    trapped: 0,
    revolts: 0,
    famines: 0,
    crises: 0,
    battlesWon: 0,
    battlesLost: 0,
    emigrants: 0,
    immigrants: 0,
    gone: false,
  };
}

/** Sistema de uma sociedade (com o padrão quando o grupo não tem um). */
export function systemOf(sp: SpeciesConfig | undefined): EconomicSystem {
  return { ...base, ...(sp?.system ?? SYSTEM_PRESETS[0]) };
}

/** Quantas parcelas centrais formam o vale neutro. */
export function valleyCount(rules: SimulationRules, spots: number): number {
  return Math.round(spots * clamp(rules.societies.valleyShare, 0, 0.5));
}

// ---------------------------------------------------------------------------
// Mundo
// ---------------------------------------------------------------------------

export class SocietyWorld {
  public state: SocietyWorldState;

  constructor(state?: SocietyWorldState) {
    this.state = state ?? { parcels: [], societies: {}, contacted: false, aiAsked: {} };
    // Partidas salvas antes destes campos existirem
    for (const s of Object.values(this.state.societies)) {
      s.regime ??= null;
      s.regimeFell ??= null;
      s.trapped ??= 0;
      s.policyWhy ??= '';
    }
  }

  /** Reparte a ilha (vale no centro, uma fatia por sociedade) e prepara cada sociedade. */
  public init(host: SocietyHost, spots: number): Array<string | null> {
    const active = host.speciesList.filter((s) => s.enabled && s.initialCount > 0);
    const k = Math.max(1, active.length);
    // Vale no centro; o resto dividido em fatias iguais (sobra vai para o vale)
    let vCount = valleyCount(host.rules, spots);
    if (k > 1) vCount += (spots - vCount) % k;
    // Vale no miolo; o resto em fatias contíguas em volta (cada sociedade começa de um lado)
    const { cells } = hexMap(spots);
    const rim = cells
      .map((c, i) => ({ i, a: sectorAngle(c) }))
      .slice(vCount)
      .sort((x, y) => x.a - y.a || x.i - y.i);
    const ownerOf = new Map<number, string | null>();
    const slice = Math.floor(rim.length / k);
    rim.forEach((c, n) => ownerOf.set(c.i, active[Math.min(k - 1, Math.floor(n / Math.max(1, slice)))]?.id ?? null));
    const parcels: Parcel[] = [];
    for (let i = 0; i < spots; i++) {
      const owner = ownerOf.get(i) ?? null;
      parcels.push(
        owner === null
          ? { owner: null, richness: host.rules.societies.valleyRichness, soil: 1, home: null }
          : { owner, richness: 1, soil: 1, home: owner },
      );
    }
    const societies: Record<string, SocietyState> = {};
    for (const sp of active) {
      const sys = systemOf(sp);
      const members = host.agents.filter((a) => a.speciesId === sp.id);
      const w0 = host.rules.societies.initialWealth;
      for (const a of members) this.prepareAgent(host, a, null);
      for (const a of members) a.wealth = r4(w0 * sys.privateProperty);
      societies[sp.id] = {
        id: sp.id,
        treasury: 0,
        publicCapital: w0 * (1 - sys.privateProperty) * members.length,
        tech: 1,
        unrest: 0.1,
        leverage: 0,
        granary: members.length * 0.3,
        equip: 0,
        foodShare: 0.6,
        idealHistory: [],
        lastGdp: 0,
        overlord: null,
        wars: [],
        allies: [],
        policy: 'manter',
        policyTarget: null,
        nextPolicyYear: 1,
        revolts: 0,
        famines: 0,
        crises: 0,
        battlesWon: 0,
        battlesLost: 0,
        lossStreak: 0,
        emigrants: 0,
        immigrants: 0,
        warYears: {},
        gone: false,
        regime: null,
        regimeFell: null,
        trapped: 0,
        policyWhy: '',
        metrics: emptyMetrics(),
      };
    }
    this.state = { parcels, societies, contacted: false, aiAsked: {} };
    for (const id of Object.keys(societies)) {
      const m = societies[id].metrics;
      m.population = host.agents.filter((a) => a.speciesId === id).length;
      m.territory = parcels.filter((p) => p.owner === id).length;
      m.capital = r4(societies[id].publicCapital + host.agents.filter((a) => a.speciesId === id).reduce((s, a) => s + a.wealth, 0));
    }
    return parcels.map((p) => p.owner);
  }

  /** Habilidade e estado inicial de alguém que nasce ou chega. */
  public prepareAgent(host: SocietyHost, a: AgentState, parent: AgentState | null): void {
    const rng = host.rng;
    const noise = (rng.next() + rng.next()) / 2; // 0–1, concentrado no meio
    const inherited = parent?.skill ?? 1;
    const soc = this.state.societies[a.speciesId];
    // Escola e saúde públicas sobem a habilidade de quem nasce (social-democracia, Barth et al.)
    const pop = Math.max(1, soc?.metrics.population ?? 1);
    const education = soc ? clamp(soc.publicCapital / (pop * 60), 0, 0.15) : 0;
    const sys = this.systemIn(host, a.speciesId);
    a.skill = r4(clamp(0.55 + noise * 0.9 + (inherited - 1) * 0.35 + education * (0.5 + sys.welfareFloor * 0.5), 0.4, 1.7));
    a.fed = 1;
    a.income = 0;
    a.soldier = false;
  }

  public spotLevels(): number[] {
    return this.state.parcels.map((p) => r4(p.richness * p.soil));
  }

  public spotOwners(): Array<string | null> {
    return this.state.parcels.map((p) => p.owner);
  }

  /** Regras em vigor numa sociedade: as do grupo, ou as adotadas depois que o regime caiu. */
  private systemIn(host: SocietyHost, id: string): EconomicSystem {
    return this.state.societies[id]?.regime ?? systemOf(host.speciesMap.get(id));
  }

  private effectiveSystem(host: SocietyHost, soc: SocietyState): EconomicSystem {
    const sys = this.systemIn(host, soc.id);
    const out = { ...sys };
    switch (soc.policy) {
      case 'investir':
        out.publicInvestment = clamp(sys.publicInvestment + 0.2, 0, 0.95);
        out.investRate = clamp(sys.investRate + 0.05, 0, 0.6);
        break;
      case 'bem-estar':
        out.welfareFloor = clamp(sys.welfareFloor + 0.3, 0, 1);
        out.redistribution = clamp(sys.redistribution + 0.2, 0, 1);
        break;
      case 'pesquisa':
        out.research = clamp(sys.research + 0.025, 0, 0.2);
        break;
      case 'armar':
        out.militarism = clamp(sys.militarism + 0.06, 0, 0.4);
        break;
      case 'comerciar':
        out.tradeOpenness = Math.max(sys.tradeOpenness, 0.9);
        out.exitFreedom = clamp(sys.exitFreedom + 0.2, 0, 1);
        break;
      case 'fechar':
        out.tradeOpenness = 0;
        out.exitFreedom = 0;
        break;
      default:
        break;
    }
    if (soc.wars.length > 0) {
      // Em guerra todos convocam a mesma fatia extra: nenhum sistema ganha soldado por ideologia
      out.militarism = clamp(out.militarism + WAR_DRAFT, 0, 0.45);
    }
    return out;
  }

  private gauss(rng: SeededRandom): number {
    const u = Math.max(1e-9, rng.next());
    const v = rng.next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  private militaryPower(soc: SocietyState, soldiers: number): number {
    // Equipamento por soldado, sem teto: economia mais rica põe mais arma na mão de cada um
    const quality = soc.tech * (1 + soc.equip / (soldiers * EQUIP_REF + 1));
    return soldiers * soldiers * quality; // Lanchester: força cresce com o quadrado do efetivo
  }

  // -------------------------------------------------------------------------
  // Ano
  // -------------------------------------------------------------------------

  public step(host: SocietyHost, aiChoices: Map<string, { policy: SocietyPolicyId; target: string | null }>): SocietyStepResult {
    const rules = host.rules.societies;
    const year = host.generation;
    const rng = host.rng;
    const result: SocietyStepResult = {
      encounters: [],
      born: [],
      died: [],
      converted: [],
      fights: 0,
      cooperations: 0,
      ledger: {},
    };
    const ids = Object.keys(this.state.societies).filter((id) => !this.state.societies[id].gone);

    // Contato: as sociedades se descobrem e o vale abre
    if (!this.state.contacted && rules.contactYear > 0 && year >= rules.contactYear && ids.length > 1) {
      this.state.contacted = true;
      host.pushEvent('contact', 'Contato: as sociedades se encontram e o vale fica aberto à disputa');
    }

    // Governo: a cada mandato cada sociedade escolhe uma política (IA ou regra)
    for (const id of ids) {
      const soc = this.state.societies[id];
      const choice = aiChoices.get(id);
      if (choice) {
        this.applyPolicy(host, soc, choice.policy, choice.target, true);
        soc.policyWhy = '';
        soc.nextPolicyYear = year + Math.max(1, rules.termYears);
      } else if (year >= soc.nextPolicyYear) {
        const rule = this.rulePolicy(host, soc);
        this.applyPolicy(host, soc, rule.policy, rule.target, false);
        soc.policyWhy = rule.why;
        soc.nextPolicyYear = year + Math.max(1, rules.termYears);
      }
    }

    const membersBySoc = groupAgentsBySpecies(host.agents);
    const membersOf = (id: string) => membersBySoc.get(id) ?? [];
    const ledgers: Record<string, SocietyLedger> = {};
    const gdp: Record<string, number> = {};
    for (const id of ids) {
      ledgers[id] = {
        output: 0,
        incomes: 0,
        research: 0,
        publicInvested: 0,
        treasuryDelta: 0,
        tributeOut: 0,
        tributeIn: 0,
        plunderIn: 0,
        plunderOut: 0,
        tradeGain: 0,
        foodProduced: 0,
        foodEaten: 0,
        granaryDelta: 0,
        granaryBefore: this.state.societies[id].granary,
        foodImported: 0,
        foodExported: 0,
      };
    }

    // --- 1. Produção -------------------------------------------------------
    interface Prod {
      sys: EconomicSystem;
      members: AgentState[];
      workers: AgentState[];
      soldiers: AgentState[];
      effort: Float64Array;
      food: number;
      goods: number;
      soil: number;
      land: number;
      parcels: number[];
    }
    const parcelsBySoc = new Map<string, number[]>();
    for (let i = 0; i < this.state.parcels.length; i++) {
      const owner = this.state.parcels[i].owner;
      if (!owner) continue;
      let list = parcelsBySoc.get(owner);
      if (!list) {
        list = [];
        parcelsBySoc.set(owner, list);
      }
      list.push(i);
    }
    const prod: Record<string, Prod> = {};
    for (const id of ids) {
      const soc = this.state.societies[id];
      const sys = this.effectiveSystem(host, soc);
      const members = membersOf(id);
      const n = members.length;
      const parcels = parcelsBySoc.get(id) ?? [];
      if (n === 0) {
        prod[id] = { sys, members, workers: [], soldiers: [], effort: new Float64Array(0), food: 0, goods: 0, soil: 1, land: 0, parcels };
        continue;
      }
      // Exército: os mais jovens e fortes primeiro (ordem estável por id para ser determinístico)
      const nSoldiers = Math.min(n - 1, Math.round(n * sys.militarism));
      const soldiers: AgentState[] = [];
      const workers: AgentState[] = [];
      if (nSoldiers > 0) {
        const byStrength = [...members].sort((a, b) => (b.skill ?? 1) - (a.skill ?? 1) || a.id - b.id);
        const soldierSet = new Set<number>();
        for (let i = 0; i < nSoldiers; i++) soldierSet.add(byStrength[i].id);
        for (let i = 0; i < n; i++) {
          const a = members[i];
          a.soldier = soldierSet.has(a.id);
          (a.soldier ? soldiers : workers).push(a);
        }
      } else {
        for (let i = 0; i < n; i++) {
          const a = members[i];
          a.soldier = false;
          workers.push(a);
        }
      }

      const scale = 1 / (1 + n / SCALE_REF);
      const baseEffort =
        0.55 +
        0.35 * sys.payForWork +
        0.25 * sys.monitoring * (1 - sys.payForWork) +
        0.4 * sys.solidarity * scale -
        0.12 * sys.repression -
        (soc.overlord ? 0.05 : 0);
      // Imposto sobre o que se ganha trabalhando reduz um pouco o esforço (Chetty et al., 2011)
      const taxDrag = Math.pow(1 - clamp(sys.taxRate * sys.payForWork, 0, 0.9), TAX_ELASTICITY);
      const effort = new Float64Array(n);
      let L = 0;
      for (let i = 0; i < n; i++) {
        const a = members[i];
        if (a.soldier) continue;
        const hunger = 0.6 + 0.4 * Math.min(1, a.fed ?? 1);
        const e = clamp(baseEffort * taxDrag * hunger, 0.2, 1.3);
        effort[i] = e;
        L += (a.skill ?? 1) * e;
      }

      let land = 0;
      let soilSum = 0;
      for (const i of parcels) {
        const p = this.state.parcels[i];
        land += p.richness * p.soil;
        soilSum += p.soil;
      }
      const K = soc.publicCapital + members.reduce((s, a) => s + a.wealth, 0);

      // Eficiência da alocação: o preço junta informação dispersa (Hayek); o plano erra mais
      // quanto maior a economia; a assembleia vai bem em grupo pequeno (Ostrom)
      const allocEff =
        sys.allocation === 'market'
          ? 0.97 + 0.03 * sys.infoQuality
          : sys.allocation === 'plan'
            ? 0.78 + 0.17 * sys.infoQuality - 0.05 * (1 - scale)
            : 0.85 + 0.1 * sys.infoQuality * scale + 0.05 * scale;
      const A = soc.tech * allocEff;

      // Fatia ideal de trabalho na comida: a que cobre a necessidade com uma folga
      const landPow = Math.pow(Math.max(0, land), 0.25);
      const foodPotential = (share: number) =>
        A * 2 * Math.pow(Math.max(0, share * L), 0.6) * landPow * Math.pow(share * K + 1, 0.15);
      const target = n * NEED * 1.08 - soc.granary * 0.3;
      let ideal = 0.95;
      for (let s = 0.15; s <= 0.95; s += 0.01) {
        if (foodPotential(s) >= target) {
          ideal = s;
          break;
        }
      }
      soc.idealHistory.push(ideal);
      if (soc.idealHistory.length > 12) soc.idealHistory.shift();
      let share: number;
      if (sys.allocation === 'plan') {
        // O plano usa dados de anos atrás e erra mais quanto maior a economia (Meng, Qian e Yared)
        const lag = Math.max(0, Math.round(sys.planLag));
        const hist = soc.idealHistory;
        const old = hist[Math.max(0, hist.length - 1 - lag)];
        share = old + 0.02 + this.gauss(rng) * 0.06 * (1.1 - sys.infoQuality) * (1 + n / 100);
      } else if (sys.allocation === 'market') {
        share = soc.foodShare + 0.7 * (ideal - soc.foodShare) + this.gauss(rng) * 0.03 * (1.2 - sys.infoQuality);
      } else {
        share = soc.foodShare + 0.6 * (ideal - soc.foodShare) + this.gauss(rng) * (0.025 + 0.1 * (1 - scale)) * (1.2 - sys.infoQuality);
      }
      share = clamp(share, 0.15, 0.95);
      soc.foodShare = share;

      const food = foodPotential(share);
      const goods = A * 1.1 * Math.pow(Math.max(0, (1 - share) * L), 0.55) * Math.pow((1 - share) * K + 1, 0.35);

      // Solo: desgasta quando há gente demais por parcela; quem cuida (dono privado ou
      // comunidade que fiscaliza) segura o desgaste (Ostrom; Demsetz)
      const stewardship = Math.max(0.8 * sys.privateProperty, 0.9 * sys.monitoring);
      const pressure = parcels.length > 0 ? (share * L) / parcels.length / PRESSURE_REF : 0;
      for (const i of parcels) {
        const p = this.state.parcels[i];
        p.soil = clamp(p.soil + 0.05 * (1 - p.soil) - 0.035 * Math.max(0, pressure - 1) * (1 - stewardship), 0.2, 1.2);
      }

      prod[id] = {
        sys,
        members,
        workers,
        soldiers,
        effort,
        food,
        goods,
        soil: parcels.length > 0 ? soilSum / parcels.length : 0,
        land,
        parcels,
      };
      ledgers[id].foodProduced = food;
      gdp[id] = food + goods;
    }

    // --- 2. Comércio (depois do contato) -----------------------------------
    const tradeGain: Record<string, number> = {};
    const foodNet: Record<string, number> = {};
    for (const id of ids) {
      tradeGain[id] = 0;
      foodNet[id] = 0;
    }
    if (this.state.contacted && host.rules.societies.allowTrade) {
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          const a = this.state.societies[ids[i]];
          const b = this.state.societies[ids[j]];
          if (a.wars.includes(b.id)) continue;
          const pa = prod[a.id];
          const pb = prod[b.id];
          if (pa.members.length === 0 || pb.members.length === 0) continue;
          const open = pa.sys.tradeOpenness * pb.sys.tradeOpenness;
          if (open <= 0.01) continue;
          // Ganho de troca: vantagem comparativa (perfis diferentes de produção) e escala
          const diff = Math.abs(a.foodShare - b.foodShare);
          const gain = 0.05 * open * (1 + 3 * diff) * Math.min(gdp[a.id], gdp[b.id]);
          tradeGain[a.id] += gain;
          tradeGain[b.id] += gain;
          // Comida: quem sobra vende a quem falta (considerando o já negociado no ano)
          const surA = pa.food + a.granary + foodNet[a.id] - pa.members.length * NEED;
          const surB = pb.food + b.granary + foodNet[b.id] - pb.members.length * NEED;
          if (surA > 0 && surB < 0) {
            const x = Math.min(surA * 0.6, -surB) * open;
            foodNet[a.id] -= x;
            foodNet[b.id] += x;
          } else if (surB > 0 && surA < 0) {
            const x = Math.min(surB * 0.6, -surA) * open;
            foodNet[b.id] -= x;
            foodNet[a.id] += x;
          }
          // Difusão de tecnologia por contato comercial
          const hi = a.tech > b.tech ? a : b;
          const lo = hi === a ? b : a;
          lo.tech += (hi.tech - lo.tech) * 0.04 * open;
          result.cooperations++;
          this.pushTradeEncounter(result, pa, pb);
        }
      }
    }

    // --- 3. Tributo de quem foi submetido ---------------------------------
    const tributeOut: Record<string, number> = {};
    const tributeIn: Record<string, number> = {};
    for (const id of ids) {
      tributeOut[id] = 0;
      tributeIn[id] = 0;
    }
    for (const id of ids) {
      const soc = this.state.societies[id];
      if (!soc.overlord || !this.state.societies[soc.overlord] || this.state.societies[soc.overlord].gone) {
        soc.overlord = null;
        continue;
      }
      const t = (gdp[id] ?? 0) * clamp(host.rules.societies.tributeRate, 0, 0.8);
      tributeOut[id] = t;
      tributeIn[soc.overlord] += t;
    }

    // --- 4. Distribuição, comida e acumulação -----------------------------
    for (const id of ids) {
      const soc = this.state.societies[id];
      const P = prod[id];
      const L = ledgers[id];
      const n = P.members.length;
      const sys = P.sys;
      const Y = (gdp[id] ?? 0) + tradeGain[id];
      L.output = gdp[id] ?? 0;
      L.tradeGain = tradeGain[id];
      L.tributeOut = tributeOut[id];
      L.tributeIn = tributeIn[id];
      const treasuryStart = soc.treasury;
      soc.treasury += tributeIn[id];
      if (n === 0) {
        L.treasuryDelta = soc.treasury - treasuryStart;
        continue;
      }
      const net = Math.max(0, Y - tributeOut[id]);
      const capInc = net * CAPITAL_SHARE;
      const privateCap = capInc * sys.privateProperty;
      soc.treasury += capInc - privateCap;
      const laborInc = net - capInc;
      const merit = laborInc * sys.payForWork;
      const pooled = laborInc - merit;

      const gross = new Float64Array(n);
      let totalWealth = 0;
      let totalProd = 0;
      for (let i = 0; i < n; i++) {
        const a = P.members[i];
        if (a.wealth > 0) totalWealth += a.wealth;
        if (!a.soldier) totalProd += (a.skill ?? 1) * P.effort[i];
      }
      const pooledEach = pooled / n;
      const privateCapEach = privateCap / n;
      for (let i = 0; i < n; i++) {
        const a = P.members[i];
        let g = pooledEach;
        if (totalWealth > 0) g += (privateCap * Math.max(0, a.wealth)) / totalWealth;
        else g += privateCapEach;
        if (!a.soldier && totalProd > 0) g += (merit * (a.skill ?? 1) * P.effort[i]) / totalProd;
        gross[i] = g;
      }
      if (P.workers.length === 0 && merit > 0) {
        const meritEach = merit / n;
        for (let i = 0; i < n; i++) gross[i] += meritEach;
      }
      const income = new Float64Array(n);
      let incAfterTaxSum = 0;
      for (let i = 0; i < n; i++) {
        const g = gross[i];
        const tax = g * sys.taxRate;
        soc.treasury += tax;
        const netInc = g - tax;
        income[i] = netInc;
        incAfterTaxSum += netInc;
      }
      const inflow = soc.treasury - treasuryStart;

      // Desvio da elite: os 10% mais ricos ficam com uma parte do tesouro
      const elite = Math.min(soc.treasury, Math.max(0, inflow) * sys.eliteCapture);
      if (elite > 0) {
        const topCount = Math.max(1, Math.ceil(n * 0.1));
        const idxByWealth = Array.from({ length: n }, (_, i) => i).sort(
          (i, j) => P.members[j].wealth - P.members[i].wealth || P.members[i].id - P.members[j].id,
        );
        const eliteEach = elite / topCount;
        for (let k = 0; k < topCount; k++) income[idxByWealth[k]] += eliteEach;
        soc.treasury -= elite;
        incAfterTaxSum += elite;
      }
      // Soldo do exército e equipamento
      const avgInc = incAfterTaxSum / n;
      const upkeep = Math.min(soc.treasury, P.soldiers.length * avgInc * 0.9);
      if (P.soldiers.length > 0 && upkeep > 0) {
        const soldierPay = (upkeep * 0.75) / P.soldiers.length;
        for (let i = 0; i < n; i++) if (P.members[i].soldier) income[i] += soldierPay;
        soc.equip += upkeep * 0.25;
        L.publicInvested += upkeep * 0.25;
        soc.treasury -= upkeep;
      }
      // Pesquisa
      const research = Math.min(soc.treasury, net * sys.research);
      soc.treasury -= research;
      L.research = research;
      // Investimento público e transferências
      const invest = soc.treasury * sys.publicInvestment;
      soc.publicCapital += invest;
      soc.treasury -= invest;
      L.publicInvested += invest;
      const transfers = soc.treasury * sys.redistribution;
      const transferEach = transfers / n;
      for (let i = 0; i < n; i++) income[i] += transferEach;
      soc.treasury -= transfers;
      // Piso de comida: o Estado (ou a comuna) completa a renda de quem não alcança a ração
      const floor = sys.welfareFloor * NEED * FOOD_PRICE_MIN * 1.25;
      for (let i = 0; i < n; i++) {
        const inc = income[i];
        if (inc < floor && soc.treasury > 0) {
          const top = Math.min(soc.treasury, floor - inc);
          income[i] = inc + top;
          soc.treasury -= top;
        }
      }

      // Comida: o que se produziu, o celeiro e o comércio; cada um compra até 1,15 da
      // necessidade conforme a renda (sob plano a renda é quase igual e vira ração)
      const available = Math.max(0, P.food + soc.granary + foodNet[id]);
      L.foodImported = Math.max(0, foodNet[id]);
      L.foodExported = Math.max(0, -foodNet[id]);
      const { eaten, price, totalEaten: ate } = this.allocateFood(income, available);
      L.foodEaten = ate;
      const leftover = available - ate;
      const granaryCap = n * 0.6;
      const nextGranary = clamp(leftover * 0.7, 0, granaryCap); // parte estraga
      L.granaryDelta = nextGranary - soc.granary;
      soc.granary = nextGranary;

      // Poupança vira capital próprio (onde há propriedade privada); crédito alavanca
      const boom = 1 + soc.leverage;
      let incomeSum = 0;
      let dispSum = 0;
      for (let i = 0; i < n; i++) {
        const d = income[i] - eaten[i] * price;
        if (d > 0) dispSum += d;
      }
      const meanDisp = dispSum / n;
      for (let i = 0; i < n; i++) {
        const a = P.members[i];
        const inc = income[i];
        incomeSum += inc;
        a.income = r4(inc);
        const food = eaten[i];
        a.fed = r4(food / NEED);
        const disposable = Math.max(0, inc - food * price);
        // Quem ganha mais poupa uma fatia maior (Keynes; Dynan, Skinner e Zeldes)
        const saveRate = sys.investRate * Math.min(2.5, Math.sqrt(meanDisp > 0 ? disposable / meanDisp : 1));
        if (sys.privateProperty > 0.05) a.wealth += disposable * saveRate * boom * sys.privateProperty;
        a.wealth = r4(Math.max(0, a.wealth * (1 - DEPRECIATION)));
      }
      L.incomes = incomeSum;
      soc.publicCapital *= 1 - DEPRECIATION;
      soc.equip *= 0.9;
      L.treasuryDelta = soc.treasury - treasuryStart;

      // Crédito e crises (Minsky): a alta alavanca, a alavanca traz a queda
      const growth = soc.lastGdp > 0 ? Y / soc.lastGdp - 1 : 0;
      if (sys.credit > 0) {
        if (growth > 0) soc.leverage = Math.min(sys.credit * 1.2, soc.leverage + sys.credit * 0.12);
        if (rng.next() < soc.leverage * 0.06) {
          const hit = 0.08 + 0.15 * soc.leverage;
          for (const a of P.members) a.wealth = r4(a.wealth * (1 - hit));
          soc.leverage = 0;
          soc.unrest = clamp(soc.unrest + 0.12, 0, 1);
          soc.crises++;
          host.pushEvent('crisis', `${this.nameOf(host, id)}: crise de crédito, ${Math.round(hit * 100)}% do capital privado evapora`, id);
        }
      } else {
        soc.leverage = 0;
      }
      soc.lastGdp = Y;

      // Tecnologia: pesquisa pública + inovação privada (Schumpeter), a repressão atrapalha
      const innovation =
        (0.007 * sys.privateProperty * sys.payForWork + 0.002 * sys.infoQuality) * (1 - sys.repression) * (0.5 + rng.next());
      const g = 0.002 + (net > 0 ? (research / net) * 0.5 * sys.researchYield : 0) * (1 - 0.4 * sys.repression) + innovation;
      soc.tech = r4(soc.tech * (1 + g));
    }

    // --- 5. Demografia: mortes e nascimentos ------------------------------
    const maxPop = host.rules.maxPopulation;
    let total = host.agents.length;
    const dead = new Set<number>();
    for (const a of host.agents) {
      const fed = a.fed ?? 1;
      let pDeath = 0.008;
      if (a.age > MAX_AGE) pDeath = 0.3;
      if (fed < 0.5) pDeath += 0.35;
      else if (fed < 0.8) pDeath += 0.1;
      if (rng.next() < pDeath) dead.add(a.id);
    }
    const births: AgentState[] = [];
    // Teto de população de cada sociedade: proporcional à terra que ela controla
    const parcelsTotal = Math.max(1, this.state.parcels.length);
    const room = new Map<string, number>();
    for (const id of ids) {
      const terr = this.state.parcels.filter((p) => p.owner === id).length;
      const alive = prod[id].members.filter((a) => !dead.has(a.id)).length;
      const land = carryingCapacity(this.state.parcels, id, this.state.societies[id].tech);
      room.set(id, Math.min(land, Math.floor((maxPop * terr) / parcelsTotal)) - alive);
    }
    for (const a of host.agents) {
      if (dead.has(a.id) || a.soldier) continue;
      if (a.age < 3) continue;
      const fed = a.fed ?? 1;
      const p = 0.11 * clamp((fed - 0.9) / 0.25, 0, 1);
      const left = room.get(a.speciesId) ?? 0;
      if (p > 0 && left > 0 && total - dead.size + births.length < maxPop && rng.next() < p) {
        room.set(a.speciesId, left - 1);
        const child = host.createAgent(a.speciesId, host.generation);
        this.prepareAgent(host, child, a);
        child.spotIndex = a.spotIndex;
        // Herança: com propriedade privada metade do patrimônio passa adiante só quando o pai morre
        child.wealth = 0;
        births.push(child);
      }
    }
    // Herança de quem morre: vai para um parente (privado) ou volta para o tesouro
    for (const id of ids) {
      const soc = this.state.societies[id];
      const sys = prod[id].sys;
      const alive = prod[id].members.filter((a) => !dead.has(a.id));
      for (const a of prod[id].members) {
        if (!dead.has(a.id) || a.wealth <= 0) continue;
        if (alive.length > 0 && sys.privateProperty > 0.3) {
          const heir = alive[Math.floor(rng.next() * alive.length)];
          heir.wealth = r4(heir.wealth + a.wealth);
        } else {
          soc.publicCapital += a.wealth;
        }
        a.wealth = 0;
      }
      const hungry = prod[id].members.filter((a) => (a.fed ?? 1) < 0.8).length;
      const n = prod[id].members.length;
      if (n > 0 && hungry / n > 0.25) {
        soc.famines++;
        host.pushEvent('famine', `${this.nameOf(host, id)}: fome atinge ${Math.round((hungry / n) * 100)}% da população`, id);
      }
    }
    result.died = [...dead];
    result.born = births;
    const survivors: AgentState[] = [];
    for (let i = 0; i < host.agents.length; i++) {
      const a = host.agents[i];
      if (!dead.has(a.id)) {
        a.age += 1;
        survivors.push(a);
      }
    }
    for (let i = 0; i < births.length; i++) survivors.push(births[i]);
    host.agents = survivors;
    total = host.agents.length;

    // --- 6. Descontentamento e revolta ------------------------------------
    const membersAfterDemo = groupAgentsBySpecies(host.agents);
    const demoGini = new Map<string, number>();
    for (const id of ids) {
      const soc = this.state.societies[id];
      const P = prod[id];
      const members = membersAfterDemo.get(id) ?? [];
      if (members.length === 0) continue;
      const sys = P.sys;
      let hungryCount = 0;
      for (let i = 0; i < members.length; i++) if ((members[i].fed ?? 1) < 0.8) hungryCount++;
      const hungerRate = hungryCount / members.length;
      const g = giniFromIncomes(members);
      demoGini.set(id, g);
      const pressure =
        hungerRate * 1.3 +
        Math.max(0, g - 0.3) * 1.1 +
        sys.eliteCapture * 0.5 +
        sys.repression * 0.15 +
        // Quem vê o vizinho viver melhor e não pode sair acumula revolta
        soc.trapped * 0.6 +
        (soc.overlord ? 0.25 : 0) -
        0.1;
      soc.unrest = clamp(soc.unrest * 0.65 + Math.max(0, pressure) * 0.35, 0, 1);
      const threshold = host.rules.societies.revoltThreshold;
      if (soc.unrest > threshold && rng.next() < (soc.unrest - threshold) * 2 * (1 - 0.75 * sys.repression)) {
        soc.revolts++;
        // Revolta: destrói capital, expropria a elite e derruba quem manda de fora
        soc.publicCapital *= 0.85;
        const top = [...members].sort((a, b) => b.wealth - a.wealth || a.id - b.id).slice(0, Math.max(1, Math.ceil(members.length * 0.1)));
        let taken = 0;
        for (const a of top) {
          taken += a.wealth * 0.5;
          a.wealth = r4(a.wealth * 0.5);
        }
        for (const a of members) a.wealth = r4(a.wealth * 0.9 + taken / members.length);
        soc.unrest = 0.3;
        let text = `${this.nameOf(host, id)}: revolta popular`;
        if (soc.overlord) {
          text += ` e fim da submissão a ${this.nameOf(host, soc.overlord)}`;
          soc.overlord = null;
        }
        host.pushEvent('revolt', text, id);
        this.maybeFall(host, soc);
      }
    }

    // --- 7. Contato: migração, vale, guerra e diplomacia ------------------
    const beforeContactAgents = host.agents.length;
    const beforeContactConv = result.converted.length;
    if (this.state.contacted) {
      if (host.rules.societies.allowMigration) this.migrate(host, prod, result);
      this.settleValley(host);
      if (host.rules.societies.allowWar) this.wars(host, result);
    }
    const membersUnchanged =
      host.agents.length === beforeContactAgents && result.converted.length === beforeContactConv;

    // --- 8. Encontros para a cena: quem trabalha em cada parcela ----------
    this.layoutWorkers(host, result);

    // --- 9. Indicadores ---------------------------------------------------
    const finalBySoc = membersUnchanged ? membersAfterDemo : groupAgentsBySpecies(host.agents);
    const terrBySoc = new Map<string, number>();
    for (let i = 0; i < this.state.parcels.length; i++) {
      const owner = this.state.parcels[i].owner;
      if (owner) terrBySoc.set(owner, (terrBySoc.get(owner) ?? 0) + 1);
    }
    for (const id of Object.keys(this.state.societies)) {
      const soc = this.state.societies[id];
      const members = finalBySoc.get(id) ?? [];
      const n = members.length;
      const P = prod[id];
      const m = soc.metrics;
      m.population = n;
      if (n === 0 && !soc.gone) {
        soc.gone = true;
        soc.wars = [];
        for (const other of Object.values(this.state.societies)) {
          other.wars = other.wars.filter((w) => w !== id);
          other.allies = other.allies.filter((w) => w !== id);
        }
        for (const p of this.state.parcels) if (p.owner === id) p.owner = null;
        terrBySoc.set(id, 0);
      }
      m.gone = soc.gone;
      let soldiers = 0;
      let memberWealth = 0;
      let hungry = 0;
      let wb = 0;
      for (let i = 0; i < n; i++) {
        const a = members[i];
        if (a.soldier) soldiers++;
        memberWealth += a.wealth;
        const fed = a.fed ?? 1;
        if (fed < 0.8) hungry++;
        if (P) {
          const goods = Math.max(0, (a.income ?? 0) - (a.fed ?? 0) * NEED * FOOD_PRICE_MIN);
          wb += wellbeingOf(a.fed ?? 0, goods);
        }
      }
      m.soldiers = soldiers;
      m.military = r4(this.militaryPower(soc, soldiers));
      m.territory = terrBySoc.get(id) ?? 0;
      m.capital = r4(soc.publicCapital + memberWealth);
      m.tech = r4(soc.tech);
      m.unrest = r4(soc.unrest);
      m.overlord = soc.overlord;
      m.atWarWith = [...soc.wars];
      m.allies = [...soc.allies];
      m.policy = soc.policy;
      m.policyTarget = soc.policyTarget;
      m.policyWhy = soc.policyWhy;
      m.regimeFell = soc.regimeFell;
      m.trapped = r4(Math.min(1, soc.trapped));
      m.revolts = soc.revolts;
      m.famines = soc.famines;
      m.crises = soc.crises;
      m.battlesWon = soc.battlesWon;
      m.battlesLost = soc.battlesLost;
      m.emigrants = soc.emigrants;
      m.immigrants = soc.immigrants;
      if (n > 0 && P) {
        const out = (gdp[id] ?? 0) + (tradeGain[id] ?? 0);
        m.gdpPerCapita = r4(out / Math.max(1, P.members.length));
        m.foodPerCapita = r4(P.food / Math.max(1, P.members.length));
        m.hungerRate = r4(hungry / n);
        const cachedGini = membersUnchanged ? demoGini.get(id) : undefined;
        m.gini = r4(cachedGini !== undefined ? cachedGini : giniFromIncomes(members));
        m.wellbeing = r4(wb / n);
        m.soil = r4(P.soil);
        m.foodLaborShare = r4(soc.foodShare);
      } else if (n === 0) {
        m.gdpPerCapita = 0;
        m.foodPerCapita = 0;
        m.hungerRate = 0;
        m.wellbeing = 0;
      }
    }

    for (const id of Object.keys(ledgers)) result.ledger[id] = ledgers[id];
    return result;
  }

  /**
   * Comida vendida pela renda: cada um compra até 1,15 da necessidade pelo preço que esvazia o
   * estoque (com preço mínimo de custo). Quem tem pouca renda come pouco mesmo com comida
   * sobrando (Sen); onde a renda é quase igual (plano, comuna) isso vira ração.
   */
  private allocateFood(income: Float64Array, available: number): { eaten: Float64Array; price: number; totalEaten: number } {
    const n = income.length;
    const eaten = new Float64Array(n);
    if (n === 0) return { eaten, price: FOOD_PRICE_MIN, totalEaten: 0 };
    const cap = NEED * 1.15;
    const posInc = new Float64Array(n);
    for (let i = 0; i < n; i++) posInc[i] = income[i] > 0 ? income[i] : 0;
    const demand = (p: number) => {
      let d = 0;
      for (let i = 0; i < n; i++) {
        const q = posInc[i] / p;
        d += q < cap ? q : cap;
      }
      return d;
    };
    let price = FOOD_PRICE_MIN;
    if (demand(price) > available) {
      let lo = FOOD_PRICE_MIN;
      let hi = FOOD_PRICE_MIN * 2;
      while (demand(hi) > available && hi < 1e6) hi *= 2;
      for (let i = 0; i < 40; i++) {
        const mid = (lo + hi) / 2;
        if (demand(mid) > available) lo = mid;
        else hi = mid;
      }
      price = hi;
    }
    let total = 0;
    for (let i = 0; i < n; i++) {
      const q = Math.min(cap, posInc[i] / price);
      eaten[i] = q;
      total += q;
    }
    if (total > available && total > 0) {
      const k = available / total;
      let scaledTotal = 0;
      for (let i = 0; i < n; i++) {
        eaten[i] *= k;
        scaledTotal += eaten[i];
      }
      total = scaledTotal;
    }
    return { eaten, price, totalEaten: total };
  }

  private nameOf(host: SocietyHost, id: string): string {
    return host.speciesMap.get(id)?.name ?? id;
  }

  /** "Os Comunistas declaram", "o Reino Feudal declara". */
  private verb(host: SocietyHost, id: string, singular: string, plural: string): string {
    return /s$/i.test(this.nameOf(host, id).trim()) ? plural : singular;
  }

  // -------------------------------------------------------------------------
  // Política
  // -------------------------------------------------------------------------

  private others(soc: SocietyState): SocietyState[] {
    return Object.values(this.state.societies).filter((o) => o.id !== soc.id && !o.gone);
  }

  /** Líder de regras: o que um governo típico daquele sistema faria agora, e por quê. */
  public rulePolicy(host: SocietyHost, soc: SocietyState): { policy: SocietyPolicyId; target: string | null; why: string } {
    const sys = this.systemIn(host, soc.id);
    const m = soc.metrics;
    const others = this.others(soc).filter((o) => o.metrics.population > 0);
    const contacted = this.state.contacted;
    if (soc.wars.length > 0) {
      const enemy = this.state.societies[soc.wars[0]];
      if (enemy && enemy.metrics.military > m.military * 1.2) return { policy: 'paz', target: enemy.id, why: 'o inimigo está mais forte' };
      return { policy: 'armar', target: null, why: 'está em guerra' };
    }
    if (m.hungerRate > 0.15) {
      const why = `${Math.round(m.hungerRate * 100)}% da população com fome`;
      if (contacted && sys.tradeOpenness > 0.2) return { policy: 'comerciar', target: null, why };
      return { policy: 'bem-estar', target: null, why };
    }
    if (contacted && host.rules.societies.allowWar && !soc.overlord) {
      const freeValley = this.state.parcels.some((p) => p.owner === null);
      const landHungry = m.foodPerCapita < 1.25 || m.population > m.territory * 4;
      const targets = others.filter((o) => !soc.allies.includes(o.id) && o.overlord !== soc.id);
      if (!freeValley && landHungry && targets.length > 0 && host.rng.next() < sys.aggression) {
        const weakest = [...targets].sort((a, b) => a.metrics.military - b.metrics.military || a.id.localeCompare(b.id))[0];
        if (m.military > weakest.metrics.military * 1.3) return { policy: 'atacar', target: weakest.id, why: 'falta terra e o vizinho está mais fraco' };
        return { policy: 'armar', target: null, why: 'falta terra, mas o vizinho é forte demais' };
      }
      // Quem é pacífico se alia contra o agressor do momento
      const aggressor = others.find((o) => o.wars.length > 0 && o.policy === 'atacar');
      if (aggressor && sys.aggression < 0.35) {
        const victim = others.find((o) => o.id !== aggressor.id && o.wars.includes(aggressor.id) && !soc.allies.includes(o.id));
        if (victim) return { policy: 'alianca', target: victim.id, why: 'um vizinho começou a atacar os outros' };
      }
      const strongest = Math.max(0, ...others.map((o) => o.metrics.military));
      if (strongest > m.military * 2 && sys.militarism > 0.03) return { policy: 'armar', target: null, why: 'um vizinho tem mais que o dobro da força' };
    }
    const bestTech = Math.max(soc.tech, ...others.map((o) => o.tech));
    if (contacted && soc.tech < bestTech * 0.85 && sys.research > 0.004) return { policy: 'pesquisa', target: null, why: 'ficou para trás em tecnologia' };
    if (sys.publicInvestment > 0.3) return { policy: 'investir', target: null, why: 'sem ameaça e com comida' };
    return { policy: 'manter', target: null, why: 'nada urgente' };
  }

  public applyPolicy(host: SocietyHost, soc: SocietyState, policy: SocietyPolicyId, target: string | null, byAi: boolean): void {
    const prev = soc.policy;
    soc.policy = policy;
    soc.policyTarget = target;
    const name = this.nameOf(host, soc.id);
    const tname = target ? this.nameOf(host, target) : '';
    const tgt = target ? this.state.societies[target] : undefined;
    const valid = tgt && !tgt.gone && tgt.id !== soc.id;
    if (policy === 'atacar' && valid && this.state.contacted && host.rules.societies.allowWar && !soc.wars.includes(tgt.id)) {
      if (soc.allies.includes(tgt.id)) {
        soc.allies = soc.allies.filter((x) => x !== tgt.id);
        tgt.allies = tgt.allies.filter((x) => x !== soc.id);
      }
      if (tgt.overlord === soc.id) return; // já é vassalo
      this.declareWar(host, soc, tgt);
      // Aliados do atacado entram na guerra
      for (const allyId of tgt.allies) {
        const ally = this.state.societies[allyId];
        if (ally && !ally.gone && ally.id !== soc.id && !ally.wars.includes(soc.id)) this.declareWar(host, ally, soc, true);
      }
      return;
    }
    if (policy === 'paz') {
      for (const enemyId of [...soc.wars]) {
        const enemy = this.state.societies[enemyId];
        // O outro lado só aceita depois de algum tempo de guerra ou se não estiver ganhando de lavada
        const years = soc.warYears[enemyId] ?? 0;
        const accept =
          !enemy ||
          (years >= 2 && (enemy.metrics.military < soc.metrics.military * 3 || host.rng.next() < 0.3 + 0.1 * years));
        if (accept) this.makePeace(host, soc, enemyId);
      }
      return;
    }
    if (policy === 'alianca' && valid && this.state.contacted && !soc.wars.includes(tgt.id) && !soc.allies.includes(tgt.id)) {
      const tsys = this.systemIn(host, tgt.id);
      // Aceita quem não é agressivo ou está em guerra e precisa de ajuda
      if (tsys.aggression < 0.5 || tgt.wars.length > 0 || byAi) {
        soc.allies.push(tgt.id);
        tgt.allies.push(soc.id);
        host.pushEvent('alliance', `${name} e ${tname} firmam aliança`, soc.id);
      }
      return;
    }
    if (byAi || (policy !== prev && policy !== 'manter')) {
      host.pushEvent('policy', `${name}: ${POLICY_INFO[policy].label.toLowerCase()}${byAi ? ' (decisão da IA)' : ''}`, soc.id);
    }
  }

  private declareWar(host: SocietyHost, a: SocietyState, b: SocietyState, defending = false): void {
    if (a.wars.includes(b.id)) return;
    a.wars.push(b.id);
    b.wars.push(a.id);
    a.warYears[b.id] = 0;
    b.warYears[a.id] = 0;
    host.pushEvent(
      'war',
      defending
        ? `${this.nameOf(host, a.id)} ${this.verb(host, a.id, 'entra', 'entram')} na guerra para defender um aliado contra ${this.nameOf(host, b.id)}`
        : `${this.nameOf(host, a.id)} ${this.verb(host, a.id, 'declara', 'declaram')} guerra a ${this.nameOf(host, b.id)}`,
      a.id,
    );
  }

  private makePeace(host: SocietyHost, a: SocietyState, bId: string): void {
    const b = this.state.societies[bId];
    a.wars = a.wars.filter((x) => x !== bId);
    delete a.warYears[bId];
    if (b) {
      b.wars = b.wars.filter((x) => x !== a.id);
      delete b.warYears[a.id];
    }
    host.pushEvent('peace', `Paz entre ${this.nameOf(host, a.id)} e ${this.nameOf(host, bId)}`, a.id);
  }

  // -------------------------------------------------------------------------
  // Contato
  // -------------------------------------------------------------------------

  /**
   * Revolta com um vizinho visivelmente melhor derruba o regime: o país adota as regras desse vizinho.
   * Vale para qualquer sistema e só acontece uma vez por sociedade.
   */
  private maybeFall(host: SocietyHost, soc: SocietyState): void {
    if (!this.state.contacted || soc.regimeFell !== null) return;
    const model = this.others(soc)
      .filter((o) => o.metrics.population > 0 && o.regimeFell === null)
      .sort((a, b) => b.metrics.wellbeing - a.metrics.wellbeing || a.id.localeCompare(b.id))[0];
    if (!model || model.metrics.wellbeing - soc.metrics.wellbeing < REGIME_GAP) return;
    if (host.rng.next() >= REGIME_FALL_CHANCE) return;
    const next = this.systemIn(host, model.id);
    soc.regime = { ...next };
    soc.regimeFell = host.generation;
    soc.trapped = 0;
    // A troca de regras devolve ao povo a parte do patrimônio público que passa a ser privada
    const members = host.agents.filter((a) => a.speciesId === soc.id);
    const share = soc.publicCapital * next.privateProperty;
    if (members.length > 0 && share > 0) {
      for (const a of members) a.wealth = r4(a.wealth + share / members.length);
      soc.publicCapital -= share;
    }
    host.pushEvent('coup', `${this.nameOf(host, soc.id)}: o regime cai e o país adota as regras de ${this.nameOf(host, model.id)}`, soc.id);
  }

  private migrate(host: SocietyHost, _prod: Record<string, { sys: EconomicSystem }>, result: SocietyStepResult): void {
    const socs = Object.values(this.state.societies).filter((s) => !s.gone && s.metrics.population > 0);
    for (const s of socs) s.trapped = 0;
    if (socs.length < 2) return;
    const moves: Array<{ a: AgentState; to: string; carry: number }> = [];
    for (const a of host.agents) {
      const from = this.state.societies[a.speciesId];
      if (!from || a.soldier) continue;
      const fromSys = _prod[from.id]?.sys ?? this.systemIn(host, from.id);
      const myWb = wellbeingOf(a.fed ?? 1, Math.max(0, (a.income ?? 0) - (a.fed ?? 0) * NEED * FOOD_PRICE_MIN));
      let best: SocietyState | null = null;
      let bestGap = MIGRATION_GAP;
      for (const to of socs) {
        if (to.id === from.id || from.wars.includes(to.id)) continue;
        const toSys = _prod[to.id]?.sys ?? this.systemIn(host, to.id);
        if (toSys.exitFreedom <= 0) continue;
        const gap = to.metrics.wellbeing - myWb;
        if (gap > bestGap) {
          bestGap = gap;
          best = to;
        }
      }
      if (!best) continue;
      from.trapped += (1 - fromSys.exitFreedom) / Math.max(1, from.metrics.population);
      if (fromSys.exitFreedom <= 0) continue;
      const toSys = _prod[best.id]?.sys ?? this.systemIn(host, best.id);
      // Os mais habilidosos saem primeiro (fuga de cérebros, Abramitzky)
      const p = MIGRATION_RATE * fromSys.exitFreedom * toSys.exitFreedom * (bestGap - MIGRATION_GAP) * 4 * (a.skill ?? 1) ** 2;
      if (host.rng.next() < p) moves.push({ a, to: best.id, carry: fromSys.privateProperty });
    }
    for (const { a, to, carry } of moves) {
      const from = this.state.societies[a.speciesId];
      from.emigrants++;
      this.state.societies[to].immigrants++;
      // Quem sai leva o que é dele; o que é coletivo fica
      if (carry < 1) from.publicCapital += a.wealth * (1 - carry);
      a.wealth = r4(a.wealth * carry);
      a.convertedFrom = a.speciesId;
      a.speciesId = to;
      result.converted.push(a.id);
    }
  }

  private settleValley(host: SocietyHost): void {
    const free = this.state.parcels.map((p, i) => (p.owner === null ? i : -1)).filter((i) => i >= 0);
    if (free.length === 0) return;
    const socs = Object.values(this.state.societies)
      .filter((s) => !s.gone && s.metrics.population > 0 && s.policy !== 'fechar')
      .sort((a, b) => b.metrics.population / Math.max(1, b.metrics.territory) - a.metrics.population / Math.max(1, a.metrics.territory) || a.id.localeCompare(b.id));
    for (const s of socs) {
      if (free.length === 0) break;
      const crowd = s.metrics.population / Math.max(1, s.metrics.territory);
      if (crowd < 2 && host.rng.next() < 0.6) continue;
      // Só ocupa o que faz fronteira com a própria terra: a fronteira avança, não salta
      const near = this.frontier(free, s.id);
      if (near.length === 0) continue;
      const pick = near[Math.floor(host.rng.next() * Math.min(2, near.length))];
      free.splice(free.indexOf(pick), 1);
      this.state.parcels[pick].owner = s.id;
    }
  }

  /** Das parcelas candidatas, as que encostam na terra de `id`, da mais próxima do seu centro à mais distante. */
  private frontier(candidates: number[], id: string): number[] {
    const { cells, neighbors } = hexMap(this.state.parcels.length);
    const own = this.state.parcels.map((p, i) => (p.owner === id ? i : -1)).filter((i) => i >= 0);
    if (own.length === 0) return [];
    const cx = own.reduce((s, i) => s + cells[i].x, 0) / own.length;
    const cz = own.reduce((s, i) => s + cells[i].z, 0) / own.length;
    const d = (i: number) => Math.hypot(cells[i].x - cx, cells[i].z - cz);
    return candidates
      .filter((i) => neighbors[i].some((j) => this.state.parcels[j].owner === id))
      .sort((a, b) => d(a) - d(b) || a - b);
  }

  private wars(host: SocietyHost, result: SocietyStepResult): void {
    const done = new Set<string>();
    for (const a of Object.values(this.state.societies)) {
      for (const bId of [...a.wars]) {
        const key = [a.id, bId].sort().join('|');
        if (done.has(key)) continue;
        done.add(key);
        const b = this.state.societies[bId];
        if (!b || b.gone || a.gone) continue;
        a.warYears[b.id] = (a.warYears[b.id] ?? 0) + 1;
        b.warYears[a.id] = (b.warYears[a.id] ?? 0) + 1;
        const sa = host.agents.filter((x) => x.speciesId === a.id && x.soldier);
        const sb = host.agents.filter((x) => x.speciesId === b.id && x.soldier);
        const allyPower = (s: SocietyState) =>
          s.allies.reduce((sum, id) => {
            const al = this.state.societies[id];
            return al && !al.gone ? sum + al.metrics.military * 0.4 : sum;
          }, 0);
        const pa = this.militaryPower(a, sa.length) + allyPower(a) + 0.5;
        const pb = this.militaryPower(b, sb.length) + allyPower(b) + 0.5;
        const aWins = host.rng.next() < pa / (pa + pb);
        const W = aWins ? a : b;
        const Ls = aWins ? b : a;
        const wSoldiers = aWins ? sa : sb;
        const lSoldiers = aWins ? sb : sa;
        const pw = aWins ? pa : pb;
        const pl = aWins ? pb : pa;
        W.battlesWon++;
        Ls.battlesLost++;
        Ls.lossStreak++;
        W.lossStreak = 0;
        result.fights++;
        // Baixas: o perdedor perde mais; o vencedor perde menos quanto mais forte for
        const kill = (list: AgentState[], frac: number) => {
          const nKill = Math.min(list.length, Math.round(list.length * frac));
          for (let i = 0; i < nKill; i++) result.died.push(list[i].id);
          return new Set(list.slice(0, nKill).map((x) => x.id));
        };
        const deadL = kill(lSoldiers, 0.3);
        const deadW = kill(wSoldiers, 0.3 * Math.sqrt(pl / pw));
        host.agents = host.agents.filter((x) => !deadL.has(x.id) && !deadW.has(x.id));
        // Território: o vencedor toma parcelas do vale primeiro, depois as de casa do outro
        const lParcels = this.state.parcels.map((p, i) => (p.owner === Ls.id ? i : -1)).filter((i) => i >= 0);
        const front = this.frontier(lParcels, W.id);
        const order = front.length > 0 ? front : lParcels;
        order.sort((x, y) => (this.state.parcels[x].home === null ? 0 : 1) - (this.state.parcels[y].home === null ? 0 : 1));
        const take = pw > pl * 3 ? 2 : 1;
        const taken = order.slice(0, take);
        for (const i of taken) this.state.parcels[i].owner = W.id;
        // Saque
        const loot = Ls.treasury * 0.15;
        Ls.treasury -= loot;
        W.treasury += loot;
        // Encontro visível na parcela disputada
        if (taken.length > 0 && wSoldiers.length > 0 && lSoldiers.length > 0) {
          const ws = wSoldiers.find((x) => !deadW.has(x.id)) ?? wSoldiers[0];
          const ls = lSoldiers[0];
          result.encounters.push(this.battleEncounter(taken[0], ws, ls));
        }
        const remaining = this.state.parcels.filter((p) => p.owner === Ls.id).length;
        if (remaining === 0) {
          this.annex(host, W, Ls, result);
          continue;
        }
        // Submissão: quem perde seguidas e está muito mais fraco aceita pagar tributo
        if (Ls.lossStreak >= 3 && pl < pw * 0.25 && !Ls.overlord) {
          Ls.overlord = W.id;
          this.makePeace(host, Ls, W.id);
          host.pushEvent('domination', `${this.nameOf(host, Ls.id)} ${this.verb(host, Ls.id, 'se rende', 'se rendem')} a ${this.nameOf(host, W.id)} e ${this.verb(host, Ls.id, 'passa', 'passam')} a pagar tributo`, W.id);
          continue;
        }
        // Cansaço de guerra
        const years = a.warYears[b.id] ?? 0;
        if (host.rng.next() < 0.08 + 0.04 * years) this.makePeace(host, a, b.id);
      }
    }
    // Vassalo forte o bastante se liberta
    for (const s of Object.values(this.state.societies)) {
      if (!s.overlord || s.gone) continue;
      const lord = this.state.societies[s.overlord];
      if (!lord || lord.gone || s.metrics.military > lord.metrics.military * 0.8) {
        host.pushEvent('revolt', `${this.nameOf(host, s.id)} ${this.verb(host, s.id, 'se liberta', 'se libertam')} de ${lord ? this.nameOf(host, lord.id) : 'seu senhor'}`, s.id);
        s.overlord = null;
      }
    }
  }

  private annex(host: SocietyHost, winner: SocietyState, loser: SocietyState, result: SocietyStepResult): void {
    for (const x of host.agents) {
      if (x.speciesId !== loser.id) continue;
      x.convertedFrom = x.speciesId;
      x.speciesId = winner.id;
      x.soldier = false;
      result.converted.push(x.id);
    }
    winner.publicCapital += loser.publicCapital * 0.5;
    winner.treasury += loser.treasury;
    loser.publicCapital = 0;
    loser.treasury = 0;
    loser.gone = true;
    for (const s of Object.values(this.state.societies)) {
      s.wars = s.wars.filter((w) => w !== loser.id);
      s.allies = s.allies.filter((w) => w !== loser.id);
      if (s.overlord === loser.id) s.overlord = null;
    }
    loser.wars = [];
    loser.allies = [];
    host.pushEvent('domination', `${this.nameOf(host, winner.id)} ${this.verb(host, winner.id, 'anexa', 'anexam')} ${this.nameOf(host, loser.id)}: a população passa a viver no sistema do vencedor`, winner.id);
  }

  // -------------------------------------------------------------------------
  // Cena
  // -------------------------------------------------------------------------

  private battleEncounter(spot: number, w: AgentState, l: AgentState): EncounterRecord {
    return {
      spotIndex: spot,
      agentAId: w.id,
      speciesAId: w.speciesId,
      agentBId: l.id,
      speciesBId: l.speciesId,
      rounds: [
        {
          roundIndex: 0,
          intendedA: 'defect',
          actualA: 'defect',
          mistakeA: false,
          forgaveA: false,
          intendedB: 'defect',
          actualB: 'defect',
          mistakeB: false,
          forgaveB: false,
          outcome: 'fight',
        },
      ],
      survivedA: true,
      reproducedA: false,
      survivedB: false,
      reproducedB: false,
      finalScoreA: 1,
      finalScoreB: 0,
      conqueredBy: 'A',
    };
  }

  private pushTradeEncounter(result: SocietyStepResult, pa: { workers: AgentState[] }, pb: { workers: AgentState[] }): void {
    const a = pa.workers[0];
    const b = pb.workers[0];
    if (!a || !b) return;
    (result as SocietyStepResult & { trades?: Array<[AgentState, AgentState]> }).trades ??= [];
    (result as SocietyStepResult & { trades?: Array<[AgentState, AgentState]> }).trades!.push([a, b]);
  }

  /** Põe dois trabalhadores por parcela da própria sociedade; comércio na fronteira. */
  private layoutWorkers(host: SocietyHost, result: SocietyStepResult): void {
    const used = new Set<number>();
    const busySpots = new Set<number>();
    const byId = new Map<number, AgentState>();
    for (let i = 0; i < host.agents.length; i++) byId.set(host.agents[i].id, host.agents[i]);
    result.encounters = result.encounters.filter((e) => byId.has(e.agentAId));
    for (const e of result.encounters) {
      used.add(e.agentAId);
      if (e.agentBId !== null) used.add(e.agentBId);
      busySpots.add(e.spotIndex);
    }
    for (let i = 0; i < host.agents.length; i++) {
      const a = host.agents[i];
      a.spotIndex = -1;
      a.partnerId = null;
    }
    // Comércio: um de cada lado numa parcela do vale ou de fronteira
    const trades = (result as SocietyStepResult & { trades?: Array<[AgentState, AgentState]> }).trades ?? [];
    for (const [a, b] of trades) {
      if (!byId.has(a.id) || !byId.has(b.id) || used.has(a.id) || used.has(b.id)) continue;
      if (a.speciesId === b.speciesId) continue;
      const spot = this.state.parcels.findIndex((p, i) => !busySpots.has(i) && (p.owner === a.speciesId || p.owner === b.speciesId) && p.home === null);
      const fallback = this.state.parcels.findIndex((p, i) => !busySpots.has(i) && p.owner === a.speciesId);
      const s = spot >= 0 ? spot : fallback;
      if (s < 0) continue;
      busySpots.add(s);
      used.add(a.id);
      used.add(b.id);
      result.encounters.push(this.pairEncounter(s, a, b));
    }
    delete (result as SocietyStepResult & { trades?: unknown }).trades;
    // Trabalho: dois por parcela
    const bySoc = new Map<string, { list: AgentState[]; cursor: number }>();
    for (let i = 0; i < host.agents.length; i++) {
      const a = host.agents[i];
      if (used.has(a.id) || a.soldier) continue;
      let bucket = bySoc.get(a.speciesId);
      if (!bucket) {
        bucket = { list: [], cursor: 0 };
        bySoc.set(a.speciesId, bucket);
      }
      bucket.list.push(a);
    }
    for (let i = 0; i < this.state.parcels.length; i++) {
      const p = this.state.parcels[i];
      if (!p.owner || busySpots.has(i)) continue;
      const bucket = bySoc.get(p.owner);
      if (!bucket || bucket.cursor >= bucket.list.length) continue;
      const a = bucket.list[bucket.cursor++];
      const b = bucket.cursor < bucket.list.length ? bucket.list[bucket.cursor++] : undefined;
      if (b) result.encounters.push(this.pairEncounter(i, a, b));
      else result.encounters.push(this.soloEncounter(i, a));
    }
    for (let i = 0; i < result.encounters.length; i++) {
      const e = result.encounters[i];
      const a = byId.get(e.agentAId);
      const b = e.agentBId !== null ? byId.get(e.agentBId) : undefined;
      if (a) {
        a.spotIndex = e.spotIndex;
        a.slotInSpot = 0;
        a.partnerId = e.agentBId;
      }
      if (b) {
        b.spotIndex = e.spotIndex;
        b.slotInSpot = 1;
        b.partnerId = e.agentAId;
      }
    }
  }

  private pairEncounter(spot: number, a: AgentState, b: AgentState): EncounterRecord {
    return {
      spotIndex: spot,
      agentAId: a.id,
      speciesAId: a.speciesId,
      agentBId: b.id,
      speciesBId: b.speciesId,
      rounds: [
        {
          roundIndex: 0,
          intendedA: 'cooperate',
          actualA: 'cooperate',
          mistakeA: false,
          forgaveA: false,
          intendedB: 'cooperate',
          actualB: 'cooperate',
          mistakeB: false,
          forgaveB: false,
          outcome: 'coop-coop',
        },
      ],
      survivedA: true,
      reproducedA: false,
      survivedB: true,
      reproducedB: false,
      finalScoreA: a.income ?? 1,
      finalScoreB: b.income ?? 1,
    };
  }

  private soloEncounter(spot: number, a: AgentState): EncounterRecord {
    return {
      spotIndex: spot,
      agentAId: a.id,
      speciesAId: a.speciesId,
      agentBId: null,
      speciesBId: null,
      rounds: [
        { roundIndex: 0, intendedA: 'cooperate', actualA: 'cooperate', mistakeA: false, forgaveA: false, outcome: 'solo' },
      ],
      survivedA: true,
      reproducedA: false,
      finalScoreA: a.income ?? 1,
    };
  }

  /** Sociedade que dominou a ilha: única independente, com as outras anexadas ou vassalas. */
  public dominant(): string | null {
    if (!this.state.contacted) return null;
    const alive = Object.values(this.state.societies).filter((s) => !s.gone && s.metrics.population > 0);
    if (alive.length === 0) return null;
    const free = alive.filter((s) => !s.overlord);
    if (free.length !== 1) return null;
    const lord = free[0];
    if (Object.keys(this.state.societies).length < 2) return null;
    return alive.every((s) => s.id === lord.id || s.overlord === lord.id) ? lord.id : null;
  }

  // -------------------------------------------------------------------------
  // IA
  // -------------------------------------------------------------------------

  /** Pedidos de política para as sociedades governadas por IA cujo mandato começa agora. */
  public buildAiRequests(host: SocietyHost, year: number): AiDecisionRequestItem[] {
    const items: AiDecisionRequestItem[] = [];
    for (const soc of Object.values(this.state.societies)) {
      if (soc.gone || soc.metrics.population === 0) continue;
      const sp = host.speciesMap.get(soc.id);
      if (!sp || sp.behavior !== 'ai-agent') continue;
      if (year < soc.nextPolicyYear || this.state.aiAsked[soc.id] === year) continue;
      this.state.aiAsked[soc.id] = year;
      const sys = this.systemIn(host, soc.id);
      const m = soc.metrics;
      const others = this.others(soc).filter((o) => o.metrics.population > 0);
      const pct = (v: number) => `${Math.round(v * 100)}%`;
      const lines = [
        `Ano ${year}. Você governa a sociedade "${sp.name}", organizada como ${sys.name} (${describeSystem(sys)}).`,
        sp.stance ? `Doutrina: ${sp.stance}.` : '',
        `Situação: ${m.population} pessoas, produção por pessoa ${m.gdpPerCapita.toFixed(2)}, comida por pessoa ${m.foodPerCapita.toFixed(2)} (precisa de 1), fome ${pct(m.hungerRate)}, desigualdade (Gini) ${m.gini.toFixed(2)}, descontentamento ${pct(m.unrest)}, tecnologia ${m.tech.toFixed(2)}, ${m.soldiers} soldados (poder ${Math.round(m.military)}), ${m.territory} parcelas de terra.`,
        soc.overlord ? `Vocês pagam tributo a ${this.nameOf(host, soc.overlord)}.` : '',
        soc.wars.length > 0 ? `Em guerra com: ${soc.wars.map((w) => this.nameOf(host, w)).join(', ')}.` : 'Sem guerras.',
        soc.allies.length > 0 ? `Aliados: ${soc.allies.map((w) => this.nameOf(host, w)).join(', ')}.` : '',
        this.state.contacted
          ? `Vizinhos: ${others
              .map((o) => `${this.nameOf(host, o.id)} (${o.metrics.population} pessoas, produção/pessoa ${o.metrics.gdpPerCapita.toFixed(2)}, poder militar ${Math.round(o.metrics.military)}, ${o.metrics.territory} parcelas)`)
              .join('; ')}.`
          : 'Vocês ainda não encontraram outras sociedades.',
        `Parcelas livres no vale: ${this.state.parcels.filter((p) => p.owner === null).length}.`,
        `Escolha a política dos próximos ${host.rules.societies.termYears} anos.`,
      ].filter(Boolean);
      const options: Array<{ id: string; label: string }> = (['manter', 'investir', 'bem-estar', 'pesquisa', 'armar'] as SocietyPolicyId[]).map((p) => ({
        id: p,
        label: `${POLICY_INFO[p].label}: ${POLICY_INFO[p].how}`,
      }));
      if (this.state.contacted) {
        options.push({ id: 'comerciar', label: `${POLICY_INFO.comerciar.label}: ${POLICY_INFO.comerciar.how}` });
        options.push({ id: 'fechar', label: `${POLICY_INFO.fechar.label}: ${POLICY_INFO.fechar.how}` });
        if (soc.wars.length > 0) options.push({ id: 'paz', label: 'Pedir paz a quem está em guerra com vocês' });
        for (const o of others) {
          if (host.rules.societies.allowWar && !soc.wars.includes(o.id)) options.push({ id: `atacar:${o.id}`, label: `Atacar ${this.nameOf(host, o.id)}` });
          if (!soc.allies.includes(o.id) && !soc.wars.includes(o.id)) options.push({ id: `alianca:${o.id}`, label: `Propor aliança a ${this.nameOf(host, o.id)}` });
        }
      }
      items.push({
        requestId: `soc-${soc.id}-${year}`,
        agentId: 0,
        speciesId: soc.id,
        speciesName: sp.name,
        partnerSpeciesName: '',
        systemPrompt:
          sp.aiPrompt ||
          `Você é o governo de uma sociedade organizada como ${sys.name}. Decida pelo bem-estar e pela sobrevivência do seu povo, de acordo com os princípios do seu sistema.`,
        model: sp.aiModel || '',
        temperature: sp.aiTemperature ?? 0.4,
        scenario: 'societies',
        kind: 'policy',
        situation: lines.join('\n'),
        options,
        dedupKey: `soc|${soc.id}|${year}`,
        generation: year,
        roundIndex: 0,
        totalRounds: 1,
      });
    }
    return items;
  }

  public static parseAiChoice(res: AiDecisionResult | undefined): { policy: SocietyPolicyId; target: string | null } | null {
    if (!res?.choice || res.usedFallback) return null;
    const [p, t] = res.choice.split(':');
    if (!(p in POLICY_INFO)) return null;
    return { policy: p as SocietyPolicyId, target: t ?? null };
  }
}
