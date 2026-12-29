"""body の表面を、毛とテクスチャの工程（numpy）へ渡す形で書き出す。AO もここで焼く。
blender -b build/40_uv.blend --python scripts/45_surf.py -- build/surf.npz [AO の大きさ]
v,n(頂点) f(三角形の頂点) l(三角形の角) uv(角ごと f,3,2) tan(角ごと f,3,4) mat(三角形の材質番号) mats(名前) ban(頂点: 1=毛を植えない)"""
import bpy, sys, os, numpy as np
out, *r = sys.argv[sys.argv.index('--')+1:]; S = int(r[0]) if r else 2048; o = bpy.data.objects['body']; m = o.data
if m.shape_keys: o.show_only_shape_key = False; [setattr(k, 'value', 0) for k in m.shape_keys.key_blocks]
import bmesh; full = m; m = m.copy(); bm = bmesh.new(); bm.from_mesh(m); bmesh.ops.triangulate(bm, faces=bm.faces); bm.to_mesh(m); bm.free()     # 頂点の番号は変わらない
g = lambda c, k, n, t='f4': (lambda a: (c.foreach_get(k, a), a.reshape(-1, n) if n > 1 else a)[1])(np.empty(len(c)*n, t))
m.uv_layers.active_index = 0; m.calc_loop_triangles(); m.calc_tangents(uvmap=m.uv_layers[0].name); f, l = g(m.loop_triangles, 'vertices', 3, 'i4'), g(m.loop_triangles, 'loops', 3, 'i4'); uv = g(m.uv_layers[0].data, 'uv', 2); tn = np.c_[g(m.loops, 'tangent', 3), g(m.loops, 'bitangent_sign', 1)]; mi = g(m.polygons, 'material_index', 1, 'i4')[g(m.loop_triangles, 'polygon_index', 1, 'i4')]
zone = g(m.attributes['zone'].data, 'value', 1, 'i4'); np.savez(out, v=g(m.vertices, 'co', 3), n=g(m.vertices, 'normal', 3), f=f, l=l, uv=uv[l], tan=tn[l], mat=mi, mats=np.array([s.name for s in m.materials]), ban=(zone != 0).astype('f4'))
m = full
if S:
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'METAL'; p.get_devices(); [setattr(d, 'use', d.type == 'METAL') for d in p.devices]; sc.cycles.device = 'GPU'; sc.cycles.samples = 64
    for q in bpy.data.objects: q.hide_render = q is not o
    im = bpy.data.images.new('ao', S, S, alpha=False); im.colorspace_settings.name = 'Non-Color'
    for s in m.materials: s.use_nodes = True; nd = s.node_tree.nodes.new('ShaderNodeTexImage'); nd.image = im; s.node_tree.nodes.active = nd
    sc.world = sc.world or bpy.data.worlds.new('w'); sc.world.light_settings.distance = .05; [q.select_set(q is o) for q in bpy.context.view_layer.objects]; bpy.context.view_layer.objects.active = o; bpy.ops.object.bake(type='AO', margin=8); a = np.empty(S*S*4, 'f4'); im.pixels.foreach_get(a); np.save(os.path.dirname(os.path.abspath(out))+'/ao.npy', a.reshape(S, S, 4)[::-1, :, 0])
print('surf', len(m.vertices), 'verts', len(f), 'tris', [s.name for s in m.materials], np.bincount(mi))
