import React, { useState } from 'react';
import { POLICY_INFO, societyScores } from '../engine/societies';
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

/** Cor do grupo legível sobre o painel escuro (o preto anarquista sumiria). */
function onDark(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const light = 0.3 * ((n >> 16) & 255) + 0.6 * ((n >> 8) & 255) + 0.1 * (n & 255);
  return light < 60 ? '#a3a9bd' : hex;
}

function statusOf(m: SocietyMetrics, names: Map<string, string>): string {
  if (m.gone || m.population === 0) return 'extinta / anexada';
  const bits: string[] = [];
  if (m.regimeFell != null) bits.push(`regime caiu no ano ${m.regimeFell}`);
  if (m.overlord) bits.push(`vassala de ${names.get(m.overlord) ?? m.overlord}`);
  if (m.atWarWith.length) bits.push(`⚔️ ${m.atWarWith.map((w) => names.get(w) ?? w).join(', ')}`);
  if (m.allies.length) bits.push(`🤝 ${m.allies.map((w) => names.get(w) ?? w).join(', ')}`);
  if (!bits.length) bits.push(POLICY_INFO[m.policy]?.label ?? m.policy);
  return bits.join(' · ');
}

/** Painel do cenário "Sociedades": evolução de um indicador por sociedade e o quadro do ano. */
export const SocietyPanel: React.FC<SocietyPanelProps> = ({ history, species, collapsed, onToggleCollapse, contactYear }) => {
  const [line, setLine] = useState<LineKey>('population');
  const [details, setDetails] = useState(false);
  const latest = history[history.length - 1];
  const socs = latest?.societies ?? {};
  const names = new Map(species.map((s) => [s.id, s.name]));
  const visible = species.filter((s) => socs[s.id]);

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

  // Placar geral: população, terra, produção por pessoa e bem-estar, 25 pontos cada
  const scores = societyScores(socs);
  const ranked = [...visible].sort((a, b) => scores[b.id] - scores[a.id] || (socs[b.id]?.population ?? 0) - (socs[a.id]?.population ?? 0));
  const chip = (m: SocietyMetrics): { text: string; tone: string } => {
    if (m.gone || m.population === 0) return { text: 'sumiu do mapa', tone: 'gone' };
    if (m.atWarWith.length) return { text: 'em guerra', tone: 'war' };
    if (m.regimeFell != null) return { text: `regime caiu no ano ${m.regimeFell}`, tone: 'vassal' };
    if (m.hungerRate > 0.12) return { text: `${Math.round(m.hungerRate * 100)}% com fome`, tone: 'hunger' };
    if (m.overlord) return { text: `paga tributo a ${names.get(m.overlord) ?? m.overlord}`, tone: 'vassal' };
    if (m.allies.length) return { text: 'tem aliados', tone: 'ally' };
    return { text: 'em paz', tone: 'peace' };
  };

  return (
    <div className="hud-card chart-card society-panel">
      <div className="society-head">
        <strong title="Quatro notas de 25 pontos: população, terra, produção por pessoa e bem-estar. O líder de cada uma leva 25; os outros, em proporção. Regime que cai fica com zero.">Placar geral</strong>
        {contactYear > 0 && lastGen < contactYear && <span className="society-isolated">isoladas até o ano {contactYear}</span>}
        <button type="button" className="icon-ghost-btn" onClick={onToggleCollapse} title={collapsed ? 'Expandir' : 'Minimizar'}>
          {collapsed ? '▾' : '▴'}
        </button>
      </div>
      <ul className="society-score">
        {ranked.map((sp) => {
          const m = socs[sp.id];
          const c = chip(m);
          return (
            <li key={sp.id} className={c.tone === 'gone' ? 'is-gone' : ''} style={{ ['--soc' as string]: onDark(sp.color) }}>
              <span className="society-name">{sp.name}</span>
              <strong>{Math.round(scores[sp.id])}</strong>
              <span className="society-bar">
                <i style={{ width: `${scores[sp.id]}%` }} />
              </span>
              {!collapsed && (
                <span className="society-sub">
                  <em className={`tone-${c.tone}`}>{c.text}</em>
                  <small>
                    {m.population} pessoas · {m.territory} terras · vida {Math.round(m.wellbeing * 100)}%
                  </small>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {!collapsed && (
        <button type="button" className="society-more" onClick={() => setDetails((d) => !d)}>
          {details ? 'Esconder dados' : 'Ver gráfico e dados'}
        </button>
      )}
      {!collapsed && details && (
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
          <div className="society-premise">Vale só para as regras deste modelo.</div>
        </>
      )}
    </div>
  );
};
