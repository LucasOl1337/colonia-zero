import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Camera,
  ChevronRight,
  Clapperboard,
  Eye,
  EyeOff,
  FastForward,
  FlaskConical,
  History,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Settings2,
  SlidersHorizontal,
  StepForward,
  Users,
} from 'lucide-react';
import { AiTab } from './components/AiTab';
import { BatchLabTab } from './components/BatchLabTab';
import { CloseupBoard } from './components/CloseupBoard';
import { HistoryPanel } from './components/HistoryPanel';
import { PopulationChart } from './components/PopulationChart';
import { RulesTab } from './components/RulesTab';
import { SetupWizard } from './components/SetupWizard';
import { SpeciesTab } from './components/SpeciesTab';
import { VideoStudio } from './components/VideoStudio';
import { fetchAiStatus, OFFLINE_AI_STATUS, requestAiDecisions } from './engine/aiClient';
import { AI_FAMILY_DEFAULT_MODEL, type AiBatchMeta, type AiStatus } from './engine/aiModels';
import type { RunRecord, SimConfig, VideoOverlayState } from './engine/appTypes';
import { configFromPreset, loadLastConfig, saveLastConfig } from './engine/configStore';
import { governmentLine, mainMetric, metricValue } from './engine/metrics';
import { PRESETS } from './engine/presets';
import { appendToRun, createRunRecord, getRun, saveRun, youtubePackage } from './engine/runHistory';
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
} from './scene/worldController';

type SidebarTab = 'species' | 'rules' | 'batch' | 'ai';
type SpeedOption = 0.5 | 1 | 2 | 5 | 20;

