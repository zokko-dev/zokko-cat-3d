"""姿勢の見本帳：座る・伏せる・丸まる・しゃがむ。すべて作業寸法、猫は -Y 向き。"""
from clipbase import *
def crouch(d=.10,tuck=1.):
    """跳ぶ前・狙うときの低い構え：腰を落とし、肩甲骨が背より高く出る"""
    C=std(); C['pel_p']=V(0,.092,.376-d-.022); C['pel_q']=E(-10*tuck); arc(C,14*tuck,0,0); C['che_p'][2]=min(C['che_p'][2],.376-d); follow_head(C,(0,-.016,-.020),.4); C['hd_q']=E(-4)
    for s in S: C['bp'+s]=mx(HB0,s)+V(.006*G[s],-.040,0); lay(C,s,-26); C['hp'+s]=-14; C['knee'+s]=4; C['elb'+s]=-8; C['clz'+s]=.010
    return tail(C,[-14,-26,-30,-20,-4,8,16,22])
def sit():
    """座り：坐骨とかかとを床に付け、前足は肩の真下にそろえる。背中はゆるい弧"""
    C=stand(); C['pel_p']=V(0,.076,.108); C['pel_q']=E(-58); arc(C,24,0,0); hdrel(C,2,0,0,.55,(0,-.004,-.004))
    for s in S:
        C['bp'+s]=V(.092*G[s],-.072,.023); C['b_q'+s]=E(0,14*G[s]); lay(C,s,-64); C['knee'+s]=18; C['fp'+s]=V(.034*G[s],C['che_p'][1]-.098+(.006 if s=='_l' else -.010),.022); C['hp'+s]=-2; C['elb'+s]=-4
    return tail(C,[-64,-40,-10,0,0,0,0,0],[38,86,126,152,168,182,196,210])
def lie():
    """伏せ（スフィンクス）：胸と腹が床に付き、前腕を前へ寝かせる。後ろ脚は体の脇でたたむ"""
    C=stand(); C['pel_p']=V(0,.112,.150); C['pel_q']=E(-8); arc(C,9,0,0); C['che_p'][2]=.174; hdrel(C,3,0,0,.4,(0,.018,-.008))
    for s in S:
        C['bp'+s]=V(.094*G[s],-.026,.024); C['b_q'+s]=E(0,9*G[s]); lay(C,s,-64); C['knee'+s]=20; C['fp'+s]=V(.050*G[s],-.430+(.016 if s=='_r' else 0),.023); C['f_q'+s]=E(0,-3*G[s]); lay(C,s,-56,True); C['elb'+s]=-2
    return tail(C,[-52,-42,-24,-8,0,0,0,0],[30,66,100,126,144,158,172,184])
def _loc(C,key):
    """足を骨盤（後ろ）・胸（前）から見た位置と向きに直す"""
    f=key[0]=='f'; R=q2m(C['che_q' if f else 'pel_q']); o=C['che_p' if f else 'pel_p']; q=('f_q' if f else 'b_q')+key[-2:]; return R.T@(C[key]-o),m2q(R.T@q2m(C[q]))
def span(q0,q1):
    """骨盤から胸までの、一様な弧での変位（catpose.unshear と同じ式）"""
    ch=['spine_01','spine_02','spine_03','chest']; x=q2m(q0)@(H['spine_01']-H['pelvis'])
    for i,u in enumerate((.25,.5,.75)): x=x+q2m(slerp(q0,q1,u))@(H[ch[i+1]]-H[ch[i]])
    return x
