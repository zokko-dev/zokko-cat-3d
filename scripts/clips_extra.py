"""追加の動き。段差・飲食・猫パンチ・壁登り・爪とぎ・毛づくろい。"""
from poses import *
from clips_jump import _body,_air,leap,pose,M0,Z0
from clipbase import xclip as clip
def shift(C,o):
    """姿勢ごと平行移動"""
    return {k:(v+o if k in('pel_p','che_p','hd_p','root_p') or k[:2] in('fp','bp') else v) for k,v in C.items()}
def bowl():
    C=std(); C['che_p']=V(0,-.222,.272); C['che_q']=E(24); C['pel_p']=V(0,.062,.334); C['pel_q']=E(2)      # 首が短いぶん胸を下げ、腰も落として口を器に届かせる
    for s in S: C['fp'+s]=mx(FB0,s)+V(.006*G[s],-.016,0); C['hp'+s]=-14; C['elb'+s]=-4; C['mp'+s]=-12; C['bp'+s]=mx(HB0,s)+V(0,-.038,0)
    return tail(C,[-20,-44,-52,-36,-10,10,24,32])
@clip('Eat',60,True,prop='bowl',ja='食べる',stiff=2.2)
def _(t):
    C=bowl(); c=(t*4)%1; o=max(0,sin(c))**.8; d=ss(.70,.80,t)*(1-ss(.92,1,t)); mouth_to(C,(.010*sin(t*2),-.462-.004*sin(t*4),.050+.006*o+.030*d),57-10*d+3*sin(t*4),5*sin(t*2),4*sin(t*2)); reach_head(C); C['jaw']=14*o; C['blink_l']=C['blink_r']=.25; return ears(wag(C,t,4),l=V(0,12*bump(t,.5,.05)),r=V(0,0))
@clip('Drink',48,True,prop='bowl',ja='水を飲む',stiff=2.2)
def _(t):
    C=bowl(); c=(t*6)%1; o=ss(0,.25,c)*(1-ss(.45,.85,c)); mouth_to(C,(0,-.462,.058-.003*o),56,0,0); reach_head(C); C['jaw']=9*o+2; C['tong']=.018*o; C['tcurl']=48*o; C['blink_l']=C['blink_r']=.3; return wag(C,t,4)
def halfsit(dy=0.,yaw=0.,roll=0.,pz=.250,pp=-29,bend=10):
    """尻を落として前を起こした構え。右前足で支え、左前足を顔の高さまで自由に使える"""
    C=std(); C['pel_p']=V(.004,.112+dy*.6,pz); C['pel_q']=E(pp,yaw*.4); arc(C,bend,yaw*.6,roll); C['che_p']=C['che_p']+V(0,dy*.4,0)
    for s in S: lay(C,s,-20); C['knee'+s]=6
    return C
@clip('Attack_Swipe',46,ja='猫パンチ（尻を落として構え、前足を顔の横まで上げ、腕を伸ばしきって指を開き、二度はたく）',stiff=2.6)
def _(t):
    u=t*46/30; B=std()
    def P(f,fq,elb,hp=0.,splay=4.,claw=0.,curl=0.,hq=(-4,0,0),ho=(0,-.010,-.016),**k): C=halfsit(**k); C['fp_l']=V(*f); C['f_q_l']=E(*fq); C['elb_l']=elb; C['hp_l']=hp; C['splay_l']=splay; C['fclaw_l']=claw; C['fcurl_l']=curl; follow_head(C,ho,.5); C['hd_q']=E(*hq); C['clz_r']=.012; C['splay_r']=5.; return C
    A=P((.096,-.486,.486),(-74,-6,8),22,splay=7.,claw=.5,curl=14,hq=(-2,-3,8),ho=(0,.006,-.020),dy=.012,yaw=-7,roll=2)      # 前足を顔の横に構える
    H1=P((.036,-.652,.460),(-58,-4),4,splay=17.,claw=1.,hq=(-5,3,3),dy=-.022,yaw=6); D1=P((-.034,-.606,.322),(-12,14),4,hp=8,splay=10.,claw=1.,hq=(3,-3,0),dy=-.024,yaw=8,roll=-2)      # 腕を伸ばしきって当て、伸ばしたまま内へ払い下ろす
    A2=P((.070,-.530,.456),(-66,-6,4),14,splay=8.,claw=.7,curl=6,hq=(-1,-2,5),dy=-.004,yaw=-2); H2=P((.020,-.650,.430),(-52,-4),4,splay=16.,claw=1.,hq=(-3,2,2),dy=-.026,yaw=7); D2=P((-.044,-.592,.288),(-4,16),4,hp=10,splay=9.,claw=1.,hq=(5,-4,0),dy=-.026,yaw=9,roll=-2)
    R=P((.046,-.430,.235),(44,0),10,hp=10,splay=2.,claw=.2,curl=12,hq=(1,0,0),pz=.290,pp=-18,bend=8)
    C=seq(u,[(0,B),(.30,A),(.40,A),(.475,H1),(.50,H1),(.585,D1),(.69,A2),(.765,H2),(.785,H2),(.865,D2),(1.06,R),(46/30,B)],.0); w=tr(u,[(0,0),(.24,1),(.95,1),(1.4,0)]); a=tr(u,[(0,0),(.12,1),(1.0,.9),(1.45,0)])
    ears(C,-18*a,22*a,ro=13*a); C['pup']+=.35*a; C['eye']=V(2*w,3*w); C['jaw']=9*max(bump(u,.50,.13),.7*bump(u,.78,.12)); C['tail_e']=C['tail_e']+w*np.array([10,16,18,14,4,0,2,4]); C['tail_a']=C['tail_a']+w*np.array([0,4,8,14,20,26,32,36])*np.sin(2*pi*(u*1.5-.05*np.arange(8)))
    for s in S: C['wsk'+s]=C['wsk'+s]+V(10*a,2*a); C['lidl'+s]+=.18*a; C['brow'+s]-=.3*a
    C['fp_l']=C['fp_l']+V(.008,-.032,0)*bump(u,.17,.15); hold_head(C); return blinks(C,u,[.20,1.30],.55)
