"""Blender 5.3 → UE の FBX 書き出し。

作業空間（m・-Y 向き・左=+X）のデータそのものを cm 実寸・+X 向きへ変換してから書くので、
FBX のどの節点にも拡大縮小や回転が残らない。UE では既定の設定で原寸・+X 向き・root が最上位になる。
"""
import bpy, math, re
from mathutils import Matrix
from pathlib import Path

SCALE = .58                                              # 作業寸法 → 実寸
TO_CM = SCALE * 100
XF = Matrix.Scale(TO_CM, 4) @ Matrix.Rotation(math.pi / 2, 4, 'Z')   # -Y 向き → +X 向き


def to_unreal(rig, meshes, actions=()):
    """骨・メッシュ・アクションを実寸 cm / +X 向きに焼き込む（元の .blend には保存しない）"""
    sc = bpy.context.scene
    sc.unit_settings.system, sc.unit_settings.scale_length = 'METRIC', .01
    sc.render.fps, sc.render.fps_base = 60, 1.0
    for o in [rig, *meshes]:
        assert max(abs(a - b) for r, q in zip(o.matrix_world, Matrix.Identity(4)) for a, b in zip(r, q)) < 1e-6, (o.name, 'は変換を適用してから渡す')
    # 操作リグ・ドライバとの縁を切り、焼き込んだ動きだけにする
    for pb in rig.pose.bones:
        for c in list(pb.constraints): pb.constraints.remove(c)
    for d in [rig, rig.data, *[o.data.shape_keys for o in meshes if o.data.shape_keys]]:
        if d.animation_data:
            for f in list(d.animation_data.drivers): d.animation_data.drivers.remove(f)
    rig.data.pose_position = 'REST'
    rig.data.transform(XF)
    for d in {o.data for o in meshes}: d.transform(XF, shape_keys=True); d.update()
    rig.data.pose_position = 'POSE'
    # ポーズの位置キーは骨のローカル空間。拡大だけを掛ける（回転と拡大縮小のキーはそのまま使える）
    for a in actions:
        for fc in fcurves(a):
            if fc.data_path.endswith('.location'):
                n = len(fc.keyframe_points); v = [0.] * (2 * n); fc.keyframe_points.foreach_get('co', v)
                v[1::2] = [y * TO_CM for y in v[1::2]]; fc.keyframe_points.foreach_set('co', v)
                for h in ('handle_left', 'handle_right'):
                    fc.keyframe_points.foreach_get(h, v); v[1::2] = [y * TO_CM for y in v[1::2]]; fc.keyframe_points.foreach_set(h, v)
                fc.update()
    rig.name = rig.data.name = 'Armature'                # この名前だけは UE が節点を骨に数えない


def fcurves(a):
    return [fc for l in a.layers for s in l.strips for cb in s.channelbags for fc in cb.fcurves]


def _write(path, objs, **k):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.hide_set(False); o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    result = bpy.ops.export_scene.fbx(filepath=str(path), use_selection=True, global_scale=1, apply_unit_scale=True, apply_scale_options='FBX_SCALE_NONE',
        axis_forward='-Z', axis_up='Y', use_space_transform=True, bake_space_transform=False, add_leaf_bones=False, use_armature_deform_only=False,
        primary_bone_axis='Y', secondary_bone_axis='X', armature_nodetype='NULL', path_mode='STRIP', embed_textures=False, use_custom_props=False, **k)
    if 'FINISHED' not in result:
        raise RuntimeError(f'FBX を書き出せませんでした: {Path(path).name}')
    # Blender 5.3 は STRIP でも Original|ApplicationNativeFile に元の絶対パスを記録する。
    # FBX の各ノードのオフセットを保つため、この文字列の長さだけは変えない。
    source = bpy.data.filepath.encode('utf-8')
    if source:
        file = Path(path)
        data = file.read_bytes()
        field = b'S' + len(source).to_bytes(4, 'little')
        value = b'kijishiro.blend' if len(source) >= 15 else b''
        safe = data.replace(field + source, field + value.ljust(len(source), b' '))
        if source in safe:
            raise ValueError(f'FBX に元のパスが残っています: {file.name}')
        if safe != data:
            file.write_bytes(safe)


def mesh(path, rig, meshes):
    """骨メッシュ 1 段分。シェイプキーがモーフになるため、モディファイアは骨だけにしておく"""
    rig.animation_data_clear()
    for b in rig.pose.bones: b.matrix_basis.identity()
    for o in meshes:
        o.parent = rig; o.matrix_parent_inverse.identity()
        assert [m.type for m in o.modifiers] == ['ARMATURE'], (o.name, '骨以外のモディファイアが残っている')
        if o.data.shape_keys:
            for k in o.data.shape_keys.key_blocks[1:]: k.value = 0
    _write(path, [rig, *meshes], object_types={'ARMATURE', 'MESH'}, use_mesh_modifiers=False, mesh_smooth_type='FACE', use_tspace=True, use_triangles=True, bake_anim=False, colors_type='SRGB')     # 頂点色は 8bit。暗い毛色が潰れないよう sRGB で渡し、材質で戻す


