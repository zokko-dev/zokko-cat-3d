/** 溜めジャンプとよじ登り：高さ、行き先、取りやめ、関節・背骨・足の滑り・めり込み・姿勢の跳び */
import { Quaternion, Vector3 } from 'three';
import { describe, expect, test } from 'vitest';
import { SCALE } from '../src/cat/CatSkeleton.ts';
import { HIGH, PLATFORMS } from '../src/viewer/Solids.ts';
import { Lab, StageWorld } from './lab.ts';

const DEG = 180 / Math.PI,
  /** 家具の前の、跳ぶ位置 (m) */ FRONT = 2.3,
  [SHELF, CHEST, TALLER, OUT] = HIGH;
/** 関節の動く範囲（度）。qa/check_clips.py と同じ */
const LIMIT = { elbow: [18, 170], knee: [18, 174], hock: [16, 175], hip: [24, 172] } as const;
type Joint = keyof typeof LIMIT;

interface Report {
  /** 出た動作と、始まった時刻 */
  log: string[];
  /** 重心（腰と胸の中点）の最高点 (m) */
  apex: number;
  /** すべての足が宙にあった間の重心の高さ */
  air: number[];
  joints: Record<Joint, [number, number]>;
  bend: { side: number; nod: number };
  /** 腰・胸・頭の速さの 1 刻みの変わり方 (m/s)。蹴る間（踏み切りの前 0.2 秒）、足が着いてからの 0.12 秒、縁を掴んでからの 0.05 秒、それ以外 */
  kick: number;
  land: number;
  grab: number;
  jerk: number;
  jerkAt: string;
  /** 胴の回る速さ（度/秒） */ spin: number;
  spinAt: string;
  end: readonly [number, number, number];
}
const lab = new Lab(new StageWorld(), { skin: 4 });
const cat = () => lab.cat;

