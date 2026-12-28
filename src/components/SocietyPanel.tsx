import React, { useState } from 'react';
import { POLICY_INFO, societyScores } from '../engine/societies';
import type { GenerationSnapshot, SocietyMetrics, SpeciesConfig } from '../engine/types';

interface SocietyPanelProps {
  history: GenerationSnapshot[];
  species: SpeciesConfig[];
  collapsed: boolean;
  onToggleCollapse: () => void;
  contactYear: number;
  selectedSocietyId?: string | null;
  onSelectSociety?: (id: string) => void;
}

type LineKey = 'gdpPerCapita' | 'population' | 'wellbeing' | 'hungerRate' | 'gini' | 'tech' | 'military' | 'territory' | 'unrest';

const LINES: Array<{ key: LineKey; label: string }> = [
  { key: 'population', label: 'População' },
  { key: 'gdpPerCapita', label: 'Produção / pessoa' },
  { key: 'wellbeing', label: 'Bem-estar' },
  { key: 'hungerRate', label: 'Fome' },
  { key: 'gini', label: 'Desigualdade (Gini)' },
  { key: 'tech', label: 'Tecnologia' },
  { key: 'military', label: 'Poder militar' },
  { key: 'territory', label: 'Território' },
  { key: 'unrest', label: 'Descontentamento' },
];

/** Garante legibilidade da cor da sociedade sobre superfície grafite escura. */
function onDark(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const light = 0.3 * ((n >> 16) & 255) + 0.6 * ((n >> 8) & 255) + 0.1 * (n & 255);
  return light < 72 ? '#7ea398' : hex;
}

function statusOf(m: SocietyMetrics, names: Map<string, string>): string {
  if (m.gone || m.population === 0) return 'extinta';
  const bits: string[] = [];
  if (m.regimeFell != null) bits.push(`regime caiu no ano ${m.regimeFell}`);
  if (m.overlord) bits.push(`vassala de ${names.get(m.overlord) ?? m.overlord}`);
  if (m.atWarWith.length) bits.push(`guerra: ${m.atWarWith.map((w) => names.get(w) ?? w).join(', ')}`);
  if (m.allies.length) bits.push(`aliados: ${m.allies.map((w) => names.get(w) ?? w).join(', ')}`);
  if (!bits.length) bits.push(POLICY_INFO[m.policy]?.label ?? m.policy);
  return bits.join(' · ');
}

