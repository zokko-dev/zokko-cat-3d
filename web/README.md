# キジ白（ブラウザ版）

自分で動く家猫です。毛を 1 本ずつ描く「写実」、手で塗った絵のような「絵画調」、毛を絵に焼き込んだ「軽量」を切り替えられます。Three.js（WebGPU）と TypeScript で作っています。

## 始め方

Node.js 22 以上と、WebGPU の使えるブラウザー（確かめたのは Mac の Google Chrome 159）が要ります。

```sh
cd web
npm install
npm run dev        # http://127.0.0.1:5293/
```

公開用に書き出すときは `npm run build`。`dist/`（約 12 MB）を、そのまま静的なファイルとして置けます。ブラウザーで使わない GLB は出力から外し、網目と動きの素材は元の値に戻せる形で圧縮します。最初に読む猫の素材は写実の高・撮影用で約 4.9 MB、中・低で約 4.1 MB、絵画調で約 9.2 MB、軽量で約 1.2 MB です。スクリプトや通信時の圧縮は含みません。

WebGPU の使えない環境では WebGL 2 で動きます。そのときの毛は 1 本ずつではなく、層を重ねた表し方になります（毛の素材 `fur.bin` は読みません）。`?gl` を付けると、WebGL 2 を試せます。

## 操作

| キー | 動き |
|---|---|
| W A S D | 歩く（カメラから見た向き） |
| Shift | 走る。1.6 秒走り続けると全力 |
| Ctrl | 忍び歩き |
| Space | ジャンプ。前に台があれば跳び乗る |
| Space 長押し | 溜めて高く跳ぶ。届かない高さは、前足が掛かればよじ登る |
| E / C / Z | 座る / 香箱 / 眠る |
| Q / X | 鳴く / 威嚇 |
| F / G / R / T | 猫パンチ / 毛づくろい / 伸び / 爪とぎ |
| F 長押し | 片手を大きく振りかぶり、離すとはたく。はたいている間に押し足すと、同じ手で続く |
| 1 / 2 / 3 / 4 | 器へ行って食べる / 水を飲む / トイレ / 柱に頬をこすりつける |
| V | 視点の切り替え |
| B | 画風の切り替え（写実 / 絵画調 / 軽量） |
| ドラッグ / ホイール / 右ドラッグ | 回す / 寄る・離れる / ずらす |
| クリック / 右クリック | そこを見させる / そこで音を鳴らす |

- Space を押し続けると、深く座り、さらに体を折り畳んで溜めます（0.9 秒で最大）。離すと跳びます。一気に乗れる高さは、溜めに応じて 0.65〜1.1 m です。それより高い所は、前足を縁に掛け、後足で壁を蹴ってよじ登ります（最大 1.85 m）。
- 溜めている間は、移動のキーで狙う向きを変えられます。跳ぶ先に小さな印が出ます。輪と点なら一気に乗れ、2 つに割れた輪ならよじ登ります。跳ぶ先が画面の外なら、その向きの端に出ます。届く所が無ければ出ません。Shift かほかの動作のキーで取りやめます。
- 縁にぶら下がっている間に、もう一度 Space を押すか、後ろへ動かすと、手を離して降ります。
- 溜めて跳ぶための高い家具が、始めの場所から 3 m 前（+Z の側）にあります。左から 2.35 m（届かない）、1.4 m と 1.75 m（よじ登る）、1.0 m です。
- 縁へ向かって押し続けると、跳び降ります。高さ 11 cm までの段は、歩いて登ります。
- 走ったまま壁や台へ向かうと、手前で自分の足で止まります。階段では毎秒 1.2 m、坂では 2.1 m まで落とします。走りながら早めに Space を押すと、前の台まで進んでから跳び乗ります。
- ゲームパッドは、左スティックで移動、右スティックで視点、A でジャンプ、X で猫パンチ（どちらも長押しで溜める）、RT で走ります。スマートフォンなどの指で操作する画面では、左下に移動のパッド（半分倒すと歩き、いっぱいで走る）、右下にジャンプや座るなどのボタンが出ます。なぞると視点が回り、2 本の指で拡大です。
- 何もしなければ、猫は自分で過ごします。座る、ひとしきり毛づくろいをする、少し歩いて嗅ぐ、箱や低い段、ときには 1 m の棚に跳び乗って見回す、爪をとぐ、食べる、水を飲む、トイレへ行く、眠るなどを、疲れや退屈、空腹に応じて選びます。
- Windows のブラウザーでは Ctrl + W がタブを閉じます。ページからは止められないので、忍び歩きには A・S・D かゲームパッド（LT）を使ってください。

