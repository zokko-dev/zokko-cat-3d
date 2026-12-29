"""キジ白の毛色と、毛の長さ・流れ・寝かせ方を、皮膚の上の点 p（作業空間・m）と法線 n の関数として決める。
テクスチャ(61_maps)もストランド(70_groom)もカード(75_cards)もここだけを見るので、距離が変わっても色と柄がずれない。numpy だけで動く。"""
import numpy as np, lm
from lm import ss, nrm, w2h
R = 1e-3/lm.SCALE                                                     # 実寸 mm → 作業空間 m
def srgb(*c): c = np.array(c, float)/255; return np.where(c <= .04045, c/12.92, ((c+.055)/1.055)**2.4)
def to_srgb(c): c = np.clip(c, 0, None); return np.where(c <= .0031308, c*12.92, 1.055*np.maximum(c, 1e-9)**(1/2.4)-.055)

# ============================================================ なめらかな乱数
_T = np.random.default_rng(77).uniform(-1, 1, 65536).astype('f4')
def noise(p, f, seed=0):
    """3 次元の値ノイズ（-1〜1）。f は 1m あたりの山の数"""
    q = np.asarray(p, float)*f+seed*17.31; i = np.floor(q).astype(np.int64); t = q-i; t = t*t*(3-2*t); o = 0
    for a in (0, 1):
        for b in (0, 1):
            for c in (0, 1): h = ((i[..., 0]+a)*73856093 ^ (i[..., 1]+b)*19349663 ^ (i[..., 2]+c)*83492791 ^ seed*2654435) & 65535; o = o+_T[h]*(t[..., 0] if a else 1-t[..., 0])*(t[..., 1] if b else 1-t[..., 1])*(t[..., 2] if c else 1-t[..., 2])
    return o*1.5
def fbm(p, f, seed=0, k=3): return sum(noise(p, f*2**i, seed+i)*.5**i for i in range(k))/1.4

# ============================================================ 部位の重み
def regions(p, n):
    x, y, z = np.abs(p[:, 0]), p[:, 1], p[:, 2]; nx, ny, nz = n[:, 0]*np.sign(p[:, 0]), n[:, 1], n[:, 2]; r = {}
    d = np.linalg.norm(p[:, None, 1:]-lm.TAIL[None, ::4], axis=2); k = d.argmin(1); s = k/(len(lm.TAIL[::4])-1); r['tail_s'] = s
    r['tail'] = ss(.160, .195, y)*ss(.050, .035, d.min(1)); r['tail_t'] = np.gradient(lm.TAIL[::4], axis=0)[k]
    # 頭: 首との境は、耳の後ろ〜あごの角を通る斜めの面
    r['head'] = ss(-.012, .012, (p-lm.HEAD_W)@nrm([0, -.80, .60])+.006)*(y < -.25)*(1-r['tail'])
    r['fleg'] = ss(.262, .215, z)*ss(-.205, -.235, y)*(1-r['head']); r['hleg'] = ss(.262, .205, z+.25*(y-.06))*ss(-.020, .020, y)*(1-r['tail'])
    r['thigh'] = ss(-.005, .040, y)*ss(.375, .335, z)*(1-r['tail'])*ss(.030, .050, x)
    r['ear'] = lm.ear_w(p); r['earin'] = lm.ear_inner(p)*ss(.02, .2, lm.ear_w(p)+.1*(r['head'] > .5)); r['neck'] = ss(-.215, -.265, y)*ss(.325, .375, z)*(1-r['head'])
    r['fwd'] = -.80*ny-.60*nz; r['x'], r['nx'], r['ny'], r['nz'] = x, nx, ny, nz
    e = np.full(len(p), .05); q = p*np.where(p[:, :1] < 0, [-1., 1, 1], 1.); k = (np.linalg.norm(q-lm.EYE_C, axis=1) < .055)&((q-lm.EYE_C)@lm.EYE_AX > -.006); e[k] = lm.lid_d(lm.eye_uv(q[k])); r['eye'] = e     # まぶたの縁からの距離（負=目の中）
    h = w2h(np.c_[x, y, z]); r['h'] = h; r['nose'] = lm.nose_mask(p)*(r['head'] > .5); m = np.full(len(p), .05); k = (h[:, 1] < -.44)&(h[:, 2] < .505)&(h[:, 2] > .46); q = np.c_[x, y, z][k]; a = lm.mouth_a(q); m[k] = np.where(a < lm.MEND, lm.mouth_g(q), .05); ph = (h[:, 1] < -.484)&(h[:, 2] > .4800)&(h[:, 2] < .4965); m = np.where(ph&(x < np.abs(m)), x, m); r['mouth'] = m     # 口の線と人中からの距離
    r['pad'] = lm.pad_mask(p)*(z < .075)*ss(.35, .10, nz); return r

