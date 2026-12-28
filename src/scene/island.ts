/**
 * Arena arquitetônica 3D low-poly para os cenários da Ilha (Cooperação, Economia, Domínio, Debate, Política)
 * seguindo fielmente a direção visual MustacheAI Arena / Bosque da Vigília (DIR-05):
 *  - Entorno frio e dessaturado (clareira nevada, lagoas congeladas, pinheiros em 3 cones com neve,
 *    arbustos com bagas rubi, cervos, raposas e corujas low-poly).
 *  - Palco central em lajes arquitetônicas cinza-azuladas com rejunte escuro, rebites e borda de pedra.
 *  - Pontos de encontro em 3D low-poly limpo (pães, baús de ouro, lajes de domínio, púlpitos e palácio cívico).
 */
import * as THREE from 'three';
import type { ScenarioId } from '../engine/types';
import type { TextureBundle } from './textures';
import {
  LowPolyBuilder,
  arenaSlabTint,
  buildBerryBush,
  buildBosquePine,
  buildCivicPalaceGeometry,
  buildGlacialPond,
  buildLowPolyDeer,
  buildLowPolyFox,
  buildLowPolyOwl,
  createArenaMaterial,
  createArenaSlabTexture,
  createContactShadowDiscGeo,
  createContactShadowMaterial,
  type RGB,
} from './arenaStyle';

export interface SpotFlagState {
  ownerColor: string | null;
  raiseStart: number;
}

export interface FoodSpotVisual {
  index: number;
  position: THREE.Vector3;
  baseScaleLeft: number;
  baseScaleRight: number;
  flag?: SpotFlagState;
}

export interface IslandBundle {
  group: THREE.Group;
  radius: number;
  spots: FoodSpotVisual[];
  centerAnchor: THREE.Vector3;
  getGroundY: (x: number, z: number) => number;
  rebuildSpots: (count: number, scenario: ScenarioId) => void;
  setSpotItemPose: (
    spotIndex: number,
    side: 'left' | 'right',
    dx: number,
    dy: number,
    dz: number,
    scale: number,
    rotY?: number,
  ) => void;
  commitSpotItems: () => void;
  setSpotOwners: (colors: Array<string | null>, animate: boolean) => void;
  setPalaceColor: (color: string | null) => void;
  setSpotLevels: (levels: number[]) => void;
  setDetailLevel: (level: 'baixa' | 'media' | 'alta') => void;
  update: (elapsed: number) => void;
  dispose: () => void;
}

export const NEUTRAL_OWNER_COLOR = '#6b8594';
const MAX_SPOTS = 80;

