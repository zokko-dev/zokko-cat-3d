"""30_face.py の続き（同じ名前空間で実行される）。眼球・角膜・涙の縁・歯・歯ぐき・舌・爪・ひげ。UV もここで付ける。
目の UV（eye.*）: 中心からの距離で 瞳孔の奥 0–.17 / 虹彩 .17–.40（.17=瞳孔の縁, .40=外周）/ 白目 .40–.50。角度はそのまま。虹彩の UV は瞳孔の開き具合に付いて動く。
小物の UV: 歯 [0,.5]x[0,.5]、爪 [.5,1]x[0,.5]、舌 [0,.5]x[.5,1]、歯ぐき [.5,1]x[.5,.9]、ひげ [.5,1]x[.9,1]。u=まわり, v=根元→先。"""
def setuv(o, UV):
    l = o.data.uv_layers.new(name='UVMap'); l.data.foreach_set('uv', np.asarray(UV, 'f4').ravel())
def tomat(o, n): o.data.materials.append(bpy.data.materials.get(n) or bpy.data.materials.new(n))
def grid(rows, uvs=None, closed=True):
    """同じ数の点の列 → 四角形。戻り: 頂点, 面, 面の角ごとの UV"""
    n = len(rows[0]); vv = [p for r in rows for p in r]; ff, uu = [], []
    for k in range(len(rows)-1):
        for i in range(n if closed else n-1):
            j = (i+1) % n; ff.append((k*n+i, k*n+j, (k+1)*n+j, (k+1)*n+i))
            if uvs is not None: uu += [uvs(k, i), uvs(k, i+1), uvs(k+1, i+1), uvs(k+1, i)]
    return vv, ff, uu
