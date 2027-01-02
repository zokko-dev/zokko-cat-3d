"""トイレの動き：砂を掘る・しゃがむ・用を足す・立つ・砂をかける。床の高さは砂の面。どれも立ち姿か、しゃがんだ姿勢（squat）でつながる。
穴は、掘るときは前足の間、用を足すときは尻の下、砂をかけるときは前足の先にある（marks.py の SAND）。向きを変えるのは、呼ぶ側が行う。"""
from poses import *
from clips_meal import nose
from marks import SAND
hold=lambda u,a,b,c,d: tr(u,[(a,0),(b,1),(c,1),(d,0)])
OFF=SAND['dig']+.360                                                  # 下の前後の数値は、穴が -.360 にあるときの値。marks.py で穴を動かした分だけ、前足と顔もずらす
def scoop(f,duty=.52):
    """前足で砂をかく 1 回分 f:0-1。戻り値=(進み 0:いちばん前 1:手前, 浮き 0-1, 引いている度合い)"""
    if f<duty: u=f/duty; return .5*ss(0,1,u)+ss(0,1,.5*u),0.,np.sin(pi*u)**2
    u=(f-duty)/(1-duty); return 1-ss(0,1,u),np.sin(pi*u)**2,0.
def paw(C,s,f,fr,to,lift,w=1.,claw=.8):
    """前足 s で、砂を fr から to へかき寄せる。指を曲げて爪を立て、手首を折って後ろへ送り、低く前へ戻す"""
    q,air,pull=scoop(f); P=np.asarray(fr,float)+(np.asarray(to,float)-np.asarray(fr,float))*q; P=mx(P,s)+V(.010*G[s]*air,OFF,FB0[2]+lift*air-.0015*pull+.024*np.sin(pi*w)**2); k=lambda key,v:C.__setitem__(key+s,C[key+s]+(v-C[key+s])*w)
    k('fp',P); C['f_q'+s]=slerp(C['f_q'+s],E(-6*(1-q)+16*pull+58*air*(1-.4*q)+24*np.sin(pi*w)**2,-6*G[s]*pull),w); k('hp',-8+20*q-10*air); k('fcurl',16*pull+10*air); k('splay',9*pull); k('fclaw',claw*max(pull,.25)); k('elb',-4); return C
def stroke(C,u,runs,lift,sway,dip):
    """runs=[(前足, 始まり, [(1 回の秒数, いちばん前(横,前後), 手前(横,前後))])] の順にかく。1 回ごとに速さ・長さ・向きを変える。
    足を上げる前に、体重を支えるほうの前足へ移しきる。かくたびに胸が小さく沈む"""
    for s,a,L in runs:
        e=a+sum(T for T,*_ in L); m=ss(a-.46,a-.18,u)*(1-ss(e+.10,e+.40,u)); w=ss(a-.22,a,u)*(1-ss(e,e+.26,u))
        if m<=0: continue
        g=G[s]; f,pull,b,j=0.,0.,a,0
        while j<len(L)-1 and u>=b+L[j][0]: b+=L[j][0]; j+=1
        T,p0,p1=L[j]
        if u>=a: f=min((u-b)/T,.999); pull=scoop(f)[2] if u<e else 0.
        q1=L[j+1][1] if j<len(L)-1 else p0; fr=np.array(p0,float)+(np.array(q1,float)-np.array(p0,float))*(ss(.52,1,f)); add(C,che_p=(-sway*g*m,-.006*pull*w,-.012*m-dip*pull*w),pel_p=(-.45*sway*g*m,.004*pull*w,-.004*m),hd_p=(-.4*sway*g*m,.004*pull*w,-.010*m-.5*dip*pull*w)); rot(C,'che_q',1.5*pull*w,-3.*g*m,-3*g*m); C['clz'+('_r' if s=='_l' else '_l')]+=.012*m
        paw(C,s,f,(*fr,0),(*p1,0),lift,w)
    return C
def peer(C,x,y,z,p,yaw=0,roll=0,k=1.):
    """前足の先の砂をのぞき込む"""
    P=dict(C); mouth_to(C,(x,y+OFF,z),p,yaw,roll); reach_head(C,.02); return mix(P,C,k) if k<1 else C
