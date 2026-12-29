"""骨格・スキンウェイト・補正シェイプ・操作リグ。
blender -b IN.blend --python scripts/50_rig.py -- OUT.blend [--no-corr] [--no-ctrl]
IN  = build/40_uv.blend（body, eye.L/R, cornea.L/R, tearline.L/R, teeth, gums, tongue, claws, whiskers）
OUT = build/50_rig.blend。同じ場所へ skeleton.json, rig_meta.json, skin.npz（検査用のウェイト）も書く。
OUT の名前が proxy_ で始まるときは、それらにも proxy_ を付ける。"""
import sys,os,json,heapq; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from lmx import *; import bpy,math; from mathutils import Vector
from mathutils.kdtree import KDTree
av=sys.argv[sys.argv.index('--')+1:]; dst=os.path.abspath(av[0]); BD=os.path.dirname(dst); PX='proxy_' if os.path.basename(dst).startswith('proxy_') else ''
S=(('_l',1),('_r',-1)); print('lm:',SRC,'HS=%.3f'%HS)
body=bpy.data.objects['body']; m=body.data; n=len(m.vertices); co=np.empty(n*3); m.vertices.foreach_get('co',co); co=co.reshape(n,3)
at=lambda k:np.array([d.value for d in m.attributes[k].data]); zone,mg,lw,ls=at('zone'),at('mg'),at('lidw'),at('lids')
E=np.array([e.vertices[:] for e in m.edges]); deg=np.bincount(E.ravel(),minlength=n)[:,None].astype(float); el=np.linalg.norm(co[E[:,0]]-co[E[:,1]],axis=1)
ADJ=[[] for _ in range(n)]
for (a,b_),l in zip(E.tolist(),el.tolist()): ADJ[a].append((b_,l)); ADJ[b_].append((a,l))
# 目と口は開いた縁なので、上下の唇は辺ではつながらない
def geo(seed,cap=1.):
    """表面に沿った最短距離"""
    D=np.full(n,cap); H=[(0.,int(i)) for i in seed]; D[seed]=0; heapq.heapify(H)
    while H:
        d,i=heapq.heappop(H)
        if d>D[i]: continue
        for j,l in ADJ[i]:
            if d+l<D[j]: D[j]=d+l; heapq.heappush(H,(d+l,j))
    return D
# ================================================= 骨
J={}
def b(nm,p,h,t): J[nm]=(p,np.array(h,float),np.array(t,float))
b('root',None,(0,0,0),(0,-.08,0)); sp=[(.110,.392),(.045,.397),(-.030,.396),(-.105,.393),(-.180,.392),(-.250,.402),(-.308,.446),(-.362,.505)]
if hasattr(L,'HEAD_W'): sp[-1]=(HJ[1],HJ[2]); sp[-2]=(-.300,.424)      # 首は lm.py の頭の位置に合わせる
P=lambda i:(0,*sp[i])
b('pelvis','root',P(0),P(1)); b('spine_01','pelvis',P(1),P(2)); b('spine_02','spine_01',P(2),P(3)); b('spine_03','spine_02',P(3),P(4)); b('chest','spine_03',P(4),P(5)); b('neck_01','chest',P(5),P(6)); b('neck_02','neck_01',P(6),P(7)); b('head','neck_02',P(7),hd(0,-.445,.545))
# ---- 口の線の端・口先・ひげ袋・眉（メッシュから測る）
sk=(zone==0); ml=np.nonzero(sk&(np.abs(mg)<1.2e-4)&(co[:,0]>=-1e-6)&(co[:,1]<HJ[1]-.05*HS)&(np.abs(co[:,2]-hd(0,-.44,.480)[2])<.02*HS))[0]
ma=mouth_a(co[ml]); ok=ma<MEND+.05; CORNER=co[ml[ok][ma[ok].argmax()]] if ok.any() else hd(.0225,-.4445,.4805); MTIP=co[ml[ok][ma[ok].argmin()]]*[0,1,1] if ok.any() else hd(0,-.4815,.4815); CORNER=get('MOUTH_CORNER CORNER',CORNER)
print('mouth corner',CORNER.round(4),'tip',MTIP.round(4))
PAD=get('WHISKER_PAD PAD_C',hd(.0150,-.4700,.4905)); BROW=get('BROW_C',EYE_C+EYE_AX*EYE_R*.8+EYE_V*EYE_R*1.35)
def onskin(p):
    i=np.argmin(np.linalg.norm(co-p,axis=1)+(~sk)*9); return co[i]
