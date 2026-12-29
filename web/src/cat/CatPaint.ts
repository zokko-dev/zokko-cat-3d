/**
 * 絵画調（スタイライズド PBR）の猫。塗りの体・葉の形の毛束・描いた目を、写実の版と同じ骨と補正シェイプで動かす。
 * 初めて絵画調を選んだときに、この部品と素材（paint*）を読み込む。写実の版だけを使う間は、何も読まず、何も作らない。
 * 陰影は明暗の境目を 2 本持つやわらかい段で、陰に色を付け、縁だけを明るく取る。値の元は ../../../qa/paint_preview.py。
 */
import { BufferAttribute, BufferGeometry, DetachedBindMode, DoubleSide, Group, InstancedBufferGeometry, LinearMipmapLinearFilter, Matrix4, Mesh, NoColorSpace, PerspectiveCamera, SkinnedMesh, Sphere, SRGBColorSpace, Vector3, Vector4, type DirectionalLight, type Material, type Scene, type Skeleton, type Texture } from 'three';
import { LightingModel, MeshStandardNodeMaterial, NodeMaterial, QuadMesh, RenderTarget, type WebGPURenderer } from 'three/webgpu';
import { reader, type CatAssets, type Pack } from './CatAssets';
import { COATS, EYES, LONG, PAINT_COATS, PAINTS, RISE, type Paint } from './CatConfig';
import { attr, skinned, small } from './CatGeometry';
import { belowBody, eyeSurface, partsTable, pupilEdge, whisker, type EyeFrame, type LookUniforms } from './CatMaterials';
import type { CatLook } from './types';
import { T, cover, ss, type N } from './tsl';

const { Fn, attribute, cross, diffuseColor, dot, float, int, max, mix, normalGeometry, normalLocal, normalMap, normalView, normalViewGeometry, positionGeometry, positionLocal, positionViewDirection, roughness, texture, uniform, uniformArray, uv, varying, vec2, vec3, vec4 } = T;

type PaintTexture = 'color' | 'tone' | 'mask' | 'surface' | 'normal' | 'eye';
export interface PaintAssets { pack: Pack<{ morphScale: number; growScale: number; tufts: number }>; textures: Record<PaintTexture, Texture> }
const cache = new Map<string, Promise<PaintAssets>>(), watching = new Set<(ratio: number) => void>();
/** 絵画調の素材（約 5 MB）。何匹いても 1 度だけ読む */
export function loadPaint(base: string, onProgress?: (ratio: number) => void): Promise<PaintAssets> {
  if (onProgress) watching.add(onProgress);                                                         // 先に読み始めていても、進み具合は後から来た人にも伝える
  let p = cache.get(base);
  if (!p) {
    const { pack, image } = reader(base, (r) => watching.forEach((f) => f(r))), names: PaintTexture[] = ['color', 'tone', 'mask', 'surface', 'normal', 'eye'];
    p = Promise.all([pack<PaintAssets['pack']['meta']>('paint'), ...names.map((k) => image(`paint_${k}`, k === 'eye' ? SRGBColorSpace : NoColorSpace))] as const)
      .then(([pack, ...images]) => ({ pack: pack as PaintAssets['pack'], textures: Object.fromEntries(images.map((e, i) => [names[i], (e as readonly [string, Texture])[1]])) as PaintAssets['textures'] }));
    cache.set(base, p);
    p.catch(() => cache.delete(base)).finally(() => watching.clear());
  }
  return p;
}

/** 次のコマまで待つ（裏のタブではコマが来ないので、時間でも進める） */
const breath = (): Promise<void> => new Promise((r) => { const t = setTimeout(r, 60); requestAnimationFrame(() => { clearTimeout(t); r(); }); });

