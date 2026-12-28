/**
 * Elenco de personagens 3D low-poly esculpidos 1:1 a partir do MustacheAI Arena
 * (port direto de `personagens-novos.mjs`, `iris-provisoria.mjs`, `operarios.mjs` e `lata.mjs`),
 * com articulação de pernas/braços e máscara `aTeam` para vestir a cor da facção da simulação.
 */
import * as THREE from 'three';
import { LowPolyBuilder, type CharacterArchetype, type RGB } from './arenaStyle';

export interface ArticulatedRig {
  body: THREE.BufferGeometry;
  leftLeg: THREE.BufferGeometry;
  rightLeg: THREE.BufferGeometry;
  leftArm: THREE.BufferGeometry;
  rightArm: THREE.BufferGeometry;
  hipPivot: readonly [number, number, number];
  shoulderPivot: readonly [number, number, number];
  /** Personagens sem pernas separadas (Slime / Rainha de vestido sino) quicam o corpo todo. */
  hasLegs: boolean;
}

const PRETO: RGB = [0.08, 0.06, 0.06];
const BRANCO: RGB = [0.97, 0.96, 0.93];
const CREME: RGB = [0.96, 0.90, 0.76];
const PELE: RGB = [0.93, 0.68, 0.54];
const NARIZ: RGB = [0.94, 0.55, 0.45];
const BOTA: RGB = [0.34, 0.22, 0.14];
const BORRACHA: RGB = [0.23, 0.26, 0.23];
const SOLA: RGB = [0.16, 0.18, 0.17];
const METAL: RGB = [0.76, 0.79, 0.82];
const ACO: RGB = [0.56, 0.60, 0.62];
const ACO_ESC: RGB = [0.36, 0.40, 0.42];
const CABO: RGB = [0.56, 0.37, 0.20];
const OURO: RGB = [0.97, 0.76, 0.26];
const TEAM: RGB = [1, 1, 1];

const ip = (a: readonly [number, number, number], b: readonly [number, number, number], t: number): [number, number, number] => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

function emptyGeo(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  return b.toGeometry();
}

/** 1:1 `anaoJade` (personagens-novos.mjs) — Anão Mineiro com gorro pontudo, barbona branca e picareta. */
function buildMinerRig(): ArticulatedRig {
  const body = new LowPolyBuilder();
  const lLeg = new LowPolyBuilder();
  const rLeg = new LowPolyBuilder();
  const lArm = new LowPolyBuilder();
  const rArm = new LowPolyBuilder();
  const luva: RGB = [0.42, 0.27, 0.16];
  const fivela: RGB = [0.90, 0.74, 0.32];
  const hipX = 0.17, hipY = 0.42;
  const shX = 0.38, shY = 1.00;

  for (const [sign, leg] of [[-1, lLeg], [1, rLeg]] as const) {
    const sx = sign * hipX;
    leg.box(sx, 0.0, 0.05, 0.27, 0.20, 0.38, BOTA, { tex: 9 });
    leg.prism(sx, 0.18, 0, 0.14, 0.14, 0.15, 0.15, 0.26, TEAM, { tex: 9, sides: 6, team: 0.55 });
    leg.translate(-sx, -hipY, 0);
  }

  // Macacão atarracado, camisa creme, cinto e fivela
  body.prism(0, 0.38, 0, 0.40, 0.34, 0.42, 0.36, 0.34, TEAM, { tex: 9, sides: 8, team: 1 });
  body.prism(0, 0.70, 0, 0.40, 0.34, 0.33, 0.29, 0.34, CREME, { tex: 9, sides: 8 });
  body.box(0, 0.66, 0.24, 0.40, 0.32, 0.10, TEAM, { tex: 9, team: 1 });
  body.prism(0, 0.64, 0, 0.44, 0.38, 0.44, 0.38, 0.09, BOTA, { tex: 9, sides: 8 });
  body.box(0, 0.63, 0.38, 0.15, 0.12, 0.04, fivela, { tex: 9 });
  // Cabeça, barbona branca em cunha, bigode, nariz e olhos
  body.prism(0, 1.02, 0.02, 0.25, 0.23, 0.25, 0.23, 0.30, PELE, { tex: 9, sides: 8 });
  body.prism(0, 0.58, 0.20, 0.05, 0.04, 0.31, 0.17, 0.60, BRANCO, { tex: 9, sides: 7 });
  body.box(0, 1.11, 0.27, 0.36, 0.09, 0.10, BRANCO, { tex: 9 });
  body.box(0, 1.15, 0.31, 0.11, 0.10, 0.08, NARIZ, { tex: 9 });
  for (const s of [-1, 1]) body.box(s * 0.10, 1.23, 0.25, 0.055, 0.055, 0.03, PRETO, { tex: -1 });
  // Gorro pontudo dobrado com barra e pompom creme
  body.prism(0, 1.28, 0, 0.29, 0.27, 0.29, 0.27, 0.11, CREME, { tex: 9, sides: 10 });
  body.prism(0, 1.38, 0, 0.27, 0.25, 0.03, 0.03, 0.82, TEAM, { tex: 9, sides: 8, tiltZ: 0.48, team: 1 });
  body.box(-0.38, 2.02, 0, 0.17, 0.17, 0.17, CREME, { tex: 9 });

  // Braço esquerdo com luva
  lArm.taper([-shX, shY, 0], [-0.47, 0.74, 0.08], 0.11, 0.10, CREME, { tex: 9, sides: 6 });
  lArm.box(-0.48, 0.60, 0.09, 0.18, 0.17, 0.18, luva, { tex: 9 });
  lArm.translate(shX, -shY, 0);

  // Braço direito segurando grande picareta em diagonal na frente do corpo
  rArm.taper([shX, shY, 0], [0.42, 0.80, 0.24], 0.11, 0.10, CREME, { tex: 9, sides: 6 });
  rArm.box(0.42, 0.68, 0.28, 0.18, 0.17, 0.18, luva, { tex: 9 });
  const base: [number, number, number] = [-0.06, 0.40, 0.40];
  const topo: [number, number, number] = [0.66, 1.78, 0.14];
  rArm.taper(base, topo, 0.055, 0.05, CABO, { tex: 9, sides: 6 });
  const d = [topo[0] - base[0], topo[1] - base[1], topo[2] - base[2]];
  const dl = Math.hypot(d[0], d[1], d[2]);
  const u = [d[0] / dl, d[1] / dl, d[2] / dl];
  const pl = Math.hypot(u[1], u[0]);
  const perp = [u[1] / pl, -u[0] / pl, 0];
  const ponto = (t: number, k: number): [number, number, number] => [
    topo[0] + perp[0] * t - u[0] * k,
    topo[1] + perp[1] * t - u[1] * k,
    topo[2] + perp[2] * t - u[2] * k,
  ];
  rArm.prism(topo[0], topo[1] - 0.12, topo[2], 0.08, 0.08, 0.08, 0.08, 0.16, METAL, { tex: 9, sides: 6 });
  rArm.chain([ponto(0, 0), ponto(0.30, 0.04), ponto(0.56, 0.16)], [0.085, 0.06, 0.02], METAL, { tex: 9, sides: 5 });
  rArm.chain([ponto(0, 0), ponto(-0.30, 0.04), ponto(-0.56, 0.16)], [0.085, 0.06, 0.02], METAL, { tex: 9, sides: 5 });
  rArm.translate(-shX, -shY, 0);

  return { body: body.toGeometry(), leftLeg: lLeg.toGeometry(), rightLeg: rLeg.toGeometry(), leftArm: lArm.toGeometry(), rightArm: rArm.toGeometry(), hipPivot: [hipX, hipY, 0], shoulderPivot: [shX, shY, 0], hasLegs: true };
}

