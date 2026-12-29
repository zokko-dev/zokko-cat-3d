"""体の UV を 1 枚(0-1)に展開する。継ぎ目は腹・脚の内側・尾の裏・顎の下・耳の縁・口の中。
blender -b --factory-startup build/30_parts.blend --python scripts/40_uv.py -- build/40_uv.blend
面の属性 part に部位の番号を書き、番号→名前は body.data['part_names']（; 区切り）に置く。位置は lm.py と網目から測る。"""
import sys, os, heapq; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lm import *; import bpy, bmesh; from mathutils import Vector
dst = sys.argv[sys.argv.index('--')+1]; o = bpy.data.objects['body']; m = o.data; nv = len(m.vertices); co = np.empty(nv*3); m.vertices.foreach_get('co', co); co = co.reshape(-1, 3); get = lambda k: np.array([d.value for d in m.attributes[k].data]); zone, mg, rn_ = get('zone'), get('mg'), get('ring_nostril'); cs_ = (co+co[get('mirror')]*[-1, 1, 1])/2       # 部位分けは左右差を抜いた位置で行う
C = np.array([cs_[list(p.vertices)].mean(0) for p in m.polygons]); ax = np.abs(C[:, 0]); EW = ear_w(C); EI = ear_inner(C); N0 = np.array([0, -.299, .429]); nd = nrm(HEAD_W-N0); Nc = N0+(HEAD_W-N0)*.12
FN = nrm(np.array([0, -1., .10])); FB = np.array([0, EAR_BASE[1]+.004, EAR_BASE[2]])
mid = np.abs(co[:, 0]) < .014; zc = co[mid & (co[:, 1] > -.33) & (co[:, 1] < -.19), 2].min(); zg = co[mid & (co[:, 1] > -.01) & (co[:, 1] < .12), 2].min(); print('胸の底 %.3f 股の底 %.3f' % (zc, zg))
bm = bmesh.new(); bm.from_mesh(m); lay = bm.faces.layers.int.get('part') or bm.faces.layers.int.new('part'); bm.faces.ensure_lookup_table(); bm.verts.ensure_lookup_table(); lab = {}
def label(i, f):
    x, y, z = ax[i], C[i, 1], C[i, 2]; s = 'L' if C[i, 0] > 0 else 'R'
    if f.material_index == 1: return 'mouth'
    if all(zone[v.index] == 3 for v in f.verts): return 'lid'         # まぶたの縁の内側と涙丘
    if min(rn_[v.index] for v in f.verts) >= 4: return 'nostril'
    if EW[i] > .30: return ('earin' if EI[i] > .5 else 'earout')+s
    if (C[i]-Nc)@nd > 0 and y < -.2: return 'face' if (C[i]-FB)@FN > 0 else 'nape'          # 耳の付け根を通る面で、顔と後頭部に分ける
    if y < -.18 and z < zc-.006+.30*(x-.03): return 'fleg'+s
    if y > -.03 and z < zg-.004+.45*(y-.05): return 'hleg'+s
    if y > .165 and (y-.185)*.9+(z-.395)*.4 > 0: return 'tail'
    return 'torso'
def comps(same):
    seen = {}; out = []
    for f in bm.faces:
        if f in seen: continue
        st = [f]; seen[f] = len(out); c = []
        while st:
            a = st.pop(); c.append(a)
            for e in a.edges:
                for g in e.link_faces:
                    if g not in seen and same(a, g): seen[g] = len(out); st.append(g)
        out.append(c)
    return out, seen
cs, sn = comps(lambda a, b: True); isl = {f.index: k for f, k in sn.items()}; big = max(range(len(cs)), key=lambda k: len(cs[k]))
for f in bm.faces: lab[f] = label(f.index, f)
fixd = ('mouth', 'lid', 'nostril')
for _ in range(8):                                                    # 境目をならす
    for f in bm.faces:
        nb = [lab[g] for e in f.edges for g in e.link_faces if g is not f]; t = max(set(nb), key=nb.count) if nb else lab[f]
        if t not in fixd and lab[f] not in fixd and nb.count(t) >= 3: lab[f] = t
for c in sorted(comps(lambda a, b: lab[a] == lab[b])[0], key=len):    # 飛び地を隣の部位へ吸収
    if len(c) < 80 and lab[c[0]] not in fixd:
        nb = [lab[g] for f in c for e in f.edges for g in e.link_faces if lab[g] not in (lab[c[0]],)+fixd]
        if nb: t = max(set(nb), key=nb.count); [lab.__setitem__(f, t) for f in c]
