"""体の反応と気持ち：頬をこすりつける・尾を立てて震わせる・頭を振る・足先を振る・くしゃみ・えずく・フレーメン・獲物を見て歯を鳴らす。
獲物を見て歯を鳴らすのは座り、ほかは立ち姿で始まり同じ姿勢で終わる。"""
from poses import *
from clips_paw import track,swish
from clips_meal import lick_lips,nose
from clips import alert
from clips_life import hold,face
UP=[66,82,90,92,88,76,50,22]                                          # うれしいときの尾：付け根から立て、先だけを軽く前へ曲げる
def perk(C,k,hook=0.):
    """尾を k の割合だけ立てる。hook:先の曲げ足し"""
    C['tail_e']=C['tail_e']+(np.array(UP,float)-C['tail_e'])*k-np.array([0,0,0,0,4,12,24,34])*hook*k; C['tail_a']=C['tail_a']*(1-k); return C
# ============================================================ 頬をこすりつける
RUB=dict(x=.262,y=-.430,r=.117)                                       # 柱の中心と半径（左側にある）
CHEEK=np.array([(.030,-.137,-.009),(.020,-.145,-.004),(.040,-.110,-.012),(.073,-.063,.012),(.067,-.086,.018),(.069,-.071,.039),(.048,-.095,.068),(.041,-.111,.051),(.063,-.019,.073),(.053,.004,-.020),(.048,-.008,-.040)])      # 頭の骨から見た、左の顔の皮膚の点（口の端・ひげ袋・頬・こめかみ・耳の付け根・あごの後ろ）
soft=lambda d,k=.0035: d.min()-k*np.log(np.exp(-(d-d.min())/k).sum())      # いちばん近い点までの距離。近い点が入れ替わる所でも、なめらかに変わる
AWAY=.7; REST=.0386+RUB['x']-.232                                    # 頭を柱から離す向きに直すときに胸が付いていく割合, 立っているときの顔と柱のすき間。柱が近すぎると、頭だけが押し戻されて首が横へ S 字に折れる
def lean_on(C,gap):
    """顔の左の皮膚が柱から gap だけ離れる所まで、頭を横へ寄せる。胸と腰も付いていき、体ごと預ける。首の届く範囲で頭が少しずれるので、骨を解いた後の頭の位置で合わせ直す"""
    for j in range(5):
        o=solve(C)[0]['head']; q=CHEEK@o[1].T+o[0]; far=lambda x:soft(np.hypot(q[:,0]+x-RUB['x'],q[:,1]-RUB['y']))-RUB['r']-gap; lo,hi=-.08,.12
        for _ in range(22): m=(lo+hi)/2; lo,hi=(m,hi) if far(m)>0 else (lo,m)
        k=(.80 if j==0 else 1.) if lo>0 else AWAY; add(C,hd_p=(lo,0,0),che_p=(k*lo,0,0),pel_p=(.52*k*lo,0,0))
        if abs(lo)<2e-4: break
    return C