CURL_A=dict(pel=(-10,-117,-80),che=(5,-20,-66),hd=(8,51,-76))
def curl():
    """右の腰から肩までを横たえ、頬を床に預ける。鼻先の下に右手、少し先に左手を置く。"""
    C=stand()
    C['pel_q'],C['che_q'],C['hd_q']=(E(*CURL_A[k]) for k in ('pel','che','hd'))
    d=span(C['pel_q'],C['che_q'])
    m=V(.045,-.04,.106)
    C['pel_p']=m-d/2
    C['che_p']=m+d/2
    C['hd_p']=C['che_p']+V(-.047,-.147,-.044)
    for s,b,bq,mp,kn,f,fq,hp,eb in (
        ('_l',(.111,-.327,.029),(17,-24,-12),-23,-1,(.045,-.282,.026),(5,-6,-84),-34,1),
        ('_r',(.104,-.233,.025),(-22,17),9,-10,(-.005,-.307,.023),(12,-32,-104),-20,3)):
        C['bp'+s]=V(*b); C['b_q'+s]=qmul(C['pel_q'],E(*bq))
        C['mp'+s]=mp; C['knee'+s]=kn; C['tcu'+s]=5
        C['fp'+s]=V(*f); C['f_q'+s]=E(*fq)
        C['hp'+s]=hp; C['elb'+s]=eb; C['blink'+s]=1.
    # 上の肩甲骨を前へ滑らせ、前腕を胸の外へ垂らす。お腹は引き込まない。
    C['scap_l']=17; C['clz_l']=-.034; C['abd']=-.5
    for s in S: C['wsk'+s]=V(-8,-4)
    tail(C,[-34,-26,-10,0,0,-3,-3,-2],[132,155,179,193,206,221,239,253])
    return ears(C,-4,-6,ro=9)

def curlk(a=1.,b=1.,c=None,shut=1.,e=None):
    """伏せ(0,0)から丸まり(1,1)まで。a:腰を倒しながら左前へ回して後ろ脚を寄せる, b:胸を右へ寝かせる, c:首を巻いて頭を預ける, e:尾を巻き終える。
    腰と胸のあいだは、いつも一様な弧でつなぐ（背骨が 1 か所で折れない）。足は体から見た位置で運び、床に触れない高さを通す"""
    c=b if c is None else c; e=c if e is None else e; lp=lambda x,y,w:x+(y-x)*w; A,B=lie(),curl(); C=mix(A,B,a); br=1-(1-b)**1.7
    C['pel_q']=E(*lp(V(-8,0,0),V(*CURL_A['pel']),a)); C['che_q']=E(*lp(V(1,0,0),V(*CURL_A['che']),V(b,b,br))); off=[P['che_p']-P['pel_p']-span(P['pel_q'],P['che_q']) for P in(A,B)]; mid=[(P['che_p']+P['pel_p'])/2 for P in(A,B)]
    d=span(C['pel_q'],C['che_q'])+lp(*off,b); m=lp(*mid,.5*(a+b))+V(0,0,.012*np.sin(pi*a)); C['pel_p']=m-d/2; C['che_p']=m+d/2; Rc=q2m(C['che_q'])
    nk=lambda q:H['neck_01']-H['chest']+q2m(slerp(E(),q,.45))@(H['neck_02']-H['neck_01'])+q2m(slerp(E(),q,.9))@(H['head']-H['neck_02']); lq=[m2q(q2m(P['che_q']).T@q2m(P['hd_q'])) for P in(A,B)]; lo=[q2m(P['che_q']).T@(P['hd_p']-P['che_p'])-nk(q) for P,q in zip((A,B),lq)]      # 首の弧と、そこからのずれ
    q=slerp(*lq,c); C['hd_p']=C['che_p']+Rc@(nk(q)+lp(*lo,c)); C['hd_q']=m2q(Rc@q2m(q)); hold_head(C) if 0<c<1 else 0
    # 右手を先にたたみ、上の肩と手首は遅れて落ちる。腰を回す間はかかとを浮かせる。
    for s,wb in (('_l',b**1.5),('_r',1-(1-b)**1.5)):
        K=carry(copyc(C),A,B,a,wb)
        if s=='_r':
            # 右のかかとを腰の下から前に逃がす。
            K['bp_r']+=q2m(E(0,CURL_A['pel'][1]*a))@V(0,-.054*np.sin(pi*a),0)
        for k,w in (('fp',wb),('bp',a)):
            # 足裏を離す前と、着いた後の胴の動きは足先に伝えない。
            start,end=A[k+s],B[k+s]
            P=lp(K[k+s],end,ss(.77,.96,w))
            P[:2]=lp(start[:2],P[:2],ss(0,.16,w))
            C[k+s]=P
        C['bp'+s][2]+=.008*np.sin(pi*ss(0,.205,a))+.011*np.sin(pi*ss(.56,.98,a))
        C['fp'+s][2]+=.011*np.sin(pi*ss(0,.28,wb))
        for k in ('f_q','b_q','hp','elb','fcurl','splay','fclaw','clz'): C[k+s]=K[k+s]
        C['scap'+s]=lp(A['scap'+s],B['scap'+s],wb)
        C['blink'+s]=shut*ss(.3,1,c); C['ear'+s]=lp(A['ear'+s],B['ear'+s],c)
    C['knee_r']-=18*np.sin(pi*a)
    C['tail_a']-=max(0.,a-e)*V(0,8,18,28,36,42,46,48)
    return C

