"""目・鼻孔・口のまわりを同心の四角形の輪に張り替え、まぶたの厚み・口の中・眼球・歯・舌・爪・ひげを作る。
blender -b --factory-startup --python scripts/30_face.py -- build/20_retopo.npz build/30_parts.blend
入力の網目と build/10_skin.npz（形の正）と lm.py だけで決まる。左(+x)側で作って鏡に写し、最後に body だけへ小さな左右差を足す。"""
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lm import *; import bpy, bmesh; from collections import deque
from mathutils import Vector; from mathutils.bvhtree import BVHTree
src, dst = sys.argv[sys.argv.index('--')+1:][:2]; clear(); rng = np.random.default_rng(11); H = HEAD_K
d = np.load(src); v0 = d['v'].astype(float); f0 = [list(dict.fromkeys(q)) for q in d['f'].tolist()]
sk = np.load(os.path.join(os.path.dirname(os.path.abspath(src)), '10_skin.npz')); SV = sk['v'].astype(float); SF = sk['f']; SF = SF[SV[SF].mean(1)[:, 1] < HEAD_W[1]+.03]; SKIN = BVHTree.FromPolygons(SV.tolist(), SF.tolist())
def near(p): h = SKIN.find_nearest(Vector(p)); return np.array(h[0]), np.array(h[1])
def ray(o, dr): h = SKIN.ray_cast(Vector(o), Vector(dr)); return None if h[0] is None else np.array(h[0])
def inside(p, m):
    """皮膚の表面から m 以上内側へ押し込む"""
    p = np.array(p, float)
    for _ in range(8):
        c, n = near(p); s = (p-c)@n
        if s < -m: break
        p = p+nrm(-n*np.array([1, 1, .35]))*(s+m+1e-4)
    return p
# ============================================================ 左半分の網目（点の列 V と面の列 Fc）
keep = [i for i, q in enumerate(f0) if v0[q, 0].mean() > 0]; use = sorted({i for k in keep for i in f0[k]}); re_ = {i: k for k, i in enumerate(use)}
V = [v0[i].copy() for i in use]; Fc = [[re_[i] for i in f0[k]] for k in keep]; NB = len(V); Z = {}; MAT = {}; TAG = {}       # Z: zone, MAT: 口の中=1, TAG: 固定する点・付ける値
def add(p, z=0): V.append(np.array(p, float)); Z[len(V)-1] = z; return len(V)-1
def hole(dist, thr, ok=lambda f: True):
    """dist(面の中心) < thr の面を外し、できた穴の縁を順に返す（皮膚から見て反時計回り）。中心線は縁に数えない。だめなら None"""
    C = np.array([np.mean([V[i] for i in q], 0) for q in Fc]); D = dist(C); kill = {i for i in np.where(D < thr)[0] if ok(i)}; e2 = {}
    for i, q in enumerate(Fc):
        for a, b in zip(q, q[1:]+q[:1]): e2[(a, b)] = i
    nb = lambda i: [e2.get((b, a)) for a, b in zip(Fc[i], Fc[i][1:]+Fc[i][:1])]
    if not kill: return None
    st = min(kill, key=lambda i: D[i]); seen = {st}; q = deque([st])                    # つながった一塊だけ
    while q:
        for j in nb(q.popleft()):
            if j in kill and j not in seen: seen.add(j); q.append(j)
    kill = seen
    for _ in range(6):                                                # 切れ込みと、点だけで接する所をなくす
        new = {j for i in kill for j in nb(i) if j is not None and j not in kill and sum(k in kill for k in nb(j)) >= 3}; vf = {}
        for i in kill:
            for a in Fc[i]: vf.setdefault(a, []).append(i)
        for a, fs in vf.items():
            g = {fs[0]}; ch = True
            while ch: ch = False; ad = {j for j in fs if j not in g and any(k in g for k in nb(j))}; ch = bool(ad); g |= ad
            if len(g) < len(fs): new |= {i for i, q_ in enumerate(Fc) if a in q_ and i not in kill}
        if not new: break
        kill |= new
    nx = {}
    for i in kill:
        for (a, b), j in zip(zip(Fc[i], Fc[i][1:]+Fc[i][:1]), nb(i)):
            if j not in kill and not (V[a][0] == 0 and V[b][0] == 0):
                if a in nx: return None
                nx[a] = b
    s = [a for a in nx if a not in nx.values()]; a = s[0] if s else next(iter(nx)); L = [a]
    while nx.get(L[-1]) not in (None, L[0]): L.append(nx[L[-1]])
    return None if len(L) != len(nx)+(1 if s else 0) else (kill, L)
