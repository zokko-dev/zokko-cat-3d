/** 跳び方ごとの違い。共通の流れは CatJump.ts の Flight にあり、ここでは、速さの決め方・重心の道筋・足の運びのうち、変わる所だけを書く。
 *
 *  Running    走りながら
 *  Righting   逆さから空中で身を返して着地
 *  Descending 沈んで前へ出て、段の下へ跳び降りる
 *  Lowering   縁から前足を下ろし、胸から降りる
 *  Sprung     溜めた脚で蹴る（下の 6 つの土台）
 *    Hopping  前へ、または低い台へ
 *    Mounting 台へ。前足で縁を押さえて乗り込む
 *    Climbing 前足を縁に掛ける。続きは CatSpring.ts の Ledge
 *    Kicking  高い壁の中段を後足で一度蹴ってから、前足を掛ける
 *    Clawing  届かない壁。掻いて落ちる
 *    Falling  縁から手を離して落ちる */
import { Quaternion, Vector3 } from 'three';
import { KS, SCALE, SIGN, type Ctl } from './CatSkeleton.ts';
import { type Body, CARRY, DOWN, Flight, GRAVITY, HOP, type JumpPlan, type Poses, type Spring, type Stepping, TAILS, herm } from './CatJump.ts';
import { RAD, bump, clamp, euler, lerp, rotY, rotZ, smooth, track } from './CatMath.ts';
import { landingTail, twistForDrop } from './CatRighting.ts';

/** 計画に合う跳び方を選んで始める */
export function takeoff(body: Body, plan: JumpPlan): Flight {
  return choose(body, plan).begin();
}
function choose(body: Body, p: JumpPlan): Flight {
  if (p.inverted || p.shove) return new Righting(body, p);
  switch (p.spring?.kind) {
    case undefined:
      return p.run ? new Running(body, p) : p.advance !== undefined ? new Lowering(body, p) : new Descending(body, p);
    case 'climb':
      return p.rise >= 1.2 / SCALE ? new Kicking(body, p) : new Climbing(body, p);
    case 'wall':
      return new Clawing(body, p);
    case 'drop':
      return new Falling(body, p);
    case 'leap':
      return p.rise >= 0.4 ? new Mounting(body, p) : new Hopping(body, p);
    case 'free':
      return new Hopping(body, p);
  }
}

const _p = new Vector3(),
  _q = new Quaternion(),
  _o = new Vector3(),
  _r = new Quaternion();

// ================================================================ 逆さからの着地
/** 空中の姿勢は CatRighting。ここでは放す瞬間と、回り終えてからの四肢と胴を決める。 */
class Righting extends Flight {
  override get adjustable() {
    return false;
  }
  protected override readonly grounded = [1, 0] as const;
  protected aim() {
    const { mid } = this.body.trunk;
    this.far = 0;
    this.t0 = this.t1 = this.plan.shove?.slide ?? 0.16;
    this.tk.copy(mid);
    this.ld.set(0, mid.y, this.plan.rise + mid.z + 0.018);
    this.t2 = this.t1 + Math.sqrt((2 * (this.tk.z - this.ld.z)) / GRAVITY);
    this.vl = -GRAVITY * (this.t2 - this.t1);
    this.end = this.t2 + 0.8;
  }
  protected crouch() {
    this.com.copy(this.tk);
  }
  protected push() {}
  protected override root(u: number) {
    const a = Math.max(0, u - this.t1), b = this.air - 0.05;
    return a < b ? -0.5 * GRAVITY * a * a : herm(-0.5 * GRAVITY * b * b, -GRAVITY * b, this.plan.rise, 0, 0.07, a - b);
  }
  protected settle(u: number) {
    const a = u - this.t2,
      rest = this.plan.rise + this.stand,
      low = rest - 0.123,
      brake = (2.85 * (this.ld.z - low)) / -this.vl;
    this.com.set(0, this.ld.y - 0.027 * smooth(0, 0.14, a) * (1 - smooth(0.14, 0.45, a)),
      a < brake ? herm(this.ld.z, this.vl, low, 0, brake, a) : lerp(low, rest, smooth(0.12, 0.54, a)));
  }
  protected shape(): Poses {
    const t = this.t2;
    return {
      phi: [0, 14, t - 0.018, 14, t + 0.095, -2, t + 0.36, 1],
      kap: [0, 9, t, 9, t + 0.11, 27, t + 0.46, 0],
      nose: [0, 17, t, 17, t + 0.09, 3, t + 0.28, -4, t + 0.55, 2],
    };
  }
  protected override tail(u: number, i: number, rest: number) {
    return landingTail(this, u, i, rest);
  }
  protected foreTimes(s: number) {
    return [-0.2, this.t2 + 0.009 * s] as const;
  }
  protected hindTimes(s: number) {
    return [-0.2, this.t2 + 0.07 + 0.012 * (1 - s)] as const;
  }
  protected override arrive(u: number, land: number, fore: boolean) {
    // 真下へ落ちる前脚は、床が近づくまで肩からの長さを保つ。
    return fore ? smooth(land - 0.075, land, u) : super.arrive(u, land, fore);
  }
  protected override foreAir(s: number, _u: number, _leave: number, _land: number, p: Vector3, q: Quaternion) {
    this.body.shoulderAt(p, s);
    p.y -= 0.045;
    euler(q, 12);
  }
  protected override foreEnd(p: Vector3, _q: Quaternion, s: number, u: number, land: number) {
    // 前足を床まで引き伸ばさず、肉球が着く直前に足先の落下を止めて肘に荷重を移す。
    const reach = this.com.z - this.ld.z - 0.015 + 0.022 * s, width = 0.058;
    if (u < land + 0.02) p.z = this.plan.rise + this.body.fore.z + (reach > width ? reach : Math.max(0, reach + width) ** 2 / (4 * width));
  }
  protected override hindAir(s: number, _u: number, _land: number, p: Vector3, q: Quaternion) {
    this.body.hipAt(p, s, 0.04);
    p.z -= 0.267;
    euler(q, 10);
  }
  protected override stride() {
    return 0;
  }
  protected override hindSpot(p: Vector3) {
    p.y = this.body.hind.y;
  }
}

// ================================================================ 走りながら
/** 蹴る長さ（秒） */
const KICK = 0.05;
/** 左前足が右前足に遅れる秒数、前足が体を追い越されるまでに進む距離（疾走の歩容と同じ） */
const LAG = 0.028,
  STANCE = 0.38;
