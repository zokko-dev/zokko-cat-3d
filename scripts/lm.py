"""位置の決まりごと（目・口・鼻・耳・指・尾・ひげ）と、頭の変形の写像。numpy だけで動く。
ほかの工程は数値を写さず、ここから import する。座標は作業空間（-Y 向き、+X=猫の左、m）。左(+x)側だけを書き、右は鏡。"""
import math, os
import numpy as np
SCALE = .58                                                          # 書き出しで掛ける倍率
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def ss(a, b, x): t = np.clip((np.asarray(x, float)-a)/(b-a), 0, 1); return t*t*(3-2*t)
def nrm(a): a = np.asarray(a, float); return a/np.linalg.norm(a)

# ============================================================ 頭の変形（原型の顔 → この猫の顔）
HEAD_J = np.array([0, -.362, .505]); SRC_S = 1.10                    # 原型を、原型の head 関節のまわりに 1.10 倍した寸法で「頭の下絵」を描く
HEAD_W = np.array([0, -.340, .451])                                  # この猫の head 関節（作業空間）。原型より低く後ろ＝首を短く。骨もこの位置を使う
HEAD_K = 1.08                                                             # 下絵 → 作業空間の倍率（体つきに合わせた仕上げ）
HEAD_S = SRC_S*HEAD_K                                                # 原型 → 作業空間の倍率
FACE_Z, FACE_C = .532, .85                                           # 目の線より下を縦に詰める割合（面長をなくす）
LIP_Z, LIP_C = .4938, .60                                            # 鼻の下（人中・口・あご）はさらに詰める。猫の鼻〜あごは、目〜鼻の 6〜7 割しかない
MUZ_Y, MUZ_K = -.474, 1.06                                           # 目より前の鼻づらを前へ伸ばす割合（横顔が平らにならないように）
def _sp(d, w): return w*np.logaddexp(0, d/w)
def fz(z): z = np.asarray(z, float); return z+(1-FACE_C)*_sp(FACE_Z-z, .006)+(FACE_C-LIP_C)*_sp(LIP_Z-z, .003)      # なめらかで単調
def fy(y): y = np.asarray(y, float); return y-(MUZ_K-1)*_sp(MUZ_Y-y, .006)
def fy_inv(v):
    y = np.asarray(v, float)
    for _ in range(16): y = v+(MUZ_K-1)*_sp(MUZ_Y-y, .006)
    return y
def fz_inv(y):
    z = np.asarray(y, float)
    for _ in range(26): z = y-(fz(z)-z)
    return z
def h2w(p): p = np.asarray(p, float); return HEAD_W+(np.stack([p[..., 0], fy(p[..., 1]), fz(p[..., 2])], -1)-HEAD_J)*HEAD_K            # 下絵 → 作業空間
def w2h(p): q = HEAD_J+(np.asarray(p, float)-HEAD_W)/HEAD_K; return np.stack([q[..., 0], fy_inv(q[..., 1]), fz_inv(q[..., 2])], -1)
def to_src(p):
    """頭の下絵の点 → 原型の点。x>=0 の側で定義。鼻づらを縮め、鼻筋を細く、額を丸くする"""
    p = np.asarray(p, float); q = p.copy()
    # 鼻づら: 目の面 y0 より前だけを前後に縮める（なめらかに傾きを変える）
    y0, k, w = -.462, .80, .010; d = y0-q[..., 1]; s = w*np.logaddexp(0, d/w); fz = ss(.555, .520, q[..., 2]); q[..., 1] = q[..., 1]-s*(1/k-1)*fz
    # 鼻筋と口元を細く
    m = ss(-.450, -.482, p[..., 1])*ss(.572, .535, p[..., 2]); q[..., 0] = q[..., 0]*(1+.16*m)
    # あごを上へ寄せる（z が低いほど強く）
    q[..., 2] = q[..., 2]-.010*ss(.486, .462, p[..., 2])*ss(-.42, -.455, p[..., 1])
    return HEAD_J+(q-HEAD_J)/SRC_S
