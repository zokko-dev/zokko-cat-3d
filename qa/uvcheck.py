"""UV の重なり・はみ出し・部位ごとの面積を調べる。uv run --with numpy python qa/uvcheck.py build/surf.npz"""
import numpy as np, sys
d=np.load(sys.argv[1]); v,f,uv=d['v'],d['f'],d['uv']; c=v[f].mean(1); S=2048; H=np.zeros((S,S),'i4'); hd=(c[:,1]<-.33)&(c[:,2]>.40)&(d['mat']==0)
e=lambda a,b:(a[:,0]*b[:,1]-a[:,1]*b[:,0]); A=np.abs(e(uv[:,1]-uv[:,0],uv[:,2]-uv[:,0]))/2; A3=np.linalg.norm(np.cross(v[f[:,1]]-v[f[:,0]],v[f[:,2]]-v[f[:,0]]),axis=1)/2
P=uv*S
for t in range(len(f)):
    a,b,q=P[t]; lo=np.floor(P[t].min(0)).astype(int).clip(0,S-1); hi=np.ceil(P[t].max(0)).astype(int).clip(0,S); X,Y=np.meshgrid(np.arange(lo[0],hi[0])+.5,np.arange(lo[1],hi[1])+.5); D=(b[0]-a[0])*(q[1]-a[1])-(q[0]-a[0])*(b[1]-a[1])
    if abs(D)<1e-9: continue
    u=((X-a[0])*(q[1]-a[1])-(Y-a[1])*(q[0]-a[0]))/D; w=((Y-a[1])*(b[0]-a[0])-(X-a[0])*(b[1]-a[1]))/D; H[lo[1]:hi[1],lo[0]:hi[0]]+=(u>1e-6)&(w>1e-6)&(u+w<1-1e-6)
print('範囲',uv.min((0,1)).round(3),uv.max((0,1)).round(3),'面積の合計',A.sum().round(3),'埋まり',(H>0).mean().round(3),'重なり',f'{(H>1).sum()/(H>0).sum():.4%}'); r=np.sqrt(A/np.maximum(A3,1e-12))*4096*.58/1000
print('頭 三角形',hd.sum(),'UV面積',A[hd].sum().round(4),'範囲',uv[hd].min((0,1)).round(2),uv[hd].max((0,1)).round(2),'| 画素/mm(実寸,4K) 頭',np.median(1/ (1/r[hd]) ).round(1),'胴',np.median(r[(c[:,1]>-.2)&(c[:,2]>.25)]).round(1),'足先',np.median(r[c[:,2]<.04]).round(1))
