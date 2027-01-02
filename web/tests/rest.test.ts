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

test('立ち姿と座り姿から、伏せで止まらず片肩を下ろしてそのまま寝入る', () => {
  for (const seated of [false, true]) {
    for (const clip of ['Curl', 'Sleep_Side']) {
      const { cat } = makeCat();
      const { id, P, Q } = cat.solver;
      if (seated) {
        cat.sit();
        cat.debug.step(228);
      }
      cat.play(clip);
      cat.debug.step(30);
      const entry = clip + (seated ? '_From_Sit' : '_Down');
      let last = P[id.head].z;
      // 0.25〜0.9秒。胸が落ちきる前に横へ傾き、頬が床に近づくまで頭は下がり続ける。
      for (let i = 1; i <= 13; i++) {
        cat.debug.step(6);
        expect(cat.debug.clip).toBe(entry);
        expect(last - P[id.head].z).toBeGreaterThan(0.002);
        last = P[id.head].z;
        if (i === 5) expect(new Vector3(1, 0, 0).applyQuaternion(Q[id.chest]).z).toBeGreaterThan(0.45);
      }
      cat.debug.step(72);
      expect(cat.debug.clip).toBe(clip);
      expect(P[id.head].z).toBeLessThan(0.085);
    }
  }
});

test('眠っている間は頬をつけたまま胸と腰が寝息に合わせて動く', () => {
  for (const clip of ['Curl', 'Sleep_Side']) {
    const { cat, model } = makeCat();
    const { id, P, Q } = cat.solver;
    cat.play(clip);
    cat.debug.step(300);
    expect(cat.debug.clip).toBe(clip);
    const head = P[id.head].clone();
    const breaths = [];
    for (let i = 0; i < 40; i++) {
      cat.debug.step(12);
      breaths.push({ air: model.b.morphs.breathe, chest: P[id.chest].z, hip: P[id.pelvis].z });
      expect(P[id.head].z).toBeLessThan(0.085);
      expect(P[id.head].distanceTo(head)).toBeLessThan(0.003);
      expect(new Vector3(1, 0, 0).applyQuaternion(Q[id.head]).z).toBeGreaterThan(0.9);
      expect(Q[id.head].angleTo(Q[id.lid_up_l])).toBeGreaterThan(0.85);
    }
    breaths.sort((a, b) => a.air - b.air);
    const low = breaths[0], high = breaths[breaths.length - 1];
    expect(high.air - low.air).toBeGreaterThan(0.7);
    expect(high.chest - low.chest).toBeGreaterThan(0.003);
    expect(high.hip - low.hip).toBeGreaterThan(0.001);
  }
});

test('丸まったまま白い手を引き、遅れて尾先が動き、元の寝姿に戻る', () => {
  const { cat } = makeCat();
  const { id, P } = cat.solver;
  cat.play('Curl');
  cat.debug.step(300);
  const paw = P[id.hand_l].clone(), tail = P[id.tail_08].z;
  let pull = -1, flick = -1;
  for (let i = 0; i < 160; i++) {
    cat.debug.step(12);
    if (pull < 0 && P[id.hand_l].distanceTo(paw) > 0.008) pull = i;
    if (flick < 0 && P[id.tail_08].z > tail + 0.007) flick = i;
  }
  expect(pull).toBeGreaterThan(0);
  expect(flick).toBeGreaterThan(pull);
  expect(P[id.hand_l].distanceTo(paw)).toBeLessThan(0.002);
  expect(P[id.tail_08].z).toBeCloseTo(tail, 3);
});
