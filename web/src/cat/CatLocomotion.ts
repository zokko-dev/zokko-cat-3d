/** 歩容：足を地面に止めたまま、歩き・小走り・走り・疾走・忍び足を速さで切り替え、発進・停止・旋回を連続して作る。
 *  scripts/loco.py を、先の道が決まっていない場面（入力で動く）に直したもの。歩容の表は loco.py から motion.json に届く。 */
import { Quaternion, Vector3 } from 'three';
import { K, KS, SIGN, type CatSolver, type Ctl, type Footing } from './CatSkeleton.ts';
import type { Drive } from './CatController.ts';
import { GRAVITY } from './CatJump.ts';
import { CLIMB, DROP, RISER, type Foot, type Terrain, foothold, tilt } from './CatFootIK.ts';
import { Curve, Follow, RAD, bump, chase, clamp, euler, frac, lerp, rotX, rotY, rotZ, sin, smooth, wrap } from './CatMath.ts';

export interface Gait {
  off: number[];
  duty: number;
  amp: number;
  period: number;
  speed: number;
  liftF: number;
  liftB: number;
  fold: number;
  push: number;
  foreY: number;
  hindY: number;
  scap: number;
  /** 後足の遊脚のかかと [進み[], 度[]] */ heel: [number[], number[]];
  sway: number[][];
}
type Num = Exclude<keyof Gait, 'off' | 'heel' | 'sway'>;
export const GAITS = ['w', 't', 'g', 's'] as const;
const NAME = ['walk', 'trot', 'run', 'sprint'],
  ROW = 29,
  RATE = [0.95, 1.35, 2.1, 2.75, 5.2, 6.8];
/** 表の値のうち、入力で動く場面に合わせて直す分（歩きは後足が前足の跡に届く順番に、小走りは足の回転を落とす。走りは腰がクリップより 9mm 低いので、膝がたたまれすぎない高さまで後足を下げる） */
const TUNE: Partial<Gait>[] = [{ off: [0, 0.5, 0.3, 0.8] }, { amp: 0.174, duty: 0.41 }, { liftB: 0.054 }, { liftB: 0.05 }];
/** 進んでいるときの足の左右の幅（静止姿勢に対する割合）[後, 前]。歩きと小走りは、実測の平均（前 3.5cm・後 2.6cm）に合わせ、後足のほうを狭く置く */
const TRACK = [
  [0.28, 0.28, 0.5, 0.5],
  [0.54, 0.54, 0.5, 0.5],
];
/** 足の並び：左後・右後・左前・右前（歩きの接地の順の表と同じ） */
const LEG = [
  { key: 'bp', s: 0 },
  { key: 'bp', s: 1 },
  { key: 'fp', s: 0 },
  { key: 'fp', s: 1 },
] as const;

/** 遊脚 u:0-1 の 進み・高さ・足首の角度・かかと。遅い歩様は床に対して止まってから置き、
 *  速い歩様は u=PEAK で前へ伸びきってから、体の速さの back 倍で引き戻しながら打ち下ろす（着くときの足は床に対してほぼ止まっている） */
const PEAK = 0.84,
  SNAP = 0.5; // 引き戻しの速さに達するまでの割合
/** 骨盤から胸までの長さ */
const TRUNK = 0.29;
/** 歩きで、後足を股関節より前へ出してよい距離 */
const REACH = 0.17;
/** 足の行き先がこれより遠くで途切れていれば、体が離れた段の上に取り残されたとみなす */
const LEFT = 0.2;
const _sw = { s: 0, z: 0, pitch: 0, heel: 0 };
function swing(u: number, h: number, fold: number, push: number, du: number, g: number, back: number) {
  const r = 1 / du,
    e = 1 + 0.12 * g;
  let sg = 0;
  if (g > 0) {
    const pull = back * Math.min(r - 1, 3.6),
      late = 1 - PEAK,
      over = 0.5 + pull * late * (1 - SNAP / 2);
    let rel: number;
    if (u < PEAK) {
      const t = u / PEAK,
        a = t * t,
        b = a * t,
        m = Math.min(r - 1, 2.7) * PEAK;
      rel = (2 * b - 3 * a + 1) * 0.5 + (b - 2 * a + t) * m - (-2 * b + 3 * a) * over;
    } else {
      const t = (u - PEAK) / late;
      rel = -over + pull * late * (t < SNAP ? (t * t) / (2 * SNAP) : t - SNAP / 2);
    }
    sg = (0.5 + (r - 1) * u - rel) / r;
  }
  _sw.s = lerp(smooth(0.03, 0.93, u), sg, g);
  const slow = (1 - smooth(0.4, e, u)) ** 0.9 - (1 - smooth(0.4, e, 1)) ** 0.9 * u * u * u,
    fast = 1 - clamp((u - 0.4) / 0.6) ** 2.2;
  _sw.z = Math.max(0, h * smooth(0, 0.4, u) ** 0.9 * lerp(slow, fast, g));
  _sw.pitch = fold * smooth(0, 0.36, u) * (1 - smooth(0.36, 0.9, u)) - 9 * bump(u, 0.88, 0.12);
  _sw.heel = push * (1 - smooth(0, 0.45, u)) - 11 * smooth(0.62, 1, u);
  return _sw;
}

