"""暮らしの動き：香箱・ふみふみ・威嚇・嗅ぐ・見上げる・鼻を舐める・寝返り・体を振る・顔を洗う・伸び・驚き・のどを鳴らす・横になって眠る。
立ちで始まり終わるものは足を立ち姿の位置に置いたまま動かすので、立ち待機とそのまま混ぜられる。"""
from poses import *
from clipbase import clip as _clip
from clips import alert,sleep_breath
from clips_extra import lick,washkeys,inhead,onhead,swipe
D60=1/60
def clip(name,sec,loop=False,ja='',**k): return _clip(name,sec,loop,ja=ja,**k)
def hold(u,a,b,c,d): return tr(u,[(a,0),(b,1),(c,1),(d,0)])                       # 立ち上がり a-b、保ち b-c、戻り c-d
def face(C,blink=0.,wsk=0.,brow=0.,lip=(0,0),lid=0.):
    for s in S: C['blink'+s]=max(C['blink'+s],blink); C['wsk'+s]=C['wsk'+s]+V(wsk,.25*wsk); C['brow'+s]+=brow; C['lip'+s]=C['lip'+s]+V(*lip); C['lidl'+s]+=lid
    return C
def arch(C,k,phi=0.,up=0.,near=0.):
    """足を床に付けたまま背を丸める(k>0)・反らす(k<0)。背骨は一様な弧、胴の中心は up だけ上がる"""
    pp,pq,cp,cq=loco.trunk(phi,k,V(0,0,0)); B=std(); m=(B['pel_p']+B['che_p'])/2-(H['pelvis']+H['chest'])/2+V(0,near,up); C['pel_p']=H['pelvis']+pp+m; C['pel_q']=E(*pq); C['che_p']=H['chest']+cp+m; C['che_q']=E(*cq); return C
# ============================================================ 香箱
@clip('Loaf_In',3.0,ja='伏せから香箱へ（片足ずつ胸の下へしまい、腰を落ち着ける）')
def _(t):
    u=t*3.; A,B=lie(),loaf(); w=tr(u,[(0,0),(.5,.25),(1.1,.45),(1.9,.75),(2.6,1)]); C=mix(A,B,w); C['pel_p']=A['pel_p']+(B['pel_p']-A['pel_p'])*ss(1.7,2.6,u)
    for s,a,g in(('_l',.42,-1),('_r',1.28,1)):                                    # 体重を反対へ移し、足を抜いて手首から折り込む
        q=ss(a,a+.80,u); lift=bump(u,a+.36,.40); f0,f1=A['fp'+s],B['fp'+s]; C['fp'+s]=f0+(f1-f0)*q+V(.006*G[s]*lift,-.020*lift,.012*lift); C['f_q'+s]=slerp(A['f_q'+s],B['f_q'+s],ss(a+.12,a+.76,u)); C['hp'+s]=A['hp'+s]+(B['hp'+s]-A['hp'+s])*ss(a+.05,a+.70,u); C['fcurl'+s]=B['fcurl'+s]*q+18*lift; C['elb'+s]=A['elb'+s]+(B['elb'+s]-A['elb'+s])*q
        k=bump(u,a+.34,.55); add(C,che_p=(.014*g*k,0,.014*k),hd_p=(.012*g*k,.004*k,.010*k),pel_p=(.004*g*k,0,0)); rot(C,'che_q',0,0,3.5*g*k); rot(C,'hd_q',6*k,-6*g*k,1.5*g*k)
    v=sin((u-2.05)*1.9)*hold(u,2.0,2.2,2.4,2.8); add(C,pel_p=(.006*v,0,0)); rot(C,'pel_q',0,0,2.4*v); C['eye']=V(-5*bump(u,.8,.5)+5*bump(u,1.65,.5),-6*hold(u,.3,.5,2.,2.3)); face(C,lid=.16*ss(2.2,3,u)); breath(C,u,3.,.9); return blinks(C,u,[.30,2.35])
@clip('Loaf',10,True,ja='香箱座り（目を細めてまどろむ）')
def _(t):
    u=t*10; C=loaf(); hy=tr(u,[(0,0),(3.0,0),(3.8,13),(5.9,12),(6.8,0)]); n=tr(u,[(0,0),(1.2,.2),(2.6,.55),(2.95,0),(6.9,0),(8.4,.75),(8.7,.15),(10,0)]); hdrel(C,4+7*n,hy,-.10*hy,.35,(0,LOAFH[1],LOAFH[2]-.007*n)); C['eye']=V(*saccade(u,[(0,0,1),(2.92,11,-1),(3.6,2,0),(5.8,-9,1),(6.6,0,1)]))
    for s in S: C['blink'+s]=.10+.55*n; C['wsk'+s]=V(-5,-3); C['lidl'+s]=.70
    ears(C,l=V(0,30*hold(u,4.1,4.3,4.8,5.2)+10*flick(u,7.6,.045)),r=V(0,24*hold(u,1.7,1.9,2.3,2.7))); C['tail_a'][5:]+=np.array([6,14,22])*tr(u,[(5.0,0),(5.4,1),(5.9,-.4),(6.4,0)]); breath(C,u,2.5,1.,.0014); return C
@clip('Loaf_Out',2.2,ja='香箱から伏せへ（前足を片方ずつ出す）')
def _(t):
    u=t*2.2; A,B=loaf(),lie(); w=ss(.10,1.9,u); C=mix(A,B,w)
    for s,a,g in(('_r',.18,1),('_l',.86,-1)):
        q=ss(a+.04,a+.66,u); lift=bump(u,a+.30,.34); C['fp'+s]=A['fp'+s]+(B['fp'+s]-A['fp'+s])*q+V(.006*G[s]*lift,-.022*lift,.012*lift); C['f_q'+s]=slerp(A['f_q'+s],B['f_q'+s],ss(a,a+.52,u)); C['hp'+s]=A['hp'+s]+(B['hp'+s]-A['hp'+s])*ss(a+.05,a+.66,u); C['fcurl'+s]=A['fcurl'+s]*(1-q)+10*lift; C['elb'+s]=A['elb'+s]+(B['elb'+s]-A['elb'+s])*q
        k=bump(u,a+.28,.45); add(C,che_p=(.014*g*k,0,.026*k),hd_p=(.010*g*k,-.004*k,.022*k)); rot(C,'che_q',0,0,3.5*g*k); rot(C,'hd_q',-2*k,-4*g*k,0)
    face(C,lid=.14*(1-ss(0,.8,u))); breath(C,u,2.2,.9); return blinks(C,u,[.16,1.4])