def low(k=1.):
    """掘る・かけるときの立ち方：胸を下げ、肘を曲げて、顔を砂へ近づける"""
    C=std(); add(C,che_p=(0,.010*k,-.070*k),pel_p=(0,.006*k,-.018*k)); C['che_q']=E(15*k); C['pel_q']=E(3*k)
    for i,s in enumerate(S): C['bp'+s]=C['bp'+s]+V(0,-.046*k+.010*k*(i==1),0); C['clz'+s]=.016*k; C['elb'+s]=-6*k; C['wsk'+s]=V(6*k,0)
    return tail(C,np.array([-26,-52,-66,-66,-54,-34,-10,10.])+k*np.array([14,26,32,30,22,10,0,-4]),np.array([4,8,12,14,16,18,20,24.])*(1-.4*k))
DIG=4.60
@clip('Dig',DIG,True,prop='sand',ja='砂を掘る（匂いを確かめ、片方の前足で続けてかき、のぞき込んで、足を替える）',stiff=2.4)
def _(t):
    u=t*DIG; C=low(.84); n=nose(u,[(.12,3),(2.58,2),(4.16,2)]); f,r=(lambda x,y:(x,-.440+y)),(lambda x,y:(x,-.250+y)); stroke(C,u,[('_l',1.12,[(.37,f(.030,0),r(.040,.004)),(.31,f(.044,.018),r(.034,.024)),(.33,f(.022,.004),r(.046,-.012)),(.40,f(.036,-.006),r(.030,.010))]),('_r',3.06,[(.35,f(.034,.010),r(.044,-.004)),(.31,f(.020,.022),r(.032,.020)),(.39,f(.042,-.004),r(.036,.008))])],.034,.024,.006)
    g=tr(u,[(0,-.2),(.80,0),(1.10,1),(2.3,1),(2.9,-1),(4.0,-1),(DIG,-.2)]); d=max(tr(u,[(0,.6),(.14,1),(.62,1),(.92,0),(2.36,0),(2.60,1),(2.82,1),(3.04,0),(4.00,0),(4.20,1),(4.44,1),(DIG,.6)]),0.); peer(C,-.010*g+.004*sin(t*2+.1),-.446+.006*sin(t*2),.100-.018*d+.003*n,58,5*g+2*sin(t*3+.2),-3*g); C['eye']=V(-2*g,8)
    for s in S: C['wsk'+s]=C['wsk'+s]+V(7*n,5*n); C['blink'+s]=.12
    ears(C,l=V(3,6+22*bump(u,3.4,.45)+9*flick(u,1.8,.045)),r=V(3,6+22*bump(u,1.65,.5))); wag(C,2*t,5,.08,2); return breath(C,u,DIG/3,.7)
def squat(k=0.):
    """用を足す姿勢：後ろ足を腹の下へ寄せて開き、膝を脇腹の横へ上げ、尻を砂から少し浮かせる。前脚は立てたまま、尾の付け根を上げて後ろへ伸ばす。k:いきみ(0-1)"""
    C=std(); C['pel_p']=V(0,.050,.196-.005*k); C['pel_q']=E(-54-6*k); arc(C,58+13*k,0,0); hdrel(C,4+3*k,0,0,.5,(0,.004,-.016-.008*k))
    for i,s in enumerate(S): C['bp'+s]=V(.106*G[s],-.046-.016*i,HB0[2]); C['b_q'+s]=E(0,17*G[s]); lay(C,s,-46); C['knee'+s]=16; C['fp'+s]=mx(FB0,s)+V(-.006*G[s],.074-.020*i,0); C['hp'+s]=-5; C['wsk'+s]=V(-6,-1); C['clz'+s]=.006+.006*k; C['splay'+s]=4*k; C['splayh'+s]=5*k
    return tail(C,[6,18,20,8,-10,-20,-18,-8],[0,2,4,6,8,10,12,14])
