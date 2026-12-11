/**
 * Realistic rendering:
 *   - image-based lighting: soft room reflections (scene.environment)
 *   - ambient occlusion (N8AO), soft bloom, Khronos PBR Neutral tone mapping,
 *     a small contrast lift, SMAA and a light vignette
 * The composer is bypassed inside a headset (WebXR renders each eye directly and
 * Quest / Pico need the frame budget).
 */
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  BloomEffect,
  BrightnessContrastEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  SMAAEffect,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from "postprocessing";
import { N8AOPostPass } from "n8ao";

/** Room reflections for every PBR material. Returns a cleanup function. */
export function addEnvironment(gl: THREE.WebGLRenderer, scene: THREE.Scene) {
  const pmrem = new THREE.PMREMGenerator(gl);
  const room = new RoomEnvironment();
  const env = pmrem.fromScene(room, 0.04).texture;
  scene.environment = env;
  scene.environmentIntensity = 0.12; // subtle: stronger washes out the shadows
  room.dispose();
  pmrem.dispose();
  return () => {
    if (scene.environment === env) scene.environment = null;
    env.dispose();
  };
}

export class PostFX {
  private composer: EffectComposer;
  private ao: N8AOPostPass;

  constructor(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, w: number, h: number) {
    const coarse = matchMedia("(pointer:coarse)").matches;
    this.composer = new EffectComposer(gl, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
    this.composer.addPass(new RenderPass(scene, camera));
    this.ao = new N8AOPostPass(scene, camera, w, h);
    this.ao.configuration.aoRadius = 0.8;
    this.ao.configuration.distanceFalloff = 0.8;
    this.ao.configuration.intensity = 3;
    this.ao.configuration.halfRes = true;
    this.ao.setQualityMode(coarse ? "Performance" : "Medium");
    this.composer.addPass(this.ao);
    this.composer.addPass(
      new EffectPass(
        camera,
        new BloomEffect({ luminanceThreshold: 0.95, luminanceSmoothing: 0.15, intensity: 0.22, mipmapBlur: true }),
        // Khronos PBR Neutral keeps packaging colours true (ACES here greys them out).
        new ToneMappingEffect({ mode: ToneMappingMode.NEUTRAL }),
        new BrightnessContrastEffect({ brightness: -0.035, contrast: 0.12 }),
      ),
    );
    this.composer.addPass(new EffectPass(camera, new SMAAEffect(), new VignetteEffect({ offset: 0.32, darkness: 0.32 })));
    this.composer.setSize(w, h);
  }

  setSize(w: number, h: number) {
    this.composer.setSize(w, h);
  }

  render(dt: number) {
    this.composer.render(dt);
  }

  /** Quality steps used by the frame-rate governor (see quality.ts). */
  setLevel(level: number) {
    if (level >= 1) this.ao.setQualityMode("Performance");
    this.ao.enabled = level < 2;
  }

  dispose() {
    this.composer.dispose();
  }
}
