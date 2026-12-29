"""テクスチャの取り込みと材質の組み立て（import_all.py から呼ぶ）。
材質の名前 = 'M_Kiji_' + FBX のスロット名。同じ名前のスロットへ自動で割り当てる。
反射やハイライトは色に描き込まない。映り込みはすべてエンジンの光源・Lumen・空から出る。"""
import glob, os, re
import unreal as u

BASE = '/Game/Kijishiro'; TEX, MAT = BASE + '/Textures', BASE + '/Materials'
store, tools, lib = u.EditorAssetLibrary, u.AssetToolsHelpers.get_asset_tools(), u.MaterialEditingLibrary
P, SM = u.MaterialProperty, u.MaterialShadingModel
LINEAR = ('ORM', 'Mask', 'FurLength', 'FurDensity', 'FurDirection', 'Cards', 'Brush')   # sRGB ではないもの（名前の末尾）


def load(n): return store.load_asset(f'{TEX}/{n}') if store.does_asset_exist(f'{TEX}/{n}') else None


def textures(src, prefix='T_Kiji_'):
    jobs = []
    for f in sorted(glob.glob(f'{src}/textures/{prefix}*.png')):
        t = u.AssetImportTask(); t.set_editor_properties(dict(filename=f, destination_path=TEX, destination_name=os.path.basename(f)[:-4], automated=True, save=False, replace_existing=True)); jobs.append(t)
    tools.import_asset_tasks(jobs)
    for t in jobs:
        n = str(t.destination_name); x = load(n); assert x, n
        C = u.TextureCompressionSettings; kind = n.split('_')[-1]
        x.set_editor_properties(dict(srgb=kind not in LINEAR and kind != 'Normal', compression_settings=C.TC_NORMALMAP if kind == 'Normal' else C.TC_BC7 if kind == 'Cards' else C.TC_MASKS if kind in LINEAR else C.TC_DEFAULT,
            flip_green_channel=kind == 'Normal', never_stream=True, lod_group=u.TextureGroup.TEXTUREGROUP_CHARACTER_NORMAL_MAP if kind == 'Normal' else u.TextureGroup.TEXTUREGROUP_CHARACTER))
        if kind == 'Cards': x.set_editor_properties(dict(do_scale_mips_for_alpha_coverage=True, alpha_coverage_thresholds=u.Vector4(0, 0, 0, .33)))
    u.log(f'KIJI textures {prefix} {len(jobs)}')