def zipf(b, n): return [(b+i, b+i+1, b+n-2-i, b+n-1-i) for i in range(n//2-1)]      # 偶数の輪を四角形で閉じる
# ============================================================ 眼球
NS = 64; PH = np.arange(NS)*2*np.pi/NS; CS = np.stack([np.cos(PH), np.sin(PH)], 1); thL = math.asin(IRIS_R/EYE_R); zL = EYE_R*math.cos(thL); Ro = IRIS_R*.985; zi = lambda r: zL-.0004-.0011*H*(1-(np.minimum(r, Ro)/Ro)**2)       # 虹彩は中心ほど奥へくぼむ
def pup(k):
    """瞳孔の縁。k=0 細い縦長（上下がとがる）、k=1 大きく丸い"""
    a = .00095*H+(.0123*H-.00095*H)*k; b = .0112*H+(.0123-.0112)*H*k; return np.stack([a*CS[:, 0]*np.abs(CS[:, 0])**(.35*(1-k)), b*CS[:, 1]], 1)
def eye_rows(k):
    R_, tag, rho = [], [], []
    for th, w in ((128, .5), (112, .485), (97, .47), (84, .455), (73, .44), (65, .427), (59.5, .414), (math.degrees(thL), .402)): t = math.radians(th); R_.append(np.c_[CS*EYE_R*math.sin(t), np.full(NS, EYE_R*math.cos(t))]); tag.append(0); rho.append(w)
    E = pup(k)
    for t in (1., .93, .83, .70, .56, .42, .29, .18, .09, .03, 0.): q = E+(CS*Ro-E)*t; r = np.linalg.norm(q, axis=1); R_.append(np.c_[q, zi(r)+(-.00012*H if t == 0 else 0)]); tag.append(1); rho.append(.17+.23*t)
    q = E*1.004; R_.append(np.c_[q, zi(np.linalg.norm(q, axis=1))-.0007*H]); tag.append(2); rho.append(.155)                                 # 縁の厚み
    for r, dz, w in ((.0136, .0022, .13), (.0128, .0058, .10), (.0085, .0084, .06), (.0030, .0092, .02)): R_.append(np.c_[CS*r*H, np.full(NS, zL-.0004-.0011*H-dz*H+(.0010*H if r > .013 else 0))]); tag.append(2); rho.append(w)
    return R_, tag, rho
def cornea_rows():
    o = []; bul = lambda r: .0009*H*(1-ss(0, .0130*H, r))
    for th in (62, 57, 51, 44, 37, 30, 23, 16, 9, 3): t = math.radians(th); r = (EYE_R+.00006)*math.sin(t); o.append(np.c_[CS*r, np.full(NS, (EYE_R+.00006)*math.cos(t)+bul(r))])
    return o
def place(P_, s): P_ = np.asarray(P_, float); return (EYE_C+EYE_U*P_[:, :1]+EYE_V*P_[:, 1:2]+EYE_AX*P_[:, 2:3])*[s, 1, 1]
for s, nm in ((1, 'L'), (-1, 'R')):
    R_, tag, rho = eye_rows(0.); R1, _, _ = eye_rows(1.); uvf = lambda k, i: (.5+rho[k]*math.cos(2*math.pi*i/NS)*s, .5+rho[k]*math.sin(2*math.pi*i/NS)); vv, ff, uu = grid(R_, uvf); nb_ = len(ff); cap = zipf((len(R_)-1)*NS, NS); ff += cap
    for q in cap: uu += [uvf(len(R_)-1, i-(len(R_)-1)*NS) for i in q]
    if s < 0: ff = [q[::-1] for q in ff]; uu = [u for i in range(0, len(uu), 4) for u in uu[i:i+4][::-1]]
    o = mesh_obj('eye.'+nm, place(vv, s), ff); tomat(o, 'CatEye'); setuv(o, uu); pt = [max(tag[k], tag[k+1]) if tag[k] else 0 for k in range(len(R_)-1) for _ in range(NS)]+[2]*len(cap); o.data.attributes.new('part', 'INT', 'FACE').data.foreach_set('value', pt)      # 0 白目 1 虹彩 2 瞳孔の奥
    o.shape_key_add(name='Basis', from_mix=False); kb = o.shape_key_add(name='pupil_dilate', from_mix=False); kb.slider_min, kb.slider_max = 0, 1; kb.data.foreach_set('co', place(np.vstack(R1), s).astype('f4').ravel()); kb.value = .34
    C_ = cornea_rows(); vv, ff, _ = grid(C_); ff += zipf((len(C_)-1)*NS, NS); ff = [q[::-1] for q in ff] if s < 0 else ff; o = mesh_obj('cornea.'+nm, place(vv, s), ff); tomat(o, 'CatCornea'); k_ = .5/(EYE_R*1.02); setuv(o, [(.5+vv[i][0]*k_*s, .5+vv[i][1]*k_) for q in ff for i in q])
    bl = lambda u: .0009*H*(1-ss(0, .0130*H, np.linalg.norm(u)))      # 涙の縁：まぶたの縁から眼球へ、へこんだ細い帯
    T_ = [[(u[0], u[1], math.sqrt(max((EYE_R+h_+(bl(u) if c_ else 0))**2-u@u, 0))) for u in rim_pts(d_)] for d_, h_, c_ in ((-.00014, .00072, 0), (-.00045, .00034, 1), (-.00085, .00016, 1), (-.00125, .00008, 1))]
    vv, ff, uu = grid(T_, lambda k, i: (i/n, k/3)); 
    if s < 0: ff = [q[::-1] for q in ff]; uu = [u for i in range(0, len(uu), 4) for u in uu[i:i+4][::-1]]
    o = mesh_obj('tearline.'+nm, place([p for r in T_ for p in r], s), ff); tomat(o, 'CatTear'); setuv(o, uu)
# ============================================================ 歯・爪・ひげ：断面を連ねた形
def loft(path, ra, rb, side, seg, cell, tip=True):
    """path に沿って、side 方向の半径 ra・直交方向の半径 rb の楕円を連ねる。cell=(u0,v0,u1,v1)"""
    path = np.asarray(path, float); m_ = len(path); rows = []
    for i, p in enumerate(path): t = nrm(path[min(i+1, m_-1)]-path[max(i-1, 0)]); a = nrm(np.asarray(side, float)-t*(np.asarray(side, float)@t)); b = np.cross(t, a); rows.append([p+a*math.cos(c)*ra[i]+b*math.sin(c)*rb[i] for c in 2*np.pi*np.arange(seg)/seg])
    uv = lambda k, i: (cell[0]+(cell[2]-cell[0])*i/seg, cell[1]+(cell[3]-cell[1])*k/(m_-1)); vv, ff, uu = grid(rows, uv)
    if tip: z_ = zipf((m_-1)*seg, seg); ff += z_; uu += [uv(m_-1, i-(m_-1)*seg) for q in z_ for i in q]
    return vv, ff, uu
def blade(c, along, L_, W_, up_, cusps, cell, seg=14, lv=(0, .30, .58, .82, 1.)):
    """奥歯：前後に長い刃。cusps=[(前後の位置 -1..1, 高さ m, 幅)]"""
    a = nrm(along); w = nrm(np.cross(up_, a)); rows = []
    for t in lv:
        r = []
        for g in 2*np.pi*(np.arange(seg)+.5)/seg:
            x, y = math.cos(g), math.sin(g); h = max(max(hc*(1-abs(x-xc)/wc) for xc, hc, wc in cusps), .16*max(q[1] for q in cusps)); r.append(c+a*L_/2*x*(1-.10*t)+w*W_*y*(1-t**1.35*.94)*(1+.25*math.sin(math.pi*min(t*1.6, 1)))+up_*h*t)
        rows.append(r)
    uv = lambda k, i: (cell[0]+(cell[2]-cell[0])*i/seg, cell[1]+(cell[3]-cell[1])*lv[k]); vv, ff, uu = grid(rows, uv); b = (len(lv)-1)*seg; q0 = seg//2-1; z_ = [tuple(b+(j % seg) for j in q) for q in [(i, i+1, seg-2-i, seg-1-i) for i in range(seg//2-1)]]; ff += z_; uu += [uv(len(lv)-1, i-b) for q in z_ for i in q]; return vv, ff, uu
def flip(p): return [np.asarray(q)*[-1, 1, 1] for q in p[0]], [q[::-1] for q in p[1]], [u for i in range(0, len(p[2]), 4) for u in p[2][i:i+4][::-1]]
def join(name, parts, mat):
    V_, F_, U_, g = [], [], [], {}
    for lab_, (vv, ff, uu) in parts: b = len(V_); V_ += list(vv); F_ += [tuple(i+b for i in q) for q in ff]; U_ += uu; g.setdefault(lab_, []).extend(range(b, len(V_)))
    o = mesh_obj(name, V_, F_); setuv(o, U_); tomat(o, mat); bm = bmesh.new(); bm.from_mesh(o.data)
    seen = set()                                                      # 島ごとに外向きへそろえる
    for f in bm.faces:
        if f in seen: continue
        st = [f]; isl = []; seen.add(f)
        while st:
            x = st.pop(); isl.append(x)
            for e_ in x.edges:
                for y in e_.link_faces:
                    if y not in seen: seen.add(y); st.append(y)
        c = np.mean([x.calc_center_median()[:] for x in isl], 0)
        if sum(np.dot(np.array(x.calc_center_median())-c, x.normal)*x.calc_area() for x in isl) < 0: bmesh.ops.reverse_faces(bm, faces=isl)
    bm.to_mesh(o.data); bm.free()
    for lab_, ix in g.items(): o.vertex_groups.new(name=lab_).add(ix, 1., 'REPLACE')
    return o
both = lambda lab_, p: [(lab_, p), (lab_, flip(p))]
CT, CC, CW = (0, 0, .5, .5), (.5, 0, 1, .5), (.5, .9, 1, 1); UPz = np.array([0, 0, 1.]); K_ = H; W3 = lambda *p: h2w(np.array(p, float)); teeth = []; TK = .64                # 口元を縦に詰めた分だけ歯も短く
def cone(x, y, z, dn, L_, r, back, lab_, out=0., flat=.82, m_=7, seg=10):
    tt = np.linspace(0, 1, m_); p0 = W3(x, y, z)-UPz*dn*.0012; path = [p0+np.array([out*L_*t, back*L_*t**1.8, dn*L_*t])*K_ for t in tt]; rr = r*K_*np.sqrt(np.clip(1-tt**1.7, .012, 1)); teeth.extend(both(lab_, loft(path, rr*flat, rr, (1, 0, 0), seg, CT)))
cone(.0112, -.4838, .4850, -1, .0150*TK, .0021, .16, 'head', .02); cone(.0092, -.4868, .4790, 1, .0118*TK, .0019, .10, 'jaw', .10)                       # 犬歯
for k, (x, r) in enumerate(((.0011, .00100), (.0033, .00108), (.0057, .00135))): y = -.4896+.0006*k*k; teeth += both('head', loft([W3(x, y, .4875)+np.array([0, .0006*t, -t])*(.0052+.0005*k)*TK*K_ for t in (0, .4, .75, 1)], np.array([1, 1.05, .95, .55])*r*K_, np.array([1, .95, .6, .25])*r*K_, (1, 0, 0), 8, CT))      # 切歯 上 6
for k, (x, r) in enumerate(((.0009, .00080), (.0027, .00088), (.0046, .00100))): y = -.4893+.0005*k*k; teeth += both('jaw', loft([W3(x, y, .4795)+np.array([0, -.0004*t, t])*.0045*TK*K_ for t in (0, .4, .75, 1)], np.array([1, 1.05, .95, .55])*r*K_, np.array([1, .95, .6, .25])*r*K_, (1, 0, 0), 8, CT))        # 切歯 下 6
for x, y, z, L_, w_, cu in ((.0138, -.4760, .4852, .0036, .0010, [(0, .0018, 1.3)]), (.0160, -.4683, .4852, .0104, .0017, [(-.05, .0064, .75), (.62, .0026, .5), (-.75, .0016, .5)]), (.0190, -.4562, .4852, .0140, .0021, [(-.12, .0086, .62), (.55, .0056, .62), (-.78, .0030, .45)])): d_ = nrm([.24, 1., 0]); teeth += both('head', blade(W3(x, y, z), d_, L_*K_, w_*K_, -UPz, [(a, h*TK*K_+.001, w) for a, h, w in cu], CT))
for x, y, z, L_, w_, cu in ((.0138, -.4722, .4768, .0082, .0014, [(-.05, .0050, .75), (.65, .0020, .5), (-.7, .0014, .5)]), (.0156, -.4628, .4768, .0092, .0016, [(-.05, .0062, .72), (.62, .0030, .5), (-.72, .0020, .5)]), (.0174, -.4520, .4768, .0108, .0018, [(-.45, .0060, .75), (.45, .0068, .75)])): d_ = nrm([.22, 1., 0]); teeth += both('jaw', blade(W3(x, y, z), d_, L_*K_, w_*K_, UPz, [(a, h*TK*K_+.001, w) for a, h, w in cu], CT))
join('teeth', teeth, 'CatTeeth')
# ---- 歯ぐき：歯列に沿う低い土手（上下とも左右一続き）
def gum(P_, dz, wid, hgt, sg):
    P_ = np.array(P_); P_ = np.vstack([P_[::-1]*[-1, 1, 1], P_[1:]]); t = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P_, axis=0), axis=1))]); u = np.linspace(0, t[-1], 35); Q = np.stack([np.interp(u, t, P_[:, i]) for i in range(3)], 1)
    for _ in range(3): Q[1:-1] = Q[1:-1]*.5+(Q[2:]+Q[:-2])*.25
    rows = []
    for i, p in enumerate(Q): d_ = nrm(Q[min(i+1, 34)]-Q[max(i-1, 0)]); w = np.cross(UPz, d_); e_ = min(1, .35+min(i, 34-i)/3); rows.append([W3(*p)+(w*math.cos(c)*wid*e_+UPz*(math.sin(c)*hgt*e_*(1 if math.sin(c)*sg > 0 else 1.)))*K_ for c in 2*np.pi*np.arange(12)/12])
    vv, ff, uu = grid(rows, lambda k, i: (.5+.5*k/34, .5+.4*i/12)); a = zipf(0, 12); b = zipf(34*12, 12); ff += a+b; uu += [(.5, .5+.4*i/12) for q in a for i in q]+[(1., .5+.4*(i-34*12)/12) for q in b for i in q]; return vv, ff, uu
