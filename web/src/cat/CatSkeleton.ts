/** 全身の姿勢ソルバー。scripts/catpose.py の移植。
 *  体の置き方を表す制御値（腰・胸・頭・足先・尾・顔）から、全部の骨の位置と向きを解く。制御値は 1 本の数値列 Ctl に並べる。 */
import { Matrix4, Quaternion, Vector3 } from 'three';
import type { Pose } from './types.ts';
import { RAD, clamp, lerp, rotX, rotY, rotZ, smooth, wrap } from './CatMath.ts';

export interface Rig {
  names: string[];
  parent: number[];
  head: number[][];
  tail: number[][];
  HS: number;
  sole_f: number[][];
  sole_h: number[][];
  lid_l: number[];
  eye_ax: number[];
  eye_c: number[];
  eye_r: number;
  mouth: number[];
  ear_tip: number[];
  /** 胸の位置が、背骨の一様な弧からずれてよい量（catpose.unshear と同じ値） */
  shear: number;
}

// ---------------------------------------------------------------- 制御値の並び
export type Ctl = Float64Array;
const MID = {
  root_p: 3,
  root_q: 4,
  pel_p: 3,
  pel_q: 4,
  che_p: 3,
  che_q: 4,
  hd_p: 3,
  hd_q: 4,
  tail_q: 4,
  tail_e: 8,
  tail_a: 8,
  jaw: 1,
  tong: 1,
  tcurl: 1,
  /** 舌先を左へ振る角度と、頭の傾きのうち、頭のすぐ後ろの関節（環軸関節）だけで行う分（度） */
  tside: 1,
  atl: 1,
  /** 腹筋を締めて、腹を背のほうへ引き上げる度合い */ abd: 1,
  eye: 2,
  ground: 1,
  br: 1,
  pup: 1,
  puff: 1,
} as const;
/** 左右のある値。scap/clz/cly = 肩甲骨の 回転/背側へ/前へ、wsk = ひげ [前へ, 上へ]、ear = [前へ倒す, 外へ回す, 外へ寝かせる] */
const SIDE = {
  fp: 3,
  f_q: 4,
  hp: 1,
  elb: 1,
  fcurl: 1,
  splay: 1,
  fclaw: 1,
  dew: 1,
  scap: 1,
  clz: 1,
  cly: 1,
  bp: 3,
  b_q: 4,
  mp: 1,
  knee: 1,
  tcu: 1,
  splayh: 1,
  hclaw: 1,
  ear: 3,
  blink: 1,
  lidl: 1,
  brow: 1,
  wsk: 2,
  lip: 2,
  /** 上唇（ひげ袋）を鼻のほうへ引き上げ、上の犬歯を見せる度合い (0-1) */ snr: 1,
} as const;
type Mid = keyof typeof MID;
type Side = keyof typeof SIDE;
export const K = {} as Record<Mid, number>,
  KS = {} as Record<Side, readonly [number, number]>;
/** 向き（四元数）の始まりと、それ以外の番号 */
export const QUATS: number[] = [],
  SCALARS: number[] = [];
let size = 0;
const take = (name: string, n: number) => {
  const o = size;
  size += n;
  if (name.includes('_q')) QUATS.push(o);
  else for (let i = 0; i < n; i++) SCALARS.push(o + i);
  return o;
};
for (const [k, n] of Object.entries(MID)) K[k as Mid] = take(k, n);
for (const [k, n] of Object.entries(SIDE)) KS[k as Side] = [take(k, n), take(k, n)];
export const CTL_SIZE = size;
/** Python 側のチャンネル名（fp_l など）→ 番号 */
export const channel = (name: string): number | undefined =>
  name in MID ? K[name as Mid] : /_[lr]$/.test(name) && name.slice(0, -2) in SIDE ? KS[name.slice(0, -2) as Side][name.endsWith('_l') ? 0 : 1] : undefined;
export const SIGN = [1, -1] as const;

/** 立ち姿（骨の静止姿勢） */
export function restCtl(rig: Rig): Ctl {
  const c = new Float64Array(CTL_SIZE),
    at = (n: string) => rig.names.indexOf(n);
  for (const i of QUATS) c[i + 3] = 1;
  c.set(rig.head[at('pelvis')], K.pel_p);
  c.set(rig.head[at('chest')], K.che_p);
  c.set(rig.head[at('head')], K.hd_p);
  c.set([-22, -42, -52, -44, -24, 0, 20, 34], K.tail_e);
  c[K.ground] = 1;
  c[K.pup] = 0.34;
  for (const s of [0, 1]) {
    const t = s ? '_r' : '_l';
    c.set(rig.tail[at('hand' + t)], KS.fp[s]);
    c.set(rig.tail[at('foot' + t)], KS.bp[s]);
  }
  return c;
}

/** 足ごとの地面（足の真下の高さと法線、作業空間） */
export interface Footing {
  z: number;
  n: Vector3;
}

const HERMITE = 33;
const h00 = new Float64Array(HERMITE),
  h10 = h00.slice(),
  h01 = h00.slice(),
  h11 = h00.slice();
