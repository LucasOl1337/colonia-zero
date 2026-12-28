/**
 * Mapa vivo das Sociedades 1:1 no padrão MustacheAI Arena · Bosque da Vigília & Enlatados (DIR-05):
 *  - Entorno denso preenchendo 100% da tela de ponta a ponta (zero céu vazio!): clareira nevada,
 *    lagoa congelada sob o tabuleiro, 54+ pinheiros 3-cones texturizados (`tex 7` + `tex 3`),
 *    manchas de gelo, arbustos com bagas rubi, cervos, raposas, corujas e coelhos.
 *  - Lajes hexagonais chanfradas com textura procedural 64×64 MustacheAI (`tex 2`/`tex 3`),
 *    rebites, trincas e rejunte escuro sobre base dupla de pedra e gelo.
 *  - 6 cidadelas industriais/cívicas com chapas corrugadas, tubos, placas 5×7 (`BOLSA`, `USINA`,
 *    `COMUNA`, `SENADO`, `FORTE`, `COFRE`) e janelas âmbar fosco (`tex 8.30`).
 *  - Personagens 1:1 esculpidos de `mustacheCast.ts` + discos de sombra de contato.
 */
import * as THREE from 'three';
import { hexMap, type HexCell } from '../engine/hexMap';
import type { MapSociety, MapState, SystemLook } from '../engine/mapState';
import {
  ALL_ARCHETYPES,
  LowPolyBuilder,
  arenaSlabTint,
  buildBerryBush,
  buildBoatGeometry,
  buildBosquePine,
  buildCapitalGeometry,
  buildCartGeometry,
  buildGlacialPond,
  buildHexRoadGeometry,
  buildHouseTierGeometry,
  buildLowPolyDeer,
  buildLowPolyFox,
  buildLowPolyOwl,
  buildLowPolyRabbit,
  buildSnowPatch,
  buildSupplyCrateGeometry,
  buildUnitBannerGeometry,
  buildUnitBaseGeometry,
  buildWindmillGeometry,
  createArenaMaterial,
  createContactShadowDiscGeo,
  createContactShadowMaterial,
  vividTeamColor,
  type CharacterArchetype,
  type RGB,
} from './arenaStyle';
import { buildMustacheRig, type ArticulatedRig } from './mustacheCast';

export type MapLens = 'world' | 'wealth' | 'food' | 'power';

const R = 1.1;
const INNER = (R * Math.sqrt(3)) / 2;
const DIRS: ReadonlyArray<[number, number]> = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];

const MAX_PEOPLE = 64;
const MAX_SOLDIERS = 48;
const MAX_PARTICLES = 160;
const MAX_SHADOWS = 680;
const MAX_BOATS = 32;
const MAX_CARTS = 32;
const MAX_UNIT_BASES = MAX_PEOPLE + MAX_SOLDIERS + 24;

const WHITE = new THREE.Color('#ffffff');
const SLAB_NEUTRAL = new THREE.Color(0.56, 0.67, 0.70); // Laje neutra do Bosque
const SLAB_VALLEY = new THREE.Color(0.52, 0.73, 0.68);  // Vale central fértil (Contraste estilo Civilization)
const SLAB_DRY = new THREE.Color(0.62, 0.56, 0.46);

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

function box(w: number, h: number, d: number, tex = 0): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  b.box(0, -h / 2, 0, w, h, d, [1, 1, 1], { tex });
  return b.toGeometry();
}

/**
 * Topo hexagonal em colmeia 1:1 (estilo Civilization + laje chanfrada MustacheAI `tex 2`):
 * platô texturizado + friso escuro interno + chanfro inclinado nas 6 faces para relevo tátil de cada casa.
 */
function buildHexTopGeo(): THREE.BufferGeometry {
  const rPlateau = R * 0.855;
  const rTrim = R * 0.888;
  const rEdge = R * 0.946;
  const yTop = 0.014;
  const yEdge = -0.068;
  const pos: number[] = [];
  const norm: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const tex: number[] = [];
  const team: number[] = [];

  const push = (
    x: number, y: number, z: number,
    nx: number, ny: number, nz: number,
    u: number, v: number, tx: number,
    cr = 1, cg = 1, cb = 1,
  ) => {
    pos.push(x, y, z);
    norm.push(nx, ny, nz);
    uv.push(u, v);
    col.push(cr, cg, cb);
    tex.push(tx);
    team.push(0);
  };

  for (let i = 0; i < 6; i++) {
    const a0 = Math.PI / 6 + (i * Math.PI) / 3;
    const a1 = Math.PI / 6 + ((i + 1) * Math.PI) / 3;
    const c0 = Math.cos(a0), s0 = Math.sin(a0);
    const c1 = Math.cos(a1), s1 = Math.sin(a1);

    // 1. Platô central da casa hexagonal (textura MustacheAI `tex 2`, UVs interiores limpos)
    const x0 = c0 * rPlateau, z0 = s0 * rPlateau;
    const x1 = c1 * rPlateau, z1 = s1 * rPlateau;
    push(0, yTop, 0, 0, 1, 0, 0.5, 0.5, 2);
    push(x1, yTop, z1, 0, 1, 0, 0.5 + c1 * 0.40, 0.5 + s1 * 0.40, 2);
    push(x0, yTop, z0, 0, 1, 0, 0.5 + c0 * 0.40, 0.5 + s0 * 0.40, 2);

    // 2. Friso hexagonal sutil (delineia cada célula da colmeia com clareza 1:1)
    const tx0 = c0 * rTrim, tz0 = s0 * rTrim;
    const tx1 = c1 * rTrim, tz1 = s1 * rTrim;
    push(x0, yTop, z0, 0, 1, 0, 0.08, 0.08, 2, 0.78, 0.82, 0.85);
    push(x1, yTop, z1, 0, 1, 0, 0.92, 0.08, 2, 0.78, 0.82, 0.85);
    push(tx1, yTop - 0.008, tz1, 0, 1, 0, 0.92, 0.16, 2, 0.74, 0.78, 0.82);

    push(x0, yTop, z0, 0, 1, 0, 0.08, 0.08, 2, 0.78, 0.82, 0.85);
    push(tx1, yTop - 0.008, tz1, 0, 1, 0, 0.92, 0.16, 2, 0.74, 0.78, 0.82);
    push(tx0, yTop - 0.008, tz0, 0, 1, 0, 0.08, 0.16, 2, 0.74, 0.78, 0.82);

    // 3. Chanfro lateral 3D nas 6 paredes (pega sol no lado NW e faz sombra limpa no lado SE!)
    const bx0 = c0 * rEdge, bz0 = s0 * rEdge;
    const bx1 = c1 * rEdge, bz1 = s1 * rEdge;
    const angMid = (a0 + a1) * 0.5;
    const nx = Math.cos(angMid) * 0.88, nz = Math.sin(angMid) * 0.88, ny = 0.47;
    push(bx0, yEdge, bz0, nx, ny, nz, 0.06, 0.06, 2, 0.62, 0.68, 0.72);
    push(bx1, yEdge, bz1, nx, ny, nz, 0.94, 0.06, 2, 0.62, 0.68, 0.72);
    push(tx1, yTop - 0.008, tz1, nx, ny, nz, 0.94, 0.94, 2, 0.66, 0.72, 0.76);

    push(bx0, yEdge, bz0, nx, ny, nz, 0.06, 0.06, 2, 0.62, 0.68, 0.72);
    push(tx1, yTop - 0.008, tz1, nx, ny, nz, 0.94, 0.94, 2, 0.66, 0.72, 0.76);
    push(tx0, yTop - 0.008, tz0, nx, ny, nz, 0.06, 0.94, 2, 0.66, 0.72, 0.76);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aTex', new THREE.Float32BufferAttribute(tex, 1));
  g.setAttribute('aTeam', new THREE.Float32BufferAttribute(team, 1));
  return g;
}

/** Base com canaleta escura de colmeia (rejunte Bosque da Vigília) + pedestal duplo pedra/gelo sob cada hexágono. */
function buildHexBaseGeo(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const grout: RGB = [0.09, 0.14, 0.17];
  const geloRim: RGB = [0.36, 0.49, 0.57];
  const bordaWall: RGB = [0.22, 0.32, 0.38];
  // Canaleta escura que aparece nos vãos entre cada hexágono (colmeia nítida!)
  b.prism(0, -0.105, 0, R * 1.003, R * 1.003, R * 1.002, R * 1.002, 0.052, grout, { tex: 0, sides: 6, rotY: Math.PI / 6 });
  b.prism(0, -0.22, 0, R * 1.012, R * 1.012, R * 1.005, R * 1.005, 0.115, geloRim, { tex: 2, sides: 6, rotY: Math.PI / 6 });
  b.prism(0, -0.82, 0, R * 1.045, R * 1.045, R * 1.012, R * 1.012, 0.60, bordaWall, { tex: 2, sides: 6, rotY: Math.PI / 6 });
  return b.toGeometry();
}

function buildFrostEdgeGeo(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  b.box(0, 0, 0, R * 0.95, 0.025, 0.28, [0.75, 0.82, 0.87], { tex: 3 });
  return b.toGeometry();
}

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
  const hemi = new THREE.HemisphereLight('#d6e5f0', '#2a3d49', 1.05);
  const sun = new THREE.DirectionalLight('#fff6e8', 1.45);
  sun.position.set(-14, 28, 14);
  const lights: THREE.Object3D[] = [hemi, sun];
  for (const l of lights) scene.add(l);
  return lights;
}

