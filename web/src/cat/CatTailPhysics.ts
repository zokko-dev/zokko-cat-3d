/** 尾：8 本の骨のばね。根元は腰に付き、中ほどは遅れ、先はさらに遅れる。床と体に当たる。耳・腹・毛の小さな遅れもここ。 */
import { Quaternion, Vector3 } from 'three';
import type { Emotion } from './types.ts';
import { K, type CatSolver, type Ctl, type Footing } from './CatSkeleton.ts';
import type { Terrain } from './CatFootIK.ts';
import { Dice, RAD, chase, clamp, lerp, sin } from './CatMath.ts';

/** 感情ごとの構え：各骨の仰角、揺れの速さ(Hz)、横の振れ幅(度)、先への偏り(大きいほど先だけ動く)、休む割合 */
interface Mood {
  e: number[] | null;
  hz: number;
  amp: number;
  tip: number;
  rest: number;
  a?: number[];
}
const MOODS: Record<Emotion, Mood> = {
  calm: { e: null, hz: 0.17, amp: 9, tip: 2, rest: 0.45 },
  sleepy: { e: null, hz: 0.1, amp: 4, tip: 2, rest: 0.7 },
  happy: { e: [58, 78, 88, 90, 88, 78, 44, 6], hz: 0.5, amp: 7, tip: 1.6, rest: 0.2, a: [0, 0, 0, 0, 2, 8, 20, 34] },
  curious: { e: [-6, -18, -24, -12, 8, 28, 44, 52], hz: 0.85, amp: 26, tip: 4, rest: 0.35 },
  alert: { e: [-18, -34, -40, -34, -20, -6, 6, 12], hz: 0.28, amp: 12, tip: 1.3, rest: 0.1 },
  irritated: { e: [-4, -20, -28, -22, -8, 6, 14, 18], hz: 1.15, amp: 40, tip: 0.55, rest: 0.05 },
  hunting: { e: [-10, -16, -20, -18, -8, 4, 10, 14], hz: 1.7, amp: 24, tip: 4.5, rest: 0.1 },
  startled: { e: [46, 66, 76, 70, 48, 22, 0, -14], hz: 2.6, amp: 4, tip: 1.5, rest: 0 },
};

/** 腰から見た尾の先の速さの上限（作業寸法 /s。実寸 4m/s）と、1 刻みに回ってよい角度 */
const MAX_SPEED = 6.9,
  TURN = 12 * RAD;
const _a = new Vector3(),
  _c = new Vector3(),
  _b = new Vector3(),
  _d = new Vector3(),
  _w = new Vector3(),
  _q = new Quaternion(),
  _f: Footing = { z: 0, n: new Vector3() };

export class Tail {
  private X: Vector3[];
  private V: Vector3[];
  private aim: Vector3[];
  private old: Vector3[];
  /** 描くときの骨の向き（ならしたもの） */ private arc: Vector3[];
  private floor = new Float64Array(8);
  private bend = new Float64Array(8);
  private base = new Vector3();
  private phase = 0;
  private gain = 0.4;
  private want = 0.4;
  private next = 1;
  private lash = 0;
  private fresh = true;
  /** 前の刻みの、腰から見た尾の向き */ private dir: Vector3[];
  private e = new Float64Array(8);
  private pose = 0;
  private lay = 0;
  mood: Emotion = 'calm';
  constructor(
    private S: CatSolver,
    private T: Terrain,
    private dice: Dice,
  ) {
    const v = () => S.tail.map(() => new Vector3());
    this.X = v();
    this.V = v();
    this.aim = v();
    this.old = v();
    this.arc = v();
    this.dir = v();
  }
  reset() {
    this.fresh = true;
    this.phase = 0;
    this.next = 1;
    this.pose = this.lay = 0;
    this.gain = this.want = 0.4;
    this.lash = 0;
    this.e.fill(0);
    for (const d of this.dir) d.set(0, 0, 0);
  }

