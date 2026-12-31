import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { PIER, fetchForWind, type WaterConditions } from "../conditions";
import { Passes, noiseTexture } from "@/lib/vignettes/gpgpu";
import { Ocean, CASCADE_SIZES, significantHeight, type SeaState } from "./ocean";
import { Ripples } from "./ripples";
import { SkyMap } from "@/lib/vignettes/sky";
import { WaterSurface, type SurfaceExtent } from "./surface";
import { Precipitation } from "./precipitation";
import { LensPass } from "@/lib/vignettes/post";
import { CameraPass, FocusPass } from "./focus";
import { GlowPass } from "@/lib/vignettes/glow";
import { SUN_E, celestial, directionFrom, luminance, meanSkyRadiance, overcastDeck, skyRadiance, transmittance } from "@/lib/vignettes/lighting";
import { MeterPass } from "@/lib/vignettes/meter";

export interface EngineOptions {
  /** Start out of focus, until `pullFocus`. */
  defocused?: boolean;
  /** Called once the first frame is on screen. */
  onReady?: () => void;
  /** Called the first time someone touches the water. */
  onInteract?: () => void;
}

// Sun sparkles: how bright one gets at its peak, as a multiple of the
// frame's mid-gray; how many pixels across the cells that hold them are; and
// the smallest a cell gets on the water (a facet, meters), which makes the
// close ones bigger and softer.
const SPARKLE = { peak: 36, cellPx: 2.2, facet: 0.02 };

// Look a little farther out over the water to foreshorten the wave faces.
// Keep the projection fixed as the wind turns. The fan, raycaster and
// glitter footprints all need to see the same horizontal field of view.
const LENS = {
  horizontalStretch: 1.46,
  fovDeg: 17.8,
  /** How far below the horizon the top of the frame sits, degrees. */
  topBelowHorizonDeg: 4.3,
  /** Focus distance at mean water level, in meters. */
  focus: 12.1,
  /** Compensate for the faster apparent motion of a tighter crop. */
  waveRate: 0.78,
  /** Handheld drift, as a multiple of a comfortable resting hand (0 = locked off). */
  handheld: 0.22,
};

