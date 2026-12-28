/**
 * Mapa vivo das Sociedades no padrão MustacheAI Arena / Bosque da Vigília (DIR-05):
 *  - Lajes hexagonais chanfradas com rejunte escuro e textura procedural nítida (64×64 Nearest + mipmap).
 *  - Base arquitetônica escura destacando o arquipélago sobre um entorno alpino/fiorde frio e dessaturado.
 *  - 6 cidadelas monumentais 3D low-poly, casas em 4 níveis, moinhos, fardos de trigo, pinheiros 3-cones.
 *  - Personagens 3D low-poly articulados estilo MustacheAI (cartola/bigode, anão mineiro, supervisor,
 *    rebelde de bandana, monarca coroado e soldados de elmo/machado) + discos de sombra de contato.
 *  - Zero sprites AI pixelados, zero nuvens/grão/bloom.
 */
import * as THREE from 'three';
import { hexMap, type HexCell } from '../engine/hexMap';
import type { MapSociety, MapState, SystemLook } from '../engine/mapState';
import {
  ALL_ARCHETYPES,
  LowPolyBuilder,
  arenaSlabTint,
  buildArchetypeRig,
  buildBerryBush,
  buildBoatGeometry,
  buildBosquePine,
  buildCapitalGeometry,
  buildCartGeometry,
  buildGlacialPond,
  buildHouseTierGeometry,
  buildWheatBaleGeometry,
  buildWindmillGeometry,
  createArenaMaterial,
  createArenaSlabTexture,
  createContactShadowDiscGeo,
  createContactShadowMaterial,
  vividTeamColor,
  type ArticulatedRig,
  type CharacterArchetype,
  type RGB,
} from './arenaStyle';

export type MapLens = 'world' | 'wealth' | 'food' | 'power';

const R = 1.1;
const INNER = R * Math.sqrt(3) / 2;
const DIRS: ReadonlyArray<[number, number]> = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

const MAX_PEOPLE = 72;
const MAX_SOLDIERS = 48;
const MAX_PARTICLES = 160;
const MAX_SHADOWS = 640;
const MAX_BOATS = 28;
const MAX_CARTS = 24;

const WHITE = new THREE.Color('#ffffff');
const SLAB_NEUTRAL = new THREE.Color('#7492a1');
const SLAB_VALLEY = new THREE.Color('#84a2ae');
const SLAB_DRY = new THREE.Color('#9e8b74');

const C = (hex: string) => new THREE.Color(hex);
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const back = (t: number) => 1 + 2.7 * Math.pow(t - 1, 3) + 1.7 * Math.pow(t - 1, 2);

function rng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function box(w: number, h: number, d: number): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  b.box(0, -h / 2, 0, w, h, d, [1, 1, 1]);
  return b.toGeometry();
}

/** Topo hexagonal chanfrado com leve recuo (`R * 0.962`) para formar o rejunte escuro entre todas as lajes. */
function buildHexTopGeo(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const rTop = R * 0.955;
  const rEdge = R * 0.968;
  const h = 0.08;
  const white: RGB = [1, 1, 1];

  // Topo em 6 triângulos com UV centrada para alinhar textura de laje
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const unlit: number[] = [];
  const team: number[] = [];

  const push = (x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number) => {
    pos.push(x, y, z);
    norm.push(nx, ny, nz);
    uv.push(u, v);
    col.push(1, 1, 1);
    unlit.push(0);
    team.push(0);
  };

  for (let i = 0; i < 6; i++) {
    const a0 = Math.PI / 6 + (i * Math.PI) / 3;
    const a1 = Math.PI / 6 + ((i + 1) * Math.PI) / 3;
    const x0 = Math.cos(a0) * rTop, z0 = Math.sin(a0) * rTop;
    const x1 = Math.cos(a1) * rTop, z1 = Math.sin(a1) * rTop;
    push(0, 0, 0, 0, 1, 0, 0.5, 0.5);
    push(x1, 0, z1, 0, 1, 0, 0.5 + (x1 / (rTop * 2)) * 0.92, 0.5 + (z1 / (rTop * 2)) * 0.92);
    push(x0, 0, z0, 0, 1, 0, 0.5 + (x0 / (rTop * 2)) * 0.92, 0.5 + (z0 / (rTop * 2)) * 0.92);

    // Chanfro lateral escuro da própria laje
    const bx0 = Math.cos(a0) * rEdge, bz0 = Math.sin(a0) * rEdge;
    const bx1 = Math.cos(a1) * rEdge, bz1 = Math.sin(a1) * rEdge;
    const angMid = (a0 + a1) * 0.5;
    const nx = Math.cos(angMid), nz = Math.sin(angMid);
    push(bx0, -h, bz0, nx, 0.25, nz, 0.04, 0.04);
    push(bx1, -h, bz1, nx, 0.25, nz, 0.96, 0.04);
    push(x1, 0, z1, nx, 0.25, nz, 0.96, 0.96);

    push(bx0, -h, bz0, nx, 0.25, nz, 0.04, 0.04);
    push(x1, 0, z1, nx, 0.25, nz, 0.96, 0.96);
    push(x0, 0, z0, nx, 0.25, nz, 0.04, 0.96);
  }
  void b;
  void white;

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aUnlit', new THREE.Float32BufferAttribute(unlit, 1));
  g.setAttribute('aTeam', new THREE.Float32BufferAttribute(team, 1));
  return g;
}

/** Base estrutural de pedra azul-ardósia escura sob cada hexágono (dá moldura arquitetônica limpa e zero buracos). */
function buildHexBaseGeo(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const topRim: RGB = [0.22, 0.31, 0.38];
  const wallDark: RGB = [0.16, 0.23, 0.29];
  // Plataforma com leve folga externa para fechar perfeitamente os rejuntes entre hexágonos vizinhos
  b.prism(0, -0.14, 0, R * 1.008, R * 1.008, R * 1.004, R * 1.004, 0.115, topRim, { sides: 6, rotY: Math.PI / 6 });
  b.prism(0, -0.82, 0, R * 1.04, R * 1.04, R * 1.008, R * 1.008, 0.68, wallDark, { sides: 6, rotY: Math.PI / 6 });
  return b.toGeometry();
}

/** Placa de gelo/espuma costeira facetada estilo Bosque da Vigília. */
function buildFrostEdgeGeo(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  b.box(0, 0, 0, R * 0.94, 0.025, 0.26, [0.78, 0.86, 0.91]);
  return b.toGeometry();
}

/** Pinheiro 3-cones com capa de neve do Bosque da Vigília (100% 3D low-poly). */
function buildSinglePineGeo(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  buildBosquePine(b, 0, 0, 0, 1.0);
  return b.toGeometry();
}

