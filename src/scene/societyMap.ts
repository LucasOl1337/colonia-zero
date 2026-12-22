/**
 * Mapa vivo das sociedades: ilha de hexágonos com casas, plantações, gente, exércitos,
 * fronteiras, fome e comércio. Cada coisa na tela sai de um número do motor (`MapState`).
 * É determinístico pelo tempo passado em `update`, então o gravador de vídeo reproduz
 * exatamente o que o jogo mostra.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hexMap, type HexCell } from '../engine/hexMap';
import type { MapSociety, MapState, SystemLook } from '../engine/mapState';

const R = 1;
const INNER = 0.866 * R;
const DIRS: Array<[number, number]> = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
const MAX_PEOPLE = 520;
const MAX_SOLDIERS = 220;
const MAX_PARTICLES = 700;

const C = (hex: string) => new THREE.Color(hex);
const GROUND_HOME = C('#6f8f4e');
const GROUND_VALLEY = C('#b3a04f');
const GROUND_FREE = C('#8d9a63');
const GROUND_DRY = C('#9a7b52');
const FIELD_GREEN = C('#9dbb4a');
const FIELD_GOLD = C('#e6c65a');
const FIELD_DRY = C('#7d6344');
const SKIN = C('#c9a084');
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

/** Pinta todos os vértices de uma geometria (para juntar peças de cores diferentes). */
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
const cone = (r: number, h: number, s = 8, x = 0, y = 0, z = 0) => new THREE.ConeGeometry(r, h, s).translate(x, y + h / 2, z);
const merge = (...g: THREE.BufferGeometry[]) => mergeGeometries(g, false)!;

/** Telhado de duas águas com base w×d. */
function gable(w: number, h: number, d: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(0, h);
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }).translate(0, 0, -d / 2);
}

function windows(w: number, h: number, d: number, floors: number, lit = '#3d4b5c'): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (let f = 0; f < floors; f++) {
    const y = ((f + 0.45) * h) / floors;
    out.push(paint(box(w * 0.72, (h / floors) * 0.34, 0.006, 0, y, d / 2), lit));
    out.push(paint(box(w * 0.72, (h / floors) * 0.34, 0.006, 0, y, -d / 2), lit));
    out.push(paint(box(0.006, (h / floors) * 0.34, d * 0.72, w / 2, y, 0), lit));
    out.push(paint(box(0.006, (h / floors) * 0.34, d * 0.72, -w / 2, y, 0), lit));
  }
  return out;
}

/** Cada construção: corpo (cores próprias) e cobertura (tingida com a cor da sociedade). */
interface Kit {
  body: THREE.BufferGeometry;
  roof: THREE.BufferGeometry;
}

function kitFor(look: SystemLook, level: number): Kit {
  const plaster = look === 'feudal' ? '#a9a39a' : look === 'klepto' ? '#b9ae9c' : '#efe5d2';
  const house = (w: number, h: number, d: number, rh: number, floors: number): Kit => ({
    body: merge(paint(box(w, h, d), plaster), ...windows(w, h, d, floors)),
    roof: paint(gable(w * 1.16, rh, d * 1.12).translate(0, h, 0), '#ffffff'),
  });
  if (level === 1) {
    if (look === 'commons')
      return { body: paint(cyl(0.11, 0.12, 0.1, 9), '#d9c7a3'), roof: paint(cone(0.16, 0.13, 9, 0, 0.1), '#ffffff') };
    return house(0.2, 0.11, 0.17, 0.11, 1);
  }
  if (look === 'commons') {
    const w = level === 2 ? 0.15 : level === 3 ? 0.18 : 0.2;
    const h = level === 2 ? 0.14 : level === 3 ? 0.22 : 0.3;
    return {
      body: merge(paint(cyl(w, w * 1.04, h, 12), '#e6d8b8'), paint(cyl(w * 1.05, w * 1.05, h * 0.22, 12, 0, h * 0.4), '#3d4b5c')),
      roof: paint(new THREE.SphereGeometry(w * 1.1, 12, 7, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, h, 0), '#ffffff'),
    };
  }
  if (level === 2) return house(0.25, 0.19, 0.2, 0.13, 2);
  if (look === 'plan') {
    const h = level === 3 ? 0.4 : 0.68;
    return {
      body: merge(paint(box(0.34, h, 0.17), '#d8d3c8'), ...windows(0.34, h, 0.17, level === 3 ? 4 : 7)),
      roof: paint(box(0.36, 0.05, 0.19, 0, h), '#ffffff'),
    };
  }
  if (look === 'feudal') {
    if (level === 3) return house(0.3, 0.24, 0.22, 0.18, 2);
    return {
      body: merge(paint(cyl(0.11, 0.13, 0.5, 9), '#9e988e'), paint(box(0.3, 0.2, 0.24, 0.12, 0, 0), '#a9a39a')),
      roof: paint(cone(0.15, 0.2, 9, 0, 0.5), '#ffffff'),
    };
  }
  if (look === 'social') return house(0.26, level === 3 ? 0.34 : 0.46, 0.22, 0.14, level === 3 ? 3 : 4);
  if (look === 'klepto') return house(0.24, level === 3 ? 0.3 : 0.4, 0.2, 0.12, level === 3 ? 2 : 3);
  // mercado: vidro
  const h = level === 3 ? 0.48 : 0.95;
  const w = level === 3 ? 0.24 : 0.22;
  return {
    body: merge(paint(box(w, h, w), '#9fc3d8'), ...windows(w, h, w, level === 3 ? 5 : 10, '#2f5573')),
    roof: paint(box(w * 1.06, 0.06, w * 1.06, 0, h), '#ffffff'),
  };
}

