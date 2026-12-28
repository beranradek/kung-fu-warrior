import * as THREE from 'three/webgpu';
import {
  metalness, mix, mrt, normalView, output, packNormalToRGB, pass, roughness, sample, unpackRGBToNormal, vec2, vec4,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';

export interface PipelineOptions {
  /** Bloom strength; 0 turns the effect off. */
  bloomStrength: number;
  bloomRadius: number;
  /** Only pixels brighter than this value glow. Emissive surfaces must be above it. */
  bloomThreshold: number;
  /**
   * Screen-space reflections on smooth surfaces (wet ground): 0 = off, 1 = full strength.
   * It costs GPU time; use it on levels that have wet or polished surfaces.
   */
  reflections: number;
  /** Ambient occlusion (dark contact areas in corners and below objects): 0 = off, 1 = full strength. */
  occlusion: number;
}

/**
 * Frame pipeline: scene pass + ambient occlusion + screen-space reflections + bloom. All post-processing lives here,
 * so that game code calls only `render()`. With all effects off it is a direct render.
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
    if (options.bloomStrength <= 0 && options.reflections <= 0 && options.occlusion <= 0) return;

    const scenePass = pass(scene, camera);
    const base = scenePass.getTextureNode('output');
    // `add(0)` gives both branches the same node type.
    let color = base.add(0);
    if (options.reflections > 0 || options.occlusion > 0) {
      // Extra render targets: view-space normal and (metalness, roughness) per pixel.
      const targets = mrt({ output, normal: packNormalToRGB(normalView), surface: vec2(metalness, roughness) });
      // Blended materials blend also in the extra targets. Thus an additive effect that writes zero there changes nothing.
      targets.setBlendMode('normal', new THREE.BlendMode(THREE.MaterialBlending));
      targets.setBlendMode('surface', new THREE.BlendMode(THREE.MaterialBlending));
      scenePass.setMRT(targets);
      const depth = scenePass.getTextureNode('depth');
      // The effect nodes read the normal at other screen positions, so the unpack step must be a sampler.
      const packedNormal = scenePass.getTextureNode('normal');
      const normal = sample((uv) => unpackRGBToNormal(packedNormal.sample(uv)));
      const surface = scenePass.getTextureNode('surface');
      if (options.occlusion > 0) {
        const occlusion = ao(depth, normal, camera);
        occlusion.resolutionScale = 0.5;
        occlusion.radius.value = 0.6;
        occlusion.samples.value = 8;
        color = base.mul(mix(1, occlusion.getTextureNode().r, options.occlusion));
      }
      if (options.reflections > 0) {
        const reflection = ssr(base, depth, normal, {
          metalnessNode: surface.r, roughnessNode: surface.g, reflectNonMetals: true, camera,
        });
        reflection.resolutionScale = 0.5;
        reflection.maxDistance.value = 14;
        reflection.thickness.value = 0.25;
        reflection.quality.value = 0.4;
        // Smooth surfaces reflect more. The reflection adds to the lit colour.
        const gloss = surface.g.oneMinus().pow(2);
        color = color.add(reflection.rgb.mul(gloss).mul(options.reflections));
      }
    }
    const result = options.bloomStrength > 0
      ? color.add(bloom(color, options.bloomStrength, options.bloomRadius, options.bloomThreshold))
      : color;
    this.pipeline = new THREE.RenderPipeline(renderer);
    this.pipeline.outputNode = result;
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

/**
 * For additive effect materials (light streaks, glows): they add nothing to the normal and surface buffers of the pipeline.
 * Without it a blended effect changes the normals below it and the reflections there become noise.
 */
export function keepOutOfSurfaceBuffers(material: THREE.NodeMaterial): void {
  material.mrtNode = mrt({ normal: vec4(0), surface: vec4(0) });
}
