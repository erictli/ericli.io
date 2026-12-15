import { BICUBIC, COMMON, NOISE, TEX_NOISE } from "@/lib/vignettes/glsl/common";

export const MAX_TAPS = 6;
export const TAP_SECONDS = 2.4;

const RIPPLE_UNIFORMS = /* glsl */ `
uniform highp sampler2D uRipple;
uniform vec4 uRippleRect; // origin x, origin z, 1 / size, texels across
uniform float uRippleOn;
uniform vec2 uTravel;

float rippleFade(vec2 uv) {
  vec2 e = smoothstep(0.0, 0.1, uv) * (1.0 - smoothstep(0.9, 1.0, uv));
  return e.x * e.y;
}
`;

export const WATER_VERT = /* glsl */ `
${COMMON}
${BICUBIC}
${RIPPLE_UNIFORMS}
uniform highp sampler2D uDisp0;
uniform highp sampler2D uDisp1;
uniform highp sampler2D uDisp2;
uniform vec4 uCascadeL;
uniform float uTexN;
uniform float uSpacing;
uniform float uCrestK;
uniform vec2 uWindDir;
uniform float uLean;
out vec3 vWorld;
out vec2 vXZ;
out float vHeight;
out float vCrest;
out vec2 vWakeSlope;
out vec3 vCompression;
uniform float uWaveTime;
uniform float uWake;
uniform float uPinch;

// A train of dispersing crests from boat traffic. Three neighboring wave
// numbers travel at their own frequencies. The group moves at about half
// the speed of each crest. Carry the horizontal displacement through
// to the normal. The symmetric Jacobian needs only xx, xz and zz.
vec3 wake(vec2 xz, vec2 dir, float k, float amplitude, float offset) {
  vec3 ks = k * vec3(0.89, 1.0, 1.13);
  // Slightly divergent rays give each group a finite width. A single
  // direction produces identical edges running across the whole view.
  vec3 spread = vec3(-0.114, 0.0, 0.081);
  vec3 along = sqrt(1.0 - spread * spread);
  vec3 dx = along * dir.x - spread * dir.y;
  vec3 dz = along * dir.y + spread * dir.x;
  vec3 phase = ks * (dx * xz.x + dz * xz.y) - sqrt(GRAVITY * ks) * uWaveTime + offset;
  vec3 weights = uWake * amplitude * vec3(0.28, 0.5, 0.22);
  vec3 s = sin(phase) * weights;
  vec3 c = cos(phase) * weights;
  vWakeSlope -= vec2(dot(s * ks, dx), dot(s * ks, dz));
  vCompression += uPinch * vec3(dot(c * ks, dx * dx), dot(c * ks, dx * dz), dot(c * ks, dz * dz));
  return vec3(-uPinch * dot(s, dx), c.x + c.y + c.z, -uPinch * dot(s, dz));
}

float lodFor(float spacing, float L) { return max(log2(spacing * uTexN / L), 0.0); }

void main() {
  vec2 xz = position.xz - uTravel;
  float dist = length(position - cameraPosition);
  float spacing = max(dist * uSpacing, 0.005);
  vec3 d0 = textureSmooth(uDisp0, xz / uCascadeL.x, uTexN, lodFor(spacing, uCascadeL.x)).xyz;
  vWakeSlope = vec2(0.0);
  vCompression = vec3(0.0);
  vec3 boat = wake(xz, vec2(0.96, -0.28), 2.04, 0.036, 1.3);
  boat += wake(xz, vec2(0.9165, 0.4), 3.28, 0.013, 3.6);
  // Short waves bunch up on the crests of the long ones and stretch out in
  // the troughs, which is what makes a crest read as a sharp, busy line.
  float crest = clamp(1.0 + uCrestK * (d0.y + boat.y), 0.5, 1.6);
  vec3 d1 = textureSmooth(uDisp1, xz / uCascadeL.y, uTexN, lodFor(spacing, uCascadeL.y)).xyz;
  vec3 d2 = textureSmooth(uDisp2, xz / uCascadeL.z, uTexN, lodFor(spacing, uCascadeL.z)).xyz;
  vec3 d = boat + d0 + (d1 + d2) * mix(1.0, crest, 0.6);
  if (uRippleOn > 0.5) {
    vec2 ruv = (position.xz - uRippleRect.xy) * uRippleRect.z;
    if (ruv.x > 0.0 && ruv.y > 0.0 && ruv.x < 1.0 && ruv.y < 1.0) {
      float lod = max(log2(spacing * uRippleRect.w * uRippleRect.z), 0.0);
      d.y += textureSmooth(uRipple, ruv, uRippleRect.w, lod).x * rippleFade(ruv);
    }
  }
  // Wind waves lean downwind: the front face steepens and the back face
  // eases off, the way a crest looks just before it breaks.
  d.xz += uWindDir * d.y * uLean;
  vec3 world = position + d;
  vWorld = world;
  vXZ = xz;
  vHeight = d.y;
  vCrest = crest;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

export const WATER_FRAG = /* glsl */ `
${COMMON}
${BICUBIC}
${NOISE}
${TEX_NOISE}
${RIPPLE_UNIFORMS}
in vec3 vWorld;
in vec2 vXZ;
in float vHeight;
in float vCrest;
in vec2 vWakeSlope;
in vec3 vCompression;
layout(location = 0) out highp vec4 fragColor;

