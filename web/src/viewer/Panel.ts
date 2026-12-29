/** 下の 1 行と、折りたためる設定の欄。値はすべて CatViewer 側が持ち、ここは写すだけ。 */
import type { CatLook, Emotion, Style } from '../cat/types';
import { STYLES, type CatViewer } from './CatViewer';
import { LAYERS, type Layer } from './Debug';
import { KEYS } from './Input';
import { RIGS, TIMES, type RigId, type TimeId } from './Light';
import { VIEWS, type ViewId } from './Orbit';

const COATS: Record<CatLook['coat'], string> = { kijishiro: 'キジ白', kijitora: 'キジトラ', chatora: '茶トラ', mike: '三毛', hachiware: 'ハチワレ', black: '黒', white: '白', mainecoon: 'メインクーン柄' };
const EYES: Record<CatLook['eye'], string> = { amber: '琥珀', yellow: '黄', copper: '銅', green: '緑', blue: '青' };
const BREEDS = {
  short: { ja: '日本猫（短毛）', look: { furLength: 1, furDensity: 1, build: 0.5, kitten: 0 } },
  coon: { ja: 'メインクーン', look: { furLength: 3.8, furDensity: 1.1, build: 0.9, kitten: 0 } },
  kitten: { ja: '子猫', look: { furLength: 1.1, furDensity: 1, build: 0.4, kitten: 1 } },
} satisfies Record<string, { ja: string; look: Partial<CatLook> }>;
const EMOTIONS: Record<Emotion, string> = { calm: 'おだやか', happy: 'うれしい', curious: '興味', alert: '警戒', irritated: '不機嫌', hunting: '狩り', startled: '驚き', sleepy: '眠い' };
const ACTIONS: Record<string, string> = {
  Idle: '気ままに', Walk: '歩く', Trot: '速歩', Run: '走る', Sprint: '全力で走る', Stalk: '忍び歩き', TurnLeft: '左へ向く', TurnRight: '右へ向く', Jump: 'ジャンプ', RunJump: '走ってジャンプ', Land: '着地', Sit: '座る', Loaf: '香箱', LieDown: '横になる', Sleep: '眠る', Stretch: '伸び', Yawn: 'あくび', Groom: '毛づくろい', WashFace: '顔を洗う', ScratchEar: '耳をかく', ScratchWall: '爪とぎ', Knead: 'ふみふみ', Meow: '鳴く', Purr: 'ゴロゴロ', Hiss: '威嚇', Sniff: '嗅ぐ', LookAround: '見回す', RollOver: '転がる', Pounce: '飛びかかる', PawTap: '猫パンチ', ShakeBody: '体を振る', Climb: '登る',
};
const QUALITIES = { ultra: '撮影用', high: '高（標準）', medium: '中', low: '低' };
const SHOWN: ViewId[] = ['whole', 'front', 'left', 'back', 'top', 'face', 'paws', 'soles', 'low'];
const PALE: TimeId[] = ['night'];

type Kids = (Node | string)[];
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<Omit<HTMLElementTagNameMap[K], 'style'>> = {}, ...kids: Kids): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
}
/** 選んだ画風を覚える・思い出す。保存を断るブラウザーでは、覚えないだけで動く */
export const remember = (style: Style): void => { try { localStorage.setItem('kiji.style', style); } catch { /* 保存できない */ } };
export const remembered = (): Style => { try { return localStorage.getItem('kiji.style') === 'paint' ? 'paint' : 'real'; } catch { return 'real'; } };
const pressed = (b: HTMLElement, on: boolean) => b.setAttribute('aria-pressed', String(on));

export class Panel {
  private readonly sync: (() => void)[] = [];
  private readonly numbers = el('pre', { className: 'numbers', hidden: true });
  /** 画風の素材を読んでいる間だけ出す 1 行 */
  private readonly notice = el('output', { className: 'notice', hidden: true });
  private readonly settings: HTMLElement;
  private readonly help: HTMLElement;
  private readonly settingsButton: HTMLButtonElement;
  private readonly helpButton: HTMLButtonElement;
  private frames = 0;
  private since = 0;
  private fps = 0;

