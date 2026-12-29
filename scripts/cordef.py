"""補正シェイプの定義と、骨の回転から効き具合を求める式（Blender のドライバと numpy で同じ式を使う）。
各項目: 名前, [(骨, 局所軸, 全開の角度)], 冪, 種別。左右のある骨は _l で書き、右は自動で作る。
効き具合 = clamp( Σ角度 / Σ全開の角度 ) ** 冪   （2段の項目は手前の山 mid を三角に、奥を peak から）"""
import numpy as np
# 角度は 2*atan2(q[軸], q.w)（度）。X=曲げ伸ばし, Z=左右。符号は rig_corr が骨の向きから確かめる
SIDE=[('hip_mid',[('thigh','X',-50)]),('hip_flex',[('thigh','X',-100)]),('hip_ext',[('thigh','X',50)]),('knee_mid',[('calf','X',45)]),('knee_flex',[('calf','X',88)]),('hock_flex',[('foot','X',95)]),
      ('shoulder_flex',[('upperarm','X',82)]),('shoulder_ext',[('upperarm','X',-36)]),('elbow_mid',[('forearm','X',-50)]),('elbow_flex',[('forearm','X',-98)]),('wrist_flex',[('hand','X',105)])]
MID=[('neck_dn',[('neck_01','X',28),('neck_02','X',40),('head','X',30)]),('neck_up',[('neck_01','X',-20),('neck_02','X',-20),('head','X',-28)]),
     ('spine_flex',[('spine_01','X',22),('spine_02','X',26),('spine_03','X',28),('chest','X',30)]),('spine_ext',[('spine_01','X',-12),('spine_02','X',-15),('spine_03','X',-20),('chest','X',-12)])]
LAT=[('neck_side',[('neck_01','Z',24),('neck_02','Z',34),('head','Z',40)]),('spine_side',[('spine_01','Z',14),('spine_02','Z',20),('spine_03','Z',10),('chest','Z',10)])]      # _l / _r は曲がる向き
# 後ろ脚をたたんで座る・伏せるときだけ足す差分。効き具合は二つの割合の積。sitfold=股が外へ開いて膝が深く曲がる, legfold=股も深く曲がる（股が開いていない着地や走りでは効かない）。前脚でも試したが、肩甲骨が滑るぶん実際の姿勢と合わず荒れたので後ろ脚だけ
COMBO=[('sitfold',[('thigh','Z',-22),('calf','X',90)]),('legfold',[('thigh','X',-78),('calf','X',85),('thigh','Z',-22)])]
# 解くときの実際の姿勢（骨の局所の X,Y,Z 角度）。座り(Sit) と 伏せ(Lie)。この二つで同時に合うように、二つの差分へ振り分ける
POSE=dict(sitfold=dict(thigh=(-27,6,-23),calf=(93,0,15)),legfold=dict(thigh=(-78,-8,-24),calf=(85,0,13)))
def pose_q(a): q=np.r_[1.,np.tan(np.radians(np.asarray(a,float))/2)]; return q/np.linalg.norm(q)
PAIR={'hip_mid':'hip_flex','knee_mid':'knee_flex','elbow_mid':'elbow_flex'}                                          # 手前の段 → 奥の段
AX=dict(X=1,Y=2,Z=3); POW={k:(1.25 if k.endswith('mid') else 1.3) for k,_ in SIDE}      # 四肢の冪（陰関数で解いたもの）
def angle(q,ax): a=2*np.degrees(np.arctan2(q[...,AX[ax]],q[...,0])); return (a+180)%360-180
def items():
    out=[]
    for n,b in SIDE:
        for s in('_l','_r'): out.append((f'cor_{n}{s}',[(k+s,ax,v) for k,ax,v in b],n))
    for n,b in COMBO:
        for s in('_l','_r'): out.append((f'cor_{n}{s}',[(k+s,ax,v) for k,ax,v in b],n))
    for n,b in MID: out.append((f'cor_{n}',b,n))
    for n,b in LAT:
        for s,g in(('_l',1),('_r',-1)): out.append((f'cor_{n}{s}',[(k,ax,v*g) for k,ax,v in b],n))
    return out
def raw(q_of,b): return sum(angle(q_of(k),ax)*np.sign(v) for k,ax,v in b)/sum(abs(v) for _,_,v in b)
def value(name,b,kind,q_of,pw):
    """pw: {種別: 冪}。q_of(骨)=局所回転の四元数"""
    if kind in dict(COMBO): return np.prod([np.clip(angle(q_of(k),ax)/v,0,1) for k,ax,v in b],axis=0)
    x=raw(q_of,b)
    if kind in PAIR:                                                 # 0→mid で 1 に上がり、奥の段に渡しながら 0 へ
        full=dict(SIDE)[PAIR[kind]][0][2]/b[0][2]; up=np.clip(x,0,1)**pw.get(kind,1.5); dn=np.clip((x-1)/(full-1),0,1); return up*(1-dn)
    if kind in PAIR.values():
        m=next(k for k,v in PAIR.items() if v==kind); r=dict(SIDE)[m][0][2]/b[0][2]; return np.clip((x-r)/(1-r),0,1)
    return np.clip(x,0,1)**pw.get(kind,1.5)
def expr(name,b,kind,pw,sg=None):
    """Blender ドライバの式（変数 a0,a1.. は各骨の角度・ラジアン）"""
    if kind in dict(COMBO): return '*'.join(f'clamp(a{i}*{57.29578/v:.6f},0,1)' for i,(_,_,v) in enumerate(b))
    full_=sum(abs(v) for _,_,v in b); s='('+'+'.join(f"{'' if v>0 else '-'}a{i}" for i,(_,_,v) in enumerate(b)).replace('+-','-')+f')*{57.29578/full_:.6f}'
    if kind in PAIR: full=dict(SIDE)[PAIR[kind]][0][2]/b[0][2]; return f'pow(clamp({s},0,1),{pw.get(kind,1.5):.3f})*(1-clamp(({s}-1)*{1/(full-1):.5f},0,1))'
    if kind in PAIR.values(): m=next(k for k,v in PAIR.items() if v==kind); r=dict(SIDE)[m][0][2]/b[0][2]; return f'clamp(({s}-{r:.5f})*{1/(1-r):.5f},0,1)'
    return f'pow(clamp({s},0,1),{pw.get(kind,1.5):.3f})'