# ============================================================ 登る：床の上の動きを 90°回して壁にする
WALL_Y=-.56; WALL_Z=.46; RW=Rx(-90.); WO=V(0,WALL_Y,WALL_Z); TOP=1.06
HC=(0,-.012,-.026)
def cling():
    C=stand(); C['pel_p']=V(0,.106,.212); C['pel_q']=E(-3); C['che_p']=V(0,-.170,.200); C['che_q']=E(-2); follow_head(C,HC,.3); C['hd_q']=E(13)
    for s in S: C['fp'+s]=V(.090*G[s],-.385,.020); C['hp'+s]=-34; C['elb'+s]=46; C['splay'+s]=10; C['fclaw'+s]=1.; C['f_q'+s]=E(0,8*G[s]); C['bp'+s]=V(.098*G[s],.116,.020); C['mp'+s]=-34; C['knee'+s]=22; C['b_q'+s]=E(0,16*G[s]); C['hclaw'+s]=1.
    C['ground']=0.; return C
def wall(C,o=(0,0,0)):
    C=xform(C,RW,WO+np.asarray(o,float),tail=False); C['tail_q']=E(); return C
HANGT=[-70,-80,-82,-72,-52,-22,8,30]
def climb(t,A=.088,duty=.68):
    C=cling()
    for k,(b,s,o) in enumerate((('b','_l',0.),('f','_r',.06),('b','_r',.5),('f','_l',.56))):
        f=(t-o)%1; key='fp' if b=='f' else 'bp'
        if f<duty: y=-A+2*A*f/duty; z=0; g=1.
        else: u=(f-duty)/(1-duty); y=A-2*A*ss(0,1,u); z=.036*np.sin(pi*u); g=1-.8*np.sin(pi*u); C[('f_q' if b=='f' else 'b_q')+s]=qmul(C[('f_q' if b=='f' else 'b_q')+s],E(26*np.sin(pi*u)))
        C[key+s]=C[key+s]+V(0,y-(.030 if b=='f' else -.012),z); C[('fclaw' if b=='f' else 'hclaw')+s]=g
        if b=='b': C['mp'+s]+=34*ss(-A,A,y)
        else: C['hp'+s]+=16*ss(-A*.2,A,y)
    add(C,pel_p=(.012*cos(t-.30),.010*sin(2*t),.004*sin(2*t)),che_p=(-.010*cos(t-.32),.010*sin(2*t-.12),.004*sin(2*t))); C['pel_q']=E(-3,-7*cos(t-.02),4*sin(t)); C['che_q']=E(-2,7*cos(t-.04),-4*sin(t)); follow_head(C,HC,.3); C['hd_q']=E(12,2*sin(t),0); return C
@clip('Climb_Up',32,True,prop='wall',speed=2*.088/.68/(32/30),ja='登る',stiff=1.5)
def _(t): C=wall(climb(t)); tail(C,HANGT); wag(C,t,9,.08,4); return ears(C,-5,-4)
@clip('Climb_Down',40,True,prop='wall',speed=-2*.088/.68/(40/30),ja='後ずさりで降りる',stiff=1.5)
def _(t): C=climb((1-t)%1); C['hd_q']=E(6,34,-10); C=wall(C); tail(C,[-60,-66,-60,-46,-26,-4,14,28]); wag(C,t,8,.08,4); return ears(C,-10,-10)
@clip('Climb_Idle',90,True,prop='wall',ja='壁・柱に掴まる')
def _(t):
    C=cling(); add(C,pel_p=(.003*sin(t),0,.002*sin(3*t)),che_p=(-.003*sin(t),0,.003*sin(3*t-.05))); follow_head(C,HC,.3); y=34*bump(t,.28,.17)-30*bump(t,.70,.17); C['hd_q']=E(12+4*sin(2*t),y,0); C['splay_l']+=4*sin(2*t); C['splay_r']-=4*sin(2*t); C=wall(C); tail(C,HANGT); wag(C,t*2,11,.09,4); C['eye']=V(y*.2,0); return ears(C,-3,0)
def flight(p0,p1,T,a):
    """放物線: T 秒で p0→p1。(a 秒後の位置, 出だしの速度, 着く速度)"""
    v=(p1-p0)/T+V(0,0,G0*T/2); return p0+v*a-V(0,0,G0*a*a/2),v,v-V(0,0,G0*T)
