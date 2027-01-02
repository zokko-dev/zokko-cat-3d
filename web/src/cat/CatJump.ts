/** 跳ぶ：着地点を見て沈み、後脚で蹴り、重心は放物線、前足から着いて肩で受け、後足が前足の近くへ着く。
 *  scripts/clips.py の jump() を、距離・高低差・助走の有無を受け取る形にしたもの。計算は踏み切り地点から見た座標（-Y へ跳ぶ）。
 *  ここには計画の形と、どの跳び方にも共通の流れ（Flight）を置く。台へ乗る・よじ登るなどの違いは CatLeaps.ts が受け持つ。 */
import { Quaternion, Vector3 } from 'three';
import { K, KS, SCALE, SIGN, type CatSolver, type Ctl } from './CatSkeleton.ts';
import { Flex, rightInAir, twistForDrop } from './CatRighting.ts';
import { bump, clamp, euler, lerp, rotX, rotZ, smooth, track } from './CatMath.ts';

export const GRAVITY = 9.8 / SCALE;
/** 胴の傾き phi・丸まり kap から、腰と胸の置き方を作る。背骨は一様な弧になる（loco.trunk と同じ） */
export class Trunk {
  readonly pel = new Vector3();
  readonly che = new Vector3();
  readonly qp = new Quaternion();
  readonly qc = new Quaternion();
  readonly mid: Vector3;
  private r: Vector3[];
  private t = new Quaternion();
  private v = new Vector3();
  constructor(S: CatSolver) {
    this.r = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'chest'].map((n) => S.H[S.id[n]]);
    this.mid = this.r[0].clone().add(this.r[4]).multiplyScalar(0.5);
  }
  /** 腰と胸の中点を com に置く */
  set(phi: number, kap: number, com: Vector3) {
    euler(this.qp, phi - kap * 0.56);
    euler(this.qc, phi + kap * 0.44);
    this.arc(com);
  }
  /** 腰と胸が別々の方向へ回っても、背骨の長さと重心を保つ。 */
  arc(com: Vector3) {
    const { pel, che, qp, qc, t, v, r } = this;
    pel.set(0, 0, 0);
    che.subVectors(r[1], r[0]).applyQuaternion(qp);
    for (let i = 0; i < 3; i++) che.add(v.subVectors(r[i + 2], r[i + 1]).applyQuaternion(t.copy(qp).slerp(qc, [0.23, 0.49, 0.77][i])));
    v.addVectors(pel, che).multiplyScalar(-0.5).add(com);
    pel.add(v);
    che.add(v);
  }
  /** com を通る縦の軸で d 度まわす */
  turn(d: number, com: Vector3) {
    rotZ(this.t, d);
    for (const p of [this.pel, this.che]) p.sub(com).applyQuaternion(this.t).add(com);
    this.qp.premultiply(this.t);
    this.qc.premultiply(this.t);
  }
}

export interface JumpPlan {
  /** 空中で背を下にして放す */ inverted?: boolean;
  /** 外から押されたときの水平速度（作業座標）、縁までの秒数、体から見た横向きの成分 */
  shove?: { vx: number; vy: number; slide: number; side: number };
  /** 重心の進む距離と着地面の高低差 */ dist: number;
  rise: number;
  /** 走りながら跳ぶときの速さ。0 なら止まってから */ run: number;
  /** 降りるとき、足もとの床が切れるまでの距離。0 なら調べない */ edge?: number;
  /** 胸から降りるときに、縁へ足を寄せた距離。途中の段を跳び越すときは指定しない */ advance?: number;
  /** 溜めた姿勢からの跳躍 */ spring?: Spring;
  /** 溜めずに跳ぶ前の沈み方 */ dip?: Dip;
}
/** 溜めずに跳ぶとき（走りながらを除く）の、しゃがみの長さと、しゃがみに入る瞬間の体。歩いていれば、止まらずに沈みながら踏み切る所まで進む */
export interface Dip {
  /** しゃがみきるまでの秒数 */ time: number;
  /** 入るときの前向きの速さと、踏み切る所までの距離 */ pace: number;
  lead: number;
  /** 跳ぶ向きから見た、体の向き（度） */ from: number;
  /** 踏み切るまで足を置く所 [左後, 右後, 左前, 右前] と、その向き（度） */ feet: Vector3[];
  yaws: number[];
  /** しゃがみきったときの、膝の開き */ knee: number;
}
/** これより下へ跳ぶときは、前足を先に伸ばして降りる形にする */
export const DOWN = -0.12;
/** 下へ跳ぶときに、重心が跳び上がる高さ */
export const HOP = 0.025;
/** しゃがみの終わりに残っている、前向きの速さの割合 */
export const CARRY = 0.55;
/** 速さ pace で入り、time 秒でしゃがみきるまでに進む距離 */
export const runway = (pace: number, time: number) => ((1 + CARRY) / 2) * pace * time;
/** 高さの差 rise を、溜めずに跳ぶ前のしゃがみの秒数。高いほど、深く長く沈む。降りるときは、前足を縁の先へ伸ばす間 */
export const dipping = (rise: number) => (rise < DOWN ? lerp(0.2, 0.3, clamp(-rise / 2.6)) : lerp(0.17, 0.27, clamp((rise + 0.2) / 1.3)));

