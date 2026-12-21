/**
 * Mapa hexagonal das sociedades. A parcela `i` do motor é o hexágono `i`: os primeiros
 * ficam no centro (o vale) e os demais crescem em anéis. A mesma geometria serve ao motor
 * (quem faz fronteira com quem) e à cena 3D.
 */
export interface HexCell {
  q: number;
  r: number;
  /** Centro do hexágono (pointy-top, raio 1). */
  x: number;
  z: number;
}

const SQRT3 = Math.sqrt(3);
const cache = new Map<number, { cells: HexCell[]; neighbors: number[][] }>();

export function hexMap(n: number): { cells: HexCell[]; neighbors: number[][] } {
  const hit = cache.get(n);
  if (hit) return hit;
  const R = Math.ceil(Math.sqrt(n / 3)) + 3;
  const all: HexCell[] = [];
  for (let q = -R; q <= R; q++) {
    for (let r = -R; r <= R; r++) {
      if (Math.abs(q + r) > R) continue;
      all.push({ q, r, x: SQRT3 * (q + r / 2), z: 1.5 * r });
    }
  }
  const dist = (c: HexCell) => Math.round(Math.hypot(c.x, c.z) * 1000);
  all.sort((a, b) => dist(a) - dist(b) || Math.atan2(a.z, a.x) - Math.atan2(b.z, b.x));
  const cells = all.slice(0, n);
  const index = new Map(cells.map((c, i) => [`${c.q},${c.r}`, i]));
  const dirs: Array<[number, number]> = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
  const neighbors = cells.map((c) =>
    dirs.map(([dq, dr]) => index.get(`${c.q + dq},${c.r + dr}`)).filter((i): i is number => i !== undefined),
  );
  const out = { cells, neighbors };
  cache.set(n, out);
  return out;
}

/** Ângulo (0–2π) usado para fatiar a ilha: 0 a π é o lado esquerdo. */
export function sectorAngle(c: HexCell): number {
  const a = Math.atan2(c.z, c.x) - Math.PI / 2;
  return (a + Math.PI * 4) % (Math.PI * 2);
}
