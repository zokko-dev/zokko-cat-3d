/** 下の 1 行と、折りたためる設定の欄。値はすべて CatViewer 側が持ち、ここは写すだけ。 */
import type { CatLook, Emotion, Style } from '../cat/types';
import { STYLES, type CatViewer } from './CatViewer';
import { LAYERS } from './Debug';
import { LANGS, lang, setLang, t, type Lang } from './i18n';
import type { RigId, TimeId } from './Light';
import type { ViewId } from './Orbit';

const BREEDS = {
  short: { furLength: 1, furDensity: 1, build: 0.5, kitten: 0 },
  coon: { furLength: 3.8, furDensity: 1.1, build: 0.9, kitten: 0 },
  kitten: { furLength: 1.1, furDensity: 1, build: 0.4, kitten: 1 },
} satisfies Record<string, Partial<CatLook>>;
const LINKS = { github: 'https://github.com/zokko-dev/zokko-cat-3d', kofi: 'https://ko-fi.com/zokko' };
const PAD = ['sit', 'loaf', 'groom', 'sleep', 'swat', 'jump'] as const;
const SHOWN = ['whole', 'front', 'left', 'back', 'top', 'face', 'paws', 'soles', 'low'] as const satisfies ViewId[];
const PALE: TimeId[] = ['night'];

type Kids = (Node | string)[];
function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<Omit<HTMLElementTagNameMap[K], 'style'>> = {}, ...kids: Kids): HTMLElementTagNameMap[K] {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
}
/** 選んだ画風を覚える・思い出す。保存を断るブラウザーでは、覚えないだけで動く */
export const remember = (style: Style): void => { try { localStorage.setItem('kiji.style', style); } catch { /* 保存できない */ } };
export const remembered = (): Style | null => { try { const s = localStorage.getItem('kiji.style'); return s !== null && Object.hasOwn(STYLES, s) ? (s as Style) : null; } catch { return null; } };
/** スマートフォン（指で操作する小さい画面）。細い毛が見づらく、通信量も気になるので、始めは軽量にする */
export const phone = (): boolean => matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;
const pressed = (b: HTMLElement, on: boolean) => b.setAttribute('aria-pressed', String(on));

export class Panel {
  private readonly sync: (() => void)[] = [];
  private readonly numbers = el('pre', { className: 'numbers', hidden: true });
  /** 画風の素材を読んでいる間だけ出す 1 行 */
  private readonly notice = el('output', { className: 'notice', hidden: true });
  private settings!: HTMLElement;
  private help!: HTMLElement;
  private settingsButton!: HTMLButtonElement;
  private helpButton!: HTMLButtonElement;
  /** 尾だけの感情。auto は猫の感情に合わせる */
  private tail: Emotion | 'auto' = 'auto';
  private frames = 0;
  private since = 0;
  private fps = 0;

  constructor(private readonly root: HTMLElement, private readonly v: CatViewer) {
    this.build();
    // マウスで使った後は、キー操作が猫へ戻るようにする
    let byPointer = false;
    root.addEventListener('pointerdown', () => (byPointer = true));
    root.addEventListener('keydown', () => (byPointer = false));
    const back = () => byPointer && (document.activeElement as HTMLElement | null)?.blur();
    root.addEventListener('change', back);
    root.addEventListener('click', (e) => (e.target as HTMLElement).matches('button, summary') && back());
    addEventListener('resize', () => this.inset());
    v.onFrame = () => this.frame();
    v.onStyle = (r, style) => {
      this.notice.hidden = r === null;
      this.notice.textContent = `${style === 'paint' ? t.loadingPaint : t.loadingBody} ${Math.round((r ?? 1) * 100)}%`;
    };
    this.refresh();
  }