RP=[(0,(.30,)),(.62,(-.40,)),(1.42,(1,)),(1.62,(.96,)),(2.10,(-.35,)),(2.94,(1.04,)),(3.16,(.98,)),(3.92,(.30,)),(4.30,(.30,))]
def rubbing(u):
    """口の端を柱に当て、体ごと前へ押し出しながら、頬、耳の下へと滑らせる。少し戻って、もう一度。前足を片方ずつ踏み出して体を支える"""
    A=std(); C=std(); w=hold(u,.05,.62,3.24,4.02); p=track(u,RP)[0]; on=hold(u,.50,.68,1.40,1.62)+hold(u,1.94,2.12,2.90,3.16)      # p:口の端(0)から耳の下(1)まで
    lagp=track(u-.06,RP)[0]; fw,fl=-.100*(p-.30)*w,-.100*(lagp-.30)*w                 # 頭が前へ進む量。胸も同じだけ、腰は少し遅れて 6 割付いていく
    add(C,che_p=(.012*on,1.02*fw,(-.016+.012*p)*w-.004*on),pel_p=(.008*on,.62*fl,-.010*w)); C['che_q']=qmul(C['che_q'],E(3*w,(11-12*p)*w,4*w)); rot(C,'pel_q',0,-2*w,2*w)
    bear(C,u,[(1.95,2.21,-.012),(3.42,3.68,-.022),(.62,.92,.010),(3.08,3.36,.010)])                                                                     # 体重を先に移してから、頭を柱に合わせる
    hdrel(C,2+(9-15*p)*w,(16-24*p)*w,(-8+22*p)*w,.8,(0,-.010,-.022-(.020-.014*p)*w)); C['hd_p'][1]=A['hd_p'][1]+.004*w+fw; C=mix(C,lean_on(dict(C),REST+(.0052+.0058*on*ss(.55,.9,p)-REST)*w+.012*w*(1-on)),ss(0,.25,w)) if w>.001 else C
    for s,W in(('_r',((.62,.92,-.085),(3.08,3.36,0))),('_l',((1.95,2.21,-.060),(3.42,3.68,0)))):      # 前へ押し出すのに合わせて一歩出し、終わりに戻す
        q,f,_=steps(u,A['fp'+s],A['f_q'+s],[(a,b,A['fp'+s]+V(0,y,0),E(),(0,0,.026)) for a,b,y in W]); air=max(np.sin(pi*np.clip((u-a)/(b-a),0,1))**2 for a,b,_ in W); C['fp'+s]=q; C['f_q'+s]=qmul(f,E(30*air)); m=max(ss(a-.14,a+.02,u)*(1-ss(b-.05,b+.12,u)) for a,b,_ in W); C['clz'+('_l' if s=='_r' else '_r')]+=.010*m
    C['eye']=V(5*hold(u,.02,.08,.3,.5),0); perk(C,tr(u,[(0,0),(.7,1),(3.05,1),(3.98,0)]),.35+.35*sin(u*.41)); C['tail_a'][3:]=C['tail_a'][3:]+np.array([3,6,10,14,18])*(sin(u*.62)*.7+sin(u*.93+.3)*.4)*w
    for s in S: C['blink'+s]=.92*on+.18*w*(1-on) if s=='_l' else .70*on+.15*w*(1-on); C['lidl'+s]=.45*w; C['brow'+s]=.1*w; C['mp'+s]+=(6*p-3)*w
    e=on*ss(.35,.95,p); m=on*(1-ss(.15,.7,p)); C['wsk_l']=V(-20*on,2*on); C['wsk_r']=V(7*on,2); C['lip_l']=V(-2.4*m,1.8*m); C['jaw']=1.5*m; ears(C,l=V(-8*w-20*e,6*w+4*e,-12*w-34*e),r=V(2*w,8*w)); return breath(C,u,2.02,.6)