# ============================================================ 柄の線（頭の下絵の座標。片側だけ書く）
LINES = [  # (通過点, 太さ, 濃さ)
 ([(.0262, -.4650, .5590), (.0266, -.4560, .5720), (.0240, -.4400, .5865), (.0215, -.4150, .5960), (.0205, -.3900, .5945), (.0200, -.3650, .5800), (.0200, -.3480, .5570)], .0030, 1.),   # M の外の縦線 → 頭頂 → うなじ
 ([(.0010, -.4655, .5590), (.0075, -.4590, .5695), (.0150, -.4490, .5800), (.0215, -.4370, .5880)], .0027, 1.),                                   # M の谷
 ([(.0050, -.4600, .5680), (.0070, -.4470, .5840), (.0080, -.4280, .5930), (.0085, -.4020, .5980), (.0085, -.3780, .5920), (.0080, -.3550, .5700)], .0025, .95),        # 頭頂の内側の線
 ([(.0150, -.4540, .5750), (.0148, -.4440, .5850), (.0145, -.4220, .5960), (.0140, -.3980, .5975), (.0140, -.3720, .5880), (.0140, -.3520, .5650)], .0019, .85),
 ([(.0010, -.4500, .5820), (.0010, -.4250, .5945), (.0010, -.3950, .5985), (.0010, -.3700, .5880)], .0020, .75),
 ([(.0330, -.4600, .5640), (.0360, -.4500, .5745), (.0350, -.4340, .5850), (.0320, -.4150, .5920)], .0021, .75),                                 # 眉の外から耳の付け根へ
 ([(.0425, -.4570, .5450), (.0520, -.4440, .5470), (.0600, -.4230, .5425), (.0625, -.4020, .5320), (.0590, -.3840, .5190)], .0026, 1.),          # 目尻から頬へ
 ([(.0400, -.4630, .5270), (.0510, -.4490, .5205), (.0595, -.4280, .5120), (.0600, -.4080, .5010), (.0550, -.3920, .4900)], .0025, .95),         # 頬の 2 本目
 ([(.0450, -.4570, .5340), (.0550, -.4400, .5320), (.0610, -.4200, .5260), (.0610, -.4030, .5160)], .0016, .55),                                 # あいだの細い線
 ([(.0330, -.4630, .5130), (.0420, -.4550, .5060), (.0490, -.4390, .4985), (.0515, -.4220, .4925)], .0021, .65),
 ([(.0178, -.4730, .5335), (.0158, -.4775, .5285), (.0140, -.4825, .5220), (.0128, -.4860, .5160)], .0021, .66)]                                # 目頭から鼻のわきへ（涙の線）
def _line(h, nh, P):
    """曲線までの、面に沿った距離と、曲線に沿った割合"""
    C = lm._cub(np.array(P), 60); D = np.full(len(h), 1.); S = np.zeros(len(h))
    for i, c in enumerate(C): q = h-c; o = (q*nh).sum(1); d = np.sqrt(np.maximum((q*q).sum(1)-o*o, 0)+(.35*o)**2); k = d < D; D[k] = d[k]; S[k] = i/59
    return D, S

