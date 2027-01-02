"""食事の動き：床に置いた低い器の前でしゃがみ、食べる・水を飲む。
器は BOWL の位置（猫の根元から前へ）にある。どちらも 始め→繰り返し→終わり の 3 本で、立ち姿から始まり立ち姿で終わる。"""
from poses import *
from clips_paw import track
from clips import alert
from marks import BOWL
def stoop(dz=0.,y=0.):
    """低い器に口を付ける構え：後ろ足を腹の下へ深く寄せ、膝を脇腹の横へ上げて腰を落とす。前足は器の両脇に置き、胸を肘の間へ沈めるので、肩甲骨が背の線より高く出る"""
    C=std(); C['pel_p']=V(-.004,.060+y,.250+.4*dz); C['pel_q']=E(-8); arc(C,22,0,0); C['che_p'][2]=.240+dz
    for i,s in enumerate(S): C['fp'+s]=V(.068*G[s],-.325-.016*i,FB0[2]); C['hp'+s]=-14; C['elb'+s]=-14; C['clz'+s]=.030; C['scap'+s]=8; C['bp'+s]=mx(HB0,s)+V(.014*G[s],-.102-.020*i,0); C['b_q'+s]=E(0,10*G[s]); lay(C,s,-56); C['knee'+s]=12; C['wsk'+s]=V(-8,2)
    return tail(C,[-60,-60,-54,-34,-10,0,0,0],[8,20,38,58,76,90,102,112])
def lap(f,reach=1.,gape=1.):
    """舌で水をすくう 1 回分 f:0-1。舌先を後ろへ巻いて下ろし、甲を水面に触れさせ、速く引き上げて口を閉じる。戻り値=(顎, 舌の出, 舌先の巻き)"""
    o=ss(0,.36,f)*(1-ss(.46,.72,f)); return .5+11*gape*ss(0,.34,f)*(1-ss(.56,.86,f)),.045*reach*o,(34+46*ss(.08,.38,f)-26*ss(.5,.72,f))*ss(0,.12,f)*(1-ss(.62,.76,f))
def lick_lips(C,u,at):
    """口のまわりを舐める。at=[(始まりの秒, 大きさ, 長さの秒, 左右)]。左右 0 は鼻先まで、1/-1 は左/右の口の端を舐め、頭も少しかしげる"""
    for a,k,T,g in at:
        v=(u-a)/T
        if not 0<v<1: continue
        o=ss(0,.28,v)*(1-ss(.70,1,v))*k; q=ss(.20,.66,v); C['jaw']+=9*o; C['tong']+=(.036 if g==0 else .031)*o; C['tcurl']+=((20-94*q) if g==0 else (14-52*q))*o; C['tside']+=g*(8+34*q)*o; rot(C,'hd_q',2.5*o-3*o*q,-1.5*g*o,4*g*o)
        for x in S: w=1+.6*g*G[x]; C['wsk'+x]=C['wsk'+x]+V(-6*o*w,3*o); C['lip'+x]=C['lip'+x]+V(.7*o*w,.9*o*w); C['blink'+x]=max(C['blink'+x],.36*min(1,o)*(w if g else 1))
    return C
MADE=dict(y=-.460,food=.042,water=.046)                               # 口先の行き先（下の数値）を決めたときの器の位置と中身の高さ
def to_bowl(C,target,p,y=0,r=0,fill='food'):
    """口先を target へ。marks.py の器を動かしたら、その分だけ行き先もずらす（顔を下ろした所ほど多く、立っているときは 0）"""
    x,q,z=target; k=1-ss(.13,.26,z); return mouth_to(C,(x,q+(BOWL['y']-MADE['y'])*k,z+(BOWL[fill]-MADE[fill])*k),p,y,r)
