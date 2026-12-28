import * as THREE from 'three';
import { initialMapState, mapStateFromFrame } from '../engine/mapState';
import { SocietyMapView, lightSocietyScene, type MapLens } from './societyMap';
export type { MapLens };
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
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
import {
  CreatureFactory,
  MAX_CREATURES,
  type CreatureMood,
  type CreaturePoseInput,
  type CreatureVisualProxy,
} from './creatureFactory';
import { createIslandDiorama, type IslandBundle } from './island';
import { createProceduralTextures, type TextureBundle } from './textures';

/** overview = ilha (câmera livre), top = vista de cima, closeup = um encontro, cinema = órbita, follow = segue um agente. */
export type CameraMode = 'overview' | 'closeup' | 'top' | 'cinema' | 'follow';

/** Qualidade gráfica: baixa desliga sombra e reduz a resolução (PCs mais fracos). */
export type GraphicsQuality = 'baixa' | 'media' | 'alta';

export type CalloutTone =
  | 'society'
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

export interface FloatingCallout {
  id: string;
  x: number;
  y: number;
  label: string;
  tone: CalloutTone;
  /** Placa de sociedade no mapa vivo: cor e linha de situação. */
  color?: string;
  sub?: string;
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
  visual: CreatureVisualProxy;
  startPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  lookTarget: THREE.Vector3;
  encounter?: EncounterRecord;
  side?: 'A' | 'B';
  willDie: boolean;
  isNewborn: boolean;
  wealthScale: number;
  conviction: number;
  pendingSpecies?: SpeciesConfig;
  popStart: number;
  lastScale: number;
}

interface PooledParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  life: number;
  maxLife: number;
  gravity: number;
  color: THREE.Color;
}

interface PooledRing {
  active: boolean;
  x: number;
  y: number;
  z: number;
  life: number;
  maxLife: number;
  startScale: number;
  endScale: number;
  color: THREE.Color;
}

const WALK_END = 0.28;
const ACTION_END = 0.8;
const POP_DURATION = 0.55;
const MAX_PARTICLES = 320;
const MAX_RINGS = 96;

const upper = (text: string): string => text.toLocaleUpperCase('pt-BR');
const WHITE = new THREE.Color(0xffffff);

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

export class World3DController {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private textures: TextureBundle;
  private island: IslandBundle;
  private factory: CreatureFactory;

  // Zero-allocation instanced VFX pools
  private particleInst: THREE.InstancedMesh;
  private particles: PooledParticle[] = [];
  private particleCursor = 0;
  private ringInst: THREE.InstancedMesh;
  private rings: PooledRing[] = [];
  private ringCursor = 0;

  private leaderMarker: THREE.Group;
  private convictionRings: THREE.InstancedMesh;

  private agentTracks = new Map<number, AgentMotionTrack>();
  private speciesMap = new Map<string, SpeciesConfig>();
  private spotVisitorMap = new Map<number, EncounterRecord>();
  private currentFrame: GenerationFrame | null = null;
  private currentScenario: ScenarioId = 'food-dilemma';
  private vocab: ScenarioVocab = DEFAULT_VOCAB['food-dilemma'];
  private phaseProgress = 1;
  private frameIsInstant = true;
  private resolvedApplied = true;
  private lastRoundBurstIndex = -1;
  private birthRingTriggered = false;
  private featuredEncounter: EncounterRecord | null = null;
  private selectedAgentId: number | null = null;
  private leaderAgentId: number | null = null;

  /** Cenário "Sociedades": mapa vivo no lugar da ilha de bonecos. */
  private society: SocietyMapView | null = null;
  private societyLights: THREE.Object3D[] = [];
  private islandLights: THREE.Object3D[] = [];
  private islandBackground: THREE.Scene['background'] = null;
  private islandFog: THREE.Scene['fog'] = null;
  private insetRight = 0;
  private insetCheck = 0;

  private cameraMode: CameraMode = 'overview';
  private desiredCamPos = new THREE.Vector3(0, 21.5, 31.5);
  private desiredTarget = new THREE.Vector3(0, -1.0, 0.5);
  private isTransitioningCamera = false;
  private cinemaAngle = 0;
  private cinemaTime = 0;
  private cinemaPos = new THREE.Vector3();
  private cinemaTarget = new THREE.Vector3();
  private followAgentId: number | null = null;
  private followOffset = new THREE.Vector3(0, 5.4, 8.2);
  private followPos = new THREE.Vector3();
  private followEntering = 0;
  private sun!: THREE.DirectionalLight;
  private renderPaused = false;
  private disposed = false;

  private raycaster = new THREE.Raycaster();
  private pointerDownPos = { x: 0, y: 0 };
  private rafId = 0;
  private clock = new THREE.Clock();
  private elapsed = 0;
  private lastCalloutEmit = 0;
  private resizeObserver: ResizeObserver;

  // Scratch math objects (zero per-frame GC)
  private tmpMatrix = new THREE.Matrix4();
  private tmpVec = new THREE.Vector3();
  private tmpScale = new THREE.Vector3();
  private tmpQuat = new THREE.Quaternion();
  private tmpColor = new THREE.Color();
  private poseInput!: CreaturePoseInput;

  public onSelectAgent?: (agentId: number | null) => void;
  public onSelectSociety?: (societyId: string | null) => void;
  public onCameraModeChange?: (mode: CameraMode) => void;
  public onContextChange?: (lost: boolean) => void;
  public onCalloutsUpdate?: (callouts: FloatingCallout[], closeup: CloseupHudData | null) => void;

