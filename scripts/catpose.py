"""猫の全身ポーズソルバー（numpy のみ）。
座標: 猫は -Y を向く。+X=猫の左、+Z=上。回転は静止姿勢からの差分。pitch+ = 鼻が下、yaw+ = 左、roll+ = Y軸まわり。
制御値の辞書 C を solve(C) に渡すと、骨名→(位置, 差分回転行列) を返す。"""
import numpy as np, json, os, copy
_B=os.environ.get('KIJI_BUILD') or os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','build'); _X=os.environ.get('KIJI_PX')
if _X is None: _X='' if os.path.exists(os.path.join(_B,'skeleton.json')) else 'proxy_'      # 本番の骨が無い間は代役を使う
_d=json.load(open(os.path.join(_B,_X+'skeleton.json'))); META=json.load(open(os.path.join(_B,_X+'rig_meta.json')))
NAMES=list(_d); PAR={k:v[0] for k,v in _d.items()}; H={k:np.array(v[1]) for k,v in _d.items()}; T={k:np.array(v[2]) for k,v in _d.items()}
V=lambda *a:np.array(a,float); nrm=lambda a:a/max(np.linalg.norm(a),1e-12); I3=np.eye(3)
def Rx(d): a=np.radians(d); c,s=np.cos(a),np.sin(a); return np.array([[1,0,0],[0,c,-s],[0,s,c]])
def Ry(d): a=np.radians(d); c,s=np.cos(a),np.sin(a); return np.array([[c,0,s],[0,1,0],[-s,0,c]])
def Rz(d): a=np.radians(d); c,s=np.cos(a),np.sin(a); return np.array([[c,-s,0],[s,c,0],[0,0,1]])
def m2q(m):
    K=np.array([[m[0,0]-m[1,1]-m[2,2],0,0,0],[m[0,1]+m[1,0],m[1,1]-m[0,0]-m[2,2],0,0],[m[0,2]+m[2,0],m[1,2]+m[2,1],m[2,2]-m[0,0]-m[1,1],0],[m[2,1]-m[1,2],m[0,2]-m[2,0],m[1,0]-m[0,1],m[0,0]+m[1,1]+m[2,2]]])/3
    w,v=np.linalg.eigh(K); q=v[[3,0,1,2],np.argmax(w)]; return -q if q[0]<0 else q
def q2m(q): w,x,y,z=q/np.linalg.norm(q); return np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])
def E(p=0,y=0,r=0): return m2q(Rz(y)@Rx(p)@Ry(r))
def qmul(a,b): return m2q(q2m(a)@q2m(b))
def slerp(a,b,t):
    d=a@b
    if d<0: b=-b; d=-d
    if d>.9995: q=a+(b-a)*t; return q/np.linalg.norm(q)
    o=np.arccos(d); return (np.sin((1-t)*o)*a+np.sin(t*o)*b)/np.sin(o)
def align(a,b):
    """a を b へ向ける最小回転"""
    a,b=nrm(a),nrm(b); v=np.cross(a,b); c=a@b
    if c<-.99999: u=nrm(np.cross(a,[1,0,0]) if abs(a[0])<.9 else np.cross(a,[0,1,0])); return 2*np.outer(u,u)-I3
    K=np.array([[0,-v[2],v[1]],[v[2],0,-v[0]],[-v[1],v[0],0]]); return I3+K+K@K/(1+c)
