import * as THREE from 'three/webgpu';

/** Line overlay of physics colliders. Feed it with `PhysicsWorld.debugLines()`. */
export class ColliderDebugView {
  readonly object: THREE.LineSegments;
  private readonly geometry = new THREE.BufferGeometry();

  constructor() {
    const material = new THREE.LineBasicMaterial({ color: 0x00ff66, depthTest: false, transparent: true });
    this.object = new THREE.LineSegments(this.geometry, material);
    this.object.frustumCulled = false;
    this.object.renderOrder = 999;
    this.object.visible = false;
  }

  update(lines: { vertices: Float32Array }): void {
    this.geometry.dispose();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(lines.vertices.slice(), 3));
  }
}

/** Skeleton overlays for all skinned meshes below `root`. Returns the helpers so the caller can remove them. */
export function createSkeletonHelpers(root: THREE.Object3D): THREE.SkeletonHelper[] {
  const helpers: THREE.SkeletonHelper[] = [];
  root.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) {
      const helper = new THREE.SkeletonHelper(o);
      (helper.material as THREE.LineBasicMaterial).depthTest = false;
      helper.renderOrder = 998;
      helpers.push(helper);
    }
  });
  return helpers;
}
