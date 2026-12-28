/**
 * Renderizador HD-2.5D de personagens ilustrados para a Ilha (Cooperação, Economia,
 * Domínio, Política e Debate). Substitui bonecos geométricos por arte pintada à mão
 * com sombra suave, anel de facção no chão, espelhamento de direção e animação elástica.
 */
import * as THREE from 'three';
import type { AccessoryKind, SpeciesConfig } from '../engine/types';
import type { TextureBundle } from './textures';
import {
  SPRITE_URLS,
  createBaseQuadGeo,
  createBillboardMaterial,
  loadArtTexture,
  setBillboardInstance,
  type SpriteKey,
} from './spriteAtlas';

export const MAX_CREATURES = 640;

export type CreatureMood = 'calm' | 'happy' | 'angry' | 'hurt';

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

export interface CreatureVisualProxy {
  root: { position: THREE.Vector3 };
  speciesId: string;
  agentId: number;
}

function agentHash(id: number, salt: number): number {
  let n = Math.imul(id ^ salt, 0x9e3779b9);
  n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

const CHAR_KEYS: SpriteKey[] = [
  'charCoop',
  'charRaider',
  'charTft',
  'charAnalyst',
  'charLeader',
  'charAi',
  'citFarmer',
  'citArtisan',
  'citSoldier',
];

function spriteKeyFor(acc: AccessoryKind, agentId: number): SpriteKey {
  switch (acc) {
    case 'horns':
      return agentHash(agentId, 7) < 0.78 ? 'charRaider' : 'citSoldier';
    case 'brows':
      return 'charTft';
    case 'glasses':
    case 'halo':
    case 'antenna':
      return 'charAnalyst';
    case 'crown':
      return 'charLeader';
    case 'neural-ring':
      return 'charAi';
    default: {
      const r = agentHash(agentId, 13);
      if (r < 0.68) return 'charCoop';
      if (r < 0.85) return 'citFarmer';
      return 'citArtisan';
    }
  }
}

export class CreatureFactory {
  public readonly group = new THREE.Group();
  /** Hitbox leve instanciado usado pelo raycaster do World3DController para clique em agentes. */
  public readonly bodyInst: THREE.InstancedMesh;

  private readonly shadowInst: THREE.InstancedMesh;
  private readonly ringInst: THREE.InstancedMesh;
  private readonly spriteMeshes = new Map<SpriteKey, THREE.InstancedMesh>();
  private readonly spriteCounts = new Map<SpriteKey, number>();
  private readonly selectionMesh: THREE.Mesh;

  private readonly disposables: Array<{ dispose: () => void }> = [];
  private readonly leaderBandGeo: THREE.CylinderGeometry;
  private readonly leaderSpikeGeo: THREE.ConeGeometry;
  private readonly leaderGemGeo: THREE.OctahedronGeometry;
  private readonly leaderGlowGeo: THREE.TorusGeometry;
  private readonly convictionGeo: THREE.RingGeometry;
  private readonly goldMat: THREE.MeshStandardMaterial;
  private readonly leaderGemMat: THREE.MeshStandardMaterial;
  private readonly leaderGlowMat: THREE.MeshBasicMaterial;
  private readonly convictionMat: THREE.MeshBasicMaterial;

  public readonly instanceToAgentId = new Int32Array(MAX_CREATURES);

  private readonly mTmp = new THREE.Matrix4();
  private readonly vPos = new THREE.Vector3();
  private readonly vScale = new THREE.Vector3();
  private readonly qRoot = new THREE.Quaternion();
  private readonly cRing = new THREE.Color();
  private readonly cTint = new THREE.Color();
  private readonly cWhite = new THREE.Color('#ffffff');
  private readonly cAngryTint = new THREE.Color('#ffcfbe');
  private readonly cHurtTint = new THREE.Color('#c8d4e6');

  private nBody = 0;

  constructor(textures: TextureBundle) {
    // Sombra suave de contato no chão
    const shadowGeo = new THREE.PlaneGeometry(1.1, 0.9);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      depthWrite: false,
      opacity: 0.86,
    });
    this.shadowInst = this.makeInst(shadowGeo, shadowMat, MAX_CREATURES);
    this.shadowInst.renderOrder = 1;

    // Anel nítido com a cor da espécie nos pés (leitura imediata de cada grupo)
    const ringGeo = new THREE.RingGeometry(0.28, 0.4, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ringInst = this.makeInst(ringGeo, ringMat, MAX_CREATURES);
    this.ringInst.renderOrder = 2;

    // Hitbox transparente invisível para clique/raycast em qualquer ângulo
    const hitGeo = new THREE.CylinderGeometry(0.36, 0.36, 1.35, 8);
    hitGeo.translate(0, 0.68, 0);
    const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.0, depthWrite: false });
    this.bodyInst = this.makeInst(hitGeo, hitMat, MAX_CREATURES);

    // Sprites HD-2.5D pintados à mão
    for (const key of CHAR_KEYS) {
      const tex = loadArtTexture(SPRITE_URLS[key]);
      const geo = createBaseQuadGeo();
      const mat = createBillboardMaterial(tex, { alphaTest: 0.36, brightness: 1.07 });
      const inst = this.makeInst(geo, mat, MAX_CREATURES);
      this.spriteMeshes.set(key, inst);
      this.disposables.push(tex, geo, mat);
    }

    const selectionGeo = new THREE.RingGeometry(0.42, 0.54, 32);
    selectionGeo.rotateX(-Math.PI / 2);
    const selectionMat = new THREE.MeshBasicMaterial({
      color: 0xf4c553,
      transparent: true,
      opacity: 0.96,
      side: THREE.DoubleSide,
    });
    this.selectionMesh = new THREE.Mesh(selectionGeo, selectionMat);
    this.selectionMesh.visible = false;
    this.group.add(this.selectionMesh);

    this.goldMat = new THREE.MeshStandardMaterial({
      color: 0xe6be62,
      emissive: 0x6b4e18,
      emissiveIntensity: 0.22,
      roughness: 0.3,
      metalness: 0.82,
    });
    this.leaderBandGeo = new THREE.CylinderGeometry(0.17, 0.15, 0.1, 16, 1, true);
    this.leaderSpikeGeo = new THREE.ConeGeometry(0.036, 0.11, 4);
    this.leaderGemGeo = new THREE.OctahedronGeometry(0.03, 0);
    this.leaderGlowGeo = new THREE.TorusGeometry(0.28, 0.015, 8, 32);
    this.leaderGlowGeo.rotateX(Math.PI / 2);
    this.convictionGeo = new THREE.RingGeometry(0.42, 0.5, 28);
    this.convictionGeo.rotateX(-Math.PI / 2);

    this.leaderGemMat = new THREE.MeshStandardMaterial({
      color: 0x2dd4bf,
      emissive: 0x0d9488,
      emissiveIntensity: 0.48,
      roughness: 0.2,
      metalness: 0.5,
    });
    this.leaderGlowMat = new THREE.MeshBasicMaterial({
      color: 0xfde68a,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.convictionMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.disposables.push(
      shadowGeo, shadowMat, ringGeo, ringMat, hitGeo, hitMat, selectionGeo, selectionMat,
      this.goldMat, this.leaderBandGeo, this.leaderSpikeGeo, this.leaderGemGeo, this.leaderGlowGeo,
      this.convictionGeo, this.leaderGemMat, this.leaderGlowMat, this.convictionMat,
    );
  }

  private makeInst(geo: THREE.BufferGeometry, mat: THREE.Material, capacity: number): THREE.InstancedMesh {
    const inst = new THREE.InstancedMesh(geo, mat, capacity);
    inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    inst.count = 0;
    inst.castShadow = false;
    inst.receiveShadow = false;
    inst.frustumCulled = false;
    for (let i = 0; i < capacity; i++) inst.setColorAt(i, this.cWhite);
    this.group.add(inst);
    this.disposables.push(inst);
    return inst;
  }

  public beginFrame(): void {
    this.nBody = 0;
    this.spriteCounts.clear();
    this.selectionMesh.visible = false;
  }

  public pushCreature(p: CreaturePoseInput): void {
    const i = this.nBody;
    if (i >= MAX_CREATURES) return;
    if (p.scaleY < 0.015) return;

    this.instanceToAgentId[i] = p.agentId;
    this.nBody++;

    const hVar = 0.93 + agentHash(p.agentId, 11) * 0.14;
    const hopHeight = Math.max(0, p.y - p.groundY);
    const shadowScale = Math.max(0.25, (p.scaleX * 0.95) / (1 + hopHeight * 0.75));

    // Sombra de contato
    this.vPos.set(p.x, p.groundY + 0.022, p.z);
    this.qRoot.identity();
    this.vScale.set(shadowScale, 1, shadowScale);
    this.mTmp.compose(this.vPos, this.qRoot, this.vScale);
    this.shadowInst.setMatrixAt(i, this.mTmp);

    // Anel de facção no chão
    this.vPos.set(p.x, p.groundY + 0.028, p.z);
    this.vScale.set(p.scaleX, 1, p.scaleZ);
    this.mTmp.compose(this.vPos, this.qRoot, this.vScale);
    this.ringInst.setMatrixAt(i, this.mTmp);
    this.cRing.set(p.species.color);
    this.ringInst.setColorAt(i, this.cRing);

    // Hitbox invisível para clique
    this.vPos.set(p.x, p.y, p.z);
    this.vScale.set(p.scaleX, p.scaleY * hVar, p.scaleZ);
    this.mTmp.compose(this.vPos, this.qRoot, this.vScale);
    this.bodyInst.setMatrixAt(i, this.mTmp);

    if (p.selected) {
      this.selectionMesh.visible = true;
      this.selectionMesh.position.set(p.x, p.groundY + 0.04, p.z);
      this.selectionMesh.scale.setScalar(p.scaleX);
    }

    // Sprite HD ilustrado orientado pela direção (flipX) e inclinação animada (tilt)
    const key = spriteKeyFor(p.species.accessory, p.agentId);
    const mesh = this.spriteMeshes.get(key)!;
    const idx = this.spriteCounts.get(key) ?? 0;
    if (idx >= MAX_CREATURES) return;

    const flipX = Math.sin(p.yaw) < 0;
    const facingDir = flipX ? -1 : 1;
    const walkTilt = p.stride * 0.075;
    const actionTilt = p.pitch * 0.35 * facingDir + p.roll * 0.35;
    const tilt = THREE.MathUtils.clamp(walkTilt + actionTilt, -0.35, 0.35);

    const baseSize = 1.48 * hVar;
    const w = baseSize * p.scaleX;
    const h = baseSize * p.scaleY;

    setBillboardInstance(mesh, idx, p.x, p.y - 0.03, p.z, w, h, flipX, tilt);

    // Tingimento bem sutil para harmonizar com a cor da espécie e estado emocional
    this.cTint.copy(this.cWhite).lerp(this.cRing, 0.16);
    if (p.mood === 'angry') this.cTint.lerp(this.cAngryTint, 0.25);
    else if (p.mood === 'hurt') this.cTint.lerp(this.cHurtTint, 0.28);
    mesh.setColorAt(idx, this.cTint);
    this.spriteCounts.set(key, idx + 1);
  }

  public endFrame(): void {
    const commit = (inst: THREE.InstancedMesh, count: number, hasColor = false) => {
      inst.count = count;
      inst.visible = count > 0;
      if (count > 0) {
        inst.instanceMatrix.needsUpdate = true;
        if (hasColor && inst.instanceColor) inst.instanceColor.needsUpdate = true;
      }
    };

    commit(this.shadowInst, this.nBody);
    commit(this.ringInst, this.nBody, true);
    commit(this.bodyInst, this.nBody);
    for (const [key, mesh] of this.spriteMeshes) {
      commit(mesh, this.spriteCounts.get(key) ?? 0, true);
    }
  }

  public createLeaderMarker(): THREE.Group {
    const group = new THREE.Group();
    const crown = new THREE.Group();
    const band = new THREE.Mesh(this.leaderBandGeo, this.goldMat);
    crown.add(band);
    for (let i = 0; i < 4; i++) {
      const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const spike = new THREE.Mesh(this.leaderSpikeGeo, this.goldMat);
      spike.position.set(Math.cos(ang) * 0.155, 0.095, Math.sin(ang) * 0.155);
      crown.add(spike);
      const gem = new THREE.Mesh(this.leaderGemGeo, this.leaderGemMat);
      gem.position.set(Math.cos(ang + Math.PI / 4) * 0.16, 0.0, Math.sin(ang + Math.PI / 4) * 0.16);
      crown.add(gem);
    }
    group.add(crown);
    const glow = new THREE.Mesh(this.leaderGlowGeo, this.leaderGlowMat);
    glow.position.y = -0.04;
    glow.name = 'leader-glow';
    group.add(glow);
    return group;
  }

  public createConvictionRings(capacity: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(this.convictionGeo, this.convictionMat, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.setColorAt(0, new THREE.Color(0xffffff));
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    return mesh;
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
