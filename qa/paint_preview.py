"""絵画調の見本。体・毛束・目の「色・法線・位置・影」を Cycles で別々に描き、陰影の式 shade() を numpy で掛けて仕上げる。
shade() はブラウザ版（TSL）と UE の材質へそのまま書き写すための手本。写実版のファイルは読むだけで、.blend は保存しない。
描く:   blender -b build/80_cat.blend --python qa/paint_preview.py -- 出力フォルダ [名前=動き:コマ:視点:幅[:見る骨]] ... [--px 900] [--tex textures/paint] [--tufts build/64_tufts.npz] [--keep]
陰影だけやり直す（--keep で残した .npz から）:  uv run --with numpy --with pillow python qa/paint_preview.py 出力フォルダ
視点は side sideR front back q qR qb qbR top low face* 。名前を省くと、立ち（横・斜め前・正面・後ろ）・顔・座りの 6 枚"""
import sys, os, json, math, glob, numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
ss = lambda a, b, x: (lambda t: t*t*(3-2*t))(np.clip((x-a)/(b-a), 0, 1)); dot = lambda a, b: (a*b).sum(-1, keepdims=True); unit = lambda a: a/np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-9); mix = lambda a, b, w: a+(b-a)*w
to_lin = lambda c: np.where(c <= .04045, c/12.92, ((np.maximum(c, 0)+.055)/1.055)**2.4); to_srgb = lambda c: np.where(c <= .0031308, c*12.92, 1.055*np.maximum(c, 1e-9)**(1/2.4)-.055)

# ============================================================ 陰影の値（作業は全部リニア）
STYLE = dict(
    head=1.07, eye=1.08,                                              # 骨の拡大: head ／ eye_* lid_up_* lid_lo_*（head に重ねる）
    key=(1.00, .955, .87), shade=(.44, .42, .56), sky=(.86, .93, 1.10), bounce=(1.05, .93, .80),       # 主光の色 ／ 陰の色（掛け算）／ 上からの環境 ／ 床の照り返し
    band=((-.10, .16), (.42, .70)), lift=.17,                         # 段: 陰→中 と 中→明 の境目（N・L）, 明の段で足す明るさ
    shadow=(.25, .75), ao=.55,                                        # 落ちる影の境目をならす範囲, 遮蔽の効き
    rim=(.50, .74), rim_col=(1.00, .92, .76), rim_k=.85, rim_shade=.45,   # 縁取り: 1-N・V の範囲, 色, 強さ, 陰の側での残り
    sat=1.10)                                                         # 陰の彩度
def shade(b, L, cam, st=STYLE):
    """b: 画素ごとの alb(リニア), nrm, pos, mat(番号), t(毛束=根元0→先1 ／ 体=粗さ), rough, tao(テクスチャの遮蔽), key(影 0-1), sky(空の見え方 0-1), eyec(目の中心)"""
    N, P, m = b['nrm'], b['pos'], b['mat'][..., None]; wet = (np.abs(m-1) < .3)&(b['t'][..., None] < .36); V = unit(cam-P); L = unit(np.array(L)); nl, nv = dot(N, L), np.clip(dot(N, V), 0, 1); up = N[..., 2:3]*.5+.5; is_ = lambda i: np.abs(m-i) < .3
    alb = b['alb']; t = b['t'][..., None]; tuft = is_(2); alb = np.where(tuft, alb*mix(.92, 1.12, ss(.15, 1., t)), alb)                        # 毛束: 根元を濃く、先を明るく
    ao = np.clip(b['sky'][..., None], 0, 1)*b['tao'][..., None]; S = ss(*st['shadow'], b['key'][..., None])
    k1 = ss(*st['band'][0], nl)*S; k2 = ss(*st['band'][1], nl)*S                                        # 2 本の境目で 3 段（陰・中・明）。境目はやわらかい
    amb = mix(np.array(st['bounce']), np.array(st['sky']), up)*np.array(st['shade'])*mix(1-st['ao'], 1, ao)
    lum = dot(alb, np.array([.2126, .7152, .0722])); cool = np.clip(lum+(alb-lum)*st['sat'], 0, None)     # 陰は沈めるだけでなく、少し鮮やかに
    c = cool*amb*(1-k1)+alb*np.array(st['key'])*(k1*(.92+.08*ao)+st['lift']*k2)
    F = ss(*st['rim'], 1-nv); back = ss(-.35, .55, dot(N, unit(np.array([-L[0], -L[1], .55])))); r = F*back*mix(st['rim_shade'], 1, ao)*st['rim_k']; c = c+np.where(m > .5, r*np.array(st['rim_col'])*(alb*.80+.16), 0)
    H = unit(V+L); sp = ss(.93, .975, dot(N, H))*S; c = c+np.where(wet, sp*.34, 0)          # 鼻: 大きめの光の面
    # ---- 目: 平らに塗った虹彩に、カメラの左上からの光点を 1 つ、右下に弱い照り返しを 1 つ
    eye = is_(3); oc = cam-b['eyec']; dv = -V; bq = dot(oc, dv); er = b['eyer'][..., None]; E = unit(oc+dv*(-bq-np.sqrt(np.maximum(bq*bq-dot(oc, oc)+er*er, 0)))); R = 2*dot(E, V)*E-V; right = unit(np.cross(-V, np.array([0, 0, 1.]))); upv = np.cross(right, -V); c1 = unit(V*.86-right*.30+upv*.42); c2 = unit(V*.88+right*.32-upv*.36)
    ey = alb*mix(np.array(st['shade'])*1.25, np.array(st['key']), mix(.55, 1, k1))*mix(.55, 1, ss(.15, .75, b['sky'][..., None])); ey = mix(ey, np.ones(3)*.98, ss(.955, .972, dot(R, c1))); ey = ey+ss(.965, .985, dot(R, c2))*.20*np.array([1, .9, .7])
    return np.where(eye, ey, c)
