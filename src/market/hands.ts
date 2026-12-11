/**
 * First-person shopper: two arms attached at the shoulders, with realistic hands, and
 * the "grab a product and put it in the cart" animation.
 *
 * Both hands rest on the cart handle. When a product is picked, the right hand:
 *   reach   lets go of the handle and goes for the product (the body steps out beside
 *           the cart and leans or crouches as needed, see `lean`); the hand can never
 *           be further from the shoulder than a real arm reaches
 *   grip    wraps the fingers and thumb around it
 *   carry   lifts it over the cart's rim and down into its slot while the body steps
 *           back, then opens the hand (the product settles upright)
 *   return  goes back to the handle and re-grips it
 * The animation writes a goal pose; the visible hand follows it through a critically
 * damped spring, and the body's step is planned once per grab, so motion stays smooth.
 *
 * Hands use the WebXR generic hand model (self-hosted, MIT licence) with each finger
 * joint posed in code; a built-in procedural hand is shown until it has loaded.
 * Arms are solved with two-bone IK (shoulder -> elbow -> wrist) every frame.
 *
 * Everything is computed in cart space every frame, so the cart can keep moving
 * while the hand works. Picks made while the hand is busy are queued.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** Quintic smootherstep: zero velocity and acceleration at both ends. */
const smooth = (t: number) => {
  t = clamp01(t);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
const easeOut = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Critically damped spring toward a target (the "SmoothDamp" formulation): reaches
 * it without overshoot, never jumps, and is stable at any frame time.
 * `smoothTime` ~ how long it takes to catch up.
 */
function dampV(cur: THREE.Vector3, target: THREE.Vector3, vel: THREE.Vector3, smoothTime: number, dt: number) {
  const omega = 2 / smoothTime;
  const x = omega * dt;
  const e = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = cur.clone().sub(target);
  const temp = vel.clone().addScaledVector(change, omega).multiplyScalar(dt);
  vel.sub(temp.clone().multiplyScalar(omega)).multiplyScalar(e);
  cur.copy(target).add(change.add(temp).multiplyScalar(e));
}

function bezier(out: THREE.Vector3, p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, p3: THREE.Vector3, t: number) {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return out.set(
    a * p0.x + b * p1.x + c * p2.x + d * p3.x,
    a * p0.y + b * p1.y + c * p2.y + d * p3.y,
    a * p0.z + b * p1.z + c * p2.z + d * p3.z,
  );
}

// ---------------------------------------------------------------------------
// Built-in hand (stand-in)
// ---------------------------------------------------------------------------
interface Finger {
  joints: THREE.Group[];
  /** Curl per joint at full grip (radians, before the side sign). */
  bend: number[];
  spread: number;
  base: THREE.Group;
}

const FINGERS = [
  // x at the knuckle, phalanx lengths, radius, spread when open
  { x: -0.029, len: [0.042, 0.026, 0.021], r: 0.0092, spread: 0.1 },
  { x: -0.0095, len: [0.047, 0.029, 0.022], r: 0.0095, spread: 0.02 },
  { x: 0.0095, len: [0.044, 0.027, 0.021], r: 0.009, spread: -0.06 },
  { x: 0.028, len: [0.034, 0.021, 0.019], r: 0.008, spread: -0.14 },
];

/** Built-in stand-in hand, shown until the hand model has loaded. */
class ProceduralHand implements HandVisual {
  readonly object = new THREE.Group();
  private geos: THREE.BufferGeometry[] = [];
  private fingers: Finger[] = [];
  private thumb: { base: THREE.Group; joints: THREE.Group[] };
  private side: 1 | -1;

  constructor(side: 1 | -1, skin: THREE.Material, nail: THREE.Material) {
    const geos = this.geos;
    this.side = side;
    const s = side;
    const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      parent.add(m);
      geos.push(geo);
      return m;
    };
    const capsule = (r: number, len: number) => {
      const g = new THREE.CapsuleGeometry(r, Math.max(0.001, len - r * 1.2), 4, 10);
      g.rotateX(-Math.PI / 2); // along -Z
      g.translate(0, 0, -len / 2);
      return g;
    };

    // Palm: a soft, slightly tapered block.
    const palm = add(this.object, new RoundedBoxGeometry(0.084, 0.03, 0.098, 3, 0.013), skin, 0.002 * s, 0, 0.004);
    palm.scale.set(1, 1, 1);
    // Heel of the hand and the thumb pad.
    const pad = add(this.object, new THREE.SphereGeometry(0.024, 14, 10), skin, -0.024 * s, -0.008, 0.03);
    pad.scale.set(1, 0.7, 1.35);
    // Knuckle ridge.
    const ridge = add(this.object, new THREE.CapsuleGeometry(0.012, 0.06, 4, 10), skin, 0, 0.003, -0.041);
    ridge.rotation.z = Math.PI / 2;

    for (const f of FINGERS) {
      const base = new THREE.Group();
      base.position.set(f.x * s, 0, -0.043);
      this.object.add(base);
      const joints: THREE.Group[] = [];
      let parent: THREE.Object3D = base;
      let r = f.r;
      f.len.forEach((len, i) => {
        const j = new THREE.Group();
        if (i > 0) j.position.z = -f.len[i - 1];
        parent.add(j);
        add(j, capsule(r, len), skin);
        if (i === f.len.length - 1) {
          const n = add(j, new THREE.SphereGeometry(r * 0.78, 10, 6), nail, 0, r * 0.55, -len * 0.62);
          n.scale.set(1, 0.32, 1.4);
        }
        joints.push(j);
        parent = j;
        r *= 0.9;
      });
      this.fingers.push({ joints, bend: [1.35, 1.6, 1.0], spread: f.spread * s, base });
    }

    // Thumb: metacarpal + two phalanges, set at the side of the palm, pointing forward-in.
    const tb = new THREE.Group();
    tb.position.set(-0.036 * s, -0.008, 0.018);
    this.object.add(tb);
    const tj: THREE.Group[] = [];
    let tp: THREE.Object3D = tb;
    [0.034, 0.03, 0.024].forEach((len, i, arr) => {
      const j = new THREE.Group();
      if (i > 0) j.position.z = -arr[i - 1];
      tp.add(j);
      const r = [0.0125, 0.0108, 0.0098][i];
      add(j, capsule(r, len), skin);
      if (i === 2) {
        const n = add(j, new THREE.SphereGeometry(r * 0.8, 10, 6), nail, 0, r * 0.5, -len * 0.6);
        n.scale.set(1, 0.32, 1.35);
      }
      tj.push(j);
      tp = j;
    });
    this.thumb = { base: tb, joints: tj };

    // Wrist, blending into the sleeve cuff of the arm.
    const wrist = add(this.object, new THREE.CapsuleGeometry(0.025, 0.05, 6, 14), skin, 0, -0.002, 0.075);
    wrist.rotation.x = Math.PI / 2;
    wrist.scale.set(1.3, 1, 1);

    this.setCurl(0.75);
  }

  /** Pose the fingers: 0 open, 1 fist. `thumbIn` brings the thumb across to oppose. */
  setCurl(c: number, thumbIn = c) {
    const s = this.side;
    for (const f of this.fingers) {
      f.base.rotation.y = f.spread * (1 - c) * 1.2;
      f.joints.forEach((j, i) => (j.rotation.x = -f.bend[i] * c * (i === 0 ? 0.85 : 1)));
    }
    const t = this.thumb;
    // Open: thumb out to the side. Closed: swung under the palm, tip curled in.
    t.base.rotation.set(-0.25 - 0.55 * thumbIn, (0.95 - 0.55 * thumbIn) * s, (-0.35 - 0.45 * thumbIn) * s, "YXZ");
    t.joints[1].rotation.x = -0.15 - 0.45 * thumbIn;
    t.joints[2].rotation.x = -0.1 - 0.6 * thumbIn;
  }

  dispose() {
    this.geos.forEach((g) => g.dispose());
  }
}

