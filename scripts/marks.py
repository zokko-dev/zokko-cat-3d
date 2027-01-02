"""動きの中の物の位置。長さは作業寸法で、猫の根元から測る（x が猫の左、-y が前、z が上）。
クリップ（clips_*.py）、ブラウザ版（web/tools/clips.py が motion.json の marks に書く）、確認用の絵（qa/clip_strip.py）が、どれもここだけを見る。
変えたら npm run assets で素材を作り直す。舞台の置き物（web/src/viewer/Solids.ts）の大きさとのずれは web/tests/daily.test.ts が見つける。"""
BOWL=dict(y=-.460,r=.098,h=.062,food=.042,water=.046)                 # 器：中心の前後, 外の半径, 縁の高さ, 盛ったご飯の高さ, 水面の高さ
SAND=dict(dig=-.360,squat=.130)                                       # 砂の穴の中心（前後）：掘る・砂をかけるとき, しゃがむとき（clips_toilet.py の squat() の、尻の下）
RUB=dict(x=.262,y=-.430,r=.117)                                       # 頬をこすりつける柱の中心と半径（左側にある）
LEDGE=dict(y=-.56,z=1.06,hand=(.064,-.030,.020))                      # 掴まる縁の前後と高さ, 縁から見た前足（左）