スマートフォンでは軽量で始まります。細い毛が見づらく、通信量も抑えられるためです。写実と絵画調の素材は、替えたときに読みます。画風を選ぶと、次からはそちらで始まります。

画面の言語は、ブラウザーの設定に合わせて 9 言語から選ばれ、対応していない言語なら英語になります。右下の一覧で替えると、次に開いたときも同じ言語になります。`?lang=ja` のように URL でも選べます。文言は `src/viewer/i18n/` にあり、言語を足すときは `en.ts` と同じ形のファイルを作って `index.ts` に並べます。

「設定」で、画風・種類・毛色・模様・毛の長さ・密度・体格・目の色・黒目・動作・速度・尾・感情・時間帯・光・描画品質を変えられます。「確認」には、骨・ワイヤー・接地点・一時停止・コマ送り・スロー・数値があります。

「黒目」は、いちばん明るい所での瞳孔の開きです（初期値 0.45）。暗い所や、狩り・驚きなどの感情では、そこからさらに丸く開きます。0 にすると、本物の猫と同じように、日なたで細い縦線まで縮みます。「瞳孔を明るさに合わせる」を外すと、いつもその大きさのままになります。コードでは `setLook({ pupilBase: 0.45 })`、固定は `setLook({ pupil: 0.6 })`、URL では `?pupilbase=0.45`、`?pupil=0.6` です。

## 画風の切り替え（写実 / 絵画調 / 軽量）

- 画面では、右下の「設定」のいちばん上にある「画風」か、B キーで切り替えます。
- URL では `?style=real`（写実）、`?style=paint`（絵画調）、`?style=lite`（軽量）です。撮影の道具（`tools/shoot.mjs`）でも同じ書き方が使え、`style=real,paint,lite` と並べると全部を撮ります。
- 絵画調の素材（約 5.6 MB）は、初めて絵画調を選んだときに読みます。写実だけを使う間は、何も読みません。初回は、この Mac で 0.3〜1 秒ほどで切り替わり（通信の時間は別）、2 回目からはすぐです。その間は進み具合を画面の下に出し、猫は動き続けます。
- 8 種類の毛色すべて、子猫、体格、毛の長さ、目の色、時間帯と光、描画品質が、絵画調でも効きます。毛色はキジ白が描いた絵そのもので、ほかの毛色は、その絵の一筆ずつの濃淡に別の絵の具（`CatConfig.ts` の `PAINTS`）を当てています。
- 絵画調では、体の塗りと法線、葉の形の毛束 1,204 束、描いた目で猫を表します。毛 1 本ずつの描画と、毛の揺れ・風・逆立ちは止まります。頭は 1.07 倍、目はさらに 1.08 倍にします。遠くでは毛束を減らします。
- 床・壁・置き物も、少しだけ絵の具の塗りへ寄せます（`src/viewer/StagePaint.ts`）。

軽量は、通信の遅い所や GPU の弱い機器のための画風です。

- 素材は約 0.6 MB（形 0.17 MB、絵 0.43 MB）です。軽量で始めれば、写実の素材は読みません。写実や絵画調に替えたときに読みます。
- 体は 14,000 三角形で、毛は体の絵に焼き込んであります。動き、補正シェイプ、まばたき、口の中、ひげは写実と同じです。8 種類の毛色、模様、体格、目の色、時間帯と光も効きます。
- 毛が 1 本ずつではないので、揺れ・風・逆立ちは無く、毛の密度は変えられません。長毛では、体が少しふくらむだけです。
- 描画品質を「低」にしても、近くでは形を粗くしません。遠くでは 3,500 三角形にします。

