import React, { useRef, useState } from 'react';
import { Download, FlaskConical, Square } from 'lucide-react';
import { runBatchMonteCarlo } from '../engine/simulator';
import type { BatchSummary, SimulationRules, SpeciesConfig } from '../engine/types';

interface BatchLabTabProps {
  rules: SimulationRules;
  species: SpeciesConfig[];
}

export const BatchLabTab: React.FC<BatchLabTabProps> = ({ rules, species }) => {
  const [totalRuns, setTotalRuns] = useState(200);
  const [gensPerRun, setGensPerRun] = useState(65);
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
    const spIds = activeSpecies.map((s) => s.id);
    const header = ['run', 'winner', 'final_alive', 'final_gini', ...spIds.map((id) => `count_${id}`)].join(',');
    const rows = summary.outcomes.map((o) =>
      [
        o.runIndex + 1,
        o.winnerName,
        o.finalAlive,
        o.finalGini.toFixed(3),
        ...spIds.map((id) => o.finalCounts[id] || 0),
      ].join(','),
    );
    downloadFile(
      `colonia-zero-lote-${summary.completedRuns}x.csv`,
      [header, ...rows].join('\n'),
      'text/csv',
    );
  };

  return (
    <div className="tab-stack">
      <div className="section-head">
        <span className="section-hint">Rode até 200 mundos em paralelo para provar estatisticamente.</span>
      </div>

      <div className="rules-group">
        <div className="field-row">
          <label>
            Mundos no lote
            <select value={totalRuns} onChange={(e) => setTotalRuns(Number(e.target.value))}>
              <option value={40}>40 mundos</option>
              <option value={100}>100 mundos</option>
              <option value={200}>200 mundos (igual vídeo)</option>
            </select>
          </label>
          <label>
            Gerações / mundo
            <select value={gensPerRun} onChange={(e) => setGensPerRun(Number(e.target.value))}>
              <option value={45}>45 gerações</option>
              <option value={65}>65 gerações</option>
              <option value={120}>120 gerações</option>
              <option value={300}>300 gerações</option>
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
                  title={out ? `Mundo #${i + 1}: ${out.winnerName} (${out.finalAlive} vivos)` : 'Pendente'}
                />
              );
            })}
          </div>

          <table className="compact-table">
            <thead>
              <tr>
                <th>Espécie</th>
                <th>Maioria</th>
                <th>Média</th>
                <th>Extinta</th>
              </tr>
            </thead>
            <tbody>
              {activeSpecies.map((sp) => (
                <tr key={sp.id}>
                  <td>
                    <span className="legend-dot" style={{ backgroundColor: sp.color }} /> {sp.name}
                  </td>
                  <td>
                    <strong>{summary.winsBySpecies[sp.id] || 0}</strong>
                  </td>
                  <td>{Math.round((summary.avgShareBySpecies[sp.id] || 0) * 100)}%</td>
                  <td>{summary.extinctionCountBySpecies[sp.id] || 0}</td>
                </tr>
              ))}
            </tbody>
          </table>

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