PADs,BRs=onskin(PAD),onskin(BROW)
b('jaw','head',hd(0,-.402,.501),MTIP+[0,.0035,-.0095]*1)
tz=np.array([v.co[:] for v in bpy.data.objects['tongue'].data.vertices]) if 'tongue' in bpy.data.objects else None
if tz is not None: ty0,ty1=tz[:,1].max(),tz[:,1].min(); tzz=lambda y:float(np.mean(tz[np.argsort(np.abs(tz[:,1]-y))[:8],2]))
else: ty0,ty1=hd(0,-.428,0)[1],hd(0,-.4735,0)[1]; tzz=lambda y:hd(0,0,.4775)[2]
for i in range(3): y0=ty0+(ty1-ty0)*i/3; y1=ty0+(ty1-ty0)*(i+1)/3; b(f'tongue_0{i+1}','jaw' if i==0 else f'tongue_0{i}',(0,y0,tzz(y0)),(0,y1,tzz(y1)))
# ---- 尾：メッシュの輪切りの重心をたどる
def tailpath():
    """尾の先から表面距離の等高線をとり、輪の中心を結ぶ"""
    D=geo([int(np.argmin(np.linalg.norm(co-[0,.10,.40],axis=1)))]); cand=np.where((co[:,1]>.21)&(D<.99),D,-1); D=geo([int(cand.argmax())]); globals()['DTIP']=D; out=[co[cand.argmax()]]
    for d in np.arange(.006,.60,.008):
        k=(np.abs(D-d)<.005)&(co[:,1]>.13)
        if k.sum()<5: continue
        r=co[k]; c=.5*(r.min(0)+r.max(0)); 
        if c[1]<.158 or np.ptp(r[:,0])>.075: break
        out.append(c)
    return np.array(out[::-1]+[])*[0,1,1]
tp=tailpath(); tp=np.concatenate([[[0,.150,.388]],tp[np.linalg.norm(tp-[0,.150,.388],axis=1)>.012]]); w_=np.array([.25,.5,.25])
for _ in range(6): tp[1:-1]=.25*tp[:-2]+.5*tp[1:-1]+.25*tp[2:]
tp=get('TAIL_PATH TAILP',tp); tl=np.concatenate([[0],np.cumsum(np.linalg.norm(np.diff(tp,axis=0),axis=1))]); print('tail length %.3f'%tl[-1],'tip',tp[-1].round(3)); q=[np.array([0,np.interp(s,tl,tp[:,1]),np.interp(s,tl,tp[:,2])]) for s in tl[-1]*np.linspace(0,1,9)]
for i in range(8): b(f'tail_0{i+1}','pelvis' if i==0 else f'tail_0{i}',q[i],q[i+1])
# ---- 耳：耳の先はメッシュから
c0=hd(.056,-.404,.626); k=(co[:,0]>.02)&(np.linalg.norm(co-c0,axis=1)<.075*HS)&(co[:,2]>hd(0,0,.60)[2]); EARTIP=get('EAR_TIP',co[k][co[k][:,2].argmax()]); EARB=get('EAR_BASE EAR_C',hd(.046,-.394,.583)); EARM=EARB+(EARTIP-EARB)*.50; EARM=get('EAR_MID',EARM); print('ear',EARB.round(4),EARTIP.round(4))
LW=nrm(EYE_U*(P1-P0)[0]+EYE_V*(P1-P0)[1]); LV=nrm(np.cross(LW,EYE_AX)); LV=LV if LV[2]>0 else -LV      # まぶたの蝶番軸と、その上向き
for s,g in S:
    M=lambda p,g=g:np.array(p,float)*[g,1,1]; mm=lambda x,y,z,g=g:(x*g,y,z)
    c=M(EYE_C); b('eye'+s,'head',c,c+M(EYE_AX)*.02*HS); b('lid_up'+s,'head',c,c+M(EYE_AX*.95+LV*.3)*.018*HS); b('lid_lo'+s,'head',c,c+M(EYE_AX*.95-LV*.3)*.018*HS)
    b('brow'+s,'head',M(BRs-EYE_AX*.006),M(BRs+EYE_AX*.004)); b('whisker'+s,'head',M(PADs+[-.0035,.0100,0]),M(PADs)); b('lip_corner'+s,'head',M(CORNER+[-.004,.007,.001]),M(CORNER+[.001,-.001,0]))
    b('ear_01'+s,'head',M(EARB),M(EARM)); b('ear_02'+s,'ear_01'+s,M(EARM),M(EARTIP))
    b('clavicle'+s,'chest',mm(.038,-.222,.425),mm(.056,-.322,.325)); b('upperarm'+s,'clavicle'+s,mm(.056,-.322,.325),mm(.062,-.270,.222)); b('forearm'+s,'upperarm'+s,mm(.062,-.270,.222),mm(.057,-.314,.076)); b('hand'+s,'forearm'+s,mm(.057,-.314,.076),mm(.056,-.346,.022))
    DEW=get('DEW DEWCLAW',np.array([.0285,-.345,.040])); DEW=DEW if len(DEW)>2 else np.array([DEW[0],DEW[1],.040]); b('finger_00'+s,'hand'+s,M(DEW+[.0085,.011,.005]),M(DEW+[.001,-.001,-.001])); b('fclaw_00'+s,'finger_00'+s,M(DEW+[.0005,-.001,.001]),M(DEW+[-.001,-.008,-.002]))
    for i,p in enumerate(TOE_F): x,y=p[:2]; b(f'finger_0{i+1}'+s,'hand'+s,mm(.056+(x-.056)*.78,-.347,.021),mm(x,y+.002,.013)); b(f'fclaw_0{i+1}'+s,f'finger_0{i+1}'+s,mm(x,y+.0068,.0175),mm(x,y-.002,.014))
    b('thigh'+s,'pelvis',mm(.050,.102,.342),mm(.066,.056,.224)); b('calf'+s,'thigh'+s,mm(.066,.056,.224),mm(.072,.150,.116)); b('foot'+s,'calf'+s,mm(.072,.150,.116),mm(.080,.116,.026)); b('toes'+s,'foot'+s,mm(.080,.116,.026),mm(.081,.092,.016)); b('hclaw'+s,'toes'+s,mm(.081,.085,.016),mm(.081,.076,.013))
    for i,p in enumerate(TOE_H): x,y=p[:2]; b(f'toe_0{i+1}'+s,'toes'+s,mm(.081+(x-.081)*.80,.1015,.0195),mm(x,y+.002,.0125)); b(f'hclaw_0{i+1}'+s,f'toe_0{i+1}'+s,mm(x,y+.0060,.0165),mm(x,y-.002,.013))