/** Anything that can be shown as a hand in a HandSlot. */
interface HandVisual {
  readonly object: THREE.Object3D;
  /** 0 = open flat hand, 1 = fist. `thumbIn` swings the thumb across to oppose. */
  setCurl(c: number, thumbIn: number): void;
  dispose(): void;
}

/** Distance from the palm centre (hand origin) back to the wrist joint, along +Z. */
const WRIST_Z = 0.058;

// ---------------------------------------------------------------------------
// Hand model (WebXR generic hand)
// ---------------------------------------------------------------------------
/*
 * The model's bones are not nested: every joint is a direct child of the armature,
 * as WebXR hand tracking drives each joint on its own. To curl a finger we chain the
 * joints ourselves: P0 = rest(metacarpal); Pi = P(i-1) * rel(i) * bend(i), where
 * rel(i) is joint i's rest transform relative to joint i-1.
 */
const FINGER_NAMES = ["index-finger", "middle-finger", "ring-finger", "pinky-finger"];
const FINGER_JOINTS = ["metacarpal", "phalanx-proximal", "phalanx-intermediate", "phalanx-distal", "tip"];
const THUMB_JOINTS = ["thumb-metacarpal", "thumb-phalanx-proximal", "thumb-phalanx-distal", "thumb-tip"];