/** 1:1 `slimeCobre` (personagens-novos.mjs) — Slime de metal líquido (`tex: 10`) com lâmina esticável. */
function buildSlimeRig(): ArticulatedRig {
  const body = new LowPolyBuilder();
  const rArm = new LowPolyBuilder();
  const boca: RGB = [0.16, 0.05, 0.03];
  const dente: RGB = [1.0, 0.88, 0.70];

  body.prism(0, 0.0, 0, 0.66, 0.58, 0.54, 0.48, 0.09, TEAM, { tex: 10, sides: 9, team: 0.55 });
  for (const [x, z, r] of [[-0.62, 0.30, 0.10], [0.55, 0.42, 0.08], [0.20, -0.62, 0.09]]) {
    body.prism(x, 0.0, z, r, r, r * 0.7, r * 0.7, 0.06, TEAM, { tex: 10, sides: 6, team: 0.55 });
  }
  body.prism(0, 0.07, 0, 0.52, 0.46, 0.58, 0.50, 0.24, TEAM, { tex: 10, sides: 8, team: 1 });
  body.prism(0, 0.31, 0, 0.58, 0.50, 0.46, 0.41, 0.36, TEAM, { tex: 10, sides: 8, team: 1 });
  body.prism(0, 0.67, 0, 0.46, 0.41, 0.34, 0.30, 0.34, TEAM, { tex: 10, sides: 8, team: 1 });
  body.prism(0, 1.01, 0, 0.34, 0.30, 0.20, 0.18, 0.26, TEAM, { tex: 10, sides: 8, team: 1 });
  body.chain([[0, 1.25, 0], [0.05, 1.50, -0.04], [-0.07, 1.70, -0.02], [-0.25, 1.74, 0.05]], [0.20, 0.13, 0.08, 0.025], TEAM, { tex: 10, sides: 6, team: 1 });
  body.taper([-0.40, 0.66, 0.10], [-0.50, 0.28, 0.16], 0.10, 0.07, TEAM, { tex: 10, sides: 6, team: 1 });
  body.prism(-0.50, 0.20, 0.16, 0.07, 0.07, 0.04, 0.04, 0.10, TEAM, { tex: 10, sides: 6, team: 1.3 });
  body.taper([0.38, 0.40, -0.18], [0.46, 0.16, -0.22], 0.08, 0.06, TEAM, { tex: 10, sides: 6, team: 1 });
  for (const s of [-1, 1]) {
    body.taper([s * 0.05, 1.08, 0.30], [s * 0.22, 1.15, 0.24], 0.045, 0.03, boca, { tex: -1, sides: 4 });
  }
  body.box(0, 0.78, 0.32, 0.40, 0.15, 0.08, boca, { tex: -1 });
  for (let i = 0; i < 4; i++) {
    const x0 = -0.18 + i * 0.09;
    body.tri([x0, 0.93, 0.365], [x0 + 0.09, 0.93, 0.365], [x0 + 0.045, 0.85, 0.37], dente, { tex: -1 });
    if (i < 3) body.tri([x0 + 0.045, 0.78, 0.365], [x0 + 0.135, 0.78, 0.365], [x0 + 0.09, 0.85, 0.37], dente, { tex: -1 });
  }

  // Lâmina tentáculo articulada no pivô direito
  const root: [number, number, number] = [0.30, 0.66, 0.08];
  rArm.chain([root, [0.52, 0.95, 0.18], [0.60, 1.22, 0.30]], [0.15, 0.10, 0.075], TEAM, { tex: 10, sides: 6, team: 1 });
  rArm.blade([0.58, 1.18, 0.28], [0.80, 1.95, 0.56], [0.94, 0, -0.34], 0.17, 0.05, TEAM, { tex: 10, team: 1.3 });
  rArm.translate(-root[0], -root[1], -root[2]);

  return { body: body.toGeometry(), leftLeg: emptyGeo(), rightLeg: emptyGeo(), leftArm: emptyGeo(), rightArm: rArm.toGeometry(), hipPivot: [0, 0, 0], shoulderPivot: root, hasLegs: false };
}

/** 1:1 `bruxaOuro` (personagens-novos.mjs) — Bruxa da natureza com galhada de veado e cajado-foice. */
function buildWitchRig(): ArticulatedRig {
  const body = new LowPolyBuilder();
  const lLeg = new LowPolyBuilder();
  const rLeg = new LowPolyBuilder();
  const lArm = new LowPolyBuilder();
  const rArm = new LowPolyBuilder();
  const pelePalida: RGB = [0.95, 0.82, 0.74];
  const cabelo: RGB = [0.07, 0.06, 0.07];
  const galhada: RGB = [0.90, 0.72, 0.46];
  const lamina: RGB = [0.66, 0.69, 0.73];
  const hipX = 0.13, hipY = 0.42;
  const shX = 0.30, shY = 1.06;

  for (const [sign, leg] of [[-1, lLeg], [1, rLeg]] as const) {
    const sx = sign * hipX;
    leg.box(sx, 0.0, 0.06, 0.19, 0.20, 0.30, BOTA, { tex: 9 });
    leg.prism(sx, 0.18, 0, 0.09, 0.09, 0.09, 0.09, 0.26, BOTA, { tex: 9, sides: 6 });
    leg.translate(-sx, -hipY, 0);
  }

  body.prism(0, 0.16, 0, 0.47, 0.41, 0.25, 0.21, 0.64, TEAM, { tex: 9, sides: 8, team: 1 });
  body.prism(0, 0.14, 0, 0.49, 0.43, 0.47, 0.41, 0.10, OURO, { tex: 9, sides: 8 });
  body.prism(0, 0.78, 0, 0.24, 0.20, 0.29, 0.23, 0.34, TEAM, { tex: 9, sides: 8, team: 1 });
  body.prism(0, 0.76, 0, 0.27, 0.23, 0.27, 0.23, 0.10, OURO, { tex: 9, sides: 8 });
  body.box(0.06, 0.40, 0.30, 0.10, 0.38, 0.05, OURO, { tex: 9 });
  body.prism(0, 0.98, 0, 0.36, 0.29, 0.22, 0.19, 0.18, TEAM, { tex: 9, sides: 8, team: 0.55 });
  body.box(0, 0.66, -0.15, 0.50, 0.78, 0.18, cabelo, { tex: 9 });
  for (const s of [-1, 1]) body.box(s * 0.21, 0.84, 0.02, 0.10, 0.54, 0.22, cabelo, { tex: 9 });
  body.prism(0, 1.12, 0.02, 0.21, 0.19, 0.22, 0.20, 0.30, pelePalida, { tex: 9, sides: 8 });
  body.prism(0, 1.34, -0.01, 0.25, 0.23, 0.17, 0.15, 0.16, cabelo, { tex: 9, sides: 8 });
  for (const s of [-1, 1]) body.box(s * 0.08, 1.25, 0.22, 0.05, 0.04, 0.03, PRETO, { tex: -1 });
  body.prism(0, 1.36, 0, 0.24, 0.22, 0.24, 0.22, 0.06, OURO, { tex: 9, sides: 8 });
  body.box(0, 1.36, 0.22, 0.08, 0.08, 0.04, OURO, { tex: 9 });
  for (const s of [-1, 1]) {
    body.chain([[s * 0.15, 1.44, 0], [s * 0.40, 1.84, -0.04], [s * 0.50, 2.26, -0.02]], [0.06, 0.046, 0.026], galhada, { tex: 9, sides: 5 });
    body.taper([s * 0.33, 1.74, -0.03], [s * 0.20, 2.06, 0.02], 0.04, 0.018, galhada, { tex: 9, sides: 5 });
    body.taper([s * 0.44, 2.00, -0.03], [s * 0.70, 2.18, 0.0], 0.038, 0.018, galhada, { tex: 9, sides: 5 });
    body.taper([s * 0.30, 1.62, -0.03], [s * 0.58, 1.66, 0.04], 0.04, 0.018, galhada, { tex: 9, sides: 5 });
  }

  lArm.taper([-shX, shY, 0], [-0.40, 0.76, 0.08], 0.09, 0.08, TEAM, { tex: 9, sides: 6, team: 1 });
  lArm.box(-0.41, 0.64, 0.09, 0.11, 0.12, 0.11, pelePalida, { tex: 9 });
  lArm.translate(shX, -shY, 0);

  rArm.taper([shX, shY, 0], [0.42, 0.80, 0.18], 0.09, 0.08, TEAM, { tex: 9, sides: 6, team: 1 });
  rArm.box(0.44, 0.70, 0.22, 0.11, 0.12, 0.11, pelePalida, { tex: 9 });
  rArm.taper([0.46, 0.04, 0.24], [0.46, 2.14, 0.24], 0.065, 0.06, CABO, { tex: 9, sides: 6 });
  rArm.prism(0.46, 1.96, 0.24, 0.09, 0.09, 0.09, 0.09, 0.09, OURO, { tex: 9, sides: 6 });
  rArm.chain([[0.46, 2.12, 0.24], [0.74, 2.20, 0.24], [1.00, 2.08, 0.24], [1.14, 1.84, 0.24]], [0.085, 0.075, 0.05, 0.012], lamina, { tex: 9, sides: 4 });
  for (const [dx, cor] of [[-0.06, [0.42, 0.26, 0.14] as RGB], [0.02, PRETO], [0.09, BRANCO]] as const) {
    rArm.box(0.46 + dx, 1.66 + Math.abs(dx), 0.30, 0.06, 0.26, 0.03, cor, { tex: 9 });
  }
  rArm.translate(-shX, -shY, 0);

  return { body: body.toGeometry(), leftLeg: lLeg.toGeometry(), rightLeg: rLeg.toGeometry(), leftArm: lArm.toGeometry(), rightArm: rArm.toGeometry(), hipPivot: [hipX, hipY, 0], shoulderPivot: [shX, shY, 0], hasLegs: true };
}

