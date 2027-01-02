/** クリップ（motion.json / motion.bin）の読み込みと再生。中身は骨の回転ではなく、姿勢ソルバーの制御値。 */
import { Quaternion, Vector3 } from 'three';
import { CTL_SIZE, K, KS, QUATS, SCALARS, channel, type Ctl, type Rig } from './CatSkeleton.ts';
import { type Gait, GAITS } from './CatLocomotion.ts';
import type { Mind } from './CatBehavior.ts';
import { once, unpack, type Squeezed } from './unpack.ts';
import { RAD, clamp, fromRotVec, rotZ, toRotVec } from './CatMath.ts';

interface ClipFile {
  frames: number;
  loop: boolean;
  base: number[];
  move: number[];
  span: number[];
  offset: number;
  pause?: number;
  again?: [number, number];
}
/** クリップの中の物の位置（作業寸法。猫の根元から、x が左、-y が前）。元は scripts/marks.py で、クリップもこの値で作られている */
export interface Marks {
  /** 器：中心の前後、外の半径、縁の高さ、中身の高さ */ bowl: { y: number; r: number; h: number; food: number; water: number };
  /** 砂の穴の中心の前後：掘る・砂をかけるとき、しゃがむとき */ sand: { dig: number; squat: number };
  /** 頬をこすりつける柱の中心と半径 */ rub: { x: number; y: number; r: number };
  /** 掴まる縁の前後と高さ、縁から見た左の前足 */ ledge: { y: number; z: number; hand: [x: number, y: number, z: number] };
}
interface MotionFile extends Squeezed {
  fps: number;
  channels: [string, number][];
  rig: Rig;
  gaits: Record<string, Gait>;
  poses: Record<string, number[]>;
  tailWalk: number[];
  marks: Marks;
  clips: Record<string, ClipFile>;
}

export class Clip {
  readonly loop: boolean;
  readonly seconds: number;
  readonly base: Ctl = new Float64Array(CTL_SIZE);
  /** 溜めている間、この時刻で止めておける（秒） */ readonly pause?: number;
  /** 続けるとき、[戻る時刻, 戻り始める時刻]。2 つの時刻の姿勢は同じ */ readonly again?: readonly [number, number];
  /** 動くチャンネル：出力の番号、幅、下限 */
  private to: Int32Array;
  private span: Float64Array;
  private lo: Float64Array;
  private data: Int16Array;
  private n: number;
  constructor(
    readonly name: string,
    f: ClipFile,
    map: Int32Array,
    bin: Int16Array,
    private fps: number,
  ) {
    this.loop = f.loop;
    this.pause = f.pause;
    this.again = f.again;
    this.n = f.frames;
    this.seconds = (f.frames - 1) / fps;
    map.forEach((o, i) => {
      if (o >= 0) this.base[o] = f.base[i];
    });
    this.to = Int32Array.from(f.move, (i) => map[i]);
    this.span = Float64Array.from(f.span);
    this.lo = Float64Array.from(f.move, (i) => f.base[i]);
    this.data = bin.subarray(f.offset, f.offset + f.move.length * f.frames);
  }
  private span_: [number, number] | null = null;
  /** 胴・頭・足が実際に動いている区間（秒）。急いで渡るときは、前後の止まっている間を飛ばす */
  get active(): [number, number] {
    if (this.span_) return this.span_;
    const a = new Float64Array(CTL_SIZE),
      b = new Float64Array(CTL_SIZE),
      far = (t: number, from: Ctl) => {
        this.sample(t, a);
        let d = 0;
        for (const o of [K.pel_p, K.che_p, ...KS.fp, ...KS.bp]) d = Math.max(d, Math.hypot(a[o] - from[o], a[o + 1] - from[o + 1], a[o + 2] - from[o + 2]));
        return d > 0.012;
      },
      end = this.seconds;
    let i = 0,
      j = end;
    for (this.sample(0, b); i < end && !far(i, b); ) i += 1 / 30;
    for (this.sample(end, b); j > i && !far(j, b); ) j -= 1 / 30;
    return (this.span_ = i < j ? [Math.max(0, i - 0.06), Math.min(end, j + 0.06)] : [0, end]);
  }
  /** t 秒の制御値。コマの間は Catmull-Rom で結ぶ（120Hz で見ても速さが折れない） */
  sample(t: number, out: Ctl): Ctl {
    const n = this.n,
      last = n - 1;
    let u = t * this.fps;
    u = this.loop ? ((u % last) + last) % last : clamp(u, 0, last);
    const i = Math.min(Math.floor(u), last - 1),
      w = u - i,
      a = this.loop ? (i || last) - 1 : Math.max(i - 1, 0),
      d = this.loop ? (i + 2 > last ? 1 : i + 2) : Math.min(i + 2, last);
    const w2 = w * w,
      w3 = w2 * w,
      ka = (-w3 + 2 * w2 - w) / 2,
      kb = (3 * w3 - 5 * w2 + 2) / 2,
      kc = (-3 * w3 + 4 * w2 + w) / 2,
      kd = (w3 - w2) / 2;
    out.set(this.base);
    for (let k = 0, o = 0; k < this.to.length; k++, o += n) {
      const x = this.data;
      out[this.to[k]] = this.lo[k] + this.span[k] * ((ka * x[o + a] + kb * x[o + i] + kc * x[o + i + 1] + kd * x[o + d] + 32768) / 65535);
    }
    for (const q of QUATS) {
      const l = Math.hypot(out[q], out[q + 1], out[q + 2], out[q + 3]) || 1;
      for (let j = 0; j < 4; j++) out[q + j] /= l;
    }
    return out;
  }
}

