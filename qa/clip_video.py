"""動きの確認用の動画（Workbench、床に目盛り）。 blender -b 80_cat.blend --python qa/clip_video.py -- 連番の置き場 動作[@視点][:終わりのコマ],... [視点 q] [高さpx 720] [間引き 2] [連番の始まり 0]（視点 face は頭に付いて回る）
その場ループの動作は、床を後ろへ流して足の接地が分かるようにする。連番 PNG を書き、ffmpeg で mp4 にする。"""
import bpy,sys,os,math,numpy as np
from mathutils import Vector
av=sys.argv[sys.argv.index('--')+1:]; d,acts=av[0],av[1].split(','); vw=av[2] if len(av)>2 else 'q'; px=int(av[3]) if len(av)>3 else 480; st=int(av[4]) if len(av)>4 else 2; k0=int(av[5]) if len(av)>5 else 0; os.makedirs(d,exist_ok=True); sc=bpy.context.scene; rig=bpy.data.objects['CatRig']
for x in bpy.data.objects:
    if x.name.startswith('WGT') or x.type=='ARMATURE' or x.name.startswith(('cornea','tearline')): x.hide_render=True
sc.render.engine='BLENDER_WORKBENCH'; sh=sc.display.shading; sh.light='STUDIO'; sh.show_cavity=True; sh.cavity_type='BOTH'; sh.color_type='OBJECT'; sh.show_shadows=True; sc.display.render_aa='8'; col=dict(body=(.62,.55,.47,1),claws=(.9,.85,.75,1),whiskers=(.95,.95,.95,1),teeth=(.95,.93,.85,1),tongue=(.8,.4,.42,1))
for x in bpy.data.objects:
    if x.type=='MESH': x.color=col.get(x.name,(.85,.6,.15,1) if x.name.startswith('eye') else (.6,.6,.6,1))
v,f=[],[]
for i in range(-14,15): y=i*.25; b=len(v); v+=[(-3,y-.004,0),(3,y-.004,0),(3,y+.004,0),(-3,y+.004,0)]; f.append((b,b+1,b+2,b+3))
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__))); from paint import paint
g=bpy.data.meshes.new('ln'); g.from_pydata([(a,b,.0004) for a,b,_ in v],[],f); ln=bpy.data.objects.new('ln',g); sc.collection.objects.link(ln); ln.color=(.62,.66,.70,1); p=bpy.data.meshes.new('fl'); p.from_pydata([(-9,-9,0),(9,-9,0),(9,9,0),(-9,9,0)],[],[(0,1,2,3)]); po=bpy.data.objects.new('fl',p); sc.collection.objects.link(po); po.color=(.44,.48,.52,1)
paint(); sh.color_type='VERTEX'; sc.world=sc.world or bpy.data.worlds.new('w'); sh.background_type='VIEWPORT'; sh.background_color=(.75,.78,.8); cd=bpy.data.cameras.new('c'); cam=bpy.data.objects.new('c',cd); sc.collection.objects.link(cam); sc.camera=cam; cd.type='ORTHO'; cd.clip_start=.01; sc.render.resolution_x=int(px*16/9)//2*2; sc.render.resolution_y=px//2*2; sc.render.image_settings.file_format='PNG'; sc.view_settings.view_transform='Standard'
VD=dict(side=(1,-.08,.10),q=(.8,-1,.32),front=(0.12,-1,.12),back=(.35,1,.4),top=(.001,-.2,1)); k=k0; ad=rig.animation_data or rig.animation_data_create(); cs=None
for a in acts:
    a,_,end=a.partition(':'); a,_,v_=a.partition('@'); v_=v_ or vw; face=v_=='face'; dv=Vector((.30,-1,.04) if face else VD[v_]).normalized(); ac=bpy.data.actions[a]; ad.action=ac; ad.action_slot=ac.slots[0]; n=min(int(ac.frame_end),int(end or 9999)); rep=max(1,round(100/max(n,1))) if ac.use_cyclic and n<100 else 1; sp=ac.get('speed_mps_real',0)/.58
    for r in range(rep):
        for i in range(0,n,st):
            sc.frame_set(i); q=rig.pose.bones['spine_02'].matrix.translation; hm=rig.pose.bones['head'].matrix; hp_=hm.translation; c=Vector((hp_.x,hp_.y-.05,hp_.z-.02)) if face else Vector((q.x,q.y,.23)); cs=c if cs is None or i==0 and r==0 else cs.lerp(c,.35); ln.location.y=((r*n+i)/60*sp)%.25 if sp else round(cs.y/.25)*.25; cam.location=cs+dv*5; cam.rotation_euler=(-dv).to_track_quat('-Z','Y').to_euler(); cd.ortho_scale=.62 if face else 1.45; sc.render.filepath=os.path.join(d,f'{k:05d}.png'); bpy.ops.render.render(write_still=True); k+=1
print('frames',k)
