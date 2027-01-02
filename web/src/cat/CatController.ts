/** 体の進み方：入力（向きと速さ）を、猫の加減速と旋回の限界の中で動く位置・向き・速さに変える。
 *  同じ式を先へ回して「少し先の自分」を求め、足の置き場所と体のうねりの先読みに使う。長さは作業寸法、角度は度、yaw 0 で -Y を向く。 */
import { RAD, clamp, lerp, smooth, wrap } from './CatMath.ts';

export interface Command {
  /** 進みたい向き。null = その場の向き */ yaw: number | null;
  speed: number;
  stalk: boolean;
  /** この先の壁・縁・段差のために、出してよい速さの上限 */ limit: number;
  /** 踏んでいる足に余裕があるか 0-1。足が追いつく速さまでしか回らない */ grip: number;
}
/** 止まる物の手前で使う減速（作業寸法 /s²。実寸 3.2m/s²） */
export const BRAKE = 5.5;
/** 走り出す前に後ろ脚へ体重を移す秒数。足を止める時間もこれに合わせる。 */
const RUN_CROUCH = 0.14;
const N = 21,
  DT = 0.032,
  HIST = 48;

/** 1 刻みの運動。s = [x, y, yaw, 速さ, 旋回の速さ, 加速度, ため(秒)]。push = 地面を押せている度合い 0-1（宙では加減速できない） */
function advance(s: Float64Array, c: Command, h: number, push: number) {
  const v = s[3],
    err = c.yaw === null ? 0 : wrap(c.yaw - s[2]),
    e = Math.abs(err),
    fast = smooth(2, 4.5, v);
  // 旋回の限界：遅いときは足の踏み替え、速いときは横向きの加速度で決まる
  const wMax = Math.min(lerp(160, 200, smooth(0, 0.8, v)), 15 / Math.max(v, 0.1) / RAD) * lerp(0.35, 1, c.grip),
    k = lerp(7, 8, fast);
  const wWant = clamp(err * k, -wMax, wMax),
    alpha = c.yaw === null ? 2800 : lerp(1300, 2000, smooth(0.3, 3, v));
  s[4] += clamp((wWant - s[4]) * 22 * h, -alpha * h, alpha * h);
  // 向きが大きく違ううちは速さを落とす。後ろへの入力は、減速して小さく回ってから出る
  let want = c.speed * lerp(1, lerp(0.45, 1, c.grip), smooth(8, 30, e) * (1 - fast));
  want = Math.min(want, lerp(c.speed, lerp(0.16, 0.5, smooth(1, 4, v)), smooth(28, 105, e)));
  want = Math.min(want, c.limit);
  const launch = want > 2.4 && v < 1.1;
  s[6] = launch ? s[6] + h : v > 1.1 ? (v > 2.6 || c.speed < 2.4 ? 9 : s[6]) : 0;
  if (launch && s[6] < RUN_CROUCH) want = Math.min(want, v);
  const hold = v > 1.6 ? lerp(0.07, 1, push) : 1,
    up = lerp(3.4, s[6] < 9 ? 20 : 13, smooth(1.2, 3, c.speed)) * hold,
    // キーを離したときや切り返しでは、足が着く間に強めに踏ん張る
    braking = c.speed < v ? 1 : smooth(30, 100, e),
    down = lerp(5.4, 18 + 4 * braking, smooth(0.8, 3, v)) * hold;
  // 止まる物の手前では、上限の下がり方に遅れないよう、先回りして踏ん張る
  const ahead = c.limit < c.speed && v > c.limit - 0.3 ? BRAKE * Math.min(1, v) : 0,
    aWant = clamp((want - v) * (want < v ? 14 : 10.5) - ahead, -down, up),
    jerk = lerp(65, 325 + 100 * braking, smooth(0.8, 3, Math.max(v, c.speed)));
  // 加速と減速が入れ替わったら、直前の蹴りを持ち越さずに次の力を立ち上げる
  if (s[5] * aWant < 0) s[5] = 0;
  s[5] += clamp(aWant - s[5], -jerk * h, jerk * h);
  s[3] = Math.max(0, v + s[5] * h);
  if (s[3] === 0 && s[5] < 0) s[5] = 0;
  const y = s[2] + (s[4] * h) / 2,
    a = y * RAD;
  s[0] += Math.sin(a) * s[3] * h;
  s[1] -= Math.cos(a) * s[3] * h;
  s[2] += s[4] * h;
}