  constructor(private readonly root: HTMLElement, private readonly v: CatViewer) {
    this.settingsButton = this.button('設定', () => this.toggle('settings'));
    this.helpButton = this.button('操作', () => this.toggle('help'));
    this.settings = el('aside', { className: 'side settings', hidden: true, ariaLabel: '設定' }, this.style(), this.cat(), this.motion(), this.look(), this.checks());
    this.help = el('aside', { className: 'side help', hidden: true, ariaLabel: '操作' }, el('h2', {}, '操作'), el('table', {}, ...KEYS.map(([k, t]) => el('tr', {}, el('th', {}, k), el('td', {}, t)))), el('p', {}, 'ゲームパッドにも対応しています。左スティックで移動、右スティックで視点、A でジャンプ（長押しで溜める）、RT で走ります。'));
    root.append(this.stick(), this.help, this.settings, this.numbers, this.notice, this.bar());
    // マウスで使った後は、キー操作が猫へ戻るようにする
    let byPointer = false;
    root.addEventListener('pointerdown', () => (byPointer = true));
    root.addEventListener('keydown', () => (byPointer = false));
    const back = () => byPointer && (document.activeElement as HTMLElement | null)?.blur();
    root.addEventListener('change', back);
    root.addEventListener('click', (e) => (e.target as HTMLElement).matches('button, summary') && back());
    addEventListener('resize', () => this.inset());
    v.onFrame = () => this.frame();
    v.onStyle = (r) => {
      this.notice.hidden = r === null;
      this.notice.textContent = `絵画調を読み込んでいます ${Math.round((r ?? 1) * 100)}%`;
    };
    this.refresh();
  }

  /** 猫や画面の値を、欄へ写し直す */
  refresh(): void {
    for (const f of this.sync) f();
  }

  toggle(which: 'settings' | 'help', open?: boolean): void {
    const side = this[which], other = which === 'settings' ? this.help : this.settings;
    side.hidden = open === undefined ? !side.hidden : !open;
    if (!side.hidden && innerWidth < 900) other.hidden = true;
    this.settingsButton.setAttribute('aria-expanded', String(!this.settings.hidden));
    this.helpButton.setAttribute('aria-expanded', String(!this.help.hidden));
    this.refresh();
    this.inset();
  }
  private inset(): void {
    const open = !this.settings.hidden || !this.help.hidden, narrow = innerWidth <= 720;
    this.root.classList.toggle('open', open);
    if (narrow) this.v.inset(0, open ? innerHeight * 0.46 : 0);
    else this.v.inset((this.settings.hidden ? 0 : 276) - (this.help.hidden ? 0 : 276), 0);
  }

  // --- 部品 -----------------------------------------------------------------

  private button(text: string, act: () => void): HTMLButtonElement {
    return el('button', { type: 'button', onclick: act }, text);
  }
  private select<K extends string>(label: string, options: Record<K, string>, get: () => K, set: (v: K) => void, able = true): HTMLElement {
    const s = el('select', { ariaLabel: label, disabled: !able, onchange: () => { set(s.value as K); this.refresh(); } }, ...Object.entries(options).map(([value, t]) => el('option', { value }, t as string)));
    this.sync.push(() => (s.value = get()));
    const row = el('label', { className: 'row' }, label, s);
    if (!able) row.ariaDisabled = 'true';
    return row;
  }
  private slider(label: string, [min, max, step]: [number, number, number], get: () => number, set: (v: number) => void, text = (v: number) => v.toFixed(2)): HTMLElement {
    const out = el('output'), s = el('input', { type: 'range', ariaLabel: label, min: `${min}`, max: `${max}`, step: `${step}`, oninput: () => { set(+s.value); out.value = text(+s.value); } });
    this.sync.push(() => {
      s.value = `${get()}`;
      out.value = text(get());
    });
    return el('label', { className: 'row' }, label, s, out);
  }
  private check(label: string, get: () => boolean, set: (on: boolean) => void): HTMLElement {
    const c = el('input', { type: 'checkbox', onchange: () => { set(c.checked); this.refresh(); } });
    this.sync.push(() => (c.checked = get()));
    return el('label', { className: 'check' }, c, label);
  }
  private section(title: string, open: boolean, ...kids: Kids): HTMLElement {
    return el('details', { open }, el('summary', {}, title), ...kids);
  }

  // --- 欄 -------------------------------------------------------------------

