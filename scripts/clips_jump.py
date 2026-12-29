"""跳ぶ動き。踏み切りから着地まで重心は放物線（重力は実寸換算）で、脚と背骨はその上で動く。
見る→測る→沈む→尻を振る→蹴る→前脚を伸ばす→背を伸ばす→縮めて伸ばす→前足で着く→肩で受ける→後足→戻る。"""
from types import SimpleNamespace as NS
from poses import *
from loco import SPD,PER
from clips import alert,gaitloop
D60=1/60; M0=(H['pelvis']+H['chest'])/2; Z0=M0[2]-.016
def leap(**k):
    """跳び方。JH:重心が踏み切りより上がる高さ, JD:宙で進む距離, DZ:着地面の高さの差, look:見る秒数, wig:沈んだまま尻を振る秒数, pin:着地で前足を押さえ込む秒数,
    phi:胴の傾き（踏み切り・離れた直後・頂点・着地。+で前下がり）, rel:前足が離れる時刻, sink:着地の沈み, lz:前足が着く瞬間の重心の高さ（立ち姿から）, down:踏み切りの前に前足を下へ伸ばす, ext:踏み切りで背を反らす量, tuck:宙で後足を引き付ける量"""
    J=NS(T1=.62,JP=.485,JH=.30,JD=1.05,DZ=0.,look=0.,wig=0.,pin=0.,phi=(-20,-26,-6,18),rel=.500,sink=.038,lz=-.012,down=0.,low=.096,tuck=1.,ext=1.); J.__dict__.update(k)
    J.zt=Z0-.002-.05*(J.down>0); J.zl=Z0+J.DZ+J.lz; J.vz=np.sqrt(2*J.JH*G0); J.TF=J.vz/G0+np.sqrt(2*max(J.zt+J.JH-J.zl,.001)/G0); J.T2=J.T1+J.TF; J.vy=-J.JD/J.TF; J.JF=-(J.JD+.325); J.JL=J.T2+1.015; J.sec=J.JL+J.look+J.wig+J.pin; return J
def warp(J,t):
    """見る間・尻を振る間・押さえ込む間は、跳躍の時計を止める"""
    for a,w in((0.,J.look),(.42,J.wig),(J.T2+.26,J.pin)):
        if t<=a: return t
        t=a if t<a+w else t-w
    return t
def _body(phi,kap,com,hy=0):
    C=stand(); pp,pq,cp,cq=loco.trunk(phi,kap,V(0,0,0)); d=np.asarray(com,float)-M0; C['pel_p']=H['pelvis']+pp+d; C['pel_q']=E(*pq); C['che_p']=H['chest']+cp+d; C['che_q']=E(*cq); follow_head(C,(0,-.012,-.022),.55); C['hd_q']=E(hy); return C
def _air(C,s,f=None,fq=0,hp=0,b=None,bq=0,mp=0):
    """宙にある足を、胴の座標で置く（肩・股からの相対位置）"""
    Rc,Rp=q2m(C['che_q']),q2m(C['pel_q']); sh=C['che_p']+Rc@(mx(H['upperarm_l'],s)-H['chest']); hj=C['pel_p']+Rp@(mx(H['thigh_l'],s)-H['pelvis'])
    if f is not None: C['fp'+s]=sh+Rc@V(-.006*G[s],*f); C['f_q'+s]=m2q(Rc@Rx(fq)); C['hp'+s]=hp
    if b is not None: C['bp'+s]=hj+Rp@V(.012*G[s],*b); C['b_q'+s]=m2q(Rp@Rx(bq)); C['mp'+s]=mp
def _com(J,u):
    c0=V(0,M0[1],Z0); lo=V(0,.004+M0[1]-.05*(J.down>0),Z0-J.low); tk=V(0,-.104+M0[1]-.03*(J.down>0),J.zt); ld=V(0,tk[1]-J.JD,J.zl)
    if u<.36: return c0+(lo-c0)*ss(0,.36,u)
    if u<J.JP: return lo.copy()
    if u<J.T1: h=J.T1-J.JP; return herm(lo,lo*0,tk,V(0,J.vy,J.vz)*h,[(u-J.JP)/h])[0]
    if u<J.T2: a=u-J.T1; return tk+V(0,J.vy*a,J.vz*a-G0*a*a/2)
    a=u-J.T2; vl=J.vz-G0*J.TF; y1=ld[1]+J.vy*(.06 if J.pin else .12); low=V(0,y1,Z0+J.DZ-J.sink); sl=.05 if J.pin else min(.5,.48*abs(J.vy)+.1)                              # 着地：前へ流れながら沈み、立ち上がる
    if a<.24: return herm(ld,V(0,J.vy*.95,vl)*.24,low,V(0,-sl,0)*.24,[a/.24])[0]
    return herm(low,V(0,-sl,0)*.62,V(0,J.JF+M0[1],Z0+J.DZ),V(0,0,0),[min(1,(a-.24)/.62)])[0]