class M:
    """材質 1 つ。式は (ノード, 出力名) で受け渡す"""
    def __init__(s, name, **k):
        path = f'{MAT}/{name}'
        s.m = store.load_asset(path) if store.does_asset_exist(path) else tools.create_asset(name, MAT, u.Material, u.MaterialFactoryNew())
        lib.delete_all_material_expressions(s.m); s.m.set_editor_properties(k); s.y = 0
    def node(s, kind, **k):
        n = lib.create_material_expression(s.m, getattr(u, 'MaterialExpression' + kind), -700 + s.y % 3 * 60, s.y * 130); s.y += 1
        if k: n.set_editor_properties(k)
        return n
    def wire(s, a, n, pin):
        if pin is None: pin = str(lib.get_material_expression_input_names(n)[0])
        a = s.val(a); o, out = a if isinstance(a, tuple) else (a, ''); assert lib.connect_material_expressions(o, out, n, pin), (s.m.get_name(), out, pin)
    def val(s, v):
        if isinstance(v, (int, float)): return s.node('Constant', r=float(v))
        if isinstance(v, list): return s.node('Constant3Vector', constant=u.LinearColor(*v, 1)) if len(v) == 3 else s.node('Constant2Vector', r=v[0], g=v[1])
        return v
    def param(s, name, v): return s.node('ScalarParameter', parameter_name=name, default_value=v) if isinstance(v, (int, float)) else s.node('VectorParameter', parameter_name=name, default_value=u.LinearColor(*v, 1))
    def tex(s, name, uv=None, kind=None, scale=None):
        t = load(name)
        if not t: return None
        k = name.split('_')[-1]; S_ = u.MaterialSamplerType
        n = s.node('TextureSampleParameter2D', parameter_name=k, texture=t, sampler_type=S_.SAMPLERTYPE_NORMAL if k == 'Normal' else S_.SAMPLERTYPE_LINEAR_COLOR if k == 'Cards' else S_.SAMPLERTYPE_MASKS if k in LINEAR else S_.SAMPLERTYPE_COLOR)
        if uv is not None: s.wire(uv, n, 'UVs')
        return n
    def hlsl(s, size, code, **a):
        pins = []
        for k in a: p = u.CustomInput(); p.set_editor_property('input_name', k); pins.append(p)
        c = s.node('Custom', code=code, output_type=getattr(u.CustomMaterialOutputType, f'CMOT_FLOAT{size}'), inputs=pins)
        for k, v in a.items(): s.wire(v, c, k)
        return c
    def noise(s, scale, lo=-1., hi=1., levels=2):
        """静止姿勢の位置で引く細かなむら（動いても皮膚の上で泳がない）"""
        n = s.node('Noise', scale=scale, output_min=lo, output_max=hi, levels=levels, noise_function=u.NoiseFunction.NOISEFUNCTION_GRADIENT_TEX3D, turbulence=False); v = s.node('VertexInterpolator'); s.wire(s.node('PreSkinnedPosition'), v, None); s.wire(v, n, None); return n
    def bump(s, h, k):
        """高さ → 接空間の法線（画面微分）"""
        return s.hlsl(3, 'float3 p=Parameters.WorldPosition_CamRelative; float3 n=Parameters.TangentToWorld[2]; float3 dx=ddx(p),dy=ddy(p); float hx=ddx(h)*k,hy=ddy(h)*k; float3 a=cross(dy,n),b=cross(n,dx); float d=dot(dx,a); float3 g=sign(d)*(hx*a+hy*b); return TransformWorldVectorToTangent(Parameters.TangentToWorld,normalize(max(abs(d),1e-9)*n-g));', h=h, k=k)
    def done(s, **pins):
        for k, v in pins.items():
            if v is None: continue
            v = s.val(v); o, out = v if isinstance(v, tuple) else (v, ''); assert lib.connect_material_property(o, out, getattr(P, 'MP_' + k)), (s.m.get_name(), k)
        lib.recompile_material(s.m); return s.m


def skin():
    """皮膚。薄い所（耳）は Mask.G だけ裏からの光を通す。両面の耳でも、裏の壁の影は不透明度を下げて抜く"""
    s = M('M_Kiji_skin', shading_model=SM.MSM_SUBSURFACE, used_with_skeletal_mesh=True, used_with_morph_targets=True)
    base, orm, nrm, mask = s.tex('T_Kiji_BaseColor'), s.tex('T_Kiji_ORM'), s.tex('T_Kiji_Normal'), s.tex('T_Kiji_Mask')
    thin = (mask, 'G') if mask else s.val(0.)
    sss = (mask, 'R') if mask else s.val(.3)
    glow = s.param('ThinColor', [.80, .36, .26]); deep = s.param('SkinColor', [.62, .26, .19])
    s.done(BASE_COLOR=base, ROUGHNESS=s.hlsl(1, 'return clamp(r,.38,.95);', r=(orm, 'G')), AMBIENT_OCCLUSION=(orm, 'R'), NORMAL=nrm, SPECULAR=.35,
        SUBSURFACE_COLOR=s.hlsl(3, 'return lerp(b*d*sss, g, thin);', b=base, d=deep, g=glow, sss=sss, thin=thin), OPACITY=s.hlsl(1, 'return lerp(.92,.50,thin);', thin=thin))