class Running extends Flight {
  protected override far = 0.3;
  protected aim() {
    const { plan: p, lo, tk, ld } = this,
      up = Math.max(p.rise, 0),
      m = this.body.trunk.mid,
      z = this.stand;
    // 助走の速さのまま届く長さだけ宙にいる
    this.arc(0, KICK, clamp(p.dist / p.run, Flight.hang(up + 0.05, p.rise), Flight.hang(up + 0.32, p.rise)));
    this.end = this.t2 + STANCE / -this.vy;
    lo.set(0, m.y, z - 0.045);
    tk.set(0, m.y - p.run * KICK, z - 0.002);
    ld.set(0, tk.y - p.dist, p.rise + z - 0.002);
  }
  override get canWalk() {
    return false;
  }
  protected crouch() {}
  protected push(u: number) {
    const { lo, tk, t0, t1, plan } = this,
      d = t1 - t0,
      w = u - t0;
    this.com.set(0, herm(lo.y, -plan.run, tk.y, this.vy, d, w), herm(lo.z, -0.3, tk.z, this.vz, d, w));
  }
  protected settle(u: number) {
    const { ld, vl } = this,
      a = u - this.t2,
      deep = Math.max(this.soak().low, this.plan.rise + this.stand - 0.085),
      d = clamp((2.9 * (ld.z - deep)) / Math.max(-vl, 0.5), 0.03, 0.15);
    this.com.set(0, ld.y + this.vy * a, a < d ? herm(ld.z, vl, deep, 0, d, a) : deep);
  }
  protected shape(): Poses {
    const { t1, t2, mid } = this;
    return {
      phi: [0, -5, t1 + 0.05, -18, mid, -4, t2 - 0.02, 13, t2 + 0.14, 3],
      kap: [0, 4, t1 + 0.07, -16, mid, 14, t2 - 0.02, -6, t2 + 0.13, 34],
      nose: noseOver(this.low0, this.t0, t1, mid, t2, this.end, this.up, this.down),
    };
  }
  protected foreTimes(s: number) {
    return [-0.05, this.t2 + (s ? 0 : LAG)] as const;
  }
  protected override stride(land: number) {
    return this.vy * (land - this.t2) - 0.15;
  }
  protected override wristOut() {
    return [0, 14, 0.04, 26, 0.14, 6];
  }
  protected hindTimes(s: number) {
    return [pushed(this.t1, s), this.t2 + 0.1 + (s ? 0 : 0.02)] as const;
  }
  protected override foot(i: number, out: Vector3) {
    super.foot(i, out);
    return i > 1 ? out : out.setY(this.body.trunk.mid.y - 0.02 + (i ? 0.05 : 0));
  }
  protected override get gap() {
    return 0.1;
  }
  protected override setDown() {}
  protected override heel(u: number, land: number) {
    const { t1 } = this;
    return track(u, [0, 4, t1, 36, t1 + 0.2, -6, land - 0.03, -12, land + 0.1, -14]);
  }
}
/** 溜めずに蹴るときの、後足の離れる時刻。つま先で最後まで押す */
const pushed = (t1: number, s: number) => t1 - 0.024 + (s ? 0.012 : 0);
/** 溜めずに跳ぶときの、頭の傾き。行き先を見上げてから下を見る */
const noseOver = (low0: number, t0: number, t1: number, mid: number, t2: number, end: number, up: number, down: number) => [
  0,
  3,
  low0 * 0.8,
  -8 - 14 * up + 22 * down,
  t0,
  -6 - 16 * up + 24 * down,
  t1,
  -12 - 10 * up + 20 * down,
  mid,
  6 + 8 * down,
  ...noseLand(t2, end, down),
];
/** 着いてからの、傾き・丸まり・頭の傾き */
const noseLand = (t2: number, end: number, down: number) => [t2, 14 + 6 * down, t2 + 0.16, 4, end - 0.1, 3],
  phiLand = (t2: number, end: number, up: number, down: number) => [t2 - 0.03, lerp(18, 3, up) + 8 * down, t2 + 0.13, 6 + 6 * down, t2 + 0.34, 2, end - 0.3, 1],
  kapLand = (t2: number, end: number, hard: number) => [t2, -2, t2 + 0.14, 22 + 8 * hard, t2 + 0.42, 14, end - 0.25, 0];
/** 前足で踏みとどまってから踏み替える。勢い fast があれば、すぐに次の 1 歩を出す */
const foreAfter = (s: number, land: number, hard: number, fast: number): Stepping => {
  const brace = lerp(lerp(0.12, 0.32, clamp((hard - 0.6) / 0.6)), 0.075, fast);
  return [land + brace + (s ? lerp(0.085, 0.05, fast) : 0), lerp(0.2, 0.16, fast)];
};
const hindAfter = (s: number, land: number, fast: number, time: number): Stepping => [land + lerp(0.33, 0.16, fast) + (s ? 0 : 0.17), time];

// ================================================================ 跳び降りる
/** 蹴る長さ（秒） */
const PUSH = 0.135;
class Descending extends Flight {
  protected aim() {
    const { plan: p, lo, tk, ld } = this,
      g = GRAVITY,
      up = Math.max(p.rise, 0),
      // 前足を縁の先へ伸ばしながら、前へ倒れ込む
      over = this.lean(),
      clear = p.rise < DOWN ? HOP : lerp(0.13 + 0.1 * Math.min(p.dist, 1.8), 0.045 + 0.035 * p.dist, smooth(0.05, 0.3, up)); // 台へは、縁をわずかに越える高さで乗る
    this.arc(this.low0, PUSH, Flight.hang(Math.max(up + clear, 0.02), p.rise));
    this.end = this.t2 + 1;
    const m = this.body.trunk.mid,
      z = this.stand,
      com = this.vz ** 2 / (2 * g),
      deep = clamp(0.065 + 0.02 * com - 0.05 * up, 0.045, 0.09); // 高く跳ぶときは、上を向くぶん腰が下がるので、重心は浅めに
    lo.set(0, 0.004 + m.y - 0.05 * over, z - deep);
    tk.set(0, m.y - (0.104 + 0.03 * over), z - 0.002);
    ld.set(0, tk.y - p.dist, p.rise + z - 0.002);
  }
  /** 降りる高さに応じて、蹴り始めに前へ倒れ込む度合い 0-1 */
  private lean() {
    const { dip, rise } = this.plan,
      over = dip ? clamp(-rise / 0.7) : 0;
    this.carry = dip ? dip.pace * CARRY + 0.3 * over : 0;
    return over;
  }
  /** 沈み始めの、立ち位置からの距離と前向きの速さ */
  protected get entry() {
    const { dip } = this.plan;
    return { y: this.body.trunk.mid.y + (dip?.lead ?? 0), v: -(dip?.pace ?? 0) };
  }
  protected crouch(u: number) {
    const { lo, t0 } = this,
      { y, v } = this.entry;
    this.com.set(0, herm(y, v, lo.y, -this.carry, t0, u), lerp(this.stand, lo.z, smooth(0, this.low0, u)));
  }
  /** 蹴り始めの、上下の速さ */ protected readonly sinking: number = 0;
  protected push(u: number) {
    const { lo, tk, t0, t1 } = this,
      d = t1 - t0,
      w = u - t0;
    this.com.set(0, herm(lo.y, -this.carry, tk.y, this.vy, d, w), herm(lo.z, this.sinking, tk.z, this.vz, d, w));
  }
  protected settle(u: number) {
    const { ld, vy } = this,
      a = u - this.t2,
      y1 = ld.y + vy * 0.5 * 0.24,
      f = -this.travel + this.body.trunk.mid.y;
    this.com.set(0, a < 0.24 ? herm(ld.y, vy * 0.95, y1, -0.5, 0.24, a) : herm(y1, -0.5, f, 0, 0.62, a - 0.24), this.absorb(a));
  }
  protected shape(): Poses {
    const { t0, t1, t2, end, mid, low0, up, down } = this,
      // 蹴るときに反って伸び、宙で一度丸まり、下りで前へ傾いて前足を先に出す
      off = lerp(-26, -50, up) + 38 * down;
    return {
      phi: [0, 1, low0, 3 + 8 * down + 5 * up, t0, 1 + 14 * down + 6 * up, t0 + PUSH * 0.55, off * 0.28, t1, off * 0.86, t1 + 0.05, off, mid, lerp(-6, -24, up) + 26 * down, ...phiLand(t2, end, up, down)],
      kap: [0, 0, low0, 24 - 9 * up, t0, 26 - 11 * up, t1 - 0.01, -12 + 8 * down, t1 + 0.07, -14 + 8 * down, mid, 26 - 14 * down, ...kapLand(t2, end, this.hard)],
      nose: noseOver(low0, t0, t1, mid, t2, end, up, down),
    };
  }
  protected foreTimes(s: number): readonly [number, number] {
    return [this.t0 + 0.015 + (s ? 0 : 0.02) - 0.13 * this.down, this.t2 + (s ? 0 : 0.014)];
  }
  protected override foreStep(s: number, land: number): Stepping {
    return foreAfter(s, land, this.hard, 0);
  }
  protected hindTimes(s: number): readonly [number, number] {
    return [pushed(this.t1, s), this.t2 + 0.115 + (s ? 0 : 0.02)];
  }
  protected override hindStep(s: number, land: number): Stepping {
    return hindAfter(s, land, 0, 0.22);
  }
}

