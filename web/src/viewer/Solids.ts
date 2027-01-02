/** 舞台の置き物の形と、地面・壁の問い合わせ。描画には触れないので、動きの検査でも同じ物を使う。 */
import type { Ground, World } from '../cat/types';

/** 置き物 1 つ。x,z は底の中心、yaw は y 軸まわり。y1 は上面の高さ。y2 があれば坂で、局所 -x の端が y2、+x の端が y1 */
export interface Solid {
  round?: boolean;
  x: number; z: number; yaw: number;
  hx: number; hz: number;
  y1: number; y2?: number;
  surface: string;
  /** x の両どなりに別の置き物が続いている。中に入った物は z の側へ出す */
  joined?: boolean;
}
type Spot = World['spots'][number];

const STEP = { rise: 0.11, run: 0.26, count: 4, width: 0.7 };
const DECK = { x: 1.05, z: -2.15, half: 0.34, ramp: 1.5 };
const top = STEP.rise * STEP.count;
const box = (x: number, z: number, hx: number, hz: number, y1: number, yaw = 0, surface = 'wood'): Solid => ({ x, z, hx, hz, y1, yaw, surface });

const deck = (x: number, hx: number, y1: number): Solid => ({ ...box(x, DECK.z, hx, STEP.width / 2, y1), joined: true });
export const STAIRS = Array.from({ length: STEP.count - 1 }, (_, i) => deck(DECK.x - DECK.half - STEP.run * (STEP.count - 1.5 - i), STEP.run / 2, STEP.rise * (i + 1)));
export const LANDING = deck(DECK.x, DECK.half, top);
export const RAMP: Solid = { ...deck(DECK.x + DECK.half + DECK.ramp / 2, DECK.ramp / 2, 0.004), y2: top };
export const LOW = box(1.6, 1.15, 0.42, 0.32, 0.055, 0.12);
export const PLATFORMS = [box(1.95, -0.45, 0.25, 0.25, 0.34, -0.2), box(2.62, -0.62, 0.25, 0.25, 0.64, -0.2)];
export const CARTON = box(-1.35, 1.4, 0.23, 0.18, 0.27, 0.38, 'cardboard');
export const FOOT = box(-1.95, 0.15, 0.2, 0.2, 0.03, 0.15);
export const POST: Solid = { round: true, x: FOOT.x, z: FOOT.z, yaw: 0, hx: 0.068, hz: 0.068, y1: 0.78, surface: 'wood' };
/** ご飯と水の器。中心と、縁の半径・高さ。寸法は scripts/marks.py の BOWL と同じ（実寸 m。ずれは tests/daily.test.ts が見つける）。子猫では、体に合わせて小さくする（fitDishes） */
const DISH = { r: 0.0568, h: 0.036 };
const dish = (x: number, z: number): Solid => ({ round: true, x, z, yaw: 0, hx: DISH.r, hz: DISH.r, y1: DISH.h, surface: 'dish' });
export const DISHES = [dish(0.62, -1.05), dish(0.86, -1.05)];
/** 盛ったご飯のいちばん高い所と、水面の高さ */
export const FILL = { food: 0.0255, water: 0.0267 };
export function fitDishes(scale: number): void {
  for (const d of DISHES) {
    d.hx = d.hz = DISH.r * scale;
    d.y1 = DISH.h * scale;
  }
}
/** 猫のトイレ。縁の低い、砂の入った浅い箱。上面が砂 */
export const TRAY = box(-0.95, -0.95, 0.27, 0.38, 0.035, 0.1, 'sand');
/** 溜めて跳ぶための高い家具。正面は -z。1.0m の棚は一気に乗れ、1.4m の棚と 1.75m のたんすはよじ登り、2.35m の棚には届かない */
export const HIGH = [box(-0.85, 3.2, 0.4, 0.24, 1), box(0, 3.2, 0.45, 0.24, 1.75), box(0.8, 3.2, 0.35, 0.24, 1.4), box(2.5, 3.2, 0.4, 0.24, 2.35)];
/** 最高段の棚の裏に階段を並べ、正面と横の落下先は空ける。 */
const summit = HIGH[3], run = 0.68, count = 4;
export const BLOCK_STEPS = Array.from({ length: count }, (_, i) =>
  box(summit.x + 0.23, summit.z + summit.hz + (count - i - 0.5) * run, 0.32, run / 2, summit.y1 * (i + 1) / (count + 1)));