def wet(name, color, rough, coat, scale, depth, tex=False, sss=None):
    """濡れた部位：下地はざらつかせ、上に薄い水の膜（クリアコート）を重ねる"""
    s = M(name, shading_model=SM.MSM_CLEAR_COAT, used_with_skeletal_mesh=True, used_with_morph_targets=True)
    b = s.tex('T_Kiji_BaseColor') if tex else None
    h = s.noise(scale, 0, 1, 3)
    base = s.hlsl(3, 'return c*lerp(.78,1.1,h);', c=b or s.param('Color', color), h=h)
    s.done(BASE_COLOR=base, ROUGHNESS=rough, SPECULAR=.5, NORMAL=s.bump(h, depth), CUSTOM_DATA0=coat, CUSTOM_DATA1=s.hlsl(1, 'return lerp(.10,.30,h);', h=h))


def solid(name, color, rough, sub, opacity=.7, scale=6., depth=0., spec=.5, tex=False, two=False):
    s = M(name, shading_model=SM.MSM_SUBSURFACE, used_with_skeletal_mesh=True, used_with_morph_targets=True, two_sided=two)
    b = s.tex('T_Kiji_BaseColor') if tex else None; h = s.noise(scale, 0, 1, 3); base = s.hlsl(3, 'return c*lerp(.82,1.1,h);', c=b or s.param('Color', color), h=h)
    s.done(BASE_COLOR=base, ROUGHNESS=rough, SPECULAR=spec, SUBSURFACE_COLOR=s.param('Under', sub), OPACITY=opacity, NORMAL=s.bump(h, depth) if depth else None)


def eyes():
    s = M('M_Kiji_eye', shading_model=SM.MSM_SUBSURFACE, used_with_skeletal_mesh=True, used_with_morph_targets=True)      # 角膜で曲がった光が虹彩全体へ回る分を、皮下散乱で近似する
    n = s.tex('T_Kiji_Eye_Normal')
    e = s.tex('T_Kiji_Eye'); s.done(BASE_COLOR=e, ROUGHNESS=.55, SPECULAR=.2, NORMAL=n, SUBSURFACE_COLOR=s.hlsl(3, 'return saturate(c*k);', c=e, k=s.param('Glow', 1.1)), OPACITY=s.param('Depth', .30))
    # 角膜：透明の殻。鏡面反射だけを足す。BLEND_TRANSLUCENT は反射にも不透明度が掛かって消えるので、乗算済みの合成を使う
    for name, alpha, rough in (('M_Kiji_cornea', .02, .035), ('M_Kiji_tearline', .10, .06)):
        s = M(name, blend_mode=u.BlendMode.BLEND_ALPHA_COMPOSITE, used_with_skeletal_mesh=True, used_with_morph_targets=True, translucency_lighting_mode=u.TranslucencyLightingMode.TLM_SURFACE_PER_PIXEL_LIGHTING,
              screen_space_reflections=True, two_sided=False)
        s.done(BASE_COLOR=[0., 0., 0.], ROUGHNESS=s.param('Roughness', rough), SPECULAR=.55, OPACITY=s.param('Opacity', alpha))


FAR = [.84, .856, .955]                                       # 最遠景の面の明るさ合わせ（lod_match.py の測定から）
TINT = [.60, .53, .46]                                      # UE の毛は散乱で明るく白っぽくなるので、Blender の見た目に合わせて落とす


def hair():
    """ストランド：1 本ずつの色（groom_color）をそのまま使い、毛ごとの乱数で粗さを散らす"""
    s = M('M_Kiji_hair', shading_model=SM.MSM_HAIR, used_with_hair_strands=True, two_sided=True)
    a = s.node('HairAttributes')
    s.done(BASE_COLOR=s.hlsl(3, 'return saturate(c*t);', c=(a, 'BaseColor'), t=s.param('Tint', TINT)),
        ROUGHNESS=s.hlsl(1, 'return clamp(r+(q-.5)*.12,.2,.9);', r=s.param('Roughness', .46), q=(a, 'Seed')), SPECULAR=s.param('Specular', .30), METALLIC=s.param('Scatter', .75))


