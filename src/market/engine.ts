/**
 * VR Market — game engine.
 *
 * Port of the game logic in `vr-market-webxr 2.html`: player rig + cart, shopping
 * list and money limit, timer, autopilot with path-finding, checkout scanning,
 * results, NPC shoppers, teleports, mouse/keyboard/touch input and WebXR (VR + AR)
 * controllers. The renderer (src/routes/ThreeMarket.tsx) calls `loop()` every
 * frame from renderer.setAnimationLoop — including inside an XR session.
 */
import * as THREE from "three";
import { XRControllerModelFactory } from "three/examples/jsm/webxr/XRControllerModelFactory.js";
import { CartHands } from "./hands";
import { ProductInstancer, mergeStatic } from "./optimize";
import { RealPeople, type PersonHost } from "./people";
import { CartGesture, DialoguePanel, DropPhysics, handCurl, jointWorld, say, type ChoiceMesh, type DriveCommand } from "./vr-plus";
import { XRHandModelFactory } from "three/examples/jsm/webxr/XRHandModelFactory.js";
import {
  CATALOG,
  TAU,
  angDiff,
  buildStore,
  clamp,
  ease,
  money,
  pick,
  rand,
  type CanvasTex,
  type Person,
  type ProductKey,
  type StoreHandles,
} from "./builders";

export type ToastKind = "" | "good" | "bad";
export interface ListEntry {
  key: ProductKey;
  done: boolean;
}
export interface ResultsData {
  title: string;
  stars: number;
  found: number;
  listLen: number;
  timeLeft: string;
  rows: { label: string; amount: string; miss?: boolean }[];
  total: string;
  budget: string;
  within: boolean;
}
export interface Section {
  name: string;
  icon: string;
  x: number;
  z: number;
  yaw: number;
}

/** What the engine tells the React HUD. High-frequency values go through DOM refs. */
export interface MarketUI {
  list(entries: ListEntry[], locKey: ProductKey | null, budget: number, itemCount: string, total: string, over: boolean): void;
  toast(msg: string, kind: ToastKind): void;
  autoBadge(text: string | null): void;
  autoOn(on: boolean): void;
  results(data: ResultsData | null): void;
  start(visible: boolean): void;
  fade(on: boolean): void;
  xr(on: boolean): void;
  timer(text: string, low: boolean): void;
  tip(content: { title: string; sub: string } | null): void;
  tipPos(x: number, y: number): void;
  cursor(c: string): void;
  toggleList(): void;
}

export const SECTIONS: Section[] = [
  { name: "Fruits", icon: "🍎", x: 8, z: -2.6, yaw: -Math.PI / 2 },
  { name: "Vegetables", icon: "🥕", x: 8, z: -8.5, yaw: -Math.PI / 2 },
  { name: "Produce wall", icon: "🍍", x: 16.5, z: -3, yaw: -Math.PI / 2 },
  { name: "Drinks", icon: "🥤", x: -16, z: -3.5, yaw: Math.PI / 2 },
  { name: "Snacks", icon: "🍪", x: -10, z: 0.5, yaw: 0 },
  { name: "Pantry", icon: "🥫", x: -4, z: 0.5, yaw: 0 },
  { name: "Dairy", icon: "🥛", x: -8, z: -11.8, yaw: 0 },
  { name: "Bakery", icon: "🥖", x: 12, z: -11.8, yaw: 0 },
  { name: "Checkout", icon: "🧾", x: 8.9, z: 5.8, yaw: Math.PI },
];

const TIME_LIMIT = 180;
const START = { x: 0, z: 11.5, yaw: 0 };
const EYE = 1.6;

type State = "intro" | "entering" | "playing" | "checkout" | "done";
type Pickable = THREE.Group & { userData: { key: ProductKey; stand: THREE.Vector2; restock: number } };
type CartItem = { key: ProductKey; obj: THREE.Group; landed: boolean; _started?: boolean; _from?: THREE.Vector3 };
type Npc = Person & { path: THREE.Vector2[]; i: number; wait: number; phase: number; browse: number; host: PersonHost; bumpCD?: number; name?: string };
type UiMesh = THREE.Mesh & { userData: { action: () => void; label: string; ui: true; r?: number; w?: number; h?: number; hoverScale?: number } };

interface XRHand {
  ctrl: THREE.Group;
  grip: THREE.Group;
  /** Tracked-hand joints (when hand tracking is used instead of controllers). */
  hs: THREE.XRHandSpace;
  line: THREE.Line;
  source: XRInputSource | null;
  buttons: boolean[];
  standIn: THREE.Mesh;
  model: THREE.Object3D;
  /** Product held in this hand (VR+): released into the cart or dropped. */
  held: { obj: THREE.Group; key: ProductKey; root: Pickable | null } | null;
  /** Recent world positions of the held product, for the throw velocity. */
  hist: { p: THREE.Vector3; t: number }[];
  /** Button currently pressed by this hand's index finger (finger press). */
  poking: THREE.Object3D | null;
  pokeCD: number;
}

export class MarketEngine {
  private s: StoreHandles;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private gl: THREE.WebGLRenderer;
  private ui: MarketUI;
  private coarse: boolean;

  // rig
  private rig = new THREE.Group();
  private cart: THREE.Group;
  private head = { yaw: 0, pitch: 0 };
  private player = { yaw: 0, vel: 0, bob: 0 };
  private inXR = false;
  private inAR = false;

  // clipboard + in-world XR UI
  private clip = new THREE.Group();
  private clipTex: CanvasTex;
  private xrUi = new THREE.Group();
  private uiMeshes: UiMesh[] = [];
  private statusTex: CanvasTex;
  private board: THREE.Mesh;
  private boardTex: CanvasTex;
  private vrMsg = "Welcome to VR Market!";
  private vrMsgT = 4;
  private statusT = 0;

  // people + marker
  private npcs: Npc[] = [];
  private cashiers: Person[] = [];
  private marker = new THREE.Group();
  private mcone: THREE.Mesh;
  private mring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private markerBase = 2.5;

  // navigation graph (autopilot)
  private NODES: THREE.Vector2[] = [];
  private EDGES: [number, number][] = [];

  // game state
  private state: State = "intro";
  private list: ListEntry[] = [];
  private budget = 30;
  private total = 0;
  private timeLeft = TIME_LIMIT;
  private cartItems: CartItem[] = [];
  private locKey: ProductKey | null = null;
  private auto = { on: false, phase: "idle" as "idle" | "drive" | "face" | "grab" | "after", path: [] as THREE.Vector2[], target: null as Pickable | null, wait: 0, goal: null as "item" | "checkout" | null, onlyCheckout: false };
  private tweens: { t: number; dur: number; fn: (k: number) => void; done?: (() => void) | null }[] = [];
  private scanning = false;
  private emptyWarn = 0;
  private teleporting = false;
  private introT = 0;
  private trans: { t: number; fp: THREE.Vector3; fy: number; fpitch: number } | null = null;
  private pendingDemo = false;
  private lastTimerText = "";

  // input
  private keys: Record<string, boolean> = {};
  private dpad: Record<string, boolean> = {};
  private xin = { lx: 0, ly: 0, rx: 0, ry: 0, snapCD: 0 };
  private mouse = new THREE.Vector2(9, 9);
  private ray = new THREE.Raycaster();
  private drag: { x: number; y: number; moved: number; touch: boolean } | null = null;
  private hovered: Pickable | null = null;
  private hl = new Set<THREE.Object3D>();
  private hoverCheckT = 0;
  private hands: XRHand[] = [];
  private cleanup: (() => void)[] = [];

  // audio
  private actx: AudioContext | null = null;
  private muted = false;
  /** Scene children that existed before the engine built the store (kept on dispose). */
  private readonly preexisting: Set<THREE.Object3D>;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  /** Jointed hands that reach for products and place them in the cart (opt-in). */
  private grabHands: CartHands | null = null;
  /** Cart glides up to a product that is out of arm's reach while the hand goes for it. */
  private focusV = new THREE.Vector3();
  /**
   * Body step for the current grab, planned once when it starts (rig space): eyes go
   * from (0, -, 0.3) via `stepMid` to `stepPlan` (x, crouch, z) along a fixed curve.
   */
  private stepPlan = new THREE.Vector3();
  private stepMid = new THREE.Vector2();

  /**
   * Plan the step for a grab of a product at `productWorld`, relative to where the
   * rig will be once the cart has rolled up (so nothing is re-planned mid-move).
   * Returns the step's duration (s): longer steps take longer, like walking.
   */
  private planGrabStep(productWorld: THREE.Vector3) {
    const a = this.approach;
    const rigNow = this.rig.position.clone();
    if (a) this.rig.position.set(a.tx, this.rig.position.y, a.tz);
    this.rig.updateMatrixWorld(true);
    const P = this.rig.worldToLocal(productWorld.clone());
    this.rig.position.copy(rigNow);
    this.rig.updateMatrixWorld(true);
    const side = this.planStep(P, this.stepPlan);
    // side step first (out from behind the cart), then forward; otherwise straight
    if (side) this.stepMid.set(this.stepPlan.x, 0.3);
    else this.stepMid.set(this.stepPlan.x / 2, (0.3 + this.stepPlan.z) / 2);
    const d = Math.hypot(this.stepPlan.x, this.stepPlan.z - 0.3);
    return d < 0.05 ? 0 : clamp(0.25 + d * 0.25, 0.3, 0.75);
  }

  /**
   * Where the eyes go (rig space) so the right shoulder is within arm's reach of the
   * product P (rig space): straight toward it, or out beside the cart if that would
   * walk into the cart (returns true then). out.y = how much to crouch.
   */
  private planStep(P: THREE.Vector3, out: THREE.Vector3) {
    const dx = P.x;
    const dz = P.z - 0.3;
    const dh = Math.hypot(dx, dz) || 1;
    const want = Math.max(0, dh - 0.55);
    let x = (dx / dh) * want;
    let z = 0.3 + (dz / dh) * want;
    let side = false;
    // The cart occupies x -0.42..0.42, z -1.42..-0.12 in rig space; keep the body (r 0.22) out of it.
    if (want > 0.05 && Math.abs(x) < 0.64 && z < 0.1 && z > -1.64) {
      x = P.x >= -0.05 ? 0.64 : -0.64;
      side = true;
      // from beside the cart, step forward only as far as needed
      const sx = P.x - (x + 0.185);
      const reachZ = Math.sqrt(Math.max(0, 0.53 * 0.53 - sx * sx));
      z = Math.min(0.3, P.z + reachZ);
    }
    // Stand a little to the left of the line to the product, so the right arm comes in
    // from the side of the view instead of hiding the hand.
    if (want > 0.05) {
      x += (dz / dh) * 0.14;
      z -= (dx / dh) * 0.14;
    }
    const crouch = clamp((1.15 - P.y) / 0.85, 0, 1) * 0.36;
    out.set(x, crouch, z);
    return side;
  }
  private focusAim = { yaw: 0, pitch: 0 };
  private approach: { fx: number; fz: number; tx: number; tz: number; t: number; dur: number } | null = null;

  /** Mixamo shoppers/cashiers drawn over the built-in people (opt-in). */
  private people: RealPeople | null = null;

  /*
   * VR+ (opt-in): seated-height calibration, finger presses, pushing the
   * cart with your hands, grabbing products by hand with physics, bump dialogue.
   */
  private vrPlus = false;
  /** Camera, controllers and hands live here, so the whole view can be raised for seated users. */
  private view = new THREE.Group();
  private xrClock = 0;
  private xrStartMs = 0;
  private heightChecked = false;
  private gesture = new CartGesture();
  private drive: DriveCommand | null = null;
  private gripMarks: THREE.Mesh[] = [];
  private physics = new DropPhysics();
  private dialogue = new DialoguePanel();
  private talk: { npc: Npc; start: number; replied: number; female: boolean; name: string } | null = null;
  private dropHintShown = false;
  private gestureHintShown = false;

