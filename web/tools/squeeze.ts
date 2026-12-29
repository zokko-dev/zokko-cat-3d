/** npm run build の仕上げ: dist/cat の mesh・lite・paint・motion を、中身を変えずに小さくまとめる。戻すのは src/cat/unpack.ts */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import type { Plugin } from 'vite';
import { unpack, type Squeezed } from '../src/cat/unpack.ts';

type Size = 1 | 2 | 4;
/** [始まり, 値の大きさ, 個数, 試す lag] */
type Part = [at: number, bytes: Size, count: number, tries: number[]];
const SIZE: Record<string, Size> = { f4: 4, u4: 4, u2: 2, i2: 2, u1: 1 }, TYPES = { 1: Uint8Array, 2: Uint16Array, 4: Uint32Array } as const;
const deflate = (b: Uint8Array) => deflateSync(b, { level: 9, memLevel: 9 });

/** 目次から、配列の並びを読む。motion は動きごとに 1 コマの値の数が違うので、動きを 1 つの配列とみなす */
function parts(meta: Record<string, unknown>): Part[] {
  const { arrays, clips } = meta as { arrays?: Record<string, [string, number, number, number]>; clips?: Record<string, { offset: number; frames: number; move: number[] }> };
  const all: Part[] = arrays
    ? Object.values(arrays).map(([type, size, count, at]) => [at, SIZE[type], size * count, [1, size, 2, 3, 4, 6]])
    : Object.values(clips!).map(({ offset, frames, move }) => [offset * 2, 2, move.length * frames, [1, move.length, frames]]);
  return all.filter((p) => p[2]).sort((a, b) => a[0] - b[0]);
}

export function squeeze(src: ArrayBuffer, meta: Record<string, unknown>): { data: Uint8Array; lags: NonNullable<Squeezed['lags']> } {
  const lags: NonNullable<Squeezed['lags']> = [], out: Uint8Array[] = [];
  let at = 0;
  const put = (bytes: Size, count: number, tries: number[]) => {
    if (!count) return;
    const v = new TYPES[bytes](src, at, count), shift = 32 - 8 * bytes;
    const best = [...new Set([0, ...tries])].map((lag) => {
      const p = new Uint8Array(count * bytes);
      for (let i = 0; i < count; i++) {
        const d = ((v[i] - (i < lag ? 0 : v[i - lag])) << shift) >> shift, z = lag ? (d << 1) ^ (d >> 31) : v[i];
        for (let b = 0; b < bytes; b++) p[b * count + i] = z >>> (8 * b);
      }
      return { lag, p, size: deflate(p).length };
    }).reduce((a, b) => (b.size < a.size ? b : a));
    lags.push([bytes, count, best.lag]);
    out.push(best.p);
    at += bytes * count;
  };
  for (const [from, bytes, count, tries] of parts(meta)) { put(1, from - at, []); put(bytes, count, tries); }
  put(1, src.byteLength - at, []);
  return { data: deflate(Buffer.concat(out)), lags };
}

export function squeezeAssets(): Plugin {
  let dir = '';
  return {
    name: 'squeeze-assets', apply: 'build',
    configResolved(c) { dir = resolve(c.root, c.build.outDir, 'cat'); },
    async closeBundle() {
      for (const name of ['mesh', 'lite', 'paint', 'motion']) {
        const bin = `${dir}/${name}.bin`, json = `${dir}/${name}.json`;
        if (!existsSync(bin)) continue;
        const file = readFileSync(bin), src = new Uint8Array(file).buffer, meta = JSON.parse(readFileSync(json, 'utf8')), { data, lags } = squeeze(src, meta);
        if (!file.equals(new Uint8Array(await unpack(new Uint8Array(data).buffer, { lags })))) throw new Error(`${name}.bin をまとめると、中身が変わります`);
        writeFileSync(bin, data);
        writeFileSync(json, JSON.stringify({ ...meta, lags }));
        console.log(`${name}.bin ${(file.length / 1e6).toFixed(2)} → ${(data.length / 1e6).toFixed(2)} MB`);
      }
    },
  };
}