TOI=9.
def toilet(u):
    """吸い込んで息を止め、腹を締めていきむ。背が丸まり、腹が引き上がる。ゆるめると同時に息を吐く。頭は止めたまま、ときどき素早く向きを変えて周りをうかがう"""
    k=tr(u,[(0,0),(.7,0),(1.3,1),(2.9,.92),(3.4,.15),(4.3,.1),(4.8,.85),(5.9,.8),(6.4,.2),(6.9,.65),(7.6,.5),(8.4,0),(TOI,0)]); C=squat(k); b=tr(u,[(0,.2),(.25,.15),(1.0,1.),(1.3,.85),(2.9,.8),(3.25,.05),(4.2,.95),(4.7,.82),(5.9,.78),(6.25,.05),(6.8,.75),(7.6,.65),(8.0,.05),(TOI,.2)]); C['br']=b; C['abd']=.9*k; add(C,che_p=(0,0,.0016*b))
    hy=tr(u,[(0,0),(1.75,0),(1.98,-13),(3.55,-12),(3.80,2),(5.3,3),(5.52,16),(7.05,15),(7.32,-2),(8.6,0),(TOI,0)]); hdrel(C,4+3*k+2*tr(u,[(3.5,0),(3.8,1),(5.2,1),(5.5,0)]),hy,-.1*hy,.5,(0,.004,-.016-.008*k)); C['eye']=V(*saccade(u,[(0,0,2),(1.68,-9,1),(1.95,-2,2),(3.48,8,2),(3.75,0,3),(5.22,9,0),(5.48,2,1),(6.98,-9,2),(7.28,0,2)])); q=np.sin(2*pi*8*u)*max(hold(u,a,a+.10,b-.16,b) for a,b in((1.25,1.95),(2.35,2.80),(4.85,5.65),(6.95,7.30)))      # いきみの強い間だけ、尾の先が途切れ途切れに小さく震える
    for s in S: C['blink'+s]=.14+.30*k; C['lidl'+s]=.25+.2*k; C['brow'+s]=-.2*k
    C['tail_e']=C['tail_e']+np.array([3,4,3,1,0,0,0,0])*k+q*np.array([0,.1,.2,.4,.6,.9,1.2,1.4]); C['tail_a'][4:]+=np.array([2,5,9,14])*tr(u,[(0,0),(2.6,0),(3.1,1),(3.9,-.4),(4.5,0),(6.1,0),(6.6,-.9),(7.4,.3),(8.0,0),(TOI,0)]); return ears(C,l=V(-4-3*k,16+4*k+30*tr(u,[(0,0),(1.5,0),(1.62,1),(2.6,1),(2.9,0),(TOI,0)]),7),r=V(-4-3*k,18+4*k+30*tr(u,[(0,0),(5.0,0),(5.12,1),(6.4,1),(6.7,0),(TOI,0)])+10*flick(u,3.9,.045),7))
@clip('Toilet',TOI,True,prop='sand',ja='用を足す（後ろ足を開いてしゃがみ、尾を上げて踏ん張る。息を止めていきみ、尾が細かく震える）',tailk=10.)
def _(t): return toilet(t*TOI if t<1 else 0.)
def between(u,wp,wc,hind,fore,ht,sway=(-.024,.046)):
    """立ち姿 → しゃがみ（区間が負なら戻り）。背の丸まりは各時刻の腰の向きと丸まりの量から作り、背骨の全体で等しく曲げる"""
    A,B=std(),toilet(0.); C=mix(A,B,wc); C['pel_p']=A['pel_p']+(B['pel_p']-A['pel_p'])*wp; C['pel_q']=slerp(A['pel_q'],B['pel_q'],wp); r=[P['che_p']-P['pel_p']-span(P['pel_q'],P['che_q']) for P in(A,B)]; C['che_q']=qmul(C['pel_q'],slerp(m2q(q2m(A['pel_q']).T@q2m(A['che_q'])),m2q(q2m(B['pel_q']).T@q2m(B['che_q'])),wp)); C['che_p']=C['pel_p']+span(C['pel_q'],C['che_q'])+r[0]+(r[1]-r[0])*wp; d=[q2m(P['che_q']).T@(P['hd_p']-P['che_p']) for P in(A,B)]; C['hd_p']=C['che_p']+q2m(C['che_q'])@(d[0]+(d[1]-d[0])*wp)
    for k in('tail_e','tail_a'): C[k]=A[k]+(B[k]-A[k])*ht
    for s in S:
        for key,q,win,lift,fold,ks,w in(('fp','f_q',fore[s],.030,50,('hp','elb','clz'),wc),('bp','b_q',hind[s],.046,-10,('mp','knee'),wp)):      # 後ろ足は、膝と飛節を一緒に曲げて運ぶ
            a,b=(abs(x) for x in win); P,Q=(A,B) if win[1]>0 else (B,A); C[key+s],C[q+s],air=steps(u,P[key+s],P[q+s],[(a,b,Q[key+s],Q[q+s],(0,0,lift))]); C[q+s]=qmul(C[q+s],E(fold*air))
            for k in ks: C[k+s]=A[k+s]+(B[k+s]-A[k+s])*w
    return hold_head(bear(C,u,[(abs(hind[s][0]),abs(hind[s][1]),k) for s,k in zip(S,sway)]+[(abs(fore[s][0]),abs(fore[s][1]),-.006*G[s]) for s in S]))
