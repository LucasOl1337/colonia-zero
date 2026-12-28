import { useEffect, useMemo, useRef, useState, type JSX } from 'react';
import {
  Bot,
  CircleAlert,
  CircleCheck,
  Download,
  LoaderCircle,
  MessagesSquare,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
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
  clampGenerations,
  configFromPreset,
  deleteCustomScenario,
  exportConfigJson,
  importConfigJson,
  listCustomScenarios,
  MAX_GENERATIONS,
  saveCustomScenario,
} from '../engine/configStore';
import { aiGroup, DEFAULT_SPECIES_LIBRARY, PRESETS, PRESET_CATEGORIES } from '../engine/presets';
import {
  describePlatform,
  hasFixedPopulation,
  makeRules,
  normalizeRules,
  REGIME_INFO,
  SCENARIO_INFO,
  switchScenario,
  usesWealth,
} from '../engine/scenarios';
import type { PresetCategory, PresetConfig, ScenarioId, SimulationRules, SpeciesConfig } from '../engine/types';
import { pluralTime } from '../engine/runHistory';
import { RulesTab } from './RulesTab';
import { DebateRoom } from './DebateRoom';
import { behaviorLabels, modelsOrFallback, pickFamilyModel, SpeciesTab } from './SpeciesTab';
import './setup.css';
import islandVideo from '../assets/ilha.mp4';
import islandPoster from '../assets/ilha.jpg';

export interface SetupWizardProps {
  initial: SimConfig;
  aiStatus: AiStatus | null;
  onRefreshAi: () => void;
  onStart: (config: SimConfig) => void;
  onCancel?: () => void;
}

type MainFamily = Exclude<AiFamily, 'outros'>;
type WizardMode = 'explore' | 'custom';
type CustomTab = 'populacao' | 'regras' | 'ia';
type FilterTab = 'destaque' | PresetCategory;

const SCENARIO_ORDER: ScenarioId[] = ['societies', 'food-dilemma', 'economy-100', 'territory', 'politics', 'debate'];

const CATEGORY_TO_SCENARIO: Partial<Record<PresetCategory, ScenarioId>> = {
  sistemas: 'societies',
  cooperacao: 'food-dilemma',
  economia: 'economy-100',
  dominio: 'territory',
  politica: 'politics',
  debate: 'debate',
};

const CURATED_IDS = ['sistemas-quatro', 'mundo-2', 'politica-autocracia', 'dominio-ias'];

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
  debate: [],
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

const SUGGESTED: Record<ScenarioId, string[]> = {
  'food-dilemma': ['bonzinho', 'briguento', 'olho_por_olho', 'generoso', 'pavlov', 'rancoroso', 'ia_diplomata', 'ia_maquiavel'],
  'economy-100': ['bonzinho', 'briguento', 'olho_por_olho', 'generoso', 'pavlov', 'rancoroso', 'ia_maquiavel'],
  territory: ['imperio', 'federacao', 'mercadores', 'nomades', 'ia_diplomata', 'ia_maquiavel'],
  debate: ['pro', 'contra', 'radicais', 'indecisos'],
  politics: ['liberais', 'social_democratas', 'desenvolvimentistas', 'clientelistas', 'cla', 'povo'],
  societies: ['capitalistas', 'comunistas', 'anarquistas', 'nordicos', 'feudais', 'cleptocratas'],
};

