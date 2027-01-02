"""前足の動き：片手を大きく振りかぶるはたき、後ろ足で立ち上がる構え、立ったままの単発・連打。
すべてその場で行い、四つ足の物は立ち姿（std）、立ち上がった物は構え（rear）で始まり、同じ姿勢で終わる。どの順につないでもよい。
打つ腕は、手の位置からではなく、関節の角度から組み立てる（limb）。猫は肩関節を曲げたまま、肩甲骨ごと胴の上を滑らせて腕を持ち上げ、肘と手首を伸ばして届かせる。
手の位置を先に決めると、肩が伸びきったり胴から離れたりして、腕が長く見える。目安は、歩き・走りで前へ伸ばしきった前脚（肩 132〜136, 肘 155〜157, 手首 172〜174 度）。"""
from poses import *
from clipbase import _her
def track(u,keys):
    """[(時刻, 値の列)] を、キーで止まらずに結ぶ"""
    if u<=keys[0][0]: return np.array(keys[0][1],float)
    if u>=keys[-1][0]: return np.array(keys[-1][1],float)
    ts=[k[0] for k in keys]; X=[np.array(k[1],float) for k in keys]; i=int(np.searchsorted(ts,u,side='right')-1); return _her(ts,X,i,(u-ts[i])/(ts[i+1]-ts[i]),lambda a,b:np.allclose(X[a],X[b],atol=1e-6))
def ride(C,u,keys):
    """頭を、胸から見た位置で結び直す。胸と頭を別々に結ぶと、途中で首の届く範囲を越えて止まり、かくつく"""
    C['hd_p']=C['che_p']+q2m(C['che_q'])@track(u,[(t,q2m(P['che_q']).T@(P['hd_p']-P['che_p'])) for t,P in keys]); return C
def swish(C,ph,amp=1.):
    """尾を付け根から左右へ振る。先ほど遅れて大きく振れる"""
    i=np.arange(8); C['tail_a']=C['tail_a']+amp*(4+6.5*i)*np.sin(2*pi*(ph-.075*i)); C['tail_e']=C['tail_e']+amp*(1+.9*i)*np.sin(2*pi*(2*ph-.09*i)); return C
# ============================================================ 後ろ足で立ち上がった構え
HIND={'_l':(.092,.006,14),'_r':(.090,-.020,12)}                       # 後ろ足（横, 前後, 開き）
def rear(lean=0.,yaw=0.,roll=0.,dy=0.,dz=0.,hd=(3,0,0),ho=(0,.020,.004)):
    """尻を落として胸を起こす。lean: 前へ倒す角度, yaw: 胸のひねり, dy: 前(-)後ろ(+)"""
    C=std(); C['pel_p']=V(0,.092+.5*dy,.212+dz); C['pel_q']=E(-63+.6*lean,.35*yaw,.3*roll); arc(C,25+.4*lean,.65*yaw,.7*roll); C['che_p']=C['che_p']+V(0,.5*dy,0)
    for s in S: x,y,a=HIND[s]; C['bp'+s]=V(x*G[s],y,HB0[2]); C['b_q'+s]=E(0,a*G[s]); lay(C,s,-56); C['knee'+s]=14; C['clz'+s]=.006; C['wsk'+s]=C['wsk'+s]+V(8,0)
    hdrel(C,hd[0],hd[1],hd[2],.45,ho); C['pup']+=.12; return tail(hold_head(C),[-58,-46,-26,-10,-2,2,6,10],[0,6,12,16,18,20,24,28])
