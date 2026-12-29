"""体の作りから見た検査（焼き込み済み npz と実メッシュで）。check_clips.py から呼ばれる。長さは実寸 mm、角度は度。
足滑りや床だけでは見つからなかった誤り（膝が腹の中へ入る、飛節が棒になる、背骨が 1 か所で折れる、前腕が頭を貫く、舌が空を舐める など）を数える。"""
import numpy as np
K=580.                                                               # 作業寸法 → 実寸 mm
SEAT=('Sit','Lie','Loaf','Purr','Yawn','Blink_Slow','Groom_Paw','Groom_Body','Wash_Face','Climb_Idle','Climb_Up','Climb_Down')       # 座る・伏せる・掴まる: 膝は体の外側に見える
GAIT=('Walk','Trot','Run','Sprint','Stalk'); LICK=('Groom_Paw','Groom_Body','Groom_Leg','Wash_Face')
def ang(a,b,c): u=a-b; v=c-b; return np.degrees(np.arccos(np.clip((u*v).sum(-1)/np.linalg.norm(u,axis=-1)/np.linalg.norm(v,axis=-1),-1,1)))
def ypr(M): return np.degrees(np.arctan2(-M[...,0,1],M[...,1,1])),np.degrees(np.arcsin(np.clip(M[...,2,1],-1,1))),np.degrees(np.arctan2(-M[...,2,0],M[...,2,2]))
_S={}
def _skin(path,H):
    """皮膚の頂点・法線・頭の頂点"""
    if path not in _S:
        m=np.load(path); v,tri,W=m['v'].astype(float),m['tri'],m['W'].astype(float); nm=[str(x) for x in m['names']]; n=np.cross(v[tri[:,1]]-v[tri[:,0]],v[tri[:,2]]-v[tri[:,0]]); o=np.stack([np.bincount(tri.ravel(),np.repeat(n[:,c],3),len(v)) for c in range(3)],1); o/=np.maximum(np.linalg.norm(o,axis=1,keepdims=True),1e-12); w=lambda f:W[:,[i for i,k in enumerate(nm) if f(k)]].sum(1)
        hd=(W[:,nm.index('head')]>.8)&(m['zone']==0); face=w(lambda k:k.startswith(('head','jaw','tongue','lip','lid','eye','ear','brow','whisker')))>.05; _S[path]=dict(v=v,n=o,W=W,nm=nm,hv=v[hd][::3]-H['head'],hn=o[hd][::3],body=np.nonzero(~face&(m['zone']==0))[0])
    return _S[path]