b('ribcage','spine_03',(0,-.150,.385),(0,-.165,.300)); b('belly','spine_01',(0,.010,.315),(0,.010,.262))
for n_,p_ in(('fur_pelvis','pelvis'),('fur_spine','spine_02'),('fur_chest','chest'),('fur_neck','neck_01')): b(n_,p_,J[p_][1],J[p_][1]+[0,0,.04])
for o in [o for o in bpy.data.objects if o.type=='ARMATURE']: bpy.data.objects.remove(o)
for o in bpy.data.objects:
    if o.type=='MESH':
        for md in list(o.modifiers):
            if md.type=='ARMATURE': o.modifiers.remove(md)
        o.parent=None
ad=bpy.data.armatures.new('CatRig'); rig=bpy.data.objects.new('CatRig',ad); bpy.context.scene.collection.objects.link(rig); bpy.context.view_layer.objects.active=rig
bpy.ops.object.select_all(action='DESELECT'); rig.select_set(True); bpy.ops.object.mode_set(mode='EDIT'); eb={}
for nm,(p,h,t) in J.items():
    e=ad.edit_bones.new(nm); e.head=h; e.tail=t; e.parent=eb.get(p); eb[nm]=e; d=nrm(t-h); xa=np.array([1.,0,0])
    if nm.startswith(('lid_','brow')): xa=LW*[1 if nm[-1]=='l' else -1,1,1]*(1 if nm[-1]=='l' else -1)      # 局所 X がまぶたの蝶番になるように
    e.align_roll(Vector(np.cross(xa,d)) if np.linalg.norm(np.cross(xa,d))>.3 else Vector((0,0,1)))
bpy.ops.object.mode_set(mode='OBJECT'); print('bones',len(J)); json.dump({b_.name:[list(r) for r in b_.matrix_local.to_3x3()] for b_ in ad.bones},open(os.path.join(BD,PX+'rest.json'),'w'))
# ================================================= ウェイト
HEAT=('pelvis','spine_01','spine_02','spine_03','chest','neck_01','neck_02','head','tail','clavicle','upperarm','forearm','hand','thigh','calf','foot','toes')
for bn in ad.bones: bn.use_deform=bn.name.startswith(HEAT)
body.vertex_groups.clear(); bpy.ops.object.select_all(action='DESELECT'); body.select_set(True); rig.select_set(True); bpy.context.view_layer.objects.active=rig; bpy.ops.object.parent_set(type='ARMATURE_AUTO')
names=[k for k in J if k!='root']; ix={k:i for i,k in enumerate(names)}; W=np.zeros((n,len(names))); gi={g.index:g.name for g in body.vertex_groups}
for v in m.vertices:
    for g in v.groups: W[v.index,ix[gi[g.group]]]=g.weight
print('heat 0-weight verts',(W.sum(1)<.01).sum()); PH=lambda k:J[k][1]; PT=lambda k:J[k][2]; ax=co[:,0]
for nm,i in ix.items():                                                       # 左右を混ぜない
    if nm.endswith('_l'): W[ax<-.004,i]=0
    if nm.endswith('_r'): W[ax>.004,i]=0
_tc=[ix[f'tail_0{i}'] for i in range(1,9)]; _LT=sum(np.linalg.norm(J[f'tail_0{i}'][2]-J[f'tail_0{i}'][1]) for i in range(1,9)); _out=ss(_LT-.012,_LT+.020,DTIP)      # 自動の重みは尻や腿の裏まで尾に付けるので、尾の外は骨盤へ返す
W[:,ix['pelvis']]+=W[:,_tc].sum(1)*_out; W[:,_tc]*=(1-_out)[:,None]
def blur(W,k,mask=None,a=.5):
    for _ in range(k):
        s=np.zeros_like(W); np.add.at(s,E[:,0],W[E[:,1]]); np.add.at(s,E[:,1],W[E[:,0]]); N=(1-a)*W+a*s/deg; W=N if mask is None else W+(N-W)*np.asarray(mask,float)[:,None]
    return W
_bi,_bj=np.concatenate([E[:,0],E[:,1]]),np.concatenate([E[:,1],E[:,0]])
def blur1(x,k,mask):
    for _ in range(k): x=x+.5*mask*(np.bincount(_bi,x[_bj],n)/deg[:,0]-x)
    return x
def seg(p,a,c): d=c-a; t=np.clip((p-a)@d/(d@d),0,1); return np.linalg.norm(p-a-t[:,None]*d,axis=1),t
def polyline(pts):
    """折れ線までの距離と、根元からの長さ"""
    best=np.full(n,9.); s=np.zeros(n); L=0
    for a,c in zip(pts,pts[1:]): d,t=seg(co,a,c); l=np.linalg.norm(c-a); k=d<best; best[k]=d[k]; s[k]=L+t[k]*l; L+=l
    return best,s,L