TE=[np.array(x,float) for x in([-10,-24,-30,-22,-4,10,20,28],[-34,-30,-22,-10,0,6,10,12],[30,24,10,-4,-14,-18,-18,-16],[44,46,38,22,6,-4,-8,-10],[10,6,-4,-10,-6,4,14,22])]
def pose(J,t):
    """t 秒の全身（世界座標）"""
    u=warp(J,t); T1,T2,JL=J.T1,J.T2,J.JL; key=lambda *k:tr(u,list(k)); st=std(); F0=V(0,J.JF,J.DZ); p0,p1,p2,p3=J.phi; dn=J.down
    phi=key((0,1),(.36,3+10*(dn>0)),(.46,1+12*(dn>0)),(T1-.04,p0),(T1+.02,p1),(T1+.42*J.TF,p2),(T2-.03,p3),(T2+.12,5),(T2+.32,2),(JL-.3,1)); kap=key((0,0),(.36,24),(.48,26),(T1-.01,-12*J.ext),(T1+.16*J.TF,-15*J.ext),(T1+.50*J.TF,26),(T2,-3),(T2+.14,24),(T2+.42,14),(JL-.25,0))
    C=_body(phi,kap,_com(J,u),key((0,3),(.30,-8+22*(dn>0)),(.46,-6+22*(dn>0)),(T1,-12+18*(dn>0)),(T1+.45*J.TF,6),(T2,14),(T2+.16,4),(JL-.4,2)))
    te=[st['tail_e'],*TE,st['tail_e']]; ks=(0,.36,T1,T1+.5*J.TF,T2+.02,T2+.35,JL-.1); i=int(np.clip(np.searchsorted(ks,u)-1,0,5)); w=ss(ks[i],ks[i+1],u); C['tail_e']=te[i]+(te[i+1]-te[i])*w
    for s in S:
        # 前足：踏み切りの少し前に離れ、胸の下でたたみ、下りで前へ伸ばして先に着く
        o=.012 if s=='_l' else -.012; l=s=='_l'; ld=T2+(.014 if l else 0); rel=J.rel+(.02 if l else 0); Lf=mx(FB0,s)+V(-(.008 if not J.pin else .024)*G[s],0,0); A,B=dict(C),dict(C); _air(A,s,f=(-.112,-.196) if not dn else (-.150,-.215),fq=40 if not dn else 14,hp=6); _air(B,s,f=(-.146,-.208),fq=12,hp=-6); g=ss(T1+.27*J.TF,T2-.06,u); fpA=A['fp'+s]+(B['fp'+s]-A['fp'+s])*g; fqA=slerp(A['f_q'+s],B['f_q'+s],g)
        PL=V(Lf[0],_com(J,T2)[1]-M0[1]+FB0[1]-(.070 if J.pin else .052)+o,FB0[2]+J.DZ); w=ss(rel,rel+(.13 if not dn else .20),u); k2=np.clip((u-ld+.070)/.070,0,1)**2; C['fp'+s]=(st['fp'+s]+(fpA-st['fp'+s])*w)*(1-k2)+PL*k2
        if u>T1+.4*J.TF: q=PL[2]+.012*(1-k2); C['fp'+s][2]=q+.006*np.logaddexp(0,(C['fp'+s][2]-q)/.006)*(1-k2)
        C['f_q'+s]=slerp(slerp(E(),fqA,w),E(),k2); C['hp'+s]=key((0,-3),(.36,-14),(.46,6),(rel+.03,28),(rel+.16,6),(ld-.05,-12),(ld,-10),(ld+.10,-34),(ld+.40,-8),(JL-.2,-3)); C['splay'+s]=9*bump(u,ld+.03,.14); C['clz'+s]=.014*bump(u,ld+.09,.18); C['fclaw'+s]=.35*bump(u,ld,.10)+(.9*ss(T2-.05,T2,u)*(1-ss(T2+.26,T2+.40,u)) if J.pin else 0)
        a=ld+(.12 if not J.pin else .28)+(0 if l else .085); q=np.clip((u-a)/.20,0,1); f=st['fp'+s]+F0                                                                                                     # 着地のあと踏み替えて立ち姿へ
        if u>a: C['fp'+s]=PL+(f-PL)*q*q*(3-2*q)+V(0,0,.030*np.sin(pi*q)**2); C['f_q'+s]=E(40*np.sin(pi*q)**2)
        # 後足：つま先で最後まで押し、宙で引き付け、前足の近くへ着く
        rb=T1-.024+(0 if l else .012); lb=T2+.115+.04*(dn>0)+(.02 if l else 0); A,B=dict(C),dict(C); _air(A,s,b=(.140,-.205),bq=58,mp=20); _air(B,s,b=(-.096,-.182+.030*(J.tuck-1)),bq=8,mp=-16); g=ss(T1+.13*J.TF,T1+.72*J.TF,u); bA=A['bp'+s]+(B['bp'+s]-A['bp'+s])*g; bqA=slerp(A['b_q'+s],B['b_q'+s],g)
        PH=V(mx(HB0,s)[0]+.008*G[s],PL[1]+.220+(o if l else .5*o),HB0[2]+J.DZ); w=ss(rb,rb+.11,u); k2=np.clip((u-lb+.10)/.10,0,1)**2; C['bp'+s]=(st['bp'+s]+(bA-st['bp'+s])*w)*(1-k2)+PH*k2
        if u>T2-.05: C['bp'+s][2]=max(C['bp'+s][2],PH[2]+.012*(1-k2))
        C['b_q'+s]=slerp(slerp(E(),bqA,w),E(),k2); C['mp'+s]=key((0,st['mp'+s]),(.36,-32),(.45,-30),(T1-.03,32),(T1+.02,38),(T1+.52*J.TF,-6),(lb-.03,-12),(lb+.10,-26),(lb+.46,-6),(JL-.15,st['mp'+s])); C['tcu'+s]=key((0,0),(T1-.06,0),(T1+.05,16),(T1+.25,0)); C['knee'+s]=key((0,0),(.36,6),(T1,0),(lb,3),(lb+.12,8),(JL-.4,0))
        a=lb+.33+(.17 if l else 0); q=np.clip((u-a)/.22,0,1); b=st['bp'+s]+F0
        if u>a: C['bp'+s]=PH+(b-PH)*q*q*(3-2*q)+V(0,0,.018*np.sin(pi*q)**2); C['b_q'+s]=E(24*np.sin(pi*q)**2)
    for e,Z in((ss(JL-.45,JL-.02,u),{k:(v+F0 if k in('pel_p','che_p','hd_p') else v) for k,v in std().items()}),(1-ss(0,.12,u),std())):                                                                  # 前後は立ち姿へ寄せる
        if e>0:
            for k in('pel_p','che_p','hd_p','pel_q','che_q','hd_q','tail_a','tail_e'): C[k]=slerp(C[k],Z[k],e) if isq(k) else C[k]+(Z[k]-C[k])*e
            for s in S: C['hp'+s]+=(Z['hp'+s]-C['hp'+s])*e*(u>.2); C['mp'+s]+=(Z['mp'+s]-C['mp'+s])*e*(u>.2)
    _intent(C,J,t,u); a=np.clip(u-T1,0,J.TF); C['_z']=J.vz*a-G0*a*a/2-(J.zl-J.zt-J.DZ)*a/J.TF; C['_y']=J.vy*a; z=ss(T1+.35*J.TF,T2+.10,u); C['root_p']=V(0,J.JF*ss(J.JP,T2+.45,u),J.DZ*z); C['ground']=1. if (u<T1-.025 or u>T2+.03) and J.DZ==0 else 0.
    j=ss(.05,.3,u)*(1-ss(T2+.3,JL-.2,u)); alert(C,.8*max(j,ss(0,.25,t)*(J.look>0)*(u<T1))); ears(C,-10*bump(u,(T1+T2)/2,.3),0); C['eye']=C['eye']+V(0,-5*bump(u,.3,.25)+9*bump(u,T2-.05,.25)); C['br']=.7*ss(.1,.5,u)*(1-ss(T2,T2+.2,u))+.4*bump(u,T2+.55,.35)
    for s in S: C['wsk'+s]=C['wsk'+s]+V(10*bump(u,T2,.25),0)
    return blinks(hold_head(C),t,[J.look+J.wig+T2+.05]+([.12] if J.look else []),.7)