/** 溜めた姿勢から跳ぶ・壁で手を離すときの、始まりの姿勢と行き先。すべて跳ぶ向きの座標（-Y へ跳ぶ） */
export interface Spring {
  /** leap = 縁の上へ一気に、climb = 前足を縁に掛ける、wall = 壁を掻いて落ちる、free = 前へ、drop = 手を離して落ちる */
  kind: 'leap' | 'climb' | 'wall' | 'free' | 'drop';
  /** 始まりの重心と、胴の傾き・丸まり・頭の傾き */ com: Vector3;
  phi: number;
  kap: number;
  nose: number;
  /** 始まりの足 [左後, 右後, 左前, 右前] と、かかと・手首の角度 */ feet: Vector3[];
  mp: number;
  hp: number;
  /** 着いたあとの立ち位置までの距離 */ travel: number;
  /** 着くまでに左へずれる量 */ side: number;
  /** 縁（壁の面）までの距離、跳ぶ向きに対する面の傾き（右へ 1 進むと手前へ出る量）、縁の高さ */ wall: number;
  skew: number;
  top: number;
  /** 重心の頂点の高さ。climb では掴む所から決まる */ apex: number;
  /** 跳ぶ向きから見た体の向き [始まり, 終わり]（度） */ yaw: [number, number];
  /** climb で前足を掛ける所 [左, 右] */ hold?: Vector3[];
  /** climb で掴む瞬間の重心 */ grip?: Vector3;
}
export const herm = (a: number, va: number, b: number, vb: number, h: number, t: number) => {
  const u = clamp(t / h),
    u2 = u * u,
    u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * va * h + (-2 * u3 + 3 * u2) * b + (u3 - u2) * vb * h;
};

/** 溜めた跳躍で、尾が流れ始めるまでの秒数 */
const CROUCH = 0.3;
/** 尾の形：沈みきり、踏み切り、宙、着地、落ち着くまで */
export const TAILS = [
  [-10, -24, -30, -22, -4, 10, 20, 28],
  [-34, -30, -22, -10, 0, 6, 10, 12],
  [30, 24, 10, -4, -14, -18, -18, -16],
  [44, 46, 38, 22, 6, -4, -8, -10],
  [10, 6, -4, -10, -6, 4, 14, 22],
];

/** 跳ぶのに使う体の寸法。左側の値で持ち、右は符号を変えて使う */
export class Body {
  readonly trunk: Trunk;
  /** 胸から見た肩・頭・首の付け根、腰から見た股関節、つま先から見た飛節 */
  readonly shoulder: Vector3;
  readonly head: Vector3;
  readonly nape: Vector3;
  readonly hip: Vector3;
  readonly ankle: Vector3;
  readonly neck: number;
  /** 立っているときの、前足と後足の先 */
  readonly fore: Vector3;
  readonly hind: Vector3;
  constructor(
    S: CatSolver,
    readonly std: Ctl,
  ) {
    this.trunk = new Trunk(S);
    const H = (n: string) => S.H[S.id[n]];
    this.shoulder = H('upperarm_l').clone().sub(H('chest'));
    this.hip = H('thigh_l').clone().sub(H('pelvis'));
    this.head = H('head').clone().sub(H('chest'));
    this.nape = H('neck_01').clone().sub(H('chest'));
    this.neck = S.neck.L;
    this.ankle = H('foot_l').clone().sub(S.T[S.id.foot_l]);
    this.fore = S.T[S.id.hand_l].clone();
    this.hind = S.T[S.id.foot_l].clone();
  }
  /** 肩・股の、いまの場所 */
  private joint(out: Vector3, at: Vector3, s: number, from: Vector3, q: Quaternion) {
    return out.set(at.x * SIGN[s], at.y, at.z).applyQuaternion(q).add(from);
  }
  shoulderAt(out: Vector3, s: number) {
    return this.joint(out, this.shoulder, s, this.trunk.che, this.trunk.qc);
  }
  hipAt(out: Vector3, s: number, wide = 0) {
    return this.joint(out, _w.copy(this.hip).setX(this.hip.x + wide), s, this.trunk.pel, this.trunk.qp);
  }
  /** 足を宙で、肩・股から見た位置に置く。胴と一緒に傾く */
  fromShoulder(out: Vector3, s: number, x: number, y: number, z: number) {
    return this.shoulderAt(out, s).add(_w.set(x * SIGN[s], y, z).applyQuaternion(this.trunk.qc));
  }
  fromHip(out: Vector3, s: number, x: number, y: number, z: number) {
    return this.hipAt(out, s).add(_w.set(x * SIGN[s], y, z).applyQuaternion(this.trunk.qp));
  }
  /** 前足を p へ伸ばす。届かない間は、その向きへ伸びきる手前まで */
  stretch(out: Vector3, s: number, p: Vector3) {
    const j = this.shoulderAt(_j, s);
    return out.copy(p).sub(j).clampLength(0, 0.29).add(j);
  }
}
const _w = new Vector3(),
  _j = new Vector3(),
  _hv = new Vector3(),
  _toe = new Vector3(),
  _qa = new Quaternion(),
  _qb = new Quaternion(),
  _qc = new Quaternion(),
  _qd = new Quaternion(),
  /** 足：始まりから運んでいく点、宙での点、着く点 */
  _foot = new Vector3(),
  _air = new Vector3(),
  _open = new Vector3(),
  _spot = new Vector3(),
  _back = new Vector3(),
  _q = new Quaternion();

