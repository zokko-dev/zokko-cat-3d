/** mesh.bin の体に、間引いた網目（番号の列だけ。頂点は共有）を足す。前に足した分は作り直す。口の中も残す（近くで画質を下げたときに、あくびや威嚇で向こうが透けるため）。node tools/lod.ts public/cat */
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
for (const [k, ratio] of [[1, 0.34], [2, 0.09]] as const) {
  const [out, err] = MeshoptSimplifier.simplifyWithAttributes(index, P, 3, A, 4, [0.4, 0.4, 0.08, 0.05], null, Math.floor((index.length * ratio) / 3) * 3, 0.03, ['Prune']);
  extra.push([`body.index${k}`, out]);
  console.log(`LOD${k}`, out.length / 3, '三角形 誤差', err.toFixed(4));
}
let at = Math.min(bytes.byteLength, ...Object.entries(meta.arrays).filter(([k]) => /^body\.index\d/.test(k)).map(([, e]) => e[3]));
const parts: Uint8Array[] = [new Uint8Array(bytes, 0, at)];
for (const [name, a] of extra) {
  const pad = (8 - (a.byteLength % 8)) % 8;
  meta.arrays[name] = ['u4', 1, a.length, at];
  parts.push(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), new Uint8Array(pad));
  at += a.byteLength + pad;
}
writeFileSync(`${dir}/mesh.bin`, Buffer.concat(parts));
writeFileSync(`${dir}/mesh.json`, JSON.stringify(meta));