S=('_l','_r'); G={'_l':1,'_r':-1}
HS=META['HS']; LUP,LLO=54.,21.                              # 目を閉じるときの上下のまぶたの角度（合わせ目は blink_fix で閉じる）
FB0=T['hand_l'].copy(); HB0=T['foot_l'].copy()                       # 足の接地の基準点（前・後）
def mx(v,s): return np.asarray(v,float)*[G[s],1,1]
HOFF=H['head']-H['chest']; NOPOS=('fur','tongue'); TAIL=[f'tail_0{i}' for i in range(1,9)]
TAIL_REL=[-22,-42,-52,-44,-24,0,20,34]                              # 立っているときの尾の仰角
def stand():
    C=dict(root_p=V(0,0,0),root_q=E(),pel_p=H['pelvis'].copy(),pel_q=E(),che_p=H['chest'].copy(),che_q=E(),hd_p=H['head'].copy(),hd_q=E(),jaw=0.,tong=0.,tcurl=0.,tside=0.,atl=0.,abd=0.,eye=V(0,0),tail_e=np.array(TAIL_REL,float),tail_a=np.zeros(8),tail_q=E(),ground=1.,br=0.,pup=.34,puff=0.)
    for s in S: C.update({'brow'+s:0.,'wsk'+s:V(0,0),'lip'+s:V(0,0),'snr'+s:0.,'lidl'+s:0.,'splayh'+s:0.,'dew'+s:0.,'fp'+s:mx(FB0,s),'f_q'+s:E(),'hp'+s:0.,'elb'+s:0.,'fcurl'+s:0.,'splay'+s:0.,'fclaw'+s:0.,'scap'+s:0.,'clz'+s:0.,'bp'+s:mx(HB0,s),'b_q'+s:E(),'mp'+s:0.,'knee'+s:0.,'tcu'+s:0.,'hclaw'+s:0.,'ear'+s:V(0,0,0),'blink'+s:0.})
    return C
def isq(k): return '_q' in k
def mix(A,B,w):
    return {k:(slerp(A[k],B[k],w) if isq(k) else A[k]+(B[k]-A[k])*w) for k in A}
def xform(C,R,o,tail=True):
    """面ごと回す（壁登り用）"""
    C=dict(C)
    for k in list(C):
        if k in('pel_p','che_p','hd_p') or k[:2] in('fp','bp'): C[k]=R@C[k]+o
        elif isq(k) and k!='root_q' and (tail or k!='tail_q'): C[k]=m2q(R@q2m(C[k]))
    return C
def mirror(C):
    D={}
    Q=lambda q:np.array([q[0],q[1],-q[2],-q[3]])
    for k,v in C.items():
        k2=k[:-2]+('_r' if k.endswith('_l') else '_l') if k[-2:] in S else k
        if isq(k): D[k2]=Q(v)
        elif k in('pel_p','che_p','hd_p','root_p') or k[:2] in('fp','bp'): D[k2]=v*[-1,1,1]
        elif k in('tail_a','tside','atl'): D[k2]=-v
        elif k=='eye': D[k2]=v*[-1,1]
        else: D[k2]=copy.copy(v)
    return D
def herm(p0,m0,p1,m1,t):
    t=np.asarray(t)[:,None]; return (2*t**3-3*t**2+1)*p0+(t**3-2*t**2+t)*m0+(-2*t**3+3*t**2)*p1+(t**3-t**2)*m1
_tt=np.linspace(0,1,33)
def curve(p0,d0,p1,d1,L,us):
    ch=np.linalg.norm(p1-p0); over=0.
    if ch>.997*L: over=ch-.997*L; p1=p0+(p1-p0)*(.997*L/ch)
    lo,hi=.02,4.
    f=lambda k:(lambda P:np.linalg.norm(np.diff(P,axis=0),axis=1))(herm(p0,d0*L*k,p1,d1*L*k,_tt))
    for _ in range(18):
        k=(lo+hi)/2
        if f(k).sum()<L: lo=k
        else: hi=k
    P=herm(p0,d0*L*k,p1,d1*L*k,_tt); s=np.concatenate([[0],np.cumsum(np.linalg.norm(np.diff(P,axis=0),axis=1))]); s/=s[-1]
    return np.stack([np.interp(us,s,P[:,i]) for i in range(3)],1),over
class Chain:
    def __init__(s,bones,end):
        s.b=bones; s.r=np.array([H[b] for b in bones]+[H[end]]); d=np.diff(s.r,axis=0); s.l=np.linalg.norm(d,axis=1); s.L=s.l.sum(); s.u=np.concatenate([[0],np.cumsum(s.l)])/s.L; s.d0=nrm(d[0]); s.d1=nrm(d[-1]); c,_=curve(s.r[0],s.d0,s.r[-1],s.d1,s.L,s.u); s.fix=s.r-c
    def __call__(s,p0,q0,p1,q1,out):
        R0,R1=q2m(q0),q2m(q1); P,over=curve(p0,R0@s.d0,p1,R1@s.d1,s.L,s.u); p=p0
        for i,b in enumerate(s.b):
            um=(s.u[i]+s.u[i+1])/2; D=q2m(slerp(q0,q1,um)); a=P[i]+q2m(slerp(q0,q1,s.u[i]))@s.fix[i]; e=P[i+1]+q2m(slerp(q0,q1,s.u[i+1]))@s.fix[i+1]
            D=align(D@(s.r[i+1]-s.r[i]),e-p)@D; out[b]=(p,D); p=p+D@(s.r[i+1]-s.r[i])
        return p,over
