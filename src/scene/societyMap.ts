/**
 * Mapa vivo das sociedades em engine HD-2.5D pictórica:
 * terreno contínuo pintado à mão (world-space UVs + sombra de nuvens móveis),
 * cidadelas monumentais, casas/torres/moinhos/trigais/árvores/cais/veleiros/caravanas
 * e personagens ilustrados com papéis reais (lavradores, artesãos, eruditos, protestantes, soldados),
 * todos com oclusão 3D real, sombra de contato e lentes de variáveis do mundo.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hexMap, type HexCell } from '../engine/hexMap';
import type { MapSociety, MapState, SystemLook } from '../engine/mapState';
import {
  SPRITE_URLS,
  createBaseQuadGeo,
  createBillboardMaterial,
  createSoftShadowTexture,
  loadArtTexture,
  setBillboardInstance,
  type SpriteKey,
} from './spriteAtlas';

export type MapLens = 'world' | 'wealth' | 'food' | 'power';

const R = 1;
const INNER = 0.866 * R;
const DIRS: Array<[number, number]> = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
const MAX_PEOPLE = 360;
const MAX_SOLDIERS = 180;
const MAX_PARTICLES = 640;
const MAX_BOATS = 40;
const MAX_SHADOWS = 1400;

const C = (hex: string) => new THREE.Color(hex);
const GROUND_HOME = C('#d6e0bf');
const GROUND_VALLEY = C('#ece1ad');
const GROUND_FREE = C('#dce3c2');
const GROUND_DRY = C('#b89b72');
const WHITE = C('#ffffff');

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const smooth = (t: number) => t * t * (3 - 2 * t);
const back = (t: number) => 1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2);

function paint(g: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const ng = g.index ? g.toNonIndexed() : g;
  const c = C(color);
  const n = ng.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(arr, i * 3);
  ng.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  ng.deleteAttribute('uv');
  return ng;
}
const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);
const cyl = (rt: number, rb: number, h: number, s = 8, x = 0, y = 0, z = 0) =>
  new THREE.CylinderGeometry(rt, rb, h, s).translate(x, y + h / 2, z);
const merge = (...g: THREE.BufferGeometry[]) => mergeGeometries(g, false)!;

/** Céu atmosférico solar que funde perfeitamente o mar no horizonte em qualquer ângulo. */
function buildSocietySky(): THREE.Mesh {
  const geo = new THREE.SphereGeometry(165, 28, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: new THREE.Vector3(-13, 18, 10).normalize() },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform float uTime;
      varying vec3 vDir;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 zenith = vec3(0.18, 0.36, 0.50);
        vec3 midSky = vec3(0.39, 0.58, 0.68);
        vec3 horizon = vec3(0.69, 0.78, 0.78);
        vec3 seaDeep = vec3(0.14, 0.30, 0.38);

        vec3 col;
        if (h >= 0.0) {
          col = mix(horizon, midSky, smoothstep(0.0, 0.25, h));
          col = mix(col, zenith, smoothstep(0.22, 0.85, h));
        } else {
          col = mix(horizon, seaDeep, smoothstep(0.0, -0.25, h));
        }

        float sunDot = max(0.0, dot(d, uSunDir));
        col += vec3(1.0, 0.88, 0.66) * (pow(sunDot, 5.0) * 0.20 + pow(sunDot, 36.0) * 0.28);

        if (h > 0.03) {
          vec2 uv = d.xz / (h + 0.22) * 1.1 + vec2(uTime * 0.004, -uTime * 0.002);
          float c = vnoise(uv * 2.2) * 0.6 + vnoise(uv * 4.8) * 0.4;
          float cloudMask = smoothstep(0.55, 0.80, c) * smoothstep(0.03, 0.22, h) * smoothstep(0.88, 0.35, h);
          col = mix(col, vec3(0.96, 0.95, 0.91), cloudMask * 0.36);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -20;
  return mesh;
}

function buildHexTopGeo(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(R * 1.005, R * 1.006, 0.16, 6, 1, false);
  geo.translate(0, -0.08, 0);
  geo.computeVertexNormals();
  return geo;
}

function buildCliffSideGeo(): THREE.BufferGeometry {
  const upper = paint(new THREE.CylinderGeometry(R * 1.003, R * 0.965, 0.28, 6, 1, true).translate(0, -0.18, 0), '#9d9382');
  const lower = paint(new THREE.CylinderGeometry(R * 0.965, R * 1.08, 0.72, 6, 1, true).translate(0, -0.68, 0), '#716e66');
  const merged = merge(upper, lower);
  upper.dispose();
  lower.dispose();
  merged.computeVertexNormals();
  return merged;
}

function buildFoamWaveGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const [x, z, r] of [[-0.33, 0.01, 0.115], [-0.11, -0.015, 0.14], [0.12, 0.012, 0.135], [0.34, -0.01, 0.11]] as const) {
    const disc = new THREE.CylinderGeometry(r, r, 0.012, 10).toNonIndexed();
    disc.scale(1.38, 1, 0.72);
    disc.translate(x, 0, z);
    parts.push(disc);
  }
  const merged = merge(...parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

const CAPITAL_SPRITE: Record<SystemLook, SpriteKey> = {
  market: 'capMarket',
  plan: 'capPlan',
  commons: 'capCommons',
  social: 'capSocial',
  feudal: 'capFeudal',
  klepto: 'capKlepto',
};

type CitizenRole = 'farmer' | 'farmerB' | 'artisan' | 'scholar' | 'scholarB' | 'protester';

interface Tile {
  cell: HexCell;
  owner: string | null;
  level: number;
  y: number;
  height: number;
  color: THREE.Color;
  target: THREE.Color;
  popAt: number;
  buildings: number;
  tier: number;
  grow: number[];
  fieldAngle: number;
  valley: boolean;
  coastAngles: number[];
  hasWindmill: boolean;
}

interface Walker {
  soc: string;
  role: CitizenRole;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  y: number;
  speed: number;
  phase: number;
  tile: number;
  scale: number;
}

interface Soldier {
  soc: string;
  raider: boolean;
  x: number;
  z: number;
  tx: number;
  tz: number;
  y: number;
  phase: number;
}

interface Particle {
  life: number;
  max: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  gravity: number;
  color: THREE.Color;
}

interface Traveller {
  from: THREE.Vector3;
  to: THREE.Vector3;
  start: number;
  dur: number;
  color: THREE.Color;
  kind: 'cart' | 'migrant' | 'coin' | 'boat';
}

function disposeObjectTree(root: THREE.Object3D): void {
  const mats = new Set<THREE.Material>();
  const geos = new Set<THREE.BufferGeometry>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) geos.add(mesh.geometry);
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) {
      for (const m of mat) mats.add(m);
    } else if (mat) {
      mats.add(mat);
    }
    if (o instanceof THREE.InstancedMesh) o.dispose();
  });
  for (const g of geos) g.dispose();
  for (const m of mats) m.dispose();
}

export interface MapAnchor {
  id: string;
  name: string;
  color: string;
  position: THREE.Vector3;
}

export class SocietyMapView {
  public readonly group = new THREE.Group();
  public radius = 8;
  private time = 0;
  private random = rng(7);
  private lens: MapLens = 'world';
  private tiles: Tile[] = [];
  private neighbors: number[][] = [];
  private roadPairs: Array<[number, number]> = [];
  private state: MapState | null = null;
  private socs = new Map<string, MapSociety>();
  private capitals = new Map<string, number>();
  private landmarks = new Map<string, { group: THREE.Group; flag: THREE.Mesh; lord: THREE.Mesh; look: SystemLook }>();

  // Internals preservados para testes de descarte (`dispose.test.ts`)
  private top!: THREE.InstancedMesh;
  private side!: THREE.InstancedMesh;
  private fields!: THREE.InstancedMesh;
  private borders!: THREE.InstancedMesh;
  private borderGlow!: THREE.InstancedMesh;
  private trees!: THREE.InstancedMesh;
  private foam!: THREE.InstancedMesh;

