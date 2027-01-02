/** 骨・関節・接地点・IK の目標・当たり判定を重ねて描く。置き場はすべて始めに確保する。 */
import * as THREE from 'three/webgpu';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import type { CatApi } from '../cat/types';
import type { CatProxy } from './CatProxy';
import type { Stage } from './Stage';

export type Layer = 'bones' | 'joints' | 'wire' | 'contacts' | 'ik' | 'colliders';
export const LAYERS: readonly Layer[] = ['bones', 'joints', 'wire', 'contacts', 'ik', 'colliders'];

const LINES = 4096;

export class Debug {
  version = 0;
  readonly on: Record<Layer, boolean> = { bones: false, joints: false, wire: false, contacts: false, ik: false, colliders: false };
  private readonly pos = new Float32Array(LINES * 6);
  private readonly col = new Float32Array(LINES * 6);
  private readonly lines: THREE.Mesh<LineSegmentsGeometry>;
  private n = 0;
  private readonly p = new THREE.Vector3();
  private readonly q = new THREE.Vector3();
  private readonly u = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly other = new THREE.Vector3();
  private readonly net: THREE.SkinnedMesh[] = [];

  constructor(scene: THREE.Scene, private readonly cat: CatApi, private readonly proxy: CatProxy, private readonly stage: Stage) {
    // 拡大率や画素比が変わっても、画面上の線幅は 2 px に保つ。
    const g = new LineSegmentsGeometry().setPositions(this.pos).setColors(this.col);
    const m = new THREE.Line2NodeMaterial({ linewidth: 2, vertexColors: true, depthTest: false, depthWrite: false, toneMapped: false });
    this.lines = new THREE.Mesh(g, m);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 10;
    this.lines.visible = false;
    scene.add(this.lines);
  }

  set(layer: Layer, on: boolean): void {
    this.version++;
    this.on[layer] = on;
    if (layer !== 'wire') return;
    // 猫の側は visible を段階の切り替えに使うので、こちらは layers で隠す
    this.cat.model.group.traverse((o) => (o as THREE.Mesh).isMesh && !this.net.includes(o as THREE.SkinnedMesh) && o.layers[on ? 'disable' : 'enable'](0));
    if (on && !this.net.length) this.weave();
    for (const m of this.net) m.visible = on;
  }

  /** 皮膚の網目。白い地の上に線を重ねる */
  private weave(): void {
    const skin = this.proxy.skin;
    if (!skin) return;
    const ground = new THREE.MeshLambertNodeMaterial({ color: 0xd8d6d0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }), wire = new THREE.MeshBasicNodeMaterial({ color: 0x2a2a28, wireframe: true });
    for (const m of [ground, wire]) {
      const o = new THREE.SkinnedMesh(skin.geometry, m);
      o.bindMode = skin.bindMode;
      o.bind(skin.skeleton, skin.bindMatrix);
      o.morphTargetInfluences = skin.morphTargetInfluences;
      o.onBeforeRender = skin.onBeforeRender;
      o.onBeforeShadow = skin.onBeforeShadow;
      o.frustumCulled = false;
      o.castShadow = m === ground;
      this.net.push(o);
      this.cat.model.group.add(o);
    }
  }

  update(): void {
    this.n = 0;
    const { on, cat } = this;
    if (on.contacts || on.ik)
      for (const f of cat.debug.feet) {
        this.p.set(f.x, f.y + 0.001, f.z);
        if (on.contacts) {
          // 円の大きさは荷重。接地は濃く、浮いている足は薄く
          this.ring(this.p, 0.012 + 0.02 * f.load, f.planted ? 0 : 0.7, f.planted ? 0.5 : 0.72, f.planted ? 0.22 : 0.7);
          if (f.slip > 0) this.line(this.p, this.q.set(f.x, f.y + f.slip * 10, f.z), 0.9, 0, 0);
        }
        if (on.ik) {
          this.q.set(f.tx, f.ty, f.tz);
          this.cross(this.q, 0.014, 0.85, 0.4, 0);
          this.line(this.p, this.q, 0.85, 0.6, 0.3);
        }
      }
    if (on.colliders) {
      for (const c of this.proxy.capsules) {
        const r = c.r;
        this.p.copy(c.a).applyMatrix4(c.bone.matrixWorld);
        this.q.copy(c.b).applyMatrix4(c.bone.matrixWorld);
        this.capsule(this.p, this.q, r);
      }
      for (const s of this.stage.solids) this.solid(s);
    }
    // 当たり判定の手前に骨を描き、骨が集まる所でも関節が見えるように十字を最後に重ねる。
    if (on.bones)
      for (const b of cat.model.skeleton.bones) {
        const parent = b.parent as THREE.Bone | null;
        if (parent?.isBone && (parent.parent as THREE.Bone | null)?.isBone)
          this.spindle(this.q.setFromMatrixPosition(parent.matrixWorld), this.p.setFromMatrixPosition(b.matrixWorld));
      }
    if (on.joints)
      for (const b of cat.model.skeleton.bones) this.cross(this.p.setFromMatrixPosition(b.matrixWorld), 0.004, 1, 0.12, 0.08);

    this.lines.visible = this.n > 0;
    if (!this.n) return;
    const g = this.lines.geometry;
    g.instanceCount = this.n;
    // 各線分の始点と終点は同じバッファを使うので、更新の通知は始点だけでよい。
    g.attributes.instanceStart.needsUpdate = g.attributes.instanceColorStart.needsUpdate = true;
  }