const smoothstep = (a: number, b: number, x: number) => {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Values that ease toward new conditions instead of jumping. */
interface Smoothed {
  timeMs: number;
  windSpeed: number;
  windAngle: number;
  level: number;
  east: number;
  north: number;
  directNormal?: number;
  gusts: number;
  cloudCover: number;
  rain: number;
  snow: number;
  visibility: number;
  storm: number;
}

function targetsFrom(c: WaterConditions): Smoothed {
  const toward = THREE.MathUtils.degToRad(c.windDirection + 180);
  const snow = c.precipitationType === "snow";
  return {
    timeMs: c.time.getTime(),
    windSpeed: Math.max(c.windSpeed, 0),
    windAngle: toward,
    level: THREE.MathUtils.clamp(c.waterLevel ?? 0, -1.5, 1.5),
    east: c.current?.east ?? 0,
    north: c.current?.north ?? 0,
    directNormal: c.directNormal,
    gusts: Math.max(c.windGusts, c.windSpeed),
    cloudCover: THREE.MathUtils.clamp(c.cloudCover / 100, 0, 1),
    rain: snow ? 0 : Math.max(c.precipitation, 0),
    snow: snow ? Math.max(c.precipitation, 0) : 0,
    visibility: THREE.MathUtils.clamp(c.visibility, 200, 50000),
    storm: c.thunderstorm ? 1 : 0,
  };
}

/** What the camera can see of the water plane, with room for wave motion and drift. */
function visibleExtent(headingRad: number, pitchDeg: number, maxAspect: number): SurfaceExtent {
  const rad = THREE.MathUtils.degToRad;
  const half = LENS.fovDeg / 2;
  const margin = 0.8;
  const bottom = rad(-(pitchDeg - half - margin));
  const top = rad(-(pitchDeg + half + margin));
  // Waves shift the surface half a meter or so; at the near corner that is
  // several degrees of the frame.
  const rMin = Math.max((PIER.eyeHeight - 1.5) / Math.tan(bottom) - 2.5, 1);
  const rMax = (PIER.eyeHeight + 1.5) / Math.tan(top) * 1.1 + 2;
  const halfAngle = Math.atan((Math.tan(rad(half)) * maxAspect) / (LENS.horizontalStretch * Math.cos(bottom))) + rad(5);
  return { headingRad, halfAngle, rMin, rMax };
}

export class WaterEngine {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly composer: EffectComposer;
  private readonly glow: GlowPass;
  private readonly meter: MeterPass;
  /** Luminance the frame is exposed to: a camera's mid-gray. */
  meterKey = 0.202;
  /** Between the log-average (0) and the mean (1); past 1, glittery scenes
   *  meter darker still, the way a phone exposes for a sunset. */
  meterContrast = 1.5;
  /** How far the meter may pull the exposure from the sky-based guess. */
  meterBounds: [number, number] = [0.3, 6];
  private exposure = NaN;
  private readonly dof: FocusPass;
  private readonly view: CameraPass;
  /** The focus pull in progress. */
  private pull: { from: number; to: number; at: number; seconds: number } | null = null;
  private readonly lens: LensPass;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly scene = new THREE.Scene();
  private readonly passes: Passes;
  private readonly noise: THREE.DataTexture;
  private readonly ocean: Ocean;
  private readonly ripples: Ripples;
  private readonly sky: SkyMap;
  private readonly surface: WaterSurface;
  private readonly precipitation: Precipitation;
  private readonly resizeObserver: ResizeObserver;
  private readonly raycaster = new THREE.Raycaster();
  private readonly waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly headingRad = THREE.MathUtils.degToRad(PIER.heading);
  private readonly pitchDeg = -(LENS.fovDeg / 2 + LENS.topBelowHorizonDeg);

  private target: Smoothed;
  private current: Smoothed;
  private raf = 0;
  private last = 0;
  private elapsed = 0;
  private frameCount = 0;
  private ready = false;
  private readonly travel = new THREE.Vector2();
  private cloudOffset = new THREE.Vector2(3.7, 1.2);

  private lastSunDir = new THREE.Vector3(0, -2, 0);
  private lastMie = -1;
  private meanSky: [number, number, number] = [0, 0, 0];
  /** Sky low in the direction the camera faces: what the water mostly mirrors. */
  private aheadSky: [number, number, number] = [0, 0, 0];
  private skyKey = "";

  private flash = 0;
  private nextFlash = 5;
  private flashPulses: { at: number; strength: number }[] = [];

  private pointer: { id: number; x: number; z: number; t: number } | null = null;

  /** A phone, or a small screen: fewer vertices, and a smaller frame to start. */
  private readonly low: boolean;
  /** Widest frame the mesh is cut for, width over height. */
  private covered = 0;
  private pixelRatio = 0;
  /** The most this screen can use, then the most it has kept up with. */
  private maxPixelRatio: number;
  private frameTimes: number[] = [];
  private disposed = false;

  constructor(
    private readonly container: HTMLElement,
    initial: WaterConditions,
    private readonly options: EngineOptions = {},
  ) {
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    const small = Math.min(window.screen.width, window.screen.height) < 700;
    const low = (this.low = coarse || small);

    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance", alpha: false });
    // Neutral keeps a sunset's oranges orange instead of bleaching them.
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Water has no hard edges to keep crisp, so it doesn't need full retina.
    this.maxPixelRatio = Math.min(window.devicePixelRatio || 1, low ? 2 : 1.5);
    const canvas = this.renderer.domElement;
    canvas.style.display = "block";
    canvas.style.width = "100%";
    canvas.style.height = "100%";
    canvas.style.touchAction = "none";
    container.appendChild(canvas);

    const floatType = this.renderer.extensions.has("EXT_color_buffer_float") ? THREE.FloatType : THREE.HalfFloatType;
    const anisotropy = Math.min(this.renderer.capabilities.getMaxAnisotropy(), 8);

    this.camera = new THREE.PerspectiveCamera(LENS.fovDeg, 1, 0.05, 200);
    this.camera.position.set(0, PIER.eyeHeight, 0);
    this.camera.rotation.order = "YXZ";
    this.aimCamera(0);

    this.passes = new Passes(this.renderer);
    this.noise = noiseTexture();
    // 128² per tile at this framing, split across four overlapping scales.
    const oceanSize = 128;
    this.ocean = new Ocean(this.passes, oceanSize, floatType, anisotropy);
    this.ripples = new Ripples(this.passes, 256, 28, floatType, anisotropy);
    this.sky = new SkyMap(this.passes);
    this.surface = new WaterSurface({
      ...this.meshFor(this.frameAspect()),
      texN: oceanSize,
      cascadeL: CASCADE_SIZES,
      noise: this.noise,
    });
    this.precipitation = new Precipitation();
    this.scene.add(this.surface.mesh, this.precipitation.group);

    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.composer = new EffectComposer(this.renderer, rt);
    this.meter = new MeterPass();
    this.dof = new FocusPass(this.camera);
    this.dof.defocus = options.defocused ? 1 : 0;
    this.view = new CameraPass(this.scene, this.camera, this.meter, this.dof);
    this.composer.addPass(this.view);
    this.glow = new GlowPass();
    this.composer.addPass(this.glow);
    this.composer.addPass(new OutputPass());
    this.lens = new LensPass();
    this.lens.uniforms.uFringe.value = 0.00045;
    this.lens.uniforms.uGrain.value = 0.006;
    this.lens.uniforms.uVignette.value = 0.12;
    this.composer.addPass(this.lens);

    const u = this.surface.material.uniforms;
    u.uSky.value = this.sky.texture;
    u.uSkyMaxLod.value = Math.log2(SkyMap.WIDTH);
    u.uSkyTexel.value = Math.PI / 2 / SkyMap.HEIGHT;
    u.uRipple.value = this.ripples.texture;

    this.target = targetsFrom(initial);
    this.current = { ...this.target };
    this.placeRipples();

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();

    canvas.addEventListener("pointerdown", this.onPointerDown);
    canvas.addEventListener("pointermove", this.onPointerMove);
    canvas.addEventListener("pointerup", this.onPointerUp);
    canvas.addEventListener("pointercancel", this.onPointerUp);
    canvas.addEventListener("webglcontextlost", this.onContextLost);

    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  // ---- Public API ------------------------------------------------------------

  setConditions(c: WaterConditions, instant = false) {
    this.target = targetsFrom(c);
    if (instant) this.current = { ...this.target };
  }

  /** Turns the focus ring: to 0 in focus, 1 far out of it. */
  pullFocus(to: number, seconds: number) {
    if (seconds <= 0) {
      this.pull = null;
      this.dof.defocus = to;
    } else {
      this.pull = { from: this.dof.defocus, to, at: this.elapsed, seconds };
    }
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    const canvas = this.renderer.domElement;
    canvas.removeEventListener("pointerdown", this.onPointerDown);
    canvas.removeEventListener("pointermove", this.onPointerMove);
    canvas.removeEventListener("pointerup", this.onPointerUp);
    canvas.removeEventListener("pointercancel", this.onPointerUp);
    canvas.removeEventListener("webglcontextlost", this.onContextLost);
    this.ocean.dispose();
    this.ripples.dispose();
    this.sky.dispose();
    this.surface.dispose();
    this.precipitation.dispose();
    this.view.dispose();
    this.glow.dispose();
    this.lens.dispose();
    this.passes.dispose();
    this.noise.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    canvas.remove();
  }

  // ---- Frame -----------------------------------------------------------------

  private frame = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.frame);
    // 60 fps is plenty for water; 120 Hz screens would otherwise double the work.
    if (now - this.last < 1000 / 64) return;
    const dt = Math.min(Math.max((now - this.last) / 1000, 0), 0.1);
    this.last = now;
    this.elapsed += dt;
    this.frameCount++;
    this.trackPerformance(dt);
    this.ease(dt);
    const c = this.current;
    this.camera.position.y = PIER.eyeHeight - c.level;
    // Keep the in-focus band in the same place as the tide rises and falls.
    this.dof.focus = LENS.focus * (this.camera.position.y / PIER.eyeHeight);
    if (this.pull) {
      const { from, to, at, seconds } = this.pull;
      const t = smoothstep(0, seconds, this.elapsed - at);
      this.dof.defocus = from + (to - from) * t;
      if (t === 1) this.pull = null;
    }
    this.aimCamera(this.elapsed);

    // Estimate the weaker drift behind the piles from the channel prediction.
    // Use it consistently for surface transport, relative wind and touch rings.
    const flow = new THREE.Vector2(c.east, -c.north).multiplyScalar(0.27);
    // Advect the surface and touch rings together, but use the physical
    // current below to calculate relative wind.
    const drift = flow.clone().multiplyScalar(LENS.waveRate);
    this.travel.addScaledVector(drift, dt);
    const air = new THREE.Vector2(Math.sin(c.windAngle), -Math.cos(c.windAngle));
    const windFrom = THREE.MathUtils.radToDeg(c.windAngle) - 180;
    const fetch = fetchForWind(windFrom);
    // The wind at the surface is relative to the moving water. A cross
    // current turns the ripples but doesn't turn the rain or clouds.
    const against = -flow.dot(air);
    const relative = air.clone().multiplyScalar(c.windSpeed).sub(flow);
    const windSpeed = relative.length();
    const windDir = windSpeed > 0.01 ? relative.normalize() : air;
    const calm = 1 - smoothstep(0.6, 4, windSpeed);
    const exposedFetch = smoothstep(100, 1500, fetch);
    const opposing = THREE.MathUtils.clamp(against, -0.9, 0.9);
    // Strong wind across the harbor adds a short crossing sea. Keep a
    // base of longer incoming waves underneath it so the two directions
    // stay distinct even when the local wind has very little fetch.
    const swellDir = new THREE.Vector2(0.96, -0.28);
    const crosswind = (1 - windDir.dot(swellDir) ** 2) * smoothstep(2.6, 6.6, windSpeed);
    const breeze = 1 - smoothstep(2.4, 4.8, windSpeed);
    const shelter = THREE.MathUtils.lerp(0.32, 1, smoothstep(20, 340, fetch));
    const sea: SeaState = {
      windU: Math.max(0.6, windSpeed),
      fetch,
      windDir,
      windAmp: smoothstep(0.55, 3.6, windSpeed) * shelter * (1 + 0.24 * breeze - 0.48 * crosswind),
      reflect: 0.08 + 0.16 * (1 - exposedFetch) + 0.08 * calm,
      // A low crossing wake remains even in the lee of the pier.
      swellAmp: 0.105 + 0.03 * Math.min(1, flow.length()) + 0.11 * crosswind,
      swellDir,
      // Steeper when the current runs upwind, gentler with a following tide.
      amplitude: 1 + 0.16 * opposing + 0.07 * breeze * exposedFetch,
      rollOff: THREE.MathUtils.lerp(40, 18, calm),
      // Long fetch builds more coherent ridges. Keep the short, sheltered
      // crosswinds irregular so they don't form parallel furrows.
      spreadMin: THREE.MathUtils.lerp(4, 18, exposedFetch * exposedFetch) * (1 - 0.24 * calm),
      ripple: 0.00006 * smoothstep(1.65, 5.4, windSpeed) * (1 + 2.8 * smoothstep(5, 12, windSpeed)),
      // Leave room for compression from boat wakes. Very steep waves
      // otherwise fold back over one another at crossing crests.
      choppiness: 2.54 + 0.16 * exposedFetch + 0.22 * opposing - 0.78 * smoothstep(7, 15, windSpeed) - 0.6 * crosswind,
      foamBias: THREE.MathUtils.lerp(-0.55, 0.31, smoothstep(4, 13, windSpeed)) + 0.08 * opposing,
      foamHalfLife: 0.88,
    };
    // Phase and foam share one clock. Falling rain, expanding touch
    // rings and weather transitions still run in real time.
    const waveTime = this.elapsed * LENS.waveRate;
    const waveStep = dt * LENS.waveRate;
    this.ocean.update(waveTime, waveStep, sea);
    this.ripples.update(dt, drift);

    // ---- Light
    const { sunDir, moonDir, moonFraction } = celestial(new Date(c.timeMs));
    const mieScale = 1 + THREE.MathUtils.clamp(22000 / c.visibility - 1, 0, 14);
    const haze = Math.pow(THREE.MathUtils.clamp(1 - c.visibility / 16000, 0, 1), 1.4);
    const cover = c.cloudCover;
    const overcast = smoothstep(0.7, 1, cover);
    const wet = smoothstep(0, 3, c.rain + c.snow * 2);

    const sunMoved = sunDir.distanceToSquared(this.lastSunDir) > 1e-7 || Math.abs(mieScale - this.lastMie) > 0.01;
    if (sunMoved) {
      this.lastSunDir.copy(sunDir);
      this.lastMie = mieScale;
      this.meanSky = meanSkyRadiance(sunDir, mieScale);
      this.aheadSky = skyRadiance(directionFrom(this.headingRad, THREE.MathUtils.degToRad(12)), sunDir, mieScale);
    }
    const sunT = transmittance(sunDir, 4, mieScale);
    const cloudHeight = THREE.MathUtils.lerp(1900, 650, overcast);
    const sunTHigh = transmittance(sunDir, cloudHeight, mieScale);
    const moonT = transmittance(moonDir, 4, mieScale);

    // Direct light gets through gaps in broken cloud, not through overcast.
    const cloudTransmission = Math.max(1 - smoothstep(0.4, 0.93, cover) - 0.02 * wet, 0);
    // Scale the clear-sky beam by the modeled direct irradiance. Close to
    // sunrise/sunset a 15-minute sample can straddle the horizon.
    const beam = c.directNormal === undefined ? cloudTransmission
      : THREE.MathUtils.clamp(c.directNormal / Math.max(1361 * luminance(sunT), 100), 0, 1);
    const sunThrough = THREE.MathUtils.lerp(cloudTransmission, beam, smoothstep(0.01, 0.12, sunDir.y));
    const sunIrr = sunT.map((t) => SUN_E * t * sunThrough);
    const moonIrr = moonT.map((t) => 1.4e-3 * t * moonFraction * cloudTransmission);

    const night = smoothstep(-2, -14, THREE.MathUtils.radToDeg(Math.asin(sunDir.y)));
    const moonUp = smoothstep(-0.02, 0.1, moonDir.y);
    const meanSky = this.meanSky;
    const clearSkyLum = luminance(meanSky);
    const nightBase = [0.0007, 0.00095, 0.0017].map(
      (v, i) => v * night + [0.00025, 0.00035, 0.0006][i] * moonUp * moonFraction * night * (1 - overcast),
    );
    // Keep the warm glow low in the sky. Low clouds return more of the
    // city's light, but in dense fog even that band loses contrast.
    const glow = night * (0.35 + 0.9 * cover) * (1 - 0.94 * haze * haze);
    const glowColor = [0.013 * glow, 0.0072 * glow, 0.0032 * glow];
    const shoreHaze = 4.5 / c.visibility;
    const ambScale = THREE.MathUtils.lerp(0.9, 0.55, overcast) * (1 - 0.45 * wet) * (1 - 0.3 * c.storm);

    this.updateLightning(dt, c.storm);
    const aloft = Math.max(c.windSpeed * 2.2, 4);
    this.cloudOffset.addScaledVector(air, (-aloft * dt * 0.45) / 1000);

    // ---- Sky map: redrawn only when something it shows has changed.
    const key = [sunDir.x, sunDir.y, sunDir.z, sunThrough, mieScale, cover, haze, wet, c.storm, night]
      .map((v) => v.toFixed(4))
      .join();
    if (key !== this.skyKey || (cover > 0 && this.frameCount % 8 === 0) || this.flash > 0.0005 || this.frameCount === 1) {
      this.skyKey = key;
      const su = this.sky.uniforms;
      su.uSunDir.value.copy(sunDir);
      su.uMieScale.value = mieScale;
      su.uNightColor.value.fromArray(nightBase);
      su.uGlowColor.value.fromArray(glowColor);
      su.uCloudCover.value = cover;
      su.uCloudHeight.value = cloudHeight;
      const cloudSun = SUN_E * 0.16 * (1 - 0.8 * overcast) * (1 - 0.5 * wet);
      su.uCloudSun.value.set(sunTHigh[0] * cloudSun, sunTHigh[1] * cloudSun, sunTHigh[2] * cloudSun);
      // Under cloud the sky's light comes from the cloud deck itself.
      const deck = overcastDeck(sunTHigh, sunDir, meanSky, 0.26 * (1 - 0.5 * wet) * (1 - 0.4 * c.storm));
      su.uCloudAmbient.value.set(
        THREE.MathUtils.lerp(meanSky[0] * ambScale, deck[0], overcast * 0.85),
        THREE.MathUtils.lerp(meanSky[1] * ambScale, deck[1], overcast * 0.85),
        THREE.MathUtils.lerp(meanSky[2] * ambScale, deck[2], overcast * 0.85),
      );
      const under = night * (0.4 + cover);
      su.uCloudUnderglow.value.set(0.0017 * under, 0.0022 * under, 0.0033 * under);
      const hazeLum = THREE.MathUtils.lerp(clearSkyLum * 1.1, luminance(deck) * 0.7, overcast) * (1 - 0.4 * wet);
      su.uHazeColor.value.set(hazeLum * 0.96 + 0.0012 * night, hazeLum + 0.0015 * night, hazeLum * 1.04 + 0.0022 * night);
      su.uHaze.value = Math.max(haze, overcast * 0.35, wet * 0.5);
      su.uCloudOffset.value.copy(this.cloudOffset);
      su.uFlash.value = this.flash;
      su.uShoreAmbient.value.set(meanSky[0] * ambScale, meanSky[1] * ambScale, meanSky[2] * ambScale);
      su.uShoreSun.value.set(sunIrr[0] / Math.PI, sunIrr[1] / Math.PI, sunIrr[2] / Math.PI);
      su.uShoreHaze.value = shoreHaze;
      // Windows come on through dusk; by night the city is the brightest thing out there.
      const lights = 0.68 * smoothstep(3, -8, THREE.MathUtils.radToDeg(Math.asin(sunDir.y)));
      su.uCityLights.value.set(lights, lights, lights);
      this.sky.render(sunMoved || this.frameCount === 1);
    }

    // ---- Water
    const wu = this.surface.material.uniforms;
    wu.uTravel.value.copy(this.travel);
    // Overcast skylight brings out the green-gray backscatter of the river.
    const diffuse = overcast * (1 - night);
    wu.uWaterColor.value.set(0.014, 0.025 + 0.013 * diffuse, 0.024 + 0.006 * diffuse);
    wu.uPinch.value = 3.94 + 0.24 * opposing - 0.57 * exposedFetch - 0.55 * crosswind + 0.24 * breeze;
    const wake = 0.96 + 0.09 * Math.min(1, flow.length());
    wu.uWake.value = wake * (1 - 0.17 * calm - 0.32 * smoothstep(5, 11, windSpeed));
    wu.uFoamAmount.value = smoothstep(4, 9, windSpeed);
    for (let i = 0; i < 4; i++) {
      if (i < 3) wu[`uDisp${i}`].value = this.ocean.displacement(i);
      wu[`uSlope${i}`].value = this.ocean.slopes(i);
    }
    // How tall the long waves run, for bunching the short ones onto their crests.
    const peakOmega = 22 * Math.cbrt((9.81 * 9.81) / (sea.windU * fetch));
    const peakLambda = (2 * Math.PI * 9.81) / (peakOmega * peakOmega);
    const longWind = significantHeight(sea.windU, fetch) * Math.sqrt(sea.windAmp) * smoothstep(1.5, 4, peakLambda);
    const longSwell = significantHeight(7, 4000) * Math.sqrt(sea.swellAmp);
    const hsLong = sea.amplitude * Math.hypot(longWind, longSwell);
    const grown = smoothstep(2.5, 6, windSpeed);
    // Even a light breeze can ruffle the windward side of a swell. In
    // short fetch, gather the small ripples before a wind sea has grown.
    const sheltered = (1 - exposedFetch) * smoothstep(1.3, 3, windSpeed) * (1 - grown);
    wu.uCrestK.value = (0.68 * grown + 0.42 * sheltered) / Math.max(hsLong, 0.04);
    wu.uLean.value = 0.36 * grown;
    wu.uFaceK.value = 2.56 * grown + 1.52 * sheltered;
    wu.uSunDir.value.copy(sunDir);
    wu.uSunIrr.value.fromArray(sunIrr);
    // Whenever the sun reaches the water, its light off the smallest facets
    // arrives as sparkles, each a fixed brightness on screen; the smooth
    // model sets only how many there are.
    const sunOnWater = sunDir.y > 0 && sunThrough > 0.01;
    const exposed = Number.isFinite(this.exposure) ? this.exposure : 1;
    wu.uSparkleLevel.value = sunOnWater ? (SPARKLE.peak * this.meterKey) / (3.54 * exposed) : 0;
    wu.uSparkleVar.value = 0.03 + 0.006 * windSpeed;
    wu.uSparkleWorld.value = SPARKLE.facet;
    const pxAngle = (2 * Math.tan(THREE.MathUtils.degToRad(LENS.fovDeg / 2))) / Math.max(this.renderer.domElement.height, 1);
    wu.uSparkleFrame.value.set(
      Math.sin(this.headingRad),
      -Math.cos(this.headingRad),
      (SPARKLE.cellPx * pxAngle) / LENS.horizontalStretch,
      SPARKLE.cellPx * pxAngle * 1.15,
    );
    wu.uMoonDir.value.copy(moonDir);
    wu.uMoonIrr.value.fromArray(moonIrr);
    // The far waterfront disappears in fog. Light scattered by mist near
    // the pier builds up over a shorter path, then fades in very thick fog.
    // These path lengths (meters) approximate the two pools of light.
    wu.uNight.value = night;
    wu.uHarborIrr.value = 0.0019 * night * Math.exp(-1000 * shoreHaze);
    const scatter = 1 - Math.exp(-670 * shoreHaze);
    wu.uPierIrr.value = 0.00058 * night * scatter * Math.exp(-85 * shoreHaze);
    wu.uBaseVar.value = 0.00002 + 0.00002 * Math.pow(windSpeed, 1.1);
    wu.uWindDir.value.copy(windDir);
    wu.uWindSpeed.value = windSpeed;
    // Integrate the gusts' travel. Multiplying a new wind speed by the full
    // elapsed time would race the rough patches across the view on refresh.
    wu.uGustTravel.value += waveStep * Math.max(windSpeed, 1) * 0.8;
    const gustRatio = (c.gusts - c.windSpeed) / Math.max(c.windSpeed, 0.5);
    // Light air is the patchiest: glassy stretches between cat's paws.
    wu.uGustiness.value = THREE.MathUtils.clamp(Math.max(gustRatio * 0.48, 0.35 - smoothstep(1, 5, windSpeed) * 0.22), 0, 0.55);
    wu.uWaveTime.value = waveTime;
    this.surface.setTime(this.elapsed);
    wu.uRain.value = THREE.MathUtils.clamp(Math.sqrt(c.rain / 12), 0, 1);
    wu.uFogDensity.value = 3.2 / c.visibility;
    wu.uFlash.value = this.flash;
    // Auto white balance, eased off after dark: phones keep the city's glow warm.
    wu.uWhiteBalance.value = 0.57 * (1 - 0.77 * night);
    // Spindrift: foam torn into streaks down the wind in a near gale.
    wu.uStreaks.value = 0.46 * smoothstep(9, 16, windSpeed);
    // Broken cloud throws shadows; overcast is all shadow and none.
    wu.uCloudShadow.value = 0.85 * smoothstep(0.1, 0.45, cover) * (1 - smoothstep(0.75, 0.97, cover)) * (1 - night);
    wu.uCloudDrift.value.copy(this.cloudOffset).multiplyScalar(0.9);
    wu.uRippleOn.value = this.ripples.active ? 1 : 0;
    wu.uRippleRect.value.set(this.ripples.origin.x, this.ripples.origin.y, 1 / this.ripples.L, this.ripples.size);

    // ---- Precipitation
    const lightLum = Math.max(clearSkyLum * ambScale, 0.0005) * 1.6 + this.flash * 0.5;
    this.precipitation.update({
      time: this.elapsed,
      camera: this.camera,
      viewportHeight: this.renderer.domElement.height,
      rate: Math.max(c.rain, c.snow),
      snow: c.snow > c.rain,
      wind: air.multiplyScalar(c.windSpeed),
      light: new THREE.Color(lightLum, lightLum * 1.02, lightLum * 1.06),
    });

    // ---- Exposure: a camera that adapts, but not all the way, so night stays
    // night. Facing a low sun it meters off the bright sky the water mirrors.
    const skyLum = Math.max(clearSkyLum, 0.3 * luminance(this.aheadSky) * (1 - 0.8 * overcast));
    const sceneLum =
      skyLum * THREE.MathUtils.lerp(1, 0.55, overcast) * (1 - 0.35 * wet) + luminance(nightBase) + 0.35 * luminance(glowColor);
    // Capped, so a night harbor stays dark water with bright lights in it.
    const maxExposure = 45;
    const guess = Math.min(0.62 / Math.pow(Math.max(sceneLum, 1e-5), 0.8), maxExposure);
    // The real meter: a phone pointed at the water exposes for the water, so
    // an overcast harbor comes out mid-gray, not a dark mirror of a dim sky.
    const measured = this.meter.value;
    const contrast = Math.max(this.meter.mean / measured, 1);
    const midGray = this.meterKey / Math.pow(contrast, this.meterContrast);
    const wanted = Number.isFinite(measured)
      ? THREE.MathUtils.clamp(midGray / Math.max(measured, 1e-6), guess * this.meterBounds[0], Math.min(guess * this.meterBounds[1], maxExposure))
      : guess;
    this.exposure = this.frameCount === 1 || !Number.isFinite(this.exposure) ? wanted : this.exposure + (wanted - this.exposure) * (1 - Math.exp(-dt / 1.0));
    const exposure = this.exposure;
    this.renderer.toneMappingExposure = exposure;
    this.glow.threshold = 2.2 / exposure;
    this.lens.uniforms.uTime.value = this.elapsed;

    this.composer.render(dt);
    if (!this.ready) {
      this.ready = true;
      this.options.onReady?.();
    }
  };

  private ease(dt: number) {
    const c = this.current;
    const t = this.target;
    const k = (tau: number) => 1 - Math.exp(-dt / tau);
    // Small moves (dragging the time slider) glide; a jump of hours (a new
    // preset) cuts straight there rather than racing the sun across the sky.
    const diff = t.timeMs - c.timeMs;
    c.timeMs = Math.abs(diff) < 1000 || Math.abs(diff) > 90 * 60_000 ? t.timeMs : c.timeMs + diff * k(0.35);
    c.windSpeed += (t.windSpeed - c.windSpeed) * k(1.2);
    const angle = t.windAngle - c.windAngle;
    c.windAngle += Math.atan2(Math.sin(angle), Math.cos(angle)) * k(3);
    c.level += (t.level - c.level) * k(6);
    c.east += (t.east - c.east) * k(3);
    c.north += (t.north - c.north) * k(3);
    c.directNormal = t.directNormal === undefined || c.directNormal === undefined
      ? t.directNormal : c.directNormal + (t.directNormal - c.directNormal) * k(1.5);
    c.gusts += (t.gusts - c.gusts) * k(1.2);
    c.cloudCover += (t.cloudCover - c.cloudCover) * k(0.8);
    c.rain += (t.rain - c.rain) * k(0.8);
    c.snow += (t.snow - c.snow) * k(0.8);
    c.visibility += (t.visibility - c.visibility) * k(0.8);
    c.storm += (t.storm - c.storm) * k(0.8);
  }

  private updateLightning(dt: number, storm: number) {
    if (storm > 0.5) {
      this.nextFlash -= dt;
      if (this.nextFlash <= 0) {
        this.nextFlash = 5 + Math.random() * 12;
        const n = 1 + Math.floor(Math.random() * 3);
        let at = this.elapsed;
        for (let i = 0; i < n; i++) {
          this.flashPulses.push({ at, strength: (0.5 + Math.random()) * (i === 0 ? 1 : 0.7) });
          at += 0.06 + Math.random() * 0.14;
        }
      }
    }
    let f = 0;
    this.flashPulses = this.flashPulses.filter((p) => this.elapsed - p.at < 1);
    for (const p of this.flashPulses) {
      const age = this.elapsed - p.at;
      if (age >= 0) f += p.strength * Math.exp(-age * 14);
    }
    this.flash = f * 0.05;
  }

  // ---- Camera ----------------------------------------------------------------

  /** Points the camera down the pier, with the slow drift of a hand holding a phone. */
  private aimCamera(t: number) {
    const rad = THREE.MathUtils.degToRad;
    const h = LENS.handheld;
    const pitch = (Math.sin(t * 0.37) * 0.6 + Math.sin(t * 0.91 + 1.3) * 0.3 + Math.sin(t * 2.3 + 0.4) * 0.1) * 0.22 * h;
    const yaw = (Math.sin(t * 0.29 + 2.1) * 0.6 + Math.sin(t * 0.77) * 0.3 + Math.sin(t * 1.9 + 1.1) * 0.1) * 0.3 * h;
    const roll = (Math.sin(t * 0.41 + 0.7) * 0.5 + Math.sin(t * 1.3) * 0.2) * 0.15 * h;
    this.camera.rotation.set(rad(this.pitchDeg + pitch), -this.headingRad + rad(yaw), rad(roll));
    this.camera.updateMatrixWorld();
  }

  private frameAspect() {
    return Math.max(this.container.clientWidth, 1) / Math.max(this.container.clientHeight, 1);
  }

  /** The mesh for a frame this wide, with a little over for a window being dragged. */
  private meshFor(aspect: number) {
    this.covered = Math.max(aspect * 1.1, 1);
    return {
      extent: visibleExtent(this.headingRad, this.pitchDeg, this.covered),
      segments: Math.round((this.low ? 95 : 150) * this.covered),
      rings: this.low ? 260 : 400,
    };
  }

  private resize() {
    const w = Math.max(this.container.clientWidth, 1);
    const h = Math.max(this.container.clientHeight, 1);
    if (w / h > this.covered) {
      const { extent, segments, rings } = this.meshFor(w / h);
      this.surface.cover(extent, segments, rings);
    }
    this.camera.aspect = w / h / LENS.horizontalStretch;
    this.camera.updateProjectionMatrix();
    // Start from a frame most machines can draw in time, whatever the size
    // of the window; trackPerformance takes it from there.
    if (!this.pixelRatio) {
      // On a very large screen a sharper frame costs far more than it shows.
      this.maxPixelRatio = Math.min(this.maxPixelRatio, Math.sqrt(5.5e6 / (w * h)));
      this.pixelRatio = Math.min(this.maxPixelRatio, Math.sqrt((this.low ? 0.9e6 : 2.6e6) / (w * h)));
    }
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(w, h);
  }

  /** Finds the sharpest frame this machine keeps up with, and stays there. */
  private trackPerformance(dt: number) {
    // The first frames compile shaders, and say nothing about the rest.
    if (this.frameCount < 6) return;
    this.frameTimes.push(dt);
    // Quick to judge while the water is still out of focus, when a change of
    // sharpness can't be seen; in no hurry after that.
    if (this.frameTimes.length < (this.elapsed < 3 ? 16 : 90)) return;
    // Leave out the slowest tenth: something else on the page, not the water.
    const kept = this.frameTimes.sort((a, b) => a - b).slice(0, Math.ceil(this.frameTimes.length * 0.9));
    const typical = kept.reduce((a, b) => a + b, 0) / kept.length;
    this.frameTimes = [];
    const floor = Math.min(this.maxPixelRatio, 0.6);
    if (typical > 1 / 50 && this.pixelRatio > floor) {
      this.pixelRatio = Math.max(floor, this.pixelRatio * THREE.MathUtils.clamp(Math.sqrt(1 / 60 / typical), 0.6, 0.9));
      // Not to be tried again, or it would keep going back and forth.
      this.maxPixelRatio = this.pixelRatio;
      this.resize();
    } else if (typical < 1 / 57 && this.pixelRatio < this.maxPixelRatio) {
      this.pixelRatio = Math.min(this.maxPixelRatio, this.pixelRatio * 1.15);
      this.resize();
    }
  }

  // ---- Interaction -----------------------------------------------------------

  private placeRipples() {
    const forward = new THREE.Vector3(Math.sin(this.headingRad), 0, -Math.cos(this.headingRad));
    const center = forward.multiplyScalar(this.ripples.L * 0.42);
    this.ripples.placeAt(center.x, center.z);
  }

  private hit(e: PointerEvent): THREE.Vector3 | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const p = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.waterPlane, p);
  }

  /** Store the impact relative to the current so the rings drift with the waves. */
  private drop(p: THREE.Vector3) {
    if (!this.ripples.contains(p.x, p.z, 1) && !this.ripples.active) {
      this.ripples.placeAt(p.x, p.z);
    }
    const scale = THREE.MathUtils.clamp(Math.sqrt(p.distanceTo(this.camera.position) / 12), 0.92, 1.85);
    this.surface.tap(p.x - this.travel.x, p.z - this.travel.y, this.elapsed, scale);
  }

  private onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    const p = this.hit(e);
    if (!p) return;
    this.renderer.domElement.setPointerCapture(e.pointerId);
    this.drop(p);
    this.pointer = { id: e.pointerId, x: p.x, z: p.z, t: this.elapsed };
    this.options.onInteract?.();
  };

  private onPointerMove = (e: PointerEvent) => {
    if (!this.pointer || e.pointerId !== this.pointer.id) return;
    const p = this.hit(e);
    if (!p) return;
    const dx = p.x - this.pointer.x;
    const dz = p.z - this.pointer.z;
    const d = Math.hypot(dx, dz);
    const step = 0.22;
    if (d < step) return;
    const dt = Math.max(this.elapsed - this.pointer.t, 1 / 120);
    const speed = Math.min(d / dt, 10);
    const n = Math.min(Math.floor(d / step), 10);
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      this.ripples.add({
        x: this.pointer.x + dx * t,
        z: this.pointer.z + dz * t,
        amplitude: -0.012 - 0.0035 * speed,
        radius: 0.115,
      });
    }
    this.pointer = { id: e.pointerId, x: p.x, z: p.z, t: this.elapsed };
  };

  private onPointerUp = (e: PointerEvent) => {
    if (this.pointer && e.pointerId === this.pointer.id) this.pointer = null;
  };

  private onContextLost = (e: Event) => {
    e.preventDefault();
    cancelAnimationFrame(this.raf);
  };
}
