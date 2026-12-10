/**
 * /r3f: VR Market on React Three Fiber.
 *
 * <Canvas> owns the renderer, camera and frame loop (including the WebXR loop);
 * the shared engine builds the store into R3F's scene and advances in useFrame.
 *
 * This route adds a realism layer on top of the shared store:
 *   - jointed hands that reach for, grip and place each product in the cart
 *   - image-based lighting (soft room reflections on chrome, glass, bottles)
 *   - post-processing on flat screens: ambient occlusion, soft bloom, SMAA
 * Post-processing is switched off inside the headset (WebXR renders each eye
 * directly and Quest / Pico need the frame budget).
 */
import { useEffect, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, BrightnessContrast, EffectComposer, N8AO, SMAA, ToneMapping, Vignette } from "@react-three/postprocessing";
import { ToneMappingMode } from "postprocessing";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { MarketEngine } from "../market/engine";
import { MarketShell, attachEngine, detachEngine, makeUi, useHud } from "../market/hud";

function EngineHost() {
  const { scene, camera, gl } = useThree();
  const engine = useRef<MarketEngine | null>(null);
  useEffect(() => {
    const e = new MarketEngine({ scene, camera: camera as THREE.PerspectiveCamera, gl, ui: makeUi(), handGrab: true, vrPlus: true, realPeople: `${import.meta.env.BASE_URL}models/people/` });
    engine.current = e;
    attachEngine(e);
    return () => {
      detachEngine(e);
      e.dispose();
      if (engine.current === e) engine.current = null;
    };
  }, [scene, camera, gl]);
  useFrame((state, dt) => engine.current?.loop(Math.min(dt, 0.1), state.clock.elapsedTime));
  return null;
}

/** Soft studio-style reflections for every PBR material in the store. */
function EnvironmentLight() {
  const { gl, scene } = useThree();
  useEffect(() => {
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
  }, [gl, scene]);
  return null;
}

const coarse = typeof matchMedia !== "undefined" && matchMedia("(pointer:coarse)").matches;

function PostFX() {
  const inXR = useHud((s) => s.xr);
  if (inXR) return null;
  return (
    <EffectComposer multisampling={0}>
      <N8AO aoRadius={0.8} distanceFalloff={0.8} intensity={3} halfRes quality={coarse ? "performance" : "medium"} />
      <Bloom luminanceThreshold={0.95} luminanceSmoothing={0.15} intensity={0.22} mipmapBlur />
      {/* Khronos PBR Neutral keeps packaging colours true (ACES here greys them out). */}
      <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      <BrightnessContrast brightness={-0.035} contrast={0.12} />
      <SMAA />
      <Vignette offset={0.32} darkness={0.32} />
    </EffectComposer>
  );
}

export default function R3FMarket() {
  return (
    <MarketShell mode="r3f">
      <Canvas dpr={[1, 2]} shadows gl={{ antialias: true, alpha: true }} camera={{ fov: 70, near: 0.05, far: 200, position: [0, 1.6, 0.3] }}>
        <EngineHost />
        <EnvironmentLight />
        <PostFX />
      </Canvas>
    </MarketShell>
  );
}
