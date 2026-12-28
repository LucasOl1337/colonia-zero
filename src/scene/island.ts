/**
 * Arena 1:1 no padrão MustacheAI · Bosque da Vigília (DIR-05), adaptada para os cenários
 * da Ilha do Colônia Zero (Cooperação, Economia, Domínio, Debate, Política):
 *  - Tabuleiro retangular unificado de 15 × 11 lajes chanfradas reais (`1,412 × 0,12 × 1,412`,
 *    passo `1,44`, rejunte escuro entre cada casa, atlas alternado `tex 2` / `tex 3`), apoiado
 *    em dupla borda de pedra e gelo (`borda` + `gelo`), SEM caixas cinzas soltas por cima.
 *  - Entorno denso 100% de ponta a ponta da tela (zero céu vazio): clareira nevada, manchas de
 *    gelo texturizadas (`tex 3`), 8 lagoas congeladas, 64+ pinheiros 3-cones texturizados (`tex 7` + `tex 3`),
 *    22 arbustos com bagas rubi, cervos, raposas, corujas no toco e coelhos!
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
  buildLowPolyRabbit,
  buildSnowPatch,
  createArenaMaterial,
  createContactShadowDiscGeo,
  createContactShadowMaterial,
  vividTeamColor,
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
  tileIndices: number[];
}

export interface IslandBundle {
  group: THREE.Group;
  radius: number;
  spots: FoodSpotVisual[];
  centerAnchor: THREE.Vector3;
  getGroundY: (x: number, z: number) => number;
  perimeterPosition: (index: number, total: number) => THREE.Vector3;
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
const COLS = 15;
const ROWS = 11;
const PASSO = 1.44;
const BOARD_W = COLS * PASSO; // 21.6
const BOARD_D = ROWS * PASSO; // 15.84
const TOTAL_TILES = COLS * ROWS;
const MAX_SPOTS = 80;

function tileWorld(gx: number, gz: number): [number, number] {
  return [(gx - (COLS - 1) / 2) * PASSO, (gz - (ROWS - 1) / 2) * PASSO];
}

function detRand(seed: number): number {
  let n = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Mantém assinatura exportada para compatibilidade; distribui pontos centralizados nas casas reais da arena. */
export function computeSpotPositions(count: number, _maxRadius: number, innerRadius = 0): THREE.Vector3[] {
  const candidates: Array<{ x: number; z: number; gx: number; gz: number }> = [];
  for (let gz = 1; gz < ROWS - 1; gz++) {
    for (let gx = 1; gx < COLS - 1; gx++) {
      const [x, z] = tileWorld(gx, gz);
      if (innerRadius > 0 && Math.hypot(x, z) < innerRadius) continue;
      candidates.push({ x, z, gx, gz });
    }
  }
  const n = Math.min(candidates.length, Math.max(1, count));
  const out: THREE.Vector3[] = [];
  const step = candidates.length / n;
  for (let i = 0; i < n; i++) {
    const c = candidates[Math.min(candidates.length - 1, Math.floor((i + 0.5) * step))];
    out.push(new THREE.Vector3(c.x, 0.006, c.z));
  }
  return out;
}

/** Laje individual 1:1 do MustacheAI (`1,412 × 0,12 × 1,412`), camada `tex 2` ou `tex 3`. */
function buildTileSlabGeo(texLayer: 2 | 3): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  b.box(0, -0.115, 0, 1.412, 0.12, 1.412, [1, 1, 1], { tex: texLayer });
  return b.toGeometry();
}

/** Barra indicadora frontal da laje conquistada (1:1 de `render.mjs`: `0,58 × 0,008 × 0,058` em `z + 0,52`). */
function buildTileBarGeo(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  b.box(0, 0.008, 0.52, 0.58, 0.012, 0.068, [1, 1, 1], { tex: 0, team: 1 });
  return b.toGeometry();
}