const FILTER_LABELS: Array<{ id: FilterTab; label: string }> = [
  { id: 'destaque', label: 'Destaque' },
  { id: 'sistemas', label: 'Sociedades' },
  { id: 'cooperacao', label: 'Cooperação' },
  { id: 'economia', label: 'Economia' },
  { id: 'dominio', label: 'Domínio' },
  { id: 'politica', label: 'Política' },
  { id: 'debate', label: 'Debate' },
  { id: 'ia', label: 'IA ao vivo' },
  { id: 'meus', label: 'Meus' },
];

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
  ];
  if (r.scenario !== 'societies') out.push(['Rodadas', String(r.roundsPerEncounter)]);
  if (!hasFixedPopulation(r.scenario) && r.mutationRate > 0) out.push(['Mutação', `${(r.mutationRate * 100).toFixed(1)}%`]);
  if (r.seed !== undefined) out.push(['Semente', String(r.seed)]);
  if (usesWealth(r.scenario)) out.push(['Saldo inicial', `R$ ${r.economy.initialWealth}`]);
  if (r.scenario === 'territory') out.push(['Domínio em', p(r.territory.dominationPct)]);
  if (r.scenario === 'politics') out.push(['Regime', REGIME_INFO[r.politics.regime].label]);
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
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'cenario'
  );
}

