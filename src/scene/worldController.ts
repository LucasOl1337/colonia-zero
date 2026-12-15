import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { DEFAULT_VOCAB } from '../engine/scenarios';
import type {
  AgentState,
  EncounterRecord,
  GenerationFrame,
  RoundEvent,
  ScenarioId,
  ScenarioVocab,
  SpeciesConfig,
  WorldEventKind,
} from '../engine/types';
import { CreatureFactory, type CreatureVisual } from './creatureFactory';
import { createIslandDiorama, type IslandBundle } from './island';
import { createProceduralTextures, type TextureBundle } from './textures';

/** overview = ilha (câmera livre), top = vista de cima, closeup = um encontro, cinema = órbita, follow = segue um agente. */
export type CameraMode = 'overview' | 'closeup' | 'top' | 'cinema' | 'follow';

/** Qualidade gráfica: baixa desliga sombra e reduz a resolução (PCs mais fracos). */
export type GraphicsQuality = 'baixa' | 'media' | 'alta';

/**
 * Tom visual de um aviso flutuante; vira a classe `.floating-callout.tone-<tom>`.
 * - error/forgive/fight/thought/coop: jogadas e rodadas (todos os cenários)
 * - conquest/assimilated/converted/plunder/alliance: desfechos de território e debate
 * - election/coup/domination/consensus/policy: eventos do mundo (WorldEvent)
 */
export type CalloutTone =
  | 'error'
  | 'forgive'
  | 'fight'
  | 'thought'
  | 'coop'
  | 'conquest'
  | 'assimilated'
  | 'converted'
  | 'plunder'
  | 'alliance'
  | WorldEventKind;

export const CALLOUT_TONES: readonly CalloutTone[] = [
  'error',
  'forgive',
  'fight',
  'thought',
  'coop',
  'conquest',
  'assimilated',
  'converted',
  'plunder',
  'alliance',
  'election',
  'coup',
  'domination',
  'consensus',
  'policy',
];

export interface FloatingCallout {
  id: string;
  x: number;
  y: number;
  label: string;
  tone: CalloutTone;
}

export interface CloseupHudData {
  spotIndex: number;
  speciesA: SpeciesConfig;
  speciesB: SpeciesConfig;
  agentAId: number;
  agentBId: number;
  encounter: EncounterRecord;
  currentRoundIndex: number;
}

interface AgentMotionTrack {
  visual: CreatureVisual;
  startPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  lookTarget: THREE.Vector3;
  encounter?: EncounterRecord;
  side?: 'A' | 'B';
  willDie: boolean;
  isNewborn: boolean;
  wealthScale: number;
  conviction: number;
  /** Grupo novo a aplicar na resolução do ciclo (conversão/assimilação). */
  pendingSpecies?: SpeciesConfig;
  /** Momento (relógio da cena) em que trocou de pele; dirige o "pop". */
  popStart: number;
}

interface BurstParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface CalloutCandidate {
  callout: FloatingCallout;
  priority: number;
}

const WALK_END = 0.28;
const ACTION_END = 0.8;
const POP_DURATION = 0.55;
const MAX_CONVICTION_RINGS = 640;

const upper = (text: string): string => text.toLocaleUpperCase('pt-BR');
const WHITE = new THREE.Color(0xffffff);

export class World3DController {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget;
  private textures: TextureBundle;
  private island: IslandBundle;
  private factory: CreatureFactory;

  private creaturesGroup = new THREE.Group();
  private particlesGroup = new THREE.Group();
  private particleGeo = new THREE.SphereGeometry(0.085, 8, 8);
  private burstParticles: BurstParticle[] = [];
  private leaderMarker: THREE.Group;
  private convictionRings: THREE.InstancedMesh;

  private agentTracks = new Map<number, AgentMotionTrack>();
  private speciesMap = new Map<string, SpeciesConfig>();
  private currentFrame: GenerationFrame | null = null;
  private currentScenario: ScenarioId = 'food-dilemma';
  private vocab: ScenarioVocab = DEFAULT_VOCAB['food-dilemma'];
  private phaseProgress = 1; // 0 -> 1 through a generation animation
  private frameIsInstant = true;
  private resolvedApplied = true;
  private lastRoundBurstIndex = -1;
  private featuredEncounter: EncounterRecord | null = null;
  private selectedAgentId: number | null = null;
  private leaderAgentId: number | null = null;

  private cameraMode: CameraMode = 'overview';
  private desiredCamPos = new THREE.Vector3(0, 21.5, 31.5);
  private desiredTarget = new THREE.Vector3(0, -1.2, 0.6);
  private isTransitioningCamera = false;
  private cinemaAngle = 0;
  private cinemaTime = 0;
  private cinemaPos = new THREE.Vector3();
  private cinemaTarget = new THREE.Vector3();
  private followAgentId: number | null = null;
  private followOffset = new THREE.Vector3(0, 5.4, 8.2);
  private followPos = new THREE.Vector3();
  private sun!: THREE.DirectionalLight;
  private quality: GraphicsQuality = 'alta';

  private raycaster = new THREE.Raycaster();
  private pointerDownPos = { x: 0, y: 0 };
  private rafId = 0;
  private clock = new THREE.Clock();
  private elapsed = 0;
  private lastCalloutEmit = 0;
  private resizeObserver: ResizeObserver;
  private tmpMatrix = new THREE.Matrix4();
  private tmpVec = new THREE.Vector3();
  private tmpScale = new THREE.Vector3();
  private tmpQuat = new THREE.Quaternion();
  private tmpColor = new THREE.Color();

  public onSelectAgent?: (agentId: number | null) => void;
  /** A câmera saiu sozinha de um modo (arrasto na órbita, agente seguido que morreu). */
  public onCameraModeChange?: (mode: CameraMode) => void;
  /** O navegador derrubou o WebGL (pouca memória no celular) ou devolveu. */
  public onContextChange?: (lost: boolean) => void;
  public onCalloutsUpdate?: (callouts: FloatingCallout[], closeup: CloseupHudData | null) => void;

