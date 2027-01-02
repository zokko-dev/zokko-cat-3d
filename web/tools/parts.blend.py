"""build/80_cat.blend から、部品ごとの形・UV・重み・シェイプキーを npz へ取り出す（加工はしない。軸も倍率も Blender のまま）。
blender -b ../build/80_cat.blend --python tools/parts.blend.py -- OUT.npz"""
import bpy, sys, json, numpy as np

out = sys.argv[sys.argv.index('--') + 1]
rig = bpy.data.objects['CatRig']
bones = [b.name for b in rig.data.bones]
arr, info = {}, {}


def get(coll, key, n, t='f4'):
    a = np.empty(len(coll) * n, t)
    coll.foreach_get(key, a)
    return a.reshape(-1, n) if n > 1 else a


for o in bpy.data.objects:
    if o.type != 'MESH' or o.name.startswith(('fur', 'WGT_')) or not any(m.type == 'ARMATURE' and m.object == rig for m in o.modifiers):
        continue
    me, k = o.data, o.name
    me.calc_loop_triangles()
    lt = me.loop_triangles
    arr[f'{k}/v'], arr[f'{k}/n'] = get(me.vertices, 'co', 3), get(me.vertices, 'normal', 3)
    arr[f'{k}/f'], arr[f'{k}/l'] = get(lt, 'vertices', 3, 'i4'), get(lt, 'loops', 3, 'i4')
    arr[f'{k}/mat'] = get(lt, 'material_index', 1, 'i4')
    arr[f'{k}/uv'] = get(me.uv_layers[0].data, 'uv', 2) if me.uv_layers else np.zeros((len(me.loops), 2), 'f4')
    names = [g.name for g in o.vertex_groups]
    W = np.zeros((len(me.vertices), len(bones)), 'f4')
    col = [bones.index(n) if n in bones else -1 for n in names]
    for i, v in enumerate(me.vertices):
        for g in v.groups:
            if col[g.group] >= 0:
                W[i, col[g.group]] += g.weight
    arr[f'{k}/w'] = W
    keys = me.shape_keys.key_blocks[1:] if me.shape_keys else []
    for q in keys:
        arr[f'{k}/k/{q.name}'] = get(q.data, 'co', 3) - get(me.shape_keys.key_blocks[0].data, 'co', 3)
    for a in me.attributes:
        if a.domain == 'POINT' and a.data_type in ('FLOAT', 'INT') and not a.name.startswith('.'):
            arr[f'{k}/a/{a.name}'] = get(a.data, 'value', 1, 'f4' if a.data_type == 'FLOAT' else 'i4')
    info[k] = dict(mats=[m.name if m else '' for m in me.materials], keys=[q.name for q in keys], verts=len(me.vertices), tris=len(lt))
np.savez(out, **arr, info=json.dumps(info), bones=np.array(bones))
print('PARTS', json.dumps(info))