/** (x, z) から yaw を向き、0.3 秒後から hold 秒押して離す */
function play(name: string, x: number, z: number, yaw: number, hold: number, seconds = 3.4, each?: (t: number) => void, y = 0): Report {
  const S = lab.cat.solver,
    { P, Q, H, id } = S,
    a = new Vector3(),
    b = new Vector3(),
    q = new Quaternion(),
    crest = ['_l', '_r'].map((s, i) => new Vector3(i ? -0.032 : 0.032, 0.04, 0.408).sub(H[id['thigh' + s]])),
    angle = (i: string, j: string, k: string) => a.subVectors(P[id[i]], P[id[j]]).angleTo(b.subVectors(P[id[k]], P[id[j]])) * DEG,
    trunk = ['pelvis', 'chest', 'head'].map((n) => ({ i: id[n], n, p: new Vector3(), v: new Vector3(), q: new Quaternion(), k: 0 })),
    spine = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'chest'].map((n) => id[n]),
    r: Report = { log: [], apex: 0, air: [], joints: { elbow: [180, 0], knee: [180, 0], hock: [180, 0], hip: [180, 0] }, bend: { side: 0, nod: 0 }, kick: 0, land: 0, grab: 0, jerk: 0, jerkAt: '', spin: 0, spinAt: '', end: [0, 0, 0] };
  let last = '',
    recent: { t: number; d: number; at: string }[] = [],
    flew = false,
    touch = -9,
    held = 9;
  const look = (t: number) => {
    const act = lab.cat.debug.action,
      tag = `${t.toFixed(2)}s ${act}`;
    if (act !== last) r.log.push(`${t.toFixed(2)}:${(last = act)}`);
    const up = ((P[id.pelvis].z + P[id.chest].z) / 2) * SCALE,
      flying = lab.cat.debug.feet.every((f) => !f.planted);
    r.apex = Math.max(r.apex, up);
    if (flying && act === 'Jump') r.air.push(up);
    if (/Charge|Jump|Hang|PullUp/.test(act)) {
      const add = (k: Joint, v: number) => (r.joints[k] = [Math.min(r.joints[k][0], v), Math.max(r.joints[k][1], v)]);
      ['_l', '_r'].forEach((s, i) => {
        add('elbow', angle('upperarm' + s, 'forearm' + s, 'hand' + s));
        add('knee', angle('thigh' + s, 'calf' + s, 'foot' + s));
        add('hock', angle('calf' + s, 'foot' + s, 'toes' + s));
        add('hip', a.copy(crest[i]).applyQuaternion(Q[id.pelvis]).angleTo(b.subVectors(P[id['calf' + s]], P[id['thigh' + s]])) * DEG);
      });
      for (let i = 1; i < 5; i++) {
        const { x: m, y: n, z: o, w } = q.copy(Q[spine[i - 1]]).conjugate().multiply(Q[spine[i]]);
        r.bend.side = Math.max(r.bend.side, Math.abs(Math.atan2(-2 * (m * n - o * w), 1 - 2 * (m * m + o * o))) * DEG);
        r.bend.nod = Math.max(r.bend.nod, Math.abs(Math.asin(Math.max(-1, Math.min(1, 2 * (n * o + m * w))))) * DEG);
      }
    }
    let worst = 0,
      who = '';
    for (const o of trunk) {
      const v = a.subVectors(P[o.i], o.p).multiplyScalar(120 * SCALE),
        d = v.distanceTo(o.v),
        w = 2 * Math.acos(Math.min(1, Math.abs(o.q.dot(Q[o.i])))) * DEG * 120;
      if (o.k++ > 1) {
        if (d > worst) [worst, who] = [d, o.n];
        if (w > r.spin) [r.spin, r.spinAt] = [w, `${o.n} ${tag}`];
      }
      o.v.copy(v);
      o.p.copy(P[o.i]);
      o.q.copy(Q[o.i]);
    }
    if (flew && !flying) {
      touch = t;
      for (const e of recent) if (e.t > t - 0.05) r.land = Math.max(r.land, e.d);
      recent = recent.filter((e) => e.t <= t - 0.05);
    }
    held = act === 'Hang' ? Math.min(held, t) : 9;
    if (t < touch + 0.12) r.land = Math.max(r.land, worst);
    else if (t < held + 0.05 && held < 9) r.grab = Math.max(r.grab, worst);
    else recent.push({ t, d: worst, at: `${who} ${tag}` });
    // 踏み切ったら、その前の 0.2 秒は蹴りとして別に数える
    if (flying && !flew && act === 'Jump') {
      for (const e of recent) if (e.t > t - 0.2) r.kick = Math.max(r.kick, e.d);
      recent = recent.filter((e) => e.t <= t - 0.2);
    }
    flew = flying && act === 'Jump';
    while (recent.length && recent[0].t < t - 0.25) {
      const e = recent.shift()!;
      if (e.d > r.jerk) [r.jerk, r.jerkAt] = [e.d, e.at];
    }
  };
  lab.place(x, z, yaw, y);
  lab.run(0.3, look);
  if (hold) lab.cat.charge(true);
  lab.run(hold, (t) => (look(t), each?.(t)));
  if (hold) lab.cat.charge(false);
  lab.run(seconds, (t) => (look(t), each?.(t)));
  r.end = lab.where;
  const p = lab.peak,
    j = Object.entries(r.joints).map(([k, v]) => `${k} ${v.map((n) => n.toFixed(0)).join('-')}`);
  console.log(
    `${name}\n   ${r.log.join(' ')}  頂点 ${r.apex.toFixed(2)}m  終わり ${r.end.map((n) => n.toFixed(2))}\n   めり込み ${p.pen.value.toFixed(0)}mm (${p.pen.at}) 尾 ${p.tailPen.value.toFixed(0)}  滑り ${p.slip.value.toFixed(2)}mm (${p.slip.at})  ${j.join('  ')}  背骨 横 ${r.bend.side.toFixed(1)} 縦 ${r.bend.nod.toFixed(1)}\n   速さの折れ ${r.jerk.toFixed(2)}m/s (${r.jerkAt}) 蹴り ${r.kick.toFixed(2)} 着地 ${r.land.toFixed(2)} 掴む ${r.grab.toFixed(2)}  胴の回転 ${r.spin.toFixed(0)}度/秒 (${r.spinAt})`,
  );
  return r;
}
const did = (r: Report, act: string) => r.log.some((l) => l.endsWith(`:${act}`));
/** どの場面でも守ること */
function sound(r: Report) {
  const p = lab.peak;
  expect(p.pen.value, p.pen.at).toBeLessThanOrEqual(5.5);
  expect(p.slip.value, p.slip.at).toBeLessThan(0.6);
  expect(r.bend.side).toBeLessThan(20.5);
  expect(r.bend.nod).toBeLessThan(32);
  for (const [k, [lo, hi]] of Object.entries(LIMIT)) {
    expect(r.joints[k as Joint][0], k).toBeGreaterThan(lo - 0.5);
    expect(r.joints[k as Joint][1], k).toBeLessThan(hi + 0.5);
  }
  // 立っているとき・溜め・宙・ぶら下がりでは急に動かない。蹴り・着地・縁を掴む瞬間は、力の続く範囲で
  expect(r.jerk, r.jerkAt).toBeLessThan(0.6);
  expect(r.kick).toBeLessThan(1.3);
  expect(r.land).toBeLessThan(2.2);
  expect(r.grab).toBeLessThan(1);
}
/** 4 本の足で高さ y に立っている */
function standing(y: number) {
  expect(lab.where[1]).toBeCloseTo(y, 2);
  for (const f of cat().debug.feet) {
    expect(f.planted, f.name).toBe(true);
    expect(Math.abs(f.y - y), f.name).toBeLessThan(0.004);
  }
}