def dele(kill): Fc[:] = [q for i, q in enumerate(Fc) if i not in kill]
def strip(a, b, closed, mat=0):
    """外側の列 a と内側の列 b（同じ数）の間に四角形を張る"""
    for i in range(len(a)-(not closed)):
        j = (i+1) % len(a); q = list(dict.fromkeys([a[i], a[j], b[j], b[i]]))
        if len(q) > 2: Fc.append(q); MAT[len(Fc)-1] = mat
def zipcap(r, mat=0):
    """偶数の輪を、向かい合う点どうしの四角形で閉じる（三角形を作らない）"""
    n = len(r)
    for i in range(n//2-1): Fc.append([r[i], r[i+1], r[n-2-i], r[n-1-i]]); MAT[len(Fc)-1] = mat
MATKEEP = []                                                          # dele で番号がずれるので、口の中の面は最後に張る
# ============================================================ 目
def e3(u, r): """開口面の位置 u=(u,v) を保って、眼球中心から半径 r の球の上へ"""; return EYE_C+EYE_U*u[0]+EYE_V*u[1]+EYE_AX*math.sqrt(max(r*r-u[0]**2-u[1]**2, 0))
def eray(u): return ray(EYE_C+EYE_U*u[0]+EYE_V*u[1]+EYE_AX*.06, -EYE_AX)
def eye_dist(C): q = C-EYE_C; o = np.full(len(C), 1.); k = (q@EYE_AX > 0) & (np.linalg.norm(q, axis=1) < .060); o[k] = lid_d(eye_uv(C[k])); return o
for t_ in np.arange(8.2, 10.5, .2):
    r = hole(eye_dist, t_*1e-3*H/1.08)
    if r and len(r[1]) % 2 == 0: break
kill, LP = r; dele(kill); n = len(LP); BU = np.array([eye_uv(V[i]) for i in LP]); an = np.arctan2(BU[:, 1], BU[:, 0]); wr = lambda a: np.abs((a+np.pi) % (2*np.pi)-np.pi)
k0 = min(range(n), key=lambda i: wr(an[i]-math.atan2(P0[1], P0[0]))+wr(an[(i+n//2) % n]-math.atan2(P1[1], P1[0]))); LP = LP[k0:]+LP[:k0]; BU = np.roll(BU, -k0, 0)
def rim_pts(d):
    """縁から d だけ外（負なら内）の輪。目頭 → 下まぶた → 目尻 → 上まぶた（反時計回り）"""
    C = np.vstack([_even(_CL, n//2)[:-1], _even(_CU, n//2)[:0:-1]]); D = np.vstack([_even(_CL, n*4)[:-1], _even(_CU, n*4)[:0:-1]]); m = len(D); T = np.roll(D, -6, 0)-np.roll(D, 6, 0); N_ = np.stack([T[:, 1], -T[:, 0]], 1); N_ /= np.linalg.norm(N_, axis=1)[:, None]; N_ = N_[::8]; N_[0] = nrm(P0-P1)*.8; N_[n//2] = nrm(P1-P0)*.8; return C+N_*d
from lm import _even, _CL, _CU
R0 = rim_pts(0.); NR0 = (rim_pts(.001)-R0)/.001; out3 = np.array([V[i] for i in LP]); rows = [LP]; hs = np.array([np.linalg.norm(eray(u)-EYE_C)-EYE_R for u in rim_pts(.0003)])     # 縁のすぐ外の皮膚の高さ
hs = np.clip(hs, .0017, .0078); hs = (np.roll(hs, 1)+4*hs+np.roll(hs, -1))/6
for t in (.80, .60, .42, .27, .145, .045):                            # 皮膚の上の 6 列（外 → 内）
    e_ = rim_pts(.0008*(1-t)**2); q_ = float(ss(.05, .62, t)); DS = np.linalg.norm(BU-R0, axis=1)[:, None]; U = e_+((BU-R0)*q_+NR0*DS*(1-q_))*t; rows.append([add(eray(u)) for u in U])
rimr = EYE_R+.00150+.86*np.clip(hs-.0022, 0, None)*(1-ss(-.0150*EYE_K, -.0110*EYE_K, R0[:, 0]))+.30*np.clip(hs-.0022, 0, None)*ss(-.0150*EYE_K, -.0110*EYE_K, R0[:, 0]); A = [(rim_pts(0.), rimr, 0), (rim_pts(-.00016), EYE_R+.00085+.5*(rimr-EYE_R-.0015), 3), (rim_pts(-.00026), np.full(n, EYE_R+.00018), 3), (rim_pts(.0024), np.full(n, EYE_R+.00006), 3)]
for u_, r_, z_ in A: rows.append([add(e3(u, a), z_) for u, a in zip(u_, r_)])
for a, b in zip(rows, rows[1:]): strip(a, b, True)
EYE_RING, RIM, MARG, CONT = rows, rows[7], rows[8], rows[9]; FIX = set(sum(rows[3:], [])); print('目の輪', n, '列', len(rows))
# ---- 目頭の涙丘と瞬膜の縁：開いた小さな面（zone 3）。内側の縁は三日月形で眼球に沈む
cr = []; ns, nw = 5, 7
for i in range(ns):
    ro = []; s = [-.022, .022, .070, .108, .135][i]
    for j in range(nw):
        w = j/(nw-1); s_ = s-.030*(4*w*(1-w))*(i/(ns-1))+.012*i/(ns-1); up, lo = lid_h(np.clip(s_, 0.02, 1)); h = -lo-.0013+(up+lo+.0026)*w; dd = P1-P0; L_ = np.linalg.norm(dd); t_ = dd/L_; u = P0+t_*s_*L_+np.array([-t_[1], t_[0]])*h; b = 4*w*(1-w); hc = rimr[0]-EYE_R; ro.append(add(e3(u, EYE_R+[hc*.94, hc*.55, .0018, .0008, -.0002][i]*(lambda q: q+(1-q)*b)([.97, .80, .45, .35, .35][i])), 3))
    cr.append(ro)
for a, b in zip(cr, cr[1:]): strip(b, a, False)
CAR = set(sum(cr, [])); FIX |= CAR
# ============================================================ 鼻孔
NX = np.array(NOSTRIL)[:, [0, 2]]; NP = np.array([np.interp(np.linspace(0, 1, 41), [0, .5, 1], NX[:, k]) for k in (0, 1)]).T; NR = np.interp(np.linspace(0, 1, 41), [0, .4, 1], [.00160, .00135, .00085])*H/1.08
def nos_dist(C): o = np.full(len(C), 1.); k = np.where((C[:, 1] < NOSE[1]+.016))[0]; o[k] = [(np.linalg.norm(NP-c, axis=1)-NR).min() for c in C[k][:, [0, 2]]]; return o
def nos_out(m, ph, g):
    """コンマ形の輪郭を g だけ広げて m 等分（反時計回り。内側の端 ph から）"""
    th = np.linspace(0, 2*np.pi, 361)[:-1]; o = []
    for a in th:                                                      # 芯線のまわりの支持線で外形をとる
        dr = np.array([math.cos(a), math.sin(a)]); c = NP.mean(0); lo, hi = 0., .02
        for _ in range(26):
            md = (lo+hi)/2
            if (np.linalg.norm(NP-c-dr*md, axis=1)-NR-g).min() < 0: lo = md
            else: hi = md
        o.append(c+dr*lo)
    o = np.array(o+[o[0]]); s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(o, axis=0), axis=1))]); i0 = int(round((ph % (2*np.pi))/(2*np.pi)*360)) % 360; u = (s[i0]+np.linspace(0, s[-1], m, endpoint=False)) % s[-1]; return np.stack([np.interp(u, s, o[:, k]) for k in (0, 1)], 1)
nobody = lambda i: min(V[a][0] for a in Fc[i]) > 1e-9                # 中心線に触れる面は残す
for t_ in list(np.arange(1.7, 3.4, .1))+list(np.arange(1.6, .7, -.1)):
    r = hole(nos_dist, t_*1e-3, nobody)
    if r and len(r[1]) % 2 == 0 and len(r[1]) >= 14: break
kill, LN = r; dele(kill); m_ = len(LN); B = np.array([V[i] for i in LN])[:, [0, 2]]; c = NP.mean(0); ph = math.atan2(*(B[0]-c)[::-1]); fr = lambda u: ray([u[0], NOSE[1]-.05, u[1]], [0, 1, 0]); g1 = nos_out(m_, ph, np.linspace(.0013, .0006, 41)); y1 = np.array([fr(u)[1] for u in g1]); lp = [LN]
y1 = np.minimum(y1, np.median(y1)+.0065)
for _ in range(2): y1 = np.minimum(.4*y1+.3*(np.roll(y1, 1)+np.roll(y1, -1)), y1+.0006)
lp.append([add([u[0], y, u[1]]) for u, y in zip(g1, y1)]); y2 = .5*y1+.25*(np.roll(y1, 1)+np.roll(y1, -1)); lp.append([add([u[0], y+.0006, u[1]]) for u, y in zip(nos_out(m_, ph, .0001), y2)]); yc = y2.mean()
for g, dy, up in ((-.00025, .0021, .0002), (-.00040, .0046, .0010), (-.00055, .0074, .0022)): lp.append([add([u[0]-.0004*dy/.007, .6*(y+dy)+.4*(yc+dy), u[1]+up]) for u, y in zip(nos_out(m_, ph, g), y2)])
for a, b in zip(lp, lp[1:]): strip(a, b, True)
i0 = min(range(m_), key=lambda i: V[lp[-1][i]][0]); zipcap(lp[-1][i0:]+lp[-1][:i0]); FIX |= set(sum(lp[2:], [])); print('鼻孔の輪', m_)
# ============================================================ 口
AA = np.linspace(0, math.radians(100), 501); LZ = np.interp(AA, MA, MZ); dirA = lambda a: np.array([math.sin(a), -math.cos(a), 0])
def lipray(a, z): return ray(np.array([MC[0], MC[1], z])+dirA(a)*.10, -dirA(a))
LL = np.array([lipray(a, z) for a, z in zip(AA, LZ)]); LS = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(LL, axis=0), axis=1))]); LEN = float(np.interp(MEND, AA, LS)); a_of = lambda X: float(np.interp(X, LS, AA))
def XY(p): p = np.atleast_2d(p); return np.stack([np.interp(mouth_a(p), AA, LS), mouth_g(p)], 1)
LOW = .92
def mou_dist(C): o = np.full(len(C), 1.); k = (C[:, 1] < MC[1]+.02) & (np.abs(mouth_g(C)) < .03) & (np.linalg.norm(C[:, :2]-MC, axis=1) > .02); q = XY(C[k]); o[k] = np.hypot(np.clip(q[:, 0]-LEN, 0, None), q[:, 1]*np.where(q[:, 1] > 0, 1., LOW)); return o
def corner_at(L): q = XY(np.array([V[i] for i in L])); return int(np.argmin(np.abs(q[:, 1])+.6*np.clip(q[:, 0].max()-q[:, 0], 0, None)))       # 口角の正面にいちばん近い縁の点
cand = []                                                             # 穴の広さを変え、上下の点の数がなるべくそろい、縁の点が唇の線を越えないものを選ぶ
for LOW in (.70, .80, .92, 1.05, 1.2):
    for t_ in np.arange(6.2, 9.0, .4):
        r = hole(mou_dist, t_*1e-3*H/1.08)
        if r and V[r[1][0]][0] == 0 and V[r[1][-1]][0] == 0: q = XY(np.array([V[i] for i in r[1]])); c = corner_at(r[1]); cand.append((abs(len(q)-1-2*c)*.5+abs(q[c, 1])*1e3+2*int((q[:c, 1] > 0).sum()+(q[c+1:, 1] < 0).sum())+abs(t_-7.4)*.3, LOW, t_, r))
