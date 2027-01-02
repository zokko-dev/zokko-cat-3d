/** 猫 1 匹。入力と行動から毎秒 120 回の刻みで姿勢を作り、描画の間は前後 2 つの姿勢を補間する。
 *  1 刻みの流れ: 意図（入力・用事・気まぐれ）→ 動きの元（歩容 / クリップ / 跳躍）→ 切り替えのならし → 尾と顔 → 骨を解く → 遅れて揺れる物。 */
import { Quaternion, Vector3 } from 'three';
import type { ActionName, CatAim, CatApi, CatDebug, CatInput, CatModelApi, CoatId, Emotion, Pose, World } from './types.ts';
import { CTL_SIZE, CatSolver, K, KS, SCALE, type Ctl, writePose } from './CatSkeleton.ts';
import { Blend, type Motion, Overlay, Player, REST, type Stance, loadMotion, place as placeAt, toLocal } from './CatAnimation.ts';
import { Drive } from './CatController.ts';
import { dilate } from './CatConfig.ts';
import { CLIMB, Foot, FootKeeper, Terrain } from './CatFootIK.ts';
import { Locomotion } from './CatLocomotion.ts';
import { Body, DOWN, type Dip, Flight, dipping, runway } from './CatJump.ts';
import { takeoff } from './CatLeaps.ts';
import { type Aim, Aimer, Coil, Ledge, TAP, hop, launch as plan } from './CatSpring.ts';
import { Jiggle, Tail } from './CatTailPhysics.ts';
import { Face } from './CatFacialAnimation.ts';
import { Mindset, PLACE, stanceOf } from './CatBehavior.ts';
import { EDGE, type Launch, Pilot } from './CatPilot.ts';
import { Dice, RAD, chase, clamp, rotY, rotZ, smooth, wrap } from './CatMath.ts';

export const TICK = 1 / 120;
/** 実寸の速さ (m/s) */
export const SPEED = { stalk: 0.22, walk: 0.48, trot: 0.95, run: 3.0, sprint: 4.7 } as const;
type Point = { x: number; y: number; z: number };
export class Cat implements CatApi {
  static async create(model: CatModelApi, world: World, base = './cat/') {
    const cat = new Cat(model, world, await loadMotion(base));
    cat.dice.seed((Math.random() * 0x7fffffff) | 1); // 開くたびに違う過ごし方をする。place() で決まった種に戻る
    return cat;
  }
  readonly debug: CatDebug;
  readonly solver: CatSolver;
  private drive = new Drive();
  private loco: Locomotion;
  private feet: Foot[];
  private terrain: Terrain;
  private tail: Tail;
  private jiggle: Jiggle;
  private face: Face;
  private blend = new Blend();
  private keep: FootKeeper;
  private player: Player;
  private overlay = new Overlay();
  private body: Body;
  /** いまの（または最後の）跳躍 */ private jumper!: Flight;
  private coil: Coil;
  private ledge: Ledge;
  private aimer: Aimer;
  /** 溜めている間の狙いと、外へ見せる印 */
  private goal: Aim | null = null;
  private readonly mark: CatAim = { x: 0, y: 0, z: 0, kind: 'leap', charge: 0 };
  /** 押されているか、押してからの秒数、狙いの中心の向き */
  private holding = false;
  private held = 0;
  private course = 0;
  /** 踏み切ったときの、跳ぶ向きの座標の原点 */ private from = [0, 0];
  /** 自分から溜めて跳ぶときの、溜める秒数。0 なら人が押している */ private self = 0;
  /** 狙って開いた瞳孔 0-1 */ private wide = 0;
  private pilot: Pilot;
  private mind: Mindset;
  private readonly dice = new Dice();
  private c: Ctl = new Float64Array(CTL_SIZE);
  private order: Int32Array;
  private a: Pose;
  private b: Pose;
  private left = 0;
  private footing: Foot[];
  private jumping = false;
  private origin = { x: 0, y: 0, z: 0, yaw: 0 };
  private life = 1;
  private turn = 1;
  private own = 1;
  private puff = 0;
  private purring = 0;
  private stroke = 0;
  private pressure = 0;
  private startled = 0;
  private tailMood: Emotion | null = null;
  private mood: Emotion = 'calm';
  private luxAt = 0;
  private ticks = 0;
  private lift = [0, 0, 0, 0];
  private gaze: Point | null = null;
  private fidget = { x: 0, y: 0, r: 0, next: 3 };
  private tmp = new Vector3();
  private ball = { x: 0, y: 0, z: 0 };

  constructor(
    readonly model: CatModelApi,
    private world: World,
    private M: Motion,
  ) {
    // まぶたは、画面では既定の 15 度だと、くつろいだ半目が怒って見える
    const S = (this.solver = new CatSolver(M.rig, { margin: 0.009, lidRoll: 28 })),
      T = (this.terrain = new Terrain(world)),
      h = (n: string) => S.T[S.id[n]].z;
    this.feet = [
      new Foot('左後', false, 0, h('foot_l')),
      new Foot('右後', false, 1, h('foot_r')),
      new Foot('左前', true, 0, h('hand_l')),
      new Foot('右前', true, 1, h('hand_r')),
    ];
    const f = this.feet;
    this.footing = [f[2], f[3], f[0], f[1]];
    this.loco = new Locomotion(M.gaits, M.std, M.tailWalk, S, this.drive, f, T);
    this.tail = new Tail(S, T, this.dice);
    this.jiggle = new Jiggle(S);
    this.face = new Face(S, this.dice);
    this.keep = new FootKeeper(f, T, S);
    this.player = new Player(M);
    this.body = new Body(S, M.std);
    this.coil = new Coil(S, M.std, f, T);
    this.ledge = new Ledge(M);
    this.aimer = new Aimer(T);
    this.pilot = new Pilot(this.drive, this.loco, f, T, world, this.face);
    this.mind = new Mindset(this.dice, M, (kind) => this.loco.ground < 0.2 && this.pilot.nearest(kind, 9) !== null);
    this.order = Int32Array.from(model.skeleton.bones, (b) => S.id[b.name] ?? -1);
    const n = this.order.length,
      pose = (): Pose => ({ local: new Float32Array(n * 7), root: new Float32Array(7), morphs: { breathe: 0, pupil_dilate: 0, puff: 0 } });
    this.a = pose();
    this.b = pose();
    this.debug = {
      action: 'Idle',
      clip: '',
      gait: 'stand',
      speed: 0,
      emotion: 'calm',
      pupil: 0.34,
      phase: 0,
      feet: f.map((x) => ({ name: x.name, x: 0, y: 0, z: 0, planted: true, tx: 0, ty: 0, tz: 0, slip: 0, load: 0 })),
      timeScale: 1,
      paused: false,
      step: (k = 1) => {
        for (let i = 0; i < k; i++) this.tick();
        this.model.applyPose(this.b, this.b, 1);
      },
    };
    this.place(0, 0, 0, 0);
  }

