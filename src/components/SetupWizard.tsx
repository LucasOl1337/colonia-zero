import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  CircleAlert,
  CircleCheck,
  Coins,
  Download,
  Factory,
  Landmark,
  LoaderCircle,
  MessagesSquare,
  Play,
  RefreshCw,
  Save,
  Swords,
  Trash2,
  Upload,
  Wheat,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { AiPrefs, SimConfig } from '../engine/appTypes';
import { testAiModel } from '../engine/aiClient';
import {
  AI_FAMILY_DEFAULT_MODEL,
  AI_FAMILY_INFO,
  AI_FAMILY_ORDER,
  familyOfModel,
  type AiFamily,
  type AiStatus,
  type AiTestResult,
} from '../engine/aiModels';
import {
  deleteCustomScenario,
  exportConfigJson,
  importConfigJson,
  configFromPreset,
  clampGenerations,
  MAX_GENERATIONS,
  listCustomScenarios,
  saveCustomScenario,
} from '../engine/configStore';
import { DEFAULT_SPECIES_LIBRARY, PRESETS, PRESET_CATEGORIES, aiGroup } from '../engine/presets';
import {
  REGIME_INFO,
  SCENARIO_INFO,
  describePlatform,
  hasFixedPopulation,
  makeRules,
  normalizeRules,
  switchScenario,
  usesWealth,
} from '../engine/scenarios';
import type { PresetConfig, ScenarioId, SimulationRules, SpeciesConfig } from '../engine/types';
import { pluralTime } from '../engine/runHistory';
import { RulesTab } from './RulesTab';
import { DebateRoom } from './DebateRoom';
import { SpeciesTab, behaviorLabels, modelsOrFallback, pickFamilyModel } from './SpeciesTab';
import './setup.css';
import islandVideo from '../assets/ilha.mp4';
import islandPoster from '../assets/ilha.jpg';

export interface SetupWizardProps {
  initial: SimConfig;
  aiStatus: AiStatus | null;
  onRefreshAi: () => void;
  onStart: (config: SimConfig) => void;
  onCancel?: () => void; // absent on first open -> no close button
}

type MainFamily = Exclude<AiFamily, 'outros'>;

const SCENARIO_ORDER: ScenarioId[] = ['food-dilemma', 'economy-100', 'territory', 'debate', 'politics', 'societies'];

const SCENARIO_ICON: Record<ScenarioId, LucideIcon> = {
  'food-dilemma': Wheat,
  'economy-100': Coins,
  territory: Swords,
  debate: MessagesSquare,
  politics: Landmark,
  societies: Factory,
};

const SCENARIO_TONE: Record<ScenarioId, string> = {
  'food-dilemma': '#16a34a',
  'economy-100': '#ca8a04',
  territory: '#dc2626',
  debate: '#7c3aed',
  politics: '#2563eb',
  societies: '#0d9488',
};

/** Dois grupos de partida para "Começar do zero". */
const STARTER_GROUPS: Record<ScenarioId, Array<[string, number]>> = {
  'food-dilemma': [
    ['bonzinho', 30],
    ['briguento', 10],
  ],
  'economy-100': [
    ['generoso', 24],
    ['briguento', 16],
  ],
  territory: [
    ['imperio', 18],
    ['federacao', 18],
  ],
  debate: [], // A mesa de IA tem configuração própria.
  politics: [
    ['liberais', 20],
    ['social_democratas', 20],
  ],
  societies: [
    ['capitalistas', 30],
    ['comunistas', 30],
    ['anarquistas', 30],
  ],
};

/** Grupos do catálogo que fazem sentido em cada cenário. */
const SUGGESTED: Record<ScenarioId, string[]> = {
  'food-dilemma': ['bonzinho', 'briguento', 'olho_por_olho', 'generoso', 'pavlov', 'rancoroso', 'ia_diplomata', 'ia_maquiavel'],
  'economy-100': ['bonzinho', 'briguento', 'olho_por_olho', 'generoso', 'pavlov', 'rancoroso', 'ia_maquiavel'],
  territory: ['imperio', 'federacao', 'mercadores', 'nomades', 'ia_diplomata', 'ia_maquiavel'],
  debate: ['pro', 'contra', 'radicais', 'indecisos'],
  politics: ['liberais', 'social_democratas', 'desenvolvimentistas', 'clientelistas', 'cla', 'povo'],
  societies: ['capitalistas', 'comunistas', 'anarquistas', 'nordicos', 'feudais', 'cleptocratas'],
};

const STEPS = [
  { id: 'cenario', label: 'Cenário' },
  { id: 'populacao', label: 'População' },
  { id: 'regras', label: 'Regras' },
  { id: 'ia', label: 'IA' },
  { id: 'resumo', label: 'Resumo' },
] as const;

