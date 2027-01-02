/**
 * fur.bin の圧縮（npm run assets の中で使う）。node tools/fur_pack.ts CAT_DIR HINTS.bin OUT [embed [GROOM_POS.bin]]
 * CAT_DIR には fur.bin fur.json mesh.bin mesh.json がある。HINTS.bin は groom_hints.py が書く（乱数の種の状態と、頂点ごとの毛流れ）。
 * embed を付けると面（mesh.bin の body.pos と body.tri）もファイルに含め、decode(bytes) だけで復号できる。付けなければ decode(bytes, 面)。
 * 顔の形を仕上げる前の面に毛を植えたときは、予測に使う元の座標を GROOM_POS.bin で渡す。
 * 書く前に必ず復号して確かめ、元と 1 バイトでも違えば圧縮せずに包む。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { decode, frame, H, hash, model, normals, order, rngAt, surfaceCode, working, type Coder, type Data, type Surface } from '../src/cat/FurCodec.ts';

/** groom_hints.py が書いた f8 の並び */
export interface Hints { candidates: number; kept: number; flat: number; states: Float64Array; field: Float64Array }
export const hintsOf = (b: Uint8Array): Hints => { const a = new Float64Array(b.slice().buffer); return { candidates: a[0], kept: a[1], flat: a[2], states: a.subarray(3, 27), field: a.subarray(27) }; };
type Toc = Record<string, [string, number, number, number]>;

/** FurCodec.ts の Decoder と同じ確率の動かし方で、ビットと確率をためておき、最後に後ろから rANS に詰める */
export class Encoder implements Coder {
  private readonly p = new Uint16Array(1 << 17).fill(16384); private readonly log: number[] = [];
  bit(c: number, v: number): number { const q = this.p[c]; this.p[c] = v ? q + (32768 - q >> 5) : q - (q >> 5); this.log.push(q * 2 + v); return v; }
  finish(): Uint8Array {
    const out: number[] = []; let x = 32768;
    for (let i = this.log.length - 1; i >= 0; i--) { const b = this.log[i] & 1, q = this.log[i] >>> 1, f = b ? q : 32768 - q; while (x >= f * 65536) { out.push(x % 65536); x = Math.floor(x / 65536); } x = Math.floor(x / f) * 32768 + x % f + (b ? 0 : q); }
    out.push(x % 65536, Math.floor(x / 65536)); return new Uint8Array(Uint16Array.from(out.reverse()).buffer);
  }
}

export function surfaceOf(mesh: Uint8Array, toc: Toc): Surface { const [, , np, p] = toc['body.pos'], [, , nt, t] = toc['body.tri'], b = mesh.slice().buffer; return { pos: new Float32Array(b, p, 3 * np), tri: new Uint32Array(b, t, 3 * nt) }; }

