"""配る用の kijishiro.glb を書く: 体（毛の色を焼いた絵）と小物、骨、補正シェイプ、焼き込んだ動き。毛 1 本ずつは入らない。
python glb.py KIJI_DIR WORK_DIR ASSET_DIR OUT.glb    WORK_DIR の clips.{json,bin} と ASSET_DIR の mesh/skeleton は build_assets.py が作る"""
import io, json, struct, sys
import numpy as np
from PIL import Image

SRC, WORK, ASSET, OUT = sys.argv[1:5]
TYPES = dict(f4='<f4', u4='<u4', u2='<u2', u1='u1', i2='<i2')
COMP = {'f4': 5126, 'u4': 5125, 'u2': 5123, 'u1': 5121, 'i2': 5122}
KIND = {1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4', 16: 'MAT4'}
toc = json.load(open(ASSET + '/mesh.json')); raw = open(ASSET + '/mesh.bin', 'rb').read(); sk = json.load(open(ASSET + '/skeleton.json'))


def arr(name):
    t, n, c, at = toc['arrays'][name]; a = np.frombuffer(raw, TYPES[t], n * c, at); return a.reshape(-1, n) if n > 1 else a


blob, views, accessors = bytearray(), [], []


def view(b, **k):
    blob.extend(b'\0' * (-len(blob) % 4)); views.append(dict(buffer=0, byteOffset=len(blob), byteLength=len(b), **k)); blob.extend(b); return len(views) - 1


def acc(a, target=None, bounds=False, norm=False):
    a = np.ascontiguousarray(a); n = 1 if a.ndim == 1 else a.shape[1]; w = a.itemsize * n; k = dict(target=target) if target else {}
    if target == 34962 and w % 4: a = np.c_[a, np.zeros((len(a), (4 - w % 4) // a.itemsize), a.dtype)]; k['byteStride'] = w + 4 - w % 4
    o = dict(bufferView=view(a.tobytes(), **k), componentType=COMP[a.dtype.str[1:]], count=len(a), type=KIND[n])
    if norm: o['normalized'] = True
    if bounds: b = a[:, :n] if n > 1 else a; o.update(min=np.atleast_1d(b.min(0)).tolist(), max=np.atleast_1d(b.max(0)).tolist())
    accessors.append(o); return len(accessors) - 1


def sparse(d):
    """動く頂点だけを書く"""
    i = np.nonzero(np.abs(d).max(1) > 1e-6)[0]; i = i if len(i) else np.array([0]); v = d[i].astype('f4'); lo, hi = np.minimum(d.min(0), 0), np.maximum(d.max(0), 0)
    accessors.append(dict(componentType=5126, count=len(d), type='VEC3', min=lo.astype('f4').tolist(), max=hi.astype('f4').tolist(), sparse=dict(count=len(i), indices=dict(bufferView=view(i.astype('<u4').tobytes()), componentType=5125), values=dict(bufferView=view(v.tobytes()))))); return len(accessors) - 1


unit = lambda a: a / np.maximum(np.linalg.norm(a, axis=1, keepdims=True), 1e-9)
VB, IB = 34962, 34963


def image(im, fmt, **k):
    b = io.BytesIO(); im.save(b, fmt, **k); return view(b.getvalue())


tex = lambda n, size: Image.open(f'{SRC}/textures/T_Kiji_{n}.png').convert('RGB').resize((size, size), Image.LANCZOS)
images = [dict(bufferView=image(tex(n, s), 'JPEG', quality=q, subsampling=0), mimeType='image/jpeg', name=n) for n, s, q in (('Far_BaseColor', 2048, 92), ('Normal', 2048, 92), ('ORM', 1024, 90), ('Eye', 1024, 92))]
pbr = lambda name, color=(1, 1, 1, 1), rough=.5, t=None, **k: dict(name=name, pbrMetallicRoughness=dict(baseColorFactor=[*color], metallicFactor=0, roughnessFactor=rough, **({'baseColorTexture': dict(index=t)} if t is not None else {})), **k)
materials = [dict(name='body', pbrMetallicRoughness=dict(baseColorTexture=dict(index=0), metallicRoughnessTexture=dict(index=2), metallicFactor=0), normalTexture=dict(index=1, scale=.6), occlusionTexture=dict(index=2)),
             pbr('eye', rough=.6, t=3), pbr('cornea', (0, 0, 0, .10), .04, alphaMode='BLEND', extensions=dict(KHR_materials_ior=dict(ior=1.376))), pbr('claws', (.62, .50, .42, 1), .28), pbr('whiskers', (.84, .82, .78, 1), .35), pbr('teeth', (.72, .66, .52, 1), .25), pbr('gums', (.38, .12, .11, 1), .3), pbr('tongue', (.50, .17, .16, 1), .45)]
attrs = lambda p, n, uv, j, w: dict(POSITION=acc(p.astype('f4'), VB, True), NORMAL=acc(unit(n).astype('f4'), VB), TEXCOORD_0=acc(uv.astype('u2'), VB, norm=True), JOINTS_0=acc(np.where(w > 0, j, 0).astype('u1'), VB), WEIGHTS_0=acc(w.astype('u1'), VB, norm=True))


def tangents(p, n, uv, f):
    """UV の向きから接線を作る（絵の縦は下向きなので、従法線の符号は -v の向きで決める）"""
    uv = uv / 65535 * [1, -1]; e1, e2, d1, d2 = p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]], uv[f[:, 1]] - uv[f[:, 0]], uv[f[:, 2]] - uv[f[:, 0]]; det = d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]; det = np.where(np.abs(det) < 1e-12, 1e-12, det)[:, None]
    add = lambda t: np.stack([np.bincount(f.ravel(), np.repeat(t[:, i], 3), len(p)) for i in range(3)], 1); t, b = add((e1 * d2[:, 1:] - e2 * d1[:, 1:]) / det), add((e2 * d1[:, :1] - e1 * d2[:, :1]) / det); n = unit(n); t = t - n * (t * n).sum(1, keepdims=True); bad = np.linalg.norm(t, axis=1) < 1e-9; t[bad] = np.cross(n[bad], [.3, .5, .81]); t = unit(t)
    return np.c_[t, np.where((np.cross(n, t) * b).sum(1) < 0, -1., 1.)].astype('f4')

# 体
V, F, vid = arr('body.pos').astype(float), arr('body.tri').astype(int), arr('body.vid'); c = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); N = np.stack([np.bincount(F.ravel(), np.repeat(c[:, i], 3), len(V)) for i in range(3)], 1); V = V + unit(N) * arr('body.high')[:, None] * .65        # 毛がないぶん、毛並みの厚みの 2/3 だけふくらませる
names = [m for m in toc['morphs'] if m != 'pupil_dilate']; D = np.zeros((len(names), len(V), 3)); st, mo = arr('body.morphStart'), arr('body.morph'); D[mo[:, 0], np.repeat(np.arange(len(V)), np.diff(st))] = mo[:, 1:] / 32767 * toc['morphScale']
body = attrs(V[vid], N[vid], arr('body.uv'), arr('body.joint')[vid], arr('body.weight')[vid]); body['TANGENT'] = acc(tangents(V[vid], N[vid], arr('body.uv'), arr('body.index').reshape(-1, 3).astype(int)), VB)
meshes = [dict(name='body', primitives=[dict(attributes=body, indices=acc(arr('body.index'), IB), material=0, targets=[dict(POSITION=sparse(d[vid])) for d in D])], weights=[0.] * len(names), extras=dict(targetNames=names))]
# 目（瞳孔の開きをシェイプに持つ実形状）と角膜
parts = np.load(WORK + '/parts.npz'); bones = [b['name'] for b in sk['bones']]; web = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1); S = .58
for s in 'LR':
    for k, m in ((f'eye.{s}', 1), (f'cornea.{s}', 2)):
        f, l = parts[k + '/f'], parts[k + '/l']; uv = parts[k + '/uv'][l].reshape(-1, 2); key = np.c_[f.reshape(-1, 1), np.round(np.c_[uv[:, 0], 1 - uv[:, 1]].clip(0, 1) * 65535).astype('i8')]; u, inv = np.unique(key, axis=0, return_inverse=True); v = u[:, 0]
        j = np.zeros((len(v), 4), 'u1'); j[:, 0] = bones.index('eye_' + s.lower()); w = np.zeros((len(v), 4), 'u1'); w[:, 0] = 255
        p = dict(attributes=attrs(web(parts[k + '/v'])[v] * S, web(parts[k + '/n'])[v], u[:, 1:], j, w), indices=acc(inv.reshape(-1).astype('<u4'), IB), material=m); o = dict(name=k.replace('.', '_'), primitives=[p])
        if k.startswith('eye'): p['targets'] = [dict(POSITION=sparse(web(parts[k + '/k/pupil_dilate'])[v] * S))]; o.update(weights=[.34], extras=dict(targetNames=['pupil_dilate']))
        meshes.append(o)