class ModelHand implements HandVisual {
  readonly object = new THREE.Group();
  private chains: { bones: THREE.Object3D[]; rest0: THREE.Matrix4; rel: THREE.Matrix4[]; spread: number; thumb: boolean }[] = [];
  private side: 1 | -1;
  private m = new THREE.Matrix4();
  private r = new THREE.Matrix4();
  private e = new THREE.Euler();

  constructor(scene: THREE.Object3D, side: 1 | -1, skin: THREE.Material) {
    this.side = side;
    const byName = new Map<string, THREE.Object3D>();
    scene.traverse((o) => {
      byName.set(o.name, o);
      const sm = o as THREE.SkinnedMesh;
      if (sm.isSkinnedMesh) {
        sm.material = skin;
        sm.castShadow = true;
        sm.frustumCulled = false; // bones move the vertices outside the bind-pose bounds
      }
    });
    // Place the model so its wrist joint frame sits at (0, 0, WRIST_Z) of our hand frame
    // (fingers -Z, back of the hand +Y); the generic hand uses the same axes.
    scene.updateMatrixWorld(true);
    const wrist = byName.get("wrist")!;
    const holder = new THREE.Group();
    holder.matrixAutoUpdate = false;
    holder.matrix.makeTranslation(0, 0, WRIST_Z).multiply(wrist.matrixWorld.clone().invert());
    holder.add(scene);
    this.object.add(holder);

    const local = (o: THREE.Object3D) => new THREE.Matrix4().compose(o.position, o.quaternion, o.scale);
    const addChain = (names: string[], spread: number, thumb: boolean) => {
      const bones = names.map((n) => byName.get(n)!);
      if (bones.some((b) => !b)) return;
      const rest = bones.map(local);
      const rel = rest.map((m, i) => (i === 0 ? new THREE.Matrix4() : rest[i - 1].clone().invert().multiply(m)));
      this.chains.push({ bones, rest0: rest[0], rel, spread, thumb });
    };
    FINGER_NAMES.forEach((f, i) => addChain(FINGER_JOINTS.map((j) => `${f}-${j}`), [0.1, 0.02, -0.06, -0.14][i], false));
    addChain(THUMB_JOINTS, 0, true);
  }

  setCurl(c: number, thumbIn: number) {
    for (const ch of this.chains) {
      const P = this.m.copy(ch.rest0);
      if (ch.thumb) P.multiply(this.r.makeRotationFromEuler(this.e.set(-0.15 * thumbIn, -0.35 * thumbIn * this.side, 0.25 * thumbIn * this.side)));
      this.setBone(ch.bones[0], P);
      for (let i = 1; i < ch.bones.length; i++) {
        P.multiply(ch.rel[i]);
        let bend = 0;
        if (ch.thumb) bend = i === 1 ? 0.55 * thumbIn : i === 2 ? 0.75 * thumbIn : 0;
        else bend = i === 1 ? 1.25 * c : i === 2 ? 1.6 * c : i === 3 ? 1.0 * c : 0;
        if (bend || (!ch.thumb && i === 1)) {
          // Fingers fan out slightly when open.
          const spread = !ch.thumb && i === 1 ? ch.spread * (1 - c) * this.side : 0;
          P.multiply(this.r.makeRotationFromEuler(this.e.set(-bend, spread, 0, "YXZ")));
        }
        this.setBone(ch.bones[i], P);
      }
    }
  }

  private setBone(b: THREE.Object3D, m: THREE.Matrix4) {
    m.decompose(b.position, b.quaternion, b.scale);
  }

  dispose() {
    this.object.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
  }
}

/** A hand's place in the world; the visual inside can be swapped (stand-in -> model). */
class HandSlot {
  readonly root = new THREE.Group();
  private visual: HandVisual;
  private curl = 0.7;
  private thumbIn = 0.7;
  constructor(visual: HandVisual) {
    this.visual = visual;
    this.root.add(visual.object);
  }
  setCurl(c: number, thumbIn = c) {
    this.curl = c;
    this.thumbIn = thumbIn;
    this.visual.setCurl(c, thumbIn);
  }
  swap(v: HandVisual) {
    this.root.remove(this.visual.object);
    this.visual.dispose();
    this.visual = v;
    this.root.add(v.object);
    v.setCurl(this.curl, this.thumbIn);
  }
  /** Wrist joint position, in the slot's parent space. */
  wrist(out: THREE.Vector3) {
    return out.set(0, 0, WRIST_Z).applyQuaternion(this.root.quaternion).add(this.root.position);
  }
  dispose() {
    this.visual.dispose();
  }
}

// ---------------------------------------------------------------------------
// Arm: shoulder -> elbow -> wrist, two-bone IK
// ---------------------------------------------------------------------------
const UPPER = 0.3;
const FORE = 0.27;
/** Furthest the wrist can be from the shoulder (arm almost straight). */
const REACH = (UPPER + FORE) * 0.985;

