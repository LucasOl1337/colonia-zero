import React from 'react';
import { mainMetric, scenarioIndicators } from '../engine/metrics';
import type { GenerationSnapshot, ScenarioId, SpeciesConfig } from '../engine/types';

interface PopulationChartProps {
  history: GenerationSnapshot[];
  species: SpeciesConfig[];
  scenario: ScenarioId;
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export const PopulationChart: React.FC<PopulationChartProps> = ({
  history,
  species,
  scenario,
  collapsed,
  onToggleCollapse,
}) => {
  const latest = history[history.length - 1];
  const metric = mainMetric(scenario);
  const valueOf = (snap: GenerationSnapshot, id: string) => snap[metric.key]?.[id] || 0;
  const visibleSpecies = species.filter(
    (s) => s.enabled || (latest && ((latest.counts[s.id] || 0) > 0 || valueOf(latest, s.id) > 0)),
  );

  const width = 312;
  const height = 104;

  // Downsample if history is huge for silky 60fps SVG rendering
  const step = history.length > 240 ? Math.ceil(history.length / 240) : 1;
  const samples: GenerationSnapshot[] = [];
  for (let i = 0; i < history.length; i += step) {
    samples.push(history[i]);
  }
  if (history.length > 0 && samples[samples.length - 1] !== history[history.length - 1]) {
    samples.push(history[history.length - 1]);
  }

  const maxTotal = Math.max(
    10,
    ...samples.map((s) => visibleSpecies.reduce((acc, sp) => acc + valueOf(s, sp.id), 0)),
  );

  const xFor = (idx: number) =>
    samples.length <= 1 ? width : (idx / (samples.length - 1)) * width;

  // Build stacked area polygons
  const stackedAreas: Array<{ id: string; color: string; path: string }> = [];
  if (samples.length >= 2) {
    const runningBottom = new Array<number>(samples.length).fill(0);
    for (const sp of visibleSpecies) {
      const topPoints: Array<[number, number]> = [];
      const bottomPoints: Array<[number, number]> = [];
      for (let i = 0; i < samples.length; i++) {
        const val = valueOf(samples[i], sp.id);
        const b0 = runningBottom[i];
        const b1 = b0 + val;
        runningBottom[i] = b1;

        const x = xFor(i);
        const yTop = height - (b1 / maxTotal) * (height - 6) - 2;
        const yBot = height - (b0 / maxTotal) * (height - 6) - 2;
        topPoints.push([x, yTop]);
        bottomPoints.push([x, yBot]);
      }

      const d =
        `M ${topPoints.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' L ')} ` +
        `L ${bottomPoints
          .reverse()
          .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
          .join(' L ')} Z`;
      stackedAreas.push({ id: sp.id, color: sp.color, path: d });
    }
  }

  // Linha secundária 0–1: Gini (economia), aprovação (política), convicção (debate)
  const lineOf = (s: GenerationSnapshot): number | null =>
    scenario === 'economy-100'
      ? s.gini
      : scenario === 'politics'
        ? (s.government?.approval ?? null)
        : scenario === 'debate'
          ? s.avgConviction
          : null;
  const lineLabel = scenario === 'economy-100' ? 'Gini' : scenario === 'politics' ? 'aprovação' : scenario === 'debate' ? 'convicção' : '';
  const giniPath =
    lineLabel && samples.length >= 2
      ? `M ${samples
          .map((s, i) => `${xFor(i).toFixed(1)},${(height - (lineOf(s) ?? 0) * (height - 12) - 4).toFixed(1)}`)
          .join(' L ')}`
      : '';
  const indicators = scenarioIndicators(latest, scenario);

  return (
    <div className="hud-card chart-card">
      <div className="chart-header">
        <div className="chart-legend">
          {visibleSpecies.map((sp) => {
            const val = latest ? metric.format(valueOf(latest, sp.id)) : '0';
            return (
              <span key={sp.id} className="legend-pill">
                <span className="legend-dot" style={{ backgroundColor: sp.color }} />
                <span className="legend-name">{sp.name}</span>
                <strong className="legend-val">{val}</strong>
              </span>
            );
          })}
        </div>
        <button
          type="button"
          className="icon-ghost-btn"
          onClick={onToggleCollapse}
          title={collapsed ? 'Expandir gráfico' : 'Minimizar gráfico'}
        >
          {collapsed ? '▾' : '▴'}
        </button>
      </div>

      {!collapsed && (
        <>
          <div className="chart-svg-wrap">
            <svg viewBox={`0 0 ${width} ${height}`} className="chart-svg" preserveAspectRatio="none">
              <rect x="0" y="0" width={width} height={height} rx="8" fill="rgba(7, 13, 20, 0.72)" />
              {[0.25, 0.5, 0.75].map((frac) => (
                <line
                  key={frac}
                  x1="0"
                  y1={height * frac}
                  x2={width}
                  y2={height * frac}
                  stroke="rgba(241, 236, 226, 0.08)"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
              ))}
              {stackedAreas.map((area) => (
                <path key={area.id} d={area.path} fill={area.color} fillOpacity={0.86} />
              ))}
              {giniPath && (
                <path
                  d={giniPath}
                  fill="none"
                  stroke="#f4efe5"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                />
              )}
            </svg>
            {samples.length < 2 && (
              <div className="chart-placeholder">Dê Play para acompanhar a evolução</div>
            )}
          </div>

          <div className="chart-footer-metrics">
            <span className="chart-metric-name">
              {metric.label}
              {lineLabel ? ` · linha: ${lineLabel}` : ''}
            </span>
            {indicators.map((it) => (
              <span key={it.label}>
                {it.label}: <strong>{it.value}</strong>
              </span>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