# ============================================================ 立ったままの仕草
@clip('Knead',2.8,True,ja='ふみふみ（左右の前足で交互に押す）')
def _(t):
    u=t*2.8; C=std(); add(C,pel_p=(0,-.006,-.030),che_p=(0,.012,-.052)); C['pel_q']=E(-3); C['che_q']=E(7); f=(2*t)%1; d=cos(f-.22); add(C,che_p=(.010*d,.003*sin(2*f),.005*cos(2*f-.35)),pel_p=(.004*cos(f-.32),0,.0015*cos(2*f-.5))); C['che_q']=qmul(C['che_q'],E(0,-2.5*d,3.2*d))
    hdrel(C,13+1.6*cos(2*f-.55),3*cos(f-.45),2*cos(f-.40),.6,(0,-.004,-.034))
    for s,o in(('_l',0.),('_r',.5)):
        p=(f-o)%1; push=float(ss(.02,.20,p)*(1-ss(.46,.60,p))); up=float(np.sin(pi*np.clip((p-.56)/.42,0,1))**2)          # 押す: 指を開いて爪が少し出る → 離す: 指を丸めて持ち上げる
        C['fp'+s]=C['fp'+s]+V(0,-.034+.012*up,.026*up); C['f_q'+s]=E(26*up); C['hp'+s]=-10-13*push+10*up; C['fcurl'+s]=16*up; C['splay'+s]=13*push; C['fclaw'+s]=.75*push; C['clz'+s]=.017*push-.008*up; C['elb'+s]=5; C['mp'+s]-=9; C['blink'+s]=.52+.10*cos(t-.3)
    ears(C,-3,8,ro=4); face(C,wsk=-4,lid=.20,lip=(0,.5)); tail(C,[10,26,34,30,18,6,16,30]); wag(C,t,6,.08,3); breath(C,u,1.4,.9); return C
@clip('Hiss',2.4,ja='威嚇（身を引いて背を丸め、耳を伏せ、口を開けて息を吐く）')
def _(t):
    u=t*2.4; C=std(); e=tr(u,[(0,0),(.10,.12),(.34,1),(1.45,1),(2.2,0)]); r=tr(u,[(0,0),(.20,1),(1.62,1),(2.35,0)]); m=tr(u,[(0,0),(.30,0),(.44,1),(.95,.94),(1.32,.80),(1.60,0)]); q=.0016*np.sin(u*2*pi*9)*m
    arch(C,52*e,3-3*e,.026*e,.024*e); add(C,che_p=(q,0,-.018*e),pel_p=(-.6*q,0,0)); hdrel(C,4*e-8*m,4*e,-7*e,.55,(0,-.010+.036*e-.022*m,-.022-.020*e-.008*m)); C['jaw']=30*m; C['tong']=.002*m; C['tcurl']=-20*m
    for s in S: C['lip'+s]=V(3.0*m,2.2*m); C['wsk'+s]=V(-22*r,7*m-3*r); C['brow'+s]=-.95*r; C['lidl'+s]=.40*r; C['blink'+s]=.10*m; C['hp'+s]-=5*e; C['mp'+s]-=12*e; C['clz'+s]=.008*e; C['fclaw'+s]=.5*e
    ears(C,l=V(-26,46,34)*r,r=V(-26,48,34)*tr(u,[(0,0),(.05,0),(.24,1),(1.75,1),(2.4,0)])); C['pup']=.34+.46*r; C['puff']=tr(u,[(.05,0),(.45,1),(1.7,.8),(2.4,.15)]); C['tail_e']=C['tail_e']+(np.array([24,10,-22,-44,-50,-46,-40,-34.])-C['tail_e'])*tr(u,[(0,0),(.12,0),(.55,1),(1.7,1),(2.4,0)]); C['tail_a'][5:]+=np.array([5,10,16])*sin(u*1.6)*e
    C['br']=tr(u,[(0,.2),(.36,1.15),(1.40,-.10),(1.9,.5),(2.4,.2)]); return blinks(C,u,[.05,1.95],.8)
@clip('Sniff',3.6,ja='床の匂いを嗅ぐ')
def _(t):
    u=t*3.6; C=std(); d=tr(u,[(0,0),(.12,0),(.85,1),(2.75,1),(3.5,0)]); x=tr(u,[(.8,0),(1.35,.030),(1.75,.022),(2.35,-.030),(2.75,-.012),(3.2,0)]); n=max((np.sin(pi*(((u-a)*5.4)%1))**2 if a<u<a+k/5.4 else 0.) for a,k in((.62,3),(1.30,5),(2.32,4)))
    P=dict(C); add(C,che_p=(.35*x,.006,-.090),pel_p=(0,-.004,-.022)); C['che_q']=E(24,40*x); C['pel_q']=E(4); mouth_to(C,(x,-.388+.012*sin(u*.6),.028+.0035*n),66,-90*x,80*x); reach_head(C); C=mix(P,C,d)
    for s in S: C['elb'+s]=8*d; C['hp'+s]=-3-9*d; C['wsk'+s]=V(15*d+8*n,5*n); C['brow'+s]=-.15*d; C['lidl'+s]=.10*d; C['clz'+s]=.012*d
    ears(C,l=V(6*d,-6*d+30*hold(u,1.55,1.75,2.1,2.4)),r=V(6*d,-8*d)); C['eye']=V(60*x,8*d-14*hold(u,2.7,2.76,3.0,3.3)); C['pup']+=.12*d; i=np.arange(8); C['tail_e']=C['tail_e']+d*np.array([4,14,20,18,10,2,-2,-2]); C['tail_a']=C['tail_a']+d*7*np.sin(2*pi*(u*.7-.09*i))*(.2+.13*i); C['br']=.3+.35*n*d; return blinks(C,u,[.30,3.05])
