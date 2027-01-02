/** 画面の本体。描画の用意・毎フレームの流れ・人の操作と猫のつなぎ・撮影と計測の入口。 */
import * as THREE from 'three/webgpu';
import { ease } from '../cat/CatMath';
import type { CatApi, CatLook, CoatId, Emotion, Quality, Style } from '../cat/types';
import { CatProxy } from './CatProxy';
import { Debug, LAYERS } from './Debug';
import { t } from './i18n';
import { Input, type Command } from './Input';
import { Light, RIGS, film, TIMES, type RigId, type TimeId } from './Light';
import { Orbit, VIEWS, type FocusId, type ViewId } from './Orbit';
import { AimMark } from './AimMark';
import { PausedFrame } from './PausedFrame';
import { Stage } from './Stage';
import { BLOCK_STEPS } from './Solids';
import type { StagePaint } from './StagePaint';

/** 速さ (m/s)。走り続けて RUSH 秒たつと全力になる */
const SPEED = { walk: 0.48, run: 3.2, sprint: 4.8, stalk: 0.22 }, RUSH = 1.6;
/** 猫パンチのキーをこれより長く押すと、大きく振りかぶる（秒） */
const HOLD = 0.16;
const PAWS = ['hand_l', 'hand_r', 'foot_l', 'foot_r'], BACK = ['pelvis', 'chest', 'head'];
/** 描く細かさ（CSS の 1px あたり）の下限と上限。毛先のざらつきを抑えるため、粗い画面でも高画質は 2 倍で描く。PIXELS は撮影用を除く画素数の上限 */
const RATIO: Record<Quality, readonly [number, number]> = { ultra: [2, 2], high: [2, 2], medium: [1, 1.25], low: [1, 1] }, PIXELS = 7.5e6;
const CYCLE: ViewId[] = ['whole', 'low', 'face'];
/** 絵画調の階調の番号。three の定数と重ならない値 */
const FLAT = 2602 as THREE.ToneMapping;
export const STYLES: Record<Style, true> = { real: true, paint: true, lite: true };

export interface Settings {
  quality: Quality; time: TimeId; light: RigId; turn: number; brightness: number; props: boolean;
}
export type CatFactory = (stage: Stage, renderer: THREE.WebGPURenderer) => Promise<CatApi>;

export class CatViewer {
  readonly settings: Settings = { quality: 'high', time: 'studio', light: 'soft', turn: 0, brightness: 1, props: true };
  /** 猫の骨。名前で引く。猫を読むまでは空（orbit が始めに狙いを聞くので、先に用意する） */
  private readonly bones = new Map<string, THREE.Bone>();
  readonly scene = new THREE.Scene();
  readonly light = new Light(this.scene);
  readonly stage = new Stage(this.scene, this.light);
  readonly orbit = new Orbit((id, out) => this.watchPoint(id, out), () => this.heading(), () => (this.cat ? this.root().getMaxScaleOnAxis() : 1));
  readonly renderer: THREE.WebGPURenderer;
  readonly input: Input;
  cat!: CatApi;
  debug!: Debug;
  /** 直近の平均。ミリ秒 */
  frameMs = 16.7;
  cpuMs = 0;
  onFrame: (() => void) | null = null;
  onCommand: ((c: Command) => void) | null = null;
  /** 画風の素材を読んでいる間の進み具合 (0-1)。終わったら null */
  onStyle: ((ratio: number | null, style: Style) => void) | null = null;
  /** 溜めている間の着地点の印を出し、跳ぶ先まで画面に入れるか。撮影と ui=0 では false */
  hints = false;
  /** GPU とのつながりが切れた時 */
  onLost: (() => void) | null = null;

  private proxy!: CatProxy;
  private readonly marker: THREE.Mesh;
  private readonly markerInk = new THREE.MeshBasicNodeMaterial({ color: 0x2a2a28, transparent: true, depthWrite: false, toneMapped: false });
  private markerAge = 9;
  private readonly aim = new AimMark();
  /** 狙う所のほうへ画面を広げる度合い 0-1 と、その場所 */
  private widen = 0;
  /** 前足を高く上げている度合い 0-1 */
  private tall = 0;
  private tailLift = 0;
  private readonly there = new THREE.Vector3();
  private lookLeft = 0;
  private last = 0;
  private time = 0;
  private moving = false;
  private rush = 0;
  /** 猫パンチのキーを押している秒数。押していなければ -1 */
  private pressed = -1;
  /** 撮影中は、時計を止めて呼ばれた分だけ進める */
  private manual = false;
  private readonly pausedFrame = new PausedFrame();
  private scale = 1;
  private slow = 0;
  private audio: AudioContext | null = null;
  private style_: Style = 'real';
  /** いま描いている画風。素材を読めなければ、ここへ戻る */
  private drawn: Style = 'real';
  private paint: StagePaint | null = null;
  private painting: Promise<StagePaint> | null = null;
  /** すぐに描ける画風。絵画調は、猫と舞台の両方がそろったら入れる */
  private readonly ready = new Set<Style>();
  private readonly ray = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private readonly spot = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly watch: ResizeObserver;