// ================================================================ 胸から降りる
/** 降りてからの踏み替え。後足が着き、左手を運び、両手で支える間を置いてから右手を出す。 */
const LEFT_STEP = 0.22, STEP_TIME = 0.145, RIGHT_STEP = LEFT_STEP + STEP_TIME + 0.03;
/** 尾。腰が落ちる間に根元から立て、先は遅れてついてくる */
const LIFT = [58, 67, 72, 74, 70, 59, 43, 27];
class Lowering extends Descending {
  override readonly lowers = true;
  protected override readonly sinking = -0.25;
  protected override readonly follow = 0.32;
  protected override readonly grounded = [0, 0] as const;
  /** 腰と肩の沈みの深さ 0-1 */ private low = 0;
  /** 着いてから、勢いで進んで止まるまでの距離（向きつき） */ private glide = 0;
  /** 後足が縁を離れる時には、すでに重心が下がっている。前足が床に届く高さまでの落下時間を解く。 */
  protected override aim() {
    const { plan: p, lo, tk, ld } = this,
      advance = p.advance!,
      m = this.body.trunk.mid,
      travel = this.travel,
      k = smooth(0.24, 0.78, -p.rise);
    this.low = k;
    this.carry = 1.4 + advance * 2;
    lo.set(0, m.y - advance - 0.13, m.z - 0.074);
    tk.set(0, m.y - advance - 0.39, m.z - 0.115 - 0.055 * k);
    this.vz = -0.52 - 0.65 * k;
    ld.z = p.rise + m.z + 0.058 + 0.09 * k;
    this.vl = -Math.sqrt(this.vz ** 2 + 2 * GRAVITY * (tk.z - ld.z));
    const air = (this.vz - this.vl) / GRAVITY,
      remaining = travel + tk.y - m.y;
    // 前足で受けてからも腰は進む。その分だけ手前で前足を着く。
    this.glide = -clamp((remaining * 0.16) / (air + 0.16), 0.14, 0.27);
    ld.y = m.y - travel - this.glide;
    p.dist = tk.y - ld.y;
    this.far = travel - p.dist;
    this.vy = -p.dist / air;
    this.t0 = this.low0;
    this.t1 = this.t0 + PUSH;
    this.t2 = this.t1 + air;
    this.end = this.t2 + 1;
  }
  /** 右手の離れ際に歩行へ渡す。途中から入力されたら、運んでいる手を着いてから渡す。 */
  override get canWalk() {
    const t = this.u - this.t2 - RIGHT_STEP;
    return (t > 0.005 && t < 0.03) || t > STEP_TIME + 0.01;
  }
  protected override get landing() {
    return this.ld.z - this.plan.rise;
  }
  protected override crouch(u: number) {
    const { lo, t0 } = this,
      { y, v } = this.entry;
    this.com.set(0, herm(y, v, lo.y, -this.carry, t0, u), herm(this.stand, 0, lo.z, this.sinking, t0, u));
  }
  protected override settle(u: number) {
    const { ld, vy, glide } = this,
      a = u - this.t2;
    this.com.set(0, herm(ld.y, vy, ld.y + glide, 0, (2.2 * glide) / vy, a), this.cushion(a));
  }
  /** 前脚が衝撃を受け、腰が遅れて沈む。前足を着いた瞬間にも下降速度を保つ。 */
  private cushion(a: number) {
    const { ld, vl } = this,
      height = this.plan.rise + this.body.trunk.mid.z,
      shoulder = height - 0.025,
      hips = height - 0.09 - 0.018 * this.low,
      brake = clamp((2 * (ld.z - shoulder)) / (-vl + 0.7), 0.035, 0.1);
    if (a < brake) return herm(ld.z, vl, shoulder, -0.7, brake, a);
    if (a < 0.25) return herm(shoulder, -0.7, hips, 0, 0.25 - brake, a - brake);
    return lerp(hips, height - 0.016, smooth(0.25, 0.59, a));
  }
  /** 腰を台に残して肩から縁の外へ出し、手が着いてから背を丸める */
  protected override shape(): Poses {
    const { t0, t1, t2, mid } = this,
      pitch = 29 + 21 * this.low;
    return {
      phi: [0, 1, t0 - 0.04, 9, t1 + 0.035, pitch * 0.85, t2 + 0.035, pitch, t2 + 0.23, 7, t2 + 0.37, 1],
      kap: [0, 0, t0, 23, mid, -5, t2, -9, t2 + 0.19, 24, t2 + 0.55, 0],
      nose: [0, 3, t0, 24, t1, 18, t2, 6, t2 + 0.18, 2, this.end, 3],
    };
  }
  protected override tail(u: number, i: number, rest: number) {
    const { t0, t2, end } = this;
    const clear = twistForDrop(-this.plan.rise);
    const high = track(u, [0, rest, t0, TAILS[2][i] * 0.4, lerp(t2 + 0.16, this.t1 + 0.12, smooth(0.63, 1, -this.plan.rise * SCALE)), LIFT[i], t2 + 0.33, LIFT[i], end, rest]);
    // 腰が縁から十分に離れてから、着地の振りへ移る。
    return lerp(high, landingTail(this, u, i, rest), clear * smooth(this.t1 + 0.09, this.mid + 0.015, u));
  }
  /** 指が角を回るまでは足裏を守る。離れたあとは腰や肩と一緒に下ろす */
  protected override overEdge(p: Vector3, sole: number, lift: number, tip: number) {
    const e = this.plan.edge;
    if (!e || !lift) return;
    p.z = Math.max(p.z, sole + tip + 0.012 * lift - 8 * Math.max(0, -p.y - e - 0.014) ** 2);
  }
  protected override foreTimes(s: number) {
    return [this.t0 - (s ? 0.075 : 0.047), this.t2 + (s ? 0 : 0.022)] as const;
  }
  /** 胴の傾きにつられて腕が後ろを向かないよう、肩から床の方へ伸ばす */
  protected override foreAir(s: number, u: number, leave: number, _land: number, p: Vector3, q: Quaternion) {
    const extend = smooth(leave + 0.05, leave + 0.208, u);
    this.body.shoulderAt(p, s);
    p.y -= lerp(0.06, 0.139, extend);
    p.z -= lerp(0.156, 0.262, extend);
    euler(q, lerp(30, 16, extend));
  }
  protected override stride(_land: number, off: number) {
    return off - 0.012;
  }
  protected override foreStep(s: number): Stepping {
    return [this.t2 + (s ? RIGHT_STEP : LEFT_STEP), STEP_TIME];
  }
  protected override readonly hindSwing = 0.075;
  protected override hindTimes(s: number) {
    return [this.t1 - 0.004 + (s ? 0.004 : 0), this.t2 + (0.15 + 0.04 * this.low) + (s ? 0 : 0.02)] as const;
  }
  /** 手に重みが乗るまで後ろ脚を残す。腰が落ち始めてから膝を胸の下へ運ぶ */
  protected override hindAir(s: number, u: number, land: number, p: Vector3, q: Quaternion) {
    const swing = smooth(this.t2 - 0.035, land - 0.01, u);
    this.body.hipAt(p, s, 0.02);
    p.y += lerp(0.078, -0.04, swing);
    p.z -= lerp(0.152, 0.2, swing);
    euler(q, lerp(30, 6, swing));
  }
  protected override get gap() {
    return 0.245;
  }
  protected override heel(u: number, land: number, rest: number) {
    const { t0, t1 } = this;
    return track(u, [0, rest, t0, -24, t1, 22, t1 + 0.11, -4, land, -12, land + 0.08, -21, this.end, rest]);
  }
  protected override hindStep(s: number, land: number): Stepping {
    return hindAfter(s, land, 0, 0.17);
  }
}

// ================================================================ 溜めた脚で蹴る
/** 踏み切りでの股関節からつま先までの長さ（膝 150 度以上） */
const LEG = 0.352,
  /** 踏み切りで背が反る角度 [前へ, 真上へ]。真上へ跳ぶときは、胸だけが立ち、腰は後ろ脚の上に残る（股を伸ばしすぎない） */ ARCH = [-26, -44];
/** 角度 e（度）へ跳び出すときの、脚の傾き（度）。脚は力の向きへ伸びる */
const leaning = (e: number) => (90 - e) * 0.45;
abstract class Sprung extends Flight {
  protected readonly spring: Spring;
  /** 踏み切りの傾き・反り・後足の位置（腰から見て）・立ち上がりの指数・立ち具合 0-1・脚の傾き */
  protected off = 0;
  protected arch = 0;
  protected readonly trail = new Vector3();
  protected power = 2;
  protected steep = 0;
  protected lean = 0;
  /** 縁のすぐ前から跳ぶ度合い 0-1。体をいっそう立てて昇る */ protected near = 0;
  /** 踏み切りの前向きの速さと、着地が「降りる」形になる度合い */
  protected va = 0;
  protected low = 0;
  /** 重心の頂点の高さと、そこから着くまでの秒数（着くまで昇り続けるなら負） */
  protected apex = 0;
  protected fall = 0;
  /** 着いてから、勢いで進んで止まるまでの距離（向きつき） */ protected glide = 0;
  /** 前足を上へ伸ばす度合い 0-1。低い台へ溜めずに跳ぶときは、胸の下にたたんでおき、胸が台の上へ出てから前へ下ろす */ private raise = 1;
  /** 蹴り始めの腰の高さ */ private seat = 0;
  constructor(body: Body, plan: JumpPlan) {
    super(body, plan);
    this.spring = plan.spring!;
    if (plan.dip) {
      // 沈んだ勢いのまま蹴る。沈んでいる間は u が負
      this.pre = plan.dip.time;
      this.carry = plan.dip.pace * CARRY;
    }
    this.u = -this.pre;
  }

