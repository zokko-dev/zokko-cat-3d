/** mesh.bin の体に、間引いた網目（番号の列だけ。頂点は共有）を足す。node tools/lod.ts public/cat */
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';

type Entry = [type: string, size: number, count: number, offset: number];
const dir = process.argv[2];
const meta = JSON.parse(readFileSync(`${dir}/mesh.json`, 'utf8')) as { arrays: Record<string, Entry> };
const file = readFileSync(`${dir}/mesh.bin`);
const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
const u32 = (n: string) => new Uint32Array(bytes, meta.arrays[n][3], meta.arrays[n][2] * meta.arrays[n][1]);
const pos = new Float32Array(bytes, meta.arrays['body.pos'][3], meta.arrays['body.pos'][2] * 3);
const uv = new Uint16Array(bytes, meta.arrays['body.uv'][3], meta.arrays['body.uv'][2] * 2);
const joint = new Uint8Array(bytes, meta.arrays['body.joint'][3], meta.arrays['body.joint'][2] * 4);
const weight = new Uint8Array(bytes, meta.arrays['body.weight'][3], meta.arrays['body.weight'][2] * 4);
const bare = new Uint8Array(bytes, meta.arrays['body.bare'][3], meta.arrays['body.bare'][2]);
const vid = u32('body.vid'), index = u32('body.index');

await MeshoptSimplifier.ready;
const N = vid.length, P = new Float32Array(N * 3), A = new Float32Array(N * 4);
for (let i = 0; i < N; i++) {
  P.set(pos.subarray(vid[i] * 3, vid[i] * 3 + 3), i * 3);
  // UV と、いちばん重い骨の重みを崩れの見積もりに入れる（関節の輪を残すため）
  const v = vid[i] * 4;
  A.set([uv[i * 2] / 65535, uv[i * 2 + 1] / 65535, weight[v] / 255, joint[v] / 97], i * 4);
}
const extra: [string, Uint32Array][] = [];
// 口の中は遠くからは見えないので、段階の網目から外す
const outer = new Uint32Array(index.length);
let n = 0;
for (let i = 0; i < index.length; i += 3) if (!(bare[vid[index[i]]] & bare[vid[index[i + 1]]] & bare[vid[index[i + 2]]])) outer.set(index.subarray(i, i + 3), (n += 3) - 3);
for (const [k, ratio] of [[1, 0.34], [2, 0.09]] as const) {
  const [out, err] = MeshoptSimplifier.simplifyWithAttributes(outer.slice(0, n), P, 3, A, 4, [0.4, 0.4, 0.08, 0.05], null, Math.floor((n * ratio) / 3) * 3, 0.03, ['Prune']);
  extra.push([`body.index${k}`, out]);
  console.log(`LOD${k}`, out.length / 3, '三角形 誤差', err.toFixed(4));
}
let at = bytes.byteLength;
const parts: Uint8Array[] = [new Uint8Array(bytes)];
for (const [name, a] of extra) {
  const pad = (8 - (a.byteLength % 8)) % 8;
  meta.arrays[name] = ['u4', 1, a.length, at];
  parts.push(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), new Uint8Array(pad));
  at += a.byteLength + pad;
}
writeFileSync(`${dir}/mesh.bin`, Buffer.concat(parts));
writeFileSync(`${dir}/mesh.json`, JSON.stringify(meta));