function libraryGroup(key: string, count: number): SpeciesConfig {
  return { ...structuredClone(DEFAULT_SPECIES_LIBRARY[key]), initialCount: count, enabled: true };
}

function withUniqueId(list: SpeciesConfig[], s: SpeciesConfig): SpeciesConfig {
  let id = s.id;
  let n = 2;
  while (list.some((x) => x.id === id)) id = `${s.id}_${n++}`;
  return id === s.id ? s : { ...s, id, name: `${s.name} ${n - 1}` };
}

function cloneConfig(c: SimConfig): SimConfig {
  return { ...structuredClone(c), rules: normalizeRules(structuredClone(c.rules)) };
}

function activeSpecies(c: SimConfig) {
  return c.species.filter((s) => s.enabled && s.initialCount > 0);
}

function rulesHighlights(r: SimulationRules): Array<[string, string]> {
  const p = (v: number) => `${Math.round(v * 100)}%`;
  const out: Array<[string, string]> = [
    [`${r.vocab.spotLabel}s`, String(r.foodSpots)],
    ['População máx.', String(r.maxPopulation)],
    ['Rodadas por encontro', String(r.roundsPerEncounter)],
    ['Ruído', p(r.errorRate)],
  ];
  if (!hasFixedPopulation(r.scenario) && r.mutationRate > 0) out.push(['Mutação', `${(r.mutationRate * 100).toFixed(1)}%`]);
  if (r.seed !== undefined) out.push(['Semente', String(r.seed)]);
  if (usesWealth(r.scenario)) {
    out.push(['Saldo inicial', `R$ ${r.economy.initialWealth}`], ['Excedente cooperativo', p(r.economy.coopSurplusPct)]);
  }
  if (r.scenario === 'territory') {
    const t = r.territory;
    out.push(['Letalidade', p(t.lethality)], ['Assimilação', p(t.assimilationProb)], ['Domínio em', p(t.dominationPct)]);
  }
  if (r.scenario === 'debate') {
    out.push(['Tema', r.debate.topic], ['Consenso em', p(r.debate.consensusPct)]);
  }
  if (r.scenario === 'politics') {
    const pol = r.politics;
    out.push(['Regime', REGIME_INFO[pol.regime].label]);
    if (pol.regime !== 'anarquia') out.push(['Mandato', `${pol.termLength} ${r.vocab.timeLabel.toLowerCase()}s`]);
    if (pol.regime === 'autocracia') out.push(['Golpe abaixo de', p(pol.revoltThreshold)]);
  }
  out.push(['Jogadas', `${r.vocab.coopLabel} × ${r.vocab.defectLabel}`]);
  return out;
}

