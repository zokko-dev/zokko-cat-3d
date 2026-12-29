/**
 * 描画の確認用の撮影。開発サーバー（5291）の dev/render.html を Chrome で開き、指定の絵を保存する。
 * node tools/shoot_render.ts OUT_DIR PROFILE_DIR '{"name":{"view":"side","coat":"mike"}, …}' [幅x高さ] [dpr] [measure|webgl]
 */
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const [out, profile, list, size = '900x640', dpr = '1', mode = ''] = process.argv.slice(2);
const [width, height] = size.split('x').map(Number);
mkdirSync(out, { recursive: true });
const browser = await chromium.launchPersistentContext(profile, {
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, viewport: { width, height }, deviceScaleFactor: Number(dpr),
  args: ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-webgpu-developer-features', '--disable-gpu-vsync', '--disable-frame-rate-limit'],
});
const page = await browser.newPage(), seen = new Set<string>();
const say = (s: string) => { if (!seen.has(s) && seen.size < 12) { seen.add(s); console.log(s.slice(0, 1500)); } };
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') say(`[${m.type()}] ${m.text()}`); });
page.on('pageerror', (e) => say(`[例外] ${e.stack ?? e.message}`));
await page.goto(`http://127.0.0.1:5291/dev/render.html?dpr=${dpr}${mode === 'webgl' ? '&webgl' : ''}`);
const start = Date.now();
await page.waitForFunction(() => document.body.dataset.ready === '1', null, { timeout: 40000 }).catch(async () => { say('準備が終わりません'); await browser.close(); process.exit(1); });
console.log('準備', Date.now() - start, 'ms');
for (const [name, s] of Object.entries(JSON.parse(list) as Record<string, object>)) {
  const r = await page.evaluate(([shot, fn]) => (window as never as Record<string, (s: object) => Promise<object>>)[fn as string](shot as object), [s, mode === 'measure' ? 'measure' : 'shot'] as const);
  if (mode !== 'measure') await page.screenshot({ path: `${out}/${name}.png` });
  console.log(name, JSON.stringify(r));
}
await browser.close();