/** 胴の傾き・丸まり・頭の傾きの表。[時刻, 角度, 時刻, 角度, …] */
export interface Poses {
  phi: number[];
  kap: number[];
  nose: number[];
}
/** 着いた足を、立ち姿の置き場所へ運び始める時刻と、かける秒数。運ばなければ null */
export type Stepping = readonly [at: number, time: number] | null;

/** 1 回の跳躍。時刻と速さは aim が始めに決め、tick が毎刻みの制御値を作る。跳び方ごとに変わる所だけを、下のクラスが書き換える */
export abstract class Flight {
  private flex?: Flex;
  get tailControl() {
    const depth = this.plan.inverted || this.plan.shove ? 1 : twistForDrop(-this.plan.rise);
    return depth * smooth(this.t1 - 0.12, this.t1 + 0.04, this.u) * (1 - smooth(this.t2 + 0.2, this.end, this.u));
  }
  /** 経った秒数。溜めずに台や前へ跳ぶときは、沈んでいる間が負 */
  u = 0;
  /** 蹴り始め・踏み切り・着地・終わりの時刻、離れるときの速さ */
  t0 = 0;
  t1 = 0;
  t2 = 0;
  end = 0;
  vy = 0;
  vz = 0;
  /** 前足を縁に掛けて、よじ登る跳び方か */ readonly climbs: boolean = false;
  /** 上へ蹴らずに、胸から降りる跳び方か */ readonly lowers: boolean = false;
  /** 着く瞬間の、上下の速さ */ protected vl = 0;
  /** 重心の通る点：沈みきった所、踏み切る所、着く所。com はいまの重心 */
  protected readonly lo = new Vector3();
  protected readonly tk = new Vector3();
  protected readonly ld = new Vector3();
  protected readonly com = new Vector3();
  /** 着いてから、立ち位置が重心より先へ出る距離 */ protected far = 0.325;
  /** しゃがみきる時刻と、蹴る前（u < 0）に沈んでいる秒数 */
  protected low0: number;
  protected pre = 0;
  /** 蹴り始めの、前向きの速さ */ protected carry = 0;
  /** 上がる・降りる度合い 0-1、着く強さ、宙にいる秒数と、その真ん中の時刻 */
  protected up = 0;
  protected down = 0;
  protected hard = 1;
  protected air = 0;
  protected mid = 0;
  /** 尾の形を移す時刻 */ private beats: number[] = [];
  private poses: Poses = { phi: [0, 0], kap: [0, 0], nose: [0, 0] };
  /** いまの胴の傾き・丸まり・頭の傾き */ protected readonly now = { phi: 0, kap: 0, nose: 0 };
  constructor(
    protected readonly body: Body,
    readonly plan: JumpPlan,
  ) {
    this.low0 = plan.dip ? plan.dip.time : CROUCH;
  }
  /** 立ち位置から、着いたあとの立ち位置までの距離 → 重心が飛ぶ距離 */
  static reach(root: number, run: boolean) {
    return Math.max(0.04, root - (run ? 0.3 : 0.325));
  }