class Arm {
  readonly group = new THREE.Group();
  private upper: THREE.Mesh;
  private fore: THREE.Mesh;
  private elbow: THREE.Mesh;
  private shoulder: THREE.Mesh;
  private cuff: THREE.Mesh;
  private up = new THREE.Vector3(0, 1, 0);
  private t1 = new THREE.Vector3();
  private t2 = new THREE.Vector3();
  private E = new THREE.Vector3();

  constructor(sleeve: THREE.Material, cuff: THREE.Material, geos: THREE.BufferGeometry[]) {
    // Unit-height tapered tubes (bottom = start of the segment), scaled to length each frame.
    const tube = (r0: number, r1: number) => {
      const g = new THREE.CylinderGeometry(r1, r0, 1, 20, 1, true);
      g.translate(0, 0.5, 0);
      geos.push(g);
      return g;
    };
    const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => {
      const x = new THREE.Mesh(g, m);
      x.castShadow = true;
      this.group.add(x);
      return x;
    };
    this.upper = mesh(tube(0.054, 0.045), sleeve);
    this.fore = mesh(tube(0.044, 0.033), sleeve);
    const ball = (r: number) => {
      const g = new THREE.SphereGeometry(r, 18, 12);
      geos.push(g);
      return g;
    };
    this.shoulder = mesh(ball(0.058), sleeve);
    this.elbow = mesh(ball(0.046), sleeve);
    const cg = new THREE.CylinderGeometry(0.034, 0.036, 0.03, 20);
    geos.push(cg);
    this.cuff = mesh(cg, cuff);
  }

  /** Solve and pose. `pole` is the direction the elbow should point (e.g. out and down). */
  solve(S: THREE.Vector3, W: THREE.Vector3, pole: THREE.Vector3) {
    const d = this.t1.copy(W).sub(S);
    let len = d.length();
    const dir = d.normalize();
    len = Math.min(Math.max(len, Math.abs(UPPER - FORE) + 0.02), UPPER + FORE - 0.001);
    const a = (UPPER * UPPER - FORE * FORE + len * len) / (2 * len);
    const h = Math.sqrt(Math.max(0, UPPER * UPPER - a * a));
    const p = this.t2.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
    const E = this.E.copy(S).addScaledVector(dir, a).addScaledVector(p, h);
    const Wc = this.t2.copy(S).addScaledVector(dir, len);
    this.seg(this.upper, S, E);
    this.seg(this.fore, E, Wc);
    this.shoulder.position.copy(S);
    this.elbow.position.copy(E);
    this.cuff.position.copy(Wc).lerp(E, 0.02 / FORE);
    this.cuff.quaternion.copy(this.fore.quaternion);
  }

  private seg(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) {
    const v = new THREE.Vector3().subVectors(b, a);
    const l = v.length();
    m.position.copy(a);
    m.quaternion.setFromUnitVectors(this.up, v.multiplyScalar(1 / Math.max(l, 1e-6)));
    m.scale.set(1, l, 1);
  }
}

// ---------------------------------------------------------------------------
// Both arms on the cart + grab animation
// ---------------------------------------------------------------------------
export interface GrabJob {
  /** The product copy, already in the scene at its shelf position. */
  obj: THREE.Object3D;
  /** Slot position in cart space and the product's final yaw in the cart. */
  slot: THREE.Vector3;
  yaw: number;
  /** Fired when the product leaves the shelf (start restocking the shelf). */
  onLift: () => void;
  /** Fired when the product rests in the cart. */
  onLanded: () => void;
}

type Phase = "idle" | "reach" | "grip" | "carry" | "return";

const REST_CURL = 0.62;
const OPEN_CURL = 0.04;
/** Shoulder relative to the eyes (rig/camera space, before torso yaw), right side. */
const SHOULDER = new THREE.Vector3(0.185, -0.27, 0.13);

export class CartHands {
  readonly group: THREE.Group;
  private right: HandSlot;
  private left: HandSlot;
  private armR: Arm;
  private armL: Arm;
  private cart: THREE.Group;
  private geos: THREE.BufferGeometry[] = [];
  private mats: THREE.Material[] = [];
  private disposed = false;

  private queue: GrabJob[] = [];
  private job: GrabJob | null = null;
  /** Increments for every grab; the engine uses it to plan the body's step once per grab. */
  jobId = 0;
  private phase: Phase = "idle";
  private t = 0;
  private dur = 0;
  private excess = 0; // how far the hand is short of its target because the arm is fully stretched

