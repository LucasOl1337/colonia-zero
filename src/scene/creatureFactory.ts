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
  /** 0 = aberto, 1 = piscando (usado sutilmente na intensidade/ângulo do visor). */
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

/**
 * Architectural ceramic humanoid figurine silhouette (adult 1:3.2 head-to-body ratio,
 * clean sculpted torso, defined shoulders, tapered neck, smooth faceted head — zero cartoon bean).
 */
function buildArchitecturalFigurineGeo(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.05),
    new THREE.Vector2(0.16, 0.055),
    new THREE.Vector2(0.175, 0.14),
    new THREE.Vector2(0.165, 0.32),
    new THREE.Vector2(0.195, 0.46),
    new THREE.Vector2(0.24, 0.62),
    new THREE.Vector2(0.245, 0.72),
    new THREE.Vector2(0.16, 0.775),
    new THREE.Vector2(0.095, 0.805), // sculpted neck
    new THREE.Vector2(0.115, 0.85),  // jawline
    new THREE.Vector2(0.168, 0.935), // head mid
    new THREE.Vector2(0.155, 1.03),  // forehead
    new THREE.Vector2(0.09, 1.095),
    new THREE.Vector2(0.0, 1.115),
  ];
  const geo = new THREE.LatheGeometry(pts, 16);
  // Subtle athletic depth compression (wider shoulders in X than chest depth in Z)
  geo.scale(1.06, 1.0, 0.84);
  geo.computeVertexNormals();
  return geo;
}

/** Clean recessed optical visor band on the figurine face (gives unmistakable forward facing without cartoon eyes). */
function buildVisorGeo(): THREE.BufferGeometry {
  const visor = new THREE.BoxGeometry(0.22, 0.052, 0.08).toNonIndexed();
  visor.translate(0, 0.955, 0.12);
  visor.computeVertexNormals();
  return visor;
}

/** Minimalist metallic V-chevron collar for the default archetype (replaces childish leaf sprout). */
function buildChevronCollarGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const bar = new THREE.BoxGeometry(0.145, 0.032, 0.045).toNonIndexed();
    bar.rotateZ(side * 0.42);
    bar.translate(side * 0.06, 0.725, 0.195);
    parts.push(bar);
  }
  const ring = new THREE.TorusGeometry(0.125, 0.018, 6, 16).toNonIndexed();
  ring.rotateX(Math.PI / 2);
  ring.translate(0, 0.77, 0);
  parts.push(ring);
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/** Angular geometric crest (adult tactical replacement for cartoon devil horns). */
function buildAngularCrestGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const fin = new THREE.ConeGeometry(0.048, 0.24, 4).toNonIndexed();
    fin.rotateZ(-side * 0.46);
    fin.rotateX(-0.12);
    fin.translate(side * 0.14, 1.12, -0.01);
    parts.push(fin);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/** Sharp metallic brow visor bar (tit-for-tat / disciplined archetype). */
