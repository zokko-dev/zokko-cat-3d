/** 小さくまとめた素材が、元と 1 バイトも違わずに戻ること */
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { decode } from '../src/cat/FurCodec.ts';
import { unpack } from '../src/cat/unpack.ts';
import { squeeze } from '../tools/squeeze.ts';

const file = (name: string): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(new URL(`../public/cat/${name}`, import.meta.url)));
const json = (name: string) => JSON.parse(new TextDecoder().decode(file(name)));

test.each(['mesh', 'paint', 'motion'])('%s: まとめて戻すと元と同じ', async (name) => {
  const raw = file(`${name}.bin`), { data, lags } = squeeze(raw.buffer, json(`${name}.json`)), back = await unpack(new Uint8Array(data).buffer, { lags });
  expect(data.length).toBeLessThan(raw.length * 0.6);
  expect(Buffer.compare(new Uint8Array(back), raw)).toBe(0);
  expect(await unpack(raw.buffer, {})).toBe(raw.buffer);
});

test('毛: 照合に通り、目次どおりの大きさになる', () => {
  const mesh = file('mesh.bin').buffer, { 'body.pos': p, 'body.tri': t } = json('mesh.json').arrays, { arrays, count } = json('fur.json');
  const surface = { pos: new Float32Array(mesh, p[3], p[1] * p[2]), tri: new Uint32Array(mesh, t[3], t[1] * t[2]) }, packed = file('fur.bin');
  const out = decode(packed, surface), last = arrays.col1;                       // 中身が違えば、照合で例外になる
  expect(out.byteLength).toBe(last[3] + last[1] * last[2] * 4);
  expect(packed.length).toBeLessThan(count * 5);
  packed[packed.length >> 1] ^= 1;
  expect(() => decode(packed, surface)).toThrow();
});
