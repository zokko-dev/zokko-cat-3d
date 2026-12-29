import './viewer/style.css';
import { Cat } from './cat/Cat';
import { CatModel } from './cat/CatModel';
import { CatViewer } from './viewer/CatViewer';
import { Panel, remembered } from './viewer/Panel';

declare global {
  interface Window {
    /** 自動の撮影と計測の入口 (tools/shoot.mjs, tools/measure.mjs) */
    kiji?: CatViewer;
  }
}

const query = new URLSearchParams(location.search);
const by = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const message = by('message'), progress = by<HTMLProgressElement>('progress');

function fail(text: string): void {
  document.body.dataset.state = 'failed';
  message.textContent = text;
  progress.hidden = true;
}

async function drawable(): Promise<boolean> {
  if (navigator.gpu && (await navigator.gpu.requestAdapter().catch(() => null))) return true;
  return !!document.createElement('canvas').getContext('webgl2');
}

async function presented(frames: number): Promise<void> {
  for (let i = 0; i < frames; i++) await new Promise((r) => requestAnimationFrame(r));
}

async function start(): Promise<void> {
  const bare = query.get('ui') === '0';
  document.body.classList.toggle('bare', bare);
  if (!(await drawable())) return fail('この画面には WebGPU か WebGL 2 が必要です。Chrome・Edge・Safari の新しい版で開くか、ブラウザーの設定でグラフィックの高速化（ハードウェア アクセラレーション）を有効にしてください。');
  const viewer = new CatViewer(by<HTMLCanvasElement>('view'), query.has('gl'));
  viewer.onLost = () => fail('画面の描画が途切れました。ページを開き直してください。何度も起きるときは、設定の「描画品質」を下げるか、ほかの重いアプリを閉じてください。');
  if (query.get('quality')) viewer.settings.quality = query.get('quality') as CatViewer['settings']['quality'];
  const tell = (ratio: number, what: string) => {
    progress.value = ratio;
    message.textContent = what;
  };
  await viewer.load(async (stage, renderer) => {
    const model = await CatModel.load('./cat/', renderer, (r) => tell(r * 0.8, '体と毛を読み込んでいます'));
    model.keyLight = viewer.light.key;
    tell(0.82, '動きを読み込んでいます');
    return Cat.create(model, stage, './cat/');
  }, tell);
  window.kiji = viewer;
  addEventListener('pagehide', (e) => !e.persisted && viewer.dispose());
  // 前に選んだ画風で始める。URL の指定と、撮影（t）が優先
  if (!query.has('style') && !query.has('t') && remembered() === 'paint') query.set('style', 'paint');
  if (query.get('style') === 'paint') viewer.onStyle = (r) => r !== null && tell(0.9 + 0.1 * r, '絵画調を読み込んでいます');
  await viewer.apply(query).catch((e: unknown) => { if (query.get('style') !== 'paint') throw e; console.error(e); query.delete('style'); return viewer.apply(query); });
  if (!bare) {
    viewer.hints = true;
    const panel = new Panel(by('ui'), viewer);
    viewer.onCommand = (c) => {
      if (c === 'style') return panel.setStyle(viewer.style === 'real' ? 'paint' : 'real');
      viewer.command(c);
      panel.refresh();
    };
    if (query.has('panel')) panel.toggle('settings', true);
  }
  if (!query.has('t')) {
    viewer.start();
    // 始めの 1 枚が画面に出るまで 1 秒ほどかかることがある。止まった画面を見せないよう、数枚出てから幕を外す（裏のタブでは描かれないので待ちすぎない）
    await Promise.race([presented(4), new Promise((r) => setTimeout(r, 4000))]);
  }
  document.body.dataset.state = 'ready';
}

start().catch((e: unknown) => {
  console.error(e);
  fail(`読み込めませんでした。ページを開き直しても同じときは、次の内容を開発者に伝えてください。${e instanceof Error ? e.message : String(e)}`);
});
