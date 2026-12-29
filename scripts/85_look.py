"""材質の割り当てと、毛（ストランド）を体に固定する仕上げ。材質の名前は UE の M_Kiji_* と対応する。
blender -b IN.blend --python scripts/85_look.py -- OUT.blend [build/70_groom.npz|-]"""
import bpy, sys, os; H = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, H); import numpy as np, lm
out, *rest = sys.argv[sys.argv.index('--')+1:]; fur = (rest+[H+'/../build/70_groom.npz'])[0]; D = bpy.data; TX = os.path.abspath(H+'/../textures')+'/'; get = lambda n: D.objects.get(n)
def mat(name):
    m = D.materials.get(name) or D.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); o = nt.nodes.new('ShaderNodeOutputMaterial'); return m, nt, o
def N(nt, kind, **k): n = nt.nodes.new('ShaderNode'+kind); [setattr(n, a, b) for a, b in k.items()]; return n
def tex(nt, f, cs='sRGB'):
    n = N(nt, 'TexImage'); p = TX+f'T_Kiji_{f}.png'; im = D.images.get(f'T_Kiji_{f}.png') or D.images.load(p); im.colorspace_settings.name = cs; im.filepath = p; n.image = im; return n
def bump(nt, b, scale, k, rough=.5):
    c = N(nt, 'TexCoord'); n = N(nt, 'TexNoise'); n.inputs['Scale'].default_value = scale; n.inputs['Detail'].default_value = 3; q = N(nt, 'Bump'); q.inputs['Strength'].default_value = k; q.inputs['Distance'].default_value = .0006; nt.links.new(c.outputs['Object'], n.inputs['Vector']); nt.links.new(n.outputs[0], q.inputs['Height']); nt.links.new(q.outputs[0], b.inputs['Normal'])
def pbr(name, color=None, rough=.5, sss=0., coat=0., noise=None, spec=.5, rad=(.006, .0025, .0015)):
    m, nt, o = mat(name); b = N(nt, 'BsdfPrincipled'); nt.links.new(b.outputs[0], o.inputs[0]); b.inputs['Roughness'].default_value = rough; b.inputs['Subsurface Weight'].default_value = sss; b.inputs['Subsurface Radius'].default_value = rad; b.inputs['Subsurface Scale'].default_value = 1.; b.inputs['Coat Weight'].default_value = coat; b.inputs['Coat Roughness'].default_value = .12; b.inputs['Specular IOR Level'].default_value = spec
    if color is None: nt.links.new(tex(nt, 'BaseColor').outputs[0], b.inputs['Base Color'])
    else: b.inputs['Base Color'].default_value = (*color, 1)
    if noise: bump(nt, b, *noise)
    return m, nt, o, b
def water(name, ior, tint=1.):
    """透明な水の膜・角膜。影の光線だけは素通しにして、中の虹彩に光を届ける"""
    m, nt, o = mat(name); g = N(nt, 'BsdfGlass'); g.inputs['IOR'].default_value = ior; g.inputs['Roughness'].default_value = 0.; t = N(nt, 'BsdfTransparent'); x = N(nt, 'MixShader'); l = N(nt, 'LightPath'); k = N(nt, 'Math', operation='MAXIMUM'); nt.links.new(l.outputs['Is Shadow Ray'], k.inputs[0]); nt.links.new(l.outputs['Is Diffuse Ray'], k.inputs[1]); nt.links.new(k.outputs[0], x.inputs[0]); nt.links.new(g.outputs[0], x.inputs[1]); nt.links.new(t.outputs[0], x.inputs[2]); nt.links.new(x.outputs[0], o.inputs[0]); return m
# ---- 皮膚: 耳の薄い所だけ裏からの光を通す
m, nt, o, b = pbr('skin', rough=.7, sss=.25, spec=.3); orm, mk, nr = tex(nt, 'ORM', 'Non-Color'), tex(nt, 'Mask', 'Non-Color'), tex(nt, 'Normal', 'Non-Color'); s1, s2, nm = N(nt, 'SeparateColor'), N(nt, 'SeparateColor'), N(nt, 'NormalMap'); L = nt.links.new; L(orm.outputs[0], s1.inputs[0]); L(mk.outputs[0], s2.inputs[0]); L(s1.outputs[1], b.inputs['Roughness']); L(s2.outputs[0], b.inputs['Subsurface Weight']); L(nr.outputs[0], nm.inputs['Color']); L(nm.outputs[0], b.inputs['Normal'])
t = N(nt, 'BsdfTranslucent'); t.inputs[0].default_value = (.80, .26, .15, 1); x = N(nt, 'MixShader'); k = N(nt, 'Math', operation='MULTIPLY'); k.inputs[1].default_value = .42; L(s2.outputs[1], k.inputs[0]); L(k.outputs[0], x.inputs[0]); L(b.outputs[0], x.inputs[1]); L(t.outputs[0], x.inputs[2]); L(x.outputs[0], o.inputs[0])
pbr('nose', rough=.42, sss=.35, coat=.35, noise=(900, .55)); pbr('pad', rough=.60, sss=.30, noise=(700, .7)); pbr('mouth', rough=.30, sss=.4, coat=.5, noise=(260, .3))
pbr('gums', (.42, .15, .14), .28, .4, .6, (260, .25)); pbr('tongue', (.52, .20, .19), .38, .45, .35, (520, .9)); pbr('teeth', (.80, .75, .64), .22, .25, .3, None); pbr('claw', (.62, .50, .42), .26, .45, .2, None, rad=(.003, .002, .0012)); pbr('whisker', (.86, .84, .80), .32, 0., 0., None)
m, nt, o, b = pbr('eye', (1, 1, 1), .5, spec=.2); L = nt.links.new; L(tex(nt, 'Eye').outputs[0], b.inputs['Base Color']); q = N(nt, 'NormalMap'); L(tex(nt, 'Eye_Normal', 'Non-Color').outputs[0], q.inputs['Color']); L(q.outputs[0], b.inputs['Normal']); water('cornea', 1.376); water('tearline', 1.336)
def slots(o, names, idx=None):
    me = o.data; old = [s.name for s in me.materials if s]; me.materials.clear(); [me.materials.append(D.materials[n]) for n in names]; me.polygons.foreach_set('material_index', np.zeros(len(me.polygons), 'i4') if idx is None else idx.astype('i4')); return old
