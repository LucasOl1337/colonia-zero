import * as THREE from 'three';
import type { AccessoryKind, SpeciesConfig } from '../engine/types';
import type { TextureBundle } from './textures';

export interface CreatureVisual {
  root: THREE.Group;
  bodyMesh: THREE.Mesh;
  leftFoot: THREE.Mesh;
  rightFoot: THREE.Mesh;
  haloOrRing?: THREE.Object3D;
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

  private eyeWhiteMat: THREE.MeshPhysicalMaterial;
  private pupilMat: THREE.MeshStandardMaterial;
  private glintMat: THREE.MeshBasicMaterial;
  private cheekMat: THREE.MeshStandardMaterial;
  private darkMat: THREE.MeshStandardMaterial;
  private goldMat: THREE.MeshStandardMaterial;
  private neuralMat: THREE.MeshStandardMaterial;
  private selectionMat: THREE.MeshBasicMaterial;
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

    // Soft blush cheeks on friendly archetypes
    if (species.accessory === 'none' || species.accessory === 'halo') {
      for (const side of [-1, 1]) {
        const cheek = new THREE.Mesh(this.cheekGeo, this.cheekMat);
        cheek.scale.set(1.25, 0.7, 0.5);
        cheek.position.set(side * 0.21, 0.05, 0.24);
        bodyMesh.add(cheek);
      }
    }

    const haloOrRing = this.attachAccessory(bodyMesh, species.accessory);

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
      selectionRing,
      speciesId: species.id,
      agentId,
    };
  }

  private attachAccessory(bodyMesh: THREE.Mesh, accessory: AccessoryKind): THREE.Object3D | undefined {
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
          const lens = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.018, 8, 18), this.darkMat);
          lens.position.x = side * 0.115;
          gGroup.add(lens);
        }
        const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.02, 0.02), this.darkMat);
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
