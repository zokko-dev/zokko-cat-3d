/** 動きのコマ並べを撮る。 node tools/motion.mjs 出力.png '{"cues":[[0,["move",0,1,0.55]]],"times":[2,2.1],"views":["side"]}' … （組を続けて何枚でも） */
import { chromium } from 'playwright-core';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(process.env.KIJI_TMP ?? tmpdir(), 'chrome-')),
  port = process.env.PORT ?? 5292;
const ctx = await chromium.launchPersistentContext(dir, {
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-webgpu', '--use-angle=metal'],
  viewport: { width: 1400, height: 900 },
});
const page = ctx.pages()[0] ?? (await ctx.newPage());
page.on('console', (m) => m.type() === 'error' && console.log('console', m.text()));
page.on('pageerror', (e) => console.log('error', e.stack ?? e.message));
const open = async () => {
  for (let k = 0; k < 5; k++) {
    await page.goto(`http://127.0.0.1:${port}/dev/motion.html`);
    if (await page.waitForFunction('window.ready', null, { timeout: 12000 }).catch(() => null)) return;
    await page.waitForTimeout(3000);
  }
  throw new Error('確認台が開けません');
};
await open();
const a = process.argv.slice(2);
for (let i = 0; i < a.length; i += 2) {
  // GPU が混んでいると描画の文脈が失われることがある。そのときは開き直して撮り直す
  for (let k = 0; k < 5 && !(await page.evaluate((s) => window.sheet(s), JSON.parse(a[i + 1]))); k++) {
    await page.waitForTimeout(2000);
    await open();
  }
  await page.locator('canvas').screenshot({ path: a[i], type: a[i].endsWith('jpg') ? 'jpeg' : 'png' });
}
await ctx.close();
