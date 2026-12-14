import React, { useState } from 'react';
import { Bot, Plus, Sparkles, Trash2 } from 'lucide-react';
import type { AccessoryKind, BehaviorKind, SpeciesConfig } from '../engine/types';

interface SpeciesTabProps {
  species: SpeciesConfig[];
  liveCounts: Record<string, number>;
  availableModels: string[];
  defaultAiModel: string;
  onUpdateSpecies: (next: SpeciesConfig[]) => void;
  onInjectLive: (speciesId: string, count: number) => void;
}

const BEHAVIOR_LABELS: Record<BehaviorKind, string> = {
  'always-cooperate': 'Sempre divide (Bonzinho)',
  'always-defect': 'Sempre toma (Briguento)',
  'tit-for-tat': 'Olho por Olho (TFT)',
  'generous-tft': 'Generoso (TFT + Perdão)',
  pavlov: 'Pavlov (Win-Stay Lose-Shift)',
  'grim-trigger': 'Rancoroso (Grim Trigger)',
  random: 'Aleatório (%)',
  'ai-agent': 'Agente de IA (LLM 9Router)',
};

const ACCESSORY_LABELS: Record<AccessoryKind, string> = {
  none: 'Limpo',
  horns: 'Chifres + bravo',
  brows: 'Sobrancelha reta',
  halo: 'Auréola dourada',
  antenna: 'Antena',
  glasses: 'Óculos',
  'neural-ring': 'Anel neural IA',
  crown: 'Coroa',
};

const COLOR_SWATCHES = [
  '#2E86DE',
  '#E5484D',
  '#F2A922',
  '#22A86B',
  '#8B5CF6',
  '#06B6D4',
  '#F97316',
  '#EC4899',
];

