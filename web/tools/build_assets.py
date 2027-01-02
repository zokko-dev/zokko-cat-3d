"""Blender と numpy の成果物 → ブラウザ用の素材（骨・形・毛・絵・動き）。軸は (x,y,z)→(x,z,-y)、長さは実寸 m。
python build_assets.py KIJI_DIR WORK_DIR OUT_DIR    KIJI_DIR には scripts/ build/ textures/ がある（assets.sh が写しを用意する）。
できる物: skeleton.json, mesh.{json,bin}（段階の網目は lod.ts が足す）, fur.{json,bin}, coat.json, *.avif。WORK_DIR には GLB 用の clips.{json,bin} と毛の圧縮用の groom_pos.bin も書く"""
import sys, os, json, re
import numpy as np
SRC, WORK, OUT = map(os.path.abspath, sys.argv[1:4])
sys.path[:0] = [SRC + '/scripts', os.path.dirname(os.path.abspath(__file__))]
import coat, lm, cordef, coats, face
from coat import ss
from pack import Pack
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates
from scipy.spatial import cKDTree

S = lm.SCALE
AX = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)
turn = lambda a: np.asarray(a, float) @ AX.T
web = lambda a: turn(a) * S
unit = lambda a: a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-12)
u8 = lambda a: np.clip(np.round(np.asarray(a, float) * 255), 0, 255).astype('u4')
load = lambda n: np.load(f'{SRC}/build/{n}')


def quat(M):
    """回転行列 (...,3,3) → 四元数 xyzw"""
    m = M.reshape(-1, 3, 3); d = np.einsum('nii->ni', m); t = d.sum(1)
    c = np.stack([1 + d[:, 0] - d[:, 1] - d[:, 2], 1 - d[:, 0] + d[:, 1] - d[:, 2], 1 - d[:, 0] - d[:, 1] + d[:, 2], 1 + t], 1)
    A = np.empty((len(m), 4, 4))
    A[:, 0] = np.stack([c[:, 0], m[:, 0, 1] + m[:, 1, 0], m[:, 0, 2] + m[:, 2, 0], m[:, 2, 1] - m[:, 1, 2]], 1)
    A[:, 1] = np.stack([m[:, 0, 1] + m[:, 1, 0], c[:, 1], m[:, 1, 2] + m[:, 2, 1], m[:, 0, 2] - m[:, 2, 0]], 1)
    A[:, 2] = np.stack([m[:, 0, 2] + m[:, 2, 0], m[:, 1, 2] + m[:, 2, 1], c[:, 2], m[:, 1, 0] - m[:, 0, 1]], 1)
    A[:, 3] = np.stack([m[:, 2, 1] - m[:, 1, 2], m[:, 0, 2] - m[:, 2, 0], m[:, 1, 0] - m[:, 0, 1], c[:, 3]], 1)
    q = unit(A[np.arange(len(m)), c.argmax(1)])
    return (q * np.where(q[:, 3:] < 0, -1, 1)).reshape(M.shape[:-2] + (4,))


# ---------------------------------------------------------------- 骨
sk, meta, rest = (json.load(open(f'{SRC}/build/{n}.json')) for n in ('skeleton', 'rig_meta', 'rest'))
names = list(sk); index = {n: i for i, n in enumerate(names)}
parent = np.array([index[sk[n][0]] if sk[n][0] else -1 for n in names]); assert (parent < np.arange(len(names))).all()
head, tail = web([sk[n][1] for n in names]), web([sk[n][2] for n in names])
local = head - np.where(parent[:, None] >= 0, head[parent], 0)
axes = quat(np.einsum('ij,njk->nik', AX, np.array([rest[n] for n in names])))        # Blender の骨の軸
pw = json.loads(str(load('cor.npz')['pw']))


