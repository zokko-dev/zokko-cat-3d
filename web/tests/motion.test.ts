import { Quaternion, Vector3 } from 'three';
import { describe, expect, test } from 'vitest';
import { SPEED, type Cat } from '../src/cat/Cat.ts';
import type { Pose } from '../src/cat/types.ts';
import { SCALE } from '../src/cat/CatSkeleton.ts';
import { LANDING, STAIRS } from '../src/viewer/Solids.ts';
import { Lab, StageWorld } from './lab.ts';
import { Ground3, makeCat } from './rig.ts';

const MM = SCALE * 1000,
  v = new Vector3(),
  q = new Quaternion();
interface Report {
  slip: number;
  sink: number;
  float: number;
  jerk: number;
  turn: number;
  knee: [number, number];
  elbow: [number, number];
  hock: [number, number];
  at: string;
  jerkAt: string;
  sinkAt: string;
}
/** 1 刻みごとに、足の滑り・めり込み・浮き・体の速さの折れ・関節の角度を測る */
function watch(cat: Cat, world: Ground3, seconds: number, each?: (t: number) => void, fence = true): Report {
  const S = cat.solver,
    r: Report = { slip: 0, sink: 0, float: 0, jerk: 0, turn: 0, knee: [180, 0], elbow: [180, 0], hock: [180, 0], at: '', jerkAt: '', sinkAt: '' };
  const track = ['pelvis', 'chest', 'head'].map((n) => ({ n, i: S.id[n], p: new Vector3(), v: new Vector3(), k: 0 })),
    prev = cat.debug.feet.map(() => new Vector3()),
    was = cat.debug.feet.map(() => false);
  const limbs = ['_l', '_r'].flatMap((s) =>
    [
      ['knee', 'thigh', 'calf', 'foot'],
      ['elbow', 'upperarm', 'forearm', 'hand'],
      ['hock', 'calf', 'foot', 'toes'],
    ].map(([k, a, b, c]) => [k as 'knee' | 'elbow' | 'hock', S.id[a + s], S.id[b + s], S.id[c + s]] as const),
  );
  for (let n = 0; n < seconds * 120; n++) {
    each?.(n / 120);
    cat.debug.step(1);
    const t = n / 120,
      tag = `${t.toFixed(2)}s ${cat.debug.action}/${cat.debug.gait}`;
    for (const [i, f] of cat.debug.feet.entries()) {
      const p = v.set(f.x, f.y, f.z),
        front = i > 1,
        b = S.id[(front ? 'hand' : 'foot') + (i % 2 ? '_r' : '_l')];
      if (f.planted && was[i]) {
        const d = Math.hypot(p.x - prev[i].x, p.z - prev[i].z) * 1000;
        if (d > r.slip) {
          r.slip = d;
          r.at = `${f.name} ${tag}`;
        }
      }
      prev[i].copy(p);
      was[i] = f.planted;
      if (fence) {
        const g = world.height(f.x, f.z, f.y + 0.05) * 1000;
        if (f.planted) r.float = Math.max(r.float, Math.abs(f.y * 1000 - g));
        for (const s of front ? S.rig.sole_f : S.rig.sole_h) {
          q.copy(S.Q[b]);
          v.set(s[0] * (i % 2 ? -1 : 1), s[1], s[2])
            .sub(S.H[b])
            .applyQuaternion(q)
            .add(S.P[b]);
          const under = world.height(v.x * SCALE, -v.y * SCALE, v.z * SCALE + 0.05) * 1000 - v.z * MM;
          if (under > r.sink) {
            r.sink = under;
            r.sinkAt = `${f.name} ${tag} ${f.planted ? '接地' : '遊脚'}`;
          }
        }
      }
    }
    for (const o of track) {
      const d = v.copy(S.P[o.i]).sub(o.p).multiplyScalar(120),
        a = d.distanceTo(o.v);
      if (o.k > 1 && a > r.jerk) {
        r.jerk = a;
        r.jerkAt = `${o.n} ${tag}`;
      }
      o.v.copy(d);
      o.p.copy(S.P[o.i]);
      o.k++;
    }
    for (const [k, a, b, c] of limbs) {
      const x = v.copy(S.P[a]).sub(S.P[b]).normalize(),
        y = new Vector3().copy(S.P[c]).sub(S.P[b]).normalize(),
        g = Math.acos(Math.max(-1, Math.min(1, x.dot(y)))) * 57.3;
      r[k][0] = Math.min(r[k][0], g);
      r[k][1] = Math.max(r[k][1], g);
    }
  }
  return r;
}
const show = (n: string, r: Report) =>
  console.log(
    `${n.padEnd(26)} 滑り ${r.slip.toFixed(3)}mm/刻み (${r.at})  沈み ${r.sink.toFixed(1)} ${r.sinkAt}  浮き ${r.float.toFixed(1)}  速さの折れ ${(r.jerk * SCALE).toFixed(2)}m/s (${r.jerkAt})  膝 ${r.knee.map(Math.round)}  肘 ${r.elbow.map(Math.round)}  飛節 ${r.hock.map(Math.round)}`,
  );