/** 1:1 `iris-provisoria.mjs` — Soberana de vestido em sino, gola em leque, coroa de pontas e cajado com lanterna. */
function buildQueenRig(): ArticulatedRig {
  const body = new LowPolyBuilder();
  const lArm = new LowPolyBuilder();
  const rArm = new LowPolyBuilder();
  const pelePalida: RGB = [0.95, 0.80, 0.72];
  const cabelo: RGB = [0.74, 0.76, 0.86];
  const gelo: RGB = [0.84, 0.95, 1.0];
  const lampa: RGB = [1.0, 0.90, 0.48];
  const shX = 0.30, shY = 1.06;

  body.prism(0, 0.03, 0, 0.60, 0.54, 0.24, 0.20, 0.86, TEAM, { tex: 9, sides: 10, team: 1 });
  body.prism(0, 0.01, 0, 0.62, 0.56, 0.58, 0.52, 0.11, BRANCO, { tex: 9, sides: 10 });
  body.prism(0, 0.86, 0, 0.22, 0.18, 0.27, 0.22, 0.30, TEAM, { tex: 9, sides: 8, team: 1 });
  body.prism(0, 1.00, 0, 0.40, 0.32, 0.20, 0.17, 0.20, TEAM, { tex: 9, sides: 8, team: 0.55 });
  const cLeque: [number, number, number] = [0, 1.10, -0.18];
  const arco: Array<[number, number, number]> = [];
  for (let k = 0; k <= 8; k++) {
    const th = (0.10 + 0.80 * (k / 8)) * Math.PI;
    arco.push([Math.cos(th) * 0.48, 1.10 + Math.sin(th) * 0.62, -0.24]);
  }
  for (let k = 0; k < 8; k++) {
    body.tri(cLeque, arco[k], arco[k + 1], TEAM, { tex: 9, team: 0.55 });
    body.tri(cLeque, arco[k + 1], arco[k], TEAM, { tex: 9, team: 0.55 });
  }
  body.prism(0, 1.16, 0.02, 0.20, 0.19, 0.21, 0.19, 0.28, pelePalida, { tex: 9, sides: 8 });
  body.prism(0, 1.36, -0.02, 0.24, 0.22, 0.16, 0.15, 0.14, cabelo, { tex: 9, sides: 8 });
  for (const s of [-1, 1]) body.box(s * 0.19, 1.12, -0.03, 0.10, 0.30, 0.30, cabelo, { tex: 9 });
  for (const s of [-1, 1]) body.box(s * 0.08, 1.30, 0.22, 0.05, 0.04, 0.03, PRETO, { tex: -1 });
  body.prism(0, 1.44, 0, 0.22, 0.20, 0.22, 0.20, 0.07, OURO, { tex: 9, sides: 10 });
  for (let k = -3; k <= 3; k++) {
    const f = k * 0.40;
    const alt = 0.48 - Math.abs(k) * 0.07;
    body.taper([Math.sin(f) * 0.18, 1.49, Math.cos(f) * 0.16 - 0.02], [Math.sin(f) * 0.30, 1.49 + alt, Math.cos(f) * 0.24 - 0.04], 0.055, 0.008, k % 2 ? gelo : OURO, { tex: 9, sides: 4 });
  }

  lArm.taper([-shX, shY, 0], [-0.42, 0.74, 0.10], 0.09, 0.13, TEAM, { tex: 9, sides: 6, team: 1 });
  lArm.box(-0.43, 0.62, 0.11, 0.12, 0.12, 0.12, pelePalida, { tex: 9 });
  lArm.translate(shX, -shY, 0);

  rArm.taper([shX, shY, 0], [0.42, 0.80, 0.18], 0.09, 0.13, TEAM, { tex: 9, sides: 6, team: 1 });
  rArm.box(0.44, 0.70, 0.22, 0.12, 0.12, 0.12, pelePalida, { tex: 9 });
  rArm.taper([0.46, 0.04, 0.24], [0.46, 1.92, 0.24], 0.05, 0.045, BRANCO, { tex: 9, sides: 6 });
  rArm.chain([[0.46, 1.92, 0.24], [0.53, 2.08, 0.24], [0.68, 2.12, 0.24], [0.78, 2.00, 0.24]], [0.045, 0.045, 0.042, 0.035], BRANCO, { tex: 9, sides: 6 });
  rArm.taper([0.78, 2.00, 0.24], [0.78, 1.88, 0.24], 0.015, 0.015, TEAM, { tex: 9, sides: 4, team: 0.55 });
  rArm.box(0.78, 1.56, 0.24, 0.22, 0.30, 0.22, TEAM, { tex: 9, team: 0.55 });
  rArm.box(0.78, 1.60, 0.24, 0.15, 0.22, 0.235, lampa, { tex: -1 });
  rArm.box(0.78, 1.60, 0.24, 0.235, 0.22, 0.15, lampa, { tex: -1 });
  rArm.prism(0.78, 1.86, 0.24, 0.15, 0.15, 0.02, 0.02, 0.09, TEAM, { tex: 9, sides: 4, team: 0.55 });
  rArm.translate(-shX, -shY, 0);

  return { body: body.toGeometry(), leftLeg: emptyGeo(), rightLeg: emptyGeo(), leftArm: lArm.toGeometry(), rightArm: rArm.toGeometry(), hipPivot: [0, 0, 0], shoulderPivot: [shX, shY, 0], hasLegs: false };
}

