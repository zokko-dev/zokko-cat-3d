"""粘土色の一覧画像を作る（全工程共通）。

使い方（普通の Python から。Blender を最大 2 つ並列に起動し、最後に 1 枚へ並べる）
  uv run --quiet --python 3.12 --with numpy --with pillow python qa/clay.py 入力 出力.png [--set all|body|trunk|face|legs|paws|名前,名前] [--px 640]
      [--engine cycles|workbench] [--samples 24] [--hide fur_,whiskers] [--mat] [--keep] [--frame N] [--rot]
入力は .npz（v, f。f は三角形か四角形。複数渡すときは a.npz,b.npz）か .blend。
.blend は最初から見えているメッシュを全部描く（--hide で名前の先頭一致を隠す）。--mat で元の材質のまま描く。
Blender の中から直接: blender -b --factory-startup [x.blend] --python qa/clay.py -- 入力 出力先フォルダ 名前,名前 px engine samples hide mat frame
"""
import sys, os, math
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
BL = os.environ.get('BLENDER', '/Applications/Blender.app/Contents/MacOS/Blender')
# 名前: (注視点, カメラの向き(注視点→カメラ), 写る高さ m, 横/縦, 焦点距離mm)
V = dict(
 side      =((0,.020,.330),(1,0,.02),.86,1.45,110),
 front     =((0,-.10,.345),(0,-1,.03),.80,.78,110),
 back      =((0,.05,.345),(0,1,.06),.80,.78,110),
 top       =((0,.0,.40),(0,.0001,1),.40,2.7,110),
 q_front   =((0,-.02,.330),(.62,-.78,.16),.84,1.10,85),
 q_back    =((0,.03,.330),(.66,.75,.22),.84,1.10,85),
 belly     =((0,-.02,.25),(.42,-.22,-.88),.62,1.45,70),
 face      =((0,-0.394,0.535),(0,-1,.0),.27,1.0,120),
 face_side =((0,-0.394,0.535),(1,0,0),.27,1.0,120),
 face_q    =((0,-0.394,0.530),(.64,-.76,.10),.27,1.0,100),
 face_below=((0,-0.414,0.505),(.22,-.72,-.66),.25,1.0,100),
 face_top  =((0,-0.394,0.535),(0,-.42,.91),.27,1.0,100),
 eye_close =((.034,-0.424,0.501),(.38,-.92,.06),.055,1.25,120),
 nose_close=((0,-0.454,0.452),(.30,-.94,-.12),.060,1.25,120),
 ear_close =((.052,-0.374,0.585),(.55,-.83,.10),.12,1.0,120),
 fpaw_front=((.056,-.350,.045),(.10,-.98,.22),.13,1.0,100),
 fpaw_side =((.056,-.345,.060),(1,-.10,.08),.15,1.0,100),
 fpaw_in   =((.056,-.345,.060),(-1,-.25,.10),.15,1.0,100),
 fpaw_under=((.056,-.350,.010),(.05,.12,-1),.10,1.0,100),
 hpaw_front=((.080,.090,.040),(.15,-.96,.25),.13,1.0,100),
 hpaw_side =((.080,.110,.065),(1,-.05,.08),.17,1.0,100),
 hpaw_under=((.080,.098,.010),(.05,.12,-1),.10,1.0,100),
 leg_front =((.055,-.29,.20),(.80,-.60,.05),.42,.70,100),
 leg_hind  =((.065,.10,.20),(.90,.42,.05),.46,.80,100),
 hind_side =((.065,.09,.21),(1,0,0),.46,.80,150),
 hind_back =((0,.10,.24),(0,1,-.04),.50,.60,150),
 hind_low  =((0,.10,.25),(.45,.80,-.42),.40,1.0,110),
 behind_hi =((0,.05,.30),(.22,1,.42),.62,.85,85),
 high_q    =((0,.0,.33),(.55,.65,.65),.80,1.20,85),
 low_q     =((0,-.05,.30),(.70,-.72,-.22),.84,1.10,70),
 below     =((0,-.02,.25),(.0001,.0001,-1),.40,2.2,110),
 chest     =((0,-.30,.34),(0,-1,.05),.44,.8,120),
 chest_low =((0,-.28,.28),(.42,-.80,-.40),.36,1.0,110),
 neck      =((0,-.34,.46),(.85,-.45,.05),.36,1.0,120),
 neck_side =((0,-.33,.44),(1,0,0),.40,1.0,150),
 head_back =((0,-0.354,0.520),(.45,.80,.45),.28,1.0,150),
 ear_back  =((.055,-0.374,0.585),(.55,.80,.15),.12,1.0,120),
 ear_side  =((.055,-0.374,0.580),(1,-.10,.05),.13,1.0,120),
 ear_front =((.055,-0.384,0.580),(.12,-.99,.02),.12,1.0,120),
 canthus   =((.018,-0.442,0.497),(.10,-.98,.05),.030,1.25,150),
 calf_back =((.068,.12,.185),(.25,.97,.05),.20,1.0,150),
 calf_in   =((.068,.11,.185),(-.92,.40,.05),.22,1.0,150),
 knee      =((.068,.06,.225),(.75,-.65,.05),.20,1.0,150),
 flank     =((.05,.0,.31),(.93,-.33,.12),.30,1.3,150),
 shoulder  =((.05,-.28,.33),(.80,-.60,.05),.26,1.0,150),
 eartip    =((.0685,-0.383,0.602),(.35,-.93,.10),.030,1.25,150),
 lid_low   =((.026,-0.448,0.491),(.20,-.97,.10),.022,1.25,150),
 fpaw_top  =((.056,-.345,.045),(.10,-.55,.83),.12,1.0,100),
)
SETS = dict(body=['side','q_front','q_back','front','back','top','belly'], face=['face','face_q','face_side','face_below','face_top','eye_close','nose_close','ear_close'],
 paws=['fpaw_front','fpaw_side','fpaw_in','fpaw_under','hpaw_front','hpaw_side','hpaw_under'], legs=['leg_front','leg_hind'])
