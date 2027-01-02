"""動きのクリップ（60fps）。各関数は t(0〜1) → 制御値。時間を秒で書く所は u=t*長さ。
足は床に固定し、体・頭・耳・ひげ・尾は時間をずらして動かす（全部を同時に動かさない）。"""
from poses import *
from loco import SPD,PER,AMP,DUTY
D60=1/60; WT,WV=PER['w'],SPD['w']; RV=SPD['g']
def step(C,key,u,a,b,dv,h=.016,pit=26):
    """u 秒が a〜b の間に、足 key を dv だけ踏み替える（後の時刻では dv ずれたまま）"""
    w=np.clip((u-a)/(b-a),0,1); q=w*w*(3-2*w); C[key]=C[key]+np.asarray(dv,float)*q+V(0,0,h*np.sin(pi*w)**2); k=('f_q' if key[0]=='f' else 'b_q')+key[-2:]; C[k]=qmul(C[k],E(pit*np.sin(pi*w)**2*(1-.35*w))); return C
def sway(C,x,y=0,r=0):
    """重心の移動：骨盤が先、胸はその6割"""
    C['pel_p']=C['pel_p']+V(x,y,-.22*abs(x)); C['che_p']=C['che_p']+V(.62*x,.4*y,-.10*abs(x)); rot(C,'pel_q',0,0,r); rot(C,'che_q',0,0,-.45*r); C['hd_p']=C['hd_p']+V(.30*x,.2*y,0); return C
def alert(C,k):
    """警戒・注目：耳が前を向き、ひげ袋が前へ出て、瞳孔が開く"""
    ears(C,5*k,-8*k); C['pup']+=.24*k
    for s in S: C['wsk'+s]=C['wsk'+s]+V(16*k,4*k); C['brow'+s]+=.35*k; C['lidl'+s]-=.10*k
    return C
def sniff(C,u,a,n=3,f=5.2,k=1.):
    x=(u-a)*f
    if 0<x<n: q=np.sin(pi*(x%1))**2*k; [C.__setitem__('wsk'+s,C['wsk'+s]+V(9*q,7*q)) for s in S]; C['hd_p']=C['hd_p']+V(0,0,.0007*q)
    return C
# ============================================================ 立ち
@clip('Idle',10,True,ja='立ち待機（呼吸・瞬き・視線・片耳・尾先・重心・足の踏み替え）')
def _(t):
    u=t*10; C=std(); w=tr(u,[(0,0),(4.1,0),(5.7,1),(8.35,1),(9.75,0)]); sway(C,.0125*w,.003*w,1.9*w)                # 重心：左右の後ろ足へ
    step(C,'bp_r',u,5.95,6.45,(.004,-.022,0)); step(C,'bp_r',u,8.75,9.25,(-.004,.022,0),.013); rot(C,'pel_q',0,1.3*tr(u,[(0,0),(5.9,0),(6.5,1),(8.7,1),(9.3,0)]))
    C['mp_r']+=6*tr(u,[(0,0),(6.0,0),(6.5,1),(8.7,1),(9.2,0)])
    add(C,che_p=(.0011*sin(t*3+.2),.0008*sin(t*2+.6),0))                                                             # ごく小さな揺れ
    g=saccade(u,[(0,0,0),(1.95,9,-2),(2.75,12,-3),(4.55,-3,1),(6.95,-11,2),(7.75,-7,0),(9.05,0,0)]); hy=tr(u,[(0,0),(2.12,0),(2.62,11),(4.62,11),(5.25,-1),(7.1,-1),(7.72,-9),(9.1,-9),(9.7,0)]); hp=tr(u,[(0,0),(2.12,0),(2.7,-3),(4.62,-3),(5.3,1),(9.1,1),(9.7,0)])
    hdrel(C,2+hp,hy,-.10*hy); C['hd_p']=C['hd_p']+V(.30*.0125*w,0,0); C['eye']=V(np.clip(g[0]*1.0-hy*.55,-14,14),g[1])
    ears(C,l=V(-3*flick(u,7.35),11*flick(u,7.35,.045)+5*tr(u,[(1.9,0),(2.3,1),(4.4,1),(5.2,0)]),0),r=V(-6*tr(u,[(3.1,0),(3.32,1),(4.05,1),(4.5,0)]),46*tr(u,[(3.1,0),(3.32,1),(3.6,.82),(4.05,.9),(4.5,0)]),8*tr(u,[(3.1,0),(3.35,1),(4.05,1),(4.5,0)])))   # 右耳だけ横の音を拾う
    i=np.arange(8); q=tr(u,[(0,0),(.7,0),(1.25,1),(1.9,-.35),(2.5,0),(5.0,0),(5.45,-.8),(6.05,.7),(6.7,0)]); C['tail_a']=C['tail_a']+5*np.sin(2*pi*(t*2-.07*i))*(.2+.11*i)+q*np.array([0,0,1,3,8,15,24,32]); C['tail_e']=C['tail_e']+abs(q)*np.array([0,0,0,1,3,6,8,8])+2.0*np.sin(2*pi*(t*2-.09*i+.3))*(.2+.1*i)
    sniff(C,u,7.95,3); alert(C,.45*tr(u,[(2.0,0),(2.35,1),(3.9,.8),(5.0,0)])); breath(C,u,2.5,.75); return C      # ループの瞬きは焼かない。同じ所で毎回瞬かないよう、ゲーム側が不規則な間隔（猫の実測で毎分 4 回ほど）で足す
