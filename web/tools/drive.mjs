// 人が遊ぶのと同じように、キーを押した通りに動かして、コマを並べる。時計は 1/60 秒の刻みで進めるので、毎回同じ結果になる。
//   node tools/drive.mjs 出力.jpg "0:+W 1.5:+Shift 3:-W 3:-Shift 3.4:Space" --t 0:5:0.25 [--size 350x240] [--cols 4] [--base "props=1&at=0,1,0"] [--view left] [--js "2:kiji.look({coat:'black'})"]
//   出力を .mp4 にすると、一覧ではなく動画にする（--t の刻みがコマの間隔。例 0:10:0.03333。ffmpeg が要る）
//   +キー で押したまま、-キー で離す、印なしは 1 度だけ押す。Digit や矢印ではなく、A-Z・Space・Shift・Ctrl。--log 1 で、足の滑りなどを数字で出す。
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { open, options, server, sheet } from './browser.mjs';

const { named, rest } = options(process.argv.slice(2)), [out, keys = ''] = rest;
const [width, height] = (named.size ?? '350x240').split('x').map(Number), [from, to, step] = (named.t ?? '0:4:0.25').split(':').map(Number);
const code = (k) => (/^[A-Z]$/.test(k) ? `Key${k}` : { Shift: 'ShiftLeft', Ctrl: 'ControlLeft' }[k] ?? k);
const cues = [
  ...keys.split(/\s+/).filter(Boolean).map((c) => {
    const [t, k] = c.split(':'), name = code(k.replace(/^[+-]/, ''));
    return { t: +t, down: k[0] !== '-' && name, up: k[0] !== '+' && name };
  }),
  ...(named.js ? [named.js].flat().map((c) => ({ t: parseFloat(c), js: c.slice(c.indexOf(':') + 1) })) : []),
];
const { url, close } = await server(named.url);
const { browser, page, log } = await open(url, { width, height, query: 'ui=0&t=0' });
const scene = { t: '0', quality: 'high', props: '1', view: named.view ?? 'whole', ...Object.fromEntries(new URLSearchParams(named.base ?? '')) };
await page.evaluate((q) => window.kiji.apply(new URLSearchParams(q)), scene);
await page.evaluate((list) => {
  kiji.cat.debug.paused = false;
  let now = 0;
  const press = (type, name) => name && dispatchEvent(new KeyboardEvent(type, { code: name, bubbles: true }));
  window.drive = async (until) => {
    const seen = { slip: 0, under: 0, float: 0, jerk: 0 };
    while (now < until - 1e-6) {
      for (const c of list.filter((x) => !x.done && x.t <= now + 1e-6)) {
        c.done = true;
        press('keydown', c.down);
        press('keyup', c.up);
        if (c.js) new Function(c.js)();
      }
      kiji.frame(1 / 60);
      now += 1 / 60;
      const d = kiji.cat.debug;
      for (const f of d.feet) if (f.planted) seen.slip = Math.max(seen.slip, f.slip);
    }
    const d = kiji.cat.debug, r = kiji.cat.model.skeleton.bones[0].matrixWorld.elements;
    await kiji.finished();
    return `${now.toFixed(2)} ${d.action}/${d.gait} ${d.speed.toFixed(2)}m/s (${r[12].toFixed(2)},${r[13].toFixed(2)},${r[14].toFixed(2)}) ${((Math.atan2(r[8], r[10]) * 180) / Math.PI).toFixed(0)}° 滑り${(seen.slip * 1000).toFixed(0)}`;
  };
}, cues);
const images = [], film = out.endsWith('.mp4');
mkdirSync(dirname(resolve(out)), { recursive: true });
const args = `-y -loglevel error -f image2pipe -c:v mjpeg -r ${(1 / step).toFixed(3)} -i - -c:v libx264 -crf 17 -pix_fmt yuv420p -movflags +faststart`.split(' ');
const video = film && spawn('ffmpeg', [...args, resolve(out)], { stdio: ['pipe', 'inherit', 'inherit'] });
let count = 0;
for (let i = 0; from + i * step <= to + 1e-6; i++, count++) {
  const name = await page.evaluate((x) => window.drive(x), from + i * step);
  if (named.log) console.log(name);
  if (!film) images.push({ png: await page.screenshot(), name });
  else if (!video.stdin.write(await page.screenshot({ type: 'jpeg', quality: 95 }))) await once(video.stdin, 'drain');
}
if (film) await (video.stdin.end(), once(video, 'close'));
else await sheet(browser, images, out, width, named.cols);
console.log(`${out}  ${count} 枚`, [...new Set(log)].slice(0, 8).join('\n'));
await browser.close();
await close();
