"""絵画調（スタイライズド PBR）の素材をブラウザ用に書き出す。scripts/63_paint.py と 64_tufts.py の成果物 → paint.{json,bin}, paint_*.avif
python paint_assets.py KIJI_DIR MESH_DIR OUT_DIR    KIJI_DIR には build/64_tufts.npz, build/surf.npz, textures/paint/ がある。MESH_DIR には先に作った mesh.* skeleton.json coat0.avif coat2.avif がある。
  paint_color  塗り（sRGB。キジ白のまま）
  paint_tone   R=絵の具の濃淡 0 陰→1 毛先  G=淡い地の割合  B=赤茶の割合。63_paint.py の絵の具の表（PAL）を逆に引いた値で、ほかの毛色はこの濃淡に別の絵の具を当てる
  paint_mask   R=縞  G=キジ白の白  B=毛色で変わらない所（鼻・肉球・目の縁・口・耳の中）
  paint_surface R=遮蔽 G=粗さ B=一筆ごとの乱数 ／ paint_normal 接空間 ／ paint_eye 虹彩
paint.bin は毛束の網目。束は「どこで切っても体じゅうに散らばる」順に並べてあり、先頭から描く数を減らすだけで遠景用になる。"""
import sys, os, json, re
import numpy as np
SRC, MESH, OUT = map(os.path.abspath, sys.argv[1:4])
sys.path[:0] = [SRC + '/scripts', os.path.dirname(os.path.abspath(__file__))]
import face, lm
from pack import Pack, unpack
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter
from scipy.spatial import cKDTree

AX = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)
turn = lambda a: np.asarray(a, float) @ AX.T
unit = lambda a: a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-12)
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - a) / (b - a), 0, 1))
z, surf = np.load(SRC + '/build/64_tufts.npz'), np.load(SRC + '/build/surf.npz')
meta, body = unpack(MESH + '/mesh'); names = [b['name'] for b in json.load(open(MESH + '/skeleton.json'))['bones']]
V0 = turn(surf['v']); S = lm.SCALE
assert z['tri'].max() < len(surf['f']), '64_tufts.npz が古い。scripts/64_tufts.py を実行し直してください'

# ---------------------------------------------------------------- 毛束
v, f, T, m = turn(z['v']) * S, z['f'], z['tuft'], len(z['L'])
tf, tb = surf['f'][z['tri']], z['bary'].astype(float); on = lambda a: np.einsum('ij,ijk->ik', tb, np.asarray(a, float)[tf])
# 仕上げた鼻孔の内側には毛がない。毛束と根元に使う面で網目の一致を確かめる。
attached = np.unique(np.concatenate([tf, surf['f'][z['root_tri']]]))
rest = V0[attached] * S
assert np.abs(body['body.pos'][attached] - face.shape(rest) - face.lids(rest)).max() < 2e-4, '体の形が mesh.bin と違う。npm run assets を先に流してください'
under = on(V0 * S); far = np.linalg.norm(v - under, axis=1).max(); assert far < .03, f'毛束が体から {far*1e3:.0f}mm 離れている。形を変えたら 63_paint.py と 64_tufts.py を流し直す'
root = (V0[surf['f'][z['root_tri']]] * S * z['root_bary'][..., None]).sum(1)
# 毛束の根元を仕上げた顔へ移し、筆の幅と長さを保つ
finished = (body['body.pos'][surf['f'][z['root_tri']]] * z['root_bary'][..., None]).sum(1)
v += (finished - root)[T]
root = finished
# 並べる順: いちばん離れた所から順に選ぶ。先頭から何束とっても、体じゅうに均等に残る
order = np.nonzero(z['part'] == list(z['parts']).index('ear'))[0].tolist() or [int(np.argmax(z['L']))]; d = np.linalg.norm(root[:, None] - root[order], axis=-1).min(1); d[order] = -1      # 耳の中の毛は数が少なく目立つので、最後まで残す
for _ in range(m - len(order)): i = int(np.argmax(d * (.7 + .3 * z['L'] / z['L'].max()))); order.append(i); d = np.minimum(d, np.linalg.norm(root - root[i], axis=1)); d[i] = -1
rank = np.empty(m, int); rank[order] = np.arange(m); f = f[np.argsort(rank[T[f[:, 0]]], kind='stable')]
use = f.ravel(); keep, inv = np.unique(use, return_inverse=True); first = np.full(len(keep), len(use)); np.minimum.at(first, inv, np.arange(len(use))); o = np.argsort(first); back = np.empty(len(o), int); back[o] = np.arange(len(o)); keep, f = keep[o], back[inv].reshape(-1, 3)      # 頂点も使う順に
bi = np.array([names.index(str(b)) for b in z['bones']])[z['bi']]; q = np.round(z['bw'] / z['bw'].sum(1, keepdims=True) * 255).astype(int); q[np.arange(len(q)), q.argmax(1)] += 255 - q.sum(1)
flip = lambda a: np.stack([a[:, 0], 1 - a[:, 1]], 1); i2 = lambda a: np.round(np.clip(a, -1, 1) * 32767).astype('i2')
p = Pack(); add = lambda k, a, n: p.add(k, a[keep].ravel(), n)
p.add('index', f.astype('u4').ravel())
add('pos', v.astype('f4'), 3); add('normal', i2(unit(turn(z['n']))), 3)
# 束の根元からの向き（grow）と、横へ広がる向き×半幅（side）、横の位置 -1〜1（lat）。毛の長さと幅を別々に変える・束を増やす・遠くで縮めるのに使う
grow = v - root[T]; gs = float(np.abs(grow).max()); add('grow', i2(grow / gs), 3)
row = T * 100 + np.round(z['t'] * 20).astype(int); mid = np.nonzero(z['e'] == 0)[0]; look = np.full(row.max() + 1, -1); look[row[mid]] = mid; off = v - v[look[row]]; assert (look[row] >= 0).all()
edge = np.nonzero(z['e'] == 1)[0]; pair = edge.reshape(-1, 2); half = (v[pair[:, 1]] - v[pair[:, 0]]) / 2; wide = np.linalg.norm(half, axis=1); side = np.zeros((m, 3)); w_ = np.zeros(m)
for j, i in enumerate(T[pair[:, 0]]):
    if wide[j] > w_[i]: w_[i], side[i] = wide[j], half[j]
