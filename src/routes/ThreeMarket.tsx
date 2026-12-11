/**
 * /three: VR Market on plain Three.js.
 *
 * This component only owns a <div>. Inside it, everything is imperative Three.js:
 * WebGLRenderer, Scene, PerspectiveCamera, resize handling and
 * renderer.setAnimationLoop (which also drives the WebXR frame loop on Quest / Pico).
 *
 * Engine features on: arms and hand grab, Mixamo shoppers, the VR extras (seated
 * mode, finger presses, hand-pushed cart, physics, bump dialogue); realistic
 * rendering in src/market/postfx.ts.
 */
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { MarketEngine } from "../market/engine";
import { MarketShell, attachEngine, detachEngine, makeUi } from "../market/hud";
import { PostFX, addEnvironment } from "../market/postfx";
import { FrameGovernor } from "../market/quality";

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

    const engine = new MarketEngine({
      scene,
      camera,
      gl: renderer,
      ui: makeUi(),
      handGrab: true,
      vrPlus: true,
      realPeople: `${import.meta.env.BASE_URL}models/people/`,
    });
    attachEngine(engine);
    const removeEnvironment = addEnvironment(renderer, scene);
    const fx = new PostFX(renderer, scene, camera, el.clientWidth, Math.max(1, el.clientHeight));

    // Hold 60 fps on screens: step quality down if frames run long (quality.ts).
    let usePost = true;
    const dprCap = [2, 1.5, 1.25, 1];
    const governor = new FrameGovernor((level) => {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, dprCap[level]));
      fx.setLevel(level);
      usePost = level < 3;
      resize();
    });
    // ?fps shows a small frame-rate readout (handy on a headset or a slow laptop).
    const fpsBox = new URLSearchParams(location.search).has("fps") ? document.createElement("div") : null;
    if (fpsBox) {
      Object.assign(fpsBox.style, { position: "fixed", left: "8px", bottom: "8px", zIndex: "40", font: "700 12px ui-monospace, monospace", color: "#fff", background: "rgba(0,0,0,.6)", padding: "3px 7px", borderRadius: "6px", pointerEvents: "none" });
      document.body.appendChild(fpsBox);
    }
    let fpsT = 0;

    const resize = () => {
      if (renderer.xr.isPresenting) return; // the XR session controls size while in the headset
      const w = el.clientWidth;
      const h = Math.max(1, el.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      fx.setSize(w, h);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(el);

    const timer = new THREE.Timer();
    timer.connect(document);
    renderer.setAnimationLoop((t) => {
      timer.update(t);
      const dt = Math.min(timer.getDelta(), 0.1);
      engine.loop(dt, timer.getElapsed());
      // Effects on screens; straight to the eyes in a headset.
      if (renderer.xr.isPresenting) renderer.render(scene, camera);
      else {
        governor.update(timer.getDelta());
        if (usePost) fx.render(dt);
        else renderer.render(scene, camera);
      }
      if (fpsBox && (fpsT += dt) > 0.5) {
        fpsT = 0;
        const s = (window as unknown as { __market?: { stats?: () => { xr: { fps: number } | null } } }).__market?.stats?.();
        fpsBox.textContent = renderer.xr.isPresenting ? `VR ${s?.xr?.fps ?? "–"} fps` : `${governor.fps} fps · quality ${governor.level}`;
      }
    });

    return () => {
      renderer.setAnimationLoop(null);
      ro.disconnect();
      timer.dispose();
      detachEngine(engine);
      engine.dispose();
      fx.dispose();
      fpsBox?.remove();
      removeEnvironment();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, []);

  return <div ref={host} style={{ position: "absolute", inset: 0 }} />;
}

export default function ThreeMarket() {
  return (
    <MarketShell>
      <ThreeStage />
    </MarketShell>
  );
}