/** Iluminação limpa de palco para compatibilidade com World3DController e cz-estudio/mapa. */
export function lightSocietyScene(scene: THREE.Scene, renderer: THREE.WebGLRenderer): THREE.Object3D[] {
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = false;
  const hemi = new THREE.HemisphereLight('#d6e5f0', '#2a3d49', 1.15);
  const sun = new THREE.DirectionalLight('#fff6e8', 1.55);
  sun.position.set(-14, 28, 14);
  const lights: THREE.Object3D[] = [hemi, sun];
  for (const l of lights) scene.add(l);
  return lights;
}

function archetypeForSociety(look: SystemLook): CharacterArchetype {
  if (look === 'market') return 'tycoon';
  if (look === 'plan') return 'miner';
  if (look === 'commons') return 'rebel';
  if (look === 'social') return 'supervisor';
  return 'monarch';
}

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
  tier: 1 | 2 | 3 | 4;
  grow: number[];
  fieldAngle: number;
  valley: boolean;
  coastAngles: number[];
  hasWindmill: boolean;
}

interface Walker {
  soc: string;
  arch: CharacterArchetype;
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

interface ActorPool {
  rig: ArticulatedRig;
  body: THREE.InstancedMesh;
  leftLeg: THREE.InstancedMesh;
  rightLeg: THREE.InstancedMesh;
  leftArm: THREE.InstancedMesh;
  rightArm: THREE.InstancedMesh;
  count: number;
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
  private state: MapState | null = null;
  private socs = new Map<string, MapSociety>();
  private capitals = new Map<string, number>();
  private landmarks = new Map<string, { group: THREE.Group; flag: THREE.Mesh; lord: THREE.Mesh; look: SystemLook }>();

  // Campos preservados para `dispose.test.ts`
  private top!: THREE.InstancedMesh;
  private side!: THREE.InstancedMesh;
  private fields!: THREE.InstancedMesh;
  private borders!: THREE.InstancedMesh;
  private borderGlow!: THREE.InstancedMesh;
  private trees!: THREE.InstancedMesh;
  private foam!: THREE.InstancedMesh;

  // Camadas 3D low-poly MustacheAI Arena
  private windmills!: THREE.InstancedMesh;
  private houseMeshes = new Map<1 | 2 | 3 | 4, THREE.InstancedMesh>();
  private actorPools = new Map<CharacterArchetype, ActorPool>();
  private boatMesh: THREE.InstancedMesh;
  private cartMesh: THREE.InstancedMesh;
  private shadowDiscs: THREE.InstancedMesh;
  private particleMesh: THREE.InstancedMesh;

  private walkers: Walker[] = [];
  private soldiers: Soldier[] = [];
  private particles: Particle[] = [];
  private particleCursor = 0;
  private travellers: Traveller[] = [];
  private battleZones: Array<{ spot: number; until: number; winner: string; loser: string }> = [];
  private fires: Array<{ soc: string; until: number }> = [];
  private arcs = new THREE.Group();
  private arcMat = new THREE.MeshBasicMaterial({ color: C('#6fe3b0'), transparent: true, opacity: 0.78, toneMapped: false });

  private waterMesh: THREE.Mesh;
  private slabTex: THREE.DataTexture;
  private actorMat: THREE.ShaderMaterial;
  private buildingMat: THREE.ShaderMaterial;
  private ownedDisposables: Array<{ dispose: () => void }> = [];

  private readonly dummy = new THREE.Object3D();
  private readonly rootMat = new THREE.Matrix4();
  private readonly partMat = new THREE.Matrix4();
  private readonly localMat = new THREE.Matrix4();
  private readonly tmpPos = new THREE.Vector3();
  private readonly tmpScale = new THREE.Vector3();
  private readonly tmpQuat = new THREE.Quaternion();
  private readonly tmpEuler = new THREE.Euler();
  private readonly col = new THREE.Color();

  constructor() {
    this.slabTex = createArenaSlabTexture(31125);
    this.ownedDisposables.push(this.slabTex);

    this.actorMat = createArenaMaterial({
      isActor: true,
      useInstanceColor: true,
      bosqueTone: 1,
      fogColor: '#9eb4c4',
      fogNear: 34,
      fogFar: 120,
    });
    this.buildingMat = createArenaMaterial({
      isActor: true,
      useInstanceColor: true,
      bosqueTone: 1,
      fogColor: '#9eb4c4',
      fogNear: 34,
      fogFar: 120,
    });
    this.ownedDisposables.push(this.actorMat, this.buildingMat);

    // Casas em 4 níveis arquitetônicos 3D low-poly
    for (const tier of [1, 2, 3, 4] as const) {
      const geo = buildHouseTierGeometry(tier);
      const mesh = this.instanced(geo, this.buildingMat, 260);
      this.houseMeshes.set(tier, mesh);
      this.ownedDisposables.push(geo);
    }

    // Pools articulados de personagens 3D low-poly estilo MustacheAI
    for (const arch of ALL_ARCHETYPES) {
      const rig = buildArchetypeRig(arch);
      const max = arch === 'brute' ? MAX_SOLDIERS + 12 : MAX_PEOPLE;
      const body = this.instanced(rig.body, this.actorMat, max);
      const leftLeg = this.instanced(rig.leftLeg, this.actorMat, max);
      const rightLeg = this.instanced(rig.rightLeg, this.actorMat, max);
      const leftArm = this.instanced(rig.leftArm, this.actorMat, max);
      const rightArm = this.instanced(rig.rightArm, this.actorMat, max);
      this.actorPools.set(arch, { rig, body, leftLeg, rightLeg, leftArm, rightArm, count: 0 });
      this.ownedDisposables.push(rig.body, rig.leftLeg, rig.rightLeg, rig.leftArm, rig.rightArm);
    }

    // Barcos e carroças 3D low-poly
    const boatGeo = buildBoatGeometry();
    const cartGeo = buildCartGeometry();
    this.boatMesh = this.instanced(boatGeo, this.buildingMat, MAX_BOATS);
    this.cartMesh = this.instanced(cartGeo, this.buildingMat, MAX_CARTS);
    this.ownedDisposables.push(boatGeo, cartGeo);

    // Discos de sombra de contato limpos (zero shadow map)
    const shGeo = createContactShadowDiscGeo();
    const shMat = createContactShadowMaterial();
    this.shadowDiscs = this.instanced(shGeo, shMat, MAX_SHADOWS);
    this.shadowDiscs.renderOrder = 1;
    this.ownedDisposables.push(shGeo, shMat);

    // Partículas geométricas simbólicas (faíscas de batalha, fumaça de crise)
    const pGeo = box(1, 1, 1);
    const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.particleMesh = this.instanced(pGeo, pMat, MAX_PARTICLES);
    this.ownedDisposables.push(pGeo, pMat);

    // Plano alpino nevado estilo Bosque da Vigília envolvendo o arquipélago + ilhotas de pinheiros e lagoas geladas
    const waterB = new LowPolyBuilder();
    waterB.box(0, -1.24, 0, 260, 0.44, 260, [0.84, 0.89, 0.93]);
    // Lagoa glacial ampla sob o arquipélago (dá contraste nítido com a borda escura das lajes)
    waterB.prism(0, -0.805, 0, 12.6, 12.6, 12.2, 12.2, 0.025, [0.46, 0.62, 0.72], { sides: 16 });
    waterB.prism(0, -0.78, 0, 11.4, 11.4, 11.1, 11.1, 0.022, [0.56, 0.72, 0.81], { sides: 16 });
    // Ilhotas nevadas, lagoas congeladas, pinheiros 3-cones e arbustos com bagas ao redor do tabuleiro!
    const envRng = rng(404);
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2 + (envRng() - 0.5) * 0.14;
      const dist = 12.6 + (i % 2) * 2.6 + envRng() * 2.4;
      const px = Math.cos(a) * dist;
      const pz = Math.sin(a) * dist;
      const h = 1.9 + envRng() * 1.4;
      buildBosquePine(waterB, px, -0.80, pz, h);
      if (i % 3 === 0) {
        buildBerryBush(waterB, px + Math.cos(a + 0.4) * 1.1, -0.80, pz + Math.sin(a + 0.4) * 1.1, 0.85, i);
      }
    }
    for (const [gx, gz, rx, rz] of [[-12.5, -10.5, 2.3, 1.4], [12.8, -9.8, 2.5, 1.5], [-13.2, 8.8, 2.1, 1.4], [12.4, 9.6, 2.4, 1.5]]) {
      buildGlacialPond(waterB, gx, -0.79, gz, rx, rz);
    }
    const waterGeo = waterB.toGeometry();
    const waterMat = createArenaMaterial({
      bosqueTone: 1,
      fogColor: '#b5c8d6',
      fogNear: 34,
      fogFar: 118,
    });
    this.waterMesh = new THREE.Mesh(waterGeo, waterMat);
    this.ownedDisposables.push(waterGeo, waterMat);

