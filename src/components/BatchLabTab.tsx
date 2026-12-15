import React, { useRef, useState } from 'react';
import { Download, FlaskConical, Square } from 'lucide-react';
import { mainMetric } from '../engine/metrics';
import { SOCIETY_METRIC_INFO, runBatchMonteCarlo } from '../engine/simulator';
import { SOCIETY_TABLE_KEYS, fmtSociety, societyBatchCsv } from '../engine/societyReport';
import type { BatchSummary, SimulationRules, SpeciesConfig } from '../engine/types';
import './batch.css';

const SHORT_LABEL: Partial<Record<string, string>> = {
  gdpPerCapita: 'Produção/pessoa',
  gini: 'Gini',
  unrest: 'Descontent.',
  military: 'Militar',
  famines: 'Anos de fome',
  survived: 'Independente',
};

const pct = (v: number) => `${Math.round(v * 100)}%`;
const dec = (v: number, digits = 1) => v.toFixed(digits).replace('.', ',');

/** "Ciclo" → "ciclos", "Sessão" → "sessões". */
function plural(word: string): string {
  const w = word.toLowerCase();
  if (w.endsWith('ão')) return `${w.slice(0, -2)}ões`;
  if (/[rsz]$/.test(w)) return `${w}es`;
  return `${w}s`;
}

const StatCard: React.FC<{ label: string; value: string; note?: string }> = ({ label, value, note }) => (
  <div className="batch-card">
    <span className="batch-card-label">{label}</span>
    <span className="batch-card-value">{value}</span>
    {note && <span className="batch-card-note" title={note}>{note}</span>}
  </div>
);

/** Barra empilhada 0–100% com legenda; o resto (até 100%) vira a faixa "vazia". */
const StackedShare: React.FC<{
  title: string;
  species: SpeciesConfig[];
  shares: Record<string, number>;
  restLabel?: string;
}> = ({ title, species, shares, restLabel }) => {
  const total = species.reduce((a, sp) => a + (shares[sp.id] || 0), 0);
  const rest = Math.max(0, 1 - total);
  return (
    <div className="batch-section">
      <span className="batch-section-title">{title}</span>
      <div className="batch-stack" role="img" aria-label={title}>
        {species.map((sp) =>
          (shares[sp.id] || 0) > 0 ? (
            <span
              key={sp.id}
              className="batch-stack-seg"
              style={{ width: `${(shares[sp.id] || 0) * 100}%`, backgroundColor: sp.color }}
              title={`${sp.name}: ${pct(shares[sp.id] || 0)}`}
            />
          ) : null,
        )}
        {restLabel && rest > 0.005 && (
          <span className="batch-stack-seg is-empty" style={{ width: `${rest * 100}%` }} title={`${restLabel}: ${pct(rest)}`} />
        )}
      </div>
      <div className="batch-legend">
        {species.map((sp) => (
          <span key={sp.id}>
            <span className="legend-dot" style={{ backgroundColor: sp.color }} /> {sp.name} <strong>{pct(shares[sp.id] || 0)}</strong>
          </span>
        ))}
        {restLabel && rest > 0.005 && (
          <span>
            {restLabel} <strong>{pct(rest)}</strong>
          </span>
        )}
      </div>
    </div>
  );
};