@clip('Climb_Start',54,prop='wall',ja='壁へ飛びつく（見上げて沈み、前足、後足の順に掴まる）',stiff=2.6)
def _(t):
    u=t*1.8; T0,T1,T2=.62,.80,1.00; W=tail(wall(cling()),HANGT); ce=(W['pel_p']+W['che_p'])/2; c0=V(0,M0[1],Z0); lo=c0+V(0,.022,-.104); tk=c0+V(0,-.095,-.016); tgt=ce+V(0,.012,.030); _,v0,v1=flight(tk,tgt,T2-T1,0.); st=std()
    com=c0+(lo-c0)*ss(.28,.60,u) if u<T0 else herm(lo,lo*0,tk,v0*(T1-T0),[(u-T0)/(T1-T0)])[0] if u<T1 else flight(tk,tgt,T2-T1,u-T1)[0] if u<T2 else herm(tgt,v1*.16*.5,ce+V(0,-.012,-.026),v1*0,[min(1,(u-T2)/.16)])[0] if u<T2+.16 else ce+V(0,-.012,-.026)*(1-ss(T2+.16,1.72,u))
    phi=tr(u,[(0,1),(.28,0),(.60,-4),(T1-.02,-58),(T2,-84),(1.35,-92.5)]); kap=tr(u,[(0,0),(.28,2),(.60,26),(T1-.01,-3),(T2-.02,-6),(T2+.16,16),(1.6,1)]); C=_body(phi,kap,com,tr(u,[(0,3),(.24,-30),(.60,-26),(T1,-44),(T2,-66),(1.5,-77)])); e=1-ss(0,.35,u)
    for k in('pel_p','pel_q','che_p','che_q'): C[k]=slerp(C[k],st[k],e) if isq(k) else C[k]+(st[k]-C[k])*e
    follow_head(C,(0,-.010,-.020),.75); e=ss(T2+.10,1.65,u); C['hd_p']=C['hd_p']+(W['hd_p']-C['hd_p'])*e; C['hd_q']=slerp(C['hd_q'],W['hd_q'],e)
    for i,s in enumerate(S):
        rel,on=T0+.05*(1-i),T2+.03*i; A,B=dict(C),dict(C); _air(A,s,f=(-.128,-.180),fq=34,hp=6); _air(B,s,f=(-.205,-.120),fq=-16,hp=-8); g=ss(rel+.10,on-.03,u); w=ss(rel,rel+.15,u); k2=ss(on-.10,on,u); C['fp'+s]=(st['fp'+s]+(A['fp'+s]+(B['fp'+s]-A['fp'+s])*g-st['fp'+s])*w)*(1-k2)+W['fp'+s]*k2; C['f_q'+s]=slerp(slerp(st['f_q'+s],slerp(A['f_q'+s],B['f_q'+s],g),w),W['f_q'+s],k2); C['hp'+s]=tr(u,[(0,-3),(.6,-14),(T0+.1,16),(on-.05,-8),(on+.12,W['hp'+s])]); C['elb'+s]=W['elb'+s]*ss(on-.08,on+.15,u); C['splay'+s]=W['splay'+s]*ss(on-.12,on,u); C['fclaw'+s]=ss(on-.14,on-.02,u); C['clz'+s]=.012*bump(u,on+.14,.16)
        rb,ob=T1-.03+.012*i,T2+.09+.05*i; A,B=dict(C),dict(C); _air(A,s,b=(.070,-.216),bq=50,mp=0); _air(B,s,b=(-.040,-.185),bq=4,mp=0); g=ss(rb+.03,ob-.05,u); w=ss(rb,rb+.14,u); k2=ss(ob-.12,ob,u); C['bp'+s]=(st['bp'+s]+(A['bp'+s]+(B['bp'+s]-A['bp'+s])*g-st['bp'+s])*w)*(1-k2)+W['bp'+s]*k2; C['b_q'+s]=slerp(slerp(st['b_q'+s],slerp(A['b_q'+s],B['b_q'+s],g),w),W['b_q'+s],k2); C['mp'+s]=tr(u,[(.2,st['mp'+s]),(.60,-30),(T1-.02,34),(ob-.06,-10),(ob+.10,W['mp'+s])]); C['knee'+s]=tr(u,[(.2,0),(.6,9),(T1,0),(ob,14),(ob+.15,W['knee'+s])]); C['hclaw'+s]=ss(ob-.12,ob,u)
    C['tail_e']=np.array([tr(u,[(0,a),(.60,b),(T1,c),(T2,d),(1.6,f)]) for a,b,c,d,f in zip(st['tail_e'],[-10,-24,-30,-22,-4,10,20,28],[-40,-44,-40,-28,-8,8,20,28],[-62,-66,-60,-44,-20,4,18,30],HANGT)],float); C['tail_a']=st['tail_a']*(1-ss(.5,1.,u))
    C['ground']=1. if u<T1-.03 else 0.; C['eye']=V(0,-10*(ss(.02,.08,u)*(1-ss(.5,.8,u)))); k=ss(.1,.3,u)*(1-ss(1.3,1.7,u)); ears(C,4*k,-6*k); C['pup']+=.24*k; C['br']=.8*ss(.2,.6,u)*(1-ss(T2,T2+.3,u))+.4*bump(u,1.5,.3); return blinks(C,u,[.14,T2+.06],.8)
