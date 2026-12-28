/**
 * Fábrica de personagens 3D low-poly articulados no padrão MustacheAI Arena (DIR-05).
 * Zero sprites 2D pixelados: todos os 8 arquétipos são esculturas 3D facetadas com
 * corpo, pernas e braços articulados, armas/acessórios icônicos e sombra de contato em disco.
 */
import * as THREE from 'three';
import type { SpeciesConfig } from '../engine/types';
import type { TextureBundle } from './textures';
import {
  ALL_ARCHETYPES,
  LowPolyBuilder,
  buildArchetypeRig,
  createArenaMaterial,
  createContactShadowDiscGeo,
  createContactShadowMaterial,
  vividTeamColor,
  type ArticulatedRig,
  type CharacterArchetype,
} from './arenaStyle';

export type CreatureMood = 'calm' | 'happy' | 'angry' | 'hurt';

export interface CreatureVisualProxy {
  agentId: number;
  speciesId: string;
  root: { position: THREE.Vector3 };
}

export interface CreaturePoseInput {
  agentId: number;
  species: SpeciesConfig;
  x: number;
  y: number;
  z: number;
  groundY: number;
  yaw: number;
  pitch: number;
  roll: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  stride: number;
  armRaise: number;
  armSwing: number;
  mood: CreatureMood;
  blink: number;
  elapsed: number;
  selected: boolean;
}

export const MAX_CREATURES = 360;
const BASE_ACTOR_SCALE = 0.84;

const WHITE = new THREE.Color(0xffffff);
const SELECT_GOLD = new THREE.Color('#ffd35a');

function archetypeForSpecies(sp: SpeciesConfig): CharacterArchetype {
  if (sp.behavior === 'ai-agent' || sp.accessory === 'antenna' || sp.accessory === 'neural-ring') return 'bot';
  const id = sp.id.toLowerCase();
  if (sp.accessory === 'crown' || id.includes('cla') || id.includes('feud') || id.includes('clepto')) return 'monarch';
  if (sp.accessory === 'horns' || sp.behavior === 'always-defect' || id.includes('briguento') || id.includes('radica') || id.includes('invas')) {
    return 'brute';
  }
  if (id.includes('anarq') || id === 'contra') return 'rebel';
  if (id.includes('capital') || id.includes('clientel') || id.includes('mercad')) return 'tycoon';
  if (sp.accessory === 'glasses' || id.includes('liber') || id.includes('desenv') || id.includes('nordic') || id.includes('social') || id.includes('indecis')) {
    return 'supervisor';
  }
  if (sp.accessory === 'brows' || sp.behavior === 'tit-for-tat' || sp.behavior === 'pavlov' || sp.behavior === 'grim-trigger') {
    return 'warden';
  }
  return 'miner';
}

interface ArchetypeMeshes {
  rig: ArticulatedRig;
  body: THREE.InstancedMesh;
  leftLeg: THREE.InstancedMesh;
  rightLeg: THREE.InstancedMesh;
  leftArm: THREE.InstancedMesh;
  rightArm: THREE.InstancedMesh;
  count: number;
}

export class CreatureFactory {
  public readonly group = new THREE.Group();
  /** Hitbox invisível sincronizada para raycast (clique/seleção do agente). */
  public readonly bodyInst: THREE.InstancedMesh;
  public readonly instanceToAgentId = new Int32Array(MAX_CREATURES);

  private readonly actorMat: THREE.ShaderMaterial;
  private readonly pools = new Map<CharacterArchetype, ArchetypeMeshes>();
  private readonly shadowInst: THREE.InstancedMesh;
  private readonly ringInst: THREE.InstancedMesh;
  private readonly selectInst: THREE.InstancedMesh;
  private readonly disposables: Array<{ dispose: () => void }> = [];

  private hitCount = 0;
  private shadowCount = 0;
  private ringCount = 0;
  private selectCount = 0;

  private readonly rootMat = new THREE.Matrix4();
  private readonly partMat = new THREE.Matrix4();
  private readonly localMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly tmpColor = new THREE.Color();