  // ------------------------------------------------------------ 計画
  /** 速さと時刻を決める。作った後に 1 度だけ呼ぶ */
  begin(): this {
    this.aim();
    this.measure();
    return this;
  }
  /** t0・t1・t2・end と、離れる・着くときの速さ、重心の通る点を決める */
  protected abstract aim(): void;
  /** 胴と頭の傾きの表 */
  protected abstract shape(): Poses;
  /** 降りる度合い 0-1 */
  protected depth() {
    return clamp(-this.plan.rise / 0.7);
  }
  /** aim の結果から決まる値をそろえる。着く高さを選び直したときも呼ぶ */
  private measure() {
    const { t1, t2 } = this;
    this.up = clamp(this.plan.rise / 0.9);
    this.down = this.depth();
    this.hard = clamp(-this.vl / 4.5, 0.5, 1.5);
    this.air = t2 - t1;
    this.mid = t1 + this.air * 0.5;
    this.beats = [this.low0 - this.pre, t1, t1 + Math.min(0.24, this.air * 0.5), t2 + 0.02, t2 + 0.35];
    this.poses = this.shape();
  }
  /** 重心が com だけ上がって、rise 高い所へ落ちてくるまでの秒数 */
  protected static hang(com: number, rise: number) {
    return (Math.sqrt(2 * GRAVITY * com) + Math.sqrt(Math.max(0, 2 * GRAVITY * (com - rise)))) / GRAVITY;
  }
  /** t0 から push 秒蹴って、T 秒後に着く放物線 */
  protected arc(t0: number, push: number, T: number) {
    const { dist, rise } = this.plan;
    this.vz = rise / T + (GRAVITY * T) / 2;
    this.t0 = t0;
    this.t1 = this.t0 + push;
    this.t2 = this.t1 + T;
    this.vy = -dist / T;
    this.vl = this.vz - GRAVITY * T;
  }
  /** 立ち位置から見た、終わりの立ち位置（前へ） */
  get travel() {
    return this.far + this.plan.dist;
  }
  /** 押された後の水平移動。衝突速度にこの秒数を掛ける。着地前の 0.12 秒で等減速する。 */
  slideTime(at: number) {
    const t = Math.min(at, this.t2), brake = 0.12;
    return t - Math.max(0, t - this.t2 + brake) ** 2 / (2 * brake);
  }
  /** すでに t 秒しゃがんでいたことにして、その先から始める */
  skip(t: number) {
    this.u += Math.min(t, this.low0);
  }
  /** 蹴り始めるまでの残りの秒数 */
  get wait() {
    return this.t0 - this.u;
  }
  /** 溜めた脚で蹴っている（または、まだ沈んでいる）間か */
  get kicking() {
    return false;
  }
  /** 着いた後、終わりを待たずに歩き出せるか */
  get canWalk() {
    return this.u > this.t2 + 0.34;
  }
  /** 宙にいて、着く高さを選び直せるか */
  get adjustable() {
    return this.u > this.t1 && this.u < this.t2 - 0.08;
  }
  /** 着く瞬間の重心の、床からの高さ */
  protected get landing() {
    return this.body.trunk.mid.z - 0.018;
  }
  /** 着地の瞬間の高さが変わったとき（台が無かった・低かった）は、落ち続けて新しい面に着く */
  retarget(rise: number) {
    if (this.u > this.t2 - 0.05) return;
    // 踏み切る瞬間の重心は、立ち姿より高いことがある
    const z = rise + this.landing,
      T = (this.vz + Math.sqrt(Math.max(0.01, this.vz ** 2 - 2 * GRAVITY * (z - this.tk.z)))) / GRAVITY;
    if (this.t1 + T < this.u + 0.05) return;
    this.plan.rise = rise;
    this.end += this.t1 + T - this.t2;
    this.t2 = this.t1 + T;
    this.plan.dist = -this.vy * T;
    this.vl = this.vz - GRAVITY * T;
    this.ld.set(0, this.tk.y - this.plan.dist, z);
    this.measure();
  }

  // ------------------------------------------------------------ 重心
  /** 立っているときの、重心の高さ */
  protected get stand() {
    return this.body.trunk.mid.z - 0.016;
  }
  private center(u: number) {
    if (u < this.t0) this.crouch(u);
    else if (u < this.t1) this.push(u);
    else if (u < this.t2) this.fly(u);
    else this.settle(u);
  }
  /** 沈む */
  protected abstract crouch(u: number): void;
  /** 蹴る */
  protected abstract push(u: number): void;
  /** 宙。放物線 */
  protected fly(u: number) {
    const { tk } = this,
      a = u - this.t1;
    this.com.set(0, tk.y + this.vy * a, tk.z + this.vz * a - (GRAVITY * a * a) / 2);
  }
  /** 着いてから */
  protected abstract settle(u: number): void;
  /** 着く速さを、脚の曲がる範囲で受け止めて沈む高さ（least は、少なくとも沈む深さ）と、行き過ぎずに止まりきるまでの時間 */
  protected soak(least = 0.03) {
    const { vl } = this,
      sink = clamp(0.014 + 0.004 * vl * vl, least, 0.12);
    return { low: this.plan.rise + this.stand - sink, time: clamp((2.9 * (sink - 0.004)) / Math.max(-vl, 0.5), 0.033, 0.15) };
  }
  /** 着いた勢いで沈んでから立ち上がるときの、重心の高さ。a は着いてからの秒数 */
  protected absorb(a: number, least?: number) {
    const { low, time } = this.soak(least);
    return a < time ? herm(this.ld.z, this.vl, low, 0, time, a) : lerp(low, this.plan.rise + this.stand, smooth(time + 0.02, time + 0.68, a));
  }