function buildBreadLoafGeo(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const crust: RGB = [0.89, 0.61, 0.24];
  const top: RGB = [0.96, 0.78, 0.42];
  const score: RGB = [0.68, 0.42, 0.14];
  const tray: RGB = [0.45, 0.34, 0.24];
  b.box(0, 0.0, 0, 0.56, 0.04, 0.38, tray, { tex: 1 });
  b.prism(0, 0.04, 0, 0.25, 0.16, 0.21, 0.13, 0.18, crust, { tex: 9, sides: 6 });
  b.prism(0, 0.22, 0, 0.21, 0.13, 0.12, 0.08, 0.07, top, { tex: 9, sides: 6 });
  b.box(-0.06, 0.27, 0, 0.03, 0.03, 0.14, score, { tex: 9 });
  b.box(0.06, 0.27, 0, 0.03, 0.03, 0.14, score, { tex: 9 });
  return b.toGeometry();
}

function buildGoldChestGeo(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const iron: RGB = [0.24, 0.28, 0.32];
  const gold: RGB = [0.98, 0.80, 0.26];
  b.crate(0, 0.0, 0, 0.52, 0.38, 0.28, true);
  b.box(0, 0.16, 0.19, 0.10, 0.10, 0.04, iron, { tex: 1 });
  b.prism(-0.10, 0.22, 0, 0.11, 0.09, 0.08, 0.07, 0.14, gold, { tex: 1, sides: 4, rotY: Math.PI / 4 });
  b.prism(0.10, 0.22, 0.02, 0.11, 0.09, 0.08, 0.07, 0.16, gold, { tex: 1, sides: 4, rotY: Math.PI / 4 });
  b.prism(0.0, 0.32, -0.02, 0.10, 0.08, 0.07, 0.06, 0.12, gold, { tex: 1, sides: 4, rotY: Math.PI / 4 });
  return b.toGeometry();
}

function buildPodiumGeo(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const stone: RGB = [0.74, 0.77, 0.78];
  const iron: RGB = [0.24, 0.30, 0.35];
  const amber: RGB = [0.96, 0.62, 0.28];
  b.box(0, 0.0, 0, 0.66, 0.14, 0.54, iron, { tex: 1 });
  b.box(0, 0.14, 0, 0.46, 0.58, 0.38, stone, { tex: 2 });
  b.box(0, 0.72, 0.02, 0.58, 0.09, 0.46, iron, { tex: 1 });
  b.taper([0, 0.80, 0.10], [0, 0.98, 0.14], 0.024, 0.024, iron, { tex: 1, sides: 5 });
  b.box(0, 0.98, 0.15, 0.09, 0.09, 0.09, amber, { tex: 8.30 });
  return b.toGeometry();
}

function buildFlagPoleGeo(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const iron: RGB = [0.26, 0.31, 0.36];
  const gold: RGB = [0.96, 0.78, 0.28];
  b.prism(0, 0.0, 0, 0.20, 0.20, 0.14, 0.14, 0.12, iron, { tex: 1, sides: 6 });
  b.taper([0, 0.12, 0], [0, 1.50, 0], 0.04, 0.03, iron, { tex: 1, sides: 6 });
  b.prism(0, 1.50, 0, 0.08, 0.08, 0.02, 0.02, 0.13, gold, { tex: 1, sides: 6 });
  return b.toGeometry();
}

function buildFlagClothGeo(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  b.box(0.34, 1.08, 0, 0.68, 0.38, 0.05, [1, 1, 1], { tex: 9, team: 1 });
  return b.toGeometry();
}