/** 圧縮の前の準備。model に渡す物をそろえる */
export function prepare(fur: Uint8Array, meta: { count: number; first: number; clumps: number; maxLength: number; arrays: Toc }, surface: Surface, hints: Hints, unit = 0, bits = [16, .003, .005]): { h: Float64Array; data: Data; V: Float64Array; F: Uint32Array; pos: Int32Array } {
  const h = new Float64Array(H.Size), M = meta.count, nc = meta.clumps, pos = Int32Array.from(surface.pos as Float32Array, (x) => Math.round(x * unit)), V = working(unit ? Float64Array.from(pos, (x) => x / unit) : surface.pos), F = Uint32Array.from(surface.tri), nv = V.length / 3;
  h.set([unit, M, hints.candidates, hints.kept, nc, meta.first, hints.flat, meta.maxLength, ...bits]); h.set(hints.states, H.Seeds); h[H.Verts] = nv; h[H.Tris] = F.length / 3;
  // tools/build_assets.py が書く並び（clump, geo0, col0, geo1, col1）だけを扱う
  const words = new Uint32Array(new Uint8Array(fur).buffer), at = order(h), first = meta.first, base = 3 * nc + (nc & 1), bary = (i: number) => words[at[i] < first ? base + first + at[i] : base + 10 * first + at[i] + M - first];
  if (words.length !== base + 11 * M || ['clump', 'geo0', 'col0', 'geo1', 'col1'].some((n, i) => meta.arrays[n][3] / 4 !== [0, base, base + 7 * first, base + 11 * first, base + 11 * first + 7 * (M - first)][i])) throw new Error('fur.bin の並びが変わっています');
  h[H.Hash] = hash(words);
  // 重心座標が合う乱数の番号を、前から順に探す。無ければ次の番号にしておく（値の差は別に書かれる）
  const R = rngAt(h, 0); R.skip(hints.candidates); const a = R.uniform(new Float64Array(hints.candidates)), b = R.uniform(new Float64Array(hints.candidates)), kept = new Uint32Array(M); let from = 0, lost = 0;
  for (let i = 0; i < M; i++) {
    const want = bary(i); let j = from; const end = Math.min(hints.candidates, from + 40000);
    for (; j < end; j++) { const s = Math.sqrt(a[j]); if ((Math.round(Math.fround(s * (1 - b[j])) * 65535) | Math.round(Math.fround(s * b[j]) * 65535) << 16) >>> 0 === want) break; }
    if (j === end) { j = Math.min(from, hints.candidates - 1); lost++; } kept[i] = j; from = j + 1;
  }
  if (lost) console.warn(`乱数と合わない毛が ${lost} 本あります（ファイルが大きくなりますが、値は元に戻ります）`);
  // 毛流れ: 頂点の接平面での角度・長さ・寝かせ角を整数にする
  const field = new Int32Array(3 * nv), Nn = normals(V, F);
  for (let v = 0; v < nv; v++) { const [t, s] = frame(Nn, v), d = hints.field.subarray(5 * v, 5 * v + 5), dot = (p: number[]) => d[0] * p[0] + d[1] * p[1] + d[2] * p[2]; field.set([Math.atan2(dot(s), dot(t)) / (2 * Math.PI) * 2 ** bits[0], d[3] / bits[1], d[4] / bits[2]].map(Math.round), 3 * v); }
  return { h, data: { words, kept, field }, V, F, pos };
}
/** unit を渡すと面もファイルに含める（1m を unit 等分した整数にする）。0 なら、復号のときに mesh.bin の面を渡す */
export function encode(...a: Parameters<typeof prepare>): Uint8Array {
  const { h, data, V, F, pos } = prepare(...a), k = new Encoder(); if (h[H.Unit]) surfaceCode(k, pos, F); model(k, h, data, V, F);
  const body = k.finish(), out = new Uint8Array(8 * H.Size + body.length); out.set(new Uint8Array(h.buffer)); out.set(body, 8 * H.Size); return out;
}
/** 圧縮して、復号して確かめる。1 バイトでも違うとき（毛の作り方が変わったなど）は、圧縮せずに包む */
export function pack(fur: Uint8Array, ...a: Parameters<typeof prepare> extends [unknown, ...infer R] ? R : never): Uint8Array {
  try { const out = encode(fur, ...a); if (Buffer.compare(Buffer.from(decode(out, a[3] ? undefined : a[1])), fur) === 0) return out; } catch (e) { console.warn(String(e)); }
  console.warn('予測つきの圧縮ができないので、そのまま入れます'); const out = new Uint8Array(8 * H.Size + fur.length); out.set(fur, 8 * H.Size); return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir, hints, to, embed, groom] = process.argv.slice(2), json = (n: string) => JSON.parse(readFileSync(`${dir}/${n}.json`, 'utf8')), fur = readFileSync(`${dir}/fur.bin`), t = performance.now();
  const surface = surfaceOf(readFileSync(`${dir}/mesh.bin`), json('mesh').arrays);
  if (groom) {
    const pos = new Float32Array(new Uint8Array(readFileSync(groom)).buffer);
    if (!embed || pos.length !== surface.pos.length) throw new Error('毛を植えた面の頂点数または embed 指定を確認してください');
    surface.pos = pos;
  }
  const out = pack(fur, json('fur'), surface, hintsOf(readFileSync(hints)), embed ? 2 ** 21 : 0); writeFileSync(to, out); console.log(`${fur.length} → ${out.length} バイト  ${(performance.now() - t).toFixed(0)} ms`);
}
