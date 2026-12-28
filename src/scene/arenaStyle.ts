/**
 * Motor gráfico 1:1 inspirado no MustacheAI Arena (DIR-05 · Bosque da Vigília & Fábrica de Enlatados),
 * adaptado para as simulações do Colônia Zero:
 *  - Atlas procedural de 8 camadas 64×64 (metal oxidado, lajes chanfradas com 4 rebites e riscos,
 *    chapa corrugada, faixa de segurança, tecido/folhagem) com `NearestFilter` de perto e mipmap ao longe.
 *  - Shader fiel ao `FS_SRC` do MustacheAI: sol único alto à esquerda, preenchimento frio, brilho
 *    especular metálico, aro de recorte nos atores, névoa escura de profundidade e vinheta `acabamento()`.
 *  - Construtor 3D low-poly facetado com anéis elípticos (`rings`), ovoides (`ovoid`), fusos (`taper`),
 *    correntes (`chain`), placas bitmap 5×7 (`sign`), caixotes (`crate`), luminárias âmbar (`lamp`)
 *    e fauna/flora completas do Bosque da Vigília (pinheiros 3-cones texturizados, bagas, cervos, raposas, corujas).
 */
import * as THREE from 'three';

export type RGB = readonly [number, number, number];

export type CharacterArchetype =
  | 'miner'      // Anão mineiro (1:1 anaoJade do Bosque)
  | 'fighter'    // Lata lutadora de bandana e luvas (1:1 montarLata de Enlatados)
  | 'slime'      // Slime de metal líquido (1:1 slimeCobre do Bosque)
  | 'supervisor' // Supervisor de traje e visor panorâmico (1:1 montarSupervisor de Enlatados)
  | 'witch'      // Bruxa da natureza com galhada e foice (1:1 bruxaOuro do Bosque)
  | 'queen'      // Soberana de gola em leque, coroa de pontas e lanterna (1:1 iris-provisoria do Bosque)
  | 'bot'        // Autômato IA esculpido em anéis e visor CRT ciano
  | 'tycoon'     // Magnata esculpido em anéis com cartola, bigodão e maleta
  // Aliases de compatibilidade (usados pelo cz-estudio/mapa/tropas.ts)
  | 'brute'
  | 'warden'
  | 'rebel'
  | 'monarch';

export const ALL_ARCHETYPES: readonly CharacterArchetype[] = [
  'miner',
  'fighter',
  'slime',
  'supervisor',
  'witch',
  'queen',
  'bot',
  'tycoon',
];

/** Resolução compartilhada da tela para a vinheta `acabamento()` idêntica ao `render.mjs` do MustacheAI. */
export const SHARED_ARENA_RES = { value: new THREE.Vector2(1280, 720) };