  // ------------------------------------------------------------ 胴・頭・尾
  protected attitude(u: number) {
    const { now, poses } = this;
    now.phi = track(u, poses.phi);
    now.kap = track(u, poses.kap);
    now.nose = track(u, poses.nose);
  }
  /** 胴を置いた後の直し */
  protected brace(_u: number, _h: number) {}
  /** 頭が胸の向きに付いていく度合い */
  protected readonly follow: number = 0.55;
  /** 頭の置き場所（胸から見た hv）の直し */
  protected gaze(_u: number, _hv: Vector3) {}
  /** 跳ぶ向きから見た、体の向き（度） */
  protected turning(u: number) {
    const { dip } = this.plan;
    return dip ? dip.from * (1 - smooth(-this.pre, this.t1, u)) : 0;
  }
  /** 尾の i 番目の仰角：踏み切りで流れ、宙で持ち上がって釣り合いを取り、着地で下がる。rest は立ち姿の値 */
  protected tail(u: number, i: number, rest: number) {
    const k = this.beats;
    if (u > k[4]) return lerp(TAILS[4][i], rest, smooth(k[4], this.end - 0.05, u));
    // 走りながらは、沈みきる前に踏み切る。後の形を先に見る
    for (let j = 3; j >= 0; j--) if (u >= k[j] && u < k[j + 1]) return lerp(TAILS[j][i], TAILS[j + 1][i], smooth(k[j], k[j + 1], u));
    return u < k[0] ? lerp(rest, TAILS[0][i], smooth(-this.pre, k[0], u)) : TAILS[4][i];
  }

  // ------------------------------------------------------------ 足に共通
  /** 始まりの足の置き場所。i = 左後, 右後, 左前, 右前 */
  protected foot(i: number, out: Vector3) {
    const at = (this.plan.spring ?? this.plan.dip)?.feet[i];
    return at ? out.copy(at) : out.fromArray(this.body.std, (i > 1 ? KS.fp : KS.bp)[i & 1]);
  }
  /** 足先が下を向いている分だけ、足の裏より下へ出る指の長さ */
  protected toes(q: Quaternion) {
    return 0.055 * Math.max(0, -_toe.set(0, -1, 0).applyQuaternion(q).z);
  }
  /** 着く点へ寄せる度合い 0-1。land は着く時刻 */
  protected arrive(u: number, land: number, fore: boolean) {
    const span = fore ? 0.07 : 0.1;
    return clamp((u - land + span) / span) ** 2;
  }
  /** 宙にいる間に触れている物（壁）に足を置く */
  protected press(_p: Vector3, _q: Quaternion, _s: number, _u: number, _fore: boolean) {}
  /** 台から降りるとき、足先が縁を越えるまでは床より上を通す。lift は足を運ぶ進み、tip は足の裏より下へ出る指の長さ */
  protected overEdge(p: Vector3, sole: number, _lift: number, _tip: number) {
    const e = this.plan.edge;
    if (e) p.z = Math.max(p.z, lerp(sole + 0.014, p.z, smooth(e + 0.03, e + 0.16, -p.y)));
  }
  /** 着いた足 p を、立ち姿の置き場所（std の i）へ運ぶ。from は着いた所 */
  private step(p: Vector3, q: Quaternion, u: number, when: Stepping, from: Vector3, i: number, high: number, curl: number) {
    if (!when || u <= when[0]) return;
    const { std } = this.body,
      x = clamp((u - when[0]) / when[1]),
      y = smooth(0, 1, x),
      up = Math.sin(Math.PI * x) ** 2;
    p.set(lerp(from.x, std[i], y), lerp(from.y, std[i + 1] - this.travel, y), from.z + high * up);
    euler(q, curl * up);
  }

