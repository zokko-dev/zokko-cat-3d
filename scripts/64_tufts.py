"""絵画調の毛束。葉の形（中央に折れ目、先は 1 点）の小さな面を体に植え、輪郭にまとまった毛の凹凸を出す。
uv run --quiet --python 3.12 --with numpy --with scipy --with pillow python scripts/64_tufts.py [出力=build/64_tufts.npz] [塗りの置き場=textures/paint]
入力 build/surf.npz, build/skin.npz, build/cor.npz, build/70_groom.npz（毛の向き）, build/skeleton.json と build/clips/（座る・箱座り・顔を洗う姿勢で、体に深く刺さる束を外す検査）, textures/paint/T_KijiP_{Mask,Brush}.png（63_paint.py が先）
出力（作業空間・m。体の skin.npz と同じ座標）
  頂点 v(V,3) n(V,3) uv(V,2) t(V)=根元 0→先 1 e(V)=折れ目 0→縁 1 tuft(V)=束の番号 rnd(V)=束ごとの乱数 ／ 三角形 f(F,3)
  骨 bones(名前) bi(V,4) bw(V,4 和=1) ／ 体への結び tri(V) bary(V,3)=その頂点の真下の体の点（surf.npz の f の三角形の番号。skin.npz の tri とは並びが違う）
  補正シェイプ keys(名前) D(キー,V,3)=体の補正をその点から写した差分 ／ 束ごと root_tri root_bary root_v(一番近い体の頂点) part(部位番号) parts(部位名) L(長さ)
uv は 1 束の中で同じ値（先の真下に近い、筆の明るい所の 1 点）＝先の色。uvb(V,2) は真下の体の点の UV＝根元の色。色 = mix(tex(uvb), tex(uv), smoothstep(.45,.95,t)) で、根元が体の塗りに溶ける。"""
import sys, os, json, importlib; H = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, H); a_ = sys.argv[1:]; sys.argv = sys.argv[:1]
import numpy as np, coat, lm; from coat import ss, noise; from PIL import Image; from scipy.spatial import cKDTree
gr = importlib.import_module('70_groom'); unit, dot, MM = gr.unit, gr.dot, coat.R; B = os.environ.get('KB', H+'/../build/'); out = a_[0] if a_ else B+'64_tufts.npz'; TX = (a_[1] if len(a_) > 1 else H+'/../textures/paint').rstrip('/')+'/'
d, sk, co = np.load(B+'surf.npz'), np.load(B+'skin.npz'), np.load(B+'cor.npz'); v, n, f, uv = d['v'].astype(float), d['n'].astype(float), d['f'], d['uv']; assert np.abs(sk['v']-v).max() < 1e-5; rng = np.random.default_rng(64)
# ---- 体の面を細かい点で表す（面への投影と、三角形・重心座標の読み出し）
A = np.linalg.norm(np.cross(v[f[:, 1]]-v[f[:, 0]], v[f[:, 2]]-v[f[:, 0]]), axis=1)/2; ban = d['ban'][f].max(1) > .5; M = 900000; tr = rng.choice(len(f), M, p=A/A.sum()); q = np.sort(rng.random((M, 2)), 1); W = np.stack([q[:, 0], q[:, 1]-q[:, 0], 1-q[:, 1]], 1); P = (v[f[tr]]*W[..., None]).sum(1); N = unit((n[f[tr]]*W[..., None]).sum(1)); KD = cKDTree(P)
def under(x, m):
    """点 x の真下の体の点。m と同じ側を向く面だけを見る → 番号"""
    di, j = KD.query(x, k=12, workers=-1); bad = (N[j]*m[:, None]).sum(-1) < .15; return j[np.arange(len(x)), (di+bad*1.).argmin(1)]
F = gr.Field(v, n); g = np.load(B+'70_groom.npz'); k = g['group'] != 3; Pg = g['P'].reshape(-1, int(g['counts'][0]), 3); gd = unit((Pg[:, 4]-Pg[:, 0]).astype(float)); gt = cKDTree(g['root_p'][k]); gd = gd[k]
def comb(p, m):
    """写実版の毛の向き（近くの 12 本の平均）を面に寝かせたもの"""
    _, j = gt.query(p, k=12, workers=-1); D = gd[j].mean(1); return unit(D-m*dot(D, m))
