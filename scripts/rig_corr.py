"""補正シェイプ・呼吸・まぶたの合わせを作る。
方法（繰り返し可能）: 1) 関節だけを曲げた姿勢を線形スキニングで作る 2) 同じ姿勢を「ならした曲面＋静止時の凹凸」(delta mush) で作り直し、
3) 関節まわりを法線方向に動かして体積を静止時に戻し、4) 目標との差を逆スキニングして静止姿勢のずれにする。
効き具合は cordef.py の式（関節の角度）で決まる。前後の体積・つぶれを build/[proxy_]corr_report.json に書く。"""
import json,os,sys,subprocess,numpy as np; import cordef
try: import bpy; from lmx import *
except ImportError: bpy=None                                          # corr_solve.py（uv の python）から関数だけ使うとき
def rotm(ax,deg): a=np.radians(deg); u=np.asarray(ax,float); K=np.array([[0,-u[2],u[1]],[u[2],0,-u[0]],[-u[1],u[0],0]]); return np.eye(3)+np.sin(a)*K+(1-np.cos(a))*K@K
def ss_(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
class Skin:
    def __init__(s,J,rest,W,names,v,tri,edges):
        s.J,s.names,s.W,s.v,s.tri,s.E=J,names,W,v,tri,edges; s.rest={k:np.array(m) for k,m in rest.items()}; s.par={k:J[k][0] for k in J}; s.H={k:J[k][1] for k in J}; s.nz=[(j,k) for j,k in enumerate(names) if W[:,j].any()]
    def pose(s,loc,trans=None):
        """loc:{骨:局所回転3x3} → 骨の (位置, 世界の差分回転)"""
        P,R={},{}
        for k in s.J:
            p=s.par[k]; m0=s.rest[k]; d=m0@loc[k]@m0.T if k in loc else np.eye(3)
            if p is None: P[k],R[k]=s.H[k],d
            else: R[k]=R[p]@d; P[k]=P[p]+R[p]@(s.H[k]-s.H[p])
            if trans and k in trans: P[k]=P[k]+trans[k]
        return P,R
    def blend(s,P,R):
        M=np.zeros((len(s.v),3,3)); x=np.zeros_like(s.v)
        for j,k in s.nz: w=s.W[:,j]; i=np.nonzero(w)[0]; M[i]+=w[i,None,None]*R[k]; x[i]+=w[i,None]*((s.v[i]-s.H[k])@R[k].T+P[k])
        return x,M
    def lbs(s,P,R,extra=None):
        x,M=s.blend(P,R); return x if extra is None else x+np.einsum('nij,nj->ni',M,extra)
def normals(v,tri): n=np.cross(v[tri[:,1]]-v[tri[:,0]],v[tri[:,2]]-v[tri[:,0]]); o=np.stack([np.bincount(tri.ravel(),np.repeat(n[:,c],3),len(v)) for c in range(3)],1); return o/np.maximum(np.linalg.norm(o,axis=1,keepdims=True),1e-12)
def volume(v,tri): return float(np.einsum('ij,ij->i',v[tri[:,0]],np.cross(v[tri[:,1]],v[tri[:,2]])).sum()/6)
class Mush:
    """delta mush：ならした面の接空間で静止時の凹凸を覚え、曲げた姿勢に戻す"""
    def __init__(s,v,E,tri,mask,it=36):
        s.E,s.tri,s.it,s.mask,s.n=E,tri,it,mask,len(v); s.deg=np.maximum(np.bincount(E.ravel(),minlength=s.n),1); nb=np.full(s.n,-1); nb[E[:,0]]=E[:,1]; nb[E[:,1]]=np.where(nb[E[:,1]]<0,E[:,0],nb[E[:,1]]); s.nb=nb; b=s.smooth(v); F=s.frames(b); s.d=np.einsum('nij,ni->nj',F,v-b)
    def smooth(s,x):
        i=np.concatenate([s.E[:,0],s.E[:,1]]); j=np.concatenate([s.E[:,1],s.E[:,0]]); x=x.copy()
        for _ in range(s.it): a=np.stack([np.bincount(i,x[j,c],s.n) for c in range(3)],1)/s.deg[:,None]; x+=(.5*s.mask)[:,None]*(a-x)
        return x
    def frames(s,b): n=normals(b,s.tri); t=b[s.nb]-b; t-=n*(t*n).sum(1,keepdims=True); t/=np.maximum(np.linalg.norm(t,axis=1,keepdims=True),1e-9); return np.stack([t,np.cross(n,t),n],2)
    def __call__(s,x): b=s.smooth(x); return b+np.einsum('nij,nj->ni',s.frames(b),s.d)
def pinch(x,v,tri,sel,Rn):
    """つぶれ：静止時の面積比が 0.35 未満、または裏返った三角形の割合(%)。Rn=骨に付いて回った静止法線"""
    a=lambda p:np.cross(p[tri[:,1]]-p[tri[:,0]],p[tri[:,2]]-p[tri[:,0]]); A,B=a(x),a(v); la,lb=np.linalg.norm(A,axis=1),np.linalg.norm(B,axis=1); r=la/np.maximum(lb,1e-14); fl=(A*Rn[tri[:,0]]).sum(1)<-.2*la; k=sel[tri].any(1); return float(((r<.35)|fl)[k].mean()*100),float(np.percentile(r[k],1))
def edge_pairs(tri):
    """辺を共有する三角形の組"""
    e=np.sort(np.concatenate([tri[:,[0,1]],tri[:,[1,2]],tri[:,[2,0]]]),axis=1); t=np.tile(np.arange(len(tri)),3); o=np.lexsort((e[:,1],e[:,0])); e,t=e[o],t[o]; k=(e[1:]==e[:-1]).all(1); return e[:-1][k],np.stack([t[:-1][k],t[1:][k]],1)
def crease(x,v,tri,ep,sel):
    """鋭い折れ目：静止時は 35 度未満なのに 75 度を超えて折れた辺の割合(%)"""
    def dih(p): n=np.cross(p[tri[:,1]]-p[tri[:,0]],p[tri[:,2]]-p[tri[:,0]]); n/=np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-15); return np.degrees(np.arccos(np.clip((n[ep[1][:,0]]*n[ep[1][:,1]]).sum(1),-1,1)))
    k=sel[ep[0]].any(1); return float(((dih(x)>75)&(dih(v)<35))[k].mean()*100)
