/**
 * Comparação de runs do histórico: linha da tabela e séries normalizadas para os gráficos pequenos.
 * Funções puras sobre RunRecord; a UI fica no HistoryPanel.
 */
import type { RunRecord, StoredSnapshot } from './appTypes';
import { mainMetricOf, modelFamilyLabel, rankGroups } from './runHistory';
import { SCENARIO_INFO } from './scenarios';
import type { ScenarioId } from './types';

/** Máximo de runs numa comparação. */
export const MAX_COMPARE = 4;

/** Cenários em que cada indicador faz sentido (fora deles a tabela mostra "—"). */
const GINI_SCENARIOS: ScenarioId[] = ['economy-100', 'politics'];
const POLITICS_SCENARIOS: ScenarioId[] = ['politics'];
const CONVERSION_SCENARIOS: ScenarioId[] = ['territory', 'debate'];

export interface CompareRow {
  id: string;
  title: string;
  scenario: ScenarioId;
  scenarioLabel: string;
  generations: number;
  timeLabel: string;
  metricLabel: string;
  /** Grupo vencedor (domínio/consenso) ou o que terminou à frente na métrica principal. */
  winner: { id: string; name: string; color: string; share: number; dominant: boolean } | null;
  /** Geração do primeiro evento de domínio ou consenso; null se não houve. */
  resolvedAt: number | null;
  /** Eleições e golpes (só política). */
  elections: number | null;
  coups: number | null;
  /** Total de agentes que mudaram de grupo (território e debate). */
  conversions: number | null;
  /** Gini da última geração (economia e política). */
  finalGini: number | null;
  /** Famílias de modelo de IA, sem repetição. */
  models: string[];
  seed: number | null;
}

export function compareRow(rec: RunRecord): CompareRow {
  const last = rec.history[rec.history.length - 1];
  const ranked = rankGroups(rec);
  const total = ranked.reduce((a, g) => a + g.value, 0);
  const dominantId = last?.dominantSpeciesId ?? null;
  const top = (dominantId && ranked.find((g) => g.id === dominantId)) || ranked[0];
  const winner =
    top && last && (top.value > 0 || top.count > 0)
      ? { id: top.id, name: top.name, color: top.color, share: total > 0 ? top.value / total : 0, dominant: top.id === dominantId }
      : null;
  // Os eventos guardados são só os últimos 400; o snapshot com dominantSpeciesId e os contadores do governo cobrem runs longas
  const resolvedEvent = rec.events.find((e) => e.kind === 'domination' || e.kind === 'consensus');
  const firstDominant = rec.history.find((h) => h.dominantSpeciesId);
  const resolved =
    firstDominant && (!resolvedEvent || firstDominant.generation < resolvedEvent.generation)
      ? { generation: firstDominant.generation }
      : resolvedEvent;
  const gov = last?.government;
  const isPolitics = POLITICS_SCENARIOS.includes(rec.scenario);
  const families = new Set<string>();
  for (const m of rec.aiModels) families.add(modelFamilyLabel(m));
  return {
    id: rec.id,
    title: rec.title,
    scenario: rec.scenario,
    scenarioLabel: SCENARIO_INFO[rec.scenario]?.label ?? rec.scenario,
    generations: last?.generation ?? rec.generations,
    timeLabel: rec.config.rules.vocab.timeLabel,
    metricLabel: mainMetricOf(rec.scenario).label,
    winner,
    resolvedAt: resolved ? resolved.generation : null,
    elections: isPolitics ? Math.max(rec.events.filter((e) => e.kind === 'election').length, gov ? gov.termsCount - gov.coups - 1 : 0) : null,
    coups: isPolitics ? Math.max(rec.events.filter((e) => e.kind === 'coup').length, gov?.coups ?? 0) : null,
    conversions: CONVERSION_SCENARIOS.includes(rec.scenario) ? rec.history.reduce((a, s) => a + (s.conversions ?? 0), 0) : null,
    finalGini: GINI_SCENARIOS.includes(rec.scenario) && last ? last.gini : null,
    models: [...families],
    seed: typeof rec.config.rules.seed === 'number' ? rec.config.rules.seed : null,
  };
}

export interface ShareSeries {
  groups: Array<{ id: string; name: string; color: string }>;
  /** Fração (0–1) da métrica principal de cada grupo por geração; soma 1 quando há algo. */
  points: Array<{ generation: number; shares: Record<string, number> }>;
}

/**
 * Série da métrica principal em fatias (0–1) por grupo, amostrada em até `maxPoints` pontos.
 * Fatias deixam runs de cenários e tamanhos diferentes na mesma escala vertical.
 */
export function shareSeries(rec: RunRecord, maxPoints = 160): ShareSeries {
  const key = mainMetricOf(rec.scenario).key;
  const h = rec.history;
  const step = h.length > maxPoints ? Math.ceil(h.length / maxPoints) : 1;
  const samples: StoredSnapshot[] = [];
  for (let i = 0; i < h.length; i += step) samples.push(h[i]);
  if (h.length && samples[samples.length - 1] !== h[h.length - 1]) samples.push(h[h.length - 1]);

  const ids = new Set<string>();
  for (const s of samples) for (const [k, v] of Object.entries(s[key] ?? {})) if (v > 0) ids.add(k);
  const known = rec.config.species.filter((sp) => ids.has(sp.id)).map((sp) => ({ id: sp.id, name: sp.name, color: sp.color }));
  const unknown = [...ids].filter((id) => !rec.config.species.some((sp) => sp.id === id)).map((id) => ({ id, name: id, color: '#94a3b8' }));
  const groups = known.concat(unknown);

  const points = samples.map((s) => {
    const vals = s[key] ?? {};
    const sum = groups.reduce((a, g) => a + Math.max(0, vals[g.id] ?? 0), 0);
    const shares: Record<string, number> = {};
    for (const g of groups) shares[g.id] = sum > 0 ? Math.max(0, vals[g.id] ?? 0) / sum : 0;
    return { generation: s.generation, shares };
  });
  return { groups, points };
}

/** Liga/desliga uma run na seleção de comparação, respeitando o limite. */
export function toggleCompare(ids: string[], id: string, max = MAX_COMPARE): string[] {
  if (ids.includes(id)) return ids.filter((x) => x !== id);
  if (ids.length >= max) return ids;
  return [...ids, id];
}

const DASH = '—';

/** Formatação das células da tabela (pt-BR, "—" quando não se aplica). */
export const fmtCompare = {
  int: (v: number | null) => (v === null ? DASH : Math.round(v).toLocaleString('pt-BR')),
  gini: (v: number | null) => (v === null ? DASH : v.toFixed(2).replace('.', ',')),
  pct: (v: number) => `${Math.round(v * 100)}%`,
  seed: (v: number | null) => (v === null ? DASH : String(v)),
  list: (v: string[]) => (v.length ? v.join(', ') : DASH),
  dash: DASH,
};