def pattern(p, n, r=None):
    """dark: 縞(0-1), white: 白, warm: 赤みの強さ, r: 部位"""
    r = r or regions(p, n); x, y, z = r['x'], p[:, 1], p[:, 2]; nz, nx = r['nz'], r['nx']; N = lambda f, s, k=2: fbm(p, f, s, k); hd, tl = r['head'], r['tail']
    # ---- 胴: 背の線と、そこから下りる細い縦縞（途中で切れたり枝分かれしたりする）
    dv = np.clip((.425-z)/.20, 0, 1); u = y-.055*dv**2+.030*ss(-.16, -.27, y)*dv+.0120*N(13, 1)+.0060*N(34, 42)+.0020*N(80, 2); ph = u/.0425; c = np.cos(2*np.pi*ph); ix = np.round(ph).astype(int)+37*(p[:, 0] > 0); one = .5+.5*_T[(ix*911+77) & 65535]; wide = .10+.26*one+.34*N(12, 3)-.30*ss(.62, 1., dv)+.20*ss(.35, 0, dv)
    st = ss(-.62, .72, c-.62+wide+.34*N(60, 45)+.16*N(150, 48))*ss(1.05, .66, dv+.22*N(17, 4)); st = st*ss(-.45, .05, N(30, 5)+.50-.62*dv+.25*one)*(.82+.18*ss(.2, .6, one))*(1-.62*ss(.10, .75, N(38, 46)+.55*dv-.10)*ss(.12, .40, dv)); c2 = np.cos(2*np.pi*(ph*2+.23+.12*N(20, 43))); st = np.maximum(st, .60*ss(.55, .95, c2+.55*N(24, 6))*ss(.15, .35, dv)*ss(.85, .6, dv))
    top = ss(.25, .7, nz)*(z > .36); dl = ss(.0125, .0075, x+.0035*N(30, 7))*top; dl = np.maximum(dl, .72*ss(.0050, .0022, np.abs(x-.0215-.003*N(20, 8)))*top); sad = ss(.058, .008, x+.010*N(16, 47))*ss(.05, .75, nz)*(z > .34); body = np.maximum(np.maximum(st, dl), .62*sad+.25*st*sad)
    # ---- もも: 斜めの縞、脚: 横の帯（内側では薄い）
    v = z*.93-(y-.07)*.36+.0095*N(17, 9)+.0040*N(40, 44); th = ss(-.10, .60, np.cos(2*np.pi*v/.0400)+.60*N(18, 10)+.16*N(90, 53)-.30); w = r['thigh']*ss(.10, .32, nx); body = body*(1-w)+th*w
    v = z+.10*(y+.29)+.0050*N(24, 11); out = .25+.75*ss(-1.0, -.30, nx+.45*np.abs(r['ny'])+.22*N(26, 49)); fb = ss(-.02, .62, np.cos(2*np.pi*v/.0335)+.46*N(20, 12)+.16*N(90, 50)-.20)*out; hb = ss(-.02, .62, np.cos(2*np.pi*(z*.9-(y-.1)*.42+.004*N(24, 13))/.0300)+.46*N(20, 14)+.16*N(90, 52)-.18)*out
    f, h_ = r['fleg'], r['hleg']; fade = ss(.030, .062, z); body = body*(1-f)+fb*f*(.35+.65*fade); body = body*(1-h_)+hb*h_*(.35+.65*fade)
    sole = ss(.15, .55, r['ny'])*ss(.135, .105, z)*ss(.018, .034, z)*(y > .05); body = np.maximum(body, .85*sole)                       # 後足の裏側（かかと〜足裏）は黒っぽい
    # ---- 尾: 輪 8 本、先は黒
    s = r['tail_s']+.006*N(30, 15); up = ss(-.2, .7, nz*np.abs(r['tail_t'][:, 0])/np.maximum(np.linalg.norm(r['tail_t'], axis=1), 1e-6)-r['ny']*0); ring = ss(-.05, .38, np.cos(2*np.pi*(s-.045)/.108)+.22*N(26, 16)+.35*s); t = np.maximum(ring, .75*ss(.0060, .0030, x)*up); t = np.maximum(t, ss(.845, .872, s)); body = body*(1-tl)+t*tl
    # ---- 首の輪と、うなじの線
    q = z-.55*(y+.30); nk = ss(.05, .42, np.cos(2*np.pi*(q+.006*N(18, 17))/.050)+.35*N(15, 18)-.30)*ss(-.35, .2, nx); body = np.where(r['neck'] > 0, body*(1-r['neck'])+np.maximum(.85*nk, dl)*r['neck'], body)
    # ---- 顔
    h, nh = r['h'], np.c_[nx, r['ny'], nz]; k = np.nonzero((hd > 0)|((h[:, 1] < -.335)&(h[:, 2] > .54)))[0]; face = np.zeros(len(p)); wob = 1+.45*N(60, 19)[k]
    for li, (P, w, a) in enumerate(LINES[:-1]): d, s_ = _line(h[k], nh[k], P); face[k] = np.maximum(face[k], a*ss(1.60, .30, (d+.0011*N(230, 40)[k])/(w*wob*(.60+.75*np.sin(np.pi*np.clip(s_*.86+.10, 0, 1)))))*(1 if li < 2 else ss(-1.0, -.3, noise(p[k], 60, 20))))
    crown = .50*ss(.024, .008, x)*ss(-.450, -.415, h[:, 1])*ss(.582, .592, h[:, 2]); tick = .30*ss(.1, .8, N(95, 21))*ss(.555, .575, h[:, 2]); face = np.maximum(face, np.maximum(crown, tick)*(1-r['ear']))
    e = r['eye']; rim = ss(.0017, .0006, e)*(e > -.002); ev = lm.eye_uv(np.c_[x, y, z]); low = ss(.35, -.35, ev[:, 1]/np.maximum(np.linalg.norm(ev, axis=1), 1e-6)); goggle = ss(.0010, .0022, e)*ss(.0085, .0040, e)*(.30+.70*low)                                       # 目の縁は黒、その外は明るい輪
    tear = np.zeros(len(p)); d, _ = _line(h[k], nh[k], LINES[-1][0]); tear[k] = LINES[-1][2]*ss(1.7, .3, (d+.0008*N(230, 40)[k])/LINES[-1][1]); face = np.maximum(np.maximum(face*(1-.75*goggle), tear), rim); ear = r['ear']*(1-r['earin']); s_, f_, t_ = lm.ear_loc(np.c_[x, y, z]); spot = np.exp(-((t_-.42)/.20)**2-(s_/.0105)**2); face = face*(1-ear)+ear*np.clip(.50+.45*ss(.55, .85, t_)-.55*spot+.25*N(40, 22), 0, 1)     # 耳の背: 縁が黒く、まん中に明るい斑
    dark = np.where(k is None, 0, body*(1-hd)+face*hd); dark = np.maximum(dark, face*(r['ear'] > .05)*r['ear'])
    # ---- 白
    nb = N(22, 23)+.35*N(70, 24); hx, hy, hz = h.T; muz = np.sqrt((hx/.0285)**2+((hz-.4840)/.0245)**2+((hy+.4870)/.0370)**2)+.12*nb; wm = ss(1.26, .80, muz+.07*N(150, 41))*ss(.5105, .4995, hz-.30*np.clip(hx-.008, 0, .02)+.0012*nb)
    under = ss(.480, .470, hz+.004*nb)*ss(.060, .046, hx+.004*nb)*hd                                                                    # あごの下
    W = np.interp(z, [.24, .30, .35, .40, .45, .50], [.032, .038, .042, .041, .040, .044]); ch = ss(1.12, .92, x/W+.16*nb)*ss(.02, .26, r['fwd'])*ss(-.155, -.19, y)*(1-r['fleg']*ss(.24, .20, z))
    lo = N(9, 51); en = ss(-.17, -.27, y)+ss(.02, .12, y); be = ss(-.18, -.50, nz+.20*nb+.34*lo+.30*en)*ss(.075, .050, x+.014*nb+.014*lo+.026*en)*ss(-.29, -.23, y+.02*lo)*ss(.150, .105, y+.03*lo)*ss(.325, .290, z+.012*lo)*(1-np.maximum(r['fleg'], h_)*ss(.03, .05, x)*ss(.225, .195, z))
    sock = (p[:, 0] > 0)*r['fleg']*ss(.0060, -.0060, z-.092-.010*nb+.05*(y+.30))                                                         # 左前足だけの白い靴下
    white = np.clip(np.maximum.reduce([wm*hd, under, ch*(1-hd), be, sock]), 0, 1)*(1-tl); warm = np.clip(.45+.40*N(9, 25)+.35*ss(.1, .9, dv)*(1-hd)+.45*hd*ss(.555, .53, hz)-.25*dl, 0, 1); lite = np.clip(.75*goggle*hd+.55*ss(.1, -.5, nx)*np.maximum(f, h_)+.35*ss(.1, -.5, nz)*(1-hd), 0, 1)
    sp = np.zeros(len(p)); q = np.c_[x, y, z]; k = np.nonzero((hy < -.462)&(hz < .507)&(hz > .478)&(hd > .5))[0]
    for w_ in lm.WHISKERS: sp[k] = np.maximum(sp[k], ss(.0026, .0010, np.linalg.norm(q[k]-w_[2], axis=1)))                                       # ひげの根元の点々
    dark = np.maximum(dark*(1-white), .50*sp); white = white*(1-.45*sp)
    rust = np.clip(.95*ss(.017, .008, hx)*ss(.4995, .506, hz)*ss(.545, .522, hz)*hd+.75*ear*ss(.10, .55, 1-t_)+.55*ss(.030, .010, np.abs(np.linalg.norm(q-lm.EAR_BASE, axis=1)-.030))*ss(-.41, -.375, hy)*hd+.13*(np.maximum(f, h_))*ss(.02, .10, z)*(1-dark)+.30*ss(.62, .95, dv)*(1-hd)*(1-tl), 0, 1)
    return dict(dark=np.clip(dark, 0, 1), white=white, warm=warm, lite=lite, rust=rust, r=r)