for (let i = 0; i < HERMITE; i++) {
  const t = i / (HERMITE - 1),
    a = t * t,
    b = a * t;
  h00[i] = 2 * b - 3 * a + 1;
  h10[i] = b - 2 * a + t;
  h01[i] = -2 * b + 3 * a;
  h11[i] = b - a;
}

/** 決まった長さの滑らかな曲線（背骨・首） */
class Chain {
  private r: Vector3[];
  private len: number[] = [];
  readonly L: number;
  private u: number[] = [0];
  private d0: Vector3;
  private d1: Vector3;
  private fix: Vector3[] = [];
  private pts = new Float64Array(HERMITE * 3);
  private arc = new Float64Array(HERMITE);
  private at: Vector3[];
  constructor(
    readonly bones: number[],
    end: number,
    H: Vector3[],
  ) {
    this.r = [...bones, end].map((b) => H[b]);
    let L = 0;
    for (let i = 0; i < bones.length; i++) {
      const l = this.r[i].distanceTo(this.r[i + 1]);
      this.len.push(l);
      L += l;
    }
    this.L = L;
    for (const l of this.len) this.u.push(this.u.at(-1)! + l / L);
    this.d0 = this.r[1].clone().sub(this.r[0]).normalize();
    this.d1 = this.r.at(-1)!.clone().sub(this.r.at(-2)!).normalize();
    this.at = this.r.map(() => new Vector3());
    this.curve(this.r[0], this.d0, this.r.at(-1)!, this.d1);
    this.fix = this.r.map((p, i) => p.clone().sub(this.at[i]));
  }
  private end = new Vector3();
  /** 両端の接線の長さを k にした曲線を点にして、長さを返す */
  private trace(p0: Vector3, d0: Vector3, d1: Vector3, k: number): number {
    const { pts, arc, end: e } = this,
      m = this.L * k;
    let sum = 0,
      x = 0,
      y = 0,
      z = 0;
    for (let i = 0, j = 0; i < HERMITE; i++, j += 3) {
      const a = h00[i],
        b = h10[i] * m,
        c = h01[i],
        d = h11[i] * m,
        u = a * p0.x + b * d0.x + c * e.x + d * d1.x,
        v = a * p0.y + b * d0.y + c * e.y + d * d1.y,
        w = a * p0.z + b * d0.z + c * e.z + d * d1.z;
      if (i) sum += Math.sqrt((u - x) * (u - x) + (v - y) * (v - y) + (w - z) * (w - z));
      pts[j] = x = u;
      pts[j + 1] = y = v;
      pts[j + 2] = z = w;
      arc[i] = sum;
    }
    return sum;
  }
  /** 決まった長さになる接線の長さを割線法で探し、関節の位置を at へ書く */
  private curve(p0: Vector3, d0: Vector3, p1: Vector3, d1: Vector3) {
    const { pts, arc, L } = this,
      e = this.end.copy(p1),
      ch = p0.distanceTo(p1);
    if (ch > 0.997 * L)
      e.sub(p0)
        .multiplyScalar((0.997 * L) / ch)
        .add(p0);
    let a = 0.02,
      b = 4,
      fa = this.trace(p0, d0, d1, a) - L,
      fb = this.trace(p0, d0, d1, b) - L;
    if (fa >= 0) this.trace(p0, d0, d1, a);
    else
      for (let i = 0; i < 24 && Math.abs(fb) > 1e-9; i++) {
        const k = b - (fb * (b - a)) / (fb - fa),
          f = this.trace(p0, d0, d1, k) - L;
        if (f * fb < 0) {
          a = b;
          fa = fb;
        } else fa *= 0.5;
        b = k;
        fb = f;
      }
    const total = arc[HERMITE - 1];
    for (let n = 0, i = 1; n < this.at.length; n++) {
      const want = this.u[n] * total;
      while (i < HERMITE - 1 && arc[i] < want) i++;
      const w = clamp((want - arc[i - 1]) / Math.max(arc[i] - arc[i - 1], 1e-12)),
        j = i * 3;
      this.at[n].set(pts[j - 3] + (pts[j] - pts[j - 3]) * w, pts[j - 2] + (pts[j + 1] - pts[j - 2]) * w, pts[j - 1] + (pts[j + 2] - pts[j - 1]) * w);
    }
  }
  private _0 = new Vector3();
  private _1 = new Vector3();
  private _p = new Vector3();
  private _s = new Vector3();
  private _q = new Quaternion();
  private _t = new Quaternion();
  /** 両端の位置と向きから各骨を置き、先端の位置を end へ返す */
  solve(p0: Vector3, q0: Quaternion, p1: Vector3, q1: Quaternion, P: Vector3[], Q: Quaternion[], out: Vector3) {
    const { _0, _1, _p, _s, _q, _t } = this;
    this.curve(p0, _0.copy(this.d0).applyQuaternion(q0), p1, _1.copy(this.d1).applyQuaternion(q1));
    _p.copy(p0);
    for (let i = 0; i < this.bones.length; i++) {
      const b = this.bones[i],
        D = Q[b].copy(q0).slerp(q1, (this.u[i] + this.u[i + 1]) / 2);
      const e = _0
        .copy(this.fix[i + 1])
        .applyQuaternion(_q.copy(q0).slerp(q1, this.u[i + 1]))
        .add(this.at[i + 1]);
      _s.subVectors(this.r[i + 1], this.r[i]);
      D.premultiply(_t.setFromUnitVectors(_1.copy(_s).applyQuaternion(D).normalize(), e.sub(_p).normalize())).normalize();
      P[b].copy(_p);
      _p.add(_s.applyQuaternion(D));
    }
    out.copy(_p);
  }
}

