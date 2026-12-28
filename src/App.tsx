import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Camera,
  ChevronRight,
  Clapperboard,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  FlaskConical,
  FolderOpen,
  History,
  ImageDown,
  Keyboard,
  LayoutGrid,
  MoreHorizontal,
  Pause,
  Play,
  RotateCcw,
  Save,
  ScrollText,
  Settings,
  SlidersHorizontal,
  StepForward,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { AiTab } from './components/AiTab';
import { BatchLabTab } from './components/BatchLabTab';
import { CloseupBoard } from './components/CloseupBoard';
import { HistoryPanel } from './components/HistoryPanel';
import { PopulationChart } from './components/PopulationChart';
import { RulesTab } from './components/RulesTab';
import { SocietyPanel } from './components/SocietyPanel';
import { SetupWizard } from './components/SetupWizard';
import { SpeciesTab } from './components/SpeciesTab';
import { VideoStudio } from './components/VideoStudio';
import { EventLogPanel, HelpOverlay, SettingsModal, eventsToCsv } from './components/GameOverlays';
import { buildSave, parseSave, quickLoadText, quickSave, saveToJson } from './engine/saveState';
import { configureSound, playCue } from './engine/sound';
import {
  loadSettings,
  MAX_SPEED,
  nextSpeed,
  saveSettings,
  SPEED_OPTIONS,
  speedLabel,
  type GameSettings,
  type SpeedOption,
} from './engine/settings';
import { fetchAiStatus, OFFLINE_AI_STATUS, requestAiDecisions } from './engine/aiClient';
import { AI_FAMILY_DEFAULT_MODEL, type AiBatchMeta, type AiStatus } from './engine/aiModels';
import type { RunRecord, SimConfig, VideoOverlayState } from './engine/appTypes';
import { configFromPreset, loadLastConfig, saveLastConfig } from './engine/configStore';
import { governmentLine, mainMetric, metricValue } from './engine/metrics';
import { PRESETS } from './engine/presets';
import { appendToRun, createRunRecord, getRun, pluralTime, runToCsv, runToJson, saveRun, youtubePackage } from './engine/runHistory';
import { narrationAt } from './engine/narration';
import { SCENARIO_INFO } from './engine/scenarios';
import { SimulationEngine } from './engine/simulator';
import type {
  AgentState,
  AiThoughtLog,
  GenerationFrame,
  GenerationSnapshot,
  SimulationRules,
  SpeciesConfig,
  WorldEvent,
} from './engine/types';
import {
  World3DController,
  type CameraMode,
  type CloseupHudData,
  type FloatingCallout,
  type MapLens,
} from './scene/worldController';
import { POLICY_INFO } from './engine/societies';

type SidebarTab = 'species' | 'rules' | 'batch' | 'ai';

/** Ponte do app de PC (desktop/preload.cjs); no navegador não existe. */
interface DesktopBridge {
  isDesktop: true;
  capturar: (nome: string) => Promise<string>;
  abrirPasta: (tipo: 'prints' | 'videos' | 'saves') => Promise<string>;
  salvarArquivo: (nome: string, conteudo: string) => Promise<string>;
  telaCheia: () => Promise<boolean>;
  versao: () => Promise<string>;
}
const desktop = (): DesktopBridge | undefined => (window as unknown as { coloniaDesktop?: DesktopBridge }).coloniaDesktop;

function downloadText(filename: string, text: string, mime: string): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function fileSlug(raw: string): string {
  return (
    raw
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'colonia-zero'
  );
}

function fileStamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

const CAMERA_CYCLE: CameraMode[] = ['overview', 'top', 'cinema', 'follow', 'closeup'];
const CAMERA_LABEL: Record<CameraMode, string> = {
  overview: 'Ilha (livre)',
  top: 'Vista de cima',
  cinema: 'Órbita',
  follow: 'Seguindo agente',
  closeup: 'Close no encontro',
};

const MAP_LENSES: Array<{ id: MapLens; label: string; hint: string }> = [
  { id: 'world', label: 'Mundo', hint: 'Visual natural do diorama (solo, construções e personagens)' },
  { id: 'wealth', label: 'Riqueza', hint: 'Produção por pessoa e prosperidade de cada território' },
  { id: 'food', label: 'Fome', hint: 'Fertilidade do solo e áreas sob escassez alimentar' },
  { id: 'power', label: 'Poder', hint: 'Força militar, guerras e descontentamento interno' },
];

const DOCK_SPEEDS: SpeedOption[] = [0.5, 1, 2, 5, MAX_SPEED];

const FALLBACK_PRESET = PRESETS.find((p) => p.id === 'sistemas-vale') || PRESETS[0];

function initialConfig(): SimConfig {
  const saved = loadLastConfig();
  if (saved) return saved;
  return configFromPreset(FALLBACK_PRESET, { enabled: true, defaultModel: AI_FAMILY_DEFAULT_MODEL.codex });
}

const EVENT_ICON: Record<WorldEvent['kind'], string> = {
  election: '🗳️',
  coup: '⚔️',
  domination: '🏴',
  consensus: '🤝',
  policy: '📜',
  contact: '🧭',
  war: '⚔️',
  peace: '🕊️',
  alliance: '🤝',
  revolt: '✊',
  famine: '🥀',
  crisis: '📉',
};

/** Tela de celular (em pé ou deitado) ou janela bem pequena. */
function isCompactScreen(): boolean {
  try {
    return typeof window !== 'undefined' && window.matchMedia('(max-width: 760px), (max-height: 500px)').matches;
  } catch {
    return false;
  }
}