SETS['trunk'] = ['side','front','back','top','below','high_q','behind_hi','hind_side','hind_back','hind_low','chest','chest_low','neck_side','neck']
SETS['all'] = SETS['body']+SETS['face']+SETS['legs']+SETS['paws']
WEIGHT = lambda n: V[n][3]

def host(argv):
    import argparse, subprocess, tempfile, shutil, time
    from PIL import Image, ImageDraw
    p = argparse.ArgumentParser(); p.add_argument('src'); p.add_argument('out'); p.add_argument('--set', default='all'); p.add_argument('--px', type=int, default=640)
    p.add_argument('--engine', default='cycles'); p.add_argument('--samples', type=int, default=20); p.add_argument('--hide', default=''); p.add_argument('--mat', action='store_true')
    p.add_argument('--keep', action='store_true'); p.add_argument('--frame', type=int, default=-999); p.add_argument('--jobs', type=int, default=2); a = p.parse_args(argv)
    names = [m for s in a.set.split(',') for m in SETS.get(s, [s])]; bad = [n for n in names if n not in V]
    if bad: raise SystemExit(f'知らない視点: {bad} / 使える名前: {list(V)}')
    t = time.time(); d = tempfile.mkdtemp(prefix='clay_'); j = max(1, min(2, a.jobs, len(names))); parts = [[] for _ in range(j)]; load = [0.]*j
    for n in sorted(names, key=lambda n: -WEIGHT(n)): i = load.index(min(load)); parts[i].append(n); load[i] += WEIGHT(n)
    ps = []
    for q in parts:
        c = [BL, '-b', '--factory-startup'] + ([a.src] if a.src.endswith('.blend') else []) + ['--python', os.path.abspath(__file__), '--', os.path.abspath(a.src) if ',' not in a.src else a.src, d, ','.join(q), str(a.px), a.engine, str(a.samples), a.hide or '-', str(int(a.mat)), str(a.frame)]
        ps.append(subprocess.Popen(c, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True))
    for q in ps:
        o = q.communicate()[0]
        if q.returncode or 'Traceback' in o: print(o[-3000:])
    im = {n: Image.open(f'{d}/{n}.png').convert('RGB') for n in names if os.path.exists(f'{d}/{n}.png')}
    if not im: raise SystemExit('描画できませんでした')
    # 幅をそろえて行に詰める
    W = int(sum(i.width for i in im.values())/max(1, round(math.sqrt(sum(i.width for i in im.values())/a.px/1.45)))*1.05); rows = [[]]
    for n, i in im.items():
        if rows[-1] and sum(im[m].width for m in rows[-1])+i.width > W: rows.append([])
        rows[-1].append(n)
    sheet = Image.new('RGB', (max(sum(im[n].width+6 for n in r) for r in rows), len(rows)*(a.px+6)), 'white')
    for r, row in enumerate(rows):
        x = 0
        for n in row: sheet.paste(im[n], (x, r*(a.px+6))); ImageDraw.Draw(sheet).text((x+8, r*(a.px+6)+6), n, fill=(20, 20, 20)); x += im[n].width+6
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True); sheet.save(a.out)
    if a.keep: [i.save(f'{os.path.splitext(a.out)[0]}_{n}.png') for n, i in im.items()]
    shutil.rmtree(d); print(a.out, sheet.size, f'{time.time()-t:.0f}s')

