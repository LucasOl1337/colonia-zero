import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ScenarioId } from '../engine/types';
import type { TextureBundle } from './textures';
import {
  SPRITE_URLS,
  createBaseQuadGeo,
  createBillboardMaterial,
  loadArtTexture,
  setBillboardInstance,
  type SpriteKey,
} from './spriteAtlas';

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
  /** Altura exata do gramado em (x, z) para apoiar bichinhos e objetos sem flutuar. */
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

export const NEUTRAL_OWNER_COLOR = '#9aa0a6';
const MAX_SPOTS = 80;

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
    const r = Math.sqrt(inner2 + span * ((i + 0.65) / count));
    const theta = i * goldenAngle;
    positions.push(new THREE.Vector3(Math.cos(theta) * r, 0, Math.sin(theta) * r));
  }
  return positions;
}

function buildSkyDome(): { mesh: THREE.Mesh; geo: THREE.SphereGeometry; mat: THREE.ShaderMaterial } {
  const geo = new THREE.SphereGeometry(132, 24, 14);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: new THREE.Vector3(18, 24, 14).normalize() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      varying vec3 vWorldDir;
      void main() {
        vec3 d = normalize(vWorldDir);
        float h = d.y;

        // Céu solar de diorama pintado à mão (harmonioso com o mapa das Sociedades)
        vec3 zenith = vec3(0.26, 0.48, 0.64);
        vec3 midSky = vec3(0.46, 0.67, 0.77);
        vec3 horizon = vec3(0.75, 0.86, 0.88);
        vec3 belowMist = vec3(0.39, 0.60, 0.68);
        vec3 deepBelow = vec3(0.24, 0.44, 0.54);

        float hs = h + 0.14;
        vec3 col;
        if (hs >= 0.0) {
          float t1 = smoothstep(0.0, 0.30, hs);
          float t2 = smoothstep(0.24, 0.84, hs);
          col = mix(horizon, midSky, t1);
          col = mix(col, zenith, t2);
        } else {
          col = mix(horizon, belowMist, smoothstep(0.0, -0.20, hs));
          col = mix(col, deepBelow, smoothstep(-0.14, -0.58, hs));
        }

        // Subtle warm studio key-light atmospheric glow
        float sunDot = max(0.0, dot(d, uSunDir));
        float warmGlow = pow(sunDot, 5.0) * 0.14;
        float sunHalo = pow(sunDot, 32.0) * 0.18;
        col += vec3(0.86, 0.72, 0.52) * (warmGlow + sunHalo);

        // Soft studio horizon band
        float horizonBand = exp(-abs(hs) * 9.0) * 0.12;
        col = mix(col, vec3(0.24, 0.31, 0.38), horizonBand);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return { mesh, geo, mat };
}

function buildOakCanopyGeo(): THREE.BufferGeometry {
  // Architectural tapered cypress cluster (matches Nano Banana diorama concept, replaces cartoon puff balls)
  const parts: THREE.BufferGeometry[] = [];
  const main = new THREE.ConeGeometry(0.38, 1.55, 7).toNonIndexed();
  main.translate(0, 1.12, 0);
  parts.push(main);
  const sub = new THREE.ConeGeometry(0.26, 1.05, 7).toNonIndexed();
  sub.translate(0.24, 0.82, 0.12);
  parts.push(sub);
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

function buildPineCanopyGeo(): THREE.BufferGeometry {
  // Tall architectural conifer spire
  const parts: THREE.BufferGeometry[] = [];
  const tiers = [
    { y: 0.78, r: 0.44, h: 0.92 },
    { y: 1.32, r: 0.33, h: 0.86 },
    { y: 1.82, r: 0.2, h: 0.72 },
  ];
  for (const t of tiers) {
    const g = new THREE.ConeGeometry(t.r, t.h, 7).toNonIndexed();
    g.translate(0, t.y, 0);
    parts.push(g);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

function buildBushGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const puffs = [
    [0, 0.24, 0, 0.36],
    [-0.26, 0.18, 0.12, 0.25],
    [0.24, 0.2, -0.1, 0.26],
    [0.04, 0.36, -0.04, 0.22],
  ];
  for (const [x, y, z, r] of puffs) {
    const g = new THREE.SphereGeometry(r, 8, 6).toNonIndexed();
    g.scale(1.12, 0.84, 1.05);
    g.translate(x, y, z);
    parts.push(g);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

function buildCloudGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const puffs = [
    [0, 0.08, 0, 1.35, 0.82, 1.02],
    [-1.25, -0.14, 0.18, 1.05, 0.68, 0.9],
    [1.22, -0.1, -0.14, 1.12, 0.72, 0.92],
    [0.48, 0.48, 0.16, 0.92, 0.72, 0.84],
    [-0.55, 0.4, -0.18, 0.84, 0.66, 0.8],
    [0.02, -0.22, 0.38, 1.15, 0.56, 0.82],
  ];
  for (const [x, y, z, sx, sy, sz] of puffs) {
    const g = new THREE.SphereGeometry(1, 9, 7).toNonIndexed();
    g.scale(sx, sy, sz);
    g.translate(x, y, z);
    parts.push(g);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return merged;
}

function buildSpotStoneRingGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const count = 6;
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2 + detRand(i * 19 + 3) * 0.35;
    const rad = 0.64 + (detRand(i * 23 + 7) - 0.5) * 0.06;
    const g = new THREE.DodecahedronGeometry(0.085, 0).toNonIndexed();
    g.scale(1.25, 0.52, 0.92);
    g.rotateY(ang + 0.5);
    g.translate(Math.cos(ang) * rad, 0.032, Math.sin(ang) * rad);
    parts.push(g);
  }
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

function buildSatelliteIsletGeo(): { top: THREE.BufferGeometry; rock: THREE.BufferGeometry } {
  const topProfile = [
    new THREE.Vector2(1.9, -0.32),
    new THREE.Vector2(2.05, -0.12),
    new THREE.Vector2(1.88, 0.04),
    new THREE.Vector2(1.1, 0.12),
    new THREE.Vector2(0, 0.16),
  ];
  const top = new THREE.LatheGeometry(topProfile, 18);
  top.computeVertexNormals();

  const rockProfile = [
    new THREE.Vector2(0, -3.2),
    new THREE.Vector2(0.55, -2.5),
    new THREE.Vector2(1.25, -1.65),
    new THREE.Vector2(1.75, -0.78),
    new THREE.Vector2(1.92, -0.28),
  ];
  const rock = new THREE.LatheGeometry(rockProfile, 14);
  const pos = rock.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (y < -0.35 && x * x + z * z > 0.04) {
      const ang = Math.atan2(z, x);
      const b = 1 + Math.sin(ang * 5 + y * 1.4) * 0.11 + Math.cos(ang * 9 - y) * 0.06;
      pos.setXYZ(i, x * b, y, z * b);
    }
  }
  rock.computeVertexNormals();
  return { top, rock };
}

export function createIslandDiorama(textures: TextureBundle): IslandBundle {
  const radius = 14.5;
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  const getGroundY = (x: number, z: number): number => {
    const r2 = x * x + z * z;
    const t = Math.min(1, r2 / (radius * radius));
    return 0.09 * (1 - t * t);
  };

  // 0. Painted 3D Sky Dome
  const sky = buildSkyDome();
  group.add(sky.mesh);
  disposables.push(sky.geo, sky.mat);

  // 1. Sculpted floating meadow top with plush mossy overhang lip (ordered bottom-to-top for +Y normals)
  const topProfile: THREE.Vector2[] = [
    new THREE.Vector2(radius - 0.12, -0.82),
    new THREE.Vector2(radius + 0.28, -0.52),
    new THREE.Vector2(radius + 0.34, -0.22),
    new THREE.Vector2(radius + 0.16, -0.02),
    new THREE.Vector2(radius - 0.4, 0.015),
    new THREE.Vector2(radius * 0.72, 0.06),
    new THREE.Vector2(radius * 0.4, 0.082),
    new THREE.Vector2(0, 0.09),
  ];
  const topGeo = new THREE.LatheGeometry(topProfile, 96);
  const tPos = topGeo.attributes.position;
  const tUv = topGeo.attributes.uv;
  for (let i = 0; i < tPos.count; i++) {
    let x = tPos.getX(i);
    const y = tPos.getY(i);
    let z = tPos.getZ(i);
    const dist = Math.sqrt(x * x + z * z);
    // Gentle organic scalloped edge on the mossy overhang lip
    if (dist > radius - 0.25 && y < 0.0) {
      const ang = Math.atan2(z, x);
      const wave = 1 + Math.sin(ang * 11) * 0.014 + Math.cos(ang * 17 + 1.1) * 0.009;
      x *= wave;
      z *= wave;
      tPos.setXYZ(i, x, y, z);
    }
    tUv.setXY(i, x / ((radius + 0.35) * 2) + 0.5, z / ((radius + 0.35) * 2) + 0.5);
  }
  tUv.needsUpdate = true;
  topGeo.computeVertexNormals();

  const meadowTex = loadArtTexture(SPRITE_URLS.texMeadow, { repeat: true });
  meadowTex.repeat.set(5.5, 5.5);
  const grassMat = new THREE.MeshStandardMaterial({
    map: meadowTex,
    roughness: 0.94,
    metalness: 0.0,
    color: 0xe6edd6,
  });
  const meadowMesh = new THREE.Mesh(topGeo, grassMat);
  meadowMesh.receiveShadow = true;
  meadowMesh.castShadow = false;
  group.add(meadowMesh);
  disposables.push(topGeo, grassMat, meadowTex);

  // 2. Sculpted floating rock spire underside
  const underProfile: THREE.Vector2[] = [
    new THREE.Vector2(0, -7.2),
    new THREE.Vector2(radius * 0.14, -6.35),
    new THREE.Vector2(radius * 0.34, -5.25),
    new THREE.Vector2(radius * 0.58, -4.05),
    new THREE.Vector2(radius * 0.78, -2.75),
    new THREE.Vector2(radius * 0.92, -1.55),
    new THREE.Vector2(radius - 0.08, -0.7),
  ];
  const underGeo = new THREE.LatheGeometry(underProfile, 44);
  const uPos = underGeo.attributes.position;
  for (let i = 0; i < uPos.count; i++) {
    const x = uPos.getX(i);
    const y = uPos.getY(i);
    const z = uPos.getZ(i);
    const dist = Math.sqrt(x * x + z * z);
    if (dist > 0.25 && y < -0.75) {
      const ang = Math.atan2(z, x);
      const bump =
        1 +
        Math.sin(ang * 7 + y * 0.75) * 0.055 +
        Math.cos(ang * 13 - y * 1.1) * 0.032 +
        Math.sin(ang * 3 + y * 0.4) * 0.04;
      uPos.setXYZ(i, x * bump, y, z * bump);
    }
  }
  underGeo.computeVertexNormals();

  const cliffMat = new THREE.MeshStandardMaterial({
    map: textures.cliffMap,
    normalMap: textures.cliffNormal,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughness: 0.94,
    metalness: 0.02,
  });
  const cliffMesh = new THREE.Mesh(underGeo, cliffMat);
  cliffMesh.receiveShadow = true;
  cliffMesh.castShadow = false;
  group.add(cliffMesh);
  disposables.push(underGeo, cliffMat);

  // 2b. Mar mediterrâneo pintado envolvendo a ilha + anel de espuma costeira suave
  const seaGeo = new THREE.CircleGeometry(118, 64);
  seaGeo.rotateX(-Math.PI / 2);
  const seaMat = new THREE.ShaderMaterial({
    uniforms: {
      uRadius: { value: radius + 0.25 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vXZ;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vXZ = wp.xz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uRadius;
      varying vec2 vXZ;
      void main() {
        float dist = length(vXZ);
        float shore = smoothstep(uRadius, uRadius + 4.8, dist);
        float horizon = smoothstep(uRadius + 16.0, 96.0, dist);
        vec3 shallow = vec3(0.49, 0.76, 0.79);
        vec3 midSea  = vec3(0.32, 0.57, 0.65);
        vec3 farSea  = vec3(0.48, 0.68, 0.74);
        vec3 col = mix(shallow, midSea, shore);
        col = mix(col, farSea, horizon);
        float foam = exp(-pow(max(0.0, dist - uRadius - 0.15) * 1.45, 2.0));
        col = mix(col, vec3(0.91, 0.97, 0.96), foam * 0.55);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const seaMesh = new THREE.Mesh(seaGeo, seaMat);
  seaMesh.position.y = -0.82;
  group.add(seaMesh);
  disposables.push(seaGeo, seaMat);

  // 3. Five distant floating satellite diorama islets for subtle atmospheric horizon depth
  const isletGeos = buildSatelliteIsletGeo();
  const isletSpecs = [
    { x: -34, y: -5.2, z: -26, s: 1.35, phase: 0.4 },
    { x: 35, y: -4.4, z: -24, s: 1.2, phase: 1.9 },
    { x: -36, y: -7.2, z: 16, s: 1.05, phase: 3.1 },
    { x: 33, y: -6.4, z: 20, s: 1.15, phase: 4.4 },
    { x: 3, y: -5.8, z: -42, s: 1.55, phase: 5.2 },
  ];
  const isletTopMat = new THREE.MeshStandardMaterial({ color: 0x3b5244, roughness: 0.92 });
  const isletGroup = new THREE.Group();
  isletGroup.visible = false; // Clean architectural tabletop focus without floating storybook islets
  const isletTopInst = new THREE.InstancedMesh(isletGeos.top, isletTopMat, isletSpecs.length);
  const isletRockInst = new THREE.InstancedMesh(isletGeos.rock, cliffMat, isletSpecs.length);
  isletGroup.add(isletTopInst, isletRockInst);
  group.add(isletGroup);
  disposables.push(isletGeos.top, isletGeos.rock, isletTopMat);

  // 4. Rim Architectural Cypress Trees (instanced)
  const trunkGeo = new THREE.CylinderGeometry(0.075, 0.11, 0.72, 7);
  trunkGeo.translate(0, 0.36, 0);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x45372d, roughness: 0.92 });

  const oakGeo = buildOakCanopyGeo();
  const oakMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88 });
  const pineGeo = buildPineCanopyGeo();
  const pineMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88 });

  // Place trees in architectural clusters along the outer edge (outside perimeter ring r=12.95)
  const treeAngles = [
    0.18, 0.42, 0.92, 1.35, 1.56, 2.08, 2.52, 2.74,
    3.28, 3.68, 4.18, 4.42, 4.92, 5.38, 5.62, 6.02,
  ];
  const oakIndices: number[] = [];
  const pineIndices: number[] = [];
  treeAngles.forEach((_, i) => (i % 3 === 1 ? pineIndices.push(i) : oakIndices.push(i)));

  // Place static rim trees ONCE (zero per-frame uploads!)
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeAngles.length);
  trunkInst.castShadow = true;
  trunkInst.receiveShadow = true;

  const oakInst = new THREE.InstancedMesh(oakGeo, oakMat, oakIndices.length);
  oakInst.castShadow = true;
  oakInst.receiveShadow = true;

  const pineInst = new THREE.InstancedMesh(pineGeo, pineMat, pineIndices.length);
  pineInst.castShadow = true;
  pineInst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();
  const oakColors = ['#2b4638', '#335240', '#233b2f', '#3a5946', '#284234'];
  const pineColors = ['#1f382d', '#274437', '#1a2f26', '#2f4d3f'];

  let oakCursor = 0;
  let pineCursor = 0;
  treeAngles.forEach((ang, i) => {
    const r = radius - 0.65 + (detRand(i * 37 + 1) - 0.5) * 0.35;
    const x = Math.cos(ang) * r;
    const z = Math.sin(ang) * r;
    const y = getGroundY(x, z) - 0.03;
    const s = 0.86 + detRand(i * 41 + 2) * 0.48;
    dummy.position.set(x, y, z);
    dummy.rotation.set((detRand(i * 43) - 0.5) * 0.08, ang + detRand(i * 47) * 2, (detRand(i * 53) - 0.5) * 0.08);
    dummy.scale.set(s, s * (0.92 + detRand(i * 59) * 0.22), s);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);
    if (i % 3 === 1) {
      pineInst.setMatrixAt(pineCursor, dummy.matrix);
      tmpColor.set(pineColors[pineCursor % pineColors.length]);
      pineInst.setColorAt(pineCursor, tmpColor);
      pineCursor++;
    } else {
      oakInst.setMatrixAt(oakCursor, dummy.matrix);
      tmpColor.set(oakColors[oakCursor % oakColors.length]);
      oakInst.setColorAt(oakCursor, tmpColor);
      oakCursor++;
    }
  });
  trunkInst.instanceMatrix.needsUpdate = true;
  oakInst.instanceMatrix.needsUpdate = true;
  pineInst.instanceMatrix.needsUpdate = true;
  if (oakInst.instanceColor) oakInst.instanceColor.needsUpdate = true;
  if (pineInst.instanceColor) pineInst.instanceColor.needsUpdate = true;
  group.add(trunkInst, oakInst, pineInst);

  // Place tiny trees on satellite islets statically inside isletGroup (1 matrix transform for whole group!)
  const isletTrunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, isletSpecs.length);
  const isletOakInst = new THREE.InstancedMesh(oakGeo, oakMat, 3);
  const isletPineInst = new THREE.InstancedMesh(pineGeo, pineMat, 2);
  let io = 0;
  let ip = 0;
  for (let i = 0; i < isletSpecs.length; i++) {
    const sp = isletSpecs[i];
    dummy.position.set(sp.x, sp.y, sp.z);
    dummy.rotation.set(0, sp.phase, 0);
    dummy.scale.setScalar(sp.s);
    dummy.updateMatrix();
    isletTopInst.setMatrixAt(i, dummy.matrix);
    isletRockInst.setMatrixAt(i, dummy.matrix);

    const ts = sp.s * 0.72;
    dummy.position.set(sp.x, sp.y + 0.14 * sp.s, sp.z);
    dummy.scale.setScalar(ts);
    dummy.updateMatrix();
    isletTrunkInst.setMatrixAt(i, dummy.matrix);
    if (i % 2 === 0 && io < 3) {
      isletOakInst.setMatrixAt(io, dummy.matrix);
      tmpColor.set(oakColors[i % oakColors.length]);
      isletOakInst.setColorAt(io, tmpColor);
      io++;
    } else if (ip < 2) {
      isletPineInst.setMatrixAt(ip, dummy.matrix);
      tmpColor.set(pineColors[i % pineColors.length]);
      isletPineInst.setColorAt(ip, tmpColor);
      ip++;
    }
  }
  isletTopInst.instanceMatrix.needsUpdate = true;
  isletRockInst.instanceMatrix.needsUpdate = true;
  isletTrunkInst.instanceMatrix.needsUpdate = true;
  isletOakInst.instanceMatrix.needsUpdate = true;
  isletPineInst.instanceMatrix.needsUpdate = true;
  if (isletOakInst.instanceColor) isletOakInst.instanceColor.needsUpdate = true;
  if (isletPineInst.instanceColor) isletPineInst.instanceColor.needsUpdate = true;
  isletGroup.add(isletTrunkInst, isletOakInst, isletPineInst);
  disposables.push(trunkGeo, trunkMat, oakGeo, oakMat, pineGeo, pineMat);

  // 5. Layered perimeter bushes (instanced)
  const bushGeo = buildBushGeo();
  const bushMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86 });
  const bushCount = 26;
  const bushInst = new THREE.InstancedMesh(bushGeo, bushMat, bushCount);
  bushInst.castShadow = true;
  bushInst.receiveShadow = true;
  for (let i = 0; i < bushCount; i++) {
    const ang = (i / bushCount) * Math.PI * 2 + detRand(i * 61 + 5) * 0.18;
    const r = radius - 0.8 + detRand(i * 67) * 0.42;
    const x = Math.cos(ang) * r;
    const z = Math.sin(ang) * r;
    const s = 0.72 + detRand(i * 71) * 0.55;
    dummy.position.set(x, getGroundY(x, z) - 0.03, z);
    dummy.rotation.set(0, ang + detRand(i * 73) * 3, 0);
    dummy.scale.set(s * 1.1, s * 0.92, s);
    dummy.updateMatrix();
    bushInst.setMatrixAt(i, dummy.matrix);
    tmpColor.setHSL(0.35 + (detRand(i * 79) - 0.5) * 0.04, 0.22, 0.22 + detRand(i * 83) * 0.08);
    bushInst.setColorAt(i, tmpColor);
  }
  bushInst.instanceMatrix.needsUpdate = true;
  if (bushInst.instanceColor) bushInst.instanceColor.needsUpdate = true;
  group.add(bushInst);
  disposables.push(bushGeo, bushMat);

  // 6. Dark basalt rim stones & outcrops (instanced)
  const pebbleGeo = new THREE.DodecahedronGeometry(0.26, 0);
  const pebbleMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
  const pebbleCount = 36;
  const pebbleInst = new THREE.InstancedMesh(pebbleGeo, pebbleMat, pebbleCount);
  pebbleInst.castShadow = true;
  pebbleInst.receiveShadow = true;
  for (let i = 0; i < pebbleCount; i++) {
    const ang = detRand(i * 89 + 9) * Math.PI * 2;
    const r = radius - 1.15 + detRand(i * 97 + 5) * 0.82;
    const x = Math.cos(ang) * r;
    const z = Math.sin(ang) * r;
    dummy.position.set(x, getGroundY(x, z) + 0.02, z);
    dummy.rotation.set(i * 0.6, ang, i * 0.4);
    const sx = 0.65 + detRand(i * 101) * 0.9;
    dummy.scale.set(sx, sx * 0.52, sx * 0.85);
    dummy.updateMatrix();
    pebbleInst.setMatrixAt(i, dummy.matrix);
    const shade = 0.46 + detRand(i * 103) * 0.14;
    tmpColor.setRGB(shade * 1.04, shade * 1.01, shade * 0.92);
    pebbleInst.setColorAt(i, tmpColor);
  }
  pebbleInst.instanceMatrix.needsUpdate = true;
  if (pebbleInst.instanceColor) pebbleInst.instanceColor.needsUpdate = true;
  group.add(pebbleInst);
  disposables.push(pebbleGeo, pebbleMat);

  // 7. Subtle desaturated perimeter sedge tufts (instanced)
  const bladeGeo = new THREE.ConeGeometry(0.055, 0.28, 4);
  bladeGeo.translate(0, 0.14, 0);
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88 });
  const bladeCount = 320;
  const bladeInst = new THREE.InstancedMesh(bladeGeo, bladeMat, bladeCount);
  bladeInst.receiveShadow = true;
  for (let i = 0; i < bladeCount; i++) {
    const cluster = Math.floor(i / 3);
    const sub = i % 3;
    const ang = detRand(cluster * 17 + 1) * Math.PI * 2;
    const r = radius - 1.45 + detRand(cluster * 17 + 2) * 1.1;
    const jx = (detRand(i * 31 + 3) - 0.5) * 0.3;
    const jz = (detRand(i * 31 + 4) - 0.5) * 0.3;
    const x = Math.cos(ang) * r + jx;
    const z = Math.sin(ang) * r + jz;
    dummy.position.set(x, getGroundY(x, z) - 0.02, z);
    dummy.rotation.set((detRand(i * 31 + 5) - 0.5) * 0.35, ang + sub * 2.1, (detRand(i * 31 + 6) - 0.5) * 0.35);
    const s = 0.72 + detRand(i * 31 + 7) * 0.6;
    dummy.scale.set(s, s * (0.85 + detRand(i * 31 + 8) * 0.45), s);
    dummy.updateMatrix();
    bladeInst.setMatrixAt(i, dummy.matrix);
    tmpColor.setHSL(0.32 + (detRand(i * 19) - 0.5) * 0.04, 0.2, 0.24 + detRand(i * 23) * 0.09);
    bladeInst.setColorAt(i, tmpColor);
  }
  bladeInst.instanceMatrix.needsUpdate = true;
  if (bladeInst.instanceColor) bladeInst.instanceColor.needsUpdate = true;
  group.add(bladeInst);
  disposables.push(bladeGeo, bladeMat);

  trunkInst.visible = false;
  oakInst.visible = false;
  pineInst.visible = false;
  bushInst.visible = false;
  bladeInst.visible = false;

  // Bosques HD-2.5D pintados à mão contornando a ilha
  const rimTreeTex = loadArtTexture(SPRITE_URLS.treesOak);
  const rimTreeGeo = createBaseQuadGeo();
  const rimTreeMat = createBillboardMaterial(rimTreeTex, { alphaTest: 0.36, brightness: 1.05 });
  const rimTreeCount = 24;
  const rimTreeInst = new THREE.InstancedMesh(rimTreeGeo, rimTreeMat, rimTreeCount);
  rimTreeInst.frustumCulled = false;
  for (let i = 0; i < rimTreeCount; i++) {
    const ang = (i / rimTreeCount) * Math.PI * 2 + (detRand(i * 41) - 0.5) * 0.14;
    const r = radius - 0.8 + (detRand(i * 37) - 0.5) * 0.45;
    const x = Math.cos(ang) * r;
    const z = Math.sin(ang) * r;
    const y = getGroundY(x, z) - 0.06;
    const s = 2.1 + detRand(i * 53) * 0.9;
    setBillboardInstance(rimTreeInst, i, x, y, z, s, s, i % 2 === 0, (detRand(i * 59) - 0.5) * 0.05);
    rimTreeInst.setColorAt(i, tmpColor.setRGB(0.95 + detRand(i * 61) * 0.1, 0.98, 0.94));
  }
  rimTreeInst.instanceMatrix.needsUpdate = true;
  if (rimTreeInst.instanceColor) rimTreeInst.instanceColor.needsUpdate = true;
  group.add(rimTreeInst);
  disposables.push(rimTreeTex, rimTreeGeo, rimTreeMat, rimTreeInst);

  // 8. Wildflowers disabled for adult architectural laboratory aesthetic
  const flowerGeo = new THREE.DodecahedronGeometry(0.05, 0);
  const flowerMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });
  const flowerCount = 0;
  const flowerInst = new THREE.InstancedMesh(flowerGeo, flowerMat, 1);
  flowerInst.count = 0;
  flowerInst.visible = false;
  group.add(flowerInst);
  disposables.push(flowerGeo, flowerMat);

  // 9. Cartoon clouds disabled (clean architectural studio atmosphere saves GPU fill & draw calls)
  const cloudGeo = buildCloudGeo();
  const cloudMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.96,
    metalness: 0.0,
  });
  const cloudSpecs: Array<{ x: number; y: number; z: number; s: number; rot: number }> = [];
  const cloudInst = new THREE.InstancedMesh(cloudGeo, cloudMat, 1);
  cloudInst.count = 0;
  cloudInst.visible = false;
  group.add(cloudInst);
  disposables.push(cloudGeo, cloudMat);

  // 10. Subtle atmospheric dust motes (low opacity laboratory ambiance)
  const moteCount = 32;
  const motePositions = new Float32Array(moteCount * 3);
  const moteBase: Array<{ x: number; y: number; z: number; phase: number; speed: number }> = [];
  for (let i = 0; i < moteCount; i++) {
    const ang = detRand(i * 113 + 7) * Math.PI * 2;
    const r = Math.sqrt(detRand(i * 127 + 3)) * (radius - 1.2);
    const x = Math.cos(ang) * r;
    const y = 0.5 + detRand(i * 131 + 5) * 3.8;
    const z = Math.sin(ang) * r;
    moteBase.push({ x, y, z, phase: detRand(i * 137) * Math.PI * 2, speed: 0.35 + detRand(i * 139) * 0.4 });
    motePositions[i * 3] = x;
    motePositions[i * 3 + 1] = y;
    motePositions[i * 3 + 2] = z;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  const moteMat = new THREE.PointsMaterial({
    map: textures.sparkleMap,
    size: 0.22,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    color: 0xd8e6f2,
  });
  const motePoints = new THREE.Points(moteGeo, moteMat);
  motePoints.frustumCulled = false;
  group.add(motePoints);
  disposables.push(moteGeo, moteMat);

  // 11. Instanced Architectural Territory Pads & Resource Modules
  const padGeo = new THREE.CylinderGeometry(0.64, 0.72, 0.045, 20);
  const padMat = new THREE.MeshStandardMaterial({
    map: textures.spotMap,
    normalMap: textures.spotNormal,
    normalScale: new THREE.Vector2(0.42, 0.42),
    roughness: 0.88,
    metalness: 0.08,
    color: 0xffffff,
  });
  const padInst = new THREE.InstancedMesh(padGeo, padMat, MAX_SPOTS);
  padInst.receiveShadow = true;
  padInst.count = 0;
  group.add(padInst);
  disposables.push(padGeo, padMat);

  const stoneRingGeo = buildSpotStoneRingGeo();
  const stoneRingMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.9 });
  const stoneRingInst = new THREE.InstancedMesh(stoneRingGeo, stoneRingMat, MAX_SPOTS);
  stoneRingInst.receiveShadow = true;
  stoneRingInst.count = 0;
  group.add(stoneRingInst);
  disposables.push(stoneRingGeo, stoneRingMat);

  // Dark slate tray under food supplies
  const platterGeo = new THREE.CylinderGeometry(0.38, 0.42, 0.024, 16);
  const platterMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.76, metalness: 0.22 });
  const platterInst = new THREE.InstancedMesh(platterGeo, platterMat, MAX_SPOTS);
  platterInst.receiveShadow = true;
  platterInst.count = 0;
  group.add(platterInst);
  disposables.push(platterGeo, platterMat);

  // Sober architectural grain/supply cylinder module (replaces cartoon pão de queijo)
  const breadGeo = new THREE.CylinderGeometry(0.18, 0.205, 0.16, 10);
  const breadMat = new THREE.MeshStandardMaterial({
    map: textures.breadMap,
    normalMap: textures.breadNormal,
    normalScale: new THREE.Vector2(0.6, 0.6),
    color: 0xe6cfa0,
    roughness: 0.72,
    metalness: 0.08,
  });

  // Economy / Politics coins
  const coinMat = new THREE.MeshStandardMaterial({
    map: textures.coinMap,
    normalMap: textures.coinNormal,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughness: 0.24,
    metalness: 0.84,
  });
  const coinParts: THREE.BufferGeometry[] = [];
  for (let c = 0; c < 4; c++) {
    const g = new THREE.CylinderGeometry(0.2, 0.2, 0.066, 18).toNonIndexed();
    g.translate((detRand(c * 13 + 1) - 0.5) * 0.05, 0.033 + c * 0.07, (detRand(c * 13 + 2) - 0.5) * 0.05);
    coinParts.push(g);
  }
  const coinStackGeo = mergeGeometries(coinParts) ?? new THREE.CylinderGeometry(0.2, 0.2, 0.28, 18);
  coinParts.forEach((g) => g.dispose());

  // Wood / crates / market stalls
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x9c6b40, roughness: 0.78, metalness: 0.03 });
  const crateGeo = new THREE.BoxGeometry(0.22, 0.22, 0.22);
  crateGeo.translate(0, 0.11, 0);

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
  stallParts.forEach((g) => g.dispose());

  const awningGeo = new THREE.BoxGeometry(1.42, 0.045, 0.62);
  awningGeo.rotateX(0.32);
  awningGeo.translate(0, 1.5, -0.6);
  const awningMat = new THREE.MeshStandardMaterial({ map: textures.awningMap, roughness: 0.72 });

  // Territory / Societies flag poles & banners
  const poleParts: THREE.BufferGeometry[] = [];
  const poleStem = new THREE.CylinderGeometry(0.024, 0.03, 1.55, 8).toNonIndexed();
  poleStem.translate(0, 0.775, 0);
  poleParts.push(poleStem);
  const poleTip = new THREE.SphereGeometry(0.052, 8, 6).toNonIndexed();
  poleTip.translate(0, 1.58, 0);
  poleParts.push(poleTip);
  const poleGeo = mergeGeometries(poleParts) ?? new THREE.CylinderGeometry(0.024, 0.03, 1.55, 8);
  poleParts.forEach((g) => g.dispose());
  const poleMat = new THREE.MeshStandardMaterial({ color: 0xe2dccd, roughness: 0.35, metalness: 0.55 });
  const bannerGeo = new THREE.PlaneGeometry(0.58, 0.35, 1, 1);
  bannerGeo.translate(0.3, 0, 0);
  const bannerMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, side: THREE.DoubleSide });

  // Debate lectern
  const lecternParts: THREE.BufferGeometry[] = [];
  const lBase = new THREE.BoxGeometry(0.22, 0.04, 0.22).toNonIndexed();
  lBase.translate(0, 0.02, 0);
  lecternParts.push(lBase);
  const lCol = new THREE.BoxGeometry(0.11, 0.44, 0.11).toNonIndexed();
  lCol.translate(0, 0.24, 0);
  lecternParts.push(lCol);
  const lTop = new THREE.BoxGeometry(0.26, 0.035, 0.2).toNonIndexed();
  lTop.rotateX(0.42);
  lTop.translate(0, 0.48, 0);
  lecternParts.push(lTop);
  const lecternGeo = mergeGeometries(lecternParts) ?? new THREE.BoxGeometry(0.2, 0.5, 0.2);
  lecternParts.forEach((g) => g.dispose());
  const lecternMat = new THREE.MeshStandardMaterial({ color: 0x6b4a33, roughness: 0.55, metalness: 0.06 });

  // Create shared InstancedMeshes for scenario items (left + right share 2*MAX_SPOTS capacity!)
  const breadInst = new THREE.InstancedMesh(breadGeo, breadMat, MAX_SPOTS * 2);
  breadInst.castShadow = true;
  breadInst.receiveShadow = true;
  breadInst.count = 0;

  const coinInst = new THREE.InstancedMesh(coinStackGeo, coinMat, MAX_SPOTS * 2);
  coinInst.castShadow = true;
  coinInst.receiveShadow = true;
  coinInst.count = 0;

  const crateInst = new THREE.InstancedMesh(crateGeo, woodMat, MAX_SPOTS * 2);
  crateInst.castShadow = true;
  crateInst.receiveShadow = true;
  crateInst.count = 0;

  const lecternInst = new THREE.InstancedMesh(lecternGeo, lecternMat, MAX_SPOTS * 2);
  lecternInst.castShadow = true;
  lecternInst.receiveShadow = true;
  lecternInst.count = 0;

  const stallFrameInst = new THREE.InstancedMesh(stallFrameGeo, woodMat, MAX_SPOTS);
  stallFrameInst.castShadow = true;
  stallFrameInst.count = 0;

  const awningInst = new THREE.InstancedMesh(awningGeo, awningMat, MAX_SPOTS);
  awningInst.castShadow = true;
  awningInst.count = 0;

  const poleInst = new THREE.InstancedMesh(poleGeo, poleMat, MAX_SPOTS);
  poleInst.castShadow = true;
  poleInst.count = 0;

  const bannerInst = new THREE.InstancedMesh(bannerGeo, bannerMat, MAX_SPOTS);
  bannerInst.castShadow = true;
  bannerInst.count = 0;

  group.add(breadInst, coinInst, crateInst, lecternInst, stallFrameInst, awningInst, poleInst, bannerInst);
  disposables.push(
    breadGeo, breadMat, coinStackGeo, coinMat, woodMat, crateGeo,
    stallFrameGeo, awningGeo, awningMat, poleGeo, poleMat, bannerGeo, bannerMat, lecternGeo, lecternMat,
  );

  // Props HD-2.5D ilustrados para os pontos de encontro (substituem os pratinhos/bolinhos low-poly!)
  const spotPropKeys: SpriteKey[] = ['spotFood', 'spotEconomy', 'spotTerritory', 'spotDebate'];
  const spotPropMeshes = new Map<SpriteKey, THREE.InstancedMesh>();
  for (const key of spotPropKeys) {
    const tex = loadArtTexture(SPRITE_URLS[key]);
    const geo = createBaseQuadGeo();
    const mat = createBillboardMaterial(tex, { alphaTest: 0.35, brightness: 1.06 });
    const inst = new THREE.InstancedMesh(geo, mat, MAX_SPOTS);
    inst.count = 0;
    inst.frustumCulled = false;
    for (let k = 0; k < MAX_SPOTS; k++) inst.setColorAt(k, tmpColor.set('#ffffff'));
    group.add(inst);
    spotPropMeshes.set(key, inst);
    disposables.push(tex, geo, mat, inst);
  }
  const spotShadowGeo = new THREE.PlaneGeometry(1.5, 1.15).rotateX(-Math.PI / 2);
  const spotShadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    depthWrite: false,
    opacity: 0.65,
  });
  const spotShadowInst = new THREE.InstancedMesh(spotShadowGeo, spotShadowMat, MAX_SPOTS);
  spotShadowInst.count = 0;
  spotShadowInst.renderOrder = 1;
  group.add(spotShadowInst);
  disposables.push(spotShadowGeo, spotShadowMat, spotShadowInst);

  // 12. Politics Central Palace (Cidadela HD ilustrada!)
  const palace = new THREE.Group();
  palace.visible = false;
  group.add(palace);
  const marbleMat = new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.42, metalness: 0.04 });
  const domeMat = new THREE.MeshStandardMaterial({ color: 0x4caea2, roughness: 0.28, metalness: 0.58 });
  const plazaGeo = new THREE.CylinderGeometry(2.25, 2.35, 0.06, 40);
  const plazaMat = new THREE.MeshStandardMaterial({ map: textures.spotMap, color: 0xdccfb8, roughness: 0.85 });
  const plaza = new THREE.Mesh(plazaGeo, plazaMat);
  plaza.position.y = getGroundY(0, 0) + 0.025;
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
  palaceParts.forEach((g) => g.dispose());
  const palaceBody = new THREE.Mesh(palaceBodyGeo, marbleMat);
  palaceBody.position.y = getGroundY(0, 0);
  palaceBody.castShadow = true;
  palaceBody.receiveShadow = true;
  palace.add(palaceBody);

  const domeGeo = new THREE.SphereGeometry(0.36, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  const dome = new THREE.Mesh(domeGeo, domeMat);
  dome.position.set(0, getGroundY(0, 0) + 1.3, -0.16);
  dome.castShadow = true;
  palace.add(dome);

  const palacePole = new THREE.Mesh(poleGeo, poleMat);
  palacePole.position.set(0, getGroundY(0, 0) + 1.5, -0.16);
  palacePole.scale.setScalar(0.72);
  palace.add(palacePole);
  const palaceFlagMat = new THREE.MeshStandardMaterial({
    color: NEUTRAL_OWNER_COLOR,
    roughness: 0.62,
    side: THREE.DoubleSide,
  });
  const palaceFlag = new THREE.Mesh(bannerGeo, palaceFlagMat);
  palaceFlag.position.set(0, getGroundY(0, 0) + 2.45, -0.16);
  palaceFlag.scale.setScalar(0.9);
  palaceFlag.castShadow = true;
  palace.add(palaceFlag);
  palaceBody.visible = false;
  dome.visible = false;
  plaza.visible = false;
  const palaceTex = loadArtTexture(SPRITE_URLS.capSocial);
  const palaceSpriteGeo = createBaseQuadGeo();
  const palaceSpriteMat = createBillboardMaterial(palaceTex, { alphaTest: 0.34, brightness: 1.06 });
  const palaceSprite = new THREE.InstancedMesh(palaceSpriteGeo, palaceSpriteMat, 1);
  palaceSprite.frustumCulled = false;
  setBillboardInstance(palaceSprite, 0, 0, getGroundY(0, 0) - 0.06, -0.16, 4.1, 4.1, false, 0);
  palaceSprite.instanceMatrix.needsUpdate = true;
  palace.add(palaceSprite);
  disposables.push(marbleMat, domeMat, plazaGeo, plazaMat, palaceBodyGeo, domeGeo, palaceFlagMat, palaceTex, palaceSpriteGeo, palaceSpriteMat, palaceSprite);

  // Spot tracking state
  const centerAnchor = new THREE.Vector3(0, 0, 0);
  const spots: FoodSpotVisual[] = [];
  let activeScenario: ScenarioId = 'food-dilemma';
  let lastElapsed = 0;
  let palaceColor: string | null = null;
  let palaceRaiseStart = -100;
  let itemsDirty = false;
  const spotDummy = new THREE.Object3D();

  function activeItemInst(side: 'left' | 'right'): { mesh: THREE.InstancedMesh; idxOffset: number; baseY: number; baseX: number; baseZ: number; baseRotY: number } {
    const isMarket = activeScenario === 'economy-100' || activeScenario === 'politics';
    const isSocieties = activeScenario === 'societies';
    const isTerritory = activeScenario === 'territory';
    const isDebate = activeScenario === 'debate';

    if (isMarket) {
      return {
        mesh: coinInst,
        idxOffset: side === 'left' ? 0 : 1,
        baseY: 0.03,
        baseX: side === 'left' ? -0.2 : 0.2,
        baseZ: side === 'left' ? 0.02 : -0.02,
        baseRotY: 0,
      };
    }
    if (isSocieties) {
      if (side === 'left') {
        return { mesh: breadInst, idxOffset: 0, baseY: 0.19, baseX: -0.21, baseZ: -0.2, baseRotY: 0.25 };
      }
      return { mesh: crateInst, idxOffset: 0, baseY: 0.03, baseX: 0.2, baseZ: -0.22, baseRotY: -0.2 };
    }
    if (isTerritory) {
      return {
        mesh: crateInst,
        idxOffset: side === 'left' ? 0 : 1,
        baseY: 0.03,
        baseX: side === 'left' ? -0.17 : 0.17,
        baseZ: -0.22,
        baseRotY: side === 'left' ? 0.35 : -0.2,
      };
    }
    if (isDebate) {
      return {
        mesh: lecternInst,
        idxOffset: side === 'left' ? 0 : 1,
        baseY: 0.03,
        baseX: side === 'left' ? -0.24 : 0.24,
        baseZ: 0.0,
        baseRotY: side === 'left' ? -Math.PI / 2 : Math.PI / 2,
      };
    }
    // food-dilemma
    return {
      mesh: breadInst,
      idxOffset: side === 'left' ? 0 : 1,
      baseY: 0.19,
      baseX: side === 'left' ? -0.21 : 0.21,
      baseZ: side === 'left' ? 0.02 : -0.02,
      baseRotY: side === 'left' ? 0.3 : -0.45,
    };
  }

  function setSpotItemPose(
    spotIndex: number,
    side: 'left' | 'right',
    dx: number,
    dy: number,
    dz: number,
    scale: number,
    rotY = 0,
  ): void {
    const spot = spots[spotIndex];
    if (!spot) return;
    const cfg = activeItemInst(side);
    const isSocieties = activeScenario === 'societies';
    const instIdx = isSocieties ? spotIndex : spotIndex * 2 + cfg.idxOffset;
    spotDummy.position.set(
      spot.position.x + cfg.baseX + dx,
      spot.position.y + cfg.baseY + dy,
      spot.position.z + cfg.baseZ + dz,
    );
    spotDummy.rotation.set(0, cfg.baseRotY + rotY, 0);
    spotDummy.scale.setScalar(Math.max(0.001, scale));
    spotDummy.updateMatrix();
    cfg.mesh.setMatrixAt(instIdx, spotDummy.matrix);
    itemsDirty = true;
  }

  function commitSpotItems(): void {
    if (!itemsDirty) return;
    itemsDirty = false;
    if (breadInst.count > 0) breadInst.instanceMatrix.needsUpdate = true;
    if (coinInst.count > 0) coinInst.instanceMatrix.needsUpdate = true;
    if (crateInst.count > 0) crateInst.instanceMatrix.needsUpdate = true;
    if (lecternInst.count > 0) lecternInst.instanceMatrix.needsUpdate = true;
  }

  function rebuildSpots(count: number, scenario: ScenarioId): void {
    activeScenario = scenario;
    spots.length = 0;

    const isPolitics = scenario === 'politics';
    const isMarket = scenario === 'economy-100' || isPolitics;
    const isSocieties = scenario === 'societies';
    const isTerritory = scenario === 'territory' || isSocieties;
    const isDebate = scenario === 'debate';

    palace.visible = isPolitics;
    centerAnchor.set(0, isPolitics ? 2.6 : 1.6, isPolitics ? -0.16 : 0);

    const clamped = Math.max(4, Math.min(MAX_SPOTS, count));
    const positions = computeSpotPositions(clamped, radius - 3.3, isPolitics ? 3.0 : 0);

    padInst.count = 0;
    stoneRingInst.count = 0;
    platterInst.count = 0;
    breadInst.count = 0;
    coinInst.count = 0;
    crateInst.count = 0;
    lecternInst.count = 0;
    stallFrameInst.count = 0;
    awningInst.count = 0;
    poleInst.count = isTerritory ? clamped : 0;
    bannerInst.count = isTerritory ? clamped : 0;

    const activePropKey: SpriteKey = isMarket ? 'spotEconomy' : isTerritory ? 'spotTerritory' : isDebate ? 'spotDebate' : 'spotFood';
    for (const [k, mesh] of spotPropMeshes) {
      mesh.count = k === activePropKey ? clamped : 0;
      mesh.visible = mesh.count > 0;
    }
    const activePropMesh = spotPropMeshes.get(activePropKey)!;
    spotShadowInst.count = clamped;

    for (let i = 0; i < clamped; i++) {
      const pos = positions[i];
      pos.y = getGroundY(pos.x, pos.z);

      const propSize = isTerritory ? 1.55 : isDebate ? 1.38 : 1.24;
      setBillboardInstance(activePropMesh, i, pos.x, pos.y - 0.04, pos.z, propSize, propSize, i % 2 === 1, 0);

      spotDummy.position.set(pos.x, pos.y + 0.015, pos.z);
      spotDummy.rotation.set(0, 0, 0);
      spotDummy.scale.setScalar(1);
      spotDummy.updateMatrix();
      spotShadowInst.setMatrixAt(i, spotDummy.matrix);

      let flag: SpotFlagState | undefined;
      if (isTerritory) {
        spotDummy.position.set(pos.x + 0.55, pos.y, pos.z - 0.45);
        spotDummy.rotation.set(0, 0, 0);
        spotDummy.scale.setScalar(1);
        spotDummy.updateMatrix();
        poleInst.setMatrixAt(i, spotDummy.matrix);
        tmpColor.set(NEUTRAL_OWNER_COLOR);
        bannerInst.setColorAt(i, tmpColor);
        flag = { ownerColor: null, raiseStart: -100 };
      }

      spots.push({
        index: i,
        position: pos,
        baseScaleLeft: 1,
        baseScaleRight: isTerritory ? 0.86 : 1,
        flag,
      });
    }

    activePropMesh.instanceMatrix.needsUpdate = true;
    spotShadowInst.instanceMatrix.needsUpdate = true;
    if (poleInst.count > 0) poleInst.instanceMatrix.needsUpdate = true;
    if (bannerInst.count > 0 && bannerInst.instanceColor) bannerInst.instanceColor.needsUpdate = true;
    commitSpotItems();
  }

  function setSpotOwners(colors: Array<string | null>, animate: boolean): void {
    let changed = false;
    const isSocieties = activeScenario === 'societies';
    for (const spot of spots) {
      const flag = spot.flag;
      if (!flag) continue;
      const next = colors[spot.index] ?? null;
      if (next === flag.ownerColor) continue;
      flag.ownerColor = next;
      tmpColor.set(next ?? NEUTRAL_OWNER_COLOR);
      bannerInst.setColorAt(spot.index, tmpColor);
      if (isSocieties) padInst.setColorAt(spot.index, tmpColor);
      flag.raiseStart = animate ? lastElapsed : -100;
      changed = true;
    }
    if (changed) {
      if (bannerInst.instanceColor) bannerInst.instanceColor.needsUpdate = true;
      if (isSocieties && padInst.instanceColor) padInst.instanceColor.needsUpdate = true;
    }
  }

  function setSpotLevels(levels: number[]): void {
    for (const spot of spots) {
      const lv = levels[spot.index];
      if (lv === undefined) continue;
      const k = THREE.MathUtils.clamp(0.35 + lv * 0.55, 0.3, 1.5);
      spot.baseScaleLeft = k;
      setSpotItemPose(spot.index, 'left', 0, 0, 0, k);
    }
    commitSpotItems();
  }

  function setPalaceColor(color: string | null): void {
    if (color === palaceColor) return;
    const animate = palaceColor !== null || color !== null;
    palaceColor = color;
    palaceFlagMat.color.set(color ?? NEUTRAL_OWNER_COLOR);
    palaceRaiseStart = animate ? lastElapsed : -100;
  }

  function setDetailLevel(level: 'baixa' | 'media' | 'alta'): void {
    const low = level === 'baixa';
    motePoints.visible = !low;
    bladeInst.count = low ? 150 : level === 'media' ? 300 : bladeCount;
    flowerInst.count = low ? 24 : flowerCount;
    stoneRingInst.visible = !low;
  }

  const easeOutBack = (t: number): number => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  };

  function update(elapsed: number): void {
    lastElapsed = elapsed;

    // Gentle cloud drift
    for (let i = 0; i < cloudSpecs.length; i++) {
      const sp = cloudSpecs[i];
      const phase = sp.x * 0.25 + i;
      dummy.position.set(
        sp.x + Math.cos(elapsed * 0.14 + phase) * 0.85,
        sp.y + Math.sin(elapsed * 0.42 + phase) * 0.32,
        sp.z,
      );
      dummy.rotation.set(0, sp.rot, 0);
      dummy.scale.setScalar(sp.s);
      dummy.updateMatrix();
      cloudInst.setMatrixAt(i, dummy.matrix);
    }
    cloudInst.instanceMatrix.needsUpdate = true;

    // Gentle bobbing satellite islets (zero buffer uploads — single group transform!)
    isletGroup.position.y = Math.sin(elapsed * 0.55) * 0.34;
    isletGroup.rotation.y = Math.sin(elapsed * 0.08) * 0.03;

    // Drifting sunlit meadow motes
    if (motePoints.visible) {
      const arr = moteGeo.attributes.position.array as Float32Array;
      for (let i = 0; i < moteCount; i++) {
        const b = moteBase[i];
        arr[i * 3] = b.x + Math.sin(elapsed * b.speed * 0.55 + b.phase) * 0.75;
        arr[i * 3 + 1] = b.y + Math.sin(elapsed * b.speed + b.phase * 1.3) * 0.45;
        arr[i * 3 + 2] = b.z + Math.cos(elapsed * b.speed * 0.48 + b.phase) * 0.75;
      }
      moteGeo.attributes.position.needsUpdate = true;
    }

    // Territory / Societies animated waving flags
    if (bannerInst.count > 0) {
      for (const spot of spots) {
        const flag = spot.flag;
        if (!flag) continue;
        const top = flag.ownerColor ? 1.36 : 0.78;
        const t = THREE.MathUtils.clamp((elapsed - flag.raiseStart) / 0.75, 0, 1);
        const y = 0.3 + (top - 0.3) * (t >= 1 ? 1 : easeOutBack(t));
        const pop = t < 1 ? 1 + Math.sin(t * Math.PI) * 0.35 : 1;
        dummy.position.set(spot.position.x, spot.position.y + y, spot.position.z - 0.5);
        dummy.rotation.set(0, Math.sin(elapsed * 2.4 + spot.index * 1.7) * 0.3, 0);
        dummy.scale.set(pop, pop, 1);
        dummy.updateMatrix();
        bannerInst.setMatrixAt(spot.index, dummy.matrix);
      }
      bannerInst.instanceMatrix.needsUpdate = true;
    }

    // Politics palace flag
    if (palace.visible) {
      const t = THREE.MathUtils.clamp((elapsed - palaceRaiseStart) / 0.9, 0, 1);
      const pop = t < 1 ? 1 + Math.sin(t * Math.PI) * 0.4 : 1;
      palaceFlag.position.y = getGroundY(0, 0) + 1.85 + 0.6 * (t >= 1 ? 1 : easeOutBack(t));
      palaceFlag.scale.set(0.9 * pop, 0.9 * pop, 1);
      palaceFlag.rotation.y = Math.sin(elapsed * 1.9) * 0.3;
      palaceFlag.visible = palaceColor !== null || t < 1;
    }
  }

  rebuildSpots(40, 'food-dilemma');
  update(0);

  return {
    group,
    radius,
    spots,
    centerAnchor,
    getGroundY,
    rebuildSpots,
    setSpotItemPose,
    commitSpotItems,
    setSpotOwners,
    setPalaceColor,
    setSpotLevels,
    setDetailLevel,
    update,
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
