/** 溜めて高く跳ぶ：溜めの姿勢、狙う所の探し方、縁へのぶら下がりとよじ登り。踏み切ってから着くまでは CatJump が受け持つ。長さは作業寸法、角度は度。 */
import { Quaternion, Vector3 } from 'three';
import { CTL_SIZE, K, KS, SCALE, SIGN, type CatSolver, type Ctl } from './CatSkeleton.ts';
import { type Anchor, type Clip, type Motion, place } from './CatAnimation.ts';
import type { Foot, Terrain } from './CatFootIK.ts';
import { type Dip, type JumpPlan, type Spring, Trunk } from './CatJump.ts';
import { Curve, RAD, bump, clamp, euler, lerp, rotX, rotZ, smooth, track, wrap } from './CatMath.ts';

/** これより短い押し方は、溜めない普通のジャンプ（秒）。FULL まで押し続けると、いちばん深く溜まる */
export const TAP = 0.18,
  FULL = 0.9;
/** 一気に乗れる高さと、前足が縁に掛かってよじ登れる高さ、跳べる距離 [溜め 0, 溜め 1] */
const LEAP = [0.65 / SCALE, 1.1 / SCALE],
  GRIP = [1 / SCALE, 1.85 / SCALE],
  FAR = [1.05, 1.6 / SCALE];

// ---------------------------------------------------------------- 溜めの姿勢
/** 溜めの節目の時刻：立ち姿、深く座った形、体を折り畳んだ形 */
const AT = [0, 0.18, 0.4, FULL];
const POSE = {
  /** 重心の前後と高さ、胴の傾き、丸まり、頭の傾き */
  y: new Curve(AT, [-0.035, -0.022, -0.002, -0.022]),
  z: new Curve(AT, [0.376, 0.333, 0.212, 0.163]),
  phi: new Curve(AT, [1, -9, -40, -15]),
  kap: new Curve(AT, [2, 14, 24, 76]),
  nose: new Curve(AT, [2, -1, -4, -6]),
  /** 頭を、胸からの決まった所より前へ・上へ */
  headY: new Curve(AT, [-0.004, -0.005, -0.006, 0.006]),
  headZ: new Curve(AT, [-0.01, -0.011, -0.012, -0.014]),
  mp: new Curve(AT, [3, -18, -56, -66]),
  hp: new Curve(AT, [-3, -4, -4, -16]),
  elb: new Curve(AT, [0, -2, -4, -10]),
  knee: new Curve(AT, [0, 6, 16, 20]),
  blade: new Curve(AT, [0, 0, 0, 0.014]),
};
const TAIL = [
  [-26, -52, -66, -66, -54, -34, -10, 10],
  [-34, -46, -46, -38, -26, -12, 0, 8],
  [-40, -34, -18, -6, 0, 2, 4, 6],
  [-24, -20, -9, -1, 2, 4, 6, 8],
].reduce<number[][]>((t, r) => (r.forEach((x, i) => (t[i] ??= []).push(x)), t), []).map((r) => new Curve(AT, r));
/** 溜めている間の足の置き場所 [左右, 前後]。後足は、立ち姿より前へ集める */
const HIND = [0.086, -0.1],
  FORE = [0.05, -0.3];
/** 足が置き場所からこれだけ離れたら踏み替える。1 歩の秒数 */
const LOOSE = 0.045,
  STRIDE = 0.13;