const _m = new Matrix4(),
  _y = new Vector3();
/** x 軸が d、z 軸が ax になる回転。関節の蝶番の軸で決めるので、折りたたみが 90 度を超えても裏返らない */
function hinge(out: Quaternion, d: Vector3, ax: Vector3): Quaternion {
  _y.crossVectors(ax, d);
  return out.setFromRotationMatrix(_m.makeBasis(d, _y, ax));
}

/** 2 本の骨の脚。付け根と先端から膝・肘の位置を解く */
export class Limb {
  private la: number;
  private lb: number;
  private dir: Vector3;
  private pole: Vector3;
  private B1 = new Quaternion();
  private B2 = new Quaternion();
  readonly knee = new Vector3();
  readonly end = new Vector3();
  readonly upper = new Quaternion();
  readonly lower = new Quaternion();
  /** margin = 伸びきる手前で滑らかに頭打ちにする幅（長さに対する割合）。膝・肘が急に伸びて弾けるのを防ぐ */
  constructor(A: Vector3, B: Vector3, C: Vector3, private readonly margin: number) {
    this.la = A.distanceTo(B);
    this.lb = B.distanceTo(C);
    this.dir = C.clone().sub(A).normalize();
    const w = B.clone().sub(A);
    this.pole = w.clone().addScaledVector(this.dir, -w.dot(this.dir)).normalize();
    const ax = this.dir.clone().cross(this.pole);
    hinge(this.B1, w.clone().normalize(), ax).conjugate();
    hinge(this.B2, C.clone().sub(B).normalize(), ax).conjugate();
  }
  /** 膝・肘の曲がる向きが 1 刻みに回ってよい角度（度） */
  static swivel = 10;
  /** 体から見た曲がる向き：この刻みと、決まった前の刻み */
  private now = new Vector3();
  private last = new Vector3();
  private old = new Vector3();
  private known = false;
  /** この刻みの姿勢を確定する */
  commit() {
    this.last.copy(this.now);
    this.known = true;
  }
  /** 前の刻みとのつながりを忘れる */
  forget() {
    this.known = false;
  }
  get length() {
    return this.la + this.lb;
  }
  /** 膝・肘が 30 度まで曲がったときの、付け根から先までの長さ */
  get tight() {
    return Math.sqrt(this.la ** 2 + this.lb ** 2 - 2 * this.la * this.lb * Math.cos(30 * RAD));
  }
  /** 伸びきる手前で滑らかに頭打ちにした長さ */
  soft(d: number): number {
    const L = this.length,
      w = this.margin * L,
      a = 0.9915 * L - w;
    return d <= a ? d : a + w * (1 - Math.exp(-(d - a) / w));
  }
  private u = new Vector3();
  private p = new Vector3();
  private ax = new Vector3();
  private q = new Quaternion();
  private c = new Quaternion();
  solve(p: Vector3, Rb: Quaternion, tgt: Vector3, twist: number) {
    const { u, ax, q, c, la, lb } = this,
      pole = this.p;
    u.subVectors(tgt, p);
    const d = u.length();
    u.multiplyScalar(1 / Math.max(d, 1e-9));
    const d2 = Math.max(this.soft(d), Math.abs(la - lb) * 1.05 + 0.002);
    ax.copy(u).applyQuaternion(c.copy(Rb).conjugate());
    q.setFromUnitVectors(this.dir, ax);
    pole.copy(this.pole).applyQuaternion(q).applyQuaternion(Rb);
    if (twist) {
      const a = twist * RAD;
      ax.crossVectors(u, pole);
      pole.multiplyScalar(Math.cos(a)).addScaledVector(ax, Math.sin(a));
    }
    // 曲がる向きは、前の刻みから急には変えない（膝・肘が裏返って跳ぶのを防ぐ）
    if (this.known) {
      const old = this.old.copy(this.last).applyQuaternion(Rb);
      old.addScaledVector(u, -old.dot(u));
      if (old.lengthSq() > 1e-4) {
        old.normalize();
        const a = Math.atan2(ax.crossVectors(old, pole).dot(u), old.dot(pole)),
          m = Limb.swivel * RAD;
        if (Math.abs(a) > m)
          pole
            .copy(old)
            .multiplyScalar(Math.cos(m))
            .addScaledVector(ax.crossVectors(u, old), Math.sin(m) * Math.sign(a));
      }
    }
    this.now.copy(pole).applyQuaternion(c);
    const ca = clamp((la * la + d2 * d2 - lb * lb) / (2 * la * d2), -1, 1);
    this.knee
      .copy(p)
      .addScaledVector(u, la * ca)
      .addScaledVector(pole, la * Math.sqrt(1 - ca * ca));
    this.end.copy(p).addScaledVector(u, d2);
    ax.crossVectors(u, pole).normalize();
    hinge(this.upper, pole.subVectors(this.knee, p).normalize(), ax).multiply(this.B1);
    hinge(this.lower, pole.subVectors(this.end, this.knee).normalize(), ax).multiply(this.B2);
  }
}

