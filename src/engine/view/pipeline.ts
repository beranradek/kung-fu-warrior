import * as THREE from 'three/webgpu';
import {
  metalness, mix, mrt, normalView, output, packNormalToRGB, pass, renderOutput, roughness, sample, unpackRGBToNormal, vec2, vec4,
  velocity,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';

/**
 * Smooth edges: `fxaa` = cheapest, a little soft; `smaa` = sharp; `traa` = over several frames, also smooths leaves and fine
 * patterns. None of them uses multisampling: with three render targets it costs more, and the edge pixels of the averaged
 * normals give light sparks in the reflections.
 */
export type Antialias = 'fxaa' | 'smaa' | 'traa';

/** What the machine can do. The other options are the look of the level. */
export interface PipelineQuality {
  antialias: Antialias;
  /** Screen-space reflections, if the level has them, and their quality 0..1 (length of the steps). */
  reflections: boolean;
  reflectionQuality: number;
  /** Samples per pixel of the ambient occlusion; 0 = off. */
  occlusionSamples: number;
}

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
 * Frame pipeline: scene pass + ambient occlusion + screen-space reflections + bloom + anti-aliasing. All post-processing lives here,
 * so that game code calls only `render()`. The renderer itself needs no anti-aliasing.
 * The pipeline keeps the scene and camera objects; change their content, not the references.
 */
export class FramePipeline {
  private readonly pipeline: THREE.RenderPipeline;
  /** Nodes with render targets of their own. */
  private readonly parts: { dispose(): void }[] = [];

  constructor(
    renderer: THREE.WebGPURenderer, scene: THREE.Scene, camera: THREE.Camera, options: PipelineOptions, quality: PipelineQuality,
  ) {
    const reflections = quality.reflections ? options.reflections : 0;
    const shade = quality.occlusionSamples > 0 ? options.occlusion : 0;
    const temporal = quality.antialias === 'traa';
    const scenePass = this.keep(pass(scene, camera, { samples: 0 }));
    const base = scenePass.getTextureNode('output');
    // `add(0)` gives both branches the same node type.
    let color = base.add(0);
    if (reflections > 0 || shade > 0) {
      // Extra render targets: view-space normal and (metalness, roughness) per pixel, and the motion on the screen.
      const surfaces = { output, normal: packNormalToRGB(normalView), surface: vec2(metalness, roughness) };
      const targets = mrt(temporal ? { ...surfaces, velocity } : surfaces);
      // Blended materials blend also in the extra targets. Thus an additive effect that writes zero there changes nothing.
      targets.setBlendMode('normal', new THREE.BlendMode(THREE.MaterialBlending));
      targets.setBlendMode('surface', new THREE.BlendMode(THREE.MaterialBlending));
      scenePass.setMRT(targets);
      const depth = scenePass.getTextureNode('depth');
      // The effect nodes read the normal at other screen positions, so the unpack step must be a sampler.
      const packedNormal = scenePass.getTextureNode('normal');
      const normal = sample((uv) => unpackRGBToNormal(packedNormal.sample(uv)));
      const surface = scenePass.getTextureNode('surface');
      if (shade > 0) {
        const occlusion = this.keep(ao(depth, normal, camera));
        occlusion.resolutionScale = 0.5;
        occlusion.radius.value = 0.6;
        occlusion.samples.value = quality.occlusionSamples;
        color = base.mul(mix(1, occlusion.getTextureNode().r, shade));
      }
      if (reflections > 0) {
        const reflection = this.keep(ssr(base, depth, normal, {
          metalnessNode: surface.r, roughnessNode: surface.g, reflectNonMetals: true, camera,
        }));
        reflection.resolutionScale = 0.5;
        reflection.maxDistance.value = 14;
        reflection.thickness.value = 0.25;
        reflection.quality.value = quality.reflectionQuality;
        // Smooth surfaces reflect more. The reflection adds to the lit colour.
        const gloss = surface.g.oneMinus().pow(2);
        color = color.add(reflection.rgb.mul(gloss).mul(reflections));
      }
    } else if (temporal) scenePass.setMRT(mrt({ output, velocity }));
    if (temporal) {
      color = this.keep(traa(color, scenePass.getTextureNode('depth'), scenePass.getTextureNode('velocity'), camera)).add(0);
    }
    const result = options.bloomStrength > 0
      ? color.add(this.keep(bloom(color, options.bloomStrength, options.bloomRadius, options.bloomThreshold)))
      : color;
    this.pipeline = new THREE.RenderPipeline(renderer);
    if (temporal) {
      this.pipeline.outputNode = result;
      return;
    }
    // These two look for edges in the colours that the player sees: tone mapping comes before them.
    this.pipeline.outputColorTransform = false;
    const seen = renderOutput(result);
    this.pipeline.outputNode = this.keep(quality.antialias === 'fxaa' ? fxaa(seen) : smaa(seen));
  }

  private keep<T extends { dispose(): void }>(part: T): T {
    this.parts.push(part);
    return part;
  }

  render(): void {
    this.pipeline.render();
  }

  dispose(): void {
    this.pipeline.dispose();
    for (const part of this.parts) part.dispose();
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