  // Camadas HD-2.5D pintadas à mão
  private roads!: THREE.InstancedMesh;
  private docks!: THREE.InstancedMesh;
  private windmills!: THREE.InstancedMesh;
  private houseMeshes = new Map<SpriteKey, THREE.InstancedMesh>();
  private roleMeshes = new Map<CitizenRole, THREE.InstancedMesh>();
  private soldierSprite: THREE.InstancedMesh;
  private raiderSprite: THREE.InstancedMesh;
  private boatSprite: THREE.InstancedMesh;
  private cartSprite: THREE.InstancedMesh;
  private shadowDiscs: THREE.InstancedMesh;
  private factionRings: THREE.InstancedMesh;
  private particleMesh: THREE.InstancedMesh;

  private walkers: Walker[] = [];
  private soldiers: Soldier[] = [];
  private particles: Particle[] = [];
  private particleCursor = 0;
  private travellers: Traveller[] = [];
  private battleZones: Array<{ spot: number; until: number; winner: string; loser: string }> = [];
  private fires: Array<{ soc: string; until: number }> = [];
  private arcs = new THREE.Group();
  private arcMat = new THREE.MeshBasicMaterial({ color: C('#6fe3b0'), transparent: true, opacity: 0.72 });
  private water: THREE.Mesh;
  private skyDome: THREE.Mesh;
  private waterUniforms = { uTime: { value: 0 }, uRadius: { value: 8 } };
  private terrainUniforms = { uTime: { value: 0 }, uLensActive: { value: 0 } };
  private ownedTextures: THREE.Texture[] = [];
  private meadowTex: THREE.Texture;
  private shadowTex: THREE.DataTexture;
  private spriteTex = new Map<SpriteKey, THREE.Texture>();

  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private col = new THREE.Color();