# ============================================================ 1 本の毛の色（アグーチ: 灰色の根元 → 暗い中ほど → 明るい帯 → 黒い先）
C = dict(root=srgb(86, 74, 64), body=srgb(62, 50, 41), black=srgb(36, 29, 25), tip=srgb(24, 20, 17), tan=srgb(194, 165, 128), ochre=srgb(186, 143, 95), pale=srgb(226, 211, 186), rust=srgb(172, 106, 60), w_root=srgb(226, 217, 207), w=srgb(244, 239, 232))
def band(g, t, rnd):
    """g: pattern の結果（毛ごと）, t: 根元0→毛先1, rnd: (毛,6) = 明るさ, 色味, 帯の有無(0-1), 帯の位置, 帯の幅, 下毛なら1 → (毛,点,3) リニア。
    縞は「帯を持たない黒い毛の割合」と「帯の細さ」で表すので、縁が自然ににじみ、地も縞も胡麻塩になる"""
    m = lambda a, b, w: a+(b-a)*np.asarray(w)[..., None]; col = lambda k: np.asarray(g[k])[:, None]; d, w, wm, lt, ru = [col(k) for k in ('dark', 'white', 'warm', 'lite', 'rust')]; T = np.broadcast_to(t, (len(d), np.shape(t)[-1])); r = np.asarray(rnd, float); br, hue, u, pos, wid, und = [r[:, i:i+1] for i in range(6)]
    hue_c = m(m(m(C['tan'], C['ochre'], wm), C['pale'], .8*lt), C['rust'], .85*ru); has = ss(-.08, .08, (1-.90*ss(.08, .74, d))*(.84+.16*lt)-u); W = (.150+.055*wid)*(1-.50*d); c0 = .69+.055*pos-.05*lt; b = has*ss(c0-W-.05, c0-W+.06, T)*ss(c0+W+.06, c0+W-.03, T)
    base_ = m(m(C['root'], m(C['body'], hue_c, .22+.30*lt+.25*ru), ss(.08, .36, T)), C['black'], ss(.10, .75, d)*ss(.02, .30, T)); c = m(m(base_, C['tip'], ss(.72, .95, T)*(1-.75*lt)*(1-und)), hue_c, np.clip(b*(1-und)+und*.42*(1-d)*ss(.2, .7, T), 0, 1)); wh = m(C['w_root'], C['w'], ss(.0, .5, T))
    c = m(c, wh, ss(.35, .65, w)); k = 1+br*(1-.65*w); return np.clip(c*k[..., None]*(1+hue[..., None]*np.array([.6, 0, -.8])), .002, .93)