if not cand: raise SystemExit('口の輪が作れない')
sc_, LOW, t_, r = min(cand, key=lambda c: c[0]); print('口の穴 上 %.1f mm 下 %.1f mm 評価 %.2f（%d 通りから）' % (t_, t_/LOW, sc_, len(cand)))
kill, LM = r; dele(kill); M = len(LM); cc = corner_at(LM); nl_, nu_ = cc+1, M-cc; BX = XY(np.array([V[i] for i in LM])); BX[[0, -1], 0] = 0
xl, xs = [np.linspace(0, 1, k)**.96*LEN for k in (nl_, nu_)]; low = [(x, -1) for x in xl]; upp = [(x, 1) for x in xs[::-1][1:]]; TG = np.array([(x, 0) for x, _ in low+upp]); sg = np.array([s for _, s in low+upp]); rows = [LM]; NM = np.array([(nx_, s_*math.sqrt(1-nx_*nx_)) for s_, nx_ in zip(sg, [{0: 1., 1: .62, 2: .25}.get(abs(k-cc), 0.) for k in range(M)])])       # 唇のすぐ外では、線に垂直な向きへ離す（口角だけ横へ）
if BX[0, 1] > 0: raise SystemExit('口の縁の向きが逆')
for t in (.80, .60, .42, .26, .13):
    q_ = float(ss(.05, .75, t)); P = TG+((BX-TG)*q_+NM*np.linalg.norm(BX-TG, axis=1)[:, None]*(1-q_))*t; ro = []
    for (X, g), s in zip(P, sg): a = a_of(max(X, 0)); p = lipray(a, np.interp(a, MA, MZ)+g); p[0] = 0. if X <= 1e-9 else p[0]; ro.append(add(p))
    rows.append(ro)