def correctives():
    """scripts/cordef.py の式を、描画側が 1 つの形で評価できる表にする（ue/Tools/fbx_out.py と同じ意味）"""
    out, full = [], {n: b[0][2] for n, b in cordef.SIDE}
    for name, bones, kind in cordef.items():
        f = dict(morph=name, bones=[[index[b], 'XYZ'.index(a), v] for b, a, v in bones], power=float(pw.get(kind, 1.5)))
        first = next((k for k, v in cordef.PAIR.items() if v == kind), None)
        if kind in dict(cordef.COMBO): f.update(product=True, power=1.)
        if kind in cordef.PAIR: f['fall'] = full[cordef.PAIR[kind]] / full[kind]
        if first: f.update(rise=full[first] / full[kind], power=1.)
        out.append(f)
    for s in 'lr': out.append(dict(morph=f'blink_fix_{s}', bones=[[index[f'lid_up_{s}'], 0, float(LID[0])]], power=2.))
    out.append(dict(morph='lip_part', bones=[[index['jaw'], 0, face.PART]], power=1., fall=face.WIDE / face.PART))
    out.append(dict(morph='lip_wide', bones=[[index['jaw'], 0, face.WIDE]], power=1., rise=face.PART / face.WIDE))
    return out


LID = [float(v) for v in re.search(r'LUP,LLO=([\d.]+),([\d.]+)', open(SRC + '/scripts/catpose.py').read()).groups()]
pts = lambda a: web(a).round(5).tolist()

# ---------------------------------------------------------------- 形
parts = np.load(WORK + '/parts.npz'); info = json.loads(str(parts['info'])); bn = [index[str(b)] for b in parts['bones']]
surf = load('surf.npz'); assert np.abs(parts['body/v'] - surf['v']).max() < 1e-5, '体の頂点の並びが surf.npz と違う'


def skin(k, poses=None):
    W = np.zeros((len(parts[k + '/v']), len(names)), 'f4'); W[:, bn] = parts[k + '/w']
    if poses is not None:
        poses.extend(face.lips(parts['body/v'], parts['body/a/mg'], parts['body/a/ring_mouth'], parts['body/a/zone'],
                               F, W, index, head[index['jaw']]))
    i = np.argsort(-W, 1)[:, :4]; w = np.take_along_axis(W, i, 1); w /= np.maximum(w.sum(1, keepdims=True), 1e-9)
    q = np.round(w * 255).astype('i4'); q[:, 0] += 255 - q.sum(1)
    return i.astype('u1'), q.astype('u1')


def weld(f, uv):
    """面の角ごとの UV → 頂点（位置の番号と UV の組）。UV の縦は絵の上端を 0 にする（glTF と同じ）"""
    uv = np.stack([uv[..., 0], 1 - uv[..., 1]], -1); key = np.c_[f.reshape(-1, 1), np.round(uv.reshape(-1, 2) * 65535).astype('i8')]
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    return f.ravel()[first], uv.reshape(-1, 2)[first], inv.reshape(-1, 3)


mesh = Pack(); V = web(surf['v']); N = unit(turn(surf['n'])); F = surf['f'].astype('i8')
poses = [web(parts['body/k/' + k]) for k in info['body']['keys']]
vid, vuv, tri = weld(F, surf['uv']); bi, bw = skin('body', poses)
lid = face.lids(V)
for side, sign in (('l', 1), ('r', -1)):
    # 閉じきるときは、上下が接する元の補正形に戻す。
    poses[info['body']['keys'].index('blink_fix_' + side)] -= lid * (V[:, :1] * sign > 0)
