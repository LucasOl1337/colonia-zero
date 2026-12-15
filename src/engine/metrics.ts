import { REGIME_INFO } from './scenarios';
import type { GenerationSnapshot, ScenarioId, SpeciesConfig } from './types';

/** Métrica principal de cada cenário: o que o gráfico empilha e a legenda mostra. */
export interface MainMetric {
  key: 'counts' | 'territoryBySpecies' | 'wealthBySpecies';
  label: string;
  unit: string;
  format: (v: number) => string;
}

const fmtInt = (v: number) => Math.round(v).toLocaleString('pt-BR');
const fmtMoney = (v: number) =>
  v >= 10000 ? `$${(v / 1000).toFixed(1).replace('.', ',')}k` : `$${Math.round(v).toLocaleString('pt-BR')}`;

export function mainMetric(scenario: ScenarioId): MainMetric {
  switch (scenario) {
    case 'territory':
      return { key: 'territoryBySpecies', label: 'Territórios', unit: 'pontos', format: fmtInt };
    case 'economy-100':
    case 'politics':
      return { key: 'wealthBySpecies', label: 'Riqueza', unit: '$', format: fmtMoney };
    case 'debate':
      return { key: 'counts', label: 'Adeptos', unit: 'pessoas', format: fmtInt };
    case 'societies':
      return { key: 'territoryBySpecies', label: 'Território', unit: 'parcelas', format: fmtInt };
    default:
      return { key: 'counts', label: 'População', unit: 'indivíduos', format: fmtInt };
  }
}

export function metricValue(snap: GenerationSnapshot | undefined, scenario: ScenarioId, speciesId: string): number {
  if (!snap) return 0;
  const m = mainMetric(scenario);
  return snap[m.key]?.[speciesId] ?? 0;
}

/** Linha de indicadores do cenário, para HUD, vídeo e histórico. */
export function scenarioIndicators(snap: GenerationSnapshot | undefined, scenario: ScenarioId): Array<{ label: string; value: string }> {
  if (!snap) return [];
  const out: Array<{ label: string; value: string }> = [{ label: 'Vivos', value: fmtInt(snap.totalAlive) }];
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  switch (scenario) {
    case 'territory':
      out.push({ label: 'Batalhas', value: fmtInt(snap.fights) }, { label: 'Saques', value: fmtInt(snap.exploitations) }, { label: 'Mortes', value: fmtInt(snap.deaths) }, { label: 'Assimilados', value: fmtInt(snap.conversions) });
      break;
    case 'debate':
      out.push({ label: 'Convertidos', value: fmtInt(snap.conversions) }, { label: 'Convicção', value: pct(snap.avgConviction) }, { label: 'Ataques', value: fmtInt(snap.exploitations + snap.fights) });
      break;
    case 'politics':
      out.push({ label: 'Riqueza', value: fmtMoney(snap.totalWealth) }, { label: 'Gini', value: snap.gini.toFixed(2).replace('.', ',') });
      if (snap.government) out.push({ label: 'Aprovação', value: pct(snap.government.approval) });
      break;
    case 'societies': {
      const socs = Object.entries(snap.societies ?? {})
        .filter(([, m]) => !m.gone && m.population > 0)
        .map(([id, m]) => ({ ...m, id }));
      const pop = socs.reduce((a, m) => a + m.population, 0) || 1;
      const gdp = socs.reduce((a, m) => a + m.gdpPerCapita * m.population, 0) / pop;
      const hunger = socs.reduce((a, m) => a + m.hungerRate * m.population, 0) / pop;
      const wars = new Set(socs.flatMap((m) => m.atWarWith.map((w) => [m.id, w].sort().join('|')))).size;
      out.push({ label: 'Prod/pessoa', value: gdp.toFixed(1).replace('.', ',') }, { label: 'Fome', value: pct(hunger) }, { label: 'Guerras', value: fmtInt(wars) });
      break;
    }
    case 'economy-100':
      out.push({ label: 'Riqueza', value: fmtMoney(snap.totalWealth) }, { label: 'Gini', value: snap.gini.toFixed(2).replace('.', ',') }, { label: 'Top 10%', value: pct(snap.top10Share) });
      break;
    default:
      out.push({ label: 'Nascidos', value: fmtInt(snap.births) }, { label: 'Mortes', value: fmtInt(snap.deaths) }, { label: 'Brigas', value: fmtInt(snap.fights) });
  }
  return out;
}

/** "Democracia · Líder: Liberais #12 · aprovação 64%". */
export function governmentLine(snap: GenerationSnapshot | undefined, species: SpeciesConfig[]): string | undefined {
  const gov = snap?.government;
  if (!gov) return undefined;
  const regime = REGIME_INFO[gov.regime]?.label ?? gov.regime;
  const leaderGroup = gov.leaderSpeciesId ? species.find((s) => s.id === gov.leaderSpeciesId)?.name : undefined;
  const parts = [regime];
  if (leaderGroup) parts.push(`no poder: ${leaderGroup}${gov.leaderAgentId != null ? ` #${gov.leaderAgentId}` : ''}`);
  else parts.push('sem governo');
  parts.push(`aprovação ${Math.round(gov.approval * 100)}%`);
  return parts.join(' · ');
}
