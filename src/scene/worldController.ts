import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type {
  AgentState,
  EncounterRecord,
  GenerationFrame,
  ScenarioId,
  SpeciesConfig,
} from '../engine/types';
import { CreatureFactory, type CreatureVisual } from './creatureFactory';
import { createIslandDiorama, type IslandBundle } from './island';
import { createProceduralTextures, type TextureBundle } from './textures';

export type CameraMode = 'overview' | 'closeup' | 'top' | 'cinema';

export interface FloatingCallout {
  id: string;
  x: number;
  y: number;
  label: string;
  tone: 'error' | 'forgive' | 'fight' | 'thought' | 'coop';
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
}

interface BurstParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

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

  private agentTracks = new Map<number, AgentMotionTrack>();
  private speciesMap = new Map<string, SpeciesConfig>();
  private currentFrame: GenerationFrame | null = null;
  private currentScenario: ScenarioId = 'food-dilemma';
  private phaseProgress = 1; // 0 -> 1 through a generation animation
  private lastRoundBurstIndex = -1;
  private featuredEncounter: EncounterRecord | null = null;
  private selectedAgentId: number | null = null;

  private cameraMode: CameraMode = 'overview';
  private desiredCamPos = new THREE.Vector3(0, 21.5, 31.5);
  private desiredTarget = new THREE.Vector3(0, -1.2, 0.6);
  private isTransitioningCamera = false;

  private raycaster = new THREE.Raycaster();
  private pointerDownPos = { x: 0, y: 0 };
  private rafId = 0;
  private clock = new THREE.Clock();
  private elapsed = 0;
  private lastCalloutEmit = 0;
  private resizeObserver: ResizeObserver;

  public onSelectAgent?: (agentId: number | null) => void;
  public onCalloutsUpdate?: (callouts: FloatingCallout[], closeup: CloseupHudData | null) => void;

  constructor(container: HTMLElement) {
    this.container = container;

    const width = Math.max(320, container.clientWidth);
    const height = Math.max(240, container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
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
      }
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

    const rim = new THREE.DirectionalLight(0xaad8ff, 0.65);
    rim.position.set(-18, 12, -16);
    this.scene.add(rim);

    this.island = createIslandDiorama(this.textures);
    this.scene.add(this.island.group);

    this.factory = new CreatureFactory(this.textures);
    this.scene.add(this.creaturesGroup);
    this.scene.add(this.particlesGroup);

    // Click picking
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.addEventListener('pointerup', this.handlePointerUp);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.animate();
  }

  private handleResize(): void {
    const w = Math.max(320, this.container.clientWidth);
    const h = Math.max(240, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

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

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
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
    } else if (mode === 'cinema') {
      this.desiredTarget.set(0, -0.8, 0);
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
    this.desiredTarget.set(spotPos.x, 0.55, spotPos.z);
    this.desiredCamPos.set(spotPos.x, 3.4, spotPos.z + 5.2);
    this.isTransitioningCamera = true;
  }

  public configureWorld(foodSpots: number, scenario: ScenarioId, species: SpeciesConfig[]): void {
    this.currentScenario = scenario;
    this.speciesMap = new Map(species.map((s) => [s.id, s]));
    this.island.rebuildSpots(foodSpots, scenario);
  }

  private perimeterPosition(index: number, total: number): THREE.Vector3 {
    const angle = (index / Math.max(1, total)) * Math.PI * 2;
    const r = this.island.radius - 1.55;
    return new THREE.Vector3(Math.cos(angle) * r, 0, Math.sin(angle) * r);
  }

  public syncInitialAgents(agents: AgentState[], species: SpeciesConfig[]): void {
    this.speciesMap = new Map(species.map((s) => [s.id, s]));
    this.clearCreatures();
    this.currentFrame = null;
    this.featuredEncounter = null;
    this.phaseProgress = 1;

    // Group by species around the perimeter just like the video intro ring!
    const sorted = [...agents].sort((a, b) => a.speciesId.localeCompare(b.speciesId));
    sorted.forEach((agent, idx) => {
      const sp = this.speciesMap.get(agent.speciesId);
      if (!sp) return;
      const visual = this.factory.create(agent.id, sp);
      const pos = this.perimeterPosition(idx, sorted.length);
      visual.root.position.copy(pos);
      visual.root.lookAt(0, 0, 0);
      this.creaturesGroup.add(visual.root);

      this.agentTracks.set(agent.id, {
        visual,
        startPos: pos.clone(),
        targetPos: pos.clone(),
        lookTarget: new THREE.Vector3(0, 0, 0),
        willDie: false,
        isNewborn: false,
        wealthScale: 1,
      });
    });

    for (const spot of this.island.spots) {
      spot.itemLeft.scale.setScalar(1);
      spot.itemRight.scale.setScalar(1);
    }
    this.onCalloutsUpdate?.([], null);
  }

  public applyGenerationFrame(frame: GenerationFrame, species: SpeciesConfig[], instant = false): void {
    this.speciesMap = new Map(species.map((s) => [s.id, s]));
    this.currentFrame = frame;
    this.lastRoundBurstIndex = -1;

    const diedSet = new Set(frame.diedAgentIds);
    const afterMap = new Map(frame.agentsAfter.map((a) => [a.id, a]));
    const encounterByAgent = new Map<number, { enc: EncounterRecord; side: 'A' | 'B' }>();

    for (const enc of frame.encounters) {
      encounterByAgent.set(enc.agentAId, { enc, side: 'A' });
      if (enc.agentBId !== null) {
        encounterByAgent.set(enc.agentBId, { enc, side: 'B' });
      }
    }

    // Pick the most interesting pair encounter for Closeup / HUD spotlight
    this.featuredEncounter = this.pickFeaturedEncounter(frame.encounters);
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

    const total = Math.max(1, frame.agentsAfter.length);
    let edgeIdx = 0;

    for (const id of activeIds) {
      const existing = this.agentTracks.get(id);
      const afterAgent = afterMap.get(id);
      const encInfo = encounterByAgent.get(id);
      const speciesId =
        afterAgent?.speciesId ||
        (encInfo?.side === 'A' ? encInfo.enc.speciesAId : encInfo?.enc.speciesBId) ||
        existing?.visual.speciesId;
      const sp = speciesId ? this.speciesMap.get(speciesId) : undefined;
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

      let wealthScale = 1;
      if (this.currentScenario === 'economy-100' && afterAgent) {
        wealthScale = THREE.MathUtils.clamp(0.76 + Math.sqrt(afterAgent.wealth / 100) * 0.32, 0.72, 1.55);
      }

      this.agentTracks.set(id, {
        visual,
        startPos,
        targetPos,
        lookTarget,
        encounter: encInfo?.enc,
        side: encInfo?.side,
        willDie: diedSet.has(id),
        isNewborn,
        wealthScale,
      });
    }

    this.phaseProgress = instant ? 1 : 0;
    if (instant) {
      this.updateTrackPoses(1);
    }
  }

  private pickFeaturedEncounter(encounters: EncounterRecord[]): EncounterRecord | null {
    const pairs = encounters.filter((e) => e.agentBId !== null);
    if (pairs.length === 0) return null;

    // Prefer encounters with AI thoughts, mistakes/forgives, or mixed species
    let best = pairs[0];
    let bestScore = -1;
    for (const enc of pairs) {
      let score = 0;
      if (enc.speciesAId !== enc.speciesBId) score += 3;
      for (const r of enc.rounds) {
        if (r.thoughtA || r.thoughtB) score += 8;
        if (r.mistakeA || r.mistakeB) score += 5;
        if (r.forgaveA || r.forgaveB) score += 6;
        if (r.outcome === 'fight') score += 1;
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

  private updateTrackPoses(progress: number): void {
    const walkT = THREE.MathUtils.clamp(progress / 0.28, 0, 1);
    const smoothWalk = walkT * walkT * (3 - 2 * walkT);
    const actionT = THREE.MathUtils.clamp((progress - 0.28) / 0.52, 0, 1);
    const resolveT = THREE.MathUtils.clamp((progress - 0.8) / 0.2, 0, 1);

    // Update food visuals per spot
    const spotHasVisitor = new Map<number, EncounterRecord>();
    if (this.currentFrame) {
      for (const enc of this.currentFrame.encounters) {
        spotHasVisitor.set(enc.spotIndex, enc);
      }
    }

    for (const spot of this.island.spots) {
      const enc = spotHasVisitor.get(spot.index);
      if (!enc || progress < 0.35) {
        spot.itemLeft.scale.setScalar(1);
        spot.itemRight.scale.setScalar(1);
      } else {
        const shrink = THREE.MathUtils.clamp(1 - actionT * 0.88, 0.15, 1);
        spot.itemLeft.scale.setScalar(shrink);
        spot.itemRight.scale.setScalar(shrink);
      }
    }

    // Trigger fight particles once per round transition
    if (this.currentFrame && progress >= 0.3 && progress <= 0.8) {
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
          if (r.outcome === 'fight') {
            this.spawnBurst(sp.position, 0xff5a4f, 4);
            bursts++;
          } else if (r.forgaveA || r.forgaveB) {
            this.spawnBurst(sp.position, 0x34d399, 4);
            bursts++;
          }
        }
      }
    }

    for (const track of this.agentTracks.values()) {
      const { visual } = track;
      const baseScale = track.wealthScale;

      if (track.isNewborn) {
        const pop = progress < 0.76 ? 0.001 : THREE.MathUtils.clamp((progress - 0.76) / 0.24, 0.01, 1);
        const elastic = pop < 1 ? Math.sin(pop * Math.PI * 0.65) * 1.12 : 1;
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
      if (track.encounter && progress >= 0.28 && progress < 0.82) {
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
  }

  private emitCalloutsIfDue(): void {
    if (!this.onCalloutsUpdate || !this.currentFrame) return;
    if (this.elapsed - this.lastCalloutEmit < 0.08) return;
    this.lastCalloutEmit = this.elapsed;

    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const callouts: FloatingCallout[] = [];
    const proj = new THREE.Vector3();

    const actionT = THREE.MathUtils.clamp((this.phaseProgress - 0.28) / 0.52, 0, 1);

    if (this.phaseProgress >= 0.25 && this.phaseProgress <= 0.92) {
      for (const enc of this.currentFrame.encounters) {
        if (callouts.length >= 6) break;
        const spot = this.island.spots[enc.spotIndex];
        if (!spot || enc.rounds.length === 0) continue;
        const rIdx = Math.min(enc.rounds.length - 1, Math.floor(actionT * enc.rounds.length));
        const r = enc.rounds[rIdx];

        let label = '';
        let tone: FloatingCallout['tone'] = 'coop';
        if (r.thoughtA) {
          label = `🤖 ${r.thoughtA}`;
          tone = 'thought';
        } else if (r.thoughtB) {
          label = `🤖 ${r.thoughtB}`;
          tone = 'thought';
        } else if (r.mistakeA || r.mistakeB) {
          label = 'ERRO!';
          tone = 'error';
        } else if (r.forgaveA || r.forgaveB) {
          label = 'PERDOOU';
          tone = 'forgive';
        }

        if (!label) continue;

        proj.set(spot.position.x, 1.55, spot.position.z).project(this.camera);
        if (proj.z > 1) continue;
        const sx = (proj.x * 0.5 + 0.5) * w;
        const sy = (-proj.y * 0.5 + 0.5) * h;
        if (sx < 40 || sx > w - 40 || sy < 40 || sy > h - 40) continue;
        callouts.push({
          id: `${enc.spotIndex}-${rIdx}`,
          x: Math.round(sx),
          y: Math.round(sy),
          label,
          tone,
        });
      }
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

    // Camera transitions / cinema slow orbit
    if (this.cameraMode === 'cinema') {
      const angle = this.elapsed * 0.14;
      this.camera.position.set(Math.sin(angle) * 32.0, 20.0, Math.cos(angle) * 32.0);
      this.controls.target.lerp(this.desiredTarget, 0.06);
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
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.renderer.domElement.removeEventListener('pointerup', this.handlePointerUp);
    this.clearCreatures();
    for (const p of this.burstParticles) {
      (p.mesh.material as THREE.Material).dispose();
    }
    this.particleGeo.dispose();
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