  // ------------------------------------------------------------ ゲームから使う入口
  move(dirX: number, dirZ: number, speed: number) {
    const go = speed > 0.01 && (dirX !== 0 || dirZ !== 0),
      u = this.pilot.user;
    // 毎フレーム呼ばれるので、跳ぶ用意や縁での待ちは消さない
    if (go && this.self) this.cancelCharge();
    if (go) this.pilot.errand = this.pilot.auto = null;
    u.speed = go ? speed : 0;
    u.yaw = go ? Math.atan2(dirX, dirZ) / RAD : null;
    u.stalk = go && speed <= 0.3;
    if (go) {
      this.wish = '';
      this.mind.told(4);
      this.rise();
    }
  }
  /** キーの状態からまとめて渡すとき用 */
  input(i: CatInput) {
    this.move(i.moveX, i.moveZ, Math.min(1, Math.hypot(i.moveX, i.moveZ)) * (i.stalk ? SPEED.stalk : i.run ? SPEED.run : SPEED.walk));
    if (i.jump) this.jump();
  }
  /** 押している間は溜め、離すと跳ぶ。短ければ jump() と同じ */
  charge(on: boolean) {
    if (on === this.holding) return;
    if (on && this.ledge.on) {
      this.letGo = true;
      return;
    }
    this.holding = on;
    if (on) {
      this.held = 0;
      this.mind.told(6);
      this.pilot.errand = this.pilot.auto = null;
      return;
    }
    const k = this.coil;
    if (!k.on) {
      this.pilot.still = false;
      this.jump();
    } else if (k.t < TAP) {
      // もう沈んでいる分を飛ばして、そのまま踏み切る
      const go = this.pilot.hop();
      if (go === 'wall') {
        // 壁の前では、沈みきってから真上へ跳ぶ
        k.go = true;
        k.least = 0.34;
        return;
      }
      this.leave();
      if (!go) return;
      this.launch(go);
      this.jumper.skip(k.t);
    } else k.go = true;
  }
  /** 溜めるのをやめて、立ち姿に戻る */
  cancelCharge() {
    this.holding = this.pilot.still = false;
    this.self = 0;
    if (this.coil.on) this.leave();
  }
  /** 溜めている間の、着地点の印。届く所が無ければ null */
  get aim(): Readonly<CatAim> | null {
    const g = this.goal,
      u = this.unit;
    if (!this.coil.on || !g || g.kind === 'wall' || this.coil.t < TAP) return null;
    const e = g.yaw * RAD;
    return Object.assign(this.mark, { x: (g.x + Math.sin(e) * 0.07) * u, y: g.z * u, z: -(g.y - Math.cos(e) * 0.07) * u, kind: g.kind === 'climb' ? 'climb' : 'leap', charge: this.coil.full });
  }
  jump(x?: number, y?: number, z?: number): boolean {
    const p = this.pilot;
    if (this.jumping && x === undefined) this.again = 0.45; // 着地の間際に押された分は、着いてから跳ぶ
    if (this.jumping || this.ledge.on || p.leap || this.player.act?.lock) return false;
    if (this.coil.on) this.cancelCharge();
    const u = this.unit,
      t = x !== undefined && z !== undefined ? p.landing(x / u, -z / u, y === undefined ? undefined : y / u) : p.seek();
    if (!t) return false;
    p.errand = null;
    p.leap = t;
    this.mind.told(6);
    this.rise();
    return true;
  }
  private standingAt() {
    const s = this.drive.s;
    return this.started ? this.player.at : { x: s[0], y: s[1], z: this.loco.ground, yaw: s[2] };
  }
  /** 真上で逆さに構え、四つ足で今いる場所に降りる。台の縁など、足場が足りない所では始めない。 */
  righting(): boolean {
    if (this.mode || this.player.act?.lock) return false;
    const unit = this.unit, { x, y, z, yaw } = this.standingAt();
    if (!this.terrain.room(x, y, z, yaw, 0.012)) return false;
    this.spawn(x * unit, z * unit, -y * unit, yaw * RAD, true);
    return true;
  }
  /** 衝突時の速度で縁まで滑り、そこからは水平の勢いを保って落ちる。床や進路が読めなければ始めない。 */
  push(vx: number, vz: number): boolean {
    if (this.mode || this.holding || this.player.act?.lock || this.stance !== 'stand') return false;
    const speed = Math.hypot(vx, vz), unit = this.unit;
    if (!Number.isFinite(speed) || speed < 0.35 * this.model.scale) return false;
    const { x, y, z, yaw } = this.standingAt();
    const v = Math.min(speed / unit, 3.5), dx = vx / speed, dy = -vz / speed;
    // 体勢を立て直せる距離より先にある縁は越えない。
    const range = Math.min(0.62, v * v / 5), f = FOOTING;
    let edge = 0, floor = z;
    for (let d = 0.02; d <= range; d += 0.02) {
      if (!this.terrain.probe(x + dx * d, y + dy * d, z + 0.04, f)) return false;
      if (f.z < z - 0.05) {
        edge = d - 0.01;
        floor = f.z;
        break;
      }
    }
    if (!edge || z - floor < 0.8 / SCALE) return false;
    // 斜めや後ろへ押されると、根元が縁を越えた後も前後の足で少し長く支えられる。
    const side = dx * Math.cos(yaw * RAD) + dy * Math.sin(yaw * RAD),
      forward = dx * Math.sin(yaw * RAD) - dy * Math.cos(yaw * RAD),
      support = Math.max(0.21 * forward, -0.34 * forward, 0.04),
      shove = { vx: dx * v, vy: dy * v, slide: (edge + support) / v, side },
      flight = takeoff(this.body, { rise: floor - z, dist: 0, run: 0, shove }),
      reach = v * flight.slideTime(flight.t2);
    for (let d = edge + 0.04; d < reach; d += 0.05) {
      if (!this.terrain.probe(x + dx * d, y + dy * d, z + 0.04, f) || Math.abs(f.z - floor) > 0.035) return false;
    }
    if (!this.terrain.room(x + dx * reach, y + dy * reach, floor, yaw)) return false;
    this.pilot.clear();
    this.player.reset();
    this.started = this.failed = false;
    this.mind.told(5);
    Object.assign(this.origin, { x, y, z, yaw });
    this.from = [x, y];
    this.jumper = flight;
    this.jumping = true;
    this.entering = 0.055;
    return true;
  }
  sit() {
    this.play('Sit');
  }
  loaf() {
    this.play('Loaf');
  }
  lie() {
    this.play('LieDown');
  }
  sleep() {
    this.play('Sleep');
  }
  bellyUp() {
    this.play('BellyUp');
  }
  rubChest() {
    if (this.stance !== 'belly' || !this.player.step?.hold) return;
    if (!this.stroke) this.mind.told(60);
    this.stroke = 0.42;
    this.purring = Math.max(this.purring, 2.5);
  }
  bellyRub() {
    this.play('BellyRub');
  }
  stand() {
    this.play('Idle');
  }
  meow() {
    this.play('Meow');
  }
  hiss() {
    this.play('Hiss');
  }
  groom() {
    this.play('Groom');
  }
  stretch() {
    this.play('Stretch');
  }
  /** 前足で軽く叩く。後ろ足で立ち上がっている間は、続けて呼ぶほど手数が増える（1 発 → 3 発 → 7 発） */
  swat() {
    if (this.stance === 'rear') this.boxing = 0.6;
    else this.play('PawTap');
  }
  /** 片手の大きな猫パンチ。true で振りかぶったまま溜め、false で振り下ろす（2 発）。叩いている間にもう一度呼ぶと、同じ手で続ける */
  slap(on = true) {
    const p = this.player,
      { chain } = p;
    if (!on) p.hold = false;
    else if (chain && !p.next) {
      if (p.clock > (chain.pause ?? 0) + 0.03) p.more = Math.min(3, p.more + 1);
    } else if (this.play(this.stance === 'rear' ? 'RearSlap' : 'PawSlap')) p.hold = true;
  }
  get slapping() {
    return this.player.chain !== null;
  }
  /** 後ろ足で立ち上がり、両方の前足を胸の前に上げる。stand() か move() で下りる */
  rear() {
    this.play('Rear');
  }
  /** 立ったまま叩くよう頼まれて、まだ始めていない残り時間（秒）と、次に先に出す手 */
  private boxing = 0;
  private lead = 0;
  private box(h: number) {
    const p = this.player,
      last = p.act ? BOUTS.findIndex(([n]) => n === p.act!.name) : -1;
    this.boxing -= h;
    if (p.stance !== 'rear' || p.next || p.moving || (p.act && (last < 0 || p.clock < BOUTS[last][1]))) return;
    this.boxing = 0;
    this.mind.told(6);
    const a = this.mind.find(`Rear_${BOUTS[Math.min(last + 1, 2)][0].slice(4)}_${(this.lead ^= 1) ? 'L' : 'R'}`);
    if (a) p.go('rear', a, this.dice);
  }
  scratch() {
    this.play('ScratchWall');
  }
  /** 近くの器まで歩いて行き、しゃがんで食べる・飲む。器が無ければ、その場で行う */
  eat() {
    this.play('Eat');
  }
  drink() {
    this.play('Drink');
  }
  /** 近くのトイレへ行き、掘って用を足し、向き直って砂をかける。無ければ、その場でしゃがむ */
  toilet() {
    this.play('Toilet');
  }
  /** 近くの柱へ行って、頬をこすりつける。柱が無ければ、尾を立てて震わせる */
  rub() {
    this.play('Rub');
  }
  purr() {
    this.play('Purr');
  }
  lookAt(target: Point | null) {
    this.gaze = target && { x: target.x, y: target.y, z: target.z };
  }
  hear(x: number, y: number, z: number, loudness: number) {
    const u = this.unit;
    this.face.hear(x / u, -z / u, y / u, loudness);
    this.mind.told(0);
    const d = Math.hypot(x - this.b.root[0], z - this.b.root[2]);
    if (loudness > 0.9 && d < 1.2 && !this.jumping && !this.player.act?.lock && this.stance === 'stand' && this.drive.s[3] < 0.3) this.play('Startle');
  }
  setEmotion(e: Emotion) {
    if (e === 'startled' && this.mood !== e && this.stance === 'stand' && !this.jumping) this.play('Startle');
    this.mood = e;
    this.mind.mind.mood = e;
    this.face.mood = e;
    this.tail.mood = this.tailMood ?? e;
    this.loco.posture.set(POSTURE[e]);
    if (e === 'startled') this.startled = 1;
  }
  setTail(e: Emotion | null) {
    this.tailMood = e;
    this.tail.mood = e ?? this.mood;
  }
  setCoat(coat: CoatId) {
    this.model.setLook({ coat });
  }