# ---- 体を転がす姿勢：横倒し・仰向け。どちらも右体側から倒れる
def _limbs(C,f,b,fq,bq,hp=0,mp=0):
    """足先を胸・骨盤から見た位置（左足で書く。x は外側が +）と向きで置く"""
    Rp,Rc=q2m(C['pel_q']),q2m(C['che_q'])
    for s in S:
        i=0 if s=='_l' else 1; C['fp'+s]=C['che_p']+Rc@mx(f[i],s); C['f_q'+s]=m2q(Rc@Rx(fq[i])); C['hp'+s]=hp; C['bp'+s]=C['pel_p']+Rp@mx(b[i],s); C['b_q'+s]=m2q(Rp@Rx(bq[i])); C['mp'+s]=mp
    return C
def loaf():
    """香箱：前腕を胸の前の床に寝かせて内へ向け、手首を真ん中へ寄せ、手先はその下へ折り込む。胸を腕に預け、首をすくめて力を抜く"""
    C=lie(); C['pel_p']=V(0,.100,.150); C['pel_q']=E(-17); arc(C,24,0,0); C['che_p'][2]=.177; hdrel(C,4,0,0,.35,LOAFH)
    for s in S: C['bp'+s]=V(.090*G[s],-.034,.024); lay(C,s,-64); C['knee'+s]=16; C['fp'+s]=V(.025*G[s],-.360,.016); C['f_q'+s]=np.array([.2700,.9620,-.0205*G[s],.0375*G[s]]); C['hp'+s]=-60; C['elb'+s]=17; C['fcurl'+s]=20
    return C
LOAFH=(0,.026,-.060)      # 香箱の頭の引き込み（後ろ, 下）
def side():
    """右を下に横倒し。脚は腹の側（+X）へ投げ出し、頭も床に預ける"""
    C=stand(); C['pel_p']=V(-.030,.085,.092); C['pel_q']=m2q(Rz(6)@Ry(-84)@Rx(-4)); arc(C,20,0,4); C['che_p'][2]=.100; neck(C,14,0,0,m2q(Rz(4)@Ry(-80)@Rx(10))); C['hd_p'][2]=.066; hold_head(C)
    _limbs(C,((-.018,-.175,-.222),(.022,-.115,-.262)),((-.026,-.097,-.248),(.024,-.015,-.272)),(29,30),(32,36),10,-10)
    # 後ろ足と尾先にも重みを残し、上の手だけ軽く折り込む。
    C['bp_l'][2]=.026; C['bp_r'][2]=.026
    C['fp_l'][2]=.027; C['fp_r'][2]=.026
    C['hp_l']=-8; C['fcurl_l']=9
    C['blink_l']=C['blink_r']=1.
    return ears(tail(C,[-28,-21,-10,-4,-3,-2,-2,-2],[-38,-17,5,26,45,64,81,95]),-4,-4,ro=6)
