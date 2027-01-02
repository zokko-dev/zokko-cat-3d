// 場面の一覧を撮って、1 枚の一覧画像にまとめる。
//   node tools/shoot.mjs 出力.png [--size 480x360] [--cols 4] [--base 共通の指定] [--each フォルダ] 場面 [場面 …]
//   場面は URL の問い合わせと同じ書き方。style, clip, view, t, coat, time, light, emotion, quality は , で並べると総当たりになり、t は 始め:終わり:刻み でも書ける。
//   例: node tools/shoot.mjs preview/walk.png --cols 4 "clip=Walk&view=left&t=2:3:0.125"
//       node tools/shoot.mjs preview/all.jpg "t=1&view=front,left,back,top&coat=kijishiro,black"
//   使える項目は src/viewer/CatViewer.ts の apply を参照。既定は置き物なし・画面の部品なし・画質 high。
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { open, options, server, sheet } from './browser.mjs';

const { named, rest } = options(process.argv.slice(2));
const [out, ...scenes] = rest;
if (!out || !scenes.length) {
  console.error('使い方: node tools/shoot.mjs 出力.png [--size 480x360] [--cols 4] [--base "…"] "clip=Walk&view=left&t=2:3:0.125" …');
  process.exit(2);
}
const [width, height] = (named.size ?? '480x360').split('x').map(Number);
const LISTS = ['style', 'clip', 'view', 't', 'coat', 'time', 'light', 'emotion', 'quality'];

const range = (v) => {
  const [a, b, step] = v.split(':').map(Number);
  return step ? Array.from({ length: Math.floor((b - a) / step + 1e-6) + 1 }, (_, i) => String(+(a + i * step).toFixed(4))) : [v];
};
const shots = scenes.flatMap((scene) => {
  const base = new URLSearchParams(scene);
  if (!base.has('t')) base.set('t', '1');
  return LISTS.filter((k) => base.has(k)).reduce((all, k) => {
    const values = base.get(k).split(',').flatMap((v) => (k === 't' ? range(v) : [v]));
    return all.flatMap((q) => values.map((v) => {
      const p = new URLSearchParams(q);
      p.set(k, v);
      return p;
    }));
  }, [base]);
});

const start = performance.now(), { url, close } = await server(named.url);
// 始めの値。場面ごとに毎回すべて指定するので、前の場面の設定は残らない
const base = { style: 'real', props: '0', quality: 'high', coat: 'kijishiro', pattern: '1', density: '1', build: '.5', kitten: '0', eye: 'amber', pupil: 'auto', pupilbase: '0.45', emotion: 'calm', time: 'studio', light: 'soft', turn: '0', bright: '1', debug: '', view: 'whole', clip: 'Idle', ...Object.fromEntries(new URLSearchParams(named.base ?? '')) };
const { browser, page, log } = await open(url, { width, height, query: `ui=0&t=0&quality=${shots[0].get('quality') ?? base.quality}${base.gl ? '&gl=1' : ''}` });
const ready = performance.now(), images = [];
if (named.each) mkdirSync(named.each, { recursive: true });
for (const [i, shot] of shots.entries()) {
  const all = { ...base, ...Object.fromEntries(shot) };
  all.fur ??= all.coat === 'mainecoon' ? '3.8' : '1';
  const q = new URLSearchParams(all).toString();
  await page.evaluate((s) => window.kiji.apply(new URLSearchParams(s)), q).catch((e) => log.push(`${shot}: ${e.message.slice(0, 600)}`));
  const png = await page.screenshot();
  images.push({ png, name: decodeURIComponent(shot.toString()).replaceAll('&', '  ') });
  if (named.each) writeFileSync(join(named.each, `${String(i).padStart(3, '0')}.png`), png);
}

mkdirSync(dirname(resolve(out)), { recursive: true });
await sheet(browser, images, out, width, named.cols);
console.log(`${out}  ${images.length} 枚  用意 ${((ready - start) / 1000).toFixed(1)} 秒  撮影 ${((performance.now() - ready) / 1000).toFixed(1)} 秒`);
if (log.length) console.log([...new Set(log)].slice(0, 12).join('\n'));
await browser.close();
await close();
