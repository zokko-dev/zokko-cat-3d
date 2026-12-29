"""LOD の切り替わる距離で、前後 2 段の色と輪郭の差を測る（lodmatch.json の画像を使う）。
uv run --quiet --python 3.12 --with numpy --with scipy --with pillow python lod_match.py <Saved/LodMatch>"""
import sys, glob, os, numpy as np; from PIL import Image; from scipy.ndimage import binary_closing, binary_fill_holes as fill, label
D = sys.argv[1]; lin = lambda a: np.where(a <= .04045, a/12.92, ((a+.055)/1.055)**2.4); rd = lambda p: lin(np.asarray(Image.open(p).convert('RGB'), 'f4')/255)
M = np.array([[.4124, .3576, .1805], [.2126, .7152, .0722], [.0193, .1192, .9505]])
def big(m): l, n = label(m); c = np.bincount(l.ravel()); c[0] = 0; return l == c.argmax()      # いちばん大きなかたまり＝猫だけ
def lab(c): t = (M @ c)/[.9505, 1, 1.089]; f = np.where(t > .008856, np.cbrt(t), 7.787*t+16/116); return np.array([116*f[1]-16, 500*(f[0]-f[1]), 200*(f[1]-f[2])])
for bg in sorted(glob.glob(D+'/*_bg.png')):
    k = bg[:-7]; a, b = sorted(glob.glob(k+'_lod?.png')); B, X, Y = rd(bg), rd(a), rd(b); m = [big(fill(binary_closing(np.abs(q-B).max(-1) > .035, iterations=1))) for q in (X, Y)]; h = m[0].shape[0]
    # 影を除く：体の画素だけ（床より上に写る部分）を、両方に共通する範囲で比べる
    both = m[0] & m[1]; ca, cb = X[both].mean(0), Y[both].mean(0); de = np.linalg.norm(lab(ca)-lab(cb))
    print(f"{os.path.basename(k):16s} {a[-8:-4]}→{b[-8:-4]} 画素 {both.sum():6d}  平均色の差 ΔE76 {de:5.2f}  明るさ比 {cb.sum()/ca.sum():.3f}  RGB 比 {np.round(cb/ca, 3)}  輪郭の重なり IoU {both.sum()/(m[0] | m[1]).sum():.3f}")
