"""焼いた歩容（Walk Trot Run Sprint Stalk）から、歩幅・接地率・足の順番・肩甲骨・骨盤・背骨の動きを実寸で測る。 python qa/check_gait.py [build/clips]"""
import sys,os,json,numpy as np
HERE=os.path.dirname(os.path.abspath(__file__)); D=sys.argv[1] if len(sys.argv)>1 else os.path.join(HERE,'..','build','clips'); CM=58.; WITHERS=.43
Z={k:v[2][2] for k,v in json.load(open(os.path.join(D,'..','skeleton.json'))).items()}
for nm,cycles in(('Walk',4),('Trot',4),('Run',2),('Sprint',2),('Stalk',1)):
    d=np.load(os.path.join(D,nm+'.npz')); P,R=d['P'].astype(float),d['R'].astype(float); ix={str(k):i for i,k in enumerate(d['names'])}; n=len(P)-1; T=n/cycles; v=float(d['speed']); on=d['plant'][:n,:,2]<np.array([Z['hand_l']]*2+[Z['foot_l']]*2)+.0015; duty=on.mean(0)
    td=[(np.where(on[:,j]&~np.roll(on[:,j],1))[0][0]%T)/T for j in range(4)]; td=[(x-td[2])%1 for x in td]; M=lambda k:R[:n,ix[k]]
    pitch=lambda k:np.degrees(np.arcsin(np.clip(M(k)[:,2,1],-1,1))); yaw=np.degrees(np.arctan2(-M('pelvis')[:,0,1],M('pelvis')[:,1,1])); roll=np.degrees(np.arcsin(np.clip(M('pelvis')[:,2,0],-1,1))); kap=pitch('chest')-pitch('pelvis'); sc=np.einsum('nji,nj->ni',M('chest'),P[:n,ix['clavicle_l']]-P[:n,ix['chest']])
    print(f"{nm:7s} {v*.58:.2f} m/s  周期 {T/60:.3f} s  歩幅 {v*T/60*.58:.2f} m（体高の {v*T/60/WITHERS:.1f} 倍）  接地 前{duty[:2].mean():.2f} 後{duty[2:].mean():.2f}  着地 左後0 左前{td[0]:.2f} 右後{td[3]:.2f} 右前{td[1]:.2f}  宙 {(~on.any(1)).mean()*100:.0f}%\n"
          f"        肩甲骨 上下 {np.ptp(sc[:,2])*CM:.1f} cm 前後 {np.ptp(sc[:,1])*CM:.1f} cm  骨盤 振り {np.ptp(yaw):.0f}° 傾き {np.ptp(roll):.0f}° 上下 {np.ptp(P[:n,ix['pelvis'],2])*CM:.1f} cm  背骨の屈伸 {np.ptp(kap):.0f}°（{kap.min():.0f}〜{kap.max():.0f}）  頭の上下 {np.ptp(P[:n,ix['head'],2])*CM:.1f} cm")