  constructor(readonly canvas: HTMLCanvasElement, forceWebGL: boolean) {
    this.renderer = new THREE.WebGPURenderer({ canvas, antialias: true, forceWebGL, powerPreference: 'high-performance' });
    (this.renderer.library as unknown as { addToneMapping(f: unknown, id: number): void }).addToneMapping(film, THREE.CustomToneMapping);
    this.renderer.toneMapping = THREE.CustomToneMapping;
    // GPU へ送る値は「フレーム」ごとに 1 度しか書き換わらない。時計を止めた撮影でも進むように、こちらで数える
    this.renderer.frameAutoUpdate = false;
    // 4 標本の色と深度を次のパスでは読まない。合成後に捨ててよいと伝えると、
    // 対応する GPU ではタイル内で処理でき、画面全体の標本をメモリに書き戻さずに済む。
    this.scene.onBeforeRender = () => {
      const target = this.renderer.getRenderTarget();
      if (target?.samples) {
        target.storeMultisampledColorBuffer = false;
        target.storeMultisampledDepthBuffer = false;
        target.resolveDepthBuffer = false;
      }
    };
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    const report = this.renderer.onDeviceLost.bind(this.renderer);
    this.renderer.onDeviceLost = (info) => {
      report(info);
      void this.renderer.setAnimationLoop(null);
      this.onLost?.();
    };
    this.marker = new THREE.Mesh(new THREE.RingGeometry(0.92, 1, 48).rotateX(-Math.PI / 2), this.markerInk);
    this.marker.visible = false;
    this.scene.add(this.marker, this.aim.group);
    this.input = new Input(canvas, {
      command: (c) => (this.onCommand ?? this.command).call(this, c),
      jump: (on) => this.cat.charge(on),
      swat: (on) => this.swat(on),
      cancel: () => this.cat.cancelCharge(),
      turn: (x, y) => this.orbit.turn(x, y),
      shift: (x, y) => this.orbit.shift(x, y),
      zoom: (r, x, y) => this.orbit.zoom(r, x, y),
      tap: (x, y) => this.tap(x, y),
      petAt: (x, y) => this.petAt(x, y),
      sound: (x, y) => this.pick(x, y) && this.makeSound(this.spot),
    });
    this.watch = new ResizeObserver(() => this.resize());
    this.watch.observe(canvas);
    document.addEventListener('visibilitychange', this.visibility);
  }

  get backend(): 'WebGPU' | 'WebGL2' {
    return (this.renderer.backend as unknown as { isWebGPUBackend?: boolean }).isWebGPUBackend ? 'WebGPU' : 'WebGL2';
  }

  async load(make: CatFactory, onProgress: (ratio: number, what: string) => void): Promise<void> {
    await this.renderer.init();
    this.applyLight();
    this.cat = await make(this.stage, this.renderer);
    this.ready.add((this.style_ = this.drawn = this.cat.model.look.style));
    for (const b of this.cat.model.skeleton.bones) this.bones.set(b.name, b);
    this.scene.add(this.cat.model.group);
    this.cat.update(1 / 120);
    this.proxy = new CatProxy(this.cat.model.group, this.cat.model.skeleton);
    this.debug = new Debug(this.scene, this.cat, this.proxy, this.stage);
    await this.setQuality(this.settings.quality);
    this.orbit.set('whole');
    this.orbit.snap();
    this.resize();
    onProgress(0.9, t.preparing);
    if (this.drawn === 'paint') {
      this.paint = await this.makePaint();
      this.paint.set(true);
      this.renderer.toneMapping = FLAT;
    }
    await this.cat.model.compile();
    // 影の地図は 1 枚描いてから出来るので、それを読む計算も含めて、始まる前にすべて作らせておく
    for (let i = 0; i < 4; i++) {
      this.frame(1 / 60);
      await this.finished();
    }
  }