uniform highp sampler2D uDisp0;
uniform highp sampler2D uDisp1;
uniform highp sampler2D uSlope0;
uniform highp sampler2D uSlope1;
uniform highp sampler2D uSlope2;
uniform highp sampler2D uSlope3;
uniform vec4 uCascadeL;
uniform float uTexN;

uniform sampler2D uSky;
uniform float uSkyTexel;
uniform float uSkyMaxLod;
uniform float uCloudShadow;
uniform vec2 uCloudDrift;

uniform vec3 uSunDir;
uniform vec3 uSunIrr;
uniform vec3 uMoonDir;
uniform vec3 uMoonIrr;
uniform float uNight;
uniform float uHarborIrr;
uniform float uPierIrr;
uniform vec3 uWaterColor;
uniform vec3 uScatterColor;
uniform float uBaseVar;
uniform vec2 uWindDir;
uniform float uWindSpeed;
uniform float uGustiness;
uniform float uGustTravel;
uniform float uWaveTime;
uniform float uTime;
uniform int uTapCount;
uniform vec4 uTaps[${MAX_TAPS}]; // center in current coordinates, start time, inverse scale
uniform float uRain;
uniform float uFogDensity;
uniform float uFoamAmount;
uniform float uStreaks;
uniform float uWhiteBalance;
uniform float uFlash;
uniform float uLean;
uniform float uFaceK;
// Sun sparkle: the ground axes ahead of the eye (x, z) and the angle one
// sparkle cell spans across and down (radians), then the brightest a
// pixel's sunlight gets before it is spread into sparkles, and the spread of
// the steep capillary facets that throw sparkles well off the sun's path.
uniform vec4 uSparkleFrame;
uniform float uSparkleLevel;
uniform float uSparkleVar;
uniform float uSparkleWorld;

float lambdaBeckmann(float cosTheta, float s2) {
  float c = clamp(cosTheta, 1e-3, 0.9999);
  float a = c / sqrt(2.0 * s2 * (1.0 - c * c));
  if (a >= 1.6) return 0.0;
  return (1.0 - 1.259 * a + 0.396 * a * a) / (3.535 * a + 2.181 * a * a);
}

// Slope variance along the azimuth of v.
float dirVar(vec3 v, vec2 s2) {
  vec2 h = v.xz;
  float l2 = dot(h, h);
  if (l2 < 1e-8) return 0.5 * (s2.x + s2.y);
  return (s2.x * h.x * h.x + s2.y * h.y * h.y) / l2;
}

// Reflected radiance per unit irradiance from a distant light. The slopes a
// pixel can't resolve are Gaussian around the resolved slope sN, with
// different spreads along and across the wind (Beckmann), so glints stretch
// into streaks the way they do on real water.
float glint(vec3 L, vec3 V, vec2 sN, vec2 s2) {
  if (L.y <= 0.0) return 0.0;
  vec3 H = normalize(L + V);
  if (H.y <= 0.02) return 0.0;
  vec2 ds = -H.xz / H.y - sN;
  float p = exp(-0.5 * (ds.x * ds.x / s2.x + ds.y * ds.y / s2.y)) / (TAU * sqrt(s2.x * s2.y));
  float Hy2 = H.y * H.y;
  float F = 0.02 + 0.98 * pow(1.0 - clamp(dot(V, H), 0.0, 1.0), 5.0);
  float G = 1.0 / (1.0 + lambdaBeckmann(L.y, dirVar(L, s2)) + lambdaBeckmann(V.y, dirVar(V, s2)));
  return F * p * G / (4.0 * max(V.y, 0.02) * Hy2 * Hy2);
}

