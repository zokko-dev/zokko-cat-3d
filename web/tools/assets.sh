#!/bin/zsh
# ブラウザ用の素材を全部作り直す: npm run assets
#   入力は ../build ../textures ../scripts。ほかの工程が書いている途中かもしれないので、写しを取り、そろっていることを確かめてから使う。
#   KIJI=別の場所 を渡すと、そこの scripts/ build/ textures/ から作る。
#   絵画調の素材（paint*）は ../textures/paint と ../build/64_tufts.npz から作る。塗りだけを直したときは npm run assets:paint（約 20 秒）。
set -e; setopt pipefail
cd "$(dirname "$0")/.."; WEB=$PWD; KIJI=${KIJI:-$WEB/..}; W=$WEB/.work; OUT=$W/out; B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
P() { uv run --quiet --python 3.12 --with numpy --with scipy --with 'pillow>=11.3' python "$@" }
IN=(surf.npz 70_groom.npz skeleton.json rig_meta.json rest.json cor.npz 80_cat.blend)
rm -rf $W/scripts $W/build $W/textures $OUT; mkdir -p $W/build $W/textures $OUT public/cat

# 書き込み中のファイルをつかまないよう、写す前後で日付と大きさが変わらないことを確かめる
stamp() { (cd $KIJI && stat -f '%N %m %z' build/$^IN build/clips/*.npz textures/T_Kiji_*.png scripts/*.py) }
for i in {1..20}; do
  a=$(stamp); cp $KIJI/build/$^IN $W/build/; rm -rf $W/build/clips; cp -R $KIJI/build/clips $W/build/clips; cp $KIJI/textures/T_Kiji_*.png $W/textures/; rm -rf $W/scripts; mkdir $W/scripts; cp $KIJI/scripts/*.py $W/scripts/
  [[ "$a" == "$(stamp)" ]] && break; echo "書き込み中のようなので待ちます ($i)"; sleep 15
done

$B -b --factory-startup $W/build/80_cat.blend --python tools/parts.blend.py -- $W/parts.npz > $W/blender.log 2>&1 && grep -q '^PARTS' $W/blender.log || { tail -20 $W/blender.log; exit 1; }
P tools/build_assets.py $W $W $OUT
# 絵画調。毛束は、無いか形より古ければその場で作り直す（../build には書かない）
if [[ -f $KIJI/textures/paint/T_KijiP_BaseColor.png ]]; then
  cp -R $KIJI/textures/paint $W/textures/paint; T=$KIJI/build/64_tufts.npz
  if [[ -f $T && $T -nt $KIJI/build/surf.npz && $T -nt $KIJI/build/cor.npz ]]; then cp $T $W/build/; else echo "毛束を作り直します"; KB=$KIJI/build/ P $W/scripts/64_tufts.py $W/build/64_tufts.npz $W/textures/paint; fi
  P tools/paint_assets.py $W $OUT $OUT
else echo "textures/paint が無いので、絵画調の素材は前のまま残します（作り直すには ../scripts/63_paint.py）"; fi
node tools/lod.ts $OUT
node tools/lite.ts $OUT; P tools/lite_textures.py $OUT                       # 軽量版。これだけを直したときは npm run assets:lite（約 3 秒）
P tools/glb.py $W $W $OUT $OUT/kijishiro.glb
node tools/validate.ts $OUT/kijishiro.glb
# 毛を植えたときの面と乱数、毛流れをまとめる（約 1.2 MB。戻すのは src/cat/FurCodec.ts）
P tools/groom_hints.py $W $W/hints.bin; node tools/fur_pack.ts $OUT $W/hints.bin $W/fur.pack embed $W/groom_pos.bin; mv $W/fur.pack $OUT/fur.bin
cp $OUT/* public/cat/                                                  # 全部できてから差し替える
cp $W/clips.json $W/clips.bin dev/                                    # dev/render.html が使う、焼いた動き
[[ -f tools/clips.py ]] && uv run --quiet --python 3.12 --with numpy python tools/clips.py
rm -rf $W/{scripts,build,textures,out} $W/parts.npz $W/clips.* $W/hints.bin $W/groom_pos.bin  # 写しは残さない（coat_check.bin だけ残る）
du -ch public/cat/* | tail -1; echo "素材 完了 ${SECONDS}s"