  // ---------------- 速さと時刻
  protected aim() {
    const { spring: s, plan: p, lo, tk, ld } = this,
      toe = (s.feet[0].y + s.feet[1].y) / 2,
      // 低い台へ溜めずに跳ぶときは、近くから真上に近く昇っても、体を立てすぎない。頭より高い縁がすぐ前にあるときだけ起こす
      upright = this.pre ? lerp(50, 90, Math.max(smooth(0.8, 1.9, p.rise), 0.3 * smooth(0.75, 1.05, p.rise) * (1 - smooth(0.6, 0.95, s.wall)))) : 90;
    this.raise = this.pre ? smooth(1.2, 1.9, p.rise) : 1;
    lo.copy(s.com);
    ld.set(0, 0, p.rise + this.landing);
    this.target();
    let e = 75;
    for (let i = 0; i < 9; i++) {
      e = Math.min(e, upright);
      this.extend(e, toe);
      e = this.solve();
    }
    const T = this.vz / GRAVITY + this.fall,
      rise = Math.max(0.06, tk.z - lo.z);
    // 沈んだ勢いのまま蹴るときは、初めから力が掛かっている
    this.t1 = clamp(((this.pre ? 2.3 : 3.2) * rise) / this.vz, 0.11, 0.2);
    this.power = Math.max(1.2, (this.vz * this.t1) / rise);
    this.steep = smooth(48, 72, Math.min(e, upright));
    this.t2 = this.t1 + T;
    this.vl = -GRAVITY * this.fall;
    this.low = clamp(-p.rise / 0.7);
    this.refine(T, upright);
    this.close();
  }
  /** 進む距離と終わりの時刻をそろえる */
  protected close(rest = 1) {
    const { plan: p, tk, ld } = this;
    p.dist = tk.y - ld.y;
    this.far = this.spring.travel - p.dist;
    this.end = this.t2 + rest;
  }
  /** 着く所の初めの見当と、頂点の高さ、落ちる秒数 */
  protected target() {
    this.halt();
    this.apex = Math.max(this.spring.apex, this.ld.z + 0.01);
    this.fall = Math.sqrt((2 * (this.apex - this.ld.z)) / GRAVITY);
  }
  /** 着く速さに応じて、止まるまでの分だけ手前に着く。速さと互いに決まるので、少しずつ寄せる */
  protected halt() {
    const want = clamp(this.vy * (0.1 + 0.09 / (Math.abs(this.vy) + 0.25)), -0.5, 0.5);
    this.glide += (want - this.glide) * 0.4;
    this.ld.y = this.body.trunk.mid.y - this.spring.travel - this.glide;
  }
  /** 角度 e（度）へ跳び出すときの、脚と胴が伸びきった形。脚は力の向きへ、胴は速さの向きへ伸びきる */
  private extend(e: number, toe: number) {
    const { body, tk, trail } = this,
      T = body.trunk,
      k = smooth(48, 72, e),
      lean = leaning(e);
    this.off = -clamp(e - lerp(22, 20, k), 24, 54);
    this.arch = lerp(ARCH[0], ARCH[1], k);
    T.set(this.off, this.arch, _o.set(0, 0, 0));
    const at = _p.copy(body.hip).setX(0).applyQuaternion(T.qp),
      leg = lerp(LEG - 0.024, LEG, k);
    trail.set(0, leg * Math.sin(lean * RAD), -leg * Math.cos(lean * RAD));
    tk.set(0, toe - trail.y, body.hind.z - trail.z).sub(at).sub(T.pel);
    trail.applyQuaternion(_q.copy(T.qp).conjugate());
    this.lean = lean;
  }
  /** いまの伸びきった形から、届くための速さを決める。戻り値は跳び出す角度（度） */
  protected solve() {
    this.vz = Math.sqrt(2 * GRAVITY * Math.max(0.03, this.apex - this.tk.z));
    this.vy = (this.goal() - this.tk.y) / (this.vz / GRAVITY + this.fall);
    return Math.atan2(this.vz, -this.vy) / RAD;
  }
  /** 重心が前後に目指す所 */
  protected goal() {
    return this.ld.y;
  }
  /** 速さが決まった後の直し。T は宙にいる秒数 */
  protected refine(_T: number, _upright: number) {
    this.va = this.vy;
  }
  protected override depth() {
    return this.low;
  }
  override get kicking() {
    return this.u < this.t1;
  }
  override get adjustable() {
    return super.adjustable && !this.spring.wall;
  }

  // ---------------- 重心
  protected crouch(u: number) {
    const { lo, pre, com } = this,
      dip = this.plan.dip!;
    com.set(0, herm(this.body.trunk.mid.y + dip.lead, -dip.pace, lo.y, -this.carry, pre, u + pre), lerp(this.stand, lo.z, this.sunk(u)));
  }
  protected push(u: number) {
    const { lo, tk, t1 } = this;
    this.com.set(lo.x * (1 - smooth(0, t1, u)), herm(lo.y, -this.carry, tk.y, this.va, t1, u), lo.z + (tk.z - lo.z) * Math.pow(u / t1, this.power));
  }
  protected settle(u: number) {
    const { ld, vy, glide } = this,
      a = u - this.t2;
    this.com.set(0, herm(ld.y, vy, ld.y + glide, 0, (2.2 * glide) / vy, a), this.absorb(a));
  }

  // ---------------- 胴と頭
  /** 溜めずに跳ぶときの、しゃがみの進み具合 */
  protected sunk(u: number) {
    return this.pre ? smooth(-this.pre, this.low0 - this.pre, u) : 1;
  }
  /** 溜めた脚が伸びている間か */
  protected extending(u: number) {
    return u >= 0 && u < this.t1;
  }
  protected override attitude(u: number) {
    super.attitude(u);
    const { now, spring: s } = this,
      sunk = this.sunk(u);
    if (sunk < 1) {
      now.phi = lerp(1, s.phi, sunk);
      now.kap = s.kap * sunk;
      now.nose = lerp(3, s.nose, sunk);
    } else if (this.extending(u)) {
      now.phi = this.uncoil(s.phi, this.off, lerp(0.7, 1, this.steep));
      now.kap = this.uncoil(s.kap, this.arch, lerp(2.8, 1, this.steep));
    }
  }
  /** 蹴る間に、溜めの値 a から踏み切りの値 b へ。pace が大きいほど遅れて変わる（前へ跳ぶときは、胸を先に起こし、腰は脚が伸びてから開く） */
  private uncoil(a: number, b: number, pace: number) {
    return lerp(a, b, smooth(0, 1, Math.pow(this.u / this.t1, pace)));
  }
  /** 蹴り始めは、腰を軸に胸から起きる（腰が沈むと、膝が折れきる） */
  protected override brace(u: number, h: number) {
    if (!this.extending(u)) return;
    const { body, spring: s } = this,
      T = body.trunk;
    if (u <= h * 1.5) this.seat = T.pel.z;
    const d = this.seat - T.pel.z,
      // かかとの真上を通るときも、膝が折れきらない高さを保つ
      a = this.roll(u) * RAD,
      { y: fy, z: fz } = body.ankle,
      j = _p.copy(body.hip).setX(0).applyQuaternion(T.qp).add(T.pel),
      dy = j.y - (s.feet[0].y + s.feet[1].y) / 2 - (fy * Math.cos(a) - fz * Math.sin(a)),
      dz = j.z - (s.feet[0].z + s.feet[1].z) / 2 - (fy * Math.sin(a) + fz * Math.cos(a)),
      lift = Math.max((d + Math.hypot(d, 0.008) - 0.008) / 2, Math.sqrt(Math.max(0, 0.047 ** 2 - dy * dy)) - dz);
    T.pel.z += lift;
    T.che.z += lift;
  }
  /** 蹴る間の、かかとの上がり方。床に寝かせたまま押し、終わりに一気に起こす */
  private roll(u: number) {
    const { t1 } = this,
      m = this.spring.mp;
    return track(u, [0, m, t1 * 0.5, m * 0.92, t1, 27 + this.lean * 0.6]);
  }
  /** climb では、壁の正面へ向く */
  protected override turning(u: number) {
    const { yaw } = this.spring;
    return this.plan.dip ? super.turning(u) : lerp(yaw[0], yaw[1], smooth(0, this.t1 + 0.55 * this.air, u));
  }
  /** 反った背が戻る時刻 */
  protected get rest() {
    return this.t1 + Math.min(0.24, this.air * 0.6);
  }
  /** 着いて立つまでの表を、宙の表 a に続ける */
  protected landed(a: Poses): Poses {
    const { t2, end, up, down, hard } = this;
    return { phi: [...a.phi, ...phiLand(t2, end, up, down)], kap: [...a.kap, ...kapLand(t2, end, hard)], nose: [...a.nose, ...noseLand(t2, end, down)] };
  }

