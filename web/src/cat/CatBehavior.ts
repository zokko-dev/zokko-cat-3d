/** 行動：動作の一覧と、何もしていないときに次の仕草を選ぶ仕組み。性格・気分・疲れ・直前にしたことで確率を変え、間隔をそろえない。 */
import type { Emotion, World } from './types.ts';
import { type Act, type Motion, REST, type Stance } from './CatAnimation.ts';
import { K, KS, type Ctl } from './CatSkeleton.ts';
import { type Dice, TAU, clamp, lerp, smooth } from './CatMath.ts';

const act = (name: string, stance: Stance, clips: string | string[], more: Partial<Act> = {}): Act => ({
  name,
  stance,
  clips: Array.isArray(clips) ? clips : [clips],
  life: 0.25,
  turn: 0,
  tail: 0,
  ...more,
});
/** 唇の開きはあごに連動する。鳴くときは口角をあまり引かず、舌先を前へ */
const meow = (now: Ctl) => {
  now[K.jaw] *= 11 / 14;
  now[K.tong] *= 3;
  for (const o of KS.lip) {
    now[o] *= 0.08;
    now[o + 1] *= 0.08;
  }
};
/** 鼻を舐めるときは、先に口を開けておき、鼻をなでた舌先を引っ込めてから閉じる */
const lick = (now: Ctl) => {
  const reach = now[K.tong] / 0.038,
    slide = smooth(0.15, 0.79, reach);
  now[K.jaw] = 10 * smooth(0.04, 0.4, reach);
  now[K.tong] = 0.038 * slide;
  now[K.tcurl] *= smooth(0.63, 1, slide) / Math.max(0.1, reach);
};
/** クリップの動作。1 つの名前に候補がいくつかあるときは、あるものから選ぶ */
export const ACTS: Act[] = [
  act('LookUp', 'stand', 'Look_Up', { tail: 0.4, over: true }),
  act('Sniff', 'stand', 'Sniff', { tail: 0.5 }),
  act('LickNose', 'stand', 'Lick_Nose', { life: 0.5, tail: 1, over: 'always', lick: true, shape: lick }),
  act('Meow', 'stand', 'Meow', { life: 0.4, tail: 0.8, over: 'always', shape: meow }),
  act('Hiss', 'stand', 'Hiss', { life: 0, puff: 1 }),
  act('Startle', 'stand', 'Startle', { life: 0, blend: 0.09, puff: 1 }),
  act('Stretch', 'stand', 'Stretch'),
  act('Stretch', 'stand', 'Stretch_Arch'),
  act('ShakeBody', 'stand', 'Shake_Body', { life: 0, blend: 0.2 }),
  act('PawTap', 'stand', 'Attack_Swipe', { blend: 0.16 }),
  act('Pounce', 'stand', 'Pounce', { life: 0.1, lock: true }),
  act('Crouch', 'stand', 'Crouch', { secs: [2, 5], blend: 0.5 }),
  act('Knead', 'stand', 'Knead', { secs: [5, 12], blend: 0.6, tail: 0.5 }),
  act('ScratchFloor', 'stand', 'Scratch_Floor', { secs: [2.5, 5], blend: 0.5 }),
  act('Eat', 'stand', ['Eat_Start', 'Eat', 'Eat_End'], {
    secs: [7, 24],
    whole: true,
    tail: 0.15,
    bowl: true,
    after: (m) => void Object.assign(m, { hungry: 0, thirsty: clamp(m.thirsty + 0.3), urge: clamp(m.urge + 0.3) }),
  }),
  act('Drink', 'stand', ['Drink_Start', 'Drink', 'Drink_End'], {
    secs: [6, 16],
    whole: true,
    tail: 0.15,
    bowl: true,
    after: (m) => void Object.assign(m, { thirsty: 0, urge: clamp(m.urge + 0.25) }),
  }),
  act('Dig', 'stand', 'Dig', { secs: [3, 8], whole: true, blend: 0.4 }),
  act('Toilet', 'stand', ['Toilet_Down', 'Toilet', 'Toilet_Up'], { secs: [9, 20], whole: true, blend: 0.4, taut: 5, after: (m) => void (m.urge = 0) }),
  act('Cover', 'stand', 'Cover', { secs: [4, 10], whole: true, blend: 0.4 }),
  act('Rub', 'stand', 'Rub_Cheek_L', { life: 0.1 }),
  act('Rub', 'stand', 'Rub_Cheek_R', { life: 0.1 }),
  act('TailQuiver', 'stand', 'Tail_Quiver', { life: 0.35, turn: 0.3, taut: 5 }),
  act('HeadShake', 'stand', 'Head_Shake', { life: 0, blend: 0.16 }),
  act('PawShake', 'stand', 'Paw_Shake', { life: 0.15 }),
  act('Sneeze', 'stand', 'Sneeze', { life: 0, blend: 0.16 }),
  act('Hairball', 'stand', 'Hairball', { life: 0, lock: true }),
  act('Flehmen', 'stand', 'Flehmen', { life: 0.1 }),
  act('ScratchWall', 'stand', ['Scratch_Post_Start', 'Scratch_Post', 'Scratch_Post_End'], { secs: [3, 5.5], tail: 0.3 }),
  act('Climb', 'stand', ['Climb_Start', 'Climb_Up', 'Climb_Idle', 'Climb_Down', 'Climb_JumpOff'], {
    lock: true,
    climb: (i) => [{}, { secs: 2.1, speed: 0.243 }, { secs: 1.6 }, { secs: (2.1 * 0.243) / 0.194, speed: -0.194 }, {}][i],
  }),
  act('Groom', 'sit', 'Groom_Paw', { wash: true }),
  act('Groom', 'sit', 'Groom_Body', { wash: true }),
  act('Groom', 'sit', 'Groom_Leg', { wash: true }),
  act('WashFace', 'sit', 'Wash_Face', { wash: true }),
  act('WashFace', 'sit', 'Groom_Paw', { wash: true }),
  act('ScratchEar', 'sit', 'Scratch_Ear', { life: 0 }),
  act('Yawn', 'sit', 'Yawn', { life: 0 }),
  act('BlinkSlow', 'sit', 'Blink_Slow', { life: 0.2 }),
  act('Purr', 'sit', 'Purr', { secs: [6, 14] }),
  act('Chatter', 'sit', 'Chatter', { life: 0.1, tail: 0, taut: 1.6 }),
  // 片手を大きく振りかぶってはたく。狙いを見すえている間は、まばたきをしない（life を 0.2 以下に）
  act('PawSlap', 'stand', 'Paw_Slap_L', { life: 0.15, blend: 0.1 }),
  act('PawSlap', 'stand', 'Paw_Slap_R', { life: 0.15, blend: 0.1 }),
  act('RearSlap', 'rear', 'Rear_Slap_L', { life: 0.15, blend: 0.06 }),
  act('RearSlap', 'rear', 'Rear_Slap_R', { life: 0.15, blend: 0.06 }),
  act('RearJab', 'rear', 'Rear_Jab_L', { blend: 0.06 }),
  act('RearJab', 'rear', 'Rear_Jab_R', { blend: 0.06 }),
  act('RearCombo', 'rear', 'Rear_Combo_L', { blend: 0.06 }),
  act('RearCombo', 'rear', 'Rear_Combo_R', { blend: 0.06 }),
  act('RearFlurry', 'rear', 'Rear_Flurry_L', { blend: 0.06 }),
  act('RearFlurry', 'rear', 'Rear_Flurry_R', { blend: 0.06 }),
  act('BellyRub', 'belly', 'Belly_Swat', { end: 'lie', life: 0, blend: 0.11, exit: 1.91 }),
  act('RollOver', 'lie', 'Roll_Over', { life: 0.1, exit: 5.2 }),
];
export const STANCES: Record<string, Stance> = { Idle: 'stand', Stand: 'stand', Sit: 'sit', LieDown: 'lie', Lie: 'lie', Loaf: 'loaf', Curl: 'curl', Side: 'side', Sleep_Side: 'side', BellyUp: 'belly', Rear: 'rear' };
const key = (n: string) => n.replace(/_/g, '').toLowerCase();
export const stanceOf = (n: string): Stance | undefined => Object.entries(STANCES).find(([k]) => key(k) === key(n))?.[1];