def blender(argv):
    import bpy, numpy as np
    from mathutils import Vector
    src, out, names, px, eng, smp, hide, mat, frame = argv; px, smp, mat, frame = int(px), int(smp), int(mat), int(frame); sc = bpy.context.scene
    clay = bpy.data.materials.new('clay'); clay.use_nodes = True; b = clay.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (.46, .43, .40, 1); b.inputs['Roughness'].default_value = .62; b.inputs['Specular IOR Level'].default_value = .30
    if src.split(',')[0].endswith('.npz'):
        for o in list(bpy.data.objects): bpy.data.objects.remove(o)
        for s in src.split(','):
            d = np.load(s, allow_pickle=True); v = np.asarray(d['v'], 'f4'); f = np.asarray(d['f'], 'i4'); m = bpy.data.meshes.new('m')
            if f.shape[1] == 4 and (f[:, 3] == f[:, 2]).any(): m.from_pydata(v.tolist(), [], [list(dict.fromkeys(q)) for q in f.tolist()])
            else:
                m.vertices.add(len(v)); m.vertices.foreach_set('co', v.ravel()); m.loops.add(f.size); m.loops.foreach_set('vertex_index', f.ravel()); m.polygons.add(len(f)); m.polygons.foreach_set('loop_start', np.arange(0, f.size, f.shape[1], dtype='i4')); m.update(calc_edges=True)
            m.shade_smooth(); o = bpy.data.objects.new('m', m); sc.collection.objects.link(o)
    if frame != -999: sc.frame_set(frame)
    for o in list(bpy.data.objects):
        if o.type in ('LIGHT', 'CAMERA'): bpy.data.objects.remove(o); continue
        if hide != '-' and any(o.name.startswith(h) for h in hide.split(',')): o.hide_render = True
        if o.type in ('MESH', 'CURVES', 'CURVE') and not mat: o.data.materials.clear(); o.data.materials.append(clay)
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.62, .66, .72, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .34
    c = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', c); sc.collection.objects.link(cam); sc.camera = cam; c.clip_start = .01; c.sensor_fit = 'VERTICAL'; c.sensor_height = 24
    L = {}
    for n in ('key', 'fill', 'rim'): l = bpy.data.lights.new(n, 'AREA'); L[n] = bpy.data.objects.new(n, l); sc.collection.objects.link(L[n])
    if eng == 'workbench':
        sc.render.engine = 'BLENDER_WORKBENCH'; s = sc.display.shading; s.light = 'STUDIO'; s.color_type = 'SINGLE'; s.single_color = (.62, .59, .56); s.show_cavity = True; s.cavity_type = 'BOTH'; s.show_shadows = False; sc.display.render_aa = '8'
    else:
        sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = smp; sc.cycles.use_denoising = True; sc.cycles.max_bounces = 3; sc.render.threads_mode = 'FIXED'; sc.render.threads = 7; sc.render.use_persistent_data = True
    sc.view_settings.view_transform = 'Standard'; sc.render.film_transparent = False; sc.render.resolution_y = px
    for n in names.split(','):
        t, dr, h, asp, foc = V[n]; t = Vector(t); dr = Vector(dr).normalized(); dist = h*foc/24; c.lens = foc; cam.location = t+dr*dist; q = (-dr).to_track_quat('-Z', 'Y'); cam.rotation_euler = q.to_euler(); 
        if n in ('top', 'below'): cam.rotation_euler = (0, 0, math.pi/2) if n == 'top' else (math.pi, 0, math.pi/2); q = cam.rotation_euler.to_quaternion()
        sc.render.resolution_x = int(px*asp); sc.render.filepath = f'{out}/{n}.png'
        R, U = q @ Vector((1,0,0)), q @ Vector((0,1,0))
        for k, (r, u, f_, e, sz) in dict(key=(-.95, 1.0, .62, 62, .42), fill=(1.2, -.05, .8, 7, 1.2), rim=(.8, .9, -.9, 30, .45)).items():
            p = t+(R*r+U*u+dr*f_)*h*1.5; o = L[k]; o.location = p; o.rotation_euler = (t-p).to_track_quat('-Z', 'Y').to_euler(); o.data.size = sz*h*1.5; o.data.energy = e*h*h
        bpy.ops.render.render(write_still=True)

if __name__ == '__main__':
    if '--' in sys.argv and 'bpy' in sys.modules or 'Blender' in sys.executable: blender(sys.argv[sys.argv.index('--')+1:])
    else: host(sys.argv[1:])
