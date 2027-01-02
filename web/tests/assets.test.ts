/** 小さくまとめた素材が、元と 1 バイトも違わずに戻ること */
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { decode } from '../src/cat/FurCodec.ts';
import { unpack } from '../src/cat/unpack.ts';
import { squeeze } from '../tools/squeeze.ts';

const file = (name: string): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(new URL(`../public/cat/${name}`, import.meta.url)));
const json = (name: string) => JSON.parse(new TextDecoder().decode(file(name)));

test.each(['mesh', 'lite', 'paint', 'motion'])('%s: まとめて戻すと元と同じ', async (name) => {
  const raw = file(`${name}.bin`), { data, lags } = squeeze(raw.buffer, json(`${name}.json`)), back = await unpack(new Uint8Array(data).buffer, { lags });
  expect(data.length).toBeLessThan(raw.length * 0.6);
  if (name === 'motion') expect(data.length).toBeLessThan(raw.length * 0.25);
  expect(Buffer.compare(new Uint8Array(back), raw)).toBe(0);
  expect(await unpack(raw.buffer, {})).toBe(raw.buffer);
});

test('動きの 4 階差分は符号の境界や 16 ビットの折り返しでも元通りになる', async () => {
  const values = new Int16Array([-32768, 32767, -1, 0, 1, 32767, 32767, -32768, -32768]);
  const { data, lags } = squeeze(values.buffer, { clips: {} });
  const back = await unpack(new Uint8Array(data).buffer, { lags });
  expect(new Int16Array(back)).toEqual(values);
  expect(values[1]).toBe(32767);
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

test('軽量版: 写実の版と同じ骨と補正シェイプを使い、全部で 0.7 MB に収まる', () => {
  const lite = json('lite.json'), mesh = json('mesh.json'), bin = file('lite.bin').buffer, view = (name: string, T: typeof Uint8Array | typeof Uint16Array) => { const [, size, count, at] = lite.arrays[name]; return new T(bin, at, size * count); };
  expect(lite.morphs).toEqual(mesh.morphs);
  expect(lite.kinds).toEqual(mesh.kinds);
  const bones = json('skeleton.json').bones.length, corners = lite.arrays['body.vid'][2], points = lite.arrays['body.pos'][2], weight = view('body.weight', Uint8Array);
  expect(Math.max(...view('body.joint', Uint8Array))).toBeLessThan(bones);
  for (const k of ['body.index', 'body.index2']) expect(Math.max(...view(k, Uint16Array))).toBeLessThan(corners);
  expect(Math.max(...view('body.vid', Uint16Array))).toBe(points - 1);
  for (let i = 0; i < weight.length; i += 4) expect(weight[i] + weight[i + 1] + weight[i + 2] + weight[i + 3]).toBe(255);
  expect([...view('body.morphCount', Uint16Array)].reduce((a, b) => a + b, 0)).toBe(lite.arrays['body.morphAt'][2]);
  const kind = view('parts.extra', Uint8Array), uv = view('parts.uv', Uint16Array), root = [...kind].flatMap((k, i) => (k === lite.kinds.claws ? [uv[i * 2 + 1]] : []));
  expect(Math.min(...root)).toBeGreaterThan(32000);                                                 // 爪の根元（最大の値）が、桁あふれで 0 に戻っていない
  const images = ['coat0', 'coat1', 'coat2', 'surface', 'mask', 'skin', 'iris'].reduce((n, k) => n + file(`lite_${k}.avif`).length, 0);
  expect(images + squeeze(bin, lite).data.length).toBeLessThan(700e3);
});

test('間引いた網目にも、口の中が残っている（無いと、あくびや威嚇で向こうが透ける）', () => {
  const { arrays } = json('mesh.json'), bin = file('mesh.bin').buffer, u4 = (name: string) => new Uint32Array(bin, arrays[name][3], arrays[name][2]), bare = new Uint8Array(bin, arrays['body.bare'][3], arrays['body.bare'][2]), vid = u4('body.vid');
  const inside = (index: Uint32Array) => { let n = 0; for (let i = 0; i < index.length; i += 3) n += bare[vid[index[i]]] & bare[vid[index[i + 1]]] & bare[vid[index[i + 2]]]; return n; };
  expect(inside(u4('body.index1'))).toBeGreaterThan(200);
  expect(inside(u4('body.index2'))).toBeGreaterThan(40);
});

test('あごの角度に連動する唇の補正が、体・毛束・軽量版で同じ番号を使う', () => {
  const mesh = json('mesh.json'), rig = json('skeleton.json'), lite = json('lite.json');
  const jaw = rig.bones.findIndex((b: { name: string }) => b.name === 'jaw');
  const [, , n, offset] = lite.arrays['body.morphCount'];
  const counts = new Uint16Array(file('lite.bin').buffer, offset, n);
  const slots = (name: string, key: string) => {
    const [, width, count, at] = json(name + '.json').arrays[key];
    const data = new Int16Array(file(name + '.bin').buffer, at, count * width);
    const used = new Set<number>();
    for (let i = 0; i < data.length; i += width) used.add(data[i]);
    return used;
  };
  const body = slots('mesh', 'body.morph'), paint = slots('paint', 'morph');
  for (const name of ['lip_part', 'lip_wide']) {
    const index = mesh.morphs.indexOf(name);
    const fix = rig.correctives.find((c: { morph: string }) => c.morph === name);
    expect(fix.bones[0][0]).toBe(jaw);
    expect(rig.morphs[index]).toBe(name);
    expect(body.has(index) && paint.has(index)).toBe(true);
    expect(counts[index]).toBeGreaterThan(0);
  }
});
