/** キーボード・ゲームパッド・マウスと指。何が押されたかだけを決め、猫には触らない。 */
import type { CatInput } from '../cat/types';

export type Command = 'sit' | 'meow' | 'groom' | 'stretch' | 'scratch' | 'sleep' | 'bellyUp' | 'bellyRub' | 'rubChest' | 'righting' | 'stairs' | 'summit' | 'hiss' | 'loaf' | 'eat' | 'drink' | 'toilet' | 'rub' | 'view' | 'style';

const COMMAND: Record<string, Command> = {
  KeyJ: 'righting',
  KeyK: 'stairs',
  KeyL: 'summit',
  KeyH: 'bellyUp',
  KeyE: 'sit', KeyQ: 'meow', KeyG: 'groom', KeyR: 'stretch', KeyT: 'scratch', KeyZ: 'sleep', KeyX: 'hiss', KeyC: 'loaf', Digit1: 'eat', Digit2: 'drink', Digit3: 'toilet', Digit4: 'rub', KeyV: 'view', KeyB: 'style',
};
/** 標準配置のボタン番号 → 動作。0 A はジャンプ, 2 X は猫パンチ, 1 B, 3 Y, 4 LB, 5 RB, 11 右スティック, 12-15 十字 */
const PAD: Record<number, Command> = { 1: 'sit', 3: 'meow', 4: 'loaf', 5: 'hiss', 11: 'view', 12: 'stretch', 13: 'sleep', 14: 'groom', 15: 'scratch' };

export interface InputHandlers {
  command(c: Command): void;
  /** ジャンプのキーを押した・離した */
  jump(on: boolean): void;
  /** 猫パンチのキーを押した・離した */
  swat(on: boolean): void;
  /** 走るキーを押した。溜めているのをやめる */
  cancel(): void;
  turn(dx: number, dy: number): void;
  shift(dx: number, dy: number): void;
  zoom(ratio: number, x: number, y: number): void;
  tap(x: number, y: number): void;
  petAt(x: number, y: number): 'bellyRub' | 'rubChest' | null;
  sound(x: number, y: number): void;
}

const dead = (v: number) => (Math.abs(v) < 0.16 ? 0 : (v - Math.sign(v) * 0.16) / 0.84);

export class Input {
  /** 画面座標での移動。x 右、z 奥が負。ジャンプは on.jump で伝える */
  private readonly state: Omit<CatInput, 'jump'> = { moveX: 0, moveZ: 0, run: false, stalk: false };
  /** 画面のスティック。指で操作する時だけ使う */
  readonly stick = { x: 0, y: 0 };

  private readonly held = new Set<string>();
  private readonly pads = new Map<number, number>();
  private readonly points = new Map<number, { x: number; y: number }>();
  private start = { x: 0, y: 0, t: 0, moved: false, button: 0, pet: false };
  private lastStroke = 0;
  private readonly off = new AbortController();