  constructor(container: HTMLElement) {
    this.container = container;

    const width = Math.max(320, container.clientWidth);
    const height = Math.max(240, container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      // O gravador de vídeo copia o canvas para um 2D a cada quadro
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.textures = createProceduralTextures();
    this.scene.background = this.textures.skyTexture;
    this.scene.fog = new THREE.FogExp2(0xd9ecff, 0.0085);

    // Studio PBR environment reflections
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envRT = this.pmrem.fromScene(new RoomEnvironment(), 0.04);
    this.scene.environment = this.envRT.texture;
    this.scene.environmentIntensity = 0.55;

    this.camera = new THREE.PerspectiveCamera(38, width / height, 0.2, 180);
    this.camera.position.copy(this.desiredCamPos);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.maxPolarAngle = Math.PI * 0.46;
    this.controls.minDistance = 4.2;
    this.controls.maxDistance = 54;
    this.controls.target.copy(this.desiredTarget);
    this.controls.addEventListener('start', () => {
      this.isTransitioningCamera = false;
      if (this.cameraMode === 'cinema') {
        this.cameraMode = 'overview';
        this.onCameraModeChange?.('overview');
      }
      // Seguindo um agente: arrastar só muda o ângulo; a câmera continua indo atrás dele
    });
    this.controls.addEventListener('end', () => {
      this.followEntering = 0;
    });

    // Warm three-point daylight diorama lighting
    const hemi = new THREE.HemisphereLight(0xdaf0ff, 0x6c8a56, 1.05);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff5e0, 1.85);
    sun.position.set(16, 26, 15);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 6;
    sun.shadow.camera.far = 65;
    const d = 17.5;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.02;
    this.scene.add(sun);
    this.sun = sun;

    const rim = new THREE.DirectionalLight(0xaad8ff, 0.65);
    rim.position.set(-18, 12, -16);
    this.scene.add(rim);

    this.island = createIslandDiorama(this.textures);
    this.scene.add(this.island.group);

    this.factory = new CreatureFactory(this.textures);
    this.scene.add(this.creaturesGroup);
    this.scene.add(this.particlesGroup);

    // Fora do grupo das criaturas: não entram no clique (raycast)
    this.leaderMarker = this.factory.createLeaderMarker();
    this.leaderMarker.visible = false;
    this.scene.add(this.leaderMarker);
    this.convictionRings = this.factory.createConvictionRings(MAX_CONVICTION_RINGS);
    this.scene.add(this.convictionRings);

    // Celular com pouca memória pode derrubar o WebGL: avisa a interface e refaz o reflexo ao voltar
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);

