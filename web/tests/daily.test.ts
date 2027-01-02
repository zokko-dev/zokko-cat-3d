/** 暮らしの用事：器へ行って食べる・飲む、トイレ、柱へのこすりつけ。舞台と同じ置き物の中で動かす */
import { Vector3 } from 'three';
import { expect, test } from 'vitest';
import type { Cat } from '../src/cat/Cat.ts';
import { SCALE } from '../src/cat/CatSkeleton.ts';
import { DISHES, FILL, POST, TRAY } from '../src/viewer/Solids.ts';
import { Lab } from './lab.ts';
import { motion } from './rig.ts';

const STARTS: [number, number, number][] = [[0, 0, 0], [0.7, 0.4, 180], [1.5, -1.3, -60], [0.75, -1.45, 0], [-0.3, -1.4, 90], [-0.9, 0.9, 200]];
/** 骨の先の、世界での場所 */
function tip(cat: Cat, name: string) {
  const S = cat.solver, b = S.id[name], p = new Vector3().subVectors(S.T[b], S.H[b]).applyQuaternion(S.Q[b]).add(S.P[b]);
  return { x: p.x * SCALE, y: p.z * SCALE, z: -p.y * SCALE };
}
/** 動作 name が出るまで進め、かかった秒数を返す */
function reach(lab: Lab, name: string, limit = 16) {
  const from = lab.t;
  while (lab.cat.debug.action !== name && lab.t - from < limit) lab.run(0.05);
  return lab.t - from;
}

test('舞台の器と柱の大きさが、クリップを作ったときの寸法（scripts/marks.py）と 0.2mm 以内でそろっている', () => {
  const { bowl, rub } = motion.marks, mm = (a: number, b: number) => Math.abs(a - b * SCALE) * 1000;
  for (const d of DISHES) {
    expect(mm(d.hx, bowl.r), '器の半径').toBeLessThan(0.2);
    expect(mm(d.y1, bowl.h), '器の高さ').toBeLessThan(0.2);
  }
  expect(mm(FILL.water, bowl.water), '水面').toBeLessThan(0.2);
  expect(mm(POST.hx, rub.r), '柱の半径').toBeLessThan(0.2);
});