# ============================================================ 部位: 重み（0 なら植えない）, 長さの倍率, 起き上がり, 幅/長さ, 密度
r = coat.regions(P, N); h = r['h']; x, y, z = r['x'], P[:, 1], P[:, 2]; nx, ny, nz = r['nx'], r['ny'], r['nz']; hd, neck, tail = r['head'], r['neck'], r['tail']; body = (1-hd)*(1-tail); Lh = F(P, N)[1]*MM
away = ss(.010, .020, r['eye'])*(1-r['nose'])*ss(.012, .022, np.abs(r['mouth'])); face = hd*(1-r['ear'])*away
inner = 1-ss(.022, .036, x)*ss(.29, .26, z)*ss(-.16, -.20, y)                  # ひじの内側。座ると前足の付け根が胸と腹に付くので、ここに植えると束どうしが突き抜ける
PARTS = {  # 名前: (重み, 長さの倍率, 起き上がり(長さ比), 幅の比, 間隔の倍率)
 'cheek': (face*ss(-.452, -.425, h[:, 1])*ss(-.352, -.372, h[:, 1])*ss(.560, .540, h[:, 2])*ss(.15, .45, nx), 1.75, .24, .28, .74),
 'jaw':   (face*ss(-.455, -.430, h[:, 1])*ss(-.10, -.35, nz)*ss(.05, .0, x-.035), 1.25, .15, .32, 1.05),
 'crown': (face*ss(-.435, -.415, h[:, 1])*ss(.575, .590, h[:, 2])*ss(.045, .030, x), 1.35, .14, .30, 1.05),
 'neck':  (neck*(1-hd), 1.60, .15, .28, .85),
 'chest': (body*ss(.15, .45, r['fwd'])*ss(-.19, -.225, y)*ss(.20, .25, z)*(1-neck)*inner, 1.55, .21, .30, .74),
 'belly': (body*ss(-.25, -.55, nz)*ss(-.20, -.16, y)*ss(.155, .12, y)*ss(.20, .23, z)*(1-r['fleg'])*(1-r['hleg'])*inner, 1.65, .18, .28, .84),
 'elbow': (body*r['fleg']*ss(.25, .60, ny)*ss(.115, .150, z), 1.25, .12, .27, .80),
 'thigh': (body*np.maximum(r['thigh'], r['hleg'])*ss(.20, .55, ny)*ss(.120, .150, z), 1.75, .20, .26, .76),
 'rump':  (body*ss(.090, .130, y)*ss(.30, .33, z)*(1-r['hleg']), 1.75, .14, .26, .86),
 'back':  (body*(1-neck)*ss(.25, .55, nz)*ss(-.24, -.20, y)*ss(.13, .10, y)*(z > .33), 1.75, .095, .26, 1.00),
 'leg':   (body*np.maximum(r['fleg'], r['hleg'])*ss(.30, .55, ny)*ss(.055, .075, z)*ss(.150, .120, z), 1.45, .15, .28, .95),
 'tail':  (tail*(y > .17), 1.60, .16, .25, .76)}
names = list(PARTS); wt = np.stack([PARTS[k][0] for k in names], 1)*(~ban[tr])[:, None]*(r['earin'] < .05)[:, None]*(1-r['pad'])[:, None]; part = wt.argmax(1); w = wt.max(1); T = np.array([PARTS[k][1:] for k in names]); LN = np.clip(Lh*T[part, 0], .010, .052); LN = LN*(1+.10*noise(P, 40, 5))*(.55+.45*ss(.05, .6, w))
# ---- 均等に近い間隔で種を選ぶ
use = np.nonzero(w > .12)[0]; use = rng.permutation(use)[:220000]; step = LN[use]*.43*T[part[use], 3]/np.sqrt(np.clip(w[use], .25, 1)); kd = cKDTree(P[use]); nb = kd.query_ball_point(P[use], step, workers=-1); dead = np.zeros(len(use), bool); keep = []
for i in np.argsort(rng.random(len(use))+1.2*(LN[use] < .012)):
    if not dead[i]: keep.append(i); dead[np.array(nb[i])[(N[use[nb[i]]]@N[use[i]]) > 0]] = True
