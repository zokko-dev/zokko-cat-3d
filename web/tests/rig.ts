/** 検査で使う素材の読み込みと、床・段・坂のある世界、描画をしない猫 */
import { readFileSync } from 'node:fs';
import type { CatLook, CatModelApi, Ground, Pose, World } from '../src/cat/types.ts';
import { type Motion, parseMotion } from '../src/cat/CatAnimation.ts';
import { Cat } from '../src/cat/Cat.ts';

const file = (n: string) => readFileSync(new URL(`../public/cat/${n}`, import.meta.url));
export const motionJson = JSON.parse(file('motion.json').toString()) as Parameters<typeof parseMotion>[0];
const bin = file('motion.bin');
export const motion: Motion = parseMotion(motionJson, bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength) as ArrayBuffer);

export interface Box {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  slope?: number;
}
export class Ground3 implements World {
  spots: World['spots'] = [];
  light = 400;
  constructor(
    readonly boxes: Box[] = [],
    readonly slope = 0,
  ) {}
  height(x: number, z: number, from: number, out?: Ground) {
    let y = this.slope * z,
      k = this.slope;
    for (const b of this.boxes)
      if (Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2) {
        const h = b.h + (b.slope ?? 0) * (z - b.z);
        if (h <= from && h > y) {
          y = h;
          k = b.slope ?? 0;
        }
      }
    if (out) {
      const l = Math.hypot(1, k);
      out.y = y;
      out.nx = 0;
      out.ny = 1 / l;
      out.nz = -k / l;
      out.surface = 'floor';
    }
    return y;
  }
  ground(x: number, z: number, from: number, out: Ground) {
    return this.height(x, z, from, out) <= from;
  }
  collide() {
    return false;
  }
  lux() {
    return this.light;
  }
}
export class Dummy {
  scale?: number;
  a!: Pose;
  b!: Pose;
  t = 0;
  readonly skeleton = { bones: motion.rig.names.map((name) => ({ name })) };
  readonly look: Pick<CatLook, 'pupilBase' | 'pupil'> = { pupilBase: 0, pupil: null };
  applyPose(a: Pose, b: Pose, t: number) {
    this.a = a;
    this.b = b;
    this.t = t;
  }
  setLook() {}
}
export function makeCat(world: World = new Ground3()) {
  const model = new Dummy();
  return { cat: new Cat(model as unknown as CatModelApi, world, motion), model };
}
