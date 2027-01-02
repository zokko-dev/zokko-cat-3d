import { expect, test } from 'vitest';
import type { Emotion, World } from '../src/cat/types.ts';
import { ACTS, STANCES } from '../src/cat/CatBehavior.ts';
import { type Box, Ground3, makeCat, motion } from './rig.ts';

const boxes: Box[] = [
  { x: 1.4, z: 0.5, w: 0.5, d: 0.5, h: 0.34 },
  { x: 2.1, z: 0.4, w: 0.5, d: 0.5, h: 0.64 },
  { x: -1.4, z: 1, w: 0.46, d: 0.36, h: 0.27 },
  { x: 0, z: -2, w: 1, d: 0.3, h: 0.11 },
  { x: 0, z: -2.3, w: 1, d: 0.3, h: 0.22 },
  { x: 0, z: -3.2, w: 1, d: 1.5, h: 0.11, slope: 0.22 / 1.5 },
];
function yard() {
  const w = new Ground3(boxes);
  w.spots = [
    ...boxes.slice(0, 3).map((b) => ({ kind: 'perch' as const, x: b.x, y: b.h, z: b.z, nx: 0, nz: 1, height: b.h })),
    { kind: 'scratch', x: -2, y: 0.3, z: 0.1, nx: 1, nz: 0, height: 0.7 },
    { kind: 'climb', x: -2, y: 0.4, z: 0.1, nx: 1, nz: 0, height: 0.7 },
  ];
  return w;
}
/** 種を決めた乱数で、入力・命令・音・感情をでたらめに入れ続ける */
function storm(minutes: number) {
  const w = yard(),
    { cat, model } = makeCat(w);
  let s = 7;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647,
    names = [...ACTS.map((a) => a.name), ...Object.keys(STANCES), 'Walk', 'Trot', 'Run', 'Sprint', 'Stalk', 'TurnLeft', 'TurnRight', 'Jump', 'RunJump', 'Sleep', 'Purr'],
    mood: Emotion[] = ['calm', 'happy', 'curious', 'alert', 'irritated', 'hunting', 'startled', 'sleepy'];
  const seen = new Set<string>();
  let bad = '',
    worst = 0,
    heap0 = 0;
  for (let n = 0; n < minutes * 3600; n++) {
    if (r() < 0.012) {
      const k = r();
      if (k < 0.45) {
        const a = r() * 6.3;
        cat.move(Math.sin(a), Math.cos(a), [0.22, 0.55, 0.95, 3.2, 4.7][Math.floor(r() * 5)]);
      } else if (k < 0.6) cat.move(0, 0, 0);
      else if (k < 0.85) cat.play(names[Math.floor(r() * names.length)]);
      else if (k < 0.9) cat.jump();
      else if (k < 0.95) cat.setEmotion(mood[Math.floor(r() * 8)]);
      else cat.hear(r() * 4 - 2, 0.3, r() * 4 - 2, r());
    }
    cat.update(1 / 60);
    seen.add(cat.debug.action);
    const p = model.b;
    let far = 0,
      who = 0;
    for (const [i, x] of p.local.entries()) {
      const y = Number.isFinite(x) ? Math.abs(x) : 1e9;
      if (y > far) {
        far = y;
        who = i;
      }
    }
    if (far > 1.01) {
      bad = `${(n / 60).toFixed(2)}s ${cat.debug.action} ${motion.rig.names[Math.floor(who / 7)]} ${far}`;
      break;
    }
    worst = Math.max(worst, Math.abs(p.root[1]));
    if (n === 3600) {
      globalThis.gc?.();
      heap0 = process.memoryUsage().heapUsed;
    }
  }
  globalThis.gc?.();
  return { bad, seen, worst, grow: (process.memoryUsage().heapUsed - heap0) / 1e6 };
}
test('10 分間でたらめに動かしても、値が壊れず、覚え書きが増えない', () => {
  const t0 = performance.now(),
    r = storm(10),
    ms = (performance.now() - t0) / (10 * 60 * 120);
  console.log(`1 刻み ${(ms * 1000).toFixed(0)}µs  記憶の増え ${r.grow.toFixed(1)}MB  出た動作 ${[...r.seen].join(' ')}`);
  expect(r.bad).toBe('');
  expect(r.worst).toBeLessThan(1.6);
  expect(r.grow).toBeLessThan(8);
});
test('放っておくと、いろいろな仕草をし、間隔がそろわない', () => {
  const { cat } = makeCat(yard());
  const log: [number, string][] = [];
  let last = '';
  for (let n = 0; n < 15 * 3600; n++) {
    cat.update(1 / 60);
    const a = cat.debug.action;
    if (a !== last) {
      log.push([n / 60, a]);
      last = a;
    }
  }
  const kinds = new Set(log.map((l) => l[1])),
    gaps = log.slice(1).map((l, i) => l[0] - log[i][0]),
    mean = gaps.reduce((a, b) => a + b, 0) / gaps.length,
    sd = Math.sqrt(gaps.reduce((a, b) => a + (b - mean) ** 2, 0) / gaps.length);
  console.log(
    log
      .slice(0, 60)
      .map(([t, a]) => `${t.toFixed(0)}:${a}`)
      .join(' '),
    `\n種類 ${kinds.size}  間隔の平均 ${mean.toFixed(1)} 秒 ばらつき ${sd.toFixed(1)}`,
  );
  expect(kinds.size).toBeGreaterThan(9);
  expect(sd / mean).toBeGreaterThan(0.6);
});
test('動作一覧の名前をすべて受け取る', () => {
  for (const n of 'Idle Walk Trot Run Sprint Stalk TurnLeft TurnRight Jump RunJump Land Sit Loaf LieDown Sleep Stretch Yawn Groom WashFace ScratchEar ScratchWall Knead Meow Purr Hiss Sniff LookAround RollOver Pounce PawTap PawSlap Rear RearSlap RearJab RearCombo RearFlurry ShakeBody Climb Eat Drink Toilet Dig Cover Rub TailQuiver HeadShake PawShake Sneeze Hairball Flehmen Chatter'.split(
    ' ',
  )) {
    const { cat } = makeCat(yard());
    expect(cat.play(n), n).toBe(true);
  }
  for (const c of motion.clips.keys()) expect(c.length).toBeGreaterThan(0);
});
test('匂いを嗅いでいる途中で鳴くよう頼むと、すぐ顔を上げて鳴く', () => {
  const { cat } = makeCat(yard()),
    run = (sec: number) => { for (let i = 0; i < sec * 60; i++) cat.update(1 / 60); };
  cat.play('Sniff');
  run(1);
  expect(cat.debug.action).toBe('Sniff');
  cat.play('Meow');
  run(0.4);
  expect(cat.debug.action).toBe('Meow');
  run(2);
  expect(cat.debug.action).not.toBe('Sniff');
});
test('仕草の間は、短いものから長いものまで散らばり、姿勢を替えてすぐ戻らない', () => {
  const { cat } = makeCat(yard()),
    REST = new Set(['Idle', 'sit', 'lie', 'loaf', 'curl', 'side']),
    gaps: number[] = [],
    poses: [number, string][] = [];
  let last = 'Idle',
    since = 0;
  for (let n = 0; n < 40 * 3600; n++) {
    cat.update(1 / 60);
    const a = cat.debug.action;
    if (a === last) continue;
    if (REST.has(last) && !REST.has(a)) gaps.push((n - since) / 60);
    if (REST.has(a) && poses.at(-1)?.[1] !== a) poses.push([n / 60, a]);
    last = a;
    since = n;
  }
  gaps.sort((a, b) => a - b);
  const at = (q: number) => gaps[Math.floor(gaps.length * q)],
    back = poses.filter((p, i) => i > 1 && p[1] === poses[i - 2][1] && p[0] - poses[i - 1][0] < 12).length;
  console.log(`間 ${gaps.length} 回  10% ${at(0.1).toFixed(1)}  中央 ${at(0.5).toFixed(1)}  90% ${at(0.9).toFixed(1)} 秒  すぐ戻った姿勢 ${back}`);
  expect(at(0.9) / at(0.1)).toBeGreaterThan(8);
  expect(gaps.filter((g) => Math.abs(g - 1.2) < 0.1).length / gaps.length).toBeLessThan(0.15);
  expect(back).toBe(0);
});
test('place() のあとは、長く生きた猫も、新しい猫と同じように過ごす', () => {
  const fresh = makeCat(yard()),
    old = makeCat(yard()),
    viewer = { x: 0, y: 0.4, z: 2 };
  for (const c of [fresh, old]) (c.cat as unknown as { world: World }).world = Object.assign(yard(), { viewer });
  for (let n = 0; n < 5 * 3600; n++) old.cat.update(1 / 60);
  for (const c of [fresh, old]) c.cat.place(0, 0, 0, 0);
  let far = 0;
  for (let n = 0; n < 3600; n++) {
    fresh.cat.update(1 / 60);
    old.cat.update(1 / 60);
    for (const [i, x] of fresh.model.b.local.entries()) far = Math.max(far, Math.abs(x - old.model.b.local[i]));
  }
  expect(far).toBeLessThan(1e-3);
});