# 前足の置き方。左足で書く。胸の位置からの 横, 前後, 高さ, 手首から先の (縦, 横, 傾き), 手首, 肘, 指の開き, 爪, 指の曲げ
GUARD=(.047,-.285,-.050,-10,-6,0,18,-6,5,.25,14)
FEINT=(.096,-.290,.135,-72,-8,10,16,6,8,.30,12)                        # 出しかけて、引っ込める
RAISED=(.040,-.318,.070,-58,8,0,12,4,12,.55,4)                         # 片方だけ高めに上げる
REST=rear()['che_p'].copy()
def put(C,s,a):
    """前足を胸の前に置く。胸が動いた分には 6 割だけ付いて動く"""
    C['fp'+s]=mx(a[:3],s)+REST+.6*(C['che_p']-REST); C['f_q'+s]=E(a[3],a[4]*G[s],a[5]*G[s]); C['hp'+s]=a[6]; C['elb'+s]=a[7]; C['splay'+s]=a[8]; C['fclaw'+s]=float(np.clip(a[9],0,1)); C['fcurl'+s]=a[10]; return C
def guard(**k):
    C=rear(**k)
    for s in S: put(C,s,GUARD)
    return C
# ============================================================ 打つ腕
# 肩甲骨の回り, 肩関節, 肘, 外への開き, 手の甲（前腕からの反り）, 指（前腕からの反り）, 指の開き, 爪, 指の曲げ
WIND =(42,120,96,12,6,30,20,.30,4)                                    # 顔の横へ、肘をたたんで引く
HIT  =(36,140,160,15,2,22,36,1.,-8)                                   # 肘と手首を伸ばしきり、指をパーに張る
DRAG =(24,124,152,2,-4,8,28,1.,-4)                                    # 当てたまま、内へ払い下ろす
S0=np.degrees(np.arctan2(H['upperarm_l'][2]-H['clavicle_l'][2],-(H['upperarm_l'][1]-H['clavicle_l'][1])))      # 立っているときの肩甲骨の仰角（胸から見て）
_mt=T['hand_l']-H['hand_l']; ML=np.hypot(_mt[1],_mt[2]); ME=np.degrees(np.arctan2(_mt[2],-_mt[1]))      # 手の甲の長さと、立っているときの仰角
def limb(C,s,a,w):
    """関節の角度 a の腕を、いまの置き方に w だけ混ぜる。肩甲骨は、背の側の縁ではなく真ん中あたりを軸に回るので、その分だけ下げて肩が胴から離れないようにする"""
    if w<=1e-3: return C
    rot,sh,el,ab,me,fi,sp,cl,cu=a; r=np.radians; P0,Q0=C['fp'+s].copy(),C['f_q'+s].copy(); K0={k:C[k+s] for k in('hp','elb','splay','fclaw','fcurl','dew','scap','clz')}; Rc=q2m(C['che_q'])
    def dr(t,o): v=V(0,-np.cos(r(t)),np.sin(r(t)))+np.tan(r(o))*V(G[s],0,0); return Rc@nrm(v)
    hu=S0+rot-(180-sh); fo=hu+(180-el); uh,uf,um=dr(hu,ab*.6),dr(fo,ab),dr(fo+me,ab)      # 上腕・前腕・手の甲の向き
    C['f_q'+s]=m2q(align(dr(fo+me,0),um)@Rc@Rx(-(fo+fi))); C['hp'+s]=ME-(fo+me)+(fo+fi); C['clz'+s]=-.034*np.clip(rot/45,0,1.2); C['elb'+s]=0.; C['scap'+s]=0.
    for _ in range(6):                                                 # 姿勢ソルバーが同じ関節の角度に解くまで、肩甲骨の回りと肘の向きを合わせる
        o=solve(C)[0]; ps=o['upperarm'+s][0]; v=Rc.T@(ps-o['clavicle'+s][0]); C['scap'+s]-=rot-(np.degrees(np.arctan2(v[2],-v[1]))-S0)
        wr=ps+uh*ARM[s].la+uf*ARM[s].lb; C['fp'+s]=wr+um*ML; ax=nrm(wr-ps); e0=o['forearm'+s][0]-ps; e1=uh*ARM[s].la; e0,e1=e0-ax*(e0@ax),e1-ax*(e1@ax)
        C['elb'+s]+=G[s]*np.degrees(np.arctan2(np.cross(e0,e1)@ax,e0@e1))
    for k,x in(('splay',sp),('fclaw',cl),('fcurl',cu),('dew',.6*sp)): C[k+s]=x
    C['elb'+s]=(C['elb'+s]+180)%360-180; C['fp'+s]=P0+(C['fp'+s]-P0)*w; C['f_q'+s]=slerp(Q0,C['f_q'+s],w)
    for k,x in K0.items(): C[k+s]=x+(C[k+s]-x)*w
    C['fclaw'+s]=float(np.clip(C['fclaw'+s],0,1)); return C