export function hexToRgb(hex: string): RGB {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

export function mixRgb(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function scaleRgb(a: RGB, k: number): RGB {
  return [Math.min(1, a[0] * k), Math.min(1, a[1] * k), Math.min(1, a[2] * k)];
}

/**
 * Calibra cores de facções para a paleta sofisticada do MustacheAI (como Cobre #f98a60,
 * Jade #7ed7c0, Íris #d6aeec, Ouro #f0c45d): nunca vira preto nem neon berrante.
 */
export function vividTeamColor(hex: string): THREE.Color {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  const s = Math.min(0.68, Math.max(hsl.s, 0.36));
  const l = Math.min(0.68, Math.max(0.46, hsl.l < 0.44 ? 0.50 + hsl.l * 0.22 : hsl.l));
  c.setHSL(hsl.h, s, l);
  return c;
}

/** Fórmula exata do MustacheAI para laje conquistada: `0.22 + 0.69 * rgb + brilho`. */
export function arenaSlabTint(hex: string, lift = 0.08): THREE.Color {
  const c = vividTeamColor(hex);
  return new THREE.Color(
    Math.min(1, 0.22 + 0.69 * c.r + lift),
    Math.min(1, 0.20 + 0.67 * c.g + lift),
    Math.min(1, 0.13 + 0.67 * c.b + lift),
  );
}

// ---------------- Construtor 3D Low-Poly Facetado (port completo de render.mjs + formas.mjs + enlatados.mjs) ----------------

export interface GeomOpts {
  /**
   * Camada do atlas MustacheAI:
   * -1 = unlit nítido (olhos, bagas, placas);
   *  0 = concreto liso; 1 = metal oxidado (brilho especular);
   *  2/3 = lajes chanfradas com rebites/riscos; 4 = chapa corrugada;
   *  5 = faixa de segurança diagonal; 7 = tecido/folhagem/pelo;
   *  8 = fosco sem atlas (neve/piso); 8.30 = vidro âmbar luminoso;
   *  9 = blocos chapados de personagem (+0.14); 10 = metal líquido.
   */
  tex?: number;
  /** 0 = cor literal do vértice; 1 = cor principal da equipe; 0.55 = versão escura; 1.3 = versão clara. */
  team?: number;
  u?: number;
  v?: number;
  bottom?: boolean;
  sides?: number;
  tiltZ?: number;
  rotY?: number;
  caps?: boolean;
}

export class LowPolyBuilder {
  private pos: number[] = [];
  private norm: number[] = [];
  private uv: number[] = [];
  private col: number[] = [];
  private texArr: number[] = [];
  private team: number[] = [];

  private pushVert(
    p: readonly [number, number, number],
    n: readonly [number, number, number],
    u: number,
    v: number,
    color: RGB,
    tex: number,
    teamMask: number,
  ): void {
    this.pos.push(p[0], p[1], p[2]);
    this.norm.push(n[0], n[1], n[2]);
    this.uv.push(u, v);
    this.col.push(color[0], color[1], color[2]);
    this.texArr.push(tex);
    this.team.push(teamMask);
  }

  public quad(
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    d: readonly [number, number, number],
    color: RGB,
    opts: GeomOpts = {},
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
    const tx = opts.tex ?? 8;
    const tm = opts.team ?? 0;

    this.pushVert(a, n, 0, 0, color, tx, tm);
    this.pushVert(b, n, u, 0, color, tx, tm);
    this.pushVert(c, n, u, v, color, tx, tm);

    this.pushVert(a, n, 0, 0, color, tx, tm);
    this.pushVert(c, n, u, v, color, tx, tm);
    this.pushVert(d, n, 0, v, color, tx, tm);
  }

  public tri(
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    color: RGB,
    opts: GeomOpts = {},
  ): void {
    const lx = b[0] - a[0], ly = b[1] - a[1], lz = b[2] - a[2];
    const mx = c[0] - a[0], my = c[1] - a[1], mz = c[2] - a[2];
    let nx = ly * mz - lz * my;
    let ny = lz * mx - lx * mz;
    let nz = lx * my - ly * mx;
    const len = Math.hypot(nx, ny, nz) || 1;
    const n: [number, number, number] = [nx / len, ny / len, nz / len];
    const tx = opts.tex ?? 8;
    const tm = opts.team ?? 0;
    this.pushVert(a, n, 0, 0, color, tx, tm);
    this.pushVert(b, n, 1, 0, color, tx, tm);
    this.pushVert(c, n, 0.5, 1, color, tx, tm);
  }

  /** Quad orientado na direção da normal alvo `dir` (port direto de `face()` em lata.mjs). */
  public face(
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    c: readonly [number, number, number],
    d: readonly [number, number, number],
    color: RGB,
    dir: readonly [number, number, number],
    opts: GeomOpts = {},
  ): void {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const kx = u[1] * w[2] - u[2] * w[1];
    const ky = u[2] * w[0] - u[0] * w[2];
    const kz = u[0] * w[1] - u[1] * w[0];
    if (kx * dir[0] + ky * dir[1] + kz * dir[2] >= 0) this.quad(a, b, c, d, color, opts);
    else this.quad(d, c, b, a, color, opts);
  }

  public poly(pts: ReadonlyArray<readonly [number, number, number]>, color: RGB, opts: GeomOpts = {}): void {
    if (pts.length < 3) return;
    let cx = 0, cz = 0;
    for (const p of pts) { cx += p[0]; cz += p[2]; }
    cx /= pts.length; cz /= pts.length;
    let maxR = 0.001;
    for (const p of pts) maxR = Math.max(maxR, Math.hypot(p[0] - cx, p[2] - cz));
    const uScale = opts.u ?? 1;
    const vScale = opts.v ?? 1;
    const tx = opts.tex ?? 8;
    const tm = opts.team ?? 0;
    const uvOf = (p: readonly [number, number, number]): [number, number] => [
      0.5 + ((p[0] - cx) / (maxR * 2)) * uScale,
      0.5 + ((p[2] - cz) / (maxR * 2)) * vScale,
    ];
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[0], b = pts[i], c = pts[i + 1];
      const lx = b[0] - a[0], ly = b[1] - a[1], lz = b[2] - a[2];
      const mx = c[0] - a[0], my = c[1] - a[1], mz = c[2] - a[2];
      let nx = ly * mz - lz * my, ny = lz * mx - lx * mz, nz = lx * my - ly * mx;
      const len = Math.hypot(nx, ny, nz) || 1;
      const n: [number, number, number] = [nx / len, ny / len, nz / len];
      const [ua, va] = uvOf(a), [ub, vb] = uvOf(b), [uc, vc] = uvOf(c);
      this.pushVert(a, n, ua, va, color, tx, tm);
      this.pushVert(b, n, ub, vb, color, tx, tm);
      this.pushVert(c, n, uc, vc, color, tx, tm);
    }
  }

  /** Caixa facetada apoiada em y (base em y, topo em y + h). */
  public box(x: number, y: number, z: number, w: number, h: number, d: number, color: RGB, opts: GeomOpts = {}): void {
    const l = x - w / 2, r = x + w / 2;
    const b = y, t = y + h;
    const n = z - d / 2, f = z + d / 2;
    this.quad([l, t, f], [r, t, f], [r, t, n], [l, t, n], color, opts);
    this.quad([l, b, f], [r, b, f], [r, t, f], [l, t, f], color, opts);
    this.quad([r, b, n], [l, b, n], [l, t, n], [r, t, n], color, opts);
    this.quad([l, b, n], [l, b, f], [l, t, f], [l, t, n], color, opts);
    this.quad([r, b, f], [r, b, n], [r, t, n], [r, t, f], color, opts);
    if (opts.bottom) this.quad([l, b, n], [r, b, n], [r, b, f], [l, b, f], color, opts);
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
    opts: GeomOpts = {},
  ): void {
    const sides = opts.sides ?? 8;
    const tiltZ = opts.tiltZ ?? 0;
    const rotY = opts.rotY ?? 0;
    const cT = Math.cos(tiltZ), sT = Math.sin(tiltZ);
    const rot = (px: number, py: number, pz: number): [number, number, number] => {
      if (!tiltZ) return [x + px, y + py, z + pz];
      return [x + px * cT - py * sT, y + px * sT + py * cT, z + pz];
    };
    const topCenter = rot(0, h, 0);
    const botCenter = rot(0, 0, 0);
    const uScale = opts.u ?? 1;
    const vScale = opts.v ?? 1;
    const tx = opts.tex ?? 8;
    const tm = opts.team ?? 0;
    const pushCapTri = (
      p0: readonly [number, number, number],
      p1: readonly [number, number, number],
      p2: readonly [number, number, number],
      uv0: readonly [number, number],
      uv1: readonly [number, number],
      uv2: readonly [number, number],
    ) => {
      const lx = p1[0] - p0[0], ly = p1[1] - p0[1], lz = p1[2] - p0[2];
      const mx = p2[0] - p0[0], my = p2[1] - p0[1], mz = p2[2] - p0[2];
      let nx = ly * mz - lz * my, ny = lz * mx - lx * mz, nz = lx * my - ly * mx;
      const len = Math.hypot(nx, ny, nz) || 1;
      const n: [number, number, number] = [nx / len, ny / len, nz / len];
      this.pushVert(p0, n, uv0[0], uv0[1], color, tx, tm);
      this.pushVert(p1, n, uv1[0], uv1[1], color, tx, tm);
      this.pushVert(p2, n, uv2[0], uv2[1], color, tx, tm);
    };
    for (let i = 0; i < sides; i++) {
      const a = rotY + (Math.PI * 2 * i) / sides;
      const b = rotY + (Math.PI * 2 * (i + 1)) / sides;
      const ca = Math.cos(a), sa = Math.sin(a);
      const cb = Math.cos(b), sb = Math.sin(b);
      const A = rot(rx * ca, 0, rz * sa);
      const B = rot(rx * cb, 0, rz * sb);
      const D = rot(wx * ca, h, wz * sa);
      const E = rot(wx * cb, h, wz * sb);
      this.quad(B, A, D, E, color, opts);
      const uvA: [number, number] = [0.5 + 0.40 * uScale * ca, 0.5 + 0.40 * vScale * sa];
      const uvB: [number, number] = [0.5 + 0.40 * uScale * cb, 0.5 + 0.40 * vScale * sb];
      if (wx > 0.002 || wz > 0.002) pushCapTri(topCenter, E, D, [0.5, 0.5], uvB, uvA);
      if (opts.bottom && (rx > 0.002 || rz > 0.002)) pushCapTri(botCenter, A, B, [0.5, 0.5], uvA, uvB);
    }
  }

  /** Anéis elípticos com faces planas e pontas fechadas (port 1:1 de `aneis()` de operarios.mjs e lata.mjs). */
  public rings(
    base: readonly [number, number, number],
    profiles: ReadonlyArray<readonly [number, number, number, number?, number?]>,
    color: RGB,
    opts: GeomOpts = {},
  ): void {
    const seg = opts.sides ?? 10;
    const caps = opts.caps ?? true;
    const pts = profiles.map(([alt, rx, rz, dx = 0, dz = 0]) =>
      Array.from({ length: seg }, (_, i): [number, number, number] => {
        const t = ((i + 0.5) * 2 * Math.PI) / seg;
        return [base[0] + dx + Math.cos(t) * rx, base[1] + alt, base[2] + dz + Math.sin(t) * rz];
      }),
    );
    for (let i = 0; i < seg; i++) {
      const k = (i + 1) % seg;
      for (let j = 0; j < pts.length - 1; j++) {
        this.quad(pts[j][k], pts[j][i], pts[j + 1][i], pts[j + 1][k], color, opts);
      }
      if (caps && i >= 1 && i < seg - 1) {
        this.tri(pts[0][0], pts[0][i], pts[0][k], color, opts);
        const top = pts[pts.length - 1];
        this.tri(top[0], top[k], top[i], color, opts);
      }
    }
  }

  /** Ovoide esculpido facetado (port 1:1 de `ovo()` de operarios.mjs e lata.mjs). */
  public ovoid(c: readonly [number, number, number], rx: number, ry: number, rz: number, color: RGB, opts: GeomOpts = {}): void {
    this.rings(
      c,
      [
        [-ry, 0.33 * rx, 0.36 * rz],
        [-ry * 0.70, rx * 0.80, rz * 0.81],
        [0, rx, rz],
        [ry * 0.65, rx * 0.80, rz * 0.80],
        [ry, 0.32 * rx, 0.32 * rz],
      ],
      color,
      { sides: opts.sides ?? 10, ...opts },
    );
  }

  /** Cone/haste afunilada de `a` até `b` (port 1:1 de `fuso` de formas.mjs). */
  public taper(
    a: readonly [number, number, number],
    b: readonly [number, number, number],
    r0: number,
    r1: number,
    color: RGB,
    opts: GeomOpts = {},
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

    const uRep = opts.u ?? 1;
    const vRep = opts.v ?? Math.max(1, len * 0.5);
    const o2 = { ...opts, u: uRep, v: vRep };
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2;
      const a1 = ((i + 1) / sides) * Math.PI * 2;
      this.quad(pt(a, r0, a1), pt(a, r0, a0), pt(b, r1, a0), pt(b, r1, a1), color, o2);
      if (r1 > 0.004) this.tri(b, pt(b, r1, a1), pt(b, r1, a0), color, opts);
      if (r0 > 0.004) this.tri(a, pt(a, r0, a0), pt(a, r0, a1), color, opts);
    }
  }

  /** Corrente articulada de fusos (chifres, picaretas, galhadas, foices, fitas). */
  public chain(
    pts: ReadonlyArray<readonly [number, number, number]>,
    radii: readonly number[],
    color: RGB,
    opts: GeomOpts = {},
  ): void {
    for (let i = 0; i < pts.length - 1; i++) {
      this.taper(pts[i], pts[i + 1], radii[i], radii[i + 1], color, opts);
    }
  }

  /** Lâmina em losango (port 1:1 de `losango` de formas.mjs). */
  public blade(
    base: readonly [number, number, number],
    tip: readonly [number, number, number],
    side: readonly [number, number, number],
    width: number,
    thickness: number,
    color: RGB,
    opts: GeomOpts = {},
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

  /** Tubulação industrial com flanges (port de `cano` em enlatados.mjs). */
  public pipe(pts: ReadonlyArray<readonly [number, number, number]>, r: number, color: RGB): void {
    const zinc: RGB = [0.54, 0.57, 0.55];
    for (let i = 1; i < pts.length; i++) {
      this.taper(pts[i - 1], pts[i], r, r, color, { tex: 1, sides: 8 });
      if (i < pts.length - 1) {
        const a = pts[i - 1], b = pts[i];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1;
        const ax = [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l];
        this.taper(
          [b[0] - 0.10 * ax[0], b[1] - 0.10 * ax[1], b[2] - 0.10 * ax[2]],
          [b[0] + 0.02 * ax[0], b[1] + 0.02 * ax[1], b[2] + 0.02 * ax[2]],
          r * 1.24,
          r * 1.24,
          zinc,
          { tex: 1, sides: 8 },
        );
      }
    }
  }

  /** Placa arquitetônica com fonte bitmap 5×7 (port 1:1 de `placa()` em enlatados.mjs). */
  public sign(txt: string, x: number, y: number, z: number, s: number, bg: RGB, fg: RGB): void {
    const GLYPHS: Record<string, number[]> = {
      A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14],
      D: [30, 17, 17, 17, 17, 17, 30], E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16],
      G: [14, 17, 16, 23, 17, 17, 15], I: [14, 4, 4, 4, 4, 4, 14], L: [16, 16, 16, 16, 16, 16, 31],
      M: [17, 27, 21, 21, 17, 17, 17], N: [17, 25, 21, 19, 17, 17, 17], O: [14, 17, 17, 17, 17, 17, 14],
      P: [30, 17, 17, 30, 16, 16, 16], R: [30, 17, 17, 30, 20, 18, 17], S: [15, 16, 16, 14, 1, 1, 30],
      T: [31, 4, 4, 4, 4, 4, 4], U: [17, 17, 17, 17, 17, 17, 14], V: [17, 17, 17, 17, 17, 10, 4],
      '0': [14, 17, 19, 21, 25, 17, 14], '1': [4, 12, 4, 4, 4, 4, 14], '2': [14, 17, 1, 2, 4, 8, 31],
      ' ': [0, 0, 0, 0, 0, 0, 0],
    };
    const w = (txt.length * 6 + 2) * s;
    const h = 10.6 * s;
    const frame: RGB = [0.11, 0.15, 0.17];
    this.box(x, y, z, w + 0.08, h + 0.06, 0.08, frame, { tex: 1 });
    this.box(x, y + 0.03, z + 0.042, w, h, 0.06, bg, { tex: 0 });
    const left = x - ((txt.length * 6 - 1) * s) / 2;
    for (let i = 0; i < txt.length; i++) {
      const g = GLYPHS[txt[i]] ?? GLYPHS[' '];
      g.forEach((bits, j) => {
        for (let a = 0; a < 5;) {
          if (!(bits & (16 >> a))) { a++; continue; }
          let end = a + 1;
          while (end < 5 && (bits & (16 >> end))) end++;
          const xx = left + (i * 6 + a) * s;
          const yy = y + (8.05 - j) * s;
          this.quad([xx, yy, z + 0.085], [xx + (end - a) * s, yy, z + 0.085], [xx + (end - a) * s, yy + s, z + 0.085], [xx, yy + s, z + 0.085], fg, { tex: -1 });
          a = end;
        }
      });
    }
  }

  /** Caixote ripado de madeira (port 1:1 de `caixote()` em enlatados.mjs). */
  public crate(x: number, y: number, z: number, w: number, d: number, h: number, open = false): void {
    const w1: RGB = [0.43, 0.35, 0.28];
    const w2: RGB = [0.49, 0.41, 0.34];
    const w3: RGB = [0.33, 0.27, 0.22];
    this.box(x, y, z, w, 0.07, d, w3, { tex: 1 });
    for (let j = 0; j < 3; j++) {
      const yy = y + 0.07 + (j * (h - 0.07)) / 3;
      const sh = (h - 0.08) / 3 - 0.015;
      for (const s of [-1, 1]) {
        this.box(x, yy, z + s * (d / 2 - 0.045), w, sh, 0.08, j % 2 ? w2 : w1, { tex: 0 });
        this.box(x + s * (w / 2 - 0.042), yy, z, 0.08, sh, d - 0.16, j % 2 ? w2 : w1, { tex: 0 });
      }
    }
    for (const a of [-1, 1]) {
      for (const c of [-1, 1]) {
        this.box(x + a * (w / 2 - 0.07), y, z + c * (d / 2 - 0.03), 0.10, h, 0.07, w3, { tex: 1 });
      }
    }
    if (!open) {
      for (let j = 0; j < 4; j++) {
        this.box(x + (j - 1.5) * w * 0.24, y + h - 0.04, z, w * 0.22, 0.05, d, j % 2 ? w1 : w2, { tex: 0 });
      }
    }
  }

  /** Luminária industrial com vidro âmbar fosco (`tex 8.30`, sem bloom — port de `luminaria()` em enlatados.mjs). */
  public lamp(x: number, y: number, z: number): void {
    const iron: RGB = [0.21, 0.25, 0.27];
    const amber: RGB = [0.96, 0.59, 0.28];
    this.prism(x, y, z, 0.22, 0.18, 0.07, 0.06, 0.14, iron, { tex: 1, sides: 8 });
    this.prism(x, y - 0.075, z, 0.16, 0.13, 0.17, 0.14, 0.065, amber, { tex: 8.30, sides: 8 });
  }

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
    g.setAttribute('aTex', new THREE.Float32BufferAttribute(this.texArr, 1));
    g.setAttribute('aTeam', new THREE.Float32BufferAttribute(this.team, 1));
    return g;
  }
}

