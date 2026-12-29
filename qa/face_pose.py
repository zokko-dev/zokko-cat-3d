"""face_proof.py の exec= から呼ぶ。50_rig.blend の骨を直接動かす。環境変数 POSE="blink=1 jaw=30 claws=1 tong=0 look=0,0" """
import json, os; from mathutils import Matrix
_P = dict(a.split('=') for a in os.environ.get('POSE', '').split()); rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE' and 'head' in o.data.bones and 'lid_up_l' in o.data.bones); rig.animation_data_clear(); L_ = json.load(open(os.path.join(os.path.dirname(bpy.data.filepath), 'rig_meta.json')))['lid_l']
if 'use_controls' in rig: rig['use_controls'] = 0
for pb in rig.pose.bones: [c.driver_remove('influence') if False else setattr(c, 'mute', True) for c in pb.constraints]
def rot(c, ax, d): c = Vector(c); return Matrix.Translation(c) @ Matrix.Rotation(math.radians(d), 4, Vector(ax)) @ Matrix.Translation(-c)
def put(b, M): rig.pose.bones[b].matrix = M @ rig.data.bones[b].matrix_local; bpy.context.view_layer.update()
bl = float(_P.get('blink', 0)); jw = float(_P.get('jaw', 0)); cl = float(_P.get('claws', 0)); lk = [float(x) for x in _P.get('look', '0,0').split(',')]; HB = rig.data.bones
for s, g in (('_l', 1), ('_r', -1)):
    ax = Vector(L_)*1; ax = Vector((ax[0], ax[1]*g, ax[2]*g)) if g < 0 else ax; c = Vector(EYE_C*[g, 1, 1])
    if bl: put('lid_up'+s, rot(c, ax, 54*bl)); put('lid_lo'+s, rot(c, ax, -21*bl))
    if jw: J = HB['jaw'].head_local; lc = HB['lip_corner'+s].head_local; q = rot(J, (1, 0, 0), jw*.36) @ lc; put('lip_corner'+s, Matrix.Translation(q-lc) @ rot(lc, (1, 0, 0), jw*.30))
    if cl:
        for i in range(5): D = Vector((0, -.0062, -.0012)) if i else Vector((-.0015*g, -.0035, -.0006)); b = f'fclaw_0{i}{s}'; put(b, Matrix.Translation(D*cl) @ rot(HB[b].head_local, (1, 0, 0), -10*cl))
        for i in range(1, 5): b = f'hclaw_0{i}{s}'; put(b, Matrix.Translation(Vector((0, -.0055, -.001))*cl) @ rot(HB[b].head_local, (1, 0, 0), -8*cl))
    if any(lk): put('eye'+s, rot(c, (0, 0, 1), lk[0]) @ rot(c, (1, 0, 0), lk[1]))
if jw: put('jaw', rot(HB['jaw'].head_local, (1, 0, 0), jw))
if jw and float(_P.get('tong', 0)): t = float(_P['tong']); put('tongue_01', rot(HB['jaw'].head_local, (1, 0, 0), jw) @ Matrix.Translation((0, -t, .002)))