  // Body (from the engine each frame): eye position in rig space and torso yaw.
  private eye = new THREE.Vector3(0, 1.6, 0.3);
  private torsoYaw = 0;
  private shoulderR = new THREE.Vector3();
  private shoulderL = new THREE.Vector3();

  // Rest pose on the handle (cart space).
  private restPos: THREE.Vector3;
  private restPosL: THREE.Vector3;
  private restQ: THREE.Quaternion;
  // Per-job values.
  private gripCurl = 0.5;
  private objCenter = new THREE.Vector3(); // product's bbox centre in its own space
  private objHalf = 0.05;
  private gripOff = new THREE.Vector3(); // hand-space offset from hand origin to product centre
  private from = new THREE.Vector3();
  private fromQ = new THREE.Quaternion();
  private settleFrom = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
  // The animation writes the hand's *goal* pose; the visible hand follows it through a
  // critically damped spring, so phase changes and arm-reach limits never cause jumps.
  private goalP = new THREE.Vector3();
  private goalQ = new THREE.Quaternion();
  private handVel = new THREE.Vector3();

  private settling: { obj: THREE.Object3D; t: number; slot: THREE.Vector3; q: THREE.Quaternion } | null = null;
  private landed = new Map<THREE.Object3D, () => void>();

  // scratch
  private v1 = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private v3 = new THREE.Vector3();
  private v4 = new THREE.Vector3();
  private q1 = new THREE.Quaternion();

  /** Playback speed (1 = normal); tests use slow motion to inspect frames. */
  speed = 1;
  /** Test hook: per-update samples of the hand (cart space) while recording. */
  trace: { t: number; p: number[]; e: number[]; phase: string; lean: number; ex: number }[] | null = null;
  private traceT = 0;
  /**
   * How far the shopper steps/leans in for the current grab (0..1), eased. The engine
   * moves the (desktop) camera - and with it the shoulders - by this.
   */
  lean = 0;

  /**
   * Called when a grab starts with the product's world position; returns how long the
   * body needs to step in (s), 0 if no step is needed. The engine plans the step.
   */
  private planner: ((productWorld: THREE.Vector3) => number) | null;
  private stepT = 0;

