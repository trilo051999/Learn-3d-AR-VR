/**
 * VR Market — scene builders.
 *
 * Faithful TypeScript port of the procedural store in `vr-market-webxr 2.html`
 * (originally A-Frame + three.js). Geometry, colours, materials, lighting and layout
 * are kept 1:1 so the React Three Fiber version renders identically.
 */
import * as THREE from "three";

export const TAU = Math.PI * 2;
export const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const pick = <T,>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];
export const clamp = THREE.MathUtils.clamp;
export const angDiff = (a: number, b: number) => {
  let d = b - a;
  while (d > Math.PI) d -= TAU;
  while (d < -Math.PI) d += TAU;
  return d;
};
export const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

type Color = THREE.ColorRepresentation;
type MatOpts = THREE.MeshStandardMaterialParameters;
export type CanvasTex = THREE.CanvasTexture & { userData: { canvas: HTMLCanvasElement } };

/** Everything the game needs to talk to after the store is built. */
export interface StoreHandles {
  shell: THREE.Group;
  ceiling: THREE.Group;
  hangers: THREE.Group;
  arFloor: THREE.Mesh;
  obstacles: { minX: number; maxX: number; minZ: number; maxZ: number }[];
  pickables: THREE.Group[];
  pickMeshes: THREE.Mesh[];
  itemsByKey: Record<string, THREE.Group[]>;
  B: Record<ProductKey, () => THREE.Group>;
  makeCart: (withHands?: boolean) => THREE.Group;
  makePerson: (o: PersonLook) => Person;
  basketModel: (color?: Color) => THREE.Group;
  box: (w: number, h: number, d: number, color: Color | THREE.Material, x: number, y: number, z: number, parent?: THREE.Object3D, opts?: MatOpts) => THREE.Mesh;
  canvasTex: (w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void) => CanvasTex;
  rrect: (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => void;
  M: (color: Color, opts?: MatOpts) => THREE.MeshStandardMaterial;
  SKY: THREE.Color;
  WH: number;
  dispose: () => void;
}

export interface PersonLook {
  shirt: Color;
  pants: Color;
  skin: Color;
  hair: Color;
  female?: boolean;
  basket?: boolean;
  apron?: boolean;
}
export interface Person {
  g: THREE.Group;
  legs: THREE.Group[];
  arms: THREE.Group[];
}

// ---------------------------------------------------------------------------
// Product catalogue (all origin = bottom centre, front = +Z)
// ---------------------------------------------------------------------------
export const CATALOG = {
  apple: { name: "Apple", price: 0.8, icon: "🍎", sec: "Fruits", w: 0.2 },
  orange: { name: "Orange", price: 0.9, icon: "🍊", sec: "Fruits", w: 0.2 },
  melon: { name: "Melon", price: 3.2, icon: "🍈", sec: "Fruits", w: 0.3 },
  watermelon: { name: "Watermelon", price: 5.5, icon: "🍉", sec: "Fruits", w: 0.5 },
  tomato: { name: "Tomato", price: 0.7, icon: "🍅", sec: "Veggies", w: 0.16 },
  carrot: { name: "Carrot", price: 0.5, icon: "🥕", sec: "Veggies", w: 0.1 },
  lettuce: { name: "Lettuce", price: 1.6, icon: "🥬", sec: "Veggies", w: 0.25 },
  banana: { name: "Bananas", price: 1.2, icon: "🍌", sec: "Produce wall", w: 0.3 },
  pineapple: { name: "Ananas", price: 3.5, icon: "🍍", sec: "Produce wall", w: 0.24 },
  eggplant: { name: "Eggplant", price: 1.1, icon: "🍆", sec: "Produce wall", w: 0.13 },
  grapes: { name: "Grapes", price: 2.8, icon: "🍇", sec: "Produce wall", w: 0.2 },
  avocado: { name: "Avocado", price: 1.5, icon: "🥑", sec: "Produce wall", w: 0.14 },
  water: { name: "Water bottle", price: 1.0, icon: "💧", sec: "Drinks", w: 0.1 },
  cola: { name: "Cola bottle", price: 1.8, icon: "🥤", sec: "Drinks", w: 0.1 },
  juice: { name: "Orange juice", price: 2.9, icon: "🧃", sec: "Drinks", w: 0.1 },
  greentea: { name: "Green tea", price: 3.0, icon: "🍵", sec: "Drinks", w: 0.1 },
  chips: { name: "Chips bag", price: 2.4, icon: "🍟", sec: "Snacks", w: 0.2 },
  cookies: { name: "Cookies box", price: 2.6, icon: "🍪", sec: "Snacks", w: 0.22 },
  cereal: { name: "Corn flakes", price: 4.2, icon: "🥣", sec: "Snacks", w: 0.23 },
  coffee: { name: "Coffee jar", price: 6.9, icon: "☕", sec: "Snacks", w: 0.12 },
  pizza: { name: "Pizza Napoli", price: 6.5, icon: "🍕", sec: "Pantry", w: 0.29 },
  soup: { name: "Soup can", price: 1.5, icon: "🥫", sec: "Pantry", w: 0.1 },
  pasta: { name: "Pasta", price: 1.9, icon: "🍝", sec: "Pantry", w: 0.17 },
  honey: { name: "Honey jar", price: 4.5, icon: "🍯", sec: "Pantry", w: 0.12 },
  oliveoil: { name: "Olive oil", price: 5.2, icon: "🫒", sec: "Pantry", w: 0.1 },
  milk: { name: "Milk carton", price: 2.2, icon: "🥛", sec: "Dairy", w: 0.11 },
  cheese: { name: "Cheese", price: 3.8, icon: "🧀", sec: "Dairy", w: 0.14 },
  yogurt: { name: "Yogurt", price: 1.4, icon: "🍶", sec: "Dairy", w: 0.1 },
  butter: { name: "Butter", price: 2.6, icon: "🧈", sec: "Dairy", w: 0.15 },
  bread: { name: "Bread round", price: 2.5, icon: "🍞", sec: "Bakery", w: 0.3 },
  croissant: { name: "Croissant", price: 1.3, icon: "🥐", sec: "Bakery", w: 0.18 },
} as const;
export type ProductKey = keyof typeof CATALOG;
export const money = (v: number) => "$" + v.toFixed(2);

// ---------------------------------------------------------------------------
// Builder
// ---------------------------------------------------------------------------
export function buildStore(scene: THREE.Scene, opts: { coarse: boolean }): StoreHandles {
  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);

  const SKY = new THREE.Color(0xdde7ec);
  scene.background = SKY;