// ---------------------------------------------------------------- 陰影
/** 陰影の値。paint_preview.py の STYLE にあたる。主光と環境の強さは舞台の光から来るので、ここは比だけを持つ */
export const STYLE = {
  /** 明暗の境目（面の向きと主光の内積）: 陰→中, 中→明 */
  band: [[-0.1, 0.16], [0.42, 0.7]], lift: 0.1,
  /** 主光を正面から受けた真っ白な面の、画面での明るさの上限（露出を掛けた後）。日の低い朝夕に、白い毛だけが飛んで筆の跡が消えるのを防ぐ */
  cap: 0.95,
  /** 落ちる影の縁をならす範囲 */
  shadow: [0.25, 0.75],
  /** 陰に掛ける色（青紫）と、陰の側・光の側に足す環境光の量、主光に掛ける色（わずかに暖かい） */
  shade: [1.18, 1.1, 1.42], fill: 0.68, key: [1.05, 1, 0.94], saturate: 1.1, ao: 0.55,
  /** 縁取り: 面が横を向く度合いの範囲, 色, 強さ, くぼみでの残り */
  rim: [0.5, 0.74], rimColor: [1, 0.93, 0.8], rimLight: 1.25, rimFill: 0.22, rimShade: 0.45,
} as const;
const V3 = (c: readonly number[]) => vec3(c[0], c[1], c[2]);
const LUMA = () => vec3(0.2126, 0.7152, 0.0722);

export interface PaintInputs {
  /** まわりからの遮られ方と、濡れたつやの量 */
  ao: N; wet: N;
  /** 縁取りの強さ */
  rim: N;
  isKey: (light: unknown) => boolean;
}
/** 主光で 3 段（陰・中・明）に分け、陰の側は環境光を青紫へ寄せて塗る。ほかの光は縁取りに使う */
class PaintLighting extends LightingModel {
  private lit: N;
  constructor(private readonly p: PaintInputs) { super(); }
  override start(builder: N): void {
    this.lit = float(0).toVar('paintLit');
    super.start(builder);
  }
  override direct({ lightDirection: L, lightColor, lightNode, reflectedLight }: N): void {
    const { ao, wet, rim, isKey } = this.p, n = normalView, V = positionViewDirection, c = diffuseColor.rgb, raw = lightNode.baseColorNode ?? lightColor;
    const nl = dot(n, L).toVar(), light = vec3(raw).div(Math.PI), open = lightNode.baseColorNode ? ss(...STYLE.shadow, dot(lightColor, vec3(1)).div(dot(raw, vec3(1)).max(1e-5))) : float(1);
    if (isKey(lightNode.light)) {
      const S = open.toVar(), k1 = ss(...STYLE.band[0], nl).mul(S).toVar(), k2 = ss(...STYLE.band[1], nl).mul(S);
      this.lit.assign(k1);
      const full = light.mul(V3(STYLE.key)).toVar(), warm = full.div(max(full.x, full.y, full.z).mul(T.toneMappingExposure).div(STYLE.cap).max(1)).toVar();
      reflectedLight.directDiffuse.addAssign(c.mul(warm).mul(k1.mul(ao.mul(0.08).add(0.92)).add(k2.mul(STYLE.lift)).min(1)));                    // 主光をそのまま受けた明るさより上へは出さない（白が飛んで、塗りの筆跡が消えるため）
      reflectedLight.directSpecular.addAssign(warm.mul(ss(0.93, 0.975, dot(n, V.add(L).normalize()))).mul(S).mul(wet).mul(0.34));
      return;
    }
    const edge = ss(...STYLE.rim, dot(n, V).clamp(0, 1).oneMinus()).mul(ss(-0.35, 0.55, nl)).mul(mix(float(STYLE.rimShade), float(1), ao)).mul(rim);
    reflectedLight.directSpecular.addAssign(light.mul(V3(STYLE.rimColor)).mul(edge).mul(open.mul(0.7).add(0.3)).mul(c.mul(0.8).add(0.16)).mul(STYLE.rimLight));
    reflectedLight.directDiffuse.addAssign(light.mul(c).mul(ss(-0.1, 0.35, nl)).mul(ao).mul(STYLE.rimFill));
  }
  override indirect(builder: N): void {
    const { irradiance, reflectedLight } = builder.context, c = diffuseColor.rgb, around = irradiance.div(Math.PI).toVar(), lum = dot(c, LUMA());
    const cool = mix(vec3(lum), c, STYLE.saturate).max(0);                                                                                // 陰は沈めるだけでなく、少し鮮やかに
    reflectedLight.indirectDiffuse.addAssign(around.mul(cool.mul(V3(STYLE.shade)).mul(mix(float(1 - STYLE.ao), float(1), this.p.ao)).mul(this.lit.oneMinus()).add(c.mul(STYLE.fill).mul(this.lit))));
  }
}
/** 絵画調の材質。rest は骨で動かす前の頂点に足すずれ（毛の厚み・束の伸び縮み） */
export class PaintMaterial extends MeshStandardNodeMaterial {
  rest: N = null;
  constructor(protected readonly paint: PaintInputs) { super(); }
  static override get type(): string { return 'CatPaintMaterial'; }
  override setupVariants(): void { roughness.assign(0.9); }
  override setupLightingModel(): N { return new PaintLighting(this.paint); }
  override setupPosition(builder: N): N {
    if (this.rest) positionLocal.addAssign(this.rest);
    return super.setupPosition(builder);
  }
}