def _intent(C,J,t,u):
    """着地点を見て距離を測り、尻を振って後足の踏ん張りを確かめる。押さえ込む間は前足の先を見る"""
    aim=np.degrees(np.arctan2(J.DZ+.1*(J.DZ>=0)-.25*(J.DZ<0),J.JD+.2)); k=ss(0,.28,t)*(1-ss(J.look+J.wig+.42,J.look+J.wig+J.T1,t))
    if J.look: m=.5-.5*np.cos(2*pi*np.clip((t-.30)/max(J.look-.30,.1),0,1)*2); C['hd_q']=qmul(E(-(.55*aim)*k),C['hd_q']); C['hd_p']=C['hd_p']+V(0,-.004*m*k,(.016*np.sign(aim)*k+.012*m)*(u<.3)); C['eye']=C['eye']+V(0,-np.clip(.45*aim,-12,12)*k)
    if J.wig:
        w=np.clip((t-J.look-.42)/J.wig,0,1); e=np.sin(pi*w)**.7; x=np.sin(2*pi*3.1*(t-J.look-.42))*e*ss(0,.25,w); C['pel_p']=C['pel_p']+V(.012*x,.004*e,-.004*e); rot(C,'pel_q',0,4*x,3.4*x); C['che_p']=C['che_p']+V(-.003*x,.004*e,0); C['hd_p']=C['hd_p']+V(-.0015*x,0,-.004*e); C['mp_l']+=7*x; C['mp_r']-=7*x; C['tail_a'][4:]+=np.array([10,20,30,42])*np.sin(2*pi*1.9*(t-J.look))*e; C['pup']+=.22*e
        for i,s in enumerate(S): C['bp'+s]=C['bp'+s]+V(0,0,.007*max(0,(1,-1)[i]*x-.3))
    if J.pin: e=ss(J.T2-.04,J.T2+.16,u)*(1-ss(J.T2+.26,J.T2+.65,u)); C['hd_q']=qmul(E(24*e),C['hd_q']); C['hd_p']=C['hd_p']+V(0,.010*e,-.016*e); C['pel_p']=C['pel_p']+V(0,-.010*e,.030*e); C['pup']+=.2*e; q=bump(t,J.look+J.wig+J.T2+.26+J.pin*.55,.10)*e; C['fcurl_r']+=14*q; C['splay_r']+=6*q; C['eye']=C['eye']+V(0,-6*e)