export function createIslandDiorama(_textures: TextureBundle): IslandBundle {
  const radius = 11.5;
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const getGroundY = (_x: number, _z: number): number => 0.008;

  // Posiciona agentes em repouso ao longo das 4 bordas internas do tabuleiro retangular 15 × 11
  const perimeterPosition = (index: number, total: number): THREE.Vector3 => {
    const hw = BOARD_W / 2 - 0.85;
    const hd = BOARD_D / 2 - 0.85;
    const perim = 2 * (hw * 2 + hd * 2);
    const d = ((index + 0.5) / Math.max(1, total)) * perim;
    let x = 0, z = 0;
    if (d < hw * 2) {
      x = -hw + d; z = -hd;
    } else if (d < hw * 2 + hd * 2) {
      x = hw; z = -hd + (d - hw * 2);
    } else if (d < hw * 4 + hd * 2) {
      x = hw - (d - (hw * 2 + hd * 2)); z = hd;
    } else {
      x = -hw; z = hd - (d - (hw * 4 + hd * 2));
    }
    return new THREE.Vector3(x, 0.008, z);
  };

  // Materiais 1:1 do MustacheAI Bosque da Vigília (atlas completo + vinheta `acabamento`)
  const envMat = createArenaMaterial({ fogNear: 30, fogFar: 82 });
  const tileMat = createArenaMaterial({ useInstanceColor: true, tintAll: true, fogNear: 30, fogFar: 82 });
  const propMat = createArenaMaterial({ isActor: true, useInstanceColor: true, tintAll: false, fogNear: 28, fogFar: 78 });
  disposables.push(envMat, tileMat, propMat);

  // 1. Entorno 1:1 `bosque.mjs` preenchendo 100% da tela de ponta a ponta (zero céu vazio!)
  const envB = new LowPolyBuilder();
  const solo: RGB = [0.88, 0.90, 0.93];
  const borda: RGB = [0.30, 0.42, 0.49];
  const gelo: RGB = [0.49, 0.63, 0.74];
  const junta: RGB = [0.10, 0.15, 0.18];

  // Chão amplo da clareira nevada (`tex 8` fosco, igual `bosque.mjs`)
  envB.box(0, -1.24, 0, 220, 0.44, 220, solo, { tex: 8 });

  // Base dupla de pedra escura e gelo sob o tabuleiro retangular 15 × 11 (1:1 com `bosque.mjs`)
  envB.box(0, -0.82, 0, BOARD_W + 1.10, 0.68, BOARD_D + 1.10, borda, { tex: 2, u: 8, v: 6 });
  envB.box(0, -0.78, 0, BOARD_W + 0.64, 0.66, BOARD_D + 0.64, gelo, { tex: 2, u: 8, v: 6 });
  // Fundo de rejunte escuro bem abaixo dos vãos entre as 165 lajes
  envB.box(0, -0.16, 0, BOARD_W + 0.14, 0.045, BOARD_D + 0.14, junta, { tex: 0 });

  // Manchas de neve e geada texturizadas (`tex 3`) nas laterais, fundo e frente — alturas separadas (zero z-fighting)
  const hw = BOARD_W / 2;
  const hd = BOARD_D / 2;
  for (let i = 0; i < 16; i++) {
    for (const side of [-1, 1]) {
      const x = side * (hw + 2.2 + (i % 3) * 1.45);
      const z = -hd - 3.0 + i * 1.75;
      buildSnowPatch(envB, x, -0.795 + (i % 2) * 0.006, z, 1.05 + (i % 4) * 0.22, 0.80 + (i % 3) * 0.28, i % 3 !== 0);
    }
  }
  for (let i = 0; i < 12; i++) {
    const x = -hw - 1.5 + i * 2.25;
    buildSnowPatch(envB, x, -0.794 + (i % 2) * 0.006, hd + 2.2 + (i % 2) * 1.2, 1.25, 0.85, i % 2 === 0);
    buildSnowPatch(envB, x, -0.792 + (i % 2) * 0.006, -hd - 2.4 - (i % 2) * 1.4, 1.30, 0.90, i % 2 === 1);
  }

  // 8 lagoas congeladas em 3 degraus (`neve` / `lago` / `gelo`, `tex 3`)
  const ponds: Array<[number, number, number, number]> = [
    [-5.4, hd + 3.1, 2.5, 1.35],
    [5.8, hd + 3.6, 2.9, 1.50],
    [-1.2, -hd - 4.2, 2.6, 1.30],
    [hw + 3.2, -3.4, 1.45, 2.2],
    [-hw - 3.4, 2.6, 1.50, 2.1],
    [hw + 3.8, 5.4, 1.85, 1.45],
    [-hw - 3.6, -6.2, 1.95, 1.45],
    [7.8, -hd - 3.4, 2.2, 1.25],
  ];
  for (const [px, pz, rx, rz] of ponds) {
    buildGlacialPond(envB, px, -0.782, pz, rx, rz);
  }

  // Floresta densa de pinheiros 3-cones do Bosque da Vigília (3 fileiras ao fundo + flancos fechados + cantos frontais!)
  for (let i = 0; i < 24; i++) {
    const x = -18.0 + i * 1.56;
    const row = i % 3;
    buildBosquePine(envB, x, -0.86, -hd - 2.1 - row * 1.65, 2.7 + ((i * 7) % 5) * 0.45);
  }
  for (let i = 0; i < 12; i++) {
    for (const side of [-1, 1]) {
      const x = side * (hw + 2.3 + (i % 3) * 1.55);
      const z = -hd - 0.5 + i * 2.15;
      buildBosquePine(envB, x, -0.86, z, 2.4 + ((i * 5) % 4) * 0.42);
    }
  }
  // Pinheiros nos cantos e margens inferiores (equilibram o enquadramento sem tampar o tabuleiro)
  for (const [px, pz, h] of [
    [-hw - 1.8, hd + 3.4, 2.2], [hw + 1.9, hd + 3.1, 2.4],
    [-hw - 4.2, hd + 4.8, 2.7], [hw + 4.4, hd + 4.5, 2.8],
    [hw + 5.8, hd + 1.8, 2.6], [hw + 7.2, hd + 3.9, 3.0],
    [-hw - 6.0, hd + 2.0, 2.5], [hw + 2.8, hd + 5.4, 2.6],
    [-hw - 2.6, hd + 5.6, 2.4],
  ]) {
    buildBosquePine(envB, px, -0.86, pz, h);
  }

  // 22 arbustos com bagas rubi ao redor de toda a borda da arena
  const bushPos: Array<[number, number, number, number]> = [
    [-hw - 1.3, -hd + 0.4, 1.1, 0], [hw + 1.3, -hd + 0.6, 1.1, 1],
    [-7.4, -hd - 1.25, 1.15, 1], [-2.2, -hd - 1.35, 1.05, 0], [3.0, -hd - 1.30, 1.15, 1], [8.2, -hd - 1.25, 1.05, 0],
    [-hw - 1.45, -4.4, 1.05, 1], [hw + 1.45, -3.6, 1.08, 0],
    [-hw - 1.5, 0.5, 1.12, 0], [hw + 1.5, 1.0, 1.10, 1],
    [-hw - 1.4, 5.2, 1.04, 1], [hw + 1.4, 5.4, 1.06, 0],
    [-hw - 0.9, hd + 1.35, 1.0, 0], [hw + 0.9, hd + 1.35, 1.0, 1],
    [-3.2, hd + 1.55, 0.95, 1], [3.4, hd + 1.55, 0.95, 0],
  ];
  for (const [bx, bz, esc, v] of bushPos) buildBerryBush(envB, bx, -0.82, bz, esc, v);

  // Fauna low-poly do Bosque (`tex 7` pelo) ao redor da clareira
  buildLowPolyDeer(envB, -5.2, -0.80, -hd - 1.55, 0.48, true);
  buildLowPolyDeer(envB, 5.6, -0.80, -hd - 1.50, -0.52, false);
  buildLowPolyFox(envB, -hw - 1.55, -0.80, -1.8, 1.18);
  buildLowPolyFox(envB, hw + 1.55, -0.80, 2.8, -1.25);
  buildLowPolyOwl(envB, -hw - 1.65, -0.80, 3.2);
  buildLowPolyOwl(envB, 0.6, -0.80, -hd - 1.45);
  buildLowPolyRabbit(envB, -hw - 1.35, -0.80, 6.8, 0.92);
  buildLowPolyRabbit(envB, hw + 1.40, -0.80, -5.4, -1.05);

  const envGeo = envB.toGeometry();
  group.add(new THREE.Mesh(envGeo, envMat));
  disposables.push(envGeo);

  // 2. As 165 lajes reais da arena em xadrez `tex 2` / `tex 3` (1:1 com `bosque.mjs`!)
  const tileGeoA = buildTileSlabGeo(2);
  const tileGeoB = buildTileSlabGeo(3);
  const countA = Math.ceil(TOTAL_TILES / 2);
  const countB = Math.floor(TOTAL_TILES / 2);

  const tileInstA = new THREE.InstancedMesh(tileGeoA, tileMat, countA);
  const tileInstB = new THREE.InstancedMesh(tileGeoB, tileMat, countB);
  tileInstA.frustumCulled = false;
  tileInstB.frustumCulled = false;
  group.add(tileInstA, tileInstB);
  disposables.push(tileGeoA, tileGeoB, tileInstA, tileInstB);

  // Barra indicadora frontal das lajes conquistadas (1:1 `render.mjs`)
  const barGeo = buildTileBarGeo();
  const barInst = new THREE.InstancedMesh(barGeo, propMat, TOTAL_TILES);
  barInst.count = 0;
  barInst.frustumCulled = false;
  group.add(barInst);
  disposables.push(barGeo, barInst);

  // Mapeia cada casa (0..164) ao seu mesh A/B + índice + cor neutra variada 1:1 do Bosque
  const tileSlot: Array<{ mesh: THREE.InstancedMesh; idx: number; neutral: THREE.Color; wx: number; wz: number }> = [];
  const dummy = new THREE.Object3D();
  let ia = 0, ib = 0;
  for (let gz = 0; gz < ROWS; gz++) {
    for (let gx = 0; gx < COLS; gx++) {
      const [wx, wz] = tileWorld(gx, gz);
      const parity = (gx + gz) & 1;
      const mesh = parity === 0 ? tileInstA : tileInstB;
      const idx = parity === 0 ? ia++ : ib++;
      const v = 0.59 + 0.024 * ((gx * 3 + gz * 19) % 7);
      // Cor neutra exata das lajes do Bosque da Vigília (`[v * 0.92, v * 1.10, v * 1.14]`)
      const neutral = new THREE.Color(v * 0.92, v * 1.10, v * 1.14);
      dummy.position.set(wx, 0, wz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(idx, dummy.matrix);
      mesh.setColorAt(idx, neutral);
      tileSlot.push({ mesh, idx, neutral, wx, wz });
    }
  }
  tileInstA.instanceMatrix.needsUpdate = true;
  tileInstB.instanceMatrix.needsUpdate = true;
  if (tileInstA.instanceColor) tileInstA.instanceColor.needsUpdate = true;
  if (tileInstB.instanceColor) tileInstB.instanceColor.needsUpdate = true;

  // 3. Props 3D low-poly nos pontos de encontro (pães, baús, púlpitos, bandeiras)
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

  const breadInst = mkInst(breadGeo, propMat, MAX_SPOTS * 2);
  const chestInst = mkInst(chestGeo, propMat, MAX_SPOTS * 2);
  const podiumInst = mkInst(podiumGeo, propMat, MAX_SPOTS);
  const poleInst = mkInst(poleGeo, propMat, MAX_SPOTS);
  const clothInst = mkInst(clothGeo, propMat, MAX_SPOTS);
  const spotShadowInst = mkInst(shadowGeo, shadowMat, MAX_SPOTS * 2);
  disposables.push(shadowMat);

  // 4. Palácio Cívico (SENADO) no centro do tabuleiro para o cenário Política
  const palaceGroup = new THREE.Group();
  palaceGroup.visible = false;
  const palaceGeo = buildCivicPalaceGeometry();
  palaceGroup.add(new THREE.Mesh(palaceGeo, propMat));
  const palaceFlagB = new LowPolyBuilder();
  palaceFlagB.box(0.55, 3.05, -0.15, 1.05, 0.56, 0.06, [1, 1, 1], { tex: -1 });
  const palaceFlagGeo = palaceFlagB.toGeometry();
  const palaceFlagMat = new THREE.MeshBasicMaterial({ color: 0x6b8594, toneMapped: false });
  palaceGroup.add(new THREE.Mesh(palaceFlagGeo, palaceFlagMat));
  palaceGroup.position.set(0, 0.008, -0.72);
  group.add(palaceGroup);
  disposables.push(palaceGeo, palaceFlagGeo, palaceFlagMat);

  const spots: FoodSpotVisual[] = [];
  let activeScenario: ScenarioId = 'food-dilemma';
  let lastElapsed = 0;
  const tmpCol = new THREE.Color();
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
        for (const [side, offset] of [['left', -0.32], ['right', 0.32]] as const) {
          const p = ip[side];
          const sc = Math.max(0.01, p.s) * (isFood ? 1.05 : 0.90);
          dummy.position.set(sp.position.x + offset + p.dx, 0.01 + p.dy, sp.position.z + p.dz);
          dummy.rotation.set(0, p.r + (side === 'left' ? 0.2 : -0.2), 0);
          dummy.scale.setScalar(sc);
          dummy.updateMatrix();
          target.setMatrixAt(cursor++, dummy.matrix);
          if (shIdx < MAX_SPOTS * 2) {
            dummy.position.set(sp.position.x + offset + p.dx + 0.06, 0.014, sp.position.z + p.dz - 0.04);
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
        dummy.position.set(sp.position.x, 0.01, sp.position.z);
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
        dummy.position.set(sp.position.x, 0.01, sp.position.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(owned ? 0.92 : 0.55);
        dummy.updateMatrix();
        poleInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(sp.position.x, 0.01 - (1 - raise) * 0.78, sp.position.z);
        dummy.scale.set(owned ? 0.92 : 0.001, owned ? 0.92 : 0.001, owned ? 0.92 : 0.001);
        dummy.updateMatrix();
        clothInst.setMatrixAt(i, dummy.matrix);
        clothInst.setColorAt(i, tmpCol.copy(flag?.ownerColor ? vividTeamColor(flag.ownerColor) : tmpCol.set(NEUTRAL_OWNER_COLOR)));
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

  const resetAllTilesNeutral = () => {
    for (const s of tileSlot) s.mesh.setColorAt(s.idx, s.neutral);
    if (tileInstA.instanceColor) tileInstA.instanceColor.needsUpdate = true;
    if (tileInstB.instanceColor) tileInstB.instanceColor.needsUpdate = true;
    barInst.count = 0;
  };

  const rebuildSpots = (count: number, scenario: ScenarioId) => {
    activeScenario = scenario;
    const isPolitics = scenario === 'politics';
    palaceGroup.visible = isPolitics;
    resetAllTilesNeutral();

    // Escolhe posições bem distribuídas sobre a grade real 15 × 11 (2 passos de folga quando couber)
    const candidates: Array<{ tileIdx: number; wx: number; wz: number }> = [];
    for (let gz = 1; gz < ROWS - 1; gz++) {
      for (let gx = 1; gx < COLS - 1; gx++) {
        const tileIdx = gz * COLS + gx;
        const [wx, wz] = tileWorld(gx, gz);
        if (isPolitics && Math.abs(wx) < 2.4 && wz > -2.8 && wz < 1.8) continue;
        candidates.push({ tileIdx, wx, wz });
      }
    }

    const want = Math.min(MAX_SPOTS, Math.min(candidates.length, Math.max(1, count)));
    // Seleção espaçada por farthest-point sampling determinístico sobre a grade
    const chosen: Array<{ tileIdx: number; wx: number; wz: number }> = [];
    const used = new Set<number>();
    if (candidates.length > 0) {
      const first = Math.floor(detRand(want * 31 + 7) * candidates.length);
      chosen.push(candidates[first]);
      used.add(first);
      while (chosen.length < want) {
        let bestIdx = -1;
        let bestDist = -1;
        for (let i = 0; i < candidates.length; i++) {
          if (used.has(i)) continue;
          const c = candidates[i];
          let minD = Infinity;
          for (const ch of chosen) {
            const d = (c.wx - ch.wx) ** 2 + (c.wz - ch.wz) ** 2;
            if (d < minD) minD = d;
          }
          if (minD > bestDist) { bestDist = minD; bestIdx = i; }
        }
        if (bestIdx < 0) break;
        chosen.push(candidates[bestIdx]);
        used.add(bestIdx);
      }
    }

    // Mapeia cada uma das 165 lajes ao ponto mais próximo (Voronoi discreto sobre a grade 15 × 11!)
    // Assim em Domínio cada território pinta um bloco contínuo de lajes 1:1 com o MustacheAI Arena!
    const tileBuckets: number[][] = chosen.map(() => []);
    for (let ti = 0; ti < TOTAL_TILES; ti++) {
      const ts = tileSlot[ti];
      let best = 0, bestD = Infinity;
      for (let j = 0; j < chosen.length; j++) {
        const d = (ts.wx - chosen[j].wx) ** 2 + (ts.wz - chosen[j].wz) ** 2;
        if (d < bestD) { bestD = d; best = j; }
      }
      if (tileBuckets[best]) tileBuckets[best].push(ti);
    }

    spots.length = 0;
    itemPoses.length = 0;
    for (let i = 0; i < chosen.length; i++) {
      const c = chosen[i];
      spots.push({
        index: i,
        position: new THREE.Vector3(c.wx, 0.008, c.wz),
        baseScaleLeft: 1,
        baseScaleRight: 1,
        flag: { ownerColor: null, raiseStart: -10 },
        tileIndices: tileBuckets[i],
      });
      itemPoses.push({
        left: { dx: 0, dy: 0, dz: 0, s: 1, r: 0 },
        right: { dx: 0, dy: 0, dz: 0, s: 1, r: 0 },
      });
    }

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
    let bars = 0;
    for (let i = 0; i < spots.length; i++) {
      const sp = spots[i];
      const col = colors[i] ?? null;
      const fl = sp.flag;
      if (fl && fl.ownerColor !== col) {
        fl.ownerColor = col;
        fl.raiseStart = animate ? lastElapsed : -10;
      }
      const slabCol = col ? arenaSlabTint(col, 0.10) : null;
      const barCol = col ? vividTeamColor(col) : null;
      for (const ti of sp.tileIndices) {
        const ts = tileSlot[ti];
        if (!ts) continue;
        ts.mesh.setColorAt(ts.idx, slabCol ?? ts.neutral);
        if (barCol && bars < TOTAL_TILES) {
          dummy.position.set(ts.wx, 0, ts.wz);
          dummy.rotation.set(0, 0, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          barInst.setMatrixAt(bars, dummy.matrix);
          barInst.setColorAt(bars++, barCol);
        }
      }
    }
    if (tileInstA.instanceColor) tileInstA.instanceColor.needsUpdate = true;
    if (tileInstB.instanceColor) tileInstB.instanceColor.needsUpdate = true;
    barInst.count = bars;
    barInst.instanceMatrix.needsUpdate = true;
    if (barInst.instanceColor) barInst.instanceColor.needsUpdate = true;
    syncItemMeshes();
  };

  const setPalaceColor = (color: string | null) => {
    palaceFlagMat.color.copy(color ? vividTeamColor(color) : tmpCol.set(NEUTRAL_OWNER_COLOR));
  };

  const setSpotLevels = (levels: number[]) => {
    for (let i = 0; i < spots.length; i++) {
      const lv = levels[i] ?? 1;
      const scale = Math.max(0.45, Math.min(1.2, lv));
      spots[i].baseScaleLeft = scale;
      spots[i].baseScaleRight = scale;
    }
  };

  const setDetailLevel = (_level: 'baixa' | 'media' | 'alta') => {
    // 100% low-poly leve com atlas compartilhado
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
    centerAnchor: new THREE.Vector3(0, 3.6, -0.72),
    getGroundY,
    perimeterPosition,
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