# 毛の根元と向きは元の面で計算し、描画時に仕上げた三角形に追従させる
V.astype('<f4').tofile(WORK + '/groom_pos.bin')
body = face.shape(V) + lid
body += face.nose(body, parts['body/a/ring_nostril'])
mesh.add('body.pos', body.astype('f4'), 3); mesh.add('body.joint', bi, 4); mesh.add('body.weight', bw, 4)
mesh.add('body.tri', F.astype('u4').ravel(), 3)
order = np.argsort(F.ravel(), kind='stable'); mesh.add('body.ringStart', np.searchsorted(F.ravel()[order], np.arange(len(V) + 1)).astype('u4')); mesh.add('body.ring', (order // 3).astype('u4'))
mesh.add('body.vid', vid.astype('u4')); mesh.add('body.uv', np.round(np.clip(vuv, 0, 1) * 65535).astype('u2'), 2); mesh.add('body.index', tri.astype('u4').ravel())
zone = parts['body/a/zone']; mesh.add('body.bare', (zone != 0).astype('u1'))
g = load('70_groom.npz'); need = {'pattern', 'rnd', 'root_p', 'root_n'} - set(g.files); assert not need, ('70_groom.npz が古い。scripts/70_groom.py を実行し直す', need)
M = len(g['counts']); K = int(g['counts'][0]); C = web(g['P'].reshape(M, K, 3)); rt, rb = g['root_tri'].astype('i8'), g['root_bary'].astype(float)
root = (V[F[rt]] * rb[..., None]).sum(1); nn = unit((N[F[rt]] * rb[..., None]).sum(1)); rv = coat.regions(g['root_p'].astype(float), g['root_n'].astype(float))
# 短毛種の毛並みにそろえる: 胴の上毛の中央の長さと、寝かせ方（毛先の高さ÷長さ）が基準より大きいときだけ、4mm を超える分を縮めて寝かせる。素材が基準どおりなら何もしない
COAT_LEN, COAT_RISE, KEEP = .0115, .19, .004
off = C - root[:, None]; full = np.linalg.norm(np.diff(C, axis=1), axis=2).sum(1); up = (off * nn[:, None]).sum(2, keepdims=True); trunk = (g['group'] == 1) & (np.maximum.reduce([rv[k] for k in ('head', 'tail', 'neck', 'fleg', 'hleg')]) < .3)
med, rise = np.median(full[trunk]), np.median(up[trunk, -1, 0] / full[trunk]); cut_, flat = min(1, (COAT_LEN - KEEP) / (med - KEEP)), np.where(g['group'] == 3, 1, min(1, COAT_RISE / rise))[:, None, None]
# 足先と口元は、指の溝と口の線が見えるよう、2mm まで短く刈る
near_mouth = rv['head'] * ss(-.440, -.462, rv['h'][:, 1]) * ss(.506, .492, rv['h'][:, 2]); crop = np.maximum(np.maximum(rv['fleg'], rv['hleg']) * ss(.026, .016, root[:, 1]), near_mouth)
wz, wy = g['root_p'][:, 2].astype(float), g['root_p'][:, 1].astype(float); bib = ss(-.13, -.19, wy) * ss(.36, .31, wz) * ss(.19, .23, wz) * (1 - rv['head']) * (1 - np.maximum(rv['fleg'], rv['hleg'])) * ss(.25, -.05, rv['nz'])          # 胸の下は長めに残し、座ったときの皮膚の折れ目を隠す
want = np.minimum(full, KEEP + np.maximum(full - KEEP, 0) * (cut_ + (1 - cut_) * .55 * bib))
want += (np.minimum(want, .002 + .15 * want) - want) * crop
# 耳の後ろと顎下の短毛を少し起こし、肩の毛と重ねる。
collar, throat = face.collar(root)
ruff = collar * (.68 + .32 * ss(-28, 0, throat))
flat *= 1 + .36 * ruff[:, None, None]
trim = (want * face.trim(rv) * (1 + .24 * ruff) / full)[:, None, None]
trim = np.where(g['group'][:, None, None] == 3, 1, trim)
C = root[:, None] + (off - up * nn[:, None] * (1 - np.where(up > 0, flat, 1))) * np.where(up > 0, trim, 1)
# 足先の毛は、肉球の縁を越えて床へ届くまで下へ垂れる（立ち姿の素材で、床に近く横を向いた毛だけ）
hem = ss(.013, .005, root[:, 1]) * ss(-.75, -.35, nn[:, 1]) * ss(.75, .3, nn[:, 1]) * (g['group'] != 3); t_ = np.linspace(0, 1, K)[None, :, None]; side = unit(nn * [1, 0, 1])
drop = root[:, None] + side[:, None] * (.0022 * np.sin(t_ * 1.9)) + np.array([0, -1, 0]) * (np.maximum(root[:, 1], 0) + .0002)[:, None, None] * t_ ** 1.3 + (C - root[:, None]) * [.35, 0, .35]; C = C + (drop - C) * hem[:, None, None]
print(f'毛並み: 胴の上毛 {med*1e3:.1f}mm → {(KEEP + (med - KEEP) * cut_)*1e3:.1f}mm  寝かせ {rise:.2f} → {rise*flat.min():.2f}')
tip = C[:, -1] - root; tr = cKDTree(root)
_, near = tr.query(root, k=24, workers=-1); high = np.sort((tip * nn).sum(1)[near], 1)[:, 17].clip(3e-4)                 # 毛並みの厚み（近くの毛先の高さの上位 3/4）
reg = rv; rv = coat.regions(surf['v'].astype(float), surf['n'].astype(float)); dn, vn = tr.query(V, k=8, workers=-1); hairy = ss(.006, .002, dn[:, 0]); lay = tip - nn * (tip * nn).sum(1, keepdims=True)
fat = (1 - rv['head']) * (1 - np.maximum(rv['fleg'], rv['hleg']) * .8) * (1 - rv['tail']) * (.62 + .38 * ss(.3, -.6, rv['nz'])); fat = fat * (1 - .5 * rv['neck']) + .28 * rv['head'] * ss(-.43, -.39, rv['h'][:, 1]) * ss(.56, .52, rv['h'][:, 2])
mesh.add('body.fat', (fat * hairy).clip(0, 1).astype('f4')); mesh.add('body.high', (high[vn].mean(1) * hairy).astype('f4')); mesh.add('body.long', coats.extra(surf['v'].astype(float), rv)['long'].astype('f4')); mesh.add('body.lay', (lay[vn].mean(1) * hairy[:, None]).astype('f4'), 3)
morphs = info['body']['keys'] + ['lip_part', 'lip_wide', 'pupil_dilate']
D = np.stack(poses); keep = np.linalg.norm(D, axis=2) > 1.2e-5; mv, mk = np.nonzero(keep.T); dl = D[mk, mv]; dscale = float(np.abs(dl).max())
del poses
mesh.add('body.morphStart', np.searchsorted(mv, np.arange(len(V) + 1)).astype('u4')); mesh.add('body.morph', np.c_[mk, np.round(dl / dscale * 32767)].astype('i2'), 4)

# 小物はまとめて 1 つの網目にする。kind で材質を分ける
KIND = dict(claws=0, whiskers=1, teeth=2, gums=3, tongue=4)
eye_c, eye_ax = np.array(meta['eye_c'], float), unit(np.array(meta['eye_ax'], float)); eu = unit(np.cross([0, 0, 1.], -eye_ax) * -1); ev = unit(np.cross(eu, -eye_ax))
eu, ev = eu * np.sign(eu[0]), ev * np.sign(ev[2]); eye_r = meta['eye_r']


def merge(keys, extra):
    P, Nn, U, I, J, W, X, at = [], [], [], [], [], [], [], 0
    for k in keys:
        v, uv, f = weld(parts[k + '/f'].astype('i8'), parts[k + '/uv'][parts[k + '/l']]); j, w = skin(k)
        xyz, normals = web(parts[k + '/v']), turn(parts[k + '/n'])
        if k == 'whiskers': xyz = face.whiskers(xyz)
        if k in ('teeth', 'gums', 'tongue'):
            xyz = face.inside(xyz, k, j[:, 0] == index['jaw'])
            a, b, c = xyz[parts[k + '/f']].transpose(1, 0, 2)
            normals = np.zeros_like(xyz)
            np.add.at(normals, parts[k + '/f'], np.cross(b - a, c - a)[:, None])
        P.append(xyz[v]); Nn.append(normals[v]); U.append(uv); I.append(f + at); J.append(j[v]); W.append(w[v]); X.append(extra(k)[v]); at += len(v)
    return [np.concatenate(a) for a in (P, Nn, U, I, J, W, X)]


def put(name, keys, extra, n, t):
    P, Nn, U, I, J, W, X = merge(keys, extra)
    for a, d, c, y in (('pos', P, 3, 'f4'), ('normal', np.round(unit(Nn) * 32767), 3, 'i2'), ('uv', np.round(np.clip(U, 0, 1) * 65535), 2, 'u2'), ('index', I.ravel(), 1, 'u4'), ('joint', J, 4, 'u1'), ('weight', W, 4, 'u1'), ('extra', X, n, t)): mesh.add(f'{name}.{a}', d.astype(y).ravel(), c)


def eye_local(k):
    """目の中の座標（眼球の半径を 1 とする）。x=猫から見て外側 y=上 z=視軸。w=左右"""
    s = 1 if k.endswith('L') else -1; q = parts[k + '/v'] * [s, 1, 1] - eye_c
    return np.c_[np.stack([q @ eu, q @ ev, q @ eye_ax], 1) / eye_r, np.full(len(q), float(s))]


put('parts', list(KIND), lambda k: np.full((len(parts[k + '/v']), 1), KIND[k]), 1, 'u1')
limbus = float(lm.IRIS_R / lm.EYE_R)
for s in 'LR':                                                      # 白目は角膜の外側だけを残す（内側は角膜の面でまとめて描く）
    k = 'eye.' + s; f = parts[k + '/f']; q = eye_local(k); out = (np.hypot(q[:, 0], q[:, 1])[f].min(1) > limbus * .985) | (q[f, 2].max(1) < 0)
    out &= q[f, 2].min(1) > -.9; parts = dict(parts); parts[k + '/f'], parts[k + '/l'] = f[out], parts[k + '/l'][out]
put('eye', ['cornea.L', 'cornea.R', 'eye.L', 'eye.R'], eye_local, 4, 'f4')
mesh.save(OUT + '/mesh', morphs=morphs, morphScale=dscale, kinds=KIND)

json.dump(dict(bones=[dict(name=n, parent=int(parent[i]), p=local[i].round(6).tolist(), head=head[i].round(6).tolist(), tail=tail[i].round(6).tolist(), axes=axes[i].round(6).tolist()) for i, n in enumerate(names)],
               morphs=morphs, correctives=correctives(), lid=dict(axis=turn(meta['lid_l']).round(6).tolist(), up=LID[0], lo=LID[1]), soles=dict(f=pts(meta['sole_f']), h=pts(meta['sole_h'])),
               eye=dict(c=pts(eye_c), r=eye_r * S, axis=turn(eye_ax).round(6).tolist(), up=turn(ev).round(6).tolist(), side=turn(eu).round(6).tolist(), limbus=limbus), mouth=pts(meta['mouth'])), open(OUT + '/skeleton.json', 'w'), separators=(',', ':'))

# ---------------------------------------------------------------- 焼き込んだ動き（速い接地のある Web の跳躍は 60fps のまま）
clips = {}; order_clips = sorted(f[:-4] for f in os.listdir(SRC + '/build/clips') if f.endswith('.npz') and f[0] != '_'); raw, at = [], 0
moving = [i for i, n in enumerate(names) if n in ('root', 'pelvis', 'tongue_01', 'ribcage', 'belly') or n.startswith(('clavicle', 'fclaw', 'hclaw', 'whisker', 'brow', 'lip_corner'))]
jump_moving = moving + [i for i, n in enumerate(names) if n.startswith('fur_')]
for c in order_clips:
    d = np.load(f'{SRC}/build/clips/{c}.npz')
    assert list(d['names']) == names, c
    n0 = len(d['P'])
    fps = 60 if 'jump' in d else 30
    k = np.unique(np.r_[np.arange(0, n0, 60 // fps), n0 - 1])
    R = np.einsum('ij,fbjk,lk->fbil', AX, d['R'][k].astype(float), AX); P = web(d['P'][k]); Rp = np.where(parent[None, :, None, None] >= 0, R[:, parent], np.eye(3)); Pp = np.where(parent[None, :, None] >= 0, P[:, parent], 0)
    q = quat(np.einsum('fbji,fbjk->fbik', Rp, R)); lp = np.einsum('fbji,fbj->fbi', Rp, P - Pp)
    for i in range(1, len(q)): q[i] *= np.where((q[i] * q[i - 1]).sum(-1, keepdims=True) < 0, -1, 1)
    tracks = jump_moving if 'jump' in d else moving
    b = np.round(q * 32767).astype('i2').tobytes() + np.concatenate([lp[:, tracks].reshape(len(k), -1), d['br'][k, None], d['pup'][k, None]], 1).astype('f4').tobytes()
    clips[c] = dict(loop=bool(d['loop']), speed=float(d['speed']) * S, frames=len(k), fps=fps, last=(n0 - 1) / 60, offset=at)
    if 'jump' in d:
        clips[c]['jump'] = d['jump'].tolist()
    raw.append(b); at += len(b)
open(WORK + '/clips.bin', 'wb').write(b''.join(raw)); json.dump(dict(clips=clips, moving=moving, jump_moving=jump_moving), open(WORK + '/clips.json', 'w'), ensure_ascii=False); print('clips', len(clips), f'{at/1e6:.2f} MB')

# ---------------------------------------------------------------- 毛
f = F[rt]; e = V[f[:, 1]] - V[f[:, 0]]; tt = unit(e - nn * (e * nn).sum(1, keepdims=True)); B3 = np.stack([tt, np.cross(nn, tt), nn], 1)
length = np.linalg.norm(np.diff(C, axis=1), axis=2).sum(1); Q = np.einsum('nij,nkj->nki', B3, C - root[:, None])          # 根元の三角形の座標
t = np.linspace(0, 1, K); b0, b1, b2, b3 = (1 - t)**3, 3 * t * (1 - t)**2, 3 * t * t * (1 - t), t**3; A = np.linalg.pinv(np.stack([b1, b2], 1)[1:-1])
G = np.einsum('ij,njk->nik', A, (Q - b0[None, :, None] * Q[:, :1] - b3[None, :, None] * Q[:, -1:])[:, 1:-1]); G = np.concatenate([G, Q[:, -1:]], 1); fit = np.linalg.norm(np.stack([b0, b1, b2, b3], 1)[None] @ np.concatenate([Q[:, :1], G], 1) - Q, axis=2).max(1)
unitlen = length[:, None, None] * 1.25; G = np.clip(G / unitlen, -1, 1); p10 = np.round((G * .5 + .5) * 1023).astype('u4'); p10 = p10[..., 0] | p10[..., 1] << 10 | p10[..., 2] << 20
wp, wn = g['root_p'].astype(float), g['root_n'].astype(float); ex = coats.extra(wp, reg); pat = dict(zip(('dark', 'white', 'warm', 'lite', 'rust'), g['pattern'].T.astype(float))); pat['dark'], pat['lite'] = coats.under_white(pat, wp, wn, reg)
face.markings(pat, wp, reg)
im = lambda n, m='RGB': np.asarray(Image.open(f'{SRC}/textures/T_Kiji_{n}.png').convert(m))
orm = im('ORM'); uv = g['rootuv']; q = lambda a: tuple(np.clip((x * len(a)).astype(int), 0, len(a) - 1) for x in (1 - uv[:, 1], uv[:, 0])); ao = orm[q(orm)][:, 0] / 255.
LEN, WID, HI = float(length.max()), float((g['width'].reshape(M, K).max(1) * S).max()), float(high.max()); br, hue, u, pos, wid, und = g['rnd'].T; sg = lambda a, k: np.clip(a / k * .5 + .5, 0, 1); pk = lambda a, b, c, d: u8(a) | u8(b) << 8 | u8(c) << 16 | u8(d) << 24
geo = np.stack([rt.astype('u4') | g['group'].astype('u4') << 24, np.round(rb[:, 1] * 65535).astype('u4') | np.round(rb[:, 2] * 65535).astype('u4') << 16, p10[:, 0], p10[:, 1], p10[:, 2], g['clump'].astype('u4') | u8(length / LEN) << 16 | u8(high / HI) << 24, pk(g['width'].reshape(M, K).max(1) * S / WID, ao, ex['long'], und)], 1)
col = np.stack([pk(pat['dark'], pat['white'], pat['warm'], pat['lite']), pk(ex['patch'], ex['hue'], ex['hachi'], pat['rust']), pk(sg(br, .5), sg(hue, .4), u, sg(pos, 3)), pk(sg(wid, 3), ao, g['group'] == 3, high / HI)], 1)
CH = 32; rng = np.random.default_rng(4); part = rng.permutation(M) % CH; o = np.lexsort((rt, part)); geo, col = geo[o].astype('u4'), col[o].astype('u4')          # 先頭から何本描いても体じゅうに均等。区切りの中は場所の近い順
nc = int(g['clump'].max()) + 1; cen = np.stack([np.bincount(g['clump'], root[:, i], nc) for i in range(3)], 1) / np.maximum(np.bincount(g['clump'], minlength=nc), 1)[:, None]; rep = tr.query(cen, workers=-1)[1]
fur = Pack(); cut = int((part[o] < CH * .4).sum()); half = lambda a, i: a[:cut] if i == 0 else a[cut:]
fur.add('clump', np.stack([rt[rep].astype('u4'), np.round(rb[rep, 1] * 65535).astype('u4') | np.round(rb[rep, 2] * 65535).astype('u4') << 16, (length[rep] / LEN * 65535).astype('u4')], 1), 3)
for i in (0, 1): fur.add(f'geo{i}', half(geo, i).T.copy()); fur.add(f'col{i}', half(col, i).T.copy())       # 語ごとに並べると縮みやすい
fur.save(OUT + '/fur', count=M, first=cut, clumps=nc, geoWords=7, colWords=4, maxLength=LEN, maxWidth=WID, maxHigh=HI, sink=float(-np.median(Q[:, 0, 2])))
print('毛', M, '本 曲線の誤差 mm', np.percentile(fit * 1e3, [50, 95]).round(3))
# check_coat.mjs 用。顔の柄を仕上げたあとの色を使い、耳の中は 70_groom.py の専用の毛色を残す。
sample = o[:4000]
check = coat.band({k: v[sample] for k, v in pat.items()}, t, g['rnd'][sample])
ear = g['group'][sample] == 3
check[ear] = g['color'].reshape(M, K, 3)[sample[ear]]
check.astype('<f4').tofile(WORK + '/coat_check.bin')
json.dump({k: v.tolist() for k, v in coat.C.items()}, open(OUT + '/coat.json', 'w'))

# ---------------------------------------------------------------- 絵
def raster(Z):
    I = np.full((Z, Z), -1, 'i4'); W = np.zeros((Z, Z, 2), 'f4'); P = np.stack([surf['uv'][..., 0] * Z - .5, (1 - surf['uv'][..., 1]) * Z - .5], -1).astype(float)
    lo, hi_ = np.floor(P.min(1)).astype(int).clip(0, Z - 1), np.ceil(P.max(1)).astype(int).clip(0, Z - 1); a, b, c = P[:, 0], P[:, 1], P[:, 2]; de = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (c[:, 0] - a[:, 0]) * (b[:, 1] - a[:, 1])
    for i in np.nonzero(np.abs(de) > 1e-9)[0]:
        x0, y0 = lo[i]; x1, y1 = hi_[i] + 1; X, Y = np.arange(x0, x1) - a[i, 0], (np.arange(y0, y1) - a[i, 1])[:, None]
        p, w = (X * (c[i, 1] - a[i, 1]) - Y * (c[i, 0] - a[i, 0])) / de[i], (Y * (b[i, 0] - a[i, 0]) - X * (b[i, 1] - a[i, 1])) / de[i]; k = (p >= -.004) & (w >= -.004) & (p + w <= 1.004)
        s = I[y0:y1, x0:x1]; s[k] = i; W[y0:y1, x0:x1][k] = np.stack([p + 0 * w, w + 0 * p], -1)[k]
    return I, W


def avif(name, a, q=88): Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype('u1')).save(f'{OUT}/{name}.avif', quality=q, subsampling='4:4:4', speed=5)


Z = 1024; I, W = raster(Z); M_ = I >= 0; t_ = I[M_]; w = W[M_]; w = np.c_[1 - w.sum(1), w]; at_ = lambda A: np.einsum('ij,ijk->ik', w, A[F[t_]]); p, n = at_(surf['v']).astype(float), unit(at_(surf['n']).astype(float))
# 模様は、根元ではなく「見える所」の値にする: 毛は寝ているので、表に見えるのは上流に生えた毛の先のほう
KEYS = ('dark', 'white', 'lite', 'warm', 'patch', 'hue', 'hachi', 'rust', 'long'); every = {**pat, **ex}; seen = np.stack([every[k] for k in KEYS], 1); spots = np.concatenate([C[:, j] for j in (4, 5, 6)])
d_, i_ = cKDTree(spots).query(web(p), k=20, workers=-1); w_ = np.exp(-(d_ / (d_[:, 5:6] + 1e-4))**2) * ((nn @ AX)[i_ % M] * n[:, None]).sum(-1).clip(0, 1); w_ /= np.maximum(w_.sum(1, keepdims=True), 1e-9); look = dict(zip(KEYS, np.einsum('ij,ijk->ki', w_, seen[i_ % M]))); ix = distance_transform_edt(~M_, return_distances=False, return_indices=True)
def spread(*c):
    A = np.zeros((Z, Z, 3)); A[M_] = np.stack(c, 1); return A[ix[0], ix[1]]                 # 島の外へ色を広げる
def fill(a, isle):
    """島の外を、いちばん近い島の色で埋める（縮小した段でも継ぎ目に外の色がにじまない）"""
    k = distance_transform_edt(~isle, return_distances=False, return_indices=True); return a[k[0], k[1]]


fit_ = lambda a, z: np.asarray(Image.fromarray(a).resize((z, z), Image.LANCZOS), float) / 255
avif('coat0', spread(look['dark'], look['white'], look['lite'])); avif('coat1', spread(look['warm'], look['patch'], look['hue'])); avif('coat2', spread(look['hachi'], look['rust'], look['long']))
Z2 = 2048; tri2, w2 = raster(Z2); core = tri2 >= 0; base, mask = fit_(im('BaseColor'), Z2), fit_(im('Mask'), Z2); orm1 = fit_(orm, Z)
grains, pigment = face.skin(base, mask, orm1, tri2, w2, surf['v'].astype(float), F, parts['body/a/ring_mouth'], zone, parts['body/a/ring_nostril'])
del tri2, w2
flow = fill(fit_(im('FurDirection'), Z2)[..., :2] * 2 - 1, core); flow = flow / np.maximum(np.linalg.norm(flow, axis=-1, keepdims=True), 1e-3); yy, xx = np.mgrid[0:Z2, 0:Z2].astype('f4')        # 毛筋: ランダムな点を毛流れの向きへ引き延ばす（柄は含まない）
rnd = gaussian_filter(np.random.default_rng(5).normal(0, 1, (Z2, Z2)).astype('f4'), .6, mode='wrap'); streak = sum(map_coordinates(rnd, [yy - flow[..., 1] * k, xx + flow[..., 0] * k], order=1, mode='wrap') for k in np.linspace(-9, 9, 13)); streak = (1 + .17 * grains * streak / streak.std()).clip(.62, 1.5)
streak += (1 - grains) * .23 * rnd
streak *= 1 - pigment
avif('surface', fill(np.stack([orm1[..., 0], orm1[..., 1], fit_(im('Mask'), Z)[..., 1]], -1), M_))
avif('mask', fill(np.stack([(streak * .5).clip(0, 1), mask[..., 1], mask[..., 2]], -1), core)); avif('skin', fill(base, core)); avif('normal', fill(fit_(im('Normal'), Z2), core), 92)

# 虹彩: 角度×半径へ開き、半径ごとの平均色（色の表）と、そこからの濃淡に分ける
ei, en = im('Eye') / 255., im('Eye_Normal') / 255. * 2 - 1; lin = np.where(ei <= .04045, ei / 12.92, ((ei + .055) / 1.055)**2.4); E = len(ei); th, rr = np.meshgrid(np.arange(1024) / 1024 * 2 * np.pi, (np.arange(256) + .5) / 256); rad = .17 + .23 * rr
px, py = ((.5 + rad * np.cos(th)) * E).astype(int), ((.5 - rad * np.sin(th)) * E).astype(int); c_ = lin[py, px]; lum = c_ @ [.2126, .7152, .0722]; mean = gaussian_filter(lum.mean(1), 2)[:, None]; nx, ny = en[py, px, 0], en[py, px, 1]
avif('iris', np.stack([lum / mean * .5, (nx * np.cos(th) + ny * np.sin(th)) * .5 + .5, (-nx * np.sin(th) + ny * np.cos(th)) * .5 + .5], -1), 90)
cj = json.load(open(OUT + '/coat.json')); cj['iris'] = [c_[int(i)].mean(0).round(5).tolist() for i in np.linspace(4, 251, 12)]; json.dump(cj, open(OUT + '/coat.json', 'w'))
print('絵', {f: round(os.path.getsize(f'{OUT}/{f}') / 1e3) for f in sorted(os.listdir(OUT)) if f.endswith('.avif')})
