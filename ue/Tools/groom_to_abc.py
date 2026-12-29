"""毛の npz（作業空間・m） → UE 用 Alembic。
uv run --quiet --python 3.12 --with numpy python groom_to_abc.py in.npz out.abc

npz の中身（すべて必須でないものは既定値を使う）:
  P (点,3) 根元→毛先の順 / counts (毛,) 点の数（2 以上） / width (点,) 直径
  rootuv (毛,2) body の UV（v は下が 0）/ color (毛,3) または (点,3) リニア
  group (毛,) 0 から連番 / clump (毛,) 毛束の番号 / guide (毛,) 1=ガイド（省略時は UE が作る）
ファイルは FBX と同じ Y 上・右手系・cm。UE の読み込みは回転 (90,0,0)・拡大 (1,-1,1)。
"""
import os, subprocess, sys, tempfile, numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); TO_CM = 58.


def tool():
    exe, src = HERE+'/bin/abc_groom', HERE+'/abc_groom.cpp'
    if not os.path.exists(exe) or os.path.getmtime(exe) < os.path.getmtime(src):
        lib = os.environ.get('UE_ROOT', '/Users/Shared/Epic Games/UE_5.9')+'/Engine/Source/ThirdParty/'; A, I = lib+'Alembic/Deploy/alembic-1.8.9/', lib+'Imath/Deploy/Imath-3.2.2/'
        os.makedirs(HERE+'/bin', exist_ok=True)
        subprocess.run(['clang++', '-std=c++17', '-O2', src, '-o', exe, '-I'+A+'include', '-I'+I+'include', '-I'+I+'include/Imath', A+'Mac/lib/libAlembic.a', I+'Mac/lib/libImath-3_2.a'], check=True)
    return exe


def write(d, out):
    g = lambda k, v: np.asarray(d[k]) if k in d else v
    c = np.asarray(d['counts'], 'i4'); P = np.asarray(d['P'], 'f8'); n = len(c); first = np.r_[0, np.cumsum(c)[:-1]]
    assert c.sum() == len(P) and c.min() >= 2 and np.isfinite(P).all()
    x, y, z = (P*TO_CM).T; Q = np.stack([-y, z, -x], 1)         # -Y 向き → +X 向き → Y 上
    L = np.add.reduceat(np.r_[np.linalg.norm(np.diff(Q, axis=0), axis=1), 0]*~np.isin(np.arange(len(P)), first+c-1), first)
    assert (L > 1e-4).all(), '長さ 0 の毛がある'
    w = np.asarray(d['width'], 'f4')*TO_CM; col = np.asarray(d['color'], 'f4'); uv = np.asarray(d['rootuv'], 'f4')
    assert len(w) == len(P) and len(uv) == n and len(col) in (n, len(P))
    z0 = np.zeros(n, 'i4'); clump = g('clump', z0)
    with tempfile.NamedTemporaryFile(suffix='.raw') as t:
        for a in (np.array([0x3130474b, n, len(P), len(col) == len(P) and len(P) != n], 'i4'), c, Q.astype('f4'), w, uv, col, g('group', z0).astype('i4'), clump.astype('i4'), g('guide', z0).astype('i4'), np.arange(n, dtype='i4')): t.write(np.ascontiguousarray(a).tobytes())
        t.flush(); subprocess.run([tool(), t.name, out], check=True)
    print(f'長さ mm p5/p50/p95 {np.percentile(L*10, [5, 50, 95]).round(2)}  直径 mm {np.percentile(w*10, [5, 50, 95]).round(4)}  範囲 cm {Q.min(0).round(1)} {Q.max(0).round(1)}')


if __name__ == '__main__': write(np.load(sys.argv[1]), os.path.abspath(sys.argv[2]))