// ---------------------------------------------------------------- 塗り
const SIZE = 2048, RAMPS = ['ground', 'pale', 'rust', 'dark', 'white'] as const satisfies readonly (keyof Paint)[];
/** sRGB の値 → リニア */
const decode = (c: N): N => T.select(c.lessThanEqual(vec3(0.04045)), c.div(12.92), c.add(0.055).div(1.055).pow(2.4));
/** 今の毛色の塗り（sRGB の値のまま）。キジ白は描いた絵そのもの。ほかの毛色は、同じ一筆ずつの濃淡に別の絵の具を当てる */
class PaintBake {
  readonly target = new RenderTarget(SIZE, SIZE, { depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
  private readonly colors = Array.from({ length: RAMPS.length * 8 }, () => new Vector3());
  private readonly u = { own: uniform(1), second: uniform(0), stripe: uniform(1), white: uniform(new Vector4(1, 0, 0, 0)), skin: uniform(new Vector3(1, 1, 1)) };
  private readonly quad: QuadMesh;
  private fresh = false;

  constructor(assets: CatAssets, paint: PaintAssets) {
    const at = uv(), own = texture(paint.textures.color, at).rgb, tone = texture(paint.textures.tone, at), mask = texture(paint.textures.mask, at), rnd = texture(paint.textures.surface, at).z.sub(0.5);
    const a = texture(assets.textures.coat1, at), b = texture(assets.textures.coat2, at), u = this.u, ramps = uniformArray(this.colors, 'vec3');
    // 柄の境目は一筆ごとにずらし、毛束の先の形でちぎれさせる
    const hue2 = ss(0.44, 0.56, a.z.add(rnd.mul(0.16))).mul(u.second).toVar();
    const pal = (k: (typeof RAMPS)[number], t: N) => {
      const x = t.clamp(0, 1).mul(3).toVar(), i = x.floor().min(2).toVar(), f = x.sub(i), g = mix(f, ss(0.15, 0.85, f), 0.7), o = RAMPS.indexOf(k) * 8, c = (base: number) => mix(ramps.element(int(i).add(base)), ramps.element(int(i).add(base + 1)), g);
      return mix(c(o), c(o + 4), hue2);
    };
    const W = max(max(mask.y.mul(u.white.x), ss(0.42, 0.58, b.x.add(rnd.mul(0.14))).mul(u.white.y)), max(ss(0.58, 0.42, a.y.add(rnd.mul(0.12))).mul(u.white.z), u.white.w)).toVar(), D = mask.x.mul(u.stripe).toVar(), t = tone.x;
    const ground = mix(mix(pal('ground', t), pal('pale', t), tone.y), pal('rust', t), tone.z), made = mix(mix(ground, pal('dark', t.mul(1.05).sub(0.1)), D), pal('white', t.add(0.12)), W);
    // 描いた絵と柄が同じ所は、絵をそのまま使う
    const same = u.own.mul(W.sub(mask.y).abs().oneMinus()).mul(mask.x.mul(u.stripe.oneMinus()).mul(mask.y.oneMinus()).oneMinus()).clamp(0, 1);
    const skin = own.mul(u.skin);
    const m = new NodeMaterial();
    m.fragmentNode = vec4(mix(mix(made, own, same), skin, mask.z).clamp(0, 1), 1);
    m.depthTest = m.depthWrite = false;
    this.quad = new QuadMesh(m);
    this.target.texture.anisotropy = 8;
  }
  set(look: CatLook): void {
    const c = COATS[look.coat], { base, second } = PAINT_COATS[look.coat], u = this.u, fill = (p: Paint, at: number) => RAMPS.forEach((k, i) => p[k].forEach((v, j) => this.colors[i * 8 + at + j].fromArray(v as unknown as number[]).divideScalar(255)));
    fill(PAINTS[base], 0);
    fill(PAINTS[second ?? base], 4);
    u.own.value = base === 'kiji' ? 1 : 0;
    u.second.value = second ? 1 : 0;
    u.stripe.value = Math.min(1, (c.stripe > 0.85 ? 1 : c.stripe) * look.pattern);
    u.white.value.fromArray(c.white);
    // 鼻と肉球の色の倍率は明るさの値なので、絵の具の値へ直す。黒くしすぎると形が消える
    u.skin.value.fromArray(c.skin.map((v) => Math.max(0.14, v) ** (1 / 2.2)));
    this.fresh = false;
  }
  render(renderer: WebGPURenderer): void {
    if (this.fresh) return;
    const before = renderer.getRenderTarget(), mrt = renderer.getMRT();
    renderer.setMRT(null);
    renderer.setRenderTarget(this.target);
    this.quad.render(renderer);
    renderer.setRenderTarget(before);
    renderer.setMRT(mrt);
    this.fresh = true;
  }
  dispose(): void { this.target.dispose(); (this.quad.material as NodeMaterial).dispose(); }
}

// ---------------------------------------------------------------- 網目
interface Shapes { body: readonly [BufferGeometry, BufferGeometry, BufferGeometry]; tufts: InstancedBufferGeometry; parts: BufferGeometry; eye: BufferGeometry }
const shapesOf = new WeakMap<PaintAssets, Shapes>();
function shapes(assets: CatAssets, paint: PaintAssets): Shapes {
  let s = shapesOf.get(paint);
  if (!s) {
    const body = (['body.index', 'body.index1', 'body.index2'] as const).map((k, i) => skinned(assets, k, i < 2).deleteAttribute('tangent')) as unknown as Shapes['body'];      // tangent（毛の寝る向き）があると、法線の絵の軸に使われてしまう
    shapesOf.set(paint, (s = { body, tufts: tuftGeometry(assets, paint.pack), parts: small(assets, 'parts', 1), eye: small(assets, 'eye', 4) }));
  }
  return s;
}
/** 頂点の配列は 8 本まで（WebGPU の既定の上限）なので、値を 4 つずつ詰める */
function tuftGeometry(assets: CatAssets, p: PaintAssets['pack']): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry(), n = p.get('pos').length / 3, info = p.get<Uint16Array>('info'), grow = p.get<Int16Array>('grow'), side = p.get<Int16Array>('side'), normal = p.get<Int16Array>('normal'), coat = p.get('coat');
  const a = [0, 1, 2].map(() => new Float32Array(n * 4)), k = p.meta.growScale / 32767;
  for (let i = 0; i < n; i++) {
    a[0].set([grow[i * 3] * k, grow[i * 3 + 1] * k, grow[i * 3 + 2] * k, info[i * 4] / 65535], i * 4);
    a[1].set([side[i * 3] * k, side[i * 3 + 1] * k, side[i * 3 + 2] * k, info[i * 4 + 1] / 65535], i * 4);
    a[2].set([coat[i * 3], coat[i * 3 + 1], coat[i * 3 + 2], (info[i * 4 + 3] / 65535 - 0.5) * 4], i * 4);
  }
  g.setIndex(new BufferAttribute(p.get<Uint32Array>('index'), 1));
  g.setAttribute('position', attr(p.get('pos'), 3)).setAttribute('normal', attr(Float32Array.from(normal, (v) => v / 32767), 3)).setAttribute('dab', attr(p.get<Uint16Array>('uv'), 4, true));
  g.setAttribute('skinIndex', attr(p.get<Uint8Array>('joint'), 4)).setAttribute('skinWeight', attr(p.get<Uint8Array>('weight'), 4, true));
  g.setAttribute('grow', attr(a[0], 4)).setAttribute('side', attr(a[1], 4)).setAttribute('coat', attr(a[2], 4));
  const start = p.get<Uint32Array>('morphStart'), data = p.get<Int16Array>('morph'), m = p.meta.morphScale / 32767, list = assets.mesh.meta.morphs.map(() => new Float32Array(n * 3));
  for (let i = 0; i < n; i++) for (let j = start[i]; j < start[i + 1]; j++) list[data[j * 4]].set([data[j * 4 + 1] * m, data[j * 4 + 2] * m, data[j * 4 + 3] * m], i * 3);
  g.morphAttributes.position = list.map((x) => attr(x, 3));
  g.morphTargetsRelative = true;
  g.boundingSphere = new Sphere(new Vector3(), 1);
  return g;
}

// ---------------------------------------------------------------- 1 匹ぶん
/** 距離の段階ごとの、体の網目の番号・描く束の割合（1 を超えると全部）・補正シェイプの有無 */
const STEPS = [{ body: 0, tufts: 1.2 }, { body: 0, tufts: 1.2 }, { body: 1, tufts: 0.62 }, { body: 2, tufts: 0.28 }] as const;
/** 毛並みの厚みのこの割合だけ体をふくらませる。素肌のままだと痩せて見え、全部ふくらませると顔と指がつぶれる */
const LIFT = 0.42;

export interface PaintHost { assets: CatAssets; look: LookUniforms; eyes: EyeFrame; skeleton: Skeleton; weights: number[]; webgpu: boolean }

export class CatPaint {
  readonly group = new Group();
  /** 目を大きくしてよい近さか（遠景の体には、まぶたの広がりが無い） */
  close = true;
  private readonly bake: PaintBake;
  private readonly u = { length: uniform(1), fat: uniform(0), eyeGrow: uniform(0), share: uniform(1.2), ramp: Array.from({ length: 4 }, () => new Vector3()), own: uniform(1) };
  private readonly bodies: SkinnedMesh[];
  private readonly tufts: SkinnedMesh;
  private readonly parts: SkinnedMesh;
  private readonly eye: Mesh;
  private readonly materials: Material[];
  private light: DirectionalLight | null = null;
  private tier = 0;