@clip('Climb_JumpOff',56,prop='wall',ja='壁から離れ、宙で身をひねって着地する',rm=True,stiff=2.8)
def _(t):
    u=t*56/30; T1,T2=.66,.94; W=tail(wall(cling()),HANGT); J=leap(JH=.12,JD=.36,lz=.030,sink=.050,phi=(-10,-10,4,24)); e0=V(0,.36,0); base=V(0,e0[1]+J.JF,0); B=place({k:v for k,v in pose(J,min(J.JL,max(J.T1+.03,J.T2+u-T2))).items() if k[0]!='_'},base,180.); B['ground']=1. if u>T2+.03 else 0.
    B['root_p']=e0*ss(T1,T2+.3,u); B['root_q']=E(0,180*ss(T1-.10,T2,u))
    if u>=T2+.10: return B
    ce=(W['pel_p']+W['che_p'])/2; lo=ce+V(0,-.026,-.034); tk=ce+V(0,.060,.004); JB=place({k:v for k,v in pose(J,J.T2).items() if k[0]!='_'},base,180.); tgt=(JB['pel_p']+JB['che_p'])/2; _,v0,_=flight(tk,tgt,T2-T1,0.)
    ax=nrm(V(0,1,1)); tw=lambda q,w,q1:slerp(m2q(axang(ax,180*w)@q2m(q)),q1,ss(.45,1,w)); ch=['spine_01','spine_02','spine_03','chest']          # 前上がりから後ろ向きの水平へ、斜めの軸で半回転
    def body(u):
        com=ce+(lo-ce)*ss(.10,.48,u) if u<.52 else herm(lo,lo*0,tk,v0*(T1-.52),[(u-.52)/(T1-.52)])[0] if u<T1 else flight(tk,tgt,T2-T1,min(u,T2)-T1)[0] if u<T2 else (B['pel_p']+B['che_p'])/2
        pk=ss(.10,.50,u)*(1-ss(.54,T1,u)); qp,qc=tw(m2q(q2m(W['pel_q'])@Rx(-10*pk)),ss(T1-.05,T2+.05,u),B['pel_q']),tw(m2q(q2m(W['che_q'])@Rx(14*pk)),ss(T1-.13,T2-.03,u),B['che_q']); x=q2m(qp)@(H['spine_01']-H['pelvis'])
        for i in range(3): x=x+q2m(slerp(qp,qc,(.23,.49,.77)[i]))@(H[ch[i+1]]-H[ch[i]])
        return dict(W,pel_q=qp,che_q=qc,pel_p=com-x/2,che_p=com+x/2)
    a,b=ss(T1-.05,T2+.05,u),ss(T1-.13,T2-.03,u); C,h,f=body(u),body(min(u,T1)),body(min(u,T1-.06)); A=dict(W,pel_p=h['pel_p'],pel_q=h['pel_q'],che_p=f['che_p'],che_q=f['che_q'])      # 足は離れる瞬間まで壁に固定し、離れた時の体から見た位置から運ぶ
    carry(C,A,B,ss(T1,T2-.02,u),ss(T1-.06,T2-.05,u),-.030,floor=False)
    for s in S:
        for k in('mp','knee','hclaw','tcu'): C[k+s]=W[k+s]*(1-a)+B[k+s]*a+(24*bump(u,T1,.12) if k=='mp' else 0)
    look=ss(.03,.40,u); c=ss(T1-.17,T2-.08,u); hy=m2q(q2m(W['hd_q'])@Rz(62*look*(1-c))@Rx(-6*look*(1-c))); follow_head(C,(.010*look*(1-b),0,-.006)); C['hd_q']=tw(hy,c,B['hd_q']); C['hd_p']=W['hd_p']+(C['hd_p']-W['hd_p'])*ss(0,.30,u); C['hd_p']=C['hd_p']+(B['hd_p']-C['hd_p'])*ss(T2-.06,T2+.08,u); hold_head(C)
    C['tail_e']=W['tail_e']+(B['tail_e']-W['tail_e'])*ss(T1-.05,T2,u); C['tail_a']=B['tail_a']*a; C['tail_q']=E(0,180*ss(T1,T2+.05,u)); C['ground']=0.; C['root_p'],C['root_q']=B['root_p'],B['root_q']; C['eye']=V(12*ss(0,.07,u)*(1-ss(.3,.5,u)),0); k=ss(0,.2,u); ears(C,-6*k,6*k); C['pup']+=.2*k; return blinks(C,u,[.10],.8)
LED=V(0,WALL_Y,TOP)
def hang(sw=0.):
    C=stand(); C['che_q']=E(-84); C['pel_q']=E(-88); C['che_p']=LED+V(0,.186,-.372); C['pel_p']=LED+V(0,.194,-.656); C['hd_q']=E(-40); C['hd_p']=LED+V(0,.140,-.210); hold_head(C)
    for s in S: C['fp'+s]=LED+V(.064*G[s],-.030,.020); C['f_q'+s]=E(0,-4*G[s]); C['hp'+s]=-58; C['fclaw'+s]=1.; C['splay'+s]=11; C['elb'+s]=14; C['bp'+s]=LED+V(.080*G[s],.024,-.750); C['b_q'+s]=E(-90); C['mp'+s]=-6; C['hclaw'+s]=.9; C['knee'+s]=6
    C['ground']=0.; return tail(C,HANGT)
@clip('Ledge_Hang',72,True,prop='ledge',ja='縁にぶら下がる',stiff=1.4)
def _(t):
    C=hang(); sw=sin(t); add(C,pel_p=(.016*sw,.004*sin(2*t),0),che_p=(.007*sw,0,.004*sin(2*t))); C['pel_q']=qmul(E(0,0,0),m2q(Ry(-4*sw)@q2m(C['pel_q']))); C['hd_p']=C['hd_p']+V(.005*sw,0,.004*sin(2*t))
    for s,o in(('_l',0.),('_r',.5)):
        f=(t*2+o)%1; k=np.sin(pi*np.clip((f-.5)/.5,0,1))**2; y=.045*(1-2*ss(0,.5,f)+2*ss(.5,1,f)); C['bp'+s]=C['bp'+s]+V(0,.040*k,y*.9); C['b_q'+s]=qmul(C['b_q'+s],E(30*k)); C['mp'+s]+=14*(1-2*ss(0,.5,f)+2*ss(.5,1,f))
    wag(C,t,14,.08,5); return ears(C,-10,-8)
