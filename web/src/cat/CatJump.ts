/** 跳ぶ：着地点を見て沈み、後脚で蹴り、重心は放物線、前足から着いて肩で受け、後足が前足の近くへ着く。
 *  scripts/clips.py の jump() を、距離・高低差・助走の有無を受け取る形にしたもの。計算は踏み切り地点から見た座標（-Y へ跳ぶ）。 */
import { Quaternion, Vector3 } from 'three';
import { K, KS, SCALE, SIGN, type CatSolver, type Ctl } from './CatSkeleton.ts';
import { RAD, bump, clamp, euler, lerp, rotX, rotZ, smooth, track } from './CatMath.ts';

export const GRAVITY = 9.8 / 0.58;
/** 胴の傾き phi・丸まり kap から、腰と胸の置き方を作る。背骨は一様な弧になる（loco.trunk と同じ） */
export class Trunk {
  readonly pel = new Vector3();
  readonly che = new Vector3();
  readonly qp = new Quaternion();
  readonly qc = new Quaternion();
  readonly mid: Vector3;
  private r: Vector3[];
  private rt = new Quaternion();
  private one = new Quaternion();
  private t = new Quaternion();
  private v = new Vector3();
  constructor(S: CatSolver) {
    this.r = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'chest'].map((n) => S.H[S.id[n]]);
    this.mid = this.r[0].clone().add(this.r[4]).multiplyScalar(0.5);
  }
  /** 腰と胸の中点を com に置く */
  set(phi: number, kap: number, com: Vector3) {
    const { pel, che, qp, qc, rt, one, t, v, r } = this;
    euler(qp, phi - kap * 0.56);
    euler(rt, kap);
    pel.set(0, 0, 0);
    che.subVectors(r[1], r[0]).applyQuaternion(qp);
    for (let i = 0; i < 3; i++)
      che.add(
        v
          .subVectors(r[i + 2], r[i + 1])
          .applyQuaternion(t.copy(one).slerp(rt, [0.23, 0.49, 0.77][i]))
          .applyQuaternion(qp),
      );
    euler(qc, phi + kap * 0.44);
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
  /** 重心の進む距離と着地面の高低差 */ dist: number;
  rise: number;
  /** 走りながら跳ぶときの速さ。0 なら止まってから */ run: number;
  /** 尻を振って狙う秒数 */ aim: number;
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
const CARRY = 0.55;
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
const herm = (a: number, va: number, b: number, vb: number, h: number, t: number) => {
  const u = clamp(t / h),
    u2 = u * u,
    u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * a + (u3 - 2 * u2 + u) * va * h + (-2 * u3 + 3 * u2) * b + (u3 - u2) * vb * h;
};
/** 溜めた跳躍で尾が流れ始めるまでと、降りるときの蹴る長さ */
const CROUCH = 0.3,
  PUSH = 0.135;
/** 走りながらの蹴る長さ */
const KICK = 0.05;
/** 走りながらの着地：左前足が右前足に遅れる秒数、前足が体を追い越されるまでに進む距離（疾走の歩容と同じ） */
const LAG = 0.028,
  STANCE = 0.38;
/** 溜めた跳躍: 踏み切りでの股関節からつま先までの長さ（膝 150 度以上）、掴む瞬間に残っている上向きの速さ、壁で手を掻く所の重心から壁まで */
const LEG = 0.352,
  CATCH = 0.9,
  /** 縁を掴むときに受け止められる、壁へ向かう速さ。これより速くなる遠さからは、高めに上がって、落ちながら掛ける */ SLAM = 2.5,
  /** 踏み切りで背が反る角度 [前へ, 真上へ]。真上へ跳ぶときは、胸だけが立ち、腰は後ろ脚の上に残る（股を伸ばしすぎない） */ ARCH = [-26, -44],
  STAND = 0.33,
  /** 壁を押して離れるときの、速さが乗るまでの秒数 */ PUSHOFF = 0.05;
const TAILS = [
  [-10, -24, -30, -22, -4, 10, 20, 28],
  [-34, -30, -22, -10, 0, 6, 10, 12],
  [30, 24, 10, -4, -14, -18, -18, -16],
  [44, 46, 38, 22, 6, -4, -8, -10],
  [10, 6, -4, -10, -6, 4, 14, 22],
];
/** 縁から降りるときの尾。腰が落ちる間に根元から立て、先は遅れてついてくる */
const LIFT = [58, 67, 72, 74, 70, 59, 43, 27];
/** 降りてからの踏み替え。後足が着き、左手を運び、両手で支える間を置いてから右手を出す。 */
const LEFT_STEP = 0.22, STEP_TIME = 0.145, RIGHT_STEP = LEFT_STEP + STEP_TIME + 0.03;

/** 台に跳び乗るときの、最初の前足の接地からの秒数。縁で支えている間に後足を引き込む。 */
const HAUL = 0.2, FORE_STEP = 0.115, LEAD = 0.125, FOLLOW = LEAD + FORE_STEP + 0.02;
/** 縁から肉球までの奥行き（実寸で前足は約8cm、後足は約4cm） */
const FRONT_INSET = 0.135, BACK_INSET = 0.066;
/** 高い壁の中段で一度だけ蹴る。踏み切りから縁を掴むまでを 1 とした、壁に寄る時刻・蹴り始めと終わり */
const BRAKE_START = 0.12, BRACE = 0.345, PRESS = 0.365, RELEASE = 0.535;
const BOOST = 1.05;

export class Jump {
  u = 0;
  plan: JumpPlan = { dist: 0, rise: 0, run: 0, aim: 0 };
  /** 踏み切り・着地・終わりの時刻、離れるときの速さ */
  t0 = 0;
  t1 = 0;
  t2 = 0;
  end = 0;
  vy = 0;
  vz = 0;
  private vl = 0;
  private T: Trunk;
  private lo = new Vector3();
  private tk = new Vector3();
  private ld = new Vector3();
  private com = new Vector3();
  private v = Array.from({ length: 8 }, () => new Vector3());
  private q = Array.from({ length: 5 }, () => new Quaternion());
  private shoulder: Vector3;
  private hip: Vector3;
  private head: Vector3;
  private neckBase: Vector3;
  private neckLength: number;
  /** つま先から見た飛節 */ private ankle: Vector3;
  private F: Vector3;
  private B: Vector3;
  /** 溜めた跳躍: 踏み切りの傾き・後足の位置（腰から見て）・立ち上がりの指数・立ち具合 0-1、壁に触れている間 */
  private off = 0;
  private arch = 0;
  private trail = new Vector3();
  private power = 2;
  /** 蹴り始めの腰の高さ */ private seat = 0;
  private steep = 0;
  /** 縁のすぐ前から跳ぶ度合い 0-1。体をいっそう立てて昇る */ private near = 0;
  private lean = 0;
  /** 踏み切りの前向きの速さと、着地が「降りる」形になる度合い */ private va = 0;
  private low = 0;
  /** 着いてから、勢いで進んで止まるまでの距離（向きつき） */ private glide = 0;
  /** しゃがみきる時刻と、溜めずに台や前へ跳ぶときに、蹴る前（u < 0）に沈んでいる秒数 */
  private low0 = CROUCH;
  private pre = 0;
  /** 蹴り始めの、前向きの速さ */ private carry = 0;
  /** 前足を上へ伸ばす度合い 0-1。低い台へ溜めずに跳ぶときは、胸の下にたたんでおき、胸が台の上へ出てから前へ下ろす */
  private reach = 1;
  /** 前足を軸に乗り込む台。高く近いほど、腰を低く残したまま縁に手が届く。 */
  private rim: Spring | null = null;
  private steepness = 0;
  private wallKick = false;
  private ta = 0;
  private tb = 0;
  private far = 0;
  constructor(
    S: CatSolver,
    private std: Ctl,
  ) {
    this.T = new Trunk(S);
    const H = (n: string) => S.H[S.id[n]];
    this.shoulder = H('upperarm_l').clone().sub(H('chest'));
    this.hip = H('thigh_l').clone().sub(H('pelvis'));
    this.head = H('head').clone().sub(H('chest'));
    this.neckBase = H('neck_01').clone().sub(H('chest'));
    this.neckLength = S.neck.L;
    this.ankle = H('foot_l').clone().sub(S.T[S.id.foot_l]);
    this.F = S.T[S.id.hand_l].clone();
    this.B = S.T[S.id.foot_l].clone();
  }
  /** 立ち位置から、着いたあとの立ち位置までの距離 → 重心が飛ぶ距離 */
  static flight(root: number, run: boolean) {
    return Math.max(0.04, root - (run ? 0.3 : 0.325));
  }
  /** 立ち位置から見た、終わりの立ち位置（前へ） */
  get travel() {
    return this.far + this.plan.dist;
  }
  /** 溜めた姿勢から蹴り出す（または壁から手を離す）ときの、速さと時刻を決める */
  private wind(p: JumpPlan, s: Spring) {
    const g = GRAVITY,
      { T, lo, tk, ld } = this,
      m = T.mid,
      z = m.z - 0.018,
      zero = this.com.set(0, 0, 0),
      toe = (s.feet[0].y + s.feet[1].y) / 2,
      at = this.v[0];
    lo.copy(s.com);
    // 着く速さに応じて、止まるまでの分だけ手前に着く
    const reach = () => {
      const want = clamp(this.vy * (0.1 + 0.09 / (Math.abs(this.vy) + 0.25)), -0.5, 0.5);
      this.glide += (want - this.glide) * 0.4; // 速さと互いに決まるので、少しずつ寄せる
      ld.y = m.y - s.travel - this.glide;
    };
    ld.set(0, 0, p.rise + z);
    this.vy = this.glide = 0;
    if (this.rim) {
      const k = this.steepness = smooth(0.4, 1.2, p.rise) * (1 - 0.65 * smooth(1.2, 2.4, s.wall));
      // 遠くから低い台へは既に下降中なので、肩で受けて沈む分の高さを残す。
      const clearance = 0.165 + 0.14 * smooth(1.2, 2.4, s.wall);
      ld.set(0, lerp(0.18, 0.285, k) - s.wall, p.rise + lerp(clearance, 0.025, k));
    } else if (s.kind === 'climb') ld.copy(s.grip!);
    else reach();
    let apex = s.kind === 'climb' ? ld.z + CATCH ** 2 / (2 * g) : s.kind === 'drop' ? lo.z : Math.max(s.apex, ld.z + 0.01),
      fall = s.kind === 'climb' ? -CATCH / g : Math.sqrt((2 * (apex - ld.z)) / g);
    const wall = STAND - s.wall;
    // 低い台へ溜めずに跳ぶときは、近くから真上に近く昇っても、体を立てすぎない。頭より高い縁がすぐ前にあるときだけ起こす
    const upright = this.pre ? lerp(50, 90, Math.max(smooth(0.8, 1.9, p.rise), 0.3 * smooth(0.75, 1.05, p.rise) * (1 - smooth(0.6, 0.95, s.wall)))) : 90;
    this.reach = this.pre ? smooth(1.2, 1.9, p.rise) : 1;
    let e = 75;
    this.t0 = this.t1 = 0;
    this.vz = 0;
    if (s.kind === 'drop') tk.copy(lo);
    else
      for (let i = 0; i < 9; i++) {
        // 脚は力の向きへ、胴は速さの向きへ伸びきる
        e = Math.min(e, upright);
        const lean = (90 - e) * 0.45;
        this.off = -clamp(e - lerp(22, 20, smooth(48, 72, e)), 24, 54);
        this.arch = lerp(ARCH[0], ARCH[1], smooth(48, 72, e));
        T.set(this.off, this.arch, zero);
        at.copy(this.hip).setX(0).applyQuaternion(T.qp);
        const leg = lerp(LEG - 0.024, LEG, smooth(48, 72, e));
        this.trail.set(0, leg * Math.sin(lean * RAD), -leg * Math.cos(lean * RAD));
        tk.set(0, toe - this.trail.y, this.B.z - this.trail.z).sub(at).sub(T.pel);
        this.trail.applyQuaternion(this.q[0].copy(T.qp).conjugate());
        this.lean = lean;
        if (this.rim) {
          // 縁に手が着くときの上昇速度から逆算する。遠い台では水平速度に上限を設ける。
          const speed = lerp(0.95, 2.8, this.steepness),
            dz = ld.z - tk.z,
            air = Math.max(0.095, (tk.y - ld.y) / 3.75, (Math.sqrt(Math.max(0, speed * speed + 2 * g * dz)) - speed) / g);
          this.vz = dz / air + g * air / 2;
          this.vy = (ld.y - tk.y) / air;
          fall = air - this.vz / g;
          e = Math.atan2(this.vz, -this.vy) / RAD;
          continue;
        }
        this.vz = Math.sqrt(2 * g * Math.max(0.03, apex - tk.z));
        this.vy = ((s.kind === 'wall' ? wall : ld.y) - tk.y) / (this.vz / g + fall);
        if (s.kind === 'leap' || s.kind === 'free') reach();
        if (s.kind === 'climb') {
          fall = clamp((tk.y - ld.y) / SLAM - this.vz / g, -CATCH / g, 0.18);
          apex = ld.z + (g * fall * fall) / 2;
        }
        e = this.wallKick
          ? Math.max(56, Math.atan2(this.vz, -this.vy * 2 / (BRAKE_START + BRACE)) / RAD)
          : Math.atan2(this.vz, -this.vy) / RAD;
      }
    const T_ = this.vz / g + fall;
    if (s.kind === 'drop')
      for (let i = 0; i < 9; i++) {
        this.vy = (ld.y - tk.y) / T_;
        reach();
      }
    else {
      const rise = Math.max(0.06, tk.z - lo.z);
      this.t0 = 0;
      // 沈んだ勢いのまま蹴るときは、初めから力が掛かっている
      this.t1 = clamp(((this.pre ? 2.3 : 3.2) * rise) / this.vz, 0.11, 0.2);
      this.power = Math.max(1.2, (this.vz * this.t1) / rise);
      if (s.kind === 'leap' || s.kind === 'free') this.vy = (ld.y - tk.y) / T_;
    }
    this.steep = smooth(48, 72, Math.min(e, upright));
    this.near = s.kind === 'leap' ? (1 - smooth(0.74, 1, s.wall)) * smooth(60, 85, upright) : 0;
    this.t2 = this.t1 + T_;
    this.vl = -g * fall;
    this.va = this.vy;
    if (this.wallKick) {
      // 前足を壁に当てて止まり、後足で押す。蹴る分だけ初速を引き、掴む高さは変えない。
      this.va = this.vy * 2 / (BRAKE_START + BRACE);
      this.vy = 0;
      this.vz -= BOOST * (1 - (PRESS + RELEASE) / 2);
      this.vl = this.vz - g * T_ + BOOST;
      this.power = Math.max(1.2, (this.vz * this.t1) / (tk.z - lo.z));
    }
    this.low = s.kind === 'drop' || s.kind === 'wall' ? clamp((apex - ld.z - 0.2) / 0.9) : clamp(-p.rise / 0.7);
    if (s.kind === 'wall') {
      const top = this.t1 + this.vz / g;
      this.ta = top - 0.05;
      this.tb = top + clamp((fall - 0.3) * 0.5, 0.02, 0.12);
      const a = this.t2 - this.tb;
      this.va = (1.5 * (wall - tk.y)) / (this.ta - this.t1);
      for (let i = 0; i < 9; i++) {
        this.vy = (ld.y - wall) / (a - PUSHOFF * (1 - Math.exp(-a / PUSHOFF)));
        reach();
      }
    }
    p.dist = tk.y - ld.y;
    this.far = s.travel - p.dist;
    this.end = s.kind === 'climb' ? this.t2 : this.t2 + 1;
  }
  /** 壁の前での、重心の前後の位置。近づいて止まり、壁を押して離れる */
  private along(u: number): number {
    const { ta, tb, t1, tk, vy } = this,
      y = STAND - this.plan.spring!.wall;
    if (u < ta) return herm(tk.y, this.va, y, 0, ta - t1, u - t1);
    const a = Math.max(0, u - tb);
    return y + vy * (a - PUSHOFF * (1 - Math.exp(-a / PUSHOFF)));
  }
  /** 前足を p へ伸ばす。届かない間は、その向きへ伸びきる手前まで */
  private stretch(out: Vector3, s: number, p: Vector3) {
    const j = this.v[6].set(this.shoulder.x * SIGN[s], this.shoulder.y, this.shoulder.z).applyQuaternion(this.T.qc).add(this.T.che);
    out.copy(p).sub(j).clampLength(0, 0.29).add(j);
  }
  /** 壁に触れている間の足: 重心から high だけ上の壁に着き、体が落ちると壁を掻いて滑り、押して離れる */
  private paw(p: Vector3, q: Quaternion, s: number, sp: Spring, u: number, high: number, late: number) {
    const { ta, tb, com } = this,
      k = smooth(ta - 0.1 + late, ta + late, u) * (1 - smooth(tb - 0.01, tb + 0.08, u));
    if (k <= 0) return;
    const drag = 0.03 * Math.sin((u - ta) * 34 + (s ? Math.PI : 0)) * (high > 0 ? 1 : 0.4);
    p.lerp(this.v[6].set((high > 0 ? 0.06 : 0.075) * SIGN[s], 0.024 - sp.wall, com.z + high + drag), k);
    q.slerp(euler(this.q[4], -90), k);
  }
  /** 足先が下を向いている分だけ、足の裏より下へ出る指の長さ */
  private dip(q: Quaternion) {
    return 0.055 * Math.max(0, -this.v[7].set(0, -1, 0).applyQuaternion(q).z);
  }
  /** 縁や壁の中へ入らないよう、足先を手前に出す。縁より上へ出た分だけ、奥へ入ってよい */
  private guard(p: Vector3, s: Spring, sole: number) {
    if (s.wall > 0) p.y = Math.max(p.y, { drop: 0.08, wall: 0.03, leap: 0.055, climb: 0.05, free: 0 }[s.kind] - s.wall + p.x * s.skew - (s.kind === 'wall' || s.kind === 'drop' ? 0 : 9 * smooth(s.top + sole - 0.009, s.top + sole - 0.001, p.z)));
  }
  /** 後足が縁を離れる時には、すでに重心が下がっている。前足が床に届く高さまでの落下時間を解く。 */
  private descend(p: JumpPlan, advance: number) {
    const m = this.T.mid,
      travel = this.travel,
      k = smooth(0.24, 0.78, -p.rise);
    this.low = k;
    this.carry = 1.4 + advance * 2;
    this.lo.set(0, m.y - advance - 0.13, m.z - 0.074);
    this.tk.set(0, m.y - advance - 0.39, m.z - 0.115 - 0.055 * k);
    this.vz = -0.52 - 0.65 * k;
    this.ld.z = p.rise + m.z + 0.058 + 0.09 * k;
    this.vl = -Math.sqrt(this.vz ** 2 + 2 * GRAVITY * (this.tk.z - this.ld.z));
    const air = (this.vz - this.vl) / GRAVITY,
      remaining = travel + this.tk.y - m.y;
    // 前足で受けてからも腰は進む。その分だけ手前で前足を着く。
    this.glide = -clamp((remaining * 0.16) / (air + 0.16), 0.14, 0.27);
    this.ld.y = m.y - travel - this.glide;
    p.dist = this.tk.y - this.ld.y;
    this.far = travel - p.dist;
    this.vy = -p.dist / air;
    this.t0 = this.low0;
    this.t1 = this.t0 + PUSH;
    this.t2 = this.t1 + air;
    this.end = this.t2 + 1;
  }
  start(p: JumpPlan) {
    this.plan = p;
    this.rim = p.spring?.kind === 'leap' && p.rise >= 0.4 ? p.spring : null;
    this.wallKick = p.spring?.kind === 'climb' && p.rise >= 1.2 / SCALE;
    const dip = p.dip;
    this.pre = dip && p.spring ? dip.time + p.aim : 0;
    this.u = -this.pre;
    this.low0 = dip ? dip.time : CROUCH;
    // 降りるときは、前足を縁の先へ伸ばしながら、前へ倒れ込む
    const over = dip && !p.spring ? clamp(-p.rise / 0.7) : 0;
    this.carry = dip ? dip.pace * CARRY + 0.3 * over : 0;
    if (p.spring) return this.wind(p, p.spring);
    this.far = p.run ? 0.3 : 0.325;
    if (p.advance !== undefined) return this.descend(p, p.advance);
    const g = GRAVITY,
      up = Math.max(p.rise, 0),
      clear = p.rise < DOWN ? HOP : lerp(0.13 + 0.1 * Math.min(p.dist, 1.8), 0.045 + 0.035 * p.dist, smooth(0.05, 0.3, up)); // 台へは、縁をわずかに越える高さで乗る
    const air = (com: number) => (Math.sqrt(2 * g * com) + Math.sqrt(Math.max(0, 2 * g * (com - p.rise)))) / g,
      // 走りながらは、助走の速さのまま届く長さだけ宙にいる
      T = p.run ? clamp(p.dist / p.run, air(up + 0.05), air(up + 0.32)) : air(Math.max(up + clear, 0.02));
    this.vz = p.rise / T + (g * T) / 2;
    const com = this.vz ** 2 / (2 * g);
    this.t0 = p.run ? 0.0 : this.low0 + p.aim;
    this.t1 = this.t0 + (p.run ? KICK : PUSH);
    this.t2 = this.t1 + T;
    this.vy = -p.dist / T;
    this.vl = this.vz - g * T;
    this.end = this.t2 + (p.run ? STANCE / -this.vy : 1.0);
    const m = this.T.mid,
      z = m.z - 0.016,
      deep = clamp(0.065 + 0.02 * com - 0.05 * up, 0.045, 0.09); // 高く跳ぶときは、上を向くぶん腰が下がるので、重心は浅めに
    this.lo.set(0, 0.004 + m.y - 0.05 * over, z - deep);
    this.tk.set(0, m.y - (p.run ? p.run * KICK : 0.104 + 0.03 * over), z - 0.002);
    this.ld.set(0, this.tk.y - p.dist, p.rise + z - 0.002);
    if (p.run) this.lo.set(0, m.y, z - 0.045);
  }
  /** すでに t 秒しゃがんでいたことにして、その先から始める */
  skip(t: number) {
    this.u += Math.min(t, this.low0);
  }
  /** 蹴り始めるまでの残りの秒数 */
  get wait() {
    return (this.pre ? 0 : this.t0) - this.u;
  }
  /** 右手の離れ際に歩行へ渡す。途中から入力されたら、運んでいる手を着いてから渡す。 */
  get canWalk() {
    if (this.rim) return this.u > this.t2 + 0.55;
    if (this.plan.advance === undefined) return this.u > this.t2 + 0.34;
    const t = this.u - this.t2 - RIGHT_STEP;
    return (t > 0.005 && t < 0.03) || t > STEP_TIME + 0.01;
  }
  /** 着地の瞬間の高さが変わったとき（台が無かった・低かった）は、落ち続けて新しい面に着く */
  retarget(rise: number) {
    if (this.u > this.t2 - 0.05) return;
    // 踏み切る瞬間の重心は、立ち姿より高いことがある
    const g = GRAVITY,
      z = rise + (this.plan.advance !== undefined ? this.ld.z - this.plan.rise : this.T.mid.z - 0.018),
      T = (this.vz + Math.sqrt(Math.max(0.01, this.vz ** 2 - 2 * g * (z - this.tk.z)))) / g;
    if (this.t1 + T < this.u + 0.05) return;
    this.plan.rise = rise;
    this.end += this.t1 + T - this.t2;
    this.t2 = this.t1 + T;
    this.plan.dist = -this.vy * T;
    this.vl = this.vz - g * T;
    this.ld.set(0, this.tk.y - this.plan.dist, z);
  }

  /** 足を宙で、肩・股から見た位置に置く */
  private air_(out: Vector3, joint: Vector3, s: number, at: Vector3, q: Quaternion, x: number, y: number, z: number) {
    out
      .set(joint.x * SIGN[s], joint.y, joint.z)
      .applyQuaternion(q)
      .add(at);
    const v = this.v[5].set(x * SIGN[s], y, z).applyQuaternion(q);
    return out.add(v);
  }

  /** 蹴る間に、溜めの値 a から踏み切りの値 b へ。pace が大きいほど遅れて変わる（前へ跳ぶときは、胸を先に起こし、腰は脚が伸びてから開く） */
  private uncoil(a: number, b: number, pace: number) {
    return lerp(a, b, smooth(0, 1, Math.pow(this.u / this.t1, pace)));
  }
  /** 蹴る間の、かかとの上がり方。床に寝かせたまま押し、終わりに一気に起こす */
  private heel(u: number) {
    const { t1 } = this,
      m = this.plan.spring!.mp;
    return track(u, [0, m, t1 * 0.5, m * 0.92, t1, 27 + this.lean * 0.6]);
  }
  /** 溜めた跳躍の、着地までの 胴の傾き・丸まり・頭の傾き（what = 0, 1, 2）。高い所へ跳ぶほど、縁の近くまで体を立てたまま昇る */
  private keys(what: 0 | 1 | 2): number[] {
    const { t1, t2, tb, off, arch, steep: k } = this,
      s = this.plan.spring!,
      half = lerp((t1 + t2) / 2, Math.max(t1 + 0.12, t2 - 0.3), k),
      // 反った背が戻る時刻
      rest = t1 + Math.min(0.24, (t2 - t1) * 0.6),
      up = [t1, off, rest, off - 9 * k];
    if (this.rim) {
      const angle = lerp(-25, -49, this.steepness),
        vertical = (1 - smooth(0.65, 1.05, s.wall)) * this.steepness;
      return [
        [0, s.phi, t1, off, t2 - 0.075, lerp((off + angle) / 2, -62, vertical), t2, angle, t2 + HAUL, -9, t2 + 0.4, 3, t2 + 0.68, 1],
        [0, s.kap, t1, arch, t2, 12, t2 + 0.15, 36, t2 + 0.38, 18, t2 + 0.68, 0],
        [0, s.nose, t1, lerp(-15, -36, k), t2, -5, t2 + HAUL, 9, t2 + 0.5, 3],
      ][what];
    }
    switch (s.kind) {
      case 'drop':
        return [[0, s.phi, 0.05, s.phi, t2 * 0.55, -56], [0, s.kap, t2 * 0.55, 24], [0, s.nose, t2 * 0.4, 6]][what];
      case 'climb':
        if (this.wallKick) {
          const brace = lerp(t1, t2, BRACE), kick = lerp(t1, t2, 0.72);
          return [
            [0, s.phi, t1, off, brace, -85, kick, -88, t2, -80],
            [0, s.kap, t1, arch, brace, 16, kick, -9, t2, 5],
            [0, s.nose, t1, -61, lerp(t1, t2, 0.21), -80, brace, -83, kick, -74, t2, -44],
          ][what];
        }
        return [[0, s.phi, ...up, t2, -80], [0, s.kap, t1, arch, t1 + 0.06, arch, rest, -6, t2, 5], [0, s.nose, t1, -52, t2, -44]][what];
      case 'wall':
        return [[0, s.phi, ...up, tb, off - 9, lerp(tb, t2, 0.55), -50], [0, s.kap, t1, arch, t1 + 0.06, arch, rest, -6, tb, 8, (tb + t2) / 2, 26], [0, s.nose, t1, -44, tb, -30]][what];
      default:
        return [
          [0, s.phi, t1, off, half, lerp(-7, lerp(off - 6, -78, this.near), k)],
          [0, s.kap, t1, arch, t1 + 0.06, arch, half, lerp(24, 2, k), ...(k > 0.5 ? [t2 - 0.1, 30] : [])],
          [0, s.nose, t1, lerp(-14, -48, k), half, lerp(4, -34, k)],
        ][what];
    }
  }

  /** 台から降りるとき、足先が縁を越えるまでは床より上を通す */
  private overEdge(p: Vector3, sole: number, lift: number, tip: number) {
    const e = this.plan.edge;
    if (!e) return;
    if (this.plan.advance === undefined) {
      p.z = Math.max(p.z, lerp(sole + 0.014, p.z, smooth(e + 0.03, e + 0.16, -p.y)));
      return;
    }
    // 指が角を回るまでは足裏を守る。離れたあとは腰や肩と一緒に下ろす。
    if (!lift) return;
    const clear = sole + tip + 0.012 * lift - 8 * Math.max(0, -p.y - e - 0.014) ** 2;
    p.z = Math.max(p.z, clear);
  }

  /** 前脚が衝撃を受け、腰が遅れて沈む。前足を着いた瞬間にも下降速度を保つ。 */
  private cushion(a: number) {
    const { ld, vl, low, plan, T } = this,
      height = plan.rise + T.mid.z,
      shoulder = height - 0.025,
      hips = height - 0.09 - 0.018 * low,
      brake = clamp((2 * (ld.z - shoulder)) / (-vl + 0.7), 0.035, 0.1);
    if (a < brake) return herm(ld.z, vl, shoulder, -0.7, brake, a);
    if (a < 0.25) return herm(shoulder, -0.7, hips, 0, 0.25 - brake, a - brake);
    return lerp(hips, height - 0.016, smooth(0.25, 0.59, a));
  }

  /** 前足で受けた勢いで肩を縁の上へ送り、腰を持ち上げる。後足を踏んだら台の奥へ進む。 */
  private mount(a: number, rim: Spring) {
    const { com, ld, vl, vy, T } = this,
      y = 0.015 - rim.wall,
      z = rim.top + 0.24,
      end = T.mid.y - rim.travel;
    if (a < HAUL) {
      const brake = 0.035,
        drift = (vy + 0.8) * brake;
      com.set(0, herm(ld.y, -0.8, y - drift, -0.8, HAUL, a) + drift * (1 - Math.exp(-a / brake)), herm(ld.z, vl, z, 0.24, HAUL, a));
    } else {
      com.set(0, herm(y, -0.8, end, 0, 0.45, a - HAUL), herm(z, 0.24, rim.top + T.mid.z - 0.016, 0, 0.45, a - HAUL));
    }
  }

  /** 縁に対する足の置き場所。斜めからでも手前の縁から同じだけ奥を踏む。 */
  private onTop(p: Vector3, rim: Spring, depth: number) {
    p.y = p.x * rim.skew - rim.wall - depth;
  }

  /** 胸が上がっても手は壁に残す。下へ掻き、後ろ足の間から胸元へ引き込んで縁へ伸ばす。 */
  private sweep(p: Vector3, q: Quaternion, s: number, c: Ctl, phase: number) {
    const wall = this.plan.spring!,
      contact = 0.155 + 0.018 * s,
      t = phase - contact,
      press = smooth(-0.155, 0, t) * (1 - smooth(0.132, 0.51, t));
    if (!press) return;
    // 着いた瞬間の高さを、後足の蹴りが入る前の放物線から求める。
    const a = contact * (this.t2 - this.t1),
      at = this.tk.z + a * (this.vz - GRAVITY * a / 2) + 0.42,
      pull = smooth(0, 0.14, t),
      release = smooth(0.11, 0.29, t),
      yaw = wall.yaw[1],
      arc = bump(t, 0.36, 0.15),
      distance = (this.ld.y + wall.wall) * Math.cos(yaw * RAD),
      z = lerp(this.T.che.z + 0.26, at, smooth(-0.035, 0.035, t)) - 0.065 * pull,
      width = lerp(0.082, 0.062, pull),
      goal = this.v[5].set(SIGN[s] * width, 0.05 - distance, z).applyQuaternion(rotZ(this.q[4], yaw));
    goal.y += this.ld.y;
    this.stretch(this.v[7], s, goal);
    p.lerp(this.v[7], press);
    // 手首が肩を通り過ぎるとき、胸の前に肘を曲げる余地を残す。
    p.add(this.v[5].set(SIGN[s] * 0.022, -0.022, 0).applyQuaternion(this.q[4]).multiplyScalar(arc));
    q.slerp(euler(this.q[4], -90 + 14 * release, yaw), press);
    c[KS.hp[s]] = lerp(c[KS.hp[s]], 8 * arc, press);
    c[KS.fclaw[s]] = Math.max(c[KS.fclaw[s]], press * (1 - release));
    c[KS.elb[s]] += 8 * press;
  }

  /** 膝を腹の方へ引き、足裏を壁に向けて下へ蹴り切る。左右をわずかにずらす。 */
  private kick(p: Vector3, q: Quaternion, s: number, c: Ctl, phase: number) {
    const wall = this.plan.spring!,
      t = phase - (s ? 0.025 : 0),
      tuck = smooth(BRAKE_START, BRACE, t) * (1 - smooth(0.71, 0.95, t)),
      push = smooth(PRESS - 0.04, RELEASE + 0.04, t),
      leave = smooth(RELEASE - 0.04, RELEASE + 0.15, t);
    if (!tuck) return;
    const yaw = wall.yaw[1],
      pel = this.T.pel,
      distance = (pel.y + wall.wall - pel.x * wall.skew - 0.035) * Math.cos(yaw * RAD),
      // 膝を開き、引き下げた手の外側に足を着いてから押し下げる。
      width = lerp(0.14, 0.102, push),
      at = this.v[6].set(SIGN[s] * width, lerp(-distance, 0.015, leave), lerp(0.083, -0.261, push)).applyQuaternion(rotZ(this.q[4], yaw)).add(pel);
    p.lerp(at, tuck);
    q.slerp(euler(this.q[4], lerp(-90, 6, leave), yaw), tuck);
    c[KS.mp[s]] = lerp(c[KS.mp[s]], lerp(0, 28, push), tuck);
    c[KS.knee[s]] += 18 * tuck;
    c[KS.hclaw[s]] = tuck * (1 - leave);
  }

  /** 前足は左右交互に運ぶ。立つ所が奥なら、肩が追いつく所で一度踏み、もう一歩出す。 */
  private stepIn(p: Vector3, q: Quaternion, rim: Spring, s: number) {
    const t = this.u - this.t2 - (s ? FOLLOW : LEAD);
    if (t <= 0) return;
    const i = KS.fp[s],
      rest = this.std[i + 1] - rim.travel,
      first = Math.max(rest, -rim.wall - (s ? 0.72 : 0.43)),
      stride = clamp(t / FORE_STEP),
      next = clamp((t - 0.28) / 0.14),
      up = Math.sin(Math.PI * stride) ** 2,
      lift = Math.sin(Math.PI * next) ** 2 * smooth(0, 0.1, first - rest);
    p.x = lerp(p.x, this.std[i], smooth(0, 1, stride));
    p.y = lerp(p.y, lerp(first, rest, smooth(0, 1, next)), smooth(0, 1, stride));
    p.z += 0.055 * up + 0.03 * lift;
    euler(q, 32 * up + 20 * lift);
  }

  /** 刻みを進めて制御値を作る（踏み切り地点から見た座標） */
  tick(h: number, c: Ctl) {
    const u = (this.u += h),
      { t0, t1, t2, end, lo, tk, ld, com, vy, vz, vl, plan, std, T, v, q } = this,
      m = T.mid,
      run = plan.run > 0,
      sp = plan.spring,
      dip = plan.dip,
      lower = plan.advance !== undefined,
      { low0, pre, carry, rim } = this,
      // 溜めずに跳ぶときの、しゃがみの進み具合
      sunk = pre ? smooth(-pre, low0 - pre, u) : 1,
      grab = sp?.kind === 'climb',
      up = clamp(plan.rise / 0.9),
      down = sp ? this.low : clamp(-plan.rise / 0.7),
      g = GRAVITY,
      st = m.z - 0.016;
    c.set(std);
    // 重心
    const hard = clamp(-vl / 4.5, 0.5, 1.5),
      // 着く速さを、脚の曲がる範囲で受け止める深さと、行き過ぎずに止まりきるまでの時間
      sink = clamp(0.014 + 0.004 * vl * vl, sp?.kind === 'leap' ? 0.055 : 0.03, 0.12),
      soak = clamp((2.9 * (sink - 0.004)) / Math.max(-vl, 0.5), 0.033, 0.15),
      slide = vy * (run ? 0.9 : 0.5) * 0.24;
    if (sp && u < 0) com.set(0, herm(m.y + dip!.lead, -dip!.pace, lo.y, -carry, pre, u + pre), lerp(st, lo.z, sunk));
    else if (sp && u < t1) {
      com.set(lo.x * (1 - smooth(0, t1, u)), herm(lo.y, -carry, tk.y, this.va, t1, u), lo.z + (tk.z - lo.z) * Math.pow(u / t1, this.power));
    } else if (u < t0) {
      com.set(0, herm(m.y + (dip?.lead ?? 0), -(dip?.pace ?? 0), lo.y, -carry, t0, u), lower ? herm(st, 0, lo.z, -0.25, t0, u) : lerp(st, lo.z, smooth(0, low0, u)));
    } else if (u < t1) {
      const d = t1 - t0,
        w = u - t0;
      com.set(0, herm(lo.y, run ? -plan.run : -carry, tk.y, vy, d, w), herm(lo.z, run ? -0.3 : lower ? -0.25 : 0, tk.z, vz, d, w));
    } else if (this.wallKick) {
      // 壁を押す間だけ上向きに加速する。押し終わった後は再び重力だけで昇る。
      const flight = t2 - t1,
        a = u - t1,
        span = (RELEASE - PRESS) * flight,
        elapsed = Math.max(0, a - PRESS * flight),
        impulse = BOOST * (elapsed < span ? elapsed ** 2 / (2 * span) : elapsed - span / 2),
        brake = BRAKE_START * flight,
        y = a < brake ? tk.y + this.va * a : herm(tk.y + this.va * brake, this.va, ld.y, 0, BRACE * flight - brake, a - brake);
      com.set(0, y, tk.z + vz * a - (g * a * a) / 2 + impulse);
    } else if (u < t2 || grab) {
      const a = u - t1;
      com.set(0, sp?.kind === 'wall' ? this.along(u) : tk.y + vy * a, tk.z + vz * a - (g * a * a) / 2);
    } else if (rim) this.mount(u - t2, rim);
    else {
      const a = u - t2,
        low = plan.rise + st - sink;
      if (run) {
        const deep = Math.max(low, plan.rise + st - 0.085),
          d = clamp((2.9 * (ld.z - deep)) / Math.max(-vl, 0.5), 0.03, 0.15);
        com.set(0, ld.y + vy * a, a < d ? herm(ld.z, vl, deep, 0, d, a) : deep);
      }
      else {
        const y1 = ld.y + slide,
          f = -this.travel + m.y,
          stop = (2.2 * this.glide) / vy;
        com.set(
          0,
          sp || lower ? herm(ld.y, vy, ld.y + this.glide, 0, stop, a) : a < 0.24 ? herm(ld.y, vy * 0.95, y1, -0.5, 0.24, a) : herm(y1, -0.5, f, 0, 0.62, a - 0.24),
          lower ? this.cushion(a) : a < soak ? herm(ld.z, vl, low, 0, soak, a) : lerp(low, plan.rise + st, smooth(soak + 0.02, soak + 0.68, a)),
        );
      }
    }
    // 胴の傾きと丸まり：蹴るときに反って伸び、宙で一度丸まり、下りで前へ傾いて前足を先に出す
    const off = lerp(-26, -50, up) + 38 * down,
      top = lerp(-6, -24, up) + 26 * down,
      land = lerp(18, 3, up) + 8 * down,
      T_ = t2 - t1,
      mid = t1 + T_ * 0.5;
    // 降りるときは腰を台に残して肩から縁の外へ出し、手が着いてから背を丸める。
    const pitch = 29 + 21 * this.low,
      push = sp && sp.kind !== 'drop' && u >= 0 && u < t1,
      phi = sunk < 1 ? lerp(1, sp!.phi, sunk) : push ? this.uncoil(sp.phi, this.off, lerp(0.7, 1, this.steep)) : track(
      u,
      run
        ? [0, -5, t1 + 0.05, -18, mid, -4, t2 - 0.02, 13, t2 + 0.14, 3]
        : lower
        ? [0, 1, t0 - 0.04, 9, t1 + 0.035, pitch * 0.85, t2 + 0.035, pitch, t2 + 0.23, 7, t2 + 0.37, 1]
        : grab || rim
        ? this.keys(0)
        : [
            ...(sp ? this.keys(0) : [0, 1, low0, 3 + 8 * down + 5 * up, t0, 1 + 14 * down + 6 * up, t0 + PUSH * 0.55, off * 0.28, t1, off * 0.86, t1 + 0.05, off, mid, top]),
            t2 - 0.03,
            land,
            t2 + 0.13,
            6 + 6 * down,
            t2 + 0.34,
            2,
            end - 0.3,
            1,
          ],
    );
    const kap = sunk < 1 ? sp!.kap * sunk : push ? this.uncoil(sp.kap, this.arch, lerp(2.8, 1, this.steep)) : track(
      u,
      run
        ? [0, 4, t1 + 0.07, -16, mid, 14, t2 - 0.02, -6, t2 + 0.13, 34]
        : lower
        ? [0, 0, t0, 23, mid, -5, t2, -9, t2 + 0.19, 24, t2 + 0.55, 0]
        : grab || rim
        ? this.keys(1)
        : [
            ...(sp ? this.keys(1) : [0, 0, low0, 24 - 9 * up, t0, 26 - 11 * up, t1 - 0.01, -12 + 8 * down, t1 + 0.07, -14 + 8 * down, mid, 26 - 14 * down]),
            t2,
            -2,
            t2 + 0.14,
            22 + 8 * hard,
            t2 + 0.42,
            14,
            end - 0.25,
            0,
          ],
    );
    T.set(phi, kap, com);
    if (push) {
      // 蹴り始めは、腰を軸に胸から起きる（腰が沈むと、膝が折れきる）
      if (u <= h * 1.5) this.seat = T.pel.z;
      const d = this.seat - T.pel.z,
        // かかとの真上を通るときも、膝が折れきらない高さを保つ
        a = this.heel(u) * RAD,
        { y: fy, z: fz } = this.ankle,
        j = v[0].copy(this.hip).setX(0).applyQuaternion(T.qp).add(T.pel),
        dy = j.y - (sp.feet[0].y + sp.feet[1].y) / 2 - (fy * Math.cos(a) - fz * Math.sin(a)),
        dz = j.z - (sp.feet[0].z + sp.feet[1].z) / 2 - (fy * Math.sin(a) + fz * Math.cos(a)),
        lift = Math.max((d + Math.hypot(d, 0.008) - 0.008) / 2, Math.sqrt(Math.max(0, 0.047 ** 2 - dy * dy)) - dz);
      T.pel.z += lift;
      T.che.z += lift;
    }
    const nose = sunk < 1 ? lerp(3, sp!.nose, sunk) : track(u, lower ? [0, 3, t0, 24, t1, 18, t2, 6, t2 + 0.18, 2, end, 3] : grab || rim ? this.keys(2) : [
        ...(sp ? this.keys(2) : [0, 3, low0 * 0.8, -8 - 14 * up + 22 * down, t0, -6 - 16 * up + 24 * down, t1, -12 - 10 * up + 20 * down, mid, 6 + 8 * down]),
        t2,
        14 + 6 * down,
        t2 + 0.16,
        4,
        end - 0.1,
        3,
      ]),
      hv = v[0].copy(this.head).applyQuaternion(q[0].identity().slerp(T.qc, lower ? 0.32 : 0.55));
    hv.y -= 0.012;
    hv.z -= 0.022 + 0.012 * bump(u, t2 + 0.13, 0.2) * hard;
    if (this.wallKick) {
      // 胸に続く首の付け根から、頸椎の長さに沿って後頭部を持ち上げる。縁が近づいたら顎を引く。
      const look = smooth(t1 * 0.35, t1 + 0.055, u) * (1 - smooth(t2 - 0.13, t2, u)),
        angle = (-nose - 4) * RAD,
        base = v[1].copy(this.neckBase).applyQuaternion(T.qc);
      base.y -= this.neckLength * Math.cos(angle);
      base.z += this.neckLength * Math.sin(angle);
      hv.lerp(base, look);
    }
    hv.add(T.che);
    euler(q[0], nose);
    // 跳ぶ向きと体の向きの差は、宙で消す（climb では、壁の正面へ向く）
    const turn = dip ? dip.from * (1 - smooth(-pre, t1, u)) : sp ? lerp(sp.yaw[0], sp.yaw[1], smooth(0, t1 + 0.55 * T_, u)) : 0;
    if (turn) {
      T.turn(turn, com);
      rotZ(q[1], turn);
      hv.sub(com).applyQuaternion(q[1]).add(com);
      q[0].premultiply(q[1]);
    }
    T.pel.toArray(c, K.pel_p);
    T.che.toArray(c, K.che_p);
    T.qp.toArray(c, K.pel_q);
    T.qc.toArray(c, K.che_q);
    hv.toArray(c, K.hd_p);
    q[0].toArray(c, K.hd_q);
    // 狙う間：尻を左右に振って足場を確かめる
    const aim = u + pre - low0,
      wig = plan.aim ? smooth(0, 0.12, aim) * (1 - smooth(plan.aim - 0.16, plan.aim, aim)) * Math.sin(aim * 2 * Math.PI * 3.1) : 0;
    c[K.pel_p] += 0.01 * wig;
    euler(q[0], 0, 3.4 * wig, 2.6 * wig)
      .multiply(T.qp)
      .toArray(c, K.pel_q);
    // 尾：踏み切りで流れ、宙で持ち上がって釣り合いを取り、着地で下がる
    const ks = [low0 - pre, t1, t1 + Math.min(0.24, T_ * 0.5), t2 + 0.02, t2 + 0.35];
    for (let i = 0; i < 8; i++) {
      const rest = std[K.tail_e + i];
      let e: number;
      if (this.wallKick) e = track(u, [0, rest, t1, TAILS[1][i], mid, -68 + i * 2, t2, -50 + i * 2]);
      else if (rim) e = track(u, [-pre, rest, t1, TAILS[1][i], t2, -42 + 3 * i, t2 + 0.34, TAILS[2][i], end, rest]);
      else if (lower) e = track(u, [0, rest, t0, TAILS[2][i] * 0.4, t2 + 0.16, LIFT[i], t2 + 0.33, LIFT[i], end, rest]);
      else {
        e = u < ks[0] ? lerp(rest, TAILS[0][i], smooth(-pre, ks[0], u)) : TAILS[4][i];
        for (let k = 0; k < 4; k++) if (u >= ks[k] && u < ks[k + 1]) e = lerp(TAILS[k][i], TAILS[k + 1][i], smooth(ks[k], ks[k + 1], u));
        if (u > ks[4]) e = lerp(TAILS[4][i], rest, smooth(ks[4], end - 0.05, u));
      }
      c[K.tail_e + i] = e;
      c[K.tail_a + i] *= 1 - smooth(-pre, low0 - pre, u) * (1 - smooth(t2 + 0.3, end, u));
    }

    for (let s = 0; s < 2; s++) {
      const G = SIGN[s],
        o = s ? -0.012 : 0.012,
        sF = KS.fp[s],
        sB = KS.bp[s],
        F = v[1],
        B = v[2],
        A = v[3],
        Z = v[4],
        shut = plan.rise;
      // 前足：踏み切りの少し前に離れ、胸の下でたたみ、下りで前へ伸ばして先に着く
      // 速く着くほど、前足は体の先へ着く。後ろへ下がりながらなら、体の下へ
      const ahead = lower ? 0.012 : sp ? clamp(0.03 - 0.028 * vy, -0.04, 0.13) : 0.052,
        rel = run ? -0.05 : sp ? t1 * 0.22 + (s ? 0 : 0.014) : lower ? t0 - (s ? 0.075 : 0.047) : t0 + 0.015 + (s ? 0 : 0.02) - 0.13 * down,
        lnd = t2 + (grab ? (s ? 0 : -0.025) : s ? 0 : run ? LAG : lower ? 0.022 : 0.014),
        open = smooth(t1 + T_ * 0.28, t2 - 0.05, u),
        reach = lerp(0, -0.05, down),
        k_ = this.steep * +!!sp,
        high = k_ * this.reach;
      if (lower) {
        // 胴の傾きにつられて腕が後ろを向かないよう、肩から床の方へ伸ばす。
        const extend = smooth(rel + 0.05, rel + 0.208, u);
        A.set(this.shoulder.x * G, this.shoulder.y, this.shoulder.z).applyQuaternion(T.qc).add(T.che);
        A.y -= lerp(0.06, 0.139, extend);
        A.z -= lerp(0.156, 0.262, extend);
        euler(q[0], lerp(30, 16, extend));
      } else if (rim) {
        // 手首をあごの下にたたみ、縁の直前で指を伸ばす。手のひらは上から伏せる。
        const reach = smooth(1.12, 1.6, plan.rise),
          approach = smooth(lnd - 0.082 - 0.045 * reach, lnd - 0.025 - 0.033 * reach, u),
          arc = 1 - smooth(lnd - 0.06, lnd, u);
        this.air_(A, this.shoulder, s, T.che, T.qc, -0.006, lerp(-0.055, -0.085, reach), -0.17);
        this.onTop(Z.set((this.F.x - 0.008) * G, 0, shut + this.F.z + 0.07 * arc), rim, FRONT_INSET - o - 0.08 * arc);
        this.stretch(v[7], s, Z);
        A.lerp(v[7], approach);
        euler(q[0], 42).premultiply(T.qc).slerp(euler(q[1], -12), approach);
      } else {
        this.air_(A, this.shoulder, s, T.che, T.qc, -0.006, lerp(-0.112, -0.165, high), lerp(-0.196, -0.13, high));
        this.air_(Z, this.shoulder, s, T.che, T.qc, -0.006, -0.146 + 0.04 * down, -0.208 + reach);
        if (sp && (sp.kind === 'leap' || grab)) {
          // 縁より少し手前の上へ伸ばし、上から掛ける
          const over = 1 - smooth(lnd - 0.1, lnd, u);
          if (grab) v[5].copy(sp.hold![s]);
          else v[5].set(this.F.x * G, ld.y - m.y + this.F.y - ahead, plan.rise + this.F.z);
          v[5].y += 0.08 * over;
          v[5].z += 0.08 * over;
          // 胸が縁より下にある間は、前腕が壁に触れないよう、壁の手前を上へ伸ばす
          const under = 1 - smooth(sp.top - 0.22, sp.top + 0.02, T.che.z);
          v[5].y = Math.max(v[5].y, lerp(v[5].y, 0.14 - sp.wall, under));
          this.stretch(v[7], s, v[5]);
          Z.lerp(v[7], Math.max(this.reach, smooth(sp.top + 0.02, sp.top + 0.24, T.che.z)));
        }
        A.lerp(Z, down > 0.3 ? Math.max(open, smooth(rel, t1, u) * 0.8) : open);
        euler(q[0], 40)
          .premultiply(T.qc)
          .slerp(q[1].copy(T.qc).multiply(rotX(q[2], 12)), open);
      }
      const PL = Z.set((this.F.x - 0.008) * G, ld.y - m.y + this.F.y + (run ? vy * (lnd - t2) - 0.15 : o - ahead), shut + this.F.z),
        w = smooth(rel, rel + (sp ? 0.08 : 0.13), u),
        k = rim ? smooth(lnd - 0.04, lnd, u) : clamp((u - lnd + 0.07) / 0.07) ** 2;
      if (rim) this.onTop(PL, rim, FRONT_INSET - o);
      if (grab) {
        PL.copy(sp.hold![s]);
        PL.z += 0.021 * (1 - smooth(lnd - 0.01, lnd + 0.02, u));
      }
      if (sp) F.copy(sp.feet[2 + s]);
      else if (dip) F.copy(dip.feet[2 + s]);
      else F.fromArray(std, sF);
      F.lerp(A, w);
      if (!lower && u < t1) F.z = Math.max(F.z, this.F.z);
      F.lerp(PL, k);
      if (u > t1 + 0.1 && u < lnd && !grab && !rim) F.z = Math.max(F.z, lerp(-9, PL.z + 0.012 * (1 - k), smooth(lnd - 0.12, lnd - 0.05, u)));
      if (sp?.kind === 'wall') this.paw(F, q[0], s, sp, u, 0.4, 0);
      rotZ(q[3], dip ? dip.yaws[2 + s] : turn).slerp(q[0], w).slerp(rotZ(q[4], grab ? turn - 4 * G : 0), k);
      c[KS.hp[s]] = sunk < 1 ? lerp(-3, sp!.hp, sunk) : rim ? track(u, [0, rim.hp, rel + 0.05, 30, lnd - 0.04, -12, lnd, -32, lnd + 0.12, -40, lnd + 0.3, -10, end, -3]) : track(u, [
        ...(run ? [0, 14, 0.04, 26, 0.14, 6] : sp ? [0, sp.hp, rel + 0.05, 28, rel + 0.16, 6] : [0, -3, Math.max(0.01, rel - 0.12), -14, rel - 0.02, 6, rel + 0.04, 28, rel + 0.16, 6]),
        grab ? lnd - 0.02 : lnd - 0.05,
        grab ? -58 : -12,
        lnd,
        grab ? -58 : -10,
        lnd + 0.1,
        -26 - 10 * hard,
        lnd + 0.4,
        -8,
        end,
        -3,
      ]);
      c[KS.fclaw[s]] = grab ? smooth(lnd - 0.12, lnd - 0.02, u) : 0.4 * bump(u, lnd, 0.12) + 0.8 * up * bump(u, lnd, 0.16);
      c[KS.elb[s]] = 8 * bump(u, lnd + 0.1, 0.16);
      if (this.wallKick) this.sweep(F, q[3], s, c, (u - t1) / T_);
      if (sp) {
        // 手を離すときは、縁から外れるまで下ろさない
        if (sp.kind === 'drop') F.z = Math.max(F.z, sp.top + 0.055 - 70 * Math.max(0, u - 0.05) ** 2);
        this.guard(F, sp, this.F.z + this.dip(q[3]));
        if (rim && u < lnd) {
          const around = smooth(PL.z, PL.z + 0.035, F.z) + smooth(lnd - 0.055, lnd - 0.025, u);
          F.y = Math.max(F.y, F.x * rim.skew - rim.wall + 0.065 - 0.33 * around);
        }
      }
      if (rim) this.stepIn(F, q[3], rim, s);
      else if (!run && !grab) {
        const fast = sp ? smooth(1.6, 3.6, -vy) : 0,
          // 前足で踏みとどまってから踏み替える。勢いがあれば、すぐに次の 1 歩を出す
          brace = lerp(lerp(0.12, 0.32, clamp((hard - 0.6) / 0.6)), 0.075, fast),
          t = lower ? t2 + (s ? RIGHT_STEP : LEFT_STEP) : lnd + brace + (s ? lerp(0.085, 0.05, fast) : 0),
          x = clamp((u - t) / (lower ? STEP_TIME : lerp(0.2, 0.16, fast))),
          y = x * x * (3 - 2 * x),
          up_ = Math.sin(Math.PI * x) ** 2;
        if (u > t) {
          F.set(lerp(PL.x, std[sF], y), lerp(PL.y, std[sF + 1] - this.travel, y), PL.z + 0.03 * up_);
          euler(q[3], 40 * up_);
        }
      }
      this.overEdge(F, this.F.z, w, lower ? this.dip(q[3]) : 0);
      F.toArray(c, sF);
      q[3].toArray(c, KS.f_q[s]);
      c[KS.splay[s]] = 11 * bump(u, lnd + 0.03, 0.16) * hard;
      c[KS.clz[s]] = 0.018 * bump(u, lnd + 0.09, 0.17) * hard;
      // 後足：つま先で最後まで押し、宙で引き付け、前足の近くへ着く
      const rb = sp || lower ? t1 - 0.004 + (s ? 0.004 : 0) : t1 - 0.024 + (s ? 0.012 : 0),
        lb = t2 + (rim ? HAUL : grab ? 9 : run ? 0.1 : lower ? 0.15 + 0.04 * this.low : 0.115) + (s ? 0 : 0.02),
        fold = rim ? smooth(t1 + 0.025, t2 + 0.12, u) : sp ? smooth(t1 + 0.06, t1 + clamp(T_ * 0.62, 0.2, 0.36), u) : smooth(t1 + 0.04, t1 + Math.min(0.26, T_ * 0.75), u);
      if (lower) {
        // 手に重みが乗るまで後ろ脚を残す。腰が落ち始めてから膝を胸の下へ運ぶ。
        const swing = smooth(t2 - 0.035, lb - 0.01, u);
        A.set((this.hip.x + 0.02) * G, this.hip.y, this.hip.z).applyQuaternion(T.qp).add(T.pel);
        A.y += lerp(0.078, -0.04, swing);
        A.z -= lerp(0.152, 0.20, swing);
        euler(q[0], lerp(30, 6, swing));
      } else {
        if (sp && sp.kind !== 'drop') {
          // 踏み切りで伸びきった脚は、離れるとすぐに力が抜けて、股から少し前へ戻る
          const r = lerp(10, 21, this.steep) * RAD * smooth(t1 - 0.01, t1 + 0.05, u),
            { y, z } = this.trail;
          this.air_(A, this.hip, s, T.pel, T.qp, 0.018, y * Math.cos(r) + z * Math.sin(r), z * Math.cos(r) - y * Math.sin(r));
        } else this.air_(A, this.hip, s, T.pel, T.qp, 0.012, 0.14, -0.205);
        if (rim) {
          B.set((this.hip.x + 0.052) * G, this.hip.y, this.hip.z).applyQuaternion(T.qp).add(T.pel);
          B.y -= 0.045;
          B.z -= 0.17;
        } else if (grab) this.air_(B, this.hip, s, T.pel, T.qp, 0.022, s ? 0.075 : 0.045, -0.2);
        else this.air_(B, this.hip, s, T.pel, T.qp, 0.012 + 0.012 * k_, sp?.kind === 'leap' ? lerp(-0.1, 0.03, k_ * this.near) : -0.1, -0.212 + 0.02 * up);
        A.lerp(B, fold);
        euler(q[0], sp && sp.kind !== 'drop' ? 0.56 * this.arch - this.off : 58)
          .premultiply(T.qp)
          .slerp(rim ? euler(q[1], -15) : q[1].copy(T.qp).multiply(rotX(q[2], 8 + 30 * up)), fold);
      }
      const gap = run ? 0.1 : lower ? 0.245 : 0.236 + (sp ? (this.glide + 0.22) * (this.glide > -0.22 ? 1 : 0.5) : 0),
        PH = B.set((this.B.x + 0.008) * G, PL.y + gap + o * (s ? 0.5 : 1), shut + this.B.z),
        wb = smooth(rb, rb + (this.wallKick ? 0.022 : sp ? 0.035 : lower ? 0.075 : 0.11), u),
        kb = rim ? smooth(lb - 0.11, lb, u) : clamp((u - lb + 0.1) / 0.1) ** 2,
        P0 = v[5];
      if (rim) this.onTop(PH, rim, BACK_INSET - o);
      if (sp) P0.copy(sp.feet[s]);
      else if (dip) P0.copy(dip.feet[s]);
      else P0.fromArray(std, sB);
      if (run) P0.y = m.y - 0.02 + (s ? 0.05 : 0);
      P0.lerp(A, wb).lerp(PH, kb);
      if (!rim && u > t1 + 0.1 && u < lb) P0.z = Math.max(P0.z, lerp(-9, PH.z + 0.012 * (1 - kb), smooth(k_ > 0.5 ? t2 - 0.12 : t1 + T_ * (0.35 + 0.3 * up), lb - 0.06, u)));
      if (sp?.kind === 'wall') this.paw(P0, q[0], s, sp, u, -0.27, 0.05);
      rotZ(q[3], dip ? dip.yaws[s] : turn).slerp(q[0], wb).slerp(q[4].identity(), kb);
      // 下を向いた指が、床や台に入らない高さで着く
      const tip = this.dip(q[3]);
      if (rim) P0.z += (tip + 0.05) * bump(u, lb - 0.055, 0.055);
      else if (!run && !grab && u > t2 - 0.1 && u < lb + 0.05) P0.z = Math.max(P0.z, PH.z + tip);
      if (sp) this.guard(P0, sp, this.B.z + tip);
      if (!run && !grab) {
        const fast = sp ? smooth(1.6, 3.6, -vy) : 0,
          t = rim ? t2 + (s ? 0.31 : 0.395) : lb + lerp(0.33, 0.16, fast) + (s ? 0 : 0.17),
          x = clamp((u - t) / (lower ? 0.17 : 0.22)),
          y = x * x * (3 - 2 * x),
          up_ = Math.sin(Math.PI * x) ** 2;
        if (u > t) {
          P0.set(lerp(PH.x, std[sB], y), lerp(PH.y, std[sB + 1] - this.travel, y), PH.z + 0.018 * up_);
          euler(q[3], 24 * up_);
        }
      }
      this.overEdge(P0, this.B.z, wb, tip);
      const rest = std[KS.mp[s]];
      c[KS.mp[s]] = lower ? track(u, [0, rest, t0, -24, t1, 22, t1 + 0.11, -4, lb, -12, lb + 0.08, -21, end, rest]) : sunk < 1 ? lerp(rest, sp!.mp, sunk) : track(
        u,
        push || u < 0
          ? [0, this.heel(u)]
          : run
          ? [0, 4, t1, 36, t1 + 0.2, -6, lb - 0.03, -12, lb + 0.1, -14]
          : [
              ...(sp ? [t1, 27 + this.lean * 0.6, t1 + 0.04, 35 + this.lean * 0.6] : [0, rest, low0 * 0.9, -32, Math.max(low0 * 0.95, t0 - 0.02), -30, t1 - 0.03, 32, t1 + 0.02, 38]),
              t1 + Math.min(0.2, T_ * 0.7),
              -6,
              lb - 0.03,
              -12,
              lb + 0.1,
              -26,
              lb + 0.46,
              -6,
              end - 0.05,
              rest,
            ],
      );
      c[KS.tcu[s]] = 16 * bump(u, t1 + 0.05, 0.14) * (lower ? wb : 1);
      c[KS.knee[s]] = (sp ? (dip?.knee ?? 18) * sunk * (1 - smooth(0, t1, u)) : 6 * bump(u, low0, low0)) + 8 * bump(u, lb + 0.12, 0.2);
      if (rim) {
        const tuck = bump(u, lb - 0.065, 0.12);
        c[KS.knee[s]] += 26 * tuck;
        c[KS.mp[s]] -= 32 * tuck;
      }
      if (this.wallKick) this.kick(P0, q[3], s, c, (u - t1) / T_);
      P0.toArray(c, sB);
      q[3].toArray(c, KS.b_q[s]);
      const eye = (sp ? sunk : smooth(0.05, 0.3, u)) * (1 - smooth(t2 + 0.3, end - 0.2, u));
      c[KS.ear[s]] = 4 * eye - 12 * bump(u, mid, T_);
      c[KS.ear[s] + 1] = -6 * eye;
      c[KS.wsk[s]] = 14 * eye + 10 * bump(u, t2, 0.25);
      c[KS.brow[s]] = 0.3 * eye;
      c[KS.blink[s]] = 0.7 * bump(u, t2 + 0.06, 0.09);
    }
    c[K.eye + 1] = -5 * bump(u, 0.3, 0.25) + 9 * bump(u, t2 - 0.05, 0.25);
    c[K.br] = 0.7 * smooth(0.1, 0.5, u + pre) * (1 - smooth(t2, t2 + 0.2, u)) + 0.4 * bump(u, t2 + 0.55, 0.35);
    c[K.pup] = 0.34 + 0.2 * smooth(0, 0.3, u + pre) * (1 - smooth(t2, end, u));
    c[K.root_p + 1] = com.y - m.y;
    // 根元は体の下に置く。着くときに、着く面の高さになる
    c[K.root_p + 2] = sp && (u < t2 || grab || rim) ? Math.max(Math.min(0, plan.rise), com.z - m.z + (rim ? 0.016 : 0.018)) : plan.rise * smooth(t1, t2, u);
    c[K.ground] = u < t1 - (sp || lower ? 0 : 0.025) || u > t2 + (sp?.kind === 'climb' ? 9 : lower || rim ? 0 : 0.03) ? 1 : 0;
    return u < end;
  }
}