@clip('Idle_LookAround',8,True,ja='見回す')
def _(t):
    u=t*8; C=std(); hy=tr(u,[(0,0),(.55,0),(1.15,36),(2.55,33),(3.35,-8),(3.75,-8),(4.35,-44),(6.1,-41),(6.95,0)]); hp=tr(u,[(0,0),(.55,0),(1.2,-9),(2.55,-6),(3.4,2),(4.4,7),(5.1,4),(6.1,4),(6.9,0)]); hr=tr(u,[(0,0),(1.5,0),(1.95,9),(2.5,9),(3.1,0)])
    g=saccade(u,[(0,0,0),(.48,16,-5),(1.02,4,-2),(1.75,-4,0),(2.42,-15,3),(3.2,-3,0),(3.72,-15,4),(4.25,-4,2),(5.2,5,-3),(6.02,14,0),(6.8,0,0)]); sway(C,.0045*tr(u,[(0,0),(1,0),(2,1),(3.6,-1),(5.6,-1),(7.2,0)]))
    C['che_q']=E(2,1.5+hy*.16,-1); hdrel(C,2+hp,hy,-.08*hy+hr,off=(0,-.012,-.018)); C['eye']=V(*g); wag(C,t*3,5,ev=2.5)
    ears(C,l=V(0,20*tr(u,[(3.6,0),(3.9,1),(4.7,1),(5.2,0)])),r=V(-2,34*tr(u,[(1.6,0),(1.85,1),(2.6,1),(2.95,0)])+10*flick(u,6.3,.045))); alert(C,.9*max(tr(u,[(.5,0),(.9,1),(2.4,.7),(3.0,0)]),tr(u,[(3.7,0),(4.2,1),(5.8,.8),(6.6,0)]))); sniff(C,u,4.75,3); breath(C,u,2.0,.7); return C
# ============================================================ 歩き・走り（その場ループ）
def gait(C,ph,k):
    du=DUTY[k]; A=AMP[k]; O=[o%1 for o in loco.OFF[k]]; St=2*A/du
    for j,(limb,s) in enumerate((('b','_l'),('b','_r'),('f','_l'),('f','_r'))):
        f=(ph-O[j])%1; fr=limb=='f'; h=(loco.HF if fr else loco.HB)[k]; y0=(loco.YF if fr else loco.YB)[k]; pit=0.; fold=loco.FOLD[k]; push=loco.PUSH[k]
        if f<du: u=f/du; y=-A+2*A*u; z=0; heel=-11*(1-ss(0,.35,u))+push*ss(.52,1,u)
        else:
            u=(f-du)/(1-du); q,z,pit,heel=loco.swing(u,h,fold,push,du,dict(w=0,t=.35,g=1.,s=1.)[k]); y=A-St*q+St*(1-du)*u            # 床に対して止まって着く
        b=(mx(FB0,s) if fr else mx(HB0,s))+V(-(loco.NARF if fr else loco.NARB)[k]*G[s]+(loco.BOW*G[s]*np.sin(pi*(f-du)/(1-du)) if f>du else 0),y0+y,z)
        if fr: C['fp'+s]=b; C['f_q'+s]=E(pit); C['hp'+s]=heel*.9; C['fcurl'+s]=.25*pit; C['splay'+s]=2.5*bump(f/du,.35,.4)
        else: C['bp'+s]=b; C['mp'+s]=heel*1.15 if f<du else loco.heelswing(u,{k:1.}); C['tcu'+s]=.28*pit; C['splayh'+s]=2*bump(f/du,.35,.4)
    return C
def gaitloop(ph,k,nz=0.):
    C=stand(); gait(C,ph,k); L=layer(ph,k); O=loco.OFF[k]; du=DUTY[k]
    C['pel_p']=C['pel_p']+L[0]; C['che_p']=C['che_p']+L[2]; C['pel_q']=E(*L[1]); C['che_q']=E(*L[3]); C['hd_p']=loco.headpos(C['che_p'],C['che_q'],I3,L[4],H['head'][2]); C['hd_q']=E(*L[5]); tail(C,loco.TAILG+L[6],np.linspace(.3,1,8)*7*sin(ph-.1)*(1 if k in'wt' else .4))
    for j,s in enumerate(S):
        f=(ph-O[2+j])%1; C['clz'+s]=loco.SCAP[k]*loco.scapula(f,du)+.003; ears(C,**{s[1]:L[7]})
    if nz: add(C,che_p=(.002*sin(nz),0,0),pel_p=(-.002*sin(nz+.2),0,0)); C['hd_q']=qmul(E(1.0*sin(nz+.4),2.6*sin(nz),.8*sin(nz+.1)),C['hd_q']); C['tail_a']=C['tail_a']+5*sin(nz+.15)*np.linspace(.4,1,8)
    return C
