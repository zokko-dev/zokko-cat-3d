# キジ白 UE 5.9 版

`KijishiroLab` が UE のプロジェクト、`Tools` が書き出し・取り込み・撮影の道具です。

アセット（`Content`）は [Releases](https://github.com/zokko-dev/zokko-cat-3d/releases) の `zokko-cat-3d-unreal.zip` にあります。リポジトリの一番上で展開すると、`ue/KijishiroLab/Content` に入ります。Mac でだけ動かしています。

```bash
ue/Tools/kiji.sh build                                      # C++ を組み立てる
ue/Tools/kiji.sh py ue/Tools/import_all.py $PWD/export      # export/ を全部取り込む
ue/Tools/kiji.sh play                                       # 猫を操作する
```

## 画風の切り替え（写実・絵画調）

骨・動き・当たり判定は共通で、見た目だけが替わります。初期値は写実です。

| 場面 | 方法 |
|---|---|
| 操作中 | `T` キー。押すたびに写実と絵画調が入れ替わる |
| エディター | `KijishiroCat` を選び、詳細パネルの Kijishiro > Style |
| Blueprint・C++ | `SetStyle(EKijiStyle::Painted)`。切り替わると `OnStyleChanged` が呼ばれる |
| 撮影 | shots の JSON に `"style": "painted"` を書く。書かなければ写実 |

写実と絵画調を同じ場面で撮るには `ue/Tools/kiji.sh shots ue/Tools/style.json 1500 1125` を流します。画像は `KijishiroLab/Saved/Style` に出ます。

絵画調の素材はソフト参照なので、写実のまま使うかぎり読み込まれません。最初に切り替えた瞬間だけ読み込みが入ります。気になる場合は、場面の読み込み中に一度切り替えておきます。

### 替わるもの

| | 写実 | 絵画調 |
|---|---|---|
| 体の材質 | `M_Kiji_*` | `M_KijiP_*`（`DA_Kijishiro` の Paint にスロット名ごとの割り当て） |
| 毛 | ストランド、離れるとカード | 葉の形の毛束 `SK_Kiji_Tufts`（3 段。いちばん遠い段では消える） |
| 頭・目 | 等倍 | 頭 1.07 倍、目はさらに 1.08 倍 |
| 接触影（画面空間） | あり | なし。ひげの根元に黒い短冊が出るため |

食べる・飲む・顔を洗うなど、口や前足が物や顔に触れる動きの間は、頭を等倍へ戻します。対象は `DA_Kijishiro` の TrueHead です。

### 陰影の作り方

エンジンの標準の光（Default Lit）をそのまま使い、落ちる影・環境光・Lumen もそのまま受けます。材質の側で次の 4 つだけを足しています。式は `Tools/materials.py` の `BAND` と `GLOW` です。

1. **段**: 法線を主光に対して 3 段（陰・中・明）へ寄せる。標準の拡散反射がそのまま段になる。
2. **陰の色**: 青紫に寄せた地の色を自己発光で足し、陰が黒く沈まないようにする。
3. **縁取り**: 主光の反対側と上の輪郭に、毛の色を帯びた暖かい光を足す。
4. **目の光点**: 角膜の面に、カメラから見て瞳孔の左上に大きいもの、右下に弱いものを描く。

瞳孔は、日なたでも細い線にならないよう、絵画調のときだけ下限（.3）を持たせています（`AKijishiroCat::Dilate`）。

主光の向きと強さは、`AKijishiroCat::PaintLight` がいちばん強い平行光から求め、猫ごとに Custom Primitive Data（0〜10 番）で渡します。体の中心から主光へ線判定をするので、建物の影に入ると足す光も弱まります。平行光も空も無い場面では、普通の PBR に戻ります。

### 調整する値

| 値 | 場所 | 働き |
|---|---|---|
| ShadeLift (.14) | `DA_Kijishiro`（取り込みのたびに `materials.py` の `SHADE_LIFT` が入る） | 陰の明るさ。大きいほど平らで明るい。日なたの明るさは変わらない |
| HeadScale / EyeScale | `DA_Kijishiro` | 頭と目の倍率 |
| Gain (.44) | `M_KijiP_body`・`tuft`・`part`・`eye` | 塗りの明るさ。露出の違う場面へ持っていくときに合わせる |
| Saturation (.94)・MidTone (.74)・Rim (.85) | `M_KijiP_body`・`tuft`・`part` | 彩度、中の段の明るさ、縁取りの強さ |

材質は取り込みのたびに `materials.py` から組み直されるので、残したい値は `materials.py` に書きます。

### 作り直し

塗りや毛束だけを直したときは、次の順に流します。写実版のアセットには触りません。

```bash
P(){ uv run --quiet --python 3.12 --with numpy --with scipy --with pillow python "$@"; }
P scripts/63_paint.py && P scripts/64_tufts.py              # 塗り → 毛束
blender -b --factory-startup build/85_nofur.blend --python ue/Tools/export_cat.py -- export tufts --tufts build/64_tufts.npz
cp textures/paint/T_KijiP_*.png export/textures/
ue/Tools/kiji.sh py ue/Tools/import_all.py $PWD/export paint
```

体の形・骨・補正シェイプを変えたときは `scripts/build_all.sh` を流すと、絵画調も一緒に作り直されます。毛束は体の三角形と補正シェイプを写しているので、体だけを直すと合わなくなります。

### 制限

- 塗りはキジ白だけです。毛色の切り替えには対応していません。
- 主光は 1 つです。ほかの光は段になった法線のまま普通に当たります。
- 陰に足す色と縁取りは自己発光なので、色の付いた照明を当てても、そこだけは色が変わりません。
