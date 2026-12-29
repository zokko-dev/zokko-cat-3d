"""絵画調（スタイライズド PBR）のテクスチャ。毛の流れに沿った「先の尖った筆の一筆」を、体の表面の 3D の位置で大・中・小の 3 層に重ねて描く。
uv run --quiet --python 3.12 --with numpy --with scipy --with pillow python scripts/63_paint.py [大きさ=2048] [出力先=textures/paint]
入力 build/surf.npz, build/ao.npy, build/10_skin.npz（写実版と同じ）→ T_KijiP_{BaseColor,ORM,Normal,Brush,Mask,Eye}.png
  BaseColor sRGB ／ ORM R=遮蔽 G=粗さ B=0 ／ Normal 接空間・OpenGL(+Y 上)・写実版の T_Kiji_Normal と同じ接線
  Brush（リニア）R=筆の高さ G=一筆の中の位置（根元 0→先 1） B=一筆ごとの乱数 ／ Mask（リニア）R=縞 G=白 B=毛の生えている度合い
柄の位置は coat.py の式（縞の周期・ゆがみ・LINES・白の範囲）をそのまま使い、細かい雑音だけを捨てて、縞 1 本を抑揚のある一筆にまとめる。"""
import sys, os, time, importlib; H = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, H)
import numpy as np, coat, lm; from coat import ss
from PIL import Image; from scipy.ndimage import distance_transform_edt as edt, gaussian_filter as G; from scipy.spatial import cKDTree; from concurrent.futures import ThreadPoolExecutor
gr = importlib.import_module('70_groom'); unit, dot = gr.unit, gr.dot; MM = coat.R                             # MM: 実寸 1mm の作業寸法
T0 = time.time(); log = lambda *a: print(f'[{time.time()-T0:5.1f}s]', *a, flush=True)
B = os.environ.get('KB', H+'/../build/')
rgb = lambda *c: np.array(c, float)/255                                # 混色は絵の具に近い見え方になるよう sRGB の値のまま行う
lerp = lambda a, b, w: a+(np.asarray(b)-a)*w                              # 数どうし
mix = lambda a, b, w: a+(np.asarray(b)-a)*np.asarray(w)[..., None]        # 色どうし（w は点ごと）

# ============================================================ 色（sRGB）。暗い所は青紫、明るい所は黄みへ
PAL = dict(tan=[rgb(78, 61, 57), rgb(113, 89, 71), rgb(144, 116, 91), rgb(184, 155, 124)],                         # 地の茶: 陰 → 中 → 明 → 毛先。灰みの焦げ茶（黄みを強めるとベンガルや虎に見える）
           pale=[rgb(113, 94, 86), rgb(150, 128, 105), rgb(180, 160, 134), rgb(214, 198, 174)],                   # 目のまわり・脇腹の下・脚の内側
           rust=[rgb(88, 60, 53), rgb(124, 85, 65), rgb(154, 111, 83), rgb(188, 147, 113)],                      # 鼻筋・耳の背
           dark=[rgb(34, 27, 33), rgb(47, 36, 38), rgb(65, 49, 47), rgb(94, 73, 65)],                             # 縞
           white=[rgb(184, 176, 191), rgb(217, 209, 206), rgb(237, 231, 221), rgb(253, 249, 241)],
           pink=[rgb(176, 104, 100), rgb(214, 146, 134), rgb(236, 178, 160), rgb(246, 204, 184)])                  # 耳の中
def pal(k, t):
    """t: 0=陰 … 1=毛先。4 色のあいだは少し段が残るようにつなぐ"""
    C = np.array(PAL[k]); x = np.clip(t, 0, 1)*3; i = np.minimum(x.astype(int), 2); f = x-i; f = lerp(f, ss(.15, .85, f), .7); return C[i]*(1-f[:, None])+C[i+1]*f[:, None]

# ============================================================ 柄の設計。縞は「縁までの距離(m, 正=縞の中)」で持つ
_fbm = coat.fbm
def _smooth_fbm(p, f, seed=0, k=3): return _fbm(p, f, seed, 1)*float(ss(75, 28, f))                               # coat.pattern から細かい雑音を抜く
rnd1 = lambda i, s=0: .5+.5*coat._T[(np.asarray(i)*911+77+s*131) & 65535]                                         # 縞の番号ごとの乱数
def taper(x, a, b, tip=1.6):
    """a で始まり b で終わる一筆の太さ（0-1）。入りはやや丸く、抜きは細く長い"""
    t = np.clip((x-a)/np.maximum(b-a, 1e-6), 0, 1); return np.where((x > a)&(x < b), np.minimum(1, (t/.16)**.55)*(1-t**tip)**.85, 0)