  private bar(): HTMLElement {
    const { orbit } = this.v;
    const views = SHOWN.map((id) => {
      const b = this.button(VIEWS[id].ja, () => orbit.set(id));
      this.sync.push(() => pressed(b, orbit.view === id));
      return b;
    });
    const auto = this.button('自動回転', () => (orbit.auto = !orbit.auto));
    this.sync.push(() => pressed(auto, orbit.auto));
    const bar = el('nav', { className: 'bar', ariaLabel: '視点' }, this.helpButton, el('div', { className: 'views' }, ...views, auto), this.button('音を鳴らす', () => this.v.makeSound()), this.settingsButton);
    bar.addEventListener('click', () => this.refresh());
    return bar;
  }

  /** 画風。設定のいちばん上に置く。選んだほうを次に開いたときも使う */
  private style(): HTMLElement {
    const buttons = (Object.keys(STYLES) as Style[]).map((k) => {
      const b = this.button(STYLES[k], () => this.setStyle(k));
      this.sync.push(() => pressed(b, this.v.style === k));
      return b;
    });
    return el('div', { className: 'styles', role: 'group', ariaLabel: '画風' }, el('h2', {}, '画風'), ...buttons);
  }
  setStyle(style: Style): void {
    this.v.setStyle(style).then(() => remember(this.v.style), (e: unknown) => {
      this.notice.hidden = false;
      this.notice.textContent = '絵画調を読み込めませんでした。通信を確かめて、もう一度選んでください';
      setTimeout(() => (this.notice.hidden = true), 5000);
      console.error(e);
    }).finally(() => this.refresh());
    this.refresh();
  }

  private cat(): HTMLElement {
    const v = this.v, look = () => v.cat.model.look, set = (l: Partial<CatLook>) => v.look(l);
    const breed = () => (look().kitten > 0.5 ? 'kitten' : look().furLength > 2.2 ? 'coon' : 'short');
    return this.section('猫', true,
      this.select('種類', { short: BREEDS.short.ja, coon: BREEDS.coon.ja, kitten: BREEDS.kitten.ja }, breed, (b) => set(BREEDS[b].look)),
      this.select('毛色', COATS, () => look().coat, (coat) => set({ coat })),
      this.slider('模様', [0, 1, 0.01], () => look().pattern, (pattern) => set({ pattern })),
      this.slider('毛の長さ', [0.4, 4.6, 0.1], () => look().furLength, (furLength) => set({ furLength })),
      this.slider('密度', [0.2, 1.4, 0.05], () => look().furDensity, (furDensity) => set({ furDensity })),
      this.slider('体格', [0, 1, 0.01], () => look().build, (build) => set({ build })),
      this.select('目の色', EYES, () => look().eye, (eye) => set({ eye })),
      this.check('瞳孔を明るさに合わせる', () => look().pupil === null, (on) => set({ pupil: on ? null : v.cat.debug.pupil })),
      this.slider('瞳孔', [0, 1, 0.01], () => look().pupil ?? v.cat.debug.pupil, (pupil) => { set({ pupil }); this.refresh(); }),
    );
  }

  private motion(): HTMLElement {
    const v = this.v, d = v.cat.debug;
    let tail: Emotion | 'auto' = 'auto';
    // debug.action は、動作名・クリップ名 (Wash_Face)・姿勢 (lie, curl) のどれか
    const plain = (x: string) => x.toLowerCase().replace('_', ''), action = () => ({ lie: 'LieDown', curl: 'Sleep', Charge: 'Jump', Hang: 'Climb', PullUp: 'Climb' })[d.action] ?? Object.keys(ACTIONS).find((k) => plain(k) === plain(d.action)) ?? 'Idle';
    return this.section('動き', true,
      this.select('動作', ACTIONS, action, (a) => v.cat.play(a)),
      this.slider('速度', [0.1, 2, 0.05], () => d.timeScale, (s) => (d.timeScale = s)),
      this.select('尾', { auto: '感情に合わせる', ...EMOTIONS }, () => tail, (t) => { tail = t; v.cat.setTail?.(t === 'auto' ? null : t); }, !!v.cat.setTail),
      this.select('感情', EMOTIONS, () => d.emotion, (e) => v.cat.setEmotion(e)),
      el('div', { className: 'steps' }, this.button('始めの場所に戻す', () => v.cat.place?.(0, 0, 0, 0))),
    );
  }