def from_src(q):
    """to_src の逆（原型 → 頭の下絵）"""
    q = np.atleast_2d(np.asarray(q, float)); p = HEAD_J+(q-HEAD_J)*SRC_S
    for _ in range(60): p = p+(q-to_src(p))*SRC_S*.7
    return p[0] if len(p) == 1 else p
def to_work(q): return h2w(from_src(q))                              # 原型の頭の点 → 作業空間（x>=0 側）

# ============================================================ 目
EYE_K = .80                                                          # 目の大きさ（下の寸法に掛ける。実物は顔の幅の 1/6 ほど）
EYE_R = .0188*EYE_K*HEAD_K                                                        # 眼球の半径
EYE_AX = nrm([.30, -.95, .06])                                       # 視軸（前・やや外・わずかに上）
EYE_C = h2w([.0302, -.4692, .5395])-EYE_AX*EYE_R                # 眼球の中心
IRIS_R = .0154*EYE_K*HEAD_K                                                       # 角膜輪部（虹彩の外周）の半径
EYE_U = nrm(np.cross([0, 0, 1.], -EYE_AX)*-1)
if EYE_U[0] < 0: EYE_U = -EYE_U
EYE_V = nrm(np.cross(EYE_U, -EYE_AX))
if EYE_V[2] < 0: EYE_V = -EYE_V
# まぶたの縁の通過点（目の面の u,v。mm。目頭 → 目尻）。目頭は鼻へ向かう細い切れ込み、丸い開口はその 5mm ほど外から
_LUP = np.array([(-18.2, -8.6), (-16.0, -6.0), (-14.5, -1.8), (-11.5, 4.3), (-6.6, 8.9), (-.5, 11.0), (6.3, 10.2), (12.2, 6.9), (16.8, 1.8)])*1e-3*EYE_K
_LLO = np.array([(-18.2, -8.6), (-15.0, -8.9), (-10.7, -10.5), (-5., -12.9), (.7, -13.5), (6.4, -12.3), (11.7, -8.5), (15.3, -3.4), (16.8, 1.8)])*1e-3*EYE_K
P0, P1 = _LUP[0], _LUP[-1]                                           # 目頭・目尻
LID_T = .0011*HEAD_K                                                        # まぶたの厚み
def _cub(P, n=800):
    """点を通る自然 3 次曲線（媒介変数は弦長の平方根の累計）"""
    P = np.asarray(P, float); t = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1)**.5)]); h = np.diff(t); N = len(t); A = np.eye(N); b = np.zeros(P.shape); s = np.diff(P, axis=0)/h[:, None]
    for i in range(1, N-1): A[i, i-1:i+2] = h[i-1], 2*(h[i-1]+h[i]), h[i]; b[i] = 6*(s[i]-s[i-1])
    M = np.linalg.solve(A, b); u = np.linspace(0, t[-1], n); i = np.clip(np.searchsorted(t, u, 'right')-1, 0, N-2); a = (t[i+1]-u)[:, None]; c = (u-t[i])[:, None]; H = h[i][:, None]
    return M[i]*a**3/(6*H)+M[i+1]*c**3/(6*H)+(P[i]/H-M[i]*H/6)*a+(P[i+1]/H-M[i+1]*H/6)*c
def _even(C, n):
    """曲線を長さで n 等分した点（両端を含む n+1 点）"""
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(C, axis=0), axis=1))]); u = np.linspace(0, d[-1], n+1); return np.stack([np.interp(u, d, C[:, i]) for i in range(C.shape[1])], -1)
def lid_sh(uv):
    """目頭→目尻の弦に沿った割合 s と、弦からの高さ h"""
    d = P1-P0; L = np.linalg.norm(d); d = d/L; n = np.array([-d[1], d[0]]); q = np.asarray(uv, float)-P0; return (q@d)/L, q@n
