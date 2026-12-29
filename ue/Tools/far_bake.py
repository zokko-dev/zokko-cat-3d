"""LOD3 用に、毛の色を body の UV へ平均して焼く。ストランドと同じ色から作るので、遠景で色が変わらない。
uv run --quiet --python 3.12 --with numpy --with scipy --with pillow python far_bake.py <groom.npz> <地の BaseColor.png> <出力.png> [2048]"""
import sys, numpy as np; from PIL import Image; from scipy.ndimage import gaussian_filter as G


def bake(d, base, size=2048):
    c, uv = np.asarray(d['counts']), np.asarray(d['rootuv'], 'f8'); first = np.r_[0, np.cumsum(c)[:-1]]; col = np.asarray(d['color'], 'f8'); w = np.asarray(d['width'], 'f8')
    if len(col) != len(c):                                    # 外から見えるのは毛先側。先の 6 割を太さの重みで平均
        k = np.arange(len(col))-np.repeat(first, c); t = k/np.repeat(np.maximum(c-1, 1), c); m = w*np.clip((t-.25)/.35, 0, 1)
        col = np.stack([np.add.reduceat(col[:, i]*m, first) for i in range(3)], 1)/np.add.reduceat(m, first)[:, None]
    P = np.asarray(d['P'], 'f8'); L = np.linalg.norm(P[first+c-1]-P[first], axis=1); area = L*np.maximum.reduceat(w, first)
    x, y = (uv[:, 0]*size).astype(int).clip(0, size-1), ((1-uv[:, 1])*size).astype(int).clip(0, size-1); acc = np.zeros((size, size, 4)); np.add.at(acc, (y, x), np.c_[col*area[:, None], area])
    base = np.asarray(base.convert('RGB').resize((size, size), Image.LANCZOS), 'f8')/255; base = np.where(base <= .04045, base/12.92, ((base+.055)/1.055)**2.4); out, have = np.zeros_like(base), np.zeros((size, size, 1))
    for s in (3, 6, 14, 30):                                  # 毛の多い所は細かく、まばらな所は広く平均
        b = np.stack([G(acc[..., i], s) for i in range(4)], -1)*2*np.pi*s*s; full = np.clip(b[..., 3:]/(np.median(area)*4), 0, 1); a = full*(1-have); out += a*b[..., :3]/np.maximum(b[..., 3:], 1e-12); have += a
    out += (1-have)*base; lum = lambda q: (q @ [.2126, .7152, .0722])[..., None]
    fine = lum(base)/np.maximum(np.stack([G(lum(base)[..., 0], 8)], -1), 1e-4); out *= np.clip(fine, .6, 1.6)**.6    # 地の図の細かな毛筋だけを戻す
    out = out.clip(0, 1); return Image.fromarray((np.where(out <= .0031308, out*12.92, 1.055*out**(1/2.4)-.055)*255+.5).astype('u1'))


if __name__ == '__main__': bake(np.load(sys.argv[1]), Image.open(sys.argv[2]), int(sys.argv[4]) if len(sys.argv) > 4 else 2048).save(sys.argv[3])