  /** 欄をいまの言語で作る。言語を替えたら作り直し、開いていた欄はそのまま開いておく */
  private build(): void {
    const shown = { settings: this.settings?.hidden === false, help: this.help?.hidden === false }, unfolded = [...(this.settings?.querySelectorAll('details') ?? [])].map((d) => d.open);
    this.sync.length = 0;
    this.settingsButton = this.button(t.settings, () => this.toggle('settings'));
    this.helpButton = this.button(t.controls, () => this.toggle('help'));
    this.settings = el('aside', { className: 'side settings', hidden: !shown.settings, ariaLabel: t.settings }, this.style(), this.cat(), this.motion(), this.look(), this.checks());
    this.settings.querySelectorAll('details').forEach((d, i) => (d.open = unfolded[i] ?? d.open));
    this.help = el('aside', { className: 'side help', hidden: !shown.help, ariaLabel: t.controls }, el('h2', {}, t.controls), el('table', {}, ...t.keys.map(([k, does]) => el('tr', {}, el('th', {}, k), el('td', {}, does)))), el('p', {}, t.touch), el('p', {}, t.gamepad));
    this.settingsButton.ariaExpanded = String(shown.settings);
    this.helpButton.ariaExpanded = String(shown.help);
    this.root.replaceChildren(this.stick(), this.pad(), this.help, this.settings, this.numbers, this.notice, this.bar());
  }
  private async speak(to: Lang): Promise<void> {
    await setLang(to, true).catch((e: unknown) => console.error(e));
    this.build();
    this.refresh();
    this.root.querySelector<HTMLElement>('.links select')?.focus();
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
    else this.v.inset(this.settings.offsetWidth - this.help.offsetWidth, 0);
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
  private slider(label: string, [min, max, step]: [number, number, number], get: () => number, set: (v: number) => void, text = (v: number) => v.toFixed(2), able = () => true): HTMLElement {
    const out = el('output'), s = el('input', { type: 'range', ariaLabel: label, min: `${min}`, max: `${max}`, step: `${step}`, oninput: () => { set(+s.value); out.value = text(+s.value); } });
    const row = el('label', { className: 'row' }, label, s, out);
    this.sync.push(() => {
      s.value = `${get()}`;
      out.value = text(get());
      s.disabled = !able();
      row.ariaDisabled = able() ? null : 'true';
    });
    return row;
  }
  private check(label: string, get: () => boolean, set: (on: boolean) => void): HTMLElement {
    const c = el('input', { type: 'checkbox', onchange: () => { set(c.checked); this.refresh(); } });
    this.sync.push(() => (c.checked = get()));
    return el('label', { className: 'check' }, c, label);
  }
  private section(title: string, open: boolean, ...kids: Kids): HTMLElement {
    const head = el('summary', {}, title);
    Object.assign(head.dataset, { open: t.open, close: t.close });
    return el('details', { open }, head, ...kids);
  }

  // --- 欄 -------------------------------------------------------------------

  private bar(): HTMLElement {
    const { orbit } = this.v;
    const views = SHOWN.map((id) => {
      const b = this.button(t.views[id], () => orbit.set(id));
      this.sync.push(() => pressed(b, orbit.view === id));
      return b;
    });
    const auto = this.button(t.rotate, () => (orbit.auto = !orbit.auto));
    this.sync.push(() => pressed(auto, orbit.auto));
    const main = el('nav', { className: 'main', ariaLabel: t.camera }, this.helpButton, el('div', { className: 'views' }, ...views, auto), this.settingsButton);
    main.addEventListener('click', () => this.refresh());
    return el('div', { className: 'bar' }, main, this.links());
  }

  /** 外へのリンクと言語。狭い画面では、帯の 2 段目になる */
  private links(): HTMLElement {
    const link = (href: string, text: string) => el('a', { href, target: '_blank', rel: 'noopener' }, text);
    const pick = el('select', { ariaLabel: t.language, onchange: () => void this.speak(pick.value as Lang) }, ...Object.entries(LANGS).map(([value, name]) => el('option', { value, lang: value }, name)));
    pick.value = lang;
    return el('div', { className: 'links' }, link(LINKS.github, 'GitHub'), link(LINKS.kofi, t.support), pick);
  }

  /** 画風。設定のいちばん上に置く。選んだほうを次に開いたときも使う */
  private style(): HTMLElement {
    const buttons = (Object.keys(STYLES) as Style[]).map((k) => {
      const b = this.button(t.styles[k], () => this.setStyle(k));
      this.sync.push(() => pressed(b, this.v.style === k));
      return b;
    });
    return el('div', { className: 'styles', role: 'group', ariaLabel: t.style }, el('h2', {}, t.style), ...buttons);
  }
  setStyle(style: Style): void {
    this.v.setStyle(style).then(() => remember(this.v.style), (e: unknown) => {
      this.notice.hidden = false;
      this.notice.textContent = t.styleFailed;
      setTimeout(() => (this.notice.hidden = true), 5000);
      console.error(e);
    }).finally(() => this.refresh());
    this.refresh();
  }

  private cat(): HTMLElement {
    const v = this.v, look = () => v.cat.model.look, set = (l: Partial<CatLook>) => v.look(l);
    const breed = () => (look().kitten > 0.5 ? 'kitten' : look().furLength > 2.2 ? 'coon' : 'short');
    return this.section(t.cat, true,
      this.select(t.breed, t.breeds, breed, (b) => set(BREEDS[b])),
      this.select(t.coat, t.coats, () => look().coat, (coat) => set({ coat })),
      this.slider(t.pattern, [0, 1, 0.01], () => look().pattern, (pattern) => set({ pattern })),
      this.slider(t.furLength, [0.4, 4.6, 0.1], () => look().furLength, (furLength) => set({ furLength })),
      this.slider(t.furDensity, [0.2, 1.4, 0.05], () => look().furDensity, (furDensity) => set({ furDensity }), undefined, () => v.style !== 'lite'),                                    // 軽量版は、毛を絵に焼いてあるので変えられない
      this.slider(t.build, [0, 1, 0.01], () => look().build, (build) => set({ build })),
      this.select(t.eye, t.eyes, () => look().eye, (eye) => set({ eye })),
      this.slider(t.pupil, [0, 1, 0.01], () => look().pupil ?? look().pupilBase, (p) => set({ pupilBase: p, pupil: look().pupil === null ? null : p })),
      this.check(t.autoPupil, () => look().pupil === null, (on) => set({ pupil: on ? null : look().pupilBase })),
    );
  }

  private motion(): HTMLElement {
    const v = this.v, d = v.cat.debug;
    // debug.action は、動作名・クリップ名 (Wash_Face)・姿勢 (lie, curl) のどれか
    const plain = (x: string) => x.toLowerCase().replace('_', ''), action = () => ({ lie: 'LieDown', curl: 'Sleep', Charge: 'Jump', Hang: 'Climb', PullUp: 'Climb', RearSlap: 'PawSlap', RearJab: 'Rear', RearCombo: 'Rear', RearFlurry: 'Rear', Dig: 'Toilet', Cover: 'Toilet' })[d.action] ?? (Object.keys(t.actions) as (keyof typeof t.actions)[]).find((k) => plain(k) === plain(d.action)) ?? 'Idle';
    return this.section(t.motion, true,
      this.select(t.action, t.actions, action, (a) => v.cat.play(a)),
      this.slider(t.speed, [0.1, 2, 0.05], () => d.timeScale, (s) => (d.timeScale = s)),
      this.select(t.tail, { auto: t.tailAuto, ...t.emotions }, () => this.tail, (x) => { this.tail = x; v.cat.setTail?.(x === 'auto' ? null : x); }, !!v.cat.setTail),
      this.select(t.emotion, t.emotions, () => d.emotion, (e) => v.cat.setEmotion(e)),
      el('div', { className: 'steps' }, this.button(t.reset, () => v.cat.place?.(0, 0, 0, 0))),
    );
  }

  private look(): HTMLElement {
    const v = this.v, s = v.settings;
    return this.section(t.lighting, false,
      this.select<TimeId>(t.time, t.times, () => s.time, (time) => v.setLight({ time })),
      this.select<RigId>(t.light, t.rigs, () => s.light, (light) => v.setLight({ light })),
      this.slider(t.turn, [-180, 180, 5], () => s.turn, (turn) => v.setLight({ turn }), (x) => `${x}°`),
      this.slider(t.brightness, [0.4, 2, 0.05], () => s.brightness, (brightness) => v.setLight({ brightness })),
      this.select(t.quality, t.qualities, () => s.quality, (q) => v.setQuality(q)),
      this.check(t.props, () => s.props, (on) => v.setProps(on)),
    );
  }

  private checks(): HTMLElement {
    const v = this.v, d = v.cat.debug;
    const pause = this.button(t.pause, () => { d.paused = !d.paused; this.refresh(); });
    const slow = this.button(t.slow, () => { d.timeScale = d.timeScale === 0.25 ? 1 : 0.25; this.refresh(); });
    this.sync.push(() => pressed(pause, d.paused), () => pressed(slow, d.timeScale === 0.25));
    return this.section(t.inspect, false,
      el('div', { className: 'steps' }, pause, this.button(t.step, () => { d.paused = true; d.step(2); this.refresh(); }), slow),
      el('div', { className: 'checks' },
        ...LAYERS.map((k) => this.check(t.layers[k], () => v.debug.on[k], (on) => v.debug.set(k, on))),
        this.check(t.numbers, () => !this.numbers.hidden, (on) => (this.numbers.hidden = !on))),
    );
  }

  /** 指で操作する画面の、右下のボタン */
  private pad(): HTMLElement {
    const { input } = this.v;
    return el('div', { className: 'pad' }, ...PAD.map((k) => {
      const b = el('button', { type: 'button', className: k }, t.pad[k]), up = () => input.press(k, false);
      b.onpointerdown = (e) => { b.setPointerCapture(e.pointerId); input.press(k); };
      b.onpointerup = b.onpointercancel = up;
      b.oncontextmenu = (e) => e.preventDefault();
      b.onclick = (e) => { if (e.detail === 0) { input.press(k); up(); } };                                       // 読み上げなどから押したとき
      return b;
    }));
  }

  private stick(): HTMLElement {
    const knob = el('i'), ring = el('div', { className: 'stick', ariaLabel: t.move }, ...['up', 'right', 'down', 'left'].map((k) => el('b', { className: k })), knob), s = this.v.input.stick;
    const put = (x: number, y: number) => {
      const r = Math.max(1, Math.hypot(x, y));
      s.x = x / r;
      s.y = y / r;
      knob.style.translate = `${s.x * 38}px ${s.y * 38}px`;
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
    const { v } = this, d = v.cat.debug, m = v.cat.model.stats(), r = v.renderer.info.render, n = (x: number) => x.toLocaleString(lang), w = t.stats;
    this.numbers.classList.toggle('pale', PALE.includes(v.settings.time));
    this.numbers.textContent = [
      `${this.fps.toFixed(0)} fps   ${v.frameMs.toFixed(1)} ms   CPU ${v.cpuMs.toFixed(1)} ms   ${v.backend}`,
      `Draw Call ${n(r.drawCalls)}   ${w.triangles} ${n(r.triangles)}`,
      `${w.strands} ${n(m.strands)}   LOD ${m.lod}   ${w.ratio} ${v.renderer.getPixelRatio().toFixed(2)}`,
      `${d.action} / ${d.gait}   ${d.speed.toFixed(2)} m/s   ${w.phase} ${d.phase.toFixed(2)}   ${w.pupil} ${d.pupil.toFixed(2)}   ${t.emotions[d.emotion]}`,
      ...d.feet.map((f, i) => `${w.feet[i].padEnd(8)} ${f.planted ? w.down : w.up}   ${w.load} ${f.load.toFixed(2)}   ${w.slip} ${(f.slip * 1000).toFixed(1)} mm`),
    ].join('\n');
  }
}