  play(action: ActionName): boolean {
    const n = action.replace(/_/g, '').toLowerCase(),
      p = this.player;
    if (this.holding || this.coil.on) this.cancelCharge();
    if (n === 'righting') return this.righting();
    if (p.act?.lock || this.jumping || this.ledge.on) {
      this.wish = action;
      return true;
    }
    const go = GO[n];
    if (go) {
      this.pilot.stroll(go[1], go[0], go[2]);
      this.rise();
      return true;
    }
    const a = this.mind.find(action);
    if (a?.over && (this.drive.s[3] > 0.12 || this.pilot.user.speed > 0)) return this.act(action);
    // 鳴くなど、顔だけの動作を頼まれたら、頭を下げているしぐさは切り上げて顔を上げる
    if (a?.over && p.act && !p.act.over) p.go(p.act.stance, null, this.dice, 1.5);
    this.pilot.clear();
    if (n === 'jump' || n === 'land') return this.jump();
    if (n === 'runjump') {
      this.pilot.stroll(0, SPEED.run, 12);
      this.pilot.leapLater(1.1);
      this.rise();
      return true;
    }
    if (a?.name === 'BellyRub') {
      if (p.act === a) return true;
      this.purring = 0;
      this.mind.told(20);
    }
    if (n === 'sleep') {
      const to: Stance = p.stance === 'side' || p.stance === 'belly' || (p.has('side') && this.dice.chance(0.15)) ? 'side' : 'curl';
      this.mind.told(120);
      this.mind.mind.tired = Math.max(this.mind.mind.tired, 0.8);
      return this.settleIn(to);
    }
    const s = stanceOf(n);
    if (s) {
      this.mind.told(s === 'stand' ? 0 : s === 'rear' ? 6 : 60);
      return this.settleIn(p.has(s) ? s : 'lie');
    }
    if (n === 'purr') {
      this.purring = 14;
      if (this.stance !== 'sit' && this.stance !== 'stand') {
        this.face.slowBlink();
        return true;
      }
    }
    if (n === 'scratchwall') {
      const k = this.pilot.nearest('scratch', 5);
      if (k) return this.visit(k, 'ScratchWall');
      return this.act('ScratchFloor');
    }
    const place = Object.keys(PLACE).find((k) => k.toLowerCase() === n);
    if (place) {
      this.mind.told(30);
      return this.errand(place) || this.act(n === 'rub' ? 'TailQuiver' : place);
    }
    if (n === 'lookaround') {
      this.mind.told(0);
      return this.act(action);
    }
    if (n === 'climb') {
      const k = this.pilot.nearest('climb', 6);
      return k ? this.visit(k, 'Climb') : false;
    }
    return this.act(action);
  }

  place(x: number, y: number, z: number, yaw: number) {
    this.spawn(x, y, z, yaw, false);
  }
  private spawn(x: number, y: number, z: number, yaw: number, inverted: boolean) {
    const u = (this.terrain.unit = SCALE * this.model.scale);
    this.dice.seed();
    this.drive.reset(x / u, -z / u, yaw / RAD);
    this.player.reset();
    this.overlay.reset();
    this.blend.reset();
    this.tail.reset();
    this.jiggle.reset();
    this.face.reset();
    this.mind.reset();
    this.jumping = this.started = this.enter = this.anchor = this.failed = false;
    this.holding = this.letGo = this.coil.on = this.ledge.on = this.pilot.still = false;
    this.goal = null;
    this.held = this.wide = this.self = this.boxing = this.lead = 0;
    this.entering = this.again = 0;
    this.wish = '';
    this.pilot.clear();
    this.gaze = null;
    this.life = this.turn = this.own = 1;
    this.puff = this.purring = this.startled = this.ticks = this.luxAt = this.left = 0;
    this.stroke = this.pressure = 0;
    this.lift.fill(0);
    this.ease = 0;
    this.shiftNow.set(0, 0, 0);
    for (const p of [...this.pull, ...this.pullV]) p.set(0, 0, 0);
    Object.assign(this.fidget, { x: 0, y: 0, r: 0, next: 3 });
    this.loco.reset(y / u);
    this.solver.commit(false);
    if (inverted) {
      // 置き直した最初のコマから逆さの姿勢にする。床にいたときの足止めや尾の慣性を持ち越さない。
      const height = 1.5 / SCALE;
      Object.assign(this.origin, { x: x / u, y: -z / u, z: y / u + height, yaw: yaw / RAD });
      this.jumper = takeoff(this.body, { inverted: true, dist: 0, rise: -height, run: 0 });
      this.jumping = true;
      this.turn = this.own = 0;
      this.mind.told(6);
    }
    this.tick();
    this.a.local.set(this.b.local);
    this.a.root.set(this.b.root);
    Object.assign(this.a.morphs, this.b.morphs);
    this.model.applyPose(this.b, this.b, 1);
  }
  update(dt: number) {
    const d = this.debug;
    if (d.paused) return;
    this.left += Math.min(dt, 0.25) * d.timeScale;
    let n = 0;
    while (this.left >= TICK) {
      this.left -= TICK;
      if (n++ < 40) this.tick();
    }
    this.model.applyPose(this.a, this.b, this.left / TICK);
  }

