import { readFileSync } from 'node:fs';
import { PerspectiveCamera } from 'three';
import { expect, test, vi } from 'vitest';
import { loadMotion } from '../src/cat/CatAnimation.ts';
import { PausedFrame } from '../src/viewer/PausedFrame.ts';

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
