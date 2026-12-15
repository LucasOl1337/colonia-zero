import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ScenarioId } from '../engine/types';
import type { TextureBundle } from './textures';

/** Bandeira de território fincada num ponto (cenário de território). */
export interface SpotFlagVisual {
  banner: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  ownerColor: string | null;
  raiseStart: number;
  /** Sociedades: chão da parcela, tingido com a cor do dono. */
  pad?: THREE.MeshStandardMaterial;
}

export interface FoodSpotVisual {
  index: number;
  position: THREE.Vector3;
  group: THREE.Group;
  itemLeft: THREE.Mesh;
  itemRight: THREE.Mesh;
  flag?: SpotFlagVisual;
}

export interface IslandBundle {
  group: THREE.Group;
  radius: number;
  clouds: THREE.Group[];
  spots: FoodSpotVisual[];
  /** Centro do palácio (política) ou da ilha; usado para posicionar avisos de eventos. */
  centerAnchor: THREE.Vector3;
  rebuildSpots: (count: number, scenario: ScenarioId) => void;
  /** Território: cor do dono de cada ponto (null = neutro). `animate` ergue a bandeira que mudou de dono. */
  setSpotOwners: (colors: Array<string | null>, animate: boolean) => void;
  /** Política: cor do partido no poder na bandeira do palácio (null = sem governo). */
  setPalaceColor: (color: string | null) => void;
  /** Sociedades: tamanho dos recursos de cada parcela (fertilidade × solo, ~0–2). */
  setSpotLevels: (levels: number[]) => void;
  /** Animações contínuas (bandeiras, palácio); chamar a cada quadro. */
  update: (elapsed: number) => void;
  dispose: () => void;
}

export const NEUTRAL_OWNER_COLOR = '#9aa0a6';

