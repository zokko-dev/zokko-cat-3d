// 画質ごとの 1 枚あたりの時間と、長く動かした時のメモリを測る。
//   node tools/measure.mjs [--size 1440x860] [--dpr 2] [--clip Walk] [--quality ultra,high,medium,low] [--view whole] [--soak 秒]
import { open, options, server } from './browser.mjs';

const { named } = options(process.argv.slice(2));
const [width, height] = (named.size ?? '1440x860').split('x').map(Number), dpr = Number(named.dpr ?? 2);
const { url, close } = await server(named.url);
const { browser, page, log } = await open(url, { width, height, dpr, query: `ui=0&clip=${named.clip ?? 'Walk'}&view=${named.view ?? 'whole'}${named.query ? `&${named.query}` : ''}` });
const f = (x, w = 7) => (x === null ? 'なし' : x.toFixed(2)).padStart(w);
console.log(`${width}x${height} 画素比 ${dpr}  ${await page.evaluate(() => window.kiji.backend)}  （ミリ秒。16.7 以下で毎秒 60 枚）`);
console.log('画質        合計     p95     CPU     GPU   Draw Call   ポリゴン      毛');
for (const q of (named.quality ?? 'ultra,high,medium,low').split(',')) {
  const r = await page.evaluate(async (q) => {
    const k = window.kiji;
    await k.setQuality(q);
    await k.measure(20);
    return { ...(await k.measure(120)), hair: k.cat.model.stats().strands };
  }, q);
  console.log(`${q.padEnd(7)} ${f(r.total)} ${f(r.p95)} ${f(r.cpu)} ${f(r.gpu)}   ${String(r.calls).padStart(9)} ${r.triangles.toLocaleString().padStart(10)} ${r.hair.toLocaleString().padStart(7)}`);
}

if (named.soak) {
  // 柄・画質・光・動作を替え続け、増え続ける物がないかを見る
  const read = async () => {
    await page.requestGC?.();
    return page.evaluate(() => window.kiji.memory());
  };
  const cycle = (i) => page.evaluate(async (i) => {
    const k = window.kiji, at = (a, n = 1) => a[Math.floor(i / n) % a.length];
    k.look({ coat: at(['kijishiro', 'black', 'mike', 'white']), furLength: at([1, 3.8], 2) });
    await k.setQuality(at(['high', 'medium', 'low', 'ultra']));
    k.setLight({ time: at(['studio', 'evening', 'noon', 'night']) });
    k.cat.play(at(['Walk', 'Sit', 'Run', 'Idle', 'Groom']));
    k.setProps(i % 2 === 0);
    await new Promise((r) => setTimeout(r, 900));
  }, i);
  for (let i = 0; i < 8; i++) await cycle(i);
  console.log('始め', JSON.stringify(await read()));
  const end = Date.now() + Number(named.soak) * 1000;
  for (let i = 0; Date.now() < end; i++) await cycle(i);
  await cycle(7);
  console.log('終わり', JSON.stringify(await read()));
}
if (log.length) console.log([...new Set(log)].slice(0, 12).join('\n'));
await page.evaluate(() => window.kiji.dispose());
await browser.close();
await close();
