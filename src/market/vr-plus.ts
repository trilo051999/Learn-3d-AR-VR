/**
 * VR extras:
 *   - hand-joint helpers (WebXR hand tracking through three.js XRHandSpace)
 *   - CartGesture: push / slow-push / brake / steer the cart by holding its handle
 *   - DropPhysics: products let go of outside the cart fall, bounce and roll
 *   - DialoguePanel: subtitle + reply choices when you bump into another shopper
 */
import * as THREE from "three";

// ---------------------------------------------------------------------------
// Hand tracking
// ---------------------------------------------------------------------------
type Joints = Record<string, THREE.Object3D | undefined>;

/** World position of a tracked hand joint, or null if the joint isn't tracked this frame. */
export function jointWorld(hand: THREE.XRHandSpace, name: string, out: THREE.Vector3): THREE.Vector3 | null {
  const j = (hand.joints as unknown as Joints)[name];
  if (!j || !j.visible) return null;
  return j.getWorldPosition(out);
}

const tA = new THREE.Vector3();
const tB = new THREE.Vector3();
/** How closed the hand is: 0 = open/flat, 1 = fist (from fingertip-to-palm distances). */
export function handCurl(hand: THREE.XRHandSpace): number | null {
  const palm = jointWorld(hand, "middle-finger-metacarpal", tA);
  if (!palm) return null;
  let sum = 0;
  let n = 0;
  for (const f of ["index-finger-tip", "middle-finger-tip", "ring-finger-tip"]) {
    const p = jointWorld(hand, f, tB);
    if (!p) continue;
    sum += p.distanceTo(palm);
    n++;
  }
  if (!n) return null;
  return THREE.MathUtils.clamp((0.105 - sum / n) / 0.055, 0, 1);
}

// ---------------------------------------------------------------------------
// Pushing the cart with your hands
// ---------------------------------------------------------------------------
export interface HandSample {
  /** Palm centre in cart space, or null when the hand isn't tracked. */
  palm: THREE.Vector3 | null;
  /** 0 open .. 1 fist. */
  curl: number;
}
export interface DriveCommand {
  /** Hands on the handle (0, 1 or 2). With 0 the gesture is inactive. */
  holding: number;
  /** Target speed in m/s (forward positive). */
  speed: number;
  /** How quickly to reach it (1/s); Infinity = stop now. */
  rate: number;
  /** Turn rate, -1..1 (positive = left, like the A key). */
  turn: number;
  /** Where each held hand grabbed the handle (cart space), for feedback. */
  anchors: { l: THREE.Vector3 | null; r: THREE.Vector3 | null };
}

/** Handle bar: radius 0.03 at y 1.03, z 0.58, spanning about x -0.3..0.3 (cart space). */
const HANDLE = { y: 1.03, z: 0.58, halfW: 0.34 };
const WALK = 1.35; // m/s with both hands
const SLOW = 0.55; // m/s with one hand
const BACK = 0.7; // m/s pulling backward with both hands (half with one)

/**
 * Treat the handle like a joystick you hold: grab it (close the hand near the bar),
 * then the hand's offset from where you grabbed drives the cart.
 *   push forward          -> walk (both hands) or walk slowly (one hand)
 *   pull back             -> stop: gently = slow down gradually, sharply = stop at once
 *   pull back again       -> (after letting your hands come back to where you grabbed)
 *                            the cart rolls backward; push forward to go forward again
 *   move hands left/right -> steer; pushing one hand further forward also turns
 * Prototype values: tune WALK, SLOW, the dead zones and the turn gains on a headset.
 */
export class CartGesture {
  private st = {
    l: { held: false, anchor: new THREE.Vector3(), prevZ: 0, vz: 0, push: 0, lat: 0 },
    r: { held: false, anchor: new THREE.Vector3(), prevZ: 0, vz: 0, push: 0, lat: 0 },
  };
  /** Set when a hand grabs or lets go of the handle (for a sound / toast). */
  changed = false;
  /** Pull-backs since the last push forward: 1st stops the cart, 2nd+ reverses it. */
  private pulls = 0;
  private pulling = false;
  /** "stop" / "reverse" for the moment a pull-back is recognised (for a sound / toast), else "". */
  event: "" | "stop" | "reverse" = "";