def put(nm,w,only=None):
    """既存の配分を (1-w) 倍して nm に w を渡す"""
    global W
    W=W*(1-w)[:,None]; W[:,ix[nm]]+=w
LIMB=dict(f=('clavicle','upperarm','forearm','hand'),h=('thigh','calf','foot','toes')); GEO={}
for s,g in S:
    side=ax*g>-.002
    for kd,(a0,a1,a2,a3) in LIMB.items():
        own=[a1,a2,a3] if kd=='f' else [a0,a1,a2,a3]; pts=[PH(a1+s),PH(a2+s),PH(a3+s),PT(a3+s)] if kd=='f' else [PH(a0+s),PH(a1+s),PH(a2+s),PH(a3+s),PT(a3+s)]; dst_,sL,L=polyline(pts)
        zc=.175 if kd=='f' else .150; seed=np.nonzero((co[:,2]<zc)&side&(ax*g>.012)&((co[:,1]<-.17) if kd=='f' else (co[:,1]>.0)))[0]; G_=geo(seed); s0=np.interp(zc,[p[2] for p in pts[::-1]],[*np.cumsum([0]+[np.linalg.norm(a-c) for a,c in zip(pts,pts[1:])])[::-1]]); ex=G_-np.maximum(s0-sL,0); gate=1-ss(.022,.055,ex); GEO[kd+s]=(G_,sL,dst_)
        for k_ in own: W[:,ix[k_+s]]*=gate*side
Z0=W.sum(1)<1e-4; W/=np.maximum(W.sum(1,keepdims=True),1e-9)
# ---- 脚の中の配分は、関節の二等分面からの距離で滑らかに決め直す
for s,g in S:
    for kd,ch,wid in(('f',('upperarm','forearm','hand'),(.034,.019)),('h',('thigh','calf','foot','toes'),(.040,.021,.012))):
        a0_,a1_=PH(ch[0]+s),PH(ch[1]+s); tt=((co-a0_)@(a1_-a0_))/((a1_-a0_)@(a1_-a0_)); cap=ss(-.50,.62,tt) if kd=='h' else ss(-.42,.66,tt)      # 付け根の関節の高さでは半分ほどしか付いて行かない（皮膚がゆるく伸びる）
        T_=np.minimum(sum(W[:,ix[k_+s]] for k_ in ch),cap); T_=blur1(T_,60,ss(.185,.235,co[:,2]) if kd=='f' else ss(.150,.215,co[:,2]))
        # 膝から脇腹へ張る皮膚のひだ・ひじの後ろの皮膚：なだらかな坂にして、曲げても裂け目のような溝を作らない
        T_=blur1(T_,320,ss(.185,.240,co[:,2])*ss(.105,.060,co[:,1])*ss(-.10,-.03,co[:,1]) if kd=='h' else .8*ss(.215,.262,co[:,2])*ss(-.318,-.275,co[:,1])*ss(-.10,-.17,co[:,1])); old=sum(W[:,ix[k_+s]] for k_ in ch); f=np.where(old<.999,(1-T_)/np.maximum(1-old,1e-6),1.); W*=np.clip(f,0,50)[:,None]
        rest=T_.copy(); parts=[]
        for a,c,w in zip(ch,ch[1:],wid):
            j=PH(c+s); nn=nrm(nrm(j-PH(a+s))+nrm(PT(c+s)-j)); d=(co-j)@nn; x=ss(-w,w,d); parts.append(rest*(1-x)); rest=rest*x
        parts.append(rest)
        for k_,p_ in zip(ch,parts): W[:,ix[k_+s]]=p_
W/=np.maximum(W.sum(1,keepdims=True),1e-9); tors=(co[:,2]>.20)&(co[:,1]<.15); W=blur(W,40,tors*ss(.21,.27,co[:,2]))
# ---- 胸骨と腹の正中の皮膚は脚に引かれない（左右の脚に同時に引かれて裂けるのを防ぐ）
def midfade(W):
    for s,g in S:
        for k_ in LIMB['f'][1:]+LIMB['h']: lo,hi=(.004,.040) if k_ in LIMB['f'] else (.000,.026); f=np.where(co[:,2]>(.215 if k_ in LIMB['f'] else .228),ss(lo,hi,ax*g),1.); W[:,ix[k_+s]]*=f
    lost=1-W.sum(1); t=W[:,[ix[k] for k in TR]]; tn=t.sum(1); near=np.stack([np.exp(-((co[:,1]-(PH(k)+PT(k))[1]/2)/.035)**2) for k in TR],1); near/=near.sum(1,keepdims=True); W[:,[ix[k] for k in TR]]=t+lost[:,None]*np.where((tn>.05)[:,None],t/np.maximum(tn,1e-9)[:,None],near); return W