  constructor(_textures: TextureBundle) {
    this.actorMat = createArenaMaterial({
      isActor: true,
      useInstanceColor: true,
      bosqueTone: 1,
      fogColor: '#9eb4c4',
      fogNear: 36,
      fogFar: 118,
    });
    this.disposables.push(this.actorMat);

    // Hitbox invisível para seleção com mouse/toque
    const hitGeo = new THREE.BoxGeometry(0.95, 1.75, 0.95);
    hitGeo.translate(0, 0.88, 0);
    const hitMat = new THREE.MeshBasicMaterial({ visible: false });
    this.bodyInst = new THREE.InstancedMesh(hitGeo, hitMat, MAX_CREATURES);
    this.bodyInst.count = 0;
    this.bodyInst.frustumCulled = false;
    this.bodyInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.bodyInst);
    this.disposables.push(hitGeo, hitMat, this.bodyInst);

    // 8 pools articulados (corpo + pernas + braços)
    for (const arch of ALL_ARCHETYPES) {
      const rig = buildArchetypeRig(arch);
      const mk = (geo: THREE.BufferGeometry): THREE.InstancedMesh => {
        const m = new THREE.InstancedMesh(geo, this.actorMat, MAX_CREATURES);
        m.count = 0;
        m.frustumCulled = false;
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        for (let i = 0; i < MAX_CREATURES; i++) m.setColorAt(i, WHITE);
        this.group.add(m);
        this.disposables.push(geo, m);
        return m;
      };
      this.pools.set(arch, {
        rig,
        body: mk(rig.body),
        leftLeg: mk(rig.leftLeg),
        rightLeg: mk(rig.rightLeg),
        leftArm: mk(rig.leftArm),
        rightArm: mk(rig.rightArm),
        count: 0,
      });
    }