function archetypeForSociety(look: SystemLook): CharacterArchetype {
  if (look === 'market') return 'tycoon';
  if (look === 'plan') return 'miner';
  if (look === 'commons') return 'artisan';
  if (look === 'social') return 'supervisor';
  if (look === 'feudal') return 'queen';
  return 'slime';
}

interface Tile {
  cell: HexCell;
  owner: string | null;
  level: number;
  y: number;
  height: number;
  shade: number;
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

/** Unidade civil/trabalhadora marchando de casa hexagonal para casa hexagonal (estilo Civilization). */
interface Walker {
  soc: string;
  arch: CharacterArchetype;
  fromTile: number;
  toTile: number;
  prevTile: number;
  progress: number;
  wait: number;
  speed: number;
  phase: number;
  scale: number;
}

/** Regimento militar com pedestal hexagonal + estandarte de guerra patrulhando fronteiras e avançando em batalha. */
interface Soldier {
  soc: string;
  arch: CharacterArchetype;
  x: number;
  z: number;
  tx: number;
  tz: number;
  y: number;
  tile: number;
  patrolTarget: number;
  wait: number;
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

  private windmills!: THREE.InstancedMesh;
  private roads!: THREE.InstancedMesh;
  private houseMeshes = new Map<1 | 2 | 3 | 4, THREE.InstancedMesh>();
  private actorPools = new Map<CharacterArchetype, ActorPool>();
  private civilianBases: THREE.InstancedMesh;
  private militaryBases: THREE.InstancedMesh;
  private unitBanners: THREE.InstancedMesh;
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

  private envMesh: THREE.Mesh;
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
    this.actorMat = createArenaMaterial({ isActor: true, useInstanceColor: true, tintAll: false, fogNear: 28, fogFar: 78 });
    this.buildingMat = createArenaMaterial({ isActor: true, useInstanceColor: true, tintAll: false, fogNear: 28, fogFar: 78 });
    this.ownedDisposables.push(this.actorMat, this.buildingMat);

    // 4 níveis de edifícios industriais/alpinos texturizados (zero caixas lisas!)
    for (const tier of [1, 2, 3, 4] as const) {
      const geo = buildHouseTierGeometry(tier);
      const mesh = this.instanced(geo, this.buildingMat, 260);
      this.houseMeshes.set(tier, mesh);
      this.ownedDisposables.push(geo);
    }

    // 8 pools articulados 1:1 do MustacheAI (`mustacheCast.ts`)
    for (const arch of ALL_ARCHETYPES) {
      const rig = buildMustacheRig(arch);
      const max = arch === 'fighter' ? MAX_SOLDIERS + 12 : MAX_PEOPLE;
      const body = this.instanced(rig.body, this.actorMat, max);
      const leftLeg = this.instanced(rig.leftLeg, this.actorMat, max);
      const rightLeg = this.instanced(rig.rightLeg, this.actorMat, max);
      const leftArm = this.instanced(rig.leftArm, this.actorMat, max);
      const rightArm = this.instanced(rig.rightArm, this.actorMat, max);
      this.actorPools.set(arch, { rig, body, leftLeg, rightLeg, leftArm, rightArm, count: 0 });
      this.ownedDisposables.push(rig.body, rig.leftLeg, rig.rightLeg, rig.leftArm, rig.rightArm);
    }

    const boatGeo = buildBoatGeometry();
    const cartGeo = buildCartGeometry();
    const civBaseGeo = buildUnitBaseGeometry(false);
    const milBaseGeo = buildUnitBaseGeometry(true);
    const bannerGeo = buildUnitBannerGeometry();
    this.boatMesh = this.instanced(boatGeo, this.buildingMat, MAX_BOATS);
    this.cartMesh = this.instanced(cartGeo, this.buildingMat, MAX_CARTS);
    this.civilianBases = this.instanced(civBaseGeo, this.buildingMat, MAX_UNIT_BASES);
    this.militaryBases = this.instanced(milBaseGeo, this.buildingMat, MAX_SOLDIERS + 12);
    this.unitBanners = this.instanced(bannerGeo, this.buildingMat, MAX_SOLDIERS + 12);
    this.ownedDisposables.push(boatGeo, cartGeo, civBaseGeo, milBaseGeo, bannerGeo);

