"""アニメーター用の操作リグ CatControls。変形骨 CatRig とは別のアーマチュアに分け、FBX には変形骨だけを出せるようにする。
切り替え: CatRig オブジェクトのプロパティ use_controls（0=焼き込んだ動き, 1=操作リグ）。
骨の頭: ctl_=動かすもの, fk_=FK, org_=変形骨と同じ位置の出力, mch_=しくみ（隠す）。"""
import bpy,math,numpy as np
from mathutils import Vector,Matrix,Euler
LUP,LLO=54.,21.; S=(('_l',1),('_r',-1))
def build(rig,J,meta):
    sc=bpy.context.scene
    for o in [o for o in bpy.data.objects if o.name.startswith(('CatControls','WGT_'))]: bpy.data.objects.remove(o)
    ad=bpy.data.armatures.new('CatControls'); arm=bpy.data.objects.new('CatControls',ad); sc.collection.objects.link(arm); bpy.context.view_layer.objects.active=arm; bpy.ops.object.select_all(action='DESELECT'); arm.select_set(True); bpy.ops.object.mode_set(mode='EDIT'); eb=ad.edit_bones; rb=rig.data.bones; made=[]
    def like(n,src,parent=None):
        """変形骨 src と同じ静止姿勢の骨"""
        b=eb.new(n); s=rb[src]; b.head=s.head_local; b.tail=s.tail_local; b.align_roll(s.matrix_local.to_3x3().col[2]); b.parent=eb.get(parent) if parent else None; made.append(n); return b
    def free(n,h,t,parent=None,up=(0,0,1)):
        b=eb.new(n); b.head=Vector(h); b.tail=Vector(t); b.align_roll(Vector(up)); b.parent=eb.get(parent) if parent else None; made.append(n); return b
    H={k:Vector(v[1].tolist()) for k,v in J.items()}; T={k:Vector(v[2].tolist()) for k,v in J.items()}
    # ---------------- 胴
    free('ctl_root',(0,0,0),(0,-.12,0)); like('org_root','root','ctl_root'); mid=(H['pelvis']+H['chest'])/2; free('ctl_cog',mid,mid+Vector((0,-.09,0)),'ctl_root')
    like('ctl_hips','pelvis','ctl_cog'); like('org_pelvis','pelvis','ctl_hips'); like('ctl_chest','chest','ctl_cog'); like('mch_chest','chest','ctl_chest'); sp=['spine_01','spine_02','spine_03']
    m2=(H['spine_02']+H['spine_03'])/2; [free('mch_mid'+x,m2,m2+Vector((0,-.05,0)),p) for x,p in(('A','ctl_hips'),('B','mch_chest'),('','ctl_cog'))]; free('ctl_spine_mid',m2,m2+Vector((0,-.05,0)),'mch_mid')
    for k in sp: like('mch_A_'+k,k,'ctl_hips'); like('mch_B_'+k,k,'mch_chest'); like('mch_P_'+k,k,'ctl_cog'); like('mch_I_'+k,k,'ctl_cog')
    p='ctl_hips'
    for k in sp+['chest']: like('fk_'+k,k,p); p='fk_'+k
    p='org_pelvis'
    for k in sp+['chest']: like('org_'+k,k,p); p='org_'+k
    # ---------------- 首と頭
    p='org_chest'
    for k in('neck_01','neck_02'): like('fk_'+k,k,p); p='fk_'+k
    like('mch_headN','head','fk_neck_02'); like('mch_headC','head','org_chest'); like('mch_headG','head','ctl_cog'); like('mch_headP','head','ctl_cog'); like('ctl_head','head','mch_headP')
    for k in('neck_01','neck_02'): like('mch_A_'+k,k,'org_chest'); like('mch_B_'+k,k,'ctl_head'); like('mch_P_'+k,k,'org_chest'); like('mch_I_'+k,k,'org_chest')
    like('org_neck_01','neck_01','org_chest'); like('org_neck_02','neck_02','org_neck_01'); like('org_head','head','org_neck_02')
    # ---------------- 尾
    p='org_pelvis'; free('ctl_tail',H['tail_01']+Vector((0,.01,.05)),H['tail_01']+Vector((0,.01,.09)),'org_pelvis',(0,-1,0))
    for i in range(1,9): k=f'tail_0{i}'; like('mch_'+k,k,p); like('ctl_'+k,k,'mch_'+k); like('org_'+k,k,'ctl_'+k); p='ctl_'+k
    # ---------------- 顔
    like('ctl_jaw','jaw','org_head'); like('org_jaw','jaw','ctl_jaw'); p='org_jaw'
    for i in range(1,4): k=f'tongue_0{i}'; like('ctl_'+k,k,p); like('org_'+k,k,'ctl_'+k); p='ctl_'+k
    like('ctl_ribcage','ribcage','org_spine_03'); like('org_ribcage','ribcage','ctl_ribcage'); like('ctl_belly','belly','org_spine_01'); like('org_belly','belly','ctl_belly'); eyl=H['eye_l']; axv=Vector(meta['eye_ax']); D_=.34; look=Vector((0,eyl.y+axv.y*D_,eyl.z+axv.z*D_)); free('mch_lookH',look,look+Vector((0,-.03,0)),'org_head'); free('mch_lookG',look,look+Vector((0,-.03,0)),'ctl_cog'); free('mch_look',look,look+Vector((0,-.03,0)),'ctl_root'); free('ctl_look',look,look+Vector((0,-.03,0)),'mch_look')
    for s,g in S:
        q=H['eye'+s]+Vector((axv.x*g,axv.y,axv.z))*D_; free('ctl_look'+s,q,q+Vector((0,-.02,0)),'ctl_look'); like('mch_eye'+s,'eye'+s,'org_head'); like('org_eye'+s,'eye'+s,'mch_eye'+s)
        for k in('lid_up','lid_lo'): like('mch_'+k+s,k+s,'org_head'); like('ctl_'+k+s,k+s,'mch_'+k+s); like('org_'+k+s,k+s,'ctl_'+k+s)
        for k in('brow','whisker'): like('ctl_'+k+s,k+s,'org_head'); like('org_'+k+s,k+s,'ctl_'+k+s)
        like('mch_lip_corner'+s,'lip_corner'+s,'org_head'); like('ctl_lip_corner'+s,'lip_corner'+s,'mch_lip_corner'+s); like('org_lip_corner'+s,'lip_corner'+s,'ctl_lip_corner'+s)
        like('ctl_ear_01'+s,'ear_01'+s,'org_head'); like('org_ear_01'+s,'ear_01'+s,'ctl_ear_01'+s); like('ctl_ear_02'+s,'ear_02'+s,'ctl_ear_01'+s); like('org_ear_02'+s,'ear_02'+s,'ctl_ear_02'+s)
        # ---------------- 前脚・後ろ脚（同じ作り）
        like('mch_scap'+s,'clavicle'+s,'org_chest'); like('ctl_scapula'+s,'clavicle'+s,'mch_scap'+s); like('org_clavicle'+s,'clavicle'+s,'ctl_scapula'+s)
        for f,(a,b,c,base,tip) in dict(f=('upperarm','forearm','hand','ctl_scapula'+s,'finger_02'),h=('thigh','calf','foot','org_pelvis','toe_02')).items():
            knee=H[b+s]; u=(H[c+s]-H[a+s]); w=knee-H[a+s]; pl=(w-u*(w.dot(u)/u.dot(u))).normalized(); piv=T[c+s]; x=piv.x; yt=T[tip+s].y; paw='ctl_paw_'+f+s
            free(paw,(x,piv.y,0),(x,piv.y-.07,0),'ctl_root'); free('mch_tip_'+f+s,(x,yt,0),(x,yt-.03,0),paw); free('mch_ball_'+f+s,piv,piv+Vector((0,-.03,0)),'mch_tip_'+f+s); like('mch_wrist_'+f+s,c+s,'mch_ball_'+f+s); like('ctl_roll_'+f+s,c+s,'mch_wrist_'+f+s); like('mch_end_'+f+s,c+s,'ctl_roll_'+f+s)
            like('mch_ik_'+a+s,a+s,base); like('mch_ik_'+b+s,b+s,'mch_ik_'+a+s); eb['mch_ik_'+b+s].tail=H[c+s]; pp=knee+pl*.20; free(('ctl_elbow' if f=='f' else 'ctl_knee')+s,pp,pp+Vector((0,.03 if f=='f' else -.03,0)),'ctl_cog')
            like('fk_'+a+s,a+s,base); like('fk_'+b+s,b+s,'fk_'+a+s); like('fk_'+c+s,c+s,'fk_'+b+s); like('org_'+a+s,a+s,'org_clavicle'+s if f=='f' else 'org_pelvis'); like('org_'+b+s,b+s,'org_'+a+s); like('org_'+c+s,c+s,'org_'+b+s)
            free('mch_digK_'+f+s,piv,piv+Vector((0,-.03,0)),'fk_'+c+s); free('mch_digI_'+f+s,piv,piv+Vector((0,-.03,0)),'mch_tip_'+f+s); free('mch_dig_'+f+s,piv,piv+Vector((0,-.03,0)),'ctl_root')
            if f=='h': like('org_toes'+s,'toes'+s,'mch_dig_h'+s); like('org_hclaw'+s,'hclaw'+s,'org_toes'+s)
            for i in range(0 if f=='f' else 1,5):
                k=f"{'finger' if f=='f' else 'toe'}_0{i}{s}"; cl=f"{'fclaw' if f=='f' else 'hclaw'}_0{i}{s}"; like('mch_'+k,k,('org_hand'+s) if i==0 else ('mch_dig_'+f+s) if f=='f' else 'org_toes'+s); like('ctl_'+k,k,'mch_'+k); like('org_'+k,k,'ctl_'+k); like('org_'+cl,cl,'org_'+k)
        a=H['clavicle'+s]; free('mch_aimF'+s,a,H['hand'+s],'org_chest')
        free('mch_wrT'+s,H['hand'+s],H['hand'+s]+Vector((0,0,.02)),'ctl_root')
    for n_,p_ in(('fur_pelvis','pelvis'),('fur_spine','spine_02'),('fur_chest','chest'),('fur_neck','neck_01')): like('org_'+n_,n_,'org_'+p_)
    for b in eb: b.use_connect=False
    bpy.ops.object.mode_set(mode='OBJECT'); pb=arm.pose.bones
    for b in pb: b.rotation_mode='QUATERNION' if b.name.startswith(('ctl_','fk_')) else 'XYZ'
    for b in ad.bones: b.use_deform=False
    # ---------------- 制約とドライバ
    def con(b,t,sub,**k):
        c=pb[b].constraints.new(t); c.target=arm; c.subtarget=sub
        for a,v in k.items(): setattr(c,a,v)
        return c
    def prop(b,n,v,lo,hi,d): pb[b][n]=float(v); pb[b].id_properties_ui(n).update(min=lo,max=hi,soft_min=lo,soft_max=hi,description=d)
    def drv(owner,path,ex,vars_,idx=-1):
        f=owner.driver_add(path,idx) if idx>=0 else owner.driver_add(path); D=f.driver; D.type='SCRIPTED'
        for n,k in vars_.items():
            v=D.variables.new(); v.name=n
            if k[0]=='p': v.type='SINGLE_PROP'; v.targets[0].id=arm; v.targets[0].data_path=f'pose.bones["{k[1]}"]["{k[2]}"]'
            elif k[0]=='rig': v.type='SINGLE_PROP'; v.targets[0].id=rig; v.targets[0].data_path=k[1]
            else: v.type='TRANSFORMS'; t=v.targets[0]; t.id=arm; t.bone_target=k[1]; t.transform_type=k[2]; t.rotation_mode=k[3] if len(k)>3 else 'AUTO'; t.transform_space='LOCAL_SPACE'
        D.expression=ex; return f
    CS={}
    prop('ctl_chest','spine_ik',1,0,1,'背骨：0=FK, 1=IK（胸を動かすと背骨が曲がり伸びる）'); prop('ctl_chest','spine_stretch',1,0,1,'背骨の伸び：0=長さを保つ, 1=自由に伸びる'); prop('ctl_chest','breathe',0,0,1.5,'呼吸：0=吐く, 1=吸う')
    prop('ctl_head','neck_ik',1,0,1,'首：0=FK（fk_neck）, 1=頭を動かすと首が付いて曲がる'); prop('ctl_head','hold',0,0,1,'頭の向きを体から切り離す（歩いても頭が揺れない）'); prop('ctl_head','look_follow',1,0,1,'視線の的：1=頭に付いて動く, 0=体の空間に残る'); prop('ctl_head','pupil',.34,0,1,'瞳孔：0=細い縦長, 1=大きく丸い'); prop('ctl_head','blink_l',0,-.35,1,'左目を閉じる'); prop('ctl_head','blink_r',0,-.35,1,'右目を閉じる'); prop('ctl_head','squint_l',0,0,1,'左の下まぶたを上げる'); prop('ctl_head','squint_r',0,0,1,'右の下まぶたを上げる'); prop('ctl_head','lids_follow',1,0,1,'まぶたが視線の上下に付いて動く量')
    prop('ctl_tail','curl',0,-1,1,'尾全体を上(+)下(-)へ巻く'); prop('ctl_tail','side',0,-1,1,'尾全体を左(+)右(-)へ巻く'); prop('ctl_tail','tip',.5,0,1,'巻きの偏り：0=根元, 1=先')
    c=con('mch_chest','LIMIT_DISTANCE','ctl_hips',distance=(H['chest']-H['pelvis']).length*1.0,limit_mode='LIMITDIST_INSIDE'); drv(c,'influence','1-s',{'s':('p','ctl_chest','spine_stretch')})
    con('mch_mid','COPY_TRANSFORMS','mch_midA'); con('mch_mid','COPY_TRANSFORMS','mch_midB',influence=.5)
    for k,w in(('spine_01',.0),('spine_02',.26),('spine_03',.72)):
        con('mch_P_'+k,'COPY_TRANSFORMS','mch_A_'+k)
        if w: con('mch_P_'+k,'COPY_TRANSFORMS','mch_B_'+k,influence=w); con('mch_P_'+k,'COPY_LOCATION','ctl_spine_mid',use_offset=True,owner_space='LOCAL_WITH_PARENT',target_space='LOCAL_OWNER_ORIENT',influence=.9)
    con('mch_P_neck_01','COPY_TRANSFORMS','mch_A_neck_01'); con('mch_P_neck_02','COPY_TRANSFORMS','mch_A_neck_02'); con('mch_P_neck_02','COPY_TRANSFORMS','mch_B_neck_02',influence=.52)
    for a,b in(('spine_01','mch_P_spine_02'),('spine_02','mch_P_spine_03'),('spine_03','mch_chest'),('neck_01','mch_P_neck_02'),('neck_02','ctl_head')): con('mch_I_'+a,'COPY_TRANSFORMS','mch_P_'+a); con('mch_I_'+a,'DAMPED_TRACK',b,track_axis='TRACK_Y')
    for k in sp+['chest']: con('org_'+k,'COPY_TRANSFORMS','fk_'+k); c=con('org_'+k,'COPY_TRANSFORMS',('mch_I_'+k) if k!='chest' else 'mch_chest'); drv(c,'influence','a',{'a':('p','ctl_chest','spine_ik')})
    for k in('neck_01','neck_02'): con('org_'+k,'COPY_TRANSFORMS','fk_'+k); c=con('org_'+k,'COPY_TRANSFORMS','mch_I_'+k); drv(c,'influence','a',{'a':('p','ctl_head','neck_ik')})
    con('org_head','COPY_TRANSFORMS','ctl_head'); con('mch_headP','COPY_TRANSFORMS','mch_headN'); c=con('mch_headP','COPY_TRANSFORMS','mch_headC'); drv(c,'influence','a',{'a':('p','ctl_head','neck_ik')}); c=con('mch_headP','COPY_ROTATION','mch_headG'); drv(c,'influence','a',{'a':('p','ctl_head','hold')})
    # 尾の巻き：骨ごとの角度を配る（局所 X=上下, Z=左右）
    sx=1 if ad.bones['mch_tail_04'].matrix_local.to_3x3().col[0].x>0 else -1
    for i in range(1,9):
        k=f'mch_tail_0{i}'; w=f'(1+(t-.5)*{(i-4.5)/3.5*1.7:.4f})'; vs={'t':('p','ctl_tail','tip')}; drv(pb[k],'rotation_euler',f'c*{sx*math.radians(36):.4f}*{w}+m*.125',dict(vs,c=('p','ctl_tail','curl'),m=('t','ctl_tail','ROT_X','SWING_TWIST_X')),0); zz=ad.bones[k].matrix_local.to_3x3().col[2]; sz=-1 if zz.z>0 else 1; drv(pb[k],'rotation_euler',f's*{sz*math.radians(34):.4f}*{w}',dict(vs,s=('p','ctl_tail','side')),2)
    con('mch_look','COPY_TRANSFORMS','mch_lookG'); c=con('mch_look','COPY_TRANSFORMS','mch_lookH'); drv(c,'influence','a',{'a':('p','ctl_head','look_follow')}); lw=Vector(meta['lid_l'])
    for s,g in S:
        con('mch_eye'+s,'DAMPED_TRACK','ctl_look'+s,track_axis='TRACK_Y'); c=pb['mch_eye'+s].constraints.new('LIMIT_ROTATION'); c.owner_space='LOCAL'; c.use_limit_x=c.use_limit_z=True; c.min_x=c.min_z=-math.radians(24); c.max_x=c.max_z=math.radians(24)
        axs=Vector((lw.x*-1,lw.y,lw.z))*-1 if g<0 else lw
        for k,cl,fo,ex in(('lid_up',LUP,.62,'b'),('lid_lo',-LLO,.38,'max(-.35,b+q*(1-max(b,0)))')):
            sg=1 if ad.bones['mch_'+k+s].matrix_local.to_3x3().col[0].dot(axs)>0 else -1; ex_=ad.bones['mch_eye'+s].matrix_local.to_3x3().col[0].x; se=1 if ex_>0 else -1
            drv(pb['mch_'+k+s],'rotation_euler',f'{sg}*({math.radians(cl):.5f}*({ex})+{fo*se*(1 if g>0 else 1)*(1 if axs.x>0 else -1):.3f}*e*f*(1-clamp(b,0,1)))',{'b':('p','ctl_head','blink'+s),**({'q':('p','ctl_head','squint'+s)} if 'q' in ex else {}),'f':('p','ctl_head','lids_follow'),'e':('t','mch_eye'+s,'ROT_X','SWING_TWIST_X')},0)
        # 口角はあごの開きに3割ほど付いて行く
        con('mch_lip_corner'+s,'ARMATURE',None) if False else None; c=pb['mch_lip_corner'+s].constraints.new('ARMATURE')
        for t_,w_ in(('org_head',.66),('org_jaw',.34)): tt=c.targets.new(); tt.target=arm; tt.subtarget=t_; tt.weight=w_
        # 肩甲骨：足の位置を追って自動で滑る＋手で動かせる
        prop('ctl_scapula'+s,'auto',1,0,1,'肩甲骨が前足に付いて自動で回る量'); con('mch_aimF'+s,'DAMPED_TRACK','mch_wrT'+s,track_axis='TRACK_Y'); con('mch_wrT'+s,'COPY_LOCATION','mch_end_f'+s); c=con('mch_scap'+s,'COPY_ROTATION','mch_aimF'+s,owner_space='LOCAL_WITH_PARENT',target_space='LOCAL_OWNER_ORIENT'); drv(c,'influence','a*k*.40',{'a':('p','ctl_scapula'+s,'auto'),'k':('p','ctl_paw_f'+s,'ik')})
        for f,(a,b,c_) in dict(f=('upperarm','forearm','hand'),h=('thigh','calf','foot')).items():
            paw='ctl_paw_'+f+s; prop(paw,'ik',1,0,1,'0=FK, 1=IK'); prop(paw,'roll',0,-70,110,'かかとを上げる(+)／寝かせる(-)。45度を超えると爪先立ち'); prop(paw,'curl',0,-1,1,'指を曲げる(+)／反らす(-)'); prop(paw,'spread',0,-.3,1,'指を開く'); prop(paw,'claws',0,0,1,'爪を出す')
            sgn=1 if ad.bones['mch_ball_'+f+s].matrix_local.to_3x3().col[0].x>0 else -1; R={'r':('p',paw,'roll')}
            drv(pb['mch_ball_'+f+s],'rotation_euler',f'{sgn}*radians(clamp(r,-70,45))',R,0); drv(pb['mch_tip_'+f+s],'rotation_euler',f'{sgn}*radians(max(0,r-45))',R,0)
            ik=con('mch_ik_'+b+s,'IK','mch_end_'+f+s,chain_count=2,use_tail=True,use_stretch=False); pole=('ctl_elbow' if f=='f' else 'ctl_knee')+s; ik.pole_target=arm; ik.pole_subtarget=pole; ik.pole_angle=pole_angle(ad.bones['mch_ik_'+a+s],ad.bones['mch_ik_'+b+s],ad.bones[pole].head_local)
            I={'a':('p',paw,'ik')}
            for k,src in((a,'mch_ik_'+a+s),(b,'mch_ik_'+b+s),(c_,'mch_end_'+f+s)): con('org_'+k+s,'COPY_TRANSFORMS','fk_'+k+s); q=con('org_'+k+s,'COPY_TRANSFORMS',src); drv(q,'influence','a',I)
            con('mch_dig_'+f+s,'COPY_TRANSFORMS','mch_digK_'+f+s); q=con('mch_dig_'+f+s,'COPY_TRANSFORMS','mch_digI_'+f+s); drv(q,'influence','a',I)
            for i in range(0 if f=='f' else 1,5):
                k=f"mch_{'finger' if f=='f' else 'toe'}_0{i}{s}"; cl=f"org_{'fclaw' if f=='f' else 'hclaw'}_0{i}{s}"; M=ad.bones[k].matrix_local.to_3x3(); sx_=1 if M.col[0].x>0 else -1; sz_=1 if M.col[2].z>0 else -1; sp_=(i-2.5)*g if i else -.6*g
                drv(pb[k],'rotation_euler',f'{sx_}*{math.radians(34):.4f}*c',{'c':('p',paw,'curl')},0); drv(pb[k],'rotation_euler',f'{sz_*math.radians(13)*sp_:.5f}*p',{'p':('p',paw,'spread')},2)
                L=(.0062 if f=='f' else .0055)*(.6 if i==0 else 1); drv(pb[cl],'location',f'{L}*e',{'e':('p',paw,'claws')},1); mx=ad.bones[cl].matrix_local.to_3x3().col[0].x; drv(pb[cl],'rotation_euler',f'{-math.radians(10)*(1 if mx>0 else -1):.4f}*e',{'e':('p',paw,'claws')},0)
    for i,a in enumerate((.014,.010,.004)): drv(pb['org_ribcage'],'scale',f'1+{a}*b',{'b':('p','ctl_chest','breathe')},i)
    # ---------------- 変形骨へ渡す
    rig['use_controls']=0.; rig.id_properties_ui('use_controls').update(min=0.,max=1.,description='0=焼き込んだ動き（Action）, 1=操作リグ CatControls')
    for b in rig.pose.bones:
        if 'org_'+b.name not in pb: print('  !! org なし',b.name); continue
        for c in [c for c in b.constraints if c.name=='controls']: b.constraints.remove(c)
        c=b.constraints.new('COPY_TRANSFORMS'); c.name='controls'; c.target=arm; c.subtarget='org_'+b.name; drv(c,'influence','u',{'u':('rig','["use_controls"]')})
    U=('rig','["use_controls"]')
    for ob in bpy.data.objects:                                       # モーフも切り替えに従う
        if ob.type!='MESH' or not ob.data.shape_keys: continue
        for key,src,ctl in(('breathe',('rig','pose.bones["ribcage"]["breathe"]'),('p','ctl_chest','breathe')),('pupil_dilate',('rig','pose.bones["head"]["pupil"]'),('p','ctl_head','pupil'))):
            kb=ob.data.shape_keys.key_blocks.get(key)
            if kb: kb.driver_remove('value'); drv(kb,'value','b*(1-u)+c*u',{'b':src,'c':ctl,'u':U})
    dress(arm,ad,pb); arm.show_in_front=True; ad.display_type='WIRE'; arm.hide_render=True; print('controls',sum(n.startswith(('ctl_','fk_')) for n in made),'all bones',len(made)); return arm
