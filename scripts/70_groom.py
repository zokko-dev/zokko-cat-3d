"""皮膚の上に毛を 1 本ずつ植える（numpy だけ）。
uv run --quiet --python 3.12 --with numpy --with scipy python scripts/70_groom.py SURF.npz OUT.npz [本数] [太さの倍率] [短い毛の太さの倍率] [束の中で色をなじませる 0-1]
SURF: v,f(三角形) と、あれば n, uv(面の角ごと), ban(頂点。1=植えない)。build/10_skin.npz でもよい（試作用）。
OUT : ue/Tools/groom_to_abc.py の形式（P, counts, width, rootuv, color, group, clump, guide）＋ root_tri, root_bary, t。
group: 0 下毛, 1 上毛, 2 顔・脚・耳の短い毛, 3 耳の中の毛"""
import sys, os, time; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np, coat, lm; from coat import ss, R; from scipy.spatial import cKDTree
T0 = time.time(); log = lambda *a: print(f'[{time.time()-T0:4.1f}s]', *a, flush=True); unit = lambda a: a/np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-12); dot = lambda a, b: (a*b).sum(-1, keepdims=True)

def normals(v, f):
    c = np.cross(v[f[:, 1]]-v[f[:, 0]], v[f[:, 2]]-v[f[:, 0]]); n = np.stack([np.bincount(f.ravel(), np.repeat(c[:, i], 3), len(v)) for i in range(3)], 1); return unit(n), np.linalg.norm(c, axis=1)/2

def raster(uv, S):
    """uv（面の角ごと）を一辺 S の絵に置いたとき、各画素がどの三角形のどこか。(三角形番号, 重心座標)。外は -1"""
    I = np.full((S, S), -1, 'i4'); W = np.zeros((S, S, 2), 'f4'); P = np.stack([uv[..., 0]*S-.5, (1-uv[..., 1])*S-.5], -1); lo, hi = np.floor(P.min(1)).astype(int).clip(0, S-1), np.ceil(P.max(1)).astype(int).clip(0, S-1)
    for i in range(len(P)):
        a, b, c = P[i]; x0, y0 = lo[i]; x1, y1 = hi[i]+1; de = (b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1])
        if abs(de) < 1e-9: continue
        X, Y = np.arange(x0, x1)-a[0], (np.arange(y0, y1)-a[1])[:, None]; u = (X*(c[1]-a[1])-Y*(c[0]-a[0]))/de; w = (Y*(b[0]-a[0])-X*(b[1]-a[1]))/de; k = (u >= -.002)&(w >= -.002)&(u+w <= 1.002); s = I[y0:y1, x0:x1]; s[k] = i; W[y0:y1, x0:x1][k] = np.stack([u, w], -1)[k]
    return I, W

class Field:
    """毛の性質を代表点（約5万）で計算し、隣どうしでならしてから、任意の点へ補間する"""
    def __init__(s, v, n, m=52000, rng=np.random.default_rng(3)):
        k = rng.choice(len(v), min(m, len(v)), replace=False); s.p, s.n = v[k], n[k]; s.tr = cKDTree(s.p); r = coat.regions(s.p, s.n); D, L, a = coat.flow(s.p, s.n, r), coat.length(s.p, s.n, r), coat.lift(s.p, s.n, r); d, i = s.tr.query(s.p, k=14, workers=-1)
        w = ((s.n[i]*s.n[:, None]).sum(-1) > .2)*np.exp(-(d/.010)**2); w /= w.sum(1, keepdims=True); av = lambda A, q: [A := (A[i]*(w[..., None] if A.ndim > 1 else w)).sum(1) for _ in range(q)][-1]
        for _ in range(3): D = unit(D-s.n*dot(D, s.n)); D = av(D, 5)
        s.D, s.L, s.a = unit(D-s.n*dot(D, s.n)), av(L, 3), av(a, 4)
    def __call__(s, p, n=None, k=6):
        d, i = s.tr.query(p, k=k, workers=-1); w = 1/(d+.0008)**2
        if n is not None: w = w*(((s.n[i]*n[:, None]).sum(-1) > 0)+1e-6)
        w /= w.sum(1, keepdims=True); f = lambda A: (A[i]*(w[..., None] if A.ndim > 1 else w)).sum(1); return unit(f(s.D)), f(s.L), f(s.a)

