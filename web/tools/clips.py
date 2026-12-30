"""動きの素材を public/cat/motion.json と motion.bin へ書く（numpy のみ）。
  uv run --quiet --python 3.12 --with numpy python web/tools/clips.py
骨の回転ではなく、姿勢ソルバーの制御値（腰・胸・頭・足先・尾・顔）を書く。ブラウザ側（CatSkeleton.ts）が同じ式で解くので、
クリップを混ぜても足が滑らず、呼吸や視線をそのまま足せる。クリップの一覧は scripts/clips*.py の登録から取り、名前を決め打ちしない。"""
import glob, importlib, json, os, shutil, sys, tempfile, time
from concurrent.futures import ProcessPoolExecutor
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, '..', '..'); OUT = os.path.join(HERE, '..', 'public', 'cat')

def snapshot():
    """骨の定義を手元へ写す（書きかけなら待って読み直す）"""
    if os.environ.get('KIJI_MOTION_SNAP'): return os.environ['KIJI_MOTION_SNAP']
    d = tempfile.mkdtemp(prefix='kiji_motion_')
    for n in ('skeleton.json', 'rig_meta.json'):
        for _ in range(20):
            shutil.copy(os.path.join(ROOT, 'build', n), d)
            try: json.load(open(os.path.join(d, n))); break
            except ValueError: time.sleep(1)
    os.environ['KIJI_MOTION_SNAP'] = d; return d

os.environ['KIJI_BUILD'] = snapshot(); os.environ['KIJI_PX'] = ''; sys.path.insert(0, os.path.join(ROOT, 'scripts'))
import numpy as np
import catpose, clips
from dynamics import follow
for f in sorted(glob.glob(os.path.join(ROOT, 'scripts', 'clips_*.py'))): importlib.import_module(os.path.basename(f)[:-3])
KEYS = [(k, np.size(v)) for k, v in catpose.stand().items() if k != 'gaze']

def bake(nm):
    """クリップ → (コマ数, チャンネル) の表。止まっている成分は 1 個だけ、動く成分は int16 に丸める"""
    c = clips.CL[nm]; m = c['n']; Cs = c['fn']() if c['frames'] else [c['fn'](i/m) for i in range(m+1)]
    if c['loop'] and not c['frames']: Cs[-1] = dict(Cs[0])
    Cs = follow(Cs, 1/60, c['loop'], c['stiff'], c['skip']); X = np.array([np.concatenate([np.ravel(np.asarray(C[k], float)) for k, _ in KEYS]) for C in Cs]); a = 0
    for k, n in KEYS:
        if catpose.isq(k):
            q = X[:, a:a+n]; q[:] = q[:, [1, 2, 3, 0]]                                                    # wxyz → xyzw
            for i in range(1, len(q)):
                if q[i]@q[i-1] < 0: q[i] *= -1
        a += n
    lo, hi = X.min(0), X.max(0); mv = np.where(hi-lo > 1e-5)[0]; q = np.round((X[:, mv]-lo[mv])/(hi[mv]-lo[mv])*65535-32768).astype('<i2')
    return nm, dict(frames=len(X), loop=bool(c['loop']), rm=bool(c['rm']), speed=float(c['speed'] or 0), prop=c['prop'] or '', ja=c['ja'], base=[round(float(v), 6) for v in lo], move=mv.tolist(), span=[round(float(v), 7) for v in (hi-lo)[mv]]), q.T.tobytes()

def gaits():
    """歩容の表（足の順番・接地の割合・振幅・周期・体幹の揺れ）。loco.py を直せばそのままブラウザに届く"""
    L = clips.loco; tab = dict(off='OFF', duty='DUTY', amp='AMP', period='PER', speed='SPD', liftF='HF', liftB='HB', fold='FOLD', push='PUSH', foreY='YF', hindY='YB', scap='SCAP')
    return {g: {k: np.asarray(getattr(L, v)[g], float).tolist() for k, v in tab.items()} | dict(heel=[L.HEEL_U.tolist(), list(map(float, L.HEEL[g]))], sway=[[round(float(x), 5) for part in L.layer(i/64, g) for x in np.ravel(part)] for i in range(64)]) for g in L.GAITS}
def solved():
    """numpy のソルバーの答え（tests/solver.test.ts がブラウザ側の式と比べる）。動きの素材と同時に作るので、片方だけ古くならない"""
    out = []
    for nm in ('Sit', 'Lie', 'Loaf', 'Walk', 'Run', 'Turn_L90', 'Stretch', 'Eat_End', 'Head_Shake', 'Hairball', 'Flehmen'):
        c = clips.CL[nm]; m = c['n']; Cs = c['fn']() if c['frames'] else None
        for t in (.1, .4, .6, .85):
            C = Cs[int(t*(len(Cs)-1))] if Cs else c['fn'](t); o = catpose.solve(C)[0]
            out.append(dict(clip=nm, t=t, ctl=[round(x, 9) for x in flat(C, 9)], P=[[round(float(x), 7) for x in o[k][0]] for k in catpose.NAMES], Q=[[round(float(x), 7) for x in np.roll(catpose.m2q(o[k][1]), -1)] for k in catpose.NAMES]))
    return out
flat = lambda C, d=6: [round(float(x), d) for k, _ in KEYS for x in (np.roll(C[k], -1) if catpose.isq(k) else np.ravel(np.asarray(C[k], float)))]

if __name__ == '__main__':
    M = catpose.META; rig = dict(names=catpose.NAMES, parent=[catpose.NAMES.index(catpose.PAR[k]) if catpose.PAR[k] else -1 for k in catpose.NAMES], head=[catpose.H[k].tolist() for k in catpose.NAMES], tail=[catpose.T[k].tolist() for k in catpose.NAMES])
    rig.update({k: M[k] for k in ('HS', 'sole_f', 'sole_h', 'lid_l', 'eye_ax', 'eye_c', 'eye_r', 'mouth', 'ear_tip')})
    rig['shear'] = catpose.unshear.__defaults__[0]
    names = [k for k in clips.CL if k[0] != '_' and k not in ('Ears_Tail_Test',)]
    with ProcessPoolExecutor(8) as ex: done = list(ex.map(bake, names))
    blob = b''; man = {}
    for nm, d, b in done: d['offset'] = len(blob)//2; man[nm] = d; blob += b
    os.makedirs(OUT, exist_ok=True); tmp = os.path.join(OUT, '.motion.tmp'); open(tmp, 'wb').write(blob); os.replace(tmp, os.path.join(OUT, 'motion.bin'))
    json.dump(dict(scale=.58, fps=60, channels=[[k, n] for k, n in KEYS], rig=rig, gaits=gaits(), poses=dict(std=flat(clips.loco.std())), tailWalk=clips.loco.TAILG.tolist(), clips=man), open(tmp, 'w'), ensure_ascii=False, separators=(',', ':')); os.replace(tmp, os.path.join(OUT, 'motion.json'))
    json.dump(solved(), open(os.path.join(HERE, '..', 'tests', 'solved.json'), 'w'), separators=(',', ':'))
    print(f'motion: {len(man)} clips, {len(blob)/1e6:.2f} MB, {sum(d["frames"] for d in man.values())/60:.0f} s')