// ---------------- Atlas Procedural 1:1 do MustacheAI (8 camadas 64×64 com Nearest + Mipmap!) ----------------

function makeTexRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface MustacheAtlasBundle {
  smooth: THREE.DataTexture;     // camada 0
  metal: THREE.DataTexture;      // camada 1 (metal oxidado + riscos)
  slabA: THREE.DataTexture;      // camada 2 (laje chanfrada A + 4 rebites + trinca)
  slabB: THREE.DataTexture;      // camada 3 (laje chanfrada B + 4 rebites + trinca)
  corrugated: THREE.DataTexture; // camada 4 (chapa corrugada vertical + escorrido)
  hazard: THREE.DataTexture;     // camada 5 (faixa diagonal de segurança)
  fabric: THREE.DataTexture;     // camada 7 (trama de tecido / agulhas de pinheiro / pelo)
  dispose: () => void;
}

/**
 * Gera exatamente as camadas do `gerarAtlasProcedural()` de `mustache-estacao/game/arena-appearance/render.mjs`,
 * cada uma como DataTexture 64×64 dedicada com NearestFilter (nítido de perto) + LinearMipmapLinearFilter (liso ao longe).
 */
export function createMustacheAtlas(): MustacheAtlasBundle {
  const TAM = 64;
  const rng = makeTexRng(31125);
  const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
  const hexRgb = (hex: string): [number, number, number] => {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };

  const buildLayer = (camada: number): THREE.DataTexture => {
    const data = new Uint8Array(TAM * TAM * 4);
    const put = (x: number, y: number, r: number, g: number, b: number) => {
      if (x < 0 || x >= TAM || y < 0 || y >= TAM) return;
      const yy = TAM - 1 - y;
      const off = (yy * TAM + x) * 4;
      data[off] = clamp255(r);
      data[off + 1] = clamp255(g);
      data[off + 2] = clamp255(b);
      data[off + 3] = 255;
    };
    const line = (x0: number, y0: number, x1: number, y1: number, rgb: [number, number, number]) => {
      const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
      const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
      let err = dx - dy, x = x0, y = y0;
      for (let k = 0; k < 128; k++) {
        put(x, y, rgb[0], rgb[1], rgb[2]);
        if (x === x1 && y === y1) break;
        const e2 = 2 * err;
        if (e2 > -dy) { err -= dy; x += sx; }
        if (e2 < dx) { err += dx; y += sy; }
      }
    };
    const rect = (x0: number, y0: number, x1: number, y1: number, rgb: [number, number, number]) => {
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) put(x, y, rgb[0], rgb[1], rgb[2]);
    };

    const nuvem = new Float32Array(9 * 9);
    for (let i = 0; i < nuvem.length; i++) nuvem[i] = 55 + rng() * 167;
    const fatorNuvem = camada === 0 || camada === 7 ? 0.12 : camada === 2 || camada === 3 ? 0.24 : 0.53;
    const fatorRuido = camada === 0 ? 5 : 13;

    for (let y = 0; y < TAM; y++) {
      const fy = (y / (TAM - 1)) * 8;
      const y0 = Math.floor(fy), y1 = Math.min(8, y0 + 1), ty = fy - y0;
      for (let x = 0; x < TAM; x++) {
        const fx = (x / (TAM - 1)) * 8;
        const x0 = Math.floor(fx), x1 = Math.min(8, x0 + 1), tx = fx - x0;
        const c =
          (nuvem[y0 * 9 + x0] * (1 - tx) + nuvem[y0 * 9 + x1] * tx) * (1 - ty) +
          (nuvem[y1 * 9 + x0] * (1 - tx) + nuvem[y1 * 9 + x1] * tx) * ty;
        let v = 216 + (c - 140) * fatorNuvem + (rng() - 0.5) * fatorRuido * 2;
        if (camada === 4) {
          const m = x % 8;
          v -= m < 2 ? 67 : m === 2 ? 26 : 0;
          v -= Math.max(0, 14 - y) * 2.7;
        }
        if (camada === 7) v += Math.cos((x + y / 4) / 3) * 13;
        if (camada === 2 || camada === 3) {
          const borda = Math.min(x, y, 63 - x, 63 - y);
          v -= Math.max(0, 3 - borda) * 14;
        }
        put(x, y, v, v * 0.99, v * 0.94);
      }
    }

    if (camada >= 1 && camada <= 4) {
      const riscas = ['#a49b83', '#c8bda7', '#7c7666', '#b09d7b'].map(hexRgb);
      for (let k = 0; k < 39; k++) {
        const x = Math.floor(rng() * 64), y = Math.floor(rng() * 64);
        const dx = 2 + Math.floor(rng() * 4), dy = Math.floor(rng() * 4) - 2;
        line(x, y, x + dx, y + dy, riscas[Math.floor(rng() * riscas.length)]);
      }
      if (camada === 2 || camada === 3) {
        const rebite = hexRgb('#74715e');
        const brilho = hexRgb('#e3d8bc');
        for (const [rx, ry] of [[4, 4], [59, 59], [59, 4], [4, 59]]) {
          rect(rx - 1, ry - 1, rx + 1, ry + 1, rebite);
          put(rx - 1, ry + 1, brilho[0], brilho[1], brilho[2]);
        }
        const trinca = hexRgb('#918877');
        line(0, 39, 6, 36, trinca);
        line(6, 36, 12, 33, trinca);
        line(11, 56, 25, 56, hexRgb('#a7a38e'));
        line(11, 55, 23, 55, hexRgb('#e0d9be'));
      } else if (camada === 4) {
        const escorrido = hexRgb('#96896f');
        for (let k = 0; k < 12; k++) {
          const x = Math.floor(rng() * 64), y = Math.floor(rng() * 12);
          line(x, y, x, y + 3 + Math.floor(rng() * 13), escorrido);
        }
      }
    }

    if (camada === 5) {
      const fundo = hexRgb('#c6a456');
      const faixa = hexRgb('#484638');
      for (let y = 0; y < TAM; y++) {
        for (let x = 0; x < TAM; x++) {
          const diag = (((x - y) % 22) + 22) % 22;
          const cor = diag < 11 ? faixa : fundo;
          put(x, y, cor[0], cor[1], cor[2]);
        }
      }
    }

    const tex = new THREE.DataTexture(data, TAM, TAM, THREE.RGBAFormat);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    return tex;
  };

  const smooth = buildLayer(0);
  const metal = buildLayer(1);
  const slabA = buildLayer(2);
  const slabB = buildLayer(3);
  const corrugated = buildLayer(4);
  const hazard = buildLayer(5);
  const fabric = buildLayer(7);

  return {
    smooth,
    metal,
    slabA,
    slabB,
    corrugated,
    hazard,
    fabric,
    dispose: () => {
      smooth.dispose();
      metal.dispose();
      slabA.dispose();
      slabB.dispose();
      corrugated.dispose();
      hazard.dispose();
      fabric.dispose();
    },
  };
}

