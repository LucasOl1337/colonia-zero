/**
 * Biblioteca de sprites HD-2.5D pintados à mão e renderizador de billboards instanciados.
 * Cada instância fica sempre de frente para a câmera (em pé sobre o chão), suporta espelhamento
 * horizontal (flipX), inclinação (tilt) na animação e oclusão 3D real por depth buffer.
 * Seguro em ambiente Node/Vitest (usa DataTexture fallback quando Image não existe).
 */
import * as THREE from 'three';

import texMeadowUrl from '../assets/sprites/tex-meadow.jpg';
import capMarketUrl from '../assets/sprites/cap-market.png';
import capPlanUrl from '../assets/sprites/cap-plan.png';
import capCommonsUrl from '../assets/sprites/cap-commons.png';
import capSocialUrl from '../assets/sprites/cap-social.png';
import capFeudalUrl from '../assets/sprites/cap-feudal.png';
import capKleptoUrl from '../assets/sprites/cap-klepto.png';

import houseMarketUrl from '../assets/sprites/house-market.png';
import housePlanUrl from '../assets/sprites/house-plan.png';
import houseCommonsUrl from '../assets/sprites/house-commons.png';
import towerModernUrl from '../assets/sprites/tower-modern.png';
import windmillUrl from '../assets/sprites/windmill.png';
import wheatFarmUrl from '../assets/sprites/wheat-farm.png';
import treesOakUrl from '../assets/sprites/trees-oak.png';
import dockPierUrl from '../assets/sprites/dock-pier.png';
import boatSailUrl from '../assets/sprites/boat-sail.png';

import citFarmerUrl from '../assets/sprites/cit-farmer.png';
import citArtisanUrl from '../assets/sprites/cit-artisan.png';
import citScholarUrl from '../assets/sprites/cit-scholar.png';
import citSoldierUrl from '../assets/sprites/cit-soldier.png';
import citProtesterUrl from '../assets/sprites/cit-protester.png';
import wagonTradeUrl from '../assets/sprites/wagon-trade.png';

import charCoopUrl from '../assets/sprites/char-coop.png';
import charRaiderUrl from '../assets/sprites/char-raider.png';
import charTftUrl from '../assets/sprites/char-tft.png';
import charAnalystUrl from '../assets/sprites/char-analyst.png';
import charLeaderUrl from '../assets/sprites/char-leader.png';
import charAiUrl from '../assets/sprites/char-ai.png';

import spotFoodUrl from '../assets/sprites/spot-food.png';
import spotEconomyUrl from '../assets/sprites/spot-economy.png';
import spotTerritoryUrl from '../assets/sprites/spot-territory.png';
import spotDebateUrl from '../assets/sprites/spot-debate.png';

export const SPRITE_URLS = {
  texMeadow: texMeadowUrl,
  capMarket: capMarketUrl,
  capPlan: capPlanUrl,
  capCommons: capCommonsUrl,
  capSocial: capSocialUrl,
  capFeudal: capFeudalUrl,
  capKlepto: capKleptoUrl,
  houseMarket: houseMarketUrl,
  housePlan: housePlanUrl,
  houseCommons: houseCommonsUrl,
  towerModern: towerModernUrl,
  windmill: windmillUrl,
  wheatFarm: wheatFarmUrl,
  treesOak: treesOakUrl,
  dockPier: dockPierUrl,
  boatSail: boatSailUrl,
  citFarmer: citFarmerUrl,
  citArtisan: citArtisanUrl,
  citScholar: citScholarUrl,
  citSoldier: citSoldierUrl,
  citProtester: citProtesterUrl,
  wagonTrade: wagonTradeUrl,
  charCoop: charCoopUrl,
  charRaider: charRaiderUrl,
  charTft: charTftUrl,
  charAnalyst: charAnalystUrl,
  charLeader: charLeaderUrl,
  charAi: charAiUrl,
  spotFood: spotFoodUrl,
  spotEconomy: spotEconomyUrl,
  spotTerritory: spotTerritoryUrl,
  spotDebate: spotDebateUrl,
} as const;

export type SpriteKey = keyof typeof SPRITE_URLS;

