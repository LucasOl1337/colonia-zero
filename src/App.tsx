import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Camera,
  ChevronRight,
  Eye,
  EyeOff,
  FastForward,
  Flame,
  FlaskConical,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  StepForward,
  Users,
} from 'lucide-react';
import { AiTab } from './components/AiTab';
import { BatchLabTab } from './components/BatchLabTab';
import { CloseupBoard } from './components/CloseupBoard';
import { PopulationChart } from './components/PopulationChart';
import { RulesTab } from './components/RulesTab';
import { SpeciesTab } from './components/SpeciesTab';
import { fetchAiRouterStatus, requestAiDecisions, type AiRouterStatus } from './engine/aiClient';
import { PRESETS } from './engine/presets';
import { SimulationEngine } from './engine/simulator';
import type {
  AgentState,
  AiThoughtLog,
  GenerationSnapshot,
  SimulationRules,
  SpeciesConfig,
} from './engine/types';
import {
  World3DController,
  type CameraMode,
  type CloseupHudData,
  type FloatingCallout,
} from './scene/worldController';

type SidebarTab = 'species' | 'rules' | 'batch' | 'ai';
type SpeedOption = 0.5 | 1 | 2 | 5 | 20;

const INITIAL_PRESET = PRESETS.find((p) => p.id === 'mundo-4') || PRESETS[0];

