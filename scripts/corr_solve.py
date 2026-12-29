"""四肢の補正シェイプ（陰関数スキニング方式）。 uv run --with numpy --with scipy python scripts/corr_solve.py   （KIJI_BUILD, KIJI_PX は rig_corr が渡す）
考え方: 静止時の体を関節の「親側の塊 A」と「子側の塊 B」に分け、B を関節の角度だけ回して A と合わせた立体の表面を目標にする。
A∪B は静止時に元の体と一致するので、余計なふくらみは出ない。曲げを小刻みに進めながら、皮膚を表面に乗せ、静止時の網目の比率に近づける。
だから深く曲げても、太ももや上腕の塊は体の外側に残り、皮膚は折れ込まない。結果: build/[px]cor_limb.npz"""
import os,sys,json,numpy as np; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from scipy.spatial import cKDTree; import scipy.sparse as sp; from scipy.sparse.linalg import splu; import cordef; from rig_corr import Skin,rotm,normals,volume,pinch,crease,edge_pairs,ss_,under
BD,PX=os.environ['KIJI_BUILD'],os.environ.get('KIJI_PX',''); KINDS=('hip_mid','hip_flex','hip_ext','knee_mid','knee_flex','hock_flex','shoulder_flex','shoulder_ext','elbow_mid','elbow_flex','wrist_flex','sitfold','legfold'); ss=ss_
def load():
    d=np.load(os.path.join(BD,PX+'skin.npz')); J={k:(v[0],np.array(v[1]),np.array(v[2])) for k,v in json.load(open(os.path.join(BD,PX+'skeleton.json'))).items()}; rest=json.load(open(os.path.join(BD,PX+'rest.json'))); return d,J,rest
class Body:
    """静止時の体の符号付き距離（面の点と法線から。負=内側）"""
    def __init__(s,v,tri):
        a,b,c=v[tri[:,0]],v[tri[:,1]],v[tri[:,2]]; n=np.cross(b-a,c-a); l=np.linalg.norm(n,axis=1); k=l>1e-12; s.q=np.concatenate([(a+b+c)[k]/3,(4*a+b+c)[k]/6,(a+4*b+c)[k]/6,(a+b+4*c)[k]/6]); vn=normals(v,tri); nn=lambda w:(lambda m:m/np.linalg.norm(m,axis=1,keepdims=True))(sum(vn[tri[:,i]]*w[i] for i in range(3))[k]); s.n=np.concatenate([nn((1,1,1)),nn((4,1,1)),nn((1,4,1)),nn((1,1,4))]); s.t=cKDTree(s.q)
    def __call__(s,p):
        d,i=s.t.query(p,k=8); w=np.exp(-(d**2-d[:,:1]**2)/.0035**2); w/=w.sum(1,keepdims=True); n=s.n[i]; f=(w*np.einsum('nki,nki->nk',p[:,None]-s.q[i],n)).sum(1); g=(w[...,None]*n).sum(1); far=np.sign(f)*np.sqrt(np.maximum(d[:,0]**2,1e-14)); f=np.where(np.abs(f)<.004,f,far); return f,g/np.maximum(np.linalg.norm(g,axis=1,keepdims=True),1e-9)
def cap(p,a,b,ra,rb):
    d=b-a; t=np.clip((p-a)@d/(d@d),0,1); q=p-a-t[:,None]*d; l=np.linalg.norm(q,axis=1); return l-(ra+(rb-ra)*t),q/np.maximum(l,1e-9)[:,None]
def pl(p,o,n): n=n/np.linalg.norm(n); return (p-o)@n,np.broadcast_to(n,p.shape)
def smin(a,b,k):
    """なめらかな和。向きがそろった面どうしでは混ぜない（静止時の面を変えない）"""
    (f,m),(g,n)=a,b; kk=np.maximum(k*(1-ss(.35,.96,(m*n).sum(1))),1e-6); h=np.clip(.5+.5*(g-f)/kk,0,1); r=g*(1-h)+f*h-kk*h*(1-h); q=n*(1-h)[:,None]+m*h[:,None]; return r,q/np.maximum(np.linalg.norm(q,axis=1,keepdims=True),1e-9)