  isHolding(side: "l" | "r") {
    return this.st[side].held;
  }

  update(dt: number, input: { l: HandSample; r: HandSample }): DriveCommand {
    this.changed = false;
    this.event = "";
    for (const side of ["l", "r"] as const) {
      const s = this.st[side];
      const { palm, curl } = input[side];
      if (!palm) {
        if (s.held) this.changed = true;
        s.held = false;
        continue;
      }
      const near = Math.abs(palm.y - (HANDLE.y + 0.04)) < 0.14 && palm.z > HANDLE.z - 0.16 && palm.z < HANDLE.z + 0.22 && Math.abs(palm.x) < HANDLE.halfW;
      if (!s.held && near && curl > 0.55) {
        s.held = true;
        s.anchor.copy(palm);
        s.prevZ = palm.z;
        s.vz = 0;
        this.changed = true;
      } else if (s.held && (curl < 0.3 || palm.distanceTo(s.anchor) > 0.35)) {
        s.held = false;
        this.changed = true;
      }
      if (s.held) {
        const v = (palm.z - s.prevZ) / Math.max(dt, 1e-3);
        s.vz += (v - s.vz) * 0.5;
        s.prevZ = palm.z;
        s.push = s.anchor.z - palm.z; // + = pushed forward (cart forward is -Z)
        s.lat = palm.x - s.anchor.x;
      }
    }
    const held = (["l", "r"] as const).filter((k) => this.st[k].held);
    const anchors = { l: this.st.l.held ? this.st.l.anchor : null, r: this.st.r.held ? this.st.r.anchor : null };
    if (!held.length) {
      this.pulls = 0;
      this.pulling = false;
      return { holding: 0, speed: 0, rate: 0, turn: 0, anchors };
    }

    const n = held.length;
    const push = held.reduce((a, k) => a + this.st[k].push, 0) / n;
    const lat = held.reduce((a, k) => a + this.st[k].lat, 0) / n;
    const pullVel = Math.max(...held.map((k) => this.st[k].vz)); // + = moving back toward you
    let speed = 0;
    let rate = 0.6; // neutral: the cart rolls on and slows gently
    if (push > 0.03) {
      speed = (n === 2 ? WALK : SLOW) * THREE.MathUtils.clamp((push - 0.03) / 0.08, 0, 1);
      rate = 2.5;
      this.pulls = 0;
      this.pulling = false;
    } else if (push < -0.025) {
      // a new pull-back (hands came back toward the grab point in between) counts once
      if (!this.pulling) {
        this.pulling = true;
        this.pulls++;
        this.event = this.pulls === 1 ? "stop" : "reverse";
      }
      if (this.pulls >= 2) {
        // second pull: roll backward, faster the further you pull
        speed = -(n === 2 ? BACK : BACK / 2) * THREE.MathUtils.clamp((-push - 0.025) / 0.08, 0, 1);
        rate = 2.5;
      } else {
        speed = 0;
        rate = pullVel > 0.8 ? Infinity : 1.5 + THREE.MathUtils.clamp(-push / 0.08, 0, 1) * 3;
      }
    } else if (push > -0.012) {
      // back near the grab point: ready to recognise the next pull-back
      this.pulling = false;
      if (this.pulls >= 2) rate = 2; // stopped reversing: come to a halt
    }
    let turn = -THREE.MathUtils.clamp(lat / 0.1, -1, 1) * 0.9;
    if (n === 2) turn += THREE.MathUtils.clamp((this.st.r.push - this.st.l.push) * 8, -1, 1) * 0.7;
    return { holding: n, speed, rate, turn: THREE.MathUtils.clamp(turn, -1, 1), anchors };
  }

  reset() {
    this.st.l.held = this.st.r.held = false;
    this.pulls = 0;
    this.pulling = false;
  }
}

// ---------------------------------------------------------------------------
// Products that are let go of: gravity, bounce, roll, then back to the shelf
// ---------------------------------------------------------------------------
interface Body {
  obj: THREE.Object3D;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  minY: number; // lowest point below the object's origin
  rest: number; // seconds lying still
  fade: number;
  onGone: () => void;
}

export class DropPhysics {
  readonly bodies: Body[] = [];
  private box = new THREE.Box3();

