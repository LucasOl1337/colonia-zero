/**
 * O que o mapa 3D das sociedades precisa saber de um ano. Sai só do quadro do motor, então o
 * jogo ao vivo e o gravador de vídeo desenham exatamente a mesma coisa.
 */
import type { AgentState, EconomicSystem, GenerationFrame, SpeciesConfig } from './types';

export type SystemLook = 'market' | 'plan' | 'commons' | 'social' | 'feudal' | 'klepto';

export function lookOf(s: EconomicSystem | undefined): SystemLook {
  if (!s) return 'market';
  if (s.allocation === 'plan') return 'plan';
  if (s.allocation === 'commons') return 'commons';
  if (s.eliteCapture >= 0.5) return 'klepto';
  if (s.exitFreedom <= 0.1 && s.repression >= 0.5) return 'feudal';
  if (s.taxRate >= 0.3 && s.welfareFloor >= 0.45) return 'social';
  return 'market';
}

/** Cores do mapa: paleta cartográfica editorial com ótimo contraste sobre terreno e UI. */
const MAP_COLOR: Record<SystemLook, string> = {
  market: '#e08b2c',
  plan: '#cc3b37',
  commons: '#3f5a52',
  social: '#3474c4',
  feudal: '#8652bd',
  klepto: '#8594a6',
};

export interface MapSociety {
  id: string;
  name: string;
  color: string;
  look: SystemLook;
  population: number;
  tech: number;
  /** Fatia da população com fome no ano (0–1). */
  hunger: number;
  soldiers: number;
  territory: number;
  overlord: string | null;
  atWarWith: string[];
  allies: string[];
  gone: boolean;
  /** Variáveis extras do mundo para papéis visíveis e lentes de visualização. */
  gdpPerCapita?: number;
  wellbeing?: number;
  gini?: number;
  unrest?: number;
  foodLaborShare?: number;
  soil?: number;
  military?: number;
  policy?: string;
}

export interface MapState {
  year: number;
  owners: Array<string | null>;
  /** Fertilidade efetiva de cada parcela (riqueza × solo). */
  levels: number[];
  societies: MapSociety[];
  battles: Array<{ spot: number; winner: string; loser: string }>;
  migrations: Array<{ from: string; to: string; count: number }>;
  trades: Array<[string, string]>;
  events: Array<{ kind: string; speciesId?: string; text: string }>;
}

export function mapStateFromFrame(frame: GenerationFrame, species: SpeciesConfig[]): MapState {
  const metrics = frame.snapshot.societies ?? {};
  const societies: MapSociety[] = species
    .filter((s) => s.enabled && metrics[s.id])
    .map((s) => {
      const m = metrics[s.id];
      const look = lookOf(s.system);
      return {
        id: s.id,
        name: s.name,
        color: MAP_COLOR[look],
        look,
        population: m.population,
        tech: m.tech,
        hunger: m.hungerRate,
        soldiers: m.soldiers,
        territory: m.territory,
        overlord: m.overlord,
        atWarWith: [...m.atWarWith],
        allies: [...m.allies],
        gone: m.gone,
        gdpPerCapita: m.gdpPerCapita,
        wellbeing: m.wellbeing,
        gini: m.gini,
        unrest: m.unrest,
        foodLaborShare: m.foodLaborShare,
        soil: m.soil,
        military: m.military,
        policy: m.policy,
      };
    });
  const battles: MapState['battles'] = [];
  const trades = new Map<string, [string, string]>();
  for (const e of frame.encounters) {
    if (e.speciesBId === null || e.speciesAId === e.speciesBId) continue;
    if (e.rounds[0]?.outcome === 'fight') battles.push({ spot: e.spotIndex, winner: e.speciesAId, loser: e.speciesBId });
    else trades.set([e.speciesAId, e.speciesBId].sort().join('|'), [e.speciesAId, e.speciesBId]);
  }
  const moved = new Map<string, { from: string; to: string; count: number }>();
  const converted = new Set(frame.convertedAgentIds);
  for (const a of frame.agentsAfter) {
    if (!converted.has(a.id) || !a.convertedFrom || a.convertedFrom === a.speciesId) continue;
    const key = `${a.convertedFrom}>${a.speciesId}`;
    const hit = moved.get(key) ?? { from: a.convertedFrom, to: a.speciesId, count: 0 };
    hit.count++;
    moved.set(key, hit);
  }
  return {
    year: frame.generation,
    owners: [...frame.spotOwners],
    levels: [...(frame.spotLevels ?? frame.spotOwners.map(() => 1))],
    societies,
    battles,
    migrations: [...moved.values()],
    trades: [...trades.values()],
    events: frame.events.map((e) => ({ kind: e.kind, speciesId: e.speciesId, text: e.text })),
  };
}

/** Estado do ano zero, antes do primeiro quadro do motor. */
export function initialMapState(species: SpeciesConfig[], agents: AgentState[], owners: Array<string | null>): MapState {
  const societies: MapSociety[] = species
    .filter((s) => s.enabled && agents.some((a) => a.speciesId === s.id))
    .map((s) => {
      const look = lookOf(s.system);
      return {
        id: s.id,
        name: s.name,
        color: MAP_COLOR[look],
        look,
        population: agents.filter((a) => a.speciesId === s.id).length,
        tech: 1,
        hunger: 0,
        soldiers: 0,
        territory: owners.filter((o) => o === s.id).length,
        overlord: null,
        atWarWith: [],
        allies: [],
        gone: false,
        gdpPerCapita: 1.5,
        wellbeing: 0.72,
        gini: 0.2,
        unrest: 0.05,
        foodLaborShare: 0.55,
        soil: 1,
        military: 0,
        policy: 'manter',
      };
    });
  return { year: 0, owners: [...owners], levels: owners.map((o) => (o ? 1 : 1.5)), societies, battles: [], migrations: [], trades: [], events: [] };
}