  // ------------------------------------------------------------ 意図
  /** 1 作業寸法の実寸 (m) */
  private get unit() {
    return this.terrain.unit;
  }
  /** 溜め・縁・跳躍の間は、歩きやクリップより優先する */
  private get mode(): keyof typeof MODE | null {
    return this.coil.on ? 'charge' : this.ledge.on ? 'ledge' : this.jumping ? 'jump' : null;
  }
  private get stance(): Stance {
    return this.player.active ? this.player.stance : 'stand';
  }
  /** 座っていれば立つ */
  private rise() {
    const p = this.player;
    if (p.active && !p.act?.lock && !(p.moving && p.stance === 'stand')) p.go('stand', null, this.dice, p.stance === 'stand' || p.stance === 'sit' ? 1.5 : 2);
  }
  private settleIn(s: Stance) {
    if (s === 'stand') {
      this.rise();
      return true;
    }
    if (this.player.active && !this.player.moving && this.player.stance === s && !this.player.act) return true;
    return this.player.go(s, null, this.dice);
  }
  /** 名前の動作を始める。歩いているときや別の姿勢では、顔だけで出せる物は重ねて出す */
  private act(name: string): boolean {
    if (name.replace(/_/g, '').toLowerCase() === 'lookaround') {
      this.face.lookAround();
      return true;
    }
    const a = this.mind.find(name);
    if (!a) return false;
    const busy = this.drive.s[3] > 0.12 || this.pilot.user.speed > 0;
    if (a.over && (busy || this.stance !== a.stance || a.over === 'always')) {
      this.mind.did(a);
      return this.overlay.start(a, this.M.clips.get(a.clips[0])!);
    }
    // 飛びかかる先がふさがっていれば、前足で触るだけにする
    if (a.name === 'Pounce') {
      const s = this.drive.s,
        y = s[2] * RAD;
      if (!this.pilot.open(s[0] + Math.sin(y) * 1.9, s[1] - Math.cos(y) * 1.9, this.loco.ground + 0.34)) return this.act('PawTap');
    }
    if (busy) this.pilot.user.speed = 0;
    this.mind.did(a);
    // 立ち姿からは直接転がる。既に伏せていれば、伏せから始まる元の動きをそのまま使う。
    if (a.name === 'RollOver' && this.player.has('belly') && ['stand', 'side', 'belly'].includes(this.stance)) {
      return this.player.go('belly', { ...a, start: 1.45, end: 'lie' }, this.dice);
    }
    return this.player.go(a.stance, a, this.dice);
  }
  /** 台や爪とぎの正面へ歩いて行き、位置をぴったり合わせてから動作を始める */
  private visit(k: World['spots'][number], name: string) {
    this.actAt(this.pilot.front(k, 0.56), 0.05, name);
    this.rise();
    return true;
  }
  /** at まで歩き、その場所と向きにぴったり合わせて動作を始める。near は、着いたとみなす距離 */
  private actAt(at: { x: number; y: number; yaw: number }, near: number, name: string) {
    this.pilot.errand = {
      ...at,
      near,
      time: 0,
      then: () => {
        this.moor(at);
        this.act(name);
      },
    };
  }
  private anchor = false;
  /** 決まった場所（器・トイレ・柱）へ歩いて行って行う用事。場所が無ければ false */
  private errand(name: string): boolean {
    const k = this.loco.ground < 0.2 ? this.pilot.nearest(PLACE[name], 9) : null;
    if (!k) return false;
    if (name === 'Rub') return this.rubOn(k);
    const nx = k.nx,
      ny = -k.nz,
      { bowl, sand } = this.M.marks,
      // クリップの器・穴が、場所 k に重なる所
      at = this.pilot.front(k, name === 'Toilet' ? -sand.dig : -bowl.y);
    this.pilot.approach(at, nx, ny, () => {
      this.moor(at);
      this.act(name === 'Toilet' ? 'Dig' : name);
      if (name === 'Toilet')
        this.mind.then({ soon: true, run: () => this.ahead(-sand.dig + sand.squat, 0, 'Toilet') }, { soon: true, run: () => this.ahead(-sand.dig - sand.squat, 180, 'Cover') });
      else if (name === 'Eat') this.mind.then('sit', 'WashFace');
    });
    this.rise();
    return true;
  }
  /** 掘ったあと、穴の上まで進んでしゃがむ。用を足したら、もう少し進んで向き直り、砂をかける */
  private ahead(far: number, turn: number, name: string) {
    const s = this.drive.s,
      a = s[2] * RAD;
    this.actAt({ x: s[0] + Math.sin(a) * far, y: s[1] - Math.cos(a) * far, yaw: s[2] + turn }, 0.06, name);
  }
  /** 柱が左前か右前に来るように立って、頬をこすりつける。いま居る側から近づく */
  private rubOn(k: World['spots'][number]): boolean {
    const u = this.unit,
      s = this.drive.s,
      r = k.radius ?? 0.068,
      // 柱の中心（場所 k は、柱の表面にある）
      px = (k.x - k.nx * r) / u,
      py = -(k.z - k.nz * r) / u,
      // 柱が太いほど離れて立ち、頬の当たる所をクリップの柱と合わせる
      { rub } = this.M.marks,
      side = rub.x - rub.r + r / u,
      far = Math.hypot(side, rub.y),
      l = Math.hypot(s[0] - px, s[1] - py) || 1,
      hand = this.dice.chance(0.5) ? 1 : -1,
      x = px + ((s[0] - px) / l) * far,
      y = py + ((s[1] - py) / l) * far,
      at = { x, y, yaw: Math.atan2(px - x, y - py) / RAD - (hand * Math.atan2(side, -rub.y)) / RAD };
    // 柱へまっすぐ近づくと、胸が先に当たって止まる。少し手前から、柱の脇を通る向きで入る
    const fx = Math.sin(at.yaw * RAD),
      fy = -Math.cos(at.yaw * RAD);
    this.pilot.approach({ ...at, x: x - fx * 0.5, y: y - fy * 0.5 }, -fx, -fy, () =>
      this.pilot.approach(
        at,
        -fx,
        -fy,
        () => {
          this.moor(at);
          this.act(hand > 0 ? 'Rub_Cheek_L' : 'Rub_Cheek_R');
        },
        true,
      ),
    );
    this.rise();
    return true;
  }
  /** 動作を、この場所と向きにぴったり合わせて始める */
  private moor(at: { x: number; y: number; yaw: number }) {
    Object.assign(this.origin, at, { yaw: this.drive.s[2] + wrap(at.yaw - this.drive.s[2]) });
    this.anchor = true;
  }
  /** 気ままに少し歩く。高い所にいれば、先に降りる */
  private stroll() {
    if (this.loco.ground > 0.2) {
      this.pilot.leap = this.pilot.seek(true);
      return;
    }
    const range = (a: number, b: number) => this.dice.range(a, b);
    this.pilot.wander(range, () => {
      const k = this.dice.next();
      if (k < 0.4) this.act('Sniff');
      else if (k < 0.65) this.act('LookAround');
      else if (k < 0.85) this.pilot.wander(range, () => this.act('Sniff'));
    });
  }
  /** 近くの爪とぎや箱・台まで行って、使う */
  private explore() {
    const u = this.unit,
      s = this.drive.s,
      near = this.world.spots.filter((k) => (k.kind === 'perch' || k.kind === 'scratch') && k.height < (k.charge ? 1.1 : 0.5) && Math.hypot(k.x / u - s[0], -k.z / u - s[1]) < 7);
    if (this.loco.ground > 0.2 || !near.length) return this.stroll();
    const k = near[Math.floor(this.dice.next() * near.length)];
    if (k.kind === 'scratch') {
      this.visit(k, 'ScratchWall');
      return;
    }
    // 正面まで歩き、嗅いでから跳び乗り、座って見回す
    this.pilot.errand = {
      ...this.pilot.front(k, k.charge ? 1.3 : 0.95),
      near: 0.07,
      time: -8,
      then: () => {
        this.mind.then({ run: () => (k.charge ? this.spontaneous() : this.hopOnto(k)) }, this.dice.chance(0.5) ? 'LookAround' : 'Sniff', 'sit', 'LookAround');
        this.act('Sniff');
      },
    };
  }
  /** 台 k の上へ跳ぶ */
  private hopOnto(k: Point) {
    const u = this.unit;
    this.pilot.leap = this.pilot.landing(k.x / u, -k.z / u, k.y / u);
  }
  /** 押されなくても、自分から溜めて跳ぶ */
  private spontaneous() {
    this.holding = true;
    this.held = 0;
    this.self = this.dice.range(0.75, 1.3);
  }
  private launch(l: Launch) {
    const s = this.drive.s,
      z = this.loco.ground,
      o = Object.assign(this.origin, { x: s[0], y: s[1], z, yaw: s[2] }),
      rise = l.reach ? l.rise : 0;
    this.failed = !l.reach;
    this.jumping = true;
    if (l.run > 0) {
      this.jumper = takeoff(this.body, { dist: Flight.reach(l.reach ? l.dist : Math.min(l.dist, 0.7), true), rise, run: l.run, edge: rise < -0.1 ? this.brink(o.x, o.y, z, o.yaw) : 0 });
      this.entering = 0.13;
      return;
    }
    // 沈みながら、いまの勢いで少し進んだ所から踏み切る。縁や壁に近ければ、その手前まで
    const down = rise < DOWN,
      time = dipping(rise),
      fx = Math.sin(l.yaw * RAD),
      fy = -Math.cos(l.yaw * RAD),
      // 届かない高さは、途中まで跳んで同じ床に戻る
      far = l.reach ? l.dist : Math.min(l.dist, 0.7),
      rim = rise > 0.15 ? this.aimer.rim(o.x, o.y, z, l.yaw, far, z + rise) : null,
      edge = down ? this.brink(o.x, o.y, z, l.yaw) : 0,
      room = down ? edge - EDGE : (rim?.d ?? far) - 0.42,
      // 進みながらなら、後足を体の下へ深く踏み込む
      deep = down ? 0 : 0.08 * smooth(0.2, 0.8, s[3]),
      lead = clamp(runway(s[3], time) + deep / 2, 0, Math.max(0, room));
    o.x += fx * lead;
    o.y += fy * lead;
    o.yaw = l.yaw;
    if (rim) rim.d -= lead;
    const from = wrap(s[2] - l.yaw),
      // 縁まで詰められ、前足の先まで同じ床なら、上へ蹴らずに胸から降りる。
      lower = rise < -0.25 && edge - lead < 0.76 && this.clearDrop(edge - lead, far - lead, rise),
      advance = lower ? clamp(edge - lead - EDGE, 0, 0.33) : 0,
      dip: Dip = { time, pace: s[3], lead, from, feet: [], yaws: [], knee: 6 };
    this.gather = this.feet.map((f, i) => {
      // 立ち姿の置き場所から離れすぎた足と、宙にある足だけを踏み替える
      const k = f.pos,
        stride = lower ? advance + (f.front ? 0 : 0.205) : f.front ? 0 : deep,
        home = new Vector3(this.M.std[k], this.M.std[k + 1] - stride, this.M.std[k + 2]),
        now = toLocal(f.at, o),
        moves = f.at.z - f.h0 - f.z > 0.006 || Math.hypot(now.x - home.x, now.y - home.y) > (f.front ? 0.1 : 0.06);
      dip.feet[i] = moves ? home : now;
      dip.yaws[i] = moves ? 0 : from;
      return moves;
    });
    this.from = [o.x, o.y];
    this.jumper = takeoff(this.body, down ? { dist: Flight.reach(far - lead, false), rise, run: 0, edge: edge - lead, dip, advance: lower ? advance : undefined } : hop(Math.max(0.1, far - lead), rise, dip, rim, l.yaw));
    this.entering = 0.13;
  }
  /** 途中に段があれば、Pilot が見積もった放物線でそこを跳び越す。 */
  private clearDrop(edge: number, far: number, rise: number) {
    const o = this.origin,
      fx = Math.sin(o.yaw * RAD),
      fy = -Math.cos(o.yaw * RAD);
    if (far - edge < 0.42 || far - edge > 0.95 + 0.4 * -rise) return false;
    for (let d = edge + 0.04; d < far + 0.52; d += 0.08) {
      if (!this.terrain.probe(o.x + fx * d, o.y + fy * d, o.z + 0.05, FOOTING) || Math.abs(FOOTING.z - o.z - rise) > 0.04) return false;
    }
    return true;
  }
  /** (x, y) から yaw の向きに、床が切れる所までの距離 */
  private brink(x: number, y: number, z: number, yaw: number) {
    const a = yaw * RAD;
    let d = 0.1;
    while (d < 1.2 && this.terrain.probe(x + Math.sin(a) * d, y - Math.cos(a) * d, z + 0.05, FOOTING) && FOOTING.z > z - 0.1) d += 0.03;
    return d;
  }
  /** 踏み切る前に踏み替える足 */
  private gather: boolean[] = [];
  // ------------------------------------------------------------ 溜めて跳ぶ
  /** 押されている間の世話。立ち止まってから、溜めの姿勢に入る */
  private brace(h: number) {
    const k = this.coil,
      D = this.drive,
      p = this.player;
    if (k.on) {
      if (this.self && k.t > this.self) {
        this.holding = false;
        this.self = 0;
        k.go = true;
      }
      // 向き直る途中で離されたら、跳ぶ向きが体の前に来るまで回りきってから蹴る
      if (k.go && k.ready && Math.abs(wrap(this.course - k.at.yaw)) < AHEAD) this.spring();
      return;
    }
    if (!this.holding || this.jumping || this.ledge.on || p.act?.lock) return;
    this.held += h;
    if (D.s[3] > 0.25 && this.held < TAP) return; // 進んでいる間は、短く押したのか長く押したのかを待つ。短ければ、止まらずに跳ぶ
    this.pilot.still = true;
    this.pilot.leap = null;
    if (p.active && !(p.stance === 'sit' && p.step?.hold)) return this.rise();
    if (D.s[3] > 0.2) return;
    if (p.active) {
      Object.assign(this.origin, p.at);
      p.reset();
      this.started = false;
    } else Object.assign(this.origin, { x: D.s[0], y: D.s[1], z: this.loco.ground, yaw: D.s[2] });
    const o = this.origin;
    k.start(o.x, o.y, o.z, o.yaw);
    this.course = o.yaw;
    this.goal = null;
    this.entering = 0.17;
  }
  private crouch(h: number, c: Ctl) {
    const k = this.coil,
      a = k.at,
      u = this.pilot.user,
      D = this.drive;
    if (u.yaw !== null && u.speed > 0) this.course = u.yaw;
    if (!k.go && (this.ticks % 8 === 0 || !this.goal)) this.goal = this.search();
    const g = this.goal!,
      side = wrap((g.kind === 'wall' || g.kind === 'climb' ? g.yaw : Math.atan2(g.x - a.x, a.y - g.y) / RAD) - this.course),
      off = wrap(this.course + clamp(side, -12, 12) - a.yaw),
      away = Math.abs(wrap(this.course - a.yaw)) >= AHEAD;
    const rate = away ? (k.go ? 176 : 110) : 55;
    k.spin = k.t > TAP && (away || !k.go) ? clamp(off * 6, -rate, rate) : 0;
    D.s[2] = a.yaw;
    D.s[3] = D.s[4] = 0;
    // 目と頭は、狙う所を見上げる
    this.face.targetOn = true;
    this.face.target.set(g.x, g.y, g.kind === 'wall' ? a.z + 1.2 + 1.6 * k.full : g.z + 0.05);
    this.back(a);
    k.tick(h, c);
    if (this.entering) {
      this.fade(c, this.entering * 2, 0);
      this.keep.enter(c, 9);
      this.entering = 0;
    }
    this.keep.tick(h, c);
  }
  /** 溜めながら壁のほうへ向き直って、頭や肩が当たるときは、後ろに床がある限り下がる */
  private back(a: { x: number; y: number; z: number; yaw: number }) {
    const x = Math.sin(a.yaw * RAD),
      y = -Math.cos(a.yaw * RAD);
    for (const d of [0.44, 0.3]) {
      const p = this.tmp.set(a.x + x * d, a.y + y * d, a.z + 0.34),
        { x: px, y: py } = p;
      if (!this.terrain.push(p, 0.13)) continue;
      const far = Math.hypot(p.x - px, p.y - py),
        k = Math.min(1, 0.006 / Math.max(far, 1e-9)),
        nx = a.x + (p.x - px) * k,
        ny = a.y + (p.y - py) * k;
      if (!this.terrain.probe(nx - x * 0.16, ny - y * 0.16, a.z + 0.05, FOOTING) || Math.abs(FOOTING.z - a.z) > 0.03) return;
      a.x = nx;
      a.y = ny;
      return;
    }
  }
  /** いまの溜めで跳ぶ先。体の前から外れる向きには跳ばない */
  private search() {
    const { at, full, steps } = this.coil,
      hind = this.tmp.copy(steps[0].at).add(steps[1].at).multiplyScalar(0.5);
    return this.aimer.find(at.x, at.y, at.z, at.yaw + clamp(wrap(this.course - at.yaw), -30, 30), full, this.goal, hind);
  }
  /** 溜めから立ち姿へ */
  private leave() {
    const a = this.coil.at;
    this.coil.on = this.pilot.still = false;
    this.goal = null;
    this.land(a.x, a.y, a.z, a.yaw);
  }
  /** (x, y) に立っていることにして、歩容へ戻す。seconds は、歩容の構えへ移る長さ */
  private land(x: number, y: number, z: number, yaw: number, seconds?: number) {
    this.drive.reset(x, y, yaw);
    this.inside(x, y, z);
    this.loco.settle(seconds);
    this.loco.level(z);
    this.enter = true;
  }
  /** 高さ z の台の縁からはみ出して着いた足や、隣の段の側面に重なった足を、体の側の、踏める所まで寄せる（下の床や、宙で通り過ぎた段を踏んでいることにしない） */
  private inside(x: number, y: number, z: number) {
    for (const f of this.feet)
      for (let i = 0; i < 12 && (f.z < z - 0.05 || f.z > z + CLIMB) && Math.abs(f.at.z - f.h0 - z) < 0.06; i++) {
        const d = Math.hypot(x - f.at.x, y - f.at.y) || 1;
        f.at.x += ((x - f.at.x) / d) * 0.02;
        f.at.y += ((y - f.at.y) / d) * 0.02;
        if (this.terrain.probe(f.at.x, f.at.y, z + 0.06, FOOTING)) {
          f.z = FOOTING.z;
          f.n.copy(FOOTING.n);
        }
      }
  }
  /** 蹴り出す */
  private spring() {
    const k = this.coil,
      g = (this.goal = this.search());
    k.on = this.pilot.still = false;
    this.jumper = takeoff(this.body, plan(k, g, k.full, this.origin, this.M.marks.ledge.hand));
    this.from = [this.origin.x, this.origin.y];
    this.failed = g.kind === 'wall';
    this.jumping = true;
    this.entering = 0.06;
  }
  /** 縁で手を離す */
  private letGo = false;
  /** 縁に掴まっている・よじ登っている間 */
  private cling(h: number, c: Ctl) {
    const l = this.ledge,
      u = this.pilot.user,
      back = u.yaw !== null && u.speed > 0 && Math.abs(wrap(u.yaw - l.at.yaw)) > 115;
    if (u.speed > 0 && !back) l.wait = Math.min(l.wait, 0.2);
    if (l.loose && (this.letGo || back)) {
      if (l.haul || l.t > 0.2) return this.drop(h, c);
      l.wait = 9;
    }
    const got = l.tick(h, c),
      a = l.at.yaw * RAD;
    if (got === 'in') this.slam = Math.max(0, -this.jumper.vy - 1);
    if (this.slam) {
      // 壁へ向かう勢いは、縁に掛けた前足と、壁に着いた後足で、少し引き寄せられながら受け止める
      const t = l.since;
      for (const o of [K.pel_p, K.che_p, K.hd_p]) {
        // 頭は壁に当たらないよう、早く止めて少し引く
        const d = this.slam * (o === K.hd_p ? t * Math.exp(-t / 0.03) - 0.014 * smooth(0, 0.08, t) * (1 - smooth(0.14, 0.4, t)) : t * Math.exp(-t / 0.035));
        c[o] += Math.sin(a) * d;
        c[o + 1] -= Math.cos(a) * d;
      }
    }
    if (got === 'in' || got === 'haul') {
      const v = got === 'in' ? this.slam : 0;
      this.blend.start(c, got === 'in' ? 0.34 : 0.24, Math.sin(a) * v, -Math.cos(a) * v, v ? TICK : 0);
      this.keep.enter(c, 0.022, got === 'in' ? 2 : 1.5);
    }
    this.keep.tick(h, c);
    if (got !== 'done' && !(l.up && u.speed > 0)) return;
    l.on = this.letGo = false;
    this.land(c[K.root_p], c[K.root_p + 1], l.rim.z, l.at.yaw);
  }
  private drop(h: number, c: Ctl) {
    const l = this.ledge,
      com = this.tmp.set(c[K.pel_p] + c[K.che_p], c[K.pel_p + 1] + c[K.che_p + 1], c[K.pel_p + 2] + c[K.che_p + 2]).multiplyScalar(0.5),
      a = l.at.yaw * RAD,
      ok = this.terrain.probe(l.rim.x - Math.sin(a) * 0.76, l.rim.y + Math.cos(a) * 0.76, l.rim.z - 0.1, FOOTING);
    this.jumper = takeoff(this.body, l.drop(com, ok ? FOOTING.z : l.at.z, this.origin));
    l.on = this.letGo = false;
    this.jumping = true;
    this.entering = 0.14;
    this.fly(h, c);
  }
  private failed = false;
  /** 縁を掴んだときの、壁へ向かう速さ */ private slam = 0;
  private entering = 0;
  private again = 0;
  /** 跳んでいる間などに頼まれた動作。手が空いたら始める */
  private wish = '';

