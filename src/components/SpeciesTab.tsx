import React, { useState } from 'react';
import { Bot, Copy, Plus, Sparkles, Trash2 } from 'lucide-react';
import {
  AI_FAMILY_DEFAULT_MODEL,
  AI_FAMILY_INFO,
  AI_FAMILY_ORDER,
  familyOfModel,
  type AiFamily,
  type AiModelInfo,
} from '../engine/aiModels';
import { DEFAULT_PLATFORM, DEFAULT_VOCAB, POLICY_PRESETS, describePlatform } from '../engine/scenarios';
import type {
  AccessoryKind,
  BehaviorKind,
  PolicyPlatform,
  ScenarioId,
  ScenarioVocab,
  SpeciesConfig,
} from '../engine/types';
import { SliderField, pct } from './RulesTab';
import { SystemEditor } from './SystemEditor';
import { SYSTEM_PRESETS } from '../engine/societies';
import './setup.css';

interface SpeciesTabProps {
  species: SpeciesConfig[];
  liveCounts?: Record<string, number>;
  availableModels: AiModelInfo[];
  defaultAiModel: string;
  onUpdateSpecies: (next: SpeciesConfig[]) => void;
  onInjectLive?: (speciesId: string, count: number) => void;
  scenario?: ScenarioId;
  vocab?: ScenarioVocab;
  /** draft: menu inicial (sem contagem ao vivo nem soltar agentes). */
  mode?: 'live' | 'draft';
}

/** Rótulos dos comportamentos usando as jogadas do cenário ("Sempre dividir", "Sempre atacar"). */
export function behaviorLabels(v: ScenarioVocab): Record<BehaviorKind, string> {
  const c = v.coopLabel.toLowerCase();
  const d = v.defectLabel.toLowerCase();
  return {
    'always-cooperate': `Sempre ${c}`,
    'always-defect': `Sempre ${d}`,
    'tit-for-tat': `Olho por olho (começa a ${c}, depois copia)`,
    'generous-tft': 'Olho por olho generoso (perdoa às vezes)',
    pavlov: 'Pavlov (deu certo repete, deu errado troca)',
    'grim-trigger': 'Rancoroso (nunca perdoa uma traição)',
    random: 'Aleatório (chance fixa)',
    'ai-agent': 'Agente de IA (o modelo decide)',
  };
}

export const ACCESSORY_LABELS: Record<AccessoryKind, string> = {
  none: 'Sem acessório',
  horns: 'Chifres',
  brows: 'Sobrancelha firme',
  halo: 'Auréola',
  antenna: 'Antena',
  glasses: 'Óculos',
  'neural-ring': 'Anel neural (IA)',
  crown: 'Coroa',
};

export const COLOR_SWATCHES = [
  '#2E86DE',
  '#E5484D',
  '#F2A922',
  '#22A86B',
  '#8B5CF6',
  '#06B6D4',
  '#F97316',
  '#EC4899',
  '#64748B',
  '#7C2D12',
];

const STANCE_LABEL: Record<ScenarioId, { label: string; placeholder: string }> = {
  'food-dilemma': { label: 'Lema (entra no prompt da IA)', placeholder: 'Ex.: ninguém passa fome aqui' },
  'economy-100': { label: 'Filosofia econômica', placeholder: 'Ex.: lucro acima de tudo' },
  territory: { label: 'Doutrina da facção', placeholder: 'Ex.: expansionista, toda terra é nossa' },
  debate: { label: 'Posição no debate', placeholder: 'Ex.: a favor, porque...' },
  politics: { label: 'Ideologia do partido', placeholder: 'Ex.: menos imposto e menos Estado' },
  societies: { label: 'Doutrina da sociedade (entra no prompt da IA)', placeholder: 'Ex.: liberdade econômica acima de tudo' },
};

/** Família dos modelos usados como lista de reserva quando o servidor de IA não respondeu. */
export function modelsOrFallback(models: AiModelInfo[]): AiModelInfo[] {
  if (models.length) return models;
  return (Object.keys(AI_FAMILY_DEFAULT_MODEL) as Array<keyof typeof AI_FAMILY_DEFAULT_MODEL>).map((family) => ({
    id: AI_FAMILY_DEFAULT_MODEL[family],
    label: AI_FAMILY_DEFAULT_MODEL[family],
    family,
    channel: 'router',
    recommended: true,
  }));
}

