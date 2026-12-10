/**
 * Realistic shoppers and cashiers: Mixamo characters (three.js sample models) that
 * replace the built-in blocky people once loaded.
 *
 * The engine keeps moving each person's group along its path exactly as before; this
 * module only swaps what is drawn inside the group and plays Walk / Idle animations,
 * cross-fading on the `walking` flag the engine sets each frame.
 *
 * Both models are standard Mixamo rigs with identical bone names, so the Soldier's
 * Walk and Idle clips also drive Michelle. Only joint rotations are applied to her
 * (her bones keep their own lengths and proportions).
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";

export interface PersonHost {
  /** The group the engine moves and turns (+Z is forward). */
  g: THREE.Group;
  female: boolean;
  /** Set by the engine every frame. */
  walking: boolean;
}

interface Actor {
  host: PersonHost;
  mixer: THREE.AnimationMixer;
  walk: THREE.AnimationAction;
  idle: THREE.AnimationAction;
  state: "walk" | "idle";
}

const HEIGHT = { male: 1.78, female: 1.66 };
/** Engine walking speed is 0.95 m/s; the Soldier's walk cycle covers about that at 1.0x. */
const WALK_RATE = 1.0;

const USE_TPOSE_CLIP = false;

/** Yaw (radians) of the direction a rig's hips face, measured from +Z. */
function facing(g: { scene: THREE.Object3D }) {
  const h = g.scene.getObjectByName("mixamorigHips") ?? g.scene.getObjectByName("mixamorig:Hips");
  if (!h) return 0;
  g.scene.updateMatrixWorld(true);
  const f = new THREE.Vector3(0, 0, 1).applyQuaternion(h.getWorldQuaternion(new THREE.Quaternion()));
  return Math.atan2(f.x, f.z);
}

type Gltf = { scene: THREE.Object3D; animations: THREE.AnimationClip[] };

/**
 * World-space retarget between two rigs with the same bone names: for every key, each
 * source joint's world rotation relative to its T-pose is applied to the target joint's
 * T-pose world rotation, then converted back to a local rotation. Works even when the
 * rigs' joint axes / rest poses differ (as Mixamo exports often do).
 */
function retargetWorld(clip: THREE.AnimationClip, src: Gltf, dst: Gltf) {
  const tposeLocals = (g: Gltf) => {
    const m = new Map<string, THREE.Quaternion>();
    g.scene.traverse((o) => m.set(o.name, o.quaternion.clone()));
    if (USE_TPOSE_CLIP) {
      const tp = g.animations.find((c) => c.name === "TPose");
      for (const t of tp?.tracks ?? []) if (t.name.endsWith(".quaternion")) m.set(t.name.slice(0, -11), new THREE.Quaternion().fromArray(t.values, 0));
    }
    return m;
  };
  const hips = (g: Gltf) => g.scene.getObjectByName("mixamorigHips") ?? g.scene.getObjectByName("mixamorig:Hips");
  const sH = hips(src);
  const dH = hips(dst);
  if (!sH || !dH) return clip;
  src.scene.updateMatrixWorld(true);
  dst.scene.updateMatrixWorld(true);
  const dBase = dH.parent!.getWorldQuaternion(new THREE.Quaternion());
  // The rigs may face opposite ways (Soldier -Z, Michelle +Z): turn the source frame
  // about Y so both face the same way before comparing world rotations.
  const sBase = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), facing(dst) - facing(src)).multiply(sH.parent!.getWorldQuaternion(new THREE.Quaternion()));
  const sT = tposeLocals(src);
  const dT = tposeLocals(dst);

  // Bones of the target in parent-before-child order, with the matching source names.
  const order: { name: string; parent: string | null }[] = [];
  dH.traverse((o) => order.push({ name: o.name, parent: o === dH ? null : o.parent!.name }));

  // T-pose world rotations of both rigs.
  const worldT = (T: Map<string, THREE.Quaternion>, base: THREE.Quaternion) => {
    const w = new Map<string, THREE.Quaternion>();
    for (const b of order) {
      const parent = b.parent ? w.get(b.parent)! : base;
      w.set(b.name, parent.clone().multiply(T.get(b.name) ?? new THREE.Quaternion()));
    }
    return w;
  };
  const sWT = worldT(sT, sBase);
  const dWT = worldT(dT, dBase);

  const srcTracks = new Map<string, THREE.KeyframeTrack>();
  for (const t of clip.tracks) if (t.name.endsWith(".quaternion")) srcTracks.set(t.name.slice(0, -11), t);
  const times = (srcTracks.get("mixamorigHips") ?? srcTracks.get("mixamorig:Hips"))?.times ?? clip.tracks[0].times;
  const interps = new Map<string, THREE.Interpolant>();
  srcTracks.forEach((t, n) => interps.set(n, (t as THREE.QuaternionKeyframeTrack).InterpolantFactoryMethodLinear(new Float32Array(4))));

  const out = new Map<string, number[]>();
  order.forEach((b) => out.set(b.name, []));
  const sW = new Map<string, THREE.Quaternion>();
  const dW = new Map<string, THREE.Quaternion>();
  const q = new THREE.Quaternion();
  for (const t of times) {
    for (const b of order) {
      const it = interps.get(b.name);
      const local = it ? q.fromArray(it.evaluate(t) as unknown as number[]) : (sT.get(b.name) ?? q.identity());
      const sw = (b.parent ? sW.get(b.parent)! : sBase).clone().multiply(local);
      sW.set(b.name, sw);
      // delta from T-pose in world space, applied to the target's T-pose
      const delta = sw.clone().multiply(sWT.get(b.name)!.clone().invert());
      const dw = delta.multiply(dWT.get(b.name)!);
      dW.set(b.name, dw);
      const dl = (b.parent ? dW.get(b.parent)! : dBase).clone().invert().multiply(dw).normalize();
      out.get(b.name)!.push(dl.x, dl.y, dl.z, dl.w);
    }
  }
  const tracks = order.filter((b) => srcTracks.has(b.name)).map((b) => new THREE.QuaternionKeyframeTrack(`${b.name}.quaternion`, Array.from(times), out.get(b.name)!));
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