def base(g, p):
    """毛のすき間から見える地の色（遠目の平均色）。帯の有無を混ぜた平均"""
    n = len(p); t = np.array([.50, .62, .72, .84, .95]); o = 0
    for u in (.1, .35, .6, .85): o = o+band(g, t, np.tile([0, 0, u, 0, 0, 0], (n, 1))).mean(1)
    return o/4

# ============================================================ 毛の長さ（実寸 mm）・流れ・寝かせ方
def length(p, n, r):
    x, y, z = r['x'], p[:, 1], p[:, 2]; h = r['h']; nz, ny, nx = r['nz'], r['ny'], r['nx']; L = 10.5+2.5*ss(.6, -.1, nz); L = L+4*ss(-.2, -.7, nz)
    nk = r['neck']; L = L*(1-nk)+(16+3*ss(.1, .7, r['fwd']))*nk; ch = ss(.15, .6, r['fwd'])*ss(-.20, -.26, y)*ss(.25, .29, z)*(1-r['head']); L = L*(1-ch)+19*ch
    L = L*(1-r['thigh'])+(13+3*ss(.2, .8, ny))*r['thigh']; f = r['fleg']; L = L*(1-f)+(np.interp(z, [0, .03, .06, .11, .17, .24], [3.0, 3.8, 5.6, 7.6, 9.4, 11.5])+3*ss(.3, .8, ny)*ss(.07, .13, z))*f
    q = r['hleg']; L = L*(1-q)+(np.interp(z, [0, .03, .06, .11, .16, .22, .28], [3.0, 3.8, 5.6, 7.4, 9.2, 11.5, 13])+3*ss(.3, .8, ny)*ss(.12, .18, z))*q; L = L*(1-r['tail'])+(16.5+3.5*np.sin(np.pi*np.clip(r['tail_s']*1.02, 0, 1)))*r['tail']
    back = np.interp(h[:, 1], [-.500, -.480, -.460, -.440, -.420, -.395, -.365], [1.6, 2.3, 3.9, 6.4, 9.6, 13, 15.5]); up = np.interp(h[:, 1], [-.480, -.460, -.435, -.405, -.370], [2.2, 3.9, 5.6, 7.6, 12]); tp = ss(.545, .580, h[:, 2]); un = np.interp(h[:, 1], [-.500, -.480, -.455, -.425, -.390], [2.1, 3.6, 7.5, 13, 16.5]); uw = ss(.482, .466, h[:, 2])
    F = (back*(1-tp)+up*tp)*(1-uw)+un*uw; F = F*np.interp(r['eye'], [.000, .006, .018], [.45, .60, 1]); L = L*(1-r['head'])+F*r['head']; t_ = lm.ear_loc(np.c_[x, y, z])[2]; L = L*(1-r['ear'])+(3.6-2.3*ss(.55, .95, t_))*r['ear']; return np.maximum(L, 1.5)