  constructor(private readonly el: HTMLElement, private readonly on: InputHandlers) {
    const o = { signal: this.off.signal };
    addEventListener('keydown', (e) => this.key(e), o);
    addEventListener('keyup', (e) => {
      if (!this.held.delete(e.code)) return;
      if (e.code === 'Space') this.on.jump(false);
      else if (e.code === 'KeyF') this.on.swat(false);
    }, o);
    addEventListener('blur', () => this.release(), o);
    document.addEventListener('visibilitychange', () => this.release(), o);
    el.addEventListener('pointerdown', (e) => this.down(e), o);
    el.addEventListener('pointermove', (e) => this.move(e), o);
    el.addEventListener('pointerup', (e) => this.up(e), o);
    el.addEventListener('pointercancel', (e) => { this.points.delete(e.pointerId); el.style.cursor = ''; }, o);
    el.addEventListener('contextmenu', (e) => e.preventDefault(), o);
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : 1;
      on.zoom(Math.exp(Math.max(-120, Math.min(120, e.deltaY * unit)) * (e.ctrlKey ? 0.008 : 0.0016)), e.clientX, e.clientY);
    }, { signal: this.off.signal, passive: false });
  }

  dispose(): void {
    this.off.abort();
  }

  /** 画面のボタン。ジャンプと猫パンチは、押している間だけ溜める */
  press(c: Command | 'jump' | 'swat', down = true): void {
    if (c !== 'jump' && c !== 'swat') { if (down) this.on.command(c); return; }
    const key = c === 'jump' ? 'Space' : 'KeyF';
    if (down) this.held.add(key);
    else if (!this.held.delete(key)) return;
    this.on[c](down);
  }

  /** 毎フレーム。押しっぱなしの物とゲームパッドを state にまとめる */
  poll(dt: number): Readonly<Omit<CatInput, 'jump'>> {
    const h = this.held, s = this.state, has = (c: string) => (h.has(c) ? 1 : 0);
    // 画面のパッドは、半分ほど倒せば普通の速さで歩く
    const tilt = Math.hypot(this.stick.x, this.stick.y), push = tilt ? Math.min(1, tilt * 1.8) / tilt : 0;
    let x = has('KeyD') - has('KeyA') + this.stick.x * push, z = has('KeyS') - has('KeyW') + this.stick.y * push;
    let run = h.has('ShiftLeft') || h.has('ShiftRight') || tilt > 0.96;
    let stalk = h.has('ControlLeft') || h.has('ControlRight');
    for (const pad of navigator.getGamepads?.() ?? []) {
      if (!pad?.connected) continue;
      x += dead(pad.axes[0] ?? 0);
      z += dead(pad.axes[1] ?? 0);
      const rx = dead(pad.axes[2] ?? 0), ry = dead(pad.axes[3] ?? 0);
      if (rx || ry) this.on.turn(rx * dt * -420, ry * dt * 300);
      run ||= (pad.buttons[7]?.value ?? 0) > 0.3;
      stalk ||= (pad.buttons[6]?.value ?? 0) > 0.3;
      let bits = (pad.buttons[7]?.value ?? 0) > 0.3 ? 1 << 7 : 0;
      pad.buttons.forEach((b, i) => (bits |= b.pressed ? 1 << i : 0));
      const was = this.pads.get(pad.index) ?? 0;
      if (bits & ~was & (1 << 7)) this.on.cancel();
      if ((bits ^ was) & 1) this.on.jump(!!(bits & 1));
      if ((bits ^ was) & (1 << 2)) this.on.swat(!!(bits & (1 << 2)));
      for (const i in PAD) if (bits & ~was & (1 << +i)) this.on.command(PAD[i]);
      this.pads.set(pad.index, bits);
    }
    const m = Math.hypot(x, z), k = m > 1 ? 1 / m : 1;
    s.moveX = x * k;
    s.moveZ = z * k;
    s.run = run;
    s.stalk = stalk;
    return s;
  }

  private release(): void {
    if (this.held.has('Space')) this.on.cancel();
    if (this.held.has('KeyF')) this.on.swat(false);
    this.held.clear();
    this.points.clear();
    this.el.style.cursor = '';
    this.stick.x = this.stick.y = 0;
  }

  private key(e: KeyboardEvent): void {
    // ⌘ の組み合わせはブラウザーの物。設定の欄をキーで操作している間は、そちらに任せる
    const t = e.target instanceof HTMLElement ? e.target : null;
    if (e.metaKey || e.altKey || t?.matches('select, input') || (e.code === 'Space' && t?.matches('button, summary'))) return;
    const c = COMMAND[e.code];
    if (!c && !/^(Key[WASDF]|Shift|Control|Space)/.test(e.code)) return;
    e.preventDefault();
    if (e.repeat) return;
    this.held.add(e.code);
    if (e.code === 'Space') this.on.jump(true);
    else if (e.code === 'KeyF') this.on.swat(true);
    else if (e.code.startsWith('Shift')) this.on.cancel();
    if (c) this.on.command(c);
  }

  private down(e: PointerEvent): void {
    this.el.setPointerCapture(e.pointerId);
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.points.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.points.size === 1) {
      const pet = e.button === 0 && !!this.on.petAt(e.clientX, e.clientY);
      this.start = { x: e.clientX, y: e.clientY, t: e.timeStamp, moved: false, button: e.button, pet };
      this.lastStroke = -Infinity;
      if (pet) this.el.style.cursor = 'grabbing';
    } else {
      this.start.moved = true;
      this.start.pet = false;
      this.el.style.cursor = '';
    }
  }

  private move(e: PointerEvent): void {
    const p = this.points.get(e.pointerId);
    if (!p) {
      if (e.pointerType === 'mouse') this.el.style.cursor = this.on.petAt(e.clientX, e.clientY) ? 'grab' : '';
      return;
    }
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (this.points.size === 2) {
      const other = [...this.points].find(([id]) => id !== e.pointerId)![1];
      const before = Math.hypot(p.x - other.x, p.y - other.y), after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      this.on.shift(dx / 2, dy / 2);
      if (before > 8 && after > 8) this.on.zoom(before / after, (e.clientX + other.x) / 2, (e.clientY + other.y) / 2);
    } else {
      if (Math.hypot(e.clientX - this.start.x, e.clientY - this.start.y) > 5) this.start.moved = true;
      // 撫で始めた指がお腹からはみ出しても、離すまではカメラを回さない。
      if (this.start.pet) {
        if (this.start.moved && e.timeStamp - this.lastStroke > 85) {
          const action = this.on.petAt(e.clientX, e.clientY);
          if (action) {
            this.on.command(action);
            this.lastStroke = e.timeStamp;
          }
        }
      } else if (this.start.moved) this.on[this.start.button === 0 ? 'turn' : 'shift'](dx, dy);
    }
    p.x = e.clientX;
    p.y = e.clientY;
  }

  private up(e: PointerEvent): void {
    this.el.style.cursor = '';
    if (!this.points.delete(e.pointerId) || this.start.moved || this.points.size) return;
    if (this.start.pet) {
      const action = this.on.petAt(e.clientX, e.clientY);
      if (action) this.on.command(action);
      return;
    }
    if (this.start.button === 0 && e.timeStamp - this.start.t < 450) this.on.tap(e.clientX, e.clientY);
    else this.on.sound(e.clientX, e.clientY);
  }
}