SPINE=Chain(['spine_01','spine_02','spine_03'],'chest'); NECK=Chain(['neck_01','neck_02'],'head')
def stay(o,p,L,top=.992,k=.035):
    """背骨・首が伸びきる手前で p を滑らかに止める。(位置, 届かない量)"""
    v=p-o; d=np.linalg.norm(v); w=k*L; a=top*L-w
    if d<=a: return p,0.
    r=a+w*(1-np.exp(-(d-a)/w)); return o+v/d*r,d-r
def hold_head(C):
    """頭を首の届く所まで引き戻す"""
    n=C['che_p']+q2m(C['che_q'])@(H['neck_01']-H['chest']); C['hd_p']=stay(n,C['hd_p'],NECK.L*.955,1.,.05)[0]; return C
def follow_head(C,off=(0,0,0),k=1.):
    """頭を胸に付ける。首の届かない位置は手前で止める"""
    C['hd_p']=C['che_p']+q2m(slerp(E(),C['che_q'],k))@HOFF+np.asarray(off,float); return hold_head(C)
def arc(C,p=0,y=0,r=0,frm='pel',hold=0.,n_=4):
    """背骨を一定の曲がりで反らせて、骨盤から見た胸（frm='pel'）または胸から見た骨盤の位置と向きを決める。
    p:丸める(+)/反る(-) の合計角度, y:左(+)右(-)への曲げ, r:ひねり"""
    ch=['spine_01','spine_02','spine_03','chest']; Rt=E(p,y,r); I=E(); r_=[H['pelvis']]+[H[k] for k in ch]; u=[.10,.36,.64,.90]
    if frm=='pel':
        q0=C['pel_q']; R0=q2m(q0); x=C['pel_p']+R0@(r_[1]-r_[0])
        for i in range(3): x=x+R0@q2m(slerp(I,Rt,u[i]+.13))@(r_[i+2]-r_[i+1])
        C['che_p']=x; C['che_q']=m2q(R0@q2m(Rt))
    else:
        R0=q2m(C['che_q'])@q2m(Rt).T; x=C['che_p'].copy()
        for i in(2,1,0): x=x-R0@q2m(slerp(I,Rt,u[i]+.13))@(r_[i+2]-r_[i+1])
        C['pel_q']=m2q(R0); C['pel_p']=x-R0@(r_[1]-r_[0])
    return C
def neck(C,p=0,y=0,r=0,hq=None,off=(0,0,0)):
    """首を胸から p,y だけ曲げて頭を置く。hq=頭の向き（世界。省くと首の先に従う）"""
    R0=q2m(C['che_q']); Rt=E(p,y,r); I=E(); x=C['che_p']+R0@(H['neck_01']-H['chest']); x=x+R0@q2m(slerp(I,Rt,.45))@(H['neck_02']-H['neck_01']); x=x+R0@q2m(slerp(I,Rt,.9))@(H['head']-H['neck_02']); C['hd_p']=x+np.asarray(off,float); C['hd_q']=m2q(R0@q2m(Rt)) if hq is None else hq; return C
