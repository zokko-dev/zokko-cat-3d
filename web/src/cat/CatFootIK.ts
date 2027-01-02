/** 足：接地したら離れる瞬間まで地面に止め、坂や段の高さと傾きに合わせる。歩容からもクリップからも同じ 4 本を使う。 */
import { Quaternion, Vector3 } from 'three';
import type { Ground, World } from './types.ts';
import { type CatSolver, K, KS, SCALE, SIGN, type Ctl, type Footing } from './CatSkeleton.ts';
import { RAD, clamp, rotX, smooth } from './CatMath.ts';

/** 作業空間での地面の問い合わせ */
export class Terrain {
  /** 1 作業寸法の実寸 (m)。子猫では小さい */ unit = SCALE;
  private g: Ground = { y: 0, nx: 0, ny: 1, nz: 0, surface: '' };
  private ball = { x: 0, y: 0, z: 0 };
  constructor(public world: World) {}
  /** 立てる面を探す。床が無いか、見つけた床が物の中（登れない段の下）なら false */
  probe(x: number, y: number, from: number, out: Footing): boolean {
    const g = this.g,
      u = this.unit,
      ok = this.world.ground(x * u, -y * u, from * u, g);
    if (!ok) return false;
    out.z = g.y / u;
    this.dish = g.surface === 'dish';
    out.n.set(g.nx, -g.nz, g.ny);
    return !this.hits(x, y, out.z + 0.02, 1e-4);
  }
  /** 地面をたどって a から (x, y) へ歩く。1 歩で登れない段や深い落ち込みの手前で止まる。out は着いた所、top は通った中でいちばん高い所。最後まで行けたら true */
  walk(a: Vector3, x: number, y: number, out: Vector3, n: Vector3, oneStep = false): boolean {
    const dx = x - a.x,
      dy = y - a.y,
      k = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.06));
    if (!this.probe(a.x, a.y, a.z + 0.05, _f)) _f.z = a.z;
    out.set(a.x, a.y, _f.z);
    n.copy(_f.n);
    this.top = _f.z;
    let stepped = false;
    for (let i = 1; i <= k; i++) {
      const px = a.x + (dx * i) / k,
        py = a.y + (dy * i) / k;
      if (!this.probe(px, py, out.z + CLIMB, _f) || _f.z < out.z - DROP) return false;
      // 歩きの前足は、一段ずつなら届く段でも一度に二段は降りない。
      if (oneStep && out.z - _f.z > RISER) {
        if (stepped) return false;
        stepped = true;
      }
      out.set(px, py, _f.z);
      n.copy(_f.n);
      this.top = Math.max(this.top, _f.z);
    }
    return true;
  }
  top = 0;
  /** 最後に probe で調べた所が、器か */ dish = false;
  /** 点のまわり半径 r に物があるか */
  private hits(x: number, y: number, z: number, r: number) {
    const u = this.unit,
      b = this.ball;
    b.x = x * u;
    b.y = z * u;
    b.z = -y * u;
    return this.world.collide(b, r * u);
  }
  /** (x, y) に yaw を向いて立てるか。四つ足の下の床が高さ z でそろい（差は slack まで）、体の入る空きがある */
  room(x: number, y: number, z: number, yaw: number, slack = 0.03): boolean {
    const fx = Math.sin(yaw * RAD),
      fy = -Math.cos(yaw * RAD);
    for (const [f, s] of SOLES) if (!this.probe(x + fx * f - fy * s, y + fy * f + fx * s, z + Math.max(0.12, slack), _f) || Math.abs(_f.z - z) >= slack) return false;
    for (const f of [-0.05, 0.3]) if (this.push(_u.set(x + fx * f, y + fy * f, z + 0.36), 0.15)) return false;
    return true;
  }
  /** 球を物の外へ水平に押し出す。動いた量を p に足し、当たったら true */
  push(p: Vector3, r: number): boolean {
    const u = this.unit,
      b = this.ball;
    b.x = p.x * u;
    b.y = p.z * u;
    b.z = -p.y * u;
    if (!this.world.collide(b, r * u)) return false;
    p.x = b.x / u;
    p.y = -b.z / u;
    return true;
  }
}

