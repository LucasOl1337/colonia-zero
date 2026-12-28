/**
 * Mapa vivo das sociedades: diorama cartográfico em hexágonos com terreno texturizado,
 * vilas e capitais evoluindo por tecnologia, moinhos, cais, barcos, estradas, rio no vale,
 * personagens articulados por papel (lavradores, artesãos, eruditos, protestantes, soldados)
 * e lentes de variáveis do mundo. Determinístico pelo tempo em `update`.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { hexMap, type HexCell } from '../engine/hexMap';
import type { MapSociety, MapState, SystemLook } from '../engine/mapState';

export type MapLens = 'world' | 'wealth' | 'food' | 'power';

const R = 1;
const INNER = 0.866 * R;
const DIRS: Array<[number, number]> = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
const MAX_PEOPLE = 440;
const MAX_SOLDIERS = 220;
const MAX_PARTICLES = 720;
const MAX_BOATS = 48;

const C = (hex: string) => new THREE.Color(hex);
const GROUND_HOME = C('#7ea05b');
const GROUND_VALLEY = C('#b8ae5f');
const GROUND_FREE = C('#93a668');
const GROUND_DRY = C('#a3835a');
const FIELD_GREEN = C('#9dbb52');
const FIELD_GOLD = C('#e4c25e');
const FIELD_DRY = C('#856848');
const WHITE = C('#ffffff');

const SKIN_TONES = [C('#e4bfa0'), C('#d5a582'), C('#bc8662'), C('#8d5f43'), C('#efd0b5')];
const HAIR_TONES = [C('#2b211a'), C('#523a28'), C('#7b5535'), C('#a8875b'), C('#3d3a38')];
const STRAW_HAT = C('#e0c376');
const SCHOLAR_ROBE = C('#273b4f');
const SCHOLAR_ORB = C('#4ee6d4');
const WHEAT_BUNDLE = C('#e9c85b');
const CRATE_WOOD = C('#a36e3e');
const TORCH_GLOW = C('#ff7d36');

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

function hash2(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function tileNoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period;
  const y = v * period;
  const x0 = Math.floor(x) % period;
  const y0 = Math.floor(y) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const fx = x - Math.floor(x);
  const fy = y - Math.floor(y);
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const n00 = hash2(x0, y0, seed);
  const n10 = hash2(x1, y0, seed);
  const n01 = hash2(x0, y1, seed);
  const n11 = hash2(x1, y1, seed);
  return n00 + (n10 - n00) * sx + (n01 - n00) * sy + (n00 - n10 - n01 + n11) * sx * sy;
}

function fbm(u: number, v: number, period: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = period;
  for (let i = 0; i < octaves; i++) {
    sum += tileNoise(u, v, freq, seed + i * 71) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function buildNormalDataTex(height: Float32Array, size: number, strength: number, repeat = 1): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1))) * strength;
      const dy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1))) * strength;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const i = (y * size + x) * 4;
      data[i] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Texturas PBR procedurais puras (DataTexture: zero dependência de DOM, funciona em Node/Vitest). */
function createMapTextures(): {
  groundMap: THREE.DataTexture;
  groundNormal: THREE.DataTexture;
  cliffMap: THREE.DataTexture;
  cliffNormal: THREE.DataTexture;
  all: THREE.DataTexture[];
} {
  const size = 128;
  const gColor = new Uint8Array(size * size * 4);
  const gHeight = new Float32Array(size * size);
  const cColor = new Uint8Array(size * size * 4);
  const cHeight = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;
      // Prado artesanal contínuo com variações suaves de luz/musgo (sem emendas duras entre hexágonos)
      const macro = fbm(u, v, 5, 3, 17);
      const blades = tileNoise(u, v, 24, 43);
      const dx = (u - 0.5) * 2;
      const dy = (v - 0.5) * 2;
      const edge = Math.min(1, Math.hypot(dx, dy));
      const bevelShade = 1 - Math.max(0, edge - 0.84) * 0.1;
      const gh = macro * 0.72 + blades * 0.28;
      gHeight[y * size + x] = gh;
      const lum = (0.91 + macro * 0.12 + (blades - 0.5) * 0.05) * bevelShade;
      gColor[idx] = Math.min(255, Math.max(0, Math.round(246 * lum)));
      gColor[idx + 1] = Math.min(255, Math.max(0, Math.round(250 * lum)));
      gColor[idx + 2] = Math.min(255, Math.max(0, Math.round(236 * lum)));
      gColor[idx + 3] = 255;

      // Falésia rochosa estratificada (calcário quente + ardósia como em ilha.jpg)
      const warp = fbm(u, v, 4, 2, 79) * 0.12;
      const strata = Math.sin((v * 7 + warp * 6) * Math.PI * 2) * 0.5 + 0.5;
      const rock = fbm(u, v, 9, 3, 97);
      const ch = strata * 0.45 + rock * 0.55;
      cHeight[y * size + x] = ch;
      const topSoil = clamp((v - 0.76) / 0.24, 0, 1);
      const rStone = 128 + strata * 26 + rock * 28;
      const gStone = 121 + strata * 24 + rock * 24;
      const bStone = 109 + strata * 18 + rock * 20;
      const rSoil = 112 + rock * 22;
      const gSoil = 124 + rock * 22;
      const bSoil = 84 + rock * 14;
      cColor[idx] = Math.round(rStone * (1 - topSoil) + rSoil * topSoil);
      cColor[idx + 1] = Math.round(gStone * (1 - topSoil) + gSoil * topSoil);
      cColor[idx + 2] = Math.round(bStone * (1 - topSoil) + bSoil * topSoil);
      cColor[idx + 3] = 255;
    }
  }

  const makeColorTex = (buf: Uint8Array, repeat: number) => {
    const tex = new THREE.DataTexture(buf, size, size, THREE.RGBAFormat);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat, repeat);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  const groundMap = makeColorTex(gColor, 1);
  const groundNormal = buildNormalDataTex(gHeight, size, 1.35, 1);
  const cliffMap = makeColorTex(cColor, 2);
  const cliffNormal = buildNormalDataTex(cHeight, size, 2.6, 2);
  return { groundMap, groundNormal, cliffMap, cliffNormal, all: [groundMap, groundNormal, cliffMap, cliffNormal] };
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

/** Telhado de duas águas com beiral elegante. */
function gable(w: number, h: number, d: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(0, h);
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }).translate(0, 0, -d / 2);
}

/** Janelas com brilho âmbar aconchegante (dá escala e calor de vila habitada). */
function windows(w: number, h: number, d: number, floors: number, lit = '#3b4a59', warm = '#d9b56c'): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (let f = 0; f < floors; f++) {
    const y = ((f + 0.48) * h) / floors;
    const tone = f % 2 === 0 ? warm : lit;
    const wh = (h / floors) * 0.34;
    out.push(paint(box(w * 0.62, wh, 0.008, 0, y, d / 2), tone));
    out.push(paint(box(w * 0.62, wh, 0.008, 0, y, -d / 2), lit));
    out.push(paint(box(0.008, wh, d * 0.62, w / 2, y, 0), tone));
    out.push(paint(box(0.008, wh, d * 0.62, -w / 2, y, 0), lit));
  }
  return out;
}

/** Cada construção: corpo (fundação de pedra + reboco + janelas + chaminé) e cobertura (tingida pela sociedade). */
interface Kit {
  body: THREE.BufferGeometry;
  roof: THREE.BufferGeometry;
}

