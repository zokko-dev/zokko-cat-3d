"""その場で足を上げる動きの、重心の検査（焼き込み済み npz で）。 python qa/check_balance.py [--dir build/clips] [名前...]
足が床から離れている間、体の重心が、床に着いている足で囲んだ形の内側にあるかを見る。外に出ていれば、その足は体重が乗ったまま持ち上がっている（重みの無い動きに見える）。
部位の重さの割合は、おおよその仮定。数 mm の誤差がある。足が浮くのは 0.2 秒ほどで、少し外へ出ても倒れる前に着くので、-5mm より外へ出たものだけを指摘する。歩き・走り・跳躍・立ち上がりのように、勢いで支える動きは対象外。"""
import sys,os,json,numpy as np; HERE=os.path.dirname(os.path.abspath(__file__)); B=os.path.join(HERE,'..','build'); av=sys.argv[1:]; D=av[av.index('--dir')+1] if '--dir' in av else os.path.join(B,'clips'); K=580.
SK=json.load(open(os.path.join(B,'skeleton.json'))); H={k:np.array(v[1]) for k,v in SK.items()}; T={k:np.array(v[2]) for k,v in SK.items()}; S=('_l','_r')
STILL=('Eat_Start','Eat_End','Drink_Start','Drink_End','Dig','Cover','Toilet_Down','Toilet_Up','Rub_Cheek_L','Rub_Cheek_R','Paw_Shake','Hairball')
# 骨, 相手の骨（あれば 2 点の間に置く）, 重さの割合, 骨から見た中心のずれ
SEG=[('head',None,9,(0,-.05,.02)),('neck_01','head',5,None),('chest','neck_01',14,(0,0,-.055)),('spine_03','chest',18,(0,0,-.055)),('spine_01','spine_03',17,(0,0,-.055)),('pelvis',None,10,(0,.02,-.03)),('tail_02',None,.8,None),('tail_04',None,.6,None),('tail_06',None,.4,None)]
for s in S: SEG+=[('upperarm'+s,'forearm'+s,3,None),('forearm'+s,'hand'+s,1.5,None),('hand'+s,None,.5,None),('thigh'+s,'calf'+s,5,None),('calf'+s,'foot'+s,2,None),('foot'+s,'toes'+s,.6,None)]
FEET=[('左前','hand_l','finger'),('右前','hand_r','finger'),('左後','foot_l','toe'),('右後','foot_r','toe')]
def hull(P):
    """点を囲む凸形（左回り）"""
    P=sorted({(round(x,6),round(y,6)) for x,y in P})
    def half(P):
        L=[]
        for p in P:
            while len(L)>1 and (L[-1][0]-L[-2][0])*(p[1]-L[-2][1])-(L[-1][1]-L[-2][1])*(p[0]-L[-2][0])<=0: L.pop()
            L.append(p)
        return L[:-1]
    return np.array(half(P)+half(P[::-1]))
def margin(p,P): h=hull(P); e=np.roll(h,-1,0)-h; n=np.stack([-e[:,1],e[:,0]],1)/np.linalg.norm(e,axis=1,keepdims=True); return float((((p-h)*n).sum(1)).min()*K)
def run(nm):
    d=np.load(os.path.join(D,nm+'.npz')); ix={str(k):i for i,k in enumerate(d['names'])}; P,R=d['P'].astype(float),d['R'].astype(float); n=len(P); at=lambda k:P[:,ix[k]]; end=lambda k:at(k)+np.einsum('nij,j->ni',R[:,ix[k]],T[k]-H[k]); X=np.zeros((n,3)); W=0
    for a,b,w,o in SEG:
        q=at(a) if b is None else (.5*(at(a)+at(b)) if o else .55*at(a)+.45*at(b)); X+=w*(q+(np.einsum('nij,j->ni',R[:,ix[a]],np.array(o)) if o else 0)); W+=w
    X/=W; tips=[np.stack([end(f'{f}_0{i}{b[-2:]}') for i in(1,2,3,4)],1) for _,b,f in FEET]; rest=[min(T[f'{f}_0{i}{b[-2:]}'][2] for i in(1,2,3,4)) for _,b,f in FEET]; base=[end(b) for _,b,_ in FEET]; out=[]; cur=None
    for i in range(n):
        up=[j for j in range(4) if (tips[j][i,:,2].min()-rest[j])*K>=3.]; on=[j for j in range(4) if j not in up]
        if not up: cur=None; continue
        m=margin(X[i,:2],np.concatenate([np.concatenate([tips[j][i,:,:2],base[j][i,None,:2]]) for j in on])) if len(on)>1 else -99.; key='・'.join(FEET[j][0] for j in up)
        if cur is None or cur[0]!=key: cur=[key,i/60,i/60,m]; out.append(cur)
        cur[2]=i/60; cur[3]=min(cur[3],m)
    return nm,out
if __name__=='__main__':
    ls=[a for i,a in enumerate(av) if a[0]!='-' and av[i-1]!='--dir'] or STILL; bad=0
    for nm,out in map(run,ls): w=min([o[3] for o in out] or [99.]); bad+=w<-5; print(f"{nm:12s} 余裕の最小 {w:5.0f} mm {'NG' if w<-5 else ''}  "+'  '.join(f'{k} {a:.2f}-{b:.2f}秒 {m:.0f}' for k,a,b,m in out))
    print(len(ls),'本中 指摘なし',len(ls)-bad)