def swings(hits,end,wind=.085,drag=.062):
    """1 本の前足の、叩く時刻の列 → (腕の角度の列, 混ぜる度合いの列)。hits=[(時刻, 横のばらつき, 高さのばらつき)]"""
    if not hits: return None
    K=[]
    for h,x,z in hits:
        o=np.zeros(9); o[0],o[3]=z*420,x*300; K+=[(max(h-wind,.045),np.array(WIND,float)+.6*o),(h,np.array(HIT,float)+o),(h+drag,np.array(DRAG,float)+o)]
    e=hits[-1][0]; return K,[(0,0),(max(hits[0][0]-wind,.05),1),(e+drag+.03,1),(min(e+.34,end),0)]
def bout(u,end,left,right,away=10.):
    """叩く時刻の列から、体・頭・顔まで動かす。叩く側の肩が前へ出て、頭は引いたまま横へ逃がす"""
    al=sorted([(h,1) for h,*_ in left]+[(h,-1) for h,*_ in right]); w=tr(u,[(0,0),(.12,1),(al[-1][0]+.06,1),(end,0)])
    tw=track(u,[(0,(0,))]+[k for h,g in al for k in((h-.075,(7*g,)),(h+.010,(-10*g,)))]+[(min(al[-1][0]+.34,end),(0,))])[0]; push=max(bump(u,h+.012,.075) for h,_ in al)
    C=rear(lean=-2*w+3*push,yaw=tw,roll=-.25*tw,dy=-.020*w-.014*push,dz=.024*w-.006*push,hd=(-7*w-3*push,away*w-.30*tw,-.5*away*w+.25*tw),ho=(0,.020+.014*w,.004-.008*w))
    for s,p in(('_l',swings(left,end)),('_r',swings(right,end))):
        put(C,s,GUARD); C['blink'+s]=.08*w+.40*push; C['brow'+s]+=.2*w
        if p: limb(C,s,track(u,p[0]),tr(u,p[1]))
    ears(C,-7*w,12*w,ro=8*w); C['jaw']=2*w+2*push; C['eye']=V(-.8*away*w,2*w); C['pup']+=.12*w; swish(C,u*2.1,.6*w); C['br']=.4+.4*w*np.sin(2*pi*u*2.4); return C
# ============================================================ 立ち上がる・構える・下りる
@clip('Rear_Up',.70,ja='後ろ足で立ち上がり、両方の前足を胸の前に上げる',stiff=2.4)
def _(t):
    u=t*.70; A=std(); B=guard(); lo=std(); add(lo,pel_p=(0,.012,-.040),che_p=(0,.010,-.026)); hdrel(lo,2); K=[(0,A),(.17,lo),(.56,B),(.70,B)]; C=ride(seq(u,K,0.),u,K)
    for s,a in(('_l',.12),('_r',.20)):                                 # 後ろ足を片方ずつ、腹の下へ踏み込む
        q=float(np.clip((u-a)/.27,0,1)); v=q*q*(3-2*q); h=np.sin(pi*q)**2; C['bp'+s]=A['bp'+s]+(B['bp'+s]-A['bp'+s])*v+V(0,0,.028*h); C['b_q'+s]=qmul(slerp(A['b_q'+s],B['b_q'+s],v),E(24*h)); C['mp'+s]=A['mp'+s]+(B['mp'+s]-A['mp'+s])*v
    for s,a in(('_l',.18),('_r',.25)):                                 # 前足は床を押してから、胸の前へ
        q=ss(a,a+.32,u); C['fp'+s]=A['fp'+s]+(B['fp'+s]-A['fp'+s])*q+V(.018*G[s],-.090,.02)*np.sin(pi*q); C['f_q'+s]=qmul(slerp(A['f_q'+s],B['f_q'+s],q),E(24*np.sin(pi*q)))
    return C