@clip('Look_Up',4,ja='見上げる（目が先、頭と胸が後）')
def _(t):
    u=t*4; C=std(); h=tr(u,[(0,0),(.16,0),(.72,.92),(1.5,1),(2.9,.96),(3.65,0)]); c=tr(u,[(0,0),(.36,0),(1.05,1),(2.95,1),(3.9,0)]); y=tr(u,[(0,0),(1.5,0),(2.0,9),(2.6,-5),(3.2,0)]); r=hold(u,1.65,2.05,2.5,2.9)
    add(C,che_p=(0,.010*c,.009*c),pel_p=(0,.012*c,-.010*c)); C['che_q']=qmul(C['che_q'],E(-8*c)); hdrel(C,3-37*h,y,8*r,.8,(0,-.010+.020*h,-.022+.004*h)); C['eye']=V(*(saccade(u,[(0,0,0),(.05,0,-15),(1.42,6,-9),(2.0,-7,-10),(2.62,0,-6),(2.88,0,4),(3.5,0,0)]))); alert(C,tr(u,[(.05,0),(.35,1),(2.8,.8),(3.6,0)])); ears(C,l=V(0,-6*h),r=V(0,18*hold(u,2.2,2.4,2.7,3.0)))
    C['tail_a'][4:]+=np.array([4,9,16,24])*tr(u,[(1.1,0),(1.5,1),(2.0,-.7),(2.5,.5),(3.0,0)]); C['tail_e'][5:]+=np.array([3,8,12])*hold(u,1.1,1.6,2.4,3.); breath(C,u,2.,.6); return blinks(C,u,[.66,2.86])
@clip('Lick_Nose',1.8,ja='鼻を舐める')
def _(t):
    u=t*1.8; C=std(); hdrel(C,2,0,0,1.); L=lambda a,k:(ss(a,a+.14,u)*(1-ss(a+.40,a+.54,u))*k,ss(a+.10,a+.33,u)); (o1,s1),(o2,s2)=L(.16,1.),L(.86,.80); o=o1+o2; C['jaw']=10*o; C['tong']=.038*o; C['tcurl']=(20-98*s1)*o1+(16-92*s2)*o2; rot(C,'hd_q',2.5*o1-3*o1*s1+2*o2); add(C,hd_p=(0,0,-.0015*o))
    for s in S: C['blink'+s]=.42*min(1,o1+.5*o2); C['wsk'+s]=V(-7*o+9*bump(u,1.48,.14),3*o); C['lip'+s]=V(.8*o,.9*o)
    ears(C,-3*o,6*o); breath(C,u,1.8,.6); return blinks(C,u,[1.46],.9)
@clip('Shake_Body',2.0,ja='体を振る（頭から尾へ伝わる）',stiff=3.2)
def _(t):
    u=t*2.; C=std(); hz=6.2; w=lambda a,b,c,d,lag,amp:amp*np.sin(2*pi*hz*(u-lag))*hold(u,a,b,c,d); hr,cr,pr=w(.22,.42,.95,1.25,0,30),w(.34,.60,1.10,1.40,.050,15),w(.52,.82,1.24,1.58,.105,13); k=hold(u,.0,.22,1.35,1.9)
    add(C,pel_p=(-.00035*pr,0,-.012*k),che_p=(-.0004*cr,.004*k,-.014*k)); C['che_q']=qmul(C['che_q'],E(0,-.25*cr,cr)); C['pel_q']=qmul(C['pel_q'],E(0,.2*pr,pr)); hdrel(C,8*k,.35*hr,hr,.8,(0,-.014*k-.010*(1-k),-.022-.018*k)); i=np.arange(8); C['tail_a']=C['tail_a']+hold(u,.70,1.0,1.42,1.85)*20*np.sin(2*pi*hz*.5*(u-.15-.030*i))*(.4+.12*i); C['tail_e']=C['tail_e']+16*k
    for s in S: C['blink'+s]=hold(u,.10,.26,1.20,1.42); C['wsk'+s]=V(-8*k+.12*hr*G[s],.10*hr); C['mp'+s]-=5*k; C['hp'+s]-=3*k; C['clz'+s]=.0004*cr*G[s]; C['splay'+s]=4*k
    ears(C,l=V(-6*k,14*k-.35*hr,.55*hr),r=V(-6*k,14*k+.35*hr,-.55*hr)); C['br']=.3+.5*k; return blinks(C,u,[1.72],.8)
@clip('Stretch_Arch',3.6,ja='背を丸める伸び')
def _(t):
    u=t*3.6; C=std(); k=tr(u,[(0,0),(.20,-.10),(1.25,1),(2.15,1.04),(3.10,0)]); hk=tr(u,[(0,0),(.35,0),(1.45,1),(2.1,1),(2.9,-.12),(3.4,0)]); q=.0010*np.sin(u*2*pi*8)*hold(u,1.35,1.6,1.95,2.2)
    arch(C,88*k,1-2*k,.058*k,.010*k); add(C,che_p=(q,0,0),pel_p=(-q,0,0)); hdrel(C,3+30*hk,2*hk,0,.7,(0,-.010+.026*hk,-.022-.026*hk))
    for s in S: a=ss(.35,.8,u)*(1-ss(2.6,3.05,u)) if s=='_l' else ss(.55,1.,u)*(1-ss(2.8,3.25,u)); C['mp'+s]+=10*k; C['bp'+s]=C['bp'+s]+V(0,-.072*a,.012*(bump(u,.58 if s=='_l' else .78,.24)+bump(u,2.82 if s=='_l' else 3.02,.24))); C['hp'+s]+=5*k; C['clz'+s]=.012*k; C['blink'+s]=.9*hold(u,.7,1.2,2.2,2.7); C['wsk'+s]=V(-7*k,0)
    ears(C,-8*k,8*k,ro=5*k); C['tail_e']=C['tail_e']+(np.array([58,66,44,4,-40,-66,-72,-60.])-C['tail_e'])*tr(u,[(.15,0),(1.35,1),(2.3,1),(3.3,0)]); C['br']=tr(u,[(0,.2),(1.3,1.1),(2.4,.1),(3.6,.2)]); return blinks(C,u,[3.2],.8)
