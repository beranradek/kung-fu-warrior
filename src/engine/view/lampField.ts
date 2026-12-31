import {
  cameraViewMatrix, dot, getDistanceAttenuation, If, int, Loop, mix, normalWorld, pointShadow, positionWorld, renderGroup, uniform,
  uniformArray, vec4,
} from 'three/tsl';
import * as THREE from 'three/webgpu';

/** One lantern of a `LampField`. Change the values at any time. */
export interface Lamp {
  position: THREE.Vector3;
  color: THREE.Color;
  intensity: number;
  /** Distance where the light ends, in metres. */
  range: number;
  decay: number;
}

/** A shadow map that can go from lamp to lamp. */
export interface LampShadow {
  /** Holds the shadow and its place. It is not in the scene. */
  carrier: THREE.PointLight;
  /** Index of the lamp, -1 = none. */
  lamp: number;
  /** 0 = no shadow, 1 = full shadow. */
  weight: number;
}

type Vec3 = THREE.Node<'vec3'>;
type Float = THREE.Node<'float'>;

/**
 * All lamps of a scene as one light. The shader goes through the lamps in a loop and calculates only those that reach the pixel.
 * A `PointLight` for each lamp puts a full copy of the lighting code for each lamp into each shader and calculates all of them for
 * each pixel. The number of lamps and of shadows is fixed; their values are free.
 */
export class LampField extends THREE.Light {
  readonly lamps: readonly Lamp[];
  readonly shadows: readonly LampShadow[];

  constructor(lamps: readonly Lamp[], shadows: readonly LampShadow[] = []) {
    super();
    this.lamps = lamps;
    this.shadows = shadows;
  }

  override dispose(): void {
    super.dispose();
    for (const { carrier } of this.shadows) carrier.dispose();
  }
}

class LampFieldNode extends THREE.AnalyticLightNode<LampField> {
  static get type(): string {
    return 'LampFieldNode';
  }

  private readonly places: THREE.Vector4[];
  private readonly colors: THREE.Vector4[];
  private readonly count = uniform(0, 'int').setGroup(renderGroup);
  private readonly placeNodes;
  private readonly colorNodes;
  private readonly shadowNodes: { node: Float; lamp: THREE.UniformNode<'int', number>; weight: THREE.UniformNode<'float', number> }[];

  constructor(light: LampField) {
    super(light);
    this.places = light.lamps.map(() => new THREE.Vector4());
    this.colors = light.lamps.map(() => new THREE.Vector4());
    this.placeNodes = uniformArray(this.places, 'vec4').setGroup(renderGroup);
    this.colorNodes = uniformArray(this.colors, 'vec4').setGroup(renderGroup);
    this.shadowNodes = light.shadows.map(({ carrier }) => ({
      node: pointShadow(carrier) as unknown as Float,
      lamp: uniform(-1, 'int').setGroup(renderGroup),
      weight: uniform(0).setGroup(renderGroup),
    }));
    light.addEventListener('dispose', () => this.shadowNodes.forEach((s) => s.node.dispose()));
  }

  override update(): undefined {
    const { lamps, shadows } = this.light!;
    // Dark lamps are left out, so the numbers in the shader are not those of the list.
    let n = 0;
    const slot = lamps.map((lamp, i) => {
      if (lamp.intensity <= 0) return -2 - i;
      this.places[n]!.set(lamp.position.x, lamp.position.y, lamp.position.z, lamp.range);
      const { r, g, b } = lamp.color;
      this.colors[n]!.set(r * lamp.intensity, g * lamp.intensity, b * lamp.intensity, lamp.decay);
      return n++;
    });
    this.count.value = n;
    shadows.forEach((s, k) => {
      this.shadowNodes[k]!.lamp.value = slot[s.lamp] ?? -1;
      this.shadowNodes[k]!.weight.value = s.weight;
    });
    return undefined;
  }

  override setup(builder: THREE.NodeBuilder): undefined {
    const object = (builder as unknown as { object: THREE.Object3D | null }).object;
    Loop({ start: int(0), end: this.count, type: 'int' }, ({ i }: { i: THREE.Node<'int'> }) => {
      const place = this.placeNodes.element(i) as unknown as THREE.Node<'vec4'>;
      const toLamp = place.xyz.sub(positionWorld).toConst() as Vec3;
      const square = dot(toLamp, toLamp).toConst();
      If(square.lessThan(place.w.mul(place.w)).and(dot(normalWorld, toLamp).greaterThan(0)), () => {
        const colour = this.colorNodes.element(i) as unknown as THREE.Node<'vec4'>;
        const strength = getDistanceAttenuation({ lightDistance: square.sqrt(), cutoffDistance: place.w, decayExponent: colour.w }).toVar();
        if (object?.receiveShadow) {
          for (const s of this.shadowNodes) If(i.equal(s.lamp), () => void strength.mulAssign(mix(1, s.node, s.weight)));
        }
        const direction = cameraViewMatrix.mul(vec4(toLamp, 0)).xyz.normalize();
        (builder as unknown as { lightsNode: THREE.LightsNode }).lightsNode.setupDirectLight(builder, this, {
          lightDirection: direction, lightColor: colour.xyz.mul(strength),
        });
      });
    });
    return undefined;
  }
}

LampField.registerNode(LampFieldNode);