def measure(nm,d,H,T,PAR,skin):
    names=[str(x) for x in d['names']]; ix={k:i for i,k in enumerate(names)}; P,R=d['P'].astype(float),d['R'].astype(float); n=len(P); o={}; X=lambda k:P[:,ix[k]]; rel=lambda a,b:np.einsum('nji,njk->nik',R[:,ix[a]],R[:,ix[b]])
    # 背骨: 1 関節の横曲げ・縦曲げの最大。首: 1 関節の折れの最大
    ch=['pelvis','spine_01','spine_02','spine_03','chest']; Y=np.array([ypr(rel(a,b))[:2] for a,b in zip(ch,ch[1:])]); y,p=np.abs(Y[:,0]),np.abs(Y[:,1]); o['spine_side']=round(float(y.max()),1); o['spine_nod']=round(float(p.max()),1); o['spine_at']=f"{ch[1+int((y if y.max()>p.max() else p).max(1).argmax())]} f{int((y if y.max()>p.max() else p).max(0).argmax())}"
    nk=['chest','neck_01','neck_02','head']; N=np.array([np.degrees(np.arccos(np.clip((np.trace(rel(a,b),axis1=1,axis2=2)-1)/2,-1,1))) for a,b in zip(nk,nk[1:])]); o['neck']=round(float(N.max()),1); o['neck_at']=f'{nk[1+int(N.max(1).argmax())]} f{int(N.max(0).argmax())}'
    kn=[];wr=[];hk=[]
    for s,g in(('_l',1),('_r',-1)):
        q=lambda k:np.einsum('nji,nj->ni',R[:,ix['pelvis']],X(k+s)-X('pelvis'))[:,0]*g; kn.append((q('calf')-q('thigh'))*K); wr.append(ang(X('forearm'+s),X('hand'+s),(X('finger_02'+s)+X('finger_03'+s))/2)); a,b=ang(X('thigh'+s),X('calf'+s),X('foot'+s)),ang(X('calf'+s),X('foot'+s),X('toes'+s)); hk.append((a,b))
    o['knee_out']=round(float(min(k.min() for k in kn)),1); o['wrist_min']=round(float(min(w.min() for w in wr)),1); o['wrist_at']=int(np.minimum(*wr).argmin())
    pl=d['plant']*K; fz=np.array([T['hand_l'][2]]*2+[T['foot_l'][2]]*2)*K
    if nm.startswith(GAIT) and nm not in('Run_Jump','Run_Stop'):           # 遊脚で膝が最も曲がるコマの飛節と、膝と飛節の動きのそろい方
        r=[]; c=[]
        for j,(a,b) in enumerate(hk):
            sw=pl[:,2+j,2]>fz[2+j]+4
            if sw.sum()>4: i=np.nonzero(sw)[0]; r.append(float(b[i[a[i].argmin()]])); c.append(float(np.corrcoef(a[i],b[i])[0,1]))
        if r: o['hock_swing']=round(max(r),0); o['hock_corr']=round(min(c),2)
    if nm in('Walk','Trot','Stalk'):                                       # 接地している足の、左右の間隔
        w=[np.mean([abs(pl[pl[:,j,2]<fz[j]+1,j,0]).mean() for j in(a,a+1)])*2 for a in(0,2)]; o['track_f'],o['track_h']=round(float(w[0]),0),round(float(w[1]),0)
    # 瞬き: 上まぶたが 6 割より閉じて、また開いた回数
    b=[]
    for s in('_l','_r'): M=rel('head','lid_up'+s); b.append(np.degrees(np.arccos(np.clip((np.trace(M,axis1=1,axis2=2)-1)/2,-1,1)))/54)
    b=np.minimum(*b); c=0; shut=False
    for x in b:
        if x>.62 and not shut: shut=True; c+=1
        if x<.40: shut=False
    o['blinks']=c; o['blink_per_min']=round(c/((n-1)/3600),1) if d['loop'] and b.mean()<.55 else None
    if nm in LICK+('Scratch_Ear',):
        S=_skin(skin,H); fr=range(0,n,3); best=(0.,0)
        for s in('_l','_r'):                                             # 前腕の骨が頭の表面からどれだけ内側へ入るか
            for i in fr:
                e,w=X('forearm'+s)[i],X('hand'+s)[i]; t=np.linspace(0,1,13)[:,None]; q=((e*(1-t)+w*t)-X('head')[i])@R[i,ix['head']]; D=np.linalg.norm(q[:,None]-S['hv'][None],axis=2); j=D.argmin(1); l=D[np.arange(len(q)),j]; inn=((q-S['hv'][j])*S['hn'][j]).sum(1)<0; z=float((l*inn).max()*K); best=max(best,(z,i))
        o['arm_in_head']=round(best[0],1); o['arm_at']=best[1]
        if nm in LICK:                                                   # 舌を出しているときの、舌先から体の皮膚まで
            tip=X('tongue_03')+np.einsum('nij,j->ni',R[:,ix['tongue_03']],T['tongue_03']-H['tongue_03']); base=np.linalg.norm(np.einsum('nji,nj->ni',R[:,ix['jaw']],X('tongue_01')-X('jaw'))-(H['tongue_01']-H['jaw']),axis=1); F=np.nonzero(base>.012)[0][::4]; g=[]; v=S['v'][S['body']]; W=S['W'][S['body']]; cols=[(k,ix[S['nm'][k]]) for k in range(W.shape[1]) if S['nm'][k] in ix and W[:,k].any()]
            for i in F:
                x=np.zeros_like(v)
                for k,j in cols: w=W[:,k]; u=np.nonzero(w)[0]; x[u]+=w[u,None]*((v[u]-H[S['nm'][k]])@R[i,j].T+P[i,j])
                g.append(float(np.linalg.norm(x-tip[i],axis=1).min()*K))
            if g: o['lick_gap']=round(float(np.median(g)),1); o['lick_max']=round(max(g),1)
    return o
def judge(nm,o):
    f=[]
    if o['spine_side']>20.5: f.append(f"背骨の横折れ{o['spine_side']:.0f}")
    if o['spine_nod']>32: f.append(f"背骨の縦折れ{o['spine_nod']:.0f}")
    if o['neck']>(76 if nm.startswith('Curl') else 70): f.append(f"首の折れ{o['neck']:.0f}")      # 丸まって眠るときだけは、鼻先を腹へ深く入れる
    if nm in SEAT and o['knee_out']<0: f.append(f"膝が内{o['knee_out']:.0f}mm")
    if nm!='Loaf' and not nm.startswith(('Loaf_','Curl','Range')) and o['wrist_min']<25: f.append(f"手首{o['wrist_min']:.0f}")
    if o.get('hock_swing',0)>130: f.append(f"飛節が棒{o['hock_swing']:.0f}")
    if o.get('track_h',0)>o.get('track_f',0)+1: f.append(f"後足の幅{o['track_h']:.0f}>{o['track_f']:.0f}")
    if (o['blink_per_min'] or 0)>8.5: f.append(f"瞬き{o['blink_per_min']:.0f}回/分")
    if o.get('arm_in_head',0)>3: f.append(f"前腕が頭へ{o['arm_in_head']:.0f}mm")
    if o.get('lick_max',0)>9: f.append(f"舌が離れる{o['lick_max']:.0f}mm")
    return f