/** Placar limpo e escaneável do cenário Sociedades; clicar numa sociedade foca a câmera nela. */
export const SocietyPanel: React.FC<SocietyPanelProps> = ({
  history,
  species,
  collapsed,
  onToggleCollapse,
  contactYear,
  selectedSocietyId,
  onSelectSociety,
}) => {
  const [line, setLine] = useState<LineKey>('population');
  const [details, setDetails] = useState(false);
  const latest = history[history.length - 1];
  const socs = latest?.societies ?? {};
  const names = new Map(species.map((s) => [s.id, s.name]));
  const visible = species.filter((s) => socs[s.id]);

  const width = 296;
  const height = 92;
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

  const scores = societyScores(socs);
  const ranked = [...visible].sort((a, b) => scores[b.id] - scores[a.id] || (socs[b.id]?.population ?? 0) - (socs[a.id]?.population ?? 0));

  const chip = (m: SocietyMetrics): { text: string; tone: string } => {
    if (m.gone || m.population === 0) return { text: 'extinta', tone: 'gone' };
    if (m.atWarWith.length) return { text: 'em guerra', tone: 'war' };
    if (m.regimeFell != null) return { text: `regime caiu`, tone: 'vassal' };
    if (m.hungerRate > 0.12) return { text: `${Math.round(m.hungerRate * 100)}% fome`, tone: 'hunger' };
    if (m.overlord) return { text: `vassala`, tone: 'vassal' };
    if (m.allies.length) return { text: 'aliada', tone: 'ally' };
    return { text: 'em paz', tone: 'peace' };
  };

  return (
    <div className="hud-card chart-card society-panel">
      <div className="society-head">
        <strong title="Pontuação combinada: população, terra, produção/pessoa e bem-estar.">Sociedades</strong>
        {contactYear > 0 && lastGen < contactYear && <span className="society-isolated">contato ano {contactYear}</span>}
        <button type="button" className="icon-ghost-btn" onClick={onToggleCollapse} title={collapsed ? 'Expandir' : 'Minimizar'}>
          {collapsed ? '▾' : '▴'}
        </button>
      </div>

      <ul className="society-score">
        {ranked.map((sp) => {
          const m = socs[sp.id];
          const c = chip(m);
          const color = onDark(sp.color);
          const isSel = selectedSocietyId === sp.id;
          return (
            <li
              key={sp.id}
              className={`${c.tone === 'gone' ? 'is-gone' : ''} ${isSel ? 'is-selected' : ''}`}
              style={{ ['--soc' as string]: color }}
              onClick={() => onSelectSociety?.(sp.id)}
              title="Clique para focar na capital desta sociedade"
            >
              <span className="society-name">{sp.name}</span>
              <strong>{Math.round(scores[sp.id])}</strong>
              <span className="society-bar">
                <i style={{ width: `${scores[sp.id]}%` }} />
              </span>
              {!collapsed && (
                <span className="society-sub">
                  <em className={`tone-${c.tone}`}>{c.text}</em>
                  <small>
                    {m.population} hab · {m.territory} ter · ×{m.tech.toFixed(1).replace('.', ',')}
                  </small>
                </span>
              )}
            </li>
          );
        })}
      </ul>

      {!collapsed && (
        <button type="button" className="society-more" onClick={() => setDetails((d) => !d)}>
          {details ? 'Ocultar gráficos' : 'Gráficos e indicadores'}
        </button>
      )}

      {!collapsed && details && (
        <div className="society-details">
          <div className="society-metric-select">
            <select aria-label="Indicador do gráfico" value={line} onChange={(e) => setLine(e.target.value as LineKey)}>
              {LINES.map((l) => (
                <option key={l.key} value={l.key}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>
          <div className="chart-svg-wrap">
            <svg viewBox={`0 0 ${width} ${height}`} className="chart-svg" preserveAspectRatio="none">
              <rect x="0" y="0" width={width} height={height} rx="8" fill="rgba(7, 13, 20, 0.72)" />
              {[0.33, 0.66].map((f) => (
                <line key={f} x1={0} y1={height * f} x2={width} y2={height * f} stroke="rgba(241,236,226,0.08)" strokeDasharray="3 3" />
              ))}
              {contactX !== null && <line x1={contactX} y1={0} x2={contactX} y2={height} stroke="#e6a63d" strokeDasharray="4 3" strokeWidth="1.3" />}
              {samples.length >= 2 &&
                visible.map((sp) => (
                  <path
                    key={sp.id}
                    d={`M ${samples.map((s, i) => `${x(i).toFixed(1)},${y(valueOf(s, sp.id)).toFixed(1)}`).join(' L ')}`}
                    fill="none"
                    stroke={onDark(sp.color)}
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                  />
                ))}
            </svg>
            {samples.length < 2 && <div className="chart-placeholder">Inicie a simulação para acompanhar a curva</div>}
          </div>
          <table className="society-table">
            <thead>
              <tr>
                <th />
                <th>Pop</th>
                <th>PIB</th>
                <th>Fome</th>
                <th>Gini</th>
                <th>Tec</th>
                <th>Ter</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((sp) => {
                const m = socs[sp.id];
                return (
                  <React.Fragment key={sp.id}>
                    <tr className={m.gone || m.population === 0 ? 'is-gone' : ''}>
                      <td>
                        <span className="legend-dot" style={{ backgroundColor: onDark(sp.color) }} />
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
        </div>
      )}
    </div>
  );
};