function buildBrowVisorGeo(angled: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const bar = new THREE.BoxGeometry(0.125, 0.034, 0.055).toNonIndexed();
    bar.rotateZ(angled ? -side * 0.28 : 0);
    bar.translate(side * 0.062, angled ? 1.005 : 1.01, 0.148);
    parts.push(bar);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/** Technical optical bridge visor (glasses archetype — crisp metallic frame). */
function buildTechVisorGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const bar = new THREE.BoxGeometry(0.28, 0.055, 0.04).toNonIndexed();
  bar.translate(0, 0.96, 0.155);
  parts.push(bar);
  for (const side of [-1, 1]) {
    const temple = new THREE.BoxGeometry(0.025, 0.026, 0.18).toNonIndexed();
    temple.translate(side * 0.145, 0.96, 0.065);
    parts.push(temple);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/** Architectural low-profile brushed brass crown (inspired by Nano Banana concept sheet). */
function buildCrownGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const band = new THREE.CylinderGeometry(0.145, 0.135, 0.085, 10).toNonIndexed();
  band.translate(0, 1.1, 0);
  parts.push(band);
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const spire = new THREE.ConeGeometry(0.038, 0.095, 4).toNonIndexed();
    spire.translate(Math.cos(ang) * 0.13, 1.175, Math.sin(ang) * 0.13);
    parts.push(spire);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/** Sleek dual telemetry gyroscope ring for AI agents. */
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

/** Precision vertical sensor spire (antenna archetype). */
function buildAntennaGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const stem = new THREE.CylinderGeometry(0.012, 0.02, 0.24, 6).toNonIndexed();
  stem.translate(0, 1.2, 0);
  parts.push(stem);
  const node = new THREE.OctahedronGeometry(0.048, 0).toNonIndexed();
  node.translate(0, 1.33, 0);
  parts.push(node);
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/**
 * Instanced architectural figurine renderer: renders up to 640 adult minimalist pawns
 * in ~8–11 draw calls total with zero per-frame garbage collection (high 60 fps headroom).
 */
export class CreatureFactory {
  public readonly group = new THREE.Group();
  public readonly bodyInst: THREE.InstancedMesh;

  private readonly shadowInst: THREE.InstancedMesh;
  private readonly footInst: THREE.InstancedMesh;
  private readonly handInst: THREE.InstancedMesh;
  private readonly visorInst: THREE.InstancedMesh;

  // High-contrast silhouette accessories (only drawn when count > 0)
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

  // Map instanceId -> agentId for O(1) click picking
  public readonly instanceToAgentId = new Int32Array(MAX_CREATURES);

  // Reusable scratch objects (ZERO per-frame allocations)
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
  private readonly cFoot = new THREE.Color();
  private readonly cVisor = new THREE.Color();
  private readonly cDarkTint = new THREE.Color('#0f172a');
  private readonly cSlateTint = new THREE.Color('#334155');
  private readonly cVisorCalm = new THREE.Color('#131d2b');
  private readonly cVisorAngry = new THREE.Color('#b91c1c');
  private readonly cVisorHappy = new THREE.Color('#0d9488');

  // Batch cursors reset each frame
  private nBody = 0;
  private nFoot = 0;
  private nHand = 0;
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
    // Ground contact AO disk
    const shadowGeo = new THREE.PlaneGeometry(0.95, 0.95);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      depthWrite: false,
      opacity: 0.9,
    });
    this.shadowInst = this.makeInst(shadowGeo, shadowMat, MAX_CREATURES, false, false);
    this.shadowInst.renderOrder = 1;

    // Matte stoneware ceramic body (clean adult silhouette)
    const bodyGeo = buildArchitecturalFigurineGeo();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      normalMap: textures.clayNormal,
      normalScale: new THREE.Vector2(0.18, 0.18),
      roughnessMap: textures.clayRoughness,
      roughness: 0.72,
      metalness: 0.08,
    });
    this.bodyInst = this.makeInst(bodyGeo, bodyMat, MAX_CREATURES, true, true);

    // Subtle grounded base feet
    const footGeo = new THREE.CylinderGeometry(0.068, 0.078, 0.09, 8);
    const footMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.65, metalness: 0.16 });
    this.footInst = this.makeInst(footGeo, footMat, MAX_CREATURES * 2, false, false);

    // Sleek sculpted arms
    const handGeo = new THREE.CapsuleGeometry(0.052, 0.24, 4, 7);
    handGeo.translate(0, -0.12, 0);
    const handMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.08 });
    this.handInst = this.makeInst(handGeo, handMat, MAX_CREATURES * 2, false, false);

    // Recessed architectural optical visor (replaces cartoon eyes, pupils, smile & rosy cheeks)
    const visorGeo = buildVisorGeo();
    const visorMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.22,
      metalness: 0.62,
    });
    this.visorInst = this.makeInst(visorGeo, visorMat, MAX_CREATURES, false, false);

    // Brushed titanium/steel & dark bronze accessory materials
    const titaniumMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.34,
      metalness: 0.78,
    });
    const onyxMat = new THREE.MeshStandardMaterial({
      color: 0x1e2532,
      roughness: 0.36,
      metalness: 0.58,
    });
    this.goldMat = new THREE.MeshStandardMaterial({
      color: 0xd8b464,
      emissive: 0x6b4e18,
      emissiveIntensity: 0.18,
      roughness: 0.3,
      metalness: 0.84,
    });
    const neuralMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.62,
      roughness: 0.22,
      metalness: 0.72,
    });

    const collarGeo = buildChevronCollarGeo();
    this.collarInst = this.makeInst(collarGeo, titaniumMat, MAX_CREATURES, false, false);

    const hornsGeo = buildAngularCrestGeo();
    this.hornsInst = this.makeInst(hornsGeo, onyxMat, MAX_CREATURES, true, false);

    const angryBrowsGeo = buildBrowVisorGeo(true);
    this.angryBrowsInst = this.makeInst(angryBrowsGeo, onyxMat, MAX_CREATURES, false, false);

    const straightBrowsGeo = buildBrowVisorGeo(false);
    this.straightBrowsInst = this.makeInst(straightBrowsGeo, onyxMat, MAX_CREATURES, false, false);

    // Tilted metallic orbital ring (matches Nano Banana concept art)
    const haloGeo = new THREE.TorusGeometry(0.28, 0.018, 8, 28);
    haloGeo.rotateX(Math.PI / 2.25);
    haloGeo.rotateZ(0.22);
    this.haloInst = this.makeInst(haloGeo, titaniumMat, MAX_CREATURES, false, false);

    const antennaGeo = buildAntennaGeo();
    this.antennaInst = this.makeInst(antennaGeo, neuralMat, MAX_CREATURES, false, false);

    const glassesGeo = buildTechVisorGeo();
    this.glassesInst = this.makeInst(glassesGeo, titaniumMat, MAX_CREATURES, false, false);

    const neuralGeo = buildNeuralRingGeo();
    this.neuralInst = this.makeInst(neuralGeo, neuralMat, MAX_CREATURES, false, false);

    const crownGeo = buildCrownGeo();
    this.crownInst = this.makeInst(crownGeo, this.goldMat, MAX_CREATURES, true, false);

    // Crisp selection telemetry ring
    const selectionGeo = new THREE.RingGeometry(0.36, 0.45, 32);
    selectionGeo.rotateX(-Math.PI / 2);
    const selectionMat = new THREE.MeshBasicMaterial({
      color: 0x5eead4,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
    });
    this.selectionMesh = new THREE.Mesh(selectionGeo, selectionMat);
    this.selectionMesh.visible = false;
    this.group.add(this.selectionMesh);

    // Leader architectural crown & debate conviction rings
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
      shadowGeo, shadowMat, bodyGeo, bodyMat, footGeo, footMat, handGeo, handMat,
      visorGeo, visorMat, collarGeo, titaniumMat, hornsGeo, onyxMat, angryBrowsGeo, straightBrowsGeo,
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

    // Subtle editorial ceramic toning: keeps faction colors unmistakably distinct while taming toy neon saturation
    this.cBody.set(p.species.color).lerp(this.cSlateTint, 0.14);
    this.cFoot.copy(this.cBody).lerp(this.cDarkTint, 0.42);

    // 1. Contact shadow AO disk
    const hopHeight = Math.max(0, p.y - p.groundY);
    const shadowScale = Math.max(0.25, (p.scaleX * 0.9) / (1 + hopHeight * 0.85));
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

    // 2. Root matrix + subtle composed body pitch/roll (tamed cartoon squash)
    this.eTmp.set(0, p.yaw, 0, 'YXZ');
    this.qRoot.setFromEuler(this.eTmp);
    this.vPos.set(p.x, p.y, p.z);
    this.vScale.set(p.scaleX, p.scaleY, p.scaleZ);
    this.mRoot.compose(this.vPos, this.qRoot, this.vScale);

    this.eTmp.set(p.pitch * 0.65, 0, p.roll * 0.65, 'YXZ');
    this.qSub.setFromEuler(this.eTmp);
    this.vPos.set(0, 0, 0);
    this.vScale.set(1, 1, 1);
    this.mSub.compose(this.vPos, this.qSub, this.vScale);
    this.mBody.multiplyMatrices(this.mRoot, this.mSub);

    this.bodyInst.setMatrixAt(i, this.mBody);
    this.bodyInst.setColorAt(i, this.cBody);

    // 3. Grounded stepping feet
    for (let s = -1; s <= 1; s += 2) {
      const fIdx = this.nFoot++;
      const stepPhase = s === -1 ? p.stride : -p.stride;
      const fy = 0.046 + Math.max(0, stepPhase) * 0.045;
      const fz = stepPhase * 0.075;
      this.vPos.set(s * 0.088, fy, fz);
      this.qSub.identity();
      this.vScale.set(1, 1, 1);
      this.mSub.compose(this.vPos, this.qSub, this.vScale);
      this.mTmp.multiplyMatrices(this.mRoot, this.mSub);
      this.footInst.setMatrixAt(fIdx, this.mTmp);
      this.footInst.setColorAt(fIdx, this.cFoot);
    }

    // 4. Composed articulated arms (inspired by Veo movement study)
    for (let s = -1; s <= 1; s += 2) {
      const hIdx = this.nHand++;
      const swing = (s === -1 ? p.armSwing : -p.armSwing) * 0.42;
      const raise = THREE.MathUtils.clamp(p.armRaise * 0.65, -0.35, 0.95);
      this.vPos.set(s * 0.255, 0.68 + Math.max(0, raise) * 0.03, 0.015);
      this.eTmp.set(-0.12 - raise * 0.75 + swing, 0, s * (0.14 + raise * 0.28), 'YXZ');
      this.qSub.setFromEuler(this.eTmp);
      this.vScale.set(1, 1, 1);
      this.mSub.compose(this.vPos, this.qSub, this.vScale);
      this.mTmp.multiplyMatrices(this.mBody, this.mSub);
      this.handInst.setMatrixAt(hIdx, this.mTmp);
      this.handInst.setColorAt(hIdx, this.cBody);
    }

    // 5. Recessed geometric visor (mood read via subtle tint, zero cartoon eyes)
    const acc: AccessoryKind = p.species.accessory;
    const isAngryMood = p.mood === 'angry' || acc === 'horns';
    this.visorInst.setMatrixAt(i, this.mBody);
    if (isAngryMood) this.cVisor.copy(this.cVisorAngry);
    else if (p.mood === 'happy') this.cVisor.copy(this.cVisorHappy);
    else this.cVisor.copy(this.cVisorCalm);
    this.visorInst.setColorAt(i, this.cVisor);

    // 6. Distinct high-contrast architectural archetype markers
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
        this.vPos.set(0, 0.8 + Math.sin(p.elapsed * 2.2 + p.agentId) * 0.02, 0);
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
        this.vPos.set(0, 1.16 + Math.sin(p.elapsed * 2.4 + p.agentId) * 0.025, 0);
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
    commit(this.footInst, this.nFoot, true);
    commit(this.handInst, this.nHand, true);
    commit(this.visorInst, this.nBody, true);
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

  /** Coroa arquitetônica em latão escovado para o líder (política). */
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