export const SOLIDS: Solid[] = [...STAIRS, LANDING, RAMP, LOW, ...PLATFORMS, CARTON, FOOT, POST, ...HIGH, ...BLOCK_STEPS, TRAY, ...DISHES];

/** 高台の上を +X へ滑る箱。底は棚の上、前面が猫の脇に届いたときだけ衝突を返す。 */
export class PushBox {
  readonly shelf = summit;
  readonly scale = 0.64;
  readonly hx = CARTON.hx * this.scale;
  readonly hz = CARTON.hz * this.scale;
  readonly height = CARTON.y1 * this.scale;
  readonly speed = 1.05;
  readonly start = this.shelf.x - this.shelf.hx + this.hx;
  readonly end = this.shelf.x + this.shelf.hx - this.hx - 0.105;
  x = this.start;
  private time = 0;
  private hit = false;

  reset() {
    this.time = 0;
    this.hit = false;
    this.x = this.start;
  }

  advance(dt: number, x: number, y: number, z: number, size: number, grounded: boolean): boolean {
    // 最後のジャンプが終わるまで待つ。猫が棚から離れたら次の登頂に備えて戻る。
    if (this.time === 0 && (!grounded || Math.abs(y - summit.y1) > 0.02 ||
        Math.abs(z - summit.z) > summit.hz || Math.abs(x - summit.x) > summit.hx)) return false;
    if (y < summit.y1 - 0.55) {
      this.x = Math.max(this.start, this.x - dt * this.speed);
      if (this.x === this.start) this.reset();
      return false;
    }
    if (this.x >= this.end) return false;
    this.time += dt;
    if (this.time <= 0.55) return false;
    const last = this.x;
    this.x = Math.min(this.end, this.start + (this.time - 0.55) * this.speed);
    const radius = 0.08 * size;
    if (this.hit || y + 0.18 * size < this.shelf.y1 || y + 0.07 * size > this.shelf.y1 + this.height ||
        Math.abs(z - this.shelf.z) > this.hz + radius || x + radius < last + this.hx || x - radius > this.x + this.hx) return false;
    this.hit = true;
    return true;
  }
}

/** 局所の x が lx の所の、上面の高さ */
export const topAt = (s: Solid, lx: number): number => (s.y2 === undefined ? s.y1 : s.y2 + ((s.y1 - s.y2) * (lx + s.hx)) / (2 * s.hx));

/** 目 eye と点 (x, y, z) の間を、置き物がさえぎっているか */
export function blocked(solids: readonly Solid[], eye: { x: number; y: number; z: number }, x: number, y: number, z: number): boolean {
  const x0 = Math.min(eye.x, x), x1 = Math.max(eye.x, x), z0 = Math.min(eye.z, z), z1 = Math.max(eye.z, z), y0 = Math.min(eye.y, y);
  return solids.some((s) => {
    // どの向きでも収まる範囲で先に絞り、視線の近くにある物だけ局所座標で調べる。
    const r = s.hx + s.hz, top = Math.max(s.y1, s.y2 ?? 0);
    if (x0 > s.x + r || x1 < s.x - r || z0 > s.z + r || z1 < s.z - r || y0 > top) return false;
    const c = Math.cos(s.yaw), n = Math.sin(s.yaw), ex = eye.x - s.x, ez = eye.z - s.z, dx = x - s.x, dz = z - s.z;
    let from = 0, to = 1;
    for (let axis = 0; axis < 3; axis++) {
      const a = axis === 0 ? ex * c - ez * n : axis === 1 ? eye.y : ex * n + ez * c;
      const b = axis === 0 ? dx * c - dz * n : axis === 1 ? y : dx * n + dz * c;
      const hi = axis === 0 ? s.hx : axis === 1 ? top : s.hz, lo = axis === 1 ? 0 : -hi;
      const d = b - a;
      if (Math.abs(d) < 1e-9) {
        if (a < lo || a > hi) return false;
        continue;
      }
      const p = (lo - a) / d, q = (hi - a) / d;
      from = Math.max(from, Math.min(p, q));
      to = Math.min(to, Math.max(p, q));
      if (from >= to) return false;
    }
    return true;
  });
}