function downloadText(filename: string, text: string) {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function slugify(s: string) {
  return (
    s
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'cenario'
  );
}

export function SetupWizard(props: SetupWizardProps): JSX.Element {
  const { initial, aiStatus, onRefreshAi, onStart, onCancel } = props;
  const [draft, setDraft] = useState<SimConfig>(() => cloneConfig(initial));
  const [step, setStep] = useState(0);
  const [mesa, setMesa] = useState<{topic?:string} | null>(null);
  const [customs, setCustoms] = useState<PresetConfig[]>(() => listCustomScenarios());
  const [toast, setToast] = useState<{ tone: 'ok' | 'err'; text: string } | null>(null);
  const [tests, setTests] = useState<Partial<Record<AiFamily, { loading: boolean; result?: AiTestResult }>>>({});
  const [showAllLibrary, setShowAllLibrary] = useState(false);
  const [saveTagline, setSaveTagline] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  const scenario = draft.rules.scenario;
  const vocab = draft.rules.vocab;
  const models = aiStatus?.models ?? [];
  const aiOnline = !!aiStatus?.ok;
  const effectiveDefault = draft.ai.defaultModel || aiStatus?.defaultModel || '';
  const active = activeSpecies(draft);
  const totalAgents = active.reduce((sum, s) => sum + s.initialCount, 0);
  const aiGroups = draft.species.filter((s) => s.enabled && s.behavior === 'ai-agent');
  const canStart = totalAgents > 0;
  const labels = behaviorLabels(vocab);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    bodyRef.current?.scrollTo({ top: 0 });
  }, [step]);

  useEffect(() => {
    setRefreshing(false);
  }, [aiStatus]);

  useEffect(() => {
    if (!onCancel || mesa) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel, mesa]);

  const setRules = (rules: SimulationRules) => setDraft((d) => ({ ...d, rules }));
  const setSpecies = (species: SpeciesConfig[]) => setDraft((d) => ({ ...d, species }));
  const setAi = (patch: Partial<AiPrefs>) => setDraft((d) => ({ ...d, ai: { ...d.ai, ...patch } }));

  const loadPreset = (p: PresetConfig) => {
    if (p.rules.scenario === 'debate' && !p.custom) return setMesa({topic:p.rules.debate.topic});
    setDraft((d) => configFromPreset(p, d.ai));
  };

  const startFromScratch = (s: ScenarioId) => {
    if (s === 'debate') return setMesa({});
    setDraft((d) => ({
      presetId: `zero-${s}`,
      name: `Novo · ${SCENARIO_INFO[s].label}`,
      rules: makeRules(s),
      species: STARTER_GROUPS[s].map(([key, n]) => libraryGroup(key, n)),
      ai: d.ai,
      generations: 120,
    }));
    setStep(1);
  };

  const handleImport = async (file: File | undefined) => {
    if (!file) return;
    try {
      const cfg = importConfigJson(await file.text(), draft.ai);
      setDraft(cfg);
      setToast({ tone: 'ok', text: `“${cfg.name}” importado.` });
    } catch (err) {
      setToast({ tone: 'err', text: err instanceof Error ? err.message : 'Não foi possível importar.' });
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const addGroup = (s: SpeciesConfig) => setSpecies([...draft.species, withUniqueId(draft.species, s)]);

  const scaleCounts = (factor: number) =>
    setSpecies(draft.species.map((s) => ({ ...s, initialCount: Math.max(s.initialCount > 0 ? 1 : 0, Math.round(s.initialCount * factor)) })));

  const runTest = async (family: AiFamily, model: string) => {
    setTests((t) => ({ ...t, [family]: { loading: true } }));
    const result = await testAiModel(model, draft.ai.routerId || aiStatus?.routerId || undefined);
    setTests((t) => ({ ...t, [family]: { loading: false, result } }));
  };

  const handleSave = () => {
    const preset = saveCustomScenario(draft, { name: draft.name, tagline: saveTagline });
    setCustoms(listCustomScenarios());
    setDraft((d) => ({ ...d, presetId: preset.id }));
    setToast({ tone: 'ok', text: `Salvo em Meus cenários como “${preset.name}”.` });
  };

  const handleDeleteCustom = (p: PresetConfig) => {
    if (!window.confirm(`Apagar “${p.name}” de Meus cenários?`)) return;
    deleteCustomScenario(p.id);
    setCustoms(listCustomScenarios());
  };

  const handleStart = () => {
    if (!canStart) {
      setToast({ tone: 'err', text: 'Ative pelo menos um grupo com quantidade maior que zero.' });
      setStep(1);
      return;
    }
    const cfg = cloneConfig(draft);
    if (!cfg.name.trim()) cfg.name = PRESETS.find((p) => p.id === cfg.presetId)?.name ?? SCENARIO_INFO[cfg.rules.scenario].label;
    onStart(cfg);
  };

  const presetsByCategory = useMemo(
    () =>
      PRESET_CATEGORIES.map((cat) => ({
        ...cat,
        items: cat.id === 'meus' ? customs : PRESETS.filter((p) => p.category === cat.id),
      })).filter((c) => c.items.length > 0),
    [customs],
  );

  const warnings: string[] = [];
  if (!canStart) warnings.push('Nenhum grupo ativo com quantidade maior que zero.');
  if (totalAgents > draft.rules.maxPopulation)
    warnings.push(`O total inicial (${totalAgents}) passa da população máxima (${draft.rules.maxPopulation}).`);
  if (totalAgents > draft.rules.foodSpots * 2)
    warnings.push(`Há mais gente (${totalAgents}) do que vagas por ciclo (${draft.rules.foodSpots * 2}); parte fica de fora a cada ciclo.`);
  if (aiGroups.length > 0 && !draft.ai.enabled)
    warnings.push('Há grupos de IA, mas a IA está desligada: eles vão usar a regra local.');
  if (aiGroups.length > 0 && draft.ai.enabled && aiStatus && !aiStatus.ok)
    warnings.push('O servidor de IA não respondeu; os grupos de IA vão usar a regra local até ele voltar.');
  if (active.length === 1) warnings.push('Só um grupo ativo: não haverá disputa.');

  // ---------------------------------------------------------------- Passo 1
  const renderPresetCard = (p: PresetConfig) => {
    const Icon = SCENARIO_ICON[p.rules.scenario] ?? Wheat;
    const groups = p.species.filter((s) => s.enabled && s.initialCount > 0);
    const agents = groups.reduce((n, s) => n + s.initialCount, 0);
    const hasAi = groups.some((s) => s.behavior === 'ai-agent');
    if (p.rules.scenario === 'debate' && !p.custom) return (
      <div className="cz-card" key={p.id}>
        <button type="button" className="cz-card-hit" onClick={() => loadPreset(p)}>
          <span className="cz-badge cz-badge-ai"><MessagesSquare size={14} /> Mesa de IA</span>
          <div className="cz-card-name">{p.rules.debate.topic}</div>
          <div className="cz-card-tag">2 a 4 participantes · tema editável</div>
        </button>
      </div>
    );
    const selected = draft.presetId === p.id;
    return (
      <div key={p.id} className={`cz-card ${selected ? 'is-selected' : ''}`}>
        <button type="button" className="cz-card-hit" onClick={() => loadPreset(p)}>
          <div className="cz-card-top">
            <span className="cz-card-icon" style={{ ['--tone' as string]: SCENARIO_TONE[p.rules.scenario] }}>
              <Icon size={16} />
            </span>
            <span className="cz-badge">{p.badge}</span>
            {hasAi && (
              <span className="cz-badge cz-badge-ai">
                <Bot size={11} /> IA
              </span>
            )}
          </div>
          <div className="cz-card-name">{p.name}</div>
          <div className="cz-card-tag">{p.tagline}</div>
          <div className="cz-card-foot">
            <span className="cz-dots">
              {groups.slice(0, 7).map((s) => (
                <i key={s.id} style={{ backgroundColor: s.color }} title={s.name} />
              ))}
            </span>
            <span>
              {groups.length} {groups.length === 1 ? 'grupo' : 'grupos'} · {agents} agentes · {p.recommendedGenerations} {pluralTime(p.rules.vocab.timeLabel, p.recommendedGenerations)}
            </span>
          </div>
        </button>
        {p.custom && (
          <button type="button" className="cz-card-del" title="Apagar" onClick={() => handleDeleteCustom(p)}>
            <Trash2 size={13} />
          </button>
        )}
      </div>
    );
  };

  const featured = PRESETS.find((p) => p.id === 'sistemas-vale');

  const stepScenario = (
    <div className="cz-step">
      {featured && (
        <section className="cz-hero">
          <video src={islandVideo} poster={islandPoster} autoPlay muted loop playsInline aria-hidden="true" />
          <div className="cz-hero-text">
            <h3>{featured.name}</h3>
            <p>Cada sociedade planta, negocia e guerreia do seu jeito. Mude uma regra e veja quem cresce.</p>
            <div className="cz-hero-actions">
              <button type="button" className="cz-start" onClick={() => onStart(cloneConfig(configFromPreset(featured, draft.ai)))}>
                <Play size={15} /> Jogar agora
              </button>
              <button type="button" className="cz-hero-alt" onClick={() => { loadPreset(featured); setStep(2); }}>
                Ajustar regras
              </button>
            </div>
          </div>
        </section>
      )}
      <section className="cz-section">
        <div className="cz-section-head">
          <div>
            <h3>Começar do zero</h3>
            <p>Escolha o que simular; você monta a população e as regras nos próximos passos.</p>
          </div>
          <button type="button" className="btn-secondary-sm" onClick={() => fileRef.current?.click()}>
            <Upload size={13} /> Importar JSON
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => void handleImport(e.target.files?.[0])}
          />
        </div>
        <div className="cz-scratch-grid">
          {SCENARIO_ORDER.map((s) => {
            const Icon = SCENARIO_ICON[s];
            return (
              <button key={s} type="button" className="cz-scratch" style={{ ['--tone' as string]: SCENARIO_TONE[s] }} onClick={() => startFromScratch(s)}>
                <span className="cz-card-icon">
                  <Icon size={16} />
                </span>
                <strong>{SCENARIO_INFO[s].label}</strong>
                <small>{SCENARIO_INFO[s].summary}</small>
              </button>
            );
          })}
        </div>
      </section>

      {presetsByCategory.map((cat) => (
        <section key={cat.id} className="cz-section">
          <div className="cz-section-head">
            <div>
              <h3>{cat.label}</h3>
              <p>{cat.blurb}</p>
            </div>
          </div>
          <div className="cz-card-grid">{cat.items.map(renderPresetCard)}</div>
        </section>
      ))}
    </div>
  );

  // ---------------------------------------------------------------- Passo 2
  const suggestedKeys = SUGGESTED[scenario];
  const otherKeys = Object.keys(DEFAULT_SPECIES_LIBRARY).filter((k) => !suggestedKeys.includes(k));
  const libraryChip = (key: string) => {
    const e = DEFAULT_SPECIES_LIBRARY[key];
    return (
      <button key={key} type="button" className="cz-lib-chip" title={e.shortDesc} onClick={() => addGroup(libraryGroup(key, 10))}>
        <i style={{ backgroundColor: e.color }} />
        <span>
          <strong>{e.name}</strong>
          <small>{e.shortDesc}</small>
        </span>
        {e.behavior === 'ai-agent' && <Bot size={12} />}
      </button>
    );
  };

  const stepPopulation = (
    <div className="cz-step cz-two-col">
      <aside className="cz-side">
        <div className="cz-total-card">
          <div>
            <span className="cz-total-num">{totalAgents}</span>
            <span className="cz-total-lbl">agentes no início</span>
          </div>
          <div className="cz-total-sub">
            {active.length} {active.length === 1 ? vocab.groupLabel.toLowerCase() : vocab.groupLabelPlural.toLowerCase()} ativos · máx.{' '}
            {draft.rules.maxPopulation}
          </div>
          <div className="cz-bar">
            {active.map((s) => (
              <i key={s.id} style={{ flexGrow: s.initialCount, backgroundColor: s.color }} title={`${s.name}: ${s.initialCount}`} />
            ))}
          </div>
          <div className="cz-chip-row">
            <button type="button" className="mini-chip" onClick={() => scaleCounts(0.5)}>
              ×½
            </button>
            <button type="button" className="mini-chip" onClick={() => scaleCounts(2)}>
              ×2
            </button>
            <button
              type="button"
              className="mini-chip"
              onClick={() => {
                const n = Math.max(1, Math.round(totalAgents / Math.max(1, active.length)));
                setSpecies(draft.species.map((s) => (s.enabled ? { ...s, initialCount: n } : s)));
              }}
            >
              Igualar
            </button>
          </div>
        </div>

        <div className="cz-side-block">
          <div className="cz-side-title">Adicionar do catálogo</div>
          <div className="cz-lib-list">{suggestedKeys.map(libraryChip)}</div>
          <button type="button" className="cz-link" onClick={() => setShowAllLibrary(!showAllLibrary)}>
            {showAllLibrary ? 'Esconder outros' : `Ver outros (${otherKeys.length})`}
          </button>
          {showAllLibrary && <div className="cz-lib-list">{otherKeys.map(libraryChip)}</div>}
        </div>

        <div className="cz-side-block">
          <div className="cz-side-title">Adicionar grupo de IA</div>
          <div className="cz-fam-grid">
            {(['codex', 'claude', 'gemini', 'grok'] as MainFamily[]).map((f) => (
              <button
                key={f}
                type="button"
                className="cz-fam-add"
                style={{ ['--fam' as string]: AI_FAMILY_INFO[f].color }}
                onClick={() =>
                  addGroup(
                    aiGroup(f, 5, {
                      aiModel: pickFamilyModel(models, f),
                      ...(scenario === 'politics' ? { platform: { ...(DEFAULT_SPECIES_LIBRARY.desenvolvimentistas.platform ?? { name: 'Plataforma', taxRate: 0.25, redistribution: 0.2, favoritism: 0, enforcement: 0.5 }) } } : {}),
                      ...(scenario === 'debate' ? { persuasion: 0.6, stubbornness: 0.35, stance: 'defina a posição deste grupo' } : {}),
                    }),
                  )
                }
              >
                <i />
                <strong>{AI_FAMILY_INFO[f].label.replace(/ \(.*\)$/, '')}</strong>
                <small>{AI_FAMILY_INFO[f].hint}</small>
              </button>
            ))}
          </div>
        </div>
      </aside>

      <div className="cz-main">
        <SpeciesTab
          mode="draft"
          species={draft.species}
          availableModels={models}
          defaultAiModel={effectiveDefault}
          onUpdateSpecies={setSpecies}
          scenario={scenario}
          vocab={vocab}
        />
      </div>
    </div>
  );

  // ---------------------------------------------------------------- Passo 3
  const stepRules = (
    <div className="cz-step">
      <section className="cz-section">
        <div className="cz-section-head">
          <div>
            <h3>Mecânica</h3>
            <p>Troque o tipo de simulação mantendo a população; o vocabulário volta ao padrão do novo cenário.</p>
          </div>
        </div>
        <div className="cz-seg">
          {SCENARIO_ORDER.map((s) => {
            const Icon = SCENARIO_ICON[s];
            return (
              <button
                key={s}
                type="button"
                className={scenario === s ? 'is-on' : ''}
                style={{ ['--tone' as string]: SCENARIO_TONE[s] }}
                onClick={() => s === 'debate' ? setMesa({}) : scenario !== s && setRules(switchScenario(draft.rules, s))}
              >
                <Icon size={14} /> {SCENARIO_INFO[s].label}
              </button>
            );
          })}
        </div>
        <div className="cz-explain">{SCENARIO_INFO[scenario].summary}</div>
        <div className="cz-run-length">
          <label className="cz-field">
            Duração ({pluralTime(draft.rules.vocab.timeLabel, 2)})
            <input
              type="number"
              min={1}
              max={MAX_GENERATIONS}
              value={draft.generations ?? 120}
              onChange={(e) => setDraft((d) => ({ ...d, generations: clampGenerations(Number(e.target.value) || 1) }))}
            />
          </label>
          <label className="cz-field">
            Semente
            <span className="cz-seed-row">
              <input
                type="number"
                min={0}
                placeholder="sorteada"
                value={draft.rules.seed ?? ''}
                onChange={(e) => {
                  const v = e.target.value.trim();
                  const next = { ...draft.rules };
                  if (v === '') delete next.seed;
                  else next.seed = Math.max(0, Math.floor(Number(v) || 0));
                  setRules(next);
                }}
              />
              <button
                type="button"
                className="btn-secondary-sm"
                title="Sortear uma semente fixa"
                onClick={() => setRules({ ...draft.rules, seed: Math.floor(Math.random() * 1e6) })}
              >
                Sortear
              </button>
            </span>
          </label>
          <p className="cz-muted">
            O relógio pausa ao chegar na duração (dá para continuar depois). Com semente fixa, a mesma configuração repete a mesma história.
          </p>
        </div>
      </section>
      <RulesTab rules={draft.rules} onChangeRules={setRules} mode="draft" speciesForRuling={draft.species} />
    </div>
  );

  // ---------------------------------------------------------------- Passo 4
  const routerValue = draft.ai.routerId || aiStatus?.routerId || '';
  const modelList = modelsOrFallback(models);

  const stepAi = (
    <div className="cz-step">
      <section className="cz-section">
        <div className="cz-ai-top">
          <label className="cz-switch">
            <input type="checkbox" checked={draft.ai.enabled} onChange={(e) => setAi({ enabled: e.target.checked })} />
            <span className="cz-switch-track" />
            <span>
              <strong>Chamar modelos de IA de verdade</strong>
              <small>Desligado, os grupos de IA decidem por uma regra local (rápido e sem custo).</small>
            </span>
          </label>
          <button
            type="button"
            className="btn-secondary-sm"
            onClick={() => {
              setRefreshing(true);
              onRefreshAi();
            }}
          >
            <RefreshCw size={13} className={refreshing ? 'cz-spin' : ''} /> Atualizar
          </button>
        </div>

        {aiStatus === null ? (
          <div className="cz-status is-wait">
            <LoaderCircle size={15} className="cz-spin" /> Consultando o servidor de IA...
          </div>
        ) : !aiStatus.ok ? (
          <div className="cz-status is-off">
            <CircleAlert size={15} /> Servidor de IA fora do ar{aiStatus.error ? ` (${aiStatus.error})` : ''}. Dá para configurar
            assim mesmo: os grupos de IA usam a regra local até ele voltar.
          </div>
        ) : (
          <div className="cz-status is-ok">
            <CircleCheck size={15} /> Servidor de IA respondendo · {aiStatus.models.length} modelos disponíveis
          </div>
        )}
      </section>

      <div className="cz-ai-grid">
        <section className="cz-section">
          <h3>Roteador</h3>
          {aiStatus && aiStatus.routers.length > 0 ? (
            <>
              <select className="cz-select" value={routerValue} onChange={(e) => setAi({ routerId: e.target.value })}>
                {aiStatus.routers.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} · {r.host}
                  </option>
                ))}
              </select>
              <small className="cz-hint">Depois de trocar, use Atualizar para conferir canais e modelos.</small>
            </>
          ) : (
            <small className="cz-hint">Sem lista de roteadores: será usado o padrão do servidor.</small>
          )}

          <h3 className="cz-mt">Canais</h3>
          {aiStatus && aiStatus.channels.length > 0 ? (
            <ul className="cz-channels">
              {aiStatus.channels.map((c) => (
                <li key={c.id}>
                  <i className={c.ok ? 'is-ok' : 'is-off'} />
                  <strong>{c.label}</strong>
                  <small>{c.detail}</small>
                </li>
              ))}
            </ul>
          ) : (
            <small className="cz-hint">Nenhum canal informado.</small>
          )}

          <h3 className="cz-mt">Modelo padrão</h3>
          <small className="cz-hint">Usado pelos grupos de IA que não fixaram um modelo próprio.</small>
          <input
            className="cz-text"
            type="text"
            value={draft.ai.defaultModel}
            placeholder={aiStatus?.defaultModel ? `Padrão do servidor: ${aiStatus.defaultModel}` : 'Ex.: cc/claude-haiku-5-5'}
            onChange={(e) => setAi({ defaultModel: e.target.value.trim() })}
          />
        </section>

        <section className="cz-section">
          <h3>Modelos por família</h3>
          {!models.length && <small className="cz-hint">Lista do servidor indisponível; mostrando os padrões de cada família.</small>}
          <div className="cz-fam-blocks">
            {AI_FAMILY_ORDER.map((f) => {
              const items = modelList.filter((m) => m.family === f);
              if (!items.length) return null;
              const info = AI_FAMILY_INFO[f];
              const selectedInFamily = effectiveDefault && familyOfModel(effectiveDefault) === f && items.some((m) => m.id === effectiveDefault);
              const testModel = selectedInFamily
                ? effectiveDefault
                : aiStatus?.familyDefaults[f] || (f !== 'outros' ? pickFamilyModel(models, f) : items[0].id) || AI_FAMILY_DEFAULT_MODEL.claude;
              const t = tests[f];
              return (
                <div key={f} className="cz-fam-block" style={{ ['--fam' as string]: info.color }}>
                  <div className="cz-fam-head">
                    <span className="cz-fam-name">
                      <i /> {info.label}
                    </span>
                    <small>{info.hint}</small>
                    <button type="button" className="mini-chip" disabled={t?.loading} onClick={() => void runTest(f, testModel)} title={`Testar ${testModel}`}>
                      {t?.loading ? <LoaderCircle size={12} className="cz-spin" /> : 'Testar'}
                    </button>
                  </div>
                  <div className="cz-model-list">
                    {items.map((m) => (
                      <label key={m.id} className={`cz-model ${effectiveDefault === m.id ? 'is-on' : ''}`}>
                        <input type="radio" name="cz-default-model" checked={effectiveDefault === m.id} onChange={() => setAi({ defaultModel: m.id })} />
                        <span>
                          <strong>
                            {m.label}
                            {aiStatus?.familyDefaults[f] === m.id && <em className="cz-rec">padrão rápido</em>}
                          </strong>
                          <small>
                            {m.id}
                            {m.note ? ` · ${m.note}` : ''}
                          </small>
                        </span>
                      </label>
                    ))}
                  </div>
                  {t?.result && (
                    <div className={`cz-test ${t.result.ok ? 'is-ok' : 'is-off'}`}>
                      {t.result.ok ? <CircleCheck size={13} /> : <CircleAlert size={13} />}
                      <span>
                        <strong>{t.result.model}</strong> · {t.result.ms} ms
                        {t.result.ok ? (t.result.say ? ` · “${t.result.say}”` : '') : ` · ${t.result.error ?? 'falhou'}`}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );

  // ---------------------------------------------------------------- Passo 5
  const stepSummary = (
    <div className="cz-step">
      <section className="cz-section">
        <div className="cz-name-row">
          <label className="cz-field cz-grow">
            Nome desta simulação
            <input type="text" value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} placeholder="Ex.: Eleição das IAs, versão 2" />
          </label>
          <label className="cz-field cz-grow">
            Frase de apresentação (para Meus cenários)
            <input type="text" value={saveTagline} onChange={(e) => setSaveTagline(e.target.value)} placeholder={SCENARIO_INFO[scenario].summary} />
          </label>
        </div>
        <div className="cz-chip-row">
          <button type="button" className="btn-secondary-sm" onClick={handleSave}>
            <Save size={13} /> Salvar como meu cenário
          </button>
          <button type="button" className="btn-secondary-sm" onClick={() => downloadText(`colonia-zero-${slugify(draft.name)}.json`, exportConfigJson(draft))}>
            <Download size={13} /> Exportar JSON
          </button>
        </div>
      </section>

      {warnings.length > 0 && (
        <div className="cz-warnings">
          {warnings.map((w) => (
            <div key={w}>
              <CircleAlert size={13} /> {w}
            </div>
          ))}
        </div>
      )}

      <div className="cz-ai-grid">
        <section className="cz-section">
          <h3 className="cz-sum-title">
            {(() => {
              const Icon = SCENARIO_ICON[scenario];
              return <Icon size={15} />;
            })()}
            {SCENARIO_INFO[scenario].label}
          </h3>
          <p className="cz-muted">{SCENARIO_INFO[scenario].summary}</p>
          <dl className="cz-dl">
            <div>
              <dt>Duração</dt>
              <dd>
                {draft.generations ?? 120} {pluralTime(draft.rules.vocab.timeLabel, draft.generations ?? 120)}
              </dd>
            </div>
            {rulesHighlights(draft.rules).map(([k, val]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{val}</dd>
              </div>
            ))}
          </dl>
          <h3 className="cz-mt">IA</h3>
          <dl className="cz-dl">
            <div>
              <dt>Modelos de verdade</dt>
              <dd>{draft.ai.enabled ? 'Ligado' : 'Desligado (regra local)'}</dd>
            </div>
            <div>
              <dt>Modelo padrão</dt>
              <dd>{effectiveDefault || 'padrão do servidor'}</dd>
            </div>
            {routerValue && (
              <div>
                <dt>Roteador</dt>
                <dd>{aiStatus?.routers.find((r) => r.id === routerValue)?.name ?? routerValue}</dd>
              </div>
            )}
            <div>
              <dt>Servidor</dt>
              <dd>{aiStatus === null ? 'consultando' : aiOnline ? 'online' : 'offline'}</dd>
            </div>
          </dl>
        </section>

        <section className="cz-section">
          <h3>
            {vocab.groupLabelPlural} · {totalAgents} agentes
          </h3>
          <ul className="cz-sum-groups">
            {draft.species.map((s) => {
              const model = s.behavior === 'ai-agent' ? s.aiModel || effectiveDefault : '';
              const fam = model ? familyOfModel(model) : null;
              const on = s.enabled && s.initialCount > 0;
              return (
                <li key={s.id} className={on ? '' : 'is-off'}>
                  <i style={{ backgroundColor: s.color }} />
                  <div>
                    <div className="cz-sum-line">
                      <strong>{s.name}</strong>
                      <span className="cz-count">{on ? s.initialCount : 'fora'}</span>
                    </div>
                    <small>
                      {labels[s.behavior]}
                      {s.behavior === 'generous-tft' ? ` · perdoa ${Math.round((s.forgiveProb ?? 0.33) * 100)}%` : ''}
                      {s.behavior === 'random' ? ` · ${Math.round((s.cooperateProb ?? 0.5) * 100)}% ${vocab.coopLabel.toLowerCase()}` : ''}
                    </small>
                    {fam && model && (
                      <small className="cz-fam-inline" style={{ ['--fam' as string]: AI_FAMILY_INFO[fam].color }}>
                        <i /> {model}
                      </small>
                    )}
                    {s.stance && <small className="cz-muted">“{s.stance}”</small>}
                    {scenario === 'debate' && (
                      <small className="cz-muted">
                        argumento {Math.round((s.persuasion ?? 0.5) * 100)}% · teimosia {Math.round((s.stubbornness ?? 0.3) * 100)}%
                        {s.initialConviction !== undefined ? ` · convicção ${Math.round(s.initialConviction * 100)}%` : ''}
                      </small>
                    )}
                    {scenario === 'politics' && s.platform && (
                      <small className="cz-muted">
                        {s.platform.name}: {describePlatform(s.platform)}
                      </small>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );

  if (mesa) return <DebateRoom initialTopic={mesa.topic} onExit={() => setMesa(null)} />;
  const stepViews = [stepScenario, stepPopulation, stepRules, stepAi, stepSummary];
  const HeaderIcon = SCENARIO_ICON[scenario];

  return (
    <div className="cz-overlay" role="dialog" aria-modal="true" aria-label="Configurar simulação">
      <div className="cz-panel">
        <header className="cz-header">
          <div className="cz-title">
            <span className="cz-logo">
              <HeaderIcon size={18} />
            </span>
            <div>
              <h2>Colônia Zero · Nova simulação</h2>
              <p>
                {draft.name || 'Sem nome'} · {SCENARIO_INFO[scenario].label}
              </p>
            </div>
          </div>
          {onCancel && (
            <button type="button" className="cz-close" onClick={onCancel} title="Fechar (Esc)">
              <X size={18} />
            </button>
          )}
        </header>

        <nav className="cz-stepper">
          {STEPS.map((s, i) => (
            <button key={s.id} type="button" className={`${i === step ? 'is-on' : ''} ${i < step ? 'is-done' : ''}`} onClick={() => setStep(i)}>
              <span className="cz-step-num">{i + 1}</span>
              <span className="cz-step-lbl">{s.label}</span>
            </button>
          ))}
        </nav>

        <div className="cz-body" ref={bodyRef}>
          {stepViews[step]}
        </div>

        <footer className="cz-footer">
          <div className="cz-foot-nav">
            <button type="button" className="btn-secondary-sm" disabled={step === 0} onClick={() => setStep(step - 1)}>
              <ArrowLeft size={13} /> Voltar
            </button>
            {step < STEPS.length - 1 && (
              <button type="button" className="btn-secondary-sm" onClick={() => setStep(step + 1)}>
                {STEPS[step + 1].label} <ArrowRight size={13} />
              </button>
            )}
          </div>
          <div className="cz-foot-info">
            <span className="cz-dots">
              {active.slice(0, 8).map((s) => (
                <i key={s.id} style={{ backgroundColor: s.color }} />
              ))}
            </span>
            {active.length} {active.length === 1 ? 'grupo' : 'grupos'} · {totalAgents} agentes
            {aiGroups.length > 0 && (
              <span className={`cz-ai-pill ${draft.ai.enabled ? '' : 'is-off'}`}>
                <Bot size={12} /> {aiGroups.length} IA{draft.ai.enabled ? '' : ' (desligada)'}
              </span>
            )}
          </div>
          <button type="button" className={`cz-start ${canStart ? '' : 'is-blocked'}`} onClick={handleStart}>
            <Play size={15} /> Iniciar simulação
          </button>
        </footer>

        {toast && <div className={`cz-toast ${toast.tone === 'err' ? 'is-err' : ''}`}>{toast.text}</div>}
      </div>
    </div>
  );
}