def basis(d,ax): x=nrm(d); return np.stack([x,np.cross(ax,x),ax],1)        # ax=関節の蝶番の軸（d に直交）。折りたたみが90度を超えても裏返らない
class Limb:
    def __init__(s,a,b,c):
        s.A,s.B,s.C=H[a],H[b],H[c]; s.la=np.linalg.norm(s.B-s.A); s.lb=np.linalg.norm(s.C-s.B); s.dir=nrm(s.C-s.A); w=s.B-s.A; s.pole=nrm(w-s.dir*(w@s.dir)); ax=np.cross(s.dir,s.pole); s.B1=basis(s.B-s.A,ax); s.B2=basis(s.C-s.B,ax)
    def soft(s,d):
        """伸びきる手前で滑らかに頭打ちにする（膝・肘が急に伸びて弾けるのを防ぐ）。(使える長さ, 届かない量)"""
        L=s.la+s.lb; w=.030*L; a=.9915*L-w
        if d<=a: return d,0.
        r=a+w*(1-np.exp(-(d-a)/w)); return r,d-r
    def __call__(s,p,Rb,tgt,twist):
        """p=付け根, Rb=親の回転, tgt=手首/かかと"""
        v=tgt-p; d=np.linalg.norm(v); d2,over=s.soft(d); d2=max(d2,abs(s.la-s.lb)*1.05+.002); u=v/max(d,1e-9)
        loc=Rb.T@u; R=Rb@align(s.dir,loc); pole=R@s.pole
        if twist: a=np.radians(twist); pole=pole*np.cos(a)+np.cross(u,pole)*np.sin(a)
        ca=np.clip((s.la**2+d2**2-s.lb**2)/(2*s.la*d2),-1,1); kn=p+u*s.la*ca+pole*s.la*np.sqrt(1-ca*ca); end=p+u*d2
        ax=np.cross(u,pole); return basis(kn-p,ax)@s.B1.T,basis(end-kn,ax)@s.B2.T,kn,end,over
ARM={s:Limb('upperarm'+s,'forearm'+s,'hand'+s) for s in S}; LEG={s:Limb('thigh'+s,'calf'+s,'foot'+s) for s in S}
FURB=(('fur_pelvis','pelvis'),('fur_spine','spine_02'),('fur_chest','chest'),('fur_neck','neck_01'))
SOLEF={s:(np.array(META['sole_f'])*[G[s],1,1]) for s in S}; SOLEH={s:(np.array(META['sole_h'])*[G[s],1,1]) for s in S}
def flat_ang(R,p,piv,pts,gr,Rs):
    k=float(np.clip((Rs[2,2]-.55)/.35,0,1)); k=k*k*(3-2*k)*float(np.clip(gr,0,1))
    if k<=0: return 0.
    thr=min(.0008,pts[:,2].min()-.0005); lowz=lambda a:(p[2]+((pts-piv)@(R@Rx(a)).T)[:,2]).min()
    if lowz(0.)>=thr: return 0.
    lo,hi=0.,55.
    for _ in range(11):
        m=(lo+hi)/2
        if lowz(m)<thr: lo=m
        else: hi=m
    return hi*k
def flat(R,p,piv,pts,C,Rs):
    """寝かせた足の裏側が床より下へ出ないところまで、足を起こす。足裏が下を向いているときだけ効く（連続）"""
    a=flat_ang(R,p,piv,pts,C['ground'],Rs); return R@Rx(a) if a else R
def lay(C,s,want,front=False):
    """足を want 度まで寝かせたい。床に当たる所で止めた角度を姿勢に書き込む"""
    k,q,pt,pv=('hp','fp',SOLEF,'hand') if front else ('mp','bp',SOLEH,'foot'); Rs=q2m(C[('f_q' if front else 'b_q')+s]); p=np.array(C[q+s],float); C[k+s]=want+flat_ang(Rs@Rx(want),p,T[pv+s],pt[s],1.,Rs); return C
def unshear(C,mx_=.011):
    """骨盤と胸の向きから決まる「一様な弧」の位置と、実際の胸の位置のずれを mx_ までに抑える（残りは骨盤と胸で半分ずつ寄せる）。
    ずれが大きいと、背骨が弧にならず中央の1〜2関節だけで折れる"""
    q0,q1=C['pel_q'],C['che_q']; ch=['spine_01','spine_02','spine_03','chest']; x=C['pel_p']+q2m(q0)@(H['spine_01']-H['pelvis'])
    for i,u in enumerate((.25,.5,.75)): x=x+q2m(slerp(q0,q1,u))@(H[ch[i+1]]-H[ch[i]])
    d=C['che_p']-x; l=np.linalg.norm(d)
    if l<1e-6: return C
    e=d*(1-mx_*np.tanh(l/mx_)/l); C=dict(C); C['che_p']=C['che_p']-e*.5; C['pel_p']=C['pel_p']+e*.5; C['hd_p']=C['hd_p']-e*.5; return C