@clip('Startle',2.0,ja='驚いて跳ね、背を丸めて尾を膨らませる',stiff=2.4)
def _(t):
    u=t*2.; C=std(); T1,T2=.10,.28; a=np.clip(u-T1,0,T2-T1); z=.5*G0*a*(T2-T1-a); e=tr(u,[(0,0),(.05,-.15),(.20,1),(1.05,1),(1.85,0)]); l=bump(u,.36,.12); arch(C,72*e,-2*e,.046*e-.024*l,.012*e); add(C,che_p=(.010*e,0,z),pel_p=(-.012*e,0,z+.006*e)); C['che_q']=qmul(E(0,7*e),C['che_q']); C['pel_q']=qmul(E(0,-6*e),C['pel_q'])
    hdrel(C,-2*e,13*e,-3*e,.5,(0,-.010+.030*e,-.022+.004*e)); C['eye']=V(9*hold(u,.02,.05,.9,1.4),0)
    for s in S:
        o=.018 if s=='_l' else 0.; b=np.clip((u-T1-o)/(T2-T1),0,1); c,c2=1.55+3*o,1.62-3*o; n,m=(ss(.18,.70,b)*(1-ss(x-.12,x+.12,u)) for x in(c,c2)); C['fp'+s]=C['fp'+s]+V(.010*G[s]*n,.034*n,.95*z+.014*np.sin(pi*b)+.016*bump(u,c,.18)); C['f_q'+s]=E(26*np.sin(pi*b)**2); C['bp'+s]=C['bp'+s]+V(.006*G[s]*m,-.058*m,.95*z+.010*np.sin(pi*b)+.016*bump(u,c2,.18)); C['b_q'+s]=E(18*np.sin(pi*b)**2); C['mp'+s]+=14*e; C['hp'+s]+=6*e; C['splay'+s]=8*hold(u,.2,.3,.9,1.4); C['fclaw'+s]=.6*hold(u,.2,.3,.9,1.4); C['clz'+s]=.012*l; C['wsk'+s]=V(-10*e,3*e); C['brow'+s]=.5*e; C['lidl'+s]=-.18*e
    ears(C,l=V(-14*e,22*e,14*e),r=V(-12,20,12)*tr(u,[(0,0),(.08,0),(.26,1),(1.0,1),(1.7,0)])); C['pup']=.34+.62*tr(u,[(.05,0),(.30,1),(1.2,.9),(2.,.3)]); C['puff']=tr(u,[(.06,0),(.32,1),(1.2,.9),(2.,.3)]); C['tail_e']=C['tail_e']+(np.array([72,84,86,76,52,16,-24,-46.])-C['tail_e'])*tr(u,[(0,0),(.08,0),(.36,1),(1.15,1),(1.9,0)]); C['ground']=0. if T1<u<T2 else 1.; C['br']=tr(u,[(0,.2),(.2,1.1),(1.0,.9),(1.3,.1),(2.,.2)]); return blinks(C,u,[.05,1.5],.85)
@clip('Paw_Tap',2.4,ja='前足でちょんちょんと触って確かめる',stiff=2.)
def _(t):
    u=t*2.4; B=std(); C=std(); k=tr(u,[(0,0),(.08,0),(.42,1),(1.75,1),(2.3,0)]); d1,d2=bump(u,.86,.13),bump(u,1.24,.12)+.7*bump(u,1.52,.10); d=max(d1,d2); add(C,che_p=(-.020*k,-.004*k,-.020*k),pel_p=(-.012*k,.010*k,-.018*k)); C['che_q']=qmul(E(5*k,-5*k,4*k),C['che_q']); hdrel(C,3+19*k-4*bump(u,1.0,.2),-3*k,-7*tr(u,[(.5,0),(.8,1),(1.7,.8),(2.1,0)]),.6,(0,-.010,-.022-.012*k))
    up=V(.052,-.402,.120); tap=V(.046,-.440,.030); hold_head(C); reach_head(C); C['fp_l']=B['fp_l']+(up-B['fp_l'])*k+(tap-up)*d*k+V(0,0,.020*np.sin(pi*k)); C['f_q_l']=E(46*k-34*d*k,-4*k); C['hp_l']=-3+8*k-14*d; C['fcurl_l']=14*k*(1-d); C['splay_l']=9*d; C['elb_l']=6*k; C['clz_r']=.014*k; alert(C,k); C['eye']=V(0,8*k); C['tail_a'][5:]+=np.array([8,16,26])*np.sin(2*pi*u*.9)*k; breath(C,u,1.2,.6); return blinks(C,u,[.30,2.0])
# ============================================================ 座ったまま
@clip('Purr',6,True,ja='のどを鳴らす（目を細め、顔を少し上げる）')
def _(t):
    u=t*6; C=sit(); n=.5+.5*sin(t*2-.25); hy=6*sin(t-.1); hdrel(C,-3-3*n,hy,-3+2*sin(t+.2),.55,(0,-.004,-.004)); hum=np.sin(2*pi*12.5*u)*(.7+.3*cos(t*4)); add(C,che_p=(0,0,.00035*hum),hd_p=(0,0,.00025*hum))      # 実際は 25Hz 前後。60fps に収まる半分の速さで、ごく小さく
    for s in S: C['blink'+s]=.24+.22*n; C['lidl'+s]=.85; C['wsk'+s]=V(3+.6*hum,1); C['lip'+s]=V(.2,.9); C['brow'+s]=.15
    ears(C,l=V(0,7+5*sin(t)),r=V(0,9-4*sin(t+.3))); C['pup']=.30; C['tail_a'][5:]+=np.array([5,11,18])*sin(t*2); C['tail_e'][6:]+=np.array([4,8])*abs(sin(t*2)); breath(C,u,1.5,.8); C['br']+=.05*hum; return C
