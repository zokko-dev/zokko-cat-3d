# 作り方

猫は、形の上に骨・補正・毛・動きを順に足して作る。どの工程もスクリプトで、途中からやり直せる。

## 用意するもの

- macOS、Blender 5.3（`/Applications/Blender.app`。別の場所なら環境変数 `BLENDER`）、[uv](https://docs.astral.sh/uv/)
- [Releases](https://github.com/zokko-dev/zokko-cat-3d/releases) の `kijishiro-build.zip`。リポジトリのルートで展開すると、`build/` と `textures/` ができる
- ブラウザ版の素材を作る場合は Node.js 24（推奨）
- `scripts/build_all.sh` を使う場合は、最後の取り込みに Unreal Engine 5.9 が必要（`/Users/Shared/Epic Games/UE_5.9`。別の場所なら `UE_ROOT`）

網目の生成は配布済みの皮膚の形（`build/10_skin.npz`）と骨の位置（`build/skeleton_base.json`）を入力にする。

## 流れ

```sh
scripts/build_all.sh rig       # 骨 → 補正 → 動き → 毛 → 書き出し → Unreal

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
| `dynamics.py` | 体の遅れ、尾・耳・腹の揺れ |
| `cordef.py` | 補正シェイプが効く条件 |

動きだけを直すときは、次の 2 つで試せる。

```sh
KIJI_BUILD=$PWD/build uv run --python 3.12 --with numpy python scripts/bake_clips.py Walk Sit
uv run --python 3.12 --with numpy python qa/check_clips.py Walk Sit
```

ブラウザ版は、同じ計算を TypeScript で持つ（`web/src/cat/CatSkeleton.ts` など）。`solve()` を変えたら、`web/` で `npm run assets` と `npm test` を順に実行し、両者の結果を比較する。

## 検査

| スクリプト | 調べること |
|---|---|
| `qa/check_clips.py` | 足滑り、床へのめり込み、関節の可動域、急な動き、つなぎ目 |
| `qa/check_anatomy.py` | 膝とかかとの曲がり方、背骨と首の折れ、前腕が頭に入らないか、舌が届いているか、瞬きの回数（`check_clips.py` から呼ばれる） |
| `qa/check_balance.py` | その場で足を上げる動きで、重心が支えの足の内側にあるか |
| `qa/check_ctrl.py` `check_mesh.py` `uvcheck.py` | 操作リグ、網目、UV |
| `qa/clip_strip.py` | 動きのコマ送り画像（毛なし） |
| `qa/fur_pose.py` | 毛の付いた体で、決まったコマを描く |
