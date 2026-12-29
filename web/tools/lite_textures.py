"""軽量版の絵: 写実の版の絵を縮め、強めに圧縮する → lite_*.avif。python tools/lite_textures.py public/cat
チャンネルの並びは写実の版と同じなので、材質（src/cat/CatMaterials.ts）をそのまま使える。違いは 3 つ:
  lite_coat2 の B（毛の伸びやすさ）は、どの材質も読まないので空にする
  lite_mask  の G は R（毛筋の濃淡）の写し。R と B（毛の生えている所）だけを使う
  法線の絵は無い（毛並みに隠れて、ほとんど見えない）"""
import io, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image

DIR = sys.argv[1]
GENTLE = {'tune': 'ssim', 'deltaq-mode': '3'}  # 平らな所の弱い濃淡を残す
# 名前: (一辺, 画質, 使うチャンネル（None は空）, 書き出し方)。模様の境目と毛筋だけ細かく持ち、なだらかな値は小さくする
PLAN = {
    'coat0': (1024, 55, (0, 1, 2), None), 'coat1': (512, 75, (0, 1, 2), None), 'coat2': (512, 75, (0, 1, None), None),
    'surface': (512, 75, (0, 1, 2), None), 'skin': (1024, 55, (0, 1, 2), None), 'mask': (2048, 46, (0, 0, 2), GENTLE), 'iris': (256, 70, (0, 1, 2), None),
}


def make(name):
    side, quality, use, style = PLAN[name]
    im = Image.open(f'{DIR}/{name}.avif').convert('RGB')
    if im.width != side: im = im.resize((side, side * im.height // im.width), Image.LANCZOS)
    a = np.asarray(im)
    a = np.dstack([np.zeros(a.shape[:2], 'u1') if c is None else a[..., c] for c in use])
    f = io.BytesIO(); Image.fromarray(a).save(f, 'AVIF', quality=quality, speed=3, subsampling='4:4:4', advanced=style)
    open(f'{DIR}/lite_{name}.avif', 'wb').write(f.getvalue())
    return f'{name} {len(f.getvalue()) / 1e3:.0f} kB'


if __name__ == '__main__':
    with ProcessPoolExecutor() as pool: print('軽量の絵', ', '.join(pool.map(make, PLAN)))