@clip('Ledge_PullUp',66,prop='ledge',ja='縁をよじ登る（引き上げ、前足を奥へ掛け替え、後足を片方ずつ上げる）',stiff=2.)
def _(t):
    u=t*2.2; h=CL['Ledge_Hang']['fn'](0.); E0=LED+V(0,-.20,0); F=shift(std(),E0)
    def B(c,cq,p,pq,hq): D=dict(h); D['che_p'],D['che_q'],D['pel_p'],D['pel_q']=LED+V(0,*c),E(cq),LED+V(0,*p),E(pq); follow_head(D,(0,-.004,-.012),.7); D['hd_q']=E(hq); D['tail_e']=np.array([-40,-52,-52,-40,-20,2,20,32.]); return D
    K=[(0,h),(.12,B((.194,-.392),-82,(.200,-.676),-82,-34)),(.55,B((.196,-.165),-76,(.214,-.448),-79,-16)),(.86,B((.150,.060),-62,(.196,-.200),-77,-4)),(1.16,B((.010,.185),-38,(.165,-.045),-59,2)),(1.50,B((-.165,.300),-6,(.080,.215),-20,3)),(1.80,shift(crouch(.055),E0)),(2.2,F)]; C=seq(u,K,.0); wl=E(-90)
    for s in S:
        l=s=='_l'; g=G[s]; pf=h['fp'+s]; f=[(.46,.72,LED+V(.066*g,-.130,.022),E(4),(0,-.01,.045)),(1.16,1.42,F['fp'+s],F['f_q'+s],(0,-.02,.045))] if not l else [(.66,.92,LED+V(.066*g,-.142,.022),E(4),(0,-.01,.045)),(1.36,1.62,F['fp'+s],F['f_q'+s],(0,-.02,.045))]
        C['fp'+s],C['f_q'+s],air=steps(u,pf,h['f_q'+s],f); C['fcurl'+s]=14*air; C['splay'+s]=10*(1-ss(.9,1.4,u)); C['fclaw'+s]=1-ss(1.0,1.5,u); C['hp'+s]=tr(u,[(0,-58),(.5,-44),(.9,-16),(1.2,8),(1.5,-10),(2.1,-3)]); C['elb'+s]=tr(u,[(0,14),(.6,26),(1.1,12),(1.6,0)])
        w=lambda z,y=.024:LED+V(.082*g,y,z); o=0 if l else .14; T_=1.10+.8*o; b=([(.24,.48,w(-.570),wl,(0,.050,-.020)),(.64,.86,w(-.318),wl,(0,.045,0))] if l else [(.38,.62,w(-.435),wl,(0,.035,0)),(.84,1.08,w(-.190),wl,(0,.045,0))])+[(T_,T_+.20,w(-.120,.075),E(-46),(0,.030,-.030)),(T_+.18,T_+.42,F['bp'+s]+V(0,.034,0),E(0),(0,.030,.030)),(1.76+o*.7,1.98+o*.7,F['bp'+s],F['b_q'+s],(0,0,.016))]
        C['bp'+s],C['b_q'+s],air=steps(u,h['bp'+s],h['b_q'+s],b); C['mp'+s]=tr(u,[(0,-6),(.25,16),(1.0,18),(1.45,-14),(1.75,-20),(2.15,F['mp'+s])]); C['hclaw'+s]=.9*(1-ss(1.0,1.3,u)); C['knee'+s]=12*(1-ss(1.2,1.6,u)); C['tcu'+s]=8*air; C['mp'+s]+=18*l*air*(u<.5)
    C['root_p']=E0*ss(.4,1.6,u); C['ground']=0.; C['tail_a']=C['tail_a']+8*np.linspace(.3,1.3,8)*np.sin(2*pi*(u*.9-.06*np.arange(8)))*(1-ss(1.7,2.1,u)); k=1-ss(1.2,2.,u); C['br']=.5+.5*sin(u/.7)*k; return blinks(ears(C,-10*k,-6*k),u,[.50,1.62])
# ============================================================ 爪とぎ
POST_Y=-.560; PS=-.135
def rear():
    C=std(); C['pel_p']=V(0,.050+PS,.250); C['pel_q']=E(-50); C['che_p']=V(0,-.112+PS,.468); C['che_q']=E(-58); follow_head(C,(0,-.010,-.002),.75); C['hd_q']=E(-12)
    for s in S: C['bp'+s]=V(.088*G[s],.052+PS,.022); C['b_q'+s]=E(0,8*G[s]); C['mp'+s]=-26; C['knee'+s]=12; C['hclaw'+s]=.4; C['fp'+s]=V(.050*G[s],POST_Y+.020,.680); C['f_q'+s]=E(-90); C['hp'+s]=-16; C['fclaw'+s]=1.; C['splay'+s]=9; C['elb'+s]=16
    return tail(C,[-26,-20,2,20,30,34,38,42])
def rake(C,t,top,A,n,up,kf='fp'):
    """片方ずつ引っかく。n:面から離れる向き, up:爪を伸ばす向き"""
    for s,o in(('_l',0.),('_r',.5)):
        f=(t+o)%1
        if f<.56: u=f/.56; p=A*(1-2*u**.85); l=0.; g=1.; k=8+10*u
        else: u=(f-.56)/.44; p=-A+2*A*ss(0,1,u); l=.045*np.sin(pi*u); g=1-.55*np.sin(pi*u); k=18-10*u
        C['fp'+s]=C['fp'+s]+up*p+n*l; C['f_q'+s]=qmul(C['f_q'+s],E(34*np.sin(pi*u) if f>=.56 else 0)); C['fclaw'+s]=g; C['hp'+s]+=k-8; C['splay'+s]+=4*(f<.56)
    return C
@clip('Scratch_Post',24,True,prop='post',ja='爪とぎ（柱）',stiff=1.5)
def _(t):
    C=rear(); rake(C,t,0,.058,V(0,1,0),V(0,0,1)); d=cos(t-.05); add(C,che_p=(.010*d,.004*sin(2*t),-.007*cos(2*t-.2)),pel_p=(-.006*d,.004*sin(2*t),-.003*cos(2*t-.2))); C['che_q']=qmul(m2q(Ry(-7*d)),C['che_q']); follow_head(C,(.004*d,-.010,-.002),.75); C['hd_q']=E(-12+3*sin(2*t),4*d,0); wag(C,t,6,.07,5); C['blink_l']=C['blink_r']=.22; return ears(C,-10,-12)