  // ---------------- 足
  /** 着く勢い 0-1。速いほど、踏み替えを急ぐ */
  private get fast() {
    return smooth(1.6, 3.6, -this.vy);
  }
  protected override readonly grounded: readonly [number, number] = [0, 0.03];
  protected override readonly foreSwing = 0.08;
  protected override get high() {
    return this.steep * this.raise;
  }
  protected foreTimes(s: number): readonly [number, number] {
    return [this.t1 * 0.22 + (s ? 0 : 0.014), this.t2 + (s ? 0 : 0.014)];
  }
  /** 後ろへ下がりながらなら、体の下へ着く */
  private get ahead() {
    return clamp(0.03 - 0.028 * this.vy, -0.04, 0.13);
  }
  protected override stride(_land: number, off: number) {
    return off - this.ahead;
  }
  /** 伸ばした前足 p を、縁に掛ける点 at へ向ける。縁より少し手前の上へ伸ばし、上から掛ける */
  protected hook(p: Vector3, s: number, u: number, land: number, at: Vector3) {
    const { spring: sp, body } = this,
      che = body.trunk.che.z,
      over = 1 - smooth(land - 0.1, land, u);
    at.y += 0.08 * over;
    at.z += 0.08 * over;
    // 胸が縁より下にある間は、前腕が壁に触れないよう、壁の手前を上へ伸ばす
    const under = 1 - smooth(sp.top - 0.22, sp.top + 0.02, che);
    at.y = Math.max(at.y, lerp(at.y, 0.14 - sp.wall, under));
    body.stretch(_o, s, at);
    p.lerp(_o, Math.max(this.raise, smooth(sp.top + 0.02, sp.top + 0.24, che)));
  }
  /** 縁に掛ける点 */
  protected edgeAt(out: Vector3, s: number) {
    const { body, ld } = this;
    return out.set(body.fore.x * SIGN[s], ld.y - body.trunk.mid.y + body.fore.y - this.ahead, this.plan.rise + body.fore.z);
  }
  /** 縁や壁から足先を離しておく距離と、縁より上へ出た分だけ奥へ入ってよいか */
  protected readonly margin: number = 0;
  protected readonly overTop: boolean = true;
  /** 縁や壁の中へ入らないよう、足先を手前に出す */
  protected guard(p: Vector3, sole: number) {
    const s = this.spring;
    if (s.wall > 0) p.y = Math.max(p.y, this.margin - s.wall + p.x * s.skew - (this.overTop ? 9 * smooth(s.top + sole - 0.009, s.top + sole - 0.001, p.z) : 0));
  }
  protected override wristOut(leave: number) {
    return [0, this.spring.hp, leave + 0.05, 28, leave + 0.16, 6];
  }
  protected override wrist(s: number, u: number, leave: number, land: number) {
    const sunk = this.sunk(u);
    return sunk < 1 ? lerp(-3, this.spring.hp, sunk) : super.wrist(s, u, leave, land);
  }
  protected override foreEnd(p: Vector3, q: Quaternion, _s: number, _u: number, _land: number, _c: Ctl) {
    this.guard(p, this.body.fore.z + this.toes(q));
  }
  protected override foreStep(s: number, land: number): Stepping {
    return foreAfter(s, land, this.hard, this.fast);
  }
  protected override readonly hindSwing: number = 0.035;
  protected hindTimes(s: number): readonly [number, number] {
    return [this.t1 - 0.004 + (s ? 0.004 : 0), this.t2 + 0.115 + (s ? 0 : 0.02)];
  }
  protected override folding(u: number) {
    return smooth(this.t1 + 0.06, this.t1 + clamp(this.air * 0.62, 0.2, 0.36), u);
  }
  /** 踏み切りで伸びきった脚は、離れるとすぐに力が抜けて、股から少し前へ戻る */
  protected override trailing(s: number, u: number, p: Vector3) {
    const r = lerp(10, 21, this.steep) * RAD * smooth(this.t1 - 0.01, this.t1 + 0.05, u),
      { y, z } = this.trail;
    this.body.fromHip(p, s, 0.018, y * Math.cos(r) + z * Math.sin(r), z * Math.cos(r) - y * Math.sin(r));
    return 0.56 * this.arch - this.off;
  }
  protected override tuckAt(s: number, p: Vector3) {
    this.body.fromHip(p, s, 0.012 + 0.012 * this.steep, lerp(-0.1, 0.03, this.steep * this.near), -0.212 + 0.02 * this.up);
  }
  protected override get gap() {
    return 0.236 + (this.glide + 0.22) * (this.glide > -0.22 ? 1 : 0.5);
  }
  protected override get hindClear(): number | null {
    return this.steep > 0.5 ? this.t2 - 0.12 : super.hindClear;
  }
  protected override hindGuard(p: Vector3, tip: number) {
    this.guard(p, this.body.hind.z + tip);
  }
  protected override hindStep(s: number, land: number): Stepping {
    return hindAfter(s, land, this.fast, 0.22);
  }
  protected override heel(u: number, land: number, rest: number) {
    const sunk = this.sunk(u);
    if (sunk < 1) return lerp(rest, this.spring.mp, sunk);
    return this.extending(u) ? this.roll(u) : super.heel(u, land, rest);
  }
  protected override ankleOut() {
    const { t1, lean } = this;
    return [t1, 27 + lean * 0.6, t1 + 0.04, 35 + lean * 0.6];
  }
  protected override splay(u: number) {
    return (this.plan.dip?.knee ?? 18) * this.sunk(u) * (1 - smooth(0, this.t1, u));
  }
  protected override attention(u: number) {
    return this.sunk(u);
  }
  /** 根元は体の下に置く */
  protected override root(u: number) {
    return u < this.t2 ? this.under(0.018) : super.root(u);
  }
  protected under(gap: number) {
    return Math.max(Math.min(0, this.plan.rise), this.com.z - this.body.trunk.mid.z + gap);
  }
}

// ---------------------------------------------------------------- 前や低い台へ
class Hopping extends Sprung {
  /** 台へ乗るか。そうでなければ、前の床へ */ private readonly onto = this.spring.kind === 'leap';
  protected override readonly margin = this.onto ? 0.055 : 0;
  protected override solve() {
    const e = super.solve();
    this.halt();
    return e;
  }
  protected override refine(T: number, upright: number) {
    this.vy = (this.ld.y - this.tk.y) / T;
    if (this.onto) this.near = (1 - smooth(0.74, 1, this.spring.wall)) * smooth(60, 85, upright);
    super.refine(T, upright);
  }
  protected override absorb(a: number) {
    return super.absorb(a, this.onto ? 0.055 : 0.03);
  }
  /** 高い所へ跳ぶほど、縁の近くまで体を立てたまま昇る */
  protected shape(): Poses {
    const { t1, t2, off, arch, steep: k, spring: s } = this,
      half = lerp((t1 + t2) / 2, Math.max(t1 + 0.12, t2 - 0.3), k);
    return this.landed({
      phi: [0, s.phi, t1, off, half, lerp(-7, lerp(off - 6, -78, this.near), k)],
      kap: [0, s.kap, t1, arch, t1 + 0.06, arch, half, lerp(24, 2, k), ...(k > 0.5 ? [t2 - 0.1, 30] : [])],
      nose: [0, s.nose, t1, lerp(-14, -48, k), half, lerp(4, -34, k)],
    });
  }
  protected override grasp(s: number, u: number, land: number, p: Vector3) {
    if (this.onto) this.hook(p, s, u, land, this.edgeAt(_p, s));
  }
}