def cards():
    """毛カード：頂点色（植えた場所の毛色、sRGB で入っている）× 網の濃淡（0.5 が等倍）。CPD0 = 隠す量（0 で全部見える）"""
    s = M('M_Kiji_fur_card', shading_model=SM.MSM_HAIR, blend_mode=u.BlendMode.BLEND_MASKED, two_sided=True, used_with_skeletal_mesh=True, tangent_space_normal=True, opacity_mask_clip_value=.33)
    c = s.tex('T_Kiji_Cards'); v = s.node('VertexColor')
    hide = s.node('ScalarParameter', parameter_name='Hide', default_value=0., use_custom_primitive_data=True, primitive_data_index=0)
    # 網点は画面の位置と時刻で動かす。TSR が平均して半透明に見える
    mask = s.hlsl(1, 'float d=InterleavedGradientNoise(Parameters.SvPosition.xy, View.StateFrameIndexMod8); return a*step(h, .999*d+.0005);', a=(c, 'A'), h=hide)
    s.done(BASE_COLOR=s.hlsl(3, 'return saturate(pow(max(v,0),2.2)*t*lerp(.35,1.65,g));', v=v, g=(c, 'R'), t=s.param('Tint', TINT)), OPACITY_MASK=mask,
        ROUGHNESS=s.param('Roughness', .5), SPECULAR=s.param('Specular', .28), METALLIC=s.param('Scatter', .75), NORMAL=s.val([0., -1., 0.]))


def far():
    """LOD3：毛を焼き込んだ面。毛並みは法線と粗さで見せる"""
    s = M('M_Kiji_body_far', used_with_skeletal_mesh=True)
    b = s.tex('T_Kiji_Far_BaseColor') or s.tex('T_Kiji_BaseColor'); o = s.tex('T_Kiji_ORM')
    s.done(BASE_COLOR=s.hlsl(3, 'return saturate(b*t);', b=b, t=s.param('Tint', FAR)), ROUGHNESS=.85, SPECULAR=.18, NORMAL=s.tex('T_Kiji_Far_Normal') or s.tex('T_Kiji_Normal'), AMBIENT_OCCLUSION=(o, 'R'))


def ground():
    s = M('M_Ground')
    p = s.node('WorldPosition'); n = s.node('Noise', scale=.35, output_min=0., output_max=1., levels=5, noise_function=u.NoiseFunction.NOISEFUNCTION_GRADIENT_TEX3D, turbulence=False); s.wire(p, n, None)
    s.done(BASE_COLOR=s.hlsl(3, 'return lerp(float3(.17,.155,.135),float3(.27,.25,.22),n);', n=n), ROUGHNESS=s.hlsl(1, 'return lerp(.62,.85,n);', n=n), SPECULAR=.4)


def assign():
    for n in ('SK_Kiji', 'SK_KijiFur'):
        p = f'{BASE}/Mesh/{n}'
        if not store.does_asset_exist(p): continue
        mesh = store.load_asset(p); slots = mesh.materials; miss = []
        for i in range(len(slots)):
            q = slots[i]; a = f'{MAT}/M_Kiji_{q.material_slot_name}'
            if store.does_asset_exist(a): q.material_interface = store.load_asset(a); slots[i] = q
            else: miss.append(str(q.material_slot_name))
        mesh.set_editor_property('materials', slots); u.log(f'KIJI {n} slots {len(slots)} missing {miss}')
    p = BASE + '/Groom/GR_Kiji'
    if store.does_asset_exist(p):
        g = store.load_asset(p); r = g.get_editor_property('hair_groups_rendering'); h = store.load_asset(MAT + '/M_Kiji_hair')
        names = [f'fur_{i}' for i in range(len(r))]
        mats = []
        for n in names: x = u.HairGroupsMaterial(); x.set_editor_property('material', h); x.set_editor_property('slot_name', n); mats.append(x)
        g.set_editor_property('hair_groups_materials', mats)
        for i, n in enumerate(names):                    # MaterialSlotName は Python に出ていないので文字列で入れる
            x = r[i]; t = re.sub(r'MaterialSlotName="[^"]*"', f'MaterialSlotName="{n}"', x.export_text())
            if 'MaterialSlotName' not in t: t = f'(MaterialSlotName="{n}",' + t[1:]
            x.import_text(t); r[i] = x; assert n in r[i].export_text(), t
        g.set_editor_property('hair_groups_rendering', r)