export class Locomotion {
  phase = 0.3;
  gait = 0;
  private readonly gaits: Gait[];
  /** 歩容の重み */ readonly W = new Float64Array([1, 0, 0, 0]);
  private Wv = new Float64Array(4);
  /** 動いている度合い 0-1、沈み込み(m)、忍び足の度合い */
  moving = 0;
  low = 0;
  stalk = 0;
  turn = 0; /** 静止中の小さな重心移動（行動の側が書く） */
  readonly sway = new Vector3();
  /** 進む向きへ頭を先に向ける角度 */ lead = 0;
  /** 走り出す前に沈んで後ろ脚に乗る度合い（2 段の遅れで、急に始まらない） */ private coil = [0, 0];
  readonly acc = new Follow();
  private nose = new Follow();
  /** 胸と頭が体より先に向く角度 */ private bow = [new Follow(), new Follow()];
  private off = new Float64Array(4);
  private L = new Float64Array(ROW);
  private sway4: Float64Array[];
  private heels: Curve[];
  private gz = [new Follow(), new Follow()];
  private sup = new Float64Array(2);
  private still = 0;
  /** 走り出しの 1 歩目へ飛び込む途中 */ private spring = false;
  /** いま走りの構えへ切り替えた。姿勢のつなぎは Cat がする */ sprung = false;
  /** 地面を押せている度合い 0-1。宙では加減速できない */ push = 1;
  /** 気分による構え：[沈み(m), 頭の高さ(m), 背の丸まり(度)] */
  readonly posture = new Float64Array(3);
  private held = new Float64Array(3);
  /** 頭の横の位置の、ならした値と、横揺れを打ち消す度合い */ private level_ = 0;
  private steady_ = 0;
  /** 坂での前後の縮み（胴の長さを保つ） */ private incline = 1;
  /** 階段を降りる歩き方へ移った度合い 0-1 */ private descent = 0;
  private q = Array.from({ length: 6 }, () => new Quaternion());
  private v = Array.from({ length: 6 }, () => new Vector3());
  private was = new Float64Array(4);
  private neckOff: Vector3;
  private headOff: Vector3;
  private neckL: number;
  private headZ: number;
  constructor(
    table: Gait[],
    private std: Ctl,
    private walkTail: number[],
    private S: CatSolver,
    private D: Drive,
    readonly feet: readonly Foot[],
    private T: Terrain,
  ) {
    const gaits = (this.gaits = table.map((g, k) => ({ ...g, ...TUNE[k] })));
    this.heels = table.map((g) => new Curve(...g.heel));
    this.sway4 = table.map((g, k) => {
      const t = Float64Array.from(g.sway.flat()),
        n = g.sway.length;
      // 前足の順番をずらした分だけ、胸と頭のうねりも遅らせる
      const late = Math.round((gaits[k].off[2] - g.off[2]) * n);
      if (late) {
        const was = t.slice();
        for (let j = 0; j < n; j++) for (let i = 6; i < 18; i++) t[j * ROW + i] = was[((j - late + n) % n) * ROW + i];
      }
      // 歩きの腰と胸は互い違いに上下する。胴の傾きをその高低差に合わせないと、背骨を弧に保つとき（solve）に上下の弾みが削られる
      if (k === 0) {
        const tilt = (j: number) => Math.atan2(t[j * ROW + 2] - t[j * ROW + 8], TRUNK) / RAD;
        let mean = 0;
        for (let j = 0; j < n; j++) mean += tilt(j) / n;
        for (const o of [3, 9]) {
          let own = 0;
          for (let j = 0; j < n; j++) own += t[j * ROW + o] / n;
          for (let j = 0; j < n; j++) t[j * ROW + o] = own + tilt(j) - mean;
        }
      }
      return t;
    });
    this.neckOff = S.H[S.id.neck_01].clone().sub(S.H[S.id.chest]);
    this.headOff = S.H[S.id.head].clone().sub(S.H[S.id.chest]);
    this.neckL = S.neck.L;
    this.headZ = S.H[S.id.head].z;
    this.rest = LEG.map(({ key, s }) => S.T[S.id[(key === 'bp' ? 'foot' : 'hand') + (s ? '_r' : '_l')]].clone().setZ(0));
    const [w, t, g, r] = gaits;
    this.beat = [
      0,
      1.15,
      0.3,
      1.08,
      0.5,
      0.95,
      w.speed,
      w.period,
      lerp(w.speed, t.speed, 0.55),
      lerp(w.period, t.period, 0.6),
      t.speed,
      t.period,
      2.6,
      0.385,
      3.6,
      0.36,
      g.speed,
      g.period,
      r.speed,
      r.period,
    ];
  }
  /** 足の静止位置と、速さごとの 1 周期 [速さ, 秒, …] */
  private rest: Vector3[];
  private beat: number[];
  get gaitName() {
    return this.moving < 0.05 ? 'stand' : this.stalk > 0.5 ? 'stalk' : NAME[this.gait];
  }
  private pick(k: Num) {
    const { W, gaits } = this;
    return W[0] * gaits[0][k] + W[1] * gaits[1][k] + W[2] * gaits[2][k] + W[3] * gaits[3][k];
  }
  /** 後足の遊脚のかかとの上がり（度） */
  private swingHeel(u: number) {
    let a = 0;
    for (let k = 0; k < 4; k++) if (this.W[k] > 1e-4) a += this.W[k] * this.heels[k].at(u);
    return a;
  }

  /** 足の「いるべき場所」。t 秒後の体の位置から見た、接地の中心 */
  private neutral(i: number, t: number, out: Vector3) {
    const { key, s } = LEG[i],
      D = this.D.at(t),
      o = KS[key][s],
      w = Math.min(1, D.v / 0.3),
      r = this.rest[i],
      sit = 1 - w;
    const { W } = this,
      w4 = TRACK[i < 2 ? 0 : 1],
      track = W[0] * w4[0] + W[1] * w4[1] + W[2] * w4[2] + W[3] * w4[3],
      x = lerp(this.std[o], r.x * lerp(track, 1, Math.max(0.12 * this.stalk, Math.min(1, Math.abs(this.turn) / 120))), w),
      y = lerp(r.y + this.pick(i < 2 ? 'hindY' : 'foreY'), this.std[o + 1], sit),
      a = D.yaw * RAD,
      c = Math.cos(a),
      n = Math.sin(a);
    const k = y * this.incline;
    out.set(D.x + x * c - k * n, D.y + x * n + k * c, 0);
    return D.yaw;
  }

