import React from 'react';
import type { ScenarioVocab } from '../engine/types';
import type { CloseupHudData } from '../scene/worldController';

interface CloseupBoardProps {
  data: CloseupHudData | null;
  visible: boolean;
  onClose: () => void;
  vocab?: ScenarioVocab;
}

export const CloseupBoard: React.FC<CloseupBoardProps> = ({ data, visible, onClose, vocab }) => {
  if (!visible || !data) return null;

  const { encounter, speciesA, speciesB, currentRoundIndex } = data;
  const rounds = encounter.rounds;
  const activeRound = rounds[Math.min(currentRoundIndex, rounds.length - 1)];

  return (
    <div className="hud-card closeup-card">
      <div className="closeup-top">
        <span className="closeup-title">
          {rounds.length} {rounds.length === 1 ? 'RODADA' : 'RODADAS'} · {(vocab?.spotLabel ?? 'Montinho').toUpperCase()} #{data.spotIndex + 1}
        </span>
        <div className="closeup-key">
          <span className="dot-mini coop" /> {vocab?.coopPast ?? 'dividiu'}
          <span className="dot-mini defect" /> {vocab?.defectPast ?? 'tomou'}
          <button type="button" className="icon-ghost-btn" onClick={onClose} title="Fechar painel">
            ×
          </button>
        </div>
      </div>

      <div className="closeup-grid">
        <div className="closeup-row">
          <span className="closeup-who">
            <span className="legend-dot" style={{ backgroundColor: speciesA.color }} />
            {speciesA.name}
          </span>
          <div className="closeup-cells">
            {rounds.map((r, i) => {
              const revealed = i <= currentRoundIndex;
              const cls = !revealed
                ? 'cell-pending'
                : r.actualA === 'cooperate'
                  ? 'cell-coop'
                  : 'cell-defect';
              return (
                <div key={i} className={`round-cell ${cls}`}>
                  {revealed && r.mistakeA && <span className="cell-tag err">erro</span>}
                  {revealed && !r.mistakeA && r.forgaveA && (
                    <span className="cell-tag forgive">perdão</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="closeup-row">
          <span className="closeup-who">
            <span className="legend-dot" style={{ backgroundColor: speciesB.color }} />
            {speciesB.name}
          </span>
          <div className="closeup-cells">
            {rounds.map((r, i) => {
              const revealed = i <= currentRoundIndex;
              const cls = !revealed
                ? 'cell-pending'
                : r.actualB === 'cooperate'
                  ? 'cell-coop'
                  : 'cell-defect';
              return (
                <div key={i} className={`round-cell ${cls}`}>
                  {revealed && r.mistakeB && <span className="cell-tag err">erro</span>}
                  {revealed && !r.mistakeB && r.forgaveB && (
                    <span className="cell-tag forgive">perdão</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {(activeRound?.thoughtA || activeRound?.thoughtB) && (
        <div className="closeup-thought">
          {activeRound.thoughtA && (
            <div>
              <strong>{speciesA.name}:</strong> "{activeRound.thoughtA}"
            </div>
          )}
          {activeRound.thoughtB && (
            <div>
              <strong>{speciesB.name}:</strong> "{activeRound.thoughtB}"
            </div>
          )}
        </div>
      )}
    </div>
  );
};