export interface Motion {
  rig: Rig;
  gaits: Gait[];
  std: Ctl;
  tailWalk: number[];
  marks: Marks;
  clips: Map<string, Clip>;
}
export function parseMotion(f: MotionFile, bin: ArrayBuffer): Motion {
  const map: number[] = [],
    data = new Int16Array(bin);
  for (const [name, n] of f.channels) {
    const o = channel(name);
    for (let i = 0; i < n; i++) map.push(o === undefined ? -1 : o + i);
  }
  const at = Int32Array.from(map),
    pose = (p: number[]) => {
      const c = new Float64Array(CTL_SIZE);
      at.forEach((o, i) => {
        if (o >= 0) c[o] = p[i];
      });
      return c;
    };
  return {
    rig: f.rig,
    gaits: GAITS.map((g) => f.gaits[g] ?? f.gaits.g),
    std: pose(f.poses.std),
    tailWalk: f.tailWalk,
    marks: f.marks,
    clips: new Map(Object.entries(f.clips).map(([k, c]) => [k, new Clip(k, c, at, data, f.fps)])),
  };
}
// 再生位置やブレンドは猫ごと。読み取り専用のクリップと歩容の表は読み込み中から共有する。
const motions = new Map<string, Promise<Motion>>();
export const loadMotion = (base: string): Promise<Motion> => once(motions, base, () => readMotion(base));
async function readMotion(base: string): Promise<Motion> {
  const get = async (n: string) => {
    const r = await fetch(base + n);
    if (!r.ok) throw new Error(`${n}: ${r.status}`);
    return r;
  };
  const [j, b] = await Promise.all([get('motion.json').then((r) => r.json() as Promise<MotionFile>), get('motion.bin').then((r) => r.arrayBuffer())]);
  return parseMotion(j, await unpack(b, j));
}

/** 世界での置き場所（作業寸法） */
export interface Anchor {
  x: number;
  y: number;
  z: number;
  yaw: number;
}
const _q = new Quaternion(),
  _r = new Quaternion(),
  _v = new Vector3(),
  _f = new Vector3(),
  _g = new Vector3(),
  TRUNK = [K.root_p, K.pel_p, K.che_p, K.hd_p],
  POINTS = [...TRUNK, ...KS.fp, ...KS.bp];
/** 根元基準の制御値を世界の a に置く */
export function place(c: Ctl, a: Anchor): Ctl {
  rotZ(_r, a.yaw);
  for (const o of POINTS) {
    _v.fromArray(c, o).applyQuaternion(_r);
    c[o] = _v.x + a.x;
    c[o + 1] = _v.y + a.y;
    c[o + 2] = _v.z + a.z;
  }
  for (const o of QUATS) _q.fromArray(c, o).premultiply(_r).toArray(c, o);
  return c;
}
/** place の逆：世界の点 p を、a に立って見た座標で表す */
export function toLocal(p: Readonly<{ x: number; y: number; z: number }>, a: Anchor, out = new Vector3()): Vector3 {
  const c = Math.cos(a.yaw * RAD),
    n = Math.sin(a.yaw * RAD);
  return out.set((p.x - a.x) * c + (p.y - a.y) * n, -(p.x - a.x) * n + (p.y - a.y) * c, p.z - a.z);
}

