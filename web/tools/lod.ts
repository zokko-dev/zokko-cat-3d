/** mesh.bin の体に、間引いた網目（番号の列だけ。頂点は共有）を足す。前に足した分は作り直す。口の中も残す（近くで画質を下げたときに、あくびや威嚇で向こうが透けるため）。node tools/lod.ts public/cat */
import { writeFileSync } from 'node:fs';
import { readMesh, thinner } from './thin.ts';

const dir = process.argv[2], mesh = readMesh(dir), { meta, data: bytes } = mesh, index = mesh.get<Uint32Array>('body.index'), thin = await thinner(mesh);
const extra: [string, Uint32Array][] = [];
for (const [k, ratio] of [[1, 0.34], [2, 0.09]] as const) {
  const [out, err] = thin(index, Math.floor((index.length * ratio) / 3), 0.03);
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