ゲームのコードからは、次のように使います。

```ts
await model.prepare('paint');                  // 素材と材質の用意。待つ間も、今の画風で動き続ける
model.setLook({ style: 'paint' });             // 戻すときは { style: 'real' }

const light = await CatModel.load('/cat/', renderer, undefined, 'lite');      // 軽量だけを読んで始める
const medium = await CatModel.load('/cat/', renderer, undefined, 'real', 'medium'); // 毛の層で始める
await medium.setQuality('high');              // WebGPU では、ここで初めて毛 1 本ずつの素材を読む
```

`prepare` を省いて `setLook` だけを呼んでも、用意ができたところで切り替わります。階調は、フィルム調の物を通すと色が薄くなるので、`StagePaint.ts` の `flat`（明るすぎる所を丸め、暗い時間だけ暗い所を締める）を勧めます。露出は `renderer.toneMappingExposure` に入れてください。白い毛が飛ばないように主光を抑える計算（`STYLE.cap`）が、この値を見ます。陰影の値は `CatPaint.ts` の `STYLE` にまとめてあります。

## ゲームから使う

```ts
import * as THREE from 'three/webgpu';
import { Cat } from './cat/Cat';
import { CatModel } from './cat/CatModel';

const renderer = new THREE.WebGPURenderer({ antialias: true });   // antialias は必須
await renderer.init();

const model = await CatModel.load('/cat/', renderer);
model.keyLight = sun;                          // 毛に影を落とす、影つきの DirectionalLight
const cat = await Cat.create(model, world, '/cat/');
scene.add(model.group);
await model.compile();

// 毎フレーム
cat.update(dt);                                // 中では 120Hz で動く。dt は変わってよい
camera.updateMatrixWorld();
model.updateLod(camera, renderer.domElement.height);
model.updateVisual(dt, time);                  // render の直前に 1 回
renderer.render(scene, camera);
```

全体がそのまま動く最小の例は `dev/minimal.ts` です（`npm run dev` のあと http://127.0.0.1:5293/dev/minimal.html ）。

### 命令

| 書き方 | 内容 |
|---|---|
| `cat.move(x, z, 速さ)` | 世界座標の向きへ進む。毎フレーム呼んでよい。止めるときは `move(0, 0, 0)` |
| `cat.jump()` / `cat.jump(x, y, z)` | 前の台か前方へ / その場所へ跳ぶ。できなければ `false` |
| `cat.charge(true)` → `cat.charge(false)` | 押している間は溜め、離すと跳ぶ。0.18 秒より短ければ `jump()` と同じ。溜めている間の `move()` は、狙う向きだけを変える |
| `cat.cancelCharge()` / `cat.aim` | 溜めるのをやめる / 溜めている間の跳ぶ先（位置、`leap` か `climb`、溜まり具合）。無ければ `null` |
| `cat.sit()` `loaf()` `lie()` `sleep()` `stand()` | 姿勢 |
| `cat.meow()` `purr()` `hiss()` `groom()` `scratch()` `stretch()` | 動作 |
| `cat.swat()` | 前足で軽く叩く。後ろ足で立ち上がっている間は、続けて呼ぶほど手数が増える（1 発 → 3 発 → 7 発） |
| `cat.slap(true)` → `cat.slap(false)` | 片手の大きな猫パンチ。`true` で振りかぶったまま溜め、`false` で振り下ろす（2 発）。溜めないときは続けて呼ぶ。叩いている間にもう一度 `slap(true)` を呼ぶと、同じ手で続ける |
| `cat.eat()` `drink()` `toilet()` `rub()` | 近くの器・トイレ・柱（`World.spots`）まで歩いて行って、食べる・水を飲む・用を足す・頬をこすりつける。場所が無ければ、その場で行う（`rub()` は、尾を立てて震わせる） |
| `cat.rear()` | 後ろ足で立ち上がり、両方の前足を胸の前に上げる。`stand()` か `move()` で下り、放っておいても自分で下りる |
| `cat.play('Pounce')` | 名前で動作。下の一覧か、クリップの名前 |
| `cat.lookAt({x, y, z})` / `lookAt(null)` | 見させる / やめる |
| `cat.hear(x, y, z, 大きさ)` | 物音。大きさは 0〜1 |
| `cat.setEmotion('curious')` | calm happy curious alert irritated hunting startled sleepy |
| `cat.setCoat('mike')` | kijishiro kijitora black white chatora mike hachiware mainecoon |
| `cat.model.setLook({ furLength: 3.8, eye: 'green', … })` | 見た目。項目は `types.ts` の `CatLook` |
| `await cat.model.setQuality('high')` | ultra high medium low。距離による切り替えの上限になる。追加の素材を待たずに描画を続けるなら `await` は省略できる |
| `cat.place(x, y, z, 向き)` | 置き直す |

