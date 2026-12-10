/**
 * /r3f: VR Market on React Three Fiber.
 *
 * <Canvas> owns the renderer, camera and frame loop (including the WebXR loop);
 * the shared engine builds the store into R3F's scene and advances in useFrame.
 */
import { useEffect, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import type * as THREE from "three";
import { MarketEngine } from "../market/engine";
import { MarketShell, attachEngine, detachEngine, makeUi } from "../market/hud";

function EngineHost() {
  const { scene, camera, gl } = useThree();
  const engine = useRef<MarketEngine | null>(null);
  useEffect(() => {
    const e = new MarketEngine({ scene, camera: camera as THREE.PerspectiveCamera, gl, ui: makeUi() });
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

export default function R3FMarket() {
  return (
    <MarketShell mode="r3f">
      <Canvas dpr={[1, 2]} shadows gl={{ antialias: true, alpha: true }} camera={{ fov: 70, near: 0.05, far: 200, position: [0, 1.6, 0.3] }}>
        <EngineHost />
      </Canvas>
    </MarketShell>
  );
}