@clip('Toilet_Down',2.3,prop='sand',ja='後ろ足を片方ずつ腹の下へ踏み込んで開き、しゃがむ',stiff=2.4)
def _(t):
    u=t*2.3; C=between(u,tr(u,[(.26,0),(1.85,1)]),tr(u,[(.14,0),(1.70,1)]),{'_l':(.44,.66),'_r':(1.05,1.27)},{'_l':(1.46,1.68),'_r':(.76,.95)},tr(u,[(0,0),(1.1,1)]),(-.018,.043)); y=tr(u,[(1.40,0),(1.62,1),(1.92,1),(2.20,0)]); rot(C,'hd_q',5*bump(u,.6,.5),0,0); C['che_q']=qmul(E(0,7*y),C['che_q']); C['hd_q']=qmul(E(0,9*y),C['hd_q']); add(C,hd_p=(.008*y,0,0),pel_p=(0,0,-.006*bump(u,1.85,.25))); C['eye']=V(9*tr(u,[(1.30,0),(1.36,1),(1.60,.2),(1.86,-.6),(1.92,-.6),(2.18,0)]),5*bump(u,.4,.4)); breath(C,u,2.3,.6); return blinks(C,u,[.30,2.12],.85)
@clip('Toilet_Up',2.5,prop='sand',ja='尻を上げて立ち、尾をひと振りして、尻の後ろを気にする',stiff=2.4)
def _(t):
    u=t*2.5; C=between(u,1-tr(u,[(.06,0),(1.36,1)]),1-tr(u,[(.18,0),(1.44,1)]),{'_l':(-1.06,-1.28),'_r':(-.55,-.77)},{'_l':(-.82,-1.00),'_r':(-1.46,-1.66)},1-tr(u,[(.55,0),(1.7,1)]),(-.020,.044)); C['tail_a']=C['tail_a']+np.linspace(.2,1.2,8)*16*np.sin(2*pi*(u-.7)*3.2)*bump(u,1.0,.36); y=tr(u,[(1.24,0),(1.60,1),(2.02,1),(2.46,0)]); C['che_q']=qmul(E(0,18*y),C['che_q']); hd=follow_head(copyc(C),V(.040*y,-.010,-.023)); C['hd_p']=C['hd_p']+(hd['hd_p']-C['hd_p'])*y; C['hd_q']=qmul(E(0,42*y),qmul(C['hd_q'],E(13*y,0,-5*y))); C['eye']=V(14*tr(u,[(1.16,0),(1.22,1),(1.74,.5),(2.02,0)]),6*y); hold_head(C); breath(C,u,2.5,.7); C['br']+=.35*bump(u,.7,.5); return blinks(C,u,[.12,2.16],.85)
COV=6.20
@clip('Cover',COV,True,prop='sand',ja='砂をかける（まず匂いを確かめ、前足を外へ伸ばして、穴へ大きくかき寄せる。向きを変えてもう一度）',stiff=2.2)
def _(t):
    u=t*COV; C=low(.80); n=nose(u,[(.34,4),(3.02,3),(5.86,1)]); f,r=(lambda x,y:(x,y)),(lambda x,y:(x,-.300+y)); stroke(C,u,[('_l',1.62,[(.55,f(.135,-.462),r(.016,0)),(.48,f(.096,-.486),r(.030,.020))]),('_r',4.06,[(.52,f(.118,-.474),r(.022,.006)),(.46,f(.146,-.440),r(.008,-.010)),(.58,f(.080,-.490),r(.034,.022))])],.042,.028,.005)
    g=tr(u,[(0,-.3),(.35,0),(1.2,0),(1.6,1),(2.7,1),(3.1,0),(3.6,0),(4.0,-1),(5.6,-1),(COV,-.3)]); d=max(tr(u,[(0,.15),(.32,1),(.98,1),(1.44,0),(2.70,0),(3.05,1),(3.44,1),(3.92,0),(5.74,0),(COV,.15)]),0.); peer(C,.006*g*(1-d)+.007*sin(t*2+.1)*d,-.452-.006*d,.140-.054*d+.0035*n,50+7*d,6*g*(1-d)+3*sin(t*2+.3)*d,4*g*(1-d)); C['eye']=V(4*g*(1-d),8)
    for s in S: C['wsk'+s]=C['wsk'+s]+V(10*d+8*n,5*n); C['blink'+s]=.10
    ears(C,l=V(2,8+18*bump(u,4.7,.5)),r=V(2,8+20*bump(u,2.1,.5)+9*flick(u,.8,.045))); wag(C,2*t,7,.08,3); breath(C,u,COV/5,.7); C['br']+=.3*n; return C
