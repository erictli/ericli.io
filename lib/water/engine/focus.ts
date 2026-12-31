import * as THREE from "three";
import { FullScreenQuad, Pass } from "three/examples/jsm/postprocessing/Pass.js";

// The lens over the water: one distance in focus, everything nearer and
// farther falling off into soft round blur. The blur is a share of the
// frame's height, so a phone and a wall-sized screen get the same picture,
// and `defocus` turns the focus ring: 1 is far out of focus, 0 is there.
//
// Wide blurs are gathered at half resolution from a mipmapped copy, so the
// cost doesn't grow with the radius; the slight ones either side of the
// focused band are done at full resolution, where they would show.

const VERT = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// The camera never moves far, so a pixel's distance is found by casting its
// ray at the water plane; no depth buffer needed. The radius varies slowly
// across the frame, so every pixel can gather with its own.
const RADIUS = /* glsl */ `
uniform mat4 uInvProjection;
uniform mat4 uCameraWorld;
uniform float uCameraY;
uniform float uFocus;
uniform float uNearBlur;
uniform float uFarBlur;

/** Radius of the blur disc, in full-resolution pixels. */
float blurRadius(vec2 uv) {
  vec4 view = uInvProjection * vec4(uv * 2.0 - 1.0, 1.0, 1.0);
  vec3 dir = normalize(mat3(uCameraWorld) * (view.xyz / view.w));
  float d = dir.y >= -1e-4 ? 1e4 : -uCameraY / dir.y;
  return d > uFocus ? uFarBlur * (d - uFocus) / d : uNearBlur * (uFocus - d) / d;
}

// Points spread evenly over a disc, each a golden angle on from the last.
const mat2 TURN = mat2(-0.73736887, 0.67549029, -0.67549029, -0.73736887);
`;

const COPY_FRAG = /* glsl */ `
in vec2 vUv;
uniform sampler2D tDiffuse;
layout(location = 0) out highp vec4 fragColor;
void main() {
  fragColor = texture(tDiffuse, vUv);
}
`;

const GATHER_FRAG = /* glsl */ `
in vec2 vUv;
uniform sampler2D tHalf;
uniform vec2 uTexel;
layout(location = 0) out highp vec4 fragColor;
${RADIUS}
const int TAPS = 44;
void main() {
  float r = blurRadius(vUv) * 0.5;
  if (r < 0.5) {
    fragColor = texture(tHalf, vUv);
    return;
  }
  // Read each point from the mip whose texels are as wide as the gaps
  // between points, so a bright glint fills its disc instead of dotting it.
  float lod = max(log2(r * 1.7725 / sqrt(float(TAPS))) + 0.35, 0.0);
  vec2 dir = vec2(1.0, 0.0);
  vec3 sum = vec3(0.0);
  float wsum = 0.0;
  for (int i = 0; i < TAPS; i++) {
    float t = (float(i) + 0.5) / float(TAPS);
    // A touch lighter toward the rim: soft discs, not hard-edged coins.
    float w = 1.0 - 0.45 * t;
    sum += textureLod(tHalf, vUv + dir * sqrt(t) * r * uTexel, lod).rgb * w;
    wsum += w;
    dir = TURN * dir;
  }
  fragColor = vec4(sum / wsum, 1.0);
}
`;

const COMBINE_FRAG = /* glsl */ `
in vec2 vUv;
uniform sampler2D tDiffuse;
uniform sampler2D tBlur;
uniform vec2 uTexel;
layout(location = 0) out highp vec4 fragColor;
${RADIUS}
const int TAPS = 14;
void main() {
  float r = blurRadius(vUv);
  vec3 c = texture(tDiffuse, vUv).rgb;
  // Past a radius of three these few points would be more than a pixel
  // apart, and dot a thin crest.
  if (r > 0.35 && r < 3.0) {
    vec2 dir = vec2(1.0, 0.0);
    float wsum = 1.0;
    for (int i = 0; i < TAPS; i++) {
      float t = (float(i) + 0.5) / float(TAPS);
      float w = 1.0 - 0.45 * t;
      c += texture(tDiffuse, vUv + dir * sqrt(t) * r * uTexel).rgb * w;
      wsum += w;
      dir = TURN * dir;
    }
    c /= wsum;
  }
  if (r > 1.5) c = mix(c, texture(tBlur, vUv).rgb, smoothstep(1.5, 3.0, r));
  fragColor = vec4(c, 1.0);
}
`;

const EXPOSE_FRAG = /* glsl */ `
in vec2 vUv;
uniform sampler2D tDiffuse;
uniform float uShare;
layout(location = 0) out highp vec4 fragColor;
void main() {
  fragColor = vec4(texture(tDiffuse, vUv).rgb, uShare);
}
`;

/** How much of the picture each new frame is; the rest is the frames before it. */
const SHARE = 0.4;
/** Where in the pixel each frame looks, up and down and across, in turn. */
const LOOKS = [
  [-0.125, -0.375],
  [0.125, 0.125],
  [-0.375, 0.375],
  [0.375, -0.125],
];

/**
 * What reaches the film: the scene, metered, through the lens.
 *
 * The far crests are thinner than a pixel, and break into dashes that the
 * blur would turn into beads. So edges are smoothed as the scene is drawn,
 * and the shutter stays open for a few frames, each looking at a slightly
 * different part of the pixel.
 */
