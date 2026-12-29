/** 画風の切り替え：素材を読めなかったときの知らせが、残りの素材の進み具合で上書きされないか */
import { expect, test, vi } from 'vitest';

vi.stubGlobal('document', { addEventListener() {}, removeEventListener() {} });
const { CatViewer } = await import('../src/viewer/CatViewer.ts');

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

const cat = (looks: string[], prepare: (style: string) => Promise<void>) => ({ model: { setLook: (l: { style: string }) => looks.push(l.style), prepare } });

test('絵画調を読めなかったら写実へ戻り、あとから届く進み具合は捨てる。もう一度選べば読める', async () => {
  const seen: (number | null)[] = [], looks: string[] = [];
  let progress: (r: number) => void = () => {}, fail = true;
  const viewer = Object.assign(Object.create(CatViewer.prototype) as object, {
    style_: 'real', drawn: 'real', ready: new Set(['real']), painting: Promise.resolve({}), paint: null, renderer: {}, debug: { on: {} }, onStyle: (r: number | null) => seen.push(r),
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

test('軽量で始めて写実を読めなかったら軽量へ戻る。読む間に別の画風を選んだら、そちらで描く', async () => {
  const looks: string[] = [], wait: Record<string, { done: () => void; fail: () => void }> = {};
  const viewer = Object.assign(Object.create(CatViewer.prototype) as object, {
    style_: 'lite', drawn: 'lite', ready: new Set(['lite']), painting: Promise.resolve({}), paint: null, renderer: {}, debug: { on: {} }, onStyle: null,
    cat: cat(looks, (style) => new Promise((done, fail) => (wait[style] = { done, fail: () => fail(new Error('読めない')) }))),
  }) as unknown as InstanceType<typeof CatViewer>;

  const first = viewer.setStyle('real');
  wait.real.fail();
  await expect(first).rejects.toThrow('読めない');
  expect(viewer.style).toBe('lite');
  expect(looks).toEqual([]);

  const real = viewer.setStyle('real'), paint = viewer.setStyle('paint');
  wait.real.done();
  await real;
  expect(looks).toEqual([]);                                                                        // 先に写実が届いても、最後に選んだ絵画調を待つ
  wait.paint.done();
  await paint;
  expect(looks).toEqual(['paint']);
  expect(viewer.nextStyle).toBe('lite');
});

test('前に選んだ画風が読めなくても、後から選んだ画風は取り消さない', async () => {
  const looks: string[] = [], wait: Record<string, { done: () => void; fail: () => void }> = {};
  const viewer = Object.assign(Object.create(CatViewer.prototype) as object, {
    style_: 'real', drawn: 'real', ready: new Set(['real']), painting: Promise.resolve({}), paint: null, renderer: {}, debug: { on: {} }, onStyle: null,
    cat: cat(looks, (style) => new Promise((done, fail) => (wait[style] = { done, fail: () => fail(new Error('読めない')) }))),
  }) as unknown as InstanceType<typeof CatViewer>;
  const lite = viewer.setStyle('lite'), paint = viewer.setStyle('paint');
  wait.lite.fail();
  await expect(lite).rejects.toThrow('読めない');
  expect(viewer.style).toBe('paint');
  wait.paint.done();
  await paint;
  expect(looks).toEqual(['paint']);
});