/** 1:1 `montarSupervisor` (operarios.mjs) — Traje de proteção esculpido em anéis, visor panorâmico de 10 lados, crachá e esfregão! */
function buildSupervisorRig(): ArticulatedRig {
  const S = 1.24; // Escala para alinhar altura (~1.85) com os demais personagens do elenco
  const body = new LowPolyBuilder();
  const lLeg = new LowPolyBuilder();
  const rLeg = new LowPolyBuilder();
  const lArm = new LowPolyBuilder();
  const rArm = new LowPolyBuilder();

  const bota: RGB = [0.25, 0.28, 0.24];
  const visorEsc: RGB = [0.16, 0.25, 0.26];
  const vidro: RGB = [0.27, 0.39, 0.40];
  const reflexo: RGB = [0.54, 0.64, 0.60];
  const reflexo2: RGB = [0.38, 0.49, 0.49];
  const junta: RGB = [0.30, 0.31, 0.25];
  const cinto: RGB = [0.34, 0.31, 0.24];
  const fecho: RGB = [0.64, 0.64, 0.54];
  const tinta: RGB = [0.34, 0.39, 0.38];
  const luva: RGB = [0.32, 0.31, 0.25];
  const corda: RGB = [0.91, 0.86, 0.77];
  const cordaSombra: RGB = [0.76, 0.73, 0.65];
  const cabo: RGB = [0.64, 0.51, 0.36];
  const tranca: RGB = [0.45, 0.45, 0.36];

  const hipX = 0.145 * S, hipY = 0.40 * S;
  const shX = 0.234 * S, shY = 0.774 * S;

  // Pernas e botas esculpidas em `ovo` com sola e faixa
  for (const [sign, leg] of [[-1, lLeg], [1, rLeg]] as const) {
    const sx = sign * 0.145 * S;
    leg.ovoid([sx, 0.040 * S, 0.043 * S], 0.123 * S, 0.040 * S, 0.187 * S, SOLA, { tex: 9 });
    leg.ovoid([sx, 0.101 * S, 0.042 * S], 0.116 * S, 0.076 * S, 0.174 * S, bota, { tex: 9 });
    leg.taper([sx, 0.122 * S, 0], [sign * 0.120 * S, 0.40 * S, 0], 0.100 * S, 0.100 * S, TEAM, { tex: 9, sides: 8, team: 1 });
    leg.taper([sx, 0.160 * S, 0], [sx, 0.224 * S, 0], 0.107 * S, 0.107 * S, bota, { tex: 9, sides: 8 });
    leg.taper([sx, 0.205 * S, 0], [sx, 0.236 * S, 0], 0.109 * S, 0.109 * S, TEAM, { tex: 9, sides: 10, team: 0.55 });
    leg.box(sign * 0.163 * S, 0.054 * S, 0.160 * S, 0.146 * S, 0.036 * S, 0.048 * S, BORRACHA, { tex: 9 });
    leg.translate(-sx, -hipY, 0);
  }

  // Corpo esculpido em 6 anéis elípticos + gola de borracha + cinto + filtro de ar + crachá rígido
  body.rings([0, 0, 0], [
    [0.30 * S, 0.166 * S, 0.120 * S], [0.39 * S, 0.240 * S, 0.172 * S], [0.54 * S, 0.254 * S, 0.194 * S],
    [0.75 * S, 0.285 * S, 0.188 * S], [0.863 * S, 0.222 * S, 0.155 * S], [0.933 * S, 0.120 * S, 0.111 * S],
  ], TEAM, { tex: 9, sides: 10, team: 1 });
  body.rings([0, 0.894 * S, 0], [[0, 0.155 * S, 0.128 * S], [0.029 * S, 0.171 * S, 0.139 * S], [0.065 * S, 0.155 * S, 0.121 * S]], BORRACHA, { tex: 9, sides: 10 });
  body.rings([0, 0, 0], [[0.449 * S, 0.250 * S, 0.191 * S], [0.480 * S, 0.254 * S, 0.197 * S], [0.513 * S, 0.255 * S, 0.198 * S]], cinto, { tex: 9, sides: 10 });
  body.box(-0.018 * S, 0.467 * S, 0.203 * S, 0.107 * S, 0.060 * S, 0.042 * S, fecho, { tex: 9 });
  body.box(0.248 * S, 0.509 * S, -0.069 * S, 0.100 * S, 0.115 * S, 0.126 * S, BORRACHA, { tex: 9 });
  // Crachá rígido com retrato e 3 linhas + bolso
  body.box(0.132 * S, 0.591 * S, 0.173 * S, 0.174 * S, 0.159 * S, 0.034 * S, TEAM, { tex: 9, team: 0.55 });
  body.box(0.132 * S, 0.605 * S, 0.193 * S, 0.143 * S, 0.119 * S, 0.016 * S, BORRACHA, { tex: 9 });
  body.box(0.132 * S, 0.616 * S, 0.204 * S, 0.124 * S, 0.092 * S, 0.011 * S, BRANCO, { tex: 9 });
  body.box(0.108 * S, 0.657 * S, 0.212 * S, 0.039 * S, 0.036 * S, 0.005 * S, tinta, { tex: -1 });
  for (let i = 0; i < 3; i++) body.box(0.149 * S, (0.633 + i * 0.019) * S, 0.212 * S, 0.034 * S, 0.006 * S, 0.005 * S, tinta, { tex: -1 });
  body.box(-0.139 * S, 0.599 * S, 0.175 * S, 0.157 * S, 0.123 * S, 0.040 * S, TEAM, { tex: 9, team: 0.55 });
  body.box(-0.139 * S, 0.686 * S, 0.202 * S, 0.163 * S, 0.041 * S, 0.019 * S, TEAM, { tex: 9, team: 1.3 });

  // Capuz arredondado em 7 anéis + pala superior
  body.rings([0, 0, 0], [
    [0.879 * S, 0.129 * S, 0.138 * S], [0.935 * S, 0.226 * S, 0.202 * S], [1.040 * S, 0.284 * S, 0.223 * S],
    [1.238 * S, 0.284 * S, 0.223 * S], [1.360 * S, 0.235 * S, 0.188 * S], [1.438 * S, 0.158 * S, 0.137 * S],
    [1.464 * S, 0.092 * S, 0.090 * S],
  ], TEAM, { tex: 9, sides: 12, team: 1 });
  body.rings([0, 0, 0], [[1.409 * S, 0.168 * S, 0.142 * S], [1.427 * S, 0.161 * S, 0.139 * S], [1.450 * S, 0.125 * S, 0.113 * S]], TEAM, { tex: 9, sides: 12, team: 1.3 });

  // Visor panorâmico recuado de 10 lados com reflexo duplo no vidro (1:1 de operarios.mjs!)
  const addVisor = (rx: number, ry: number, ze: number, batente: boolean) => {
    const vv = [[-0.53, -0.99], [0.58, -0.99], [0.93, -0.61], [1, 0.39], [0.75, 0.88], [0.41, 1.0], [-0.45, 1.0], [-0.81, 0.84], [-1, 0.41], [-0.91, -0.58]];
    const p = vv.map(([a, b]): [number, number, number] => [a * rx * S, (1.153 + b * ry) * S, (ze - 0.090 * a * a) * S]);
    const front = p.map(([a, b, c]): [number, number, number] => [a * 0.84, 1.153 * S + (b - 1.153 * S) * 0.80, c + 0.038 * S]);
    for (let i = 0; i < p.length; i++) body.quad(p[i], p[(i + 1) % p.length], front[(i + 1) % p.length], front[i], batente ? BORRACHA : junta, { tex: 9 });
    const center: [number, number, number] = [0, 1.15 * S, (ze + 0.067) * S];
    const paneCols = [visorEsc, vidro, vidro, visorEsc, vidro, vidro, vidro, visorEsc, visorEsc, visorEsc];
    for (let i = 0; i < front.length; i++) body.tri(center, front[i], front[(i + 1) % front.length], batente ? BORRACHA : paneCols[i], { tex: 9 });
    if (!batente) {
      const g = (a: number, b: number): [number, number, number] => [a * S, (1.15 + b) * S, (ze + 0.062 - (a / rx) ** 2 * 0.063) * S];
      body.quad(g(-0.130, 0.036), g(-0.052, 0.069), g(0.016, 0.066), g(-0.090, 0.026), reflexo, { tex: -1 });
      body.quad(g(0.033, 0.058), g(0.077, 0.048), g(0.096, 0.037), g(0.049, 0.044), reflexo2, { tex: -1 });
    }
  };
  addVisor(0.265, 0.190, 0.257, true);
  addVisor(0.221, 0.149, 0.297, false);
  for (const s of [-1, 1]) {
    body.taper([s * 0.224 * S, 1.015 * S, 0.011 * S], [s * 0.309 * S, 1.015 * S, 0.011 * S], 0.084 * S, 0.084 * S, BORRACHA, { tex: 9, sides: 8 });
    body.taper([s * 0.306 * S, 1.015 * S, 0.011 * S], [s * 0.322 * S, 1.015 * S, 0.011 * S], 0.061 * S, 0.061 * S, ACO, { tex: 9, sides: 8 });
  }

  // Braço esquerdo segurando o esfregão/bastão de cordas clássico do Supervisor
  const buildArm = (arm: LowPolyBuilder, omb: [number, number, number], cot: [number, number, number], mao: [number, number, number], s: number) => {
    arm.taper(omb, cot, 0.089 * S, 0.089 * S, TEAM, { tex: 9, sides: 8, team: 1 });
    arm.ovoid(cot, 0.090 * S, 0.092 * S, 0.087 * S, TEAM, { tex: 9, sides: 8, team: 1 });
    arm.taper(cot, mao, 0.075 * S, 0.075 * S, TEAM, { tex: 9, sides: 8, team: 1 });
    arm.taper(ip(cot, mao, 0.72), ip(cot, mao, 0.91), 0.083 * S, 0.083 * S, TEAM, { tex: 9, sides: 8, team: 1.3 });
    arm.taper(ip(cot, mao, 0.89), mao, 0.070 * S, 0.070 * S, BORRACHA, { tex: 9, sides: 8 });
    arm.ovoid(mao, 0.080 * S, 0.071 * S, 0.079 * S, luva, { tex: 9, sides: 8 });
    arm.ovoid([mao[0] + s * 0.042 * S, mao[1] + 0.032 * S, mao[2] + 0.020 * S], 0.034 * S, 0.037 * S, 0.037 * S, luva, { tex: 9, sides: 8 });
  };
  buildArm(lArm, [-shX, shY, 0], [-0.311 * S, 0.604 * S, 0.093 * S], [-0.351 * S, 0.753 * S, 0.126 * S], 1);
  const B: [number, number, number] = [-0.331 * S, 0.232 * S, 0.222 * S];
  const T: [number, number, number] = [-0.395 * S, 1.449 * S, 0.032 * S];
  lArm.taper(B, T, 0.037 * S, 0.037 * S, cabo, { tex: 9, sides: 8 });
  lArm.taper(ip(B, T, 0.36), ip(B, T, 0.49), 0.034 * S, 0.034 * S, BORRACHA, { tex: 9, sides: 8 });
  lArm.rings(B, [[-0.017 * S, 0.110 * S, 0.085 * S], [0.051 * S, 0.080 * S, 0.062 * S], [0.076 * S, 0.040 * S, 0.040 * S]], tranca, { tex: 9, sides: 10 });
  const cordas = [[-0.16, 0.03, 0.06], [-0.11, 0.02, -0.07], [-0.05, 0.03, 0.12], [0.02, 0.02, 0.15], [0.10, 0.03, 0.08], [0.16, 0.03, -0.05], [0.05, 0.02, -0.12], [-0.12, 0.03, -0.12]];
  cordas.forEach(([dx, dy, dz], i) => {
    const p: [number, number, number] = [B[0] + dx * 0.4 * S, B[1] + 0.008 * S, B[2] + dz * 0.34 * S];
    const meio: [number, number, number] = [B[0] + dx * 0.7 * S, 0.145 * S, B[2] + dz * 0.71 * S];
    const fim: [number, number, number] = [B[0] + dx * S, (dy + 0.013) * S, B[2] + dz * S];
    const col = i % 3 === 1 ? cordaSombra : corda;
    lArm.taper(fim, meio, 0.030 * S, 0.030 * S, col, { tex: 9, sides: 6 });
    lArm.taper(meio, p, 0.033 * S, 0.033 * S, col, { tex: 9, sides: 6 });
  });
  lArm.translate(shX, -shY, 0);

  buildArm(rArm, [shX, shY, 0], [0.323 * S, 0.606 * S, 0.038 * S], [0.313 * S, 0.438 * S, 0.125 * S], -1);
  rArm.translate(-shX, -shY, 0);

  return { body: body.toGeometry(), leftLeg: lLeg.toGeometry(), rightLeg: rLeg.toGeometry(), leftArm: lArm.toGeometry(), rightArm: rArm.toGeometry(), hipPivot: [hipX, hipY, 0], shoulderPivot: [shX, shY, 0], hasLegs: true };
}