test('短く押すと、jump() と同じ軌道で跳ぶ。踏み切りは遅れない', () => {
  const run = (hold: number) => {
    lab.place(0, 0, 0);
    lab.run(0.5);
    if (hold) cat().charge(true);
    else cat().jump();
    const { P, id } = cat().solver,
      y: number[] = [];
    let off = 0;
    lab.run(3, (t) => {
      if (hold && Math.abs(t - 0.5 - hold) < 0.004) cat().charge(false);
      if (cat().debug.action === 'Jump' && cat().debug.feet.every((f) => !f.planted)) {
        off ||= t - 0.5;
        y.push((P[id.pelvis].z + P[id.chest].z) / 2);
      }
    });
    return { off, y, end: lab.where };
  };
  const old = run(0);
  for (const hold of [0.05, 0.1, 0.16]) {
    const now = run(hold);
    console.log(`押す ${hold}s: 離れるまで ${now.off.toFixed(2)}s（jump() は ${old.off.toFixed(2)}s） 終わり ${now.end.map((v) => v.toFixed(3))}`);
    expect(now.off).toBeLessThanOrEqual(old.off + 0.01);
    expect(Math.abs(now.y.length - old.y.length)).toBeLessThan(3);
    expect(Math.abs(Math.max(...now.y) - Math.max(...old.y))).toBeLessThan(0.003);
    expect(Math.hypot(now.end[0] - old.end[0], now.end[2] - old.end[2])).toBeLessThan(0.01);
  }
});

test('高い家具のすぐ前で短く押すと、壁に入らず真上へ跳ぶ。1m の棚なら前足が掛かる', () => {
  for (const s of HIGH) {
    const r = play(`${s.y1}m の前で短く`, s.x, 2.56, 0, 0.1, 4);
    sound(r);
    expect(did(r, 'Jump')).toBe(true);
    standing(s === SHELF ? s.y1 : 0);
  }
});

test('溜めるほど高く、遠くへ跳ぶ', () => {
  const holds = [0.25, 0.4, 0.55, 0.7, 0.85, 1.1],
    up = holds.map((h) => play(`壁の前で ${h}s`, OUT.x, FRONT, 0, h, 2.4)),
    far = holds.map((h) => play(`何も無い所で ${h}s`, -4, -4, 90, h, 2.4));
  for (let i = 1; i < holds.length; i++) {
    expect(up[i].apex).toBeGreaterThan(up[i - 1].apex + 0.02);
    expect(far[i].end[0]).toBeGreaterThan(far[i - 1].end[0] + 0.02);
  }
  expect(far.at(-1)!.end[0] + 4).toBeGreaterThan(1.4);
});

describe('一気に乗る', () => {
  for (const [name, s, hold] of [
    ['1.0m', SHELF, 0.8],
    ['1.0m 最大', SHELF, 1.1],
    ['1.0m 溜めて待つ', SHELF, 2.6],
  ] as const)
    test(name, () => {
      for (const z of [FRONT - 0.5, FRONT, FRONT + 0.25]) {
        const r = play(`${name} z=${z}`, s.x, z, 0, hold);
        sound(r);
        standing(s.y1);
        expect(did(r, 'Hang')).toBe(false);
        // 重心は放物線
        const y = r.air.slice(6, -6),
          g = y.slice(2, -2).map((_, i) => (y[i + 4] - 2 * y[i + 2] + y[i]) * 3600);
        expect(Math.abs(g.reduce((m, v) => m + v, 0) / g.length + 9.8)).toBeLessThan(1);
      }
    });
});

