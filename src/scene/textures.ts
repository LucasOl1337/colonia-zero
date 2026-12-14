import * as THREE from 'three';

/** Deterministic value noise helpers for crisp, tileable procedural PBR maps. */
function hash2(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function tileableNoise(u: number, v: number, period: number, seed: number): number {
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
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function tileableFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += tileableNoise(u, v, freq, seed + o * 97) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function heightToNormalTexture(
  height: Float32Array,
  size: number,
  strength: number,
  repeat = 1,
): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = at(x - 1, y - 1);
      const t = at(x, y - 1);
      const tr = at(x + 1, y - 1);
      const l = at(x - 1, y);
      const r = at(x + 1, y);
      const bl = at(x - 1, y + 1);
      const b = at(x, y + 1);
      const br = at(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makeCanvasTexture(canvas: HTMLCanvasElement, repeat = 1, isColor = true): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat, repeat);
  tex.anisotropy = 4;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface TextureBundle {
  grassMap: THREE.CanvasTexture;
  grassNormal: THREE.DataTexture;
  grassRoughness: THREE.CanvasTexture;
  cliffMap: THREE.CanvasTexture;
  cliffNormal: THREE.DataTexture;
  clayNormal: THREE.DataTexture;
  clayRoughness: THREE.CanvasTexture;
  breadMap: THREE.CanvasTexture;
  breadNormal: THREE.DataTexture;
  spotMap: THREE.CanvasTexture;
  spotNormal: THREE.DataTexture;
  coinMap: THREE.CanvasTexture;
  coinNormal: THREE.DataTexture;
  /** Toldo listrado das bancas (economia e política). */
  awningMap: THREE.CanvasTexture;
  skyTexture: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(): TextureBundle {
  // 1. Stylized painterly meadow grass (512x512)
  const grassSize = 512;
  const grassCanvas = document.createElement('canvas');
  grassCanvas.width = grassSize;
  grassCanvas.height = grassSize;
  const gCtx = grassCanvas.getContext('2d')!;
  const gImg = gCtx.createImageData(grassSize, grassSize);

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = grassSize;
  roughCanvas.height = grassSize;
  const rCtx = roughCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(grassSize, grassSize);

  const grassHeight = new Float32Array(grassSize * grassSize);

  for (let y = 0; y < grassSize; y++) {
    const v = y / grassSize;
    for (let x = 0; x < grassSize; x++) {
      const u = x / grassSize;
      const macro = tileableFbm(u, v, 6, 4, 11);
      const blade = tileableFbm(u * 2.0, v * 2.0, 24, 3, 29);
      const micro = tileableNoise(u, v, 64, 47);

      const h = macro * 0.45 + blade * 0.4 + micro * 0.15;
      grassHeight[y * grassSize + x] = h;

      // Rich warm sunlit meadow palette (vibrant without neon clipping)
      const r = Math.round(78 + macro * 42 + blade * 24 - micro * 10);
      const g = Math.round(142 + macro * 44 + blade * 28 - micro * 8);
      const b = Math.round(58 + macro * 20 + blade * 12);

      const idx = (y * grassSize + x) * 4;
      gImg.data[idx] = Math.min(255, Math.max(0, r));
      gImg.data[idx + 1] = Math.min(255, Math.max(0, g));
      gImg.data[idx + 2] = Math.min(255, Math.max(0, b));
      gImg.data[idx + 3] = 255;

      const roughVal = Math.round(188 + (1 - h) * 52);
      rImg.data[idx] = roughVal;
      rImg.data[idx + 1] = roughVal;
      rImg.data[idx + 2] = roughVal;
      rImg.data[idx + 3] = 255;
    }
  }
  gCtx.putImageData(gImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Subtle hand-painted grass strokes on top
  gCtx.globalAlpha = 0.16;
  for (let i = 0; i < 900; i++) {
    const px = hash2(i, 3, 91) * grassSize;
    const py = hash2(i, 7, 91) * grassSize;
    const len = 5 + hash2(i, 13, 91) * 9;
    gCtx.strokeStyle = i % 3 === 0 ? '#b7e272' : '#4a8b3b';
    gCtx.lineWidth = 1.4;
    gCtx.beginPath();
    gCtx.moveTo(px, py);
    gCtx.lineTo(px + (hash2(i, 19, 91) - 0.5) * 4, py - len);
    gCtx.stroke();
  }
  gCtx.globalAlpha = 1;

  const grassMap = makeCanvasTexture(grassCanvas, 3, true);
  const grassNormal = heightToNormalTexture(grassHeight, grassSize, 2.2, 3);
  const grassRoughness = makeCanvasTexture(roughCanvas, 3, false);

  // 2. Stratified soil & stone island rim (256x256)
  const cliffSize = 256;
  const cliffCanvas = document.createElement('canvas');
  cliffCanvas.width = cliffSize;
  cliffCanvas.height = cliffSize;
  const cCtx = cliffCanvas.getContext('2d')!;
  const cImg = cCtx.createImageData(cliffSize, cliffSize);
  const cliffHeight = new Float32Array(cliffSize * cliffSize);

  for (let y = 0; y < cliffSize; y++) {
    const v = y / cliffSize;
    for (let x = 0; x < cliffSize; x++) {
      const u = x / cliffSize;
      const strata = Math.sin((v * 8 + tileableFbm(u, v, 6, 3, 73) * 1.4) * Math.PI * 2) * 0.5 + 0.5;
      const rock = tileableFbm(u, v, 10, 4, 83);
      const h = strata * 0.45 + rock * 0.55;
      cliffHeight[y * cliffSize + x] = h;

      // Upper soil warm brown -> lower cool stone slate
      const depthMix = Math.min(1, Math.max(0, (v - 0.2) * 1.4));
      const soilR = 138 + strata * 26 - rock * 18;
      const soilG = 94 + strata * 18 - rock * 14;
      const soilB = 64 + strata * 12 - rock * 10;

      const stoneR = 104 + rock * 34;
      const stoneG = 108 + rock * 32;
      const stoneB = 114 + rock * 30;

      const idx = (y * cliffSize + x) * 4;
      cImg.data[idx] = Math.round(soilR * (1 - depthMix) + stoneR * depthMix);
      cImg.data[idx + 1] = Math.round(soilG * (1 - depthMix) + stoneG * depthMix);
      cImg.data[idx + 2] = Math.round(soilB * (1 - depthMix) + stoneB * depthMix);
      cImg.data[idx + 3] = 255;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  const cliffMap = makeCanvasTexture(cliffCanvas, 4, true);
  const cliffNormal = heightToNormalTexture(cliffHeight, cliffSize, 3.6, 4);

  // 3. Tactile clay / matte-vinyl micro-grain for creatures (256x256)
  const claySize = 256;
  const clayHeight = new Float32Array(claySize * claySize);
  const clayRoughCanvas = document.createElement('canvas');
  clayRoughCanvas.width = claySize;
  clayRoughCanvas.height = claySize;
  const crCtx = clayRoughCanvas.getContext('2d')!;
  const crImg = crCtx.createImageData(claySize, claySize);

  for (let y = 0; y < claySize; y++) {
    const v = y / claySize;
    for (let x = 0; x < claySize; x++) {
      const u = x / claySize;
      const soft = tileableFbm(u, v, 8, 3, 131);
      const grain = tileableNoise(u, v, 48, 157);
      const h = soft * 0.65 + grain * 0.35;
      clayHeight[y * claySize + x] = h;

      const idx = (y * claySize + x) * 4;
      const rv = Math.round(135 + h * 58);
      crImg.data[idx] = rv;
      crImg.data[idx + 1] = rv;
      crImg.data[idx + 2] = rv;
      crImg.data[idx + 3] = 255;
    }
  }
  crCtx.putImageData(crImg, 0, 0);
  const clayNormal = heightToNormalTexture(clayHeight, claySize, 0.9, 2);
  const clayRoughness = makeCanvasTexture(clayRoughCanvas, 2, false);

  // 4. Golden baked pão de queijo texture (256x256)
  const breadSize = 256;
  const breadCanvas = document.createElement('canvas');
  breadCanvas.width = breadSize;
  breadCanvas.height = breadSize;
  const bCtx = breadCanvas.getContext('2d')!;
  const bImg = bCtx.createImageData(breadSize, breadSize);
  const breadHeight = new Float32Array(breadSize * breadSize);

  for (let y = 0; y < breadSize; y++) {
    const v = y / breadSize;
    for (let x = 0; x < breadSize; x++) {
      const u = x / breadSize;
      const crust = tileableFbm(u, v, 8, 4, 211);
      const toast = tileableFbm(u, v, 16, 3, 223);
      const pore = tileableNoise(u, v, 48, 227);
      const h = crust * 0.55 + toast * 0.3 + pore * 0.15;
      breadHeight[y * breadSize + x] = h;

      const browned = Math.max(0, toast - 0.58) * 2.2;
      const r = 242 - browned * 56 - (1 - crust) * 18;
      const g = 196 - browned * 82 - (1 - crust) * 24;
      const b = 112 - browned * 68 - (1 - crust) * 20;

      const idx = (y * breadSize + x) * 4;
      bImg.data[idx] = Math.min(255, Math.max(0, Math.round(r)));
      bImg.data[idx + 1] = Math.min(255, Math.max(0, Math.round(g)));
      bImg.data[idx + 2] = Math.min(255, Math.max(0, Math.round(b)));
      bImg.data[idx + 3] = 255;
    }
  }
  bCtx.putImageData(bImg, 0, 0);
  const breadMap = makeCanvasTexture(breadCanvas, 1, true);
  const breadNormal = heightToNormalTexture(breadHeight, breadSize, 3.0, 1);

  // 5. Food clearing / cozy mossy dirt pad (256x256)
  const spotSize = 256;
  const spotCanvas = document.createElement('canvas');
  spotCanvas.width = spotSize;
  spotCanvas.height = spotSize;
  const sCtx = spotCanvas.getContext('2d')!;
  const sImg = sCtx.createImageData(spotSize, spotSize);
  const spotHeight = new Float32Array(spotSize * spotSize);

  for (let y = 0; y < spotSize; y++) {
    const v = y / spotSize;
    for (let x = 0; x < spotSize; x++) {
      const u = x / spotSize;
      const dx = (u - 0.5) * 2;
      const dy = (v - 0.5) * 2;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const n = tileableFbm(u, v, 10, 3, 307);
      spotHeight[y * spotSize + x] = n * 0.7 + (1 - Math.min(1, dist)) * 0.3;

      const ring = Math.max(0, Math.min(1, (dist - 0.65) * 3.0));
      const r = Math.round((102 + n * 24) * (1 - ring) + (78 + n * 16) * ring);
      const g = Math.round((138 + n * 24) * (1 - ring) + (128 + n * 22) * ring);
      const b = Math.round((72 + n * 16) * (1 - ring) + (56 + n * 12) * ring);

      const idx = (y * spotSize + x) * 4;
      sImg.data[idx] = r;
      sImg.data[idx + 1] = g;
      sImg.data[idx + 2] = b;
      sImg.data[idx + 3] = 255;
    }
  }
  sCtx.putImageData(sImg, 0, 0);
  const spotMap = makeCanvasTexture(spotCanvas, 1, true);
  const spotNormal = heightToNormalTexture(spotHeight, spotSize, 2.0, 1);

  // 6. Gold coin texture for Economy R$100 scenario (256x256)
  const coinSize = 256;
  const coinCanvas = document.createElement('canvas');
  coinCanvas.width = coinSize;
  coinCanvas.height = coinSize;
  const coCtx = coinCanvas.getContext('2d')!;
  const coinHeight = new Float32Array(coinSize * coinSize);

  const grad = coCtx.createRadialGradient(110, 105, 16, 128, 128, 126);
  grad.addColorStop(0, '#fff2a6');
  grad.addColorStop(0.55, '#f2be35');
  grad.addColorStop(0.92, '#c88c17');
  grad.addColorStop(1, '#9c660c');
  coCtx.fillStyle = grad;
  coCtx.fillRect(0, 0, coinSize, coinSize);

  coCtx.strokeStyle = '#ffec99';
  coCtx.lineWidth = 10;
  coCtx.beginPath();
  coCtx.arc(128, 128, 102, 0, Math.PI * 2);
  coCtx.stroke();

  coCtx.fillStyle = '#9b650c';
  coCtx.font = 'bold 92px Space Grotesk, sans-serif';
  coCtx.textAlign = 'center';
  coCtx.textBaseline = 'middle';
  coCtx.fillText('$', 128, 134);

  for (let y = 0; y < coinSize; y++) {
    for (let x = 0; x < coinSize; x++) {
      const dx = (x - 128) / 128;
      const dy = (y - 128) / 128;
      const d = Math.sqrt(dx * dx + dy * dy);
      const rim = Math.abs(d - 0.8) < 0.08 ? 0.9 : 0.4;
      coinHeight[y * coinSize + x] = rim + hash2(x, y, 401) * 0.08;
    }
  }
  const coinMap = makeCanvasTexture(coinCanvas, 1, true);
  const coinNormal = heightToNormalTexture(coinHeight, coinSize, 2.2, 1);

  // 6b. Striped market awning (economy / politics stalls)
  const awningCanvas = document.createElement('canvas');
  awningCanvas.width = 128;
  awningCanvas.height = 32;
  const aCtx = awningCanvas.getContext('2d')!;
  const stripes = 8;
  for (let i = 0; i < stripes; i++) {
    aCtx.fillStyle = i % 2 === 0 ? '#e85d4a' : '#fff4e0';
    aCtx.fillRect((i * 128) / stripes, 0, 128 / stripes + 1, 32);
  }
  aCtx.fillStyle = 'rgba(0, 0, 0, 0.12)';
  aCtx.fillRect(0, 26, 128, 6);
  const awningMap = makeCanvasTexture(awningCanvas, 1, true);
  awningMap.wrapS = THREE.ClampToEdgeWrapping;
  awningMap.wrapT = THREE.ClampToEdgeWrapping;

  // 7. Soft atmospheric sky backdrop gradient
  const skyCanvas = document.createElement('canvas');
  skyCanvas.width = 32;
  skyCanvas.height = 512;
  const skyCtx = skyCanvas.getContext('2d')!;
  const skyGrad = skyCtx.createLinearGradient(0, 0, 0, 512);
  skyGrad.addColorStop(0, '#6bb5f8');
  skyGrad.addColorStop(0.45, '#b6ddff');
  skyGrad.addColorStop(0.72, '#e6f3ff');
  skyGrad.addColorStop(1, '#f4efe6');
  skyCtx.fillStyle = skyGrad;
  skyCtx.fillRect(0, 0, 32, 512);
  const skyTexture = new THREE.CanvasTexture(skyCanvas);
  skyTexture.colorSpace = THREE.SRGBColorSpace;
  skyTexture.needsUpdate = true;

  return {
    grassMap,
    grassNormal,
    grassRoughness,
    cliffMap,
    cliffNormal,
    clayNormal,
    clayRoughness,
    breadMap,
    breadNormal,
    spotMap,
    spotNormal,
    coinMap,
    coinNormal,
    awningMap,
    skyTexture,
    dispose() {
      grassMap.dispose();
      grassNormal.dispose();
      grassRoughness.dispose();
      cliffMap.dispose();
      cliffNormal.dispose();
      clayNormal.dispose();
      clayRoughness.dispose();
      breadMap.dispose();
      breadNormal.dispose();
      spotMap.dispose();
      spotNormal.dispose();
      coinMap.dispose();
      coinNormal.dispose();
      awningMap.dispose();
      skyTexture.dispose();
    },
  };
}
