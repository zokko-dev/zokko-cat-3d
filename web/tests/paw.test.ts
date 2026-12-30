/** 前足の動作：片手の大きな猫パンチと、後ろ足で立ち上がっての連打 */
import { Vector3 } from 'three';
import { expect, test } from 'vitest';
import type { Cat } from '../src/cat/Cat.ts';
import { makeCat } from './rig.ts';

const STEP = 1 / 120;
type Side = 'l' | 'r';
const at = (cat: Cat, bone: string) => cat.solver.P[cat.solver.id[bone]];
const angle = (a: Vector3, b: Vector3, c: Vector3) => (new Vector3().subVectors(a, b).angleTo(new Vector3().subVectors(c, b)) * 180) / Math.PI;
/** seconds 秒進める。each は 1 刻みごと。戻り値は、出た動作、高く上げた前足が下りた回数、いちばん急な速さの変化 */
function run(cat: Cat, seconds: number, each: (t: number) => void = () => {}) {
  const seen: string[] = [], hist = ['head', 'chest', 'pelvis'].map((b) => [0, 1, 2].map(() => at(cat, b).clone())), up = { l: false, r: false };
  let drops = 0, jolt = 0;
  for (let t = 0; t < seconds; t += STEP) {
    each(t);
    cat.update(STEP);
    if (seen.at(-1) !== cat.debug.action) seen.push(cat.debug.action);
    for (const s of ['l', 'r'] as Side[]) {
      const high = at(cat, `hand_${s}`).z - at(cat, `upperarm_${s}`).z;
      if (high > 0.12) up[s] = true;
      else if (up[s] && high < 0.05) [up[s], drops] = [false, drops + 1];
    }
    ['head', 'chest', 'pelvis'].forEach((b, i) => {
      const h = hist[i], v = h.shift()!;
      h.push(v.copy(at(cat, b)));
      if (t > 3 * STEP) jolt = Math.max(jolt, new Vector3().copy(h[2]).addScaledVector(h[1], -2).add(h[0]).length() / STEP ** 2);
    });
  }
  return { seen, drops, jolt };
}
/** 高く上げているほうの前足 */
const raised = (cat: Cat): Side => (at(cat, 'hand_l').z > at(cat, 'hand_r').z ? 'l' : 'r');
/** 肩（まっすぐが 180）・肘・手首の角度。上腕が肩甲骨の線を越えて反ると、肩は 180 を超える */
function joints(cat: Cat, s: Side) {
  const S = cat.solver, [cl, sh, el, wr, fi] = ['clavicle', 'upperarm', 'forearm', 'hand', 'finger_02'].map((b) => at(cat, `${b}_${s}`)), flat = (v: Vector3) => v.applyQuaternion(S.Q[S.id.chest].clone().invert()), tilt = (v: Vector3) => (Math.atan2(v.z, -v.y) * 180) / Math.PI,
    turn = tilt(flat(new Vector3().subVectors(sh, cl))) - tilt(flat(new Vector3().subVectors(el, sh)));
  return { shoulder: 180 - ((((turn + 90) % 360) + 360) % 360) + 90, elbow: angle(sh, el, wr), wrist: angle(el, wr, fi) };
}

test('slap() は、呼ぶと 2 発。溜めている間は振りかぶって待ち、叩いている間に呼び足すと同じ手で続く', () => {
  const press = (keys: Record<number, boolean>, seconds = 4) => {
    const { cat } = makeCat(), queue = Object.entries(keys).map(([t, on]) => [+t, on] as const);
    run(cat, 0.5);
    return run(cat, seconds, (t) => { while (queue.length && queue[0][0] <= t) cat.slap(queue.shift()![1]); });
  };
  const once = press({ 0: true, 0.02: false }), held = press({ 0: true, 1.5: false }), more = press({ 0: true, 0.02: false, 0.55: true, 0.57: false, 0.8: true, 0.82: false });
  expect(once.seen).toContain('PawSlap');
  // 叩いた回数に、最後に手を下ろす 1 回を足した数
  expect([once.drops, held.drops, more.drops]).toEqual([3, 3, 5]);
  for (const r of [once, held, more]) {
    expect(r.jolt).toBeLessThan(330);
    expect(r.seen.at(-1)).toBe('Idle');
  }
});
test('振りかぶっている間、支える前足は床に付き、目は開いている', () => {
  const { cat } = makeCat();
  run(cat, 0.5);
  cat.slap(true);
  run(cat, 0.6);
  const s = raised(cat), other = s === 'l' ? 'r' : 'l';
  let low = 0;
  run(cat, 1.5, () => { low = Math.max(low, at(cat, `finger_02_${other}`).z); });
  expect(at(cat, `hand_${s}`).z).toBeGreaterThan(at(cat, 'head').z + 0.1);
  expect(low).toBeLessThan(0.03);
});
test('肩関節は曲げたまま、肘と手首を伸ばして叩く', () => {
  for (const reared of [false, true]) {
    const { cat } = makeCat();
    run(cat, 0.3);
    if (reared) cat.rear();
    run(cat, reared ? 1.2 : 0.2);
    cat.slap(true);
    run(cat, 0.8);
    const s = raised(cat), wound = joints(cat, s);
    cat.slap(false);
    const hit = { shoulder: 0, elbow: 0, wrist: 0 };
    run(cat, 0.14, () => {
      const j = joints(cat, s);
      if (j.elbow > hit.elbow) Object.assign(hit, j);
    });
    expect(wound.shoulder, '振りかぶりの肩').toBeLessThan(160);
    expect(hit.shoulder, '当たりの肩').toBeLessThan(150);
    expect(hit.elbow, '当たりの肘').toBeGreaterThan(150);
    expect(hit.wrist, '当たりの手首').toBeGreaterThan(160);
  }
});
test('立ち上がって swat() を続けると、1 発・3 発・7 発と手数が増える。動けば四つ足に下りて歩く', () => {
  const { cat } = makeCat();
  run(cat, 0.3);
  cat.rear();
  expect(run(cat, 1.5).seen.at(-1)).toBe('rear');
  const r = run(cat, 3, (t) => { if (Math.floor(t / 0.2) !== Math.floor((t - STEP) / 0.2) && t < 1.6) cat.swat(); });
  expect(r.seen.filter((a) => /^Rear/.test(a)).slice(0, 3)).toEqual(['RearJab', 'RearCombo', 'RearFlurry']);
  expect(r.jolt).toBeLessThan(330);
  cat.move(0, 1, 0.5);
  run(cat, 2.2);
  expect(cat.debug.speed).toBeGreaterThan(0.35);
  expect(cat.debug.gait).toBe('walk');
});
test('立ち上がったまま放っておくと、自分で下りる', () => {
  const { cat } = makeCat();
  cat.rear();
  expect(run(cat, 40).seen.join(' ')).toMatch(/rear .*(Idle|stand)/);
});