gu = gum([(0, -.4893, .4882), (.0060, -.4884, .4880), (.0112, -.4840, .4877), (.0138, -.4760, .4876), (.0157, -.4683, .4876), (.0180, -.4562, .4876), (.0194, -.4490, .4878)], 0, .0027, .0030, -1); gl = gum([(0, -.4890, .4768), (.0050, -.4884, .4766), (.0092, -.4862, .4762), (.0122, -.4790, .4756), (.0138, -.4715, .4760), (.0153, -.4625, .4764), (.0168, -.4510, .4770), (.0174, -.4460, .4774)], 0, .0024, .0024, 1); join('gums', [('head', gu), ('jaw', gl)], 'CatGum')
# ---- 舌：まん中の溝、先は薄く丸い
rows = []; nl, na = 20, 18
for i in range(nl+1):
    t = i/nl; y = -.4405-.0445*t; w = .0086*(1+.10*math.sin(math.pi*t))*(1-.22*t*t)*math.sqrt(max(1-max(0, (t-.60)/.404)**2, .006)); th_ = .0030*(1-.45*t); z = .4793+.0016*math.sin(t*2.7)-.0010*t; r_ = []
    for c in 2*np.pi*(np.arange(na)+.5)/na: x = w*math.cos(c); s_ = math.sin(c); r_.append(W3(0, y, z)+np.array([x, 0, (np.sign(s_)*abs(s_)**.75*th_-(.0011*math.exp(-(x/.0016)**2)*(1-ss(.86, 1., t)) if s_ > 0 else 0))])*K_)
    rows.append(r_)