function kitFor(look: SystemLook, level: number): Kit {
  const plaster = look === 'feudal' ? '#bdb6a8' : look === 'klepto' ? '#ccc0ab' : '#f3ead9';
  const stoneBase = '#8b8378';
  const house = (w: number, h: number, d: number, rh: number, floors: number, chimney = true): Kit => {
    const baseH = 0.032;
    const parts: THREE.BufferGeometry[] = [
      paint(box(w * 1.08, baseH, d * 1.08), stoneBase),
      paint(box(w, h, d, 0, baseH), plaster),
      paint(box(w * 0.24, Math.min(0.085, h * 0.6), 0.01, 0, baseH, d / 2), '#64462c'),
      ...windows(w, h, d, floors).map((g) => g.translate(0, baseH, 0)),
    ];
    if (chimney) {
      parts.push(paint(box(0.045, rh * 0.85, 0.045, w * 0.26, baseH + h + rh * 0.25, -d * 0.16), '#7b746a'));
    }
    return {
      body: merge(...parts),
      roof: paint(gable(w * 1.24, rh, d * 1.2).translate(0, baseH + h - 0.006, 0), '#ffffff'),
    };
  };

  if (level === 1) {
    if (look === 'commons') {
      return {
        body: merge(
          paint(cyl(0.125, 0.138, 0.025, 10), stoneBase),
          paint(cyl(0.112, 0.122, 0.105, 10, 0, 0.025), '#e4d5b4'),
          paint(box(0.04, 0.068, 0.02, 0, 0.025, 0.115), '#5b4027'),
        ),
        roof: paint(cone(0.168, 0.135, 10, 0, 0.125), '#ffffff'),
      };
    }
    return house(0.21, 0.11, 0.17, 0.11, 1, true);
  }
  if (look === 'commons') {
    const w = level === 2 ? 0.155 : level === 3 ? 0.185 : 0.215;
    const h = level === 2 ? 0.145 : level === 3 ? 0.22 : 0.31;
    return {
      body: merge(
        paint(cyl(w * 1.08, w * 1.12, 0.03, 12), stoneBase),
        paint(cyl(w, w * 1.04, h, 12, 0, 0.03), '#ece0c4'),
        paint(cyl(w * 1.04, w * 1.04, h * 0.22, 12, 0, 0.03 + h * 0.42), '#c8ab69'),
        paint(box(0.05, 0.08, 0.02, 0, 0.03, w), '#5c4128'),
      ),
      roof: paint(new THREE.SphereGeometry(w * 1.14, 12, 7, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.03 + h, 0), '#ffffff'),
    };
  }
  if (level === 2) return house(0.25, 0.19, 0.2, 0.135, 2, true);
  if (look === 'plan') {
    const h = level === 3 ? 0.38 : 0.64;
    return {
      body: merge(
        paint(box(0.37, 0.04, 0.21), stoneBase),
        paint(box(0.34, h, 0.18, 0, 0.04), '#dfd8cb'),
        ...windows(0.34, h, 0.18, level === 3 ? 4 : 7, '#344656', '#d8b774').map((g) => g.translate(0, 0.04, 0)),
      ),
      roof: paint(box(0.37, 0.055, 0.21, 0, 0.04 + h), '#ffffff'),
    };
  }
  if (look === 'feudal') {
    if (level === 3) return house(0.29, 0.23, 0.22, 0.18, 2, true);
    return {
      body: merge(
        paint(cyl(0.145, 0.16, 0.05, 10), '#7a7369'),
        paint(cyl(0.115, 0.132, 0.48, 10, 0, 0.05), '#aba498'),
        paint(box(0.3, 0.2, 0.24, 0.11, 0.03, 0), '#bab3a7'),
      ),
      roof: paint(cone(0.16, 0.22, 10, 0, 0.53), '#ffffff'),
    };
  }
  if (look === 'social') return house(0.26, level === 3 ? 0.32 : 0.44, 0.22, 0.15, level === 3 ? 3 : 4, true);
  if (look === 'klepto') return house(0.24, level === 3 ? 0.29 : 0.39, 0.2, 0.13, level === 3 ? 2 : 3, false);
  // Mercado: edifícios mercantis e torres de vidro/latão
  const h = level === 3 ? 0.45 : 0.88;
  const w = level === 3 ? 0.24 : 0.23;
  return {
    body: merge(
      paint(box(w * 1.15, 0.05, w * 1.15), stoneBase),
      paint(box(w, h, w, 0, 0.05), level === 3 ? '#dce4e8' : '#a8c8da'),
      ...windows(w, h, w, level === 3 ? 5 : 9, '#2b5370', '#e3c782').map((g) => g.translate(0, 0.05, 0)),
    ),
    roof: merge(
      paint(box(w * 1.08, 0.05, w * 1.08, 0, 0.05 + h), '#ffffff'),
      paint(box(w * 0.58, 0.09, w * 0.58, 0, 0.1 + h), '#ffffff'),
    ),
  };
}

/** Marco da capital em terraço murado (inspirado nas cidadelas de ilha.jpg). */
function landmarkFor(look: SystemLook, color: THREE.Color): THREE.Group {
  const g = new THREE.Group();
  const stone = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.04 });
  const accent = new THREE.MeshStandardMaterial({ color, roughness: 0.48, metalness: 0.12, emissive: color, emissiveIntensity: 0.12 });
  const brass = new THREE.MeshStandardMaterial({ color: C('#d8b158'), roughness: 0.35, metalness: 0.62 });
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    return m;
  };

  // Terraço de praça e muralha baixa ao redor da capital
  add(
    merge(
      paint(cyl(0.62, 0.68, 0.09, 10), '#9b9488'),
      paint(cyl(0.56, 0.58, 0.04, 10, 0, 0.09), '#d5cbb8'),
    ),
    stone,
  );

  const y0 = 0.11;
  if (look === 'market') {
    add(
      merge(
        paint(box(0.42, 0.36, 0.42, 0, y0), '#ebe2d0'),
        paint(box(0.32, 1.25, 0.32, 0, y0 + 0.36), '#bad6e6'),
        ...windows(0.32, 1.25, 0.32, 11, '#2f5c7a', '#f0cf7b').map((geo) => geo.translate(0, y0 + 0.36, 0)),
      ),
      stone,
    );
    add(gable(0.38, 0.24, 0.38).translate(0, y0 + 1.61, 0), accent);
    add(cyl(0.014, 0.022, 0.34, 6, 0, y0 + 1.84), brass);
  } else if (look === 'plan') {
    add(
      merge(
        paint(box(0.76, 0.28, 0.48, 0, y0), '#dfd8cb'),
        ...windows(0.76, 0.28, 0.48, 2, '#3a4a59', '#e7c677').map((geo) => geo.translate(0, y0, 0)),
        paint(new THREE.CylinderGeometry(0.08, 0.18, 1.12, 6).translate(0, y0 + 0.84, 0), '#ece5d7'),
      ),
      stone,
    );
    add(new THREE.OctahedronGeometry(0.17).translate(0, y0 + 1.54, 0), accent);
  } else if (look === 'commons') {
    add(
      merge(
        paint(cyl(0.4, 0.44, 0.3, 16, 0, y0), '#ece0c4'),
        paint(box(0.16, 0.2, 0.06, 0, y0, 0.42), '#5b4027'),
        paint(cone(0.54, 0.38, 16, 0, y0 + 0.3), '#d4b472'),
      ),
      stone,
    );
    add(cyl(0.22, 0.26, 0.1, 16, 0, y0 + 0.54), accent);
    add(paint(cone(0.18, 0.2, 16, 0, y0 + 0.64), '#e2c78a'), stone);
  } else if (look === 'social') {
    add(
      merge(
        paint(box(0.68, 0.4, 0.48, 0, y0), '#f2ead9'),
        ...windows(0.68, 0.4, 0.48, 2, '#3a4a59', '#ebd083').map((geo) => geo.translate(0, y0, 0)),
        paint(cyl(0.21, 0.21, 0.18, 14, 0, y0 + 0.4), '#f2ead9'),
      ),
      stone,
    );
    add(new THREE.SphereGeometry(0.24, 16, 9, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, y0 + 0.58, 0), accent);
  } else if (look === 'feudal') {
    add(paint(box(0.52, 0.58, 0.52, 0, y0), '#b4ada0'), stone);
    for (const [x, z] of [[-0.29, -0.29], [0.29, -0.29], [-0.29, 0.29], [0.29, 0.29]]) {
      add(paint(cyl(0.11, 0.13, 0.82, 10, x, y0, z), '#9c9589'), stone);
      add(cone(0.16, 0.25, 10, x, y0 + 0.82, z), accent);
    }
    add(gable(0.42, 0.22, 0.42).translate(0, y0 + 0.58, 0), accent);
  } else {
    add(
      merge(
        paint(box(0.6, 0.36, 0.44, 0, y0), '#d6cbb5'),
        ...windows(0.6, 0.36, 0.44, 2).map((geo) => geo.translate(0, y0, 0)),
      ),
      stone,
    );
    add(gable(0.7, 0.24, 0.5).translate(0, y0 + 0.36, 0), brass);
  }
  return g;
}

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
      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }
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
        vec3 zenith = vec3(0.14, 0.29, 0.42);
        vec3 midSky = vec3(0.32, 0.51, 0.62);
        vec3 horizon = vec3(0.55, 0.68, 0.72);
        vec3 seaDeep = vec3(0.12, 0.26, 0.34);

        vec3 col;
        if (h >= 0.0) {
          col = mix(horizon, midSky, smoothstep(0.0, 0.26, h));
          col = mix(col, zenith, smoothstep(0.22, 0.85, h));
        } else {
          col = mix(horizon, seaDeep, smoothstep(0.0, -0.25, h));
        }

        // Brilho quente solar suave no céu
        float sunDot = max(0.0, dot(d, uSunDir));
        col += vec3(0.95, 0.84, 0.64) * (pow(sunDot, 5.0) * 0.18 + pow(sunDot, 36.0) * 0.26);

        // Nuvens cirros sutis no alto
        if (h > 0.04) {
          vec2 uv = d.xz / (h + 0.22) * 1.15 + vec2(uTime * 0.004, -uTime * 0.002);
          float c = vnoise(uv * 2.2) * 0.6 + vnoise(uv * 4.8) * 0.4;
          float cloudMask = smoothstep(0.56, 0.82, c) * smoothstep(0.04, 0.24, h) * smoothstep(0.88, 0.35, h);
          col = mix(col, vec3(0.92, 0.93, 0.90), cloudMask * 0.32);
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

/** Geometria do topo hexagonal fundida sem frestas (ilha contínua orgânica como em ilha.jpg). */
function buildBeveledHexTop(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(R * 1.003, R * 1.005, 0.16, 6, 1, false);
  geo.translate(0, -0.08, 0);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    uv.setXY(i, x * 0.45 + 0.5, z * 0.45 + 0.5);
  }
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Falésia rochosa estratificada em 2 camadas (sem listras/shadow-acne, visual limpo de ilha.jpg). */
function buildCliffSideGeo(): THREE.BufferGeometry {
  const upper = paint(new THREE.CylinderGeometry(R * 0.992, R * 0.96, 0.24, 6, 1, true).translate(0, -0.22, 0), '#9c9284');
  const lower = paint(new THREE.CylinderGeometry(R * 0.96, R * 1.08, 0.72, 6, 1, true).translate(0, -0.7, 0), '#736e66');
  const merged = merge(upper, lower);
  upper.dispose();
  lower.dispose();
  merged.computeVertexNormals();
  return merged;
}

/** Talhão de lavoura macio e limpo: terra arável + 4 faixas volumosas de trigo (estilo ilha.jpg). */
function buildWheatFieldGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  parts.push(paint(box(0.58, 0.016, 0.44, 0, 0, 0), '#7f694a'));
  for (const z of [-0.14, -0.046, 0.046, 0.14]) {
    parts.push(paint(box(0.52, 0.044, 0.072, 0, 0.014, z), '#e6d7a0'));
    parts.push(paint(box(0.5, 0.022, 0.052, 0, 0.052, z), '#ffffff'));
  }
  const merged = merge(...parts);
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/** Espuma costeira orgânica arredondada (sem cantos retangulares duros no mar). */
function buildFoamWaveGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const [x, z, r] of [[-0.32, 0.01, 0.11], [-0.11, -0.015, 0.135], [0.12, 0.012, 0.13], [0.33, -0.01, 0.105]] as const) {
    const disc = new THREE.CylinderGeometry(r, r, 0.012, 10).toNonIndexed();
    disc.scale(1.35, 1, 0.72);
    disc.translate(x, 0, z);
    parts.push(disc);
  }
  const merged = merge(...parts);
  parts.forEach((p) => p.dispose());
  return merged;
}

