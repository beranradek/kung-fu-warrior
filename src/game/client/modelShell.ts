import * as THREE from 'three/webgpu';

export interface ShellHit {
  point: THREE.Vector3;
  normal: THREE.Vector3;
}

/**
 * All triangles of a model in the space of its parent, as plain numbers. A ray test or a decal on the model itself goes through its
 * packed attributes and takes 10 to 30 ms for 4000 triangles; here it takes less than 1 ms.
 */
export class ModelShell {
  /** Nine numbers for each triangle. */
  private readonly corners: Float32Array;

  constructor(model: THREE.Object3D) {
    const corners: number[] = [];
    const v = new THREE.Vector3();
    const toParent = new THREE.Matrix4();
    model.updateWorldMatrix(true, true);
    const fromWorld = (model.parent?.matrixWorld ?? new THREE.Matrix4()).clone().invert();
    model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const position = mesh.geometry.getAttribute('position');
      const { index } = mesh.geometry;
      toParent.multiplyMatrices(fromWorld, mesh.matrixWorld);
      for (let i = 0; i < (index?.count ?? position.count); i++) {
        v.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(toParent);
        corners.push(v.x, v.y, v.z);
      }
    });
    this.corners = new Float32Array(corners);
  }

  /** First front side on the ray. */
  cast(from: THREE.Vector3, dir: THREE.Vector3, far: number): ShellHit | undefined {
    const c = this.corners;
    let best = far;
    let at = -1;
    const { x: dx, y: dy, z: dz } = dir;
    for (let i = 0; i < c.length; i += 9) {
      // No arrays in this loop: it runs for each triangle.
      const ax = c[i]!;
      const ay = c[i + 1]!;
      const az = c[i + 2]!;
      const ux = c[i + 3]! - ax;
      const uy = c[i + 4]! - ay;
      const uz = c[i + 5]! - az;
      const vx = c[i + 6]! - ax;
      const vy = c[i + 7]! - ay;
      const vz = c[i + 8]! - az;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const facing = nx * dx + ny * dy + nz * dz;
      if (facing >= 0) continue;
      const wx = ax - from.x;
      const wy = ay - from.y;
      const wz = az - from.z;
      const t = (wx * nx + wy * ny + wz * nz) / facing;
      if (t < 0 || t >= best) continue;
      // The place on the plane in parts of the two edges.
      const px = dx * t - wx;
      const py = dy * t - wy;
      const pz = dz * t - wz;
      const uu = ux * ux + uy * uy + uz * uz;
      const uv = ux * vx + uy * vy + uz * vz;
      const vv = vx * vx + vy * vy + vz * vz;
      const pu = px * ux + py * uy + pz * uz;
      const pv = px * vx + py * vy + pz * vz;
      const area = uu * vv - uv * uv;
      const a = (pu * vv - pv * uv) / area;
      const b = (pv * uu - pu * uv) / area;
      if (a < 0 || b < 0 || a + b > 1) continue;
      best = t;
      at = i;
    }
    if (at < 0) return undefined;
    const [a, b, d] = [0, 3, 6].map((k) => new THREE.Vector3().fromArray(c, at + k)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    return { point: from.clone().addScaledVector(dir, best), normal: b.sub(a).cross(d.sub(a)).normalize() };
  }

  /**
   * Triangles in a box at `point` that look along its Z axis, with texture coordinates over the box. They are not cut at its sides:
   * the texture must have an empty border (and no repeat).
   */
  decal(point: THREE.Vector3, turn: THREE.Quaternion, width: number, height: number, depth: number): THREE.BufferGeometry {
    const c = this.corners;
    const x = new THREE.Vector3(1, 0, 0).applyQuaternion(turn);
    const y = new THREE.Vector3(0, 1, 0).applyQuaternion(turn);
    const z = new THREE.Vector3(0, 0, 1).applyQuaternion(turn);
    const along = (axis: THREE.Vector3, i: number): number =>
      (c[i]! - point.x) * axis.x + (c[i + 1]! - point.y) * axis.y + (c[i + 2]! - point.z) * axis.z;
    const reach = (width + height) / 2;
    const [positions, normals, uvs]: [number[], number[], number[]] = [[], [], []];
    const [a, b, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < c.length; i += 9) {
      if (Math.min(c[i + 1]!, c[i + 4]!, c[i + 7]!) > point.y + reach) continue;
      if (Math.max(c[i + 1]!, c[i + 4]!, c[i + 7]!) < point.y - reach) continue;
      const [u0, u1, u2] = [along(x, i) / width, along(x, i + 3) / width, along(x, i + 6) / width];
      if (Math.min(u0, u1, u2) > 0.5 || Math.max(u0, u1, u2) < -0.5) continue;
      const [v0, v1, v2] = [along(y, i) / height, along(y, i + 3) / height, along(y, i + 6) / height];
      if (Math.min(v0, v1, v2) > 0.5 || Math.max(v0, v1, v2) < -0.5) continue;
      const [d0, d1, d2] = [along(z, i), along(z, i + 3), along(z, i + 6)];
      if (Math.min(d0, d1, d2) > depth / 2 || Math.max(d0, d1, d2) < -depth / 2) continue;
      a.set(c[i + 3]! - c[i]!, c[i + 4]! - c[i + 1]!, c[i + 5]! - c[i + 2]!);
      b.set(c[i + 6]! - c[i]!, c[i + 7]! - c[i + 1]!, c[i + 8]! - c[i + 2]!);
      n.crossVectors(a, b).normalize();
      if (n.dot(z) < 0.45) continue;
      for (let k = 0; k < 9; k++) positions.push(c[i + k]!);
      for (let k = 0; k < 3; k++) normals.push(n.x, n.y, n.z);
      uvs.push(u0 + 0.5, v0 + 0.5, u1 + 0.5, v1 + 0.5, u2 + 0.5, v2 + 0.5);
    }
    return new THREE.BufferGeometry()
      .setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
      .setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
      .setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  }
}
