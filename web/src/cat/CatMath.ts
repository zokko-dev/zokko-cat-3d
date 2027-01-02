/** 動きの計算に使う小さな関数。角度は度。作業空間（猫は -Y を向く、Z が上、+X が猫の左、背の高さ約 0.43）で計算し、出力のときだけ実寸の Y 上へ直す。 */
import { Quaternion, Vector3 } from 'three';

export const RAD = Math.PI / 180,
  TAU = Math.PI * 2;
export const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** c を中心とする幅 w の山 */
export const bump = (x: number, c: number, w: number) => {
  const u = clamp(1 - Math.abs(x - c) / w);
  return u * u * (3 - 2 * u);
};
/** 1 周を 1 とする正弦・余弦 */
export const sin = (x: number) => Math.sin(TAU * x),
  cos = (x: number) => Math.cos(TAU * x);
export const frac = (x: number) => x - Math.floor(x);
/** -180〜180 に直す */
export const wrap = (d: number) => {
  const a = (d + 180) % 360;
  return (a < 0 ? a + 360 : a) - 180;
};
/** 半減期 half 秒で近づくときの 1 刻みの割合 */
export const chase = (h: number, half: number) => 1 - Math.pow(0.5, h / half);
/** 時定数 tau 秒で近づくときの 1 刻みの割合 */
export const ease = (h: number, tau: number) => 1 - Math.exp(-h / tau);
/** [時刻, 値, 時刻, 値, …] を、止まりを持つ滑らかな線で結ぶ */
export function track(t: number, k: readonly number[]): number {
  if (t <= k[0]) return k[1];
  for (let i = 2; i < k.length; i += 2) if (t <= k[i]) return lerp(k[i - 1], k[i + 1], smooth(k[i - 2], k[i], t));
  return k[k.length - 1];
}
/** 折れ線の表 (X, Y) を滑らかに読む（行き過ぎない 3 次。loco._pch と同じ） */
export class Curve {
  private m: number[];
  constructor(
    private X: readonly number[],
    private Y: readonly number[],
  ) {
    const d = X.slice(1).map((x, i) => (Y[i + 1] - Y[i]) / (x - X[i]));
    this.m = [d[0], ...d.slice(1).map((b, i) => (d[i] * b <= 0 ? 0 : (2 * d[i] * b) / (d[i] + b))), d[d.length - 1]];
  }
  at(x: number): number {
    const { X, Y, m } = this;
    let i = 0;
    while (i < X.length - 2 && x > X[i + 1]) i++;
    const h = X[i + 1] - X[i],
      t = clamp((x - X[i]) / h),
      t2 = t * t,
      t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * Y[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * Y[i + 1] + (t3 - t2) * h * m[i + 1];
  }
}

/** 向き Rz(yaw)·Rx(pitch)·Ry(roll)。pitch+ = 鼻が下、yaw+ = 左 */
export function euler(out: Quaternion, pitch: number, yaw = 0, roll = 0): Quaternion {
  const p = (pitch * RAD) / 2,
    y = (yaw * RAD) / 2,
    r = (roll * RAD) / 2;
  const sp = Math.sin(p),
    cp = Math.cos(p),
    sy = Math.sin(y),
    cy = Math.cos(y),
    sr = Math.sin(r),
    cr = Math.cos(r);
  // (z·x) = (cy·sp, sy·sp, sy·cp, cy·cp)、それに y を掛ける
  const ax = cy * sp,
    ay = sy * sp,
    az = sy * cp,
    aw = cy * cp;
  return out.set(ax * cr - az * sr, ay * cr + aw * sr, az * cr + ax * sr, aw * cr - ay * sr);
}
export const rotX = (out: Quaternion, d: number) => out.set(Math.sin((d * RAD) / 2), 0, 0, Math.cos((d * RAD) / 2));
export const rotY = (out: Quaternion, d: number) => out.set(0, Math.sin((d * RAD) / 2), 0, Math.cos((d * RAD) / 2));
export const rotZ = (out: Quaternion, d: number) => out.set(0, 0, Math.sin((d * RAD) / 2), Math.cos((d * RAD) / 2));

/** 乱数。種が同じなら毎回同じ並び（検査で再現できるように Math.random は使わない） */
export class Dice {
  private s = 0;
  constructor() {
    this.seed();
  }
  seed(s = 20261228) {
    this.s = s;
  }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) | 0;
    let t = Math.imul(this.s ^ (this.s >>> 15), 1 | this.s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number) {
    return a + (b - a) * this.next();
  }
  chance(p: number) {
    return this.next() < p;
  }
}

/** 目標を遅れて追い、わずかに行き過ぎて戻る 2 次系。f:Hz, z:減衰, r:出だしの勢い */
export class Follow {
  y = 0;
  v = 0;
  private x = 0;
  private fresh = true;
  step(x: number, h: number, f: number, z: number, r: number): number {
    if (this.fresh) {
      this.y = this.x = x;
      this.fresh = false;
    }
    const w = TAU * f,
      k1 = (2 * z) / w,
      k2 = Math.max(1 / (w * w), (h * h) / 2 + (h * k1) / 2),
      k3 = (r * z) / w,
      xd = (x - this.x) / h;
    this.x = x;
    this.y += h * this.v;
    this.v += (h * (x + k3 * xd - this.y - k1 * this.v)) / k2;
    return this.y;
  }
  reset(x: number) {
    this.y = this.x = x;
    this.v = 0;
    this.fresh = false;
  }
}

/** 回転ベクトル（ラジアン）との行き来 */
export function toRotVec(q: Quaternion, out: Vector3): Vector3 {
  const s = q.w < 0 ? -1 : 1,
    l = Math.hypot(q.x, q.y, q.z);
  const k = l < 1e-9 ? 2 * s : ((2 * Math.atan2(l, q.w * s)) / l) * s;
  return out.set(q.x * k, q.y * k, q.z * k);
}
export function fromRotVec(out: Quaternion, x: number, y: number, z: number): Quaternion {
  const a = Math.hypot(x, y, z),
    k = a < 1e-9 ? 0.5 : Math.sin(a / 2) / a;
  return out.set(x * k, y * k, z * k, Math.cos(a / 2));
}
