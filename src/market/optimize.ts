/**
 * Draw-call reduction: merge static meshes that share a material into one mesh.
 *
 * The store is ~770 separate meshes but only ~160 materials; drawing each separately
 * costs far more on a standalone headset (Quest / Pico) than the triangles do. Merged,
 * each material is one draw call (and one shadow draw). Triangles are unchanged.
 *
 * Only call this on things that never move or change shape afterwards. Products,
 * people, the player's hands, wheels and in-VR buttons must be skipped.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export interface MergeOptions {
  /** Return true to leave an object (and everything under it) untouched. */
  skip?: (o: THREE.Object3D) => boolean;
}

/** Merge static meshes under `root` (in root's local space). Returns how many meshes were merged away. */
export function mergeStatic(root: THREE.Object3D, opts: MergeOptions = {}): number {
  root.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const groups = new Map<string, THREE.Mesh[]>();

  const visit = (o: THREE.Object3D) => {
    if (o !== root && opts.skip?.(o)) return;
    if (!o.visible) return;
    const m = o as THREE.Mesh;
    if (m.isMesh && !(m as THREE.SkinnedMesh).isSkinnedMesh && !(m as THREE.InstancedMesh).isInstancedMesh && !Array.isArray(m.material)) {
      const mat = m.material as THREE.Material;
      const g = m.geometry;
      // transparent meshes keep their own draw so they still sort back-to-front
      if (!mat.transparent && g.attributes.position && !g.morphAttributes.position) {
        const key = `${mat.uuid}|${m.castShadow ? 1 : 0}${m.receiveShadow ? 1 : 0}|${g.attributes.uv ? 1 : 0}${g.attributes.color ? 1 : 0}|${m.renderOrder}`;
        let list = groups.get(key);
        if (!list) groups.set(key, (list = []));
        list.push(m);
      }
    }
    for (const c of o.children) visit(c);
  };
  visit(root);

  let removed = 0;
  const mtx = new THREE.Matrix4();
  for (const meshes of groups.values()) {
    if (meshes.length < 2) continue;
    const geos: THREE.BufferGeometry[] = [];
    for (const m of meshes) {
      mtx.multiplyMatrices(rootInv, m.matrixWorld);
      let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      for (const name of Object.keys(g.attributes)) if (!["position", "normal", "uv", "color"].includes(name)) g.deleteAttribute(name);
      if (!g.attributes.normal) g.computeVertexNormals();
      g.applyMatrix4(mtx);
      // a mirrored transform flips the triangles' winding: flip it back
      if (mtx.determinant() < 0) g = flipWinding(g);
      g.clearGroups();
      geos.push(g);
    }
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    const first = meshes[0];
    const out = new THREE.Mesh(merged, first.material);
    out.name = "merged";
    out.castShadow = first.castShadow;
    out.receiveShadow = first.receiveShadow;
    out.renderOrder = first.renderOrder;
    root.add(out);
    for (const m of meshes) m.parent?.remove(m);
    removed += meshes.length - 1;
  }
  return removed;
}

function flipWinding(g: THREE.BufferGeometry) {
  for (const attr of Object.values(g.attributes) as THREE.BufferAttribute[]) {
    const a = attr.array as Float32Array;
    const n = attr.itemSize;
    for (let t = 0; t < attr.count; t += 3) {
      for (let k = 0; k < n; k++) {
        const i1 = (t + 1) * n + k;
        const i2 = (t + 2) * n + k;
        const tmp = a[i1];
        a[i1] = a[i2];
        a[i2] = tmp;
      }
    }
    attr.needsUpdate = true;
  }
  return g;
}

/**
 * Draw every copy of the same product with one InstancedMesh per part (e.g. all
 * the milk cartons' bodies in one draw, their caps in another) instead of one draw
 * per part per copy.
 *
 * The real product meshes stay in the scene, invisible, so picking (raycasts),
 * restocking (the engine scales the product) and everything else keeps working.
 * `sync()` copies their current transforms into the instances each frame (cheap:
 * only products whose scale changed), and `highlight()` shows a product's real
 * meshes instead of its instances while it's pointed at, so its green glow works.
 */
export class ProductInstancer {
  readonly meshes: THREE.InstancedMesh[] = [];
  private entries = new Map<THREE.Object3D, { slots: { im: THREE.InstancedMesh; i: number; mesh: THREE.Mesh }[]; scale: number; shown: boolean }>();
  private zero = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(scene: THREE.Scene, roots: THREE.Object3D[]) {
    const buckets = new Map<string, { root: THREE.Object3D; mesh: THREE.Mesh }[]>();
    for (const root of roots) {
      root.updateMatrixWorld(true);
      const parts: THREE.Mesh[] = [];
      root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) parts.push(o as THREE.Mesh);
      });
      parts.forEach((mesh, j) => {
        if (Array.isArray(mesh.material)) return; // keep multi-material parts as they are
        const g = mesh.geometry;
        const bb = (g.boundingBox ?? (g.computeBoundingBox(), g.boundingBox))!;
        const sig = `${root.userData.key}|${j}|${g.attributes.position.count}|${bb.min.toArray().map((v) => v.toFixed(3))}|${bb.max.toArray().map((v) => v.toFixed(3))}`;
        let list = buckets.get(sig);
        if (!list) buckets.set(sig, (list = []));
        list.push({ root, mesh });
      });
    }
    for (const list of buckets.values()) {
      if (list.length < 2) continue;
      const base = list[0].mesh;
      const mat = (base.material as THREE.Material).clone();
      const im = new THREE.InstancedMesh(base.geometry, mat, list.length);
      im.name = "products";
      im.receiveShadow = base.receiveShadow;
      im.castShadow = false;
      list.forEach(({ root, mesh }, i) => {
        im.setMatrixAt(i, mesh.matrixWorld);
        mesh.visible = false; // still raycastable for picking
        let e = this.entries.get(root);
        if (!e) this.entries.set(root, (e = { slots: [], scale: root.scale.x, shown: false }));
        e.slots.push({ im, i, mesh });
      });
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      scene.add(im);
      this.meshes.push(im);
    }
  }

  has(root: THREE.Object3D) {
    return this.entries.has(root);
  }

  /** Follow restock scaling / picked-and-hidden products. Call once per frame. */
  sync() {
    for (const [root, e] of this.entries) {
      if (root.scale.x === e.scale) continue;
      e.scale = root.scale.x;
      this.write(root, e);
    }
  }

  /** Show the real meshes of a product (for its highlight) instead of its instances. */
  highlight(root: THREE.Object3D, on: boolean) {
    const e = this.entries.get(root);
    if (!e || e.shown === on) return;
    e.shown = on;
    for (const s of e.slots) s.mesh.visible = on;
    this.write(root, e);
  }

  private write(root: THREE.Object3D, e: { slots: { im: THREE.InstancedMesh; i: number; mesh: THREE.Mesh }[]; shown: boolean }) {
    root.updateMatrixWorld(true);
    for (const s of e.slots) {
      s.im.setMatrixAt(s.i, e.shown ? this.zero : s.mesh.matrixWorld);
      s.im.instanceMatrix.needsUpdate = true;
    }
  }

  dispose() {
    for (const im of this.meshes) {
      (im.material as THREE.Material).dispose();
      im.dispose();
    }
  }
}