  private look(): HTMLElement {
    const v = this.v, s = v.settings, ja = <K extends string>(o: Record<K, { ja: string }>) => Object.fromEntries(Object.entries(o).map(([k, x]) => [k, (x as { ja: string }).ja])) as Record<K, string>;
    return this.section('光と描画', false,
      this.select<TimeId>('時間帯', ja(TIMES), () => s.time, (time) => v.setLight({ time })),
      this.select<RigId>('光', ja(RIGS), () => s.light, (light) => v.setLight({ light })),
      this.slider('光の向き', [-180, 180, 5], () => s.turn, (turn) => v.setLight({ turn }), (x) => `${x}°`),
      this.slider('明るさ', [0.4, 2, 0.05], () => s.brightness, (brightness) => v.setLight({ brightness })),
      this.select('描画品質', QUALITIES, () => s.quality, (q) => v.setQuality(q)),
      this.check('置き物を出す', () => s.props, (on) => v.setProps(on)),
    );
  }

  private checks(): HTMLElement {
    const v = this.v, d = v.cat.debug;
    const pause = this.button('一時停止', () => { d.paused = !d.paused; this.refresh(); });
    const slow = this.button('スロー', () => { d.timeScale = d.timeScale === 0.25 ? 1 : 0.25; this.refresh(); });
    this.sync.push(() => pressed(pause, d.paused), () => pressed(slow, d.timeScale === 0.25));
    return this.section('確認', false,
      el('div', { className: 'steps' }, pause, this.button('コマ送り', () => { d.paused = true; d.step(2); this.refresh(); }), slow),
      el('div', { className: 'checks' },
        ...(Object.keys(LAYERS) as Layer[]).map((k) => this.check(LAYERS[k], () => v.debug.on[k], (on) => v.debug.set(k, on))),
        this.check('数値', () => !this.numbers.hidden, (on) => (this.numbers.hidden = !on))),
    );
  }

  private stick(): HTMLElement {
    const knob = el('i'), ring = el('div', { className: 'stick', ariaLabel: '移動' }, knob), s = this.v.input.stick;
    const put = (x: number, y: number) => {
      const r = Math.max(1, Math.hypot(x, y));
      s.x = x / r;
      s.y = y / r;
      knob.style.translate = `${s.x * 35}px ${s.y * 35}px`;
    };
    const move = (e: PointerEvent) => {
      if (!ring.hasPointerCapture(e.pointerId)) return;
      const b = ring.getBoundingClientRect();
      put(((e.clientX - b.left) / b.width - 0.5) * 2.4, ((e.clientY - b.top) / b.height - 0.5) * 2.4);
    };
    ring.onpointerdown = (e) => {
      ring.setPointerCapture(e.pointerId);
      move(e);
    };
    ring.onpointermove = move;
    ring.onpointerup = ring.onpointercancel = () => put(0, 0);
    return ring;
  }

  /** 数値は 1 秒に 4 回だけ書き換える */
  private frame(): void {
    const now = performance.now();
    this.frames++;
    if (now - this.since < 250) return;
    this.fps = (this.frames * 1000) / (now - this.since);
    this.frames = 0;
    this.since = now;
    // 猫が自分で変えた物（動作・瞳孔・感情）も映す。触っている最中の欄は書き換えない
    if (!this.settings.hidden && !this.settings.contains(document.activeElement)) this.refresh();
    if (this.numbers.hidden) return;
    const { v } = this, d = v.cat.debug, m = v.cat.model.stats(), r = v.renderer.info.render, n = (x: number) => x.toLocaleString('ja-JP');
    this.numbers.classList.toggle('pale', PALE.includes(v.settings.time));
    this.numbers.textContent = [
      `${this.fps.toFixed(0)} fps   ${v.frameMs.toFixed(1)} ms   CPU ${v.cpuMs.toFixed(1)} ms   ${v.backend}`,
      `Draw Call ${n(r.drawCalls)}   ポリゴン ${n(r.triangles)}`,
      `毛 ${n(m.strands)} 本   LOD ${m.lod}   画素比 ${v.renderer.getPixelRatio().toFixed(2)}`,
      `${d.action} / ${d.gait}   ${d.speed.toFixed(2)} m/s   位相 ${d.phase.toFixed(2)}   瞳孔 ${d.pupil.toFixed(2)}   ${EMOTIONS[d.emotion]}`,
      ...d.feet.map((f) => `${f.name.padEnd(8)} ${f.planted ? '接地' : '空中'}   荷重 ${f.load.toFixed(2)}   滑り ${(f.slip * 1000).toFixed(1)} mm`),
    ].join('\n');
  }
}