export class RealPeople {
  private actors: Actor[] = [];
  private disposed = false;
  private hidden: THREE.Object3D[] = [];

  constructor(hosts: PersonHost[], basePath: string) {
    const loader = new GLTFLoader();
    Promise.all([loader.loadAsync(`${basePath}soldier.glb`), loader.loadAsync(`${basePath}michelle.glb`)])
      .then(([soldier, michelle]) => {
        if (this.disposed) return;
        const walk = soldier.animations.find((a) => a.name === "Walk");
        const idle = soldier.animations.find((a) => a.name === "Idle");
        if (!walk || !idle) return;
        const female = (c: THREE.AnimationClip) => retargetWorld(c, soldier, michelle);
        const clips = {
          male: { walk, idle },
          female: { walk: female(walk), idle: female(idle) },
        };
        const scaleFor = (scene: THREE.Object3D, h: number) => {
          scene.updateMatrixWorld(true);
          const size = new THREE.Box3().setFromObject(scene).getSize(new THREE.Vector3());
          return h / Math.max(0.01, size.y);
        };
        const src = {
          male: { scene: soldier.scene, scale: scaleFor(soldier.scene, HEIGHT.male), facing: facing(soldier) },
          female: { scene: michelle.scene, scale: scaleFor(michelle.scene, HEIGHT.female), facing: facing(michelle) },
        };

        hosts.forEach((host, i) => {
          const kind = host.female ? "female" : "male";
          const model = cloneSkinned(src[kind].scene);
          model.scale.multiplyScalar(src[kind].scale);
          // The engine treats +Z as forward.
          model.rotation.y -= src[kind].facing;
          model.traverse((o) => {
            const m = o as THREE.Mesh;
            if (m.isMesh) {
              m.castShadow = true;
              m.frustumCulled = false; // animated vertices leave the bind-pose bounds
            }
          });
          // Hide the built-in figure, keep the group (the engine moves it).
          for (const c of host.g.children) {
            c.visible = false;
            this.hidden.push(c);
          }
          host.g.add(model);

          const mixer = new THREE.AnimationMixer(model);
          const w = mixer.clipAction(clips[kind].walk);
          const id = mixer.clipAction(clips[kind].idle);
          w.timeScale = WALK_RATE;
          w.play();
          id.play();
          // Start each person at a different point in the cycle.
          w.time = (i * 0.37) % clips[kind].walk.duration;
          id.time = (i * 0.91) % clips[kind].idle.duration;
          const state = host.walking ? "walk" : "idle";
          w.setEffectiveWeight(state === "walk" ? 1 : 0);
          id.setEffectiveWeight(state === "idle" ? 1 : 0);
          this.actors.push({ host, mixer, walk: w, idle: id, state });
        });
      })
      .catch((e) => {
        // keep the built-in people if the models can't load
        console.warn("[VR Market] character models unavailable:", e);
      });
  }

  update(dt: number) {
    for (const a of this.actors) {
      const want = a.host.walking ? "walk" : "idle";
      if (want !== a.state) {
        const from = want === "walk" ? a.idle : a.walk;
        const to = want === "walk" ? a.walk : a.idle;
        to.enabled = true;
        to.setEffectiveWeight(1);
        from.crossFadeTo(to, 0.35, false);
        a.state = want;
      }
      a.mixer.update(dt);
    }
  }

  dispose() {
    this.disposed = true;
    for (const a of this.actors) {
      a.mixer.stopAllAction();
      a.mixer.uncacheRoot(a.mixer.getRoot());
    }
    this.hidden.forEach((c) => (c.visible = true));
    this.actors = [];
  }
}