describe('歩容', () => {
  for (const [name, speed] of [
    ['忍び', 0.22],
    ['歩き', 0.55],
    ['小走り', 0.95],
    ['走り', 3.2],
    ['疾走', 4.7],
  ] as const)
    test(`${name}：接地した足が滑らない`, () => {
      const w = new Ground3(),
        { cat } = makeCat(w);
      const r = watch(cat, w, 6, (t) => {
        if (t === 0) cat.move(0, 1, speed);
        if (t > 4.4 && t < 4.41) cat.move(0, 0, 0);
      });
      show(name, r);
      expect(r.slip).toBeLessThan(1);
      expect(r.sink).toBeLessThan(1.5);
      expect(r.float).toBeLessThan(2);
      expect(r.jerk * SCALE).toBeLessThan(0.6);
    });
  test('歩き出しや走り出しでキーを離すと、その刻みから減速する', () => {
    for (const [speed, ticks] of [[0.48, 12], [3.2, 30]]) {
      const { cat } = makeCat();
      cat.move(0, 1, speed);
      cat.debug.step(ticks);
      const before = cat.debug.speed;
      expect(before).toBeGreaterThan(0.12);
      expect(before).toBeLessThan(speed);
      cat.move(0, 0, 0);
      cat.debug.step(1);
      expect(cat.debug.speed).toBeLessThan(before);
      expect(cat.debug.speed).toBeGreaterThan(0);
    }
  });
  test('歩きからキーを離すと、少し進んで足を止める', () => {
    const { cat, model } = makeCat();
    cat.move(0, 1, 0.48);
    cat.debug.step(120);
    expect(cat.debug.speed).toBeCloseTo(0.48, 2);
    const z = model.b.root[2];
    cat.move(0, 0, 0);
    cat.debug.step(120);
    const distance = model.b.root[2] - z;
    expect(distance).toBeGreaterThan(0.03);
    expect(distance).toBeLessThan(0.07);
    expect(cat.debug.speed).toBeLessThan(0.01);
  });
  test('急な方向転換と後ろへの入力', () => {
    const w = new Ground3(),
      { cat } = makeCat(w);
    let k = 0;
    const r = watch(cat, w, 14, (t) => {
      if (t >= k * 1.1) {
        const a = ([0, 90, 180, 200, 20, -120, 60, 240, 0, 180, 0, 90, 270][k % 13] * Math.PI) / 180;
        cat.move(Math.sin(a), Math.cos(a), k % 3 === 1 ? 3.2 : 0.55);
        k++;
      }
    });
    show('方向転換', r);
    expect(r.slip).toBeLessThan(3);
    expect(r.jerk * SCALE).toBeLessThan(0.7);
  });
  test('20 度の坂を登る', () => {
    const s = new Ground3([], 0.36),
      c = makeCat(s).cat,
      up = watch(c, s, 5, (t) => {
        if (t === 0) c.move(0, 1, 0.5);
      });
    show('20 度の坂を登る', up);
    expect(up.slip).toBeLessThan(1.3);
  });
});

