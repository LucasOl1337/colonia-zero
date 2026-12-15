/**
 * Relatórios do lote de sociedades: CSV (uma linha por mundo × sociedade) e resumo em texto.
 */
import { SOCIETY_METRIC_INFO, SOCIETY_METRIC_KEYS } from './simulator';
import type { BatchSummary, SocietyMetricKey, SpeciesConfig } from './types';

/** Indicadores mostrados na tabela comparativa do lote, na ordem. */
export const SOCIETY_TABLE_KEYS: SocietyMetricKey[] = [
  'gdpPerCapita',
  'population',
  'wellbeing',
  'hungerRate',
  'gini',
  'tech',
  'unrest',
  'military',
  'territory',
  'revolts',
  'famines',
  'emigrants',
  'survived',
];

export function fmtSociety(key: SocietyMetricKey, v: number): string {
  const info = SOCIETY_METRIC_INFO[key];
  if (key === 'hungerRate' || key === 'wellbeing' || key === 'unrest' || key === 'survived') return `${Math.round(v * 100)}%`;
  if (key === 'military' && v >= 1000) return `${(v / 1000).toFixed(1).replace('.', ',')}k`;
  return v.toFixed(Math.min(2, info.digits)).replace('.', ',');
}

export function societyBatchCsv(summary: BatchSummary, species: SpeciesConfig[]): string {
  const keys = SOCIETY_METRIC_KEYS;
  const header = ['run', 'society', 'system', ...keys.map((k) => `final_${k}`), ...keys.map((k) => `avg_${k}`), 'dominated_at', 'dominant'].join(',');
  const rows: string[] = [];
  const csvCell = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  for (const o of summary.outcomes) {
    for (const sp of species) {
      const fin = o.societyFinal?.[sp.id];
      const avg = o.societyRunAvg?.[sp.id];
      if (!fin) continue;
      const finalVals = keys.map((k) => {
        if (k === 'survived') return !fin.gone && fin.population > 0 && !fin.overlord ? 1 : 0;
        return (fin as unknown as Record<string, number>)[k] ?? 0;
      });
      rows.push(
        [
          o.runIndex + 1,
          csvCell(sp.name),
          csvCell(sp.system?.name ?? ''),
          ...finalVals.map((v) => Number(v.toFixed(4))),
          ...keys.map((k) => Number((avg?.[k] ?? 0).toFixed(4))),
          o.dominatedAt ?? '',
          o.dominantSpeciesId ?? '',
        ].join(','),
      );
    }
  }
  return [header, ...rows].join('\n');
}

/**
 * Resumo em frases: quem foi melhor em cada indicador (média no fim), com o desvio e em quantos
 * mundos liderou. Serve para relatório e para o vídeo.
 */
export function societyBatchHighlights(summary: BatchSummary, species: SpeciesConfig[], keys = SOCIETY_TABLE_KEYS): string[] {
  const st = summary.societyStats;
  if (!st) return [];
  const out: string[] = [];
  for (const k of keys) {
    const info = SOCIETY_METRIC_INFO[k];
    const ranked = species
      .filter((sp) => st[sp.id]?.[k])
      .map((sp) => ({ sp, s: st[sp.id][k]! }))
      .sort((a, b) => (info.higherIsBetter ? b.s.mean - a.s.mean : a.s.mean - b.s.mean));
    if (ranked.length === 0) continue;
    const top = ranked[0];
    const rest = ranked
      .slice(1)
      .map((r) => `${r.sp.name} ${fmtSociety(k, r.s.mean)}`)
      .join(', ');
    out.push(
      `${info.label}: ${top.sp.name} ${fmtSociety(k, top.s.mean)} ± ${fmtSociety(k, top.s.sd)} (melhor em ${top.s.best}/${summary.completedRuns} mundos)${rest ? `; ${rest}` : ''}`,
    );
  }
  return out;
}
