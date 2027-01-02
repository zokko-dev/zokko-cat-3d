"""選んだ動作のコマを一枚に並べる（Workbench）。 blender -b build/80_cat.blend --python qa/pose_sheet.py -- OUT.png "動作:コマ:視点[:幅[:見る骨]]"（動作 REST=静止姿勢） ... [--px 330] [--cols 4] [--mat 0|1]
視点は side、front、back、top など。face で始まる視点は頭に追従する。コマは 0〜1 の小数なら長さに対する割合。動作名とコマ番号は OUT.png.json に保存する。qa/label.py で画像に追加できる。"""
import bpy,sys,os,json,tempfile,numpy as np
from mathutils import Vector
av=sys.argv[sys.argv.index('--')+1:]; out=av[0]; o=dict(px='330',cols='4',col=''); ts=[]; i=1
while i<len(av):
    if av[i][:2]=='--': o[av[i][2:]]=av[i+1]; i+=2
    else: ts.append(av[i]); i+=1
px,cols=int(o['px']),int(o['cols']); sc=bpy.context.scene; rig=bpy.data.objects['CatRig']
for x in bpy.data.objects:
    if x.name.startswith(('WGT','cornea','tearline')) or x.type=='ARMATURE': x.hide_render=True
sc.render.engine='BLENDER_WORKBENCH'; sh=sc.display.shading; sh.light='STUDIO'; sh.show_cavity=True; sh.cavity_type='WORLD'; sh.color_type='OBJECT'; sc.display.render_aa='8'; sh.show_shadows=False
col=dict(body=(.60,.53,.45,1),claws=(.9,.85,.75,1),whiskers=(.95,.95,.95,1),teeth=(.95,.93,.85,1),tongue=(.8,.4,.42,1),gums=(.7,.35,.36,1))
for x in bpy.data.objects:
    if x.type=='MESH': x.color=col.get(x.name,(.80,.55,.12,1) if x.name.startswith('eye') else (.6,.6,.6,1))
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__))); from paint import paint; paint()
sh.color_type='VERTEX'
g=bpy.data.meshes.new('fl'); g.from_pydata([(-4,-4,0),(4,-4,0),(4,4,0),(-4,4,0)],[],[(0,1,2,3)]); go=bpy.data.objects.new('floor_',g); sc.collection.objects.link(go); go.color=(.40,.45,.50,1); fa_=g.color_attributes.new('c_','FLOAT_COLOR','CORNER'); fa_.data.foreach_set('color',np.tile(np.array([.40,.45,.50,1],'f'),4))
sc.world=sc.world or bpy.data.worlds.new('w'); sh.background_type='VIEWPORT'; sh.background_color=(.75,.78,.8); cd=bpy.data.cameras.new('c'); cam=bpy.data.objects.new('c',cd); sc.collection.objects.link(cam); sc.camera=cam; cd.type='ORTHO'; cd.clip_start=.01; cd.clip_end=50
sc.render.resolution_x=sc.render.resolution_y=px; sc.render.image_settings.file_format='PNG'; sc.view_settings.view_transform='Standard'
VD=dict(side=(1,0,.06),sideR=(-1,0,.06),front=(0,-1,.10),back=(0,1,.25),q=(.75,-1,.35),qb=(.8,1,.45),qR=(-.75,-1,.35),qbR=(-.8,1,.45),top=(0.001,0,1),under=(.3,-.4,-1),face=(.25,-1,.05),faceF=(0,-1,.0),faceS=(1,-.05,.05),faceQ=(.8,-1,.12),faceL=(.35,-1,-.22))
im=[]
work = tempfile.TemporaryDirectory()
td = work.name; lb=[]; ad=rig.animation_data or rig.animation_data_create()
for t in ts:
    p=t.split(':'); a,f,vw=p[0],float(p[1]),p[2]; sp=float(p[3]) if len(p)>3 and p[3] else (.17 if vw[:4]=='face' else .46); ac=bpy.data.actions.get(a)
    if a=='REST':
        ad.action=None
        for pb in rig.pose.bones: pb.location=(0,0,0); pb.rotation_quaternion=(1,0,0,0); pb.rotation_euler=(0,0,0); pb.scale=(1,1,1)
        sc.frame_set(0)
    else: ad.action=ac; ad.action_slot=ac.slots[0]; f=f*ac.frame_end if '.' in p[1] else f; sc.frame_set(int(round(f)))
    bn=p[4] if len(p)>4 else ('head' if vw[:4]=='face' else None); M=rig.pose.bones[bn].matrix if bn else None
    if vw[:4]=='face': c=M@Vector((0,.05,0)); d=(M.to_3x3()@rig.data.bones['head'].matrix_local.to_3x3().inverted())@Vector(VD[vw]).normalized()
    elif bn: c=M.translation.copy(); d=Vector(VD[vw]).normalized()
    else:
        vs=[rig.pose.bones[k].matrix.translation for k in('pelvis','chest','head','hand_l','hand_r','foot_l','foot_r','tail_04')]; c=Vector([(min(v[i] for v in vs)+max(v[i] for v in vs))/2 for i in range(3)]); d=Vector(VD[vw]).normalized()
    cam.location=c+d*5; cam.rotation_euler=(-d).to_track_quat('-Z','Y').to_euler(); cd.ortho_scale=sp*2; go.hide_render=vw=='under'; fp=os.path.join(td,'a.png'); sc.render.filepath=fp; bpy.ops.render.render(write_still=True); I=bpy.data.images.load(fp,check_existing=False); A=np.empty(px*px*4,'f'); I.pixels.foreach_get(A); im.append(A.reshape(px,px,4)[::-1]); bpy.data.images.remove(I); lb.append(f'{a} {int(round(f))}')
while len(im)%cols: im.append(np.ones_like(im[0]))
R=np.concatenate([np.concatenate(im[i:i+cols],1) for i in range(0,len(im),cols)],0); h,w,_=R.shape; I=bpy.data.images.new('o',w,h); I.pixels.foreach_set(R[::-1].ravel().astype('f')); I.filepath_raw=out; I.file_format='PNG'; I.save(); json.dump(dict(px=px,cols=cols,labels=lb),open(out+'.json','w')); print('sheet',w,h)
