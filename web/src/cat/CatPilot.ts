/** 舵取り：入力・決まった場所への用事・ひとり歩き・跳び先から、進みたい向きと速さを決める。長さは作業寸法。 */
import { Vector3 } from 'three';
import type { World } from './types.ts';
import { BRAKE, type Drive } from './CatController.ts';
import { CLIMB, DROP, type Foot, type Terrain } from './CatFootIK.ts';
import type { Face } from './CatFacialAnimation.ts';
import type { Locomotion } from './CatLocomotion.ts';
import { dipping, DOWN, GRAVITY, HOP, runway } from './CatJump.ts';
import { RAD, clamp, frac, lerp, smooth, wrap } from './CatMath.ts';

type Spot = World['spots'][number];
/** 決まった場所まで歩いて向きをそろえ、着いたら then を行う */
interface Errand {
  x: number;
  y: number;
  yaw: number;
  then: () => void;
  time: number;
  near: number;
  /** 通り道。向きをそろえずに、次へ進む */ pass?: boolean;
  /** 物のすぐ脇へ寄る。壁とみなして止まったり、よけたりしない */ brush?: boolean;
}
/** 跳び先。short = 届かないので、途中まで跳んで見せる */
interface Leap {
  x: number;
  y: number;
  z: number;
  wait: number;
  age: number;
  short: boolean;
  /** 走っていても、いったん止まってから跳ぶ */ halt?: boolean;
  /** 決まった台ではなく、踏み切った所から前へ */ free?: boolean;
  /** 自分で跳ぶとき。止まって狙いを定め、台へなら尻を振る */ calm?: boolean;
}
export interface Launch {
  /** 立ち位置からの距離と高低差 */
  dist: number;
  rise: number;
  /** 助走の速さ。0 なら、沈んで後足をそろえてから */
  run: number;
  /** 跳ぶ向き（度） */
  yaw: number;
  reach: boolean;
  calm: boolean;
}

/** 降りる間の後足のつま先: 重心より遅れる距離と、立つときの重心の高さを引いた床からの高さ */
const TRAIL = 0.15,
  TUCK = 0.1;
/** 高さの差 rise へ降りるときに、踏み切ってよい距離。これより遠ければ、縁へ歩み寄ってから踏み切る */
const reaching = (rise: number) => 1.5 + 0.4 * Math.max(0, -rise);
/** 縁の手前で立ち止まる、根元から縁までの距離 */
export const EDGE = 0.36;
/** 止まらずに踏み切れる速さと、しゃがみながら向き直れる角度 */
const PACE = 3.2,
  TURN = 25;
/** 調べた先の地面の高さ（いちばん新しい 16 点） */
const PAST = new Float64Array(16);

