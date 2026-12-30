/** 舞台の置き物の中で猫を動かし、皮膚のめり込み・足の滑り・関節の跳びなどを 1 刻みごとに測る */
import { readFileSync } from 'node:fs';
import { Quaternion, Vector3 } from 'three';
import type { Cat } from '../src/cat/Cat.ts';
import type { Ground, World } from '../src/cat/types.ts';
import { SCALE } from '../src/cat/CatSkeleton.ts';
import { SOLIDS, SPOTS, collide, ground, type Solid } from '../src/viewer/Solids.ts';
import { Dummy, makeCat } from './rig.ts';

/** ビューワーと同じ置き物のある世界 */
export class StageWorld implements World {
  spots: World['spots'];
  constructor(readonly solids: readonly Solid[] = SOLIDS) {
    this.spots = solids === SOLIDS ? SPOTS : [];
  }
  ground(x: number, z: number, from: number, out: Ground) {
    return ground(this.solids, x, z, from, out);
  }
  collide(p: { x: number; y: number; z: number }, r: number) {
    return collide(this.solids, p, r);
  }
  lux() {
    return 900;
  }
}

const file = (n: string) => readFileSync(new URL(`../public/cat/${n}`, import.meta.url)),
  meta = JSON.parse(file('mesh.json').toString()) as { arrays: Record<string, [string, number, number, number]> },
  raw = file('mesh.bin'),
  bin = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength),
  at = (n: string) => meta.arrays[n];
const POS = new Float32Array(bin, at('body.pos')[3], at('body.pos')[2] * 3),
  JOINT = new Uint8Array(bin, at('body.joint')[3], at('body.joint')[2] * 4),
  WEIGHT = new Uint8Array(bin, at('body.weight')[3], at('body.weight')[2] * 4);
const order = (JSON.parse(file('skeleton.json').toString()) as { bones: { name: string }[] }).bones.map((b) => b.name);

const top = (s: Solid, lx: number) => (s.y2 === undefined ? s.y1 : s.y2 + ((s.y1 - s.y2) * (lx + s.hx)) / (2 * s.hx));
const height = (solids: readonly Solid[], x: number, z: number) => {
  let y = 0;
  for (const s of solids) {
    if (s.surface === 'dish') continue; // 器の中は空いている。食べるときは、口が縁より下へ入る
    const c = Math.cos(s.yaw),
      n = Math.sin(s.yaw),
      dx = x - s.x,
      dz = z - s.z,
      lx = dx * c - dz * n,
      lz = dx * n + dz * c;
    if (s.round ? lx * lx + lz * lz < s.hx * s.hx : Math.abs(lx) < s.hx && Math.abs(lz) < s.hz) y = Math.max(y, top(s, lx));
  }
  return y;
};
/** 点が置き物や床の中へ入っている深さ (m)。真上か、8 方向の水平で、いちばん近い外までの距離 */
export function depth(solids: readonly Solid[], x: number, y: number, z: number): number {
  const up = height(solids, x, z) - y;
  if (up < 0.004) return Math.max(0, up);
  for (let d = 0.004; d < up; d += 0.004)
    for (let k = 0; k < 8; k++) if (height(solids, x + d * Math.cos((k * Math.PI) / 4), z + d * Math.sin((k * Math.PI) / 4)) < y + 0.004) return d;
  return up;
}