/** 足先の位置は FootKeeper と歩容が受け持つので、混ぜない */
const FEET = new Set([...KS.fp, ...KS.bp].flatMap((o) => [o, o + 1, o + 2])),
  BODY = SCALARS.filter((i) => !FEET.has(i)),
  TAILS = new Set([...Array.from({ length: 8 }, (_, i) => [K.tail_e + i, K.tail_a + i]).flat(), K.tail_q]);
/** 胴の向きが変わるときの、いちばん速い回り方（度/秒） */
const TRUNK_TURN = 280;
/** 頭の向きが変わるときの、いちばん速い回り方（度/秒） */
const HEAD_TURN = 620;
/** 頭の向きを、いまの姿勢 a から次の姿勢 b へ移すときの回し方（回転ベクトル）。脇腹を舐めているときなど、頭が背中を向いた所からは、近い回り方が首の真後ろを通ることがある。途中で胸の向きからいちばん外れないほうへ回す */
function headTurn(a: ArrayLike<number>, b: ArrayLike<number>, out: Vector3): Vector3 {
  toRotVec(_q.fromArray(a, K.hd_q).multiply(_r.fromArray(b, K.hd_q).conjugate()), out);
  const l = out.length();
  if (l < 1.6) return out;
  const worst = (k: number) => {
      let low = 1;
      for (let p = 0.1; p < 1; p += 0.1) {
        _f.set(0, -1, 0).applyQuaternion(_q.fromArray(a, K.che_q).slerp(_r.fromArray(b, K.che_q), p));
        _g.set(0, -1, 0)
          .applyQuaternion(_r.fromArray(b, K.hd_q))
          .applyQuaternion(fromRotVec(_q, out.x * k * (1 - p), out.y * k * (1 - p), out.z * k * (1 - p)));
        low = Math.min(low, _f.dot(_g));
      }
      return low;
    },
    other = 1 - (2 * Math.PI) / l;
  return worst(other) > worst(1) ? out.multiplyScalar(other) : out;
}
/** 動きの切り替え：新しい動きをそのまま流し、直前の姿勢とのずれだけを臨界減衰で消す。位置も速さもつながる */
export class Blend {
  private x = new Float64Array(CTL_SIZE);
  private v = new Float64Array(CTL_SIZE);
  private last = new Float64Array(CTL_SIZE);
  private rate = new Float64Array(CTL_SIZE);
  private w = 20;
  /** 尾は体よりゆっくり移す（座ったまま動作を替えても、振り回さない） */ private wt = 6;
  private on = false;
  private fresh = true;
  /** c は新しい動きの最初の値、vx, vy はその動きが体を運ぶ速さ、h は刻み */
  start(c: Ctl, seconds: number, vx = 0, vy = 0, h = 0) {
    if (this.fresh) return;
    const { x, v, last, rate } = this;
    // 大きく向きが変わるときは、回る速さが上限を超えないだけ時間をかける（臨界減衰のいちばん速い所は 2.43・角度/秒数）
    for (const i of [K.pel_q, K.che_q]) seconds = Math.max(seconds, (2.43 * toRotVec(_q.fromArray(last, i).multiply(_r.fromArray(c, i).conjugate()), _v).length()) / RAD / TRUNK_TURN);
    seconds = Math.max(seconds, (2.43 * headTurn(last, c, _v).length()) / RAD / HEAD_TURN);
    this.w = 6.6 / seconds;
    this.wt = 6.6 / Math.max(seconds, 1);
    this.on = true;
    for (const i of BODY) {
      x[i] = last[i] - c[i];
      v[i] = clamp(rate[i], -40, 40);
    }
    for (const o of TRUNK) {
      v[o] -= vx;
      v[o + 1] -= vy;
      x[o] += vx * h;
      x[o + 1] += vy * h;
    }
    for (const i of QUATS) {
      if (i === K.hd_q) headTurn(last, c, _v);
      else toRotVec(_q.fromArray(last, i).multiply(_r.fromArray(c, i).conjugate()), _v);
      x[i] = _v.x;
      x[i + 1] = _v.y;
      x[i + 2] = _v.z;
      v[i] = rate[i];
      v[i + 1] = rate[i + 1];
      v[i + 2] = rate[i + 2];
    }
  }
  tick(h: number, c: Ctl) {
    const { x, v, last, rate } = this;
    if (this.on) {
      const body = Math.exp(-this.w * h),
        tail = Math.exp(-this.wt * h);
      let big = 0,
        w = this.w,
        e = body;
      const pace = (i: number) => {
        const slow = TAILS.has(i);
        w = slow ? this.wt : this.w;
        e = slow ? tail : body;
      };
      const fade = (i: number) => {
        const a = v[i] + w * x[i];
        x[i] = (x[i] + a * h) * e;
        v[i] = (v[i] - w * a * h) * e;
        big = Math.max(big, Math.abs(x[i]));
        return x[i];
      };
      for (const i of BODY) {
        pace(i);
        c[i] += fade(i);
      }
      for (const i of QUATS) {
        pace(i);
        _q.fromArray(c, i)
          .premultiply(fromRotVec(_r, fade(i), fade(i + 1), fade(i + 2)))
          .toArray(c, i);
      }
      if (big < 1e-5) this.on = false;
    }
    if (!this.fresh) {
      for (const i of BODY) rate[i] = (c[i] - last[i]) / h;
      for (const i of QUATS) {
        toRotVec(_q.fromArray(c, i).multiply(_r.fromArray(last, i).conjugate()), _v);
        rate[i] = _v.x / h;
        rate[i + 1] = _v.y / h;
        rate[i + 2] = _v.z / h;
      }
    }
    last.set(c);
    this.fresh = false;
  }
  reset() {
    this.fresh = true;
    this.on = false;
    this.x.fill(0);
    this.v.fill(0);
    this.rate.fill(0);
  }
}

