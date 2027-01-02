/** 検査用の床・段・坂 */
import type { Ground, World } from '../src/cat/types.ts';
import { headlessCat, readMotion } from '../tools/headless.ts';

export const { motion, motionJson } = readMotion();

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
export function makeCat(world: World = new Ground3()) {
  return headlessCat(motion, world);
}
