import * as THREE from 'three/webgpu';
import { pass } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

export interface PipelineOptions {
  /** Bloom strength; 0 turns the effect off and gives a direct render. */
  bloomStrength: number;
  bloomRadius: number;
  /** Only pixels brighter than this value glow. Emissive surfaces must be above it. */
  bloomThreshold: number;
}

/**
 * Frame pipeline: scene pass + bloom. All post-processing lives here, so that game code calls only `render()`.
 * The pipeline keeps the scene and camera objects; change their content, not the references.
 */
export class FramePipeline {
  private readonly pipeline: THREE.RenderPipeline | undefined;
  private readonly renderer: THREE.WebGPURenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.Camera;

  constructor(renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera, options: PipelineOptions) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    if (options.bloomStrength <= 0) return;
    const scenePass = pass(scene, camera);
    const color = scenePass.getTextureNode('output');
    const glow = bloom(color, options.bloomStrength, options.bloomRadius, options.bloomThreshold);
    this.pipeline = new THREE.RenderPipeline(renderer);
    this.pipeline.outputNode = color.add(glow);
  }

  render(): void {
    if (this.pipeline) this.pipeline.render();
    else this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.pipeline?.dispose();
  }
}

/**
 * Makes image-based lighting from a small sky scene: reflections on metal and wet surfaces come from it.
 * Returns the texture for `scene.environment`.
 */
export function createEnvironmentMap(renderer: THREE.WebGPURenderer, skyScene: THREE.Scene): THREE.Texture {
  const generator = new THREE.PMREMGenerator(renderer);
  const target = generator.fromScene(skyScene, 0.04, 0.1, 500);
  generator.dispose();
  return target.texture;
}