/** 背骨・首が伸びきる手前で p を滑らかに止める */
function stay(o: Vector3, p: Vector3, L: number, top: number, k: number): Vector3 {
  const d = p.distanceTo(o),
    w = k * L,
    a = top * L - w;
  return d <= a
    ? p
    : p
        .sub(o)
        .multiplyScalar((a + w * (1 - Math.exp(-(d - a) / w))) / d)
        .add(o);
}

const TAG = ['_l', '_r'] as const,
  LID_UP = 54,
  LID_LO = 21;

export class CatSolver {
  /** 骨ごとの位置と、静止姿勢からの回転（作業空間） */
  readonly P: Vector3[];
  readonly Q: Quaternion[];
  readonly H: Vector3[];
  readonly T: Vector3[];
  readonly id: Record<string, number> = {};
  readonly tail: number[];
  readonly tailLen: number[];
  readonly spine: Chain;
  readonly neck: Chain;
  /** 足りない長さ（脚が届かなかった量）。検査用 [左前, 右前, 左後, 右後] */
  readonly short = new Float64Array(4);
  /** 脚の伸び具合（1 = 伸びきり）。並びは short と同じ */
  readonly reach = new Float64Array(4);
  /** 膝・肘が 30 度より深く折れてしまう分の近さ。並びは short と同じ */
  readonly fold = new Float64Array(4);
  private off: Vector3[];
  private arm: Limb[];
  private leg: Limb[];
  private limbs: Limb[];
  /** 半目のとき、上まぶたの目尻側を先に下げる角度（度） */ private lidRoll: number;
  private soleF: Vector3[][];
  private soleH: Vector3[][];
  private lid: Vector3[];
  private eyeAx: Vector3[];
  private fur: [number, number][];
  /** 既定の margin と lidRoll は scripts/catpose.py と同じ値 */
  constructor(readonly rig: Rig, { margin = 0.03, lidRoll = 15 } = {}) {
    this.lidRoll = lidRoll;
    const V = (a: number[]) => new Vector3(a[0], a[1], a[2]),
      side = (a: number[], s: number) => new Vector3(a[0] * SIGN[s], a[1], a[2]);
    this.H = rig.head.map(V);
    this.T = rig.tail.map(V);
    this.P = this.H.map((v) => v.clone());
    this.Q = this.H.map(() => new Quaternion());
    rig.names.forEach((n, i) => (this.id[n] = i));
    this.off = this.H.map((h, i) => (rig.parent[i] < 0 ? h.clone() : h.clone().sub(this.H[rig.parent[i]])));
    const id = this.id,
      limb = (a: string, b: string, c: string) => TAG.map((t) => new Limb(this.H[id[a + t]], this.H[id[b + t]], this.H[id[c + t]], margin));
    this.spine = new Chain([id.spine_01, id.spine_02, id.spine_03], id.chest, this.H);
    this.neck = new Chain([id.neck_01, id.neck_02], id.head, this.H);
    this.arm = limb('upperarm', 'forearm', 'hand');
    this.leg = limb('thigh', 'calf', 'foot');
    this.limbs = [...this.arm, ...this.leg];
    this.tail = rig.names.flatMap((n, i) => (/^tail_\d+$/.test(n) ? [i] : []));
    this.tailLen = this.tail.map((b) => this.H[b].distanceTo(this.T[b]));
    this.soleF = [0, 1].map((s) => rig.sole_f.map((p) => side(p, s)));
    this.soleH = [0, 1].map((s) => rig.sole_h.map((p) => side(p, s)));
    this.lid = [0, 1].map((s) => side(rig.lid_l, s));
    this.eyeAx = [0, 1].map((s) => side(rig.eye_ax, s));
    this.fur = (
      [
        ['fur_pelvis', 'pelvis'],
        ['fur_spine', 'spine_02'],
        ['fur_chest', 'chest'],
        ['fur_neck', 'neck_01'],
      ] as const
    )
      .filter(([f]) => f in id)
      .map(([f, b]) => [id[f], id[b]]);
    this.b = [0, 1].map((s) => this.sideBones(TAG[s]));
  }
  private b: ReturnType<CatSolver['sideBones']>[];
  /** 刻みの終わりに 1 度だけ呼ぶ。置き直したときは still = false */
  commit(still = true) {
    for (const l of this.limbs) still ? l.commit() : l.forget();
  }
  private sideBones(t: string) {
    const g = (n: string) => this.id[n + t],
      four = (n: string) => [1, 2, 3, 4].map((i) => this.id[`${n}_0${i}${t}`]);
    return {
      clavicle: g('clavicle'),
      upperarm: g('upperarm'),
      forearm: g('forearm'),
      hand: g('hand'),
      finger: four('finger'),
      fclaw: four('fclaw'),
      dew: g('finger_00'),
      dewClaw: g('fclaw_00'),
      thigh: g('thigh'),
      calf: g('calf'),
      foot: g('foot'),
      toes: g('toes'),
      hclawAll: g('hclaw'),
      toe: four('toe'),
      hclaw: four('hclaw'),
      ear1: g('ear_01'),
      ear2: g('ear_02'),
      eye: g('eye'),
      lidUp: g('lid_up'),
      lidLo: g('lid_lo'),
      brow: g('brow'),
      whisker: g('whisker'),
      lip: g('lip_corner'),
    };
  }
  /** 親の骨に付いた関節の位置を P へ書く */
  private hang(b: number): Vector3 {
    const p = this.rig.parent[b];
    return this.P[b].copy(this.off[b]).applyQuaternion(this.Q[p]).add(this.P[p]);
  }