MO=(lambda C:(C['hd_p']+q2m(C['hd_q'])@MOUTH))(std())      # 立っているときの口先
def lower(u,wp,wc,path,fore,hind,sway=(-.026,.020),to=None,fill='food'):
    """立ち姿と構えの間。wp,wc:腰と胸の進み具合, path:口先の [(秒,(横,前後,高さ,うつむき))], fore/hind:足の踏み替え {左右:(始まり,終わり)}（構えへ）。負の区間は構え→立ち姿。sway:左・右の後ろ足を上げる前に、腰を横へ移す量, to:構え, fill:口を付ける中身"""
    A,B=std(),to or stoop(); C=mix(A,B,wc); C['pel_p']=A['pel_p']+(B['pel_p']-A['pel_p'])*wp; C['pel_q']=slerp(A['pel_q'],B['pel_q'],wp)
    for s in S:
        for key,q,win,lift,fold,ks,w in(('fp','f_q',fore[s],.024,45,('hp','elb','clz','scap'),wc),('bp','b_q',hind[s],.040,-10,('mp','knee'),wp)):      # 前足は手首を折って上げ、後ろ足は膝と飛節を一緒に曲げて運ぶ（足先を垂らして引かない）
            a,b=(abs(x) for x in win); P,Q=(A,B) if win[1]>0 else (B,A); C[key+s],C[q+s],air=steps(u,P[key+s],P[q+s],[(a,b,Q[key+s],Q[q+s],(0,0,lift))]); C[q+s]=qmul(C[q+s],E(fold*air));
            for k in ks: C[k+s]=A[k+s]+(B[k+s]-A[k+s])*w
    bear(C,u,[(abs(hind[s][0]),abs(hind[s][1]),k) for s,k in zip(S,sway)]+[(abs(fore[s][0]),abs(fore[s][1]),-.008*G[s]) for s in S]); x,y,z,p=track(u,path); to_bowl(C,(x,y,z),p,fill=fill); return reach_head(C,.02)
def nose(u,ts,f=5.2):
    """匂いを嗅ぐ小鼻の動き。ts=[(始まり, 回数)]"""
    return max((np.sin(pi*(((u-a)*f)%1))**2 if a<u<a+n/f else 0.) for a,n in ts)
# ============================================================ 食べる
# 噛む側, くわえる時刻の列, 噛む 1 回ごとの秒数, 一口の大きさ。猫は片側の奥歯で少ない回数だけ噛んで飲み込む。回数も間隔も、一口ごとに違う
BITES=((1,(.17,.45),(.34,.32,.30,.27,.31,.34),1.),(-1,(.18,),(.33,.29,.27,.31,.36),.85),(1,(.16,.38,.63),(.32,.28,.27,.33),.72)); CH0,SW=.34,.38      # 最後にくわえてから噛み始めるまで, 飲み込んで次へ向かうまで
def _plan():
    out=[]; a=0.
    for g,grabs,chew,k in BITES: c0=grabs[-1]+CH0; c1=c0+sum(chew); out.append((a,g,grabs,chew,k,c0,c1)); a+=c1+SW
    return out,a