print('部位の塊', sorted((lab[c[0]], len(c)) for c in comps(lambda a, b: lab[a] == lab[b])[0]))
for _ in range(3):
    for v in bm.verts:                                                # 点だけで接する所をなくす
        L = {}
        for f in v.link_faces: L.setdefault(lab[f], []).append(f)
        for k, fs in L.items():
            if len(fs) == 2 and len(v.link_faces) >= 4 and not (set(fs[0].edges) & set(fs[1].edges)) and k not in fixd: lab[fs[0]] = next(lab[g] for g in v.link_faces if lab[g] != k)
cc = lambda v: (zone[v.index] in (1, 2) and mg[v.index] == 0)         # 口角から奥へ続く列
for e in bm.edges: e.smooth = True; a, b = e.verts; e.seam = bool((len(e.link_faces) == 2 and lab[e.link_faces[0]] != lab[e.link_faces[1]]) or (len(e.link_faces) == 2 and all(lab[f] == 'mouth' for f in e.link_faces) and ((cc(a) and cc(b)) or (cc(a) != cc(b) and min(zone[a.index], zone[b.index]) == 0))))
def near(p, L): return min((v for v in bm.verts if any(lab[f] == L for f in v.link_faces)), key=lambda v: (v.co-Vector(p)).length)
def path(a, b, L, cost):
    D = {a: 0.}; P = {}; Hq = [(0., a.index, a)]
    while Hq:
        d, _, v = heapq.heappop(Hq)
        if v is b: break
        if d > D[v]: continue
        for e in v.link_edges:
            if not all(lab[f] == L for f in e.link_faces): continue
            w = e.other_vert(v); c = d+e.calc_length()*(1+cost((v.co+w.co)/2))
            if c < D.get(w, 1e9): D[w] = c; P[w] = (v, e); heapq.heappush(Hq, (c, w.index, w))
    v = b; k = 0
    while v is not a and v in P: v, e = P[v]; e.seam = True; k += 1
    return k
cm = lambda p: 4000*abs(p.x); ring = lambda L: [v for v in bm.verts if {lab[f] for f in v.link_faces} >= L and all(sum(lab[f] == k for f in v.link_faces) >= 2 for k in L)]; low = lambda v: abs(v.co.x)*50+v.co.z
print('胴', path(min(ring({'torso', 'nape'}), key=low), min(ring({'torso', 'tail'}), key=low), 'torso', cm))
def slit(L, g): a = min(ring({L, 'torso'}), key=lambda v: v.co.x*g); b = min((v for v in bm.verts if abs(v.co.x) < 2e-3 and v.co.z < .33 and any(e.seam for e in v.link_edges)), key=lambda v: (v.co-a.co).length); return path(a, b, 'torso', lambda p: 0)
print('脚の付け根', [slit(l+s, g) for l in ('fleg', 'hleg') for s, g in (('L', 1), ('R', -1))])
print('尾', path(min(ring({'torso', 'tail'}), key=low), near(TAIL_PATH[-1], 'tail'), 'tail', cm))
lipm = min((v for v in bm.verts if zone[v.index] == 0 and abs(v.co.x) < 1.5e-3 and -2e-5 < mg[v.index] < 0), key=lambda v: abs(v.co.x)); fr = min(ring({'face', 'nape'}), key=low); print('頭', path(min(ring({'torso', 'nape'}), key=low), fr, 'nape', cm), path(fr, lipm, 'face', cm))
for s, g in (('L', 1), ('R', -1)):
    inn = lambda p, g=g: float(np.interp(p.z, [0, .2], [60, 10]))*max(0, (p.x*g-.03)*30)
    for l, pd in (('fleg', PAD_F), ('hleg', PAD_H)): r = ring({l+s, 'torso'}); ym = np.mean([v.co.y for v in r]); print(l+s, path(min(r, key=lambda v: v.co.x*g*3+abs(v.co.y-ym)), near((g*pd[0], pd[1]+.004, 0), l+s), l+s, inn), end=' ')
