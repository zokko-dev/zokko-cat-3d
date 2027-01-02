/** 毛の素材を元に戻す計算（1 秒ほど）を、画面を止めずに裏で行う */
import { decode, type Surface } from './FurCodec.ts';
import type { FurData, FurMeta } from './CatAssets.ts';
import { Pack } from './unpack.ts';

self.onmessage = ({ data }: MessageEvent<{ meta: Pack<FurMeta>['meta']; bytes: Uint8Array; surface: Surface }>) => {
  const { meta, bytes, surface } = data, fur = new Pack(meta, decode(bytes, surface));
  // 前半・後半に分かれた列を 1 本ずつに並べ直す。clump も切り出して元の配列を解放する。
  const weave = (name: string, width: number) => {
    const out = new Uint32Array(meta.count * width);
    for (const [half, from] of [0, meta.first].entries()) {
      const a = fur.get<Uint32Array>(name + half), n = a.length / width;
      for (let k = 0; k < width; k++) for (let i = 0; i < n; i++) out[(from + i) * width + k] = a[k * n + i];
    }
    return out;
  };
  const geo = weave('geo', meta.geoWords), col = weave('col', meta.colWords), clump = fur.get<Uint32Array>('clump').slice();
  (self as unknown as Worker).postMessage({ meta, geo, col, clump } satisfies FurData, [geo.buffer, col.buffer, clump.buffer]);
};
