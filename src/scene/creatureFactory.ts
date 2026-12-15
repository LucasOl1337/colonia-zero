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
  /** Elevação dos bracinhos (-0.4 caído, 0 neutro, +1.2 comemorando/atacando). */
  armRaise: number;
  /** Abertura/balanço dos braços para frente. */
  armSwing: number;
  mood: CreatureMood;
  /** 0 = olho aberto, 1 = piscando fechado. */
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

function buildPearBodyGeo(): THREE.BufferGeometry {
  // Chubby pear-drop Pixar/Nintendo miniature silhouette (base y=0.06 -> dome y=0.90)
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.06),
    new THREE.Vector2(0.22, 0.075),
    new THREE.Vector2(0.325, 0.16),
    new THREE.Vector2(0.355, 0.30),
    new THREE.Vector2(0.34, 0.47),
    new THREE.Vector2(0.305, 0.63),
    new THREE.Vector2(0.255, 0.76),
    new THREE.Vector2(0.165, 0.855),
    new THREE.Vector2(0.06, 0.898),
    new THREE.Vector2(0.0, 0.905),
  ];
  const geo = new THREE.LatheGeometry(pts, 16);
  geo.computeVertexNormals();
  return geo;
}

function buildCurvedHornsGeo(): THREE.BufferGeometry {
  // Bold outward-curving double horns (unmistakable silhouette from wide camera!)
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 0.14, 0.78, 0.01),
      new THREE.Vector3(side * 0.27, 0.92, -0.01),
      new THREE.Vector3(side * 0.25, 1.07, 0.05),
    ]);
    const tube = new THREE.TubeGeometry(curve, 6, 0.064, 6, false).toNonIndexed();
    // Taper tube smoothly toward the tip
    const pos = tube.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const t = THREE.MathUtils.clamp((y - 0.78) / 0.29, 0, 1);
      const center = curve.getPoint(t);
      const taper = Math.max(0.12, 1 - t * 0.88);
      pos.setXYZ(
        i,
        center.x + (pos.getX(i) - center.x) * taper,
        center.y + (pos.getY(i) - center.y) * taper,
        center.z + (pos.getZ(i) - center.z) * taper,
      );
    }
    tube.computeVertexNormals();
    parts.push(tube);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return merged;
}