  // ------------------------------------------------------------ 1 刻み
  private tick() {
    const h = TICK,
      { c, solver: S, player: p, drive: D, face } = this;
    [this.a, this.b] = [this.b, this.a];
    this.ticks++;
    const unit = SCALE * this.model.scale;
    if (unit !== this.unit) this.resize(unit);
    const g = this.gaze;
    face.targetOn = !!g;
    if (g) face.target.set(g.x / unit, -g.z / unit, g.y / unit);
    const w = this.world.viewer;
    face.viewerOn = !!w;
    if (w) face.viewer.set(w.x / unit, -w.z / unit, w.y / unit);
    face.spots = this.world.spots;
    face.unit = unit;
    face.stalk = p.active ? 0 : this.loco.stalk;
    if (this.wish && !this.jumping && !p.act?.lock) {
      const name = this.wish;
      this.wish = '';
      this.play(name);
    }
    this.brace(h);
    if (this.boxing > 0) this.box(h);
    const off = this.pilot.steer(h, p.active, this.mode !== null);
    if (off) this.launch(off);
    const free = !this.mode && !this.holding && this.pilot.idle && !p.busy && D.s[3] < 0.05 && !face.surveying,
      idea = this.mind.tick(h, this.stance, D.s[3], free);
    if (typeof idea === 'string') {
      const s = stanceOf(idea);
      if (idea === 'wander') this.stroll();
      else if (idea === 'visit') this.explore();
      else if (idea in PLACE) this.errand(idea);
      else if (s) this.settleIn(s);
      else this.act(idea);
    } else idea?.run();

    let life = 1,
      turn = 1,
      own = 1,
      stiff = 1 + 0.32 * Math.min(5, D.s[3]);
    const mode = this.mode;
    if (mode) {
      if (mode === 'charge') this.crouch(h, c);
      else if (mode === 'ledge') this.cling(h, c);
      else this.fly(h, c);
      ({ life, turn, own, stiff } = MODE[mode]);
    } else if (p.active && this.resting()) {
      const reared = p.stance === 'rear',
        got = p.tick(h, c);
      if (got === null) this.stop();
      else {
        const k = p.step!,
          a = k.act;
        this.petting(h, c);
        this.adapt(h, c);
        if (a?.bowl) this.sip(c);
        this.settleDown(h, c, k.hold ? p.stance : null);
        if (got !== 'same') {
          this.blend.start(c, got.blend * 2.2);
          this.keep.enter(c, reared && p.stance === 'rear' ? 9 : undefined); // 立ち上がっている間は、宙の前足を踏み替えとして扱わない
        }
        this.keep.tick(h, c);
        if (a) {
          life = a.life ?? 0.25;
          turn = a.turn ?? 0;
          own = a.tail ?? 0;
          stiff *= a.taut ?? 1;
        } else if (k.hold) {
          // 眠っている間は、胸や腰と同じクリップの寝息を使う。音に気づいたら耳を向ける。
          life = REST[p.stance].asleep && !face.listening ? 0 : p.stance === 'belly' ? 0.25 : 1;
          turn = REST[p.stance].turn;
          own = 0;
        } else {
          life = k.to === 'belly' ? 0.12 : 0.8;
          // 頬を床に着けて寝返りを打つ間は、周囲を見回さず、尾も床に沿わせる。
          const low = REST[k.from].asleep || REST[k.to].asleep || k.to === 'belly';
          turn = low ? 0 : 0.35;
          own = low ? 0 : 0.2;
        }
      }
    }
    if (!this.mode && !(p.active && this.started)) this.roam(h, c); // 跳躍や縁が、この刻みで終わっていることもある
    this.life += (life - this.life) * chase(h, 0.12);
    this.turn += (turn - this.turn) * chase(h, 0.16);
    this.own += (own - this.own) * chase(h, 0.2);
    this.blend.tick(h, c);
    this.overlay.tick(h, c);

    const asleep =
      p.active && REST[p.stance].asleep && !face.listening ? 1 : p.active && p.stance === 'loaf' ? 0.28 + 0.4 * this.mind.mind.tired : 0;
    face.drowse += (asleep - face.drowse) * chase(h, asleep > face.drowse ? 1.6 : 0.15);
    this.purring = Math.max(0, this.purring - h);
    face.purr += ((this.purring > 0 ? 1 : 0) - face.purr) * chase(h, 0.5);
    if (this.ticks >= this.luxAt) {
      this.luxAt = this.ticks + 24;
      const r = this.b.root;
      face.lux = this.world.lux(r[0], r[1] + 0.25, r[2]);
    }
    this.tail.express(h, c, this.own, this.loco.moving * +!p.active);
    const over = this.overlay.act;
    face.tick(h, c, over ? Math.min(this.life, 0.6) : this.life, over ? this.turn * 0.6 : this.turn, D.s[3], p.active || this.jumping ? 0 : this.loco.lead);
    const keen = this.coil.on ? this.coil.full : this.jumping && this.jumper.plan.spring && !this.jumper.plan.dip && this.jumper.u < this.jumper.t2 ? 0.7 : 0;
    this.wide += (keen - this.wide) * chase(h, keen > this.wide ? 0.12 : 0.5);
    c[K.pup] = clamp(c[K.pup] + 0.42 * this.wide);
    this.close(h, c);
    this.tail.tick(h, stiff, this.own, p.active && p.stance !== 'stand' && !this.jumping, this.jumping ? this.jumper.tailControl : 0);
    this.jiggle.tick(h, this.jumping ? -9 : p.active ? p.at.z : this.loco.ground);

    const puff = Math.max(this.startled, c[K.puff]);
    this.startled *= Math.exp(-h / 2.2);
    this.puff += (puff - this.puff) * chase(h, puff > this.puff ? 0.07 : 0.7);
    writePose(this.b, S, this.order, unit);
    const m = this.b.morphs;
    m.breathe = c[K.br];
    m.pupil_dilate = c[K.pup];
    m.puff = this.puff;
    this.report(h);
  }
  /** クリップを始められる状態か。歩いていれば、まず止まって足をそろえる */
  private started = false;
  private resting() {
    if (this.started) return true;
    const L = this.loco,
      urgent = this.player.act?.puff;
    if (!urgent && (this.drive.s[3] > 0.04 || this.feet.some((f) => !f.planted) || L.moving > 0.12)) return false;
    const s = this.drive.s;
    if (!this.anchor) {
      Object.assign(this.origin, { x: s[0], y: s[1], yaw: s[2] });
      this.makeRoom();
    }
    this.anchor = false;
    Object.assign(this.player.at, this.origin, { z: L.ground });
    this.lift.fill(0);
    return (this.started = true);
  }
  /** 座る・伏せるなどを始める前に、体の入る広さが無ければ、壁から離れる */
  private makeRoom() {
    const o = this.origin,
      x = Math.sin(o.yaw * RAD),
      y = -Math.cos(o.yaw * RAD),
      p = this.tmp;
    let dx = 0,
      dy = 0;
    for (const d of [0.42, 0.1, -0.24]) {
      p.set(o.x + dx + x * d, o.y + dy + y * d, this.loco.ground + 0.34);
      const { x: px, y: py } = p;
      if (this.terrain.push(p, 0.2)) {
        dx += clamp(p.x - px, -0.15, 0.15);
        dy += clamp(p.y - py, -0.15, 0.15);
      }
    }
    // 押し戻した先に床が無ければ動かない
    if ((dx || dy) && this.terrain.probe(o.x + dx, o.y + dy, this.loco.ground + 0.05, FOOTING) && Math.abs(FOOTING.z - this.loco.ground) < 0.03) {
      o.x += dx;
      o.y += dy;
    }
  }
  private stop() {
    const a = this.player.at;
    this.started = false;
    this.drive.reset(a.x, a.y, a.yaw);
    this.loco.settle();
    this.loco.level(a.z);
    this.enter = true;
  }
  private enter = false;