function detRand(seed: number): number {
  let n = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Distributes N spots evenly across the circular meadow using Vogel's golden-angle spiral. */
export function computeSpotPositions(count: number, maxRadius: number, innerRadius = 0): THREE.Vector3[] {
  const positions: THREE.Vector3[] = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const inner2 = innerRadius * innerRadius;
  const span = Math.max(0, maxRadius * maxRadius - inner2);
  for (let i = 0; i < count; i++) {
    // Mesma área por ponto; com raio interno, abre uma praça livre no centro
    const r = Math.sqrt(inner2 + span * ((i + 0.65) / count));
    const theta = i * goldenAngle;
    positions.push(new THREE.Vector3(Math.cos(theta) * r, 0, Math.sin(theta) * r));
  }
  return positions;
}

export function createIslandDiorama(textures: TextureBundle): IslandBundle {
  const radius = 14.5;
  const group = new THREE.Group();

  // 1. Sculpted floating meadow top — ordered bottom-to-top so LatheGeometry normals face OUTWARD (+Y)!
  const topProfile: THREE.Vector2[] = [
    new THREE.Vector2(radius - 0.18, -0.78),
    new THREE.Vector2(radius + 0.08, -0.45),
    new THREE.Vector2(radius + 0.02, -0.14),
    new THREE.Vector2(radius - 0.45, 0.0),
    new THREE.Vector2(radius * 0.62, 0.02),
    new THREE.Vector2(0, 0.03),
  ];
  const topGeo = new THREE.LatheGeometry(topProfile, 84);
  topGeo.computeVertexNormals();
  // Planar top UV mapping for crisp, distortion-free meadow texture
  const posAttr = topGeo.attributes.position;
  const uvAttr = topGeo.attributes.uv;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    uvAttr.setXY(i, x / (radius * 2) + 0.5, z / (radius * 2) + 0.5);
  }
  uvAttr.needsUpdate = true;

  const grassMat = new THREE.MeshStandardMaterial({
    map: textures.grassMap,
    normalMap: textures.grassNormal,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughnessMap: textures.grassRoughness,
    roughness: 0.9,
    metalness: 0.0,
  });
  const meadowMesh = new THREE.Mesh(topGeo, grassMat);
  meadowMesh.receiveShadow = true;
  meadowMesh.castShadow = true;
  group.add(meadowMesh);

  // 2. Stratified soil & stone floating island underside — ordered bottom-to-top so normals face OUTWARD!
  const underProfile: THREE.Vector2[] = [
    new THREE.Vector2(0, -5.4),
    new THREE.Vector2(radius * 0.24, -5.05),
    new THREE.Vector2(radius * 0.56, -4.1),
    new THREE.Vector2(radius * 0.84, -2.75),
    new THREE.Vector2(radius - 0.5, -1.55),
    new THREE.Vector2(radius - 0.14, -0.68),
  ];
  const underGeo = new THREE.LatheGeometry(underProfile, 48);
  const uPos = underGeo.attributes.position;
  for (let i = 0; i < uPos.count; i++) {
    const x = uPos.getX(i);
    const y = uPos.getY(i);
    const z = uPos.getZ(i);
    const dist = Math.sqrt(x * x + z * z);
    if (dist > 0.25 && y < -0.8) {
      const ang = Math.atan2(z, x);
      const bump = 1 + Math.sin(ang * 7 + y * 0.85) * 0.032 + Math.cos(ang * 13 - y * 1.15) * 0.022;
      uPos.setXYZ(i, x * bump, y, z * bump);
    }
  }
  underGeo.computeVertexNormals();

  const cliffMat = new THREE.MeshStandardMaterial({
    map: textures.cliffMap,
    normalMap: textures.cliffNormal,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughness: 0.92,
    metalness: 0.03,
  });
  const cliffMesh = new THREE.Mesh(underGeo, cliffMat);
  cliffMesh.receiveShadow = true;
  cliffMesh.castShadow = true;
  group.add(cliffMesh);

  // 3. Organic grass blades scattered around the scenic outer rim (never forming an artificial spiral!)
  const bladeGeo = new THREE.ConeGeometry(0.065, 0.32, 4);
  bladeGeo.translate(0, 0.15, 0);
  const bladeMat = new THREE.MeshStandardMaterial({
    color: 0x60a842,
    roughness: 0.85,
  });
  const bladeCount = 360;
  const bladeInst = new THREE.InstancedMesh(bladeGeo, bladeMat, bladeCount);
  bladeInst.receiveShadow = true;
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  for (let i = 0; i < bladeCount; i++) {
    // Cluster 3 blades per tuft along outer rim
    const cluster = Math.floor(i / 3);
    const sub = i % 3;
    const ang = detRand(cluster * 17 + 1) * Math.PI * 2;
    const r = radius - 1.35 + detRand(cluster * 17 + 2) * 0.95;
    const jitterX = (detRand(i * 31 + 3) - 0.5) * 0.28;
    const jitterZ = (detRand(i * 31 + 4) - 0.5) * 0.28;
    dummy.position.set(Math.cos(ang) * r + jitterX, -0.02, Math.sin(ang) * r + jitterZ);
    dummy.rotation.set(
      (detRand(i * 31 + 5) - 0.5) * 0.35,
      ang + sub * 2.1,
      (detRand(i * 31 + 6) - 0.5) * 0.35,
    );
    const s = 0.65 + detRand(i * 31 + 7) * 0.65;
    dummy.scale.set(s, s * (0.8 + detRand(i * 31 + 8) * 0.55), s);
    dummy.updateMatrix();
    bladeInst.setMatrixAt(i, dummy.matrix);
    color.setHSL(0.265 + (detRand(i * 19) - 0.5) * 0.045, 0.48, 0.41 + detRand(i * 23) * 0.12);
    bladeInst.setColorAt(i, color);
  }
  bladeInst.instanceMatrix.needsUpdate = true;
  if (bladeInst.instanceColor) bladeInst.instanceColor.needsUpdate = true;
  group.add(bladeInst);

  // 4. Stylized miniature shrubs & smooth pebbles nestled around outer rim
  const bushGeo = new THREE.DodecahedronGeometry(0.38, 2);
  const bushMat = new THREE.MeshStandardMaterial({
    color: 0x4f9a3e,
    normalMap: textures.grassNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.88,
  });
  const bushCount = 18;
  const bushInst = new THREE.InstancedMesh(bushGeo, bushMat, bushCount);
  bushInst.castShadow = true;
  bushInst.receiveShadow = true;
  for (let i = 0; i < bushCount; i++) {
    const ang = (i / bushCount) * Math.PI * 2 + detRand(i * 41) * 0.22;
    const r = radius - 0.85 + detRand(i * 43) * 0.35;
    const s = 0.72 + detRand(i * 47) * 0.55;
    dummy.position.set(Math.cos(ang) * r, 0.14 * s, Math.sin(ang) * r);
    dummy.rotation.set(detRand(i * 53) * 0.4, ang, detRand(i * 59) * 0.4);
    dummy.scale.set(s * 1.15, s * 0.76, s);
    dummy.updateMatrix();
    bushInst.setMatrixAt(i, dummy.matrix);
    color.setHSL(0.275 + (detRand(i * 61) - 0.5) * 0.04, 0.48, 0.36 + detRand(i * 67) * 0.1);
    bushInst.setColorAt(i, color);
  }
  bushInst.instanceMatrix.needsUpdate = true;
  if (bushInst.instanceColor) bushInst.instanceColor.needsUpdate = true;
  group.add(bushInst);

  const pebbleGeo = new THREE.DodecahedronGeometry(0.22, 1);
  const pebbleMat = new THREE.MeshStandardMaterial({
    color: 0x9aa4ae,
    normalMap: textures.cliffNormal,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughness: 0.88,
  });
  const pebbleCount = 28;
  const pebbleInst = new THREE.InstancedMesh(pebbleGeo, pebbleMat, pebbleCount);
  pebbleInst.castShadow = true;
  pebbleInst.receiveShadow = true;
  for (let i = 0; i < pebbleCount; i++) {
    const ang = detRand(i * 71 + 9) * Math.PI * 2;
    const r = radius - 1.15 + detRand(i * 73 + 5) * 0.7;
    dummy.position.set(Math.cos(ang) * r, 0.03, Math.sin(ang) * r);
    dummy.rotation.set(i * 0.7, ang, i * 0.5);
    const sx = 0.65 + detRand(i * 79) * 0.75;
    dummy.scale.set(sx, sx * 0.48, sx * 0.85);
    dummy.updateMatrix();
    pebbleInst.setMatrixAt(i, dummy.matrix);
  }
  pebbleInst.instanceMatrix.needsUpdate = true;
  group.add(pebbleInst);

  // 5. Tiny meadow wildflowers along outer edge
  const flowerGeo = new THREE.SphereGeometry(0.075, 8, 8);
  const flowerMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.48 });
  const flowerCount = 30;
  const flowerInst = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount);
  const flowerPalette = ['#fff2a6', '#ffd1dc', '#ffffff', '#cde8ff'];
  for (let i = 0; i < flowerCount; i++) {
    const ang = detRand(i * 83 + 2) * Math.PI * 2;
    const r = radius - 1.45 + detRand(i * 89 + 4) * 0.9;
    dummy.position.set(Math.cos(ang) * r, 0.08, Math.sin(ang) * r);
    dummy.scale.set(1, 0.65, 1);
    dummy.rotation.set(0, ang, 0);
    dummy.updateMatrix();
    flowerInst.setMatrixAt(i, dummy.matrix);
    color.set(flowerPalette[i % flowerPalette.length]);
    flowerInst.setColorAt(i, color);
  }
  flowerInst.instanceMatrix.needsUpdate = true;
  if (flowerInst.instanceColor) flowerInst.instanceColor.needsUpdate = true;
  group.add(flowerInst);

  // 6. Volumetric stylized floating clouds framing the diorama
  const cloudMat = new THREE.MeshStandardMaterial({
    color: 0xfcfdff,
    roughness: 0.94,
    metalness: 0.0,
  });
  const puffGeo = new THREE.SphereGeometry(1, 16, 14);
  const clouds: THREE.Group[] = [];
  const cloudSpecs = [
    { x: -18.5, y: 1.8, z: -12, s: 1.65 },
    { x: 18.0, y: 2.5, z: -11.5, s: 1.8 },
    { x: -17.0, y: -2.2, z: 9.5, s: 1.3 },
    { x: 18.2, y: -1.4, z: 8.5, s: 1.4 },
    { x: 0.5, y: 3.4, z: -20.5, s: 2.0 },
  ];

  for (const spec of cloudSpecs) {
    const cloud = new THREE.Group();
    cloud.position.set(spec.x, spec.y, spec.z);
    cloud.userData = { baseX: spec.x, baseY: spec.y, baseZ: spec.z, phase: spec.x * 0.3 };
    const puffs = [
      [0, 0, 0, 1.3],
      [-1.15, -0.18, 0.2, 0.95],
      [1.15, -0.12, -0.15, 1.05],
      [0.45, 0.45, 0.2, 0.85],
      [-0.5, 0.38, -0.2, 0.78],
    ];
    for (const [px, py, pz, pr] of puffs) {
      const m = new THREE.Mesh(puffGeo, cloudMat);
      m.position.set(px * spec.s, py * spec.s, pz * spec.s);
      m.scale.set(pr * spec.s * 1.15, pr * spec.s * 0.78, pr * spec.s * 0.95);
      cloud.add(m);
    }
    group.add(cloud);
    clouds.push(cloud);
  }

  // 7. Dynamic spots container: the props on each spot depend on the scenario
  //    food-dilemma: 2 pães de queijo · economy/politics: coin stacks + market stall
  //    territory: supply crates + faction flag · debate: lectern pair
  const spotsGroup = new THREE.Group();
  group.add(spotsGroup);

  const padGeo = new THREE.CylinderGeometry(0.58, 0.66, 0.032, 24);
  const padMat = new THREE.MeshStandardMaterial({
    map: textures.spotMap,
    normalMap: textures.spotNormal,
    normalScale: new THREE.Vector2(0.75, 0.75),
    color: 0xc2d4a7,
    roughness: 0.96,
  });
  const tribunePadMat = new THREE.MeshStandardMaterial({
    map: textures.spotMap,
    normalMap: textures.spotNormal,
    normalScale: new THREE.Vector2(0.5, 0.5),
    color: 0xe7dcc8,
    roughness: 0.82,
  });

  const breadGeo = new THREE.SphereGeometry(0.19, 18, 14);
  breadGeo.scale(1.08, 0.84, 1.04);
  const breadMat = new THREE.MeshStandardMaterial({
    map: textures.breadMap,
    normalMap: textures.breadNormal,
    normalScale: new THREE.Vector2(1.15, 1.15),
    color: 0xf7d694,
    roughness: 0.64,
    metalness: 0.03,
  });

  const coinMat = new THREE.MeshStandardMaterial({
    map: textures.coinMap,
    normalMap: textures.coinNormal,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughness: 0.22,
    metalness: 0.86,
  });
  // Pilha de 4 moedas levemente desalinhadas, numa geometria só (1 draw call por pilha)
  const coinParts: THREE.BufferGeometry[] = [];
  for (let c = 0; c < 4; c++) {
    const g = new THREE.CylinderGeometry(0.2, 0.2, 0.066, 22).toNonIndexed();
    g.translate((detRand(c * 13 + 1) - 0.5) * 0.05, 0.033 + c * 0.07, (detRand(c * 13 + 2) - 0.5) * 0.05);
    coinParts.push(g);
  }
  const coinStackGeo = mergeGeometries(coinParts) ?? new THREE.CylinderGeometry(0.2, 0.2, 0.28, 22);
  for (const g of coinParts) g.dispose();

  const woodMat = new THREE.MeshStandardMaterial({ color: 0x9a6b43, roughness: 0.78, metalness: 0.02 });

  // Banca de feira: dois postes atrás do ponto + toldo listrado
  const stallParts: THREE.BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const post = new THREE.CylinderGeometry(0.035, 0.04, 1.46, 8).toNonIndexed();
    post.translate(side * 0.64, 0.73, -0.66);
    stallParts.push(post);
  }
  const shelf = new THREE.BoxGeometry(1.24, 0.05, 0.18).toNonIndexed();
  shelf.translate(0, 0.42, -0.66);
  stallParts.push(shelf);
  const stallFrameGeo = mergeGeometries(stallParts) ?? new THREE.BoxGeometry(0.1, 0.1, 0.1);
  for (const g of stallParts) g.dispose();
  const awningGeo = new THREE.BoxGeometry(1.42, 0.045, 0.62);
  awningGeo.rotateX(0.32);
  awningGeo.translate(0, 1.5, -0.6);
  const awningMat = new THREE.MeshStandardMaterial({ map: textures.awningMap, roughness: 0.7 });

  // Território: caixotes de suprimento + mastro com bandeira da facção dona
  const crateGeo = new THREE.BoxGeometry(0.2, 0.2, 0.2);
  crateGeo.translate(0, 0.1, 0);
  const poleParts: THREE.BufferGeometry[] = [];
  const poleStem = new THREE.CylinderGeometry(0.024, 0.03, 1.55, 8).toNonIndexed();
  poleStem.translate(0, 0.775, 0);
  poleParts.push(poleStem);
  const poleTip = new THREE.SphereGeometry(0.05, 10, 8).toNonIndexed();
  poleTip.translate(0, 1.58, 0);
  poleParts.push(poleTip);
  const poleGeo = mergeGeometries(poleParts) ?? new THREE.CylinderGeometry(0.024, 0.03, 1.55, 8);
  for (const g of poleParts) g.dispose();
  const poleMat = new THREE.MeshStandardMaterial({ color: 0xd9d4c7, roughness: 0.35, metalness: 0.55 });
  const bannerGeo = new THREE.PlaneGeometry(0.56, 0.34, 1, 1);
  bannerGeo.translate(0.29, 0, 0);

  // Debate: púlpito (coluna + tampo inclinado voltado para o orador)
  const lecternParts: THREE.BufferGeometry[] = [];
  const lecternBase = new THREE.BoxGeometry(0.22, 0.04, 0.22).toNonIndexed();
  lecternBase.translate(0, 0.02, 0);
  lecternParts.push(lecternBase);
  const lecternColumn = new THREE.BoxGeometry(0.11, 0.44, 0.11).toNonIndexed();
  lecternColumn.translate(0, 0.24, 0);
  lecternParts.push(lecternColumn);
  const lecternTop = new THREE.BoxGeometry(0.26, 0.035, 0.2).toNonIndexed();
  lecternTop.rotateX(0.42);
  lecternTop.translate(0, 0.48, 0);
  lecternParts.push(lecternTop);
  const lecternGeo = mergeGeometries(lecternParts) ?? new THREE.BoxGeometry(0.2, 0.5, 0.2);
  for (const g of lecternParts) g.dispose();
  const lecternMat = new THREE.MeshStandardMaterial({ color: 0x6b4a33, roughness: 0.55, metalness: 0.05 });

  // 8. Política: praça central com o palácio do governo e a bandeira do partido no poder
  const palace = new THREE.Group();
  palace.visible = false;
  group.add(palace);
  const marbleMat = new THREE.MeshStandardMaterial({ color: 0xf2eee6, roughness: 0.42, metalness: 0.04 });
  const domeMat = new THREE.MeshStandardMaterial({
    color: 0x5fb3a8,
    roughness: 0.3,
    metalness: 0.55,
  });
  const plazaGeo = new THREE.CylinderGeometry(2.25, 2.35, 0.05, 48);
  const plazaMat = new THREE.MeshStandardMaterial({
    map: textures.spotMap,
    color: 0xd8cfbf,
    roughness: 0.85,
  });
  const plaza = new THREE.Mesh(plazaGeo, plazaMat);
  plaza.position.y = 0.025;
  plaza.receiveShadow = true;
  palace.add(plaza);

  const palaceParts: THREE.BufferGeometry[] = [];
  const steps = new THREE.BoxGeometry(2.0, 0.16, 1.4).toNonIndexed();
  steps.translate(0, 0.08, 0);
  palaceParts.push(steps);
  const steps2 = new THREE.BoxGeometry(1.8, 0.12, 1.22).toNonIndexed();
  steps2.translate(0, 0.22, 0);
  palaceParts.push(steps2);
  const hall = new THREE.BoxGeometry(1.36, 0.78, 0.74).toNonIndexed();
  hall.translate(0, 0.67, -0.16);
  palaceParts.push(hall);
  for (let c = 0; c < 6; c++) {
    const col = new THREE.CylinderGeometry(0.055, 0.065, 0.8, 10).toNonIndexed();
    col.translate(-0.7 + c * 0.28, 0.68, 0.42);
    palaceParts.push(col);
  }
  const entablature = new THREE.BoxGeometry(1.62, 0.1, 1.12).toNonIndexed();
  entablature.translate(0, 1.13, 0.02);
  palaceParts.push(entablature);
  const pediment = new THREE.CylinderGeometry(0.34, 0.34, 1.6, 3, 1).toNonIndexed();
  pediment.rotateZ(Math.PI / 2);
  pediment.rotateX(-Math.PI / 2);
  pediment.scale(1, 0.62, 1.9);
  pediment.translate(0, 1.29, 0.02);
  palaceParts.push(pediment);
  const palaceBodyGeo = mergeGeometries(palaceParts) ?? new THREE.BoxGeometry(1.4, 1.2, 1);
  for (const g of palaceParts) g.dispose();
  const palaceBody = new THREE.Mesh(palaceBodyGeo, marbleMat);
  palaceBody.castShadow = true;
  palaceBody.receiveShadow = true;
  palace.add(palaceBody);

  const domeGeo = new THREE.SphereGeometry(0.36, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  const dome = new THREE.Mesh(domeGeo, domeMat);
  dome.position.set(0, 1.3, -0.16);
  dome.castShadow = true;
  palace.add(dome);

  const palacePole = new THREE.Mesh(poleGeo, poleMat);
  palacePole.position.set(0, 1.5, -0.16);
  palacePole.scale.setScalar(0.72);
  palace.add(palacePole);
  const palaceFlagMat = new THREE.MeshStandardMaterial({
    color: NEUTRAL_OWNER_COLOR,
    roughness: 0.62,
    side: THREE.DoubleSide,
  });
  const palaceFlag = new THREE.Mesh(bannerGeo, palaceFlagMat);
  palaceFlag.position.set(0, 2.45, -0.16);
  palaceFlag.scale.setScalar(0.9);
  palaceFlag.castShadow = true;
  palace.add(palaceFlag);

  const centerAnchor = new THREE.Vector3(0, 0, 0);
  const spots: FoodSpotVisual[] = [];
  let spotMaterials: THREE.Material[] = [];
  let lastElapsed = 0;
  let palaceColor: string | null = null;
  let palaceRaiseStart = -100;

  function rebuildSpots(count: number, scenario: ScenarioId): void {
    while (spotsGroup.children.length > 0) {
      spotsGroup.remove(spotsGroup.children[0]);
    }
    for (const m of spotMaterials) m.dispose();
    spotMaterials = [];
    spots.length = 0;

    const isPolitics = scenario === 'politics';
    const isMarket = scenario === 'economy-100' || isPolitics;
    const isSocieties = scenario === 'societies';
    const isTerritory = scenario === 'territory' || isSocieties;
    const isDebate = scenario === 'debate';
    palace.visible = isPolitics;
    centerAnchor.set(0, isPolitics ? 2.6 : 1.6, isPolitics ? -0.16 : 0);

    const clamped = Math.max(4, Math.min(80, count));
    const positions = computeSpotPositions(clamped, radius - 3.3, isPolitics ? 3.0 : 0);

    for (let i = 0; i < clamped; i++) {
      const pos = positions[i];
      const sg = new THREE.Group();
      sg.position.copy(pos);

      let padMaterial: THREE.Material = isDebate ? tribunePadMat : padMat;
      if (isSocieties) {
        // Chão da parcela tingido com a cor do dono (fica neutro no vale sem dono)
        const m = new THREE.MeshStandardMaterial({ color: NEUTRAL_OWNER_COLOR, roughness: 0.9, transparent: true, opacity: 0.85 });
        spotMaterials.push(m);
        padMaterial = m;
      }
      const pad = new THREE.Mesh(padGeo, padMaterial);
      pad.position.y = 0.024;
      pad.receiveShadow = true;
      if (isSocieties) pad.scale.set(1.25, 1, 1.25);
      sg.add(pad);

      let itemGeo: THREE.BufferGeometry = breadGeo;
      let itemMat: THREE.Material = breadMat;
      let itemY = 0.165;
      let itemX = 0.2;
      if (isMarket) {
        itemGeo = coinStackGeo;
        itemMat = coinMat;
        itemY = 0.0;
      } else if (isSocieties) {
        // Comida (pão) e matéria-prima (caixote) em cada parcela
        itemGeo = breadGeo;
        itemMat = breadMat;
        itemX = 0.2;
      } else if (isTerritory) {
        itemGeo = crateGeo;
        itemMat = woodMat;
        itemY = 0.0;
        itemX = 0.16;
      } else if (isDebate) {
        itemGeo = lecternGeo;
        itemMat = lecternMat;
        itemY = 0.0;
        itemX = 0.22;
      }

      const itemLeft = new THREE.Mesh(itemGeo, itemMat);
      itemLeft.position.set(-itemX, itemY, isTerritory ? -0.22 : 0.02);
      itemLeft.castShadow = true;
      itemLeft.receiveShadow = true;
      sg.add(itemLeft);

      const itemRight = new THREE.Mesh(isSocieties ? crateGeo : itemGeo, isSocieties ? woodMat : itemMat);
      itemRight.position.set(itemX, itemY, isTerritory ? -0.22 : -0.02);
      itemRight.castShadow = true;
      itemRight.receiveShadow = true;
      sg.add(itemRight);

      if (isDebate) {
        // Tampo inclinado de cada púlpito voltado para o orador do seu lado
        itemLeft.rotation.y = -Math.PI / 2;
        itemRight.rotation.y = Math.PI / 2;
      } else if (isTerritory) {
        itemLeft.rotation.y = 0.35;
        itemRight.rotation.y = -0.2;
        itemRight.scale.setScalar(0.85);
      }

      if (isMarket) {
        const frame = new THREE.Mesh(stallFrameGeo, woodMat);
        frame.castShadow = true;
        sg.add(frame);
        const awning = new THREE.Mesh(awningGeo, awningMat);
        awning.castShadow = true;
        sg.add(awning);
      }

      let flag: SpotFlagVisual | undefined;
      if (isTerritory) {
        const pole = new THREE.Mesh(poleGeo, poleMat);
        pole.position.set(0, 0, -0.5);
        pole.castShadow = true;
        sg.add(pole);
        const material = new THREE.MeshStandardMaterial({
          color: NEUTRAL_OWNER_COLOR,
          roughness: 0.62,
          side: THREE.DoubleSide,
        });
        spotMaterials.push(material);
        const banner = new THREE.Mesh(bannerGeo, material);
        banner.position.set(0, 0.7, -0.5);
        banner.castShadow = true;
        sg.add(banner);
        flag = { banner, material, ownerColor: null, raiseStart: -100, pad: isSocieties ? (padMaterial as THREE.MeshStandardMaterial) : undefined };
      }

      spotsGroup.add(sg);
      spots.push({
        index: i,
        position: pos,
        group: sg,
        itemLeft,
        itemRight,
        flag,
      });
    }
  }

  function setSpotOwners(colors: Array<string | null>, animate: boolean): void {
    for (const spot of spots) {
      const flag = spot.flag;
      if (!flag) continue;
      const next = colors[spot.index] ?? null;
      if (next === flag.ownerColor) continue;
      flag.ownerColor = next;
      flag.material.color.set(next ?? NEUTRAL_OWNER_COLOR);
      flag.pad?.color.set(next ?? NEUTRAL_OWNER_COLOR);
      flag.raiseStart = animate ? lastElapsed : -100;
    }
  }

  function setSpotLevels(levels: number[]): void {
    for (const spot of spots) {
      const lv = levels[spot.index];
      if (lv === undefined) continue;
      // Pão = fertilidade da terra; some quando o solo se esgota
      const k = THREE.MathUtils.clamp(0.35 + lv * 0.55, 0.3, 1.5);
      spot.itemLeft.userData.base = k;
      spot.itemLeft.scale.setScalar(k);
    }
  }

  function setPalaceColor(color: string | null): void {
    if (color === palaceColor) return;
    const animate = palaceColor !== null || color !== null;
    palaceColor = color;
    palaceFlagMat.color.set(color ?? NEUTRAL_OWNER_COLOR);
    palaceRaiseStart = animate ? lastElapsed : -100;
  }

  const easeOutBack = (t: number): number => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  };

  function update(elapsed: number): void {
    lastElapsed = elapsed;
    for (const spot of spots) {
      const flag = spot.flag;
      if (!flag) continue;
      const top = flag.ownerColor ? 1.36 : 0.78;
      const t = THREE.MathUtils.clamp((elapsed - flag.raiseStart) / 0.75, 0, 1);
      const y = 0.3 + (top - 0.3) * (t >= 1 ? 1 : easeOutBack(t));
      flag.banner.position.y = y;
      const pop = t < 1 ? 1 + Math.sin(t * Math.PI) * 0.35 : 1;
      flag.banner.scale.set(pop, pop, 1);
      // Tremular barato: só gira em torno do mastro
      flag.banner.rotation.y = Math.sin(elapsed * 2.3 + spot.index * 1.7) * 0.28;
    }
    if (palace.visible) {
      const t = THREE.MathUtils.clamp((elapsed - palaceRaiseStart) / 0.9, 0, 1);
      const pop = t < 1 ? 1 + Math.sin(t * Math.PI) * 0.4 : 1;
      palaceFlag.position.y = 1.85 + 0.6 * (t >= 1 ? 1 : easeOutBack(t));
      palaceFlag.scale.set(0.9 * pop, 0.9 * pop, 1);
      palaceFlag.rotation.y = Math.sin(elapsed * 1.9) * 0.3;
      palaceFlag.visible = palaceColor !== null || t < 1;
    }
  }

  rebuildSpots(40, 'food-dilemma');

  return {
    group,
    radius,
    clouds,
    spots,
    centerAnchor,
    rebuildSpots,
    setSpotOwners,
    setPalaceColor,
    setSpotLevels,
    update,
    dispose() {
      topGeo.dispose();
      grassMat.dispose();
      underGeo.dispose();
      cliffMat.dispose();
      bladeGeo.dispose();
      bladeMat.dispose();
      bushGeo.dispose();
      bushMat.dispose();
      pebbleGeo.dispose();
      pebbleMat.dispose();
      flowerGeo.dispose();
      flowerMat.dispose();
      puffGeo.dispose();
      cloudMat.dispose();
      padGeo.dispose();
      padMat.dispose();
      tribunePadMat.dispose();
      breadGeo.dispose();
      breadMat.dispose();
      coinStackGeo.dispose();
      coinMat.dispose();
      woodMat.dispose();
      stallFrameGeo.dispose();
      awningGeo.dispose();
      awningMat.dispose();
      crateGeo.dispose();
      poleGeo.dispose();
      poleMat.dispose();
      bannerGeo.dispose();
      lecternGeo.dispose();
      lecternMat.dispose();
      for (const m of spotMaterials) m.dispose();
      spotMaterials = [];
      marbleMat.dispose();
      domeMat.dispose();
      plazaGeo.dispose();
      plazaMat.dispose();
      palaceBodyGeo.dispose();
      domeGeo.dispose();
      palaceFlagMat.dispose();
    },
  };
}
