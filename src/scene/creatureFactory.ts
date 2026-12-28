import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { AccessoryKind, SpeciesConfig } from '../engine/types';
import type { TextureBundle } from './textures';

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
  /** Inclinação do corpo (pulo, ataque, recuo, queda). */
  pitch: number;
  roll: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  /** Ciclo de passada dos pés (-1..1). */
  stride: number;
  /** Elevação dos braços (-0.4 caído, 0 neutro, +1.2 comemorando/atacando). */
  armRaise: number;
  /** Abertura/balanço dos braços para frente. */
  armSwing: number;
  mood: CreatureMood;
  /** 0 = aberto, 1 = piscando. */
  blink: number;
  elapsed: number;
  selected: boolean;
}

/** Compatibilidade leve para leitores de posição (ex.: câmera em scripts externos). */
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

/** Túnica esculpida de personagem de diorama (torso definido + barra de túnica + cintura). */
function buildTunicTorsoGeo(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.08),
    new THREE.Vector2(0.21, 0.09),
    new THREE.Vector2(0.23, 0.22),
    new THREE.Vector2(0.19, 0.42),
    new THREE.Vector2(0.235, 0.6),
    new THREE.Vector2(0.22, 0.72),
    new THREE.Vector2(0.13, 0.78),
    new THREE.Vector2(0.0, 0.79),
  ];
  const geo = new THREE.LatheGeometry(pts, 16);
  geo.scale(1.06, 1.0, 0.86);
  geo.computeVertexNormals();
  return geo;
}

/** Cabeça esculpida em tom natural separado da vestimenta (dá expressão e leitura humana imediata). */
function buildHeadGeo(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.78),
    new THREE.Vector2(0.085, 0.79),
    new THREE.Vector2(0.125, 0.84),
    new THREE.Vector2(0.175, 0.94),
    new THREE.Vector2(0.168, 1.05),
    new THREE.Vector2(0.115, 1.12),
    new THREE.Vector2(0.0, 1.145),
  ];
  const geo = new THREE.LatheGeometry(pts, 16);
  geo.scale(1.02, 1.0, 0.95);
  geo.computeVertexNormals();
  return geo;
}

/** Manto curto nos ombros + cinto (cria variação de silhueta e profundidade de cor). */
function buildMantleGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const belt = new THREE.CylinderGeometry(0.205, 0.21, 0.065, 14).toNonIndexed();
  belt.scale(1.06, 1.0, 0.87);
  belt.translate(0, 0.41, 0);
  parts.push(belt);

  const cape = new THREE.CylinderGeometry(0.14, 0.26, 0.24, 12, 1, false, Math.PI * 0.65, Math.PI * 1.7).toNonIndexed();
  cape.scale(1.05, 1.0, 0.92);
  cape.translate(0, 0.65, -0.02);
  parts.push(cape);

  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/** Olho individual (dois por personagem, piscam com `p.blink` e inclinam no humor). */
function buildEyeGeo(): THREE.BufferGeometry {
  const eye = new THREE.SphereGeometry(0.026, 8, 6);
  eye.scale(0.9, 1.15, 0.65);
  eye.computeVertexNormals();
  return eye;
}