test('黒目の大きさは、明るい所での瞳孔の下限になり、暗い所ではさらに開く', () => {
  const settle = (light: number, look: { pupilBase: number; pupil: number | null }) => {
    const w = new Ground3();
    w.light = light;
    const { cat, model } = makeCat(w);
    Object.assign(model.look, look);
    for (let i = 0; i < 360; i++) cat.update(1 / 60);
    return cat.debug.pupil;
  };
  const sun = 50000, dark = 2;
  expect(settle(sun, { pupilBase: 0, pupil: null })).toBeLessThan(0.1);
  const base = settle(sun, { pupilBase: 0.45, pupil: null });
  expect(base).toBeGreaterThanOrEqual(0.45);
  expect(base).toBeLessThan(0.52);
  expect(settle(dark, { pupilBase: 0.45, pupil: null })).toBeGreaterThan(0.95);
  expect(settle(dark, { pupilBase: 0.45, pupil: 0.6 })).toBe(0.6);
});

test('興味を示して首をかしげても、注視をやめると傾きが戻る', () => {
  const { cat } = makeCat(), { P, id } = cat.solver;
  const tilt = () => {
    for (let i = 0; i < 60; i++) cat.update(1 / 60);
    return P[id.eye_l].clone().sub(P[id.eye_r]).normalize().z;
  };
  for (const side of [-1, 1]) {
    cat.place(0, 0, 0, 0);
    cat.setEmotion('curious');
    cat.lookAt({ x: side * 0.2, y: 0.27, z: 0.81 });
    expect(side * tilt()).toBeGreaterThan(0.1);
    cat.lookAt(null);
    expect(Math.abs(tilt())).toBeLessThan(0.05);
  }
});

test('鳴くときは軽く開口し、鼻を舐めるときは舌を上に返す。どちらも最後は口を閉じる', () => {
  const { cat } = makeCat(), { Q, id } = cat.solver;
  const jaw = () => Q[id.head].angleTo(Q[id.jaw]) * 180 / Math.PI;
  for (const name of ['Meow', 'LickNose'] as const) {
    cat.place(0, 0, 0, 0);
    expect(cat.play(name)).toBe(true);
    let peak = 0, curl = 0;
    for (let i = 0; i < 120; i++) {
      cat.update(1 / 60);
      peak = Math.max(peak, jaw());
      curl = Math.max(curl, Q[id.jaw].angleTo(Q[id.tongue_03]));
    }
    expect(peak).toBeGreaterThan(9);
    expect(peak).toBeLessThan(12);
    expect(jaw()).toBeLessThan(0.5);
    if (name === 'LickNose') expect(curl).toBeGreaterThan(Math.PI / 2);
    else expect(curl).toBeLessThan(Math.PI / 4);
  }
});
