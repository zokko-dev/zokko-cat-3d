"""操作リグの道具。Blender の中から import しても、コマンドからでも使える。
  焼き込んだ動きの1コマを操作リグへ写す: blender -b CAT.blend --python scripts/rig_tools.py -- match 動作名 コマ OUT.blend
  操作リグの動きを変形骨へ焼く        : blender -b CAT.blend --python scripts/rig_tools.py -- bake 新しい動作名 開始 終了 OUT.blend"""
import bpy,sys,math,numpy as np
from mathutils import Matrix,Vector
R=lambda:bpy.data.objects['CatRig']; A=lambda:bpy.data.objects['CatControls']
FKMAP=[('ctl_hips','pelvis')]+[('fk_'+k,k) for k in('spine_01','spine_02','spine_03','chest','neck_01','neck_02')]+[('ctl_head','head')]
def order():
    o=list(FKMAP)+[('ctl_jaw','jaw')]
    for s in('_l','_r'):
        o+=[('ctl_scapula'+s,'clavicle'+s)]+[('fk_'+k+s,k+s) for k in('upperarm','forearm','hand','thigh','calf','foot')]+[(f'ctl_finger_0{i}{s}',f'finger_0{i}{s}') for i in range(5)]+[(f'ctl_toe_0{i}{s}',f'toe_0{i}{s}') for i in range(1,5)]+[(f'ctl_{k}{s}',k+s) for k in('ear_01','ear_02','lid_up','lid_lo','brow','whisker','lip_corner')]
    return o+[('ctl_'+k,k) for k in('tongue_01','tongue_02','tongue_03','ribcage','belly')]+[(f'ctl_tail_0{i}',f'tail_0{i}') for i in range(1,9)]
def refresh(): A().update_tag(); R().update_tag(); bpy.context.view_layer.update()
def match(frame=None):
    """いまの変形骨の姿勢を操作リグ（FK）へ写す。戻り値=写したあとの最大のずれ(m)"""
    rig,arm=R(),A(); sc=bpy.context.scene; rig['use_controls']=0.
    if frame is not None: sc.frame_set(frame)
    refresh(); D={b.name:b.matrix.copy() for b in rig.pose.bones}; pb=arm.pose.bones; br=rig.pose.bones['ribcage'].get('breathe',0.); pu=rig.pose.bones['head'].get('pupil',.34)
    for k,v in(('spine_ik',0.),('breathe',br)): pb['ctl_chest'][k]=float(v)
    for k,v in(('neck_ik',0.),('hold',0.),('blink_l',0.),('blink_r',0.),('squint_l',0.),('squint_r',0.),('lids_follow',0.),('pupil',pu),('look_follow',1.)): pb['ctl_head'][k]=float(v)
    for k in('curl','side'): pb['ctl_tail'][k]=0.
    for s in('_l','_r'):
        pb['ctl_scapula'+s]['auto']=0.
        for f in'fh':
            for k in('ik','roll','curl','spread','claws'): pb[f'ctl_paw_{f}{s}'][k]=0.
    off=lambda c,d:rig.data.bones[d].matrix_local.inverted()@arm.data.bones[c].matrix_local; pb['ctl_root'].matrix=D['root']@off('ctl_root','root'); refresh()
    for c,d in order():
        if c in pb and d in D: pb[c].matrix=D[d]@off(c,d); refresh()
        if c=='ctl_head':
            for s in('_l','_r'): e=D['eye'+s]; pb['ctl_look'+s].matrix=Matrix.Translation(e.translation+e.to_3x3().col[1].normalized()*.34)@pb['ctl_look'+s].matrix.to_3x3().to_4x4(); refresh()
    for s in('_l','_r'):                                                   # 爪の出し入れは量で写す
        for f,cl,par,L in(('f','fclaw','finger',.0062),('h','hclaw','toe',.0055)):
            q=rig.data.bones[f'{cl}_02{s}']; p=rig.data.bones[f'{par}_02{s}']; rel=(p.matrix_local.inverted()@q.matrix_local); now=D[f'{par}_02{s}'].inverted()@D[f'{cl}_02{s}']; pb[f'ctl_paw_{f}{s}']['claws']=float(min(1,max(0,(now.translation-rel.translation).length/L)))
    refresh(); rig['use_controls']=1.; refresh(); E={b.name:max(abs(b.matrix[i][j]-D[b.name][i][j]) for i in range(3) for j in range(4)) for b in rig.pose.bones if not b.name.startswith(('fur_','fclaw','hclaw','toes','ribcage'))}; w=max(E,key=E.get); return E[w],w
def bake(name,f0,f1):
    """操作リグの結果を変形骨の Action に焼き、use_controls を 0 に戻す"""
    rig=R(); arm=A(); sc=bpy.context.scene; rig['use_controls']=1.; names=[b.name for b in rig.pose.bones]; n=f1-f0+1; Q=np.zeros((n,len(names),4)); L=np.zeros((n,len(names),3)); br=np.zeros(n); pu=np.zeros(n)
    for i in range(n):
        sc.frame_set(f0+i); refresh(); M={b.name:b.matrix.copy() for b in rig.pose.bones}
        for j,k in enumerate(names):
            b=rig.data.bones[k]; m=(b.matrix_local.inverted()@M[k]) if b.parent is None else ((b.parent.matrix_local.inverted()@b.matrix_local).inverted()@M[b.parent.name].inverted()@M[k]); l,q,_=m.decompose(); q=np.array(q); Q[i,j]=-q if i and q@Q[i-1,j]<0 else q; L[i,j]=l
        br[i]=arm.pose.bones['ctl_chest']['breathe']; pu[i]=arm.pose.bones['ctl_head']['pupil']
    a=bpy.data.actions.new(name); a.use_fake_user=True; a.use_frame_range=True; a.frame_start=0; a.frame_end=n-1; sl=a.slots.new(id_type='OBJECT',name='CatRig'); cb=a.layers.new('Base').strips.new(type='KEYFRAME').channelbag(sl,ensure=True); fr=np.arange(n,dtype=float)
    def fc(path,ix,v): f=cb.fcurves.new(path,index=ix); f.keyframe_points.add(n); f.keyframe_points.foreach_set('co',np.stack([fr,v],1).ravel()); f.keyframe_points.foreach_set('interpolation',[1]*n); f.update()
    for j,k in enumerate(names):
        for x in range(4): fc(f'pose.bones["{k}"].rotation_quaternion',x,Q[:,j,x])
        for x in range(3): fc(f'pose.bones["{k}"].location',x,L[:,j,x])
    fc('pose.bones["ribcage"]["breathe"]',0,br); fc('pose.bones["head"]["pupil"]',0,pu); rig['use_controls']=0.; ad=rig.animation_data or rig.animation_data_create(); ad.action=a; ad.action_slot=sl; return a
if __name__=='__main__':
    av=sys.argv[sys.argv.index('--')+1:]
    if av[0]=='match': rig=R(); a=bpy.data.actions[av[1]]; ad=rig.animation_data or rig.animation_data_create(); ad.action=a; ad.action_slot=a.slots[0]; e,w=match(int(av[2])); print('写したあとのずれ 最大 %.4f mm (%s)'%(e*1e3,w)); out=av[3] if len(av)>3 else None
    else: a=bake(av[1],int(av[2]),int(av[3])); print('焼いた',a.name,a.frame_end); out=av[4] if len(av)>4 else None
    if out: bpy.ops.wm.save_as_mainfile(filepath=out)
