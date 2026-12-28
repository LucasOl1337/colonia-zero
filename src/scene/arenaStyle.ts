/**
 * Linguagem visual MustacheAI Arena (DIR-05 / Bosque da Vigília / Fábrica de Enlatados)
 * para o Colônia Zero:
 *  - 100% geometria 3D low-poly facetada (`flatShading` por face, zero sprites AI borrados).
 *  - Cor chapada por face + textura procedural nítida de laje (64×64, Nearest + mipmap).
 *  - Iluminação direcional única (sol alto à esquerda) + preenchimento frio + aro de silhueta nos atores.
 *  - Sombras exclusivamente por disco de contato escuro sob cada peça (zero ruído de shadow map).
 *  - Entorno frio e dessaturado; cores vibrantes reservadas às facções, lajes conquistadas e personagens.
 */
import * as THREE from 'three';

export type RGB = readonly [number, number, number];

export type CharacterArchetype =
  | 'miner'      // Bonzinho / Povo / Construtor (gorro, barba/rosto, macacão, picareta/martelo)
  | 'brute'      // Briguento / Soldado / Invasor (elmo com chifres/crista, sobrancelha brava, machado)
  | 'warden'     // Olho por Olho / Guardião (capuz/visor, capa, escudo e alabarda)
  | 'supervisor' // Analista / Estudioso / Nórdico (traje com visor escuro estilo Supervisor, crachá, cajado)
  | 'monarch'    // Soberano / Clã / Feudal (coroa dourada, capa real alta, cetro)
  | 'bot'        // IA / Autômato (cabeça monitor CRT com olhos ciano brilhantes, antenas, farol)
  | 'rebel'      // Anarquista / Manifestante (bandana com faixas, bolsa, tocha/estandarte)
  | 'tycoon';    // Capitalista / Mercador (cartola alta, bigodão, monóculo, maleta dourada)

export const ALL_ARCHETYPES: readonly CharacterArchetype[] = [
  'miner',
  'brute',
  'warden',
  'supervisor',
  'monarch',
  'bot',
  'rebel',
  'tycoon',
];

export function hexToRgb(hex: string): RGB {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

export function mixRgb(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Tonalidade de laje conquistada no padrão MustacheAI (garante brilho legível mesmo para facções escuras). */
export function arenaSlabTint(hex: string, lift = 0.08): THREE.Color {
  const c = new THREE.Color(hex);
  // Garante contraste mínimo de luminância (evita lajes quase pretas em facções escuras como Anarquistas/Clã)
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  if (hsl.l < 0.46) {
    c.setHSL(hsl.h, Math.min(0.75, Math.max(hsl.s, 0.36)), 0.48 + (hsl.l / 0.46) * 0.12);
  }
  return new THREE.Color(
    Math.min(1, 0.22 + 0.69 * c.r + lift),
    Math.min(1, 0.20 + 0.67 * c.g + lift),
    Math.min(1, 0.16 + 0.67 * c.b + lift),
  );
}

/** Cor vibrante de uniforme/telhado (levanta facções muito escuras para que silhuetas nunca virem massa preta). */
export function vividTeamColor(hex: string): THREE.Color {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  if (hsl.l < 0.44) {
    c.setHSL(hsl.h, Math.min(0.82, Math.max(hsl.s, 0.42)), 0.46 + (hsl.l / 0.44) * 0.12);
  }
  return c;
}

// ---------------- Construtor 3D Low-Poly Facetado (port fiel de formas.mjs + render.mjs) ----------------

export class LowPolyBuilder {
  private pos: number[] = [];
  private norm: number[] = [];
  private uv: number[] = [];
  private col: number[] = [];
  private unlit: number[] = [];
  private team: number[] = [];

  private pushVert(
    p: readonly [number, number, number],
    n: readonly [number, number, number],
    u: number,
    v: number,
    color: RGB,
    isUnlit: number,
    teamMask: number,
  ): void {
    this.pos.push(p[0], p[1], p[2]);
    this.norm.push(n[0], n[1], n[2]);
    this.uv.push(u, v);
    this.col.push(color[0], color[1], color[2]);
    this.unlit.push(isUnlit);
    this.team.push(teamMask);
  }

  public quad(
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    d: readonly [number, number, number],
    color: RGB,
    opts: { unlit?: number; team?: number; u?: number; v?: number } = {},
  ): void {
    const lx = b[0] - a[0], ly = b[1] - a[1], lz = b[2] - a[2];
    const mx = c[0] - a[0], my = c[1] - a[1], mz = c[2] - a[2];
    let nx = ly * mz - lz * my;
    let ny = lz * mx - lx * mz;
    let nz = lx * my - ly * mx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;
    const n: [number, number, number] = [nx, ny, nz];
    const u = opts.u ?? 1;
    const v = opts.v ?? 1;
    const ul = opts.unlit ?? 0;
    const tm = opts.team ?? 0;

    this.pushVert(a, n, 0, 0, color, ul, tm);
    this.pushVert(b, n, u, 0, color, ul, tm);
    this.pushVert(c, n, u, v, color, ul, tm);

    this.pushVert(a, n, 0, 0, color, ul, tm);
    this.pushVert(c, n, u, v, color, ul, tm);
    this.pushVert(d, n, 0, v, color, ul, tm);
  }

  public tri(
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    color: RGB,
    opts: { unlit?: number; team?: number } = {},
  ): void {
    const lx = b[0] - a[0], ly = b[1] - a[1], lz = b[2] - a[2];
    const mx = c[0] - a[0], my = c[1] - a[1], mz = c[2] - a[2];
    let nx = ly * mz - lz * my;
    let ny = lz * mx - lx * mz;
    let nz = lx * my - ly * mx;
    const len = Math.hypot(nx, ny, nz) || 1;
    const n: [number, number, number] = [nx / len, ny / len, nz / len];
    const ul = opts.unlit ?? 0;
    const tm = opts.team ?? 0;
    this.pushVert(a, n, 0, 0, color, ul, tm);
    this.pushVert(b, n, 1, 0, color, ul, tm);
    this.pushVert(c, n, 0.5, 1, color, ul, tm);
  }

  /** Caixa facetada apoiada em y (base em y, topo em y + h). */
  public box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: RGB,
    opts: { unlit?: number; team?: number; u?: number; v?: number; bottom?: boolean } = {},
  ): void {
    const l = x - w / 2, r = x + w / 2;
    const b = y, t = y + h;
    const n = z - d / 2, f = z + d / 2;
    this.quad([l, t, f], [r, t, f], [r, t, n], [l, t, n], color, opts);
    this.quad([l, b, f], [r, b, f], [r, t, f], [l, t, f], color, opts);
    this.quad([r, b, n], [l, b, n], [l, t, n], [r, t, n], color, opts);
    this.quad([l, b, n], [l, b, f], [l, t, f], [l, t, n], color, opts);
    this.quad([r, b, f], [r, b, n], [r, t, n], [r, t, f], color, opts);
    if (opts.bottom) {
      this.quad([l, b, n], [r, b, n], [r, b, f], [l, b, f], color, opts);
    }
  }

  /** Tronco/prisma facetado (equivalente direto ao `m.tronco` do MustacheAI). */
  public prism(
    x: number,
    y: number,
    z: number,
    rx: number,
    rz: number,
    wx: number,
    wz: number,
    h: number,
    color: RGB,
    opts: { sides?: number; tiltZ?: number; unlit?: number; team?: number; capBottom?: boolean; rotY?: number } = {},
  ): void {
    const sides = opts.sides ?? 8;
    const tiltZ = opts.tiltZ ?? 0;
    const rotY = opts.rotY ?? 0;
    const cT = Math.cos(tiltZ);
    const sT = Math.sin(tiltZ);
    const rot = (px: number, py: number, pz: number): [number, number, number] => {
      if (!tiltZ) return [x + px, y + py, z + pz];
      return [x + px * cT - py * sT, y + px * sT + py * cT, z + pz];
    };
    const topCenter = rot(0, h, 0);
    const botCenter = rot(0, 0, 0);
    for (let i = 0; i < sides; i++) {
      const a = rotY + (Math.PI * 2 * i) / sides;
      const b = rotY + (Math.PI * 2 * (i + 1)) / sides;
      const A = rot(rx * Math.cos(a), 0, rz * Math.sin(a));
      const B = rot(rx * Math.cos(b), 0, rz * Math.sin(b));
      const D = rot(wx * Math.cos(a), h, wz * Math.sin(a));
      const E = rot(wx * Math.cos(b), h, wz * Math.sin(b));
      this.quad(B, A, D, E, color, opts);
      if (wx > 0.002 || wz > 0.002) this.tri(topCenter, E, D, color, opts);
      if (opts.capBottom && (rx > 0.002 || rz > 0.002)) this.tri(botCenter, A, B, color, opts);
    }
  }

  /** Cone/haste afunilada de `a` até `b` (equivalente ao `fuso` de `formas.mjs`). */
  public taper(
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    r0: number,
    r1: number,
    color: RGB,
    opts: { sides?: number; unlit?: number; team?: number } = {},
  ): void {
    const sides = opts.sides ?? 6;
    const vx = b[0] - a[0], vy = b[1] - a[1], vz = b[2] - a[2];
    const len = Math.hypot(vx, vy, vz);
    if (len < 1e-5) return;
    const ux = vx / len, uy = vy / len, uz = vz / len;
    const ref: [number, number, number] = Math.abs(uy) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let xx = ref[1] * uz - ref[2] * uy;
    let xy = ref[2] * ux - ref[0] * uz;
    let xz = ref[0] * uy - ref[1] * ux;
    const xl = Math.hypot(xx, xy, xz) || 1;
    xx /= xl; xy /= xl; xz /= xl;
    const zx = uy * xz - uz * xy;
    const zy = uz * xx - ux * xz;
    const zz = ux * xy - uy * xx;

    const pt = (o: readonly [number, number, number], r: number, ang: number): [number, number, number] => {
      const ca = Math.cos(ang) * r;
      const sa = Math.sin(ang) * r;
      return [o[0] + xx * ca + zx * sa, o[1] + xy * ca + zy * sa, o[2] + xz * ca + zz * sa];
    };

    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      this.quad(pt(a, r0, a1), pt(a, r0, a0), pt(b, r1, a0), pt(b, r1, a1), color, opts);
      if (r1 > 0.004) this.tri(b, pt(b, r1, a1), pt(b, r1, a0), color, opts);
      if (r0 > 0.004) this.tri(a, pt(a, r0, a0), pt(a, r0, a1), color, opts);
    }
  }

  /** Corrente articulada de fusos (chifres, picaretas, galhadas, foices). */
  public chain(
    pts: ReadonlyArray<readonly [number, number, number]>,
    radii: readonly number[],
    color: RGB,
    opts: { sides?: number; unlit?: number; team?: number } = {},
  ): void {
    for (let i = 0; i < pts.length - 1; i++) {
      this.taper(pts[i], pts[i + 1], radii[i], radii[i + 1], color, opts);
    }
  }

  /** Lâmina facetada em losango (machado, alabarda, espada). */
  public blade(
    base: readonly [number, number, number],
    tip: readonly [number, number, number],
    side: readonly [number, number, number],
    width: number,
    thickness: number,
    color: RGB,
    opts: { unlit?: number; team?: number } = {},
  ): void {
    const mid: [number, number, number] = [
      base[0] + (tip[0] - base[0]) * 0.34,
      base[1] + (tip[1] - base[1]) * 0.34,
      base[2] + (tip[2] - base[2]) * 0.34,
    ];
    const dx = tip[0] - base[0], dy = tip[1] - base[1], dz = tip[2] - base[2];
    const dl = Math.hypot(dx, dy, dz) || 1;
    const ux = dx / dl, uy = dy / dl, uz = dz / dl;
    let nx = uy * side[2] - uz * side[1];
    let ny = uz * side[0] - ux * side[2];
    let nz = ux * side[1] - uy * side[0];
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;

    const L: [number, number, number] = [mid[0] + side[0] * width, mid[1] + side[1] * width, mid[2] + side[2] * width];
    const R: [number, number, number] = [mid[0] - side[0] * width, mid[1] - side[1] * width, mid[2] - side[2] * width];
    const F: [number, number, number] = [mid[0] + nx * thickness, mid[1] + ny * thickness, mid[2] + nz * thickness];
    const B: [number, number, number] = [mid[0] - nx * thickness, mid[1] - ny * thickness, mid[2] - nz * thickness];
    for (const [p, q] of [[L, F], [F, R], [R, B], [B, L]] as const) {
      this.tri(tip, p, q, color, opts);
      this.tri(base, q, p, color, opts);
    }
  }

  /** Desloca todos os vértices acumulados por (-px, -py, -pz) para fixar o pivô de articulação na origem. */
  public translate(dx: number, dy: number, dz: number): void {
    for (let i = 0; i < this.pos.length; i += 3) {
      this.pos[i] += dx;
      this.pos[i + 1] += dy;
      this.pos[i + 2] += dz;
    }
  }

  public toGeometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.norm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aUnlit', new THREE.Float32BufferAttribute(this.unlit, 1));
    g.setAttribute('aTeam', new THREE.Float32BufferAttribute(this.team, 1));
    return g;
  }
}

