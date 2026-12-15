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

function makeCanvasTexture(canvas: HTMLCanvasElement, repeat = 1, isColor = true, clamp = false): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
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
  awningMap: THREE.CanvasTexture;
  contactShadowMap: THREE.CanvasTexture;
  vfxRingMap: THREE.CanvasTexture;
  sparkleMap: THREE.CanvasTexture;
  skyTexture: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(): TextureBundle {
  // 1. Rich painterly storybook meadow grass (512x512, non-tiling island-wide map for rich radial shading & clover variation!)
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
    const dy = (v - 0.5) * 2;
    for (let x = 0; x < grassSize; x++) {
      const u = x / grassSize;
      const dx = (u - 0.5) * 2;
      const rad = Math.min(1, Math.sqrt(dx * dx + dy * dy));

      const macro = tileableFbm(u, v, 5, 4, 11);
      const patch = tileableFbm(u, v, 10, 3, 53);
      const blade = tileableFbm(u * 2.0, v * 2.0, 22, 3, 29);
      const micro = tileableNoise(u, v, 64, 47);

      const h = macro * 0.4 + blade * 0.42 + micro * 0.18;
      grassHeight[y * grassSize + x] = h;

      // Rich emerald-clover sunlit meadow: warm golden-green center -> deeper lush forest-emerald rim
      const rimShade = Math.max(0, (rad - 0.62) / 0.38);
      const warmSun = Math.max(0, 1 - rad * 0.95) * (0.55 + patch * 0.45);
      const cloverDark = Math.max(0, patch - 0.58) * 1.4;

      const r =
        54 +
        macro * 34 +
        blade * 16 +
        warmSun * 22 -
        rimShade * 20 -
        cloverDark * 12 -
        micro * 6;
      const g =
        118 +
        macro * 36 +
        blade * 22 +
        warmSun * 18 -
        rimShade * 28 -
        cloverDark * 14 -
        micro * 6;
      const b =
        42 +
        macro * 16 +
        blade * 10 -
        warmSun * 6 -
        rimShade * 10 +
        cloverDark * 8;

      const idx = (y * grassSize + x) * 4;
      gImg.data[idx] = Math.min(255, Math.max(0, Math.round(r)));
      gImg.data[idx + 1] = Math.min(255, Math.max(0, Math.round(g)));
      gImg.data[idx + 2] = Math.min(255, Math.max(0, Math.round(b)));
      gImg.data[idx + 3] = 255;

      const roughVal = Math.round(202 + (1 - h) * 42);
      rImg.data[idx] = roughVal;
      rImg.data[idx + 1] = roughVal;
      rImg.data[idx + 2] = roughVal;
      rImg.data[idx + 3] = 255;
    }
  }
  gCtx.putImageData(gImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  // Delicate hand-painted grass tufts & clover flecks across the meadow
  gCtx.lineCap = 'round';
  for (let i = 0; i < 1800; i++) {
    const px = hash2(i, 3, 91) * grassSize;
    const py = hash2(i, 7, 91) * grassSize;
    const len = 4 + hash2(i, 13, 91) * 7;
    const kind = i % 5;
    gCtx.globalAlpha = kind === 0 ? 0.22 : 0.14;
    gCtx.strokeStyle = kind === 0 ? '#a9d962' : kind === 1 ? '#295f2c' : '#3d8035';
    gCtx.lineWidth = kind === 0 ? 1.5 : 1.1;
    gCtx.beginPath();
    gCtx.moveTo(px, py);
    gCtx.lineTo(px + (hash2(i, 19, 91) - 0.5) * 4, py - len);
    gCtx.stroke();
  }
  // Tiny subtle sunlit dandelion/clover dots
  gCtx.globalAlpha = 0.28;
  for (let i = 0; i < 140; i++) {
    const px = hash2(i, 29, 107) * grassSize;
    const py = hash2(i, 37, 107) * grassSize;
    gCtx.fillStyle = i % 3 === 0 ? '#f4e88a' : '#85c955';
    gCtx.beginPath();
    gCtx.arc(px, py, 1.3 + hash2(i, 41, 107) * 1.4, 0, Math.PI * 2);
    gCtx.fill();
  }
  gCtx.globalAlpha = 1;

  // Non-repeating (1x) planar meadow map so the warm center -> lush rim vignette frames the island!
  const grassMap = makeCanvasTexture(grassCanvas, 1, true, true);
  const grassNormal = heightToNormalTexture(grassHeight, grassSize, 1.15, 4);
  const grassRoughness = makeCanvasTexture(roughCanvas, 2, false);

  // 2. Sculpted warm terracotta topsoil -> layered sandstone -> cool slate-blue bedrock (256x256)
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
      const warp = tileableFbm(u, v, 5, 3, 73) * 0.12;
      const strata = Math.sin((v * 7.5 + warp * 9) * Math.PI * 2) * 0.5 + 0.5;
      const rock = tileableFbm(u, v, 10, 4, 83);
      const cracks = tileableNoise(u, v, 24, 97);
      const h = strata * 0.4 + rock * 0.45 + cracks * 0.15;
      cliffHeight[y * cliffSize + x] = h;

      // Topsoil (v near 1 in Lathe UV = upper edge) -> warm ochre -> cool slate stone at base
      const topMix = Math.min(1, Math.max(0, (v - 0.55) / 0.45));
      const soilR = 148 + strata * 22 - rock * 18;
      const soilG = 96 + strata * 16 - rock * 14;
      const soilB = 60 + strata * 10 - rock * 10;

      const stoneR = 82 + strata * 16 + rock * 28;
      const stoneG = 94 + strata * 14 + rock * 26;
      const stoneB = 114 + strata * 12 + rock * 26;

      const idx = (y * cliffSize + x) * 4;
      cImg.data[idx] = Math.round(stoneR * (1 - topMix) + soilR * topMix);
      cImg.data[idx + 1] = Math.round(stoneG * (1 - topMix) + soilG * topMix);
      cImg.data[idx + 2] = Math.round(stoneB * (1 - topMix) + soilB * topMix);
      cImg.data[idx + 3] = 255;
    }
  }
  cCtx.putImageData(cImg, 0, 0);
  const cliffMap = makeCanvasTexture(cliffCanvas, 3, true);
  const cliffNormal = heightToNormalTexture(cliffHeight, cliffSize, 2.8, 3);

  // 3. Ultra-smooth velvet matte-vinyl micro-grain for creatures (NO bumpy orange peel!)
  const claySize = 128;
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
      const soft = tileableFbm(u, v, 6, 2, 131);
      const grain = tileableNoise(u, v, 32, 157);
      const h = soft * 0.75 + grain * 0.25;
      clayHeight[y * claySize + x] = h;

      const idx = (y * claySize + x) * 4;
      const rv = Math.round(148 + h * 28);
      crImg.data[idx] = rv;
      crImg.data[idx + 1] = rv;
      crImg.data[idx + 2] = rv;
      crImg.data[idx + 3] = 255;
    }
  }
  crCtx.putImageData(crImg, 0, 0);
  const clayNormal = heightToNormalTexture(clayHeight, claySize, 0.22, 2);
  const clayRoughness = makeCanvasTexture(clayRoughCanvas, 2, false);

  // 4. Appetizing golden caramelized pão de queijo texture (256x256)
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
      const toast = tileableFbm(u, v, 14, 3, 223);
      const pore = tileableNoise(u, v, 40, 227);
      const h = crust * 0.55 + toast * 0.3 + pore * 0.15;
      breadHeight[y * breadSize + x] = h;

      const browned = Math.max(0, toast - 0.52) * 2.1;
      const r = 248 - browned * 52 - (1 - crust) * 14;
      const g = 188 - browned * 82 - (1 - crust) * 22;
      const b = 82 - browned * 56 - (1 - crust) * 18;

      const idx = (y * breadSize + x) * 4;
      bImg.data[idx] = Math.min(255, Math.max(0, Math.round(r)));
      bImg.data[idx + 1] = Math.min(255, Math.max(0, Math.round(g)));
      bImg.data[idx + 2] = Math.min(255, Math.max(0, Math.round(b)));
      bImg.data[idx + 3] = 255;
    }
  }
  bCtx.putImageData(bImg, 0, 0);
  const breadMap = makeCanvasTexture(breadCanvas, 1, true);
  const breadNormal = heightToNormalTexture(breadHeight, breadSize, 2.2, 1);

  // 5. Cozy warm sandy-earth picnic clearing pad with mossy border (256x256)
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
      spotHeight[y * spotSize + x] = n * 0.6 + (1 - Math.min(1, dist)) * 0.4;

      // Warm sunlit sand/soil center -> mossy green outer transition ring
      const ring = Math.max(0, Math.min(1, (dist - 0.56) * 2.6));
      const innerR = 166 + n * 28;
      const innerG = 142 + n * 24;
      const innerB = 96 + n * 18;
      const outerR = 64 + n * 18;
      const outerG = 114 + n * 22;
      const outerB = 50 + n * 14;

      const idx = (y * spotSize + x) * 4;
      sImg.data[idx] = Math.round(innerR * (1 - ring) + outerR * ring);
      sImg.data[idx + 1] = Math.round(innerG * (1 - ring) + outerG * ring);
      sImg.data[idx + 2] = Math.round(innerB * (1 - ring) + outerB * ring);
      sImg.data[idx + 3] = 255;
    }
  }
  sCtx.putImageData(sImg, 0, 0);
  const spotMap = makeCanvasTexture(spotCanvas, 1, true, true);
  const spotNormal = heightToNormalTexture(spotHeight, spotSize, 1.4, 1);

  // 6. Gold coin texture (256x256)
  const coinSize = 256;
  const coinCanvas = document.createElement('canvas');
  coinCanvas.width = coinSize;
  coinCanvas.height = coinSize;
  const coCtx = coinCanvas.getContext('2d')!;
  const coinHeight = new Float32Array(coinSize * coinSize);

  const grad = coCtx.createRadialGradient(110, 105, 16, 128, 128, 126);
  grad.addColorStop(0, '#fff4b0');
  grad.addColorStop(0.55, '#f2bd32');
  grad.addColorStop(0.92, '#c88814');
  grad.addColorStop(1, '#965e08');
  coCtx.fillStyle = grad;
  coCtx.fillRect(0, 0, coinSize, coinSize);

  coCtx.strokeStyle = '#ffefaa';
  coCtx.lineWidth = 10;
  coCtx.beginPath();
  coCtx.arc(128, 128, 102, 0, Math.PI * 2);
  coCtx.stroke();

  coCtx.fillStyle = '#925d08';
  coCtx.font = 'bold 92px sans-serif';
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

  // 6b. Striped market awning
  const awningCanvas = document.createElement('canvas');
  awningCanvas.width = 128;
  awningCanvas.height = 32;
  const aCtx = awningCanvas.getContext('2d')!;
  const stripes = 8;
  for (let i = 0; i < stripes; i++) {
    aCtx.fillStyle = i % 2 === 0 ? '#dc4c3e' : '#fff5e4';
    aCtx.fillRect((i * 128) / stripes, 0, 128 / stripes + 1, 32);
  }
  aCtx.fillStyle = 'rgba(0, 0, 0, 0.16)';
  aCtx.fillRect(0, 26, 128, 6);
  const awningMap = makeCanvasTexture(awningCanvas, 1, true, true);

  // 7. Soft ambient occlusion contact shadow disk (128x128)
  const csCanvas = document.createElement('canvas');
  csCanvas.width = 128;
  csCanvas.height = 128;
  const csCtx = csCanvas.getContext('2d')!;
  const csGrad = csCtx.createRadialGradient(64, 64, 6, 64, 64, 62);
  csGrad.addColorStop(0, 'rgba(14, 34, 18, 0.56)');
  csGrad.addColorStop(0.48, 'rgba(14, 34, 18, 0.30)');
  csGrad.addColorStop(0.78, 'rgba(14, 34, 18, 0.09)');
  csGrad.addColorStop(1, 'rgba(14, 34, 18, 0.0)');
  csCtx.fillStyle = csGrad;
  csCtx.fillRect(0, 0, 128, 128);
  const contactShadowMap = makeCanvasTexture(csCanvas, 1, true, true);

  // 8. Soft luminous VFX action ring (128x128)
  const vrCanvas = document.createElement('canvas');
  vrCanvas.width = 128;
  vrCanvas.height = 128;
  const vrCtx = vrCanvas.getContext('2d')!;
  const vrGrad = vrCtx.createRadialGradient(64, 64, 34, 64, 64, 62);
  vrGrad.addColorStop(0, 'rgba(255,255,255,0)');
  vrGrad.addColorStop(0.45, 'rgba(255,255,255,0.22)');
  vrGrad.addColorStop(0.76, 'rgba(255,255,255,0.95)');
  vrGrad.addColorStop(0.89, 'rgba(255,255,255,0.55)');
  vrGrad.addColorStop(1, 'rgba(255,255,255,0)');
  vrCtx.fillStyle = vrGrad;
  vrCtx.fillRect(0, 0, 128, 128);
  const vfxRingMap = makeCanvasTexture(vrCanvas, 1, true, true);

  // 9. Soft glowing sun-mote / sparkle sprite (64x64)
  const spCanvas = document.createElement('canvas');
  spCanvas.width = 64;
  spCanvas.height = 64;
  const spCtx = spCanvas.getContext('2d')!;
  const spGrad = spCtx.createRadialGradient(32, 32, 2, 32, 32, 30);
  spGrad.addColorStop(0, 'rgba(255,252,230,1)');
  spGrad.addColorStop(0.35, 'rgba(255,244,195,0.75)');
  spGrad.addColorStop(1, 'rgba(255,244,195,0)');
  spCtx.fillStyle = spGrad;
  spCtx.fillRect(0, 0, 64, 64);
  const sparkleMap = makeCanvasTexture(spCanvas, 1, true, true);

  // 10. Rich atmospheric sky backdrop fallback gradient
  const skyCanvas = document.createElement('canvas');
  skyCanvas.width = 32;
  skyCanvas.height = 512;
  const skyCtx = skyCanvas.getContext('2d')!;
  const skyGrad = skyCtx.createLinearGradient(0, 0, 0, 512);
  skyGrad.addColorStop(0, '#226ec2');
  skyGrad.addColorStop(0.42, '#65b8f4');
  skyGrad.addColorStop(0.72, '#cfe9fb');
  skyGrad.addColorStop(0.9, '#fce7c8');
  skyGrad.addColorStop(1, '#d8e9f5');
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
    contactShadowMap,
    vfxRingMap,
    sparkleMap,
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
      contactShadowMap.dispose();
      vfxRingMap.dispose();
      sparkleMap.dispose();
      skyTexture.dispose();
    },
  };
}
