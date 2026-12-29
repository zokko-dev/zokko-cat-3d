#!/bin/zsh
# 骨・操作リグ・動きを通しで作り直して検査する（全体で1分弱）。
#   scripts/run_rig_anim.sh            … build/40_uv.blend → build/50_rig.blend → build/80_cat.blend
#   scripts/run_rig_anim.sh "" 70_groom.blend … 毛を付けた後のファイルに動きだけ焼き直す（50 は飛ばす）
set -e; cd "$(dirname "$0")/.."; B=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}; f(){ grep -vE '^$|Read blend|Blender (quit|5)|^Info' || true }; PY=(uv run --quiet --python 3.12 --with numpy python)
if [[ -z $2 ]]; then $B -b --factory-startup build/40_uv.blend --python scripts/50_rig.py -- build/50_rig.blend 2>&1 | f; $B -b --factory-startup build/50_rig.blend --python qa/check_ctrl.py 2>&1 | grep -E '静止|NG|合格|cycle' || true; SRC=build/50_rig.blend; else SRC=build/$2; fi
$B -b --factory-startup $SRC --python scripts/80_anim.py -- build/80_cat.blend 2>&1 | f | cut -c1-200
$PY qa/check_clips.py
