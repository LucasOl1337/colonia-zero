import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { SocietyMapView } from './societyMap';
import type { MapState } from '../engine/mapState';

function makeMapState(year: number): MapState {
  return {
    year,
    owners: ['a', 'a', 'b', 'b', null, null],
    levels: [1, 1, 1, 1, 1.5, 1.5],
    societies: [
      {
        id: 'a',
        name: 'A',
        color: '#2E86DE',
        look: 'market',
        population: 20,
        territory: 2,
        tech: 1.5,
        hunger: 0,
        unrest: 0,
        soldiers: 2,
        atWarWith: [],
        allies: ['b'],
        overlord: null,
        gone: false,
      },
      {
        id: 'b',
        name: 'B',
        color: '#E5484D',
        look: 'plan',
        population: 20,
        territory: 2,
        tech: 1.5,
        hunger: 0,
        unrest: 0,
        soldiers: 2,
        atWarWith: [],
        allies: ['a'],
        overlord: null,
        gone: false,
      },
    ],
    trades: [],
    migrations: [],
    battles: [],
    events: [],
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Descarte de recursos 3D sem vazamento', () => {
  it('SocietyMapView descarta materiais e geometrias de arcos, terreno e capitais ao reconstruir', () => {
    const view = new SocietyMapView();
    const state1 = makeMapState(1);
    view.setState(state1, { instant: true, quiet: true });
    // update(dt) instancia os landmarks (capitais)
    view.update(0.016);

    const disposedGeos = new Set<THREE.BufferGeometry>();
    const disposedMats = new Set<THREE.Material>();
    const disposedInsts = new Set<THREE.InstancedMesh>();
    vi.spyOn(THREE.BufferGeometry.prototype, 'dispose').mockImplementation(function (this: THREE.BufferGeometry) {
      disposedGeos.add(this);
    });
    vi.spyOn(THREE.Material.prototype, 'dispose').mockImplementation(function (this: THREE.Material) {
      disposedMats.add(this);
    });
    vi.spyOn(THREE.InstancedMesh.prototype, 'dispose').mockImplementation(function (this: THREE.InstancedMesh) {
      disposedInsts.add(this);
    });

    // Coleta os objetos antigos antes de atualizar/reconstruir
    const arcMeshes: THREE.Mesh[] = [];
    const landmarkGeos: THREE.BufferGeometry[] = [];
    const landmarkMats: THREE.Material[] = [];
    const terrainInsts: THREE.InstancedMesh[] = [];
    const terrainMats: THREE.Material[] = [];

    const internals = view as unknown as {
      arcs: THREE.Group;
      landmarks: Map<string, { group: THREE.Group }>;
      top: THREE.InstancedMesh;
      side: THREE.InstancedMesh;
      fields: THREE.InstancedMesh;
      borders: THREE.InstancedMesh;
      borderGlow: THREE.InstancedMesh;
      trees: THREE.InstancedMesh;
      foam: THREE.InstancedMesh;
    };

    for (const c of internals.arcs.children) arcMeshes.push(c as THREE.Mesh);
    expect(arcMeshes.length).toBeGreaterThan(0);

    for (const l of internals.landmarks.values()) {
      l.group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) landmarkGeos.push(m.geometry);
        if (m.material) {
          const mats = Array.isArray(m.material) ? m.material : [m.material];
          landmarkMats.push(...mats);
        }
      });
    }
    expect(landmarkGeos.length).toBeGreaterThan(0);
    expect(landmarkMats.length).toBeGreaterThan(0);

    for (const inst of [
      internals.top,
      internals.side,
      internals.fields,
      internals.borders,
      internals.borderGlow,
      internals.trees,
      internals.foam,
    ]) {
      terrainInsts.push(inst);
      terrainMats.push(inst.material as THREE.Material);
    }

    // 1) Novo ano: syncArcs recria arcos de aliança sem vazar o material do arco anterior
    view.setState(makeMapState(2), { instant: true, quiet: true });
    for (const mesh of arcMeshes) {
      expect(disposedGeos.has(mesh.geometry)).toBe(true);
      const mat = mesh.material as THREE.Material;
      const stillInUse = internals.arcs.children.some((c) => (c as THREE.Mesh).material === mat);
      expect(disposedMats.has(mat) || stillInUse).toBe(true);
    }

    // 2) Reset + setState: build() substitui terreno e capitais e precisa descartar tudo que removeu
    view.reset();
    view.setState(makeMapState(1), { instant: true, quiet: true });

    for (const inst of terrainInsts) expect(disposedInsts.has(inst)).toBe(true);
    for (const mat of terrainMats) expect(disposedMats.has(mat)).toBe(true);
    for (const g of landmarkGeos) expect(disposedGeos.has(g)).toBe(true);
    for (const m of landmarkMats) expect(disposedMats.has(m)).toBe(true);

    view.dispose();
  });

  it('World3DController.dispose() descarta instanced meshes, luzes, listeners e trava o loop RAF', async () => {
    // Mocks mínimos de DOM/WebGL/RAF para instanciar e descartar World3DController em Node
    const domListeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
    const fakeCanvas = {
      style: {},
      width: 640,
      height: 480,
      clientWidth: 640,
      clientHeight: 480,
      parentElement: null as unknown,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 640, height: 480 }),
      addEventListener: (type: string, fn: EventListenerOrEventListenerObject) => {
        if (!domListeners.has(type)) domListeners.set(type, new Set());
        domListeners.get(type)!.add(fn);
      },
      removeEventListener: (type: string, fn: EventListenerOrEventListenerObject) => {
        domListeners.get(type)?.delete(fn);
      },
      setPointerCapture: () => undefined,
      releasePointerCapture: () => undefined,
      getRootNode: () => ({ addEventListener: () => undefined, removeEventListener: () => undefined }),
    };
    const fakeContainer = {
      clientWidth: 640,
      clientHeight: 480,
      parentElement: null,
      appendChild: (el: typeof fakeCanvas) => {
        el.parentElement = fakeContainer;
        return el;
      },
      removeChild: (el: typeof fakeCanvas) => {
        el.parentElement = null;
        return el;
      },
    };

    let rafCalls = 0;
    const cancelRaf = vi.fn();
    const roDisconnect = vi.fn();
    vi.stubGlobal('window', { devicePixelRatio: 1, addEventListener: () => undefined, removeEventListener: () => undefined });
    vi.stubGlobal('requestAnimationFrame', () => ++rafCalls);
    vi.stubGlobal('cancelAnimationFrame', cancelRaf);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {
          roDisconnect();
        }
      },
    );

    vi.resetModules();
    vi.doMock('./textures', async () => {
      const actualThree = await vi.importActual<typeof import('three')>('three');
      const tex = () => new actualThree.DataTexture(new Uint8Array(4), 1, 1);
      return {
        createProceduralTextures: () => ({
          skyTexture: tex(),
          grassMap: tex(),
          grassNormal: tex(),
          grassRoughness: tex(),
          cliffMap: tex(),
          cliffNormal: tex(),
          clayNormal: tex(),
          clayRoughness: tex(),
          spotMap: tex(),
          spotNormal: tex(),
          breadMap: tex(),
          breadNormal: tex(),
          coinMap: tex(),
          coinNormal: tex(),
          awningMap: tex(),
          contactShadowMap: tex(),
          vfxRingMap: tex(),
          sparkleMap: tex(),
          dispose: vi.fn(),
        }),
      };
    });
    vi.doMock('three', async () => {
      const actual = await vi.importActual<typeof import('three')>('three');
      class MockWebGLRenderer {
        domElement = fakeCanvas;
        shadowMap = { enabled: false, type: actual.PCFShadowMap };
        toneMapping = actual.ACESFilmicToneMapping;
        toneMappingExposure = 1;
        setPixelRatio = vi.fn();
        setSize = vi.fn();
        render = vi.fn();
        dispose = vi.fn();
      }
      return { ...actual, WebGLRenderer: MockWebGLRenderer };
    });

    try {
      const { World3DController } = await import('./worldController');
      const ctrl = new World3DController(fakeContainer as unknown as HTMLElement);
      const internals = ctrl as unknown as {
        particleInst: THREE.InstancedMesh;
        ringInst: THREE.InstancedMesh;
        islandLights: Array<THREE.Light>;
        controls: {
          hasEventListener: (type: string, fn: unknown) => boolean;
          _listeners?: Record<string, unknown[]>;
        };
      };

      const pInstDispose = vi.spyOn(internals.particleInst, 'dispose');
      const rInstDispose = vi.spyOn(internals.ringInst, 'dispose');
      const lightDisposes = internals.islandLights.map((l) => vi.spyOn(l, 'dispose'));

      ctrl.dispose();

      expect(cancelRaf).toHaveBeenCalled();
      expect(roDisconnect).toHaveBeenCalled();
      expect(pInstDispose).toHaveBeenCalledTimes(1);
      expect(rInstDispose).toHaveBeenCalledTimes(1);
      for (const spy of lightDisposes) expect(spy).toHaveBeenCalledTimes(1);
      // Todos os listeners do canvas foram removidos
      for (const [type, set] of domListeners) {
        expect(set.size, `listener ${type} vazou no canvas`).toBe(0);
      }
      // Chamar animate() após dispose não agenda novo frame
      const callsBefore = rafCalls;
      ctrl.animate();
      expect(rafCalls).toBe(callsBefore);
    } finally {
      vi.doUnmock('./textures');
      vi.doUnmock('three');
      vi.unstubAllGlobals();
    }
  });
});
