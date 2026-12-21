import * as T from 'three';
import { createIslandDiorama } from './island';
import { createProceduralTextures } from './textures';
import { family, families, shirts, type Resident } from '../engine/duel';

const ink = '#0f172a';
const ceramic = (color: string, roughness = 0.72, metalness = 0.06) =>
  new T.MeshStandardMaterial({ color, roughness, metalness });

function patch(i: number) {
  const el = document.createElement('canvas');
  el.width = el.height = 256;
  const c = el.getContext('2d')!;
  // Crisp minimalist architectural emblem badge (high contrast, zero cartoon feel)
  c.fillStyle = '#f8fafc';
  c.beginPath();
  c.arc(128, 128, 114, 0, Math.PI * 2);
  c.fill();
  c.lineWidth = 10;
  c.strokeStyle = 'rgba(15, 23, 42, 0.25)';
  c.stroke();
  c.fillStyle = ink;
  c.font = '700 144px "Space Grotesk", Inter, sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  if (i === 2) {
    c.fillRect(106, 70, 44, 138);
    c.fillRect(58, 56, 140, 52);
  } else {
    c.fillText(i < 0 ? '·' : shirts[i].symbol, 128, 132);
  }
  const map = new T.CanvasTexture(el);
  map.colorSpace = T.SRGBColorSpace;
  return new T.MeshBasicMaterial({ map, transparent: true, alphaTest: 0.25 });
}

/**
 * Adult architectural Duel 1x1 stage (inspired by Nano Banana figurine sheet + Veo lighting/motion study).
 * Strictly preserves body color = model family (Claude/Gemini/GPT/Grok) and 3D vest/shirt = ideology + emblem.
 */
export class DuelStage {
  private renderer = new T.WebGLRenderer({ antialias: true, alpha: false, preserveDrawingBuffer: false });
  private scene = new T.Scene();
  private camera = new T.PerspectiveCamera(36, 1, 0.1, 230);
  private textures = createProceduralTextures();
  private island = createIslandDiorama(this.textures);

  private headGeo: T.LatheGeometry;
  private lowerGeo: T.LatheGeometry;
  private vestGeo: T.LatheGeometry;
  private armGeo: T.CapsuleGeometry;
  private sleeveGeo: T.CylinderGeometry;
  private crowdBodyGeo: T.CylinderGeometry;
  private crowdHeadGeo: T.SphereGeometry;

  private patches = [-1, 0, 1, 2, 3].map(patch);
  private cloth = [ceramic('#475569', 0.82, 0.04), ...shirts.map((s) => ceramic(s.color, 0.8, 0.04))];
  private skins = Object.fromEntries(Object.entries(families).map(([key, col]) => [key, ceramic(col, 0.68, 0.08)]));
  private actors: ReturnType<DuelStage['actor']>[] = [];
  private population = new T.Group();
  private last = '';

