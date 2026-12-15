import React, { useState } from 'react';
import { POLICY_INFO } from '../engine/societies';
import type { GenerationSnapshot, SocietyMetrics, SpeciesConfig } from '../engine/types';

interface SocietyPanelProps {
  history: GenerationSnapshot[];
  species: SpeciesConfig[];
  collapsed: boolean;
  onToggleCollapse: () => void;
  contactYear: number;
}

type LineKey = 'gdpPerCapita' | 'population' | 'wellbeing' | 'hungerRate' | 'gini' | 'tech' | 'military' | 'territory' | 'unrest';

const LINES: Array<{ key: LineKey; label: string; fmt: (v: number) => string }> = [
  { key: 'gdpPerCapita', label: 'Produção/pessoa', fmt: (v) => v.toFixed(1).replace('.', ',') },
  { key: 'population', label: 'População', fmt: (v) => String(Math.round(v)) },
  { key: 'wellbeing', label: 'Bem-estar', fmt: (v) => `${Math.round(v * 100)}%` },
  { key: 'hungerRate', label: 'Fome', fmt: (v) => `${Math.round(v * 100)}%` },
  { key: 'gini', label: 'Gini', fmt: (v) => v.toFixed(2).replace('.', ',') },
  { key: 'tech', label: 'Tecnologia', fmt: (v) => `×${v.toFixed(1).replace('.', ',')}` },
  { key: 'military', label: 'Poder militar', fmt: (v) => (v >= 1000 ? `${(v / 1000).toFixed(1).replace('.', ',')}k` : String(Math.round(v))) },
  { key: 'territory', label: 'Território', fmt: (v) => String(Math.round(v)) },
  { key: 'unrest', label: 'Descontentamento', fmt: (v) => `${Math.round(v * 100)}%` },
];

function statusOf(m: SocietyMetrics, names: Map<string, string>): string {
  if (m.gone || m.population === 0) return 'extinta / anexada';
  const bits: string[] = [];
  if (m.overlord) bits.push(`vassala de ${names.get(m.overlord) ?? m.overlord}`);
  if (m.atWarWith.length) bits.push(`⚔️ ${m.atWarWith.map((w) => names.get(w) ?? w).join(', ')}`);
  if (m.allies.length) bits.push(`🤝 ${m.allies.map((w) => names.get(w) ?? w).join(', ')}`);
  if (!bits.length) bits.push(POLICY_INFO[m.policy]?.label ?? m.policy);
  return bits.join(' · ');
}

/** Painel do cenário "Sociedades": evolução de um indicador por sociedade e o quadro do ano. */
export const SocietyPanel: React.FC<SocietyPanelProps> = ({ history, species, collapsed, onToggleCollapse, contactYear }) => {
  const [line, setLine] = useState<LineKey>('gdpPerCapita');
  const latest = history[history.length - 1];
  const socs = latest?.societies ?? {};
  const names = new Map(species.map((s) => [s.id, s.name]));
  const visible = species.filter((s) => socs[s.id]);
  const info = LINES.find((l) => l.key === line)!;

  const width = 312;
  const height = 96;
  const step = history.length > 240 ? Math.ceil(history.length / 240) : 1;
  const samples: GenerationSnapshot[] = [];
  for (let i = 0; i < history.length; i += step) samples.push(history[i]);
  if (history.length && samples[samples.length - 1] !== history[history.length - 1]) samples.push(history[history.length - 1]);
  const valueOf = (s: GenerationSnapshot, id: string) => s.societies?.[id]?.[line] ?? 0;
  let max = 0;
  for (const s of samples) for (const sp of visible) max = Math.max(max, valueOf(s, sp.id));
  if (line === 'wellbeing' || line === 'hungerRate' || line === 'gini' || line === 'unrest') max = Math.max(max, 0.5);
  max = max > 0 ? max * 1.08 : 1;
  const x = (i: number) => (samples.length <= 1 ? width : (i / (samples.length - 1)) * width);
  const y = (v: number) => height - 4 - (v / max) * (height - 10);
  const firstGen = samples[0]?.generation ?? 0;
  const lastGen = samples[samples.length - 1]?.generation ?? 0;
  const contactX = contactYear > 0 && lastGen > firstGen && contactYear <= lastGen ? ((contactYear - firstGen) / (lastGen - firstGen)) * width : null;

  return (
    <div className="hud-card chart-card society-panel">
      <div className="chart-header">
        <div className="chart-legend">
          {visible.map((sp) => (
            <span key={sp.id} className="legend-pill">
              <span className="legend-dot" style={{ backgroundColor: sp.color }} />
              <span className="legend-name">{sp.name}</span>
              <strong className="legend-val">{info.fmt(socs[sp.id]?.[line] ?? 0)}</strong>
            </span>
          ))}
        </div>
        <button type="button" className="icon-ghost-btn" onClick={onToggleCollapse} title={collapsed ? 'Expandir' : 'Minimizar'}>
          {collapsed ? '▾' : '▴'}
        </button>
      </div>
      {!collapsed && (
        <>
          <div className="society-metric-row">
            {LINES.map((l) => (
              <button key={l.key} type="button" className={`mini-chip ${l.key === line ? 'cz-chip-on' : ''}`} onClick={() => setLine(l.key)}>
                {l.label}
              </button>
            ))}
          </div>
          <div className="chart-svg-wrap">
            <svg viewBox={`0 0 ${width} ${height}`} className="chart-svg" preserveAspectRatio="none">
              <rect x="0" y="0" width={width} height={height} rx="8" fill="#f1f5f9" />
              {contactX !== null && <line x1={contactX} y1={0} x2={contactX} y2={height} stroke="#0d9488" strokeDasharray="4 3" strokeWidth="1.4" />}
              {samples.length >= 2 &&
                visible.map((sp) => (
                  <path
                    key={sp.id}
                    d={`M ${samples.map((s, i) => `${x(i).toFixed(1)},${y(valueOf(s, sp.id)).toFixed(1)}`).join(' L ')}`}
                    fill="none"
                    stroke={sp.color}
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                  />
                ))}
            </svg>
            {samples.length < 2 && <div className="chart-placeholder">Dê Play para ver as sociedades se desenvolverem</div>}
          </div>
          <table className="society-table">
            <thead>
              <tr>
                <th />
                <th title="Pessoas">Pop</th>
                <th title="Produção por pessoa">Prod</th>
                <th title="Fome">Fome</th>
                <th title="Desigualdade de renda">Gini</th>
                <th title="Tecnologia">Tec</th>
                <th title="Território (parcelas)">Terra</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((sp) => {
                const m = socs[sp.id];
                return (
                  <React.Fragment key={sp.id}>
                    <tr className={m.gone || m.population === 0 ? 'is-gone' : ''}>
                      <td>
                        <span className="legend-dot" style={{ backgroundColor: sp.color }} />
                      </td>
                      <td>{m.population}</td>
                      <td>{m.gdpPerCapita.toFixed(1).replace('.', ',')}</td>
                      <td>{Math.round(m.hungerRate * 100)}%</td>
                      <td>{m.gini.toFixed(2).replace('.', ',')}</td>
                      <td>{m.tech.toFixed(1).replace('.', ',')}</td>
                      <td>{m.territory}</td>
                    </tr>
                    <tr className="society-status">
                      <td />
                      <td colSpan={6}>{statusOf(m, names)}</td>
                    </tr>
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
          <div className="society-premise">⚖️ Vale só para as premissas do modelo. Parâmetros na aba Grupos.</div>
        </>
      )}
    </div>
  );
};