/** 1:1 `montarLata` (lata.mjs) — Lata Boxeadora com bandana e pontas, olhão bravo, narigão, dentes cerrados e luvas de boxe! */
function buildFighterRig(): ArticulatedRig {
  const S = 0.80;
  const body = new LowPolyBuilder();
  const lLeg = new LowPolyBuilder();
  const rLeg = new LowPolyBuilder();
  const lArm = new LowPolyBuilder();
  const rArm = new LowPolyBuilder();

  const papel: RGB = [0.95, 0.89, 0.76];
  const boca: RGB = [0.23, 0.04, 0.07];
  const braco: RGB = [0.17, 0.16, 0.20];
  const sapato: RGB = [0.12, 0.11, 0.14];
  const faixa: RGB = [0.98, 0.97, 0.93];
  const faixaS: RGB = [0.79, 0.76, 0.68];
  const narizCor: RGB = [0.91, 0.54, 0.28];
  const R = 0.47 * S, Y0 = 0.30 * S, Y1 = 1.46 * S;
  const hipX = 0.26 * S, hipY = Y0 + 0.04 * S;
  const shX = R - 0.04 * S, shY = Y0 + 0.66 * S;

  // Pernas e tênis de boxeador cano alto com sola branca
  for (const [sign, leg] of [[-1, lLeg], [1, rLeg]] as const) {
    const px = sign * hipX;
    leg.taper([px * 0.88, hipY, 0], [px, 0.22 * S, 0], 0.062 * S, 0.062 * S, braco, { tex: 9, sides: 7 });
    leg.ovoid([px, 0.13 * S, 0.10 * S], 0.17 * S, 0.11 * S, 0.27 * S, sapato, { tex: 9, sides: 10 });
    leg.rings([px, 0.0, 0.10 * S], [[0, 0.175 * S, 0.28 * S], [0.045 * S, 0.175 * S, 0.28 * S]], BRANCO, { tex: 9, sides: 10 });
    leg.taper([px - 0.165 * S, 0.16 * S, 0.13 * S], [px + 0.165 * S, 0.16 * S, 0.13 * S], 0.028 * S, 0.028 * S, BRANCO, { tex: 9, sides: 6 });
    leg.translate(-px, -hipY, 0);
  }

  // Corpo cilíndrico da lata na cor da equipe + frisos metálicos + tampa de aço + argola + rótulo
  body.rings([0, 0, 0], [[Y0, R, R], [Y1, R, R]], TEAM, { tex: 9, sides: 14, team: 1 });
  const rim = R + 0.025 * S;
  body.rings([0, 0, 0], [[Y0 - 0.03 * S, rim, rim], [Y0 + 0.055 * S, rim, rim]], METAL, { tex: 9, sides: 14 });
  body.rings([0, 0, 0], [[Y1 - 0.055 * S, rim, rim], [Y1 + 0.04 * S, rim, rim]], METAL, { tex: 9, sides: 14 });
  body.rings([0, 0, 0], [[Y1 + 0.035 * S, R - 0.03 * S, R - 0.03 * S], [Y1 + 0.062 * S, R - 0.05 * S, R - 0.05 * S]], ACO, { tex: 9, sides: 14 });
  body.rings([0, 0, 0], [[Y1 + 0.055 * S, R - 0.14 * S, R - 0.14 * S], [Y1 + 0.078 * S, R - 0.15 * S, R - 0.15 * S]], TEAM, { tex: 9, sides: 14, team: 1 });
  body.rings([-0.02 * S, 0, 0.02 * S], [[Y1 + 0.075 * S, 0.18 * S, 0.11 * S], [Y1 + 0.118 * S, 0.18 * S, 0.11 * S]], ACO_ESC, { tex: 9, sides: 10, caps: false });
  body.rings([-0.02 * S, 0, 0.02 * S], [[Y1 + 0.078 * S, 0.12 * S, 0.068 * S], [Y1 + 0.122 * S, 0.12 * S, 0.068 * S]], METAL, { tex: 9, sides: 10 });
  // Rótulo creme baixo
  body.rings([0, 0, 0], [[Y0 + 0.04 * S, R + 0.012 * S, R + 0.012 * S], [Y0 + 0.20 * S, R + 0.012 * S, R + 0.012 * S]], papel, { tex: 9, sides: 14, caps: false });

  // Bandana de ninja amarrada com nó na lateral e duas pontas esvoaçantes!
  const hyc = Y1 - 0.185 * S;
  body.rings([0, 0, 0], [[hyc - 0.07 * S, R + 0.048 * S, R + 0.048 * S], [hyc + 0.09 * S, R + 0.048 * S, R + 0.048 * S]], faixa, { tex: 9, sides: 16 });
  body.taper([0, hyc + 0.015 * S, R + 0.02 * S], [0, hyc + 0.015 * S, R + 0.066 * S], 0.066 * S, 0.066 * S, TEAM, { tex: 9, sides: 10, team: 1 });
  const no: [number, number, number] = [R + 0.09 * S, hyc + 0.02 * S, -0.10 * S];
  body.ovoid(no, 0.09 * S, 0.09 * S, 0.09 * S, faixa, { tex: 9, sides: 8 });
  body.chain([no, [no[0] + 0.22 * S, no[1] + 0.06 * S, no[2] - 0.12 * S], [no[0] + 0.44 * S, no[1] - 0.20 * S, no[2] - 0.28 * S]], [0.065 * S, 0.08 * S, 0.025 * S], faixa, { tex: 9, sides: 4 });
  body.chain([no, [no[0] + 0.14 * S, no[1] - 0.22 * S, no[2] - 0.18 * S], [no[0] + 0.26 * S, no[1] - 0.54 * S, no[2] - 0.34 * S]], [0.055 * S, 0.07 * S, 0.02 * S], faixaS, { tex: 9, sides: 4 });

  // Rosto icônico da Lata Boxeadora: olhos ovais grandes + pupilas + sobrancelha em V + narigão + dentes cerrados!
  const fy = Y1 - 0.46 * S;
  for (const s of [-1, 1]) {
    const ex = s * 0.18 * S;
    const z0 = Math.sqrt(R * R - ex * ex);
    body.ovoid([ex, fy, z0 + 0.012 * S], 0.135 * S, 0.150 * S, 0.04 * S, BRANCO, { tex: -1, sides: 10 });
    body.ovoid([ex - s * 0.03 * S, fy - 0.015 * S, z0 + 0.048 * S], 0.075 * S, 0.095 * S, 0.025 * S, PRETO, { tex: -1, sides: 8 });
    body.ovoid([ex - s * 0.055 * S, fy + 0.03 * S, z0 + 0.070 * S], 0.024 * S, 0.027 * S, 0.012 * S, BRANCO, { tex: -1, sides: 5 });
    body.taper([ex - s * 0.13 * S, fy + 0.095 * S, z0 + 0.06 * S], [ex + s * 0.19 * S, fy + 0.235 * S, z0 + 0.05 * S], 0.048 * S, 0.048 * S, PRETO, { tex: -1, sides: 6 });
    body.face(
      [ex - s * 0.15 * S, fy + 0.11 * S, z0 + 0.058 * S],
      [ex + s * 0.15 * S, fy + 0.20 * S, z0 + 0.055 * S],
      [ex + s * 0.15 * S, fy + 0.14 * S, z0 + 0.055 * S],
      [ex - s * 0.15 * S, fy + 0.04 * S, z0 + 0.058 * S],
      TEAM,
      [0, 0, 1],
      { tex: 9, team: 1 },
    );
  }
  // Narigão projetado para frente
  body.chain(
    [[0, fy - 0.13 * S, R - 0.02 * S], [0, fy - 0.15 * S, R + 0.24 * S], [0, fy - 0.08 * S, R + 0.44 * S], [0, fy - 0.04 * S, R + 0.56 * S]],
    [0.11 * S, 0.14 * S, 0.17 * S, 0.06 * S],
    narizCor,
    { tex: 9, sides: 10 },
  );
  // Boca cerrada com dentes brancos
  const my = fy - 0.385 * S;
  body.ovoid([0, my, R + 0.008 * S], 0.225 * S, 0.075 * S, 0.03 * S, boca, { tex: -1, sides: 10 });
  for (let i = -2; i <= 2; i++) {
    body.box(i * 0.083 * S, my - 0.012 * S, R + 0.038 * S, 0.068 * S, 0.060 * S, 0.02 * S, BRANCO, { tex: -1 });
  }

  // Braços com luvas de boxe na guarda!
  const buildGloveArm = (arm: LowPolyBuilder, sign: -1 | 1, cot: [number, number, number], mao: [number, number, number]) => {
    const omb: [number, number, number] = [sign * shX, shY, 0.05 * S];
    arm.taper(omb, cot, 0.052 * S, 0.052 * S, braco, { tex: 9, sides: 6 });
    arm.ovoid(cot, 0.062 * S, 0.062 * S, 0.062 * S, braco, { tex: 9, sides: 6 });
    arm.taper(cot, mao, 0.052 * S, 0.052 * S, braco, { tex: 9, sides: 6 });
    arm.taper(ip(cot, mao, 0.68), mao, 0.088 * S, 0.088 * S, TEAM, { tex: 9, sides: 8, team: 1 });
    arm.taper(ip(cot, mao, 0.72), ip(cot, mao, 0.84), 0.095 * S, 0.095 * S, BRANCO, { tex: 9, sides: 8 });
    arm.ovoid([mao[0], mao[1] + 0.04 * S, mao[2] + 0.08 * S], 0.18 * S, 0.17 * S, 0.17 * S, TEAM, { tex: 9, sides: 10, team: 0.55 });
    arm.translate(-sign * shX, -shY, 0);
  };
  buildGloveArm(lArm, -1, [-0.62 * S, Y0 + 0.46 * S, 0.16 * S], [-0.56 * S, Y0 + 0.90 * S, 0.42 * S]);
  buildGloveArm(rArm, 1, [0.64 * S, Y0 + 0.34 * S, 0.14 * S], [0.60 * S, Y0 + 0.72 * S, 0.44 * S]);

  return { body: body.toGeometry(), leftLeg: lLeg.toGeometry(), rightLeg: rLeg.toGeometry(), leftArm: lArm.toGeometry(), rightArm: rArm.toGeometry(), hipPivot: [hipX, hipY, 0], shoulderPivot: [shX, shY, 0], hasLegs: true };
}