describe('よじ登る', () => {
  test('壁に着いた両手で下へ掻き、胸が手を追い越してから縁へ伸ばす', () => {
    for (const [wall, yaw] of [[TALLER, 0], [CHEST, 0], [CHEST, -20], [CHEST, 20]] as const) {
      const { P, Q, id } = cat().solver,
        hands = [0, 1].map(() => ({ at: 0, down: 0, below: false, reached: false }));
      let braced = false;
      play('壁を掻く', wall.x - yaw / 80, FRONT, yaw, 1.1, 2.3, () => {
        const { feet, action } = cat().debug;
        if (action !== 'Jump') return;
        const chest = P[id.chest].z * SCALE;
        const [a, b, l, r] = feet;
        // 後足を引きつけた瞬間。手はその内側を通り、首から鼻先まで上を向く。
        if (wall.z - wall.hz - Math.min(a.z, b.z) < 0.03 && Math.abs(a.y - l.y) < 0.09) {
          braced = true;
          expect(Math.abs(a.x - b.x) - Math.abs(l.x - r.x)).toBeGreaterThan(0.03);
          expect(new Vector3(0, -1, 0).applyQuaternion(Q[id.head]).z).toBeGreaterThan(0.93);
          expect(P[id.head].z - P[id.neck_01].z).toBeGreaterThan(0.09);
        }
        hands.forEach((hand, i) => {
          const f = feet[i + 2];
          // 縁に向けて手を伸ばし直すときは、最初に手を着いた高さを更新しない。
          if (!hand.below && wall.z - wall.hz - f.z < 0.036 && f.y < wall.y1 - 0.25) {
            if (f.y > chest + 0.08) hand.at = Math.max(hand.at, f.y);
            hand.down = Math.max(hand.down, hand.at - f.y);
            if (hand.down > 0.02 && f.y < chest - 0.015) hand.below = true;
          }
          if (hand.below && f.y >= wall.y1 - 0.01) hand.reached = true;
        });
      });
      expect(braced).toBe(true);
      for (const hand of hands) {
        expect(hand.at).toBeLessThan(wall.y1 * 0.57);
        expect(hand.down).toBeLessThan(0.055);
        expect(hand.reached).toBe(true);
      }
    }
  });

  test('高い壁だけ、縁を掴む前に後足を引き寄せて一度蹴り下ろす', () => {
    for (const [s, hold] of [[SHELF, 0.4], [TALLER, 1.1], [CHEST, 1.1]] as const) {
      const { P, id } = cat().solver,
        legs = [0, 1].map(() => ({ braced: false, kicks: 0 }));
      const r = play(`${s.y1}m の壁`, s.x, FRONT, 0, hold, 4.4, () => {
        const { feet, action } = cat().debug;
        if (action !== 'Jump' || feet.some((f) => f.planted)) return;
        const hip = P[id.pelvis].z * SCALE;
        legs.forEach((leg, i) => {
          const d = s.z - s.hz - feet[i].z,
            down = hip - feet[i].y;
          // 膝を引きつけて壁に足裏を当て、足先を下へ伸ばしながら壁を離れる。
          if (d < 0.035 && down < 0.075) leg.braced = true;
          if (leg.braced && d > 0.1 && down > 0.13) {
            leg.kicks++;
            leg.braced = false;
          }
        });
      });
      expect(legs.map((leg) => leg.kicks)).toEqual(s === SHELF ? [0, 0] : [1, 1]);
      expect(did(r, 'Hang')).toBe(true);
      standing(s.y1);
    }
  });

  for (const [name, s, hold, x] of [
    ['1.75m', CHEST, 1.1, 0],
    ['1.75m 端の近く', CHEST, 1.1, 0.33],
    ['1.4m', TALLER, 1.1, 0],
    ['1.4m 溜めて待つ', TALLER, 2.6, 0],
    ['1.4m を浅い溜めで', TALLER, 0.68, 0],
    ['1.0m を浅い溜めで', SHELF, 0.4, 0],
  ] as const)
    test(name, () => {
      const r = play(name, s.x + x, FRONT, 0, hold, 4.4);
      sound(r);
      expect(did(r, 'Hang')).toBe(true);
      expect(did(r, 'PullUp')).toBe(true);
      standing(s.y1);
    });
  test('斜めから', () => {
    for (const yaw of [-20, 20]) {
      const r = play(`斜め ${yaw}`, CHEST.x - yaw / 80, FRONT, yaw, 1.1, 4.4);
      sound(r);
      expect(did(r, 'Hang')).toBe(true);
      standing(CHEST.y1);
    }
  });
  test('ぶら下がっている間に、もう一度押すか後ろへ入れると、手を離して降りる', () => {
    const space = play('手を離す', CHEST.x, FRONT, 0, 1.1, 3.6, (t) => {
      if (Math.abs(t - 2.12) < 0.004) cat().charge(true);
      if (Math.abs(t - 2.2) < 0.004) cat().charge(false);
    });
    sound(space);
    expect(did(space, 'PullUp')).toBe(false);
    standing(0);
    const back = play('後ろへ', CHEST.x, FRONT, 0, 1.1, 3.6, (t) => {
      if (t > 2.1 && t < 2.3) cat().move(0, -1, 0.48);
      if (Math.abs(t - 2.31) < 0.004) cat().move(0, 0, 0);
    });
    sound(back);
    expect(did(back, 'PullUp')).toBe(false);
    standing(0);
  });
});