    const shGeo = createContactShadowDiscGeo();
    const shMat = createContactShadowMaterial();
    this.shadowDiscs = this.instanced(shGeo, shMat, MAX_SHADOWS);
    this.shadowDiscs.renderOrder = 1;
    this.ownedDisposables.push(shGeo, shMat);

    const pGeo = box(1, 1, 1, -1);
    const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.particleMesh = this.instanced(pGeo, pMat, MAX_PARTICLES);
    this.ownedDisposables.push(pGeo, pMat);

    // Entorno denso 1:1 Bosque da Vigília preenchendo 100% da tela de ponta a ponta (zero céu vazio!)
    const envB = new LowPolyBuilder();
    envB.box(0, -1.24, 0, 220, 0.44, 220, [0.88, 0.90, 0.93], { tex: 8 });
    // Lagoa glacial sob o arquipélago com 3 degraus texturizados planos (`tex 3`, zero linhas radiais)
    envB.prism(0, -0.805, 0, 10.0, 10.0, 9.7, 9.7, 0.024, [0.75, 0.82, 0.87], { tex: 3, sides: 16, u: 5, v: 5 });
    envB.prism(0, -0.785, 0, 9.2, 9.2, 9.0, 9.0, 0.024, [0.38, 0.52, 0.66], { tex: 3, sides: 16, u: 5, v: 5 });
    envB.prism(0, -0.764, 0, 8.4, 8.4, 8.2, 8.2, 0.022, [0.49, 0.63, 0.74], { tex: 3, sides: 16, u: 5, v: 5 });