def full(J): return [{k:v for k,v in pose(J,i*D60).items() if k[0]!='_'} for i in range(int(round(J.sec*60))+1)]
def unroot(C):
    """放物線と前進を打ち消して、その場の姿勢にする（ゲーム側で動かす用）"""
    d=V(0,-C.get('_y',0.),-C.get('_z',0.)); D={k:(v+d if k in('pel_p','che_p','hd_p') or k[:2] in('fp','bp') else v) for k,v in C.items() if k[0]!='_'}; D['root_p']=V(0,0,0); return D
J0=leap(); JA=round((J0.T1+.13)*60); JB=round((J0.T2-.10)*60)                                         # 分けたクリップの境目（コマ）
@clip('Jump',J0.sec,frames=True,rm=True,ja='その場から前へ跳んで着地（通し）',stiff=3.2)
def _(): return full(J0)
@clip('Jump_Start',JA/60,frames=True,ja='踏み切り（その場。上昇の途中まで）',stiff=3.2)
def _(): return [unroot(pose(J0,i/60)) for i in range(JA+1)]
@clip('Jump_Air',1.,True,frames=True,ja='空中（その場ループ）',stiff=3.2)
def _():
    X=unroot(pose(J0,JA/60)); Y=unroot(pose(J0,J0.T1+.27)); out=[]
    for i in range(61):
        t=i/60; C=mix(X,Y,.25+.20*sin(t-.25)); C['ground']=0.
        for j,s in enumerate(S): C['fp'+s]=C['fp'+s]+V(0,.010*sin(t+.5*j),.006*cos(t+.5*j)); C['bp'+s]=C['bp'+s]+V(0,.012*sin(t+.3+.5*j),.006*cos(t+.3+.5*j))
        C['tail_a']=C['tail_a']+10*sin(t)*np.linspace(.3,1.4,8); out.append(C)
    out[-1]=dict(out[0]); return out
@clip('Jump_Land',round(J0.sec*60-JB)/60,frames=True,rm=True,ja='着地（その場。前足から受ける）',stiff=3.2)
def _():
    out=[]
    for i in range(JB,round(J0.sec*60)+1): D=unroot(pose(J0,min(i/60,J0.sec))); D['root_p']=V(0,(J0.JF+J0.JD)*ss(J0.T2,J0.T2+.62,i/60),0); out.append(D)
    return out