// ---------------------------------------------------------------- 台へ乗り込む
/** 最初の前足の接地からの秒数。縁で支えている間に後足を引き込む。 */
const HAUL = 0.2, FORE_STEP = 0.115, LEAD = 0.125, FOLLOW = LEAD + FORE_STEP + 0.02;
/** 縁から肉球までの奥行き（実寸で前足は約8cm、後足は約4cm） */
const FRONT_INSET = 0.135, BACK_INSET = 0.066;
/** 前足で縁を押さえ、それを軸に乗り込む */
class Mounting extends Sprung {
  protected override readonly margin = 0.055;
  protected override readonly grounded = [0, 0] as const;
  /** 高く近いほど、腰を低く残したまま縁に手が届く 0-1 */ private steepness = 0;
  protected override target() {
    const { wall } = this.spring,
      { rise } = this.plan,
      k = this.steepness = smooth(0.4, 1.2, rise) * (1 - 0.65 * smooth(1.2, 2.4, wall)),
      // 遠くから低い台へは既に下降中なので、肩で受けて沈む分の高さを残す。
      clearance = 0.165 + 0.14 * smooth(1.2, 2.4, wall);
    this.ld.set(0, lerp(0.18, 0.285, k) - wall, rise + lerp(clearance, 0.025, k));
  }
  /** 縁に手が着くときの上昇速度から逆算する。遠い台では水平速度に上限を設ける。 */
  protected override solve() {
    const { ld, tk } = this,
      g = GRAVITY,
      speed = lerp(0.95, 2.8, this.steepness),
      dz = ld.z - tk.z,
      air = Math.max(0.095, (tk.y - ld.y) / 3.75, (Math.sqrt(Math.max(0, speed * speed + 2 * g * dz)) - speed) / g);
    this.vz = dz / air + g * air / 2;
    this.vy = (ld.y - tk.y) / air;
    this.fall = air - this.vz / g;
    return Math.atan2(this.vz, -this.vy) / RAD;
  }
  protected override refine(T: number, upright: number) {
    this.vy = (this.ld.y - this.tk.y) / T;
    super.refine(T, upright);
  }
  override get canWalk() {
    return this.u > this.t2 + 0.55;
  }
  /** 前足で受けた勢いで肩を縁の上へ送り、腰を持ち上げる。後足を踏んだら台の奥へ進む。 */
  protected override settle(u: number) {
    const { com, ld, vl, vy, spring: rim } = this,
      a = u - this.t2,
      m = this.body.trunk.mid,
      y = 0.015 - rim.wall,
      z = rim.top + 0.24,
      end = m.y - rim.travel;
    if (a < HAUL) {
      const brake = 0.035,
        drift = (vy + 0.8) * brake;
      com.set(0, herm(ld.y, -0.8, y - drift, -0.8, HAUL, a) + drift * (1 - Math.exp(-a / brake)), herm(ld.z, vl, z, 0.24, HAUL, a));
    } else {
      com.set(0, herm(y, -0.8, end, 0, 0.45, a - HAUL), herm(z, 0.24, rim.top + m.z - 0.016, 0, 0.45, a - HAUL));
    }
  }
  protected shape(): Poses {
    const { t1, t2, off, arch, steep: k, spring: s } = this,
      angle = lerp(-25, -49, this.steepness),
      vertical = (1 - smooth(0.65, 1.05, s.wall)) * this.steepness;
    return {
      phi: [0, s.phi, t1, off, t2 - 0.075, lerp((off + angle) / 2, -62, vertical), t2, angle, t2 + HAUL, -9, t2 + 0.4, 3, t2 + 0.68, 1],
      kap: [0, s.kap, t1, arch, t2, 12, t2 + 0.15, 36, t2 + 0.38, 18, t2 + 0.68, 0],
      nose: [0, s.nose, t1, lerp(-15, -36, k), t2, -5, t2 + HAUL, 9, t2 + 0.5, 3],
    };
  }
  protected override tail(u: number, i: number, rest: number) {
    const { t1, t2, end } = this;
    return track(u, [-this.pre, rest, t1, TAILS[1][i], t2, -42 + 3 * i, t2 + 0.34, TAILS[2][i], end, rest]);
  }
  protected override root() {
    return this.under(0.016);
  }
  /** 縁に対する足の置き場所。斜めからでも手前の縁から同じだけ奥を踏む。 */
  private onTop(p: Vector3, depth: number) {
    const { skew, wall } = this.spring;
    p.y = p.x * skew - wall - depth;
    return p;
  }
  protected override arrive(u: number, land: number, fore: boolean) {
    return smooth(land - (fore ? 0.04 : 0.11), land, u);
  }

  /** 手首をあごの下にたたみ、縁の直前で指を伸ばす。手のひらは上から伏せる */
  protected override foreAir(s: number, u: number, _leave: number, land: number, p: Vector3, q: Quaternion) {
    const { body, plan } = this,
      reach = smooth(1.12, 1.6, plan.rise),
      approach = smooth(land - 0.082 - 0.045 * reach, land - 0.025 - 0.033 * reach, u),
      arc = 1 - smooth(land - 0.06, land, u),
      off = s ? -0.012 : 0.012;
    body.fromShoulder(p, s, -0.006, lerp(-0.055, -0.085, reach), -0.17);
    this.onTop(_p.set((body.fore.x - 0.008) * SIGN[s], 0, plan.rise + body.fore.z + 0.07 * arc), FRONT_INSET - off - 0.08 * arc);
    p.lerp(body.stretch(_o, s, _p), approach);
    euler(q, 42).premultiply(body.trunk.qc).slerp(euler(_r, -12), approach);
  }
  protected override readonly foreClear = false;
  protected override foreSpot(p: Vector3, _s: number, _u: number, _land: number, off: number) {
    this.onTop(p, FRONT_INSET - off);
  }
  protected override wrist(s: number, u: number, leave: number, land: number) {
    if (this.sunk(u) < 1) return super.wrist(s, u, leave, land);
    return track(u, [0, this.spring.hp, leave + 0.05, 30, land - 0.04, -12, land, -32, land + 0.12, -40, land + 0.3, -10, this.end, -3]);
  }
  protected override foreEnd(p: Vector3, q: Quaternion, s: number, u: number, land: number, c: Ctl) {
    super.foreEnd(p, q, s, u, land, c);
    const { skew, wall } = this.spring;
    if (u < land) {
      const top = this.plan.rise + this.body.fore.z,
        around = smooth(top, top + 0.035, p.z) + smooth(land - 0.055, land - 0.025, u);
      p.y = Math.max(p.y, p.x * skew - wall + 0.065 - 0.33 * around);
    }
    this.stepIn(p, q, s);
  }
  /** 前足は左右交互に運ぶ。立つ所が奥なら、肩が追いつく所で一度踏み、もう一歩出す。 */
  private stepIn(p: Vector3, q: Quaternion, s: number) {
    const t = this.u - this.t2 - (s ? FOLLOW : LEAD);
    if (t <= 0) return;
    const { spring: rim, body } = this,
      i = KS.fp[s],
      rest = body.std[i + 1] - rim.travel,
      first = Math.max(rest, -rim.wall - (s ? 0.72 : 0.43)),
      stride = clamp(t / FORE_STEP),
      next = clamp((t - 0.28) / 0.14),
      up = Math.sin(Math.PI * stride) ** 2,
      lift = Math.sin(Math.PI * next) ** 2 * smooth(0, 0.1, first - rest);
    p.x = lerp(p.x, body.std[i], smooth(0, 1, stride));
    p.y = lerp(p.y, lerp(first, rest, smooth(0, 1, next)), smooth(0, 1, stride));
    p.z += 0.055 * up + 0.03 * lift;
    euler(q, 32 * up + 20 * lift);
  }
  protected override foreStep(): Stepping {
    return null;
  }