@clip('Wash_Face',7.2,ja='顔を洗う（右前足を舐め、頬の後ろから口元へ三度撫でる）',stiff=2.)
def _(t):
    u=t*7.2; s0=inhead(sit()); L,L2,P,U,M,N,B=washkeys(s0)
    K=[(0,s0),(.66,L),(1.36,L),(1.56,L2),(1.90,L2),(2.06,B),(2.27,P),(2.50,U),(2.80,M),(3.06,N),(3.36,P),(3.62,U),(3.92,M),(4.16,N),(4.38,B),(4.62,L2),(5.04,L2),(5.19,B),(5.40,P),(5.62,U),(5.90,M),(6.16,N),(6.42,B),(7.2,s0)]; C=seq(u,K,.0)
    if .66<u<6.42: onhead(C)
    for a,b,n in((.72,1.34,2),(1.58,1.88,1),(4.64,5.02,1)):
        if a<u<b: lick(C,(u-a)/(b-a)*n%1,1.,6)
    swipe(C,u,(2.50,3.62,5.62)); C['tail_a'][5:]+=np.array([4,9,16])*sum(tr(u,[(c,0),(c+.4,1),(c+.8,-.3),(c+1.2,0)]) for c in(1.1,3.3,5.2)); breath(C,u,2.4,.7,.0012); return blinks(C,u,[.30,6.9])
# ============================================================ 横になる・転がる
def sidek(a,b,c):
    C=turnover(lie(),side(),a,b,c,-.053)
    # 腰骨、肩の外側を順に支点にする。頬が着くまで首で少し支える。
    add(C,pel_p=(0,0,.041*np.sin(pi*a)),che_p=(0,0,.041*np.sin(pi*b)),hd_p=(0,0,.028*np.sin(pi*c)))
    # 下側のかかとは腰の真下に引っ込めず、膝を畳んだまま前へ逃がす。
    C['bp_r']+=V(-.024,-.067,.002)*np.sin(pi*ss(0,.72,a))
    # 肘を伸ばし切る前に右手を引く。左手は少し先へ残す。
    C['fp_r'][0]-=.034*np.sin(pi*b)**2
    C['fp_l'][1]-=.018*np.sin(pi*b)
    for s in S:
        C['fp'+s][2]+=.007*np.sin(pi*ss(0,.38,b))
        C['bp'+s][2]+=.005*np.sin(pi*ss(0,.34,a))
    return C

@clip('Sleep_Side_In',.8,ja='腰を横へ流し、肩、頬の順に床に預ける',stiff=1.5)
def lie_side(t):
    C=sidek(ss(0,.69,t),ss(.12,.84,t),ss(.4,.94,t))
    C['eye']=V(10,4)*bump(t,.36,.36)
    C['tail_a'][4:]+=V(7,14,22,29)*bump(t,.5,.5)
    C['fcurl_l']+=12*bump(t,.74,.26)
    for s in S: C['blink'+s]=ss(.56,.96,t)
    return breath(C,t,1,.7)

@clip('Sleep_Side',12,True,ja='横になって眠る（脚と耳がときどき動く）')
def _(t):
    u=t*12
    C=sleep_breath(side(),t,3)
    q=bump(u,7.2,.19)+.6*bump(u,7.56,.15)
    C['fp_l']+=V(-.009,-.006,.004)*q
    C['fcurl_l']+=12*q
    C['fcurl_r']+=6*bump(u,7.68,.18)
    C['tcu_l']+=8*bump(u,8.1,.24)
    C['tail_a'][6:]+=V(8,16)*tr(u,[(3.2,0),(3.5,1),(4.4,0)])
    for s in S: C['wsk'+s]=V(-8+8*q,-4)
    return ears(C,l=V(-3*flick(u,5.1),18*flick(u,5.1,.05)),r=V(0,0))
@clip('Sleep_Side_Out',1.05,ja='横倒しから起きて伏せへ（頭、胸、腰の順）',stiff=1.4)
def side_lie(t):
    C=sidek(1-ss(.27,.98,t),1-ss(.14,.81,t),1-ss(.02,.53,t))
    for s in S: C['blink'+s]=1-ss(0,.24,t)
    return breath(C,t,1,.7)

# 仰向けでくつろぐ。腰を開く量と肩の返しを分け、頭と脚は体を追い越してから戻す。
def belly(hip=0.,shoulder=0.,cheek=0.,reach=0.,kick=0.):
    C=stand()
    C['pel_p']=V(-.032+.018*hip,.082,.045)
    C['pel_q']=m2q(Rz(4+5*hip)@Ry(-169+21*hip)@Rx(-3))
    arc(C,12-6*reach,-7-8*hip, -4+19*shoulder-21*hip)
    C['che_p'][2]=.050+.004*reach
    Rc,Rp=q2m(C['che_q']),q2m(C['pel_q'])
    neck(C,-6,-9-7*cheek)
    C['hd_p'][2]=.076+.020*reach+.009*ss(0,.65,shoulder)
    C['hd_q']=m2q(Rc@Rz(-22-14*cheek)@Rx(30+6*cheek-15*reach)@Ry(13+14*cheek))
    hold_head(C)
    for s in S:
        g=G[s]
        # 白い手を少し高く、もう片方は胸側に丸める。伸びでは肩から前へ送る。
        w=reach if g>0 else 0.
        f=V(.087*g,-.134-.011*g,-.172-.011*g)
        C['fp'+s]=C['che_p']+Rc@(f+(V(.109,-.360,-.145)-f)*w)
        C['f_q'+s]=m2q(Rc@Rz(-g*(13-17*w))@Rx(90-111*w))
        C['hp'+s]=26-35*w
        C['fcurl'+s]=11-12*w
        C['splay'+s]=7*w
        # 左右の膝の高さを変え、つま先は外へ。片脚だけゆっくり伸ばす。
        k=kick if g<0 else 0.
        C['bp'+s]=C['pel_p']+Rp@V(g*(.167+.013*g-.011*k),.216+.013*g+.084*k,-.077+.014*g+.019*k)
        C['b_q'+s]=m2q(Rp@Rz(-g*(38-20*k))@Rx(112+12*k))
        C['mp'+s]=4
        C['knee'+s]=11
        C['tcu'+s]=6-7*k
        C['blink'+s]=.12
    ears(C,-11,9,ro=19)
    return tail(C,[-18,-9,-3,0,0,1,2,3],[9,17,23,30,41,54,68,79])