/** 落ち着いていられる姿勢。クリップの始まりと終わりは、必ずこのどれか */
export type Stance = 'stand' | 'sit' | 'lie' | 'loaf' | 'curl' | 'side' | 'belly' | 'rear';
interface Rest {
  /** 保つときのクリップ */ clip: string;
  /** 頭を自由に向けてよい度合い */ turn: number;
  /** 体のゆらぎの大きさ */ sway: number;
  /** ときどき腰の置き方を直すときに、ずらす量 */ shift: number;
  /** 眠る姿勢 */ asleep?: boolean;
  /** 保っている間もクリップを流し、体を揺らし続ける */ alive?: boolean;
}
/** 姿勢ごとの、落ち着いている間の過ごし方 */
export const REST: Record<Stance, Rest> = {
  stand: { clip: '', turn: 1, sway: 1, shift: 0.5 },
  sit: { clip: 'Sit', turn: 1, sway: 1, shift: 1 },
  lie: { clip: 'Lie', turn: 1, sway: 0.9, shift: 1 },
  loaf: { clip: 'Loaf', turn: 0.7, sway: 0.6, shift: 0.5 },
  curl: { clip: 'Curl', turn: 0, sway: 0.12, shift: 0.15, asleep: true, alive: true },
  side: { clip: 'Sleep_Side', turn: 0, sway: 0.12, shift: 0.15, asleep: true, alive: true },
  belly: { clip: 'Belly_Up', turn: 0, sway: 0.3, shift: 0.2, alive: true },
  rear: { clip: 'Rear', turn: 1, sway: 0.8, shift: 0.5, alive: true },
};
/** 姿勢から姿勢への渡り（クリップが無ければ足を踏み替えながら混ぜる） */
const EDGES: [Stance, Stance, string, number?][] = [
  ['stand', 'sit', 'Sit_Down'],
  ['sit', 'stand', 'Sit_Up'],
  ['stand', 'lie', 'Lie_Down'],
  ['lie', 'stand', 'Lie_Up'],
  ['sit', 'lie', '', 1.15],
  ['lie', 'sit', '', 1.1],
  ['lie', 'loaf', 'Loaf_In'],
  ['loaf', 'lie', 'Loaf_Out'],
  ['sit', 'curl', 'Curl_From_Sit'],
  ['sit', 'side', 'Sleep_Side_From_Sit'],
  ['stand', 'curl', 'Curl_Down'],
  ['stand', 'side', 'Sleep_Side_Down'],
  ['lie', 'curl', 'Curl_In'],
  ['curl', 'lie', 'Curl_Out'],
  ['lie', 'side', 'Sleep_Side_In'],
  ['side', 'lie', 'Sleep_Side_Out'],
  ['stand', 'belly', 'Belly_Flop'],
  ['side', 'belly', 'Belly_In'],
  ['belly', 'side', 'Belly_Out'],
  ['stand', 'rear', 'Rear_Up'],
  ['rear', 'stand', 'Rear_Down'],
];

