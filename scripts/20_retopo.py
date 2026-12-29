"""皮膚（三角形 125 万頂点）を、四角形主体・左右対称の軽い網目にする。顔・足先・耳・関節は空間を膨らませて密度を上げる。
blender -b --factory-startup --python scripts/20_retopo.py -- build/10_skin.npz build/20_retopo.npz [目標の面数]
目・鼻孔・口の輪は 30_face.py で張り替えるので、ここでは穴のない皮膚だけを作る。位置はすべて lm.py から取る。"""
import sys, os, time; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lm import *; import bpy, bmesh
from mathutils import Vector; from mathutils.bvhtree import BVHTree
a_ = sys.argv[sys.argv.index('--')+1:]; src, dst = a_[:2]; target = int(a_[2]) if len(a_) > 2 else 20300; T = time.time()
d = np.load(src); V = d['v'].astype(float); F = d['f']
# ============================================================ 空間の膨らまし
# 変位は「中心から外向き・距離とともに減らない」ものだけを足し合わせる。凸関数の勾配になるので、どれだけ重ねても裏返らず、縮む所もできない
import json; SK = json.load(open(os.path.join(ROOT, 'build', 'skeleton_base.json'))); jt = lambda k: np.array(SK[k][1], float)
FOC = [(h2w([0, -.445, .525]), 1.40, .085, .320, 1), (EYE_C+EYE_AX*EYE_R*.8, 1.6, .030, .060, 2), (NOSE, 3.3, .020, .060, 1), (EAR_MID+(EAR_TIP-EAR_BASE)*.12, 2.4, .034, .070, 2),
       (np.array([PAD_F[0], PAD_F[1]-.010, .024]), 3.2, .034, .150, 2), (np.array([PAD_H[0], PAD_H[1]-.012, .024]), 3.2, .034, .150, 2), (DEW, 1.2, .010, .022, 2)]+[(jt(k), g, .022, .060, 2) for k, g in (('forearm_l', .8), ('calf_l', .7), ('foot_l', .6), ('hand_l', .3))]   # 中心, 上乗せの倍率, 内, 外, 左右
def warp(q):
    t = np.linspace(0, 1.8, 7201); u = np.zeros_like(q)
    for c, g, r0, r1, n in FOC:
        k = g*(1-ss(r0, r1, t)); D = np.concatenate([[0], np.cumsum((k[1:]+k[:-1])/2*np.diff(t))])
        for s in (1, -1)[:n]: d_ = q-c*[s, 1, 1]; r = np.linalg.norm(d_, axis=1); u += d_*(np.interp(r, t, D)/np.maximum(r, 1e-9))[:, None]
    return q+u