def lines(h, nh, sel, wk):
    """coat.LINES の曲線を、抑揚のある一筆にして返す（縁までの距離）"""
    o = np.full(len(h), -.02)
    for li, k, (w0, w1, pk) in sel:                                    # 番号, 太さの倍率, (入りの太さ, 抜きの太さ, 一番太い所)
        P, w, a = coat.LINES[li]; d, s = coat._line(h, nh, P); prof = np.where(s < pk, w0+(1-w0)*ss(0, pk, s), w1+(1-w1)*ss(1, pk, s)); end = np.minimum(ss(-.005, .05, s), 1); o = np.maximum(o, w*k*wk*prof*end-d)
    return o
def design(p, n):
    """表面の点ごとの設計値。sd: 縞の縁までの距離, w: 白 0-1, warm/lite/rust 0-1, r: 部位"""
    r = coat.regions(p, n); g = coat.pattern(p, n, r); N = lambda f, s: _fbm(p, f, s, 1)
    x, y, z = r['x'], p[:, 1], p[:, 2]; nx, nz = r['nx'], r['nz']; side = 7*(p[:, 0] > 0)
    # ---- 胴: coat.pattern と同じ周期とゆがみ。背で太く、脇腹で細り、先は尖る。ときどき筆を離す
    dv = np.clip((.425-z)/.20, 0, 1); per = .0425; u = y-.055*dv**2+.014*ss(-.16, -.27, y)*dv+.0120*N(13, 1)+.0035*N(34, 42); ph = u/per; ix = np.round(ph).astype(int); one, two, thr, off = [rnd1(ix+37*(p[:, 0] > 0), s) for s in (0, 3, 8, 15)]; dd = np.abs(ph-ix-.22*(off-.5)*ss(.02, .20, dv))*per      # 間隔も少しばらつかせる。背の線の近くだけは左右をそろえる
    end = .50+.58*one; wid = (.0068+.0064*two)*(1.05-.55*ss(.05, .55, dv)+.42*np.exp(-((dv-.62*end)/.13)**2))*taper(dv, -.35, end, 2.6); gap = np.where(thr > .55, np.abs(dv-(.20+.46*rnd1(ix+side*5, 21)))-(.016+.030*two), 1.)*.20; st = np.minimum(wid-dd, gap*.8)
    i2 = np.floor(ph).astype(int); o2 = rnd1(i2+37*(p[:, 0] > 0), 5); w2 = np.where(o2 > .84, .0030+.0016*o2, -.01)*np.sqrt(np.clip(taper(dv, .16+.18*o2, .52+.30*o2, 1.8), 0, 1)); st = np.maximum(st, np.where(w2 > 0, w2-np.abs(ph-i2-.5)*per, -.02))
    top = ss(.2, .6, nz)*(z > .355); dl = np.where(top > .3, .0118*(.80+.35*ss(-.25, .0, y))+.0022*N(16, 7)-x, -.02); body = np.maximum(st, dl)
    # ---- もも: 前下がりの斜めの縞
    v = z*.93-(y-.07)*.36+.0095*N(17, 9); q = v/.0400; i = np.round(q).astype(int); o = rnd1(i+side, 11); th = (.0058+.0056*o)*taper(1-nx, -.35, .95, 2.4)-np.abs(q-i)*.0400; w = r['thigh']*ss(.08, .30, nx); body = np.where(w > .5, th, body)
    # ---- 脚: 外側で太く、内側へ細って消える輪
    lv = z+.10*(y+.29)+.0050*N(24, 11); q = lv/.0335; i = np.round(q).astype(int); wr = ss(-.75, .55, nx+.35*np.abs(r['ny'])); fb = (.0050+.0042*rnd1(i+side, 13))*wr-np.abs(q-i)*.0335-.004*ss(.045, .028, z); body = np.where(r['fleg'] > .5, fb, body)
    lv = z*.9-(y-.1)*.42+.004*N(24, 13); q = lv/.0300; i = np.round(q).astype(int); hb = (.0046+.0040*rnd1(i+side, 17))*wr-np.abs(q-i)*.0300-.004*ss(.045, .028, z); body = np.where(r['hleg'] > .5, hb, body)
    back = np.minimum(np.minimum((r['ny']-.25)*.03, .118-z), np.minimum(z-.018, .1)); body = np.where(y > .05, np.maximum(body, np.where(r['hleg'] > .5, back, -.02)), body)
    # ---- 尾: 輪と、先の黒
    s = r['tail_s']+.005*N(26, 15); q = (s-.045)/.108; i = np.round(q); un = ss(-.95, .2, nz+.6*r['ny']*0); t = (.0118+.0045*s)*(.62+.38*un)-np.abs(q-i)*.108*lm.TAIL_L; t = np.maximum(t, (s-.835)*lm.TAIL_L); body = np.where(r['tail'] > .5, t, body)
    # ---- 首: 斜めの輪と、うなじの線
    q = (z-.55*(y+.30)+.006*N(18, 17))/.050; i = np.round(q); nk = .0098*ss(-.30, .35, nx)-np.abs(q-i)*.050; body = np.where((r['neck'] > .5)&(r['head'] < .5), np.maximum(nk, dl), body)
    # ---- 顔: M 字・頭頂の線・目尻と頬の線・目頭の線
    h, nh = r['h'], np.c_[nx, r['ny'], nz]; hd = r['head']; k = np.nonzero((hd > 0)|((h[:, 1] < -.335)&(h[:, 2] > .54)))[0]; f = np.full(len(p), -.02)
    f[k] = lines(h[k], nh[k], [(0, 1.42, (.55, .45, .30)), (1, 1.45, (.75, .80, .55)), (2, 1.35, (.35, .35, .45)), (4, 1.35, (.10, .40, .60)), (6, 1.70, (.65, .10, .35)), (7, 1.65, (.30, .10, .42)), (9, 1.35, (.15, .10, .45)), (10, .95, (.75, .10, .15))], 1.)
    ear = r['ear']*(1-r['earin']); t_ = lm.ear_loc(np.c_[x, y, z])[2]; f = np.where(ear > .5, np.maximum(f*0-.01, (t_-.70)*.045), f); hw = np.maximum(hd, r['ear']); sd = np.where(hw > .5, f, body-.0012)           # 太さが 0 になった所に髪の毛ほどの線が残らないよう、胴の側だけ少し痩せさせる
    thin = .55*ss(.14, .62, dv)*(1-hw)*(1-r['fleg'])*(1-r['hleg'])*(1-r['tail'])*(1-r['thigh']); cheek = ss(.522, .500, h[:, 2])*ss(-.395, -.425, h[:, 1])*hd
    w = np.clip(g['white']/np.maximum(np.maximum(hd, 1-hd), .5), 0, 1)                       # 頭と体の境目では、あごの下と胸の白がどちらも半分になる。割り戻さないと、白が線状に抜けて縫い目に見える
    return dict(thin=thin, cheek=cheek, sd=np.clip(sd, -.02, .02), w=w, warm=g['warm'], lite=g['lite'], rust=g['rust'], dv=dv, r=r, spot=g['dark'])