/** Carrega uma textura HD com fallback seguro para ambiente Node/Vitest. */
export function loadArtTexture(url: string, opts: { repeat?: boolean } = {}): THREE.Texture {
  if (typeof Image === 'undefined') {
    const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }
  const loader = new THREE.TextureLoader();
  const tex = loader.load(url);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  if (opts.repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  } else {
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
  }
  return tex;
}

/** Textura radial macia de sombra de contato no chão (DataTexture sem DOM). */
export function createSoftShadowTexture(): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x / (size - 1)) * 2 - 1;
      const dy = (y / (size - 1)) * 2 - 1;
      const d = Math.hypot(dx, dy);
      const a = Math.max(0, 1 - d);
      const alpha = Math.round(a * a * 125);
      const i = (y * size + x) * 4;
      data[i] = 16;
      data[i + 1] = 24;
      data[i + 2] = 28;
      data[i + 3] = alpha;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Quad ancorado pela base (x ∈ [-0.5, 0.5], y ∈ [0, 1]) que sempre encara a câmera
 * no vertex shader (billboard 2.5D): suporta `scale.x < 0` para flip horizontal,
 * `rotation.z` para inclinação animada, e `instanceColor` para tingimento sutil.
 */
export function createBillboardMaterial(
  map: THREE.Texture,
  opts: { alphaTest?: number; tiltShift?: number; brightness?: number } = {},
): THREE.ShaderMaterial {
  const alphaTest = opts.alphaTest ?? 0.38;
  const brightness = opts.brightness ?? 1.03;
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: map },
      uAlphaTest: { value: alphaTest },
      uBrightness: { value: brightness },
    },
    transparent: false,
    depthWrite: true,
    depthTest: true,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vColor;

      void main() {
        vUv = uv;
        #ifdef USE_INSTANCING_COLOR
          vColor = instanceColor;
        #else
          vColor = vec3(1.0);
        #endif

        // Extrai posição em mundo (incluindo modelMatrix do grupo pai!), escala, flipX e tilt
        vec3 instPos = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
        vec3 col0 = vec3(instanceMatrix[0][0], instanceMatrix[0][1], instanceMatrix[0][2]);
        vec3 col1 = vec3(instanceMatrix[1][0], instanceMatrix[1][1], instanceMatrix[1][2]);
        float sx = abs(instanceMatrix[0][0]);
        float sy = length(col1);
        float flipX = instanceMatrix[2][2] < 0.0 ? -1.0 : 1.0;
        float tilt = clamp(instanceMatrix[0][1], -0.45, 0.45);

        // Vira o quad horizontalmente e levemente em direção à câmera (billboard 2.5D de diorama)
        vec3 camRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 camUp = normalize(mix(vec3(0.0, 1.0, 0.0), vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]), 0.62));

        vec2 local = position.xy;
        // Aplica inclinação ao redor da base (pés ficam firmes no chão!)
        float lx = local.x * sx * flipX + local.y * sy * tilt;
        float ly = local.y * sy;

        vec3 worldPos = instPos + camRight * lx + camUp * ly;
        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uAlphaTest;
      uniform float uBrightness;
      varying vec2 vUv;
      varying vec3 vColor;

      void main() {
        vec4 tex = texture2D(uMap, vUv);
        if (tex.a < uAlphaTest) discard;
        vec3 col = tex.rgb * vColor * uBrightness;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
}

/** Cria a geometria padrão de quad ancorado na base (x ∈ [-0.5, 0.5], y ∈ [0, 1]). */
export function createBaseQuadGeo(): THREE.PlaneGeometry {
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.translate(0, 0.5, 0);
  return geo;
}

const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();

/** Posiciona uma instância de billboard 2.5D no mundo com suporte a flipX e tilt. */
export function setBillboardInstance(
  mesh: THREE.InstancedMesh,
  index: number,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  flipX = false,
  tilt = 0,
): void {
  _q.identity();
  _m.compose(_v.set(x, y, z), _q, _s.set(width, height, flipX ? -1 : 1));
  _m.elements[1] = tilt;
  mesh.setMatrixAt(index, _m);
}