def finish(b, L, cam, ss_=2):
    c = shade(b, L, cam); fl = b['mat'][..., None] < .5; sky = b['mat'][..., None] < -.5; S = b['key'][..., None]; ao = b['sky'][..., None]; g = np.array([.50, .52, .49]); c = np.where(fl, g*(np.array(STYLE['key'])*ss(.1, .9, S)*.92+np.array(STYLE['shade'])*(1-ss(.1, .9, S)))*mix(.45, 1, np.clip(ao, 0, 1)), c)
    h, w = sky.shape[:2]; gy = np.linspace(0, 1, h)[:, None, None]; c = np.where(sky, mix(np.array([.46, .60, .72]), np.array([.66, .72, .72]), gy), c)
    c = c[:h//ss_*ss_, :w//ss_*ss_].reshape(h//ss_, ss_, w//ss_, ss_, 3).mean((1, 3)); c = np.where(c > .8, .8+.2*np.tanh((c-.8)/.2*.8), c); return (np.clip(to_srgb(c), 0, 1)*255+.5).astype('u1')
def sheet(ims, cols, path):
    from PIL import Image
    h, w = ims[0].shape[:2]; ims += [np.full_like(ims[0], 255)]*(-len(ims) % cols); Image.fromarray(np.concatenate([np.concatenate(ims[i:i+cols], 1) for i in range(0, len(ims), cols)])).save(path)

if __name__ == '__main__' and '--' not in sys.argv:
    from PIL import Image; d = sys.argv[1]; o = []; cols = int(sys.argv[2]) if len(sys.argv) > 2 else 3
    for p in sorted(glob.glob(d+'/*.npz'), key=os.path.getmtime): z = dict(np.load(p)); im = finish({k: v.astype('f4') if v.dtype == np.float16 else v for k, v in z.items() if v.ndim > 1}, z['L'], z['cam'], int(z['ss'])); Image.fromarray(im).save(p[:-4]+'.png'); o.append(im)
    sheet(o, cols, d+'/_sheet.png'); sys.exit()

# ============================================================ ここから Blender
import bpy, tempfile, OpenImageIO as oiio; from mathutils import Vector
av = sys.argv[sys.argv.index('--')+1:]; opt = dict(px='900', tex=ROOT+'/textures/paint', tufts=ROOT+'/build/64_tufts.npz', ss='2', spp='16', keep=''); JOB = []; i = 1; OUT = os.path.abspath(av[0]); os.makedirs(OUT, exist_ok=True)
while i < len(av):
    if av[i] == '--keep': opt['keep'] = '1'; i += 1
    elif av[i][:2] == '--': opt[av[i][2:]] = av[i+1]; i += 2
    else: n_, q = av[i].split('='); JOB.append((n_, q.split(':'))); i += 1
JOB = JOB or [(a, b.split(':')) for a, b in (('1_stand_side', 'Idle:1:side:1.32'), ('2_stand_q', 'Idle:1:q:.98'), ('3_stand_front', 'Idle:1:front:.94'), ('4_stand_back', 'Idle:1:qb:1.05'), ('5_face', 'Idle:1:faceQ:.30:head'), ('6_sit', 'Sit:1:q:1.0'))]
SS = int(opt['ss']); px = int(opt['px'])*SS; D = bpy.data; sc = bpy.context.scene; vl = bpy.context.view_layer; rig = D.objects['CatRig']; body = D.objects['body']; TX = os.path.abspath(opt['tex'])+'/T_KijiP_'
for x in D.objects:
    if x.type in ('LIGHT', 'CAMERA', 'ARMATURE') or x.name.startswith(('WGT', 'cornea', 'tearline')): x.hide_render = True
# ---- 毛束を体と同じ骨と補正で動く面にする（組み込みの手本）
if os.path.exists(opt['tufts']):
    z = np.load(opt['tufts']); me = D.meshes.new('tufts'); me.from_pydata(z['v'].tolist(), [], z['f'].tolist()); me.shade_smooth(); to = D.objects.new('tufts', me); sc.collection.objects.link(to); me.normals_split_custom_set_from_vertices(z['n'].tolist())
    me.uv_layers.new(name='UVMap').data.foreach_set('uv', z['uv'][z['f'].ravel()].astype('f4').ravel()); me.uv_layers.new(name='UVB').data.foreach_set('uv', z['uvb'][z['f'].ravel()].astype('f4').ravel()); me.attributes.new('t', 'FLOAT', 'POINT').data.foreach_set('value', z['t']); nm = [str(x) for x in z['bones']]; gs = [to.vertex_groups.new(name=x) for x in nm]
    for a, w in zip(z['bi'].T, z['bw'].T):
        for b_ in np.unique(a):
            for j in np.nonzero((a == b_)&(w > 1e-4))[0]: gs[b_].add([int(j)], float(w[j]), 'ADD')
    to.shape_key_add(name='Basis')
    for k, dd in zip(z['keys'], z['D']):
        if str(k) in body.data.shape_keys.key_blocks and np.abs(dd).max() > 2e-5: to.shape_key_add(name=str(k)).data.foreach_set('co', (z['v']+dd).astype('f4').ravel())
    to.visible_shadow = False; mo = to.modifiers.new('a', 'ARMATURE'); mo.object = rig; mo.use_deform_preserve_volume = body.modifiers[0].use_deform_preserve_volume; body_kb = body.data.shape_keys.key_blocks
else: to = None
# ---- 材質: 陰影は付けず、色・法線・番号だけを AOV に書く
sc.render.engine = 'CYCLES'; pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'METAL'; pr.get_devices(); [setattr(q, 'use', q.type == 'METAL') for q in pr.devices]; sc.cycles.device = 'GPU'; sc.cycles.use_denoising = False; sc.cycles.pixel_filter_type = 'BOX'; sc.cycles.filter_width = 1.; sc.render.use_persistent_data = True; sc.view_settings.view_transform = 'Standard'
for a in ('alb', 'nrm', 'geo', 'inf'): x = vl.aovs.add(); x.name = a; x.type = 'COLOR'
vl.use_pass_position = True
def img(nm, cs): I = D.images.load(TX+nm+'.png', check_existing=True); I.colorspace_settings.name = cs; return I
def material(nm, mid, col=None, tex=None, nmap=False, tattr=False, ori=None):
    """inf = (番号/10, 毛束の t または体の粗さ, 遮蔽)"""
    m = D.materials.new(nm); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); A = lambda k, **kw: (lambda n: ([setattr(n, a, b) for a, b in kw.items()], n)[1])(nt.nodes.new('ShaderNode'+k)); K = nt.links.new; out = A('OutputMaterial'); em = A('Emission'); K(em.outputs[0], out.inputs[0]); ao = {k: A('OutputAOV', aov_name=k) for k in ('alb', 'nrm', 'geo', 'inf')}; g = A('NewGeometry')
    if tattr:                                                          # 毛束: 根元は真下の体の塗り(uvb)、先は束の色(uv)
        q, q2, u1, u2, at, mr, mx = A('TexImage'), A('TexImage'), A('UVMap', uv_map='UVMap'), A('UVMap', uv_map='UVB'), A('Attribute', attribute_name='t'), A('MapRange', interpolation_type='SMOOTHSTEP'), A('Mix', data_type='RGBA'); q.image = q2.image = img(tex, 'sRGB'); K(u1.outputs[0], q.inputs[0]); K(u2.outputs[0], q2.inputs[0]); K(at.outputs['Fac'], mr.inputs[0]); mr.inputs[1].default_value = .45; mr.inputs[2].default_value = .95; K(mr.outputs[0], mx.inputs[0]); K(q2.outputs[0], mx.inputs[6]); K(q.outputs[0], mx.inputs[7]); K(mx.outputs[2], ao['alb'].inputs[0])
    elif tex: q = A('TexImage'); q.image = img(tex, 'sRGB'); K(q.outputs[0], ao['alb'].inputs[0])
    else: ao['alb'].inputs[0].default_value = (*col, 1)
    s = A('VectorMath', operation='SCALE'); e = A('Math', operation='MULTIPLY_ADD'); K(g.outputs['Backfacing'], e.inputs[0]); e.inputs[1].default_value = -2; e.inputs[2].default_value = 1; K(g.outputs['Normal'], s.inputs[0]); K(e.outputs[0], s.inputs['Scale']); K(s.outputs[0], ao['geo'].inputs[0])      # 裏から見ても法線は表のまま
    if nmap: q = A('TexImage'); q.image = img('Normal', 'Non-Color'); w = A('NormalMap'); w.uv_map = 'UVMap'; K(q.outputs[0], w.inputs['Color']); K(w.outputs[0], ao['nrm'].inputs[0])
    else: K(s.outputs[0], ao['nrm'].inputs[0])
    c = A('CombineColor'); c.inputs[0].default_value = mid/10; K(c.outputs[0], ao['inf'].inputs[0])
    if tattr: q = A('Attribute', attribute_name='t'); K(q.outputs['Fac'], c.inputs[1])
    if ori: q = A('TexImage'); q.image = img('ORM', 'Non-Color'); w = A('SeparateColor'); K(q.outputs[0], w.inputs[0]); K(w.outputs[0], c.inputs[2]); K(w.outputs[1], c.inputs[1])
    else: c.inputs[2].default_value = 1.
    return m