  add(obj: THREE.Object3D, vel: THREE.Vector3, onGone: () => void) {
    obj.updateMatrixWorld(true);
    this.box.setFromObject(obj);
    const minY = this.box.min.y - obj.position.y;
    const spin = new THREE.Vector3((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 6);
    this.bodies.push({ obj, vel: vel.clone().clampLength(0, 6), spin, minY, rest: 0, fade: 0, onGone });
  }

  /** Take a body out of the simulation (picked up again); returns true if it was one. */
  take(obj: THREE.Object3D) {
    const i = this.bodies.findIndex((b) => b.obj === obj);
    if (i < 0) return false;
    this.bodies.splice(i, 1);
    return true;
  }

  update(dt: number) {
    for (let i = this.bodies.length - 1; i >= 0; i--) {
      const b = this.bodies[i];
      const p = b.obj.position;
      b.vel.y -= 9.81 * dt;
      p.addScaledVector(b.vel, dt);
      const onFloor = p.y + b.minY <= 0.0005;
      if (onFloor) {
        p.y = -b.minY;
        if (b.vel.y < -0.4) {
          b.vel.y *= -0.32; // bounce
          b.vel.x *= 0.7;
          b.vel.z *= 0.7;
          b.spin.multiplyScalar(0.55);
        } else {
          b.vel.y = 0;
          const f = Math.max(0, 1 - dt * 3.5); // rolling friction
          b.vel.x *= f;
          b.vel.z *= f;
          b.spin.multiplyScalar(f);
        }
      }
      // tumble in the air; settle upright (keeping the yaw) once on the floor
      if (!onFloor || b.vel.lengthSq() > 0.01) {
        b.obj.rotation.x += b.spin.x * dt;
        b.obj.rotation.z += b.spin.z * dt;
      }
      b.obj.rotation.y += b.spin.y * dt;
      if (onFloor) {
        const k = Math.min(1, dt * 6);
        b.obj.rotation.x += (Math.round(b.obj.rotation.x / Math.PI) * Math.PI - b.obj.rotation.x) * k;
        b.obj.rotation.z += (Math.round(b.obj.rotation.z / Math.PI) * Math.PI - b.obj.rotation.z) * k;
      }
      // lie on the floor a moment, then shrink away (the shelf has restocked)
      if (onFloor && b.vel.lengthSq() < 0.0025) b.rest += dt;
      if (b.rest > 3) {
        b.fade += dt / 0.4;
        b.obj.scale.setScalar(Math.max(0.001, 1 - b.fade));
        if (b.fade >= 1) {
          this.bodies.splice(i, 1);
          b.onGone();
        }
      }
    }
  }

  clear() {
    for (const b of this.bodies) b.onGone();
    this.bodies.length = 0;
  }
}

// ---------------------------------------------------------------------------
// Bump dialogue: subtitle + 2-3 reply buttons, in front of the viewer
// ---------------------------------------------------------------------------
export interface Choice {
  text: string;
  pick: () => void;
}
export type ChoiceMesh = THREE.Mesh & {
  userData: { ui: true; action: () => void; label: string; hoverScale: number; w: number; h: number };
};

export class DialoguePanel {
  readonly group = new THREE.Group();
  readonly choiceMeshes: ChoiceMesh[] = [];
  private sub: THREE.Mesh;
  private subCanvas = document.createElement("canvas");
  private subTex: THREE.CanvasTexture;
  private open = false;