uint pcg3(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v.x ^ v.y ^ v.z;
}

// Sunlight off facets far too small to see, as it really arrives: not an
// even sheen but points, each a facet turned just right, lit for a moment
// and gone as the capillaries move. A cell is lit with the chance the smooth
// model gives it and a lit one carries all of it, so the frame's light is
// unchanged. Cells are fixed on the water: a couple of pixels across in the
// distance, and near the camera no smaller than a facet (uSparkleWorld), so
// close sparkles are bigger, softer and stretched across the view the way
// foreshortened glints are. Each is drawn from its own cell and the nearest
// neighbors, so none is clipped square. Returns the multiplier on the
// smooth glint; near is 0 far off, 1 where cells are several times a pixel.
float sparkle(vec2 xz, float level, out float near) {
  near = 0.0;
  float chance = min(level, 1.0);
  if (chance < 1e-4) return 0.0;
  vec2 f = uSparkleFrame.xy;
  vec2 rel = xz - cameraPosition.xz;
  float ahead = max(dot(rel, f), 0.5);
  float across = dot(rel, vec2(-f.y, f.x));
  float e = cameraPosition.y;
  float w = uSparkleWorld;
  float slant = length(vec2(ahead, e));
  float cellAcross = max(w, uSparkleFrame.z * slant);
  // Down the view, cells are w deep out to where a pixel-sized cell grows
  // past that (a0), then a fixed angle: the integral of 1 / cell depth.
  float a0sq = w * e / uSparkleFrame.w - e * e;
  float down;
  if (a0sq <= 0.0) {
    down = atan(ahead, e) / uSparkleFrame.w;
  } else {
    float a0 = sqrt(a0sq);
    down = ahead < a0 ? ahead / w : a0 / w + (atan(ahead, e) - atan(a0, e)) / uSparkleFrame.w;
  }
  near = clamp((w / (uSparkleFrame.z * slant) - 1.0) / 3.0, 0.0, 1.0);
  vec2 p = vec2(across / cellAcross, down);
  vec2 base = floor(p);
  vec2 side = step(0.5, p - base) * 2.0 - 1.0;
  float t0 = mod(uTime, 1000.0);
  float sum = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 c = base + vec2(float(i & 1), float(i >> 1)) * side;
    uvec2 cell = uvec2(ivec2(c));
    uint ha = pcg3(uvec3(cell, 7u));
    // Each facet catches the sun for a tenth to a half of a second.
    float life = 0.12 + 0.4 * float(ha & 0xffffu) / 65535.0;
    float t = t0 / life + float(ha >> 16u) / 65535.0;
    uint hb = pcg3(uvec3(cell, uint(int(floor(t))) * 2u + 1u));
    if (float(hb) * (1.0 / 4294967296.0) >= chance) continue;
    uint hc = pcg3(uvec3(hb, cell.x ^ 0x9e37u, cell.y));
    vec3 r = vec3(float(hc & 255u), float((hc >> 8u) & 255u), float((hc >> 16u) & 255u)) / 255.0;
    vec2 q = p - c - (0.2 + 0.6 * r.xy);
    float env = sin(PI * fract(t));
    // Some facets are bigger or better turned than others: mean 1.
    float bright = (0.25 + 1.5 * r.z * r.z) / 0.75;
    sum += env * env * bright * exp(-dot(q, q) * (1.0 / (2.0 * 0.3 * 0.3)));
  }
  // Mean of env² (1/2) times a dot's area in cells (2π·0.3²).
  return sum / (0.5 * 0.5655 * chance);
}

// A wave texture at the mip level the pixel footprint calls for, cubic when
// that is the finest one.
vec4 waveTexture(sampler2D tex, vec2 uv, float n) {
  vec2 st = uv * n;
  float lod = 0.5 * log2(max(dot(dFdx(st), dFdx(st)), dot(dFdy(st), dFdy(st))) + 1e-8);
  return textureSmooth(tex, uv, n, lod);
}

