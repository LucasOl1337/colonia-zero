import * as THREE from 'three';
import type { ScenarioId } from '../engine/types';
import type { TextureBundle } from './textures';

export interface FoodSpotVisual {
  index: number;
  position: THREE.Vector3;
  group: THREE.Group;
  itemLeft: THREE.Mesh;
  itemRight: THREE.Mesh;
}

export interface IslandBundle {
  group: THREE.Group;
  radius: number;
  clouds: THREE.Group[];
  spots: FoodSpotVisual[];
  rebuildSpots: (count: number, scenario: ScenarioId) => void;
  dispose: () => void;
}

function detRand(seed: number): number {
  let n = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  n = Math.imul(n ^ (n >>> 13), 0xc2b2ae35);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

/** Distributes N spots evenly across the circular meadow using Vogel's golden-angle spiral. */
export function computeSpotPositions(count: number, maxRadius: number): THREE.Vector3[] {
  const positions: THREE.Vector3[] = [];
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const r = maxRadius * Math.sqrt((i + 0.65) / count);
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

  // 7. Dynamic food spots container (subtle recessed mossy clearing + 2 golden pães de queijo or gold coins)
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

  const coinGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.08, 22);
  const coinMat = new THREE.MeshStandardMaterial({
    map: textures.coinMap,
    normalMap: textures.coinNormal,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughness: 0.22,
    metalness: 0.86,
  });

  const spots: FoodSpotVisual[] = [];

  function rebuildSpots(count: number, scenario: ScenarioId): void {
    while (spotsGroup.children.length > 0) {
      spotsGroup.remove(spotsGroup.children[0]);
    }
    spots.length = 0;

    const clamped = Math.max(4, Math.min(80, count));
    const positions = computeSpotPositions(clamped, radius - 3.3);
    const isEconomy = scenario === 'economy-100';

    for (let i = 0; i < clamped; i++) {
      const pos = positions[i];
      const sg = new THREE.Group();
      sg.position.copy(pos);

      const pad = new THREE.Mesh(padGeo, padMat);
      pad.position.y = 0.024;
      pad.receiveShadow = true;
      sg.add(pad);

      const itemGeo = isEconomy ? coinGeo : breadGeo;
      const itemMat = isEconomy ? coinMat : breadMat;

      const itemLeft = new THREE.Mesh(itemGeo, itemMat);
      itemLeft.position.set(-0.2, isEconomy ? 0.08 : 0.165, 0.02);
      itemLeft.castShadow = true;
      itemLeft.receiveShadow = true;
      sg.add(itemLeft);

      const itemRight = new THREE.Mesh(itemGeo, itemMat);
      itemRight.position.set(0.2, isEconomy ? 0.08 : 0.165, -0.02);
      itemRight.castShadow = true;
      itemRight.receiveShadow = true;
      sg.add(itemRight);

      spotsGroup.add(sg);
      spots.push({
        index: i,
        position: pos,
        group: sg,
        itemLeft,
        itemRight,
      });
    }
  }

  rebuildSpots(40, 'food-dilemma');

  return {
    group,
    radius,
    clouds,
    spots,
    rebuildSpots,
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
      breadGeo.dispose();
      breadMat.dispose();
      coinGeo.dispose();
      coinMat.dispose();
    },
  };
}