export const SpeciesTab: React.FC<SpeciesTabProps> = ({
  species,
  liveCounts,
  availableModels,
  defaultAiModel,
  onUpdateSpecies,
  onInjectLive,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);

  const patchSpecies = (id: string, patch: Partial<SpeciesConfig>) => {
    onUpdateSpecies(species.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const handleAddSpecies = () => {
    const id = `custom_${Date.now().toString(36)}`;
    const color = COLOR_SWATCHES[species.length % COLOR_SWATCHES.length];
    const created: SpeciesConfig = {
      id,
      name: `Agente IA #${species.length + 1}`,
      shortDesc: 'Estratégia personalizada.',
      color,
      accessory: 'neural-ring',
      behavior: 'ai-agent',
      initialCount: 6,
      enabled: true,
      aiTemperature: 0.4,
      aiModel: defaultAiModel,
      aiPrompt:
        'Você quer sobreviver e formar alianças estáveis. Coopere no começo, revide se traído duas vezes seguidas.',
    };
    onUpdateSpecies([...species, created]);
    setEditingId(id);
  };

  const handleDeleteSpecies = (id: string) => {
    if (species.length <= 2) return;
    onUpdateSpecies(species.filter((s) => s.id !== id));
    if (editingId === id) setEditingId(null);
  };

  return (
    <div className="tab-stack">
      <div className="section-head">
        <span className="section-hint">Ative, edite ou solte bichinhos ao vivo na ilha.</span>
        <button type="button" className="btn-primary-sm" onClick={handleAddSpecies}>
          <Plus size={14} /> Nova espécie
        </button>
      </div>

      <div className="species-list">
        {species.map((sp) => {
          const isEditing = editingId === sp.id;
          const live = liveCounts[sp.id] || 0;
          const isAi = sp.behavior === 'ai-agent';

          return (
            <div key={sp.id} className={`species-card ${sp.enabled ? '' : 'is-disabled'}`}>
              <div className="species-row-top">
                <label className="species-toggle">
                  <input
                    type="checkbox"
                    checked={sp.enabled}
                    onChange={(e) => patchSpecies(sp.id, { enabled: e.target.checked })}
                  />
                  <span className="species-swatch" style={{ backgroundColor: sp.color }} />
                  <span className="species-name">
                    {sp.name}
                    {isAi && <Bot size={13} className="inline-ai-icon" />}
                  </span>
                </label>

                <div className="species-actions">
                  <span className="live-pill" title="População viva agora">
                    {live}
                  </span>
                  <button
                    type="button"
                    className="mini-chip"
                    onClick={() => onInjectLive(sp.id, 1)}
                    title="Soltar +1 na arena agora"
                  >
                    +1
                  </button>
                  <button
                    type="button"
                    className="mini-chip"
                    onClick={() => onInjectLive(sp.id, 5)}
                    title="Soltar +5 na arena agora"
                  >
                    +5
                  </button>
                  <button
                    type="button"
                    className="mini-chip edit-chip"
                    onClick={() => setEditingId(isEditing ? null : sp.id)}
                  >
                    {isEditing ? 'Fechar' : 'Editar'}
                  </button>
                </div>
              </div>

              <div className="species-meta-line">
                <span>{BEHAVIOR_LABELS[sp.behavior]}</span>
                <label className="init-count-control">
                  Início:
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={sp.initialCount}
                    onChange={(e) =>
                      patchSpecies(sp.id, {
                        initialCount: Math.max(0, Math.min(120, Number(e.target.value) || 0)),
                      })
                    }
                  />
                </label>
              </div>

              {isEditing && (
                <div className="species-editor">
                  <div className="field-row">
                    <label>
                      Nome
                      <input
                        type="text"
                        value={sp.name}
                        onChange={(e) => patchSpecies(sp.id, { name: e.target.value })}
                      />
                    </label>
                    <label>
                      Cor
                      <input
                        type="color"
                        value={sp.color}
                        onChange={(e) => patchSpecies(sp.id, { color: e.target.value })}
                      />
                    </label>
                  </div>

                  <div className="field-row">
                    <label>
                      Comportamento
                      <select
                        value={sp.behavior}
                        onChange={(e) =>
                          patchSpecies(sp.id, { behavior: e.target.value as BehaviorKind })
                        }
                      >
                        {Object.entries(BEHAVIOR_LABELS).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Acessório 3D
                      <select
                        value={sp.accessory}
                        onChange={(e) =>
                          patchSpecies(sp.id, { accessory: e.target.value as AccessoryKind })
                        }
                      >
                        {Object.entries(ACCESSORY_LABELS).map(([k, lbl]) => (
                          <option key={k} value={k}>
                            {lbl}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {sp.behavior === 'generous-tft' && (
                    <label className="slider-field">
                      <div className="slider-label">
                        <span>Chance de perdão</span>
                        <strong>{Math.round((sp.forgiveProb ?? 0.33) * 100)}%</strong>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round((sp.forgiveProb ?? 0.33) * 100)}
                        onChange={(e) =>
                          patchSpecies(sp.id, { forgiveProb: Number(e.target.value) / 100 })
                        }
                      />
                    </label>
                  )}

                  {sp.behavior === 'random' && (
                    <label className="slider-field">
                      <div className="slider-label">
                        <span>Chance de cooperar</span>
                        <strong>{Math.round((sp.cooperateProb ?? 0.5) * 100)}%</strong>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round((sp.cooperateProb ?? 0.5) * 100)}
                        onChange={(e) =>
                          patchSpecies(sp.id, { cooperateProb: Number(e.target.value) / 100 })
                        }
                      />
                    </label>
                  )}

                  {sp.behavior === 'ai-agent' && (
                    <div className="ai-species-box">
                      <div className="ai-box-title">
                        <Sparkles size={13} /> Cérebro do Agente IA (9Router)
                      </div>
                      <label>
                        Modelo LLM
                        <select
                          value={sp.aiModel || defaultAiModel}
                          onChange={(e) => patchSpecies(sp.id, { aiModel: e.target.value })}
                        >
                          {availableModels.length === 0 ? (
                            <option value={sp.aiModel || defaultAiModel}>
                              {sp.aiModel || defaultAiModel || 'Padrão do 9Router'}
                            </option>
                          ) : (
                            availableModels.map((m) => (
                              <option key={m} value={m}>
                                {m}
                              </option>
                            ))
                          )}
                        </select>
                      </label>
                      <label>
                        Personalidade / System Prompt
                        <textarea
                          rows={3}
                          value={sp.aiPrompt || ''}
                          onChange={(e) => patchSpecies(sp.id, { aiPrompt: e.target.value })}
                        />
                      </label>
                      <label className="slider-field">
                        <div className="slider-label">
                          <span>Temperatura</span>
                          <strong>{(sp.aiTemperature ?? 0.4).toFixed(2)}</strong>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={Math.round((sp.aiTemperature ?? 0.4) * 100)}
                          onChange={(e) =>
                            patchSpecies(sp.id, { aiTemperature: Number(e.target.value) / 100 })
                          }
                        />
                      </label>
                    </div>
                  )}

                  {species.length > 2 && (
                    <button
                      type="button"
                      className="btn-danger-ghost"
                      onClick={() => handleDeleteSpecies(sp.id)}
                    >
                      <Trash2 size={13} /> Remover espécie
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
