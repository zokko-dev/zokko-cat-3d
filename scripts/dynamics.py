"""動きの仕上げ：重心→胸→頭の順に遅れて伝わる二次動力学と、尾・耳・毛の慣性シミュレーション。"""
import numpy as np; from catpose import *
def second(X,dt,f,z,r,loop,sub=4):
    """2次系 y''=... で目標 X(n,k) を追いかける。f:Hz, z:減衰, r:出だしの勢い"""
    k1=z/(np.pi*f); k2=1/(2*np.pi*f)**2; k3=r*z/(2*np.pi*f); n=len(X); h=dt/sub; y=X[0].copy(); v=np.zeros_like(y); Y=np.zeros_like(X); cyc=4 if loop else 1; m=n-1 if loop else n
    for c in range(cyc):
        for i in range(m if loop else n):
            a=X[i-1] if i or loop else X[0]; a=X[(i-1)%m] if loop else a; b=X[i]
            for s in range(sub): x=a+(b-a)*(s+1)/sub; xd=(b-a)/dt; y=y+h*v; v=v+h*(x+k3*xd-y-k1*v)/k2
            Y[i]=y
    if loop: Y[-1]=Y[0]
    return Y
FOL=dict(pel_p=(6.5,.80,.7),pel_q=(6.0,.80,.7),che_p=(5.2,.70,.8),che_q=(4.8,.70,.8),hd_p=(4.6,.68,1.0),hd_q=(4.2,.72,1.0))
ALL=tuple(FOL)
def follow(Cs,dt,loop,stiff=1.,skip=()):
    """制御値の列に遅れと揺り戻しを与える（足先は触らない）"""
    out=[dict(c) for c in Cs]
    for k,(f,z,r) in FOL.items():
        if k in skip: continue
        X=np.array([c[k] for c in Cs])
        if isq(k):
            for i in range(1,len(X)):
                if X[i]@X[i-1]<0: X[i]*=-1
            if loop and X[0]@X[-1]<0: X[-1]=X[0]
        Y=second(X,dt,f*stiff,z,r,loop)
        for i,o in enumerate(out): o[k]=Y[i]/np.linalg.norm(Y[i]) if isq(k) else Y[i]
    return out
def limit(d,prv,mx):
    """隣の尾の骨との折れを mx 度までに抑える"""
    c=float(np.clip(d@prv,-1,1)); m=np.radians(mx)
    if c>=np.cos(m): return d
    n=d-prv*c; l=np.linalg.norm(n); return d if l<1e-9 else prv*np.cos(m)+n/l*np.sin(m)
def even(d,times=2):
    """尾の骨の向き d(8,3) を隣どうしでならし、1 か所で折れずに全体で弧を描かせる。付け根の向きは変えない"""
    for _ in range(times):
        a=d.copy(); a[1:-1]=.25*d[:-2]+.5*d[1:-1]+.25*d[2:]; a[-1]=.3*d[-2]+.7*d[-1]; d=a/np.maximum(np.linalg.norm(a,axis=1,keepdims=True),1e-9)
    return d