  /** 振っている足 i の着地点を決める。left 秒後に、体の前 lead 秒ぶん先へ着く。地面をたどって行ける所だけを選ぶ */
  private aim(i: number, left: number, lead: number, fx: number, fy: number): boolean {
    const f = this.feet[i],
      to = this.v[0],
      at = this.v[1],
      yaw = this.neutral(i, left + lead, to);
    f.goalYaw = yaw;
    // 後足は同じ側の前足跡へ。下りでは腰の下を優先し、次の段まで無理に追わせない。
    if (i < 2 && this.W[0] > 0.5) {
      const m = this.feet[i + 2],
        q = m.planted ? m.p : m.print,
        d = Math.hypot(q.x - to.x, q.y - to.y),
        go = ((q.x - to.x) * fx + (q.y - to.y) * fy) * 0.92 * (1 - this.descent) * this.moving * (1 - smooth(0.11, 0.17, d)) * (1 - smooth(10, 50, Math.abs(this.turn)));
      to.x += fx * go;
      to.y += fy * go;
      // 股関節から前へ届く所まで
      this.neutral(i, left, at);
      const over = Math.max(0, (to.x - at.x) * fx + (to.y - at.y) * fy - REACH);
      to.x -= fx * over;
      to.y -= fy * over;
    }
    const near = this.T.walk(f.from, to.x, to.y, at, this.v[2], f.front && this.W[0] > 0.9),
      mate = this.feet[i ^ 2];
    // 体がもう離れた段の上に取り残された足は、もう一方の端の足が踏んでいる床へ下ろす
    if (!near && Math.hypot(to.x - at.x, to.y - at.y) > LEFT) {
      const lost = this.v[4].copy(at),
        top = this.T.top;
      if (this.T.walk(mate.planted ? mate.p : mate.print, to.x, to.y, at, this.v[2])) this.T.top = Math.max(this.T.top, f.from.z);
      else {
        at.copy(lost);
        this.T.top = top;
      }
    }
    // 前足を下ろし始めたら、胸の傾きで狙いがずれても同じ段の中でだけ置き直す。
    const level = f.front && this.descent > 0.5 && !f.planted && f.aimed && f.u > 0.5 ? f.goal.z : undefined;
    if (!foothold(this.T, f, at.x, at.y, fx, fy, at.z, level)) return false;
    f.top = Math.max(this.T.top, f.goal.z);
    return true;
  }
  /** 離れた所から着地点まで渡る途中の、高さの分を除いた位置 */
  private along(f: Foot, k: number, u: number, out: Vector3) {
    // 下りの前足は、段の角を越えるまで手首を高く保つ。
    const rise = f.goal.z - f.from.z,
      lower = 0.12 + (f.front ? 0.2 * this.descent : 0);
    out.lerpVectors(f.from, f.goal, k);
    out.z = f.from.z + rise * (rise > 0 ? smooth(0.04, 0.6, u) : smooth(lower, 0.96, u)) + (f.top - Math.max(f.from.z, f.goal.z)) * Math.sin(Math.PI * u);
    return out;
  }

  /** 足を今の場所に置いたことにして始める */
  settle(time = 0.2) {
    for (const f of this.feet)
      if (!f.planted || f.wait >= 0) {
        f.planted = false;
        f.wait = -1;
        f.from.copy(f.at);
        f.from.z -= f.h0;
        f.fromYaw = this.D.s[2];
        f.u = 0;
        f.time = time;
        f.aimed = false;
        f.jog.set(0, 0, 0);
      } else {
        f.p.copy(f.at).addScaledVector(f.n, -f.h0);
        f.p.z = f.z;
      }
    this.moving = 0;
  }
  /** 置き直し：立ち姿の足 */
  reset(height = 0) {
    this.phase = 0.3;
    this.gait = 0;
    this.W.set([1, 0, 0, 0]);
    this.Wv.fill(0);
    this.coil[0] = this.coil[1] = 0;
    this.moving = this.low = this.stalk = this.turn = this.lead = 0;
    this.spring = false;
    this.push = 1;
    this.incline = 1;
    this.descent = 0;
    this.still = this.level_ = this.steady_ = 0;
    this.held.fill(0);
    this.was.fill(0);
    this.S.reach.fill(0);
    this.S.short.fill(0);
    this.sway.set(0, 0, 0);
    this.off.set(this.gaits[0].off);
    for (const [i, f] of this.feet.entries()) {
      f.yaw = this.neutral(i, 0, f.p);
      // 段の途中に置かれたときは、前足の下の次の段も探す
      if (!this.T.probe(f.p.x, f.p.y, height + CLIMB + 0.02, f)) {
        f.z = height;
        f.n.set(0, 0, 1);
      }
      f.p.z = f.z;
      f.planted = true;
      f.wait = -1;
      f.rest = 9;
      f.u = f.trim = f.clear = f.hold = f.load = 0;
      f.urge = f.aimed = false;
      f.jog.set(0, 0, 0);
      f.off.set(0, 0, 0);
      f.at.copy(f.p);
      f.at.z += f.h0;
      f.prev.copy(f.at);
      f.print.copy(f.p);
      f.heel = 0;
    }
    const z = [(this.feet[0].z + this.feet[1].z) / 2, (this.feet[2].z + this.feet[3].z) / 2];
    this.gz.forEach((g, i) => g.reset(z[i]));
    this.acc.reset(0);
    this.nose.reset(0);
    for (const b of this.bow) b.reset(0);
    this.sup.fill(0);
  }
  /** 体の下の地面の高さを決め直す（着地や動作の終わりから） */
  level(z: number) {
    this.descent = 0;
    this.gz[0].reset(z);
    this.gz[1].reset(z);
  }
  /** 着地から歩きや走りへつなぐ。降りた後は右手を運びながら左後足を離す。 */
  carry(v = 0) {
    this.spring = false;
    this.gait = v > 6 ? 3 : v > 2.8 ? 2 : v > 0 ? 1 : 0;
    this.W.fill(0);
    this.Wv.fill(0);
    this.W[this.gait] = 1;
    const g = this.gaits[this.gait];
    this.off.set(g.off);
    // 右手をすでに置き直していたら、左手から再開する。
    const next = v ? 3 : this.feet[3].planted ? 2 : 0;
    this.phase = frac(g.off[next] + g.duty);
    this.moving = v ? 1 : 0;
    if (!v) for (const f of this.feet) {
      f.urge = false;
      f.hold = 0;
    }
  }
  get rear() {
    return this.gz[0].y;
  }
  get front() {
    return this.gz[1].y;
  }
  get ground() {
    return (this.gz[0].y + this.gz[1].y) / 2;
  }