  private v = Array.from({ length: 12 }, () => new Vector3());
  private q = Array.from({ length: 8 }, () => new Quaternion());
  /** 寝かせた足の裏が地面より下へ出ないところまで足を起こす。足裏が下を向いているときだけ効く（連続） */
  private flat(R: Quaternion, p: Vector3, piv: Vector3, pts: Vector3[], c: Ctl, g: Footing, Rs: Quaternion) {
    const up = this.v[8].set(0, 0, 1).applyQuaternion(Rs).dot(g.n);
    let k = clamp((up - 0.55) / 0.35);
    k = k * k * (3 - 2 * k) * clamp(c[K.ground]);
    if (k <= 0) return;
    const thr = 0.0008,
      v = this.v[9],
      t = this.q[6],
      base = (p.z - g.z) * g.n.z;
    const low = (a: number) => {
      t.copy(R).multiply(rotX(this.q[7], a));
      let m = 9;
      for (const s of pts) m = Math.min(m, v.subVectors(s, piv).applyQuaternion(t).dot(g.n));
      return base + m;
    };
    if (low(0) >= thr) return;
    let lo = 0,
      hi = 55;
    for (let i = 0; i < 11; i++) {
      const m = (lo + hi) / 2;
      if (low(m) < thr) lo = m;
      else hi = m;
    }
    R.multiply(rotX(t, hi * k));
  }

  /** 骨盤と胸の向きから決まる「一様な弧」の先から、実際の胸の位置までのずれ */
  gap(c: Ctl, out: Vector3): Vector3 {
    const { id, off } = this,
      a = this.v[10],
      [, , , , q, qp, qc] = this.q;
    qp.fromArray(c, K.pel_q);
    qc.fromArray(c, K.che_q);
    out.fromArray(c, K.che_p).sub(a.fromArray(c, K.pel_p));
    out.sub(a.copy(off[id.spine_01]).applyQuaternion(qp));
    out.sub(a.copy(off[id.spine_02]).applyQuaternion(q.copy(qp).slerp(qc, 0.25)));
    out.sub(a.copy(off[id.spine_03]).applyQuaternion(q.copy(qp).slerp(qc, 0.5)));
    return out.sub(a.copy(off[id.chest]).applyQuaternion(q.copy(qp).slerp(qc, 0.75)));
  }
  /** 弧からのずれを rig.shear までに抑えるために、骨を解くときに骨盤へ足し、胸と頭から引く量。
   *  ずれが大きいと、背骨が弧にならず 1〜2 関節だけで折れる */
  slide(c: Ctl, out: Vector3): Vector3 {
    const s = this.rig.shear,
      l = this.gap(c, out).length();
    return out.multiplyScalar(l < 1e-6 ? 0 : 0.5 * (1 - (s * Math.tanh(l / s)) / l));
  }
  private che = new Vector3();
  private hd = new Vector3();