    // Disco de sombra de contato limpo (padrão MustacheAI)
    const shadowGeo = createContactShadowDiscGeo();
    const shadowMat = createContactShadowMaterial();
    this.shadowInst = new THREE.InstancedMesh(shadowGeo, shadowMat, MAX_CREATURES);
    this.shadowInst.count = 0;
    this.shadowInst.frustumCulled = false;
    this.shadowInst.renderOrder = 1;
    this.shadowInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.shadowInst);
    this.disposables.push(shadowGeo, shadowMat, this.shadowInst);

    // Anel fino da facção nos pés (ajuda leitura em multidão sem poluir)
    const ringGeo = new THREE.RingGeometry(0.42, 0.54, 16);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      toneMapped: false,
    });
    this.ringInst = new THREE.InstancedMesh(ringGeo, ringMat, MAX_CREATURES);
    this.ringInst.count = 0;
    this.ringInst.frustumCulled = false;
    this.ringInst.renderOrder = 2;
    this.ringInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < MAX_CREATURES; i++) this.ringInst.setColorAt(i, WHITE);
    this.group.add(this.ringInst);
    this.disposables.push(ringGeo, ringMat, this.ringInst);

    // Anel dourado de seleção
    const selGeo = new THREE.RingGeometry(0.58, 0.74, 16);
    selGeo.rotateX(-Math.PI / 2);
    const selMat = new THREE.MeshBasicMaterial({
      color: SELECT_GOLD,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      toneMapped: false,
    });
    this.selectInst = new THREE.InstancedMesh(selGeo, selMat, 8);
    this.selectInst.count = 0;
    this.selectInst.frustumCulled = false;
    this.selectInst.renderOrder = 3;
    this.group.add(this.selectInst);
    this.disposables.push(selGeo, selMat, this.selectInst);
  }

  public createVisual(agentId: number, species: SpeciesConfig): CreatureVisualProxy {
    return { agentId, speciesId: species.id, root: { position: new THREE.Vector3() } };
  }

  public beginFrame(): void {
    this.hitCount = 0;
    this.shadowCount = 0;
    this.ringCount = 0;
    this.selectCount = 0;
    for (const p of this.pools.values()) p.count = 0;
  }

  public pushCreature(pose: CreaturePoseInput): void {
    if (this.hitCount >= MAX_CREATURES) return;
    const arch = archetypeForSpecies(pose.species);
    const pool = this.pools.get(arch)!;
    if (pool.count >= MAX_CREATURES) return;

    const sx = Math.max(0.05, pose.scaleX) * BASE_ACTOR_SCALE;
    const sy = Math.max(0.05, pose.scaleY) * BASE_ACTOR_SCALE;
    const sz = Math.max(0.05, pose.scaleZ) * BASE_ACTOR_SCALE;

    // Matriz raiz do boneco (posição + inclinação + giro)
    this.tmpPos.set(pose.x, pose.y, pose.z);
    this.tmpEuler.set(pose.pitch * 0.75, pose.yaw, pose.roll * 0.85, 'YXZ');
    this.tmpQuat.setFromEuler(this.tmpEuler);
    this.tmpScale.set(sx, sy, sz);
    this.rootMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);

    this.tmpColor.copy(vividTeamColor(pose.species.color));
    const idx = pool.count++;

    // Corpo
    pool.body.setMatrixAt(idx, this.rootMat);
    pool.body.setColorAt(idx, this.tmpColor);

    // Pernas articuladas no pivô do quadril
    const [hx, hy, hz] = pool.rig.hipPivot;
    const legAngle = pose.stride * 0.65;
    this.placePart(pool.leftLeg, idx, -hx, hy, hz, legAngle, 0, 0);
    this.placePart(pool.rightLeg, idx, hx, hy, hz, -legAngle, 0, 0);

    // Braços articulados no pivô do ombro (golpe dramático de arma/ferramenta nos encontros!)
    const [shx, shy, shz] = pool.rig.shoulderPivot;
    const swingL = pose.armSwing * 0.45 - pose.armRaise * 0.72;
    const swingR = -pose.armSwing * 0.45 - pose.armRaise * 1.38;
    const strikeRoll = pose.mood === 'angry' ? Math.sin(pose.elapsed * 22 + pose.agentId) * 0.35 : 0;
    this.placePart(pool.leftArm, idx, -shx, shy, shz, swingL, 0, pose.armRaise * 0.18);
    this.placePart(pool.rightArm, idx, shx, shy, shz, swingR + strikeRoll, 0, -pose.armRaise * 0.22);

    // Hitbox invisível
    const hi = this.hitCount++;
    this.instanceToAgentId[hi] = pose.agentId;
    this.tmpPos.set(pose.x, pose.y, pose.z);
    this.tmpQuat.identity();
    this.tmpScale.set(sx, sy, sz);
    this.localMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
    this.bodyInst.setMatrixAt(hi, this.localMat);

    // Disco de sombra de contato (levemente deslocado do sol alto à esquerda)
    const airDrop = Math.max(0.45, 1 - Math.max(0, pose.y - pose.groundY) * 0.45);
    this.tmpPos.set(pose.x + 0.09, pose.groundY + 0.015, pose.z - 0.06);
    this.tmpScale.set(sx * 1.38 * airDrop, 1, sz * 1.18 * airDrop);
    this.localMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
    this.shadowInst.setMatrixAt(this.shadowCount++, this.localMat);

    // Anel fino da facção no chão
    this.tmpPos.set(pose.x, pose.groundY + 0.022, pose.z);
    this.tmpScale.set(sx * 1.12, 1, sz * 1.12);
    this.localMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
    this.ringInst.setMatrixAt(this.ringCount, this.localMat);
    this.ringInst.setColorAt(this.ringCount++, this.tmpColor);

    if (pose.selected && this.selectCount < 8) {
      const pulse = 1 + Math.sin(pose.elapsed * 6) * 0.08;
      this.tmpPos.set(pose.x, pose.groundY + 0.032, pose.z);
      this.tmpScale.set(sx * 1.2 * pulse, 1, sz * 1.2 * pulse);
      this.localMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.selectInst.setMatrixAt(this.selectCount++, this.localMat);
    }
  }

  private placePart(
    mesh: THREE.InstancedMesh,
    idx: number,
    px: number,
    py: number,
    pz: number,
    rx: number,
    ry: number,
    rz: number,
  ): void {
    this.tmpPos.set(px, py, pz);
    this.tmpEuler.set(rx, ry, rz, 'XYZ');
    this.tmpQuat.setFromEuler(this.tmpEuler);
    this.tmpScale.set(1, 1, 1);
    this.localMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
    this.partMat.multiplyMatrices(this.rootMat, this.localMat);
    mesh.setMatrixAt(idx, this.partMat);
    mesh.setColorAt(idx, this.tmpColor);
  }

  public endFrame(): void {
    this.bodyInst.count = this.hitCount;
    this.bodyInst.instanceMatrix.needsUpdate = true;

    for (const p of this.pools.values()) {
      p.body.count = p.count;
      p.leftLeg.count = p.count;
      p.rightLeg.count = p.count;
      p.leftArm.count = p.count;
      p.rightArm.count = p.count;
      if (p.count > 0) {
        p.body.instanceMatrix.needsUpdate = true;
        p.leftLeg.instanceMatrix.needsUpdate = true;
        p.rightLeg.instanceMatrix.needsUpdate = true;
        p.leftArm.instanceMatrix.needsUpdate = true;
        p.rightArm.instanceMatrix.needsUpdate = true;
        if (p.body.instanceColor) p.body.instanceColor.needsUpdate = true;
        if (p.leftLeg.instanceColor) p.leftLeg.instanceColor.needsUpdate = true;
        if (p.rightLeg.instanceColor) p.rightLeg.instanceColor.needsUpdate = true;
        if (p.leftArm.instanceColor) p.leftArm.instanceColor.needsUpdate = true;
        if (p.rightArm.instanceColor) p.rightArm.instanceColor.needsUpdate = true;
      }
    }

    this.shadowInst.count = this.shadowCount;
    this.shadowInst.instanceMatrix.needsUpdate = true;

    this.ringInst.count = this.ringCount;
    this.ringInst.instanceMatrix.needsUpdate = true;
    if (this.ringInst.instanceColor) this.ringInst.instanceColor.needsUpdate = true;

    this.selectInst.count = this.selectCount;
    this.selectInst.instanceMatrix.needsUpdate = true;
  }

  /** Coroa 3D low-poly flutuante sobre o governante eleito / líder da ilha. */
  public createLeaderMarker(): THREE.Group {
    const g = new THREE.Group();
    const b = new LowPolyBuilder();
    const gold: [number, number, number] = [0.99, 0.80, 0.24];
    const ruby: [number, number, number] = [0.95, 0.22, 0.28];
    b.prism(0, 0, 0, 0.28, 0.28, 0.34, 0.34, 0.16, gold, { sides: 6 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b.prism(Math.cos(a) * 0.24, 0.15, Math.sin(a) * 0.24, 0.08, 0.08, 0.015, 0.015, 0.22, gold, { sides: 4 });
    }
    b.box(0, 0.06, 0.29, 0.10, 0.10, 0.05, ruby, { unlit: 1 });
    const geo = b.toGeometry();
    const mat = createArenaMaterial({ isActor: true, bosqueTone: 0 });
    const mesh = new THREE.Mesh(geo, mat);
    g.add(mesh);
    this.disposables.push(geo, mat);
    return g;
  }

  /** Anéis de convicção no chão para o cenário Debate. */
  public createConvictionRings(max: number): THREE.InstancedMesh {
    const geo = new THREE.RingGeometry(0.48, 0.62, 16);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      toneMapped: false,
    });
    const inst = new THREE.InstancedMesh(geo, mat, max);
    inst.count = 0;
    inst.visible = false;
    inst.frustumCulled = false;
    inst.renderOrder = 2;
    this.disposables.push(geo, mat, inst);
    return inst;
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