  tick(h: number, c: Ctl) {
    const { D, feet, W, gaits, v } = this,
      s = D.s,
      speed = s[3],
      coiled = D.crouchLeft > 0,
      turn = (this.turn += (s[4] - this.turn) * chase(h, 0.025));
    // 歩容は境目で行き来しないよう幅を持たせて選び、1 歩ほどかけて移る
    // 蹴り出す 1 刻み前に走りの構えへ切り替えておく
    if (D.crouchLeft > h) this.spring = true;
    else if (this.spring && D.cmd.speed > 2.4 && speed < 3) {
      // 沈みきったら、小走りを挟まず、両方の後足で同時に蹴って走りの 1 歩目へ入る
      if (this.gait < 2) {
        this.gait = 2;
        this.W.set([0, 0, 1, 0]);
        this.Wv.fill(0);
        this.off.set(gaits[2].off);
        this.phase = 0.94; // 前足はすぐ離れ、両方の後足が 0.1 秒あまり押し続ける
        this.sprung = true;
      }
    } else this.spring = false;
    while (this.gait < 3 && speed > RATE[this.gait * 2 + 1]) this.gait++;
    while (!this.spring && this.gait > 0 && speed < RATE[this.gait * 2 - 2]) this.gait--;
    for (let i = 0; i < 4; i++) {
      const w = 15;
      this.Wv[i] += h * w * (w * (+(i === this.gait) - W[i]) - 2 * this.Wv[i]);
      W[i] += h * this.Wv[i];
    }
    this.stalk += ((D.cmd.stalk && speed < 1.2 ? 1 : 0) - this.stalk) * chase(h, 0.16);
    const st = this.stalk;
    this.coil[0] += (+coiled - this.coil[0]) * chase(h, coiled ? 0.03 : 0.07);
    this.coil[1] += (this.coil[0] - this.coil[1]) * chase(h, 0.03);
    for (let i = 0; i < 3; i++) this.held[i] += (this.posture[i] - this.held[i]) * chase(h, 0.35);
    // 前足の一歩先に歩いて降りられる段があれば歩幅を詰め、後足が降りるまで保つ。
    const fx = Math.sin(s[2] * RAD),
      fy = -Math.cos(s[2] * RAD),
      high = Math.max(feet[2].z, feet[3].z),
      ahead = D.cmd.speed > 0 && this.T.probe(s[0] + fx * 0.68, s[1] + fy * 0.68, high + CLIMB, _g) && _g.n.z > 0.99 && high - _g.z > RISER && high - _g.z <= DROP,
      steps = ahead || (this.rear - this.front > RISER && feet[2].n.z > 0.99 && feet[3].n.z > 0.99);
    this.descent += (+steps - this.descent) * chase(h, steps ? 0.04 : 0.15);
    this.low = Math.max(0.074 * this.coil[1], 0.092 * st * (1 - 0.6 * this.descent), this.held[0]);
    const low = this.low,
      duty = lerp(this.pick('duty'), 0.74, st),
      pace = Math.max(speed, D.at(0.14).v, this.spring && this.gait > 1 ? 2.4 : 0.01),
      T = Math.min(
        // 下りは一周期で前足と後足の間隔ほど（実寸約 25cm）進む。
        lerp(1.15, Math.max(0.29, 0.43 / pace), this.descent),
        this.moving > 0.02 ? line(pace, this.beat) : 0.56,
        lerp(1.15, 0.36, Math.min(1, Math.abs(turn) / 170)),
        (2 * this.pick('amp') * 1.08) / Math.max(pace * duty, 0.05),
      );
    const want = smooth(0, 0.22, Math.max(speed, Math.abs(turn) * 0.0035, D.cmd.speed > 0 ? s[5] * 0.05 : 0));
    this.moving += (want - this.moving) * chase(h, 0.03);
    const mv = this.moving,
      act = mv > 0.02;
    // 足の順番のずれは、近い回り方でゆっくり移す
    const goal = gaits[this.gait].off;
    for (let i = 0; i < 4; i++) {
      const d = frac(goal[i] - this.off[i] + 0.5) - 0.5;
      this.off[i] += clamp(d, (-0.7 * h) / T, (0.7 * h) / T);
    }

    let far = false,
      busy = false;
    for (let i = 0; i < 4; i++) {
      this.neutral(i, 0.2, v[0]);
      if (Math.hypot(v[0].x - feet[i].p.x, v[0].y - feet[i].p.y) > 0.012) far = true;
      if (!feet[i].planted) busy = true;
    }
    this.still = act || far || busy ? 0 : this.still + h;
    if (this.still === 0) this.phase = frac(this.phase + h / T);
    else if (D.cmd.yaw === null) this.phase = Math.abs(turn) < 1 ? 0.3 : this.phase;
    else {
      const e = wrap(D.cmd.yaw - s[2]);
      this.phase = e > 20 ? 0.62 : e < -20 ? 0.12 : 0.3;
    } // 出だしは曲がる側に合った足から
    const amp = this.pick('amp'),
      back = 2 * amp * 0.58,
      least = Math.min(0.06, duty * T * 0.72),
      // 走りでは、前へ伸びきってから引き戻す分、体の少し近くへ着く
      lead = Math.min(duty * T * lerp(0.5, 0.38, W[2] + W[3]), Math.max(0.15, amp - 0.012) / pace),
      spring = W[1] * 0.35 + W[2] + W[3];
    const brisk = lerp(0.24, 0.576, smooth(2.5, 4.5, speed));
    let tight = 0,
      down = 0;
    for (let i = 0; i < 4; i++) {
      const f = feet[i],
        fr = i > 1,
        beat = frac(this.phase - this.off[i]);
      let ph = beat;
      const lift = (fr ? this.pick('liftF') : this.pick('liftB')) * (1 - 0.25 * smooth(0.02, 0.05, low)),
        push = this.pick('push') * mv;
      let heel = 0,
        pitch = 0,
        load = 0;
      const far_ = this.S.reach[(i + 2) % 4],
        next = far_ + (far_ - this.was[i]) * 1.6;
      this.was[i] = far_;
      if (f.planted) tight = Math.max(tight, far_);
      const out = far_ > 1 || next > 1.02; // 次の刻みには伸びきる
      if (f.planted && act && f.rest > (out ? 0.012 : least)) {
        this.neutral(i, 0, v[0]);
        const b = (f.p.x - v[0].x) * fx + (f.p.y - v[0].y) * fy;
        if (b < -back - 0.02 || next > 0.985 || f.urge || Math.abs(wrap(f.yaw - s[2])) > 42) ph = duty + 1e-3;
      } // 足が置き去りになる前・脚が伸びきる前に離す
      if (f.planted && ph >= duty && ph < duty + 0.5 * (1 - duty) && (!act || out || f.rest > least)) {
        const k = (ph - duty) / (1 - duty),
          yaw = this.neutral(i, (1 - k) * (1 - duty) * T + (duty * T) / 2, v[0]),
          mate = feet[i ^ 1],
          strain = this.S.reach[((i ^ 1) + 2) % 4],
          yields = W[0] > 0.9 && mate.planted && Math.abs(turn) > 25 && strain > 0.95 && strain > far_,
          // 沈んでためている間は、四つ足を踏んだまま
          others = !yields && !coiled && (this.alone(i) || (far_ > 1 && mate.u > 0.4)),
          away = Math.hypot(v[0].x - f.p.x, v[0].y - f.p.y) > 0.012 || Math.abs(yaw - f.yaw) > 4;
        // 相方の脚のほうが伸びきりそうなら、先に相方を運ばせる（片足だけ引きずられない）
        if (yields) mate.urge = true;
        // 立ち止まっていて置ける場所が無い（台の縁など）なら、その足は動かさない
        f.hold = Math.max(0, f.hold - h);
        if (others && away && f.hold === 0) {
          f.from.copy(f.p);
          f.trim = 0;
          if (!act && !this.aim(i, 0.2, 0, fx, fy)) f.hold = 0.6;
          else {
            f.planted = f.aimed = f.urge = false;
            f.clear = f.u = 0;
            this.neutral(i, 0, v[0]);
            f.ahead = clamp(0.4 * (1 + ((f.p.x - v[0].x) * fx + (f.p.y - v[0].y) * fy) / amp));
            f.jog.set(0, 0, 0);
            f.print.copy(f.p);
            f.fromYaw = f.yaw;
            f.time = Math.max(0.05, clamp(1 - beat, (1 - duty) * (beat < duty ? 0.8 : 0.35), (1 - duty) * 1.3) * T);
          }
        }
      }
      if (!f.planted) {
        const past = f.u;
        f.u = Math.min(1, f.u + h / f.time);
        const u = f.u,
          d = Math.hypot(f.goal.x - f.from.x, f.goal.y - f.from.y),
          sc = f.aimed ? Math.min(1, d / 0.1 + 0.25) : 1,
          g = swing(u, lift * sc, this.pick('fold') * sc, push, duty, spring, fr ? 0.82 : 0.6);
        // 着地点は、着く少し前まで選び直す。動いた分は足し分 jog に移して、着くまでに消す
        if (u < 0.82) {
          if (f.aimed) f.jog.add(this.along(f, g.s, u, v[3]));
          const stride = lead * (1 - (fr ? 0.35 : 0.65) * this.descent),
            found = this.aim(i, (1 - u) * f.time, stride - f.trim / pace, fx, fy);
          if (f.aimed) f.jog.sub(this.along(f, g.s, u, v[3]));
          else if (!found) {
            f.goal.copy(f.from);
            f.goalN.copy(f.n);
            f.top = f.from.z;
          }
          f.aimed = true;
        }
        f.jog.multiplyScalar(past < 1 ? (1 - u) / (1 - past) : 0);
        this.along(f, g.s, u, f.p).add(f.jog);
        // 振る足は、付け根の下の地面から肩高の半分より上へは上げない（脚が畳まれきって膝が跳ねるのを防ぐ）
        f.p.z = Math.max(f.p.z, Math.min(f.p.z + g.z, this.gz[fr ? 1 : 0].y + 0.17));
        // 1 本の線の上を歩くので、支えている脚をよけて少し外を通す
        const arc = 0.016 * SIGN[f.s] * mv * (W[0] + W[1]) * Math.sin(Math.PI * u) ** 2;
        f.p.x -= fy * arc;
        f.p.y += fx * arc;
        if (u > 0.4 && u < 0.82 && far_ > 0.985) f.trim = Math.min(0.12, f.trim + (far_ - 0.985) * 0.3);
        // 段の角：かかとの後ろからつま先の少し先まで地面を見て、触れる前に足を上げておく
        let need = 0;
        if (f.top > Math.min(f.from.z, f.goal.z) + 0.01)
          for (const e of [-0.05, 0, 0.03, 0.085]) if (this.T.probe(f.p.x + fx * e, f.p.y + fy * e, f.top + 0.03, _g)) need = Math.max(need, _g.z + 0.016 - f.p.z);
        f.clear += (need * (1 - smooth(0.8, 1, u)) - f.clear) * chase(h, need > f.clear ? 0.017 : 0.03);
        f.p.z += f.clear * (1 - this.descent * smooth(0.76, 1, u));
        f.yaw = lerp(f.fromYaw, f.goalYaw, g.s);
        f.n.copy(v[0].copy(f.n).lerp(f.goalN, chase(h, 0.03)).normalize());
        f.rest = 0;
        pitch = g.pitch * (fr ? 1 - 0.65 * this.descent : 1);
        // 膝が曲がる間は飛節も一緒に曲げて「く」の字にたたみ、着く前にそろって伸ばす。小さな踏み替えでは弱める。
        // 速い歩様は u=PEAK で前へ伸びきるので、かかとの表もそのぶん早く進める
        heel = fr ? g.heel : lerp(g.heel, (this.swingHeel(f.ahead + (1 - f.ahead) * Math.min(1, u * (1 + 0.11 * spring))) * mv) / 1.15, sc);
        load = -0.6 * Math.sin(Math.PI * u);
        if (u >= 1) {
          f.planted = true;
          // わずかに届かなければ、届いた所に置く。段の境をまたぐときは、選んだ所のまま胴のほうを寄せる
          if (this.S.short[(i + 2) % 4] > 2e-4 && this.T.probe(f.prev.x, f.prev.y, f.goal.z + CLIMB, _g) && Math.abs(_g.z - f.goal.z) < 0.01) {
            f.p.x = f.prev.x;
            f.p.y = f.prev.y;
            f.goal.z = _g.z;
          }
          f.goal.x = f.p.x;
          f.goal.y = f.p.y;
          f.p.z = f.z = f.goal.z;
          f.n.copy(f.goalN);
          pitch = 0;
          heel = -11 * mv;
        } else {
          // 階段では胸も早めに下げ、前足が着くまでに体重を移す。
          const delay = fr ? 0.2 * (1 - this.descent) : 0;
          f.z = lerp(f.from.z, f.goal.z, f.goal.z > f.from.z ? smooth(0, 0.9, u) : smooth(delay, delay + 0.8, u));
        }
      } else {
        const u = ph < duty ? ph / duty : 1;
        heel = act && ph < duty ? (-11 * (1 - smooth(0, 0.35, u)) + push * smooth(0.55, 1, u)) * mv : 0;
        f.rest += h;
        down++;
        load = Math.sin(Math.PI * Math.pow(u, 0.8)) * mv + 0.35 * (1 - mv);
      }
      // 速い歩様と、後足の遊脚（膝と同時に曲げる）は、遅れを短くする
      f.heel += (heel - f.heel) * (fr || f.planted ? brisk : Math.max(brisk, lerp(0.2, 0.5, smooth(0, 0.3, f.u))));
      f.load += (load - f.load) * chase(h, 0.012);
      this.place(c, f, pitch, mv, low);
    }
    this.push += ((down > 1 ? 1 : down * 0.7) - this.push) * chase(h, 0.008);
    D.cmd.grip += (1 - smooth(0.955, 1.0, tight) - D.cmd.grip) * chase(h, 0.02);
    this.body(h, c, mv, low);
  }