  // ------------------------------------------------------------ 前足：踏み切りの少し前に離れ、胸の下でたたみ、下りで前へ伸ばして先に着く
  /** 離れる時刻と着く時刻 */
  protected abstract foreTimes(s: number): readonly [leave: number, land: number];
  /** 離れてから、宙の形になるまでの秒数 */
  protected readonly foreSwing: number = 0.13;
  /** 宙での前足の、体の傾きに対する高さ 0-1。高い所へ跳ぶときは、胸の前へ上げておく */
  protected get high() {
    return 0;
  }
  /** 宙での前足の場所 p と向き q */
  protected foreAir(s: number, u: number, leave: number, land: number, p: Vector3, q: Quaternion) {
    const { body, t1, t2, down, high } = this,
      open = smooth(t1 + this.air * 0.28, t2 - 0.05, u);
    body.fromShoulder(p, s, -0.006, lerp(-0.112, -0.165, high), lerp(-0.196, -0.13, high));
    body.fromShoulder(_open, s, -0.006, -0.146 + 0.04 * down, -0.208 + lerp(0, -0.05, down));
    this.grasp(s, u, land, _open);
    p.lerp(_open, down > 0.3 ? Math.max(open, smooth(leave, t1, u) * 0.8) : open);
    euler(q, 40)
      .premultiply(body.trunk.qc)
      .slerp(_qb.copy(body.trunk.qc).multiply(rotX(_qc, 12)), open);
  }
  /** 伸ばした前足 p を、掛ける所へ向ける */
  protected grasp(_s: number, _u: number, _land: number, _p: Vector3) {}
  /** 着く点の、体の真下からのずれ（前へ負）。速く着くほど、前足は体の先へ着く */
  protected stride(_land: number, off: number) {
    return off - 0.052;
  }
  /** 前足の着く点の直し。off は左右の足のずれ */
  protected foreSpot(_p: Vector3, _s: number, _u: number, _land: number, _off: number) {}
  /** 着く少し前まで、床より上を通すか */
  protected readonly foreClear: boolean = true;
  /** 着いた前足の向き（度） */
  protected foreTurn(_s: number, _turn: number) {
    return 0;
  }
  /** 手首の曲げ。leave までの部分は wristOut が決める */
  protected wrist(_s: number, u: number, leave: number, land: number) {
    return track(u, [...this.wristOut(leave), land - 0.05, -12, land, -10, land + 0.1, -26 - 10 * this.hard, land + 0.4, -8, this.end, -3]);
  }
  protected wristOut(leave: number): number[] {
    return [0, -3, Math.max(0.01, leave - 0.12), -14, leave - 0.02, 6, leave + 0.04, 28, leave + 0.16, 6];
  }
  protected claw(u: number, land: number) {
    return 0.4 * bump(u, land, 0.12) + 0.8 * this.up * bump(u, land, 0.16);
  }
  /** 前足の仕上げ（壁や縁をよける、台の上を歩くなど） */
  protected foreEnd(_p: Vector3, _q: Quaternion, _s: number, _u: number, _land: number, _c: Ctl) {}
  /** 着いた前足の踏み替え */
  protected foreStep(_s: number, _land: number): Stepping {
    return null;
  }
  private foreleg(s: number, u: number, turn: number, c: Ctl) {
    const { body, plan, t1, hard } = this,
      i = KS.fp[s],
      sole = body.fore.z,
      off = s ? -0.012 : 0.012,
      [leave, land] = this.foreTimes(s),
      p = _foot,
      q = _q;
    this.foreAir(s, u, leave, land, _air, _qa);
    _spot.set((body.fore.x - 0.008) * SIGN[s], this.ld.y - body.trunk.mid.y + body.fore.y + this.stride(land, off), plan.rise + sole);
    this.foreSpot(_spot, s, u, land, off);
    const w = smooth(leave, leave + this.foreSwing, u),
      k = this.arrive(u, land, true);
    this.foot(2 + s, p).lerp(_air, w);
    if (!this.lowers && u < t1) p.z = Math.max(p.z, sole);
    p.lerp(_spot, k);
    if (this.foreClear && u > t1 + 0.1 && u < land) p.z = Math.max(p.z, lerp(-9, _spot.z + 0.012 * (1 - k), smooth(land - 0.12, land - 0.05, u)));
    this.press(p, _qa, s, u, true);
    rotZ(q, plan.dip ? plan.dip.yaws[2 + s] : turn).slerp(_qa, w).slerp(rotZ(_qd, this.foreTurn(s, turn)), k);
    c[KS.hp[s]] = this.wrist(s, u, leave, land);
    c[KS.fclaw[s]] = this.claw(u, land);
    c[KS.elb[s]] = 8 * bump(u, land + 0.1, 0.16);
    this.foreEnd(p, q, s, u, land, c);
    this.step(p, q, u, this.foreStep(s, land), _spot, i, 0.03, 40);
    this.overEdge(p, sole, w, this.lowers ? this.toes(q) : 0);
    p.toArray(c, i);
    q.toArray(c, KS.f_q[s]);
    c[KS.splay[s]] = 11 * bump(u, land + 0.03, 0.16) * hard;
    c[KS.clz[s]] = 0.018 * bump(u, land + 0.09, 0.17) * hard;
  }