def tail(q):
    """尾を太らせる（細いままだと周りの分割が足りず、先がつぶれる）"""
    S = np.linspace(0, 1, 401); P = tail_at(S); q = q.copy(); k = np.where((q[:, 1] > .16) & (q[:, 2] > .36))[0]; i = np.concatenate([np.argmin(((q[a, None]-P)**2).sum(-1), 1) for a in np.array_split(k, max(1, len(k)//20000))]); d = q[k]-P[i]; w = ss(.05, .30, S[i])*ss(.030, .020, np.linalg.norm(d, axis=1)); m = 1+.8*ss(.02, .15, S); Q = P[0]+np.concatenate([[[0, 0, 0]], np.cumsum(np.diff(P, axis=0)*((m[1:]+m[:-1])/2)[:, None], axis=0)]); far = ss(0, .02, S[i])[:, None]
    q[k] = q[k]*(1-far)+far*(Q[i]+d*(1+w*ss(-.2, 1, S[i])*2.4)[:, None]); return q
W = warp(tail(V))
# ============================================================ QuadriFlow
clear()
def mk(v, f, n):
    m = bpy.data.meshes.new(n); m.vertices.add(len(v)); m.vertices.foreach_set('co', np.asarray(v, 'f4').ravel()); m.loops.add(f.size); m.loops.foreach_set('vertex_index', f.ravel().astype('i4')); m.polygons.add(len(f)); m.polygons.foreach_set('loop_start', np.arange(0, f.size, f.shape[1], dtype='i4')); m.update(calc_edges=True); m.validate()
    o = bpy.data.objects.new(n, m); bpy.context.scene.collection.objects.link(o); return o
K = 100.                                                             # 1e-4 未満の辺はゼロ長とみなされるので拡大して処理
lo = mk(W*K, F, 'lo'); lo.data.use_mirror_x = True; bpy.context.view_layer.objects.active = lo; lo.select_set(True)
lo.data.remesh_voxel_size = .0048*K; lo.data.remesh_voxel_adaptivity = 0; bpy.ops.object.voxel_remesh(); lo.data.use_mirror_x = True; print('voxel', len(lo.data.polygons), round(time.time()-T, 1))
vox = lo.data; bvh = BVHTree.FromPolygons(W.tolist(), F.tolist()); hb = BVHTree.FromPolygons(V.tolist(), F.tolist()); best = None
def thin(c): return float(ear_w(c)) > .05 or np.linalg.norm(NOSTRIL-np.abs(c*[1, 0, 0])-c*[0, 1, 1], axis=1).min() < .008       # 耳の薄い所と鼻孔（後で張り替える）は数えない
def flipped(p, fs, tree, src=None):
    """下の皮膚の法線と逆を向いた面の番号（QuadriFlow がまれに作る結び目）"""
    o = []
    for i, q in enumerate(fs):
        a = p[q]; n = np.cross(a[2]-a[0], a[-1]-a[1]); n = n/max(np.linalg.norm(n), 1e-15); h = tree.find_nearest(Vector(a.mean(0)))
        sl = src and min(np.linalg.norm(np.cross(a[j-2]-a[j-1], a[j]-a[j-1])) for j in range(len(a))) < .06*max(np.linalg.norm(a[j]-a[j-1]) for j in range(len(a)))**2       # つぶれた四角も数える
        if (np.array(h[1])@n < -.05 or sl) and not thin(V[F[h[2]]].mean(0)): o.append(i)
    return o
for seed in ([int(os.environ['QF_SEED'])] if 'QF_SEED' in os.environ else [3, 1, 7, 12, 5]):          # 結び目のない結果が出るまで種を変える
    lo.data = vox.copy(); lo.data.use_mirror_x = True; r = bpy.ops.object.quadriflow_remesh(use_mesh_symmetry=True, use_preserve_sharp=False, use_preserve_boundary=False, mode='FACES', target_faces=target, seed=seed); m = lo.data
    if 'FINISHED' not in r: continue
    p = np.array([v.co[:] for v in m.vertices])/K; fs = [list(q.vertices) for q in m.polygons]; fl = [i for i in flipped(p, fs, bvh) if p[fs[i], 0].mean() > 0]; print('quadriflow 種', seed, '面', len(fs), '裏返り', len(fl), round(time.time()-T, 1))
    if best is None or len(fl) < best[0]: best = (len(fl), m)
    if len(fl) <= 1 or time.time()-T > 24: break
m = best[1]
# ============================================================ 片側だけ残し、中心線をそろえる
bm = bmesh.new(); bm.from_mesh(m); bmesh.ops.scale(bm, verts=bm.verts, vec=(1/K,)*3)
bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.calc_center_median().x < 0], context='FACES')
for v in bm.verts:
    if v.is_boundary and abs(v.co.x) < .012: v.co.x = 0
bmesh.ops.remove_doubles(bm, verts=[v for v in bm.verts if v.co.x == 0], dist=2e-4); tm = {}
for v in bm.verts:                                                   # 中心線に沿う極端に細い列をつぶす
    if v.co.x != 0 and v.co.x < .0016:
        c = [e.other_vert(v) for e in v.link_edges if e.other_vert(v).co.x == 0]
        if c: tm[v] = min(c, key=lambda u: (u.co-v.co).length)
bmesh.ops.weld_verts(bm, targetmap=tm)
for v in bm.verts:
    if v.is_boundary and abs(v.co.x) < .0016: v.co.x = 0
# ---- 三角形の対をまとめ、面 2 枚だけの内側の頂点（つぶれた四角の対）を除く
def tidy():
    for _ in range(4):
        dv = [v for v in bm.verts if not v.is_boundary and len(v.link_faces) == 2 and len(v.link_edges) == 2]
        if not dv: break
        bmesh.ops.dissolve_verts(bm, verts=dv[:1])
    tr = [f for f in bm.faces if len(f.verts) == 3]
    if tr: bmesh.ops.join_triangles(bm, faces=tr, cmp_seam=False, cmp_sharp=False, cmp_uvs=False, cmp_vcols=False, cmp_materials=False, angle_face_threshold=.6, angle_shape_threshold=.9)
tidy(); bad = [v for v in bm.verts if v.is_boundary and v.co.x != 0]; print('half', len(bm.faces), 'つぶした列', len(tm), '中心線から外れた縁', len(bad), '三角', sum(len(f.verts) == 3 for f in bm.faces), '五角以上', sum(len(f.verts) > 4 for f in bm.faces))
bm.verts.index_update(); bm.verts.ensure_lookup_table(); half = np.array([v.co[:] for v in bm.verts]); hf = [[v.index for v in f.verts] for f in bm.faces]; ax = np.array([v.is_boundary for v in bm.verts]); he = np.array([[v.index for v in e.verts] for e in bm.edges]); N = len(half)
# ============================================================ 膨らませた空間から元の形へ戻す（重心座標で対応させる）
out = np.zeros((N, 3))
for i, p in enumerate(half):
    co, n, fi, _ = bvh.find_nearest(Vector(p)); a, b, c = W[F[fi]]; q = np.array(co); st = np.linalg.lstsq(np.stack([a-c, b-c], 1), q-c, rcond=None)[0]; out[i] = st[0]*V[F[fi][0]]+st[1]*V[F[fi][1]]+(1-st.sum())*V[F[fi][2]]
out[ax, 0] = 0
# ---- 接線方向のならし。形の細かい所（足先・鼻口・耳の縁）は弱く
deg = np.bincount(he.ravel(), minlength=N)[:, None]; nb = lambda x: (lambda s: (np.add.at(s, he[:, 0], x[he[:, 1]]), np.add.at(s, he[:, 1], x[he[:, 0]]), s)[2]/deg)(np.zeros_like(x)); proj = lambda p: np.array([h[0][:] for h in (hb.find_nearest(Vector(q)) for q in p)])
hq = w2h(out); fine = np.maximum(ss(.055, .040, out[:, 2]), ss(-.440, -.462, hq[:, 1])*ss(.525, .512, hq[:, 2]))[:, None]; ew = ear_w(out)[:, None]; k = .5*(1-.7*fine)*(1-.75*ew)
for it in range(8):
    t = out+(nb(out)-out)*k; t[ax, 0] = 0; pr = proj(t); mv = np.linalg.norm(pr-t, axis=1)[:, None]; out = np.where((mv < .0012) | (ew < .2), pr, t); out[ax, 0] = 0
rimC = ear_rim(200, -.05); er = np.array([np.linalg.norm(rimC-p, axis=1).min() for p in out]); rw = (ss(.0060, .0025, er)*ss(.05, .25, ear_w(out)[...] if ew.ndim == 1 else ew[:, 0]))[:, None]
for it in range(60): out = out+(nb(out)-out)*(.5 if it % 2 == 0 else -.525)*np.maximum(rw, ew*.35)     # 耳：縮まないならし（Taubin）。縁ほど強く
t = proj(out); mv = np.linalg.norm(t-out, axis=1)[:, None]; out = np.where(mv < .0015, t*(1-rw)+out*rw, out); out[ax, 0] = 0
# ---- QuadriFlow の結び目（折れ返った面）をほどく：まわりを固定した一様なならしは、平らな網目なら必ず折れ目なしに落ち着く
adj = [[] for _ in range(N)]
for a, b in he: adj[a].append(b); adj[b].append(a)
def untie(p, i0, rings, its):
    act = set(hf[i0])
    for _ in range(rings): act |= {j for i in act for j in adj[i]}
    act = np.array(sorted(act)); p = p.copy()
    for it in range(its):
        t = np.array([np.mean(p[adj[i]], 0) for i in act]); t[ax[act], 0] = 0; p[act] = p[act]*.3+t*.7
        if it % 5 == 4: p[act] = proj(p[act]); p[act[ax[act]], 0] = 0
    return p
fl = flipped(out, hf, hb, 1); n0 = len(fl)
for i0 in list(fl):
    if not fl: break
    if i0 not in fl: continue
    for rings, its in ((1, 40), (2, 40), (2, 120), (3, 120), (4, 200)):
        t = untie(out, i0, rings, its); f2 = flipped(t, hf, hb, 1)
        if len(f2) < len(fl): out, fl = t, f2; break
print('結び目', n0, '→', len(fl), [np.round(out[hf[i][0]]*1e3).tolist() for i in fl[:5]])
# ============================================================ 鏡像を作って溶接
idx = np.arange(N); off = np.where(~ax)[0]; mi = idx.copy(); mi[off] = N+np.arange(len(off)); v = np.vstack([out, out[off]*[-1, 1, 1]]); f = hf+[[int(mi[i]) for i in p[::-1]] for p in hf]
me = bpy.data.meshes.new('chk'); me.from_pydata(v.tolist(), [], f); bm = bmesh.new(); bm.from_mesh(me); el = np.linalg.norm(out[he[:, 0]]-out[he[:, 1]], axis=1)
if bm.calc_volume(signed=True) < 0: f = [q[::-1] for q in f]
print('頂点', len(v), '面', len(f), '四角 %.2f%%' % (100*sum(len(q) == 4 for q in f)/len(f)), '非多様体の辺', sum(not e.is_manifold for e in bm.edges), '体積比 %.4f' % (abs(bm.calc_volume(signed=True))/abs(np.einsum('ij,ij->', V[F[:, 0]], np.cross(V[F[:, 1]], V[F[:, 2]]))/6)), '辺の長さ mm 中央値 %.2f 最小 %.2f 最大 %.2f' % (np.median(el)*1e3, el.min()*1e3, el.max()*1e3))
ds = np.linalg.norm(proj(out)-out, axis=1); print('皮膚からのずれ mm 平均 %.2f 95%% %.2f 最大 %.2f' % (ds.mean()*1e3, np.percentile(ds, 95)*1e3, ds.max()*1e3), '耳先の高さの差 mm %.2f' % ((V[:, 2][ear_w(V) > .5].max()-out[:, 2][ear_w(out) > .5].max())*1e3))
np.savez(dst, v=v.astype('f4'), f=np.array([q if len(q) == 4 else q+[q[-1]] for q in f]), mirror=np.concatenate([mi, off])); print('done', round(time.time()-T, 1))