function isDrop(from: Stance, to: Stance) {
  return (from === 'stand' || from === 'sit') && (REST[to].asleep || to === 'belly');
}

/** 1 つの動作。life = 顔を自分の判断で動かす度合い, turn = 頭を自由に向けてよい度合い, tail = 尾を感情で動かす度合い */
export interface Act {
  name: string;
  clips: string[];
  stance: Stance;
  /** 冒頭の動きを別の渡りで済ませた場合の開始位置（秒） */ start?: number;
  /** 動作の最後に別の姿勢で落ち着く場合の行き先 */ end?: Stance;
  /** 繰り返すクリップの長さ(秒)の範囲 */ secs?: [number, number];
  life?: number;
  turn?: number;
  tail?: number;
  blend?: number;
  rate?: number;
  /** ほかの姿勢や歩いている間でも、顔と頭だけで出せる。always は立ち止まったときも同じように重ねる */ over?: boolean | 'always';
  /** 途中で止めない */ lock?: boolean;
  /** 途中でやめるとき、クリップのこの時刻から後の「戻り」の部分を使う（仰向けからの起き上がりなど） */ exit?: number;
  /** 毛を逆立てる */ puff?: number;
  /** 尾に力を入れる度合い（1 = ふだん）。細かい震えが、尾の揺れの計算に吸収されないようにする */ taut?: number;
  /** 繰り返すクリップは、必ず切れ目まで流してから次へ移る（噛む・舐める・掘る途中で切らない） */ whole?: boolean;
  /** クリップごとの上下の動き（登る） */ climb?: (clip: number) => { secs?: number; speed?: number };
  /** 重ねて出すときに、クリップの値を整える */ shape?: (now: Ctl) => void;
  /** 舌で鼻をなでる */ lick?: boolean;
  /** 床の器へ口を下ろす */ bowl?: boolean;
  /** 毛づくろいの続きに数える */ wash?: boolean;
  /** 行ったあとの、気持ちの変化 */ after?: (m: Mind) => void;
}
interface Step {
  clip: Clip;
  hold: boolean;
  /** 保つ・繰り返す段の長さ（秒） */ secs: number;
  /** 流す速さ。負なら逆に流して from へ戻る */ rate: number;
  /** 1 回きりのクリップの、使う区間（クリップの秒） */ range: [number, number];
  from: Stance;
  to: Stance;
  /** 動作を途中でやめて、戻りの部分を流している */ leaving?: boolean;
  act: Act | null;
  blend: number;
  speed: number;
}