RUBT=4.30
for n_,f_,j_ in(('L',rubbing,'左'),('R',lambda u:mirror(rubbing(u)),'右')): clip('Rub_Cheek_'+n_,RUBT,prop='rub' if n_=='L' else 'rubR',ja=f'{j_}にある柱や人の足へ、頬をこすりつける（尾を立て、口の端から耳の下へ二度）',stiff=2.6,skip=ALL)(lambda t,f_=f_:f_(t*RUBT))
@clip('Tail_Quiver',2.8,ja='尾をまっすぐ立てて細かく震わせ、後ろ足で足踏みする（うれしい挨拶）',stiff=2.,tailk=10.)
def _(t):
    u=t*2.8; C=std(); w=hold(u,.05,.60,2.05,2.70); q=hold(u,.55,.80,1.90,2.15)*(.75+.25*np.sin(2*pi*1.3*u)); C['tail_e']=C['tail_e']+(np.array([72,88,92,92,90,86,78,68.])-C['tail_e'])*w; ph=9.*(u-.55)+.22*np.sin(2*pi*.9*u); tx=np.degrees(np.arctan(np.cos(np.radians(C['tail_e']))*np.sin(np.radians(C['tail_a']*(1-w)))))+q*np.array([1.0,1.4,2.0,2.7,3.4,4.2,5.2,6.2])*np.sin(2*pi*(ph-.045*np.arange(8))); ty=90-C['tail_e']
    if w>.6: C['tail_a']=np.degrees(np.arctan2(tx,ty)); C['tail_e']=90-np.hypot(tx,ty)                 # 真上を向いた尾は、向きの角度を変えても振れない。鉛直からの横と前後の傾きで書く
    else: C['tail_a']=C['tail_a']*(1-w)
    d=np.sin(2*pi*1.9*(u-.55))*hold(u,.6,.9,1.8,2.1); add(C,pel_p=(.024*d,.004*w,.007*w),che_p=(.012*d,-.004*w,-.004*w)); rot(C,'pel_q',4*w,0,2.0*d); t_={'_l':max(0,-d)**1.5,'_r':max(0,d)**1.5}; [(C.__setitem__('mp'+s,C['mp'+s]+(4 if s=='_l' else 6)*w+17*t_[s]),C.__setitem__('knee'+s,C['knee'+s]+5*t_[s]),C.__setitem__('bp'+s,C['bp'+s]+V(0,-.002,.0085)*t_[s])) for s in S]; hdrel(C,2-11*w,4*w,-6*w,1.,(-.014*d,-.010+.004*w,-.022+.012*w))      # 体が左右に揺れても、頭は空間の中でほぼ止めておく
    for s in S: C['blink'+s]=.22*w; C['lidl'+s]=.55*w; C['wsk'+s]=V(6*w,3*w)
    ears(C,3*w,-2*w); C['eye']=V(0,-5*w); breath(C,u,1.4,.7); return blinks(C,u,[2.45],.9)
# ============================================================ 頭・足先を振る
def burst(u,t0,swings):
    """振れの列 [(山の大きさ, 半周期の秒)] を、右左と交互に続ける。戻り値=(振れ, 経った割合 0-1)"""
    b=t0; g=1
    for a,T in swings:
        if u<b: return 0.
        if u<b+T: return g*a*np.sin(pi*(u-b)/T)
        b+=T; g=-g
    return 0.
SHAKE=((18,.070),(36,.070),(42,.072),(40,.074),(37,.077),(31,.080),(25,.084),(18,.088),(11,.092),(5,.098))      # 頭を振る：すぐに最大になり、だんだん小さく、ゆっくりになって止まる
@clip('Head_Shake',1.50,ja='頭をぶるぶると振る（耳が遅れてはためき、だんだん小さくなって止まる）',stiff=3.6,skip=('hd_q',))
def _(t):
    u=t*1.5; C=std(); k=hold(u,0.,.15,.86,1.26); r=burst(u,.11,SHAKE); e=.92*burst(u,.135,SHAKE); add(C,che_p=(.0001*r,.006*k,-.010*k),pel_p=(0,.004*k,-.006*k)); C['che_q']=qmul(C['che_q'],E(3*k,0,.13*r)); hdrel(C,2+11*k,.28*r,r,.8,(-.0002*r,-.010-.006*k,-.022-.018*k)); C['atl']=.62*r      # ひねりの主役は、頭のすぐ後ろの関節
    for s in S: C['blink'+s]=hold(u,.02,.10,.92,1.16); C['wsk'+s]=V(-7*k-.12*r*G[s],.10*r); C['clz'+s]=.003*k
    ears(C,l=V(-7*k-3*flick(u,1.22,.04),16*k-.4*e+16*flick(u,1.22,.045),.75*e),r=V(-7*k,16*k+.4*e,-.75*e)); C['tail_a'][5:]+=np.array([4,8,13])*np.sin(2*pi*2.*u)*k; return breath(C,u,1.5,.6)