/** Árvore frondosa estilizada (tronco + copa multifacetada orgânica). */
function buildTreeGeo(): THREE.BufferGeometry {
  const parts = [
    paint(cyl(0.022, 0.034, 0.12, 6), '#6b4e37'),
    paint(new THREE.DodecahedronGeometry(0.105, 0).scale(1.05, 0.92, 1.0).translate(0, 0.19, 0), '#4a7a48'),
    paint(new THREE.DodecahedronGeometry(0.078, 0).translate(0.055, 0.15, 0.035), '#5a8b51'),
    paint(new THREE.DodecahedronGeometry(0.072, 0).translate(-0.05, 0.22, -0.03), '#3d693e'),
  ];
  const merged = merge(...parts);
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/** Moinho de vento (torre) + pás separadas para girar continuamente. */
function buildWindmillTowerGeo(): THREE.BufferGeometry {
  const parts = [
    paint(cyl(0.088, 0.115, 0.04, 10), '#8a8277'),
    paint(cyl(0.068, 0.092, 0.28, 10, 0, 0.04), '#f2ead9'),
    paint(cone(0.088, 0.1, 10, 0, 0.32), '#b85b3b'),
  ];
  const merged = merge(...parts);
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

function buildWindmillBladesGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const arm = paint(box(0.014, 0.21, 0.01, 0, 0.02, 0).rotateZ(a), '#5b422b');
    const sail = paint(box(0.052, 0.16, 0.008, 0.024, 0.06, 0.004).rotateZ(a), '#f7eedc');
    parts.push(arm, sail);
  }
  const merged = merge(...parts);
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/** Cais de madeira entrando na água nas enseadas costeiras. */
function buildDockGeo(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [
    paint(box(0.18, 0.025, 0.42, 0, 0.06, 0.16), '#8f6944'),
    paint(cyl(0.018, 0.02, 0.16, 6, -0.07, -0.08, 0.04), '#5e432a'),
    paint(cyl(0.018, 0.02, 0.16, 6, 0.07, -0.08, 0.04), '#5e432a'),
    paint(cyl(0.018, 0.02, 0.16, 6, -0.07, -0.08, 0.31), '#5e432a'),
    paint(cyl(0.018, 0.02, 0.16, 6, 0.07, -0.08, 0.31), '#5e432a'),
  ];
  const merged = merge(...parts);
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

/** Barco à vela estilizado (casco de madeira + mastro + vela tingida). */
function buildBoatGeo(): { hull: THREE.BufferGeometry; sail: THREE.BufferGeometry } {
  const hullParts = [
    paint(box(0.12, 0.055, 0.24, 0, 0, 0), '#7a5233'),
    paint(cone(0.065, 0.09, 4, 0, 0, 0).rotateX(Math.PI / 2).translate(0, 0.028, 0.12), '#7a5233'),
    paint(cyl(0.008, 0.009, 0.26, 5, 0, 0.04, 0), '#4c3420'),
  ];
  const hull = merge(...hullParts);
  hullParts.forEach((p) => p.dispose());
  hull.computeVertexNormals();

  const sail = paint(gable(0.16, 0.2, 0.014).rotateY(Math.PI / 2).translate(0.01, 0.08, 0.01), '#ffffff');
  sail.computeVertexNormals();
  return { hull, sail };
}

/** Corpo articulado do personagem civil (túnica esculpida + ombros + cintura — não mais um cone simples). */
function buildPersonBodyGeo(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.055),
    new THREE.Vector2(0.042, 0.058),
    new THREE.Vector2(0.048, 0.095),
    new THREE.Vector2(0.036, 0.135),
    new THREE.Vector2(0.048, 0.175),
    new THREE.Vector2(0.034, 0.195),
    new THREE.Vector2(0.018, 0.205),
    new THREE.Vector2(0.0, 0.208),
  ];
  const g = new THREE.LatheGeometry(pts, 10);
  g.scale(1.12, 1.0, 0.82);
  g.computeVertexNormals();
  return g;
}

/** Chapéus por papel (lavrador = palha largo; artesão/erudito = gorro/capuz). */
function buildStrawHatGeo(): THREE.BufferGeometry {
  const brim = cyl(0.072, 0.078, 0.012, 10, 0, 0.258);
  const crown = cone(0.044, 0.045, 10, 0, 0.266);
  const m = merge(brim, crown);
  brim.dispose();
  crown.dispose();
  m.computeVertexNormals();
  return m;
}

function buildCapHatGeo(): THREE.BufferGeometry {
  const cap = new THREE.SphereGeometry(0.042, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.62).translate(0, 0.244, 0);
  cap.computeVertexNormals();
  return cap;
}

/** Soldado detalhado (armadura, manto/túnica da facção, elmo com penacho, escudo e lança). */
function buildSoldierGeo(): THREE.BufferGeometry {
  const parts = [
    paint(cyl(0.042, 0.058, 0.16, 8, 0, 0.05), '#ffffff'), // túnica tingida pela facção
    paint(cyl(0.016, 0.016, 0.065, 6, -0.022, 0, 0), '#3d3936'), // perna esq
    paint(cyl(0.016, 0.016, 0.065, 6, 0.022, 0, 0), '#3d3936'), // perna dir
    paint(new THREE.SphereGeometry(0.04, 8, 6).translate(0, 0.245, 0), '#d5a887'), // rosto
    paint(new THREE.SphereGeometry(0.044, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.6).translate(0, 0.252, 0), '#8e96a0'), // elmo
    paint(box(0.014, 0.045, 0.065, 0, 0.278, -0.005), '#ffffff'), // penacho da facção
    paint(cyl(0.008, 0.008, 0.39, 5, 0.072, 0.02, 0.02), '#5b4027'), // haste da lança
    paint(cone(0.024, 0.075, 5, 0.072, 0.41, 0.02), '#e5ecf2'), // ponta metálica
    paint(box(0.022, 0.12, 0.095, -0.068, 0.08, 0.025), '#ffffff'), // escudo da facção
  ];
  const merged = merge(...parts);
  parts.forEach((p) => p.dispose());
  merged.computeVertexNormals();
  return merged;
}