  solve(c: Ctl, footing: readonly Footing[], lickNose = false) {
    const { P, Q, H, T, id, v, q, che, hd } = this;
    const Rp = Q[id.pelvis].fromArray(c, K.pel_q),
      Rc = Q[id.chest].fromArray(c, K.che_q),
      Rh = Q[id.head].fromArray(c, K.hd_q);
    P[id.root].fromArray(c, K.root_p);
    Q[id.root].fromArray(c, K.root_q);
    const e = this.slide(c, v[11]);
    P[id.pelvis].fromArray(c, K.pel_p).add(e);
    che.fromArray(c, K.che_p).sub(e);
    hd.fromArray(c, K.hd_p).sub(e);
    const s0 = this.hang(id.spine_01);
    this.spine.solve(s0, Rp, stay(s0, che, this.spine.L, 0.997, 0.01), Rc, P, Q, P[id.chest]);
    const n0 = this.hang(id.neck_01);
    this.neck.solve(v[1].copy(n0), Rc, stay(n0, hd, this.neck.L, 0.992, 0.035), c[K.atl] ? q[3].copy(Rh).multiply(rotY(q[0], -c[K.atl])) : Rh, P, Q, P[id.head]);
    for (let s = 0; s < 2; s++) {
      this.foreleg(c, s, footing[s], Rc);
      this.hindleg(c, s, footing[2 + s], Rp);
      this.face(c, s, Rh);
    }
    for (const b of [id.ribcage, id.belly, id.jaw])
      if (b !== undefined) {
        this.hang(b);
        Q[b].copy(Q[this.rig.parent[b]]);
      }
    Q[id.jaw].copy(Rh).multiply(rotX(q[0], c[K.jaw]));
    if (id.belly !== undefined && c[K.abd]) P[id.belly].add(v[0].set(0, 0, 0.015 * c[K.abd]).applyQuaternion(Q[id.belly]));
    const Rj = Q[id.jaw],
      tg = c[K.tong],
      curl = c[K.tcurl];
    // 鼻を舐める動作にだけ、短くなった口先に合わせて舌を持ち上げる補正を加える。
    const out = lickNose ? smooth(0.003, 0.025, tg) : 0, lick = out * smooth(-14, -74, curl);
    const lift = 0.0025 * Math.min(1, tg / 0.01) + 0.00395 * out;
    this.hang(id.tongue_01).add(v[0].set(0, -tg - 0.0016 * lick, lift).applyQuaternion(Rj));
    Q[id.tongue_01].copy(Rj).multiply(rotX(q[0], -14 * lick));
    this.hang(id.tongue_02);
    const mid = curl * lerp(0.4, 0.78, clamp((-curl - 40) / 60));
    Q[id.tongue_02].copy(Rj).multiply(rotZ(q[0], 0.5 * c[K.tside])).multiply(rotX(q[0], mid - 28 * lick));
    this.hang(id.tongue_03).add(v[0].set(0, -0.0045 * lick, 0).applyQuaternion(Q[id.tongue_02]));
    Q[id.tongue_03].copy(Rj).multiply(rotZ(q[0], c[K.tside])).multiply(rotX(q[0], curl - 50 * lick));
    for (const [f, b] of this.fur) {
      P[f].copy(P[b]);
      Q[f].copy(Q[b]);
    }
    const F = q[1].fromArray(c, K.tail_q),
      D = q[2].copy(Rp);
    for (let i = 0; i < this.tail.length; i++) {
      const b = this.tail[i],
        e = c[K.tail_e + i] * RAD,
        a = c[K.tail_a + i] * RAD,
        d = v[0].set(Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e)).applyQuaternion(F);
      this.hang(b);
      D.premultiply(q[3].setFromUnitVectors(v[1].subVectors(T[b], H[b]).applyQuaternion(D).normalize(), d)).normalize();
      Q[b].copy(D);
    }
  }

  private foreleg(c: Ctl, s: number, g: Footing, Rc: Quaternion) {
    const { P, Q, H, T, v, q } = this,
      b = this.b[s],
      G = SIGN[s],
      arm = this.arm[s],
      X_ = (d: number) => rotX(q[7], d);
    const Rs = q[0].fromArray(c, KS.f_q[s]),
      fp = v[0].set(c[KS.fp[s]], c[KS.fp[s] + 1], c[KS.fp[s] + 2]),
      hand = Q[b.hand].copy(Rs).multiply(X_(c[KS.hp[s]]));
    this.flat(hand, fp, T[b.hand], this.soleF[s], c, g, Rs);
    const wrist = v[1].subVectors(T[b.hand], H[b.hand]).applyQuaternion(hand).negate().add(fp);
    const pc = this.hang(b.clavicle).add(v[2].set(0, -c[KS.cly[s]], c[KS.clz[s]]).applyQuaternion(Rc));
    // 肩甲骨：腕の向きの 4 割だけ一緒に回り、脚を前へ出すと丸ごと前へ、引くと後ろへ滑る。外へ開くぶんは 1/4 だけ付いていく
    const r0 = v[3].subVectors(H[b.hand], H[b.clavicle]),
      r = v[4].subVectors(wrist, pc).applyQuaternion(q[1].copy(Rc).conjugate());
    const al = clamp(wrap((Math.atan2(r.z, r.y) - Math.atan2(r0.z, r0.y)) / RAD) * 0.42, -42, 32) + c[KS.scap[s]];
    pc.add(v[2].set(0, 0.02 * Math.tanh(al / 26), 0).applyQuaternion(Rc));
    const lat = (Math.atan2(r.x * G, Math.hypot(r.y, r.z)) - Math.atan2(r0.x * G, Math.hypot(r0.y, r0.z))) / RAD;
    const Rcl = Q[b.clavicle]
      .copy(Rc)
      .multiply(rotY(q[2], -G * clamp(lat * 0.25, -8, 14)))
      .multiply(X_(al));
    const sh = P[b.upperarm].copy(this.off[b.upperarm]).applyQuaternion(Rcl).add(pc),
      mv = v[5];
    let d = sh.distanceTo(wrist);
    const ex = d - arm.soft(d);
    if (ex > 0) {
      mv.subVectors(wrist, sh).multiplyScalar((0.026 * Math.tanh(ex / 0.026)) / d);
      pc.add(mv);
      sh.add(mv);
      d = sh.distanceTo(wrist);
    } // 猫の肩は骨でつながっていない：最大 24mm 前へ滑る
    const nr = 0.092 - d;
    if (nr > 0) {
      mv.subVectors(sh, wrist).multiplyScalar(Math.min(nr * 0.8, 0.022) / d);
      pc.add(mv);
      sh.add(mv);
    } // 深くたたむときは背側へ逃げる
    arm.solve(sh, Rc, wrist, c[KS.elb[s]] * G);
    this.short[s] = Math.max(0, sh.distanceTo(wrist) - arm.end.distanceTo(sh));
    this.reach[s] = sh.distanceTo(wrist) / arm.length;
    this.fold[s] = Math.max(0, arm.tight - sh.distanceTo(wrist));
    Q[b.upperarm].copy(arm.upper);
    Q[b.forearm].copy(arm.lower);
    P[b.forearm].copy(arm.knee);
    P[b.hand].copy(arm.end);
    const e = c[KS.fclaw[s]],
      fan = c[KS.splay[s]];
    for (let i = 0; i < 4; i++) {
      const f = b.finger[i],
        w = b.fclaw[i];
      this.hang(f);
      Q[f]
        .copy(Rs)
        .multiply(rotZ(q[2], (i - 1.5) * G * fan))
        .multiply(X_(c[KS.fcurl[s]]));
      this.hang(w).add(mv.set(0, -0.0062 * e, -0.0012 * e).applyQuaternion(Q[f]));
      Q[w].copy(Q[f]).multiply(X_(-10 * e));
    }
    this.hang(b.dew);
    Q[b.dew].copy(hand).multiply(rotZ(q[2], -G * (0.5 * fan + c[KS.dew[s]])));
    this.hang(b.dewClaw).add(mv.set(-0.0015 * G * e, -0.0035 * e, -0.0006 * e).applyQuaternion(Q[b.dew]));
    Q[b.dewClaw].copy(Q[b.dew]).multiply(X_(-8 * e));
  }

  private hindleg(c: Ctl, s: number, g: Footing, Rp: Quaternion) {
    const { P, Q, H, T, v, q } = this,
      b = this.b[s],
      G = SIGN[s],
      leg = this.leg[s],
      X_ = (d: number) => rotX(q[7], d);
    const Rs = q[0].fromArray(c, KS.b_q[s]),
      bp = v[0].set(c[KS.bp[s]], c[KS.bp[s] + 1], c[KS.bp[s] + 2]),
      foot = Q[b.foot].copy(Rs).multiply(X_(c[KS.mp[s]])),
      hv = v[1].subVectors(T[b.foot], H[b.foot]),
      hip = this.hang(b.thigh),
      hk = v[2],
      t = q[1];
    this.flat(foot, bp, T[b.foot], this.soleH[s], c, g, Rs);
    const heel = (a: number) =>
        hk
          .copy(hv)
          .applyQuaternion(t.copy(foot).multiply(X_(a)))
          .negate()
          .add(bp),
      over = () => {
        const d = hk.distanceTo(hip);
        return d - leg.soft(d);
      },
      tw = -c[KS.knee[s]] * G; // + で膝が外へ開く
    heel(0);
    const d = hk.distanceTo(hip);
    if (over() > 2e-4) {
      // 届かないときは、かかとを上げて（前では寝かせて）つま先を残す
      const sg = heel(1).distanceTo(hip) < d ? 1 : -1;
      let lo = 0,
        hi = 20;
      for (let i = 0; i < 9; i++) {
        const m = (lo + hi) / 2;
        heel(sg * m);
        if (over() < 2e-4) hi = m;
        else lo = m;
      }
      foot.multiply(X_(sg * hi));
      heel(0);
    }
    leg.solve(hip, Rp, hk, tw);
    const open = (a: number) => {
      v[3]
        .copy(this.off[b.toes])
        .applyQuaternion(t.copy(foot).multiply(X_(a)))
        .normalize();
      return Math.acos(clamp(v[4].subVectors(leg.knee, leg.end).normalize().dot(v[3]), -1, 1)) / RAD;
    };
    if (open(0) > 173) {
      // 飛節は伸びきらない：かかとを少し下げる
      let lo = 0,
        hi = 26;
      for (let i = 0; i < 8; i++) {
        const m = (lo + hi) / 2;
        leg.solve(hip, Rp, heel(-m), tw);
        if (open(-m) > 173) lo = m;
        else hi = m;
      }
      foot.multiply(X_(-hi));
      leg.solve(hip, Rp, heel(0), tw);
    }
    this.short[2 + s] = Math.max(0, hk.distanceTo(hip) - leg.end.distanceTo(hip));
    this.reach[2 + s] = d / leg.length;
    this.fold[2 + s] = Math.max(0, leg.tight - leg.end.distanceTo(hip));
    Q[b.thigh].copy(leg.upper);
    Q[b.calf].copy(leg.lower);
    P[b.calf].copy(leg.knee);
    P[b.foot].copy(leg.end);
    const D = Q[b.toes].copy(Rs).multiply(X_(c[KS.tcu[s]])),
      e = c[KS.hclaw[s]],
      mv = v[5];
    this.hang(b.toes);
    this.hang(b.hclawAll).add(mv.set(0, -0.0055 * e, -0.001 * e).applyQuaternion(D));
    Q[b.hclawAll].copy(D).multiply(X_(-8 * e));
    for (let i = 0; i < 4; i++) {
      const f = b.toe[i],
        w = b.hclaw[i];
      this.hang(f);
      Q[f]
        .copy(D)
        .multiply(rotZ(q[2], (i - 1.5) * G * c[KS.splayh[s]]))
        .multiply(X_(c[KS.tcu[s]] * 0.6));
      this.hang(w).add(mv.set(0, -0.0055 * e, -0.001 * e).applyQuaternion(Q[f]));
      Q[w].copy(Q[f]).multiply(X_(-8 * e));
    }
  }

  private face(c: Ctl, s: number, Rh: Quaternion) {
    const { Q, v, q } = this,
      b = this.b[s],
      G = SIGN[s],
      X_ = (d: number) => rotX(q[7], d),
      ear = KS.ear[s],
      mv = v[5];
    const turn = (o: Quaternion, k: number, f: number) =>
      o
        .multiply(rotZ(q[1], c[ear + 1] * k * G))
        .multiply(rotY(q[2], c[ear + 2] * k * G))
        .multiply(X_(c[ear] * f));
    this.hang(b.ear1);
    turn(Q[b.ear1].copy(Rh), 1, 1);
    this.hang(b.ear2);
    turn(Q[b.ear2].copy(Q[b.ear1]), 0.25, 0.3);
    const yaw = c[K.eye],
      pitch = c[K.eye + 1],
      bl = c[KS.blink[s]],
      bh = clamp(bl),
      gz = clamp(pitch, -16, 18) * (1 - bh),
      lo = Math.max(-0.35, bl + c[KS.lidl[s]] * (1 - Math.max(bl, 0)));
    this.hang(b.eye);
    Q[b.eye].copy(Rh).multiply(rotZ(q[1], yaw)).multiply(X_(pitch));
    // 上下のまぶたは視線に付いて動く。半目のときは目尻側を先に下げる
    this.hang(b.lidUp);
    Q[b.lidUp]
      .copy(Rh)
      .multiply(q[1].setFromAxisAngle(this.eyeAx[s], -G * this.lidRoll * 4 * bh * (1 - bh) * RAD))
      .multiply(q[2].setFromAxisAngle(this.lid[s], (LID_UP * bl + 0.62 * gz) * G * RAD));
    this.hang(b.lidLo);
    Q[b.lidLo].copy(Rh).multiply(q[1].setFromAxisAngle(this.lid[s], (-LID_LO * lo + 0.38 * gz) * G * RAD));
    this.hang(b.brow).add(
      mv
        .set(0, -0.0006, 0.003)
        .multiplyScalar(this.rig.HS * c[KS.brow[s]])
        .applyQuaternion(Rh),
    );
    Q[b.brow].copy(Rh);
    const w0 = c[KS.wsk[s]],
      w1 = c[KS.wsk[s] + 1];
    const up = c[KS.snr[s]];
    this.hang(b.whisker).add(mv.set((0.0008 * G * w0) / 20 + 0.001 * G * up, (-0.0014 * w0) / 20 + 0.003 * up, (0.0008 * w1) / 15 + 0.0095 * up).applyQuaternion(Rh));
    Q[b.whisker]
      .copy(Rh)
      .multiply(rotZ(q[1], -G * w0))
      .multiply(rotY(q[2], -G * w1));
    const l0 = c[KS.lip[s]],
      l1 = c[KS.lip[s] + 1],
      arm = v[6].subVectors(this.H[b.lip], this.H[this.id.jaw]),
      jaw = c[K.jaw];
    this.hang(b.lip).add(
      mv
        .set(0.0004 * G * l0, 0.001 * l0, 0.001 * l1)
        .add(v[7].copy(arm).applyQuaternion(X_(jaw * 0.36)))
        .sub(arm)
        .applyQuaternion(Rh),
    );
    Q[b.lip].copy(Rh).multiply(X_(jaw * 0.3));
  }
}