FLICKS=((.7,.048),(1.,.049),(1.,.050),(1.,.051),(.97,.052),(.88,.054),(.74,.057),(.5,.062)); FLICKS2=((.6,.050),(.9,.051),(.85,.053),(.65,.057),(.38,.062))
@clip('Paw_Shake',2.2,ja='前足を上げて、濡れた足先を手首から振る',stiff=2.6)
def _(t):
    u=t*2.2; B=std(); C=std(); k=hold(u,.10,.48,1.50,2.02); sh=max(hold(u,.50,.56,.86,.98),.8*hold(u,1.16,1.22,1.36,1.46)); w=burst(u,.50,FLICKS)+burst(u,1.16,FLICKS2); lag=burst(u,.516,FLICKS)+burst(u,1.176,FLICKS2)
    m=hold(u,0.,.20,1.72,2.10); add(C,che_p=(-.030*m,.006*k,-.012*k),pel_p=(-.018*m,.008*k,-.010*k)); C['che_q']=qmul(C['che_q'],E(1.5*k,-3*k,-4*k)); hdrel(C,2+15*k-3*sh,8*k,3*k,.8,(.004*k,-.010+.008*k,-.022-.004*k))      # 足を上げる前に、体重を右前足へ移しきる
    hp=-3+4*k; q0,q1=E(30*k,-3*k,0),qmul(E(30*k,-3*k,0),E(-29*w,6*w,8*w)); up=V(.058,-.420,.178); hv=(T['hand_l']-H['hand_l']); C['fp_l']=B['fp_l']+(up-B['fp_l'])*k+V(0,-.030,.010)*np.sin(pi*k)+(q2m(q1)-q2m(q0))@Rx(hp)@hv+V(0,.006,.003)*w      # 手首を軸に、その先だけを鞭のように振る
    C['f_q_l']=q1; C['hp_l']=hp; C['fcurl_l']=6*k-13*lag; C['splay_l']=4*k+12*sh; C['elb_l']=6*k+2*lag; C['clz_r']=.014*m; C['splay_r']=5*m; C['eye']=V(3*k,9*k)
    for s in S: C['blink'+s]=.10*k+.30*sh; C['wsk'+s]=V(4*k-9*sh,0)
    ears(C,-3*k-6*sh,6*k+8*sh,ro=5*sh); C['tail_a'][4:]+=np.array([4,9,16,24])*np.sin(2*pi*1.1*u)*k; hold_head(C); breath(C,u,1.1,.5); return blinks(C,u,[1.72],.9)
# ============================================================ くしゃみ・えずく
@clip('Sneeze',2.0,ja='くしゃみ（息を吸い込んで止め、腹と胸を締めて頭を振り下ろす。二度目は小さい）',stiff=5.)
def _(t):
    u=t*2.; C=std(); H=((.54,1.),(1.06,.70)); inh=max(k*tr(u,[(h-(.42 if h<.6 else .27),0),(h-.07,1),(h-.02,1),(h+.03,0)]) for h,k in H); sq=lambda o:max(k*tr(u,[(h-.045+o,0),(h+.045+o,1),(h+.12+o,.70),(h+.36+o,0)]) for h,k in H); core,hit=sq(-.022),sq(0.)      # core:腹と胸の締まり。頭より少し先に始まる
    add(C,che_p=(0,.006*inh-.007*hit,.006*inh-.013*core),pel_p=(0,.005*inh-.006*core,-.008*core)); C['che_q']=qmul(C['che_q'],E(-3*inh+7*core)); rot(C,'pel_q',-4*core); hdrel(C,2-9*inh+19*hit,0,3*inh-2*hit,.8,(0,-.010-.003*inh-.004*hit,-.022+.006*inh-.021*hit)); C['jaw']=2.5*inh+5.5*max(bump(u,h+.025,.075)*k for h,k in H)
    q=max(inh,min(1.,1.4*hit))
    for s in S: C['blink'+s]=max(.72*inh,max(tr(u,[(h-.10,0),(h-.03,1),(h+.17,1),(h+.38,0)]) for h,_ in H)); C['brow'+s]=-.35*q; C['lidl'+s]=.6*q; C['wsk'+s]=V(-10*inh+16*hit,6*inh-4*hit); C['lip'+s]=V(0,1.6*inh); C['clz'+s]=.012*hit; C['hp'+s]-=5*core; C['mp'+s]-=5*core
    ears(C,-13*q,14*q,ro=9*q); C['br']=.2+1.0*inh-.8*core; C['abd']=.6*core; C['tail_e']=C['tail_e']+9*core*np.linspace(.2,1.2,8); return blinks(lick_lips(C,u,[(1.42,.95,.52,0)]),u,[1.86],.8)