def by_parts(fn, m, size=150000):
    """点の番号 0..m を切り分けて並列に計算し、つなぐ。fn は (開始, 終わり) → 配列・組・辞書"""
    def join(a): return {k: join([x[k] for x in a]) for k in a[0]} if isinstance(a[0], dict) else tuple(join(list(x)) for x in zip(*a)) if isinstance(a[0], tuple) else np.concatenate(a)
    with ThreadPoolExecutor(os.cpu_count()) as ex: return join(list(ex.map(lambda o: fn(o, min(o+size, m)), range(0, m, size))))
# ============================================================ 筆の一筆を面に置く
def scatter(p, n, S, F, dens, rng, rel=.62):
    """長さ S に合わせた間隔で、なるべく均等に種を置く。(番号)"""
    m = len(p); pr = 1/S**2; pr = pr/pr.sum(); cnt = int(dens*AREA/m*(1/(S**2*.30)).sum()); c = rng.choice(m, min(cnt*4, m//2), replace=False, p=pr); tr = cKDTree(p[c]); rad = S[c]*np.sqrt(.30/dens)*rel; nb = tr.query_ball_point(p[c], rad, workers=-1); dead = np.zeros(len(c), bool); keep = []
    for i in range(len(c)):
        if dead[i]: continue
        keep.append(i); j = np.array(nb[i]); dead[j] = True
    return c[np.array(keep)]
class Strokes:
    """一筆 = 種の点 c（まん中）、向き D、面の法線 n、長さ L、半幅 W、曲がり、乱数"""
    def __init__(s, p, n, S, F, dens, aspect, rng, K):
        i = scatter(p, n, S, F, dens, rng); s.c, s.n = p[i], n[i]; s.K = K; m = len(i); s.L = S[i]*rng.uniform(.82, 1.2, m); s.W = s.L*aspect*.5*rng.uniform(.85, 1.2, m); D = F(s.c, s.n)[0]; a = rng.normal(0, .10, m); s.B = np.cross(s.n, D); s.D = unit(D*np.cos(a)[:, None]+s.B*np.sin(a)[:, None]); s.B = np.cross(s.n, s.D)
        E = F(s.c+s.D*(s.L*.5)[:, None], s.n)[0]; s.bend = np.clip((E*s.B).sum(1), -.7, .7)*.5; s.u = rng.random((m, 6)); s.tr = cKDTree(s.c); s.i = i
    def top(s, p, n):
        """点ごとに一番上の一筆。(番号 -1=なし, 根元 0→先 1, 横 -1..1, 縁までの割合)。先ほど上に重なるので、瓦のように並ぶ"""
        def part(o, e):
            q, m = p[o:e], n[o:e]; _, j = s.tr.query(q, k=s.K); best = np.full(len(q), -9., 'f4'); I, A, Tt, Ed = np.full(len(q), -1, 'i4'), *np.zeros((3, len(q)), 'f4')
            for k in range(s.K):
                a = j[:, k]; d = q-s.c[a]; L = s.L[a]; al = (d*s.D[a]).sum(1)/L; ac = ((d*s.B[a]).sum(1)-s.bend[a]*al*al*L*np.sign(al))/s.W[a]; t = al+.5; ok = np.nonzero((t > 0)&(t < 1)&(np.abs(ac) < 1))[0]
                if not len(ok): continue
                a, t, ac = a[ok], t[ok], ac[ok]; hw = np.clip(t/.20, 0, 1)**.6*np.clip(1-t**2.3, 0, 1)**.80; pr = t+.55*s.u[a, 0]; up = (d[ok]*s.n[a]).sum(1); g_ = (np.abs(ac) < hw)&((m[ok]*s.n[a]).sum(1) > .25)&(np.abs(up) < .4*L[ok])&(pr > best[ok]); ok, a, t, ac, hw, pr = ok[g_], a[g_], t[g_], ac[g_], hw[g_], pr[g_]
                best[ok] = pr; I[ok] = a; A[ok] = t; Tt[ok] = ac/np.maximum(hw, 1e-3); Ed[ok] = hw-np.abs(ac)
            return I, A, Tt, Ed
        return by_parts(part, len(p))

def eye(S, RL=.40):
    """虹彩。中心=瞳孔、RL=輪部の半径、瞳孔の縁=.17（T_Kiji_Eye と同じ並び。画像の上=目の上）。単純な上下と放射の濃淡に、太い筆を十数本だけ"""
    y, x = np.mgrid[0:S, 0:S]; u, v = ((x+.5)/S-.5)/RL, (.5-(y+.5)/S)/RL; R = np.hypot(u, v); A = np.arctan2(v, u); a = A/(2*np.pi)*13; i = np.floor(a+.25*np.sin(R*5)); f = a+.25*np.sin(R*5)-i; k = .5+.5*coat._T[(i.astype(int) % 13*37+5) & 65535]; k2 = .5+.5*coat._T[((i.astype(int)+1) % 13*37+5) & 65535]; br = lerp(k, k2, ss(.38, .62, f))
    dn = np.clip(.5-.5*(v/np.maximum(1, R))-.12*(1-R), 0, 1); c = mix(rgb(148, 88, 30), rgb(226, 160, 46), ss(.12, .50, dn+.10*(br-.5))); c = mix(c, rgb(250, 208, 92), ss(.56, .86, dn+.12*(br-.5))*ss(.98, .70, R))                 # 上は暗い琥珀、下は明るい金
    c = mix(c, rgb(214, 190, 88), .55*ss(.62, .44, R+.05*(br-.5))); c = mix(c, rgb(74, 42, 26), ss(.80, .93, R+.03*(br-.5)-.03*dn)); c = mix(c, rgb(46, 28, 24), ss(.94, 1., R)); c = mix(c, rgb(98, 76, 72), ss(1., 1.04, R))
    c = mix(c, rgb(66, 38, 22), .75*ss(.50, .445, R)); c = mix(c, rgb(14, 10, 14), ss(.432, .420, R)); return c

if __name__ == '__main__':
    S = int(sys.argv[1]) if len(sys.argv) > 1 else 2048; O = (sys.argv[2] if len(sys.argv) > 2 else H+'/../textures/paint').rstrip('/')+'/'; os.makedirs(O, exist_ok=True)
    sys.argv = sys.argv[:1]; d = np.load(B+'surf.npz'); v, vn, f, uv, tan, mat = (d[k] for k in ('v', 'n', 'f', 'uv', 'tan', 'mat')); mouth_m = np.array(['Mouth' in str(x) or str(x) == 'mouth' for x in d['mats']]); AREA = np.linalg.norm(np.cross(v[f[:, 1]]-v[f[:, 0]], v[f[:, 2]]-v[f[:, 0]]), axis=1).sum()/2
    def raster(S):
        I = np.full((S, S), -1, 'i4'); W = np.zeros((S, S, 2), 'f4'); P = np.stack([uv[..., 0]*S-.5, (1-uv[..., 1])*S-.5], -1); lo, hi = np.floor(P.min(1)).astype(int).clip(0, S-1), np.ceil(P.max(1)).astype(int).clip(0, S-1)
        for i in range(len(P)):
            a, b, c = P[i]; x0, y0 = lo[i]; x1, y1 = hi[i]+1; de = (b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1])
            if abs(de) < 1e-9: continue
            X, Y = np.arange(x0, x1)-a[0], (np.arange(y0, y1)-a[1])[:, None]; u = (X*(c[1]-a[1])-Y*(c[0]-a[0]))/de; w = (Y*(b[0]-a[0])-X*(b[1]-a[1]))/de; k = (u >= -.002)&(w >= -.002)&(u+w <= 1.002); s = I[y0:y1, x0:x1]; s[k] = i; W[y0:y1, x0:x1][k] = np.stack([u, w], -1)[k]
        return I, W
    def surf(S): I, W = raster(S); M = I >= 0; t = I[M]; w = W[M]; w = np.c_[1-w.sum(1), w].astype('f4'); at = lambda A: np.einsum('ij,ijk->ik', w, A[f[t]]); p, N = at(v).astype('f4'), unit(at(vn)).astype('f4'); return M, t, w, p, N
    M, t, w, p, N = surf(S); log('画素', M.sum(), '面積', round(float(AREA), 3), 'm2')
    coat.fbm = _smooth_fbm; g = by_parts(lambda a, b: design(p[a:b].astype(float), N[a:b].astype(float)), len(p)); coat.fbm = _fbm; r = g['r']; log('柄'); F = gr.Field(v.astype(float), vn.astype(float)); Lh = F(p, N)[1]; log('流れ')
    # 一筆の長さ: 毛の長さに比例。鼻先・足先は細かく、胴・頬・尾は大きく
    SL = np.clip(Lh*MM*2.7, .0155, .047); SL = SL*(1-.35*r['ear']); rng = np.random.default_rng(21); fd = p, N
    LA, LB, LC = Strokes(p, N, SL*1.05, F, 4.4, .34, rng, 28), Strokes(p, N, SL*.66, F, 1.0, .25, rng, 16), Strokes(p, N, SL*.44, F, .36, .18, rng, 10); log('筆数', len(LA.c), len(LB.c), len(LC.c))
    tex = cKDTree(p)
    M4, t4, w4, p4, N4 = surf(2*S); log('細かい画素', M4.sum())
    base_i = tex.query(p4, workers=-1)[1]; warm = np.clip(g['warm'], 0, 1)
    big = coat.fbm(p, 14, 71, 2); hd = r['head']; sad = ss(.066, .010, r['x'])*ss(.05, .6, r['nz'])*(1-r['tail'])
    lit0 = np.clip(.52+.05*ss(-.2, .9, r['nz'])-.08*ss(-.1, -.9, r['nz'])+.18*big-.17*sad*(1-hd)-.10*sad*hd*ss(.555, .585, r['h'][:, 2])+.11*ss(.25, .75, g['dv'])*(1-hd)*(1-r['tail'])+.10*g['cheek'], 0, 1)      # 大きな明暗: 背と頭の上は濃く、脇腹と頬は明るく。光そのものは描かない
    def paint(st, j, a, s_, tt, ed, rootk, tipk, var, tooth):
        """一筆ごとの色。柄は一筆の軸に沿ってずらした点から読むので、縞の縁が毛束の先の形になる"""
        q = p4[j]; u = st.u[a]; Ls = st.L[a]; sh = np.minimum(Ls, .036)*(tooth*(1-np.abs(tt)**1.4)-tooth*.5+.08*(u[:, 1]-.5)); k = tex.query(q-st.D[a]*sh[:, None])[1]; ci = st.i[a]
        streak = coat.noise(np.stack([tt*3.2+u[:, 2]*50, s_*1.1+u[:, 3]*50, 0*tt], 1), 1., 5)
        tone = lit0[ci]+var*(u[:, 4]-.5)+tipk*ss(.45, 1., s_)-rootk*ss(.50, .02, s_)+.045*streak+.05*ss(.5, .0, ed)*ss(.3, .9, s_)
        dark = ss(-.0006, .0006, g['sd'][k]); white = ss(.42, .58, g['w'][k]); lite = np.clip(g['lite'][k]+.40*ss(.55, 1., g['dv'][k])*(1-r['head'][k])+.62*g['cheek'][k], 0, 1); rust = g['rust'][k]*(1-.45*r['head'][k])
        c = mix(pal('tan', tone+.05*(warm[ci]-.5)), pal('pale', tone), ss(.25, .75, lite)*.85); c = mix(c, pal('rust', tone), ss(.10, .85, rust)*.9); c = mix(c, pal('dark', tone*1.05-.10+.45*g['thin'][k]), dark*(1-white)*(1-.45*g['thin'][k])); c = mix(c, pal('white', tone+.12), white); c = mix(c, pal('pink', tone+.06), ss(.35, .65, r['earin'][k])); return c.astype('f4'), (dark*(1-white)).astype('f4'), white.astype('f4')
    k0 = base_i; dk = ss(-.0006, .0006, g['sd'][k0]); wh = ss(.42, .58, g['w'][k0]); C4 = mix(mix(pal('tan', np.full(len(k0), .16)), pal('dark', np.full(len(k0), .12)), dk), pal('white', np.full(len(k0), .22)), wh).astype('f4'); D4, W4 = dk.astype('f4'), wh.astype('f4'); H4, S4, R4 = np.zeros(len(p4), 'f4'), np.zeros(len(p4), 'f4'), np.zeros(len(p4), 'f4')
    for st, rootk, tipk, var, tooth, hk, cov in ((LA, .24, .17, .14, .115, 1., 1.), (LB, .10, .17, .16, .10, .55, .55), (LC, .0, .26, .16, .10, .35, .7)):
        I, A, Tt, Ed = st.top(p4, N4); on = I >= 0
        if cov < 1: on &= st.u[np.maximum(I, 0), 5] < cov
        j = np.nonzero(on)[0]; a = I[j]; cur_s = A[j]; c, dk, wh = by_parts(lambda x, y: paint(st, j[x:y], a[x:y], cur_s[x:y], Tt[j[x:y]], Ed[j[x:y]], rootk, tipk, var, tooth), len(j)); fade = ss(.0, .30 if st is LA else .42, cur_s); fade = fade if st is not LA else np.ones_like(fade)
        C4[j] = mix(C4[j], c, fade); D4[j] = lerp(D4[j], dk, fade); W4[j] = lerp(W4[j], wh, fade); br = coat.noise(np.stack([Tt[j]*4+st.u[a, 2]*50, cur_s*1.2+st.u[a, 3]*50, 0*cur_s], 1), 1., 9)
        hh = ((1-Tt[j]**2)*.55+cur_s*.55+.10*br)*hk*(st.L[a]/.030)**.7; H4[j] = np.where(st is LA, hh, H4[j]*(1-fade*.55)+hh*fade+.25*fade*H4[j]); S4[j] = lerp(S4[j], cur_s, fade); R4[j] = np.where(fade > .5, st.u[a, 0], R4[j]); log('層', len(j)/len(p4))
    # ---- 4 倍の画素から元の大きさへ（島の中だけで平均）
    def down(A): Z = np.zeros((2*S, 2*S)+A.shape[1:], 'f4'); Z[M4] = A; m = M4.reshape(S, 2, S, 2).sum((1, 3)).astype('f4'); Z = Z.reshape((S, 2, S, 2)+A.shape[1:]).sum((1, 3)); return (Z/np.maximum(m, 1)[(...,)+(None,)*(A.ndim-1)])[M]
    c, dk, wh, hh, s_, rn = [down(x) for x in (C4, D4, W4, H4, S4, R4)]; log('縮小')
    # ============================================================ 毛のない所と、目の縁・鼻・口（位置の式から直接）
    e = r['eye']; q = np.c_[r['x'], p[:, 1], p[:, 2]].astype(float); ev = lm.eye_uv(q)/lm.EYE_K*1e3; near = e < .045; upv = ss(-.25, .45, ev[:, 1]/np.maximum(np.linalg.norm(ev, axis=1), 1e-6)); mou = mouth_m[mat[t]]; ban = d['ban'][f[t]].max(1) > .5
    ring = np.exp(-((e-.0052)/.0026)**2)*(1-.55*upv)*(r['head'] > .5); c = mix(c, pal('pale', .55+.35*s_), .62*np.clip(ring, 0, 1)*(1-wh))                    # 目の下の明るい縁取り
    lw = .0011+.0021*upv*ss(-19, -8, ev[:, 0]); lid = ss(lw+.0005, lw-.0005, e)*near                                                                             # 上まぶたは太い線、下は細い線
    a, b = np.array([15.5, 2.5]), np.array([25.5, 9.0]); ab = b-a; tt = np.clip(((ev-a)@ab)/(ab@ab), 0, 1); wing = ss(.4, -.4, np.linalg.norm(ev-a-tt[:, None]*ab, axis=1)-2.6*(1-tt)**.8)*near; line = np.maximum(lid, wing); c = mix(c, mix(rgb(46, 30, 32), rgb(84, 56, 48), ss(.6, 1., np.maximum(s_, 0))), line)
    no = r['nose']; h = r['h']; nt = np.clip((h[:, 2]-.4945)/.0165, 0, 1); c = mix(c, mix(mix(rgb(150, 82, 80), rgb(204, 124, 112), ss(.05, .55, nt)), rgb(232, 164, 146), ss(.62, .95, nt)), no); ed = ss(.85, .30, no)*ss(.02, .25, no); c = mix(c, rgb(96, 58, 56), .75*ed)
    nd = np.minimum.reduce([np.linalg.norm(q-x, axis=1) for x in np.vstack([lm.NOSTRIL, (lm.NOSTRIL[1:]+lm.NOSTRIL[:-1])/2])]); c = mix(c, rgb(58, 30, 34), ss(.0021, .0009, nd))
    mo = np.abs(r['mouth']); ml = ss(.0021, .0007, mo)*(r['head'] > .5); c = mix(c, rgb(92, 58, 58), .9*ml); left = (p[:, 0] > 0)&(p[:, 1] < -.1); pd = r['pad']; ps = .5+.35*coat.fbm(p, 60, 53, 1); c = mix(c, np.where(left[:, None], pal('pink', ps), mix(rgb(66, 46, 50), rgb(104, 74, 74), ps)), pd)
    spot = np.zeros(len(p))
    for x in lm.WHISKERS: spot = np.maximum(spot, ss(.0017, .0009, np.linalg.norm(q-x[2], axis=1)))
    c = mix(c, rgb(150, 122, 112), .55*spot); c = mix(c, rgb(178, 100, 100), mou*1.); c = mix(c, rgb(50, 33, 34), (ban&~mou)*1.); bare = np.clip(np.maximum.reduce([no, pd, lid, ml, mou*1., (ban&~mou)*1.]), 0, 1); hh = hh*(1-bare); log('顔の部品')
    # ============================================================ 書き出し
    img = lambda A, fill=0.: (lambda Z: (Z.__setitem__(M, A), Z)[1])(np.full((S, S)+A.shape[1:], fill, 'f4')); dist, ix = edt(~M, return_indices=True); ext = lambda Z: Z[ix[0], ix[1]]
    def save(nm, Z, far=40): Z = np.where((dist < far)[..., None], ext(Z), Z); Image.fromarray((np.clip(Z, 0, 1)*255+.5).astype('u1')).save(f'{O}T_KijiP_{nm}.png', compress_level=6)
    save('BaseColor', img(np.clip(c, 0, 1).astype('f4')), 64); save('Brush', np.stack([img((hh/1.6).clip(0, 1).astype('f4')), img(s_.astype('f4')), img(rn.astype('f4'))], -1)); save('Mask', np.stack([img(np.maximum(dk*(1-bare), 0).astype('f4')), img((wh*(1-bare)).astype('f4')), img((1-bare).astype('f4'))], -1)); log('色')
    # ---- 法線: 元の形の細部 ＋ 一筆ごとの盛り上がり。画素 1 つの実寸を使って傾きを正しく出す
    T = np.einsum('ij,ijk->ik', w, tan[t]); sg = np.sign(T[:, 3:]); T = unit(T[:, :3]-N*dot(T[:, :3], N)); Bt = np.cross(N, T)*sg; Pm = ext(img(p)); px = np.linalg.norm(np.gradient(Pm, axis=1), axis=-1)[M]; py = np.linalg.norm(np.gradient(Pm, axis=0), axis=-1)[M]; mpp = np.clip(np.median(np.r_[px, py]), 1e-5, 1); px, py = [np.clip(a, mpp*.4, mpp*2.5) for a in (px, py)]
    Z = G(ext(img(hh.astype('f4'))), 1.0*S/2048); gy, gx = np.gradient(Z); amp = .0016*(1-.7*r['earin']); gx, gy = np.clip(gx[M]*amp/px, -.75, .75), np.clip(gy[M]*amp/py, -.75, .75)
    s0 = np.load(B+'10_skin.npz'); hv, hf = s0['v'].astype(float), s0['f'].astype(np.int64); hn, _ = gr.normals(hv, hf); di, i = cKDTree(hv).query(p, k=8, workers=-1); wt = 1/(di+8e-4); hN = unit((hn[i]*wt[..., None]).sum(1)); ok = ss(.0040, .0015, di[:, 0])*((hN*N).sum(1) > .3)*(1-ss(.0006, -.0002, e))*(1-mou)
    K = unit(N+(hN-N)*ok[:, None]*.8); K = unit(K-T*gx[:, None]+Bt*gy[:, None]); tn = np.stack([(K*T).sum(1), (K*Bt).sum(1), (K*N).sum(1)], 1); tn[:, 2] = np.maximum(tn[:, 2], .25); tn = unit(tn); Z = img(tn.astype('f4')); Z[~M] = (0, 0, 1); save('Normal', Z*.5+.5)
    ao = np.load(B+'ao.npy'); ao = np.asarray(Image.fromarray(ao).resize((S, S), Image.BILINEAR)); ao = G(ext(np.where(M, ao, 1)), 3*S/2048)[M]; cre = ss(.0, .5, s_); ro = .84-.06*wh+.04*dk; ro = lerp(ro, .30, no); ro = lerp(ro, .62, pd); ro = lerp(ro, .70, r['earin']); ro = lerp(ro, .42, ss(.0016, .0004, e)); ro = lerp(ro, .40, mou*1.)
    save('ORM', np.stack([img(np.clip(ao**.9*(.86+.14*cre), 0, 1).astype('f4'), 1.), img(np.clip(ro, 0, 1).astype('f4'), .8), img(np.zeros(len(p), 'f4'))], -1)); Image.fromarray((np.clip(eye(2*(S//2)), 0, 1)*255+.5).astype('u1')).save(O+'T_KijiP_Eye.png'); log('完了')