vv, ff, uu = grid(rows, lambda k, i: (.5*i/na, .5+.5*k/nl)); a, b = zipf(0, na), zipf(nl*na, na); ff += a+b; uu += [(.5*i/na, .5) for q in a for i in q]+[(.5*(i-nl*na)/na, 1.) for q in b for i in q]; join('tongue', [('jaw', (vv, ff, uu))], 'CatTongue')
# ---- 爪：横に平たい鉤形。先は lm の引っ込んだ位置、根元は指の中
cl_ = []
for nm_, root, tp, L_ in CLAWS:
    dew = nm_.endswith('f0'); d_ = nrm(tp-root); up_ = np.array([-.1, -.8, .6]) if dew else UPz; up_ = nrm(up_-d_*(up_@d_)); th_ = math.radians(78); R_ = L_/th_; tt = np.linspace(0, 1, 10); an_ = -th_/2+th_*tt; x_ = R_*(np.sin(an_)-math.sin(th_/2)); y_ = R_*(np.cos(an_)-math.cos(th_/2)); path = [tp+d_*x+up_*y for x, y in zip(x_, y_)]; r = (.0017 if nm_[5] == 'f' and not dew else .0015)*np.clip(1-tt**1.7, .012, 1)**.8; sd_ = nrm(np.cross(d_, up_)); p = loft(path, r*.54, r, sd_, 10, CC); cl_ += [(nm_+'.L', p), (nm_+'.R', flip(p))]
