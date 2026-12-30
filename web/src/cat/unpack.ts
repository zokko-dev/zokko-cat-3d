/**
 * 公開用に小さくまとめた素材（mesh, lite, paint, motion）を、元の配列に戻す。まとめるのは npm run build（tools/squeeze.ts）。
 * どの値も「lag 個前の値との差」を 0, -1, 1, -2, … の順の番号に直し、桁（バイト）ごとに並べて、全体を zlib で縮めてある。整数の足し算だけなので、必ず元と同じになる。
 */
/** 並びの順に [値の大きさ（バイト）, 個数, いくつ前との差か（0 = 差を取らない）, 差分の階数（省略時は 1）] */
export interface Squeezed { lags?: [bytes: 1 | 2 | 4, count: number, lag: number, order?: 4][] }

const TYPES = { 1: Uint8Array, 2: Uint16Array, 4: Uint32Array } as const;

/** lags の無い素材（public/cat に置いてある元のまま）は、何もせずに返す */
export async function unpack(data: ArrayBuffer, { lags }: Squeezed): Promise<ArrayBuffer> {
  if (!lags) return data;
  const raw = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()), out = new ArrayBuffer(raw.length);
  let at = 0;
  for (const [bytes, count, lag, order] of lags) {
    const to = new TYPES[bytes](out, at, count);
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