_CU, _CL = _cub(_LUP), _cub(_LLO); _TU, _TL = [np.stack(lid_sh(c), -1) for c in (_CU, _CL)]
LID_UP, LID_LO = float(_TU[:, 1].max()), float(-_TL[:, 1].min())      # 弦から測った上下の張り出し
def lid_h(s): return np.interp(s, *_TU.T), -np.interp(s, *_TL.T)     # 弦の位置 s での上下の高さ
def lid_g(uv):
    """まぶたの開口。負=内側（目が見える範囲）。値はおおよその距離 m"""
    s, h = lid_sh(uv); up, lo = lid_h(np.clip(s, 0, 1)); g = np.maximum(h-up, -lo-h); o = np.maximum(-s, s-1)*np.linalg.norm(P1-P0); return np.where(o > 0, np.hypot(o, h), g)
def lid_curve(n=200):
    """開口の輪郭 (2n,2)。目頭 → 上まぶた → 目尻 → 下まぶた。上下それぞれ長さで n 等分"""
    return np.vstack([_even(_CU, n)[:-1], _even(_CL, n)[:0:-1]])
def lid_d(uv):
    """開口の輪郭までの本当の距離（負=内側）。形づくりや重みづけはこちらを使う"""
    uv = np.asarray(uv, float); C = lid_curve(160); a, b = C, np.roll(C, -1, 0); d = b-a; f = uv.reshape(-1, 2); D = np.full(len(f), 1e9)
    for p, e in zip(a, d): q = f-p; t = np.clip(q@e/max(e@e, 1e-18), 0, 1); D = np.minimum(D, (q[:, 0]-t*e[0])**2+(q[:, 1]-t*e[1])**2)
    return (np.sqrt(D)*np.sign(lid_g(f)+1e-12)).reshape(uv.shape[:-1])
def eye_uv(p): q = np.asarray(p, float)-EYE_C; return np.stack([q@EYE_U, q@EYE_V], -1)

# ============================================================ 鼻
NOSE = h2w([0, -.5030, .5030])                                  # 鼻鏡の中心
NOSE_K = .80                                                         # 鼻鏡の大きさ
def nk(p): p = np.array(p, float); p[..., 0] *= NOSE_K; p[..., 2] = .5030+(p[..., 2]-.5030)*NOSE_K; return p      # 鼻の部品を中心へ縮める
NOSE_EDGE = np.array([1, 1])*[NOSE_K, NOSE_K]*(np.array([(0, .5109), (.0060, .5101), (.0104, .5066), (.0107, .5040), (.0097, .4988), (.0052, .4949), (.0016, .4934), (0, .4934)])-[0, .5030])+[0, .5030]   # 鼻鏡の縁（下絵の x,z。正面から見た形）
def nose_mask(p):
    """鼻鏡（毛のない所）なら 1、外は 0。縁は約 0.8mm でぼかす。p は作業空間の表面の点（左右どちらでも）"""
    q = w2h(p); x, z = np.abs(q[..., 0]), q[..., 2]; D = np.full(x.shape, 1e9); ins = np.zeros(x.shape, bool); E = NOSE_EDGE
    for i in range(len(E)-1):
        a, b = E[i], E[i+1]; d = b-a; t = np.clip(((x-a[0])*d[0]+(z-a[1])*d[1])/(d@d), 0, 1); D = np.minimum(D, np.hypot(x-a[0]-t*d[0], z-a[1]-t*d[1])); c = (a[1] > z) != (b[1] > z); ins ^= c & (x < a[0]+d[0]*(z-a[1])/np.where(d[1] == 0, 1e-12, d[1]))
    return ss(-.0004, .0004, np.where(ins, D, -D))*ss(-.4895, -.4925, q[..., 1])
NOSTRIL = h2w(nk([(.0040, -.4992, .5018), (.0066, -.4978, .5005), (.0090, -.4945, .4992)]))   # 鼻孔（内側の丸い所 → 外の切れ込み）