  /** 感情の構えを制御値へ重ねる。own = 尾を自由に使ってよい度合い（座って巻いているときなどは 0 に近く、先だけ動く） */
  express(h: number, c: Ctl, own: number, moving: number) {
    const m = MOODS[this.mood];
    this.next -= h;
    if (this.next <= 0) {
      this.next = this.dice.range(1.2, 5) / (1 + m.hz);
      this.want = this.dice.chance(m.rest) ? this.dice.range(0, 0.15) : this.dice.range(0.45, 1.1);
    }
    this.gain += (this.want - this.gain) * chase(h, 0.45);
    this.lash += (m.hz - this.lash) * chase(h, 0.4);
    this.phase += this.lash * h * (1 + 0.25 * Math.sin(this.phase * 1.7));
    this.pose += ((m.e ? own : 0) - this.pose) * chase(h, 0.28);
    for (let i = 0; i < 8; i++) {
      this.e[i] += ((m.e ? m.e[i] : c[K.tail_e + i]) - this.e[i]) * chase(h, 0.2);
      const u = (i + 1) / 8,
        k = m.amp * Math.pow(u, m.tip) * (1 + 0.3 * u) * this.gain * lerp(own > 0.5 ? 1 : 0.55 * u, 0.5, moving),
        w = this.phase - 0.1 * i;
      c[K.tail_e + i] =
        lerp(c[K.tail_e + i], this.e[i], this.pose * (this.mood === 'happy' || this.mood === 'startled' ? 1 : 1 - 0.35 * moving)) + k * 0.32 * sin(w * 0.5 + 0.13);
      c[K.tail_a + i] = c[K.tail_a + i] * (1 - 0.6 * this.pose) + k * sin(w) + (m.a ? m.a[i] * this.pose : 0);
    }
  }