def put(o, m): o.data.materials.clear(); o.data.materials.append(m); o.data.polygons.foreach_set('material_index', np.zeros(len(o.data.polygons), 'i4'))
put(body, material('p_body', 1, tex='BaseColor', nmap=True, ori=True))
if to: put(to, material('p_tuft', 2, tex='BaseColor', tattr=True))
for s in 'LR': put(D.objects['eye.'+s], material('p_eye'+s, 3 if s == 'L' else 3.2, tex='Eye'))
for a, c, i in (('whiskers', (.93, .90, .84), 4), ('claws', (.72, .60, .50), 5), ('teeth', (.86, .82, .72), 5), ('gums', (.45, .18, .18), 6), ('tongue', (.62, .26, .27), 6)): put(D.objects[a], material('p_'+a, i, col=c))
g = D.meshes.new('fl'); g.from_pydata([(-9, -9, 0), (9, -9, 0), (9, 9, 0), (-9, 9, 0)], [], [(0, 1, 2, 3)]); fl = D.objects.new('floor_', g); sc.collection.objects.link(fl); put(fl, material('p_floor', 0, col=(.5, .5, .5)))
white = D.materials.new('white'); white.use_nodes = True; nt = white.node_tree; nt.nodes.clear(); b_ = nt.nodes.new('ShaderNodeBsdfDiffuse'); b_.inputs[0].default_value = (1, 1, 1, 1); o_ = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(b_.outputs[0], o_.inputs[0])
w = D.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes.clear(); bg = w.node_tree.nodes.new('ShaderNodeBackground'); ow = w.node_tree.nodes.new('ShaderNodeOutputWorld'); w.node_tree.links.new(bg.outputs[0], ow.inputs[0]); bg.inputs[0].default_value = (1, 1, 1, 1)
L_ = D.lights.new('sun', 'SUN'); L_.energy = math.pi; L_.angle = math.radians(5); sun = D.objects.new('sun', L_); sc.collection.objects.link(sun); [vl.lightgroups.add(name=q) for q in ('key', 'sky')]; sun.lightgroup = 'key'; w.lightgroup = 'sky'
sc.cycles.max_bounces = 0; sc.cycles.diffuse_bounces = 0; cd = D.cameras.new('c'); cam = D.objects.new('c', cd); sc.collection.objects.link(cam); sc.camera = cam; cd.lens = 85; cd.clip_start = .01; sc.render.resolution_x = px; sc.render.resolution_y = int(px*.8)//SS*SS
work = tempfile.TemporaryDirectory()
tmp = os.path.join(work.name, 'a.exr'); sc.render.filepath = tmp
q = sc.render.image_settings; (setattr(q, 'media_type', 'MULTI_LAYER_IMAGE') if hasattr(q, 'media_type') else None); q.file_format = 'OPEN_EXR_MULTILAYER'; q.color_depth = '32'
def render(spp, override):
    vl.material_override = white if override else None; sc.cycles.samples = spp; bpy.ops.render.render(write_still=True); I = oiio.ImageInput.open(tmp); o = {}; k = 0
    while I.seek_subimage(k, 0):
        s = I.spec(); a = np.asarray(I.read_image('float')).reshape(s.height, s.width, s.nchannels)
        for c, n_ in enumerate(s.channelnames): o[n_.split('.', 1)[1] if n_.startswith('ViewLayer.') else (s.getattribute('name') or '')+'.'+n_] = a[..., c]
        k += 1
    I.close(); f = lambda q, ch: np.stack([next(v for kk, v in o.items() if kk.endswith(f'{q}.{c}')) for c in ch], -1); return f, list(o)