  constructor() {
    this.subCanvas.width = 1024;
    this.subCanvas.height = 220;
    this.subTex = new THREE.CanvasTexture(this.subCanvas);
    this.subTex.colorSpace = THREE.SRGBColorSpace;
    this.sub = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 0.185), new THREE.MeshBasicMaterial({ map: this.subTex, transparent: true, toneMapped: false, depthTest: false }));
    this.sub.renderOrder = 10;
    this.sub.position.y = 0.17;
    this.group.add(this.sub);
    for (let i = 0; i < 3; i++) {
      const c = document.createElement("canvas");
      c.width = 1024;
      c.height = 110;
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.086), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, depthTest: false })) as unknown as ChoiceMesh;
      m.renderOrder = 11;
      m.position.y = 0.02 - i * 0.1;
      m.userData = { ui: true, action: () => {}, label: "", hoverScale: 1.06, w: 0.8, h: 0.086 };
      this.group.add(m);
      this.choiceMeshes.push(m);
    }
    this.group.visible = false;
  }

  get visible() {
    return this.open;
  }

  /** Show a line from `who`, with reply choices (empty = subtitle only). */
  show(who: string, line: string, choices: Choice[]) {
    this.open = true;
    this.group.visible = true;
    this.drawSub(who, line);
    this.choiceMeshes.forEach((m, i) => {
      const ch = choices[i];
      m.visible = !!ch;
      if (!ch) return;
      m.userData.label = `${i + 1}. ${ch.text}`;
      m.userData.action = ch.pick;
      this.drawChoice(m, `${i + 1}  ${ch.text}`);
    });
  }

  hide() {
    this.open = false;
    this.group.visible = false;
  }

  /** Keep the panel ~0.9 m in front of the viewer, facing them. */
  place(camera: THREE.Camera) {
    if (!this.open) return;
    const eye = camera.getWorldPosition(tA);
    const fwd = camera.getWorldDirection(tB);
    fwd.y = 0;
    if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1);
    fwd.normalize();
    const target = eye.clone().addScaledVector(fwd, 0.9);
    target.y = eye.y - 0.3; // below eye level, so the person you are talking to stays visible
    this.group.position.lerp(target, this.group.userData.placed ? 0.12 : 1);
    this.group.userData.placed = true;
    this.group.lookAt(eye.x, this.group.position.y, eye.z);
  }

  private drawSub(who: string, line: string) {
    const g = this.subCanvas.getContext("2d")!;
    const W = this.subCanvas.width;
    const H = this.subCanvas.height;
    g.clearRect(0, 0, W, H);
    g.fillStyle = "rgba(10,20,30,0.82)";
    roundRect(g, 4, 4, W - 8, H - 8, 26);
    g.fill();
    g.fillStyle = "#ffd54a";
    g.font = "800 40px system-ui, sans-serif";
    g.fillText(who, 32, 62);
    g.fillStyle = "#fff";
    g.font = "600 42px system-ui, sans-serif";
    wrap(g, line, 32, 120, W - 64, 48);
    this.subTex.needsUpdate = true;
  }

  private drawChoice(m: ChoiceMesh, text: string) {
    const tex = (m.material as THREE.MeshBasicMaterial).map as THREE.CanvasTexture;
    const c = tex.image as HTMLCanvasElement;
    const g = c.getContext("2d")!;
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = "#1f9d3a";
    roundRect(g, 4, 4, c.width - 8, c.height - 8, 40);
    g.fill();
    g.strokeStyle = "#fff";
    g.lineWidth = 5;
    g.stroke();
    g.fillStyle = "#fff";
    g.font = "700 46px system-ui, sans-serif";
    g.textBaseline = "middle";
    g.fillText(text, 36, c.height / 2 + 2, c.width - 72);
    tex.needsUpdate = true;
  }

  dispose() {
    this.subTex.dispose();
    this.sub.geometry.dispose();
    (this.sub.material as THREE.Material).dispose();
    for (const m of this.choiceMeshes) {
      m.geometry.dispose();
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.map?.dispose();
      mat.dispose();
    }
  }
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function wrap(g: CanvasRenderingContext2D, text: string, x: number, y: number, maxW: number, lh: number) {
  let line = "";
  for (const w of text.split(" ")) {
    const t = line ? `${line} ${w}` : w;
    if (g.measureText(t).width > maxW && line) {
      g.fillText(line, x, y);
      line = w;
      y += lh;
    } else line = t;
  }
  if (line) g.fillText(line, x, y);
}

// ---------------------------------------------------------------------------
// Speech (optional): NPC lines read aloud with the browser's built-in voices
// ---------------------------------------------------------------------------
export function say(text: string, female: boolean) {
  try {
    const synth = window.speechSynthesis;
    if (!synth) return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/[^\p{L}\p{N}\s.,!?'-]/gu, ""));
    u.rate = 1.02;
    u.pitch = female ? 1.25 : 0.85;
    synth.speak(u);
  } catch {
    /* no speech on this device */
  }
}
