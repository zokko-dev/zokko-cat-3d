/** 顔と息：視線が先に跳び、頭が遅れて追う。瞬き・耳・ひげ・まぶた・瞳孔・呼吸は、主な動きと関係なくそれぞれの間隔で動く。 */
import { Quaternion, Vector3 } from 'three';
import type { Emotion, World } from './types.ts';
import { K, KS, SCALE, SIGN, type CatSolver, type Ctl } from './CatSkeleton.ts';
import { Dice, Follow, RAD, chase, clamp, frac, lerp, rotX, rotZ, sin, smooth, track, wrap } from './CatMath.ts';

/** 感情ごとの顔: 耳 [前へ, 外へ, 寝かせる]、ひげ、眉、下まぶた、瞳孔の足し分、目の細め方 */
const FACE: Record<Emotion, { ear: [number, number, number]; wsk: number; brow: number; lid: number; pupil: number; squint: number }> = {
  calm: { ear: [0, 0, 0], wsk: 0, brow: 0, lid: -0.12, pupil: 0, squint: 0 },
  happy: { ear: [2, 4, 0], wsk: 3, brow: 0.15, lid: 0.55, pupil: 0.02, squint: 0.05 },
  curious: { ear: [6, -10, 0], wsk: 15, brow: 0.3, lid: -0.16, pupil: 0.12, squint: 0 },
  alert: { ear: [4, -6, 2], wsk: 8, brow: 0.3, lid: -0.1, pupil: 0.16, squint: 0 },
  irritated: { ear: [-18, 34, 26], wsk: -11, brow: -0.5, lid: 0.2, pupil: 0.1, squint: 0.14 },
  hunting: { ear: [9, -12, 0], wsk: 19, brow: 0.2, lid: 0.05, pupil: 0.38, squint: 0 },
  startled: { ear: [-24, 30, 34], wsk: -14, brow: 0.5, lid: -0.2, pupil: 0.55, squint: -0.1 },
  sleepy: { ear: [-2, 9, 4], wsk: -4, brow: 0.05, lid: 0.6, pupil: -0.08, squint: 0.18 },
};
/** ゆっくりした瞬き [秒, 閉じ具合, …]：半分閉じるのを 2 回はさんでから 0.6 秒閉じ、ゆっくり開く */
const SLOW = [0, 0, 0.2, 0.5, 0.5, 0.1, 0.8, 0.1, 1.05, 0.58, 1.35, 0.15, 1.65, 0.15, 2.25, 1, 2.87, 1, 3.7, 0.35, 4.5, 0],
  SLOW_LEN = SLOW[SLOW.length - 2];
const _q = new Quaternion(),
  _r = new Quaternion(),
  _v = new Vector3(),
  _w = new Vector3();