  /** 遅い歩様では、同じ側・同じ端の足が同時に浮かないようにする */
  private alone(i: number) {
    if (this.W[0] < 0.9) return true;
    const pair = this.feet[i ^ 1];
    return pair.planted;
  }

  /** 肩 (e=1) か腰 (e=0) の下の、前後にならした地面の高さ */
  private under(e: number, s: Float64Array): number {
    const x = Math.sin(s[2] * RAD),
      y = -Math.cos(s[2] * RAD),
      mid = (e ? 0.3 : -0.1) + s[3] * 0.02,
      now = this.gz[e].y,
      // 足が 2 本とも下の床へ移っていれば、そこから測り直す（離れた段の高さに残らない）
      feet = (this.feet[e * 2].z + this.feet[e * 2 + 1].z) / 2,
      g = feet < now - DROP / 2 ? feet : now;
    let sum = 0;
    for (let k = -2; k <= 2; k++) {
      const d = mid + k * 0.08;
      sum += this.T.probe(s[0] + x * d, s[1] + y * d, g + CLIMB + 0.05, _g) && _g.z > g - DROP ? _g.z : g;
    }
    return sum / 5;
  }

  /** 足 1 本を制御値へ。体重が乗ると指が開き、肉球がつぶれて少し沈む。肩甲骨は荷重で浮き、振る間は沈む */
  private place(c: Ctl, f: Foot, pitch: number, mv: number, low: number) {
    const s = f.s,
      q = this.q[0],
      press = Math.max(0, f.load),
      air = f.planted ? 1 : smooth(0.6, 1, f.u);
    f.at.copy(f.p).addScaledVector(f.n, f.h0 - (f.planted ? 0.0014 * press : 0));
    euler(q, f.front ? pitch : 0, f.yaw);
    tilt(q, f.n, air);
    const o = (f.front ? KS.fp : KS.bp)[s];
    c[o] = f.at.x;
    c[o + 1] = f.at.y;
    c[o + 2] = f.at.z;
    q.toArray(c, (f.front ? KS.f_q : KS.b_q)[s]);
    if (f.front) {
      c[KS.hp[s]] = f.heel * 0.9 + this.std[KS.hp[s]] * (1 - mv);
      c[KS.fcurl[s]] = 0.25 * pitch;
      c[KS.clz[s]] = (this.pick('scap') * f.load * (1 + 0.35 * this.stalk) + 0.003) * mv + 0.006 * this.stalk;
      // 左右が別の段にある間、肩甲骨もそれぞれの足の高さに合わせて滑らせる。
      c[KS.clz[s]] += this.descent * clamp((f.p.z - this.front) * 0.35, -0.022, 0.036);
      c[KS.elb[s]] = low * 100;
      c[KS.splay[s]] = 4.5 * press;
      c[KS.cly[s]] = 0;
    } else {
      c[KS.mp[s]] = f.heel * 1.15 + this.std[KS.mp[s]] * (1 - mv) - low * 230;
      c[KS.tcu[s]] = 0.28 * pitch;
      c[KS.knee[s]] = low * 50;
      c[KS.splayh[s]] = 3.5 * press;
    }
  }