  protected override hindTimes(s: number) {
    return [this.t1 - 0.004 + (s ? 0.004 : 0), this.t2 + HAUL + (s ? 0 : 0.02)] as const;
  }
  protected override folding(u: number) {
    return smooth(this.t1 + 0.025, this.t2 + 0.12, u);
  }
  protected override tuckAt(s: number, p: Vector3) {
    this.body.hipAt(p, s, 0.052);
    p.y -= 0.045;
    p.z -= 0.17;
  }
  protected override tuckTurn(q: Quaternion) {
    euler(q, -15);
  }
  protected override hindSpot(p: Vector3, off: number) {
    this.onTop(p, BACK_INSET - off);
  }
  protected override get hindClear() {
    return null;
  }
  protected override setDown(p: Vector3, _spot: Vector3, tip: number, u: number, land: number) {
    p.z += (tip + 0.05) * bump(u, land - 0.055, 0.055);
  }
  protected override hindEnd(_p: Vector3, _q: Quaternion, s: number, u: number, land: number, c: Ctl) {
    const tuck = bump(u, land - 0.065, 0.12);
    c[KS.knee[s]] += 26 * tuck;
    c[KS.mp[s]] -= 32 * tuck;
  }
  protected override hindStep(s: number): Stepping {
    return [this.t2 + (s ? 0.31 : 0.395), 0.22];
  }
}

// ---------------------------------------------------------------- よじ登る
/** 掴む瞬間に残っている上向きの速さ */
const CATCH = 0.9,
  /** 縁を掴むときに受け止められる、壁へ向かう速さ。これより速くなる遠さからは、高めに上がって、落ちながら掛ける */ SLAM = 2.5;
class Climbing extends Sprung {
  override readonly climbs = true;
  protected override readonly margin = 0.05;
  protected override readonly grounded = [0, 9] as const;
  protected override target() {
    this.ld.copy(this.spring.grip!);
    this.apex = this.ld.z + CATCH ** 2 / (2 * GRAVITY);
    this.fall = -CATCH / GRAVITY;
  }
  protected override solve() {
    const g = GRAVITY;
    super.solve();
    this.fall = clamp((this.tk.y - this.ld.y) / SLAM - this.vz / g, -CATCH / g, 0.18);
    this.apex = this.ld.z + (g * this.fall * this.fall) / 2;
    return this.angle();
  }
  /** 跳び出す角度（度） */
  protected angle() {
    return Math.atan2(this.vz, -this.vy) / RAD;
  }
  protected override close() {
    super.close(0);
  }
  override get adjustable() {
    return false;
  }
  protected override settle(u: number) {
    this.fly(u);
  }
  protected shape(): Poses {
    const { t1, t2, off, arch, steep: k, rest, spring: s } = this;
    return { phi: [0, s.phi, t1, off, rest, off - 9 * k, t2, -80], kap: [0, s.kap, t1, arch, t1 + 0.06, arch, rest, -6, t2, 5], nose: [0, s.nose, t1, -52, t2, -44] };
  }
  protected override root() {
    return this.under(0.018);
  }

  protected override foreTimes(s: number) {
    return [this.t1 * 0.22 + (s ? 0 : 0.014), this.t2 + (s ? 0 : -0.025)] as const;
  }
  protected override grasp(s: number, u: number, land: number, p: Vector3) {
    this.hook(p, s, u, land, _p.copy(this.spring.hold![s]));
  }
  protected override readonly foreClear = false;
  protected override foreSpot(p: Vector3, s: number, u: number, land: number) {
    p.copy(this.spring.hold![s]);
    p.z += 0.021 * (1 - smooth(land - 0.01, land + 0.02, u));
  }
  protected override foreTurn(s: number, turn: number) {
    return turn - 4 * SIGN[s];
  }
  protected override wrist(s: number, u: number, leave: number, land: number) {
    if (this.sunk(u) < 1) return super.wrist(s, u, leave, land);
    return track(u, [...this.wristOut(leave), land - 0.02, -58, land, -58, land + 0.1, -26 - 10 * this.hard, land + 0.4, -8, this.end, -3]);
  }
  protected override claw(u: number, land: number) {
    return smooth(land - 0.12, land - 0.02, u);
  }
  protected override foreStep(): Stepping {
    return null;
  }

  /** 後足は着かない */
  protected override hindTimes(s: number) {
    return [this.t1 - 0.004 + (s ? 0.004 : 0), this.t2 + 9 + (s ? 0 : 0.02)] as const;
  }
  protected override tuckAt(s: number, p: Vector3) {
    this.body.fromHip(p, s, 0.022, s ? 0.075 : 0.045, -0.2);
  }
  protected override setDown() {}
  protected override hindStep(): Stepping {
    return null;
  }
}

// ---------------------------------------------------------------- 壁を蹴ってよじ登る
/** 踏み切りから縁を掴むまでを 1 とした、壁に寄る時刻・蹴り始めと終わり */
const BRAKE_START = 0.12, BRACE = 0.345, PRESS = 0.365, RELEASE = 0.535;
/** 蹴って増える、上向きの速さ */
const BOOST = 1.05;
/** 体を寝かせすぎない、いちばん低い跳び出しの角度（度） */
const LOWEST = 56;
class Kicking extends Climbing {
  protected override readonly hindSwing = 0.022;
  protected override angle() {
    return Math.max(LOWEST, Math.atan2(this.vz, -this.vy * 2 / (BRAKE_START + BRACE)) / RAD);
  }
  /** 前足を壁に当てて止まり、後足で押す。蹴る分だけ初速を引き、掴む高さは変えない。 */
  protected override refine(T: number) {
    this.va = this.vy * 2 / (BRAKE_START + BRACE);
    this.vy = 0;
    this.vz -= BOOST * (1 - (PRESS + RELEASE) / 2);
    this.vl = this.vz - GRAVITY * T + BOOST;
    this.power = Math.max(1.2, (this.vz * this.t1) / (this.tk.z - this.lo.z));
  }
  /** 壁を押す間だけ上向きに加速する。押し終わった後は再び重力だけで昇る。 */
  protected override fly(u: number) {
    const { tk, ld, va, vz } = this,
      flight = this.air,
      a = u - this.t1,
      span = (RELEASE - PRESS) * flight,
      elapsed = Math.max(0, a - PRESS * flight),
      impulse = BOOST * (elapsed < span ? elapsed ** 2 / (2 * span) : elapsed - span / 2),
      brake = BRAKE_START * flight,
      y = a < brake ? tk.y + va * a : herm(tk.y + va * brake, va, ld.y, 0, BRACE * flight - brake, a - brake);
    this.com.set(0, y, tk.z + vz * a - (GRAVITY * a * a) / 2 + impulse);
  }
  protected override shape(): Poses {
    const { t1, t2, off, arch, spring: s } = this,
      brace = lerp(t1, t2, BRACE),
      kick = lerp(t1, t2, 0.72);
    return {
      phi: [0, s.phi, t1, off, brace, -85, kick, -88, t2, -80],
      kap: [0, s.kap, t1, arch, brace, 16, kick, -9, t2, 5],
      nose: [0, s.nose, t1, -61, lerp(t1, t2, 0.21), -80, brace, -83, kick, -74, t2, -44],
    };
  }
  /** 胸に続く首の付け根から、頸椎の長さに沿って後頭部を持ち上げる。縁が近づいたら顎を引く。 */
  protected override gaze(u: number, hv: Vector3) {
    const { t1, t2, body } = this,
      look = smooth(t1 * 0.35, t1 + 0.055, u) * (1 - smooth(t2 - 0.13, t2, u)),
      angle = (-this.now.nose - 4) * RAD,
      base = _p.copy(body.nape).applyQuaternion(body.trunk.qc);
    base.y -= body.neck * Math.cos(angle);
    base.z += body.neck * Math.sin(angle);
    hv.lerp(base, look);
  }
  protected override tail(u: number, i: number, rest: number) {
    const { t1, t2, mid } = this;
    return track(u, [0, rest, t1, TAILS[1][i], mid, -68 + i * 2, t2, -50 + i * 2]);
  }
  /** 踏み切ってから掴むまでの進み */
  private phase(u: number) {
    return (u - this.t1) / this.air;
  }
  protected override foreEnd(p: Vector3, q: Quaternion, s: number, u: number, land: number, c: Ctl) {
    this.sweep(p, q, s, c, this.phase(u));
    super.foreEnd(p, q, s, u, land, c);
  }
  /** 胸が上がっても手は壁に残す。下へ掻き、後ろ足の間から胸元へ引き込んで縁へ伸ばす。 */
  private sweep(p: Vector3, q: Quaternion, s: number, c: Ctl, phase: number) {
    const { spring: wall, body, ld } = this,
      contact = 0.155 + 0.018 * s,
      t = phase - contact,
      press = smooth(-0.155, 0, t) * (1 - smooth(0.132, 0.51, t));
    if (!press) return;
    // 着いた瞬間の高さを、後足の蹴りが入る前の放物線から求める。
    const a = contact * this.air,
      at = this.tk.z + a * (this.vz - GRAVITY * a / 2) + 0.42,
      pull = smooth(0, 0.14, t),
      release = smooth(0.11, 0.29, t),
      yaw = wall.yaw[1],
      arc = bump(t, 0.36, 0.15),
      distance = (ld.y + wall.wall) * Math.cos(yaw * RAD),
      z = lerp(body.trunk.che.z + 0.26, at, smooth(-0.035, 0.035, t)) - 0.065 * pull,
      width = lerp(0.082, 0.062, pull),
      goal = _p.set(SIGN[s] * width, 0.05 - distance, z).applyQuaternion(rotZ(_r, yaw));
    goal.y += ld.y;
    p.lerp(body.stretch(_o, s, goal), press);
    // 手首が肩を通り過ぎるとき、胸の前に肘を曲げる余地を残す。
    p.add(_p.set(SIGN[s] * 0.022, -0.022, 0).applyQuaternion(_r).multiplyScalar(arc));
    q.slerp(euler(_r, -90 + 14 * release, yaw), press);
    c[KS.hp[s]] = lerp(c[KS.hp[s]], 8 * arc, press);
    c[KS.fclaw[s]] = Math.max(c[KS.fclaw[s]], press * (1 - release));
    c[KS.elb[s]] += 8 * press;
  }
  /** 膝を腹の方へ引き、足裏を壁に向けて下へ蹴り切る。左右をわずかにずらす。 */
  protected override hindEnd(p: Vector3, q: Quaternion, s: number, u: number, _land: number, c: Ctl) {
    const wall = this.spring,
      t = this.phase(u) - (s ? 0.025 : 0),
      tuck = smooth(BRAKE_START, BRACE, t) * (1 - smooth(0.71, 0.95, t)),
      push = smooth(PRESS - 0.04, RELEASE + 0.04, t),
      leave = smooth(RELEASE - 0.04, RELEASE + 0.15, t);
    if (!tuck) return;
    const yaw = wall.yaw[1],
      { pel } = this.body.trunk,
      distance = (pel.y + wall.wall - pel.x * wall.skew - 0.035) * Math.cos(yaw * RAD),
      // 膝を開き、引き下げた手の外側に足を着いてから押し下げる。
      width = lerp(0.14, 0.102, push),
      at = _p.set(SIGN[s] * width, lerp(-distance, 0.015, leave), lerp(0.083, -0.261, push)).applyQuaternion(rotZ(_r, yaw)).add(pel);
    p.lerp(at, tuck);
    q.slerp(euler(_r, lerp(-90, 6, leave), yaw), tuck);
    c[KS.mp[s]] = lerp(c[KS.mp[s]], lerp(0, 28, push), tuck);
    c[KS.knee[s]] += 18 * tuck;
    c[KS.hclaw[s]] = tuck * (1 - leave);
  }
}

