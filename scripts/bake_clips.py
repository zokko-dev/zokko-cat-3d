"""クリップを骨の局所値へ標本化して npz に書く（numpy のみ・並列）。 python bake_clips.py [名前...]
出力 build/[proxy_]clips/名前.npz : names, Q(フレーム,骨,4), L(フレーム,骨,3), S(フレーム,3 胸郭の拡大), br, pup, P(世界位置), R(世界回転), 接地情報"""
import sys,os,json,numpy as np
from catpose import *; from catpose import _B,_X
import clips; from clips import CL,frames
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
    c=CL[nm]; Os,Cs,er=frames(nm); n=len(Os); K=len(NAMES); P=np.array([[o[k][0] for k in NAMES] for o in Os]); R=np.array([[o[k][1] for k in NAMES] for o in Os]); r0=np.array([M0[k] for k in NAMES]); h0=np.array([H[k] for k in NAMES])
    B=R@r0[None]; pi_=[NAMES.index(PAR[k]) if PAR[k] else -1 for k in NAMES]; Q=np.empty((n,K,4)); L=np.zeros((n,K,3))
    for j,k in enumerate(NAMES):
        p=pi_[j]
        if p<0: lr=r0[j].T@B[:,j]; ll=(P[:,j]-h0[j])@r0[j]
        else:
            rel=r0[p].T@r0[j]; lr=rel.T@(np.swapaxes(B[:,p],1,2)@B[:,j]); d=np.einsum('nji,nj->ni',B[:,p],P[:,j]-P[:,p])-(h0[j]-h0[p])@r0[p]; ll=d@rel   # 親の骨の座標でのずれ→自分の座標
        Q[:,j]=mq(lr); 
        if k in LOCB: L[:,j]=ll
    for i in range(1,n): f=(Q[i]*Q[i-1]).sum(1)<0; Q[i][f]*=-1
    br=np.array([o['_v']['br'] for o in Os]); pup,puff=(np.array([o['_v'][k] for o in Os]) for k in('pup','puff'))
    plant=np.array([[ (Os[i][b+s][0]+Os[i][b+s][1]@(T[b+s]-H[b+s])) for b in('hand','foot') for s in S] for i in range(n)])      # 接地の基準点（前左,前右,後左,後右）
    np.savez(os.path.join(OUT,nm+'.npz'),names=np.array(NAMES),Q=Q.astype('f4'),L=L.astype('f4'),br=br,pup=pup,puff=puff,P=P.astype('f4'),R=R.astype('f4'),plant=plant,loop=c['loop'],speed=c['speed'] or 0.,rm=c['rm'],ja=c['ja'],extra=c['extra'],ground=np.array([C['ground']>.5 for C in Cs]),prop=c['prop'] or '',err=json.dumps({k:float(v) for k,v in er.items()}),nonlocal_loc=np.abs(np.where(np.isin(NAMES,LOCB)[None,:,None],0,L)).max())
    return f'{nm}:{n}'
if __name__=='__main__':
    os.environ.update(OMP_NUM_THREADS='1',OPENBLAS_NUM_THREADS='1',VECLIB_MAXIMUM_THREADS='1')
    from concurrent.futures import ProcessPoolExecutor
    a=[x for x in sys.argv[1:] if x[0]!='-']; ks=[k for k in CL if (k in a) or (not a and not k.startswith('_'))]; ks.sort(key=lambda k:-CL[k]['n'])
    with ProcessPoolExecutor(10) as ex: print('baked',' '.join(ex.map(bake,ks)))