export function App() {
  const [presetId, setPresetId] = useState<string>(INITIAL_PRESET.id);
  const [rules, setRules] = useState<SimulationRules>(() => structuredClone(INITIAL_PRESET.rules));
  const [species, setSpecies] = useState<SpeciesConfig[]>(() =>
    structuredClone(INITIAL_PRESET.species),
  );

  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<SpeedOption>(1);
  const [cameraMode, setCameraMode] = useState<CameraMode>('overview');
  const [activeTab, setActiveTab] = useState<SidebarTab>('species');
  const [panelOpen, setPanelOpen] = useState(true);
  const [cleanMode, setCleanMode] = useState(false);
  const [chartCollapsed, setChartCollapsed] = useState(false);
  const [showCloseupBoard, setShowCloseupBoard] = useState(false);

  const [generation, setGeneration] = useState(0);
  const [history, setHistory] = useState<GenerationSnapshot[]>([]);
  const [aiThoughts, setAiThoughts] = useState<AiThoughtLog[]>([]);
  const [selectedAgent, setSelectedAgent] = useState<AgentState | null>(null);
  const [callouts, setCallouts] = useState<FloatingCallout[]>([]);
  const [closeupData, setCloseupData] = useState<CloseupHudData | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  const [routerStatus, setRouterStatus] = useState<AiRouterStatus | null>(null);
  const [liveLlmEnabled, setLiveLlmEnabled] = useState(true);
  const [defaultAiModel, setDefaultAiModel] = useState('cx/gpt-6-luna');
  const [aiBusy, setAiBusy] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<World3DController | null>(null);
  const engineRef = useRef<SimulationEngine>(
    new SimulationEngine(INITIAL_PRESET.rules, INITIAL_PRESET.species),
  );

  const isPlayingRef = useRef(isPlaying);
  const speedRef = useRef(speed);
  const liveLlmRef = useRef(liveLlmEnabled);
  const defaultModelRef = useRef(defaultAiModel);
  const speciesRef = useRef(species);
  const rulesRef = useRef(rules);
  const steppingAiRef = useRef(false);
  const phaseRef = useRef(1);

  isPlayingRef.current = isPlaying;
  speedRef.current = speed;
  liveLlmRef.current = liveLlmEnabled;
  defaultModelRef.current = defaultAiModel;
  speciesRef.current = species;
  rulesRef.current = rules;

  const refreshRouter = useCallback(async () => {
    const status = await fetchAiRouterStatus();
    setRouterStatus(status);
    if (status.defaultModel) {
      setDefaultAiModel((prev) => (status.models.includes(prev) ? prev : status.defaultModel));
    }
  }, []);

  useEffect(() => {
    refreshRouter();
  }, [refreshRouter]);

  // Mount Three.js World3DController once
  useEffect(() => {
    const container = stageRef.current;
    if (!container) return;

    try {
      const world = new World3DController(container);
      worldRef.current = world;

      world.onSelectAgent = (agentId) => {
        if (agentId === null) {
          setSelectedAgent(null);
        } else {
          const found = engineRef.current.agents.find((a) => a.id === agentId) || null;
          setSelectedAgent(found ? { ...found } : null);
        }
      };

      world.onCalloutsUpdate = (nextCallouts, nextCloseup) => {
        setCallouts(nextCallouts);
        setCloseupData(nextCloseup);
      };

      world.configureWorld(rulesRef.current.foodSpots, rulesRef.current.scenario, speciesRef.current);
      world.syncInitialAgents(engineRef.current.agents, speciesRef.current);
      setHistory([...engineRef.current.history]);
      setGeneration(engineRef.current.generation);

      return () => {
        world.dispose();
        worldRef.current = null;
      };
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'WebGL 2 indisponível neste navegador.');
      return undefined;
    }
  }, []);

  const syncAfterStep = useCallback((instant = false) => {
    const eng = engineRef.current;
    setGeneration(eng.generation);
    setHistory([...eng.history]);
    if (eng.recentAiThoughts.length > 0) {
      setAiThoughts([...eng.recentAiThoughts]);
    }
    setSelectedAgent((prev) => {
      if (!prev) return null;
      const updated = eng.agents.find((a) => a.id === prev.id);
      return updated ? { ...updated } : null;
    });
    if (instant) {
      phaseRef.current = 1;
    }
  }, []);

  const advanceOneGeneration = useCallback(
    async (instant = false) => {
      const eng = engineRef.current;
      if (eng.agents.length === 0) {
        setIsPlaying(false);
        return;
      }

      const hasAiSpecies = eng.agents.some(
        (a) => eng.speciesMap.get(a.speciesId)?.behavior === 'ai-agent',
      );

      if (hasAiSpecies && liveLlmRef.current) {
        if (steppingAiRef.current) return;
        steppingAiRef.current = true;
        setAiBusy(true);
        try {
          const frame = await eng.stepGenerationAsync((items) =>
            requestAiDecisions(items, defaultModelRef.current),
          );
          worldRef.current?.applyGenerationFrame(frame, speciesRef.current, instant);
          phaseRef.current = instant ? 1 : 0;
          syncAfterStep(instant);
        } finally {
          steppingAiRef.current = false;
          setAiBusy(false);
        }
        return;
      }

      const frame = eng.stepGenerationSync();
      worldRef.current?.applyGenerationFrame(frame, speciesRef.current, instant);
      phaseRef.current = instant ? 1 : 0;
      syncAfterStep(instant);
    },
    [syncAfterStep],
  );

  // Main simulation clock driven cleanly by rAF
  useEffect(() => {
    let raf = 0;
    let lastTs = performance.now();

    const tick = (ts: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min((ts - lastTs) / 1000, 0.1);
      lastTs = ts;

      if (!isPlayingRef.current) {
        if (phaseRef.current < 1) {
          phaseRef.current = Math.min(1, phaseRef.current + dt * 0.9);
          worldRef.current?.setPhaseProgress(phaseRef.current);
        }
        return;
      }

      if (steppingAiRef.current) return;

      const spd = speedRef.current;
      const eng = engineRef.current;
      const hasAi =
        liveLlmRef.current &&
        eng.agents.some((a) => eng.speciesMap.get(a.speciesId)?.behavior === 'ai-agent');

      if (spd >= 20 && !hasAi) {
        // Turbo mode: run 4 generations per animation frame so 1000 generations fly by!
        let lastFrame = null;
        for (let i = 0; i < 4; i++) {
          if (eng.agents.length === 0) break;
          lastFrame = eng.stepGenerationSync();
        }
        if (lastFrame) {
          worldRef.current?.applyGenerationFrame(lastFrame, speciesRef.current, true);
          syncAfterStep(true);
        } else {
          setIsPlaying(false);
        }
        return;
      }

      const genDuration = spd === 0.5 ? 3.2 : spd === 1 ? 1.85 : spd === 2 ? 1.05 : 0.45;
      phaseRef.current += dt / genDuration;

      if (phaseRef.current >= 1) {
        worldRef.current?.setPhaseProgress(1);
        void advanceOneGeneration(false);
      } else {
        worldRef.current?.setPhaseProgress(phaseRef.current);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [advanceOneGeneration, syncAfterStep]);

  const resetWorld = useCallback(
    (nextRules: SimulationRules, nextSpecies: SpeciesConfig[]) => {
      setIsPlaying(false);
      engineRef.current.updateConfig(nextRules, nextSpecies, true);
      worldRef.current?.configureWorld(nextRules.foodSpots, nextRules.scenario, nextSpecies);
      worldRef.current?.syncInitialAgents(engineRef.current.agents, nextSpecies);
      phaseRef.current = 1;
      setGeneration(0);
      setHistory([...engineRef.current.history]);
      setAiThoughts([]);
      setSelectedAgent(null);
      setCallouts([]);
    },
    [],
  );

  const handleSelectPreset = (id: string) => {
    const found = PRESETS.find((p) => p.id === id);
    if (!found) return;
    setPresetId(id);
    const clonedRules = structuredClone(found.rules);
    const clonedSpecies = structuredClone(found.species);
    setRules(clonedRules);
    setSpecies(clonedSpecies);
    resetWorld(clonedRules, clonedSpecies);
    if (id === 'arena-ia') {
      setActiveTab('ai');
    }
  };

  const handleRulesChange = (nextRules: SimulationRules) => {
    const spotChanged =
      nextRules.foodSpots !== rules.foodSpots || nextRules.scenario !== rules.scenario;
    setRules(nextRules);
    engineRef.current.updateConfig(nextRules, species, false);
    if (spotChanged) {
      worldRef.current?.configureWorld(nextRules.foodSpots, nextRules.scenario, species);
    }
  };

  const handleSpeciesChange = (nextSpecies: SpeciesConfig[]) => {
    setSpecies(nextSpecies);
    engineRef.current.updateConfig(rules, nextSpecies, false);
  };

  const handleInjectLive = (speciesId: string, count: number) => {
    const added = engineRef.current.injectAgents(speciesId, count);
    if (added.length === 0) return;
    setSpecies((prev) =>
      prev.map((s) => (s.id === speciesId ? { ...s, enabled: true } : s)),
    );
    worldRef.current?.syncInitialAgents(engineRef.current.agents, engineRef.current.speciesList);
    setHistory([...engineRef.current.history]);
  };

  const handleCameraChange = (mode: CameraMode) => {
    setCameraMode(mode);
    worldRef.current?.setCameraMode(mode);
    if (mode === 'closeup') {
      setShowCloseupBoard(true);
    }
  };

  // Keyboard shortcuts for smooth YouTube recording & lab operation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        setIsPlaying(false);
        void advanceOneGeneration(false);
      } else if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        resetWorld(rulesRef.current, speciesRef.current);
      } else if (e.key === 'h' || e.key === 'H') {
        e.preventDefault();
        setCleanMode((c) => !c);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [advanceOneGeneration, resetWorld]);

  const latestSnap = history[history.length - 1];
  const liveCounts = latestSnap?.counts || {};
  const activePreset = useMemo(() => PRESETS.find((p) => p.id === presetId), [presetId]);
  const selectedSpecies = selectedAgent
    ? species.find((s) => s.id === selectedAgent.speciesId)
    : undefined;

  return (
    <div className="app-shell">
      <main className="stage-viewport" data-testid="stage-main">
        <div ref={stageRef} className="three-canvas-host" />

        {webglError && (
          <div className="webgl-fallback">
            <h2>WebGL 2 indisponível</h2>
            <p>{webglError}</p>
            <p>O motor populacional e o Lote 200× continuam funcionando normalmente no painel lateral.</p>
          </div>
        )}

        {/* Projected floating 3D callouts (ERRO!, PERDOOU, pensamentos IA) */}
        <div className="callouts-layer" aria-hidden="true">
          {callouts.map((c) => (
            <div
              key={c.id}
              className={`floating-callout tone-${c.tone}`}
              style={{ left: `${c.x}px`, top: `${c.y}px` }}
            >
              {c.label}
            </div>
          ))}
        </div>

        {/* Top-Left Brand + Scenario Switcher + Generation Pill */}
        <header className="hud-top-left">
          <div className="brand-pill">
            <span className="brand-dot" />
            <span className="brand-name">COLÔNIA ZERO</span>
          </div>

          <select
            className="preset-select"
            aria-label="Selecionar mundo preset"
            value={presetId}
            onChange={(e) => handleSelectPreset(e.target.value)}
          >
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <div className="gen-badge">
            <span>{rules.scenario === 'economy-100' ? 'Rodada' : 'Geração'}</span>
            <strong>{generation}</strong>
          </div>
        </header>

        {/* Top-Right Live Stacked Area Chart */}
        <div className="hud-top-right">
          <PopulationChart
            history={history}
            species={species}
            scenario={rules.scenario}
            collapsed={chartCollapsed}
            onToggleCollapse={() => setChartCollapsed((c) => !c)}
          />
        </div>

        {/* Optional Closeup 10-round scoreboard (like the video) */}
        <div className="hud-closeup-anchor">
          <CloseupBoard
            data={closeupData}
            visible={showCloseupBoard}
            onClose={() => setShowCloseupBoard(false)}
          />
        </div>

        {/* Selected creature floating inspector */}
        {selectedAgent && selectedSpecies && !cleanMode && (
          <aside className="hud-card inspector-card">
            <div className="inspector-head">
              <span className="legend-dot" style={{ backgroundColor: selectedSpecies.color }} />
              <strong>
                {selectedSpecies.name} #{selectedAgent.id}
              </strong>
              <button
                type="button"
                className="icon-ghost-btn"
                onClick={() => {
                  setSelectedAgent(null);
                  worldRef.current?.setSelectedAgent(null);
                }}
              >
                ×
              </button>
            </div>
            <div className="inspector-stats">
              <span>Idade: {selectedAgent.age}g</span>
              <span>Coop: {selectedAgent.totalCoops}</span>
              <span>Tomou: {selectedAgent.totalDefects}</span>
              {rules.scenario === 'economy-100' && (
                <span>Saldo: R$ {selectedAgent.wealth.toFixed(0)}</span>
              )}
            </div>
            {selectedAgent.lastThought && (
              <div className="inspector-thought">“{selectedAgent.lastThought}”</div>
            )}
          </aside>
        )}

        {/* Bottom-Center Playback + Camera Dock */}
        <div className="hud-dock">
          <button
            type="button"
            className={`dock-play-btn ${isPlaying ? 'is-playing' : ''}`}
            onClick={() => setIsPlaying((p) => !p)}
            title="Play / Pause (Espaço)"
          >
            {isPlaying ? <Pause size={17} /> : <Play size={17} />}
            <span>{isPlaying ? 'Pausar' : 'Rodar'}</span>
          </button>

          <button
            type="button"
            className="dock-btn"
            onClick={() => {
              setIsPlaying(false);
              void advanceOneGeneration(false);
            }}
            title="Avançar 1 geração (→)"
          >
            <StepForward size={16} />
          </button>

          <button
            type="button"
            className="dock-btn"
            onClick={() => resetWorld(rules, species)}
            title="Reiniciar mundo (R)"
          >
            <RotateCcw size={15} />
          </button>

          <div className="dock-divider" />

          <div className="speed-group" role="group" aria-label="Velocidade">
            {([0.5, 1, 2, 5, 20] as SpeedOption[]).map((v) => (
              <button
                key={v}
                type="button"
                className={`speed-btn ${speed === v ? 'active' : ''}`}
                onClick={() => setSpeed(v)}
                title={v === 20 ? 'Turbo (1.000 gerações rápido)' : `Velocidade ${v}×`}
              >
                {v === 20 ? <FastForward size={13} /> : `${v}×`}
              </button>
            ))}
          </div>

          <div className="dock-divider" />

          <div className="cam-group" role="group" aria-label="Câmera">
            <button
              type="button"
              className={`cam-btn ${cameraMode === 'overview' ? 'active' : ''}`}
              onClick={() => handleCameraChange('overview')}
              title="Visão da ilha"
            >
              Ilha
            </button>
            <button
              type="button"
              className={`cam-btn ${cameraMode === 'closeup' ? 'active' : ''}`}
              onClick={() => handleCameraChange('closeup')}
              title="Close-up numa dupla + placar de rodadas"
            >
              Close
            </button>
            <button
              type="button"
              className={`cam-btn ${cameraMode === 'cinema' ? 'active' : ''}`}
              onClick={() => handleCameraChange('cinema')}
              title="Órbita suave para vídeo"
            >
              <Camera size={13} />
            </button>
          </div>

          <div className="dock-divider" />

          <button
            type="button"
            className="dock-inject-btn"
            onClick={() => handleInjectLive('briguento', 1)}
            title="Soltar +1 Briguento na ilha agora"
          >
            <Flame size={14} /> +1 Briguento
          </button>

          <button
            type="button"
            className={`dock-btn ${cleanMode ? 'active-clean' : ''}`}
            onClick={() => setCleanMode((c) => !c)}
            title="Modo gravação limpo (H)"
          >
            {cleanMode ? <Eye size={15} /> : <EyeOff size={15} />}
          </button>
        </div>

        {/* Toggle button when sidebar is collapsed */}
        {!cleanMode && !panelOpen && (
          <button
            type="button"
            className="sidebar-reopen-btn"
            onClick={() => setPanelOpen(true)}
            title="Abrir laboratório"
          >
            <SlidersHorizontal size={15} /> Lab
          </button>
        )}
      </main>

      {/* Right Control Lab Drawer (hidden in Clean Recording Mode) */}
      {!cleanMode && panelOpen && (
        <aside className="lab-sidebar">
          <div className="sidebar-header">
            <div>
              <div className="sidebar-title">{activePreset?.badge || 'Laboratório'}</div>
              <div className="sidebar-sub">{activePreset?.tagline}</div>
            </div>
            <button
              type="button"
              className="icon-ghost-btn"
              onClick={() => setPanelOpen(false)}
              title="Recolher painel"
            >
              <ChevronRight size={16} />
            </button>
          </div>

          <nav className="sidebar-tabs" aria-label="Módulos do laboratório">
            <button
              type="button"
              className={activeTab === 'species' ? 'active' : ''}
              onClick={() => setActiveTab('species')}
            >
              <Users size={14} /> Espécies
            </button>
            <button
              type="button"
              className={activeTab === 'rules' ? 'active' : ''}
              onClick={() => setActiveTab('rules')}
            >
              <SlidersHorizontal size={14} /> Regras
            </button>
            <button
              type="button"
              className={activeTab === 'batch' ? 'active' : ''}
              onClick={() => setActiveTab('batch')}
            >
              <FlaskConical size={14} /> Lote
            </button>
            <button
              type="button"
              className={activeTab === 'ai' ? 'active' : ''}
              onClick={() => setActiveTab('ai')}
            >
              <Bot size={14} /> IA
            </button>
          </nav>

          <div className="sidebar-body">
            {activeTab === 'species' && (
              <SpeciesTab
                species={species}
                liveCounts={liveCounts}
                availableModels={routerStatus?.models || []}
                defaultAiModel={defaultAiModel}
                onUpdateSpecies={handleSpeciesChange}
                onInjectLive={handleInjectLive}
              />
            )}
            {activeTab === 'rules' && (
              <RulesTab rules={rules} onChangeRules={handleRulesChange} />
            )}
            {activeTab === 'batch' && <BatchLabTab rules={rules} species={species} />}
            {activeTab === 'ai' && (
              <AiTab
                routerStatus={routerStatus}
                liveLlmEnabled={liveLlmEnabled}
                defaultModel={defaultAiModel}
                aiBusy={aiBusy}
                thoughts={aiThoughts}
                onToggleLiveLlm={setLiveLlmEnabled}
                onChangeDefaultModel={setDefaultAiModel}
                onRefreshStatus={refreshRouter}
              />
            )}
          </div>

          <div className="sidebar-footer">
            <button
              type="button"
              className="btn-apply-reset"
              onClick={() => resetWorld(rules, species)}
            >
              <RotateCcw size={14} /> Reiniciar com população atual
            </button>
          </div>
        </aside>
      )}
    </div>
  );
}
export default App;