lipL, lipU = [np.array([lipray(a_of(x), np.interp(a_of(x), MA, MZ)) for x in q]) for q in (xl, xs)]; lipL[0, 0] = lipU[0, 0] = 0
lo = [add(p) for p in lipL]; up = [add(p) for p in lipU[:-1]]+[lo[-1]]; rows.append(lo+up[::-1][1:])
for a, b in zip(rows, rows[1:]): strip(a, b, False)
MOUTH_RING = rows; FIX |= set(lo+up); print('口の輪', M, '列', len(rows), '唇の点 下/上', nl_, nu_, '口角', lipL[-1].round(4))
# ============================================================ 張り替えた所と外側 3 列を、皮膚の上でなじませる
def relax(seed, it, kk):
    N = len(V); nbr = [set() for _ in range(N)]
    for q in Fc:
        for a, b in zip(q, q[1:]+q[:1]): nbr[a].add(b); nbr[b].add(a)
    act = set(seed); fr_ = set(seed)
    for _ in range(3): fr_ = {j for i in fr_ for j in nbr[i]}-act; act |= fr_
    act = [i for i in act if i not in FIX and Z.get(i, 0) == 0]
    for _ in range(it):
        new = {}
        for i in act: p = V[i]*(1-kk)+np.mean([V[j] for j in nbr[i]], 0)*kk; p[0] = 0 if V[i][0] == 0 else p[0]; c, _n = near(p); new[i] = np.array([0 if V[i][0] == 0 else c[0], c[1], c[2]]) if np.linalg.norm(c-p) < .002 else p
        for i, p in new.items(): V[i] = p