TR=('pelvis','spine_01','spine_02','spine_03','chest'); W=midfade(W); W=blur(W,10,tors)
# ---- 肩甲骨：皮膚はゆるく追従（最大7割）、背側の縁で盛り上がりが見える
for s,g in S:
    a,c=PH('clavicle'+s),PT('clavicle'+s); d,t=seg(co,a+[0,0,.012],c); x=ax*g; w=.72*(1-ss(.020,.075,d))*ss(-.002,.020,x)*(1-ss(.55,1.05,t)); lim=W[:,ix['upperarm'+s]]+W[:,ix['forearm'+s]]; w=w*(1-ss(.35,.85,lim)); cur=W[:,ix['clavicle'+s]]; need=np.clip((w-cur)/np.maximum(1-cur,1e-6),0,1); put('clavicle'+s,need)
for s,g in S:                                                                 # 胸の前の正中は左右の肩甲骨に引かれない
    i_=ix['clavicle'+s]; f=1-(1-ss(.004,.042,ax*g))*ss(-.255,-.290,co[:,1])*(1-ss(.40,.44,co[:,2])); W[:,ix['chest']]+=W[:,i_]*(1-f); W[:,i_]*=f
W=blur(W,8,tors*ss(-.24,-.28,co[:,1]))
# ---- 胸郭（硬いかご）と腹の皮
yy,zz=co[:,1],co[:,2]; legs=sum(W[:,ix[k+s]] for k in('upperarm','forearm','hand','thigh','calf','foot','toes') for s,_ in S); trunk_=ss(.165,.205,zz)*(np.abs(ax)<.12)
rb=.70*ss(-.262,-.215,yy)*(1-ss(-.075,.000,yy))*(1-ss(.355,.398,zz))*(1-ss(.0,.5,legs))*trunk_; put('ribcage',rb)
bl=.55*ss(-.085,-.010,yy)*(1-ss(.045,.105,yy))*(1-ss(.262,.325,zz))*(1-ss(.0,.45,legs))*trunk_; put('belly',bl)
W=blur(W,16,tors*ss(.21,.26,co[:,2]))
# ---- 首：胸の前面（胸骨の下）は首に引かれない
ck=(1-ss(.285,.400,zz))*(yy<-.24); mv=(W[:,ix['neck_01']]+W[:,ix['neck_02']])*ck; 
for k_ in('neck_01','neck_02'): W[:,ix[k_]]*=(1-ck)
W[:,ix['chest']]+=mv
W=blur(W,24,ss(.27,.31,zz)*ss(-.26,-.30,yy)*(1-ss(.40,.44,zz)))      # のどから胸へのつながり
hy=lambda y:hd(0,y,0)[1]; hz_=lambda z:hd(0,0,z)[2]
# ---- 頭は固定。首とのなじみは頭の後ろで取る
fz=ss(hy(-.388),hy(-.422),yy)*(zz>.43); fz=np.maximum(fz,ss(hz_(.525),hz_(.560),zz)*ss(-.33,-.365,yy)); W*=(1-fz)[:,None]; W[:,ix['head']]+=fz
# ---- 尾：背骨から滑らかに。尾の中は軸方向の長さで配分
TP=[J[f'tail_0{i}'][1] for i in range(1,9)]+[J['tail_08'][2]]; dT,sT,LT=polyline(TP); inT=(yy>.140)&(DTIP<LT+.030); l=LT/8      # 尾の範囲は尾の先からの表面距離で決める（尻の皮膚を尾に引かせない）
wt=np.where(inT,ss(-.016,.050,LT-DTIP),0); u=np.maximum(sT,LT-DTIP)/l
if inT.any():
    W[inT]*=(1-wt[inT])[:,None]; r=np.ones(n)
    TW=np.zeros((n,8))
    # 3 次の B スプラインで 4 本の骨にまたがって配る。2 本だけの線形の配分だと、骨の中ほどが固まり、関節で折れ線に見える
    for i in range(8): a_=np.abs(np.clip(u,.5,7.5)-(i+.5)); TW[:,i]=np.where(a_<1,2/3-a_**2+a_**3/2,np.clip(2-a_,0,None)**3/6)
    TW/=TW.sum(1,keepdims=True)
    for i in range(8): W[:,ix[f'tail_0{i+1}']]+=np.where(inT,wt*TW[:,i],0)
W=blur(W,3,(yy>.12)&(zz>.30))
# ---- 指：前は5本（狼爪を含む）、後ろは4本。指ごとに独立
def digits(s,g,pre,par,ids,y0,zmax,ylim,wd,sharp=5.):
    k=(ax*g>.005)&(zz<zmax)&ylim; D=np.stack([seg(co,PH(f'{pre}_0{i}{s}'),PT(f'{pre}_0{i}{s}'))[0] for i in ids],1); q=1/np.maximum(D,.002)**sharp; q/=q.sum(1,keepdims=True); f=np.where(k,ss(-wd[0],wd[1],y0-yy),0)*(1-ss(zmax*.62,zmax,zz)); 
    for j,i in enumerate(ids): put(f'{pre}_0{i}{s}',f*q[:,j]); 
for s,g in S:
    digits(s,g,'finger','hand',(1,2,3,4),-.349,.052,yy<-.30,(.006,.013)); digits(s,g,'toe','toes',(1,2,3,4),.1005,.046,(yy<.125)&(yy>.02),(.006,.013))
    d,t=seg(co,PH('finger_00'+s),PT('finger_00'+s)+nrm(PT('finger_00'+s)-PH('finger_00'+s))*.004); mdl=(PH('finger_00'+s)[0]*g)-ax*g; w=np.where((yy<-.29)&(zz<.075)&(zz>.022),(1-ss(.0062,.0125,d))*ss(-.004,.004,mdl),0); put('finger_00'+s,w)