def _rp0(): return CL['Scratch_Post']['fn'](0.)
def _reach(u,T):
    """立ち姿から柱へ。体が先に起き、前足は体の前の低い所を通って片方ずつ掛かる。T=（起き始め, 起き終わり）"""
    Z,A,Q=_rp0(),crouch(.05),std(); M=rear(); M['pel_p']=V(0,.060+PS*.45,.292); M['pel_q']=E(-32); arc(M,2,0,0); follow_head(M,(0,-.006,-.014),.6); M['hd_q']=E(-14); a,b=T; C=seq(u,[(0,Q),(a,mix(Q,A,.55)),(a+(b-a)*.48,M),(b,Z),(b+.3,Z)],.0)
    for i,s in enumerate(S):
        d=.10*(1-i); f=[(a+.06+d,a+.30+d,V(.056*G[s],POST_Y+.060,.270),E(-40),(0,-.030,-.050)),(a+.28+d,b-.02+d*.3,Z['fp'+s],Z['f_q'+s],(0,.012,0))]; C['fp'+s],C['f_q'+s],air=steps(u,Q['fp'+s],Q['f_q'+s],f); w=ss(a+.30+d,b+d*.3,u); C['fclaw'+s]=w*Z['fclaw'+s]; C['splay'+s]=w*Z['splay'+s]; C['elb'+s]=w*Z['elb'+s]; C['hp'+s]=Q['hp'+s]*(1-w)+Z['hp'+s]*w+16*bump(u,a+.20+d,.16)
        o=.05*i; g=[(a+.02+o,a+.24+o,Z['bp'+s],Z['b_q'+s],(0,0,.016))]; C['bp'+s],C['b_q'+s],_=steps(u,Q['bp'+s],Q['b_q'+s],g)
    return C
@clip('Scratch_Post_Start',42,prop='post',ja='爪とぎ（柱）開始',stiff=1.8)
def _(t): u=t*1.4; C=_reach(u,(.26,1.22)); C['eye']=V(0,-8*bump(u,.24,.22)); breath(C,u,1.4,.6); return blinks(C,u,[.42])
@clip('Scratch_Post_End',36,prop='post',ja='爪とぎ（柱）終了。前足から下りて肩で受ける',stiff=1.8)
def _(t): u=t*1.2; C=_reach(1.22*(1-ss(0,.98,u)**.92),(.26,1.22)); add(C,che_p=(0,0,-.016*bump(u,.84,.16)),hd_p=(0,0,-.012*bump(u,.90,.18))); breath(C,u,1.2,.6); return blinks(C,u,[.30])
@clip('Scratch_Floor',26,True,ja='爪とぎ（床）',stiff=1.5)
def _(t):
    C=std(); C['pel_p']=V(0,.112,.398); C['pel_q']=E(13); C['che_p']=V(0,-.140,.276); C['che_q']=E(17); C['hd_p']=V(0,-.330,.340); C['hd_q']=E(4); hold_head(C)
    for s in S: C['fp'+s]=V(.056*G[s],-.455,.021); C['hp'+s]=-34; C['splay'+s]=8; C['elb'+s]=10; C['mp'+s]=4; C['bp'+s]=mx(HB0,s)+V(0,.016,0); C['hclaw'+s]=.4
    rake(C,t,0,.052,V(0,0,1),V(0,-1,0)); d=cos(t-.05); add(C,che_p=(.010*d,.007*sin(2*t),.003*cos(2*t)),pel_p=(-.006*d,.004*sin(2*t),0),hd_p=(.005*d,.006*sin(2*t),0)); C['che_q']=qmul(C['che_q'],E(0,5*d,3*d)); tail(C,[44,50,44,30,20,20,28,36]); wag(C,t,7,.07,4); C['blink_l']=C['blink_r']=.2; return ears(C,-6,-8)
# ============================================================ 毛づくろい
def fdir(v): return m2q(align(T['foot_l']-H['foot_l'],np.asarray(v,float)))      # 甲を v の向きへ伸ばす
def lick(C,ph,amp=1.,nod=7,curl=(30,-48)):
    """舌を出して舐め上げる1回分 ph:0-1。うなずきは頭の向きを基準にする。curl=舌先の曲げ（出したとき, 引くまでの変化）"""
    o=ss(0,.22,ph)*(1-ss(.62,.90,ph)); C['jaw']=max(C['jaw'],11*o*amp); C['tong']=.019*o*amp; C['tcurl']=(curl[0]+curl[1]*ss(.2,.65,ph))*o*amp; C['hd_q']=qmul(C['hd_q'],E(nod*amp*(.5-ss(.12,.62,ph)+ss(.70,1.,ph)))); return C
def coil(C,a,b,arc_,neck_,tilt):
    """座りから、背骨 a・首 b の割合で体を巻く。角度のまま進めるので、途中で首が縮んだり裏返ったりしない。neck_=首の曲げ, tilt=首の先での頭の向き（どちらも p,y,r）"""
    l=lambda x,y,w:[i+(j-i)*w for i,j in zip(x,y)]; s0=sit(); d=s0['hd_p']-neck(sit(),45)['hd_p']; arc(C,*l((24,0,0),arc_,a)); n=l((45,0,0),neck_,b); return neck(C,*n,m2q(q2m(C['che_q'])@q2m(E(*n))@q2m(E(*l((-9,0,0),tilt,b)))),d*(1-b))      # 24・45・-9 は sit() の背・首・頭の角度