    this.group.add(this.waterMesh, this.arcs);
  }

  private instanced(geo: THREE.BufferGeometry, mat: THREE.Material, max: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, max);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < max; i++) mesh.setColorAt(i, WHITE);
    this.group.add(mesh);
    return mesh;
  }

  public setLens(lens: MapLens): void {
    this.lens = lens;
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

  private build(state: MapState): void {
    const n = state.owners.length;
    const map = hexMap(n);
    this.neighbors = map.neighbors;
    this.random = rng(7 + n);
    this.radius = Math.max(...map.cells.map((c) => Math.hypot(c.x, c.z))) + R;

    for (const old of [this.top, this.side, this.fields, this.borders, this.borderGlow, this.trees, this.foam, this.windmills]) {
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

    // Lajes hexagonais com textura procedural nítida de pedra/metal MustacheAI + rejunte escuro
    const topMat = createArenaMaterial({
      slabMap: this.slabTex,
      uvScale: 1.0,
      useInstanceColor: true,
      tintAll: true,
      bosqueTone: 1,
      fogColor: '#b5c8d6',
      fogNear: 34,
      fogFar: 120,
    });
    this.top = this.instanced(buildHexTopGeo(), topMat, n);

    const sideMat = createArenaMaterial({
      bosqueTone: 1,
      fogColor: '#b5c8d6',
      fogNear: 34,
      fogFar: 120,
    });
    this.side = this.instanced(buildHexBaseGeo(), sideMat, n);

    // Fardos de trigo 3D low-poly no vale fértil + pinheiros 3-cones do Bosque + moinhos
    const fieldMat = createArenaMaterial({ isActor: true, useInstanceColor: false, bosqueTone: 1, fogColor: '#b5c8d6', fogNear: 34, fogFar: 120 });
    this.fields = this.instanced(buildWheatBaleGeometry(), fieldMat, n * 2);

    const treeMat = createArenaMaterial({ bosqueTone: 1, fogColor: '#b5c8d6', fogNear: 34, fogFar: 120 });
    this.trees = this.instanced(buildSinglePineGeo(), treeMat, n * 3);

    const millMat = createArenaMaterial({ isActor: true, useInstanceColor: true, tintAll: false, bosqueTone: 1, fogColor: '#b5c8d6', fogNear: 34, fogFar: 120 });
    this.windmills = this.instanced(buildWindmillGeometry(), millMat, n);

    // Fronteiras arquitetônicas limpas entre territórios diferentes
    this.borders = this.instanced(
      box(R * 0.94, 0.036, 0.075),
      new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
      n * 6,
    );
    this.borderGlow = this.instanced(
      box(R * 0.96, 0.012, 0.16),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.35, depthWrite: false, toneMapped: false }),
      n * 6,
    );
    this.foam = this.instanced(
      buildFrostEdgeGeo(),
      createArenaMaterial({ bosqueTone: 1, fogColor: '#9eb4c4', fogNear: 34, fogFar: 120 }),
      n * 6,
    );

    const valleyCount = state.owners.filter((o) => o === null).length;
    this.tiles = map.cells.map((cell, i) => {
      const owner = state.owners[i];
      const isValley = i < valleyCount;
      // Altura limpa e contínua (degrau sutil entre o vale e o planalto)
      const hill = isValley ? 0.0 : 0.045;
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
        hasWindmill: !isValley && this.random() < 0.18,
      };
    });

    let foam = 0;
    this.tiles.forEach((t, i) => {
      DIRS.forEach(([dq, dr]) => {
        const nbrIdx = this.neighbors[i].find((j) => map.cells[j].q === t.cell.q + dq && map.cells[j].r === t.cell.r + dr);
        if (nbrIdx === undefined) {
          const ang = Math.atan2(1.5 * dr, Math.sqrt(3) * (dq + dr / 2));
          t.coastAngles.push(ang);
          this.place(
            this.foam,
            foam++,
            t.cell.x + Math.cos(ang) * (INNER + 0.16),
            -0.785,
            t.cell.z + Math.sin(ang) * (INNER + 0.16),
            Math.PI / 2 - ang,
            1.02,
          );
        }
      });
    });
    this.foam.count = foam;
    this.top.count = n;
    this.side.count = n;
  }

  private place(
    mesh: THREE.InstancedMesh,
    i: number,
    x: number,
    y: number,
    z: number,
    ry = 0,
    sx = 1,
    sy = sx,
    sz = sx,
  ): void {
    this.dummy.position.set(x, y, z);
    this.dummy.rotation.set(0, ry, 0);
    this.dummy.scale.set(sx, sy, sz);
    this.dummy.updateMatrix();
    mesh.setMatrixAt(i, this.dummy.matrix);
  }

  private tilesOf(id: string): number[] {
    const out: number[] = [];
    this.tiles.forEach((t, i) => {
      if (t.owner === id) out.push(i);
    });
    return out;
  }

  private updateCapitals(): void {
    for (const soc of this.socs.values()) {
      const own = this.tilesOf(soc.id);
      if (own.length === 0) {
        this.capitals.delete(soc.id);
        continue;
      }
      const cur = this.capitals.get(soc.id);
      if (cur !== undefined && this.tiles[cur]?.owner === soc.id) continue;
      let cx = 0, cz = 0;
      for (const i of own) { cx += this.tiles[i].cell.x; cz += this.tiles[i].cell.z; }
      cx /= own.length; cz /= own.length;
      let best = own[0], bestD = Infinity;
      for (const i of own) {
        const t = this.tiles[i];
        const d = Math.hypot(t.cell.x - cx, t.cell.z - cz);
        if (d < bestD) { bestD = d; best = i; }
      }
      this.capitals.set(soc.id, best);
    }
    for (const [id, l] of [...this.landmarks.entries()]) {
      if (!this.capitals.has(id)) {
        this.group.remove(l.group);
        disposeObjectTree(l.group);
        this.landmarks.delete(id);
      }
    }
  }

  private landmark(soc: MapSociety) {
    let l = this.landmarks.get(soc.id);
    if (l && l.look === soc.look) return l;
    if (l) {
      this.group.remove(l.group);
      disposeObjectTree(l.group);
    }
    const group = new THREE.Group();
    const color = vividTeamColor(soc.color);
    const monGeo = buildCapitalGeometry(soc.look, `#${color.getHexString()}`);
    const monMat = createArenaMaterial({
      isActor: true,
      bosqueTone: 1,
      fogColor: '#9eb4c4',
      fogNear: 34,
      fogFar: 120,
    });
    const monMesh = new THREE.Mesh(monGeo, monMat);
    monMesh.scale.setScalar(1.06);
    group.add(monMesh);

    // Mastro e bandeira 3D low-poly da sociedade
    const poleB = new LowPolyBuilder();
    poleB.taper([0.82, 0.0, 0.22], [0.82, 2.52, 0.22], 0.036, 0.026, [0.26, 0.31, 0.36], { sides: 6 });
    poleB.prism(0.82, 2.52, 0.22, 0.075, 0.075, 0.015, 0.015, 0.14, [0.97, 0.79, 0.26], { sides: 6 });
    const poleMesh = new THREE.Mesh(poleB.toGeometry(), monMat);

    const clothGeo = () => new THREE.PlaneGeometry(0.76, 0.42, 8, 1).translate(0.38, 0, 0);
    const flag = new THREE.Mesh(clothGeo(), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, toneMapped: false }));
    flag.position.set(0.82, 2.26, 0.22);
    const lord = new THREE.Mesh(clothGeo(), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, toneMapped: false }));
    lord.position.set(0.82, 1.76, 0.22);
    lord.visible = false;

    group.add(poleMesh, flag, lord);
    this.group.add(group);
    l = { group, flag, lord, look: soc.look };
    this.landmarks.set(soc.id, l);
    return l;
  }

  private emit(
    x: number,
    y: number,
    z: number,
    color: string,
    count: number,
    opts: { up?: number; spread?: number; size?: number; life?: number; gravity?: number } = {},
  ): void {
    const { up = 0.6, spread = 0.5, size = 0.07, life = 1, gravity = 0.8 } = opts;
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
        size: size * (0.7 + this.random() * 0.6),
        gravity,
        color: c,
      };
      if (this.particles.length < MAX_PARTICLES) this.particles.push(p);
      else this.particles[this.particleCursor++ % MAX_PARTICLES] = p;
    }
  }

  private spot(i: number, spread = 0.56): [number, number, number] {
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
      const hunger = soc ? clamp(soc.hunger * 2.4, 0, 1) : 0;
      const wear = clamp((1 - t.level / (t.valley ? 1.5 : 1)) * 1.1, 0, 1);

      if (this.lens === 'wealth') {
        if (!soc) t.target.set('#506470');
        else {
          const gdp = soc.gdpPerCapita ?? 1.5;
          const rel = clamp((gdp - minGdp * 0.75) / (maxGdp - minGdp * 0.75), 0, 1);
          t.target.set('#3a6ea8').lerp(C('#42c998'), clamp(rel * 1.45, 0, 1)).lerp(C('#f7cf48'), Math.max(0, (rel - 0.45) * 1.9));
        }
        return;
      }

      if (this.lens === 'food') {
        const fertility = clamp(t.level / 1.5, 0, 1);
        t.target.set('#c45b3e').lerp(C('#e5cf5c'), fertility).lerp(C('#55c76b'), Math.max(0, (fertility - 0.4) * 1.7));
        if (soc && hunger > 0.08) t.target.lerp(C('#e03b31'), clamp(hunger * 0.9, 0, 0.85));
        return;
      }

      if (this.lens === 'power') {
        if (!soc) t.target.set('#50626c');
        else {
          const mil = clamp((soc.military ?? soc.soldiers * 6) / maxMil, 0, 1);
          const unrest = clamp(soc.unrest ?? 0, 0, 1);
          t.target.set('#467096').lerp(C('#f29238'), unrest * 0.85).lerp(C('#e34040'), soc.atWarWith.length ? 0.85 : mil * 0.65);
        }
        return;
      }

      // Lente padrão ('world'): laje limpa estilo MustacheAI Arena — cinza-azulado neutro no vale e cor forte nas facções!
      if (!soc) {
        t.target.copy(t.valley ? SLAB_VALLEY : SLAB_NEUTRAL);
      } else {
        t.target.copy(arenaSlabTint(soc.color, 0.08));
        t.target.lerp(SLAB_DRY, Math.max(hunger * 0.45, wear * 0.35));
      }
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
      const buildings = soc ? clamp(Math.round(perTile / 3.2), 1, 2) : 0;
      const tier: 1 | 2 | 3 | 4 = soc ? (soc.tech < 1.45 ? 1 : soc.tech < 2.4 ? 2 : soc.tech < 3.8 ? 3 : 4) : 1;
      if (tier !== t.tier && !instant && buildings > 0) t.grow = t.grow.map(() => this.time);
      t.tier = tier;
      while (t.grow.length < buildings) t.grow.push(instant ? -10 : this.time + this.random() * 0.4);
      if (t.grow.length > buildings) t.grow.length = buildings;
      t.buildings = buildings;
    });

    this.recomputeTileTargets();
    if (instant) {
      for (const t of this.tiles) t.color.copy(t.target);
    }

    this.updateCapitals();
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
        this.emit(x, y + 1.8, z, '#ffd45a', 24, { up: 0.3, spread: 0.85, size: 0.08, life: 1.6, gravity: 1.6 });
      }
      if (ev.kind === 'famine') {
        for (const i of this.tilesOf(ev.speciesId!)) {
          const [x, y, z] = this.spot(i);
          this.emit(x, y + 0.12, z, '#c4a476', 2, { up: 0.25, spread: 0.28, size: 0.08, life: 1.4, gravity: 0.05 });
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
      return new THREE.Vector3(t.cell.x + Math.cos(a) * (INNER + 0.82), -0.78, t.cell.z + Math.sin(a) * (INNER + 0.82));
    };
    state.trades.forEach(([a, b], n) => {
      const from = center(a);
      const to = center(b);
      if (from && to && this.travellers.filter((t) => t.kind === 'cart').length < 8) {
        this.travellers.push({ from, to, start: this.time + n * 0.2, dur: 4.4, color: C(this.socs.get(a)?.color ?? '#ffffff'), kind: 'cart' });
      }
      const ca = coastNear(a);
      const cb = coastNear(b);
      if (ca && cb && this.travellers.filter((t) => t.kind === 'boat').length < 6) {
        this.travellers.push({ from: ca, to: cb, start: this.time + 0.3 + n * 0.3, dur: 6.2, color: C(this.socs.get(a)?.color ?? '#ffffff'), kind: 'boat' });
      }
    });
    for (const mv of state.migrations) {
      const src = this.tilesOf(mv.from);
      const dst = this.tilesOf(mv.to);
      if (src.length === 0 || dst.length === 0) continue;
      for (let k = 0; k < Math.min(8, mv.count * 2); k++) {
        const a = src[Math.floor(this.random() * src.length)];
        const b = dst[Math.floor(this.random() * dst.length)];
        this.travellers.push({
          from: new THREE.Vector3(...this.spot(a, 0.38)),
          to: new THREE.Vector3(...this.spot(b, 0.38)),
          start: this.time + this.random() * 0.7,
          dur: 2.5,
          color: C(this.socs.get(mv.from)?.color ?? '#ffffff'),
          kind: 'migrant',
        });
      }
    }
  }

  private pickArch(soc: MapSociety): CharacterArchetype {
    if ((soc.unrest ?? 0) > 0.25 && this.random() < 0.32) return 'rebel';
    if (this.random() < 0.22) return 'supervisor';
    return archetypeForSociety(soc.look);
  }

  private syncPeople(instant: boolean): void {
    const total = [...this.socs.values()].reduce((s, x) => s + x.population, 0);
    // Menos bonequinhos, porém MAIORES e 100% legíveis estilo MustacheAI!
    const scale = Math.min(0.18, MAX_PEOPLE / Math.max(1, total));
    for (const soc of this.socs.values()) {
      const own = this.tilesOf(soc.id);
      const want = own.length === 0 ? 0 : clamp(Math.round(soc.population * scale), 3, 14);
      let mine = this.walkers.filter((w) => w.soc === soc.id);
      if (mine.length > want) {
        const drop = new Set(mine.slice(want));
        if (!instant) {
          let puffs = 0;
          for (const w of drop) if (puffs++ < 5) this.emit(w.ax, w.y + 0.18, w.az, '#949aa3', 2, { up: 0.3, spread: 0.12, size: 0.06, life: 0.7, gravity: -0.1 });
        }
        this.walkers = this.walkers.filter((w) => !drop.has(w));
        mine = mine.slice(0, want);
      }
      for (const w of mine) {
        if (this.tiles[w.tile].owner !== soc.id) this.route(w, own, soc);
      }
      for (let k = mine.length; k < want; k++) {
        const w: Walker = {
          soc: soc.id,
          arch: this.pickArch(soc),
          ax: 0,
          az: 0,
          bx: 0,
          bz: 0,
          y: 0,
          speed: 0.18 + this.random() * 0.16,
          phase: this.random() * 12,
          tile: 0,
          scale: 0.94 + this.random() * 0.14,
        };
        this.route(w, own, soc);
        this.walkers.push(w);
      }
    }
    this.walkers = this.walkers.filter((w) => this.socs.has(w.soc));
  }

  private route(w: Walker, own: number[], soc?: MapSociety): void {
    const cap = soc ? this.capitals.get(soc.id) : undefined;
    if (w.arch === 'rebel' && cap !== undefined && this.random() < 0.7) {
      w.tile = cap;
    } else {
      w.tile = own[Math.floor(this.random() * own.length)];
    }
    const [ax, y, az] = this.spot(w.tile, 0.62);
    const [bx, , bz] = this.spot(w.tile, 0.62);
    Object.assign(w, { ax, az, bx, bz, y });
  }

  private syncSoldiers(instant: boolean): void {
    const state = this.state!;
    for (const soc of this.socs.values()) {
      const own = this.tilesOf(soc.id);
      const want = own.length === 0 ? 0 : Math.min(10, Math.ceil(soc.soldiers * 0.7));
      let mine = this.soldiers.filter((s) => s.soc === soc.id);
      if (mine.length > want) {
        const drop = new Set(mine.slice(want));
        if (!instant) for (const s of drop) this.emit(s.x, s.y + 0.16, s.z, '#d9483b', 3, { up: 0.4, spread: 0.2, size: 0.07, life: 0.7 });
        this.soldiers = this.soldiers.filter((s) => !drop.has(s));
        mine = mine.slice(0, want);
      }
      const cap = this.capitals.get(soc.id);
      while (mine.length < want && cap !== undefined) {
        const [x, y, z] = this.spot(cap, 0.66);
        const s: Soldier = { soc: soc.id, x, z, tx: x, tz: z, y, phase: this.random() * 6 };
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
        if (fought.length > 0 && k < mine.length * 0.75) {
          const b = fought[k % fought.length];
          const t = this.tiles[b.spot];
          const from = this.tiles[cap ?? own[0]].cell;
          const dx = from.x - t.cell.x;
          const dz = from.z - t.cell.z;
          const len = Math.hypot(dx, dz) || 1;
          const row = k % 4;
          s.tx = t.cell.x + (dx / len) * (0.28 + (k % 2) * 0.16) + (-dz / len) * (row - 1.5) * 0.24;
          s.tz = t.cell.z + (dz / len) * (0.28 + (k % 2) * 0.16) + (dx / len) * (row - 1.5) * 0.24;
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
          const slot = (Math.floor(k / front.length) % 4) - 1.5;
          s.tx = t.cell.x + (dx / len) * 0.56 + (-dz / len) * slot * 0.24;
          s.tz = t.cell.z + (dz / len) * 0.56 + (dx / len) * slot * 0.24;
        } else {
          s.tx = t.cell.x - 0.36 + (k % 3) * 0.36;
          s.tz = t.cell.z + 0.68 + Math.floor(k / 3) * 0.28;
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
          new THREE.Vector3(p.x, 1.9, p.z),
          new THREE.Vector3((p.x + q.x) / 2, 4.3, (p.z + q.z) / 2),
          new THREE.Vector3(q.x, 1.9, q.z),
        );
        this.arcs.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.036, 6), this.arcMat));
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
      out.push({ id: soc.id, name: soc.name, color: soc.color, position: new THREE.Vector3(t.cell.x, t.height + 2.8, t.cell.z) });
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

  private pushActor(
    arch: CharacterArchetype,
    x: number,
    y: number,
    z: number,
    yaw: number,
    scale: number,
    stride: number,
    armRaise: number,
    color: THREE.Color,
    pushShadow: (sx: number, sy: number, sz: number, r: number) => void,
  ): void {
    const pool = this.actorPools.get(arch);
    if (!pool || pool.count >= pool.body.instanceMatrix.count) return;
    const idx = pool.count++;

    this.tmpPos.set(x, y, z);
    this.tmpEuler.set(0, yaw, 0, 'YXZ');
    this.tmpQuat.setFromEuler(this.tmpEuler);
    this.tmpScale.setScalar(scale);
    this.rootMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);

    pool.body.setMatrixAt(idx, this.rootMat);
    pool.body.setColorAt(idx, color);

    const setPart = (mesh: THREE.InstancedMesh, px: number, py: number, pz: number, rx: number) => {
      this.tmpPos.set(px, py, pz);
      this.tmpEuler.set(rx, 0, 0, 'XYZ');
      this.tmpQuat.setFromEuler(this.tmpEuler);
      this.tmpScale.set(1, 1, 1);
      this.localMat.compose(this.tmpPos, this.tmpQuat, this.tmpScale);
      this.partMat.multiplyMatrices(this.rootMat, this.localMat);
      mesh.setMatrixAt(idx, this.partMat);
      mesh.setColorAt(idx, color);
    };

    const [hx, hy, hz] = pool.rig.hipPivot;
    setPart(pool.leftLeg, -hx, hy, hz, stride * 0.65);
    setPart(pool.rightLeg, hx, hy, hz, -stride * 0.65);

    const [shx, shy, shz] = pool.rig.shoulderPivot;
    setPart(pool.leftArm, -shx, shy, shz, -stride * 0.45 - armRaise * 0.65);
    setPart(pool.rightArm, shx, shy, shz, stride * 0.45 - armRaise * 1.25);

    pushShadow(x + 0.06, y, z - 0.05, scale * 1.35);
  }

  public update(dt: number): void {
    const state = this.state;
    if (!state) return;
    this.time += dt;
    const time = this.time;
    const blend = 1 - Math.exp(-dt * 3.8);

    let fields = 0;
    let trees = 0;
    let borders = 0;
    let mills = 0;
    let boats = 0;
    let carts = 0;
    let shadows = 0;

    for (const p of this.actorPools.values()) p.count = 0;
    const houseCounts = new Map<1 | 2 | 3 | 4, number>([[1, 0], [2, 0], [3, 0], [4, 0]]);

    const pushShadow = (x: number, y: number, z: number, radius: number) => {
      if (shadows >= MAX_SHADOWS) return;
      this.place(this.shadowDiscs, shadows++, x, y + 0.014, z, 0, radius, 1, radius * 0.85);
    };

    this.tiles.forEach((t, i) => {
      const pop = time - t.popAt;
      t.y = pop < 0.75 ? Math.sin((pop / 0.75) * Math.PI) * 0.26 : 0;
      t.color.lerp(t.target, blend);
      const top = t.height + t.y;
      this.place(this.top, i, t.cell.x, top, t.cell.z, 0, 1);
      this.place(this.side, i, t.cell.x, top, t.cell.z, 0, 1);
      this.top.setColorAt(i, pop < 0.3 ? this.col.copy(t.color).lerp(WHITE, 0.45 * (1 - pop / 0.3)) : t.color);

      const soc = t.owner ? this.socs.get(t.owner) : undefined;
      const cap = soc ? this.capitals.get(soc.id) === i : false;

      // Fardos de trigo 3D low-poly limpos no vale fértil livre (sinalizam visualmente a riqueza central)
      if (t.valley && !t.owner && fields < this.tiles.length * 2 && i % 2 === 0) {
        const a = (t.fieldAngle * Math.PI) / 3 + 0.4;
        const fx = t.cell.x + Math.cos(a) * 0.22;
        const fz = t.cell.z + Math.sin(a) * 0.22;
        this.place(this.fields, fields, fx, top + 0.006, fz, a, 0.95);
        this.fields.setColorAt(fields++, WHITE);
        pushShadow(fx + 0.05, top, fz - 0.04, 0.56);
      }

      // Pinheiros 3-cones com neve nas bordas litorâneas livres (identidade Bosque da Vigília sem poluir o tabuleiro)
      if (!cap && t.coastAngles.length > 0 && trees < this.tiles.length * 3 && i % 2 === 1) {
        const a = t.coastAngles[0];
        const tx = t.cell.x + Math.cos(a) * 0.62;
        const tz = t.cell.z + Math.sin(a) * 0.62;
        const sc = 0.72 + ((i * 11) % 5) * 0.08;
        this.place(this.trees, trees++, tx, top + 0.005, tz, i * 0.7, sc);
        pushShadow(tx + 0.05, top, tz - 0.04, sc * 0.55);
      }

      if (soc) {
        const atWar = soc.atWarWith.length > 0;
        const borderColor = this.col.set(soc.color);
        if (this.lens === 'power' && atWar) {
          borderColor.lerp(C('#ff6854'), (0.5 + 0.5 * Math.sin(time * 6)) * 0.55);
        }

        // Fronteira arquitetônica limpa APENAS entre territórios diferentes
        DIRS.forEach(([dq, dr]) => {
          const q = t.cell.q + dq;
          const r = t.cell.r + dr;
          const j = this.neighbors[i].find((n) => this.tiles[n].cell.q === q && this.tiles[n].cell.r === r);
          if (j === undefined || this.tiles[j].owner === t.owner) return;
          const ang = Math.atan2(1.5 * dr, Math.sqrt(3) * (dq + dr / 2));
          const [x, z] = [t.cell.x + Math.cos(ang) * (INNER - 0.03), t.cell.z + Math.sin(ang) * (INNER - 0.03)];
          this.place(this.borders, borders, x, top + 0.022, z, Math.PI / 2 - ang, 1, atWar ? 1.5 : 1, 1);
          this.borders.setColorAt(borders, borderColor);
          const [gx, gz] = [t.cell.x + Math.cos(ang) * (INNER - 0.12), t.cell.z + Math.sin(ang) * (INNER - 0.12)];
          this.place(this.borderGlow, borders, gx, top + 0.012, gz, Math.PI / 2 - ang, 1);
          this.borderGlow.setColorAt(borders++, borderColor);
        });

        // Veleiros 3D low-poly na costa das cidades
        const teamCol = vividTeamColor(soc.color);
        if (t.coastAngles.length > 0 && (cap || i % 4 === 0) && boats < MAX_BOATS - 6) {
          const cAng = t.coastAngles[0];
          const bx = t.cell.x + Math.cos(cAng) * (INNER + 0.84);
          const bz = t.cell.z + Math.sin(cAng) * (INNER + 0.84);
          this.place(this.boatMesh, boats, bx, -0.76 + Math.sin(time * 2 + i) * 0.02, bz, cAng + Math.PI / 2, 0.92);
          this.boatMesh.setColorAt(boats++, teamCol);
        }

        // Moinho 3D low-poly em parcelas selecionadas
        if (t.hasWindmill && !cap && mills < this.tiles.length) {
          const ma = ((t.fieldAngle + 3) * Math.PI) / 3;
          const mx = t.cell.x + Math.cos(ma) * 0.44;
          const mz = t.cell.z + Math.sin(ma) * 0.44;
          this.place(this.windmills, mills, mx, top + 0.005, mz, ma, 0.95);
          this.windmills.setColorAt(mills++, teamCol);
          pushShadow(mx + 0.05, top, mz - 0.04, 0.58);
        }

        // Edifícios 3D low-poly limpos (1-2 por parcela: silhuetas limpas, zero poluição visual!)
        const slots = cap ? 0 : Math.min(2, t.buildings);
        for (let k = 0; k < slots; k++) {
          const a = ((t.fieldAngle + 1 + k * 3) * Math.PI) / 3 + 0.25;
          const d = slots === 1 ? 0.18 : 0.40;
          const tier = (k === 0 ? t.tier : Math.max(1, t.tier - 1)) as 1 | 2 | 3 | 4;
          const mesh = this.houseMeshes.get(tier)!;
          const idx = houseCounts.get(tier) ?? 0;
          if (idx >= 260) continue;
          const age = time - (t.grow[k] ?? -10);
          const grow = age <= 0 ? 0.001 : age < 0.65 ? back(age / 0.65) : 1;
          const hx = t.cell.x + Math.cos(a) * d;
          const hz = t.cell.z + Math.sin(a) * d;
          this.place(mesh, idx, hx, top + 0.004, hz, (t.fieldAngle + k) * 0.55, 0.98, 0.98 * grow, 0.98);
          mesh.setColorAt(idx, teamCol);
          houseCounts.set(tier, idx + 1);
          pushShadow(hx + 0.06, top, hz - 0.05, 0.68);
        }
      }
    });

    this.top.instanceMatrix.needsUpdate = true;
    this.side.instanceMatrix.needsUpdate = true;
    if (this.top.instanceColor) this.top.instanceColor.needsUpdate = true;

    this.fields.count = fields;
    this.fields.instanceMatrix.needsUpdate = true;
    if (this.fields.instanceColor) this.fields.instanceColor.needsUpdate = true;

    this.trees.count = trees;
    this.trees.instanceMatrix.needsUpdate = true;

    this.windmills.count = mills;
    this.windmills.instanceMatrix.needsUpdate = true;
    if (this.windmills.instanceColor) this.windmills.instanceColor.needsUpdate = true;

    this.borders.count = borders;
    this.borderGlow.count = borders;
    this.borders.instanceMatrix.needsUpdate = true;
    this.borderGlow.instanceMatrix.needsUpdate = true;
    if (this.borders.instanceColor) this.borders.instanceColor.needsUpdate = true;
    if (this.borderGlow.instanceColor) this.borderGlow.instanceColor.needsUpdate = true;

    for (const [tier, mesh] of this.houseMeshes) {
      mesh.count = houseCounts.get(tier) ?? 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }

    // Capitais monumentais + bandeiras ondulando
    for (const soc of this.socs.values()) {
      const cap = this.capitals.get(soc.id);
      if (cap === undefined) continue;
      const t = this.tiles[cap];
      const l = this.landmark(soc);
      l.group.position.set(t.cell.x, t.height + t.y + 0.005, t.cell.z);
      const pos = l.flag.geometry.attributes.position;
      for (let k = 0; k < pos.count; k++) {
        const fx = pos.getX(k);
        pos.setZ(k, Math.sin(fx * 5 - time * 5.2) * 0.065 * fx);
      }
      pos.needsUpdate = true;
      const overlord = soc.overlord ? this.socs.get(soc.overlord) : undefined;
      l.lord.visible = Boolean(overlord);
      if (overlord) (l.lord.material as THREE.MeshBasicMaterial).color.set(overlord.color);
      pushShadow(t.cell.x + 0.12, t.height + t.y, t.cell.z - 0.10, 2.25);
    }

    // Cidadãos articulados estilo MustacheAI (grandes e 100% reconhecíveis!)
    for (const w of this.walkers) {
      const soc = this.socs.get(w.soc);
      if (!soc) continue;
      const cyc = (time * w.speed + w.phase) % 2;
      const p = cyc < 1 ? cyc : 2 - cyc;
      const x = w.ax + (w.bx - w.ax) * p;
      const z = w.az + (w.bz - w.az) * p;
      const vx = cyc < 1 ? w.bx - w.ax : w.ax - w.bx;
      const vz = cyc < 1 ? w.bz - w.az : w.az - w.bz;
      const yaw = Math.atan2(vx, vz);
      const stride = Math.sin(time * 9 + w.phase);
      const hop = Math.abs(stride) * 0.06;
      const raise = w.arch === 'rebel' ? 0.6 + Math.sin(time * 10 + w.phase) * 0.25 : 0;
      this.pushActor(w.arch, x, w.y + hop + 0.006, z, yaw, 0.48 * w.scale, stride, raise, vividTeamColor(soc.color), pushShadow);
    }

    // Soldados de elmo e machado (arquétipo `brute` do MustacheAI)
    for (const s of this.soldiers) {
      const soc = this.socs.get(s.soc);
      if (!soc) continue;
      const dx = s.tx - s.x;
      const dz = s.tz - s.z;
      const dist = Math.hypot(dx, dz);
      const step = Math.min(dist, dt * 1.45);
      if (dist > 0.01) { s.x += (dx / dist) * step; s.z += (dz / dist) * step; }
      const moving = dist > 0.05;
      const inBattle = soc.atWarWith.length > 0 && !moving;
      const yaw = moving ? Math.atan2(dx, dz) : 0;
      const stride = moving ? Math.sin(time * 12 + s.phase) : 0;
      const raise = inBattle ? 0.8 + Math.sin(time * 14 + s.phase) * 0.35 : 0.15;
      this.pushActor('brute', s.x, s.y + Math.abs(stride) * 0.07 + 0.006, s.z, yaw, 0.52, stride, raise, vividTeamColor(soc.color), pushShadow);
    }

    // Viajantes (carroças comerciais, barcos de rota e migrantes)
    this.travellers = this.travellers.filter((tr) => time < tr.start + tr.dur);
    for (const tr of this.travellers) {
      if (time < tr.start) continue;
      const p = clamp((time - tr.start) / tr.dur, 0, 1);
      const x = tr.from.x + (tr.to.x - tr.from.x) * p;
      const z = tr.from.z + (tr.to.z - tr.from.z) * p;
      const yaw = Math.atan2(tr.to.x - tr.from.x, tr.to.z - tr.from.z);
      if (tr.kind === 'boat' && boats < MAX_BOATS) {
        this.place(this.boatMesh, boats, x, -0.78 + Math.sin(time * 2.5 + p * 6) * 0.02, z, yaw, 0.94);
        this.boatMesh.setColorAt(boats++, tr.color);
      } else if (tr.kind === 'cart' && carts < MAX_CARTS) {
        const y = tr.from.y + (tr.to.y - tr.from.y) * p + 0.01;
        this.place(this.cartMesh, carts, x, y, z, yaw, 1.05);
        this.cartMesh.setColorAt(carts++, tr.color);
        pushShadow(x + 0.05, y, z - 0.04, 0.56);
      } else if (tr.kind === 'migrant') {
        const y = tr.from.y + (tr.to.y - tr.from.y) * p + Math.abs(Math.sin(p * Math.PI * 10)) * 0.06;
        this.pushActor('miner', x, y + 0.006, z, yaw, 0.38, Math.sin(p * Math.PI * 10), 0, tr.color, pushShadow);
      }
    }

    for (const pool of this.actorPools.values()) {
      pool.body.count = pool.count;
      pool.leftLeg.count = pool.count;
      pool.rightLeg.count = pool.count;
      pool.leftArm.count = pool.count;
      pool.rightArm.count = pool.count;
      if (pool.count > 0) {
        pool.body.instanceMatrix.needsUpdate = true;
        pool.leftLeg.instanceMatrix.needsUpdate = true;
        pool.rightLeg.instanceMatrix.needsUpdate = true;
        pool.leftArm.instanceMatrix.needsUpdate = true;
        pool.rightArm.instanceMatrix.needsUpdate = true;
        if (pool.body.instanceColor) pool.body.instanceColor.needsUpdate = true;
        if (pool.leftLeg.instanceColor) pool.leftLeg.instanceColor.needsUpdate = true;
        if (pool.rightLeg.instanceColor) pool.rightLeg.instanceColor.needsUpdate = true;
        if (pool.leftArm.instanceColor) pool.leftArm.instanceColor.needsUpdate = true;
        if (pool.rightArm.instanceColor) pool.rightArm.instanceColor.needsUpdate = true;
      }
    }

    this.boatMesh.count = boats;
    this.boatMesh.instanceMatrix.needsUpdate = true;
    if (this.boatMesh.instanceColor) this.boatMesh.instanceColor.needsUpdate = true;

    this.cartMesh.count = carts;
    this.cartMesh.instanceMatrix.needsUpdate = true;
    if (this.cartMesh.instanceColor) this.cartMesh.instanceColor.needsUpdate = true;

    this.shadowDiscs.count = shadows;
    this.shadowDiscs.instanceMatrix.needsUpdate = true;

    // Efeitos geométricos limpos para batalhas e revoltas
    this.battleZones = this.battleZones.filter((b) => time < b.until);
    for (const b of this.battleZones) {
      if (this.random() < dt * 16) {
        const [x, y, z] = this.spot(b.spot, 0.42);
        this.emit(x, y + 0.42, z, this.random() < 0.5 ? '#ff7d3b' : '#ffe375', 2, { up: 0.7, spread: 0.45, size: 0.08, life: 0.55 });
      }
    }
    this.fires = this.fires.filter((f) => time < f.until);
    for (const f of this.fires) {
      const cap = this.capitals.get(f.soc);
      if (cap !== undefined && this.random() < dt * 14) {
        const [x, y, z] = this.spot(cap, 0.35);
        this.emit(x, y + 0.65, z, this.random() < 0.5 ? '#ff5733' : '#ffd24c', 1, { up: 0.85, spread: 0.25, size: 0.09, life: 0.85, gravity: -0.2 });
      }
    }

    let pCount = 0;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const s = p.size * (p.life / p.max);
      this.place(this.particleMesh, pCount, p.x, p.y, p.z, p.life * 3, s);
      this.particleMesh.setColorAt(pCount++, p.color);
    }
    this.particleMesh.count = pCount;
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
  }

  public dispose(): void {
    for (const old of [
      this.top,
      this.side,
      this.fields,
      this.borders,
      this.borderGlow,
      this.trees,
      this.foam,
      this.windmills,
    ]) {
      if (!old) continue;
      old.geometry.dispose();
      const mat = old.material as THREE.Material | THREE.Material[];
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat.dispose();
      old.dispose();
    }
    for (const mesh of this.houseMeshes.values()) mesh.dispose();
    for (const pool of this.actorPools.values()) {
      pool.body.dispose();
      pool.leftLeg.dispose();
      pool.rightLeg.dispose();
      pool.leftArm.dispose();
      pool.rightArm.dispose();
    }
    this.boatMesh.dispose();
    this.cartMesh.dispose();
    this.shadowDiscs.dispose();
    this.particleMesh.dispose();

    for (const l of this.landmarks.values()) disposeObjectTree(l.group);
    this.landmarks.clear();
    for (const c of [...this.arcs.children]) (c as THREE.Mesh).geometry.dispose();
    this.arcMat.dispose();
    for (const d of this.ownedDisposables) d.dispose();
    this.ownedDisposables = [];
  }
}