    // Click picking
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.addEventListener('pointerup', this.handlePointerUp);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.animate();
  }

  /** Canvas WebGL da cena (criado com preserveDrawingBuffer para gravação). */
  public getCanvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  private handleResize(): void {
    const w = Math.max(320, this.container.clientWidth);
    const h = Math.max(240, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.onContextChange?.(true);
  };

  private handleContextRestored = (): void => {
    try {
      this.envRT.dispose();
      this.envRT = this.pmrem.fromScene(new RoomEnvironment(), 0.04);
      this.scene.environment = this.envRT.texture;
    } catch {
      // sem reflexo de estúdio: a cena continua com as luzes
    }
    this.onContextChange?.(false);
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
  };

  private handlePointerUp = (e: PointerEvent): void => {
    const dx = e.clientX - this.pointerDownPos.x;
    const dy = e.clientY - this.pointerDownPos.y;
    if (dx * dx + dy * dy > 36) return; // was an orbit drag

    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects(this.creaturesGroup.children, true);
    if (hits.length > 0) {
      let obj: THREE.Object3D | null = hits[0].object;
      while (obj && obj.userData.agentId === undefined) {
        obj = obj.parent;
      }
      const id = typeof obj?.userData.agentId === 'number' ? obj.userData.agentId : null;
      this.setSelectedAgent(id);
      this.onSelectAgent?.(id);
    } else {
      this.setSelectedAgent(null);
      this.onSelectAgent?.(null);
    }
  };

  public setSelectedAgent(agentId: number | null): void {
    this.selectedAgentId = agentId;
    for (const [id, track] of this.agentTracks.entries()) {
      track.visual.selectionRing.visible = id === agentId;
    }
  }

  /** Agente que a câmera "follow" acompanha (sem agente: o selecionado). */
  public setFollowAgent(agentId: number | null): void {
    this.followAgentId = agentId;
  }

  public getFollowAgent(): number | null {
    return this.followAgentId;
  }

  public setQuality(q: GraphicsQuality): void {
    this.quality = q;
    const dpr = window.devicePixelRatio || 1;
    this.renderer.setPixelRatio(q === 'baixa' ? Math.min(dpr, 0.85) : q === 'media' ? Math.min(dpr, 1.25) : Math.min(dpr, 2));
    const shadows = q !== 'baixa';
    if (this.renderer.shadowMap.enabled !== shadows) {
      this.renderer.shadowMap.enabled = shadows;
      this.sun.castShadow = shadows;
      // Materiais precisam recompilar quando a sombra liga ou desliga
      this.scene.traverse((o) => {
        const mat = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((m) => (m.needsUpdate = true));
        else if (mat) mat.needsUpdate = true;
      });
    }
    const size = q === 'alta' ? 2048 : 1024;
    if (shadows && this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null as unknown as THREE.WebGLRenderTarget;
    }
    this.handleResize();
  }

  public getQuality(): GraphicsQuality {
    return this.quality;
  }

  /** Pausa o desenho da cena (lote rápido sem render); a simulação continua no motor. */
  public setRenderPaused(paused: boolean): void {
    this.renderPaused = paused;
  }

  private renderPaused = false;

  public setCameraMode(mode: CameraMode): void {
    const wasCinema = this.cameraMode === 'cinema';
    this.cameraMode = mode;
    if (mode === 'follow') {
      if (this.followAgentId === null) this.followAgentId = this.selectedAgentId;
      this.followOffset.set(0, 5.4, 8.2);
      this.followEntering = 1.4;
      this.isTransitioningCamera = false;
      return;
    }
    if (mode === 'overview') {
      this.desiredCamPos.set(0, 21.5, 31.5);
      this.desiredTarget.set(0, -1.2, 0.6);
      this.isTransitioningCamera = true;
    } else if (mode === 'top') {
      this.desiredCamPos.set(0, 35, 3.6);
      this.desiredTarget.set(0, 0, 0);
      this.isTransitioningCamera = true;
    } else if (mode === 'closeup') {
      this.focusFeaturedEncounter();
    } else if (mode === 'cinema' && !wasCinema) {
      // Começa a órbita de onde a câmera está, sem salto
      this.cinemaAngle = Math.atan2(this.camera.position.x, this.camera.position.z);
      this.cinemaTime = 0;
      this.isTransitioningCamera = false;
    }
  }

  private focusFeaturedEncounter(): void {
    const enc = this.featuredEncounter;
    if (!enc || !this.island.spots[enc.spotIndex]) {
      this.desiredCamPos.set(0, 10, 14);
      this.desiredTarget.set(0, 0.4, 0);
      this.isTransitioningCamera = true;
      return;
    }
    const spotPos = this.island.spots[enc.spotIndex].position;
    // Território usa bandeira alta: enquadra um pouco mais aberto e mais alto
    const tall = this.currentScenario === 'territory' || this.currentScenario === 'politics' || this.currentScenario === 'economy-100';
    this.desiredTarget.set(spotPos.x, tall ? 0.75 : 0.55, spotPos.z);
    this.desiredCamPos.set(spotPos.x, tall ? 3.9 : 3.4, spotPos.z + (tall ? 5.8 : 5.2));
    this.isTransitioningCamera = true;
  }

  /**
   * Prepara a ilha para o cenário. `vocab` (rules.vocab) nomeia as jogadas nos avisos;
   * sem ele vale o vocabulário padrão do cenário.
   */
  public configureWorld(
    foodSpots: number,
    scenario: ScenarioId,
    species: SpeciesConfig[],
    vocab?: ScenarioVocab,
  ): void {
    this.currentScenario = scenario;
    this.vocab = vocab ?? DEFAULT_VOCAB[scenario] ?? DEFAULT_VOCAB['food-dilemma'];
    this.speciesMap = new Map(species.map((s) => [s.id, s]));
    this.island.rebuildSpots(foodSpots, scenario);
    this.island.setPalaceColor(null);
    this.leaderAgentId = null;
  }

  private perimeterPosition(index: number, total: number): THREE.Vector3 {
    const angle = (index / Math.max(1, total)) * Math.PI * 2;
    const r = this.island.radius - 1.55;
    return new THREE.Vector3(Math.cos(angle) * r, 0, Math.sin(angle) * r);
  }

  private computeWealthScales(agents: AgentState[]): Map<number, number> {
    const scales = new Map<number, number>();
    const sc = this.currentScenario;
    if (sc !== 'economy-100' && sc !== 'politics' && sc !== 'territory' && sc !== 'societies') return scales;
    let sum = 0;
    for (const a of agents) sum += Math.max(0, a.wealth);
    const mean = agents.length > 0 ? sum / agents.length : 0;
    if (mean <= 0) return scales;
    for (const a of agents) {
      scales.set(a.id, THREE.MathUtils.clamp(0.76 + Math.sqrt(Math.max(0, a.wealth) / mean) * 0.32, 0.72, 1.55));
    }
    return scales;
  }

  private findLeaderId(agents: AgentState[], frame?: GenerationFrame): number | null {
    for (const a of agents) if (a.isLeader) return a.id;
    return frame?.snapshot.government?.leaderAgentId ?? null;
  }

  public syncInitialAgents(agents: AgentState[], species: SpeciesConfig[], spotOwners?: Array<string | null>): void {
    this.speciesMap = new Map(species.map((s) => [s.id, s]));
    this.clearCreatures();
    this.currentFrame = null;
    this.featuredEncounter = null;
    this.phaseProgress = 1;
    this.frameIsInstant = true;
    this.resolvedApplied = true;

    const scales = this.computeWealthScales(agents);
    // Group by species around the perimeter just like the video intro ring!
    const sorted = [...agents].sort((a, b) => a.speciesId.localeCompare(b.speciesId));
    sorted.forEach((agent, idx) => {
      const sp = this.speciesMap.get(agent.speciesId);
      if (!sp) return;
      const visual = this.factory.create(agent.id, sp);
      const pos = this.perimeterPosition(idx, sorted.length);
      visual.root.position.copy(pos);
      visual.root.lookAt(0, 0, 0);
      visual.selectionRing.visible = agent.id === this.selectedAgentId;
      this.creaturesGroup.add(visual.root);

      this.agentTracks.set(agent.id, {
        visual,
        startPos: pos.clone(),
        targetPos: pos.clone(),
        lookTarget: new THREE.Vector3(0, 0, 0),
        willDie: false,
        isNewborn: false,
        wealthScale: scales.get(agent.id) ?? 1,
        conviction: agent.conviction ?? 0.5,
        popStart: -100,
      });
    });

    for (const spot of this.island.spots) {
      spot.itemLeft.scale.setScalar(1);
      spot.itemRight.scale.setScalar(1);
    }
    this.island.setSpotOwners(
      (this.currentScenario === 'territory' || this.currentScenario === 'societies') && spotOwners
        ? spotOwners.map((owner) => (owner ? (this.speciesMap.get(owner)?.color ?? null) : null))
        : [],
      false,
    );
    this.leaderAgentId = this.findLeaderId(agents);
    const leader = this.leaderAgentId !== null ? agents.find((a) => a.id === this.leaderAgentId) : undefined;
    this.island.setPalaceColor(leader ? (this.speciesMap.get(leader.speciesId)?.color ?? null) : null);
    this.onCalloutsUpdate?.([], null);
  }

  public applyGenerationFrame(frame: GenerationFrame, species: SpeciesConfig[], instant = false): void {
    this.speciesMap = new Map(species.map((s) => [s.id, s]));
    // Ciclo anterior que não chegou à resolução (pulo de quadros): aplica antes de seguir
    if (!this.resolvedApplied) this.applyResolution(true);
    this.currentFrame = frame;
    this.lastRoundBurstIndex = -1;
    this.frameIsInstant = instant;
    this.resolvedApplied = false;

    const diedSet = new Set(frame.diedAgentIds);
    const afterMap = new Map(frame.agentsAfter.map((a) => [a.id, a]));
    const encounterByAgent = new Map<number, { enc: EncounterRecord; side: 'A' | 'B' }>();

    for (const enc of frame.encounters) {
      encounterByAgent.set(enc.agentAId, { enc, side: 'A' });
      if (enc.agentBId !== null) {
        encounterByAgent.set(enc.agentBId, { enc, side: 'B' });
      }
    }

    this.leaderAgentId = this.findLeaderId(frame.agentsAfter, frame);

    // Pick the most interesting pair encounter for Closeup / HUD spotlight
    this.featuredEncounter = this.pickFeaturedEncounter(frame.encounters, diedSet);
    if (this.cameraMode === 'closeup') {
      this.focusFeaturedEncounter();
    }

    // Ensure every participating & surviving agent has a visual
    const activeIds = new Set<number>();
    for (const enc of frame.encounters) {
      activeIds.add(enc.agentAId);
      if (enc.agentBId !== null) activeIds.add(enc.agentBId);
    }
    for (const a of frame.agentsAfter) activeIds.add(a.id);

    // Remove stale visuals from previous generation's dead agents
    for (const [id, track] of Array.from(this.agentTracks.entries())) {
      if (!activeIds.has(id)) {
        this.creaturesGroup.remove(track.visual.root);
        this.agentTracks.delete(id);
      }
    }

    const scales = this.computeWealthScales(frame.agentsAfter);
    const total = Math.max(1, frame.agentsAfter.length);
    let edgeIdx = 0;

    for (const id of activeIds) {
      const existing = this.agentTracks.get(id);
      const afterAgent = afterMap.get(id);
      const encInfo = encounterByAgent.get(id);
      // Aparência no início do ciclo: grupo do encontro (antes de converter) ou o atual da malha
      const startSpeciesId =
        (encInfo ? (encInfo.side === 'A' ? encInfo.enc.speciesAId : encInfo.enc.speciesBId) : null) ||
        existing?.visual.speciesId ||
        afterAgent?.speciesId;
      const finalSpeciesId = afterAgent?.speciesId || startSpeciesId;
      const startSp = startSpeciesId ? this.speciesMap.get(startSpeciesId) : undefined;
      const finalSp = finalSpeciesId ? this.speciesMap.get(finalSpeciesId) : undefined;
      const sp = startSp ?? finalSp;
      if (!sp) continue;

      let visual = existing?.visual;
      let startPos = existing ? existing.visual.root.position.clone() : this.perimeterPosition(edgeIdx++, total);
      let isNewborn = false;

      if (!visual) {
        visual = this.factory.create(id, sp);
        isNewborn = Boolean(afterAgent?.justBorn);
        if (isNewborn && afterAgent && afterAgent.spotIndex >= 0 && this.island.spots[afterAgent.spotIndex]) {
          const spPos = this.island.spots[afterAgent.spotIndex].position;
          startPos = spPos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.9, 0, (Math.random() - 0.5) * 0.9));
        }
        visual.root.position.copy(startPos);
        visual.selectionRing.visible = id === this.selectedAgentId;
        this.creaturesGroup.add(visual.root);
      } else if (startSp && visual.speciesId !== startSp.id && !encInfo) {
        // Mudou de grupo sem encontro registrado: troca já
        this.factory.reskin(visual, startSp);
      }

      let targetPos = startPos.clone();
      let lookTarget = new THREE.Vector3(0, 0, 0);

      if (encInfo && this.island.spots[encInfo.enc.spotIndex]) {
        const spotPos = this.island.spots[encInfo.enc.spotIndex].position;
        if (encInfo.enc.agentBId === null) {
          targetPos = spotPos.clone().add(new THREE.Vector3(0, 0, 0.58));
          lookTarget = spotPos.clone();
        } else {
          const dir = encInfo.side === 'A' ? -1 : 1;
          targetPos = spotPos.clone().add(new THREE.Vector3(dir * 0.62, 0, 0.04));
          lookTarget = spotPos.clone().add(new THREE.Vector3(-dir * 0.62, 0, 0.04));
        }
      } else if (isNewborn) {
        targetPos = startPos.clone();
        lookTarget = new THREE.Vector3(0, 0, 0);
      } else {
        targetPos = this.perimeterPosition(edgeIdx++, total);
        lookTarget = new THREE.Vector3(0, 0, 0);
      }

      const pendingSpecies = finalSp && finalSp.id !== visual.speciesId ? finalSp : undefined;

      this.agentTracks.set(id, {
        visual,
        startPos,
        targetPos,
        lookTarget,
        encounter: encInfo?.enc,
        side: encInfo?.side,
        willDie: diedSet.has(id),
        isNewborn,
        wealthScale: scales.get(id) ?? 1,
        conviction: afterAgent?.conviction ?? existing?.conviction ?? 0.5,
        pendingSpecies,
        popStart: existing?.popStart ?? -100,
      });
    }

    this.phaseProgress = instant ? 1 : 0;
    if (instant) {
      this.updateTrackPoses(1);
    }
  }

  /** Fim do ciclo: troca de pele dos convertidos, bandeiras de território e palácio. */
  private applyResolution(silent: boolean): void {
    this.resolvedApplied = true;
    const frame = this.currentFrame;
    if (!frame) return;

    for (const track of this.agentTracks.values()) {
      const next = track.pendingSpecies;
      if (!next) continue;
      track.pendingSpecies = undefined;
      this.factory.reskin(track.visual, next);
      if (!silent) {
        track.popStart = this.elapsed;
        const pos = track.visual.root.position;
        this.spawnBurst(pos, new THREE.Color(next.color).getHex(), 7);
      }
    }

    if (this.currentScenario === 'territory' || this.currentScenario === 'societies') {
      const colors = (frame.spotOwners ?? []).map((owner) => (owner ? (this.speciesMap.get(owner)?.color ?? null) : null));
      this.island.setSpotOwners(colors, !silent);
    }
    if (this.currentScenario === 'societies' && frame.spotLevels) {
      this.island.setSpotLevels(frame.spotLevels);
    }

    if (this.currentScenario === 'politics') {
      const leader = this.leaderAgentId !== null ? frame.agentsAfter.find((a) => a.id === this.leaderAgentId) : undefined;
      const leaderSpecies = leader?.speciesId ?? frame.snapshot.government?.leaderSpeciesId ?? null;
      this.island.setPalaceColor(leaderSpecies ? (this.speciesMap.get(leaderSpecies)?.color ?? null) : null);
    }
  }

  private pickFeaturedEncounter(encounters: EncounterRecord[], diedSet: Set<number>): EncounterRecord | null {
    const pairs = encounters.filter((e) => e.agentBId !== null);
    if (pairs.length === 0) return null;
    const sc = this.currentScenario;

    // Prefer encounters with AI thoughts, mistakes/forgives, mixed species and,
    // per scenario, the dramatic outcomes (battle, conquest, conversion, plunder, leader)
    let best = pairs[0];
    let bestScore = -1;
    for (const enc of pairs) {
      let score = 0;
      if (enc.speciesAId !== enc.speciesBId) score += 3;
      for (const r of enc.rounds) {
        if (r.thoughtA || r.thoughtB) score += 8;
        if (r.mistakeA || r.mistakeB) score += 5;
        if (r.forgaveA || r.forgaveB) score += 6;
        if (r.outcome === 'fight') score += sc === 'territory' || sc === 'societies' ? 14 : 1;
        if ((r.outcome === 'a-exploits-b' || r.outcome === 'b-exploits-a') && sc !== 'food-dilemma') score += 2;
      }
      if (enc.convertedATo || enc.convertedBTo) score += sc === 'debate' ? 16 : 12;
      if (enc.conqueredBy && enc.agentBId !== null) score += 9;
      if (sc !== 'food-dilemma' && (diedSet.has(enc.agentAId) || (enc.agentBId !== null && diedSet.has(enc.agentBId)))) {
        score += 5;
      }
      if (this.leaderAgentId !== null && (enc.agentAId === this.leaderAgentId || enc.agentBId === this.leaderAgentId)) {
        score += 7;
      }
      if (score > bestScore) {
        bestScore = score;
        best = enc;
      }
    }
    return best;
  }

  public setPhaseProgress(progress: number): void {
    this.phaseProgress = THREE.MathUtils.clamp(progress, 0, 1);
  }

  private spawnBurst(pos: THREE.Vector3, colorHex: number, count = 6): void {
    if (this.burstParticles.length > 90) return;
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.9,
      });
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.position.set(pos.x, pos.y + 0.5, pos.z);
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      const speed = 1.0 + Math.random() * 1.4;
      const vel = new THREE.Vector3(Math.cos(ang) * speed, 1.8 + Math.random() * 1.3, Math.sin(ang) * speed);
      this.particlesGroup.add(mesh);
      this.burstParticles.push({ mesh, vel, life: 0, maxLife: 0.55 + Math.random() * 0.25 });
    }
  }

  private updateParticles(dt: number): void {
    for (let i = this.burstParticles.length - 1; i >= 0; i--) {
      const p = this.burstParticles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particlesGroup.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.burstParticles.splice(i, 1);
        continue;
      }
      p.vel.y -= 5.2 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      const t = p.life / p.maxLife;
      p.mesh.scale.setScalar(1 - t * 0.75);
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = 1 - t;
    }
  }

  /** Recursos do ponto (pão, moedas) somem durante o encontro; caixotes e púlpitos ficam. */
  private spotItemsShrink(): boolean {
    const sc = this.currentScenario;
    return sc === 'food-dilemma' || sc === 'economy-100' || sc === 'politics';
  }

  private roundBurstColor(r: RoundEvent): number | null {
    const sc = this.currentScenario;
    if (r.outcome === 'fight') return 0xff5a4f;
    if (r.forgaveA || r.forgaveB) return 0x34d399;
    if (sc === 'territory' && (r.outcome === 'a-exploits-b' || r.outcome === 'b-exploits-a')) return 0xf59e0b;
    return null;
  }

  private updateTrackPoses(progress: number): void {
    const walkT = THREE.MathUtils.clamp(progress / WALK_END, 0, 1);
    const smoothWalk = walkT * walkT * (3 - 2 * walkT);
    const actionT = THREE.MathUtils.clamp((progress - WALK_END) / (ACTION_END - WALK_END), 0, 1);
    const resolveT = THREE.MathUtils.clamp((progress - ACTION_END) / (1 - ACTION_END), 0, 1);

    if (!this.resolvedApplied && progress >= ACTION_END) {
      this.applyResolution(this.frameIsInstant);
    }

    // Update spot items per spot
    const shrinkItems = this.spotItemsShrink();
    const spotHasVisitor = new Map<number, EncounterRecord>();
    if (this.currentFrame && shrinkItems) {
      for (const enc of this.currentFrame.encounters) {
        spotHasVisitor.set(enc.spotIndex, enc);
      }
    }

    for (const spot of this.island.spots) {
      const enc = spotHasVisitor.get(spot.index);
      if (!enc || progress < 0.35) {
        spot.itemLeft.scale.setScalar((spot.itemLeft.userData.base as number | undefined) ?? 1);
        spot.itemRight.scale.setScalar(spot.flag ? 0.85 : 1);
      } else {
        const shrink = THREE.MathUtils.clamp(1 - actionT * 0.88, 0.15, 1);
        spot.itemLeft.scale.setScalar(shrink);
        spot.itemRight.scale.setScalar(shrink);
      }
    }

    // Trigger fight particles once per round transition
    if (this.currentFrame && progress >= 0.3 && progress <= ACTION_END) {
      const maxRounds = Math.max(1, this.currentFrame.encounters[0]?.rounds.length || 1);
      const rIdx = Math.min(maxRounds - 1, Math.floor(actionT * maxRounds));
      if (rIdx !== this.lastRoundBurstIndex) {
        this.lastRoundBurstIndex = rIdx;
        let bursts = 0;
        for (const enc of this.currentFrame.encounters) {
          if (bursts > 8) break;
          const r = enc.rounds[Math.min(rIdx, enc.rounds.length - 1)];
          const sp = this.island.spots[enc.spotIndex];
          if (!r || !sp) continue;
          const color = this.roundBurstColor(r);
          if (color !== null) {
            this.spawnBurst(sp.position, color, 4);
            bursts++;
          }
        }
      }
    }

    for (const track of this.agentTracks.values()) {
      const { visual } = track;
      const popT = (this.elapsed - track.popStart) / POP_DURATION;
      const pop = popT >= 0 && popT < 1 ? 1 + Math.sin(popT * Math.PI) * 0.38 * (1 - popT * 0.5) : 1;
      const baseScale = track.wealthScale * pop;

      if (track.isNewborn) {
        const born = progress < 0.76 ? 0.001 : THREE.MathUtils.clamp((progress - 0.76) / 0.24, 0.01, 1);
        const elastic = born < 1 ? Math.sin(born * Math.PI * 0.65) * 1.12 : 1;
        visual.root.position.copy(track.targetPos);
        visual.root.scale.setScalar(Math.max(0.001, elastic * baseScale));
        continue;
      }

      // Position interpolation with cute hopping step
      visual.root.position.lerpVectors(track.startPos, track.targetPos, smoothWalk);
      const isMoving = walkT > 0.01 && walkT < 0.99 && track.startPos.distanceToSquared(track.targetPos) > 0.05;
      if (isMoving) {
        const hopPhase = this.elapsed * 14 + track.visual.agentId;
        visual.root.position.y = Math.abs(Math.sin(hopPhase)) * 0.22;
        visual.leftFoot.position.y = 0.08 + Math.max(0, Math.sin(hopPhase)) * 0.08;
        visual.rightFoot.position.y = 0.08 + Math.max(0, -Math.sin(hopPhase)) * 0.08;
      } else {
        visual.root.position.y = 0;
        visual.leftFoot.position.y = 0.08;
        visual.rightFoot.position.y = 0.08;
      }

      // Look at partner / food
      visual.root.lookAt(track.lookTarget.x, visual.root.position.y, track.lookTarget.z);
      visual.bodyMesh.rotation.set(0, 0, 0);
      visual.root.scale.setScalar(baseScale);

      // Action animation during encounter
      if (track.encounter && progress >= WALK_END && progress < 0.82) {
        const rounds = track.encounter.rounds;
        const rIdx = Math.min(rounds.length - 1, Math.floor(actionT * rounds.length));
        const r = rounds[rIdx];
        if (r) {
          if (r.outcome === 'fight') {
            const shake = Math.sin(this.elapsed * 42 + track.visual.agentId) * 0.14;
            visual.root.position.x += shake;
            visual.bodyMesh.rotation.z = shake * 1.6;
          } else if (
            (r.outcome === 'a-exploits-b' && track.side === 'A') ||
            (r.outcome === 'b-exploits-a' && track.side === 'B')
          ) {
            visual.bodyMesh.rotation.x = 0.22;
            visual.root.scale.setScalar(baseScale * 1.07);
          } else if (
            (r.outcome === 'a-exploits-b' && track.side === 'B') ||
            (r.outcome === 'b-exploits-a' && track.side === 'A')
          ) {
            visual.bodyMesh.rotation.x = -0.18;
            visual.root.scale.setScalar(baseScale * 0.92);
          } else if (r.outcome === 'coop-coop' || r.outcome === 'solo') {
            const bob = Math.abs(Math.sin(this.elapsed * 8 + track.visual.agentId)) * 0.08;
            visual.root.position.y = bob;
          }
        }
      }

      // Death / tumble fade during resolution
      if (track.willDie && resolveT > 0) {
        visual.bodyMesh.rotation.x = resolveT * 1.45;
        visual.root.scale.setScalar(Math.max(0.01, (1 - resolveT * 0.92) * baseScale));
      }

      // Idle float on halo / neural rings
      if (visual.haloOrRing) {
        visual.haloOrRing.rotation.z = this.elapsed * 1.1;
        visual.haloOrRing.position.y = 0.58 + Math.sin(this.elapsed * 3.2 + track.visual.agentId) * 0.035;
      }
    }

    this.updateLeaderMarker(resolveT);
    this.updateConvictionRings();
  }

  private updateLeaderMarker(resolveT: number): void {
    const track = this.leaderAgentId !== null ? this.agentTracks.get(this.leaderAgentId) : undefined;
    if (!track || (track.willDie && resolveT > 0.5)) {
      this.leaderMarker.visible = false;
      return;
    }
    const root = track.visual.root;
    const s = root.scale.x;
    this.leaderMarker.visible = true;
    this.leaderMarker.position.set(
      root.position.x,
      root.position.y + (1.2 + Math.sin(this.elapsed * 2.4) * 0.05) * s,
      root.position.z,
    );
    this.leaderMarker.scale.setScalar(Math.max(0.2, s));
    this.leaderMarker.rotation.y = this.elapsed * 0.9;
  }

  private updateConvictionRings(): void {
    const rings = this.convictionRings;
    if (this.currentScenario !== 'debate') {
      rings.count = 0;
      rings.visible = false;
      return;
    }
    rings.visible = true;
    let n = 0;
    for (const track of this.agentTracks.values()) {
      if (n >= MAX_CONVICTION_RINGS) break;
      const root = track.visual.root;
      const s = root.scale.x;
      if (s < 0.05) continue;
      // Anel no chão: maior e mais grosso quanto mais firme a posição
      const c = THREE.MathUtils.clamp(track.conviction, 0, 1);
      const radial = (0.72 + c * 0.75) * s;
      this.tmpVec.set(root.position.x, 0.035, root.position.z);
      this.tmpScale.set(radial, 1, radial);
      this.tmpMatrix.compose(this.tmpVec, this.tmpQuat, this.tmpScale);
      rings.setMatrixAt(n, this.tmpMatrix);
      const sp = this.speciesMap.get(track.visual.speciesId);
      this.tmpColor.set(sp?.color ?? '#ffffff').lerp(WHITE, 0.25 * (1 - c));
      rings.setColorAt(n, this.tmpColor);
      n++;
    }
    rings.count = n;
    rings.instanceMatrix.needsUpdate = true;
    if (rings.instanceColor) rings.instanceColor.needsUpdate = true;
  }

  /** Rótulo de uma rodada de dupla, conforme o cenário; null quando não vale aviso. */
  private outcomeCallout(enc: EncounterRecord, r: RoundEvent): { label: string; tone: CalloutTone; priority: number } | null {
    const sc = this.currentScenario;
    if (enc.agentBId === null || sc === 'food-dilemma') return null;
    const mixed = enc.speciesBId !== null && enc.speciesAId !== enc.speciesBId;
    const v = this.vocab;
    switch (r.outcome) {
      case 'coop-coop':
        if (!mixed) return null;
        if (sc === 'territory') return { label: 'ALIANÇA', tone: 'alliance', priority: 3 };
        if (sc === 'societies') return { label: 'COMÉRCIO', tone: 'alliance', priority: 3 };
        return { label: upper(v.coopPast), tone: 'coop', priority: 1 };
      case 'a-exploits-b':
      case 'b-exploits-a':
        if (sc === 'territory') return { label: 'SAQUE', tone: 'plunder', priority: 5 };
        if (sc === 'debate') return { label: upper(v.defectPast), tone: 'fight', priority: 3 };
        return { label: upper(v.defectPast), tone: 'plunder', priority: 3 };
      case 'fight':
        if (sc === 'territory' || sc === 'societies') return { label: 'BATALHA', tone: 'fight', priority: 5 };
        if (sc === 'debate') return { label: 'BATE-BOCA', tone: 'fight', priority: 2 };
        return { label: 'CONFRONTO', tone: 'fight', priority: 2 };
      default:
        return null;
    }
  }

  private projectToScreen(x: number, y: number, z: number, w: number, h: number): { x: number; y: number } | null {
    const proj = this.tmpVec.set(x, y, z).project(this.camera);
    if (proj.z > 1) return null;
    const sx = (proj.x * 0.5 + 0.5) * w;
    const sy = (-proj.y * 0.5 + 0.5) * h;
    if (sx < 40 || sx > w - 40 || sy < 40 || sy > h - 40) return null;
    return { x: Math.round(sx), y: Math.round(sy) };
  }

  private emitCalloutsIfDue(): void {
    if (!this.onCalloutsUpdate || !this.currentFrame) return;
    if (this.elapsed - this.lastCalloutEmit < 0.08) return;
    this.lastCalloutEmit = this.elapsed;

    const frame = this.currentFrame;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const candidates: CalloutCandidate[] = [];
    const progress = this.phaseProgress;
    const actionT = THREE.MathUtils.clamp((progress - WALK_END) / (ACTION_END - WALK_END), 0, 1);
    const sc = this.currentScenario;

    // 1. Rodadas: pensamento de IA, erro, perdão e a jogada do cenário
    if (progress >= 0.25 && progress <= 0.92) {
      for (const enc of frame.encounters) {
        const spot = this.island.spots[enc.spotIndex];
        if (!spot || enc.rounds.length === 0) continue;
        const rIdx = Math.min(enc.rounds.length - 1, Math.floor(actionT * enc.rounds.length));
        const r = enc.rounds[rIdx];

        let label = '';
        let tone: CalloutTone = 'coop';
        let priority = 0;
        if (r.thoughtA) {
          label = `🤖 ${r.thoughtA}`;
          tone = 'thought';
          priority = 10;
        } else if (r.thoughtB) {
          label = `🤖 ${r.thoughtB}`;
          tone = 'thought';
          priority = 10;
        } else if (r.mistakeA || r.mistakeB) {
          label = 'ERRO!';
          tone = 'error';
          priority = 8;
        } else if (r.forgaveA || r.forgaveB) {
          label = 'PERDOOU';
          tone = 'forgive';
          priority = 7;
        } else if (progress < ACTION_END) {
          const out = this.outcomeCallout(enc, r);
          if (out) {
            label = out.label;
            tone = out.tone;
            priority = out.priority;
          }
        }
        if (!label) continue;

        const p = this.projectToScreen(spot.position.x, 1.55, spot.position.z, w, h);
        if (!p) continue;
        candidates.push({ callout: { id: `${enc.spotIndex}-${rIdx}`, x: p.x, y: p.y, label, tone }, priority });
      }
    }

    // 2. Desfecho: conquista, assimilação, convencimento
    if (progress >= ACTION_END - 0.02 && progress < 1) {
      for (const enc of frame.encounters) {
        const spot = this.island.spots[enc.spotIndex];
        if (!spot) continue;
        if (enc.conqueredBy && sc === 'territory') {
          const p = this.projectToScreen(spot.position.x, 2.05, spot.position.z, w, h);
          // Ocupar ponto vazio sozinho vale menos que tomar numa disputa
          if (p) {
            candidates.push({
              callout: { id: `conq-${enc.spotIndex}`, x: p.x, y: p.y, label: 'CONQUISTOU', tone: 'conquest' },
              priority: enc.agentBId === null ? 2 : 9,
            });
          }
        }
        for (const side of ['A', 'B'] as const) {
          const to = side === 'A' ? enc.convertedATo : enc.convertedBTo;
          const agentId = side === 'A' ? enc.agentAId : enc.agentBId;
          if (!to || agentId === null) continue;
          const track = this.agentTracks.get(agentId);
          const pos = track ? track.visual.root.position : spot.position;
          const p = this.projectToScreen(pos.x, 1.35, pos.z, w, h);
          if (!p) continue;
          const isDebate = sc === 'debate';
          candidates.push({
            callout: {
              id: `conv-${agentId}`,
              x: p.x,
              y: p.y,
              label: isDebate ? 'CONVENCIDO' : 'ASSIMILADO',
              tone: isDebate ? 'converted' : 'assimilated',
            },
            priority: 11,
          });
        }
      }
    }

    candidates.sort((a, b) => b.priority - a.priority);
    const callouts: FloatingCallout[] = candidates.slice(0, 7).map((c) => c.callout);

    // 3. Eventos do mundo: perto do líder (eleição, golpe, política) ou do centro da ilha
    const events = frame.events ?? [];
    if (events.length > 0 && progress >= 0.55) {
      const leaderTrack = this.leaderAgentId !== null ? this.agentTracks.get(this.leaderAgentId) : undefined;
      events.slice(0, 3).forEach((ev, i) => {
        const nearLeader = leaderTrack && (ev.kind === 'election' || ev.kind === 'coup' || ev.kind === 'policy');
        const anchor = nearLeader ? leaderTrack.visual.root.position : this.island.centerAnchor;
        const p = this.projectToScreen(anchor.x, anchor.y + (nearLeader ? 1.9 : 0.6), anchor.z, w, h);
        const x = p ? p.x : Math.round(w / 2);
        const y = (p ? p.y : Math.round(h * 0.22)) - i * 38;
        callouts.push({ id: `ev-${ev.generation}-${i}`, x, y, label: ev.text, tone: ev.kind });
      });
    }

    let closeup: CloseupHudData | null = null;
    if (this.featuredEncounter && this.featuredEncounter.agentBId !== null && this.featuredEncounter.speciesBId) {
      const spA = this.speciesMap.get(this.featuredEncounter.speciesAId);
      const spB = this.speciesMap.get(this.featuredEncounter.speciesBId);
      if (spA && spB) {
        const rCount = Math.max(1, this.featuredEncounter.rounds.length);
        closeup = {
          spotIndex: this.featuredEncounter.spotIndex,
          speciesA: spA,
          speciesB: spB,
          agentAId: this.featuredEncounter.agentAId,
          agentBId: this.featuredEncounter.agentBId,
          encounter: this.featuredEncounter,
          currentRoundIndex: Math.min(rCount - 1, Math.floor(actionT * rCount)),
        };
      }
    }

    this.onCalloutsUpdate(callouts, closeup);
  }

  /** Vai atrás do agente seguido mantendo o ângulo que o usuário escolheu. */
  private updateFollowCamera(dt: number): void {
    const id = this.followAgentId ?? this.selectedAgentId;
    const track = id !== null ? this.agentTracks.get(id) : undefined;
    if (!track) {
      // Agente morreu ou saiu: volta para a ilha
      this.followAgentId = null;
      this.setCameraMode('overview');
      this.onCameraModeChange?.('overview');
      return;
    }
    track.visual.root.getWorldPosition(this.tmpVec);
    this.tmpVec.y += 0.5;
    if (this.followEntering > 0) {
      // Entrada: aproxima até ficar atrás do agente
      this.followEntering -= dt;
      const k = 1 - Math.exp(-dt * 3.5);
      this.followPos.copy(this.tmpVec).add(this.followOffset);
      this.controls.target.lerp(this.tmpVec, k);
      this.camera.position.lerp(this.followPos, k);
      return;
    }
    // Depois só acompanha o deslocamento: girar e dar zoom continuam livres
    const k = 1 - Math.exp(-dt * 5);
    this.followPos.copy(this.tmpVec).sub(this.controls.target).multiplyScalar(k);
    this.controls.target.add(this.followPos);
    this.camera.position.add(this.followPos);
  }

  private followEntering = 0;

  /** Órbita lenta e contínua para gravação: raio e altura "respiram" devagar. */
  private updateCinemaCamera(dt: number): void {
    this.cinemaTime += dt;
    this.cinemaAngle += dt * 0.085;
    const t = this.cinemaTime;
    const radius = 30 + Math.sin(t * 0.052) * 4.5;
    const height = 17.5 + Math.sin(t * 0.037 + 0.6) * 5 + Math.sin(t * 0.11) * 0.6;
    this.cinemaPos.set(Math.sin(this.cinemaAngle) * radius, height, Math.cos(this.cinemaAngle) * radius);
    this.cinemaTarget.set(Math.sin(t * 0.043) * 1.6, -0.6 + Math.sin(t * 0.061) * 0.35, Math.cos(t * 0.031) * 1.6);
    // Suaviza a entrada no modo e qualquer ajuste de rumo
    const k = 1 - Math.exp(-dt * 1.6);
    this.camera.position.lerp(this.cinemaPos, k);
    this.controls.target.lerp(this.cinemaTarget, k);
  }

  private animate = (): void => {
    this.rafId = requestAnimationFrame(this.animate);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsed += dt;

    // Gentle cloud drift
    for (const cloud of this.island.clouds) {
      const base = cloud.userData as { baseX: number; baseY: number; baseZ: number; phase: number };
      cloud.position.y = base.baseY + Math.sin(this.elapsed * 0.45 + base.phase) * 0.35;
      cloud.position.x = base.baseX + Math.cos(this.elapsed * 0.16 + base.phase) * 0.65;
    }
    this.island.update(this.elapsed);

    if (this.renderPaused) return;

    // Camera transitions / cinema slow orbit
    if (this.cameraMode === 'cinema') {
      this.updateCinemaCamera(dt);
    } else if (this.cameraMode === 'follow') {
      this.updateFollowCamera(dt);
    } else if (this.isTransitioningCamera) {
      this.camera.position.lerp(this.desiredCamPos, 0.075);
      this.controls.target.lerp(this.desiredTarget, 0.085);
      if (
        this.camera.position.distanceTo(this.desiredCamPos) < 0.06 &&
        this.controls.target.distanceTo(this.desiredTarget) < 0.06
      ) {
        this.isTransitioningCamera = false;
      }
    }

    this.updateTrackPoses(this.phaseProgress);
    this.updateParticles(dt);
    this.emitCalloutsIfDue();

    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  };

  private clearCreatures(): void {
    for (const track of this.agentTracks.values()) {
      this.creaturesGroup.remove(track.visual.root);
    }
    this.agentTracks.clear();
    this.leaderMarker.visible = false;
    this.convictionRings.count = 0;
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.removeEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.clearCreatures();
    for (const p of this.burstParticles) {
      (p.mesh.material as THREE.Material).dispose();
    }
    this.particleGeo.dispose();
    this.convictionRings.dispose();
    this.controls.dispose();
    this.factory.dispose();
    this.island.dispose();
    this.textures.dispose();
    this.envRT.dispose();
    this.pmrem.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