interface Step {
  /** 置いてある所（骨の先）と向き */ at: Vector3;
  yaw: number;
  from: Vector3;
  fromYaw: number;
  /** 0-1 は宙にある間。1 以上なら床にある */ u: number;
  /** 1 歩の長さ */ span: number;
}
/** 溜めている間の体。腰を落として深く座り、そこから体を折り畳む。足は 1 本ずつ踏み替え、置いた所から滑らせない */
export class Coil {
  on = false;
  /** 溜め始めてからの秒数 */ t = 0;
  readonly at: Anchor = { x: 0, y: 0, z: 0, yaw: 0 };
  /** 向きを変える速さ（度/秒） */ spin = 0;
  /** 離された。後足が床に着き次第、蹴り出す */ go = false;
  /** 蹴り出すまでに、少なくとも沈む秒数 */ least = 0;
  readonly com = new Vector3();
  phi = 0;
  kap = 0;
  nose = 0;
  mp = 0;
  hp = 0;
  readonly steps: Step[];
  private T: Trunk;
  private head: Vector3;
  private v = new Vector3();
  private q = new Quaternion();
  private r = new Quaternion();
  private tread = 0;
  constructor(
    S: CatSolver,
    private std: Ctl,
    private feet: readonly Foot[],
    private terrain: Terrain,
  ) {
    this.T = new Trunk(S);
    this.head = S.H[S.id.head].clone().sub(S.H[S.id.chest]);
    this.steps = feet.map(() => ({ at: new Vector3(), yaw: 0, from: new Vector3(), fromYaw: 0, u: 1, span: 0 }));
  }
  /** 溜まり具合 0-1。離したら、そこで決まる */
  full = 0;
  start(x: number, y: number, z: number, yaw: number) {
    Object.assign(this.at, { x, y, z, yaw });
    this.t = this.tread = this.full = this.spin = 0;
    this.on = true;
    this.go = false;
    this.least = 0;
    for (const [i, s] of this.steps.entries()) {
      const f = this.feet[i];
      s.at.copy(f.at);
      s.from.copy(f.at);
      s.yaw = s.fromYaw = yaw;
      s.u = f.at.z - f.h0 - f.z > 0.006 ? 0 : 1;
      s.span = 0;
    }
  }
  /** 後足が 2 本とも床にあり、体重を受けているか */
  get ready() {
    return this.t >= this.least && this.steps.every((s, i) => i > 1 || (s.u >= 1 && Math.hypot(s.at.x - this.home(i, this.v).x, s.at.y - this.v.y) < 0.13));
  }
  /** 足 i の、いまの体の向きでの置き場所（世界） */
  private home(i: number, out: Vector3, ahead = 0) {
    const s = i & 1,
      [x, y] = i < 2 ? HIND : FORE,
      a = this.at,
      yaw = (a.yaw + this.spin * ahead) * RAD,
      c = Math.cos(yaw),
      n = Math.sin(yaw),
      px = x * SIGN[s];
    out.set(a.x + px * c - y * n, a.y + px * n + y * c, a.z + this.feet[i].h0);
    // 縁からはみ出す所には置かず、体の側へ寄せる
    for (let k = 0; k < 14; k++) {
      if (this.terrain.probe(out.x, out.y, a.z + 0.12, _f) && Math.abs(_f.z - a.z) < 0.1) {
        out.z = _f.z + this.feet[i].h0;
        break;
      }
      const d = Math.hypot(a.x - out.x, a.y - out.y) || 1;
      out.x += ((a.x - out.x) / d) * 0.02;
      out.y += ((a.y - out.y) / d) * 0.02;
    }
    return out;
  }
  private walk(h: number) {
    const { steps } = this;
    for (const [i, s] of steps.entries()) {
      // 回っている間は、着くころの向きに合わせて少し先へ置く
      const to = this.home(i, this.v, s.u < 1 ? (1 - s.u) * STRIDE + 0.08 : 0);
      if (s.u < 1) {
        s.u = Math.min(1, s.u + h / (this.go ? STRIDE * 0.55 : STRIDE));
        const k = smooth(0, 1, s.u);
        s.at.lerpVectors(s.from, to, k);
        s.at.z += Math.sin(Math.PI * s.u) ** 2 * clamp(0.009 + 0.14 * s.span, 0.009, 0.04);
        s.yaw = s.fromYaw + wrap(this.at.yaw + this.spin * 0.08 - s.fromYaw) * k;
        if (i < 2) {
          // 後足は、折り畳んだ膝をよけて少し外を回す
          const out = 0.035 * SIGN[i] * clamp(s.span / 0.08) * Math.sin(Math.PI * s.u) ** 2;
          s.at.x += out * Math.cos(this.at.yaw * RAD);
          s.at.y += out * Math.sin(this.at.yaw * RAD);
        }
        continue;
      }
      const far = Math.hypot(to.x - s.at.x, to.y - s.at.y),
        mate = steps[i ^ 1],
        // 後足は左から先に集める。短く押しただけのときは踏み替えない
        due = this.go && !this.spin ? i < 2 && far > 0.12 : far > LOOSE || Math.abs(wrap(this.at.yaw - s.yaw)) > 14,
        early = this.t < 0.1 + (i > 1 ? 0.3 : 0);
      if (due && !early && mate.u >= 1 && steps[i ^ 2].u >= 1) {
        s.from.copy(s.at);
        s.fromYaw = s.yaw;
        s.u = 0;
        s.span = far;
      }
    }
    // 溜まりきったら、後足を左右に踏み替えて足場を確かめる
    if (this.t > FULL + 0.12 && !this.go) {
      this.tread += h;
      const i = Math.floor(this.tread / 0.3) & 1,
        s = steps[i];
      if (this.tread % 0.3 < h && s.u >= 1 && steps[i ^ 1].u >= 1 && this.tread % 2.4 < 1.2) {
        s.from.copy(s.at);
        s.fromYaw = s.yaw;
        s.u = s.span = 0;
      }
    }
  }
  /** 1 刻み進め、世界に置いた制御値を c へ書く */
  tick(h: number, c: Ctl) {
    const { T, com, std, v, q, r, at } = this;
    this.t += h;
    at.yaw += this.spin * h;
    if (!this.go) this.full = clamp((this.t - TAP) / (FULL - TAP));
    this.walk(h);
    // 出だしは止まった所から滑らかに。溜まりきったあとも、ごくわずかに沈み続ける
    const t = this.t < 0.1 ? this.t ** 2 / 0.2 : Math.min(this.t - 0.05, FULL),
      deep = smooth(0.35, 0.9, this.t),
      full = smooth(FULL, FULL + 0.3, this.t) * +!this.go,
      sway = full * Math.sin(this.tread * 2 * Math.PI * (1 / 0.6)) * (this.tread % 2.4 < 1.2 ? 1 : 0.25);
    c.set(std);
    com.set(0.006 * sway, POSE.y.at(t), POSE.z.at(t) - 0.003 * full);
    this.phi = POSE.phi.at(t);
    this.kap = POSE.kap.at(t);
    this.nose = POSE.nose.at(t);
    this.mp = POSE.mp.at(t);
    this.hp = POSE.hp.at(t);
    T.set(this.phi, this.kap, com);
    v.copy(this.head).applyQuaternion(q.identity().slerp(T.qc, 0.55)).add(T.che);
    v.y += POSE.headY.at(t);
    v.z += POSE.headZ.at(t);
    v.toArray(c, K.hd_p);
    euler(q, this.nose).toArray(c, K.hd_q);
    T.pel.x += 0.012 * sway;
    T.pel.toArray(c, K.pel_p);
    T.che.toArray(c, K.che_p);
    euler(q, 0, 4 * sway, 3 * sway).multiply(T.qp).toArray(c, K.pel_q);
    T.qc.toArray(c, K.che_q);
    // 尾は後ろへ伸ばし、先だけがときどき跳ねる
    const p = this.t * 2.1,
      tick_ = Math.sin(2 * Math.PI * p) * (0.35 + 0.65 * smooth(-0.2, 0.7, Math.sin(this.t * 2.3 + 0.6)));
    for (let i = 0; i < 8; i++) {
      c[K.tail_e + i] = TAIL[i].at(t) + deep * (i > 4 ? (i - 4) * 3 * Math.max(0, tick_) : 0);
      c[K.tail_a + i] = std[K.tail_a + i] * (1 - smooth(0, 0.35, this.t)) + deep * (i > 4 ? (i - 4) * 7 * tick_ : 0);
    }
    for (const s of [0, 1]) {
      c[KS.mp[s]] = this.mp;
      c[KS.knee[s]] = POSE.knee.at(t);
      c[KS.hp[s]] = this.hp;
      c[KS.elb[s]] = POSE.elb.at(t);
      c[KS.clz[s]] = POSE.blade.at(t);
      c[KS.hclaw[s]] = 0.5 * deep;
      c[KS.ear[s]] = 7 * deep;
      c[KS.ear[s] + 1] = -9 * deep;
      c[KS.wsk[s]] = 16 * deep;
      c[KS.brow[s]] = 0.3 * deep;
    }
    c[K.br] = 0.5 + 0.3 * deep;
    c[K.root_p + 1] = 0;
    place(c, at);
    for (const [i, s] of this.steps.entries()) {
      const front = i > 1,
        o = (front ? KS.fp : KS.bp)[i & 1];
      s.at.toArray(c, o);
      rotZ(q, s.yaw + (front ? 0 : 10 * SIGN[i & 1] * smooth(0.1, 0.4, this.t)));
      if (s.u < 1) q.multiply(rotX(r, (front ? 30 : 12) * clamp(s.span / 0.08) * Math.sin(Math.PI * s.u) ** 2));
      q.toArray(c, (front ? KS.f_q : KS.b_q)[i & 1]);
    }
    return c;
  }
  /** いまの体を、跳ぶ向き yaw の座標で表した始まりの姿勢にする。原点は、後足の中心が溜めの位置に来る所 */
  release(yaw: number, o: Anchor): Pick<Spring, 'com' | 'phi' | 'kap' | 'nose' | 'feet' | 'mp' | 'hp'> & { from: number } {
    const [a, b] = this.steps,
      v = this.v.copy(a.at).add(b.at).multiplyScalar(0.5),
      c = Math.cos(yaw * RAD),
      n = Math.sin(yaw * RAD),
      local = (p: Vector3) => new Vector3((p.x - o.x) * c + (p.y - o.y) * n, -(p.x - o.x) * n + (p.y - o.y) * c, p.z - o.z);
    Object.assign(o, { x: v.x + HIND[1] * n, y: v.y - HIND[1] * c, z: this.at.z, yaw });
    const y = this.at.yaw * RAD,
      w = this.com;
    return {
      com: local(new Vector3(this.at.x + w.x * Math.cos(y) - w.y * Math.sin(y), this.at.y + w.x * Math.sin(y) + w.y * Math.cos(y), this.at.z + w.z)),
      phi: this.phi,
      kap: this.kap,
      nose: this.nose,
      feet: this.steps.map((s) => local(s.at)),
      mp: this.mp,
      hp: this.hp,
      from: wrap(this.at.yaw - yaw),
    };
  }
}
const _f = { z: 0, n: new Vector3() },
  _q = new Quaternion();