// ---------------------------------------------------------------- 届かない壁
/** 壁で手を掻く所の、重心から壁まで */
const STAND = 0.33,
  /** 壁を押して離れるときの、速さが乗るまでの秒数 */ PUSHOFF = 0.05;
/** 壁を掻いて滑り、押して離れて同じ床へ戻る */
class Clawing extends Sprung {
  protected override readonly margin = 0.03;
  protected override readonly overTop = false;
  /** 壁に着く時刻と、離れる時刻 */
  private ta = 0;
  private tb = 0;
  protected override goal() {
    return STAND - this.spring.wall;
  }
  protected override refine() {
    const { tk, ld } = this,
      wall = this.goal(),
      top = this.t1 + this.vz / GRAVITY;
    this.low = clamp((this.apex - ld.z - 0.2) / 0.9);
    this.ta = top - 0.05;
    this.tb = top + clamp((this.fall - 0.3) * 0.5, 0.02, 0.12);
    const a = this.t2 - this.tb;
    this.va = (1.5 * (wall - tk.y)) / (this.ta - this.t1);
    for (let i = 0; i < 9; i++) {
      this.vy = (ld.y - wall) / (a - PUSHOFF * (1 - Math.exp(-a / PUSHOFF)));
      this.halt();
    }
  }
  /** 前後には、近づいて止まり、壁を押して離れる */
  protected override fly(u: number) {
    super.fly(u);
    const { ta, tb, t1, tk } = this,
      y = this.goal(),
      a = Math.max(0, u - tb);
    this.com.y = u < ta ? herm(tk.y, this.va, y, 0, ta - t1, u - t1) : y + this.vy * (a - PUSHOFF * (1 - Math.exp(-a / PUSHOFF)));
  }
  protected shape(): Poses {
    const { t1, t2, tb, off, arch, steep: k, rest, spring: s } = this;
    return this.landed({
      phi: [0, s.phi, t1, off, rest, off - 9 * k, tb, off - 9, lerp(tb, t2, 0.55), -50],
      kap: [0, s.kap, t1, arch, t1 + 0.06, arch, rest, -6, tb, 8, (tb + t2) / 2, 26],
      nose: [0, s.nose, t1, -44, tb, -30],
    });
  }
  /** 重心から決まった高さの壁に着き、体が落ちると壁を掻いて滑り、押して離れる */
  protected override press(p: Vector3, q: Quaternion, s: number, u: number, fore: boolean) {
    const { ta, tb, com } = this,
      high = fore ? 0.4 : -0.27,
      late = fore ? 0 : 0.05,
      k = smooth(ta - 0.1 + late, ta + late, u) * (1 - smooth(tb - 0.01, tb + 0.08, u));
    if (k <= 0) return;
    const drag = 0.03 * Math.sin((u - ta) * 34 + (s ? Math.PI : 0)) * (fore ? 1 : 0.4);
    p.lerp(_p.set((fore ? 0.06 : 0.075) * SIGN[s], 0.024 - this.spring.wall, com.z + high + drag), k);
    q.slerp(euler(_r, -90), k);
  }
}

// ---------------------------------------------------------------- 手を離す
class Falling extends Sprung {
  /** 壁際では爪先が壁を避ける軌道を保ったまま、肩と腰を順に返す。 */
  protected override brace(u: number) {
    const t = u / this.t2, k = twistForDrop(this.tk.z - this.ld.z),
      T = this.body.trunk;
    T.qc.multiply(rotY(_q, 19 * k * bump(t, 0.4, 0.33)));
    T.qp.multiply(rotY(_q, -25 * k * bump(t, 0.55, 0.38)));
    T.arc(this.com);
  }
  /** 壁を蹴って縁へ跳んだときの、脚の傾き。足の力が、そのときの形から抜けていく */ protected override lean = leaning(LOWEST);
  protected override readonly margin = 0.08;
  protected override readonly overTop = false;
  protected override aim() {
    const { spring: s, plan: p, lo, tk, ld } = this;
    lo.copy(s.com);
    tk.copy(lo);
    ld.set(0, 0, p.rise + this.landing);
    this.halt();
    this.apex = lo.z;
    this.fall = Math.sqrt((2 * (this.apex - ld.z)) / GRAVITY);
    for (let i = 0; i < 9; i++) {
      this.vy = (ld.y - tk.y) / this.fall;
      this.halt();
    }
    this.steep = 1;
    this.t2 = this.fall;
    this.vl = -GRAVITY * this.fall;
    this.low = clamp((this.apex - ld.z - 0.2) / 0.9);
    this.close();
  }
  protected override extending() {
    return false;
  }
  protected shape(): Poses {
    const { t2, spring: s } = this;
    return this.landed({ phi: [0, s.phi, 0.05, s.phi, t2 * 0.55, -56], kap: [0, s.kap, t2 * 0.55, 24], nose: [0, s.nose, t2 * 0.4, 6] });
  }
  /** 手は、縁から外れるまで下ろさない */
  protected override foreEnd(p: Vector3, q: Quaternion, s: number, u: number, land: number, c: Ctl) {
    p.z = Math.max(p.z, this.spring.top + 0.055 - 70 * Math.max(0, u - 0.05) ** 2);
    super.foreEnd(p, q, s, u, land, c);
  }
  /** 蹴っていないので、脚は力の抜けた形で残る */
  protected override trailing(s: number, _u: number, p: Vector3) {
    this.body.fromHip(p, s, 0.012, 0.14, -0.205);
    return 58;
  }
}