describe('ビューワーの置き物の中で', () => {
  const lab = new Lab();
  /** x, z, 向き, 高さ から (dx, 0) の向きへ v で進む */
  const go = (x: number, yaw: number, y: number, dx: number, v: number, seconds: number, z = -2.15) => {
    lab.place(x, z, yaw, y);
    return lab.run(seconds, (t) => {
      if (t > 0.3) lab.cat.move(dx, 0, v);
    }).peak;
  };
  test('階段を歩いて降りるときは、前脚を伸ばしきらず左右交互に一段ずつ踏む', () => {
    const mm = (y: number) => Math.round(y * 1000);
    const { cat } = makeCat(new StageWorld()),
      levels = [LANDING.y1, ...STAIRS.map((s) => s.y1).reverse(), 0].map(mm);
    for (const offset of [0, 0.09, 0.18]) {
      cat.place(LANDING.x + offset, LANDING.y1, LANDING.z, -Math.PI / 2);
      cat.move(-1, 0, SPEED.walk);
      const heights = [[levels[0]], [levels[0]]],
        planted = [true, true];
      let last = -1, reach = 0, gap = 0;
      for (let tick = 0; tick < 4 * 120; tick++) {
        cat.debug.step(1);
        const [, , left, right] = cat.debug.feet;
        expect(left.planted || right.planted, `開始位置 +${offset}m、${tick} 刻み目`).toBe(true);
        for (const [side, foot] of [left, right].entries()) {
          reach = Math.max(reach, cat.solver.reach[side]);
          if (foot.planted) {
            gap = Math.max(gap, Math.abs(foot.y - foot.ty));
            if (mm(foot.ty) !== heights[side].at(-1)) heights[side].push(mm(foot.ty));
          } else if (planted[side]) {
            expect(side).not.toBe(last);
            last = side;
          }
          planted[side] = foot.planted;
        }
      }
      expect(reach).toBeLessThan(1.01);
      expect(gap).toBeLessThan(0.003);
      expect(heights).toEqual([levels, levels]);
    }
  });
  test('坂と階段を、どの速さで登り降りしても、足も体も木に入らず、跳ばない', () => {
    let pen = 0;
    for (const v of [0.5, 0.95, 1.6, 2.4, 3.2, 4.8])
      for (const [name, x, yaw, y, dx] of [
        ['坂 登り', 4.6, -90, 0, -1],
        ['階段 登り', -1.6, 90, 0, 1],
        ['階段 降り', 1.05, -90, 0.44, -1],
        ['坂 降り', 1.05, 90, 0.44, 1],
      ] as const)
        for (const o of [0, 0.09, 0.18]) {
          const p = go(x - o * dx, yaw, y, dx, v, v < 1 ? 7 : 3.4);
          console.log(lab.line(`${name} ${v} +${o}`));
          pen = Math.max(pen, p.pen.value);
          expect(p.pen.value, `${name} ${v} +${o} ${p.pen.at}`).toBeLessThan(50);
          expect(p.hop.value, `${name} ${v}`).toBeLessThan(5);
          expect(p.high.value, `${name} ${v} ${p.high.at}`).toBeLessThan(75);
        }
    console.log(`いちばん深いめり込み ${pen.toFixed(0)}mm`);
  });
  test('台や柱の手前で、自分の足で止まる', () => {
    for (const v of [0.5, 0.95, 3.2, 4.8]) {
      const p = go(-0.6, 90, 0, 1, v, 5, -0.45);
      console.log(lab.line(`台へ ${v}`));
      expect(p.brake.value).toBeLessThan(12);
      expect(p.pen.value).toBeLessThan(6);
      expect(lab.where[0]).toBeGreaterThan(1.2);
    }
  });
  test('走りながら早めに跳ぶキーを押しても、台へ跳び乗る', () => {
    for (const at of [1, 1.1, 1.2]) {
      lab.place(-1.6, -0.45, 90);
      let on = false;
      lab.run(5, (t) => {
        // 乗ったら放す。押し続けると、向こう側の縁から降りる
        on ||= t > at + 0.3 && lab.cat.debug.action !== 'Jump' && lab.where[1] > 0.3;
        if (t > 0.3) lab.cat.move(on ? 0 : 1, 0, on ? 0 : 3.2);
        if (Math.abs(t - at) < 0.004) lab.cat.jump();
      });
      console.log(lab.line(`走って跳ぶ ${at}`));
      expect(lab.where[1]).toBeCloseTo(0.34, 1);
      expect(lab.peak.pen.value).toBeLessThan(15);
    }
  });
  test('64cm の台から降りても、尾が台を通り抜けず、むちのように振れない', () => {
    lab.place(2.62, -0.62, 0, 0.64);
    lab.run(5, (t) => {
      if (t > 0.3) lab.cat.move(0, 1, 0.5);
    });
    console.log(lab.line('台から降りる'));
    expect(lab.where[1]).toBeCloseTo(0, 1);
    expect(lab.peak.tailPen.value).toBeLessThan(40);
    expect(lab.peak.tail.value).toBeLessThan(6);
    expect(lab.peak.tailTurn.value).toBeLessThan(25);
  });
});