test.each([['Eat', 0], ['Drink', 1]] as const)('%s：どこからでも器の前まで歩いて行き、口が器の中へ入る', (name, i) => {
  for (const [x, z, yaw] of STARTS) {
    const lab = new Lab(undefined, { skin: 0 }), { cat } = lab, d = DISHES[i];
    lab.place(x, z, yaw);
    lab.run(0.5);
    cat.play(name);
    expect(reach(lab, name), `${name} ${x},${z}`).toBeLessThan(15);
    lab.run(4);
    let low = 9, far = 0;
    lab.run(3, () => {
      const m = tip(cat, 'tongue_03');
      low = Math.min(low, m.y);
      far = Math.max(far, Math.hypot(m.x - d.x, m.z - d.z));
    });
    expect(far, '口と器の中心の離れ').toBeLessThan(d.hx);
    expect(low, '口の高さ').toBeLessThan(d.y1 + 0.004);
    expect(low).toBeGreaterThan(0.012);
  }
});
test('食べ終わると立ち、座って顔を洗う。食べている間、足は滑らない', () => {
  const lab = new Lab(), { cat } = lab, seen: string[] = [];
  lab.place(0.6, 0, 180);
  cat.play('Eat');
  reach(lab, 'Eat');
  lab.run(3);
  lab.clear();
  lab.run(7);
  expect(lab.peak.slip.value).toBeLessThan(0.3);
  expect(lab.peak.pen.value, lab.peak.pen.at).toBeLessThan(12);
  lab.run(45, () => { if (seen.at(-1) !== cat.debug.action) seen.push(cat.debug.action); });
  expect(seen.join(' ')).toMatch(/Eat.*sit.*WashFace/);
});
test('食べている途中で動かすと、すぐに立って歩く', () => {
  const lab = new Lab(undefined, { skin: 0 }), { cat } = lab;
  lab.place(0.6, 0, 180);
  cat.play('Eat');
  reach(lab, 'Eat');
  lab.run(5);
  cat.move(0, 1, 0.48);
  lab.run(1.6);
  expect(cat.debug.speed).toBeGreaterThan(0.3);
});
test('トイレ：掘った穴の上にしゃがみ、向き直って同じ所へ砂をかける。足は砂の外へ出ない', () => {
  for (const [x, z, yaw] of STARTS) {
    const lab = new Lab(undefined, { skin: 0 }), { cat } = lab, at: Record<string, number> = {};
    lab.place(x, z, yaw);
    cat.play('Toilet');
    reach(lab, 'Dig');
    let out = -9, on = false;
    const c = Math.cos(TRAY.yaw), n = Math.sin(TRAY.yaw), where = (p: { x: number; z: number }) => [Math.abs((p.x - TRAY.x) * c - (p.z - TRAY.z) * n) - TRAY.hx, Math.abs((p.x - TRAY.x) * n + (p.z - TRAY.z) * c) - TRAY.hz];
    lab.run(60, () => {
      const { action, clip, feet } = cat.debug;
      if (action === 'Dig') on = true;
      if (!on || at.Cover !== undefined && action !== 'Cover') return;
      for (const f of feet) if (f.planted) out = Math.max(out, ...where(f));      // 途中で向き直る間も、砂の上から出ない
      // 穴までの離れ：掘る・かけるときは前足、しゃがんでいるときは尾の付け根
      const p = clip === 'Toilet' ? tip(cat, 'pelvis') : clip === 'Dig' || clip === 'Cover' ? tip(cat, 'hand_l') : null;
      if (p) at[clip] = Math.min(at[clip] ?? 9, Math.hypot(p.x - TRAY.x, p.z - TRAY.z));
    });
    expect(Object.keys(at).sort(), `${x},${z}`).toEqual(['Cover', 'Dig', 'Toilet']);
    expect(Math.max(...Object.values(at)), '穴からの離れ').toBeLessThan(0.09);
    expect(out, '砂の外へ出た足').toBeLessThan(0);
  }
});
test('柱に頬をこすりつける：頭が柱に触れ、めり込まない', () => {
  for (const [x, z, yaw] of STARTS) {
    const lab = new Lab(undefined, { skin: 0 }), { cat } = lab;
    lab.place(x, z, yaw);
    lab.run(0.3);
    cat.play('Rub');
    expect(reach(lab, 'Rub'), `${x},${z}`).toBeLessThan(15);
    let near = 9;
    lab.run(3.4, () => {
      const h = tip(cat, 'ear_01_l'), g = tip(cat, 'ear_01_r');
      near = Math.min(near, Math.hypot(h.x - POST.x, h.z - POST.z) - POST.hx, Math.hypot(g.x - POST.x, g.z - POST.z) - POST.hx);
    });
    expect(near, '耳の付け根と柱').toBeGreaterThan(-0.004);
    expect(near).toBeLessThan(0.03);
  }
});
test('歩いて器の上を通っても、足を器に置かない', () => {
  for (const x of [0.58, 0.62, 0.66, 0.82, 0.86, 0.9]) {
    const lab = new Lab(undefined, { skin: 0 }), { cat } = lab;
    lab.place(x, 0.2, 180);
    let on = 0;
    lab.run(5, () => {
      cat.move(0, -1, 0.48);
      for (const f of cat.debug.feet) for (const d of DISHES) if (f.planted && Math.hypot(f.x - d.x, f.z - d.z) < d.hx) on++;
    });
    expect(lab.where[2], '通り抜けた').toBeLessThan(-1.3);
    expect(on, `x=${x}`).toBe(0);
  }
});
test('尾を震わせる：立てた尾の先が、毎秒 7 回以上、目に見える幅で震える', () => {
  const lab = new Lab(undefined, { skin: 0 }), { cat } = lab, xs: number[] = [], hs: number[] = [];
  lab.place(0, 0, 0);
  lab.run(0.3);
  cat.play('TailQuiver');
  lab.run(0.9);
  lab.run(0.9, () => { const p = tip(cat, 'tail_08'); xs.push(p.x); hs.push(p.y); });
  const turns = xs.filter((x, i) => i > 1 && (x - xs[i - 1]) * (xs[i - 1] - xs[i - 2]) < 0).length;
  console.log(`尾の先 高さ ${Math.min(...hs).toFixed(2)}m  振れ ${((Math.max(...xs) - Math.min(...xs)) * 1000).toFixed(0)}mm  毎秒 ${(turns / 2 / 0.9).toFixed(1)} 回`);
  expect(Math.min(...hs)).toBeGreaterThan(0.42);
  expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0.012);
  expect(turns / 2 / 0.9).toBeGreaterThan(7);
});
test('放っておくと、自分で食べ、飲み、トイレへ行く。繰り返しすぎない', () => {
  const lab = new Lab(undefined, { skin: 0 }), { cat } = lab, count: Record<string, number> = {}, stuck = { action: '', since: 0, worst: 0 };
  lab.place(0, 0, 0);
  for (let n = 0; n < 40 * 3600; n++) {
    cat.update(1 / 60);
    const a = cat.debug.action;
    if (a === stuck.action) continue;
    if (/walk|Turn/.test(stuck.action)) stuck.worst = Math.max(stuck.worst, (n - stuck.since) / 60);
    [stuck.action, stuck.since] = [a, n];
    count[a] = (count[a] ?? 0) + 1;
  }
  console.log(Object.entries(count).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join('  '), ` 歩き続けた最長 ${stuck.worst.toFixed(0)} 秒`);
  for (const a of ['Eat', 'Drink', 'Toilet', 'Cover']) {
    expect(count[a] ?? 0, a).toBeGreaterThan(0);
    expect(count[a], a).toBeLessThan(14);
  }
  expect(stuck.worst).toBeLessThan(25);
});