/** 気持ちと体の欲求。0-1 */
export interface Mind {
  tired: number;
  dirty: number;
  bored: number;
  /** 空腹、のどの渇き、トイレに行きたい度合い */
  hungry: number;
  thirsty: number;
  urge: number;
  mood: Emotion;
}
const FRESH: Readonly<Mind> = { tired: 0.25, dirty: 0.4, bored: 0, hungry: 0.45, thirsty: 0.4, urge: 0.2, mood: 'calm' };
type Weigh = (m: Mind) => number;
const up = (e: Emotion, m: Mind, k: number) => (m.mood === e ? k : 1);
/** 仕草の選びやすさ。[名前, 重み, 忘れるまでの秒数] */
const GESTURES: Record<Stance, [string, Weigh, number][]> = {
  stand: [
    ['LookAround', (m) => 1.1 * up('alert', m, 2.4) * up('curious', m, 2), 20],
    ['LookUp', (m) => 0.5 * up('curious', m, 2.6), 40],
    ['Sniff', (m) => 0.8 * up('curious', m, 2.6), 30],
    ['LickNose', () => 0.55, 25],
    ['ShakeBody', () => 0.22, 90],
    ['Stretch', (m) => 0.5 + m.bored * 0.3, 120],
    ['Meow', (m) => 0.1 + 0.25 * +(m.mood === 'happy') + 0.2 * +(m.mood === 'irritated'), 60],
    ['Knead', (m) => 0.05 + 0.5 * +(m.mood === 'happy'), 150],
    ['wander', (m) => (0.6 + 1.4 * m.bored + 0.8 * +(m.mood === 'curious')) * (1 - 0.7 * m.tired), 25],
    ['visit', (m) => (0.35 + 1.6 * m.bored + 0.6 * +(m.mood === 'curious')) * (1 - 0.8 * m.tired), 210],
    ['Eat', (m) => 5 * m.hungry ** 3, 90],
    ['Drink', (m) => 4 * m.thirsty ** 3, 90],
    ['Toilet', (m) => 9 * m.urge ** 4, 200],
    ['Rub', (m) => 0.7 + 1.4 * +(m.mood === 'happy'), 90],
    ['TailQuiver', (m) => 0.03 + 0.9 * +(m.mood === 'happy'), 90],
    ['HeadShake', () => 0.2, 80],
    ['PawShake', () => 0.05, 200],
    ['Sneeze', () => 0.05, 240],
    ['Flehmen', (m) => 0.04 * up('curious', m, 4), 240],
    ['Hairball', () => 0.012, 900],
    ['sit', (m) => 2.2 + m.tired, 0],
    ['lie', (m) => 0.12 + 1.8 * m.tired ** 2, 0],
    ['Crouch', (m) => +(m.mood === 'hunting') * 4, 12],
    ['Pounce', (m) => +(m.mood === 'hunting') * 1.6, 25],
  ],
  sit: [
    ['Groom', (m) => 0.8 + 2.4 * m.dirty, 45],
    ['WashFace', (m) => 0.6 + 1.8 * m.dirty, 60],
    ['ScratchEar', () => 0.35, 90],
    ['Yawn', (m) => 0.15 + 0.9 * m.tired, 70],
    ['BlinkSlow', (m) => 0.5 * up('happy', m, 2.5), 40],
    ['LickNose', () => 0.5, 25],
    ['LookAround', (m) => 0.7 * up('alert', m, 2) * up('curious', m, 2), 30],
    ['LookUp', () => 0.25, 45],
    ['Purr', (m) => +(m.mood === 'happy') * 0.8, 60],
    ['Chatter', (m) => 0.04 + 1.6 * +(m.mood === 'hunting') + 0.15 * +(m.mood === 'curious'), 60],
    ['stand', (m) => 0.6 + 2 * m.bored * (1 - m.tired) + 4 * Math.max(m.hungry, m.thirsty, m.urge) ** 3, 0],
    ['lie', (m) => 0.25 + 1.6 * m.tired ** 2, 0],
  ],
  lie: [
    ['loaf', (m) => 0.7 + 0.5 * m.tired, 0],
    // 眠るときは、ほとんど丸まる。横倒しはたまに（6 回に 1 回）
    ['curl', (m) => 2.25 * m.tired ** 2, 0],
    ['side', (m) => 0.45 * m.tired ** 2, 0],
    ['RollOver', (m) => 0.35 * up('happy', m, 3), 120],
    ['LickNose', () => 0.4, 30],
    ['LookAround', (m) => 0.4 * (1 - m.tired), 40],
    ['sit', (m) => (0.8 + 1 * m.bored) * (1 - m.tired), 0],
    ['stand', (m) => (0.5 + 2.2 * m.bored) * (1 - m.tired), 0],
  ],
  loaf: [
    ['lie', (m) => 0.8 + 1.4 * m.bored, 0],
    ['LickNose', () => 0.35, 40],
  ],
  curl: [['lie', (m) => 1 - m.tired, 0]],
  side: [['lie', (m) => 1 - m.tired, 0]],
  belly: [['side', (m) => 1 + m.tired, 0], ['lie', (m) => 1 - m.tired, 0]],
  rear: [['stand', () => 3, 0]],
};
/** 姿勢ごとの、次の仕草までの間の中央値（秒）と、その姿勢でいる最短の時間（秒） */
const PAUSE: Record<Stance, number> = { stand: 5, sit: 7, lie: 9, loaf: 14, curl: 34, side: 34, belly: 9, rear: 2 },
  STAY: Record<Stance, number> = { stand: 8, sit: 20, lie: 45, loaf: 45, curl: 120, side: 120, belly: 12, rear: 3 };