// The sky map covers azimuth 0–360° across and elevation 0–90° up, with rows
// packed toward the horizon (v = sqrt(elevation / 90°)).
// Rough water smears a reflection far more up and down than sideways (a
// light on the far shore becomes a vertical streak), so the elevation is
// blurred with the mip the roughness calls for and the azimuth with a
// finer one.
vec3 skyAt(vec3 r, float lod) {
  float az = atan(r.x, -r.z);
  vec2 uv = vec2(fract(az / TAU), sqrt(asin(clamp(r.y, 0.0, 1.0)) / (PI * 0.5)));
  float fine = max(lod - 1.5, 1.0);
  float dv = exp2(lod) * 0.7 / 256.0;
  return 0.25 * (2.0 * textureLod(uSky, uv, fine).rgb + textureLod(uSky, uv + vec2(0.0, dv), fine).rgb + textureLod(uSky, uv - vec2(0.0, dv), fine).rgb);
}

// Gust patches ("cat's paws"): darker, rougher streaks racing downwind,
// glassy slicks between them.
float gustField(vec2 p, float dist) {
  vec2 w = uWindDir;
  vec2 along = vec2(dot(p, w), dot(p, vec2(-w.y, w.x)));
  along.x -= uGustTravel;
  float n = tfbm(along * vec2(0.04, 0.06), 3);
  // The fine streaking is sub-pixel past a few meters and would only sparkle.
  float streak = mix(tnoise(along * vec2(0.08, 0.9) + 7.0), 0.5, smoothstep(5.0, 18.0, dist));
  float g = smoothstep(0.3, 0.7, n) * 0.85 + streak * 0.15;
  return mix(1.0, 0.55 + 0.8 * g, uGustiness);
}

vec2 rainLayer(vec2 p, float cells, float seed) {
  vec2 q = p * cells + seed * 13.7;
  vec2 cell = floor(q);
  vec2 grad = vec2(0.0);
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 c = cell + vec2(float(i), float(j));
      float rate = 1.35 + 0.85 * hash12(c * 1.7 + seed);
      float phase = uTime * rate + hash12(c + seed * 3.0) * 7.0;
      float drop = floor(phase);
      float age = fract(phase);
      if (hash12(c + drop * 3.1 + seed) > uRain) continue;
      vec2 center = c + hash22(c + drop * 1.3 + seed);
      vec2 dv = q - center;
      float d = length(dv);
      // A brief pit, then a pair of shallow rings moving away from it.
      // Cap the radius within the searched cells and soften the wave train
      // at grazing angles where it falls below a pixel.
      float x = (d - age * .92) * 23.0;
      float envelope = (1.0 - age) * (1.0 - smoothstep(2.0, 8.0, abs(x)));
      float pit = (1.0 - smoothstep(0.0, 0.13, d)) * (1.0 - smoothstep(0.0, 0.18, age));
      grad += (9.0 * pit - sin(x) * 7.0 * envelope) * dv / max(d, 1e-4);
    }
  }
  return grad * cells;
}

// A tap makes ripples too fine for the drag simulation's 11 cm grid.
// Evaluate their slopes directly on the moving water. In deep water
// the packet travels at about half the speed of each crest. The longer
// waves move ahead, leaving a few closer-spaced rings on the inside.
vec2 tapSlope(vec2 p) {
  const float k = 56.0;
  float omega = dispersion(k, 12.0);
  vec2 slope = vec2(0.0);
  for (int i = 0; i < ${MAX_TAPS}; i++) {
    if (i >= uTapCount) break;
    vec4 tap = uTaps[i];
    vec2 offset = (p - tap.xy) * tap.w;
    float r = length(offset);
    float age = uTime - tap.z;
    float t = age * sqrt(tap.w) * 1.16;
    float d = r - 0.5 * omega * t / k;
    float width = 0.052 + 0.078 * t;
    if (abs(d) > 2.8 * width) continue;
    float phase = k * (r - d * d / (r + 0.16)) - omega * t;
    float envelope = exp(-0.78 * d * d / (width * width) - 1.38 * t);
    float fade = 1.0 - smoothstep(1.8, ${TAP_SECONDS}, age);
    slope += offset / max(r, 0.026) * (0.265 * sin(phase) * envelope * fade);
  }
  return slope;
}

