"""焼いた npz のクリップを、Action を経ずに骨へ当ててコマ送りの一枚絵にする。
blender -b build/50_rig.blend --python qa/clip_strip.py -- OUT.png build/clips "名前:視点:コマ[:幅[:見る骨]]" ... [--w 230] [--h 170] [--flow 列数]
コマは「0,6,12」か「n8」（等間隔）。左の脚は明るく、右の脚は暗く塗る。床の線は、その場ループでは進む速さで後ろへ流れる。"""
import bpy,sys,os,tempfile,numpy as np
from mathutils import Vector
QA=os.path.dirname(os.path.abspath(__file__)); sys.path[:0]=[QA,os.path.join(QA,'..','scripts')]; from paint import paint; from marks import BOWL,LEDGE,RUB
av=sys.argv[sys.argv.index('--')+1:]; out,D=av[0],av[1]; o=dict(w='230',h='170',flow='0'); ts=[]; i=2
while i<len(av):
    if av[i][:2]=='--': o[av[i][2:]]=av[i+1]; i+=2
    else: ts.append(av[i]); i+=1
W,Hh,flow=int(o['w']),int(o['h']),int(o['flow']); sc=bpy.context.scene; rig=bpy.data.objects['CatRig']; B=rig.pose.bones
if rig.animation_data: rig.animation_data.action=None
for pb in B: pb.rotation_mode='QUATERNION'
for m in bpy.data.meshes:
    if m.shape_keys and 'breathe' in m.shape_keys.key_blocks: m.shape_keys.key_blocks['breathe'].slider_min=-1.
sc.render.engine='BLENDER_WORKBENCH'; sh=sc.display.shading; sh.light='STUDIO'; sh.show_cavity=True; sh.cavity_type='BOTH'; sc.display.render_aa='8'; sh.show_shadows=True; sh.shadow_intensity=.35
COL=dict(body=(.60,.53,.45,1),claws=(.9,.85,.75,1),whiskers=(.95,.95,.95,1),teeth=(.95,.93,.85,1),tongue=(.8,.4,.42,1),gums=(.7,.35,.36,1))
for x in bpy.data.objects:
    x.hide_render=x.name.startswith(('WGT','cornea','tearline')) or x.type=='ARMATURE'
    if x.type=='MESH': x.color=COL.get(x.name,(.80,.55,.12,1) if x.name.startswith('eye') else (.6,.6,.6,1))
paint(); body=bpy.data.objects['body']; m=body.data; gn={g.index:g.name for g in body.vertex_groups}; side={'_l':np.zeros(len(m.vertices)),'_r':np.zeros(len(m.vertices))}
for v in m.vertices:
    for g in v.groups:
        k=gn[g.group]
        if k.startswith(('upperarm','forearm','hand','finger','thigh','calf','foot','toe')): side[k[-2:]][v.index]+=g.weight
