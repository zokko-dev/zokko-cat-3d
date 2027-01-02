import { Vector3 } from 'three';
import { expect, test } from 'vitest';
import { TICK } from '../src/cat/Cat.ts';
import { SCALE } from '../src/cat/CatSkeleton.ts';
import { BLOCK_STEPS, PushBox } from '../src/viewer/Solids.ts';
import { Lab, StageWorld } from './lab.ts';

const platform = (y1: number) => new StageWorld([{ x: 0, z: 0, hx: 0.45, hz: 0.24, y1, yaw: 0, surface: 'wood' }]);

test('逆さから頭、胸、腰の順で返し、前足を伸ばしてから後足を着く', () => {
  const lab = new Lab(new StageWorld([]), { skin: 3 }), { cat, peak } = lab;
  const { P, Q, id } = cat.solver, axis = new Vector3();
  const up = (name: string) => axis.set(0, 0, 1).applyQuaternion(Q[id[name]]).z;
  const parts = ['head', 'chest', 'pelvis'];
  expect(cat.play('Righting')).toBe(true);
  expect(parts.every(n => up(n) < -0.9)).toBe(true);
  expect(cat.debug.feet.every(f => !f.planted)).toBe(true);
  const turned = new Map<string, number>(), heights: number[] = [];
  let twist = 0, folded = Infinity, reach = 0, front = Infinity, hind = Infinity, contact = 0, low = Infinity;
  lab.run(2.6, t => {
    const chest = P[id.chest], hip = P[id.pelvis], feet = cat.debug.feet;
    for (const n of parts) if (!turned.has(n) && up(n) > 0) turned.set(n, t);
    if (t > 0.2 && t < 0.62) {
      heights.push((chest.z + hip.z) * SCALE / 2);
      twist = Math.max(twist, up('chest') - up('pelvis'));
      const length = chest.distanceTo(P[id.hand_l]);
      if (up('chest') < 0) folded = Math.min(folded, length);
      if (up('pelvis') > 0.9) reach = Math.max(reach, length);
    }
    if (feet[2].planted || feet[3].planted) {
      if (t < front) contact = chest.z;
      front = Math.min(front, t);
      low = Math.min(low, chest.z);
    }
    if (feet[0].planted || feet[1].planted) hind = Math.min(hind, t);
  });
  expect([...turned.keys()]).toEqual(parts);
  expect(twist).toBeGreaterThan(0.9);
  expect(reach - folded).toBeGreaterThan(0.06);
  // 身をひねても重心は自由落下する。
  const k = Math.floor((heights.length - 1) / 2);
  expect((heights[2 * k] - 2 * heights[k] + heights[0]) / (k * TICK) ** 2).toBeCloseTo(-9.8, 1);
  expect(hind - front).toBeGreaterThan(0.03);
  expect(hind - front).toBeLessThan(0.13);
  expect((contact - low) * SCALE).toBeGreaterThan(0.015);
  expect(peak.pen.value).toBeLessThan(5);
  expect(peak.slip.value).toBeLessThan(0.6);
  expect(cat.debug.feet.every(f => f.planted)).toBe(true);
  expect(cat.debug.action).toBe('Idle');
});

test('子猫も台の上の元の場所に戻り、落下中の連打や足場のない縁では始めない', () => {
  const lab = new Lab(platform(1)), { cat } = lab;
  lab.model.scale = 0.65;
  lab.place(0.12, -0.03, 42, 1);
  expect(cat.righting()).toBe(true);
  expect(lab.where[1]).toBeCloseTo(1 + 1.5 * lab.model.scale, 3);
  lab.run(0.4);
  expect(cat.righting()).toBe(false);
  lab.run(2);
  const [x, y, z] = lab.where;
  expect(x).toBeCloseTo(0.12, 2);
  expect(y).toBeCloseTo(1, 2);
  expect(z).toBeCloseTo(-0.03, 2);
  lab.place(0, 0.22, 0, 1);
  expect(cat.righting()).toBe(false);
});