  constructor(host: PaintHost, private readonly paint: PaintAssets) {
    const { assets, skeleton, weights } = host, g = shapes(assets, paint), u = this.u, isKey = (l: unknown) => !this.light || l === this.light;
    this.bake = new PaintBake(assets, paint);
    const tex = this.bake.target.texture, e = assets.skeleton.eye;
    // ---- 骨で動かす前のずれ: 体格・毛並みの厚み・子猫の目
    const long = (w: N, top: number) => mix(float(1), u.length, w.mul(LONG).min(top)), thick = (c: N) => c.x.mul(u.fat).add(c.y.mul(LIFT).mul(long(c.z, 0.85).pow(RISE)));
    const socket = [1, -1].map((k) => { const d = positionGeometry.sub(vec3(e.c[0] * k, e.c[1], e.c[2])).toVar(); return d.mul(u.eyeGrow).mul(ss(e.r * 2.8, e.r * 1.05, d.length())); });
    const surface = texture(paint.textures.surface), wet = ss(0.38, 0.33, surface.y);
    const body = (near: boolean): PaintMaterial => {
      const c = attribute('coat', 'vec4'), m = new PaintMaterial({ ao: surface.x.mul(belowBody(normalLocal, positionLocal.y)), wet, rim: float(1), isKey });
      // coat = [体格でふくらむ割合, 毛並みの厚み, 寝る長さ, 長毛での伸びやすさ]
      m.rest = normalGeometry.mul(thick(vec3(c.x, c.y, c.w)));
      if (near) m.rest = m.rest.add(socket[0]).add(socket[1]);
      m.colorNode = decode(texture(tex).rgb);
      m.normalNode = near ? normalMap(texture(paint.textures.normal), vec2(1, -1)) : normalViewGeometry;
      return m;
    };
    const near = body(true), far = body(false);
    // ---- 毛束。根元は真下の体の塗り、先は一筆の明るい所の色。法線は体に寄せてあるので、裏から見ても反転しない
    const leaf = (() => {
      const grow = attribute('grow', 'vec4'), side = attribute('side', 'vec4'), coat = attribute('coat', 'vec4'), t = varying(grow.w), at = attribute('dab', 'vec4');
      const root = varying(at.zw, 'vRoot'), tip = varying(at.xy, 'vTip'), m = new PaintMaterial({ ao: texture(paint.textures.surface, root).x.mul(belowBody(normalLocal, positionLocal.y)).mul(ss(0, 0.6, t).mul(0.25).add(0.75)), wet: float(0), rim: ss(0.1, 0.7, t), isKey });
      // 長毛では、伸びやすい所ほど長く、幅も広げて、まとまった量感を出す。1 束を 3 つに分け、長さを少しだけ変えて重ねる。
      // 遠くで減らすときは、消える束を根元へ縮め、残る束を太らせる
      const show = ss(u.share, u.share.sub(0.16), side.w), few = u.share.oneMinus().max(0).mul(0.45).add(1), k = float(T.instanceIndex), rnd = side.w.mul(779.1).add(k.mul(0.37)).fract();
      const stretch = long(coat.z, 1.35).pow(0.74).toVar(), more = ss(1, 1.8, stretch), long_ = stretch.mul(k.mul(-0.14).add(1)).mul(rnd.sub(0.5).mul(0.15).mul(more).add(1)), wide = stretch.pow(0.75);
      const across = side.xyz.mul(coat.w), beside = side.xyz.mul(k.equal(1).select(1, k.equal(2).select(-1, 0))).mul(grow.w.mul(0.35).add(0.35)).mul(wide);
      const leafAt = grow.xyz.sub(across).mul(long_).add(across.mul(wide)).add(beside).add(normalGeometry.mul(grow.w.mul(grow.w)).mul(grow.xyz.length()).mul(rnd.mul(0.2).sub(0.04)).mul(more));
      m.rest = normalGeometry.mul(thick(coat)).add(leafAt.mul(show).mul(few)).sub(grow.xyz);
      // 長い毛は重みで垂れる
      m.positionNode = positionLocal.sub(vec3(0, 1, 0).mul(grow.w.mul(grow.w)).mul(grow.xyz.length()).mul(stretch.sub(1).clamp(0, 2)).mul(0.22));
      // 根元から先へ色を移す。柄の境目（縞と地、白と茶）をまたぐ束だけは、筆で塗り分けたように狭い幅で替える。
      // 長毛の束は柄の周期より長く、1 束 1 色では縞が斑点にちぎれるので、伸びる所ほど広い範囲の平均の色を使い、となりの束とつなげる
      const soft = varying(ss(1.02, 1.45, stretch), 'vSoft'), to = texture(tex, tip).level(soft.mul(5.2)).rgb.toVar(), from = mix(texture(tex, root).bias(soft.mul(5.2)).rgb, to.mul(0.9), soft.mul(0.75)).toVar(), jump = ss(0.13, 0.26, dot(from, LUMA()).sub(dot(to, LUMA())).abs()), at_ = t.add(varying(side.w.mul(531.7).fract(), 'vRnd').sub(0.5).mul(0.1));
      m.colorNode = mix(decode(from), decode(to), mix(ss(0.45, 0.95, t), ss(0.62, 0.7, at_), jump)).mul(ss(0.15, 1, t).mul(soft.mul(0.3).add(0.2)).add(0.92));
      m.normalNode = normalViewGeometry;
      m.side = DoubleSide;
      return m;
    })();
    // ---- ひげ・爪・歯・舌
    const bits = (() => {
      const m = new PaintMaterial({ ao: float(1), wet: float(0), rim: float(0.5), isKey }), { is, color } = partsTable(assets.mesh.meta.kinds, { claws: vec3(0.72, 0.6, 0.5), whiskers: vec3(0.93, 0.9, 0.84), teeth: vec3(0.86, 0.82, 0.72), gums: vec3(0.45, 0.18, 0.18), tongue: vec3(0.62, 0.26, 0.27) }), w = whisker(is('whiskers'), 1.5);
      m.positionNode = w.position;
      m.normalNode = normalViewGeometry;
      if (!host.webgpu) { m.opacityNode = w.alpha; m.alphaToCoverage = true; }
      m.colorNode = host.webgpu ? Fn(() => { cover(w.alpha, T.interleavedGradientNoise(T.screenCoordinate.xy)).toStack(); return color; })() : color;
      return m;
    })();
    const eye = eyePaint(paint.textures.eye, host.look, host.eyes, e.limbus, u.own, uniformArray(u.ramp, 'vec3'), isKey);
    this.materials = [near, far, leaf, bits, eye];
    for (const m of this.materials) m.userData.softShadow = 'even';                                                                      // 舞台の影の取り方の合図（Light.ts）

    const skin = (shape: BufferGeometry, m: Material) => { const o = new SkinnedMesh(shape, m); o.bindMode = DetachedBindMode; o.bind(skeleton, new Matrix4()); if (shape.morphAttributes.position) o.morphTargetInfluences = weights; return o; };
    this.bodies = [skin(g.body[0], near), skin(g.body[1], near), skin(g.body[2], far)];
    this.tufts = skin(g.tufts, leaf);
    this.parts = skin(g.parts, bits);
    this.eye = new Mesh(g.eye, eye);
    for (const o of [...this.bodies, this.tufts, this.parts, this.eye]) {
      o.frustumCulled = false;
      o.receiveShadow = true;
      this.group.add(o);
    }
    for (const o of this.bodies) o.castShadow = true;                                                                                    // 毛束は影を落とさない（落とすと鱗のように見える）
    this.tufts.onBeforeRender = () => { g.tufts.setDrawRange(0, this.drawn); g.tufts.instanceCount = this.split; };                                                    // 網目は何匹でも共有するので、描く直前に決める
    this.show(0);
  }