  /** 解いた骨の尾だけを、慣性をもつ鎖で置き換える。stiff は動きの速さに合わせた硬さ。resting = 座るか伏せるかして、尾の力を抜いている */
  tick(h: number, stiff: number, own: number, resting: boolean, control = 0) {
    const { S, X, V, aim, old, bend, floor } = this,
      n = S.tail.length,
      root = S.P[S.tail[0]];
    for (let i = 0; i < n; i++) {
      old[i].copy(aim[i]);
      const b = S.tail[i];
      aim[i].subVectors(S.T[b], S.H[b]).normalize().applyQuaternion(S.Q[b]);
      // 力を抜いた尾は、床に着くまで重みで下がる
      if (i) aim[i].z -= this.lay * clamp((X[i].z - floor[i] - 0.026) / S.tailLen[i], 0, 0.8);
      aim[i].normalize();
    }
    this.lay += (+resting - this.lay) * chase(h, 0.35);
    if (this.fresh) {
      let p = root;
      for (let i = 0; i < n; i++) {
        old[i].copy(aim[i]);
        X[i].copy(p).addScaledVector(aim[i], S.tailLen[i]);
        V[i].set(0, 0, 0);
        p = X[i];
        floor[i] = -9;
      }
      this.base.copy(root);
      this.fresh = false;
    }
    // 尾の下の床。関節より上にある面（通り過ぎる台の縁など）には持ち上げない
    for (let i = 0; i < n; i++) floor[i] = this.T.probe(X[i].x, X[i].y, X[i].z + 0.02, _f) ? _f.z : -9;
    bend[0] = 60;
    for (let i = 1; i < n; i++) bend[i] = 24 + Math.acos(clamp(aim[i].dot(aim[i - 1]), -1, 1)) / RAD; // 目標の曲がりより 24 度までしか余計に折れない
    const sub = 2,
      dt = h / sub,
      vb = _b.subVectors(root, this.base).multiplyScalar(1 / h);
    if (vb.lengthSq() > 900) vb.set(0, 0, 0);
    const chest = S.P[S.id.chest],
      pel = S.P[S.id.pelvis],
      top = (MAX_SPEED + 0.8 * vb.length()) * dt,
      thighs = [S.id.thigh_l, S.id.thigh_r],
      knees = [S.id.calf_l, S.id.calf_r];
    for (let s = 1; s <= sub; s++) {
      const k = s / sub,
        q = _a.copy(this.base).lerp(root, k);
      let px = 0,
        py = 0,
        pz = 0,
        ux = vb.x,
        uy = vb.y,
        uz = vb.z;
      for (let i = 0; i < n; i++) {
        const L = S.tailLen[i],
          // 落下中は付け根から能動的に立て、接地時の反動が先まで何度も往復するのを抑える。
          w = 2 * Math.PI * lerp(4.8, 2.0, i / 7) * stiff * (1 + 0.64 * control),
          z = lerp(0.8, 0.5, i / 7) + 0.27 * control,
          t = _d.copy(old[i]).lerp(aim[i], k).normalize(),
          x = X[i],
          v = V[i];
        if (i === 0) {
          px = t.x;
          py = t.y;
          pz = t.z;
        }
        const ox = x.x,
          oy = x.y,
          oz = x.z;
        v.x += dt * (w * w * (q.x + t.x * L - x.x) - 2 * z * w * (v.x - ux));
        v.y += dt * (w * w * (q.y + t.y * L - x.y) - 2 * z * w * (v.y - uy));
        v.z += dt * (w * w * (q.z + t.z * L - x.z) - 2 * z * w * (v.z - uz));
        t.set(x.x + v.x * dt - q.x, x.y + v.y * dt - q.y, x.z + v.z * dt - q.z).normalize();
        // 隣の骨との折れを抑える
        const co = clamp(t.x * px + t.y * py + t.z * pz, -1, 1),
          lim = bend[i] * RAD;
        if (co < Math.cos(lim)) {
          t.x -= px * co;
          t.y -= py * co;
          t.z -= pz * co;
          const l = t.length() || 1,
            sn = Math.sin(lim) / l,
            cn = Math.cos(lim);
          t.set(px * cn + t.x * sn, py * cn + t.y * sn, pz * cn + t.z * sn);
        }
        // むちのように速く振れすぎない
        _w.set(ox, oy, oz);
        x.copy(q).addScaledVector(t, L);
        _c.subVectors(x, _w).addScaledVector(vb, -dt);
        const far = _c.length();
        if (far > top) x.addScaledVector(_c, top / far - 1);
        // 胴と腿を通り抜けない。クリップが尾を体に沿わせている姿勢では、骨の芯だけを避ける
        const slim = own > 0.5 ? 1 : 0.55;
        if (i > 1) {
          this.pushOut(x, pel, chest, (0.082 - 0.003 * i) * slim);
          for (const k of [0, 1]) this.pushOut(x, S.P[thighs[k]], S.P[knees[k]], (0.05 - 0.002 * i) * slim);
        }
        if (this.T.push(x, 0.03)) v.multiplyScalar(0.6);
        const lo = floor[i] + 0.03 - 0.0012 * i;
        if (x.z < lo) x.z = lo;
        t.subVectors(x, q).normalize();
        x.copy(q).addScaledVector(t, L);
        v.set((x.x - ox) / dt, (x.y - oy) / dt, (x.z - oz) / dt);
        px = t.x;
        py = t.y;
        pz = t.z;
        q.copy(x);
        ux = v.x * 0.85 + vb.x * 0.15;
        uy = v.y * 0.85 + vb.y * 0.15;
        uz = v.z * 0.85 + vb.z * 0.15;
      }
    }
    this.base.copy(root);
    // 腰から見た向きが 1 刻みに回る角度にも上限を置く
    {
      const Q = _q.copy(S.Q[S.id.pelvis]).conjugate();
      let a = root;
      for (let i = 0; i < n; i++) {
        const was = _b.copy(this.dir[i]).applyQuaternion(S.Q[S.id.pelvis]),
          l = S.tailLen[i];
        _d.copy(X[i]).sub(a).normalize();
        if (this.dir[i].lengthSq() > 0) {
          const e = Math.acos(clamp(was.dot(_d), -1, 1));
          if (e > TURN) {
            _d.addScaledVector(was, -Math.cos(e)).normalize();
            X[i].copy(a).addScaledVector(was, Math.cos(TURN) * l).addScaledVector(_d, Math.sin(TURN) * l);
            _d.copy(X[i]).sub(a).normalize();
          } else X[i].copy(a).addScaledVector(_d, l);
        }
        this.dir[i].copy(_d).applyQuaternion(Q);
        a = X[i];
      }
    }
    // 骨の向きを隣どうしでならし、1 か所で折れずに全体で弧を描かせる（付け根の向きは変えない。scripts/dynamics.py の even と同じ）
    const { arc } = this;
    for (let i = 0; i < n; i++) arc[i].subVectors(X[i], i ? X[i - 1] : root).normalize();
    for (let pass = 0; pass < 2; pass++) {
      _w.copy(arc[0]);
      for (let i = 1; i < n; i++) {
        _c.copy(arc[i]);
        if (i < n - 1) arc[i].multiplyScalar(0.5).addScaledVector(_w, 0.25).addScaledVector(arc[i + 1], 0.25).normalize();
        else arc[i].multiplyScalar(0.7).addScaledVector(_w, 0.3).normalize();
        _w.copy(_c);
      }
    }
    const p = _b.copy(root);
    for (let i = 0; i < n; i++) {
      const b = S.tail[i],
        Q = S.Q[b].copy(S.Q[i ? S.tail[i - 1] : S.id.pelvis]);
      _a.subVectors(S.T[b], S.H[b]).normalize().applyQuaternion(Q);
      const t = arc[i],
        low = clamp((Math.min(floor[i] + 0.03 - 0.0012 * i, X[i].z) - p.z) / S.tailLen[i], -0.98, 0.98); // 台の縁で床の高さが変わっても跳ばないよう、鎖の位置より上へは上げない
      if (t.z < low) t.setZ(0).normalize().multiplyScalar(Math.sqrt(1 - low * low)).setZ(low); // ならした後も床の上に保つ
      Q.premultiply(_q.setFromUnitVectors(_a, t)).normalize();
      if (i) S.P[b].copy(p);
      p.addScaledVector(t, S.tailLen[i]);
    }
  }
  /** 胴（腰から胸までの丸い筒）の外へ出す */
  private pushOut(x: Vector3, a: Vector3, b: Vector3, r: number) {
    const ax = b.x - a.x,
      ay = b.y - a.y,
      az = b.z - a.z,
      t = clamp(((x.x - a.x) * ax + (x.y - a.y) * ay + (x.z - a.z) * az) / (ax * ax + ay * ay + az * az)),
      dx = x.x - a.x - ax * t,
      dy = x.y - a.y - ay * t,
      dz = x.z - a.z - az * t,
      d = Math.hypot(dx, dy, dz);
    if (d < r && d > 1e-6) {
      const k = (r - d) / d;
      x.x += dx * k;
      x.y += dy * k;
      x.z += dz * k;
    }
  }
}