export class Drive {
  readonly s = new Float64Array(7);
  readonly cmd: Command = { yaw: null, speed: 0, stalk: false, limit: 99, grip: 1 };
  private future = new Float64Array((N + 1) * 4);
  private past = new Float64Array(HIST * 4);
  private head = 0;
  private tmp = new Float64Array(7);
  /** at() の結果 */
  x = 0;
  y = 0;
  yaw = 0;
  v = 0;
  get crouchLeft() {
    return this.s[6] > 0 ? Math.max(0, RUN_CROUCH - this.s[6]) : 0;
  }
  reset(x: number, y: number, yaw: number) {
    this.s.fill(0);
    this.s[0] = x;
    this.s[1] = y;
    this.s[2] = yaw;
    this.cmd.yaw = null;
    this.cmd.speed = 0;
    this.cmd.limit = 99;
    this.cmd.grip = 1;
    for (let i = 0; i < HIST; i++) this.past.set([x, y, yaw, 0], i * 4);
    this.predict();
  }
  /** 押し戻しや置き直しで、根元だけをずらす */
  shift(dx: number, dy: number) {
    this.s[0] += dx;
    this.s[1] += dy;
    for (let i = 0; i < HIST; i++) {
      this.past[i * 4] += dx;
      this.past[i * 4 + 1] += dy;
    }
  }
  step(h: number, push = 1) {
    const o = this.head * 4,
      p = this.past,
      s = this.s;
    p[o] = s[0];
    p[o + 1] = s[1];
    p[o + 2] = s[2];
    p[o + 3] = s[3];
    this.head = (this.head + 1) % HIST;
    advance(s, this.cmd, h, push);
    this.predict();
  }
  private predict() {
    const t = this.tmp,
      f = this.future;
    t.set(this.s);
    for (let i = 0; i <= N; i++) {
      const o = i * 4;
      f[o] = t[0];
      f[o + 1] = t[1];
      f[o + 2] = t[2];
      f[o + 3] = t[3];
      advance(t, this.cmd, DT, 0.62); // 先のことは、宙と接地をならした押し方で見積もる
    }
  }
  /** いまから t 秒後（負なら前）の位置と向き。結果は this.x, y, yaw, v */
  at(t: number, tick = 1 / 120): this {
    let a: Float64Array, i: number, j: number, w: number;
    if (t >= 0) {
      const u = Math.min(t / DT, N - 1e-6),
        k = Math.floor(u);
      a = this.future;
      i = k * 4;
      j = i + 4;
      w = u - k;
    } else {
      const u = Math.min(-t / tick, HIST - 2),
        k = Math.floor(u);
      a = this.past;
      w = u - k;
      const n = (q: number) => ((this.head - q + HIST * 2) % HIST) * 4;
      if (k === 0) {
        this.x = lerp(this.s[0], a[n(1)], w);
        this.y = lerp(this.s[1], a[n(1) + 1], w);
        this.yaw = lerp(this.s[2], a[n(1) + 2], w);
        this.v = lerp(this.s[3], a[n(1) + 3], w);
        return this;
      }
      i = n(k);
      j = n(k + 1);
    }
    this.x = lerp(a[i], a[j], w);
    this.y = lerp(a[i + 1], a[j + 1], w);
    this.yaw = lerp(a[i + 2], a[j + 2], w);
    this.v = lerp(a[i + 3], a[j + 3], w);
    return this;
  }
}