# ============================================================ ひげ
PAD_C, PAD_R, PAD_AX = np.array([.0122, -.4812, .4893]), np.array([.0166, .0168, .0140]), ((1, .46, .16), (0, 1, 0))   # ひげ袋の楕円体（下絵）
WHISKER_PAD = h2w([.0170, -.4890, .4897])                            # ひげ袋の動きの中心
BROW_C = h2w([.0285, -.4672, .5600])                                 # 眉の中心
def _whisk():
    """(列, 番号, 根元, 向き, 長さ, 太さ)。根元はひげ袋の楕円体の上なので、使う側で一番近い表面へ寄せる"""
    o = []; a1 = nrm(PAD_AX[0]); a2 = np.array(PAD_AX[1], float); a2 = nrm(a2-a1*(a2@a1)); M = np.array([a1, a2, np.cross(a1, a2)])
    for r, (el, n, f0, f1) in enumerate(((31, 3, 40, 74), (13, 4, 30, 82), (-6, 5, 24, 86), (-25, 4, 32, 78))):       # 上から 4 列: 仰角, 本数, 前後の方位
        for k in range(n):
            t = k/(n-1); az = math.radians(f0+(f1-f0)*t); e = math.radians(el-3*t); u = np.array([math.sin(az)*math.cos(e), -math.cos(az)*math.cos(e), math.sin(e)]); v = M@u; p = PAD_C+u/math.sqrt(((v/PAD_R)**2).sum())
            d = nrm([1., -.40+.72*t, (.30, .10, -.08, -.26)[r]]); o.append((r, k, h2w(p), d, (.050+.058*t**.8)*(.86, 1.02, 1.06, .84)[r], .00023-.00004*(1-t)))
    return o
WHISKERS = _whisk()                                                  # 片側 16 本
BROW_WHISKERS = [(k, h2w([.0212+.0042*k, -.4698+.0014*k, .5580+.0018*k-.0006*k*k]), nrm([.22+.13*k, -.50, 1.]), .030+.006*(k in (1, 2, 3)), .00015) for k in range(5)]   # (番号, 根元, 向き, 長さ, 太さ)

# ============================================================ 口（MC を中心とした水平の角度 → z）
MA = np.radians([0, 8, 16, 24, 32, 40, 48, 56, 64, 72, 80]); MZ = np.array([.4808, .4791, .4777, .4770, .4772, .4783, .4799, .4817, .4833, .4845, .4850]); MZ = HEAD_W[2]+(fz(MZ)-HEAD_J[2])*HEAD_K
MC = np.array([0, HEAD_W[1]+(-.448-HEAD_J[1])*HEAD_K]); MEND = math.radians(72)
def mouth_a(p): return np.arctan2(np.abs(p[..., 0]-MC[0]), -(p[..., 1]-MC[1]))
MOUTH_CORNER = h2w([.0350, -.4593, .4848])                          # 口角
MOUTH_TIP = h2w([0, -.4955, .4808])                                  # 上唇のまん中
def mouth_g(p): return p[..., 2]-np.interp(mouth_a(p), MA, MZ)

# ============================================================ 耳
EAR_BASE = h2w([.0415, -.3990, .5800]); EAR_TIP = h2w([.0636, -.4067, .6305])
EAR_W = nrm(EAR_TIP-EAR_BASE); EAR_H = float(np.linalg.norm(EAR_TIP-EAR_BASE))   # 耳の軸（根元→先）と高さ
EAR_F = np.array([.50, -.86, .0]); EAR_F = nrm(EAR_F-EAR_W*(EAR_F@EAR_W))         # 開く向き（前・外）
EAR_S = np.cross(EAR_W, EAR_F)                                       # 耳の幅の向き（外側が +）
_ET = np.array([-.35, 0, .25, .5, .72, .86, .94, 1.0])                    # 高さの割合
_EI = np.array([.0215, .0262, .0236, .0186, .0136, .0100, .0078, .0060])  # 内側の縁までの幅（先の丸みを付ける前）
_EO = np.array([.0215, .0272, .0264, .0218, .0156, .0110, .0082, .0060])  # 外側の縁までの幅
_ED = np.array([.0180, .0205, .0186, .0140, .0092, .0064, .0050, .0040])  # 背のふくらみの深さ
_EC = .860                                                           # ここから上は丸く閉じる（耳先の丸み）
def _pc(x, y):
    """単調な3次補間の係数表（scipy に頼らず滑らかに）"""
    h = np.diff(x); d = np.diff(y)/h; m = np.zeros(len(x)); m[1:-1] = np.where(d[1:]*d[:-1] > 0, 2*d[1:]*d[:-1]/np.where(d[1:]+d[:-1] == 0, 1, d[1:]+d[:-1]), 0); m[0], m[-1] = d[0], d[-1]
    X = np.linspace(x[0], x[-1], 400); i = np.clip(np.searchsorted(x, X, 'right')-1, 0, len(x)-2); t = (X-x[i])/h[i]
    return X, y[i]*(1+2*t)*(1-t)**2+m[i]*h[i]*t*(1-t)**2+y[i+1]*t*t*(3-2*t)+m[i+1]*h[i]*t*t*(t-1)