HEAVES=((1.62,.50),(2.42,.72),(3.04,.90),(3.59,1.)); LAST=4.09           # えずき（だんだん速く強くなる）と、最後の長い吐き出し
@clip('Hairball',8.2,ja='毛玉でえずく（唾を飲んで口をなめ、低くかがんで首を前へ伸ばす。腹から胸、首、口へ波が進み、最後は長くしぼって吐く。しばらく床を見てから口をなめる）',stiff=2.8)
def _(t):
    u=t*8.2; A=std(); w=tr(u,[(.30,0),(1.42,1),(5.90,1),(7.45,0)]); base=ss(0,.12,w)
    def wave(o):
        """腹をしぼる強さ。o 秒遅れて、胸、首、口へ伝わる"""
        v=u-o; return max(max(k*tr(v,[(c-.20,0),(c,1),(c+.10,.78),(c+.30,0)]) for c,k in HEAVES),1.12*tr(v,[(LAST-.20,0),(LAST+.06,1),(LAST+.62,.92),(LAST+1.02,0)]))
    h,hc,hh,hj=wave(0),wave(.05),wave(.09),wave(.12); pre=max(max(k*bump(u,c-.25,.17) for c,k in HEAVES),bump(u,LAST-.24,.15)); fin=tr(u,[(LAST,0),(LAST+.30,1),(LAST+.62,1),(LAST+1.1,0)]); rest=ss(LAST+.7,LAST+1.1,u)*(1-ss(5.7,6.1,u)); C=std()      # pre:その前に胸を引き上げて息をためる, rest:吐いたあと、低いまま床を見る
    C['pel_p']=A['pel_p']+V(0,-.004,-.070+.010*h)*w; C['pel_q']=E((-7-11*h+3*pre)*w); arc(C,(22+20*(.6*h+.4*hc)-8*pre)*w+1*(1-w),-1.5*(1-w),0); C['che_p']=C['che_p']*w+A['che_p']*(1-w); C['che_p'][2]=A['che_p'][2]-(.088+.008*hc-.010*pre)*w
    Z=mix(A,C,base); C['pel_p'],C['pel_q'],C['che_p'],C['che_q']=(Z[k] for k in('pel_p','pel_q','che_p','che_q'))
    d0=q2m(A['che_q']).T@(A['hd_p']-A['che_p']); C['hd_p']=C['che_p']+q2m(C['che_q'])@d0; m=V(.0,-.478-.006*hh+.006*pre,.166-.026*hh+.012*pre-.034*fin-.012*rest); P=dict(C); mouth_to(P,m,30+9*hh-7*pre+6*fin+8*rest); reach_head(P); C=mix(C,P,w); hold_head(C)
    for i,s in enumerate(S):
        a,b=.56+.46*i,.78+.46*i; c,d=6.56+.52*i,6.78+.52*i; n=ss(a,b,u)*(1-ss(c,d,u)); air=np.sin(pi*np.clip((u-a)/(b-a),0,1))**2+np.sin(pi*np.clip((u-c)/(d-c),0,1))**2; bear(C,u,[(a,b,-(.018 if s=='_l' else .024)*G[s]),(c,d,-(.040 if s=='_l' else .014)*G[s])])
        C['bp'+s]=A['bp'+s]+V(.014*G[s],-.120-.010*i,0)*n+V(0,0,.036*air); C['b_q'+s]=qmul(A['b_q'+s],E(-10*air)); C['mp'+s]+=(-32-4*h)*w; C['knee'+s]+=9*w; C['hp'+s]-=9*w; C['clz'+s]=(.022+.006*hc)*w; C['elb'+s]=-10*w; C['blink'+s]=w*min(1.,.22+.62*hh)*(1-.6*rest); C['lidl'+s]=.3*w; C['brow'+s]=-.4*hh*w; C['wsk'+s]=V(-9*w-6*hh+10*rest,-3*w); C['lip'+s]=V(-2.5*hj*w,-.6*hj*w); C['fclaw'+s]=.4*h*w; C['splay'+s]=5*h*w
    o=max(max(k*tr(u,[(c+.02,0),(c+.14,1),(c+.26,.6),(c+.42,0)]) for c,k in((2.42,.15),(3.04,.45),(3.59,.75))),tr(u,[(LAST+.02,0),(LAST+.18,1),(LAST+.66,.95),(LAST+.98,0)])); C['jaw']=4*w*min(1,hj)*(1-o)+27*o; C['tong']=.022*o; C['tcurl']=30*o; ears(C,(-8-8*hh)*w*(1-.6*rest),(18+6*hh)*w*(1-.5*rest),ro=(12+5*hh)*w*(1-.7*rest)); C['br']=.2*(1-min(1,h*w))+.80*pre-1.*min(1,h)*w+.35*rest*(.5+.5*np.sin(2*pi*1.4*u)); C['abd']=.95*min(1.1,h)*w; C['eye']=V(0,9*rest)
    tail(C,A['tail_e']+w*(np.array([-50,-56,-54,-38,-14,0,0,0.])-A['tail_e'])+w*h*np.array([10,10,8,6,4,2,0,0]),C['tail_a']); rot(C,'hd_q',4*bump(u,1.02,.20)+3*bump(u,.12,.2)); lick_lips(C,u,[(.28,.55,.42,0),(5.54,.95,.52,0),(6.26,.7,.40,1),(6.96,.85,.50,0)]); return blinks(C,u,[.95,5.46,7.85],.9)