def build(src=None):
    skin(); hair(); cards(); far(); eyes(); ground()
    wet('M_Kiji_nose', [.42, .17, .14], .42, .85, 14., .010, tex=True)
    wet('M_Kiji_mouth', [.44, .15, .14], .5, .8, 5., .006, tex=False)
    wet('M_Kiji_gums', [.42, .13, .12], .45, .9, 5., .004)
    wet('M_Kiji_tongue', [.55, .20, .19], .55, .7, 16., .016)
    solid('M_Kiji_pad', [.30, .16, .14], .62, [.45, .12, .08], .75, 12., .010, tex=True)
    solid('M_Kiji_claw', [.62, .52, .43], .28, [.75, .42, .30], .45, 4.)
    solid('M_Kiji_teeth', [.80, .74, .62], .18, [.80, .62, .42], .55, 3.)
    solid('M_Kiji_whisker', [.82, .80, .76], .35, [.6, .58, .52], .5, 1., two=True)
    assign()
    for a in store.list_assets(MAT):
        m = store.load_asset(a)
        if isinstance(m, u.Material):
            bad = lib.get_material_error_expressions(m) if hasattr(lib, 'get_material_error_expressions') else []
            if bad: u.log_error(f'KIJI {m.get_name()} {[str(b.get_name()) for b in bad]}')


# ============================================================ 絵画調（スタイライズド PBR）
# 光の当たり方・落ちる影・環境光はエンジンの標準のまま使い、材質の側で 4 つだけ足す。
#   1 段  : 主光へ向く角度を 3 段（陰・中・明）へ寄せた法線を渡す。標準の拡散反射がそのまま段になり、落ちる影も掛かる
#   2 陰の色: 陰を沈ませない分だけ、青紫に寄せた地の色を自己発光で足す（量は C++ が主光と空の強さから渡す）
#   3 縁取り: 主光の反対側と上の輪郭に、毛の色を帯びた暖かい光を足す（法線の絵は弱く使う。そのまま使うと、胴の内側にも点々と光る）
#   4 目    : 虹彩は平らに塗り、光点は角膜の面に描く
# 光は Custom Primitive Data で受け取る（AKijishiroCat::PaintLight）: 0-2 主光へ向かう向き、4-6 主光の強さ、7 直接光の割合、8-10 陰に足す強さ
PAINT = dict(skin='body', nose='body', mouth='body', pad='body', body_far='body', tuft='tuft', eye='eye', cornea='glint', tearline='none',
             claw=[.72, .60, .50], teeth=[.86, .82, .72], gums=[.45, .18, .18], tongue=[.62, .26, .27], whisker=[.93, .90, .84])     # スロット → 材質 M_KijiP_*（色だけの物は M_KijiP_part の派生）
# 主光が無ければ普通の法線。境目は筆の跡（Brush.R）に沿って少し揺らす
BAND = """
float3 L=key; float l2=dot(L,L); if(l2<.25) return N;
L*=rsqrt(l2); float r=dot(N,L), x=r+(h-.5)*.12;
float d=lerp(min(r,0),mid,smoothstep(wide.x,wide.y,x))+(1-mid)*smoothstep(.42,.70,x);
float3 T=N-L*r; T*=rsqrt(max(dot(T,T),1e-6)); return normalize(L*d+T*sqrt(saturate(1-d*d)));"""
GLOW = """
float3 V=Parameters.CameraVector,G=normalize(lerp(normalize(Parameters.TangentToWorld[2]),N,.3)); float up=N.z*.5+.5, lum=dot(alb,float3(.2126,.7152,.0722));
float3 cool=max(0,lum+(alb-lum)*1.15), shade=float3(.83,.82,1.24)*lerp(float3(1.05,.93,.80),float3(.86,.93,1.10),up)*lerp(.45,1,ao);
float3 L=key*rsqrt(max(dot(key,key),1e-6)); float F=smoothstep(.56,.80,1-saturate(dot(G,V)))*smoothstep(-.35,.55,dot(G,normalize(float3(-L.xy,.55))));
return cool*shade*fill+F*lerp(.45,1,ao)*k*float3(1,.92,.76)*min(alb*1.15+.018,.22)*(sun+fill*.5);"""


