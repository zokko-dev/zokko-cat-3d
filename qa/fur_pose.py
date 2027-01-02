"""毛の付いた体で、動きの決まったコマを Cycles(Metal) で描いて 1 枚に並べる。補正シェイプや姿勢を直したあとの確認用。
blender -b build/85_kiji.blend --python qa/fur_pose.py -- OUT.png "動き:コマ:視点[:幅]" ... [--px 420] [--spp 40] [--cols 4]
視点は side sideR front back q qb qbR top low。"""
import bpy,sys,os,tempfile,numpy as np; from mathutils import Vector
av=sys.argv[sys.argv.index('--')+1:]; o=dict(px='420',spp='40',cols='4'); ts=[]; i=1
while i<len(av):
    if av[i][:2]=='--': o[av[i][2:]]=av[i+1]; i+=2
    else: ts.append(av[i].split(':')); i+=1
px=int(o['px']); sc=bpy.context.scene; rig=bpy.data.objects['CatRig']; B=rig.pose.bones
sc.render.engine='CYCLES'; pr=bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type='METAL'; pr.get_devices()
for d in pr.devices: d.use=d.type=='METAL'
sc.cycles.device='GPU'; sc.cycles.samples=int(o['spp']); sc.cycles.use_denoising=True; sc.cycles.max_bounces=6; sc.view_settings.view_transform='AgX'; sc.view_settings.look='AgX - Medium High Contrast'; sc.render.use_persistent_data=True
for x in bpy.data.objects:
    if x.type in('LIGHT','CAMERA') or x.name.startswith('WGT') or x.type=='ARMATURE': x.hide_render=True
w=bpy.data.worlds.new('w'); sc.world=w; w.use_nodes=True; nt=w.node_tree; nt.nodes.clear(); bg=nt.nodes.new('ShaderNodeBackground'); ow=nt.nodes.new('ShaderNodeOutputWorld'); nt.links.new(bg.outputs[0],ow.inputs[0]); bg.inputs[0].default_value=(.62,.70,.80,1); bg.inputs[1].default_value=.75
L=bpy.data.lights.new('k','AREA'); L.energy=70; L.size=1.4; k=bpy.data.objects.new('k',L); sc.collection.objects.link(k); k.location=(1.6,-1.5,2.4); k.rotation_euler=(-k.location+Vector((0,0,.3))).to_track_quat('-Z','Y').to_euler()
m=bpy.data.meshes.new('f'); m.from_pydata([(-6,-6,0),(6,-6,0),(6,6,0),(-6,6,0)],[],[(0,1,2,3)]); f=bpy.data.objects.new('f',m); sc.collection.objects.link(f); mt=bpy.data.materials.new('f'); mt.use_nodes=True; nt=mt.node_tree; nt.nodes.clear(); bs=nt.nodes.new('ShaderNodeBsdfDiffuse'); om=nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(bs.outputs[0],om.inputs[0]); bs.inputs[0].default_value=(.42,.40,.37,1); m.materials.append(mt)
cd=bpy.data.cameras.new('c'); cam=bpy.data.objects.new('c',cd); sc.collection.objects.link(cam); sc.camera=cam; cd.lens=85; sc.render.resolution_x=px; sc.render.resolution_y=int(px*.8)
work = tempfile.TemporaryDirectory()
fp = os.path.join(work.name, 'a.png'); sc.render.filepath=fp
VIEW=dict(side=(1,0,.12),sideR=(-1,0,.12),front=(0,-1,.18),back=(0,1,.40),q=(.75,-1,.35),qb=(.8,1,.45),qbR=(-.8,1,.45),top=(.001,0,1),low=(1,-.35,.02)); im=[]
for t in ts:
    a=bpy.data.actions[t[0]]; rig.animation_data_create(); rig.animation_data.action=a; rig.animation_data.action_slot=a.slots[0]; sc.frame_set(int(t[1])); bpy.context.view_layer.update(); sp=float(t[3]) if len(t)>3 else .95
    c=(B['pelvis'].matrix.translation+B['head'].matrix.translation)/2; c.z=max(.16,c.z*.72); d=Vector(VIEW[t[2]]).normalized(); cam.location=c+d*(sp*85/36); cam.rotation_euler=(-d).to_track_quat('-Z','Y').to_euler(); bpy.ops.render.render(write_still=True); I=bpy.data.images.load(fp,check_existing=False); A=np.empty(I.size[0]*I.size[1]*4,'f'); I.pixels.foreach_get(A); im.append(A.reshape(I.size[1],I.size[0],4)[::-1]); bpy.data.images.remove(I)
n=int(o['cols']); im+=[np.ones_like(im[0])]*(-len(im)%n); R=np.concatenate([np.concatenate(im[i:i+n],1) for i in range(0,len(im),n)],0); h,w_,_=R.shape; I=bpy.data.images.new('o',w_,h); I.pixels.foreach_set(R[::-1].ravel().astype('f')); I.filepath_raw=av[0]; I.file_format='PNG'; I.save(); print('sheet',w_,h)
