"""クリップの数値検査（焼き込み済み npz と実メッシュで）。 python qa/check_clips.py [--proxy] [--dir build/clips] [名前...]
体の作りから見た検査は check_anatomy.py。項目: 接地中の足滑り(mm/コマの最大と、1接地あたりの総ずれ)、床へのめり込み(メッシュの最低点)、ループのつながり(位置・速さの差)、関節の可動域超過、急な動き(躍度の突出)。結果は qa/clip_report.json。"""
import sys,os,json,numpy as np; HERE=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,HERE); import check_anatomy as AN; B=os.path.join(HERE,'..','build'); av=sys.argv[1:]; PX='proxy_' if '--proxy' in av or not os.path.exists(os.path.join(B,'skin.npz')) else ''
if '--dir' in av: D=av[av.index('--dir')+1]; BD=os.path.dirname(os.path.abspath(D)); PX='proxy_' if os.path.basename(os.path.abspath(D)).startswith('proxy_') else ''
else: BD=B; D=os.path.join(B,PX+'clips')
SK=json.load(open(os.path.join(BD,PX+'skeleton.json'))); 
# 関節の角度の限界（度・伸びきり180）。ネコの整形外科の計測値の目安（肩32-163, 肘22-163, 股33-164, 膝24-168, 飛節22-167）に、骨の軸と皮膚上の計測点の違いとして 4〜9 度の余裕を足したもの
LIM=dict(elbow=(18,170),knee=(18,174),hock=(16,175),shoulder=(24,170),hip=(24,172))
FLOOR=('','bowl','water','sand','rub','rubR')                                 # 床に立ったままの動き（壁や縁に掴まる物は、滑りと床を見ない）
def ang(a,b,c): u=a-b; v=c-b; return np.degrees(np.arccos(np.clip((u*v).sum(-1)/np.linalg.norm(u,axis=-1)/np.linalg.norm(v,axis=-1),-1,1)))
def run(nm):
    d=np.load(os.path.join(D,nm+'.npz')); names=[str(x) for x in d['names']]; P=d['P'].astype(float); R=d['R'].astype(float); n=len(P); ix={k:i for i,k in enumerate(names)}; loop=bool(d['loop']); H={k:np.array(v[1]) for k,v in SK.items()}; T={k:np.array(v[2]) for k,v in SK.items()}; out=dict(name=nm,frames=n-1,sec=round((n-1)/60,2),loop=loop,extra=bool(d['extra']),ja=str(d['ja'])); er=json.loads(str(d['err']))
    pl=d['plant']; vg=float(d['speed'])/60; prop=str(d['prop'])
    # ---- 足滑り：接地の基準点が床の高さにある間の水平移動（ループは地面の流れを差し引く）
    z0=np.array([T['hand_l'][2]]*2+[T['foot_l'][2]]*2); slide=[]; tot=[]
    if prop in FLOOR:
        for j in range(4):
            p=pl[:,j]; on=(p[:,2]<z0[j]+.0012)&d['ground']; q=p[:,:2].copy()
            if vg:                                                       # その場ループ：体は止まり、足が後ろ(+Y)へ流れる。曲がりはルートの回りの円
                q=q-np.stack([np.zeros(n),np.arange(n)*vg],1) if nm not in('Walk_Left','Walk_Right','Run_Left','Run_Right') else None
            if q is None: continue
            on=np.convolve(np.pad(on.astype(int),2,mode='edge'),np.ones(5,int),'valid')==5; v=np.linalg.norm(np.diff(q,axis=0),axis=1)*1e3; c=on[1:]&on[:-1]      # 前後2コマも床にある間だけを「接地中」とする（着地と離地の瞬間を除く）

            if c.any():
                slide.append((v*c).max()); best=0; st=None
                for i in range(n):
                    if on[i]:
                        if st is None: st=i
                        best=max(best,np.linalg.norm(q[i]-q[st])*1e3)
                    else: st=None
                tot.append(best)
    out['slide_mm_per_frame']=round(max(slide),2) if slide else None; out['slide_mm_total']=round(max(tot),2) if tot else None
    # ---- 床：実メッシュを線形スキニングして最低点を見る（4 または 8 コマおき）
    m=np.load(os.path.join(BD,PX+'skin.npz')); W=m['W']; wn=[str(x) for x in m['names']]; v=m['v']; cols=[k for k in range(len(wn)) if wn[k] in ix and W[:,k].any()]; low=[]
    fr=range(0,n,4 if n<400 else 8)
    if prop in FLOOR:
        for i in fr:
            if not d['ground'][i]: continue
            z=np.zeros(len(v))
            for k in cols: b=ix[wn[k]]; z+=W[:,k]*((v-H[wn[k]])@R[i,b,2]+P[i,b,2])
            low.append((z.min(),int(z.argmin()),i))
        a=min(low) if low else (0.,0,0); wv=int(W[a[1]].argmax()); out['floor_mm']=round(a[0]*1e3,1); out['floor_at']=f'{wn[wv]} f{a[2]}'
    # ---- ループのつながり
    if loop: S=[ix[k] for k in names if not k.startswith(('fur','tongue'))]; out['loop_gap_mm']=round(np.linalg.norm(P[-1,S]-P[0,S],axis=1).max()*1e3,3); a2=np.linalg.norm(np.diff(P[:,S],2,axis=0),axis=2)*1e3; lm_=np.array([names[j].startswith(('hand','finger','fclaw','foot','toe','hclaw','forearm','calf')) for j in S]); mx=a2.max(0); mx=np.where(lm_,mx[lm_].max(),mx); sm=np.linalg.norm((P[1,S]-P[0,S])-(P[-1,S]-P[-2,S]),axis=1)*1e3; out['loop_vel_mm']=round(float((sm-mx*1.15).max()),2)      # 継目の加速度が、動きの途中の最大をどれだけ超えるか（着地の衝撃は四肢どうしで比べる）
    # ---- 可動域
    J={}; bad=[]
    for s in('_l','_r'):
        kn=lambda a,b_,c:ang(P[:,ix[a+s]],P[:,ix[b_+s]],P[:,ix[c+s]])
        J['elbow'+s]=kn('upperarm','forearm','hand'); J['shoulder'+s]=kn('clavicle','upperarm','forearm'); J['knee'+s]=kn('thigh','calf','foot'); J['hock'+s]=kn('calf','foot','toes')
        hv=np.einsum('nij,j->ni',R[:,ix['pelvis']],np.array([.032*(1 if s=='_l' else -1),.040,.408])-H['thigh'+s]); th=P[:,ix['calf'+s]]-P[:,ix['thigh'+s]]; J['hip'+s]=np.degrees(np.arccos(np.clip((hv*th).sum(1)/np.linalg.norm(hv,axis=1)/np.linalg.norm(th,axis=1),-1,1)))
    ex=0
    for k,a in J.items(): lo,hi=LIM[k[:-2]]; e=max(lo-a.min(),a.max()-hi,0); ex=max(ex,e); bad+= [f'{k}:{a.min():.0f}-{a.max():.0f}'] if e>0 else []
    out['joint_excess_deg']=round(float(ex),1); out['joint_bad']=bad; out['ranges']={k:[round(float(a.min())),round(float(a.max()))] for k,a in J.items()}; out['reach_over_mm']={k:round(v*1e3,1) for k,v in er.items() if k[0]!='_' and v>.0015}
    # ---- 躍度：3階差分。クリップ内の中央値に対する突出も見る。まぶたと爪は除く
    S=[ix[k] for k in names if not k.startswith(('fur','tongue','lid','fclaw','hclaw','belly','ear','whisker','tail_07','tail_08'))]; q=P[:,S]
    if loop: q=np.concatenate([q,q[1:4]])
    jk=np.linalg.norm(np.diff(q,3,axis=0),axis=2)*1e3; j=np.unravel_index(jk.argmax(),jk.shape); out['jerk_max']=round(float(jk.max()),2); out['jerk_at']=f'{names[S[j[1]]]} f{j[0]+1}'
    # 回転の急変（1コマの角度の変化の変化）
    QQ=d['Q'].astype(float); dq=np.degrees(2*np.arccos(np.clip(np.abs((QQ[1:]*QQ[:-1]).sum(2)),0,1))); S2=[ix[k] for k in names if k.startswith(('upperarm','forearm','thigh','calf','foot','hand','spine','chest','neck','head','pelvis','clavicle'))]; dd=np.abs(np.diff(dq[:,S2],axis=0)); j=np.unravel_index(dd.argmax(),dd.shape); out['rot_step_deg']=round(float(dq[:,S2].max()),1); out['rot_acc_deg']=round(float(dd.max()),1); pk=dd.max(1); out['spike']=round(float(pk.max()/max(np.percentile(pk,96) if len(pk)>40 else np.sort(pk)[-3],1.5)),1); out['rot_at']=f'{names[S2[j[1]]]} f{j[0]+1}'; out['offbone_mm']=round(float(d['nonlocal_loc'])*1e3,3)
    out['form']=AN.measure(nm,d,H,T,{k:v[0] for k,v in SK.items()},os.path.join(BD,PX+'skin.npz'))
    return out
