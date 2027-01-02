import { readFileSync } from 'node:fs';
import { BufferGeometry, Color, Group, InstancedBufferGeometry, MeshBasicMaterial, PerspectiveCamera, Scene, Skeleton } from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import { expect, test, vi } from 'vitest';
import { loadMotion } from '../src/cat/CatAnimation.ts';
import { loadAssets, loadBody } from '../src/cat/CatAssets.ts';
import { attr, precompile, setCorrections, skinFor } from '../src/cat/CatGeometry.ts';
import { PausedFrame } from '../src/viewer/PausedFrame.ts';

test('絵画調の体は写実専用の素材を読まず、写実に切り替えても読み直さない', async () => {
  const base = '/shared-body/';
  const get = vi.fn(async (url: string) => new Response(readFileSync(new URL(`../public/cat/${url.slice(base.length)}`, import.meta.url))));
  vi.stubGlobal('fetch', get);
  vi.stubGlobal('createImageBitmap', async () => ({}));
  const renderer = {};
  try {
    const body = await loadBody(base, renderer);
    const files = () => get.mock.calls.map(([url]) => url.slice(base.length));
    expect(files().sort()).toEqual(['coat.json', 'coat1.avif', 'coat2.avif', 'mesh.bin', 'mesh.json', 'skeleton.json']);
    const real = await loadAssets(base, renderer, undefined, 'bald');
    expect(real.mesh).toBe(body.mesh);
    expect(real.textures.coat1).toBe(body.textures.coat1);
    expect(real.textures.coat1.generateMipmaps).toBe(false);
    expect(real.textures.skin.generateMipmaps).toBe(true);
    expect(files()).toContain('skin.avif');
    expect(files()).not.toContain('fur.bin');
    expect(new Set(files()).size).toBe(files().length);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('絵は GPU へ送ったら手放す。描画を作り直したときは、絵だけを読み直し、形は使い回す', async () => {
  const base = '/released/', open: { width: number; height: number; close: () => void }[] = [];
  const get = vi.fn(async (url: string) => new Response(readFileSync(new URL(`../public/cat/${url.slice(base.length)}`, import.meta.url))));
  vi.stubGlobal('fetch', get);
  vi.stubGlobal('createImageBitmap', async () => {
    const b = { width: 2048, height: 1024, close: () => void open.splice(open.indexOf(b), 1) };
    open.push(b);
    return b;
  });
  try {
    const [first, second] = [{}, {}], a = await loadAssets(base, first, undefined, 'bald'), textures = Object.values(a.textures);
    expect(open).toHaveLength(textures.length);
    for (const t of textures) t.onUpdate!(t); // three が、送り終えたときに 1 度だけ呼ぶ
    expect(open).toHaveLength(0);
    for (const t of textures) {
      expect(t.onUpdate).toBeNull();
      expect(t.image).toEqual({ width: 2048, height: 1024 });
    }
    expect(await loadAssets(base, first, undefined, 'bald')).toBe(a);
    get.mockClear();
    const b = await loadAssets(base, second, undefined, 'bald');
    expect(b.mesh).toBe(a.mesh);
    expect(b.skeleton).toBe(a.skeleton);
    expect(open).toHaveLength(textures.length);
    expect(get.mock.calls.every(([url]) => url.endsWith('.avif'))).toBe(true);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('頂点補正は体と毛の層で 1 回だけ。別の猫や元の位置には影響しない', () => {
  const g = new BufferGeometry(), rest = attr(new Float32Array([1, 2, 3, 4, 5, 6, 1, 2, 3]), 3);
  g.setAttribute('position', rest).setIndex([0, 1, 2]);
  setCorrections(g, 2, new Uint32Array([0, 2, 2]), new Int16Array([0, 2, 0, -2, 1, 0, 4, 0]), 0.5, new Uint32Array([0, 1, 0]));
  const shell = new InstancedBufferGeometry().setAttribute('position', rest);
  const weights = [1, 0.5], a = skinFor(new Skeleton(), weights), b = skinFor(new Skeleton(), [0, 0]);
  const m = new MeshBasicMaterial(), body = a.skin(g, m), layer = a.skin(shell, m), other = b.skin(g, m);
  const p = body.geometry.attributes.position;
  expect(layer.geometry.attributes.position).toBe(p);
  expect(other.geometry.attributes.position).not.toBe(p);
  (body.onBeforeShadow as () => void)();
  expect([...p.array]).toEqual([2, 3, 2, 4, 5, 6, 2, 3, 2]);
  (layer.onBeforeRender as () => void)();
  expect(p).toHaveProperty('version', 1);
  expect(other.geometry.attributes.position.array).toEqual(rest.array);
  weights.fill(0);
  (body.onBeforeRender as () => void)();
  expect(p.array).toEqual(rest.array);
  a.dispose();
  expect(other.geometry.index).toBe(g.index);
  b.dispose();
});

test('一時停止中は影が落ち着いたら止まり、コマ送り・移動・ズーム・設定変更で再開する', () => {
  const camera = new PerspectiveCamera(), paused = new PausedFrame();
  const check = (revision: number) => {
    expect(Array.from({ length: 5 }, () => paused.needsDraw(camera, revision))).toEqual([true, true, true, false, false]);
  };
  check(0);
  check(1);
  camera.position.x = 1;
  camera.updateMatrixWorld();
  check(1);
  camera.zoom = 2;
  camera.updateProjectionMatrix();
  check(1);
  paused.invalidate();
  check(1);
});

test('2 匹の動きはまとめて読み、失敗したときだけ取り直す', async () => {
  const get = vi.fn(async (url: string) => new Response(readFileSync(new URL(`../public/cat/${url.split('/').pop()}`, import.meta.url))));
  get.mockResolvedValueOnce(new Response(null, { status: 503 }));
  vi.stubGlobal('fetch', get);
  try {
    const base = '/shared-motion/';
    await expect(loadMotion(base)).rejects.toThrow('503');
    const [first, second] = await Promise.all([loadMotion(base), loadMotion(base)]);
    expect(first.clips.size).toBeGreaterThan(0);
    expect(first).toBe(second);
    expect(await loadMotion(base)).toBe(first);
    expect(get).toHaveBeenCalledTimes(4);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('材質を先に作るときは背景を含めず、頼んだ後は元に戻す（含めると、WebGL 2 で読み込みが終わらないことがある）', async () => {
  const scene = Object.assign(new Scene(), { backgroundNode: { isNode: true } }), color = (scene.background = new Color()), { backgroundNode } = scene, seen: unknown[] = [];
  const renderer = { compileAsync: async () => void seen.push(scene.background, scene.backgroundNode) } as unknown as WebGPURenderer;
  const job = precompile(renderer, new Group(), new PerspectiveCamera(), scene);
  expect(seen).toEqual([null, null]);
  expect(scene.background).toBe(color);
  expect(scene.backgroundNode).toBe(backgroundNode);
  await job;
});