def smax(a,b,k): r,q=smin((-a[0],-a[1]),(-b[0],-b[1]),k); return -r,-q
hard=lambda a,b:tuple(np.where((c:=(a[0]<b[0]))[(...,)+(None,)*(x.ndim-1)],x,y) for x,y in zip(a,b))
def frame(n): a=np.where(np.abs(n[:,:1])<.7,[[1.,0,0]],[[0,1.,0]]); t=np.cross(n,a); t/=np.linalg.norm(t,axis=1,keepdims=True); return np.stack([t,np.cross(n,t),n],2)
def beyond(c,J,b):
    """関節 b の 3cm 先で塊を切る"""
    d=J[b][2]-J[b][1]; d=d/np.linalg.norm(d); o=J[b][1]+d*.030; return lambda p:smax(c(p),pl(p,o,d),.006)
def shapes(kind,J,v,zone):
    """(A の切り口, B の切り口, なじませ幅)。切り口は負=残す側"""
    P=lambda k:J[k+'_l'][1]; T=lambda k:J[k+'_l'][2]; sk=zone==0
    ys=np.arange(-.36,.20,.01); mid=sk&(np.abs(v[:,0])<.010)&(v[:,2]<.38); zc=np.array([v[mid&(np.abs(v[:,1]-y)<.009),2].min() if (mid&(np.abs(v[:,1]-y)<.009)).any() else np.nan for y in ys]); ok=~np.isnan(zc); zc=np.interp(ys,ys[ok],zc[ok]); zc=np.convolve(np.pad(zc,3,mode='edge'),np.ones(7)/7,'valid'); z0=np.interp(-.27,ys,zc); zc=np.where(ys<-.27,np.minimum(zc,z0+.25*(-.27-ys)),zc)      # 胴の下端（正中線）
    def trunk(p): return hard(trunk_(p),pl(p,np.array([-.003,0,0]),np.array([1.,0,0])))      # 反対側の脚は胴の側に含める
    def trunk_(p): z=np.interp(p[:,1],ys,zc)+7*p[:,0]**2; n=np.stack([14*p[:,0],np.zeros(len(p)),-np.ones(len(p))],1); n/=np.linalg.norm(n,axis=1,keepdims=True); return (z-p[:,2])*-n[:,2],n
    if kind in('sitfold','legfold'): h=shapes('hip_flex',J,v,zone); k=shapes('knee_flex',J,v,zone); return [h[0],beyond(h[1],J,'calf_l'),beyond(k[1],J,'foot_l')],(.022,.012)
    if kind.startswith('hip'):
        c,k=P('thigh'),P('calf'); isc=np.array([.045,.148,.318]); return trunk,lambda p:smax(hard(hard(cap(p,c,k,.046,.050),cap(p,isc,k+[0,.055,.0],.022,.034)),pl(p,k+[0,0,.004],np.array([0,0,1.]))),pl(p,np.array([.014,0,0]),np.array([-1.,0,0])),.010),.022
    if kind.startswith('shoulder'):
        c,k=P('upperarm'),P('forearm'); return trunk,lambda p:smax(hard(cap(p,c,k,.026,.030),pl(p,k+[0,0,.004],np.array([0,0,1.]))),pl(p,np.array([.026,0,0]),np.array([-1.,0,0])),.010),.024
    a,j,e,kb,conv={'knee':('thigh','calf','foot',.010,(0,-1,0)),'hock':('calf','foot','toes',.006,(0,1,0)),'elbow':('upperarm','forearm','hand',.010,(0,1,0)),'wrist':('forearm','hand','finger_02',.005,(0,-1,0))}[kind.split('_')[0]]
    o=P(j); d1=o-P(a); d2=P(e)-o; n=d1/np.linalg.norm(d1)+d2/np.linalg.norm(d2); n/=np.linalg.norm(n); q=v-o; near=sk&(np.abs(q@n)<.014)&(np.linalg.norm(q,axis=1)<.07)&(v[:,0]>.01); cv=np.array(conv,float); cv-=n*(cv@n); cv/=np.linalg.norm(cv); u=q@cv; lat=np.linalg.norm(q-np.outer(q@n,n)-np.outer(u,cv),axis=1); R=np.percentile(u[near&(lat<.012)&(u>0)],50) if (near&(lat<.012)&(u>0)).any() else .015; R=float(np.clip(R*(.88 if kind[:5]=='elbow' else 1.04),.008,.034)); 
    ball=lambda p:cap(p,o,o+1e-6,R,R); return (lambda p:hard(pl(p,o,n),ball(p))),(lambda p:hard(pl(p,o,-n),ball(p))),kb