def flow(p, n, r):
    """毛流れ（面に沿わせる前の向き）"""
    x, y, z = r['x'], p[:, 1], p[:, 2]; g = np.sign(p[:, 0]); O = np.zeros(len(p)); V = lambda a, b, c: np.stack([a+O, b+O, c+O], 1); mix = lambda D, E, w: D*(1-w[:, None])+E*w[:, None]
    D = V(0, 1, -.18-.50*ss(.6, .1, r['nz'])); D = mix(D, V(0, 1, -.15), ss(-.3, -.7, r['nz'])); D = mix(D, V(0, .55, -1), .75*r['thigh']); D = mix(D, V(0, .22+.35*ss(.2, .8, r['ny']), -1), np.maximum(r['fleg'], r['hleg'])*ss(.03, .07, z)); D = mix(D, V(0, -.85, -.55), np.maximum(r['fleg'], r['hleg'])*ss(.055, .025, z)*ss(.0, .5, r['nz']))
    D = mix(D, V(.10*g, .75, -.75), r['neck']); D = mix(D, V(.12*g, .10, -1), ss(.15, .6, r['fwd'])*ss(-.19, -.25, y)*ss(.23, .27, z)*(1-r['head'])); t = r['tail_t']/np.maximum(np.linalg.norm(r['tail_t'], axis=1), 1e-9)[:, None]; D = mix(D, np.c_[O, t], r['tail'])
    h = r['h']*np.where(p[:, :1] < 0, [-1., 1, 1], 1); H = h-np.array([0, -.500, .5075]); H /= np.linalg.norm(H, axis=1)[:, None]; H[:, 1] += .30; H[:, 2] -= .55*ss(-.445, -.40, h[:, 1])*ss(.565, .53, h[:, 2]); H[:, 2] -= .35*ss(.490, .475, h[:, 2]); D = mix(D, H, r['head']); w = lm.EAR_W*np.array([1, 1, 1]); D = mix(D, np.stack([w[0]*g, w[1]+.9*ss(.55, .95, lm.ear_loc(np.c_[x, y, z])[2]), w[2]-.5*ss(.7, 1., lm.ear_loc(np.c_[x, y, z])[2])], 1), r['ear']); return D
def lift(p, n, r):
    """根元の立ち上がり角(度)。顔と脚はよく寝て、頬・首・胸・尾はふくらむ"""
    a = np.full(len(p), 20.); a = a+5*r['neck']+4*ss(.15, .6, r['fwd'])*(p[:, 1] < -.2)-3*np.maximum(r['fleg'], r['hleg']); ck = r['head']*ss(-.450, -.405, r['h'][:, 1])*ss(.575, .545, r['h'][:, 2]); a = a*(1-r['head'])+(19+13*ck)*r['head']; a = a*(1-r['tail'])+27*r['tail']; return a*(1-r['ear'])+9*r['ear']