_EP = [_pc(_ET, a*HEAD_K*k) for a, k in ((_EI, .95), (_EO, .95), (_ED, 1.))]
def ear_loc(p): q = np.asarray(p)-EAR_BASE.astype('f4'); return q@EAR_S.astype('f4'), q@EAR_F.astype('f4'), (q@EAR_W.astype('f4'))/EAR_H   # 幅, 前, 高さ(0-1)
def ear_prof(t):
    """高さ t での (内の幅, 外の幅, 深さ)"""
    c = np.sqrt(np.clip(1-(np.clip((np.asarray(t, float)-_EC)/(1-_EC), 0, 1))**2, 0, 1)); return tuple(np.interp(t, *a)*c for a in _EP)
def ear_edge(t): return np.interp(t, [-.3, 0, .3, .7, 1], [.0063, .0047, .0016, .0002, 0])   # 縁が前へ立ち上がる量
def ear_at(a, t):
    """耳の殻の中面の点。a=0 外の縁 … π 内の縁、t=高さ"""
    a, t = np.broadcast_arrays(np.asarray(a, float), np.asarray(t, float)); hi, ho, d = ear_prof(t); c = np.cos(a); return EAR_BASE+EAR_W*(EAR_H*t)[..., None]+EAR_S*(np.where(c > 0, ho, hi)*c)[..., None]-EAR_F*(d*np.sin(a))[..., None]
def ear_rim(n=80, t0=0.):
    """耳の縁の中心線 (2n+1,3)。内側の根元 → 耳先 → 外側の根元"""
    t = t0+(1-t0)*np.sin(np.linspace(0, np.pi/2, 400)); q = [ear_at(a, t)+EAR_F*ear_edge(t)[:, None] for a in (np.pi, 0.)]; return _even(np.vstack([q[0], q[1][-2::-1]]), 2*n)

EAR_MID = EAR_BASE+(EAR_TIP-EAR_BASE)*.5
def ear_w(p):
    """耳介への重み 0-1（根元でなめらかに 0。x は絶対値で見る）"""
    p = np.abs(np.asarray(p, float)*[1, 0, 0])+np.asarray(p, float)*[0, 1, 1]; s, f, t = ear_loc(p); return ss(-.04, .20, t)*ss(.036, .028, np.hypot(s, f+.006))
def ear_floor(s, f, t):
    """耳の内側のくぼみの底と前の壁（負=くぼみの中、m）。外寄りほど深い。形づくりと塗り分けの両方で使う"""
    return (-.04-.14*ss(-.012, .010, s)-t)*EAR_H+np.clip(f+.003, 0, None)*2.4
def ear_inner(p):
    """耳の内側（くぼんだ面と、奥へ続く漏斗）なら 1、背側や頭の面なら 0。これだけで使える（ear_w を掛けると漏斗が抜ける）"""
    p = np.abs(np.asarray(p, float)*[1, 0, 0])+np.asarray(p, float)*[0, 1, 1]; s, f, t = ear_loc(p); hi, ho, d = [np.maximum(a, 4e-4) for a in ear_prof(np.clip(t, -.3, .999))]; e = np.sqrt((s/np.where(s > 0, ho, hi))**2+(np.minimum(f, 0)/d)**2)
    a = ss(1.02, .98, e)*ss(.0035, .0010, ear_floor(s, f, t))*ss(.0012, -.0004, f-ear_edge(t))*(t < 1); h = np.clip(-t/.24, 0, 1); q = np.sqrt((s-.0060+.0050*h)**2+(f+.0080+.0005*h)**2+((t+.24*h)*EAR_H)**2)
    return np.maximum(a, ss(.0135-.0045*h, .0115-.0045*h, q)*(t < .06)*(t > -.36)*ss(.0035, .0010, ear_floor(s, f, np.maximum(t, -.10))))      # 漏斗は形づくりの切り込みと同じ位置