// ---------------------------------------------------------------- 狙い
export interface Aim {
  kind: 'leap' | 'climb' | 'wall' | 'free';
  /** 着いたあとの立ち位置（leap, free）、前足を掛ける縁の点（climb）、壁の面の点（wall） */ x: number;
  y: number;
  z: number;
  /** 壁の正面を向く角度（climb, wall）。ほかは跳ぶ向き */ yaw: number;
  cost: number;
  /** leap で、縁から立ち位置までの奥行きと、縁の壁の正面の向き */ rim?: number;
  face?: number;
}
/** 後足の中心 (hx, hy) から跳ぶ向き。すぐ前へ跳ぶだけのときは定まらないので、狙った向きのまま */
function bearing(yaw: number, x: number, y: number, hx: number, hy: number) {
  return yaw + wrap(Math.atan2(x - hx, hy - y) / RAD - yaw) * smooth(0.3, 0.7, Math.hypot(x - hx, y - hy));
}
/** 縁から、着いて立つ所までの奥行き。奥が浅ければ、縁の近くに立つ */
const INSET = [0.24, 0.3, 0.2, 0.17];

/** 前方の、乗れる上面・掴める縁・ぶつかる壁を探す */
export class Aimer {
  private g = { z: 0, n: new Vector3() };
  private p = new Vector3();
  constructor(private T: Terrain) {}
  private level(x: number, y: number, from: number) {
    return this.T.probe(x, y, from, this.g) ? this.g.z : NaN;
  }
  /** (x, y) から yaw の向きに far まで進み、床より高い面の始まり（縁）を、近いほうから順に渡す。中に入れない物に当たったら、そこを壁として渡して終わる */
  private edges(x: number, y: number, z: number, yaw: number, far: number, top: number, each: (d: number, z: number, under: number) => void) {
    const fx = Math.sin(yaw * RAD),
      fy = -Math.cos(yaw * RAD),
      at = (d: number) => this.level(x + fx * d, y + fy * d, top);
    let last = z;
    for (let d = 0.2; d < far; d += 0.05) {
      const h = at(d);
      if (Math.abs(h - last) < 0.12) {
        last = h;
        continue;
      }
      if (h < last) {
        last = h;
        continue;
      }
      let a = d - 0.05,
        b = d;
      for (let i = 0; i < 6; i++) {
        const m = (a + b) / 2,
          k = at(m);
        if (Math.abs(k - last) < 0.12) a = m;
        else b = m;
      }
      each(b, h, last);
      if (Number.isNaN(h)) return;
      last = h;
    }
  }
  /** (x, y) から yaw の向きに far まで進む間にある、高さ top の面の縁までの距離と、そこの壁の正面の向き。無ければ null */
  rim(x: number, y: number, z: number, yaw: number, far: number, top: number): { d: number; face: number } | null {
    let out: { d: number; face: number } | null = null;
    this.edges(x, y, z, yaw, far, top + 0.12, (d, h, under) => {
      if (!out && Math.abs(h - top) < 0.03) out = { d, face: this.facing(x + Math.sin(yaw * RAD) * d, y - Math.cos(yaw * RAD) * d, top, under, yaw) };
    });
    return out;
  }
  /** (x, y) に yaw を向いて立てるか。体の下が平らで、体の入る空きがある */
  private room(x: number, y: number, z: number, yaw: number) {
    const fx = Math.sin(yaw * RAD),
      fy = -Math.cos(yaw * RAD);
    for (const [f, s] of SOLES) if (!(Math.abs(this.level(x + fx * f - fy * s, y + fy * f + fx * s, z + 0.12) - z) < 0.03)) return false;
    for (const f of [-0.05, 0.3]) if (this.T.push(this.p.set(x + fx * f, y + fy * f, z + 0.36), 0.15)) return false;
    return true;
  }
  /** 縁の前を昇り、上へ入って止まるまで、体が横の物に触れないか */
  private path(x: number, y: number, z: number, fx: number, fy: number, d: number, to: number, top: number) {
    const ok = (k: number, h: number) => !this.T.push(this.p.set(x + fx * k, y + fy * k, h), 0.17);
    return ok(d - 0.32, lerp(z, top, 0.5) + 0.2) && [d - 0.25, d, to, to + 0.28].every((k) => ok(k, top + 0.34));
  }
  /** 縁の点 (x, y) での壁の正面の向き。平らな縁が続いていなければ NaN */
  private facing(x: number, y: number, z: number, under: number, yaw: number, top = z + 0.12) {
    const fx = Math.sin(yaw * RAD),
      fy = -Math.cos(yaw * RAD),
      d = [-0.09, 0.09].map((s) => {
        let w = NaN;
        this.edges(x - fx * 0.32 - fy * s, y - fy * 0.32 + fx * s, under, yaw, 0.6, top, (e, h) => {
          if (Number.isNaN(w) && (Math.abs(h - z) < 0.03 || Number.isNaN(h))) w = e;
        });
        return w;
      });
    return yaw - Math.atan2(d[1] - d[0], 0.18) / RAD;
  }
  /** 縁を掴んで登れるか：縁の下に後足の着く壁があり、上に体の収まる奥行きと幅がある */
  private grip(x: number, y: number, z: number, yaw: number) {
    const fx = Math.sin(yaw * RAD),
      fy = -Math.cos(yaw * RAD),
      p = this.p;
    for (const [f, s] of LID) if (!(Math.abs(this.level(x + fx * f - fy * s, y + fy * f + fx * s, z + 0.1) - z) < 0.02)) return false;
    for (const down of [0.12, 0.4, 0.76])
      for (const s of [-0.1, 0.1]) {
        // 縁の真下が壁の中で、その手前は空いている
        if (!this.T.push(p.set(x + fx * 0.03 - fy * s, y + fy * 0.03 + fx * s, z - down), 0.005)) return false;
        if (this.T.push(p.set(x - fx * 0.16 - fy * s, y - fy * 0.16 + fx * s, z - down), 0.1)) return false;
      }
    return this.room(x + fx * 0.2, y + fy * 0.2, z, yaw);
  }
  /** 溜め q で、(x, y, z) から yaw の前方へ跳ぶときの、いちばん自然な行き先。前に選んだ物 keep は、少しの差では替えない。hind は後足の中心 */
  find(x: number, y: number, z: number, yaw: number, q: number, keep: Aim | null, hind: { x: number; y: number }): Aim {
    const high = lerp(LEAP[0], LEAP[1], q),
      far = lerp(FAR[0], FAR[1], q),
      hold = lerp(GRIP[0], GRIP[1], q);
    let best: Aim | null = null,
      wall: Aim | null = null;
    const offer = (a: Aim) => {
      if (keep && keep.kind === a.kind && Math.hypot(keep.x - a.x, keep.y - a.y, keep.z - a.z) < 0.12) a.cost -= 0.22;
      if (!best || a.cost < best.cost) best = a;
    };
    for (const off of RAYS) {
      const dir = yaw + off,
        fx = Math.sin(dir * RAD),
        fy = -Math.cos(dir * RAD);
      this.edges(x, y, z, dir, far + 0.25, z + hold + 0.3, (d, top, under) => {
        const rise = top - z,
          ex = x + fx * d,
          ey = y + fy * d,
          cost = Math.abs(off) / 24 + 0.35 * Math.abs(d - 0.75 - 0.12 * rise) + 0.7 * Math.max(0, 1 - rise / high);
        if (rise > 0.15 && rise <= high && d > 0.3)
          for (const e of d < 0.85 ? INSET.toReversed() : INSET) {
            const px = x + fx * (d + e),
              py = y + fy * (d + e);
            if (d + e > far + 0.3 || !this.room(px, py, top, bearing(dir, px, py, hind.x, hind.y)) || !this.path(x, y, z, fx, fy, d, d + e, top)) continue;
            // 壁のすぐ前から斜めに昇ると、前足と腿が壁に触れる。そのときは、正面を向く行き先を選ぶ
            const face = this.facing(ex, ey, top, under, dir),
              slant = Number.isNaN(face) ? 0 : Math.max(0, Math.abs(wrap(face - dir)) - 8) * (1 - smooth(0.9, 1.5, d));
            offer({ kind: 'leap', x: px, y: py, z: top, yaw: dir, cost: cost + slant / 14, rim: e, face });
            break;
          }
        else if (rise > high && rise <= hold && d > 0.45) {
          const n = this.facing(ex, ey, top, under, dir);
          // 縁の端に近ければ、内側へずれて掴む
          if (Math.abs(wrap(n - dir)) < 36)
            for (const s of [0, 0.06, -0.06, 0.12, -0.12]) {
              const gx = ex + Math.cos(n * RAD) * s,
                gy = ey + Math.sin(n * RAD) * s;
              // 壁に沿って斜めに跳びつくことになる所は掴まない
              if (!this.grip(gx, gy, top, n) || Math.abs(wrap(n - Math.atan2(gx - hind.x, hind.y - gy) / RAD)) > 27) continue;
              offer({ kind: 'climb', x: gx, y: gy, z: top, yaw: n, cost: cost + 0.35 + Math.abs(s) });
              break;
            }
        }
        if (Math.abs(off) < 11 && d < 1.5 && !wall && (Number.isNaN(top) || rise > 0.7)) {
          const n = this.facing(ex, ey, top, under, dir, z + hold + 0.3);
          if (Math.abs(wrap(n - dir)) < 40) wall = { kind: 'wall', x: ex, y: ey, z: under, yaw: n, cost: 9 };
        }
      });
    }
    return best ?? wall ?? this.ahead(x, y, z, yaw, far);
  }
  /** 前に何も無いとき：溜めに応じた距離まで。途中に物があれば、その手前 */
  private ahead(x: number, y: number, z: number, yaw: number, far: number): Aim {
    const fx = Math.sin(yaw * RAD),
      fy = -Math.cos(yaw * RAD);
    let d = 0.1;
    // 頭の先が物に触れない所まで
    for (; d < far + 0.62; d += 0.06) {
      const k = this.level(x + fx * d, y + fy * d, z + 0.12);
      if (Number.isNaN(k) || this.T.push(this.p.set(x + fx * d, y + fy * d, Math.min(k, z) + 0.4), 0.14)) break;
    }
    const out = clamp(d - 0.62, 0, far);
    // 縁の近くなどで四つ足がそろわなければ、いちばん近い、立てる所へずらす
    for (const [f, s] of SHIFTS) {
      const px = x + fx * (out + f) - fy * s,
        py = y + fy * (out + f) + fx * s,
        h = this.level(px, py, z + 0.12);
      if (!Number.isNaN(h) && this.room(px, py, h, yaw)) return { kind: 'free', x: px, y: py, z: h, yaw, cost: 9 };
    }
    const h = this.level(x + fx * out, y + fy * out, z + 0.12);
    return { kind: 'free', x: x + fx * out, y: y + fy * out, z: Number.isNaN(h) ? z : h, yaw, cost: 9 };
  }
}
/** 立つときに床が要る所 [前へ, 左へ] と、よじ登るときに縁の上で要る所 */
const SOLES = [
    [0.34, 0.07],
    [0.34, -0.07],
    [0.1, 0],
    [-0.13, 0.09],
    [-0.13, -0.09],
  ] as const,
  LID = [
    [0.05, 0.13],
    [0.05, -0.13],
    [0.05, 0],
    [0.3, 0.11],
    [0.3, -0.11],
    [0.54, 0.08],
    [0.54, -0.08],
  ] as const;