/** Marco da capital: dá para reconhecer o sistema sem ler nada. */
function landmarkFor(look: SystemLook, color: THREE.Color): THREE.Group {
  const g = new THREE.Group();
  const stone = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 });
  const accent = new THREE.MeshStandardMaterial({ color, roughness: 0.55, emissive: color, emissiveIntensity: 0.12 });
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };
  if (look === 'market') {
    add(merge(paint(box(0.34, 1.5, 0.34), '#b8d8ea'), ...windows(0.34, 1.5, 0.34, 14, '#31607f')), stone);
    add(box(0.26, 0.32, 0.26, 0, 1.5), accent);
    add(cyl(0.015, 0.015, 0.4, 5, 0, 1.82), accent);
  } else if (look === 'plan') {
    add(merge(paint(box(0.8, 0.26, 0.5), '#d8d3c8'), ...windows(0.8, 0.26, 0.5, 2)), stone);
    add(paint(new THREE.CylinderGeometry(0.06, 0.15, 1.25, 4).translate(0, 0.88, 0), '#e8e2d4'), stone);
    add(new THREE.OctahedronGeometry(0.16).translate(0, 1.66, 0), accent);
  } else if (look === 'commons') {
    add(merge(paint(cyl(0.42, 0.45, 0.3, 16), '#e6d8b8'), paint(box(0.16, 0.2, 0.06, 0, 0, 0.44), '#4a3522')), stone);
    add(paint(cone(0.56, 0.42, 16, 0, 0.3), '#c9a86a'), stone);
    add(cyl(0.2, 0.25, 0.09, 16, 0, 0.52), accent);
    add(paint(cone(0.17, 0.2, 16, 0, 0.62), '#dcc084'), stone);
  } else if (look === 'social') {
    add(merge(paint(box(0.7, 0.42, 0.5), '#efe5d2'), ...windows(0.7, 0.42, 0.5, 2)), stone);
    add(paint(cyl(0.2, 0.2, 0.18, 14, 0, 0.42), '#efe5d2'), stone);
    add(new THREE.SphereGeometry(0.22, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.6, 0), accent);
  } else if (look === 'feudal') {
    add(paint(box(0.55, 0.62, 0.55), '#a9a39a'), stone);
    for (const [x, z] of [[-0.32, -0.32], [0.32, -0.32], [-0.32, 0.32], [0.32, 0.32]]) {
      add(paint(cyl(0.12, 0.14, 0.86, 9, x, 0, z), '#8f897f'), stone);
      add(cone(0.17, 0.26, 9, x, 0.86, z), accent);
    }
    add(box(0.3, 0.16, 0.3, 0, 0.62), accent);
  } else {
    add(paint(box(0.62, 0.36, 0.44), '#cbbfa8'), stone);
    add(gable(0.72, 0.24, 0.5).translate(0, 0.36, 0), new THREE.MeshStandardMaterial({ color: C('#d8b24a'), metalness: 0.5, roughness: 0.35 }));
    for (const z of [-0.45, 0.45]) add(paint(box(1.0, 0.18, 0.05, 0, 0, z), '#7d766b'), stone);
    for (const x of [-0.5, 0.5]) add(paint(box(0.05, 0.18, 0.9, x, 0, 0), '#7d766b'), stone);
  }
  return g;
}

interface Tile {
  cell: HexCell;
  owner: string | null;
  level: number;
  y: number;
  height: number;
  color: THREE.Color;
  target: THREE.Color;
  field: THREE.Color;
  fieldTarget: THREE.Color;
  popAt: number;
  buildings: number;
  tier: number;
  grow: number[];
  fieldAngle: number;
  valley: boolean;
}

interface Walker {
  soc: string;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  y: number;
  speed: number;
  phase: number;
  tile: number;
}

interface Soldier {
  soc: string;
  x: number;
  z: number;
  tx: number;
  tz: number;
  y: number;
  face: number;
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
  kind: 'cart' | 'migrant' | 'coin';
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
  /** Raio da ilha em unidades do mundo (para enquadrar a câmera). */
  public radius = 8;
  private time = 0;
  private random = rng(7);
  private tiles: Tile[] = [];
  private neighbors: number[][] = [];
  private state: MapState | null = null;
  private socs = new Map<string, MapSociety>();
  private capitals = new Map<string, number>();
  private landmarks = new Map<string, { group: THREE.Group; flag: THREE.Mesh; lord: THREE.Mesh; look: SystemLook }>();
  private kits = new Map<string, { body: THREE.InstancedMesh; roof: THREE.InstancedMesh }>();