# ============================================================ 足（爪先の x, y）
TOE_F = [(.0386, -.3655), (.0500, -.3748), (.0624, -.3755), (.0738, -.3664)]   # 前足 1..4（内→外）。爪先の皮の前端
TOE_H = [(.0641, .0765), (.0753, .0708), (.0867, .0708), (.0979, .0765)]       # 後足
TOE_K = (.92, 1., 1., .92)                                            # 指の太さ（外側の 2 本はやや細い）
KNU_F = [(.0562+(x-.0562)*.74, -.3410+.0026*abs(i-1.5)) for i, (x, y) in enumerate(TOE_F)]   # 指の付け根（MP 関節）
KNU_H = [(.0810+(x-.0810)*.76, .1045+.0020*abs(i-1.5)) for i, (x, y) in enumerate(TOE_H)]
DEW = np.array([.0398, -.3385, .0425]); DEW_D = nrm([-.16, -.56, -.81])                               # 狼爪の指先と、指の向き（手首に沿って前下へ）
PAD_F = np.array([.0562, -.3420]); PAD_H = np.array([.0810, .1035])  # 掌球・足底球の中心
def toe_path(knu, tip, z=(.0172, .0216, .0142, .0108), back=.0086):
    """指の芯の 4 点（MP, PIP, DIP, 先）。先は皮の前端より back だけ奥"""
    a = np.array(knu); b = np.array(tip); d = b-a; L = np.linalg.norm(d); d = d/L; b = b-d*back; return np.array([[*(a+(b-a)*t), h] for t, h in zip((0, .48, .88, 1.), z)]), d

def pads(hind):
    """肉球の楕円体 [(種類, 中心, 半径, (軸1, 軸2))]。種類は 'toe0'..'toe3', 'main', 前足は 'carpal','dew' も"""
    TP, KN, C, q, e = (TOE_H, KNU_H, PAD_H, .94, .94) if hind else (TOE_F, KNU_F, PAD_F, 1., 1.); o = []
    for i, (kn, tp) in enumerate(zip(KN, TP)): P, d = toe_path(kn, tp); c = P[2]*.62+P[3]*.38; w = q*TOE_K[i]; o.append((f'toe{i}', np.array([c[0], c[1], .0058]), np.array([.0084*w, .0068*w, .0060]), ((*d, 0), (d[1], -d[0], 0))))
    for x, y, a, b, w in ((-.0040, -.0040, .0066, .0068, 0), (.0040, -.0040, .0066, .0068, 0), (0, .0050, .0064, .0086, 0), (-.0104, .0040, .0060, .0088, .35), (.0104, .0040, .0060, .0088, -.35), (0, .0010, .0100, .0070, 0)):
        o.append(('main', np.array([C[0]+x*e, C[1]+y, .0068]), np.array([a*e, b, .0068]), ((1, w, 0), (-w, 1, 0))))
    if not hind: o.append(('dew', DEW+[-.0002, .0030, -.0030], np.array([.0052, .0036, .0032]), (DEW_D, (1, 0, 0)))); o.append(('carpal', np.array([.0605, -.3010, .0635]), np.array([.0060, .0082, .0080]), None))
    return o