export class Player {
  /** いま落ち着いている（または向かっている）姿勢 */
  stance: Stance = 'stand';
  step: Step | null = null;
  t = 0;
  /** クリップの中の時刻と、保っている間に流す尾と指先の時刻 */
  private u = 0;
  private live = 0;
  readonly at: Anchor = { x: 0, y: 0, z: 0, yaw: 0 };
  private queue: Step[] = [];
  constructor(private M: Motion) {}
  get act() {
    return this.step?.act ?? null;
  }
  get active() {
    return this.step !== null || this.queue.length > 0;
  }
  /** 姿勢の渡りの途中か */
  get moving() {
    return this.step !== null && !this.step.hold && this.step.act === null;
  }
  get busy() {
    return this.queue.length > 0 || (this.step !== null && !this.step.hold);
  }
  has(s: Stance) {
    return s === 'stand' || this.M.clips.has(REST[s].clip);
  }
  reset() {
    this.stance = 'stand';
    this.step = null;
    this.queue.length = 0;
    this.t = this.u = this.live = 0;
    this.next = this.cut = this.hold = false;
    this.more = 0;
  }
  /** 姿勢 a から b への道筋 */
  private route(a: Stance, b: Stance): { clip: string; from: Stance; to: Stance; secs?: number }[] | null {
    const seen = new Map<Stance, { from: Stance; clip: string; secs?: number } | null>([[a, null]]),
      list: Stance[] = [a];
    for (const s of list)
      for (const [from, to, clip, secs] of EDGES)
        if (from === s && !seen.has(to) && this.has(to) && (clip === '' || this.M.clips.has(clip))) {
          if (isDrop(from, to) && a !== from) continue; // 寝るためにいったん立ったり座ったりしない
          seen.set(to, { from, clip, secs });
          list.push(to);
        }
    if (!seen.has(b)) return null;
    const out: { clip: string; from: Stance; to: Stance; secs?: number }[] = [];
    for (let s = b, e = seen.get(s); e; s = e.from, e = seen.get(s)) out.unshift({ clip: e.clip, from: e.from, to: s, secs: e.secs });
    return out;
  }
  private seconds(way: { clip: string; secs?: number }[]) {
    return way.reduce((t, w) => t + (w.clip ? this.M.clips.get(w.clip)!.seconds : (w.secs ?? 1)), 0);
  }
  /** 渡りの途中なら、進み切るか引き返すか、早く着くほうを選ぶ。やめられる動作の途中なら「戻り」へ飛ぶ */
  private turnBack(to: Stance, hurry: number): Stance {
    const s = this.step;
    if (this.moving && s) {
      const on = this.route(s.to, to),
        back = this.route(s.from, to);
      // 肩が床へ落ちたら、逆再生で跳ね起きず、転がり切ってから起きる。
      const falling = isDrop(s.from, s.to) && this.u > 0.46;
      if (!falling && s.rate > 0 && s.from !== s.to && !s.clip.loop && back && (!on || this.u + this.seconds(back) < s.range[1] - this.u + this.seconds(on))) {
        s.rate = -Math.max(1.2, hurry);
        s.to = s.from;
      } else if (hurry > 1) s.rate = Math.sign(s.rate) * Math.max(Math.abs(s.rate), hurry);
      return s.to;
    }
    if (s?.act?.exit && !s.leaving) {
      // 横になりかけなら引き返し、起き上がり始めていればそのまま伏せまで戻す。
      // 途中から伏せの静止姿勢へ直接混ぜると、床側の脚が胴を横切る。
      const rate = Math.max(1.5, hurry * 0.85);
      s.leaving = true;
      const reverse = s.from === s.to && this.u < 0.65;
      if (reverse || this.u >= s.act.exit) {
        s.rate = reverse ? -rate : rate;
        return this.stance;
      }
      // いまの胴の傾きに合う所から、起き上がる部分を流す
      const roll = (t: number) => _v.set(0, 0, 1).applyQuaternion(_q.fromArray(s.clip.sample(t, _whole), K.che_q)).z,
        now = roll(this.u);
      let best = s.act.exit,
        d = 9;
      for (let t = s.act.exit; t < s.range[1]; t += 0.05) {
        const e = Math.abs(roll(t) - now);
        if (e < d - 1e-3) [best, d] = [t, e];
      }
      this.u = best;
      s.rate = rate;
      this.cut = true;
    }
    return this.stance;
  }
  /** 段の途中で時刻が飛んだ */ private cut = false;
  /** 振りかぶったまま溜めるか（Clip.pause） */
  hold = false;
  /** 同じ手で続ける、残りの回数（Clip.again） */
  more = 0;
  /** 同じ手でくり返せるクリップを流していれば、それ */
  get chain(): Clip | null {
    const s = this.step;
    return s?.act && s.clip.again ? s.clip : null;
  }
  /** いまの動作の、クリップの中の時刻（秒） */
  get clock() {
    return this.u;
  }
  /** 姿勢 to へ渡り、act があれば続けて行う。できなければ false */
  go(to: Stance, act: Act | null, dice: { range(a: number, b: number): number }, hurry = 1): boolean {
    const clips = act ? act.clips.map((n) => this.M.clips.get(n)) : [];
    const end = act?.end ?? to;
    if (!this.has(end) || clips.some((c) => !c) || !this.route(this.moving ? this.step!.to : this.stance, to)) return false;
    const start = this.turnBack(to, hurry),
      way = this.route(start, to)!,
      stay = this.step?.leaving === true; // いまの段を最後まで流してから次へ進む
    this.queue.length = 0;
    this.hold = false;
    // 動作の途中なら、いまの姿勢へ戻る間を短くはさむ
    if (this.step && !this.step.hold && !this.moving && !stay && start !== 'stand' && way.length) this.queue.push(this.holding(start, 0.12, 0.34));
    for (const w of way) {
      const c = this.M.clips.get(w.clip);
      this.queue.push(
        c
          ? { clip: c, hold: false, secs: 0, rate: hurry, range: hurry > 1 ? c.active : [0, c.seconds], from: w.from, to: w.to, act: null, blend: 0.24, speed: 0 }
          : { ...this.holding(w.to, (w.secs ?? 1) / hurry, ((w.secs ?? 1) * 1.2) / hurry), from: w.from, hold: false },
      );
    }
    if (act)
      for (const [i, c] of clips.entries()) {
        const k = act.climb?.(i) ?? {},
          rate = (act.rate ?? 1) * (act.lock || act.puff ? 1 : dice.range(0.9, 1.13));
        let secs = k.secs ?? 0;
        if (c!.loop && !k.secs) {
          const want = act.secs ? dice.range(...act.secs) : c!.seconds;
          secs = act.whole || this.whole(c!, act.stance) ? (Math.max(1, Math.round(want / c!.seconds)) * c!.seconds) / rate : want;
        }
        this.queue.push({ clip: c!, hold: false, secs, rate, range: [i ? 0 : (act.start ?? 0), c!.seconds], from: to, to: i === clips.length - 1 ? end : to, act, blend: i ? 0.22 : (act.blend ?? 0.26), speed: k.speed ?? 0 });
      }
    if (end !== 'stand') this.queue.push(this.holding(end, Infinity, 0.4));
    if (!this.moving && !stay) this.next = true;
    return true;
  }
  /** 次の刻みで次の段へ移る */
  next = false;
  private holding(s: Stance, secs: number, blend: number): Step {
    return { clip: this.M.clips.get(REST[s].clip)!, hold: true, secs, rate: 0, range: [0, 0], from: s, to: s, act: null, blend, speed: 0 };
  }
  /** 繰り返しの切れ目が姿勢そのもの（毛づくろいなど）なら、切れ目で終える */
  private whole(c: Clip, s: Stance) {
    const h = s === 'stand' ? this.M.std : this.M.clips.get(REST[s].clip)!.base,
      a = c.sample(0, _whole);
    let d = 0;
    for (const o of [K.pel_p, K.che_p, KS.fp[0], KS.fp[1]]) d = Math.max(d, Math.hypot(a[o] - h[o], a[o + 1] - h[o + 1], a[o + 2] - h[o + 2]));
    return d < 0.02;
  }

