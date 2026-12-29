"""export/ 一式を KijishiroLab へ取り込む。
  kiji.sh py Tools/import_all.py <export フォルダ> [textures,mesh,anim,groom,materials,paint,set,map]
paint は絵画調の一式（塗りの画像・毛束・M_KijiP_*）。写実版のアセットには触らないので、これだけ流し直せる。
段階名を省くと全部。どの段階も上書きで、何度でも流せる。
"""
import json, os, sys, time, glob
import unreal as u
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

BASE = '/Game/Kijishiro'
assets, tools = u.EditorAssetLibrary, u.AssetToolsHelpers.get_asset_tools()
SIM = True                                                 # 毛の物理をアセットに用意するか
STAGES = ['textures', 'mesh', 'anim', 'groom', 'materials', 'paint', 'set', 'map']


def log(*a): u.log('KIJI ' + ' '.join(str(x) for x in a))
def load(p): return assets.load_asset(p) if assets.does_asset_exist(p) else None


def task(file, folder, name, options=None, factory=None):
    t = u.AssetImportTask()
    t.set_editor_properties(dict(filename=file, destination_path=folder, destination_name=name, automated=True, save=False, replace_existing=True, replace_existing_settings=True))
    if options: t.set_editor_property('options', options)
    if factory: t.set_editor_property('factory', factory)
    return t


# ------------------------------------------------------------ FBX
def mesh_options(skeleton=None, morphs=True):
    ui = u.FbxImportUI()
    ui.set_editor_properties(dict(automated_import_should_detect_type=False, mesh_type_to_import=u.FBXImportType.FBXIT_SKELETAL_MESH, original_import_type=u.FBXImportType.FBXIT_SKELETAL_MESH,
        import_mesh=True, import_as_skeletal=True, import_animations=False, import_materials=False, import_textures=False, create_physics_asset=False, skeleton=skeleton))
    ui.skeletal_mesh_import_data.set_editor_properties(dict(import_mesh_lods=False, import_morph_targets=morphs, use_t0_as_ref_pose=False, update_skeleton_reference_pose=False,
        normal_import_method=u.FBXNormalImportMethod.FBXNIM_IMPORT_NORMALS_AND_TANGENTS, vertex_color_import_option=u.VertexColorImportOption.REPLACE,
        convert_scene=True, convert_scene_unit=False, force_front_x_axis=False, import_uniform_scale=1.0, threshold_position=1e-5, threshold_uv=1e-6))
    return ui


def import_mesh(src, name, skeleton=None):
    files = sorted(glob.glob(f'{src}/mesh/{name}_LOD?.fbx'))
    assert files, f'{src}/mesh/{name}_LOD0.fbx がない'
    folder = BASE + '/Mesh'
    tools.import_asset_tasks([task(files[0], folder, name, mesh_options(skeleton))])
    mesh = load(f'{folder}/{name}'); assert mesh, name
    ed = u.get_editor_subsystem(u.SkeletalMeshEditorSubsystem)
    for i, f in enumerate(files[1:], 1):
        assert ed.import_lod(mesh, i, f) == i, f
    return mesh, len(files)


def lod_sizes(mesh, sizes):
    ed = u.get_editor_subsystem(u.SkeletalMeshEditorSubsystem)
    for i, v in enumerate(sizes): ed.set_lod_properties(mesh, i, {'ScreenSize': f'(Default={v:.4f})'})
    b = mesh.get_bounds()
    log(mesh.get_name(), 'verts', [ed.get_num_verts(mesh, i) for i in range(len(sizes))], 'morphs', [str(m) for m in ed.list_morph_targets(mesh)],
        'size cm', [round(v * 2, 2) for v in b.box_extent.to_tuple()], 'centre', [round(v, 2) for v in b.origin.to_tuple()], 'slots', [str(m.material_slot_name) for m in mesh.materials])


def import_clips(src, skeleton):
    files = sorted(glob.glob(f'{src}/anim/AS_*.fbx')); folder = BASE + '/Anim'; jobs = []
    for f in files:
        ui = u.FbxImportUI()
        ui.set_editor_properties(dict(automated_import_should_detect_type=False, mesh_type_to_import=u.FBXImportType.FBXIT_ANIMATION, original_import_type=u.FBXImportType.FBXIT_ANIMATION,
            import_mesh=False, import_as_skeletal=True, import_animations=True, import_materials=False, import_textures=False, skeleton=skeleton))
        ui.anim_sequence_import_data.set_editor_properties(dict(use_default_sample_rate=False, custom_sample_rate=60, animation_length=u.FBXAnimationLengthImportType.FBXALIT_EXPORTED_TIME,
            import_bone_tracks=True, remove_redundant_keys=False, convert_scene=True, force_front_x_axis=False, import_uniform_scale=1.0))
        jobs.append(task(f, folder, os.path.basename(f)[:-4], ui))
    tools.import_asset_tasks(jobs)
    return [os.path.basename(f)[:-4] for f in files]