  set keyLight(l: DirectionalLight | null) {
    if (l === this.light) return;
    this.light = l;
    for (const m of this.materials) m.needsUpdate = true;
  }

  /** fat はふくらみ (m)、eyeGrow は子猫の目の足し分 */
  setLook(look: CatLook, furLength: number, fat: number, eyeGrow: number): void {
    const u = this.u, ramp = EYES[look.eye].ramp;
    u.length.value = furLength; u.fat.value = fat; u.eyeGrow.value = eyeGrow;
    u.own.value = ramp ? 0 : 1;
    if (ramp) [[2, 0.16], [2, 0.75], [1, 1], [0, 1.12]].forEach(([i, k], j) => u.ramp[j].fromArray(ramp[i] as unknown as number[]).multiplyScalar(k));
    this.bake.set(look);
    this.split = furLength > 1.5 ? 3 : 1;
    this.density = Math.min(1.25, 0.4 + 0.8 * look.furDensity);
    this.show(this.tier);
  }
  private density = 1.2;

  /** 距離の段階。0-1 近く, 2 中くらい, 3 遠景 */
  show(tier: number): void {
    this.tier = tier;
    const s = STEPS[tier], index = this.tufts.geometry.index!, share = (s.tufts * this.density) / 1.2;
    this.close = tier < 3;
    this.bodies.forEach((o, i) => (o.visible = i === s.body));
    this.u.share.value = share;
    // 束は散らばる順に並べてあるので、描かない分は後ろから切る
    this.drawn = Math.min(index.count, Math.ceil((share * index.count) / 3 + 40) * 3);
  }
  private drawn = 0;
  /** 1 束を何枚に分けて描くか。長毛だけ増やす */
  private split = 1;