const FALLBACK_PRESET = PRESETS.find((p) => p.id === 'mundo-4') || PRESETS[0];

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
};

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
  const [events, setEvents] = useState<WorldEvent[]>([]);
  const [banner, setBanner] = useState<WorldEvent | null>(null);
  const [selectedAgent, setSelectedAgent] = useState<AgentState | null>(null);
  const [callouts, setCallouts] = useState<FloatingCallout[]>([]);
  const [closeupData, setCloseupData] = useState<CloseupHudData | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [injectId, setInjectId] = useState<string>('');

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
    }),
    [],
  );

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
    setEvents((prev) => [...prev, ...list].slice(-40));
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

      world.configureWorld(rulesRef.current.foodSpots, rulesRef.current.scenario, speciesRef.current, rulesRef.current.vocab);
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
    },
    [recordFrame, showEvents, syncAfterStep],
  );

  const runAiStep = (eng: SimulationEngine) => {
    const epoch = epochRef.current;
    const promise = eng.stepGenerationAsync(async (items) => {
      const { results, meta } = await requestAiDecisions(items, defaultModelRef.current, routerIdRef.current);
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

      if (spd >= 20 && !hasLiveAi() && !prefetchRef.current && !(videoOpenRef.current && narrationRef.current)) {
        // Turbo: 4 gerações por quadro
        let lastFrame: GenerationFrame | null = null;
        for (let i = 0; i < 4; i++) {
          if (eng.agents.length === 0) break;
          lastFrame = eng.stepGenerationSync();
          recordFrame(lastFrame);
          if (lastFrame.events.length > 0) {
            showEvents(lastFrame.events);
            if (!isPlayingRef.current) break;
          }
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
      worldRef.current?.syncInitialAgents(engineRef.current.agents, nextSpecies);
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
      setCallouts([]);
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
    worldRef.current?.syncInitialAgents(engineRef.current.agents, engineRef.current.speciesList);
    setHistory([...engineRef.current.history]);
  };

  const handleCameraChange = useCallback((mode: CameraMode) => {
    setCameraMode(mode);
    worldRef.current?.setCameraMode(mode);
    if (mode === 'closeup') {
      setShowCloseupBoard(true);
    }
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

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (setupOpen || historyOpen) return;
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
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        openSetup();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [advanceOneGeneration, resetWorld, setupOpen, historyOpen]);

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
  const vocab = rules.vocab;
  const govLine = governmentLine(latestSnap, species);
  const aliveGroups = species.filter((s) => (liveCounts[s.id] || 0) > 0 || s.enabled);
  const injectTarget = species.find((s) => s.id === injectId) ?? aliveGroups[aliveGroups.length - 1] ?? species[0];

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

        <div className="callouts-layer" aria-hidden="true">
          {callouts.map((c) => (
            <div key={c.id} className={`floating-callout tone-${c.tone}`} style={{ left: `${c.x}px`, top: `${c.y}px` }}>
              {c.label}
            </div>
          ))}
        </div>

        {!cleanMode && (
          <header className="hud-top-left">
            <div className="brand-pill">
              <span className="brand-dot" />
              <span className="brand-name">COLÔNIA ZERO</span>
            </div>

            <button type="button" className="scenario-pill" onClick={openSetup} title="Menu de configuração (M)">
              <Settings2 size={14} />
              <span className="scenario-pill-text">
                <strong>{simName}</strong>
                <small>{scenarioInfo?.label ?? rules.scenario}</small>
              </span>
            </button>

            <div className="gen-badge">
              <span>{vocab.timeLabel}</span>
              <strong>{generation}</strong>
            </div>

            <button type="button" className="hud-icon-btn" onClick={() => setHistoryOpen(true)} title="Histórico de runs">
              <History size={15} />
            </button>
            <button
              type="button"
              className={`hud-icon-btn ${videoOpen ? 'active' : ''}`}
              onClick={() => handleMakeVideo()}
              title="Estúdio de vídeo (YouTube)"
            >
              <Clapperboard size={15} />
            </button>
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
            <PopulationChart
              history={history}
              species={species}
              scenario={rules.scenario}
              collapsed={chartCollapsed}
              onToggleCollapse={() => setChartCollapsed((c) => !c)}
            />
            {(govLine || events.length > 0) && !chartCollapsed && (
              <div className="hud-card timeline-card">
                {govLine && <div className="gov-line">🏛️ {govLine}</div>}
                {events
                  .slice(-4)
                  .reverse()
                  .map((e, i) => (
                    <div key={`${e.generation}-${i}`} className={`timeline-item kind-${e.kind}`}>
                      <span>{EVENT_ICON[e.kind]}</span>
                      <span className="timeline-gen">
                        {vocab.timeLabel.slice(0, 1)}
                        {e.generation}
                      </span>
                      <span className="timeline-text">{e.text}</span>
                    </div>
                  ))}
              </div>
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
          <aside className="hud-card inspector-card">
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
              {selectedAgent.convertedFrom && (
                <span>Veio de: {species.find((s) => s.id === selectedAgent.convertedFrom)?.name ?? selectedAgent.convertedFrom}</span>
              )}
            </div>
            {selectedAgent.lastThought && <div className="inspector-thought">“{selectedAgent.lastThought}”</div>}
          </aside>
        )}

        {!cleanMode && (
          <div className="hud-dock">
            <button
              type="button"
              className={`dock-play-btn ${isPlaying ? 'is-playing' : ''}`}
              onClick={() => setIsPlaying((p) => !p)}
              title="Play / Pause (Espaço)"
            >
              {isPlaying ? <Pause size={17} /> : <Play size={17} />}
              <span>{aiBusy ? 'IA pensando…' : isPlaying ? 'Pausar' : 'Rodar'}</span>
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
              <StepForward size={16} />
            </button>

            <button type="button" className="dock-btn" onClick={() => resetWorld(rules, species)} title="Reiniciar (R)">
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
                  title={v === 20 ? 'Turbo (sem animação; com IA ao vivo vira 5×)' : `Velocidade ${v}×`}
                >
                  {v === 20 ? <FastForward size={13} /> : `${v}×`}
                </button>
              ))}
            </div>

            <div className="dock-divider" />

            <div className="cam-group" role="group" aria-label="Câmera">
              <button type="button" className={`cam-btn ${cameraMode === 'overview' ? 'active' : ''}`} onClick={() => handleCameraChange('overview')} title="Visão da ilha">
                Ilha
              </button>
              <button type="button" className={`cam-btn ${cameraMode === 'closeup' ? 'active' : ''}`} onClick={() => handleCameraChange('closeup')} title="Close-up num encontro + placar">
                Close
              </button>
              <button type="button" className={`cam-btn ${cameraMode === 'cinema' ? 'active' : ''}`} onClick={() => handleCameraChange('cinema')} title="Órbita suave para vídeo">
                <Camera size={13} />
              </button>
            </div>

            <div className="dock-divider" />

            {injectTarget && (
              <div className="dock-inject">
                <select
                  aria-label="Grupo para soltar na ilha"
                  value={injectTarget.id}
                  onChange={(e) => setInjectId(e.target.value)}
                >
                  {species.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="dock-inject-btn"
                  onClick={() => handleInjectLive(injectTarget.id, 1)}
                  title={`Soltar +1 ${injectTarget.name} agora`}
                  style={{ borderColor: injectTarget.color }}
                >
                  <Plus size={14} /> 1
                </button>
              </div>
            )}

            <div className="dock-divider" />

            <button type="button" className="dock-btn" onClick={() => setCleanMode(true)} title="Modo gravação limpo (H)">
              <EyeOff size={15} />
            </button>
          </div>
        )}

        {cleanMode && !videoOpen && (
          <button type="button" className="clean-exit-btn" onClick={() => setCleanMode(false)} title="Mostrar interface (H)">
            <Eye size={14} />
          </button>
        )}

        {!cleanMode && !panelOpen && (
          <button type="button" className="sidebar-reopen-btn" onClick={() => setPanelOpen(true)} title="Abrir laboratório">
            <SlidersHorizontal size={15} /> Lab
          </button>
        )}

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
            <button type="button" className="icon-ghost-btn" onClick={() => setPanelOpen(false)} title="Recolher painel">
              <ChevronRight size={16} />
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
