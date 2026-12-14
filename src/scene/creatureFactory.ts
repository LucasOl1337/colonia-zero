import * as THREE from 'three';
import type { AccessoryKind, SpeciesConfig } from '../engine/types';
import type { TextureBundle } from './textures';

export interface CreatureVisual {
  root: THREE.Group;
  bodyMesh: THREE.Mesh;
  leftFoot: THREE.Mesh;
  rightFoot: THREE.Mesh;
  haloOrRing?: THREE.Object3D;
  /** Bochechas e acessório da espécie; trocado inteiro quando o agente muda de grupo. */
  accessoryGroup: THREE.Group;
  selectionRing: THREE.Mesh;
  speciesId: string;
  agentId: number;
}

export class CreatureFactory {
  private bodyGeo: THREE.CapsuleGeometry;
  private footGeo: THREE.SphereGeometry;
  private eyeWhiteGeo: THREE.SphereGeometry;
  private pupilGeo: THREE.SphereGeometry;
  private glintGeo: THREE.SphereGeometry;
  private cheekGeo: THREE.SphereGeometry;
  private haloGeo: THREE.TorusGeometry;
  private hornGeo: THREE.ConeGeometry;
  private browGeo: THREE.BoxGeometry;
  private antennaStemGeo: THREE.CylinderGeometry;
  private antennaOrbGeo: THREE.SphereGeometry;
  private ringGeo: THREE.TorusGeometry;
  private crownGeo: THREE.CylinderGeometry;
  private selectionGeo: THREE.RingGeometry;
  private lensGeo: THREE.TorusGeometry;
  private bridgeGeo: THREE.BoxGeometry;
  private leaderBandGeo: THREE.CylinderGeometry;
  private leaderSpikeGeo: THREE.ConeGeometry;
  private leaderGemGeo: THREE.SphereGeometry;
  private leaderGlowGeo: THREE.TorusGeometry;
  private convictionGeo: THREE.RingGeometry;

  private eyeWhiteMat: THREE.MeshPhysicalMaterial;
  private pupilMat: THREE.MeshStandardMaterial;
  private glintMat: THREE.MeshBasicMaterial;
  private cheekMat: THREE.MeshStandardMaterial;
  private darkMat: THREE.MeshStandardMaterial;
  private goldMat: THREE.MeshStandardMaterial;
  private neuralMat: THREE.MeshStandardMaterial;
  private selectionMat: THREE.MeshBasicMaterial;
  private leaderGemMat: THREE.MeshStandardMaterial;
  private leaderGlowMat: THREE.MeshBasicMaterial;
  private convictionMat: THREE.MeshBasicMaterial;
  private bodyMatCache = new Map<string, THREE.MeshPhysicalMaterial>();
  private textures: TextureBundle;