export interface Peak {
  value: number;
  at: string;
}
const peak = (): Peak => ({ value: 0, at: '' });
export class Lab {
  readonly cat: Cat;
  readonly model: Dummy;
  readonly world: StageWorld;
  t = 0;
  /** めり込み(mm) 足の滑り(mm/刻み) 体の横跳び(mm/刻み) 減速(m/s²) 肘と膝の跳び(mm/刻み²) 骨の回る速さ(度/秒) 尾の速さ(m/s) 尾の折れ(度/刻み) 足が付け根より上(mm) */
  readonly peak = { pen: peak(), tailPen: peak(), slip: peak(), hop: peak(), brake: peak(), joint: peak(), spin: peak(), tail: peak(), tailTurn: peak(), high: peak() };
  /** 接地の長さ(秒)の、いちばん短いもの */
  shortest = peak();
  private prev = new Map<string, Vector3>();
  private vel = new Map<string, Vector3>();
  private turn = new Map<string, Quaternion>();
  private since = [0, 0, 0, 0];
  private was = [true, true, true, true];
  private speed = 0;
  private readonly own: Int32Array;
  private readonly step3: number;
  constructor(world = new StageWorld(), { skin = 5 } = {}) {
    const { cat, model } = makeCat(world);
    this.cat = cat;
    this.model = model;
    this.world = world;
    this.own = Int32Array.from(order, (n) => cat.solver.id[n] ?? -1);
    this.step3 = skin;
  }
  place(x: number, z: number, yaw: number, y = 0) {
    this.cat.place(x, y, z, (yaw * Math.PI) / 180);
    this.t = 0;
    this.speed = 0;
    this.prev.clear();
    this.vel.clear();
    this.turn.clear();
    this.was.fill(true);
    this.since.fill(-9);
    this.clear();
  }
  /** いちばん大きい値だけを忘れる */
  clear() {
    this.shortest = { value: 9, at: '' };
    for (const p of Object.values(this.peak)) Object.assign(p, peak());
  }
  private note(p: Peak, value: number, what: string) {
    if (value > p.value) Object.assign(p, { value, at: `${what} ${this.t.toFixed(3)}s ${this.cat.debug.action}` });
  }
  /** seconds 秒進める。each は毎刻み、進める前に呼ぶ */
  run(seconds: number, each?: (t: number) => void): this {
    const S = this.cat.solver,
      id = S.id,
      u = SCALE * (this.model.scale ?? 1),
      v = new Vector3(),
      d = new Vector3(),
      q = new Quaternion(),
      track = ['forearm_l', 'forearm_r', 'calf_l', 'calf_r'],
      bones = ['pelvis', 'chest', 'upperarm_l', 'upperarm_r', 'forearm_l', 'forearm_r', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r'];
    for (let n = Math.round(seconds * 120); n > 0; n--) {
      each?.(this.t);
      this.cat.debug.step(1);
      this.t += 1 / 120;
      const P = this.peak,
        D = this.cat.debug,
        solids = this.world.solids;
      // 皮膚
      if (this.step3)
        for (let i = 0; i < POS.length / 3; i += this.step3) {
          v.set(0, 0, 0);
          let big = 0,
            bone = 0;
          for (let k = 0; k < 4; k++) {
            const w = WEIGHT[i * 4 + k] / 255;
            if (!w) continue;
            const b = this.own[JOINT[i * 4 + k]];
            if (w > big) {
              big = w;
              bone = b;
            }
            d.set(POS[i * 3] / SCALE, -POS[i * 3 + 2] / SCALE, POS[i * 3 + 1] / SCALE)
              .sub(S.H[b])
              .applyQuaternion(S.Q[b])
              .add(S.P[b]);
            v.addScaledVector(d, w);
          }
          const name = S.rig.names[bone];
          if (/^(tongue|jaw|ear|whisker|lid|lip)/.test(name)) continue;
          this.note(name.startsWith('tail') ? P.tailPen : P.pen, depth(solids, v.x * u, v.z * u, -v.y * u) * 1000, name);
        }
      for (const [i, f] of D.feet.entries()) {
        if (f.planted && this.was[i]) this.note(P.slip, (f.slip / 120) * 1000, f.name);
        if (f.planted !== this.was[i]) {
          if (!f.planted && this.since[i] > 0 && this.t - this.since[i] < this.shortest.value && D.action !== 'Jump') this.shortest = { value: this.t - this.since[i], at: `${f.name} ${this.t.toFixed(3)}s ${D.action}` };
          this.since[i] = this.t;
          this.was[i] = f.planted;
        }
        const base = S.P[id[(i > 1 ? 'upperarm' : 'thigh') + (i % 2 ? '_r' : '_l')]].z * u;
        if (/walk|trot|run|sprint|stalk/.test(D.action)) this.note(P.high, (S.P[id[(i > 1 ? 'hand' : 'foot') + (i % 2 ? '_r' : '_l')]].z * u - base) * 1000, f.name);
      }
      const r = this.model.b.root,
        w = this.prev.get('root');
      if (w) {
        const go = Math.hypot(r[0] - w.x, r[2] - w.z) - D.speed / 120;
        this.note(P.hop, go * 1000, '根元');
      }
      this.prev.set('root', new Vector3(r[0], r[1], r[2]));
      this.note(P.brake, (this.speed - D.speed) * 120, '');
      this.speed = D.speed;
      for (const name of track) {
        const p = S.P[id[name]],
          o = this.prev.get(name);
        if (o) {
          const now = d.copy(p).sub(o).multiplyScalar(u * 1000).clone(),
            last = this.vel.get(name);
          if (last) this.note(P.joint, now.distanceTo(last), name);
          this.vel.set(name, now);
        }
        this.prev.set(name, p.clone());
      }
      for (const name of bones) {
        const o = this.turn.get(name),
          c = S.Q[id[name]];
        if (o) this.note(P.spin, 2 * Math.acos(Math.min(1, Math.abs(o.dot(c)))) * 57.3 * 120, name);
        this.turn.set(name, c.clone());
      }
      S.tail.forEach((b, i) => {
        const key = `t${i}`,
          o = this.turn.get(key),
          c = S.Q[b],
          p = this.prev.get(key);
        if (o) this.note(P.tailTurn, 2 * Math.acos(Math.min(1, Math.abs(o.dot(c)))) * 57.3, `尾${i + 1}`);
        this.turn.set(key, q.copy(c).clone());
        const tip = v.copy(S.T[b]).sub(S.H[b]).applyQuaternion(c).add(S.P[b]).sub(S.P[id.pelvis]).multiplyScalar(u);
        if (p) this.note(P.tail, tip.distanceTo(p) * 120, `尾${i + 1}`);
        this.prev.set(key, tip.clone());
      });
    }
    return this;
  }
  get where() {
    const r = this.model.b.root;
    return [r[0], r[1], r[2]] as const;
  }
  /** 1 行の結果 */
  line(name: string): string {
    const P = this.peak,
      s = (k: keyof typeof P, digits = 0) => `${P[k].value.toFixed(digits)} (${P[k].at})`;
    return `${name.padEnd(22)} めり込み ${s('pen')}  尾 ${s('tailPen')}  滑り ${s('slip', 1)}  横跳び ${s('hop', 1)}  減速 ${s('brake', 1)}  関節 ${s('joint')}  回転 ${s('spin')}  尾速 ${s('tail', 1)}  尾折れ ${s('tailTurn')}  足高 ${s('high')}  最短接地 ${(this.shortest.value * 1000).toFixed(0)}ms  終わり ${this.where.map((x) => x.toFixed(2))}`;
  }
}