def back(w=0.):
    """仰向け。w:-1〜1 で腰と胸を逆へくねらせる"""
    C=stand(); C['pel_p']=V(-.004,.080,.056); C['pel_q']=m2q(Rz(16*w)@Ry(-178+16*w)@Rx(-3)); arc(C,15,-30*w,-14*w); C['che_p'][2]=.066; neck(C,-6,-26*w,0,m2q(q2m(C['che_q'])@Rz(-28*w)@Rx(-4)@Ry(-10*w))); C['hd_p'][2]=.108; hold_head(C)
    _limbs(C,((.040,-.130,-.128),(.048,-.105,-.150)),((.100,.034,-.214),(.094,.060,-.222)),(74,86),(50,60),26,6)
    return ears(tail(C,[-20,-10,-2,2,4,6,8,10],np.array([6,14,20,24,26,28,30,32.])*(1+1.2*w)),-16,10,ro=20)
def turnover(A,B,a,b,c,arcz=0.,grow=True):
    """姿勢 A→B を、腰 a・胸 b・頭 c の別々の進み具合で移す。足は体から見た位置で動かすので、寝返りでも脚が体に付いて回る"""
    C=mix(A,B,a); w=dict(pel=a,che=b)
    for k in('pel','che'): C[k+'_p']=A[k+'_p']+(B[k+'_p']-A[k+'_p'])*w[k]; C[k+'_q']=slerp(A[k+'_q'],B[k+'_q'],w[k])
    lh=lambda P:(q2m(P['che_q']).T@(P['hd_p']-P['che_p']),m2q(q2m(P['che_q']).T@q2m(P['hd_q']))); (pa,qa),(pb,qb)=lh(A),lh(B); Rc=q2m(C['che_q']); C['hd_p']=C['che_p']+Rc@(pa+(pb-pa)*c); C['hd_q']=m2q(Rc@q2m(slerp(qa,qb,c)))
    for k in C:
        if k[:-2] in('ear','blink','lidl','brow','wsk','lip') or k in('jaw','eye','pup'): C[k]=A[k]+(B[k]-A[k])*c
    return carry(C,A,B,a,b,arcz,grow)
PADS={k:{s:[((p-T[b+'_l'])*[G[s],1,1],r) for p,r in q] for s in S} for k,b,q in(('fp','hand',[(T[f'finger_0{i}_l'],.012) for i in(1,2,3,4)]+[(H['finger_01_l'],.015),(H['finger_04_l'],.015),(T['hand_l'],.021)]),('bp','foot',[(T[f'toe_0{i}_l'],.012) for i in(1,2,3,4)]+[(H['toe_01_l'],.015),(H['toe_04_l'],.015),(T['foot_l'],.023)]))}
def clear(key,s,Rs):
    """向き Rs の足が床に触れずに済む、接地の基準点の高さ（指先・指の付け根・足の裏を、太さのある点として見る）"""
    return max(r-(Rs@p)[2] for p,r in PADS[key][s])
def carry(C,A,B,a,b,arcz=0.,grow=True,floor=True):
    """足を A から B へ、体から見た位置で運ぶ（C の腰と胸に付いて回る）"""
    Rc,Rp=q2m(C['che_q']),q2m(C['pel_q'])
    for s in S:
        for key,q,v,R,o in(('fp','f_q',b,Rc,C['che_p']),('bp','b_q',a,Rp,C['pel_p'])):
            f=.019+.040*np.sin(pi*ss(.08,1,v))+(np.clip(A[key+s][2]-.002,.019,.024)-.019)*(1-ss(0,.5,v)); v=1-(1-v)**1.8 if grow else v**1.8; (p0,q0),(p1,q1)=_loc(A,key+s),_loc(B,key+s); f=max(f,clear(key,s,R@q2m(slerp(q0,q1,v)))-.004) if floor else f; x=o+R@(p0+(p1-p0)*v+V(0,0,arcz*(1.7*np.sin(pi*v)*(1+.5*np.cos(pi*v)) if key=='fp' else np.sin(pi*v)))); dz=f+.002*np.logaddexp(0,(x[2]-f)/.002)-x[2] if floor else 0.; C[key+s]=x+V(0,0,dz)+R@V(0,0,-1)*[1.2*dz,1.2*dz,0]; C[q+s]=m2q(R@q2m(slerp(q0,q1,v)))
        for k in('hp','elb','fcurl','splay','fclaw','clz'): C[k+s]=A[k+s]+(B[k+s]-A[k+s])*b
    return C