/** Histograma SVG pequeno: contagem de mundos por faixa de valor (0..max). */
const Histogram: React.FC<{
  title: string;
  values: number[];
  max: number;
  unitLabel: string;
  integerBins?: boolean;
  foot?: string;
}> = ({ title, values, max, unitLabel, integerBins, foot }) => {
  const top = Math.max(1, max);
  const binCount = integerBins ? Math.min(top + 1, 16) : 12;
  const binWidth = integerBins ? Math.ceil((top + 1) / binCount) : top / binCount;
  const bins = new Array(binCount).fill(0) as number[];
  for (const v of values) {
    const idx = Math.min(binCount - 1, Math.max(0, Math.floor(v / binWidth)));
    bins[idx]++;
  }
  const peak = Math.max(1, ...bins);
  const W = 300;
  const H = 74;
  const padB = 14;
  const plotH = H - padB - 10;
  const bw = W / binCount;
  const binLabel = (i: number) => {
    const lo = Math.round(i * binWidth);
    const hi = integerBins ? lo + binWidth - 1 : Math.round((i + 1) * binWidth);
    return lo === hi ? `${lo}` : `${lo}–${hi}`;
  };
  return (
    <div className="batch-section batch-hist">
      <span className="batch-section-title">{title}</span>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
        {bins.map((n, i) => {
          const h = (n / peak) * plotH;
          return n > 0 ? (
            <rect
              key={i}
              className="batch-hist-bar"
              x={i * bw + 1}
              y={H - padB - h}
              width={Math.max(1, bw - 2)}
              height={h}
              rx={2}
            >
              <title>{`${binLabel(i)} ${unitLabel}: ${n} mundo${n === 1 ? '' : 's'}`}</title>
            </rect>
          ) : null;
        })}
        {bins.map((n, i) =>
          n > 0 ? (
            <text key={`n${i}`} className="batch-hist-tick" x={i * bw + bw / 2} y={H - padB - (n / peak) * plotH - 2} textAnchor="middle">
              {n}
            </text>
          ) : null,
        )}
        <line className="batch-hist-axis" x1={0} x2={W} y1={H - padB + 0.5} y2={H - padB + 0.5} />
        <text className="batch-hist-tick" x={0} y={H - 2}>
          0
        </text>
        <text className="batch-hist-tick" x={W} y={H - 2} textAnchor="end">
          {integerBins ? Math.round(binWidth * binCount - 1) : Math.round(top)} {unitLabel}
        </text>
      </svg>
      {foot && (
        <div className="batch-hist-foot">
          <span>{foot}</span>
        </div>
      )}
    </div>
  );
};

interface BatchLabTabProps {
  rules: SimulationRules;
  species: SpeciesConfig[];
}