W=blur(W,1,zz<.06)
# ---- 耳・まぶた・眉・ひげ袋・口角・顎
LUP,LLO=54.,21.                                                              # catpose と同じ：閉じるときの上下のまぶたの回転角
def lid_field():
    """まぶたの重み：縁の各点が、目を閉じたときに合わせ目の線までちょうど回るだけの割合。目頭・目尻では 0 に近づく（ぎざぎざにならない）"""
    if not (lw>.4).any(): return np.zeros(n),{}
    ln=LW; nl=np.cross(EYE_AX,ln); nl=nl if nl@EYE_V>0 else -nl; U2=lambda a,h:np.array([(EYE_U*0+ln)@EYE_U*a+nl@EYE_U*h,ln@EYE_V*a+nl@EYE_V*h]); a0,a1=P0@[ln@EYE_U,ln@EYE_V],P1@[ln@EYE_U,ln@EYE_V]; h0=P0@[nl@EYE_U,nl@EYE_V]; g_=np.linspace(a0,a1,81); up,lo=np.zeros(81),np.zeros(81)
    for k,a in enumerate(g_):
        for arr,sg in((up,1),(lo,-1)):
            x0,x1=0.,.03
            for _ in range(30):
                m_=(x0+x1)/2
                if float(lid_g(U2(a,h0+sg*m_)))<0: x0=m_
                else: x1=m_
            arr[k]=h0+sg*x0
    up[[0,-1]]=lo[[0,-1]]=h0; rh=np.sqrt(np.maximum((EYE_R+.0011)**2-g_**2,1e-8)); ph=lambda h:np.arcsin(np.clip(h/rh,-1,1)); fr=.45
    for fr in np.linspace(.62,.10,27):                                       # 合わせ目は下寄り（猫は上まぶたが主に動く）。回転角が足りる所まで上げる
        mid=h0+(lo-h0)*fr; wu=(ph(up)-ph(mid))/np.radians(LUP); wl=(ph(mid)-ph(lo))/np.radians(LLO)
        if wu.max()<=.985 and wl.max()<=.985: break
    print('  まぶた: 合わせ目 下へ%.0f%%'%(fr*100),'重みの最大 上%.2f 下%.2f'%(wu.max(),wl.max())); q=np.abs(co)*[1,0,0]+co*[0,1,1]-EYE_C; al=q@ln; e=np.maximum(lid_g(eye_uv(np.abs(co)*[1,0,0]+co*[0,1,1])),0); front=ss(-.004,.001,q@EYE_AX)*(np.linalg.norm(q,axis=1)<EYE_R*2.2)
    s_=np.where(ls!=0,ls,np.where(q@nl>h0,1,-1)); f_=np.where(s_>0,1-ss(0,.0125*HS,e),1-ss(0,.0090*HS,e)); f_=np.where(zone==3,1.,f_); return np.clip(np.where(s_>0,np.interp(al,g_,wu),np.interp(al,g_,wl)),0,1)*f_*front,dict(sg=s_)
LWT,_li=lid_field(); LSG=_li.get('sg',ls)
for s,g in S:
    q_=co*[g,1,1]; a,c=EARB,EARTIP; d=c-a; q=q_-a; t=(q@d)/(d@d); rad=np.linalg.norm(q-t[:,None]*d,axis=1); near=(q_[:,0]>.004)&(yy<-.345); fo=1-ss(.020*HS,.041*HS,rad)                # 耳の付け根の皮膚はなだらかに引かれる
    put('ear_01'+s,np.where(near,ss(-.30,.20,t)*np.maximum(fo,ss(.22,.36,t)),0)); put('ear_02'+s,np.where(near,ss(.34,.72,t),0)); W=blur(W,7,np.where(near&(rad<.055*HS),(1-ss(.22,.50,t))*ss(-.9,-.45,t),0)*(zone==0))
    face=(q_[:,0]>0)&(zone!=1)&(zone!=2)
    d=np.linalg.norm((q_-BRs)/[1.5,1.2,.85],axis=1); put('brow'+s,np.where(face,.75*np.exp(-(d/(.0085*HS))**2),0)*(1-np.clip(LWT*1.4,0,1)))
    d=np.linalg.norm((q_-PADs)/[1.,1.25,1.],axis=1); put('whisker'+s,np.where(face&(mg>-2e-5),.85*(1-ss(.003*HS,.0165*HS,d))*ss(0,.005,q_[:,0]),0))
    for nm,sg in(('lid_up',1),('lid_lo',-1)): put(nm+s,np.where((LSG*sg>0)&(q_[:,0]>0),LWT,0))