  private roam(h: number, c: Ctl) {
    const D = this.drive,
      L = this.loco,
      s = D.s,
      f = this.fidget,
      still = s[3] < 0.02 && D.cmd.yaw === null;
    // 立っている間の重心移動：ときどき片足へ体重を移す
    f.next -= h;
    if (f.next < 0) {
      f.next = this.dice.range(3.5, 13);
      f.x = this.dice.chance(0.3) ? 0 : this.dice.range(0.006, 0.014) * (this.dice.chance(0.5) ? 1 : -1);
      f.y = this.dice.range(-0.004, 0.005);
      f.r = f.x * 150;
    }
    const k = chase(h, still ? 0.42 : 0.08),
      [a, b, d] = drift(this.ticks * h);
    L.sway.x += ((still ? f.x + 0.0028 * a : 0) - L.sway.x) * k;
    L.sway.y += ((still ? f.y + 0.0022 * b : 0) - L.sway.y) * k;
    L.sway.z += ((still ? f.r + 0.7 * d : 0) - L.sway.z) * k;
    D.step(h, L.push);
    this.bump();
    c.set(this.M.std);
    L.tick(h, c);
    if (this.enter || L.sprung) {
      this.fade(c, this.enter ? 0.5 : 0.24, s[3]);
      this.enter = L.sprung = false;
    }
  }
  /** 前へ speed で進んでいる動きへ移る */
  private fade(c: Ctl, seconds: number, speed: number) {
    const a = this.drive.s[2] * RAD;
    this.blend.start(c, seconds, Math.sin(a) * speed, -Math.cos(a) * speed, TICK);
  }
  /** 壁や台の側面に体が入らないよう押し戻す（胸の先と腰の 2 か所） */
  private bump() {
    const D = this.drive,
      s = D.s,
      u = this.unit,
      b = this.ball,
      r = 0.13 * u,
      x = Math.sin(s[2] * RAD),
      y = -Math.cos(s[2] * RAD);
    for (const [d, z] of [
      [0.43, this.loco.front],
      [-0.14, this.loco.rear],
    ] as const) {
      const px = s[0] + x * d,
        py = s[1] + y * d,
        wx = px * u,
        wz = -py * u,
        f = FOOTING;
      b.x = wx;
      b.z = wz;
      // 登れる段や坂は地面とみなし、その上に立つ高さで当てる
      b.y = ((this.terrain.probe(px, py, z + CLIMB + 0.05, f) ? Math.max(z, f.z) : z) + 0.335) * u;
      if (this.world.collide(b, r)) {
        const dx = (b.x - wx) / u,
          dy = -(b.z - wz) / u,
          k = Math.min(1, 0.008 / Math.max(Math.hypot(dx, dy), 1e-9));
        D.shift(dx * k, dy * k);
        const hit = -(dx * x + dy * y);
        if (d > 0 && hit > 0) s[3] = Math.max(0, s[3] - Math.min((hit * k) / TICK, 0.17));
      }
    }
  }