@clip('Rear',4.0,True,ja='立ち上がった構え（体をゆっくり揺らし、前足を出しかけては引っ込める）',stiff=2.)
def _(t):
    u=t*4.; a,b=sin(t),sin(2*t+.2); C=rear(lean=1.5*sin(2*t+.5),yaw=4*a,roll=-2.2*sin(t+.08),dy=.006*sin(2*t+.1),hd=(3+1.5*b,-3*a,3*sin(t-.1)),ho=(.006*a,.022+.004*b,.004)); e=min(1.,8*min(t,1-t))**2      # 始めと終わりは、前足を構えの位置にそろえる
    f=lambda c,w:tr(u,[(c-w,0),(c-.04,1),(c+.10,.55),(c+w+.12,0)])
    for s,k,o in(('_l',f(1.25,.22),.0),('_r',max(f(2.55,.20),.6*f(3.02,.18)),.5)):
        q=np.array(GUARD,float); q=q+(np.array(RAISED,float)-q)*(.40*(s=='_l')+.12+.12*sin(2*t+o))*e; q=q+(np.array(FEINT,float)-q)*.55*k; q[1]-=.045*k; q[2]+=.010*sin(2*t+o+.1)*e; q[9]=.25+.2*k; put(C,s,q)
    C['eye']=V(2*a,1); swish(C,2*t,.35); C['br']=.35+.30*sin(3*t); return C
@clip('Rear_Down',.80,ja='前足を下ろして、四つ足へ戻る',stiff=2.4)
def _(t):
    u=t*.80; A=guard(); B=std(); lo=std(); add(lo,pel_p=(0,.006,-.030),che_p=(0,-.004,-.050)); hdrel(lo,5); K=[(0,A),(.12,rear(lean=9,dz=-.018,hd=(6,0,0))),(.44,lo),(.70,B),(.80,B)]; C=ride(seq(u,K,0.),u,K)
    for s,a in(('_l',0.),('_r',.05)):
        q=float(np.clip((u-.02-a)/.40,0,1)); v=q*q*(3-2*q); C['fp'+s]=A['fp'+s]+(B['fp'+s]-A['fp'+s])*v+V(.012*G[s],-.150,.02)*np.sin(pi*q)*(1-.4*q); C['f_q'+s]=slerp(A['f_q'+s],B['f_q'+s],ss(.25,1,v))
        for k in('hp','elb','splay','fclaw','fcurl'): C[k+s]=A[k+s]+(B[k+s]-A[k+s])*v
        q=float(np.clip((u-.20-1.6*a)/.30,0,1)); v=q*q*(3-2*q); h=np.sin(pi*q)**2; C['bp'+s]=A['bp'+s]+(B['bp'+s]-A['bp'+s])*v+V(0,0,.024*h); C['b_q'+s]=qmul(slerp(A['b_q'+s],B['b_q'+s],v),E(-14*h)); C['mp'+s]=A['mp'+s]+(B['mp'+s]-A['mp'+s])*v
    return C
# ============================================================ 立ったまま叩く
JAB=([(.19,0,0)],[]); COMBO=([(.19,0,.008),(.48,.004,-.016)],[(.335,.004,-.010)]); FLURRY=([(.19,0,.006),(.47,.008,-.022),(.77,-.004,.014),(1.09,.004,-.012)],[(.32,0,-.006),(.62,.006,.016),(.91,.002,-.020)])
def both(name,sec,ja,f,**k):
    """左から始める物と、左右を入れ替えた物を登録する"""
    clip(name+'_L',sec,ja=ja.format('左','右'),**k)(lambda t:f(t*sec)); clip(name+'_R',sec,ja=ja.format('右','左'),**k)(lambda t:mirror(f(t*sec)))