/** Colarinho / gola de viajante para o arquétipo padrão. */
function buildChevronCollarGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const cap = new THREE.SphereGeometry(0.186, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.56).toNonIndexed();
  cap.scale(1.03, 1.0, 0.98);
  cap.translate(0, 0.985, -0.014);
  parts.push(cap);
  const ring = new THREE.TorusGeometry(0.135, 0.02, 6, 16).toNonIndexed();
  ring.rotateX(Math.PI / 2);
  ring.translate(0, 0.785, 0);
  parts.push(ring);
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/** Elmo com cristas angulares para facções agressivas. */
function buildAngularCrestGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const helm = new THREE.SphereGeometry(0.19, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.56).toNonIndexed();
  helm.scale(1.03, 1.0, 0.98);
  helm.translate(0, 0.985, -0.008);
  parts.push(helm);
  for (const side of [-1, 1]) {
    const fin = new THREE.ConeGeometry(0.044, 0.22, 4).toNonIndexed();
    fin.rotateZ(-side * 0.44);
    fin.rotateX(-0.12);
    fin.translate(side * 0.145, 1.14, -0.01);
    parts.push(fin);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/** Sobrancelhas expressivas (olho por olho / agressivo). */
function buildBrowVisorGeo(angled: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const bar = new THREE.BoxGeometry(0.095, 0.024, 0.036).toNonIndexed();
    bar.rotateZ(angled ? -side * 0.34 : 0);
    bar.translate(side * 0.062, angled ? 1.015 : 1.022, 0.158);
    parts.push(bar);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/** Óculos estilizados (arquétipo analítico/pavlov). */
function buildTechVisorGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const rim = new THREE.TorusGeometry(0.048, 0.011, 6, 14).toNonIndexed();
    rim.translate(side * 0.062, 0.968, 0.165);
    parts.push(rim);
  }
  const bridge = new THREE.BoxGeometry(0.05, 0.014, 0.018).toNonIndexed();
  bridge.translate(0, 0.972, 0.168);
  parts.push(bridge);
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/** Coroa de latão escovado. */
function buildCrownGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const band = new THREE.CylinderGeometry(0.15, 0.14, 0.082, 10).toNonIndexed();
  band.translate(0, 1.12, 0);
  parts.push(band);
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const spire = new THREE.ConeGeometry(0.036, 0.095, 4).toNonIndexed();
    spire.translate(Math.cos(ang) * 0.135, 1.195, Math.sin(ang) * 0.135);
    parts.push(spire);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/** Anel orbital luminoso para agentes de IA. */
function buildNeuralRingGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const r1 = new THREE.TorusGeometry(0.29, 0.016, 8, 28).toNonIndexed();
  r1.rotateX(Math.PI / 2.6);
  parts.push(r1);
  const r2 = new THREE.TorusGeometry(0.22, 0.014, 8, 24).toNonIndexed();
  r2.rotateX(-Math.PI / 2.4);
  r2.rotateY(Math.PI / 4);
  parts.push(r2);
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/** Sensor vertical (antena). */
function buildAntennaGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const stem = new THREE.CylinderGeometry(0.012, 0.02, 0.24, 6).toNonIndexed();
  stem.translate(0, 1.22, 0);
  parts.push(stem);
  const node = new THREE.OctahedronGeometry(0.048, 0).toNonIndexed();
  node.translate(0, 1.35, 0);
  parts.push(node);
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

const SKIN_PALETTE = [
  new THREE.Color('#f0cfb2'),
  new THREE.Color('#e2b895'),
  new THREE.Color('#ca956e'),
  new THREE.Color('#9f6c4c'),
  new THREE.Color('#f5ddc6'),
];

/**
 * Renderizador instanciado de miniaturas expressivas de diorama (até 640 personagens com variação
 * individual de porte, pele, vestimenta e expressão, em ~12 draw calls e zero alocação por frame).
 */
export class CreatureFactory {
  public readonly group = new THREE.Group();
  public readonly bodyInst: THREE.InstancedMesh;

  private readonly shadowInst: THREE.InstancedMesh;
  private readonly headInst: THREE.InstancedMesh;
  private readonly mantleInst: THREE.InstancedMesh;
  private readonly footInst: THREE.InstancedMesh;
  private readonly handInst: THREE.InstancedMesh;
  private readonly eyeInst: THREE.InstancedMesh;

  private readonly collarInst: THREE.InstancedMesh;
  private readonly hornsInst: THREE.InstancedMesh;
  private readonly angryBrowsInst: THREE.InstancedMesh;
  private readonly straightBrowsInst: THREE.InstancedMesh;
  private readonly haloInst: THREE.InstancedMesh;
  private readonly antennaInst: THREE.InstancedMesh;
  private readonly glassesInst: THREE.InstancedMesh;
  private readonly neuralInst: THREE.InstancedMesh;
  private readonly crownInst: THREE.InstancedMesh;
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

  private readonly mRoot = new THREE.Matrix4();
  private readonly mBody = new THREE.Matrix4();
  private readonly mSub = new THREE.Matrix4();
  private readonly mTmp = new THREE.Matrix4();
  private readonly vPos = new THREE.Vector3();
  private readonly vScale = new THREE.Vector3();
  private readonly qRoot = new THREE.Quaternion();
  private readonly qSub = new THREE.Quaternion();
  private readonly eTmp = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly cBody = new THREE.Color();
  private readonly cMantle = new THREE.Color();
  private readonly cFoot = new THREE.Color();
  private readonly cEye = new THREE.Color();
  private readonly cDarkTint = new THREE.Color('#1e2430');
  private readonly cWarmTint = new THREE.Color('#f4ead8');
  private readonly cEyeCalm = new THREE.Color('#1b222e');
  private readonly cEyeAngry = new THREE.Color('#7f1d1d');
  private readonly cEyeHappy = new THREE.Color('#0f5132');

  private nBody = 0;
  private nFoot = 0;
  private nHand = 0;
  private nEye = 0;
  private nCollar = 0;
  private nHorns = 0;
  private nAngryBrows = 0;
  private nStraightBrows = 0;
  private nHalo = 0;
  private nAntenna = 0;
  private nGlasses = 0;
  private nNeural = 0;
  private nCrown = 0;

  constructor(textures: TextureBundle) {
    const shadowGeo = new THREE.PlaneGeometry(0.95, 0.95);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      depthWrite: false,
      opacity: 0.88,
    });
    this.shadowInst = this.makeInst(shadowGeo, shadowMat, MAX_CREATURES, false, false);
    this.shadowInst.renderOrder = 1;

    const bodyGeo = buildTunicTorsoGeo();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      normalMap: textures.clayNormal,
      normalScale: new THREE.Vector2(0.16, 0.16),
      roughnessMap: textures.clayRoughness,
      roughness: 0.74,
      metalness: 0.04,
    });
    this.bodyInst = this.makeInst(bodyGeo, bodyMat, MAX_CREATURES, true, true);

    const headGeo = buildHeadGeo();
    const headMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.68,
      metalness: 0.02,
    });
    this.headInst = this.makeInst(headGeo, headMat, MAX_CREATURES, true, true);

    const mantleGeo = buildMantleGeo();
    const mantleMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.82,
      metalness: 0.04,
    });
    this.mantleInst = this.makeInst(mantleGeo, mantleMat, MAX_CREATURES, false, false);

    const footGeo = new THREE.CylinderGeometry(0.068, 0.078, 0.1, 8);
    const footMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.1 });
    this.footInst = this.makeInst(footGeo, footMat, MAX_CREATURES * 2, false, false);

    const handGeo = new THREE.CapsuleGeometry(0.052, 0.24, 4, 7);
    handGeo.translate(0, -0.12, 0);
    const handMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.04 });
    this.handInst = this.makeInst(handGeo, handMat, MAX_CREATURES * 2, false, false);

    const eyeGeo = buildEyeGeo();
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2, metalness: 0.15 });
    this.eyeInst = this.makeInst(eyeGeo, eyeMat, MAX_CREATURES * 2, false, false);

    const warmClothMat = new THREE.MeshStandardMaterial({ color: 0x4b4239, roughness: 0.78, metalness: 0.06 });
    const onyxMat = new THREE.MeshStandardMaterial({ color: 0x262d38, roughness: 0.4, metalness: 0.48 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xd9b562, roughness: 0.34, metalness: 0.72 });
    this.goldMat = new THREE.MeshStandardMaterial({
      color: 0xe0bc68,
      emissive: 0x6b4e18,
      emissiveIntensity: 0.18,
      roughness: 0.3,
      metalness: 0.82,
    });
    const neuralMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.6,
      roughness: 0.22,
      metalness: 0.7,
    });

    const collarGeo = buildChevronCollarGeo();
    this.collarInst = this.makeInst(collarGeo, warmClothMat, MAX_CREATURES, false, false);

    const hornsGeo = buildAngularCrestGeo();
    this.hornsInst = this.makeInst(hornsGeo, onyxMat, MAX_CREATURES, true, false);

    const angryBrowsGeo = buildBrowVisorGeo(true);
    this.angryBrowsInst = this.makeInst(angryBrowsGeo, onyxMat, MAX_CREATURES, false, false);

    const straightBrowsGeo = buildBrowVisorGeo(false);
    this.straightBrowsInst = this.makeInst(straightBrowsGeo, onyxMat, MAX_CREATURES, false, false);

    const haloGeo = new THREE.TorusGeometry(0.28, 0.018, 8, 28);
    haloGeo.rotateX(Math.PI / 2.25);
    haloGeo.rotateZ(0.22);
    this.haloInst = this.makeInst(haloGeo, brassMat, MAX_CREATURES, false, false);

    const antennaGeo = buildAntennaGeo();
    this.antennaInst = this.makeInst(antennaGeo, neuralMat, MAX_CREATURES, false, false);

    const glassesGeo = buildTechVisorGeo();
    this.glassesInst = this.makeInst(glassesGeo, brassMat, MAX_CREATURES, false, false);

    const neuralGeo = buildNeuralRingGeo();
    this.neuralInst = this.makeInst(neuralGeo, neuralMat, MAX_CREATURES, false, false);

    const crownGeo = buildCrownGeo();
    this.crownInst = this.makeInst(crownGeo, this.goldMat, MAX_CREATURES, true, false);

    const selectionGeo = new THREE.RingGeometry(0.36, 0.45, 32);
    selectionGeo.rotateX(-Math.PI / 2);
    const selectionMat = new THREE.MeshBasicMaterial({
      color: 0xf4c553,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
    });
    this.selectionMesh = new THREE.Mesh(selectionGeo, selectionMat);
    this.selectionMesh.visible = false;
    this.group.add(this.selectionMesh);

    this.leaderBandGeo = new THREE.CylinderGeometry(0.17, 0.15, 0.1, 16, 1, true);
    this.leaderSpikeGeo = new THREE.ConeGeometry(0.036, 0.11, 4);
    this.leaderGemGeo = new THREE.OctahedronGeometry(0.03, 0);
    this.leaderGlowGeo = new THREE.TorusGeometry(0.28, 0.015, 8, 32);
    this.leaderGlowGeo.rotateX(Math.PI / 2);
    this.convictionGeo = new THREE.RingGeometry(0.36, 0.43, 28);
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
      shadowGeo, shadowMat, bodyGeo, bodyMat, headGeo, headMat, mantleGeo, mantleMat, footGeo, footMat, handGeo, handMat,
      eyeGeo, eyeMat, collarGeo, warmClothMat, brassMat, hornsGeo, onyxMat, angryBrowsGeo, straightBrowsGeo,
      haloGeo, this.goldMat, antennaGeo, neuralMat, glassesGeo, neuralGeo, crownGeo, selectionGeo, selectionMat,
      this.leaderBandGeo, this.leaderSpikeGeo, this.leaderGemGeo, this.leaderGlowGeo, this.convictionGeo,
      this.leaderGemMat, this.leaderGlowMat, this.convictionMat,
    );
  }

  private makeInst(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    capacity: number,
    castShadow: boolean,
    receiveShadow: boolean,
  ): THREE.InstancedMesh {
    const inst = new THREE.InstancedMesh(geo, mat, capacity);
    inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    inst.count = 0;
    inst.castShadow = castShadow;
    inst.receiveShadow = receiveShadow;
    inst.frustumCulled = false;
    this.group.add(inst);
    this.disposables.push(inst);
    return inst;
  }

  public beginFrame(): void {
    this.nBody = 0;
    this.nFoot = 0;
    this.nHand = 0;
    this.nEye = 0;
    this.nCollar = 0;
    this.nHorns = 0;
    this.nAngryBrows = 0;
    this.nStraightBrows = 0;
    this.nHalo = 0;
    this.nAntenna = 0;
    this.nGlasses = 0;
    this.nNeural = 0;
    this.nCrown = 0;
    this.selectionMesh.visible = false;
  }

  public pushCreature(p: CreaturePoseInput): void {
    const i = this.nBody;
    if (i >= MAX_CREATURES) return;
    if (p.scaleY < 0.015) return;

    this.instanceToAgentId[i] = p.agentId;
    this.nBody++;

    // Variação individual de altura, largura, pele e nuance de tecido (cada indivíduo é único!)
    const hVar = 0.93 + agentHash(p.agentId, 11) * 0.15;
    const wVar = 0.94 + agentHash(p.agentId, 23) * 0.13;
    const shadeVar = 0.92 + agentHash(p.agentId, 37) * 0.16;
    const skin = SKIN_PALETTE[Math.floor(agentHash(p.agentId, 53) * SKIN_PALETTE.length)];

    this.cBody.set(p.species.color).multiplyScalar(shadeVar);
    this.cMantle.copy(this.cBody).lerp(agentHash(p.agentId, 71) > 0.5 ? this.cWarmTint : this.cDarkTint, 0.34);
    this.cFoot.copy(this.cBody).lerp(this.cDarkTint, 0.48);

    const hopHeight = Math.max(0, p.y - p.groundY);
    const shadowScale = Math.max(0.25, (p.scaleX * wVar * 0.9) / (1 + hopHeight * 0.85));
    this.vPos.set(p.x, p.groundY + 0.024, p.z);
    this.qRoot.identity();
    this.vScale.set(shadowScale, 1, shadowScale);
    this.mTmp.compose(this.vPos, this.qRoot, this.vScale);
    this.shadowInst.setMatrixAt(i, this.mTmp);

    if (p.selected) {
      this.selectionMesh.visible = true;
      this.selectionMesh.position.set(p.x, p.groundY + 0.04, p.z);
      this.selectionMesh.scale.setScalar(p.scaleX);
    }

    this.eTmp.set(0, p.yaw, 0, 'YXZ');
    this.qRoot.setFromEuler(this.eTmp);
    this.vPos.set(p.x, p.y, p.z);
    this.vScale.set(p.scaleX * wVar, p.scaleY * hVar, p.scaleZ * wVar);
    this.mRoot.compose(this.vPos, this.qRoot, this.vScale);

    this.eTmp.set(p.pitch * 0.65, 0, p.roll * 0.65, 'YXZ');
    this.qSub.setFromEuler(this.eTmp);
    this.vPos.set(0, 0, 0);
    this.vScale.set(1, 1, 1);
    this.mSub.compose(this.vPos, this.qSub, this.vScale);
    this.mBody.multiplyMatrices(this.mRoot, this.mSub);

    this.bodyInst.setMatrixAt(i, this.mBody);
    this.bodyInst.setColorAt(i, this.cBody);
    this.headInst.setMatrixAt(i, this.mBody);
    this.headInst.setColorAt(i, skin);
    this.mantleInst.setMatrixAt(i, this.mBody);
    this.mantleInst.setColorAt(i, this.cMantle);

    // Pés articulados
    for (let s = -1; s <= 1; s += 2) {
      const fIdx = this.nFoot++;
      const stepPhase = s === -1 ? p.stride : -p.stride;
      const fy = 0.05 + Math.max(0, stepPhase) * 0.048;
      const fz = stepPhase * 0.08;
      this.vPos.set(s * 0.09, fy, fz);
      this.qSub.identity();
      this.vScale.set(1, 1, 1);
      this.mSub.compose(this.vPos, this.qSub, this.vScale);
      this.mTmp.multiplyMatrices(this.mRoot, this.mSub);
      this.footInst.setMatrixAt(fIdx, this.mTmp);
      this.footInst.setColorAt(fIdx, this.cFoot);
    }

    // Braços articulados expressivos
    for (let s = -1; s <= 1; s += 2) {
      const hIdx = this.nHand++;
      const swing = (s === -1 ? p.armSwing : -p.armSwing) * 0.46;
      const raise = THREE.MathUtils.clamp(p.armRaise * 0.72, -0.35, 1.05);
      this.vPos.set(s * 0.245, 0.69 + Math.max(0, raise) * 0.035, 0.015);
      this.eTmp.set(-0.12 - raise * 0.8 + swing, 0, s * (0.14 + raise * 0.3), 'YXZ');
      this.qSub.setFromEuler(this.eTmp);
      this.vScale.set(1, 1, 1);
      this.mSub.compose(this.vPos, this.qSub, this.vScale);
      this.mTmp.multiplyMatrices(this.mBody, this.mSub);
      this.handInst.setMatrixAt(hIdx, this.mTmp);
      this.handInst.setColorAt(hIdx, this.cBody);
    }

    // Olhos expressivos com piscada real
    const acc: AccessoryKind = p.species.accessory;
    const isAngryMood = p.mood === 'angry' || acc === 'horns';
    const eyeScaleY = Math.max(0.14, 1 - p.blink * 0.86) * (p.mood === 'happy' ? 0.78 : 1);
    if (isAngryMood) this.cEye.copy(this.cEyeAngry);
    else if (p.mood === 'happy') this.cEye.copy(this.cEyeHappy);
    else this.cEye.copy(this.cEyeCalm);

    for (let s = -1; s <= 1; s += 2) {
      const eIdx = this.nEye++;
      this.vPos.set(s * 0.058, 0.968, 0.155);
      this.qSub.identity();
      this.vScale.set(1, eyeScaleY, 1);
      this.mSub.compose(this.vPos, this.qSub, this.vScale);
      this.mTmp.multiplyMatrices(this.mBody, this.mSub);
      this.eyeInst.setMatrixAt(eIdx, this.mTmp);
      this.eyeInst.setColorAt(eIdx, this.cEye);
    }

    // Acessórios de arquétipo
    switch (acc) {
      case 'none':
        this.collarInst.setMatrixAt(this.nCollar++, this.mBody);
        break;
      case 'horns':
        this.hornsInst.setMatrixAt(this.nHorns++, this.mBody);
        this.angryBrowsInst.setMatrixAt(this.nAngryBrows++, this.mBody);
        break;
      case 'brows':
        this.straightBrowsInst.setMatrixAt(this.nStraightBrows++, this.mBody);
        break;
      case 'halo': {
        this.vPos.set(0, 0.82 + Math.sin(p.elapsed * 2.2 + p.agentId) * 0.02, 0);
        this.eTmp.set(0, p.elapsed * 0.75, 0, 'YXZ');
        this.qSub.setFromEuler(this.eTmp);
        this.vScale.set(1, 1, 1);
        this.mSub.compose(this.vPos, this.qSub, this.vScale);
        this.mTmp.multiplyMatrices(this.mBody, this.mSub);
        this.haloInst.setMatrixAt(this.nHalo++, this.mTmp);
        break;
      }
      case 'antenna':
        this.antennaInst.setMatrixAt(this.nAntenna++, this.mBody);
        break;
      case 'glasses':
        this.glassesInst.setMatrixAt(this.nGlasses++, this.mBody);
        break;
      case 'neural-ring': {
        this.vPos.set(0, 1.18 + Math.sin(p.elapsed * 2.4 + p.agentId) * 0.025, 0);
        this.eTmp.set(0, p.elapsed * 1.05, 0, 'YXZ');
        this.qSub.setFromEuler(this.eTmp);
        this.vScale.set(1, 1, 1);
        this.mSub.compose(this.vPos, this.qSub, this.vScale);
        this.mTmp.multiplyMatrices(this.mBody, this.mSub);
        this.neuralInst.setMatrixAt(this.nNeural++, this.mTmp);
        break;
      }
      case 'crown':
        this.crownInst.setMatrixAt(this.nCrown++, this.mBody);
        break;
    }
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
    commit(this.bodyInst, this.nBody, true);
    commit(this.headInst, this.nBody, true);
    commit(this.mantleInst, this.nBody, true);
    commit(this.footInst, this.nFoot, true);
    commit(this.handInst, this.nHand, true);
    commit(this.eyeInst, this.nEye, true);
    commit(this.collarInst, this.nCollar);
    commit(this.hornsInst, this.nHorns);
    commit(this.angryBrowsInst, this.nAngryBrows);
    commit(this.straightBrowsInst, this.nStraightBrows);
    commit(this.haloInst, this.nHalo);
    commit(this.antennaInst, this.nAntenna);
    commit(this.glassesInst, this.nGlasses);
    commit(this.neuralInst, this.nNeural);
    commit(this.crownInst, this.nCrown);
  }

  /** Coroa em latão escovado para o líder (política). */
  public createLeaderMarker(): THREE.Group {
    const group = new THREE.Group();
    const crown = new THREE.Group();
    const band = new THREE.Mesh(this.leaderBandGeo, this.goldMat);
    band.castShadow = true;
    crown.add(band);
    const spikes = 4;
    for (let i = 0; i < spikes; i++) {
      const ang = (i / spikes) * Math.PI * 2 + Math.PI / 4;
      const spike = new THREE.Mesh(this.leaderSpikeGeo, this.goldMat);
      spike.position.set(Math.cos(ang) * 0.155, 0.095, Math.sin(ang) * 0.155);
      crown.add(spike);
      const gem = new THREE.Mesh(this.leaderGemGeo, this.leaderGemMat);
      gem.position.set(Math.cos(ang + Math.PI / spikes) * 0.16, 0.0, Math.sin(ang + Math.PI / spikes) * 0.16);
      crown.add(gem);
    }
    group.add(crown);
    const glow = new THREE.Mesh(this.leaderGlowGeo, this.leaderGlowMat);
    glow.position.y = -0.04;
    glow.name = 'leader-glow';
    group.add(glow);
    return group;
  }

  /** Anéis de convicção (debate) num InstancedMesh só: escala e cor por agente. */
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