# ============================================================ フレーメン・歯を鳴らす
@clip('Flehmen',6.0,ja='フレーメン（匂いを嗅いだあと顔を上げ、上唇を引き上げて口を半開きにしたまま、3 秒ほど動かずに止まる）',stiff=2.)
def _(t):
    u=t*6.; C=std(); d=hold(u,.05,.55,1.15,1.65); f=hold(u,1.20,1.75,4.80,5.12); m=hold(u,1.42,1.86,4.72,5.04); n=nose(u,[(.42,3),(1.02,2)]); A=dict(C); add(C,che_p=(0,.004,-.052),pel_p=(0,0,-.012)); C['che_q']=E(13); mouth_to(C,(0,-.448,.190+.004*n),36); reach_head(C); C=mix(A,C,d); add(C,che_p=(0,.006*f,.003*f)); C['che_q']=qmul(C['che_q'],E(-10*f))
    if f>0: P=dict(C); hdrel(P,-9+1.2*ss(2.2,4.4,u),2,-2,1.,(0,-.016,-.032)); C['hd_p']=C['hd_p']+(P['hd_p']-C['hd_p'])*f; C['hd_q']=slerp(C['hd_q'],P['hd_q'],f)
    C['jaw']=8.5*m; C['tong']=0.; C['tcurl']=-14*m      # 顔が上がってから、唇と顎が少し遅れて開く
    for s in S: C['lip'+s]=V(-1.6*m,5.0*m); C['snr'+s]=m; C['wsk'+s]=V(9*n+8*d-12*m,6*n+16*m); C['brow'+s]=-.55*f+.1*d; C['blink'+s]=.42*f; C['lidl'+s]=.42*f
    ears(C,-3*f+5*d,12*f-5*d,ro=5*f); C['eye']=V(0,8*d-4*f); C['br']=.3+.35*n+.24*f*(.5+.5*np.sin(2*pi*.40*(u-1.6))); C['tail_a'][5:]+=np.array([5,10,16])*tr(u,[(2.6,0),(2.9,1),(3.3,-.3),(3.8,0)]); lick_lips(C,u,[(5.10,.95,.50,0)]); return blinks(C,u,[.30,5.72],.9)
