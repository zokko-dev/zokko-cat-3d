/**
 * ブラウザ（CatMaterials.ts の coatColor）と scripts/coat.py の band が、同じ毛に同じ色を出すかを確かめる。coat.py の式を変えたら流す。
 * 前もって npm run assets と npm run dev:render。  npm run check:coat [PROFILE_DIR]
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const want = new Float32Array(new Uint8Array(readFileSync(new URL('../.work/coat_check.bin', import.meta.url))).buffer), n = want.length / 3;
const dir = process.argv[2] ?? mkdtempSync(join(tmpdir(), 'kiji-'));
const browser = await chromium.launchPersistentContext(dir, { executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--enable-unsafe-webgpu', '--use-angle=metal'] });
try {
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:5291/dev/render.html?dpr=2');
  await page.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 60000 });
  const got = await page.evaluate((n) => (window as never as { coatColors(n: number): Promise<number[]> }).coatColors(n), n);
  const errors = Array.from(want, (v, i) => Math.abs(Math.sqrt(v) - got[i])).sort((a, b) => a - b), at = (q: number) => errors[Math.floor(q * (errors.length - 1))];
  console.log(`毛の色の差（√、0-1）: 中央 ${at(0.5).toFixed(4)}  95% ${at(0.95).toFixed(4)}  99% ${at(0.99).toFixed(4)}`);
  if (at(0.95) > 0.01) { console.log('coat.py の band が変わったようです。CatMaterials.ts の coatColor を合わせてください'); process.exitCode = 1; }
} finally {
  await browser.close();
  if (!process.argv[2]) rmSync(dir, { recursive: true, force: true });
}