  private top!: THREE.InstancedMesh;
  private side!: THREE.InstancedMesh;
  private fields!: THREE.InstancedMesh;
  private borders!: THREE.InstancedMesh;
  private borderGlow!: THREE.InstancedMesh;
  private trees!: THREE.InstancedMesh;
  private bodies: THREE.InstancedMesh;
  private heads: THREE.InstancedMesh;
  private soldierMesh: THREE.InstancedMesh;
  private particleMesh: THREE.InstancedMesh;
  private carts: THREE.InstancedMesh;
  private foam!: THREE.InstancedMesh;
  private walkers: Walker[] = [];
  private soldiers: Soldier[] = [];
  private particles: Particle[] = [];
  private particleCursor = 0;
  private travellers: Traveller[] = [];
  private battleZones: Array<{ spot: number; until: number; winner: string; loser: string }> = [];
  private fires: Array<{ soc: string; until: number }> = [];
  private arcs = new THREE.Group();
  private arcMat = new THREE.MeshBasicMaterial({ color: C('#7ef0b2') });
  private water: THREE.Mesh;
  private waterUniforms = { uTime: { value: 0 }, uRadius: { value: 8 } };

  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private col = new THREE.Color();

  constructor() {
    const std = (opts: THREE.MeshStandardMaterialParameters = {}) =>
      new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0, ...opts });
    const person = merge(cyl(0.028, 0.045, 0.11, 7), new THREE.SphereGeometry(0.03, 7, 5).translate(0, 0.11, 0));
    this.bodies = this.instanced(person, std(), MAX_PEOPLE, true);
    this.heads = this.instanced(new THREE.SphereGeometry(0.032, 8, 6).translate(0, 0.158, 0), std({ color: SKIN }), MAX_PEOPLE, false);
    const soldier = merge(
      paint(cyl(0.045, 0.062, 0.15, 7), '#ffffff'),
      paint(new THREE.SphereGeometry(0.043, 8, 6).translate(0, 0.19, 0), '#8a8f98'),
      paint(cyl(0.008, 0.008, 0.36, 4, 0.07, 0, 0), '#4a3522'),
      paint(cone(0.024, 0.07, 5, 0.07, 0.36, 0), '#e8edf2'),
      paint(box(0.02, 0.1, 0.09, -0.065, 0.03, 0), '#ffffff'),
    );
    this.soldierMesh = this.instanced(soldier, std({ vertexColors: true }), MAX_SOLDIERS, true);
    this.particleMesh = this.instanced(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.88, depthWrite: false }),
      MAX_PARTICLES,
      false,
    );
    const cart = merge(
      paint(box(0.2, 0.09, 0.14, 0, 0.05), '#8a5a33'),
      paint(box(0.14, 0.07, 0.1, 0, 0.14), '#e3cf9c'),
      paint(new THREE.CylinderGeometry(0.05, 0.05, 0.18, 10).rotateX(Math.PI / 2).translate(0.06, 0.05, 0), '#3b2a1c'),
      paint(new THREE.CylinderGeometry(0.05, 0.05, 0.18, 10).rotateX(Math.PI / 2).translate(-0.06, 0.05, 0), '#3b2a1c'),
    );
    this.carts = this.instanced(cart, std({ vertexColors: true }), 40, true);

    const water = new THREE.PlaneGeometry(120, 120, 110, 110).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ color: C('#15546b'), roughness: 0.92, metalness: 0 });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.waterUniforms.uTime;
      shader.uniforms.uRadius = this.waterUniforms.uRadius;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec2 vSea;')
        .replace(
          '#include <beginnormal_vertex>',
          `float a = position.x * 1.3 + uTime * 0.9, b = position.z * 1.7 - uTime * 0.7, c = (position.x + position.z) * 2.6 + uTime * 1.6;
           vec3 objectNormal = normalize(vec3(-cos(a) * 0.022 - cos(c) * 0.012, 1.0, -cos(b) * 0.022 - cos(c) * 0.012));`,
        )
        .replace(
          '#include <begin_vertex>',
          '#include <begin_vertex>\nvSea = position.xz;\ntransformed.y += (sin(position.x * 1.3 + uTime * 0.9) + sin(position.z * 1.7 - uTime * 0.7)) * 0.025;',
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uRadius;\nvarying vec2 vSea;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           float d = length(vSea);
           diffuseColor.rgb = mix(vec3(0.045, 0.30, 0.34), diffuseColor.rgb, smoothstep(uRadius * 0.85, uRadius * 1.45, d));
           diffuseColor.rgb *= mix(1.0, 0.55, smoothstep(uRadius * 1.8, uRadius * 4.0, d));`,
        );
    };
    this.water = new THREE.Mesh(water, mat);
    this.water.position.y = -0.34;
    this.water.receiveShadow = true;
    this.group.add(this.water, this.arcs);
  }

  private instanced(geo: THREE.BufferGeometry, mat: THREE.Material, max: number, shadow: boolean): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, max);
    mesh.count = 0;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < max; i++) mesh.setColorAt(i, WHITE);
    this.group.add(mesh);
    return mesh;
  }

  /** Reconstrói o terreno quando o número de parcelas muda ou a partida recomeça. */
  private build(state: MapState): void {
    const n = state.owners.length;
    const map = hexMap(n);
    this.neighbors = map.neighbors;
    this.random = rng(7 + n);
    this.radius = Math.max(...map.cells.map((c) => Math.hypot(c.x, c.z))) + R;
    this.waterUniforms.uRadius.value = this.radius;
    for (const old of [this.top, this.side, this.fields, this.borders, this.borderGlow, this.trees, this.foam]) {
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

    const std = (opts: THREE.MeshStandardMaterialParameters = {}) =>
      new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, ...opts });
    this.top = this.instanced(new THREE.CylinderGeometry(R * 0.985, R * 0.985, 0.16, 6).translate(0, -0.08, 0), std(), n, false);
    this.side = this.instanced(new THREE.CylinderGeometry(R * 0.975, R * 0.8, 0.9, 6, 1, true).translate(0, -0.6, 0), std({ color: C('#8b7560'), flatShading: true }), n, true);
    const furrows = merge(...[-0.16, -0.055, 0.05, 0.155].map((z) => box(0.56, 0.035, 0.066, 0, 0, z)));
    this.fields = this.instanced(furrows, std(), n * 3, false);
    this.borders = this.instanced(box(R * 0.96, 0.075, 0.11), std({ roughness: 0.5 }), n * 6, true);
    this.borderGlow = this.instanced(box(R * 0.98, 0.006, 0.3), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.42, depthWrite: false }), n * 6, false);
    const tree = merge(paint(cyl(0.02, 0.03, 0.08, 5), '#5b4331'), paint(cone(0.11, 0.2, 7, 0, 0.06), '#35603c'), paint(cone(0.08, 0.17, 7, 0, 0.16), '#3f7046'));
    this.trees = this.instanced(tree, std({ vertexColors: true }), n * 7, true);
    this.foam = this.instanced(box(R * 1.02, 0.02, 0.16), new THREE.MeshBasicMaterial({ color: C('#d5f2ee'), transparent: true, opacity: 0.3, depthWrite: false }), n * 6, false);

    const valleyCount = state.owners.filter((o) => o === null).length;
    this.tiles = map.cells.map((cell, i) => {
      const owner = state.owners[i];
      const t: Tile = {
        cell,
        owner,
        level: state.levels[i] ?? 1,
        y: 0,
        height: 0.02 + this.random() * 0.09 + Math.max(0, 1 - Math.hypot(cell.x, cell.z) / this.radius) * 0.05,
        color: new THREE.Color(),
        target: new THREE.Color(),
        field: new THREE.Color(),
        fieldTarget: new THREE.Color(),
        popAt: -10,
        buildings: 0,
        tier: 1,
        grow: [],
        fieldAngle: Math.floor(this.random() * 6),
        valley: i < valleyCount,
      };
      return t;
    });

    // Árvores nas bordas dos hexágonos e espuma no litoral
    let trees = 0;
    let foam = 0;
    this.tiles.forEach((t, i) => {
      const k = this.random() < 0.55 ? 1 + Math.floor(this.random() * 3) : 0;
      const a0 = this.random() * Math.PI * 2;
      for (let j = 0; j < k; j++) {
        const a = a0 + j * 0.34;
        this.place(this.trees, trees++, t.cell.x + Math.cos(a) * 0.72, t.height, t.cell.z + Math.sin(a) * 0.72, 0, 0.75 + this.random() * 0.5);
      }
      DIRS.forEach(([dq, dr]) => {
        const coast = !this.neighbors[i].some((j) => map.cells[j].q === t.cell.q + dq && map.cells[j].r === t.cell.r + dr);
        if (!coast) return;
        const ang = Math.atan2(1.5 * dr, Math.sqrt(3) * (dq + dr / 2));
        this.place(this.foam, foam++, t.cell.x + Math.cos(ang) * (INNER + 0.14), -0.31, t.cell.z + Math.sin(ang) * (INNER + 0.14), Math.PI / 2 - ang, 1);
      });
    });
    this.trees.count = trees;
    this.foam.count = foam;
    this.top.count = n;
    this.side.count = n;
  }

  private place(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, ry: number, sx: number, sy = sx, sz = sx): void {
    this.q.setFromEuler(this.e.set(0, ry, 0));
    this.m.compose(this.v.set(x, y, z), this.q, this.s.set(sx, sy, sz));
    mesh.setMatrixAt(i, this.m);
  }

  private kit(look: SystemLook, level: number): { body: THREE.InstancedMesh; roof: THREE.InstancedMesh } {
    const key = `${look}-${level}`;
    let hit = this.kits.get(key);
    if (!hit) {
      const k = kitFor(look, level);
      const mat = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 });
      hit = { body: this.instanced(k.body, mat(), 600, true), roof: this.instanced(k.roof, mat(), 600, true) };
      this.kits.set(key, hit);
    }
    return hit;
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
      // Capital: no miolo do território, puxada para longe do centro da ilha (retaguarda)
      const cx = own.reduce((s, i) => s + this.tiles[i].cell.x, 0) / own.length;
      const cz = own.reduce((s, i) => s + this.tiles[i].cell.z, 0) / own.length;
      const tx = cx * 1.18;
      const tz = cz * 1.18;
      const d = (i: number) => Math.hypot(this.tiles[i].cell.x - tx, this.tiles[i].cell.z - tz);
      this.capitals.set(soc.id, own.reduce((a, b) => (d(b) < d(a) ? b : a)));
    }
  }

  private landmark(soc: MapSociety) {
    let l = this.landmarks.get(soc.id);
    if (l) return l;
    const color = C(soc.color);
    const group = landmarkFor(soc.look, color);
    const pole = new THREE.Mesh(cyl(0.02, 0.025, 2.3, 6, 0.55, 0, 0.1), new THREE.MeshStandardMaterial({ color: C('#d9d4ca') }));
    const cloth = () => new THREE.PlaneGeometry(0.62, 0.38, 10, 1).translate(0.31, 0, 0);
    const flag = new THREE.Mesh(cloth(), new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, emissive: color, emissiveIntensity: 0.22 }));
    flag.position.set(0.57, 2.08, 0.1);
    const lord = new THREE.Mesh(cloth(), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide }));
    lord.position.set(0.57, 1.64, 0.1);
    lord.visible = false;
    pole.castShadow = true;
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
      const hunger = soc ? clamp(soc.hunger * 3, 0, 1) : 0;
      const wear = clamp((1 - t.level / (t.valley ? 1.5 : 1)) * 1.4, 0, 1);
      t.target.copy(t.valley ? (soc ? GROUND_HOME : GROUND_VALLEY) : soc ? GROUND_HOME : GROUND_FREE);
      if (t.valley && soc) t.target.lerp(GROUND_VALLEY, 0.55);
      t.target.lerp(GROUND_DRY, Math.max(hunger, wear));
      if (soc) t.target.lerp(C(soc.color), soc.look === 'commons' ? 0.2 : 0.14);
      t.fieldTarget.copy(t.valley ? FIELD_GOLD : FIELD_GREEN).lerp(FIELD_DRY, Math.max(hunger, wear * 0.8));
      if (instant) {
        t.color.copy(t.target);
        t.field.copy(t.fieldTarget);
      }
      const perTile = soc && soc.territory > 0 ? soc.population / soc.territory : 0;
      const buildings = soc ? clamp(Math.round(perTile / 2.4), 1, 5) : 0;
      const tier = soc ? (soc.tech < 1.45 ? 1 : soc.tech < 2.4 ? 2 : soc.tech < 4 ? 3 : 4) : 1;
      if (tier !== t.tier && !instant && buildings > 0) t.grow = t.grow.map(() => this.time);
      t.tier = tier;
      while (t.grow.length < buildings) t.grow.push(instant ? -10 : this.time + this.random() * 0.5);
      if (t.grow.length > buildings) t.grow.length = buildings;
      t.buildings = buildings;
    });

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
        const [x, y, z] = this.spot(cap, 0.2);
        this.emit(x, y + 1.9, z, '#ffd45a', 40, { up: 0.3, spread: 0.9, size: 0.055, life: 1.8, gravity: 1.6 });
      }
      if (ev.kind === 'famine') for (const i of this.tilesOf(ev.speciesId!)) {
        const [x, y, z] = this.spot(i);
        this.emit(x, y + 0.05, z, '#b99a6e', 3, { up: 0.25, spread: 0.3, size: 0.07, life: 1.6, gravity: 0.05 });
      }
    }
    const center = (id: string) => {
      const i = this.capitals.get(id);
      if (i === undefined) return null;
      const t = this.tiles[i];
      return new THREE.Vector3(t.cell.x, t.height, t.cell.z);
    };
    state.trades.forEach(([a, b], n) => {
      const from = center(a);
      const to = center(b);
      if (!from || !to || this.travellers.filter((t) => t.kind === 'cart').length > 8) return;
      this.travellers.push({ from, to, start: this.time + n * 0.2, dur: 4.5, color: WHITE, kind: 'cart' });
      this.travellers.push({ from: to, to: from, start: this.time + 0.9 + n * 0.2, dur: 4.5, color: WHITE, kind: 'cart' });
    });
    for (const mv of state.migrations) {
      const src = this.tilesOf(mv.from);
      const dst = this.tilesOf(mv.to);
      if (src.length === 0 || dst.length === 0) continue;
      for (let k = 0; k < Math.min(14, mv.count * 2); k++) {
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

  private syncPeople(instant: boolean): void {
    const total = [...this.socs.values()].reduce((s, x) => s + x.population, 0);
    const scale = Math.min(0.55, MAX_PEOPLE / Math.max(1, total));
    for (const soc of this.socs.values()) {
      const own = this.tilesOf(soc.id);
      const want = own.length === 0 ? 0 : Math.round(soc.population * scale);
      let mine = this.walkers.filter((w) => w.soc === soc.id);
      if (mine.length > want) {
        const drop = new Set(mine.slice(want));
        if (!instant) {
          let puffs = 0;
          for (const w of drop) if (puffs++ < 10) this.emit(w.ax, w.y + 0.1, w.az, '#8d8d95', 3, { up: 0.3, spread: 0.1, size: 0.035, life: 0.8, gravity: -0.1 });
        }
        this.walkers = this.walkers.filter((w) => !drop.has(w));
        mine = mine.slice(0, want);
      }
      for (const w of mine) if (this.tiles[w.tile].owner !== soc.id) this.route(w, own);
      for (let k = mine.length; k < want; k++) {
        const w: Walker = { soc: soc.id, ax: 0, az: 0, bx: 0, bz: 0, y: 0, speed: 0.16 + this.random() * 0.2, phase: this.random() * 10, tile: 0 };
        this.route(w, own);
        this.walkers.push(w);
      }
    }
    this.walkers = this.walkers.filter((w) => this.socs.has(w.soc));
  }

  private route(w: Walker, own: number[]): void {
    w.tile = own[Math.floor(this.random() * own.length)];
    const [ax, y, az] = this.spot(w.tile, 0.78);
    const [bx, , bz] = this.spot(w.tile, 0.78);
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
        if (!instant) for (const s of drop) this.emit(s.x, s.y + 0.1, s.z, '#7a2b23', 3, { up: 0.4, spread: 0.2, size: 0.04, life: 0.7 });
        this.soldiers = this.soldiers.filter((s) => !drop.has(s));
        mine = mine.slice(0, want);
      }
      const cap = this.capitals.get(soc.id);
      while (mine.length < want && cap !== undefined) {
        const [x, y, z] = this.spot(cap, 0.7);
        const s: Soldier = { soc: soc.id, x, z, tx: x, tz: z, y, face: 0, phase: this.random() * 6 };
        this.soldiers.push(s);
        mine.push(s);
      }
      if (own.length === 0) continue;
      // Onde ficam: na frente de batalha quando há guerra; em formação na capital na paz
      const enemies = new Set([...soc.atWarWith, ...state.battles.flatMap((b) => (b.winner === soc.id ? [b.loser] : b.loser === soc.id ? [b.winner] : []))]);
      const front = own.filter((i) => this.neighbors[i].some((j) => enemies.has(this.tiles[j].owner ?? '')));
      const fought = state.battles.filter((b) => b.winner === soc.id || b.loser === soc.id);
      mine.forEach((s, k) => {
        let tile = cap ?? own[0];
        let enemy: number | undefined;
        if (fought.length > 0 && k < mine.length * 0.7) {
          const b = fought[k % fought.length];
          const side = b.winner === soc.id ? -1 : 1;
          const t = this.tiles[b.spot];
          const from = this.tiles[cap ?? own[0]].cell;
          const dx = from.x - t.cell.x;
          const dz = from.z - t.cell.z;
          const len = Math.hypot(dx, dz) || 1;
          const row = k % 6;
          s.tx = t.cell.x + (dx / len) * (0.28 + (k % 3) * 0.14) + (-dz / len) * (row - 2.5) * 0.14;
          s.tz = t.cell.z + (dz / len) * (0.28 + (k % 3) * 0.14) + (dx / len) * (row - 2.5) * 0.14;
          s.y = t.height;
          s.face = side;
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
          const slot = (Math.floor(k / front.length) % 6) - 2.5;
          s.tx = t.cell.x + (dx / len) * 0.62 + (-dz / len) * slot * 0.14;
          s.tz = t.cell.z + (dz / len) * 0.62 + (dx / len) * slot * 0.14;
        } else {
          s.tx = t.cell.x - 0.45 + (k % 6) * 0.17;
          s.tz = t.cell.z + 0.55 + Math.floor(k / 6) * 0.15;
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
          new THREE.Vector3(p.x, 1.6, p.z),
          new THREE.Vector3((p.x + q.x) / 2, 4.4, (p.z + q.z) / 2),
          new THREE.Vector3(q.x, 1.6, q.z),
        );
        this.arcs.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.035, 6), this.arcMat));
      }
    }
  }

  /** Esquece a partida atual: o próximo estado reconstrói o terreno. */
  public reset(): void {
    this.state = null;
  }

  public populationOf(id: string): number {
    return this.socs.get(id)?.population ?? 0;
  }

  /** Onde pendurar o nome de cada sociedade (acima da capital). */
  public anchors(): MapAnchor[] {
    const out: MapAnchor[] = [];
    for (const soc of this.socs.values()) {
      const i = this.capitals.get(soc.id);
      if (i === undefined) continue;
      const t = this.tiles[i];
      out.push({ id: soc.id, name: soc.name, color: soc.color, position: new THREE.Vector3(t.cell.x, t.height + 2.45, t.cell.z) });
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

  public update(dt: number): void {
    const state = this.state;
    if (!state) return;
    this.time += dt;
    const time = this.time;
    this.waterUniforms.uTime.value = time;
    (this.foam.material as THREE.MeshBasicMaterial).opacity = 0.24 + Math.sin(time * 1.4) * 0.08;
    const blend = 1 - Math.exp(-dt * 3.2);

    const counts = new Map<string, number>();
    let fields = 0;
    let borders = 0;
    this.tiles.forEach((t, i) => {
      const pop = time - t.popAt;
      t.y = pop < 0.9 ? Math.sin((pop / 0.9) * Math.PI) * 0.42 : 0;
      t.color.lerp(t.target, blend);
      t.field.lerp(t.fieldTarget, blend);
      const top = t.height + t.y;
      this.place(this.top, i, t.cell.x, top, t.cell.z, 0, 1);
      this.place(this.side, i, t.cell.x, top, t.cell.z, 0, 1);
      this.top.setColorAt(i, pop < 0.35 ? this.col.copy(t.color).lerp(WHITE, 0.6 * (1 - pop / 0.35)) : t.color);

      // Plantações: o vale é quase todo trigo; a terra ocupada guarda um ou dois talhões
      const patches = t.valley && !t.owner ? 3 : t.buildings >= 4 ? 1 : t.owner ? 2 : 1;
      for (let k = 0; k < patches; k++) {
        const a = ((t.fieldAngle + k * 2) * Math.PI) / 3 + Math.PI / 6;
        this.place(this.fields, fields, t.cell.x + Math.cos(a) * 0.5, top, t.cell.z + Math.sin(a) * 0.5, -a, t.valley ? 0.95 : 0.8);
        this.fields.setColorAt(fields++, t.field);
      }

      if (t.owner) {
        const soc = this.socs.get(t.owner);
        if (soc) {
          const color = this.col.set(soc.color);
          DIRS.forEach(([dq, dr]) => {
            const q = t.cell.q + dq;
            const r = t.cell.r + dr;
            const j = this.neighbors[i].find((n) => this.tiles[n].cell.q === q && this.tiles[n].cell.r === r);
            if (j !== undefined && this.tiles[j].owner === t.owner) return;
            const ang = Math.atan2(1.5 * dr, Math.sqrt(3) * (dq + dr / 2));
            const at = (d: number): [number, number] => [t.cell.x + Math.cos(ang) * d, t.cell.z + Math.sin(ang) * d];
            const [x, z] = at(INNER - 0.075);
            this.place(this.borders, borders, x, top + 0.035, z, Math.PI / 2 - ang, 1);
            this.borders.setColorAt(borders, color);
            const [gx, gz] = at(INNER - 0.2);
            this.place(this.borderGlow, borders, gx, top + 0.008, gz, Math.PI / 2 - ang, 1);
            this.borderGlow.setColorAt(borders++, color);
          });

          // Construções
          const cap = this.capitals.get(t.owner) === i;
          const slots = cap ? 4 : t.buildings;
          for (let k = 0; k < Math.min(slots, t.buildings); k++) {
            const a = ((t.fieldAngle + 1 + [0, 2, 4, 1, 3][k] ) * Math.PI) / 3 + (k > 2 ? 0 : Math.PI / 6);
            const d = k === 0 && !cap ? 0.05 : cap ? 0.66 : 0.42 + (k % 2) * 0.1;
            const tier = Math.max(1, t.tier - (k >= 2 ? 1 : 0) - (k >= 4 ? 1 : 0));
            const kit = this.kit(soc.look, tier);
            const key = `${soc.look}-${tier}`;
            const n = counts.get(key) ?? 0;
            if (n >= 600) continue;
            const age = time - (t.grow[k] ?? -10);
            const grow = age <= 0 ? 0.001 : age < 0.7 ? back(age / 0.7) : 1;
            const x = t.cell.x + Math.cos(a) * d;
            const z = t.cell.z + Math.sin(a) * d;
            const ry = ((i * 7 + k * 3) % 4) * (Math.PI / 2) + ((i % 3) - 1) * 0.16;
            this.place(kit.body, n, x, top, z, soc.look === 'plan' ? 0.35 : ry, 1.12, grow * 1.12, 1.12);
            this.place(kit.roof, n, x, top, z, soc.look === 'plan' ? 0.35 : ry, 1.12, grow * 1.12, 1.12);
            const hungry = clamp(soc.hunger * 2.5, 0, 0.6);
            kit.body.setColorAt(n, this.col.setRGB(1 - hungry, 1 - hungry, 1 - hungry));
            // As comunas são pretas no mapa; telhado preto visto de cima vira um buraco, então é de palha
            const roof = soc.look === 'commons' ? (k % 2 === 0 ? '#c9a86a' : '#a98a52') : soc.color;
            kit.roof.setColorAt(n, this.col.set(roof).multiplyScalar(1 - hungry * 0.7));
            this.col.set(soc.color);
            counts.set(key, n + 1);
          }
        }
      }
    });
    this.fields.count = fields;
    this.borders.count = borders;
    this.borderGlow.count = borders;
    for (const [key, kit] of this.kits) {
      kit.body.count = kit.roof.count = counts.get(key) ?? 0;
      for (const mesh of [kit.body, kit.roof]) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor!.needsUpdate = true;
      }
    }

    // Capitais e bandeiras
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
        mat.emissive.set(lord.color).multiplyScalar(0.25);
      }
      for (const flag of [l.flag, l.lord]) {
        const p = flag.geometry.getAttribute('position') as THREE.BufferAttribute;
        for (let k = 0; k < p.count; k++) {
          const x = p.getX(k);
          p.setZ(k, Math.sin(x * 9 - time * 5) * 0.07 * x);
        }
        p.needsUpdate = true;
      }
    }

    // Gente
    let people = 0;
    for (const w of this.walkers) {
      if (people >= MAX_PEOPLE) break;
      const soc = this.socs.get(w.soc)!;
      const len = Math.hypot(w.bx - w.ax, w.bz - w.az) || 0.1;
      const pace = w.speed * (1 - clamp(soc.hunger * 1.6, 0, 0.7));
      const u = (w.phase + (time * pace) / len) % 2;
      const k = u < 1 ? u : 2 - u;
      const bob = Math.abs(Math.sin((time + w.phase) * 9 * pace * 3)) * 0.018;
      const x = w.ax + (w.bx - w.ax) * k;
      const z = w.az + (w.bz - w.az) * k;
      const y = w.y + this.tiles[w.tile].y + bob;
      this.place(this.bodies, people, x, y, z, 0, 1.12);
      this.place(this.heads, people, x, y, z, 0, 1.12);
      this.bodies.setColorAt(people, this.col.set(soc.color));
      this.heads.setColorAt(people++, SKIN);
    }
    this.bodies.count = this.heads.count = people;

    // Soldados
    let soldiers = 0;
    const step = 1 - Math.exp(-dt * 3.5);
    for (const s of this.soldiers) {
      if (soldiers >= MAX_SOLDIERS) break;
      const dx = s.tx - s.x;
      const dz = s.tz - s.z;
      s.x += dx * step;
      s.z += dz * step;
      const moving = Math.hypot(dx, dz) > 0.05;
      const fighting = this.battleZones.some((b) => b.until > time && Math.hypot(this.tiles[b.spot].cell.x - s.x, this.tiles[b.spot].cell.z - s.z) < 1);
      const hop = moving || fighting ? Math.abs(Math.sin(time * (fighting ? 14 : 10) + s.phase)) * (fighting ? 0.07 : 0.03) : 0;
      const ry = moving ? Math.atan2(dx, dz) : fighting ? Math.sin(time * 9 + s.phase) * 1.2 : 0;
      this.place(this.soldierMesh, soldiers, s.x, s.y + hop, s.z, ry, 1.15);
      this.soldierMesh.setColorAt(soldiers++, this.col.set(this.socs.get(s.soc)!.color));
    }
    this.soldierMesh.count = soldiers;

    // Batalhas, incêndios, tributo
    this.battleZones = this.battleZones.filter((b) => b.until > time);
    for (const b of this.battleZones) {
      if (this.random() < dt * 26) {
        const [x, y, z] = this.spot(b.spot, 0.55);
        const roll = this.random();
        this.emit(x, y + 0.1, z, roll < 0.45 ? '#c8b08a' : roll < 0.75 ? '#ffd36b' : '#ff6a3d', roll < 0.45 ? 3 : 5, {
          up: roll < 0.45 ? 0.45 : 1.3,
          spread: 0.5,
          size: roll < 0.45 ? 0.1 : 0.032,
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
      this.emit(x, y + 0.15, z, this.random() < 0.55 ? '#ff7a2f' : '#33343a', 4, { up: 1.1, spread: 0.15, size: 0.085, life: 1.3, gravity: -0.35 });
    }
    for (const soc of this.socs.values()) {
      if (!soc.overlord) continue;
      const a = this.capitals.get(soc.id);
      const b = this.capitals.get(soc.overlord);
      if (a === undefined || b === undefined || this.random() > dt * 3.5) continue;
      this.travellers.push({ from: this.tilePosition(a), to: this.tilePosition(b), start: time, dur: 2.2, color: C('#ffcf3f'), kind: 'coin' });
    }

    // Viajantes: carroças, migrantes e moedas de tributo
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
        this.place(this.carts, carts++, x, y + 0.08 + Math.abs(Math.sin(time * 11)) * 0.015, z, Math.atan2(t.to.x - t.from.x, t.to.z - t.from.z) + Math.PI / 2, 1.5);
      } else if (t.kind === 'migrant') {
        const arc = Math.sin(u * Math.PI) * 0.5;
        this.emit(x, y + 0.18 + arc, z, `#${t.color.getHexString()}`, 1, { up: 0, spread: 0.01, size: 0.05, life: 0.14, gravity: 0 });
      } else if (t.kind === 'coin') {
        this.emit(x, y + 0.4 + Math.sin(u * Math.PI) * 2.2, z, '#ffcf3f', 1, { up: 0, spread: 0.01, size: 0.085, life: 0.18, gravity: 0 });
      }
    }
    this.carts.count = carts;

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

    for (const mesh of [this.top, this.side, this.fields, this.borders, this.borderGlow, this.trees, this.foam, this.bodies, this.heads, this.soldierMesh, this.particleMesh, this.carts]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  public dispose(): void {
    disposeObjectTree(this.group);
    this.arcMat.dispose();
    this.group.clear();
    this.landmarks.clear();
    this.kits.clear();
  }
}

/** Luz, céu e sombras do mapa: o jogo e o vídeo usam os mesmos. */
export function lightSocietyScene(scene: THREE.Scene, renderer: THREE.WebGLRenderer, radius = 9): THREE.Object3D[] {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const hemi = new THREE.HemisphereLight(0xcfe4ff, 0x6a5238, 1.15);
  const sun = new THREE.DirectionalLight(0xffdcae, 2.6);
  sun.position.set(-13, 19, 9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const d = radius + 2;
  Object.assign(sun.shadow.camera, { left: -d, right: d, top: d, bottom: -d, near: 2, far: 60 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.025;
  const fill = new THREE.DirectionalLight(0x8fb6ff, 0.55);
  fill.position.set(12, 8, -12);
  scene.add(hemi, sun, fill);
  return [hemi, sun, fill];
}
