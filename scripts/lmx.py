"""目印の読み込み口（Blender 用）。頭の部品の位置で lm.py に無いものは、head 関節を中心に HS 倍（目の半径の比）して補う。"""
import os,sys,numpy as np
import lm as L
SRC=L.__name__
for _k in dir(L):
    if not _k.startswith('_'): globals()[_k]=getattr(L,_k)
HJ=np.array(getattr(L,'HEAD_W',[0,-.362,.505]),float); HS=float(getattr(L,'HEAD_S',L.EYE_R/.0145))
def hd(*p):
    """原型の頭の上の点 → この猫の頭の上の点"""
    if hasattr(L,'to_work'): q=np.array(p,float); s=-1. if q[0]<0 else 1.; r=np.array(L.to_work(q*[s,1,1]),float); return r*[s,1,1]
    return HJ+(np.array(p,float)-HJ)*HS
def get(names,default):
    """候補の名前のうち lm にある最初のものを返す"""
    for n in names.split():
        if hasattr(L,n): return np.array(getattr(L,n),float)
    return default