/** 立てる所を探すずらし方 [前へ, 左へ]。近い順 */
const SHIFTS = [-0.45, -0.3, -0.15, 0, 0.15, 0.3].flatMap((f) => [-0.3, -0.15, 0, 0.15, 0.3].map((s) => [f, s] as const)).sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
/** 狙いを探す向き（正面から近い順、度） */
const RAYS = [0, 5, -5, 10, -10, 15, -15, 20, -20, 25, -25, 30, -30, 35, -35];

/** 狙い a へ跳ぶ計画を作る。o には跳ぶ向きの座標の原点が入る */
export function launch(coil: Coil, a: Aim, q: number, o: Anchor): JumpPlan {
  const [l, r] = coil.steps,
    hx = (l.at.x + r.at.x) / 2,
    hy = (l.at.y + r.at.y) / 2,
    nx = Math.sin(a.yaw * RAD),
    ny = -Math.cos(a.yaw * RAD),
    // 後足から見た、行き先
    grip = GRAB,
    tx = a.kind === 'climb' ? a.x - nx * grip.y : a.kind === 'wall' ? 0 : a.x,
    ty = a.kind === 'climb' ? a.y - ny * grip.y : a.kind === 'wall' ? 0 : a.y,
    yaw = a.kind === 'wall' ? a.yaw : a.kind === 'climb' ? Math.atan2(tx - hx, hy - ty) / RAD : bearing(a.yaw, tx, ty, hx, hy),
    s = coil.release(yaw, o),
    c = Math.cos(yaw * RAD),
    n = Math.sin(yaw * RAD),
    // 跳ぶ向きの座標での、世界の点の前後と左右
    fore = (x: number, y: number) => -(x - o.x) * n + (y - o.y) * c,
    side = (x: number, y: number) => (x - o.x) * c + (y - o.y) * n,
    rise = a.kind === 'wall' ? 0 : a.z - o.z;
  const p: Spring = { ...s, kind: a.kind, travel: -fore(a.x, a.y), side: a.kind === 'leap' || a.kind === 'free' ? side(a.x, a.y) : 0, wall: 0, skew: 0, top: rise, apex: 0, yaw: [s.from, 0] };
  const skew = (face: number) => Math.tan(clamp(wrap(face - yaw), -45, 45) * RAD);
  if (a.kind === 'leap') {
    p.wall = p.travel - a.rim!;
    p.skew = Number.isNaN(a.face!) ? 0 : skew(a.face!);
    p.apex = rise + 0.39 + 0.015 * p.travel;
  } else if (a.kind === 'free') {
    const d = Math.max(0, p.travel - 0.2);
    p.apex = 0.4 + clamp(0.24 * d, 0.08 + 0.5 * q, 0.7);
  } else if (a.kind === 'climb') {
    const turn = wrap(a.yaw - yaw);
    p.wall = -fore(a.x, a.y);
    p.skew = skew(a.yaw);
    p.yaw[1] = turn;
    p.hold = [0, 1].map((k) => {
      const sx = HOLD.x * SIGN[k],
        // 縁に沿って左右、壁の向きへ奥
        wx = a.x + Math.cos(a.yaw * RAD) * sx + nx * -HOLD.y,
        wy = a.y + Math.sin(a.yaw * RAD) * sx + ny * -HOLD.y;
      return new Vector3(side(wx, wy), fore(wx, wy), rise + HOLD.z);
    });
    p.grip = new Vector3(side(tx, ty), fore(tx, ty), rise + grip.z);
  } else {
    p.wall = -fore(a.x, a.y);
    // 落ちる間に壁から離れ、頭が触れずに立てる所へ着く
    p.travel = p.wall - 0.74;
    p.apex = lerp(GRIP[0], GRIP[1], q) - 0.18;
  }
  return { dist: 0, rise, run: 0, aim: 0, spring: p };
}
/** 溜めずに、前や台へ跳ぶ計画。沈んだ勢いのまま蹴る。travel は立ち位置から立ち位置まで、rim は乗る面の縁 */
export function hop(travel: number, rise: number, dip: Dip, aim: number, rim: { d: number; face: number } | null, yaw: number): JumpPlan {
  // 高い所へ跳ぶほど、深く沈んで腰を落とし、胸を起こす
  const apex = rim ? rise + 0.39 + 0.015 * travel : Math.max(rise, 0) + 0.4 + clamp(0.24 * Math.max(0, travel - 0.2), 0.08, 0.7),
    e = clamp((apex - 0.5) / 0.95);
  dip.knee = lerp(6, 16, e);
  const spring: Spring = {
    kind: rim ? 'leap' : 'free',
    com: new Vector3(0, lerp(0.005, 0.02, e), lerp(0.305, 0.275, e)), // 重心は、後足の上に残す
    phi: lerp(0, -17, e),
    kap: lerp(22, 26, e),
    nose: lerp(-6, -12, e),
    feet: dip.feet,
    mp: lerp(-26, -52, e),
    hp: lerp(-12, -5, e),
    travel,
    side: 0,
    wall: rim?.d ?? 0,
    skew: rim && !Number.isNaN(rim.face) ? Math.tan(clamp(wrap(rim.face - yaw), -45, 45) * RAD) : 0,
    top: rise,
    apex,
    yaw: [dip.from, 0],
  };
  return { dist: 0, rise, run: 0, aim, spring, dip };
}
/** 掴む瞬間の重心（縁から見た 手前, 高さ）と、前足を掛ける所（左右, 手前, 高さ）。HOLD は Ledge_Hang の前足と同じ */
const GRAB = { y: 0.27, z: -0.42 },
  HOLD = { x: 0.064, y: -0.03, z: 0.02 };