  /* simple geometry merge (position/normal) for the wire cart */
  function mergeGeos(geos: THREE.BufferGeometry[]) {
    let n = 0;
    const pos: number[] = [];
    const nor: number[] = [];
    const idx: number[] = [];
    for (const g of geos) {
      const p = g.attributes.position;
      const nm = g.attributes.normal;
      for (let i = 0; i < p.count; i++) {
        pos.push(p.getX(i), p.getY(i), p.getZ(i));
        nor.push(nm.getX(i), nm.getY(i), nm.getZ(i));
      }
      if (g.index) for (let i = 0; i < g.index.count; i++) idx.push(g.index.getX(i) + n);
      else for (let i = 0; i < p.count; i++) idx.push(i + n);
      n += p.count;
      g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    out.setIndex(idx);
    return out;
  }

  scene.add(new THREE.HemisphereLight(0xffffff, 0xc9bfae, 1.35));
  scene.add(new THREE.AmbientLight(0xffffff, 0.35));
  const sun = new THREE.DirectionalLight(0xffffff, 1.55);
  sun.position.set(9, 26, 11);
  sun.castShadow = true;
  sun.shadow.mapSize.set(opts.coarse ? 1024 : 2048, opts.coarse ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 24, bottom: -24, near: 1, far: 70 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.03;
  scene.add(sun);

  /* walls / floor / ceiling live in groups we can hide for AR passthrough */
  const shell = new THREE.Group();
  scene.add(shell);
  const arFloor = new THREE.Mesh(new THREE.PlaneGeometry(40, 31), new THREE.ShadowMaterial({ opacity: 0.28 }));
  arFloor.rotation.x = -Math.PI / 2;
  arFloor.position.y = 0.002;
  arFloor.receiveShadow = true;
  arFloor.visible = false;
  scene.add(arFloor);

  /* materials / helpers */
  const matCache: Record<string, THREE.MeshStandardMaterial> = {};
  function M(color: Color, o: MatOpts = {}) {
    const key = String(color) + "|" + JSON.stringify(o);
    if (!matCache[key]) matCache[key] = track(new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0, ...o }));
    return matCache[key];
  }
  function put<T extends THREE.Object3D>(parent: THREE.Object3D | null | undefined, m: T, x = 0, y = 0, z = 0, cast = true): T {
    m.position.set(x, y, z);
    m.castShadow = cast;
    m.receiveShadow = true;
    (parent || scene).add(m);
    return m;
  }
  const asMat = (c: Color | THREE.Material, o?: MatOpts) => (c instanceof THREE.Material ? c : M(c, o));
  function box(w: number, h: number, d: number, color: Color | THREE.Material, x: number, y: number, z: number, parent?: THREE.Object3D, o?: MatOpts) {
    return put(parent, new THREE.Mesh(new THREE.BoxGeometry(w, h, d), asMat(color, o)), x, y, z);
  }
  function cylM(rt: number, rb: number, h: number, color: Color | THREE.Material, seg = 16, o?: MatOpts) {
    return new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), asMat(color, o));
  }
  function sphM(r: number, color: Color | THREE.Material, o?: MatOpts, seg = 18) {
    return new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.max(8, (seg * 0.66) | 0)), asMat(color, o));
  }

  function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D, w: number, h: number) => void): CanvasTex {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const g = c.getContext("2d")!;
    draw(g, w, h);
    const t = new THREE.CanvasTexture(c) as CanvasTex;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    t.userData.canvas = c;
    return track(t);
  }
  function rrect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }
  function fitFont(g: CanvasRenderingContext2D, text: string, maxW: number, size: number, tmpl: string) {
    let s = size;
    g.font = tmpl.replace("#", String(s));
    while (g.measureText(text).width > maxW && s > 8) {
      s -= 2;
      g.font = tmpl.replace("#", String(s));
    }
    return s;
  }

  const texCache: Record<string, CanvasTex> = {};
  function labelTex(id: string, bg: string, t1: string, t2 = "", fg = "#fff", acc = "#ffd23f", t2c = "#3b1d00", w = 256, h = 320) {
    if (texCache[id]) return texCache[id];
    return (texCache[id] = canvasTex(w, h, (g) => {
      g.fillStyle = bg;
      g.fillRect(0, 0, w, h);
      g.fillStyle = "rgba(255,255,255,.22)";
      g.fillRect(0, h * 0.07, w, h * 0.05);
      g.fillStyle = acc;
      g.beginPath();
      g.ellipse(w / 2, h * 0.68, w * 0.47, h * 0.19, -0.22, 0, TAU);
      g.fill();
      g.textAlign = "center";
      g.textBaseline = "middle";
      const fs = fitFont(g, t1, w * 0.88, Math.round(w * 0.25), '900 #px "Arial Black", Impact, sans-serif');
      g.lineWidth = fs * 0.14;
      g.strokeStyle = "rgba(0,0,0,.35)";
      g.strokeText(t1, w / 2, h * 0.36);
      g.fillStyle = fg;
      g.fillText(t1, w / 2, h * 0.36);
      if (t2) {
        fitFont(g, t2, w * 0.8, Math.round(w * 0.14), "bold italic #px Georgia, serif");
        g.fillStyle = t2c;
        g.fillText(t2, w / 2, h * 0.68);
      }
    }));
  }
  function labeledBox(w: number, h: number, d: number, bg: string, tex: THREE.Texture, topToo = false) {
    const side = M(bg, { roughness: 0.45 });
    const lab = track(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45 }));
    const mats = [side, side, topToo ? lab : side, side, lab, lab];
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mats);
    m.position.y = h / 2;
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }
  function bandTex(id: string, bg: string, text: string, fg = "#fff") {
    if (texCache[id]) return texCache[id];
    return (texCache[id] = canvasTex(256, 64, (g) => {
      g.fillStyle = bg;
      g.fillRect(0, 0, 256, 64);
      g.fillStyle = fg;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.font = '900 30px "Arial Black", Impact, sans-serif';
      g.fillText(text, 64, 34);
      g.fillText(text, 192, 34);
    }));
  }

  /* ---------------- Shared textures ---------------- */
  const floorTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = "#eef1f3";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1400; i++) {
      g.fillStyle = `rgba(${(120 + Math.random() * 80) | 0},${(130 + Math.random() * 70) | 0},150,${Math.random() * 0.07})`;
      g.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 3, 2);
    }
    g.strokeStyle = "#c6cdd3";
    g.lineWidth = 6;
    g.strokeRect(0, 0, w, h);
  });
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
  floorTex.repeat.set(40 / 1.25, 31 / 1.25);

  const wmTex = canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = "#4a9a37";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 12; i++) {
      const x = (i * w) / 12;
      g.fillStyle = "#1d5a1c";
      g.beginPath();
      for (let y = 0; y <= h; y += 8) g.lineTo(x + Math.sin(y * 0.18 + i) * 4, y);
      for (let y = h; y >= 0; y -= 8) g.lineTo(x + 9 + Math.sin(y * 0.18 + i * 2) * 4, y);
      g.fill();
    }
  });
  const melonTex = canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = "#f2a13a";
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 10; i++) {
      g.fillStyle = "#f9d27a";
      g.fillRect((i * w) / 10, 0, 6, h);
    }
  });
  const pineTex = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = "#d08a22";
    g.fillRect(0, 0, w, h);
    g.strokeStyle = "#7a4a10";
    g.lineWidth = 3;
    for (let i = -8; i < 16; i++) {
      g.beginPath();
      g.moveTo(i * 16, 0);
      g.lineTo(i * 16 + h, h);
      g.stroke();
      g.beginPath();
      g.moveTo(i * 16, h);
      g.lineTo(i * 16 + h, 0);
      g.stroke();
    }
  });
  const wmMat = track(new THREE.MeshStandardMaterial({ map: wmTex, roughness: 0.35 }));
  const melonMat = track(new THREE.MeshStandardMaterial({ map: melonTex, roughness: 0.6 }));
  const pineMat = track(new THREE.MeshStandardMaterial({ map: pineTex, roughness: 0.7, flatShading: true }));

  /* ---------------- Instanced decor system ---------------- */
  type IType = "box" | "cyl" | "sph" | "ico" | "cone" | "wm" | "melon";
  const IREG: Record<IType, { geo: THREE.BufferGeometry; mat?: THREE.Material; white?: boolean }> = {
    box: { geo: new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0) },
    cyl: { geo: new THREE.CylinderGeometry(1, 1, 1, 10).translate(0, 0.5, 0) },
    sph: { geo: new THREE.SphereGeometry(1, 12, 9) },
    ico: { geo: new THREE.IcosahedronGeometry(1, 0), mat: track(new THREE.MeshStandardMaterial({ roughness: 0.7, flatShading: true })) },
    cone: { geo: new THREE.ConeGeometry(1, 1, 8) },
    wm: { geo: new THREE.SphereGeometry(1, 16, 12), mat: wmMat, white: true },
    melon: { geo: new THREE.SphereGeometry(1, 14, 10), mat: melonMat, white: true },
  };
  type Inst = { x: number; y: number; z: number; sx: number; sy: number; sz: number; color: Color; ry: number; rx: number; rz: number };
  const INST: Partial<Record<IType, Inst[]>> = {};
  const RES: { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }[] = [];
  const free = (x: number, y: number, z: number) => {
    for (const r of RES) if (x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1 && z > r.z0 && z < r.z1) return false;
    return true;
  };
  function addI(type: IType, x: number, y: number, z: number, sx: number, sy: number, sz: number, color: Color, ry = 0, rx = 0, rz = 0) {
    if (!free(x, y, z)) return;
    (INST[type] ||= []).push({ x, y, z, sx, sy, sz, color, ry, rx, rz });
  }
  const _o = new THREE.Object3D();
  const _c = new THREE.Color();
  function buildInstances() {
    for (const type of Object.keys(INST) as IType[]) {
      const arr = INST[type]!;
      const reg = IREG[type];
      const im = new THREE.InstancedMesh(reg.geo, reg.mat || track(new THREE.MeshStandardMaterial({ roughness: 0.5 })), arr.length);
      arr.forEach((d, i) => {
        _o.position.set(d.x, d.y, d.z);
        _o.rotation.set(d.rx, d.ry, d.rz);
        _o.scale.set(d.sx, d.sy, d.sz);
        _o.updateMatrix();
        im.setMatrixAt(i, _o.matrix);
        im.setColorAt(i, _c.set(reg.white ? 0xffffff : d.color));
      });
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.frustumCulled = false;
      im.receiveShadow = true;
      scene.add(im);
    }
  }

  const obstacles: StoreHandles["obstacles"] = [];
  const obst = (x0: number, x1: number, z0: number, z1: number) => obstacles.push({ minX: x0, maxX: x1, minZ: z0, maxZ: z1 });
  const decorJobs: (() => void)[] = [];
  const PAL = ["#e63946", "#f4a261", "#2a9d8f", "#e9c46a", "#264653", "#8ab17d", "#6a4c93", "#1982c4", "#ff595e", "#ffca3a", "#8ac926", "#ff924c", "#c77dff", "#4cc9f0", "#f72585", "#ffffff", "#3a86ff"];

  /* ---------------- Store shell ---------------- */
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 31), track(new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.35, metalness: 0.05 })));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  shell.add(floor);

  function wallTex(base: string, band: string, text: string, w = 2048, h = 266) {
    return canvasTex(w, h, (g) => {
      g.fillStyle = base;
      g.fillRect(0, 0, w, h);
      g.fillStyle = band;
      g.fillRect(0, 0, w, h * 0.26);
      g.fillStyle = "rgba(255,255,255,.95)";
      g.textBaseline = "middle";
      g.font = '900 40px "Arial Black", Impact, sans-serif';
      const tw = g.measureText(text + "   •   ").width;
      for (let x = 20; x < w; x += tw) g.fillText(text + "   •   ", x, h * 0.13);
      g.fillStyle = "rgba(0,0,0,.25)";
      g.fillRect(0, h * 0.26, w, 3);
      g.fillStyle = "#6d6a64";
      g.fillRect(0, h - 8, w, 8);
    });
  }
  function wall(w: number, h: number, tex: THREE.Texture, x: number, z: number, ry: number) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), track(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 })));
    m.position.set(x, h / 2, z);
    m.rotation.y = ry;
    m.receiveShadow = true;
    shell.add(m);
    return m;
  }
  const WH = 5.2;
  wall(40, WH, wallTex("#f6d98a", "#5cb85c", "FRESH MARKET"), 0, -15.5, 0);
  wall(31, WH, wallTex("#d9eecd", "#2f8fd8", "ICE COLD DRINKS", 1600, 266), -20, 0, Math.PI / 2);
  wall(31, WH, wallTex("#f5ecd3", "#5cb85c", "FARM FRESH PRODUCE", 1600, 266), 20, 0, -Math.PI / 2);
  wall(40, WH, wallTex("#e7eef0", "#e3262b", "THANK YOU FOR SHOPPING WITH US"), 0, 15.5, Math.PI);

  /* front doors + windows */
  const doorMat = track(new THREE.MeshStandardMaterial({ color: 0xfff6d0, emissive: 0xfff0b0, emissiveIntensity: 0.9 }));
  box(3.4, 2.8, 0.1, doorMat, 0, 1.4, 15.45, shell);
  box(0.08, 2.8, 0.14, 0xaab3ba, 0, 1.4, 15.4, shell, { metalness: 0.6, roughness: 0.3 });
  box(3.7, 0.14, 0.16, 0xaab3ba, 0, 2.85, 15.4, shell, { metalness: 0.6, roughness: 0.3 });
  box(0.6, 0.18, 0.08, 0xff2a2a, 0, 3.15, 15.38, shell, { emissive: 0xff2020, emissiveIntensity: 1.2 });
  for (const x of [-12, -7, 7]) box(3.6, 1.6, 0.06, 0xd9f0ff, x, 1.9, 15.47, shell, { emissive: 0xbfe6ff, emissiveIntensity: 0.5 });

  /* ceiling (hidden from the outside intro camera) */
  const ceiling = new THREE.Group();
  scene.add(ceiling);
  const hangers = new THREE.Group();
  scene.add(hangers);
  {
    const c = new THREE.Mesh(new THREE.PlaneGeometry(40, 31), M(0xf0f0ee, { roughness: 1 }));
    c.rotation.x = Math.PI / 2;
    c.position.y = WH;
    ceiling.add(c);
    const lampMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 1.4 }));
    for (let x = -15; x <= 15; x += 6)
      for (let z = -12; z <= 12; z += 4) put(ceiling, new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.05, 0.32), lampMat), x, WH - 0.03, z, false);
    const duct = M(0xdfe3e6, { metalness: 0.6, roughness: 0.35 });
    for (const z of [-6, 6]) {
      const d = put(ceiling, cylM(0.32, 0.32, 38, duct, 16), 0, 4.55, z, false);
      d.rotation.z = Math.PI / 2;
    }
    for (let x = -16; x <= 16; x += 8) for (const z of [-6, 6]) put(ceiling, cylM(0.36, 0.36, 0.12, duct), x, 4.55, z, false).rotation.z = Math.PI / 2;
  }

  /* signs */
  function signTex(text: string, bg: string, fg = "#fff", w = 512, h = 170, font = 'bold #px Georgia, "Times New Roman", serif') {
    return canvasTex(w, h, (g) => {
      g.fillStyle = "#ffffff";
      rrect(g, 0, 0, w, h, 26);
      g.fill();
      g.fillStyle = bg;
      rrect(g, 12, 12, w - 24, h - 24, 18);
      g.fill();
      g.fillStyle = fg;
      g.textAlign = "center";
      g.textBaseline = "middle";
      fitFont(g, text, w * 0.85, Math.round(h * 0.55), font);
      g.fillText(text, w / 2, h / 2 + 4);
    });
  }
  function signBoard(text: string, bg: string, w: number, h: number, font?: string) {
    const tex = signTex(text, bg, "#fff", 512, Math.round((512 * h) / w), font);
    const mat = track(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 }));
    const side = M(0xffffff);
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.05), [side, side, side, side, mat, mat]);
    m.castShadow = true;
    return m;
  }
  function postSign(text: string, bg: string, x: number, z: number, ry: number, y = 2.05, w = 1.7, h = 0.62) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    scene.add(g);
    put(g, cylM(0.03, 0.03, y, 0xf0f0f0, 8), 0, y / 2 + 0.3, 0);
    put(g, signBoard(text, bg, w, h), 0, y + 0.3, 0);
  }
  function hangSign(text: string, bg: string, x: number, z: number, ry = 0, w = 2.6) {
    const g = new THREE.Group();
    g.position.set(x, 3.45, z);
    g.rotation.y = ry;
    hangers.add(g);
    put(g, signBoard(text, bg, w, 0.55, '900 #px "Arial Black", Impact, sans-serif'), 0, 0, 0, false);
    for (const s of [-1, 1]) put(g, cylM(0.008, 0.008, 1.5, 0x666666, 4), s * w * 0.38, 1.0, 0, false);
  }

  /* ---------------- Fixtures ---------------- */
  const GON_Z0 = -10;
  const GON_Z1 = 1.5;
  const LV = [0.17, 0.57, 0.97, 1.37];
  function gondola(x: number) {
    const z0 = GON_Z0;
    const z1 = GON_Z1;
    const L = z1 - z0;
    const cz = (z0 + z1) / 2;
    const g = new THREE.Group();
    g.position.set(x, 0, cz);
    scene.add(g);
    box(1.2, 0.14, L, 0x8f8aa8, 0, 0.07, 0, g);
    box(0.08, 1.95, L, 0xe9e7f3, 0, 0.975, 0, g);
    LV.forEach((y) => {
      box(1.2, 0.035, L, 0xfafafa, 0, y - 0.018, 0, g);
      for (const s of [-1, 1]) box(0.02, 0.05, L, 0xf6d84a, s * 0.6, y - 0.02, 0, g);
    });
    for (const s of [-1, 1]) box(1.26, 2.1, 0.07, 0xa9a2d8, 0, 1.05, s * (L / 2 + 0.035), g);
    box(1.0, 0.22, L + 0.1, 0x7b72c9, 0, 2.06, 0, g);
    obst(x - 0.64, x + 0.64, z0 - 0.08, z1 + 0.08);
    decorJobs.push(() => {
      fillGondolaFace(x, -1);
      fillGondolaFace(x, 1);
    });
  }
  function fillGondolaFace(gx: number, side: number) {
    LV.forEach((ly) => {
      let z = GON_Z0 + 0.1;
      while (z < GON_Z1 - 0.12) {
        const end = Math.min(GON_Z1 - 0.1, z + rand(0.8, 1.6));
        const type = pick(["box", "box", "bottle", "can", "jar", "box"]);
        const col = pick(PAL);
        const col2 = pick(PAL);
        const hh = rand(0.24, 0.34);
        while (z < end) {
          if (type === "box") {
            const w = 0.2;
            const x = gx + side * 0.36;
            addI("box", x, ly, z + w / 2, 0.22, hh, 0.18, col);
            addI("box", gx + side * 0.474, ly + hh * 0.35, z + w / 2, 0.006, hh * 0.3, 0.14, col2);
            z += w + 0.02;
          } else if (type === "bottle") {
            for (const dx of [0.24, 0.44]) {
              addI("cyl", gx + side * dx, ly, z + 0.05, 0.042, 0.24, 0.042, col);
              addI("cyl", gx + side * dx, ly + 0.24, z + 0.05, 0.018, 0.05, 0.018, col2);
            }
            z += 0.1;
          } else if (type === "can") {
            for (const dx of [0.25, 0.45]) for (const k of [0, 1]) addI("cyl", gx + side * dx, ly + k * 0.115, z + 0.052, 0.048, 0.11, 0.048, k ? col2 : col);
            z += 0.105;
          } else {
            for (const dx of [0.25, 0.45]) {
              addI("cyl", gx + side * dx, ly, z + 0.06, 0.052, 0.13, 0.052, col);
              addI("cyl", gx + side * dx, ly + 0.13, z + 0.06, 0.055, 0.03, 0.055, col2);
            }
            z += 0.12;
          }
        }
      }
    });
  }

  function fridge(cx: number, cz: number, kind: "water" | "soda" | "juice" | "tea") {
    const d = 0.85;
    const w = 1.4;
    const h = 2.25;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    scene.add(g);
    const red = M(0xd8383a, { roughness: 0.4 });
    box(d, 0.3, w, 0x2a2a2a, 0, 0.15, 0, g);
    box(0.04, h, w, red, -d / 2 + 0.02, h / 2, 0, g);
    box(d, 0.14, w, red, 0, h - 0.07, 0, g);
    for (const s of [-1, 1]) box(d, h, 0.06, red, 0, h / 2, s * (w / 2 - 0.03), g);
    box(0.02, h - 0.5, w - 0.14, 0xeaf6ff, -d / 2 + 0.06, 1.25, 0, g, { emissive: 0xcfe9ff, emissiveIntensity: 0.7 });
    [0.35, 0.75, 1.15, 1.55].forEach((y) => box(d - 0.14, 0.02, w - 0.14, 0xf4f4f4, -0.02, y, 0, g));
    box(0.03, 0.06, w - 0.1, 0xffffff, d / 2, h - 0.2, 0, g, { emissive: 0xffffff, emissiveIntensity: 1 });
    const glass = track(new THREE.MeshStandardMaterial({ color: 0xd8efff, transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0.2, depthWrite: false }));
    const gm = new THREE.Mesh(new THREE.BoxGeometry(0.02, h - 0.46, w - 0.1), glass);
    gm.position.set(d / 2 - 0.01, 0.3 + (h - 0.46) / 2, 0);
    g.add(gm);
    box(0.03, h - 0.44, 0.04, 0x9aa3aa, d / 2, 0.3 + (h - 0.44) / 2, 0, g, { metalness: 0.6 });
    for (const s of [-1, 1]) box(0.04, 0.5, 0.03, 0xcfd5da, d / 2 + 0.02, 1.25, s * 0.1, g, { metalness: 0.7, roughness: 0.25 });
    obst(cx - d / 2, cx + d / 2 + 0.05, cz - w / 2, cz + w / 2);
    const cols = { water: ["#7cc6ff", "#b9e3ff", "#3fa9f5"], soda: ["#d62828", "#1d3557", "#2a9d8f", "#f77f00"], juice: ["#ff9f1c", "#ffbf69", "#e63946"], tea: ["#2e9e4f", "#8ac926", "#ffffff"] }[kind];
    decorJobs.push(() => {
      [0.35, 0.75, 1.15, 1.55].forEach((y) => {
        for (let z = -w / 2 + 0.1; z < w / 2 - 0.08; z += 0.1)
          for (const dx of [-0.24, -0.04, 0.16]) {
            const c = pick(cols);
            addI("cyl", cx + dx, y + 0.01, cz + z, 0.038, 0.25, 0.038, c);
            addI("cyl", cx + dx, y + 0.26, cz + z, 0.016, 0.04, 0.016, "#ffffff");
          }
      });
      for (let z = -w / 2 + 0.1; z < w / 2 - 0.08; z += 0.1) for (const dx of [-0.24, -0.04, 0.16]) addI("cyl", cx + dx, 0.31, cz + z, 0.04, 0.02, 0.04, "#cccccc");
    });
  }

  function dairyUnit(x0: number, x1: number) {
    const L = x1 - x0;
    const cx = (x0 + x1) / 2;
    const g = new THREE.Group();
    g.position.set(cx, 0, 0);
    scene.add(g);
    const teal = M(0x1f5e5a, { roughness: 0.45 });
    box(L, 0.42, 0.9, teal, 0, 0.21, -15.05, g);
    box(L, 0.14, 0.02, 0xb3262b, 0, 0.2, -14.59, g);
    box(L, 2.25, 0.05, 0x2d706b, 0, 1.12, -15.47, g);
    box(L, 0.16, 0.9, teal, 0, 2.2, -15.05, g);
    box(L, 0.03, 0.04, 0xffffff, 0, 2.11, -14.65, g, { emissive: 0xffffff, emissiveIntensity: 1 });
    [0.42, 0.82, 1.22, 1.62].forEach((y) => {
      box(L, 0.025, 0.66, 0xf2f2f2, 0, y, -15.13, g);
      box(L, 0.05, 0.015, 0xf6d84a, 0, y - 0.02, -14.8, g);
    });
    for (const s of [-1, 1]) box(0.06, 2.3, 0.95, teal, (s * L) / 2, 1.15, -15.03, g);
    obst(x0, x1, -15.5, -14.58);
    decorJobs.push(() => {
      [0.42, 0.82, 1.22, 1.62].forEach((y) => {
        let x = x0 + 0.1;
        while (x < x1 - 0.1) {
          const end = Math.min(x1 - 0.1, x + rand(0.8, 1.5));
          const kind = pick(["milk", "milk", "butter", "yog", "milk"]);
          const top = pick(["#1f5fbf", "#2a9d8f", "#e63973", "#8a5a2b", "#ffb703"]);
          while (x < end) {
            for (const z of [-15.35, -15.2, -15.05]) {
              if (kind === "milk") {
                addI("box", x, y + 0.013, z, 0.085, 0.19, 0.085, "#ffffff");
                addI("box", x, y + 0.2, z, 0.086, 0.03, 0.086, top);
              } else if (kind === "butter") addI("box", x, y + 0.013, z, 0.12, 0.055, 0.07, "#ffe066");
              else {
                addI("cyl", x, y + 0.013, z, 0.04, 0.085, 0.04, "#ffffff");
                addI("cyl", x, y + 0.098, z, 0.042, 0.01, 0.042, top);
              }
            }
            x += kind === "butter" ? 0.135 : 0.1;
          }
        }
      });
    });
  }

  function bakeryCase(x0: number, x1: number) {
    const L = x1 - x0;
    const cx = (x0 + x1) / 2;
    const cz = -14.05;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    scene.add(g);
    box(L, 0.85, 1.0, 0xe39b4a, 0, 0.425, 0, g, { roughness: 0.5 });
    box(L - 0.2, 0.6, 0.02, 0xf3b971, 0, 0.45, 0.51, g);
    box(L, 0.04, 1.0, 0xffffff, 0, 0.86, 0, g);
    for (const s of [-1, 1]) box(0.08, 1.45, 1.04, 0xd8312f, (s * L) / 2, 0.73, 0, g);
    const glass = track(new THREE.MeshStandardMaterial({ color: 0xe0f2ff, transparent: true, opacity: 0.2, roughness: 0.05, depthWrite: false }));
    const fg = new THREE.Mesh(new THREE.BoxGeometry(L - 0.1, 0.6, 0.015), glass);
    fg.position.set(0, 1.12, 0.38);
    fg.rotation.x = -0.45;
    g.add(fg);
    const tg = new THREE.Mesh(new THREE.BoxGeometry(L - 0.1, 0.015, 0.62), glass);
    tg.position.set(0, 1.4, -0.1);
    g.add(tg);
    box(L, 0.05, 0.1, 0xd8312f, 0, 1.42, -0.45, g);
    /* bread wall shelves behind */
    box(L, 0.04, 0.45, 0xb07a44, 0, 1.8, -1.2, g);
    box(L, 0.04, 0.45, 0xb07a44, 0, 2.3, -1.2, g);
    obst(x0 - 0.05, x1 + 0.05, -15.5, cz + 0.52);
    decorJobs.push(() => {
      for (let x = x0 + 0.25; x < x1 - 0.2; x += 0.3)
        for (const z of [-14.3, -13.95]) {
          const c = pick(["#c98a48", "#b5733a", "#d9a45f", "#8b5a2b"]);
          addI("sph", x, 0.95, z, 0.13, 0.065, 0.075, c, rand(-0.2, 0.2));
        }
      for (const y of [1.82, 2.32]) for (let x = x0 + 0.2; x < x1 - 0.2; x += 0.26) addI("sph", x, y + 0.06, -15.25, 0.12, 0.06, 0.1, pick(["#c98a48", "#a8662f", "#e0b070"]));
    });
  }

  function fruitBin(cx: number, cz: number) {
    const W = 2.4;
    const Lz = 7;
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    scene.add(g);
    const wood = M(0xeba878, { roughness: 0.7 });
    const dark = M(0xd18d5c, { roughness: 0.7 });
    const lite = M(0xf7c39d, { roughness: 0.7 });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.09, 0.14, 0.09, 0x8a5a33, sx * (W / 2 - 0.1), 0.07, sz * (Lz / 2 - 0.1), g);
    box(W, 0.1, Lz, dark, 0, 0.17, 0, g);
    for (const s of [-1, 1]) {
      box(0.09, 0.72, Lz, wood, s * (W / 2 - 0.045), 0.52, 0, g);
      box(W, 0.72, 0.09, wood, 0, 0.52, s * (Lz / 2 - 0.045), g);
    }
    for (let z = -Lz / 2 + 0.45; z < Lz / 2; z += 0.88) for (const s of [-1, 1]) box(0.02, 0.6, 0.05, lite, s * (W / 2 + 0.005), 0.5, z, g);
    for (let x = -W / 2 + 0.4; x < W / 2; x += 0.8) for (const s of [-1, 1]) box(0.05, 0.6, 0.02, lite, x, 0.5, s * (Lz / 2 + 0.005), g);
    box(W, 0.04, Lz, 0xf3b78c, 0, 0.88, 0, g).scale.set(1.02, 1, 1.003);
    g.children[g.children.length - 1].visible = false;
    box(W - 0.18, 0.45, Lz - 0.18, 0xb97b52, 0, 0.45, 0, g);
    obst(cx - W / 2, cx + W / 2, cz - Lz / 2, cz + Lz / 2);
    const base = 0.68;
    const sec: { x0: number; x1: number; z0: number; z1: number; r: number; col: () => string; sy: number; sx?: number }[] = [
      { x0: -1.1, x1: 0, z0: -3.4, z1: -1.6, r: 0.085, col: () => pick(["#f28a1a", "#f59a2a", "#ee7f12"]), sy: 1 },
      { x0: 0, x1: 1.1, z0: -3.4, z1: -1.6, r: 0.075, col: () => pick(["#f6dc35", "#f2d22b"]), sy: 0.85, sx: 1.25 },
      { x0: -1.1, x1: 0, z0: -1.6, z1: 0.2, r: 0.08, col: () => pick(["#d7262e", "#c21f2a", "#e0393f"]), sy: 0.92 },
      { x0: 0, x1: 1.1, z0: -1.6, z1: 0.2, r: 0.08, col: () => pick(["#8cc63f", "#9fd24f", "#7db536"]), sy: 0.92 },
    ];
    decorJobs.push(() => {
      for (const s of sec)
        for (let z = s.z0 + s.r; z <= s.z1 - s.r + 0.001; z += s.r * 2.02)
          for (let x = s.x0 + s.r; x <= s.x1 - s.r + 0.001; x += s.r * 2.02) {
            const bump = 0.1 * (1 - Math.pow(x / 1.2, 2));
            addI("sph", cx + x, base + s.r + bump, cz + z, s.r * (s.sx || 1), s.r * s.sy, s.r, s.col(), rand(0, 3));
          }
      for (let z = 0.2 + 0.14; z < 1.75; z += 0.28) for (let x = -1.1 + 0.14; x < 1.1; x += 0.28) addI("melon", cx + x, base + 0.13 + 0.06 * (1 - x * x), cz + z, 0.13, 0.13, 0.13, 0, rand(0, 3));
      for (let z = 1.75 + 0.22; z < 3.4; z += 0.42) for (let x = -1.1 + 0.27; x < 1.1; x += 0.52) addI("wm", cx + x, base + 0.2, cz + z, 0.2, 0.26, 0.2, 0, rand(-0.2, 0.2), 0, Math.PI / 2);
    });
  }

  function crate(x: number, z: number, ry = 0, w = 0.7, d = 0.5, h = 0.32, fill?: { r: number; cols: string[]; sx?: number; sy?: number }) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    scene.add(g);
    const wd = M(0xc48d4e, { roughness: 0.8 });
    const wd2 = M(0x9c6a35, { roughness: 0.8 });
    box(w, 0.03, d, wd2, 0, 0.03, 0, g);
    for (const y of [0.07, 0.17, 0.27]) {
      for (const s of [-1, 1]) {
        box(w, 0.07, 0.025, wd, 0, y, (s * d) / 2, g);
        box(0.025, 0.07, d, wd, (s * w) / 2, y, 0, g);
      }
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.04, h, 0.04, wd2, (sx * w) / 2, h / 2, (sz * d) / 2, g);
    const cs = Math.cos(ry);
    const sn = Math.sin(ry);
    const hw = (Math.abs(w * cs) + Math.abs(d * sn)) / 2;
    const hd = (Math.abs(w * sn) + Math.abs(d * cs)) / 2;
    obst(x - hw, x + hw, z - hd, z + hd);
    if (fill)
      decorJobs.push(() => {
        g.updateMatrixWorld(true);
        const v = new THREE.Vector3();
        for (let a = -w / 2 + fill.r; a <= w / 2 - fill.r + 0.001; a += fill.r * 2.05)
          for (let b = -d / 2 + fill.r; b <= d / 2 - fill.r + 0.001; b += fill.r * 2.05) {
            v.set(a, h - fill.r * 0.3, b);
            g.localToWorld(v);
            addI("sph", v.x, v.y, v.z, fill.r * (fill.sx || 1), fill.r * (fill.sy || 1), fill.r, pick(fill.cols), rand(0, 3));
          }
      });
    return g;
  }

  function crateStand(cx: number, cz: number) {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    scene.add(g);
    const wd = M(0xb07a3e, { roughness: 0.75 });
    const wd2 = M(0x8c5a2b, { roughness: 0.75 });
    for (const ze of [-1.55, 1.55]) {
      for (const s of [-1, 1]) {
        const l = box(0.09, 1.6, 0.09, wd2, s * 0.5, 0.76, ze, g);
        l.rotation.z = s * 0.42;
      }
      box(1.3, 0.07, 0.07, wd2, 0, 0.5, ze, g);
      box(0.6, 0.07, 0.07, wd2, 0, 1.25, ze, g);
    }
    box(0.12, 0.1, 3.2, wd2, 0, 1.52, 0, g);
    const trays: { t: THREE.Group; s: number; top: boolean }[] = [];
    for (const s of [-1, 1])
      for (const [ox, oy] of [
        [0.42, 1.0],
        [0.74, 0.52],
      ]) {
        const t = new THREE.Group();
        t.position.set(s * ox, oy, 0);
        t.rotation.z = -s * 0.3;
        g.add(t);
        box(0.62, 0.04, 3.0, wd, 0, 0, 0, t);
        for (const e of [-1, 1]) {
          box(0.62, 0.12, 0.04, wd, 0, 0.06, e * 1.5, t);
          box(0.04, 0.12, 3.0, wd, e * 0.31, 0.06, 0, t);
        }
        for (let z = -1.0; z <= 1.0; z += 1) box(0.62, 0.12, 0.03, wd, 0, 0.06, z, t);
        trays.push({ t, s, top: oy > 0.8 });
      }
    obst(cx - 1.12, cx + 1.12, cz - 1.62, cz + 1.62);
    decorJobs.push(() => {
      g.updateMatrixWorld(true);
      const v = new THREE.Vector3();
      for (const { t, s, top } of trays) {
        const kind = s < 0 ? (top ? "tomato" : "carrot") : top ? "lettuce" : "potato";
        const r = { tomato: 0.07, carrot: 0.05, lettuce: 0.1, potato: 0.06 }[kind];
        for (let a = -0.26 + r; a <= 0.26 - r + 0.001; a += r * 2.05)
          for (let b = -1.45 + r; b <= 1.45 - r; b += r * 2.05) {
            v.set(a, 0.03 + r * 0.85, b);
            t.localToWorld(v);
            if (kind === "tomato") addI("sph", v.x, v.y, v.z, r, r * 0.82, r, pick(["#e32b22", "#d42419", "#ef3b2c"]));
            else if (kind === "lettuce") addI("ico", v.x, v.y, v.z, r, r * 0.8, r, pick(["#7ccf4f", "#6cc24a", "#93d866"]), rand(0, 3));
            else if (kind === "potato") addI("sph", v.x, v.y, v.z, r * 1.2, r * 0.8, r, pick(["#c8a06a", "#b98d58"]), rand(0, 3));
            else addI("cone", v.x, v.y, v.z, 0.03, 0.22, 0.03, pick(["#f28c28", "#f57c1f"]), rand(-0.3, 0.3), 0, Math.PI / 2 + rand(-0.1, 0.1));
          }
      }
    });
  }

  function produceWall(z0: number, z1: number) {
    const L = z1 - z0;
    const cz = (z0 + z1) / 2;
    const g = new THREE.Group();
    g.position.set(0, 0, cz);
    scene.add(g);
    box(0.06, 2.0, L, 0xffffff, 19.95, 1.0, 0, g);
    box(0.9, 0.42, L, 0xf0f0f0, 19.55, 0.21, 0, g);
    const tiers = [
      { y: 0.44, d: 0.9 },
      { y: 0.9, d: 0.7 },
      { y: 1.36, d: 0.5 },
    ];
    tiers.forEach((t) => {
      box(t.d, 0.04, L, 0xffffff, 20 - t.d / 2, t.y, 0, g);
      box(0.02, 0.06, L, 0xd9e8d0, 20 - t.d, t.y - 0.02, 0, g);
    });
    for (let z = -L / 2; z <= L / 2 + 0.01; z += L / 6) box(0.9, 1.4, 0.04, 0xeeeeee, 19.55, 0.7, z, g);
    obst(19.08, 20, z0, z1);
    decorJobs.push(() => {
      const seq = [
        ["pear", "avocado", "lime", "pepper"],
        ["onion", "pear", "pepper", "avocado", "lime"],
        ["cauli", "eggp", "leek", "pepper", "eggp"],
      ];
      tiers.forEach((t, ti) => {
        let z = z0 + 0.1;
        let k = ti;
        while (z < z1 - 0.2) {
          const end = Math.min(z1 - 0.1, z + 1.2);
          const kind = seq[ti][k++ % seq[ti].length];
          for (; z < end; z += 0.17)
            for (let x = 20 - t.d + 0.12; x < 19.9; x += 0.17) {
              const y = t.y + 0.02;
              if (kind === "pear") {
                addI("sph", x, y + 0.06, z, 0.06, 0.065, 0.06, "#c8d44a");
                addI("sph", x, y + 0.14, z, 0.04, 0.045, 0.04, "#c8d44a");
              } else if (kind === "avocado") addI("sph", x, y + 0.06, z, 0.055, 0.075, 0.055, "#2f5a1f");
              else if (kind === "lime") addI("sph", x, y + 0.05, z, 0.05, 0.05, 0.05, "#5fb83a");
              else if (kind === "onion") addI("sph", x, y + 0.055, z, 0.06, 0.055, 0.06, "#c9a15a");
              else if (kind === "pepper") addI("sph", x, y + 0.06, z, 0.06, 0.065, 0.06, pick(["#e63946", "#ffca3a", "#38b000"]));
              else if (kind === "eggp") addI("sph", x, y + 0.055, z, 0.055, 0.055, 0.12, "#4b1f6e", 0, 0, 0);
              else if (kind === "leek") addI("cyl", x, y + 0.03, z, 0.025, 0.03, 0.14, "#f2f5e8", 0, Math.PI / 2);
              else if (kind === "cauli") {
                addI("ico", x, y + 0.08, z, 0.08, 0.07, 0.08, "#f4f1e4");
                addI("ico", x, y + 0.05, z, 0.095, 0.045, 0.095, "#5d9c3b");
              }
            }
        }
      });
    });
  }

  function scaleCounter(x: number, z: number) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    scene.add(g);
    box(0.8, 0.9, 0.55, 0xf4a521, 0, 0.45, 0, g);
    box(0.95, 0.06, 0.68, 0xffffff, 0, 0.93, 0, g);
    box(0.5, 0.14, 0.42, 0x9aa1a8, 0, 1.03, 0, g, { metalness: 0.5, roughness: 0.35 });
    box(0.44, 0.02, 0.36, 0x4a4f55, 0, 1.11, 0, g, { metalness: 0.7, roughness: 0.3 });
    for (const s of [-1, 1]) put(g, sphM(0.025, s < 0 ? 0xe63946 : 0x3a86ff), s * 0.12, 1.03, 0.22);
    put(g, cylM(0.025, 0.025, 0.6, 0x4a4f55), 0.25, 1.25, -0.15);
    const scr = canvasTex(256, 192, (c, w, h) => {
      c.fillStyle = "#1f6fd1";
      c.fillRect(0, 0, w, h);
      c.fillStyle = "#fff";
      c.fillRect(30, 30, 40, 130);
      for (let i = 0; i < 5; i++) c.fillRect(90, 40 + i * 25, 120 - i * 10, 10);
    });
    const sm = track(new THREE.MeshStandardMaterial({ map: scr, emissive: 0xffffff, emissiveMap: scr, emissiveIntensity: 0.6 }));
    const mon = box(0.5, 0.38, 0.04, 0x2b2f33, 0.25, 1.62, -0.15, g);
    mon.rotation.y = 0.5;
    const s = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.32), sm);
    s.position.set(0, 0, 0.021);
    mon.add(s);
    obst(x - 0.5, x + 0.5, z - 0.36, z + 0.36);
  }

  function checkout(cx: number, cz: number, n: number) {
    const g = new THREE.Group();
    g.position.set(cx, 0, cz);
    scene.add(g);
    box(0.9, 0.86, 3.2, 0x7a4a2a, 0, 0.43, 0, g, { roughness: 0.6 });
    const gran = canvasTex(256, 256, (c, w, h) => {
      c.fillStyle = "#e9eaec";
      c.fillRect(0, 0, w, h);
      for (let i = 0; i < 2500; i++) {
        c.fillStyle = pick(["#555", "#888", "#a9a9a9", "#333"]);
        c.fillRect(Math.random() * w, Math.random() * h, 2, 2);
      }
    });
    box(0.96, 0.05, 3.26, track(new THREE.MeshStandardMaterial({ map: gran, roughness: 0.3 })), 0, 0.885, 0, g);
    box(0.6, 0.02, 1.5, 0x1d1d1d, 0, 0.92, -0.75, g, { roughness: 0.9 });
    box(0.32, 0.012, 0.28, 0x222222, 0, 0.915, 0.45, g, { emissive: 0xff2020, emissiveIntensity: 0.35 });
    box(0.6, 0.02, 0.9, 0xbfc5ca, 0, 0.915, 1.1, g, { metalness: 0.5 });
    put(g, cylM(0.025, 0.025, 0.45, 0x333333), 0.32, 1.12, 0.45);
    const scr = canvasTex(256, 192, (c, w, h) => {
      c.fillStyle = "#0d3b66";
      c.fillRect(0, 0, w, h);
      c.fillStyle = "#7bdff2";
      c.font = "bold 34px Arial";
      c.fillText("VR MARKET", 22, 52);
      c.fillStyle = "#fff";
      c.font = "24px Arial";
      c.fillText("Lane " + n + " open", 22, 110);
      c.fillText("Welcome!", 22, 150);
    });
    const mon = box(0.04, 0.3, 0.42, 0x222222, 0.32, 1.42, 0.45, g);
    const sm = new THREE.Mesh(new THREE.PlaneGeometry(0.38, 0.26), track(new THREE.MeshStandardMaterial({ map: scr, emissive: 0xffffff, emissiveMap: scr, emissiveIntensity: 0.7 })));
    sm.rotation.y = -Math.PI / 2;
    sm.position.x = -0.021;
    mon.add(sm);
    put(g, cylM(0.035, 0.035, 2.6, 0xaaaaaa, 8), -0.35, 1.3, -1.5);
    const lt = box(0.32, 0.32, 0.1, 0xffffff, -0.35, 2.65, -1.5, g, { emissive: 0x22c55e, emissiveIntensity: 0.9 });
    const nt = canvasTex(64, 64, (c) => {
      c.fillStyle = "#16a34a";
      c.fillRect(0, 0, 64, 64);
      c.fillStyle = "#fff";
      c.font = "bold 48px Arial";
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillText(String(n), 32, 35);
    });
    lt.material = track(new THREE.MeshStandardMaterial({ map: nt, emissive: 0xffffff, emissiveMap: nt, emissiveIntensity: 0.8 }));
    obst(cx - 0.5, cx + 1.6, cz - 1.62, cz + 1.62);
  }

  function promoTable(x: number, z: number) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    scene.add(g);
    put(g, cylM(0.85, 0.85, 0.08, 0xc48d4e, 28), 0, 0.72, 0);
    put(g, cylM(0.12, 0.3, 0.7, 0x8c5a2b, 12), 0, 0.35, 0);
    obst(x - 0.9, x + 0.9, z - 0.9, z + 0.9);
    decorJobs.push(() => {
      const rr = 0.19;
      addI("wm", x, 0.76 + rr, z, rr, rr * 1.3, rr, 0, 0, 0, Math.PI / 2);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        addI("wm", x + Math.cos(a) * 0.42, 0.76 + rr, z + Math.sin(a) * 0.42, rr, rr * 1.3, rr, 0, -a, 0, Math.PI / 2);
      }
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * TAU + 0.5;
        addI("wm", x + Math.cos(a) * 0.22, 0.76 + rr * 2.6, z + Math.sin(a) * 0.22, rr, rr * 1.3, rr, 0, -a, 0, Math.PI / 2);
      }
      addI("wm", x, 0.76 + rr * 4.1, z, rr, rr * 1.3, rr, 0, 1, 0, Math.PI / 2);
    });
    postSign("SALE  🍉", "#e3262b", x, z + 0.2, 0, 1.15, 1.0, 0.38);
  }

  function basketModel(color: Color = 0x1f3fd1) {
    const g = new THREE.Group();
    const m = M(color, { roughness: 0.45 });
    box(0.34, 0.02, 0.24, m, 0, 0.01, 0, g);
    for (const s of [-1, 1]) {
      box(0.34, 0.17, 0.015, m, 0, 0.095, s * 0.12, g);
      box(0.015, 0.17, 0.24, m, s * 0.17, 0.095, 0, g);
    }
    const h = put(g, new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.01, 6, 16, Math.PI), M(0x111111)), 0, 0.18, 0);
    h.rotation.y = Math.PI / 2;
    return g;
  }

  /* ---------------- Shopping cart model ---------------- */
  function makeCart(withHands = false) {
    const g = new THREE.Group();
    const chrome = M(0xd2d6db, { metalness: 0.85, roughness: 0.28 });
    const parts: THREE.BufferGeometry[] = [];
    const tm = new THREE.Matrix4();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    function wire(a: [number, number, number], b: [number, number, number], r = 0.0065) {
      const A = new THREE.Vector3(...a);
      const B = new THREE.Vector3(...b);
      const len = A.distanceTo(B);
      const geo = new THREE.CylinderGeometry(r, r, len, 5, 1, true);
      const q = new THREE.Quaternion().setFromUnitVectors(up, B.clone().sub(A).normalize());
      geo.applyMatrix4(tm.compose(A.clone().add(B).multiplyScalar(0.5), q, one));
      parts.push(geo);
    }
    const bx = 0.25;
    const tx = 0.3;
    const bz0 = -0.45;
    const bz1 = 0.38;
    const tz0 = -0.56;
    const tz1 = 0.46;
    const by = 0.5;
    const ty = 1.0;
    const rect = (x: number, z0: number, z1: number, y: number, r: number) => {
      wire([-x, y, z0], [x, y, z0], r);
      wire([-x, y, z1], [x, y, z1], r);
      wire([-x, y, z0], [-x, y, z1], r);
      wire([x, y, z0], [x, y, z1], r);
    };
    rect(tx, tz0, tz1, ty, 0.012);
    rect(bx, bz0, bz1, by, 0.01);
    rect((tx + bx) / 2, (tz0 + bz0) / 2, (tz1 + bz1) / 2, (ty + by) / 2, 0.007);
    const n = 14;
    const m = 8;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      for (const s of [-1, 1]) wire([s * bx, by, bz0 + (bz1 - bz0) * t], [s * tx, ty, tz0 + (tz1 - tz0) * t]);
    }
    for (let i = 0; i <= m; i++) {
      const t = i / m;
      wire([-bx + 2 * bx * t, by, bz0], [-tx + 2 * tx * t, ty, tz0]);
      wire([-bx + 2 * bx * t, by, bz1], [-tx + 2 * tx * t, ty, tz1]);
    }
    for (let i = 1; i < n; i++) {
      const z = bz0 + ((bz1 - bz0) * i) / n;
      wire([-bx, by, z], [bx, by, z], 0.005);
    }
    for (let i = 1; i < m; i++) {
      const x = -bx + (2 * bx * i) / m;
      wire([x, by, bz0], [x, by, bz1], 0.005);
    }
    const fy = 0.17;
    wire([-0.22, fy, -0.5], [-0.2, fy, 0.42], 0.013);
    wire([0.22, fy, -0.5], [0.2, fy, 0.42], 0.013);
    wire([-0.22, fy, -0.5], [0.22, fy, -0.5], 0.013);
    wire([-0.2, fy, 0.42], [0.2, fy, 0.42], 0.013);
    for (let i = 0; i < 6; i++) {
      const x = -0.17 + i * 0.068;
      wire([x, fy + 0.01, -0.48], [x, fy + 0.01, 0.4], 0.005);
    }
    for (const s of [-1, 1]) {
      wire([s * 0.2, fy, 0.42], [s * 0.3, ty + 0.02, 0.5], 0.014);
      wire([s * 0.22, fy, -0.5], [s * bx, by, bz0], 0.012);
      wire([s * 0.22, fy, -0.2], [s * bx, by, -0.2], 0.01);
      wire([s * 0.3, ty, tz1], [s * 0.31, 1.03, 0.58], 0.014);
    }
    const wm = new THREE.Mesh(mergeGeos(parts), chrome);
    wm.castShadow = true;
    g.add(wm);
    const green = M(0x39b54a, { roughness: 0.4 });
    const h = put(g, cylM(0.03, 0.03, 0.68, green, 14), 0, 1.03, 0.58);
    h.rotation.z = Math.PI / 2;
    for (const s of [-1, 1]) put(g, sphM(0.035, green), s * 0.34, 1.03, 0.58);
    for (const s of [-1, 1]) box(0.06, 0.07, 0.08, green, s * 0.3, 1.0, -0.55, g);
    const lab = canvasTex(256, 48, (c) => {
      c.fillStyle = "#ffffff";
      c.fillRect(0, 0, 256, 48);
      c.fillStyle = "#e3262b";
      c.font = "900 30px Arial Black, Impact";
      c.fillText("VR", 34, 36);
      c.fillStyle = "#1f9d3a";
      c.fillText("MARKET", 84, 36);
    });
    const lm = track(new THREE.MeshStandardMaterial({ map: lab }));
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.07, 0.012), [green, green, green, green, lm, lm]);
    p.position.set(0, 0.95, 0.47);
    p.rotation.x = -0.15;
    g.add(p);
    /* child seat flap */
    box(0.4, 0.14, 0.015, green, 0, 0.87, 0.44, g);
    const wheels: THREE.Mesh[] = [];
    const wmat = M(0x2b2b2b, { roughness: 0.8 });
    for (const [x, z] of [
      [-0.2, -0.47],
      [0.2, -0.47],
      [-0.19, 0.4],
      [0.19, 0.4],
    ]) {
      box(0.02, 0.1, 0.04, chrome, x, 0.12, z, g);
      const w = put(g, cylM(0.055, 0.055, 0.035, wmat, 14), x, 0.056, z);
      w.rotation.z = Math.PI / 2;
      wheels.push(w);
    }
    g.userData.wheels = wheels;
    if (withHands) {
      const handsG = new THREE.Group();
      g.add(handsG);
      g.userData.hands = handsG;
      const skin = M(0xe8b796, { roughness: 0.7 });
      const sleeve = M(0x3a5f9a, { roughness: 0.8 });
      for (const s of [-1, 1]) {
        const hand = new THREE.Group();
        hand.position.set(s * 0.2, 1.035, 0.58);
        handsG.add(hand);
        const palm = put(hand, new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.07, 4, 10), skin), 0, 0.005, 0.005);
        palm.rotation.z = Math.PI / 2;
        for (let f = 0; f < 4; f++) {
          const fi = put(hand, new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.03, 3, 6), skin), s * (-0.03 + f * 0.02) * -1, -0.01, -0.035);
          fi.rotation.x = 0.9;
        }
        const arm = put(hand, cylM(0.04, 0.048, 0.42, sleeve, 10), s * 0.05, -0.06, 0.22);
        arm.rotation.x = -1.2;
        arm.rotation.z = s * 0.25;
        const wr = put(hand, cylM(0.033, 0.036, 0.06, skin, 10), s * 0.01, -0.005, 0.05);
        wr.rotation.x = -1.3;
      }
    }
    return g;
  }

  /* ---------------- People ---------------- */
  function makePerson({ shirt, pants, skin, hair, female = false, basket = true, apron = false }: PersonLook): Person {
    const g = new THREE.Group();
    const legs: THREE.Group[] = [];
    const arms: THREE.Group[] = [];
    const S = M(shirt, { roughness: 0.8 });
    const P = M(pants, { roughness: 0.85 });
    const K = M(skin, { roughness: 0.7 });
    const H = M(hair, { roughness: 0.9 });
    for (const s of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(s * 0.1, 0.92, 0);
      g.add(hip);
      box(0.15, 0.86, 0.17, P, 0, -0.43, 0, hip);
      box(0.16, 0.08, 0.27, 0x1e1e1e, 0, -0.88, 0.04, hip);
      legs.push(hip);
    }
    box(0.36, 0.16, 0.24, P, 0, 0.97, 0, g);
    if (female) put(g, cylM(0.2, 0.24, 0.62, S, 10), 0, 1.33, 0);
    else box(0.46, 0.64, 0.26, S, 0, 1.33, 0, g);
    if (apron) box(0.4, 0.55, 0.02, 0x22a447, 0, 1.18, 0.14, g);
    for (const s of [-1, 1]) {
      const sh = new THREE.Group();
      sh.position.set(s * (female ? 0.27 : 0.3), 1.58, 0);
      g.add(sh);
      box(0.13, 0.26, 0.14, S, 0, -0.12, 0, sh);
      box(0.1, 0.36, 0.11, K, 0, -0.43, 0, sh);
      put(sh, sphM(0.055, K), 0, -0.64, 0);
      arms.push(sh);
    }
    put(g, cylM(0.06, 0.07, 0.1, K, 10), 0, 1.68, 0);
    put(g, sphM(0.14, K), 0, 1.84, 0);
    const hr = put(g, new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 10, 0, TAU, 0, Math.PI * 0.55), H), 0, 1.86, -0.012);
    hr.rotation.x = -0.25;
    if (female) box(0.28, 0.38, 0.1, H, 0, 1.68, -0.1, g);
    for (const s of [-1, 1]) put(g, sphM(0.017, 0x1a1a1a), s * 0.05, 1.86, 0.127, false);
    if (basket) {
      const b = basketModel(0x1f3fd1);
      b.position.set(0, -0.78, 0.05);
      b.rotation.y = Math.PI / 2;
      arms[1].add(b);
    }
    return { g, legs, arms };
  }

  /* ---------------- Product models ---------------- */
  const B: Record<ProductKey, () => THREE.Group> = {
    apple() {
      const g = new THREE.Group();
      put(g, sphM(0.085, 0xd7262e, { roughness: 0.35 }), 0, 0.08, 0).scale.set(1, 0.9, 1);
      put(g, cylM(0.005, 0.006, 0.045, 0x5a3a1a, 5), 0, 0.17, 0);
      const l = put(g, sphM(0.025, 0x3d9b35, {}, 8), 0.022, 0.172, 0);
      l.scale.set(1, 0.3, 0.5);
      return g;
    },
    orange() {
      const g = new THREE.Group();
      put(g, sphM(0.09, 0xf28a1a, { roughness: 0.75 }), 0, 0.09, 0);
      put(g, sphM(0.012, 0x4c8a2a, {}, 6), 0, 0.178, 0);
      return g;
    },
    melon() {
      const g = new THREE.Group();
      put(g, new THREE.Mesh(new THREE.SphereGeometry(0.13, 18, 12), melonMat), 0, 0.13, 0);
      return g;
    },
    watermelon() {
      const g = new THREE.Group();
      const m = put(g, new THREE.Mesh(new THREE.SphereGeometry(0.19, 20, 14), wmMat), 0, 0.19, 0);
      m.scale.set(1, 1.3, 1);
      m.rotation.z = Math.PI / 2;
      return g;
    },
    tomato() {
      const g = new THREE.Group();
      put(g, sphM(0.07, 0xe32b22, { roughness: 0.3 }), 0, 0.058, 0).scale.set(1, 0.82, 1);
      const c = put(g, new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.02, 5), M(0x2f8a2f)), 0, 0.118, 0);
      c.rotation.x = Math.PI;
      return g;
    },
    carrot() {
      const g = new THREE.Group();
      const c = put(g, new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.23, 12), M(0xf2801f, { roughness: 0.7 })), 0, 0.033, 0);
      c.rotation.z = Math.PI / 2;
      for (let i = 0; i < 3; i++) {
        const l = put(g, new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.12, 5), M(0x3a9b3a)), 0.17, 0.04 + i * 0.01, (i - 1) * 0.015);
        l.rotation.z = -Math.PI / 2 + (i - 1) * 0.3;
      }
      return g;
    },
    lettuce() {
      const g = new THREE.Group();
      put(g, new THREE.Mesh(new THREE.IcosahedronGeometry(0.11, 1), M(0x79c84c, { flatShading: true })), 0, 0.09, 0).scale.set(1, 0.8, 1);
      put(g, new THREE.Mesh(new THREE.IcosahedronGeometry(0.07, 1), M(0xa9e27a, { flatShading: true })), 0, 0.15, 0);
      return g;
    },
    banana() {
      const g = new THREE.Group();
      const y = M(0xf3d23b, { roughness: 0.5 });
      for (let i = 0; i < 4; i++) {
        const t = put(g, new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.024, 6, 12, Math.PI * 0.55), y), 0, 0.145, (i - 1.5) * 0.04);
        t.rotation.z = Math.PI * 1.225;
        t.rotation.y = (i - 1.5) * 0.12;
      }
      put(g, cylM(0.012, 0.012, 0.05, 0x6b4a1f, 6), -0.1, 0.2, 0);
      return g;
    },
    pineapple() {
      const g = new THREE.Group();
      put(g, new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), pineMat), 0, 0.135, 0).scale.set(1, 1.5, 1);
      const lm = M(0x2e8b3a, { flatShading: true });
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        const l = put(g, new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.17, 4), lm), Math.cos(a) * 0.025, 0.33, Math.sin(a) * 0.025);
        l.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
      }
      return g;
    },
    eggplant() {
      const g = new THREE.Group();
      const b = put(g, new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.13, 6, 12), M(0x4b1f6e, { roughness: 0.2 })), 0, 0.05, 0);
      b.rotation.z = Math.PI / 2;
      const c = put(g, new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.05, 6), M(0x3a8a3a)), 0.12, 0.05, 0);
      c.rotation.z = Math.PI / 2;
      return g;
    },
    grapes() {
      const g = new THREE.Group();
      const m = M(0x5e2a84, { roughness: 0.3 });
      const layers: [number, number][] = [
        [1, 0.03],
        [3, 0.07],
        [5, 0.11],
        [6, 0.15],
      ];
      layers.forEach(([n, y], li) => {
        const r = li * 0.022;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + li;
          put(g, sphM(0.028, m, {}, 8), Math.cos(a) * r, y, Math.sin(a) * r, false);
        }
      });
      put(g, cylM(0.006, 0.006, 0.05, 0x5a3a1a, 5), 0, 0.2, 0);
      return g;
    },
    avocado() {
      const g = new THREE.Group();
      put(g, sphM(0.055, 0x2f5a1f, { roughness: 0.8 }), 0, 0.074, 0).scale.set(1, 1.35, 1);
      return g;
    },
    water() {
      const g = new THREE.Group();
      const gl = track(new THREE.MeshStandardMaterial({ color: 0x8fd0ff, transparent: true, opacity: 0.6, roughness: 0.1 }));
      put(g, cylM(0.038, 0.038, 0.2, gl), 0, 0.1, 0);
      put(g, cylM(0.016, 0.038, 0.04, gl), 0, 0.22, 0);
      put(g, cylM(0.017, 0.017, 0.02, 0x1d6fd6), 0, 0.25, 0);
      put(g, cylM(0.039, 0.039, 0.06, track(new THREE.MeshStandardMaterial({ map: bandTex("water", "#1d6fd6", "AQUA") }))), 0, 0.1, 0);
      return g;
    },
    cola() {
      const g = new THREE.Group();
      put(g, cylM(0.042, 0.042, 0.2, 0x2a0f08, 16, { roughness: 0.15 }), 0, 0.1, 0);
      put(g, cylM(0.017, 0.042, 0.05, 0x2a0f08, 16, { roughness: 0.15 }), 0, 0.225, 0);
      put(g, cylM(0.018, 0.018, 0.02, 0xd62828), 0, 0.26, 0);
      put(g, cylM(0.043, 0.043, 0.07, track(new THREE.MeshStandardMaterial({ map: bandTex("cola", "#d62828", "FIZZ") }))), 0, 0.11, 0);
      return g;
    },
    juice() {
      const g = new THREE.Group();
      g.add(labeledBox(0.08, 0.18, 0.06, "#ff9f1c", labelTex("juice", "#ff9f1c", "JUICE", "orange", "#fff", "#ffe08a")));
      put(g, cylM(0.012, 0.012, 0.015, 0x2a9d8f), 0, 0.19, 0);
      return g;
    },
    greentea() {
      const g = new THREE.Group();
      g.add(labeledBox(0.07, 0.17, 0.07, "#2e9e4f", labelTex("tea", "#2e9e4f", "GREEN", "tea", "#fff", "#d8f3a3", "#1b5e20")));
      return g;
    },
    chips() {
      const g = new THREE.Group();
      g.add(labeledBox(0.17, 0.24, 0.055, "#ffcc00", labelTex("chips", "#ffcc00", "CHIPS", "classic salt", "#c1121f", "#ff7b39", "#fff")));
      box(0.17, 0.02, 0.02, 0xd4a800, 0, 0.25, 0, g);
      return g;
    },
    cookies() {
      const g = new THREE.Group();
      g.add(labeledBox(0.2, 0.13, 0.06, "#1d4ed8", labelTex("cookies", "#1d4ed8", "COOKIES", "choco chip", "#fff", "#ffd166", "#5a2d0c", 256, 180)));
      return g;
    },
    cereal() {
      const g = new THREE.Group();
      g.add(labeledBox(0.2, 0.28, 0.07, "#e63946", labelTex("cereal", "#e63946", "SUNNY", "corn flakes", "#fff", "#ffd23f", "#7a2a00", 256, 360)));
      return g;
    },
    coffee() {
      const g = new THREE.Group();
      put(g, cylM(0.05, 0.05, 0.13, 0x3b2314, 16, { roughness: 0.2 }), 0, 0.065, 0);
      put(g, cylM(0.052, 0.052, 0.03, 0xc1121f), 0, 0.145, 0);
      put(g, cylM(0.051, 0.051, 0.06, track(new THREE.MeshStandardMaterial({ map: bandTex("coffee", "#f4e1c1", "COFFEE", "#5a2d0c") }))), 0, 0.065, 0);
      return g;
    },
    pizza() {
      const g = new THREE.Group();
      g.add(labeledBox(0.26, 0.26, 0.035, "#b22222", labelTex("pizza", "#b22222", "PIZZA", "napoli", "#fff", "#ffcf56", "#7a1010", 256, 256)));
      return g;
    },
    soup() {
      const g = new THREE.Group();
      const lab = track(new THREE.MeshStandardMaterial({ map: bandTex("soup", "#ffffff", "SOUP", "#d62828") }));
      const met = M(0xb8bec4, { metalness: 0.8, roughness: 0.3 });
      put(g, new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.11, 18), [lab, met, met]), 0, 0.055, 0);
      return g;
    },
    pasta() {
      const g = new THREE.Group();
      g.add(labeledBox(0.15, 0.22, 0.05, "#1e40af", labelTex("pasta", "#1e40af", "PASTA", "penne", "#fff", "#ffd23f", "#1e3a8a")));
      return g;
    },
    honey() {
      const g = new THREE.Group();
      put(g, cylM(0.05, 0.05, 0.12, track(new THREE.MeshStandardMaterial({ color: 0xf2a900, transparent: true, opacity: 0.88, roughness: 0.15 }))), 0, 0.06, 0);
      put(g, cylM(0.052, 0.052, 0.03, 0xffd23f), 0, 0.135, 0);
      put(g, cylM(0.051, 0.051, 0.05, track(new THREE.MeshStandardMaterial({ map: bandTex("honey", "#fff7d6", "HONEY", "#a15c00") }))), 0, 0.06, 0);
      return g;
    },
    oliveoil() {
      const g = new THREE.Group();
      const gl = track(new THREE.MeshStandardMaterial({ color: 0x556b2f, transparent: true, opacity: 0.9, roughness: 0.15 }));
      put(g, cylM(0.035, 0.035, 0.22, gl), 0, 0.11, 0);
      put(g, cylM(0.014, 0.035, 0.06, gl), 0, 0.25, 0);
      put(g, cylM(0.016, 0.016, 0.03, 0xc9a227, 10, { metalness: 0.7 }), 0, 0.29, 0);
      put(g, cylM(0.036, 0.036, 0.07, track(new THREE.MeshStandardMaterial({ map: bandTex("oil", "#fff7d6", "OLIVA", "#3f5a1a") }))), 0, 0.1, 0);
      return g;
    },
    milk() {
      const g = new THREE.Group();
      g.add(labeledBox(0.09, 0.19, 0.09, "#ffffff", labelTex("milk", "#ffffff", "MILK", "fresh farm", "#1f5fbf", "#9fd3ff", "#0b3d91")));
      const w = M(0xf2f2f2);
      for (const s of [-1, 1]) {
        const r = box(0.092, 0.01, 0.066, w, 0, 0.213, s * 0.022, g);
        r.rotation.x = -s * 0.78;
      }
      box(0.092, 0.03, 0.008, w, 0, 0.245, 0, g);
      return g;
    },
    cheese() {
      const g = new THREE.Group();
      put(g, new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.07, 20, 1, false, 0, Math.PI / 3), M(0xf6c945, { roughness: 0.5 })), 0, 0.035, -0.06);
      return g;
    },
    yogurt() {
      const g = new THREE.Group();
      const lab = track(new THREE.MeshStandardMaterial({ map: bandTex("yog", "#ffd6e5", "YOGURT", "#c2185b") }));
      put(g, new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.036, 0.09, 16, 1, true), lab), 0, 0.045, 0);
      put(g, cylM(0.047, 0.047, 0.008, 0xe63973), 0, 0.094, 0);
      put(g, cylM(0.036, 0.036, 0.004, 0xffffff), 0, 0.002, 0);
      return g;
    },
    butter() {
      const g = new THREE.Group();
      g.add(labeledBox(0.13, 0.055, 0.07, "#ffe066", labelTex("butter", "#ffe066", "BUTTER", "", "#1f5fbf", "#fff3b0", "#000", 256, 120)));
      return g;
    },
    bread() {
      const g = new THREE.Group();
      const b = put(g, new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.17, 6, 14), M(0xc68642, { roughness: 0.8 })), 0, 0.052, 0);
      b.rotation.z = Math.PI / 2;
      b.scale.set(0.8, 1, 1);
      for (let i = -1; i <= 1; i++) {
        const s = box(0.015, 0.01, 0.08, 0xe8c08a, i * 0.07, 0.105, 0, g);
        s.rotation.y = 0.5;
      }
      return g;
    },
    croissant() {
      const g = new THREE.Group();
      const t = put(g, new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.032, 8, 14, Math.PI * 1.15), M(0xd99b4a, { roughness: 0.7 })), 0, 0.03, 0);
      t.rotation.x = -Math.PI / 2;
      t.rotation.z = -0.1;
      t.scale.set(1, 1, 0.7);
      return g;
    },
  };

  /* ---------------- Build the store ---------------- */
  gondola(-13);
  gondola(-7);
  gondola(-1);
  const fz = [-9.6, -8.2, -6.8, -5.4, -4.0, -2.6, -1.2, 0.2, 1.6];
  const fk = ["water", "water", "soda", "soda", "juice", "juice", "tea", "tea", "soda"] as const;
  fz.forEach((z, i) => fridge(-19.525, z, fk[i]));
  dairyUnit(-18, 4.5);
  bakeryCase(8, 16);
  fruitBin(12, -1);
  crateStand(12, -8.5);
  produceWall(-11.5, 3.0);
  scaleCounter(14.6, -5.1);
  checkout(10, 8.5, 1);
  checkout(14.5, 8.5, 2);
  promoTable(5, -4);
  crate(10.25, -6.4, 0.3, 0.7, 0.5, 0.32, { r: 0.085, cols: ["#f28a1a", "#f59a2a"] });
  crate(13.9, -10.9, -0.2, 0.7, 0.5, 0.32, { r: 0.07, cols: ["#c9a15a", "#b88f4a"] });
  crate(4.9, -6.2, 0.5, 0.7, 0.5, 0.32, { r: 0.08, cols: ["#d7262e", "#8cc63f"] });
  crate(17.6, 3.6, 0, 0.7, 0.5, 0.32, { r: 0.09, cols: ["#f2801f", "#ef7a10"] });

  /* signs */
  postSign("Fruits", "#6cc24a", 12, 2.25, 0);
  postSign("Vegetables", "#8e6bc9", 12, -6.8, 0, 2.05, 1.6, 0.55);
  hangSign("COLD DRINKS", "#1d6fd6", -16, -4.2);
  hangSign("SNACKS · BREAKFAST", "#f08c00", -10, -4.2);
  hangSign("PANTRY", "#7b4fc9", -4, -4.2);
  hangSign("OILS · SOUPS", "#c2185b", 2, -4.2);
  hangSign("FRESH FRUITS", "#2f9e44", 8, -4.2);
  hangSign("FARM PRODUCE", "#2f9e44", 16.5, -4.2);
  hangSign("DAIRY", "#2d706b", -7, -13.2, 0, 2.2);
  hangSign("BAKERY", "#d8312f", 12, -12.9, 0, 2.2);
  hangSign("CHECKOUT", "#16a34a", 12.2, 8.5, 0, 3.4);

  /* entrance props: cart corral + baskets */
  for (let i = 0; i < 3; i++) {
    const c = makeCart();
    c.position.set(-6 + i * 0.32, 0, 13.6);
    c.rotation.y = -Math.PI / 2;
    scene.add(c);
  }
  obst(-6.7, -4.7, 13.2, 14.0);
  for (let i = 0; i < 5; i++) {
    const b = basketModel(i % 2 ? 0x2fae4a : 0x1f3fd1);
    b.position.set(3.6, i * 0.09, 14.1);
    scene.add(b);
  }
  obst(3.35, 3.85, 13.95, 14.25);

  /* ---------------- Pickable products ---------------- */
  const pickables: THREE.Group[] = [];
  const pickMeshes: THREE.Mesh[] = [];
  const itemsByKey: Record<string, THREE.Group[]> = {};
  function priceTag(key: ProductKey, x: number, y: number, z: number, rotY: number) {
    const c = CATALOG[key];
    const tex = canvasTex(256, 128, (g) => {
      g.fillStyle = "#ffe14d";
      rrect(g, 0, 0, 256, 128, 14);
      g.fill();
      g.fillStyle = "#c1121f";
      g.fillRect(0, 0, 256, 30);
      g.fillStyle = "#fff";
      g.font = "bold 22px Arial";
      g.textAlign = "center";
      g.fillText(c.name.toUpperCase(), 128, 23);
      g.fillStyle = "#111";
      g.font = "900 64px Arial Black, Impact";
      g.fillText(money(c.price), 128, 102);
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.085), track(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 })));
    m.position.set(x, y, z);
    m.rotation.y = rotY;
    scene.add(m);
  }
  function placeItem(key: ProductKey, x: number, y: number, z: number, sx: number, sz: number) {
    const root = B[key]();
    root.position.set(x, y, z);
    root.rotation.y = Math.atan2(sx - x, sz - z);
    root.userData = { key, stand: new THREE.Vector2(sx, sz), restock: 1 };
    root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.material = Array.isArray(o.material) ? o.material.map((m: THREE.Material) => track(m.clone())) : track(o.material.clone());
        o.userData.root = root;
        o.castShadow = true;
        pickMeshes.push(o);
      }
    });
    scene.add(root);
    pickables.push(root);
    (itemsByKey[key] ||= []).push(root);
    return root;
  }
  function placeRow(key: ProductKey, x: number, y: number, z: number, sx: number, sz: number, n = 3, reserve = true, tag = true) {
    const w = CATALOG[key].w;
    const alongZ = Math.abs(sx - x) > Math.abs(sz - z);
    for (let i = 0; i < n; i++) {
      const o = (i - (n - 1) / 2) * w;
      placeItem(key, alongZ ? x : x + o, y, alongZ ? z + o : z, sx, sz);
    }
    const half = (n * w) / 2 + 0.08;
    if (reserve)
      RES.push({
        x0: alongZ ? x - 0.25 : x - half,
        x1: alongZ ? x + 0.25 : x + half,
        z0: alongZ ? z - half : z - 0.25,
        z1: alongZ ? z + half : z + 0.25,
        y0: y - 0.05,
        y1: y + 0.35,
      });
    if (tag) {
      const dx = sx - x;
      const dz = sz - z;
      const d = Math.hypot(dx, dz);
      priceTag(key, x + (dx / d) * 0.17, y - 0.03, z + (dz / d) * 0.17, Math.atan2(dx, dz));
    }
  }
  const LVL = 0.97;
  /* gondolas */
  placeRow("chips", -13.42, LVL, -6.5, -16, -6.5);
  placeRow("cookies", -13.42, LVL, -2.5, -16, -2.5);
  placeRow("cereal", -12.58, LVL, -7, -10, -7);
  placeRow("coffee", -12.58, LVL, -3, -10, -3);
  placeRow("pizza", -7.42, LVL, -6, -10, -6);
  placeRow("soup", -7.42, LVL, -1.5, -10, -1.5);
  placeRow("pasta", -6.58, LVL, -7, -4, -7);
  placeRow("honey", -6.58, LVL, -2.5, -4, -2.5);
  placeRow("oliveoil", -1.42, LVL, -6, -4, -6);
  placeRow("soup", -1.42, LVL, -1.5, -4, -1.5);
  placeRow("cookies", -0.58, LVL, -7.5, 2, -7.5);
  placeRow("cereal", -0.58, LVL, -3, 2, -3);
  placeRow("chips", -0.58, LVL, 0, 2, 0);
  /* fridges */
  placeRow("water", -19.25, 1.16, -8.2, -16, -8.2);
  placeRow("cola", -19.25, 1.16, -5.4, -16, -5.4);
  placeRow("juice", -19.25, 1.16, -2.6, -16, -2.6);
  placeRow("greentea", -19.25, 1.16, 0.2, -16, 0.2);
  /* dairy */
  placeRow("milk", -14, 1.235, -14.98, -14, -11.8);
  placeRow("cheese", -9, 1.235, -14.98, -9, -11.8);
  placeRow("yogurt", -4, 1.235, -14.98, -4, -11.8);
  placeRow("butter", 1, 1.235, -14.98, 1, -11.8);
  placeRow("milk", 3.5, 0.835, -14.98, 3.5, -11.8);
  /* bakery */
  placeRow("bread", 10, 0.88, -13.9, 10, -11.8, 3, false);
  placeRow("croissant", 13.5, 0.88, -13.9, 13.5, -11.8, 3, false);
  /* fruit bin */
  placeRow("orange", 11.15, 0.86, -3.5, 8, -3.5, 3, false, false);
  placeRow("apple", 11.15, 0.86, -1.7, 8, -1.7, 3, false, false);
  placeRow("melon", 12.85, 0.84, 0.5, 16.5, 0.5, 3, false, false);
  placeRow("watermelon", 12.8, 0.86, 2.4, 16.5, 2.4, 2, false, false);
  priceTag("orange", 10.75, 0.8, -3.5, -Math.PI / 2);
  priceTag("apple", 10.75, 0.8, -1.7, -Math.PI / 2);
  priceTag("melon", 13.25, 0.8, 0.5, Math.PI / 2);
  priceTag("watermelon", 13.25, 0.8, 2.4, Math.PI / 2);
  /* crate stand */
  placeRow("tomato", 11.5, 1.12, -9.3, 8, -9.3, 3, false, false);
  placeRow("carrot", 11.2, 0.66, -7.7, 8, -7.7, 3, false, false);
  placeRow("lettuce", 12.55, 1.13, -8.5, 16.5, -8.5, 3, false, false);
  priceTag("tomato", 10.95, 0.85, -9.3, -Math.PI / 2);
  priceTag("carrot", 10.95, 0.45, -7.7, -Math.PI / 2);
  priceTag("lettuce", 13.05, 0.85, -8.5, Math.PI / 2);
  /* produce wall */
  placeRow("pineapple", 19.3, 0.46, -1, 16.5, -1);
  placeRow("banana", 19.45, 0.92, -4, 16.5, -4);
  placeRow("eggplant", 19.45, 0.92, -7, 16.5, -7);
  placeRow("grapes", 19.45, 0.92, 1.6, 16.5, 1.6);
  placeRow("avocado", 19.45, 0.92, -10, 16.5, -10);

  decorJobs.forEach((f) => f());
  buildInstances();

  return {
    shell,
    ceiling,
    hangers,
    arFloor,
    obstacles,
    pickables,
    pickMeshes,
    itemsByKey,
    B,
    makeCart,
    makePerson,
    basketModel,
    box,
    canvasTex,
    rrect,
    M,
    SKY,
    WH,
    dispose() {
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.InstancedMesh) o.geometry?.dispose();
      });
      disposables.forEach((d) => d.dispose());
    },
  };
}
