"""顔と部品の確認用の絵（仮の材質。毛は無し）。目つき・まぶた・口・爪・瞳孔を見る。
blender -b --factory-startup X.blend --python qa/face_proof.py -- 出力フォルダ 見る所,.. [px] [samples] [pupil=.34] [pose=名前]
材質は確認用の仮。毛色や質感の正は 60_coat.py / 61_maps.py。"""
import sys, os; HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'scripts'))
from lm import *; import bpy; from mathutils import Vector
av = sys.argv[sys.argv.index('--')+1:]; out, vs = av[:2]; pos = [a for a in av[2:] if '=' not in a]; kw = dict(a.split('=') for a in av[2:] if '=' in a); px = int(pos[0]) if pos else 700; sm = int(pos[1]) if len(pos) > 1 else 48; os.makedirs(out, exist_ok=True); sc = bpy.context.scene
E = EYE_C+EYE_AX*EYE_R; HC = h2w([0, -.43, .527]); MO = h2w([.006, -.470, .478]); FE = (0, -1, 0)
VIEWS = dict(front=(HC, (0, -1, .02), .215, 1., 100), q=(HC, (.64, -.77, .08), .215, 1., 100), side=(HC, (1, -.02, .02), .215, 1., 100), eye=(E, EYE_AX+np.array([.0, 0, .02]), .052, 1.35, 120), eyeq=(E, (.75, -.65, .12), .052, 1.35, 120), eyein=(E-EYE_U*.013*H if False else E-EYE_U*.013, EYE_AX+EYE_U*-.45, .024, 1.35, 120), both=((0, E[1], E[2]), (0, -1, .02), .085, 1.9, 120), eyelow=(E, EYE_AX+np.array([0, 0, -.7]), .052, 1.35, 120), eyetop=(E, EYE_AX+np.array([0, 0, .8]), .052, 1.35, 120),
 mouth=(MO, (.62, -.78, -.10), .125, 1., 90), mouthf=(MO*[0, 1, 1], (0, -1, .05), .125, 1., 90), mouthup=(MO*[0, 1, 1]+[0, .01, .012], (.10, -.80, -.60), .115, 1., 90), mouthdn=(MO*[0, 1, 1]+[0, .01, -.012], (.10, -.80, .60), .115, 1., 90), nose=(NOSE, (.25, -.95, -.10), .045, 1.2, 100), nose2=(NOSE+[0,.004,-.004], (.05, -.80, .60), .040, 1.2, 100), chin=(h2w([.0, -.480, .474]), (.35, -.85, -.42), .075, 1.2, 100), corner=(MOUTH_CORNER, (.80, -.60, .05), .035, 1.2, 100), claws=((PAD_F[0], -.362, .018), (.62, -.76, .22), .075, 1.2, 90), clawsh=((PAD_H[0], .080, .018), (.62, -.76, .22), .075, 1.2, 90))
# ============================================================ 仮の材質
def nodes(n):
    m = bpy.data.materials.get(n) or bpy.data.materials.new(n); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); o = t.nodes.new('ShaderNodeOutputMaterial'); b = t.nodes.new('ShaderNodeBsdfPrincipled'); t.links.new(b.outputs[0], o.inputs[0]); return m, t, b, o
def N(t, ty, op=None, **k):
    n = t.nodes.new(ty)
    if op: n.operation = op
    for a, v in k.items(): setattr(n, a, v)
    return n
def math_(t, op, *a, clamp=False):
    n = N(t, 'ShaderNodeMath', op); n.use_clamp = clamp
    for i, v in enumerate(a): t.links.new(v, n.inputs[i]) if hasattr(v, 'links') else setattr(n.inputs[i], 'default_value', v)
    return n.outputs[0]
def ramp(t, f, st):
    n = N(t, 'ShaderNodeValToRGB'); t.links.new(f, n.inputs[0]); e = n.color_ramp.elements
    while len(e) < len(st): e.new(.5)
    for x, (p, c) in zip(e, st): x.position = p; x.color = (*c, 1)
    return n.outputs[0]
m, t, b, o = nodes('CatEye'); uv = N(t, 'ShaderNodeUVMap').outputs[0]; s = N(t, 'ShaderNodeVectorMath', 'SUBTRACT'); t.links.new(uv, s.inputs[0]); s.inputs[1].default_value = (.5, .5, 0); L = N(t, 'ShaderNodeVectorMath', 'LENGTH'); t.links.new(s.outputs[0], L.inputs[0]); rho = L.outputs['Value']; nz = N(t, 'ShaderNodeVectorMath', 'NORMALIZE'); t.links.new(s.outputs[0], nz.inputs[0])
def fib(f, r, d):
    v = N(t, 'ShaderNodeVectorMath', 'SCALE'); t.links.new(nz.outputs[0], v.inputs[0]); v.inputs['Scale'].default_value = f; c = N(t, 'ShaderNodeCombineXYZ'); t.links.new(math_(t, 'MULTIPLY', rho, r), c.inputs[2]); a = N(t, 'ShaderNodeVectorMath', 'ADD'); t.links.new(v.outputs[0], a.inputs[0]); t.links.new(c.outputs[0], a.inputs[1]); n = N(t, 'ShaderNodeTexNoise'); t.links.new(a.outputs[0], n.inputs[0]); n.inputs['Scale'].default_value = 1; n.inputs['Detail'].default_value = d; return n.outputs[0]