cx,cy,cz=CORNER; dc=np.linalg.norm(np.stack([np.abs(ax)-cx,yy-cy,zz-cz],1),axis=1)/HS
wj=np.where(mg<0,ss(cy+.0480*HS,cy-.0060*HS,yy),0)*(zone!=1)*(zz<cz+.0095*HS)*(yy<cy+.0500*HS)*(zone!=3)
wj=np.where((zone==0)&(mg>=0)&(np.abs(yy-cy)<.02*HS),.34*np.exp(-(dc/.0045)**2),wj); wj=np.where((zone==0)&(mg<0),wj*(1-.60*np.exp(-(dc/.005)**2)),wj); wj=np.where(zone==2,np.maximum(ss(cy+.0450*HS,cy-.0062*HS,yy),0)*(1-.55*np.exp(-(dc/.005)**2)),wj); put('jaw',np.clip(wj,0,1))
for s,g in S: put('lip_corner'+s,np.where((ax*g>0)&(zone!=3)&((zone==0)|(dc<.004)),.80*np.exp(-(dc/.0075)**2),0))
W=blur(W,4,tors*(zone==0)*ss(.21,.24,co[:,2])*(1-ss(.10,.02,DTIP-_LT))*(1-fz))      # 胴と腿の境の細かなむらを取る
def top4(W,k=4):
    """影響を4本に絞る。5番目の重みを全体から引くので、絞った所に折れ目ができない（値が連続）"""
    W=np.maximum(W-np.sort(W,axis=1)[:,-k-1][:,None],0); W=np.where(W<.004,0,W); return W/W.sum(1,keepdims=True)
W=top4(W)
# ---- 左右対称にそろえる
kd=KDTree(n)
for i,p in enumerate(co): kd.insert(p,i)
kd.balance(); key=(zone*10+(mg>0)).astype(int); pr=np.empty(n,int); nos=0
for i,p in enumerate(co):
    c_=[j for _,j,dd in kd.find_range((-p[0],p[1],p[2]),2e-5)]; c2=[j for j in c_ if key[j]==key[i]]; nos+=not c_; pr[i]=(c2 or c_ or [kd.find((-p[0],p[1],p[2]))[1]])[0]
if 'mirror' in m.attributes: pr=at('mirror').astype(int); nos=0      # 自然な左右差があるので、位置でなく網目の対応で左右を結ぶ
sw=[ix[x[:-2]+('_r' if x.endswith('_l') else '_l')] if x[-2:] in('_l','_r') else ix[x] for x in names]; W=(W+W[pr][:,sw])/2; W=top4(W); print('左右の相手が無い頂点',nos)
body.vertex_groups.clear()
for nm in names: body.vertex_groups.new(name=nm)
for i in range(n):
    for j in np.nonzero(W[i])[0]: body.vertex_groups[int(j)].add([i],float(W[i,j]),'REPLACE')
# ================================================= 部品
def rigid(nm,fn):
    if nm not in bpy.data.objects: print('  (部品なし)',nm); return
    o=bpy.data.objects[nm]; lab={}; gn={g.index:g.name for g in o.vertex_groups}
    for v in o.data.vertices: lab[v.index]=gn[max(v.groups,key=lambda g:g.weight).group] if v.groups else ''
    G={}
    for v in o.data.vertices:
        for k_,w in fn(np.array(v.co),lab[v.index]):
            if w>.001: G.setdefault(k_,[]).append((v.index,w))
    o.vertex_groups.clear()
    for k_,l_ in G.items():
        vg=o.vertex_groups.new(name=k_)
        for i,w in l_: vg.add([i],float(w),'REPLACE')
    o.parent=rig; md=o.modifiers.new('Armature','ARMATURE'); md.object=rig
sd=lambda c:'_l' if c[0]>=0 else '_r'
for S_ in 'LR':
    for k_ in('eye','cornea'): rigid(f'{k_}.{S_}',lambda c,l_:[('eye'+sd(c),1.)])
from mathutils.bvhtree import BVHTree
def near_weights(c):
    """一番近い肌の頂点と同じウェイト（涙の縁などまぶたに沿う部品用）"""
    j=kd.find(c)[1]; return [(names[a],W[j,a]) for a in np.nonzero(W[j])[0]]
for S_ in 'LR': rigid(f'tearline.{S_}',lambda c,l_:near_weights(c))
rigid('teeth',lambda c,l_:[(l_ if l_ in J else ('jaw' if c[2]<CORNER[2] else 'head'),1.)]); rigid('gums',lambda c,l_:[(l_ if l_ in J else ('jaw' if c[2]<CORNER[2] else 'head'),1.)])
def tg(c,l_): t=np.clip((ty0-c[1])/(ty0-ty1)*3,0,3); w1=float(ss(.6,1.4,t)); w2=float(ss(1.6,2.4,t)); return (('tongue_01',1-w1),('tongue_02',w1*(1-w2)),('tongue_03',w1*w2))
rigid('tongue',tg)
def cl(c,l_):
    s=sd(c); kf=c[1]<-.1
    if '.' in l_ and l_[:5]=='claw_': i=int(l_[6]); kf=l_[5]=='f'
    else:
        cand=range(5) if kf else range(1,5); i=min(cand,key=lambda i:np.linalg.norm(PT(f"{'fclaw' if kf else 'hclaw'}_0{i}{s}")-c))
    return [(f"{'fclaw' if kf else 'hclaw'}_0{i}{s}",1.)]
# 爪は島ごとに一つの骨へ（ラベルが無い場合も頂点が分かれないように）
if 'claws' in bpy.data.objects:
    o=bpy.data.objects['claws']; par=list(range(len(o.data.vertices)))
    def fd(i):
        while par[i]!=i: par[i]=par[par[i]]; i=par[i]
        return i
    for e in o.data.edges: a,c=e.vertices; par[fd(a)]=fd(c)
    cen={}; 
    for v in o.data.vertices: cen.setdefault(fd(v.index),[]).append(v.co[:])
    cen={k_:np.mean(v,0) for k_,v in cen.items()}; it=iter(range(len(par))); rigid('claws',lambda c,l_:cl(cen[fd(next(it))],l_))
