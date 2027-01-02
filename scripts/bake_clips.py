"""クリップを骨の局所値へ標本化して npz に書く（numpy のみ・並列）。 python bake_clips.py [名前...]
出力 build/[proxy_]clips/名前.npz : names, Q(フレーム,骨,4), L(フレーム,骨,3), S(フレーム,3 胸郭の拡大), br, pup, P(世界位置), R(世界回転), 接地情報"""
import sys,os,json,numpy as np
import subprocess
from pathlib import Path
from catpose import *; from catpose import _B,_X
from clips import CL,frames
OUT=os.path.join(_B,_X+'clips'); os.makedirs(OUT,exist_ok=True)
M0=json.load(open(os.path.join(_B,_X+'rest.json'))) if os.path.exists(os.path.join(_B,_X+'rest.json')) else None
LOCB=[n for n in NAMES if n in('root','pelvis','tongue_01','ribcage','belly') or n.startswith(('clavicle','fclaw','hclaw','fur_','whisker','brow','lip_corner'))]
def mq(M):
    """回転行列の束 (...,3,3) → 四元数 (...,4)"""
    m=M.reshape(-1,3,3); t=np.stack([1+m[:,0,0]+m[:,1,1]+m[:,2,2],1+m[:,0,0]-m[:,1,1]-m[:,2,2],1-m[:,0,0]+m[:,1,1]-m[:,2,2],1-m[:,0,0]-m[:,1,1]+m[:,2,2]],1); k=t.argmax(1); q=np.empty((len(m),4)); s=2*np.sqrt(np.maximum(t[np.arange(len(m)),k],1e-12)); a=m
    i=k==0; q[i]=np.stack([s[i]/4,(a[i,2,1]-a[i,1,2])/s[i],(a[i,0,2]-a[i,2,0])/s[i],(a[i,1,0]-a[i,0,1])/s[i]],1)
    i=k==1; q[i]=np.stack([(a[i,2,1]-a[i,1,2])/s[i],s[i]/4,(a[i,0,1]+a[i,1,0])/s[i],(a[i,0,2]+a[i,2,0])/s[i]],1)
    i=k==2; q[i]=np.stack([(a[i,0,2]-a[i,2,0])/s[i],(a[i,0,1]+a[i,1,0])/s[i],s[i]/4,(a[i,1,2]+a[i,2,1])/s[i]],1)
    i=k==3; q[i]=np.stack([(a[i,1,0]-a[i,0,1])/s[i],(a[i,0,2]+a[i,2,0])/s[i],(a[i,1,2]+a[i,2,1])/s[i],s[i]/4],1)
    return q.reshape(M.shape[:-2]+(4,))
def bake(nm):
    c=CL[nm]; Os,Cs,er=frames(nm); P=np.array([[o[k][0] for k in NAMES] for o in Os]); R=np.array([[o[k][1] for k in NAMES] for o in Os])
    br,pup,puff=(np.array([o['_v'][k] for o in Os]) for k in ('br','pup','puff'))
    ground=np.array([C['ground']>.5 for C in Cs])
    return save_clip(nm,c,P,R,br,pup,puff,ground,er)

def save_clip(nm,c,P,R,br,pup,puff,ground,er,**meta):
    """ワールド座標の骨から Blender の局所キーと、各形式に共通の検査用データを作る。"""
    n,K=P.shape[:2]
    r0=np.array([M0[k] for k in NAMES]); h0=np.array([H[k] for k in NAMES])
    B=R@r0[None]; pi_=[NAMES.index(PAR[k]) if PAR[k] else -1 for k in NAMES]; Q=np.empty((n,K,4)); L=np.zeros((n,K,3))
    for j,k in enumerate(NAMES):
        p=pi_[j]
        if p<0: lr=r0[j].T@B[:,j]; ll=(P[:,j]-h0[j])@r0[j]
        else:
            rel=r0[p].T@r0[j]; lr=rel.T@(np.swapaxes(B[:,p],1,2)@B[:,j]); d=np.einsum('nji,nj->ni',B[:,p],P[:,j]-P[:,p])-(h0[j]-h0[p])@r0[p]; ll=d@rel   # 親の骨の座標でのずれ→自分の座標
        Q[:,j]=mq(lr); 
        if k in LOCB: L[:,j]=ll
    for i in range(1,n): f=(Q[i]*Q[i-1]).sum(1)<0; Q[i][f]*=-1
    feet=[b+s for b in ('hand','foot') for s in S]
    plant=np.stack([P[:,NAMES.index(k)]+R[:,NAMES.index(k)]@(T[k]-H[k]) for k in feet],axis=1)
    np.savez(os.path.join(OUT,nm+'.npz'),names=np.array(NAMES),Q=Q.astype('f4'),L=L.astype('f4'),br=br,pup=pup,puff=puff,P=P.astype('f4'),R=R.astype('f4'),plant=plant,loop=c['loop'],speed=c['speed'] or 0.,rm=c['rm'],ja=c['ja'],extra=c['extra'],ground=ground,**meta,prop=c['prop'] or '',err=json.dumps({k:float(v) for k,v in er.items()}),nonlocal_loc=np.abs(np.where(np.isin(NAMES,LOCB)[None,:,None],0,L)).max())
    return f'{nm}:{n}'

