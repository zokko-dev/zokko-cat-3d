#!/bin/zsh
# ブラウザ用の素材を全部作り直す: npm run assets
# KIJI で scripts/ build/ textures/ のあるディレクトリを指定できる。
set -e
setopt pipefail
cd "$(dirname "$0")/.."
KIJI=${KIJI:-$PWD/..}
B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}
mkdir -p .work public/cat
W=$(mktemp -d "$PWD/.work/assets.XXXXXXXX")
trap 'rm -rf "$W"' EXIT
OUT=$W/out
mkdir $W/build $W/textures $OUT

P() { uv run --quiet --python 3.12 --with numpy --with scipy --with 'pillow>=11.3' python "$@" }
IN=(skin.npz surf.npz 70_groom.npz skeleton.json rig_meta.json rest.json cor.npz 80_cat.blend)

# 制作中のファイルを混ぜないよう、コピー前後の更新時刻とサイズを比較する。
stamp() { (cd $KIJI && stat -f '%N %m %z' build/$^IN build/clips/*.npz textures/T_Kiji_*.png scripts/*.py) }
for i in {1..20}; do
  a=$(stamp)
  rm -rf $W/build/clips $W/scripts
  mkdir $W/scripts
  cp $KIJI/build/$^IN $W/build/
  cp -R $KIJI/build/clips $W/build/
  cp $KIJI/textures/T_Kiji_*.png $W/textures/
  cp $KIJI/scripts/*.py $W/scripts/
  [[ "$a" == "$(stamp)" ]] && break
  if (( i == 20 )); then echo "入力ファイルの更新が続くため中止します" >&2; exit 1; fi
  sleep 15
done

if ! $B -b --factory-startup $W/build/80_cat.blend --python-exit-code 1 --python tools/parts.blend.py -- $W/parts.npz > $W/blender.log 2>&1; then
  tail -20 $W/blender.log
  exit 1
fi
# 同じビルドの制御値で跳び、GLB には接地補正まで含めた骨を入れる。
P tools/clips.py $W
if [[ $1 != --baked-jumps ]]; then
  KIJI_BUILD=$W/build P ../scripts/bake_clips.py --web-jumps $OUT
fi
P ../qa/check_clips.py --dir $W/build/clips --web-jumps
P tools/build_assets.py $W $W $OUT

if [[ -f $KIJI/textures/paint/T_KijiP_BaseColor.png ]]; then
  cp -R $KIJI/textures/paint $W/textures/paint
  T=$KIJI/build/64_tufts.npz
  if [[ -f $T && $T -nt $KIJI/build/surf.npz && $T -nt $KIJI/build/cor.npz ]]; then
    cp $T $W/build/
  else
    echo "毛束を作り直します"
    KB=$KIJI/build/ P $W/scripts/64_tufts.py $W/build/64_tufts.npz $W/textures/paint
  fi
  P tools/paint_assets.py $W $OUT $OUT
else
  echo "textures/paint が無いので、絵画調の素材は前のまま残します（作り直すには scripts/63_paint.py）"
fi

node tools/lod.ts $OUT
node tools/lite.ts $OUT
P tools/lite_textures.py $OUT
P tools/glb.py $W $W $OUT $OUT/kijishiro.glb
node tools/validate.ts $OUT/kijishiro.glb
P ../qa/check_jumps.py $W/build $OUT/kijishiro.glb

# 毛を植えた面と乱数、毛流れをまとめる（復元は src/cat/FurCodec.ts）
P tools/groom_hints.py $W $W/hints.bin
node tools/fur_pack.ts $OUT $W/hints.bin $W/fur.pack embed $W/groom_pos.bin
mv $W/fur.pack $OUT/fur.bin

# 全工程が成功してから公開用の素材と検査データを更新する。
cp $OUT/* public/cat/
mv $W/solved.json tests/
mv $W/coat_check.bin .work/
echo "素材 完了 ${SECONDS}s"