速さの目安（m/s）は、忍び 0.22、歩き 0.48、小走り 0.95、走り 3.2、疾走 4.8 です。その間の値を渡すと、近い歩き方を選びます（1.6 を超えると走りになります）。

動作の名前: Idle Walk Trot Run Sprint Stalk TurnLeft TurnRight Jump RunJump Land Sit Loaf LieDown Sleep Stretch Yawn Groom WashFace ScratchEar ScratchWall Knead Meow Purr Hiss Sniff LookAround RollOver Pounce PawTap PawSlap Rear RearSlap RearJab RearCombo RearFlurry ShakeBody Climb Eat Drink Toilet Dig Cover Rub TailQuiver HeadShake PawShake Sneeze Hairball Flehmen Chatter

`PawSlap`（四つ足から）と、`Rear`（後ろ足で立ち上がる）・`RearSlap`・`RearJab`・`RearCombo`・`RearFlurry` は、その場で行い、始めと同じ姿勢で終わります。怒った顔で叩かせたいときは `setEmotion('irritated')` を重ねてください。当たりの判定は持たないので、`cat.model.skeleton` の `finger_02_l` / `finger_02_r` の位置から決めます。

跳んでいる間などに `play` を呼ぶと、手が空いてから始めます。

### 地面と物（World）

猫は、地面の高さと壁を `World` に問い合わせます（`src/cat/types.ts`）。平らな床だけなら数行です（`dev/minimal.ts`）。階段・坂・台のある例は `src/viewer/Solids.ts` にあります。`collide` は、球が物の中や側面に入っていれば `true` を返してください。猫はこれで、壁と、登れない段の下の床を見分けます。`spots` に台や爪とぎの場所を入れると、跳び乗る・爪をとぐ・登る動作に使います。溜めて跳ぶときは `spots` を使わず、前にある上面と縁を `ground` と `collide` から自分で探します。`charge: true` を付けた台は、普通のジャンプでは狙いません。

器とトイレも `spots` に入れます（`kind` は `food` `water` `toilet`。`x` `z` は中心、`nx` `nz` は猫の立つ側）。器の寸法は、縁の半径 57 mm、高さ 36 mm、中身の高さ 25〜27 mm に合わせてあり、子猫では猫と同じ割合で小さくします。`ground` が器の上で `surface: 'dish'` を返すと、猫はそこへ足を置かず、またいで歩きます。トイレは、幅 54 cm、奥行き 76 cm の平らな砂場を想定しています。

長さは実寸の m、Y が上、猫は +Z を向き、+X が猫の左です。

## ほかのプロジェクトへ移す

1. `src/cat/` をそのまま写す。`src/viewer/` は要りません。
2. `public/cat/` を写す。残りは約 16 MB です。絵画調を使わないなら `paint*` の約 6 MB、軽量を使わないなら `lite*` の約 1 MB も除けます。軽量だけを使うなら、要るのは `lite*` `skeleton.json` `coat.json` `motion.*` だけです（`dist/cat/` の物で約 1.2 MB）。`npm run build` で出来る `dist/cat/` は、同じ中身の小さい版（約 10.6 MB）で、どちらも同じように読めます。毛の素材は Web Worker で元に戻すので、`src/cat/furWorker.ts` を扱えるまとめ役（Vite など）を使ってください。
3. `three` 0.188.0 を入れる。ほかの依存はありません。版を変えたら、毛が出るかを必ず見てください（材質の内部の仕組みを使っているため）。
4. `tsconfig.json` を `"moduleResolution": "bundler"` と `"allowImportingTsExtensions": true` にする。
5. `World` を書いてつなぐ。