CHA=7.4; TEETH=((.45,1.05,1.),(2.20,.62,.8),(3.52,1.30,1.),(5.75,.80,.9))      # 歯を鳴らす時間の始まり・長さ・強さ
def teeth(u):
    """あごの開き（度）と、鳴らしている度合い。速さは毎秒 7〜10 回の間で変わり、終わりは小さくなって止まる。閉じるたびに歯が当たる"""
    for a,L,k in TEETH:
        v=u-a
        if -.10<v<L+.14: e=ss(-.10,0,v)*(1-ss(L,L+.14,v)); ph=8.6*v+.32*np.sin(2*pi*1.3*v+a); i=np.floor(ph); amp=k*(1+.28*np.sin(2.4*i+a))*(1-.65*ss(L-.24,L,v)); return e*(.4+5.6*amp*.5*(1-np.cos(2*pi*ph))),e
    return 0.,0.
LASHES=((.30,.9,1),(1.62,.55,-1),(2.62,1.,1),(4.35,.7,-1),(4.85,.95,1),(6.55,.6,-1))      # 尾の先を打つ時刻・大きさ・向き
@clip('Chatter',CHA,True,ja='窓の外の鳥などを見つめて、歯を細かく鳴らす（カカカ）。尾の先だけを不規則に打つ',stiff=2.2,tailk=1.6)
def _(t):
    u=t*CHA if t<1 else 0.; C=sit(); jaw,b=teeth(u); [C.__setitem__('bp'+s,C['bp'+s]+V(0,0,.003)) for s in S]; g=saccade(u,[(0,0,0),(1.20,3,-1),(1.75,-7,-3),(3.0,-4,-2),(3.3,5,-2),(4.95,2,0),(5.5,6,-3),(6.95,0,0)]); hy=tr(u,[(0,0),(1.85,0),(2.12,-9),(3.36,-9),(3.62,4),(5.52,4),(5.78,9),(6.9,8),(7.25,0),(CHA,0)])
    add(C,che_p=(.0014*sin(t*2),-.012,.006)); C['che_q']=qmul(C['che_q'],E(-3)); hdrel(C,-13+1.2*tr(u,[(0,0),(2.9,0),(3.4,1),(5.3,1),(5.8,0),(CHA,0)])-1.5*b+.12*jaw*b,hy,-.12*hy,.6,(0,-.022-.004*b,.006)); C['eye']=V(np.clip(g[0]-.4*hy,-12,12),-6+g[1]); C['jaw']=jaw
    alert(C,1.); C['pup']+=.22
    for s in S: C['lip'+s]=V(-2.8*b,1.6*b); C['wsk'+s]=C['wsk'+s]+V(5+3*b+.3*jaw,4); C['lidl'+s]-=.10; C['splay'+s]=2.5*b; C['clz'+s]=.003
    l=sum(k*g_*tr(u,[(c,0),(c+.11,1),(c+.20,.85),(c+.52,0)]) for c,k,g_ in LASHES); C['tail_a'][4:]+=np.array([4,18,40,58])*l; C['tail_e'][5:]+=np.array([4,10,16])*abs(l); C['br']=.35+.25*tr(u,[(0,0),(.4,1),(1.5,.2),(2.1,1),(2.9,.2),(3.4,1),(4.9,.1),(5.6,1),(6.6,.2),(CHA,0)]); ears(C,l=V(2,-3+12*hold(u,2.9,3.0,3.2,3.4)),r=V(2,-3+10*flick(u,5.2,.04))); return C
