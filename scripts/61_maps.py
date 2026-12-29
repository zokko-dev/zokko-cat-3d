"""テクスチャ一式を coat.py の関数から作る。毛と同じ式なので色がそろう。
uv run --quiet --python 3.12 --with numpy --with scipy --with pillow python scripts/61_maps.py [大きさ=4096]
入力 build/surf.npz, build/ao.npy, build/10_skin.npz → textures/T_Kiji_{BaseColor,Normal,ORM,Mask,FurDensity,FurLength,FurDirection}.png
Mask: R=皮下散乱の強さ G=耳などの薄さ B=毛の生えている度合い ／ FurDensity 白=最も密 ／ FurLength 白=30mm(実寸) ／ FurDirection RG=接空間の向き B=立ち上がり"""
import sys, os, time; H = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, H); import importlib, numpy as np, coat, lm; from coat import ss, srgb, to_srgb
from PIL import Image; from scipy.ndimage import distance_transform_edt as edt, map_coordinates, gaussian_filter as G; from scipy.spatial import cKDTree
gr = importlib.import_module('70_groom'); unit, dot = gr.unit, gr.dot; S = int(sys.argv[1]) if len(sys.argv) > 1 else 4096; Q = S//2; B = os.environ.get('KB', H+'/../build/'); O = os.environ.get('KO', H+'/../textures/'); T0 = time.time(); log = lambda *a: print(f'[{time.time()-T0:4.1f}s]', *a, flush=True)
d = np.load(B+'surf.npz'); v, n, f, uv, tan, mat = (d[k] for k in ('v', 'n', 'f', 'uv', 'tan', 'mat')); mats = [{'CatMouth': 'mouth', 'CatSkin': 'skin'}.get(str(x), str(x)) for x in d['mats']]
def raster(S):
    """各画素がどの三角形のどこか。(三角形番号, 重心座標)。外は -1"""
    I = np.full((S, S), -1, 'i4'); W = np.zeros((S, S, 2), 'f4'); P = np.stack([uv[..., 0]*S-.5, (1-uv[..., 1])*S-.5], -1); lo, hi = np.floor(P.min(1)).astype(int).clip(0, S-1), np.ceil(P.max(1)).astype(int).clip(0, S-1)
    for i in range(len(P)):
        a, b, c = P[i]; x0, y0 = lo[i]; x1, y1 = hi[i]+1; de = (b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1])
        if abs(de) < 1e-9: continue
        X, Y = np.arange(x0, x1)-a[0], (np.arange(y0, y1)-a[1])[:, None]; u = (X*(c[1]-a[1])-Y*(c[0]-a[0]))/de; w = (Y*(b[0]-a[0])-X*(b[1]-a[1]))/de; k = (u >= -.002)&(w >= -.002)&(u+w <= 1.002); s = I[y0:y1, x0:x1]; s[k] = i; W[y0:y1, x0:x1][k] = np.stack([u, w], -1)[k]
    return I, W
I, W = raster(Q); M = I >= 0; t = I[M]; w = W[M]; w = np.c_[1-w.sum(1), w]; at = lambda A: np.einsum('ij,ijk->ik', w, A[f[t]]); p, N = at(v).astype(float), unit(at(n).astype(float)); T = np.einsum('ij,ijk->ik', w, tan[t]); sg = np.sign(T[:, 3:]); T = unit(T[:, :3]-N*dot(T[:, :3], N)); Bt = np.cross(N, T)*sg; log('画素', M.sum(), '埋まり', round(M.mean(), 3))
r = coat.regions(p, N); g = coat.pattern(p, N, r); F = gr.Field(v.astype(float), n.astype(float)); D, L, A = F(p, N); ei = r['earin']; name = np.array(mats)[mat[t]]; bare = np.clip(np.maximum.reduce([r['nose'], r['pad'], ss(.0016, .0004, r['eye']), ss(.0013, .0004, np.abs(r['mouth'])), d['ban'][f[t]].max(1)*1., np.isin(name, ['mouth'])*1.]), 0, 1); hairy = (1-bare)*(1-.75*ei); log('柄')
img = lambda A, fill=0.: (lambda Z: (Z.__setitem__(M, A), Z)[1])(np.full((Q, Q)+A.shape[1:], fill, 'f4'))
# ---- 毛筋: ランダムな点を毛の向きに引き延ばす
du = np.stack([(D*T).sum(1), -(D*Bt).sum(1)], 1); du /= np.maximum(np.linalg.norm(du, axis=1), 1e-6)[:, None]; yy, xx = np.nonzero(M); rn = np.random.default_rng(5).normal(0, 1, (Q, Q)).astype('f4'); rn = G(rn, .55, mode='wrap'); hs = np.zeros(len(yy), 'f4'); X_, Y_ = xx.astype('f4'), yy.astype('f4'); Lp = np.clip(L*.55, 3, 13)
for k in np.linspace(-1, 1, 15): hs += map_coordinates(rn, [Y_+du[:, 1]*Lp*k, X_+du[:, 0]*Lp*k], order=1, mode='wrap')
hs /= hs.std(); log('毛筋')
# ---- 色
mx = lambda c, k, w: c*(1-w[:, None])+np.asarray(k)*w[:, None]; c = coat.base(g, p); c = c*(1+(.09-.05*g['white'])*hs*hairy+.10*coat.noise(p, 160, 51)*hairy)[:, None]*(1-.42*hairy)[:, None]; grn = coat.fbm(p, 1500, 52, 2); left = (p[:, 0] > 0)&(p[:, 1] < -.1)
c = mx(c, srgb(216, 158, 142)*(1+.10*coat.fbm(p, 120, 53)[:, None]), ei*.88); c = mx(c, srgb(150, 90, 78)*(1+.14*grn[:, None]), r['nose']); e_ = ss(.9, .25, r['nose'])*ss(.02, .25, r['nose']); c = mx(c, srgb(70, 46, 40), .85*e_); nq = p*np.where(p[:, :1] < 0, [-1, 1, 1], 1); c = mx(c, srgb(34, 18, 17), np.maximum.reduce([ss(.0017, .0006, np.linalg.norm(nq-q, axis=1)) for q in np.vstack([lm.NOSTRIL, (lm.NOSTRIL[1:]+lm.NOSTRIL[:-1])/2])])); c = mx(c, np.where(left[:, None], srgb(206, 138, 128), srgb(62, 46, 43))*(1+.16*grn[:, None]), r['pad'])
c = mx(c, srgb(44, 32, 28), ss(.0013, .0004, r['eye'])); c = mx(c, srgb(66, 46, 43), ss(.0013, .0004, np.abs(r['mouth']))*.9); spot = np.zeros(len(p))
for q in lm.WHISKERS: spot = np.maximum(spot, np.exp(-(np.linalg.norm(p*np.where(p[:, :1] < 0, [-1, 1, 1], 1)-q[2], axis=1)/.0016)**2))
c = mx(c, srgb(96, 76, 64), .45*spot); ban = d['ban'][f[t]].max(1) > .5; mou = np.isin(name, ['mouth', 'gums']); c = mx(c, srgb(186, 108, 104)*(1+.08*grn[:, None]), mou*1.); c = mx(c, srgb(52, 36, 32), (ban&~mou)*1.)
def out(nm, Z, mode=None):
    """島の外へ色を広げ、目標の大きさへ拡大して書く"""
    Z = Z if Z.ndim == 3 else Z[..., None]; ix = edt(~M, return_distances=False, return_indices=True); far = edt(~M) < 24; Z = np.where(far[..., None], Z[ix[0], ix[1]], Z); a = (np.clip(Z, 0, 1)*255+.5).astype('u1'); im = Image.fromarray(a[..., 0] if a.shape[2] == 1 else a); (im if im.size[0] == S or nm.startswith('Fur') or nm == 'Mask' else im.resize((S, S), Image.LANCZOS)).save(f'{O}T_Kiji_{nm}.png', compress_level=4)
