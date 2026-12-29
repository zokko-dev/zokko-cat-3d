"""軽量版の絵: 写実の版の絵を縮め、強めに圧縮する → lite_*.avif。python tools/lite_textures.py public/cat
チャンネルの並びは写実の版と同じなので、材質（src/cat/CatMaterials.ts）をそのまま使える。違いは 4 つ:
  lite_coat2 の B（毛の伸びやすさ）は、どの材質も読まないので空にする
  lite_mask  の G は R（毛筋の濃淡）の写し。R と B（毛の生えている所）だけを使う
  lite_mask  の B は、耳の付け根の細い地肌も毛とみなす。写実では長い毛に隠れる所で、そのままだと桃色の線に見える
  法線の絵は無い（毛並みに隠れて、ほとんど見えない）"""
import io, os, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import binary_dilation, gaussian_filter, label

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pack import unpack

DIR = sys.argv[1]
GENTLE = {'tune': 'ssim', 'deltaq-mode': '3'}  # 平らな所の弱い濃淡を残す
# 名前: (一辺, 画質, 使うチャンネル（None は空）, 書き出し方)。模様の境目と毛筋だけ細かく持ち、なだらかな値は小さくする
PLAN = {
    'coat0': (1024, 55, (0, 1, 2), None), 'coat1': (512, 75, (0, 1, 2), None), 'coat2': (512, 75, (0, 1, None), None),
    'surface': (512, 75, (0, 1, 2), None), 'skin': (1024, 55, (0, 1, 2), None), 'mask': (2048, 46, (0, 0, 2), GENTLE), 'iris': (256, 70, (0, 1, 2), None),
}


def ear_roots(hairy):
    """耳の付け根の地肌: 毛が無く、耳のように薄くもない島のうち、薄い所（surface の B）に寄り添う物"""
    z = len(hairy); _, body = unpack(DIR + '/mesh'); at = body['body.uv'].reshape(-1, 2) / 65535 * (z - 1)
    used = Image.new('L', (z, z)); draw = ImageDraw.Draw(used)
    for t in body['body.index'].reshape(-1, 3): draw.polygon([tuple(p) for p in at[t]], fill=255)
    thin = np.asarray(Image.open(f'{DIR}/surface.avif').convert('RGB').resize((z, z), Image.LANCZOS))[..., 2] > 51
    isle, n = label((np.asarray(used) > 0) & (hairy < 102) & ~thin); size, near = np.bincount(isle.ravel(), minlength=n + 1), np.bincount(isle[binary_dilation(thin, iterations=z // 85)], minlength=n + 1)
    pick = (near > size * .25) & (size > 40); pick[0] = False
    return gaussian_filter(binary_dilation(pick[isle], iterations=z // 256).astype(float), z / 1024)


def make(name):
    side, quality, use, style = PLAN[name]
    im = Image.open(f'{DIR}/{name}.avif').convert('RGB')
    if im.width != side: im = im.resize((side, side * im.height // im.width), Image.LANCZOS)
    a = np.array(im)
    if name == 'mask': a[..., 2] = np.maximum(a[..., 2], ear_roots(a[..., 2]) * 255)
    a = np.dstack([np.zeros(a.shape[:2], 'u1') if c is None else a[..., c] for c in use])
    f = io.BytesIO(); Image.fromarray(a).save(f, 'AVIF', quality=quality, speed=3, subsampling='4:4:4', advanced=style)
    open(f'{DIR}/lite_{name}.avif', 'wb').write(f.getvalue())
    return f'{name} {len(f.getvalue()) / 1e3:.0f} kB'


if __name__ == '__main__':
    with ProcessPoolExecutor() as pool: print('軽量の絵', ', '.join(pool.map(make, PLAN)))
