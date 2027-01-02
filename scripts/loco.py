"""移動エンジン：足を地面に固定したまま、歩き・小走り・走りを速度で切り替え、旋回・発進・停止を連続的に作る。"""
import numpy as np; from catpose import *
sin=lambda x:np.sin(2*np.pi*x); cos=lambda x:np.cos(2*np.pi*x)
def ss(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
def bump(x,c,w): u=np.clip(1-abs(x-c)/w,0,1); return u*u*(3-2*u)        # c を中心とする山
STAG={'fp_l':-.016,'fp_r':.014,'bp_l':.020,'bp_r':-.026}
TAILG=np.array([-24,-44,-54,-46,-26,-2,18,32.])                            # 歩くときの尾の基準。立ち止まると std() の力の抜けた S 字に戻る
FBK=.060                                                             # 立ち姿で前足を静止姿勢より後ろへ引く量
# 進むときに足を正中へ寄せる量（前・後, 作業寸法）。猫は後足の幅のほうが狭い（実測の平均 前3.5cm・後2.6cm）。遊脚は BOW だけ外を回って、支えている脚とすれ違う
NARF=dict(w=.027,t=.027,g=.021,s=.021); NARB=dict(w=.054,t=.054,g=.036,s=.036); BOW=.010
# 後足の遊脚のかかと（度。+で上がる, u=遊脚の進み）。膝が曲がるあいだ飛節も一緒に曲げて「く」の字にたたみ、着く前にそろって伸ばす
HEEL_U=np.array([0,.06,.12,.18,.24,.30,.36,.42,.48,.54,.60,.66,.72,.80,.90,1.]); HEEL=dict(w=(34,41,43,42,34,23,14,4,-5,-13,-18,-21,-24,-21,-16,-13),t=(37,42,44,44,35,24,15,6,-4,-12,-21,-27,-27,-20,-16,-13),g=(41,47,51,50,42,32,22,12,0,-11,-23,-27,-27,-23,-17,-13),s=(43,48,52,50,42,32,22,12,0,-11,-23,-27,-27,-23,-17,-13))
def heelswing(u,W): u=float(np.clip(u,0,1)); return sum(W[k]*_pch(u,HEEL[k]) for k in W if W[k]>0)
def _pch(x,y):
    """折れ線の表を滑らかに（単調な 3 次）読む"""
    X,Y=HEEL_U,np.asarray(y,float); i=int(np.clip(np.searchsorted(X,x)-1,0,len(X)-2)); h=np.diff(X); d=np.diff(Y)/h; m=np.r_[d[0],[0. if a*b<=0 else 2*a*b/(a+b) for a,b in zip(d,d[1:])],d[-1]]; t=(x-X[i])/h[i]; return float((2*t**3-3*t**2+1)*Y[i]+(t**3-2*t**2+t)*h[i]*m[i]+(-2*t**3+3*t**2)*Y[i+1]+(t**3-t**2)*h[i]*m[i+1])
def std():
    """自然な立ち姿：足は前後にずれ、体重は少し片側に。前腕が立つよう、前足は肩の真下より少し前まで引く"""
    C=stand(); C['pel_p']=C['pel_p']+V(-.004,.0,-.016); C['che_p']=C['che_p']+V(.003,.004,-.016); C['pel_q']=E(1,-2,1.2); C['che_q']=E(2,1.5,-1.)
    for s in S: C['fp'+s]=C['fp'+s]+V(-.005*G[s],STAG['fp'+s]+FBK,0); C['bp'+s]=C['bp'+s]+V(-.004*G[s],STAG['bp'+s],0); C['mp'+s]=-7 if s=='_r' else 3; C['hp'+s]=-3
    follow_head(C,(0,-.010,-.023)); C['hd_q']=E(2,0,0); C['tail_e']=np.array([-26,-52,-66,-66,-54,-34,-10,10.]); C['tail_a']=np.array([4,8,12,14,16,18,20,24.]); return C
# 歩容の目標値（実寸, 体高25cm の猫）: 歩き .44m/s 歩幅.33m 周期.75s 接地62% ／ 小走り .92m/s .40m .43s 44% ／ 走り 3.0m/s 1.0m .33s 22%（宙 12+28%）／ 疾走 4.7m/s 1.33m .28s 17%（宙 19+33%）
# 足の順番: 歩き=左後→左前→右後→右前（四拍子の側対順）, 小走り=対角, 走り・疾走=左後→右後→(伸びて宙)→右前→左前→(縮んで宙)
GAITS='wtgs'; OFF=dict(w=(0,.5,.23,.73),t=(0,.5,.52,1.02),g=(0,.085,.505,.42),s=(0,.07,.50,.43)); DUTY=dict(w=.62,t=.44,g=.22,s=.17)
HF=dict(w=.046,t=.062,g=.098,s=.110); HB=dict(w=.044,t=.056,g=.074,s=.084); FOLD=dict(w=62,t=70,g=88,s=94); PUSH=dict(w=30,t=32,g=36,s=38)      # 足の上がり（前・後）, 手首の折れ, かかとの上がり
AMP=dict(w=.176,t=.152,g=.190,s=.195); PER=dict(w=45/60,t=26/60,g=20/60,s=17/60); SPD={k:2*AMP[k]/DUTY[k]/PER[k] for k in GAITS}      # 接地の半振幅, 1周期(秒), 速度(作業寸法 m/s)
YF=dict(w=.046,t=.040,g=.040,s=.038); YB=dict(w=-.010,t=-.010,g=-.038,s=-.034)                                                       # 接地の中心のずれ（前後）
LIMB=(('bp','_l'),('bp','_r'),('fp','_l'),('fp','_r'))
def weights(v): t=float(ss(1.0,1.45,v)); g=float(ss(2.5,3.9,v)); r=float(ss(5.6,7.6,v)); return dict(w=1-t,t=t*(1-g),g=t*g*(1-r),s=t*g*r)
def period(v): return float(np.interp(v,[0,.3,.5,SPD['w'],1.2,SPD['t'],2.6,3.6,SPD['g'],SPD['s']],[1.15,1.08,.95,PER['w'],.57,PER['t'],.385,.36,PER['g'],PER['s']]))
def scapula(f,du):
    """肩甲骨の上下（-1〜1）: 体重が乗ると背の線より浮き、脚を振る間は沈んで前へ滑る"""
    return float(np.sin(np.pi*(f/du)**.8)) if f<du else float(-.6*np.sin(np.pi*(f-du)/(1-du)))
SCAP=dict(w=.023,t=.016,g=.012,s=.012)
def pick(tab,W): return sum(W[k]*np.asarray(tab[k],float) for k in GAITS)
def trunk(phi,kap,mid,yaw=0,roll=0,lat=0,split=.56):
    """胴の傾き phi(+で前下がり)・丸まり kap(+で背が丸い)・横曲げ lat から、骨盤と胸の (位置のずれ, 角度) を作る。背骨は一様な弧になる"""
    C=stand(); C['pel_p']=C['pel_p']*0; C['pel_q']=E(phi-kap*split,yaw-lat*.5,roll); arc(C,kap,lat,0); m=(C['pel_p']+C['che_p'])/2; m0=(H['pelvis']+H['chest'])/2; p=C['pel_p']-m+m0+mid; c=C['che_p']-m+m0+mid
    return p-H['pelvis'],V(phi-kap*split,yaw-lat*.5,roll),c-H['chest'],V(phi+kap*(1-split),yaw+lat*.5,0)
def headpos(cp,cq,Rc,off,z0,yaw=0,keep=.78):
    """頭の位置：前後左右は胸に付いて行き、高さは keep の割合で一定に保つ（頭が揺れない）。首の届く範囲に収める"""
    R=Rc@Rz(yaw); q=cp+slerp_R(cq,Rc,.45)@HOFF; h=q+R@V(off[0],off[1],0); h[2]=(z0+off[2])*keep+(q[2]+off[2]*.4)*(1-keep); n0=cp+q2m(cq)@(H['neck_01']-H['chest']); d=h-n0; l=np.linalg.norm(d); return h if l<NECK.L*.95 else n0+d*(NECK.L*.95/l)
def slerp_R(cq,Rc,w): return q2m(slerp(m2q(Rc),cq,w))
def layer(ph,k):
    """歩様ごとの体幹の揺れ: (腰の位置,腰の角度,胸の位置,胸の角度,頭の位置[静止時から],頭の角度,尾の仰角,耳)。
    歩きは振り子（片脚で立つ瞬間に最も高い）、小走りはばね（接地の中ほどで最も低い）、走りは背骨の屈伸で前後の脚の届く幅をかせぐ"""
    if k=='w':
        return (V(.0095*sin(ph-.07),.004*cos(2*ph-.1),-.014+.0062*cos(2*ph-.62)),V(1.8*sin(2*ph-.05),-7.5*cos(ph-.02),5.2*cos(ph-.80)),V(.0090*sin(ph-.30),.007+.004*cos(2*ph-.5),-.017+.0062*cos(2*ph-1.08)),V(1.5+2.0*sin(2*ph-.5),-6.2*cos(ph-.23),4.4*cos(ph-.05)),
            V(.004*sin(ph-.34),-.016,-.030+.002*cos(2*ph-1.2)),V(5+1.3*sin(2*ph-.40),1.4*sin(ph-.25),.8*cos(ph-.1)),V(20,18,14,14,18,18,14,8)+3*sin(2*ph-.10*np.arange(8)-.2),V(2,3,0))
    if k=='t':
        return (V(.003*sin(ph-.07),0,-.022+.0095*cos(2*ph-.96)),V(2+1.2*sin(2*ph),-6.4*cos(ph-.02),3.2*cos(ph-.75)),V(-.003*sin(ph-.05),.004,-.024+.0100*cos(2*ph-1.00)),V(1+1.6*sin(2*ph-.3),-5.4*cos(ph-.52),3.2*cos(ph-.25)),
            V(0,-.016,-.036),V(4+1.2*sin(2*ph-.45),0,0),V(30,32,28,24,20,12,4,-2)+4*sin(2*ph-.11*np.arange(8)-.25),V(4,2,0))
    f=k=='s'; phi=(-6.5 if f else -5.)*cos(ph-.27)+1.0; kap=(15 if f else 14)+(42 if f else 37)*cos(ph-.945); z=(-.050 if f else -.040)+.0080*cos(2*(ph-(.335 if f else .36)))+.0060*cos(ph-.85)
    pp,pq,cp,cq=trunk(phi,kap,V(0,-.004-.014*cos(ph-.95),z),yaw=-3*cos(ph-.05),roll=2.5*sin(ph-.05),lat=3.*sin(ph-.1))
    return (pp,pq,cp,cq,V(0,-.020 if f else -.014,-.078 if f else -.062),V(7+3.5*cos(ph-.62),0,0),V(32-9*cos(ph-.90),42-10*cos(ph-.96),44-9*cos(ph-1.02),36-5*cos(ph-1.08),22,8,-6,-16),V(-16,-18,10) if f else V(-12,-14,8))
def swing(u,h,fold,push,du,g):
    """遊脚 u:0-1 → (進み具合, 高さ, 足首の角度, かかと)。離れるときは真上へ。遅い歩様は床に対して止まってから置き、
    速い歩様(g→1)は体から見て行き過ぎない（少し引き戻しながら着く）"""
    r=1/du; m=min(r*(1-du),2.2); t=u; yb=(2*t**3-3*t**2+1)*.5+(t**3-2*t**2+t)*m+(-2*t**3+3*t**2)*-.5+(t**3-t**2)*m*.42      # 体から見た位置（振幅2Aを1とする）
    sg=(.5+r*(1-du)*u-yb)/r; s=float(ss(.03,.93,u))*(1-g)+sg*g; z=h*float(ss(0,.40,u)*(1-ss(.40,1.+.12*g,u)))**.9; z-=h*float(1-ss(.40,1.+.12*g,1.))**.9*u*u*u; pit=fold*float(ss(0,.36,u)*(1-ss(.36,.90,u)))-8*bump(u,.80,.20); return s,max(z,0),pit,push*(1-ss(0,.45,u))-11*ss(.62,1,u)
class Path:
    """速度 v(t) と旋回 yaw(t) の列から足元の軌道を作る（猫は -Y 向きが yaw=0）"""
    def __init__(s,v,yaw,dt,p0=(0,0,0)):
        s.dt=dt; s.v=np.asarray(v,float); s.yaw=np.asarray(yaw,float); d=np.stack([np.sin(np.radians(s.yaw)),-np.cos(np.radians(s.yaw))],1)*s.v[:,None]*dt; s.p=np.asarray(p0,float)[:2]+np.concatenate([[[0,0]],np.cumsum(d[:-1],0)])
    def at(s,t):
        i=t/s.dt; n=len(s.v)-1; j=int(np.clip(np.floor(i),0,n)); k=min(j+1,n); a=np.clip(i-j,0,1); p=s.p[j]*(1-a)+s.p[k]*a
        if i>n: p=s.p[n]+(s.p[n]-s.p[n-1])*(i-n); 
        return p,s.yaw[j]*(1-a)+s.yaw[k]*a,s.v[j]*(1-a)+s.v[k]*a
def inertia(v,dt,f=1.7,z=.42):
    """加速の遅れ：ばねでつながれた胴が、出だしで後ろに残り、止まるときに前へ流れて揺り戻す（静的には加速度そのもの）"""
    a=np.gradient(v,dt) if len(v)>1 else v*0; w=2*np.pi*f; y=u=0.; out=[]
    for x in a: u+=dt*(w*w*(x-y)-2*z*w*u); y+=dt*u; out.append(y)
    return np.array(out)
def run(path,ground=lambda x,y:0.,track=1.,low=0.,ph0=.0,arch=0.,look=None,tailup=None,head_low=0.,T_=None,duty=None,steady=False,weigh=weights,calm=1.,offs=None):
    """path に沿って歩く。track:左右の足幅の倍率, low:姿勢の低さ(m, 時刻の関数でもよい), calm:胴の揺れの倍率, offs:足の順番（省くと歩容の表）。戻り値=制御値の列（世界座標, root つき）"""
    dt=path.dt; n=len(path.v); Ph=ph0; feet={}; base=std(); out=[]; ac=inertia(path.v,dt); lowf=low if callable(low) else lambda t:low
    def neutral(k,s,t):
        p,y,vv=path.at(t); b=base[k+s].copy(); w_=min(1,vv/.26); b=V(b[0]*(1-(1-track)*w_)-float(pick(NARF if k=='fp' else NARB,weigh(vv)))*G[s]*w_*(track==1.),b[1]-(STAG[k+s]+(FBK if k=='fp' else 0))*w_+float(pick(YF if k=='fp' else YB,weigh(vv)))*w_,b[2]); q=Rz(y)@b; x=V(p[0]+q[0],p[1]+q[1],0); x[2]=ground(x[0],x[1])+b[2]; return x,y
    for k,s in LIMB: x,y=neutral(k,s,0); feet[k+s]=dict(p=x,yaw=y,st=True,p0=x,y0=y,u=0.,lu=0.)
    for i in range(n):
        t=i*dt; p,yaw,v=path.at(t); low=float(lowf(t)); W=weigh(v); du=duty(v) if callable(duty) else duty or float(pick(DUTY,W)); Tm=T_ or min(period(v),.385/max(v*du,.05)); off=pick(OFF,W) if offs is None else np.asarray(offs,float); turn=(path.at(t+.15)[1]-path.at(t-.15)[1])/.3; mv=float(ss(.0,.22,max(v,abs(turn)*.0035))); act=mv>.02; acc=float(ac[i]); lean=np.degrees(np.arctan(v*np.radians(turn)*.58/9.8)); tight=1-.35*np.tanh(max(-acc,0)*.15)-.3*min(abs(lean)/20,1)      # 内側に倒れる・つんのめるときは足の上がりを抑える
        far=any(np.linalg.norm(neutral(k_,s_,t+.2)[0]-feet[k_+s_]['p'])>.012 for k_,s_ in LIMB); Ph+=dt/Tm*(1. if act or far or any(not f['st'] for f in feet.values()) else 0); C={k:(x.copy() if isinstance(x,np.ndarray) else x) for k,x in base.items()}
        for j,(k,s) in enumerate(LIMB):
            f=feet[k+s]; ph=(Ph-off[j])%1; fr=k=='fp'; hh=float(pick(HF if fr else HB,W))*(1-.25*(low>.03))*(tight if fr else 1); fold=float(pick(FOLD,W)); push=float(pick(PUSH,W))*mv
            bk=(Rz(-yaw)@(f['p']-neutral(k,s,t)[0]))[1] if f['st'] else 0.
            if f['st'] and not steady and f.get('last',9)>.05 and v>.3 and bk>float(pick(AMP,W))+.020: ph=du+1e-3                  # 足が置き去りになる前に離す
            if f['st'] and ph>=du and ph<du+.5*(1-du):
                tgt,ty=neutral(k,s,t+(1-(ph-du)/(1-du))*(1-du)*Tm+du*Tm/2)
                if np.linalg.norm(tgt-f['p'])>.012 or abs(ty-f['yaw'])>4: f.update(st=False,tg=None,p0=f['p'].copy(),y0=f['yaw'],u=0.,sd=(1-du)*Tm*(1-(ph-du)/(1-du)*.8))
            if not f['st']:
                f['u']=min(1.,f['u']+dt/max(f['sd'],.05)); u=f['u']; tgt,ty=neutral(k,s,t+(1-u)*f['sd']+du*Tm/2); g_=f.get('tg'); w_=1. if g_ is None else .30*(1-float(ss(.55,.80,u))); tgt=tgt if g_ is None else g_[0]+(tgt-g_[0])*w_; ty=ty if g_ is None else g_[1]+(ty-g_[1])*w_; f['tg']=(tgt,ty); sc=min(1,np.linalg.norm(tgt-f['p0'])/.10+.25); q,z,pit,heel=swing(np.clip(u,0,1),hh*sc,fold*sc,push,du,.35*W['t']+W['g']+W['s'])
                f['p']=f['p0']+(tgt-f['p0'])*q; nb=neutral(k,s,t)[0]; rl=Rz(-yaw)@(f['p']-nb); m0=.165; rl[1]=rl[1] if -rl[1]<m0 else -(m0+.035*(1-np.exp(-(-rl[1]-m0)/.035))); f['p']=nb+Rz(yaw)@rl; f['yaw']=f['y0']+(ty-f['y0'])*q; pos=f['p']+V(0,0,z)+Rz(yaw)@V(G[s]*BOW*np.sin(np.pi*u)*(track==1.)*mv,0,0); pq=pit
                if not fr: heel=heel+(heelswing(u,W)*mv/1.15-heel)*sc
                if u>=1: f['st']=True; pos=f['p'].copy(); pq=0.; heel=-11*mv
                f['last']=0.; load=-.6*np.sin(np.pi*np.clip(u,0,1))
            else:
                # 走りでは、足が後ろへ残ったぶんだけ早めにかかと・手首を上げる（膝・肘が一気に伸びきるのを防ぐ）
                u=ph/du if ph<du else 1.; pos=f['p']; pq=0.; heel=(-11*(1-ss(0,.35,u))+push*ss(.55,1,u))*mv if act and ph<du else 0.; heel=heel+(W['g']+W['s'])*(not steady)*max(0.,-11+(push+11)*float(ss(.25,.95,bk/float(pick(AMP,W))))-heel); f['last']=f.get('last',0)+dt; load=np.sin(np.pi*np.clip(u,0,1)**.8)
            f['h']=heel if f.get('h') is None else f['h']+(heel-f['h'])*(.42+.40*float(ss(2.5,4.5,v))); heel=f['h']
            C[k+s]=pos; C[('f_q' if fr else 'b_q')+s]=E(pq if fr else 0,f['yaw'])
            if fr: C['hp'+s]=heel*.9+base['hp'+s]*(1-mv); C['fcurl'+s]=.25*pq; C['clz'+s]=(float(pick(SCAP,W))*load+.003)*mv; C['elb'+s]=low*100
            else: C['mp'+s]=heel*1.15+base['mp'+s]*(1-mv)-low*230; C['tcu'+s]=.28*pq; C['knee'+s]=low*50
        lay={k:layer(Ph,k) for k in GAITS if W[k]>0}; L=[sum(W[k]*lay[k][b] for k in lay) for b in range(8)]
        if calm!=1.: L[0]=L[0]*[calm,1,1]; L[2]=L[2]*[calm,1,1]; L[1]=L[1]*[1,calm,calm]; L[3]=L[3]*[1,calm,calm]
        yp,yc,yh=path.at(t-.09)[1],path.at(t+.13)[1],path.at(t+.34)[1]; surge=V(0,.032*np.tanh(acc*.20),0); squat=.034*np.tanh(max(-acc,0)*.12); pitch=-5*np.tanh(acc*.22) if acc>0 else -np.degrees(np.arctan(squat/.34))      # 急に止まるときは尻が沈み、胴はそのぶん前上がりになる（前下がりにすると背骨が段になって折れる）
        R=Rz(yaw); g0=.5*sum(ground(*feet[k][ 'p'][:2]) for k in('bp_l','bp_r')); g1=.5*sum(ground(*feet[k]['p'][:2]) for k in('fp_l','fp_r')); o=V(p[0],p[1],0); Rp,Rc=Rz(yp),Rz(yc)
        sup=lambda ks:np.mean([(R.T@(feet[k]['p']-o))[0] for k in ks if feet[k]['st']] or [0]); sx=.10*mv
        C['pel_p']=o+R@V(0,0,0)+Rp@(base['pel_p']+L[0]*mv+V(sup(('bp_l','bp_r'))*sx,0,-low*.95-squat)+surge)+V(0,0,g0); C['che_p']=o+Rc@(base['che_p']*[1,1,1]+L[2]*mv+V(sup(('fp_l','fp_r'))*sx,.006*abs(yc-yp)*.05,-low)+surge)+V(0,0,g1)
        C['pel_q']=m2q(Rp@Ry(lean)@q2m(slerp(base['pel_q'],E(),mv))@Rz(L[1][1]*mv)@Rx((L[1][0]+pitch+arch)*mv)@Ry(L[1][2]*mv)); C['che_q']=m2q(Rc@Ry(lean)@q2m(slerp(base['che_q'],E(),mv))@Rz(L[3][1]*mv)@Rx((L[3][0]+pitch*.6-arch)*mv)@Ry(L[3][2]*mv))
        hy=np.clip(yh-yc,-55,55)*.8; lk=look(t) if look else (0,0); hb=C['che_p']+Rz(yc+hy*.25)@(base['hd_p']-base['che_p']); hs=headpos(C['che_p'],C['che_q'],Rc,L[4],H['head'][2]+g1-low*.92,hy*.25); C['hd_p']=hb*(1-mv)+hs*mv+Rz(yc)@V(0,-.60*head_low,-head_low); C['hd_q']=E((2*(1-mv)+L[5][0]*mv)+lk[0],yc+hy+lk[1]+L[5][1]*mv,L[5][2]*mv-.35*lean+hy*-.08); hold_head(C)
        te=base['tail_e']*(1-mv)+(TAILG+L[6])*mv
        if tailup is not None: te=te*(1-tailup(t)[0])+np.asarray(tailup(t)[1],float)*tailup(t)[0]
        C['tail_e']=te; C['tail_a']=base['tail_a']*(1-mv)-np.linspace(.2,1.,8)*np.clip(turn*.10,-26,26)+np.linspace(.3,1,8)*7*sin(Ph-.1)*mv*(W['w']+.6*W['t']); C['tail_q']=E(0,path.at(t-.18)[1]); 
        for s in S: C['ear'+s]=L[7]*mv
        C['root_p']=V(p[0],p[1],0); C['root_q']=E(0,yaw); C['_ph']=Ph; out.append(C)
    return out
def local(C,p,yaw):
    """世界座標の制御値を root 基準へ戻す（その場ループ用）"""
    D=xform({k:v for k,v in C.items() if k[0]!='_'},Rz(-yaw),-(Rz(-yaw)@V(p[0],p[1],0))); D['root_p']=V(0,0,0); D['root_q']=E(); return D
def place(C,p,yaw,z=0.):
    """root 基準の制御値を世界の (p,yaw,z) に置く"""
    R=Rz(yaw); o=V(p[0],p[1],z); D=xform({k:v for k,v in C.items() if k[0]!='_'},R,o); D['root_p']=o+R@C['root_p']; D['root_q']=m2q(R@q2m(C['root_q'])); return D
