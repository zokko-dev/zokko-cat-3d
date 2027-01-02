// 撮影と計測で共通の、ブラウザーの用意。入っている Google Chrome を画面なし・使い捨てのプロファイルで動かす。
import { chromium } from 'playwright-core';

const FLAGS = ['--enable-unsafe-webgpu', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--enable-precise-memory-info', '--enable-webgpu-developer-features', '--disable-gpu-vsync', '--disable-frame-rate-limit'];

/** 開発サーバーの場所。動いていなければ、検査用の番号で一時的に立てる */
export async function server(url = process.env.KIJI_URL ?? 'http://127.0.0.1:5293/') {
  if (await fetch(url).then((r) => r.ok, () => false)) return { url, close: async () => {} };
  const { createServer } = await import('vite');
  const s = await createServer({ root: new URL('..', import.meta.url).pathname, cacheDir: 'node_modules/.vite-check', server: { port: 5294, strictPort: true }, logLevel: 'error' });
  await s.listen();
  return { url: 'http://127.0.0.1:5294/', close: () => s.close() };
}

/** ビューワーを開いて、始められる所まで待つ。戻り値の log は、出たエラーと警告 */
export async function open(url, { width = 480, height = 360, dpr = 1, query = '', touch = false, initScript } = {}) {
  const browser = await chromium.launch({ channel: process.env.KIJI_BROWSER ?? 'chrome', args: FLAGS });
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: dpr, hasTouch: touch, isMobile: touch });
  const log = [];
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && log.push(m.text().slice(0, 1500)));
  page.on('pageerror', (e) => log.push(`例外 ${e.stack ?? e.message}`.slice(0, 1500)));
  page.on('response', (r) => r.status() >= 400 && log.push(`${r.status()} ${r.url()}`));
  // 撮影中の Vite の自動リロードを防ぐ
  await page.routeWebSocket(/./, () => {});
  if (initScript) await page.addInitScript(initScript);
  await page.goto(`${url}?${query}`);
  await page.waitForFunction(() => document.body.dataset.state !== 'loading', null, { timeout: 90000 }).catch(() => log.push('読み込みが 90 秒で終わらない'));
  const state = await page.evaluate(() => document.body.dataset.state);
  if (state !== 'ready') {
    log.push(await page.locator('#message').innerText());
    console.error([...new Set(log)].join('\n'));
    await browser.close();
    process.exit(1);
  }
  return { browser, page, log };
}

/** サーバーの用意からビューワーを開くまで。at はサーバーの場所（省けば server の既定）。close は、GPU の資源・ブラウザー・立てたサーバーをまとめて片付ける */
export async function visit(at, options) {
  const { url, close: stop } = await server(at), view = await open(url, options);
  const close = async () => {
    await view.page.evaluate(() => window.kiji?.dispose()).catch(() => {});
    await view.browser.close();
    await stop();
  };
  return { ...view, close };
}

/** --name 値 と、それ以外に分ける */
export function options(argv) {
  const named = {}, rest = [];
  for (let i = 0; i < argv.length; i++) argv[i].startsWith('--') ? (named[argv[i].slice(2)] = argv[++i]) : rest.push(argv[i]);
  return { named, rest };
}

/** 撮った絵 {png, name}[] を、幅 1400px までの 1 枚の一覧にする。組み版もブラウザーに任せる */
export async function sheet(browser, images, path, width, columns = Math.max(1, Math.floor(1400 / width))) {
  const cols = Math.min(Number(columns), images.length), w = Math.min(width, Math.floor(1400 / cols));
  const page = await browser.newPage({ viewport: { width: w * cols, height: 100 } });
  await page.setContent(`<style>body{margin:0;display:grid;grid-template-columns:repeat(${cols},${w}px);background:#fff;font:11px/16px system-ui}figure{margin:0}img{display:block;width:${w}px}figcaption{padding:0 4px;overflow:hidden;white-space:nowrap}</style>${images.map((m) => `<figure><img src="data:image/png;base64,${m.png.toString('base64')}"><figcaption></figcaption></figure>`).join('')}`);
  await page.evaluate((names) => document.querySelectorAll('figcaption').forEach((c, i) => (c.textContent = names[i])), images.map((m) => m.name));
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
  await page.screenshot({ path, fullPage: true, ...(/\.jpe?g$/.test(path) ? { type: 'jpeg', quality: 90 } : {}) });
}