  start(): void {
    this.pausedFrame.invalidate();
    this.manual = false;
    this.last = 0;
    void this.renderer.setAnimationLoop(this.loop);
  }
  dispose(): void {
    void this.renderer.setAnimationLoop(null);
    document.removeEventListener('visibilitychange', this.visibility);
    this.watch.disconnect();
    this.input.dispose();
    this.cat.model.dispose();
    this.light.dispose();
    this.renderer.dispose();
  }

  // --- 毎フレーム -----------------------------------------------------------

  private readonly loop = (now: number): void => {
    if (this.last === 0) this.last = now - 16;
    const real = now - this.last;
    this.last = now;
    const from = performance.now();
    this.frame(Math.min(real / 1000, 0.1));
    this.cpuMs += (performance.now() - from - this.cpuMs) * 0.05;
    this.frameMs += (Math.min(real, 200) - this.frameMs) * 0.05;
    if (!this.cat.debug.paused) this.govern(real);
    this.onFrame?.();
  };

  /** 1 フレーム分。操作 → 猫 → カメラ → 描画 */
  frame(dt: number): void {
    this.steer(dt);
    this.advance(dt);
    // 上空から始まる動きと急な降下では、追従の遅れで着地が画面の下へ外れるのを防ぐ。
    this.orbit.update(dt, this.cat.debug.gait === 'jump');
    const revision = this.cat.model.visualVersion;
    if (!this.cat.debug.paused || this.marker.visible || this.aim.group.visible) this.pausedFrame.invalidate();
    else if (!this.pausedFrame.needsDraw(this.orbit.camera, revision + this.debug.version)) return;
    this.draw(dt);
  }

  /** 短く押すと軽く叩き、押し続けると大きく振りかぶって、離すと振り下ろす。はたいている間に押し足すと、同じ手で続く */
  private swat(on: boolean): void {
    const { cat } = this, held = this.pressed;
    this.pressed = on ? 0 : -1;
    if (on && cat.slapping) {
      this.pressed = -1;
      cat.slap(true);
    } else if (!on && held >= 0) {
      if (held > HOLD) cat.slap(false);
      else cat.swat();
    }
  }

  /** 操作を、カメラから見た向きの移動に直す */
  private steer(dt: number): void {
    if (this.pressed >= 0 && this.pressed <= HOLD && (this.pressed += dt) > HOLD) this.cat.slap(true);
    const s = this.input.poll(dt), power = Math.hypot(s.moveX, s.moveZ);
    this.rush = s.run && power > 0.9 ? this.rush + dt : 0;
    if (power > 0.02) {
      const h = this.orbit.heading, c = Math.cos(h), n = Math.sin(h);
      const max = s.stalk ? SPEED.stalk : s.run ? (this.rush > RUSH ? SPEED.sprint : SPEED.run) : SPEED.walk;
      this.cat.move(-s.moveX * c - s.moveZ * n, s.moveX * n - s.moveZ * c, max * power);
      this.moving = true;
    } else if (this.moving) {
      this.cat.move(0, 0, 0);
      this.moving = false;
    }
  }

  private advance(dt: number): void {
    this.stage.viewer.copy(this.orbit.camera.position);
    if (!this.cat.debug.paused) this.slideBox(dt * this.cat.debug.timeScale);
    this.cat.update(dt);
    this.meddle(dt);
    this.lean(dt);
    if (this.lookLeft > 0 && (this.lookLeft -= dt) <= 0) this.cat.lookAt(null);
  }

  /** 箱を置いた高台から試す。押されるまで移動やジャンプで避けられる。 */
  boxDrop(stairs = false): void {
    this.setProps(true);
    const { shelf } = this.stage.box, bottom = BLOCK_STEPS[0];
    this.stage.box.reset();
    if (stairs) this.cat.place(bottom.x, 0, bottom.z + bottom.hz + 0.55, Math.PI);
    else this.cat.place(bottom.x, shelf.y1, shelf.z - 0.065, 0);
    this.orbit.set('whole');
    this.orbit.aim(stairs ? { yaw: -113, pitch: 16, dist: 2.3 } : { yaw: 48, pitch: 10, dist: 1.65 });
    this.orbit.snap();
    this.pausedFrame.invalidate();
  }
  private slideBox(dt: number) {
    if (!this.settings.props) return;
    const b = this.stage.box, p = this.root().elements, d = this.cat.debug;
    if (b.advance(dt, p[12], p[13], p[14], this.cat.model.scale, d.gait !== 'jump' && d.feet.every(f => f.planted))) this.cat.push(b.speed, 0);
  }
  step(): void {
    this.cat.debug.paused = true;
    this.slideBox(1 / 60);
    this.cat.debug.step(2);
    this.pausedFrame.invalidate();
  }
  reset(): void {
    this.stage.box.reset();
    this.cat.place(0, 0, 0, 0);
  }