def clip(path, rig, action):
    """1 クリップ 1 ファイル、60fps の全フレームを書く"""
    ad = rig.animation_data_create(); ad.action = action; ad.action_slot = action.slots[0]
    a, b = action.frame_range; sc = bpy.context.scene; sc.frame_start, sc.frame_end = int(a), int(round(b))
    _write(path, [rig], object_types={'ARMATURE'}, bake_anim=True, bake_anim_use_all_bones=True, bake_anim_use_nla_strips=False,
           bake_anim_use_all_actions=False, bake_anim_force_startend_keying=True, bake_anim_step=1, bake_anim_simplify_factor=0)


def correctives(cordef, pw, body):
    """scripts/cordef.py の式と、blink_fix のドライバ → kiji.json の correctives。C++ の FKijiFix と同じ意味"""
    out, full = [], {n: b[0][2] for n, b in cordef.SIDE}
    for name, bones, kind in cordef.items():
        f = dict(morph=name, bones=[[b, [v if a == x else 0. for a in 'XYZ']] for b, x, v in bones], power=round(float(pw.get(kind, 1.5)), 4))
        if kind in dict(cordef.COMBO): f.update(product=True, power=1.)     # 骨ごとの割合の積
        if kind in cordef.PAIR: f.update(b0=1., b1=round(full[cordef.PAIR[kind]]/full[kind], 5))
        first = next((k for k, v in cordef.PAIR.items() if v == kind), None)
        if first: f.update(a0=round(full[first]/full[kind], 5), power=1.)
        out.append(f)
    for d in body.data.shape_keys.animation_data.drivers:     # まぶた: pow(clamp(a*符号*係数,0,1),冪)
        m = re.fullmatch(r'key_blocks\["(blink_fix_[lr])"\]\.value', d.data_path)
        if not m: continue
        e = re.fullmatch(r'pow\(clamp\(a\*(-?1)\*([\d.]+),0,1\),([\d.]+)\)', d.driver.expression); assert e, ('まぶたのドライバの式が変わった', d.driver.expression)
        out.append(dict(morph=m[1], bones=[['lid_up'+m[1][-2:], [int(e[1])*math.degrees(1/float(e[2])), 0, 0]]], power=float(e[3])))
    return out


def check_correctives(fixes, body, rig, acts, per=3):
    """C++ と同じ計算を各クリップの数コマで行い、Blender のドライバの値と比べる。最大の差を返す"""
    sc, K, worst = bpy.context.scene, body.data.shape_keys.key_blocks, (0, '')
    ad = rig.animation_data_create(); q = lambda b: rig.pose.bones[b].matrix_basis.to_quaternion()
    for a in acts:
        ad.action = a; ad.action_slot = a.slots[0]
        for i in range(per):
            fr = int(a.frame_range[1]*(i+.5)/per); sc.frame_set(fr)
            for f in fixes:
                s = z = 0; pr = 1.
                for b, v in f['bones']:
                    r = q(b); k = next(j for j in range(3) if v[j]); d = math.degrees(2*math.atan2(r[k+1], r[0])); d = (d+180) % 360-180; s += d*(1 if v[k] > 0 else -1); z += abs(v[k]); pr *= min(max(d/v[k], 0), 1)
                x = pr if f.get('product') else s/z; a0, a1, b0, b1 = f.get('a0', 0), f.get('a1', 1), f.get('b0', 0), f.get('b1', 0); w = min(max((x-a0)/(a1-a0), 0), 1)**f['power']
                if b1 > b0: w *= 1-min(max((x-b0)/(b1-b0), 0), 1)
                e = abs(w-K[f['morph']].value); worst = max(worst, (e, f"{a.name} {fr} {f['morph']} {w:.3f} {K[f['morph']].value:.3f}"))
    return worst


def lod(objs, rig, ratio, drop=(), keep=()):
    """間引いた写しを作る。keep の物体（目）は形もシェイプキーもそのまま残す"""
    out = []
    for o in objs:
        if o.name.split('.')[0] in drop: continue
        n = o.copy(); n.data = o.data.copy(); bpy.context.scene.collection.objects.link(n); out.append(n)
        if o.name.split('.')[0] in keep: continue
        if n.data.shape_keys: n.shape_key_clear()
        n.modifiers.clear(); m = n.modifiers.new('d', 'DECIMATE'); m.ratio = ratio
        bpy.ops.object.select_all(action='DESELECT'); n.select_set(True); bpy.context.view_layer.objects.active = n; bpy.ops.object.modifier_apply(modifier='d')
        n.modifiers.new('Armature', 'ARMATURE').object = rig
    return out