  /** 1 刻み進め、制御値（世界に置いたもの）を c へ書く。段が変わったら changed を返し、終わって立ち姿へ戻るときは null */
  tick(h: number, c: Ctl): Step | 'same' | null {
    let changed: Step | null = null;
    const s = this.step;
    if (s) {
      this.t += h;
      const { pause, again } = s.clip;
      if (!(pause && this.hold && this.u < pause + 0.02 && this.u + h >= pause)) this.u += s.rate * h;
      if (again && this.more && this.u >= again[1]) {
        this.more--;
        this.u += again[0] - again[1];
        this.cut = true;
      }
      this.at.z += s.speed * h;
      if (this.cut) changed = s;
      this.cut = false;
    }
    if (this.next || !s || this.over(s)) {
      this.next = false;
      if (s && !s.hold && !s.clip.loop && s.rate > 0 && this.u > s.range[1] * 0.5) this.settle(s, c);
      const n = this.queue.shift();
      if (!n) {
        if (!s || s.to === 'stand') {
          this.step = null;
          this.stance = 'stand';
          return null;
        }
      } else {
        this.step = n;
        this.t = this.live = this.more = 0;
        this.u = n.range[0];
        changed = n;
        this.stance = n.to;
      }
    }
    const k = this.step!;
    if (k.hold || k.rate === 0) {
      const sway = k.hold && REST[k.to].alive;
      k.clip.sample(sway ? this.t : 0, c);
      if (k.hold && !sway) this.idle(h, k.clip, c);
    } else k.clip.sample(this.u, c);
    place(c, this.at);
    return changed ?? 'same';
  }
  private over(s: Step) {
    if (s.hold || s.clip.loop || s.rate === 0 || s.secs > 0) return this.t >= s.secs;
    return s.rate > 0 ? this.u >= s.range[1] - 0.03 * s.rate : this.u <= s.range[0];
  }
  /** 落ち着いている間も、尾の先と指先はクリップのとおりに動かし続ける。速さは揺らして、周期をそろえない */
  private idle(h: number, clip: Clip, c: Ctl) {
    this.live += h * (1 + 0.2 * Math.sin(this.t * 0.37) + 0.12 * Math.sin(this.t * 0.83 + 1));
    clip.sample(this.live, _live);
    for (const o of ALIVE) c[o] = _live[o];
  }
  /** 根元が動くクリップの終わりで、置き場所を動いた先へ移す */
  private settle(s: Step, c: Ctl) {
    s.clip.sample(s.clip.seconds, c);
    const a = this.at,
      y = a.yaw * RAD,
      x = c[K.root_p],
      z = c[K.root_p + 1],
      q = Math.atan2(2 * (c[K.root_q + 3] * c[K.root_q + 2] + c[K.root_q] * c[K.root_q + 1]), 1 - 2 * (c[K.root_q + 1] ** 2 + c[K.root_q + 2] ** 2)) / RAD;
    a.x += x * Math.cos(y) - z * Math.sin(y);
    a.y += x * Math.sin(y) + z * Math.cos(y);
    a.z += c[K.root_p + 2];
    a.yaw += q;
  }
}
const _whole = new Float64Array(CTL_SIZE),
  _live = new Float64Array(CTL_SIZE);