add('side', i2(side[T] / gs), 3); lat = (off * side[T]).sum(1) / np.maximum((side[T]**2).sum(1), 1e-12); assert np.abs(lat).max() < 1.6, np.abs(lat).max()
add('uv', np.round(np.clip(np.c_[flip(z['uv']), flip(z['uvb'])], 0, 1) * 65535).astype('u2'), 4)                        # 先の色を取る点, 根元の色を取る点
add('joint', bi.astype('u1'), 4); add('weight', q.astype('u1'), 4)
add('info', np.round(np.c_[z['t'], (rank[T] + .5) / m, z['rnd'], lat / 4 + .5] * 65535).astype('u2'), 4)                     # 根元 0→先 1, 並べた順 0-1, 乱数, 横の位置（lat/4 + .5）
add('coat', np.c_[on(body['body.fat']), on(body['body.high']), on(body['body.long'])].astype('f4'), 3)
ks = [str(k) for k in z['keys']]; assert set(ks) <= set(meta['morphs']), set(ks) - set(meta['morphs'])
# ブラウザで加えたあごの補正も、頬とあごの毛束の根元に伝える。
poses = [turn(a[keep]) * S for a in z['D']]
packed = body['body.morph']
vertices = np.repeat(np.arange(len(V0)), np.diff(body['body.morphStart'].ravel()))
for k in ('lip_part', 'lip_wide'):
    rows = packed[:, 0] == meta['morphs'].index(k)
    delta = np.zeros_like(V0)
    delta[vertices[rows]] = packed[rows, 1:] * (meta['morphScale'] / 32767)
    offsets = (delta[surf['f'][z['root_tri']]] * z['root_bary'][..., None]).sum(1)
    poses.append(offsets[T[keep]])
    ks.append(k)
D = np.stack(poses); hit = np.linalg.norm(D, axis=2) > 1.2e-5; mv, mk = np.nonzero(hit.T); dl = D[mk, mv]; ds = float(np.abs(dl).max()); slot = np.array([meta['morphs'].index(k) for k in ks])
p.add('morphStart', np.searchsorted(mv, np.arange(len(keep) + 1)).astype('u4')); p.add('morph', np.c_[slot[mk], np.round(dl / ds * 32767)].astype('i2').ravel(), 4)
p.save(OUT + '/paint', morphScale=ds, growScale=gs, tufts=m)

# ---------------------------------------------------------------- 絵
def avif(name, a, q=88): Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype('u1')).save(f'{OUT}/paint_{name}.avif', quality=q, subsampling='4:4:4', speed=5)