/** 毛づくろいは、手・顔・脇腹・脚と、短い間をはさんでひとしきり続ける */
const WASH = ['Groom', 'Groom', 'WashFace'];

/** 次にすること：動作か姿勢の名前、または手順そのもの。soon なら、間を置かずに始める */
export type Step = string | { run: () => void; soon?: boolean };

/** クリップではなく、舵や視線で行う仕草 */
const OWN = new Set(['wander', 'visit', 'LookAround']);
/** 決まった場所へ行って行う用事と、その場所の種類。近くに無ければ選ばない */
export const PLACE: Record<string, World['spots'][number]['kind']> = { Eat: 'food', Drink: 'water', Toilet: 'toilet', Rub: 'scratch' };

export class Mindset {
  readonly mind: Mind = { ...FRESH };
  /** 性格。0-1 */ readonly nature = { lazy: 0.5, clean: 0.6 };
  private clock = 0;
  private next = 4;
  private seen = new Map<string, number>();
  /** 利用者が決めた姿勢は、しばらく変えない */ private pinned = 0;
  private last = '';
  /** いまの姿勢と、そうなった時刻。直前の姿勢 */
  private stance: Stance = 'stand';
  private since = 0;
  private was: Stance = 'stand';
  /** 毛づくろいをひとしきり続ける終わりの時刻 */ private bout = 0;
  /** 決めた順に続ける用事（跳び乗ったあと、嗅いで座って見回す、など） */
  private plan: Step[] = [];
  private idle = true;
  constructor(
    private dice: Dice,
    private M: Motion,
    /** その種類の場所が、歩いて行ける所にあるか */ private near: (kind: World['spots'][number]['kind']) => boolean = () => false,
  ) {}
  reset() {
    Object.assign(this.mind, FRESH);
    this.clock = 0;
    this.next = 4;
    this.seen.clear();
    this.pinned = this.bout = this.since = 0;
    this.last = '';
    this.stance = this.was = 'stand';
    this.plan.length = 0;
    this.idle = true;
  }
  /** このあと続ける用事を決める */
  then(...steps: Step[]) {
    this.plan = steps;
  }
  /** 名前に合う動作を 1 つ選ぶ。同じ名前の候補は、前と違うものを選びやすい */
  find(name: string): Act | undefined {
    const k = key(name),
      list = ACTS.filter((a) => (key(a.name) === k || a.clips.some((c) => key(c) === k)) && a.clips.every((c) => this.M.clips.has(c))),
      exact = list.filter((a) => key(a.name) !== k && a.clips.some((c) => key(c) === k)),
      pool = exact.length ? exact : list;
    if (pool.length < 2) return pool[0];
    const w = pool.map((a) => ((this.seen.get(a.clips[0]) ?? -99) + 60 > this.clock ? 0.35 : 1));
    let r = this.dice.next() * w.reduce((a, b) => a + b, 0);
    return pool.find((_, i) => (r -= w[i]) < 0) ?? pool[0];
  }
  /** 利用者の指示で動いた */
  told(hold: number) {
    this.pinned = this.clock + hold;
    this.next = this.clock + this.dice.range(3, 8);
    this.mind.bored = 0;
    this.bout = 0;
    this.plan.length = 0;
  }
  did(a: Act) {
    this.seen.set(a.name, this.clock);
    this.seen.set(a.clips[0], this.clock);
    a.after?.(this.mind);
    if (a.wash) {
      if (this.clock > this.bout) this.bout = this.clock + this.dice.range(18, 80);
      this.mind.dirty = clamp(this.mind.dirty - 0.09);
    }
  }
  /** 次の仕草までの間。短い間が多く、ときどき長い（対数正規分布） */
  private pause(stance: Stance): number {
    const { dice, mind: m } = this,
      n = Math.sqrt(-2 * Math.log(1 - dice.next())) * Math.cos(TAU * dice.next()),
      calm = m.mood === 'alert' || m.mood === 'curious' || m.mood === 'hunting' ? 0.6 : 0.8 + 0.6 * m.tired;
    return clamp(PAUSE[stance] * calm * Math.exp(0.95 * n), 1.1, PAUSE[stance] * 7);
  }
  /** 刻みごとの気持ちの移り変わり。何かを始めるときだけ、それを返す */
  tick(h: number, stance: Stance, speed: number, free: boolean): Step | null {
    const m = this.mind,
      { asleep } = REST[stance],
      { nature, dice } = this;
    this.clock += h;
    m.tired = clamp(m.tired + h * (asleep ? -1 / 170 : speed > 2 ? 1 / 90 : lerp(1 / 2400, 1 / 900, nature.lazy)));
    m.dirty = clamp(m.dirty + (h * nature.clean) / 260);
    m.bored = clamp(m.bored + (speed > 0.1 ? -h / 6 : h / 80));
    m.hungry = clamp(m.hungry + h / 420);
    m.thirsty = clamp(m.thirsty + h / 480);
    m.urge = clamp(m.urge + h / 900);
    if (stance !== this.stance) {
      this.was = this.stance;
      this.stance = stance;
      this.since = this.clock;
    }
    if (!free) {
      this.idle = false;
      return null;
    }
    // 間は、前の仕草が終わったときに決める
    if (!this.idle) {
      const step = this.plan[0];
      this.idle = true;
      this.next = Math.max(this.next, this.clock + (typeof step === 'object' && step.soon ? dice.range(0.1, 0.4) : this.plan.length || this.clock < this.bout ? dice.range(0.35, 2.2) : this.pause(stance)));
    }
    if (this.clock < this.next) return null;
    this.next = this.clock + this.pause(stance);
    const step = this.plan.shift();
    if (step) return step;
    if (stance === 'sit' && this.clock < this.bout) return WASH[Math.floor(dice.next() * WASH.length)];
    const settled = this.clock - this.since > STAY[stance];
    const list = GESTURES[stance].map(([n, w, fade]) => {
        let k = w(m);
        // 姿勢は、しばらく落ち着いてから替える。いま替わったばかりの姿勢へは、すぐに戻らない
        if (n in REST) k *= !settled || this.clock < this.pinned || (n === this.was && this.clock - this.since < 30) || (n !== 'stand' && !this.M.clips.has(REST[n as Stance].clip)) ? 0 : 1;
        else {
          const ago = this.clock - (this.seen.get(n) ?? -999);
          k *= 1 - 0.95 * Math.exp(-ago / fade);
          if (!OWN.has(n) && !this.find(n)) k = 0;
          if (n in PLACE && k > 0 && (this.clock < this.pinned || !this.near(PLACE[n]))) k = 0;
          if (OWN.has(n) && n !== 'LookAround' && this.clock < this.pinned) k = 0;
        }
        return n === this.last ? k * 0.2 : k;
      }),
      sum = list.reduce((x, y) => x + y, 0) + 0.6; // 何もしない、も選ぶ
    let r = dice.next() * sum;
    const i = list.findIndex((k) => (r -= k) < 0);
    if (i < 0) return null;
    this.last = GESTURES[stance][i][0];
    if (OWN.has(this.last)) this.seen.set(this.last, this.clock);
    return this.last;
  }
}
