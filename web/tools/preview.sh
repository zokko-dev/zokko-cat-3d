#!/bin/zsh
# 動いているアプリの一覧画像を preview/ に作り直す: npm run sheets
#   止まった場面は shoot.mjs、キー操作の流れは drive.mjs で撮る。
set -e
cd "$(dirname "$0")/.."; O=preview; mkdir -p $O
S() { node tools/shoot.mjs $O/$1.jpg --base "quality=ultra&$2" "${@:3}" }
D() { node tools/drive.mjs $O/$1.jpg "$2" --size 466x320 --cols 3 --base "quality=ultra&$3" "${@:4}" }

S idle 't=1.5' --size 700x520 --cols 2 view=front view=left view=back view=face
S walk 'view=left&dist=1.5' --size 350x250 --cols 4 'clip=Walk&t=2:2.7:0.09'
S run 'view=left&dist=1.75' --size 350x250 --cols 4 'clip=Run&t=1.1:1.43:0.044'
S rest 'view=three' --size 466x340 --cols 3 'clip=Sit&t=4' 'clip=Loaf&t=9' 'clip=LieDown&t=6' 'clip=Sleep&t=12&dist=1' 'clip=Sleep_Side&t=9&view=left&dist=1.25' 'clip=Purr&t=5&view=face&dist=.75'
S groom 'view=three' --size 466x340 --cols 3 'clip=Groom_Paw&t=4' 'clip=Groom_Body&t=4.2' 'clip=Groom_Leg&t=4.5' 'clip=WashFace&t=4.2' 'clip=ScratchEar&t=2.8' 'clip=Stretch&t=2'
S light 't=1.5' --size 466x340 --cols 3 'light=back&view=three' 'light=back&time=evening&view=left' 'light=back&time=evening&view=face' 'time=morning&view=three' 'time=noon&light=sun&view=three' 'time=night&view=three'
S coats 't=1.5&dist=1.15&yaw=44' --size 350x280 --cols 4 'coat=kijishiro,kijitora,chatora,mike,hachiware,black,white,mainecoon' 'kitten=1' 'kitten=1&view=face&dist=.55&yaw=20' 'coat=mainecoon&build=1&clip=Sit&t=4' 'coat=white&eye=blue&view=face&dist=.5&yaw=20'
S style 'view=three' --size 350x280 --cols 6 't=1.5&style=real,paint,lite' 'clip=Sit&t=4&style=real,paint,lite' 'clip=Walk&t=2.2&view=left&dist=1.5&style=real,paint,lite' 't=1.5&view=face&style=real,paint,lite' 'clip=Sleep&t=12&dist=1&style=real,paint,lite' 't=1.5&time=evening&light=back&style=real,paint,lite' 't=1.5&coat=mike&style=real,paint,lite' 't=1.5&coat=black&style=real,paint,lite'
S face 'view=face' --size 466x380 --cols 3 't=1.5&yaw=0' 'clip=Yawn&t=2.8' 'clip=Hiss&t=1' 'emotion=alert&t=2' 'emotion=sleepy&t=3' 'clip=Meow&t=.7'
# 台へ跳び乗る → 降りる、走りながら跳ぶ、階段と坂
D jump '0.1:Space 2.9:Space 5.4:+D' 'at=1.1,-0.28,102&yaw=-90&dist=1.9&pitch=8' --t 0.5:8.4:0.5
D runjump '0.1:+D 0.1:+Shift 1.2:Space 4:-Shift' 'at=-3,3.4,90&yaw=-90&dist=1.8&props=0' --t 1.38:2.05:0.06
D stairs '0.1:+D' 'at=-0.35,-2.15,90&yaw=-90&dist=1.9&pitch=8' --t 0.5:6:0.5
D turn '0.2:+W 1.5:-W 1.5:+S 2.8:-S' 'yaw=0&pitch=35&dist=1.7&props=0' --t 0.3:3.05:0.25
