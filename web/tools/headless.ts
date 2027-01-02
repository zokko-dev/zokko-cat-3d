/** 描画なしで本番と同じ猫を動かす。動作の検査と配布用クリップの記録で共用する。 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CatLook, CatModelApi, Ground, Pose, World } from '../src/cat/types.ts';
import { type Motion, parseMotion } from '../src/cat/CatAnimation.ts';
import { Cat } from '../src/cat/Cat.ts';
import { SOLIDS, SPOTS, collide, ground, type Solid } from '../src/viewer/Solids.ts';

export function readMotion(dir = fileURLToPath(new URL('../public/cat/', import.meta.url))) {
  const motionJson = JSON.parse(readFileSync(join(dir, 'motion.json'), 'utf8')) as Parameters<typeof parseMotion>[0];
  const bin = readFileSync(join(dir, 'motion.bin'));
  return { motionJson, motion: parseMotion(motionJson, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength) as ArrayBuffer) };
}

/** ビューワーと同じ置き物のある世界 */
export class StageWorld implements World {
  spots: World['spots'];
  constructor(readonly solids: readonly Solid[] = SOLIDS) {
    this.spots = solids === SOLIDS ? SPOTS : [];
  }
  ground(x: number, z: number, from: number, out: Ground) {
    return ground(this.solids, x, z, from, out);
  }
  collide(p: { x: number; y: number; z: number }, r: number) {
    return collide(this.solids, p, r);
  }
  lux() {
    return 900;
  }
}

export class Dummy {
  scale = 1;
  readonly headSize = 1;
  a!: Pose;
  b!: Pose;
  t = 0;
  readonly skeleton;
  constructor(motion: Motion) {
    this.skeleton = { bones: motion.rig.names.map((name) => ({ name })) };
  }
  readonly look: Pick<CatLook, 'pupilBase' | 'pupil'> = { pupilBase: 0, pupil: null };
  applyPose(a: Pose, b: Pose, t: number) {
    this.a = a;
    this.b = b;
    this.t = t;
  }
  setLook() {}
}
export function headlessCat(motion: Motion, world: World) {
  const model = new Dummy(motion);
  return { cat: new Cat(model as unknown as CatModelApi, world, motion), model };
}