/** (x, z) の真下で、fromY より下のいちばん高い面 */
export function ground(solids: readonly Solid[], x: number, z: number, fromY: number, out: Ground): boolean {
  out.y = 0;
  out.nx = out.nz = 0;
  out.ny = 1;
  out.surface = 'floor';
  for (const s of solids) {
    const dx = x - s.x, dz = z - s.z, reach = s.hx + s.hz;
    if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
    const c = Math.cos(s.yaw), n = Math.sin(s.yaw);
    const lx = dx * c - dz * n, lz = dx * n + dz * c;
    if (s.round ? lx * lx + lz * lz > s.hx * s.hx : Math.abs(lx) > s.hx || Math.abs(lz) > s.hz) continue;
    const y = topAt(s, lx);
    if (y > fromY + 1e-4 || y <= out.y) continue;
    const k = s.y2 === undefined ? 0 : (s.y2 - s.y1) / (2 * s.hx), m = 1 / Math.hypot(k, 1);
    out.y = y;
    out.nx = k * m * c;
    out.ny = m;
    out.nz = -k * m * n;
    out.surface = s.surface;
  }
  return true;
}

/** 体の球を、壁から水平に押し戻す */
export function collide(solids: readonly Solid[], position: { x: number; y: number; z: number }, radius: number): boolean {
  let hit = false;
  for (const s of solids) {
    const dx = position.x - s.x, dz = position.z - s.z, reach = s.hx + s.hz + radius;
    if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
    const c = Math.cos(s.yaw), n = Math.sin(s.yaw);
    const lx = dx * c - dz * n, lz = dx * n + dz * c;
    const above = position.y - topAt(s, Math.max(-s.hx, Math.min(s.hx, lx)));
    if (above >= radius) continue;
    // 上面より上にある球は、その高さでの切り口の半径で当てる
    const r = above > 0 ? Math.sqrt(radius * radius - above * above) : radius;
    let ox: number, oz: number;
    if (s.round) {
      const d = Math.hypot(lx, lz), push = s.hx + r - d;
      if (push <= 0) continue;
      ox = d > 1e-6 ? (lx / d) * push : push;
      oz = d > 1e-6 ? (lz / d) * push : 0;
    } else {
      const qx = Math.max(-s.hx, Math.min(s.hx, lx)), qz = Math.max(-s.hz, Math.min(s.hz, lz));
      const ex = lx - qx, ez = lz - qz, d = Math.hypot(ex, ez);
      if (d >= r) continue;
      if (d > 1e-6) {
        ox = (ex / d) * (r - d);
        oz = (ez / d) * (r - d);
      } else if (above > 0) {
        continue; // 上に乗っている
      } else {
        const px = s.joined ? Infinity : s.hx - Math.abs(lx), pz = s.hz - Math.abs(lz);
        ox = px < pz ? Math.sign(lx || 1) * (px + r) : 0;
        oz = px < pz ? 0 : Math.sign(lz || 1) * (pz + r);
      }
    }
    position.x += ox * c + oz * n;
    position.z += -ox * n + oz * c;
    hit = true;
  }
  return hit;
}

/** 着地点は正面の縁から 13cm 内側。side は正面の向き（局所 +z から） */
function perch(s: Solid, side: number): Spot {
  const nx = Math.sin(s.yaw + side), nz = Math.cos(s.yaw + side);
  const reach = Math.abs(Math.cos(side)) > 0.5 ? s.hz : s.hx, inset = Math.max(0, reach - 0.13);
  return { kind: 'perch', x: s.x + nx * inset, y: s.y1, z: s.z + nz * inset, nx, nz, height: s.y1 };
}
const bark = (kind: 'scratch' | 'climb', y: number): Spot => ({ kind, x: POST.x, y, z: POST.z + POST.hx, nx: 0, nz: 1, height: y, radius: POST.hx });
const place = (kind: 'food' | 'water' | 'toilet', s: Solid): Spot => ({ kind, x: s.x, y: s.y1, z: s.z, nx: Math.sin(s.yaw), nz: Math.cos(s.yaw), height: s.y1, radius: s.round ? s.hx : undefined });
export const SPOTS: Spot[] = [perch(LOW, -Math.PI / 2), perch(PLATFORMS[0], -Math.PI / 2), perch(PLATFORMS[1], -Math.PI / 2), perch(CARTON, Math.PI / 2), perch(LANDING, 0), bark('scratch', 0.36), bark('climb', 0.5), ...HIGH.slice(0, 3).map((s) => ({ ...perch(s, Math.PI), charge: true })), place('food', DISHES[0]), place('water', DISHES[1]), place('toilet', TRAY)];
for (const [i, s] of [...BLOCK_STEPS, summit].entries())
  SPOTS.push({ ...perch(s, 0), x: BLOCK_STEPS[0].x, stepFrom: BLOCK_STEPS[i - 1]?.y1 ?? 0 });
