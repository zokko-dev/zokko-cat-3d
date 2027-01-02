// 同じ初期状態からの時間・メモリを測る。例: node tools/profile.mjs --query style=paint
import { open, options, server } from './browser.mjs';

// 描画開始前に WebGPU の確保と明示的な破棄を数える。実際の VRAM 量ではなく、このアプリが要求したサイズの概算。
// 圧縮・アラインメント・暗黙の GC は考慮せず、depth24plus は 4 バイトとする。
function countResources() {
  if (!window.GPUDevice) return;
  const sizes = new WeakMap(), bytes = { buffers: 0, textures: 0, transient: 0 };
  const pixel = { r8unorm: 1, rg8unorm: 2, r16float: 2, depth16unorm: 2, rgba16float: 8, rgba32float: 16, rgba32uint: 16 };
  for (const [method, type] of [['createTexture', GPUTexture], ['createBuffer', GPUBuffer]]) {
    const create = GPUDevice.prototype[method], destroy = type.prototype.destroy;
    GPUDevice.prototype[method] = function (desc) {
      const b = create.call(this, desc);
      let kind = 'buffers', size = b.size;
      if (type === GPUTexture) {
        kind = b.usage & GPUTextureUsage.TRANSIENT_ATTACHMENT ? 'transient' : 'textures';
        size = 0;
        for (let i = 0; i < b.mipLevelCount; i++) {
          size += Math.max(1, b.width >> i) * Math.max(1, b.height >> i) * b.depthOrArrayLayers * b.sampleCount * (pixel[b.format] ?? 4);
        }
      }
      bytes[kind] += size;
      sizes.set(b, { kind, size });
      return b;
    };
    type.prototype.destroy = function () {
      const entry = sizes.get(this);
      if (entry) { bytes[entry.kind] -= entry.size; sizes.delete(this); }
      return destroy.call(this);
    };
  }
  window.gpuBytes = bytes;
}

const { named } = options(process.argv.slice(2));
const [width, height] = (named.size ?? '1440x860').split('x').map(Number), dpr = Number(named.dpr ?? 2);
const params = new URLSearchParams('ui=0&quality=high&clip=Walk&view=whole&t=1');
for (const [k, v] of new URLSearchParams(named.query)) params.set(k, v);
const query = params.toString(), { url, close } = await server(named.url);
const { browser, page, log } = await open(url, { width, height, dpr, query, initScript: countResources });
try {
  await page.requestGC();
  const start = await page.evaluate(() => {
    const k = window.kiji;
    if (k.backend !== 'WebGPU') throw new Error('WebGPU が必要です');
    const { buffers, textures, transient } = window.gpuBytes;
    return { width: k.canvas.width, height: k.canvas.height, heapMB: k.memory().heapMB, buffers, textures, transient, strands: k.cat.model.stats().strands };
  });
  console.log({ query, ...start });
  const rows = await page.evaluate(async (query) => {
    const k = window.kiji, samples = [];
    k.cat.debug.paused = false;
    await k.measure(20);
    for (let i = 0; i < 3; i++) {
      await k.apply(new URLSearchParams(query));
      k.cat.debug.paused = false;
      samples.push(await k.measure(120));
    }
    return samples;
  }, query);
  console.table(rows);
  if (log.length) throw new Error([...new Set(log)].slice(0, 5).join('\n'));
} finally {
  await page.evaluate(() => window.kiji?.dispose()).catch(() => {});
  await browser.close();
  await close();
}
