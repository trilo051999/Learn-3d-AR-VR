/**
 * /three: VR Market on plain Three.js.
 *
 * This component only owns a <div>. Inside it, everything is imperative Three.js:
 * WebGLRenderer, Scene, PerspectiveCamera, resize handling and
 * renderer.setAnimationLoop (which also drives the WebXR frame loop on Quest / Pico).
 */
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { MarketEngine } from "../market/engine";
import { MarketShell, attachEngine, detachEngine, makeUi } from "../market/hud";

function ThreeStage() {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = host.current;
    if (!el) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(70, el.clientWidth / Math.max(1, el.clientHeight), 0.05, 200);
    camera.position.set(0, 1.6, 0.3);

    const engine = new MarketEngine({ scene, camera, gl: renderer, ui: makeUi() });
    attachEngine(engine);

    const resize = () => {
      if (renderer.xr.isPresenting) return; // the XR session controls size while in the headset
      const w = el.clientWidth;
      const h = Math.max(1, el.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    const timer = new THREE.Timer();
    timer.connect(document);
    renderer.setAnimationLoop((t) => {
      timer.update(t);
      engine.loop(Math.min(timer.getDelta(), 0.1), timer.getElapsed());
      renderer.render(scene, camera);
    });

    return () => {
      renderer.setAnimationLoop(null);
      ro.disconnect();
      timer.dispose();
      detachEngine(engine);
      engine.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, []);

  return <div ref={host} style={{ position: "absolute", inset: 0 }} />;
}

export default function ThreeMarket() {
  return (
    <MarketShell mode="three">
      <ThreeStage />
    </MarketShell>
  );
}