  /** 胴・頭・尾の構え */
  private body(h: number, c: Ctl, mv: number, low: number) {
    const { D, feet, W, L, std, q, v } = this,
      s = D.s,
      u = frac(this.phase) * 64,
      a = Math.floor(u),
      w = u - a;
    L.fill(0);
    for (let g = 0; g < 4; g++)
      if (W[g] > 0) {
        const t = this.sway4[g],
          i = (a % 64) * ROW,
          j = ((a + 1) % 64) * ROW;
        for (let k = 0; k < ROW; k++) L[k] += W[g] * lerp(t[i + k], t[j + k], w);
      }
    const [, nod, hunch] = this.held;
    // 忍び足：首を前へ伸ばし、目を肩甲骨より低く保つ。胴はほとんど揺らさない
    L[13] -= 0.045 * this.stalk;
    L[14] -= 0.084 * this.stalk;
    const calm = 1 - 0.5 * this.stalk;
    for (const k of [0, 2, 3, 4, 5, 6, 8, 9, 10, 11]) L[k] *= calm;
    // 小さく回る間は背骨がもう曲がっているので、腰と胸の左右の振りを重ねない
    const wag = 1 - 0.7 * smooth(60, 160, Math.abs(this.turn));
    L[4] *= wag;
    L[10] *= wag;
    // 1 本の線の上を歩くので、腰と胸はほとんど横へ揺れない
    L[0] *= 1 - 0.45 * W[0];
    L[6] *= 1 - 0.5 * W[0];
    // 体は加速の遅れで後ろに残り、止まるときに前へ流れて戻る
    const acc = this.acc.step(s[5], h, 1.7, 0.5, 0),
      pitch = 9 * Math.tanh(-acc * 0.2),
      surge = 0.032 * Math.tanh(acc * 0.18) + 0.022 * this.coil[1],
      brake = 0.05 * Math.tanh(Math.max(-acc, 0) * 0.12);
    const lean = (Math.atan((s[3] * this.turn * RAD) / GRAVITY) / RAD) * 0.95,
      yp = D.at(-0.09).yaw,
      yc = s[2] + this.bow[0].step(D.at(0.13).yaw - s[2], h, 4.2, 1, 0),
      yh = s[2] + this.bow[1].step(D.at(0.34).yaw - s[2], h, 3.6, 1, 0);
    // 体の下の地面：足の高さから。前後で違えば胴ごと傾く
    for (const e of [0, 1]) {
      const a = feet[e * 2],
        b = feet[e * 2 + 1];
      // 上の段に残った足は曲げて支え、先に降りる足のほうへ胸と腰を下ろす。
      const floor = lerp((a.z + b.z) / 2, this.under(e, s), smooth(1.4, 2.6, s[3]));
      this.gz[e].step(lerp(floor, Math.min(a.z, b.z), 0.65 * this.descent), h, 3.4, 1, 1.2);
      const cx = Math.cos(s[2] * RAD),
        sx = Math.sin(s[2] * RAD),
        m = (f: Foot) => (f.p.x - s[0]) * cx + (f.p.y - s[1]) * sx,
        la = Math.max(a.load, 0) + 0.02,
        lb = Math.max(b.load, 0) + 0.02;
      this.sup[e] += ((m(a) * la + m(b) * lb) / (la + lb) - this.sup[e]) * chase(h, 0.05);
    }
    const g0 = this.gz[0].y,
      g1 = this.gz[1].y,
      slope = Math.atan2(g0 - g1, 0.34) / RAD,
      flat = (this.incline = Math.cos(slope * RAD)),
      sx = 0.13 * mv,
      x0 = s[0],
      y0 = s[1],
      R = (p: Vector3, yaw: number) => p.applyQuaternion(rotZ(q[5], yaw));
    const pel = R(
      v[0].set(
        std[K.pel_p] + L[0] * mv + this.sup[0] * sx + this.sway.x,
        (std[K.pel_p + 1] + L[1] * mv) * flat + surge + this.sway.y,
        std[K.pel_p + 2] + L[2] * mv - low * 0.95 - brake - 0.22 * Math.abs(this.sway.x) + hunch * 0.0009,
      ),
      yp,
    );
    const che = R(
      v[1].set(
        std[K.che_p] + L[6] * mv + this.sup[1] * sx + 0.62 * this.sway.x,
        (std[K.che_p + 1] + L[7] * mv) * flat + surge + 0.4 * this.sway.y,
        std[K.che_p + 2] + L[8] * mv - low - 0.1 * Math.abs(this.sway.x) + hunch * 0.0005,
      ),
      yc,
    );
    pel.x += x0;
    pel.y += y0;
    pel.z += g0;
    che.x += x0;
    che.y += y0;
    che.z += g1;
    const trunk = (o: Quaternion, yaw: number, key: number, p: number, y: number, r: number, k: number, bend: number) => {
      rotZ(o, yaw).multiply(rotY(q[1], lean + this.sway.z * k));
      q[2].fromArray(std, key).slerp(q[3].identity(), mv);
      return o
        .multiply(q[2])
        .multiply(rotZ(q[1], y * mv))
        .multiply(rotX(q[1], p * mv + slope * 0.85 + bend))
        .multiply(rotY(q[1], r * mv));
    };
    const qp = trunk(q[0], yp, K.pel_q, L[3] + pitch, L[4], L[5], 1, -hunch);
    pel.toArray(c, K.pel_p);
    qp.toArray(c, K.pel_q);
    const qc = trunk(q[4], yc, K.che_q, L[9] + pitch * 0.6, L[10], L[11], -0.45, hunch);
    qc.toArray(c, K.che_q);
    che.toArray(c, K.che_p);
    // 腰と胸を別々の向きで置くと、曲がるときに背骨が縮み、まん中の 1〜2 関節へ折れが集まる。一様な弧に乗る位置まで、半分ずつ寄せる
    const gap = this.S.gap(c, v[4]).multiplyScalar(0.5 * smooth(8, 26, Math.abs(yc - yp)));
    pel.add(gap).toArray(c, K.pel_p);
    che.sub(gap).toArray(c, K.che_p);
    // 頭：高さを保って揺らさず、進む先へ体より先に向く
    const ahead = D.cmd.yaw === null ? 0 : clamp(wrap(D.cmd.yaw - yc), -62, 62) * 0.8,
      path = clamp(yh - yc, -55, 55) * 0.8;
    const hy = (this.lead = this.nose.step(Math.abs(ahead) > Math.abs(path) ? ahead : path, h, 2.5, 1, 0));
    const off = R(v[2].set(this.headOff.x, this.headOff.y - 0.01, this.headOff.z - 0.022), yc + hy * 0.25).add(che),
      z0 = this.headZ + g1 - low * 0.92 - 0.055 * this.descent;
    const yq = rotZ(q[1], yc),
      hq = v[3].copy(this.headOff).applyQuaternion(yq.slerp(qc, 0.45)).add(che),
      moved = R(v[4].set(L[12], L[13], 0), yc + hy * 0.25);
    hq.x += moved.x;
    hq.y += moved.y;
    hq.z = lerp(hq.z + L[14] * 0.4, z0 + L[14], 0.78);
    // 歩みごとの横揺れを首で打ち消し、頭を進む線の上に保つ
    {
      const cx = Math.cos(s[2] * RAD),
        cy = Math.sin(s[2] * RAD),
        side = (hq.x - x0) * cx + (hq.y - y0) * cy,
        want = 0.88 * mv * (1 - smooth(10, 45, Math.abs(this.turn))),
        k = (this.steady_ += (want - this.steady_) * chase(h, want < this.steady_ ? 0.05 : 0.3));
      this.level_ += (side - this.level_) * chase(h, lerp(0.02, 0.45, k));
      hq.x += (this.level_ - side) * k * cx;
      hq.y += (this.level_ - side) * k * cy;
    }
    const n0 = v[5].copy(this.neckOff).applyQuaternion(qc).add(che),
      d = hq.distanceTo(n0),
      max = this.neckL * 0.985;
    if (d > max)
      hq.sub(n0)
        .multiplyScalar(max / d)
        .add(n0);
    off.lerp(hq, mv).addScaledVector(this.S.slide(c, v[5]), mv); // 骨を解くときに胸ごと動く分を、先に打ち消す
    off.z += nod;
    off.toArray(c, K.hd_p);
    euler(q[1], 3 * (1 - mv) + L[15] * mv - 3 * this.stalk + slope * 0.3 + 14 * this.descent, yc + hy + L[16] * mv, L[17] * mv - 0.35 * lean - 0.08 * hy).toArray(c, K.hd_q);
    // 尾の構え：曲がるときは反対へ振って釣り合いを取る。揺れと感情は CatTailPhysics
    const swing_ = 7 * sin(this.phase - 0.1) * mv * (W[0] + 0.6 * W[1] + 0.4 * (W[2] + W[3])),
      bend = clamp(this.turn * 0.1, -26, 26);
    for (let i = 0; i < 8; i++) {
      c[K.tail_e + i] = lerp(std[K.tail_e + i], this.walkTail[i] + L[18 + i], mv);
      c[K.tail_a + i] = std[K.tail_a + i] * (1 - mv) - (0.2 + (0.8 * i) / 7) * bend + (0.3 + (0.7 * i) / 7) * swing_;
    }
    rotZ(q[1], D.at(-0.18).yaw).toArray(c, K.tail_q);
    for (const e of [0, 1]) for (let k = 0; k < 3; k++) c[KS.ear[e] + k] = L[26 + k] * mv;
    c[K.root_p] = x0;
    c[K.root_p + 1] = y0;
    c[K.root_p + 2] = (g0 + g1) / 2;
    rotZ(q[1], s[2]).toArray(c, K.root_q);
    c[K.ground] = 1;
  }
}
const _g: Footing = { z: 0, n: new Vector3() };
/** 折れ線の補間 */
function line(x: number, k: readonly number[]): number {
  if (x <= k[0]) return k[1];
  for (let i = 2; i < k.length; i += 2) if (x <= k[i]) return lerp(k[i - 1], k[i + 1], (x - k[i - 2]) / (k[i] - k[i - 2]));
  return k[k.length - 1];
}