test('届かない高さでは掴まず、壁に入らず、四つ足で着地する', () => {
  for (const [s, z, hold] of [
    [OUT, FRONT, 1.1],
    [OUT, FRONT + 0.25, 1.1],
    [OUT, FRONT + 0.1, 0.3],
    [CHEST, FRONT, 0.5],
  ] as const) {
    const r = play(`${s.y1}m ${hold}s`, s.x, z, 0, hold, 3.6);
    sound(r);
    expect(did(r, 'Hang')).toBe(false);
    standing(0);
  }
});

test('途中で取りやめると、跳ばずに滑らかに立つ', () => {
  for (const hold of [0.12, 0.3, 0.5, 0.8, 1.5]) {
    let gone = false;
    const r = play(`取りやめ ${hold}s`, 0, 0, 0, 2, 1.2, (t) => {
      if (!gone && t > 0.3 + hold) {
        gone = true;
        cat().cancelCharge();
      }
    });
    sound(r);
    expect(did(r, 'Jump')).toBe(false);
    standing(0);
    expect(Math.hypot(lab.where[0], lab.where[2])).toBeLessThan(0.01);
  }
});

test('溜めている間は歩かず、移動キーで向きだけを変える', () => {
  const r = play('向きを変える', -4, -4, 0, 2.2, 2.6, (t) => {
    if (t > 0.4 && t < 2.4) cat().move(1, 0, 0.48);
    if (Math.abs(t - 2.41) < 0.004) cat().move(0, 0, 0);
  });
  sound(r);
  expect(lab.where[0] + 4).toBeGreaterThan(1.3);
  expect(Math.abs(lab.where[2] + 4)).toBeLessThan(0.25);
});

test('走りながら長く押すと、止まってから溜める。短く押せば、走ったまま跳ぶ', () => {
  for (const hold of [0.1, 1.4]) {
    const r = play(`走って ${hold}s`, -4, -4, 90, 0, 0.5);
    r.log.length = 0;
    const seen = new Set<string>();
    let slow = 9;
    lab.clear();
    const from = lab.t;
    lab.run(4, (t) => {
      const u = t - from;
      if (u < 1.9) cat().move(1, 0, 3.2);
      if (Math.abs(u - 1.2) < 0.004) cat().charge(true);
      if (Math.abs(u - 1.2 - hold) < 0.004) cat().charge(false);
      if (Math.abs(u - 1.91) < 0.004) cat().move(0, 0, 0);
      seen.add(cat().debug.action);
      if (cat().debug.action === 'Jump') slow = Math.min(slow, cat().debug.speed);
    });
    console.log(lab.line(`走って ${hold}s`), [...seen].join(' '));
    expect(seen.has('Charge')).toBe(hold > 0.2);
    expect(seen.has('Jump')).toBe(true);
    if (hold < 0.2) expect(slow).toBeGreaterThan(2.6);
    expect(lab.peak.slip.value).toBeLessThan(1.5);
  }
});

test('高い所の縁へ押し続けると、跳び降りる', () => {
  for (const s of [SHELF, TALLER, CHEST]) {
    lab.place(s.x, s.z, 180, s.y1);
    let jumped = false;
    lab.run(5, () => {
      jumped ||= cat().debug.action === 'Jump';
      cat().move(0, jumped ? 0 : -1, jumped ? 0 : 0.48);
    });
    console.log(lab.line(`${s.y1}m から降りる`));
    expect(jumped).toBe(true);
    expect(lab.peak.pen.value, lab.peak.pen.at).toBeLessThan(6);
    standing(0);
  }
});

