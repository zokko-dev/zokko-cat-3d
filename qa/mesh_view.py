"""網目の確認用。面の形そのまま（四角形）の線を重ねて描く。
blender -b --factory-startup [x.blend] --python qa/mesh_view.py -- 入力.npz|- 出力フォルダ 見る所,見る所 [px] [nowire]
見る所の位置は lm.py から決める（形が変わっても追従）。"""
import sys, os; HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(os.path.dirname(HERE), 'scripts'))
from lm import *; import bpy; from mathutils import Vector
src, out, vs = sys.argv[sys.argv.index('--')+1:][:3]; rest = sys.argv[sys.argv.index('--')+4:]; px = int(rest[0]) if rest else 600; wire = 'nowire' not in rest; os.makedirs(out, exist_ok=True)
E = EYE_C+EYE_AX*EYE_R; HC = h2w([0, -.43, .525]); MO = h2w([.012, -.470, .484])
VIEWS = dict(side=((0, .02, .33), (1, 0, .02), .74, 1.45), q=((0, -.02, .33), (.62, -.78, .16), .80, 1.), qb=((0, .03, .33), (.66, .75, .22), .80, 1.), belly=((0, -.02, .25), (.42, -.22, -.88), .60, 1.4),
 face=(HC, (0, -1, 0), .20, 1.), faceq=(HC, (.64, -.76, .10), .21, 1.), faces=(HC, (1, 0, 0), .21, 1.), eye=(E, EYE_AX, .056, 1.3), eyein=(E-EYE_U*.012, EYE_AX+EYE_U*-.3, .026, 1.3), mouth=(MO, (.45, -.88, -.22), .070, 1.3), mouthf=(h2w([0, -.49, .488]), (0, -1, -.12), .070, 1.3), nose=(NOSE, (.25, -.95, -.10), .036, 1.3),
 corner=(MOUTH_CORNER, (.80, -.60, .05), .022, 1.3), corner2=(MOUTH_CORNER, (.55, -.80, -.25), .022, 1.3), cant=(EYE_C+EYE_U*P0[0]+EYE_V*P0[1]+EYE_AX*.016, EYE_AX+EYE_U*-.1, .010, 1.3), cant2=(EYE_C+EYE_U*P0[0]+EYE_V*P0[1]+EYE_AX*.016, EYE_AX+EYE_U*.8+EYE_V*.6, .010, 1.3), nostip=(NOSE+[.011,.004,-.004], (.75,-.65,-.15), .016, 1.3), nostip2=(NOSE+[.007,.004,-.004], (-.2,-.95,-.25), .016, 1.3), ear=(EAR_MID, (.55, -.83, .1), .13, 1.), earb=(EAR_MID, (-.3, .9, .3), .13, 1.), fpaw=((PAD_F[0], -.35, .04), (.35, -.88, .3), .12, 1.), fpawb=((PAD_F[0], -.345, .01), (.1, -.35, -.93), .09, 1.), hpaw=((PAD_H[0], .095, .035), (.45, -.8, .35), .11, 1.), earlow=(EAR_BASE+EAR_S*.026-EAR_W*.012, (.95, .25, -.05), .055, 1.), earlow2=(EAR_BASE+EAR_S*.026-EAR_W*.012, (.55, .83, -.05), .055, 1.), elbow=((.06, -.28, .22), (1, -.1, 0), .22, 1.), knee=((.07, .09, .20), (1, 0, 0), .28, 1.))
sc = bpy.context.scene
if src != '-':
    clear(); d = np.load(src); o = mesh_obj('body', d['v'], [list(dict.fromkeys(q)) for q in d['f'].tolist()])
def mat(n, c, r=.75):
    m = bpy.data.materials.new(n); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = r; return m
clay, wm = mat('clay', (.62, .60, .57)), mat('wire', (.02, .03, .06)); obs = [o for o in bpy.data.objects if o.type == 'MESH' and not o.name.startswith(('fur_', 'cornea', 'tearline', 'whiskers'))]
if src != '-' or wire:
    for o in obs: o.data.materials.clear(); o.data.materials.append(clay)
if 'ring_eye' in bpy.data.objects['body'].data.attributes and wire:        # 同心の輪に色を付ける：目=青、口=橙、鼻孔=緑（濃淡で 1 列おき）
    me = bpy.data.objects['body'].data; col = np.tile([.62, .60, .57], (len(me.vertices), 1))
    for k, c in (('ring_eye', (.16, .38, .75)), ('ring_mouth', (.85, .42, .12)), ('ring_nostril', (.15, .55, .30))): a = np.array([d.value for d in me.attributes[k].data]); col[a > 0] = np.array(c)*np.where(a[a > 0] % 2, 1., .55)[:, None]+.10
    ca = me.color_attributes.new('ringcol', 'FLOAT_COLOR', 'POINT'); ca.data.foreach_set('color', np.c_[col, np.ones(len(col))].astype('f4').ravel()); rm = mat('ring', (1, 1, 1)); t = rm.node_tree; n = t.nodes.new('ShaderNodeVertexColor'); n.layer_name = 'ringcol'; t.links.new(n.outputs[0], t.nodes['Principled BSDF'].inputs[0]); me.materials.clear(); me.materials.append(rm)
if wire:
    o = bpy.data.objects['body']; w = o.copy(); w.data = o.data.copy(); w.name = 'wire'; sc.collection.objects.link(w); w.data.materials.clear(); w.data.materials.append(wm); md = w.modifiers.new('w', 'WIREFRAME'); md.use_relative_offset = False; md.use_even_offset = False
sc.render.engine = 'CYCLES'; sc.cycles.samples = 10; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 3
try: p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'METAL'; p.get_devices(); [setattr(x, 'use', True) for x in p.devices]; sc.cycles.device = 'GPU'
except Exception as e: print(e)
wd = bpy.data.worlds.new('w'); sc.world = wd; wd.use_nodes = True; wd.node_tree.nodes['Background'].inputs[0].default_value = (.55, .58, .62, 1); wd.node_tree.nodes['Background'].inputs[1].default_value = .7
su = bpy.data.objects.new('su', bpy.data.lights.new('su', 'SUN')); sc.collection.objects.link(su); su.data.energy = 2.6; su.data.angle = .2; cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.clip_start = .005; sc.view_settings.view_transform = 'AgX'
for n in vs.split(','):
    t, dr, h, asp = VIEWS[n]; t = Vector(t); dr = Vector(dr).normalized(); cam.data.type = 'ORTHO'; cam.data.ortho_scale = h*max(asp, 1); cam.location = t+dr*.9; cam.rotation_euler = (-dr).to_track_quat('-Z', 'Y').to_euler(); right = dr.cross(Vector((0, 0, 1))).normalized(); su.rotation_euler = (dr*1.-right*.6+Vector((0, 0, .8))).to_track_quat('Z', 'Y').to_euler()
    if wire: w.modifiers['w'].thickness = h*.0022
    sc.render.resolution_x, sc.render.resolution_y = int(px*asp), px; sc.render.filepath = os.path.join(out, n+'.png'); bpy.ops.render.render(write_still=True)
