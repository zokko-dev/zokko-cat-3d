"""補正シェイプの前後を並べて描く。 blender -b build/50_rig.blend --python qa/corr_view.py -- OUT.png [名前(cor_なし),..] [px]
各行: 線形スキニングだけ / 補正あり （横と斜め）"""
import bpy,sys,os,math,numpy as np,tempfile; H=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,os.path.join(H,'..','scripts')); import cordef
from mathutils import Vector,Quaternion
av=sys.argv[sys.argv.index('--')+1:]; out=av[0]; want=av[1].split(',') if len(av)>1 and av[1] else [n[4:] for n,_,_ in cordef.items() if not n.endswith('_r')]; px=int(av[2]) if len(av)>2 else 300
sc=bpy.context.scene; rig=bpy.data.objects['CatRig']; body=bpy.data.objects['body']; sc.render.engine='BLENDER_WORKBENCH'; sh=sc.display.shading; sh.light='STUDIO'; sh.show_cavity=True; sh.cavity_type='BOTH'; sh.color_type='OBJECT'; sc.display.render_aa='8'; body.color=(.62,.55,.47,1); rig.hide_render=True
for o in bpy.data.objects:
    if o.name.startswith('WGT') or o.type=='ARMATURE': o.hide_render=True
sc.world=sc.world or bpy.data.worlds.new('w'); sh.background_type='VIEWPORT'; sh.background_color=(.75,.78,.8); cd=bpy.data.cameras.new('c'); cam=bpy.data.objects.new('c',cd); sc.collection.objects.link(cam); sc.camera=cam; cd.type='ORTHO'; cd.clip_start=.01; sc.render.resolution_x=sc.render.resolution_y=px; sc.view_settings.view_transform='Standard'
work = tempfile.TemporaryDirectory()
td = work.name
kb=body.data.shape_keys.key_blocks; rows=[]; items={n:(b,k) for n,b,k in cordef.items()}
for pb in rig.pose.bones: pb.rotation_mode='QUATERNION'
AXV=dict(X=(1,0,0),Y=(0,1,0),Z=(0,0,1))
for nm in want:
    b,_=items['cor_'+nm]; 
    for pb in rig.pose.bones: pb.rotation_quaternion=(1,0,0,0)
    for k,a,v in b: rig.pose.bones[k].rotation_quaternion=Quaternion(AXV[a],math.radians(v))
    row=[]
    for on in(0,1):
        for d in((1,-.12,.12),(.75,-1,.3),(.7,.9,.35) if 'hip' in nm or 'knee' in nm or 'spine' in nm else (0,-1,.15)):
            for k in kb: 
                if k.name.startswith('cor_'): k.mute=not on
            bpy.context.view_layer.update(); c=rig.pose.bones[b[0][0]].matrix.translation; sp=.17 if len(b)==1 else .30
            if len(b)==1: c=c+Vector((0,0,-.03))
            d=Vector(d).normalized(); cam.location=c+d*4; cam.rotation_euler=(-d).to_track_quat('-Z','Y').to_euler(); cd.ortho_scale=sp*2; f=os.path.join(td,'a.png'); sc.render.filepath=f; bpy.ops.render.render(write_still=True); im=bpy.data.images.load(f); A=np.empty(px*px*4,'f'); im.pixels.foreach_get(A); row.append(A.reshape(px,px,4)[::-1]); bpy.data.images.remove(im)
    rows.append(np.concatenate(row,1))
R=np.concatenate(rows,0); h,w,_=R.shape; im=bpy.data.images.new('o',w,h); im.pixels.foreach_set(R[::-1].ravel().astype('f')); im.filepath_raw=out; im.file_format='PNG'; im.save(); print('strip',w,h)