def pad_dist(p):
    """一番近い肉球の楕円体までの、おおよその距離（負=肉球の中）。材質の塗り分け用"""
    p = np.asarray(p, float); p = np.concatenate([np.abs(p[..., :1]), p[..., 1:]], -1); D = np.full(p.shape[:-1], 1.); E = D.copy(); k = .0055   # 掌球の葉どうしは形づくりと同じ滑らかさでつなぐ
    for h in (False, True):
        for nm, c, r, ax in pads(h):
            if ax is None: M = np.eye(3)
            else: a = nrm(ax[0]); b = np.array(ax[1], float); b = nrm(b-a*(a@b)); M = np.array([a, b, np.cross(a, b)])
            u = (p-c)@M.T/r; k0 = np.sqrt((u*u).sum(-1)); k1 = np.sqrt(((u/r)**2).sum(-1)); d = k0*(k0-1)/np.maximum(k1, 1e-6)
            if nm == 'main': w = np.clip(k-np.abs(E-d), 0, None)/k; E = np.minimum(E, d)-w*w*k*.25
            else: D = np.minimum(D, d)
    return np.minimum(D, E)
def pad_mask(p, w=.0008):
    """肉球なら 1。下向きの面だけにするには、使う側で法線の z < 0.2 などを掛ける"""
    return ss(.0008+w/2, .0008-w/2, pad_dist(p))
def _claws():
    o = []
    for nm, TP, KN, L in (('f', TOE_F, KNU_F, .0110), ('h', TOE_H, KNU_H, .0094)):
        for i, (kn, tp) in enumerate(zip(KN, TP)): _, d = toe_path(kn, tp); a = np.array(tp); o.append((f'claw_{nm}{i+1}', np.array([*(a-d*.0070), .0172]), np.array([*(a-d*.0018), .0120]), L))
    n = nrm(np.array([-.1, -.8, .6])); o.append(('claw_f0', DEW-DEW_D*.0040+n*.0014, DEW+DEW_D*.0046+n*.0004, .0085)); return o
CLAWS = _claws()                                                     # (名前, 引っ込んだ爪の根元, 爪先, 出したときの全長)

# ============================================================ 尾
TAIL_L = .46                                                         # 根元の関節から先端まで
_TP = np.array([(.150, .388), (.19, .396), (.25, .435), (.295, .485), (.33, .535), (.36, .58), (.39, .608), (.425, .614), (.434, .612)])
def _tail(n=121):
    """既存の尾の骨の道すじを、形を保って長さ TAIL_L に伸ばし、先の折れをならした曲線 (y,z)"""
    P = _TP[:-1]; P = P[0]+(P-P[0]); t = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]); u = np.linspace(0, t[-1], n); Q = np.stack([np.interp(u, t, P[:, i]) for i in (0, 1)], 1)
    for _ in range(500): Q[1:-1] = Q[1:-1]*.5+(Q[2:]+Q[:-2])*.25
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(Q, axis=0), axis=1))]); return P[0]+(Q-P[0])*TAIL_L/d[-1]
TAIL = _tail()                                                       # (121,2) の y,z
TAIL_PATH = np.c_[np.zeros(len(TAIL)), TAIL]                         # (121,3)
def tail_at(s):
    """付け根から s(0-1) の位置 (x,y,z)"""
    d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(TAIL, axis=0), axis=1))]); s = np.asarray(s, float)*d[-1]; return np.stack([0*s, np.interp(s, d, TAIL[:, 0]), np.interp(s, d, TAIL[:, 1])], -1)
def tail_r(s): return np.interp(s, [0, .06, .15, .3, .5, .7, .88, 1.], [.0175, .0154, .0136, .0123, .0112, .0100, .0084, .0058])   # 素肌の半径

# ============================================================ Blender の中だけで使うもの
def clear():
    import bpy
    for o in list(bpy.data.objects): bpy.data.objects.remove(o)
    for m in list(bpy.data.meshes): bpy.data.meshes.remove(m)
def mesh_obj(name, v, f, col=None):
    import bpy
    m = bpy.data.meshes.new(name); m.from_pydata([tuple(map(float, p)) for p in v], [], [tuple(int(i) for i in q) for q in f]); m.shade_smooth(); o = bpy.data.objects.new(name, m); (col or bpy.context.scene.collection).objects.link(o); return o