def pawface(base,np_,ny,hq,wrist,fq,hp,elb,fc=8.):
    """首を曲げて頭の位置を決め、右前足を、頭から見た手首の位置 wrist・指の向き fq・手首の起こし方 hp に置く"""
    W=copyc(base); add(W,che_p=(.020,-.004,-.010),pel_p=(.006,0,0)); W['che_q']=E(-20,-6,-4); neck(W,np_,ny,0,E(*hq)); R=q2m(W['hd_q'])@q2m(E(*fq)); W['fp_r']=W['hd_p']+q2m(W['hd_q'])@V(*wrist)+R@Rx(hp)@(T['hand_r']-H['hand_r']); W['f_q_r']=m2q(R); W['hp_r']=hp; W['elb_r']=elb; W['fcurl_r']=fc; W['blink_l']=W['blink_r']=.74; return inhead(W)
def inhead(C): R=q2m(C['hd_q']); C['lp_r']=R.T@(C['fp_r']-C['hd_p']); C['l_q_r']=m2q(R.T@q2m(C['f_q_r'])); return C      # 右前足を頭から見た値でも持つ
def onhead(C): R=q2m(C['hd_q']); C['fp_r']=C['hd_p']+R@C['lp_r']; C['f_q_r']=m2q(R@q2m(C['l_q_r'])); return C              # キーの間も足が顔に沿うよう、頭から見た値で置き直す
def washkeys(base):
    """舐める(手首の甲)・舐める(その少し先)・頬の外・頬の後ろ(耳の付け根の下)・頬の中ほど・口元・顎の前を回って戻る。
    手首は手のひら側へ 75 度ほど折り、舐めて湿らせた手首の角を頬に当てて前へ撫でる。指は力を抜き、2 回目に舐める所から先は、顔の前（体の中心側）へ巻き込む（肉球を頬に当てると、前腕と手先が 120 度以上ねじれる）"""
    K=[pawface(base,*k) for k in((63,3,(21,1,-5),(-.003,-.156,-.041),(2,-6,-4),-49,23),(63,0,(19,12,-9),(-.009,-.156,-.042),(10,18,-8),-62,20),(61,2,(16,22,0),(-.124,-.100,.027),(12,-8,8),-68,-18,16),(66,3,(15,29,3),(-.081,-.116,.020),(18,-6,-6),-62,2,18),(57,4,(12,26,2),(-.069,-.133,.017),(24,-1,0),-61,-4,19),(54,3,(12,17,0),(-.055,-.158,-.007),(28,12,2),-65,-8,20),(56,3,(14,14,-1),(-.055,-.183,-.028),(26,12,-4),-62,14,18))]
    for W in K[3:6]: W['blink_r']=1.; W['blink_l']=.80
    return K
def swipe(C,u,cs):
    """撫でる間の耳と目。cs=足が頬の後ろへ来る時刻。頬の毛が引かれて、そちらの耳が少し後ろへ寝て目が閉じる"""
    ears(C,r=V(-12,24,10)*max(tr(u,[(c-.16,0),(c+.04,1),(c+.26,.7),(c+.52,0)]) for c in cs)); C['blink_r']=max(C['blink_r'],min(1,1.4*max(bump(u,c+.18,.42) for c in cs))); return C
@clip('Groom_Paw',180,True,ja='毛づくろい（前足を舐めて、頬を二度撫でる）',stiff=2.)
def _(t):
    u=t*6; s0=inhead(mirror(sit())); L,L2,P,U,M,N,B=washkeys(s0); C=seq(u,[(0,s0),(.66,L),(1.7,L),(1.92,L2),(2.46,L2),(2.62,B),(2.84,P),(3.06,U),(3.36,M),(3.62,N),(3.92,P),(4.18,U),(4.48,M),(4.74,N),(5.02,B),(6,s0)],.0)
    if .66<u<5.02: onhead(C)
    for a,b,n in((.72,1.68,4),(1.94,2.44,2)):
        if a<u<b: lick(C,(u-a)/(b-a)*n%1,1.,6)
    swipe(C,u,(3.06,4.18)); C['tail_a'][5:]+=np.array([4,9,16])*bump((u/2)%1,.5,.35); breath(C,u,2.,.7,.0012); return blinks(mirror(C),u,[.30,5.7])
def gbody(a=1.,b=1.,k=0.,st=.5):
    """背骨ごと左へ巻いて脇腹を舐める。k:舐める場所のずれ, st:1回のあいだに頭が滑る割合。頭は脇腹の皮膚（頭から見た法線 n）に沿って滑らせる"""
    C=sit(); C['pel_q']=slerp(C['pel_q'],m2q(Rz(-7)@Rx(-60)@Ry(-6)),a); coil(C,a,b,(21,69,2),(5,122,-19),(27,35,-9)); C['scap_l'],C['scap_r']=2*a,8*a; n=nrm(V(-.65,.22,.72)); v=V(.012*k,0,.016*(.5-st)); C['hd_p']=C['hd_p']+q2m(C['hd_q'])@(v-n*(v@n))*b; C['blink_l']=C['blink_r']=.70*b; return C
@clip('Groom_Body',150,True,ja='毛づくろい（体を舐める）',stiff=1.9)
def _(t):
    u=t*5; a,b=tr(u,[(.08,0),(1.02,1),(4.12,1),(5,0)]),tr(u,[(0,0),(.92,1),(4.18,1),(4.96,0)]); w=ss(.92,1.05,u)*(1-ss(4.02,4.15,u)); f=k=0.; st=.5
    if w>0: v=(u-.95)/3.17*9; f=v%1; k=np.floor(v); k=(lambda n:n(k)+(n(k+1)-n(k))*ss(.70,1,f))(lambda i:i%3-1)*w; st=.5+(ss(.10,.62,f)-ss(.70,1,f)-.5)*w
    C=gbody(a,b,k,st); lick(C,f,w,0,(36,-10)); s0=sit()
    for s,p,on,off in(('_l',V(.032,-.276,.022),(.14,.46),(4.62,4.92)),('_r',V(-.012,-.263,.022),(.44,.70),(4.36,4.64))):      # 前足は片方ずつ踏み替える
        C['fp'+s]=steps(u,s0['fp'+s],E(),[(*on,p,E(),(0,0,.016)),(*off,s0['fp'+s],E(),(0,0,.016))])[0]
    breath(C,u,2.5,.6,.0008); C['tail_a'][5:]+=np.array([4,9,16])*bump((t*3)%1,.5,.35); return ears(C,-4,-4)