  constructor(cart: THREE.Group, hostGroup: THREE.Group, handModelPath?: string, planner?: (productWorld: THREE.Vector3) => number) {
    this.cart = cart;
    this.planner = planner ?? null;
    this.group = hostGroup;
    for (const c of [...hostGroup.children]) hostGroup.remove(c);

    const skin = new THREE.MeshPhysicalMaterial({ color: 0xd9a07f, roughness: 0.58, sheen: 0.7, sheenRoughness: 0.45, sheenColor: new THREE.Color(0xff8a6a), clearcoat: 0.06, clearcoatRoughness: 0.6 });
    const nail = new THREE.MeshStandardMaterial({ color: 0xf2c9bd, roughness: 0.3 });
    const sleeve = new THREE.MeshStandardMaterial({ color: 0x34588f, roughness: 0.9, side: THREE.DoubleSide });
    const cuff = new THREE.MeshStandardMaterial({ color: 0x27426d, roughness: 0.95 });
    this.mats.push(skin, nail, sleeve, cuff);

    this.right = new HandSlot(new ProceduralHand(1, skin, nail));
    this.left = new HandSlot(new ProceduralHand(-1, skin, nail));
    this.armR = new Arm(sleeve, cuff, this.geos);
    this.armL = new Arm(sleeve, cuff, this.geos);

    // Palms on top of the handle bar (radius 0.03 at y 1.03, z 0.58); fingers wrap over the front.
    this.restQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.22, 0, 0));
    this.restPos = new THREE.Vector3(0.17, 1.075, 0.6);
    this.restPosL = new THREE.Vector3(-0.17, 1.075, 0.6);
    this.right.root.position.copy(this.restPos);
    this.right.root.quaternion.copy(this.restQ);
    this.goalP.copy(this.restPos);
    this.goalQ.copy(this.restQ);
    this.left.root.position.copy(this.restPosL);
    this.left.root.quaternion.copy(this.restQ);
    this.right.setCurl(REST_CURL);
    this.left.setCurl(REST_CURL);
    hostGroup.add(this.right.root, this.left.root, this.armR.group, this.armL.group);
    this.solveArms(0);

    if (handModelPath) {
      const loader = new GLTFLoader();
      for (const [side, slot] of [
        ["right", this.right],
        ["left", this.left],
      ] as const)
        loader.load(
          `${handModelPath}${side}.glb`,
          (g) => {
            if (this.disposed) return;
            slot.swap(new ModelHand(g.scene, side === "right" ? 1 : -1, skin));
          },
          undefined,
          () => {}, // keep the built-in hand if the model can't load
        );
    }
  }

  get busy() {
    return this.phase !== "idle" || this.queue.length > 0;
  }

  /** Eye position (rig space) and torso yaw, from the engine, every frame. */
  setBody(eye: THREE.Vector3, torsoYaw: number) {
    this.eye.copy(eye);
    this.torsoYaw = torsoYaw;
  }

  grab(job: GrabJob) {
    this.landed.set(job.obj, job.onLanded);
    this.queue.push(job);
    if (this.phase === "idle") this.next();
  }

  /** World position the shopper is looking at during a grab (the product). */
  focus(out: THREE.Vector3) {
    if (!this.job) return null;
    this.job.obj.updateMatrixWorld(true);
    return out.copy(this.objCenter).applyMatrix4(this.job.obj.matrixWorld);
  }

  /** Drop everything (game reset). Products are removed by the caller. */
  reset() {
    this.queue = [];
    this.job = null;
    this.settling = null;
    this.landed.clear();
    this.phase = "idle";
    this.lean = 0;
    this.stepT = 0;
    this.handVel.set(0, 0, 0);
    this.goalP.copy(this.restPos);
    this.goalQ.copy(this.restQ);
    this.right.root.position.copy(this.restPos);
    this.right.root.quaternion.copy(this.restQ);
    this.right.setCurl(REST_CURL);
  }

  dispose() {
    this.disposed = true;
    this.reset();
    this.right.dispose();
    this.left.dispose();
    this.geos.forEach((g) => g.dispose());
    this.mats.forEach((m) => m.dispose());
  }

  // -------------------------------------------------------------------------
  update(dt: number) {
    dt *= this.speed;
    this.updateSettle(dt);
    this.updateLean();
    if (this.phase !== "idle" && this.job) this.step(dt);
    // visible hand follows the goal pose smoothly
    const root = this.right.root;
    dampV(root.position, this.goalP, this.handVel, 0.055, dt);
    root.quaternion.slerp(this.goalQ, 1 - Math.exp(-dt / 0.045));
    this.solveArms(dt);
    if (this.trace) {
      this.traceT += dt;
      this.trace.push({ t: this.traceT, p: this.right.root.position.toArray(), e: this.eye.clone().sub(this.cart.position).toArray(), phase: this.phase, lean: this.lean, ex: this.excess });
    }
  }

  private updateLean() {
    // A fixed minimum-jerk timeline: the body steps in during the reach (starting at the
    // click) and back during the carry, so it never lunges or changes its mind.
    const stepIn = Math.max(0.3, this.stepT);
    if (this.phase === "reach") this.lean = smooth(this.t / stepIn);
    else if (this.phase === "grip") this.lean = 1;
    else if (this.phase === "carry") this.lean = 1 - smooth(this.t / this.dur);
    else this.lean = 0;
  }

  /** Shoulders from the eye position, turned with the torso; then hands kept within reach and arms solved. */
  private solveArms(dt: number) {
    const cp = this.cart.position;
    const yawQ = this.q1.setFromAxisAngle(this.v1.set(0, 1, 0), this.torsoYaw);
    this.shoulderR.copy(SHOULDER).applyQuaternion(yawQ).add(this.eye).sub(cp);
    this.shoulderL.set(-SHOULDER.x, SHOULDER.y, SHOULDER.z).applyQuaternion(yawQ).add(this.eye).sub(cp);

    // Right hand: never further than the arm reaches.
    this.excess = this.clampReach(this.right, this.shoulderR);

    // Left hand stays on the handle unless the body has stepped away from it; then it
    // lets go and hangs by the side.
    const away = Math.hypot(this.eye.x, this.eye.z - 0.3);
    const hang = smooth((away - 0.18) / 0.3);
    const lp = this.left.root.position.copy(this.restPosL);
    const lq = this.left.root.quaternion.copy(this.restQ);
    if (hang > 0.001) {
      const hp = this.v2.set(-0.03, -0.55, 0.06).applyQuaternion(yawQ).add(this.shoulderL);
      lp.lerp(hp, hang);
      lq.slerp(new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.45, this.torsoYaw, 0.1, "YXZ")), hang);
      this.left.setCurl(lerp(REST_CURL, 0.32, hang));
    } else if (dt >= 0) this.left.setCurl(REST_CURL);
    this.clampReach(this.left, this.shoulderL);

    // Elbows point out and down (and a little back).
    this.armR.solve(this.shoulderR, this.right.wrist(this.v3), this.v4.set(0.75, -1, 0.35).applyQuaternion(yawQ));
    this.armL.solve(this.shoulderL, this.left.wrist(this.v3), this.v4.set(-0.75, -1, 0.35).applyQuaternion(yawQ));
  }

  /** Pull a hand back toward the shoulder if its wrist is out of reach; returns the shortfall. */
  private clampReach(slot: HandSlot, S: THREE.Vector3) {
    const w = slot.wrist(this.v2);
    const d = this.v3.subVectors(w, S);
    const l = d.length();
    if (l <= REACH) return 0;
    slot.root.position.addScaledVector(d, -(l - REACH) / l);
    return l - REACH;
  }

  private next() {
    const job = this.queue.shift();
    if (!job) {
      this.phase = "idle";
      this.job = null;
      return;
    }
    this.job = job;
    this.jobId++;
    // Measure the product so the hand opens and closes to fit it.
    job.obj.updateMatrixWorld(true);
    const box = new THREE.Box3();
    const inv = new THREE.Matrix4().copy(job.obj.matrixWorld).invert();
    const rel = new THREE.Matrix4();
    job.obj.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || !m.geometry) return;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      box.union(m.geometry.boundingBox!.clone().applyMatrix4(rel.multiplyMatrices(inv, m.matrixWorld)));
    });
    const size = box.getSize(this.v1);
    box.getCenter(this.objCenter);
    // Grip across the narrower horizontal dimension.
    this.objHalf = Math.min(0.16, Math.max(0.02, Math.min(size.x, size.z) / 2));
    this.gripCurl = Math.max(0.26, Math.min(0.72, 0.84 - this.objHalf * 5.5));
    // Product centre sits in front of the palm, deeper for larger products.
    this.gripOff.set(0, -(0.02 + this.objHalf * 0.92), -0.05 - Math.min(0.03, this.objHalf * 0.25));
    const dist = this.productLocal(this.v1).distanceTo(this.restPos);
    // Body and hand arrive together: the reach lasts at least as long as the step.
    job.obj.updateMatrixWorld(true);
    this.stepT = this.planner ? this.planner(this.objCenter.clone().applyMatrix4(job.obj.matrixWorld)) : 0;
    this.start("reach", Math.max(Math.min(0.62, Math.max(0.42, 0.36 + dist * 0.1)), this.stepT + 0.06));
  }

  private start(p: Phase, dur: number) {
    this.phase = p;
    this.t = 0;
    this.dur = dur;
    // paths continue from the goal pose, so each phase picks up where the last ended
    this.from.copy(this.goalP);
    this.fromQ.copy(this.goalQ);
  }

  /** Product centre in cart space (world-fixed while still on the shelf). */
  private productLocal(out: THREE.Vector3) {
    const obj = this.job!.obj;
    obj.updateMatrixWorld(true);
    out.copy(this.objCenter).applyMatrix4(obj.matrixWorld);
    return this.cart.worldToLocal(out);
  }

  /**
   * Hand orientation to grab a product at `target` (cart space). Low products (bins,
   * lower shelves) are taken from above, palm down; higher ones side-on, thumb up.
   */
  private gripQuat(target: THREE.Vector3, out: THREE.Quaternion) {
    const s = this.shoulderR;
    const dx = target.x - s.x;
    const dz = target.z - s.z;
    const yaw = Math.atan2(-dx, -dz);
    if (target.y < 1.2) {
      const pitch = -0.12 - clamp01((1.2 - target.y) / 0.9) * 0.22;
      return out.setFromEuler(new THREE.Euler(pitch, yaw, 0, "YXZ"));
    }
    const pitch = Math.atan2(target.y - s.y, Math.hypot(dx, dz)) * 0.55;
    out.setFromEuler(new THREE.Euler(pitch, yaw, 0, "YXZ"));
    return out.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -Math.PI / 2 + 0.25));
  }

  /** Hand orientation for setting the product down in the cart: palm down, fingers forward-down. */
  private placeQuat(out: THREE.Quaternion) {
    return out.setFromEuler(new THREE.Euler(-0.55, 0.12, 0, "YXZ"));
  }

  private step(dt: number) {
    const job = this.job!;
    this.t += dt;
    const k = clamp01(this.t / this.dur);
    const hand = this.right;
    const pos = this.goalP;
    const q = this.goalQ;

    switch (this.phase) {
      case "reach": {
        const target = this.productLocal(this.v4);
        const gq = this.gripQuat(target, new THREE.Quaternion());
        const end = this.v1.copy(this.gripOff).applyQuaternion(gq).negate().add(target);
        // Lift off the handle, then come in along the fingers' direction.
        const p1 = this.v2.copy(this.from).add(new THREE.Vector3(0.02, 0.14, -0.06));
        const back = new THREE.Vector3(0, 0, 0.16 + this.objHalf * 0.4).applyQuaternion(gq);
        const p2 = this.v3.copy(end).add(back).add(new THREE.Vector3(0, 0.05, 0));
        bezier(pos, this.from, p1, p2, end, smooth(k));
        q.slerpQuaternions(this.fromQ, gq, smooth(Math.min(1, k * 1.35)));
        const open = lerp(REST_CURL, OPEN_CURL, easeOut(k / 0.35));
        const pre = k > 0.35 ? smooth((k - 0.8) / 0.2) * (this.gripCurl - OPEN_CURL) * 0.35 : 0;
        hand.setCurl(open + pre, open + pre);
        // Wait for the body to get close enough (arm fully stretched = still short), max 1.2 s.
        // Wait (briefly) for the body to finish stepping in if the arm is still short.
        if (k >= 1 && (this.excess < 0.015 || this.t > this.dur + 0.12)) this.start("grip", 0.14);
        break;
      }
      case "grip": {
        const target = this.productLocal(this.v4);
        const gq = this.gripQuat(target, new THREE.Quaternion());
        q.copy(gq);
        pos.copy(this.v1.copy(this.gripOff).applyQuaternion(gq).negate().add(target));
        // Fingers close quickly, then lift.
        const c0 = OPEN_CURL + (this.gripCurl - OPEN_CURL) * 0.35;
        const c = lerp(c0, this.gripCurl, easeOut(k / 0.8));
        hand.setCurl(c, Math.min(1, c * 1.15));
        if (k >= 1) {
          hand.root.updateMatrixWorld(true);
          hand.root.attach(job.obj);
          job.onLift();
          this.start("carry", Math.max(0.52, this.stepT * 0.95));
        }
        break;
      }
      case "carry": {
        const pq = this.placeQuat(new THREE.Quaternion());
        // straight into the slot: up off the shelf, over the rim, down into place
        const centreAbove = this.v4.copy(job.slot).add(new THREE.Vector3(0, this.objCenter.y + 0.01, 0));
        const end = this.v1.copy(this.gripOff).applyQuaternion(pq).negate().add(centreAbove);
        const back = new THREE.Vector3(0, 0, 0.14).applyQuaternion(this.fromQ);
        const p1 = this.v2.copy(this.from).add(back).add(new THREE.Vector3(0, 0.12, 0));
        const p2 = this.v3.copy(end).add(new THREE.Vector3(0, 0.3, 0.05));
        const e = smooth(k);
        bezier(pos, this.from, p1, p2, end, e);
        q.slerpQuaternions(this.fromQ, pq, smooth(Math.min(1, k * 1.15)));
        hand.setCurl(this.gripCurl + Math.sin(e * Math.PI) * 0.03, Math.min(1, this.gripCurl * 1.15));
        if (k >= 1) this.releaseInCart(job);
        break;
      }
      case "return": {
        const p1 = this.v2.copy(this.from).add(new THREE.Vector3(0.03, 0.12, 0.04));
        const p2 = this.v3.copy(this.restPos).add(new THREE.Vector3(0, 0.08, 0.02));
        const e = smooth(k);
        bezier(pos, this.from, p1, p2, this.restPos, e);
        q.slerpQuaternions(this.fromQ, this.restQ, e);
        const c = k < 0.3 ? lerp(this.gripCurl, OPEN_CURL + 0.1, easeOut(k / 0.3)) : lerp(OPEN_CURL + 0.1, REST_CURL, smooth((k - 0.55) / 0.45));
        hand.setCurl(c);
        if (k >= 1) {
          pos.copy(this.restPos);
          q.copy(this.restQ);
          hand.setCurl(REST_CURL);
          this.next();
        }
        break;
      }
    }
  }

  /** Let go of the product in the cart (it settles upright into its slot), then head back. */
  private releaseInCart(job: GrabJob) {
    this.cart.attach(job.obj);
    this.settling = { obj: job.obj, t: 0, slot: job.slot.clone(), q: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, job.yaw, 0)) };
    this.settleFrom.p.copy(job.obj.position);
    this.settleFrom.q.copy(job.obj.quaternion);
    this.start("return", 0.38);
  }

  private updateSettle(dt: number) {
    const s = this.settling;
    if (!s) return;
    s.t += dt;
    const k = clamp01(s.t / 0.16);
    const e = easeOut(k);
    s.obj.position.lerpVectors(this.settleFrom.p, s.slot, e);
    s.obj.position.y += Math.sin(k * Math.PI) * 0.008;
    s.obj.quaternion.slerpQuaternions(this.settleFrom.q, s.q, e);
    if (k >= 1) {
      s.obj.position.copy(s.slot);
      s.obj.quaternion.copy(s.q);
      this.settling = null;
      this.landed.get(s.obj)?.();
      this.landed.delete(s.obj);
    }
  }
}