  private fly(h: number, c: Ctl) {
    const j = this.jumper,
      o = this.origin,
      D = this.drive;
    const grab = j.climbs,
      lower = j.lowers;
    if (j.adjustable) {
      const y = o.yaw * RAD,
        d = j.travel - (j.plan.run ? 0 : 0.02),
        f = FOOTING;
      if (this.terrain.probe(o.x + Math.sin(y) * d, o.y - Math.cos(y) * d, o.z + j.plan.rise + 0.1, f) && Math.abs(f.z - o.z - j.plan.rise) > 0.03) j.retarget(f.z - o.z);
    }
    this.again -= h;
    const before = j.wait,
      on = j.tick(h, c),
      dy = c[K.root_p + 1],
      drift = j.plan.spring?.side ?? 0;
    if (j.plan.shove) {
      const k = j.slideTime(j.u);
      o.x = this.from[0] + j.plan.shove.vx * k;
      o.y = this.from[1] + j.plan.shove.vy * k;
    } else if (drift) {
      // 宙にいる間に、跳ぶ向きからの横のずれを埋める
      const k = drift * smooth(j.t1, j.t2, j.u);
      o.x = this.from[0] + Math.cos(o.yaw * RAD) * k;
      o.y = this.from[1] + Math.sin(o.yaw * RAD) * k;
    }
    placeAt(c, o);
    if (this.entering) {
      this.fade(c, this.entering * 2, j.plan.run || (j.plan.dip?.pace ?? 0));
      if (j.plan.dip) this.keep.gather(c, before, this.gather, lower);
      else this.keep.enter(c, 9);
      this.entering = 0;
    }
    this.keep.tick(h, c);
    if (lower) for (const f of this.feet) f.rest = f.planted ? f.rest + h : 0;
    if (grab) {
      if (on) return;
      const g = this.goal!;
      this.jumping = false;
      return this.ledge.start(g.x, g.y, g.z, g.yaw, j.plan.rise);
    }
    const early = D.cmd.speed > 0 && j.canWalk;
    if (on && !early) return;
    const y = o.yaw * RAD,
      v = Math.min(-j.vy, 7);
    this.jumping = false;
    this.land(o.x - Math.sin(y) * dy, o.y + Math.cos(y) * dy, o.z + j.plan.rise, o.yaw, j.plan.run ? 0.11 : lower ? 0.15 : 0.2);
    if (j.plan.run) {
      D.s[3] = v;
      D.s[6] = 9;
      this.loco.carry(v);
    } else if (early) {
      D.s[3] = 0.4;
      if (lower) this.loco.carry();
    }
    if (this.failed) {
      this.failed = false;
      this.act('LookUp') || this.act('LickNose');
    } else if (this.again > 0) this.jump();
    this.again = 0;
  }

  /** 落ち着いている間も体は止まりきらない：ごくゆっくり揺れ、ときどき腰の置き方を直す */
  private settleDown(h: number, c: Ctl, stance: Stance | null) {
    const f = this.fidget;
    f.next -= h;
    if (f.next < 0 && stance) {
      const k = REST[stance].shift;
      f.next = this.dice.range(18, 55);
      f.x = this.dice.range(-0.008, 0.008) * k;
      f.y = this.dice.range(-0.004, 0.005) * k;
      f.r = this.dice.range(-2.2, 2.2) * k;
    }
    this.ease += ((stance ? REST[stance].sway : 0) - this.ease) * chase(h, stance ? 1.2 : 0.12);
    const e = this.ease,
      q = chase(h, 0.32),
      s = this.shiftNow,
      t = this.ticks * h,
      [a, b, d] = drift(t);
    s.x += ((stance ? f.x : 0) - s.x) * q;
    s.y += ((stance ? f.y : 0) - s.y) * q;
    s.z += ((stance ? f.r : 0) - s.z) * q;
    const yaw = this.player.at.yaw * RAD,
      put = (o: number, x: number, y: number, z: number) => {
        c[o] += x * Math.cos(yaw) - y * Math.sin(yaw);
        c[o + 1] += x * Math.sin(yaw) + y * Math.cos(yaw);
        c[o + 2] += z;
      };
    put(K.pel_p, s.x + 0.0026 * a * e, s.y + 0.0018 * b * e, 0.0012 * d * e);
    put(K.che_p, 0.35 * s.x + 0.003 * b * e, 0.3 * s.y + 0.0022 * d * e, 0.0014 * a * e);
    put(K.hd_p, 0.2 * s.x + 0.0034 * b * e, 0.0026 * d * e, 0.0018 * a * e);
    lean(c, K.pel_q, s.z + 0.8 * b * e, 0.6 * d * e);
    lean(c, K.che_q, -0.4 * s.z + 0.7 * d * e, 0.6 * a * e);
  }
  private ease = 0;
  private shiftNow = new Vector3();

  /** 胸を撫でると少し息を吐き、両手を交互に丸める。撫で続けても寝返りの位相はリセットしない。 */
  private petting(h: number, c: Ctl) {
    if (!this.stroke && !this.pressure) return;
    if (this.stance !== 'belly') {
      this.pressure = this.stroke = 0;
      return;
    }
    this.stroke = Math.max(0, this.stroke - h);
    this.pressure += ((this.stroke ? 1 : 0) - this.pressure) * chase(h, this.stroke ? 0.09 : 0.27);
    if (!this.stroke && this.pressure < 0.001) this.pressure = 0;
    const w = this.pressure, knead = Math.sin(8 * this.player.t);
    c[K.abd] += (0.65 + 0.14 * knead) * w;
    for (const s of [0, 1]) {
      const pull = (s ? -knead : knead) * w;
      c[KS.blink[s]] = Math.max(c[KS.blink[s]], w * 0.94);
      c[KS.fcurl[s]] += 9 * w + 7 * pull;
      c[KS.fp[s] + 2] += 0.021 * pull;
      c[KS.wsk[s]] += 6 * w;
      c[KS.ear[s] + 1] += (s ? 6 : 12) * w;
    }
    c[K.tail_a + 7] += 16 * w * knead;
  }

  /** 頭の大きい子猫では、口先が器の底へ届いてしまう。低い所では、その分だけ頭を引く */
  private sip(c: Ctl) {
    const big = this.model.headSize - 1;
    if (big < 0.01) return;
    const S = this.solver,
      m = this.tmp.fromArray(S.rig.mouth).sub(S.H[S.id.head]).applyQuaternion(_lean.fromArray(c, K.hd_q)),
      k = big * (1 - smooth(0.1, 0.34, c[K.hd_p + 2] + m.z - this.player.at.z));
    c[K.hd_p] -= m.x * k;
    c[K.hd_p + 1] -= m.y * k;
    c[K.hd_p + 2] -= m.z * k;
  }