join('claws', cl_, 'CatClaw')
# ---- ひげ：根元は皮膚の中、先細り、ゆるく後ろと下へ反る。長さと角度は左右で少し違う
BT = BVHTree.FromPolygons([tuple(q) for q in PP], FF); wh = []
def whisk(p, d_, L_, r, droop, back, m_=11):
    for s in (1, -1):
        q = np.array(BT.find_nearest(Vector(np.array(p)*[s, 1, 1]))[0]); dd = nrm(np.array(d_)+rng.normal(0, .045, 3)); l = L_*rng.uniform(.90, 1.08); dr = droop*rng.uniform(.6, 1.4); path = [q-dd*[s, 1, 1]*.0016]
        for k in range(m_): t = (k+1)/m_; e_ = nrm(dd+np.array([0, back*t*t, -dr*t*t])); path.append(path[-1]+e_*[s, 1, 1]*l/m_)
        rr = r*np.clip(1-(np.arange(m_+1)/m_)**1.25, .10, 1); wh.append(('head', loft(path, rr, rr, (0, .3, 1), 6, CW)))
for r_, k, p, d_, L_, rad in WHISKERS: whisk(p, d_, L_, rad, (.10, .20, .30, .38)[r_], .22)
for k, p, d_, L_, rad in BROW_WHISKERS: whisk(p, d_, L_, rad, .10, .45)
join('whiskers', wh, 'CatWhisker')
# ============================================================ 検査：閉じた口で歯や舌が皮膚から出ていないか、まぶたが眼球に触れているか
for nm_ in ('teeth', 'gums', 'tongue', 'claws'):
    q = np.array([v.co[:] for v in bpy.data.objects[nm_].data.vertices]); T3 = SKIN if nm_ != 'claws' else BT; o_ = []
    for p in q: h = T3.find_nearest(Vector(p)); o_.append(float((p-np.array(h[0]))@np.array(h[1])))
    o_ = np.array(o_); print(f'{nm_}: 皮膚の外に出た点 {int((o_ > 0).sum())}/{len(o_)}  いちばん浅い所 {o_.max()*1e3:.2f} mm', [np.round(p*1e3, 1).tolist() for p in q[o_ > 0][:3]])