  /** 猫がいじった置き物：掘った穴と、舐めた水面 */
  private meddle(dt: number): void {
    const { stage } = this, { clip } = this.cat.debug, h = stage.hole.value, step = dt * this.cat.debug.timeScale;
    stage.fit(this.cat.model.scale);
    if (clip === 'Dig') h.z = Math.min(0.016, h.z + step * 0.005);
    else if (clip === 'Cover') h.z = Math.max(-0.003, h.z - step * 0.0042);
    stage.ripple.value += ((clip === 'Drink' ? 1 : 0) - stage.ripple.value) * ease(step, 0.25);
  }

  /** 溜めている間は、少し引いて狙う所のほうへ寄せる。溜めの姿勢が小さくなりすぎない所まで */
  private lean(dt: number): void {
    const a = this.hints ? this.cat.aim : null;
    if (a) this.there.set(a.x, a.y, a.z);
    this.widen += ((a ? 1 : 0) - this.widen) * ease(dt, a ? 0.25 : 0.5);
    if (this.widen < 1e-3) this.widen = 0;
    // 前足を頭より高く上げている間も、手先まで枠に収める
    const reach = this.cat.debug.action === 'Righting' ? 0 : Math.max(this.height('hand_l'), this.height('hand_r')) - this.height('head');
    this.tall += (THREE.MathUtils.clamp(reach / 0.1, 0, 1) - this.tall) * ease(dt, 0.12);
    // 台から降りるときに立てる尾の分、全身の視点を上げて少し引く。
    const lift = this.cat.debug.gait === 'jump' && this.orbit.focus === 'body'
      ? Math.max(0, Math.max(this.height('tail_06'), this.height('tail_08')) - Math.max(...BACK.map(this.height)) - 0.03 * this.cat.model.scale) : 0;
    this.tailLift += (lift - this.tailLift) * ease(dt, lift > this.tailLift ? 0.025 : 0.18);
    this.orbit.room = 1 + 0.5 * this.widen + 0.24 * this.tall + 2.3 * this.tailLift / this.cat.model.scale;
    this.aim.update(a, dt, this.orbit.camera);
  }

  private draw(dt: number): void {
    const { cat, stage, orbit } = this, held = cat.debug.paused;
    this.renderer.updateFrame(dt);
    if (!held) this.time += dt * cat.debug.timeScale;
    this.focus('body', this.tmp);
    stage.follow(this.tmp);
    this.proxy.update(stage);
    stage.unveil(orbit.camera.position, held ? 0 : dt);
    cat.model.updateLod(orbit.camera, this.canvas.height);
    if (held) cat.model.settle();
    cat.model.updateVisual(held ? 0 : dt * cat.debug.timeScale, this.time);
    this.debug.update();
    if (this.markerAge < 0.9) {
      this.markerAge += dt;
      this.markerInk.opacity = Math.max(0, 1 - this.markerAge / 0.9) * 0.8;
      this.marker.scale.setScalar(0.02 + 0.05 * Math.sqrt(this.markerAge));
    } else this.marker.visible = false;
    stage.render(this.renderer);
    this.paint?.grade(this.light);
    this.renderer.toneMappingExposure = this.renderer.toneMapping === FLAT ? this.light.paintExposure : this.light.exposure;
    this.renderer.render(this.scene, orbit.camera);
  }

  /** 重い時だけ、画素の細かさを段階的に落とす。戻すのは余裕が続いた時だけ */
  private govern(real: number): void {
    if (this.settings.quality === 'ultra' || real > 200) return;
    this.slow = Math.max(-600, Math.min(90, this.slow + (real > 21 ? 1 : real < 17.5 ? -0.5 : 0)));
    if (this.slow >= 90 && this.scale > 0.55) this.rescale(this.scale * 0.85);
    else if (this.slow <= -600 && this.scale < 1) this.rescale(Math.min(1, this.scale / 0.85));
  }
  private rescale(k: number): void {
    this.scale = k;
    this.slow = 0;
    this.resize();
  }

  private readonly visibility = (): void => {
    if (this.manual) return;
    this.pausedFrame.invalidate();
    this.last = 0;
    void this.renderer.setAnimationLoop(document.hidden ? null : this.loop);
    if (document.hidden) void this.audio?.suspend();
    else void this.audio?.resume();
  };