export class Face {
  mood: Emotion = 'calm';
  /** 0 = 起きている, 1 = 眠っている */ drowse = 0;
  /** 運動の激しさ */ effort = 0;
  purr = 0;
  pupil = 0.34;
  lux = 800;
  /** 見る場所（作業空間）。null なら自分で選ぶ */ readonly target = new Vector3();
  targetOn = false;
  /** 人の目の位置 */ readonly viewer = new Vector3();
  viewerOn = false;
  /** 歩きながら目をやる物（世界の座標）と、1 作業寸法の実寸 */ spots: World['spots'] = [];
  unit = SCALE;
  /** 忍び寄っている度合い。獲物から目を離さない */ stalk = 0;
  breath = 0;
  private clock = 0;
  private quiet = 0;
  private nextBlink = 2;
  private blinkAt = -9;
  private blinkLen = 0.3;
  private blinkDepth = 1;
  private slow = 0;
  private gaze = [0, 0];
  private want = [0, 0];
  private head = [new Follow(), new Follow(), new Follow()];
  private nextGaze = 1;
  private goal = [0, 0];
  private onViewer = 0;
  /** 見回す残りの回数 */ private survey = 0;
  /** 歩きながらのちら見：次に始める時刻、始まりと終わり、向き、見ている物 */
  private glance = { next: 2, from: -9, end: -9, yaw: 0, pitch: 0, spot: null as World['spots'][number] | null, last: null as World['spots'][number] | null };
  /** 見つめている間の、目の小さな跳びと頭のゆらぎ */
  private jot = [0, 0];
  private nextJot = 0;
  private ears = [
    [0, 0, 0],
    [0, 0, 0],
  ];
  private earWant = [
    [0, 0],
    [0, 0],
  ];
  private nextEar = [1.5, 2.5];
  private flickAt = [-9, -9];
  private nextFlick = 5;
  private heard = new Vector3();
  private hearAt = -9;
  private hearLoud = 0;
  private phase = 0;
  private wsk = [new Follow(), new Follow()];
  private lift = new Follow();
  private m = { ear: [0, 0, 0], wsk: 0, brow: 0, lid: 0, pupil: 0, squint: 0 };
  private lastYaw = 0;
  private tiltSide = -1;
  private droop = 0;
  private droopNext = 3;
  private droopWant = 0;
  private neck: Vector3;
  private eyeZ: Vector3;
  constructor(
    S: CatSolver,
    private dice: Dice,
  ) {
    this.neck = S.H[S.id.neck_01].clone().sub(S.H[S.id.chest]);
    this.eyeZ = new Vector3().fromArray(S.rig.eye_c).setX(0).sub(S.H[S.id.head]);
  }
  hear(x: number, y: number, z: number, loud: number) {
    this.survey = 0;
    this.heard.set(x, y, z);
    this.hearAt = this.clock;
    this.hearLoud = loud;
  }
  get listening() {
    return this.clock < this.hearAt + 1.1 + this.hearLoud;
  }
  /** くつろいだゆっくりの瞬き */
  slowBlink() {
    this.blink(true);
  }
  private blink(slow: boolean) {
    const { dice } = this;
    this.slow = slow ? 1 : 0;
    this.blinkAt = this.clock;
    this.blinkLen = slow ? SLOW_LEN * dice.range(0.95, 1.15) : dice.range(0.2, 0.32);
    this.blinkDepth = !slow && dice.chance(0.12) ? 0.55 : 1;
    this.nextBlink = this.clock + this.blinkLen + (!slow && dice.chance(0.04) ? 0.08 : this.lull());
    this.took();
  }
  /** 次の瞬きまでの秒数。猫の瞬きは毎分 4 回ほどで、短い間も長い間もある。警戒しているときや狙うときは、もっと目を開けている */
  private lull() {
    const mean = this.mood === 'alert' || this.mood === 'hunting' || this.stalk > 0.5 ? 24 : 15;
    return clamp(mean * (0.35 - 0.65 * Math.log(1 - this.dice.next())), 1.5, mean * 3.5);
  }
  /** 何か所かを順に見回す */
  lookAround() {
    this.survey = 2 + Math.floor(this.dice.next() * 4);
    this.nextGaze = this.clock;
    this.onViewer = 0;
  }
  get surveying() {
    return this.survey > 0;
  }
  reset() {
    this.clock = this.quiet = this.onViewer = this.survey = this.nextJot = this.droopWant = this.breath = this.slow = 0;
    this.droopNext = 3;
    this.pupil = 0.34;
    this.jot.fill(0);
    Object.assign(this.m, { ear: [0, 0, 0], wsk: 0, brow: 0, lid: 0, pupil: 0, squint: 0 });
    this.lastYaw = 0;
    this.nextBlink = 2;
    this.blinkAt = this.hearAt = -9;
    this.flickAt = [-9, -9];
    this.nextGaze = 1;
    this.nextEar = [1.5, 2.5];
    this.nextFlick = 5;
    this.gaze = [0, 0];
    this.tiltSide = -1;
    this.want = [0, 0];
    this.goal = [0, 0];
    Object.assign(this.glance, { next: 2, from: -9, end: -9, spot: null, last: null });
    this.stalk = 0;
    for (const f of [...this.head, ...this.wsk, this.lift]) f.reset(0);
    this.effort = this.drowse = this.droop = this.purr = 0;
    this.ears = [
      [0, 0, 0],
      [0, 0, 0],
    ];
    this.earWant = [
      [0, 0],
      [0, 0],
    ];
    this.phase = 0;
    this.targetOn = false;
  }