  update(renderer: WebGPURenderer): void {
    this.bake.render(renderer);
  }

  /** すべての段階の材質を先に作っておく。画面が止まらないよう、絵も網目も 1 つずつ、間に 1 コマ以上はさんで送る */
  async compile(renderer: WebGPURenderer, scene: Scene): Promise<void> {
    const camera = new PerspectiveCamera(40, 1.5, 0.05, 50), all = [...this.bodies, this.tufts, this.parts, this.eye], seen = all.map((o) => o.visible);
    for (const t of Object.values(this.paint.textures)) { renderer.initTexture(t); await breath(); }
    this.bake.render(renderer);
    await breath();
    const jobs: Promise<void>[] = [];
    for (const o of all) {
      all.forEach((x) => (x.visible = x === o));
      jobs.push(renderer.compileAsync(this.group, camera, scene));                                                                       // 描く物の一覧は、呼んだ時点で決まる
      all.forEach((x, i) => (x.visible = seen[i]));
      await breath();
    }
    await Promise.all(jobs);
  }

  stats(): { triangles: number; drawCalls: number } {
    const on = [...this.bodies.filter((o) => o.visible), this.parts, this.eye] as Mesh[];
    return { triangles: Math.round((on.reduce((n, o) => n + o.geometry.index!.count, 0) + this.drawn * this.split) / 3), drawCalls: on.length + 1 };
  }