PLAN,EAT=_plan()
def eat(u):
    """口を開きながらご飯へ下ろしてくわえ、頭を軽く振り上げて奥歯へ送り、片側で噛んで飲み込む。胴はほとんど動かさず、首で行う"""
    C=stoop(); x=y=z=p=yw=r=0.; jaw=tg=tc=0.; ch=0.
    for a,g,grabs,chew,k,c0,c1 in PLAN:
        v=u-a
        if not -.001<=v<=c1+SW: continue
        gl=grabs[-1]; dip=max(tr(v,[(max(h-.17,0),0),(h-.01,1),(h+.07,1),(h+.17,.45 if h<gl else 0)]) for h in grabs); up=tr(v,[(gl+.08,0),(gl+.24,1),(c0+.15,.7),(c1,.5),(c1+SW-.04,0)]); w=tr(v,[(gl+.05,0),(c0+.05,1),(c1-.05,1),(c1+.30,0)])
        toss=bump(v,gl+.19,.15); x+=.004*g*dip+.006*g*w; y+=-.004*dip-.026*up; z+=-.0165*dip+.018*k*up; p+=3*dip-7*up-7*toss*k; yw+=-6*g*w; r+=11*g*w*k
        jaw+=17*k**.5*max(tr(v,[(h-.15,0),(h-.03,1),(h+.09,.16),(h+.15,.16 if h==gl else 0)]) for h in grabs)*(1-ss(gl+.10,gl+.16,v))+k*tr(v,[(gl+.09,2.6),(gl+.18,12),(c0-.04,2),(c0+.02,0)])*ss(gl+.09,gl+.12,v)
        b=c0
        for i,T in enumerate(chew):                                 # 噛む：開いて、歯が食べ物に当たる所まで速く閉じ、咬筋でゆっくりつぶす。始めの 2 回は大きく、だんだん小さくなる
            if b<v<b+T: f=(v-b)/T; q=(ss(0,.42,f)*(1-.70*ss(.45,.64,f))-.30*ss(.62,.96,f))*(1.2 if i<2 else 1.02-.09*i)*(1+.10*np.sin(7.*i+3*g)); ch=q*ss(c0-.1,c0+.05,v); jaw+=9.5*ch; p+=-1.6*ch; x+=.0018*g*ch; r+=1.8*g*ch
            b+=T
        s=v-c1; o=ss(.03,.13,s)*(1-ss(.18,.31,s)); tg+=.013*o; tc+=26*o; C['tside']+=14*g*o; jaw+=5*o; p+=3*bump(s,.13,.14)                      # 飲み込み、舌で口もとをぬぐう
    breath(C,u,EAT/4,.7,.0012); add(C,che_p=(.35*x,0,.10*z),pel_p=(.0016*sin(u/EAT*2),0,0)); to_bowl(C,(x,-.448+y,.0605+z),52+p,yw,r); reach_head(C,.02); C['jaw'],C['tong'],C['tcurl']=jaw,tg,tc
    look=tr(u,[(0,0),(3.9,0),(3.96,1),(4.75,1),(4.82,0),(EAT,0)]); C['eye']=V(4*look,3-9*look)
    for s in S: C['blink'+s]=.15-.08*look+.05*ch; C['lidl'+s]=.36; C['wsk'+s]=V(-9+3*ch,2+2*ch); C['brow'+s]=.12*ch; C['clz'+s]+=.0015*sin(u/EAT*3+(.5 if s=='_r' else 0))
    ears(C,l=V(-3-1.6*ch,10+26*tr(u,[(0,0),(3.55,0),(3.78,1),(4.75,1),(5.1,0),(EAT,0)])+1.5*ch,3),r=V(-3-1.6*ch,12+16*tr(u,[(0,0),(1.4,0),(1.6,1),(2.1,1),(2.5,0),(EAT,0)])+1.5*ch,3))      # 噛む筋肉が動くたびに、耳の付け根も小さく動く
    C['tail_a'][4:]+=np.array([3,8,15,24])*tr(u,[(0,0),(1.0,0),(1.5,1),(2.2,-.5),(2.9,0),(5.7,0),(6.2,.8),(6.9,-.3),(EAT,0)]); return C
@clip('Eat',EAT,True,prop='bowl',ja='低い器のご飯を食べる（くわえて、頭を軽く振り上げ、片側の奥歯で噛んで飲み込む）',stiff=2.6)
def _(t): return eat(t*EAT if t<1 else 0.)
def joined(C,D,w):
    """顔と尾を、つなぐ先のポーズ D へ w だけ寄せる"""
    for k in C:
        if k[:-2] in('ear','blink','lidl','brow','wsk','lip') or k in('eye','br','tail_e','tail_a','jaw','tong','tcurl','tside'): C[k]=C[k]+(D[k]-C[k])*w
    return C