/** 立つときに床が要る所 [前へ, 左へ] */
const SOLES = [
  [0.34, 0.07],
  [0.34, -0.07],
  [0.1, 0],
  [-0.13, 0.09],
  [-0.13, -0.09],
] as const;
/** 1 歩で登れる段と、降りられる段（作業寸法。実寸 116mm と 174mm） */
export const CLIMB = 0.2,
  DROP = 0.3;
/** 足を運ぶときに、坂や低い敷居と区別する段差（実寸 58mm） */
export const RISER = 0.1;

export class Foot implements Footing {
  /** 地面に着いている点（骨の先の高さ込みではなく、地面の上の点） */
  readonly p = new Vector3();
  yaw = 0;
  planted = true;
  readonly from = new Vector3();
  fromYaw = 0;
  readonly goal = new Vector3();
  goalYaw = 0;
  aimed = false;
  u = 0;
  time = 0.2;
  rest = 9;
  heel = 0;
  load = 0;
  /** 脚が届かないぶん、着地点を手前に寄せる量 */ trim = 0;
  /** 着地点を選び直したときの跳びを、着くまでに消していく足し分 */
  readonly jog = new Vector3();
  /** 最後に地面を離れた場所。後足は、同じ側の前足跡へ置く */
  readonly print = new Vector3();
  /** 段の角を越えるために足す高さ */ clear = 0;
  /** 置ける場所が無く、踏み替えを見送る残り時間 */ hold = 0;
  /** 脚が伸びきりそうなので、次に必ず運ぶ */ urge = false;
  /** 足の真下の地面 */
  z = 0;
  readonly n = new Vector3(0, 0, 1);
  /** 骨の先まで含めた、実際に置いた位置（描画される足） */
  readonly at = new Vector3();
  readonly prev = new Vector3();
  /** クリップ再生中：クリップの足と実際の足のずれ。wait >= 0 なら踏み替えて合わせる */
  readonly off = new Vector3();
  wait = -1;
  readonly want = new Vector3();
  readonly goalN = new Vector3(0, 0, 1);
  /** 渡る間の、地面のいちばん高い所 */ top = 0;
  /** 離れたときの足がもう前にあった分 0-1（かかとを上げる動きを、その分だけ飛ばす） */ ahead = 0;
  /** 足先の骨の名前と、制御値の番号：位置、向き、手首・かかとの曲げ */
  readonly bone: string;
  readonly pos: number;
  readonly rot: number;
  readonly bend: number;
  constructor(
    readonly name: string,
    readonly front: boolean,
    readonly s: 0 | 1,
    readonly h0: number,
  ) {
    this.bone = (front ? 'hand' : 'foot') + (s ? '_r' : '_l');
    this.pos = (front ? KS.fp : KS.bp)[s];
    this.rot = (front ? KS.f_q : KS.b_q)[s];
    this.bend = (front ? KS.hp : KS.mp)[s];
  }
}

const _f: Footing = { z: 0, n: new Vector3() },
  _q = new Quaternion(),
  _r = new Quaternion(),
  _z = new Vector3(0, 0, 1),
  _v = new Vector3(),
  _u = new Vector3(),
  /** 踏み替える後足が、股関節から離れて通る距離 */ CLEAR = 0.18;

/** 地面の傾きに沿わせる回転を、足の向き q の前に掛ける */
export function tilt(q: Quaternion, n: Vector3, w = 1) {
  if (n.z < 0.9995) {
    _r.setFromUnitVectors(
      _z,
      _v
        .copy(n)
        .lerp(_z, 1 - w)
        .normalize(),
    );
    q.premultiply(_r);
  }
  return q;
}