print(); names = sorted(set(lab.values()))
for f in bm.faces: f[lay] = names.index(lab[f])
bm.to_mesh(m); bm.free(); m['part_names'] = ';'.join(names); part = get('part'); print({n: int((part == i).sum()) for i, n in enumerate(names)})
# ============================================================ 展開
bpy.context.view_layer.objects.active = o; [x.select_set(x is o) for x in bpy.data.objects]
while m.uv_layers: m.uv_layers.remove(m.uv_layers[0])
m.uv_layers.new(name='UVMap'); em = lambda md: bpy.ops.object.mode_set(mode=md)
def arap(name, it=160):
    """穴の多い頭は Blender の最小伸びが途中で止まるので、同じ初期値から ARAP（各三角形をできるだけ回転だけで置く）で解く"""
    t = bpy.data.objects.new('t', m.copy()); bpy.context.scene.collection.objects.link(t); b = bmesh.new(); b.from_mesh(t.data); L = b.faces.layers.int['part']; of = b.faces.layers.int.new('of'); ov = b.verts.layers.int.new('ov')
    for f in b.faces: f[of] = f.index
    for v in b.verts: v[ov] = v.index
    bmesh.ops.delete(b, geom=[f for f in b.faces if f[L] != names.index(name)], context='FACES'); bmesh.ops.split_edges(b, edges=[e for e in b.edges if e.seam]); bmesh.ops.triangulate(b, faces=b.faces, quad_method='FIXED'); b.to_mesh(t.data); b.free(); q = t.data; [x.select_set(x is t) for x in bpy.data.objects]; bpy.context.view_layer.objects.active = t
    em('EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.unwrap(method='MINIMUM_STRETCH', fill_holes=True, iterations=4, margin=.002); em('OBJECT'); n = len(q.vertices); X = np.array([v.co[:] for v in q.vertices]); Tt = np.array([p.vertices[:] for p in q.polygons]); lu = np.empty(len(q.loops)*2, 'f4'); q.uv_layers[0].data.foreach_get('uv', lu); U = np.zeros((n, 2)); U[[l.vertex_index for l in q.loops]] = lu.reshape(-1, 2)
    e_ = {(int(p[i]), int(p[(i+1) % 3])) for p in Tt for i in range(3)}; nx = {b2: a2 for a2, b2 in e_ if (b2, a2) not in e_}; lo_ = []       # 目の穴を扇形にふさいで解く（縁どうしが重ならないように）
    while nx:
        a2 = next(iter(nx)); L2 = [a2]; c2 = nx.pop(a2)
        while c2 != a2: L2.append(c2); c2 = nx.pop(c2)
        lo_.append(L2)
    lo_.sort(key=len); nt = len(Tt)
    for L2 in lo_[:-1]: X = np.vstack([X, X[L2].mean(0)]); U = np.vstack([U, U[L2].mean(0)]); Tt = np.vstack([Tt, [(L2[i], L2[(i+1) % len(L2)], n) for i in range(len(L2))]]); n += 1
    print(name, '縁', [len(L2) for L2 in lo_])
    a, b_, c = X[Tt[:, 0]], X[Tt[:, 1]], X[Tt[:, 2]]; l = np.linalg.norm(b_-a, axis=1); xh = (b_-a)/l[:, None]; x2 = ((c-a)*xh).sum(1); y2 = np.maximum(np.linalg.norm((c-a)-x2[:, None]*xh, axis=1), 1e-7); R3 = np.stack([np.zeros((len(l), 2)), np.stack([l, 0*l], 1), np.stack([x2, y2], 1)], 1); Ar = l*y2/2; g = lambda P, i, j, k: ((P[:, j]-P[:, i])*(P[:, k]-P[:, i])).sum(1)
    W_ = np.stack([np.clip(g(R3, k, i, j)/(4*Ar), .02, 4) for i, j, k in ((0, 1, 2), (1, 2, 0), (2, 0, 1))], 1); I = np.concatenate([Tt[:, i] for i in (0, 1, 2)]); Jj = np.concatenate([Tt[:, j] for j in (1, 2, 0)]); w = W_.T.ravel(); dg = np.bincount(I, w, n)+np.bincount(Jj, w, n); bc = lambda ix, v: np.stack([np.bincount(ix, v[:, k], n) for k in (0, 1)], 1); Lx = lambda u: dg[:, None]*u-bc(I, w[:, None]*u[Jj])-bc(Jj, w[:, None]*u[I])
    U *= math.sqrt(Ar.sum()/abs(((U[Tt[:, 1]]-U[Tt[:, 0]])[:, 0]*(U[Tt[:, 2]]-U[Tt[:, 0]])[:, 1]-(U[Tt[:, 1]]-U[Tt[:, 0]])[:, 1]*(U[Tt[:, 2]]-U[Tt[:, 0]])[:, 0]).sum()/2)); E3 = np.stack([R3[:, j]-R3[:, i] for i, j in ((0, 1), (1, 2), (2, 0))], 1)
    for k in range(it):
        E2 = np.stack([U[Tt[:, j]]-U[Tt[:, i]] for i, j in ((0, 1), (1, 2), (2, 0))], 1); S = np.einsum('ne,nea,neb->nab', W_, E3, E2); an = np.arctan2(S[:, 0, 1]-S[:, 1, 0], S[:, 0, 0]+S[:, 1, 1]); co_, si = np.cos(an)[:, None], np.sin(an)[:, None]; RE = np.stack([E3[..., 0]*co_-E3[..., 1]*si, E3[..., 0]*si+E3[..., 1]*co_], -1); r_ = (W_[..., None]*RE).transpose(1, 0, 2).reshape(-1, 2); B = bc(Jj, r_)-bc(I, r_)
        r = B-Lx(U); z = r/dg[:, None]; d = z.copy(); rz = (r*z).sum()
        for _ in range(60 if k < it-10 else 250):
            q_ = Lx(d); al = rz/max((d*q_).sum(), 1e-30); U = U+al*d; r = r-al*q_; z = r/dg[:, None]; r2 = (r*z).sum(); d = z+d*(r2/max(rz, 1e-30)); rz = r2
            if rz < 1e-16: break
    sg = lambda: ((U[Tt[:, 1]]-U[Tt[:, 0]])[:, 0]*(U[Tt[:, 2]]-U[Tt[:, 0]])[:, 1]-(U[Tt[:, 1]]-U[Tt[:, 0]])[:, 1]*(U[Tt[:, 2]]-U[Tt[:, 0]])[:, 0]); key = np.minimum(I, Jj).astype('i8')*n+np.maximum(I, Jj); uq, ct = np.unique(key, return_counts=True); bd = np.zeros(n, bool); k1 = uq[ct == 1]; bd[k1//n] = True; bd[k1 % n] = True; dn = np.bincount(I, minlength=n)+np.bincount(Jj, minlength=n); f0_ = int((sg() <= 0).sum())
    for k in range(400):                                              # 残った裏返りは、まわりの点の平均へ寄せてほどく
        neg = np.where(sg() <= 1e-4*Ar)[0]
        if len(neg) == 0: break
        act = np.zeros(n, bool); act[Tt[neg]] = True; act[Tt[act[Tt].any(1)]] = True; act &= ~bd; av = (bc(I, U[Jj])+bc(Jj, U[I]))/dn[:, None]; U = np.where(act[:, None], U*.5+av*.5, U)
    print(name, 'ARAP 後の裏返り', f0_, '→', int((sg() <= 0).sum())); ofa = [d.value for d in q.attributes['of'].data]; ova = np.array([d.value for d in q.attributes['ov'].data]); mp = {(ofa[p.index], ova[v]): U[v] for p in q.polygons for v in p.vertices}; bpy.data.objects.remove(t); [x.select_set(x is o) for x in bpy.data.objects]; bpy.context.view_layer.objects.active = o; return mp
em('EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.unwrap(method='MINIMUM_STRETCH', fill_holes=True, iterations=80, margin=.002); em('OBJECT')
def rd(): u = np.empty(len(m.loops)*2, 'f4'); m.uv_layers[0].data.foreach_get('uv', u); return u.reshape(-1, 2).astype(float)
def untangle(it=80):
    """残った小さな裏返りを、UV の上でまわりの平均へ寄せてほどく（島ごと。縁の点は弱く動かす）"""
    u = rd(); lv_ = np.array([l.vertex_index for l in m.loops]); ls_ = [p.loop_start for p in m.polygons]; lt_ = [p.loop_total for p in m.polygons]; key = {}; ix = np.empty(len(lv_), int)
    for l in range(len(lv_)): ix[l] = key.setdefault((lv_[l], round(float(u[l, 0]), 6), round(float(u[l, 1]), 6)), len(key))
    n = len(key); U = np.zeros((n, 2)); U[ix] = u; T = np.array([(ix[s], ix[s+i], ix[s+i+1]) for s, k in zip(ls_, lt_) for i in range(1, k-1)]); E_ = np.unique(np.sort(np.array([(ix[s+i], ix[s+(i+1) % k]) for s, k in zip(ls_, lt_) for i in range(k)]), 1), axis=0, return_counts=True); ed, ct = E_; bd = np.zeros(n, bool); bd[ed[ct == 1].ravel()] = True; dg = np.bincount(ed.ravel(), minlength=n)[:, None]
    f = lambda: (U[T[:, 1]]-U[T[:, 0]])[:, 0]*(U[T[:, 2]]-U[T[:, 0]])[:, 1]-(U[T[:, 1]]-U[T[:, 0]])[:, 1]*(U[T[:, 2]]-U[T[:, 0]])[:, 0]; a0 = f(); s0 = np.sign(np.median(a0)); md = np.median(np.abs(a0)); k0 = int((a0*s0 <= 0).sum())
    best = (k0+1, U)
    for _ in range(it):
        a1 = f()*s0; ng = a1 <= .02*md; c_ = int((a1 <= 0).sum())
        if c_ < best[0]: best = (c_, U.copy())                       # いちばん少ない状態を残す（ほどけない所を引っ張り続けない）
        if not ng.any(): break
        act = np.zeros(n, bool); act[T[ng]] = True; act[T[act[T].any(1)]] = True; s_ = np.zeros((n, 2)); np.add.at(s_, ed[:, 0], U[ed[:, 1]]); np.add.at(s_, ed[:, 1], U[ed[:, 0]]); w_ = np.where(bd, .25, .6)[:, None]; U = np.where(act[:, None], U*(1-w_)+s_/dg*w_, U)
    U = best[1]; m.uv_layers[0].data.foreach_set('uv', U[ix].astype('f4').ravel()); print('UV の裏返り', k0, '→', int((f()*s0 <= 0).sum()))
def flips():
    u = rd(); o_ = {}
    for p in m.polygons:
        q = u[p.loop_start:p.loop_start+p.loop_total]; c = [(q[i]-q[0])[0]*(q[i+1]-q[0])[1]-(q[i]-q[0])[1]*(q[i+1]-q[0])[0] for i in range(1, len(q)-1)]
        if min(c) <= 0: o_[names[part[p.index]]] = o_.get(names[part[p.index]], 0)+1
    return o_
fl_ = flips(); fl_.pop('face', None); print('最小伸びで裏返りが残った部位', fl_)
for nm in ['face']+list(fl_):
    hu = arap(nm)
    for p in m.polygons:
        if part[p.index] == names.index(nm):
            for li in p.loop_indices: m.uv_layers[0].data[li].uv = hu[(p.index, m.loops[li].vertex_index)]
em('EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); em('OBJECT'); untangle()
uv = rd(); lt = np.array([p.loop_total for p in m.polygons]); ls = np.array([p.loop_start for p in m.polygons]); lp = np.repeat(part, lt)
SC = dict(face=1.9, nape=1.05, lid=1.2, nostril=.9, earinL=1.2, earinR=1.2, earoutL=1.1, earoutR=1.1, flegL=1.25, flegR=1.25, hlegL=1.12, hlegR=1.12, mouth=.62, tail=.85, torso=.92)
for i, nm in enumerate(names): uv[lp == i] *= SC[nm]
m.uv_layers[0].data.foreach_set('uv', uv.astype('f4').ravel())
em('EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.pack_islands(rotate=True, rotate_method='ANY', scale=True, margin_method='FRACTION', margin=.002, shape_method='CONCAVE'); em('OBJECT'); uv = rd()
# ============================================================ 検査：範囲・伸び・重なり
lv = np.array([l.vertex_index for l in m.loops]); A3 = np.array([p.area for p in m.polygons]); T2 = [(s, s+i, s+i+1, k) for k, (s, n) in enumerate(zip(ls, lt)) for i in range(1, n-1)]; T2 = np.array(T2); a, b, c = uv[T2[:, 0]], uv[T2[:, 1]], uv[T2[:, 2]]; sa = ((b-a)[:, 0]*(c-a)[:, 1]-(b-a)[:, 1]*(c-a)[:, 0])/2; A2 = np.bincount(T2[:, 3], np.abs(sa), len(lt)); print('UV の範囲', uv.min(0).round(4), uv.max(0).round(4), '裏返った三角', int((sa < 0).sum()), '面積 0 に近い', int((np.abs(sa) < 1e-10).sum()), '使用率 %.3f' % A2.sum())
pa, pb, pc = [co[lv[T2[:, j]]] for j in range(3)]; e1, e2 = pb-pa, pc-pa; l1 = np.linalg.norm(e1, axis=1); xh = e1/l1[:, None]; x2 = (e2*xh).sum(1); y2 = np.linalg.norm(e2-x2[:, None]*xh, axis=1); M1 = np.stack([(b-a)/l1[:, None], ((c-a)-(b-a)*(x2/l1)[:, None])/np.maximum(y2, 1e-9)[:, None]], -1); sv = np.linalg.svd(M1, compute_uv=False); an = sv[:, 0]/np.maximum(sv[:, 1], 1e-9); ar = np.sqrt(sv[:, 0]*sv[:, 1])
for i, nm in enumerate(names): k = part[T2[:, 3]] == i; print('  %-8s 1mm(作業)あたり %.2f px@4K  伸びの比 中央 %.2f 95%% %.2f  密度の幅 p5/p95 %.2f %.2f' % (nm, np.median(ar[k])*4.096, np.median(an[k]), np.percentile(an[k], 95), np.percentile(ar[k], 5)/np.median(ar[k]), np.percentile(ar[k], 95)/np.median(ar[k])))
S_ = 3072                                                             # 画素の中心を含む三角形の数を数える（2 以上なら重なり）
def raster():
    cnt = np.zeros((S_, S_), 'u1'); own = np.full((S_, S_), -1, 'i4'); hit = set()
    for t_, q in enumerate(uv[T2[:, :3]]*S_):
        x0, y0 = np.floor(q.min(0)).astype(int); x1, y1 = np.ceil(q.max(0)).astype(int); X, Y = np.meshgrid(np.arange(x0, x1)+.5, np.arange(y0, y1)+.5); w = [(q[(i+1) % 3, 0]-q[i, 0])*(Y-q[i, 1])-(q[(i+1) % 3, 1]-q[i, 1])*(X-q[i, 0]) for i in range(3)]; ins = (np.minimum(np.minimum(*w[:2]), w[2]) > 0) | (np.maximum(np.maximum(*w[:2]), w[2]) < 0); cnt[y0:y1, x0:x1] += ins.astype('u1'); ow = own[y0:y1, x0:x1]
        k_ = ow[ins & (ow >= 0)]
        if len(k_): hit |= set(k_.tolist()) | {t_}
        ow[ins] = t_
    return int((cnt > 1).sum()), int((cnt > 0).sum()), sorted(hit)
key = {}; ix = np.array([key.setdefault((lv[l], round(float(uv[l, 0]), 6), round(float(uv[l, 1]), 6)), len(key)) for l in range(len(lv))]); ed = np.unique(np.sort(np.array([(ix[s+i], ix[s+(i+1) % k]) for s, k in zip(ls, lt) for i in range(k)]), 1), axis=0); dg = np.bincount(ed.ravel(), minlength=len(key))[:, None]
for rnd in range(6):                                                  # 切れ目の両岸が少し重なった所は、その三角形だけを内側へ縮めて離す
    ov, tot, hit = raster(); print('重なった画素', ov, '/', tot, '三角', len(hit), [(names[part[T2[t, 3]]], np.round(co[lv[T2[t, 0]]]*1e3).astype(int).tolist()) for t in hit[:4]])
    if ov == 0: break
    U = np.zeros((len(key), 2)); U[ix] = uv; act = np.zeros(len(key), bool); act[ix[T2[hit, :3]]] = True
    for _ in range(4): s_ = np.zeros_like(U); np.add.at(s_, ed[:, 0], U[ed[:, 1]]); np.add.at(s_, ed[:, 1], U[ed[:, 0]]); U = np.where(act[:, None], U*.7+s_/dg*.3, U)
    uv = U[ix]; m.uv_layers[0].data.foreach_set('uv', uv.astype('f4').ravel())
m['uv_overlap_px'] = ov
bpy.context.preferences.filepaths.save_version = 0; bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(dst), compress=True); print('saved', dst)