/** 質点ばね：耳の先・腹・背の毛の骨が、体の動きに少し遅れて揺れる */
interface Lag {
  bone: number;
  at: Vector3;
  hz: number;
  z: number;
  x: Vector3;
  v: Vector3;
  last: Vector3;
  ear: number;
}
export class Jiggle {
  private items: Lag[] = [];
  private fresh = true;
  constructor(private S: CatSolver) {
    const add = (bone: string, at: number[], hz: number, z: number, ear = -1) => {
      if (bone in S.id)
        this.items.push({
          bone: S.id[bone],
          at: new Vector3(...(at as [number, number, number])).sub(S.H[S.id[bone]]),
          hz,
          z,
          x: new Vector3(),
          v: new Vector3(),
          last: new Vector3(),
          ear,
        });
    };
    const t = S.rig.ear_tip,
      b = S.H[S.id.belly];
    add('ear_01_l', t, 7, 0.36, S.id.ear_02_l);
    add('ear_01_r', [-t[0], t[1], t[2]], 7, 0.36, S.id.ear_02_r);
    if (b) add('belly', [b.x, b.y, b.z - 0.05], 3.6, 0.26);
    add('fur_pelvis', [0, 0.09, 0.24], 3.1, 0.3);
    add('fur_spine', [0, -0.05, 0.23], 2.8, 0.28);
    add('fur_chest', [0, -0.33, 0.3], 3, 0.28);
    add('fur_neck', [0, -0.36, 0.42], 3.4, 0.3);
  }
  reset() {
    this.fresh = true;
  }
  /** floor = 体の下の床の高さ */
  tick(h: number, floor: number) {
    const { S } = this;
    for (const o of this.items) {
      const P = S.P[o.bone],
        Q = S.Q[o.bone],
        g = _b.copy(o.at).applyQuaternion(Q).add(P);
      if (this.fresh) {
        o.x.copy(g);
        o.v.set(0, 0, 0);
        o.last.copy(g);
      }
      const w = 2 * Math.PI * o.hz;
      _d.subVectors(g, o.last).multiplyScalar(1 / h);
      o.last.copy(g);
      o.v.x += h * (w * w * (g.x - o.x.x) - 2 * o.z * w * (o.v.x - _d.x));
      o.v.y += h * (w * w * (g.y - o.x.y) - 2 * o.z * w * (o.v.y - _d.y));
      o.v.z += h * (w * w * (g.z - o.x.z) - 2 * o.z * w * (o.v.z - _d.z));
      o.x.addScaledVector(o.v, h);
      const d = _a.subVectors(o.x, g);
      if (o.ear >= 0) {
        // 耳は付け根で回る
        d.clampLength(0, 0.012);
        _d.subVectors(g, P);
        const e = _w.copy(_d).addScaledVector(d, 0.9),
          low = P.z + e.z < floor + 0.01;
        if (low) e.z = floor + 0.01 - P.z; // 床に触れた耳は寝る
        _q.setFromUnitVectors(_d.normalize(), e.normalize());
        Q.premultiply(_q);
        S.P[o.ear].subVectors(S.H[o.ear], S.H[o.bone]).applyQuaternion(Q).add(P);
        S.Q[o.ear].premultiply(_q);
        if (!low) S.Q[o.ear].premultiply(_q);
      } else {
        const belly = o.bone === S.id.belly,
          k = belly ? 0.0045 : 0.011,
          m = belly ? 0.01 : 0.018;
        _d.set(0, 0, -1).applyQuaternion(Q);
        d.x -= k * _d.x;
        d.y -= k * _d.y;
        d.z -= k * (1 + _d.z); // 体が傾くと毛と腹の皮が重みで垂れる
        const l = d.length();
        if (l > 1e-9) P.addScaledVector(d, (m * Math.tanh(l / m)) / l);
      }
    }
    this.fresh = false;
  }
}