JU=leap(JH=.57,JD=.55,DZ=.50,look=.75,wig=.45,phi=(-36,-42,-24,12),sink=.034,tuck=1.2,low=.112,ext=.2)                      # 台の縁は y=-.64（作業寸法）、高さ .50
@xclip('Jump_Up',JU.sec*30,frames=True,rm=True,prop='platform',ja='台へ跳び乗る（高さ50cm。見上げて測り、沈んで跳ぶ）',stiff=3.2)
def _(): return full(JU)
JN=leap(JH=.035,JD=.62,DZ=-.50,look=.55,phi=(24,26,30,32),rel=.30,sink=.046,lz=.060,down=1.,low=.070)                          # 台の縁は y=-.37
@xclip('Jump_Down',JN.sec*30,frames=True,rm=True,prop='drop',ja='台から跳び降りる（高さ50cm。前足を下へ伸ばしてから離れる）',stiff=3.2)
def _(): return full(JN)
JQ=leap(JH=.15,JD=.78,look=.45,wig=1.15,pin=.75,phi=(-14,-18,-2,26),low=.112,sink=.050)
@clip('Pounce',JQ.sec,frames=True,rm=True,ja='狙って飛びかかり、前足で押さえる',stiff=3.2)
def _(): return full(JQ)
@clip('Run_Jump',82/60,frames=True,rm=True,ja='走りながら跳び越える（走りの周期の頭で始まり、頭で終わる）',skip=ALL,tailk=1.5)
def _():
    """走りの 1 歩のうち「伸びて宙にいる」局面だけを引き延ばし、そこへ放物線を足す。足は接地中ほどこうとも滑らない"""
    T,v=PER['g'],SPD['g']; du=loco.DUTY['g']; a,b=loco.OFF['g'][1]+du,loco.OFF['g'][3]; t1=T*(1+a); n=82; tf=n/60-T*(3+a-b); t2=t1+tf; out=[]
    for i in range(n+1):
        t=i/60; w=np.clip((t-t1)/tf,0,1); ph=t/T if t<t1 else 1+a+(b-a)*ss(0,1,w) if t<t2 else 1+b+(t-t2)/T; C=gaitloop(ph%1,'g'); z=.5*G0*tf*tf*w*(1-w); f=np.sin(pi*w); load=bump(t,t1-.10,.17); rec=bump(t,t2+.07,.17); th=tr(t,[(t1-.17,0),(t1-.01,-15),(t1+.52*tf,-3),(t2-.03,19),(t2+.17,0)])
        piv=(C['pel_p']+C['che_p'])/2; R=Rx(th)
        for k in('pel_p','che_p','hd_p'): C[k]=piv+R@(C[k]-piv)+V(0,0,z-.022*load-.030*rec)
        for k in('pel_q','che_q'): C[k]=m2q(R@q2m(C[k]))
        for s,o in(('_l',0.),('_r',.05)):
            tk=np.sin(pi*np.clip((w-.10-o)/.80,0,1))**2; Rf=Rx(th*(ss(t1-.17,t1,t) if t<t1 else 1-ss(.80,1,w))); Rb=Rx(th*(ss(0,.2,w)*(1-ss(t2,t2+.1,t))))                 # 宙の足は胴の傾きに付いて回る
            C['fp'+s]=piv+Rf@(C['fp'+s]-piv+V(0,.055*tk,.075*tk))+V(0,0,z); C['f_q'+s]=qmul(C['f_q'+s],E(34*tk)); C['bp'+s]=piv+Rb@(C['bp'+s]-piv+V(0,-.150*tk,.070*tk))+V(0,0,z); C['b_q'+s]=qmul(C['b_q'+s],E(-14*tk)); C['clz'+s]+=.010*rec; C['wsk'+s]=V(-12,0)
        C['tail_e']=C['tail_e']+np.array([-26,-22,-14,-6,0,4,6,8])*f*(w<.5)+np.array([26,24,16,8,0,-6,-10,-12])*ss(.4,1,w)*(1-ss(t2,t2+.25,t)); C['ground']=0. if 0<w<1 else 1.; C['pup']=.5; C['eye']=V(0,-6*bump(t,t1-.05,.3)+8*bump(t,t2-.08,.2)); breath(C,t,T,.9*(1-f),0); hold_head(C); out.append(place(C,(0,-v*t),0))
    return out
