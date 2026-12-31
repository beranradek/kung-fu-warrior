import * as THREE from 'three/webgpu';

export type Backend = 'webgpu' | 'webgl2';

export interface RendererHandle {
  renderer: THREE.WebGPURenderer;
  backend: Backend;
}

export interface RendererOptions {
  /** Use the WebGL2 backend also when WebGPU is available. */
  forceWebGL?: boolean;
  /** Multisampling of the canvas. Leave it off when `FramePipeline` draws the picture: it smooths the edges itself. */
  antialias?: boolean;
  /** Fixed pixel ratio. The test harness uses 1 for repeatable images. */
  pixelRatio?: number;
}

/**
 * The only place that creates the renderer. The three.js WebGPU API changes between releases,
 * so other modules must not depend on renderer set-up details.
 */
export async function createRenderer(canvas: HTMLCanvasElement, options: RendererOptions = {}): Promise<RendererHandle> {
  const renderer = new THREE.WebGPURenderer({ canvas, antialias: options.antialias ?? true, forceWebGL: options.forceWebGL ?? false });
  await renderer.init();
  renderer.setPixelRatio(options.pixelRatio ?? Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const isWebGPU = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true;
  return { renderer, backend: isWebGPU ? 'webgpu' : 'webgl2' };
}

export interface RenderStats {
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
}

/** Counters of the last rendered frame. Read directly after `render()`. */
export function readRenderStats(renderer: THREE.WebGPURenderer): RenderStats {
  const info = renderer.info;
  return {
    drawCalls: info.render.drawCalls,
    triangles: info.render.triangles,
    geometries: info.memory.geometries,
    textures: info.memory.textures,
  };
}