for _ in range(3):                                                    # 目：外の 3 列をならし、4 列目は前後の列の間に置き直す（とがった目頭で列が追い越さないように）
    relax(EYE_RING[0]+EYE_RING[1]+EYE_RING[2], 2, .40)
    for a, b, c in zip(EYE_RING[2], EYE_RING[3], EYE_RING[4]): V[b] = near(.45*V[a]+.55*V[c])[0]
relax(EYE_RING[0], 2, .4); relax(lp[0], 5, .4)
FIX |= set(sum(MOUTH_RING[3:], []))
for _ in range(3):                                                    # 口：目と同じやり方（口角で列が追い越さないように）
    relax(sum(MOUTH_RING[:3], []), 3, .42)
    for a, b, c in zip(MOUTH_RING[2], MOUTH_RING[3], MOUTH_RING[4]): p = near(.5*V[a]+.5*V[c])[0]; V[b] = np.array([0 if V[b][0] == 0 else p[0], p[1], p[2]])
# ============================================================ 口の中：上あごと下あごの 2 枚を、口角と奥でつなぐ
YB = h2w([0, -.4300, .48])[1]; cz = lipL[-1][2]; TT = [(.030, .0004), (.075, .0016), (.14, .0036), (.24, .0056), (.38, .0070), (.55, .0076), (.75, .0070), (1., .0044)]
ZR = {1: h2w([0, 0, .4872])[2], -1: h2w([0, 0, .4752])[2]}               # 上あご・口の底の高さ（歯ぐきの土手がここから少し顔を出す）
def sheet(prev, sgn, share=None):
    T_ = []; lipP = lipU if sgn > 0 else lipL; nh = len(lipP)
    for t, dz in TT:
        ro = []; Q = []
        for i, p in enumerate(lipP):
            if i == nh-1 and share: Q.append(V[share[len(T_)][-1]]); continue
            fac = min(1, (nh-1-i)/5)**.6; k_ = float(ss(0, .13, t))*fac; q = np.array([p[0]*(1-.20*float(ss(0, .3, t))-.16*t-.015), p[1]+(YB-p[1])*t, (p[2]+(cz-p[2])*float(ss(.1, .9, t))+sgn*dz*.3*fac)*(1-k_)+(ZR[sgn]+sgn*(dz*.75-.0022)*(1.15-.35*i/nh))*k_]); q = inside(q, min(.0028, .0005+t*.022)); q[0] = 0 if i == 0 else q[0]; Q.append(q)
        Q = np.array(Q); s_ = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(Q, axis=0), axis=1))]); k_ = float(ss(0, .10, t)); u_ = s_*(1-k_)+np.linspace(0, s_[-1], nh)*k_; Q = np.stack([np.interp(u_, s_, Q[:, c]) for c in range(3)], 1)       # 横の間隔をそろえる
        for i in range(nh):
            if i == nh-1 and share: ro.append(share[len(T_)][-1]); continue
            k = add(Q[i], 1 if sgn > 0 else 2); TAG[k] = sgn*.01 if i < nh-1 else 0.; ro.append(k)
        strip(ro, prev, False, 1) if sgn > 0 else strip(prev, ro, False, 1); prev = ro; T_.append(ro)
    return T_