describe('動作の切り替え', () => {
  const list = [
    'Sit',
    'Groom',
    'Idle',
    'LieDown',
    'Loaf',
    'Sleep',
    'Idle',
    'Stretch',
    'Hiss',
    'PawTap',
    'PawSlap',
    'Rear',
    'RearSlap',
    'Knead',
    'ShakeBody',
    'Yawn',
    'ScratchEar',
    'RollOver',
    'Sniff',
    'Meow',
    'ScratchWall',
    'Startle',
  ];
  test('続けて命じても、体の速さが折れず、足を引きずらない', () => {
    const w = new Ground3(),
      { cat } = makeCat(w);
    let k = 0;
    const r = watch(cat, w, 95, (t) => {
      if (t >= k * 5) cat.play(list[k++ % list.length]);
    });
    show('切り替え', r);
    expect(r.jerk * SCALE).toBeLessThan(0.72); // いちばん大きいのは、立ち上がったまま振り下ろす猫パンチ。始める瞬間の体の揺れしだいで 0.45〜0.70
    expect(r.slip).toBeLessThan(1.6);
  });
  test('動作の途中で歩き出す', () => {
    const w = new Ground3(),
      { cat } = makeCat(w);
    let k = 0;
    const r = watch(
      cat,
      w,
      80,
      (t) => {
        const s = t % 4;
        if (s < 0.005) cat.play(list[k++ % list.length]);
        if (Math.abs(s - 2.1) < 0.004) cat.move(0, 1, 0.55);
        if (Math.abs(s - 3.8) < 0.004) cat.move(0, 0, 0);
      },
      false,
    );
    show('割り込み', r);
    expect(r.jerk * SCALE).toBeLessThan(0.7);
  });
});

/** 決まった刻みの番号での姿勢を取り出す */
function poseAt(dts: number[], tick: number) {
  const { cat } = makeCat(),
    inner = cat as unknown as { tick(): void; b: Pose },
    real = inner.tick.bind(cat);
  let n = 0,
    out: number[] = [];
  inner.tick = () => {
    real();
    if (++n === tick) out = [...inner.b.local, ...inner.b.root];
  };
  cat.move(0.3, 1, 0.55);
  cat.play('Meow');
  for (let i = 0; n < tick; i++) cat.update(dts[i % dts.length]);
  return out;
}
test('描画の刻みが違っても、同じ番号の刻みでは完全に同じ姿勢になる', () => {
  const a = poseAt([1 / 60], 1400);
  expect(poseAt([1 / 144], 1400)).toEqual(a);
  expect(poseAt([0.005, 0.031, 0.012, 0.02, 0.1], 1400)).toEqual(a);
});