export const BatchLabTab: React.FC<BatchLabTabProps> = ({ rules, species }) => {
  const [totalRuns, setTotalRuns] = useState(200);
  const [gensPerRun, setGensPerRun] = useState(rules.scenario === 'societies' ? 150 : 65);
  const [running, setRunning] = useState(false);
  const [summary, setSummary] = useState<BatchSummary | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const activeSpecies = species.filter((s) => s.enabled && s.initialCount > 0);

  const handleStart = async () => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setRunning(true);
    setSummary(null);

    try {
      const res = await runBatchMonteCarlo(
        rules,
        species,
        totalRuns,
        gensPerRun,
        (partial) => setSummary(partial),
        ctrl.signal,
      );
      setSummary(res);
    } finally {
      setRunning(false);
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
    setRunning(false);
  };

  const downloadFile = (filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportJson = () => {
    if (!summary) return;
    downloadFile(
      `colonia-zero-lote-${summary.completedRuns}x.json`,
      JSON.stringify({ rules, species: activeSpecies, summary }, null, 2),
      'application/json',
    );
  };

  const handleExportCsv = () => {
    if (!summary) return;
    if (rules.scenario === 'societies') {
      downloadFile(`colonia-zero-sociedades-${summary.completedRuns}x.csv`, societyBatchCsv(summary, activeSpecies), 'text/csv');
      return;
    }
    const spIds = activeSpecies.map((s) => s.id);
    const metricKey = mainMetric(rules.scenario).key;
    const metricCol = metricKey === 'territoryBySpecies' ? 'territory' : metricKey === 'wealthBySpecies' ? 'wealth' : 'metric';
    const header = [
      'run',
      'winner',
      'final_alive',
      'final_gini',
      ...spIds.map((id) => `count_${id}`),
      'end_generation',
      'dominated_at',
      'dominant',
      'elections',
      'coups',
      'policies',
      'conversions',
      'final_conviction',
      'final_top10',
      ...(metricCol === 'metric' ? [] : spIds.map((id) => `${metricCol}_${id}`)),
      ...(metricCol === 'wealth' ? [] : spIds.map((id) => `wealth_${id}`)),
      ...spIds.map((id) => `terms_${id}`),
    ].join(',');
    const rows = summary.outcomes.map((o) =>
      [
        o.runIndex + 1,
        o.winnerName,
        o.finalAlive,
        o.finalGini.toFixed(3),
        ...spIds.map((id) => o.finalCounts[id] || 0),
        o.endGeneration,
        o.dominatedAt ?? '',
        o.dominantSpeciesId ?? '',
        o.eventCounts.election,
        o.eventCounts.coup,
        o.eventCounts.policy,
        o.totalConversions,
        o.finalAvgConviction.toFixed(3),
        o.finalTop10Share.toFixed(3),
        ...(metricCol === 'metric' ? [] : spIds.map((id) => Math.round(o.finalMetricBySpecies[id] || 0))),
        ...(metricCol === 'wealth' ? [] : spIds.map((id) => Math.round(o.finalWealthBySpecies[id] || 0))),
        ...spIds.map((id) => o.leaderTerms[id] || 0),
      ].join(','),
    );
    downloadFile(
      `colonia-zero-lote-${summary.completedRuns}x.csv`,
      [header, ...rows].join('\n'),
      'text/csv',
    );
  };

  const scenario = rules.scenario;
  const vocab = rules.vocab;
  const timePlural = plural(vocab.timeLabel);
  const metric = mainMetric(scenario);

  const renderScenarioCards = (s: BatchSummary) => {
    const done = s.outcomes.length;
    if (done === 0) return null;
    const maxEnd = Math.max(1, ...s.outcomes.map((o) => o.endGeneration));
    const dominated = s.outcomes.filter((o) => o.dominatedAt != null).map((o) => o.dominatedAt as number);
    const topDominator = activeSpecies
      .map((sp) => ({ sp, n: s.dominationsBySpecies[sp.id] || 0 }))
      .sort((a, b) => b.n - a.n)[0];
    const medianText = s.medianDominatedAt != null ? `${Math.round(s.medianDominatedAt)}` : '—';
    const neverText = (word: string) => {
      const never = done - dominated.length;
      return never > 0 ? `${never} mundo${never === 1 ? '' : 's'} sem ${word} em ${maxEnd} ${timePlural}` : `todos chegaram ao ${word}`;
    };

    switch (scenario) {
      case 'territory':
        return (
          <>
            <div className="batch-cards">
              <StatCard label="Mundos com domínio total" value={pct(s.dominationRate)} note={`${dominated.length} de ${done}`} />
              <StatCard label={`Mediana até o domínio`} value={medianText} note={timePlural} />
              <StatCard
                label={`${vocab.groupLabel} que mais domina`}
                value={topDominator && topDominator.n > 0 ? topDominator.sp.name : '—'}
                note={topDominator && topDominator.n > 0 ? `${topDominator.n} domínio${topDominator.n === 1 ? '' : 's'}` : 'ninguém dominou'}
              />
            </div>
            {dominated.length > 0 && (
              <Histogram
                title={`Quando o domínio acontece (${plural(vocab.timeLabel)})`}
                values={dominated}
                max={maxEnd}
                unitLabel={timePlural}
                foot={neverText('domínio')}
              />
            )}
            <StackedShare title={`Fatia média dos ${metric.label.toLowerCase()} no fim`} species={activeSpecies} shares={s.avgMetricShareBySpecies} />
          </>
        );
      case 'debate':
        return (
          <>
            <div className="batch-cards">
              <StatCard label="Mundos com consenso" value={pct(s.dominationRate)} note={`${dominated.length} de ${done}`} />
              <StatCard label="Mediana até o consenso" value={medianText} note={timePlural} />
              <StatCard label="Conversões por mundo" value={dec(s.avgConversions)} note="mudanças de bancada" />
              <StatCard label="Convicção final" value={pct(s.avgFinalConviction)} note="quanto maior, mais polarizado" />
            </div>
            {dominated.length > 0 && (
              <Histogram
                title={`Quando o consenso acontece (${plural(vocab.timeLabel)})`}
                values={dominated}
                max={maxEnd}
                unitLabel={timePlural}
                foot={neverText('consenso')}
              />
            )}
            <StackedShare title="Fatia média de adeptos no fim" species={activeSpecies} shares={s.avgMetricShareBySpecies} />
          </>
        );
      case 'politics': {
        const coups = s.outcomes.map((o) => o.eventCounts.coup);
        return (
          <>
            <div className="batch-cards">
              <StatCard label="Golpes por mundo" value={dec(s.coupsPerRun)} note={`${coups.filter((c) => c > 0).length} de ${done} com golpe`} />
              <StatCard label="Eleições por mundo" value={dec(s.electionsPerRun)} />
              <StatCard label="Gini médio" value={dec(s.avgGini, 2)} note="0 = igual, 1 = um tem tudo" />
              <StatCard label="Top 10% da riqueza" value={pct(s.avgTop10Share)} />
            </div>
            <StackedShare
              title={`Tempo no poder por ${vocab.groupLabel.toLowerCase()}`}
              species={activeSpecies}
              shares={s.powerShareBySpecies}
              restLabel="Sem governo"
            />
            <StackedShare title="Fatia média da riqueza no fim" species={activeSpecies} shares={s.wealthShareBySpecies} />
            {s.coupsPerRun > 0 && (
              <Histogram
                title="Golpes por mundo (distribuição)"
                values={coups}
                max={Math.max(...coups)}
                unitLabel="golpes"
                integerBins
              />
            )}
          </>
        );
      }
      case 'societies': {
        const st = s.societyStats;
        const rs = s.societyRunStats;
        if (!st) return null;
        const keyBest = (k: (typeof SOCIETY_TABLE_KEYS)[number], src: typeof st) => {
          const info = SOCIETY_METRIC_INFO[k];
          let best: string | null = null;
          let val = info.higherIsBetter ? -Infinity : Infinity;
          for (const sp of activeSpecies) {
            const v = src[sp.id]?.[k]?.mean ?? 0;
            if (info.higherIsBetter ? v > val : v < val) {
              val = v;
              best = sp.id;
            }
          }
          return best;
        };
        const table = (src: typeof st, title: string) => (
          <div className="batch-table-wrap">
            <span className="batch-section-title">{title}</span>
            <table className="compact-table society-compare">
              <thead>
                <tr>
                  <th>Indicador</th>
                  {activeSpecies.map((sp) => (
                    <th key={sp.id} className="num" title={sp.system?.name}>
                      <span className="legend-dot" style={{ backgroundColor: sp.color }} />
                      <br />
                      {sp.name.length > 11 ? `${sp.name.slice(0, 10)}.` : sp.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {SOCIETY_TABLE_KEYS.map((k) => {
                  const best = keyBest(k, src);
                  return (
                    <tr key={k}>
                      <td>{SHORT_LABEL[k] ?? SOCIETY_METRIC_INFO[k].label}</td>
                      {activeSpecies.map((sp) => {
                        const v = src[sp.id]?.[k];
                        return (
                          <td key={sp.id} className={`num ${best === sp.id ? 'society-best' : ''}`} title={v ? `desvio ${fmtSociety(k, v.sd)} · melhor em ${v.best} mundos` : ''}>
                            {v ? fmtSociety(k, v.mean) : '—'}
                            {v && v.best > 0 && activeSpecies.length <= 3 && <small> ({v.best})</small>}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        );
        return (
          <>
            <div className="batch-cards">
              <StatCard label="Mundos com domínio de um sistema" value={pct(s.dominationRate)} note={`${dominated.length} de ${done}`} />
              <StatCard label="Guerras por mundo" value={dec(s.avgEventCounts.war ?? 0)} />
              <StatCard label="Revoltas por mundo" value={dec(s.avgEventCounts.revolt ?? 0)} />
              <StatCard label="Crises de crédito por mundo" value={dec(s.avgEventCounts.crisis ?? 0)} />
            </div>
            <div className="cz-explain cz-premise">
              ⚖️ Média de {done} mundos com sementes diferentes; {activeSpecies.length <= 3 ? 'entre parênteses' : 'passando o mouse'}, em quantos mundos aquele sistema foi o melhor. Vale só para as premissas
              e parâmetros deste modelo, não é veredito sobre o mundo real.
            </div>
            {table(st, 'No fim de cada mundo')}
            {rs && table(rs, 'Média ao longo de cada mundo')}
            <StackedShare title="Fatia média do território no fim" species={activeSpecies} shares={s.avgMetricShareBySpecies} restLabel="Vale livre" />
          </>
        );
      }
      case 'economy-100':
        return (
          <>
            <div className="batch-cards">
              <StatCard label="Gini médio" value={dec(s.avgGini, 2)} note="0 = igual, 1 = um tem tudo" />
              <StatCard label="Top 10% da riqueza" value={pct(s.avgTop10Share)} />
              <StatCard label={`${plural(vocab.timeLabel)} por mundo`} value={dec(s.avgEndGeneration, 0)} />
            </div>
            <StackedShare title="Fatia média da riqueza no fim" species={activeSpecies} shares={s.wealthShareBySpecies} />
          </>
        );
      default:
        return null;
    }
  };

  return (
    <div className="tab-stack">
      <div className="section-head">
        <span className="section-hint">
          Rode até 200 mundos com as mesmas regras para ver quem vence de verdade. Vence quem tem mais{' '}
          {scenario === 'societies' ? 'produção total (pessoas × produção por pessoa)' : scenario === 'territory' ? 'territórios' : scenario === 'economy-100' || scenario === 'politics' ? 'riqueza' : scenario === 'debate' ? 'adeptos' : 'gente'} no fim. Grupos de IA usam a regra local no lote (sem custo de chamadas).
        </span>
      </div>

      <div className="rules-group">
        <div className="field-row">
          <label>
            Mundos no lote
            <select value={totalRuns} onChange={(e) => setTotalRuns(Number(e.target.value))}>
              <option value={40}>40 mundos</option>
              <option value={100}>100 mundos</option>
              <option value={200}>200 mundos</option>
            </select>
          </label>
          <label>
            {rules.vocab.timeLabel}s / mundo
            <select value={gensPerRun} onChange={(e) => setGensPerRun(Number(e.target.value))}>
              <option value={45}>45</option>
              <option value={65}>65</option>
              <option value={120}>120</option>
              <option value={150}>150</option>
              <option value={200}>200</option>
              <option value={300}>300</option>
            </select>
          </label>
        </div>

        <div className="batch-cta-row">
          {!running ? (
            <button type="button" className="btn-primary-full" onClick={handleStart}>
              <FlaskConical size={15} /> Rodar {totalRuns} mundos agora
            </button>
          ) : (
            <button type="button" className="btn-danger-full" onClick={handleStop}>
              <Square size={14} /> Interromper ({summary?.completedRuns ?? 0}/{totalRuns})
            </button>
          )}
        </div>
      </div>

      {summary && (
        <div className="batch-results">
          <div className="batch-header">
            <strong>
              Resultado ({summary.completedRuns}/{summary.totalRuns} mundos)
            </strong>
            <span>Pop. média: {summary.avgFinalAlive}</span>
          </div>

          <div className="dot-matrix" aria-label="Grade de mundos vencedores">
            {Array.from({ length: summary.totalRuns }).map((_, i) => {
              const out = summary.outcomes[i];
              return (
                <span
                  key={i}
                  className="matrix-dot"
                  style={{ backgroundColor: out ? out.winnerColor : '#e2e8f0' }}
                  title={
                    out
                      ? `Mundo #${i + 1}: ${out.winnerName} (${out.finalAlive} vivos)${
                          out.dominatedAt != null
                            ? ` · ${scenario === 'debate' ? 'consenso' : 'domínio'} em ${vocab.timeLabel.toLowerCase()} ${out.dominatedAt}`
                            : ''
                        }`
                      : 'Pendente'
                  }
                />
              );
            })}
          </div>

          {renderScenarioCards(summary)}

          <div className="batch-table-wrap">
          <table className="compact-table">
            <thead>
              <tr>
                <th>{vocab.groupLabel}</th>
                <th className="num">Venceu</th>
                {(scenario === 'territory' || scenario === 'debate') && (
                  <th className="num">{scenario === 'debate' ? 'Consenso' : 'Dominou'}</th>
                )}
                {scenario === 'politics' && <th className="num">No poder</th>}
                {metric.key !== 'counts' && <th className="num">{metric.label}</th>}
                <th className="num">{scenario === 'debate' ? 'Adeptos' : metric.key !== 'counts' ? 'Pop. média' : 'Média'}</th>
                <th className="num">{scenario === 'debate' ? 'Sumiu' : 'Extinta'}</th>
              </tr>
            </thead>
            <tbody>
              {activeSpecies.map((sp) => (
                <tr key={sp.id}>
                  <td>
                    <span className="legend-dot" style={{ backgroundColor: sp.color }} /> {sp.name}
                  </td>
                  <td className="num">
                    <strong>{summary.winsBySpecies[sp.id] || 0}</strong>
                  </td>
                  {(scenario === 'territory' || scenario === 'debate') && (
                    <td className="num">{summary.dominationsBySpecies?.[sp.id] || 0}</td>
                  )}
                  {scenario === 'politics' && <td className="num">{pct(summary.powerShareBySpecies?.[sp.id] || 0)}</td>}
                  {metric.key !== 'counts' && <td className="num">{pct(summary.avgMetricShareBySpecies?.[sp.id] || 0)}</td>}
                  <td className="num">{Math.round((summary.avgShareBySpecies[sp.id] || 0) * 100)}%</td>
                  <td className="num">{summary.extinctionCountBySpecies[sp.id] || 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>

          <div className="export-row">
            <button type="button" className="btn-secondary-sm" onClick={handleExportJson}>
              <Download size={13} /> JSON
            </button>
            <button type="button" className="btn-secondary-sm" onClick={handleExportCsv}>
              <Download size={13} /> CSV
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