  constructor(host: HTMLElement) {
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.cssText = 'display:block;width:100%;height:100%';
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;

    // Sculpted adult ceramic figurine parts (1:3.2 head-to-body ratio, zero cartoon eyes or sphere-ears)
    const headPts = [
      [0.0, -0.34],
      [0.14, -0.31],
      [0.19, -0.18],
      [0.29, -0.02],
      [0.31, 0.15],
      [0.27, 0.3],
      [0.16, 0.4],
      [0.0, 0.43],
    ].map(([r, h]) => new T.Vector2(r, h));
    this.headGeo = new T.LatheGeometry(headPts, 28);
    this.headGeo.scale(0.98, 1.0, 0.9);
    this.headGeo.computeVertexNormals();

    // Pedestal legs + neck (always shows the model family's fixed body color cleanly)
    const lowerPts = [
      [0.0, 0.0],
      [0.36, 0.01],
      [0.34, 0.1],
      [0.27, 0.14],
      [0.29, 0.56],
      [0.33, 0.82],
      [0.44, 1.24],
      [0.32, 1.46],
      [0.18, 1.54],
      [0.17, 1.66],
      [0.0, 1.68],
    ].map(([r, h]) => new T.Vector2(r, h));
    this.lowerGeo = new T.LatheGeometry(lowerPts, 28);
    this.lowerGeo.scale(1.06, 1.0, 0.78);
    this.lowerGeo.computeVertexNormals();

    // Tailored 3D ideology vest wrapping the torso (clearly distinct from head, neck, arms & lower legs)
    const vestPts = [
      [0.32, 0.62],
      [0.37, 0.65],
      [0.39, 0.95],
      [0.48, 1.25],
      [0.45, 1.43],
      [0.32, 1.49],
      [0.23, 1.49],
    ].map(([r, h]) => new T.Vector2(r, h));
    this.vestGeo = new T.LatheGeometry(vestPts, 32);
    this.vestGeo.scale(1.07, 1.0, 0.8);
    this.vestGeo.computeVertexNormals();

    this.armGeo = new T.CapsuleGeometry(0.115, 0.54, 6, 12);
    this.armGeo.translate(0, -0.34, 0);
    this.sleeveGeo = new T.CylinderGeometry(0.145, 0.135, 0.24, 16);
    this.sleeveGeo.translate(0, -0.1, 0);

    this.crowdBodyGeo = new T.CylinderGeometry(0.13, 0.16, 0.42, 10);
    this.crowdHeadGeo = new T.SphereGeometry(0.12, 10, 8);

    this.scene.background = this.textures.skyTexture;
    this.scene.fog = new T.FogExp2(0x132033, 0.0045);
    this.scene.add(this.island.group, this.population);
    this.island.rebuildSpots(1, 'debate');
    this.island.setDetailLevel('media');

    // Architectural studio three-point lighting (warm tungsten key + cool steel rim, matching Veo prototype)
    const sun = new T.DirectionalLight('#ffe4bc', 2.65);
    sun.position.set(5.5, 10.5, 6.5);
    const rim = new T.DirectionalLight('#8ac8ff', 1.45);
    rim.position.set(-6.5, 5.0, -5.5);
    const fill = new T.HemisphereLight('#b8d4ee', '#1b2824', 0.92);
    this.scene.add(sun, rim, fill);

    this.actors = [this.actor(-1.38), this.actor(1.38)];

    // Architectural dark walnut & slate round conference table (inspired by Veo prototype)
    for (const [r, h, y, color, metal] of [
      [0.54, 0.07, 0.12, '#1e293b', 0.45],
      [0.14, 0.52, 0.4, '#334155', 0.55],
      [0.86, 0.09, 0.7, '#3f2e24', 0.08],
      [0.88, 0.03, 0.76, '#94a3b8', 0.65],
      [0.78, 0.025, 0.78, '#1e293b', 0.22],
    ] as const) {
      const m = new T.Mesh(new T.CylinderGeometry(r, r, h, 40), ceramic(color, 0.48, metal));
      m.position.set(0, y, 0.92);
      this.scene.add(m);
    }

    // Minimalist resource tokens on table (architectural brass/amber cylinders instead of cartoon bread balls)
    const tokenMat = ceramic('#d4a353', 0.35, 0.55);
    const tokenGeo = new T.CylinderGeometry(0.11, 0.115, 0.075, 20);
    for (let i = 0; i < 5; i++) {
      const tok = new T.Mesh(tokenGeo, tokenMat);
      tok.position.set(((i % 3) - 1) * 0.27, 0.83 + Math.floor(i / 3) * 0.08, 0.92 + (i >= 3 ? -0.1 : 0.08));
      this.scene.add(tok);
    }
  }

  private actor(x: number) {
    const root = new T.Group();
    const clothes = new T.Group();
    const head = new T.Group();
    this.scene.add(root);
    root.add(clothes, head);
    head.position.y = 1.94;
    root.position.set(x, 0.09, 0);

    const visorMat = ceramic('#131d2b', 0.22, 0.68);
    const skin = ceramic('#ffffff');

    const headMesh = new T.Mesh(this.headGeo, skin);
    head.add(headMesh);

    // Subtle geometric optical visor band (gives crisp gaze direction without childish eyes)
    const visor = new T.Mesh(new T.BoxGeometry(0.38, 0.085, 0.12), visorMat);
    visor.position.set(0, 0.08, 0.235);
    head.add(visor);

    const lowerMesh = new T.Mesh(this.lowerGeo, skin);
    root.add(lowerMesh);

    const body: T.Mesh[] = [headMesh, lowerMesh];
    const fabric: T.Mesh[] = [];
    const arms: T.Group[] = [];

    const torso = new T.Mesh(this.vestGeo, this.cloth[0]);
    clothes.add(torso);
    fabric.push(torso);

    const badge = new T.Mesh(new T.PlaneGeometry(0.46, 0.46), this.patches[0]);
    badge.position.set(0, 1.07, 0.42);
    clothes.add(badge);

    for (const side of [-1, 1]) {
      const arm = new T.Group();
      arm.position.set(side * 0.54, 1.38, 0);
      root.add(arm);
      arms.push(arm);
      const sleeve = new T.Mesh(this.sleeveGeo, this.cloth[0]);
      arm.add(sleeve);
      fabric.push(sleeve);
      const limb = new T.Mesh(this.armGeo, skin);
      arm.add(limb);
      body.push(limb);
    }

    // Grounded studio contact shadow
    const shadow = new T.Mesh(
      new T.CylinderGeometry(0.62, 0.62, 0.015, 24),
      new T.MeshBasicMaterial({ color: '#09111e', transparent: true, opacity: 0.46 }),
    );
    shadow.position.set(x, 0.1, 0);
    this.scene.add(shadow);

    return { root, body, fabric, badge, arms, head, visor, shadow };
  }

