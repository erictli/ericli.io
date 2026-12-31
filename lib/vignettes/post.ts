import * as THREE from "three";
import { FullScreenQuad, Pass } from "three/examples/jsm/postprocessing/Pass.js";

// The lens: grain, vignette and a trace of color fringing, so the render reads
// as footage rather than geometry.

const VERT = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// Runs after tone mapping, in display space.
const LENS_FRAG = /* glsl */ `
in vec2 vUv;
uniform sampler2D tDiffuse;
uniform vec2 uSize;
uniform float uTime;
uniform float uGrain;
uniform float uVignette;
uniform float uFringe;
layout(location = 0) out highp vec4 fragColor;

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec2 c = vUv - 0.5;
  // Lateral color fringing grows toward the corners.
  vec2 off = c * uFringe;
  vec3 col = vec3(texture(tDiffuse, vUv + off).r, texture(tDiffuse, vUv).g, texture(tDiffuse, vUv - off).b);
  // Grain: fresh every frame, strongest in the shadows like sensor noise.
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float n = hash(vUv * uSize + fract(uTime * 7.31) * 100.0) - 0.5;
  col += n * uGrain * (1.0 - 0.6 * lum);
  col *= 1.0 - uVignette * smoothstep(0.3, 1.0, length(c) * 1.5);
  fragColor = vec4(col, 1.0);
}
`;

export class LensPass extends Pass {
  readonly uniforms: Record<string, THREE.IUniform>;
  private readonly material: THREE.ShaderMaterial;
  private readonly quad: FullScreenQuad;

  constructor() {
    super();
    this.uniforms = {
      tDiffuse: { value: null },
      uSize: { value: new THREE.Vector2(1, 1) },
      uTime: { value: 0 },
      uGrain: { value: 0.035 },
      uVignette: { value: 0.22 },
      uFringe: { value: 0.0022 },
    };
    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: VERT,
      fragmentShader: LENS_FRAG,
      uniforms: this.uniforms,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  setSize(width: number, height: number) {
    this.uniforms.uSize.value.set(width, height);
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    this.uniforms.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  dispose() {
    this.material.dispose();
    this.quad.dispose();
  }
}