/** Magnata / Capitalista esculpido em anéis no padrão `operarios.mjs`: cartola curva, bigodão Mustache, monóculo e maleta! */
function buildTycoonRig(): ArticulatedRig {
  const body = new LowPolyBuilder();
  const lLeg = new LowPolyBuilder();
  const rLeg = new LowPolyBuilder();
  const lArm = new LowPolyBuilder();
  const rArm = new LowPolyBuilder();
  const fraque: RGB = [0.18, 0.20, 0.23];
  const polaina: RGB = [0.90, 0.87, 0.79];
  const bigode: RGB = [0.32, 0.21, 0.14];
  const hipX = 0.17, hipY = 0.42;
  const shX = 0.38, shY = 1.00;

  for (const [sign, leg] of [[-1, lLeg], [1, rLeg]] as const) {
    const sx = sign * hipX;
    leg.ovoid([sx, 0.05, 0.06], 0.14, 0.05, 0.22, SOLA, { tex: 9 });
    leg.ovoid([sx, 0.12, 0.05], 0.13, 0.08, 0.20, polaina, { tex: 9 });
    leg.taper([sx, 0.15, 0], [sx * 0.92, hipY, 0], 0.12, 0.13, fraque, { tex: 9, sides: 8 });
    leg.translate(-sx, -hipY, 0);
  }

  body.rings([0, 0, 0], [
    [0.36, 0.34, 0.28], [0.54, 0.42, 0.35], [0.80, 0.41, 0.33], [1.02, 0.32, 0.26], [1.10, 0.19, 0.17],
  ], fraque, { tex: 9, sides: 10 });
  // Colete vibrante na cor do time + botões dourados + gravata borboleta
  body.rings([0, 0, 0], [[0.46, 0.28, 0.36], [0.76, 0.27, 0.35], [0.96, 0.20, 0.28]], TEAM, { tex: 9, sides: 10, team: 1 });
  for (const by of [0.56, 0.68, 0.80]) body.ovoid([0, by, 0.37], 0.035, 0.035, 0.025, OURO, { tex: 9, sides: 6 });
  body.box(0, 0.96, 0.31, 0.24, 0.09, 0.06, TEAM, { tex: 9, team: 1.3 });
  // Cabeça arredondada + olhos expressivos + monóculo dourado + BIGODÃO MUSTACHE curvado!
  body.ovoid([0, 1.24, 0.02], 0.29, 0.26, 0.27, PELE, { tex: 9, sides: 12 });
  body.ovoid([0, 1.24, 0.28], 0.08, 0.07, 0.09, NARIZ, { tex: 9, sides: 8 });
  for (const s of [-1, 1]) {
    body.ovoid([s * 0.11, 1.32, 0.24], 0.065, 0.075, 0.03, BRANCO, { tex: -1, sides: 8 });
    body.ovoid([s * 0.10, 1.32, 0.265], 0.036, 0.044, 0.02, PRETO, { tex: -1, sides: 6 });
    body.chain([[0, 1.17, 0.27], [s * 0.16, 1.19, 0.29], [s * 0.32, 1.13, 0.25], [s * 0.42, 1.21, 0.21]], [0.068, 0.072, 0.052, 0.018], bigode, { tex: 9, sides: 6 });
  }
  // Monóculo dourado
  body.rings([0.11, 1.32, 0.27], [[-0.08, 0.08, 0.02], [0.08, 0.08, 0.02]], OURO, { tex: 9, sides: 10, caps: false });
  // Cartola alta em múltiplos anéis + faixa da facção
  body.rings([0, 1.42, 0], [[0, 0.48, 0.44], [0.05, 0.46, 0.42]], fraque, { tex: 9, sides: 12 });
  body.rings([0, 1.47, 0], [[0, 0.30, 0.28], [0.12, 0.31, 0.29]], TEAM, { tex: 9, sides: 12, team: 1 });
  body.rings([0, 1.59, 0], [[0, 0.31, 0.29], [0.46, 0.36, 0.34]], fraque, { tex: 9, sides: 12 });

  // Braço esquerdo com maleta executiva detalhada
  lArm.taper([-shX, shY, 0], [-0.46, 0.68, 0.06], 0.10, 0.09, fraque, { tex: 9, sides: 8 });
  lArm.ovoid([-0.46, 0.62, 0.06], 0.09, 0.08, 0.09, BRANCO, { tex: 9, sides: 8 });
  lArm.box(-0.52, 0.20, 0.06, 0.15, 0.38, 0.50, CABO, { tex: 9 });
  lArm.box(-0.52, 0.36, 0.06, 0.17, 0.06, 0.52, OURO, { tex: 9 });
  lArm.translate(shX, -shY, 0);

  // Braço direito com bengala de castão dourado
  rArm.taper([shX, shY, 0], [0.46, 0.72, 0.16], 0.10, 0.09, fraque, { tex: 9, sides: 8 });
  rArm.ovoid([0.46, 0.66, 0.18], 0.09, 0.08, 0.09, BRANCO, { tex: 9, sides: 8 });
  rArm.taper([0.48, 0.04, 0.20], [0.48, 1.18, 0.20], 0.042, 0.042, fraque, { tex: 9, sides: 6 });
  rArm.ovoid([0.48, 1.22, 0.20], 0.10, 0.09, 0.10, OURO, { tex: 9, sides: 8 });
  rArm.translate(-shX, -shY, 0);

  return { body: body.toGeometry(), leftLeg: lLeg.toGeometry(), rightLeg: rLeg.toGeometry(), leftArm: lArm.toGeometry(), rightArm: rArm.toGeometry(), hipPivot: [hipX, hipY, 0], shoulderPivot: [shX, shY, 0], hasLegs: true };
}