// ---------------------------------------------------------------- 縁
/** クリップの中での縁の位置（scripts/clips_extra.py の LED） */
const LED = { y: -0.56, z: 1.06 };
/** 引き上げを流す速さと、掛かってから登り始めるまでの秒数 [余裕のある高さ, 届くぎりぎりの高さ] */
const HAUL = [1.55, 1.35],
  HANG = [0.12, 0.34];
/** 引き上げのクリップの、始めに体が沈む所 */
const SAG = 0.14;
/** 後足で壁を蹴る：腰から見た、着く所と離れる所の低さ、宙にある秒数、蹴るたびにずり落ちる速さ。引き上げが KICKS を過ぎた足から、縁をまたぐ動きへ移る */
const NEAR_HIP = 0.092,
  FAR_HIP = 0.18,
  FLICK = 0.08,
  SKID = 0.65,
  KICKS = [0.72, 0.69];
/** クリップの体と縁の間に足す、わずかな空き（引き上げの時刻, 値, …）。TOE は壁に着く後足の分 */
const AWAY = [0, 0.012, 0.3, 0.02, 0.5, 0.037, 1.05, 0.039, 1.3, 0.018, 1.6, 0],
  ABOVE = [0.35, 0, 0.7, 0.014, 1.2, 0.034, 1.45, 0.014, 1.7, 0],
  TOE = 0.014;