  private ready(at: number, busy = true) {
    return this.clock >= at && (!busy || this.clock >= this.quiet);
  }
  private took() {
    this.quiet = this.clock + this.dice.range(0.12, 0.5);
  }
  /** 胸から見た、点 p の向き [左, 下] */
  private bearing(c: Ctl, p: Vector3, yaw: number, out: number[]) {
    _w.copy(this.eyeZ).applyQuaternion(_q.fromArray(c, K.hd_q));
    const x = p.x - c[K.hd_p] - _w.x,
      y = p.y - c[K.hd_p + 1] - _w.y,
      z = p.z - c[K.hd_p + 2] - _w.z;
    out[0] = wrap(Math.atan2(x, -y) / RAD - yaw);
    out[1] = -Math.atan2(z, Math.hypot(x, y)) / RAD;
  }
  private b = [0, 0];
  /** 見ている物の向きを glance へ */
  private sight(c: Ctl, k: World['spots'][number], yaw: number) {
    const g = this.glance,
      u = this.unit;
    this.bearing(c, _v.set(k.x / u, -k.z / u, k.y / u), yaw, this.b);
    g.yaw = clamp(this.b[0], -45, 45);
    g.pitch = clamp(this.b[1], -10, 12);
  }
  /** 歩きながら、短くよそへ目をやる。2m 以内の前にある物を先に選び、無ければ気まぐれに、たまに人を見る。耳が先に、目、頭の順に向く */
  private peek(c: Ctl, yaw: number, size: number) {
    const { dice, glance: g, unit: u } = this,
      near = this.spots.filter((k) => {
        if (k === g.last || Math.hypot(k.x / u - c[K.hd_p], -k.z / u - c[K.hd_p + 1]) * u > 2) return false;
        this.bearing(c, _v.set(k.x / u, -k.z / u, k.y / u), yaw, this.b);
        return Math.abs(this.b[0]) < 70;
      });
    g.spot = g.last = near.length ? near[Math.floor(dice.next() * near.length)] : null;
    g.from = this.clock;
    g.end = this.clock + 0.08 + dice.range(0.5, 1.2);
    g.next = g.end + dice.range(2.5, 7);
    if (g.spot) this.sight(c, g.spot, yaw);
    else {
      g.yaw = dice.range(18, 45) * (dice.chance(0.5) ? 1 : -1);
      g.pitch = dice.range(-10, 12);
      if (this.viewerOn && dice.chance(0.15)) {
        this.bearing(c, this.viewer, yaw, this.b);
        if (Math.abs(this.b[0]) < 70) {
          g.yaw = clamp(this.b[0], -45, 45);
          g.pitch = clamp(this.b[1], -10, 12);
        }
      }
    }
    for (const s of [0, 1]) {
      const b = g.yaw * SIGN[s] * size;
      this.earWant[s][0] = clamp(b * 0.6, -12, 40);
      this.earWant[s][1] = b > 0 ? 6 : 3;
      this.nextEar[s] = g.end + dice.range(0, 0.4);
    }
  }

