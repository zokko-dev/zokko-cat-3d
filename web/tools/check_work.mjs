// WebGPU で毛の作業用バッファと計算回数を確認する。実時間は measure.mjs で測る。
import assert from 'node:assert/strict';
import { open, options, server } from './browser.mjs';

const { named } = options(process.argv.slice(2));
const { url, close } = await server(named.url);
const { browser, page, log } = await open(url, { width: 820, height: 590, dpr: 2, query: 'ui=0&view=whole&clip=Walk&t=0&quality=medium' });
try {
  const result = await page.evaluate(async () => {
    const k = window.kiji, model = k.cat.model, renderer = k.renderer;
    if (k.backend !== 'WebGPU') throw new Error('毛の計測には WebGPU が必要です');
    const requests = () => performance.getEntriesByType('resource').filter((r) => r.name.endsWith('/fur.bin')).length;
    const medium = { requests: requests(), allocated: !!model.fur };
    await k.setQuality('high');
    await k.shot();
    const fur = model.fur;
    const bytes = () => [...fur.buffers, fur.seen.a, fur.points.a, fur.color.a, fur.lit.a].reduce((n, a) => n + a.array.byteLength, 0);
    const sample = () => ({ requests: requests(), bytes: bytes(), strands: model.stats().strands });
    const high = sample();
    const groups = new Uint32Array(await renderer.getArrayBufferAsync(fur.kernels.shade.dispatchSize));
    const shade = { threads: groups[0] * 64, points: fur.kernels.points.count * fur.u.K.value };

    // 動作を進めるための計算と、描くためだけの計算を分けて数える。
    const render = renderer.render.bind(renderer), compute = renderer.compute.bind(renderer);
    let steps = 0, points = 0, shadows = 0, renders = 0;
    renderer.compute = (nodes, ...args) => {
      for (const node of Array.isArray(nodes) ? nodes : [nodes]) {
        if (node === fur.kernels.spring) steps++;
        if (node === fur.kernels.points) points++;
      }
      return compute(nodes, ...args);
    };
    renderer.render = (scene, ...args) => {
      renders++;
      if (scene === fur.shadow.scene) shadows++;
      return render(scene, ...args);
    };
    await k.apply(new URLSearchParams('clip=Walk&t=1&view=whole'));
    const shot = { steps, points, shadows };
    k.orbit.snap();
    const frames = (n) => { for (let i = 0; i < n; i++) k.frame(1 / 60); };
    frames(6);
    steps = points = shadows = renders = 0;
    frames(60);
    const paused = { steps, points, shadows, renders };
    k.cat.debug.step(1);
    frames(1);
    const resumed = renders > 0 && points > 0;
    await k.setQuality('ultra');
    await k.shot();
    const ultra = sample();
    await k.setQuality('high');
    k.orbit.set('face');
    k.orbit.snap();
    await k.shot();
    const face = sample();
    k.orbit.set('whole');
    k.orbit.snap();
    await k.shot();
    return { medium, high, shade, ultra, face, whole: sample(), shot, paused, resumed };
  });
  console.log(result);
  assert.deepEqual(result.medium, { requests: 0, allocated: false });
  assert.equal(result.high.requests, 1);
  assert.equal(result.ultra.requests, 1);
  assert.ok(result.high.strands > 0 && result.ultra.strands > result.high.strands);
  assert.ok(result.high.bytes < 22e6 && result.ultra.bytes < 42e6);
  assert.ok(result.shade.threads > 0 && result.shade.threads < result.shade.points);
  assert.equal(result.high.strands, 200000);
  assert.deepEqual(result.face, result.high);
  assert.deepEqual(result.whole, result.high);
  assert.deepEqual(result.shot, { steps: 63, points: 3, shadows: 3 });
  assert.deepEqual(result.paused, { steps: 0, points: 0, shadows: 0, renders: 0 });
  assert.ok(result.resumed);
  assert.deepEqual(log, []);
} finally {
  await page.evaluate(() => window.kiji.dispose());
  await browser.close();
  await close();
}
