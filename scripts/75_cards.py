"""ストランドの毛束から毛カード（LOD1, LOD2）と、その網の画像を作る。向き・長さ・色は束の平均を継ぐので、切り替えても見え方が変わりにくい。
uv run --quiet --python 3.12 --with numpy --with scipy --with pillow python scripts/75_cards.py build/70_groom.npz build/surf.npz build/75_cards.npz textures/T_Kiji_Cards.png"""
import numpy as np, sys; from PIL import Image, ImageDraw, ImageFilter; from scipy.spatial import cKDTree
gz, sz, oz, png = sys.argv[1:5]; d, b = np.load(gz), np.load(sz); M = len(d['counts']); K = int(d['counts'][0]); k = d['group'] != 3; P = d['P'].reshape(M, K, 3)[k].astype(float); C = d['color'].reshape(M, K, 3)[k]; rng = np.random.default_rng(0); out = {}; v, t, vn = b['v'].astype(float), b['f'], b['n'].astype(float); tri, bar = d['root_tri'][k], d['root_bary'][k]; Lm = np.linalg.norm(np.diff(P, axis=1), axis=2).sum(1)
for lod, cell, rows, wide in ((0, .0094, 3, 1.55), (1, .0140, 2, 1.70)):
    size = cell*np.interp(Lm, [.006, .014, .030], [.62, .85, 1.1]); lv = np.round(np.log2(size/cell)*2).astype(int); key = np.c_[np.floor(P[:, 0]/(cell*2.**(lv/2))[:, None]).astype(int), lv]; _, g = np.unique(key, axis=0, return_inverse=True); g = g.ravel(); n = np.bincount(g); ok = n >= 3; mp = np.cumsum(ok)-1; q = ok[g]; g = mp[g[q]]; n = n[ok]; Gn = len(n); Pq, Cq, Lq = P[q], C[q], Lm[q]
    mean = lambda A: np.stack([np.bincount(g, A[:, i], Gn)/n for i in range(A.shape[1])], -1); s = np.linspace(0, 1, rows); idx = np.round(s*(K-1)).astype(int); path = np.stack([mean(Pq[:, i]) for i in idx], 1); col = np.stack([mean(Cq[:, max(i, 2)]) for i in idx], 1); o_ = np.lexsort((Lq, g)); e = np.cumsum(n)-1; Lg = Lq[o_][(e-(n*.12).astype(int)).clip(0)]
    ch = np.linalg.norm(np.diff(path, axis=1), axis=2).sum(1).clip(1e-6); path[:, 1:] = path[:, :1]+(path[:, 1:]-path[:, :1])*(Lg/ch).clip(.6, 1.6)[:, None, None]
    fi = np.nonzero(q)[0][o_][e]; T, bc = t[tri[fi]], bar[fi]; nn = (vn[T]*bc[..., None]).sum(1); nn /= np.linalg.norm(nn, axis=1)[:, None]; D = path[:, -1]-path[:, 0]; D /= np.linalg.norm(D, axis=1)[:, None]+1e-9; side = np.cross(D, nn); side /= np.linalg.norm(side, axis=1)[:, None]+1e-9; a = rng.normal(0, .35, Gn); side = side*np.cos(a)[:, None]+np.cross(D, side)*np.sin(a)[:, None]
    w = cell*np.interp(Lg, [.006, .014, .030], [.62, .85, 1.1])*wide*.5*np.clip(np.sqrt(n/np.median(n)), .7, 1.2); V = np.stack([path+side[:, None]*w[:, None, None]*z for z in (-1, 1)], 2).reshape(-1, 3); f = np.concatenate([np.arange(Gn)[:, None]*rows*2+np.array([2*r, 2*r+1, 2*r+3, 2*r+2]) for r in range(rows-1)]); u = rng.integers(0, 8, Gn); uv = np.stack([(u[:, None, None]+np.array([.04, .96])[None, None])/8*np.ones((1, rows, 1)), (.015+.97*s)[None, :, None]*np.ones((Gn, 1, 2))], -1).reshape(-1, 2); rp = lambda x: np.repeat(x, rows*2, 0)
    out |= {f'v{lod}': V, f'f{lod}': f, f'uv{lod}': uv, f'c{lod}': (np.repeat(col.reshape(-1, 3), 2, 0)*(.855, 1.02)[lod]).clip(0, 1), f'tri{lod}': rp(T), f'bc{lod}': rp(bc), f'n{lod}': rp(nn)}; print('LOD', lod+1, Gn, 'カード', 2*len(f), '三角形')
np.savez(oz, **out)
# 網の画像: 8 列。R=濃淡, A=毛の有無（根元は密、先はまばら）
Wd, H = 2048, 1024; al = Image.new('L', (Wd*2, H*2), 0); sh = Image.new('L', (Wd*2, H*2), 110); da, ds = ImageDraw.Draw(al), ImageDraw.Draw(sh)
for c in range(8):
    x0, cw = c*512, 512
    for _ in range(54):
        x = x0+rng.uniform(.06, .94)*cw; bend = rng.normal(0, 26); h = rng.uniform(.5, 1)*H*1.97; ph = rng.uniform(-.25, .30)*(x-(x0+cw/2)); tone = int(rng.uniform(30, 225)); wd = rng.uniform(4, 10); L, R = [], []
        for q in np.linspace(0, 1, 9): px, py = x-ph*q+bend*q*q, H*2-h*q; r = wd*(1-q**2.2)*.5+.4; L.append((px-r, py)); R.append((px+r, py))
        da.polygon(L+R[::-1], fill=255); ds.polygon(L+R[::-1], fill=tone)
al = al.resize((Wd, H), Image.LANCZOS); sh = sh.filter(ImageFilter.GaussianBlur(1)).resize((Wd, H), Image.LANCZOS); Image.merge('RGBA', (sh, sh, sh, al)).save(png)