  private resize(): void {
    this.pausedFrame.invalidate();
    const w = Math.max(1, this.canvas.clientWidth), h = Math.max(1, this.canvas.clientHeight), [low, high] = RATIO[this.settings.quality];
    const fit = this.settings.quality === 'ultra' ? high : Math.max(1, Math.sqrt(PIXELS / (w * h)));
    this.renderer.setPixelRatio(Math.min(high, fit, Math.max(low, devicePixelRatio)) * this.scale);
    this.renderer.setSize(w, h, false);
    this.orbit.resize(w, h);
  }
  /** 設定の欄が覆う分を除いた所の中央に、猫を置く */
  inset(right: number, bottom: number): void {
    this.orbit.insetRight = right;
    this.orbit.insetBottom = bottom;
    this.resize();
  }

  // --- 猫 -------------------------------------------------------------------

  private bone(name: string): THREE.Bone | undefined {
    return this.bones.get(name);
  }
  /** カメラの狙い */
  private watchPoint(id: FocusId, out: THREE.Vector3): void {
    this.focus(id, out);
    if (id === 'body') out.y += 0.05 * this.tall + 0.54 * this.tailLift;
    if (this.widen) out.lerp(this.there, (this.widen * 0.2) / Math.max(0.6, out.distanceTo(this.there)));
  }
  /** 体の部分の場所 */
  private focus(id: FocusId, out: THREE.Vector3): void {
    // 顔を一周しても耳とあごが収まるよう、両目の中点から耳の根元へ少し寄せる。
    if (id === 'head') {
      const left = this.bone('eye_l'), right = this.bone('eye_r'), earL = this.bone('ear_01_l'), earR = this.bone('ear_01_r');
      if (left && right && earL && earR) {
        out.copy(this.spotOf(left)).lerp(this.spotOf(right), 0.5);
        out.multiplyScalar(0.7).addScaledVector(this.spotOf(earL), 0.15).addScaledVector(this.spotOf(earR), 0.15);
        return;
      }
    }
    const a = this.bone(id === 'head' ? 'head' : id === 'paw' ? 'hand_l' : 'pelvis'), b = this.bone(id === 'head' ? 'jaw' : id === 'paw' ? 'finger_02_l' : 'chest');
    if (!a) return void out.set(0, 0.15, 0);
    out.setFromMatrixPosition(a.matrixWorld);
    if (b) out.lerp(this.spotOf(b), 0.5);
    // 体は、足先と頭の間を狙う。立ち上がっても、登っても、丸まっても枠に収まる
    if (id !== 'body') return;
    const feet = PAWS.map(this.height), back = BACK.map(this.height);
    // 逆さの間は頭と足の上下関係が入れ替わる。
    if (this.cat.debug.action === 'Righting') out.y = (Math.min(...feet, ...back) + Math.max(...feet, ...back)) / 2;
    else out.y = Math.min(...feet) * 0.52 + Math.max(...back) * 0.48 - 0.01;
  }
  private readonly height = (name: string): number => this.bone(name)?.matrixWorld.elements[13] ?? 0;
  private readonly boneAt = new THREE.Vector3();
  private spotOf(b: THREE.Bone): THREE.Vector3 {
    return this.boneAt.setFromMatrixPosition(b.matrixWorld);
  }
  private root(): THREE.Matrix4 {
    return this.cat.model.skeleton.bones[0].matrixWorld;
  }
  private heading(): number {
    if (!this.cat) return 0;
    const e = this.root().elements;
    return Math.atan2(e[8], e[10]);
  }

  command(c: Command): void {
    if (c === 'summit' || c === 'stairs') return this.boxDrop(c === 'stairs');
    const { cat } = this;
    if (c === 'view') return this.orbit.set(CYCLE[(CYCLE.indexOf(this.orbit.view) + 1) % CYCLE.length]);
    if (c === 'style') return void this.setStyle(this.nextStyle).catch((e: unknown) => console.error(e));
    if (c === 'bellyUp') {
      if (cat.debug.clip === 'Belly_Up') cat.bellyRub();
      else if (cat.debug.clip !== 'Belly_Swat') cat.bellyUp();
      return;
    }
    cat[c]();
  }
  look(change: Partial<CatLook>): void {
    this.cat.model.setLook(change);
  }