/** Modelo indicado de uma família: o recomendado do catálogo ou o padrão fixo. */
export function pickFamilyModel(models: AiModelInfo[], family: Exclude<AiFamily, 'outros'>): string {
  const inFamily = models.filter((m) => m.family === family);
  return (inFamily.find((m) => m.recommended) ?? inFamily[0])?.id ?? AI_FAMILY_DEFAULT_MODEL[family];
}

interface ModelSelectProps {
  value: string;
  models: AiModelInfo[];
  onChange: (id: string) => void;
  /** Texto da opção vazia; sem isso a opção vazia não aparece. */
  emptyLabel?: string;
}

/** Select de modelo com optgroup por família (Codex, Claude, Gemini, Grok, Outros). */
export const ModelSelect: React.FC<ModelSelectProps> = ({ value, models, onChange, emptyLabel }) => {
  const list = modelsOrFallback(models);
  const known = list.some((m) => m.id === value);
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {emptyLabel !== undefined && <option value="">{emptyLabel}</option>}
      {value && !known && <option value={value}>{value} (atual)</option>}
      {AI_FAMILY_ORDER.map((family) => {
        const items = list.filter((m) => m.family === family);
        if (!items.length) return null;
        return (
          <optgroup key={family} label={AI_FAMILY_INFO[family].label}>
            {items.map((m) => (
              <option key={m.id} value={m.id}>
                {m.recommended ? '★ ' : ''}
                {m.label}
                {m.note ? ` · ${m.note}` : ''}
              </option>
            ))}
          </optgroup>
        );
      })}
    </select>
  );
};