def simulate(Os,Cs,dt,loop,tailk=1.,furk=1.,sub=6):
    """尾：慣性をもつ鎖。耳・毛：質点ばね。Os は solve() の結果の列（その場で書き換える）"""
    n=len(Os); m=n-1 if loop else n; cyc=4 if loop else 1; L=np.array([np.linalg.norm(T[b]-H[b]) for b in TAIL]); base=np.array([o['tail_01'][0] for o in Os]); tg=np.array([[o[b][1]@nrm(T[b]-H[b]) for b in TAIL] for o in Os]); gr=np.array([c['ground'] for c in Cs])
    fi=np.linspace(4.6,2.1,8)*tailk; w=2*np.pi*fi; zt=np.linspace(.80,.55,8); X=np.zeros((8,3)); p=base[0].copy()
    for i in range(8): X[i]=p+tg[0,i]*L[i]; p=X[i]
    bend=np.concatenate([np.full((n,1),60.),24+np.degrees(np.arccos(np.clip((tg[:,1:]*tg[:,:-1]).sum(2),-1,1)))],1)      # 目標の曲がりより24度までしか余計に折れない
    Vv=np.zeros((8,3)); h=dt/sub; TX=np.zeros((n,8,3))
    pts={'ear_l':('head',np.array(META['ear_tip']),7.0,.36),'ear_r':('head',np.array(META['ear_tip'])*[-1,1,1],7.0,.36),'belly':('spine_01',H['belly']+[0,0,-.05],3.6,.26),'fur_pelvis':('pelvis',np.array([0,.09,.24]),3.1,.30),'fur_spine':('spine_02',np.array([0,-.05,.23]),2.8,.28),'fur_chest':('chest',np.array([0,-.33,.30]),3.0,.28),'fur_neck':('neck_01',np.array([0,-.36,.42]),3.4,.30)}
    tp={k:np.array([o[b][0]+o[b][1]@(q-H[b]) for o in Os]) for k,(b,q,_,_) in pts.items()}; px={k:tp[k][0].copy() for k in pts}; pv={k:np.zeros(3) for k in pts}; PX={k:np.zeros((n,3)) for k in pts}
    for c in range(cyc):
        for i in range(m):
            j=(i-1)%m if loop else max(i-1,0)
            for s in range(sub):
                a=(s+1)/sub; pn=base[j]+(base[i]-base[j])*a; vb=(base[i]-base[j])/dt; q=pn; vq=vb; prv=nrm(tg[j,0]+(tg[i,0]-tg[j,0])*a)
                for e in range(8):
                    t=nrm(tg[j,e]+(tg[i,e]-tg[j,e])*a); tar=q+t*L[e]; ac=w[e]**2*(tar-X[e])-2*zt[e]*w[e]*(Vv[e]-vq); old=X[e].copy(); Vv[e]=Vv[e]+ac*h; Nx=X[e]+Vv[e]*h; Nx=q+limit(nrm(Nx-q),prv,bend[i,e] if e else 60.)*L[e]
                    if gr[i]>.5 and Nx[2]<.030-.0012*e: Nx[2]=.030-.0012*e; Nx=q+nrm(Nx-q)*L[e]
                    Vv[e]=(Nx-old)/h; X[e]=Nx; prv=nrm(Nx-q); q=Nx; vq=Vv[e]*.85+vb*.15
                for k,(b,_,f,z) in pts.items(): x=tp[k][j]+(tp[k][i]-tp[k][j])*a; vt=(tp[k][i]-tp[k][j])/dt; W=2*np.pi*f; pv[k]=pv[k]+h*(W*W*(x-px[k])-2*z*W*(pv[k]-vt)); px[k]=px[k]+h*pv[k]
            TX[i]=X
            for k in pts: PX[k][i]=px[k]
    if loop:
        TX[-1]=TX[0]
        for k in pts: PX[k][-1]=PX[k][0]
    g=np.array([0,0,-1.])
    for i,o in enumerate(Os):
        D=o['pelvis'][1]; p=base[i]; dr=np.diff(np.concatenate([base[i][None],TX[i]]),axis=0); dr=even(dr/np.linalg.norm(dr,axis=1,keepdims=True))
        for e,b in enumerate(TAIL):
            if gr[i]>.5: lo=.030-.0012*e; z=np.clip((lo-p[2])/L[e],-.98,.98); q=dr[e]; dr[e]=q if q[2]>=z else nrm(V(q[0],q[1],0))*np.sqrt(1-z*z)+V(0,0,z)      # ならした後も床の上に保つ
            D=align(D@(T[b]-H[b]),dr[e])@D; o[b]=(p,D); p=p+D@(T[b]-H[b])
        for s in S:
            k='ear'+s; q0=o['ear_01'+s][0]; d0=tp[k][i]-q0; l0=np.linalg.norm(d0); dv=PX[k][i]-tp[k][i]; lv=np.linalg.norm(dv); R=align(d0,d0+dv*(.012*np.tanh(lv/.012)/max(lv,1e-9))); e_=R@d0; a1=o['ear_01'+s][1]; F=np.eye(3); dip=.022-q0[2]-e_[2]
            if gr[i]>.5 and dip>0:                                              # 床に触れた耳は、長さを保ったまま外側へ寝る
                x=o['head'][1]@V(G[s],0,0); h=V(e_[0],e_[1],0)+V(x[0],x[1],0)*l0*min(1,dip/.02); dz=np.clip(.022-q0[2],-.98*l0,.98*l0); F=align(e_,nrm(h)*np.sqrt(l0*l0-dz*dz)+V(0,0,dz))
            o['ear_01'+s]=(q0,F@R@a1); q1=q0+F@R@a1@(H['ear_02'+s]-H['ear_01'+s]); o['ear_02'+s]=(q1,F@R@R@o['ear_02'+s][1])
        for f_,b in FURB:
            d=PX[f_][i]-tp[f_][i]; d=d*furk; R=o[b][1]; d=d+.011*(g-R@g)*furk; l=np.linalg.norm(d); d=d*(.018*np.tanh(l/.018)/max(l,1e-9)); o[f_]=(o[b][0]+d,R)
        dv=PX['belly'][i]-tp['belly'][i]; R=o['spine_01'][1]; dv=dv+.0045*(g-R@g); l=np.linalg.norm(dv); dv=dv*(.010*np.tanh(l/.010)/max(l,1e-9)); o['belly']=(o['belly'][0]+dv,o['belly'][1])
    return Os
