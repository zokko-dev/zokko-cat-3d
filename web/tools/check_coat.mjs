// npm run assets が保存した Python の毛色と、WebGPU で計算した毛色を比べる。
import { existsSync, readFileSync } from 'node:fs';
import { open, server } from './browser.mjs';

const file = new URL('../.work/coat_check.bin', import.meta.url);
if (!existsSync(file)) throw new Error('比較用の毛色データがありません。先に npm run assets を実行してください');
const want = new Float32Array(new Uint8Array(readFileSync(file)).buffer);
const { url, close } = await server();
const { browser, page } = await open(url, { query: 'ui=0&style=real&quality=high&view=face&t=0' });
try {
  const got = await page.evaluate(async (n) => {
    const { cat, renderer } = window.kiji, fur = cat.model.fur;
    if (!fur) throw new Error('毛色の検査には WebGPU と写実の毛の素材が必要です');
    // Python と同じく 1 本 8 点で、色の平均化と赤みの補正をかける前に比較する。
    const count = n / 8;
    if (!Number.isInteger(count) || count <= 0 || count > fur.available || n > fur.color.a.count) throw new Error('毛色の標本数が不正です');
    fur.u.K.value = 8;
    fur.u.soft.value = 0;
    fur.u.rust.value = 1;
    fur.kernels.color.count = count;
    renderer.compute(fur.kernels.color);
    const bytes = new Uint8Array(await renderer.getArrayBufferAsync(fur.color.a, null, 0, n * 4));
    return Array.from({ length: n * 3 }, (_, i) => bytes[Math.floor(i / 3) * 4 + (i % 3)] / 255);
  }, want.length / 3);
  const errors = Array.from(want, (v, i) => Math.abs(Math.sqrt(v) - got[i])).sort((a, b) => a - b);
  const at = (q) => errors[Math.floor(q * (errors.length - 1))];
  console.log(`毛の色の差（√、0-1）: 中央 ${at(0.5).toFixed(4)}  95% ${at(0.95).toFixed(4)}  99% ${at(0.99).toFixed(4)}`);
  if (at(0.95) > 0.01) throw new Error('coat.py の band と CatMaterials.ts の coatColor を照合してください');
} finally {
  await page.evaluate(() => window.kiji.dispose());
  await browser.close();
  await close();
}