export class CameraPass extends Pass {
  private readonly scene4x = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  private readonly film = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  private readonly expose = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: EXPOSE_FRAG,
    uniforms: { tDiffuse: { value: this.scene4x.texture }, uShare: { value: 1 } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  private readonly quad = new FullScreenQuad(this.expose);
  private frame = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly meter: Pass,
    private readonly lens: FocusPass,
  ) {
    super();
  }

  setSize(width: number, height: number) {
    this.scene4x.setSize(width, height);
    this.film.setSize(width, height);
    this.meter.setSize(width, height);
    this.lens.setSize(width, height);
    this.frame = 0;
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, _readBuffer: THREE.WebGLRenderTarget, dt: number, mask: boolean) {
    const { width, height } = this.film;
    const [x, y] = LOOKS[this.frame % LOOKS.length];
    this.camera.setViewOffset(width, height, x, y, width, height);
    renderer.setRenderTarget(this.scene4x);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    this.camera.clearViewOffset();

    this.expose.uniforms.uShare.value = this.frame === 0 ? 1 : SHARE;
    this.frame++;
    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.film);
    this.quad.render(renderer);
    renderer.autoClear = autoClear;

    this.meter.render(renderer, writeBuffer, this.film, dt, mask);
    this.lens.render(renderer, writeBuffer, this.film);
  }

  dispose() {
    this.scene4x.dispose();
    this.film.dispose();
    this.expose.dispose();
    this.quad.dispose();
    this.meter.dispose();
    this.lens.dispose();
  }
}

export class FocusPass extends Pass {
  /** Distance in focus, meters. */
  focus = 12;
  /** The nearest the focus ring turns to at full defocus, meters. */
  nearest = 3;
  /** Radius the blur grows toward far beyond the focus, and just short of the lens, as shares of the frame's height. */
  farBlur = 0.026;
  nearBlur = 0.012;
  /** How much wider the blur gets at full defocus. */
  open = 2.4;
  /** 0 in focus, 1 far out of it. */
  defocus = 0;

  private readonly shared: Record<string, THREE.IUniform>;
  private readonly copy: THREE.ShaderMaterial;
  private readonly gather: THREE.ShaderMaterial;
  private readonly combine: THREE.ShaderMaterial;
  private readonly quad = new FullScreenQuad();
  private readonly half: THREE.WebGLRenderTarget;
  private readonly blur: THREE.WebGLRenderTarget;
  private height = 1;

  constructor(private readonly camera: THREE.PerspectiveCamera) {
    super();
    this.shared = {
      uInvProjection: { value: camera.projectionMatrixInverse },
      uCameraWorld: { value: camera.matrixWorld },
      uCameraY: { value: 1 },
      uFocus: { value: 12 },
      uNearBlur: { value: 0 },
      uFarBlur: { value: 0 },
    };
    const make = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false });
    this.copy = make(COPY_FRAG, { tDiffuse: { value: null } });
    this.gather = make(GATHER_FRAG, { ...this.shared, tHalf: { value: null }, uTexel: { value: new THREE.Vector2(1, 1) } });
    this.combine = make(COMBINE_FRAG, { ...this.shared, tDiffuse: { value: null }, tBlur: { value: null }, uTexel: { value: new THREE.Vector2(1, 1) } });
    const opts = { type: THREE.HalfFloatType, depthBuffer: false, magFilter: THREE.LinearFilter };
    this.half = new THREE.WebGLRenderTarget(1, 1, { ...opts, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.blur = new THREE.WebGLRenderTarget(1, 1, { ...opts, minFilter: THREE.LinearFilter });
  }

  setSize(width: number, height: number) {
    const w = Math.max(Math.round(width / 2), 1);
    const h = Math.max(Math.round(height / 2), 1);
    this.half.setSize(w, h);
    this.blur.setSize(w, h);
    this.gather.uniforms.uTexel.value.set(1 / w, 1 / h);
    this.combine.uniforms.uTexel.value.set(1 / width, 1 / height);
    this.height = height;
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    const u = this.shared;
    const e = this.defocus;
    u.uInvProjection.value = this.camera.projectionMatrixInverse;
    u.uCameraWorld.value = this.camera.matrixWorld;
    u.uCameraY.value = this.camera.position.y;
    // A focus ring moves evenly in 1/distance.
    u.uFocus.value = 1 / THREE.MathUtils.lerp(1 / this.focus, 1 / this.nearest, e);
    const wider = this.height * (1 + this.open * e);
    u.uFarBlur.value = this.farBlur * wider;
    u.uNearBlur.value = this.nearBlur * wider;
    const run = (material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) => {
      this.quad.material = material;
      renderer.setRenderTarget(target);
      this.quad.render(renderer);
    };
    this.copy.uniforms.tDiffuse.value = readBuffer.texture;
    run(this.copy, this.half);
    this.gather.uniforms.tHalf.value = this.half.texture;
    run(this.gather, this.blur);
    this.combine.uniforms.tDiffuse.value = readBuffer.texture;
    this.combine.uniforms.tBlur.value = this.blur.texture;
    run(this.combine, this.renderToScreen ? null : writeBuffer);
  }

  dispose() {
    this.quad.dispose();
    this.copy.dispose();
    this.gather.dispose();
    this.combine.dispose();
    this.half.dispose();
    this.blur.dispose();
  }
}