both('Rear_Jab',.56,'立ったまま、{0}前足で一発',lambda u:bout(u,.56,*JAB,away=-7),stiff=3.2)
both('Rear_Combo',.96,'立ったまま、{0}・{1}・{0}と三発',lambda u:bout(u,.96,*COMBO,away=9),stiff=3.2)
both('Rear_Flurry',1.52,'立ったまま、{0}から七連打',lambda u:bout(u,1.52,*FLURRY,away=11),stiff=3.2)
# ============================================================ 片手を大きく振りかぶって、上からはたく
# 時刻: 振りかぶりきる .35（ここで止めて溜められる）→ 当たる .425 → 上げ直す .585 → 当たる .655 → 上げ直す .805（.585 と同じ形なので、ここから .585 へ戻れば何度でも続く）→ 下ろす
T0,T1,H1,T2,H2,T3,TE=.27,.35,.425,.585,.655,.805,1.15
RAISE=(53,152,142,18,2,-12,42,1.,-7)                                  # 肩甲骨ごと持ち上げ、手のひらを前へ向けて指を開き、爪を出す
WHIP =(47,147,138,16,4,-2,42,.90,-8)                                  # 振り下ろしの途中。肘と手首が遅れてしなり、当たる所で伸びきる
PAT  =(36,142,160,17,0,4,40,.70,-9)                                   # 伸ばしきって、手のひらで当てる
DOWN =(28,126,154,8,-6,2,34,.60,-6)                                   # 押さえるように下ろす
AGAIN=(49,150,142,16,0,-12,40,.90,-6)                                 # 二度目からは、少し小さめに上げる
SWING=[(0,RAISE),(T0,RAISE),(T1+.012,RAISE),(T1+.045,WHIP),(H1,PAT),(H1+.06,DOWN),(T2,AGAIN),(H2,PAT),(H2+.055,DOWN),(T3,AGAIN),(TE,DOWN)]
def swayed(u):
    """体のひねりと前後: 振りかぶりで反って手の側へ開き、叩く側の肩を入れて体ごと落とす。(ひねり, 前後, 沈み)"""
    return track(u,[(0,(0,0,0)),(T0,(17,.040,.018)),(T1+.01,(19,.046,.020)),(H1+.012,(-16,-.044,-.014)),(T2,(8,.004,.008)),(H2+.012,(-13,-.038,-.012)),(T3,(8,.004,.008)),(TE,(0,0,0))])
def lifted(u):
    """振り上げている度合い（溜めの間 1、当てたとき 0）"""
    return track(u,[(0,(0,)),(T0,(1,)),(T1+.02,(1,)),(H1+.02,(0,)),(T2,(.72,)),(H2+.02,(0,)),(T3,(.72,)),(TE,(0,))])[0]
def intent(C,u):
    """振り上げている間は、目を見開いて狙いを見すえ、耳とひげを前へ。当てる瞬間だけ目をつぶる"""
    hit=max(bump(u,H1+.01,.08),bump(u,H2+.01,.07)); up=lifted(u); ears(C,6*up-6*hit,-10*up+10*hit,ro=6*hit)
    for s in S: C['blink'+s]=.45*hit; C['brow'+s]+=.5*up; C['lidl'+s]-=.16*up; C['wsk'+s]=C['wsk'+s]+V(14*up,0)
    C['jaw']=3*hit; C['pup']+=.30*up; return swish(C,u*1.7,.4*tr(u,[(0,0),(.2,1),(.9,1),(TE,0)]))
