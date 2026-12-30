"""暮らしの動き：香箱・ふみふみ・威嚇・嗅ぐ・見上げる・鼻を舐める・寝返り・体を振る・顔を洗う・伸び・驚き・のどを鳴らす・横になって眠る。
立ちで始まり終わるものは足を立ち姿の位置に置いたまま動かすので、立ち待機とそのまま混ぜられる。"""
from poses import *
from clipbase import clip as _clip
from clips import alert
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
def sidek(a,b,c): return turnover(lie(),side(),a,b,c,-.064)
@clip('Sleep_Side_In',2.6,ja='伏せから横倒しに（腰から倒れ、最後に頭を預ける）')
def _(t): u=t*2.6; C=sidek(ss(.10,1.25,u),ss(.50,1.70,u),ss(.95,2.30,u)); add(C,pel_p=(0,0,.060*np.sin(pi*ss(.02,1.25,u)**.75)),che_p=(0,0,.034*np.sin(pi*ss(.42,1.70,u)**.75)),hd_p=(0,0,.030*np.sin(pi*ss(.95,2.30,u)))); breath(C,u,2.6,.9); return blinks(C,u,[.4])
@clip('Sleep_Side',12,True,ja='横になって眠る（脚と耳がときどき動く）')
def _(t):
    u=t*12; C=side(); breath(C,u,3.,1.,.0016); q=bump(u,7.2,.14)+.7*bump(u,7.5,.10)+.8*bump(u,7.85,.12); R=q2m(C['che_q']); C['fp_l']=C['fp_l']+R@V(0,-.012*q,.006*q); C['fcurl_l']=12*q; C['fcurl_r']=9*bump(u,7.6,.16); C['tcu_l']=10*(bump(u,8.1,.12)+.6*bump(u,8.4,.1)); C['tail_a'][6:]+=np.array([8,16])*tr(u,[(3.2,0),(3.4,1),(3.7,.2),(3.95,.6),(4.4,0)])
    for s in S: C['wsk'+s]=V(-8+8*q,-4)
    return ears(C,l=V(-3*flick(u,5.1),18*flick(u,5.1,.05)),r=V(0,0))
@clip('Sleep_Side_Out',2.2,ja='横倒しから起きて伏せへ（頭、胸、腰の順）')
def _(t): u=t*2.2; C=sidek(1-ss(.62,1.90,u),1-ss(.30,1.48,u),1-ss(.04,1.0,u)); add(C,hd_p=(0,0,.024*np.sin(pi*ss(.04,1.0,u))),che_p=(0,0,.038*np.sin(pi*(1-ss(.32,1.54,u))**.75)),pel_p=(0,0,.060*np.sin(pi*(1-ss(.62,1.98,u))**.75))); breath(C,u,2.2,.9); return blinks(C,u,[1.2])
@clip('Roll_Over',7,ja='仰向けに転がって背中をこすり、また起きる',stiff=1.4)
def _(t):
    u=t*7; w=tr(u,[(2.2,0),(2.65,1),(3.15,-1),(3.65,.9),(4.1,-.7),(4.55,0)]); X,Y,Z=lie(),side(),back(w); g=lambda a,b,c,d:float(ss(a,b,u)*(1-ss(c,d,u)))
    a1,b1,c1=g(.10,1.05,5.45,6.55),g(.40,1.40,5.15,6.20),g(.75,1.70,4.90,5.80); a2,b2,c2=g(1.05,2.15,4.55,5.50),g(1.25,2.30,4.40,5.30),g(1.45,2.45,4.25,5.10)
    A=turnover(X,Y,a1,b1,c1,-.064); C=turnover(A,Z,a2,b2,c2); add(C,pel_p=(0,0,.060*np.sin(pi*a1**.75)*(1-a2)+.014*np.sin(pi*a2)),che_p=(0,0,.034*np.sin(pi*b1**.75)*(1-b2)+.016*np.sin(pi*b2)),hd_p=(0,0,.026*np.sin(pi*c1)*(1-c2)+.052*np.sin(pi*c2**.7)))
    k=min(a2,b2); Rc,Rp=q2m(C['che_q']),q2m(C['pel_q'])
    for s,o in(('_l',0.),('_r',.5)): C['fp'+s]=C['fp'+s]+Rc@V(0,.018*sin(u*.9+o),.022*cos(u*.9+o))*k; C['bp'+s]=C['bp'+s]+Rp@V(.010*G[s]*sin(u*.7+o),.030*sin(u*.7+o),.026*cos(u*.7+o))*k; C['tcu'+s]=8*sin(u*.7+o+.2)*k; C['blink'+s]=max(0.,min(1.,.55*c2+.25*c1*(1-c2))); C['splay'+s]=5*k; C['wsk'+s]=V(4*k,2*k)
    C['pup']=.34+.18*k; C['br']=.4+.4*sin(u/2.4); return blinks(C,u,[.5,3.2,5.0])