@clip('Walk',4*WT,True,speed=SPD['w'],ja='歩く（四拍子・後足が前足の跡に入る）',skip=ALL)
def _(t): u=t*4*WT; C=gaitloop((4*t)%1,'w',t+1e-9); breath(C,u,2*WT,.55,0); ears(C,r=V(0,20*tr(u,[(1.1,0),(1.25,1),(1.6,1),(1.8,0)]))); C['eye']=V(5*tr(u,[(.5,0),(.56,1),(1.9,1),(1.96,-.4),(2.8,-.4),(2.86,0)]),1); return C
@clip('Trot',4*PER['t'],True,speed=SPD['t'],ja='小走り（対角）',skip=ALL)
def _(t): u=t*4*PER['t']; C=gaitloop((4*t)%1,'t',t+1e-9); breath(C,u,2*PER['t'],.7,0); alert(C,.35); return C
@clip('Run',2*PER['g'],True,speed=RV,ja='走る（回転ギャロップ・宙に2回浮く）',skip=ALL,tailk=1.7)
def _(t): C=gaitloop((2*t)%1,'g'); breath(C,t*2*PER['g'],PER['g'],.9,0); C['pup']=.5; [C.__setitem__('wsk'+s,V(-12,0)) for s in S]; return C
@clip('Sprint',2*PER['s'],True,speed=SPD['s'],ja='全力で走る（背骨を大きく使い、宙にいる時間が半分）',skip=ALL,tailk=2.)
def _(t):
    C=gaitloop((2*t)%1,'s'); breath(C,t*2*PER['s'],PER['s'],1.,0); C['pup']=.62
    for s in S: C['wsk'+s]=V(-16,-2); C['lidl'+s]=.06
    return C
