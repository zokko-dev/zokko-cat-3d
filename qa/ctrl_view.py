"""操作リグの見た目：コントロールの形を線の立体にして体と一緒に描く。 blender -b build/50_rig.blend --python qa/ctrl_view.py -- OUT.png [px]"""
import bpy,sys,os,numpy as np,tempfile
from mathutils import Matrix,Vector
av=sys.argv[sys.argv.index('--')+1:]; px=int(av[1]) if len(av)>1 else 900; arm=bpy.data.objects['CatControls']; rig=bpy.data.objects['CatRig']; sc=bpy.context.scene; COL=dict(THEME09=(.95,.85,.15),THEME04=(.25,.45,.95),THEME11=(.75,.35,.95),THEME01=(.9,.15,.12),THEME03=(.1,.75,.3),THEME07=(.1,.8,.85),THEME14=(.95,.55,.1),THEME10=(.5,.5,.5))
vis={b.name for c in arm.data.collections if c.is_visible for b in c.bones}
for b in arm.pose.bones:
    if not b.custom_shape or b.name not in vis: continue
    m=b.custom_shape.data; cu=bpy.data.curves.new(b.name,'CURVE'); cu.dimensions='3D'; cu.bevel_depth=.0007 if b.custom_shape_scale_xyz[0]>.02 else .00035; M=arm.matrix_world@b.matrix@Matrix.LocRotScale(b.custom_shape_translation,b.custom_shape_rotation_euler,b.custom_shape_scale_xyz)
    for e in m.edges: s=cu.splines.new('POLY'); s.points.add(1); [setattr(s.points[i],'co',(*(M@m.vertices[v].co),1)) for i,v in enumerate(e.vertices)]
    o=bpy.data.objects.new('v_'+b.name,cu); sc.collection.objects.link(o); o.color=(*COL.get(b.color.palette,(1,1,1)),1)
sc.render.engine='BLENDER_WORKBENCH'; sh=sc.display.shading; sh.light='STUDIO'; sh.color_type='OBJECT'; sc.display.render_aa='8'; sc.world=sc.world or bpy.data.worlds.new('w'); sh.background_type='VIEWPORT'; sh.background_color=(.75,.78,.8); sh.show_xray=False
for o in bpy.data.objects:
    if o.type=='MESH' and not o.name.startswith('WGT'): o.color=(.62,.57,.5,1)
    if o.type=='ARMATURE' or o.name.startswith('WGT'): o.hide_render=True
cd=bpy.data.cameras.new('c'); cam=bpy.data.objects.new('c',cd); sc.collection.objects.link(cam); sc.camera=cam; cd.type='ORTHO'; cd.clip_start=.01; sc.render.resolution_x=sc.render.resolution_y=px; sc.view_settings.view_transform='Standard'
work = tempfile.TemporaryDirectory()
td = work.name; row=[]
for d,c,s in(((.8,-1,.35),(0,-.12,.30),1.15),((.35,-1,.08),(0,-.48,.52),.30),((.8,-.8,.5),(.06,-.35,.03),.17)):
    d=Vector(d).normalized(); cam.location=Vector(c)+d*4; cam.rotation_euler=(-d).to_track_quat('-Z','Y').to_euler(); cd.ortho_scale=s; f=os.path.join(td,'a.png'); sc.render.filepath=f; bpy.ops.render.render(write_still=True); im=bpy.data.images.load(f); A=np.empty(px*px*4,'f'); im.pixels.foreach_get(A); row.append(A.reshape(px,px,4)[::-1]); bpy.data.images.remove(im)
R=np.concatenate(row,1); h,w,_=R.shape; im=bpy.data.images.new('o',w,h); im.pixels.foreach_set(R[::-1].ravel().astype('f')); im.filepath_raw=av[0]; im.file_format='PNG'; im.save(); print('strip',w,h)
