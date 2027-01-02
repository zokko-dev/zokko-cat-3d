# Zokko Cat 3D

左前足だけが白いキジ白の家猫です。ブラウザで遊べるほか、モデルと動きを自分のプロジェクトでも使えます。

**[ブラウザで遊ぶ](https://zokko-dev.github.io/zokko-cat-3d/?lang=ja)** ・ [軽量版](https://zokko-dev.github.io/zokko-cat-3d/?lang=ja&style=lite) ・ [English](README.md)

[Ko-fi で応援する](https://ko-fi.com/zokko)

![同じ猫の 3 つの画風。左から写実、絵画調、軽量](docs/images/styles.jpg)

ブラウザ版（Three.js）と Unreal Engine 5.9 版の毛・テクスチャ・骨組み・動きは、共通の Python と Blender のスクリプトで作っています。

[![キジ白の正面、首をかしげるキジトラ、キジ白の横顔](docs/images/faces.jpg)](https://zokko-dev.github.io/zokko-cat-3d/?lang=ja&style=real&view=face&dist=0.42&props=0&orbit=1)

| | |
|---|---|
| ![歩く、走る](docs/images/walk.jpg) | ![猫パンチ](docs/images/swat.jpg) |
| ![丸まって眠る](docs/images/sleep.jpg) | ![香箱座り](docs/images/loaf.jpg) |

![体を畳み、跳び、縁をつかんでよじ登る](docs/images/climb.jpg)

![器のご飯を食べる、水を舐める、砂をかける、柱に頬をこすりつける](docs/images/daily.jpg)

## 特徴

- 毛を 1 本ずつ描く写実、手描き風の絵画調、毛をテクスチャに焼き込んだ軽量の 3 種類を、同じ骨格と動きで切り替えられます。
- 速さに応じて歩き方が変わり、坂や階段でも地面に合わせて足を置きます。
- ジャンプを長押しすると高く跳びます。少し届かないときは前足で縁をつかんでよじ登ります。
- 高い台から降りるときは、胸と腰をひねって前足から着地します。J キーで、逆さから姿勢を立て直す動きも試せます。
- 軽い猫パンチのほか、片手を振りかぶったり、後ろ足で立って連打したりできます。操作を休むと、毛づくろいやふみふみをしたり、丸まって眠ったりします。
- ブラウザ版では、器まで歩いてご飯を食べたり、水を飲んだりします。トイレで砂を掘り、柱に頬をこすりつけます。
- ブラウザ版では長毛を含む 8 種類の毛色を選べます。子猫にも切り替えられます。

## ブラウザで試す

WebGPU 対応ブラウザでは毛を 1 本ずつ、WebGL 2 では層を重ねて描きます。スマートフォンでは軽量版で始まります。

手元で動かすには Node.js 24 を推奨します。

```sh
git clone https://github.com/zokko-dev/zokko-cat-3d.git
cd zokko-cat-3d/web
npm ci
npm run dev        # http://127.0.0.1:5293/
```

| キー | 動作 |
|---|---|
| W A S D | 歩く |
| Shift / Ctrl | 走る / 忍び歩き |
| Space | ジャンプ。長く押すと高く跳ぶ |
| J | 逆さから身をひねり、四つ足で着地する |
| K | ブロック階段の下へ移動。着地するたびに Space を短く押し、5 回で最上段へ |
| L | 最上段へ移動。待つと段ボール箱に押されて落ち、空中で姿勢を立て直す |
| E / C / Z | 座る / 香箱 / 眠る |
| H | お腹を見せる。胸をなぞると目を細め、お腹を触るかもう一度 H を押すと前足で手を払う |
| F / G / R / T | 猫パンチ / 毛づくろい / 伸び / 爪とぎ |
| F 長押し | 片手を大きく振りかぶり、離すとはたく。押し足すと続く |
| 1 / 2 / 3 / 4 | 食べる / 水を飲む / トイレ / 柱に頬をこすりつける |
| Q / X | 鳴く / 威嚇（音は出ない） |
| B | 画風の切り替え（写実 / 絵画調 / 軽量） |
| V、ドラッグ、ホイール | 視点 |

スマートフォンでは画面のパッドとボタンで操作します。表示言語は日本語・英語など 9 言語から選べます。毛色・体型・光・時間帯は設定パネルで変更できます。ゲームへの組み込み方は [Web 版の README](web/README.md) を参照してください。

## Unreal Engine で使う

macOS と Unreal Engine 5.9 が必要です。Windows では未検証です。

1. [Releases](https://github.com/zokko-dev/zokko-cat-3d/releases) から `kijishiro-unreal.zip` を取得し、リポジトリのルートで展開します。
2. サンプルをビルドして起動します。

   ```sh
   ue/Tools/kiji.sh build
   ue/Tools/kiji.sh play
   ```

W A S D と Shift で移動し、T で画風を切り替えます。自分のプロジェクトに `Content/Kijishiro` と `KijishiroCat` クラスを移す手順は [Unreal 版の README](ue/README.md) を参照してください。

## ダウンロード

ブラウザ版の素材はリポジトリに含まれます。ほかの形式は [Releases](https://github.com/zokko-dev/zokko-cat-3d/releases) から取得できます。Blender・FBX・Unreal・GLB にはそれぞれ 128 本の動きが入っています。

このうち9本はブラウザ版のジャンプと着地を記録したものです。`Jump_Righting_150` は地上1.5 mで逆さの姿勢から始まります。`Jump_Climb_175` では、猫の前方66cmに高さ175cmの台の縁を置きます。移動は `root` に含まれます。ほかの高さと開始位置は[ジャンプの一覧](docs/pipeline.md#web-版と同じジャンプを書き出す)をご覧ください。

| ファイル | 内容 |
|---|---|
| `kijishiro-blender.zip` | Blender 5.3 のシーン。骨組み、操作リグ、材質、毛を含む |
| `kijishiro-fbx.zip` | LOD と毛のカードを含むメッシュ、動きの FBX、Alembic の毛、4K テクスチャ |
| `kijishiro-unreal.zip` | Unreal Engine 5.9 のアセット |
| `kijishiro.glb` | 体、97 本の骨、関節の補正シェイプをまとめたファイル。毛はテクスチャに焼き込み済み |
| `kijishiro-build.zip` | スクリプトが使う制作データ |

## フォルダーの構成

| 場所 | 内容 |
|---|---|
| `web/` | ブラウザ版（TypeScript、Three.js）。素材は `web/public/cat` |
| `ue/` | Unreal Engine 5.9 のプロジェクト（C++）とインポート用ツール |
| `scripts/` | 体・骨組み・毛色・毛・動きを作るスクリプト |
| `qa/` | 動き・網目・骨組みの検査と、確認用の画像を描くスクリプト |
| [`docs/pipeline.md`](docs/pipeline.md) | モデルの作り方と検査手順 |

モデルの再生成には macOS、Blender 5.3、[uv](https://docs.astral.sh/uv/)、Releases の `kijishiro-build.zip` が必要です。

## 既知の制限

- 鳴き声や威嚇の動作に音声はありません。
- Unreal 版ではジャンプのアニメーションを再生しません。高いジャンプ、よじ登り、毛色の変更はブラウザ版でのみ使えます。
- Unreal 版では強い日差しの下で白い毛の陰がかなり暗くなります。
- 狭い場所で向きを変えると、足や頭が家具に触れることがあります。
- ブラウザ版は Mac の Chrome で動作確認しています。Safari、Firefox、Windows、スマートフォンでは未検証です。

## ライセンス

コードと素材には [MIT ライセンス](LICENSE) が適用されます。商用を含め、自分のゲームや動画で利用できます。

コードの多くは Claude と共同で作成し、モデルの一部には AI を使って制作した素材を利用しています。ストアなどで AI の利用を申告する際は「AI を補助に使った素材」として扱ってください。ブラウザ版は [three.js](https://threejs.org/)（MIT）を使っています。