  /** 制御値へ重ねる。life = 自分の判断で顔を動かしてよい度合い（毛づくろいなど顔を使う動作の間は下げる）, turn = 頭を回してよい度合い, lead = 進む向き */
  tick(h: number, c: Ctl, life: number, turn: number, speed: number, lead: number) {
    const { dice, m } = this,
      t = (this.clock += h),
      F = FACE[this.mood],
      k = chase(h, 0.13),
      awake = 1 - this.drowse,
      moving = speed > 0.12;
    for (let i = 0; i < 3; i++) m.ear[i] += (F.ear[i] - m.ear[i]) * k;
    m.wsk += (F.wsk - m.wsk) * k;
    m.brow += (F.brow - m.brow) * k;
    m.lid += (F.lid - m.lid) * k;
    m.pupil += (F.pupil - m.pupil) * k;
    m.squint += (F.squint - m.squint) * k;

    // 呼吸：安静時は毎分 24 回ほど、眠ると 16 回、走ったあとは速く深く、ゆっくり戻る
    this.effort += (clamp(speed / 5) - this.effort) * chase(h, speed > 1 ? 2.6 : 8);
    this.phase = frac(this.phase + h * lerp(lerp(0.4, 0.27, this.drowse), 1.9, this.effort));
    const p = this.phase,
      air = p < 0.42 ? smooth(0, 0.42, p) : 1 - smooth(0.42, 0.92, p),
      own = air * lerp(lerp(0.72, 0.95, this.drowse), 1.1, this.effort);
    this.breath = own;
    c[K.br] = lerp(c[K.br], own, life) + this.purr * 0.05 * sin(t * 25);
    c[K.che_p + 2] += 0.0017 * own * life;
    c[K.hd_p + 2] += 0.001 * own * life;

    // 瞬き。間隔は不規則で、くつろいでいるとゆっくり閉じる
    const relaxed = this.mood === 'calm' || this.mood === 'happy' || this.mood === 'sleepy';
    if (this.ready(this.nextBlink)) this.blink(relaxed && !moving && dice.chance(0.16));
    const blink = (lag: number) => {
      const u = (t - lag - this.blinkAt) / this.blinkLen;
      if (this.slow) return track(u * SLOW_LEN, SLOW);
      return u < 0 || u > 1 ? 0 : (u < 0.3 ? smooth(0, 0.3, u) : u < 0.42 ? 1 : 1 - smooth(0.42, 1, u)) * this.blinkDepth;
    };
    // 眠気：まぶたが少しずつ下がり、ときどきはっと戻る
    if (t > this.droopNext) {
      this.droopNext = t + dice.range(1.4, 5);
      this.droopWant = dice.range(0.25, 0.85);
    }
    this.droop += ((this.mood === 'sleepy' ? this.droopWant : 0) - this.droop) * chase(h, this.droopWant > this.droop ? 0.7 : 0.12);
    const shut = clamp(Math.max(this.drowse, this.droop * 0.6, m.squint, 0.2 * this.purr)),
      smile = Math.max(1.6 * this.purr, 1.6 * m.squint, 0.8 * this.droop) * awake; // くつろいだ細目は、下まぶたが丸く上がる

    // 視線：小さな跳躍で移り、頭はばねで遅れて追う。頭が向くぶん目は中央へ戻る
    const cy = this.chestYaw(c),
      listen = this.listening && this.hearLoud > 0.4 && t > this.hearAt + 0.2;
    let reach = turn * awake;
    if (t > this.nextJot) {
      this.nextJot = t + dice.range(0.3, 1.5);
      this.jot[0] = dice.range(-1, 1);
      this.jot[1] = dice.range(-0.6, 0.6);
    }
    const [was0, was1] = this.want,
      g = this.glance,
      ms = speed * this.unit,
      ahead = ms < 1.2 && Math.abs(lead) < 12 && this.stalk < 0.3 && this.mood !== 'hunting';
    if (this.targetOn || listen || !moving || !ahead) {
      g.end = Math.min(g.end, t);
      g.next = Math.max(g.next, t + 0.8);
    }
    const fixed = this.targetOn || listen || (this.onViewer > t && this.viewerOn);
    if (this.targetOn) {
      this.bearing(c, this.target, cy, this.b);
      this.want[0] = clamp(this.b[0], -95, 95);
      this.want[1] = clamp(this.b[1], -45, 50);
      this.goal[0] = this.want[0] * 0.82;
      this.goal[1] = this.want[1] * 0.7;
    } else if (listen) {
      this.bearing(c, this.heard, cy, this.b);
      this.want[0] = clamp(this.b[0], -90, 90);
      this.want[1] = clamp(this.b[1], -30, 35);
      const k = this.hearLoud > 0.7 ? 0.85 : 0.5;
      this.goal[0] = this.want[0] * k;
      this.goal[1] = this.want[1] * k * 0.7;
    } else if (moving || Math.abs(lead) > 12) {
      // 小走りでは振れを半分に。頭は 30 度までにし、残りは目と耳で見せる
      const size = lerp(1, 0.5, smooth(0.68, 0.85, ms));
      if (t > g.next) this.peek(c, cy, size);
      if (t < g.end) {
        if (g.spot) this.sight(c, g.spot, cy);
        if (t > g.from + 0.08) {
          this.want[0] = g.yaw * size;
          this.want[1] = g.pitch * size;
          this.nextGaze = t;
        }
        if (t > g.from + 0.18) {
          this.goal[0] = clamp(this.want[0] * 0.75, -30, 30);
          this.goal[1] = this.want[1] * 0.6;
        }
      } else if (this.ready(this.nextGaze, false)) {
        this.nextGaze = t + dice.range(0.4, 1.8);
        this.want[0] = lead + (dice.chance(0.2) ? dice.range(-16, 16) : dice.range(-3, 3));
        this.want[1] = dice.range(1, 9);
      }
      if (t >= g.end) {
        if (Math.abs(this.want[0] - lead) > 18) this.want[0] = lead;
        if (t > g.end + 0.1 || Math.abs(lead) > 12) {
          this.goal[0] = this.want[0] * 0.25 * (Math.abs(lead) > 12 ? 0 : 1);
          this.goal[1] = this.want[1] * 0.15;
        }
      }
    } else if (this.onViewer > t && this.viewerOn) {
      this.bearing(c, this.viewer, cy, this.b);
      if (Math.abs(this.b[0]) < 100) {
        this.want[0] = this.b[0];
        this.want[1] = this.b[1];
        this.goal[0] = clamp(this.b[0] * 0.8, -62, 62);
        this.goal[1] = clamp(this.b[1] * 0.7, -34, 30);
      }
    } else if (this.survey > 0) {
      if (t >= this.nextGaze) {
        if (--this.survey > 0) {
          const side = this.want[0] > 0 ? -1 : 1;
          this.nextGaze = t + dice.range(0.7, 2.6);
          this.want[0] = clamp((dice.chance(0.7) ? side : -side) * dice.range(16, 62), -62, 62);
          this.want[1] = dice.range(-20, 14);
          this.goal[0] = this.want[0] * dice.range(0.7, 0.95);
          this.goal[1] = this.want[1] * 0.8;
        }
      }
    } else if (this.ready(this.nextGaze)) {
      const wide = dice.chance(this.mood === 'alert' || this.mood === 'curious' ? 0.42 : 0.17);
      this.took();
      this.nextGaze = t + (wide ? dice.range(0.9, 3.8) : dice.range(0.3, 2.4));
      if (this.viewerOn && dice.chance(0.07)) {
        this.onViewer = t + dice.range(1.6, 5);
        if (relaxed && dice.chance(0.45)) this.nextBlink = t + 1.1;
      } else if (wide) {
        this.want[0] = clamp(this.goal[0] * 0.3 + dice.range(-44, 44), -58, 58);
        this.want[1] = dice.range(-12, 14);
        if (dice.chance(0.75)) {
          this.goal[0] = this.want[0] * dice.range(0.55, 0.95);
          this.goal[1] = this.want[1] * 0.7;
        }
      } else {
        this.want[0] = this.goal[0] + dice.range(-5, 5);
        this.want[1] = this.goal[1] + dice.range(-3, 3);
      }
    }
    // 視線を大きく移すときに合わせて瞬く。次の瞬きが近ければ、それを早める
    if (Math.hypot(this.want[0] - was0, this.want[1] - was1) > 15 && t > this.blinkAt + 3 && (t > this.nextBlink - 4 || dice.chance(0.06))) this.blink(false);
    reach *= life;
    // 足を止めて近くのものを見つめるとき、視線に少し遅れて首をかしげる。
    const curious = fixed && !moving && this.mood === 'curious';
    if (curious && Math.abs(this.goal[0]) > 5) this.tiltSide = -Math.sign(this.goal[0]);
    const tilt = curious ? this.tiltSide * (10 + 2 * sin(t * 0.35)) * reach * (1 - smooth(18, 50, Math.abs(this.goal[0]))) : 0;
    const drift = fixed ? 0.7 : 0.4,
      hx = this.head[0].step((this.goal[0] + drift * sin(t * 0.13) + 0.5 * drift * sin(t * 0.31 + 0.2)) * reach, h, 1.7, 0.9, 0.25),
      hy = this.head[1].step((this.goal[1] + 0.6 * drift * sin(t * 0.17 + 0.4)) * reach, h, 1.8, 0.9, 0.25),
      roll = this.head[2].step(clamp(-hx * 0.08, -5, 5) + tilt, h, 1.1, 0.8, 0),
      jump = chase(h, 0.011);
    this.gaze[0] += (this.want[0] + this.jot[0] - this.gaze[0]) * jump;
    this.gaze[1] += (this.want[1] + this.jot[1] - this.gaze[1]) * jump;
    if (reach > 0.001 && (Math.abs(hx) > 0.01 || Math.abs(hy) > 0.01 || Math.abs(roll) > 0.01)) this.turnHead(c, hx, hy, roll);
    const ex = clamp((this.gaze[0] - hx) * awake, -22, 22) * life,
      ey = clamp((this.gaze[1] - hy) * awake, -13, 15) * life;
    c[K.eye] = c[K.eye] * (1 - life) + ex;
    c[K.eye + 1] = c[K.eye + 1] * (1 - life) + ey;

    // 耳：左右別々。音のほうへは近い耳が先に回る
    const vy = wrap(cy + hx - this.lastYaw) / h;
    this.lastYaw = cy + hx;
    if (this.ready(this.nextFlick)) {
      this.flickAt[dice.chance(0.5) ? 1 : 0] = t;
      this.nextFlick = t + dice.range(5, 19);
      this.took();
    }
    for (let s = 0; s < 2; s++) {
      const G = SIGN[s],
        e = this.ears[s],
        w = this.earWant[s];
      if (this.listening) {
        this.bearing(c, this.heard, cy + hx, this.b);
        const near = this.b[0] * G >= 0;
        if (t > this.hearAt + (near ? 0.04 : 0.19)) {
          w[0] = clamp(this.b[0] * G * 0.55, -12, 58);
          w[1] = near ? 7 : 3;
        }
      } else if (this.ready(this.nextEar[s], false)) {
        this.nextEar[s] = t + dice.range(1.4, 7.5) * (this.mood === 'alert' || this.mood === 'curious' ? 0.5 : 1);
        w[0] = dice.chance(0.36) ? dice.range(10, 44) : dice.range(-6, 7);
        w[1] = dice.range(-4, 5);
      }
      const f = t - this.flickAt[s],
        flick = f < 0 || f > 0.34 ? 0 : 26 * Math.sin(f * TAU_FLICK) * (1 - f / 0.34),
        q = chase(h, 0.042),
        o = KS.ear[s],
        calm = lerp(1, 0.35, this.drowse);
      e[0] += (w[1] + m.ear[0] - e[0]) * q;
      e[1] += (w[0] * calm + m.ear[1] - e[1]) * q;
      e[2] += (m.ear[2] - e[2]) * q;
      c[o] += e[0] * life;
      c[o + 1] += (e[1] + flick) * Math.max(life, 0.3);
      c[o + 2] += e[2] * life;
      // ひげ：頭の振りに遅れて揺れ、息と興味で前後する
      const wsk = this.wsk[s].step(m.wsk + clamp(-vy * G * 0.05, -9, 9) + 1.4 * sin(t * 0.31 + s * 0.37) * sin(t * 0.173), h, 5.5, 0.35, 0),
        wo = KS.wsk[s];
      c[wo] += wsk * Math.max(life, 0.3);
      c[wo + 1] += (wsk * 0.22 + 0.6 * sin(p)) * life;
      const bl = Math.max(blink(s ? 0.013 : 0) * (life > 0.2 ? 1 : 0), shut * (life > 0.2 ? 1 : 0.4)) * (s && !this.drowse ? 0.985 : 1);
      c[KS.blink[s]] = Math.max(c[KS.blink[s]], bl);
      c[KS.lidl[s]] += (m.lid + 0.25 * this.slow * bl) * life + 0.5 * smile;
      c[KS.brow[s]] += (m.brow - 0.2 * bl) * life;
    }
    // 瞳孔：数 lux で開き切り、明るい室内では縦長の楕円、日なた（1 万 lux 以上）で細い縦線。縮むのは速く、開くのは遅い
    const open = clamp(1 - smooth(0.8, 4.6, Math.log10(Math.max(this.lux, 1))) + m.pupil + 0.016 * sin(t * 0.43) * sin(t * 0.29));
    this.pupil += (open - this.pupil) * chase(h, open < this.pupil ? 0.16 : 0.7);
    c[K.pup] = clamp(this.pupil + (c[K.pup] - 0.34) * (1 - life) * 0.6);
  }
  private chestYaw(c: Ctl) {
    _v.set(0, -1, 0).applyQuaternion(_q.fromArray(c, K.che_q));
    const l = Math.hypot(_v.x, _v.y);
    if (l < 0.35) _v.set(0, -1, 0).applyQuaternion(_q.fromArray(c, K.root_q));
    return Math.atan2(_v.x, -_v.y) / RAD;
  }
  /** 首の付け根を軸に頭を回す。大きく向くときは首も少し寄る */
  private turnHead(c: Ctl, yaw: number, pitch: number, roll: number) {
    const n = _w.copy(this.neck).applyQuaternion(_q.fromArray(c, K.che_q));
    n.x += c[K.che_p];
    n.y += c[K.che_p + 1];
    n.z += c[K.che_p + 2];
    _v.fromArray(c, K.hd_p)
      .sub(n)
      .applyQuaternion(rotZ(_r, yaw * 0.3));
    _v.z -= pitch * 0.0005;
    _v.add(n).toArray(c, K.hd_p);
    _q.fromArray(c, K.hd_q).premultiply(rotZ(_r, yaw)).multiply(rotX(_r, pitch));
    _r.set(0, Math.sin((roll * RAD) / 2), 0, Math.cos((roll * RAD) / 2));
    _q.multiply(_r).toArray(c, K.hd_q);
  }
}
const TAU_FLICK = (2 * Math.PI) / 0.17;