/** 着地点を選ぶ：段の角に掛からないよう前後左右へずらし、踏める高さの面を探す。base は、歩いて行ける地面の高さ。踏めないときは false */
export function foothold(T: Terrain, f: Foot, x: number, y: number, dx: number, dy: number, base: number, level?: number): boolean {
  const from = base + 0.12,
    n = f.goalN,
    clearance = f.front ? 0.1 : 0.11;
  let best = 9,
    found = false;
  // ずらさない所が、どちらの並びでも最初の候補。器の上かどうかで候補が変わるので、先に調べておく
  let ok = T.probe(x, y, from, _f);
  for (const [k, j] of T.dish ? ROUND : STEPS) {
    const px = x + dx * k - dy * j,
      py = y + dy * k + dx * j;
    if (k || j) ok = T.probe(px, py, from, _f);
    if (!ok || _f.z < base - DROP || _f.n.z < 0.55) continue;
    if (level !== undefined && Math.abs(_f.z - level) > RISER) continue;
    const z = _f.z,
      nx = _f.n.x,
      ny = _f.n.y,
      nz = _f.n.z;
    let edge = T.dish ? 6 : 0;
    for (const [e, g] of RIM) {
      const ex = dx * e - dy * g,
        ey = dy * e + dx * g;
      if (!T.probe(px + ex, py + ey, from, _f) || Math.abs(_f.z - z + (ex * nx + ey * ny) / nz) > 0.012) edge++;
    }
    // 前腕が段の角に触れる候補より、いちばん遠い候補でも角をかわす方を優先する。
    if (f.from.z - z > 0.05 && T.probe(px - dx * clearance, py - dy * clearance, f.from.z + 0.05, _f) && _f.z > z + 0.05) edge += f.front ? 1 : 0.7;
    const cost = Math.abs(k) * 6 + Math.abs(j) * 8 + edge * 0.9;
    if (cost < best) {
      best = cost;
      f.goal.set(px, py, z);
      n.set(nx, ny, nz);
      found = true;
      if (cost === 0) break;
    }
  }
  return found;
}
/** 試すずらし方 [前へ, 左へ] と、足の縁 */
const STEPS = [[0, 0], [0.035, 0], [-0.035, 0], [0, 0.035], [0, -0.035], [0.07, 0], [-0.07, 0], [-0.105, 0], [0.105, 0]] as const,
  /** 器の上に来たときは、もっと広く探して、その脇へ置く */
  ROUND = [...STEPS, [0, 0.07], [0, -0.07], [0, 0.105], [0, -0.105], [0, 0.14], [0, -0.14], [0.15, 0], [-0.15, 0]] as const,
  RIM = [[-0.03, 0], [0.05, 0], [0, 0.026], [0, -0.026]] as const;