/** Autômato IA esculpido em anéis com chassi industrial, monitor CRT recuado e olhos ciano brilhantes! */
function buildBotRig(): ArticulatedRig {
  const body = new LowPolyBuilder();
  const lLeg = new LowPolyBuilder();
  const rLeg = new LowPolyBuilder();
  const lArm = new LowPolyBuilder();
  const rArm = new LowPolyBuilder();
  const ciano: RGB = [0.36, 0.96, 1.0];
  const tela: RGB = [0.06, 0.10, 0.14];
  const hipX = 0.18, hipY = 0.42;
  const shX = 0.42, shY = 0.98;

  for (const [sign, leg] of [[-1, lLeg], [1, rLeg]] as const) {
    const sx = sign * hipX;
    leg.box(sx, 0.0, 0.05, 0.26, 0.16, 0.36, ACO_ESC, { tex: 9 });
    leg.taper([sx, 0.14, 0], [sx, hipY, 0], 0.10, 0.10, ACO, { tex: 9, sides: 8 });
    leg.ovoid([sx, 0.26, 0], 0.12, 0.10, 0.12, BORRACHA, { tex: 9, sides: 8 });
    leg.translate(-sx, -hipY, 0);
  }

  body.rings([0, 0, 0], [[0.38, 0.38, 0.28], [0.52, 0.42, 0.32], [0.96, 0.42, 0.32], [1.06, 0.30, 0.24]], TEAM, { tex: 9, sides: 10, team: 1 });
  body.box(0, 0.54, 0.30, 0.38, 0.28, 0.08, ACO_ESC, { tex: 9 });
  body.box(0, 0.60, 0.34, 0.26, 0.14, 0.03, ciano, { tex: -1 });
  // Cabeça monitor CRT com moldura chanfrada e antenas com esferas ciano
  body.box(0, 1.08, 0, 0.66, 0.54, 0.50, ACO, { tex: 9 });
  body.box(0, 1.14, 0.24, 0.54, 0.40, 0.06, ACO_ESC, { tex: 9 });
  body.box(0, 1.17, 0.27, 0.46, 0.32, 0.03, tela, { tex: -1 });
  for (const s of [-1, 1]) {
    body.ovoid([s * 0.12, 1.34, 0.295], 0.065, 0.075, 0.02, ciano, { tex: -1, sides: 8 });
    body.taper([s * 0.22, 1.62, 0], [s * 0.28, 2.00, 0], 0.032, 0.024, METAL, { tex: 9, sides: 6 });
    body.ovoid([s * 0.28, 2.04, 0], 0.08, 0.08, 0.08, ciano, { tex: -1, sides: 8 });
  }
  body.box(0, 1.22, 0.295, 0.20, 0.04, 0.02, ciano, { tex: -1 });

  lArm.taper([-shX, shY, 0], [-0.50, 0.66, 0.06], 0.095, 0.09, ACO, { tex: 9, sides: 8 });
  lArm.ovoid([-0.50, 0.60, 0.06], 0.11, 0.11, 0.11, TEAM, { tex: 9, sides: 8, team: 1 });
  lArm.translate(shX, -shY, 0);

  rArm.taper([shX, shY, 0], [0.50, 0.70, 0.18], 0.095, 0.09, ACO, { tex: 9, sides: 8 });
  rArm.ovoid([0.50, 0.64, 0.20], 0.11, 0.11, 0.11, TEAM, { tex: 9, sides: 8, team: 1 });
  rArm.taper([0.52, 0.12, 0.22], [0.52, 1.96, 0.22], 0.045, 0.045, METAL, { tex: 9, sides: 6 });
  rArm.ovoid([0.52, 2.04, 0.22], 0.14, 0.18, 0.14, ciano, { tex: -1, sides: 8 });
  rArm.translate(-shX, -shY, 0);

  return { body: body.toGeometry(), leftLeg: lLeg.toGeometry(), rightLeg: rLeg.toGeometry(), leftArm: lArm.toGeometry(), rightArm: rArm.toGeometry(), hipPivot: [hipX, hipY, 0], shoulderPivot: [shX, shY, 0], hasLegs: true };
}

/** Soldado / Guarda de Fronteira esculpido em anéis no padrão 1:1 MustacheAI (`operarios.mjs` / `anaoJade`):
 * capacete de aço com penacho da facção, couraça, escudo heráldico chanfrado e lança metálica limpa. */