s = use[keep]; m = len(s); L = LN[s]*rng.uniform(.80, 1.25, m); lift = T[part[s], 1]*rng.uniform(.65, 1.35, m); wid = L*T[part[s], 2]*rng.uniform(.85, 1.15, m)*.5; pid = part[s]; print('束', m, dict(zip(names, np.bincount(pid, minlength=len(names)))))
# ============================================================ 葉を伸ばす: 毛の向きに面の上を歩き、先ほど浮かせる
def grow(p, m0, D, L, lift, wid, rows, curl):
    """p 根元, m0 法線, D 向き → (束, 行, 列=左/折れ目/右, 3), 法線, 体の点の番号"""
    K = len(p); tt = np.linspace(0, 1, rows+1); X, NN, J = np.zeros((K, rows+1, 3, 3)), np.zeros((K, rows+1, 3, 3)), np.zeros((K, rows+1, 3), int); cur, m, dr = p.copy(), m0.copy(), D.copy(); a = rng.normal(0, .16, K); dr = unit(dr*np.cos(a)[:, None]+np.cross(m, dr)*np.sin(a)[:, None])
    for i, t in enumerate(tt):
        j = under(cur, m); base, mb = P[j], N[j]; m = unit(m*.35+mb*.65); dr = unit(dr-m*dot(dr, m)); sd = np.cross(m, dr); hi = L*lift*t**1.25-.0009*(1-t)**2; w_ = wid*np.interp(t, [0, .18, .45, .75, 1], [.55, .92, 1., .60, 0])
        c = base+m*hi[:, None]
        for q, (u, dn) in enumerate(((-1, 1), (0, 0), (1, 1))):
            e = base+sd*(u*w_)[:, None]; je = under(e, m) if u else j; gap = ((e-P[je])*N[je]).sum(1); x_ = e-N[je]*np.clip(gap, 0, None)[:, None]*.75+m*(hi*(.62 if u else 1)+(0 if u else .16*w_))[:, None]; X[:, i, q] = x_; J[:, i, q] = je; NN[:, i, q] = unit(N[je]*.85+m*.15+sd*(u*.16)+dr*(.06*t))
        if i < rows:
            e = comb(cur, m); ok = (e*dr).sum(1) > .2; dr = np.where(ok[:, None], unit(dr*.6+e*.4), dr); dr = unit(dr+sd*curl[:, None]*.25); cur = base+dr*(L*(tt[i+1]-t))[:, None]
    return X, NN, J
big = L > .024; G_ = []
for sel, rows in ((big, 4), (~big, 3)):
    i = np.nonzero(sel)[0]; X, NN, J = grow(P[s[i]], N[s[i]], comb(P[s[i]], N[s[i]]), L[i], lift[i], wid[i], rows, rng.normal(0, .5, len(i))); G_.append((i, rows, X, NN, J))
# ---- 耳の中の毛: 内側の縁の根元から、外上へ向けて扇に。体の細かい点の耳の内側だけを使う
ei = np.nonzero((r['earin'] > .6)&(lm.ear_loc(np.c_[x, y, z])[2] > .02)&(lm.ear_loc(np.c_[x, y, z])[2] < .52))[0]; ear_s, ear_f, ear_t = lm.ear_loc(np.c_[x, y, z][ei]); es = []
for sg in (1, -1):
    for k_, (th, ln) in enumerate(((.05, .78), (.10, .95), (.16, 1.06), (.23, 1.05), (.31, .95), (.40, .80), (.50, .62))):
        c = ei[(np.sign(P[ei, 0]) == sg)&(np.abs(ear_t-th) < .03)&(ear_s < -.004)]
        if len(c): es.append((c[np.argmin(np.abs(lm.ear_loc(np.c_[x, y, z][c])[0]+.86*lm.ear_prof(th)[0]))], sg, ln, th))