f1, f2 = fib(22, 14, 3), fib(6, 22, 2); g = math_(t, 'ADD', rho, math_(t, 'MULTIPLY', math_(t, 'SUBTRACT', f2, .5), .07)); base = ramp(t, g, [(.165, (.30, .22, .035)), (.20, (.52, .36, .055)), (.27, (.60, .33, .040)), (.345, (.44, .19, .020)), (.385, (.12, .045, .010)), (.400, (.030, .015, .008)), (.408, (.16, .10, .07)), (.47, (.62, .52, .46))])
k = math_(t, 'ADD', .42, math_(t, 'MULTIPLY', f1, 1.16)); mx = N(t, 'ShaderNodeMix', data_type='RGBA', blend_type='MULTIPLY'); mx.inputs[0].default_value = 1; t.links.new(base, mx.inputs[6]); gr = N(t, 'ShaderNodeCombineColor'); [t.links.new(k, gr.inputs[i]) for i in range(3)]; t.links.new(gr.outputs[0], mx.inputs[7])
pu = math_(t, 'GREATER_THAN', rho, .164); m2 = N(t, 'ShaderNodeMix', data_type='RGBA'); t.links.new(pu, m2.inputs[0]); m2.inputs[6].default_value = (.0008, .0008, .0008, 1); t.links.new(mx.outputs[2], m2.inputs[7]); t.links.new(m2.outputs[2], b.inputs['Base Color']); b.inputs['Roughness'].default_value = .55; t.links.new(math_(t, 'MULTIPLY', pu, .15), b.inputs['Specular IOR Level']); bp = N(t, 'ShaderNodeBump'); bp.inputs['Strength'].default_value = .25; bp.inputs['Distance'].default_value = .0006; t.links.new(f1, bp.inputs['Height']); t.links.new(bp.outputs[0], b.inputs['Normal'])
def clear_(n, rough, spec=1.):
    m, t, b, o = nodes(n); t.nodes.remove(b); tr = N(t, 'ShaderNodeBsdfTransparent'); gl = N(t, 'ShaderNodeBsdfGlossy'); gl.inputs['Roughness'].default_value = rough; fr = N(t, 'ShaderNodeFresnel'); fr.inputs[0].default_value = 1.376; mx = N(t, 'ShaderNodeMixShader'); t.links.new(math_(t, 'MULTIPLY', fr.outputs[0], spec), mx.inputs[0]); t.links.new(tr.outputs[0], mx.inputs[1]); t.links.new(gl.outputs[0], mx.inputs[2]); t.links.new(mx.outputs[0], o.inputs[0])
clear_('CatCornea', .015); clear_('CatTear', .04, 1.6)
def plain(n, c, r, sss=0., spec=.5):
    m, t, b, o = nodes(n); b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = r; b.inputs['Subsurface Weight'].default_value = sss; b.inputs['Subsurface Radius'].default_value = (.004, .0015, .0008); b.inputs['Subsurface Scale'].default_value = 1.; b.inputs['Specular IOR Level'].default_value = spec