def build(rig,body,J,W,names):
    BD,PX=os.environ['KIJI_BUILD'],os.environ['KIJI_PX']; rest={b.name:np.array(b.matrix_local.to_3x3()) for b in rig.data.bones}; m=body.data; n=len(m.vertices); v=np.empty(n*3); m.vertices.foreach_get('co',v); v=v.reshape(n,3); d=np.load(os.path.join(BD,PX+'skin.npz')); tri,E,zone=d['tri'],d['edges'],d['zone']; at=lambda k:np.array([x.value for x in m.attributes[k].data]); lw,ls=at('lidw'),at('lids')
    sk=Skin(J,rest,W,names,v,tri,E); ix={k:i for i,k in enumerate(names)}; V0=volume(v,tri); ax=dict(X=np.array([1.,0,0]),Y=np.array([0,1.,0]),Z=np.array([0,0,1.])); face=ss(HJ[1]-.030*HS,HJ[1]-.060*HS,v[:,1])*(v[:,2]>.43); body_=(1-face)*(zone==0)
    # 唇やまぶたの開いた縁は動かさない
    IT=dict(hip=44,shoulder=44,spine=60,neck=64,knee=30,elbow=30,hock=16,wrist=16); MU={}
    def mush_of(kind):
        k=IT[kind.split('_')[0]]; MU.setdefault(k,None); MU[k]=MU[k] or Mush(v,E,tri,body_,k); return MU[k]                 # ならす広さは関節ごとに変える（股と肩は広く、手首は狭く）
    KEYS={}; PW={}; ep=edge_pairs(tri); _n=np.cross(v[tri[:,1]]-v[tri[:,0]],v[tri[:,2]]-v[tri[:,0]]); A0=np.linalg.norm(_n,axis=1); _u=_n/np.maximum(A0,1e-15)[:,None]; sharp0=(_u[ep[1][:,0]]*_u[ep[1][:,1]]).sum(1)<.80; rep=dict(volume_rest_cm3=V0*1e6*.58**3,poses=[])
    pairs_=np.empty(n,int); from mathutils.kdtree import KDTree
    kd=KDTree(n); [kd.insert(p,i) for i,p in enumerate(v)]; kd.balance()
    for i,p in enumerate(v): pairs_[i]=kd.find((-p[0],p[1],p[2]))[1]
    if 'mirror' in m.attributes: pairs_=np.array([x.value for x in m.attributes['mirror'].data],int)
    def solve_(b,f,kind):
        """b の関節を f 倍の角度に曲げたときの、静止姿勢でのずれ"""
        loc={k:rotm(ax[a],x*f) for k,a,x in b}; P,R=sk.pose(loc); x,M=sk.blend(P,R); y=mush_of(kind)(x); near=np.zeros(n)
        for k,_,_ in b:                                              # 効かせる範囲：曲げた骨と親の重みが混ざる所の周り
            fam=[c for c in names if c==k or under(J,c,k)]; w=W[:,[ix[c] for c in fam]].sum(1); near=np.maximum(near,4*w*(1-w))
        rng=near.copy(); i=np.concatenate([E[:,0],E[:,1]]); j=np.concatenate([E[:,1],E[:,0]]); deg=np.maximum(np.bincount(i,minlength=n),1)
        for _ in range(14): rng=np.maximum(rng,.5*rng+.5*np.bincount(i,rng[j],n)/deg)
        rng=np.clip(rng*1.6,0,1)*body_; y=x+(y-x)*rng[:,None]; nn=normals(y,tri); puff=near*body_
        for _ in range(3): puff=.5*puff+.5*np.bincount(i,puff[j],n)/deg
        def vol(t): return volume(y+nn*(puff*t)[:,None],tri)-V0
        t0,t1=0.,.002; f0,f1=vol(t0),vol(t1); t=t0-f0*(t1-t0)/(f1-f0) if abs(f1-f0)>1e-12 else 0.; t=float(np.clip(t,-.004,.0150 if kind.startswith('spine') else .0085)); y=y+nn*(puff*t)[:,None]
        for _ in range(26):                                          # 折れ込んだ所・つぶれた所だけを、なめらかになるまでほぐす
            fn=np.cross(y[tri[:,1]]-y[tri[:,0]],y[tri[:,2]]-y[tri[:,0]]); fa=np.linalg.norm(fn,axis=1); un=fn/np.maximum(fa,1e-15)[:,None]; bad=np.zeros(n); np.maximum.at(bad,tri.ravel(),np.repeat((fa<.42*A0).astype(float),3)); dh=(un[ep[1][:,0]]*un[ep[1][:,1]]).sum(1)<.62; dh&=~sharp0; np.maximum.at(bad,ep[0][dh].ravel(),1.); bad*=np.clip(rng*2,0,1)*body_
            for _ in range(2): bad=np.maximum(bad,.75*np.bincount(i,bad[j],n)/deg)
            av_=np.stack([np.bincount(i,y[j,c],n) for c in range(3)],1)/deg[:,None]; y=y+(.55*np.clip(bad,0,1))[:,None]*(av_-y)
        dl=np.linalg.solve(M+np.eye(3)*1e-6,(y-x)[...,None])[...,0]; l=np.linalg.norm(dl,axis=1); dl*=np.minimum(1,.045/np.maximum(l,1e-9))[:,None]; dl[l<2e-5]=0; sel=near>.15; Rn=np.einsum('nij,nj->ni',M,normals(v,tri)); z=sk.lbs(P,R,dl)
        return dl,dict(volume_before=volume(x,tri)/V0,volume_after=volume(z,tri)/V0,pinch_before=pinch(x,v,tri,sel,Rn),pinch_after=pinch(z,v,tri,sel,Rn),crease_before=crease(x,v,tri,ep,sel),crease_after=crease(z,v,tri,ep,sel),push_mm=t*1e3,max_mm=float(np.linalg.norm(dl,axis=1).max()*1e3))
    done={}; here=os.path.dirname(os.path.abspath(__file__)); subprocess.run(['uv','run','--quiet','--python','3.12','--with','numpy','--with','scipy','python',os.path.join(here,'corr_solve.py')],check=True,env={k:x for k,x in os.environ.items() if not k.startswith('PYTHON')}); z_=np.load(os.path.join(BD,PX+'cor_limb.npz')); LM={str(k):(D.astype(float),r) for k,D,r in zip(z_['names'],z_['D'],json.loads(str(z_['rep'])))}      # 四肢は陰関数の方法で解く
    for nm,b,kind in cordef.items():
        if nm.endswith('_r') and nm[:-2]+'_l' in done: dl=done[nm[:-2]+'_l'][pairs_]*[-1,1,1]; KEYS[nm]=dl; continue
        dl,r=LM[nm] if nm in LM else solve_(b,1.,kind); done[nm]=dl; KEYS[nm]=dl
        if nm in LM: PW[kind]=cordef.POW.get(kind,1.3)
        elif kind not in cordef.PAIR and kind not in cordef.PAIR.values():
            dh,_=solve_(b,.5,kind); s_=float((dh*dl).sum()/max((dl*dl).sum(),1e-12)); PW[kind]=float(np.clip(np.log(max(s_,.05))/np.log(.5),1.,3.))
        else: PW[kind]=1.4
        r.update(name=nm,power=PW[kind]); rep['poses'].append(r); print(f"  {nm:20s} 体積 {r['volume_before']*100:6.2f}% → {r['volume_after']*100:6.2f}%  つぶれ {r['pinch_before'][0]:5.2f}% → {r['pinch_after'][0]:5.2f}%  折れ目 {r['crease_before']:5.2f}% → {r['crease_after']:5.2f}%  最大ずれ {r['max_mm']:.1f}mm 冪 {PW[kind]:.2f}")
    # ---------------- 呼吸：肋骨が横と少し後ろへ開き、脇腹が遅れてふくらむ（一様に膨らませない）
    nn=normals(v,tri); y,z,x_=v[:,1],v[:,2],np.abs(v[:,0]); arm=sum(W[:,ix[k+s]] for k in('upperarm','forearm','hand','clavicle','thigh','calf','foot') for s in('_l','_r')); nk=sum(W[:,ix[k]] for k in('neck_01','neck_02','head')); top=1-ss(.345,.395,z)
    rib=ss(-.270,-.200,y)*(1-ss(-.060,.020,y))*top*(.55+.45*ss(.0,.045,x_)); fl=ss(-.055,.010,y)*(1-ss(.055,.105,y))*top; amp=(.0052*rib+.0036*fl)*(1-np.clip(arm*1.15,0,1))*(1-nk); dirn=nn*[1.25,.35,.75]; KEYS['breathe']=dirn*amp[:,None]; i=np.concatenate([E[:,0],E[:,1]]); j=np.concatenate([E[:,1],E[:,0]]); deg=np.maximum(np.bincount(i,minlength=n),1)
    for _ in range(6): KEYS['breathe']=.5*KEYS['breathe']+.5*np.stack([np.bincount(i,KEYS['breathe'][j,c],n) for c in range(3)],1)/deg[:,None]
    KEYS['breathe'][zone!=0]=0; rep['breathe_volume_pct']=volume(v+KEYS['breathe'],tri)/V0*100-100
    # ---------------- まぶた：閉じたときに上下の縁をぴったり合わせ、目の玉にめり込ませない
    gap=[]
    for s,g in(('_l',1),('_r',-1)):
        if not (lw>.4).any(): KEYS['blink_fix'+s]=np.zeros_like(v); gap=[0.]; continue            # まぶたの無い試験用メッシュ
        if s=='_r': KEYS['blink_fix_r']=KEYS['blink_fix_l'][pairs_]*[-1,1,1]; continue
        lx=np.array(json.load(open(os.path.join(BD,PX+'rig_meta.json')))['lid_l']); c=np.asarray(EYE_C); P,R=sk.pose({}); R['lid_up_l']=rotm(lx,LUP); R['lid_lo_l']=rotm(lx,-LLO); x,M=sk.blend(P,R); wu,wl=W[:,ix['lid_up_l']],W[:,ix['lid_lo_l']]; k=np.nonzero(wu+wl>.002)[0]; y=x.copy()
        # 線形スキニングは回転の途中で縮んで目の玉にめり込む。重みぶんだけ正しく回した位置を目標にする
        for i_ in k: y[i_]=c+rotm(lx,LUP*wu[i_]-LLO*wl[i_])@(v[i_]-c)
        q=y-c; r2=np.linalg.norm(q,axis=1); mn=EYE_R+np.where(zone==3,.00025,.0009); kk=np.zeros(n,bool); kk[k]=True; kk&=(r2<mn)&(q@EYE_AX>0); y[kk]=c+q[kk]*(mn[kk]/r2[kk])[:,None]
        dl=np.linalg.solve(M+np.eye(3)*1e-6,(y-x)[...,None])[...,0]; dl[(wu+wl)<=.002]=0; KEYS['blink_fix_l']=dl
        ln=nrm(EYE_U*(P1-P0)[0]+EYE_V*(P1-P0)[1]); nl=np.cross(EYE_AX,ln); nl=nl if nl@EYE_V>0 else -nl; e0=np.maximum(lid_g(eye_uv(v)),0); rim=(v[:,0]>0)&(np.linalg.norm(v-c,axis=1)<EYE_R+.0035)&(e0<.0006)&((v-c)@EYE_AX>0)&(zone!=3); al=(v-c)@ln; g_=np.linspace(np.percentile(al[rim],4),np.percentile(al[rim],96),14)
        for z in(x,x+np.einsum('nij,nj->ni',M,dl)):                    # 上の縁と下の縁の間のすき間（+が開いている）
            hz=(z-c)@nl; U_,L_=rim&(ls>0),rim&(ls<0); f=lambda m_:np.interp(g_,al[m_][np.argsort(al[m_])],hz[m_][np.argsort(al[m_])]); gap.append(float((f(U_)-f(L_)).max()))
    rep['blink_gap_mm']=[round(x*1e3,3) for x in gap]; print('  まぶたの隙間 mm 補正前/後',rep['blink_gap_mm'],' 呼吸の体積変化 %.2f%%'%rep['breathe_volume_pct'])
    # ---------------- シェイプキーとドライバ
    if m.shape_keys: body.shape_key_clear()
    body.shape_key_add(name='Basis',from_mix=False); order=['breathe','blink_fix_l','blink_fix_r']+[k for k in KEYS if k.startswith('cor_')]
    for k in order:
        kb=body.shape_key_add(name=k,from_mix=False); kb.slider_min=-1. if k=='breathe' else 0; kb.slider_max=1.5 if k=='breathe' else 1.; kb.data.foreach_set('co',(v+KEYS[k]).ravel())
    hd_=rig.pose.bones['head']; rb=rig.pose.bones['ribcage']; rb['breathe']=0.; hd_['pupil']=.34; rb.id_properties_ui('breathe').update(min=-1.,max=1.5,description='呼吸：0=吐いた, 1=吸った'); hd_.id_properties_ui('pupil').update(min=0.,max=1.,description='瞳孔：0=細い縦長, 1=大きく丸い')
    sg=lid_sign(rig)
    def drv(key,ex,vars_):
        kb=m.shape_keys.key_blocks[key]; f=kb.driver_add('value'); D=f.driver; D.type='SCRIPTED'
        for nm,kind,a in vars_:
            w=D.variables.new(); w.name=nm
            if kind=='rot': w.type='TRANSFORMS'; t=w.targets[0]; t.id=rig; t.bone_target=a[0]; t.transform_type='ROT_'+a[1]; t.rotation_mode='SWING_TWIST_'+a[1]; t.transform_space='LOCAL_SPACE'
            else: w.type='SINGLE_PROP'; t=w.targets[0]; t.id_type='OBJECT'; t.id=rig; t.data_path=a
        D.expression=ex
    drv('breathe','b',[('b','prop','pose.bones["ribcage"]["breathe"]')])
    for s in('_l','_r'): drv('blink_fix'+s,f'pow(clamp(a*{sg[s]}*{1/np.radians(LUP):.5f},0,1),2)',[('a','rot',('lid_up'+s,'X'))])
    for nm,b,kind in cordef.items(): drv(nm,cordef.expr(nm,b,kind,PW),[(f'a{i}','rot',(k,a)) for i,(k,a,_) in enumerate(b)])
    np.savez_compressed(os.path.join(BD,PX+'cor.npz'),keys=np.array(order),D=np.array([KEYS[k] for k in order],'f4'),pw=json.dumps(PW)); json.dump(rep,open(os.path.join(BD,PX+'corr_report.json'),'w'),ensure_ascii=False,indent=1)
    print('shape keys',len(order))
LUP,LLO=54.,21.                                                      # catpose と同じ値
def lid_sign(rig):
    """まぶたの骨の局所 X 軸の向き（閉じる回転が + か）"""
    o={}
    for s,g in(('_l',1),('_r',-1)): o[s]=1 if float(np.array(rig.data.bones['lid_up'+s].matrix_local.to_3x3())[:,0]@(json_lid()*[1,g,g]))*g*g>0 else -1
    return o
def json_lid(): L_=nrm(EYE_U*(P1-P0)[0]+EYE_V*(P1-P0)[1]); return L_
def under(J,c,k):
    while J[c][0] is not None:
        c=J[c][0]
        if c==k: return True
    return False