os.makedirs(O, exist_ok=True); out('BaseColor', img(to_srgb(np.clip(c, 0, 1)).astype('f4'))); log('BaseColor')
# ---- 法線: 細かい皮膚の面 ＋ 毛筋 ＋ 鼻と肉球の粒
s = np.load(B+'10_skin.npz'); hv, hf = s['v'].astype(float), s['f'].astype(np.int64); hn, _ = gr.normals(hv, hf); di, i = cKDTree(hv).query(p, k=4, workers=-1); wt = 1/(di+2e-4); hN = unit((hn[i]*wt[..., None]).sum(1)); ok = ss(.0040, .0015, di[:, 0])*((hN*N).sum(1) > .3)*(1-ss(.0006, -.0002, r['eye']))*(1-mou); K = unit(N+(hN-N)*ok[:, None]); hgt = img((hs*.030*hairy+grn*(.50*r['nose']+.55*r['pad'])).astype('f4')); gy, gx = np.gradient(G(hgt, .6)); k = 1.15; gx, gy = np.clip(gx[M]*k, -.8, .8), np.clip(gy[M]*k, -.8, .8); K = unit(K-T*gx[:, None]+Bt*gy[:, None]); tn = np.stack([(K*T).sum(1), (K*Bt).sum(1), (K*N).sum(1)], 1); tn[:, 2] = np.maximum(tn[:, 2], .2); tn = unit(tn); Z = img(tn.astype('f4')); Z[~M] = (0, 0, 1); out('Normal', Z*.5+.5); log('Normal')
ao = np.load(B+'ao.npy'); ao = np.asarray(Image.fromarray(ao).resize((Q, Q), Image.BILINEAR))[M]; ro = .72*np.ones(len(p)); ro = ro+(.42-ro)*r['nose']; ro = ro+(.58-ro)*r['pad']; ro = ro+(.55-ro)*ei*.6; ro = ro+(.28-ro)*ss(.0014, .0004, r['eye']); ro = ro+(.30-ro)*mou; out('ORM', np.stack([img(np.clip(ao**.85, 0, 1).astype('f4'), 1.), img((ro+.03*hs*hairy).astype('f4'), .7), img(np.zeros(len(p), 'f4'))], -1))
thin = np.clip(r['ear']*ss(-.05, .22, lm.ear_loc(p*np.where(p[:, :1] < 0, [-1, 1, 1], 1))[2]), 0, 1); sub = np.clip(.20+.55*np.maximum.reduce([ei, r['nose'], r['pad'], mou*1.])+.25*thin, 0, 1); out('Mask', np.stack([img(sub.astype('f4')), img(thin.astype('f4')), img(hairy.astype('f4'))], -1))
den = np.interp(L, [2, 4, 8, 14, 22, 30], [5.2, 4.0, 2.3, 1.45, 1.05, 1.])*(1+1.6*r['tail'])/5.2*hairy; out('FurDensity', img(np.clip(den, 0, 1).astype('f4'))); out('FurLength', img((L/30*hairy).clip(0, 1).astype('f4'))); out('FurDirection', np.stack([img(((D*T).sum(1)*.5+.5).astype('f4'), .5), img(((D*Bt).sum(1)*.5+.5).astype('f4'), .5), img(np.sin(np.radians(A)).astype('f4'))], -1)); log('完了')
