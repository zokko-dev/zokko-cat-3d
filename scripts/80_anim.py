"""動きを標本化して Blender の Action へ焼き込む（60fps、CatRig の変形骨に直接）。
blender -b IN.blend --python scripts/80_anim.py -- OUT.blend [--only A,B] [--bodyonly]
Action 1つにスロット1つ（CatRig）。呼吸と瞳孔は CatRig の骨のプロパティ ribcage["breathe"], head["pupil"] に入り、シェイプキーはドライバで追従する。"""
import sys,os,subprocess,shutil,json; HERE=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,HERE)
import bpy,numpy as np
av=sys.argv[sys.argv.index('--')+1:]; dst=os.path.abspath(av[0]); BD=os.path.dirname(dst); PX='proxy_' if os.path.basename(dst).startswith('proxy_') else ''; only=av[av.index('--only')+1].split(',') if '--only' in av else []
SCALE=.58; rig=bpy.data.objects['CatRig']
def compute():
    env=dict(os.environ,KIJI_BUILD=BD,KIJI_PX=PX); uv=shutil.which('uv') or os.path.expanduser('~/.local/bin/uv')
    r=subprocess.run([uv,'run','--quiet','--python','3.12','--with','numpy','python',os.path.join(HERE,'bake_clips.py'),*only],env=env,capture_output=True,text=True); print(r.stdout[-400:],r.stderr[-3000:]); assert r.returncode==0
def fcs(cb,path,k,val):
    n=val.shape[0]; fr=np.arange(n,dtype=float)
    for x in range(k):
        v=val[:,x] if k>1 else val; f=cb.fcurves.new(path,index=x) if k>1 else cb.fcurves.new(path)
        if np.ptp(v)<1e-7: co=np.array([0.,v[0]]); f.keyframe_points.add(1)            # 動かない成分は1点だけ
        else: co=np.stack([fr,v],1).ravel(); f.keyframe_points.add(n)
        f.keyframe_points.foreach_set('co',co); f.keyframe_points.foreach_set('interpolation',[1]*(len(co)//2)); f.update()
def write(nm):
    d=np.load(os.path.join(BD,PX+'clips',nm+'.npz')); names=[str(x) for x in d['names']]; Q,L=d['Q'],d['L']; n=len(Q)
    if nm in bpy.data.actions: bpy.data.actions.remove(bpy.data.actions[nm])
    a=bpy.data.actions.new(nm); a.use_fake_user=True; a.use_frame_range=True; a.frame_start=0; a.frame_end=n-1; a.use_cyclic=bool(d['loop']); sl=a.slots.new(id_type='OBJECT',name='CatRig'); cb=a.layers.new('Base').strips.new(type='KEYFRAME').channelbag(sl,ensure=True)
    a['ja']=str(d['ja']); a['loop']=bool(d['loop']); a['root_motion']=bool(d['rm']); a['speed_mps_real']=float(d['speed'])*SCALE; a['extra']=bool(d['extra']); a['prop']=str(d['prop'])
    if 'jump' in d:
        a['rise_m'], a['edge_m'] = map(float, d['jump'])
    for j,k in enumerate(names):
        if k not in rig.data.bones: continue
        fcs(cb,f'pose.bones["{k}"].rotation_quaternion',4,Q[:,j])
        if np.abs(L[:,j]).max()>1e-6 or k in('root','pelvis'): fcs(cb,f'pose.bones["{k}"].location',3,L[:,j])
    br=d['br']; fcs(cb,'pose.bones["ribcage"]["breathe"]',1,br); fcs(cb,'pose.bones["head"]["pupil"]',1,d['pup']); fcs(cb,'pose.bones["ribcage"].scale',3,np.stack([1+.014*br,1+.010*br,1+.004*br],1))
def setact(nm): ad=rig.animation_data or rig.animation_data_create(); a=bpy.data.actions[nm]; ad.action=a; ad.action_slot=a.slots[0]
if __name__=='__main__':
    for pb in rig.pose.bones: pb.rotation_mode='QUATERNION'
    for b,p,v in(('ribcage','breathe',0.),('head','pupil',.34)):
        if p not in rig.pose.bones[b]: rig.pose.bones[b][p]=v
    for m in bpy.data.meshes:                                                                 # 息を吐ききって腹を締めるときは、負の値で脇腹がへこむ
        if m.shape_keys and 'breathe' in m.shape_keys.key_blocks: m.shape_keys.key_blocks['breathe'].slider_min=-1.
    if '--nocompute' not in av: compute()
    ls=only or [f[:-4] for f in sorted(os.listdir(os.path.join(BD,PX+'clips'))) if f.endswith('.npz') and f[0]!='_']; order=[]
    try: order=json.load(open(os.path.join(HERE,'clip_order.json')))
    except Exception: pass
    for nm in ls: write(nm)
    sc=bpy.context.scene; sc.render.fps=60; sc.render.fps_base=1.; setact('Idle' if 'Idle' in bpy.data.actions else ls[0]); sc.frame_start=0; sc.frame_end=int(rig.animation_data.action.frame_end); sc.frame_set(0)
    bpy.ops.wm.save_as_mainfile(filepath=dst); print('actions',len(bpy.data.actions))