    const envRng = rng(404);
    // Manchas de neve/geada em volta de toda a tela
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2 + (envRng() - 0.5) * 0.16;
      const dist = 10.8 + (i % 3) * 2.4 + envRng() * 2.2;
      buildSnowPatch(envB, Math.cos(a) * dist, -0.796 + (i % 2) * 0.006, Math.sin(a) * dist, 1.3 + envRng() * 0.9, 1.0 + envRng() * 0.7, i % 3 !== 0);
    }
    // 6 lagoas congeladas periféricas
    for (const [gx, gz, rx, rz] of [
      [-11.2, -9.2, 2.5, 1.5], [11.6, -8.8, 2.7, 1.6], [-12.4, 7.6, 2.3, 1.5],
      [11.8, 8.2, 2.6, 1.5], [-4.8, 12.2, 2.4, 1.3], [5.4, 12.5, 2.6, 1.4],
    ]) {
      buildGlacialPond(envB, gx, -0.782, gz, rx, rz);
    }
    // 44 pinheiros 3-cones texturizados (`tex 7` + `tex 3`!) mais espaçados para o continente respirar sem perder o fechamento total
    for (let i = 0; i < 44; i++) {
      const a = (i / 44) * Math.PI * 2 + (envRng() - 0.5) * 0.08;
      const sinA = Math.sin(a);
      if (sinA > 0.84 && Math.abs(Math.cos(a)) < 0.36) continue;
      const ring = i % 3;
      const dist = 11.4 + ring * 2.4 + envRng() * 1.5;
      const px = Math.cos(a) * dist;
      const pz = Math.sin(a) * dist;
      const h = 2.1 + envRng() * 1.35 + (sinA < 0 ? 0.45 : 0);
      buildBosquePine(envB, px, -0.86, pz, h);
    }
    // 14 arbustos com bagas rubi ao redor da borda externa da lagoa
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + 0.16;
      if (Math.sin(a) > 0.84 && Math.abs(Math.cos(a)) < 0.36) continue;
      const dist = 11.2 + envRng() * 1.1;
      buildBerryBush(envB, Math.cos(a) * dist, -0.82, Math.sin(a) * dist, 0.96 + envRng() * 0.22, i);
    }
    // Fauna do Bosque ao redor do arquipélago
    buildLowPolyDeer(envB, -7.2, -0.80, -10.8, 0.50, true);
    buildLowPolyDeer(envB, 7.6, -0.80, -10.4, -0.45, false);
    buildLowPolyFox(envB, -11.2, -0.80, -1.6, 1.15);
    buildLowPolyFox(envB, 11.4, -0.80, 2.2, -1.25);
    buildLowPolyOwl(envB, -10.8, -0.80, 4.4);
    buildLowPolyOwl(envB, 10.8, -0.80, -4.8);
    buildLowPolyRabbit(envB, -9.6, -0.80, 7.2, 0.9);
    buildLowPolyRabbit(envB, 9.8, -0.80, 6.8, -1.0);

    const envGeo = envB.toGeometry();
    const envMat = createArenaMaterial({ fogNear: 30, fogFar: 82 });
    this.envMesh = new THREE.Mesh(envGeo, envMat);
    this.ownedDisposables.push(envGeo, envMat);

    this.group.add(this.envMesh, this.arcs);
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

    for (const old of [this.top, this.side, this.fields, this.borders, this.borderGlow, this.trees, this.foam, this.windmills, this.roads]) {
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

    // Lajes hexagonais em colmeia 1:1 (Civilization + textura MustacheAI `tex 2` e rejunte escuro)
    const topMat = createArenaMaterial({ useInstanceColor: true, tintAll: true, fogNear: 30, fogFar: 82 });
    this.top = this.instanced(buildHexTopGeo(), topMat, n);

    const sideMat = createArenaMaterial({ fogNear: 30, fogFar: 82 });
    this.side = this.instanced(buildHexBaseGeo(), sideMat, n);

    // Caixotes ripados de suprimentos no vale fértil (`enlatados.mjs`) + pinheiros texturizados + moinhos + estradas
    const fieldMat = createArenaMaterial({ isActor: true, useInstanceColor: false, fogNear: 30, fogFar: 82 });
    this.fields = this.instanced(buildSupplyCrateGeometry(), fieldMat, n * 2);

    const treeMat = createArenaMaterial({ fogNear: 30, fogFar: 82 });
    this.trees = this.instanced(buildSinglePineGeo(), treeMat, n * 3);

    const millMat = createArenaMaterial({ isActor: true, useInstanceColor: true, tintAll: false, fogNear: 30, fogFar: 82 });
    this.windmills = this.instanced(buildWindmillGeometry(), millMat, n);

    const roadMat = createArenaMaterial({ fogNear: 30, fogFar: 82 });
    this.roads = this.instanced(buildHexRoadGeometry(), roadMat, n * 3);

    this.borders = this.instanced(
      box(R * 0.96, 0.056, 0.105, -1),
      new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
      n * 6,
    );
    this.borderGlow = this.instanced(
      box(R * 0.96, 0.016, 0.21, -1),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.42, depthWrite: false, toneMapped: false }),
      n * 6,
    );
    this.foam = this.instanced(
      buildFrostEdgeGeo(),
      createArenaMaterial({ fogNear: 30, fogFar: 82 }),
      n * 6,
    );

    const valleyCount = state.owners.filter((o) => o === null).length;
    this.tiles = map.cells.map((cell, i) => {
      const owner = state.owners[i];
      const isValley = i < valleyCount;
      const isHill = !isValley && ((Math.abs(cell.q * 7 + cell.r * 13) % 5) === 0);
      const hill = isValley ? -0.022 : isHill ? 0.055 : 0.022;
      const shade = 0.94 + (((Math.abs(cell.q * 5 + cell.r * 11 + i) % 5) / 4) * 0.11);
      return {
        cell,
        owner,
        level: state.levels[i] ?? 1,
        y: 0,
        height: hill,
        shade,
        color: new THREE.Color(),
        target: new THREE.Color(),
        popAt: -10,
        buildings: 0,
        tier: 1,
        grow: [],
        fieldAngle: Math.floor(this.random() * 6),
        valley: isValley,
        coastAngles: [],
        hasWindmill: !isValley && this.random() < 0.14,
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
            -0.752,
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
    const monMat = createArenaMaterial({ isActor: true, fogNear: 28, fogFar: 78 });
    const monMesh = new THREE.Mesh(monGeo, monMat);
    monMesh.scale.setScalar(1.06);
    group.add(monMesh);

    const poleB = new LowPolyBuilder();
    poleB.taper([0.84, 0.0, 0.22], [0.84, 2.52, 0.22], 0.036, 0.026, [0.24, 0.29, 0.33], { tex: 1, sides: 6 });
    poleB.prism(0.84, 2.52, 0.22, 0.075, 0.075, 0.015, 0.015, 0.14, [0.95, 0.78, 0.28], { tex: 1, sides: 6 });
    const poleMesh = new THREE.Mesh(poleB.toGeometry(), monMat);

    const clothGeo = () => new THREE.PlaneGeometry(0.76, 0.42, 8, 1).translate(0.38, 0, 0);
    const flag = new THREE.Mesh(clothGeo(), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, toneMapped: false }));
    flag.position.set(0.84, 2.26, 0.22);
    const lord = new THREE.Mesh(clothGeo(), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, toneMapped: false }));
    lord.position.set(0.84, 1.76, 0.22);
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
    const minR = Math.min(0.42, spread * 0.68);
    const r = minR + this.random() * Math.max(0.08, spread - minR);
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
        if (!soc) t.target.set('#738b96');
        else {
          const gdp = soc.gdpPerCapita ?? 1.5;
          const rel = clamp((gdp - minGdp * 0.75) / (maxGdp - minGdp * 0.75), 0, 1);
          t.target.set('#3a6ea8').lerp(C('#42c998'), clamp(rel * 1.45, 0, 1)).lerp(C('#f0c45d'), Math.max(0, (rel - 0.45) * 1.9));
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
        if (!soc) t.target.set('#708892');
        else {
          const mil = clamp((soc.military ?? soc.soldiers * 6) / maxMil, 0, 1);
          const unrest = clamp(soc.unrest ?? 0, 0, 1);
          t.target.set('#467096').lerp(C('#f29238'), unrest * 0.85).lerp(C('#e34040'), soc.atWarWith.length ? 0.85 : mil * 0.65);
        }
        return;
      }

      if (!soc) {
        t.target.copy(t.valley ? SLAB_VALLEY : SLAB_NEUTRAL).multiplyScalar(t.shade);
      } else {
        t.target.copy(arenaSlabTint(soc.color, 0.11));
        t.target.lerp(SLAB_DRY, Math.max(hunger * 0.45, wear * 0.32));
        t.target.multiplyScalar(t.shade);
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
      const buildings = soc ? clamp(Math.round(perTile / 3.4), 1, 2) : 0;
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
      return new THREE.Vector3(t.cell.x + Math.cos(a) * (INNER + 0.82), -0.75, t.cell.z + Math.sin(a) * (INNER + 0.82));
    };
    state.trades.forEach(([a, b], n) => {
      const from = center(a);
      const to = center(b);
      if (from && to && this.travellers.filter((t) => t.kind === 'cart').length < 8) {
        this.travellers.push({ from, to, start: this.time + n * 0.2, dur: 4.4, color: vividTeamColor(this.socs.get(a)?.color ?? '#ffffff'), kind: 'cart' });
      }
      const ca = coastNear(a);
      const cb = coastNear(b);
      if (ca && cb && this.travellers.filter((t) => t.kind === 'boat').length < 6) {
        this.travellers.push({ from: ca, to: cb, start: this.time + 0.3 + n * 0.3, dur: 6.2, color: vividTeamColor(this.socs.get(a)?.color ?? '#ffffff'), kind: 'boat' });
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
          color: vividTeamColor(this.socs.get(mv.from)?.color ?? '#ffffff'),
          kind: 'migrant',
        });
      }
    }
  }

  private pickArch(soc: MapSociety): CharacterArchetype {
    if (this.random() < 0.25) return 'supervisor';
    return archetypeForSociety(soc.look);
  }

  private pickNextOwnedHex(tileIdx: number, socId: string, prevTile: number, avoid?: Set<number>): number {
    const cap = this.capitals.get(socId);
    const ownedNbrs = (this.neighbors[tileIdx] ?? []).filter((j) => this.tiles[j]?.owner === socId);
    if (ownedNbrs.length === 0) return tileIdx;
    const noCap = ownedNbrs.filter((j) => j !== cap);
    const base = noCap.length > 0 ? noCap : ownedNbrs;
    const free = avoid ? base.filter((j) => !avoid.has(j)) : base;
    const poolA = free.length > 0 ? free : base;
    const fresh = poolA.filter((j) => j !== prevTile);
    const pool = fresh.length > 0 ? fresh : poolA;
    return pool[Math.floor(this.random() * pool.length)];
  }

  private syncPeople(instant: boolean): void {
    for (const soc of this.socs.values()) {
      const own = this.tilesOf(soc.id);
      const cap = this.capitals.get(soc.id);
      const nonCap = own.filter((idx) => idx !== cap);
      const roamPool = nonCap.length > 0 ? nonCap : own;
      // Densidade limpa e legível: 2 a 4 unidades civis bem espaçadas por sociedade (máx. 1 por hexágono)
      const want = own.length === 0 ? 0 : clamp(Math.round(soc.population / 34), 2, 4);
      let mine = this.walkers.filter((w) => w.soc === soc.id);
      if (mine.length > want) {
        const drop = new Set(mine.slice(want));
        if (!instant) {
          let puffs = 0;
          for (const w of drop) {
            const t = this.tiles[w.fromTile];
            if (t && puffs++ < 4) this.emit(t.cell.x, t.height + 0.20, t.cell.z, '#949aa3', 2, { up: 0.3, spread: 0.12, size: 0.06, life: 0.7, gravity: -0.1 });
          }
        }
        this.walkers = this.walkers.filter((w) => !drop.has(w));
        mine = mine.slice(0, want);
      }
      const used = new Set<number>();
      for (const w of mine) {
        if (this.tiles[w.fromTile]?.owner !== soc.id || this.tiles[w.toTile]?.owner !== soc.id) {
          this.initWalkerHexRoute(w, roamPool, soc.id);
        }
        used.add(w.toTile);
      }
      for (let k = mine.length; k < want; k++) {
        const freeStarts = roamPool.filter((idx) => !used.has(idx));
        const pickPool = freeStarts.length > 0 ? freeStarts : roamPool;
        const start = pickPool[(k * 3) % pickPool.length];
        used.add(start);
        const w: Walker = {
          soc: soc.id,
          arch: this.pickArch(soc),
          fromTile: start,
          toTile: start,
          prevTile: -1,
          progress: this.random(),
          wait: 0.2,
          speed: 0.28 + this.random() * 0.16,
          phase: this.random() * 12,
          scale: 0.96 + this.random() * 0.08,
        };
        this.initWalkerHexRoute(w, roamPool, soc.id, start, used);
        used.add(w.toTile);
        this.walkers.push(w);
      }
    }
    this.walkers = this.walkers.filter((w) => this.socs.has(w.soc));
  }

  private initWalkerHexRoute(w: Walker, own: number[], socId: string, startTile?: number, avoid?: Set<number>): void {
    const from = startTile !== undefined ? startTile : own[Math.floor(this.random() * own.length)];
    w.fromTile = from;
    w.prevTile = -1;
    w.toTile = this.pickNextOwnedHex(from, socId, -1, avoid);
    w.progress = this.random() * 0.65;
    w.wait = 0.25;
  }

  private syncSoldiers(instant: boolean): void {
    const state = this.state!;
    for (const soc of this.socs.values()) {
      const own = this.tilesOf(soc.id);
      const atWar = soc.atWarWith.length > 0;
      // Regimentos militares limpos e bem separados: 1 a 3 em paz, até 4 em guerra (nunca empilhados!)
      const want = own.length === 0 ? 0 : clamp(Math.ceil(Math.max(1, soc.soldiers) / 3), 1, atWar ? 4 : 3);
      let mine = this.soldiers.filter((s) => s.soc === soc.id);
      if (mine.length > want) {
        const drop = new Set(mine.slice(want));
        if (!instant) for (const s of drop) this.emit(s.x, s.y + 0.16, s.z, '#d9483b', 3, { up: 0.4, spread: 0.2, size: 0.07, life: 0.7 });
        this.soldiers = this.soldiers.filter((s) => !drop.has(s));
        mine = mine.slice(0, want);
      }
      const cap = this.capitals.get(soc.id);
      const borderHexes = own.filter((i) => i !== cap && this.neighbors[i].some((j) => this.tiles[j].owner !== soc.id));
      const patrolRing = borderHexes.length > 0 ? borderHexes : own.filter((i) => i !== cap);
      const fallbackRing = patrolRing.length > 0 ? patrolRing : own;

      while (mine.length < want && fallbackRing.length > 0) {
        const stepIdx = Math.max(1, Math.floor(fallbackRing.length / want));
        const startIdx = fallbackRing[(mine.length * stepIdx) % fallbackRing.length];
        const st = this.tiles[startIdx];
        const s: Soldier = {
          soc: soc.id,
          arch: 'guard',
          x: st.cell.x,
          z: st.cell.z,
          tx: st.cell.x,
          tz: st.cell.z,
          y: st.height,
          tile: startIdx,
          patrolTarget: startIdx,
          wait: 0.4 + this.random() * 0.6,
          phase: this.random() * 6,
        };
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
        s.arch = 'guard';
        if (fought.length > 0 && k < Math.min(2, mine.length)) {
          const b = fought[k % fought.length];
          const t = this.tiles[b.spot];
          const from = this.tiles[cap ?? own[0]].cell;
          const dx = from.x - t.cell.x;
          const dz = from.z - t.cell.z;
          const len = Math.hypot(dx, dz) || 1;
          const lateral = (k - (Math.min(2, mine.length) - 1) * 0.5) * 0.52;
          s.tile = b.spot;
          s.patrolTarget = b.spot;
          s.tx = t.cell.x + (dx / len) * 0.40 + (-dz / len) * lateral;
          s.tz = t.cell.z + (dz / len) * 0.40 + (dx / len) * lateral;
          s.y = t.height;
          return;
        }
        if (front.length > 0) {
          const tile = front[k % front.length];
          const enemy = this.neighbors[tile].find((j) => enemies.has(this.tiles[j].owner ?? ''));
          const t = this.tiles[tile];
          s.tile = tile;
          s.patrolTarget = tile;
          if (enemy !== undefined) {
            const e = this.tiles[enemy];
            const dx = e.cell.x - t.cell.x;
            const dz = e.cell.z - t.cell.z;
            const len = Math.hypot(dx, dz) || 1;
            s.tx = t.cell.x + (dx / len) * 0.34;
            s.tz = t.cell.z + (dz / len) * 0.34;
          } else {
            s.tx = t.cell.x;
            s.tz = t.cell.z;
          }
          s.y = t.height;
          return;
        }
        if (this.tiles[s.tile]?.owner !== soc.id || this.tiles[s.patrolTarget]?.owner !== soc.id) {
          const stepIdx = Math.max(1, Math.floor(fallbackRing.length / want));
          const assigned = fallbackRing[(k * stepIdx) % fallbackRing.length];
          s.tile = assigned;
          s.patrolTarget = assigned;
          const t = this.tiles[assigned];
          s.tx = t.cell.x;
          s.tz = t.cell.z;
          s.y = t.height;
        }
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

    if (pool.rig.hasLegs) {
      const [hx, hy, hz] = pool.rig.hipPivot;
      setPart(pool.leftLeg, -hx, hy, hz, stride * 0.62);
      setPart(pool.rightLeg, hx, hy, hz, -stride * 0.62);
    }

    const [shx, shy, shz] = pool.rig.shoulderPivot;
    if (arch !== 'slime') setPart(pool.leftArm, -shx, shy, shz, -stride * 0.42 - armRaise * 0.6);
    setPart(pool.rightArm, shx, shy, shz, stride * 0.42 - armRaise * 1.2);

    pushShadow(x + 0.08, y, z - 0.06, scale * 1.32);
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
    let roads = 0;
    let boats = 0;
    let carts = 0;
    let civBases = 0;
    let milBases = 0;
    let banners = 0;
    let shadows = 0;

    for (const p of this.actorPools.values()) p.count = 0;
    const houseCounts = new Map<1 | 2 | 3 | 4, number>([[1, 0], [2, 0], [3, 0], [4, 0]]);

    const pushShadow = (x: number, y: number, z: number, radius: number) => {
      if (shadows >= MAX_SHADOWS) return;
      this.place(this.shadowDiscs, shadows++, x, y + 0.015, z, 0, radius, 1, radius * 0.86);
    };

    const maxRoads = this.tiles.length * 3;
    const roadPairSeen = new Set<number>();

    this.tiles.forEach((t, i) => {
      const pop = time - t.popAt;
      t.y = pop < 0.75 ? Math.sin((pop / 0.75) * Math.PI) * 0.26 : 0;
      t.color.lerp(t.target, blend);
      const top = t.height + t.y + 0.014;
      this.place(this.top, i, t.cell.x, t.height + t.y, t.cell.z, 0, 1);
      this.place(this.side, i, t.cell.x, t.height + t.y, t.cell.z, 0, 1);
      this.top.setColorAt(i, pop < 0.3 ? this.col.copy(t.color).lerp(WHITE, 0.45 * (1 - pop / 0.3)) : t.color);

      const soc = t.owner ? this.socs.get(t.owner) : undefined;
      const cap = soc ? this.capitals.get(soc.id) === i : false;

      // Caixotes de suprimentos espaçados no vale central (deixa o vale fértil limpo e respirando)
      if (t.valley && !t.owner && fields < this.tiles.length * 2 && i % 4 === 0) {
        const a = (t.fieldAngle * Math.PI) / 3 + 0.4;
        const fx = t.cell.x + Math.cos(a) * 0.20;
        const fz = t.cell.z + Math.sin(a) * 0.20;
        this.place(this.fields, fields++, fx, top + 0.004, fz, a, 0.86);
        pushShadow(fx + 0.05, top, fz - 0.04, 0.50);
      }

      const hasCoastalPine = !cap && !t.hasWindmill && t.coastAngles.length > 0 && i % 4 === 1;
      if (hasCoastalPine && trees < this.tiles.length * 3) {
        const a = t.coastAngles[0];
        const tx = t.cell.x + Math.cos(a) * 0.58;
        const tz = t.cell.z + Math.sin(a) * 0.58;
        const sc = 0.68 + ((i * 11) % 5) * 0.06;
        this.place(this.trees, trees++, tx, top + 0.002, tz, i * 0.7, sc);
        pushShadow(tx + 0.05, top, tz - 0.04, sc * 0.48);
      }

      if (soc) {
        const atWar = soc.atWarWith.length > 0;
        const teamCol = vividTeamColor(soc.color);
        const borderColor = this.col.copy(teamCol);
        if (this.lens === 'power' && atWar) {
          borderColor.lerp(C('#ff6854'), (0.5 + 0.5 * Math.sin(time * 6)) * 0.55);
        }

        // Fronteiras culturais estilo Civilization + eixo limpo de estradas saindo só da Capital (zero teia poluída!)
        let capRoads = 0;
        DIRS.forEach(([dq, dr]) => {
          const q = t.cell.q + dq;
          const r = t.cell.r + dr;
          const j = this.neighbors[i].find((n) => this.tiles[n].cell.q === q && this.tiles[n].cell.r === r);
          if (j !== undefined && this.tiles[j].owner === t.owner) {
            const aIdx = Math.min(i, j);
            const bIdx = Math.max(i, j);
            const pairKey = aIdx * 1024 + bIdx;
            if (cap && capRoads < 3 && !roadPairSeen.has(pairKey) && roads < maxRoads) {
              roadPairSeen.add(pairKey);
              capRoads++;
              const nt = this.tiles[j];
              const ya = t.height + t.y + 0.015;
              const yb = nt.height + nt.y + 0.015;
              const mx = (t.cell.x + nt.cell.x) * 0.5;
              const mz = (t.cell.z + nt.cell.z) * 0.5;
              const my = (ya + yb) * 0.5;
              const dx = nt.cell.x - t.cell.x;
              const dz = nt.cell.z - t.cell.z;
              const dy = yb - ya;
              const len = Math.hypot(dx, dy, dz) * 0.80;
              this.dummy.position.set(mx, my, mz);
              this.dummy.lookAt(nt.cell.x, yb, nt.cell.z);
              this.dummy.scale.set(0.90, 1, len);
              this.dummy.updateMatrix();
              this.roads.setMatrixAt(roads++, this.dummy.matrix);
            }
            return;
          }
          const ang = Math.atan2(1.5 * dr, Math.sqrt(3) * (dq + dr / 2));
          const [x, z] = [t.cell.x + Math.cos(ang) * (INNER - 0.03), t.cell.z + Math.sin(ang) * (INNER - 0.03)];
          this.place(this.borders, borders, x, top + 0.018, z, Math.PI / 2 - ang, 1, atWar ? 1.45 : 1, 1);
          this.borders.setColorAt(borders, borderColor);
          const [gx, gz] = [t.cell.x + Math.cos(ang) * (INNER - 0.13), t.cell.z + Math.sin(ang) * (INNER - 0.13)];
          this.place(this.borderGlow, borders, gx, top + 0.008, gz, Math.PI / 2 - ang, 1);
          this.borderGlow.setColorAt(borders++, borderColor);
        });

        // 1 caravela limpa patrulhando a costa próxima à capital de cada sociedade
        if (cap && t.coastAngles.length > 0 && boats < MAX_BOATS - 6) {
          const cAng = t.coastAngles[0];
          const patrol = Math.sin(time * 0.42 + i * 1.3) * 0.85;
          const tanX = -Math.sin(cAng);
          const tanZ = Math.cos(cAng);
          const bx = t.cell.x + Math.cos(cAng) * (INNER + 0.96) + tanX * patrol;
          const bz = t.cell.z + Math.sin(cAng) * (INNER + 0.96) + tanZ * patrol;
          const dirSign = Math.cos(time * 0.42 + i * 1.3) >= 0 ? 1 : -1;
          const yaw = Math.atan2(tanX * dirSign, tanZ * dirSign);
          this.place(this.boatMesh, boats, bx, -0.75 + Math.sin(time * 2.2 + i) * 0.025, bz, yaw, 1.12);
          this.boatMesh.setColorAt(boats++, teamCol);
        }

        // Regra de clareza visual ("1 elemento por casa"): ou moinho, ou pinheiro costeiro, ou 1 construção limpa (~55% das casas)
        if (t.hasWindmill && !cap && mills < this.tiles.length) {
          const ma = ((t.fieldAngle + 3) * Math.PI) / 3;
          const mx = t.cell.x + Math.cos(ma) * 0.42;
          const mz = t.cell.z + Math.sin(ma) * 0.42;
          this.place(this.windmills, mills, mx, top + 0.002, mz, ma, 0.92);
          this.windmills.setColorAt(mills++, teamCol);
          pushShadow(mx + 0.05, top, mz - 0.04, 0.54);
        } else if (!cap && !hasCoastalPine && t.buildings > 0) {
          // Alternância em xadrez deixa ~45% das casas abertas para respirar a colmeia e destacar as unidades!
          const showHouse = (((t.cell.q * 3 + t.cell.r * 5) & 1) === 0) || (t.tier >= 3 && (i % 3 !== 0));
          if (showHouse) {
            const a = ((t.fieldAngle + 1) * Math.PI) / 3 + 0.3;
            const d = 0.46;
            const mesh = this.houseMeshes.get(t.tier)!;
            const idx = houseCounts.get(t.tier) ?? 0;
            if (idx < 260) {
              const age = time - (t.grow[0] ?? -10);
              const grow = age <= 0 ? 0.001 : age < 0.65 ? back(age / 0.65) : 1;
              const hx = t.cell.x + Math.cos(a) * d;
              const hz = t.cell.z + Math.sin(a) * d;
              this.place(mesh, idx, hx, top + 0.002, hz, t.fieldAngle * 0.55, 0.92, 0.92 * grow, 0.92);
              mesh.setColorAt(idx, teamCol);
              houseCounts.set(t.tier, idx + 1);
              pushShadow(hx + 0.05, top, hz - 0.04, 0.58);
            }
          }
        }
      }
    });

    this.top.instanceMatrix.needsUpdate = true;
    this.side.instanceMatrix.needsUpdate = true;
    if (this.top.instanceColor) this.top.instanceColor.needsUpdate = true;

    this.fields.count = fields;
    this.fields.instanceMatrix.needsUpdate = true;

    this.trees.count = trees;
    this.trees.instanceMatrix.needsUpdate = true;

    this.windmills.count = mills;
    this.windmills.instanceMatrix.needsUpdate = true;
    if (this.windmills.instanceColor) this.windmills.instanceColor.needsUpdate = true;

    this.roads.count = roads;
    this.roads.instanceMatrix.needsUpdate = true;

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

    for (const soc of this.socs.values()) {
      const cap = this.capitals.get(soc.id);
      if (cap === undefined) continue;
      const t = this.tiles[cap];
      const l = this.landmark(soc);
      l.group.position.set(t.cell.x, t.height + t.y + 0.016, t.cell.z);
      const pos = l.flag.geometry.attributes.position;
      for (let k = 0; k < pos.count; k++) {
        const fx = pos.getX(k);
        pos.setZ(k, Math.sin(fx * 5 - time * 5.2) * 0.065 * fx);
      }
      pos.needsUpdate = true;
      const overlord = soc.overlord ? this.socs.get(soc.overlord) : undefined;
      l.lord.visible = Boolean(overlord);
      if (overlord) (l.lord.material as THREE.MeshBasicMaterial).color.copy(vividTeamColor(overlord.color));
      pushShadow(t.cell.x + 0.12, t.height + t.y + 0.014, t.cell.z - 0.10, 2.25);

      // Caravana interna de suprimentos rodando pelas estradas da colmeia até a capital (mesmo antes do contato!)
      const own = this.tilesOf(soc.id).filter((idx) => idx !== cap);
      if (own.length > 0 && carts < MAX_CARTS - 8) {
        const depot = this.tiles[own[own.length - 1]];
        const cyc = (time * 0.22 + (cap % 7) * 0.31) % 2;
        const p = cyc < 1 ? cyc : 2 - cyc;
        const cx = depot.cell.x + (t.cell.x - depot.cell.x) * p;
        const cz = depot.cell.z + (t.cell.z - depot.cell.z) * p;
        const cy = depot.height + (t.height - depot.height) * p + 0.02;
        const vx = cyc < 1 ? t.cell.x - depot.cell.x : depot.cell.x - t.cell.x;
        const vz = cyc < 1 ? t.cell.z - depot.cell.z : depot.cell.z - t.cell.z;
        this.place(this.cartMesh, carts, cx, cy, cz, Math.atan2(vx, vz), 1.25);
        this.cartMesh.setColorAt(carts++, vividTeamColor(soc.color));
        pushShadow(cx + 0.06, cy, cz - 0.05, 0.64);
      }
    }

    // Conjunto de hexágonos ocupados por outras unidades para manter no máximo 1 unidade por casa!
    const occupiedHexes = new Set<number>();
    for (const w of this.walkers) occupiedHexes.add(w.toTile);
    for (const s of this.soldiers) occupiedHexes.add(s.patrolTarget);

    // Unidades civis/colonas marchando de hexágono para hexágono sobre pedestais táticos Civilization!
    for (const w of this.walkers) {
      const soc = this.socs.get(w.soc);
      if (!soc) continue;
      if (w.wait > 0) {
        w.wait -= dt;
      } else {
        w.progress += dt * w.speed;
        if (w.progress >= 1) {
          occupiedHexes.delete(w.toTile);
          w.prevTile = w.fromTile;
          w.fromTile = w.toTile;
          w.toTile = this.pickNextOwnedHex(w.fromTile, soc.id, w.prevTile, occupiedHexes);
          occupiedHexes.add(w.toTile);
          w.progress = 0;
          w.wait = 0.35 + (w.phase % 0.45);
        }
      }
      const ta = this.tiles[w.fromTile];
      const tb = this.tiles[w.toTile];
      if (!ta || !tb) continue;
      const p = clamp(w.progress, 0, 1);
      const x = ta.cell.x + (tb.cell.x - ta.cell.x) * p;
      const z = ta.cell.z + (tb.cell.z - ta.cell.z) * p;
      const baseY = ta.height + ta.y + (tb.height + tb.y - (ta.height + ta.y)) * p + 0.016;
      const moving = w.wait <= 0 && w.fromTile !== w.toTile;
      const dx = tb.cell.x - ta.cell.x;
      const dz = tb.cell.z - ta.cell.z;
      const yaw = moving && Math.hypot(dx, dz) > 0.01 ? Math.atan2(dx, dz) : w.phase;
      const stride = moving ? Math.sin(time * 9.5 + w.phase) : 0;
      const hop = Math.abs(stride) * 0.065;
      const teamCol = vividTeamColor(soc.color);
      if (civBases < MAX_UNIT_BASES) {
        this.place(this.civilianBases, civBases, x, baseY, z, yaw, 0.96);
        this.civilianBases.setColorAt(civBases++, teamCol);
      }
      this.pushActor(w.arch, x, baseY + 0.046 + hop, z, yaw, 0.56 * w.scale, stride, 0, teamCol, pushShadow);
    }

    // Regimentos militares patrulhando a fronteira da colmeia ou avançando em batalha, com pedestal hexagonal + estandarte!
    for (const s of this.soldiers) {
      const soc = this.socs.get(s.soc);
      if (!soc) continue;
      const atWar = soc.atWarWith.length > 0;
      const dx = s.tx - s.x;
      const dz = s.tz - s.z;
      const dist = Math.hypot(dx, dz);
      const speed = atWar ? 1.65 : 1.05;
      const step = Math.min(dist, dt * speed);
      if (dist > 0.02) {
        s.x += (dx / dist) * step;
        s.z += (dz / dist) * step;
      } else if (!atWar) {
        // Chegou no hexágono de fronteira: aguarda breve vigília e marcha para o próximo hexágono da fronteira!
        if (s.wait > 0) {
          s.wait -= dt;
        } else {
          const capIdx = this.capitals.get(soc.id);
          const borderNbrs = (this.neighbors[s.patrolTarget] ?? []).filter(
            (j) => j !== capIdx && !occupiedHexes.has(j) && this.tiles[j]?.owner === soc.id && this.neighbors[j].some((k) => this.tiles[k]?.owner !== soc.id),
          );
          const pool = borderNbrs.length > 0 ? borderNbrs : (this.neighbors[s.patrolTarget] ?? []).filter((j) => j !== capIdx && !occupiedHexes.has(j) && this.tiles[j]?.owner === soc.id);
          if (pool.length > 0) {
            occupiedHexes.delete(s.patrolTarget);
            const next = pool[Math.floor(this.random() * pool.length)];
            s.tile = s.patrolTarget;
            s.patrolTarget = next;
            occupiedHexes.add(next);
            const nt = this.tiles[next];
            s.tx = nt.cell.x;
            s.tz = nt.cell.z;
            s.y = nt.height;
          }
          s.wait = 0.75 + (s.phase % 0.8);
        }
      }
      const moving = dist > 0.04;
      const inBattle = atWar && !moving;
      const yaw = moving ? Math.atan2(dx, dz) : 0;
      const stride = moving ? Math.sin(time * 11.5 + s.phase) : 0;
      const raise = inBattle ? 0.8 + Math.sin(time * 14 + s.phase) * 0.35 : 0.14;
      const baseY = s.y + 0.016;
      const teamCol = vividTeamColor(soc.color);
      if (milBases < MAX_SOLDIERS + 12) {
        this.place(this.militaryBases, milBases, s.x, baseY, s.z, yaw, 0.96);
        this.militaryBases.setColorAt(milBases++, teamCol);
      }
      if (banners < MAX_SOLDIERS + 12) {
        const bx = s.x + Math.cos(yaw) * 0.28;
        const bz = s.z - Math.sin(yaw) * 0.28;
        this.place(this.unitBanners, banners, bx, baseY + 0.03, bz, Math.sin(time * 3.8 + s.phase) * 0.10, 0.68);
        this.unitBanners.setColorAt(banners++, teamCol);
      }
      this.pushActor(s.arch, s.x, baseY + 0.056 + Math.abs(stride) * 0.065, s.z, yaw, 0.62, stride, raise, teamCol, pushShadow);
    }

    this.travellers = this.travellers.filter((tr) => time < tr.start + tr.dur);
    for (const tr of this.travellers) {
      if (time < tr.start) continue;
      const p = clamp((time - tr.start) / tr.dur, 0, 1);
      const x = tr.from.x + (tr.to.x - tr.from.x) * p;
      const z = tr.from.z + (tr.to.z - tr.from.z) * p;
      const yaw = Math.atan2(tr.to.x - tr.from.x, tr.to.z - tr.from.z);
      if (tr.kind === 'boat' && boats < MAX_BOATS) {
        this.place(this.boatMesh, boats, x, -0.75 + Math.sin(time * 2.5 + p * 6) * 0.025, z, yaw, 1.18);
        this.boatMesh.setColorAt(boats++, tr.color);
      } else if (tr.kind === 'cart' && carts < MAX_CARTS) {
        const y = tr.from.y + (tr.to.y - tr.from.y) * p + 0.022;
        this.place(this.cartMesh, carts, x, y, z, yaw, 1.32);
        this.cartMesh.setColorAt(carts++, tr.color);
        pushShadow(x + 0.06, y, z - 0.05, 0.68);
      } else if (tr.kind === 'migrant') {
        const baseY = tr.from.y + (tr.to.y - tr.from.y) * p + 0.018;
        if (civBases < MAX_UNIT_BASES) {
          this.place(this.civilianBases, civBases, x, baseY, z, yaw, 0.88);
          this.civilianBases.setColorAt(civBases++, tr.color);
        }
        const hop = Math.abs(Math.sin(p * Math.PI * 10)) * 0.06;
        this.pushActor('miner', x, baseY + 0.062 + hop, z, yaw, 0.54, Math.sin(p * Math.PI * 10), 0, tr.color, pushShadow);
      }
    }

    this.civilianBases.count = civBases;
    this.civilianBases.instanceMatrix.needsUpdate = true;
    if (this.civilianBases.instanceColor) this.civilianBases.instanceColor.needsUpdate = true;

    this.militaryBases.count = milBases;
    this.militaryBases.instanceMatrix.needsUpdate = true;
    if (this.militaryBases.instanceColor) this.militaryBases.instanceColor.needsUpdate = true;

    this.unitBanners.count = banners;
    this.unitBanners.instanceMatrix.needsUpdate = true;
    if (this.unitBanners.instanceColor) this.unitBanners.instanceColor.needsUpdate = true;

    for (const [arch, pool] of this.actorPools) {
      pool.body.count = pool.count;
      pool.leftLeg.count = pool.rig.hasLegs ? pool.count : 0;
      pool.rightLeg.count = pool.rig.hasLegs ? pool.count : 0;
      pool.leftArm.count = arch === 'slime' ? 0 : pool.count;
      pool.rightArm.count = pool.count;
      if (pool.count > 0) {
        pool.body.instanceMatrix.needsUpdate = true;
        if (pool.body.instanceColor) pool.body.instanceColor.needsUpdate = true;
        if (pool.rig.hasLegs) {
          pool.leftLeg.instanceMatrix.needsUpdate = true;
          pool.rightLeg.instanceMatrix.needsUpdate = true;
          if (pool.leftLeg.instanceColor) pool.leftLeg.instanceColor.needsUpdate = true;
          if (pool.rightLeg.instanceColor) pool.rightLeg.instanceColor.needsUpdate = true;
        }
        if (arch !== 'slime') {
          pool.leftArm.instanceMatrix.needsUpdate = true;
          if (pool.leftArm.instanceColor) pool.leftArm.instanceColor.needsUpdate = true;
        }
        pool.rightArm.instanceMatrix.needsUpdate = true;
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
      this.roads,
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
    this.civilianBases.dispose();
    this.militaryBases.dispose();
    this.unitBanners.dispose();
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