@clip('Eat_Start',2.9,prop='bowl',ja='器のご飯に顔を寄せて匂いを嗅ぎ、しゃがんで食べ始める',stiff=2.4)
def _(t):
    u=t*2.9; D=eat(0.); m=D['hd_p']+q2m(D['hd_q'])@MOUTH; n=nose(u,[(.72,3),(1.38,2)])
    C=lower(u,tr(u,[(1.04,0),(2.46,1)]),tr(u,[(.10,0),(.80,.50),(1.10,.54),(2.36,1)]),[(0,(*MO,2)),(.10,(*MO,2)),(.78,(.004,-.462,.152,40)),(1.10,(-.006,-.458,.134,44)),(1.50,(.004,-.470,.124,46)),(2.20,(0,-.474,.100,49)),(2.9,(*m,52))],{'_l':(1.98,2.20),'_r':(.50,.70)},{'_l':(1.36,1.60),'_r':(.84,1.08)},(-.026,.014))
    C['hd_p']=C['hd_p']+V(0,0,.0025*n); hold_head(C); e=ss(2.1,2.9,u); alert(C,.55*tr(u,[(0,0),(.35,1),(1.5,.8),(2.2,0)])); C['eye']=V(0,12*tr(u,[(0,0),(.06,1),(.6,.5),(1.3,.2),(2.2,0)]))
    for s in S: C['wsk'+s]=C['wsk'+s]+V(9*n,6*n)
    breath(C,u,1.35,.6,.0012); C['br']+=.3*n; return blinks(joined(C,D,e),u,[.42])
@clip('Eat_End',3.0,prop='bowl',ja='食べ終えて顔を上げ、口の左右の端と鼻を舐めながら立つ',stiff=2.4)
def _(t):
    u=t*3.; D=eat(0.); m=D['hd_p']+q2m(D['hd_q'])@MOUTH
    C=lower(u,1-tr(u,[(.55,0),(2.05,1)]),1-tr(u,[(.22,0),(1.80,1)]),[(0,(*m,52)),(.10,(*m,52)),(.62,(0,-.488,.150,36)),(1.10,(.004,-.500,.222,22)),(1.92,(*(MO+V(0,.004,-.012)),5)),(2.5,(*MO,2)),(3.0,(*MO,2))],{'_l':(-2.30,-2.50),'_r':(-.96,-1.16)},{'_l':(-1.36,-1.60),'_r':(-1.90,-2.14)},(-.033,.014))
    joined(C,D,1-ss(0,.6,u)); lick_lips(C,u,[(.50,.95,.55,1),(1.20,.8,.42,-1),(2.02,1.,.60,0)]); breath(C,u,1.5,.6); C['eye']=V(0,-4*bump(u,.4,.4)); return blinks(C,u,[2.76],.9)
# ============================================================ 飲む
# 平均で毎秒 3.5 回（実測。Reis ら 2010）。1 回ごとの長さとあごの開きは少しずつ違うが、舌先は毎回水面に触れる。何回かごとに短く口を閉じて飲み込む
LAPS=((8,.18),(6,.30),(9,.22)); LT=17/60; _w=lambda i,a:a*(.62*np.sin(2.399*i+.7)+.38*np.sin(5.1*i+2.))
def _laps():
    out=[]; a=0.; i=0
    for n,gap in LAPS:
        for j in range(n): T=LT*(1+_w(i,.085)); out.append((a,T,(1+_w(i+40,.018),1+_w(i+17,.10)),0)); a+=T; i+=1
        out.append((a,gap,(0.,0.),1)); a+=gap
    return out,a
SIPS,DRINK=_laps(); SIP=lambda:stoop(.008,.024)      # 口先が水面より高い分、食べるときより胸を引く
def drink(u):
    """口先を水面の少し上に保ち、舌だけを動かす。頭はほとんど動かない"""
    C=SIP(); J=(.5,0.,0.); sw=0.
    for a,T,k,gap in SIPS:
        if a<=u<a+T: f=(u-a)/T; sw=bump(f,.5,.5) if gap else 0.; J=J if gap else lap(f,*k)
    o=J[1]/.045; w=u/DRINK; breath(C,u,DRINK/4,.6,.0010); add(C,pel_p=(.0016*sin(w*2),0,0)); to_bowl(C,(.0015*sin(w*2),-.452+.0006*o,.0868-.0012*o+.004*sw),48-.8*o-2.5*sw,2*sin(w),1.5*sin(w+.2),'water'); reach_head(C,.02); C['jaw'],C['tong'],C['tcurl']=J[0]*(1-sw),J[1],J[2]
    look=tr(u,[(0,0),(2.9,0),(2.95,1),(3.9,1),(3.96,0),(DRINK,0)]); C['eye']=V(-3*look,4-10*look)
    for s in S: C['blink'+s]=.12-.06*look+.06*sw; C['lidl'+s]=.30; C['wsk'+s]=V(-6+1.5*o,4+o)
    ears(C,l=V(-1,8+20*tr(u,[(0,0),(4.3,0),(4.5,1),(5.2,1),(5.6,0),(DRINK,0)]),2),r=V(-1,10+28*tr(u,[(0,0),(1.7,0),(1.9,1),(2.7,1),(3.0,0),(DRINK,0)]),2)); C['tail_a'][4:]+=np.array([3,8,15,24])*tr(u,[(0,0),(1.9,0),(2.5,.9),(3.3,-.4),(4.0,0),(DRINK,0)]); return C