export class Pilot {
  /** 世界の 1m に対する作業寸法（子猫では小さくなる） */
  unit = 1;
  readonly user = { yaw: null as number | null, speed: 0, stalk: false };
  /** 溜めるために、その場で止まる */ still = false;
  leap: Leap | null = null;
  errand: Errand | null = null;
  auto: { turn: number; speed: number; reach: number } | null = null;
  private home = [0, 0];
  private back = false;
  private avoid = 0;
  private side = 1;
  /** 縁へ向かって押し続けている秒数と、縁までの距離、降りる先 */ private ledge = 0;
  private rim = 9;
  private below: Leap | null = null;
  private tmp = new Vector3();
  private ball = { x: 0, y: 0, z: 0 };
  constructor(
    private drive: Drive,
    private loco: Locomotion,
    private feet: readonly Foot[],
    private terrain: Terrain,
    private world: World,
    private face: Face,
  ) {}
  /** 何も頼まれていない */
  get idle() {
    return !this.leap && !this.errand && !this.auto && this.user.speed === 0;
  }
  /** 用事をすべて取り消す */
  clear() {
    this.leap = this.errand = this.auto = null;
    this.user.speed = 0;
    this.user.yaw = null;
    this.back = false;
    this.avoid = this.ledge = 0;
  }
  /** ひとりで歩き続ける（speed は実寸 m/s、turn は 0 なら進む、reach は離れてよい距離 m） */
  stroll(turn: number, speed: number, reach: number) {
    this.clear();
    this.auto = { turn, speed, reach };
    this.home = [this.drive.s[0], this.drive.s[1]];
  }
  /** 場所 k の正面、away だけ離れた所 */
  front(k: Spot, away: number) {
    const u = this.unit;
    return { x: k.x / u + k.nx * away, y: -k.z / u - k.nz * away, yaw: Math.atan2(-k.nx, -k.nz) / RAD };
  }
  /** 用事の場所 to まで歩く。途中に器があれば、dx, dy の側（正面）へ回り込んでから近づく */
  approach(to: { x: number; y: number; yaw: number }, dx: number, dy: number, then: () => void, brush = false): void {
    const s = this.drive.s,
      u = this.unit,
      late = (x: number, y: number) => -Math.hypot(x - s[0], y - s[1]) * 2,
      clear = (x: number, y: number) =>
        !this.world.spots.some((k) => {
          if (k.kind !== 'food' && k.kind !== 'water') return false;
          const ax = k.x / u - s[0],
            ay = -k.z / u - s[1],
            lx = x - s[0],
            ly = y - s[1],
            t = clamp((ax * lx + ay * ly) / Math.max(lx * lx + ly * ly, 1e-6));
          return Math.hypot(ax - lx * t, ay - ly * t) < 0.3 && t < 0.98 && Math.hypot(ax, ay) > 0.2;
        });
    this.errand = { ...to, near: brush ? 0.14 : 0.05, time: late(to.x, to.y), then, brush }; // 物の脇では、残りの数 cm を足の踏み替えで合わせる
    if (clear(to.x, to.y)) return;
    // 正面の少し手前、それも塞がっていれば、左右へ外れた所を通る
    for (const [f, side] of [[0.35, 0], [0.3, 0.7], [0.3, -0.7], [-0.4, 0.95], [-0.4, -0.95]] as const) {
      const x = to.x + dx * f - dy * side,
        y = to.y + dy * f + dx * side;
      if (!clear(x, y)) continue;
      this.errand = { x, y, yaw: Math.atan2(to.x - x, y - to.y) / RAD, near: 0.16, time: late(x, y), pass: true, then: () => this.approach(to, dx, dy, then, brush) };
      return;
    }
  }
  /** 近くの、平らで何もない所まで気ままに歩く。場所が無ければ false */
  wander(range: (a: number, b: number) => number, then: () => void) {
    const s = this.drive.s,
      z = this.loco.ground,
      u = this.unit,
      b = this.ball,
      f = { z: 0, n: this.tmp };
    for (let i = 0; i < 6; i++) {
      // 離れすぎたら、来たほうへ戻る向きを選ぶ
      const home = Math.hypot(s[0], s[1]) * u > 3 ? Math.atan2(-s[0], s[1]) / RAD : null,
        yaw = home === null ? s[2] + range(-120, 120) : home + range(-50, 50),
        far = range(1.4, 5),
        x = Math.sin(yaw * RAD),
        y = -Math.cos(yaw * RAD);
      let clear = true;
      for (let d = 0.2; clear && d < far + 0.6; d += 0.2) {
        const px = s[0] + x * d,
          py = s[1] + y * d;
        Object.assign(b, { x: px * u, y: (z + 0.3) * u, z: -py * u });
        clear = this.terrain.probe(px, py, z + 0.3, f) && Math.abs(f.z - z) < 0.02 && !this.world.collide(b, 0.2 * u);
      }
      if (!clear) continue;
      this.errand = { x: s[0] + x * far, y: s[1] + y * far, yaw: yaw + range(-50, 50), near: 0.12, time: -far * 2, then };
      return true;
    }
    return false;
  }
  /** 着地点。すぐには跳ばず、走りだしてから探すとき */
  leapLater(seconds: number) {
    this.leap = { x: 0, y: 0, z: 0, wait: -seconds, age: 0, short: true };
  }
  /** 立ったまますぐに跳べれば、その踏み切り。向き直しや間合いが要れば、跳び先だけを決めて null。目の前が壁で、前へ跳ぶ所が無ければ 'wall' */
  hop(): Launch | 'wall' | null {
    const s = this.drive.s,
      t = this.seek();
    if (!t) return null;
    const d = Math.hypot(t.x - s[0], t.y - s[1]);
    if (t.halt && d < 0.5) return 'wall';
    if (this.ready(t)) return this.takeoff(t, d, 0);
    this.leap = t;
    return null;
  }
  /** いちばん近い、その種類の場所（爪とぎ・登れる所・器・トイレ） */
  nearest(kind: Spot['kind'], max: number) {
    const u = this.unit,
      s = this.drive.s;
    let best = max,
      out: World['spots'][number] | null = null;
    for (const k of this.world.spots)
      if (k.kind === kind) {
        const d = Math.hypot(k.x / u - s[0], -k.z / u - s[1]);
        if (d < best) {
          best = d;
          out = k;
        }
      }
    return out;
  }
  /** 着地点を確かめる */
  landing(x: number, y: number, z?: number): Leap | null {
    const f = { z: 0, n: this.tmp };
    if (!this.terrain.probe(x, y, z === undefined ? this.loco.ground + 2 : z + 0.12, f)) return null;
    return { x, y, z: f.z, wait: 0, age: 0, short: false };
  }
  /** 前にある台、足もとの段差、何もなければその場から前へ。down = 台は探さず、縁から降りる */
  seek(down = false): Leap | null {
    const s = this.drive.s,
      z0 = this.loco.ground,
      yaw = this.user.yaw ?? s[2],
      run = s[3] > 2.2,
      ahead = down ? null : this.perch(yaw, run ? 24 : 50, run ? 4.6 : 3.4); // 走りながら跳ぶときは、ほぼ正面の台だけを、遠くから狙う
    if (ahead) return ahead;
    // まっすぐ降りられなければ、向きを少しずつ変えて探す（斜めに縁へ出たときなど）
    let shut = down;
    for (const graze of [false, true])
      for (const side of down ? [0, 35, -35, 70, -70] : [0]) {
        const l = this.brink(yaw + side, run, graze);
        if (l) return l;
        shut ||= l === null;
      }
    if (shut) return null;
    const fx = Math.sin(yaw * RAD),
      fy = -Math.cos(yaw * RAD),
      far = run ? 0.3 + s[3] * 0.34 : 1.05 + runway(s[3], 0.2),
      u = this.unit;
    // 途中に壁があれば、その手前まで。走っていたら、止まって近くの台へ跳ぶ
    const b = this.ball;
    for (let d = 0.5; d < far + (run ? 1.5 + (s[3] * s[3]) / (2 * BRAKE) : 0.5); d += 0.1) {
      b.x = (s[0] + fx * d) * u;
      b.z = -(s[1] + fy * d) * u;
      b.y = (z0 + 0.42) * u;
      if (!this.world.collide(b, 0.1 * u)) continue;
      const side = run ? this.perch(yaw, 50, 5.5) : null,
        e = clamp(d - 0.66, 0.05, 1.05),
        to = side ?? this.landing(s[0] + fx * e, s[1] + fy * e, z0 + 0.2);
      if (to) to.halt = true;
      return to;
    }
    const to = this.landing(s[0] + fx * far, s[1] + fy * far, z0 + 0.2);
    if (to) to.free = true;
    return to;
  }
  /** yaw の先が切れ落ちていれば、降りる先。降りた体の入る場所が無ければ null、段差が無ければ undefined。graze なら、足が途中の段をかすめる所でもよい */
  private brink(yaw: number, run: boolean, graze: boolean): Leap | null | undefined {
    const s = this.drive.s,
      z0 = this.loco.ground,
      fx = Math.sin(yaw * RAD),
      fy = -Math.cos(yaw * RAD),
      f = { z: 0, n: this.tmp };
    for (let d = 0.4; d < 1.5; d += 0.1)
      if (this.terrain.probe(s[0] + fx * d, s[1] + fy * d, z0 + 0.1, f) && f.z < z0 - 0.15) {
        // 縁を越えるまでに、隣の高い物の横腹へ当たらないか
        for (let q = 0.3; q < d + 0.4; q += 0.1) if (this.terrain.push(this.tmp.set(s[0] + fx * q, s[1] + fy * q, z0 + 0.34), 0.12)) return null;
        let near = d - 0.1,
          lip = d;
        for (let i = 0; i < 4; i++) {
          const m = (near + lip) / 2;
          if (this.terrain.probe(s[0] + fx * m, s[1] + fy * m, z0 + 0.1, f) && f.z < z0 - 0.15) lip = m;
          else near = m;
        }
        this.terrain.probe(s[0] + fx * d, s[1] + fy * d, z0 + 0.1, f);
        // 高い所ほど、腰が縁に触れないよう先へ降りる
        const hips = (z: number) => 0.38 + 0.34 * Math.min(2.4, z0 - z),
          least = run ? 0.3 + s[3] * 0.34 : 0.7,
          first = Math.max(least, d + hips(f.z));
        // 途中の段に四つ足が収まらなければ、少し手前か、先へずらして、その段を越えた所へ降りる。
        // 平らな所が無ければ、1 歩で登れる差まで許す
        for (const slack of [0.03, CLIMB])
          for (let k = 0; k < 30; k++) {
            const e = first + (k < 7 ? -0.018 * k : 0.06 * (k - 6)),
              x = s[0] + fx * e,
              y = s[1] + fy * e;
            if (e < least || !this.terrain.probe(x, y, z0, f)) continue;
            const z = f.z;
            if (e < lip + hips(z) - 0.02 || e > reaching(z - z0) + d - EDGE) continue;
            if (this.terrain.room(x, y, z, yaw, slack) && this.clears(yaw, d, e, z, !graze)) return { x, y, z, wait: 0, age: 0, short: false };
          }
        return null;
      }
    return undefined;
  }
  /** 縁（d 先）を越えて e 先の高さ z へ降りる間、胴が横の物に触れないか。toes なら、遅れて付いてくる後足のつま先が、途中の段に触れないかも調べる */
  private clears(yaw: number, d: number, e: number, z: number, toes: boolean): boolean {
    const s = this.drive.s,
      u = this.unit,
      b = this.ball,
      z0 = this.loco.ground,
      fx = Math.sin(yaw * RAD),
      fy = -Math.cos(yaw * RAD),
      f = { z: 0, n: this.tmp },
      // 重心が離れる所と着く所、宙にいる秒数（Jump と同じ放物線）
      from = clamp(Math.max(runway(s[3], dipping(z - z0)), e - reaching(z - z0)), 0, Math.max(0, d - EDGE)) + 0.17,
      to = e - 0.19,
      up = Math.sqrt(2 * GRAVITY * HOP),
      T = (up + Math.sqrt(2 * GRAVITY * (HOP + z0 - z))) / GRAVITY,
      fall = (q: number) => {
        const t = T * clamp((q - from) / (to - from));
        return z0 + up * t - (GRAVITY * t * t) / 2;
      };
    for (let q = d + 0.2; q < e + 0.6; q += 0.1) {
      Object.assign(b, { x: (s[0] + fx * q) * u, y: (fall(q) + 0.4) * u, z: -(s[1] + fy * q) * u });
      if (this.world.collide(b, 0.12 * u)) return false;
    }
    if (toes)
      for (let q = d; q < to; q += 0.04)
        if (this.terrain.probe(s[0] + fx * q, s[1] + fy * q, z0 - 0.1, f) && f.z > z + 0.02 && f.z > fall(q + TRAIL) + TUCK) return false;
    return true;
  }
  /** いまの場所から (x, y) までの、高さ z の道に物がないか。着く手前 short は調べない */
  open(x: number, y: number, z: number, short = 0): boolean {
    const s = this.drive.s,
      p = this.tmp,
      l = Math.hypot(x - s[0], y - s[1]);
    for (let d = 0.4; d < l - short; d += 0.12) if (this.terrain.push(p.set(s[0] + ((x - s[0]) * d) / l, s[1] + ((y - s[1]) * d) / l, z), 0.12)) return false;
    return true;
  }
  /** yaw から左右 wide 度までにある、far 以内で、いちばん跳びやすい台 */
  private perch(yaw: number, wide: number, far: number): Leap | null {
    const s = this.drive.s,
      u = this.unit;
    let best = 1.6,
      out: Leap | null = null;
    for (const k of this.world.spots)
      if (k.kind === 'perch' && !k.charge) {
        const x = k.x / u,
          y = -k.z / u,
          d = Math.hypot(x - s[0], y - s[1]),
          a = Math.abs(wrap(Math.atan2(x - s[0], -(y - s[1])) / RAD - yaw)),
          r = k.y / u - this.loco.ground,
          cost = a / 42 + (Math.max(0, d - 1) * 1.36) / far + Math.max(0, 0.8 - d);
        if (d > 0.35 && d < far && a < wide && r > -0.1 && cost < best && this.open(x, y, Math.max(this.loco.ground, k.y / u) + 0.36, 0.45)) {
          best = cost;
          out = { x, y, z: k.y / u, wait: 0, age: 0, short: r > 2 };
        }
      }
    return out;
  }