def q2r(q): w,x,y,z=q; return np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])
def solve(item):
    nm,b,kind,base=item; combo=kind in dict(cordef.COMBO); d,J,rest=load(); v,tri,E,zone,W=d['v'].astype(float),d['tri'],d['edges'],d['zone'],d['W'].astype(float); names=[str(x) for x in d['names']]; sk=Skin(J,rest,W,names,v,tri,E); ix={k:i for i,k in enumerate(names)}; n=len(v); body=Body(v,tri); sh=shapes(kind,J,v,zone); bn,axn,full=b[0]; AX_=dict(X=np.eye(3)[0],Y=np.eye(3)[1],Z=np.eye(3)[2])
    PQ=(lambda f:{k:cordef.pose_q(np.array(cordef.POSE[kind][k[:-2]])*f) for k,_,_ in b}) if combo else (lambda f:{k:cordef.pose_q([x*f*(a==c) for c in 'XYZ']) for k,a,x in b})
    at=lambda f:{k:q2r(q) for k,q in PQ(f).items()}
    sub=lambda k:W[:,[ix[c] for c in names if c==k or under(J,c,k)]].sum(1); near=np.max([4*w*(1-w) for w in(sub(k) for k,_,_ in b)],0)*(zone==0); i=np.concatenate([E[:,0],E[:,1]]); j=np.concatenate([E[:,1],E[:,0]]); deg=np.maximum(np.bincount(i,minlength=n),1); rng=np.clip(near*8,0,1)
    grow=dict(hip=9,shoulder=9,knee=7,elbow=7,hock=6,wrist=5,legfold=9,sitfold=9)[kind.split('_')[0]]
    for _ in range(grow): rng=np.maximum(rng,.45*rng+.55*np.bincount(i,rng[j],n)/deg)
    # 次の関節より先（膝を解くときの足など）は動かさず、塊にも含めない。先の関節は実際には同時に曲がるので、ここで当たりを取ると壊れる
    nx=dict(hip='calf_l',shoulder='forearm_l',knee='foot_l',elbow='hand_l',legfold='foot_l',sitfold='foot_l').get(kind.split('_')[0]); far=np.ones(n)
    if nx: far=1-ss(.05,.55,sub(nx))
    if combo: parts,kbs=[(None,sh[0][0])]+[(k,c) for (k,_,_),c in zip(b,sh[0][1:])],sh[1]
    else: parts,kbs=[(None,sh[0]),(bn,beyond(sh[1],J,nx) if nx else sh[1])],(sh[2],)
    H=J[bn][1]; k_in=dict(hip=.016,shoulder=.016,legfold=.014,sitfold=.014).get(kind.split('_')[0],.010)
    def tgt(p,P,R):
        r=None
        for i_,(k,c) in enumerate(parts):
            q=p if k is None else (p-P[k])@R[k]+J[k][1]; f,g=body(q); f,g=smax((f,g),c(q),k_in); g=g if k is None else g@R[k].T; r=(f,g) if r is None else smin(r,(f,g),kbs[i_-1])
        return r
    P,R=sk.pose(at(1.)); x,_=sk.blend(P,R); reach=near.copy()
    for _ in range(grow+16): reach=np.maximum(reach,np.where(np.bincount(i,reach[j],n)>1e-3,1.,0.))
    c_=np.nonzero((reach>0)&(zone==0))[0]; f_,_=tgt(x[c_],P,R); bur=np.zeros(n); bur[c_[f_<-.0012]]=1.      # 曲げきったときに埋もれる皮膚
    for _ in range(4): bur=np.maximum(bur,.3*bur+.7*np.bincount(i,bur[j],n)/deg)
    rng=np.maximum(rng,np.clip(bur*1.5,0,1))
    for _ in range(4): rng=.5*rng+.5*np.bincount(i,rng[j],n)/deg
    RD=dict(thigh=(.175,.215),upperarm=(.150,.190),calf=(.052,.080),forearm=(.050,.076),foot=(.034,.052),hand=(.030,.046)); RD.update(calf=(.085,.120),forearm=(.085,.120)) if combo else None; far=far*np.max([(1-ss(*RD[k[:-2]],np.linalg.norm(v-J[k][1],axis=1)))*(1. if j_ or not combo else 1-ss(.5,.95,sub(b[1][0]))) for j_,(k,_,_) in enumerate(b)],0)*(1-ss(.385,.410,v[:,2]))      # 関節の近くだけ。背すじには触れない
    rng=np.clip(rng*2.5,0,1)*(zone==0)*far; act=np.nonzero(rng>1e-3)[0]; na_=len(act); loc=np.full(n,-1); loc[act]=np.arange(na_)
    # できるだけ剛体（ARAP）：網目の一つ一つの大きさと形を保ちながら、目標の表面に乗る位置を解く。伸び縮みが広い範囲に散り、裏返りが起きない
    ke=(loc[i]>=0); ei,ej=i[ke],j[ke]; e0=v[ei]-v[ej]; wt=1/np.maximum(np.linalg.norm(e0,axis=1),1.5e-3); wt/=wt.mean(); li=loc[ei]; lj=loc[ej]; dg=np.bincount(li,wt,na_); inn=lj>=0; beta=.12*dg; Lp=sp.csc_matrix((-wt[inn],(li[inn],lj[inn])),(na_,na_))+sp.diags(dg+beta); lu=splu(Lp.tocsc())
    F0=frame(normals(v,tri)[act]); dl=np.zeros_like(v); K=max(5,int(max(abs(x) for _,_,x in b)/8)); from_=lambda f:sum(np.float64(cordef.value(n_,b_,k_,lambda q:A_.get(q,np.array([1.,0,0,0])),cordef.POW))*D_ for n_,b_,k_,D_ in base) if (A_:=PQ(f)) and base else np.zeros_like(v)
    for s_ in range(1,K+1):
        P,R=sk.pose(at(s_/K)); x,M=sk.blend(P,R); d0=from_(s_/K); y=x+np.einsum('nij,nj->ni',M,dl+d0)
        for r in range(16 if s_<K else 80):
            d_=y[ei]-y[ej]; C=np.zeros((na_,3,3)); ww=wt[:,None]*d_
            for c in range(3):
                for k in range(3): C[:,c,k]=np.bincount(li,ww[:,c]*e0[:,k],na_)
            f,g=tgt(y[act],P,R); G_=frame(g); c2=np.einsum('nia,nij,njb->nab',G_,C,F0); an=np.arctan2(c2[:,1,0]-c2[:,0,1],c2[:,0,0]+c2[:,1,1]); ca,sa=np.cos(an),np.sin(an); Z=np.zeros((na_,3,3)); Z[:,0,0]=ca; Z[:,1,1]=ca; Z[:,1,0]=sa; Z[:,0,1]=-sa; Z[:,2,2]=1; Ro=np.einsum('nia,nab,njb->nij',G_,Z,F0)      # 回転は面の中だけで合わせ、表裏は必ず目標の面の向きにする
            Rj_=np.where(inn[:,None,None],Ro[np.maximum(lj,0)],Ro[li]); rhs=wt[:,None]*np.einsum('nij,nj->ni',.5*(Ro[li]+Rj_),e0); rhs[~inn]+=wt[~inn,None]*y[ej[~inn]]
            t_=y[act]-np.clip(f,-.012,.012)[:,None]*g; B=np.stack([np.bincount(li,rhs[:,c],na_) for c in range(3)],1)+beta[:,None]*t_; y[act]=lu.solve(B)
        for r in range(3): f,g=tgt(y[act],P,R); y[act]-=(np.clip(f,-.006,.006)*.9)[:,None]*g
        if s_==K:                                                    # 残った裏返り・細い折り目だけを、開くまでならす
            ta=tri[(rng[tri]>1e-3).any(1)]
            for r in range(160 if combo else 60):
                _,gg=tgt(y[act],P,R); gn=np.zeros_like(y); gn[act]=gg; fn=np.cross(y[ta[:,1]]-y[ta[:,0]],y[ta[:,2]]-y[ta[:,0]]); fa=np.linalg.norm(fn,axis=1); fn/=np.maximum(fa,1e-15)[:,None]; bt=((fn*gn[ta].sum(1)).sum(1)<.9)&(np.abs(gn[ta]).sum((1,2))>0); bad=np.zeros(n); bad[ta[bt].ravel()]=1.
                if not bt.any(): break
                for _ in range(3): bad=np.maximum(bad,.8*np.bincount(i,bad[j],n)/deg*(deg>0))
                av_=np.stack([np.bincount(i,y[j,c],n) for c in range(3)],1)/deg[:,None]; y+=(.7*np.clip(bad,0,1)*np.clip(rng*4,0,1))[:,None]*(av_-y); f,g=tgt(y[act],P,R); y[act]-=(np.clip(f,-.004,.004)*(bad[act]>0))[:,None]*g
        yb=x+np.einsum('nij,nj->ni',M,d0); y=yb+(y-yb)*rng[:,None]; dl=np.zeros_like(v); dl[act]=np.linalg.solve(M[act]+np.eye(3)*1e-4,(y[act]-yb[act])[...,None])[...,0]
    for r in range(5):                                               # ずれの場をならす（ほかの関節の補正と重なっても荒れないように）
        av_=np.stack([np.bincount(i,dl[j,c],n) for c in range(3)],1)/deg[:,None]; dl+=(.5*(rng>1e-3))[:,None]*(av_-dl)
    f,_=tgt(y[act],P,R); res=float(np.abs(f[rng[act]>.95]).max()*1e3); l=np.linalg.norm(dl,axis=1); dl*=np.minimum(1,.075/np.maximum(l,1e-9))[:,None]; dl[l<2e-5]=0
    ep=edge_pairs(tri); V0=volume(v,tri); sel=near>.15; Rn=np.einsum('nij,nj->ni',M,normals(v,tri)); z=sk.lbs(P,R,dl+d0); x=x if not combo else yb; return nm,dl,dict(volume_before=volume(x,tri)/V0,volume_after=volume(z,tri)/V0,pinch_before=pinch(x,v,tri,sel,Rn),pinch_after=pinch(z,v,tri,sel,Rn),crease_before=crease(x,v,tri,ep,sel),crease_after=crease(z,v,tri,ep,sel),push_mm=res,max_mm=float(np.linalg.norm(dl,axis=1).max()*1e3))