// Whitecap foam is lace, not a sheet: thin foam breaks into patches first.
float foamCoverage(vec2 p, float amount) {
  float a = clamp(amount, 0.0, 1.0);
  // Thin lace around the dense core of the breaking crest. The
  // largest bubbles stretch downwind and smaller holes open as it thins.
  vec2 q = vec2(dot(p, uWindDir), dot(p, vec2(-uWindDir.y, uWindDir.x)));
  q.x -= uWaveTime * .055;
  vec2 flow = q * vec2(6., 16.);
  vec2 swirls = vec2(tnoise(flow), tnoise(flow + 17.));
  float lace = tfbm(flow + 2.1 * swirls, 3) * .62 + tnoise(2.1*flow) * .38;
  float bubbles = tnoise(q * 88. + 4. * swirls);
  float dense = smoothstep(.72 - .24*a, .88 - .22*a, lace);
  float mist = smoothstep(.5 - .19*a, .95 - .2*a, lace);
  return a * (.028 + (.12*mist + .48*dense) * (.42 + bubbles));
}

void main() {
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;

  vec2 uv0 = vXZ / uCascadeL.x;
  vec2 uv1 = vXZ / uCascadeL.y;
  vec2 uv2 = vXZ / uCascadeL.z;
  vec4 s0 = waveTexture(uSlope0, uv0, uTexN);
  vec4 s1 = waveTexture(uSlope1, uv1, uTexN);
  vec4 s2 = waveTexture(uSlope2, uv2, uTexN);
  // The finest tile's texels are a centimeter: never magnified enough to show.
  vec4 s3 = texture(uSlope3, vXZ / uCascadeL.w);
  float gust = gustField(vXZ + uTravel, dist);
  // The crest shelters the face in front of it from the wind, so ripples grow
  // on the windward back of each wave and the front stays smooth and dark.
  float rough = smoothstep(6.0, 14.0, uWindSpeed);
  float face = clamp(1.0 + uFaceK * dot(s0.xy + vWakeSlope, uWindDir), 0.25 + 0.46*rough, 1.8);
  float g1 = mix(1.0, gust, 0.45) * mix(1.0, vCrest * face, 0.68);
  // The small ripples also see the slope of the middle-sized waves.
  // Keep these facets on the windward side and leave quiet lee faces.
  float windward = smoothstep(-0.075, 0.115, dot(s1.xy, uWindDir));
  float g2 = max(gust * vCrest * face * mix(0.64, 1.22, windward), 0.82 * rough);
  vec2 slope = vWakeSlope + s0.xy + s1.xy * g1 + (s2.xy + s3.xy) * g2;
  vec2 var = max(s0.zw - s0.xy * s0.xy, 0.0)
    + max(s1.zw - s1.xy * s1.xy, 0.0) * g1 * g1
    + (max(s2.zw - s2.xy * s2.xy, 0.0) + max(s3.zw - s3.xy * s3.xy, 0.0)) * g2 * g2;
  // Capillary ripples below the texel size: rougher along the wind than across it.
  vec2 w2 = uWindDir * uWindDir;
  var += uBaseVar * g2 * g2 * vec2(1.3 * w2.x + 0.7 * w2.y, 1.3 * w2.y + 0.7 * w2.x);

  if (uRippleOn > 0.5) {
    vec2 ruv = (vXZ + uTravel - uRippleRect.xy) * uRippleRect.z;
    if (ruv.x > 0.0 && ruv.y > 0.0 && ruv.x < 1.0 && ruv.y < 1.0) {
      vec4 r = waveTexture(uRipple, ruv, uRippleRect.w);
      float f = rippleFade(ruv);
      slope += r.yz * f;
      var += max(r.w - dot(r.yz, r.yz), 0.0) * 0.5 * f;
    }
  }

  if (uTapCount > 0) slope += tapSlope(vXZ);
  if (uRain > 0.0) {
    float near = 1.0 - smoothstep(7.1, 19.8, dist);
    if (near > 0.02) {
      vec2 rs = rainLayer(vXZ, 4.5, 0.0) * 0.004 + rainLayer(vXZ, 8.0, 1.0) * 0.00145;
      slope += rs * near;
    }
    var += (1.0 - near) * 0.0016 * uRain;
  }
  // Inverse transpose of the wake deformation. Pinch highlights onto
  // the crests and leave the longer trough faces comparatively smooth.
  vec3 j = vec3(1.0, 0.0, 1.0) - vCompression;
  float det = max(j.x * j.z - j.y * j.y, 0.28);
  slope = (slope * j.zx - slope.yx * j.y) / det;
  var = (var * j.zx * j.zx + var.yx * j.y * j.y) / (det * det);
  // The lean shears the surface downwind (see the vertex shader): slopes
  // compress on the front face and stretch on the back.
  float lean = 1.0 / clamp(1.0 + uLean * dot(slope, uWindDir), 0.35, 3.0);
  slope *= lean;
  var *= lean * lean;
  // Fine spray and blown-out capillaries leave very few mirror-smooth
  // facets in a gale, even in the lee of a crest.
  var = max(var, vec2(2e-5 + .00085 * rough));
  float sigma2 = 0.5 * (var.x + var.y);

  vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
  float NdV = max(dot(N, V), 0.0);
  // Unpolarized Fresnel at an air/water interface, n = 1.333.
  float transmitted = sqrt(1.333 * 1.333 - 1.0 + NdV * NdV);
  float rs = (NdV - transmitted) / (NdV + transmitted);
  float rp = (1.777 * NdV - transmitted) / (1.777 * NdV + transmitted);
  float F = 0.5 * (rs * rs + rp * rp);

  vec3 R = reflect(-V, N);
  // A ray below the local horizon meets another wave first. It loses
  // contrast to the water instead of mirroring a second copy of the sky.
  float visibleSky = mix(0.16, 1.0, smoothstep(-0.28, 0.07, R.y));
  // Near a crest a single pixel can span a large angle in the sky.
  // Include that footprint, especially near the horizon where the sky
  // texture packs the most rows per degree. This keeps the distant shore
  // from aliasing into dark contours around every reflected patch of sky.
  float footprint = max(length(dFdx(R)), length(dFdy(R)));
  float stretch = inversesqrt(max(0.07, abs(R.y)));
  float spread = max(2.0 * sqrt(sigma2), 0.45 * footprint) * stretch;
  R.y = abs(R.y);
  // Never sharper than a mip down: the shore's lights are texel noise up close.
  float lod = clamp(log2(spread / uSkyTexel), 1.0, uSkyMaxLod);
  vec3 sky = skyAt(R, lod);

  // Diffuse sky light: what the water column sees is mostly the upper sky,
  // not the horizon band the map's rows crowd toward.
  vec3 ambient = 0.75 * textureLod(uSky, vec2(0.5, 0.75), uSkyMaxLod - 2.0).rgb + 0.25 * textureLod(uSky, vec2(0.5, 0.25), uSkyMaxLod - 2.0).rgb;
  ambient += vec3(0.5, 0.55, 0.7) * uFlash * 0.3;

  // Shadows of broken cloud drifting over the water.
  float shade = 1.0;
  if (uCloudShadow > 0.0) {
    shade = 1.0 - uCloudShadow * smoothstep(0.42, 0.62, tfbm((vXZ + uTravel) * 0.004 + uCloudDrift, 3));
  }
  vec3 sunIrr = uSunIrr * shade;

  vec3 spec = uMoonIrr * glint(uMoonDir, V, slope, var);
  if (uHarborIrr > 0.0) {
    // Two representative banks of lights at bearings 255° and 262.5°.
    // Give each some angular width. Their reflections then break up with
    // the facets, even where the sky map blurs distant windows together.
    vec2 lampVar = var + 0.0004;
    float amber = glint(normalize(vec3(-0.966, 0.012, 0.259)), V, slope, lampVar);
    float white = glint(normalize(vec3(-0.9914, 0.018, 0.1305)), V, slope, lampVar);
    spec += uHarborIrr * (amber * vec3(1.28, 0.55, 0.145) + white * vec3(0.32, 0.36, 0.38));
  }
  if (uPierIrr > 0.0) {
    // Local amber light and a softer, paler reflection to its right.
    // Only facets angled toward the light pick it up, leaving dark troughs.
    float amber = glint(normalize(vec3(-0.9718, 0.031, 0.2360)), V, slope, var + 0.000125);
    float pale = glint(normalize(vec3(-0.9855, 0.016, 0.1699)), V, slope, var + 0.000225);
    spec += uPierIrr * (amber * vec3(1.28, 0.59, 0.22) + pale * vec3(0.19, 0.15, 0.12));
  }
  if (uSparkleLevel > 0.0) {
    // The capillaries' own steep facets: a thin, wide tail on the slopes,
    // which scatters sparkles over the water well off the sun's path.
    float g = glint(uSunDir, V, slope, var) + 0.08 * glint(uSunDir, V, slope, var + uSparkleVar);
    float lum = dot(sunIrr, vec3(0.2126, 0.7152, 0.0722)) * g;
    // A pixel's sunlight up to the sparkle level goes into points; any more
    // (the heart of a glitter path) stays an even glare.
    float level = lum / uSparkleLevel;
    float near;
    float points = sparkle(vXZ + uTravel, level, near);
    // Close up, more of it stays an even sheen, so the sparkles sit in the
    // glint instead of on top of it.
    float m = mix(0.85, 0.5, near) * (1.0 - smoothstep(1.0, 4.0, level));
    spec += sunIrr * g * mix(1.0, points, m);
  } else {
    spec += sunIrr * glint(uSunDir, V, slope, var);
  }

  // Light scattered back up out of the water column.
  vec3 sunDiffuse = sunIrr * max(uSunDir.y, 0.0) / PI;
  // Light entering the turbid water is diffuse. Slanted light crosses
  // a longer path and the troughs receive less than the crests.
  float trough = clamp(0.88 + vHeight * 1.7, 0.56, 1.16);
  vec3 body = uWaterColor * (ambient + sunDiffuse * 0.78) * trough;
  // Sun shining through the thin tops of waves between us and the sun.
  vec3 Lh = normalize(vec3(uSunDir.x, 0.0, uSunDir.z) + 1e-5);
  float through = pow(clamp(dot(-V, Lh), 0.0, 1.0), 3.0) * clamp(vHeight * 3.0 + 0.25, 0.0, 1.0);
  body += uScatterColor * sunIrr * through * clamp(1.0 - uSunDir.y * 1.5, 0.0, 1.0) * 0.02;

  vec3 col = mix(body, sky, F * visibleSky) + spec;

  // Whitecaps where the surface folds over.
  float foam = texture(uDisp0, uv0).w + texture(uDisp1, uv1).w * 0.5;
  foam = clamp(foam * uFoamAmount, 0.0, 1.0);
  if (uStreaks > 0.0) {
    vec2 w = uWindDir;
    vec2 along = vec2(dot(vXZ, w), dot(vXZ, vec2(-w.y, w.x)));
    along.x -= uWaveTime * 0.6;
    float streak = smoothstep(0.66, 0.84, tfbm(along * vec2(0.18, 2.15), 3));
    foam += streak * uStreaks * smoothstep(0.0, 0.25, vHeight + 0.1);
  }
  if (foam > 0.001) {
    float coverage = foamCoverage(vXZ, foam);
    vec3 foamCol = 0.8 * (ambient + sunIrr * max(dot(N, uSunDir), 0.0) / PI + uMoonIrr * max(dot(N, uMoonDir), 0.0) / PI);
    col = mix(col, foamCol, coverage);
  }

  // In daylight the fog takes its color from the horizon. After dark the
  // air above the water is much dimmer than the lit strip of shoreline.
  vec3 fogCol = skyAt(normalize(vec3(-V.x, 0.02, -V.z)), 3.0);
  fogCol = mix(fogCol, vec3(0.0013, 0.00155, 0.0018), uNight);
  col = mix(fogCol, col, exp(-dist * uFogDensity));

  // A camera's auto white balance: pull the light's overall cast most of the
  // way to neutral, so sunset water reads slate blue under orange glints.
  // The light is the sky and the sun together (what a white card would
  // show), so a clear noon keeps its blue water instead of going gray.
  vec3 tint = textureLod(uSky, vec2(0.5), uSkyMaxLod).rgb + uSunIrr * max(uSunDir.y, 0.0) / PI;
  float tintLum = dot(tint, vec3(0.2126, 0.7152, 0.0722));
  col *= pow(vec3(tintLum) / max(tint, vec3(1e-6)), vec3(uWhiteBalance));

  fragColor = vec4(col, 1.0);
}
`;