plain('CatMouth', (.50, .19, .17), .35, .2); plain('CatTeeth', (.80, .74, .60), .28, .1); plain('CatGum', (.55, .20, .18), .30, .2); plain('CatTongue', (.60, .24, .23), .45, .2); plain('CatClaw', (.62, .52, .42), .30, .1); plain('CatWhisker', (.80, .78, .74), .4)
bo = bpy.data.objects['body']; me = bo.data; nv = len(me.vertices); q = np.empty(nv*3); me.vertices.foreach_get('co', q); q = q.reshape(-1, 3); zn = np.array([d.value for d in me.attributes['zone'].data]); mg = np.array([d.value for d in me.attributes['mg'].data]); ab = np.abs(q*[1, 0, 0])+q*[0, 1, 1]      # 仮の色：茶＋口元の白＋鼻＋目のふち
col = np.tile([.30, .215, .145], (nv, 1)); p = w2h(ab); wh = np.maximum(ss(.0265, .0195, np.linalg.norm((p-[.0115, -.4830, .4840])/[1.05, 1., .85], axis=1)), ss(.486, .470, p[:, 2])*ss(-.415, -.445, p[:, 1])); st = .5+.5*np.sin(p[:, 0]*520+3*np.sin(p[:, 2]*90)); fo = ss(.562, .580, p[:, 2])*ss(-.405, -.425, p[:, 1])*ss(.036, .028, p[:, 0]); col = col*(1-.55*fo*st)[:, None]; col = col*(1-wh[:, None])+np.array([.66, .61, .55])*wh[:, None]; nm_ = nose_mask(q)[:, None]; col = col*(1-nm_)+np.array([.42, .17, .13])*nm_
d_ = np.where(np.linalg.norm(ab-EYE_C, axis=1) < EYE_R*2, lid_d(eye_uv(ab)), 1.); dk = ss(.0030, .0004, d_)[:, None]; hl = (ss(.0115, .0065, d_)*ss(.0025, .0050, d_))[:, None]*.45; col = col*(1-hl)+np.array([.52, .44, .34])*hl; col = col*(1-dk)+np.array([.045, .028, .022])*dk; col[zn == 3] = (.055, .032, .028); ei = ear_inner(q)[:, None]*(ear_w(q)[:, None] > .2); col = col*(1-ei)+np.array([.50, .30, .24])*ei
ca = me.color_attributes.new('proof', 'FLOAT_COLOR', 'POINT'); ca.data.foreach_set('color', np.c_[col, np.ones(nv)].astype('f4').ravel()); m, t, b, o = nodes('CatSkin'); a = N(t, 'ShaderNodeVertexColor'); a.layer_name = 'proof'; t.links.new(a.outputs[0], b.inputs['Base Color']); b.inputs['Roughness'].default_value = .62; b.inputs['Specular IOR Level'].default_value = .25; nt = N(t, 'ShaderNodeTexNoise'); nt.inputs['Scale'].default_value = 900; bp = N(t, 'ShaderNodeBump'); bp.inputs['Strength'].default_value = .12; bp.inputs['Distance'].default_value = .0008; t.links.new(nt.outputs[0], bp.inputs['Height']); t.links.new(bp.outputs[0], b.inputs['Normal'])
# ============================================================ 状態と光
for s_ in 'LR':
    o = bpy.data.objects['eye.'+s_]; kb = o.data.shape_keys.key_blocks['pupil_dilate']; kb.driver_remove('value'); kb.value = float(kw.get('pupil', .34)); bpy.data.objects['cornea.'+s_].visible_shadow = False; bpy.data.objects['tearline.'+s_].visible_shadow = False
if 'exec' in kw: exec(open(kw['exec']).read())
for o in bpy.data.objects:
    if o.name.startswith('fur_') or o.type == 'ARMATURE': o.hide_render = True
sc.render.engine = 'CYCLES'; sc.cycles.samples = sm; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 6; sc.cycles.transparent_max_bounces = 12
try: pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'METAL'; pr.get_devices(); [setattr(x, 'use', True) for x in pr.devices]; sc.cycles.device = 'GPU'
except Exception as e: print(e)
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; t = w.node_tree; bg = t.nodes['Background']; tc = N(t, 'ShaderNodeTexCoord'); sx = N(t, 'ShaderNodeSeparateXYZ'); t.links.new(tc.outputs['Generated'], sx.inputs[0]); c = ramp(t, math_(t, 'ADD', math_(t, 'MULTIPLY', sx.outputs[2], .5), .5), [(0, (.13, .11, .09)), (.47, (.22, .20, .18)), (.53, (.50, .55, .60)), (1, (.42, .55, .80))]); t.links.new(c, bg.inputs[0]); bg.inputs[1].default_value = .75
def area(loc, tgt, size, e, col=(1, 1, 1)):
    l = bpy.data.lights.new('a', 'AREA'); l.energy = e; l.size = size; l.color = col; o = bpy.data.objects.new('a', l); o.location = loc; o.rotation_euler = (Vector(loc)-Vector(tgt)).to_track_quat('Z', 'Y').to_euler(); sc.collection.objects.link(o)
area((.55, -1.15, 1.05), HC, .35, 16, (1, .95, .88)); area((-.9, -.7, .6), HC, .8, 5, (.85, .92, 1)); area((.3, .7, 1.0), HC, .5, 10)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.clip_start = .005; sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'
for n in vs.split(','):
    tg, dr, h, asp, lens = VIEWS[n]; tg = Vector(tg); dr = Vector(dr).normalized(); cam.data.lens = lens; cam.data.sensor_width = 36; dist = h*max(asp, 1)*lens/36; cam.location = tg+dr*dist; cam.rotation_euler = dr.to_track_quat('Z', 'Y').to_euler(); sc.render.resolution_x, sc.render.resolution_y = int(px*asp), px; sc.render.filepath = os.path.join(out, kw.get('tag', '')+n+'.png'); bpy.ops.render.render(write_still=True)