test('座っていても寝ていても、押せば溜めて跳べる', () => {
  for (const [act, wait, most] of [
    ['Sit', 3, 0.05],
    ['LieDown', 4, 1.6],
    ['Loaf', 8, 2.4],
    ['Groom', 3, 1.6],
  ] as const) {
    lab.place(-4, -4, 90);
    lab.run(0.2);
    cat().play(act);
    lab.run(wait);
    lab.clear();
    cat().charge(true);
    const from = lab.t;
    let began = 0;
    lab.run(most + 1.2, (t) => {
      if (!began && cat().debug.action === 'Charge') began = t - from;
    });
    cat().charge(false);
    lab.run(2.2);
    console.log(lab.line(`${act} から`), `溜め始め ${began.toFixed(2)}s`);
    expect(began).toBeGreaterThan(0);
    expect(began).toBeLessThan(most);
    expect(lab.where[0]).toBeGreaterThan(-3.4);
    expect(lab.peak.slip.value).toBeLessThan(1.6);
    expect(lab.peak.pen.value, lab.peak.pen.at).toBeLessThan(8);
  }
});

test('家具の間ででたらめに溜めて跳んでも、姿勢が壊れず、壁や棚に埋まらず、止まってしまわない', () => {
  const wild = new Lab(new StageWorld(), { skin: 11 });
  let s = 11;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647,
    seen = new Map<string, number>(),
    deep = { value: 0, at: '' };
  let stuck = 0,
    was = '';
  for (let n = 0; n < 240; n++) {
    // 家具の前へ戻しながら、向き・長さ・途中の割り込みを変えて続ける
    if (n % 6 === 0) wild.place(-1.6 + r() * 4.6, 1.7 + r() * 0.9, r() * 100 - 50);
    const c = wild.cat,
      k = r();
    if (k < 0.62) {
      c.charge(true);
      wild.run(0.05 + r() * 1.4, () => r() < 0.01 && c.move(r() - 0.5, r() - 0.2, 0.48));
      if (r() < 0.12) c.cancelCharge();
      if (r() < 0.08) c.play('Meow');
      c.charge(false);
    } else if (k < 0.85) c.move(r() * 2 - 1, r() * 2 - 1, [0.48, 0.95, 3.2][Math.floor(r() * 3)]);
    else c.move(0, 0, 0);
    wild.run(0.3 + r() * 1.6);
    if (r() < 0.6) c.move(0, 0, 0);
    const a = c.debug.action,
      p = wild.peak.pen;
    seen.set(a, (seen.get(a) ?? 0) + 1);
    stuck = a === was && /Hang|PullUp|Charge/.test(a) ? stuck + 1 : 0;
    was = a;
    expect(stuck, `${a} のまま`).toBeLessThan(4);
    for (const x of wild.model.b.local) if (!(Math.abs(x) < 1.01)) throw new Error(`${n} ${a} ${x}`);
    // 歩きや向き直しで角に触れる分は、ここでは数えない
    if (p.value > deep.value && /Charge|Jump|Hang|PullUp/.test(p.at)) Object.assign(deep, { value: p.value, at: `${n}: ${p.at}` });
    wild.clear();
  }
  console.log(`いちばん深いめり込み ${deep.value.toFixed(0)}mm ${deep.at} `, [...seen].map(([k, v]) => `${k} ${v}`).join(' '));
  expect(seen.get('Jump')).toBeGreaterThan(10);
  // 壁のすぐ前から斜めに跳ぶときの前腕がいちばん深い
  expect(deep.value, deep.at).toBeLessThan(35);
});

test('子猫の大きさでも、体に合った高さへ乗る', () => {
  const small = new Lab(new StageWorld(), { skin: 5 });
  (small.model as { scale?: number }).scale = 0.55;
  small.place(1.2, -0.55, 80);
  small.run(0.4);
  small.cat.charge(true);
  small.run(0.7);
  small.cat.charge(false);
  small.run(2.6);
  console.log(small.line('子猫'));
  expect(small.where[1]).toBeCloseTo(PLATFORMS[0].y1, 1);
  expect(small.peak.pen.value).toBeLessThan(8);
});
