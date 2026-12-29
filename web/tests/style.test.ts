/** 画風の切り替え：素材を読めなかったときの知らせが、残りの素材の進み具合で上書きされないか */
import { expect, test, vi } from 'vitest';

vi.stubGlobal('document', { addEventListener() {}, removeEventListener() {} });
const { CatViewer } = await import('../src/viewer/CatViewer.ts');

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

test('絵画調を読めなかったら写実へ戻り、あとから届く進み具合は捨てる。もう一度選べば読める', async () => {
  const seen: (number | null)[] = [], looks: string[] = [];
  let progress: (r: number) => void = () => {}, fail = true;
  const viewer = Object.assign(Object.create(CatViewer.prototype) as object, {
    style_: 'real', ready: false, painting: Promise.resolve({}), paint: null, renderer: {}, debug: { on: {} }, onStyle: (r: number | null) => seen.push(r),
    cat: { model: { setLook: (l: { style: string }) => looks.push(l.style), prepare: async (_: string, on: (r: number) => void) => { progress = on; on(0.4); await tick(); if (fail) throw new Error('読めない'); on(1); } } },
  }) as unknown as InstanceType<typeof CatViewer>;

  await expect(viewer.setStyle('paint')).rejects.toThrow('読めない');
  expect(viewer.style).toBe('real');
  expect(seen).toEqual([0, 0.4, null]);
  progress(0.89);                                                                                   // 失敗のあとに届いた、残りの素材の分
  expect(seen).toEqual([0, 0.4, null]);

  fail = false;
  await viewer.setStyle('paint');
  expect(seen.slice(3)).toEqual([0, 0.4, 1, null]);
  expect(viewer.style).toBe('paint');
  expect(looks).toEqual(['paint']);
});