  private pick(x: number, y: number): boolean {
    this.aimRay(x, y);
    return this.stage.pick(this.ray, this.spot);
  }
  private aimRay(x: number, y: number): void {
    const r = this.canvas.getBoundingClientRect();
    this.ndc.set(((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2);
    this.ray.setFromCamera(this.ndc, this.orbit.camera);
  }
  /** 仰向けのとき、胸とお腹を骨の位置で区別する。子猫や寝返りにも追従する。 */
  private petAt(x: number, y: number): 'bellyRub' | 'rubChest' | null {
    if (this.cat?.debug.clip !== 'Belly_Up') return null;
    const belly = this.bone('belly'), chest = this.bone('ribcage');
    if (!belly || !chest) return null;
    this.aimRay(x, y);
    const a = this.tmp.setFromMatrixPosition(belly.matrixWorld), b = this.spotOf(chest), ray = this.ray.ray;
    if (ray.distanceSqToSegment(a, b) > (0.055 * this.cat.model.scale) ** 2) return null;
    return ray.distanceSqToPoint(a) <= ray.distanceSqToPoint(b) ? 'bellyRub' : 'rubChest';
  }
  /** 猫そのものか何もない所を押したら、カメラを見る */
  private tap(x: number, y: number): void {
    this.aimRay(x, y);
    const place = !this.proxy.hit(this.ray.ray) && this.stage.pick(this.ray, this.spot);
    if (place) this.mark(this.spot);
    this.lookAt(place ? { x: this.spot.x, y: this.spot.y + 0.03, z: this.spot.z } : this.orbit.camera.position);
  }
  lookAt(p: { x: number; y: number; z: number }, seconds = 4): void {
    this.cat.lookAt(p);
    this.lookLeft = seconds;
  }
  private mark(p: THREE.Vector3): void {
    this.marker.position.copy(p);
    this.marker.position.y += 0.002;
    this.marker.visible = true;
    this.markerAge = 0;
  }
  /** その場所で物音を立てて、猫に聞かせる */
  makeSound(at: THREE.Vector3, loudness = 0.7): void {
    this.mark(at);
    this.cat.hear(at.x, at.y, at.z, loudness);
    this.tick(at);
  }
  /** かさっという短い音。左右はカメラから見た向き */
  private tick(at: THREE.Vector3): void {
    const a = (this.audio ??= new AudioContext()), n = Math.floor(a.sampleRate * 0.16), buffer = a.createBuffer(1, n, a.sampleRate), d = buffer.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (n * 0.13)) * (0.5 + 0.5 * Math.sin(i * 0.011)) * 0.35;
    const src = a.createBufferSource(), band = a.createBiquadFilter(), pan = a.createStereoPanner();
    band.type = 'bandpass';
    band.frequency.value = 2600;
    this.tmp.copy(at).project(this.orbit.camera);
    pan.pan.value = Math.max(-1, Math.min(1, this.tmp.x));
    src.buffer = buffer;
    src.connect(band).connect(pan).connect(a.destination);
    src.start();
  }

  // --- 設定 -----------------------------------------------------------------

  setQuality(q: Quality): void | Promise<void> {
    this.settings.quality = q;
    this.scale = 1;
    this.slow = 0;
    this.light.setQuality(q);
    const ready = this.cat.model.setQuality(q);
    this.resize();
    return ready;
  }
  /** 選んでいる画風。素材を読んでいる間は、まだ前の画風で描いている */
  get style(): Style { return this.style_; }
  /** 順に替えるとき（B キー）の、次の画風 */
  get nextStyle(): Style { const all = Object.keys(STYLES) as Style[]; return all[(all.indexOf(this.style_) + 1) % all.length]; }
  /** 画風を替える。初めての画風では素材を読むので、描き替わったところで返す。猫は待つ間も動き続ける */
  async setStyle(style: Style): Promise<void> {
    this.style_ = style;
    if (!this.ready.has(style)) {
      let live = true;                                                                              // 失敗したあとも残りの素材は届くので、終わってからの進み具合は捨てる
      this.onStyle?.(0, style);
      try {
        await Promise.all([this.cat.model.prepare(style, (r) => live && this.onStyle?.(r, style)), style === 'paint' && (this.painting ??= this.makePaint().catch((e: unknown) => { this.painting = null; throw e; }))]);
        this.ready.add(style);
      } catch (e) {
        if (this.style_ === style) this.style_ = this.drawn;                                        // 待つ間に別の画風を選んでいたら、そちらを待つ
        throw e;
      } finally {
        live = false;
        this.onStyle?.(null, style);
      }
    } else if (style === 'real' && this.drawn !== 'real') {
      // 中・低から画質を上げて写実に戻した直後の撮影も、毛が届いてから始める。
      await this.cat.model.prepare('real');
    }
    // 待つ間にまた切り替えられていたら、最後に選んだほうに合わせる
    if (!this.ready.has(this.style_)) return;
    const on = (this.drawn = this.style_) === 'paint';
    this.cat.model.setLook({ style: this.style_ });
    this.paint?.set(on);
    this.renderer.toneMapping = on ? FLAT : THREE.CustomToneMapping;
    if (this.debug.on.wire) this.debug.set('wire', true);
  }
  private async makePaint(): Promise<StagePaint> {
    const { StagePaint, flat } = await import('./StagePaint'), paint = new StagePaint(this.stage);
    (this.renderer.library as unknown as { addToneMapping(f: unknown, id: number): void }).addToneMapping(flat, FLAT);
    await paint.compile(this.renderer);
    return (this.paint = paint);
  }

  setLight(change: Partial<Pick<Settings, 'time' | 'light' | 'turn' | 'brightness'>>): void {
    this.pausedFrame.invalidate();
    Object.assign(this.settings, change);
    this.applyLight();
  }
  setProps(on: boolean): void {
    if (!on) this.stage.box.reset();
    this.pausedFrame.invalidate();
    this.settings.props = on;
    this.stage.showProps(on);
  }
  private applyLight(): void {
    const s = this.settings;
    this.light.set(s.time, s.light, s.turn, s.brightness);
    this.stage.refresh();
  }

  // --- 撮影と計測 -------------------------------------------------------------

  /** 送った描画が GPU で終わるまで待つ */
  async finished(): Promise<void> {
    const { device, gl } = this.renderer.backend as unknown as { device?: GPUDevice; gl?: WebGL2RenderingContext };
    if (device) await device.queue.onSubmittedWorkDone();
    else gl?.finish();
  }

  /**
   * URL の問い合わせと同じ書き方で場面を作る。t があれば、その秒で止まった 1 枚になる。
   * style=real|paint|lite clip view t quality coat pattern fur density build kitten eye pupil=auto|0-1 pupilbase emotion tail time light turn bright props speed
   * yaw pitch dist fov orbit=0|1 debug look=x,y,z hear=x,y,z at=x,z,向き
   */
  async apply(q: URLSearchParams): Promise<void> {
    const get = (k: string) => q.get(k) ?? undefined, num = (k: string) => (q.has(k) ? Number(q.get(k)) : undefined);
    const pick = <K extends string>(k: string, set: Record<K, unknown>) => {
      const v = get(k);
      return v !== undefined && v in set ? (v as K) : undefined;
    };
    const s = this.settings, { cat } = this;
    const quality = pick('quality', RATIO);
    if (quality && quality !== s.quality) await this.setQuality(quality);
    const time = pick('time', TIMES) ?? s.time, light = pick('light', RIGS) ?? s.light, turn = num('turn') ?? s.turn, brightness = num('bright') ?? s.brightness;
    if (time !== s.time || light !== s.light || turn !== s.turn || brightness !== s.brightness) this.setLight({ time, light, turn, brightness });
    if (q.has('props')) this.setProps(get('props') !== '0');
    const style = pick('style', STYLES);
    if (style && style !== this.style_) await this.setStyle(style);
    const look: Partial<CatLook> = {}, pupil = get('pupil');
    if (q.has('coat')) look.coat = get('coat') as CoatId;
    if (q.has('eye')) look.eye = get('eye') as CatLook['eye'];
    for (const [k, to] of [['pattern', 'pattern'], ['fur', 'furLength'], ['density', 'furDensity'], ['build', 'build'], ['kitten', 'kitten'], ['pupilbase', 'pupilBase']] as const) if (q.has(k)) look[to] = num(k)!;
    if (pupil !== undefined) look.pupil = pupil === 'auto' ? null : Number(pupil);
    if (Object.keys(look).length) this.look(look);
    if (q.has('debug')) {
      const wanted = get('debug')!.split(',');
      for (const k of LAYERS) if (this.debug.on[k] !== wanted.includes(k)) this.debug.set(k, wanted.includes(k));
    }
    cat.debug.timeScale = num('speed') ?? 1;
    const t = num('t'), clip = get('clip');
    this.manual = t !== undefined;
    if (this.manual) {
      await this.renderer.setAnimationLoop(null);
      cat.debug.paused = false;
      this.widen = this.tall = this.tailLift = 0;
      this.orbit.room = 1;
      this.time = 0;
    }
    if (this.manual || q.has('at')) {
      this.stage.box.reset();
      const [x = 0, z = 0, yaw = 0] = (get('at') ?? '').split(',').filter(Boolean).map(Number);
      if ([x, z, yaw].every(Number.isFinite)) {
        const floor = { y: 0, nx: 0, ny: 1, nz: 0, surface: 'floor' };
        this.stage.ground(x, z, Infinity, floor);
        cat.place(x, floor.y, z, (yaw * Math.PI) / 180);
      }
    }
    if (q.has('emotion')) cat.setEmotion(get('emotion') as Emotion);
    if (q.has('tail')) cat.setTail(get('tail') as Emotion);
    const point = (k: string) => {
      const [x, y, z] = get(k)!.split(',').map(Number);
      return { x, y, z };
    };
    if (q.has('look')) this.lookAt(point('look'), 1e6);
    if (get('stairs') === '1') this.boxDrop(true);
    else if (get('push') === '1') this.boxDrop();
    else if (clip && !cat.play(clip)) console.warn(`動作 ${clip} は再生できません`);
    const sound = q.has('hear') ? point('hear') : null;
    if (sound) cat.hear(sound.x, sound.y, sound.z, 1);
    if (t !== undefined) {
      // 毛と尾の揺れも追いつくように、同じ刻みで進める
      const n = Math.round(t * 120);
      for (let i = 0; i < n; i++) {
        this.advance(1 / 120);
        if (!(i % 2) || i < n - 120) continue;
        this.renderer.updateFrame(1 / 60);
        cat.model.updateVisual(1 / 60, (this.time += 1 / 60), true);
      }
      cat.debug.paused = true;
    }
    const view = pick('view', VIEWS);
    if (view) this.orbit.set(view);
    if (q.has('orbit')) this.orbit.auto = get('orbit') === '1';
    if (['yaw', 'pitch', 'dist', 'fov'].some((k) => q.has(k))) this.orbit.aim({ yaw: num('yaw'), pitch: num('pitch'), dist: num('dist'), fov: num('fov') });
    this.orbit.snap();
    if (this.manual) await this.shot();
  }
  /** 止めた場面を描き切る。2 枚描くのは、影と段階の切り替えを落ち着かせるため */
  async shot(): Promise<void> {
    for (let i = 0; i < 2; i++) {
      this.draw(0);
      this.cat.model.settle();
      await this.finished();
    }
    this.draw(0);
    await this.finished();
  }
  /** n フレーム分を画面の周期を待たずに描き、1 枚あたりの時間を返す */
  async measure(frames = 120): Promise<{ total: number; cpu: number; gpu: number | null; p95: number; calls: number; triangles: number }> {
    await this.renderer.setAnimationLoop(null);
    // WebGL の時間クエリはブラウザーに制御を返すまで完了しない。同期計測では合計と CPU だけを出す。
    const all: number[] = [], timer = this.backend === 'WebGPU' ? new THREE.GPUTimer(this.renderer) : null;
    let cpu = 0, gpu: number | null = 0, calls = 0, triangles = 0;
    for (let i = 0; i < frames + 10; i++) {
      const from = performance.now();
      this.advance(1 / 60);
      this.orbit.update(1 / 60, this.cat.debug.gait === 'jump');
      timer?.begin();
      this.draw(1 / 60);
      const result = timer?.end(), mid = performance.now();
      await this.finished();
      if (i === frames + 9) ({ drawCalls: calls, triangles } = this.renderer.info.render);
      // GPU の時刻は、フレームを進めた時に読み出される
      this.renderer.updateFrame(0);
      const g = (await result)?.delta;
      if (i < 10) continue;
      all.push(performance.now() - from);
      cpu += mid - from;
      gpu = g === undefined || gpu === null ? null : gpu + g;
    }
    const out = { total: all.reduce((a, b) => a + b) / frames, cpu: cpu / frames, gpu: gpu === null ? null : gpu / frames, p95: all.sort((a, b) => a - b)[Math.floor(frames * 0.95)], calls, triangles };
    if (!this.manual) this.start();
    return out;
  }
  /** 長く動かした時に増え続ける物がないかを見る */
  memory(): { geometries: number; textures: number; heapMB: number | null } {
    const m = this.renderer.info.memory, heap = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    return { geometries: m.geometries, textures: m.textures, heapMB: heap ? Math.round(heap.usedJSHeapSize / 1e5) / 10 : null };
  }
}