function detRand(seed: number): number {
  let n = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Distribui N pontos de encontro com folga regular dentro da arena (espiral áurea de Vogel). */
export function computeSpotPositions(count: number, maxRadius: number, innerRadius = 0): THREE.Vector3[] {
  const positions: THREE.Vector3[] = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const inner2 = innerRadius * innerRadius;
  const span = Math.max(0, maxRadius * maxRadius - inner2);
  for (let i = 0; i < count; i++) {
    const r = Math.sqrt(inner2 + span * ((i + 0.65) / count));
    const theta = i * goldenAngle;
    positions.push(new THREE.Vector3(Math.cos(theta) * r, 0, Math.sin(theta) * r));
  }
  return positions;
}

// ---------------- Geometrias 3D Low-Poly dos Pontos de Encontro ----------------

function buildSpotSlabGeo(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const white: RGB = [1, 1, 1];
  b.box(0, 0.0, 0, 1.84, 0.08, 1.84, white);
  return b.toGeometry();
}

function buildSpotRimGeo(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const dark: RGB = [0.16, 0.22, 0.27];
  b.box(0, 0.0, 0, 2.02, 0.06, 2.02, dark);
  return b.toGeometry();
}

function buildBreadLoafGeo(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const crust: RGB = [0.89, 0.61, 0.24];
  const top: RGB = [0.96, 0.78, 0.42];
  const score: RGB = [0.68, 0.42, 0.14];
  b.prism(0, 0.0, 0, 0.26, 0.16, 0.22, 0.13, 0.18, crust, { sides: 6 });
  b.prism(0, 0.18, 0, 0.22, 0.13, 0.12, 0.08, 0.07, top, { sides: 6 });
  b.box(-0.06, 0.23, 0, 0.03, 0.03, 0.14, score);
  b.box(0.06, 0.23, 0, 0.03, 0.03, 0.14, score);
  return b.toGeometry();
}

function buildGoldChestGeo(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const wood: RGB = [0.54, 0.34, 0.18];
  const iron: RGB = [0.24, 0.28, 0.32];
  const gold: RGB = [0.99, 0.80, 0.26];
  b.box(0, 0.0, 0, 0.50, 0.28, 0.34, wood);
  b.box(0, 0.04, 0, 0.53, 0.05, 0.36, iron);
  b.box(0, 0.22, 0, 0.53, 0.05, 0.36, iron);
  b.box(0, 0.18, 0.18, 0.10, 0.10, 0.04, gold);
  // Barras de ouro empilhadas por cima
  b.prism(-0.10, 0.28, 0, 0.11, 0.09, 0.08, 0.07, 0.12, gold, { sides: 4, rotY: Math.PI / 4 });
  b.prism(0.10, 0.28, 0.02, 0.11, 0.09, 0.08, 0.07, 0.14, gold, { sides: 4, rotY: Math.PI / 4 });
  b.prism(0.0, 0.36, -0.02, 0.10, 0.08, 0.07, 0.06, 0.11, gold, { sides: 4, rotY: Math.PI / 4 });
  return b.toGeometry();
}

function buildPodiumGeo(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const stone: RGB = [0.76, 0.78, 0.80];
  const dark: RGB = [0.24, 0.30, 0.36];
  const gold: RGB = [0.96, 0.78, 0.28];
  b.box(0, 0.0, 0, 0.62, 0.14, 0.52, dark);
  b.box(0, 0.14, 0, 0.44, 0.56, 0.36, stone);
  b.box(0, 0.70, 0.02, 0.56, 0.09, 0.44, dark);
  b.taper([0, 0.78, 0.10], [0, 0.96, 0.14], 0.022, 0.022, dark, { sides: 5 });
  b.box(0, 0.96, 0.15, 0.08, 0.08, 0.08, gold);
  return b.toGeometry();
}

function buildFlagPoleGeo(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const iron: RGB = [0.28, 0.34, 0.39];
  const gold: RGB = [0.98, 0.79, 0.28];
  b.prism(0, 0.0, 0, 0.22, 0.22, 0.16, 0.16, 0.14, iron, { sides: 6 });
  b.taper([0, 0.14, 0], [0, 1.56, 0], 0.042, 0.032, iron, { sides: 6 });
  b.prism(0, 1.56, 0, 0.09, 0.09, 0.02, 0.02, 0.14, gold, { sides: 6 });
  return b.toGeometry();
}

function buildFlagClothGeo(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const white: RGB = [1, 1, 1];
  b.box(0.36, 1.12, 0, 0.72, 0.40, 0.05, white, { team: 1 });
  return b.toGeometry();
}

export function createIslandDiorama(_textures: TextureBundle): IslandBundle {
  const radius = 14.5;
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const getGroundY = (_x: number, _z: number): number => 0.02;

  // Textura procedural nítida de laje (64×64 Nearest + mipmap, padrão MustacheAI)
  const slabTex = createArenaSlabTexture(31125);
  disposables.push(slabTex);

  // Materiais MustacheAI limpos (cor chapada por face + laje com rejunte)
  const envMat = createArenaMaterial({
    bosqueTone: 1,
    fogColor: '#9db4c4',
    fogNear: 36,
    fogFar: 118,
  });
  const arenaFloorMat = createArenaMaterial({
    slabMap: slabTex,
    uvScale: 16,
    bosqueTone: 1,
    fogColor: '#9db4c4',
    fogNear: 36,
    fogFar: 118,
  });
  const spotSlabMat = createArenaMaterial({
    slabMap: slabTex,
    uvScale: 1,
    useInstanceColor: true,
    tintAll: true,
    bosqueTone: 1,
    fogColor: '#9db4c4',
    fogNear: 36,
    fogFar: 118,
  });
  const propMat = createArenaMaterial({
    isActor: true,
    useInstanceColor: true,
    tintAll: false,
    bosqueTone: 1,
    fogColor: '#9db4c4',
    fogNear: 36,
    fogFar: 118,
  });
  disposables.push(envMat, arenaFloorMat, spotSlabMat, propMat);

  // 1. Entorno Bosque da Vigília (clareira nevada + lagoas congeladas + pinheiros 3-cones + arbustos + animais)
  const envB = new LowPolyBuilder();
  const groundSnow: RGB = [0.85, 0.89, 0.93];
  const snowPatchA: RGB = [0.76, 0.83, 0.89];
  const snowPatchB: RGB = [0.64, 0.74, 0.81];
  const rimDark: RGB = [0.22, 0.31, 0.38];
  const rimMid: RGB = [0.32, 0.44, 0.52];

  // Chão amplo da clareira nevada
  envB.box(0, -1.24, 0, 220, 0.44, 220, groundSnow);

  // Base arquitetônica chanfrada escura em volta da arena (separa claramente área jogável do entorno)
  envB.prism(0, -0.82, 0, radius + 1.05, radius + 1.05, radius + 0.85, radius + 0.85, 0.78, rimDark, { sides: 16 });
  envB.prism(0, -0.78, 0, radius + 0.62, radius + 0.62, radius + 0.56, radius + 0.56, 0.80, rimMid, { sides: 16 });

  // 16 balizadores arquitetônicos baixos nos vértices da borda
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const bx = Math.cos(a) * (radius + 0.68);
    const bz = Math.sin(a) * (radius + 0.68);
    envB.prism(bx, 0.0, bz, 0.28, 0.28, 0.22, 0.22, 0.26, rimDark, { sides: 6 });
    envB.prism(bx, 0.26, bz, 0.16, 0.16, 0.14, 0.14, 0.08, [0.96, 0.82, 0.42], { sides: 6, unlit: 1 });
  }

  // Manchas de neve/geada + lagoas congeladas ao redor (Y separados para zero z-fighting)
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + detRand(i * 17) * 0.18;
    const dist = radius + 2.8 + detRand(i * 19) * 8.5;
    const rx = 1.4 + detRand(i * 23) * 1.8;
    const rz = 1.1 + detRand(i * 29) * 1.4;
    envB.prism(
      Math.cos(a) * dist,
      -0.798 + (i % 3) * 0.008,
      Math.sin(a) * dist,
      rx,
      rz,
      rx * 0.9,
      rz * 0.9,
      0.025,
      i % 2 === 0 ? snowPatchA : snowPatchB,
      { sides: 7 },
    );
  }
  const ponds: Array<[number, number, number, number]> = [
    [-16.5, -14.0, 2.8, 1.9],
    [15.8, -14.8, 3.0, 2.0],
    [-19.2, 5.2, 2.3, 1.7],
    [18.8, 7.6, 2.6, 1.8],
    [-6.2, 18.8, 2.8, 1.6],
    [7.4, 19.2, 3.1, 1.7],
  ];
  for (const [px, pz, rx, rz] of ponds) {
    buildGlacialPond(envB, px, -0.78, pz, rx, rz);
  }

  // Anel de pinheiros 3-cones do Bosque da Vigília (mais denso ao fundo e laterais, aberto na frente)
  const treeCount = 42;
  for (let i = 0; i < treeCount; i++) {
    const a = (i / treeCount) * Math.PI * 2;
    // Deixa janela aberta na borda frontal (+Z) para a câmera nunca ficar obstruída
    if (Math.sin(a) > 0.72 && Math.abs(Math.cos(a)) < 0.55) continue;
    const ring = i % 2 === 0 ? 0 : 1;
    const dist = radius + 2.6 + ring * 3.4 + detRand(i * 41) * 1.6;
    const tx = Math.cos(a) * dist;
    const tz = Math.sin(a) * dist;
    const h = 2.6 + detRand(i * 47) * 1.7 + (Math.sin(a) < -0.2 ? 0.6 : 0);
    buildBosquePine(envB, tx, -0.80, tz, h);
  }

  // Arbustos com bagas rubi ao redor da borda externa da arena
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + 0.14;
    if (Math.sin(a) > 0.82 && Math.abs(Math.cos(a)) < 0.42) continue;
    const dist = radius + 1.85 + detRand(i * 61) * 0.9;
    buildBerryBush(envB, Math.cos(a) * dist, -0.80, Math.sin(a) * dist, 1.05 + detRand(i * 67) * 0.35, i);
  }

  // Animais low-poly do Bosque observando a arena
  buildLowPolyDeer(envB, -9.8, -0.80, -14.8, 0.52, true);
  buildLowPolyDeer(envB, 10.6, -0.80, -14.2, -0.48, false);
  buildLowPolyFox(envB, -16.6, -0.80, -2.4, 1.15);
  buildLowPolyFox(envB, 16.4, -0.80, 3.2, -1.25);
  buildLowPolyOwl(envB, -16.2, -0.80, 6.4);
  buildLowPolyOwl(envB, 15.8, -0.80, -6.8);

  const envGeo = envB.toGeometry();
  const envMesh = new THREE.Mesh(envGeo, envMat);
  group.add(envMesh);
  disposables.push(envGeo);

  // 2. Piso principal da arena: lajes quadradas cinza-azuladas com rejunte nítido (padrão Bosque da Vigília)
  const floorGeo = new THREE.CylinderGeometry(radius + 0.15, radius + 0.15, 0.08, 16);
  const fPos = floorGeo.attributes.position;
  const fUv = floorGeo.attributes.uv;
  const fCol = new Float32Array(fPos.count * 3);
  const fUnlit = new Float32Array(fPos.count);
  const fTeam = new Float32Array(fPos.count);
  for (let i = 0; i < fPos.count; i++) {
    const x = fPos.getX(i);
    const z = fPos.getZ(i);
    fUv.setXY(i, x / (radius * 2) + 0.5, z / (radius * 2) + 0.5);
    // Cinza-azulado claro das lajes do Bosque da Vigília
    fCol[i * 3] = 0.62;
    fCol[i * 3 + 1] = 0.74;
    fCol[i * 3 + 2] = 0.79;
  }
  floorGeo.setAttribute('color', new THREE.BufferAttribute(fCol, 3));
  floorGeo.setAttribute('aUnlit', new THREE.BufferAttribute(fUnlit, 1));
  floorGeo.setAttribute('aTeam', new THREE.BufferAttribute(fTeam, 1));
  fUv.needsUpdate = true;
  const floorMesh = new THREE.Mesh(floorGeo, arenaFloorMat);
  floorMesh.position.y = -0.02;
  group.add(floorMesh);
  disposables.push(floorGeo);

  // 3. Instanced meshes para os pontos de encontro (lajes, molduras, pães, baús, púlpitos, bandeiras)
  const spotRimGeo = buildSpotRimGeo();
  const spotSlabGeo = buildSpotSlabGeo();
  const breadGeo = buildBreadLoafGeo();
  const chestGeo = buildGoldChestGeo();
  const podiumGeo = buildPodiumGeo();
  const poleGeo = buildFlagPoleGeo();
  const clothGeo = buildFlagClothGeo();
  const shadowGeo = createContactShadowDiscGeo();
  const shadowMat = createContactShadowMaterial();

  const mkInst = (geo: THREE.BufferGeometry, mat: THREE.Material, max: number) => {
    const m = new THREE.InstancedMesh(geo, mat, max);
    m.count = 0;
    m.frustumCulled = false;
    for (let i = 0; i < max; i++) m.setColorAt(i, new THREE.Color(1, 1, 1));
    group.add(m);
    disposables.push(geo, m);
    return m;
  };

  const spotRimInst = mkInst(spotRimGeo, envMat, MAX_SPOTS);
  const spotSlabInst = mkInst(spotSlabGeo, spotSlabMat, MAX_SPOTS);
  const breadInst = mkInst(breadGeo, propMat, MAX_SPOTS * 2);
  const chestInst = mkInst(chestGeo, propMat, MAX_SPOTS * 2);
  const podiumInst = mkInst(podiumGeo, propMat, MAX_SPOTS);
  const poleInst = mkInst(poleGeo, propMat, MAX_SPOTS);
  const clothInst = mkInst(clothGeo, propMat, MAX_SPOTS);
  const spotShadowInst = mkInst(shadowGeo, shadowMat, MAX_SPOTS * 2);
  disposables.push(shadowMat);

  // 4. Palácio Cívico central para o cenário Política
  const palaceGroup = new THREE.Group();
  palaceGroup.visible = false;
  const palaceGeo = buildCivicPalaceGeometry();
  const palaceMesh = new THREE.Mesh(palaceGeo, propMat);
  palaceGroup.add(palaceMesh);

  const palaceFlagB = new LowPolyBuilder();
  palaceFlagB.box(0.55, 3.15, -0.15, 1.05, 0.56, 0.06, [1, 1, 1]);
  const palaceFlagGeo = palaceFlagB.toGeometry();
  const palaceFlagMat = new THREE.MeshBasicMaterial({ color: 0x6b8594, toneMapped: false });
  const palaceFlagMesh = new THREE.Mesh(palaceFlagGeo, palaceFlagMat);
  palaceGroup.add(palaceFlagMesh);
  palaceGroup.position.set(0, 0.02, 0);
  group.add(palaceGroup);
  disposables.push(palaceGeo, palaceFlagGeo, palaceFlagMat);

  const spots: FoodSpotVisual[] = [];
  let activeScenario: ScenarioId = 'food-dilemma';
  let lastElapsed = 0;

  const dummy = new THREE.Object3D();
  const tmpCol = new THREE.Color();
  const neutralSlabCol = new THREE.Color(0.56, 0.69, 0.76);
  const itemPoses: Array<{
    left: { dx: number; dy: number; dz: number; s: number; r: number };
    right: { dx: number; dy: number; dz: number; s: number; r: number };
  }> = [];

  const syncItemMeshes = () => {
    const isFood = activeScenario === 'food-dilemma';
    const isChest = activeScenario === 'economy-100' || activeScenario === 'politics';
    const isDebate = activeScenario === 'debate';
    const isTerr = activeScenario === 'territory';

    breadInst.visible = isFood;
    chestInst.visible = isChest;
    podiumInst.visible = isDebate;
    poleInst.visible = isTerr;
    clothInst.visible = isTerr;

    let shIdx = 0;
    if (isFood || isChest) {
      const target = isFood ? breadInst : chestInst;
      let cursor = 0;
      for (let i = 0; i < spots.length; i++) {
        const sp = spots[i];
        const ip = itemPoses[i];
        if (!ip) continue;
        // Item esquerdo e item direito sobre a laje
        for (const [side, offset] of [['left', -0.34], ['right', 0.34]] as const) {
          const p = ip[side];
          const sc = Math.max(0.01, p.s) * (isFood ? 1.15 : 0.92);
          dummy.position.set(sp.position.x + offset + p.dx, sp.position.y + 0.085 + p.dy, sp.position.z + p.dz);
          dummy.rotation.set(0, p.r + (side === 'left' ? 0.25 : -0.25), 0);
          dummy.scale.setScalar(sc);
          dummy.updateMatrix();
          target.setMatrixAt(cursor++, dummy.matrix);

          if (shIdx < MAX_SPOTS * 2) {
            dummy.position.set(sp.position.x + offset + p.dx + 0.05, sp.position.y + 0.086, sp.position.z + p.dz - 0.04);
            dummy.rotation.set(0, 0, 0);
            dummy.scale.set(sc * 0.65, 1, sc * 0.52);
            dummy.updateMatrix();
            spotShadowInst.setMatrixAt(shIdx++, dummy.matrix);
          }
        }
      }
      target.count = cursor;
      target.instanceMatrix.needsUpdate = true;
    } else if (isDebate) {
      for (let i = 0; i < spots.length; i++) {
        const sp = spots[i];
        dummy.position.set(sp.position.x, sp.position.y + 0.082, sp.position.z);
        dummy.rotation.set(0, Math.atan2(-sp.position.x, -sp.position.z), 0);
        dummy.scale.setScalar(1.0);
        dummy.updateMatrix();
        podiumInst.setMatrixAt(i, dummy.matrix);
      }
      podiumInst.count = spots.length;
      podiumInst.instanceMatrix.needsUpdate = true;
    } else if (isTerr) {
      for (let i = 0; i < spots.length; i++) {
        const sp = spots[i];
        const flag = sp.flag;
        const owned = Boolean(flag?.ownerColor);
        const raise = flag && owned ? Math.min(1, Math.max(0.05, (lastElapsed - flag.raiseStart) / 0.45)) : 0.01;
        dummy.position.set(sp.position.x, sp.position.y + 0.082, sp.position.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(owned ? 1 : 0.65);
        dummy.updateMatrix();
        poleInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(sp.position.x, sp.position.y + 0.082 - (1 - raise) * 0.85, sp.position.z);
        dummy.scale.set(owned ? 1 : 0.001, owned ? 1 : 0.001, owned ? 1 : 0.001);
        dummy.updateMatrix();
        clothInst.setMatrixAt(i, dummy.matrix);
        clothInst.setColorAt(i, tmpCol.set(flag?.ownerColor ?? NEUTRAL_OWNER_COLOR));
      }
      poleInst.count = spots.length;
      clothInst.count = spots.length;
      poleInst.instanceMatrix.needsUpdate = true;
      clothInst.instanceMatrix.needsUpdate = true;
      if (clothInst.instanceColor) clothInst.instanceColor.needsUpdate = true;
    }

    spotShadowInst.count = shIdx;
    spotShadowInst.instanceMatrix.needsUpdate = true;
  };

  const rebuildSpots = (count: number, scenario: ScenarioId) => {
    activeScenario = scenario;
    const clamped = Math.min(MAX_SPOTS, Math.max(1, count));
    const isPolitics = scenario === 'politics';
    palaceGroup.visible = isPolitics;

    const positions = computeSpotPositions(clamped, radius - 2.35, isPolitics ? 3.5 : 0.8);
    spots.length = 0;
    itemPoses.length = 0;

    for (let i = 0; i < positions.length; i++) {
      const p = positions[i];
      p.y = getGroundY(p.x, p.z);
      spots.push({
        index: i,
        position: p,
        baseScaleLeft: 1,
        baseScaleRight: 1,
        flag: { ownerColor: null, raiseStart: -10 },
      });
      itemPoses.push({
        left: { dx: 0, dy: 0, dz: 0, s: 1, r: 0 },
        right: { dx: 0, dy: 0, dz: 0, s: 1, r: 0 },
      });

      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      spotRimInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + 0.004, p.z);
      dummy.updateMatrix();
      spotSlabInst.setMatrixAt(i, dummy.matrix);
      spotSlabInst.setColorAt(i, neutralSlabCol);
    }

    spotRimInst.count = spots.length;
    spotSlabInst.count = spots.length;
    spotRimInst.instanceMatrix.needsUpdate = true;
    spotSlabInst.instanceMatrix.needsUpdate = true;
    if (spotSlabInst.instanceColor) spotSlabInst.instanceColor.needsUpdate = true;

    syncItemMeshes();
  };

  const setSpotItemPose = (
    spotIndex: number,
    side: 'left' | 'right',
    dx: number,
    dy: number,
    dz: number,
    scale: number,
    rotY = 0,
  ) => {
    const ip = itemPoses[spotIndex];
    if (!ip) return;
    ip[side].dx = dx;
    ip[side].dy = dy;
    ip[side].dz = dz;
    ip[side].s = scale;
    ip[side].r = rotY;
  };

  const setSpotOwners = (colors: Array<string | null>, animate: boolean) => {
    for (let i = 0; i < spots.length; i++) {
      const col = colors[i] ?? null;
      const fl = spots[i].flag;
      if (fl && fl.ownerColor !== col) {
        fl.ownerColor = col;
        fl.raiseStart = animate ? lastElapsed : -10;
      }
      if (col) {
        spotSlabInst.setColorAt(i, arenaSlabTint(col, 0.08));
      } else {
        spotSlabInst.setColorAt(i, neutralSlabCol);
      }
    }
    if (spotSlabInst.instanceColor) spotSlabInst.instanceColor.needsUpdate = true;
    syncItemMeshes();
  };

  const setPalaceColor = (color: string | null) => {
    palaceFlagMat.color.set(color ?? NEUTRAL_OWNER_COLOR);
  };

  const setSpotLevels = (levels: number[]) => {
    for (let i = 0; i < spots.length; i++) {
      const lv = levels[i] ?? 1;
      const scale = Math.max(0.35, Math.min(1.25, lv));
      spots[i].baseScaleLeft = scale;
      spots[i].baseScaleRight = scale;
    }
  };

  const setDetailLevel = (_level: 'baixa' | 'media' | 'alta') => {
    // Geometria 100% low-poly leve roda liso em qualquer qualidade
  };

  const update = (elapsed: number) => {
    lastElapsed = elapsed;
    if (activeScenario === 'territory') syncItemMeshes();
  };

  const dispose = () => {
    for (const d of disposables) d.dispose();
  };

  return {
    group,
    radius,
    spots,
    centerAnchor: new THREE.Vector3(0, 3.6, 0),
    getGroundY,
    rebuildSpots,
    setSpotItemPose,
    commitSpotItems: syncItemMeshes,
    setSpotOwners,
    setPalaceColor,
    setSpotLevels,
    setDetailLevel,
    update,
    dispose,
  };
}