# ---- 移動エンジンから切り出すもの
def ramp(n,*k): return np.interp(np.arange(n)*D60,[a for a,_ in k],[b for _,b in k])
def smooth(x,w): k=np.hanning(w+2)[1:-1]; k/=k.sum(); return np.convolve(np.pad(x,(w//2,w-1-w//2),mode='edge'),k,mode='valid')
def cyc(v,om,Tm,cycles=6,**kw):
    """定常の1周期を root 基準で切り出す"""
    m=int(round(Tm/D60)); n=m*cycles+1+30; pa=Path(np.full(n,v),om*np.arange(n)*D60,D60); Cs=loco.run(pa,T_=Tm,steady=True,**kw); a=m*(cycles-1); out=[]
    for i in range(a,a+m+1): p,y,_=pa.at(i*D60); out.append(local(Cs[i],p,y))
    out[-1]=dict(out[0]); return out
def rmclip(Cs,br=2.):
    out=[{k:v for k,v in c.items() if k[0]!='_'} for c in Cs]
    for i,c in enumerate(out): breath(c,i*D60,br,.6,0)
    return out
@clip('Walk_Start',1.4,frames=True,rm=True,ja='歩き出し',skip=ALL)
def _(): n=85; v=smooth(ramp(n,(0,0),(.10,0),(.80,WV)),17); return rmclip(loco.run(Path(v,np.zeros(n),D60),ph0=.30))
@clip('Walk_Stop',1.6,frames=True,rm=True,ja='立ち止まる',skip=ALL)
def _(): k=4*int(WT*60); n=97; v=np.concatenate([np.full(k,WV),smooth(ramp(n,(0,WV),(.10,WV),(.75,0)),17)]); pa=Path(v,np.zeros(k+n),D60); pa.p=pa.p-pa.p[k]; return rmclip(loco.run(pa)[k:])
def turn(deg,sec,tot,T=.50):
    n=int(round(tot*60))+1; y=deg*ss(.12,sec,np.arange(n)*D60); sg=np.sign(deg); Cs=loco.run(Path(np.zeros(n),y,D60),T_=T,track=.92,ph0=.62 if deg>0 else .12,look=lambda t:(-2,sg*20*tr(t,[(0,0),(.22,1),(sec*.75,.7),(sec+.1,0)])))
    for i,c in enumerate(Cs): u=i*D60; c['eye']=V(sg*12*tr(u,[(0,0),(.06,1),(sec*.6,.5),(sec,0)]),0); blinks(c,u,[.10])
    return rmclip(Cs)
@clip('Turn_L90',1.7,frames=True,rm=True,ja='その場で左へ90°',skip=ALL)
def _(): return turn(90,1.36,1.7)
@clip('Turn_R90',1.7,frames=True,rm=True,ja='その場で右へ90°',skip=ALL)
def _(): return turn(-90,1.36,1.7)
@clip('Turn_L180',2.9,frames=True,rm=True,ja='その場で左回りに振り返る',skip=ALL)
def _(): return turn(180,2.4,2.9,.52)
@clip('Turn_R180',2.9,frames=True,rm=True,ja='その場で右回りに振り返る',skip=ALL)
def _(): return turn(-180,2.4,2.9,.52)
@clip('Walk_Left',WT,True,frames=True,speed=WV,ja='左へ曲がりながら歩く',skip=ALL)
def _(): return cyc(WV,45,WT)
@clip('Walk_Right',WT,True,frames=True,speed=WV,ja='右へ曲がりながら歩く',skip=ALL)
def _(): return cyc(WV,-45,WT)
@clip('Run_Left',.35,True,tailk=1.7,frames=True,speed=4.2,ja='左へ曲がりながら走る',skip=ALL)
def _(): return cyc(4.2,85,.35,10)
@clip('Run_Right',.35,True,tailk=1.7,frames=True,speed=4.2,ja='右へ曲がりながら走る',skip=ALL)
def _(): return cyc(4.2,-85,.35,10)
@clip('Stalk',1.6,True,frames=True,speed=.26,ja='忍び歩き（低い姿勢、肩甲骨が背より高く動く）',skip=ALL)
def _():
    low=[-10,-16,-20,-18,-8,4,10,14]; Cs=cyc(.26,0,1.6,low=.092,head_low=.075,duty=.74,calm=.5,offs=(0,.5,.30,.80),tailup=lambda t:(1.,low),look=lambda t:(-3,0)); n=len(Cs)-1
    for i,c in enumerate(Cs): alert(c,1.); c['tail_a'][5:]=c['tail_a'][5:]+np.array([8,16,26])*sin(i/n*2); c['clz_l']+=.004; c['clz_r']+=.004; breath(c,i*D60,1.6,.45,0); c['lidl_l']+=.12; c['lidl_r']+=.12
    return Cs
@clip('Run_Start',1.35,tailk=1.7,frames=True,rm=True,ja='走り出す（沈んで後脚に乗ってから蹴る）',skip=ALL)
def _():
    n=82; t=np.arange(n)*D60; v=smooth(RV*np.clip((t-.24)/.92,0,1)**1.35,11); low=lambda t:tr(t,[(0,0),(.24,.075),(.36,.060),(.64,.004),(.80,0)])
    Cs=loco.run(Path(v,np.zeros(n),D60),ph0=.80,low=low,duty=lambda v:.22+.26*(1-min(v/RV,1))**1.5,weigh=lambda v:(lambda g:dict(w=1-g,t=0.,g=g,s=0.))(float(ss(.2,1.3,v))))      # 小走りを経ずに、後脚をそろえた跳び出しから走りへ
    for i,c in enumerate(Cs): u=i*D60; b=tr(u,[(0,0),(.24,1),(.32,.8),(.52,0)]); add(c,pel_p=(0,.022*b,0),che_p=(0,.026*b,.004*b),hd_p=(0,.014*b,0)); add(c,pel_p=(0,0,.008*bump(u,1.0,.2))); alert(c,.8*ss(.0,.2,u)); c['eye']=V(0,-3*b)
    return rmclip(Cs,.5)
@clip('Run_Stop',1.5,tailk=1.7,frames=True,rm=True,ja='走りから止まる（尻を沈めて前脚で受け、揺り戻す）',skip=ALL)
def _(): k=240; n=91; v=np.concatenate([np.full(k,RV),smooth(ramp(n,(0,RV),(.05,RV),(.36,RV*.42),(.80,0)),11)]); pa=Path(v,np.zeros(k+n),D60); pa.p=pa.p-pa.p[k]; return rmclip(loco.run(pa)[k:],.7)
# ============================================================ 座る・伏せる・丸まる
def sit_mid():
    M=mix(std(),sit(),.5); M['pel_p']=V(0,.086,.262); M['pel_q']=E(-26); arc(M,14,0,0); hdrel(M,5,0,0,.5,(0,-.01,-.012))
    for s in S: M['bp'+s]=mx(HB0,s)+V(.004*G[s],-.085,0); M['mp'+s]=-20; M['b_q'+s]=E(0,5*G[s]); M['fp'+s]=std()['fp'+s]
    return M
@clip('Sit_Down',1.5,ja='座る')
def _(t):
    u=t*1.5; C=seq(t,[(0,std()),(.46,sit_mid()),(.88,sit()),(1,sit())],.022,True,dict(che=.05,hd=.11,tail=.12)); add(C,pel_p=(0,.006*bump(t,.66,.20),.018*bump(t,.66,.20)-.004*bump(t,.86,.10))); C['tail_e'][2:]+=10*bump(t,.45,.3); C['eye']=V(0,6*bump(t,.3,.3)); rot(C,'hd_q',5*bump(t,.35,.35)); breath(C,u,1.5,.7); return blinks(C,u,[.55])
@clip('Sit',9,True,ja='座り待機')
def _(t):
    u=t*9; C=sit(); add(C,che_p=(.0016*sin(t*2),0,0)); hy=tr(u,[(0,0),(1.5,0),(2.1,24),(3.9,22),(4.6,-4),(6.2,-4),(6.7,-20),(7.8,-18),(8.5,0)]); hp=tr(u,[(0,0),(1.5,0),(2.2,-7),(3.9,-5),(4.6,3),(6.2,3),(6.8,0),(8.5,0)]); g=saccade(u,[(0,0,0),(1.42,14,-4),(1.98,3,0),(3.8,-13,3),(4.5,0,2),(6.12,-14,0),(6.62,-3,0),(7.75,9,0),(8.4,0,0)])
    hdrel(C,2+hp,hy,-.10*hy+5*tr(u,[(2.6,0),(3.0,1),(3.6,1),(4.1,0)]),.55,(0,-.004,-.004)); C['eye']=V(*g); q=tr(u,[(0,0),(4.9,0),(5.25,1),(5.7,-.3),(6.1,.4),(6.5,0)]); C['tail_a'][4:]+=np.array([4,10,18,26])*q; C['tail_e'][5:]+=np.array([3,7,10])*abs(q)
    ears(C,l=V(0,24*tr(u,[(6.8,0),(7.0,1),(7.4,1),(7.7,0)])+9*flick(u,3.2,.045)),r=V(-4*tr(u,[(4.7,0),(4.9,1),(5.5,1),(5.9,0)]),40*tr(u,[(4.7,0),(4.9,1),(5.5,1),(5.9,0)]))); alert(C,.5*tr(u,[(1.5,0),(1.9,1),(3.4,.7),(4.2,0)])); sniff(C,u,2.75,3); breath(C,u,2.25,.8); return C
@clip('Sit_Up',1.2,ja='座りから立つ')
def _(t): u=t*1.2; C=seq(t,[(0,sit()),(.10,sit()),(.52,sit_mid()),(1,std())],.022,-1,dict(hd=-.10,che=-.05,tail=.10)); add(C,che_p=(0,-.010*bump(t,.28,.25),0),pel_p=(0,.006*bump(t,.32,.22),.053*bump(t,.29,.25))); C['eye']=V(0,-3*bump(t,.3,.3)); breath(C,u,1.2,.7); return blinks(C,u,[.30])
def lie_mid():
    M=mix(std(),lie(),.5); M['pel_p']=V(0,.104,.276); M['pel_q']=E(4); arc(M,4,0,0); M['che_p'][2]=.252; M['che_q']=E(7); hdrel(M,7,0,0,.4,(0,.004,-.010))
    for s in S: M['fp'+s]=mx(FB0,s)+V(-.002*G[s],-.050,0); M['hp'+s]=-18; M['bp'+s]=mx(HB0,s)+V(.010*G[s],-.055,0); M['mp'+s]=-22; M['elb'+s]=6
    return M
@clip('Lie_Down',.85,ja='前足を出し、胸から腰の順に伏せる',stiff=1.45)
def _(t):
    # 一歩ずつ前へ手をつき、肘で体重を受ける。後ろ足は腰が沈む間に一度だけ運ぶ。
    A,B=std(),lie()
    chest,hip=ss(.08,.70,t),ss(.28,.94,t)
    C=mix(A,B,hip)
    tilt=19*(chest-hip)
    C['pel_q']=qmul(E(tilt),C['pel_q'])
    C['che_q']=qmul(E(tilt),slerp(A['che_q'],B['che_q'],chest))
    C['che_p']=A['che_p']+(B['che_p']-A['che_p'])*chest
    sway=.009*(bump(t,.14,.14)-bump(t,.32,.16))
    add(C,che_p=(sway,.014*(chest-hip),-.005*bump(t,.69,.14)),pel_p=(.5*sway,0,-.005*bump(t,.91,.09)))
    # 視線は前に残す。胸を下ろしてから小さくうなずく。
    C['hd_p']=A['hd_p']+(B['hd_p']-A['hd_p'])*chest+V(.5*sway,.012*(chest-hip),.023*bump(t,.47,.34)-.008*bump(t,.74,.21))
    C['hd_q']=E(2+chest-6*bump(t,.46,.34)+4*bump(t,.73,.22),5*bump(t,.58,.42),0)
    hold_head(C)
    for s,lag in (('_r',0),('_l',.15)):
        for pos,q,start,end,h in (('fp','f_q',.01,.34,.026),('bp','b_q',.34,.76,.022)):
            w=ss(start+lag,end+lag,t)
            lift=np.sin(pi*w)
            C[pos+s]=A[pos+s]+(B[pos+s]-A[pos+s])*w+V(.006*G[s]*lift,0,h*lift)
            C[q+s]=slerp(A[q+s],B[q+s],w)
        C['hp'+s]=A['hp'+s]+(B['hp'+s]-A['hp'+s])*chest
        C['elb'+s]=B['elb'+s]*chest+6*bump(t,.47,.34)
    C['tail_e'][3:]+=9*bump(t,.59,.35)
    return blinks(breath(C,t,1,.68),t,[.64],.7)
@clip('Lie',9,True,ja='伏せ待機（まどろむ）')
def _(t):
    u=t*9; C=lie(); hy=tr(u,[(0,0),(2.6,0),(3.3,-19),(5.6,-17),(6.5,0)]); hp=tr(u,[(0,0),(2.6,0),(3.4,-3),(5.6,-1),(6.5,5),(7.9,6),(8.7,0)]); hdrel(C,3+hp,hy,-.08*hy,.4,(0,.018,-.008)); C['eye']=V(*saccade(u,[(0,0,1),(2.55,-14,0),(3.2,-3,0),(5.5,12,1),(6.3,0,2),(8.5,0,1)]))
    d=.16+.30*tr(u,[(0,0),(1.0,0),(2.2,1),(2.5,0),(6.6,0),(7.6,1),(8.5,1),(8.8,0)]); C['blink_l']=C['blink_r']=d; q=tr(u,[(0,0),(3.6,0),(4.0,1),(4.6,-.4),(5.1,0)]); C['tail_a'][4:]+=np.array([4,10,18,28])*q; C['tail_e'][5:]+=np.array([2,7,12])*abs(q)
    ears(C,l=V(0,38*tr(u,[(1.3,0),(1.5,1),(2.0,1),(2.4,0)])),r=V(0,11*flick(u,5.0,.045)+26*tr(u,[(7.0,0),(7.3,1),(7.8,1),(8.2,0)]))); [C.__setitem__('wsk'+s,V(-6,-3)) for s in S]; breath(C,u,2.25,.9); return C
@clip('Lie_Up',1.6,ja='伏せから立つ')
def _(t): u=t*1.6; C=seq(t,[(0,lie()),(.08,lie()),(.52,lie_mid()),(1,std())],.018,-1,dict(hd=-.10,che=-.06,tail=.08)); add(C,pel_p=(0,0,.026*bump(t,.30,.20))); C['eye']=V(0,-4*bump(t,.25,.25)); breath(C,u,1.6,.8); return blinks(C,u,[.18])
def sleep_breath(C,t,cycles):
    """寝息。吸うと胸から脇腹へふくらみが移り、肩、腰の順に沈む。頬と足先は動かさない。"""
    phase=cycles*t+.04*sin(t)+.018*sin(2*t)
    depth=.91+.08*sin(t)
    def air(lag):
        p=(phase-lag)%1
        return depth*(ss(0,.38,p)-ss(.38,.91,p))
    chest,flank,hip=air(0),air(.032),air(.06)
    C['br']=chest
    C['abd']-=.36*flank
    C['che_p'][2]+=.005*chest
    C['pel_p'][2]+=.0019*hip
    C['che_q']=qmul(C['che_q'],E(0,0,1.2*flank))
    C['pel_q']=qmul(C['pel_q'],E(0,0,.55*hip))
    C['scap_l']-=1.1*flank
    C['elb_l']+=1.4*hip
    return C

@clip('Curl_In',1.55,ja='腰から丸まり、頬を床に預けて尾を巻く',stiff=1.35)
def _(t):
    # 腰の回転が止まる前に鼻先を足へ向け、体を預けたあとに尾先が追いつく。
    C=curlk(ss(0,.66,t),ss(.055,.76,t),ss(.18,.9,t),e=ss(.32,.99,t))
    C['eye']=V(11,9)*bump(t,.3,.30)
    C['tail_a'][4:]-=V(3,8,15,20)*bump(t,.61,.34)
    # 上の手を一度胸元へ引き、頬が着くころに指の力を抜く。
    C['fp_l']+=V(.003,.016,.009)*bump(t,.63,.24)
    C['fcurl_l']+=13*bump(t,.69,.22)
    C['scap_l']-=4*bump(t,.73,.23)
    C['tcu_l']+=7*bump(t,.55,.21)
    add(C,hd_p=(0,0,.009*bump(t,.5,.27)-.0016*bump(t,.9,.1)))
    # 肩を倒しながら細めた目を、そのまま閉じる。
    for s in S: C['blink'+s]=.43*ss(.04,.3,t)+.57*ss(.32,.78,t)
    ears(C,l=V(0,13*flick(t,.29,.035)))
    return breath(C,t,1,.85)
@clip('Curl',16,True,ja='丸まって眠る（頬を横たえ、鼻先に前足を添える）')
def _(t):
    u=t*16
    C=sleep_breath(curl(),t,4)
    # 寝入ったまま白い手をそっと握る。少し遅れて尾先が後ろ足に触れ、またほどける。
    pull=tr(u,[(11.62,0),(11.97,1),(12.18,.85),(13.1,0)])
    C['fp_l']+=V(-.004,.011,.004)*pull
    C['hp_l']+=6*pull
    C['fcurl_l']+=13*bump(u,11.96,.32)+4*pull
    tip=tr(u,[(11.97,0),(12.28,1),(12.85,0)])
    C['tail_e'][5:]+=V(2,11,35)*tip
    C['tail_a'][6:]+=V(4,12)*tip
    return ears(C,l=V(-2,12)*flick(u,4.2,.065),r=V(0,0))
@clip('Curl_Out',1.65,ja='丸まりから頭を上げて伏せへ',stiff=1.3)
def _(t):
    C=curlk(1-ss(.29,.98,t),1-ss(.19,.89,t),1-ss(0,.58,t),shut=1-ss(.01,.24,t),e=1-ss(.1,.65,t))
    ears(C,l=V(6,16)*bump(t,.14,.14))
    return blinks(breath(C,t,1,.8),t,[.64],.65)
@clip('Crouch',4,True,ja='低く構えて狙う（腰を振る）')
def _(t):
    u=t*4; C=crouch(.120); k=tr(u,[(0,0),(1.6,0),(1.95,1),(3.2,1),(3.6,0)]); w=sin(u*2.6)*k; sway(C,.008*w,0,2.6*w); rot(C,'pel_q',0,3.*w); C['hd_p']=crouch(.120)['hd_p']+V(0,-.012*k,-.004*k); hold_head(C); C['hd_q']=E(-4,0,0); alert(C,1.); C['pup']+=.20*k
    C['mp_l']+=5*w; C['mp_r']-=5*w; C['tail_a'][4:]+=np.array([8,16,26,36])*sin(t*3)*(1-.4*k); [C.__setitem__('lidl'+s,C['lidl'+s]+.12) for s in S]; breath(C,u,1.33333,.5); return C
# ============================================================ 顔・声・伸び
@clip('Meow',1.7,ja='鳴く')
def _(t):
    u=t*1.7; C=std(); m=tr(u,[(0,0),(.42,0),(.58,1),(.80,.86),(1.02,.92),(1.24,0)]); a=tr(u,[(0,0),(.30,1),(1.15,1),(1.55,0)]); hdrel(C,2-11*a,0,2*a,1.,(0,-.010-.006*m,-.022+.010*a)); C['jaw']=14*m; C['tong']=.0015*m; C['tcurl']=-6*m
    for s in S: C['blink'+s]=.10*m; C['lidl'+s]=.22*m; C['lip'+s]=V(-8.5*m,-2.4*m); C['wsk'+s]=V(7*m+8*bump(u,.36,.12),5*m); C['brow'+s]=.45*m
    ears(C,4*m,-3*m+7*tr(u,[(.9,0),(1.15,1),(1.4,0)])); C['pup']+=.16*a; C['br']=tr(u,[(0,.2),(.40,1),(1.2,0),(1.7,.2)]); wag(C,t,4); return blinks(C,u,[1.38])
@clip('Yawn',3.2,ja='あくび')
def _(t):
    u=t*3.2; C=sit(); y=tr(u,[(0,0),(.55,0),(1.35,1),(2.05,.96),(2.45,0)]); p=tr(u,[(0,0),(.35,0),(1.3,1),(2.0,1),(2.75,0)]); hdrel(C,2-15*p+9*bump(u,2.45,.4),3*p,3*p,.55,(0,-.004+.008*p,-.004+.004*p)); C['jaw']=41*y; C['tong']=.007*ss(.5,1,y); C['tcurl']=-34*y
    for s in S: C['blink'+s]=min(1.,1.05*max(ss(.02,.45,y),ss(.10,.60,p))); C['lip'+s]=V(3.2*y,1.4*y); C['wsk'+s]=V(-6*y+22*bump(u,1.9,.5),12*y); C['brow'+s]=-.7*y
    ears(C,-14*y,16*y,ro=12*y); C['br']=tr(u,[(0,.2),(.5,.1),(1.5,1.25),(2.3,.2),(3.2,.2)]); add(C,che_p=(0,0,.004*C['br'])); d=tr(u,[(2.45,0),(2.62,1),(2.78,0),(2.92,.6),(3.05,0)]); C['jaw']+=5*d; C['tong']+=.008*d; C['tcurl']+=26*d; return blinks(C,u,[2.95],.8)      # 終わりに口をなめる
@clip('Blink_Slow',5.2,ja='ゆっくり瞬き（半分閉じるのを2回はさんでから、長く閉じる。親しみ）')
def _(t):
    u=t*5.2; C=sit(); b=tr(u,[(0,0),(.45,0),(.72,.55),(1.02,.10),(1.30,.10),(1.60,.65),(1.92,.15),(2.15,.15),(2.72,1),(3.36,1),(4.25,.35),(5.0,0)]); hdrel(C,2+3*tr(u,[(.5,0),(2.4,1),(3.6,.6),(5.0,0)]),2*b,4*tr(u,[(.8,0),(2.7,1),(3.8,.8),(5.1,0)]),.55,(0,-.004,-.004))
    for s in S: C['blink'+s]=b; C['lidl'+s]=.70*b; C['brow'+s]=.25*b; C['wsk'+s]=V(-5*b,-2*b); C['lip'+s]=V(0,.4*b)
    ears(C,l=V(-2*b,10*b),r=V(-2*b,12*tr(u,[(.8,0),(2.2,1),(4,1),(5,0)]))); C['pup']=.34-.06*b; C['tail_a'][5:]+=np.array([5,9,14])*bump(u,3.6,.8); breath(C,u,2.6,.7); return C
@clip('Stretch',3.4,ja='前伸び')
def _(t):
    u=t*3.4; B=std(); B['pel_p']=V(0,.108,.404); B['pel_q']=E(17); arc(B,2,0,0); B['che_p']=V(0,-.138,.264); B['che_q']=E(19); B['hd_p']=V(0,-.344,.330); B['hd_q']=E(-16); hold_head(B)
    for s in S: B['fp'+s]=V(.054*G[s],-.505,.022); lay(B,s,-52,True); B['splay'+s]=11; B['fclaw'+s]=.9; B['mp'+s]=6; B['bp'+s]=mx(HB0,s)+V(0,.015,0); B['wsk'+s]=V(-8,4); B['blink'+s]=.75
    tail(B,[40,42,30,18,14,22,34,44]); ears(B,-12,8,ro=8); C=seq(t,[(0,std()),(.30,B),(.70,B),(1,std())],.026,False,dict(che=-.03,hd=.05,tail=.07)); C['br']=tr(u,[(0,.2),(1.2,1.1),(2.3,.3),(3.4,.2)]); C['pel_p']=C['pel_p']+V(0,.005*sin(u*.9)*bump(t,.5,.3),0); return C
@clip('Ears_Tail_Test',8,ja='耳と尾の動作確認')
def _(t):
    u=t*8; C=std(); hdrel(C,2,0,0); L_=[(0,0,0,0),(.3,0,0,0),(.55,0,60,6),(1.0,0,60,6),(1.25,0,0,0),(2.2,0,0,0),(2.45,-26,48,34),(3.0,-26,48,34),(3.3,8,-10,0),(3.8,8,-10,0),(4.05,0,0,0)]; R_=[(0,0,0,0),(1.2,0,0,0),(1.45,0,60,6),(1.9,0,60,6),(2.2,0,0,0),(2.25,0,0,0),(2.5,-26,48,34),(3.0,-26,48,34),(3.3,8,-10,0),(3.8,8,-10,0),(4.05,0,0,0)]
    f=lambda K:V(*[tr(u,[(k[0],k[i]) for k in K]) for i in(1,2,3)]); ears(C,l=f(L_),r=f(R_)); i=np.arange(8); up=tr(u,[(0,0),(3.9,0),(4.5,1),(5.3,1),(5.9,0)]); C['tail_e']=C['tail_e']*(1-up)+up*np.array([62,80,88,88,84,74,60,44.]); w=tr(u,[(5.6,0),(6.0,1),(7.4,1),(7.8,0)]); C['tail_a']=C['tail_a']+w*34*np.sin(2*pi*(u*1.35-.09*i))*(.35+.12*i); q=tr(u,[(0,0),(.4,1),(.9,-1),(1.4,1),(1.8,0)]); C['tail_a'][4:]+=q*np.array([10,20,32,44]); breath(C,u,2.,.7); return C
@clip('Range_Of_Motion',24,ja='全関節の可動域')
def _(t):
    u=t*24; C=std(); C['pel_q']=E(); C['che_q']=E(); hdrel(C,0,0,0); k=lambda a,h=.55:bump(u,a,h)
    b0=dict(C); neck(C,34*k(.8)-46*k(1.9),58*k(3.)-58*k(4.1),26*k(5.1)-26*k(6.0)); hdrel(b0,0,0,0); e=ss(0,.25,u); C['hd_p']=b0['hd_p']*(1-e)+C['hd_p']*e; C['hd_q']=slerp(E(),C['hd_q'],e)
    C['jaw']=42*k(7.0,.6); C['tong']=.016*k(7.2,.45); C['tcurl']=40*k(7.2,.45)
    for j,s in enumerate(S): C['blink'+s]=k(8.0+.35*j,.3); C['lip'+s]=V(3*k(8.9),2*k(8.9)); C['wsk'+s]=V(24*k(9.3,.4)-24*k(9.9,.4),0); C['brow'+s]=k(9.5,.4)-k(10.1,.4); ears(C,**{s[1]:V(-26*k(10.6+.3*j,.4),55*k(10.6+.3*j,.4),25*k(10.6+.3*j,.4))})
    C['eye']=V(20*k(8.8,.4)-20*k(9.5,.4),14*k(10.1,.35)-14*k(10.7,.35)); C['pup']=.34+.6*k(10.0,.6)-.34*k(11.2,.5)
    p=k(12.0,.8)-0; q=k(13.3,.8); l_=k(14.4,.7)-k(15.6,.7); 
    if p+q+abs(l_)>0: pp,pq,cp,cq=loco.trunk(0,46*p-22*q,V(0,0,-.016-.012*p),0,0,40*l_); C['pel_p']=H['pelvis']+pp; C['pel_q']=E(*pq); C['che_p']=H['chest']+cp; C['che_q']=E(*cq); follow_head(C,(0,-.010,-.012),.6); C['hd_q']=slerp(E(),C['che_q'],.4)
    for (key,qk,s,t0) in(('fp','f_q','_l',16.6),('fp','f_q','_r',18.2),('bp','b_q','_l',19.8),('bp','b_q','_r',21.4)):
        a,b_=k(t0,.55),k(t0+.8,.55); g=max(a,b_); fr=key=='fp'
        if fr: C[key+s]=C[key+s]+V(0,.120*a-.150*b_,.105*a+.115*b_); C[qk+s]=E(78*a+4*b_); C['splay'+s]=13*b_; C['fclaw'+s]=b_; C['fcurl'+s]=20*a
        else: C[key+s]=C[key+s]+V(.012*G[s]*g,-.125*a+.120*b_,.110*a+.075*b_); C[qk+s]=E(6*a+58*b_); C['splayh'+s]=9*a; C['hclaw'+s]=a; C['tcu'+s]=14*b_
        sway(C,-.012*G[s]*g,0,0)
    hold_head(C); C['tail_e']=C['tail_e']+90*k(22.4,.7)*np.linspace(.5,1.1,8); C['tail_a']=C['tail_a']*1+70*(k(23.0,.4)-k(23.5,.4))*np.linspace(.3,1.2,8); breath(C,u,2.,.8); return C
import clips_jump,clips_extra,clips_life,clips_paw,clips_meal,clips_toilet,clips_react      # 読み込むだけで CL に登録される
def _p(n,f): CL['_'+n]=dict(n=2,sec=.03,loop=True,fn=lambda t:f(),prop=None,speed=None,ja='',stiff=1.,skip=(),frames=False,rm=False,tailk=1.,extra=False,pause=None,again=None)
for n_,f_ in(('sit',sit),('lie',lie),('curl',curl),('crouch',crouch),('std',std),('loaf',loaf),('side',side),('back',back)): _p(n_,f_)