  /** 傾いた所や段の上でクリップを流すとき、足ごとの地面の高さへ合わせ、胴も付いていく */
  private adapt(h: number, c: Ctl) {
    if (c[K.ground] < 0.5) {
      for (let i = 0; i < 4; i++) this.lift[i] *= 0.9;
    } else
      for (const [i, f] of this.feet.entries()) {
        const o = f.pos,
          g = FOOTING,
          ok = this.terrain.probe(c[o], c[o + 1], this.player.at.z + 0.16, g),
          d = ok ? g.z - this.player.at.z : 0;
        this.lift[i] += ((Math.abs(d) < 0.13 ? d : 0) - this.lift[i]) * chase(h, 0.05);
      }
    const l = this.lift;
    for (const [i, f] of this.feet.entries()) c[f.pos + 2] += l[i];
    const b = (l[0] + l[1]) / 2,
      t = (l[2] + l[3]) / 2;
    c[K.pel_p + 2] += b;
    c[K.che_p + 2] += t;
    c[K.hd_p + 2] += t;
  }

  /** 骨を解く。踏んでいる足に届かないときは、足を動かさずに胴のほうを滑らかに寄せる */
  private close(h: number, c: Ctl) {
    const S = this.solver,
      f = this.feet,
      pull = this.pull;
    pull.forEach((p, e) => {
      const o = e ? K.che_p : K.pel_p;
      c[o] += p.x;
      c[o + 1] += p.y;
      c[o + 2] += p.z;
    });
    S.solve(c, this.footing, this.overlay.act?.lick);
    S.commit();
    // 溜めから蹴る間は、深く折り畳むのが狙いなので持ち上げない
    const bear = this.jumping && !this.jumper.kicking;
    for (const e of [0, 1]) {
      const p = pull[e],
        want = WANT.set(0, 0, 0);
      let far = 0;
      for (const s of [0, 1]) {
        const foot = f[e * 2 + s],
          n = S.short[(1 - e) * 2 + s];
        const deep = S.fold[(1 - e) * 2 + s];
        if (!foot.planted || (n < 3e-4 && deep < 1e-3)) continue;
        far = 1;
        // 届かなければ胴を寄せ（背骨を弧に保つ分、寄せた量の一部は反対側の端へ逃げる）、深く折れすぎるなら胴を持ち上げる
        want.addScaledVector(this.tmp.copy(foot.at).sub(S.P[S.id[JOINT[e][s]]]).normalize(), n * 2.2 - (bear ? deep : 0));
      }
      const v = this.pullV[e],
        k = 90;
      if (far) want.add(p).clampLength(0, 0.05);
      else want.set(0, 0, 0);
      const q = far ? k : 14;
      v.addScaledVector(want.sub(p), q * q * h).multiplyScalar(1 / (1 + 2 * q * h));
      p.addScaledVector(v, h);
    }
  }
  private pull = [new Vector3(), new Vector3()];
  private pullV = [new Vector3(), new Vector3()];
  private resize(unit: number) {
    const k = this.unit / unit;
    this.terrain.unit = unit;
    const D = this.drive;
    D.reset(D.s[0] * k, D.s[1] * k, D.s[2]);
    this.player.at.x *= k;
    this.player.at.y *= k;
    this.player.at.z *= k;
    this.loco.reset(this.loco.ground * k);
    this.blend.reset();
    this.tail.reset();
    this.jiggle.reset();
  }

  /** いましていることの名前（デバッグ表示用） */
  private get doing(): string {
    const s = this.drive.s,
      p = this.player,
      mode = this.mode,
      act = p.act ?? this.overlay.act;
    if (mode === 'charge') return 'Charge';
    if (mode === 'ledge') return this.ledge.haul ? 'PullUp' : 'Hang';
    if (mode === 'jump') return this.jumper.plan.inverted || this.jumper.plan.shove ? 'Righting' : 'Jump';
    if (act) return act.name;
    if (this.face.surveying && s[3] < 0.05) return 'LookAround';
    if (p.active) return p.stance === 'belly' ? 'BellyUp' : p.stance;
    if (s[3] > 0.05) return this.loco.gaitName;
    return Math.abs(s[4]) > 25 ? (s[4] > 0 ? 'TurnLeft' : 'TurnRight') : 'Idle';
  }
  private report(h: number) {
    const d = this.debug,
      D = this.drive,
      u = this.unit,
      S = this.solver,
      p = this.player;
    const now = this.b.root,
      was = this.a.root;
    d.speed = this.jumping ? Math.hypot(now[0] - was[0], now[2] - was[2]) / h : D.s[3] * u;
    d.gait = this.mode ?? (p.active ? p.stance : this.loco.gaitName);
    d.action = this.doing;
    d.clip = p.step?.clip.name ?? '';
    d.emotion = this.mood;
    d.pupil = dilate(this.model.look, this.b.morphs.pupil_dilate);
    d.phase = this.loco.phase;
    for (const [i, f] of this.feet.entries()) {
      const o = d.feet[i] as { -readonly [k in keyof CatDebug['feet'][number]]: CatDebug['feet'][number][k] },
        b = S.id[f.bone],
        t = this.tmp.subVectors(S.T[b], S.H[b]).applyQuaternion(S.Q[b]).add(S.P[b]);
      o.slip = f.planted && o.planted ? (Math.hypot(t.x - f.prev.x, t.y - f.prev.y) * u) / h : 0;
      f.prev.copy(t);
      o.planted = f.planted;
      o.load = Math.max(0, f.load);
      o.x = t.x * u;
      o.y = (t.z - f.h0) * u;
      o.z = -t.y * u;
      o.tx = (f.planted ? f.at.x : f.goal.x) * u;
      o.tz = -(f.planted ? f.at.y : f.goal.y) * u;
      o.ty = (f.planted ? f.z : f.goal.z) * u;
    }
  }
}
/** 溜め・縁・跳躍の間の、顔を自分の判断で動かす度合い、頭を自由に向けてよい度合い、尾を感情で動かす度合いと、尾の硬さ */
const MODE = {
  charge: { life: 0.9, turn: 1, own: 0.1, stiff: 1.6 },
  ledge: { life: 0.6, turn: 0.3, own: 0.2, stiff: 1.5 },
  jump: { life: 0.55, turn: 0.5, own: 0.1, stiff: 1.9 },
};
/** 溜めから、体の向きを変えずに跳べる範囲（度） */
const AHEAD = 36;
const JOINT = [
    ['thigh_l', 'thigh_r'],
    ['upperarm_l', 'upperarm_r'],
  ] as const,
  WANT = new Vector3();
/** 気分による立ち方：[沈み, 頭の高さ, 背の丸まり]。作業寸法と度 */
const POSTURE: Record<Emotion, [number, number, number]> = {
  calm: [0, 0, 0],
  happy: [0, 0.014, 0],
  curious: [0.006, -0.006, 0],
  alert: [0, 0.024, -2],
  irritated: [0.016, -0.016, 7],
  hunting: [0.05, -0.045, 0],
  startled: [0, -0.02, 24],
  sleepy: [0.012, -0.034, 4],
};
const FOOTING = { z: 0, n: new Vector3() };
/** 立ったまま叩く動作と、次の動作へ移れるようになる時刻（秒） */
const BOUTS = [['RearJab', 0.27], ['RearCombo', 0.64], ['RearFlurry', 1.22]] as const;
/** 周期 8〜25 秒の、くり返さないゆらぎを 3 つ */
const _drift = [0, 0, 0],
  drift = (t: number) => {
    _drift[0] = 0.6 * Math.sin(t * 0.61) + 0.4 * Math.sin(t * 0.37 + 1.3);
    _drift[1] = 0.6 * Math.sin(t * 0.47 + 2.1) + 0.4 * Math.sin(t * 0.79);
    _drift[2] = 0.6 * Math.sin(t * 0.53 + 4) + 0.4 * Math.sin(t * 0.29 + 0.7);
    return _drift;
  };
const _lean = new Quaternion(),
  _turn = new Quaternion();
/** 向き o を、その場の軸で横へ roll・左右へ yaw（度）だけ傾ける */
const lean = (c: Ctl, o: number, roll: number, yaw: number) => {
  _lean.fromArray(c, o).multiply(rotY(_turn, roll)).multiply(rotZ(_turn, yaw)).toArray(c, o);
};
/** 続けて動く動作：実寸の速さ、曲がる角度（0 なら進む）、元の場所から離れてよい距離 */
const GO: Record<string, [number, number, number]> = {
  walk: [SPEED.walk, 0, 1.8],
  trot: [SPEED.trot, 0, 2.2],
  run: [SPEED.run, 0, 2.6],
  sprint: [SPEED.sprint, 0, 3.4],
  stalk: [SPEED.stalk, 0, 1.6],
  turnleft: [0, 70, 0],
  turnright: [0, -70, 0],
};
