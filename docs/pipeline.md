# 作り方

猫は、形の上に骨・補正・毛・動きを順に足して作る。どの工程もスクリプトで、途中からやり直せる。

## 用意するもの

- macOS、Blender 5.3（`/Applications/Blender.app`。別の場所なら環境変数 `BLENDER`）、[uv](https://docs.astral.sh/uv/)
- [Releases](https://github.com/zokko-dev/zokko-cat-3d/releases) の `kijishiro-build.zip`。リポジトリのルートで展開すると、`build/` と `textures/` ができる
- ブラウザ版の素材や跳躍の動きを作る場合は Node.js 24。最初にルートで `npm --prefix web ci` を実行する
- `scripts/build_all.sh` を使う場合は、最後の取り込みに Unreal Engine 5.9 が必要（`/Users/Shared/Epic Games/UE_5.9`。別の場所なら `UE_ROOT`）

網目の生成は配布済みの皮膚の形（`build/10_skin.npz`）と骨の位置（`build/skeleton_base.json`）を入力にする。

## 流れ

```sh
scripts/build_all.sh rig       # 骨 → 補正 → 動き → 毛 → Web・GLB・FBX → Unreal

# ブラウザ用の素材だけなら、配布データを展開してここから実行できる
cd web
npm ci
npm run assets
```

`build_all.sh` には始める段階を渡す。

| 段階 | スクリプト | 出力 |
|---|---|---|
| `mesh` | `20_retopo` 網目、`30_face` `31_parts` 目・口・爪・ひげ、`40_uv` UV、`45_surf` 表面 | `build/40_uv.blend`、`build/surf.npz` |
| `rig` | `50_rig` 骨と重み、`corr_solve` `rig_corr` 関節の補正シェイプ、`rig_ctrl` 操作リグ、`80_anim` 動き | `build/80_cat.blend`、`build/clips/` |
| `look` | `61_maps` テクスチャ、`62_eye` 目、`63_paint` `64_tufts` 絵画調、`70_groom` 毛、`75_cards` 毛のカード、`85_look` 材質 | `textures/`、`build/85_kiji.blend` |
| `export` | `ue/Tools/export_cat.py`、`groom_to_abc.py` | `export/`（FBX、Alembic、`kiji.json`） |
| `ue` | `ue/Tools/import_all.py` | Unreal のアセット |

## 座標と寸法

- 作業空間では、猫は -Y を向く。+X が猫の左、+Z が上、床は z=0。
- 作業中の大きさは実寸の 1/0.58 倍。書き出しで 0.58 を掛けて、背の高さ約 25cm にする。
- 目・口・耳・肉球の位置は `lm.py` にだけ書く。毛色と柄は `coat.py` の関数で決まり、テクスチャも毛も同じ関数を使う。

## 動き

動きはキーフレームではなく、姿勢を表す制御値（腰・胸・頭・足先の位置と向き、尾、顔）の列で書く。`catpose.py` の `solve()` が制御値から全部の骨を解く。足先の位置を直接決めるので、床の上で滑らない。

| ファイル | 内容 |
|---|---|
| `catpose.py` | 制御値から骨を解く。脚の折りたたみ、背骨の弧、肩甲骨の滑り |
| `loco.py` | 歩き・小走り・走り・疾走。足の順番、接地、かかとの曲がり |
| `poses.py` | 座る・伏せる・香箱・丸まる・横倒し・仰向け |
| `clips*.py` | 動き。前足の動作（片手の大きな猫パンチ、立ち上がっての連打）は `clips_paw.py`、食事は `clips_meal.py`、トイレは `clips_toilet.py`、くしゃみ・こすりつけなどは `clips_react.py` |
| `marks.py` | 器・砂の穴・柱・縁の位置。クリップとブラウザ版（`motion.json` の `marks`）が同じ値を使う。変えたら `npm run assets` で作り直す |
| `dynamics.py` | 体の遅れ、尾・耳・腹の揺れ |
| `cordef.py` | 補正シェイプが効く条件 |

動きだけを直すときは、次の 2 つで試せる。

```sh
KIJI_BUILD=$PWD/build uv run --python 3.12 --with numpy python scripts/bake_clips.py Walk Sit
uv run --python 3.12 --with numpy python qa/check_clips.py Walk Sit
```

ブラウザ版は、同じ計算を TypeScript で持つ（`web/src/cat/CatSkeleton.ts` など）。`solve()` を変えたら、`web/` で `npm run assets` と `npm test` を順に実行し、両者の結果を比較する。

## Web 版と同じジャンプを書き出す

`web/tools/jumps.ts` はブラウザ版の猫に実際にジャンプの入力を送り、毎秒120回、接地補正と尾の揺れまで解いた骨を記録する。高さ、踏み切り位置、押す時間を変えるときはこのファイルを編集する。

| クリップ | 台の高さ | 開始位置から縁まで |
|---|---|---|
| `Jump_Forward` | 平地 | 台なし |
| `Jump_Up_34`, `Jump_Up_64` | 34、64 cm | 前方66 cm |
| `Jump_Climb_100` | 100 cm | 前方66 cm |
| `Jump_Climb_140`, `Jump_Climb_175` | 140、175 cm | 前方66 cm |
| `Jump_Down_100`, `Jump_Down_175` | 100、175 cm の台から下へ | 前方24 cm |
| `Jump_Righting_150` | 平地の上空150 cm で逆さから開始 | 台なし |

`Jump_Righting_150` は `cat.righting()` を呼び、頭・胸・腰の順に体を返して着地する動きを記録する。`root` は高さ1.5 m から0 m へ移動する。台がないので `rise_m` と `edge_m` はともに0。

開始時の床を高さ0とし、前進と上下移動を `root` に記録する。台の奥行きは48 cm。高さの差と縁までの距離は実寸 m で、Blender の Action、GLB の animation.extras、FBX に付属する `kiji.json` の各動作に `rise_m` と `edge_m` として入る。降りるときの高さの差は負。

`scripts/jump_filter.py` が肉球の接地点を保ちながら関節の回転をならし、60 fps に変換する。壁を蹴る2本では離地と壁に触れる瞬間に合わせて約6コマ増やす。`scripts/bake_clips.py` から出る `build/clips/*.npz` を Blender と GLB で共用し、Blender の Action から FBX、FBX から Unreal の AnimSequence を作る。Web の操作用の動きは引き続き実行時に計算する。

```sh
# 跳躍の標本だけを作り、関節と接地を検査する
uv run --python 3.12 --with numpy python scripts/bake_clips.py --web-jumps
uv run --python 3.12 --with numpy python qa/check_clips.py --dir build/clips --web-jumps

# 同じ標本で GLB を作り、全フレームの骨を読み戻して照合する
npm --prefix web run assets -- --baked-jumps
```

通常の `npm run assets` は作業用コピーで跳躍を記録し直す。全形式を更新するときは `scripts/build_all.sh rig` を使う。既存の `Jump`、`Jump_Up`、`Ledge_PullUp` なども残る。Unreal でクリップを使うときは、台に合う高さと開始位置を選び、再生中に同じ移動量を二重に加えない。任意の壁に接地させる制御は各ゲーム側で行う。

## 検査

| スクリプト | 調べること |
|---|---|
| `qa/check_clips.py` | 足滑り、床へのめり込み、関節の可動域、急な動き、つなぎ目 |
| `qa/check_anatomy.py` | 膝とかかとの曲がり方、背骨と首の折れ、前腕が頭に入らないか、舌が届いているか、瞬きの回数（`check_clips.py` から呼ばれる） |
| `qa/check_balance.py` | その場で足を上げる動きで、重心が支えの足の内側にあるか |
| `qa/check_ctrl.py` `check_mesh.py` `uvcheck.py` | 操作リグ、網目、UV |
| `qa/clip_strip.py` | 動きのコマ送り画像（毛なし） |
| `qa/fur_pose.py` | 毛の付いた体で、決まったコマを描く |