if __name__=='__main__':
    from concurrent.futures import ProcessPoolExecutor
    its=[x for x in cordef.items() if x[2] in KINDS and not x[0].endswith('_r')]; cb=dict(cordef.COMBO)
    with ProcessPoolExecutor(8) as ex:
        R=list(ex.map(solve,[(*x,None) for x in its if x[2] not in cb])); D={r[0]:r[1] for r in R}; R+=list(ex.map(solve,[(*x,[(n_,b_,k_,D[n_]) for n_,b_,k_ in its if n_ in D and b_[0][0] in [q[0] for q in x[1]]]) for x in its if x[2] in cb]))
    # 座りと伏せの両方で、二つの差分の重ね合わせがそれぞれの答えに一致するよう振り分ける
    cs=[x for x in its if x[2] in cb]; A=np.array([[float(cordef.value(n_,b_,k_,lambda q:cordef.pose_q(cordef.POSE[p[2]][q[:-2]]),cordef.POW)) for n_,b_,k_ in cs] for p in cs]); print('重ね合わせ',A.round(2).tolist()); I=[[r[0] for r in R].index(x[0]) for x in cs]; X=np.linalg.solve(A,np.array([R[i][1] for i in I]).reshape(len(cs),-1)).reshape(len(cs),-1,3)
    for i,x in zip(I,X): R[i]=(R[i][0],x,R[i][2])
    np.savez_compressed(os.path.join(BD,PX+'cor_limb.npz'),names=np.array([r[0] for r in R]),D=np.array([r[1] for r in R],'f4'),rep=json.dumps([r[2] for r in R]))