Tl = sheet(lo, -1); Tu = sheet(up, 1, Tl); 
def bridge(a, b, mat):
    """数の違う 2 列（両端は対応）を、できるだけ四角形でつなぐ。差のぶんだけ三角形が入る（のどの奥で見えない）"""
    i = j = 0; na_, nb_ = len(a)-1, len(b)-1
    while i < na_ or j < nb_:
        fa, fb = (i+1)/na_ if i < na_ else 9, (j+1)/nb_ if j < nb_ else 9; da = fa < fb-.5/max(na_, nb_)+1e-9 if fb < 9 else True; db = fb < fa-.5/max(na_, nb_)+1e-9 if fa < 9 else True
        if da and not db: q = [a[i], a[i+1], b[j]]; i += 1
        elif db and not da: q = [a[i], b[j+1], b[j]]; j += 1
        else: q = [a[i], a[min(i+1, na_)], b[min(j+1, nb_)], b[j]]; i = min(i+1, na_); j = min(j+1, nb_)
        q = list(dict.fromkeys(q))
        if len(q) > 2: Fc.append(q); MAT[len(Fc)-1] = mat
bridge(Tu[-1], Tl[-1], 1)
# 口の中の面の向きは、唇の面とつじつまが合うように決める
def orient():
    e = {}
    for i, q in enumerate(Fc):
        for a, b in zip(q, q[1:]+q[:1]): e.setdefault(frozenset((a, b)), []).append((i, a, b))
    done = set(); q = deque()
    for s in range(len(Fc)):                                          # 皮膚の面から順に向きを伝える
        if s in done: continue
        done.add(s); q.append(s)
        while q:
            i = q.popleft(); L = Fc[i]
            for a, b in zip(L, L[1:]+L[:1]):
                for j, _, _ in e[frozenset((a, b))]:
                    if j in done: continue
                    M_ = Fc[j]; 
                    if (a, b) in set(zip(M_, M_[1:]+M_[:1])): Fc[j] = M_[::-1]
                    done.add(j); q.append(j)
