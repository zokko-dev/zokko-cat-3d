# Zokko Cat 3D

ブラウザと Unreal Engine で動く、日本の家猫。左前足だけが白いキジ白の短毛で、動きは 110 本。毛を 1 本ずつ描く写実、手で塗ったような絵画調、毛を絵に焼き込んだ軽量を、いつでも切り替えられる。

**すぐに遊べる: [zokko-dev.github.io/zokko-cat-3d](https://zokko-dev.github.io/zokko-cat-3d/?lang=ja)**（約 5 MB。[軽量](https://zokko-dev.github.io/zokko-cat-3d/?lang=ja&style=lite)で始まるスマートフォンでは 1.5 MB）

チップで応援: [ko-fi.com/zokko](https://ko-fi.com/zokko) ・ [English](README.md)

![同じ猫の 3 つの画風。左から写実、絵画調、軽量](docs/images/styles.jpg)

毛・テクスチャ・骨組み・動きは Python と Blender のスクリプトで作っている。ブラウザ版（Three.js、WebGPU）と Unreal Engine 5.9 版は、同じ元データから書き出したもの。

[![キジ白の正面、首をかしげるキジトラ、キジ白の横顔](docs/images/faces.jpg)](https://zokko-dev.github.io/zokko-cat-3d/?lang=ja&style=real&view=face&dist=0.42&props=0&orbit=1)

| | |
|---|---|
| ![歩く、走る](docs/images/walk.jpg) | ![猫パンチ](docs/images/swat.jpg) |
| ![丸まって眠る](docs/images/sleep.jpg) | ![香箱座り](docs/images/loaf.jpg) |

![体を畳み、跳び、縁をつかんでよじ登る](docs/images/climb.jpg)

![器のご飯を食べる、水を舐める、砂をかける、柱に頬をこすりつける](docs/images/daily.jpg)

## 特徴

- 画風は 3 つ、猫は 1 匹。写実の毛、手描き風の塗り、毛を絵に焼き込んだ軽量版（形と絵で 0.6 MB）が、同じ骨組みと動きを使う。
- 地面に付いた動き。歩く、曲がる、階段を登る、着地する間、足が滑らない。歩き・小走り・走り・疾走・忍び足は速さに応じて移り変わる。
- 跳ぶ。短く押せばひと跳び、長く押すと体を深く畳んで高く跳ぶ。少し届かない高さなら、前足で縁をつかんでよじ登る。
- 猫らしいしぐさ。毛づくろい、ふみふみ、香箱、丸まって眠る、伸び、爪とぎ、威嚇、猫パンチ。放っておくと、自分で何かを始める。
- 暮らしの動き（ブラウザ版）。器まで歩いて行き、しゃがんで食べる。水は、舌先を後ろへ巻いて毎秒 3.5 回ほどすくう。トイレでは、掘り、しゃがみ、向き直って砂をかける。柱に頬をこすりつけ、くしゃみをし、濡れた足先を振り、鳥を見てカカカと鳴く。
- 前足の動作（ブラウザ版）。短く押すと軽い猫パンチ、長く押すと片手を大きく振りかぶってはたく。後ろ足で立ち上がって連打もできる。本物の猫と同じく、肩は曲げたまま、肘と手首を伸ばして届かせる。
- 目・耳・ひげ・呼吸・尾が、光や音や気分に応じて動く。
- 毛色は 8 種類。子猫と長毛もある（ブラウザ版）。

## ブラウザで試す

[zokko-dev.github.io/zokko-cat-3d](https://zokko-dev.github.io/zokko-cat-3d/?lang=ja) を、WebGPU の使えるブラウザで開く。WebGPU が無い環境では、毛の描き方が簡単なものになる。動作を確かめたのは Apple M5 Pro の Chrome だけなので、ほかの環境での報告を歓迎する。

手元で動かすときは、Node.js 22 以上が要る。

```sh
git clone https://github.com/zokko-dev/zokko-cat-3d.git
cd zokko-cat-3d/web
npm install
npm run dev        # http://127.0.0.1:5293/
```

| キー | |
|---|---|
| W A S D | 歩く |
| Shift / Ctrl | 走る / 忍び歩き |
| Space | ジャンプ。長く押すと高く跳ぶ |
| E / C / Z | 座る / 香箱 / 眠る |
| F / G / R / T | 猫パンチ / 毛づくろい / 伸び / 爪とぎ |
| F 長押し | 片手を大きく振りかぶり、離すとはたく。押し足すと続く |
| 1 / 2 / 3 / 4 | 食べる / 水を飲む / トイレ / 柱に頬をこすりつける |
| Q / X | 鳴く / 威嚇（音は出ない） |
| B | 画風の切り替え（写実 / 絵画調 / 軽量） |
| V、ドラッグ、ホイール | 視点 |

スマートフォンでは、画面のパッドとボタンで動かせる。表示は英語・日本語など 9 言語から選べる。毛色・体型・光・時間帯は設定パネルで変えられる。ゲームに組み込むときの使い方は [web/README.md](web/README.md) にある。

## Unreal Engine で使う

Mac の Unreal Engine 5.9 が要る。Windows では試していない。

1. [Releases](https://github.com/zokko-dev/zokko-cat-3d/releases) から `zokko-cat-3d-unreal.zip` を取得し、リポジトリの一番上で展開する。
2. 組み立てて動かす。

   ```sh
   ue/Tools/kiji.sh build
   ue/Tools/kiji.sh play
   ```

自分のプロジェクトに入れるときは、`Content/Kijishiro` と `KijishiroCat` クラスを写す。W A S D と Shift で動き、T で画風が切り替わる。くわしくは [ue/README.md](ue/README.md)。

## ダウンロード

リポジトリに入れているのは、コードと、ブラウザ版が使う素材だけ。残りは [Releases](https://github.com/zokko-dev/zokko-cat-3d/releases) に置いた。

| ファイル | 中身 |
|---|---|
| `zokko-cat-3d-blender.zip` | Blender 5.3 のファイル。骨組み、操作リグ、92 本の動き、材質、毛 |
| `zokko-cat-3d-fbx.zip` | FBX の体（LOD と毛のカードつき）、92 本の動きの FBX、Alembic の毛、4K テクスチャ |
| `zokko-cat-3d-unreal.zip` | Unreal Engine 5.9 のアセット |
| `kijishiro.glb` | 体、97 本の骨、92 本の動き、関節の補正シェイプを 1 つにしたもの。毛は絵に焼いてある |
| `zokko-cat-3d-build.zip` | スクリプトが使う制作データ |

## フォルダーの構成

| 場所 | 中身 |
|---|---|
| `web/` | ブラウザ版（TypeScript、Three.js）。素材は `web/public/cat` |
| `ue/` | Unreal Engine 5.9 のプロジェクト（C++）と取り込みの道具 |
| `scripts/` | 骨組み・毛色・毛・動きを作り、書き出すスクリプト |
| `qa/` | 動き・網目・骨組みの検査と、確認用の画像を描くスクリプト |
| `docs/` | 作り方の説明 |

作り直すには、Blender 5.3、[uv](https://docs.astral.sh/uv/)、macOS（zsh と Metal を使う）と、Releases にある制作データが要る。手順は [docs/pipeline.md](docs/pipeline.md) を参照。

`qa/check_clips.py` は、すべての動きについて、足滑り、関節の曲がりすぎ、急な動き、前足が頭を突き抜けていないかなどを調べる。

## 分かっている制限

- 音は出ない。口は動くが、鳴き声は入っていない。
- Unreal 版は、跳ぶ動きをまだ再生しない。高く跳ぶ・よじ登る・毛色を変えるのは、ブラウザ版だけ。
- Unreal の強い日差しでは、白い毛の陰がかなり暗くなる。
- 狭い所で向きを変えると、足や頭が家具に触れることがある。
- ブラウザ版を確かめたのは Mac の Chrome だけ。Safari、Firefox、Windows、スマートフォンでは試していない。

## ライセンス

コードも素材も [MIT](LICENSE)。商用を含めて、自分のゲームや動画に自由に使える。

コードの多くは Claude と一緒に書いた。形の一部は AI を使った素材から作り始めている。ストアなどで AI の利用を申告するときは「AI を補助に使った素材」として扱ってほしい。ブラウザ版は [three.js](https://threejs.org/)（MIT）を使っている。