im = lambda n: np.asarray(Image.open(f'{SRC}/textures/paint/T_KijiP_{n}.png').convert('RGB')) / 255.
old = lambda n, i, s: np.asarray(Image.open(f'{MESH}/{n}.avif').convert('RGB').resize((s, s), Image.BICUBIC))[..., i] / 255.
C, K, B, O = im('BaseColor'), im('Mask'), im('Brush'), im('ORM'); Z = len(C); live = C.max(-1) > .02
# 絵の具の表を 63_paint.py から読み、一筆ごとの色を「どの絵の具の、どの濃さか」へ戻す
src = open(SRC + '/scripts/63_paint.py').read(); PAL = {k: np.array(re.findall(r'rgb\((\d+), (\d+), (\d+)\)', re.search(rf'\b{k}=\[(.*?)\]', src).group(1)), float) / 255 for k in ('tan', 'pale', 'rust', 'dark', 'white', 'pink')}; assert all(len(a) == 4 for a in PAL.values()), '63_paint.py の PAL の形が変わった'
def pal(k, t): x = np.clip(t, 0, 1) * 3; i = np.minimum(x.astype(int), 2); g = x - i; g = g + (ss(.15, .85, g) - g) * .7; return PAL[k][i] * (1 - g[:, None]) + PAL[k][i + 1] * g[:, None]
t = np.linspace(0, 1, 96); mix = lambda a, b, w: a + (b - a) * w; rows = []                                               # [色, 濃淡, 淡い, 赤茶, 種類(0 地 1 縞 2 白 3 耳の中)]
for L in np.linspace(0, .85, 7):
    for R in np.linspace(0, .9, 7): rows.append((mix(mix(pal('tan', t), pal('pale', t), L), pal('rust', t), R), t, L, R, 0))
rows += [(pal('dark', t), (t + .10) / 1.05, 0, 0, 1), (pal('white', t), t - .12, 0, 0, 2), (pal('pink', t), t - .06, 0, 0, 3)]
tab = np.concatenate([np.c_[c, a, np.full(96, L), np.full(96, R), np.full(96, k)] for c, a, L, R, k in rows]); w = np.array([.6, 1., .5]); y, x = np.nonzero(live); col = C[y, x]
stripe, white = K[y, x, 0], K[y, x, 1]; bare = 1 - K[y, x, 2]; best = np.zeros((len(y), 4)); err = np.zeros(len(y))
for k, on_ in ((1, (stripe >= .5) & (white < .5)), (2, white >= .5), (0, (stripe < .5) & (white < .5))):
    s = tab[np.isin(tab[:, 6], [0, 3] if k == 0 else [k])]; e, j = cKDTree(s[:, :3] * w).query(col[on_] * w, workers=-1); best[on_] = s[j][:, 3:7]; err[on_] = e
pink = (best[:, 3] == 3) & (err < .05); img = lambda a, bg=0.: (lambda q: (q.__setitem__((y, x), a), q)[1])(np.full((Z, Z), bg, float)); fixed = gaussian_filter(img(np.maximum(bare, pink * 1.)), 1.2)
def fill(a, good, s):
    """good でない所を、まわりの good の値でならして埋める"""
    k = distance_transform_edt(~good, return_distances=False, return_indices=True); q = a[k[0], k[1]]; return np.where(good, a, gaussian_filter(q, s))
ground = img(((best[:, 3] == 0) & (bare < .3)) * 1.) > .5; tone = img(best[:, 0]); lite, rust = (fill(gaussian_filter(np.where(ground, img(best[:, i]), 0), 1.) / np.maximum(gaussian_filter(ground * 1., 1.), 1e-3) if i else 0, ground, 6.) for i in (1, 2)); W_ = img(white)
lite = mix(lite, .85 * ss(.25, .75, old('coat0', 2, Z)), W_); rust = mix(rust, .9 * ss(.10, .85, old('coat2', 1, Z)), W_)     # キジ白の白の下は、写実版の柄から補う
isle = lambda a: a[ix[0], ix[1]]; ix = distance_transform_edt(~live, return_distances=False, return_indices=True)
cross = ss(.38, .58, old('coat0', 0, Z) + .16 * (B[..., 2] - .5)) * W_ * (1 - fixed); avif('color', isle(C), 90); avif('tone', isle(np.stack([fill(tone, img((bare < .3) * 1.) > .5, 2.), lite, rust], -1)))
avif('mask', isle(np.stack([np.maximum(K[..., 0], cross), K[..., 1], fixed], -1))); avif('surface', isle(np.stack([O[..., 0], O[..., 1], B[..., 2]], -1))); avif('normal', isle(im('Normal')), 92)
e = Image.open(f'{SRC}/textures/paint/T_KijiP_Eye.png').convert('RGB').resize((512, 512), Image.LANCZOS); avif('eye', np.asarray(e) / 255., 92)
print('絵画調', m, '束', len(keep), '頂点', len(f), '三角形 ／ 塗りの逆引きの誤差 中央', np.median(err).round(3), '95%', np.percentile(err, 95).round(3), {n: round(os.path.getsize(f'{OUT}/{n}') / 1e3) for n in sorted(os.listdir(OUT)) if n.startswith('paint')})