let cachedAtlas: MustacheAtlasBundle | null = null;
export function getSharedMustacheAtlas(): MustacheAtlasBundle {
  if (!cachedAtlas) cachedAtlas = createMustacheAtlas();
  return cachedAtlas;
}

// ---------------- Shader 1:1 do MustacheAI (`FS_SRC` + `acabamento()` com vinheta!) ----------------

export interface ArenaMaterialOptions {
  atlas?: MustacheAtlasBundle;
  isActor?: boolean;
  useInstanceColor?: boolean;
  tintAll?: boolean;
  uvScale?: number;
  fogNear?: number;
  fogFar?: number;
}

export function createArenaMaterial(opts: ArenaMaterialOptions = {}): THREE.ShaderMaterial {
  const atlas = opts.atlas ?? getSharedMustacheAtlas();
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTex0: { value: atlas.smooth },
      uTex1: { value: atlas.metal },
      uTex2: { value: atlas.slabA },
      uTex3: { value: atlas.slabB },
      uTex4: { value: atlas.corrugated },
      uTex5: { value: atlas.hazard },
      uTex7: { value: atlas.fabric },
      uUvScale: { value: opts.uvScale ?? 1.0 },
      uIsActor: { value: opts.isActor ? 1.0 : 0.0 },
      uUseInstColor: { value: opts.useInstanceColor ? 1.0 : 0.0 },
      uTintAll: { value: opts.tintAll ? 1.0 : 0.0 },
      uRes: SHARED_ARENA_RES,
      uFogNear: { value: opts.fogNear ?? 28.0 },
      uFogFar: { value: opts.fogFar ?? 76.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aTex;
      attribute float aTeam;
      varying vec3 vNormalW;
      varying vec3 vColor;
      varying vec2 vUv;
      varying float vTex;
      varying float vDist;
      uniform float uUseInstColor;
      uniform float uTintAll;

      void main() {
        vUv = uv;
        vTex = aTex;

        vec3 baseCol = color;
        #ifdef USE_INSTANCING_COLOR
          if (uUseInstColor > 0.5) {
            if (aTeam > 0.05) {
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
      uniform sampler2D uTex0;
      uniform sampler2D uTex1;
      uniform sampler2D uTex2;
      uniform sampler2D uTex3;
      uniform sampler2D uTex4;
      uniform sampler2D uTex5;
      uniform sampler2D uTex7;
      uniform float uUvScale;
      uniform float uIsActor;
      uniform vec2 uRes;
      uniform float uFogNear;
      uniform float uFogFar;

      varying vec3 vNormalW;
      varying vec3 vColor;
      varying vec2 vUv;
      varying float vTex;
      varying float vDist;

      // Acabamento 1:1 do MustacheAI Bosque da Vigília (FS_SRC de render.mjs):
      // tom alpino esfriado, curva S de contraste e vinheta cinematográfica fixa.
      vec3 acabamento(vec3 c) {
        float lum = dot(c, vec3(0.299, 0.587, 0.114));
        c = mix(c, lum * vec3(0.80, 0.93, 1.08), 0.20) * vec3(0.95, 0.98, 1.04);
        c = clamp(c, 0.0, 1.0);
        c = mix(c, c * c * (3.0 - 2.0 * c), 0.28);
        vec2 d = gl_FragCoord.xy / max(uRes, vec2(1.0)) - vec2(0.5, 0.48);
        return c * (1.0 - 0.34 * smoothstep(0.30, 0.85, length(d * vec2(1.0, 0.82))));
      }

      vec3 sampleAtlas(vec2 uv, float layer) {
        int id = int(floor(layer + 0.5));
        if (id == 0) return texture2D(uTex0, uv).rgb;
        if (id == 1) return texture2D(uTex1, uv).rgb;
        if (id == 2) return texture2D(uTex2, uv).rgb;
        if (id == 3) return texture2D(uTex3, uv).rgb;
        if (id == 4) return texture2D(uTex4, uv).rgb;
        if (id == 5) return texture2D(uTex5, uv).rgb;
        return texture2D(uTex7, uv).rgb;
      }

      void main() {
        if (vTex > 8.22 && vTex < 8.40) {
          // Vidro âmbar fosco das luminárias e janelas (enlatados.mjs, sem bloom)
          gl_FragColor = vec4(acabamento(vColor * vec3(1.14, 0.98, 0.85)), 1.0);
          return;
        }
        if (vTex < -0.5) {
          // Bagas, olhos, placas e indicadores sempre nítidos
          gl_FragColor = vec4(acabamento(vColor), 1.0);
          return;
        }
        bool soloNevado = vTex > 7.5 && vTex < 8.5;
        bool chapado = vTex > 8.5;
        vec3 tex = (soloNevado || chapado) ? vec3(1.0) : sampleAtlas(vUv * uUvScale, vTex);

        vec3 n = normalize(vNormalW);
        vec3 solDir = normalize(vec3(-4.0, 9.0, 4.0));
        float ndl = max(dot(n, solDir), 0.0);
        // Luz exata do Bosque da Vigília
        vec3 luz = vec3(0.41, 0.45, 0.49) + vec3(0.64, 0.68, 0.66) * ndl;
        vec3 cor = tex * vColor * luz;

        // Brilho especular em metal oxidado (tex 1) + rebote frio na sombra
        float metal = 1.0 - step(0.49, abs(vTex - 1.0));
        float brilho = pow(max(0.0, dot(n, normalize(vec3(-0.32, 0.88, 0.43)))), 12.0);
        cor += metal * brilho * vec3(0.24, 0.15, 0.07) + vec3(0.025, 0.047, 0.054) * (1.0 - ndl);

        // Roupas e folhagens mantêm legibilidade no clima mais sóbrio do Bosque
        if (vTex > 6.5 && !soloNevado) cor += vColor * (chapado ? 0.14 : 0.24);
        // Metal líquido (Slime Cobre, tex 10)
        if (vTex > 9.5) cor += brilho * vec3(0.55, 0.42, 0.30) + vColor * 0.06;

        if (uIsActor > 0.5) {
          vec3 olho = normalize(vec3(0.04, 0.76, 0.64));
          float aro = pow(1.0 - max(dot(n, olho), 0.0), 2.6);
          cor += aro * vec3(0.30, 0.42, 0.55) * 0.45;
        }

        // Névoa escura de profundidade PS1/PS2 do Bosque da Vigília
        float nevoa = clamp((vDist - uFogNear) / max(1.0, uFogFar - uFogNear), 0.0, 0.34);
        cor = mix(cor, vec3(0.055, 0.078, 0.088), nevoa);
        gl_FragColor = vec4(acabamento(cor), 1.0);
      }
    `,
    vertexColors: true,
    toneMapped: false,
  });
  mat.onBeforeRender = (renderer) => {
    if (renderer && typeof renderer.getDrawingBufferSize === 'function') {
      renderer.getDrawingBufferSize(SHARED_ARENA_RES.value);
    }
  };
  return mat;
}

// ---------------- Disco de Sombra de Contato (1:1 `render.mjs`) ----------------

export function createContactShadowDiscGeo(): THREE.BufferGeometry {
  const g = new THREE.CircleGeometry(0.5, 12);
  g.rotateX(-Math.PI / 2);
  return g;
}

export function createContactShadowMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.06, 0.09, 0.10),
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    toneMapped: false,
  });
}

// ---------------- Entorno Bosque da Vigília 1:1 (port exato de bosque.mjs COM texturas do atlas!) ----------------

const C_BARK: RGB = [0.34, 0.24, 0.17];
const C_PINE: RGB = [0.25, 0.39, 0.31];
const C_PINE_CLARO: RGB = [0.32, 0.46, 0.36];
const C_NEVE: RGB = [0.75, 0.82, 0.87];
const C_GEADA: RGB = [0.59, 0.69, 0.75];
const C_LAGO: RGB = [0.38, 0.52, 0.66];
const C_GELO: RGB = [0.49, 0.63, 0.74];
const C_BAGA_RUBI: RGB = [0.94, 0.20, 0.26];
const C_BAGA_CLARA: RGB = [0.98, 0.38, 0.22];

/** Pinheiro 1:1 do Bosque da Vigília: casca `tex 1`, 3 copas `tex 7` e capa de neve granulada `tex 3`! */
export function buildBosquePine(b: LowPolyBuilder, x: number, y: number, z: number, h: number): void {
  b.prism(x, y, z, 0.20, 0.22, 0.15, 0.15, h * 0.55, C_BARK, { tex: 1, sides: 6 });
  for (let k = 0; k < 3; k++) {
    const r = h * (0.28 - 0.055 * k);
    const py = y + 0.36 + h * (0.19 + 0.20 * k);
    b.prism(x, py, z, r, r, 0.02, 0.02, h * 0.45, C_PINE, { tex: 7, sides: 6 });
    b.prism(x, py + h * 0.11, z, r * 0.79, r * 0.79, 0.01, 0.01, h * 0.35, k === 0 ? C_GEADA : C_NEVE, { tex: 3, sides: 6 });
  }
}

/** Arbusto com bagas rubi 1:1 do Bosque da Vigília (`tex 7`, geada `tex 3`, bagas `tex -1`). */
export function buildBerryBush(b: LowPolyBuilder, x: number, y: number, z: number, esc = 1, variante = 0): void {
  const corFolha = variante % 2 === 0 ? C_PINE_CLARO : C_PINE;
  const corBaga = variante % 2 === 0 ? C_BAGA_RUBI : C_BAGA_CLARA;
  b.prism(x, y, z, 0.44 * esc, 0.40 * esc, 0.32 * esc, 0.28 * esc, 0.44 * esc, corFolha, { tex: 7, sides: 6 });
  b.prism(x - 0.22 * esc, y, z + 0.12 * esc, 0.28 * esc, 0.26 * esc, 0.18 * esc, 0.18 * esc, 0.32 * esc, C_PINE, { tex: 7, sides: 6 });
  b.prism(x + 0.24 * esc, y, z - 0.10 * esc, 0.29 * esc, 0.27 * esc, 0.20 * esc, 0.18 * esc, 0.35 * esc, C_PINE_CLARO, { tex: 7, sides: 6 });
  b.prism(x - 0.06 * esc, y + 0.37 * esc, z - 0.06 * esc, 0.27 * esc, 0.24 * esc, 0.19 * esc, 0.17 * esc, 0.075 * esc, C_NEVE, { tex: 3, sides: 6 });
  b.prism(x + 0.25 * esc, y + 0.29 * esc, z - 0.13 * esc, 0.18 * esc, 0.16 * esc, 0.12 * esc, 0.10 * esc, 0.065 * esc, C_GEADA, { tex: 3, sides: 6 });
  const pontos: Array<[number, number, number]> = [
    [-0.22, 0.31, 0.19], [0.04, 0.43, 0.22], [0.24, 0.33, 0.12],
    [-0.10, 0.40, -0.14], [0.16, 0.38, -0.16], [-0.28, 0.22, 0.02], [0.29, 0.25, -0.05],
  ];
  pontos.forEach(([bx, by, bz], i) => {
    b.box(x + bx * esc, y + by * esc, z + bz * esc, 0.095 * esc, 0.095 * esc, 0.095 * esc, i % 3 === 0 ? C_BAGA_CLARA : corBaga, { tex: -1 });
  });
}

/** Mancha de neve/geada facetada 1:1 do Bosque (`tex 3`). */
export function buildSnowPatch(b: LowPolyBuilder, x: number, y: number, z: number, rx: number, rz: number, frosty = false): void {
  b.prism(x, y, z, rx, rz, rx * 0.88, rz * 0.86, 0.025, frosty ? C_GEADA : C_NEVE, { tex: 3, sides: 7 });
}

/** Lagoa congelada em 3 degraus (neve, lago, gelo — `tex 3`, zero z-fighting!). */
export function buildGlacialPond(b: LowPolyBuilder, x: number, y: number, z: number, rx: number, rz: number): void {
  b.prism(x, y, z, rx + 0.25, rz + 0.20, (rx + 0.25) * 0.88, (rz + 0.20) * 0.86, 0.025, C_NEVE, { tex: 3, sides: 7 });
  b.prism(x, y + 0.017, z, rx, rz, rx * 0.88, rz * 0.86, 0.025, C_LAGO, { tex: 3, sides: 7 });
  b.prism(x + rx * 0.24, y + 0.047, z - rz * 0.20, rx * 0.52, rz * 0.43, rx * 0.46, rz * 0.38, 0.025, C_GELO, { tex: 3, sides: 7 });
}

function rot2(lx: number, lz: number, c: number, s: number): [number, number] {
  return [lx * c + lz * s, -lx * s + lz * c];
}

export function buildLowPolyDeer(b: LowPolyBuilder, x: number, y: number, z: number, ang: number, antlers = true): void {
  const c = Math.cos(ang), s = Math.sin(ang);
  const pt = (lx: number, ly: number, lz: number): [number, number, number] => {
    const [rx, rz] = rot2(lx, lz, c, s);
    return [x + rx, y + ly, z + rz];
  };
  const pelo: RGB = [0.58, 0.40, 0.26];
  const claro: RGB = [0.84, 0.78, 0.66];
  const galho: RGB = [0.82, 0.76, 0.60];
  const escuro: RGB = [0.22, 0.17, 0.14];
  for (const [lx, lz] of [[-0.16, -0.28], [0.16, -0.28], [-0.15, 0.26], [0.15, 0.26]]) {
    b.taper(pt(lx, 0, lz), pt(lx, 0.62, lz), 0.052, 0.052, pelo, { tex: 7, sides: 5 });
  }
  b.taper(pt(0, 0.64, -0.34), pt(0, 0.67, 0.34), 0.21, 0.21, pelo, { tex: 7, sides: 6 });
  const [tx, tz] = rot2(0, -0.42, c, s);
  b.box(x + tx, y + 0.68, z + tz, 0.12, 0.14, 0.12, claro, { tex: 7 });
  b.taper(pt(0, 0.70, 0.26), pt(0, 1.12, 0.44), 0.11, 0.10, pelo, { tex: 7, sides: 6 });
  b.taper(pt(0, 1.12, 0.36), pt(0, 1.07, 0.66), 0.10, 0.085, pelo, { tex: 7, sides: 6 });
  const [fx, fz] = rot2(0, 0.68, c, s);
  b.box(x + fx, y + 1.02, z + fz, 0.09, 0.08, 0.08, escuro, { tex: 0 });
  for (const lado of [-1, 1]) {
    b.taper(pt(lado * 0.07, 1.18, 0.38), pt(lado * 0.19, 1.32, 0.32), 0.038, 0.02, pelo, { tex: 7, sides: 4 });
    if (antlers) {
      b.taper(pt(lado * 0.06, 1.20, 0.42), pt(lado * 0.24, 1.56, 0.36), 0.032, 0.025, galho, { tex: 2, sides: 5 });
      b.taper(pt(lado * 0.15, 1.38, 0.40), pt(lado * 0.32, 1.48, 0.50), 0.024, 0.015, galho, { tex: 2, sides: 4 });
      b.taper(pt(lado * 0.20, 1.48, 0.38), pt(lado * 0.14, 1.66, 0.44), 0.022, 0.012, galho, { tex: 2, sides: 4 });
    }
  }
}

export function buildLowPolyFox(b: LowPolyBuilder, x: number, y: number, z: number, ang: number): void {
  const c = Math.cos(ang), s = Math.sin(ang);
  const pt = (lx: number, ly: number, lz: number): [number, number, number] => {
    const [rx, rz] = rot2(lx, lz, c, s);
    return [x + rx, y + ly, z + rz];
  };
  const laranja: RGB = [0.85, 0.39, 0.16];
  const branco: RGB = [0.93, 0.89, 0.80];
  const pata: RGB = [0.19, 0.15, 0.14];
  for (const [lx, lz] of [[-0.11, -0.18], [0.11, -0.18], [-0.11, 0.18], [0.11, 0.18]]) {
    b.taper(pt(lx, 0, lz), pt(lx, 0.28, lz), 0.042, 0.042, pata, { tex: 7, sides: 5 });
  }
  b.taper(pt(0, 0.30, -0.24), pt(0, 0.32, 0.24), 0.145, 0.145, laranja, { tex: 7, sides: 6 });
  b.taper(pt(0, 0.33, 0.16), pt(0, 0.48, 0.30), 0.105, 0.10, branco, { tex: 7, sides: 5 });
  b.taper(pt(0, 0.48, 0.24), pt(0, 0.44, 0.50), 0.088, 0.055, laranja, { tex: 7, sides: 5 });
  const [fx, fz] = rot2(0, 0.52, c, s);
  b.box(x + fx, y + 0.41, z + fz, 0.06, 0.06, 0.06, pata, { tex: 0 });
  for (const lado of [-1, 1]) {
    b.taper(pt(lado * 0.07, 0.54, 0.28), pt(lado * 0.11, 0.70, 0.26), 0.036, 0.018, laranja, { tex: 7, sides: 4 });
  }
  b.taper(pt(0, 0.32, -0.22), pt(0.06, 0.42, -0.56), 0.095, 0.085, laranja, { tex: 7, sides: 6 });
  b.taper(pt(0.06, 0.42, -0.52), pt(0.09, 0.48, -0.68), 0.072, 0.025, branco, { tex: 7, sides: 5 });
}

export function buildLowPolyOwl(b: LowPolyBuilder, x: number, y: number, z: number): void {
  const corpo: RGB = [0.64, 0.56, 0.46];
  const peito: RGB = [0.87, 0.83, 0.73];
  const olho: RGB = [0.98, 0.80, 0.22];
  const bico: RGB = [0.85, 0.58, 0.18];
  b.prism(x, y, z, 0.26, 0.25, 0.22, 0.22, 0.48, C_BARK, { tex: 1, sides: 7 });
  b.prism(x, y + 0.46, z, 0.19, 0.17, 0.16, 0.15, 0.36, corpo, { tex: 7, sides: 7 });
  b.box(x, y + 0.53, z + 0.13, 0.18, 0.22, 0.06, peito, { tex: 7 });
  b.prism(x, y + 0.80, z, 0.15, 0.14, 0.13, 0.12, 0.18, corpo, { tex: 7, sides: 7 });
  for (const lado of [-1, 1]) {
    b.box(x + lado * 0.065, y + 0.86, z + 0.125, 0.06, 0.06, 0.04, olho, { tex: -1 });
    b.taper([x + lado * 0.09, y + 0.96, z], [x + lado * 0.14, y + 1.06, z - 0.02], 0.028, 0.016, corpo, { tex: 7, sides: 4 });
  }
  b.box(x, y + 0.82, z + 0.14, 0.05, 0.05, 0.06, bico, { tex: 0 });
}

export function buildLowPolyRabbit(b: LowPolyBuilder, x: number, y: number, z: number, ang: number): void {
  const c = Math.cos(ang), s = Math.sin(ang);
  const pt = (lx: number, ly: number, lz: number): [number, number, number] => {
    const [rx, rz] = rot2(lx, lz, c, s);
    return [x + rx, y + ly, z + rz];
  };
  const pelo: RGB = [0.82, 0.79, 0.73];
  const cauda: RGB = [0.96, 0.96, 0.94];
  b.taper(pt(0, 0.14, -0.12), pt(0, 0.17, 0.12), 0.12, 0.12, pelo, { tex: 7, sides: 6 });
  b.taper(pt(0, 0.24, 0.10), pt(0, 0.25, 0.22), 0.085, 0.085, pelo, { tex: 7, sides: 6 });
  for (const lado of [-1, 1]) {
    b.taper(pt(lado * 0.045, 0.30, 0.14), pt(lado * 0.065, 0.52, 0.10), 0.028, 0.016, pelo, { tex: 7, sides: 4 });
  }
  const [tx, tz] = rot2(0, -0.18, c, s);
  b.box(x + tx, y + 0.12, z + tz, 0.09, 0.09, 0.09, cauda, { tex: 7 });
}

// ---------------- Arquitetura MustacheAI (`enlatados.mjs`-grade: metal, corrugado, placas, vidro âmbar) ----------------

const C_IRON: RGB = [0.24, 0.28, 0.31];
const C_STEEL: RGB = [0.42, 0.48, 0.49];
const C_ZINC: RGB = [0.58, 0.62, 0.60];
const C_STONE: RGB = [0.64, 0.68, 0.69];
const C_CREAM: RGB = [0.82, 0.78, 0.69];
const C_BRICK: RGB = [0.54, 0.45, 0.39];
const C_COPPER: RGB = [0.66, 0.39, 0.24];
const C_GLASS_LIT: RGB = [0.95, 0.70, 0.36];
const C_GLASS_COOL: RGB = [0.36, 0.47, 0.49];
const C_PAPER: RGB = [0.82, 0.80, 0.70];
const C_WOOD: RGB = [0.46, 0.35, 0.26];
const C_GOLD: RGB = [0.92, 0.74, 0.30];

/** 6 Cidadelas monumentais com detalhes arquitetônicos nível Fábrica de Enlatados (vigas, tubos, chapas, placas 5×7). */
export function buildCapitalGeometry(
  look: 'market' | 'plan' | 'commons' | 'social' | 'feudal' | 'klepto',
  factionHex: string,
): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const team = hexToRgb(`#${vividTeamColor(factionHex).getHexString()}`);
  const teamMuted = mixRgb(team, C_STEEL, 0.25);
  const teamDark = mixRgb(team, C_IRON, 0.48);

  // Embasamento arquitetônico duplo com textura de laje chanfrada (`tex 2`) + friso metálico (`tex 1`)
  b.prism(0, 0.0, 0, 1.06, 1.06, 0.98, 0.98, 0.24, C_IRON, { tex: 2, sides: 6 });
  b.prism(0, 0.24, 0, 0.92, 0.92, 0.88, 0.88, 0.10, C_STONE, { tex: 2, sides: 6 });

  if (look === 'market') {
    // BOLSA · Torre do Relógio de Aço e Tijolo
    b.box(0, 0.34, 0.06, 1.32, 0.68, 0.94, C_CREAM, { tex: 2, u: 2, v: 1 });
    for (const px of [-0.62, -0.22, 0.22, 0.62]) b.box(px, 0.34, 0.54, 0.10, 0.68, 0.10, C_IRON, { tex: 1 });
    b.box(0, 1.00, 0.06, 1.38, 0.10, 1.02, C_IRON, { tex: 1 });
    b.prism(0, 1.10, 0.06, 0.88, 0.66, 0.56, 0.42, 0.32, teamMuted, { tex: 4, sides: 4, rotY: Math.PI / 4 });
    // Janelas de caixilho com vidro âmbar quente
    for (const wx of [-0.42, 0, 0.42]) {
      b.box(wx, 0.48, 0.54, 0.22, 0.34, 0.04, C_IRON, { tex: 1 });
      b.box(wx, 0.52, 0.56, 0.16, 0.26, 0.03, C_GLASS_LIT, { tex: 8.30 });
    }
    // Torre do relógio metálica + mostrador nítido + placa BOLSA
    b.box(0, 1.08, -0.14, 0.54, 1.14, 0.54, C_STONE, { tex: 2 });
    for (const sx of [-0.26, 0.26]) b.box(sx, 1.08, 0.14, 0.06, 1.14, 0.06, C_IRON, { tex: 1 });
    b.box(0, 1.62, 0.14, 0.34, 0.34, 0.05, C_IRON, { tex: 1 });
    b.box(0, 1.66, 0.17, 0.26, 0.26, 0.03, C_PAPER, { tex: -1 });
    b.box(0, 1.76, 0.19, 0.035, 0.11, 0.02, C_IRON, { tex: -1 });
    b.box(0.05, 1.79, 0.19, 0.09, 0.035, 0.02, C_IRON, { tex: -1 });
    b.prism(0, 2.22, -0.14, 0.40, 0.40, 0.04, 0.04, 0.58, teamDark, { tex: 4, sides: 4, rotY: Math.PI / 4 });
    b.prism(0, 2.76, -0.14, 0.07, 0.07, 0.02, 0.02, 0.28, C_GOLD, { tex: 1, sides: 6 });
    b.sign('BOLSA', 0, 0.96, 0.55, 0.028, C_IRON, C_PAPER);
  } else if (look === 'plan') {
    // USINA · Fundição Industrial Construtivista com chaminés, dutos e chapa corrugada
    b.box(0, 0.34, 0.04, 1.36, 0.72, 0.98, C_BRICK, { tex: 4, u: 2, v: 1 });
    b.box(0, 1.06, 0.0, 0.96, 0.52, 0.74, teamMuted, { tex: 4, u: 2, v: 1 });
    b.box(0, 1.58, 0.0, 0.64, 0.28, 0.50, C_IRON, { tex: 1 });
    b.box(0, 0.98, 0.54, 1.40, 0.12, 0.08, C_PAPER, { tex: 5, u: 2 }); // Faixa de segurança
    for (const wx of [-0.42, -0.14, 0.14, 0.42]) {
      b.box(wx, 0.50, 0.54, 0.18, 0.30, 0.04, C_IRON, { tex: 1 });
      b.box(wx, 0.53, 0.56, 0.13, 0.24, 0.03, C_GLASS_LIT, { tex: 8.30 });
    }
    for (const cx of [-0.46, 0.46]) {
      b.prism(cx, 1.02, -0.26, 0.16, 0.16, 0.12, 0.12, 1.44, C_IRON, { tex: 1, sides: 8 });
      b.prism(cx, 2.22, -0.26, 0.15, 0.15, 0.15, 0.15, 0.16, team, { tex: 4, sides: 8 });
    }
    b.pipe([[-0.66, 0.88, 0.42], [0.66, 0.88, 0.42]], 0.06, C_COPPER);
    b.sign('USINA', 0, 1.24, 0.39, 0.028, C_IRON, C_PAPER);
  } else if (look === 'commons') {
    // COMUNA · Estufa Geodésica & Torre Eólica com tubulação e madeira
    b.prism(0, 0.34, 0, 0.78, 0.78, 0.74, 0.74, 0.48, C_CREAM, { tex: 2, sides: 8 });
    b.prism(0, 0.82, 0, 0.76, 0.76, 0.54, 0.54, 0.40, teamMuted, { tex: 4, sides: 8 });
    b.prism(0, 1.22, 0, 0.54, 0.54, 0.12, 0.12, 0.36, C_GLASS_COOL, { tex: 1, sides: 8 });
    b.box(0, 0.34, 0.62, 0.48, 0.44, 0.30, C_WOOD, { tex: 0 });
    b.box(0, 0.42, 0.78, 0.22, 0.28, 0.03, C_GLASS_LIT, { tex: 8.30 });
    // Torre de vento metálica ao lado
    b.prism(-0.62, 0.34, -0.22, 0.22, 0.22, 0.13, 0.13, 1.38, C_STONE, { tex: 2, sides: 6 });
    b.prism(-0.62, 1.72, -0.22, 0.18, 0.18, 0.03, 0.03, 0.26, teamDark, { tex: 4, sides: 6 });
    b.box(-0.62, 1.54, -0.02, 0.94, 0.11, 0.04, C_PAPER, { tex: 7 });
    b.box(-0.62, 1.12, -0.02, 0.11, 0.94, 0.04, C_PAPER, { tex: 7 });
    b.sign('COMUNA', 0, 0.84, 0.68, 0.024, C_IRON, C_PAPER);
  } else if (look === 'social') {
    // SENADO · Pavilhão Nórdico de Pedra, Aço e Vidro
    b.box(0, 0.34, 0.02, 1.34, 0.66, 0.90, C_STONE, { tex: 2, u: 2 });
    b.prism(0, 1.00, 0.02, 0.94, 0.66, 0.14, 0.58, 0.54, teamMuted, { tex: 4, sides: 4, rotY: Math.PI / 4 });
    for (const cx of [-0.46, -0.16, 0.16, 0.46]) b.prism(cx, 0.34, 0.50, 0.07, 0.07, 0.065, 0.065, 0.66, C_PAPER, { tex: 0, sides: 6 });
    b.box(0, 0.48, 0.48, 0.72, 0.38, 0.04, C_GLASS_LIT, { tex: 8.30 });
    b.sign('SENADO', 0, 0.98, 0.52, 0.025, C_IRON, C_PAPER);
  } else if (look === 'feudal') {
    // FORTE · Bastião de Pedra com 4 Torres e Portão de Ferro
    b.box(0, 0.34, 0, 1.14, 0.86, 1.04, C_STONE, { tex: 2, u: 2 });
    b.box(0, 0.34, 0.53, 0.38, 0.50, 0.08, C_IRON, { tex: 1 });
    for (const sx of [-0.56, 0.56]) {
      for (const sz of [-0.50, 0.50]) {
        b.prism(sx, 0.34, sz, 0.22, 0.22, 0.20, 0.20, 1.28, C_STONE, { tex: 3, sides: 6 });
        b.prism(sx, 1.62, sz, 0.26, 0.26, 0.03, 0.03, 0.44, teamMuted, { tex: 4, sides: 6 });
      }
    }
    b.box(0, 1.20, 0, 0.58, 0.60, 0.54, C_CREAM, { tex: 2 });
    b.sign('FORTE', 0, 1.18, 0.55, 0.026, C_IRON, C_PAPER);
  } else {
    // COFRE · Pirâmide Blindada de Aço e Ouro
    b.box(0, 0.34, 0, 1.30, 0.74, 1.12, C_IRON, { tex: 4, u: 2 });
    b.box(0, 1.00, 0, 1.36, 0.10, 1.18, C_GOLD, { tex: 1 });
    b.prism(0, 1.10, 0, 0.80, 0.74, 0.04, 0.04, 1.28, C_GOLD, { tex: 1, sides: 4, rotY: Math.PI / 4 });
    b.box(0, 0.40, 0.57, 0.36, 0.46, 0.06, teamMuted, { tex: 1 });
    b.sign('COFRE', 0, 0.96, 0.59, 0.026, C_IRON, C_PAPER);
  }
  return b.toGeometry();
}

/** 4 níveis de edifícios de vila com texturas reais do MustacheAI (pedra, chapa corrugada, vigas de ferro, vidro âmbar). */
export function buildHouseTierGeometry(tier: 1 | 2 | 3 | 4): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const teamTag: RGB = [1, 1, 1];
  if (tier === 1) {
    // Cabana alpina/oficina de pedra, vigas de ferro, telhado corrugado e janela âmbar
    b.box(0, 0.0, 0, 0.48, 0.07, 0.44, C_IRON, { tex: 2 });
    b.box(0, 0.07, 0, 0.42, 0.28, 0.38, C_CREAM, { tex: 2 });
    b.prism(0, 0.35, 0, 0.36, 0.32, 0.04, 0.24, 0.24, teamTag, { tex: 4, sides: 4, rotY: Math.PI / 4, team: 1 });
    b.box(0, 0.14, 0.20, 0.14, 0.13, 0.03, C_IRON, { tex: 1 });
    b.box(0, 0.16, 0.215, 0.10, 0.09, 0.02, C_GLASS_LIT, { tex: 8.30 });
    b.box(0.14, 0.36, -0.08, 0.08, 0.24, 0.08, C_IRON, { tex: 1 });
  } else if (tier === 2) {
    // Oficina/Sobrado industrial com pilastras, telhado corrugado e 2 andares
    b.box(0, 0.0, 0, 0.54, 0.08, 0.48, C_IRON, { tex: 2 });
    b.box(0, 0.08, 0, 0.48, 0.48, 0.42, C_STONE, { tex: 3 });
    for (const sx of [-0.23, 0.23]) b.box(sx, 0.08, 0.22, 0.05, 0.48, 0.05, C_IRON, { tex: 1 });
    b.prism(0, 0.56, 0, 0.42, 0.36, 0.04, 0.28, 0.28, teamTag, { tex: 4, sides: 4, rotY: Math.PI / 4, team: 1 });
    for (const wy of [0.18, 0.38]) {
      b.box(-0.10, wy, 0.22, 0.10, 0.11, 0.03, C_GLASS_LIT, { tex: 8.30 });
      b.box(0.10, wy, 0.22, 0.10, 0.11, 0.03, C_GLASS_LIT, { tex: 8.30 });
    }
  } else if (tier === 3) {
    // Galpão de tijolo/chapa com faixa da equipe, chaminé metálica e caixilhos
    b.box(0, 0.0, 0, 0.58, 0.08, 0.52, C_IRON, { tex: 2 });
    b.box(0, 0.08, 0, 0.54, 0.62, 0.46, C_BRICK, { tex: 4 });
    b.box(0, 0.60, 0, 0.58, 0.10, 0.50, teamTag, { tex: 1, team: 1 });
    b.prism(0.18, 0.70, -0.14, 0.075, 0.075, 0.055, 0.055, 0.40, C_IRON, { tex: 1, sides: 6 });
    for (const wy of [0.20, 0.42]) {
      for (const wx of [-0.14, 0.14]) b.box(wx, wy, 0.24, 0.14, 0.11, 0.03, C_GLASS_LIT, { tex: 8.30 });
    }
  } else {
    // Torre de aço e vidro com vigas, coroa da facção e antena
    b.box(0, 0.0, 0, 0.56, 0.10, 0.54, C_IRON, { tex: 2 });
    b.box(0, 0.10, 0, 0.50, 0.98, 0.48, C_STEEL, { tex: 4 });
    b.box(0, 0.98, 0, 0.54, 0.12, 0.52, teamTag, { tex: 1, team: 1 });
    b.box(0, 1.10, 0, 0.26, 0.18, 0.26, C_IRON, { tex: 1 });
    for (const wy of [0.24, 0.46, 0.68, 0.86]) {
      b.box(-0.11, wy, 0.25, 0.11, 0.10, 0.03, C_GLASS_LIT, { tex: 8.30 });
      b.box(0.11, wy, 0.25, 0.11, 0.10, 0.03, C_GLASS_LIT, { tex: 8.30 });
    }
  }
  return b.toGeometry();
}

/** Suprimentos do vale fértil: palete + caixotes ripados estilo Fábrica de Enlatados (zero cubos amarelos!). */
export function buildSupplyCrateGeometry(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const w3: RGB = [0.33, 0.27, 0.22];
  const w1: RGB = [0.48, 0.39, 0.31];
  for (const dx of [-0.18, 0, 0.18]) b.box(dx, 0, 0, 0.06, 0.05, 0.46, w3, { tex: 1 });
  b.box(0, 0.05, 0, 0.54, 0.04, 0.48, w1, { tex: 0 });
  b.crate(-0.08, 0.09, 0.02, 0.34, 0.32, 0.26, false);
  b.crate(0.14, 0.09, -0.06, 0.24, 0.24, 0.20, false);
  b.crate(-0.04, 0.35, 0.0, 0.24, 0.22, 0.18, false);
  return b.toGeometry();
}

/** Navio / Caravela MustacheAI para patrulha e comércio costeiro no mapa estilo Civilization. */
export function buildBoatGeometry(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  b.prism(0, 0.0, 0, 0.22, 0.48, 0.29, 0.58, 0.22, C_WOOD, { tex: 1, sides: 6 });
  b.box(0, 0.20, -0.18, 0.34, 0.14, 0.26, C_WOOD, { tex: 1 });
  b.box(0, 0.22, 0.08, 0.30, 0.06, 0.34, C_CREAM, { tex: 2 });
  b.taper([0, 0.20, 0.04], [0, 1.08, 0.04], 0.036, 0.026, C_IRON, { tex: 1, sides: 5 });
  // Vela quadrada principal na cor da facção + faixa creme + flâmula no topo
  b.box(0, 0.88, 0.06, 0.62, 0.04, 0.04, C_WOOD, { tex: 1 });
  b.box(0, 0.42, 0.08, 0.56, 0.44, 0.035, [1, 1, 1], { tex: 7, team: 1 });
  b.box(0, 0.58, 0.095, 0.56, 0.10, 0.03, C_PAPER, { tex: 7 });
  b.tri([0, 1.06, 0.04], [0, 0.94, 0.04], [0, 1.00, -0.26], [1, 1, 1], { tex: 7, team: 1.3 });
  b.tri([0, 1.06, 0.04], [0, 1.00, -0.26], [0, 0.94, 0.04], [1, 1, 1], { tex: 7, team: 1.3 });
  return b.toGeometry();
}

/** Caravana mercante coberta (estilo Civilization + MustacheAI Enlatados) trafegando pelas estradas hexagonais. */
export function buildCartGeometry(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  // Chassi de madeira + 4 rodas ferradas + varais frontais
  b.box(0, 0.14, 0, 0.38, 0.12, 0.58, C_WOOD, { tex: 1 });
  b.crate(0, 0.26, -0.18, 0.30, 0.20, 0.20, false);
  // Toldo arqueado na cor da facção com armação creme
  b.box(0, 0.26, 0.06, 0.36, 0.24, 0.36, [1, 1, 1], { tex: 7, team: 1 });
  b.prism(0, 0.50, 0.06, 0.21, 0.21, 0.12, 0.18, 0.14, [1, 1, 1], { tex: 7, sides: 6, team: 1.25 });
  b.box(0, 0.28, 0.245, 0.28, 0.18, 0.03, C_PAPER, { tex: 7 });
  // Lanterna âmbar frontal
  b.box(0, 0.28, 0.30, 0.08, 0.09, 0.06, C_GLASS_LIT, { tex: 8.30 });
  for (const sx of [-0.21, 0.21]) {
    for (const sz of [-0.16, 0.16]) {
      b.box(sx, 0.0, sz, 0.06, 0.20, 0.20, C_IRON, { tex: 1 });
      b.box(sx + (sx > 0 ? 0.02 : -0.02), 0.07, sz, 0.03, 0.07, 0.07, C_GOLD, { tex: 1 });
    }
  }
  return b.toGeometry();
}

/** Pedestal tático de unidade móvel (estilo Civilization em aço oxidado + anel da facção MustacheAI). */
export function buildUnitBaseGeometry(military: boolean): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const sides = military ? 6 : 10;
  const rOut = military ? 0.44 : 0.36;
  const rRing = military ? 0.37 : 0.30;
  const rIn = military ? 0.27 : 0.22;
  const h = military ? 0.055 : 0.042;
  const rotY = military ? Math.PI / 6 : 0;
  b.prism(0, 0.0, 0, rOut, rOut, rOut * 0.94, rOut * 0.94, h, C_IRON, { tex: 1, sides, rotY });
  b.prism(0, h, 0, rRing, rRing, rRing * 0.96, rRing * 0.96, 0.018, [1, 1, 1], { tex: 0, sides, rotY, team: 1 });
  b.prism(0, h + 0.018, 0, rIn, rIn, rIn * 0.95, rIn * 0.95, 0.010, C_STONE, { tex: 2, sides, rotY });
  if (military) {
    // Pontas douradas nos cantos frontais do hexágono militar
    for (const sx of [-0.22, 0.22]) b.box(sx, h + 0.008, 0.28, 0.06, 0.035, 0.06, C_GOLD, { tex: 1 });
  }
  return b.toGeometry();
}

/** Estandarte militar vertical de unidade móvel (estilo Civilization — haste de ferro + flâmula da facção). */
export function buildUnitBannerGeometry(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  b.taper([0, 0.0, 0], [0, 1.56, 0], 0.034, 0.024, C_IRON, { tex: 1, sides: 6 });
  b.prism(0, 1.54, 0, 0.075, 0.075, 0.012, 0.012, 0.17, C_GOLD, { tex: 1, sides: 4 });
  b.box(0.24, 1.44, 0, 0.48, 0.045, 0.045, C_IRON, { tex: 1 });
  // Flâmula vertical de estandarte (cor da facção + brasão claro central)
  b.box(0.24, 1.00, 0, 0.42, 0.44, 0.036, [1, 1, 1], { tex: 7, team: 1 });
  b.box(0.24, 1.14, 0.005, 0.24, 0.16, 0.044, [1, 1, 1], { tex: 0, team: 1.35 });
  b.box(0.24, 0.98, 0, 0.42, 0.045, 0.042, C_GOLD, { tex: 1 });
  return b.toGeometry();
}

/** Trecho de estrada pavimentada entre hexágonos vizinhos (laje escura `tex 2` + meio-fio metálico). */
export function buildHexRoadGeometry(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  b.box(0, 0.0, 0, 0.26, 0.022, 1.0, [0.34, 0.40, 0.44], { tex: 2, u: 1, v: 3 });
  b.box(-0.145, 0.0, 0, 0.036, 0.028, 1.0, C_IRON, { tex: 1 });
  b.box(0.145, 0.0, 0, 0.036, 0.028, 1.0, C_IRON, { tex: 1 });
  return b.toGeometry();
}

export function buildWindmillGeometry(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  b.prism(0, 0.0, 0, 0.26, 0.26, 0.15, 0.15, 0.76, C_STONE, { tex: 2, sides: 6 });
  b.prism(0, 0.76, 0, 0.20, 0.20, 0.02, 0.02, 0.26, [1, 1, 1], { tex: 4, sides: 6, team: 1 });
  b.box(0, 0.60, 0.19, 0.82, 0.09, 0.03, C_PAPER, { tex: 7 });
  b.box(0, 0.24, 0.19, 0.09, 0.82, 0.03, C_PAPER, { tex: 7 });
  b.box(0, 0.60, 0.21, 0.10, 0.10, 0.05, C_IRON, { tex: 1 });
  return b.toGeometry();
}

/** Palácio Cívico (SENADO) para Política — construído com atlas MustacheAI completo (pedra, aço, corrugado, âmbar, placa). */
export function buildCivicPalaceGeometry(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  b.box(0, 0.0, 0, 3.5, 0.26, 3.0, C_IRON, { tex: 2, u: 2, v: 2 });
  b.box(0, 0.26, 0, 3.1, 0.18, 2.6, C_STONE, { tex: 2, u: 2, v: 2 });
  b.box(0, 0.44, -0.1, 2.4, 1.32, 1.85, C_CREAM, { tex: 3, u: 2 });
  for (const cx of [-0.90, -0.32, 0.32, 0.90]) {
    b.prism(cx, 0.44, 0.92, 0.12, 0.12, 0.11, 0.11, 1.24, C_PAPER, { tex: 0, sides: 6 });
  }
  b.box(0, 1.68, 0.42, 2.58, 0.18, 1.32, C_IRON, { tex: 1 });
  b.prism(0, 1.86, 0.42, 1.58, 0.92, 0.14, 0.72, 0.56, C_STEEL, { tex: 4, sides: 4, rotY: Math.PI / 4 });
  b.prism(0, 1.78, -0.15, 0.92, 0.92, 0.84, 0.84, 0.44, C_STONE, { tex: 2, sides: 8 });
  b.prism(0, 2.22, -0.15, 0.86, 0.86, 0.20, 0.20, 0.68, C_STEEL, { tex: 4, sides: 8 });
  b.prism(0, 2.90, -0.15, 0.15, 0.15, 0.03, 0.03, 0.42, C_GOLD, { tex: 1, sides: 6 });
  for (const wx of [-0.70, 0, 0.70]) {
    b.box(wx, 0.78, 0.83, 0.30, 0.48, 0.04, C_IRON, { tex: 1 });
    b.box(wx, 0.82, 0.85, 0.22, 0.40, 0.03, C_GLASS_LIT, { tex: 8.30 });
  }
  b.sign('SENADO', 0, 1.72, 1.04, 0.055, C_IRON, C_PAPER);
  return b.toGeometry();
}

export { C_ZINC };
export { buildMustacheRig as buildArchetypeRig, type ArticulatedRig } from './mustacheCast';