def bake_jumps(motion_dir=None, *, only=None):
    """Web の解決済み骨を 60fps で取り込む。二度目の IK・揺れ補正は掛けない。"""
    from jump_filter import filter_jump, sample_jump
    from lm import SCALE
    tool = Path(__file__).resolve().parents[1] / 'web/tools/jumps.ts'
    command = ['node', '--experimental-transform-types', str(tool)]
    if motion_dir:
        command.append(motion_dir)
    data = json.loads(subprocess.check_output(command))
    if (data['names'] != NAMES or data['parent'] != [NAMES.index(PAR[k]) if PAR[k] else -1 for k in NAMES]
        or any(not np.allclose(data[field], [points[k] for k in NAMES], atol=1e-6, rtol=0)
               for field, points in [('head', H), ('tail', T)])
        or data['scale'] != SCALE or data['fps'] != 120):
        raise ValueError('Web と書き出し側の骨・縮尺・時間が一致しません。motion.json とリグを確認してください')
    if only:
        missing = only - {c['name'] for c in data['clips']}
        if missing:
            raise ValueError(f'未登録のジャンプ {sorted(missing)}')
    for clip in data['clips']:
        nm, rise, edge = clip['name'], clip['rise'], clip['edge']
        if only and nm not in only:
            continue
        if nm in CL:
            raise ValueError(f'既存の動作と名前が重複しています: {nm}')
        P, R, planted, (br, pup, puff), pads = sample_jump(clip['frames'], rise)
        filter_jump(P, R, planted, rise, edge, pads)
        if not (np.isfinite(P).all() and np.isfinite(R).all()):
            raise ValueError(f'{nm} に無効な姿勢があります')
        ground = planted.any(axis=1)
        prop = 'drop' if rise < 0 else 'platform' if rise > 0 else ''
        ja = '前へ跳ぶ' if not rise else f'{abs(rise)*100:.0f}cm の台' + ('から降りる' if rise < 0 else 'に登る')
        if nm == 'Jump_Righting_150':
            ja = '逆さから空中で身をひねって着地（高さ150cm）'
        desc = dict(ja=ja, loop=False, rm=True, prop=prop, speed=0., extra=True)
        print(save_clip(nm, desc, P, R, br, pup, puff, ground, {}, jump=np.array([rise, edge])))

if __name__=='__main__':
    os.environ.update(OMP_NUM_THREADS='1',OPENBLAS_NUM_THREADS='1',VECLIB_MAXIMUM_THREADS='1')
    if sys.argv[1:2] == ['--web-jumps']:
        bake_jumps(*sys.argv[2:])
        sys.exit(0)
    from concurrent.futures import ProcessPoolExecutor
    a=[x for x in sys.argv[1:] if x[0]!='-']; ks=[k for k in CL if (k in a) or (not a and not k.startswith('_'))]; ks.sort(key=lambda k:-CL[k]['n'])
    with ProcessPoolExecutor(10) as ex: print('baked',' '.join(ex.map(bake,ks)))
    selected = {k for k in a if k.startswith('Jump_') and k not in CL}
    if not _X and (not a or selected):
        bake_jumps(only=selected)