type CitizenRole = 'farmer' | 'artisan' | 'scholar' | 'protester';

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
  scaleH: number;
  scaleW: number;
  skinIdx: number;
  hairIdx: number;
  shade: number;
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
  /** Raio da ilha em unidades do mundo (para enquadrar a câmera). */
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
  private kits = new Map<string, { body: THREE.InstancedMesh; roof: THREE.InstancedMesh }>();

  // Internals preservados para testes de descarte e controle de cena
  private top!: THREE.InstancedMesh;
  private side!: THREE.InstancedMesh;
  private fields!: THREE.InstancedMesh;
  private borders!: THREE.InstancedMesh;
  private borderGlow!: THREE.InstancedMesh;
  private trees!: THREE.InstancedMesh;
  private foam!: THREE.InstancedMesh;

  // Novos elementos de diorama e personagens articulados
  private roads!: THREE.InstancedMesh;
  private docks!: THREE.InstancedMesh;
  private river!: THREE.InstancedMesh;
  private windmills!: THREE.InstancedMesh;
  private windmillBlades!: THREE.InstancedMesh;
  private boatHulls: THREE.InstancedMesh;
  private boatSails: THREE.InstancedMesh;

  private bodies: THREE.InstancedMesh;
  private heads: THREE.InstancedMesh;
  private legs: THREE.InstancedMesh;
  private strawHats: THREE.InstancedMesh;
  private capHats: THREE.InstancedMesh;
  private handProps: THREE.InstancedMesh;
  private soldierMesh: THREE.InstancedMesh;
  private particleMesh: THREE.InstancedMesh;
  private carts: THREE.InstancedMesh;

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
  private ownedTextures: THREE.Texture[] = [];
  private mapTex: ReturnType<typeof createMapTextures>;

  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private col = new THREE.Color();

  constructor() {
    this.mapTex = createMapTextures();
    this.ownedTextures.push(...this.mapTex.all);

    const std = (opts: THREE.MeshStandardMaterialParameters = {}) =>
      new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.02, ...opts });

    // Personagens articulados (corpo, cabeça, 2 pernas, chapéus por papel, prop/ferramenta na mão)
    this.bodies = this.instanced(buildPersonBodyGeo(), std({ roughness: 0.78 }), MAX_PEOPLE, true);
    this.heads = this.instanced(new THREE.SphereGeometry(0.036, 9, 7).translate(0, 0.238, 0), std({ roughness: 0.72 }), MAX_PEOPLE, false);
    this.legs = this.instanced(cyl(0.013, 0.015, 0.068, 6), std({ roughness: 0.88 }), MAX_PEOPLE * 2, false);
    this.strawHats = this.instanced(buildStrawHatGeo(), std({ color: STRAW_HAT, roughness: 0.9 }), MAX_PEOPLE, false);
    this.capHats = this.instanced(buildCapHatGeo(), std({ roughness: 0.82 }), MAX_PEOPLE, false);
    this.handProps = this.instanced(box(0.042, 0.056, 0.042), std({ roughness: 0.65 }), MAX_PEOPLE, false);

    this.soldierMesh = this.instanced(buildSoldierGeo(), std({ vertexColors: true, roughness: 0.7 }), MAX_SOLDIERS, true);
    this.particleMesh = this.instanced(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.86, depthWrite: false }),
      MAX_PARTICLES,
      false,
    );

    const cart = merge(
      paint(box(0.22, 0.08, 0.14, 0, 0.045), '#8c5e36'),
      paint(cyl(0.072, 0.072, 0.2, 8).rotateZ(Math.PI / 2).translate(0, 0.12, 0), '#f2e8d2'),
      paint(new THREE.CylinderGeometry(0.05, 0.05, 0.18, 10).rotateX(Math.PI / 2).translate(0.065, 0.05, 0), '#3d2c1e'),
      paint(new THREE.CylinderGeometry(0.05, 0.05, 0.18, 10).rotateX(Math.PI / 2).translate(-0.065, 0.05, 0), '#3d2c1e'),
    );
    this.carts = this.instanced(cart, std({ vertexColors: true }), 40, true);

    const boatGeo = buildBoatGeo();
    this.boatHulls = this.instanced(boatGeo.hull, std({ vertexColors: true }), MAX_BOATS, true);
    this.boatSails = this.instanced(boatGeo.sail, std({ vertexColors: true, roughness: 0.72 }), MAX_BOATS, false);

    // Oceano estilizado com profundidade, brilho solar e fusão atmosférica no horizonte
    const water = new THREE.PlaneGeometry(260, 260, 120, 120).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ color: C('#1f6078'), roughness: 0.36, metalness: 0.08 });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.waterUniforms.uTime;
      shader.uniforms.uRadius = this.waterUniforms.uRadius;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec2 vSea;\nvarying vec3 vWorldPos;')
        .replace(
          '#include <beginnormal_vertex>',
          `float a = position.x * 0.95 + uTime * 0.85;
           float b = position.z * 1.25 - uTime * 0.65;
           float c = (position.x - position.z) * 1.9 + uTime * 1.3;
           vec3 objectNormal = normalize(vec3(-cos(a) * 0.026 - cos(c) * 0.014, 1.0, -cos(b) * 0.026 + cos(c) * 0.014));`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
           vSea = position.xz;
           transformed.y += (sin(position.x * 0.95 + uTime * 0.85) + sin(position.z * 1.25 - uTime * 0.65)) * 0.024;
           vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uRadius;\nuniform float uTime;\nvarying vec2 vSea;\nvarying vec3 vWorldPos;')
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           float d = length(vSea);
           vec3 shallow = vec3(0.16, 0.50, 0.55);
           vec3 midSea = vec3(0.10, 0.31, 0.42);
           vec3 horizonSea = vec3(0.50, 0.64, 0.69);
           vec3 baseSea = mix(shallow, midSea, smoothstep(uRadius * 0.82, uRadius * 1.55, d));
           float ripple = sin(d * 3.8 - uTime * 1.6) * 0.5 + 0.5;
           float shoreGlow = (1.0 - smoothstep(uRadius * 0.85, uRadius * 1.18, d)) * ripple * 0.14;
           baseSea += vec3(0.24, 0.42, 0.42) * shoreGlow;
           float fogAmt = smoothstep(uRadius * 2.1, uRadius * 9.5, d);
           diffuseColor.rgb = mix(baseSea, horizonSea, fogAmt);`,
        );
    };
    this.water = new THREE.Mesh(water, mat);
    this.water.position.y = -0.34;
    this.water.receiveShadow = true;

    this.skyDome = buildSocietySky();
    this.group.add(this.skyDome, this.water, this.arcs);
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

  public setLens(lens: MapLens): void {
    this.lens = lens;
    if (this.state) this.recomputeTileTargets();
  }

  public getLens(): MapLens {
    return this.lens;
  }

  /** Retorna qual sociedade e parcela foram clicadas no mapa 3D. */
  public pickSociety(raycaster: THREE.Raycaster): { societyId: string | null; tileIndex: number } | null {
    if (!this.top || this.tiles.length === 0) return null;
    const hits = raycaster.intersectObject(this.top, false);
    if (hits.length === 0 || hits[0].instanceId === undefined) return null;
    const idx = hits[0].instanceId;
    const tile = this.tiles[idx];
    if (!tile) return null;
    return { societyId: tile.owner, tileIndex: idx };
  }

  /** Reconstrói o terreno quando o número de parcelas muda ou a partida recomeça. */
  private build(state: MapState): void {
    const n = state.owners.length;
    const map = hexMap(n);
    this.neighbors = map.neighbors;
    this.random = rng(7 + n);
    this.radius = Math.max(...map.cells.map((c) => Math.hypot(c.x, c.z))) + R;
    this.waterUniforms.uRadius.value = this.radius;

    for (const old of [
      this.top,
      this.side,
      this.fields,
      this.borders,
      this.borderGlow,
      this.trees,
      this.foam,
      this.roads,
      this.docks,
      this.river,
      this.windmills,
      this.windmillBlades,
    ]) {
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
      new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0.02, ...opts });

    this.top = this.instanced(
      buildBeveledHexTop(),
      std({ map: this.mapTex.groundMap, normalMap: this.mapTex.groundNormal, normalScale: new THREE.Vector2(0.28, 0.28), roughness: 0.92 }),
      n,
      false,
    );
    this.side = this.instanced(
      buildCliffSideGeo(),
      std({ vertexColors: true, roughness: 0.94, flatShading: true }),
      n,
      true,
    );
    this.side.receiveShadow = false;
    this.fields = this.instanced(buildWheatFieldGeo(), std({ vertexColors: true, roughness: 0.92 }), n * 3, false);
    this.fields.receiveShadow = false;
    this.borders = this.instanced(box(R * 0.96, 0.022, 0.056), std({ roughness: 0.48, metalness: 0.08 }), n * 6, false);
    this.borderGlow = this.instanced(
      box(R * 0.98, 0.005, 0.19),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.28, depthWrite: false }),
      n * 6,
      false,
    );
    this.trees = this.instanced(buildTreeGeo(), std({ vertexColors: true, roughness: 0.88 }), n * 7, true);
    this.foam = this.instanced(
      buildFoamWaveGeo(),
      new THREE.MeshBasicMaterial({ color: C('#e5f7f5'), transparent: true, opacity: 0.42, depthWrite: false }),
      n * 6,
      false,
    );
    this.roads = this.instanced(box(0.085, 0.008, INNER * 1.04), std({ color: C('#c7b78c'), roughness: 0.96 }), n * 2, false);
    this.roads.receiveShadow = true;
    this.docks = this.instanced(buildDockGeo(), std({ vertexColors: true, roughness: 0.86 }), n * 2, true);
    this.river = this.instanced(
      box(0.16, 0.012, R * 0.98),
      new THREE.MeshStandardMaterial({ color: C('#4aa7b5'), roughness: 0.22, metalness: 0.1 }),
      n * 2,
      false,
    );
    this.windmills = this.instanced(buildWindmillTowerGeo(), std({ vertexColors: true, roughness: 0.8 }), n, true);
    this.windmillBlades = this.instanced(buildWindmillBladesGeo(), std({ vertexColors: true, roughness: 0.72 }), n, true);

    const valleyCount = state.owners.filter((o) => o === null).length;
    this.tiles = map.cells.map((cell, i) => {
      const owner = state.owners[i];
      const distFrac = Math.hypot(cell.x, cell.z) / this.radius;
      const isValley = i < valleyCount;
      // Colinas suaves nos territórios e vale levemente mais baixo e fértil no centro
      const hill = isValley ? 0.02 + this.random() * 0.04 : 0.06 + (1 - Math.abs(distFrac - 0.58)) * 0.11 + this.random() * 0.06;
      return {
        cell,
        owner,
        level: state.levels[i] ?? 1,
        y: 0,
        height: hill,
        color: new THREE.Color(),
        target: new THREE.Color(),
        field: new THREE.Color(),
        fieldTarget: new THREE.Color(),
        popAt: -10,
        buildings: 0,
        tier: 1,
        grow: [],
        fieldAngle: Math.floor(this.random() * 6),
        valley: isValley,
        coastAngles: [],
        hasWindmill: !isValley && this.random() < 0.24,
      };
    });

    // Árvores orgânicas nas bordas dos hexágonos, espuma costeira e riacho no vale
    let trees = 0;
    let foam = 0;
    const treeTint = new THREE.Color();
    this.tiles.forEach((t, i) => {
      const k = this.random() < 0.62 ? 1 + Math.floor(this.random() * 3) : 0;
      const a0 = this.random() * Math.PI * 2;
      for (let j = 0; j < k; j++) {
        const a = a0 + j * 0.42;
        const sc = 0.72 + this.random() * 0.56;
        this.place(this.trees, trees, t.cell.x + Math.cos(a) * 0.72, t.height, t.cell.z + Math.sin(a) * 0.72, this.random() * Math.PI * 2, sc, sc * (0.9 + this.random() * 0.25), sc);
        const warm = 0.9 + this.random() * 0.22;
        treeTint.setRGB(warm, 0.94 + this.random() * 0.14, 0.86 + this.random() * 0.12);
        this.trees.setColorAt(trees++, treeTint);
      }
      DIRS.forEach(([dq, dr]) => {
        const nbrIdx = this.neighbors[i].find((j) => map.cells[j].q === t.cell.q + dq && map.cells[j].r === t.cell.r + dr);
        const ang = Math.atan2(1.5 * dr, Math.sqrt(3) * (dq + dr / 2));
        if (nbrIdx === undefined) {
          t.coastAngles.push(ang);
          this.place(this.foam, foam++, t.cell.x + Math.cos(ang) * (INNER + 0.13), -0.32, t.cell.z + Math.sin(ang) * (INNER + 0.13), Math.PI / 2 - ang, 1.04);
        }
      });
    });
    this.trees.count = trees;
    this.foam.count = foam;
    this.river.count = 0;
    this.top.count = n;
    this.side.count = n;
  }

  private place(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, ry: number, sx: number, sy = sx, sz = sx): void {
    this.q.setFromEuler(this.e.set(0, ry, 0));
    this.m.compose(this.v.set(x, y, z), this.q, this.s.set(sx, sy, sz));
    mesh.setMatrixAt(i, this.m);
  }

  private placeEuler(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, rx: number, ry: number, rz: number, sx: number, sy = sx, sz = sx): void {
    this.q.setFromEuler(this.e.set(rx, ry, rz, 'YXZ'));
    this.m.compose(this.v.set(x, y, z), this.q, this.s.set(sx, sy, sz));
    mesh.setMatrixAt(i, this.m);
  }

  private kit(look: SystemLook, level: number): { body: THREE.InstancedMesh; roof: THREE.InstancedMesh } {
    const key = `${look}-${level}`;
    let hit = this.kits.get(key);
    if (!hit) {
      const k = kitFor(look, level);
      const mat = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.76, metalness: 0.04 });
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
    const pole = new THREE.Mesh(cyl(0.018, 0.024, 2.35, 6, 0.52, 0.1, 0.12), new THREE.MeshStandardMaterial({ color: C('#ded7ca'), roughness: 0.5 }));
    const cloth = () => new THREE.PlaneGeometry(0.64, 0.38, 10, 1).translate(0.32, 0, 0);
    const flag = new THREE.Mesh(cloth(), new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide, roughness: 0.62, emissive: color, emissiveIntensity: 0.16 }));
    flag.position.set(0.54, 2.18, 0.12);
    const lord = new THREE.Mesh(cloth(), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.62 }));
    lord.position.set(0.54, 1.72, 0.12);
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

  /** Recalcula as cores-alvo do terreno conforme o estado e a lente ativa de variáveis do mundo. */
  private recomputeTileTargets(): void {
    const maxGdp = Math.max(2, ...[...this.socs.values()].map((s) => s.gdpPerCapita ?? 1.5));
    const maxMil = Math.max(20, ...[...this.socs.values()].map((s) => s.military ?? s.soldiers * 5));

    this.tiles.forEach((t) => {
      const soc = t.owner ? this.socs.get(t.owner) : undefined;
      const hunger = soc ? clamp(soc.hunger * 2.8, 0, 1) : 0;
      const wear = clamp((1 - t.level / (t.valley ? 1.5 : 1)) * 1.3, 0, 1);

      if (this.lens === 'wealth') {
        if (!soc) {
          t.target.set('#55686d');
        } else {
          const score = clamp((soc.gdpPerCapita ?? 1.5) / maxGdp, 0, 1);
          t.target.set('#3b5978').lerp(C('#3ea887'), clamp(score * 1.4, 0, 1)).lerp(C('#f0c24b'), Math.max(0, (score - 0.55) * 2.2));
        }
        t.fieldTarget.copy(t.target).lerp(FIELD_GOLD, 0.25);
        return;
      }

      if (this.lens === 'food') {
        const fertility = clamp(t.level / 1.5, 0, 1);
        t.target.set('#8d4732').lerp(C('#b9ab55'), fertility).lerp(C('#60a856'), Math.max(0, (fertility - 0.45) * 1.8));
        if (soc && hunger > 0.08) t.target.lerp(C('#b8342a'), clamp(hunger * 0.9, 0, 0.85));
        t.fieldTarget.copy(t.target).lerp(FIELD_GOLD, 0.25);
        return;
      }

      if (this.lens === 'power') {
        if (!soc) {
          t.target.set('#4c5c63');
        } else {
          const mil = clamp((soc.military ?? soc.soldiers * 6) / maxMil, 0, 1);
          const unrest = clamp(soc.unrest ?? 0, 0, 1);
          t.target.set('#385364').lerp(C('#d97a38'), unrest * 0.8).lerp(C('#c93535'), soc.atWarWith.length ? 0.78 : mil * 0.55);
        }
        t.fieldTarget.copy(t.target).lerp(C('#3a4854'), 0.2);
        return;
      }

      // Lente padrão ('world'): diorama natural harmonioso
      t.target.copy(t.valley ? (soc ? GROUND_HOME : GROUND_VALLEY) : soc ? GROUND_HOME : GROUND_FREE);
      if (t.valley && soc) t.target.lerp(GROUND_VALLEY, 0.5);
      t.target.lerp(GROUND_DRY, Math.max(hunger * 0.85, wear * 0.75));
      if (soc) t.target.lerp(C(soc.color), 0.11);
      t.fieldTarget.copy(t.valley ? FIELD_GOLD : FIELD_GREEN).lerp(FIELD_DRY, Math.max(hunger, wear * 0.8));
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
      const buildings = soc ? clamp(Math.round(perTile / 2.2), 1, 5) : 0;
      const tier = soc ? (soc.tech < 1.4 ? 1 : soc.tech < 2.3 ? 2 : soc.tech < 3.8 ? 3 : 4) : 1;
      if (tier !== t.tier && !instant && buildings > 0) t.grow = t.grow.map(() => this.time);
      t.tier = tier;
      while (t.grow.length < buildings) t.grow.push(instant ? -10 : this.time + this.random() * 0.5);
      if (t.grow.length > buildings) t.grow.length = buildings;
      t.buildings = buildings;
    });

    this.recomputeTileTargets();
    if (instant) {
      for (const t of this.tiles) {
        t.color.copy(t.target);
        t.field.copy(t.fieldTarget);
      }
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
        const [x, y, z] = this.spot(cap, 0.2);
        this.emit(x, y + 1.9, z, '#ffd45a', 40, { up: 0.3, spread: 0.9, size: 0.055, life: 1.8, gravity: 1.6 });
      }
      if (ev.kind === 'famine') {
        for (const i of this.tilesOf(ev.speciesId!)) {
          const [x, y, z] = this.spot(i);
          this.emit(x, y + 0.05, z, '#c4a476', 3, { up: 0.25, spread: 0.3, size: 0.07, life: 1.6, gravity: 0.05 });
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
      return new THREE.Vector3(t.cell.x + Math.cos(a) * (INNER + 0.72), -0.31, t.cell.z + Math.sin(a) * (INNER + 0.72));
    };
    state.trades.forEach(([a, b], n) => {
      const from = center(a);
      const to = center(b);
      if (from && to && this.travellers.filter((t) => t.kind === 'cart').length < 10) {
        this.travellers.push({ from, to, start: this.time + n * 0.2, dur: 4.4, color: WHITE, kind: 'cart' });
        this.travellers.push({ from: to, to: from, start: this.time + 0.9 + n * 0.2, dur: 4.4, color: WHITE, kind: 'cart' });
      }
      const ca = coastNear(a);
      const cb = coastNear(b);
      if (ca && cb && this.travellers.filter((t) => t.kind === 'boat').length < 8) {
        this.travellers.push({
          from: ca,
          to: cb,
          start: this.time + 0.4 + n * 0.3,
          dur: 6.2,
          color: C(this.socs.get(a)?.color ?? '#ffffff'),
          kind: 'boat',
        });
      }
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

  private pickRole(soc: MapSociety): CitizenRole {
    const unrest = soc.unrest ?? 0;
    if (unrest > 0.24 && this.random() < clamp((unrest - 0.18) * 0.75, 0.08, 0.34)) return 'protester';
    const scholarChance = soc.tech > 1.12 ? clamp((soc.tech - 1.0) * 0.12, 0.06, 0.22) : 0.05;
    const roll = this.random();
    if (roll < scholarChance) return 'scholar';
    const farmShare = clamp(soc.foodLaborShare ?? 0.55, 0.2, 0.78);
    return this.random() < farmShare ? 'farmer' : 'artisan';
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
          for (const w of drop) if (puffs++ < 10) this.emit(w.ax, w.y + 0.12, w.az, '#949aa3', 3, { up: 0.3, spread: 0.12, size: 0.035, life: 0.8, gravity: -0.1 });
        }
        this.walkers = this.walkers.filter((w) => !drop.has(w));
        mine = mine.slice(0, want);
      }
      for (const w of mine) {
        if (this.tiles[w.tile].owner !== soc.id) this.route(w, own, soc);
        // Atualiza papéis gradualmente quando o descontentamento ou tecnologia mudam
        if (this.random() < 0.22) w.role = this.pickRole(soc);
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
          speed: 0.17 + this.random() * 0.18,
          phase: this.random() * 12,
          tile: 0,
          scaleH: 0.88 + this.random() * 0.26,
          scaleW: 0.9 + this.random() * 0.22,
          skinIdx: Math.floor(this.random() * SKIN_TONES.length),
          hairIdx: Math.floor(this.random() * HAIR_TONES.length),
          shade: 0.86 + this.random() * 0.26,
        };
        this.route(w, own, soc);
        this.walkers.push(w);
      }
    }
    this.walkers = this.walkers.filter((w) => this.socs.has(w.soc));
  }

  private route(w: Walker, own: number[], soc?: MapSociety): void {
    const cap = soc ? this.capitals.get(soc.id) : undefined;
    if ((w.role === 'scholar' || w.role === 'protester') && cap !== undefined && this.random() < 0.72) {
      w.tile = cap;
    } else {
      w.tile = own[Math.floor(this.random() * own.length)];
    }
    const spread = w.role === 'protester' ? 0.65 : 0.78;
    const [ax, y, az] = this.spot(w.tile, spread);
    const [bx, , bz] = this.spot(w.tile, spread);
    Object.assign(w, { ax, az, bx, bz, y });
  }

  private syncSoldiers(instant: boolean): void {
    const state = this.state!;
    for (const soc of this.socs.values()) {
      const own = this.tilesOf(soc.id);
      const want = own.length === 0 ? 0 : Math.min(MAX_SOLDIERS / 3, Math.ceil(soc.soldiers * 0.85));
      let mine = this.soldiers.filter((s) => s.soc === soc.id);
      if (mine.length > want) {
        const drop = new Set(mine.slice(want));
        if (!instant) for (const s of drop) this.emit(s.x, s.y + 0.1, s.z, '#8a3228', 3, { up: 0.4, spread: 0.2, size: 0.04, life: 0.7 });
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
          new THREE.Vector3(p.x, 1.7, p.z),
          new THREE.Vector3((p.x + q.x) / 2, 4.2, (p.z + q.z) / 2),
          new THREE.Vector3(q.x, 1.7, q.z),
        );
        this.arcs.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 36, 0.032, 6), this.arcMat));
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
      out.push({ id: soc.id, name: soc.name, color: soc.color, position: new THREE.Vector3(t.cell.x, t.height + 2.55, t.cell.z) });
    }
    return out;
  }

  /** Gera uma malha viária natural em árvore (sem triângulos rígidos), saindo de cada capital. */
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
    (this.skyDome.material as THREE.ShaderMaterial).uniforms.uTime.value = time;
    (this.foam.material as THREE.MeshBasicMaterial).opacity = 0.26 + Math.sin(time * 1.4) * 0.08;
    const blend = 1 - Math.exp(-dt * 3.4);

    const counts = new Map<string, number>();
    let fields = 0;
    let borders = 0;
    let roads = 0;
    let docks = 0;
    let mills = 0;
    let boats = 0;

    this.tiles.forEach((t, i) => {
      const pop = time - t.popAt;
      t.y = pop < 0.9 ? Math.sin((pop / 0.9) * Math.PI) * 0.36 : 0;
      t.color.lerp(t.target, blend);
      t.field.lerp(t.fieldTarget, blend);
      const top = t.height + t.y;
      this.place(this.top, i, t.cell.x, top, t.cell.z, 0, 1);
      this.place(this.side, i, t.cell.x, top, t.cell.z, 0, 1);
      this.top.setColorAt(i, pop < 0.35 ? this.col.copy(t.color).lerp(WHITE, 0.55 * (1 - pop / 0.35)) : t.color);

      // Lavouras ricas com leve balanço
      const patches = t.valley && !t.owner ? 3 : t.buildings >= 4 ? 1 : t.owner ? 2 : 1;
      for (let k = 0; k < patches; k++) {
        const a = ((t.fieldAngle + k * 2) * Math.PI) / 3 + Math.PI / 6;
        const sway = 1 + Math.sin(time * 1.8 + i + k) * 0.04;
        this.place(this.fields, fields, t.cell.x + Math.cos(a) * 0.48, top, t.cell.z + Math.sin(a) * 0.48, -a, t.valley ? 0.96 : 0.82, sway, t.valley ? 0.96 : 0.82);
        this.fields.setColorAt(fields++, t.field);
      }

      if (t.owner) {
        const soc = this.socs.get(t.owner);
        if (soc) {
          const cap = this.capitals.get(t.owner) === i;
          const atWar = soc.atWarWith.length > 0;
          const borderColor = this.col.set(soc.color);
          if (this.lens === 'power' && atWar) {
            const pulse = 0.5 + 0.5 * Math.sin(time * 6);
            borderColor.lerp(C('#ff6854'), pulse * 0.55);
          }

          DIRS.forEach(([dq, dr]) => {
            const q = t.cell.q + dq;
            const r = t.cell.r + dr;
            const j = this.neighbors[i].find((n) => this.tiles[n].cell.q === q && this.tiles[n].cell.r === r);
            // Fronteira elegante APENAS em terra firme (não pinta barra plástica na beira do mar!)
            if (j === undefined || this.tiles[j].owner === t.owner) return;
            const ang = Math.atan2(1.5 * dr, Math.sqrt(3) * (dq + dr / 2));
            const at = (d: number): [number, number] => [t.cell.x + Math.cos(ang) * d, t.cell.z + Math.sin(ang) * d];
            const [x, z] = at(INNER - 0.045);
            this.place(this.borders, borders, x, top + 0.012, z, Math.PI / 2 - ang, 1, atWar ? 1.65 : 1, 1);
            this.borders.setColorAt(borders, borderColor);
            const [gx, gz] = at(INNER - 0.14);
            this.place(this.borderGlow, borders, gx, top + 0.006, gz, Math.PI / 2 - ang, 1);
            this.borderGlow.setColorAt(borders++, borderColor);
          });

          // Cais de madeira e barquinhos ancorados no litoral das sociedades
          if (t.coastAngles.length > 0 && (cap || (i % 3 === 0 && t.buildings >= 2)) && docks < this.tiles.length * 2) {
            const cAng = t.coastAngles[0];
            const dx = t.cell.x + Math.cos(cAng) * (INNER + 0.02);
            const dz = t.cell.z + Math.sin(cAng) * (INNER + 0.02);
            this.place(this.docks, docks++, dx, -0.26, dz, Math.PI / 2 - cAng, 1.05);
            if (boats < MAX_BOATS - 10) {
              const bx = t.cell.x + Math.cos(cAng) * (INNER + 0.54) + Math.sin(time * 0.9 + i) * 0.04;
              const bz = t.cell.z + Math.sin(cAng) * (INNER + 0.54) + Math.cos(time * 0.8 + i) * 0.04;
              const bob = -0.31 + Math.sin(time * 2.1 + i) * 0.016;
              this.placeEuler(this.boatHulls, boats, bx, bob, bz, Math.sin(time * 1.7 + i) * 0.06, cAng + 0.7, Math.cos(time * 1.5 + i) * 0.06, 1.12);
              this.placeEuler(this.boatSails, boats, bx, bob, bz, Math.sin(time * 1.7 + i) * 0.06, cAng + 0.7, Math.cos(time * 1.5 + i) * 0.06, 1.12);
              this.boatSails.setColorAt(boats++, this.col.set(soc.color).lerp(WHITE, 0.35));
            }
          }

          // Moinhos de vento girando nas terras produtivas
          if (t.hasWindmill && !cap && mills < this.tiles.length) {
            const ma = ((t.fieldAngle + 4) * Math.PI) / 3;
            const mx = t.cell.x + Math.cos(ma) * 0.54;
            const mz = t.cell.z + Math.sin(ma) * 0.54;
            const ry = ((i * 5) % 6) * (Math.PI / 3);
            const spinRate = 1.6 * (1 - clamp(soc.hunger * 1.4, 0, 0.85));
            this.place(this.windmills, mills, mx, top, mz, ry, 1.08);
            // Pás girando no eixo local Z frente à torre
            const fwdX = Math.sin(ry) * 0.088;
            const fwdZ = Math.cos(ry) * 0.088;
            this.placeEuler(this.windmillBlades, mills, mx + fwdX, top + 0.3, mz + fwdZ, 0, ry, time * spinRate + i, 1.08);
            mills++;
          }

          // Construções da vila/cidade
          const slots = cap ? 4 : t.buildings;
          for (let k = 0; k < Math.min(slots, t.buildings); k++) {
            const a = ((t.fieldAngle + 1 + [0, 2, 4, 1, 3][k]) * Math.PI) / 3 + (k > 2 ? 0 : Math.PI / 6);
            const d = k === 0 && !cap ? 0.06 : cap ? 0.68 : 0.41 + (k % 2) * 0.1;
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
            const hungry = clamp(soc.hunger * 2.2, 0, 0.55);
            kit.body.setColorAt(n, this.col.setRGB(1 - hungry * 0.7, 1 - hungry * 0.75, 1 - hungry * 0.8));
            const roof = soc.look === 'commons' ? (k % 2 === 0 ? '#c8a665' : '#52786a') : soc.color;
            kit.roof.setColorAt(n, this.col.set(roof).multiplyScalar(1 - hungry * 0.55));
            counts.set(key, n + 1);
          }
        }
      }
    });

    // Malha viária orgânica em árvore ligando a capital às vilas (sem triângulos artificiais)
    for (const [ai, bi] of this.roadPairs) {
      if (roads >= this.tiles.length * 2) break;
      const ta = this.tiles[ai];
      const tb = this.tiles[bi];
      const soc = ta.owner ? this.socs.get(ta.owner) : undefined;
      if (!soc || tb.owner !== ta.owner) continue;
      const dx = tb.cell.x - ta.cell.x;
      const dz = tb.cell.z - ta.cell.z;
      const ang = Math.atan2(dx, dz);
      const my = Math.max(ta.height + ta.y, tb.height + tb.y) + 0.005;
      this.place(this.roads, roads, (ta.cell.x + tb.cell.x) * 0.5, my, (ta.cell.z + tb.cell.z) * 0.5, ang, 1);
      this.roads.setColorAt(roads++, soc.tech >= 2.2 ? C('#bdb9ad') : C('#c7b68a'));
    }

    this.fields.count = fields;
    this.borders.count = borders;
    this.borderGlow.count = borders;
    this.roads.count = roads;
    this.docks.count = docks;
    this.windmills.count = mills;
    this.windmillBlades.count = mills;

    for (const [key, kit] of this.kits) {
      kit.body.count = kit.roof.count = counts.get(key) ?? 0;
      for (const mesh of [kit.body, kit.roof]) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor!.needsUpdate = true;
      }
    }

    // Capitais, bandeiras e fumaça calma de oficinas ativas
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
      // Fumaça leve de atividade produtiva (ou escura quando há alto descontentamento)
      if (!soc.gone && soc.population > 12 && this.random() < dt * (soc.tech > 1.8 ? 4.5 : 2.2)) {
        const unrest = soc.unrest ?? 0;
        const puffColor = unrest > 0.45 ? '#484a52' : '#eef3f5';
        this.emit(t.cell.x + (this.random() - 0.5) * 0.65, t.height + 0.55, t.cell.z + (this.random() - 0.5) * 0.65, puffColor, 1, {
          up: 0.42,
          spread: 0.06,
          size: 0.045,
          life: 1.5,
          gravity: -0.14,
        });
      }
    }

    // Personagens articulados por papel (olhando para onde andam, passos reais, chapéus e ferramentas!)
    let people = 0;
    let legIdx = 0;
    let strawIdx = 0;
    let capIdx = 0;
    let propIdx = 0;

    for (const w of this.walkers) {
      if (people >= MAX_PEOPLE) break;
      const soc = this.socs.get(w.soc);
      if (!soc) continue;
      const dx = w.bx - w.ax;
      const dz = w.bz - w.az;
      const len = Math.hypot(dx, dz) || 0.1;
      const hungerDrag = 1 - clamp(soc.hunger * 1.4, 0, 0.68);
      const pace = w.speed * hungerDrag * (w.role === 'protester' ? 1.25 : 1);

      // Ciclo com pausas de trabalho nas extremidades (colher / construir / estudar / protestar!)
      const raw = (w.phase + (time * pace) / len) % 2.5;
      let k = 0;
      let dir = 1;
      let working = false;
      if (raw < 1.0) {
        k = raw;
        dir = 1;
      } else if (raw < 1.35) {
        k = 1.0;
        dir = 1;
        working = true;
      } else if (raw < 2.35) {
        k = 2.35 - raw;
        dir = -1;
      } else {
        k = 0;
        dir = -1;
        working = true;
      }

      const x = w.ax + dx * k;
      const z = w.az + dz * k;
      const yaw = Math.atan2(dx * dir, dz * dir);
      const stepPhase = (time * 9.5 * Math.max(0.35, pace * 3.2)) + w.phase * 3;
      const stride = working ? 0 : Math.sin(stepPhase);
      const bob = working ? (w.role === 'protester' ? Math.abs(Math.sin(time * 9 + w.phase)) * 0.032 : 0) : Math.abs(stride) * 0.018;
      const workLean = working ? (w.role === 'farmer' ? 0.34 + Math.sin(time * 6 + w.phase) * 0.18 : w.role === 'artisan' ? 0.22 + Math.sin(time * 10 + w.phase) * 0.1 : 0) : 0.06;
      const y = w.y + this.tiles[w.tile].y + bob;
      const sc = 1.38;

      // Corpo com variação individual de proporção e tom
      this.placeEuler(this.bodies, people, x, y, z, workLean, yaw, 0, sc * w.scaleW, sc * w.scaleH, sc * w.scaleW);
      this.placeEuler(this.heads, people, x, y, z, workLean * 0.65, yaw, 0, sc * w.scaleW, sc * w.scaleH, sc * w.scaleW);

      if (w.role === 'scholar') {
        this.col.copy(SCHOLAR_ROBE).lerp(C(soc.color), 0.38);
      } else if (w.role === 'farmer') {
        this.col.set(soc.color).lerp(C('#c8a86b'), 0.28).multiplyScalar(w.shade);
      } else if (w.role === 'protester') {
        this.col.set(soc.color).lerp(TORCH_GLOW, 0.35);
      } else {
        this.col.set(soc.color).multiplyScalar(w.shade);
      }
      this.bodies.setColorAt(people, this.col);
      this.heads.setColorAt(people, SKIN_TONES[w.skinIdx]);

      // Pernas alternadas orientadas pelo yaw
      const sinY = Math.sin(yaw);
      const cosY = Math.cos(yaw);
      for (const side of [-1, 1]) {
        const sSwing = side * stride * 0.45;
        const lx = x + cosY * (side * 0.022 * w.scaleW);
        const lz = z - sinY * (side * 0.022 * w.scaleW);
        this.placeEuler(this.legs, legIdx, lx, y + 0.005, lz, sSwing, yaw, 0, sc * w.scaleW, sc * w.scaleH, sc * w.scaleW);
        this.legs.setColorAt(legIdx++, C('#383432'));
      }

      // Chapéu ou cabelo por papel
      if (w.role === 'farmer') {
        this.placeEuler(this.strawHats, strawIdx++, x, y, z, workLean * 0.65, yaw, 0, sc * w.scaleW, sc * w.scaleH, sc * w.scaleW);
      } else {
        this.placeEuler(this.capHats, capIdx, x, y, z, workLean * 0.65, yaw, 0, sc * w.scaleW, sc * w.scaleH, sc * w.scaleW);
        this.capHats.setColorAt(capIdx++, w.role === 'scholar' ? SCHOLAR_ROBE : HAIR_TONES[w.hairIdx]);
      }

      // Prop na mão indicando O QUE está fazendo!
      const fwd = 0.064 * sc * w.scaleW;
      const sideOff = 0.036 * sc * w.scaleW;
      const px = x + sinY * fwd + cosY * sideOff;
      const pz = z + cosY * fwd - sinY * sideOff;
      if (w.role === 'farmer') {
        const py = y + (working ? 0.11 : 0.145) * w.scaleH;
        this.placeEuler(this.handProps, propIdx, px, py, pz, workLean, yaw, 0.3, sc * 1.15, sc * 0.72, sc * 1.45);
        this.handProps.setColorAt(propIdx++, soc.hunger > 0.25 ? FIELD_DRY : WHEAT_BUNDLE);
      } else if (w.role === 'artisan') {
        const py = y + 0.14 * w.scaleH;
        this.placeEuler(this.handProps, propIdx, px, py, pz, 0, yaw, 0, sc * 1.0, sc * 0.95, sc * 1.0);
        this.handProps.setColorAt(propIdx++, CRATE_WOOD);
      } else if (w.role === 'scholar') {
        const py = y + 0.21 * w.scaleH + Math.sin(time * 4 + w.phase) * 0.012;
        this.placeEuler(this.handProps, propIdx, px, py, pz, 0, yaw + time * 1.5, 0, sc * 0.78);
        this.handProps.setColorAt(propIdx++, SCHOLAR_ORB);
      } else {
        // Protestante agita tocha alta
        const wave = Math.sin(time * 11 + w.phase) * 0.45;
        const py = y + 0.27 * w.scaleH;
        this.placeEuler(this.handProps, propIdx, px, py, pz, wave, yaw, 0, sc * 0.72, sc * 1.5, sc * 0.72);
        this.handProps.setColorAt(propIdx++, TORCH_GLOW);
      }

      people++;
    }
    this.bodies.count = this.heads.count = people;
    this.legs.count = legIdx;
    this.strawHats.count = strawIdx;
    this.capHats.count = capIdx;
    this.handProps.count = propIdx;

    // Soldados
    let soldiers = 0;
    const step = 1 - Math.exp(-dt * 3.5);
    for (const s of this.soldiers) {
      if (soldiers >= MAX_SOLDIERS) break;
      const dx = s.tx - s.x;
      const dz = s.tz - s.z;
      s.x += dx * step;
      s.z += dz * step;
      const moving = Math.hypot(dx, dz) > 0.04;
      const fighting = this.battleZones.some((b) => b.until > time && Math.hypot(this.tiles[b.spot].cell.x - s.x, this.tiles[b.spot].cell.z - s.z) < 1.1);
      const hop = moving || fighting ? Math.abs(Math.sin(time * (fighting ? 14 : 10) + s.phase)) * (fighting ? 0.075 : 0.028) : 0;
      const ry = moving ? Math.atan2(dx, dz) : fighting ? Math.sin(time * 8 + s.phase) * 1.1 : 0;
      this.place(this.soldierMesh, soldiers, s.x, s.y + hop, s.z, ry, 1.36);
      this.soldierMesh.setColorAt(soldiers++, this.col.set(this.socs.get(s.soc)!.color));
    }
    this.soldierMesh.count = soldiers;

    // Batalhas, incêndios, tributo
    this.battleZones = this.battleZones.filter((b) => b.until > time);
    for (const b of this.battleZones) {
      if (this.random() < dt * 26) {
        const [x, y, z] = this.spot(b.spot, 0.55);
        const roll = this.random();
        this.emit(x, y + 0.1, z, roll < 0.45 ? '#cbb694' : roll < 0.75 ? '#ffd46e' : '#ff683b', roll < 0.45 ? 3 : 5, {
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
      this.emit(x, y + 0.15, z, this.random() < 0.55 ? '#ff7a2f' : '#35373e', 4, { up: 1.1, spread: 0.15, size: 0.085, life: 1.3, gravity: -0.35 });
    }
    for (const soc of this.socs.values()) {
      if (!soc.overlord) continue;
      const a = this.capitals.get(soc.id);
      const b = this.capitals.get(soc.overlord);
      if (a === undefined || b === undefined || this.random() > dt * 3.5) continue;
      this.travellers.push({ from: this.tilePosition(a), to: this.tilePosition(b), start: time, dur: 2.2, color: C('#ffcf3f'), kind: 'coin' });
    }

    // Viajantes: carroças, barcos mercantes, migrantes e moedas de tributo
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
        this.place(this.carts, carts++, x, y + 0.075 + Math.abs(Math.sin(time * 11)) * 0.014, z, Math.atan2(t.to.x - t.from.x, t.to.z - t.from.z) + Math.PI / 2, 1.48);
      } else if (t.kind === 'boat' && boats < MAX_BOATS) {
        // Curva suave para fora da ilha no trajeto marítimo
        const midLen = Math.hypot(x, z) || 1;
        const push = Math.sin(u * Math.PI) * 1.4;
        const bx = x + (x / midLen) * push;
        const bz = z + (z / midLen) * push;
        const ry = Math.atan2(t.to.x - t.from.x, t.to.z - t.from.z);
        const bob = -0.3 + Math.sin(time * 2.5 + u * 8) * 0.02;
        this.placeEuler(this.boatHulls, boats, bx, bob, bz, 0.04, ry, Math.sin(time * 2 + u * 6) * 0.07, 1.35);
        this.placeEuler(this.boatSails, boats, bx, bob, bz, 0.04, ry, Math.sin(time * 2 + u * 6) * 0.07, 1.35);
        this.boatSails.setColorAt(boats++, t.color);
      } else if (t.kind === 'migrant') {
        const arc = Math.sin(u * Math.PI) * 0.45;
        this.emit(x, y + 0.18 + arc, z, `#${t.color.getHexString()}`, 1, { up: 0, spread: 0.01, size: 0.055, life: 0.16, gravity: 0 });
      } else if (t.kind === 'coin') {
        this.emit(x, y + 0.4 + Math.sin(u * Math.PI) * 2.2, z, '#ffcf3f', 1, { up: 0, spread: 0.01, size: 0.085, life: 0.18, gravity: 0 });
      }
    }
    this.carts.count = carts;
    this.boatHulls.count = this.boatSails.count = boats;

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
      this.river,
      this.windmills,
      this.windmillBlades,
      this.boatHulls,
      this.boatSails,
      this.bodies,
      this.heads,
      this.legs,
      this.strawHats,
      this.capHats,
      this.handProps,
      this.soldierMesh,
      this.particleMesh,
      this.carts,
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
    this.group.clear();
    this.landmarks.clear();
    this.kits.clear();
  }
}

/** Luz solar cinematográfica e sombras suaves do mapa: o jogo e o estúdio de vídeo compartilham. */
export function lightSocietyScene(scene: THREE.Scene, renderer: THREE.WebGLRenderer, radius = 9): THREE.Object3D[] {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const hemi = new THREE.HemisphereLight(0xcbe2f7, 0x6f5c43, 1.18);
  const sun = new THREE.DirectionalLight(0xffe7c2, 2.55);
  sun.position.set(-13, 18, 10);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const d = radius + 2.6;
  Object.assign(sun.shadow.camera, { left: -d, right: d, top: d, bottom: -d, near: 2, far: 64 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.025;
  const fill = new THREE.DirectionalLight(0x8bc1e8, 0.65);
  fill.position.set(14, 9, -13);
  scene.add(hemi, sun, fill);
  return [hemi, sun, fill];
}
