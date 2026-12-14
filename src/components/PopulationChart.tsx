import React from 'react';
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
  const visibleSpecies = species.filter(
    (s) => s.enabled || (latest && (latest.counts[s.id] || 0) > 0),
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
    ...samples.map((s) =>
      scenario === 'economy-100'
        ? Object.values(s.wealthBySpecies).reduce((a, b) => a + b, 0)
        : s.totalAlive,
    ),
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
        const val =
          scenario === 'economy-100'
            ? samples[i].wealthBySpecies[sp.id] || 0
            : samples[i].counts[sp.id] || 0;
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

  // Gini sparkline for Economy mode
  const giniPath =
    scenario === 'economy-100' && samples.length >= 2
      ? `M ${samples
          .map((s, i) => `${xFor(i).toFixed(1)},${(height - s.gini * (height - 12) - 4).toFixed(1)}`)
          .join(' L ')}`
      : '';

  return (
    <div className="hud-card chart-card">
      <div className="chart-header">
        <div className="chart-legend">
          {visibleSpecies.map((sp) => {
            const val = latest
              ? scenario === 'economy-100'
                ? `R$${Math.round(latest.wealthBySpecies[sp.id] || 0)}`
                : String(latest.counts[sp.id] || 0)
              : '0';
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
              <rect x="0" y="0" width={width} height={height} rx="8" fill="#f1f5f9" />
              {[0.25, 0.5, 0.75].map((frac) => (
                <line
                  key={frac}
                  x1="0"
                  y1={height * frac}
                  x2={width}
                  y2={height * frac}
                  stroke="#e2e8f0"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
              ))}
              {stackedAreas.map((area) => (
                <path key={area.id} d={area.path} fill={area.color} fillOpacity={0.9} />
              ))}
              {giniPath && (
                <path
                  d={giniPath}
                  fill="none"
                  stroke="#0f172a"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              )}
            </svg>
            {samples.length < 2 && (
              <div className="chart-placeholder">Dê Play para acompanhar a evolução</div>
            )}
          </div>

          <div className="chart-footer-metrics">
            {scenario === 'economy-100' ? (
              <>
                <span>
                  Gini: <strong>{latest ? latest.gini.toFixed(2) : '0.00'}</strong>
                </span>
                <span>
                  Top 10% detém:{' '}
                  <strong>{latest ? `${(latest.top10Share * 100).toFixed(0)}%` : '10%'}</strong>
                </span>
                <span>
                  Mediana: <strong>R${latest ? Math.round(latest.medianWealth) : 100}</strong>
                </span>
              </>
            ) : (
              <>
                <span>
                  Vivos: <strong>{latest?.totalAlive ?? 0}</strong>
                </span>
                <span>
                  Coop: <strong>{latest?.cooperations ?? 0}</strong>
                </span>
                <span>
                  Brigas: <strong>{latest?.fights ?? 0}</strong>
                </span>
                <span>
                  Erros/Perdões:{' '}
                  <strong>
                    {latest?.mistakes ?? 0}/{latest?.forgives ?? 0}
                  </strong>
                </span>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
};
