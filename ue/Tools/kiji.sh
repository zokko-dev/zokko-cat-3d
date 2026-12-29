#!/bin/bash
# キジ白の UE 作業の入口。利用者のエディタには触れず、画面にも出さない。
#   kiji.sh build | py <script.py> [引数] | shots <shots.json> [幅 高さ] | play | editor
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
engine="${UE_ROOT:-/Users/Shared/Epic Games/UE_5.9}/Engine"
project="$here/../KijishiroLab/KijishiroLab.uproject"
project="$(cd "$(dirname "$project")" && pwd)/KijishiroLab.uproject"
editor="$engine/Binaries/Mac/UnrealEditor.app/Contents/MacOS/UnrealEditor"
quiet=(-unattended -nosplash -nosound -NoFocus -stdout -FullStdOutLogOutput)
action="${1:-}"; [ $# -gt 0 ] && shift
case "$action" in
  build) exec bash "$engine/Build/BatchFiles/Mac/Build.sh" KijishiroLabEditor Mac Development "-Project=$project" -WaitMutex "$@" ;;
  py) script="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"; shift
      KIJI_ARGS="$*" exec "$engine/Binaries/Mac/UnrealEditor-Cmd" "$project" -run=pythonscript "-script=$script" "${quiet[@]}" -AllowCommandletRendering ;;
  shots) list="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"; w="${2:-1280}"; h="${3:-720}"
      exec "$editor" "$project" /Game/Kijishiro/Maps/Studio -game -RenderOffscreen -windowed -ForceRes "-ResX=$w" "-ResY=$h" -NoVSync \
        "${quiet[@]}" "-KijiShots=$list" -dpcvars=r.HairStrands.AsyncLoad=0,r.HairStrands.Strands.BulkData.AsyncLoading=0 "-ExecCmds=r.ScreenPercentage ${KIJI_SP:-100},t.MaxFPS 0${KIJI_CMDS:+,$KIJI_CMDS}" ;;
  play) exec "$editor" "$project" /Game/Kijishiro/Maps/Studio -game -windowed -ResX=1440 -ResY=900 "$@" ;;
  editor) exec "$editor" "$project" "$@" ;;
  *) echo 'Usage: kiji.sh build|py|shots|play|editor' >&2; exit 2 ;;
esac