# ひげは根元が乗っている部位（ひげ袋・眉・頭）へ、根元から毛先まで同じ重みで付ける
if 'whiskers' in bpy.data.objects:
    o=bpy.data.objects['whiskers']; par=list(range(len(o.data.vertices)))
    for e in o.data.edges: a,c=e.vertices; par[fd(a)]=fd(c)
    isl={}
    for v in o.data.vertices: isl.setdefault(fd(v.index),[]).append(np.array(v.co))
    rt={}
    for k_,vs in isl.items():
        vs=np.array(vs); d=[kd.find(p)[2] for p in vs]; r=vs[int(np.argmin(d))]; sp_=np.linalg.norm(vs-r,axis=1); r=vs[sp_<max(.0012,sp_.min()+1e-9)].mean(0); w=dict(near_weights(r)); s=sd(r); keep={a:w.get(a,0) for a in('whisker'+s,'brow'+s,'lip_corner'+s)}; keep={a:v for a,v in keep.items() if v>.02}; rt[k_]=[*keep.items(),('head',1-sum(keep.values()))]
    it2=iter(range(len(par))); rigid('whiskers',lambda c,l_:rt[fd(next(it2))])
for bn in ad.bones: bn.use_deform=bn.name!='root'
rig.show_in_front=True; ad.display_type='STICK'
json.dump({k_:[v[0],v[1].tolist(),v[2].tolist()] for k_,v in J.items()},open(os.path.join(BD,PX+'skeleton.json'),'w'))
def sole(bone,child,ts,back):
    """足の裏側（かかと・手首の後ろ）の表面の点。寝かせた足が床にめり込まないようにソルバーが使う"""
    h,t=PH(bone+'_l'),PT(bone+'_l'); d=nrm(t-h); bk=nrm(np.array(back)-d*(np.array(back)@d)); L=np.linalg.norm(t-h); own=(W[:,ix[bone+'_l']]+W[:,ix[child+'_l']]>.30); s_=((co-h)@d)/L; r=(co-h)-np.outer((co-h)@d,d); u=r@bk; lat=np.linalg.norm(r-np.outer(u,bk),axis=1); out=[]
    for tt in ts:
        k=own&(np.abs(s_-tt)<.10)&(lat<.030); 
        if k.any(): i=np.nonzero(k)[0][u[k].argmax()]; out.append(co[i].tolist())
    return out
meta=dict(sole_h=sole('foot','foot',(-.05,.12,.3,.5,.7),(0,1,-.3)),sole_f=sole('hand','hand',(-.1,.1,.35,.6,.8),(0,1,-.3))+sole('forearm','hand',(.93,.82),(0,1,-.2)),lm=SRC,HS=HS,lid_l=LW.tolist(),eye_ax=np.asarray(EYE_AX).tolist(),eye_c=np.asarray(EYE_C).tolist(),eye_r=float(EYE_R),mouth=MTIP.tolist(),corner=CORNER.tolist(),ear_tip=EARTIP.tolist(),ear_base=EARB.tolist())
json.dump(meta,open(os.path.join(BD,PX+'rig_meta.json'),'w'))
tri=[]
for p in m.polygons: vs=p.vertices[:]; tri+= [(vs[0],vs[i],vs[i+1]) for i in range(1,len(vs)-1)]
np.savez_compressed(os.path.join(BD,PX+'skin.npz'),v=co,tri=np.array(tri),quads=np.array([list(p.vertices)+[-1]*(4-len(p.vertices)) for p in m.polygons if len(p.vertices)<=4]),W=W.astype('f4'),names=np.array(names),zone=zone,mg=mg,edges=E)
for k_,z_ in(('belly',.16),('ribcage',.16),('spine_01',.12),('pelvis',.10)):                      # 体幹の骨が足先を引いていないか
    b_=(W[:,ix[k_]]>.004)&(zz<z_); print('  !! 足先に体幹の重み',k_,b_.sum()) if b_.any() else None
for k_ in names:                                                             # 骨から遠い頂点に重みが残っていないか
    s_=seg(co,PH(k_),PT(k_))[0]; b_=(W[:,ix[k_]]>.02)&(s_>.20); print('  !! 遠い重み',k_,b_.sum()) if b_.any() else None
print('influences',np.bincount((W>0).sum(1))); [bpy.data.materials.remove(x) for x in list(bpy.data.materials) if x.users==0]
os.environ['KIJI_BUILD']=BD; os.environ['KIJI_PX']=PX
if '--no-corr' not in av and os.path.exists(os.path.join(os.path.dirname(os.path.abspath(__file__)),'rig_corr.py')): import rig_corr; rig_corr.build(rig,body,J,W,names)
if '--no-ctrl' not in av and os.path.exists(os.path.join(os.path.dirname(os.path.abspath(__file__)),'rig_ctrl.py')): import rig_ctrl; rig_ctrl.build(rig,J,meta)
bpy.ops.wm.save_as_mainfile(filepath=dst); print('saved',dst)