  private crowd(people: Resident[]) {
    const key = people
      .slice(2)
      .map((p) => p.model + p.idea + p.share)
      .join('|');
    if (key === this.last) return;
    this.last = key;
    for (const o of this.population.children) (o as T.InstancedMesh).dispose();
    this.population.clear();

    const nRest = Math.max(0, people.length - 2);
    if (nRest === 0) return;

    const bodies = new T.InstancedMesh(this.crowdBodyGeo, ceramic('#ffffff', 0.78, 0.06), nRest);
    const heads = new T.InstancedMesh(this.crowdHeadGeo, ceramic('#ffffff', 0.7, 0.08), nRest);
    const m = new T.Matrix4();
    const col = new T.Color();

    let idx = 0;
    for (const p of people.slice(2)) {
      const j = p.id - 2;
      const r = 5.1 + Math.floor(j / 30) * 1.65;
      const theta = 2.46 + ((j % 30) * 4.46) / 30 + 0.04 * Math.floor(j / 30);
      const x = r * Math.cos(theta);
      const z = r * Math.sin(theta) - 1.5;

      m.makeTranslation(x, 0.3, z);
      bodies.setMatrixAt(idx, m);
      col.set(p.idea >= 0 ? shirts[p.idea].color : '#475569');
      bodies.setColorAt(idx, col);

      m.makeTranslation(x, 0.64, z);
      heads.setMatrixAt(idx, m);
      col.set(families[family(p.model)]);
      heads.setColorAt(idx, col);
      idx++;
    }
    bodies.count = idx;
    heads.count = idx;
    bodies.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
    if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
    if (heads.instanceColor) heads.instanceColor.needsUpdate = true;
    this.population.add(bodies, heads);
  }

  draw(people: Resident[], time: number, width: number, height: number, active: number, wide = 0, close = -1, change = 2) {
    const renderer = this.renderer;
    if (renderer.domElement.width !== width || renderer.domElement.height !== height) renderer.setSize(width, height, false);
    this.island.update(time);
    this.crowd(people);
    const v = height > width;
    const look = new T.Vector3();

    const evidence = this.actors.map((a, i) => {
      const p = people[i];
      const talk = active === i;
      const swap = i === close;
      const phase = time * 2.8 + i;
      const skin = this.skins[family(p.model)];
      a.body.forEach((mesh) => (mesh.material = skin));
      a.fabric.forEach((mesh) => (mesh.material = this.cloth[p.idea + 1]));
      a.badge.material = this.patches[p.idea + 1];

      // Composed adult posture & controlled speaking gestures (translated from Veo duel study)
      a.root.rotation.y = (i === 0 ? 1 : -1) * (talk ? 0.24 : 0.34) + 0.035 * Math.sin(phase * 0.5);
      a.root.position.y = 0.09 + 0.012 * Math.sin(phase) + (swap ? 0.14 * Math.max(0, 1 - Math.abs(change) * 2) : 0);
      a.arms.forEach((arm, j) => {
        const gesture = talk ? 0.26 + 0.18 * Math.sin(phase * 1.15 + j) : 0.04 * Math.sin(phase);
        arm.rotation.z = (j ? 1 : -1) * (0.14 + gesture + (swap ? 0.28 : 0));
        arm.rotation.x = talk ? -0.32 - 0.16 * Math.sin(phase * 1.15 + j) : -0.06;
      });
      a.head.rotation.z = 0.028 * Math.sin(phase);
      a.head.rotation.x = (talk ? 0.025 : 0.04) * Math.cos(phase);
      return {
        family: family(p.model),
        body: skin.color.getHexString(),
        idea: p.idea,
        cloth: this.cloth[p.idea + 1].color.getHexString(),
        badge: this.patches.indexOf(a.badge.material as T.MeshBasicMaterial) - 1,
      };
    });

    const focus = close < 0 ? 0 : 1;
    const pan = focus ? (close ? 1.38 : -1.38) : 0;
    const distance = (v ? 14.2 : 7.8) * (1 - (v ? 0.42 : 0.18) * focus) * (1 - wide) + (v ? 76 : 38) * wide;
    const tilt = 0.13 + 0.56 * wide + 0.016 * Math.sin(time * 0.5);
    const orbit = 0.055 * Math.sin(time * 0.4) + wide * 0.52;
    look.set(pan, 1.38 * (1 - wide) + 0.12, 0);
    this.camera.fov = 36;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(
      pan + distance * Math.sin(orbit),
      look.y + distance * Math.sin(tilt),
      distance * Math.cos(tilt) * Math.cos(orbit),
    );
    this.camera.lookAt(look);
    renderer.render(this.scene, this.camera);
    if (renderer.getContext().isContextLost()) throw Error('WebGL perdido');
    return { canvas: renderer.domElement, evidence, triangles: renderer.info.render.triangles };
  }

  dispose() {
    this.scene.traverse((o) => {
      if (o instanceof T.Mesh) {
        o.geometry.dispose();
        if (o instanceof T.InstancedMesh) o.dispose();
        if (!Array.isArray(o.material)) o.material.dispose();
      }
    });
    this.patches.forEach((m) => {
      m.map?.dispose();
      m.dispose();
    });
    this.island.dispose();
    this.textures.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