if es:
    pe = np.array([P[i] for i, *_ in es]); ne = np.array([N[i] for i, *_ in es]); W3 = lambda a, sg: a*np.array([sg, 1, 1]); De = np.array([unit(W3(lm.EAR_S*(.55-.20*th+.22*(k_ % 2))+lm.EAR_W*(.70+.5*th-.25*(k_ % 2))+lm.EAR_F*.16, sg)) for k_, (_, sg, _, th) in enumerate(es)]); Le = np.array([ln for *_, ln, _ in es])*.026; tt = np.linspace(0, 1, 5); K = len(es); X, NN, J = np.zeros((K, 5, 3, 3)), np.zeros((K, 5, 3, 3)), np.zeros((K, 5, 3), int); fw = np.array([W3(lm.EAR_F, sg) for _, sg, *_ in es]); up_ = np.array([W3(lm.EAR_W, sg) for _, sg, *_ in es]); sd = unit(np.cross(fw, De))
    for i, t in enumerate(tt):
        c = pe-ne*.0006*(1-t)+De*(Le*t)[:, None]+up_*(Le*.30*t*t)[:, None]+fw*(Le*.20*np.sin(np.pi*t*.8))[:, None]; w_ = Le*.075*np.interp(t, [0, .18, .45, .75, 1], [.6, .95, 1., .6, 0])
        for q, u in enumerate((-1, 0, 1)): X[:, i, q] = c+sd*(u*w_)[:, None]+fw*(0 if u else .0010); NN[:, i, q] = unit(fw+sd*u*.35); J[:, i, q] = np.array([k_[0] for k_ in es])
    names.append('ear'); G_.append((np.arange(m, m+K), 4, X, NN, J)); s = np.r_[s, [k_[0] for k_ in es]]; L = np.r_[L, Le]; pid = np.r_[pid, np.full(K, len(names)-1)]; m += K
# ---- 尾の先: 先端をひとつの穂にまとめる長めの束。軸のまわりから軸へ寄っていく
tip = lm.TAIL_PATH[-1]; ax = unit(lm.TAIL_PATH[-1]-lm.TAIL_PATH[-9]); rad = P-(tip-ax*.010); al = rad@ax; qd = rad-al[:, None]*ax; near = np.nonzero((np.abs(al) < .003)&(np.linalg.norm(qd, axis=1) < .03))[0]; ang = np.arctan2(qd[near]@np.cross(ax, [1, 0, 0]), qd[near][:, 0]); K = 9
st_ = np.array([near[np.abs((ang-a+np.pi) % (2*np.pi)-np.pi).argmin()] for a in np.linspace(0, 2*np.pi, K, endpoint=False)]); tt = np.linspace(0, 1, 5); Lt = np.tile([.040, .031, .035], 3)[:K]; X, NN, J = np.zeros((K, 5, 3, 3)), np.zeros((K, 5, 3, 3)), np.zeros((K, 5, 3), int); r0_ = P[st_]-tip; r0_ = r0_-(r0_@ax)[:, None]*ax; o_n = unit(r0_); sd = np.cross(o_n, ax); far = np.nonzero(P@ax > (tip@ax)-.004)[0]; fk = cKDTree(P[far])
for i, t in enumerate(tt):
    c = P[st_]+ax*(Lt*t)[:, None]-r0_*(.80*t**1.3)+o_n*(.0016*np.sin(np.pi*t)-.0006*(1-t)**2)[..., None]; w_ = Lt*.15*np.interp(t, [0, .18, .45, .75, 1], [.75, .98, 1., .60, 0])
    for q, u in enumerate((-1, 0, 1)): X[:, i, q] = c+sd*(u*w_)[:, None]+o_n*(0 if u else .0010); NN[:, i, q] = unit(o_n+sd*u*.18+ax*.25*t); J[:, i, q] = st_ if t == 0 else under(X[:, i, q], o_n)
G_.append((np.arange(m, m+K), 4, X, NN, J)); s = np.r_[s, st_]; L = np.r_[L, Lt]; pid = np.r_[pid, np.full(K, names.index('tail'))]; m += K
# ============================================================ 色を取る点: 根元の近くで、筆の明るい所（一筆の 45〜80%）かつ同じ柄の画素
load = lambda q: np.asarray(Image.open(TX+f'T_KijiP_{q}.png').convert('RGB'), 'f4')/255
mk, br = load('Mask'), load('Brush'); S = len(mk); sub = rng.permutation(M)[:400000]; UVp = (uv[tr[sub]]*W[sub][..., None]).sum(1); px = lambda I, U: I[np.clip(((1-U[:, 1])*S).astype(int), 0, S-1), np.clip((U[:, 0]*S).astype(int), 0, S-1)]; mp, bp = px(mk, UVp), px(br, UVp); good = (bp[:, 1] > .45)&(bp[:, 1] < .85)&(mp[:, 2] > .9); cand = sub[good]; cu, cm = UVp[good], mp[good]; ct = cKDTree(P[cand])
at0 = np.zeros((m, 3)); n0 = np.zeros((m, 3))
for i, rows, X, NN, J in G_: at0[i] = P[J[:, rows-1, 1]]; n0[i] = N[J[:, rows-1, 1]]
di, j = ct.query(at0, k=40, workers=-1); root_m = np.stack([cm[j][..., q][:, :14].mean(1).round() for q in (0, 1)], 1); bad = (np.abs(cm[j][..., 0]-root_m[:, None, 0])+np.abs(cm[j][..., 1]-root_m[:, None, 1]))*.02+((N[cand][j]*n0[:, None]).sum(-1) < .2)*1.; best = j[np.arange(m), (di+bad).argmin(1)]; tuv = cu[best]
if es:                                                                # 耳の毛の色: 生成り色に近い、毛の生えた画素
    bc_ = px(load('BaseColor'), UVp)[good]; wj = np.argsort(np.abs(bc_-np.array([236, 220, 196])/255).sum(1)+(cm[:, 0] > .1))[:60]; tuv[pid == names.index('ear')] = cu[rng.choice(wj, (pid == names.index('ear')).sum())]
