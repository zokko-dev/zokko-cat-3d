"""毛を植えたときの途中の値を、fur の圧縮（tools/fur_pack.ts）のために書き出す。
uv run --quiet --python 3.12 --with numpy --with scipy python tools/groom_hints.py KIJI_DIR OUT.bin     KIJI_DIR には scripts/ build/ がある（読むだけ）
OUT.bin は f8 の並び: [候補の数, 残った候補の数, 寝かせ方の倍率, 乱数の種の状態 24 個（70_groom の 11, 区切りの 4, coat.noise の 77）, 頂点ごとの 毛流れ xyz・長さ mm・寝かせ角 …]
値が古くても圧縮したファイルは必ず元に戻る。予測が外れて大きくなるだけ。"""
import sys, os, importlib.util
sys.dont_write_bytecode = True
SRC, OUT = map(os.path.abspath, sys.argv[1:3]); sys.path.insert(0, SRC + '/scripts'); sys.argv = ['groom']
import numpy as np, coat
spec = importlib.util.spec_from_file_location('groom', SRC + '/scripts/70_groom.py'); groom = importlib.util.module_from_spec(spec); spec.loader.exec_module(groom)
surf, g = np.load(SRC + '/build/surf.npz'), np.load(SRC + '/build/70_groom.npz'); M = len(g['counts'])


class Stop(Exception): pass
class Spy:
    """grow の乱数。最初の並べ替えの長さ（残った候補の数）を見たら止める"""
    def __init__(s, r): s.r = r
    def __getattr__(s, k): return getattr(s.r, k)
    def permutation(s, k): raise Stop(len(k))


v, n = surf['v'].astype(float), surf['n']; field = groom.Field(v, n); pick = np.random.default_rng(3).choice(len(v), min(52000, len(v)), replace=False); inv = np.argsort(pick)
real = np.random.default_rng; np.random.default_rng = lambda seed=None: Spy(real(seed)); groom.Field = lambda *a: field
try: groom.grow(v, surf['f'].astype(np.int64), n, surf['uv'], surf['ban'], M, 1.2); raise SystemExit('70_groom.py の作りが変わっています')
except Stop as e: kept = e.args[0]
np.random.default_rng = real
# tools/build_assets.py と同じ、毛並みを寝かせる倍率
S, AX = coat.lm.SCALE, np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float); web = lambda a: np.asarray(a, float) @ AX.T
C = web(g['P'].reshape(M, -1, 3)) * S; rt, rb = g['root_tri'], g['root_bary'].astype(float); root = (web(v)[surf['f'][rt]] * rb[..., None]).sum(1) * S; nn = (web(n)[surf['f'][rt]] * rb[..., None]).sum(1); nn /= np.linalg.norm(nn, axis=1, keepdims=True)
rv = coat.regions(g['root_p'].astype(float), g['root_n'].astype(float)); trunk = (g['group'] == 1) & (np.maximum.reduce([rv[k] for k in ('head', 'tail', 'neck', 'fleg', 'hleg')]) < .3)
rise = np.median((((C[:, -1] - root) * nn).sum(1) / np.linalg.norm(np.diff(C, axis=1), axis=2).sum(1))[trunk]); flat = min(1, .19 / rise)
words = lambda x: [x >> 32 * i & 0xffffffff for i in range(4)]; state = lambda seed: (lambda s: words(s['state']) + words(s['inc']))(real(seed).bit_generator.state['state'])
np.concatenate([[int(M * 1.12), kept, flat], state(11), state(4), state(77), np.c_[field.D[inv], field.L[inv], field.a[inv]].ravel()]).astype('<f8').tofile(OUT); print('候補', int(M * 1.12), '残り', kept, '倍率', flat)
