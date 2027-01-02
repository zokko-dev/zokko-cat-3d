/**
 * 目次つきの素材（mesh, lite, paint, fur）の読み出しと、公開用に小さくまとめた素材（motion も含む）を元の配列に戻す処理。まとめるのは npm run build（tools/squeeze.ts）。
 * どの値も「lag 個前の値との差」を 0, -1, 1, -2, … の順の番号に直し、桁（バイト）ごとに並べて、全体を zlib で縮めてある。整数の足し算だけなので、必ず元と同じになる。
 */
/** 並びの順に [値の大きさ（バイト）, 個数, いくつ前との差か（0 = 差を取らない）, 差分の階数（省略時は 1）] */
export interface Squeezed { lags?: [bytes: 1 | 2 | 4, count: number, lag: number, order?: 4][] }

const WORDS = { 1: Uint8Array, 2: Uint16Array, 4: Uint32Array } as const;

/** lags の無い素材（public/cat に置いてある元のまま）は、何もせずに返す */
export async function unpack(data: ArrayBuffer, { lags }: Squeezed): Promise<ArrayBuffer> {
  if (!lags) return data;
  const raw = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()), out = new ArrayBuffer(raw.length);
  let at = 0;
  for (const [bytes, count, lag, order] of lags) {
    const to = new WORDS[bytes](out, at, count);
    for (let i = 0; i < count; i++) {
      let v = 0;
      for (let b = 0; b < bytes; b++) v |= raw[at + b * count + i] << (8 * b);
      to[i] = lag ? ((v >>> 1) ^ -(v & 1)) + (i < lag ? 0 : to[i - lag]) : v;
    }
    if (order === 4) for (let pass = 1; pass < order; pass++) for (let i = lag; i < count; i++) to[i] += to[i - lag];
    at += bytes * count;
  }
  return out;
}

type Arr = Float32Array | Uint32Array | Uint16Array | Uint8Array | Int16Array;
/** step があれば、整数で入っている（軽量版）。値 = 整数 × step + from */
export type Entry = [type: string, size: number, count: number, offset: number, step?: number, from?: number[]];
const TYPES = { f4: Float32Array, u4: Uint32Array, u2: Uint16Array, u1: Uint8Array, i2: Int16Array } as const;

/** 目次つきのひとまとまりのファイル（tools/build_assets.py の Pack）。tools のスクリプトも node から直に読むので、型を消すだけで動く書き方にする */
export class Pack<M> {
  readonly meta: M & { arrays: Record<string, Entry> };
  readonly data: ArrayBuffer;
  constructor(meta: M & { arrays: Record<string, Entry> }, data: ArrayBuffer) {
    this.meta = meta;
    this.data = data;
  }
  get<T extends Arr = Float32Array>(name: string): T {
    const e = this.meta.arrays[name];
    if (!e) throw new Error(`${name} is missing from the assets. Run npm run assets`);
    const [type, size, count, at, step, from] = e, a = new TYPES[type as keyof typeof TYPES](this.data, at, size * count);
    return (step ? Float32Array.from(a, (v, i) => v * step + from![i % size]) : a) as T;
  }
  has(name: string): boolean { return name in this.meta.arrays; }
}

/** key ごとに 1 度だけ make を呼び、結果を使い回す。失敗したら忘れて、次の呼び出しでやり直す */
export function once<T>(cache: Map<string, Promise<T>>, key: string, make: () => Promise<T>): Promise<T> {
  let p = cache.get(key);
  if (!p) {
    cache.set(key, (p = make()));
    p.catch(() => cache.delete(key));
  }
  return p;
}