# ------------------------------------------------------------ 毛
def setup_groom(groom):
    """短毛向けの設定。画面が小さくなると本数を自動で減らし、太さで補う"""
    groom.set_editor_property('lod_mode', u.GroomLODMode.AUTO)
    out = []
    R, L, I, Y = (groom.get_editor_property(k) for k in ('hair_groups_rendering', 'hair_groups_lod', 'hair_groups_interpolation', 'hair_groups_physics'))
    for i in range(len(R)):
        r = R[i]; a = r.get_editor_property('advanced_settings'); a.set_editor_properties(dict(use_stable_rasterization=True, scatter_scene_lighting=False)); r.set_editor_property('advanced_settings', a)
        w = r.get_editor_property('shadow_settings'); w.set_editor_properties(dict(hair_shadow_density=1.0, voxelize=True)); r.set_editor_property('shadow_settings', w); R[i] = r
        # 物理：ガイドは毛の 1% だけ。短毛なので硬めのばねで、大きな動きのときだけ少し遅れる
        q = I[i]; g = q.get_editor_property('interpolation_settings'); g.set_editor_properties(dict(guide_type=u.GroomGuideType.GENERATED, hair_to_guide_density=.01)); q.set_editor_property('interpolation_settings', g); I[i] = q
        y = Y[i]; v = y.get_editor_property('solver_settings'); v.set_editor_property('enable_simulation', SIM); y.set_editor_property('solver_settings', v)
        f = y.get_editor_property('external_forces'); f.set_editor_property('gravity_vector', u.Vector(0, 0, 0)); y.set_editor_property('external_forces', f)      # 毛の形には重さの分が入っている
        c = y.get_editor_property('material_constraints'); b = c.get_editor_property('bend_constraint'); b.set_editor_property('bend_stiffness', .5); b.set_editor_property('bend_damping', .02); c.set_editor_property('bend_constraint', b); y.set_editor_property('material_constraints', c); Y[i] = y
        out.append((str(r.get_editor_property('geometry_settings').hair_width), len(L[i].get_editor_property('lo_ds'))))
    groom.set_editor_property('hair_groups_rendering', R); groom.set_editor_property('hair_groups_interpolation', I); groom.set_editor_property('hair_groups_physics', Y)
    return out


def import_groom(src, mesh):
    folder = BASE + '/Groom'
    opt = u.GroomImportOptions()
    opt.set_editor_property('conversion_settings', u.GroomConversionSettings(rotation=u.Vector(90, 0, 0), scale=u.Vector(1, -1, 1)))
    tools.import_asset_tasks([task(f'{src}/groom/GR_Kiji.abc', folder, 'GR_Kiji', opt, u.HairStrandsFactory())])
    groom = load(folder + '/GR_Kiji'); assert groom, '毛の取り込みに失敗'
    log('groom', setup_groom(groom))
    path = folder + '/GR_Kiji_Binding'; b = load(path)
    if b:                                                  # 消して作り直すと別名になるので、同じ物を組み直す
        b.set_editor_property('groom', groom); b.set_editor_property('target_skeletal_mesh', mesh)     # 代入が組み直しの合図になる
    else: b = u.GroomLibrary.create_new_groom_binding_asset_with_path(path, groom, mesh, 100, None, 0)
    assert b, 'バインディングを作れない'
    log('binding', b.get_path_name())
    return groom, b


# ------------------------------------------------------------ 絵画調
def import_paint(src, meta, body):
    import materials
    materials.textures(src, 'T_KijiP_')
    tufts, n = import_mesh(src, 'SK_Kiji_Tufts', body.skeleton); lod_sizes(tufts, [1, *meta['lod_sizes']][:n])
    materials.paint()
    da = load(BASE + '/DA_Kijishiro')
    if da: set_paint(da)


def set_paint(da):
    """絵画調の参照。C++ 側はソフト参照なので、写実のままなら読み込まれない"""
    import materials
    tufts = load(BASE + '/Mesh/SK_Kiji_Tufts')
    if not tufts: return log('paint: SK_Kiji_Tufts がないので絵画調は使えない')
    m = da.get_editor_property('paint'); m.clear()
    for slot, v in materials.PAINT.items(): m[slot] = load(f'{BASE}/Materials/M_KijiP_{slot if isinstance(v, list) else v}')
    da.set_editor_properties(dict(tufts=tufts, paint=m, shade_lift=materials.SHADE_LIFT)); log('paint', len(m), 'slots')