def solve(C):
    C=unshear(C)
    out={}; err={}; Rp=q2m(C['pel_q']); out['root']=(C['root_p'],q2m(C['root_q'])); p=C['pel_p']; out['pelvis']=(p,Rp)
    at=lambda par,ch:out[par][0]+out[par][1]@(H[ch]-H[par])
    n0=at('pelvis','spine_01'); ct,err['spine']=stay(n0,C['che_p'],SPINE.L,.997,.010); cp,_=SPINE(n0,C['pel_q'],ct,C['che_q'],out); err['_sp']=np.linalg.norm(C['che_p']-n0)/SPINE.L; Rc=q2m(C['che_q']); out['chest']=(cp,Rc)
    n0=at('chest','neck_01'); ht,o=stay(n0,C['hd_p'],NECK.L); hp,_=NECK(n0,C['che_q'],ht,m2q(q2m(C['hd_q'])@Ry(-C['atl'])) if C['atl'] else C['hd_q'],out); err['neck']=o; err['_nk']=np.linalg.norm(C['hd_p']-at('chest','neck_01'))/NECK.L; Rh=q2m(C['hd_q']); out['head']=(hp,Rh)
    for s in S:
        Rs=q2m(C['f_q'+s]); Rhand=Rs@Rx(C['hp'+s]); Rhand=flat(Rhand,C['fp'+s],T['hand'+s],SOLEF[s],C,Rs); wr=C['fp'+s]-Rhand@(T['hand'+s]-H['hand'+s]); pc=at('chest','clavicle'+s)+Rc@V(0,0,C['clz'+s])
        v0=H['hand'+s]-H['clavicle'+s]; v=Rc.T@(wr-pc); al=np.degrees(np.arctan2(v[2],v[1])-np.arctan2(v0[2],v0[1])); al=(al+180)%360-180; al=float(np.clip(al*.42,-42,32))+C['scap'+s]; pc=pc+Rc@V(0,.020*np.tanh(al/26),0)      # 脚を前へ出すと肩甲骨ごと前へ、引くと後ろへ滑る
        lat=np.degrees(np.arctan2(v[0]*G[s],np.hypot(v[1],v[2]))-np.arctan2(v0[0]*G[s],np.hypot(v0[1],v0[2]))); Rcl=Rc@Ry(-G[s]*np.clip(lat*.25,-8,14))@Rx(al); sh=pc+Rcl@(H['upperarm'+s]-H['clavicle'+s])
        ex=ARM[s].soft(np.linalg.norm(wr-sh))[1]
        if ex>0: mv=nrm(wr-sh)*.026*np.tanh(ex/.026); pc=pc+mv; sh=sh+mv                      # 鎖骨が浮いている猫の肩：最大24mm前へ滑る
        nr=.092-np.linalg.norm(wr-sh)
        if nr>0: mv=nrm(sh-wr)*min(nr*.8,.022); pc=pc+mv; sh=sh+mv                       # 深くたたむときは肩甲骨が背側へ滑って逃げる
        out['clavicle'+s]=(pc,Rcl); Ru,Rf,kn,end,o=ARM[s](sh,Rc,wr,C['elb'+s]*G[s]); err['arm'+s]=o; out['upperarm'+s]=(sh,Ru); out['forearm'+s]=(kn,Rf); out['hand'+s]=(end,Rhand)
        for i in range(1,5):
            f=f'finger_0{i}{s}'; k=(i-2.5)*G[s]; D=Rs@Rz(k*C['splay'+s])@Rx(C['fcurl'+s]); out[f]=(at('hand'+s,f),D); c=f'fclaw_0{i}{s}'; e=C['fclaw'+s]; out[c]=(at(f,c)+D@V(0,-.0062*e,-.0012*e),D@Rx(-10*e))
        f='finger_00'+s; e=C['fclaw'+s]; D=Rhand@Rz(-G[s]*(.5*C['splay'+s]+C['dew'+s])); out[f]=(at('hand'+s,f),D); out['fclaw_00'+s]=(at(f,'fclaw_00'+s)+D@V(-.0015*G[s]*e,-.0035*e,-.0006*e),D@Rx(-8*e))
        Rs=q2m(C['b_q'+s]); Rft=Rs@Rx(C['mp'+s]); hip=at('pelvis','thigh'+s); hv=T['foot'+s]-H['foot'+s]; Rft=flat(Rft,C['bp'+s],T['foot'+s],SOLEH[s],C,Rs); hk=C['bp'+s]-Rft@hv; d=np.linalg.norm(hk-hip)
        if LEG[s].soft(d)[1]>2e-4:                                                      # 届かないときは、かかとを上げて（前では寝かせて）つま先を残す
            sg=1. if np.linalg.norm(C['bp'+s]-Rft@Rx(1.)@hv-hip)<d else -1.; lo,hi=0.,20.; ok=lambda a:LEG[s].soft(np.linalg.norm(C['bp'+s]-Rft@Rx(sg*a)@hv-hip))[1]<2e-4
            for _ in range(9):
                md=(lo+hi)/2
                if ok(md): hi=md
                else: lo=md
            Rft=Rft@Rx(sg*hi); hk=C['bp'+s]-Rft@hv
        Rt,Rk,kn,end,o=LEG[s](hip,Rp,hk,-C['knee'+s]*G[s])
        hang=lambda R_,k_,e_:np.degrees(np.arccos(np.clip(nrm(k_-e_)@nrm(R_@(H['toes'+s]-H['foot'+s])),-1,1)))
        if hang(Rft,kn,end)>173.:                                                       # 飛節は伸びきらない：かかとを少し下げる
            lo,hi=0.,26.
            for _ in range(8):
                md=(lo+hi)/2; R2=Rft@Rx(-md); q_=LEG[s](hip,Rp,C['bp'+s]-R2@hv,-C['knee'+s]*G[s])
                if hang(R2,q_[2],q_[3])>173.: lo=md
                else: hi=md
            Rft=Rft@Rx(-hi); Rt,Rk,kn,end,o=LEG[s](hip,Rp,C['bp'+s]-Rft@hv,-C['knee'+s]*G[s])
        err['leg'+s]=o
        out['thigh'+s]=(hip,Rt); out['calf'+s]=(kn,Rk); out['foot'+s]=(end,Rft); D=Rs@Rx(C['tcu'+s]); out['toes'+s]=(at('foot'+s,'toes'+s),D); e=C['hclaw'+s]; out['hclaw'+s]=(at('toes'+s,'hclaw'+s)+D@V(0,-.0055*e,-.001*e),D@Rx(-8*e))
        for i in range(1,5):
            f=f'toe_0{i}{s}'; Dt=D@Rz((i-2.5)*G[s]*C['splayh'+s])@Rx(C['tcu'+s]*.6); out[f]=(at('toes'+s,f),Dt); c=f'hclaw_0{i}{s}'; out[c]=(at(f,c)+Dt@V(0,-.0055*e,-.001*e),Dt@Rx(-8*e))
        ea=C['ear'+s]; R1=Rh@Rz(ea[1]*G[s])@Ry(ea[2]*G[s])@Rx(ea[0]); out['ear_01'+s]=(at('head','ear_01'+s),R1); out['ear_02'+s]=(at('ear_01'+s,'ear_02'+s),R1@Rz(ea[1]*.25*G[s])@Ry(ea[2]*.25*G[s])@Rx(ea[0]*.30))
        ey=C['eye']; out['eye'+s]=(at('head','eye'+s),Rh@Rz(ey[0])@Rx(ey[1])); ax=LID[s]; b=C['blink'+s]; gz=np.clip(ey[1],-16,18)*(1-np.clip(b,0,1)); lo=max(-.35,b+C['lidl'+s]*(1-max(b,0)))   # 上下のまぶたは視線に付いて動く
        bh=float(np.clip(b,0,1)); out['lid_up'+s]=(at('head','lid_up'+s),Rh@axang(EAX[s],-G[s]*LROLL*4*bh*(1-bh))@axang(ax,(LUP*b+.62*gz)*G[s])); out['lid_lo'+s]=(at('head','lid_lo'+s),Rh@axang(ax,(-LLO*lo+.38*gz)*G[s]))
        out['brow'+s]=(at('head','brow'+s)+Rh@V(0,-.0006,.0030)*HS*C['brow'+s],Rh); w=C['wsk'+s]; sn=C['snr'+s]; out['whisker'+s]=(at('head','whisker'+s)+Rh@V(.0008*G[s]*w[0]/20+.0010*G[s]*sn,-.0014*w[0]/20+.0030*sn,.0008*w[1]/15+.0095*sn),Rh@Rz(-G[s]*w[0])@Ry(-G[s]*w[1]))   # wsk[0]+ = ひげが前へ, wsk[1]+ = 上へ
        l=C['lip'+s]; out['lip_corner'+s]=(at('head','lip_corner'+s)+Rh@V(.0004*G[s]*l[0],.001*l[0],.001*l[1])+(Rh@Rx(C['jaw']*.36)@(H['lip_corner'+s]-H['jaw'])-Rh@(H['lip_corner'+s]-H['jaw'])),Rh@Rx(C['jaw']*.30))
    b=C['br']; out['ribcage']=(at('spine_03','ribcage'),out['spine_03'][1]); out['belly']=(at('spine_01','belly')+out['spine_01'][1]@V(0,0,.015*C['abd']),out['spine_01'][1]); out['_v']=dict(br=b,pup=C['pup'],puff=C['puff'])
    for f_,p_ in FURB: out[f_]=out[p_]
    Rj=Rh@Rx(C['jaw']); out['jaw']=(at('head','jaw'),Rj); tg=C['tong']; out['tongue_01']=(at('jaw','tongue_01')+Rj@V(0,-tg,.0025*min(1,tg/.01)),Rj)
    out['tongue_02']=(at('tongue_01','tongue_02'),Rj@Rz(.5*C['tside'])@Rx(C['tcurl']*np.interp(-C['tcurl'],[40,100],[.4,.78]))); out['tongue_03']=(at('tongue_02','tongue_03'),Rj@Rz(C['tside'])@Rx(C['tcurl']))      # tside: 舌先を左(+)右(-)へ振る角度。深く反らすときは舌の中ほどから立てる（鼻を舐める）
    F=q2m(C['tail_q']); D=Rp
    for i,b in enumerate(TAIL):
        p=at('pelvis' if i==0 else TAIL[i-1],b); e,a=np.radians(C['tail_e'][i]),np.radians(C['tail_a'][i]); d=F@V(np.sin(a)*np.cos(e),np.cos(a)*np.cos(e),np.sin(e)); L=np.linalg.norm(T[b]-H[b])
        if C['ground']>.5:
            zmin=.030-.0012*i; 
            if p[2]+d[2]*L<zmin: dz=np.clip((zmin-p[2])/L,-.98,.98); h=nrm(V(d[0],d[1],0)); d=V(h[0],h[1],0)*np.sqrt(1-dz*dz)+V(0,0,dz)
        D=align(D@(T[b]-H[b]),d)@D; out[b]=(p,D)
    return out,err
def axang(u,d): a=np.radians(d); K=np.array([[0,-u[2],u[1]],[u[2],0,-u[0]],[-u[1],u[0],0]]); return I3+np.sin(a)*K+(1-np.cos(a))*K@K
_w=np.array(META['lid_l']); LID={'_l':_w,'_r':_w*[-1,1,1]}; _x=np.array(META['eye_ax']); EAX={'_l':_x,'_r':_x*[-1,1,1]}; LROLL=15.      # 半目のとき上まぶたの目尻側を先に下げる（目尻が吊り上がった怒り顔にしない）。全開・全閉では 0
if __name__=='__main__':
    o,e=solve(stand()); d={k:np.linalg.norm(o[k][0]-H[k]) for k in NAMES if not k.startswith('tail')}; a={k:np.degrees(np.arccos(np.clip((np.trace(o[k][1])-1)/2,-1,1))) for k in NAMES if not k.startswith('tail')}
    print('rest err mm',max(d.values())*1e3,max(d,key=d.get),'deg',max(a.values()),max(a,key=a.get),e)