def grow(v, f, n=None, uv=None, ban=None, N=300000, wk=1., seed=11, wshort=None, soft=0.):
    rng = np.random.default_rng(seed); fn, ar = normals(v, f); n = fn if n is None else n; F = Field(v, n); log('毛流れ')
    # ---- 根元を選ぶ。短い毛ほど密に。閉じると伸びるまぶたはさらに密に(lidk)
    c = v[f].mean(1); cn = unit(n[f].mean(1)); q = c*np.where(c[:, :1] < 0, [-1., 1, 1], 1); ne = np.nonzero((np.linalg.norm(q-lm.EYE_C, axis=1) < .050)&((q-lm.EYE_C)@lm.EYE_AX > 0))[0]; lidk = np.ones(len(f)); lidk[ne] += 2.2*ss(.0110, .0050, lm.lid_d(lm.eye_uv(q[ne]))); _, Lc, _ = F(c, cn, 3); dens = np.interp(Lc, [2, 4, 8, 14, 22, 30], [5.2, 4.0, 2.3, 1.45, 1.05, 1.]); w = ar*dens*lidk*(1+1.6*coat.ss(.17, .20, c[:, 1])*(c[:, 2] > .37))*(1+2.2*lm.ear_inner(c)); M = int(N*1.12); tri = np.sort(rng.choice(len(f), M, p=w/w.sum())); a, b = np.sqrt(rng.random(M)), rng.random(M); B = np.stack([1-a, a*(1-b), a*b], 1); ev = lambda A: (A[f[tri]]*B[..., None]).sum(1) if A.ndim > 1 else (A[f[tri]]*B).sum(1)
    p, nn = ev(v), unit(ev(n)); r = coat.regions(p, nn); lip = (np.abs(r['mouth']) < .0011); keep = (r['eye'] > .0008)&(r['nose'] < .55)&(r['pad'] < .35)&~lip&((r['earin'] < .5)|(rng.random(M) < np.where((lambda q: (q[0] < .004)&(q[2] < .60))(lm.ear_loc(p*np.where(p[:, :1] < 0, [-1., 1, 1], 1))), .85, .50)))
    if ban is not None: keep &= ev(ban.astype(float)) < .01
    k = np.nonzero(keep)[0]; k = np.sort(rng.permutation(k)[:N]); tri, B, p, nn = tri[k], B[k], p[k], nn[k]; r = {a_: b_[k] for a_, b_ in r.items()}; M = len(k); D, L, A = F(p, nn); log('根元', M)
    # ---- 毛の種類と 1 本ごとの違い
    short = L < 7; ei = r['earin'] > .5; under = (rng.random(M) < np.where(short, .30*(r['head'] > .5), .52))&~ei; grp = np.where(ei, 3, np.where(under, 0, np.where(short, 2, 1))); L = L*np.where(under, rng.uniform(.50, .78, M), rng.uniform(.86, 1.12, M))*(1+.10*coat.noise(p, 60, 31)); es, ef, et = lm.ear_loc(p*np.where(p[:, :1] < 0, [-1., 1, 1], 1)); tuft = ei&(es < .004)&(et < .60)&(rng.random(M) < .75); L = np.where(ei, np.where(tuft, rng.uniform(8, 18, M)*(1-.5*np.clip(et, 0, 1)), rng.uniform(2., 4.2, M)), L)
    stray = (rng.random(M) < .012)&~short&~ei; L = L*np.where(stray, 1.22, 1); A = A*rng.uniform(.65, 1.35, M)+np.where(under, 6, 0)+5*coat.noise(p, 42, 32)+4*coat.noise(p, 110, 36)+8*stray; low = 9. if soft else 4.5; A = A*1.25+9+20*r['hleg']*np.exp(-((p[:, 2]-.125)/.050)**2) if soft else A; q = np.cross(nn, D)      # soft（UE 向け）: 毛は根元の面に固定されて曲がらないので、皮膚が動いても埋もれないよう立てておく
    turn = rng.normal(0, np.where(under, .22, .11), M)+.26*coat.noise(p, 30, 33)+.20*coat.noise(p, 95, 34); D = unit(D+q*turn[:, None])
    if ei.any(): D[ei] = unit(lm.EAR_F*np.array([1, 1, 1])*np.where(tuft[ei], .55, .1)[:, None]+lm.EAR_W*.62+lm.EAR_S*np.where(tuft[ei], .75, .2)[:, None]+rng.normal(0, .20, (ei.sum(), 3))); D[ei, 0] *= np.sign(p[ei, 0]); A[ei] = np.where(tuft[ei], 42, 12)
    # ---- 毛束: 近くの束の芯へ、毛先ほど寄る
    nc = max(M//18, 1); ci = rng.choice(M, nc, replace=False); _, cl = cKDTree(p[ci]).query(p, workers=-1); core = ci[cl]; clump = np.where(short|ei, .24, np.where(under, .42, .78))*rng.uniform(.45, 1.2, M)*(1-.8*stray)
    # ---- 伸ばす: 面に沿って寝ていく曲線。皮膚にはめり込ませない
    K = 8; t = np.linspace(0, 1, K); st = (L*R)[:, None]*np.diff(t)[None]; P = np.empty((M, K, 3)); P[:, 0] = p-nn*.0009; cur, d, nr = P[:, 0].copy(), D.copy(), nn.copy(); st0 = cKDTree(v[::3] if len(v) > 4e5 else v); vn = n[::3] if len(v) > 4e5 else n; vv = v[::3] if len(v) > 4e5 else v; crimp = np.where(under, .16, .035); ph = rng.uniform(0, 6.28, M); side = np.cross(nn, D)
    for j in range(1, K):
        tm = (t[j]+t[j-1])/2; a = np.radians(A*(1-tm)**1.15+low); u = d*np.cos(a)[:, None]+nr*np.sin(a)[:, None]+side*(crimp*np.sin(ph+j*2.1))[:, None]; u[:, 2] -= .05*tm*np.clip(L/20, 0, 1.4); cur = cur+unit(u)*st[:, j-1:j]
        dd, i = st0.query(cur, workers=-1); q = vn[i]; h = dot(cur-vv[i], q)[:, 0]; mn = .00035+.0010*tm*np.clip(L/14, 0, 1); up = (h < mn)&(dd < .02); cur[up] += q[up]*(mn[up]-h[up])[:, None]; P[:, j] = cur; ok = (q*nr).sum(1) > .1; nr = np.where(ok[:, None], unit(nr*.4+q*.6), nr); d = unit(d-nr*dot(d, nr))
        if j in (2, 4): e, _, _ = F(cur, nr, 3); same = ((e*d).sum(1) > -.2)&~ei; d = np.where(same[:, None], unit(d*.72+e*.28), d); d = unit(d-nr*dot(d, nr))
    off = P[core]-P[core][:, :1]; tgt = p[:, None]*0+P[:, :1]*.55+P[core][:, :1]*.45+off; near = np.linalg.norm(P[:, 0]-P[core, 0], axis=1) < .012; w = (clump*near)[:, None]*t[None]**1.6; P = P+(tgt-P)*w[..., None]*(np.linalg.norm(tgt-P, axis=2, keepdims=True) < .020); log('曲線')
    # ---- 太さ（実寸 mm の直径）と色
    wd = np.where(under, .050*wk, np.where(short|ei, .060*(wshort or wk), .078*wk))*rng.uniform(.8, 1.2, M)*np.where(ei, .7, 1); prof = np.interp(t, [0, .15, .55, .85, 1], [.75, 1, .95, .55, .12]); g = coat.pattern(p, nn, r)
    rng.normal(0, .02, M)  # FurCodec.ts と乱数列を合わせる
    mixd = lambda a, k: np.clip(a+rng.normal(0, k, M)*ss(0, .12, a)*ss(1, .88, a), 0, 1); g['dark'] = mixd(g['dark'], .20); g['white'] = mixd(g['white'], .26); rnd = np.c_[rng.normal(0, .12, M)+.10*coat.noise(p, 130, 35), rng.normal(0, .10, M), np.clip(rng.random(M)*.72+.28*(.5+.5*coat.noise(p, 150, 37)), 0, 1), rng.normal(0, 1, M), rng.normal(0, 1, M), under*1.]; col = coat.band(g, t, rnd)
    if soft:                                                          # 太い毛で描く側（UE）向け: 平均の色を保ったまま、束の中で明暗をなじませる
        sm = np.stack([np.bincount(cl, col[:, j, c_], nc) for j in range(K) for c_ in range(3)], 1).reshape(nc, K, 3)/np.maximum(np.bincount(cl, minlength=nc), 1)[:, None, None]; sm = sm[cl]; k_ = np.array([.25, .5, .25]); sm[:, 1:-1] = sm[:, :-2]*k_[0]+sm[:, 1:-1]*k_[1]+sm[:, 2:]*k_[2]; col = col*(1-soft)+sm*soft; col = col*(1-.42*g['dark'])[:, None, None]      # UE の毛は散乱で縞が薄まるので、その分だけ縞を濃く
    if ei.any(): col[ei] = coat.srgb(236, 222, 208)*rng.uniform(.75, 1.05, (ei.sum(), 1, 1))
    if uv is not None: UV = (uv[tri]*B[..., None]).sum(1)
    else: UV = np.zeros((M, 2))
    log('色'); return dict(P=P.reshape(-1, 3).astype('f4'), counts=np.full(M, K, 'i4'), width=((wd*R)[:, None]*prof[None]).ravel().astype('f4'), rootuv=UV.astype('f4'), color=col.reshape(-1, 3).astype('f4'), group=grp.astype('i4'), clump=cl.astype('i4'), root_tri=tri.astype('i4'), root_bary=B.astype('f4'), root_p=p.astype('f4'), root_n=nn.astype('f4'), pattern=np.stack([g[k] for k in ('dark', 'white', 'warm', 'lite', 'rust')], 1).astype('f4'), rnd=rnd.astype('f4'), length=L.astype('f4'))

if __name__ == '__main__':
    d = np.load(sys.argv[1]); N = int(sys.argv[3]) if len(sys.argv) > 3 else 300000; wk = float(sys.argv[4]) if len(sys.argv) > 4 else 1.; ws = float(sys.argv[5]) if len(sys.argv) > 5 else None; g = lambda k: d[k] if k in d else None; f = d['f'].astype(np.int64)
    o = grow(d['v'].astype(float), f, g('n'), g('uv'), g('ban'), N, wk, wshort=ws, soft=float(sys.argv[6]) if len(sys.argv) > 6 else 0.); np.savez(sys.argv[2], **o); L = np.linalg.norm(np.diff(o['P'].reshape(-1, 8, 3), axis=1), axis=2).sum(1)/R; log('保存', len(L), '本 長さ mm', np.percentile(L, [5, 50, 95]).round(1), '種類', np.bincount(o['group']))