  constructor() {
    this.meadowTex = loadArtTexture(SPRITE_URLS.texMeadow, { repeat: true });
    this.shadowTex = createSoftShadowTexture();
    this.ownedTextures.push(this.meadowTex, this.shadowTex);

    // Sombra suave sob todas as construções, árvores e personagens
    const shGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const shMat = new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false });
    this.shadowDiscs = this.instanced(shGeo, shMat, MAX_SHADOWS, false);
    this.shadowDiscs.renderOrder = 1;

    // Anel fino da cor da sociedade nos pés de cada personagem/soldado (leitura instantânea de facção)
    const ringGeo = new THREE.RingGeometry(0.11, 0.165, 18).rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
    this.factionRings = this.instanced(ringGeo, ringMat, MAX_PEOPLE + MAX_SOLDIERS, false);
    this.factionRings.renderOrder = 2;

    // Sprites HD-2.5D das casas/torres
    for (const key of ['houseMarket', 'housePlan', 'houseCommons', 'towerModern'] as SpriteKey[]) {
      this.houseMeshes.set(key, this.makeBillboardInst(key, 420));
    }

    // Sprites HD-2.5D de todos os papéis de personagens civis (com variação!)
    const roleMap: Array<[CitizenRole, SpriteKey]> = [
      ['farmer', 'citFarmer'],
      ['farmerB', 'charCoop'],
      ['artisan', 'citArtisan'],
      ['scholar', 'citScholar'],
      ['scholarB', 'charAnalyst'],
      ['protester', 'citProtester'],
    ];
    for (const [role, key] of roleMap) {
      this.roleMeshes.set(role, this.makeBillboardInst(key, MAX_PEOPLE));
    }

    // Soldados, barcos e carroças pintadas em HD
    this.soldierSprite = this.makeBillboardInst('citSoldier', MAX_SOLDIERS);
    this.raiderSprite = this.makeBillboardInst('charRaider', MAX_SOLDIERS);
    this.boatSprite = this.makeBillboardInst('boatSail', MAX_BOATS);
    this.cartSprite = this.makeBillboardInst('wagonTrade', 40);

    this.particleMesh = this.instanced(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false }),
      MAX_PARTICLES,
      false,
    );

    // Oceano estilizado com turquesa raso, brilho solar e horizonte infinito suave
    const water = new THREE.PlaneGeometry(260, 260, 110, 110).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ color: C('#23667d'), roughness: 0.34, metalness: 0.08 });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.waterUniforms.uTime;
      shader.uniforms.uRadius = this.waterUniforms.uRadius;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec2 vSea;')
        .replace(
          '#include <beginnormal_vertex>',
          `float a = position.x * 0.9 + uTime * 0.85;
           float b = position.z * 1.2 - uTime * 0.65;
           float c = (position.x - position.z) * 1.8 + uTime * 1.2;
           vec3 objectNormal = normalize(vec3(-cos(a) * 0.025 - cos(c) * 0.012, 1.0, -cos(b) * 0.025 + cos(c) * 0.012));`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vSea = position.xz;
           transformed.y += (sin(position.x * 0.9 + uTime * 0.85) + sin(position.z * 1.2 - uTime * 0.65)) * 0.024;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uRadius;\nuniform float uTime;\nvarying vec2 vSea;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           float d = length(vSea);
           vec3 shallow = vec3(0.20, 0.56, 0.60);
           vec3 midSea = vec3(0.12, 0.35, 0.46);
           vec3 horizonSea = vec3(0.64, 0.74, 0.76);
           vec3 baseSea = mix(shallow, midSea, smoothstep(uRadius * 0.82, uRadius * 1.55, d));
           float ripple = sin(d * 3.8 - uTime * 1.5) * 0.5 + 0.5;
           float shoreGlow = (1.0 - smoothstep(uRadius * 0.85, uRadius * 1.18, d)) * ripple * 0.14;
           baseSea += vec3(0.25, 0.44, 0.44) * shoreGlow;
           diffuseColor.rgb = mix(baseSea, horizonSea, smoothstep(uRadius * 2.1, uRadius * 9.5, d));`,
        );
    };
    this.water = new THREE.Mesh(water, mat);
    this.water.position.y = -0.34;
    this.water.receiveShadow = true;

    this.skyDome = buildSocietySky();
    this.group.add(this.skyDome, this.water, this.arcs);
  }

  private getTex(key: SpriteKey): THREE.Texture {
    let tex = this.spriteTex.get(key);
    if (!tex) {
      tex = loadArtTexture(SPRITE_URLS[key]);
      this.spriteTex.set(key, tex);
      this.ownedTextures.push(tex);
    }
    return tex;
  }

  private makeBillboardInst(key: SpriteKey, max: number): THREE.InstancedMesh {
    const geo = createBaseQuadGeo();
    const mat = createBillboardMaterial(this.getTex(key), { alphaTest: 0.36, brightness: 1.05 });
    return this.instanced(geo, mat, max, false);
  }

  private instanced(geo: THREE.BufferGeometry, mat: THREE.Material, max: number, shadow: boolean): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, max);
    mesh.count = 0;
    mesh.castShadow = shadow;
    mesh.receiveShadow = shadow;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < max; i++) mesh.setColorAt(i, WHITE);
    this.group.add(mesh);
    return mesh;
  }

  public setLens(lens: MapLens): void {
    this.lens = lens;
    this.terrainUniforms.uLensActive.value = lens === 'world' ? 0 : 1;
    if (this.state) this.recomputeTileTargets();
  }

  public getLens(): MapLens {
    return this.lens;
  }

  public pickSociety(raycaster: THREE.Raycaster): { societyId: string | null; tileIndex: number } | null {
    if (!this.top || this.tiles.length === 0) return null;
    const hits = raycaster.intersectObject(this.top, false);
    if (hits.length === 0 || hits[0].instanceId === undefined) return null;
    const idx = hits[0].instanceId;
    const tile = this.tiles[idx];
    if (!tile) return null;
    return { societyId: tile.owner, tileIndex: idx };
  }

  /** Reconstrói o terreno contínuo pintado quando o número de parcelas muda ou a partida recomeça. */
  private build(state: MapState): void {
    const n = state.owners.length;
    const map = hexMap(n);
    this.neighbors = map.neighbors;
    this.random = rng(7 + n);
    this.radius = Math.max(...map.cells.map((c) => Math.hypot(c.x, c.z))) + R;
    this.waterUniforms.uRadius.value = this.radius;

    for (const old of [this.top, this.side, this.fields, this.borders, this.borderGlow, this.trees, this.foam, this.roads, this.docks, this.windmills]) {
      if (!old) continue;
      this.group.remove(old);
      old.geometry.dispose();
      const mat = old.material as THREE.Material | THREE.Material[];
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat.dispose();
      old.dispose();
    }
    for (const l of this.landmarks.values()) {
      this.group.remove(l.group);
      disposeObjectTree(l.group);
    }
    this.landmarks.clear();
    this.capitals.clear();
    this.walkers = [];
    this.soldiers = [];
    this.travellers = [];
    this.battleZones = [];
    this.fires = [];
    this.particles = [];

    // Material do prado pintado à mão em WORLD SPACE (zero repetição por hexágono + sombra de nuvens!)
    const topMat = new THREE.MeshStandardMaterial({
      map: this.meadowTex,
      roughness: 0.94,
      metalness: 0,
    });
    topMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.terrainUniforms.uTime;
      shader.uniforms.uLensActive = this.terrainUniforms.uLensActive;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vWorldXZ;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vec4 wp = vec4(transformed, 1.0);
           #ifdef USE_INSTANCING
             wp = instanceMatrix * wp;
           #endif
           wp = modelMatrix * wp;
           vWorldXZ = wp.xz;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uLensActive;\nvarying vec2 vWorldXZ;')
        .replace(
          '#include <map_fragment>',
          `#ifdef USE_MAP
             vec4 sampledDiffuseColor = texture2D(map, vWorldXZ * 0.23);
             float cloud = sin(vWorldXZ.x * 0.22 + uTime * 0.14) * cos(vWorldXZ.y * 0.19 - uTime * 0.11);
             sampledDiffuseColor.rgb *= (0.95 + cloud * 0.06);
             if (uLensActive > 0.5) {
               float lum = dot(sampledDiffuseColor.rgb, vec3(0.299, 0.587, 0.114));
               sampledDiffuseColor.rgb = mix(sampledDiffuseColor.rgb, vec3(0.55 + lum * 0.55), 0.78);
             }
             diffuseColor *= sampledDiffuseColor;
           #endif`,
        );
    };

    this.top = this.instanced(buildHexTopGeo(), topMat, n, false);
    this.top.receiveShadow = true;

    this.side = this.instanced(
      buildCliffSideGeo(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, flatShading: true }),
      n,
      true,
    );
    this.side.receiveShadow = false;

    // Lavouras, árvores, moinhos e cais em sprites HD-2.5D pintados à mão!
    this.fields = this.makeBillboardInst('wheatFarm', n * 2);
    this.trees = this.makeBillboardInst('treesOak', n * 4);
    this.windmills = this.makeBillboardInst('windmill', n);
    this.docks = this.makeBillboardInst('dockPier', n * 2);

    // Fronteiras cartográficas elegantes só entre territórios diferentes
    this.borders = this.instanced(
      box(R * 0.96, 0.016, 0.055),
      new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.06 }),
      n * 6,
      false,
    );
    this.borderGlow = this.instanced(
      box(R * 0.98, 0.005, 0.2),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.26, depthWrite: false }),
      n * 6,
      false,
    );
    this.foam = this.instanced(
      buildFoamWaveGeo(),
      new THREE.MeshBasicMaterial({ color: C('#eaf8f6'), transparent: true, opacity: 0.44, depthWrite: false }),
      n * 6,
      false,
    );
    this.roads = this.instanced(
      box(0.09, 0.006, INNER * 1.04),
      new THREE.MeshStandardMaterial({ color: C('#cbb98d'), roughness: 0.96 }),
      n * 2,
      false,
    );

    const valleyCount = state.owners.filter((o) => o === null).length;
    this.tiles = map.cells.map((cell, i) => {
      const owner = state.owners[i];
      const distFrac = Math.hypot(cell.x, cell.z) / this.radius;
      const isValley = i < valleyCount;
      const hill = isValley ? 0.02 + this.random() * 0.03 : 0.05 + (1 - Math.abs(distFrac - 0.58)) * 0.1 + this.random() * 0.05;
      return {
        cell,
        owner,
        level: state.levels[i] ?? 1,
        y: 0,
        height: hill,
        color: new THREE.Color(),
        target: new THREE.Color(),
        popAt: -10,
        buildings: 0,
        tier: 1,
        grow: [],
        fieldAngle: Math.floor(this.random() * 6),
        valley: isValley,
        coastAngles: [],
        hasWindmill: !isValley && this.random() < 0.22,
      };
    });

    // Espuma costeira e ângulos de litoral
    let foam = 0;
    this.tiles.forEach((t, i) => {
      DIRS.forEach(([dq, dr]) => {
        const nbrIdx = this.neighbors[i].find((j) => map.cells[j].q === t.cell.q + dq && map.cells[j].r === t.cell.r + dr);
        if (nbrIdx === undefined) {
          const ang = Math.atan2(1.5 * dr, Math.sqrt(3) * (dq + dr / 2));
          t.coastAngles.push(ang);
          this.place(this.foam, foam++, t.cell.x + Math.cos(ang) * (INNER + 0.13), -0.32, t.cell.z + Math.sin(ang) * (INNER + 0.13), Math.PI / 2 - ang, 1.06);
        }
      });
    });
    this.foam.count = foam;
    this.top.count = n;
    this.side.count = n;
  }

  private place(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, ry: number, sx: number, sy = sx, sz = sx): void {
    this.q.setFromEuler(this.e.set(0, ry, 0));
    this.m.compose(this.v.set(x, y, z), this.q, this.s.set(sx, sy, sz));
    mesh.setMatrixAt(i, this.m);
  }

  private tilesOf(id: string): number[] {
    const out: number[] = [];
    this.tiles.forEach((t, i) => t.owner === id && out.push(i));
    return out;
  }

  private updateCapitals(): void {
    for (const soc of this.socs.values()) {
      const own = this.tilesOf(soc.id);
      const cur = this.capitals.get(soc.id);
      if (own.length === 0) {
        this.capitals.delete(soc.id);
        continue;
      }
      if (cur !== undefined && this.tiles[cur].owner === soc.id) continue;
      const cx = own.reduce((s, i) => s + this.tiles[i].cell.x, 0) / own.length;
      const cz = own.reduce((s, i) => s + this.tiles[i].cell.z, 0) / own.length;
      const tx = cx * 1.18;
      const tz = cz * 1.18;
      const d = (i: number) => Math.hypot(this.tiles[i].cell.x - tx, this.tiles[i].cell.z - tz);
      this.capitals.set(soc.id, own.reduce((a, b) => (d(b) < d(a) ? b : a)));
    }
  }

  private rebuildRoadTree(): void {
    const pairs: Array<[number, number]> = [];
    for (const soc of this.socs.values()) {
      const cap = this.capitals.get(soc.id);
      if (cap === undefined) continue;
      const visited = new Set<number>([cap]);
      const queue: number[] = [cap];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const nbr of this.neighbors[cur]) {
          if (visited.has(nbr) || this.tiles[nbr].owner !== soc.id) continue;
          visited.add(nbr);
          pairs.push([cur, nbr]);
          queue.push(nbr);
        }
      }
    }
    this.roadPairs = pairs;
  }

  /** Cidadela monumental HD-2.5D pintada + bandeira 3D ondulando no vento. */
  private landmark(soc: MapSociety) {
    let l = this.landmarks.get(soc.id);
    if (l) return l;
    const color = C(soc.color);
    const group = new THREE.Group();

    // Sombra suave sob a cidadela
    const sh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.3, 1.9).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false }),
    );
    sh.position.y = 0.015;
    sh.renderOrder = 1;
    group.add(sh);

    // Cidadela pintada em alta definição (Sprite/Billboard de 1 instância com oclusão 3D real!)
    const citadelMat = createBillboardMaterial(this.getTex(CAPITAL_SPRITE[soc.look]), { alphaTest: 0.34, brightness: 1.06 });
    const citadel = new THREE.InstancedMesh(createBaseQuadGeo(), citadelMat, 1);
    citadel.frustumCulled = false;
    setBillboardInstance(citadel, 0, 0, -0.04, 0, 2.35, 2.35, false, 0);
    citadel.instanceMatrix.needsUpdate = true;
    group.add(citadel);

    // Mastro e bandeira 3D da sociedade tremulando ao lado da cidadela
    const pole = new THREE.Mesh(cyl(0.018, 0.024, 2.35, 6, 0.88, 0, 0.18), new THREE.MeshStandardMaterial({ color: C('#e2dacb'), roughness: 0.45 }));
    const cloth = () => new THREE.PlaneGeometry(0.64, 0.38, 10, 1).translate(0.32, 0, 0);
    const flag = new THREE.Mesh(cloth(), new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: 0.58, emissive: color, emissiveIntensity: 0.18 }));
    flag.position.set(0.9, 2.15, 0.18);
    const lord = new THREE.Mesh(cloth(), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.58 }));
    lord.position.set(0.9, 1.7, 0.18);
    lord.visible = false;
    group.add(pole, flag, lord);
    this.group.add(group);
    l = { group, flag, lord, look: soc.look };
    this.landmarks.set(soc.id, l);
    return l;
  }

  private emit(x: number, y: number, z: number, color: string, count: number, opts: { up?: number; spread?: number; size?: number; life?: number; gravity?: number } = {}): void {
    const { up = 0.6, spread = 0.5, size = 0.05, life = 1, gravity = 0.8 } = opts;
    const c = C(color);
    for (let i = 0; i < count; i++) {
      const a = this.random() * Math.PI * 2;
      const r = this.random() * spread;
      const p: Particle = {
        life: life * (0.6 + this.random() * 0.6),
        max: life,
        x: x + Math.cos(a) * r * 0.5,
        y,
        z: z + Math.sin(a) * r * 0.5,
        vx: Math.cos(a) * r,
        vy: up * (0.5 + this.random()),
        vz: Math.sin(a) * r,
        size: size * (0.6 + this.random() * 0.8),
        gravity,
        color: c,
      };
      if (this.particles.length < MAX_PARTICLES) this.particles.push(p);
      else this.particles[this.particleCursor++ % MAX_PARTICLES] = p;
    }
  }

  private spot(i: number, spread = 0.6): [number, number, number] {
    const t = this.tiles[i];
    const a = this.random() * Math.PI * 2;
    const r = Math.sqrt(this.random()) * spread;
    return [t.cell.x + Math.cos(a) * r, t.height, t.cell.z + Math.sin(a) * r];
  }

  private recomputeTileTargets(): void {
    const gdps = [...this.socs.values()].map((s) => s.gdpPerCapita ?? 1.5);
    const minGdp = gdps.length ? Math.min(...gdps) : 1;
    const maxGdp = Math.max(minGdp + 0.4, ...(gdps.length ? gdps : [2]));
    const maxMil = Math.max(12, ...[...this.socs.values()].map((s) => s.military ?? s.soldiers * 5));

    this.tiles.forEach((t) => {
      const soc = t.owner ? this.socs.get(t.owner) : undefined;
      const hunger = soc ? clamp(soc.hunger * 2.8, 0, 1) : 0;
      const wear = clamp((1 - t.level / (t.valley ? 1.5 : 1)) * 1.3, 0, 1);

      if (this.lens === 'wealth') {
        if (!soc) t.target.set('#5c6f7a');
        else {
          const gdp = soc.gdpPerCapita ?? 1.5;
          const rel = clamp((gdp - minGdp * 0.75) / (maxGdp - minGdp * 0.75), 0, 1);
          t.target.set('#3b6fa8').lerp(C('#38c996'), clamp(rel * 1.45, 0, 1)).lerp(C('#ffd54a'), Math.max(0, (rel - 0.45) * 1.9));
        }
        return;
      }

      if (this.lens === 'food') {
        const fertility = clamp(t.level / 1.5, 0, 1);
        t.target.set('#b8593c').lerp(C('#e5d15c'), fertility).lerp(C('#48c764'), Math.max(0, (fertility - 0.4) * 1.7));
        if (soc && hunger > 0.06) t.target.lerp(C('#e0352b'), clamp(hunger * 0.95, 0, 0.9));
        return;
      }

      if (this.lens === 'power') {
        if (!soc) t.target.set('#586a73');
        else {
          const mil = clamp((soc.military ?? soc.soldiers * 6) / maxMil, 0, 1);
          const unrest = clamp(soc.unrest ?? 0, 0, 1);
          t.target.set('#447299').lerp(C('#f59438'), unrest * 0.85).lerp(C('#e33e3e'), soc.atWarWith.length ? 0.85 : mil * 0.65);
        }
        return;
      }

      // Lente padrão ('world'): prado pintado quase puro com toque sutil de bioma/território
      t.target.copy(t.valley ? (soc ? GROUND_HOME : GROUND_VALLEY) : soc ? GROUND_HOME : GROUND_FREE);
      if (t.valley && soc) t.target.lerp(GROUND_VALLEY, 0.45);
      t.target.lerp(GROUND_DRY, Math.max(hunger * 0.75, wear * 0.65));
      if (soc) t.target.lerp(C(soc.color), 0.14);
    });
  }

  public setState(state: MapState, opts: { instant?: boolean; quiet?: boolean } = {}): void {
    const fresh = !this.state || this.state.owners.length !== state.owners.length || state.year < this.state.year;
    if (fresh) this.build(state);
    const instant = opts.instant || fresh;
    this.state = state;
    this.socs = new Map(state.societies.map((s) => [s.id, s]));

    this.tiles.forEach((t, i) => {
      const owner = state.owners[i] ?? null;
      if (owner !== t.owner && !instant) t.popAt = this.time;
      t.owner = owner;
      t.level = state.levels[i] ?? 1;
      const soc = owner ? this.socs.get(owner) : undefined;
      const perTile = soc && soc.territory > 0 ? soc.population / soc.territory : 0;
      const buildings = soc ? clamp(Math.round(perTile / 2.6), 1, 4) : 0;
      const tier = soc ? (soc.tech < 1.45 ? 1 : soc.tech < 2.4 ? 2 : soc.tech < 3.8 ? 3 : 4) : 1;
      if (tier !== t.tier && !instant && buildings > 0) t.grow = t.grow.map(() => this.time);
      t.tier = tier;
      while (t.grow.length < buildings) t.grow.push(instant ? -10 : this.time + this.random() * 0.45);
      if (t.grow.length > buildings) t.grow.length = buildings;
      t.buildings = buildings;
    });

    this.recomputeTileTargets();
    if (instant) {
      for (const t of this.tiles) t.color.copy(t.target);
    }

    this.updateCapitals();
    this.rebuildRoadTree();
    this.syncPeople(instant);
    this.syncSoldiers(instant);
    this.syncArcs();

    if (opts.quiet) return;
    for (const b of state.battles) {
      this.battleZones.push({ spot: b.spot, until: this.time + 2.4, winner: b.winner, loser: b.loser });
    }
    for (const ev of state.events) {
      const cap = ev.speciesId !== undefined ? this.capitals.get(ev.speciesId) : undefined;
      if (cap === undefined) continue;
      if (ev.kind === 'revolt') this.fires.push({ soc: ev.speciesId!, until: this.time + 4 });
      if (ev.kind === 'crisis') {
        const [x, y, z] = this.spot(cap, 0.25);
        this.emit(x, y + 1.8, z, '#ffd45a', 36, { up: 0.3, spread: 0.9, size: 0.055, life: 1.8, gravity: 1.6 });
      }
      if (ev.kind === 'famine') {
        for (const i of this.tilesOf(ev.speciesId!)) {
          const [x, y, z] = this.spot(i);
          this.emit(x, y + 0.08, z, '#c4a476', 3, { up: 0.25, spread: 0.3, size: 0.07, life: 1.6, gravity: 0.05 });
        }
      }
    }
    const center = (id: string) => {
      const i = this.capitals.get(id);
      if (i === undefined) return null;
      const t = this.tiles[i];
      return new THREE.Vector3(t.cell.x, t.height, t.cell.z);
    };
    const coastNear = (id: string): THREE.Vector3 | null => {
      const own = this.tilesOf(id).filter((i) => this.tiles[i].coastAngles.length > 0);
      if (own.length === 0) return null;
      const t = this.tiles[own[0]];
      const a = t.coastAngles[0];
      return new THREE.Vector3(t.cell.x + Math.cos(a) * (INNER + 0.85), -0.32, t.cell.z + Math.sin(a) * (INNER + 0.85));
    };
    state.trades.forEach(([a, b], n) => {
      const from = center(a);
      const to = center(b);
      if (from && to && this.travellers.filter((t) => t.kind === 'cart').length < 8) {
        this.travellers.push({ from, to, start: this.time + n * 0.2, dur: 4.6, color: WHITE, kind: 'cart' });
        this.travellers.push({ from: to, to: from, start: this.time + 1.0 + n * 0.2, dur: 4.6, color: WHITE, kind: 'cart' });
      }
      const ca = coastNear(a);
      const cb = coastNear(b);
      if (ca && cb && this.travellers.filter((t) => t.kind === 'boat').length < 6) {
        this.travellers.push({ from: ca, to: cb, start: this.time + 0.4 + n * 0.3, dur: 6.4, color: C(this.socs.get(a)?.color ?? '#ffffff'), kind: 'boat' });
      }
    });
    for (const mv of state.migrations) {
      const src = this.tilesOf(mv.from);
      const dst = this.tilesOf(mv.to);
      if (src.length === 0 || dst.length === 0) continue;
      for (let k = 0; k < Math.min(12, mv.count * 2); k++) {
        const a = src[Math.floor(this.random() * src.length)];
        const b = dst[Math.floor(this.random() * dst.length)];
        this.travellers.push({
          from: new THREE.Vector3(...this.spot(a, 0.4)),
          to: new THREE.Vector3(...this.spot(b, 0.4)),
          start: this.time + this.random() * 0.8,
          dur: 2.6,
          color: C(this.socs.get(mv.from)?.color ?? '#ffffff'),
          kind: 'migrant',
        });
      }
    }
  }

  private pickRole(soc: MapSociety): CitizenRole {
    const unrest = soc.unrest ?? 0;
    if (unrest > 0.24 && this.random() < clamp((unrest - 0.18) * 0.75, 0.1, 0.34)) return 'protester';
    const scholarChance = soc.tech > 1.1 ? clamp((soc.tech - 1.0) * 0.12, 0.08, 0.22) : 0.06;
    if (this.random() < scholarChance) return this.random() < 0.55 ? 'scholar' : 'scholarB';
    const farmShare = clamp(soc.foodLaborShare ?? 0.55, 0.22, 0.76);
    if (this.random() < farmShare) return this.random() < 0.65 ? 'farmer' : 'farmerB';
    return 'artisan';
  }

  private syncPeople(instant: boolean): void {
    const total = [...this.socs.values()].reduce((s, x) => s + x.population, 0);
    const scale = Math.min(0.42, MAX_PEOPLE / Math.max(1, total));
    for (const soc of this.socs.values()) {
      const own = this.tilesOf(soc.id);
      const want = own.length === 0 ? 0 : Math.max(4, Math.round(soc.population * scale));
      let mine = this.walkers.filter((w) => w.soc === soc.id);
      if (mine.length > want) {
        const drop = new Set(mine.slice(want));
        if (!instant) {
          let puffs = 0;
          for (const w of drop) if (puffs++ < 8) this.emit(w.ax, w.y + 0.15, w.az, '#949aa3', 3, { up: 0.3, spread: 0.12, size: 0.035, life: 0.8, gravity: -0.1 });
        }
        this.walkers = this.walkers.filter((w) => !drop.has(w));
        mine = mine.slice(0, want);
      }
      for (const w of mine) {
        if (this.tiles[w.tile].owner !== soc.id) this.route(w, own, soc);
        if (this.random() < 0.18) w.role = this.pickRole(soc);
      }
      for (let k = mine.length; k < want; k++) {
        const w: Walker = {
          soc: soc.id,
          role: this.pickRole(soc),
          ax: 0,
          az: 0,
          bx: 0,
          bz: 0,
          y: 0,
          speed: 0.16 + this.random() * 0.16,
          phase: this.random() * 12,
          tile: 0,
          scale: 0.9 + this.random() * 0.2,
        };
        this.route(w, own, soc);
        this.walkers.push(w);
      }
    }
    this.walkers = this.walkers.filter((w) => this.socs.has(w.soc));
  }

  private route(w: Walker, own: number[], soc?: MapSociety): void {
    const cap = soc ? this.capitals.get(soc.id) : undefined;
    if ((w.role === 'scholar' || w.role === 'scholarB' || w.role === 'protester') && cap !== undefined && this.random() < 0.72) {
      w.tile = cap;
    } else {
      w.tile = own[Math.floor(this.random() * own.length)];
    }
    const [ax, y, az] = this.spot(w.tile, 0.72);
    const [bx, , bz] = this.spot(w.tile, 0.72);
    Object.assign(w, { ax, az, bx, bz, y });
  }

  private syncSoldiers(instant: boolean): void {
    const state = this.state!;
    for (const soc of this.socs.values()) {
      const own = this.tilesOf(soc.id);
      const want = own.length === 0 ? 0 : Math.min(MAX_SOLDIERS / 3, Math.ceil(soc.soldiers * 0.8));
      let mine = this.soldiers.filter((s) => s.soc === soc.id);
      if (mine.length > want) {
        const drop = new Set(mine.slice(want));
        if (!instant) for (const s of drop) this.emit(s.x, s.y + 0.12, s.z, '#8a3228', 3, { up: 0.4, spread: 0.2, size: 0.04, life: 0.7 });
        this.soldiers = this.soldiers.filter((s) => !drop.has(s));
        mine = mine.slice(0, want);
      }
      const cap = this.capitals.get(soc.id);
      while (mine.length < want && cap !== undefined) {
        const [x, y, z] = this.spot(cap, 0.72);
        const s: Soldier = { soc: soc.id, raider: this.random() < 0.28, x, z, tx: x, tz: z, y, phase: this.random() * 6 };
        this.soldiers.push(s);
        mine.push(s);
      }
      if (own.length === 0) continue;
      const enemies = new Set([
        ...soc.atWarWith,
        ...state.battles.flatMap((b) => (b.winner === soc.id ? [b.loser] : b.loser === soc.id ? [b.winner] : [])),
      ]);
      const front = own.filter((i) => this.neighbors[i].some((j) => enemies.has(this.tiles[j].owner ?? '')));
      const fought = state.battles.filter((b) => b.winner === soc.id || b.loser === soc.id);
      mine.forEach((s, k) => {
        let tile = cap ?? own[0];
        let enemy: number | undefined;
        if (fought.length > 0 && k < mine.length * 0.7) {
          const b = fought[k % fought.length];
          const t = this.tiles[b.spot];
          const from = this.tiles[cap ?? own[0]].cell;
          const dx = from.x - t.cell.x;
          const dz = from.z - t.cell.z;
          const len = Math.hypot(dx, dz) || 1;
          const row = k % 5;
          s.tx = t.cell.x + (dx / len) * (0.28 + (k % 3) * 0.14) + (-dz / len) * (row - 2) * 0.18;
          s.tz = t.cell.z + (dz / len) * (0.28 + (k % 3) * 0.14) + (dx / len) * (row - 2) * 0.18;
          s.y = t.height;
          return;
        }
        if (front.length > 0) {
          tile = front[k % front.length];
          enemy = this.neighbors[tile].find((j) => enemies.has(this.tiles[j].owner ?? ''));
        }
        const t = this.tiles[tile];
        if (enemy !== undefined) {
          const e = this.tiles[enemy];
          const dx = e.cell.x - t.cell.x;
          const dz = e.cell.z - t.cell.z;
          const len = Math.hypot(dx, dz) || 1;
          const slot = (Math.floor(k / front.length) % 5) - 2;
          s.tx = t.cell.x + (dx / len) * 0.58 + (-dz / len) * slot * 0.18;
          s.tz = t.cell.z + (dz / len) * 0.58 + (dx / len) * slot * 0.18;
        } else {
          s.tx = t.cell.x - 0.5 + (k % 5) * 0.24;
          s.tz = t.cell.z + 0.65 + Math.floor(k / 5) * 0.2;
        }
        s.y = t.height;
      });
      if (instant) for (const s of mine) Object.assign(s, { x: s.tx, z: s.tz });
    }
    this.soldiers = this.soldiers.filter((s) => this.socs.has(s.soc));
  }

  private syncArcs(): void {
    for (const c of [...this.arcs.children]) {
      this.arcs.remove(c);
      (c as THREE.Mesh).geometry.dispose();
    }
    const done = new Set<string>();
    for (const soc of this.socs.values()) {
      for (const other of soc.allies) {
        const key = [soc.id, other].sort().join('|');
        const a = this.capitals.get(soc.id);
        const b = this.capitals.get(other);
        if (done.has(key) || a === undefined || b === undefined) continue;
        done.add(key);
        const p = this.tiles[a].cell;
        const q = this.tiles[b].cell;
        const curve = new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(p.x, 1.8, p.z),
          new THREE.Vector3((p.x + q.x) / 2, 4.3, (p.z + q.z) / 2),
          new THREE.Vector3(q.x, 1.8, q.z),
        );
        this.arcs.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 36, 0.032, 6), this.arcMat));
      }
    }
  }

  public reset(): void {
    this.state = null;
  }

  public populationOf(id: string): number {
    return this.socs.get(id)?.population ?? 0;
  }

  public anchors(): MapAnchor[] {
    const out: MapAnchor[] = [];
    for (const soc of this.socs.values()) {
      const i = this.capitals.get(soc.id);
      if (i === undefined) continue;
      const t = this.tiles[i];
      out.push({ id: soc.id, name: soc.name, color: soc.color, position: new THREE.Vector3(t.cell.x, t.height + 2.6, t.cell.z) });
    }
    return out;
  }

  public tilePosition(i: number): THREE.Vector3 {
    const t = this.tiles[i];
    return t ? new THREE.Vector3(t.cell.x, t.height, t.cell.z) : new THREE.Vector3();
  }

  public capitalOf(id: string): THREE.Vector3 | null {
    const i = this.capitals.get(id);
    return i === undefined ? null : this.tilePosition(i);
  }

  private houseKeyFor(look: SystemLook, tier: number): SpriteKey {
    if (tier >= 3 && (look === 'market' || look === 'social')) return 'towerModern';
    if (look === 'commons') return 'houseCommons';
    if (look === 'plan') return tier >= 3 ? 'towerModern' : 'housePlan';
    return 'houseMarket';
  }

  public update(dt: number): void {
    const state = this.state;
    if (!state) return;
    this.time += dt;
    const time = this.time;
    this.waterUniforms.uTime.value = time;
    this.terrainUniforms.uTime.value = time;
    (this.skyDome.material as THREE.ShaderMaterial).uniforms.uTime.value = time;
    (this.foam.material as THREE.MeshBasicMaterial).opacity = 0.3 + Math.sin(time * 1.4) * 0.08;
    const blend = 1 - Math.exp(-dt * 3.4);

    let fields = 0;
    let trees = 0;
    let borders = 0;
    let roads = 0;
    let docks = 0;
    let mills = 0;
    let boats = 0;
    let shadows = 0;
    let rings = 0;

    const pushShadow = (x: number, y: number, z: number, sx: number, sz = sx * 0.75) => {
      if (shadows >= MAX_SHADOWS) return;
      this.place(this.shadowDiscs, shadows++, x, y + 0.012, z, 0, sx, 1, sz);
    };

    const houseCounts = new Map<SpriteKey, number>();

    this.tiles.forEach((t, i) => {
      const pop = time - t.popAt;
      t.y = pop < 0.9 ? Math.sin((pop / 0.9) * Math.PI) * 0.32 : 0;
      t.color.lerp(t.target, blend);
      const top = t.height + t.y;
      this.place(this.top, i, t.cell.x, top, t.cell.z, 0, 1);
      this.place(this.side, i, t.cell.x, top, t.cell.z, 0, 1);
      this.top.setColorAt(i, pop < 0.35 ? this.col.copy(t.color).lerp(WHITE, 0.5 * (1 - pop / 0.35)) : t.color);

      const soc = t.owner ? this.socs.get(t.owner) : undefined;
      const cap = soc ? this.capitals.get(soc.id) === i : false;

      // Campos de trigo pintados à mão com variação orgânica de escala e posição
      const patches = t.valley && !t.owner ? (i % 3 === 0 ? 2 : 1) : cap ? 0 : i % 2 === 0 ? 1 : 0;
      for (let k = 0; k < patches; k++) {
        if (fields >= this.tiles.length * 2) break;
        const a = ((t.fieldAngle + k * 2.6 + (i % 5) * 0.28) * Math.PI) / 3 + 0.35;
        const dist = t.valley && !t.owner ? 0.24 + ((i + k * 3) % 4) * 0.08 : 0.44;
        const fx = t.cell.x + Math.cos(a) * dist;
        const fz = t.cell.z + Math.sin(a) * dist;
        const jitter = 0.86 + ((i * 7 + k * 13) % 5) * 0.07;
        const sc = (t.valley ? 0.76 : 0.64) * jitter;
        setBillboardInstance(this.fields, fields, fx, top - 0.02, fz, sc * 1.15, sc, (i + k) % 2 === 1, 0);
        const hunger = soc ? clamp(soc.hunger * 2.2, 0, 0.7) : 0;
        this.col.setRGB(1 - hunger * 0.25, 1 - hunger * 0.42, 1 - hunger * 0.52);
        this.fields.setColorAt(fields++, this.col);
      }

      // Árvores pintadas em aquarela nas margens dos hexágonos (com balanço sutil ao vento!)
      const treeSlots = cap ? 0 : t.valley && !t.owner ? (i % 2 === 0 ? 1 : 0) : (i % 3 === 0 ? 2 : 1);
      for (let k = 0; k < treeSlots; k++) {
        if (trees >= this.tiles.length * 4) break;
        const a = ((t.fieldAngle + 2 + k * 2) * Math.PI) / 3;
        const tx = t.cell.x + Math.cos(a) * 0.72;
        const tz = t.cell.z + Math.sin(a) * 0.72;
        const sc = 0.68 + ((i * 13 + k * 7) % 10) * 0.032;
        const sway = Math.sin(time * 1.4 + i + k) * 0.022;
        setBillboardInstance(this.trees, trees, tx, top - 0.02, tz, sc, sc, (i + k) % 2 === 0, sway);
        this.trees.setColorAt(trees++, WHITE);
        pushShadow(tx, top, tz, sc * 0.75);
      }

      if (soc) {
        const atWar = soc.atWarWith.length > 0;
        const borderColor = this.col.set(soc.color);
        if (this.lens === 'power' && atWar) {
          borderColor.lerp(C('#ff6854'), (0.5 + 0.5 * Math.sin(time * 6)) * 0.55);
        }

        // Fronteira cartográfica APENAS em terra firme entre sociedades diferentes
        DIRS.forEach(([dq, dr]) => {
          const q = t.cell.q + dq;
          const r = t.cell.r + dr;
          const j = this.neighbors[i].find((n) => this.tiles[n].cell.q === q && this.tiles[n].cell.r === r);
          if (j === undefined || this.tiles[j].owner === t.owner) return;
          const ang = Math.atan2(1.5 * dr, Math.sqrt(3) * (dq + dr / 2));
          const at = (d: number): [number, number] => [t.cell.x + Math.cos(ang) * d, t.cell.z + Math.sin(ang) * d];
          const [x, z] = at(INNER - 0.04);
          this.place(this.borders, borders, x, top + 0.01, z, Math.PI / 2 - ang, 1, atWar ? 1.6 : 1, 1);
          this.borders.setColorAt(borders, borderColor);
          const [gx, gz] = at(INNER - 0.13);
          this.place(this.borderGlow, borders, gx, top + 0.005, gz, Math.PI / 2 - ang, 1);
          this.borderGlow.setColorAt(borders++, borderColor);
        });

        // Cais pintado e veleiro ancorado no litoral
        if (t.coastAngles.length > 0 && (cap || (i % 3 === 0 && t.buildings >= 2)) && docks < this.tiles.length * 2) {
          const cAng = t.coastAngles[0];
          const dx = t.cell.x + Math.cos(cAng) * (INNER + 0.25);
          const dz = t.cell.z + Math.sin(cAng) * (INNER + 0.25);
          setBillboardInstance(this.docks, docks, dx, -0.34, dz, 0.85, 0.72, Math.cos(cAng) < 0, 0);
          this.docks.setColorAt(docks++, WHITE);
          if (boats < MAX_BOATS - 8) {
            const bx = t.cell.x + Math.cos(cAng) * (INNER + 0.86) + Math.sin(time * 0.85 + i) * 0.05;
            const bz = t.cell.z + Math.sin(cAng) * (INNER + 0.86) + Math.cos(time * 0.75 + i) * 0.05;
            const bob = -0.34 + Math.sin(time * 2.0 + i) * 0.02;
            setBillboardInstance(this.boatSprite, boats, bx, bob, bz, 0.72, 0.72, Math.cos(cAng) < 0, Math.sin(time * 1.7 + i) * 0.045);
            this.boatSprite.setColorAt(boats++, WHITE);
          }
        }

        // Moinho de vento pintado nas terras férteis
        if (t.hasWindmill && !cap && mills < this.tiles.length) {
          const ma = ((t.fieldAngle + 4) * Math.PI) / 3;
          const mx = t.cell.x + Math.cos(ma) * 0.48;
          const mz = t.cell.z + Math.sin(ma) * 0.48;
          setBillboardInstance(this.windmills, mills, mx, top - 0.02, mz, 0.88, 0.94, i % 2 === 0, Math.sin(time * 1.2 + i) * 0.012);
          this.windmills.setColorAt(mills++, WHITE);
          pushShadow(mx, top, mz, 0.65);
        }

        // Casas e torres pintadas à mão evoluindo com a tecnologia
        const slots = cap ? 2 : Math.min(3, t.buildings);
        for (let k = 0; k < slots; k++) {
          const a = ((t.fieldAngle + 1 + [0, 2, 4][k]) * Math.PI) / 3 + (k === 0 ? 0 : 0.35);
          const d = k === 0 && !cap ? 0.14 : cap ? 0.78 : 0.48;
          const tier = Math.max(1, t.tier - (k >= 2 ? 1 : 0));
          const key = this.houseKeyFor(soc.look, tier);
          const mesh = this.houseMeshes.get(key)!;
          const idx = houseCounts.get(key) ?? 0;
          if (idx >= 420) continue;
          const age = time - (t.grow[k] ?? -10);
          const grow = age <= 0 ? 0.001 : age < 0.7 ? back(age / 0.7) : 1;
          const hx = t.cell.x + Math.cos(a) * d;
          const hz = t.cell.z + Math.sin(a) * d;
          const baseSc = key === 'towerModern' ? 0.92 : 0.78;
          const sc = baseSc * (0.92 + ((i + k * 5) % 4) * 0.05);
          setBillboardInstance(mesh, idx, hx, top - 0.02, hz, sc, sc * grow, (i + k) % 2 === 1, 0);
          const hungry = clamp(soc.hunger * 1.8, 0, 0.42);
          this.col.setRGB(1 - hungry * 0.4, 1 - hungry * 0.45, 1 - hungry * 0.5);
          if (soc.look === 'social' || soc.look === 'feudal') this.col.lerp(C(soc.color), 0.14);
          mesh.setColorAt(idx, this.col);
          houseCounts.set(key, idx + 1);
          pushShadow(hx, top, hz, sc * 0.85);
        }
      }
    });

    // Malha viária em árvore natural ligando a capital às vilas
    for (const [ai, bi] of this.roadPairs) {
      if (roads >= this.tiles.length * 2) break;
      const ta = this.tiles[ai];
      const tb = this.tiles[bi];
      const soc = ta.owner ? this.socs.get(ta.owner) : undefined;
      if (!soc || tb.owner !== ta.owner) continue;
      const dx = tb.cell.x - ta.cell.x;
      const dz = tb.cell.z - ta.cell.z;
      const my = Math.max(ta.height + ta.y, tb.height + tb.y) + 0.004;
      this.place(this.roads, roads, (ta.cell.x + tb.cell.x) * 0.5, my, (ta.cell.z + tb.cell.z) * 0.5, Math.atan2(dx, dz), 1);
      this.roads.setColorAt(roads++, soc.tech >= 2.2 ? C('#c5c1b5') : C('#ceb98a'));
    }

    this.fields.count = fields;
    this.trees.count = trees;
    this.borders.count = borders;
    this.borderGlow.count = borders;
    this.roads.count = roads;
    this.docks.count = docks;
    this.windmills.count = mills;
    for (const [key, mesh] of this.houseMeshes) {
      mesh.count = houseCounts.get(key) ?? 0;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }

    // Capitais monumentais, bandeiras e fumaça
    for (const soc of this.socs.values()) {
      const i = this.capitals.get(soc.id);
      const l = this.landmark(soc);
      l.group.visible = i !== undefined;
      if (i === undefined) continue;
      const t = this.tiles[i];
      l.group.position.set(t.cell.x, t.height + t.y, t.cell.z);
      const lord = soc.overlord ? this.socs.get(soc.overlord) : undefined;
      l.lord.visible = !!lord;
      if (lord) {
        const mat = l.lord.material as THREE.MeshStandardMaterial;
        mat.color.set(lord.color);
        mat.emissive.set(lord.color).multiplyScalar(0.2);
      }
      for (const flag of [l.flag, l.lord]) {
        const p = flag.geometry.getAttribute('position') as THREE.BufferAttribute;
        for (let k = 0; k < p.count; k++) {
          const x = p.getX(k);
          p.setZ(k, Math.sin(x * 8.5 - time * 4.8) * 0.065 * x);
        }
        p.needsUpdate = true;
      }
      if (!soc.gone && soc.population > 12 && this.random() < dt * 2.5) {
        const puffColor = (soc.unrest ?? 0) > 0.45 ? '#484a52' : '#f4f6f7';
        this.emit(t.cell.x + (this.random() - 0.5) * 0.65, t.height + 1.0, t.cell.z + (this.random() - 0.5) * 0.65, puffColor, 1, {
          up: 0.42,
          spread: 0.06,
          size: 0.045,
          life: 1.4,
          gravity: -0.14,
        });
      }
    }

    // Personagens HD-2.5D com animação de caminhada, espelhamento, pausa de trabalho e anel de facção!
    const roleCounts = new Map<CitizenRole, number>();
    for (const w of this.walkers) {
      const soc = this.socs.get(w.soc);
      if (!soc) continue;
      const mesh = this.roleMeshes.get(w.role);
      if (!mesh) continue;
      const idx = roleCounts.get(w.role) ?? 0;
      if (idx >= MAX_PEOPLE) continue;

      const dx = w.bx - w.ax;
      const dz = w.bz - w.az;
      const len = Math.hypot(dx, dz) || 0.1;
      const hungerDrag = 1 - clamp(soc.hunger * 1.4, 0, 0.68);
      const pace = w.speed * hungerDrag * (w.role === 'protester' ? 1.25 : 1);

      const raw = (w.phase + (time * pace) / len) % 2.4;
      let k = 0;
      let dir = 1;
      let working = false;
      if (raw < 1.0) {
        k = raw;
        dir = 1;
      } else if (raw < 1.3) {
        k = 1.0;
        dir = 1;
        working = true;
      } else if (raw < 2.3) {
        k = 2.3 - raw;
        dir = -1;
      } else {
        k = 0;
        dir = -1;
        working = true;
      }

      const x = w.ax + dx * k;
      const z = w.az + dz * k;
      const moveX = dx * dir;
      const flipX = moveX < 0;
      const stepOsc = Math.sin(time * 9.5 * Math.max(0.4, pace * 3.0) + w.phase * 3);
      const hop = working ? (w.role === 'protester' ? Math.abs(Math.sin(time * 9 + w.phase)) * 0.05 : 0) : Math.abs(stepOsc) * 0.032;
      const tilt = working
        ? w.role === 'farmer' || w.role === 'farmerB'
          ? Math.sin(time * 6 + w.phase) * 0.14
          : w.role === 'protester'
            ? Math.sin(time * 10 + w.phase) * 0.12
            : 0
        : stepOsc * 0.065;
      const baseY = w.y + this.tiles[w.tile].y;
      const h = 0.56 * w.scale;
      const squash = working ? 1 : 1 + (Math.abs(stepOsc) - 0.4) * 0.07;

      setBillboardInstance(mesh, idx, x, baseY + hop, z, h / squash, h * squash, flipX, tilt);
      const famTint = this.col.copy(WHITE).lerp(C(soc.color), 0.14);
      mesh.setColorAt(idx, famTint);
      roleCounts.set(w.role, idx + 1);

      pushShadow(x, baseY, z, 0.34 * w.scale);
      if (rings < MAX_PEOPLE + MAX_SOLDIERS) {
        this.place(this.factionRings, rings, x, baseY + 0.016, z, 0, w.scale);
        this.factionRings.setColorAt(rings++, C(soc.color));
      }
    }
    for (const [role, mesh] of this.roleMeshes) {
      mesh.count = roleCounts.get(role) ?? 0;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }

    // Soldados HD-2.5D
    let nSoldiers = 0;
    let nRaiders = 0;
    const step = 1 - Math.exp(-dt * 3.5);
    for (const s of this.soldiers) {
      const soc = this.socs.get(s.soc);
      if (!soc) continue;
      const dx = s.tx - s.x;
      const dz = s.tz - s.z;
      s.x += dx * step;
      s.z += dz * step;
      const moving = Math.hypot(dx, dz) > 0.04;
      const fighting = this.battleZones.some((b) => b.until > time && Math.hypot(this.tiles[b.spot].cell.x - s.x, this.tiles[b.spot].cell.z - s.z) < 1.2);
      const osc = Math.sin(time * (fighting ? 13 : 9) + s.phase);
      const hop = moving || fighting ? Math.abs(osc) * (fighting ? 0.09 : 0.036) : 0;
      const tilt = fighting ? osc * 0.2 : moving ? osc * 0.07 : 0;
      const flipX = dx < -0.01;
      const h = 0.64;

      if (s.raider && nRaiders < MAX_SOLDIERS) {
        setBillboardInstance(this.raiderSprite, nRaiders, s.x, s.y + hop, s.z, h * 1.05, h, flipX, tilt);
        this.raiderSprite.setColorAt(nRaiders++, this.col.copy(WHITE).lerp(C(soc.color), 0.16));
      } else if (nSoldiers < MAX_SOLDIERS) {
        setBillboardInstance(this.soldierSprite, nSoldiers, s.x, s.y + hop, s.z, h, h, flipX, tilt);
        this.soldierSprite.setColorAt(nSoldiers++, this.col.copy(WHITE).lerp(C(soc.color), 0.16));
      }
      pushShadow(s.x, s.y, s.z, 0.42);
      if (rings < MAX_PEOPLE + MAX_SOLDIERS) {
        this.place(this.factionRings, rings, s.x, s.y + 0.018, s.z, 0, 1.18);
        this.factionRings.setColorAt(rings++, C(soc.color));
      }
    }
    this.soldierSprite.count = nSoldiers;
    this.raiderSprite.count = nRaiders;

    // Batalhas, incêndios, tributo
    this.battleZones = this.battleZones.filter((b) => b.until > time);
    for (const b of this.battleZones) {
      if (this.random() < dt * 26) {
        const [x, y, z] = this.spot(b.spot, 0.55);
        const roll = this.random();
        this.emit(x, y + 0.15, z, roll < 0.45 ? '#cbb694' : roll < 0.75 ? '#ffd46e' : '#ff683b', roll < 0.45 ? 3 : 5, {
          up: roll < 0.45 ? 0.45 : 1.35,
          spread: 0.5,
          size: roll < 0.45 ? 0.095 : 0.032,
          life: roll < 0.45 ? 1 : 0.45,
          gravity: roll < 0.45 ? 0.1 : 2.4,
        });
      }
    }
    this.fires = this.fires.filter((f) => f.until > time);
    for (const f of this.fires) {
      const i = this.capitals.get(f.soc);
      if (i === undefined || this.random() > dt * 40) continue;
      const [x, y, z] = this.spot(i, 0.6);
      this.emit(x, y + 0.18, z, this.random() < 0.55 ? '#ff7a2f' : '#35373e', 4, { up: 1.1, spread: 0.15, size: 0.085, life: 1.3, gravity: -0.35 });
    }
    for (const soc of this.socs.values()) {
      if (!soc.overlord) continue;
      const a = this.capitals.get(soc.id);
      const b = this.capitals.get(soc.overlord);
      if (a === undefined || b === undefined || this.random() > dt * 3.5) continue;
      this.travellers.push({ from: this.tilePosition(a), to: this.tilePosition(b), start: time, dur: 2.2, color: C('#ffcf3f'), kind: 'coin' });
    }

    // Viajantes: carroças cobertas, veleiros mercantes, migrantes e tributo
    this.travellers = this.travellers.filter((t) => time < t.start + t.dur);
    let carts = 0;
    for (const t of this.travellers) {
      const k = (time - t.start) / t.dur;
      if (k < 0) continue;
      const u = smooth(k);
      this.v.lerpVectors(t.from, t.to, u);
      const x = this.v.x;
      const y = this.v.y;
      const z = this.v.z;
      if (t.kind === 'cart' && carts < 40) {
        const flipX = t.to.x < t.from.x;
        const bounce = Math.abs(Math.sin(time * 10)) * 0.02;
        setBillboardInstance(this.cartSprite, carts, x, y + bounce, z, 0.72, 0.64, flipX, 0);
        this.cartSprite.setColorAt(carts++, WHITE);
        pushShadow(x, y, z, 0.58);
      } else if (t.kind === 'boat' && boats < MAX_BOATS) {
        const midLen = Math.hypot(x, z) || 1;
        const push = Math.sin(u * Math.PI) * 1.5;
        const bx = x + (x / midLen) * push;
        const bz = z + (z / midLen) * push;
        const bob = -0.33 + Math.sin(time * 2.4 + u * 8) * 0.025;
        setBillboardInstance(this.boatSprite, boats, bx, bob, bz, 0.84, 0.84, t.to.x < t.from.x, Math.sin(time * 2 + u * 6) * 0.05);
        this.boatSprite.setColorAt(boats++, WHITE);
      } else if (t.kind === 'migrant') {
        const arc = Math.sin(u * Math.PI) * 0.45;
        this.emit(x, y + 0.22 + arc, z, `#${t.color.getHexString()}`, 1, { up: 0, spread: 0.01, size: 0.055, life: 0.16, gravity: 0 });
      } else if (t.kind === 'coin') {
        this.emit(x, y + 0.45 + Math.sin(u * Math.PI) * 2.2, z, '#ffcf3f', 1, { up: 0, spread: 0.01, size: 0.085, life: 0.18, gravity: 0 });
      }
    }
    this.cartSprite.count = carts;
    this.boatSprite.count = boats;
    this.shadowDiscs.count = shadows;
    this.factionRings.count = rings;

    // Partículas
    let count = 0;
    for (const p of this.particles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const k = clamp(p.life / p.max, 0, 1);
      this.place(this.particleMesh, count, p.x, p.y, p.z, p.life * 3, p.size * Math.min(1, k * 2.2));
      this.particleMesh.setColorAt(count++, p.color);
    }
    this.particleMesh.count = count;
    if (this.particles.length > 0 && count === 0) this.particles = [];

    for (const mesh of [
      this.top,
      this.side,
      this.fields,
      this.borders,
      this.borderGlow,
      this.trees,
      this.foam,
      this.roads,
      this.docks,
      this.windmills,
      this.soldierSprite,
      this.raiderSprite,
      this.boatSprite,
      this.cartSprite,
      this.shadowDiscs,
      this.factionRings,
      this.particleMesh,
    ]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  public dispose(): void {
    disposeObjectTree(this.group);
    this.arcMat.dispose();
    for (const tex of this.ownedTextures) tex.dispose();
    this.ownedTextures = [];
    this.spriteTex.clear();
    this.group.clear();
    this.landmarks.clear();
    this.houseMeshes.clear();
    this.roleMeshes.clear();
  }
}

/** Luz solar cinematográfica e sombras suaves do mapa: o jogo e o estúdio de vídeo compartilham. */
export function lightSocietyScene(scene: THREE.Scene, renderer: THREE.WebGLRenderer, radius = 9): THREE.Object3D[] {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const hemi = new THREE.HemisphereLight(0xd4e8fa, 0x766248, 1.25);
  const sun = new THREE.DirectionalLight(0xffe9c7, 2.35);
  sun.position.set(-13, 18, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const d = radius + 2.6;
  Object.assign(sun.shadow.camera, { left: -d, right: d, top: d, bottom: -d, near: 2, far: 64 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.025;
  const fill = new THREE.DirectionalLight(0x94c8ed, 0.65);
  fill.position.set(14, 9, -13);
  scene.add(hemi, sun, fill);
  return [hemi, sun, fill];
}