  private line(a: THREE.Vector3, b: THREE.Vector3, r: number, g: number, bl: number): void {
    if (this.n >= LINES) return;
    const i = this.n++ * 6, p = this.pos, c = this.col;
    p[i] = a.x; p[i + 1] = a.y; p[i + 2] = a.z;
    p[i + 3] = b.x; p[i + 4] = b.y; p[i + 5] = b.z;
    for (let k = 0; k < 6; k += 3) {
      c[i + k] = r; c[i + k + 1] = g; c[i + k + 2] = bl;
    }
  }
  private cross(c: THREE.Vector3, s: number, r: number, g: number, b: number): void {
    for (const axis of ['x', 'y', 'z'] as const) {
      this.u.copy(c)[axis] -= s;
      this.v.copy(c)[axis] += s;
      this.line(this.u, this.v, r, g, b);
    }
  }
  private ring(c: THREE.Vector3, s: number, r: number, g: number, b: number): void {
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2, e = ((i + 1) / 20) * Math.PI * 2;
      this.line(this.u.set(c.x + Math.cos(a) * s, c.y, c.z + Math.sin(a) * s), this.v.set(c.x + Math.cos(e) * s, c.y, c.z + Math.sin(e) * s), r, g, b);
    }
  }
  /** a→b に直角な 2 本の向き */
  private frame(a: THREE.Vector3, b: THREE.Vector3): readonly [THREE.Vector3, THREE.Vector3] {
    const { side, other } = this;
    other.copy(b).sub(a);
    side.set(other.y, -other.x, 0);
    if (side.lengthSq() < 1e-10) side.set(1, 0, 0);
    side.normalize();
    other.cross(side).normalize();
    return [side, other];
  }
  /** 骨 1 本。根元寄りがふくらんだ細い菱形 */
  private spindle(a: THREE.Vector3, b: THREE.Vector3): void {
    const [side, other] = this.frame(a, b), r = Math.min(0.005, a.distanceTo(b) * 0.12);
    for (const [d, k] of [[side, r], [side, -r], [other, r], [other, -r]] as const) {
      this.u.copy(a).lerp(b, 0.2).addScaledVector(d, k);
      this.line(a, this.u, 0.02, 0.12, 0.95);
      this.line(this.u, b, 0.02, 0.12, 0.95);
    }
  }
  private capsule(a: THREE.Vector3, b: THREE.Vector3, r: number): void {
    const [side, other] = this.frame(a, b);
    for (const end of [a, b])
      for (let i = 0; i < 12; i++) {
        const s = (i / 12) * Math.PI * 2, e = ((i + 1) / 12) * Math.PI * 2;
        this.line(this.u.copy(end).addScaledVector(side, Math.cos(s) * r).addScaledVector(other, Math.sin(s) * r), this.v.copy(end).addScaledVector(side, Math.cos(e) * r).addScaledVector(other, Math.sin(e) * r), 0.55, 0.2, 0.6);
      }
    for (const [d, k] of [[side, 1], [side, -1], [other, 1], [other, -1]] as const) this.line(this.u.copy(a).addScaledVector(d, r * k), this.v.copy(b).addScaledVector(d, r * k), 0.55, 0.2, 0.6);
  }
  private solid(s: Stage['solids'][number]): void {
    const c = Math.cos(s.yaw), n = Math.sin(s.yaw);
    const at = (o: THREE.Vector3, x: number, y: number, z: number) => o.set(s.x + x * c + z * n, y, s.z - x * n + z * c);
    const low = s.y2 ?? s.y1, k = s.round ? 16 : 4;
    const corner = (i: number): [number, number] => (s.round ? [Math.cos((i / k) * Math.PI * 2) * s.hx, Math.sin((i / k) * Math.PI * 2) * s.hx] : ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const)[i % 4].map((v, j) => v * (j ? s.hz : s.hx)) as [number, number]);
    for (let i = 0; i < k; i++) {
      const [x, z] = corner(i), [X, Z] = corner(i + 1), y = x < 0 ? low : s.y1, Y = X < 0 ? low : s.y1;
      this.line(at(this.u, x, 0, z), at(this.v, X, 0, Z), 0.3, 0.3, 0.3);
      this.line(at(this.u, x, y, z), at(this.v, X, Y, Z), 0.3, 0.3, 0.3);
      this.line(at(this.u, x, 0, z), at(this.v, x, y, z), 0.3, 0.3, 0.3);
    }
  }
}