test('歩きの形：後足は同じ側の前足跡の近くに着き、頭は揺れず、肩甲骨が左右交互に浮く', () => {
  const w = new Ground3(),
    { cat } = makeCat(w),
    S = cat.solver;
  cat.move(0, 1, 0.55);
  cat.debug.step(480);
  const marks: Vector3[][] = [[], []],
    miss: number[] = [],
    was = [true, true, true, true],
    head: number[] = [],
    chest: number[] = [],
    blade: number[][] = [[], []];
  for (let n = 0; n < 600; n++) {
    cat.debug.step(1);
    cat.debug.feet.forEach((f, i) => {
      if (f.planted && !was[i]) {
        const p = new Vector3(f.x, 0, f.z);
        if (i > 1) marks[i - 2].push(p);
        else {
          const d = marks[i].map((m) => m.distanceTo(p));
          if (d.length > 1) miss.push(Math.min(...d));
        }
      }
      was[i] = f.planted;
    });
    head.push(S.P[S.id.head].z * MM);
    chest.push(S.P[S.id.pelvis].z * MM);
    for (const s of [0, 1])
      blade[s].push(
        v
          .copy(S.P[S.id[s ? 'clavicle_r' : 'clavicle_l']])
          .sub(S.P[S.id.chest])
          .applyQuaternion(q.copy(S.Q[S.id.chest]).conjugate()).z * MM,
      );
  }
  const range = (a: number[]) => Math.max(...a) - Math.min(...a),
    mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length,
    m = blade.map(mean),
    corr =
      mean(blade[0].map((x, i) => (x - m[0]) * (blade[1][i] - m[1]))) /
      Math.sqrt(mean(blade[0].map((x) => (x - m[0]) ** 2)) * mean(blade[1].map((x) => (x - m[1]) ** 2)));
  console.log(
    `後足と前足跡の差 ${(mean(miss) * 1000).toFixed(0)}mm  頭の上下 ${range(head).toFixed(1)}mm  腰の上下 ${range(chest).toFixed(1)}mm  肩甲骨の上下 ${range(blade[0]).toFixed(1)}mm 左右の相関 ${corr.toFixed(2)}`,
  );
  expect(mean(miss)).toBeLessThan(0.045);
  expect(range(head)).toBeLessThan(range(chest));
  expect(range(blade[0])).toBeGreaterThan(8);
  expect(corr).toBeLessThan(-0.5);
});
test('子猫の大きさでも足が滑らない', () => {
  const w = new Ground3(),
    { cat, model } = makeCat(w);
  model.scale = 0.55;
  const r = watch(cat, w, 5, (t) => {
    if (t === 0) cat.move(0, 1, 0.4);
  });
  show('子猫', r);
  expect(r.slip).toBeLessThan(1);
});

test('跳躍：重心は重力どおりに落ち、狙った台の上に着く。届かない高さでは同じ床に戻る', () => {
  for (const [h, z, reach] of [
    [0.34, 0.9, true],
    [0.64, 0.95, true],
    [1.6, 0.9, false],
  ] as const) {
    const w = new Ground3([{ x: 0, z, w: 0.5, d: 0.5, h }]),
      { cat, model } = makeCat(w),
      S = cat.solver;
    w.spots = [{ kind: 'perch', x: 0, y: h, z, nx: 0, nz: -1, height: h }];
    cat.debug.step(30);
    expect(cat.jump()).toBe(true);
    const y: number[] = [];
    let was = '';
    for (let n = 0; n < 900; n++) {
      cat.debug.step(1);
      const air = cat.debug.feet.every((f) => !f.planted) && cat.debug.action === 'Jump';
      if (air) y.push(((S.P[S.id.pelvis].z + S.P[S.id.chest].z) / 2) * SCALE);
      if (was === 'Jump' && cat.debug.action !== 'Jump') break;
      was = cat.debug.action;
    }
    const acc = y.slice(8, -8).map((v, i, a) => (i > 1 && i < a.length - 2 ? (a[i + 2] - 2 * v + a[i - 2]) * 3600 : NaN)),
      ok = acc.filter((a) => Number.isFinite(a)),
      mean = ok.reduce((a, b) => a + b, 0) / ok.length,
      root = model.b.root;
    console.log(`高さ ${h}m: 宙 ${(y.length / 120).toFixed(2)}s  加速度 ${mean.toFixed(1)}m/s²  着いた所 y ${root[1].toFixed(3)} z ${root[2].toFixed(3)}`);
    expect(Math.abs(mean + 9.8)).toBeLessThan(1);
    expect(root[1]).toBeCloseTo(reach ? h : 0, 1);
    if (reach) expect(Math.abs(root[2] - z)).toBeLessThan(0.03);
  }
});