export function App() {
  const [boot] = useState<SimConfig>(initialConfig);
  const [simName, setSimName] = useState(boot.name);
  const [presetId, setPresetId] = useState(boot.presetId);
  const [rules, setRules] = useState<SimulationRules>(() => structuredClone(boot.rules));
  const [species, setSpecies] = useState<SpeciesConfig[]>(() => structuredClone(boot.species));

  const [setupOpen, setSetupOpen] = useState(true);
  const [setupInitial, setSetupInitial] = useState<SimConfig>(boot);
  const [setupDismissable, setSetupDismissable] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [videoOpen, setVideoOpen] = useState(false);
  const [historyRefresh, setHistoryRefresh] = useState(0);

  const [settings, setSettings] = useState<GameSettings>(loadSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [eventLogOpen, setEventLogOpen] = useState(false);
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'err'; path?: string } | null>(null);
  const toastTimerRef = useRef<number | undefined>(undefined);
  const [appVersion, setAppVersion] = useState<string | undefined>(undefined);
  const [targetGenerations, setTargetGenerations] = useState<number>(boot.generations ?? 120);
  /** Pulo de várias gerações em andamento (Avançar N / lote rápido). */
  const [fastRun, setFastRun] = useState<{ done: number; total: number; ai: boolean } | null>(null);
  const fastRunRef = useRef<{ cancel: boolean } | null>(null);
  const [aiWaitStart, setAiWaitStart] = useState<number | null>(null);
  const [aiWaitNow, setAiWaitNow] = useState(0);

  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<SpeedOption>(() => loadSettings().startSpeed);
  const [cameraMode, setCameraMode] = useState<CameraMode>('overview');
  const [activeTab, setActiveTab] = useState<SidebarTab>('species');
  // Celular em pé: painel e gráfico começam fechados para a ilha e os controles ficarem à vista
  const [panelOpen, setPanelOpen] = useState(() => !isCompactScreen());
  const [cleanMode, setCleanMode] = useState(false);
  const [chartCollapsed, setChartCollapsed] = useState(() => isCompactScreen());
  const [glLost, setGlLost] = useState(false);
  const [showCloseupBoard, setShowCloseupBoard] = useState(false);

  const [generation, setGeneration] = useState(0);
  const [history, setHistory] = useState<GenerationSnapshot[]>([]);
  const [aiThoughts, setAiThoughts] = useState<AiThoughtLog[]>([]);
  const [events, setEvents] = useState<WorldEvent[]>([]);
  const [banner, setBanner] = useState<WorldEvent | null>(null);
  const [selectedAgent, setSelectedAgent] = useState<AgentState | null>(null);
  const [selectedSocietyId, setSelectedSocietyId] = useState<string | null>(null);
  const [mapLens, setMapLens] = useState<MapLens>('world');
  const [callouts, setCallouts] = useState<FloatingCallout[]>([]);
  const [closeupData, setCloseupData] = useState<CloseupHudData | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  const [aiStatus, setAiStatus] = useState<AiStatus | null>(null);
  const [liveLlmEnabled, setLiveLlmEnabled] = useState(boot.ai.enabled);
  const [defaultAiModel, setDefaultAiModel] = useState(boot.ai.defaultModel);
  const [routerId, setRouterId] = useState<string | undefined>(boot.ai.routerId);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [lastBatch, setLastBatch] = useState<AiBatchMeta | null>(null);
  const [currentRunId, setCurrentRunId] = useState<string | undefined>(undefined);
  const [videoRun, setVideoRun] = useState<RunRecord | null>(null);
  const [narrationNote, setNarrationNote] = useState<string | undefined>(undefined);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const dockRef = useRef<HTMLDivElement | null>(null);

  // Altura real da barra de controles: no celular a folha do laboratório para logo acima dela
  useEffect(() => {
    const dock = dockRef.current;
    if (!dock || typeof ResizeObserver === 'undefined') return;
    const apply = () => {
      const r = dock.getBoundingClientRect();
      const fromBottom = r.height > 0 ? Math.max(0, window.innerHeight - r.top + 8) : 0;
      document.documentElement.style.setProperty('--dock-h', `${Math.round(fromBottom)}px`);
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(dock);
    window.addEventListener('resize', apply);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', apply);
    };
  }, []);
  const worldRef = useRef<World3DController | null>(null);
  const [bootSeed] = useState(() => boot.rules.seed ?? Math.floor(Math.random() * 0xffffffff));
  const [bootEngine] = useState(() => new SimulationEngine({ ...boot.rules, seed: bootSeed }, boot.species));
  const engineRef = useRef<SimulationEngine>(bootEngine);
  const runRef = useRef<RunRecord | null>(null);
  const lastSaveRef = useRef(0);
  const bannerTimerRef = useRef<number | undefined>(undefined);
  const storyEndedRef = useRef(false);
  const epochRef = useRef(0);
  const usedSeedRef = useRef<number | undefined>(bootSeed);
  /** Roteiro de IA da run que está virando vídeo: vira legenda no overlay, no ritmo das gerações. */
  const narrationRef = useRef<{ segments: Array<{ t: number; text: string }>; spg: number } | null>(null);
  const inflightRef = useRef<Promise<GenerationFrame> | null>(null);
  const narrationTokenRef = useRef(0);
  const videoSeedRef = useRef<number | undefined>(undefined);
  const videoOpenRef = useRef(false);
  const prefetchRef = useRef<{ epoch: number; promise: Promise<GenerationFrame> } | null>(null);

  const isPlayingRef = useRef(isPlaying);
  const speedRef = useRef(speed);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const targetGenRef = useRef(targetGenerations);
  targetGenRef.current = targetGenerations;
  const endPausedRef = useRef(false);
  const pendingSceneFrameRef = useRef<GenerationFrame | null>(null);
  const cameraModeRef = useRef<CameraMode>('overview');
  const selectedAgentRef = useRef<AgentState | null>(null);
  const liveLlmRef = useRef(liveLlmEnabled);
  const defaultModelRef = useRef(defaultAiModel);
  const routerIdRef = useRef(routerId);
  const speciesRef = useRef(species);
  const rulesRef = useRef(rules);
  const simNameRef = useRef(simName);
  const presetIdRef = useRef(presetId);
  const historyRef = useRef(history);
  const eventsRef = useRef(events);
  const thoughtsRef = useRef(aiThoughts);
  const steppingAiRef = useRef(false);
  const phaseRef = useRef(1);

  isPlayingRef.current = isPlaying;
  speedRef.current = speed;
  cameraModeRef.current = cameraMode;
  selectedAgentRef.current = selectedAgent;
  videoOpenRef.current = videoOpen;
  liveLlmRef.current = liveLlmEnabled;
  defaultModelRef.current = defaultAiModel;
  routerIdRef.current = routerId;
  speciesRef.current = species;
  rulesRef.current = rules;
  simNameRef.current = simName;
  presetIdRef.current = presetId;
  historyRef.current = history;
  eventsRef.current = events;
  thoughtsRef.current = aiThoughts;

  const currentConfig = useCallback(
    (): SimConfig => ({
      presetId: presetIdRef.current,
      name: simNameRef.current,
      rules: structuredClone(rulesRef.current),
      species: structuredClone(speciesRef.current),
      ai: { enabled: liveLlmRef.current, defaultModel: defaultModelRef.current, routerId: routerIdRef.current },
      generations: targetGenRef.current,
    }),
    [],
  );

  const showToast = useCallback((text: string, tone: 'ok' | 'err' = 'ok', path?: string) => {
    setToast({ text, tone, path });
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), tone === 'err' ? 6500 : 4200);
  }, []);

  const refreshAi = useCallback(async () => {
    try {
      const status = await fetchAiStatus(routerIdRef.current);
      setAiStatus(status);
      if (status.defaultModel) {
        setDefaultAiModel((prev) =>
          prev ? prev : status.defaultModel,
        );
      }
    } catch {
      setAiStatus(OFFLINE_AI_STATUS);
    }
  }, []);

  useEffect(() => {
    void refreshAi();
  }, [refreshAi]);

  // ---------- Histórico de runs ----------
  const persistRun = useCallback(async (force = false) => {
    const rec = runRef.current;
    if (!rec || rec.generations < 2) return;
    const now = Date.now();
    if (!force && now - lastSaveRef.current < 2500) return;
    lastSaveRef.current = now;
    try {
      await saveRun(rec);
      setHistoryRefresh((k) => k + 1);
    } catch {
      // histórico é conveniência: falha de IndexedDB não pode travar a simulação
    }
  }, []);

  const recordFrame = useCallback(
    (frame: GenerationFrame) => {
      const names: Record<string, string> = {};
      for (const s of engineRef.current.speciesList) names[s.id] = s.name;
      if (!runRef.current) {
        const cfg = currentConfig();
        if (usedSeedRef.current !== undefined) {
          // Grava a semente que o motor usou de fato (a do checkbox só vale no próximo reinício)
          cfg.seedAuto = cfg.rules.seed === undefined;
          cfg.rules.seed = usedSeedRef.current;
        }
        runRef.current = createRunRecord(cfg, engineRef.current.history[0]);
        setCurrentRunId(runRef.current.id);
      }
      const wasFinished = runRef.current.finished;
      runRef.current = appendToRun(runRef.current, frame.snapshot, frame.events, frame.snapshot.aiThoughts, names);
      // 7: grupos criados ao vivo entram na config gravada da run
      const known = new Set(runRef.current.config.species.map((sp) => sp.id));
      const added = engineRef.current.speciesList.filter((sp) => !known.has(sp.id));
      if (added.length > 0) {
        runRef.current = {
          ...runRef.current,
          config: { ...runRef.current.config, species: [...runRef.current.config.species, ...structuredClone(added)] },
        };
      }
      void persistRun(!wasFinished && runRef.current.finished);
    },
    [currentConfig, persistRun],
  );

  const showEvents = useCallback((list: WorldEvent[]) => {
    if (list.length === 0) return;
    setEvents((prev) => [...prev, ...list].slice(-400));
    const loud = list.find((e) => e.kind === 'domination' || e.kind === 'consensus' || e.kind === 'coup') ?? list[0];
    playCue(loud.kind);
    const top = list.find((e) => e.kind === 'domination' || e.kind === 'consensus' || e.kind === 'coup') ?? list[list.length - 1];
    setBanner(top);
    window.clearTimeout(bannerTimerRef.current);
    bannerTimerRef.current = window.setTimeout(() => setBanner(null), 5200);
    if (!storyEndedRef.current && list.some((e) => e.kind === 'domination' || e.kind === 'consensus')) {
      // fim natural da história: pausa uma vez para o usuário ver (e o vídeo ter um final)
      storyEndedRef.current = true;
      isPlayingRef.current = false; // já vale para quem decide no mesmo passo (ex.: adiantar a IA)
      setIsPlaying(false);
    }
  }, []);

  /** Chegou na duração planejada: pausa uma vez (dá para continuar dando play). */
  const checkPlannedEnd = (gen: number) => {
    if (!settingsRef.current.pauseAtEnd || endPausedRef.current) return;
    if (gen < targetGenRef.current) return;
    endPausedRef.current = true;
    if (isPlayingRef.current) {
      isPlayingRef.current = false;
      setIsPlaying(false);
      playCue('end');
    }
  };

  // No mapa das sociedades a tela é do jogo: o laboratório fica a um clique
  useEffect(() => {
    if (rules.scenario === 'societies') setPanelOpen(false);
  }, [rules.scenario]);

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

      world.onSelectSociety = (societyId) => {
        setSelectedSocietyId(societyId);
      };

      let lastCalloutSig = '';
      let lastCloseupSig = '';
      world.onCalloutsUpdate = (nextCallouts, nextCloseup) => {
        const filtered = settingsRef.current.callouts ? nextCallouts : nextCallouts.filter((c) => c.tone === 'society');
        const cSig = filtered.length === 0 ? '' : filtered.map((c) => `${c.id}:${c.x}:${c.y}:${c.label}:${c.sub ?? ''}`).join('|');
        if (cSig !== lastCalloutSig) {
          lastCalloutSig = cSig;
          setCallouts(filtered);
        }
        const clSig = nextCloseup
          ? `${nextCloseup.spotIndex}:${nextCloseup.agentAId}:${nextCloseup.agentBId}:${nextCloseup.currentRoundIndex}`
          : '';
        if (clSig !== lastCloseupSig) {
          lastCloseupSig = clSig;
          setCloseupData(nextCloseup);
        }
      };
      world.onCameraModeChange = (mode) => setCameraMode(mode);
      world.onContextChange = (lost) => setGlLost(lost);
      world.setQuality(settingsRef.current.quality);

      world.configureWorld(rulesRef.current.foodSpots, rulesRef.current.scenario, speciesRef.current, rulesRef.current.vocab);
      world.syncInitialAgents(engineRef.current.agents, speciesRef.current, engineRef.current.spotOwners);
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

  const applyFrame = useCallback(
    (frame: GenerationFrame, instant: boolean) => {
      worldRef.current?.applyGenerationFrame(frame, speciesRef.current, instant);
      phaseRef.current = instant ? 1 : 0;
      syncAfterStep(instant);
      recordFrame(frame);
      showEvents(frame.events);
      if (frame.snapshot.totalAlive === 0) {
        isPlayingRef.current = false;
        setIsPlaying(false);
      }
      checkPlannedEnd(frame.generation);
    },
    [recordFrame, showEvents, syncAfterStep],
  );

  const runAiStep = (eng: SimulationEngine) => {
    const epoch = epochRef.current;
    const promise = eng.stepGenerationAsync(async (items) => {
      const st = settingsRef.current;
      const sent = st.fastAi ? items.map((it) => ({ ...it, model: st.fastAiModel })) : items;
      const { results, meta } = await requestAiDecisions(
        sent,
        st.fastAi ? st.fastAiModel : defaultModelRef.current,
        routerIdRef.current,
      );
      if (epoch === epochRef.current) {
        if (meta) setLastBatch(meta);
        const failed = results.filter((r) => r.usedFallback).length;
        setAiError(failed > 0 && failed === results.length ? results[0]?.error || 'modelos não responderam' : null);
      }
      return results;
    });
    inflightRef.current = promise;
    const clear = () => {
      if (inflightRef.current === promise) inflightRef.current = null;
    };
    promise.then(clear, clear);
    return promise;
  };

  /** Edição ao vivo no motor: espera a geração de IA em voo terminar (senão ela mistura regras velhas e novas). */
  const editEngine = (fn: (eng: SimulationEngine) => void) => {
    const eng = engineRef.current;
    const pending = inflightRef.current;
    if (!pending) {
      fn(eng);
      return;
    }
    const after = () => {
      if (engineRef.current === eng) fn(eng);
    };
    pending.then(after, after);
  };

  const hasLiveAi = () => {
    const eng = engineRef.current;
    return liveLlmRef.current && eng.agents.some((a) => eng.speciesMap.get(a.speciesId)?.behavior === 'ai-agent');
  };

  const advanceOneGeneration = useCallback(
    async (instant = false) => {
      const eng = engineRef.current;
      // Uma geração de IA já adiantada (ou o modo IA ligado) passa pelo caminho assíncrono
      const prefetched = prefetchRef.current && prefetchRef.current.epoch === epochRef.current ? prefetchRef.current : null;
      if (!prefetched && eng.agents.length === 0) {
        isPlayingRef.current = false;
        setIsPlaying(false);
        return;
      }
      if (prefetched || hasLiveAi()) {
        if (steppingAiRef.current) return;
        steppingAiRef.current = true;
        setAiBusy(true);
        const epoch = epochRef.current;
        prefetchRef.current = null;
        try {
          const frame = await (prefetched ? prefetched.promise : runAiStep(eng));
          if (epoch !== epochRef.current) return; // mundo reiniciado enquanto a IA pensava
          applyFrame(frame, instant);
          // Adianta a próxima geração enquanto esta é animada: a IA pensa durante a animação
          if (isPlayingRef.current && hasLiveAi() && eng.agents.length > 0) {
            const promise = runAiStep(eng);
            promise.catch(() => undefined);
            prefetchRef.current = { epoch, promise };
          }
        } catch (err) {
          if (epoch !== epochRef.current) return;
          setAiError(err instanceof Error ? err.message : String(err));
          setIsPlaying(false);
        } finally {
          if (epoch === epochRef.current) {
            steppingAiRef.current = false;
            setAiBusy(false);
          }
        }
        return;
      }

      if (steppingAiRef.current) return;
      applyFrame(eng.stepGenerationSync(), instant);
    },
    [applyFrame],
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

      // Fim planejado: abaixo dele a pausa está "armada"; passou sem pausar (motor trocado no meio), pausa agora
      if (eng.generation < targetGenRef.current) endPausedRef.current = false;
      else if (settingsRef.current.pauseAtEnd && !endPausedRef.current) {
        checkPlannedEnd(eng.generation);
        return;
      }

      if (spd >= 20 && !hasLiveAi() && !prefetchRef.current && !(videoOpenRef.current && narrationRef.current)) {
        // Turbo (20×): 4 gerações por quadro. Máxima: quantas couberem em ~12 ms de cada quadro.
        let lastFrame: GenerationFrame | null = null;
        const budgetEnd = performance.now() + (spd >= MAX_SPEED ? 12 : 0);
        for (let i = 0; spd >= MAX_SPEED ? i < 400 && (i < 1 || performance.now() < budgetEnd) : i < 4; i++) {
          if (eng.agents.length === 0) break;
          lastFrame = eng.stepGenerationSync();
          recordFrame(lastFrame);
          if (lastFrame.events.length > 0) {
            showEvents(lastFrame.events);
            if (!isPlayingRef.current) break;
          }
          checkPlannedEnd(lastFrame.generation);
          if (!isPlayingRef.current) break;
        }
        if (lastFrame) {
          worldRef.current?.applyGenerationFrame(lastFrame, speciesRef.current, true);
          syncAfterStep(true);
        } else {
          setIsPlaying(false);
        }
        return;
      }

      // Com o estúdio aberto e um roteiro de IA carregado, o ritmo segue o roteiro (a narração cai nos eventos certos)
      const narr = videoOpenRef.current ? narrationRef.current : null;
      const genDuration = narr
        ? Math.min(30, Math.max(0.45, narr.spg))
        : spd === 0.5 ? 3.2 : spd === 1 ? 1.85 : spd === 2 ? 1.05 : 0.45;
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
  }, [advanceOneGeneration, recordFrame, showEvents, syncAfterStep]);

  const resetWorld = useCallback(
    (nextRules: SimulationRules, nextSpecies: SpeciesConfig[]) => {
      setIsPlaying(false);
      void persistRun(true);
      runRef.current = null;
      storyEndedRef.current = false;
      setCurrentRunId(undefined);
      // Motor novo: uma leva de IA ainda em voo termina no motor antigo e é descartada (época mudou)
      epochRef.current += 1;
      prefetchRef.current = null;
      steppingAiRef.current = false;
      setAiBusy(false);
      // Semente explícita: a run gravada guarda a semente e "Rodar de novo" repete a mesma história
      const seed = nextRules.seed ?? Math.floor(Math.random() * 0xffffffff);
      usedSeedRef.current = seed;
      engineRef.current = new SimulationEngine({ ...nextRules, seed }, nextSpecies);
      worldRef.current?.configureWorld(nextRules.foodSpots, nextRules.scenario, nextSpecies, nextRules.vocab);
      worldRef.current?.syncInitialAgents(engineRef.current.agents, nextSpecies, engineRef.current.spotOwners);
      // Com legenda de roteiro no estúdio, a geração 0 também dura o seu tempo (o gancho do roteiro aparece)
      phaseRef.current = videoOpenRef.current && narrationRef.current ? 0 : 1;
      setGeneration(0);
      setHistory([...engineRef.current.history]);
      setAiThoughts([]);
      setEvents([]);
      setBanner(null);
      setLastBatch(null);
      setAiError(null);
      setSelectedAgent(null);
      setSelectedSocietyId(null);
      setMapLens('world');
      worldRef.current?.setMapLens('world');
      setCallouts([]);
      endPausedRef.current = false;
      if (fastRunRef.current) fastRunRef.current.cancel = true;
      worldRef.current?.setFollowAgent(null);
      if (cameraModeRef.current === 'follow') {
        cameraModeRef.current = 'overview';
        setCameraMode('overview');
        worldRef.current?.setCameraMode('overview');
      }
    },
    [persistRun],
  );

  const applyConfig = useCallback(
    (config: SimConfig) => {
      const nextRules = structuredClone(config.rules);
      // Semente sorteada numa run gravada: vale só para esta repetição, o R seguinte sorteia outra
      const replaySeed = config.seedAuto ? nextRules.seed : undefined;
      if (config.seedAuto) delete nextRules.seed;
      config = { ...config, rules: nextRules, seedAuto: undefined };
      const nextSpecies = structuredClone(config.species);
      const gens = config.generations ?? PRESETS.find((p) => p.id === config.presetId)?.recommendedGenerations ?? 120;
      setTargetGenerations(gens);
      targetGenRef.current = gens;
      setPresetId(config.presetId);
      setSimName(config.name);
      setRules(nextRules);
      setSpecies(nextSpecies);
      setLiveLlmEnabled(config.ai.enabled);
      setDefaultAiModel(config.ai.defaultModel);
      setRouterId(config.ai.routerId);
      presetIdRef.current = config.presetId;
      simNameRef.current = config.name;
      liveLlmRef.current = config.ai.enabled;
      defaultModelRef.current = config.ai.defaultModel;
      routerIdRef.current = config.ai.routerId;
      rulesRef.current = nextRules;
      speciesRef.current = nextSpecies;
      resetWorld(replaySeed !== undefined ? { ...nextRules, seed: replaySeed } : nextRules, nextSpecies);
      saveLastConfig(config);
      if (nextSpecies.some((s) => s.enabled && s.behavior === 'ai-agent')) setActiveTab('ai');
    },
    [resetWorld],
  );

  const handleSetupStart = (config: SimConfig) => {
    narrationTokenRef.current += 1;
    videoSeedRef.current = undefined;
    narrationRef.current = null;
    setNarrationNote(undefined);
    applyConfig(config);
    setSetupOpen(false);
  };

  const openSetup = () => {
    setIsPlaying(false);
    setSetupInitial(currentConfig());
    setSetupDismissable(true);
    setSetupOpen(true);
  };

  const handleRulesChange = (nextRules: SimulationRules) => {
    if (nextRules.scenario !== rules.scenario) {
      setRules(nextRules);
      rulesRef.current = nextRules;
      resetWorld(nextRules, species);
      return;
    }
    const spotChanged = nextRules.foodSpots !== rules.foodSpots;
    setRules(nextRules);
    if (spotChanged && (inflightRef.current || prefetchRef.current)) {
      // Mapa novo com uma geração de IA em voo: ela ainda usa os postos antigos, então recomeça
      rulesRef.current = nextRules;
      resetWorld(nextRules, species);
      return;
    }
    editEngine((eng) => eng.updateConfig(nextRules, speciesRef.current, false));
    if (spotChanged) {
      worldRef.current?.configureWorld(nextRules.foodSpots, nextRules.scenario, species, nextRules.vocab);
    }
  };

  const handleSpeciesChange = (nextSpecies: SpeciesConfig[]) => {
    setSpecies(nextSpecies);
    const ids = new Set(nextSpecies.map((sp) => sp.id));
    const orphaned = engineRef.current.agents.some((a) => !ids.has(a.speciesId));
    if (orphaned) {
      // Grupo removido com gente viva (ou IA pensando): recomeça com a população nova
      speciesRef.current = nextSpecies;
      resetWorld(rules, nextSpecies);
      return;
    }
    editEngine((eng) => eng.updateConfig(rulesRef.current, nextSpecies, false));
  };

  const handleInjectLive = async (speciesId: string, count: number) => {
    // Com uma geração de IA em andamento os recém-chegados ficariam fora dos encontros dela
    if (prefetchRef.current && !isPlayingRef.current && !steppingAiRef.current) {
      await advanceOneGeneration(true); // aplica a geração já adiantada antes de soltar gente
    }
    if (steppingAiRef.current || prefetchRef.current) {
      setAiError('A IA está no meio de uma geração: pause e solte de novo.');
      return;
    }
    const added = engineRef.current.injectAgents(speciesId, count);
    if (added.length === 0) return;
    setSpecies((prev) => prev.map((s) => (s.id === speciesId ? { ...s, enabled: true } : s)));
    worldRef.current?.syncInitialAgents(engineRef.current.agents, engineRef.current.speciesList, engineRef.current.spotOwners);
    setHistory([...engineRef.current.history]);
  };

  const handleCameraChange = useCallback((mode: CameraMode) => {
    setCameraMode(mode);
    worldRef.current?.setCameraMode(mode);
    if (mode === 'closeup') {
      setShowCloseupBoard(true);
    }
  }, []);

  const handleMapLensChange = useCallback((lens: MapLens) => {
    setMapLens(lens);
    worldRef.current?.setMapLens(lens);
  }, []);

  const handleFocusSociety = useCallback((societyId: string) => {
    setSelectedSocietyId(societyId);
    worldRef.current?.focusSociety(societyId);
  }, []);

  const handleRerun = (rec: RunRecord) => {
    setHistoryOpen(false);
    applyConfig({ ...rec.config, name: rec.config.name || rec.title });
  };

  const handleMakeVideo = (rec?: RunRecord) => {
    setHistoryOpen(false);
    setVideoRun(rec ?? null);
    narrationRef.current = null;
    setNarrationNote(undefined);
    videoSeedRef.current = rec?.config.rules.seed;
    const token = ++narrationTokenRef.current;
    if (rec) {
      // O roteiro fica salvo no histórico; relê para pegar o mais novo
      void getRun(rec.id).catch(() => null).then((full) => {
        if (token !== narrationTokenRef.current) return;
        const script = full?.script ?? rec.script;
        narrationRef.current = script?.segments.length
          ? { segments: script.segments, spg: script.secondsPerGeneration ?? 1.85 }
          : null;
        if (narrationRef.current) {
          const tl = (rulesRef.current.vocab.timeLabel || 'geração').toLowerCase();
          setNarrationNote(
            `Legendas do roteiro de IA ligadas (${script!.segments.length} trechos). O ritmo segue o roteiro: ${narrationRef.current.spg.toFixed(2).replace('.', ',')} s por ${tl}.` +
              (rec.aiModels.length > 0 ? ' Com IA ao vivo, a run repetida pode tomar outro rumo.' : ''),
          );
        }
      });
    }
    if (rec && rec.id !== runRef.current?.id) {
      applyConfig({ ...rec.config, name: rec.config.name || rec.title });
    }
    setVideoOpen(true);
  };

  // ---------- Qualidade de vida: avançar N, lote, salvar/carregar, print, exportar ----------

  /**
   * Avança `n` gerações de uma vez. Sem IA ao vivo roda em blocos sem animar (lote rápido);
   * com IA, uma geração por vez mostrando o progresso. `render=false` congela a cena durante o pulo.
   */
  const fastForward = useCallback(
    async (n: number, render = true) => {
      if (fastRunRef.current || n <= 0) return;
      const token = { cancel: false };
      fastRunRef.current = token;
      isPlayingRef.current = false;
      setIsPlaying(false);
      const epoch = epochRef.current;
      const live = hasLiveAi() || Boolean(prefetchRef.current);
      setFastRun({ done: 0, total: n, ai: live });
      if (!render) worldRef.current?.setRenderPaused(true);
      const t0 = performance.now();
      let done = 0;
      try {
        if (live) {
          for (; done < n && !token.cancel; done++) {
            if (engineRef.current.agents.length === 0) break;
            await advanceOneGeneration(true);
            if (epoch !== epochRef.current) return;
            setFastRun({ done: done + 1, total: n, ai: true });
          }
        } else {
          const eng = engineRef.current;
          let lastFrame: GenerationFrame | null = null;
          while (done < n && !token.cancel && eng.agents.length > 0) {
            const sliceEnd = performance.now() + 24;
            while (done < n && eng.agents.length > 0 && performance.now() < sliceEnd) {
              lastFrame = eng.stepGenerationSync();
              recordFrame(lastFrame);
              if (lastFrame.events.length > 0) {
                setEvents((prev) => [...prev, ...lastFrame!.events].slice(-400));
              }
              done++;
            }
            setFastRun({ done, total: n, ai: false });
            setGeneration(eng.generation);
            // Devolve o controle ao navegador para a barra de progresso andar
            await new Promise((ok) => setTimeout(ok, 0));
            if (epoch !== epochRef.current) return;
          }
          if (lastFrame) {
            if (render) worldRef.current?.applyGenerationFrame(lastFrame, speciesRef.current, true);
            else pendingSceneFrameRef.current = lastFrame;
            syncAfterStep(true);
            const last = lastFrame.events.find((e) => e.kind === 'domination' || e.kind === 'consensus' || e.kind === 'coup');
            if (last) showEvents([last]);
          }
        }
      } finally {
        if (fastRunRef.current === token) fastRunRef.current = null;
        setFastRun(null);
        if (!render) {
          worldRef.current?.setRenderPaused(false);
          const pending = pendingSceneFrameRef.current;
          pendingSceneFrameRef.current = null;
          if (pending && epoch === epochRef.current) {
            worldRef.current?.applyGenerationFrame(pending, speciesRef.current, true);
          }
        }
        void persistRun(true);
        if (epoch === epochRef.current && done > 1) {
          const secs = (performance.now() - t0) / 1000;
          showToast(
            `${done} ${pluralTime(rulesRef.current.vocab.timeLabel, done)} em ${secs < 10 ? secs.toFixed(1).replace('.', ',') : Math.round(secs)} s${token.cancel ? ' (interrompido)' : ''}.`,
          );
        }
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [advanceOneGeneration, persistRun, recordFrame, showEvents, showToast, syncAfterStep],
  );

  const cancelFastForward = () => {
    if (fastRunRef.current) fastRunRef.current.cancel = true;
  };

  const runRemaining = () => {
    const left = Math.max(1, targetGenRef.current - engineRef.current.generation);
    void fastForward(left, false);
  };

  const saveName = () => `${fileSlug(simNameRef.current)}_${rulesRef.current.vocab.timeLabel.slice(0, 1).toLowerCase()}${engineRef.current.generation}_${fileStamp()}`;

  /** Grava um arquivo: no app de PC vai direto para ~/Documentos/Colonia Zero; no navegador, download. */
  const writeFile = useCallback(
    async (filename: string, text: string, mime: string, label: string) => {
      const bridge = desktop();
      try {
        if (bridge?.salvarArquivo) {
          const path = await bridge.salvarArquivo(filename, text);
          showToast(`${label} salvo em ${path.replace(/^\/home\/[^/]+/, '~')}`, 'ok', path);
        } else {
          downloadText(filename, text, mime);
          showToast(`${label} baixado (${filename}).`);
        }
        playCue('save');
      } catch (err) {
        showToast(`Não deu para salvar: ${err instanceof Error ? err.message : String(err)}`, 'err');
      }
    },
    [showToast],
  );

  const handleSaveState = useCallback(
    async (toFile: boolean) => {
      if (inflightRef.current || steppingAiRef.current) {
        showToast('A IA está no meio de uma geração: espere ela terminar e salve de novo.', 'err');
        return;
      }
      const save = buildSave(currentConfig(), engineRef.current, eventsRef.current);
      if (!toFile) {
        if (quickSave(save)) {
          playCue('save');
          showToast(`Estado salvo (F9 carrega): ${vocabTime()} ${engineRef.current.generation}.`);
        } else showToast('Sem espaço para o salvamento rápido; use Ctrl+S (arquivo).', 'err');
        return;
      }
      await writeFile(`${saveName()}.cz.json`, saveToJson(save), 'application/json', 'Estado');
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [currentConfig, showToast, writeFile],
  );

  const vocabTime = () => rulesRef.current.vocab.timeLabel;

  const loadStateText = useCallback(
    (text: string) => {
      try {
        const { save, engine } = parseSave(text);
        const cfg = save.config;
        // Aplica a configuração (zera tudo) e troca o motor pelo carregado
        applyConfig({ ...cfg, rules: { ...cfg.rules } });
        engineRef.current = engine;
        usedSeedRef.current = cfg.rules.seed;
        worldRef.current?.configureWorld(engine.rules.foodSpots, engine.rules.scenario, engine.speciesList, engine.rules.vocab);
        worldRef.current?.syncInitialAgents(engine.agents, engine.speciesList, engine.spotOwners);
        setGeneration(engine.generation);
        setHistory([...engine.history]);
        setEvents(save.events.slice(-400));
        endPausedRef.current = engine.generation >= targetGenRef.current;
        runRef.current = null;
        setSetupOpen(false);
        showToast(`Estado carregado: ${cfg.name} · ${engine.rules.vocab.timeLabel} ${engine.generation}.`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Não deu para carregar o estado.', 'err');
      }
    },
    [applyConfig, showToast],
  );

  const loadFileRef = useRef<HTMLInputElement | null>(null);
  const openStateFile = () => loadFileRef.current?.click();

  const handleQuickLoad = useCallback(() => {
    const text = quickLoadText();
    if (!text) {
      showToast('Nenhum salvamento rápido ainda (F5 salva).', 'err');
      return;
    }
    loadStateText(text);
  }, [loadStateText, showToast]);

  const exportCurrentRun = useCallback(
    async (kind: 'csv' | 'json') => {
      const rec = runRef.current;
      if (!rec) {
        showToast('Rode pelo menos uma geração antes de exportar.', 'err');
        return;
      }
      const base = `${fileSlug(rec.title)}_${fileStamp()}`;
      if (kind === 'csv') await writeFile(`${base}.csv`, runToCsv(rec), 'text/csv;charset=utf-8', 'CSV');
      else await writeFile(`${base}.json`, runToJson(rec), 'application/json', 'JSON');
    },
    [showToast, writeFile],
  );

  const takeScreenshot = useCallback(async () => {
    playCue('shot');
    const bridge = desktop();
    try {
      if (bridge?.capturar) {
        const path = await bridge.capturar(`${simNameRef.current}-${engineRef.current.generation}`);
        showToast(`Print salvo em ${path.replace(/^\/home\/[^/]+/, '~')}`, 'ok', path);
        return;
      }
      const canvas = worldRef.current?.getCanvas();
      if (!canvas) throw new Error('cena indisponível');
      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `${fileSlug(simNameRef.current)}_${fileStamp()}.png`;
      a.click();
      showToast('Print da cena baixado.');
    } catch (err) {
      showToast(`Print falhou: ${err instanceof Error ? err.message : String(err)}`, 'err');
    }
  }, [showToast]);

  const cycleCamera = useCallback(() => {
    const i = CAMERA_CYCLE.indexOf(cameraModeRef.current);
    let next = CAMERA_CYCLE[(i + 1) % CAMERA_CYCLE.length];
    if (next === 'follow' && !selectedAgentRef.current) next = CAMERA_CYCLE[(i + 2) % CAMERA_CYCLE.length];
    handleCameraChange(next);
    showToast(`Câmera: ${CAMERA_LABEL[next]}`);
  }, [handleCameraChange, showToast]);

  const followSelected = useCallback(() => {
    const agent = selectedAgentRef.current;
    if (!agent) {
      showToast('Clique num bicho para escolher quem seguir.', 'err');
      return;
    }
    worldRef.current?.setFollowAgent(agent.id);
    handleCameraChange('follow');
  }, [handleCameraChange, showToast]);

  const updateSettings = useCallback((next: GameSettings) => {
    setSettings(next);
    saveSettings(next);
  }, []);

  // Keyboard shortcuts (lista completa na ajuda, tecla ?)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const ctrl = e.ctrlKey || e.metaKey;
      if (e.key === 'Escape') {
        if (helpOpen) setHelpOpen(false);
        else if (settingsOpen) setSettingsOpen(false);
        else if (fastRunRef.current) cancelFastForward();
        else if (eventLogOpen) setEventLogOpen(false);
        return;
      }
      if (setupOpen || historyOpen) return;
      if (helpOpen || settingsOpen) {
        if (e.key === '?') setHelpOpen(false);
        return;
      }
      const k = e.key.toLowerCase();
      if (ctrl && k === 's') {
        e.preventDefault();
        void handleSaveState(true);
        return;
      }
      if (ctrl && k === 'o') {
        e.preventDefault();
        openStateFile();
        return;
      }
      if (ctrl || e.altKey) return;
      if (e.key === 'F5') {
        e.preventDefault();
        void handleSaveState(false);
      } else if (e.key === 'F9') {
        e.preventDefault();
        handleQuickLoad();
      } else if (e.code === 'Space') {
        e.preventDefault();
        if (fastRunRef.current) return;
        setIsPlaying((p) => !p);
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        if (fastRunRef.current) return;
        setIsPlaying(false);
        if (e.shiftKey) void fastForward(settingsRef.current.advanceN, true);
        else void advanceOneGeneration(false);
      } else if (/^Digit[1-6]$/.test(e.code)) {
        e.preventDefault();
        setSpeed(SPEED_OPTIONS[Number(e.code.slice(5)) - 1]);
      } else if (e.key === '+' || e.key === '=') {
        setSpeed((v) => nextSpeed(v, 1));
      } else if (e.key === '-' || e.key === '_') {
        setSpeed((v) => nextSpeed(v, -1));
      } else if (k === 'r') {
        e.preventDefault();
        resetWorld(rulesRef.current, speciesRef.current);
      } else if (k === 'h') {
        e.preventDefault();
        setCleanMode((c) => !c);
      } else if (k === 'm') {
        e.preventDefault();
        openSetup();
      } else if (k === 'c') {
        cycleCamera();
      } else if (k === 'f') {
        followSelected();
      } else if (k === 't') {
        handleCameraChange('top');
      } else if (k === 'o') {
        handleCameraChange('cinema');
      } else if (k === 'i') {
        handleCameraChange('overview');
      } else if (k === 'e') {
        setEventLogOpen((v) => !v);
      } else if (k === 'b') {
        setPanelOpen((v) => !v);
      } else if (k === 'p') {
        void takeScreenshot();
      } else if (e.key === '?' || (e.shiftKey && e.code === 'Slash')) {
        setHelpOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    advanceOneGeneration,
    resetWorld,
    setupOpen,
    historyOpen,
    helpOpen,
    settingsOpen,
    eventLogOpen,
    fastForward,
    handleSaveState,
    handleQuickLoad,
    cycleCamera,
    followSelected,
    handleCameraChange,
    takeScreenshot,
  ]);

  // Configurações: som, qualidade e dicas valem na hora
  useEffect(() => {
    configureSound(settings.sound, settings.volume);
  }, [settings.sound, settings.volume]);
  useEffect(() => {
    worldRef.current?.setQuality(settings.quality);
  }, [settings.quality]);

  // Versão do app de PC (aparece na ajuda e nas configurações)
  useEffect(() => {
    void desktop()?.versao().then(setAppVersion).catch(() => undefined);
  }, []);

  // Relógio do indicador "IA pensando há N s"
  useEffect(() => {
    if (!aiBusy) {
      setAiWaitStart(null);
      return;
    }
    const start = performance.now();
    setAiWaitStart(start);
    setAiWaitNow(start);
    const id = window.setInterval(() => setAiWaitNow(performance.now()), 250);
    return () => window.clearInterval(id);
  }, [aiBusy]);

  // Salva a run ao fechar/recarregar a página
  useEffect(() => {
    const onHide = () => void persistRun(true);
    window.addEventListener('pagehide', onHide);
    return () => window.removeEventListener('pagehide', onHide);
  }, [persistRun]);

  // Ao pausar, grava o estado da run
  useEffect(() => {
    if (!isPlaying) void persistRun(true);
  }, [isPlaying, persistRun]);

  const latestSnap = history[history.length - 1];
  const liveCounts = latestSnap?.counts || {};
  const activePreset = useMemo(() => PRESETS.find((p) => p.id === presetId), [presetId]);
  const scenarioInfo = SCENARIO_INFO[rules.scenario];
  const selectedSpecies = selectedAgent ? species.find((s) => s.id === selectedAgent.speciesId) : undefined;
  const selectedSociety = selectedSocietyId ? species.find((s) => s.id === selectedSocietyId) : undefined;
  const selectedSocietyMetrics = selectedSocietyId ? latestSnap?.societies?.[selectedSocietyId] : undefined;
  const vocab = rules.vocab;
  const govLine = governmentLine(latestSnap, species);
  const latestEvent = events[events.length - 1];

  const getOverlay = useCallback((): VideoOverlayState => {
    const r = rulesRef.current;
    const sp = speciesRef.current;
    const hist = historyRef.current;
    const latest = hist[hist.length - 1];
    const metric = mainMetric(r.scenario);
    const groups = sp
      .filter((s) => (latest?.counts[s.id] || 0) > 0 || metricValue(latest, r.scenario, s.id) > 0)
      .map((s) => {
        const value = metricValue(latest, r.scenario, s.id);
        return { id: s.id, name: s.name, color: s.color, count: latest?.counts[s.id] || 0, value, valueLabel: metric.format(value) };
      });
    const series = hist.slice(-240).map((h) => {
      const values: Record<string, number> = {};
      for (const g of groups) values[g.id] = metricValue(h, r.scenario, g.id);
      return { generation: h.generation, values };
    });
    const narration = narrationRef.current;
    // Tempo do roteiro = gerações já mostradas + progresso da animação atual (para junto com a pausa)
    const videoT = narration
      ? ((latest?.generation ?? 0) + Math.min(1, Math.max(0, phaseRef.current))) * narration.spg
      : 0;
    const t = thoughtsRef.current.find((x) => !x.usedFallback);
    const tSpecies = t ? sp.find((s) => s.id === t.speciesId) : undefined;
    return {
      title: simNameRef.current,
      subtitle: SCENARIO_INFO[r.scenario]?.label ?? '',
      scenario: r.scenario,
      genLabel: r.vocab.timeLabel,
      generation: latest?.generation ?? 0,
      groups,
      series,
      events: eventsRef.current.slice(-5),
      thought: t ? { speaker: t.speciesName, color: tSpecies?.color ?? '#0f766e', text: t.thought, model: t.model } : undefined,
      governmentLine: governmentLine(latest, sp),
      narration: narration ? narrationAt(narration.segments, videoT) : undefined,
    };
  }, []);

  const youtubeText = useMemo(() => {
    if (!videoOpen) return undefined;
    const rec = videoRun && videoRun.id === currentRunId ? videoRun : runRef.current;
    if (!rec) return undefined;
    const pkg = youtubePackage(rec);
    return `${pkg.title}\n\n${pkg.description}\n\n${pkg.chapters}\n\n${pkg.tags.map((t) => `#${t.replace(/\s+/g, '')}`).join(' ')}`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoRun, videoOpen, currentRunId, isPlaying]);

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

        {glLost && (
          <div className="gl-lost" role="alert">
            <strong>A ilha 3D foi pausada pelo navegador</strong>
            <span>O celular ficou sem memória de vídeo. Ela volta sozinha; se não voltar, recarregue (a simulação recomeça).</span>
            <button type="button" onClick={() => window.location.reload()}>
              Recarregar
            </button>
          </div>
        )}

        <div className="callouts-layer" aria-hidden="true">
          {callouts.map((c) => (
            <div key={c.id} className={`floating-callout tone-${c.tone}`} style={{ left: `${c.x}px`, top: `${c.y}px`, borderBottomColor: c.color }}>
              {c.label}
              {c.sub && <small>{c.sub}</small>}
            </div>
          ))}
        </div>

        {!cleanMode && (
          <header className="hud-top-left">
            <div className="hud-bar">
              <button type="button" className="hud-scenario-btn" onClick={openSetup} title="Trocar ou configurar simulação (M)">
                <LayoutGrid size={14} />
                <span className="hud-scenario-name">{simName}</span>
              </button>

              <span className="hud-bar-sep" aria-hidden="true" />

              <div className="hud-clock" title={`Duração planejada: ${targetGenerations} ${pluralTime(vocab.timeLabel, targetGenerations)}`}>
                <span>{vocab.timeLabel}</span>
                <strong>{generation}</strong>
                <small>/ {targetGenerations}</small>
              </div>

              <span className="hud-bar-sep" aria-hidden="true" />

              <button type="button" className="hud-bar-btn" onClick={() => setHistoryOpen(true)} title="Histórico de simulações">
                <History size={14} />
              </button>
              <button
                type="button"
                className={`hud-bar-btn hud-desktop-only ${videoOpen ? 'active' : ''}`}
                onClick={() => handleMakeVideo()}
                title="Estúdio de vídeo"
              >
                <Clapperboard size={14} />
              </button>

              <div className="hud-menu-wrap">
                <button
                  type="button"
                  className={`hud-bar-btn ${fileMenuOpen ? 'active' : ''}`}
                  title="Mais ações (eventos, salvar, print, configurações)"
                  onClick={() => setFileMenuOpen((v) => !v)}
                >
                  <MoreHorizontal size={15} />
                </button>
                {fileMenuOpen && (
                  <div className="hud-menu" onMouseLeave={() => setFileMenuOpen(false)}>
                    <button type="button" onClick={() => { setFileMenuOpen(false); setEventLogOpen((v) => !v); }}>
                      <ScrollText size={13} /> Log de eventos <kbd>E</kbd>
                    </button>
                    <button type="button" onClick={() => { setFileMenuOpen(false); void takeScreenshot(); }}>
                      <ImageDown size={13} /> Tirar print da cena <kbd>P</kbd>
                    </button>
                    <div className="hud-menu-sep" />
                    <button type="button" onClick={() => { setFileMenuOpen(false); void handleSaveState(true); }}>
                      <Save size={13} /> Salvar estado em arquivo <kbd>Ctrl+S</kbd>
                    </button>
                    <button type="button" onClick={() => { setFileMenuOpen(false); openStateFile(); }}>
                      <FolderOpen size={13} /> Carregar estado… <kbd>Ctrl+O</kbd>
                    </button>
                    <button type="button" onClick={() => { setFileMenuOpen(false); void handleSaveState(false); }}>
                      <Save size={13} /> Salvamento rápido <kbd>F5</kbd>
                    </button>
                    <button type="button" onClick={() => { setFileMenuOpen(false); handleQuickLoad(); }}>
                      <FolderOpen size={13} /> Carregar rápido <kbd>F9</kbd>
                    </button>
                    <div className="hud-menu-sep" />
                    <button type="button" onClick={() => { setFileMenuOpen(false); void exportCurrentRun('csv'); }}>
                      <Download size={13} /> Exportar dados (CSV)
                    </button>
                    <button type="button" onClick={() => { setFileMenuOpen(false); void exportCurrentRun('json'); }}>
                      <Download size={13} /> Exportar simulação (JSON)
                    </button>
                    <div className="hud-menu-sep" />
                    <button type="button" onClick={() => { setFileMenuOpen(false); setSettingsOpen(true); }}>
                      <Settings size={13} /> Configurações
                    </button>
                    <button type="button" onClick={() => { setFileMenuOpen(false); setHelpOpen(true); }}>
                      <Keyboard size={13} /> Atalhos do teclado <kbd>?</kbd>
                    </button>
                    {desktop() && (
                      <button type="button" onClick={() => { setFileMenuOpen(false); void desktop()!.abrirPasta('saves'); }}>
                        <FolderOpen size={13} /> Abrir pasta dos arquivos
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </header>
        )}

        {banner && (
          <div className={`event-banner kind-${banner.kind}`} role="status">
            <span className="event-banner-icon">{EVENT_ICON[banner.kind]}</span>
            <span>{banner.text}</span>
          </div>
        )}

        {!cleanMode && (
          <div className="hud-top-right">
            {rules.scenario === 'societies' ? (
              <SocietyPanel
                history={history}
                species={species}
                contactYear={rules.societies.contactYear}
                collapsed={chartCollapsed}
                onToggleCollapse={() => setChartCollapsed((c) => !c)}
                selectedSocietyId={selectedSocietyId}
                onSelectSociety={handleFocusSociety}
              />
            ) : (
              <PopulationChart
                history={history}
                species={species}
                scenario={rules.scenario}
                collapsed={chartCollapsed}
                onToggleCollapse={() => setChartCollapsed((c) => !c)}
              />
            )}
            {(govLine || latestEvent) && !chartCollapsed && (
              <button type="button" className="hud-card ticker-pill" onClick={() => setEventLogOpen((v) => !v)} title="Abrir histórico de eventos (E)">
                <span className="ticker-icon">{latestEvent ? EVENT_ICON[latestEvent.kind] : '🏛️'}</span>
                <span className="ticker-text">
                  {latestEvent
                    ? `${vocab.timeLabel.slice(0, 1)}${latestEvent.generation} · ${latestEvent.text}`
                    : govLine}
                </span>
              </button>
            )}
          </div>
        )}

        <div className="hud-closeup-anchor">
          <CloseupBoard data={closeupData} visible={showCloseupBoard && cameraMode === 'closeup' && !cleanMode} onClose={() => setShowCloseupBoard(false)} vocab={vocab} />
        </div>

        {aiError && !cleanMode && (
          <div className="ai-error-pill" title={aiError}>
            IA sem resposta nesta leva — grupos de IA usaram a regra local. {aiError.slice(0, 120)}
          </div>
        )}

        {selectedAgent && selectedSpecies && !cleanMode && (
          <aside className={`hud-card inspector-card ${eventLogOpen ? 'beside-log' : ''}`}>
            <div className="inspector-head">
              <span className="legend-dot" style={{ backgroundColor: selectedSpecies.color }} />
              <strong>
                {selectedSpecies.name} #{selectedAgent.id}
                {selectedAgent.isLeader ? ' 👑' : ''}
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
              <span>Idade: {selectedAgent.age}</span>
              <span>
                {vocab.coopPast}: {selectedAgent.totalCoops}
              </span>
              <span>
                {vocab.defectPast}: {selectedAgent.totalDefects}
              </span>
              {(rules.scenario === 'economy-100' || rules.scenario === 'politics') && (
                <span>Saldo: ${selectedAgent.wealth.toFixed(0)}</span>
              )}
              {rules.scenario === 'debate' && <span>Convicção: {Math.round(selectedAgent.conviction * 100)}%</span>}
              {rules.scenario === 'societies' && (
                <>
                  <span>Capital: {selectedAgent.wealth.toFixed(1)}</span>
                  <span>Renda: {(selectedAgent.income ?? 0).toFixed(2)}</span>
                  <span>Comeu: {Math.round((selectedAgent.fed ?? 0) * 100)}%</span>
                  <span>Habilidade: {(selectedAgent.skill ?? 1).toFixed(2)}</span>
                  {selectedAgent.soldier && <span>🛡️ Soldado</span>}
                </>
              )}
              {selectedAgent.convertedFrom && (
                <span>Veio de: {species.find((s) => s.id === selectedAgent.convertedFrom)?.name ?? selectedAgent.convertedFrom}</span>
              )}
            </div>
            <div className="inspector-stats">
              <span>Nasceu: {vocab.timeLabel.toLowerCase()} {selectedAgent.birthGen}</span>
              {selectedAgent.lastAction && (
                <span>Última: {selectedAgent.lastAction === 'cooperate' ? vocab.coopPast : vocab.defectPast}</span>
              )}
              {selectedAgent.totalMistakes > 0 && <span>Erros: {selectedAgent.totalMistakes}</span>}
              {selectedAgent.totalForgives > 0 && <span>Perdoou: {selectedAgent.totalForgives}</span>}
              {rules.scenario === 'territory' && <span>Força: {selectedAgent.wealth.toFixed(1)}</span>}
              <span title={selectedSpecies.shortDesc}>Estratégia: {selectedSpecies.shortDesc}</span>
            </div>
            {selectedAgent.lastThought && <div className="inspector-thought">“{selectedAgent.lastThought}”</div>}
            <div className="inspector-actions">
              <button
                type="button"
                className={`mini-chip ${cameraMode === 'follow' ? 'active' : ''}`}
                onClick={() => (cameraMode === 'follow' ? handleCameraChange('overview') : followSelected())}
                title="Câmera segue este agente (F)"
              >
                <Crosshair size={12} /> {cameraMode === 'follow' ? 'Parar de seguir' : 'Seguir'}
              </button>
            </div>
          </aside>
        )}

        {rules.scenario === 'societies' && selectedSociety && selectedSocietyMetrics && !cleanMode && (
          <aside className={`hud-card inspector-card society-inspector ${eventLogOpen ? 'beside-log' : ''}`}>
            <div className="inspector-head">
              <span className="legend-dot" style={{ backgroundColor: selectedSociety.color }} />
              <strong>{selectedSociety.name}</strong>
              <button type="button" className="icon-ghost-btn" onClick={() => setSelectedSocietyId(null)} title="Fechar">
                ×
              </button>
            </div>
            <div className="soc-xray-grid">
              <div>
                <span>População</span>
                <strong>{selectedSocietyMetrics.population}</strong>
              </div>
              <div>
                <span>PIB / pessoa</span>
                <strong>{selectedSocietyMetrics.gdpPerCapita.toFixed(1).replace('.', ',')}</strong>
              </div>
              <div>
                <span>Bem-estar</span>
                <strong>{Math.round(selectedSocietyMetrics.wellbeing * 100)}%</strong>
              </div>
              <div>
                <span>Fome</span>
                <strong>{Math.round(selectedSocietyMetrics.hungerRate * 100)}%</strong>
              </div>
              <div>
                <span>Tecnologia</span>
                <strong>×{selectedSocietyMetrics.tech.toFixed(1).replace('.', ',')}</strong>
              </div>
              <div>
                <span>Desigualdade</span>
                <strong>{selectedSocietyMetrics.gini.toFixed(2).replace('.', ',')}</strong>
              </div>
              <div>
                <span>Solo</span>
                <strong>{Math.round(selectedSocietyMetrics.soil * 100)}%</strong>
              </div>
              <div>
                <span>Exército</span>
                <strong>{selectedSocietyMetrics.soldiers}</strong>
              </div>
            </div>
            <div className="soc-xray-policy">
              <span>Política: <strong>{POLICY_INFO[selectedSocietyMetrics.policy]?.label ?? selectedSocietyMetrics.policy}</strong></span>
              {selectedSocietyMetrics.policyWhy && <small>{selectedSocietyMetrics.policyWhy}</small>}
            </div>
          </aside>
        )}

        {!cleanMode && (
          <div className="hud-dock" ref={dockRef}>
            <button
              type="button"
              className={`dock-play-btn ${isPlaying ? 'is-playing' : ''}`}
              onClick={() => setIsPlaying((p) => !p)}
              title="Play / Pause (Espaço)"
            >
              {isPlaying ? <Pause size={15} /> : <Play size={15} />}
              <span>{aiBusy ? 'IA…' : isPlaying ? 'Pausar' : 'Rodar'}</span>
            </button>

            <button
              type="button"
              className="dock-btn"
              onClick={() => {
                setIsPlaying(false);
                void advanceOneGeneration(false);
              }}
              title={`Avançar 1 ${vocab.timeLabel.toLowerCase()} (→)`}
            >
              <StepForward size={15} />
            </button>

            <button
              type="button"
              className="dock-btn"
              disabled={Boolean(fastRun) || generation >= targetGenerations}
              onClick={runRemaining}
              title={`Rodar rápido até ${vocab.timeLabel.toLowerCase()} ${targetGenerations}`}
            >
              <Zap size={14} />
            </button>

            <button type="button" className="dock-btn" onClick={() => resetWorld(rules, species)} title="Reiniciar (R)">
              <RotateCcw size={14} />
            </button>

            <div className="dock-divider" />

            <div className="speed-group" role="group" aria-label="Velocidade">
              {DOCK_SPEEDS.map((v) => (
                <button
                  key={v}
                  type="button"
                  className={`speed-btn ${speed === v ? 'active' : ''}`}
                  onClick={() => setSpeed(v)}
                  title={`Velocidade ${speedLabel(v)}`}
                >
                  {speedLabel(v)}
                </button>
              ))}
            </div>

            <div className="dock-divider" />

            <div className="cam-group" role="group" aria-label="Câmera">
              <button type="button" className={`cam-btn ${cameraMode === 'overview' ? 'active' : ''}`} onClick={() => handleCameraChange('overview')} title="Visão livre da ilha (I)">
                Ilha
              </button>
              <button type="button" className={`cam-btn ${cameraMode === 'closeup' ? 'active' : ''}`} onClick={() => handleCameraChange('closeup')} title="Aproximar da ação">
                Close
              </button>
              <button type="button" className={`cam-btn ${cameraMode === 'top' ? 'active' : ''}`} onClick={() => handleCameraChange('top')} title="Vista de cima (T)">
                Cima
              </button>
              <button type="button" className={`cam-btn ${cameraMode === 'cinema' ? 'active' : ''}`} onClick={() => handleCameraChange('cinema')} title="Órbita cinematográfica (O)">
                <Camera size={13} />
              </button>
              {selectedAgent && (
                <button type="button" className={`cam-btn ${cameraMode === 'follow' ? 'active' : ''}`} onClick={followSelected} title="Seguir agente (F)">
                  <Crosshair size={13} />
                </button>
              )}
            </div>

            {rules.scenario === 'societies' && (
              <>
                <div className="dock-divider" />
                <div className="lens-group" role="group" aria-label="Lente do mapa">
                  {MAP_LENSES.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      className={`cam-btn ${mapLens === l.id ? 'active' : ''}`}
                      onClick={() => handleMapLensChange(l.id)}
                      title={l.hint}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
              </>
            )}

            <div className="dock-divider" />

            <button
              type="button"
              className={`dock-btn dock-lab-btn ${panelOpen ? 'is-on' : ''}`}
              onClick={() => setPanelOpen((v) => !v)}
              title="Ajustar regras e grupos (B)"
            >
              <SlidersHorizontal size={14} />
              <span>Lab</span>
            </button>

            <button type="button" className="dock-btn" onClick={() => setCleanMode(true)} title="Modo limpo sem interface (H)">
              <EyeOff size={14} />
            </button>
          </div>
        )}

        {cleanMode && !videoOpen && (
          <button type="button" className="clean-exit-btn" onClick={() => setCleanMode(false)} title="Mostrar interface (H)">
            <Eye size={14} />
          </button>
        )}

        {fastRun && (
          <div className="fastrun-bar" role="status">
            <div className="fastrun-text">
              {fastRun.ai ? <Bot size={14} /> : <Zap size={14} />}
              {fastRun.ai ? 'IA decidindo' : 'Lote rápido'}: {fastRun.done} / {fastRun.total} {pluralTime(vocab.timeLabel, fastRun.total)}
            </div>
            <div className="fastrun-track">
              <div className="fastrun-fill" style={{ width: `${Math.round((fastRun.done / Math.max(1, fastRun.total)) * 100)}%` }} />
            </div>
            <button type="button" className="mini-chip" onClick={cancelFastForward} title="Parar (Esc)">
              Parar
            </button>
          </div>
        )}

        {aiBusy && !fastRun && !cleanMode && (
          <div className="ai-wait-pill" role="status">
            <Bot size={13} className="spin-slow" />
            IA pensando{aiWaitStart !== null ? ` · ${((aiWaitNow - aiWaitStart) / 1000).toFixed(1).replace('.', ',')} s` : ''}
            {lastBatch ? ` · última leva ${(lastBatch.ms / 1000).toFixed(1).replace('.', ',')} s${lastBatch.cached ? `, ${lastBatch.cached} do cache` : ''}` : ''}
            {settings.fastAi ? ' · modo rápido' : ''}
          </div>
        )}

        {toast && (
          <div className={`game-toast tone-${toast.tone}`} role="status" onClick={() => setToast(null)}>
            {toast.text}
          </div>
        )}

        {eventLogOpen && !cleanMode && (
          <EventLogPanel
            events={events}
            species={species}
            vocab={vocab}
            onClose={() => setEventLogOpen(false)}
            onExport={() =>
              void writeFile(`eventos_${fileSlug(simName)}_${fileStamp()}.csv`, eventsToCsv(events, species), 'text/csv;charset=utf-8', 'Log de eventos')
            }
          />
        )}

        <input
          ref={loadFileRef}
          type="file"
          accept=".json,application/json"
          style={{ display: 'none' }}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) loadStateText(await file.text());
          }}
        />

        <VideoStudio
          open={videoOpen}
          onClose={() => {
            setVideoOpen(false);
            setCleanMode(false);
          }}
          getSceneCanvas={() => worldRef.current?.getCanvas() ?? null}
          getOverlay={getOverlay}
          isPlaying={isPlaying}
          onPlay={setIsPlaying}
          onRestart={() => {
            // Vídeo de uma run do histórico: "começar do zero" repete a mesma semente (a mesma história)
            const seed = videoSeedRef.current;
            resetWorld(seed !== undefined ? { ...rulesRef.current, seed } : rulesRef.current, speciesRef.current);
          }}
          onCameraMode={handleCameraChange}
          onCleanMode={setCleanMode}
          defaultTitle={simName}
          defaultSubtitle={scenarioInfo?.label ?? ''}
          youtubeText={youtubeText}
          runId={currentRunId}
          onVideoSaved={() => setHistoryRefresh((k) => k + 1)}
        narrationNote={narrationNote}
          generation={generation}
        />
      </main>

      {!cleanMode && panelOpen && (
        <aside className="lab-sidebar">
          <div className="sidebar-header">
            <div>
              <div className="sidebar-title">{activePreset?.badge || scenarioInfo?.label || 'Laboratório'}</div>
              <div className="sidebar-sub">{activePreset?.tagline || simName}</div>
            </div>
            <button type="button" className="icon-ghost-btn sidebar-close-btn" onClick={() => setPanelOpen(false)} title="Recolher painel">
              <ChevronRight size={16} className="sidebar-close-chevron" />
              <X size={18} className="sidebar-close-x" />
              <span className="sidebar-close-label">Fechar</span>
            </button>
          </div>

          <nav className="sidebar-tabs" aria-label="Módulos do laboratório">
            <button type="button" className={activeTab === 'species' ? 'active' : ''} onClick={() => setActiveTab('species')}>
              <Users size={14} /> {vocab.groupLabelPlural}
            </button>
            <button type="button" className={activeTab === 'rules' ? 'active' : ''} onClick={() => setActiveTab('rules')}>
              <SlidersHorizontal size={14} /> Regras
            </button>
            <button type="button" className={activeTab === 'batch' ? 'active' : ''} onClick={() => setActiveTab('batch')}>
              <FlaskConical size={14} /> Lote
            </button>
            <button type="button" className={activeTab === 'ai' ? 'active' : ''} onClick={() => setActiveTab('ai')}>
              <Bot size={14} /> IA
            </button>
          </nav>

          <div className="sidebar-body">
            {activeTab === 'species' && (
              <SpeciesTab
                species={species}
                liveCounts={liveCounts}
                availableModels={aiStatus?.models || []}
                defaultAiModel={defaultAiModel}
                onUpdateSpecies={handleSpeciesChange}
                onInjectLive={handleInjectLive}
                scenario={rules.scenario}
                vocab={vocab}
                mode="live"
              />
            )}
            {activeTab === 'rules' && (
              <RulesTab rules={rules} onChangeRules={handleRulesChange} mode="live" speciesForRuling={species} />
            )}
            {activeTab === 'batch' && <BatchLabTab rules={rules} species={species} />}
            {activeTab === 'ai' && (
              <AiTab
                aiStatus={aiStatus}
                liveLlmEnabled={liveLlmEnabled}
                defaultModel={defaultAiModel}
                routerId={routerId}
                aiBusy={aiBusy}
                thoughts={aiThoughts}
                lastBatch={lastBatch}
                onToggleLiveLlm={setLiveLlmEnabled}
                onChangeDefaultModel={setDefaultAiModel}
                onChangeRouter={(id) => {
                  setRouterId(id);
                  routerIdRef.current = id;
                  void refreshAi();
                }}
                onRefreshStatus={() => void refreshAi()}
              />
            )}
          </div>

          <div className="sidebar-footer">
            <button type="button" className="btn-apply-reset" onClick={() => resetWorld(rules, species)}>
              <RotateCcw size={14} /> Reiniciar com população atual
            </button>
          </div>
        </aside>
      )}

      <HistoryPanel
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        currentRunId={currentRunId}
        refreshKey={historyRefresh}
        onRerun={handleRerun}
        onMakeVideo={handleMakeVideo}
      />

      {helpOpen && <HelpOverlay onClose={() => setHelpOpen(false)} version={appVersion} />}
      {settingsOpen && (
        <SettingsModal
          settings={settings}
          models={aiStatus?.models ?? []}
          onChange={updateSettings}
          onClose={() => setSettingsOpen(false)}
          version={appVersion}
          onOpenFolder={desktop() ? (kind) => void desktop()!.abrirPasta(kind) : undefined}
        />
      )}

      {setupOpen && (
        <SetupWizard
          initial={setupInitial}
          aiStatus={aiStatus}
          onRefreshAi={() => void refreshAi()}
          onStart={handleSetupStart}
          onCancel={setupDismissable ? () => setSetupOpen(false) : undefined}
        />
      )}
    </div>
  );
}
export default App;