function buildSproutGeo(): THREE.BufferGeometry {
  // Cute double-leaf sprout on top of friendly species (Bonzinho silhouette!)
  const parts: THREE.BufferGeometry[] = [];
  const stem = new THREE.CylinderGeometry(0.018, 0.025, 0.14, 6).toNonIndexed();
  stem.translate(0, 0.95, 0);
  parts.push(stem);
  for (const side of [-1, 1]) {
    const leaf = new THREE.SphereGeometry(0.082, 8, 6).toNonIndexed();
    leaf.scale(1.45, 0.42, 0.85);
    leaf.rotateZ(side * 0.36);
    leaf.rotateY(side * 0.22);
    leaf.translate(side * 0.105, 1.03, 0.01);
    parts.push(leaf);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

function buildVBevelBrowsGeo(angry: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const brow = new THREE.BoxGeometry(0.17, 0.05, 0.055).toNonIndexed();
    brow.rotateZ(angry ? -side * 0.36 : side * 0.03);
    brow.translate(side * 0.112, angry ? 0.672 : 0.695, 0.312);
    parts.push(brow);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

function buildGlassesGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const lens = new THREE.TorusGeometry(0.095, 0.02, 7, 16).toNonIndexed();
    lens.translate(side * 0.115, 0.575, 0.315);
    parts.push(lens);
  }
  const bridge = new THREE.BoxGeometry(0.07, 0.022, 0.022).toNonIndexed();
  bridge.translate(0, 0.585, 0.315);
  parts.push(bridge);
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

function buildCrownGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const band = new THREE.CylinderGeometry(0.19, 0.155, 0.12, 12).toNonIndexed();
  band.translate(0, 0.93, 0);
  parts.push(band);
  for (let i = 0; i < 5; i++) {
    const ang = (i / 5) * Math.PI * 2;
    const spike = new THREE.ConeGeometry(0.046, 0.12, 5).toNonIndexed();
    spike.translate(Math.cos(ang) * 0.165, 1.03, Math.sin(ang) * 0.165);
    parts.push(spike);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

function buildNeuralRingGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const r1 = new THREE.TorusGeometry(0.34, 0.025, 8, 26).toNonIndexed();
  r1.rotateX(Math.PI / 2.4);
  parts.push(r1);
  const r2 = new THREE.TorusGeometry(0.26, 0.022, 8, 22).toNonIndexed();
  r2.rotateX(-Math.PI / 2.2);
  r2.rotateY(Math.PI / 4);
  parts.push(r2);
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

function buildAntennaGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const stem = new THREE.CylinderGeometry(0.018, 0.024, 0.24, 6).toNonIndexed();
  stem.translate(0, 0.98, 0);
  parts.push(stem);
  const orb = new THREE.SphereGeometry(0.068, 10, 8).toNonIndexed();
  orb.translate(0, 1.12, 0);
  parts.push(orb);
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

function buildEyePairGeo(radius: number, sx: number, sy: number, sz: number, dx: number, dy: number, dz: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const g = new THREE.SphereGeometry(radius, 8, 6).toNonIndexed();
    g.scale(sx, sy, sz);
    g.translate(side * dx, dy, dz);
    parts.push(g);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

function buildGlintPairGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const g = new THREE.SphereGeometry(0.022, 5, 4).toNonIndexed();
    g.translate(side * 0.112 + 0.024, 0.60, 0.352);
    parts.push(g);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return merged;
}

function buildCheeksGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const g = new THREE.SphereGeometry(0.055, 7, 5).toNonIndexed();
    g.scale(1.25, 0.68, 0.36);
    g.translate(side * 0.215, 0.485, 0.292);
    parts.push(g);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

function buildSmileGeo(): THREE.BufferGeometry {
  // Cute crisp U-shaped smile arc cleanly proud of the face (+Z)
  const g = new THREE.TorusGeometry(0.066, 0.017, 6, 10, Math.PI);
  g.rotateZ(Math.PI);
  g.translate(0, 0.488, 0.344);
  return g;
}

function buildScowlGeo(): THREE.BufferGeometry {
  // Expressive inverted angry frown arc cleanly proud of the face (+Z)
  const g = new THREE.TorusGeometry(0.068, 0.019, 6, 10, Math.PI);
  g.translate(0, 0.438, 0.346);
  return g;
}

/**
 * Instanced character renderer: renders up to 640 richly sculpted, expressive creatures
 * in ~12-16 draw calls total with zero per-frame garbage collection!
 */
export class CreatureFactory {
  public readonly group = new THREE.Group();
  public readonly bodyInst: THREE.InstancedMesh;

  private readonly shadowInst: THREE.InstancedMesh;
  private readonly bellyInst: THREE.InstancedMesh;
  private readonly footInst: THREE.InstancedMesh;
  private readonly handInst: THREE.InstancedMesh;
  private readonly eyeWhiteInst: THREE.InstancedMesh;
  private readonly pupilInst: THREE.InstancedMesh;
  private readonly glintInst: THREE.InstancedMesh;
  private readonly smileInst: THREE.InstancedMesh;
  private readonly scowlInst: THREE.InstancedMesh;
  private readonly cheekInst: THREE.InstancedMesh;

  // High-contrast silhouette accessories (only drawn when count > 0!)
  private readonly sproutInst: THREE.InstancedMesh;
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
  private readonly leaderGemGeo: THREE.SphereGeometry;
  private readonly leaderGlowGeo: THREE.TorusGeometry;
  private readonly convictionGeo: THREE.RingGeometry;
  private readonly goldMat: THREE.MeshStandardMaterial;
  private readonly leaderGemMat: THREE.MeshStandardMaterial;
  private readonly leaderGlowMat: THREE.MeshBasicMaterial;
  private readonly convictionMat: THREE.MeshBasicMaterial;

  // Map instanceId -> agentId for O(1) click picking
  public readonly instanceToAgentId = new Int32Array(MAX_CREATURES);

  // Reusable scratch objects (ZERO per-frame allocations!)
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
  private readonly cBelly = new THREE.Color();
  private readonly cFoot = new THREE.Color();
  private readonly cCream = new THREE.Color('#fff5e4');
  private readonly cDarkTint = new THREE.Color('#131b26');

  // Batch cursors reset each frame
  private nBody = 0;
  private nFoot = 0;
  private nHand = 0;
  private nSmile = 0;
  private nScowl = 0;
  private nCheek = 0;
  private nSprout = 0;
  private nHorns = 0;
  private nAngryBrows = 0;
  private nStraightBrows = 0;
  private nHalo = 0;
  private nAntenna = 0;
  private nGlasses = 0;
  private nNeural = 0;
  private nCrown = 0;

  constructor(textures: TextureBundle) {
    // Contact shadow AO disk
    const shadowGeo = new THREE.PlaneGeometry(1.12, 1.12);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      depthWrite: false,
      opacity: 0.92,
    });
    this.shadowInst = this.makeInst(shadowGeo, shadowMat, MAX_CREATURES, false, false);
    this.shadowInst.renderOrder = 1;

    // Pear-drop satin vinyl body (fast MeshStandardMaterial + ultra-subtle clay grain!)
    const bodyGeo = buildPearBodyGeo();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      normalMap: textures.clayNormal,
      normalScale: new THREE.Vector2(0.25, 0.25),
      roughnessMap: textures.clayRoughness,
      roughness: 0.56,
      metalness: 0.04,
    });
    this.bodyInst = this.makeInst(bodyGeo, bodyMat, MAX_CREATURES, true, true);

    // Creamy front belly oval — sculpted smoothly proud of lower torso with ZERO z-fighting
    const bellyGeo = new THREE.SphereGeometry(0.225, 10, 8);
    bellyGeo.scale(0.95, 0.98, 0.30);
    bellyGeo.translate(0, 0.295, 0.295);
    const bellyMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.68,
      metalness: 0.0,
    });
    this.bellyInst = this.makeInst(bellyGeo, bellyMat, MAX_CREATURES, false, true);

    // Waddling feet (2 instances per creature — body already casts shadow over feet)
    const footGeo = new THREE.SphereGeometry(0.115, 8, 6);
    footGeo.scale(1.02, 0.65, 1.38);
    const footMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0.04 });
    this.footInst = this.makeInst(footGeo, footMat, MAX_CREATURES * 2, false, false);

    // Cute nub arms (2 instances per creature)
    const handGeo = new THREE.CapsuleGeometry(0.066, 0.10, 4, 7);
    handGeo.translate(0, -0.05, 0);
    const handMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.58, metalness: 0.04 });
    this.handInst = this.makeInst(handGeo, handMat, MAX_CREATURES * 2, false, false);

    // Expressive glossy eyes (pairs merged for half the draw/matrix cost!)
    const eyeWhiteGeo = buildEyePairGeo(0.092, 0.94, 1.12, 0.68, 0.112, 0.578, 0.264);
    const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.18, metalness: 0.05 });
    this.eyeWhiteInst = this.makeInst(eyeWhiteGeo, eyeWhiteMat, MAX_CREATURES, false, false);

    const pupilGeo = buildEyePairGeo(0.054, 0.96, 1.08, 0.72, 0.112, 0.575, 0.312);
    const pupilMat = new THREE.MeshStandardMaterial({ color: 0x151924, roughness: 0.16, metalness: 0.1 });
    this.pupilInst = this.makeInst(pupilGeo, pupilMat, MAX_CREATURES, false, false);

    const glintGeo = buildGlintPairGeo();
    const glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.glintInst = this.makeInst(glintGeo, glintMat, MAX_CREATURES, false, false);

    // Expressive mouths
    const smileGeo = buildSmileGeo();
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x241d26, roughness: 0.45, metalness: 0.08 });
    this.smileInst = this.makeInst(smileGeo, darkMat, MAX_CREATURES, false, false);

    const scowlGeo = buildScowlGeo();
    this.scowlInst = this.makeInst(scowlGeo, darkMat, MAX_CREATURES, false, false);

    // Warm rosy cheeks
    const cheekGeo = buildCheeksGeo();
    const cheekMat = new THREE.MeshStandardMaterial({
      color: 0xff829d,
      roughness: 0.75,
      transparent: true,
      opacity: 0.62,
    });
    this.cheekInst = this.makeInst(cheekGeo, cheekMat, MAX_CREATURES, false, false);

    // Accessories
    const sproutGeo = buildSproutGeo();
    const sproutMat = new THREE.MeshStandardMaterial({ color: 0x6dd642, roughness: 0.62, metalness: 0.02 });
    this.sproutInst = this.makeInst(sproutGeo, sproutMat, MAX_CREATURES, false, false);

    const hornsGeo = buildCurvedHornsGeo();
    const hornsMat = new THREE.MeshStandardMaterial({ color: 0x2d2028, roughness: 0.34, metalness: 0.12 });
    this.hornsInst = this.makeInst(hornsGeo, hornsMat, MAX_CREATURES, true, false);

    const angryBrowsGeo = buildVBevelBrowsGeo(true);
    this.angryBrowsInst = this.makeInst(angryBrowsGeo, darkMat, MAX_CREATURES, false, false);

    const straightBrowsGeo = buildVBevelBrowsGeo(false);
    this.straightBrowsInst = this.makeInst(straightBrowsGeo, darkMat, MAX_CREATURES, false, false);

    this.goldMat = new THREE.MeshStandardMaterial({
      color: 0xffd24c,
      emissive: 0xd98a12,
      emissiveIntensity: 0.38,
      roughness: 0.24,
      metalness: 0.78,
    });
    const haloGeo = new THREE.TorusGeometry(0.23, 0.036, 10, 24);
    haloGeo.rotateX(Math.PI / 2);
    this.haloInst = this.makeInst(haloGeo, this.goldMat, MAX_CREATURES, false, false);

    const neuralMat = new THREE.MeshStandardMaterial({
      color: 0x38f2ff,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.75,
      roughness: 0.18,
      metalness: 0.65,
    });
    const antennaGeo = buildAntennaGeo();
    this.antennaInst = this.makeInst(antennaGeo, neuralMat, MAX_CREATURES, false, false);

    const glassesGeo = buildGlassesGeo();
    this.glassesInst = this.makeInst(glassesGeo, darkMat, MAX_CREATURES, false, false);

    const neuralGeo = buildNeuralRingGeo();
    this.neuralInst = this.makeInst(neuralGeo, neuralMat, MAX_CREATURES, false, false);

    const crownGeo = buildCrownGeo();
    this.crownInst = this.makeInst(crownGeo, this.goldMat, MAX_CREATURES, true, false);

    // Selection ring (single mesh when an agent is clicked)
    const selectionGeo = new THREE.RingGeometry(0.42, 0.54, 28);
    selectionGeo.rotateX(-Math.PI / 2);
    const selectionMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.94,
      side: THREE.DoubleSide,
    });
    this.selectionMesh = new THREE.Mesh(selectionGeo, selectionMat);
    this.selectionMesh.visible = false;
    this.group.add(this.selectionMesh);

    // Leader crown & debate conviction rings
    this.leaderBandGeo = new THREE.CylinderGeometry(0.2, 0.17, 0.12, 20, 1, true);
    this.leaderSpikeGeo = new THREE.ConeGeometry(0.045, 0.13, 6);
    this.leaderGemGeo = new THREE.SphereGeometry(0.035, 10, 8);
    this.leaderGlowGeo = new THREE.TorusGeometry(0.3, 0.022, 8, 32);
    this.leaderGlowGeo.rotateX(Math.PI / 2);
    this.convictionGeo = new THREE.RingGeometry(0.42, 0.5, 28);
    this.convictionGeo.rotateX(-Math.PI / 2);

    this.leaderGemMat = new THREE.MeshStandardMaterial({
      color: 0xe11d48,
      emissive: 0x9f1239,
      emissiveIntensity: 0.5,
      roughness: 0.15,
      metalness: 0.3,
    });
    this.leaderGlowMat = new THREE.MeshBasicMaterial({
      color: 0xffe08a,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.convictionMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    this.disposables.push(
      shadowGeo, shadowMat, bodyGeo, bodyMat, bellyGeo, bellyMat, footGeo, footMat, handGeo, handMat,
      eyeWhiteGeo, eyeWhiteMat, pupilGeo, pupilMat, glintGeo, glintMat, smileGeo, darkMat, scowlGeo,
      cheekGeo, cheekMat, sproutGeo, sproutMat, hornsGeo, hornsMat, angryBrowsGeo, straightBrowsGeo,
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
    return inst;
  }

  public beginFrame(): void {
    this.nBody = 0;
    this.nFoot = 0;
    this.nHand = 0;
    this.nSmile = 0;
    this.nScowl = 0;
    this.nCheek = 0;
    this.nSprout = 0;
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

    // Rich, saturated clay color (slight depth boost so colors pop warmly under ACES tone mapping)
    this.cBody.set(p.species.color);
    this.cBelly.copy(this.cCream).lerp(this.cBody, 0.24);
    this.cFoot.copy(this.cBody).lerp(this.cDarkTint, 0.24);

    // 1. Contact shadow AO disk directly on ground beneath creature
    const hopHeight = Math.max(0, p.y - p.groundY);
    const shadowScale = Math.max(0.25, (p.scaleX * 0.94) / (1 + hopHeight * 0.85));
    this.vPos.set(p.x, p.groundY + 0.028, p.z);
    this.qRoot.identity();
    this.vScale.set(shadowScale, 1, shadowScale);
    this.mTmp.compose(this.vPos, this.qRoot, this.vScale);
    this.shadowInst.setMatrixAt(i, this.mTmp);

    if (p.selected) {
      this.selectionMesh.visible = true;
      this.selectionMesh.position.set(p.x, p.groundY + 0.042, p.z);
      this.selectionMesh.scale.setScalar(p.scaleX);
    }

    // 2. Root matrix (position + yaw) & tilted/squashed body matrix
    this.eTmp.set(0, p.yaw, 0, 'YXZ');
    this.qRoot.setFromEuler(this.eTmp);
    this.vPos.set(p.x, p.y, p.z);
    this.vScale.set(p.scaleX, p.scaleY, p.scaleZ);
    this.mRoot.compose(this.vPos, this.qRoot, this.vScale);

    // Body tilt (pitch/roll) around base pivot
    this.eTmp.set(p.pitch, 0, p.roll, 'YXZ');
    this.qSub.setFromEuler(this.eTmp);
    this.vPos.set(0, 0, 0);
    this.vScale.set(1, 1, 1);
    this.mSub.compose(this.vPos, this.qSub, this.vScale);
    this.mBody.multiplyMatrices(this.mRoot, this.mSub);

    this.bodyInst.setMatrixAt(i, this.mBody);
    this.bodyInst.setColorAt(i, this.cBody);

    this.bellyInst.setMatrixAt(i, this.mBody);
    this.bellyInst.setColorAt(i, this.cBelly);

    // 3. Waddling feet (left & right)
    for (let s = -1; s <= 1; s += 2) {
      const fIdx = this.nFoot++;
      const stepPhase = s === -1 ? p.stride : -p.stride;
      const fy = 0.072 + Math.max(0, stepPhase) * 0.075;
      const fz = 0.045 + stepPhase * 0.085;
      this.vPos.set(s * 0.14, fy, fz);
      this.qSub.identity();
      this.vScale.set(1, 1, 1);
      this.mSub.compose(this.vPos, this.qSub, this.vScale);
      this.mTmp.multiplyMatrices(this.mRoot, this.mSub);
      this.footInst.setMatrixAt(fIdx, this.mTmp);
      this.footInst.setColorAt(fIdx, this.cFoot);
    }

    // 4. Expressive nub arms (left & right)
    for (let s = -1; s <= 1; s += 2) {
      const hIdx = this.nHand++;
      const swing = (s === -1 ? p.armSwing : -p.armSwing) * 0.55;
      const raise = p.armRaise;
      this.vPos.set(s * 0.325, 0.445 + Math.max(0, raise) * 0.04, 0.065);
      this.eTmp.set(-0.25 - raise * 0.9 + swing, 0, s * (0.42 + raise * 0.45), 'YXZ');
      this.qSub.setFromEuler(this.eTmp);
      this.vScale.set(1, 1, 1);
      this.mSub.compose(this.vPos, this.qSub, this.vScale);
      this.mTmp.multiplyMatrices(this.mBody, this.mSub);
      this.handInst.setMatrixAt(hIdx, this.mTmp);
      this.handInst.setColorAt(hIdx, this.cBody);
    }

    // 5. Expressive blinking eyes
    const eyeScaleY = Math.max(0.12, 1 - p.blink * 0.88 - (p.mood === 'angry' ? 0.18 : 0));
    if (eyeScaleY < 0.99) {
      // Scale eyes around eye center y=0.575
      this.vPos.set(0, 0.575 * (1 - eyeScaleY), 0);
      this.qSub.identity();
      this.vScale.set(1, eyeScaleY, 1);
      this.mSub.compose(this.vPos, this.qSub, this.vScale);
      this.mTmp.multiplyMatrices(this.mBody, this.mSub);
      this.eyeWhiteInst.setMatrixAt(i, this.mTmp);
      this.pupilInst.setMatrixAt(i, this.mTmp);
      this.glintInst.setMatrixAt(i, this.mTmp);
    } else {
      this.eyeWhiteInst.setMatrixAt(i, this.mBody);
      this.pupilInst.setMatrixAt(i, this.mBody);
      this.glintInst.setMatrixAt(i, this.mBody);
    }

    // 6. Mouth & Cheeks
    const acc: AccessoryKind = p.species.accessory;
    const isAngryMood = p.mood === 'angry' || acc === 'horns';
    if (isAngryMood) {
      this.scowlInst.setMatrixAt(this.nScowl++, this.mBody);
    } else {
      this.smileInst.setMatrixAt(this.nSmile++, this.mBody);
    }
    if (acc === 'none' || acc === 'halo') {
      this.cheekInst.setMatrixAt(this.nCheek++, this.mBody);
    }

    // 7. Distinct high-contrast archetype accessories
    switch (acc) {
      case 'none':
        this.sproutInst.setMatrixAt(this.nSprout++, this.mBody);
        break;
      case 'horns':
        this.hornsInst.setMatrixAt(this.nHorns++, this.mBody);
        this.angryBrowsInst.setMatrixAt(this.nAngryBrows++, this.mBody);
        break;
      case 'brows':
        this.straightBrowsInst.setMatrixAt(this.nStraightBrows++, this.mBody);
        break;
      case 'halo': {
        this.vPos.set(0, 1.04 + Math.sin(p.elapsed * 3.2 + p.agentId) * 0.035, 0);
        this.eTmp.set(0, p.elapsed * 1.1, 0, 'YXZ');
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
        this.vPos.set(0, 1.02 + Math.sin(p.elapsed * 3.0 + p.agentId) * 0.03, 0);
        this.eTmp.set(0, p.elapsed * 1.35, 0, 'YXZ');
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
    commit(this.bellyInst, this.nBody, true);
    commit(this.footInst, this.nFoot, true);
    commit(this.handInst, this.nHand, true);
    commit(this.eyeWhiteInst, this.nBody);
    commit(this.pupilInst, this.nBody);
    commit(this.glintInst, this.nBody);
    commit(this.smileInst, this.nSmile);
    commit(this.scowlInst, this.nScowl);
    commit(this.cheekInst, this.nCheek);
    commit(this.sproutInst, this.nSprout);
    commit(this.hornsInst, this.nHorns);
    commit(this.angryBrowsInst, this.nAngryBrows);
    commit(this.straightBrowsInst, this.nStraightBrows);
    commit(this.haloInst, this.nHalo);
    commit(this.antennaInst, this.nAntenna);
    commit(this.glassesInst, this.nGlasses);
    commit(this.neuralInst, this.nNeural);
    commit(this.crownInst, this.nCrown);
  }

  /** Coroa dourada com brilho para o líder (política). Uma só na cena, segue o líder. */
  public createLeaderMarker(): THREE.Group {
    const group = new THREE.Group();
    const crown = new THREE.Group();
    const band = new THREE.Mesh(this.leaderBandGeo, this.goldMat);
    band.castShadow = true;
    crown.add(band);
    const spikes = 5;
    for (let i = 0; i < spikes; i++) {
      const ang = (i / spikes) * Math.PI * 2;
      const spike = new THREE.Mesh(this.leaderSpikeGeo, this.goldMat);
      spike.position.set(Math.cos(ang) * 0.185, 0.115, Math.sin(ang) * 0.185);
      crown.add(spike);
      const gem = new THREE.Mesh(this.leaderGemGeo, this.leaderGemMat);
      gem.position.set(Math.cos(ang + Math.PI / spikes) * 0.19, 0.0, Math.sin(ang + Math.PI / spikes) * 0.19);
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
