import * as THREE from 'three/webgpu';

/** How much of a hidden player is still visible to the player. */
const OPACITY = 0.48;

/**
 * Makes objects see-through and gives their own materials back. Each material gets one see-through copy, so a material that
 * other objects use too does not change.
 */
export class Ghost {
  private readonly copies = new Map<THREE.Material, THREE.Material>();
  private swapped: { mesh: THREE.Mesh; own: THREE.Material | THREE.Material[]; castShadow: boolean }[] = [];

  show(roots: THREE.Object3D[]): void {
    this.hide();
    for (const root of roots) {
      root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        this.swapped.push({ mesh, own: mesh.material, castShadow: mesh.castShadow });
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map((m) => this.copy(m)) : this.copy(mesh.material);
        mesh.castShadow = false;
      });
    }
  }

  /** Some materials change while the player is hidden (blood on the blade). */
  update(): void {
    if (this.swapped.length === 0) return;
    for (const [own, copy] of this.copies) copy.opacity = own.opacity * OPACITY;
  }

  hide(): void {
    for (const { mesh, own, castShadow } of this.swapped) {
      mesh.material = own;
      mesh.castShadow = castShadow;
    }
    this.swapped = [];
  }

  private copy(own: THREE.Material): THREE.Material {
    const known = this.copies.get(own);
    if (known) return known;
    const copy = own.clone();
    copy.opacity = own.opacity * OPACITY;
    copy.transparent = true;
    const lit = copy as THREE.MeshStandardMaterial;
    // A cold light on the edge of the shape.
    if (lit.isMeshStandardMaterial) lit.emissive = new THREE.Color(0x24506a);
    this.copies.set(own, copy);
    return copy;
  }
}