気を付けること:

- 描画は `WebGPURenderer` です。`WebGLRenderer` では動きません。
- 画素比が 1 の画面では `setPixelRatio(2)` にすると、毛先がなめらかになります。
- 近くの毛は、画面に入っていてこちらを向いた毛だけを選び、1 本を最大 8 本に分けて描きます。描く本数は画質ごとに決まっているので、寄るほど細く密になります（`CatConfig.ts` の `TIERS`）。
- 素材や動作データは猫どうしで共有します。毛を 1 本ずつ描くときの作業用バッファは 1 匹あたり高で約 22 MB、撮影用で最大約 41 MB です。共有素材、テクスチャや影の地図は別です。いったん広げた配列は再利用するので、使い終わったら `model.dispose()` を呼んでください。
- 圧縮した動きを配るときは、読み込むコードと `motion.json`、`motion.bin` を同じビルドから一緒に更新してください。
- 1 枚の描画の間に `updateVisual` を 2 回以上呼ぶときは、その前に `renderer.updateFrame(dt)` が要ります。

Unreal や Unity、Blender へは [Releases](https://github.com/zokko-dev/zokko-cat-3d/releases) の `kijishiro.glb`（体・97 骨・92 の動き・補正シェイプ）を使ってください。毛は 1 本ずつではなく、色を焼いた絵になります。

## 素材を作り直す

```sh
npm run assets          # 約 30〜80 秒
npm run assets:paint    # 絵画調の素材（paint*）だけ。約 20 秒。Blender は要りません
npm run assets:lite     # 軽量の素材（lite*）だけを、今の public/cat から。約 3 秒
```

`../build` の形・骨・毛・動きと `../textures`（どちらも Releases の `zokko-cat-3d-build.zip`）から、`public/cat/` を全部作り直します。Blender 5.3 と uv が要ります。入力は写しを取ってから使い、最後まで成功したときだけ差し替えます。猫の形や毛が変わっても、コードの変更は要りません。絵画調の素材は `../textures/paint`（`../scripts/63_paint.py`）と `../build/64_tufts.npz`（`../scripts/64_tufts.py`）から作ります。毛束が無いか、形より古いときは、その場で作り直します。形や骨を変えたら、先に `../scripts/63_paint.py` を流して塗りを作り直してください。例外は次の 2 つです。

- `../scripts/coat.py` の `band()` の式を変えたら、`src/cat/CatMaterials.ts` の `coatColor` を合わせる。確かめ方は、`npm run dev:render` のあとに `npm run check:coat`。
- `../scripts/catpose.py` の `solve()` を変えたら、`src/cat/CatSkeleton.ts` を合わせる。`tools/clips.py` が動きの素材と一緒に `tests/solved.json`（Python 側の答え）を書くので、流したあとに `npm test` を実行すると、ずれが分かる。

素材のままだと画面で合わない所は、ブラウザ版の側で直しています。素材が直れば、手を入れなくても効かなくなるか、値を戻せます。

| 直していること | 場所 |
|---|---|
| 毛の長さと寝かせ方。胴の上毛の中央が 11.5 mm より長いときだけ、短毛種の寸法まで縮めて寝かせる。足先と口元は 2 mm まで刈り、足先の毛は床まで垂らす | `tools/build_assets.py` の `COAT_LEN` `COAT_RISE` の所 |
| 脚と耳の赤茶を弱める | `CatConfig.ts` の `RUST` |
| 半目のまぶたの傾き（怒って見えないように 15 → 28 度） | `Cat.ts` の `CatSolver.lidRoll` |
| 歩きの前足の順番、小走りの歩幅、走りの後足の上がり、足の左右の幅 | `CatLocomotion.ts` の `TUNE` `TRACK` |
| 歩きの胴の傾き。腰と胸の上下に合わせる | `CatLocomotion.ts` の constructor |

## 確かめる

```sh
npm run typecheck
npm test                      # 足の滑り、階段と坂でのめり込み、途中でやめたときのつながり、跳躍の重力、メモリなど
npm run build
npm run sheets                # 場面ごとの一覧画像を preview/ に作る（約 30 秒）
node tools/measure.mjs        # 画質ごとの時間。--soak 60 でメモリの増え方
node tools/check_work.mjs     # WebGPU で画質別の毛のバッファ容量、静止画撮影と一時停止の計算回数
node tools/shoot.mjs 出力.jpg "clip=Walk&view=left&t=2:3:0.125"     # 止まった場面
node tools/drive.mjs 出力.jpg "0:+D 1.5:Space" --t 0:3:0.25          # キー操作の流れ
```

`npm test` で数値の表も見たいときは `npx vitest run --reporter=verbose` です。

1 枚あたりの時間（Apple M5 Pro、Chromium の画面なしの実行、1440x860・画素比 2、歩いている猫。3 回測った中央の値。かっこの中は GPU だけの時間）:

| 画質 | 写実 | 絵画調 | 軽量 |
|---|---|---|---|
| 撮影用 (ultra) | 11.0 ms (10.1) | 3.8 ms (3.0) | 3.7 ms (2.8) |
| 高（標準） | 7.9 ms (6.9) | 3.6 ms (2.7) | 3.5 ms (2.5) |
| 中 | 4.3 ms (3.4) | 2.0 ms (1.2) | 2.9 ms (2.0) |
| 低 | 3 ms 未満 | 3 ms 未満 | 3 ms 未満 |

毎秒 60 枚に収まるのは 16.7 ms までです。遅い状態が続くと、撮影用のほかは画素の細かさを自動で下げます（自動で下がるところは、まだ実機で確かめていません）。

キー操作で 10 分遊び続けたときのメモリは 131 → 135 MB で、増え続ける物はありませんでした。

## まだできないこと

- 鳴き声・ゴロゴロ・威嚇の音はありません。口と体だけが動きます。
- 登る動作は、柱を 30 cm ほど上がって降りるまでです。上には乗れません。登っている間は、ほかの操作を受け付けません。
- 接地した足は、平らな所ではほとんど滑りません（1 刻み＝1/120 秒に 0.5 mm 以下）。階段・坂の上がり口・狭い所での向き変えでは、数刻みだけ 2〜9 mm、ごくまれに 3 cm ほど滑ることがあります。
- 階段を降りるとき、前腕や後足が段の角に 2〜4 cm 触れることがあります。置き物のすぐ近くで向きを変えたり跳んだりすると、頭や足が木に入ることもあります（でたらめに 32 分動かして、3 cm を超えたのは全体の 0.8%）。
- 絵画調の毛束は揺れません。体と一緒に動くだけです。長毛では、束が床や脚に重なることがあります。
- 毛は床や自分の体に当たりません。丸まって眠る姿勢では、毛先が重なります。
- 肉球のつぶれは、足を床へ 0.8 mm 押し付け、指を開くことで表しています。形そのものは変わりません。
- 確かめたのは Mac の Chrome だけです。Safari・Firefox・Windows・スマートフォンの実機・ゲームパッドの実物では試していません。

## ファイル

- `src/cat/` 猫。描画は `CatModel` `CatFur` `CatMaterials` `CatGeometry` `CatConfig`、絵画調は `CatPaint`、軽量は `CatLite`、動きは `Cat`（入口と 1 刻みの流れ）から始まる残り
- `src/viewer/` 画面、カメラ、光、置き物（形と当たりは `Solids.ts`）、設定の欄
- `tests/` 検査。`lab.ts` は、画面と同じ置き物の中で猫を動かし、皮膚のめり込みや関節の跳びを 1 刻みごとに測る道具
- `tools/` 素材作り、撮影、計測
- `dev/` 部品ごとの確認用のページと、最小の例