/** 落ち着いている間も動かす値：尾と指先 */
const ALIVE = [...Array.from({ length: 8 }, (_, i) => [K.tail_e + i, K.tail_a + i]).flat(), ...[0, 1].flatMap((s) => [KS.fcurl[s], KS.splay[s], KS.fclaw[s], KS.tcu[s], KS.splayh[s], KS.hclaw[s]])];

/** 鳴く・鼻を舐めるなど、顔と頭だけの動きを、どんな姿勢にも歩いている間にも重ねる */
export class Overlay {
  private clip: Clip | null = null;
  private t = 0;
  private now = new Float64Array(CTL_SIZE);
  private zero = new Float64Array(CTL_SIZE);
  private w = 0;
  act: Act | null = null;
  start(a: Act, c: Clip) {
    if (this.clip) return false;
    this.act = a;
    this.clip = c;
    this.t = 0;
    this.w = 0;
    c.sample(0, this.zero);
    return true;
  }
  reset() {
    this.clip = null;
    this.act = null;
  }
  tick(h: number, c: Ctl) {
    const { clip, now, zero } = this;
    if (!clip) return;
    this.t += h;
    this.w = clamp(this.w + h / 0.12);
    clip.sample(this.t, now);
    const w = this.w * clamp((clip.seconds - this.t) / 0.12);
    this.act?.shape?.(now);
    for (const o of FACE_ONLY) c[o] += (now[o] - zero[o]) * w;
    rotZ(_r, this.yaw(c, K.root_q) / RAD);
    _v.set(now[K.hd_p] - zero[K.hd_p], now[K.hd_p + 1] - zero[K.hd_p + 1], now[K.hd_p + 2] - zero[K.hd_p + 2])
      .multiplyScalar(w * 0.6)
      .applyQuaternion(_r);
    c[K.hd_p] += _v.x;
    c[K.hd_p + 1] += _v.y;
    c[K.hd_p + 2] += _v.z;
    _r.fromArray(zero, K.hd_q).conjugate().multiply(_q.fromArray(now, K.hd_q));
    _q.identity().slerp(_r, w);
    _r.fromArray(c, K.hd_q).multiply(_q).toArray(c, K.hd_q);
    if (this.t >= clip.seconds) this.reset();
  }
  private yaw(c: Ctl, o: number) {
    return 2 * Math.atan2(c[o + 2], c[o + 3]);
  }
}
const FACE_ONLY = [
  K.jaw,
  K.tong,
  K.tcurl,
  K.tside,
  K.eye,
  K.eye + 1,
  K.br,
  K.pup,
  ...[0, 1].flatMap((s) => [KS.blink[s], KS.lidl[s], KS.brow[s], KS.wsk[s], KS.wsk[s] + 1, KS.lip[s], KS.lip[s] + 1, KS.snr[s], KS.ear[s], KS.ear[s] + 1, KS.ear[s] + 2]),
];
