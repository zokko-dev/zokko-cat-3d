# Zokko Cat 3D ブラウザ版

[デモを開く](https://zokko-dev.github.io/zokko-cat-3d/?lang=ja) ・ [操作一覧](../README.ja.md#ブラウザで試す) ・ [モデルの制作手順](../docs/pipeline.md)

## 手元で動かす

Node.js 24 を推奨します。必要な素材は `public/cat/` に含まれています。

```sh
cd web
npm ci
npm run dev  # http://127.0.0.1:5293/
```

`npm run build` で型を検査し、静的配信用のファイルを `dist/` に出力します。`npm run preview` でビルド結果を確認できます。

## 操作と表示

- **ジャンプ**　Space を長押しして移動キーで向きを決め、離すと跳びます。溜めは 0.9 秒で最大になります。着地点に輪と点が出たらひと跳びで、割れた輪が出たら前足を掛けてよじ登ります。Shift で溜めを解除できます。
- **空中での立ち直り**　平らな場所で J を押すと、真上で逆さになり、頭・胸・腰の順に体を返して前足から着地します。高い台から跳び降りるときは、高さに応じて自動で身をひねります。[逆さからの着地を0.25倍速で見る](http://localhost:5293/?lang=ja&clip=Righting&speed=0.25&yaw=53) ／ [175 cm の台から降りる](http://localhost:5293/?lang=ja&at=0,3.2,180&clip=Jump&speed=0.35&yaw=48)
- **ブロック階段と動く箱**　K で[階段の下](http://localhost:5293/?lang=ja&stairs=1)に移動します。Space を短く押し、着地してから次の段へ跳びます。5 回で高さ 2.35 m の最上段に着きます。L で[最上段から試す](http://localhost:5293/?lang=ja&push=1)こともできます。待つと段ボール箱が横から押してきます。縁から落ちた猫は身をひねり、四つ足で着地します。タッチ操作では「設定」の「動き」から開始位置を選べます。
- **視点**　V で切り替え、ドラッグで回転、ホイールで拡大・縮小、右ドラッグで平行移動します。クリックで猫の視線を向け、右クリックで物音に反応させます。音声は再生しません。
- **タッチ操作**　左下のパッドで移動し、右下のボタンで動作を選びます。スワイプで視点を回し、ピンチで拡大・縮小します。
- **ゲームパッド**　左スティックで移動、右スティックで視点、A でジャンプ、X で猫パンチ、RT で走り、LT で忍び歩きです。Ctrl + W でタブが閉じる環境では、前方への忍び歩きに LT を使えます。
- **設定**　毛色・体格・目・感情・光・時間帯・描画品質を調整できます。「確認」では骨や接地点を表示し、一時停止やコマ送りができます。

画風は B キーか「設定」で切り替えます。スマートフォンの初期設定は軽量です。画風と言語の選択はブラウザに保存され、URL に指定があればそちらを優先します。

| URL | 画風 | 描画方法 |
|---|---|---|
| `?style=real` | 写実 | WebGPU の「高」「撮影用」では近くの毛を 1 本ずつ描画。WebGL 2 では毛の層を使用 |
| `?style=paint` | 絵画調 | 手描き風のテクスチャと葉の形の毛束 |
| `?style=lite` | 軽量 | 毛をテクスチャに焼き込んだ軽量メッシュ |

どの画風でも同じ骨格と動きを使います。絵画調と軽量では、風や逆立ちによる毛の動きはありません。`?gl` で WebGL 2 を試せます。言語は `?lang=ja` などで指定できます。翻訳と登録先は [src/viewer/i18n/](src/viewer/i18n/) にあります。

写実の「高」では標準の密度で全身約 20 万本、「撮影用」では約 28 万本を目安に描きます。画面に映る毛を選び、その毛の点数に合わせて陰影を計算します。

## ゲームへの組み込み

1. [src/cat/](src/cat/) と `public/cat/` をプロジェクトの同じ位置にコピーします。ビューアーの `src/viewer/` は不要です。
2. `npm install three@0.188.0` で Three.js を入れます。TypeScript の型定義には `@types/three@0.188.0` を使います。
3. Vite など、Web Worker を扱えるビルドツールを使います。TypeScript の設定は [tsconfig.json](tsconfig.json) を参照してください。

以下は `src/main.ts` で高さ 0 の床を想定して猫を表示する例です。描画には WebGL 2 の場合も `WebGPURenderer` を使います。

```ts
import * as THREE from 'three/webgpu';
import { Cat } from './cat/Cat';
import { CatModel } from './cat/CatModel';
import type { World } from './cat/types';

const renderer = new THREE.WebGPURenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
document.body.append(renderer.domElement);
await renderer.init();

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.02, 50);
camera.position.set(0.8, 0.4, 1.2);
camera.lookAt(0, 0.15, 0);
camera.updateMatrixWorld();

const sun = new THREE.DirectionalLight(0xfff1dd, 3);
sun.position.set(1.5, 3, 2);
sun.castShadow = true;
scene.add(sun, new THREE.HemisphereLight(0xdfeaf5, 0x8b8272, 2));

const world: World = {
  ground(_x, _z, fromY, out) {
    if (fromY < 0) return false;
    Object.assign(out, { y: 0, nx: 0, ny: 1, nz: 0, surface: 'floor' });
    return true;
  },
  collide: () => false,
  spots: [],
  lux: () => 5000,
  viewer: camera.position,
};

const model = await CatModel.load('./cat/', renderer);
model.keyLight = sun;
const cat = await Cat.create(model, world, './cat/');
scene.add(model.group);
await model.compile();
cat.sit();

let last = performance.now();
await renderer.setAnimationLoop((now: number) => {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  cat.update(dt);
  model.updateLod(camera, renderer.domElement.height);
  model.updateVisual(dt, now / 1000);
  renderer.render(scene, camera);
});
```

`cat.update(dt)` は秒単位の経過時間を受け取り、内部で 120 Hz に分割します。カメラを動かす場合は `updateLod` の前に `camera.updateMatrixWorld()` を呼びます。`updateVisual` は描画直前に 1 回呼び、猫をシーンから外すときは `model.dispose()` でリソースを解放します。

素材は 1 度だけ読み、何匹でも共有します。テクスチャの元の画像は GPU へ送ると手放し、`renderer` ごとに 1 組ずつ持ちます。`renderer` を作り直したときは、新しい `renderer` を渡して `CatModel.load` をもう一度呼んでください。形と毛のデータは使い回し、テクスチャだけを読み直します。

### 主な API

| 呼び出し | 動作 |
|---|---|
| `cat.move(x, z, speed)` | ワールド座標の方向に指定の速さ（m/s）で移動。`move(0, 0, 0)` で停止 |
| `cat.jump()` / `cat.jump(x, y, z)` | 前方または指定地点へジャンプ。跳べなければ `false` |
| `cat.righting()` / `cat.play('Righting')` | 今いる場所の真上（成猫で 1.5 m）で逆さになり、その場に着地。跳躍中や足場が足りないときは `false` |
| `cat.push(vx, vz)` | 物が当たったときに猫に与える水平速度（ワールド座標の X・Z、m/s）を指定。台の縁まで滑り落下して着地できるときに開始。勢いが足りない、段差が低い、着地点が塞がっているなどの場合は `false` |
| `cat.charge(true)` → `cat.charge(false)` | 溜めて跳ぶ。溜め中は `move` で方向だけを変更 |
| `cat.aim` / `cat.cancelCharge()` | 着地点・跳び方・溜め具合を取得（候補なしなら `null`） / 溜めを解除 |
| `cat.sit()` `loaf()` `lie()` `sleep()` `stand()` | 座る、香箱、伏せる、眠る、立つ |
| `cat.bellyUp()` / `cat.rubChest()` / `cat.bellyRub()` | 仰向けでくつろぐ / 胸を撫でる / お腹に触れて前足で払われる。ビューワーでは H か「ごろん」で仰向けになり、胸とお腹で反応が変わる |
| `cat.meow()` `purr()` `hiss()` `groom()` `scratch()` `stretch()` | 鳴く、喉を鳴らす、威嚇、毛づくろい、爪とぎ、伸び |
| `cat.swat()` / `cat.slap(true)` → `cat.slap(false)` | 軽く叩く / 振りかぶって叩く。`cat.slapping` は、振りかぶって叩いている間だけ `true` |
| `cat.rear()` | 後ろ足で立つ。この状態で `swat()` を続けると連打。`stand()` や `move()` で四つ足に戻る |
| `cat.eat()` `drink()` `toilet()` `rub()` | `world.spots` の器・トイレ・柱に向かって動作する |
| `cat.play('Pounce')` | 動作名またはクリップ名で再生。ジャンプ中は着地後に開始 |
| `cat.lookAt({ x, y, z })` / `cat.lookAt(null)` | 視線の目標を設定 / 解除 |
| `cat.hear(x, y, z, loudness)` | 物音の位置と大きさ（0〜1）を伝える |
| `cat.setEmotion('curious')` / `cat.setTail('happy')` | 気分 / 尾の表情を指定。`setTail(null)` で気分に連動 |
| `cat.setCoat('mike')` | 毛色を変更 |
| `cat.place(x, y, z, yaw)` | 位置と向き（ラジアン）を指定し、姿勢や行動をリセット |

型と選択肢は [types.ts](src/cat/types.ts)、ビューアーで使う動作名は [ja.ts の actions](src/viewer/i18n/ja.ts) にあります。猫パンチの当たり判定には `model.skeleton` の `finger_02_l` と `finger_02_r` の位置を使えます。

### 地形と小物

長さはメートル、上は +Y、猫の正面は +Z、左は +X です。[Solids.ts](src/viewer/Solids.ts) に階段・坂・台の実装例があります。

- `ground(x, z, fromY, out)` は `fromY` 以下で最も高い面の高さ・法線・表面の種類を `out` に書き込み、面が見つかれば `true` を返します。
- `collide(position, radius)` は球が物にめり込んでいれば `position` を押し戻し、`true` を返します。
- `spots` には台や爪とぎ、器、トイレの位置を指定します。`charge: true` の台は通常のジャンプでは狙いません。溜めジャンプでは `ground` と `collide` で縁を探します。
- 器とトイレは `kind` に `food`、`water`、`toilet` を指定します。`x, z` は中心、`nx, nz` は猫が立つ方向です。器の上で `surface: 'dish'` を返すと、猫はそこに足を置きません。

### 画風と素材

```ts
await model.prepare('paint');
model.setLook({ style: 'paint', eye: 'green', pupilBase: 0.45 });
await model.setQuality('high');
```

`prepare` で次の画風の素材と材質を準備できます。`setLook` だけでも読み込みが終わると切り替わります。`setQuality` では `ultra`、`high`、`medium`、`low` を指定できます。`pupilBase` は明るい場所での瞳孔の開きです。`pupil` に 0〜1 を指定すると固定し、`null` で自動調整に戻ります。

- 軽量だけで始める場合は `CatModel.load('./cat/', renderer, undefined, 'lite')` を使います。必要なファイルは `lite*`、`skeleton.json`、`coat.json`、`motion.json`、`motion.bin` です。
- 絵画調で始める場合は `CatModel.load('./cat/', renderer, undefined, 'paint')` を使います。写実専用のテクスチャと毛は、写実に切り替えるまで読みません。
- `public/cat/` の代わりにビルド時に圧縮した `dist/cat/` も使えます。コードと素材は同じビルドのものを配布してください。
- Blender やほかのエンジン用の GLB は [Releases](https://github.com/zokko-dev/zokko-cat-3d/releases) から取得できます。

## 検査と素材の再生成

`web/` で実行します。通常の開発とテストには Blender は不要です。

```sh
npm run typecheck
npm test
npm run build
```

素材を作り直す場合は、[制作手順](../docs/pipeline.md) に従って `kijishiro-build.zip` をリポジトリのルートに展開し、macOS で Blender 5.3 と uv を用意します。

```sh
npm run assets        # 全素材とテスト用データを再生成
npm run assets:paint  # 絵画調のみ
npm run assets:lite   # 軽量版のみ
```

[`catpose.py`](../scripts/catpose.py) の `solve()` を変更した場合は、再生成後に `npm test` で TypeScript 側の計算結果と照合します。[`coat.py`](../scripts/coat.py) の `band()` を変更した場合は、`npm run assets` の後に `npm run check:coat` で WebGPU の毛色と比較できます。

毛色の検査・撮影・計測には Google Chrome を使います。開発サーバーが起動していなければ、ツールが一時的に起動します。

```sh
npm run sheets                               # 一覧画像を preview/ に保存
node tools/measure.mjs                       # 画質ごとの描画時間
node tools/check_work.mjs                    # 毛の作業領域・影の計算量・再描画回数
node tools/profile.mjs                       # WebGPU の割り当てと歩行時の描画時間
node tools/profile.mjs --query style=paint   # 絵画調で起動して計測
node tools/shoot.mjs preview/walk.jpg "clip=Walk&view=left&t=2:3:0.125"
node tools/drive.mjs preview/jump.jpg "0:+D 1.5:Space" --t 0:3:0.25
```

`profile.mjs` は既定で 1440×860、画素比 2、画質「高」で起動し、同じ歩行場面を 120 フレームずつ 3 回測ります。時間はミリ秒です。`heapMB` は起動後に GC を要求した時点の JS ヒープです。`buffers` と `textures` は WebGPU に要求したバイト数から明示的な破棄分を引いた概算です。描画中だけ使う指定ができた領域は `transient` に分けます。実際の物理メモリ使用量は GPU とブラウザによって異なります。
