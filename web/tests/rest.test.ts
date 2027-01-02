import { Vector3 } from 'three';
import { expect, test } from 'vitest';
import { makeCat } from './rig.ts';

test('片肩から倒れ、横向きで止まらずそのまま仰向けに転がる', () => {
  const { cat } = makeCat();
  const { id, P, Q } = cat.solver;
  cat.bellyUp();
  cat.debug.step(48);
  expect(P[id.pelvis].z - P[id.chest].z).toBeGreaterThan(0.04);
  const facing = () => new Vector3(0, 0, -1).applyQuaternion(Q[id.chest]).z;
  let last = facing();
  for (let i = 0; i < 8; i++) {
    cat.debug.step(6);
    expect(cat.debug.clip).toBe('Belly_Flop');
    expect(facing() - last).toBeGreaterThan(0.04);
    last = facing();
  }
  expect(last).toBeGreaterThan(0.8);
  cat.debug.step(60);
  expect(cat.debug.clip).toBe('Belly_Up');
  expect(facing()).toBeGreaterThan(0.9);
  expect(P[id.belly].z).toBeGreaterThan(P[id.spine_01].z);
  cat.sleep();
  cat.debug.step(30);
  expect(cat.debug.clip).toBe('Belly_Out');
  cat.debug.step(72);
  expect(cat.debug.clip).toBe('Sleep_Side');
});

test('胸を撫でると目を細めてお腹が沈む。続けて撫でても白い手を伸ばす動きは途切れない', () => {
  const { cat } = makeCat(), { cat: other } = makeCat();
  const { P, Q, id } = cat.solver;
  for (const c of [cat, other]) {
    c.bellyUp();
    c.debug.step(536);
  }
  for (let i = 0; i < 4; i++) {
    cat.rubChest();
    cat.debug.step(30);
    other.debug.step(30);
    expect(P[id.belly].z).toBeLessThan(other.solver.P[id.belly].z - 0.005);
    expect(Q[id.head].angleTo(Q[id.lid_up_l])).toBeGreaterThan(0.75);
  }
  const y = P[id.hand_l].y;
  cat.debug.step(210);
  other.debug.step(210);
  expect(P[id.hand_l].y).toBeLessThan(y - 0.09);
  expect(P[id.belly].z).toBeCloseTo(other.solver.P[id.belly].z, 2);
});

test('お腹に触れると目だけ先に動き、白い手で払ってから寝返りを打ち伏せる', () => {
  const { cat } = makeCat();
  const { P, Q, id } = cat.solver;
  cat.bellyUp();
  cat.debug.step(536);
  const head = P[id.head].clone(), paw = P[id.hand_l].clone();
  cat.bellyRub();
  cat.debug.step(12);
  expect(cat.debug.clip).toBe('Belly_Swat');
  expect(Q[id.head].angleTo(Q[id.eye_l])).toBeGreaterThan(0.25);
  expect(P[id.head].distanceTo(head)).toBeLessThan(0.015);
  cat.debug.step(12);
  expect(Q[id.head].angleTo(Q[id.jaw])).toBeGreaterThan(0.2);
  expect(P[id.hand_l].z - P[id.hand_r].z).toBeGreaterThan(0.1);
  cat.bellyRub();
  cat.debug.step(24);
  expect(P[id.hand_l].distanceTo(paw)).toBeGreaterThan(0.25);
  // 仕草の速さは毎回違うので、二度目の寝返りが来る時間帯を通して見る。
  cat.debug.step(120);
  const roll = [];
  for (let i = 0; i < 20; i++) {
    cat.debug.step(6);
    roll.push(new Vector3(0, 0, -1).applyQuaternion(Q[id.chest]).z);
  }
  expect(Math.max(...roll)).toBeGreaterThan(0.95);
  cat.debug.step(192);
  expect(cat.debug.clip).toBe('Lie');
});

test('眠る姿勢は約2秒で決まり、頭を低く保ったまま寝息が続く', () => {
  for (const clip of ['Curl', 'Sleep_Side']) {
    const { cat, model } = makeCat();
    const { id, P, Q } = cat.solver;
    cat.play(clip);
    cat.debug.step(300);
    expect(cat.debug.clip).toBe(clip);
    const breath = [];
    for (let i = 0; i < 40; i++) {
      cat.debug.step(12);
      breath.push(model.b.morphs.breathe);
      expect(P[id.head].z).toBeLessThan(0.15);
      expect(Q[id.head].angleTo(Q[id.lid_up_l])).toBeGreaterThan(0.85);
    }
    expect(Math.max(...breath) - Math.min(...breath)).toBeGreaterThan(0.7);
  }
});