def judge(o):
    f=[]; fast=o['name'].startswith(('Run','Sprint','Jump','Pounce','Startle','Shake','Trot','Attack','Scratch','Climb','Paw_','Rear_'))
    if (o['slide_mm_per_frame'] or 0)>.6 and not o['name'].startswith(('Curl','Groom','Scratch','Loaf','Sleep','Roll','Dig','Cover')): f.append('足滑り')
    if o.get('floor_mm',0)<(-12 if o['name'] in('Dig','Cover') else -6): f.append('床')
    if o['loop'] and (o['loop_gap_mm']>.05 or o['loop_vel_mm']>(4.5 if fast else .3)): f.append('ループ')
    if o['joint_excess_deg']>0: f.append('可動域')
    if o['rot_acc_deg']>4 and o['spike']>2.2: f.append('急回転')
    if o['jerk_max']>(150 if o['name']=='Sprint' else 180 if '_Slap' in o['name'] else 115 if fast else 45): f.append('躍度')
    if any(v>(15 if k=='spine' else 5) for k,v in o['reach_over_mm'].items()): f.append('届かない')
    return f+AN.judge(o['name'],o['form'])
if __name__=='__main__':
    from concurrent.futures import ProcessPoolExecutor
    a=[x for i,x in enumerate(av) if x[0]!='-' and av[i-1]!='--dir']; ls=a or [f[:-4] for f in sorted(os.listdir(D)) if f.endswith('.npz') and f[0]!='_']; os.environ.update(OPENBLAS_NUM_THREADS='1',VECLIB_MAXIMUM_THREADS='1')
    if '--web-jumps' in av:
        def is_jump(name):
            with np.load(os.path.join(D, name+'.npz')) as d:
                return 'jump' in d.files
        ls = [name for name in ls if is_jump(name)]
        if not ls:
            sys.exit('跳躍の標本がありません')
    with ProcessPoolExecutor(10) as ex: R=list(ex.map(run,ls))
    R.sort(key=lambda o:(o['extra'],o['name'])); print(f"{'名前':18s} 秒   滑り/コマ 総ずれ  床    継目/速度   可動超過 回転/加速   躍度")
    for o in R: o['flags']=judge(o); print(f"{o['name']:18s} {o['sec']:5.2f} {str(o['slide_mm_per_frame']):>6s} {str(o['slide_mm_total']):>6s} {str(o.get('floor_mm','-')):>6s} {str(o.get('loop_gap_mm','-')):>6s}/{str(o.get('loop_vel_mm','-')):<5s} {o['joint_excess_deg']:5.1f} {o['rot_step_deg']:5.1f}/{o['rot_acc_deg']:<5.1f}x{o['spike']:<4.1f} {o['jerk_max']:6.2f} {o['jerk_at']:16s} {','.join(o['flags'])} {o['floor_at'] if '床' in o['flags'] else ''} {o['rot_at'] if '急回転' in o['flags'] else ''} {o['reach_over_mm'] or ''} {' '.join(o['joint_bad'])}")
    json.dump(R,open(os.path.join(BD if '--dir' in av else HERE,PX+'clip_report.json'),'w'),ensure_ascii=False,indent=1); core=[o for o in R if not o['extra']]; print('主要',len(core),'本中 指摘なし',sum(not o['flags'] for o in core),'／追加',len(R)-len(core),'本中 指摘なし',sum(not o['flags'] for o in R if o['extra']))

    if '--web-jumps' in av and any(o['flags'] for o in R):
        sys.exit('跳躍に異常があります。接地、可動域と急回転を確認してください')