export const SpeciesTab: React.FC<SpeciesTabProps> = ({
  species,
  liveCounts = {},
  availableModels,
  defaultAiModel,
  onUpdateSpecies,
  onInjectLive,
  scenario = 'food-dilemma',
  vocab,
  mode = 'live',
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const v = vocab ?? DEFAULT_VOCAB[scenario];
  const labels = behaviorLabels(v);
  const isLive = mode === 'live';
  const groupWord = v.groupLabel.toLowerCase();
  const novoWord = /(a|ade|ção|são)$/.test(groupWord) ? 'Nova' : 'Novo';

  const patchSpecies = (id: string, patch: Partial<SpeciesConfig>) => {
    onUpdateSpecies(species.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const unsetField = (id: string, key: keyof SpeciesConfig) => {
    onUpdateSpecies(
      species.map((s) => {
        if (s.id !== id) return s;
        const next = { ...s };
        delete next[key];
        return next;
      }),
    );
  };

  const uniqueId = (base: string) => {
    let id = base;
    let n = 2;
    while (species.some((s) => s.id === id)) id = `${base}_${n++}`;
    return id;
  };

  const handleAddSpecies = () => {
    const id = uniqueId(`custom_${Date.now().toString(36)}`);
    const created: SpeciesConfig = {
      id,
      name: `${novoWord} ${groupWord} ${species.length + 1}`,
      shortDesc: 'Estratégia personalizada.',
      color: COLOR_SWATCHES[species.length % COLOR_SWATCHES.length],
      accessory: 'none',
      behavior: 'tit-for-tat',
      initialCount: 10,
      enabled: true,
      ...(scenario === 'politics' ? { platform: { ...DEFAULT_PLATFORM } } : {}),
      ...(scenario === 'societies' ? { system: { ...SYSTEM_PRESETS[0], name: 'Sistema próprio' }, behavior: 'always-cooperate' as BehaviorKind, initialCount: 30 } : {}),
    };
    onUpdateSpecies([...species, created]);
    setEditingId(id);
  };

  const handleDuplicate = (sp: SpeciesConfig) => {
    const copy: SpeciesConfig = { ...structuredClone(sp), id: uniqueId(`${sp.id}_copia`), name: `${sp.name} (cópia)` };
    const idx = species.findIndex((s) => s.id === sp.id);
    const next = [...species];
    next.splice(idx + 1, 0, copy);
    onUpdateSpecies(next);
    setEditingId(copy.id);
  };

  const handleDeleteSpecies = (id: string) => {
    if (species.length <= 1) return;
    onUpdateSpecies(species.filter((s) => s.id !== id));
    if (editingId === id) setEditingId(null);
  };

  const setPlatform = (id: string, platform: PolicyPlatform) => patchSpecies(id, { platform });

  return (
    <div className={`tab-stack cz-species ${isLive ? '' : 'is-draft'}`}>
      <div className="section-head">
        <span className="section-hint">
          {isLive
            ? `Ative, edite ou solte ${v.groupLabelPlural.toLowerCase()} ao vivo na ilha.`
            : `Clique em Editar para ajustar comportamento, ${scenario === 'politics' ? 'plataforma' : 'parâmetros'} e IA de cada ${groupWord}.`}
        </span>
        <button type="button" className="btn-primary-sm" onClick={handleAddSpecies}>
          <Plus size={14} /> {novoWord} {groupWord}
        </button>
      </div>

      <div className="species-list">
        {species.map((sp) => {
          const isEditing = editingId === sp.id;
          const live = liveCounts[sp.id] || 0;
          const isAi = sp.behavior === 'ai-agent';
          const model = sp.aiModel || defaultAiModel;
          const family = model ? familyOfModel(model) : null;
          const countControl = (
            <label className="init-count-control" title="Quantidade no início">
              {isLive ? 'Início' : 'Qtd.'}
              <input
                type="number"
                min={0}
                max={500}
                value={sp.initialCount}
                onChange={(e) =>
                  patchSpecies(sp.id, { initialCount: Math.max(0, Math.min(500, Math.round(Number(e.target.value) || 0))) })
                }
              />
            </label>
          );

          return (
            <div key={sp.id} className={`species-card cz-species-card ${sp.enabled ? '' : 'is-disabled'} ${isEditing ? 'is-open' : ''}`}>
              <div className="species-row-top">
                <label className="species-toggle" title={sp.enabled ? 'Desativar' : 'Ativar'}>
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
                  {isLive && (
                    <>
                      <span className="live-pill" title="População viva agora">
                        {live}
                      </span>
                      {onInjectLive && (
                        <>
                          <button type="button" className="mini-chip" onClick={() => onInjectLive(sp.id, 1)} title="Soltar +1 agora">
                            +1
                          </button>
                          <button type="button" className="mini-chip" onClick={() => onInjectLive(sp.id, 5)} title="Soltar +5 agora">
                            +5
                          </button>
                        </>
                      )}
                    </>
                  )}
                  {!isLive && countControl}
                  <button type="button" className="mini-chip edit-chip" onClick={() => setEditingId(isEditing ? null : sp.id)}>
                    {isEditing ? 'Fechar' : 'Editar'}
                  </button>
                </div>
              </div>

              <div className="cz-species-meta">
                <span className="cz-behavior-chip">{scenario === 'societies' ? (isAi ? 'Governo de IA' : 'Governo de regras') : labels[sp.behavior]}</span>
                {isAi && family && (
                  <span className="cz-family-chip" style={{ ['--fam' as string]: AI_FAMILY_INFO[family].color }}>
                    {model}
                  </span>
                )}
                {scenario === 'politics' && sp.platform && <span className="cz-muted">{sp.platform.name}</span>}
                {scenario === 'societies' && sp.system && <span className="cz-muted">{sp.system.name}</span>}
                {scenario !== 'politics' && scenario !== 'societies' && sp.stance && <span className="cz-muted cz-ellipsis">“{sp.stance}”</span>}
                {isLive && <span className="cz-meta-count">{countControl}</span>}
              </div>

              {isEditing && (
                <div className="species-editor">
                  <div className="field-row">
                    <label>
                      Nome
                      <input type="text" value={sp.name} onChange={(e) => patchSpecies(sp.id, { name: e.target.value })} />
                    </label>
                    <label>
                      Visual 3D
                      <select value={sp.accessory} onChange={(e) => patchSpecies(sp.id, { accessory: e.target.value as AccessoryKind })}>
                        {(Object.keys(ACCESSORY_LABELS) as AccessoryKind[]).map((k) => (
                          <option key={k} value={k}>
                            {ACCESSORY_LABELS[k]}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <div className="cz-color-row">
                    <span className="cz-label">Cor</span>
                    {COLOR_SWATCHES.map((c) => (
                      <button
                        key={c}
                        type="button"
                        className={`cz-swatch ${sp.color.toLowerCase() === c.toLowerCase() ? 'is-on' : ''}`}
                        style={{ backgroundColor: c }}
                        onClick={() => patchSpecies(sp.id, { color: c })}
                        aria-label={`Cor ${c}`}
                      />
                    ))}
                    <input type="color" value={sp.color} onChange={(e) => patchSpecies(sp.id, { color: e.target.value })} title="Outra cor" />
                  </div>

                  <label className="cz-field">
                    Descrição curta
                    <input type="text" value={sp.shortDesc} onChange={(e) => patchSpecies(sp.id, { shortDesc: e.target.value })} />
                  </label>

                  {scenario === 'societies' ? (
                    <label className="cz-field">
                      Quem governa
                      <select
                        value={sp.behavior === 'ai-agent' ? 'ai-agent' : 'always-cooperate'}
                        onChange={(e) => patchSpecies(sp.id, { behavior: e.target.value as BehaviorKind })}
                      >
                        <option value="always-cooperate">Governo de regras (decide pelo sistema)</option>
                        <option value="ai-agent">Modelo de IA (escolhe a política a cada mandato)</option>
                      </select>
                    </label>
                  ) : (
                  <label className="cz-field">
                    Comportamento
                    <select value={sp.behavior} onChange={(e) => patchSpecies(sp.id, { behavior: e.target.value as BehaviorKind })}>
                      {(Object.keys(labels) as BehaviorKind[]).map((k) => (
                        <option key={k} value={k}>
                          {labels[k]}
                        </option>
                      ))}
                    </select>
                  </label>
                  )}
                  {scenario === 'societies' && (
                    <SystemEditor system={sp.system} onChange={(system) => patchSpecies(sp.id, { system })} />
                  )}

                  {sp.behavior === 'generous-tft' && (
                    <SliderField
                      label="Chance de perdoar"
                      value={sp.forgiveProb ?? 0.33}
                      min={0}
                      max={1}
                      step={0.01}
                      format={pct}
                      hint={`Depois de sofrer "${v.defectLabel.toLowerCase()}", ainda responde com "${v.coopLabel.toLowerCase()}".`}
                      onChange={(n) => patchSpecies(sp.id, { forgiveProb: n })}
                    />
                  )}
                  {sp.behavior === 'random' && (
                    <SliderField
                      label={`Chance de ${v.coopLabel.toLowerCase()}`}
                      value={sp.cooperateProb ?? 0.5}
                      min={0}
                      max={1}
                      step={0.01}
                      format={pct}
                      onChange={(n) => patchSpecies(sp.id, { cooperateProb: n })}
                    />
                  )}

                  <label className="cz-field">
                    {STANCE_LABEL[scenario].label}
                    <input
                      type="text"
                      value={sp.stance ?? ''}
                      placeholder={STANCE_LABEL[scenario].placeholder}
                      onChange={(e) => (e.target.value ? patchSpecies(sp.id, { stance: e.target.value }) : unsetField(sp.id, 'stance'))}
                    />
                  </label>

                  {scenario === 'debate' && (
                    <div className="cz-subbox">
                      <div className="cz-subbox-title">Argumentação</div>
                      <SliderField
                        label="Força de argumentação"
                        value={sp.persuasion ?? 0.5}
                        min={0}
                        max={1}
                        step={0.01}
                        format={pct}
                        hint="Quanto mais alto, mais convence numa troca honesta."
                        onChange={(n) => patchSpecies(sp.id, { persuasion: n })}
                      />
                      <SliderField
                        label="Teimosia"
                        value={sp.stubbornness ?? 0.3}
                        min={0}
                        max={1}
                        step={0.01}
                        format={pct}
                        hint="Resistência a mudar de ideia."
                        onChange={(n) => patchSpecies(sp.id, { stubbornness: n })}
                      />
                      <label className="cz-check">
                        <input
                          type="checkbox"
                          checked={sp.initialConviction !== undefined}
                          onChange={(e) =>
                            e.target.checked ? patchSpecies(sp.id, { initialConviction: 0.6 }) : unsetField(sp.id, 'initialConviction')
                          }
                        />
                        Convicção inicial própria (senão usa a regra geral)
                      </label>
                      {sp.initialConviction !== undefined && (
                        <SliderField
                          label="Convicção inicial"
                          value={sp.initialConviction}
                          min={0.05}
                          max={1}
                          step={0.01}
                          format={pct}
                          onChange={(n) => patchSpecies(sp.id, { initialConviction: n })}
                        />
                      )}
                    </div>
                  )}

                  {scenario === 'politics' && (
                    <div className="cz-subbox">
                      <div className="cz-subbox-title">Plataforma de governo</div>
                      <div className="cz-chip-row">
                        {POLICY_PRESETS.map((p) => (
                          <button
                            key={p.name}
                            type="button"
                            className={`mini-chip ${sp.platform?.name === p.name ? 'cz-chip-on' : ''}`}
                            title={describePlatform(p)}
                            onClick={() => setPlatform(sp.id, { ...p })}
                          >
                            {p.name}
                          </button>
                        ))}
                      </div>
                      {sp.platform ? (
                        <>
                          <label className="cz-field">
                            Nome da plataforma
                            <input
                              type="text"
                              value={sp.platform.name}
                              onChange={(e) => setPlatform(sp.id, { ...sp.platform!, name: e.target.value })}
                            />
                          </label>
                          <SliderField label="Imposto" value={sp.platform.taxRate} min={0} max={0.9} step={0.01} format={pct} hint="Fração da renda do ciclo recolhida." onChange={(n) => setPlatform(sp.id, { ...sp.platform!, taxRate: n })} />
                          <SliderField label="Redistribuição" value={sp.platform.redistribution} min={0} max={1} step={0.01} format={pct} hint="Parte da arrecadação devolvida igual para todos; o resto vira investimento." onChange={(n) => setPlatform(sp.id, { ...sp.platform!, redistribution: n })} />
                          <SliderField label="Favoritismo" value={sp.platform.favoritism} min={0} max={1} step={0.01} format={pct} hint="Parte desviada para o grupo do líder." onChange={(n) => setPlatform(sp.id, { ...sp.platform!, favoritism: n })} />
                          <SliderField label="Fiscalização" value={sp.platform.enforcement} min={0} max={1} step={0.01} format={pct} hint={`Chance de quem ${v.defectPast} ser pego e multado.`} onChange={(n) => setPlatform(sp.id, { ...sp.platform!, enforcement: n })} />
                          <small className="cz-hint">{describePlatform(sp.platform)}</small>
                        </>
                      ) : (
                        <small className="cz-hint">Sem plataforma própria: escolha uma acima.</small>
                      )}
                    </div>
                  )}

                  {isAi && (
                    <div className="ai-species-box">
                      <div className="ai-box-title">
                        <Sparkles size={13} /> Cérebro de IA
                      </div>
                      <div className="cz-chip-row">
                        {(['codex', 'claude', 'gemini', 'grok'] as const).map((f) => (
                          <button
                            key={f}
                            type="button"
                            className={`mini-chip cz-fam-btn ${family === f && sp.aiModel ? 'cz-chip-on' : ''}`}
                            style={{ ['--fam' as string]: AI_FAMILY_INFO[f].color }}
                            onClick={() => patchSpecies(sp.id, { aiModel: pickFamilyModel(availableModels, f) })}
                          >
                            <i /> {AI_FAMILY_INFO[f].label.replace(/ \(.*\)$/, '')}
                          </button>
                        ))}
                      </div>
                      <label>
                        Modelo
                        <ModelSelect
                          value={sp.aiModel ?? ''}
                          models={availableModels}
                          emptyLabel={`Padrão da simulação${defaultAiModel ? ` (${defaultAiModel})` : ''}`}
                          onChange={(id) => (id ? patchSpecies(sp.id, { aiModel: id }) : unsetField(sp.id, 'aiModel'))}
                        />
                      </label>
                      <label>
                        Personalidade / instrução
                        <textarea
                          rows={3}
                          value={sp.aiPrompt || ''}
                          placeholder="Como este grupo pensa e o que quer alcançar."
                          onChange={(e) => patchSpecies(sp.id, { aiPrompt: e.target.value })}
                        />
                      </label>
                      <SliderField
                        label="Temperatura (criatividade)"
                        value={sp.aiTemperature ?? 0.4}
                        min={0}
                        max={1}
                        step={0.01}
                        format={(n) => n.toFixed(2)}
                        onChange={(n) => patchSpecies(sp.id, { aiTemperature: n })}
                      />
                    </div>
                  )}

                  <div className="cz-editor-actions">
                    <button type="button" className="btn-secondary-sm" onClick={() => handleDuplicate(sp)}>
                      <Copy size={13} /> Duplicar
                    </button>
                    {species.length > 1 && (
                      <button type="button" className="btn-danger-ghost" onClick={() => handleDeleteSpecies(sp.id)}>
                        <Trash2 size={13} /> Remover
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