/** クリップを流している間の足。クリップが止めている足は動かさず、クリップが動かす間にずれを消す。離れすぎている足は踏み替える */
export class FootKeeper {
  constructor(
    readonly feet: readonly Foot[],
    private T: Terrain,
    private S: CatSolver,
  ) {}
  /** 後足が股関節のすぐ横を通ると、膝がたたまれきって腿が跳ね回る。近づいた分だけ外を回す */
  private around(f: Foot) {
    const { S } = this,
      v = _v.copy(f.at).sub(S.P[S.id[f.s ? 'thigh_r' : 'thigh_l']]),
      side = _u.set(SIGN[f.s], 0, 0).applyQuaternion(S.Q[S.id.pelvis]),
      near = CLEAR * CLEAR - v.lengthSq(),
      a = v.dot(side);
    if (near > 0) f.at.addScaledVector(side, (Math.sqrt(a * a + near) - a) * smooth(0, 0.35, f.u) * (1 - smooth(0.65, 1, f.u)));
  }
  /** 別の動きへ移る瞬間に呼ぶ。c = これから従う制御値（世界に置いた後）。宙にある足から先に下ろす */
  enter(c: Ctl, far = 0.022, quick = 1) {
    let k = 0;
    for (const f of ORDER.map((i) => this.feet[i])) {
      const o = f.pos;
      f.off.set(f.at.x - c[o], f.at.y - c[o + 1], f.at.z - c[o + 2]);
      const d = f.off.length(),
        air = f.at.z - f.h0 - f.z > 0.02;
      f.wait = d > far ? (air ? 0 : (0.11 * k++) / quick) : -1;
      f.u = 0;
      f.time = clamp(0.17 + d * 0.5, 0.17, 0.34) / quick;
      f.from.copy(f.at);
      f.want.set(c[o], c[o + 1], c[o + 2]);
    }
  }
  /** 踏み切る前に足をそろえる。seconds 秒後には後足が 2 本とも着いている。moves が false の足は、いまの所に置いたまま */
  gather(c: Ctl, seconds: number, moves: readonly boolean[], descending = false) {
    this.enter(c, 9);
    if (descending) {
      // 縁ではまず近い手を着き、もう一方を離す前に先の後足を腹の下へ入れる。
      for (const [a, b] of [[2, 3], [0, 1]]) {
        const pair = [a, b].filter((i) => moves[i]).map((i) => this.feet[i]);
        pair.sort((l, r) => Number(l.planted) - Number(r.planted) || l.off.lengthSq() - r.off.lengthSq());
        for (const [i, f] of pair.entries()) {
          f.wait = i && f.planted ? f.front ? seconds * 0.4 : Math.min(0.03, seconds * 0.22) : 0;
          f.time = Math.max(0.075, seconds * (f.front ? 0.36 : 0.65));
        }
      }
      return;
    }
    let k = 0;
    // 宙にある足はすぐに、床にある足は、遅れているものから先に運ぶ
    for (const i of ORDER.filter((i) => moves[i]).sort((a, b) => this.feet[b].off.lengthSq() - this.feet[a].off.lengthSq())) {
      const f = this.feet[i];
      f.wait = f.at.z - f.h0 - f.z > 0.02 ? 0 : Math.min(0.025 * k++, seconds * 0.25);
      f.time = Math.max(0.09, seconds * 0.95 - f.wait);
    }
  }
  tick(h: number, c: Ctl) {
    for (const f of this.feet) {
      const { pos: o, rot: q } = f,
        dx = c[o] - f.want.x,
        dy = c[o + 1] - f.want.y,
        dz = c[o + 2] - f.want.z,
        move = Math.hypot(dx, dy, dz);
      f.want.set(c[o], c[o + 1], c[o + 2]);
      if (f.wait >= 0) {
        f.wait -= h;
        f.planted = f.wait > 0;
        if (f.wait > 0) f.at.copy(f.from);
        else {
          f.wait = 0;
          f.u = Math.min(1, f.u + h / f.time);
          const w = smooth(0, 1, f.u),
            up = Math.sin(Math.PI * f.u) ** 2 * clamp(f.off.length() * 0.4, 0.012, 0.045);
          f.at.lerpVectors(f.from, f.want, w);
          f.at.z += up;
          if (!f.front) this.around(f);
          _q.fromArray(c, q)
            .multiply(rotX(_r, 30 * Math.sin(Math.PI * f.u) ** 2))
            .toArray(c, q);
          if (f.u >= 1) {
            f.wait = -1;
            f.off.set(0, 0, 0);
          }
        }
      } else {
        const still = move < 0.02 * h;
        f.planted = still && c[K.ground] > 0.5 && f.at.z - f.h0 - f.z < 0.015;
        if (!still) f.off.multiplyScalar(Math.max(Math.exp(-move / 0.03), Math.exp(-h / 0.045))); // 速く動く足でも、ずれは 0.1 秒ほどかけて消す
        f.at.copy(f.want).add(f.off);
      }
      f.load = f.planted ? 0.5 : 0;
      f.heel = c[f.bend];
      c[o] = f.at.x;
      c[o + 1] = f.at.y;
      c[o + 2] = f.at.z;
      if (this.T.probe(f.at.x, f.at.y, f.at.z + 0.06, _f)) {
        f.z = _f.z;
        f.n.copy(_f.n);
      }
    }
  }
}
/** 踏み替える順（対角） */
const ORDER = [2, 1, 3, 0];
