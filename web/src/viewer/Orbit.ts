/** 猫のまわりを回るカメラ。猫には付いていくが、向きは人が動かした時だけ変わる。 */
import * as THREE from 'three/webgpu';

export type ViewId = 'whole' | 'front' | 'left' | 'right' | 'back' | 'top' | 'three' | 'face' | 'profile' | 'paws' | 'soles' | 'low';
export type FocusId = 'body' | 'head' | 'paw';
/** yaw は猫の正面からの角度（度）。dist は m。under は床の下からも見られる視点 */
interface View { ja: string; focus: FocusId; yaw: number; pitch: number; dist: number; fov: number; under?: boolean }

export const VIEWS: Record<ViewId, View> = {
  whole: { ja: '全身', focus: 'body', yaw: 38, pitch: 8, dist: 1.2, fov: 26 },
  three: { ja: '斜め', focus: 'body', yaw: 38, pitch: 14, dist: 1.35, fov: 26 },
  front: { ja: '正面', focus: 'body', yaw: 0, pitch: 6, dist: 1.2, fov: 24 },
  left: { ja: '側面', focus: 'body', yaw: 90, pitch: 4, dist: 1.38, fov: 24 },
  right: { ja: '右側面', focus: 'body', yaw: -90, pitch: 4, dist: 1.38, fov: 24 },
  back: { ja: '背面', focus: 'body', yaw: 180, pitch: 8, dist: 1.2, fov: 24 },
  top: { ja: '上面', focus: 'body', yaw: 180, pitch: 88, dist: 1.6, fov: 24 },
  face: { ja: '顔', focus: 'head', yaw: 22, pitch: 3, dist: 0.52, fov: 22 },
  profile: { ja: '横顔', focus: 'head', yaw: 90, pitch: 2, dist: 0.52, fov: 22 },
  paws: { ja: '足先', focus: 'paw', yaw: 28, pitch: 12, dist: 0.42, fov: 24 },
  soles: { ja: '肉球', focus: 'paw', yaw: 160, pitch: -62, dist: 0.36, fov: 24, under: true },
  low: { ja: '猫目線', focus: 'body', yaw: 150, pitch: 5, dist: 0.88, fov: 42 },
};

const RAD = Math.PI / 180;
const ease = (dt: number, tau: number) => 1 - Math.exp(-dt / tau);

export class Orbit {
  readonly camera = new THREE.PerspectiveCamera(26, 1, 0.02, 90);
  view: ViewId = 'whole';
  auto = false;
  /** 画面の端を設定の欄が覆う分（px）。見える所の中央に猫を置く */
  insetRight = 0;
  insetBottom = 0;
  /** 一時的に引く倍率 */
  room = 1;

  private yaw = 0;
  private pitch = 0;
  private dist = 1.5;
  private fov = 26;
  private under = false;
  private readonly pan = new THREE.Vector3();
  private readonly want = { yaw: 0, pitch: 0, dist: 1.5, fov: 26, pan: new THREE.Vector3() };
  private readonly anchor = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly seen = new THREE.Vector3();
  private readonly speed = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private width = 1;
  private height = 1;

  /** sizeOf は体の大きさ（成猫 1）。子猫では、その分だけ寄る */
  constructor(private readonly focusOf: (id: FocusId, out: THREE.Vector3) => void, private readonly headingOf: () => number, private readonly sizeOf: () => number) {
    this.set('whole');
    this.snap();
  }

  get focus(): FocusId {
    return VIEWS[this.view].focus;
  }
  /** 画面の奥へ向かう水平の角度。操作の「前」 */
  get heading(): number {
    return this.yaw + Math.PI;
  }

