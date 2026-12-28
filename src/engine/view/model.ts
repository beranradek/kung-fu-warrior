import * as THREE from 'three/webgpu';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** Static (not rigged) model loaded once. Instances share geometry and materials. */
export interface ModelTemplate {
  /** Size of the source model in its own units. */
  size: THREE.Vector3;
  /**
   * New instance that stands on y = 0, centred on X and Z.
   * `fit` is the wanted size in metres: a number sets the height and keeps proportions; a vector sets each axis.
   */
  instantiate(fit: number | THREE.Vector3): THREE.Object3D;
}

/**
 * Loads a static GLB. Generated models come in any scale and with any origin,
 * so the template measures the model and each instance is normalised to a size in metres.
 */
export async function loadModel(url: string, roughness?: number): Promise<ModelTemplate> {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
  const source = gltf.scene;
  source.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(source);
  const size = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  source.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (roughness !== undefined) (mesh.material as THREE.MeshStandardMaterial).roughness = roughness;
  });
  // Move the content so that the bottom centre of the bounds is the origin.
  source.position.set(-centre.x, -box.min.y, -centre.z);
  return {
    size,
    instantiate(fit) {
      const root = new THREE.Group();
      root.add(source.clone());
      if (typeof fit === 'number') root.scale.setScalar(fit / size.y);
      else root.scale.set(fit.x / size.x, fit.y / size.y, fit.z / size.z);
      return root;
    },
  };
}