def rearslap(u):
    """立ち上がったまま"""
    tw,dy,dz=swayed(u); up=lifted(u); C=rear(lean=1-11*up,yaw=tw,roll=-.2*tw-9*up,dy=dy-.020*(1-up),dz=dz+.032,hd=(1-.25*tw,-4-.3*tw-4*up,-17*up),ho=(-.020*up,.020,.004-.004*up)); w=tr(u,[(0,0),(.16,1),(.95,1),(TE,0)]); C=mix(guard(),C,w)
    put(C,'_l',GUARD); put(C,'_r',np.array(GUARD,float)+w*np.array([.004,.020,-.030,6,0,0,0,0,0,0,4])); hold_head(C); limb(C,'_l',track(u,SWING),tr(u,[(0,0),(T0-.02,1),(.86,1),(TE,0)])); return intent(C,u)
def pawslap(u):
    """四つ足から素早く座り、片方の前足で体を支える。胸は支える側へ傾け、首は反対へかしげる"""
    A=std(); tw,dy,dz=swayed(u); up=lifted(u); w=tr(u,[(0,0),(.27,1),(.84,1),(TE,0)]); B=sit(); B['pel_p']=V(-.006*up,.050+.026*up,.150-.036*up); B['pel_q']=E(-44-5*up,.25*tw,-.2*tw-4*up); arc(B,9,.45*tw,-.2*tw-8*up); B['che_p']=B['che_p']+V(-.010-.012*up,.25*dy,0)
    hdrel(B,-1-.2*tw,-4-.3*tw-4*up,-17*up,.5,(-.024*up,.016,.002)); hold_head(B); tail(B,[-50,-46,-24,-8,0,4,6,8],[4,10,16,20,22,24,26,28]); lh=[q2m(P['che_q']).T@(P['hd_p']-P['che_p']) for P in(A,B)]; C=mix(A,B,w); C['hd_p']=C['che_p']+q2m(C['che_q'])@(lh[0]+(lh[1]-lh[0])*w)
    for s,a in(('_l',.0),('_r',.05)):                                  # 後ろ足は一歩ずつ腹の下へ寄せ、立ち上がりながら戻す
        q,b=(float(np.clip(x,0,1)) for x in((u-a)/.21,(u-.88-a)/.21)); v=q*q*(3-2*q)*(1-b*b*(3-2*b)); g=np.sin(pi*q)**2+np.sin(pi*b)**2; C['bp'+s]=A['bp'+s]+(B['bp'+s]-A['bp'+s])*v+V(.010*G[s]*g,0,.026*g); C['b_q'+s]=qmul(slerp(A['b_q'+s],B['b_q'+s],v),E(16*g))
        for k in('mp','knee'): C[k+s]=A[k+s]+(B[k+s]-A[k+s])*v
    C['fp_r']=A['fp_r'].copy(); C['f_q_r']=A['f_q_r']; C['hp_r']=A['hp_r']; C['clz_r']=.012*w; C['elb_r']=0.; C['splay_r']=6.*w
    for _ in range(9 if w>.01 else 0):                                 # 支える前足が床に届く高さまで、胸を下げる
        o=solve(C)[0]; e=np.linalg.norm(o['hand_r'][0]-o['upperarm_r'][0])-.94*(ARM['_r'].la+ARM['_r'].lb)
        if e>0: add(C,che_p=(0,-.3*e,-1.1*e),hd_p=(0,-.3*e,-1.1*e))
    v=tr(u,[(0,0),(T0-.02,1),(.86,1),(TE-.04,0)]); C['fp_l']=A['fp_l']+V(.012,-.085,.010)*np.sin(pi*v); C['f_q_l']=E(18*np.sin(pi*v)); C['hp_l']=A['hp_l']; C['fcurl_l']=14*np.sin(pi*v); hold_head(C); limb(C,'_l',track(u,SWING),v)
    return intent(C,u)
both('Paw_Slap',TE,'{1}前足で支え、{0}前足を大きく振りかぶって、上からはたく',pawslap,stiff=3.,skip=('pel_p','che_p'),pause=T1,again=(T2,T3))
both('Rear_Slap',TE,'立ったまま、{0}前足を大きく振りかぶって、上からはたく',rearslap,stiff=3.2,pause=T1,again=(T2,T3))