  constructor(textures: TextureBundle) {
    this.textures = textures;
    this.bodyGeo = new THREE.CapsuleGeometry(0.32, 0.34, 12, 24);
    this.footGeo = new THREE.SphereGeometry(0.115, 14, 10);
    this.eyeWhiteGeo = new THREE.SphereGeometry(0.095, 14, 12);
    this.pupilGeo = new THREE.SphereGeometry(0.056, 12, 10);
    this.glintGeo = new THREE.SphereGeometry(0.02, 8, 8);
    this.cheekGeo = new THREE.SphereGeometry(0.05, 10, 8);
    this.haloGeo = new THREE.TorusGeometry(0.22, 0.036, 12, 28);
    this.hornGeo = new THREE.ConeGeometry(0.075, 0.22, 10);
    this.browGeo = new THREE.BoxGeometry(0.18, 0.045, 0.055);
    this.antennaStemGeo = new THREE.CylinderGeometry(0.018, 0.024, 0.26, 8);
    this.antennaOrbGeo = new THREE.SphereGeometry(0.068, 12, 10);
    this.ringGeo = new THREE.TorusGeometry(0.33, 0.024, 10, 32);
    this.crownGeo = new THREE.CylinderGeometry(0.19, 0.14, 0.16, 6, 1, false);
    this.selectionGeo = new THREE.RingGeometry(0.39, 0.49, 28);
    this.selectionGeo.rotateX(-Math.PI / 2);
    this.lensGeo = new THREE.TorusGeometry(0.095, 0.018, 8, 18);
    this.bridgeGeo = new THREE.BoxGeometry(0.06, 0.02, 0.02);
    this.leaderBandGeo = new THREE.CylinderGeometry(0.2, 0.17, 0.12, 20, 1, true);
    this.leaderSpikeGeo = new THREE.ConeGeometry(0.045, 0.13, 6);
    this.leaderGemGeo = new THREE.SphereGeometry(0.035, 10, 8);
    this.leaderGlowGeo = new THREE.TorusGeometry(0.3, 0.022, 8, 36);
    this.leaderGlowGeo.rotateX(Math.PI / 2);
    this.convictionGeo = new THREE.RingGeometry(0.4, 0.47, 32);
    this.convictionGeo.rotateX(-Math.PI / 2);

    this.eyeWhiteMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.14,
      clearcoat: 0.85,
      clearcoatRoughness: 0.1,
    });
    this.pupilMat = new THREE.MeshStandardMaterial({
      color: 0x161b26,
      roughness: 0.2,
      metalness: 0.1,
    });
    this.glintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.cheekMat = new THREE.MeshStandardMaterial({
      color: 0xff8fa3,
      roughness: 0.8,
      transparent: true,
      opacity: 0.55,
    });
    this.darkMat = new THREE.MeshStandardMaterial({
      color: 0x26232b,
      roughness: 0.5,
      metalness: 0.08,
    });
    this.goldMat = new THREE.MeshStandardMaterial({
      color: 0xffd15c,
      emissive: 0xd98a12,
      emissiveIntensity: 0.35,
      roughness: 0.24,
      metalness: 0.78,
    });
    this.neuralMat = new THREE.MeshStandardMaterial({
      color: 0x38f2ff,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.7,
      roughness: 0.18,
      metalness: 0.65,
    });
    this.selectionMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
    });
    this.leaderGemMat = new THREE.MeshStandardMaterial({
      color: 0xe11d48,
      emissive: 0x9f1239,
      emissiveIntensity: 0.5,
      roughness: 0.15,
      metalness: 0.3,
    });
    this.leaderGlowMat = new THREE.MeshBasicMaterial({
      color: 0xffe08a,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.convictionMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
  }

  private getBodyMaterial(colorHex: string, isAi: boolean): THREE.MeshPhysicalMaterial {
    const key = `${colorHex}_${isAi ? 'ai' : 'clay'}`;
    let mat = this.bodyMatCache.get(key);
    if (!mat) {
      const richColor = new THREE.Color(colorHex);
      mat = new THREE.MeshPhysicalMaterial({
        color: richColor,
        normalMap: this.textures.clayNormal,
        normalScale: new THREE.Vector2(0.5, 0.5),
        roughnessMap: this.textures.clayRoughness,
        roughness: isAi ? 0.3 : 0.54,
        metalness: isAi ? 0.24 : 0.03,
        clearcoat: isAi ? 0.58 : 0.22,
        clearcoatRoughness: isAi ? 0.14 : 0.36,
        sheen: isAi ? 0.12 : 0.16,
        sheenRoughness: 0.72,
        sheenColor: new THREE.Color('#ffffff').lerp(richColor, 0.75),
      });
      this.bodyMatCache.set(key, mat);
    }
    return mat;
  }

  public create(agentId: number, species: SpeciesConfig): CreatureVisual {
    const root = new THREE.Group();
    root.userData = { agentId, speciesId: species.id };

    const isAi = species.behavior === 'ai-agent';
    const bodyMat = this.getBodyMaterial(species.color, isAi);

    const bodyMesh = new THREE.Mesh(this.bodyGeo, bodyMat);
    bodyMesh.position.y = 0.56;
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    bodyMesh.userData = { agentId, speciesId: species.id };
    root.add(bodyMesh);

    // Feet
    const footMat = bodyMat;
    const leftFoot = new THREE.Mesh(this.footGeo, footMat);
    leftFoot.scale.set(1.0, 0.68, 1.35);
    leftFoot.position.set(-0.135, 0.08, 0.05);
    leftFoot.castShadow = true;
    root.add(leftFoot);

    const rightFoot = new THREE.Mesh(this.footGeo, footMat);
    rightFoot.scale.set(1.0, 0.68, 1.35);
    rightFoot.position.set(0.135, 0.08, 0.05);
    rightFoot.castShadow = true;
    root.add(rightFoot);

    // Expressive eyes (facing +Z)
    for (const side of [-1, 1]) {
      const eyeGroup = new THREE.Group();
      eyeGroup.position.set(side * 0.115, 0.16, 0.265);

      const white = new THREE.Mesh(this.eyeWhiteGeo, this.eyeWhiteMat);
      white.scale.set(0.92, 1.08, 0.72);
      eyeGroup.add(white);

      const pupil = new THREE.Mesh(this.pupilGeo, this.pupilMat);
      pupil.position.set(0, -0.006, 0.052);
      eyeGroup.add(pupil);

      const glint = new THREE.Mesh(this.glintGeo, this.glintMat);
      glint.position.set(0.022, 0.026, 0.095);
      eyeGroup.add(glint);

      bodyMesh.add(eyeGroup);
    }

    const accessoryGroup = new THREE.Group();
    bodyMesh.add(accessoryGroup);
    const haloOrRing = this.decorate(accessoryGroup, species);

    const selectionRing = new THREE.Mesh(this.selectionGeo, this.selectionMat);
    selectionRing.position.y = 0.025;
    selectionRing.visible = false;
    root.add(selectionRing);

    return {
      root,
      bodyMesh,
      leftFoot,
      rightFoot,
      haloOrRing,
      accessoryGroup,
      selectionRing,
      speciesId: species.id,
      agentId,
    };
  }

  /** Bochechas (arquétipos amigáveis) + acessório da espécie, dentro do grupo de acessórios. */
  private decorate(target: THREE.Group, species: SpeciesConfig): THREE.Object3D | undefined {
    if (species.accessory === 'none' || species.accessory === 'halo') {
      for (const side of [-1, 1]) {
        const cheek = new THREE.Mesh(this.cheekGeo, this.cheekMat);
        cheek.scale.set(1.25, 0.7, 0.5);
        cheek.position.set(side * 0.21, 0.05, 0.24);
        target.add(cheek);
      }
    }
    return this.attachAccessory(target, species.accessory);
  }

  /**
   * Troca a pele do agente para outro grupo (conversão, assimilação): cor do corpo,
   * pés e acessório. Geometrias e materiais são compartilhados, nada a descartar.
   */
  public reskin(visual: CreatureVisual, species: SpeciesConfig): void {
    if (visual.speciesId === species.id) return;
    const bodyMat = this.getBodyMaterial(species.color, species.behavior === 'ai-agent');
    visual.bodyMesh.material = bodyMat;
    visual.leftFoot.material = bodyMat;
    visual.rightFoot.material = bodyMat;
    visual.accessoryGroup.clear();
    visual.haloOrRing = this.decorate(visual.accessoryGroup, species);
    visual.speciesId = species.id;
    visual.root.userData.speciesId = species.id;
    visual.bodyMesh.userData.speciesId = species.id;
  }

  /** Coroa dourada com brilho para o líder (política). Uma só na cena, segue o líder. */
  public createLeaderMarker(): THREE.Group {
    const group = new THREE.Group();
    const crown = new THREE.Group();
    const band = new THREE.Mesh(this.leaderBandGeo, this.goldMat);
    band.castShadow = true;
    crown.add(band);
    const spikes = 5;
    for (let i = 0; i < spikes; i++) {
      const ang = (i / spikes) * Math.PI * 2;
      const spike = new THREE.Mesh(this.leaderSpikeGeo, this.goldMat);
      spike.position.set(Math.cos(ang) * 0.185, 0.115, Math.sin(ang) * 0.185);
      crown.add(spike);
      const gem = new THREE.Mesh(this.leaderGemGeo, this.leaderGemMat);
      gem.position.set(Math.cos(ang + Math.PI / spikes) * 0.19, 0.0, Math.sin(ang + Math.PI / spikes) * 0.19);
      crown.add(gem);
    }
    group.add(crown);
    const glow = new THREE.Mesh(this.leaderGlowGeo, this.leaderGlowMat);
    glow.position.y = -0.04;
    glow.name = 'leader-glow';
    group.add(glow);
    return group;
  }

  /** Anéis de convicção (debate) num InstancedMesh só: escala e cor por agente. */
  public createConvictionRings(capacity: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(this.convictionGeo, this.convictionMat, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.setColorAt(0, new THREE.Color(0xffffff));
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    return mesh;
  }

  private attachAccessory(bodyMesh: THREE.Object3D, accessory: AccessoryKind): THREE.Object3D | undefined {
    switch (accessory) {
      case 'horns': {
        // Angry V-brows + little horns
        for (const side of [-1, 1]) {
          const brow = new THREE.Mesh(this.browGeo, this.darkMat);
          brow.position.set(side * 0.11, 0.285, 0.285);
          brow.rotation.z = side * 0.34;
          bodyMesh.add(brow);

          const horn = new THREE.Mesh(this.hornGeo, this.darkMat);
          horn.position.set(side * 0.16, 0.46, 0.02);
          horn.rotation.z = -side * 0.32;
          horn.castShadow = true;
          bodyMesh.add(horn);
        }
        return undefined;
      }
      case 'brows': {
        // Analytical straight brows (Tit for Tat)
        for (const side of [-1, 1]) {
          const brow = new THREE.Mesh(this.browGeo, this.darkMat);
          brow.position.set(side * 0.115, 0.295, 0.29);
          brow.rotation.z = side * 0.04;
          bodyMesh.add(brow);
        }
        return undefined;
      }
      case 'halo': {
        const halo = new THREE.Mesh(this.haloGeo, this.goldMat);
        halo.rotation.x = Math.PI / 2;
        halo.position.set(0, 0.62, 0);
        halo.castShadow = true;
        bodyMesh.add(halo);
        return halo;
      }
      case 'antenna': {
        const group = new THREE.Group();
        group.position.set(0, 0.48, 0);
        const stem = new THREE.Mesh(this.antennaStemGeo, this.darkMat);
        stem.position.y = 0.1;
        group.add(stem);
        const orb = new THREE.Mesh(this.antennaOrbGeo, this.neuralMat);
        orb.position.y = 0.25;
        group.add(orb);
        bodyMesh.add(group);
        return group;
      }
      case 'glasses': {
        const gGroup = new THREE.Group();
        gGroup.position.set(0, 0.16, 0.31);
        for (const side of [-1, 1]) {
          const lens = new THREE.Mesh(this.lensGeo, this.darkMat);
          lens.position.x = side * 0.115;
          gGroup.add(lens);
        }
        const bridge = new THREE.Mesh(this.bridgeGeo, this.darkMat);
        gGroup.add(bridge);
        bodyMesh.add(gGroup);
        return undefined;
      }
      case 'neural-ring': {
        const group = new THREE.Group();
        group.position.set(0, 0.56, 0);
        const r1 = new THREE.Mesh(this.ringGeo, this.neuralMat);
        r1.rotation.x = Math.PI / 2.4;
        group.add(r1);
        const r2 = new THREE.Mesh(this.ringGeo, this.neuralMat);
        r2.scale.setScalar(0.74);
        r2.rotation.x = -Math.PI / 2.2;
        r2.rotation.y = Math.PI / 4;
        group.add(r2);
        bodyMesh.add(group);
        return group;
      }
      case 'crown': {
        const crown = new THREE.Mesh(this.crownGeo, this.goldMat);
        crown.position.set(0, 0.54, 0);
        crown.castShadow = true;
        bodyMesh.add(crown);
        return crown;
      }
      case 'none':
      default:
        return undefined;
    }
  }

  public dispose(): void {
    this.bodyGeo.dispose();
    this.footGeo.dispose();
    this.eyeWhiteGeo.dispose();
    this.pupilGeo.dispose();
    this.glintGeo.dispose();
    this.cheekGeo.dispose();
    this.haloGeo.dispose();
    this.hornGeo.dispose();
    this.browGeo.dispose();
    this.antennaStemGeo.dispose();
    this.antennaOrbGeo.dispose();
    this.ringGeo.dispose();
    this.crownGeo.dispose();
    this.selectionGeo.dispose();
    this.lensGeo.dispose();
    this.bridgeGeo.dispose();
    this.leaderBandGeo.dispose();
    this.leaderSpikeGeo.dispose();
    this.leaderGemGeo.dispose();
    this.leaderGlowGeo.dispose();
    this.convictionGeo.dispose();
    this.leaderGemMat.dispose();
    this.leaderGlowMat.dispose();
    this.convictionMat.dispose();
    this.eyeWhiteMat.dispose();
    this.pupilMat.dispose();
    this.glintMat.dispose();
    this.cheekMat.dispose();
    this.darkMat.dispose();
    this.goldMat.dispose();
    this.neuralMat.dispose();
    this.selectionMat.dispose();
    for (const mat of this.bodyMatCache.values()) {
      mat.dispose();
    }
    this.bodyMatCache.clear();
  }
}
