import React from 'react';
import { HAWK_DOVE_PAYOFFS, VIDEO_PAYOFFS } from '../engine/presets';
import type { SimulationRules } from '../engine/types';

interface RulesTabProps {
  rules: SimulationRules;
  onChangeRules: (next: SimulationRules) => void;
}

export const RulesTab: React.FC<RulesTabProps> = ({ rules, onChangeRules }) => {
  const patch = (partial: Partial<SimulationRules>) => {
    onChangeRules({ ...rules, ...partial });
  };

  const patchPayoff = (partial: Partial<SimulationRules['payoffs']>) => {
    onChangeRules({
      ...rules,
      payoffs: { ...rules.payoffs, ...partial },
    });
  };

  const patchEconomy = (partial: Partial<SimulationRules['economy']>) => {
    onChangeRules({
      ...rules,
      economy: { ...rules.economy, ...partial },
    });
  };

  const isHawkDove = rules.payoffs.coopVsDefectSurvive > 0.3;

  return (
    <div className="tab-stack">
      <div className="section-head">
        <span className="section-hint">Mudanças de regras valem já na próxima geração.</span>
      </div>

      <div className="rules-group">
        <div className="group-title">Ambiente da Ilha</div>

        <label className="slider-field">
          <div className="slider-label">
            <span>Montinhos de comida</span>
            <strong>{rules.foodSpots}</strong>
          </div>
          <input
            type="range"
            min={8}
            max={70}
            value={rules.foodSpots}
            onChange={(e) => patch({ foodSpots: Number(e.target.value) })}
          />
        </label>

        <label className="slider-field">
          <div className="slider-label">
            <span>Rodadas por encontro (memória)</span>
            <strong>{rules.roundsPerEncounter}</strong>
          </div>
          <input
            type="range"
            min={1}
            max={15}
            value={rules.roundsPerEncounter}
            onChange={(e) => patch({ roundsPerEncounter: Number(e.target.value) })}
          />
        </label>

        <label className="slider-field">
          <div className="slider-label">
            <span>Taxa de erro acidental (ruído)</span>
            <strong>{Math.round(rules.errorRate * 100)}%</strong>
          </div>
          <input
            type="range"
            min={0}
            max={25}
            value={Math.round(rules.errorRate * 100)}
            onChange={(e) => patch({ errorRate: Number(e.target.value) / 100 })}
          />
        </label>

        <label className="slider-field">
          <div className="slider-label">
            <span>Mutação ao nascer filhote</span>
            <strong>{(rules.mutationRate * 100).toFixed(1)}%</strong>
          </div>
          <input
            type="range"
            min={0}
            max={80}
            value={Math.round(rules.mutationRate * 1000)}
            onChange={(e) => patch({ mutationRate: Number(e.target.value) / 1000 })}
          />
        </label>
      </div>

      {rules.scenario === 'food-dilemma' ? (
        <div className="rules-group">
          <div className="group-title-row">
            <span className="group-title">Matriz de Sobrevivência (Payoffs)</span>
            <div className="pill-switch">
              <button
                type="button"
                className={!isHawkDove ? 'active' : ''}
                onClick={() => patch({ payoffs: { ...VIDEO_PAYOFFS } })}
              >
                Vídeo (DP)
              </button>
              <button
                type="button"
                className={isHawkDove ? 'active' : ''}
                onClick={() => patch({ payoffs: { ...HAWK_DOVE_PAYOFFS } })}
              >
                Hawk-Dove
              </button>
            </div>
          </div>

          <label className="slider-field">
            <div className="slider-label">
              <span>Bonzinho explorado sobrevive</span>
              <strong>{Math.round(rules.payoffs.coopVsDefectSurvive * 100)}%</strong>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(rules.payoffs.coopVsDefectSurvive * 100)}
              onChange={(e) =>
                patchPayoff({ coopVsDefectSurvive: Number(e.target.value) / 100 })
              }
            />
          </label>

          <label className="slider-field">
            <div className="slider-label">
              <span>Briguento vs Bonzinho (chance filhote)</span>
              <strong>{Math.round(rules.payoffs.defectVsCoopReproduce * 100)}%</strong>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(rules.payoffs.defectVsCoopReproduce * 100)}
              onChange={(e) =>
                patchPayoff({ defectVsCoopReproduce: Number(e.target.value) / 100 })
              }
            />
          </label>

          <label className="slider-field">
            <div className="slider-label">
              <span>2 Briguentos brigam (sobrevivência)</span>
              <strong>{Math.round(rules.payoffs.defectVsDefectSurvive * 100)}%</strong>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(rules.payoffs.defectVsDefectSurvive * 100)}
              onChange={(e) =>
                patchPayoff({ defectVsDefectSurvive: Number(e.target.value) / 100 })
              }
            />
          </label>
        </div>
      ) : (
        <div className="rules-group">
          <div className="group-title">Parâmetros da Economia dos R$ 100</div>

          <label className="slider-field">
            <div className="slider-label">
              <span>Saldo inicial por agente</span>
              <strong>R$ {rules.economy.initialWealth}</strong>
            </div>
            <input
              type="range"
              min={20}
              max={500}
              step={10}
              value={rules.economy.initialWealth}
              onChange={(e) => patchEconomy({ initialWealth: Number(e.target.value) })}
            />
          </label>

          <label className="slider-field">
            <div className="slider-label">
              <span>Fração negociada por rodada</span>
              <strong>{Math.round(rules.economy.tradeStakePct * 100)}%</strong>
            </div>
            <input
              type="range"
              min={5}
              max={50}
              value={Math.round(rules.economy.tradeStakePct * 100)}
              onChange={(e) => patchEconomy({ tradeStakePct: Number(e.target.value) / 100 })}
            />
          </label>

          <label className="slider-field">
            <div className="slider-label">
              <span>Excedente produtivo na cooperação</span>
              <strong>+{Math.round(rules.economy.coopSurplusPct * 100)}%</strong>
            </div>
            <input
              type="range"
              min={0}
              max={25}
              value={Math.round(rules.economy.coopSurplusPct * 100)}
              onChange={(e) => patchEconomy({ coopSurplusPct: Number(e.target.value) / 100 })}
            />
          </label>
        </div>
      )}
    </div>
  );
};