test('低い段からはまっすぐ降り、高い段ほど胸と腰を大きくひねる', () => {
  const twists = [0.64, 1, 1.75].map(height => {
    const lab = new Lab(platform(height)), { cat, peak } = lab;
    const { Q, id } = cat.solver, axis = new Vector3();
    const tilt = (name: string) => axis.set(0, 0, 1).applyQuaternion(Q[id[name]]).x;
    lab.place(0, 0, 0, height);
    cat.debug.step(36);
    cat.charge(true);
    cat.debug.step(12);
    cat.charge(false);
    let twist = 0;
    lab.run(2.5, () => {
      if (cat.debug.action === 'Jump' && cat.debug.feet.every(f => !f.planted))
        twist = Math.max(twist, Math.abs(tilt('chest') - tilt('pelvis')));
    });
    expect(peak.pen.value).toBeLessThan(6);
    expect(peak.tailPen.value).toBeLessThan(5);
    expect(lab.where[1]).toBeCloseTo(0, 2);
    return twist;
  });
  expect(twists[0]).toBeLessThan(0.05);
  expect(twists[1]).toBeGreaterThan(0.35);
  expect(twists[2]).toBeGreaterThan(twists[1] + 0.25);
});

test.each([1, 0.65])('階段を登り、最上段で横から押されて落ちたときだけ立ち直る（倍率 %s）', size => {
  const lab = new Lab(), { cat, peak } = lab, b = new PushBox(), bottom = BLOCK_STEPS[0];
  lab.model.scale = size;
  lab.place(bottom.x, bottom.z + bottom.hz + 0.55, 180);
  cat.debug.step(45);
  for (const step of [...BLOCK_STEPS, b.shelf]) {
    cat.charge(true);
    cat.debug.step(11);
    cat.charge(false);
    cat.debug.step(240);
    expect(lab.where[1]).toBeCloseTo(step.y1, 3);
    expect(cat.debug.feet.every(f => f.planted)).toBe(true);
  }

  const [x, y, z] = lab.where;
  expect(b.advance(0.5, x, y, z, size, true)).toBe(false);
  expect(b.x).toBe(b.start);
  expect(b.advance(0.35, x, y, z, size, true)).toBe(true);
  expect(b.advance(TICK, x, y, z, size, true)).toBe(false);
  expect(cat.push(b.speed, 0)).toBe(true);
  expect(cat.push(b.speed, 0)).toBe(false);
  lab.run(0.08);
  expect(lab.where[0]).toBeGreaterThan(x + 0.04);
  expect(lab.where[1]).toBeCloseTo(y, 2);
  const { P, Q, id, tail } = cat.solver, axis = new Vector3();
  const up = (name: string) => axis.set(0, 0, 1).applyQuaternion(Q[id[name]]).z;
  expect(up('pelvis')).toBeGreaterThan(0.9);
  let turned = false, phase = 0, planted = 0;
  lab.run(2.3, () => {
    if (up('pelvis') < -0.2 && up('head') > 0.6) turned = true;
    // 着地後、通常の待機動作で足を踏み替える前の接地時間を測る。
    if (cat.debug.action === 'Righting' && lab.where[1] < 0.01 && cat.debug.feet.every(f => f.planted)) planted += TICK;
    // 尾は上、下と振って、接地前に立ち上がり、接地後に下がる。
    const tip = (P[tail[7]].z - P[tail[0]].z) * SCALE;
    if (phase === 0 && tip > 0.07) phase++;
    if (phase === 1 && tip < -0.13) phase++;
    if (phase === 2 && tip > 0.1 && lab.where[1] > 0.05) phase++;
    if (phase === 3 && tip < -0.05 && lab.where[1] < 0.01) phase++;
  });
  expect(turned).toBe(true);
  expect(phase).toBe(4);
  expect(lab.where[1]).toBeCloseTo(0, 2);
  expect(planted).toBeGreaterThan(0.5);
  expect(peak.pen.value).toBeLessThan(7);
  expect(peak.tailPen.value).toBeLessThan(5);
  expect(peak.tailTurn.value).toBeLessThan(25);
});

test('箱を跳び越した場合や、押されても縁から落ちない場合は発動しない', () => {
  const b = new PushBox(), { x, y1, z } = b.shelf;
  expect(b.advance(1, x, y1, z, 1, false)).toBe(false);
  expect(b.advance(0.55, x, y1, z, 1, true)).toBe(false);
  expect(b.advance(0.6, x, y1 + 0.4, z, 1, false)).toBe(false);
  expect(b.advance(1, x, y1, z, 1, true)).toBe(false);
  const lab = new Lab(), { cat } = lab;
  expect(cat.push(b.speed, 0)).toBe(false);
  lab.place(x + 0.23, z, 0, y1);
  expect(cat.push(0.1, 0)).toBe(false);
  expect(cat.push(-b.speed, 0)).toBe(false);
  expect(cat.push(0, b.speed)).toBe(false);
});