  set(id: ViewId): void {
    const v = VIEWS[id];
    this.view = id;
    this.under = !!v.under;
    const w = this.want;
    const yaw = this.headingOf() + v.yaw * RAD;
    // 近い方へ回す
    w.yaw = this.yaw + Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw));
    w.pitch = v.pitch * RAD;
    // 縦長の画面では、横幅に体が収まるまで下がる
    w.dist = v.dist * Math.max(1, (v.focus === 'body' ? 1.25 : 0.8) / this.aspect);
    w.fov = v.fov;
    w.pan.set(0, 0, 0);
  }
  /** 直接の指定。撮影用。角度は度で、猫の正面から */
  aim(o: { yaw?: number; pitch?: number; dist?: number; fov?: number }): void {
    const w = this.want;
    if (o.yaw !== undefined) w.yaw = this.headingOf() + o.yaw * RAD;
    if (o.pitch !== undefined) w.pitch = o.pitch * RAD;
    if (o.dist !== undefined) w.dist = o.dist;
    if (o.fov !== undefined) w.fov = o.fov;
    this.under = w.pitch < 0;
  }

  turn(dx: number, dy: number): void {
    this.want.yaw -= dx * 0.0062;
    this.want.pitch = Math.min(89 * RAD, Math.max(this.under ? -89 * RAD : -20 * RAD, this.want.pitch + dy * 0.0055));
  }
  shift(dx: number, dy: number): void {
    const k = (2 * Math.tan((this.fov * RAD) / 2) * this.dist * this.sizeOf()) / this.height;
    this.axes();
    this.want.pan.addScaledVector(this.right, -dx * k).addScaledVector(this.up, dy * k).clampLength(0, 1.5);
  }
  /** px,py は画面の点。寄る時は、その点が動かないように中心もずらす */
  zoom(ratio: number, px = this.width / 2, py = this.height / 2): void {
    const w = this.want, next = Math.min(6, Math.max(0.09, w.dist * ratio)), k = next / w.dist;
    if (k < 1) {
      const s = (2 * Math.tan((w.fov * RAD) / 2) * w.dist * this.sizeOf()) / this.height;
      this.axes();
      w.pan.addScaledVector(this.right, (px - (this.width - this.insetRight) / 2) * s * (1 - k)).addScaledVector(this.up, -(py - (this.height - this.insetBottom) / 2) * s * (1 - k)).clampLength(0, 1.5);
    } else w.pan.multiplyScalar(1 / (k * k));
    w.dist = next;
  }

  resize(width: number, height: number): void {
    const before = this.aspect;
    this.width = width;
    this.height = height;
    if (Math.max(1, 1.25 / before) !== Math.max(1, 1.25 / this.aspect) && this.focus === 'body') this.want.dist *= Math.max(1, 1.25 / this.aspect) / Math.max(1, 1.25 / before);
  }
  private get aspect(): number {
    return (this.width - this.insetRight) / Math.max(1, this.height - this.insetBottom);
  }

  /** すぐに目標へ移る */
  snap(): void {
    this.focusOf(this.focus, this.anchor);
    this.seen.copy(this.anchor);
    this.speed.set(0, 0, 0);
    this.apply(1, 1);
  }
  update(dt: number): void {
    if (this.auto) this.want.yaw += dt * 0.35;
    const t = this.tmp, v = this.speed, last = this.seen;
    this.focusOf(this.focus, t);
    // 猫の速さの分は先に進めておき、走っても置いていかれないようにする。視点を替えた時の飛びは速さに数えない
    if (dt > 1e-4 && t.distanceTo(last) < 12 * dt) {
      const k = ease(dt, 0.16);
      v.x += ((t.x - last.x) / dt - v.x) * k;
      v.z += ((t.z - last.z) / dt - v.z) * k;
    } else v.set(0, 0, 0);
    last.copy(t);
    // 上下は、歩くときの揺れを拾わないようにゆっくり、跳んだときは速く付いていく
    const xz = ease(dt, 0.16), y = ease(dt, 0.28 / (1 + 14 * Math.abs(t.y - this.anchor.y)));
    this.anchor.x += v.x * dt + (t.x - this.anchor.x - v.x * dt) * xz;
    this.anchor.z += v.z * dt + (t.z - this.anchor.z - v.z * dt) * xz;
    this.anchor.y += (t.y - this.anchor.y) * y;
    this.apply(ease(dt, 0.09), ease(dt, 0.16));
  }

  private axes(): void {
    this.right.setFromMatrixColumn(this.camera.matrixWorld, 0);
    this.up.setFromMatrixColumn(this.camera.matrixWorld, 1);
  }

  private apply(fast: number, slow: number): void {
    const w = this.want, c = this.camera;
    this.yaw += (w.yaw - this.yaw) * fast;
    this.pitch += (w.pitch - this.pitch) * fast;
    this.dist *= Math.pow(w.dist / this.dist, slow);
    this.fov += (w.fov - this.fov) * slow;
    this.pan.lerp(w.pan, fast);
    this.target.copy(this.anchor).add(this.pan);
    const cp = Math.cos(this.pitch), far = this.dist * this.sizeOf() * this.room;
    c.position.set(Math.sin(this.yaw) * cp, Math.sin(this.pitch), Math.cos(this.yaw) * cp).multiplyScalar(far).add(this.target);
    // 床の下へは、肉球を見る時だけ
    if (!this.under && c.position.y < 0.012) c.position.y = 0.012;
    c.up.set(0, 1, 0);
    if (Math.abs(cp) < 0.05) c.up.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).multiplyScalar(Math.sign(this.pitch));
    c.lookAt(this.target);
    c.fov = this.fov;
    c.near = Math.max(0.004, Math.min(0.1, far * 0.12));
    c.aspect = this.width / this.height;
    if (this.insetRight || this.insetBottom) c.setViewOffset(this.width, this.height, this.insetRight / 2, this.insetBottom / 2, this.width, this.height);
    else c.clearViewOffset();
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
  }
}