VIEW = dict(side=(1, 0, .12), sideR=(-1, 0, .12), front=(0, -1, .16), back=(0, 1, .40), q=(.75, -1, .32), qR=(-.75, -1, .32), qb=(.8, 1, .45), qbR=(-.8, 1, .45), top=(.001, 0, 1), low=(1, -.35, .02), faceQ=(.62, -1, .10), faceF=(0, -1, .04), faceS=(1, -.05, .05)); done = []; RE = json.load(open(ROOT+'/build/rig_meta.json'))['eye_r']*STYLE['head']*STYLE['eye']*1.06
for nm, t in JOB:
    a = D.actions[t[0]]; rig.animation_data_create(); rig.animation_data.action = a; rig.animation_data.action_slot = a.slots[0]; sc.frame_set(int(t[1])); B = rig.pose.bones
    B['head'].scale = (STYLE['head'],)*3; [setattr(B[f'{x}_{s}'], 'scale', (STYLE['eye'],)*3) for s in 'lr' for x in ('eye', 'lid_up', 'lid_lo')]
    if to: [setattr(k, 'value', body_kb[k.name].value) for k in to.data.shape_keys.key_blocks[1:]]
    vl.update(); sp = float(t[3]); d = Vector(VIEW[t[2]]).normalized()
    if len(t) > 4: M = B[t[4]].matrix; c = M@Vector((0, .055, 0)); d = (M.to_3x3()@rig.data.bones[t[4]].matrix_local.to_3x3().inverted())@d if t[2][:4] == 'face' else d
    else: c = (B['pelvis'].matrix.translation+B['head'].matrix.translation)/2; c.z = max(.16, c.z*.72)
    c = rig.matrix_world@c; cam.location = c+d*(sp*85/36); cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler(); rgt = Vector((-d.y, d.x, 0)).normalized(); fw = Vector((-d.x, -d.y, 0)).normalized(); l = (-rgt*.62-fw*.72+Vector((0, 0, 1.05))).normalized()      # 主光はカメラの左上
    if '--lightR' in av: l = Vector((-l.x, l.y, l.z))
    sun.rotation_euler = l.to_track_quat('Z', 'Y').to_euler(); vl.update(); f, ks = render(1, False); g_ = {k: f(k, 'RGB') for k in ('alb', 'nrm', 'geo', 'inf')}; pos = f('Position', 'XYZ'); f2, k2 = render(int(opt['spp']), True); key, sky = [f2(f'Combined_{x}', 'RGB').mean(-1) for x in ('key', 'sky')]
    geo = unit(g_['geo']); nl = (geo*np.array(l)).sum(-1); S = np.where(nl > .06, np.clip(key/np.maximum(nl, .06), 0, 1), 1.); hit = np.abs(pos).sum(-1) > 1e-6; mat = np.where(hit, np.round(g_['inf'][..., 0]*10, 1), -1); ec = np.zeros(pos.shape)
    for s, mid in (('l', 3), ('r', 3.2)): ec[np.abs(mat-mid) < .05] = rig.matrix_world@B['eye_'+s].matrix.translation
    b = dict(alb=g_['alb'], nrm=unit(g_['nrm']), pos=pos, mat=mat, t=g_['inf'][..., 1], tao=g_['inf'][..., 2], key=S, sky=sky, eyec=ec, eyer=np.where((mat > 2.9)&(mat < 3.3), RE, 1.)); im = finish(b, l, np.array(cam.location), SS); done.append(im)
    I = oiio.ImageOutput.create(f'{OUT}/{nm}.png'); I.open(f'{OUT}/{nm}.png', oiio.ImageSpec(im.shape[1], im.shape[0], 3, 'uint8')); I.write_image(im); I.close()
    if opt['keep']: np.savez(f'{OUT}/{nm}.npz', L=np.array(l), cam=np.array(cam.location), ss=SS, **{k: v.astype('f4' if k in ('pos', 'eyec', 'nrm') else 'f2') for k, v in b.items()})
    print('描いた', nm, im.shape, flush=True)