GAIN = .44                                                  # 塗りは「日なたで見えてほしい色」で描いてある。撮影台の露出（反射率 0.5 が白に近い）に合わせて反射率へ直す
SHADE_LIFT = .14                                            # 陰に足す明るさ。DA_Kijishiro の ShadeLift へ入れる


def paint_pins(s, alb, N, ao=1., h=.5, rough=.85, spec=0., wide=[0., .24]):
    alb = s.hlsl(3, 'float l=dot(a,float3(.2126,.7152,.0722)); return max(0,l+(a-l)*sat)*g;', a=alb, sat=s.param('Saturation', .94), g=s.param('Gain', GAIN))
    key, sun, fill = (s.node('VectorParameter', parameter_name=n, use_custom_primitive_data=True, primitive_data_index=i) for n, i in (('KeyDir', 0), ('KeyLight', 4), ('ShadeLight', 8)))
    N = s.hlsl(3, N) if isinstance(N, str) else N
    s.done(BASE_COLOR=s.hlsl(3, 'return a*g;', a=alb, g=(sun, 'A')), ROUGHNESS=rough, SPECULAR=spec, AMBIENT_OCCLUSION=ao, NORMAL=s.hlsl(3, BAND, N=N, key=key, h=h, mid=s.param('MidTone', .74), wide=wide),
        EMISSIVE_COLOR=s.hlsl(3, GLOW, alb=alb, N=N, ao=ao, key=key, sun=sun, fill=fill, k=s.param('Rim', .85)))