def pole_angle(b0,b1,pole):
    n=(b1.tail_local-b0.head_local).cross(pole-b0.head_local); v=n.cross(b0.tail_local-b0.head_local); u=b0.matrix_local.to_3x3().col[0]; ax=b0.tail_local-b0.head_local; a=u.angle(v)
    return -a if u.cross(v).angle(ax)<1 else a
# ================================================= 見た目（形・色・グループ）
def dress(arm,ad,pb):
    col=bpy.data.collections.get('WGT') or bpy.data.collections.new('WGT')
    if col.name not in bpy.context.scene.collection.children: bpy.context.scene.collection.children.link(col)
    def shape(n,v,e):
        m=bpy.data.meshes.new('WGT_'+n); m.from_pydata(v,e,[]); o=bpy.data.objects.new('WGT_'+n,m); col.objects.link(o); o.hide_render=True; return o
    ring=lambda ax,r=1.,k=28,o=(0,0,0):[tuple(o[j]+r*(0. if j==ax else math.cos(2*math.pi*i/k) if j==(ax+1)%3 else math.sin(2*math.pi*i/k)) for j in range(3)) for i in range(k)]
    loop=lambda k,b=0:[(b+i,b+(i+1)%k) for i in range(k)]
    circ=shape('circle',ring(1),loop(28)); circz=shape('ring_floor',ring(2),loop(28)); ball=shape('ball',ring(0)+ring(1)+ring(2),loop(28)+loop(28,28)+loop(28,56)); sq=shape('box',[(x,y,z) for x in(-1,1) for y in(-1,1) for z in(-1,1)],[(0,1),(0,2),(0,4),(1,3),(1,5),(2,3),(2,6),(3,7),(4,5),(4,6),(5,7),(6,7)]); dia=shape('diamond',[(0,0,1),(0,0,-1),(1,0,0),(-1,0,0),(0,1,0),(0,-1,0)],[(0,2),(0,3),(0,4),(0,5),(1,2),(1,3),(1,4),(1,5),(2,4),(4,3),(3,5),(5,2)])
    root=shape('root',ring(2)+[(0,1.45,0),(-.25,1.05,0),(.25,1.05,0)],loop(28)+[(28,29),(28,30),(29,30)]); foot=shape('paw',[(-1,-.6,0),(-1,1,0),(-.6,1.35,0),(.6,1.35,0),(1,1,0),(1,-.6,0)],loop(6)); eye=shape('eye',ring(1,1.)+ring(1,.35),loop(28)+loop(28,28)); curl=shape('curl',[(math.cos(a)*r,0,math.sin(a)*r) for a,r in((t*4*math.pi/40,.25+.75*t/40) for t in range(41))],[(i,i+1) for i in range(40)]); vane=shape('vane',[(0,0,0),(0,.8,0),(-.3,1.1,0),(0,1.4,0),(.3,1.1,0)],[(0,1),(1,2),(2,3),(3,4),(4,1)])
    for o in col.objects: o.hide_viewport=False
    lc=bpy.context.view_layer.layer_collection.children.get('WGT'); 
    if lc: lc.exclude=True
    P={'body':('THEME09','胴体'),'head':('THEME04','頭と首'),'face':('THEME11','顔'),'left':('THEME01','左の脚'),'right':('THEME03','右の脚'),'tail':('THEME07','尾'),'fk':('THEME10','FK'),'digits':('THEME14','指'),'mch':('DEFAULT','しくみ（隠す）')}
    for c in list(ad.collections): ad.collections.remove(c)
    bc={k:ad.collections.new(v[1]) for k,v in P.items()}
    def put(n,grp,shp,s=(1,1,1),t=(0,0,0),r=(0,0,0),w=1.6):
        if n not in pb: return
        b=pb[n]; b.custom_shape=shp; b.use_custom_shape_bone_size=False; b.custom_shape_scale_xyz=s if isinstance(s,tuple) else (s,)*3; b.custom_shape_translation=t; b.custom_shape_rotation_euler=Euler(r); b.custom_shape_wire_width=w; bc[grp].assign(ad.bones[n]); b.color.palette=P[grp][0]; done.add(n)
    done=set(); put('ctl_root','body',root,.26,w=2.4); put('ctl_cog','body',sq,(.085,.05,.012),(0,0,.095)); put('ctl_hips','body',circ,.125,(0,.02,-.05),w=2.2); put('ctl_chest','body',circ,.125,(0,.02,-.06),w=2.2); put('ctl_spine_mid','body',circ,.105,(0,0,-.06)); put('ctl_ribcage','body',sq,(.075,.045,.05),(0,.06,0)); put('ctl_belly','body',ball,.022,(0,.05,0))
    put('ctl_head','head',circ,.085,(0,.05,.0),w=2.4); [put('fk_'+k,'head',circ,.068) for k in('neck_01','neck_02')]
    for k in('spine_01','spine_02','spine_03','chest'): put('fk_'+k,'fk',circ,.10,(0,.03,-.05))
    put('ctl_tail','tail',curl,.030); [put(f'ctl_tail_0{i}','tail',circ,.030-.0015*i,(0,.012,0)) for i in range(1,9)]
    put('ctl_look','face',eye,(.05,1,.022),w=2.); put('ctl_jaw','face',circ,.016,(0,.045,-.008)); [put(f'ctl_tongue_0{i}','face',dia,.0045) for i in(1,2,3)]
    for s,side in(('_l','left'),('_r','right')):
        put('ctl_look'+s,'face',eye,.012); put('ctl_scapula'+s,side,vane,.055,(0,-.02,.0),(math.pi/2,0,0)); [put('ctl_ear_0'+i+s,'face',circ,r) for i,r in(('1',.026),('2',.017))]; put('ctl_lid_up'+s,'face',dia,.0035,(0,.022,0)); put('ctl_lid_lo'+s,'face',dia,.0035,(0,.022,0)); put('ctl_brow'+s,'face',dia,.0045,(0,.012,0)); put('ctl_whisker'+s,'face',ball,.008,(0,.012,0)); put('ctl_lip_corner'+s,'face',dia,.004,(0,.010,0))
        put('ctl_paw_f'+s,side,foot,(.034,.040,1),w=2.4); put('ctl_paw_h'+s,side,foot,(.034,.044,1),w=2.4); put('ctl_roll_f'+s,side,circ,.026,(0,-.004,0)); put('ctl_roll_h'+s,side,circ,.028,(0,-.004,0)); put('ctl_elbow'+s,side,dia,.012); put('ctl_knee'+s,side,dia,.012)
        for k,r in(('upperarm',.045),('forearm',.034),('hand',.028),('thigh',.060),('calf',.040),('foot',.030)): put('fk_'+k+s,'fk',circ,r,(0,.03,0))
        for i in range(5): put(f'ctl_finger_0{i}{s}','digits',circ,.0125,(0,.008,0)); put(f'ctl_toe_0{i}{s}','digits',circ,.0120,(0,.008,0))
    for b in ad.bones:
        if b.name not in done: bc['mch'].assign(b)
    bc['mch'].is_visible=False; bc['fk'].is_visible=False
