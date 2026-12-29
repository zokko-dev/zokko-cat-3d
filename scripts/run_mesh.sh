#!/bin/bash
# 網目 → 顔・部品 → UV。 scripts/run_mesh.sh [20|30|40]（途中から始めるときは番号。既定は 20）。皮膚の形 build/10_skin.npz は配布データを使う
set -eo pipefail; cd "$(dirname "$0")/.."; BL=${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}; N=${1:-20}; B="$BL -b --factory-startup --python-exit-code 1"
f() { grep -v "^Blender\|^$\|^Info\|Read blend\|quit" || true; }
[ "$N" -le 20 ] && $B --python scripts/20_retopo.py -- build/10_skin.npz build/20_retopo.npz 2>&1 | f
[ "$N" -le 30 ] && $B --python scripts/30_face.py -- build/20_retopo.npz build/30_parts.blend 2>&1 | f
$B build/30_parts.blend --python scripts/40_uv.py -- build/40_uv.blend 2>&1 | f
$B build/40_uv.blend --python qa/check_mesh.py 2>&1 | f