# 小物は材質ごとに分ける
a = attrs(arr('parts.pos'), arr('parts.normal').astype(float), arr('parts.uv'), arr('parts.joint'), arr('parts.weight')); ex, ix = arr('parts.extra'), arr('parts.index').reshape(-1, 3)
meshes.append(dict(name='parts', primitives=[dict(attributes=a, indices=acc(ix[ex[ix[:, 0]] == k].ravel(), IB), material=[m['name'] for m in materials].index(n)) for n, k in toc['kinds'].items()]))

# 骨
nb = len(bones); nodes = [dict(name=b['name'], translation=b['p']) for b in sk['bones']]
for i, b in enumerate(sk['bones']):
    if b['parent'] >= 0: nodes[b['parent']].setdefault('children', []).append(i)
ibm = np.tile(np.eye(4), (nb, 1, 1)); ibm[:, 3, :3] = -np.array([b['head'] for b in sk['bones']]); skin = dict(name='CatRig', joints=list(range(nb)), skeleton=0, inverseBindMatrices=acc(ibm.reshape(nb, 16).astype('f4')))
first = nb; nodes += [dict(name=m['name'], mesh=i, skin=0) for i, m in enumerate(meshes)]

# 動き。動かない骨の軌跡は省く
cj = json.load(open(WORK + '/clips.json')); cb = open(WORK + '/clips.bin', 'rb').read(); animations = []; breathe = names.index('breathe'); eyes = [first + i for i, m in enumerate(meshes) if m['name'].startswith('eye_')]
for name, c in cj['clips'].items():
    mv = cj['jump_moving'] if 'jump' in c else cj['moving']
    n = c['frames']; Q = np.frombuffer(cb, '<i2', n * nb * 4, c['offset']).reshape(n, nb, 4); L = np.frombuffer(cb, '<f4', n * (len(mv) * 3 + 2), c['offset'] + Q.nbytes).reshape(n, -1); t = np.minimum(np.arange(n) / c['fps'], c['last']).astype('f4'); ti = acc(t, bounds=True); ch, sm = [], []
    def track(node, path, data, **k): sm.append(dict(input=ti, output=acc(data, **k), interpolation='LINEAR')); ch.append(dict(sampler=len(sm) - 1, target=dict(node=node, path=path)))
    for i in range(nb):
        q = Q[:, i].astype(float)
        if np.abs(q - q[0]).max() > 3 or q[0, 3] < 32760: track(i, 'rotation', np.round(unit(q) * 32767).astype('<i2'), norm=True)
    for k, i in enumerate(mv):
        p = L[:, k * 3:k * 3 + 3]
        if np.abs(p - np.array(sk['bones'][i]['p'])).max() > 2e-6: track(i, 'translation', p.astype('<f4'))
    W = np.zeros((n, len(names)), 'f4'); W[:, breathe] = L[:, -2]; track(first, 'weights', W.ravel())
    for e in eyes: track(e, 'weights', L[:, -1].astype('<f4'))
    extras = dict(loop=c['loop'], speed_mps=round(c['speed'], 4))
    if 'jump' in c:
        extras['rise_m'], extras['edge_m'] = c['jump']
    animations.append(dict(name=name, channels=ch, samplers=sm, extras=extras))

doc = dict(asset=dict(version='2.0', generator='kijishiro/web/tools/glb.py'), scene=0, scenes=[dict(name='kijishiro', nodes=[0, *range(first, first + len(meshes))])], nodes=nodes, meshes=meshes, skins=[skin], materials=materials, textures=[dict(source=i, sampler=0) for i in range(len(images))], images=images, samplers=[dict(magFilter=9729, minFilter=9987)],
           accessors=accessors, bufferViews=views, buffers=[dict(byteLength=0)], animations=animations, extensionsUsed=['KHR_materials_ior'])
blob.extend(b'\0' * (-len(blob) % 4)); doc['buffers'][0]['byteLength'] = len(blob); js = json.dumps(doc, ensure_ascii=False, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
with open(OUT, 'wb') as f: f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(blob)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(blob), 0x004E4942) + blob)
print(f'{OUT.rsplit("/", 1)[-1]} {(28+len(js)+len(blob))/1e6:.1f} MB 動き {len(animations)} 骨 {nb}')