  dispose(): void {
    this.bake.dispose();
    for (const m of this.materials) m.dispose();
  }
}

// ---------------------------------------------------------------- 目
/** 絵の虹彩を瞳孔の形に合わせて引き延ばし、大きい光点を 1 つ、弱い照り返しを 1 つ描く。映り込みは使わない */
function eyePaint(tex: Texture, look: LookUniforms, frame: EyeFrame, limbus: number, own: N, ramp: N, isKey: PaintInputs['isKey']): NodeMaterial {
  const { position, eyeP, toView } = eyeSurface(frame), n = toView(eyeP.normalize()).normalize(), m = new EyePaint({ ao: float(1), wet: float(0), rim: float(0), isKey }, toView(vec3(0, 0, 1)).normalize());
  m.positionNode = position;
  m.normalNode = n;
  m.colorNode = Fn(() => {
    const e = eyeP.xy.div(limbus), r = e.length().toVar(), { inside, edge } = pupilEdge(e, r, look.pupil.mul(0.85).add(0.15));                       // 細くとがりすぎると、きつい顔に見える
    // 絵は 瞳孔の縁 .17・輪部 .40 の輪。いまの瞳孔の縁から輪部までへ引き延ばす
    const R = r.sub(edge).div(edge.oneMinus().max(0.05)).clamp(0, 1.3).mul(0.23).add(0.172), at = e.div(r.max(1e-3)).mul(R), c = texture(tex, vec2(at.x.add(0.5), at.y.negate().add(0.5))).level(1).rgb.toVar();
    // ほかの目の色: 絵の明暗だけを使い、色は外→内の並びから取る
    const s = T.sqrt(dot(c, LUMA())).mul(3.6).clamp(0, 2.999).toVar(), i = int(s.floor()), other = mix(ramp.element(i), ramp.element(i.add(1)), s.fract());
    c.assign(mix(other.mul(ss(1.02, 0.84, r).mul(0.9).add(0.1)), c, own));
    const aa = T.fwidth(inside).clamp(1e-3, 0.5);
    return mix(vec3(0.004, 0.003, 0.005), c, ss(float(1).sub(aa), float(1).add(aa), inside));
  })();
  return m;
}
class EyePaint extends PaintMaterial {
  static override get type(): string { return 'CatPaintEyeMaterial'; }
  /** axis は目の前向き（視点の座標） */
  constructor(paint: PaintInputs, private readonly axis: N) { super(paint); }
  override setupLightingModel(): N { return new EyePaintLighting(this.paint, this.axis); }
}
class EyePaintLighting extends LightingModel {
  private lit: N;
  private key: N;
  constructor(private readonly p: PaintInputs, private readonly axis: N) { super(); }
  override start(builder: N): void {
    this.lit = float(0).toVar('eyeLit');
    this.key = vec3(0).toVar('eyeKey');
    super.start(builder);
  }
  override direct({ lightDirection: L, lightColor, lightNode }: N): void {
    if (!this.p.isKey(lightNode.light)) return;
    const raw = lightNode.baseColorNode ?? lightColor, S = lightNode.baseColorNode ? ss(...STYLE.shadow, dot(lightColor, vec3(1)).div(dot(raw, vec3(1)).max(1e-5))) : float(1);
    this.lit.assign(ss(...STYLE.band[0], dot(normalView, L)).mul(S));
    this.key.assign(vec3(raw).div(Math.PI).mul(V3(STYLE.key)));
  }
  override indirect(builder: N): void {
    const { irradiance, reflectedLight } = builder.context, around = irradiance.div(Math.PI).toVar(), full = this.key.add(around.mul(STYLE.fill)).toVar(), n = normalView, V = positionViewDirection;
    const light = mix(around.mul(V3(STYLE.shade)).mul(1.25), full, mix(float(0.55), float(1), this.lit)), base = diffuseColor.rgb.mul(light);
    // カメラから見て瞳孔の左上に大きい光点、右下に弱い照り返し。眼球の中心から映り込みどおりに置くと、外を向いた両目では鼻側へ寄って
    // まぶたに切られるので、目の前向きを土台にして、見る向きへは少しだけ付いて動かす
    const right = cross(vec3(0, 1, 0), V).normalize(), up = cross(V, right), base_ = mix(this.axis, V, 0.22).normalize(), toward = (x: number, y: number) => base_.add(right.mul(x)).add(up.mul(y)).normalize();
    const big = ss(0.9882, 0.9926, dot(n, toward(-0.13, 0.215))), low = ss(0.991, 0.9962, dot(n, toward(0.15, -0.19)));
    reflectedLight.indirectDiffuse.addAssign(mix(base, full, big).add(full.mul(vec3(1, 0.9, 0.7)).mul(low.mul(0.2))));
  }
}