function buildGuardRig(): ArticulatedRig {
  const body = new LowPolyBuilder();
  const lLeg = new LowPolyBuilder();
  const rLeg = new LowPolyBuilder();
  const lArm = new LowPolyBuilder();
  const rArm = new LowPolyBuilder();
  const hipX = 0.16, hipY = 0.42;
  const shX = 0.37, shY = 0.98;

  for (const [sign, leg] of [[-1, lLeg], [1, rLeg]] as const) {
    const sx = sign * hipX;
    leg.ovoid([sx, 0.10, 0.05], 0.14, 0.09, 0.20, BOTA, { tex: 9, sides: 8 });
    leg.rings([sx, 0, 0], [[0.14, 0.105, 0.105], [0.42, 0.115, 0.115]], ACO_ESC, { tex: 9, sides: 8 });
    leg.ovoid([sx, 0.28, 0.06], 0.095, 0.07, 0.06, METAL, { tex: 9, sides: 6 });
    leg.translate(-sx, -hipY, 0);
  }

  // Couraça + túnica da facção + cinto de ferro com fivela dourada + ombreiras de aço
  body.rings([0, 0, 0], [
    [0.36, 0.34, 0.28], [0.54, 0.38, 0.30], [0.88, 0.39, 0.31], [1.06, 0.28, 0.24],
  ], TEAM, { tex: 9, sides: 10, team: 1 });
  body.rings([0, 0, 0], [[0.52, 0.40, 0.32], [0.62, 0.40, 0.32]], ACO_ESC, { tex: 9, sides: 10, caps: false });
  body.box(0, 0.53, 0.32, 0.14, 0.11, 0.05, OURO, { tex: 9 });
  body.box(0, 0.72, 0.29, 0.36, 0.24, 0.07, METAL, { tex: 9 });
  for (const s of [-1, 1]) {
    body.ovoid([s * 0.36, 1.00, 0], 0.14, 0.11, 0.14, METAL, { tex: 9, sides: 8 });
  }

  // Cabeça expressiva + elmo de aço chanfrado + penacho da facção no topo
  body.ovoid([0, 1.24, 0.02], 0.24, 0.22, 0.23, PELE, { tex: 9, sides: 10 });
  for (const s of [-1, 1]) {
    body.ovoid([s * 0.09, 1.24, 0.23], 0.036, 0.044, 0.02, PRETO, { tex: -1, sides: 6 });
  }
  body.rings([0, 0, 0], [
    [1.26, 0.29, 0.29], [1.34, 0.30, 0.30], [1.48, 0.25, 0.25], [1.56, 0.10, 0.10],
  ], METAL, { tex: 9, sides: 10 });
  // Aba frontal de viseira metálica + penacho da facção
  body.box(0, 1.31, 0.22, 0.44, 0.06, 0.18, ACO_ESC, { tex: 9 });
  body.box(0, 1.54, -0.02, 0.11, 0.22, 0.34, TEAM, { tex: 9, team: 1.25 });
  body.box(0, 1.52, -0.02, 0.14, 0.06, 0.26, OURO, { tex: 9 });

  // Braço esquerdo segurando escudo heráldico chanfrado na cor da facção
  lArm.taper([-shX, shY, 0], [-0.46, 0.68, 0.14], 0.085, 0.08, TEAM, { tex: 9, sides: 8, team: 1 });
  lArm.ovoid([-0.46, 0.64, 0.16], 0.095, 0.09, 0.095, ACO_ESC, { tex: 9, sides: 8 });
  lArm.box(-0.50, 0.44, 0.24, 0.08, 0.56, 0.44, ACO, { tex: 9 });
  lArm.box(-0.54, 0.48, 0.24, 0.04, 0.46, 0.36, TEAM, { tex: 9, team: 1 });
  lArm.box(-0.56, 0.62, 0.24, 0.03, 0.16, 0.16, OURO, { tex: 9 });
  lArm.translate(shX, -shY, 0);

  // Braço direito segurando lança metálica limpa e compacta
  rArm.taper([shX, shY, 0], [0.46, 0.70, 0.16], 0.085, 0.08, TEAM, { tex: 9, sides: 8, team: 1 });
  rArm.ovoid([0.46, 0.66, 0.18], 0.095, 0.09, 0.095, ACO_ESC, { tex: 9, sides: 8 });
  rArm.taper([0.48, 0.10, 0.20], [0.48, 1.64, 0.20], 0.036, 0.032, CABO, { tex: 9, sides: 6 });
  rArm.prism(0.48, 1.62, 0.20, 0.085, 0.045, 0.01, 0.01, 0.38, METAL, { tex: 9, sides: 4 });
  rArm.translate(-shX, -shY, 0);

  return { body: body.toGeometry(), leftLeg: lLeg.toGeometry(), rightLeg: rLeg.toGeometry(), leftArm: lArm.toGeometry(), rightArm: rArm.toGeometry(), hipPivot: [hipX, hipY, 0], shoulderPivot: [shX, shY, 0], hasLegs: true };
}

/** Pioneiro / Artesão da Comuna esculpido em anéis (boina, túnica, avental creme, mochila e martelo limpo). */
function buildArtisanRig(): ArticulatedRig {
  const body = new LowPolyBuilder();
  const lLeg = new LowPolyBuilder();
  const rLeg = new LowPolyBuilder();
  const lArm = new LowPolyBuilder();
  const rArm = new LowPolyBuilder();
  const hipX = 0.15, hipY = 0.40;
  const shX = 0.34, shY = 0.94;

  for (const [sign, leg] of [[-1, lLeg], [1, rLeg]] as const) {
    const sx = sign * hipX;
    leg.ovoid([sx, 0.095, 0.05], 0.135, 0.085, 0.19, BOTA, { tex: 9, sides: 8 });
    leg.rings([sx, 0, 0], [[0.14, 0.095, 0.095], [0.40, 0.105, 0.105]], BORRACHA, { tex: 9, sides: 8 });
    leg.translate(-sx, -hipY, 0);
  }

  // Túnica da facção + avental creme + lenço no pescoço + mochila nas costas
  body.rings([0, 0, 0], [
    [0.34, 0.32, 0.26], [0.54, 0.35, 0.28], [0.86, 0.34, 0.27], [1.02, 0.24, 0.21],
  ], TEAM, { tex: 9, sides: 10, team: 1 });
  body.box(0, 0.44, 0.26, 0.34, 0.44, 0.06, CREME, { tex: 9 });
  body.rings([0, 0, 0], [[0.96, 0.28, 0.25], [1.05, 0.26, 0.23]], CREME, { tex: 9, sides: 10, caps: false });
  body.box(0, 0.56, -0.32, 0.36, 0.38, 0.20, BOTA, { tex: 9 });
  body.box(0, 0.86, -0.32, 0.38, 0.08, 0.22, CABO, { tex: 9 });

  // Cabeça expressiva + boina chanfrada da facção (silhueta super limpa sem galhadas enroscando)
  body.ovoid([0, 1.22, 0.02], 0.23, 0.21, 0.22, PELE, { tex: 9, sides: 10 });
  body.ovoid([0, 1.19, 0.23], 0.055, 0.045, 0.045, NARIZ, { tex: 9, sides: 6 });
  for (const s of [-1, 1]) {
    body.ovoid([s * 0.085, 1.25, 0.22], 0.036, 0.044, 0.02, PRETO, { tex: -1, sides: 6 });
  }
  body.rings([0, 0, 0], [
    [1.33, 0.25, 0.25], [1.39, 0.32, 0.30, 0.04, -0.02], [1.49, 0.26, 0.24, 0.06, -0.03], [1.54, 0.12, 0.12, 0.06, -0.03],
  ], TEAM, { tex: 9, sides: 10, team: 1.25 });

  lArm.taper([-shX, shY, 0], [-0.42, 0.62, 0.06], 0.08, 0.075, TEAM, { tex: 9, sides: 8, team: 1 });
  lArm.ovoid([-0.42, 0.58, 0.06], 0.085, 0.085, 0.085, PELE, { tex: 9, sides: 8 });
  lArm.translate(shX, -shY, 0);

  rArm.taper([shX, shY, 0], [0.43, 0.66, 0.14], 0.08, 0.075, TEAM, { tex: 9, sides: 8, team: 1 });
  rArm.ovoid([0.43, 0.62, 0.16], 0.085, 0.085, 0.085, PELE, { tex: 9, sides: 8 });
  // Martelo / ferramenta compacta de construção
  rArm.taper([0.45, 0.42, 0.18], [0.45, 1.06, 0.24], 0.034, 0.032, CABO, { tex: 9, sides: 6 });
  rArm.box(0.45, 1.00, 0.24, 0.14, 0.14, 0.28, ACO, { tex: 9 });
  rArm.translate(-shX, -shY, 0);

  return { body: body.toGeometry(), leftLeg: lLeg.toGeometry(), rightLeg: rLeg.toGeometry(), leftArm: lArm.toGeometry(), rightArm: rArm.toGeometry(), hipPivot: [hipX, hipY, 0], shoulderPivot: [shX, shY, 0], hasLegs: true };
}

export function buildMustacheRig(arch: CharacterArchetype): ArticulatedRig {
  switch (arch) {
    case 'miner': return buildMinerRig();
    case 'slime': return buildSlimeRig();
    case 'witch': return buildWitchRig();
    case 'artisan':
    case 'rebel': return buildArtisanRig();
    case 'queen':
    case 'monarch': return buildQueenRig();
    case 'supervisor': return buildSupervisorRig();
    case 'guard':
    case 'warden':
    case 'brute': return buildGuardRig();
    case 'fighter': return buildFighterRig();
    case 'tycoon': return buildTycoonRig();
    case 'bot': return buildBotRig();
  }
}
