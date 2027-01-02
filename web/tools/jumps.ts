/** 高さごとに実際に跳ばせる。姿勢を拡大せず、足の補正・首・尾の揺れまで解いた後の骨を採る。 */
import assert from 'node:assert/strict';
import { TICK } from '../src/cat/Cat.ts';
import type { Motion } from '../src/cat/CatAnimation.ts';
import { SCALE } from '../src/cat/CatSkeleton.ts';
import { headlessCat, readMotion, StageWorld } from './headless.ts';

const FPS = 1 / TICK;
export const jumps = [
  ['Jump_Forward', 0, 0.1],
  ['Jump_Up_34', 34, 0.1],
  ['Jump_Up_64', 64, 0.1],
  ['Jump_Climb_100', 100, 0.4],
  ['Jump_Climb_140', 140, 1.1],
  ['Jump_Climb_175', 175, 1.1],
  ['Jump_Down_100', -100, 0.1],
  ['Jump_Down_175', -175, 0.1],
  ['Jump_Righting_150', 0, null], // 平地の上空から始める。ジャンプキーは押さない
] as const;

export function capture(motion: Motion, [name, cm, hold]: (typeof jumps)[number]) {
  const rise = cm / 100, floor = Math.max(0, -rise), hz = 0.24, edge = cm < 0 ? hz : cm > 0 ? 0.66 : 0;
  const world = new StageWorld(cm ? [{ x: 0, z: cm < 0 ? 0 : edge + hz, hx: 0.45, hz, y1: Math.abs(rise), yaw: 0, surface: 'wood' }] : []);
  const { cat, model } = headlessCat(motion, world);
  const { P, Q, id } = cat.solver;
  cat.place(0, floor, 0, 0);
  cat.debug.step(0.3 / TICK);
  if (hold === null) assert(cat.righting());
  const frames = [];
  let settled = 0;
  for (let i = 0; i <= 5 * FPS; i++) {
    const { action, feet } = cat.debug;
    const { breathe, pupil_dilate, puff } = model.b.morphs;
    // 作業座標（前方 -Y、上 +Z）。降りるときも開始時の床を 0 に揃える。
    frames.push({
      action, planted: feet.map(f => f.planted), breathe, pupil_dilate, puff,
      p: P.map(v => [v.x, v.y, v.z - floor / SCALE]), q: Q.map(q => q.toArray()),
    });
    if (i > (hold ?? 0) * FPS && action === 'Idle' && feet.every(f => f.planted)) {
      if (++settled >= 31) break;
    } else settled = 0;
    if (hold !== null) {
      if (i === 0) cat.charge(true);
      if (i === Math.round(hold * FPS)) cat.charge(false);
    }
    cat.debug.step();
  }
  assert(settled >= 31 && frames.some(f => f.action === (hold === null ? 'Righting' : 'Jump')), name + ' 着地できなかった');
  assert.equal(frames.some(f => f.action === 'PullUp'), cm >= 100, name);
  assert(Math.abs(P[id.root].z * SCALE - floor - rise) < 0.002, name + ' 着地の高さ');
  return { name, rise, edge, frames };
}

if (import.meta.main) {
  const { motion } = readMotion(process.argv[2]);
  const { names, parent, head, tail } = motion.rig;
  process.stdout.write(JSON.stringify({ names, parent, head, tail, fps: FPS, scale: SCALE, clips: jumps.map(s => capture(motion, s)) }));
}