def open_belly(a,b,c):
    C=turnover(side(),belly(),a,b,c)
    # 転がる勢いで上側の脚が先に伸び、腰を追い越してから落ち着く。
    C['bp_l']+=q2m(C['pel_q'])@V(.018,0,-.067)*np.sin(pi*a)
    add(C,pel_p=(0,0,-.009*np.sin(pi*a)),che_p=(0,0,-.007*np.sin(pi*b)),hd_p=(0,0,.037*np.sin(pi*c)))
    return C

@clip('Belly_In',.65,ja='横向きからあごを上げ、前足をたたんでお腹を見せる',stiff=1.6)
def belly_in(t):
    C=open_belly(ss(.13,.96,t),ss(.02,.85,t),ss(0,.76,t))
    C['fp_l']+=V(-.018,-.035,.008)*bump(t,.49,.42)
    C['fcurl_r']+=12*bump(t,.76,.24)
    C['tail_a'][3:]-=V(5,11,18,25,32)*bump(t,.62,.38)
    return breath(C,t,1,.65)

@clip('Belly_Out',.75,ja='後ろ足をそろえて横向きに戻り、目を閉じる',stiff=1.5)
def belly_out(t):
    C=open_belly(1-ss(0,.81,t),1-ss(.14,.94,t),1-ss(.19,.98,t))
    C['bp_l']+=V(.012,.034,.022)*bump(t,.36,.36)
    return breath(C,t,1,.72)

@clip('Belly_Up',10,True,ja='お腹を見せてくつろぐ（背をすり寄せ、目を細めて片手を伸ばす）',stiff=1.4)
def belly_up(t):
    u=t*10
    # 背中を二度こすり、ひと息おいて対角の手足をぐーっと伸ばす。
    rock=lambda v:tr(v,[(0,0),(.58,.74),(1.27,-.56),(2.08,.38),(2.94,0),(4.42,0),(5.62,-.52),(6.63,-.35),(7.46,.42),(8.67,0)])
    reach=hold(u,4.65,5.85,6.47,7.53)
    kick=.52*bump(u,1.83,.55)+hold(u,5.12,6.08,6.6,7.73)
    C=belly(rock(u-.22),rock(u),rock(u-.09),reach,kick)
    Rc=q2m(C['che_q'])
    for s,lag in (('_l',.0),('_r',.29)):
        v=u-lag
        flex=bump(v,.51,.45)+.65*bump(v,1.59,.52)+.5*bump(v,7.79,.59)
        C['fp'+s]+=Rc@V(-.025*G[s],.026,.024)*flex
        C['fcurl'+s]+=15*flex
        C['hp'+s]+=6*flex
        C['tcu'+s]+=9*bump(v,2.26,.21)
        C['blink'+s]+=.86*hold(u,.16,.61,1.49,2.32)+.36*hold(u,4.87,5.72,6.78,7.65)
    C['eye']=saccade(u,[(0,0,0),(2.14,-15,7),(2.42,-6,3),(3.32,11,4),(4.12,-4,2),(5.06,0,0),(7.56,-11,6),(8.25,7,2),(9.37,0,0)])
    C['abd']=.36*bump(u,.46,.35)+.28*bump(u,1.42,.46)-.18*reach
    C['tail_a'][2:]+=V(5,12,20,28,34,39)*(-rock(u-.38)+.48*bump(u,3.55,.56))
    C['tail_e'][5:]+=V(3,7,14)*bump(u,3.42,.31)
    ears(C,l=V(-3,14)*flick(u,3.38),r=V(-4,11)*flick(u,8.26))
    return breath(C,u,2.5,.85)

@clip('Roll_Over',7,ja='仰向けに転がって背中をこすり、また起きる',stiff=1.45)
def _(t):
    u=t*7
    if u<.8: return lie_side(u/.8)
    if u<1.45: return belly_in((u-.8)/.65)
    if u>=5.95: return side_lie((u-5.95)/1.05)
    if u>=5.2: return belly_out((u-5.2)/.75)
    # 自分で転がるときは、くつろいでいるときより大きく左右へ勢いをつける。
    v=u-1.45
    swing=lambda x:tr(x,[(0,0),(.56,-.94),(1.21,.78),(1.93,-.72),(2.57,.62),(3.38,0)])
    C=belly(swing(v-.20),swing(v),swing(v-.09),kick=.73*bump(v,1.84,.65))
    for s in S:
        q=swing(v-.10)*G[s]
        C['fp'+s]+=q2m(C['che_q'])@V(.018,-.035*q,-.024*q)*abs(q)
        C['fcurl'+s]+=9*q
        C['blink'+s]+=.44*bump(v,1.62,1.5)
    C['tail_a'][2:]-=V(5,13,21,29,39,48)*swing(v-.32)
    return blinks(breath(C,v,1.875,.75),v,[.67,2.65])