def paint():
    on = dict(used_with_skeletal_mesh=True, used_with_morph_targets=True); world = dict(tangent_space_normal=False, **on)
    s = M('M_KijiP_body', **world)
    b, o, n, h = (s.tex('T_KijiP_' + k) for k in ('BaseColor', 'ORM', 'Normal', 'Brush'))
    paint_pins(s, b, s.hlsl(3, 'return normalize(TransformTangentVectorToWorld(Parameters.TangentToWorld,n));', n=n), (o, 'R'), (h, 'R'), (o, 'G'), s.hlsl(1, 'return .5*smoothstep(.40,.32,r);', r=(o, 'G')))      # つやは鼻だけ
    # 毛束：根元は真下の体の塗り、先は束の色。法線は体の面へ寄せて書き出してあるので、裏でも返さない
    s = M('M_KijiP_tuft', two_sided=True, **world)
    tip, root = s.tex('T_KijiP_BaseColor', s.node('TextureCoordinate', coordinate_index=0)), s.tex('T_KijiP_BaseColor', s.node('TextureCoordinate', coordinate_index=1))
    # 柄の境目（縞と地、白と茶）をまたぐ束だけは、筆で塗り分けたように狭い幅で色を替える。明暗の境目は 1 束ごとに切り替わって見えないよう、体より広くとる
    paint_pins(s, s.hlsl(3, 'float3 w=float3(.2126,.7152,.0722); float j=smoothstep(.13,.26,abs(sqrt(dot(a,w))-sqrt(dot(b,w)))), q=t.x+(frac(dot(u,float2(91.7,57.3)))-.5)*.1; return lerp(a,b,lerp(smoothstep(.45,.95,t.x),smoothstep(.62,.70,q),j))*lerp(.92,1.12,smoothstep(.15,1,t.x));', a=root, b=tip,
        t=s.node('TextureCoordinate', coordinate_index=2), u=s.node('TextureCoordinate', coordinate_index=0)), 'return normalize(Parameters.TangentToWorld[2]);', wide=[-.08, .34])
    s = M('M_KijiP_part', two_sided=True, **world)
    paint_pins(s, s.param('Color', [.8, .8, .8]), 'return normalize(Parameters.TangentToWorld[2]);', rough=.6)
    s = M('M_KijiP_eye', **on); e = s.tex('T_KijiP_Eye'); g = s.param('Gain', GAIN)
    sun, fill = (s.node('VectorParameter', parameter_name=n, use_custom_primitive_data=True, primitive_data_index=i) for n, i in (('KeyLight', 4), ('ShadeLight', 8)))
    s.done(BASE_COLOR=s.hlsl(3, 'return a*.40*g;', a=e, g=g), ROUGHNESS=.9, SPECULAR=0., EMISSIVE_COLOR=s.hlsl(3, 'return a*g*(sun*.30+fill*1.1);', a=e, g=g, sun=sun, fill=fill))
    # 光点：瞳孔の左上（カメラから見て）に大きく 1 つ、右下に弱い照り返しを 1 つ。映り込みどおりに置くと、外を向いた両目では鼻側へ寄ってまぶたに切られるので、
    # 角膜の UV（中心 = 瞳孔、半径 .49 = 眼球の縁）と接線から目の前向き A を求め、それを土台にして見る向きへは少しだけ付いて動かす
    s = M('M_KijiP_glint', shading_model=SM.MSM_UNLIT, blend_mode=u.BlendMode.BLEND_TRANSLUCENT, **on)
    sun, fill = (s.node('VectorParameter', parameter_name=n, use_custom_primitive_data=True, primitive_data_index=i) for n, i in (('KeyLight', 4), ('ShadeLight', 8)))
    a = s.hlsl(2, """float3 V=Parameters.CameraVector,E=normalize(Parameters.TangentToWorld[2]),T=normalize(Parameters.TangentToWorld[0]),B=normalize(Parameters.TangentToWorld[1]),x=normalize(cross(float3(0,0,1),-V)),y=cross(-V,x);
float2 q=(uv-.5)*2.04; float z=sqrt(saturate(1-dot(q,q))),w=sqrt(max(1-q.y*q.y,1e-4)); float3 A=normalize(E*z-T*(q.x/w)-B*(q.y*z/w)),O=normalize(lerp(A,V,.22));
return float2(smoothstep(.9882,.9926,dot(E,normalize(O-x*.13+y*.215))),.07*smoothstep(.9925,.9968,dot(E,normalize(O+x*.15-y*.19))));""", uv=s.node('TextureCoordinate', coordinate_index=0))
    s.done(EMISSIVE_COLOR=s.hlsl(3, 'return lerp(float3(1,.9,.7),1,a.x)*(sun*.7+fill*1.0);', a=a, sun=sun, fill=fill), OPACITY=s.hlsl(1, 'return saturate(a.x+a.y);', a=a))
    s = M('M_KijiP_none', shading_model=SM.MSM_UNLIT, blend_mode=u.BlendMode.BLEND_TRANSLUCENT, **on); s.done(EMISSIVE_COLOR=0., OPACITY=0.)
    part = store.load_asset(MAT + '/M_KijiP_part'); out = {}
    for slot, v in PAINT.items():
        name = f'M_KijiP_{slot if isinstance(v, list) else v}'; path = f'{MAT}/{name}'
        if isinstance(v, list):
            m = store.load_asset(path) if store.does_asset_exist(path) else tools.create_asset(name, MAT, u.MaterialInstanceConstant, u.MaterialInstanceConstantFactoryNew())
            lib.set_material_instance_parent(m, part); lib.set_material_instance_vector_parameter_value(m, 'Color', u.LinearColor(*v, 1)); lib.update_material_instance(m)
        out[slot] = store.load_asset(path); assert out[slot], path
    p = f'{BASE}/Mesh/SK_Kiji_Tufts'
    if store.does_asset_exist(p):
        mesh = store.load_asset(p); q = mesh.materials
        for i in range(len(q)): x = q[i]; x.material_interface = out[str(x.material_slot_name)]; q[i] = x
        mesh.set_editor_property('materials', q)
    u.log(f'KIJI paint slots {len(out)}'); return out