def gleg(a=1.,b=1.,c=1.,k=0.,st=.5):
    """腰を後ろへ倒して背を丸め、左の後ろ足を口の前へ上げて舐める。a:背骨 b:首 c:脚 の進み具合。k, st は gbody と同じ。首が短いので、頭は首と背の角度で足の甲に沿って滑らせる"""
    C=sit(); C['pel_p']=C['pel_p']+V(-.007,-.004,.005)*a; C['pel_q']=slerp(C['pel_q'],m2q(Rz(-5)@Rx(-95)@Ry(-2)),a); h=.5-st; coil(C,a,b,(86+.5*k-1.1*h,-10,1),(47+1.2*k,57+1.4*k-5*h,-57+.6*k-1.6*h),(1,23,-1)); C['hd_p']=C['hd_p']+q2m(C['hd_q'])@V(0,.007,-.004)*b
    C['bp_l']=C['bp_l']+(V(.159,-.245,.298)-C['bp_l'])*c+V(.034,.010,.012)*np.sin(pi*c)**2; C['b_q_l']=slerp(C['b_q_l'],fdir((.087,-.513,.854)),c); C['mp_l']*=1-c; C['knee_l']+=(-10-C['knee_l'])*c; C['tcu_l']=-8*c; C['blink_l']=C['blink_r']=.80*b; return C
@clip('Groom_Leg',150,True,ja='毛づくろい（後ろ足を上げて舐める）',stiff=1.9)
def _(t):
    u=t*5; a,b,c=tr(u,[(0,0),(.98,1),(4.12,1),(5,0)]),tr(u,[(.16,0),(1.06,1),(4.0,1),(4.86,0)]),tr(u,[(.10,0),(.96,1),(4.10,1),(4.96,0)]); w=ss(1.06,1.18,u)*(1-ss(3.86,3.98,u)); f=k=0.; st=.5
    if w>0: v=(u-1.08)/2.88*8; f=v%1; k=np.floor(v); k=(lambda n:n(k)+(n(k+1)-n(k))*ss(.70,1,f))(lambda i:i%3-1)*w; st=.5+(ss(.10,.62,f)-ss(.70,1,f)-.5)*w
    C=gleg(a,b,c,k,st); lick(C,f,w,0,(36,-10)); s0=sit(); C['tcu_l']+=5*sin(u*.8)*w
    for s,p,on,off in(('_l',V(.051,-.254,.022),(.10,.40),(4.60,4.90)),('_r',V(-.015,-.287,.022),(.38,.68),(4.34,4.64))): C['fp'+s]=steps(u,s0['fp'+s],E(),[(*on,p,E(),(0,0,.016)),(*off,s0['fp'+s],E(),(0,0,.016))])[0]
    breath(C,u,2.5,.6,.0008); C['tail_a'][5:]+=np.array([4,9,16])*bump((t*2)%1,.5,.35); return C
def scratch(a=1.,b=1.,c=1.,f=0.):
    """腰を後ろへ倒し、頭を左へかしげて、左の後ろ足を耳の後ろへ当てる。a:背骨 b:首 c:脚 の進み具合, f:かく足の振り(-1〜1)"""
    C=sit(); C['pel_p']=C['pel_p']+V(-.050,-.001,.015)*a; C['pel_q']=slerp(C['pel_q'],m2q(Rz(-15)@Rx(-71)@Ry(-14)),a); coil(C,a,b,(56,24,19),(46,25,58),(12,-7,14))
    C['bp_l']=C['bp_l']+(V(.079,-.205,.218)-C['bp_l'])*c+V(.034,.010,.012)*np.sin(pi*c)**2+V(-.007,0,.0125)*f; C['b_q_l']=slerp(C['b_q_l'],fdir((.022,-.832,.555)),c); C['mp_l']=C['mp_l']*(1-c)+8*f; C['knee_l']+=8*c; C['hclaw_l']=.8*c; C['tcu_l']=4*c; C['blink_l']=C['blink_r']=.85*b; return C
@clip('Scratch_Ear',72,True,ja='後ろ足で耳の後ろをかく',stiff=1.6)
def _(t):
    u=t*2.4; a,b,c=tr(u,[(0,0),(.46,1),(1.94,1),(2.4,0)]),tr(u,[(.02,0),(.50,1),(1.92,1),(2.38,0)]),tr(u,[(.04,0),(.50,1),(1.90,1),(2.36,0)]); w=ss(.48,.58,u)*(1-ss(1.82,1.92,u)); f=np.sin(2*pi*u*6.5)*w; C=scratch(a,b,c,f); s0=sit()
    for s,p,on,off in(('_l',V(.064,-.321,.022),(.04,.24),(2.14,2.34)),('_r',V(-.067,-.252,.022),(.20,.38),(1.98,2.16))): C['fp'+s]=steps(u,s0['fp'+s],E(),[(*on,p,E(),(0,0,.014)),(*off,s0['fp'+s],E(),(0,0,.014))])[0]
    C['hd_p']=C['hd_p']+V(-.0025*f,0,.0015*f); return ears(C,l=V(-14*b+5*f,-10*b+5*f),r=V(0,-6*b))