  // ------------------------------------------------------------ 後足：つま先で最後まで押し、宙で引き付け、前足の近くへ着く
  protected abstract hindTimes(s: number): readonly [leave: number, land: number];
  protected readonly hindSwing: number = 0.11;
  /** 離れた直後の、股から見た後足の場所 p。戻り値は、胴に対する足の傾き（度） */
  protected trailing(s: number, _u: number, p: Vector3) {
    this.body.fromHip(p, s, 0.012, 0.14, -0.205);
    return 58;
  }
  /** 引き付けたときの、後足の場所 p と向き q */
  protected tuckAt(s: number, p: Vector3) {
    this.body.fromHip(p, s, 0.012, -0.1, -0.212 + 0.02 * this.up);
  }
  protected tuckTurn(q: Quaternion) {
    q.copy(this.body.trunk.qp).multiply(rotX(_qc, 8 + 30 * this.up));
  }
  /** 引き付ける進み 0-1 */
  protected folding(u: number) {
    return smooth(this.t1 + 0.04, this.t1 + Math.min(0.26, this.air * 0.75), u);
  }
  /** 宙での後足の場所 p と向き q */
  protected hindAir(s: number, u: number, _land: number, p: Vector3, q: Quaternion) {
    const fold = this.folding(u),
      angle = this.trailing(s, u, p);
    this.tuckAt(s, _back);
    this.tuckTurn(_qb);
    p.lerp(_back, fold);
    euler(q, angle).premultiply(this.body.trunk.qp).slerp(_qb, fold);
  }
  /** 着いた前足から、後足の着く点までの距離 */
  protected get gap() {
    return 0.236;
  }
  protected hindSpot(_p: Vector3, _off: number) {}
  /** 宙にいる後足を、着く面より上に保ち始める時刻。null なら保たない */
  protected get hindClear(): number | null {
    return this.t1 + this.air * (0.35 + 0.3 * this.up);
  }
  /** 着く前後の後足 p が、下を向いた指 tip の分だけ床や台に入らないようにする */
  protected setDown(p: Vector3, spot: Vector3, tip: number, u: number, land: number) {
    if (u > this.t2 - 0.1 && u < land + 0.05) p.z = Math.max(p.z, spot.z + tip);
  }
  /** かかとの上がり。蹴り終わるまでの部分は ankleOut が決める。rest は立ち姿の値 */
  protected heel(u: number, land: number, rest: number) {
    return track(u, [...this.ankleOut(rest), this.t1 + Math.min(0.2, this.air * 0.7), -6, land - 0.03, -12, land + 0.1, -26, land + 0.46, -6, this.end - 0.05, rest]);
  }
  protected ankleOut(rest: number): number[] {
    const { t0, t1, low0 } = this;
    return [0, rest, low0 * 0.9, -32, Math.max(low0 * 0.95, t0 - 0.02), -30, t1 - 0.03, 32, t1 + 0.02, 38];
  }
  /** しゃがむ間の、膝の開き */
  protected splay(u: number) {
    return 6 * bump(u, this.low0, this.low0);
  }
  /** 後足の仕上げ。足先の指は tip だけ下へ出ている */
  protected hindGuard(_p: Vector3, _tip: number) {}
  protected hindEnd(_p: Vector3, _q: Quaternion, _s: number, _u: number, _land: number, _c: Ctl) {}
  protected hindStep(_s: number, _land: number): Stepping {
    return null;
  }
  private hindleg(s: number, u: number, turn: number, c: Ctl) {
    const { body, plan, t1 } = this,
      i = KS.bp[s],
      sole = body.hind.z,
      off = s ? -0.012 : 0.012,
      [leave, land] = this.hindTimes(s),
      p = _foot,
      q = _q,
      front = _spot.y;
    this.hindAir(s, u, land, _air, _qa);
    _spot.set((body.hind.x + 0.008) * SIGN[s], front + this.gap + off * (s ? 0.5 : 1), plan.rise + sole);
    const w = smooth(leave, leave + this.hindSwing, u),
      k = this.arrive(u, land, false),
      clear = this.hindClear;
    this.hindSpot(_spot, off);
    this.foot(s, p).lerp(_air, w).lerp(_spot, k);
    if (clear !== null && u > t1 + 0.1 && u < land) p.z = Math.max(p.z, lerp(-9, _spot.z + 0.012 * (1 - k), smooth(clear, land - 0.06, u)));
    this.press(p, _qa, s, u, false);
    rotZ(q, plan.dip ? plan.dip.yaws[s] : turn).slerp(_qa, w).slerp(_qd.identity(), k);
    // 下を向いた指が、床や台に入らない高さで着く
    const tip = this.toes(q);
    this.setDown(p, _spot, tip, u, land);
    this.hindGuard(p, tip);
    this.step(p, q, u, this.hindStep(s, land), _spot, i, 0.018, 24);
    this.overEdge(p, sole, w, tip);
    c[KS.mp[s]] = this.heel(u, land, body.std[KS.mp[s]]);
    c[KS.tcu[s]] = 16 * bump(u, t1 + 0.05, 0.14) * (this.lowers ? w : 1);
    c[KS.knee[s]] = this.splay(u) + 8 * bump(u, land + 0.12, 0.2);
    this.hindEnd(p, q, s, u, land, c);
    p.toArray(c, i);
    q.toArray(c, KS.b_q[s]);
  }

