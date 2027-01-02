"""リグと動きの入った .blend から、export/ の並びで FBX と kiji.json を書く。
blender -b IN.blend --python ue/Tools/export_cat.py -- OUT_DIR [mesh,anim,json,tufts] [--cards cards.npz] [--tufts 64_tufts.npz] [--rig-prefix proxy_]
tufts は絵画調の毛束だけを書く段階。mesh のときも --tufts があれば一緒に書く。
テクスチャと groom/GR_Kiji.abc は scripts/build_all.sh の export 段階で別途出力する。
"""
import bpy, json, os, sys, time
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE)); sys.path[:0] = [HERE, ROOT+'/scripts']
import numpy as np, fbx_out as X
av = sys.argv[sys.argv.index('--')+1:]; opt = lambda k, d=None: av[av.index(k)+1] if k in av else d
OUT = os.path.abspath(av[0]); PARTS = av[1].split(',') if len(av) > 1 and not av[1].startswith('--') else ['mesh', 'anim', 'json']; PX = opt('--rig-prefix', '')
LIFE = dict(Curl=0., Lie=.8, Sit=1., Idle=1., Range_Of_Motion=0., Ears_Tail_Test=0., Idle_LookAround=.4, Walk=.6, Trot=.4, Run=.2)   # 書いていないクリップは .3
rig = bpy.data.objects['CatRig']; whole = [o for o in bpy.data.objects if o.type == 'MESH' and any(m.type == 'ARMATURE' and m.object == rig for m in o.modifiers) and not o.name.startswith(('fur', 'WGT_'))]; body = bpy.data.objects['body']
miss = {'body', 'eye.L', 'eye.R', 'cornea.L', 'cornea.R', 'claws', 'teeth', 'tongue', 'whiskers'}-{o.name for o in whole}; assert not miss or '--allow-missing' in av, ('足りない部品', miss)
acts = [a for a in bpy.data.actions if a.get('speed_mps_real') is not None or a.use_frame_range]; t0 = time.time()
for d in ('mesh', 'anim', 'groom', 'textures'): os.makedirs(f'{OUT}/{d}', exist_ok=True)
if 'json' in PARTS:
    import cordef
    m = json.load(open(f'{ROOT}/build/{PX}rig_meta.json')); a = m['lid_l']; z = f'{ROOT}/build/{PX}cor.npz'; pw = json.loads(str(np.load(z)['pw'])) if os.path.exists(z) else {}
    j = dict(clips={c.name: dict(loop=bool(c.use_cyclic), speed=round(100*float(c.get('speed_mps_real', 0)), 2), life=LIFE.get(c.name, .3)) for c in acts},
        lid_axis_l=[a[1], a[0], -a[2]], lid_degrees=[54, 21], lod_sizes=[.42, .20, .08], correctives=X.correctives(cordef, pw, body) if body.data.shape_keys else [])
    for c in acts:
        if 'rise_m' in c:
            # 視線・耳・尾も Web で解いてあるので、自動の仕草を重ねない。
            j['clips'][c.name].update(life=0., rise_m=c['rise_m'], edge_m=c['edge_m'])
    json.dump(j, open(OUT+'/kiji.json', 'w'), indent=1, ensure_ascii=False); e = X.check_correctives(j['correctives'], body, rig, acts); assert e[0] < .02, ('補正シェイプの式が Blender と合わない', e); print('correctives worst', e)
    print('json', len(j['clips']), 'clips', len(j['correctives']), 'correctives')
import coat                                                 # 遠景の体を毛の厚みだけ膨らませるための高さ(cm)。向きを変える前に決めておく
n_ = len(body.data.vertices); q_ = np.empty(n_*3); body.data.vertices.foreach_get('co', q_); p_ = q_.reshape(-1, 3).copy(); body.data.vertices.foreach_get('normal', q_); k_ = q_.reshape(-1, 3).copy(); z_ = np.array([a.value for a in body.data.attributes['zone'].data]); r_ = coat.regions(p_, k_)
h_ = coat.length(p_, k_, r_)*.1*np.sin(np.radians(coat.lift(p_, k_, r_)*.62))*(z_ == 0)*(1-np.maximum(r_['pad'], r_['nose'])); (body.data.attributes.get('furh') or body.data.attributes.new('furh', 'FLOAT', 'POINT')).data.foreach_set('value', h_.astype('f4')); print('毛の厚み cm', np.percentile(h_, [5, 50, 95]).round(2))
X.to_unreal(rig, whole, acts)
if 'mesh' in PARTS:
    X.mesh(OUT+'/mesh/SK_Kiji_LOD0.fbx', rig, whole)
    for i, r, drop, keep in ((1, .50, (), ('eye', 'cornea', 'tearline')), (2, .20, ('teeth', 'gums', 'tongue', 'tearline'), ()), (3, .07, ('teeth', 'gums', 'tongue', 'tearline', 'cornea', 'claws', 'whiskers'), ())):
        c = X.lod(whole, rig, r, drop, keep)
        if i == 3:                                            # 遠景は毛を焼き込んだ材質に替える
            b = next(o for o in c if o.name.startswith('body')); k = b.data.materials.find('skin'); b.data.materials[k] = bpy.data.materials.new('body_far'); a_ = b.data.attributes.get('furh'); assert a_ and a_.domain == 'POINT'; N_ = [v.normal.copy() for v in b.data.vertices]; H_ = [x.value for x in a_.data]
            for v, w, e in zip(b.data.vertices, N_, H_): v.co += w*e
        X.mesh(f'{OUT}/mesh/SK_Kiji_LOD{i}.fbx', rig, c); print('LOD', i, sum(len(p.vertices)-2 for o in c for p in o.data.polygons), 'tris'); [bpy.data.objects.remove(o) for o in c]
    if opt('--cards'):
        d = np.load(opt('--cards'))
        for i in (0, 1): o = X.cards(d, i, body, rig); X.mesh(f'{OUT}/mesh/SK_KijiFur_LOD{i}.fbx', rig, [o]); print('cards LOD', i+1, len(o.data.polygons)*2, 'tris'); bpy.data.objects.remove(o)
if opt('--tufts') and {'mesh', 'tufts'} & set(PARTS):
    d = np.load(opt('--tufts'))
    for i in (0, 1, 2): o = X.tufts(d, i, body, rig); X.mesh(f'{OUT}/mesh/SK_Kiji_Tufts_LOD{i}.fbx', rig, [o]); print('tufts LOD', i, len(o.data.polygons), 'tris', len(o.data.shape_keys.key_blocks)-1 if o.data.shape_keys else 0, 'morphs'); bpy.data.objects.remove(o)
if 'anim' in PARTS:
    for a in acts: X.clip(f'{OUT}/anim/AS_{a.name}.fbx', rig, a)
    print('clips', len(acts))
print(f'export {time.time()-t0:.1f}s')