body = get('body'); me = body.data; n = len(me.polygons); a = np.empty(n*3); me.polygons.foreach_get('center', a); c = a.reshape(-1, 3).copy(); me.polygons.foreach_get('normal', a); nz = a.reshape(-1, 3)[:, 2]; mi = np.empty(n, 'i4'); me.polygons.foreach_get('material_index', mi); names = [s.name for s in me.materials]; mouth = np.isin(np.array(names)[mi], ['CatMouth', 'mouth'])
idx = np.where(mouth, 1, 0); idx[~mouth & (lm.nose_mask(c) > .5) & (c[:, 1] < lm.HEAD_W[1]-.10)] = 2; idx[~mouth & (lm.pad_mask(c) > .5) & (nz < .3) & (c[:, 2] < .075)] = 3; slots(body, ['skin', 'mouth', 'nose', 'pad'], idx); print('body の面', dict(zip(('skin', 'mouth', 'nose', 'pad'), np.bincount(idx, minlength=4))))
for o_, m_ in (('eye.L', 'eye'), ('eye.R', 'eye'), ('cornea.L', 'cornea'), ('cornea.R', 'cornea'), ('tearline.L', 'tearline'), ('tearline.R', 'tearline'), ('teeth', 'teeth'), ('gums', 'gums'), ('tongue', 'tongue'), ('claws', 'claw'), ('whiskers', 'whisker')):
    if get(o_): slots(get(o_), [m_])
    else: print('部品なし', o_)
# ---- 毛: 体の UV に根元を結び、体の変形についていく
if fur != '-':
    d = np.load(fur); [D.objects.remove(o) for o in list(D.objects) if o.type == 'CURVES' and o.name.startswith('fur')]; cu = D.hair_curves.new('fur_strands'); cn = d['counts']; cu.add_curves(cn.tolist()); cu.position_data.foreach_set('vector', d['P'].ravel()); (cu.attributes.get('radius') or cu.attributes.new('radius', 'FLOAT', 'POINT')).data.foreach_set('value', d['width']/2)
    cu.attributes.new('col', 'FLOAT_COLOR', 'POINT').data.foreach_set('color', np.c_[d['color'], np.ones(len(d['color']))].astype('f4').ravel()); cu.attributes.new('surface_uv_coordinate', 'FLOAT2', 'CURVE').data.foreach_set('vector', d['rootuv'].astype('f4').ravel()); cu.attributes.new('group', 'INT', 'CURVE').data.foreach_set('value', d['group']); cu.attributes.new('clump', 'INT', 'CURVE').data.foreach_set('value', d['clump'])
    o = D.objects.new('fur_strands', cu); body.users_collection[0].objects.link(o); cu.surface = body; cu.surface_uv_map = me.uv_layers[0].name; o.parent = body; ng = D.node_groups.new('毛を体に追従', 'GeometryNodeTree'); ng.interface.new_socket('Geometry', in_out='INPUT', socket_type='NodeSocketGeometry'); ng.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry'); i, q, e = ng.nodes.new('NodeGroupInput'), ng.nodes.new('GeometryNodeDeformCurvesOnSurface'), ng.nodes.new('NodeGroupOutput'); ng.links.new(i.outputs[0], q.inputs[0]); ng.links.new(q.outputs[0], e.inputs[0]); o.modifiers.new('追従', 'NODES').node_group = ng
    if not me.attributes.get('rest_position'): co = np.empty(len(me.vertices)*3, 'f4'); me.vertices.foreach_get('co', co); me.attributes.new('rest_position', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', co)
    m, nt, on = mat('hair'); b = N(nt, 'BsdfHairPrincipled'); b.model = 'CHIANG'; b.parametrization = 'COLOR'; q = N(nt, 'Attribute'); q.attribute_name = 'col'; nt.links.new(q.outputs['Color'], b.inputs['Color']); b.inputs['Roughness'].default_value = .38; b.inputs['Radial Roughness'].default_value = .55; b.inputs['Random Roughness'].default_value = .2; nt.links.new(b.outputs[0], on.inputs[0]); cu.materials.append(m); print('毛', len(cn), '本')
[D.materials.remove(x) for x in list(D.materials) if x.users == 0]; bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(out), relative_remap=True); print('保存', out)