describe('キーを押したまま（画面は毎フレーム move を呼ぶ）', () => {
  const hold = (cat: Cat, seconds: number, speed: number, each?: (t: number) => void) => {
    const seen = new Set<string>();
    for (let n = 0; n < seconds * 60; n++) {
      each?.(n / 60);
      cat.move(0, 1, speed);
      cat.debug.step(2);
      seen.add(cat.debug.action);
    }
    return seen;
  };
  test('走りながら跳び、速さを保ったまま滑らずに走り続ける', () => {
    for (const speed of [3.2, 4.7]) {
      const w = new Ground3(),
        { cat } = makeCat(w);
      let sent = false,
        slow = 9;
      const r = watch(cat, w, 4, (t) => {
        cat.move(0, 1, speed);
        if (t > 1.8 && !sent) sent = cat.jump();
        if (cat.debug.action === 'Jump') slow = Math.min(slow, cat.debug.speed);
      });
      show(`走り跳び ${speed}`, r);
      expect(slow).toBeGreaterThan(speed * 0.9);
      expect(r.slip).toBeLessThan(1.5);
      expect(cat.debug.action).not.toBe('Jump');
    }
  });
  test('縁へ押し続けると、跳び降りる', () => {
    const w = new Ground3([{ x: 0, z: 0, w: 0.6, d: 0.9, h: 0.64 }]),
      { cat, model } = makeCat(w);
    cat.place(0, 0.64, 0, 0);
    expect(hold(cat, 5, 0.55)).toContain('Jump');
    expect(model.b.root[1]).toBeCloseTo(0, 1);
  });
  test('跳ぶ途中で押したジャンプは、着いてから効く', () => {
    const { cat } = makeCat();
    let jumps = 0,
      was = '';
    cat.jump();
    for (let n = 0; n < 900; n++) {
      if (was === 'Jump' && jumps === 1) cat.jump();
      cat.debug.step(1);
      if (cat.debug.action === 'Jump' && was !== 'Jump') jumps++;
      was = cat.debug.action;
    }
    expect(jumps).toBeGreaterThan(1);
  });
});

describe('途中でやめて歩き出す', () => {
  const lab = new Lab(new StageWorld([]), { skin: 9 });
  /** act を始めて at 秒後に歩かせ、動き出すまでの秒数を返す。lab.peak は歩かせてからの値 */
  const leave = (act: string, at: number) => {
    lab.place(0, 0, 0);
    lab.run(0.3);
    lab.cat.play(act);
    lab.run(at);
    lab.clear();
    const [x, , z] = lab.where,
      from = lab.t;
    let moved = Infinity;
    lab.run(3.5, () => {
      lab.cat.move(0, 1, 0.48);
      if (moved === Infinity && Math.hypot(lab.where[0] - x, lab.where[2] - z) > 0.01) moved = lab.t - from;
    });
    console.log(lab.line(`${act} ${at}`), `動き出し ${moved.toFixed(2)}s`);
    return moved;
  };
  for (const [act, at, limit] of [
    ['Sit', 3, 1],
    ['LieDown', 4, 1],
    ['Loaf', 8, 1.6],
    ['Curl', 8, 1.8],
    ['Curl', 4.2, 2.1],
    ['Sleep_Side', 9, 1.6],
    ['BellyUp', 0.32, 1],
    ['BellyUp', 0.59, 2.1],
    ['BellyRub', 1.51, 1.8],
    ['BellyRub', 2.8, 1.8],
    ['BellyUp', 7.3, 1.8],
    ['RollOver', 3, 2.4],
    ['RollOver', 5.5, 2.4],
    ['RollOver', 6.8, 2.4],
    ['Groom_Leg', 3, 1],
    ['ScratchEar', 3, 1],
  ] as const)
    test(`${act} の ${at} 秒目`, () => {
      expect(leave(act, at)).toBeLessThan(limit);
      expect(lab.peak.joint.value).toBeLessThan(30);
      expect(lab.peak.pen.value).toBeLessThan(12);
      expect(lab.peak.tail.value).toBeLessThan(4);
    });
});

test('走りの足は、引き戻しながら着く（床に対してほぼ止まってから体重が乗る）', () => {
  const { cat } = makeCat(new Ground3()),
    was = [true, true, true, true],
    z = [0, 0, 0, 0],
    last: number[] = [0, 0, 0, 0],
    seen: number[] = [];
  for (let n = 0; n < 720; n++) {
    cat.move(0, 1, 3.2);
    cat.debug.step(1);
    cat.debug.feet.forEach((f, i) => {
      if (n > 300 && f.planted && !was[i]) seen.push(last[i]);
      last[i] = (f.z - z[i]) * 120;
      z[i] = f.z;
      was[i] = f.planted;
    });
  }
  const mean = seen.reduce((a, b) => a + b, 0) / seen.length;
  console.log(`着く直前の前進 平均 ${mean.toFixed(2)}m/s 最大 ${Math.max(...seen).toFixed(2)}m/s（体は 3.2m/s）`);
  expect(mean).toBeLessThan(1.1);
});