@clip('Belly_Swat',3.4,ja='仰向けで手を払い、ひと呼吸見つめて寝返りを打ち、伏せる',stiff=1.8)
def belly_swat(t):
    u=t*3.4
    # 目、耳、顔の順に手を追う。肩で払ってから腰が返る。少し見つめてもう一度転がる。
    if u<2.52:
        a=tr(u,[(0,1),(.14,1),(.64,.04),(1.37,.04),(1.72,.26),(2.03,.97),(2.48,0)])
        b=tr(u,[(0,1),(.07,1),(.51,.12),(1.27,.12),(1.62,.56),(1.91,1),(2.52,0)])
        c=tr(u,[(0,1),(.06,1),(.46,.17),(1.2,.17),(1.66,.84),(1.97,1),(2.5,0)])
        C=open_belly(a,b,c)
    else: C=side_lie((u-2.52)/.88)
    Rc=q2m(C['che_q'])
    watch=tr(u,[(0,0),(.05,0),(.24,1),(.54,.24),(1.19,.94),(1.48,.84),(1.8,.12),(2.08,.4),(2.44,.89),(2.61,1),(3.14,0)])
    turn=tr(u,[(0,0),(.07,0),(.32,1),(.69,.87),(1.21,.68),(1.61,-.44),(2.06,.33),(2.5,.78),(2.99,-.46),(3.4,0)])
    C['hd_p']+=V(.016*turn,.013*watch,.052*watch)
    C['hd_q']=m2q(q2m(C['hd_q'])@Rz(18*watch)@Rx(25*turn)@Ry(-9*turn))
    hold_head(C)
    # 白い前足を開いて相手の手をはたき、伸びたまま止める。反対の手は遅れて出る。
    for s,lag in (('_l',0.),('_r',.09)):
        v=u-lag
        hit=hold(v,.09,.31,.41,.82)
        reach=hold(v,1.64,1.94,2.01,2.36)
        tuck=hold(v,1.17,1.45,1.54,1.87)
        g=G[s]
        arm=hit+reach
        aim=V(.069*g,-.223-.042*reach,-.359+.066*reach)
        dst=C['che_p']+Rc@aim
        C['fp'+s]+=(dst-C['fp'+s])*arm+Rc@V(.024*g,.028,.044)*tuck
        C['fp'+s][2]+=.037*bump(v,.2,.14)+.023*bump(v,1.46,.32)+.003*bump(u,3.17,.10)
        C['f_q'+s]=slerp(C['f_q'+s],m2q(Rc@Rz(-4*g)@Rx(31-16*reach)),arm)
        C['hp'+s]-=14*arm
        C['fcurl'+s]+=13*tuck-6*arm
        C['splay'+s]+=11*bump(v,.33,.18)+7*reach
        C['bp'+s][2]+=.006*bump(u,3.30,.09)
        C['ear'+s]+=V(-9,24,10)*hold(v,.015,.145,.43,.94)
        C['wsk'+s]+=V(-10,5)*hit
        C['blink'+s]=.12*(1-ss(0,.055,u))+.21*hold(u,.3,.4,.46,.64)+.37*bump(u,1.63,.18)
    C['jaw']=17*bump(u,.23,.17)+6*bump(u,1.9,.14)
    C['pup']+=.41*hold(u,0,.18,.81,2.6)
    C['eye']=saccade(u,[(0,0,0),(0,18,14),(.19,5,7),(.56,16,5),(.92,8,1),(1.33,-16,9),(1.77,9,7),(2.11,17,12),(2.53,-16,0),(3.13,0,0)])
    C['abd']+=.52*bump(u,.17,.16)
    C['tail_a'][2:]+=V(5,13,22,31,40,48)*tr(u,[(0,0),(.36,-1),(.93,.45),(1.55,0),(2.17,-.7),(2.87,0)])
    return blinks(breath(C,u,1.7,.82),u,[2.73],.68)

def drop_shoulder(C,D,u):
    """立ち姿 D から片肩で体重を受ける。倒れ込みの途中から、転がる先の姿勢 C に合流する。"""
    # 右の肘を先に抜く。残った足で床を押す間は腰が胸より高い。
    chest,hip=ss(.06,.49,u),ss(.19,.555,u)
    dip=chest-hip
    for part,w in (('pel',hip),('che',chest),('hd',ss(.11,.535,u))):
        p,q=part+'_p',part+'_q'
        C[p]=D[p]+(C[p]-D[p])*w
        C[q]=slerp(D[q],C[q],w)
    rot(C,'pel_q',25*dip)
    rot(C,'che_q',25*dip)
    for s,lag in (('_r',0.),('_l',.067)):
        for p,q,start,end in (('fp','f_q',.185,.422),('bp','b_q',.255,.492)):
            w=ss(start+lag,end+lag,u)
            C[q+s]=slerp(D[q+s],C[q+s],w)
            if s=='_r': C[p+s]=D[p+s]+(C[p+s]-D[p+s])*w+V(0,0,.018*np.sin(pi*w))
        for k in ('hp','elb','mp','knee'):
            C[k+s]=D[k+s]+(C[k+s]-D[k+s])*(chest if k in ('hp','elb') else hip)
    return dip

def push_off(C,D,u):
    # 左の足で最後のひと押し。右前足を引きながら、左前足はもう少し先まで残す。
    for key,at,start,end in (('bp_l',V(.128,-.015,.025),.405,.563),('fp_l',V(.122,-.411,.023),.37,.55)):
        q=ss(start,end,u)
        pre=ss(.052,.246,u) if key=='fp_l' else ss(.223,.386,u)
        f=D[key]+(at-D[key])*pre
        f[2]+=.023*np.sin(pi*pre)
        C[key]=f+(C[key]-f)*q