// ---------------- Textura Procedural Nítida de Laje (idêntica às camadas 2/3 do MustacheAI) ----------------

function makeTexRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Gera a laje arquitetônica 64×64 estilo MustacheAI:
 * borda chanfrada escura, 4 rebites de canto com pixel de brilho, micro-riscos e trinca discreta.
 * Funciona em Browser e Node (DataTexture puro, zero dependência de DOM Canvas).
 */
export function createArenaSlabTexture(seed = 31125): THREE.DataTexture {
  const TAM = 64;
  const data = new Uint8Array(TAM * TAM * 4);
  const rng = makeTexRng(seed);
  const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);

  const put = (x: number, y: number, r: number, g: number, b: number) => {
    if (x < 0 || x >= TAM || y < 0 || y >= TAM) return;
    const off = (y * TAM + x) * 4;
    data[off] = clamp255(r);
    data[off + 1] = clamp255(g);
    data[off + 2] = clamp255(b);
    data[off + 3] = 255;
  };

  const line = (x0: number, y0: number, x1: number, y1: number, rgb: [number, number, number]) => {
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    let x = x0;
    let y = y0;
    for (let k = 0; k < 128; k++) {
      put(x, y, rgb[0], rgb[1], rgb[2]);
      if (x === x1 && y === y1) break;
      const e2 = 2 * err;
      if (e2 > -dy) { err -= dy; x += sx; }
      if (e2 < dx) { err += dx; y += sy; }
    }
  };

  const rect = (x0: number, y0: number, x1: number, y1: number, rgb: [number, number, number]) => {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) put(x, y, rgb[0], rgb[1], rgb[2]);
    }
  };

  // Nuvem suave 9×9 interpolada (mesma receita de render.mjs)
  const cloud = new Float32Array(9 * 9);
  for (let i = 0; i < cloud.length; i++) cloud[i] = 65 + rng() * 150;

  for (let y = 0; y < TAM; y++) {
    const fy = (y / (TAM - 1)) * 8;
    const y0 = Math.floor(fy), y1 = Math.min(8, y0 + 1), ty = fy - y0;
    for (let x = 0; x < TAM; x++) {
      const fx = (x / (TAM - 1)) * 8;
      const x0 = Math.floor(fx), x1 = Math.min(8, x0 + 1), tx = fx - x0;
      const c =
        (cloud[y0 * 9 + x0] * (1 - tx) + cloud[y0 * 9 + x1] * tx) * (1 - ty) +
        (cloud[y1 * 9 + x0] * (1 - tx) + cloud[y1 * 9 + x1] * tx) * ty;
      let v = 220 + (c - 140) * 0.22 + (rng() - 0.5) * 18;
      const edge = Math.min(x, y, 63 - x, 63 - y);
      v -= Math.max(0, 3 - edge) * 17;
      put(x, y, v, v * 0.99, v * 0.96);
    }
  }

  // Micro-riscos de desgaste na laje
  const scratches: Array<[number, number, number]> = [
    [164, 155, 134],
    [198, 190, 170],
    [126, 122, 110],
    [176, 160, 134],
  ];
  for (let k = 0; k < 34; k++) {
    const x = Math.floor(rng() * 64);
    const y = Math.floor(rng() * 64);
    const dx = 2 + Math.floor(rng() * 4);
    const dy = Math.floor(rng() * 4) - 2;
    line(x, y, x + dx, y + dy, scratches[Math.floor(rng() * scratches.length)]);
  }

  // 4 rebites chanfrados nos cantos + pequena junção gravada
  const rivet: [number, number, number] = [112, 110, 96];
  const glint: [number, number, number] = [230, 224, 200];
  for (const [rx, ry] of [[5, 5], [58, 58], [58, 5], [5, 58]]) {
    rect(rx - 1, ry - 1, rx + 1, ry + 1, rivet);
    put(rx - 1, ry + 1, glint[0], glint[1], glint[2]);
  }
  line(0, 39, 6, 36, [144, 136, 122]);
  line(6, 36, 12, 33, [144, 136, 122]);
  line(14, 56, 28, 56, [164, 160, 142]);
  line(14, 55, 26, 55, [224, 218, 196]);

  const tex = new THREE.DataTexture(data, TAM, TAM, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

// ---------------- Shader MustacheAI (cor chapada por face + aro nos atores + acabamento limpo) ----------------

export interface ArenaMaterialOptions {
  slabMap?: THREE.Texture | null;
  uvScale?: number;
  isActor?: boolean;
  fogColor?: string;
  fogNear?: number;
  fogFar?: number;
  /** Permite colorir lajes ou partes com `aTeam > 0` via `instanceColor` do InstancedMesh. */
  useInstanceColor?: boolean;
  /**
   * true = multiplica a malha inteira por `instanceColor` (para lajes/terreno).
   * false (padrão) = aplica `instanceColor` APENAS nas faces marcadas com `aTeam > 0`,
   * mantendo pele, barba branca, aço, ouro, paredes creme e visores com suas cores literais!
   */
  tintAll?: boolean;
  /** 1 = tom Bosque (frio/nórdico limpo), 0 = tom neutro/arquitetônico. */
  bosqueTone?: number;
}

export function createArenaMaterial(opts: ArenaMaterialOptions = {}): THREE.ShaderMaterial {
  const fogCol = new THREE.Color(opts.fogColor ?? '#8da4b5');
  return new THREE.ShaderMaterial({
    uniforms: {
      uSlabMap: { value: opts.slabMap ?? null },
      uUseSlab: { value: opts.slabMap ? 1.0 : 0.0 },
      uUvScale: { value: opts.uvScale ?? 1.0 },
      uIsActor: { value: opts.isActor ? 1.0 : 0.0 },
      uUseInstColor: { value: opts.useInstanceColor ? 1.0 : 0.0 },
      uTintAll: { value: opts.tintAll ? 1.0 : 0.0 },
      uBosqueTone: { value: opts.bosqueTone ?? 1.0 },
      uFogColor: { value: fogCol },
      uFogNear: { value: opts.fogNear ?? 34.0 },
      uFogFar: { value: opts.fogFar ?? 115.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aUnlit;
      attribute float aTeam;
      varying vec3 vNormalW;
      varying vec3 vColor;
      varying vec2 vUv;
      varying float vUnlit;
      varying float vDist;
      uniform float uUseInstColor;
      uniform float uTintAll;

      void main() {
        vUv = uv;
        vUnlit = aUnlit;

        vec3 baseCol = color;
        #ifdef USE_INSTANCING_COLOR
          if (uUseInstColor > 0.5) {
            if (aTeam > 0.05) {
              // aTeam controla o papel da cor da equipe naquela peça do boneco/prédio:
              // ~1.0 = cor principal do time, ~0.55 = versão escura (calça/bainha), ~1.3 = destaque claro
              vec3 teamTint = instanceColor;
              if (aTeam < 0.75) {
                baseCol = teamTint * (0.48 + aTeam * 0.42);
              } else if (aTeam > 1.15) {
                baseCol = mix(teamTint, vec3(1.0, 0.98, 0.94), 0.36);
              } else {
                baseCol = teamTint;
              }
            } else if (uTintAll > 0.5) {
              baseCol = color * instanceColor;
            }
          }
        #endif
        vColor = baseCol;

        vec4 localPos = vec4(position, 1.0);
        vec3 localNorm = normal;
        #ifdef USE_INSTANCING
          localPos = instanceMatrix * localPos;
          localNorm = mat3(instanceMatrix) * localNorm;
        #endif
        vec4 worldPos = modelMatrix * localPos;
        vNormalW = normalize(mat3(modelMatrix) * localNorm);
        vec4 mvPos = viewMatrix * worldPos;
        vDist = -mvPos.z;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uSlabMap;
      uniform float uUseSlab;
      uniform float uUvScale;
      uniform float uIsActor;
      uniform float uBosqueTone;
      uniform vec3 uFogColor;
      uniform float uFogNear;
      uniform float uFogFar;

      varying vec3 vNormalW;
      varying vec3 vColor;
      varying vec2 vUv;
      varying float vUnlit;
      varying float vDist;

      vec3 finishColor(vec3 c) {
        float lum = dot(c, vec3(0.299, 0.587, 0.114));
        if (uBosqueTone > 0.5) {
          c = mix(c, lum * vec3(0.84, 0.95, 1.06), 0.14) * vec3(0.97, 0.99, 1.03);
        }
        c = clamp(c, 0.0, 1.0);
        // Curva S limpa do MustacheAI: destaca planos sem brilho artificial nem bloom
        return mix(c, c * c * (3.0 - 2.0 * c), 0.24);
      }

      void main() {
        if (vUnlit > 0.5) {
          gl_FragColor = vec4(finishColor(vColor), 1.0);
          return;
        }
        vec3 tex = uUseSlab > 0.5 ? texture2D(uSlabMap, vUv * uUvScale).rgb : vec3(1.0);
        vec3 n = normalize(vNormalW);
        // Sol único alto à esquerda (idêntico ao FS_SRC de render.mjs)
        vec3 solDir = normalize(vec3(-4.0, 9.0, 4.0));
        float ndl = max(dot(n, solDir), 0.0);
        vec3 luz = vec3(0.45, 0.49, 0.54) + vec3(0.64, 0.68, 0.66) * ndl;
        vec3 cor = tex * vColor * luz;
        // Rebote frio nas faces em sombra (dá volume arquitetônico sem sujar cor)
        cor += vec3(0.024, 0.044, 0.056) * (1.0 - ndl);

        if (uIsActor > 0.5) {
          // Levantamento sutil de cor + aro de luz atrás das peças (separa silhueta sobre lajes)
          cor += vColor * 0.13;
          vec3 eyeDir = normalize(vec3(0.06, 0.74, 0.66));
          float rim = pow(1.0 - max(dot(n, eyeDir), 0.0), 2.6);
          cor += rim * vec3(0.26, 0.36, 0.46) * 0.52;
        }

        float fogT = clamp((vDist - uFogNear) / max(1.0, uFogFar - uFogNear), 0.0, 0.32);
        cor = mix(cor, uFogColor, fogT);
        gl_FragColor = vec4(finishColor(cor), 1.0);
      }
    `,
    vertexColors: true,
    toneMapped: false,
  });
}

// ---------------- Disco de Sombra de Contato (12 lados, zero acne de shadow map) ----------------

export function createContactShadowDiscGeo(): THREE.BufferGeometry {
  const g = new THREE.CircleGeometry(0.5, 12);
  g.rotateX(-Math.PI / 2);
  return g;
}

export function createContactShadowMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.06, 0.09, 0.11),
    transparent: true,
    opacity: 0.48,
    depthWrite: false,
    toneMapped: false,
  });
}

// ---------------- Entorno Bosque da Vigília (Pinheiros 3-cones, Arbustos, Animais Low-Poly) ----------------

const C_BARK: RGB = [0.34, 0.24, 0.17];
const C_PINE: RGB = [0.24, 0.39, 0.31];
const C_PINE_LIGHT: RGB = [0.31, 0.46, 0.36];
const C_SNOW: RGB = [0.80, 0.86, 0.91];
const C_FROST: RGB = [0.64, 0.74, 0.80];
const C_BERRY_RUBY: RGB = [0.94, 0.20, 0.26];
const C_BERRY_ORANGE: RGB = [0.98, 0.38, 0.22];
const C_ICE_POND: RGB = [0.38, 0.53, 0.67];
const C_ICE_GLINT: RGB = [0.53, 0.68, 0.79];

/** Pinheiro em 3 cones facetados com capa de neve (marca registrada do Bosque da Vigília). */
export function buildBosquePine(b: LowPolyBuilder, x: number, y: number, z: number, h: number): void {
  b.prism(x, y, z, 0.18, 0.20, 0.13, 0.13, h * 0.52, C_BARK, { sides: 6 });
  for (let k = 0; k < 3; k++) {
    const r = h * (0.29 - 0.055 * k);
    const py = y + h * (0.16 + 0.21 * k);
    b.prism(x, py, z, r, r, 0.02, 0.02, h * 0.44, k === 1 ? C_PINE_LIGHT : C_PINE, { sides: 6 });
    b.prism(x, py + h * 0.12, z, r * 0.77, r * 0.77, 0.012, 0.012, h * 0.33, k === 0 ? C_FROST : C_SNOW, { sides: 6 });
  }
}

/** Arbusto low-poly com bagas cúbicas vermelhas nítidas. */
export function buildBerryBush(b: LowPolyBuilder, x: number, y: number, z: number, scale = 1, variant = 0): void {
  const leaf = variant % 2 === 0 ? C_PINE_LIGHT : C_PINE;
  const berry = variant % 2 === 0 ? C_BERRY_RUBY : C_BERRY_ORANGE;
  b.prism(x, y, z, 0.44 * scale, 0.40 * scale, 0.32 * scale, 0.28 * scale, 0.44 * scale, leaf, { sides: 6 });
  b.prism(x - 0.22 * scale, y, z + 0.12 * scale, 0.28 * scale, 0.26 * scale, 0.18 * scale, 0.18 * scale, 0.32 * scale, C_PINE, { sides: 6 });
  b.prism(x + 0.24 * scale, y, z - 0.10 * scale, 0.29 * scale, 0.27 * scale, 0.20 * scale, 0.18 * scale, 0.35 * scale, C_PINE_LIGHT, { sides: 6 });
  b.prism(x - 0.06 * scale, y + 0.37 * scale, z - 0.06 * scale, 0.26 * scale, 0.23 * scale, 0.18 * scale, 0.16 * scale, 0.075 * scale, C_SNOW, { sides: 6 });
  const pts: Array<[number, number, number]> = [
    [-0.22, 0.31, 0.19],
    [0.04, 0.43, 0.22],
    [0.24, 0.33, 0.12],
    [-0.10, 0.40, -0.14],
    [0.16, 0.38, -0.16],
  ];
  pts.forEach(([bx, by, bz], i) => {
    b.box(x + bx * scale, y + by * scale, z + bz * scale, 0.10 * scale, 0.10 * scale, 0.10 * scale, i % 2 === 0 ? berry : C_BERRY_ORANGE, { unlit: 1 });
  });
}

/** Mancha de gelo / lagoa congelada facetada (com degraus em Y para zero z-fighting). */
export function buildGlacialPond(b: LowPolyBuilder, x: number, y: number, z: number, rx: number, rz: number): void {
  b.prism(x, y, z, rx + 0.28, rz + 0.22, (rx + 0.28) * 0.9, (rz + 0.22) * 0.9, 0.025, C_SNOW, { sides: 7 });
  b.prism(x, y + 0.026, z, rx, rz, rx * 0.92, rz * 0.92, 0.024, C_ICE_POND, { sides: 7 });
  b.prism(x + rx * 0.22, y + 0.052, z - rz * 0.18, rx * 0.5, rz * 0.42, rx * 0.44, rz * 0.38, 0.022, C_ICE_GLINT, { sides: 7 });
}

function rot2(lx: number, lz: number, c: number, s: number): [number, number] {
  return [lx * c + lz * s, -lx * s + lz * c];
}

/** Cervo low-poly do Bosque. */
export function buildLowPolyDeer(b: LowPolyBuilder, x: number, y: number, z: number, ang: number, antlers = true): void {
  const c = Math.cos(ang), s = Math.sin(ang);
  const pt = (lx: number, ly: number, lz: number): [number, number, number] => {
    const [rx, rz] = rot2(lx, lz, c, s);
    return [x + rx, y + ly, z + rz];
  };
  const fur: RGB = [0.58, 0.40, 0.26];
  const cream: RGB = [0.86, 0.80, 0.68];
  const dark: RGB = [0.20, 0.15, 0.12];
  for (const [lx, lz] of [[-0.16, -0.28], [0.16, -0.28], [-0.15, 0.26], [0.15, 0.26]]) {
    b.taper(pt(lx, 0, lz), pt(lx, 0.62, lz), 0.052, 0.048, fur, { sides: 5 });
  }
  b.taper(pt(0, 0.64, -0.34), pt(0, 0.67, 0.34), 0.21, 0.20, fur, { sides: 6 });
  const [tx, tz] = rot2(0, -0.42, c, s);
  b.box(x + tx, y + 0.66, z + tz, 0.12, 0.14, 0.12, cream);
  b.taper(pt(0, 0.70, 0.26), pt(0, 1.12, 0.44), 0.11, 0.095, fur, { sides: 6 });
  b.taper(pt(0, 1.12, 0.36), pt(0, 1.07, 0.66), 0.10, 0.075, fur, { sides: 6 });
  const [fx, fz] = rot2(0, 0.68, c, s);
  b.box(x + fx, y + 1.02, z + fz, 0.09, 0.08, 0.08, dark);
  for (const side of [-1, 1]) {
    b.taper(pt(side * 0.07, 1.18, 0.38), pt(side * 0.19, 1.32, 0.32), 0.038, 0.02, fur, { sides: 4 });
    if (antlers) {
      b.taper(pt(side * 0.06, 1.20, 0.42), pt(side * 0.24, 1.58, 0.36), 0.032, 0.022, cream, { sides: 5 });
      b.taper(pt(side * 0.16, 1.40, 0.40), pt(side * 0.34, 1.50, 0.50), 0.024, 0.014, cream, { sides: 4 });
    }
  }
}

/** Raposa laranja low-poly do Bosque. */
export function buildLowPolyFox(b: LowPolyBuilder, x: number, y: number, z: number, ang: number): void {
  const c = Math.cos(ang), s = Math.sin(ang);
  const pt = (lx: number, ly: number, lz: number): [number, number, number] => {
    const [rx, rz] = rot2(lx, lz, c, s);
    return [x + rx, y + ly, z + rz];
  };
  const orange: RGB = [0.87, 0.40, 0.16];
  const white: RGB = [0.94, 0.90, 0.82];
  const paw: RGB = [0.18, 0.14, 0.13];
  for (const [lx, lz] of [[-0.11, -0.18], [0.11, -0.18], [-0.11, 0.18], [0.11, 0.18]]) {
    b.taper(pt(lx, 0, lz), pt(lx, 0.28, lz), 0.042, 0.038, paw, { sides: 5 });
  }
  b.taper(pt(0, 0.30, -0.24), pt(0, 0.32, 0.24), 0.145, 0.14, orange, { sides: 6 });
  b.taper(pt(0, 0.33, 0.16), pt(0, 0.48, 0.30), 0.105, 0.09, white, { sides: 5 });
  b.taper(pt(0, 0.48, 0.24), pt(0, 0.44, 0.52), 0.09, 0.05, orange, { sides: 5 });
  for (const side of [-1, 1]) {
    b.taper(pt(side * 0.07, 0.54, 0.28), pt(side * 0.11, 0.72, 0.26), 0.036, 0.015, orange, { sides: 4 });
  }
  b.taper(pt(0, 0.32, -0.22), pt(0.06, 0.42, -0.56), 0.095, 0.085, orange, { sides: 6 });
  b.taper(pt(0.06, 0.42, -0.52), pt(0.09, 0.48, -0.70), 0.075, 0.025, white, { sides: 5 });
}

/** Coruja rechonchuda no toco com olhos dourados luminosos. */
export function buildLowPolyOwl(b: LowPolyBuilder, x: number, y: number, z: number): void {
  const body: RGB = [0.62, 0.54, 0.44];
  const chest: RGB = [0.87, 0.83, 0.73];
  const eye: RGB = [0.98, 0.82, 0.22];
  const beak: RGB = [0.85, 0.56, 0.16];
  b.prism(x, y, z, 0.28, 0.26, 0.23, 0.23, 0.48, C_BARK, { sides: 7 });
  b.prism(x, y + 0.46, z, 0.20, 0.18, 0.16, 0.15, 0.36, body, { sides: 7 });
  b.box(x, y + 0.52, z + 0.13, 0.18, 0.22, 0.06, chest);
  b.prism(x, y + 0.80, z, 0.16, 0.15, 0.13, 0.12, 0.19, body, { sides: 7 });
  for (const side of [-1, 1]) {
    b.box(x + side * 0.068, y + 0.86, z + 0.13, 0.065, 0.065, 0.04, eye, { unlit: 1 });
    b.taper([x + side * 0.09, y + 0.96, z], [x + side * 0.14, y + 1.08, z - 0.02], 0.028, 0.015, body, { sides: 4 });
  }
  b.box(x, y + 0.82, z + 0.14, 0.05, 0.05, 0.06, beak);
}

// ---------------- 8 Personagens Esculpidos em 3D Low-Poly Estilo MustacheAI ----------------

export interface ArticulatedRig {
  body: THREE.BufferGeometry;
  leftLeg: THREE.BufferGeometry;
  rightLeg: THREE.BufferGeometry;
  leftArm: THREE.BufferGeometry;
  rightArm: THREE.BufferGeometry;
  hipPivot: readonly [number, number, number];
  shoulderPivot: readonly [number, number, number];
}

const C_BLACK: RGB = [0.07, 0.07, 0.08];
const C_CHARCOAL: RGB = [0.18, 0.20, 0.23];
const C_BOOT: RGB = [0.24, 0.18, 0.14];
const C_SKIN: RGB = [0.93, 0.72, 0.57];
const C_NOSE: RGB = [0.95, 0.56, 0.46];
const C_CREAM: RGB = [0.95, 0.91, 0.82];
const C_WHITE: RGB = [0.96, 0.96, 0.95];
const C_GOLD: RGB = [0.96, 0.76, 0.26];
const C_METAL: RGB = [0.76, 0.80, 0.85];
const C_IRON: RGB = [0.30, 0.34, 0.38];
const C_WOOD: RGB = [0.54, 0.35, 0.19];
const C_TEAM: RGB = [1, 1, 1]; // Tinted via aTeam = 1.0 (primary), 0.55 (dark), 1.3 (light)

/** Constrói pernas padrão robustas estilo MustacheAI (pivô no quadril y = hipY). */
function buildStandardLegs(
  hipX: number,
  hipY: number,
  bootColor: RGB,
  pantsTeam: number,
  pantsColor: RGB = C_TEAM,
): { leftLeg: THREE.BufferGeometry; rightLeg: THREE.BufferGeometry } {
  const mkLeg = (sign: -1 | 1): THREE.BufferGeometry => {
    const b = new LowPolyBuilder();
    const x = sign * hipX;
    // Bota robusta estilo Supervisor / Anão Jade
    b.box(x, 0.0, 0.05, 0.25, 0.18, 0.36, bootColor);
    b.prism(x, 0.16, 0, 0.13, 0.13, 0.14, 0.14, hipY - 0.14, pantsColor, { sides: 6, team: pantsTeam });
    b.translate(-x, -hipY, 0);
    return b.toGeometry();
  };
  return { leftLeg: mkLeg(-1), rightLeg: mkLeg(1) };
}

export function buildArchetypeRig(arch: CharacterArchetype): ArticulatedRig {
  const body = new LowPolyBuilder();
  const lArm = new LowPolyBuilder();
  const rArm = new LowPolyBuilder();
  let hipX = 0.16;
  const hipY = 0.40;
  let shX = 0.37;
  let shY = 0.98;
  let bootCol: RGB = C_BOOT;
  let pantsTeam = 0.55;
  let pantsCol: RGB = C_TEAM;

  if (arch === 'miner') {
    // Inspirado no Anão Jade do Bosque da Vigília: macacão colorido, camisa creme, barbona branca, gorro pontudo e picareta!
    body.prism(0, 0.36, 0, 0.39, 0.33, 0.41, 0.35, 0.34, C_TEAM, { sides: 8, team: 1 });
    body.prism(0, 0.68, 0, 0.39, 0.33, 0.33, 0.28, 0.34, C_CREAM, { sides: 8 });
    body.box(0, 0.64, 0.24, 0.38, 0.32, 0.10, C_TEAM, { team: 1 });
    body.prism(0, 0.62, 0, 0.43, 0.37, 0.43, 0.37, 0.09, C_BOOT, { sides: 8 });
    body.box(0, 0.61, 0.37, 0.15, 0.12, 0.05, C_GOLD);
    // Cabeça expressiva + barba em cunha + narigão + olhos nítidos
    body.prism(0, 1.00, 0.02, 0.25, 0.23, 0.25, 0.23, 0.30, C_SKIN, { sides: 8 });
    body.prism(0, 0.56, 0.20, 0.05, 0.04, 0.31, 0.16, 0.58, C_WHITE, { sides: 7 });
    body.box(0, 1.09, 0.27, 0.36, 0.09, 0.10, C_WHITE);
    body.box(0, 1.13, 0.31, 0.11, 0.10, 0.08, C_NOSE);
    for (const s of [-1, 1]) body.box(s * 0.10, 1.21, 0.25, 0.055, 0.055, 0.04, C_BLACK, { unlit: 1 });
    // Gorro pontudo dobrado com pompom creme
    body.prism(0, 1.26, 0, 0.29, 0.27, 0.29, 0.27, 0.11, C_CREAM, { sides: 8 });
    body.prism(0, 1.36, 0, 0.27, 0.25, 0.03, 0.03, 0.78, C_TEAM, { sides: 8, tiltZ: 0.46, team: 1 });
    body.box(-0.36, 1.96, 0, 0.17, 0.17, 0.17, C_CREAM);

    // Braço esquerdo com luva
    lArm.taper([-shX, shY, 0], [-0.46, 0.70, 0.08], 0.11, 0.10, C_CREAM, { sides: 6 });
    lArm.box(-0.47, 0.56, 0.09, 0.18, 0.17, 0.18, C_BOOT);
    // Braço direito segurando grande picareta de metal em diagonal
    rArm.taper([shX, shY, 0], [0.42, 0.76, 0.24], 0.11, 0.10, C_CREAM, { sides: 6 });
    rArm.box(0.42, 0.64, 0.28, 0.18, 0.17, 0.18, C_BOOT);
    rArm.taper([-0.04, 0.38, 0.40], [0.64, 1.72, 0.14], 0.055, 0.05, C_WOOD, { sides: 6 });
    rArm.prism(0.64, 1.56, 0.14, 0.09, 0.09, 0.09, 0.09, 0.16, C_METAL, { sides: 6 });
    rArm.chain([[0.64, 1.68, 0.14], [0.92, 1.62, 0.14], [1.14, 1.44, 0.14]], [0.085, 0.06, 0.02], C_METAL, { sides: 5 });
    rArm.chain([[0.64, 1.68, 0.14], [0.36, 1.74, 0.14], [0.12, 1.62, 0.14]], [0.085, 0.06, 0.02], C_METAL, { sides: 5 });
  } else if (arch === 'brute') {
    // Inspirado na Lata Boxeadora + Guerreiro Cobre: tronco largo blindado, elmo com chifres, cara brava com dentes e machadão!
    shX = 0.44;
    shY = 1.02;
    bootCol = C_IRON;
    body.prism(0, 0.36, 0, 0.45, 0.38, 0.49, 0.42, 0.66, C_TEAM, { sides: 8, team: 1 });
    // Cinto metálico e ombreiras escuras
    body.prism(0, 0.52, 0, 0.49, 0.42, 0.49, 0.42, 0.12, C_IRON, { sides: 8 });
    body.box(0, 0.51, 0.41, 0.18, 0.14, 0.06, C_GOLD);
    for (const s of [-1, 1]) {
      body.prism(s * 0.42, 0.92, 0, 0.18, 0.18, 0.14, 0.14, 0.22, C_IRON, { sides: 6 });
    }
    // Cabeça larga + cara maligna/determinada (sobrancelhas em V + boca com dentes)
    body.prism(0, 1.02, 0.02, 0.32, 0.30, 0.31, 0.29, 0.38, C_SKIN, { sides: 8 });
    body.box(0, 1.06, 0.28, 0.34, 0.12, 0.08, C_BLACK, { unlit: 1 });
    for (let i = 0; i < 3; i++) {
      body.box(-0.10 + i * 0.10, 1.11, 0.32, 0.065, 0.055, 0.03, C_WHITE, { unlit: 1 });
    }
    for (const s of [-1, 1]) {
      body.box(s * 0.11, 1.24, 0.29, 0.07, 0.07, 0.04, C_BLACK, { unlit: 1 });
      body.taper([s * 0.03, 1.29, 0.32], [s * 0.22, 1.36, 0.28], 0.038, 0.03, C_BLACK, { sides: 4, unlit: 1 });
    }
    // Elmo de ferro com crista da facção e chifres curvos
    body.prism(0, 1.32, 0, 0.35, 0.33, 0.26, 0.24, 0.32, C_IRON, { sides: 8 });
    body.box(0, 1.48, 0.0, 0.12, 0.34, 0.46, C_TEAM, { team: 1 });
    for (const s of [-1, 1]) {
      body.chain(
        [[s * 0.28, 1.44, 0.02], [s * 0.56, 1.62, 0.04], [s * 0.60, 1.92, 0.12]],
        [0.075, 0.055, 0.018],
        C_CREAM,
        { sides: 5 },
      );
    }

    // Braço esquerdo com escudinho/manopla
    lArm.taper([-shX, shY, 0], [-0.52, 0.72, 0.12], 0.13, 0.12, C_TEAM, { sides: 6, team: 0.55 });
    lArm.box(-0.54, 0.58, 0.14, 0.22, 0.22, 0.22, C_IRON);
    // Braço direito segurando grande machado de batalha
    rArm.taper([shX, shY, 0], [0.50, 0.76, 0.22], 0.13, 0.12, C_TEAM, { sides: 6, team: 0.55 });
    rArm.box(0.50, 0.62, 0.26, 0.22, 0.22, 0.22, C_IRON);
    rArm.taper([0.52, 0.18, 0.28], [0.52, 1.95, 0.28], 0.058, 0.055, C_WOOD, { sides: 6 });
    rArm.blade([0.52, 1.54, 0.28], [1.06, 1.72, 0.28], [0, 1, 0], 0.30, 0.06, C_METAL);
    rArm.blade([0.52, 1.54, 0.28], [0.16, 1.72, 0.28], [0, 1, 0], 0.20, 0.05, C_METAL);
  } else if (arch === 'supervisor') {
    // Inspirado DIRETAMENTE no Supervisor da Fábrica de Enlatados: traje espacial/técnico com enorme visor escuro, crachá e bastão!
    shX = 0.40;
    shY = 0.96;
    bootCol = C_CHARCOAL;
    body.prism(0, 0.36, 0, 0.42, 0.35, 0.40, 0.34, 0.64, C_TEAM, { sides: 8, team: 1 });
    // Cinto escuro + fivela + crachá branco nítido no peito!
    body.prism(0, 0.46, 0, 0.44, 0.37, 0.44, 0.37, 0.10, C_CHARCOAL, { sides: 8 });
    body.box(0, 0.45, 0.37, 0.16, 0.12, 0.05, C_METAL);
    body.box(0.16, 0.68, 0.36, 0.22, 0.24, 0.04, C_WHITE, { unlit: 1 });
    body.box(0.11, 0.74, 0.385, 0.07, 0.08, 0.02, C_CHARCOAL, { unlit: 1 });
    body.box(-0.14, 0.72, 0.35, 0.20, 0.12, 0.05, C_TEAM, { team: 0.55 });
    // Mochila de instrumentos atrás
    body.box(0, 0.52, -0.34, 0.44, 0.46, 0.22, C_TEAM, { team: 0.55 });
    body.box(0, 0.66, -0.46, 0.24, 0.16, 0.05, C_GOLD);
    // Capacete grande estilo Supervisor com visor escuro facetado + reflexo claro!
    body.prism(0, 1.00, 0, 0.36, 0.34, 0.34, 0.32, 0.52, C_TEAM, { sides: 8, team: 1 });
    body.prism(0, 1.50, 0, 0.34, 0.32, 0.22, 0.20, 0.16, C_TEAM, { sides: 8, team: 1.3 });
    // Moldura preta e vidro azul-ardósia do visor
    body.box(0, 1.08, 0.24, 0.56, 0.38, 0.22, C_CHARCOAL);
    body.box(0, 1.12, 0.33, 0.46, 0.28, 0.10, [0.16, 0.28, 0.36]);
    // Brilho angular no vidro (marca do Supervisor!)
    body.box(-0.08, 1.28, 0.39, 0.18, 0.06, 0.02, [0.58, 0.74, 0.84], { unlit: 1 });
    for (const s of [-1, 1]) body.box(s * 0.34, 1.14, 0.08, 0.12, 0.20, 0.18, C_CHARCOAL);

    lArm.taper([-shX, shY, 0], [-0.46, 0.68, 0.06], 0.11, 0.10, C_TEAM, { sides: 6, team: 1 });
    lArm.box(-0.46, 0.54, 0.07, 0.17, 0.16, 0.17, C_CHARCOAL);
    rArm.taper([shX, shY, 0], [0.46, 0.72, 0.18], 0.11, 0.10, C_TEAM, { sides: 6, team: 1 });
    rArm.box(0.46, 0.58, 0.20, 0.17, 0.16, 0.17, C_CHARCOAL);
    // Bastão medidor com bússola/farol dourado
    rArm.taper([0.48, 0.08, 0.22], [0.48, 1.98, 0.22], 0.052, 0.048, C_CHARCOAL, { sides: 6 });
    rArm.prism(0.48, 1.90, 0.22, 0.16, 0.16, 0.14, 0.14, 0.24, C_GOLD, { sides: 6 });
    rArm.box(0.48, 1.96, 0.32, 0.12, 0.12, 0.06, [0.58, 0.94, 1.0], { unlit: 1 });
  } else if (arch === 'warden') {
    // Guardião / Olho por Olho: túnica com capa de ombro, elmo encapuzado, olhos brilhantes, escudo e alabarda!
    shX = 0.36;
    shY = 1.02;
    bootCol = C_CHARCOAL;
    body.prism(0, 0.26, 0, 0.44, 0.38, 0.28, 0.24, 0.46, C_TEAM, { sides: 8, team: 0.55 });
    body.prism(0, 0.70, 0, 0.28, 0.24, 0.35, 0.29, 0.36, C_TEAM, { sides: 8, team: 1 });
    body.prism(0, 0.68, 0, 0.32, 0.28, 0.32, 0.28, 0.09, C_GOLD, { sides: 8 });
    body.box(0, 0.44, -0.26, 0.54, 0.64, 0.12, C_TEAM, { team: 0.55 });
    // Cabeça encapuzada + olhos agudos luminosos
    body.prism(0, 1.06, 0, 0.27, 0.27, 0.22, 0.22, 0.46, C_TEAM, { sides: 8, team: 1 });
    body.prism(0, 1.48, -0.02, 0.22, 0.22, 0.04, 0.04, 0.34, C_TEAM, { sides: 7, tiltZ: -0.25, team: 1 });
    body.box(0, 1.14, 0.21, 0.34, 0.24, 0.12, C_BLACK);
    for (const s of [-1, 1]) body.box(s * 0.09, 1.24, 0.28, 0.08, 0.045, 0.03, [0.98, 0.88, 0.34], { unlit: 1 });

    // Braço esquerdo com escudo heráldico facetado
    lArm.taper([-shX, shY, 0], [-0.46, 0.74, 0.16], 0.10, 0.09, C_TEAM, { sides: 6, team: 1 });
    lArm.box(-0.50, 0.50, 0.22, 0.10, 0.62, 0.44, C_IRON);
    lArm.box(-0.55, 0.56, 0.22, 0.04, 0.48, 0.32, C_TEAM, { team: 1 });
    lArm.box(-0.57, 0.74, 0.22, 0.03, 0.14, 0.14, C_GOLD);
    // Braço direito com alabarda alta
    rArm.taper([shX, shY, 0], [0.46, 0.76, 0.20], 0.10, 0.09, C_TEAM, { sides: 6, team: 1 });
    rArm.box(0.46, 0.64, 0.22, 0.15, 0.15, 0.15, C_CHARCOAL);
    rArm.taper([0.48, 0.06, 0.24], [0.48, 2.24, 0.24], 0.048, 0.044, C_WOOD, { sides: 6 });
    rArm.blade([0.48, 2.02, 0.24], [0.48, 2.52, 0.24], [1, 0, 0], 0.12, 0.04, C_METAL);
    rArm.blade([0.48, 1.88, 0.24], [0.92, 1.96, 0.24], [0, 1, 0], 0.22, 0.04, C_METAL);
  } else if (arch === 'monarch') {
    // Soberano / Clã / Feudal: manto real, gola alta, coroa dourada com joias e cetro alto!
    shX = 0.36;
    shY = 1.04;
    bootCol = C_CHARCOAL;
    body.prism(0, 0.18, 0, 0.50, 0.44, 0.28, 0.24, 0.60, C_TEAM, { sides: 8, team: 1 });
    body.prism(0, 0.16, 0, 0.52, 0.46, 0.50, 0.44, 0.10, C_GOLD, { sides: 8 });
    body.prism(0, 0.76, 0, 0.30, 0.26, 0.36, 0.30, 0.34, C_TEAM, { sides: 8, team: 1 });
    body.box(0, 0.32, -0.26, 0.62, 0.84, 0.14, C_CHARCOAL);
    body.box(0, 0.96, -0.22, 0.68, 0.30, 0.12, C_CREAM);
    body.box(0.06, 0.44, 0.31, 0.14, 0.52, 0.06, C_GOLD);
    // Cabeça + rosto austero + grande coroa dourada com pontas e rubi
    body.prism(0, 1.10, 0.02, 0.24, 0.22, 0.24, 0.22, 0.32, C_SKIN, { sides: 8 });
    for (const s of [-1, 1]) body.box(s * 0.08, 1.24, 0.24, 0.055, 0.045, 0.03, C_BLACK, { unlit: 1 });
    body.prism(0, 1.38, 0.02, 0.26, 0.24, 0.30, 0.28, 0.18, C_GOLD, { sides: 8 });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      body.prism(Math.cos(a) * 0.22, 1.54, 0.02 + Math.sin(a) * 0.20, 0.07, 0.07, 0.015, 0.015, 0.24, C_GOLD, { sides: 4 });
    }
    body.box(0, 1.44, 0.29, 0.09, 0.09, 0.05, C_BERRY_RUBY, { unlit: 1 });

    lArm.taper([-shX, shY, 0], [-0.46, 0.74, 0.08], 0.10, 0.09, C_TEAM, { sides: 6, team: 1 });
    lArm.box(-0.46, 0.62, 0.09, 0.14, 0.14, 0.14, C_SKIN);
    rArm.taper([shX, shY, 0], [0.46, 0.78, 0.18], 0.10, 0.09, C_TEAM, { sides: 6, team: 1 });
    rArm.box(0.46, 0.66, 0.20, 0.14, 0.14, 0.14, C_SKIN);
    rArm.taper([0.48, 0.08, 0.22], [0.48, 2.08, 0.22], 0.055, 0.05, C_GOLD, { sides: 6 });
    rArm.prism(0.48, 2.02, 0.22, 0.17, 0.17, 0.17, 0.17, 0.22, C_GOLD, { sides: 6 });
    rArm.box(0.48, 2.12, 0.36, 0.10, 0.10, 0.06, C_BERRY_RUBY, { unlit: 1 });
  } else if (arch === 'bot') {
    // Autômato IA: chassi industrial colorido + cabeça monitor CRT + olhos ciano brilhantes + antenas + farol!
    shX = 0.42;
    shY = 0.96;
    bootCol = C_IRON;
    pantsCol = C_IRON;
    pantsTeam = 0;
    body.box(0, 0.38, 0, 0.66, 0.64, 0.48, C_TEAM, { team: 1 });
    body.box(0, 0.56, 0.25, 0.36, 0.26, 0.05, C_CHARCOAL);
    body.box(0, 0.62, 0.28, 0.24, 0.12, 0.03, [0.36, 0.94, 1.0], { unlit: 1 });
    // Cabeça monitor CRT robusta
    body.box(0, 1.06, 0, 0.64, 0.52, 0.48, C_IRON);
    body.box(0, 1.13, 0.24, 0.50, 0.36, 0.06, [0.06, 0.10, 0.14]);
    for (const s of [-1, 1]) {
      body.box(s * 0.13, 1.26, 0.28, 0.11, 0.12, 0.03, [0.36, 0.96, 1.0], { unlit: 1 });
      body.taper([s * 0.20, 1.58, 0], [s * 0.26, 1.94, 0], 0.03, 0.022, C_METAL, { sides: 5 });
      body.box(s * 0.26, 1.92, 0, 0.10, 0.10, 0.10, [0.36, 0.96, 1.0], { unlit: 1 });
    }

    lArm.taper([-shX, shY, 0], [-0.48, 0.66, 0.06], 0.10, 0.09, C_IRON, { sides: 6 });
    lArm.box(-0.48, 0.52, 0.06, 0.18, 0.18, 0.18, C_TEAM, { team: 1 });
    rArm.taper([shX, shY, 0], [0.48, 0.70, 0.18], 0.10, 0.09, C_IRON, { sides: 6 });
    rArm.box(0.48, 0.56, 0.20, 0.18, 0.18, 0.18, C_TEAM, { team: 1 });
    rArm.taper([0.50, 0.12, 0.22], [0.50, 1.94, 0.22], 0.045, 0.045, C_METAL, { sides: 6 });
    rArm.prism(0.50, 1.90, 0.22, 0.16, 0.16, 0.02, 0.02, 0.28, [0.36, 0.96, 1.0], { sides: 6, unlit: 1 });
  } else if (arch === 'rebel') {
    // Anarquista / Comuna / Rebelde: bandana vibrante com faixas esvoaçantes, bolsa cruzada e tocha/estandarte!
    shX = 0.36;
    shY = 0.98;
    bootCol = C_BOOT;
    body.prism(0, 0.38, 0, 0.37, 0.31, 0.38, 0.32, 0.62, C_TEAM, { sides: 8, team: 1 });
    // Faixa transversal da bolsa
    body.taper([-0.30, 0.96, 0.24], [0.28, 0.44, 0.26], 0.055, 0.055, C_BOOT, { sides: 4 });
    body.box(0.30, 0.36, 0.02, 0.18, 0.24, 0.28, C_BOOT);
    // Cabeça + bandana na testa com duas fitas atrás
    body.prism(0, 1.00, 0.02, 0.25, 0.23, 0.25, 0.23, 0.36, C_SKIN, { sides: 8 });
    body.prism(0, 1.24, 0.02, 0.28, 0.26, 0.28, 0.26, 0.14, C_TEAM, { sides: 8, team: 1 });
    body.prism(0, 1.36, 0.0, 0.26, 0.24, 0.18, 0.16, 0.14, C_CHARCOAL, { sides: 7 });
    // Fitas da bandana esvoaçando para a direita (igual Lata Boxeadora!)
    body.chain([[0.24, 1.30, -0.06], [0.56, 1.34, -0.14], [0.80, 1.14, -0.22]], [0.065, 0.055, 0.02], C_TEAM, { sides: 4, team: 1 });
    body.chain([[0.24, 1.26, -0.10], [0.52, 1.18, -0.22], [0.68, 0.96, -0.28]], [0.055, 0.045, 0.018], C_TEAM, { sides: 4, team: 1.3 });
    for (const s of [-1, 1]) {
      body.box(s * 0.09, 1.16, 0.25, 0.055, 0.055, 0.04, C_BLACK, { unlit: 1 });
    }

    lArm.taper([-shX, shY, 0], [-0.46, 0.72, 0.08], 0.10, 0.09, C_TEAM, { sides: 6, team: 1 });
    lArm.box(-0.46, 0.60, 0.09, 0.14, 0.14, 0.14, C_SKIN);
    rArm.taper([shX, shY, 0], [0.46, 0.86, 0.20], 0.10, 0.09, C_TEAM, { sides: 6, team: 1 });
    rArm.box(0.46, 0.74, 0.22, 0.14, 0.14, 0.14, C_SKIN);
    // Tocha flamejante erguida
    rArm.taper([0.48, 0.56, 0.24], [0.48, 1.66, 0.24], 0.055, 0.075, C_WOOD, { sides: 6 });
    rArm.prism(0.48, 1.64, 0.24, 0.14, 0.14, 0.02, 0.02, 0.36, [1.0, 0.62, 0.18], { sides: 6, unlit: 1 });
    rArm.prism(0.48, 1.66, 0.24, 0.08, 0.08, 0.01, 0.01, 0.24, [1.0, 0.92, 0.42], { sides: 5, unlit: 1 });
  } else {
    // 'tycoon': Capitalista / Mercador — cartola alta com faixa dourada, bigodão Mustache, colete colorido e maleta dourada!
    shX = 0.38;
    shY = 0.98;
    bootCol = C_CHARCOAL;
    pantsCol = C_CHARCOAL;
    pantsTeam = 0;
    body.prism(0, 0.36, 0, 0.40, 0.34, 0.38, 0.32, 0.66, C_CHARCOAL, { sides: 8 });
    // Colete colorido e gravata
    body.box(0, 0.48, 0.27, 0.34, 0.50, 0.14, C_TEAM, { team: 1 });
    body.box(0, 0.66, 0.35, 0.09, 0.30, 0.03, C_GOLD);
    // Cabeça + bigodão icônico + monóculo dourado
    body.prism(0, 1.02, 0.02, 0.25, 0.23, 0.25, 0.23, 0.32, C_SKIN, { sides: 8 });
    body.box(0, 1.09, 0.27, 0.44, 0.09, 0.09, C_BOOT);
    body.box(0, 1.14, 0.29, 0.10, 0.09, 0.08, C_NOSE);
    for (const s of [-1, 1]) body.box(s * 0.09, 1.22, 0.25, 0.055, 0.055, 0.04, C_BLACK, { unlit: 1 });
    body.box(0.09, 1.22, 0.27, 0.11, 0.11, 0.02, C_GOLD, { unlit: 1 });
    // Cartola alta facetada com aba larga e faixa da facção/ouro
    body.prism(0, 1.32, 0.0, 0.42, 0.38, 0.42, 0.38, 0.06, C_CHARCOAL, { sides: 8 });
    body.prism(0, 1.38, 0.0, 0.27, 0.25, 0.29, 0.27, 0.10, C_TEAM, { sides: 8, team: 1 });
    body.prism(0, 1.48, 0.0, 0.28, 0.26, 0.32, 0.30, 0.44, C_CHARCOAL, { sides: 8 });

    // Braço esquerdo com maleta executiva dourada
    lArm.taper([-shX, shY, 0], [-0.46, 0.66, 0.06], 0.10, 0.09, C_CHARCOAL, { sides: 6 });
    lArm.box(-0.52, 0.22, 0.06, 0.14, 0.36, 0.48, C_WOOD);
    lArm.box(-0.52, 0.38, 0.06, 0.16, 0.06, 0.50, C_GOLD);
    // Braço direito com bengala de castão dourado
    rArm.taper([shX, shY, 0], [0.46, 0.72, 0.16], 0.10, 0.09, C_CHARCOAL, { sides: 6 });
    rArm.box(0.46, 0.60, 0.18, 0.14, 0.14, 0.14, C_SKIN);
    rArm.taper([0.48, 0.04, 0.20], [0.48, 1.18, 0.20], 0.042, 0.042, C_CHARCOAL, { sides: 6 });
    rArm.prism(0.48, 1.14, 0.20, 0.10, 0.10, 0.10, 0.10, 0.14, C_GOLD, { sides: 6 });
  }

  lArm.translate(shX, -shY, 0);
  rArm.translate(-shX, -shY, 0);
  const { leftLeg, rightLeg } = buildStandardLegs(hipX, hipY, bootCol, pantsTeam, pantsCol);

  return {
    body: body.toGeometry(),
    leftLeg,
    rightLeg,
    leftArm: lArm.toGeometry(),
    rightArm: rArm.toGeometry(),
    hipPivot: [hipX, hipY, 0],
    shoulderPivot: [shX, shY, 0],
  };
}

// ---------------- 6 Cidadelas Monumentais + Casas + Veículos 3D Low-Poly ----------------

const C_STONE_DARK: RGB = [0.24, 0.30, 0.35];
const C_STONE: RGB = [0.68, 0.72, 0.74];
const C_STONE_WARM: RGB = [0.84, 0.80, 0.72];
const C_SLATE: RGB = [0.29, 0.38, 0.45];
const C_WIN_WARM: RGB = [0.99, 0.86, 0.48];
const C_WIN_DARK: RGB = [0.16, 0.24, 0.30];

export function buildCapitalGeometry(
  look: 'market' | 'plan' | 'commons' | 'social' | 'feudal' | 'klepto',
  factionHex: string,
): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const team = hexToRgb(factionHex);
  const teamDark = mixRgb(team, C_STONE_DARK, 0.42);
  const teamSoft = mixRgb(team, C_STONE_WARM, 0.30);

  // Plinto arquitetônico chanfrado de base em todas as capitais
  b.prism(0, 0.0, 0, 1.05, 1.05, 0.96, 0.96, 0.24, C_STONE_DARK, { sides: 6 });
  b.prism(0, 0.24, 0, 0.92, 0.92, 0.88, 0.88, 0.10, C_STONE, { sides: 6 });

  if (look === 'market') {
    // Bolsa da Torre do Relógio (Capitalistas): fachada neoclássica + torre alta com mostrador creme + pináculo dourado
    b.box(0, 0.34, 0.08, 1.26, 0.68, 0.92, C_STONE_WARM);
    b.prism(0, 1.02, 0.08, 0.84, 0.64, 0.54, 0.42, 0.34, team, { sides: 4, rotY: Math.PI / 4 });
    // Janelas acesas na fachada
    for (const wx of [-0.38, 0, 0.38]) {
      b.box(wx, 0.52, 0.55, 0.16, 0.28, 0.04, C_WIN_WARM, { unlit: 1 });
    }
    // Torre do relógio central
    b.box(0, 0.98, -0.14, 0.52, 1.12, 0.52, C_STONE_WARM);
    b.box(0, 1.56, 0.13, 0.32, 0.32, 0.05, C_WHITE, { unlit: 1 });
    b.box(0, 1.66, 0.165, 0.04, 0.12, 0.02, C_BLACK, { unlit: 1 });
    b.box(0.06, 1.70, 0.165, 0.10, 0.04, 0.02, C_BLACK, { unlit: 1 });
    b.prism(0, 2.10, -0.14, 0.38, 0.38, 0.04, 0.04, 0.64, teamDark, { sides: 4, rotY: Math.PI / 4 });
    b.prism(0, 2.68, -0.14, 0.08, 0.08, 0.02, 0.02, 0.28, C_GOLD, { sides: 6 });
  } else if (look === 'plan') {
    // Cidadela Industrial Construtivista (Comunistas): bloco monumental escalonado, duas chaminés, estrela/engrenagem dourada!
    b.box(0, 0.34, 0.04, 1.34, 0.66, 0.96, C_STONE);
    b.box(0, 1.00, 0.0, 0.94, 0.54, 0.72, teamDark);
    b.box(0, 1.54, 0.0, 0.62, 0.34, 0.50, team);
    // Faixa frontal + janelas industriais
    b.box(0, 0.92, 0.53, 1.38, 0.12, 0.06, team);
    for (const wx of [-0.42, -0.14, 0.14, 0.42]) {
      b.box(wx, 0.50, 0.53, 0.16, 0.28, 0.04, C_WIN_WARM, { unlit: 1 });
    }
    // Emblema engrenagem/estrela dourada
    b.prism(0, 1.18, 0.38, 0.22, 0.22, 0.22, 0.22, 0.08, C_GOLD, { sides: 6 });
    // Chaminés gêmeas de fábrica
    for (const cx of [-0.46, 0.46]) {
      b.prism(cx, 0.96, -0.26, 0.15, 0.15, 0.11, 0.11, 1.38, C_STONE_DARK, { sides: 8 });
      b.prism(cx, 2.18, -0.26, 0.14, 0.14, 0.14, 0.14, 0.14, team, { sides: 8 });
    }
  } else if (look === 'commons') {
    // Santuário Geodésico & Comuna (Anarquistas): cúpula facetada de madeira/vidro + torre de moinho lateral!
    b.prism(0, 0.34, 0, 0.78, 0.78, 0.74, 0.74, 0.46, C_STONE_WARM, { sides: 8 });
    b.prism(0, 0.80, 0, 0.76, 0.76, 0.54, 0.54, 0.38, team, { sides: 8 });
    b.prism(0, 1.18, 0, 0.54, 0.54, 0.12, 0.12, 0.36, teamSoft, { sides: 8 });
    // Pórtico acolhedor e claraboias acesas
    b.box(0, 0.34, 0.62, 0.46, 0.42, 0.32, C_WOOD);
    b.box(0, 0.44, 0.79, 0.22, 0.26, 0.03, C_WIN_WARM, { unlit: 1 });
    // Torre de energia eólica ao lado
    b.prism(-0.62, 0.34, -0.24, 0.22, 0.22, 0.13, 0.13, 1.32, C_STONE_WARM, { sides: 6 });
    b.prism(-0.62, 1.66, -0.24, 0.18, 0.18, 0.03, 0.03, 0.28, teamDark, { sides: 6 });
    // Pás do moinho
    b.box(-0.62, 1.48, -0.05, 0.92, 0.12, 0.04, C_CREAM);
    b.box(-0.62, 1.08, -0.05, 0.12, 0.92, 0.04, C_CREAM);
  } else if (look === 'social') {
    // Parlamento Nórdico (Nórdicos): telhados íngremes azul-ardósia, colunata clara, átrio iluminado
    b.box(0, 0.34, 0.02, 1.32, 0.62, 0.88, C_STONE_WARM);
    b.prism(0, 0.96, 0.02, 0.92, 0.64, 0.12, 0.56, 0.56, team, { sides: 4, rotY: Math.PI / 4 });
    b.box(0, 0.34, 0.48, 0.56, 0.72, 0.22, C_CREAM);
    b.box(0, 0.50, 0.60, 0.36, 0.40, 0.04, C_WIN_WARM, { unlit: 1 });
    b.prism(0, 1.06, 0.48, 0.44, 0.22, 0.04, 0.16, 0.42, teamDark, { sides: 4, rotY: Math.PI / 4 });
  } else if (look === 'feudal') {
    // Fortaleza de 4 Torres Ameadas (Feudais)
    b.box(0, 0.34, 0, 1.12, 0.84, 1.02, C_STONE);
    b.box(0, 0.34, 0.52, 0.34, 0.46, 0.08, C_CHARCOAL);
    for (const sx of [-0.56, 0.56]) {
      for (const sz of [-0.50, 0.50]) {
        b.prism(sx, 0.34, sz, 0.22, 0.22, 0.20, 0.20, 1.24, C_STONE, { sides: 6 });
        b.prism(sx, 1.58, sz, 0.26, 0.26, 0.03, 0.03, 0.44, team, { sides: 6 });
      }
    }
    b.box(0, 1.18, 0, 0.58, 0.62, 0.54, C_STONE_WARM);
    b.prism(0, 1.80, 0, 0.46, 0.44, 0.04, 0.04, 0.52, teamDark, { sides: 4, rotY: Math.PI / 4 });
  } else {
    // Cofre-Pirâmide Dourada de Basalto (Cleptocratas)
    b.box(0, 0.34, 0, 1.28, 0.72, 1.10, C_STONE_DARK);
    b.box(0, 0.96, 0, 1.34, 0.10, 1.16, C_GOLD);
    b.prism(0, 1.06, 0, 0.78, 0.72, 0.04, 0.04, 1.28, C_GOLD, { sides: 4, rotY: Math.PI / 4 });
    b.box(0, 0.42, 0.56, 0.34, 0.42, 0.06, team);
    for (const sx of [-0.58, 0.58]) {
      b.prism(sx, 0.34, 0.50, 0.14, 0.14, 0.14, 0.14, 1.10, C_CHARCOAL, { sides: 6 });
      b.box(sx, 1.44, 0.50, 0.18, 0.18, 0.18, team);
    }
  }

  return b.toGeometry();
}

/** Casas e edifícios de vila em 4 níveis (tier 1 a 4), 100% 3D low-poly limpo com janelas acesas. */
export function buildHouseTierGeometry(tier: 1 | 2 | 3 | 4): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  if (tier === 1) {
    // Chalé compacto com telhado inclinado da facção e janela acesa
    b.box(0, 0.0, 0, 0.44, 0.32, 0.38, C_STONE_WARM);
    b.prism(0, 0.32, 0, 0.36, 0.32, 0.03, 0.24, 0.26, C_TEAM, { sides: 4, rotY: Math.PI / 4, team: 1 });
    b.box(0, 0.12, 0.20, 0.12, 0.12, 0.03, C_WIN_WARM, { unlit: 1 });
    b.box(0.14, 0.36, -0.08, 0.08, 0.22, 0.08, C_STONE_DARK);
  } else if (tier === 2) {
    // Sobrado de dois andares com cobertura marcante
    b.box(0, 0.0, 0, 0.50, 0.54, 0.44, C_STONE_WARM);
    b.prism(0, 0.54, 0, 0.42, 0.36, 0.04, 0.28, 0.30, C_TEAM, { sides: 4, rotY: Math.PI / 4, team: 1 });
    for (const wy of [0.14, 0.36]) {
      b.box(-0.11, wy, 0.23, 0.10, 0.11, 0.03, C_WIN_WARM, { unlit: 1 });
      b.box(0.11, wy, 0.23, 0.10, 0.11, 0.03, C_WIN_WARM, { unlit: 1 });
    }
  } else if (tier === 3) {
    // Galpão / bloco industrial com chaminé e faixa da equipe
    b.box(0, 0.0, 0, 0.56, 0.68, 0.48, C_STONE);
    b.box(0, 0.58, 0, 0.60, 0.10, 0.52, C_TEAM, { team: 1 });
    b.prism(0.18, 0.68, -0.14, 0.07, 0.07, 0.055, 0.055, 0.38, C_STONE_DARK, { sides: 6 });
    for (const wy of [0.16, 0.38]) {
      for (const wx of [-0.14, 0.14]) {
        b.box(wx, wy, 0.25, 0.14, 0.12, 0.03, C_WIN_WARM, { unlit: 1 });
      }
    }
  } else {
    // Torre arquitetônica moderna com topo luminoso
    b.box(0, 0.0, 0, 0.52, 1.08, 0.50, C_SLATE);
    b.box(0, 1.02, 0, 0.56, 0.12, 0.54, C_TEAM, { team: 1 });
    b.box(0, 1.14, 0, 0.28, 0.20, 0.28, C_STONE_DARK);
    for (const wy of [0.20, 0.44, 0.68, 0.88]) {
      b.box(-0.11, wy, 0.26, 0.11, 0.10, 0.03, C_WIN_WARM, { unlit: 1 });
      b.box(0.11, wy, 0.26, 0.11, 0.10, 0.03, C_WIN_WARM, { unlit: 1 });
    }
  }
  return b.toGeometry();
}

/** Fardo de trigo / provisões 3D low-poly limpo para o vale fértil. */
export function buildWheatBaleGeometry(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const goldA: RGB = [0.92, 0.74, 0.32];
  const goldB: RGB = [0.84, 0.65, 0.25];
  const tie: RGB = [0.46, 0.30, 0.16];
  b.box(-0.14, 0.0, 0.06, 0.24, 0.18, 0.32, goldA);
  b.box(-0.14, 0.06, 0.06, 0.25, 0.04, 0.05, tie);
  b.box(0.14, 0.0, -0.04, 0.24, 0.18, 0.32, goldB);
  b.box(0.0, 0.18, 0.02, 0.24, 0.16, 0.28, goldA);
  b.box(0.0, 0.24, 0.02, 0.25, 0.04, 0.05, tie);
  return b.toGeometry();
}

/** Barco à vela 3D low-poly nítido. */
export function buildBoatGeometry(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  b.prism(0, 0.0, 0, 0.16, 0.38, 0.22, 0.48, 0.18, C_WOOD, { sides: 6 });
  b.taper([0, 0.16, 0.04], [0, 0.88, 0.04], 0.028, 0.02, C_WOOD, { sides: 5 });
  b.tri([0, 0.84, 0.04], [0, 0.28, 0.36], [0, 0.28, 0.04], C_CREAM);
  b.tri([0, 0.84, 0.04], [0, 0.28, 0.04], [0, 0.28, 0.36], C_CREAM);
  b.tri([0, 0.84, 0.04], [0, 0.36, -0.26], [0, 0.36, 0.04], C_TEAM, { team: 1 });
  b.tri([0, 0.84, 0.04], [0, 0.36, 0.04], [0, 0.36, -0.26], C_TEAM, { team: 1 });
  return b.toGeometry();
}

/** Carroça de comércio 3D low-poly. */
export function buildCartGeometry(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  b.box(0, 0.10, 0, 0.28, 0.14, 0.42, C_WOOD);
  b.box(0, 0.24, -0.02, 0.22, 0.16, 0.28, C_GOLD);
  for (const sx of [-0.16, 0.16]) {
    for (const sz of [-0.12, 0.12]) {
      b.box(sx, 0.0, sz, 0.05, 0.16, 0.16, C_CHARCOAL);
    }
  }
  return b.toGeometry();
}

/** Moinho 3D low-poly compacto (base + cúpula). */
export function buildWindmillGeometry(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  b.prism(0, 0.0, 0, 0.24, 0.24, 0.14, 0.14, 0.72, C_STONE_WARM, { sides: 6 });
  b.prism(0, 0.72, 0, 0.19, 0.19, 0.02, 0.02, 0.24, C_TEAM, { sides: 6, team: 1 });
  b.box(0, 0.56, 0.18, 0.78, 0.09, 0.03, C_CREAM);
  b.box(0, 0.22, 0.18, 0.09, 0.78, 0.03, C_CREAM);
  b.box(0, 0.56, 0.19, 0.10, 0.10, 0.05, C_WOOD);
  return b.toGeometry();
}

/** Palácio Cívico 3D low-poly para o centro do cenário Política. */
export function buildCivicPalaceGeometry(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  b.box(0, 0.0, 0, 3.6, 0.28, 3.2, C_STONE_DARK);
  b.box(0, 0.28, 0, 3.2, 0.20, 2.8, C_STONE);
  b.box(0, 0.48, -0.1, 2.5, 1.35, 1.9, C_STONE_WARM);
  // Colunata frontal
  for (const cx of [-0.95, -0.35, 0.35, 0.95]) {
    b.prism(cx, 0.48, 0.98, 0.12, 0.12, 0.11, 0.11, 1.24, C_CREAM, { sides: 6 });
  }
  // Frontão triangular
  b.box(0, 1.72, 0.45, 2.66, 0.18, 1.36, C_STONE);
  b.prism(0, 1.90, 0.45, 1.65, 0.95, 0.15, 0.75, 0.58, C_SLATE, { sides: 4, rotY: Math.PI / 4 });
  // Cúpula cívica facetada
  b.prism(0, 1.82, -0.15, 0.96, 0.96, 0.88, 0.88, 0.46, C_STONE_WARM, { sides: 8 });
  b.prism(0, 2.28, -0.15, 0.90, 0.90, 0.22, 0.22, 0.72, C_SLATE, { sides: 8 });
  b.prism(0, 2.98, -0.15, 0.16, 0.16, 0.03, 0.03, 0.44, C_GOLD, { sides: 6 });
  // Janelas iluminadas
  for (const wx of [-0.75, 0, 0.75]) {
    b.box(wx, 0.82, 0.86, 0.28, 0.46, 0.04, C_WIN_WARM, { unlit: 1 });
    b.box(wx, 0.82, -1.06, 0.28, 0.46, 0.04, C_WIN_DARK);
  }
  return b.toGeometry();
}