ca=m.color_attributes['c_']; C=np.empty(len(m.loops)*4,'f'); ca.data.foreach_get('color',C); C=C.reshape(-1,4); vi=np.empty(len(m.loops),int); m.loops.foreach_get('vertex_index',vi)
for s,c,a in(('_l',(.92,.86,.76,1),.8),('_r',(.38,.36,.42,1),.6)): w=side[s][vi][:,None]*a; C=C*(1-w)+np.array(c)*w
ca.data.foreach_set('color',C.astype('f').ravel()); sh.color_type='VERTEX'
def box(lo,hi,c):
    v=[(lo[0] if a else hi[0],lo[1] if b else hi[1],lo[2] if d else hi[2]) for a in(0,1) for b in(0,1) for d in(0,1)]; g=bpy.data.meshes.new('b'); g.from_pydata(v,[],[(0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(0,2,6,4),(1,5,7,3)]); q=bpy.data.objects.new('b',g); sc.collection.objects.link(q)
    g.color_attributes.new('c_','FLOAT_COLOR','CORNER').data.foreach_set('color',np.tile(np.array(c+(1,),'f'),len(g.loops))); return q
def bowl(full,c):
    """低い器と、高さ full までの中身"""
    y,R,H=BOWL['y'],BOWL['r'],BOWL['h']
    P=[(0,.002),(.066,0),(.073,.004),(R,H-.003),(R-.004,H),(R-.010,H-.004),(R-.010-(H-.004-full)*.45,full)]+([(.045,full+.002),(0,full+.004)] if full<.045 else [(0,full)]); n=40; v=[(r*np.cos(a),y+r*np.sin(a),z) for r,z in P for a in np.linspace(0,2*np.pi,n,endpoint=False)]; q=[(i*n+j,i*n+(j+1)%n,(i+1)*n+(j+1)%n,(i+1)*n+j) for i in range(len(P)-1) for j in range(n)]; g=bpy.data.meshes.new('bowl'); g.from_pydata(v,[],q); o=bpy.data.objects.new('bowl',g); sc.collection.objects.link(o)
    C=np.array([(.86,.86,.84,1.) if k//n<6 else c for k in range(len(q))],'f'); g.color_attributes.new('c_','FLOAT_COLOR','CORNER').data.foreach_set('color',np.repeat(C,4,0).ravel()); return o
def pole(side,h=.80):
    """頬をこすりつける柱。side は左 1・右 -1"""
    x,y,r=side*RUB['x'],RUB['y'],RUB['r']
    n=40; v=[(x+r*np.cos(a),y+r*np.sin(a),z) for z in(0,h) for a in np.linspace(0,2*np.pi,n,endpoint=False)]; g=bpy.data.meshes.new('pole'); g.from_pydata(v,[],[(j,(j+1)%n,n+(j+1)%n,n+j) for j in range(n)]+[tuple(range(n,2*n))]); o=bpy.data.objects.new('pole',g); sc.collection.objects.link(o)
    g.color_attributes.new('c_','FLOAT_COLOR','CORNER').data.foreach_set('color',np.tile(np.array(WOOD+(1,),'f'),len(g.loops))); return o
WOOD=(.52,.46,.38); floor=box((-9,-9,-.02),(9,9,0),(.40,.45,.50)); lines=[box((-3,i*.25-.003,0),(3,i*.25+.003,.0006),(.60,.64,.68)) for i in range(-10,11)]
PROP=dict(platform=box((-.6,-1.6,0),(.6,-.64,.50),WOOD),drop=box((-.6,-.37,-.5),(.6,1.2,-.003),WOOD),wall=box((-.5,-.80,0),(.5,-.56,3.),WOOD),post=box((-.12,-.80,0),(.12,-.56,1.1),WOOD),ledge=box((-.5,-1.6,0),(.5,LEDGE['y'],LEDGE['z']),WOOD),bowl=bowl(BOWL['food'],(.50,.30,.16,1.)),water=bowl(BOWL['water'],(.42,.58,.68,1.)),sand=box((-.42,-.72,-.01),(.42,.42,.0012),(.74,.69,.58)),rub=pole(1),rubR=pole(-1))
sc.world=sc.world or bpy.data.worlds.new('w'); sh.background_type='VIEWPORT'; sh.background_color=(.75,.78,.8); cd=bpy.data.cameras.new('c'); cam=bpy.data.objects.new('c',cd); sc.collection.objects.link(cam); sc.camera=cam; cd.type='ORTHO'; cd.sensor_fit='HORIZONTAL'; cd.clip_start=.01; cd.clip_end=50
sc.render.resolution_x,sc.render.resolution_y=W,Hh; sc.render.image_settings.file_format='PNG'; sc.view_settings.view_transform='Standard'
work = tempfile.TemporaryDirectory()
fp = os.path.join(work.name, 'a.png'); sc.render.filepath=fp
VIEW=dict(side=(1,0,.05),sideR=(-1,0,.05),front=(0,-1,.12),back=(0,1,.45),q=(.75,-1,.35),qb=(.8,1,.45),qR=(-.75,-1,.35),qbR=(-.8,1,.45),top=(.001,0,1),withers=(.25,1,.75),face=(.25,-1,.05),faceF=(0,-1,0),faceS=(1,-.05,.05),faceQ=(.8,-1,.12))
def shot():
    bpy.ops.render.render(write_still=True); I=bpy.data.images.load(fp,check_existing=False); A=np.empty(W*Hh*4,'f'); I.pixels.foreach_get(A); bpy.data.images.remove(I); return A.reshape(Hh,W,4)[::-1]
rows=[]
for t in ts:
    p=t.split(':'); nm,vw,fs=p[:3]; face=vw.startswith('face'); sp=float(p[3]) if len(p)>3 and p[3] else (.34 if face else 1.); d=np.load(os.path.join(D,nm+'.npz')); Q,L,br,pup=d['Q'],d['L'],d['br'],d['pup']; n=len(Q); names=[str(x) for x in d['names']]; loop=bool(d['loop']); v=float(d['speed'])/60; pr=str(d['prop']); z=-.5 if pr=='drop' else 0
    F=[round(x) for x in np.linspace(0,n-1,int(fs[1:])+loop)[:int(fs[1:])]] if fs[0]=='n' else [int(x) for x in fs.split(',')]
    for k,x in PROP.items(): x.hide_render=k!=pr
    floor.location.z=z; row=[]
    for f in F:
        for j,k in enumerate(names): B[k].rotation_quaternion=Q[f,j]; B[k].location=L[f,j]
        rc=B['ribcage']; rc.scale=(1+.014*br[f],1+.010*br[f],1+.004*br[f]); rc['breathe']=float(br[f]); B['head']['pupil']=float(pup[f]); rig.update_tag(); bpy.context.view_layer.update()
        for x in lines: x.location.y=(f*v)%.25; x.location.z=z; x.hide_render=pr in('wall','ledge')
        dv=Vector(VIEW[vw]).normalized(); M=B['head'].matrix; q=(B['pelvis'].matrix.translation+M.translation)/2
        if len(p)>4: c=B[p[4]].matrix.translation.copy()
        elif face: c=M@Vector((0,.05,0)); dv=(M.to_3x3()@rig.data.bones['head'].matrix_local.to_3x3().inverted())@dv
        else: c=Vector((q.x,q.y+.05,.3 if vw=='top' else .41*sp*Hh/W+(q.z-.30 if pr in('wall','ledge','platform','drop') else 0)))
        cam.location=c+dv*5; cam.rotation_euler=(-dv).to_track_quat('-Z','Y').to_euler(); cd.ortho_scale=sp; row.append(shot())
    rows.append(row)
if flow: im=[x for r in rows for x in r]; rows=[im[i:i+flow] for i in range(0,len(im),flow)]
nc=max(map(len,rows)); R=np.concatenate([np.concatenate(r+[np.ones_like(r[0])]*(nc-len(r)),1) for r in rows],0); h,w,_=R.shape; I=bpy.data.images.new('o',w,h); I.pixels.foreach_set(R[::-1].ravel().astype('f')); I.filepath_raw=out; I.file_format='PNG'; I.save(); print('strip',w,h,out)