  constructor(opts: {
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    gl: THREE.WebGLRenderer;
    ui: MarketUI;
    /** Jointed hands that reach, grab and place products in the cart. */
    handGrab?: boolean;
    /** Replace the built-in people with character models (path to the models folder). */
    realPeople?: string;
    /** VR extras: seated mode, finger presses, hand-pushed cart, hand grabbing + physics, bump dialogue. */
    vrPlus?: boolean;
  }) {
    this.scene = opts.scene;
    this.camera = opts.camera;
    this.gl = opts.gl;
    this.ui = opts.ui;
    this.preexisting = new Set(this.scene.children);
    this.coarse = typeof matchMedia !== "undefined" && matchMedia("(pointer:coarse)").matches;

    this.gl.shadowMap.enabled = true;
    // three r18x folded PCFSoftShadowMap into PCFShadowMap (A-Frame 1.7 used PCFSoft).
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1.08;
    this.gl.xr.enabled = true;

    this.s = buildStore(this.scene, { coarse: this.coarse });
    const s = this.s;
    // Performance (steady frame rate = no motion sickness): draw the static store as one
    // mesh per material instead of ~770 meshes, and don't render products on shelves into
    // the shadow map (their shadows are hidden inside the shelves anyway).
    this.mergedAway = mergeStatic(this.scene, { skip: (o) => o.userData?.restock !== undefined });
    for (const m of s.pickMeshes) m.castShadow = false;
    this.instancer = new ProductInstancer(this.scene, s.pickables);
    this.sun = this.scene.children.find((o) => (o as THREE.DirectionalLight).isDirectionalLight) as THREE.DirectionalLight | undefined;

    // Player rig: camera + cart (camera rotation = head pitch/yaw, like A-Frame look-controls)
    this.scene.add(this.rig);
    this.camera.near = 0.05;
    this.camera.far = 200;
    this.camera.fov = 70;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(0, EYE, 0.3);
    this.camera.rotation.order = "YXZ";
    this.vrPlus = !!opts.vrPlus;
    this.rig.add(this.view);
    this.view.add(this.camera);
    this.cart = s.makeCart(true);
    {
      // The player's cart moves as a whole: merge its frame, keep wheels and hands separate.
      const wheels = new Set<THREE.Object3D>(this.cart.userData.wheels as THREE.Object3D[]);
      const handsGroup = this.cart.userData.hands as THREE.Object3D;
      this.mergedAway += mergeStatic(this.cart, { skip: (o) => o === handsGroup || wheels.has(o) });
    }
    this.cart.position.set(0, 0, -0.78);
    this.rig.add(this.cart);
    if (opts.handGrab) this.grabHands = new CartHands(this.cart, this.cart.userData.hands as THREE.Group, `${import.meta.env.BASE_URL}xr-profiles/generic-hand/`, (p) => this.planGrabStep(p));

    /* clipboard with the list, clipped to the cart */
    this.clipTex = s.canvasTex(256, 340, () => {});
    this.clip.position.set(-0.36, 1.1, 0.5);
    this.clip.rotation.set(-0.75, 0.55, 0, "YXZ");
    this.cart.add(this.clip);
    s.box(0.22, 0.29, 0.01, 0x8b5a2b, 0, 0, 0, this.clip);
    const clipPaper = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.265), new THREE.MeshStandardMaterial({ map: this.clipTex, roughness: 0.9 }));
    clipPaper.position.z = 0.006;
    this.clip.add(clipPaper);
    s.box(0.08, 0.025, 0.02, 0xc0c4c8, 0, 0.135, 0.01, this.clip, { metalness: 0.8 });

    /* in-world XR UI (cart buttons, status screen, results board) */
    this.xrUi.visible = false;
    this.cart.add(this.xrUi);
    this.uiButton("📋", "Show / hide shopping list", "#ffd968", "#f29d0b", -0.165, 1.2, 0.52, () => (this.clip.visible = !this.clip.visible));
    this.uiButton("↩️", "Put back last item", "#b6ea6c", "#4a9a19", -0.055, 1.2, 0.52, () => this.undoLast());
    this.uiButton("🤖", "Autopilot on / off", "#c79bff", "#6d28d9", 0.055, 1.2, 0.52, () => this.toggleAuto());
    this.uiButton("✔️", "Go to checkout", "#62aaff", "#1248c0", 0.165, 1.2, 0.52, () => this.goCheckout());
    if (this.vrPlus) {
      // on the right, just above the timer panel and angled like it
      this.uiButton("📏", "Recalibrate height: sit or stand, then press", "#ffe08a", "#c98a00", 0.42, 1.405, 0.39, () => this.calibrateHeight(true), 0.036, -0.55, -0.35);
      this.uiButton("🚪", "Exit VR", "#ff9b9b", "#c81e1e", 0.52, 1.405, 0.45, () => void this.gl.xr.getSession()?.end(), 0.036, -0.55, -0.35);
      // green rings where your hands hold the handle
      for (let i = 0; i < 2; i++) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.038, 0.007, 8, 24), new THREE.MeshBasicMaterial({ color: 0x22dd55, toneMapped: false }));
        ring.rotation.y = Math.PI / 2;
        ring.visible = false;
        this.cart.add(ring);
        this.gripMarks.push(ring);
      }
      this.scene.add(this.dialogue.group);
    }
    SECTIONS.forEach((sec, i) =>
      this.uiButton(sec.icon, "Teleport: " + sec.name, "#6fc0ff", "#1b67cf", -0.64, 1.52 - i * 0.082, 0.38, () => this.teleport(sec), 0.036, 0.55, -0.15),
    );
    this.statusTex = s.canvasTex(512, 256, () => {});
    const statusPanel = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.17), new THREE.MeshBasicMaterial({ map: this.statusTex, transparent: true, toneMapped: false }));
    statusPanel.position.set(0.47, 1.25, 0.42);
    statusPanel.rotation.set(-0.35, -0.55, 0, "YXZ");
    this.xrUi.add(statusPanel);
    this.boardTex = s.canvasTex(768, 600, () => {});
    this.board = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 0.9), new THREE.MeshBasicMaterial({ map: this.boardTex, toneMapped: false }));
    this.board.position.set(0, 1.5, -1.8);
    this.board.visible = false;
    this.board.userData = { board: true };
    this.rig.add(this.board);

    /* NPC shoppers */
    const npcDefs = [
      { look: { shirt: 0x222222, pants: 0x4a5d7a, skin: 0xe0ac84, hair: 0x2b1d14 }, path: [[-10.9, 3], [-10.9, -10.8], [-4.9, -10.8], [-4.9, 3]] },
      { look: { shirt: 0xf2c12e, pants: 0x222222, skin: 0x8d5a3b, hair: 0x1a1a1a, female: true }, path: [[-16.8, 2.6], [-16.8, -9.8]] },
      { look: { shirt: 0x3a7bd5, pants: 0x2d2d2d, skin: 0xf1c7a1, hair: 0x8a5a2b, female: true }, path: [[7.2, 3], [7.2, -10.9], [17.3, -10.9], [17.3, 3]] },
      { look: { shirt: 0xd9483b, pants: 0x3b3b4f, skin: 0xc68863, hair: 0x3a2414 }, path: [[3.2, -11.3], [-15.5, -11.3]] },
      { look: { shirt: 0x5bb85d, pants: 0x2f4f6f, skin: 0xe8b996, hair: 0xd9b25a, female: true }, path: [[1.3, 3.2], [1.3, -9.2]] },
    ];
    this.npcs = npcDefs.map((d, i) => {
      const p = s.makePerson(d.look);
      p.g.position.set(d.path[0][0], 0, d.path[0][1]);
      this.scene.add(p.g);
      const host: PersonHost = { g: p.g, female: !!d.look.female, walking: false };
      return { ...p, path: d.path.map((a) => new THREE.Vector2(a[0], a[1])), i: 1, wait: i * 0.7, phase: rand(0, 6), browse: 0, host };
    });
    this.cashiers = [
      s.makePerson({ shirt: 0xffffff, pants: 0x1f2937, skin: 0xf0c29f, hair: 0x7a4b25, basket: false, apron: true }),
      s.makePerson({ shirt: 0xffffff, pants: 0x1f2937, skin: 0x9c6b4a, hair: 0x111111, female: true, basket: false, apron: true }),
    ];
    this.cashiers[0].g.position.set(11.0, 0, 9.0);
    this.cashiers[1].g.position.set(15.5, 0, 9.0);
    this.cashiers.forEach((c) => {
      c.g.rotation.y = -Math.PI / 2;
      this.scene.add(c.g);
    });
    if (opts.realPeople)
      this.people = new RealPeople(
        [...this.npcs.map((n) => n.host), { g: this.cashiers[0].g, female: false, walking: false }, { g: this.cashiers[1].g, female: true, walking: false }],
        opts.realPeople,
      );

    /* locate marker */
    this.marker.visible = false;
    this.scene.add(this.marker);
    this.mcone = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.38, 16), new THREE.MeshStandardMaterial({ color: 0x22dd55, emissive: 0x16a34a, emissiveIntensity: 0.9 }));
    this.mcone.rotation.x = Math.PI;
    this.marker.add(this.mcone);
    this.mring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.58, 36), new THREE.MeshBasicMaterial({ color: 0x22dd55, transparent: true, opacity: 0.6, side: THREE.DoubleSide }));
    this.mring.rotation.x = -Math.PI / 2;
    this.scene.add(this.mring);
    this.mring.visible = false;

    /* navigation network */
    const NX = [-16, -10, -4, 2, 8, 16.5];
    const NZ = [4, -11.8];
    NX.forEach((x) => NZ.forEach((z) => this.NODES.push(new THREE.Vector2(x, z))));
    const nid = (i: number, j: number) => i * NZ.length + j;
    NX.forEach((_, i) => this.EDGES.push([nid(i, 0), nid(i, 1)]));
    NZ.forEach((_, j) => {
      for (let i = 0; i < NX.length - 1; i++) this.EDGES.push([nid(i, j), nid(i + 1, j)]);
    });

    this.setupXR();
    this.bindInput();

    this.newList();
    this.renderList();
    this.drawStatus();
    this.s.ceiling.visible = false;
    this.cart.visible = false;
  }

  // =========================================================================
  // Helpers
  // =========================================================================
  private uiTex(icon: string, c1: string, c2: string) {
    return this.s.canvasTex(128, 128, (g) => {
      const gr = g.createRadialGradient(45, 40, 6, 64, 64, 60);
      gr.addColorStop(0, c1);
      gr.addColorStop(1, c2);
      g.fillStyle = "#fff";
      g.beginPath();
      g.arc(64, 64, 63, 0, TAU);
      g.fill();
      g.fillStyle = gr;
      g.beginPath();
      g.arc(64, 64, 56, 0, TAU);
      g.fill();
      g.font = '62px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = "#fff";
      g.fillText(icon, 64, 70);
    });
  }
  private uiButton(icon: string, label: string, c1: string, c2: string, x: number, y: number, z: number, action: () => void, r = 0.045, ry = 0, rx = -0.55) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(r, 32), new THREE.MeshBasicMaterial({ map: this.uiTex(icon, c1, c2), transparent: true, toneMapped: false })) as unknown as UiMesh;
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, 0, "YXZ");
    m.userData = { action, label, ui: true, r };
    this.xrUi.add(m);
    this.uiMeshes.push(m);
    return m;
  }
  private fmtTime(sec: number) {
    const s = Math.max(0, Math.ceil(sec));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }

  private drawStatus() {
    const c = this.statusTex.userData.canvas;
    const g = c.getContext("2d")!;
    const w = c.width;
    const h = c.height;
    g.clearRect(0, 0, w, h);
    g.fillStyle = "rgba(14,24,20,.88)";
    this.s.rrect(g, 0, 0, w, h, 28);
    g.fill();
    g.strokeStyle = "#2fb24a";
    g.lineWidth = 6;
    this.s.rrect(g, 3, 3, w - 6, h - 6, 26);
    g.stroke();
    g.textBaseline = "middle";
    g.fillStyle = this.timeLeft < 20 ? "#ff5a5a" : "#5ef08a";
    g.font = "900 64px Arial Black, Impact, sans-serif";
    g.textAlign = "left";
    g.fillText(this.fmtTime(this.timeLeft), 26, 60);
    const found = this.list.filter((l) => l.done).length;
    g.textAlign = "right";
    g.fillStyle = "#7fc4ff";
    g.font = "bold 34px Arial";
    g.fillText(`Items ${found}/${this.list.length}`, w - 24, 44);
    g.fillStyle = this.total > this.budget + 1e-6 ? "#ff5a5a" : "#ffffff";
    g.font = "bold 30px Arial";
    g.fillText(`${money(this.total)} / ${money(this.budget)}`, w - 24, 86);
    g.fillStyle = "#fff";
    g.textAlign = "left";
    g.font = "bold 28px Arial";
    const msg = this.vrMsgT > 0 ? this.vrMsg : this.auto.on ? "🤖 Autopilot shopping…" : "Trigger: grab · Stick: push/turn";
    const words = msg.split(" ");
    let line = "";
    let y = 150;
    for (const wd of words) {
      const t = line ? line + " " + wd : wd;
      if (g.measureText(t).width > w - 50) {
        g.fillText(line, 26, y);
        line = wd;
        y += 38;
        if (y > 230) break;
      } else line = t;
    }
    if (y <= 230) g.fillText(line, 26, y);
    this.statusTex.needsUpdate = true;
  }

  private drawBoard(title: string, stars: number, rows: [string, string, string?][], footer: string) {
    const c = this.boardTex.userData.canvas;
    const g = c.getContext("2d")!;
    const w = c.width;
    const h = c.height;
    g.fillStyle = "#ffffff";
    this.s.rrect(g, 0, 0, w, h, 30);
    g.fill();
    g.fillStyle = "#1f9d3a";
    g.fillRect(0, 0, w, 90);
    g.fillStyle = "#fff";
    g.font = "900 50px Arial Black, Impact";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(title, w / 2, 48);
    g.fillStyle = "#f2a20b";
    g.font = "60px sans-serif";
    g.fillText("★".repeat(stars) + "☆".repeat(3 - stars), w / 2, 140);
    g.textAlign = "left";
    g.font = 'bold 26px "Courier New", monospace';
    rows.slice(0, 10).forEach((r, i) => {
      g.fillStyle = r[2] || "#222";
      g.fillText(r[0], 50, 200 + i * 33);
      g.textAlign = "right";
      g.fillText(r[1], w - 50, 200 + i * 33);
      g.textAlign = "left";
    });
    g.fillStyle = "#6d28d9";
    g.font = "bold 30px Arial";
    g.textAlign = "center";
    g.fillText(footer, w / 2, h - 36);
    this.boardTex.needsUpdate = true;
  }

  private drawClip() {
    const c = this.clipTex.userData.canvas;
    const g = c.getContext("2d")!;
    const w = c.width;
    const h = c.height;
    g.fillStyle = "#fffef6";
    g.fillRect(0, 0, w, h);
    g.strokeStyle = "#a9c5ec";
    g.lineWidth = 2;
    for (let y = 70; y < h; y += 34) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(w, y);
      g.stroke();
    }
    g.strokeStyle = "#f28b8b";
    g.beginPath();
    g.moveTo(30, 0);
    g.lineTo(30, h);
    g.stroke();
    g.fillStyle = "#e3262b";
    g.font = "900 30px Impact, Arial Black";
    g.textAlign = "center";
    g.fillText("SHOPPING LIST", w / 2 + 10, 48);
    g.textAlign = "left";
    this.list.forEach((l, i) => {
      const y = 64 + i * 34;
      g.fillStyle = l.done ? "#7a9b80" : "#1638b8";
      g.font = 'italic bold 23px "Comic Sans MS", cursive';
      g.fillText(`${i + 1}- ${CATALOG[l.key].name}`, 38, y);
      if (l.done) {
        g.strokeStyle = "#2a8a3a";
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(36, y - 8);
        g.lineTo(240, y - 8);
        g.stroke();
      }
    });
    g.fillStyle = "#14a03c";
    g.font = 'bold 20px "Comic Sans MS"';
    g.fillText("Money limit: " + money(this.budget), 40, h - 16);
    this.clipTex.needsUpdate = true;
  }

  // =========================================================================
  // Game state + HUD
  // =========================================================================
  private newList() {
    const secs: Record<string, ProductKey[]> = {};
    (Object.entries(CATALOG) as [ProductKey, (typeof CATALOG)[ProductKey]][]).forEach(([k, v]) => (secs[v.sec] ||= []).push(k));
    const names = Object.keys(secs)
      .sort(() => Math.random() - 0.5)
      .slice(0, 6);
    this.list = names.map((sec) => ({ key: pick(secs[sec]), done: false }));
    const sum = this.list.reduce((a, l) => a + CATALOG[l.key].price, 0);
    this.budget = Math.max(15, Math.ceil((sum * 1.3) / 5) * 5);
  }
  private renderList() {
    const found = this.list.filter((l) => l.done).length;
    this.ui.list(
      this.list.map((l) => ({ ...l })),
      this.locKey,
      this.budget,
      `${this.cartItems.length} · ${found}/${this.list.length}`,
      money(this.total),
      this.total > this.budget + 1e-6,
    );
    this.drawClip();
    this.statusT = 0;
  }
  private nearestInstance(key: ProductKey) {
    let best: Pickable | null = null;
    let bd = 1e9;
    const p = new THREE.Vector2(this.rig.position.x, this.rig.position.z);
    for (const r of this.s.itemsByKey[key] as Pickable[]) {
      const d = r.userData.stand.distanceTo(p) + r.userData.stand.distanceTo(new THREE.Vector2(r.position.x, r.position.z));
      if (d < bd) {
        bd = d;
        best = r;
      }
    }
    return best;
  }
  locate(key: ProductKey) {
    if (this.state !== "playing") return;
    this.locKey = key;
    this.showMarker(this.nearestInstance(key));
    this.toast(`${CATALOG[key].icon} ${CATALOG[key].name} — follow the green arrow (${CATALOG[key].sec})`);
    this.renderList();
  }
  private showMarker(root: Pickable | null) {
    if (!root) {
      this.marker.visible = this.mring.visible = false;
      return;
    }
    this.marker.visible = this.mring.visible = true;
    this.marker.position.set(root.position.x, 0, root.position.z);
    this.markerBase = Math.max(root.position.y + 0.7, 2.55);
    this.mring.position.set(root.userData.stand.x, 0.015, root.userData.stand.y);
  }
  private toast(msg: string, kind: ToastKind = "") {
    this.ui.toast(msg, kind);
    this.vrMsg = msg;
    this.vrMsgT = 3;
    this.statusT = 0;
  }

  /* audio */
  initAudio() {
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.actx = this.actx || new Ctx();
      void this.actx.resume();
    } catch {
      /* audio unavailable */
    }
  }
  private sfx(type: "pop" | "scan" | "err" | "tele" | "click" | "win" | "lose") {
    const actx = this.actx;
    if (!actx || this.muted) return;
    const t = actx.currentTime;
    const play = (f0: number, f1: number, dur: number, wave: OscillatorType, vol: number, delay = 0) => {
      const o = actx.createOscillator();
      const g = actx.createGain();
      o.type = wave;
      o.connect(g);
      g.connect(actx.destination);
      o.frequency.setValueAtTime(f0, t + delay);
      o.frequency.exponentialRampToValueAtTime(f1, t + delay + dur);
      g.gain.setValueAtTime(0.0001, t + delay);
      g.gain.exponentialRampToValueAtTime(vol, t + delay + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + delay + dur);
      o.start(t + delay);
      o.stop(t + delay + dur + 0.03);
    };
    if (type === "pop") play(520, 980, 0.12, "sine", 0.18);
    else if (type === "scan") play(1650, 1650, 0.09, "square", 0.05);
    else if (type === "err") play(220, 150, 0.2, "sawtooth", 0.08);
    else if (type === "tele") play(300, 1100, 0.25, "sine", 0.12);
    else if (type === "click") play(900, 700, 0.05, "sine", 0.1);
    else if (type === "win") [523, 659, 784, 1046].forEach((f, i) => play(f, f, 0.22, "triangle", 0.15, i * 0.12));
    else if (type === "lose") [392, 330, 262].forEach((f, i) => play(f, f * 0.98, 0.3, "triangle", 0.14, i * 0.18));
  }
  private buzz(hand: XRHand | undefined, v = 0.4, ms = 40) {
    try {
      const act = hand?.source?.gamepad?.hapticActuators?.[0] as unknown as { pulse?: (v: number, ms: number) => void } | undefined;
      act?.pulse?.(v, ms);
    } catch {
      /* no haptics */
    }
  }

  /* tweens */
  private tween(dur: number, fn: (k: number) => void, done?: (() => void) | null, delay = 0) {
    this.tweens.push({ t: -delay, dur, fn, done });
  }
  private runTweens(dt: number) {
    for (let i = this.tweens.length - 1; i >= 0; i--) {
      const tw = this.tweens[i];
      tw.t += dt;
      if (tw.t < 0) continue;
      const k = Math.min(1, tw.t / tw.dur);
      tw.fn(k);
      if (k >= 1) {
        this.tweens.splice(i, 1);
        tw.done?.();
      }
    }
  }

  // =========================================================================
  // Cart actions
  // =========================================================================
  private slotPos(i: number) {
    const col = i % 3;
    const row = Math.floor(i / 3) % 4;
    const layer = Math.floor(i / 12);
    return new THREE.Vector3(-0.15 + col * 0.15, 0.515 + layer * 0.17, -0.33 + row * 0.2);
  }
  private tryPick(root: Pickable) {
    const key = root.userData.key;
    const c = CATALOG[key];
    const d = Math.hypot(root.position.x - this.rig.position.x, root.position.z - this.rig.position.z);
    if (d > 4.3) {
      this.toast(`Push your cart closer to grab the ${c.name}`, "bad");
      this.sfx("err");
      return false;
    }
    const obj = this.s.B[key]();
    root.getWorldPosition(obj.position);
    obj.rotation.y = root.rotation.y;
    this.scene.add(obj);
    const slot = this.slotPos(this.cartItems.length);
    const from = obj.position.clone();
    const r0 = obj.rotation.y;
    const r1 = rand(-1, 1);
    const entry: CartItem = { key, obj, landed: false };
    this.cartItems.push(entry);
    if (this.grabHands && !this.inXR) {
      // The shelf copy stays put until the hand lifts it, then the shelf restocks.
      root.userData.restock = -1e9;
      root.scale.setScalar(0.001);
      this.startApproach(obj.position);
      this.grabHands.grab({
        obj,
        slot,
        yaw: r1,
        onLift: () => (root.userData.restock = 0),
        onLanded: () => (entry.landed = true),
      });
    } else {
    root.userData.restock = 0;
    this.tween(
      0.75,
      (k) => {
        const e = ease(k);
        const to = this.cart.localToWorld(slot.clone());
        const ctrl = from.clone().lerp(to, 0.5);
        ctrl.y = Math.max(from.y, to.y) + 0.7;
        const a = from.clone().lerp(ctrl, e);
        const b = ctrl.clone().lerp(to, e);
        obj.position.copy(a.lerp(b, e));
        obj.rotation.y = r0 + (r1 + this.rig.rotation.y - r0) * e;
        obj.rotation.x = Math.sin(e * Math.PI) * 0.8;
      },
      () => {
        this.cart.add(obj);
        obj.position.copy(slot);
        obj.rotation.set(0, r1, 0);
        entry.landed = true;
      },
    );
    }
    this.commitPurchase(key);
    return true;
  }

  /** Charge for a product that went into the cart, tick the list, toasts. */
  private commitPurchase(key: ProductKey) {
    const c = CATALOG[key];
    this.total += c.price;
    const li = this.list.find((l) => l.key === key && !l.done);
    if (li) {
      li.done = true;
      this.toast(`✔ ${c.icon} ${c.name} added  (+${money(c.price)})`, "good");
      if (this.locKey === key) {
        this.locKey = null;
        this.showMarker(null);
      }
      if (this.list.every((l) => l.done)) setTimeout(() => this.state === "playing" && this.toast("🎉 List complete! Head to the checkout ✔", "good"), 1300);
    } else this.toast(`${c.icon} ${c.name} is not on your list (+${money(c.price)})`, "bad");
    if (this.total > this.budget + 1e-6) setTimeout(() => this.toast("⚠️ Over the money limit! Put something back with ↩️", "bad"), 900);
    this.sfx("pop");
    this.renderList();
  }
  /** Roll the cart toward `p` (world) until it is within arm's reach, stopping at shelves. */
  private startApproach(p: THREE.Vector3) {
    const REACH = 1.0;
    const rx = this.rig.position.x;
    const rz = this.rig.position.z;
    const dx = p.x - rx;
    const dz = p.z - rz;
    const d = Math.hypot(dx, dz);
    if (d <= REACH) return;
    let tx = rx;
    let tz = rz;
    const total = d - REACH;
    for (let i = 1; i <= 40; i++) {
      const sx = rx + (dx / d) * ((total * i) / 40);
      const sz = rz + (dz / d) * ((total * i) / 40);
      if (this.blocked(sx, sz, this.player.yaw)) break;
      tx = sx;
      tz = sz;
    }
    const moved = Math.hypot(tx - rx, tz - rz);
    if (moved < 0.05) return;
    this.approach = { fx: rx, fz: rz, tx, tz, t: 0, dur: clamp(0.3 + moved * 0.2, 0.3, 0.65) };
  }
  private updateApproach(dt: number) {
    const a = this.approach;
    if (!a) return;
    a.t += dt;
    const k = clamp(a.t / a.dur, 0, 1);
    const e = k * k * k * (k * (k * 6 - 15) + 10);
    this.rig.position.x = a.fx + (a.tx - a.fx) * e;
    this.rig.position.z = a.fz + (a.tz - a.fz) * e;
    this.player.vel = 0;
    // a gentle walking bob while rolling up
    this.player.bob += dt * 2.4 * Math.sin(k * Math.PI);
    if (k >= 1) this.approach = null;
  }

  undoLast() {
    if (this.state !== "playing" || !this.cartItems.length) {
      this.toast("Your cart is empty");
      return;
    }
    const e = this.cartItems[this.cartItems.length - 1];
    if (!e.landed) return;
    this.cartItems.pop();
    this.total -= CATALOG[e.key].price;
    if (this.total < 1e-6) this.total = 0;
    if (!this.cartItems.some((x) => x.key === e.key)) {
      const l = this.list.find((l) => l.key === e.key && l.done);
      if (l) l.done = false;
    }
    const obj = e.obj;
    const p = new THREE.Vector3();
    obj.getWorldPosition(p);
    this.cart.remove(obj);
    obj.position.copy(p);
    this.scene.add(obj);
    this.tween(
      0.4,
      (k) => {
        obj.position.y = p.y + k * 0.5;
        obj.scale.setScalar(Math.max(0.001, 1 - k));
      },
      () => this.scene.remove(obj),
    );
    this.toast(`↩️ Put back ${CATALOG[e.key].name} (−${money(CATALOG[e.key].price)})`);
    this.sfx("tele");
    this.renderList();
  }

  // =========================================================================
  // Movement / collision
  // =========================================================================
  private fwd(yaw: number) {
    return new THREE.Vector2(-Math.sin(yaw), -Math.cos(yaw));
  }
  private blocked(px: number, pz: number, yaw: number) {
    const f = this.fwd(yaw);
    const pts: [number, number, number][] = [
      [px, pz, 0.3],
      [px + f.x * 0.8, pz + f.y * 0.8, 0.4],
      [px + f.x * 1.3, pz + f.y * 1.3, 0.3],
    ];
    for (const [x, z, r] of pts) {
      if (x < -19.8 + r || x > 19.8 - r || z < -15.4 + r || z > 15.3 - r) return true;
      for (const o of this.s.obstacles) if (x > o.minX - r && x < o.maxX + r && z > o.minZ - r && z < o.maxZ + r) return true;
      for (const n of this.npcs) if (Math.hypot(n.g.position.x - x, n.g.position.z - z) < r + 0.25) return true;
    }
    return false;
  }
  private setYaw(y: number) {
    if (!this.blocked(this.rig.position.x, this.rig.position.z, y) || this.blocked(this.rig.position.x, this.rig.position.z, this.player.yaw)) this.player.yaw = y;
  }
  private manualMove(dt: number) {
    // Keyboard works in VR too. A thumbstick replaces (doesn't add to) the keyboard below,
    // so with the headset emulator's key mapping nothing counts twice.
    const k = (n: string) => this.keys[n];
    const dp = this.dpad;
    let f = (k("w") || k("arrowup") || dp.up ? 1 : 0) - (k("s") || k("arrowdown") || dp.down ? 1 : 0);
    let t = (k("a") || k("arrowleft") || dp.left ? 1 : 0) - (k("d") || k("arrowright") || dp.right ? 1 : 0);
    /* XR thumbsticks: left = push + smooth turn, right = snap turn (and push if left is idle) */
    const dz = (v: number) => (Math.abs(v) < 0.18 ? 0 : v);
    const xin = this.xin;
    if (dz(xin.ly) || dz(xin.ry)) f = -(dz(xin.ly) || dz(xin.ry));
    if (dz(xin.lx)) t = -dz(xin.lx) * 0.8;
    xin.snapCD -= dt;
    if (Math.abs(xin.rx) > 0.7 && xin.snapCD <= 0) {
      this.setYaw(this.player.yaw - (Math.sign(xin.rx) * Math.PI) / 6);
      xin.snapCD = 0.35;
    }
    const g = this.drive;
    if (g && g.holding && !f && !t) {
      // pushing the cart with your hands (VR+)
      if (g.turn) this.setYaw(this.player.yaw + g.turn * 1.2 * dt);
      if (g.rate === Infinity) this.player.vel = 0;
      else this.player.vel += (g.speed - this.player.vel) * Math.min(1, dt * g.rate);
    } else {
      if (t) this.setYaw(this.player.yaw + t * 1.9 * dt);
      const target = f * (k("shift") ? 5.2 : 3.2) * (f < 0 ? 0.6 : 1);
      this.player.vel += (target - this.player.vel) * Math.min(1, dt * 5);
    }
    if (Math.abs(this.player.vel) > 0.001) {
      const v = this.fwd(this.player.yaw).multiplyScalar(this.player.vel * dt);
      const x = this.rig.position.x;
      const z = this.rig.position.z;
      const was = this.blocked(x, z, this.player.yaw);
      if (was || !this.blocked(x + v.x, z + v.y, this.player.yaw)) {
        this.rig.position.x += v.x;
        this.rig.position.z += v.y;
      } else if (!this.blocked(x + v.x, z, this.player.yaw)) this.rig.position.x += v.x;
      else if (!this.blocked(x, z + v.y, this.player.yaw)) this.rig.position.z += v.y;
      else this.player.vel *= 0.3;
    }
  }

  // =========================================================================
  // Autopilot
  // =========================================================================
  private closestOnSeg(p: THREE.Vector2, a: THREE.Vector2, b: THREE.Vector2) {
    const ab = b.clone().sub(a);
    const t = clamp(p.clone().sub(a).dot(ab) / ab.lengthSq(), 0, 1);
    return a.clone().addScaledVector(ab, t);
  }
  private snap(p: THREE.Vector2) {
    let best: { d: number; q: THREE.Vector2; k: number } | null = null;
    this.EDGES.forEach((e, k) => {
      const q = this.closestOnSeg(p, this.NODES[e[0]], this.NODES[e[1]]);
      const d = q.distanceTo(p);
      if (!best || d < best.d) best = { d, q, k };
    });
    return best!;
  }
  private planPath(from: THREE.Vector2, to: THREE.Vector2) {
    const s = this.snap(from);
    const t = this.snap(to);
    const N = this.NODES.length;
    const S = N;
    const T = N + 1;
    const pts = [...this.NODES, s.q, t.q];
    const adj: [number, number][][] = Array.from({ length: N + 2 }, () => []);
    const link = (a: number, b: number) => {
      const w = pts[a].distanceTo(pts[b]);
      adj[a].push([b, w]);
      adj[b].push([a, w]);
    };
    this.EDGES.forEach((e) => link(e[0], e[1]));
    link(S, this.EDGES[s.k][0]);
    link(S, this.EDGES[s.k][1]);
    link(T, this.EDGES[t.k][0]);
    link(T, this.EDGES[t.k][1]);
    if (s.k === t.k) link(S, T);
    const dist = Array(N + 2).fill(Infinity);
    const prev = Array(N + 2).fill(-1);
    const done = Array(N + 2).fill(false);
    dist[S] = 0;
    for (;;) {
      let u = -1;
      for (let i = 0; i < N + 2; i++) if (!done[i] && (u < 0 || dist[i] < dist[u])) u = i;
      if (u < 0 || dist[u] === Infinity) break;
      done[u] = true;
      if (u === T) break;
      for (const [v, w] of adj[u])
        if (dist[u] + w < dist[v]) {
          dist[v] = dist[u] + w;
          prev[v] = u;
        }
    }
    const out: THREE.Vector2[] = [];
    for (let u = T; u !== -1; u = prev[u]) out.unshift(pts[u].clone());
    if (to.distanceTo(out[out.length - 1]) > 0.05) out.push(to.clone());
    return out.filter((p, i) => i === 0 || p.distanceTo(out[i - 1]) > 0.05);
  }
  private startAuto(onlyCheckout = false) {
    if (this.state !== "playing") return;
    this.auto.on = true;
    this.auto.onlyCheckout = onlyCheckout;
    this.ui.autoBadge(onlyCheckout ? "🧾 Driving to checkout · press any key to drive" : "🤖 AUTOPILOT · press any key to drive");
    this.ui.autoOn(!onlyCheckout);
    this.autoNext();
  }
  stopAuto() {
    if (!this.auto.on) return;
    this.auto.on = false;
    this.auto.phase = "idle";
    this.ui.autoBadge(null);
    this.ui.autoOn(false);
    if (!this.locKey) this.showMarker(null);
  }
  toggleAuto() {
    if (this.state !== "playing") return;
    if (this.auto.on && !this.auto.onlyCheckout) {
      this.stopAuto();
      this.toast("🕹️ You are driving");
    } else {
      this.startAuto(false);
      this.toast("🤖 Autopilot on");
    }
  }
  private autoNext() {
    const pos = new THREE.Vector2(this.rig.position.x, this.rig.position.z);
    const remaining = this.list.filter((l) => !l.done);
    if (remaining.length && !this.auto.onlyCheckout) {
      let best: Pickable | null = null;
      let bd = 1e9;
      for (const l of remaining)
        for (const r of this.s.itemsByKey[l.key] as Pickable[]) {
          const d = r.userData.stand.distanceTo(pos);
          if (d < bd) {
            bd = d;
            best = r;
          }
        }
      this.auto.target = best;
      this.auto.goal = "item";
      this.auto.path = this.planPath(pos, best!.userData.stand);
      this.auto.phase = "drive";
      this.showMarker(best);
    } else {
      this.auto.goal = "checkout";
      this.auto.target = null;
      this.showMarker(null);
      this.auto.path = [...this.planPath(pos, new THREE.Vector2(8, 4)), new THREE.Vector2(8.9, 5.6), new THREE.Vector2(8.9, 8.3)];
      this.auto.phase = "drive";
    }
  }
  private autoUpdate(dt: number) {
    const a = this.auto;
    if (!this.inXR) this.head.yaw += (0 - this.head.yaw) * Math.min(1, dt * 2);
    if (a.phase === "drive") {
      const wp = a.path[0];
      if (!wp) {
        a.phase = "face";
        return;
      }
      const dx = wp.x - this.rig.position.x;
      const dz = wp.y - this.rig.position.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.08) {
        a.path.shift();
        return;
      }
      const want = Math.atan2(-dx, -dz);
      const ad = angDiff(this.player.yaw, want);
      this.player.yaw += ad * Math.min(1, dt * 4.5);
      const speed = Math.abs(ad) > 1.0 ? 0.35 : (this.inXR ? 2.4 : 3.4) * (1 - Math.abs(ad) * 0.55) * Math.min(1, d / 0.8 + 0.35);
      this.player.vel = speed;
      const step = Math.min(d, speed * dt);
      this.rig.position.x += (dx / d) * step;
      this.rig.position.z += (dz / d) * step;
      if (!this.inXR) this.head.pitch += (-0.3 - this.head.pitch) * Math.min(1, dt * 2);
    } else if (a.phase === "face") {
      this.player.vel = 0;
      const want = a.goal === "item" ? Math.atan2(-(a.target!.position.x - this.rig.position.x), -(a.target!.position.z - this.rig.position.z)) : Math.PI;
      const ad = angDiff(this.player.yaw, want);
      this.player.yaw += ad * Math.min(1, dt * 5);
      if (a.goal === "item" && !this.inXR) {
        const hd = Math.hypot(a.target!.position.x - this.rig.position.x, a.target!.position.z - this.rig.position.z);
        const wantPitch = clamp(Math.atan2(a.target!.position.y - 1.6, hd - 0.3) - 0.05, -0.8, 0.2);
        this.head.pitch += (wantPitch - this.head.pitch) * Math.min(1, dt * 4);
      }
      if (Math.abs(ad) < 0.04) {
        a.phase = "grab";
        a.wait = 0.45;
      }
    } else if (a.phase === "grab") {
      a.wait -= dt;
      if (a.wait <= 0) {
        if (a.goal === "item") {
          this.tryPick(a.target!);
          a.phase = "after";
          a.wait = 0.75;
        } else {
          this.stopAuto();
          this.startScan();
        }
      }
    } else if (a.phase === "after") {
      a.wait -= dt;
      if (a.wait <= 0 && !this.grabHands?.busy) this.autoNext();
    }
  }

  // =========================================================================
  // Checkout scanning + results
  // =========================================================================
  private inCheckoutZone() {
    const x = this.rig.position.x;
    const z = this.rig.position.z;
    return x > 8.2 && x < 9.6 && z > 7.0 && z < 10.4;
  }
  private startScan() {
    if (this.state !== "playing") return;
    if (!this.cartItems.length) {
      this.toast("Your cart is empty — grab some items first!", "bad");
      this.sfx("err");
      return;
    }
    this.state = "checkout";
    this.stopAuto();
    this.scanning = true;
    this.player.vel = 0;
    this.showMarker(null);
    this.toast("🧾 Scanning your items…");
    const belt0 = new THREE.Vector3(9.98, 0.94, 7.4);
    const scan = new THREE.Vector3(9.98, 0.94, 8.95);
    const bag = new THREE.Vector3(9.98, 0.94, 9.7);
    const items = this.cartItems.slice();
    items.forEach((e, i) => {
      const d0 = i * 0.55;
      this.tween(
        0.4,
        (k) => {
          if (!e._started) {
            e._started = true;
            const p = new THREE.Vector3();
            e.obj.getWorldPosition(p);
            this.cart.remove(e.obj);
            e.obj.position.copy(p);
            this.scene.add(e.obj);
            e._from = p;
          }
          const ee = ease(k);
          const c = e._from!.clone().lerp(belt0, 0.5);
          c.y += 0.5;
          const a = e._from!.clone().lerp(c, ee);
          const b = c.clone().lerp(belt0, ee);
          e.obj.position.copy(a.lerp(b, ee));
        },
        null,
        d0,
      );
      this.tween(
        0.35,
        (k) => e.obj.position.lerpVectors(belt0, scan, k),
        () => {
          this.sfx("scan");
          this.buzz(this.hands[1], 0.2, 20);
        },
        d0 + 0.4,
      );
      this.tween(
        0.35,
        (k) => {
          e.obj.position.lerpVectors(scan, bag, k);
          e.obj.scale.setScalar(Math.max(0.001, 1 - k * 0.85));
        },
        () => this.scene.remove(e.obj),
        d0 + 0.75,
      );
    });
    setTimeout(
      () => {
        this.scanning = false;
        this.finish(false);
      },
      (items.length * 0.55 + 1.4) * 1000,
    );
  }
  private finish(timeUp: boolean) {
    this.state = "done";
    this.stopAuto();
    const found = this.list.filter((l) => l.done).length;
    const within = this.total <= this.budget + 1e-6;
    let stars = 0;
    if (!timeUp) {
      if (found === this.list.length) stars = within ? 3 : 2;
      else if (found >= this.list.length / 2) stars = 1;
    }
    this.sfx(stars >= 2 ? "win" : "lose");
    const counts: Partial<Record<ProductKey, number>> = {};
    this.cartItems.forEach((e) => (counts[e.key] = (counts[e.key] || 0) + 1));
    const entries = Object.entries(counts) as [ProductKey, number][];
    const rows: ResultsData["rows"] = entries.map(([k, n]) => ({
      label: `${CATALOG[k].icon} ${n}× ${CATALOG[k].name}${this.list.some((l) => l.key === k) ? "" : " (extra)"}`,
      amount: money(CATALOG[k].price * n),
    }));
    this.list.filter((l) => !l.done).forEach((l) => rows.push({ label: `✗ missing: ${CATALOG[l.key].name}`, amount: "", miss: true }));
    const title = timeUp ? "⏰ Time's up!" : stars === 3 ? "🏆 Perfect shop!" : stars === 2 ? "🛒 Nice shopping!" : "🧾 Checkout done";
    this.ui.results({
      title,
      stars,
      found,
      listLen: this.list.length,
      timeLeft: this.fmtTime(this.timeLeft),
      rows,
      total: money(this.total),
      budget: money(this.budget),
      within,
    });
    /* in-headset receipt board */
    const vrRows: [string, string, string?][] = entries.map(([k, n]) => [`${n}x ${CATALOG[k].name}`, money(CATALOG[k].price * n)]);
    this.list.filter((l) => !l.done).forEach((l) => vrRows.push([`x missing: ${CATALOG[l.key].name}`, "", "#c22"]));
    vrRows.push(["TOTAL", money(this.total), "#000"], ["Money limit", money(this.budget) + (within ? " ✓" : " over"), within ? "#14a03c" : "#c22"]);
    this.drawBoard(timeUp ? "Time's up!" : `Found ${found}/${this.list.length} items`, stars, vrRows, "▶ Point & pull trigger here to shop again");
    this.board.visible = this.inXR;
  }
  resetGame(demo: boolean) {
    this.grabHands?.reset();
    this.hands.forEach((h) => this.releaseHeld(h, true));
    this.physics.clear();
    this.endTalk();
    this.approach = null;
    this.cartItems.forEach((e) => e.obj.parent?.remove(e.obj));
    this.cartItems = [];
    this.total = 0;
    this.timeLeft = TIME_LIMIT;
    this.locKey = null;
    this.showMarker(null);
    this.newList();
    this.renderList();
    this.rig.position.set(START.x, 0, START.z);
    this.player.yaw = START.yaw;
    this.player.vel = 0;
    if (!this.inXR) this.head.pitch = -0.3;
    this.ui.results(null);
    this.board.visible = false;
    this.state = "playing";
    if (demo) setTimeout(() => this.startAuto(false), 500);
    this.toast("🛒 New shopping list — happy shopping!", "good");
  }

  // =========================================================================
  // Teleport + toolbar actions
  // =========================================================================
  teleport(sec: Section) {
    if (this.state !== "playing" || this.teleporting) return;
    this.stopAuto();
    this.sfx("tele");
    const go = () => {
      this.rig.position.set(sec.x, 0, sec.z);
      this.player.yaw = sec.yaw;
      this.player.vel = 0;
      if (!this.inXR) {
        this.head.pitch = -0.28;
        this.head.yaw = 0;
      }
      this.toast(`${sec.icon} ${sec.name}`);
    };
    if (this.inXR) return go();
    this.teleporting = true;
    this.ui.fade(true);
    setTimeout(() => {
      go();
      this.ui.fade(false);
      this.teleporting = false;
    }, 230);
  }
  goCheckout() {
    if (this.state !== "playing") return;
    if (this.inCheckoutZone()) this.startScan();
    else if (!this.cartItems.length) {
      this.toast("Your cart is empty — grab some items first!", "bad");
      this.sfx("err");
    } else {
      this.startAuto(true);
      this.toast("🧾 Driving to the checkout…");
    }
  }

  /** On-screen d-pad (touch devices). */
  setDpad(key: string, down: boolean) {
    this.dpad[key] = down;
    if (down) this.stopAuto();
  }

  // =========================================================================
  // Input — desktop / mobile
  // =========================================================================
  private raycastPick(): Pickable | null {
    this.ray.setFromCamera(this.mouse, this.camera);
    const hits = this.ray.intersectObjects(this.s.pickMeshes, false);
    return hits.length ? (hits[0].object.userData.root as Pickable) : null;
  }
  private bindInput() {
    const cvs = this.gl.domElement;
    const setNDC = (e: PointerEvent) => {
      const r = cvs.getBoundingClientRect();
      this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    };
    const down = (e: PointerEvent) => {
      this.drag = { x: e.clientX, y: e.clientY, moved: 0, touch: e.pointerType === "touch" };
      setNDC(e);
      cvs.setPointerCapture?.(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      setNDC(e);
      this.ui.tipPos(e.clientX, e.clientY);
      const d = this.drag;
      if (!d) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      d.moved += Math.abs(dx) + Math.abs(dy);
      // Look around — same feel as A-Frame look-controls (mouse vs touch formulas).
      if (!this.inXR && this.state !== "intro" && !this.trans) {
        if (d.touch) {
          this.head.yaw += ((2 * Math.PI * dx) / cvs.clientWidth) * 0.5;
          this.head.pitch += ((2 * Math.PI * dy) / cvs.clientHeight) * 0.5;
        } else {
          this.head.yaw -= dx * 0.002;
          this.head.pitch -= dy * 0.002;
        }
        this.head.pitch = clamp(this.head.pitch, -Math.PI / 2, Math.PI / 2);
      }
      d.x = e.clientX;
      d.y = e.clientY;
      if (d.moved > 6) this.stopAuto();
    };
    const up = (e: PointerEvent) => {
      if (this.drag && this.drag.moved < 7 && this.dialogue.visible && !this.inXR) {
        setNDC(e);
        this.ray.setFromCamera(this.mouse, this.camera);
        const hit = this.ray.intersectObjects(this.dialogue.choiceMeshes.filter((m) => m.visible), false)[0];
        if (hit) {
          (hit.object as ChoiceMesh).userData.action();
          this.drag = null;
          return;
        }
      }
      if (this.drag && this.drag.moved < 7 && this.state === "playing" && !this.inXR) {
        setNDC(e);
        const h = this.raycastPick();
        if (h) {
          this.stopAuto();
          this.tryPick(h);
        }
      }
      this.drag = null;
    };
    const leave = () => this.mouse.set(9, 9);
    const keydown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      this.keys[k] = true;
      if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) e.preventDefault();
      if (this.state !== "playing") return;
      if (this.dialogue.visible && ["1", "2", "3"].includes(k)) {
        const m = this.dialogue.choiceMeshes[Number(k) - 1];
        if (m.visible) m.userData.action();
        return;
      }
      if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) this.stopAuto();
      // Every key also works inside VR (e.g. testing with the headset emulator).
      if (k === "l") {
        if (this.inXR) this.clip.visible = !this.clip.visible;
        else this.ui.toggleList();
      }
      if (k === "p") this.toggleAuto();
      if (k === "c") this.goCheckout();
      if (k === "z" || k === "u") this.undoLast();
      if (k === "g" || k === " ") this.grabLookedAt();
      if (/^[1-9]$/.test(k) && SECTIONS[Number(k) - 1]) this.teleport(SECTIONS[Number(k) - 1]);
      if (k === "h" && this.inXR) this.calibrateHeight(true);
      if (k === "v" && this.inXR) void this.gl.xr.getSession()?.end();
      if (k === "m") {
        this.muted = !this.muted;
        this.toast(this.muted ? "🔇 Sound off" : "🔊 Sound on");
      }
    };
    const keyup = (e: KeyboardEvent) => (this.keys[e.key.toLowerCase()] = false);
    const blur = () => {
      for (const k in this.keys) this.keys[k] = false;
    };
    cvs.addEventListener("pointerdown", down);
    cvs.addEventListener("pointermove", move);
    cvs.addEventListener("pointerup", up);
    cvs.addEventListener("pointerleave", leave);
    window.addEventListener("keydown", keydown);
    window.addEventListener("keyup", keyup);
    window.addEventListener("blur", blur);
    this.cleanup.push(() => {
      cvs.removeEventListener("pointerdown", down);
      cvs.removeEventListener("pointermove", move);
      cvs.removeEventListener("pointerup", up);
      cvs.removeEventListener("pointerleave", leave);
      window.removeEventListener("keydown", keydown);
      window.removeEventListener("keyup", keyup);
      window.removeEventListener("blur", blur);
    });
  }

  // =========================================================================
  // WebXR (VR + AR) — controllers with green laser pointers, like laser-controls
  /** Skin-coloured material for tracked hands (the generic hand model loads pale grey). */
  private handSkin: THREE.MeshStandardMaterial | null = null;
  /** Once each tracked-hand mesh has loaded, give it the skin material. */
  private skinTrackedHands() {
    for (const h of this.hands) {
      if (!h.source?.hand) continue;
      h.hs.traverse((o) => {
        const m = o as THREE.SkinnedMesh;
        if (!m.isSkinnedMesh || m.userData.skinned) return;
        this.handSkin ??= new THREE.MeshStandardMaterial({ color: 0xd9a07f, roughness: 0.6 });
        m.material = this.handSkin;
        m.castShadow = false;
        m.userData.skinned = true;
      });
    }
  }

  // =========================================================================
  // Frame rate in the headset
  // =========================================================================
  /** Static meshes merged away at load (for the stats hook). */
  private mergedAway = 0;
  /** Shelf products drawn instanced (see optimize.ts). */
  private instancer: ProductInstancer | null = null;
  private sun: THREE.DirectionalLight | undefined;
  private xrPerf = { rate: 72, avg: 1 / 72, slow: 0, level: 0, frame: 0 };

  /**
   * Entering VR: ask for a 72 Hz display (the lowest comfortable rate Quest / Pico
   * offer; 60 Hz isn't available and would flicker), a smaller shadow map, and shadows
   * re-rendered every other frame. Everything else is drawn as on desktop minus the
   * post-processing (already off in VR).
   */
  private xrPerfStart() {
    const session = this.gl.xr.getSession() as (XRSession & { supportedFrameRates?: Float32Array; updateTargetFrameRate?: (r: number) => Promise<void> }) | null;
    const rates = session?.supportedFrameRates ? [...session.supportedFrameRates] : [];
    const target = rates.filter((r) => r >= 72).sort((a, b) => a - b)[0] ?? (rates.length ? Math.max(...rates) : 72);
    if (session?.updateTargetFrameRate && rates.length) session.updateTargetFrameRate(target).catch(() => {});
    this.xrPerf = { rate: target, avg: 1 / target, slow: 0, level: 0, frame: 0 };
    const sun = this.sun;
    if (sun) {
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
      sun.shadow.autoUpdate = false;
      sun.shadow.needsUpdate = true;
    }
  }

  private xrPerfEnd() {
    const sun = this.sun;
    if (!sun) return;
    const size = this.coarse ? 1024 : 2048;
    sun.shadow.mapSize.set(size, size);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
    sun.shadow.autoUpdate = true;
    sun.castShadow = true;
  }

  /**
   * Each VR frame: refresh shadows on alternate frames (every 3rd at level 1); if frames
   * still run long for over a second, turn the sun's shadows off (level 2) rather than
   * ever drop below the display's refresh rate.
   */
  private xrPerfFrame(rawDt: number) {
    const p = this.xrPerf;
    p.frame++;
    if (rawDt > 0 && rawDt < 0.5) p.avg += (rawDt - p.avg) * 0.05;
    const budget = 1 / p.rate;
    p.slow = p.avg > budget * 1.12 ? p.slow + rawDt : 0;
    if (p.slow > 1.2 && p.level < 2) {
      p.level++;
      p.slow = 0;
      if (p.level === 2 && this.sun) this.sun.castShadow = false;
    }
    const every = p.level === 0 ? 2 : 3;
    if (this.sun && this.sun.castShadow && p.frame % every === 0) this.sun.shadow.needsUpdate = true;
  }

  // =========================================================================
  private setupXR() {
    const xr = this.gl.xr;
    // Lower detail at the edge of the lenses: cheaper rendering on Quest / Pico.
    xr.setFoveation(1);
    // Real controller and hand models (Meta Quest, Pico, generic hands), self-hosted
    // under /public/xr-profiles so no CDN is needed (CSP stays 'self').
    const controllerModels = new XRControllerModelFactory().setPath(`${import.meta.env.BASE_URL}xr-profiles`);
    const handModels = new XRHandModelFactory().setPath(`${import.meta.env.BASE_URL}xr-profiles/generic-hand/`);
    for (let i = 0; i < 2; i++) {
      const ctrl = xr.getController(i);
      const grip = xr.getControllerGrip(i);
      const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]);
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0x22dd55, transparent: true, opacity: 0.85 }));
      line.scale.z = 4.3;
      ctrl.add(line);
      // Simple stand-in until the real model has loaded (or for unknown controllers).
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.03, 0.1), new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.5 }));
      body.position.z = 0.02;
      grip.add(body);
      const model = controllerModels.createControllerModel(grip);
      grip.add(model);
      const handSpace = xr.getHand(i);
      handSpace.add(handModels.createHandModel(handSpace, "mesh"));
      this.view.add(handSpace);
      const hand: XRHand = { ctrl, grip, hs: handSpace, line, source: null, buttons: [], standIn: body, model, held: null, hist: [], poking: null, pokeCD: 0 };
      ctrl.addEventListener("connected", (e) => {
        hand.source = (e as unknown as { data: XRInputSource }).data;
      });
      ctrl.addEventListener("disconnected", () => {
        hand.source = null;
      });
      ctrl.addEventListener("selectstart", () => this.xrSelect(hand));
      ctrl.addEventListener("selectend", () => this.releaseHeld(hand));
      ctrl.addEventListener("squeezestart", () => this.undoLast());
      this.view.add(ctrl);
      this.view.add(grip);
      ctrl.visible = grip.visible = false;
      this.hands.push(hand);
    }
    const onStart = () => this.onEnterXR();
    const onEnd = () => this.onExitXR();
    xr.addEventListener("sessionstart", onStart);
    xr.addEventListener("sessionend", onEnd);
    this.cleanup.push(() => {
      xr.removeEventListener("sessionstart", onStart);
      xr.removeEventListener("sessionend", onEnd);
    });
  }

  async enterXR(mode: "immersive-vr" | "immersive-ar") {
    const nav = navigator as Navigator & { xr?: XRSystem };
    if (!nav.xr) return;
    this.initAudio();
    try {
      const session = await nav.xr.requestSession(mode, { optionalFeatures: ["local-floor", "bounded-floor", "hand-tracking"] });
      this.inAR = mode === "immersive-ar";
      this.gl.xr.setReferenceSpaceType("local-floor");
      await this.gl.xr.setSession(session);
    } catch (err) {
      this.toast(`Could not start ${mode === "immersive-ar" ? "AR" : "VR"}: ${(err as Error).message}`, "bad");
    }
  }

  private onEnterXR() {
    this.inXR = true;
    this.xrPerfStart();
    this.xrClock = 0;
    this.xrStartMs = performance.now();
    this.heightChecked = false;
    this.ui.xr(true);
    this.xrUi.visible = true;
    (this.cart.userData.hands as THREE.Group).visible = false;
    this.hands.forEach((h) => (h.ctrl.visible = h.grip.visible = true));
    if (this.inAR) {
      this.s.shell.visible = false;
      this.s.ceiling.visible = false;
      this.scene.background = null;
      this.s.arFloor.visible = true;
    }
    if (this.state === "intro" || this.state === "entering") this.startNow(false);
    if (this.state === "done") this.board.visible = true;
    this.toast(this.inAR ? "📱 AR mode — the store is placed around you" : "🥽 VR mode — left stick pushes the cart, trigger grabs", "good");
  }
  private onExitXR() {
    this.inXR = this.inAR = false;
    this.xrPerfEnd();
    this.view.position.y = 0;
    this.gesture.reset();
    this.drive = null;
    this.gripMarks.forEach((m) => (m.visible = false));
    this.hands.forEach((h) => this.releaseHeld(h));
    this.ui.xr(false);
    this.xrUi.visible = false;
    (this.cart.userData.hands as THREE.Group).visible = true;
    this.board.visible = false;
    this.hands.forEach((h) => (h.ctrl.visible = h.grip.visible = false));
    this.s.shell.visible = true;
    this.s.ceiling.visible = this.state !== "intro";
    this.scene.background = this.s.SKY;
    this.s.arFloor.visible = false;
    for (const k of Object.keys(this.xin) as (keyof typeof this.xin)[]) this.xin[k] = 0;
    this.head.pitch = -0.3;
    this.camera.position.set(0, EYE, 0.3);
  }

  private xrRay = new THREE.Raycaster();
  private xrHit(hand: XRHand): { type: "ui"; obj: UiMesh } | { type: "board" } | { type: "pick"; obj: Pickable } | null {
    if (!hand.ctrl.visible || !hand.source) return null;
    hand.ctrl.updateMatrixWorld();
    const m = hand.ctrl.matrixWorld;
    this.xrRay.ray.origin.setFromMatrixPosition(m);
    this.xrRay.ray.direction.set(0, 0, -1).transformDirection(m);
    this.xrRay.far = 4.3;
    const targets: THREE.Object3D[] = [];
    if (this.xrUi.visible) targets.push(...this.uiMeshes);
    if (this.dialogue.visible) targets.push(...this.dialogue.choiceMeshes.filter((m) => m.visible));
    if (this.board.visible) targets.push(this.board);
    if (this.state === "playing") targets.push(...this.s.pickMeshes);
    const hits = this.xrRay.intersectObjects(targets, false);
    hand.line.scale.z = hits.length ? hits[0].distance : 4.3;
    if (!hits.length) return null;
    const o = hits[0].object;
    if (o.userData.ui) return { type: "ui", obj: o as UiMesh };
    if (o.userData.board) return { type: "board" };
    return { type: "pick", obj: o.userData.root as Pickable };
  }
  private xrSelect(hand: XRHand) {
    this.initAudio();
    if (this.state === "intro" || this.state === "entering") {
      this.startNow(false);
      return;
    }
    if (this.vrPlus && this.state === "playing") {
      // Hands on the cart handle: closing them is gripping, not picking.
      if (this.handOnHandle(hand)) return;
      if (this.tryHandGrab(hand)) return;
    }
    const h = this.xrHit(hand);
    if (!h) return;
    this.buzz(hand, 0.5, 50);
    if (h.type === "ui") {
      this.sfx("click");
      h.obj.userData.action();
    } else if (h.type === "board") this.resetGame(false);
    else if (this.state === "playing") {
      this.stopAuto();
      this.tryPick(h.obj);
    }
  }
  // =========================================================================
  // VR+: seated height, finger presses, hand-pushed cart,
  // grabbing by hand with physics, bump dialogue
  // =========================================================================
  private vA = new THREE.Vector3();
  private vB = new THREE.Vector3();
  private vC = new THREE.Vector3();

  private updateVrPlus(dt: number) {
    this.physics.update(dt);
    this.updateTalk();
    if (!this.inXR) {
      this.drive = null;
      return;
    }
    this.xrClock += dt;
    // A seated (or short) user: once the headset has settled (1.5 s of real time),
    // raise the view to standing eye level.
    if (!this.heightChecked && performance.now() - this.xrStartMs > 1500) {
      this.heightChecked = true;
      if (this.camera.position.y > 0.4 && this.camera.position.y < 1.3) this.calibrateHeight(false);
    }
    this.pokeButtons(dt);
    this.updateDrive(dt);
    // throw velocity history for held products
    for (const h of this.hands) {
      if (!h.held) continue;
      h.hist.push({ p: h.held.obj.getWorldPosition(new THREE.Vector3()), t: this.xrClock });
      while (h.hist.length > 2 && this.xrClock - h.hist[0].t > 0.12) h.hist.shift();
    }
  }

  /** Put the eyes at standing height (EYE) whatever the user's real head height. */
  private calibrateHeight(manual: boolean) {
    if (!this.inXR) return;
    const head = this.camera.position.y; // head height above the real floor (view space)
    if (head < 0.3 || head > 2.4) return;
    this.view.position.y = clamp(EYE - head, -0.6, 1.2);
    this.toast(
      manual ? "📏 Height recalibrated — you now see the store at standing eye level" : "🪑 Seated mode — your view is raised to standing height. Stood up? Press 📏 on the cart.",
      "good",
    );
  }

  /** In-VR buttons pressed with a fingertip (hand tracking) or the tip of a controller. */
  private pokeButtons(dt: number) {
    const targets: UiMesh[] = [];
    if (this.xrUi.visible) targets.push(...this.uiMeshes);
    if (this.dialogue.visible) targets.push(...(this.dialogue.choiceMeshes.filter((m) => m.visible) as unknown as UiMesh[]));
    for (const hand of this.hands) {
      hand.pokeCD -= dt;
      if (!hand.source) continue;
      let tip: THREE.Vector3 | null;
      if (hand.source.hand) tip = jointWorld(hand.hs, "index-finger-tip", this.vA);
      else {
        hand.grip.updateMatrixWorld();
        tip = this.vA.set(0, -0.01, -0.06).applyMatrix4(hand.grip.matrixWorld);
      }
      if (!tip) {
        hand.poking = null;
        continue;
      }
      let touching: UiMesh | null = null;
      for (const m of targets) {
        if (!m.visible || !m.parent?.visible) continue;
        const l = m.worldToLocal(this.vB.copy(tip));
        const u = m.userData;
        const inside = u.r ? Math.hypot(l.x, l.y) < u.r * 1.15 : Math.abs(l.x) < (u.w ?? 0) / 2 && Math.abs(l.y) < (u.h ?? 0) / 2;
        if (inside && l.z < 0.012 && l.z > -0.04) {
          touching = m;
          break;
        }
      }
      if (touching && touching !== hand.poking && hand.pokeCD <= 0) {
        hand.poking = touching;
        hand.pokeCD = 0.4;
        this.sfx("click");
        this.buzz(hand, 0.6, 40);
        touching.scale.setScalar(0.88);
        touching.userData.action();
      } else if (!touching) hand.poking = null;
    }
  }

  private handSample(side: "left" | "right") {
    const h = this.hands.find((x) => x.source?.handedness === side && x.source.hand && !x.held);
    if (!h) return { palm: null, curl: 0 };
    const p = jointWorld(h.hs, "middle-finger-metacarpal", this.vC);
    if (!p) return { palm: null, curl: 0 };
    return { palm: this.cart.worldToLocal(p.clone()), curl: handCurl(h.hs) ?? 0 };
  }

  /** Hand tracking: hold the cart handle and push / pull / steer (see CartGesture). */
  private updateDrive(dt: number) {
    if (this.state !== "playing" || this.auto.on) {
      this.drive = null;
      this.gesture.reset();
      this.gripMarks.forEach((m) => (m.visible = false));
      return;
    }
    const d = (this.drive = this.gesture.update(dt, { l: this.handSample("left"), r: this.handSample("right") }));
    (["l", "r"] as const).forEach((k, i) => {
      const a = d.anchors[k];
      this.gripMarks[i].visible = !!a;
      if (a) this.gripMarks[i].position.set(clamp(a.x, -0.3, 0.3), 1.03, 0.58);
    });
    if (this.gesture.event === "stop") this.toast("✋ Stopped — pull back again to roll the cart backward", "good");
    else if (this.gesture.event === "reverse") this.toast("↩ Rolling backward — push forward to go forward", "good");
    if (this.gesture.changed) {
      this.sfx("click");
      if (d.holding && !this.gestureHintShown) {
        this.gestureHintShown = true;
        this.toast("🛒 Holding the handle — push forward to walk (both hands = faster), pull back to stop (pull back again to reverse), move your hands sideways to steer", "good");
      }
    }
  }

  /** Is this hand on (or right at) the cart handle? */
  private handOnHandle(hand: XRHand) {
    const side = hand.source?.handedness;
    if (side === "left" && this.gesture.isHolding("l")) return true;
    if (side === "right" && this.gesture.isHolding("r")) return true;
    if (!hand.source?.hand) return false;
    const p = jointWorld(hand.hs, "middle-finger-metacarpal", this.vA);
    if (!p) return false;
    const l = this.cart.worldToLocal(p);
    return Math.abs(l.y - 1.07) < 0.15 && l.z > 0.4 && l.z < 0.82 && Math.abs(l.x) < 0.36;
  }

  /** Pinch / trigger right at a product: take it in the hand (shelf products and ones on the floor). */
  private tryHandGrab(hand: XRHand) {
    if (hand.held || !hand.source) return false;
    let pt: THREE.Vector3 | null = null;
    if (hand.source.hand) {
      const a = jointWorld(hand.hs, "index-finger-tip", this.vA);
      const b = jointWorld(hand.hs, "thumb-tip", this.vB);
      if (a && b) pt = a.add(b).multiplyScalar(0.5);
    } else pt = hand.grip.getWorldPosition(this.vA);
    if (!pt) return false;

    let best: { kind: "floor"; obj: THREE.Group } | { kind: "shelf"; root: Pickable } | null = null;
    let bestD = 0.06; // how close (beyond the product's own size) counts as "at" it
    for (const b of this.physics.bodies) {
      const c = b.obj.getWorldPosition(this.vC);
      const d = c.distanceTo(pt) - 0.08;
      if (d < bestD) (bestD = d), (best = { kind: "floor", obj: b.obj as THREE.Group });
    }
    for (const r of this.s.pickables as Pickable[]) {
      if (r.userData.restock < 1) continue;
      let cw = r.userData.cw as { c: THREE.Vector3; r: number } | undefined;
      if (!cw) {
        const box = new THREE.Box3().setFromObject(r);
        cw = { c: box.getCenter(new THREE.Vector3()), r: box.getSize(new THREE.Vector3()).length() / 2 };
        r.userData.cw = cw;
      }
      const d = cw.c.distanceTo(pt) - cw.r * 0.7;
      if (d < bestD) (bestD = d), (best = { kind: "shelf", root: r });
    }
    if (!best) return false;
    this.stopAuto();

    let obj: THREE.Group;
    let key: ProductKey;
    let root: Pickable | null = null;
    if (best.kind === "floor") {
      obj = best.obj;
      this.physics.take(obj);
      obj.scale.setScalar(1);
      key = obj.userData.key as ProductKey;
    } else {
      root = best.root;
      key = root.userData.key;
      obj = this.s.B[key]();
      obj.userData.key = key;
      root.getWorldPosition(obj.position);
      obj.rotation.y = root.rotation.y;
      this.scene.add(obj);
      root.userData.restock = -1e9; // shelf refills once the product has left the hand
      root.scale.setScalar(0.001);
    }
    const holder = hand.source.hand ? ((hand.hs.joints as unknown as Record<string, THREE.Object3D>)["wrist"] ?? hand.hs) : hand.grip;
    holder.updateMatrixWorld(true);
    holder.attach(obj);
    hand.held = { obj, key, root };
    hand.hist = [];
    this.buzz(hand, 0.5, 40);
    this.sfx("click");
    const c = CATALOG[key];
    this.vrMsg = `${c.icon} ${c.name} ${money(c.price)} — let go over your cart to buy it`;
    this.vrMsgT = 1.5;
    this.statusT = 0;
    return true;
  }

  /** Let go of a held product: into the cart if it's over the basket, otherwise it falls. */
  private releaseHeld(hand: XRHand, discard = false) {
    const h = hand.held;
    if (!h) return;
    hand.held = null;
    const obj = h.obj;
    this.scene.attach(obj);
    if (discard || this.state !== "playing") {
      obj.parent?.remove(obj);
      if (h.root) h.root.userData.restock = 0;
      return;
    }
    if (h.root) h.root.userData.restock = 0;
    const lp = this.cart.worldToLocal(obj.getWorldPosition(new THREE.Vector3()));
    const overCart = Math.abs(lp.x) < 0.38 && lp.y > 0.35 && lp.y < 1.45 && lp.z > -0.65 && lp.z < 0.55;
    if (overCart) {
      const slot = this.slotPos(this.cartItems.length);
      const entry: CartItem = { key: h.key, obj, landed: false };
      this.cartItems.push(entry);
      this.cart.attach(obj);
      const from = obj.position.clone();
      const q0 = obj.quaternion.clone();
      const q1 = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rand(-1, 1), 0));
      this.tween(
        0.3,
        (k) => {
          const e = ease(k);
          obj.position.lerpVectors(from, slot, e);
          obj.quaternion.slerpQuaternions(q0, q1, e);
        },
        () => {
          obj.position.copy(slot);
          obj.quaternion.copy(q1);
          entry.landed = true;
        },
      );
      this.commitPurchase(h.key);
      return;
    }
    // Not over the cart: physics. Throw velocity from the last ~0.1 s of hand movement.
    const vel = new THREE.Vector3();
    if (hand.hist.length >= 2) {
      const a = hand.hist[0];
      const b = hand.hist[hand.hist.length - 1];
      if (b.t > a.t) vel.subVectors(b.p, a.p).divideScalar(b.t - a.t);
    }
    this.physics.add(obj, vel, () => obj.parent?.remove(obj));
    this.sfx("err");
    if (!this.dropHintShown) {
      this.dropHintShown = true;
      this.toast("Dropped! It goes back on the shelf. Let go of products over your cart to buy them.", "bad");
    }
  }

  // ---- bumping into shoppers ---------------------------------------------
  private static NPC_NAMES = ["Mr. Patel", "Aisha", "Sofia", "Mr. Okafor", "Emma"];

  /** Did the player's body or cart run into a shopper standing at `p`? */
  private bumped(p: THREE.Vector3) {
    if (Math.abs(this.player.vel) < 0.2) return false;
    const r = this.rig.position;
    const f = this.fwd(this.player.yaw);
    // distance from the person to the line from your body to the cart's nose (1.45 m ahead)
    const t = clamp((p.x - r.x) * f.x + (p.z - r.z) * f.y, 0, 1.45);
    const d = Math.hypot(p.x - (r.x + f.x * t), p.z - (r.z + f.y * t));
    return d < 0.55;
  }

  private startBump(n: Npc) {
    this.player.vel = -0.6; // bounce back a little
    n.bumpCD = 14;
    const idx = this.npcs.indexOf(n);
    const name = MarketEngine.NPC_NAMES[idx] ?? "Shopper";
    const female = n.host.female;
    const line = pick(["Whoa! Careful with that cart!", "Oops — you bumped right into me!", "Hey! Watch where you're going!"]);
    this.talk = { npc: n, start: performance.now(), replied: 0, female, name };
    this.sfx("err");
    if (!this.muted) say(line, female);
    const want = this.list.find((l) => !l.done);
    const reply = (text: string) => {
      if (!this.talk) return;
      this.dialogue.show(`💬 ${name}`, text, []);
      this.talk.replied = performance.now(); // closes on its own after the reply (see updateTalk)
      if (!this.muted) say(text, female);
    };
    const choices = [
      { text: "Sorry, my mistake!", pick: () => reply("No harm done. Happy shopping!") },
      ...(want
        ? [
            {
              text: `Excuse me, where is the ${CATALOG[want.key].name.toLowerCase()}?`,
              pick: () => {
                reply(`The ${CATALOG[want.key].name.toLowerCase()}? Over there — just follow the green arrow!`);
                this.locate(want.key);
              },
            },
          ]
        : []),
      { text: "You walked into me!", pick: () => reply("Hmph. Let's both watch where we're going.") },
    ];
    this.dialogue.show(`💬 ${name}`, line, choices);
    this.dialogue.place(this.camera);
  }

  private updateTalk() {
    if (!this.talk) return;
    this.dialogue.place(this.camera);
    // Real time, so it reads the same at any frame rate: the reply stays up 3.5 s;
    // with no answer the conversation ends after 15 s.
    const now = performance.now();
    if ((this.talk.replied && now - this.talk.replied > 3500) || now - this.talk.start > 15000) this.endTalk();
  }

  private endTalk() {
    if (this.talk) this.talk.npc.wait = 1.2;
    this.talk = null;
    this.dialogue.hide();
  }

  /** Thumbsticks and A/B/X/Y buttons (xr-standard gamepad mapping). */
  private pollGamepads() {
    for (const hand of this.hands) {
      const src = hand.source;
      const gp = src?.gamepad;
      if (!src || !gp) continue;
      const side = src.handedness === "left" ? "l" : "r";
      const x = gp.axes[2] ?? 0;
      const y = gp.axes[3] ?? 0;
      this.xin[`${side}x`] = x;
      this.xin[`${side}y`] = y;
      if (Math.hypot(x, y) > 0.3) this.stopAuto();
      const pressed = (i: number) => !!gp.buttons[i]?.pressed;
      const edge = (i: number) => pressed(i) && !hand.buttons[i];
      if (edge(4)) this.toggleAuto(); // A / X
      if (edge(5)) this.goCheckout(); // B / Y
      hand.buttons = gp.buttons.map((b) => b.pressed);
    }
  }

  // =========================================================================
  // Start / intro
  // =========================================================================
  begin(demo: boolean) {
    this.initAudio();
    this.ui.start(false);
    this.pendingDemo = demo;
    this.state = "entering";
    this.trans = { t: 0, fp: this.rig.position.clone(), fy: this.player.yaw, fpitch: this.head.pitch };
  }
  private startNow(demo: boolean) {
    this.ui.start(false);
    this.trans = null;
    this.rig.position.set(START.x, 0, START.z);
    this.player.yaw = START.yaw;
    this.cart.visible = true;
    this.s.ceiling.visible = !this.inAR;
    this.state = "playing";
    if (!this.inXR) this.head.pitch = -0.3;
    if (demo) this.startAuto(false);
    else this.locate(this.list[0].key);
  }

  // =========================================================================
  // Main loop
  // =========================================================================
  private updateNPCs(dt: number, time: number) {
    for (const n of this.npcs) {
      const g = n.g;
      const pd = Math.hypot(g.position.x - this.rig.position.x, g.position.z - this.rig.position.z);
      let walking = false;
      if (this.vrPlus) {
        n.bumpCD = Math.max(0, (n.bumpCD ?? 0) - dt);
        if (this.talk?.npc === n) {
          // stand still, face the player, until the conversation ends
          g.rotation.y += angDiff(g.rotation.y, Math.atan2(this.rig.position.x - g.position.x, this.rig.position.z - g.position.z)) * Math.min(1, dt * 5);
          n.host.walking = false;
          continue;
        }
        if (this.state === "playing" && !this.talk && n.bumpCD <= 0 && this.bumped(g.position)) {
          this.startBump(n);
          continue;
        }
      }
      if (n.wait > 0) {
        n.wait -= dt;
        g.rotation.y += angDiff(g.rotation.y, n.browse) * Math.min(1, dt * 3);
        n.arms[0].rotation.x += ((Math.sin(time * 2 + n.phase) > 0.6 ? -1.2 : 0) - n.arms[0].rotation.x) * Math.min(1, dt * 4);
      } else if (pd < 1.9 && this.state === "playing") {
        g.rotation.y += angDiff(g.rotation.y, Math.atan2(this.rig.position.x - g.position.x, this.rig.position.z - g.position.z)) * Math.min(1, dt * 3);
      } else {
        const tgt = n.path[n.i];
        const dx = tgt.x - g.position.x;
        const dz = tgt.y - g.position.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.1) {
          n.i = (n.i + 1) % n.path.length;
          n.wait = rand(1.2, 3.5);
          n.browse = g.rotation.y + ((Math.random() < 0.5 ? 1 : -1) * Math.PI) / 2;
        } else {
          g.rotation.y += angDiff(g.rotation.y, Math.atan2(dx, dz)) * Math.min(1, dt * 5);
          const s = Math.min(d, 0.95 * dt);
          g.position.x += (dx / d) * s;
          g.position.z += (dz / d) * s;
          walking = true;
        }
      }
      n.host.walking = walking;
      if (walking) {
        n.phase += dt * 6.5;
        const s = Math.sin(n.phase);
        n.legs[0].rotation.x = s * 0.5;
        n.legs[1].rotation.x = -s * 0.5;
        n.arms[0].rotation.x = -s * 0.4;
        n.arms[1].rotation.x = s * 0.12;
        if (!this.people) g.position.y = Math.abs(Math.cos(n.phase)) * 0.025;
      } else {
        for (const l of n.legs) l.rotation.x *= 0.85;
        n.arms[1].rotation.x *= 0.85;
        g.position.y *= 0.8;
      }
    }
    this.cashiers.forEach((c, i) => {
      const busy = this.scanning && i === 0;
      c.arms[0].rotation.x += ((busy ? -1.1 + Math.sin(time * 9) * 0.35 : Math.sin(time * 1.3 + i) * 0.05) - c.arms[0].rotation.x) * Math.min(1, dt * 6);
      c.arms[1].rotation.x += ((busy ? -0.9 : 0) - c.arms[1].rotation.x) * Math.min(1, dt * 6);
      c.g.rotation.y = -Math.PI / 2 + Math.sin(time * 0.6 + i * 2) * 0.15;
    });
  }
  /** G / Space: grab the product in the middle of your view (desktop and VR). */
  private grabLookedAt() {
    if (this.state !== "playing") return;
    const eye = this.camera.getWorldPosition(new THREE.Vector3());
    const dir = this.camera.getWorldDirection(new THREE.Vector3());
    this.ray.set(eye, dir);
    this.ray.far = 4.5;
    const hit = this.ray.intersectObjects(this.s.pickMeshes, false)[0];
    this.ray.far = Infinity;
    let root = (hit?.object.userData.root as Pickable | undefined) ?? null;
    if (!root) {
      // nothing exactly in the centre: the closest product within a narrow cone
      let best = 0.965;
      const p = new THREE.Vector3();
      for (const r of this.s.pickables as Pickable[]) {
        if (r.userData.restock < 1) continue;
        r.getWorldPosition(p);
        if (p.distanceTo(eye) > 4.5) continue;
        const d = p.sub(eye).normalize().dot(dir);
        if (d > best) (best = d), (root = r);
      }
    }
    if (!root || root.userData.restock < 1) {
      this.toast("Look at a product, then press G", "bad");
      return;
    }
    this.tryPick(root);
  }

  private setHL(root: THREE.Object3D, on: boolean) {
    this.instancer?.highlight(root, on);
    root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        (Array.isArray(o.material) ? o.material : [o.material]).forEach((m: THREE.MeshStandardMaterial) => m.emissive && m.emissive.setHex(on ? 0x2f6a1c : 0));
      }
    });
  }

  loop(rawDt: number, time: number) {
    const dt = Math.min(rawDt, 0.05);
    this.grabHands?.update(dt);
    this.people?.update(dt);
    this.updateApproach(dt * (this.grabHands?.speed ?? 1));
    if (this.vrPlus) this.updateVrPlus(dt);
    if (this.inXR) this.xrPerfFrame(rawDt);
    if (this.inXR) this.skinTrackedHands();
    if (this.inXR) {
      this.pollGamepads();
      // Hide the stand-in box once the real controller model has loaded.
      for (const h of this.hands) h.standIn.visible = h.model.children.length === 0;
    }

    if (this.state === "playing") {
      if (this.auto.on) this.autoUpdate(dt);
      else this.manualMove(dt);
      this.timeLeft -= dt;
      const text = "⏱ " + this.fmtTime(this.timeLeft);
      if (text !== this.lastTimerText) {
        this.lastTimerText = text;
        this.ui.timer(text, this.timeLeft < 20);
      }
      if (this.timeLeft <= 0) {
        this.timeLeft = 0;
        this.finish(true);
      } else if (!this.auto.on && this.inCheckoutZone()) {
        if (this.cartItems.length) this.startScan();
        else if (time - this.emptyWarn > 3) {
          this.emptyWarn = time;
          this.toast("Your cart is empty — grab some items first!", "bad");
        }
      }
    } else if (this.state !== "intro") this.player.vel *= 0.9;

    /* intro fly-around and the descent into the store */
    if (this.state === "intro") {
      this.introT += dt * 0.1;
      const r = 27;
      const x = Math.sin(this.introT) * r;
      const z = -2 + Math.cos(this.introT) * r;
      this.rig.position.set(x, 13.4, z);
      this.player.yaw = Math.atan2(x, z + 2);
      this.head.pitch = -0.5;
    } else if (this.trans) {
      const tr = this.trans;
      tr.t += dt / 2.4;
      const k = ease(Math.min(1, tr.t));
      this.rig.position.lerpVectors(tr.fp, new THREE.Vector3(START.x, 0, START.z), k);
      this.player.yaw = tr.fy + angDiff(tr.fy, START.yaw) * k;
      this.head.pitch = tr.fpitch + (-0.3 - tr.fpitch) * k;
      this.head.yaw += (0 - this.head.yaw) * k;
      this.cart.visible = k > 0.35;
      this.s.ceiling.visible = this.rig.position.y + 1.6 < this.s.WH - 0.1;
      if (tr.t >= 1) {
        this.trans = null;
        this.state = "playing";
        this.s.ceiling.visible = !this.inAR;
        this.toast(this.pendingDemo ? "🤖 Autopilot is shopping your list…" : "🛒 Grab everything on your list!", "good");
        if (this.pendingDemo) this.startAuto(false);
        else this.locate(this.list[0].key);
      }
    }

    this.rig.rotation.y = this.player.yaw;
    const moving = Math.abs(this.player.vel);
    this.player.bob += dt * moving * 3.2;
    if (!this.inXR) {
      const gh = this.grabHands;
      const lean = gh?.lean ?? 0;
      const bobY = Math.sin(this.player.bob * 2) * 0.012 * Math.min(1, moving);
      const cam = this.camera.position.set(0, EYE + bobY, 0.3);
      // During a grab the shopper steps out beside the cart, leans in and crouches for low
      // products, so the (real-length) arm reaches; then steps back to the handle.
      if (gh && lean > 0.001) {
        // quadratic curve start -> mid -> planned spot; `lean` already eases in and out
        const u = 1 - lean;
        cam.x = 2 * u * lean * this.stepMid.x + lean * lean * this.stepPlan.x;
        cam.z = u * u * 0.3 + 2 * u * lean * this.stepMid.y + lean * lean * this.stepPlan.z;
        cam.y -= this.stepPlan.y * lean;
      }
      let yaw = this.head.yaw;
      let pitch = this.head.pitch;
      // During a grab, look at the product (and zoom in a touch); eases back afterwards.
      if (lean > 0.001) {
        const fp = gh!.focus(this.focusV);
        if (fp) {
          this.rig.worldToLocal(fp).sub(cam);
          this.focusAim.yaw = Math.atan2(-fp.x, -fp.z);
          this.focusAim.pitch = Math.atan2(fp.y, Math.hypot(fp.x, fp.z));
        }
        yaw += angDiff(yaw, this.focusAim.yaw) * lean * 0.6;
        pitch += (this.focusAim.pitch - pitch) * lean * 0.6;
      }
      this.camera.rotation.set(pitch, yaw, 0, "YXZ");
      gh?.setBody(cam, yaw * 0.55);
      const fov = 70 - 5 * lean;
      if (Math.abs(this.camera.fov - fov) > 0.01) {
        this.camera.fov = fov;
        this.camera.updateProjectionMatrix();
      }
    }
    this.cart.position.x = Math.sin(this.player.bob * 3.1) * 0.004 * Math.min(1, moving);
    (this.cart.userData.wheels as THREE.Mesh[]).forEach((w) => (w.rotation.x += (this.player.vel * dt) / 0.055));

    this.updateNPCs(dt, time);
    this.runTweens(dt);
    for (const r of this.s.pickables as Pickable[])
      if (r.userData.restock < 1) {
        if (r.userData.restock < -1) continue; // held until the hand lifts the product
        r.userData.restock = Math.min(1, r.userData.restock + dt * 1.2);
        r.scale.setScalar(Math.max(0.001, ease(Math.max(0, r.userData.restock))));
      }
    // instanced shelf products follow restocking / picked products (optimize.ts)
    this.instancer?.sync();

    /* hover — mouse on desktop, laser pointers in XR */
    this.hoverCheckT -= dt;
    if (this.hoverCheckT <= 0) {
      this.hoverCheckT = 0.05;
      const now = new Set<THREE.Object3D>();
      let label: string | null = null;
      if (this.inXR) {
        for (const hand of this.hands) {
          const h = this.xrHit(hand);
          if (!h) continue;
          if (h.type === "pick") {
            now.add(h.obj);
            const c = CATALOG[h.obj.userData.key];
            label = `${c.icon} ${c.name} ${money(c.price)} — pull trigger`;
          } else if (h.type === "ui") {
            now.add(h.obj);
            label = h.obj.userData.label;
          } else label = "Pull trigger to shop again";
        }
      } else if (this.state === "playing" && !this.coarse) {
        const h = this.raycastPick();
        if (h) now.add(h);
        if (h !== this.hovered) {
          this.hovered = h;
          if (h) {
            const c = CATALOG[h.userData.key];
            const d = Math.hypot(h.position.x - this.rig.position.x, h.position.z - this.rig.position.z);
            const onList = this.list.some((l) => l.key === h.userData.key && !l.done);
            this.ui.tip({ title: `${c.icon} ${c.name} · ${money(c.price)}`, sub: `${d > 4.3 ? "too far — push closer" : "click to add to cart"}${onList ? " · ✔ on your list" : ""}` });
            this.ui.cursor("pointer");
          } else {
            this.ui.tip(null);
            this.ui.cursor("grab");
          }
        }
      } else if (this.hovered) {
        this.hovered = null;
        this.ui.tip(null);
      }
      for (const o of this.hl)
        if (!now.has(o)) {
          if (o.userData.ui) o.scale.setScalar(1);
          else this.setHL(o, false);
          this.hl.delete(o);
        }
      for (const o of now)
        if (!this.hl.has(o)) {
          if (o.userData.ui) o.scale.setScalar((o.userData.hoverScale as number | undefined) ?? 1.25);
          else this.setHL(o, true);
          this.hl.add(o);
        }
      if (label && this.inXR && label !== this.vrMsg) {
        this.vrMsg = label;
        this.vrMsgT = 0.6;
        this.statusT = 0;
      }
    }

    /* in-headset status screen */
    this.vrMsgT -= dt;
    this.statusT -= dt;
    if (this.inXR && this.statusT <= 0) {
      this.statusT = 0.25;
      this.drawStatus();
    }

    if (this.marker.visible) {
      this.marker.position.y = this.markerBase + Math.sin(time * 4) * 0.12;
      this.mcone.rotation.y += dt * 2;
      this.mring.material.opacity = 0.35 + Math.sin(time * 5) * 0.25;
    }
  }

  /** Live read-only view for tests and debugging (same shape as the original's window.__market). */
  get debug() {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const self = this;
    return {
      get state() {
        return self.state;
      },
      list: () => self.list,
      auto: self.auto,
      ci: () => self.cartItems.length,
      rig: self.rig,
      /** Test hook: pick the reachable product closest to the centre of view. */
      grabAhead: () => {
        const cam = new THREE.Vector3();
        const fwd = new THREE.Vector3();
        self.camera.getWorldPosition(cam);
        self.camera.getWorldDirection(fwd);
        let best: Pickable | null = null;
        let bestDot = 0.5;
        const p = new THREE.Vector3();
        for (const r of self.s.pickables as Pickable[]) {
          if (r.userData.restock < 1) continue;
          r.getWorldPosition(p);
          const d = Math.hypot(p.x - self.rig.position.x, p.z - self.rig.position.z);
          if (d > 4.2) continue;
          const dot = p.sub(cam).normalize().dot(fwd);
          if (dot > bestDot) (bestDot = dot), (best = r);
        }
        return best ? (self.tryPick(best), CATALOG[best.userData.key].name) : null;
      },
      handBusy: () => !!self.grabHands?.busy,
      handSpeed: (f: number) => self.grabHands && (self.grabHands.speed = f),
      /** Test hook: draw calls / triangles of the last frame and scene size. */
      stats: () => {
        let meshes = 0;
        let casters = 0;
        self.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh && m.visible) {
            meshes++;
            if (m.castShadow) casters++;
          }
        });
        const r = self.gl.info.render;
        return { calls: r.calls, triangles: r.triangles, meshes, casters, mergedAway: self.mergedAway, xr: self.inXR ? { ...self.xrPerf, fps: Math.round(1 / self.xrPerf.avg) } : null, programs: self.gl.info.programs?.length ?? 0, textures: self.gl.info.memory.textures, geometries: self.gl.info.memory.geometries };
      },
      /** Test hook: start (true) / stop and return (false) a per-frame trace of the grab. */
      handTrace: (on: boolean) => {
        const h = self.grabHands;
        if (!h) return null;
        if (on) {
          h.trace = [];
          return null;
        }
        const t = h.trace;
        h.trace = null;
        return t;
      },
      /** VR+ test hooks (positions are in headset/reference space, i.e. the view group). */
      vr: {
        viewY: () => self.view.position.y,
        head: () => self.camera.position.toArray(),
        buttons: () =>
          self.uiMeshes.map((m) => ({ label: m.userData.label, p: self.view.worldToLocal(m.getWorldPosition(new THREE.Vector3())).toArray(), n: self.view.worldToLocal(m.localToWorld(new THREE.Vector3(0, 0, 1))).sub(self.view.worldToLocal(m.getWorldPosition(new THREE.Vector3()))).toArray() })),
        joint: (side: string, name: string) => {
          const h = self.hands.find((x) => x.source?.handedness === side);
          const p = h && jointWorld(h.hs, name, new THREE.Vector3());
          return p ? self.view.worldToLocal(p).toArray() : null;
        },
        toView: (x: number, y: number, z: number) => self.view.worldToLocal(new THREE.Vector3(x, y, z)).toArray(),
        cartToView: (x: number, y: number, z: number) => self.view.worldToLocal(self.cart.localToWorld(new THREE.Vector3(x, y, z))).toArray(),
        drive: () => self.drive && { holding: self.drive.holding, speed: self.drive.speed, turn: self.drive.turn, rate: self.drive.rate },
        vel: () => self.player.vel,
        setYaw: (y: number) => self.setYaw(y),
        yaw: () => self.player.yaw,
        held: () => self.hands.map((h) => h.held?.key ?? null),
        bodies: () => self.physics.bodies.map((b) => b.obj.position.y),
        talk: () => (self.talk ? { name: self.talk.name, open: self.dialogue.visible } : null),
        choices: () => self.dialogue.choiceMeshes.filter((m) => m.visible).map((m) => ({ label: m.userData.label, p: self.view.worldToLocal(m.getWorldPosition(new THREE.Vector3())).toArray() })),
        nearestProduct: () => {
          let best: number[] | null = null;
          let bd = 1e9;
          const eye = self.camera.getWorldPosition(new THREE.Vector3());
          for (const r of self.s.pickables as Pickable[]) {
            const c = new THREE.Box3().setFromObject(r).getCenter(new THREE.Vector3());
            const d = c.distanceTo(eye);
            if (d < bd) (bd = d), (best = [...self.view.worldToLocal(c).toArray(), d]);
          }
          return { p: best, key: null };
        },
        npcs: () => self.npcs.map((n) => [n.g.position.x, n.g.position.z]),
      },
      /** Test hook: point the head (desktop). */
      look: (pitch: number, yaw: number) => ((self.head.pitch = pitch), (self.head.yaw = yaw)),
    };
  }

  dispose() {
    this.grabHands?.dispose();
    this.instancer?.dispose();
    this.dialogue.dispose();
    this.scene.remove(this.dialogue.group);
    this.people?.dispose();
    this.cleanup.forEach((f) => f());
    if (this.toastTimer) clearTimeout(this.toastTimer);
    void this.gl.xr.getSession()?.end();
    this.s.dispose();
    // Take the store, rig and people out of the scene so a remount starts clean.
    this.rig.remove(this.camera);
    for (const o of [...this.scene.children]) if (!this.preexisting.has(o)) this.scene.remove(o);
    this.actx?.close().catch(() => {});
  }
}