# ------------------------------------------------------------ 組み立て
def make_set(meta):
    path = BASE + '/DA_Kijishiro'
    da = load(path)
    if not da:
        f = u.DataAssetFactory(); f.set_editor_property('data_asset_class', u.KijishiroSet); da = tools.create_asset('DA_Kijishiro', BASE, u.KijishiroSet, f)
    clips = u.Map(u.Name, u.KijiClip)
    for k, c in meta['clips'].items():
        s = load(f'{BASE}/Anim/AS_{k}')
        if s: clips[k] = u.KijiClip(sequence=s, speed=c['speed'], loop=c['loop'], life=c['life'])
    morphs = {str(m.get_editor_property('name')) for m in u.get_editor_subsystem(u.SkeletalMeshEditorSubsystem).list_morph_targets(load(BASE+'/Mesh/SK_Kiji'))}
    fixes = [u.KijiFix(morph=f['morph'], bones=[b for b, _ in f['bones']], full=[u.Vector(*v) for _, v in f['bones']], a0=f.get('a0', 0), a1=f.get('a1', 1), b0=f.get('b0', 0), b1=f.get('b1', 0), power=f.get('power', 1), product=f.get('product', False)) for f in meta.get('correctives', []) if f['morph'] in morphs]
    da.set_editor_properties(dict(body=load(BASE+'/Mesh/SK_Kiji'), cards=load(BASE+'/Mesh/SK_KijiFur'), groom=load(BASE+'/Groom/GR_Kiji'), binding=load(BASE+'/Groom/GR_Kiji_Binding'),
        clips=clips, fixes=fixes, lod_sizes=u.Vector(*meta['lod_sizes']), lid_axis_l=u.Vector(*meta['lid_axis_l']), lid_degrees=u.Vector2D(*meta['lid_degrees'])))
    set_paint(da)
    log('set', len(clips), 'clips', len(fixes), 'correctives', 'missing clips', [k for k in meta['clips'] if k not in clips]); return da


def make_map(da):
    les, act = u.get_editor_subsystem(u.LevelEditorSubsystem), u.get_editor_subsystem(u.EditorActorSubsystem)
    path = BASE + '/Maps/Studio'
    if assets.does_asset_exist(path): les.load_level(path); [act.destroy_actor(a) for a in act.get_all_level_actors() if isinstance(a, (u.KijishiroCat, u.KijishiroStudio))]
    else: les.new_level(path)
    st = act.spawn_actor_from_class(u.KijishiroStudio, u.Vector(0, 0, 0))
    ground = load(BASE + '/Materials/M_Ground')
    if ground: st.floor.set_material(0, ground)
    cat = act.spawn_actor_from_class(u.KijishiroCat, u.Vector(0, 0, 13))
    cat.set_editor_property('set', da)
    act.set_actor_selection_state(cat, False)
    les.save_current_level()


def main():
    args = os.environ.get('KIJI_ARGS', '').split()
    src = os.path.abspath(args[0]); todo = args[1].split(',') if len(args) > 1 else STAGES
    meta = json.load(open(src + '/kiji.json')); t0 = time.time()
    cvar = 'Interchange.FeatureFlags.Import.FBX'           # 旧 FBX 取り込みは「Armature」節点を骨に数えない
    u.SystemLibrary.execute_console_command(None, cvar + ' 0')
    failed = []
    for s in STAGES:
        if s not in todo: continue
        t = time.time()
        body = load(BASE + '/Mesh/SK_Kiji')
        if s == 'textures':
            import materials; materials.textures(src)
        elif s == 'mesh':
            body, n = import_mesh(src, 'SK_Kiji'); lod_sizes(body, [1, *meta['lod_sizes']][:n])
            if glob.glob(src + '/mesh/SK_KijiFur_LOD0.fbx'):
                fur, n = import_mesh(src, 'SK_KijiFur', body.skeleton); lod_sizes(fur, [1, meta['lod_sizes'][1]][:n])
        elif s == 'anim': log(len(import_clips(src, body.skeleton)), 'clips')
        elif s == 'groom': import_groom(src, body)
        elif s == 'materials':
            import materials; materials.build(src)
        elif s == 'paint': import_paint(src, meta, body)
        elif s == 'set': make_set(meta)
        elif s == 'map': make_map(load(BASE + '/DA_Kijishiro'))
        assets.save_directory(BASE, only_if_is_dirty=True)
        log(f'{s}: {time.time() - t:.1f}s')
    log(f'ALL DONE {time.time() - t0:.1f}s')


if __name__ == '__main__': main()