orient()
# ============================================================ 使わない点を除き、鏡に写す
us = sorted({i for q in Fc for i in q}); rn = {i: k for k, i in enumerate(us)}; P = np.array([V[i] for i in us]); zone = np.array([Z.get(i, 0) for i in us]); mg = mouth_g(P); mg = np.where(np.linalg.norm(P-np.array([0, MC[1], MOUTH_TIP[2]]), axis=1) < .075, mg, np.where(P[:, 2] > MOUTH_TIP[2], .05, -.05))
for i, k in rn.items():
    if i in TAG: mg[k] = TAG[i]
for i in lo: mg[rn[i]] = -1e-5
for i in up: mg[rn[i]] = 1e-5
mg[rn[lo[-1]]] = -1e-5; near_eye = np.linalg.norm(P-EYE_C, axis=1) < EYE_R*2.3; u = eye_uv(P); s_, h_ = lid_sh(u); e = np.maximum(lid_g(u), 0); frt = (P-EYE_C)@EYE_AX
lidw = np.where(near_eye, (1-ss(0, np.where(h_ > 0, .0125, .0095)*HEAD_S, e))*ss(-.004, .001, frt), 0); lids = np.where(near_eye, np.where(h_ > 0, 1., -1.), 0.)
for ring in (RIM, MARG, CONT, EYE_RING[10]):                          # 縁の上下は輪の番号で決める（目頭・目尻も迷わない）
    for k, i in enumerate(ring): j = rn[i]; lids[j] = -1. if 0 < k < n//2 else 1.; lidw[j] = 1.