def cards(d, lod, body, rig):
    """cards.npz の 1 段（v f uv c n tri bc、作業空間）→ スキニングしたカードの物体。to_unreal のあとで呼ぶ"""
    import numpy as np
    v, f, uv, c, tri, bc, nn = (d[f'{k}{lod}'] for k in ('v', 'f', 'uv', 'c', 'tri', 'bc', 'n')); me = bpy.data.meshes.new('fur'); me.from_pydata(v.tolist(), [], f.tolist()); me.transform(XF); me.shade_smooth()
    o = bpy.data.objects.new('fur_cards', me); bpy.context.scene.collection.objects.link(o); me.materials.append(bpy.data.materials.get('fur_card') or bpy.data.materials.new('fur_card'))
    L = np.empty(len(me.loops), int); me.loops.foreach_get('vertex_index', L); me.uv_layers.new(name='UVMap').data.foreach_set('uv', uv[L].ravel().astype('f4'))
    me.color_attributes.new('Col', 'BYTE_COLOR', 'CORNER').data.foreach_set('color', np.c_[c[L], np.ones(len(L))].ravel().astype('f4'))
    me.normals_split_custom_set_from_vertices((nn @ (np.array(XF.to_3x3())/TO_CM).T).tolist())
    W, names = {}, [g.name for g in body.vertex_groups]; VW = [[(g.group, g.weight) for g in q.groups] for q in body.data.vertices]
    for i, (t, b) in enumerate(zip(tri, bc)):                 # 根元のある三角形から骨の重みを写す
        q = {}
        for k in range(3):
            for g, w in VW[t[k]]: q[g] = q.get(g, 0)+w*b[k]
        q = sorted(q.items(), key=lambda x: -x[1])[:4]; z = sum(x[1] for x in q)
        for g, w in q: W.setdefault((g, round(w/z, 3)), []).append(i)
    vg = [o.vertex_groups.new(name=g) for g in names]
    for (g, w), i in W.items(): vg[g].add(i, w, 'REPLACE')
    o.modifiers.new('Armature', 'ARMATURE').object = rig
    return o


def tufts(z, lod, body, rig):
    """64_tufts.npz（作業空間）→ 絵画調の毛束。to_unreal のあとで呼ぶ。
    段は体に合わせる: 0=補正シェイプつき、1=形はそのままで補正なし（体も 1 段目から補正が無い）、2=間引き。
    UV は 3 枚: UVMap=先の色を取る点、UVB=真下の体の点、T=(根元0→先1, 折れ目0→縁1)"""
    import numpy as np
    n, f = len(z['v']), z['f']; me = bpy.data.meshes.new('tufts'); me.from_pydata(z['v'].tolist(), [], f.tolist()); me.shade_smooth()
    o = bpy.data.objects.new('tufts', me); bpy.context.scene.collection.objects.link(o); me.materials.append(bpy.data.materials.get('tuft') or bpy.data.materials.new('tuft'))
    L = f.ravel(); assert len(me.loops) == len(L) and len(me.vertices) == n
    for k, a in (('UVMap', z['uv']), ('UVB', z['uvb']), ('T', np.c_[z['t'], z['e']])): me.uv_layers.new(name=k).data.foreach_set('uv', a[L].astype('f4').ravel())
    if lod == 0:                                              # 補正は体と同じ名前・同じ値で動かす
        have = body.data.shape_keys.key_blocks; o.shape_key_add(name='Basis')
        for k, d in zip(z['keys'], z['D']):
            if str(k) in have and np.abs(d).max() > 2e-5: o.shape_key_add(name=str(k)).data.foreach_set('co', (z['v']+d).astype('f4').ravel())
    me.transform(XF, shape_keys=True); me.normals_split_custom_set_from_vertices((z['n'] @ (np.array(XF.to_3x3())/TO_CM).T).tolist())
    have = {g.name for g in body.vertex_groups}; names = [str(b) for b in z['bones']]; assert {names[i] for i in np.unique(z['bi'][z['bw'] > 1e-4])} <= have
    vg = [o.vertex_groups.new(name=b) for b in names]
    for a, w in zip(z['bi'].T, z['bw'].T):
        for i, b, q in zip(range(n), a, w):
            if q > 1e-4: vg[b].add([i], float(q), 'ADD')
    if lod == 2:
        m = o.modifiers.new('d', 'DECIMATE'); m.ratio = .4; bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier='d')
    o.modifiers.new('Armature', 'ARMATURE').object = rig
    return o