  /** 行きたい向きと速さを drive.cmd に書く。踏み切る瞬間だけ、跳び先を返す。seated = 座るなどの動作の最中 */
  steer(h: number, seated: boolean, jumping: boolean): Launch | null {
    const { drive: D, user } = this,
      s = D.s,
      c = D.cmd;
    c.yaw = null;
    c.speed = 0;
    c.stalk = false;
    const u = this.unit;
    if (this.still) c.yaw = null;
    else if (user.speed > 0) {
      c.yaw = user.yaw;
      c.speed = user.speed / u;
      c.stalk = user.stalk;
    } else if (this.auto) {
      const a = this.auto;
      if (a.turn) c.yaw = s[2] + a.turn;
      else {
        c.speed = a.speed / u;
        c.stalk = a.speed <= 0.3;
        const hx = this.home[0] - s[0],
          hy = this.home[1] - s[1];
        if (Math.hypot(hx, hy) > a.reach / u) this.back = true;
        else if (Math.hypot(hx, hy) < (a.reach * 0.75) / u) this.back = false;
        c.yaw = this.back ? s[2] + clamp(wrap(Math.atan2(hx, -hy) / RAD - s[2]), -26, 26) : s[2];
      }
    } else if (this.errand && !seated) {
      const e = this.errand,
        dx = e.x - s[0],
        dy = e.y - s[1],
        d = Math.hypot(dx, dy);
      e.time += h;
      if (e.pass && d < e.near + 0.1) {
        this.errand = null;
        e.then();
      } else if (d > e.near) {
        c.yaw = Math.atan2(dx, -dy) / RAD;
        const off = Math.abs(wrap(c.yaw - s[2]));
        c.speed = clamp(d * 2.4, 0.22, 0.8) * (off > 50 && d < 0.5 ? 0.2 : 1);
      } else {
        c.yaw = e.yaw;
        e.near = Math.max(e.near, 0.11);
        if (Math.abs(wrap(e.yaw - s[2])) < 3 && this.loco.moving < 0.08) {
          this.errand = null;
          e.then();
        }
      }
      if (e.time > 9) this.errand = null;
    }
    if (jumping) return null;
    const go = this.leap && !seated ? this.prepare(h, this.leap) : null;
    // 進む先を見て、止まる物の手前では自分の足で減速する。切れ落ちた縁を押し続けたら跳び降りる
    c.limit = this.rim = 99;
    if (c.speed > 0 && !seated && !(this.errand?.brush && user.speed === 0)) {
      const a = (c.yaw !== null && s[3] < 0.3 ? c.yaw : s[2]) * RAD,
        stop = this.scout(a);
      if (stop === 'ledge' && user.speed > 0 && !this.leap) this.descend(h);
      else if (stop !== 'ledge') this.ledge = 0;
      if (stop === 'wall' && user.speed === 0 && c.limit < 0.5) this.avoid = 0.7;
    } else this.ledge = 0;
    // 自分で歩いているときは、ぶつかる前に空いた側へ曲がってよける
    if (this.avoid > 0) {
      this.avoid -= h;
      c.yaw = s[2] + 80 * this.side;
    }
    return go;
  }
  /** 縁へ向かって押し続けている間：近づきながら下を見て、縁に着いたら、止まらずに降りる。高いほど、よく見てから */
  private descend(h: number) {
    if (this.ledge === 0) this.below = this.seek(true);
    this.ledge += h;
    const b = this.below;
    if (!b) {
      // 縁に斜めに近づいているなどで降りる先が無ければ、少しおいて探し直す
      if (this.ledge > 0.25) this.ledge = 0;
      return;
    }
    this.face.target.set(b.x, b.y, b.z);
    this.face.targetOn = true;
    const drop = this.loco.ground - b.z,
      v = this.drive.s[3];
    if (v > PACE || this.rim - EDGE - runway(v, dipping(-drop)) > 0.04 || this.ledge < lerp(0.12, 0.45, smooth(0.8, 3, drop))) return;
    this.ledge = 0;
    this.leap = this.seek(true);
  }
  /** 進む向き a（ラジアン）の先を、止まれる距離まで調べて、出してよい速さ c.limit を決める。止まる物があれば、その種類を返す */
  private scout(a: number): 'wall' | 'ledge' | null {
    const { drive: D, tmp } = this,
      s = D.s,
      c = D.cmd,
      b = this.ball,
      u = this.unit,
      x = Math.sin(a),
      y = -Math.cos(a),
      f = { z: this.loco.front, n: tmp },
      far = 0.5 + (s[3] * s[3]) / (2 * BRAKE) + s[3] * 0.25,
      // 気づいてから足で減速し始めるまでの遅れを見込む
      slow = (d: number, to: number) => (c.limit = Math.min(c.limit, Math.sqrt(to * to + 2 * BRAKE * Math.max(0, d - s[3] * 0.09))));
    let z = (PAST[0] = this.loco.front),
      n = 0,
      out: 'wall' | 'ledge' | null = null;
    for (let d = 0.1; d < far; d += 0.06) {
      const px = s[0] + x * d,
        py = s[1] + y * d;
      // 胸の先の球が当たる物は壁。段は足もとをたどって登る
      if (!this.terrain.probe(px, py, z + CLIMB, f) || f.z < z - DROP) {
        slow(d - EDGE, 0);
        this.rim = d;
        out = 'ledge';
        break;
      }
      // 1 歩の間に高さが 7cm より変わる階段では 1.2m/s、坂では 2.1m/s まで。低い段は走ったまま越える
      const step = Math.abs(f.z - z) > 0.03;
      z = f.z;
      PAST[++n & 15] = z;
      if (step && Math.abs(z - PAST[Math.max(0, n - 14) & 15]) > 0.12) slow(d - 0.5, 2);
      else if (f.n.z < 0.985) slow(d - 0.4, 3.6);
      const wx = px * u,
        wz = -py * u;
      Object.assign(b, { x: wx, y: (z + 0.335) * u, z: wz });
      if (d > 0.36 && this.world.collide(b, 0.13 * u)) {
        const dx = b.x - wx,
          dy = -(b.z - wz);
        if (-(dx * x + dy * y) > 0.6 * Math.hypot(dx, dy)) {
          if (this.avoid <= 0) this.side = x * dy - y * dx >= 0 ? 1 : -1;
          slow(d - 0.5, 0);
          out = 'wall';
          break;
        }
      }
    }
    if (c.limit < 0.05) c.limit = 0;
    return out;
  }