for i in CAR: lids[rn[i]] = -1.; lidw[rn[i]] = .1
FH = [[rn[i] for i in q] for q in Fc]; N = len(P); cen = P[:, 0] == 0; mi = np.arange(N); off = np.where(~cen)[0]; mi[off] = N+np.arange(len(off)); PP = np.vstack([P, P[off]*[-1, 1, 1]]); FF = FH+[[int(mi[i]) for i in q[::-1]] for q in FH]; MM = np.concatenate([mi, off]); MT = [MAT_ for MAT_ in [0]*len(FF)]
ex = lambda a: np.concatenate([a, a[off]]); zone, mg, lidw, lids = map(ex, (zone, mg, lidw, lids)); MT = [1 if min(zone[q].tolist()) in (1, 2) or (set(zone[q].tolist()) & {1, 2}) else 0 for q in FF]
if '--sym' not in sys.argv:                                           # ============ 自然な左右差（1mm 前後。目と鼻先と中心線の近くでは 0）
    G = lambda c, r: np.exp(-(np.linalg.norm(PP-c, axis=1)/r)**2)[:, None]; w = np.ones(len(PP))
    for s in (1, -1): w *= ss(EYE_R*1.25, EYE_R*2.0, np.linalg.norm(PP-EYE_C*[s, 1, 1], axis=1))
    mr = lambda p: np.array(p)*[-1, 1, 1]; w = w[:, None]; eL, eR = (ss(.02, .9, ear_loc(np.abs(PP*[1, 0, 0])+PP*[0, 1, 1])[2])*ear_w(PP)*((PP[:, 0]*s) > 0) for s in (1, -1)); D_ = eL[:, None]*np.array([.0011, .0006, -.0004])+eR[:, None]*np.array([.0005, -.0007, .0003])
    ck = h2w([.052, -.425, .505]); D_ += w*(G(ck, .022)*np.array([.0008, .0002, .0003])+G(mr(ck), .024)*np.array([.0003, 0, -.0003])+G(MOUTH_CORNER, .012)*np.array([0, .0002, .0006])+G(mr(MOUTH_CORNER), .012)*np.array([-.0002, 0, -.0002])+G(h2w([.006, -.49, .468]), .012)*np.array([.0004, 0, .0002])+G(h2w([.022, -.45, .570]), .012)*np.array([0, 0, .0004])); PP = PP+D_; print('左右差 最大 %.2f mm' % (np.linalg.norm(D_, axis=1).max()*1e3))
ASYM = '--sym' not in sys.argv
body = mesh_obj('body', PP, FF); me = body.data
for nm in ('CatSkin', 'CatMouth'): me.materials.append(bpy.data.materials.new(nm))
me.polygons.foreach_set('material_index', MT)
for nm, ty, a in (('zone', 'INT', zone), ('mirror', 'INT', MM), ('mg', 'FLOAT', mg), ('lidw', 'FLOAT', lidw), ('lids', 'FLOAT', lids)): me.attributes.new(nm, ty, 'POINT').data.foreach_set('value', a.astype('i4' if ty == 'INT' else 'f4'))
for nm, ix in (('ring_eye', EYE_RING[:8]), ('ring_mouth', MOUTH_RING), ('ring_nostril', lp)):   # 検査と絵のための印：何番目の輪か
    a = np.zeros(len(PP), 'i4')
    for k, r in enumerate(ix):
        for i in r: a[rn[i]] = k+1; a[mi[rn[i]]] = k+1
    me.attributes.new(nm, 'INT', 'POINT').data.foreach_set('value', a)
bm = bmesh.new(); bm.from_mesh(me); el = [e_.calc_length() for e_ in bm.edges]; fold = [e_ for e_ in bm.edges if len(e_.link_faces) == 2 and e_.link_faces[0].normal.dot(e_.link_faces[1].normal) < -.35]
print('body 頂点', len(bm.verts), '面', len(bm.faces), '四角 %.2f%%' % (100*sum(len(q.verts) == 4 for q in bm.faces)/len(bm.faces)), '開いた縁の辺', sum(e_.is_boundary for e_ in bm.edges), '3 枚以上の辺', sum(len(e_.link_faces) > 2 for e_ in bm.edges), '小さすぎる面', sum(q.calc_area() < 2e-9 for q in bm.faces), '最短の辺 %.3f mm' % (min(el)*1e3), '折れ返り', [(round(1e3*(e_.verts[0].co.x), 1), round(1e3*e_.verts[0].co.y, 1), round(1e3*e_.verts[0].co.z, 1), int(zone[e_.verts[0].index])) for e_ in fold if e_.verts[0].co.x > 0][:14], '体積 %.5f' % bm.calc_volume(signed=True)); bm.free()
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '31_parts.py')).read())
bpy.context.preferences.filepaths.save_version = 0; bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(dst), compress=True); print('saved', [(o.name, len(o.data.polygons)) for o in bpy.data.objects])