# ============================================================ まとめ
V, NV, JV, TV, EV, TI, FC = [], [], [], [], [], [], []; o = 0; rn = rng.random(m)
for i, rows, X, NN, J in G_:
    K = len(i); a = np.concatenate([X[:, :rows].reshape(K, -1, 3), X[:, rows, 1:2]], 1); b = np.concatenate([NN[:, :rows].reshape(K, -1, 3), NN[:, rows, 1:2]], 1); c = np.concatenate([J[:, :rows].reshape(K, -1), J[:, rows, 1:2]], 1); nv = a.shape[1]; t = np.r_[np.repeat(np.arange(rows)/rows, 3), 1.]; e = np.r_[np.tile([1, 0, 1], rows), 0]
    fc = []
    for q in range(rows-1):
        for u in (0, 1): A0 = q*3+u; fc += [(A0, A0+1, A0+4), (A0, A0+4, A0+3)]
    A0 = (rows-1)*3; fc += [(A0, A0+1, nv-1), (A0+1, A0+2, nv-1)]; fc = np.array(fc); V.append(a.reshape(-1, 3)); NV.append(b.reshape(-1, 3)); JV.append(c.ravel()); TV.append(np.tile(t, K)); EV.append(np.tile(e, K)); TI.append(np.repeat(i, nv)); FC.append((fc[None]+np.arange(K)[:, None, None]*nv+o).reshape(-1, 3)); o += K*nv
V, NV, FC = np.concatenate(V), np.concatenate(NV), np.concatenate(FC); JV, TV, EV, TI = [np.concatenate(a) for a in (JV, TV, EV, TI)]; fn = np.cross(V[FC[:, 1]]-V[FC[:, 0]], V[FC[:, 2]]-V[FC[:, 0]]); flip = (fn*NV[FC].mean(1)).sum(1) < 0; FC[flip] = FC[flip][:, ::-1]
# ウェイトは頂点ごとに真下の体の点から写す。根元の値を混ぜると、よじ登りや耳かきで束が体から 3cm 近く離れる（実測）
tri, bc = tr[JV], W[JV]; wv = np.einsum('ij,ijk->ik', bc, sk['W'][f[tri]]); bi = np.argsort(-wv, 1)[:, :4]; bw = np.take_along_axis(wv, bi, 1); bw /= bw.sum(1, keepdims=True); D = np.stack([np.einsum('ij,ijk->ik', bc, q[f[tri]]) for q in co['D']]).astype('f4')
uvb = (uv[tri]*bc[..., None]).sum(1); TU = tuv[TI]; r0 = np.zeros((m, 2)); r0[TI[TV == 0]] = uvb[TV == 0]; mid = (TV == 0)&(EV == 0); r0[TI[mid]] = uvb[mid]; far_ = np.linalg.norm(uvb-r0[TI], axis=1) > .075
for i in np.unique(TI[far_]):                                          # 島をまたいだ頂点は、同じ束の中で島に残った一番近い頂点の UV を使う
    k_ = np.nonzero(TI == i)[0]; a, b = k_[far_[k_]], k_[~far_[k_]]; uvb[a] = uvb[b[np.linalg.norm(V[a][:, None]-V[b][None], axis=-1).argmin(1)]]