const LEGS = [0, 1].flatMap((s) => [0, 1, 2].map((i) => KS.bp[s] + i).concat([0, 1, 2, 3].map((i) => KS.b_q[s] + i), KS.mp[s]));
/** 縁に掴まって揺れ、後足で壁を蹴りながら引き上げて乗る */
export class Ledge {
  on = false;
  t = 0;
  /** 縁を掴んでからの秒数 */ since = 0;
  /** 引き上げている */ haul = false;
  /** 登り始めるまでの秒数 */ wait = 0;
  /** 引き上げの速さ */ private pace = 1;
  /** 壁を蹴る後足 [左, 右]：縁から見た高さ、宙にある間の進み（1 以上なら壁にある）、壁に着いてからの秒数、縁をまたぐ動きに移ったか */
  private kicks = [0, 1].map(() => ({ z: 0, from: 0, u: 1, t: 0, over: false }));
  readonly at: Anchor = { x: 0, y: 0, z: 0, yaw: 0 };
  /** 縁の点と高さ */ readonly rim = new Vector3();
  private ahead: Ctl = new Float64Array(CTL_SIZE);
  private hang: Clip;
  private pull: Clip;
  constructor(M: Motion) {
    this.hang = M.clips.get('Ledge_Hang')!;
    this.pull = M.clips.get('Ledge_PullUp')!;
  }
  /** rise = 踏み切った床から縁までの高さ */
  start(x: number, y: number, z: number, yaw: number, rise: number) {
    const hard = smooth(LEAP[1], GRIP[1], rise);
    this.on = true;
    this.haul = false;
    this.t = this.since = 0;
    this.wait = lerp(HANG[0], HANG[1], hard);
    this.pace = lerp(HAUL[0], HAUL[1], hard);
    for (const k of this.kicks) Object.assign(k, { z: NaN, u: 1, t: 0, over: false });
    this.rim.set(x, y, z);
    Object.assign(this.at, { x: x + LED.y * Math.sin(yaw * RAD), y: y - LED.y * Math.cos(yaw * RAD), z: z - LED.z, yaw });
  }
  /** 引き上げきって、もう歩き出せるか */
  get up() {
    return this.haul && this.t * this.pace > 1.86;
  }
  /** まだ手を離して降りられるか */
  get loose() {
    return !this.haul || this.t * this.pace < 0.5;
  }
  /** 1 刻み進める。in = 掴んだ、haul = 引き上げ始めた、done = 乗りきった */
  tick(h: number, c: Ctl): 'in' | 'haul' | 'same' | 'done' {
    const first = this.t === 0 && !this.haul;
    this.t += h;
    this.since += h;
    let out: 'in' | 'haul' | 'same' | 'done' = first ? 'in' : 'same';
    if (!this.haul && this.t > this.wait) {
      this.haul = true;
      this.t = SAG / this.pace; // 体が沈むところは、ぶら下がる間に済んでいる
      out = 'haul';

    }
    if (this.haul) {
      const u = this.t * this.pace;
      this.pull.sample(u, c);
      if (u >= this.pull.seconds) out = 'done';
      // クリップのままだと胸が縁の角に触れるので、越える間だけ手前の上を通す
      // 腰が起きる前に、壁に残った後足を引き上げる（遅れると股が伸びきる）
      this.pull.sample(u + 0.09 * bump(u, 1.17, 0.26), this.ahead);
      for (const o of LEGS) c[o] = this.ahead[o];
      this.clear(c, track(u, AWAY), track(u, ABOVE));
      // 後足が縁をまたぐ間は、つま先を角から離す
      for (const s of [0, 1]) {
        const at = 1.27 + 0.11 * s;
        c[KS.bp[s] + 1] += TOE * (1 - smooth(at - 0.05, at + 0.15, u));
        c[KS.bp[s] + 2] += (s ? 0.042 : 0.026) * bump(u, at + 0.08, 0.2);
      }
      this.scramble(h, u, c);
    } else {
      this.hang.sample(this.t * 0.7, c);
      // 体の重みで腕が伸び、すぐに引き戻す
      const sag = 0.02 * bump(this.t, 0.15, 0.15);
      c[K.pel_p + 2] -= sag;
      c[K.che_p + 2] -= sag;
      c[K.hd_p + 2] -= 0.6 * sag;
      this.clear(c, AWAY[1], 0);
      for (const s of [0, 1]) c[KS.bp[s] + 1] += TOE;
      this.scramble(h, 0, c);
    }
    place(c, this.at);
    return out;
  }
  /** 引き上げる間、後足で壁を交互に蹴って登る。蹴った足は少しずり落ち、腰が上がって脚が伸びたら、腰の近くへ掛け直す */
  private scramble(h: number, u: number, c: Ctl) {
    const hip = c[K.pel_p + 2] - LED.z;
    for (const s of [0, 1]) {
      const k = this.kicks[s],
        mate = this.kicks[s ^ 1],
        o = KS.bp[s];
      if (k.over && k.u >= 1) continue;
      const clip = c[o + 2] - LED.z;
      if (Number.isNaN(k.z)) k.z = clip - 0.02 * s;
      if (k.u >= 1) {
        k.t += h;
        k.z -= SKID * h * Math.exp(-k.t / 0.08);
        // 体の重みは、いつもどちらかの足が受けている。低い所にある足から掛け直す
        if (u > KICKS[s] + 0.06 || (this.since > 0.1 && hip - k.z > (u < 0.3 ? 0.125 : FAR_HIP) && (mate.over || (mate.u >= 1 ? k.z < mate.z : mate.u > 0.7)))) Object.assign(k, { from: k.z, u: 0, over: u > KICKS[s] });
      }
      if (k.u < 1) {
        k.u = Math.min(1, k.u + h / FLICK);
        k.t = 0;
        k.z = lerp(k.from, k.over ? clip : hip - NEAR_HIP, smooth(0, 1, k.u));
      }
      const off = Math.sin(Math.PI * k.u) ** 2,
        push = clamp((hip - k.z - NEAR_HIP) / (FAR_HIP - NEAR_HIP));
      if (!k.over) {
        c[o] = 0.082 * SIGN[s];
        c[o + 1] = LED.y + 0.024 + TOE;
        euler(_q, -90).toArray(c, KS.b_q[s]);
      }
      c[o + 1] += 0.045 * off;
      c[o + 2] = LED.z + k.z;
      // 蹴る間はかかとが壁から離れ、宙では足首を曲げて引き上げる
      if (!k.over) c[KS.mp[s]] = lerp(-4, 30, push) * (1 - off) + 24 * off;
      c[KS.hclaw[s]] = 0.95;
      // 蹴っている側へ、腰が少し寄る
      c[K.pel_p] += 0.007 * SIGN[s] * push * (1 - off) * (1 - smooth(0.8, 1.1, u));
    }
  }
  /** 胴と頭を、壁から away、縁より up だけ離す */
  private clear(c: Ctl, away: number, up: number) {
    for (const o of [K.pel_p, K.che_p, K.hd_p]) {
      const hip = o === K.pel_p;
      c[o + 1] += away * (hip ? 0.5 : 1);
      c[o + 2] += up * (hip ? 0.35 : 1);
    }
  }
  /** 手を離して、壁の前の床へ落ちる計画。com は、いまの重心（世界） */
  drop(com: Vector3, floor: number, o: Anchor): JumpPlan {
    const { rim, at } = this,
      c = Math.cos(at.yaw * RAD),
      n = Math.sin(at.yaw * RAD),
      off = 0.76;
    Object.assign(o, { x: rim.x - n * off, y: rim.y + c * off, z: floor, yaw: at.yaw });
    const local = (x: number, y: number, z: number) => new Vector3((x - o.x) * c + (y - o.y) * n, -(x - o.x) * n + (y - o.y) * c, z - o.z),
      feet = [0, 1, 2, 3].map((i) => {
        const s = SIGN[i & 1],
          [x, y, z] = i < 2 ? [0.08 * s, 0.03, rim.z - 0.75] : [HOLD.x * s, 0.03, rim.z - 0.02];
        return local(rim.x + x * c - y * n, rim.y + x * n + y * c, z);
      });
    return {
      dist: 0,
      rise: 0,
      run: 0,
      aim: 0,
      spring: { kind: 'drop', com: local(com.x, com.y, com.z), phi: -86, kap: 4, nose: -40, feet, mp: 0, hp: -20, travel: 0, side: 0, wall: off, skew: 0, top: rim.z - floor, apex: 0, yaw: [0, 0] },
    };
  }
}