  // ------------------------------------------------------------ 1 刻み
  /** 狙いに集中している度合い 0-1 */
  protected attention(u: number) {
    return smooth(0.05, 0.3, u);
  }
  /** 根元の高さ。着くときに、着く面の高さになる */
  protected root(u: number) {
    return this.plan.rise * smooth(this.t1, this.t2, u);
  }
  /** 足が床を踏んでいるとみなす、踏み切りの何秒前までと、着いて何秒後から */
  protected readonly grounded: readonly [until: number, from: number] = [0.025, 0.03];
  /** 刻みを進めて制御値を作る（踏み切り地点から見た座標）。まだ続くなら true */
  tick(h: number, c: Ctl) {
    const u = (this.u += h),
      { body, com, pre, t1, t2, end, now } = this,
      { trunk: T, std } = body,
      m = T.mid;
    c.set(std);
    this.center(u);
    this.attitude(u);
    T.set(now.phi, now.kap, com);
    this.brace(u, h);
    const hv = _hv.copy(body.head).applyQuaternion(_qa.identity().slerp(T.qc, this.follow));
    hv.y -= 0.012;
    hv.z -= 0.022 + 0.012 * bump(u, t2 + 0.13, 0.2) * this.hard;
    this.gaze(u, hv);
    hv.add(T.che);
    euler(_qa, now.nose);
    // 跳ぶ向きと体の向きの差は、宙で消す
    const turn = this.turning(u);
    if (turn) {
      T.turn(turn, com);
      rotZ(_qb, turn);
      hv.sub(com).applyQuaternion(_qb).add(com);
      _qa.premultiply(_qb);
    }
    T.pel.toArray(c, K.pel_p);
    T.che.toArray(c, K.che_p);
    T.qp.toArray(c, K.pel_q);
    T.qc.toArray(c, K.che_q);
    hv.toArray(c, K.hd_p);
    _qa.toArray(c, K.hd_q);
    for (let i = 0; i < 8; i++) {
      c[K.tail_e + i] = this.tail(u, i, std[K.tail_e + i]);
      c[K.tail_a + i] *= 1 - smooth(-pre, this.low0 - pre, u) * (1 - smooth(t2 + 0.3, end, u));
    }
    const eye = this.attention(u) * (1 - smooth(t2 + 0.3, end - 0.2, u));
    for (let s = 0; s < 2; s++) {
      this.foreleg(s, u, turn, c);
      this.hindleg(s, u, turn, c);
      c[KS.ear[s]] = 4 * eye - 12 * bump(u, this.mid, this.air);
      c[KS.ear[s] + 1] = -6 * eye;
      c[KS.wsk[s]] = 14 * eye + 10 * bump(u, t2, 0.25);
      c[KS.brow[s]] = 0.3 * eye;
      c[KS.blink[s]] = 0.7 * bump(u, t2 + 0.06, 0.09);
    }
    c[K.eye + 1] = -5 * bump(u, 0.3, 0.25) + 9 * bump(u, t2 - 0.05, 0.25);
    c[K.br] = 0.7 * smooth(0.1, 0.5, u + pre) * (1 - smooth(t2, t2 + 0.2, u)) + 0.4 * bump(u, t2 + 0.55, 0.35);
    c[K.pup] = 0.34 + 0.2 * smooth(0, 0.3, u + pre) * (1 - smooth(t2, end, u));
    c[K.root_p + 1] = com.y - m.y;
    c[K.root_p + 2] = this.root(u);
    c[K.ground] = u < t1 - this.grounded[0] || u > t2 + this.grounded[1] ? 1 : 0;
    if (u < t2 && (this.plan.inverted || this.plan.shove || (u > t1 && twistForDrop(-this.plan.rise))))
      rightInAir(this, body, com, c, this.flex ??= new Flex(), h);
    return u < end;
  }
}