if es: q = pid[TI] == names.index('ear'); uvb[q] = TU[q]
print('島をまたぐ束', len(np.unique(TI[far_])))
# ============================================================ 姿勢の検査: よく見せる姿勢で、先のほうが体（ほかの部位）の中へ深く入る束を外す
def posed(clip, at):
    """骨だけで動かした体の点・法線と毛束の頂点（補正シェイプは体と毛束に同じだけ足されるので省く）"""
    c = np.load(f'{B}clips/{clip}.npz'); sj = json.load(open(B+'skeleton.json')); cn = [str(b) for b in c['names']]; nm = [str(b) for b in sk['names']]; q = [cn.index(b) for b in nm]; k_ = int(at*(len(c['P'])-1)); R_ = c['R'][k_][q].astype(float); T_ = c['P'][k_][q]-np.einsum('bij,bj->bi', R_, np.array([sj[b][1] for b in nm]))
    F_ = lambda x, w: np.einsum('vij,vj->vi', np.einsum('vb,bij->vij', w, R_), x)+w@T_; return F_(v, sk['W']), F_(V, np.einsum('ij,ijk->ik', bc, sk['W'][f[tri]]))
DEEP = .0045; depth = np.zeros(m); pick_ = rng.permutation(M)[:250000]
for clip, at in (('Sit', .5), ('Loaf', .5), ('Groom_Paw', .5), ('Curl', .5)):
    if not os.path.exists(f'{B}clips/{clip}.npz'): print('検査を省く（動きが無い）', clip); continue
    bv, tv = posed(clip, at); fn_ = np.cross(bv[f[:, 1]]-bv[f[:, 0]], bv[f[:, 2]]-bv[f[:, 0]]); bn = np.zeros_like(bv); [np.add.at(bn, f[:, q], fn_) for q in range(3)]; bn = unit(bn); ft = f[tr[pick_]]; bp = (bv[ft]*W[pick_][..., None]).sum(1); bq = unit((bn[ft]*W[pick_][..., None]).sum(1))
    o_ = np.nonzero((TV > .55)&(EV == 0))[0]; di, j = cKDTree(bp).query(tv[o_], k=6, workers=-1); in_ = -((tv[o_][:, None]-bp[j])*bq[j]).sum(-1).max(1); one = np.zeros(m); np.maximum.at(one, TI[o_], np.where(di[:, 0] < .03, in_, 0)); print(f'{clip}: 体の中へ {DEEP/MM:.0f}mm より深く入る束', dict(zip(names, np.bincount(pid[one > DEEP], minlength=len(names)))) if (one > DEEP).any() else 0); depth = np.maximum(depth, one)
gone = (depth > DEEP)&np.isin(pid, [names.index(q) for q in ('chest', 'belly', 'elbow', 'leg', 'thigh')]); live = ~gone[TI]; new, nt = np.cumsum(live)-1, np.cumsum(~gone)-1; FC = new[FC[live[FC].all(1)]]; V, NV, TU, uvb, TV, EV, bi, bw, tri, bc = [a[live] for a in (V, NV, TU, uvb, TV, EV, bi, bw, tri, bc)]; D = D[:, live]; rnd_ = rn[TI][live]; TI = nt[TI[live]]; JV = JV[live]; s, pid, L = s[~gone], pid[~gone], L[~gone]; m = len(s); print('姿勢の検査で外した束', int(gone.sum()))
rt, rb = tr[s], W[s]; np.savez_compressed(out, v=V.astype('f4'), n=NV.astype('f4'), uv=TU.astype('f4'), uvb=uvb.astype('f4'), t=TV.astype('f4'), e=EV.astype('f4'), rnd=rnd_.astype('f4'), tuft=TI.astype('i4'), f=FC.astype('i4'), bones=sk['names'], bi=bi.astype('i4'), bw=bw.astype('f4'), tri=tri.astype('i4'), bary=bc.astype('f4'), keys=co['keys'], D=D, root_tri=rt.astype('i4'), root_bary=rb.astype('f4'), root_v=f[rt][np.arange(m), rb.argmax(1)].astype('i4'), part=pid.astype('i4'), parts=np.array(names), L=L.astype('f4'))
print('保存', m, '束', len(V), '頂点', len(FC), '三角形', '長さ mm(実寸)', (np.percentile(L, [5, 50, 95])/MM).round(1), '浮き mm', (np.percentile(np.linalg.norm(V-P[JV], axis=1), [50, 95, 100])/MM).round(1), dict(zip(names, np.bincount(pid, minlength=len(names)))))