export const SCALE = 0.58;
const _q = new Quaternion(),
  _v = new Vector3();
/** 解いた骨を、描画側の並び（親から見た位置と回転、実寸 Y 上）へ書く。order[i] = 出力 i 番目の骨の、ソルバーでの番号, unit = 世界での 1 作業寸法（子猫では小さくなる） */
export function writePose(out: Pose, S: CatSolver, order: Int32Array, unit = SCALE) {
  const root = S.id.root,
    r = out.root,
    w = (a: Float32Array, o: number, p: Vector3, q: Quaternion, k = SCALE) => {
      a[o] = p.x * k;
      a[o + 1] = p.z * k;
      a[o + 2] = -p.y * k;
      a[o + 3] = q.x;
      a[o + 4] = q.z;
      a[o + 5] = -q.y;
      a[o + 6] = q.w;
    };
  w(r, 0, S.P[root], S.Q[root], unit);
  for (let i = 0; i < order.length; i++) {
    const b = order[i],
      p = S.rig.parent[b];
    if (p < 0) w(out.local, i * 7, _v.set(0, 0, 0), _q.identity());
    else {
      _q.copy(S.Q[p]).conjugate();
      _v.subVectors(S.P[b], S.P[p]).applyQuaternion(_q);
      w(out.local, i * 7, _v, _q.multiply(S.Q[b]));
    }
  }
}