export function SetupWizard(props: SetupWizardProps): JSX.Element {
  const { initial, aiStatus, onRefreshAi, onStart, onCancel } = props;
  const [draft, setDraft] = useState<SimConfig>(() => cloneConfig(initial));
  const [mode, setMode] = useState<WizardMode>('explore');
  const [customTab, setCustomTab] = useState<CustomTab>('populacao');
  const [filter, setFilter] = useState<FilterTab>('destaque');
  const [query, setQuery] = useState('');
  const [mesa, setMesa] = useState<{ topic?: string } | null>(null);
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
  }, [mode, customTab, filter]);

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

  const loadPreset = (p: PresetConfig, launchNow = false) => {
    if (p.rules.scenario === 'debate' && !p.custom) return setMesa({ topic: p.rules.debate.topic });
    const next = configFromPreset(p, draft.ai);
    setDraft(next);
    if (launchNow) onStart(cloneConfig(next));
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
    setMode('custom');
    setCustomTab('populacao');
  };

  const handleImport = async (file: File | undefined) => {
    if (!file) return;
    try {
      const cfg = importConfigJson(await file.text(), draft.ai);
      setDraft(cfg);
      setMode('custom');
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
      setMode('custom');
      setCustomTab('populacao');
      return;
    }
    const cfg = cloneConfig(draft);
    if (!cfg.name.trim()) cfg.name = PRESETS.find((p) => p.id === cfg.presetId)?.name ?? SCENARIO_INFO[cfg.rules.scenario].label;
    onStart(cfg);
  };

  const featured = useMemo(() => PRESETS.find((p) => p.id === 'sistemas-vale') ?? PRESETS[0], []);

  const curated = useMemo(() => {
    const hits = CURATED_IDS.map((id) => PRESETS.find((p) => p.id === id)).filter((p): p is PresetConfig => Boolean(p));
    return hits.length ? hits : PRESETS.slice(1, 5);
  }, []);

  const visiblePresets = useMemo(() => {
    const q = query.trim().toLowerCase();
    const pool = [...customs, ...PRESETS];
    if (q) {
      return pool.filter((p) => `${p.name} ${p.tagline} ${p.badge}`.toLowerCase().includes(q));
    }
    if (filter === 'destaque') return curated;
    if (filter === 'meus') return customs;
    return PRESETS.filter((p) => p.category === filter);
  }, [query, filter, customs, curated]);

  const activeCategoryMeta = filter !== 'destaque' ? PRESET_CATEGORIES.find((c) => c.id === filter) : null;
  const scratchScenario = filter !== 'destaque' ? CATEGORY_TO_SCENARIO[filter] : undefined;

  const warnings: string[] = [];
  if (!canStart) warnings.push('Nenhum grupo ativo com quantidade maior que zero.');
  if (totalAgents > draft.rules.maxPopulation)
    warnings.push(`Total inicial (${totalAgents}) passa do limite (${draft.rules.maxPopulation}).`);
  if (aiGroups.length > 0 && !draft.ai.enabled)
    warnings.push('Há grupos de IA, mas a IA está desligada (vão usar regra local).');
  if (aiGroups.length > 0 && draft.ai.enabled && aiStatus && !aiStatus.ok)
    warnings.push('Servidor de IA offline no momento; grupos de IA usam regra local.');

  const renderCard = (p: PresetConfig) => {
    const groups = p.species.filter((s) => s.enabled && s.initialCount > 0);
    const hasAi = groups.some((s) => s.behavior === 'ai-agent');
    if (p.rules.scenario === 'debate' && !p.custom) {
      return (
        <article className="cz-card" key={p.id}>
          <button type="button" className="cz-card-hit" onClick={() => loadPreset(p)}>
            <div className="cz-card-head">
              <span className="cz-card-name">{p.rules.debate.topic}</span>
              <span className="cz-card-meta">
                <MessagesSquare size={12} /> Mesa
              </span>
            </div>
            <p className="cz-card-tag">Debate direto entre 2 a 4 modelos com tema editável.</p>
          </button>
        </article>
      );
    }
    const selected = draft.presetId === p.id;
    return (
      <article key={p.id} className={`cz-card ${selected ? 'is-selected' : ''}`}>
        <button
          type="button"
          className="cz-card-hit"
          onClick={() => loadPreset(p, false)}
          onDoubleClick={() => loadPreset(p, true)}
        >
          <div className="cz-card-head">
            <span className="cz-card-name">{p.name}</span>
            {hasAi && (
              <span className="cz-card-meta is-ai">
                <Bot size={11} /> IA
              </span>
            )}
          </div>
          <p className="cz-card-tag">{p.tagline}</p>
          <div className="cz-card-foot">
            <span className="cz-dots">
              {groups.slice(0, 6).map((s) => (
                <i key={s.id} style={{ backgroundColor: s.color }} title={s.name} />
              ))}
            </span>
            <span className="cz-card-play" aria-hidden="true">
              {selected ? 'Selecionado' : SCENARIO_INFO[p.rules.scenario]?.label}
            </span>
          </div>
        </button>
        {p.custom && (
          <button type="button" className="cz-card-del" title="Apagar" onClick={() => handleDeleteCustom(p)}>
            <Trash2 size={13} />
          </button>
        )}
      </article>
    );
  };

  // -------------------- Explorar --------------------
  const exploreView = (
    <div className="cz-explore">
      <div className="cz-filter-bar">
        <nav className="cz-cats" aria-label="Categorias">
          {FILTER_LABELS.filter((c) => c.id !== 'meus' || customs.length > 0).map((c) => (
            <button
              key={c.id}
              type="button"
              className={!query && filter === c.id ? 'is-on' : ''}
              onClick={() => {
                setQuery('');
                setFilter(c.id);
              }}
            >
              {c.label}
            </button>
          ))}
        </nav>
        <label className="cz-search">
          <Search size={14} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar cenário…"
            aria-label="Buscar cenário"
          />
        </label>
      </div>

      {!query && filter === 'destaque' && featured && (
        <section className="cz-hero">
          <video src={islandVideo} poster={islandPoster} autoPlay muted loop playsInline aria-hidden="true" />
          <div className="cz-hero-scrim" />
          <div className="cz-hero-content">
            <span className="cz-hero-kicker">Simulação em destaque</span>
            <h3>{featured.name}</h3>
            <p>Capitalismo, plano central e comunas disputando um vale fértil — veja lavradores, comércio, guerras e fome evoluírem no mapa vivo.</p>
            <div className="cz-hero-actions">
              <button
                type="button"
                className="cz-btn-primary"
                onClick={() => onStart(cloneConfig(configFromPreset(featured, draft.ai)))}
              >
                <Play size={15} /> Iniciar agora
              </button>
              <button
                type="button"
                className="cz-btn-ghost"
                onClick={() => {
                  loadPreset(featured);
                  setMode('custom');
                  setCustomTab('regras');
                }}
              >
                <SlidersHorizontal size={14} /> Personalizar regras
              </button>
            </div>
          </div>
        </section>
      )}

      <section className="cz-catalog">
        <div className="cz-catalog-head">
          <div>
            <h4>
              {query
                ? `Resultados para “${query}”`
                : filter === 'destaque'
                  ? 'Outros mundos para experimentar'
                  : activeCategoryMeta?.label ?? 'Cenários'}
            </h4>
            {!query && activeCategoryMeta && <p>{activeCategoryMeta.blurb}</p>}
          </div>
          {!query && scratchScenario && (
            <button type="button" className="cz-btn-subtle" onClick={() => startFromScratch(scratchScenario)}>
              <Plus size={13} /> Do zero em {SCENARIO_INFO[scratchScenario].label}
            </button>
          )}
        </div>

        {visiblePresets.length === 0 ? (
          <div className="cz-empty">Nenhum cenário encontrado. Tente outro termo ou crie um do zero em Personalizar.</div>
        ) : (
          <div className="cz-card-grid">{visiblePresets.map(renderCard)}</div>
        )}
      </section>
    </div>
  );

  // -------------------- Personalizar --------------------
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

  const routerValue = draft.ai.routerId || aiStatus?.routerId || '';
  const modelList = modelsOrFallback(models);

  const customView = (
    <div className="cz-custom">
      <div className="cz-subtabs" role="tablist">
        <button type="button" className={customTab === 'populacao' ? 'is-on' : ''} onClick={() => setCustomTab('populacao')}>
          População ({totalAgents})
        </button>
        <button type="button" className={customTab === 'regras' ? 'is-on' : ''} onClick={() => setCustomTab('regras')}>
          Regras e mecânica
        </button>
        <button type="button" className={customTab === 'ia' ? 'is-on' : ''} onClick={() => setCustomTab('ia')}>
          IA e salvar
        </button>
      </div>

      {warnings.length > 0 && (
        <div className="cz-warnings">
          {warnings.map((w) => (
            <div key={w}>
              <CircleAlert size={13} /> {w}
            </div>
          ))}
        </div>
      )}

      {customTab === 'populacao' && (
        <div className="cz-two-col">
          <aside className="cz-side">
            <div className="cz-total-card">
              <div>
                <span className="cz-total-num">{totalAgents}</span>
                <span className="cz-total-lbl">agentes iniciais</span>
              </div>
              <div className="cz-total-sub">
                {active.length} {active.length === 1 ? vocab.groupLabel.toLowerCase() : vocab.groupLabelPlural.toLowerCase()} · limite {draft.rules.maxPopulation}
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
                          ...(scenario === 'politics'
                            ? {
                                platform: {
                                  ...(DEFAULT_SPECIES_LIBRARY.desenvolvimentistas.platform ?? {
                                    name: 'Plataforma',
                                    taxRate: 0.25,
                                    redistribution: 0.2,
                                    favoritism: 0,
                                    enforcement: 0.5,
                                  }),
                                },
                              }
                            : {}),
                          ...(scenario === 'debate' ? { persuasion: 0.6, stubbornness: 0.35, stance: 'defina a posição deste grupo' } : {}),
                        }),
                      )
                    }
                  >
                    <i />
                    <strong>{AI_FAMILY_INFO[f].label.replace(/ \(.*\)$/, '')}</strong>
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
      )}

      {customTab === 'regras' && (
        <div className="cz-step">
          <section className="cz-section">
            <div className="cz-section-head">
              <div>
                <h3>Modo de simulação</h3>
                <p>{SCENARIO_INFO[scenario].summary}</p>
              </div>
            </div>
            <div className="cz-seg">
              {SCENARIO_ORDER.map((s) => (
                <button
                  key={s}
                  type="button"
                  className={scenario === s ? 'is-on' : ''}
                  onClick={() => (s === 'debate' ? setMesa({}) : scenario !== s && setRules(switchScenario(draft.rules, s)))}
                >
                  {SCENARIO_INFO[s].label}
                </button>
              ))}
            </div>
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
                    onClick={() => setRules({ ...draft.rules, seed: Math.floor(Math.random() * 1e6) })}
                  >
                    Sortear
                  </button>
                </span>
              </label>
            </div>
          </section>
          <RulesTab rules={draft.rules} onChangeRules={setRules} mode="draft" speciesForRuling={draft.species} />
        </div>
      )}

      {customTab === 'ia' && (
        <div className="cz-step">
          <section className="cz-section">
            <div className="cz-name-row">
              <label className="cz-field cz-grow">
                Nome da simulação
                <input type="text" value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} placeholder="Ex.: Vale sem guerra" />
              </label>
              <label className="cz-field cz-grow">
                Descrição curta (opcional)
                <input type="text" value={saveTagline} onChange={(e) => setSaveTagline(e.target.value)} placeholder={SCENARIO_INFO[scenario].summary} />
              </label>
            </div>
            <div className="cz-chip-row">
              <button type="button" className="btn-secondary-sm" onClick={handleSave}>
                <Save size={13} /> Salvar em Meus cenários
              </button>
              <button type="button" className="btn-secondary-sm" onClick={() => downloadText(`colonia-zero-${slugify(draft.name)}.json`, exportConfigJson(draft))}>
                <Download size={13} /> Exportar JSON
              </button>
              <div className="cz-summary-pills">
                {rulesHighlights(draft.rules).map(([k, val]) => (
                  <span key={k}>
                    {k}: <strong>{val}</strong>
                  </span>
                ))}
              </div>
            </div>
          </section>

          <section className="cz-section">
            <div className="cz-ai-top">
              <label className="cz-switch">
                <input type="checkbox" checked={draft.ai.enabled} onChange={(e) => setAi({ enabled: e.target.checked })} />
                <span className="cz-switch-track" />
                <span>
                  <strong>Usar modelos de IA ao vivo</strong>
                  <small>Desligado, os grupos de IA seguem regra local sem latência.</small>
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
                <LoaderCircle size={14} className="cz-spin" /> Consultando servidor de IA…
              </div>
            ) : !aiStatus.ok ? (
              <div className="cz-status is-off">
                <CircleAlert size={14} /> Servidor de IA indisponível{aiStatus.error ? ` (${aiStatus.error})` : ''}.
              </div>
            ) : (
              <div className="cz-status is-ok">
                <CircleCheck size={14} /> {aiStatus.models.length} modelos disponíveis
              </div>
            )}

            <div className="cz-ai-grid">
              <div className="cz-ai-col">
                {aiStatus && aiStatus.routers.length > 0 && (
                  <label className="cz-field">
                    Roteador
                    <select className="cz-select" value={routerValue} onChange={(e) => setAi({ routerId: e.target.value })}>
                      {aiStatus.routers.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} · {r.host}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="cz-field">
                  Modelo padrão
                  <input
                    className="cz-text"
                    type="text"
                    value={draft.ai.defaultModel}
                    placeholder={aiStatus?.defaultModel || 'cc/claude-haiku-5-5'}
                    onChange={(e) => setAi({ defaultModel: e.target.value.trim() })}
                  />
                </label>
                <ul className="cz-sum-groups">
                  {draft.species
                    .filter((s) => s.enabled && s.initialCount > 0)
                    .map((s) => (
                      <li key={s.id}>
                        <i style={{ backgroundColor: s.color }} />
                        <div>
                          <div className="cz-sum-line">
                            <strong>{s.name}</strong>
                            <span className="cz-count">{s.initialCount}</span>
                          </div>
                          <small>
                            {labels[s.behavior]}
                            {scenario === 'politics' && s.platform ? ` · ${describePlatform(s.platform)}` : ''}
                          </small>
                        </div>
                      </li>
                    ))}
                </ul>
              </div>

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
                        <button type="button" className="mini-chip" disabled={t?.loading} onClick={() => void runTest(f, testModel)}>
                          {t?.loading ? <LoaderCircle size={12} className="cz-spin" /> : 'Testar'}
                        </button>
                      </div>
                      <div className="cz-model-list">
                        {items.map((m) => (
                          <label key={m.id} className={`cz-model ${effectiveDefault === m.id ? 'is-on' : ''}`}>
                            <input type="radio" name="cz-default-model" checked={effectiveDefault === m.id} onChange={() => setAi({ defaultModel: m.id })} />
                            <span>
                              <strong>{m.label}</strong>
                              <small>{m.id}</small>
                            </span>
                          </label>
                        ))}
                      </div>
                      {t?.result && (
                        <div className={`cz-test ${t.result.ok ? 'is-ok' : 'is-off'}`}>
                          {t.result.ok ? <CircleCheck size={13} /> : <CircleAlert size={13} />}
                          <span>
                            {t.result.ms} ms · {t.result.ok ? t.result.say || 'ok' : t.result.error ?? 'falhou'}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );

  if (mesa) return <DebateRoom initialTopic={mesa.topic} onExit={() => setMesa(null)} />;

  return (
    <div className="cz-overlay" role="dialog" aria-modal="true" aria-label="Escolher simulação">
      <div className="cz-panel">
        <header className="cz-header">
          <div className="cz-brand">
            <span className="cz-brand-mark" aria-hidden="true" />
            <h2>Colônia Zero</h2>
          </div>

          <div className="cz-mode-switch" role="tablist">
            <button type="button" className={mode === 'explore' ? 'is-on' : ''} onClick={() => setMode('explore')}>
              Explorar mundos
            </button>
            <button type="button" className={mode === 'custom' ? 'is-on' : ''} onClick={() => setMode('custom')}>
              Personalizar
            </button>
          </div>

          <div className="cz-header-actions">
            <button type="button" className="cz-btn-subtle" onClick={() => fileRef.current?.click()} title="Importar configuração JSON">
              <Upload size={13} /> Importar
            </button>
            <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={(e) => void handleImport(e.target.files?.[0])} />
            {onCancel && (
              <button type="button" className="cz-close" onClick={onCancel} title="Voltar para a cena (Esc)">
                <X size={17} />
              </button>
            )}
          </div>
        </header>

        <div className="cz-body" ref={bodyRef}>
          {mode === 'explore' ? exploreView : customView}
        </div>

        <footer className="cz-footer">
          <div className="cz-foot-info">
            <span className="cz-dots">
              {active.slice(0, 7).map((s) => (
                <i key={s.id} style={{ backgroundColor: s.color }} />
              ))}
            </span>
            <strong className="cz-foot-name">{draft.name || SCENARIO_INFO[scenario].label}</strong>
            <span className="cz-foot-meta">
              {active.length} {active.length === 1 ? 'grupo' : 'grupos'} · {totalAgents} agentes
            </span>
            {aiGroups.length > 0 && (
              <span className={`cz-ai-pill ${draft.ai.enabled ? '' : 'is-off'}`}>
                <Bot size={12} /> {aiGroups.length} IA
              </span>
            )}
          </div>

          <div className="cz-foot-actions">
            {mode === 'explore' && (
              <button type="button" className="cz-btn-subtle" onClick={() => setMode('custom')}>
                <SlidersHorizontal size={13} /> Ajustar
              </button>
            )}
            <button type="button" className={`cz-btn-primary ${canStart ? '' : 'is-blocked'}`} onClick={handleStart}>
              <Play size={15} /> Iniciar simulação
            </button>
          </div>
        </footer>

        {toast && <div className={`cz-toast ${toast.tone === 'err' ? 'is-err' : ''}`}>{toast.text}</div>}
      </div>
    </div>
  );
}