  /** 踏み切るまで：見る、向く、間合いを取る。走っているときは後足がそろう瞬間を待つ */
  private prepare(h: number, l: Leap): Launch | null {
    const D = this.drive,
      s = D.s,
      c = D.cmd;
    l.wait += h;
    if (l.wait < 0) return null;
    if (l.short && l.x === 0 && l.y === 0) {
      const t = this.seek();
      if (!t) {
        return (this.leap = null);
      }
      Object.assign(l, t, { wait: 0 });
    }
    const dx = l.x - s[0],
      dy = l.y - s[1],
      d = Math.hypot(dx, dy),
      yaw = Math.atan2(dx, -dy) / RAD,
      off = Math.abs(wrap(yaw - s[2]));
    if (this.user.yaw !== null && Math.abs(wrap(this.user.yaw - yaw)) > 100) return (this.leap = null); // 逆へ押されたらやめる
    this.face.target.set(l.x, l.y, l.z + 0.03);
    this.face.targetOn = true;
    // 走ったまま跳ぶのは、平らな所と低い段だけ。台へは、減速して沈んでから跳び乗る
    if (s[3] > 2.2 && off < 25 && !l.halt && l.z - this.loco.ground < 0.25) {
      c.yaw = yaw;
      c.speed = Math.max(c.speed, s[3]);
      const ph = frac(this.loco.phase);
      if (d < 0.75 + s[3] * 0.34 && ph > 0.02 && ph < 0.09 && (this.feet[0].planted || this.feet[1].planted)) {
        const now = l.free ? this.seek() : l; // 押してから進んだぶん、狙いを取り直す
        if (!now || now.halt || now.z - this.loco.ground > 0.25) this.leap = now;
        else return this.takeoff(now, Math.hypot(now.x - s[0], now.y - s[1]), s[3]);
      }
      if (l.wait > 2.5) this.leap = null;
      return null;
    }
    const rise = l.z - this.loco.ground,
      best = 0.95 + 0.25 * Math.max(0, rise),
      near = this.near(l) + (l.calm ? 0 : runway(s[3], dipping(rise)));
    l.age += h;
    if (d > near && c.limit === 0 && this.rim < 9 && !l.calm) {
      // 遠くの台を狙ったが、間が切れ落ちていて近づけない。その縁から降りる
      this.leap = this.seek(true);
      if (this.leap) return null;
    }
    if (l.age > 6 || (d > near && c.limit === 0 && d > 2.4)) return (this.leap = null);
    if (d > near && c.limit > 0) {
      c.yaw = yaw;
      c.speed = clamp((d - best) * 2.2, 0.3, l.calm ? 1.2 : 2);
      return null;
    }
    c.yaw = off > 4 ? yaw : null;
    c.speed = 0;
    return this.ready(l) ? this.takeoff(l, d, 0) : null;
  }
  /** 踏み切ってよい、着地点までの距離 */
  private near(l: Leap) {
    const rise = l.z - this.loco.ground;
    return l.short ? 9 : l.calm || rise < DOWN ? reaching(rise) : 1.85 + 0.4 * Math.max(0, -rise);
  }
  /** もう踏み切れるか。向きの残りと、いまの速さは、しゃがむ間に使いきる */
  private ready(l: Leap) {
    const s = this.drive.s,
      dx = l.x - s[0],
      dy = l.y - s[1],
      off = Math.abs(wrap(Math.atan2(dx, -dy) / RAD - s[2])),
      [f0, f1, f2, f3] = this.feet;
    if (l.calm) return off <= 6 && s[3] < 0.08 && l.wait > 0.2 && f0.planted && f1.planted && (f2.planted || f3.planted);
    const rise = l.z - this.loco.ground;
    return off <= TURN && s[3] < PACE && Math.hypot(dx, dy) <= this.near(l) + runway(s[3], dipping(rise)) && this.feet.some((f) => f.planted);
  }
  private takeoff(l: Leap, dist: number, run: number): Launch {
    const rise = l.z - this.loco.ground,
      s = this.drive.s;
    this.leap = null;
    this.ledge = 0;
    return { dist, rise, run, yaw: Math.atan2(l.x - s[0], s[1] - l.y) / RAD, reach: !l.short && rise < 1.95 && (run > 0 || dist < 3.2 + 0.4 * Math.max(0, -rise)), calm: !!l.calm };
  }
}
