"""クリップの土台：定義の登録、補間、呼吸・瞬きなどの部品、書き出し用の標本化。時間は秒、60fps。"""
import numpy as np
from catpose import *
import loco; from loco import std,layer,Path,local,place
from dynamics import follow,simulate,ALL
FPS=60; CL={}; G0=9.8/.58                                                       # G0: 重力（作業寸法）
def clip(name,sec,loop=False,prop=None,speed=None,ja='',stiff=1.,skip=(),frames=False,rm=False,tailk=1.,extra=False):
    """sec:長さ(秒)。stiff:二次動力学の硬さ(大きいほど追従が速い), frames:制御値の列(60fps)を直接返す関数, rm:ルートが動く, speed:その場ループの進む速さ(作業寸法 m/s)"""
    def d(f): CL[name]=dict(n=int(round(sec*FPS)),sec=sec,loop=loop,fn=f,prop=prop,speed=speed,ja=ja,stiff=stiff,skip=skip,frames=frames,rm=rm,tailk=tailk,extra=extra); return f
    return d
def xclip(name,frames30,loop=False,**k): return clip(name,frames30/30,loop,extra=True,**k)      # 追加の動き。長さは 30fps のコマ数
pi=np.pi; sin=lambda x:np.sin(2*pi*x); cos=lambda x:np.cos(2*pi*x)
def ss(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def bump(x,c,w): u=np.clip(1-abs(x-c)/w,0,1); return u*u*(3-2*u)        # c を中心とする山
def add(C,**k):
    for a,v in k.items(): C[a]=C[a]+np.asarray(v,float) if isinstance(C[a],np.ndarray) else C[a]+v
    return C
def rot(C,key,p=0,y=0,r=0): C[key]=qmul(E(p,y,r),C[key]); return C
def _her(ts,X,i,w,hold):
    """キーで止まらない補間。隣と同じ値のキー、両端では速度 0"""
    h=ts[i+1]-ts[i]
    def tan(j):
        if j==0 or j==len(ts)-1 or hold(j-1,j) or hold(j,j+1): return X[j]*0
        a=(X[j]-X[j-1])/(ts[j]-ts[j-1]); b=(X[j+1]-X[j])/(ts[j+1]-ts[j]); m=(X[j+1]-X[j-1])/(ts[j+1]-ts[j-1]); return np.where(np.sign(a)*np.sign(b)>0,np.sign(m)*np.minimum(np.abs(m),2.6*np.minimum(np.abs(a),np.abs(b))),0.)
    t=w; return (2*t**3-3*t**2+1)*X[i]+(t**3-2*t**2+t)*h*tan(i)+(-2*t**3+3*t**2)*X[i+1]+(t**3-t**2)*h*tan(i+1)
PART={'pel':('pel_p','pel_q'),'che':('che_p','che_q'),'hd':('hd_p','hd_q'),'tail':('tail_e','tail_a','tail_q')}
def seq(t,keys,lift=.05,early=False,late=None):
    """[(時刻, ポーズ)] を滑らかに補間。lift>0 では、足の接地点が動く区間で足を持ち上げ左右をずらす。
    late={部位:割合}: その部位だけ動き出しを遅らせる（負なら先に動いて先に終わる）。体の各部が同時に動き出して同時に止まるのを防ぐ"""
    if late:
        C=seq(t,keys,lift,early)
        for p,d in late.items():
            Q=seq(float(np.clip((t-max(d,0))/(1-abs(d)),0,1)),keys,0.)
            for k in PART[p]: C[k]=Q[k]
        return hold_head(C)
    ts=[k[0] for k in keys]; K=[k[1] for k in keys]; i=int(np.clip(np.searchsorted(ts,t,side='right')-1,0,len(ts)-2)); A,B=K[i],K[i+1]; w=float(np.clip((t-ts[i])/(ts[i+1]-ts[i]),0,1)); C={}
    for k in A:
        X=[np.asarray(q[k],float) for q in K]
        if isq(k):
            X=[X[0]]+X[1:]
            for j in range(1,len(X)):
                if X[j]@X[j-1]<0: X[j]=-X[j]
        v=_her(ts,X,i,w,lambda a,b:np.allclose(X[a],X[b],atol=1e-6)); C[k]=v/np.linalg.norm(v) if isq(k) else (v if v.ndim else float(v))
    if lift<=0: return C
    for s in S:
        for p,q,extra in(('fp','f_q',('hp','elb','fcurl','splay')),('bp','b_q',('mp','knee','tcu'))):
            d=np.linalg.norm(A[p+s]-B[p+s])
            if d<.004: C[p+s]=A[p+s]+(B[p+s]-A[p+s])*w; continue
            a=((0,.52) if s=='_l' else (.20,.72)) if early>0 else ((.26,.80) if s=='_l' else (.46,1.)) if early<0 else ((0,.62) if s=='_l' else (.38,1.)); u=np.clip((w-a[0])/(a[1]-a[0]),0,1); v=u*u*(3-2*u); C[p+s]=A[p+s]+(B[p+s]-A[p+s])*v; C[q+s]=slerp(A[q+s],B[q+s],v)
            for e in extra: C[e+s]=A[e+s]+(B[e+s]-A[e+s])*v
            up=q2m(C[q+s])@V(0,0,1); h=min(1,d/.10)*lift*np.sin(pi*u)**2; C[p+s]=C[p+s]+up*h; C[q+s]=m2q(q2m(C[q+s])@Rx(28*np.sin(pi*u)**2*min(1,d/.10)))
    return C
def blinkat(C,t,ts,w=.035):
    b=max([bump(t,c,w) for c in ts]+[0]); 
    for s in S: C['blink'+s]=max(C['blink'+s],b)
    return C
def tail(C,e,a=None,q=None):
    C['tail_e']=np.array(e,float); C['tail_a']=np.array(a if a is not None else np.zeros(8),float)
    if q is not None: C['tail_q']=q
    return C
def wag(C,ph,amp,lag=.09,ev=0): i=np.arange(8); C['tail_a']=C['tail_a']+amp*np.sin(2*pi*(ph-lag*i))*(.35+.12*i); C['tail_e']=C['tail_e']+ev*np.sin(2*pi*(ph*1-.12*i+.2))*(.3+.1*i); return C
def ears(C,p=0,y=0,l=None,r=None,ro=0):
    """p:前(+)/後ろ(-)へ倒す, y:外(+)へ回す, ro:外(+)へ寝かせる"""
    
    e3=lambda v:np.concatenate([np.asarray(v,float),[0,0,0]])[:3]; C['ear_l']=C['ear_l']+e3(l if l is not None else (p,y,ro)); C['ear_r']=C['ear_r']+e3(r if r is not None else (p,y,ro)); return C
copyc=lambda C:{k:(v.copy() if isinstance(v,np.ndarray) else v) for k,v in C.items()}
MOUTH=np.array(META['mouth'])-H['head']
def mouth_to(C,target,p,y=0,r=0):
    """口先が target に来るよう頭を置く"""
    C['hd_q']=E(p,y,r); C['hd_p']=np.asarray(target,float)-q2m(C['hd_q'])@MOUTH; return C
def reach_head(C,soft=0.):
    """首の届かないぶん胸を、背骨の届かないぶん腰を、頭の方へ寄せる（顔を床・皿・体へ近づける姿勢で使う）。soft:胴が引かれ始める所を、この割合の幅でなめらかにする"""
    d=C['hd_p']-C['che_p']-q2m(C['che_q'])@(H['neck_01']-H['chest']); k=1-.95*NECK.L/np.linalg.norm(d); C['che_p']=C['che_p']+d*(max(0,k) if soft<=0 else soft*np.logaddexp(0,k/soft))
    d=C['che_p']-C['pel_p']-q2m(C['pel_q'])@(H['spine_01']-H['pelvis']); C['pel_p']=C['pel_p']+d*max(0,1-.985*SPINE.L/np.linalg.norm(d)); return C
def bear(C,u,plan,lead=.24,after=.20):
    """足を上げる前に、反対側の足へ体重を移しきり、下ろしてから戻す。plan=[(上げ始め, 下ろし終わり, 横へ移す量（+ が左。右足を上げるとき +）)]。胸は腰より少なく、頭はほとんど動かさず、同時に少し前へ出る"""
    d=[x*ss(a-lead,a+.01,u)*(1-ss(b-.03,b+after,u)) for a,b,x in plan]; x=sum(d); y=-.35*sum(abs(v) for v in d); add(C,pel_p=(x,y,-.10*abs(x)),che_p=(.75*x,y,-.06*abs(x)),hd_p=(.2*x,y,0)); return C
def steps(u,p,q,plan):
    """足の踏み替えの列。plan=[(始まり, 終わり, 行き先, 向き, 途中のふくらみ)]。戻り値=(位置, 向き, いま宙にある割合)"""
    air=0.
    for a,b,p1,q1,bow in plan:
        if u<=a: break
        w=min(1.,(u-a)/(b-a)); v=w*w*(3-2*w); h=np.sin(np.pi*w)**2; p=p+(np.asarray(p1,float)-p)*v+np.asarray(bow,float)*h; q=slerp(q,q1,v); air=h
    return p,q,air
def tr(t,keys):
    """[(時刻,値)] を、止まりを持つ滑らかな線で結ぶ"""
    if t<=keys[0][0]: return keys[0][1]
    for (a,x),(b,y) in zip(keys,keys[1:]):
        if t<=b: w=(t-a)/max(b-a,1e-9); w=w*w*(3-2*w); return x+(y-x)*w
    return keys[-1][1]
def blinks(C,t,ts,depth=1.):
    """瞬き：速く閉じ(0.09秒)、ゆっくり開く(0.20秒)。t は秒"""
    b=0.
    for c in ts: u=t-c; b=max(b,ss(-.09,0,u) if u<=0 else 1-ss(.03,.23,u))
    for s in S: C['blink'+s]=max(C['blink'+s],b*depth); C['brow'+s]-=.25*b*depth
    return C
def breath(C,t,T,depth=1.,lift=.0016):
    """呼吸：吸う4割、吐く5割、わずかな間。胸郭と脇腹が広がり、胸がほんの少し上がる"""
    p=(t/T)%1; b=ss(0,.42,p) if p<.42 else 1-ss(.42,.92,p); C['br']=C['br']+depth*b; C['che_p']=C['che_p']+V(0,0,lift*depth*b); C['hd_p']=C['hd_p']+V(0,0,.6*lift*depth*b); return C
def flick(t,c,w=.05): """耳や尾の速いはじき"""; u=(t-c)/w; return float(np.exp(-u*u)) if u<0 else float(np.exp(-u*1.1)*np.cos(u*2.2)) if u<8 else 0.
def saccade(t,keys):
    """視線：跳んで止まる。[(時刻,yaw,pitch)]"""
    v=V(*keys[0][1:])
    for (c,y,p) in keys[1:]: v=v+(V(y,p)-v)*ss(c,c+.055,t)
    return v
def hdrel(C,p=0,y=0,r=0,k=1.,off=(0,-.010,-.022)):
    """胸に付いた頭。向きは世界で p,y,r。頭を回すと首も少し寄る"""
    follow_head(C,V(*off)+V(.00045*y,-.00006*abs(y)-.0002*p,-.0005*p),k); C['hd_q']=E(p,y,r); return C
# ============================================================ 書き出し用の標本化
def frames(nm):
    """クリップ → 仕上げ済みの骨の変換の列（60fps）"""
    c=CL[nm]; m=c['n']; dt=1/FPS; Cs=c['fn']() if c['frames'] else [c['fn'](i/m) for i in range(m+1)]
    if c['loop'] and not c['frames']: Cs[-1]=dict(Cs[0])
    Cs=follow(Cs,dt,c['loop'],c['stiff'],c['skip']); er={}; Os=[]
    for C in Cs: o,e=solve(C); Os.append(o); er=e if not er else {k:(min if k[0]=='_' and len(k)==2 else max)(er[k],e[k]) for k in e}
    return simulate(Os,Cs,dt,c['loop'],c['tailk']),Cs,er
