#!/bin/zsh
# 全工程を通しで作り直す: scripts/build_all.sh [開始段階]   段階: mesh rig look export ue
#   絵画調の塗り(63)と毛束(64)は look で作り、export と ue で写実版と一緒に渡る
#   mesh  網目(20)→顔と部品(30,31)→UV(40)    rig  骨・補正・動き(50,80)   look  毛・テクスチャ・カード(45,61,62,70,75)と編集用ファイル(85)
#   export  export/ へ FBX・毛・画像・kiji.json        ue  UE プロジェクトへ取り込み
set -e; TRAPZERR(){ echo "失敗: 途中で止まりました。build/log の新しいログを見てください"; tail -n 2 $(ls -t build/log/*.log | head -2) }; cd "$(dirname "$0")/.."; R=$PWD; B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}; L=build/log; mkdir -p $L export/{mesh,anim,groom,textures}; P(){ uv run --quiet --python 3.12 --with numpy --with scipy --with scikit-image --with pillow python "$@" }; bl(){ $B -b --factory-startup "$@" }
ok(){ grep -qE 'Error|Traceback' $1 && { echo "失敗: $1"; grep -E 'Error|Traceback' $1 | head -5; exit 1; } || echo "[$((SECONDS))s] $2" }
ST=(mesh rig look export ue); from=${1:-mesh}; on=0
for s in $ST; do [[ $s == $from ]] && on=1; [[ $on == 0 ]] && continue
 case $s in
 mesh) scripts/run_mesh.sh > $L/mesh.log 2>&1; ok $L/mesh.log 網目; P qa/check_form.py build/10_skin.npz | grep -E 'NG|合格'; bl build/40_uv.blend --python scripts/45_surf.py -- build/surf.npz 2048 > $L/surf.log 2>&1; ok $L/surf.log 表面; P qa/uvcheck.py build/surf.npz 2>/dev/null;;
 rig) scripts/run_rig_anim.sh > $L/rig.log 2>&1 & W=$!; [[ $from == rig ]] && wait $W || true;;
 look) P scripts/62_eye.py & P scripts/61_maps.py 4096 > $L/maps.log 2>&1 & P scripts/70_groom.py build/surf.npz build/70_groom.npz 320000 1.2 > $L/groom.log 2>&1; P scripts/70_groom.py build/surf.npz build/70_groom_ue.npz ${UE_N:-240000} 1.40 1.10 .36 >> $L/groom.log 2>&1; P scripts/75_cards.py build/70_groom_ue.npz build/surf.npz build/75_cards.npz textures/T_Kiji_Cards.png >> $L/groom.log 2>&1; wait
   P ue/Tools/far_bake.py build/70_groom_ue.npz textures/T_Kiji_BaseColor.png textures/T_Kiji_Far_BaseColor.png > $L/far.log 2>&1; ok $L/maps.log テクスチャ; ok $L/groom.log 毛; ok $L/rig.log リグと動き
   P scripts/63_paint.py > $L/paint.log 2>&1; P scripts/64_tufts.py >> $L/paint.log 2>&1; ok $L/paint.log 絵画調の塗りと毛束      # 補正シェイプ（rig）と遮蔽（61）ができてから
   bl build/80_cat.blend --python scripts/85_look.py -- build/85_kiji.blend > $L/look.log 2>&1 & bl build/80_cat.blend --python scripts/85_look.py -- build/85_nofur.blend - > $L/nofur.log 2>&1 & wait; ok $L/look.log 編集用ファイル;;
 export) E(){ bl build/85_nofur.blend --python ue/Tools/export_cat.py -- export $1 --cards build/75_cards.npz --tufts build/64_tufts.npz > $L/export_$2.log 2>&1 }; E mesh mesh & E anim,json anim & P ue/Tools/groom_to_abc.py build/70_groom_ue.npz export/groom/GR_Kiji.abc > $L/abc.log 2>&1 & wait; cp textures/T_Kiji_*.png textures/paint/T_KijiP_*.png export/textures/; for f in export_mesh export_anim abc; do ok $L/$f.log $f; done;;
 ue) ue/Tools/kiji.sh py ue/Tools/import_all.py $R/export > $L/import.log 2>&1 || true; grep -E 'KIJI (ALL|set|SK_Kiji slots)|Traceback' $L/import.log | sed 's/.*KIJI/KIJI/' | cut -c1-200;;
 esac; done; echo "完了 $((SECONDS))s"