@clip('Drink',DRINK,True,prop='water',ja='低い器の水を飲む（舌先を後ろへ巻いて水面に触れ、毎秒 3.5 回ほどすくい上げる）',stiff=2.6)
def _(t): return drink(t*DRINK if t<1 else 0.)
@clip('Drink_Start',2.8,prop='water',ja='水面に顔を寄せて確かめ、しゃがんで、試すようにひと舐めする',stiff=2.4)
def _(t):
    u=t*2.8; D=drink(0.); m=D['hd_p']+q2m(D['hd_q'])@MOUTH; n=nose(u,[(.78,2)])
    C=lower(u,tr(u,[(.74,0),(2.20,1)]),tr(u,[(.10,0),(.80,.50),(1.02,.54),(2.20,1)]),[(0,(*MO,2)),(.10,(*MO,2)),(.80,(-.004,-.464,.160,38)),(1.15,(.004,-.462,.144,42)),(1.95,(0,-.460,.114,47)),(2.38,(*m,48)),(2.8,(*m,48))],{'_l':(.44,.64),'_r':(1.90,2.10)},{'_l':(.80,1.04),'_r':(1.38,1.62)},(-.018,.029),SIP(),'water')
    C['hd_p']=C['hd_p']+V(0,0,.0025*n); hold_head(C); alert(C,.45*tr(u,[(0,0),(.35,1),(1.3,.7),(2.0,0)])); C['eye']=V(0,12*tr(u,[(0,0),(.06,1),(.6,.5),(1.3,.3),(2.1,0)]))
    for s in S: C['wsk'+s]=C['wsk'+s]+V(9*n,6*n)
    breath(C,u,1.4,.6,.0012); joined(C,D,ss(1.8,2.38,u))
    if 2.38<u<2.72: f=(u-2.38)/.34; C['jaw'],C['tong'],C['tcurl']=lap(f,.80); add(C,hd_p=(0,0,-.0135*bump(f,.42,.42)))
    return blinks(C,u,[.40])
@clip('Drink_End',2.9,prop='water',ja='飲み終えて顔を上げ、しずくを舐め取って立つ',stiff=2.4)
def _(t):
    u=t*2.9; D=drink(0.); m=D['hd_p']+q2m(D['hd_q'])@MOUTH
    C=lower(u,1-tr(u,[(.62,0),(2.10,1)]),1-tr(u,[(.16,0),(.55,.18),(1.92,1)]),[(0,(*m,48)),(.08,(*m,48)),(.50,(0,-.488,.142,36)),(.98,(-.003,-.500,.178,28)),(1.95,(*(MO+V(0,.004,-.010)),4)),(2.5,(*MO,2)),(2.9,(*MO,2))],{'_l':(-.84,-1.04),'_r':(-2.28,-2.48)},{'_l':(-1.83,-2.07),'_r':(-1.28,-1.52)},(-.015,.032),SIP(),'water')
    joined(C,D,1-ss(0,.5,u)); lick_lips(C,u,[(.32,1.,.50,0),(.92,.62,.36,-1),(1.66,.85,.56,0)]); breath(C,u,1.45,.6); C['eye']=V(0,-5*bump(u,.55,.5)); return blinks(C,u,[2.66],.9)