SLEEP_DOWN=1.4
def fall_asleep(t,curled,seated=False):
    """肩を抜き、腰が下りる間に背を巻く。頬が着くまで首は少し支える。"""
    u=t*SLEEP_DOWN
    D=sit() if seated else std()
    end=curl() if curled else side()
    a,b,c=ss(.21,.95,u),ss(.10,.86,u),ss(.27,1.1,u)
    C=curlk(a,b,c) if curled else sidek(a,b,c)
    if seated:
        # 座っているときは腰を支点にして、前足を片方ずつ前へ出す。
        dip=0.
        target=C
        C=mix(D,target,ss(.055,.59,u))
        C['pel_p'][2]+=.029*bump(u,.365,.3)
        for s,lag in (('_l',0.),('_r',.11)):
            for p,q,start,finish,h in (('fp','f_q',.03,.36,.022),('bp','b_q',.16,.44,.01)):
                w=ss(start+lag,finish+lag,u)
                C[p+s]=D[p+s]+(target[p+s]-D[p+s])*w+V(0,0,h*np.sin(pi*w))
                C[q+s]=slerp(D[q+s],target[q+s],w)
    else:
        dip=drop_shoulder(C,D,u)
        push_off(C,D,u)
    shift=.023*bump(u,.4,.37)
    add(C,che_p=(shift,.007*dip,0),pel_p=(.68*shift,0,0),
        hd_p=(1.15*shift,.012*dip,.018*bump(u,.41,.26)+.008*bump(u,.76,.27)))
    rot(C,'hd_q',-5*dip,15*bump(u,.36,.34),-9*bump(u,.32,.3))
    # 肩を支点に首を寄せ、頬が着いたところで寝姿の位置に戻す。
    C['hd_p']+=(hold_head(dict(C))['hd_p']-C['hd_p'])*hold(u,0,.18,.8,1.1)
    # 右の肘を先に畳み、胸の正面に両手が並ぶ前に体を傾ける。
    C['fp_r']+=V(-.027,.026,-.016)*bump(u,.465,.21)
    if curled: C['fp_r']+=V(.005,-.023,.007)*bump(u,.66,.24)
    C['fp_l']+=V(.004,.014,.008)*bump(u,.81,.27)
    C['fcurl_l']+=12*bump(u,.91,.27)
    for key in ('fp_l','fp_r','bp_l','bp_r'): C[key]+=(end[key]-C[key])*ss(.83,1.,u)
    C['eye']=V(9,6)*bump(u,.26,.26)
    for s in S: C['blink'+s]=.42*ss(.12,.51,u)+.58*ss(.5,1.02,u)
    # 尾の付け根から順に腰を追わせ、最後に先端を床へ下ろす。
    lag=np.arange(8)*.038
    wrap=ss(.04+.5*lag,.78+lag,u) if seated else ss(.21+lag,1.04+lag,u)
    C['tail_a']=D['tail_a']+(end['tail_a']-D['tail_a'])*wrap
    C['tail_e']=D['tail_e']+(end['tail_e']-D['tail_e'])*ss(.09,.72,u)
    if not seated: C['tail_e']+=V(17,34,40,36,24,13,5,1)*bump(u,.29,.29)
    return breath(C,t,1,.75)

@clip('Curl_From_Sit',SLEEP_DOWN,ja='座ったまま腰を横へ崩し、丸まって眠る',stiff=1.6)
def _(t): return fall_asleep(t,curled=True,seated=True)

@clip('Sleep_Side_From_Sit',SLEEP_DOWN,ja='座ったまま片肩を倒して横向きに眠る',stiff=1.6)
def _(t): return fall_asleep(t,curled=False,seated=True)

@clip('Curl_Down',SLEEP_DOWN,ja='立ち姿から片肩を下ろし、そのまま丸まって眠る',stiff=1.6)
def _(t): return fall_asleep(t,curled=True)

@clip('Sleep_Side_Down',SLEEP_DOWN,ja='立ち姿から腰を横に流し、そのまま横向きに眠る',stiff=1.6)
def _(t): return fall_asleep(t,curled=False)

@clip('Belly_Flop',1.2,ja='立ったまま目を合わせ、片肩からごろんと転がってお腹を見せる',stiff=1.75)
def belly_flop(t):
    u=t*1.2
    # 胸が落ち切る前に腰をひねり、肩が横を向く前にもう背中を返し始める。
    # 伏せ、横寝のどちらにも止まらない。背中が着いたあとだけ、わずかに揺り戻す。
    a,b,c=ss(.31,.79,u),ss(.19,.74,u),ss(.22,.76,u)
    m,n,o=ss(.506,.986,u),ss(.463,.924,u),ss(.51,1.01,u)
    sway=-.52*bump(u,.963,.23)
    A=sidek(a,b,c)
    B=belly(sway*.52,sway,sway)
    C=turnover(A,B,m,n,o)
    D=std()
    dip=drop_shoulder(C,D,u)
    shift=-.029*bump(u,.425,.4)
    add(C,che_p=(-shift,.007*dip,-.036*np.sin(pi*b)),pel_p=(-.67*shift,0,-.026*np.sin(pi*a)),
        hd_p=(-1.18*shift,.012*dip,.014*bump(u,.37,.21)+.041*np.sin(pi*o)+.017*bump(u,.69,.12)))
    rot(C,'hd_q',-4*dip,30*bump(u,.339,.329)+15*bump(u,.57,.196),-11*bump(u,.24,.22))
    for s,lag in (('_r',0.),('_l',.067)):
        C['blink'+s]=.12*o
        C['fcurl'+s]+=14*bump(u,.76+lag,.23)
        C['fp'+s]+=q2m(C['che_q'])@V(-.012*G[s],.022,.019)*bump(u,.69+lag,.23)
    C['fp_r']+=V(-.044,.012,-.029)*bump(u,.477,.185)
    add(C,che_p=(0,0,-.011*bump(u,.655,.16)),pel_p=(0,0,-.006*bump(u,.706,.17)))
    hold_head(C)
    push_off(C,D,u)
    C['bp_l']+=q2m(C['pel_q'])@V(.026,.005,-.071)*bump(u,.801,.28)
    C['eye']=saccade(u,[(0,0,0),(.015,21,2),(.23,8,4),(.65,-13,3),(.89,6,2),(1.11,0,0)])
    C['tail_a']=D['tail_a']+(B['tail_a']-D['tail_a'])*ss(.27,1.15,u)-V(8,18,26,37,45,52,58,60)*bump(u,.69,.4)
    C['tail_e']=D['tail_e']+(B['tail_e']-D['tail_e'])*ss(.08,.69,u)+V(42,73,88,86,76,64,44,14)*bump(u,.31,.31)
    return blinks(breath(C,t,1,.7),u,[.59],.5)