  constructor(container: HTMLElement) {
    this.container = container;

    const width = Math.max(320, container.clientWidth);
    const height = Math.max(240, container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.textures = createProceduralTextures();
    this.scene.background = this.textures.skyTexture;
    this.scene.fog = new THREE.FogExp2(0x132033, 0.0042);

    this.camera = new THREE.PerspectiveCamera(38, width / height, 0.25, 220);
    this.camera.position.copy(this.desiredCamPos);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.minDistance = 4.0;
    this.controls.maxDistance = 56;
    this.controls.target.copy(this.desiredTarget);
    this.controls.addEventListener('start', this.handleControlsStart);
    this.controls.addEventListener('end', this.handleControlsEnd);

    // Architectural laboratory three-point studio lighting (warm tungsten key + cool steel rim, translated from Veo/Nano Banana studies)
    const hemi = new THREE.HemisphereLight(0xa8c6e8, 0x1c2724, 0.88);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffe6c4, 2.55);
    sun.position.set(18, 24, 14);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 6;
    sun.shadow.camera.far = 62;
    const d = 16.2;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.025;
    this.scene.add(sun);
    this.sun = sun;

    const rim = new THREE.DirectionalLight(0x7ec4f8, 1.25);
    rim.position.set(-16, 11, -18);
    this.scene.add(rim);
    this.islandLights = [hemi, sun, rim];
    this.islandBackground = this.scene.background;
    this.islandFog = this.scene.fog;

    this.island = createIslandDiorama(this.textures);
    this.scene.add(this.island.group);

    this.factory = new CreatureFactory(this.textures);
    this.scene.add(this.factory.group);

    // Zero-allocation instanced VFX particles
    const pGeo = new THREE.IcosahedronGeometry(0.095, 0);
    const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.particleInst = new THREE.InstancedMesh(pGeo, pMat, MAX_PARTICLES);
    this.particleInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleInst.count = 0;
    this.particleInst.frustumCulled = false;
    this.scene.add(this.particleInst);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        x: 0, y: 0, z: 0,
        vx: 0, vy: 0, vz: 0,
        size: 1, life: 0, maxLife: 0.5, gravity: 5.8,
        color: new THREE.Color(0xffffff),
      });
    }

    // Zero-allocation instanced ground action rings (fight shockwaves, coop glow, birth aura)
    const rGeo = new THREE.PlaneGeometry(2.0, 2.0);
    rGeo.rotateX(-Math.PI / 2);
    const rMat = new THREE.MeshBasicMaterial({
      map: this.textures.vfxRingMap,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.ringInst = new THREE.InstancedMesh(rGeo, rMat, MAX_RINGS);
    this.ringInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.ringInst.count = 0;
    this.ringInst.frustumCulled = false;
    this.ringInst.renderOrder = 3;
    this.scene.add(this.ringInst);
    for (let i = 0; i < MAX_RINGS; i++) {
      this.rings.push({
        active: false,
        x: 0, y: 0, z: 0,
        life: 0, maxLife: 0.65,
        startScale: 0.3, endScale: 1.4,
        color: new THREE.Color(0xffffff),
      });
    }

    this.leaderMarker = this.factory.createLeaderMarker();
    this.leaderMarker.visible = false;
    this.scene.add(this.leaderMarker);
    this.convictionRings = this.factory.createConvictionRings(MAX_CREATURES);
    this.scene.add(this.convictionRings);

    this.poseInput = {
      agentId: 0,
      species: null as unknown as SpeciesConfig,
      x: 0, y: 0, z: 0, groundY: 0,
      yaw: 0, pitch: 0, roll: 0,
      scaleX: 1, scaleY: 1, scaleZ: 1,
      stride: 0, armRaise: 0, armSwing: 0,
      mood: 'calm', blink: 0, elapsed: 0, selected: false,
    };

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.addEventListener('pointerup', this.handlePointerUp);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.animate();
  }

  public getCanvas(): HTMLCanvasElement {
    // Always render synchronously before 2D compositor drawImage so WebGL preserveDrawingBuffer:false never reads a cleared frame
    this.renderFrameNow();
    return this.renderer.domElement;
  }

  private renderFrameNow(): void {
    this.renderer.render(this.scene, this.camera);
  }

  public handleResize(): void {
    const w = Math.max(320, this.container.clientWidth);
    const h = Math.max(240, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.society) {
      this.applyInsets();
      if (this.cameraMode === 'overview' || this.cameraMode === 'top') this.setCameraMode(this.cameraMode);
    }
  }

  private get onSocietyMap(): boolean {
    return this.currentScenario === 'societies';
  }

  /** O painel lateral cobre parte da tela no desktop: desloca o enquadramento para a ilha ficar livre. */
  private applyInsets(): void {
    const w = Math.max(320, this.container.clientWidth);
    const h = Math.max(240, this.container.clientHeight);
    const panel = this.onSocietyMap ? this.container.parentElement?.querySelector<HTMLElement>('.hud-top-right') : null;
    this.insetRight = panel && w > 900 ? panel.offsetWidth : 0;
    if (this.insetRight > 0) this.camera.setViewOffset(w, h, this.insetRight * 0.42, 0, w, h);
    else this.camera.clearViewOffset();
  }

  /** Distância que faz a ilha inteira caber na tela, deitada ou em pé. */
  private societyDistance(): number {
    const w = Math.max(320, this.container.clientWidth) - this.insetRight;
    const h = Math.max(240, this.container.clientHeight);
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const r = this.society?.radius ?? 9;
    const byWidth = (r * 1.04) / (tan * (w / h));
    const byHeight = (r * 0.9) / tan;
    return Math.max(byWidth, byHeight);
  }

  private setSocietyMode(on: boolean): void {
    if (on && !this.society) {
      this.society = new SocietyMapView();
      this.societyLights = lightSocietyScene(this.scene, this.renderer);
      this.scene.add(this.society.group);
    }
    if (this.society) {
      this.society.group.visible = on;
      for (const l of this.societyLights) l.visible = on;
      if (!on) this.society.reset();
    }
    for (const l of this.islandLights) l.visible = !on;
    this.island.group.visible = !on;
    this.factory.group.visible = !on;
    this.particleInst.visible = !on;
    this.ringInst.visible = !on;
    this.convictionRings.visible = !on;
    if (on) this.leaderMarker.visible = false;
    this.scene.background = on ? new THREE.Color('#5a7c8c') : this.islandBackground;
    this.scene.fog = on ? null : this.islandFog;
    this.renderer.toneMappingExposure = on ? 1.04 : 1.08;
    this.controls.minDistance = on ? 2.6 : 4.0;
    this.controls.maxDistance = on ? 110 : 56;
    this.camera.far = on ? 320 : 220;
    this.applyInsets();
    this.camera.updateProjectionMatrix();
  }

  private handleControlsStart = (): void => {
    this.isTransitioningCamera = false;
    if (this.cameraMode === 'cinema') {
      this.cameraMode = 'overview';
      this.onCameraModeChange?.('overview');
    }
  };

  private handleControlsEnd = (): void => {
    this.followEntering = 0;
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.onContextChange?.(true);
  };

  private handleContextRestored = (): void => {
    this.onContextChange?.(false);
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
  };

  private handlePointerUp = (e: PointerEvent): void => {
    const dx = e.clientX - this.pointerDownPos.x;
    const dy = e.clientY - this.pointerDownPos.y;
    if (dx * dx + dy * dy > 36) return;

    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    if (this.onSocietyMap && this.society) {
      const hit = this.society.pickSociety(this.raycaster);
      this.onSelectSociety?.(hit?.societyId ?? null);
      return;
    }
    const hits = this.raycaster.intersectObject(this.factory.bodyInst, false);
    if (hits.length > 0 && hits[0].instanceId !== undefined) {
      const id = this.factory.instanceToAgentId[hits[0].instanceId];
      const valid = this.agentTracks.has(id) ? id : null;
      this.setSelectedAgent(valid);
      this.onSelectAgent?.(valid);
    } else {
      this.setSelectedAgent(null);
      this.onSelectAgent?.(null);
    }
  };

  public setSelectedAgent(agentId: number | null): void {
    this.selectedAgentId = agentId;
  }

  public setMapLens(lens: MapLens): void {
    this.society?.setLens(lens);
  }

  public focusSociety(societyId: string): void {
    if (!this.onSocietyMap || !this.society) return;
    const at = this.society.capitalOf(societyId);
    if (!at) return;
    this.cameraMode = 'overview';
    this.desiredTarget.set(at.x, at.y + 0.35, at.z);
    this.desiredCamPos.set(at.x, at.y + 5.6, at.z + 6.2);
    this.isTransitioningCamera = true;
  }

  public setFollowAgent(agentId: number | null): void {
    this.followAgentId = agentId;
  }

  public setQuality(q: GraphicsQuality): void {
    const dpr = window.devicePixelRatio || 1;
    this.renderer.setPixelRatio(
      q === 'baixa' ? Math.min(dpr, 0.85) : q === 'media' ? Math.min(dpr, 1.25) : Math.min(dpr, 2),
    );
    const shadows = q !== 'baixa';
    if (this.renderer.shadowMap.enabled !== shadows) {
      this.renderer.shadowMap.enabled = shadows;
      this.sun.castShadow = shadows;
      this.scene.traverse((o) => {
        const mat = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((m) => (m.needsUpdate = true));
        else if (mat) mat.needsUpdate = true;
      });
    }
    for (const l of this.societyLights) if (l instanceof THREE.DirectionalLight && l.castShadow !== undefined) {
      if (l.shadow.mapSize.x !== (q === 'alta' ? 2048 : 1024)) {
        l.shadow.mapSize.setScalar(q === 'alta' ? 2048 : 1024);
        l.shadow.map?.dispose();
        l.shadow.map = null as unknown as THREE.WebGLRenderTarget;
      }
    }
    const size = q === 'alta' ? 2048 : 1024;
    if (shadows && this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null as unknown as THREE.WebGLRenderTarget;
    }
    this.island.setDetailLevel(q);
    this.handleResize();
  }

  public setRenderPaused(paused: boolean): void {
    this.renderPaused = paused;
  }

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
    if (this.onSocietyMap && this.society) {
      const d = this.societyDistance();
      const portrait = this.container.clientWidth < this.container.clientHeight;
      if (mode === 'overview') {
        this.desiredTarget.set(0, -0.6, portrait ? 0 : 0.6);
        this.desiredCamPos.set(0, d * (portrait ? 0.86 : 0.72), d * (portrait ? 0.56 : 0.72));
        this.isTransitioningCamera = true;
        return;
      }
      if (mode === 'top') {
        this.desiredTarget.set(0, 0, 0);
        this.desiredCamPos.set(0, d * 1.05, d * 0.08);
        this.isTransitioningCamera = true;
        return;
      }
      if (mode === 'closeup') {
        this.focusSocietyAction();
        return;
      }
    }
    if (mode === 'overview') {
      this.desiredCamPos.set(0, 21.5, 31.5);
      this.desiredTarget.set(0, -1.0, 0.5);
      this.isTransitioningCamera = true;
    } else if (mode === 'top') {
      this.desiredCamPos.set(0, 35, 3.6);
      this.desiredTarget.set(0, 0, 0);
      this.isTransitioningCamera = true;
    } else if (mode === 'closeup') {
      this.focusFeaturedEncounter();
    } else if (mode === 'cinema' && !wasCinema) {
      this.cinemaAngle = Math.atan2(this.camera.position.x, this.camera.position.z);
      this.cinemaTime = 0;
      this.isTransitioningCamera = false;
    }
  }

  /** "Close": vai para onde está acontecendo alguma coisa (batalha, fome, levante). */
  private focusSocietyAction(): void {
    const view = this.society;
    const frame = this.currentFrame;
    if (!view) return;
    const battle = frame?.encounters.find((e) => e.rounds[0]?.outcome === 'fight');
    const event = frame?.events.find((e) => e.speciesId && view.capitalOf(e.speciesId));
    const hungry = view.anchors().find((a) => (frame?.snapshot.societies?.[a.id]?.hungerRate ?? 0) > 0.12);
    const at = battle
      ? view.tilePosition(battle.spotIndex)
      : event
        ? view.capitalOf(event.speciesId!)!
        : (view.capitalOf(hungry?.id ?? view.anchors()[0]?.id ?? '') ?? new THREE.Vector3());
    this.desiredTarget.set(at.x, at.y + 0.3, at.z);
    this.desiredCamPos.set(at.x, at.y + 5.4, at.z + 5.6);
    this.isTransitioningCamera = true;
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
    const tall =
      this.currentScenario === 'territory' ||
      this.currentScenario === 'politics' ||
      this.currentScenario === 'economy-100';
    this.desiredTarget.set(spotPos.x, spotPos.y + (tall ? 0.75 : 0.55), spotPos.z);
    this.desiredCamPos.set(spotPos.x, spotPos.y + (tall ? 3.9 : 3.3), spotPos.z + (tall ? 5.8 : 5.0));
    this.isTransitioningCamera = true;
  }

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
    const switched = Boolean(this.society?.group.visible) !== (scenario === 'societies');
    this.setSocietyMode(scenario === 'societies');
    // Ilha e mapa têm enquadramentos diferentes: ao trocar, volta para a visão geral
    if (switched) {
      this.setCameraMode('overview');
      this.onCameraModeChange?.('overview');
    }
  }

  private perimeterPosition(index: number, total: number): THREE.Vector3 {
    const angle = (index / Math.max(1, total)) * Math.PI * 2;
    const r = this.island.radius - 1.65;
    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;
    return new THREE.Vector3(x, this.island.getGroundY(x, z), z);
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
    this.spotVisitorMap.clear();
    this.featuredEncounter = null;
    this.phaseProgress = 1;
    this.frameIsInstant = true;
    this.resolvedApplied = true;
    this.birthRingTriggered = false;

    if (this.onSocietyMap) {
      this.setSocietyMode(true);
      this.society!.reset();
      this.society!.setState(initialMapState(species, agents, spotOwners ?? []), { instant: true, quiet: true });
      this.setCameraMode(this.cameraMode === 'follow' ? 'overview' : this.cameraMode);
      this.camera.position.copy(this.desiredCamPos);
      this.controls.target.copy(this.desiredTarget);
      this.onCalloutsUpdate?.([], null);
      return;
    }

    const scales = this.computeWealthScales(agents);
    const sorted = [...agents].sort((a, b) => a.speciesId.localeCompare(b.speciesId));
    sorted.forEach((agent, idx) => {
      const sp = this.speciesMap.get(agent.speciesId);
      if (!sp) return;
      const pos = this.perimeterPosition(idx, sorted.length);
      this.agentTracks.set(agent.id, {
        visual: { root: { position: pos.clone() }, speciesId: sp.id, agentId: agent.id },
        startPos: pos.clone(),
        targetPos: pos.clone(),
        lookTarget: new THREE.Vector3(0, 0, 0),
        willDie: false,
        isNewborn: false,
        wealthScale: scales.get(agent.id) ?? 1,
        conviction: agent.conviction ?? 0.5,
        popStart: -100,
        lastScale: scales.get(agent.id) ?? 1,
      });
    });

    for (const spot of this.island.spots) {
      this.island.setSpotItemPose(spot.index, 'left', 0, 0, 0, spot.baseScaleLeft);
      this.island.setSpotItemPose(spot.index, 'right', 0, 0, 0, spot.baseScaleRight);
    }
    this.island.commitSpotItems();

    this.island.setSpotOwners(
      (this.currentScenario === 'territory' || this.currentScenario === 'societies') && spotOwners
        ? spotOwners.map((owner) => (owner ? (this.speciesMap.get(owner)?.color ?? null) : null))
        : [],
      false,
    );
    this.leaderAgentId = this.findLeaderId(agents);
    const leader = this.leaderAgentId !== null ? agents.find((a) => a.id === this.leaderAgentId) : undefined;
    this.island.setPalaceColor(leader ? (this.speciesMap.get(leader.speciesId)?.color ?? null) : null);
    this.updateTrackPoses(1);
    this.onCalloutsUpdate?.([], null);
  }

  public applyGenerationFrame(frame: GenerationFrame, species: SpeciesConfig[], instant = false): void {
    this.speciesMap = new Map(species.map((s) => [s.id, s]));
    if (!this.resolvedApplied) this.applyResolution(true);
    this.currentFrame = frame;
    this.lastRoundBurstIndex = -1;
    this.birthRingTriggered = false;
    this.frameIsInstant = instant;
    this.resolvedApplied = false;

    if (this.onSocietyMap && this.society) {
      this.resolvedApplied = true;
      this.society.setState(mapStateFromFrame(frame, species), { instant, quiet: instant });
      if (this.cameraMode === 'closeup') this.focusSocietyAction();
      return;
    }

    // Pre-index spot visitors ONCE per generation (instead of rebuilding Map every frame!)
    this.spotVisitorMap.clear();
    const encounterByAgent = new Map<number, { enc: EncounterRecord; side: 'A' | 'B' }>();
    for (const enc of frame.encounters) {
      this.spotVisitorMap.set(enc.spotIndex, enc);
      encounterByAgent.set(enc.agentAId, { enc, side: 'A' });
      if (enc.agentBId !== null) {
        encounterByAgent.set(enc.agentBId, { enc, side: 'B' });
      }
    }

    const diedSet = new Set(frame.diedAgentIds);
    const afterMap = new Map(frame.agentsAfter.map((a) => [a.id, a]));
    this.leaderAgentId = this.findLeaderId(frame.agentsAfter, frame);

    this.featuredEncounter = this.pickFeaturedEncounter(frame.encounters, diedSet);
    if (this.cameraMode === 'closeup') {
      this.focusFeaturedEncounter();
    }

    const activeIds = new Set<number>();
    for (const enc of frame.encounters) {
      activeIds.add(enc.agentAId);
      if (enc.agentBId !== null) activeIds.add(enc.agentBId);
    }
    for (const a of frame.agentsAfter) activeIds.add(a.id);

    for (const id of Array.from(this.agentTracks.keys())) {
      if (!activeIds.has(id)) {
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
      const startSpeciesId =
        (encInfo ? (encInfo.side === 'A' ? encInfo.enc.speciesAId : encInfo.enc.speciesBId) : null) ||
        existing?.visual.speciesId ||
        afterAgent?.speciesId;
      const finalSpeciesId = afterAgent?.speciesId || startSpeciesId;
      const startSp = startSpeciesId ? this.speciesMap.get(startSpeciesId) : undefined;
      const finalSp = finalSpeciesId ? this.speciesMap.get(finalSpeciesId) : undefined;
      const sp = startSp ?? finalSp;
      if (!sp) continue;

      let startPos = existing ? existing.visual.root.position.clone() : this.perimeterPosition(edgeIdx++, total);
      let isNewborn = false;

      if (!existing) {
        isNewborn = Boolean(afterAgent?.justBorn);
        if (isNewborn && afterAgent && afterAgent.spotIndex >= 0 && this.island.spots[afterAgent.spotIndex]) {
          const spPos = this.island.spots[afterAgent.spotIndex].position;
          // Deterministic offset per agentId so playback is reproducible
          const ang = ((id * 2654435761) >>> 0) % 628 / 100;
          const dist = 0.42 + (((id * 1103515245) >>> 0) % 100) / 260;
          const bx = spPos.x + Math.cos(ang) * dist;
          const bz = spPos.z + Math.sin(ang) * dist;
          startPos = new THREE.Vector3(bx, this.island.getGroundY(bx, bz), bz);
        }
      }

      let targetPos = startPos.clone();
      let lookTarget = new THREE.Vector3(0, 0, 0);

      if (encInfo && this.island.spots[encInfo.enc.spotIndex]) {
        const spotPos = this.island.spots[encInfo.enc.spotIndex].position;
        if (encInfo.enc.agentBId === null) {
          const tx = spotPos.x;
          const tz = spotPos.z + 0.6;
          targetPos.set(tx, this.island.getGroundY(tx, tz), tz);
          lookTarget.copy(spotPos);
        } else {
          const dir = encInfo.side === 'A' ? -1 : 1;
          const tx = spotPos.x + dir * 0.64;
          const tz = spotPos.z + 0.04;
          targetPos.set(tx, this.island.getGroundY(tx, tz), tz);
          lookTarget.set(spotPos.x - dir * 0.64, spotPos.y, spotPos.z + 0.04);
        }
      } else if (isNewborn) {
        targetPos.copy(startPos);
        lookTarget.set(0, 0, 0);
      } else {
        targetPos = this.perimeterPosition(edgeIdx++, total);
        lookTarget.set(0, 0, 0);
      }

      const visualSpeciesId = !existing || (startSp && existing.visual.speciesId !== startSp.id && !encInfo)
        ? sp.id
        : existing.visual.speciesId;
      const pendingSpecies = finalSp && finalSp.id !== visualSpeciesId ? finalSp : undefined;

      this.agentTracks.set(id, {
        visual: {
          root: { position: startPos.clone() },
          speciesId: visualSpeciesId,
          agentId: id,
        },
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
        lastScale: scales.get(id) ?? 1,
      });
    }

    this.phaseProgress = instant ? 1 : 0;
    if (instant) {
      this.updateTrackPoses(1);
    }
  }

  private applyResolution(silent: boolean): void {
    this.resolvedApplied = true;
    const frame = this.currentFrame;
    if (!frame) return;

    for (const track of this.agentTracks.values()) {
      const next = track.pendingSpecies;
      if (!next) continue;
      track.pendingSpecies = undefined;
      track.visual.speciesId = next.id;
      if (!silent) {
        track.popStart = this.elapsed;
        const pos = track.visual.root.position;
        this.spawnBurst(pos.x, pos.y + 0.5, pos.z, new THREE.Color(next.color).getHex(), 8);
        this.spawnRing(pos.x, pos.y + 0.05, pos.z, new THREE.Color(next.color).getHex(), 0.25, 1.15, 0.55);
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

    let best = pairs[0];
    let bestScore = -1;
    for (const enc of pairs) {
      let score = 0;
      if (enc.speciesAId !== enc.speciesBId) score += 4;
      for (const r of enc.rounds) {
        if (r.thoughtA || r.thoughtB) score += 8;
        if (r.mistakeA || r.mistakeB) score += 5;
        if (r.forgaveA || r.forgaveB) score += 6;
        if (r.outcome === 'fight') score += sc === 'territory' || sc === 'societies' ? 14 : 3;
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

  private spawnBurst(x: number, y: number, z: number, colorHex: number, count = 6, spread = 1.35): void {
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.65;
      const speed = (0.9 + Math.random() * 1.45) * spread;
      p.active = true;
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = Math.cos(ang) * speed;
      p.vy = 2.1 + Math.random() * 1.65;
      p.vz = Math.sin(ang) * speed;
      p.size = 0.85 + Math.random() * 0.65;
      p.life = 0;
      p.maxLife = 0.48 + Math.random() * 0.28;
      p.gravity = 6.2;
      p.color.setHex(colorHex);
    }
  }

  private spawnRing(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    startScale = 0.28,
    endScale = 1.45,
    maxLife = 0.58,
  ): void {
    const r = this.rings[this.ringCursor];
    this.ringCursor = (this.ringCursor + 1) % MAX_RINGS;
    r.active = true;
    r.x = x;
    r.y = y;
    r.z = z;
    r.life = 0;
    r.maxLife = maxLife;
    r.startScale = startScale;
    r.endScale = endScale;
    r.color.setHex(colorHex);
  }

  private updateVfx(dt: number): void {
    // 1. Update pooled particles
    let pCount = 0;
    this.tmpQuat.identity();
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const t = p.life / p.maxLife;
      const sc = p.size * (1 - t * 0.82);
      this.tmpVec.set(p.x, Math.max(0.05, p.y), p.z);
      this.tmpScale.setScalar(sc);
      this.tmpMatrix.compose(this.tmpVec, this.tmpQuat, this.tmpScale);
      this.particleInst.setMatrixAt(pCount, this.tmpMatrix);
      this.particleInst.setColorAt(pCount, p.color);
      pCount++;
    }
    this.particleInst.count = pCount;
    this.particleInst.visible = pCount > 0;
    if (pCount > 0) {
      this.particleInst.instanceMatrix.needsUpdate = true;
      if (this.particleInst.instanceColor) this.particleInst.instanceColor.needsUpdate = true;
    }

    // 2. Update pooled ground action rings
    let rCount = 0;
    for (let i = 0; i < MAX_RINGS; i++) {
      const r = this.rings[i];
      if (!r.active) continue;
      r.life += dt;
      if (r.life >= r.maxLife) {
        r.active = false;
        continue;
      }
      const t = r.life / r.maxLife;
      const ease = 1 - (1 - t) * (1 - t);
      const sc = r.startScale + (r.endScale - r.startScale) * ease;
      const fade = 1 - t;
      this.tmpVec.set(r.x, r.y, r.z);
      this.tmpScale.set(sc, 1, sc);
      this.tmpMatrix.compose(this.tmpVec, this.tmpQuat, this.tmpScale);
      this.ringInst.setMatrixAt(rCount, this.tmpMatrix);
      // Modulate RGB brightness by fade since AdditiveBlending turns black -> invisible!
      this.tmpColor.copy(r.color).multiplyScalar(fade * fade);
      this.ringInst.setColorAt(rCount, this.tmpColor);
      rCount++;
    }
    this.ringInst.count = rCount;
    this.ringInst.visible = rCount > 0;
    if (rCount > 0) {
      this.ringInst.instanceMatrix.needsUpdate = true;
      if (this.ringInst.instanceColor) this.ringInst.instanceColor.needsUpdate = true;
    }
  }

  private spotItemsShrink(): boolean {
    const sc = this.currentScenario;
    return sc === 'food-dilemma' || sc === 'economy-100' || sc === 'politics';
  }

  private updateTrackPoses(progress: number): void {
    const walkT = THREE.MathUtils.clamp(progress / WALK_END, 0, 1);
    const smoothWalk = walkT * walkT * (3 - 2 * walkT);
    const actionT = THREE.MathUtils.clamp((progress - WALK_END) / (ACTION_END - WALK_END), 0, 1);
    const resolveT = THREE.MathUtils.clamp((progress - ACTION_END) / (1 - ACTION_END), 0, 1);

    if (!this.resolvedApplied && progress >= ACTION_END) {
      this.applyResolution(this.frameIsInstant);
    }

    // 1. Update spot items (breads/coins visibly snatched toward thief or happily eaten!)
    const shrinkItems = this.spotItemsShrink();
    for (const spot of this.island.spots) {
      const enc = shrinkItems ? this.spotVisitorMap.get(spot.index) : undefined;
      if (!enc || progress < WALK_END + 0.04) {
        this.island.setSpotItemPose(spot.index, 'left', 0, 0, 0, spot.baseScaleLeft);
        this.island.setSpotItemPose(spot.index, 'right', 0, 0, 0, spot.baseScaleRight);
      } else {
        const rounds = enc.rounds;
        const r = rounds[Math.min(rounds.length - 1, Math.floor(actionT * Math.max(1, rounds.length)))];
        const shrink = THREE.MathUtils.clamp(1 - Math.max(0, actionT - 0.12) * 0.92, 0.08, 1);
        let shiftL = 0;
        let shiftR = 0;
        let lift = 0;
        if (r && r.outcome === 'a-exploits-b') {
          // Aggressor A (-X) snatches BOTH breads toward themselves!
          const pull = Math.min(1, actionT * 2.2);
          shiftL = -0.22 * pull;
          shiftR = -0.52 * pull;
          lift = Math.sin(pull * Math.PI) * 0.18;
        } else if (r && r.outcome === 'b-exploits-a') {
          // Aggressor B (+X) snatches BOTH breads toward themselves!
          const pull = Math.min(1, actionT * 2.2);
          shiftL = 0.52 * pull;
          shiftR = 0.22 * pull;
          lift = Math.sin(pull * Math.PI) * 0.18;
        } else if (r && r.outcome === 'fight') {
          // Breads bounce/scatter slightly during fight!
          const j = Math.sin(this.elapsed * 32 + spot.index) * 0.06;
          shiftL = -Math.abs(j);
          shiftR = Math.abs(j);
          lift = Math.abs(j) * 1.4;
        }
        this.island.setSpotItemPose(spot.index, 'left', shiftL, lift, 0, spot.baseScaleLeft * shrink);
        this.island.setSpotItemPose(spot.index, 'right', shiftR, lift, 0, spot.baseScaleRight * shrink);
      }
    }
    this.island.commitSpotItems();

    // 2. Trigger crisp readable VFX bursts & ground shockwaves per round transition
    if (this.currentFrame && !this.frameIsInstant && progress >= WALK_END + 0.03 && progress <= ACTION_END) {
      const maxRounds = Math.max(1, this.currentFrame.encounters[0]?.rounds.length || 1);
      const rIdx = Math.min(maxRounds - 1, Math.floor(actionT * maxRounds));
      if (rIdx !== this.lastRoundBurstIndex) {
        this.lastRoundBurstIndex = rIdx;
        let fightCount = 0;
        let exploitCount = 0;
        let coopCount = 0;
        for (const enc of this.currentFrame.encounters) {
          const r = enc.rounds[Math.min(rIdx, enc.rounds.length - 1)];
          const sp = this.island.spots[enc.spotIndex];
          if (!r || !sp) continue;
          const pos = sp.position;
          if (r.outcome === 'fight' && fightCount < 20) {
            this.spawnBurst(pos.x, pos.y + 0.52, pos.z, 0xff5a2c, 6, 1.45);
            this.spawnBurst(pos.x, pos.y + 0.45, pos.z, 0xffd147, 4, 1.15);
            this.spawnRing(pos.x, pos.y + 0.05, pos.z, 0xff4c29, 0.25, 1.55, 0.58);
            fightCount++;
          } else if ((r.outcome === 'a-exploits-b' || r.outcome === 'b-exploits-a') && exploitCount < 16) {
            this.spawnBurst(pos.x, pos.y + 0.5, pos.z, 0xffa62b, 5, 1.15);
            this.spawnRing(pos.x, pos.y + 0.05, pos.z, 0xff9f1c, 0.22, 1.25, 0.52);
            exploitCount++;
          } else if ((r.forgaveA || r.forgaveB) && coopCount < 10) {
            this.spawnBurst(pos.x, pos.y + 0.55, pos.z, 0x34d399, 5, 0.95);
            this.spawnRing(pos.x, pos.y + 0.05, pos.z, 0x34d399, 0.25, 1.2, 0.6);
            coopCount++;
          } else if (r.outcome === 'coop-coop' && rIdx === 0 && coopCount < 10) {
            this.spawnRing(pos.x, pos.y + 0.05, pos.z, 0x7ef7c4, 0.22, 1.1, 0.55);
            coopCount++;
          }
        }
      }
    }

    // 3. Trigger newborn arrival rings once per generation at birth pop-in
    if (this.currentFrame && !this.frameIsInstant && !this.birthRingTriggered && progress >= 0.77) {
      this.birthRingTriggered = true;
      let bornVfx = 0;
      for (const track of this.agentTracks.values()) {
        if (track.isNewborn && bornVfx < 14) {
          const p = track.targetPos;
          this.spawnRing(p.x, p.y + 0.05, p.z, 0x6ef7b5, 0.15, 0.98, 0.52);
          this.spawnBurst(p.x, p.y + 0.35, p.z, 0xfff08a, 4, 0.8);
          bornVfx++;
        }
      }
    }

    // 4. Push all creature poses into our single-pass instanced renderer!
    this.factory.beginFrame();
    const pose = this.poseInput;
    pose.elapsed = this.elapsed;

    for (const track of this.agentTracks.values()) {
      const sp = this.speciesMap.get(track.visual.speciesId);
      if (!sp) continue;

      const popT = (this.elapsed - track.popStart) / POP_DURATION;
      const pop = popT >= 0 && popT < 1 ? 1 + Math.sin(popT * Math.PI) * 0.38 * (1 - popT * 0.5) : 1;
      const baseScale = track.wealthScale * pop;
      const id = track.visual.agentId;

      // Asynchronous friendly eye-blink (blinks cleanly for 0.13s every ~4.3s)
      const blinkCycle = (this.elapsed + (id * 1.37) % 4.3) % 4.3;
      const blink = blinkCycle < 0.13 ? Math.sin((blinkCycle / 0.13) * Math.PI) : 0;

      // Subtle living breathing wave
      const breath = Math.sin(this.elapsed * 2.8 + id * 0.7) * 0.028;

      if (track.isNewborn) {
        const born = progress < 0.76 ? 0.0 : THREE.MathUtils.clamp((progress - 0.76) / 0.24, 0, 1);
        if (born <= 0.005) {
          track.lastScale = 0;
          continue;
        }
        const elastic = born < 1 ? easeOutBack(born) : 1;
        const sc = Math.max(0.01, elastic * baseScale);
        track.visual.root.position.copy(track.targetPos);
        track.lastScale = sc;

        pose.agentId = id;
        pose.species = sp;
        pose.x = track.targetPos.x;
        pose.groundY = track.targetPos.y;
        pose.y = track.targetPos.y;
        pose.z = track.targetPos.z;
        pose.yaw = Math.atan2(-track.targetPos.x, -track.targetPos.z);
        pose.pitch = 0;
        pose.roll = 0;
        pose.scaleX = sc * (1 - breath * 0.4);
        pose.scaleY = sc * (1 + breath);
        pose.scaleZ = sc * (1 - breath * 0.4);
        pose.stride = 0;
        pose.armRaise = 0.55 * (1 - born * 0.4);
        pose.armSwing = 0;
        pose.mood = 'happy';
        pose.blink = blink;
        pose.selected = id === this.selectedAgentId;
        this.factory.pushCreature(pose);
        continue;
      }

      // Position interpolation along smooth curve
      const px = track.startPos.x + (track.targetPos.x - track.startPos.x) * smoothWalk;
      const pz = track.startPos.z + (track.targetPos.z - track.startPos.z) * smoothWalk;
      const groundY = this.island.getGroundY(px, pz);
      let x = px;
      let z = pz;
      let y = groundY;
      let pitch = 0;
      let roll = 0;
      let sx = baseScale * (1 - breath * 0.45);
      let sy = baseScale * (1 + breath);
      let sz = baseScale * (1 - breath * 0.45);
      let stride = 0;
      let armRaise = 0;
      let armSwing = 0;
      let mood: CreatureMood = sp.accessory === 'horns' ? 'angry' : 'calm';

      const dist2 = track.startPos.distanceToSquared(track.targetPos);
      const isMoving = walkT > 0.008 && walkT < 0.992 && dist2 > 0.04;
      let yaw = Math.atan2(track.lookTarget.x - px, track.lookTarget.z - pz);

      if (isMoving) {
        // Face direction of travel smoothly during walk, blend to lookTarget near arrival
        const moveYaw = Math.atan2(track.targetPos.x - track.startPos.x, track.targetPos.z - track.startPos.z);
        const turnBlend = THREE.MathUtils.smoothstep(walkT, 0.72, 1.0);
        let diff = yaw - moveYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        yaw = moveYaw + diff * turnBlend;

        const hopPhase = this.elapsed * 14.5 + id * 1.1;
        const hopSin = Math.sin(hopPhase);
        const hopAbs = Math.abs(hopSin);
        y = groundY + hopAbs * 0.24;
        stride = hopSin;
        armSwing = hopSin * 0.9;
        // Volume-preserving squash & stretch on hops!
        const stretch = (hopAbs - 0.35) * 0.14;
        sy = baseScale * (1 + stretch);
        sx = baseScale * (1 - stretch * 0.48);
        sz = baseScale * (1 - stretch * 0.48);
        pitch = 0.14;
        roll = hopSin * 0.07;
      }

      // Expressive Encounter Choreography (clearly readable at ANY zoom!)
      if (track.encounter && progress >= WALK_END && progress < 0.83) {
        const rounds = track.encounter.rounds;
        const rIdx = Math.min(rounds.length - 1, Math.floor(actionT * rounds.length));
        const r = rounds[rIdx];
        if (r) {
          const forwardX = Math.sin(yaw);
          const forwardZ = Math.cos(yaw);
          if (r.outcome === 'fight') {
            mood = 'angry';
            // Energetic lunge-slam-recoil clash (clean chest-bump without clipping!)
            const clashCycle = Math.sin(this.elapsed * 26 + (track.side === 'A' ? 0 : 0.4));
            const lunge = 0.10 + clashCycle * 0.14;
            x += forwardX * lunge;
            z += forwardZ * lunge;
            y = groundY + Math.max(0, clashCycle) * 0.16;
            pitch = 0.26 + clashCycle * 0.18;
            roll = Math.cos(this.elapsed * 34 + id) * 0.16;
            sx = baseScale * 1.08;
            sy = baseScale * 0.96;
            sz = baseScale * 1.08;
            armRaise = 0.95 + Math.max(0, clashCycle) * 0.35;
          } else if (
            (r.outcome === 'a-exploits-b' && track.side === 'A') ||
            (r.outcome === 'b-exploits-a' && track.side === 'B')
          ) {
            mood = 'angry';
            // Aggressor lunges forward, puffs up big, reaches to snatch bread!
            const lunge = Math.sin(Math.min(1, actionT * 2.2) * Math.PI * 0.5) * 0.26;
            x += forwardX * lunge;
            z += forwardZ * lunge;
            pitch = 0.28;
            sx = baseScale * 1.13;
            sy = baseScale * 1.08;
            sz = baseScale * 1.13;
            armRaise = 0.82;
          } else if (
            (r.outcome === 'a-exploits-b' && track.side === 'B') ||
            (r.outcome === 'b-exploits-a' && track.side === 'A')
          ) {
            mood = 'hurt';
            // Victim recoils backward startled and shrinks slightly!
            const recoil = Math.sin(Math.min(1, actionT * 2.4) * Math.PI * 0.5) * 0.26;
            x -= forwardX * recoil;
            z -= forwardZ * recoil;
            pitch = -0.26;
            roll = Math.sin(this.elapsed * 24 + id) * 0.08;
            sx = baseScale * 0.9;
            sy = baseScale * 0.88;
            sz = baseScale * 0.9;
            armRaise = -0.35;
          } else if (r.outcome === 'coop-coop' || r.outcome === 'solo') {
            mood = 'happy';
            // Cheerful happy bounce with welcoming arms!
            const bounce = Math.abs(Math.sin(this.elapsed * 9.5 + id));
            y = groundY + bounce * 0.14;
            const st = (bounce - 0.35) * 0.12;
            sy = baseScale * (1 + st);
            sx = baseScale * (1 - st * 0.45);
            sz = baseScale * (1 - st * 0.45);
            armRaise = 0.65 + bounce * 0.35;
          }
        }
      }

      // Dramatic Death Tumble & Fade
      if (track.willDie && resolveT > 0) {
        mood = 'hurt';
        const fade = Math.max(0.01, 1 - resolveT * 0.95);
        pitch = resolveT * 1.65;
        roll = resolveT * 1.1;
        yaw += resolveT * 2.6;
        y = groundY + Math.sin(resolveT * Math.PI) * 0.22;
        sx *= fade;
        sy *= fade;
        sz *= fade;
        armRaise = -0.45;
      }

      track.visual.root.position.set(x, y, z);
      track.lastScale = sy;

      pose.agentId = id;
      pose.species = sp;
      pose.x = x;
      pose.y = y;
      pose.z = z;
      pose.groundY = groundY;
      pose.yaw = yaw;
      pose.pitch = pitch;
      pose.roll = roll;
      pose.scaleX = sx;
      pose.scaleY = sy;
      pose.scaleZ = sz;
      pose.stride = stride;
      pose.armRaise = armRaise;
      pose.armSwing = armSwing;
      pose.mood = mood;
      pose.blink = blink;
      pose.selected = id === this.selectedAgentId;
      this.factory.pushCreature(pose);
    }

    this.factory.endFrame();
    this.updateLeaderMarker(resolveT);
    this.updateConvictionRings();
  }

  private updateLeaderMarker(resolveT: number): void {
    const track = this.leaderAgentId !== null ? this.agentTracks.get(this.leaderAgentId) : undefined;
    if (!track || (track.willDie && resolveT > 0.5) || track.lastScale < 0.05) {
      this.leaderMarker.visible = false;
      return;
    }
    const pos = track.visual.root.position;
    const s = track.lastScale;
    this.leaderMarker.visible = true;
    this.leaderMarker.position.set(
      pos.x,
      pos.y + (1.16 + Math.sin(this.elapsed * 2.4) * 0.05) * s,
      pos.z,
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
    this.tmpQuat.identity();
    for (const track of this.agentTracks.values()) {
      if (n >= MAX_CREATURES) break;
      const pos = track.visual.root.position;
      const s = track.lastScale;
      if (s < 0.05) continue;
      const c = THREE.MathUtils.clamp(track.conviction, 0, 1);
      const radial = (0.72 + c * 0.75) * s;
      this.tmpVec.set(pos.x, this.island.getGroundY(pos.x, pos.z) + 0.038, pos.z);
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
    if (!this.onCalloutsUpdate) return;
    if (this.elapsed - this.lastCalloutEmit < 0.05) return;
    this.lastCalloutEmit = this.elapsed;
    if (this.onSocietyMap) {
      this.emitSocietyLabels();
      return;
    }
    if (!this.currentFrame) return;

    const frame = this.currentFrame;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const candidates: Array<{ callout: FloatingCallout; priority: number }> = [];
    const progress = this.phaseProgress;
    const actionT = THREE.MathUtils.clamp((progress - WALK_END) / (ACTION_END - WALK_END), 0, 1);
    const sc = this.currentScenario;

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

        const p = this.projectToScreen(spot.position.x, spot.position.y + 1.55, spot.position.z, w, h);
        if (!p) continue;
        candidates.push({ callout: { id: `${enc.spotIndex}-${rIdx}`, x: p.x, y: p.y, label, tone }, priority });
      }
    }

    if (progress >= ACTION_END - 0.02 && progress < 1) {
      for (const enc of frame.encounters) {
        const spot = this.island.spots[enc.spotIndex];
        if (!spot) continue;
        if (enc.conqueredBy && sc === 'territory') {
          const p = this.projectToScreen(spot.position.x, spot.position.y + 2.05, spot.position.z, w, h);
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
          const p = this.projectToScreen(pos.x, pos.y + 1.35, pos.z, w, h);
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

  /** Placas do mapa: quem é quem, quanta gente e o que está acontecendo. */
  private emitSocietyLabels(): void {
    const view = this.society;
    if (!view || !this.onCalloutsUpdate) return;
    if (this.elapsed - this.insetCheck > 0.5) {
      this.insetCheck = this.elapsed;
      const before = this.insetRight;
      this.applyInsets();
      if (before !== this.insetRight && this.cameraMode === 'overview') this.setCameraMode('overview');
    }
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const out: FloatingCallout[] = [];
    const frame = this.currentFrame;
    const names = new Map([...this.speciesMap.values()].map((s) => [s.id, s.name]));
    for (const a of view.anchors()) {
      const p = this.projectToScreen(a.position.x, a.position.y, a.position.z, w, h);
      if (!p) continue;
      const m = frame?.snapshot.societies?.[a.id];
      const people = m?.population ?? view.populationOf(a.id);
      let sub = '';
      if (m?.atWarWith.length) sub = `em guerra com ${m.atWarWith.map((x) => names.get(x) ?? x).join(' e ')}`;
      else if (m && m.hungerRate > 0.12) sub = `${Math.round(m.hungerRate * 100)}% passando fome`;
      else if (m?.overlord) sub = `paga tributo a ${names.get(m.overlord) ?? m.overlord}`;
      out.push({ id: `soc-${a.id}`, x: p.x, y: p.y, label: `${a.name} · ${people}`, sub, color: a.color, tone: 'society' });
    }
    for (const [i, e] of (frame?.encounters ?? []).filter((x) => x.rounds[0]?.outcome === 'fight').slice(0, 3).entries()) {
      const at = view.tilePosition(e.spotIndex);
      const p = this.projectToScreen(at.x, at.y + 0.9, at.z, w, h);
      if (p) out.push({ id: `war-${frame!.generation}-${i}`, x: p.x, y: p.y, label: 'BATALHA', tone: 'fight' });
    }
    this.onCalloutsUpdate(out, null);
  }

  private updateFollowCamera(dt: number): void {
    const id = this.followAgentId ?? this.selectedAgentId;
    const track = id !== null ? this.agentTracks.get(id) : undefined;
    if (!track) {
      this.followAgentId = null;
      this.setCameraMode('overview');
      this.onCameraModeChange?.('overview');
      return;
    }
    this.tmpVec.copy(track.visual.root.position);
    this.tmpVec.y += 0.5;
    if (this.followEntering > 0) {
      this.followEntering -= dt;
      const k = 1 - Math.exp(-dt * 3.5);
      this.followPos.copy(this.tmpVec).add(this.followOffset);
      this.controls.target.lerp(this.tmpVec, k);
      this.camera.position.lerp(this.followPos, k);
      return;
    }
    const k = 1 - Math.exp(-dt * 5);
    this.followPos.copy(this.tmpVec).sub(this.controls.target).multiplyScalar(k);
    this.controls.target.add(this.followPos);
    this.camera.position.add(this.followPos);
  }

  private updateCinemaCamera(dt: number): void {
    this.cinemaTime += dt;
    this.cinemaAngle += dt * 0.085;
    const t = this.cinemaTime;
    const scale = this.onSocietyMap ? this.societyDistance() / 30 : 1;
    const radius = (30 + Math.sin(t * 0.052) * 4.5) * scale * (this.onSocietyMap ? 0.8 : 1);
    const height = (17.5 + Math.sin(t * 0.037 + 0.6) * 5 + Math.sin(t * 0.11) * 0.6) * scale;
    this.cinemaPos.set(Math.sin(this.cinemaAngle) * radius, height, Math.cos(this.cinemaAngle) * radius);
    this.cinemaTarget.set(
      Math.sin(t * 0.043) * 1.6,
      -0.6 + Math.sin(t * 0.061) * 0.35,
      Math.cos(t * 0.031) * 1.6,
    );
    const k = 1 - Math.exp(-dt * 1.6);
    this.camera.position.lerp(this.cinemaPos, k);
    this.controls.target.lerp(this.cinemaTarget, k);
  }

  public animate = (): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsed += dt;

    if (!this.onSocietyMap) this.island.update(this.elapsed);

    if (this.renderPaused) return;
    this.society?.group.visible && this.society.update(dt);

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

    if (!this.onSocietyMap) {
      this.updateTrackPoses(this.phaseProgress);
      this.updateVfx(dt);
    }
    this.emitCalloutsIfDue();

    this.controls.update();
    this.renderFrameNow();
  };

  private clearCreatures(): void {
    this.agentTracks.clear();
    this.factory.beginFrame();
    this.factory.endFrame();
    this.leaderMarker.visible = false;
    this.convictionRings.count = 0;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.controls.removeEventListener('start', this.handleControlsStart);
    this.controls.removeEventListener('end', this.handleControlsEnd);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.removeEventListener('pointerup', this.handlePointerUp);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.clearCreatures();
    this.society?.dispose();
    this.society = null;
    for (const l of this.islandLights) {
      if (l instanceof THREE.Light) l.dispose();
    }
    for (const l of this.societyLights) {
      if (l instanceof THREE.Light) l.dispose();
    }
    this.islandLights = [];
    this.societyLights = [];
    this.particleInst.geometry.dispose();
    (this.particleInst.material as THREE.Material).dispose();
    this.particleInst.dispose();
    this.ringInst.geometry.dispose();
    (this.ringInst.material as THREE.Material).dispose();
    this.ringInst.dispose();
    this.convictionRings.dispose();
    this.controls.dispose();
    this.factory.dispose();
    this.island.dispose();
    this.textures.dispose();
    this.scene.clear();
    this.currentFrame = null;
    this.featuredEncounter = null;
    this.speciesMap.clear();
    this.spotVisitorMap.clear();
    this.onSelectAgent = undefined;
    this.onSelectSociety = undefined;
    this.onCameraModeChange = undefined;
    this.onContextChange = undefined;
    this.onCalloutsUpdate = undefined;
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
