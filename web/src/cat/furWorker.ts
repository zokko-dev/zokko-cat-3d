/** 毛の素材を元に戻す計算（1 秒ほど）を、画面を止めずに裏で行う */
import { decode, type Surface } from './FurCodec.ts';

self.onmessage = ({ data }: MessageEvent<{ bytes: Uint8Array; surface: Surface }>) => {
  const out = decode(data.bytes, data.surface);
  (self as unknown as Worker).postMessage(out, [out]);
};
