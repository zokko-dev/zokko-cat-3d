"""10_skin.npz の検査: 閉じているか・一続きか・左右対称か・関節が中にあるか・lm.py の目印が表面と合っているか。
usage: uv run --quiet --python 3.12 --with numpy --with scipy python qa/check_form.py [build/10_skin.npz]"""
import sys, os, json; R = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, R+'/scripts')
import numpy as np; from lm import *
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
d = np.load(sys.argv[1] if len(sys.argv) > 1 else R+'/build/10_skin.npz'); v, f = d['v'].astype(float), d['f']; bad = []
def chk(ok, *a): print('  ok ' if ok else '  NG ', *a); (None if ok else bad.append(a))
e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]); n = len(v); k = np.sort(e, 1); u, c = np.unique(k[:, 0].astype(np.int64)*n+k[:, 1], return_counts=True); chk((c == 2).all(), '辺はすべて 2 面に接する（穴なし）。外れ', int((c != 2).sum()))
du = np.unique(e[:, 0].astype(np.int64)*n+e[:, 1]); chk(len(du) == len(e), '面の向きがそろっている'); nc, _ = connected_components(coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (n, n)), False); chk(nc == 1, '一続きの部品の数', nc); chk(n-len(u)+len(f) == 2, 'オイラー数', n-len(u)+len(f), '（2 = 貫通した穴がない）')
N = np.cross(v[f[:, 1]]-v[f[:, 0]], v[f[:, 2]]-v[f[:, 0]]); vol = np.einsum('ij,ij->i', v[f[:, 0]], np.cross(v[f[:, 1]], v[f[:, 2]])).sum()/6; chk(vol > 0, f'体積（外向き）{vol*1e3:.2f} L → 実寸 {vol*SCALE**3*1e3:.2f} L（比重 1 で {vol*SCALE**3*1e3:.2f} kg）')
A = np.linalg.norm(N, axis=1)/2; print('      面積ほぼ 0 の三角形', int((A < 1e-12).sum()), '/', len(f)); t = cKDTree(v); s = t.query(v*[-1, 1, 1])[0]; chk(s.max() < 1e-6, f'左右の差の最大 {s.max()*1e3:.6f} mm')
vn = np.zeros_like(v); [np.add.at(vn, f[:, i], N) for i in range(3)]; vn /= np.linalg.norm(vn, axis=1)[:, None]+1e-20
def sd(p): p = np.atleast_2d(p); D, i = t.query(p); return D*np.sign(np.einsum('ij,ij->i', p-v[i], vn[i]))
print('  高さ: 背 %.3f（実寸 %.1f cm） 床との差 %.2f mm  範囲 %s %s' % (v[np.abs(v[:, 1]+.2) < .01][:, 2].max(), v[np.abs(v[:, 1]+.2) < .01][:, 2].max()*SCALE*100, v[:, 2].min()*1e3, v.min(0).round(3), v.max(0).round(3)))
J = json.load(open(R+'/build/skeleton_base.json'))
for nm in ('pelvis', 'spine_01', 'spine_02', 'spine_03', 'chest', 'neck_01', 'neck_02', 'head', 'clavicle_l', 'upperarm_l', 'forearm_l', 'hand_l', 'thigh_l', 'calf_l', 'foot_l', 'toes_l'): x = sd(J[nm][1])[0]; chk(x < -.004, f'関節 {nm:11s} 皮膚から {-x*1e3:5.1f} mm 内側')
q = v-EYE_C; r = np.linalg.norm(q, axis=1); uv = eye_uv(v); m = (lid_d(uv) < -.0012)&(q@EYE_AX > 0)&(r < .03); w = m&(np.linalg.norm(uv-P0, axis=1) > .009*HEAD_K); chk(abs(np.median(r[w])-EYE_R) < 2e-4 and np.abs(r[w]-EYE_R).max() < 1e-3, f'開口の中は眼球の面。半径のずれ 中央 {np.median(r[w]-EYE_R)*1e3:.2f} 最大 {np.abs(r[w]-EYE_R).max()*1e3:.2f} mm（頂点 {w.sum()}）')
m = (v[:, 0] > .001)&(np.abs(mouth_g(v)) < .0004)&(v[:, 1] < MC[1])&(mouth_a(v) < MEND); print('      口の線の上の頂点', int(m.sum()), ' 口角までの距離 %.2f mm  上唇 %.2f mm  鼻鏡中心 %.2f mm' % tuple(np.abs(sd([MOUTH_CORNER, MOUTH_TIP, NOSE]))*1e3))
W = np.array([w[2] for w in WHISKERS]); chk(np.abs(sd(W)).max() < .004, f'ひげの根元と表面の差 最大 {np.abs(sd(W)).max()*1e3:.2f} mm'); W = np.array([w[1] for w in BROW_WHISKERS]); chk(np.abs(sd(W)).max() < .004, f'眉の毛の根元と表面の差 最大 {np.abs(sd(W)).max()*1e3:.2f} mm')
a = np.zeros(n); [np.add.at(a, f[:, i], A/3) for i in range(3)]
for nm, m in (('鼻鏡', nose_mask(v)), ('肉球', pad_mask(v)*(vn[:, 2] < .3)), ('耳の内側', ear_inner(v))): print(f'      {nm} の面積 {float((a*m).sum())*1e4*SCALE**2:.2f} cm2（実寸・左右計）')
print('      耳先 %.2f mm  尾の先 %.2f mm  尾の長さ %.3f' % (np.abs(sd(EAR_TIP))[0]*1e3, np.abs(sd(TAIL_PATH[-1]))[0]*1e3, np.linalg.norm(np.diff(TAIL_PATH, axis=0), axis=1).sum()))
for nm, B, bn, _ in CLAWS: print(f'      {nm} 根元 {sd(B)[0]*1e3:5.2f} 先 {sd(bn)[0]*1e3:5.2f} mm（負=皮の中）', end='')
print(); print('合格' if not bad else f'NG {len(bad)} 件')
