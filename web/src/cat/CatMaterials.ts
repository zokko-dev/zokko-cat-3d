/** 材質: 毛の色の式、毛・皮膚・目・小物の光り方。毛色と目の色はすべて uniform なので、変えても作り直しは起きない。 */
import { Color, CustomBlending, DataTexture, LinearMipmapLinearFilter, Matrix3, OneFactor, Vector3, Vector4, ZeroFactor } from 'three';
import { LightingModel, MeshPhysicalNodeMaterial, MeshStandardNodeMaterial, NodeMaterial, PhysicalLightingModel, QuadMesh, RenderTarget, type WebGPURenderer } from 'three/webgpu';
import type { BodyAssets, CatAssets } from './CatAssets';
import { COATS, EYES, LONG, RISE, RUST, type Palette, type RGB } from './CatConfig';
import type { CatLook } from './types';
import { T, cover, ss, type N } from './tsl';

const { Fn, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, diffuseColor, dot, exp, float, luminance, max, mix, modelWorldMatrix, modelWorldMatrixInverse, normalLocal, normalMap, normalView, positionLocal, positionViewDirection, refract, roughness, screenSize, select, sqrt, step, texture, uniform, uniformArray, uv, varying, vec2, vec3, vec4, BRDF_GGX } = T;
const PALETTE = ['root', 'body', 'black', 'tip', 'tan', 'ochre', 'pale', 'rust', 'w_root', 'w'] as const satisfies readonly (keyof Palette)[];

/** 1 匹ぶんの見た目の値。すべての材質がここを見る */
export class LookUniforms {
  private readonly colors = Array.from({ length: PALETTE.length * 2 }, () => new Vector3());
  readonly palette: N = uniformArray(this.colors, 'vec3');
  readonly white: N = uniform(new Vector4());
  readonly second: N = uniform(0);
  readonly stripe: N = uniform(1);
  readonly pupil: N = uniform(0.34);
  private readonly ramp = Array.from({ length: 12 }, () => new Vector3());
  readonly iris: N = uniformArray(this.ramp, 'vec3');

  constructor(private readonly assets: BodyAssets) {}

  set(look: CatLook): void {
    const c = COATS[look.coat], own = this.assets.palette;
    const fill = (from: Partial<Palette>, at: number) => PALETTE.forEach((k, i) => this.colors[at + i].fromArray((from[k] ?? own[k]) as RGB));
    fill(c.base, 0);
    fill(c.second ?? c.base, PALETTE.length);
    this.white.value.fromArray(c.white);
    this.second.value = c.second ? 1 : 0;
    this.stripe.value = c.stripe * look.pattern;
    const ramp = EYES[look.eye], own_ = this.assets.iris;
    this.ramp.forEach((v, i) => {
      const t = i / (this.ramp.length - 1);
      if (!ramp) v.fromArray(own_[i]);
      else {
        const k = t < 0.5 ? 0 : 1, f = t * 2 - k, dim = 1 - 0.8 * Math.max(0, (t - 0.8) / 0.2) ** 1.5;
        v.fromArray([0, 1, 2].map((j) => (ramp[k][j] + (ramp[k + 1][j] - ramp[k][j]) * f) * dim));
      }
    });
  }
}

/** 根元ごとの模様の値（0-1） */
export interface Pattern { dark: N; white: N; warm: N; lite: N; rust: N; patch: N; hue: N; hachi: N }
/** 毛 1 本ごとの違い。und=1 は下毛。soft=1 で、帯の有無を束の中の平均にならす */
export interface Vary { bright: N; hue: N; u: N; pos: N; wid: N; und: N; edge: N; soft: N }

/** 毛の色。scripts/coat.py の band と同じ式に、毛色の選び方（白の出どころ・三毛の 2 色目・縞の濃さ）を足したもの。t=根元0→毛先1 */
export function coatColor(look: LookUniforms, p: Pattern, v: Vary, t: N): N {
  const hue2 = look.second.mul(ss(0.46, 0.54, p.hue.add(v.edge.mul(0.05)))).toVar();
  const c = (i: number) => mix(look.palette.element(i), look.palette.element(i + PALETTE.length), hue2);
  const [root, body, black, tip, tan, ochre, pale, rust, wRoot, w] = PALETTE.map((_, i) => c(i));
  const d = p.dark.mul(look.stripe).clamp(0, 1).toVar(), lt = p.lite;
  const white = max(max(p.white.mul(look.white.x), ss(0.4, 0.6, p.hachi.add(v.edge.mul(0.12))).mul(look.white.y)), max(ss(0.56, 0.44, p.patch.add(v.edge.mul(0.05))).mul(look.white.z), look.white.w)).toVar();
  const band = mix(mix(mix(tan, ochre, p.warm), pale, lt.mul(0.8)), rust, p.rust.mul(0.85)).toVar();
  const share = float(1).sub(ss(0.08, 0.74, d).mul(0.9)).mul(lt.mul(0.16).add(0.84)).toVar(), has = mix(ss(-0.08, 0.08, share.sub(v.u)), share, v.soft);
  const W = v.wid.mul(0.055).add(0.15).mul(d.mul(0.5).oneMinus()), at = v.pos.mul(0.055).add(0.69).sub(lt.mul(0.05));
  const lit = has.mul(ss(at.sub(W).sub(0.05), at.sub(W).add(0.06), t)).mul(ss(at.add(W).add(0.06), at.add(W).sub(0.03), t));
  const low = mix(mix(root, mix(body, band, lt.mul(0.3).add(p.rust.mul(0.25)).add(0.22)), ss(0.08, 0.36, t)), black, ss(0.1, 0.75, d).mul(ss(0.02, 0.3, t)));
  const over = v.und.oneMinus();
  const fur = mix(mix(low, tip, ss(0.72, 0.95, t).mul(lt.mul(0.75).oneMinus()).mul(over)), band, lit.mul(over).add(v.und.mul(0.42).mul(d.oneMinus()).mul(ss(0.2, 0.7, t))).clamp(0, 1));
  const k = v.bright.mul(white.mul(0.65).oneMinus()).add(1);
  return mix(fur, mix(wRoot, w, ss(0, 0.5, t)), ss(0.35, 0.65, white)).mul(k).mul(vec3(0.6, 0, -0.8).mul(v.hue).add(1)).clamp(0.002, 0.93);
}

// ---------------------------------------------------------------- 毛色を絵に焼く
/** 画面以外（絵や影の地図）へ描く。draw の中で描画先を選び、終わったら元の描画先と MRT に戻す */
export function offscreen(renderer: WebGPURenderer, draw: () => void): void {
  const before = renderer.getRenderTarget(), mrt = renderer.getMRT();
  renderer.setMRT(null);
  draw();
  renderer.setRenderTarget(before);
  renderer.setMRT(mrt);
}
const SIZE = 1024;
/** 今の毛色を皮膚の絵へ焼いた 2 枚（√ をかけて保存）。a=明るい帯のある毛の色 + 帯のある割合、b=帯のない毛の色。毛の下の皮膚・毛の層・遠景がこれを読む */
export class CoatBake {
  readonly a = new RenderTarget(SIZE, SIZE, { depthBuffer: false, generateMipmaps: true, minFilter: LinearMipmapLinearFilter });
  readonly b = this.a.clone();
  private readonly quads: [RenderTarget, QuadMesh][];
  constructor(tex: CatAssets['textures'], look: LookUniforms) {
    const at = uv(), a = texture(tex.coat0, at), b = texture(tex.coat1, at), c = texture(tex.coat2, at);
    const p: Pattern = { dark: a.x, white: a.y, lite: a.z, warm: b.x, patch: b.y, hue: b.z, hachi: c.x, rust: c.y.mul(RUST) };
    const hair = (u: number): Vary => ({ bright: float(0), hue: float(0), u: float(u), pos: float(0), wid: float(0), und: float(0), edge: float(0), soft: float(0) });
    const share = ss(0.08, 0.74, p.dark.mul(look.stripe)).mul(-0.9).add(1).mul(p.lite.mul(0.16).add(0.84));
    this.quads = ([[this.a, sqrt(coatColor(look, p, hair(-1), float(0.69))), share], [this.b, sqrt(coatColor(look, p, hair(2), float(0.62))), float(1)]] as [RenderTarget, N, N][]).map(([target, color, alpha]) => {
      target.texture.anisotropy = 8;
      const m = new NodeMaterial();
      m.fragmentNode = vec4(color, alpha);
      m.depthTest = m.depthWrite = false;
      return [target, new QuadMesh(m)];
    });
  }
  render(renderer: WebGPURenderer): void {
    offscreen(renderer, () => { for (const [target, quad] of this.quads) { renderer.setRenderTarget(target); quad.render(renderer); } });
  }
  dispose(): void {
    this.a.dispose(); this.b.dispose();
    for (const [, q] of this.quads) (q.material as NodeMaterial).dispose();
  }
}
/** 共有の材質が、描く相手（object.userData.cat）から読む値 */
export interface PerCat { bake: CoatBake; skin: Color; furLength: number; density: number; fat: number; /** 毛の層の見える割合。毛 1 本ずつとの切り替えで使う */ shells: number }
const own = (o: N) => o.object.userData.cat as PerCat;
/** 1 つの材質を何匹でも使えるように、猫ごとの値は描くたびに差し替える */
const perCat = () => {
  const blank = new DataTexture(new Uint8Array(4), 1, 1);
  return {
    a: (at: N = uv()) => texture(blank, at).onObjectUpdate((o: N) => own(o).bake.a.texture),
    b: (at: N = uv()) => texture(blank, at).onObjectUpdate((o: N) => own(o).bake.b.texture),
    skin: uniform(new Color()).onObjectUpdate((o: N) => own(o).skin),
    furLength: uniform(1).onObjectUpdate((o: N) => own(o).furLength), density: uniform(1).onObjectUpdate((o: N) => own(o).density), fat: uniform(0).onObjectUpdate((o: N) => own(o).fat), shells: uniform(1).onObjectUpdate((o: N) => own(o).shells),
  };
};

// ---------------------------------------------------------------- 毛の光り方
/** 毛の材質が光の計算へ渡す値。すべて視点の座標 */
export interface HairInputs {
  tangent: N;
  /** 主光の通り具合（毛の自己影）と、まわりからの遮られ方 */
  key: N; ambient: N;
  /** 毛並みの表面からの深さ (m) */
  depth: N;
  /** 表面の照り返しの強さ。毛の向きがそろいすぎる「毛の層」では弱める */
  gloss: number;
  isKey: (light: unknown) => boolean;
}
const lobe = (b: N, x: N) => exp(x.mul(x).div(b.mul(b)).mul(-0.5)).div(float(b).mul(2.5066));
const fresnel = (c: N) => c.oneMinus().clamp(0, 1).pow(5).mul(0.9535).add(0.0465);

/** 1 本の毛の反射: 表面(R)・中で 1 度はね返った色つきの反射(TRT)・裏から抜ける光(TT)に、毛どうしで散った光を足す */
class HairLighting extends LightingModel {
  constructor(private readonly h: HairInputs) { super(); }

  override direct({ lightDirection: L, lightColor, reflectedLight, lightNode }: N): void {
    const { tangent: t, key, depth, gloss, isKey } = this.h, V = positionViewDirection, c = diffuseColor.rgb, n = normalView;
    const sl = dot(t, L).clamp(-1, 1).toVar(), sv = dot(t, V).clamp(-1, 1).toVar(), cl = sqrt(sl.mul(sl).oneMinus().max(1e-4)).toVar(), cv = sqrt(sv.mul(sv).oneMinus().max(1e-4)).toVar();
    const phi = dot(L.sub(t.mul(sl)), V.sub(t.mul(sv))).div(cl.mul(cv)).clamp(-1, 1).toVar(), half = sqrt(phi.mul(0.5).add(0.5).clamp(0, 1)).toVar();
    const cd = sqrt(cl.mul(cv).add(sl.mul(sv)).mul(0.5).add(0.5).clamp(0.05, 1)).toVar(), sum = sl.add(sv).toVar();
    const shift = 0.06, b = float(0.17);
    // R: 鱗片の傾きのぶん根元側へずれる
    const spread = half.mul(1.4142).mul(b).max(0.05);
    const R = lobe(spread, sum.add(half.mul(cv).mul(Math.cos(shift)).add(sv.mul(Math.sin(shift))).mul(2 * Math.sin(shift)))).mul(half.mul(0.25)).mul(fresnel(sqrt(dot(V, L).mul(0.5).add(0.5).clamp(0, 1))));
    // TRT: 毛先側へずれた、毛の色の広い反射
    const f1 = fresnel(cd.mul(0.5));
    const TRT = c.pow(float(0.8).div(cd)).mul(lobe(b.mul(1.7), sum.sub(shift * 2)).mul(f1.oneMinus().pow(2).mul(f1)).mul(exp(phi.mul(17).sub(16.78))));
    // TT: 逆光。毛並みの縁だけが明るく透ける
    const TT = c.pow(float(0.55).div(cd)).mul(lobe(b.mul(0.8), sum.sub(shift * 0.5)).mul(exp(phi.mul(-3.65).sub(3.98))));
    const nl = dot(n, L).toVar();
    const pass = isKey(lightNode.light) ? key : exp(depth.negate().mul(260).div(nl.max(0.12))).mul(ss(-0.5, 0.25, nl));
    const wrap = nl.add(0.12).div(1.12).clamp(0, 1), side = cl.mul(0.55).add(0.5);
    // 何度も散った光は色が濃くなる。影の奥ほど赤みへ寄る
    const lum = luminance(c).max(1e-3);
    const tint = c.div(lum).pow(pass.oneMinus().mul(0.12));
    reflectedLight.directDiffuse.addAssign(lightColor.mul(c).mul(tint).mul(wrap.mul(side).mul(pass).mul(1 / Math.PI)));
    reflectedLight.directSpecular.addAssign(lightColor.mul(pass).mul(TRT.mul(1.2 * gloss).add(R.mul(mix(1.7, 0.8, ss(0.02, 0.2, lum)).mul(gloss))).mul(ss(-0.3, 0.2, nl)).add(TT.mul(4 * gloss * gloss))));
  }

  override indirect(builder: N): void {
    // 照り返しにも、向きごとの映り込みではなく、ならした環境光を使う（毛 1 本の面は小さく、見分けがつかない。絵を読む回数が減る）
    const { irradiance, reflectedLight } = builder.context, c = diffuseColor.rgb, ao = this.h.ambient;
    const rim = dot(normalView, positionViewDirection).clamp(0, 1).oneMinus().pow(3);
    // 毛の奥と体のくぼみは暗く沈む。明るい毛は奥まで光が回るぶん、わずかに浅い
    const open = ao.pow(1.4).mul(c.mul(ao.oneMinus()).mul(0.12).add(1));
    reflectedLight.indirectDiffuse.addAssign(irradiance.mul(c).mul(1 / Math.PI).mul(open));
    reflectedLight.indirectSpecular.addAssign(irradiance.mul(ao.mul(ao)).mul(rim.mul(0.018).add(0.012).mul(1 / Math.PI)).mul(c.mul(0.8).add(0.2)));
  }
}

export class HairMaterial extends MeshStandardNodeMaterial {
  constructor(private readonly hair: HairInputs) {
    super();
    // 細い毛は被覆率で薄くする。書き込む色はそのまま、画面の不透明度は下地の値を残す（薄い毛からページの背景が透けないように）
    this.alphaToCoverage = true;
    this.blending = CustomBlending;
    this.blendSrc = this.blendDstAlpha = OneFactor;
    this.blendDst = this.blendSrcAlpha = ZeroFactor;
  }
  static override get type(): string { return 'CatHairMaterial'; }
  override setupVariants(): void { roughness.assign(0.5); }
  override setupLightingModel(): N { return new HairLighting(this.hair); }
}

// ---------------------------------------------------------------- 皮膚
/** 皮膚。耳のように薄い所は、裏からの光を血の色で通す */
class SkinLighting extends PhysicalLightingModel {
  constructor(private readonly thin: N) { super(); }
  override direct(data: N, builder: N): void {
    super.direct(data, builder);
    const { lightDirection, reflectedLight, lightNode } = data, back = dot(normalView, lightDirection).negate().add(0.3).div(1.3).clamp(0, 1);
    reflectedLight.directDiffuse.addAssign((lightNode.baseColorNode ?? lightNode.colorNode).mul(back).mul(this.thin).mul(vec3(0.6, 0.23, 0.15)).mul(diffuseColor.r.min(0.5)).mul(0.9 / Math.PI));
  }
}
export class SkinMaterial extends MeshPhysicalNodeMaterial {
  constructor(readonly thinNode: N) { super(); }
  override setupLightingModel(): N { return new SkinLighting(this.thinNode); }
}

/** 体の下側の陰り: 体の真下の床は暗いので、下を向いた面ほど、床に近いほど、照り返しが弱い。n, y は cat の座標 */
export const belowBody = (n: N, y: N): N => float(1).sub(n.y.mul(-0.75).add(0.2).clamp(0, 1).mul(0.62).mul(exp(y.max(0).div(-0.24))));

/** 段階の網目の、体格のふくらみ・毛並みの厚み・毛先の寝る長さ (m) */
const thickness = (cat: ReturnType<typeof perCat>) => {
  const c = attribute('coat', 'vec4'), long = c.w.mul(LONG), grow = (top: number) => mix(float(1), cat.furLength, long.min(top));
  // 層や一枚の面で描く段階では、えり巻きと頬を立てすぎると層の間が見えたり顔がふくれたりするので、高さだけ抑える
  return { fat: c.x.mul(cat.fat), high: c.y.mul(grow(0.85).pow(RISE)), lay: c.z.mul(grow(1.5)) };
};

/** 毛 1 本ずつを描かない段階の色。毛どうしで散った光のぶん、彩度が下がり、黒もわずかに明るい */
const settled = (c: N): N => mix(vec3(luminance(c)), c, 0.86).add(0.006);

/** 接写で皮膚の絵の画素より細く見える短毛と鼻鏡の粒。
 * 変形前の座標を使い、口が開いても毛の位置が皮膚からずれないようにする。 */
const muzzleDetail = Fn(([hairy]: N[]) => {
  const p = T.positionGeometry.sub(vec3(0, 0.265, 0.275)).mul(1000).toVar();
  const face = ss(30, 17, p.x.abs()).mul(ss(-21, -6, p.z)).mul(ss(16, 6, p.y)).mul(ss(-29, -18, p.y));
  const weight = face.mul(ss(0.55, 0.085, T.fwidth(p).length())).toVar();
  const detail = float(1).toVar();
  T.If(weight.greaterThan(0.001), () => {
    const q = vec2(p.x, p.y.negate().add(5)).toVar();
    const flow = vec2(T.atan(q.x, q.y).mul(138), q.length().mul(1.25).sub(p.z.mul(0.3)));
    const fuzz = T.mx_noise_float(flow).mul(0.48).add(T.mx_noise_float(flow.mul(1.81).add(15)).mul(0.29));
    const grain = T.mx_noise_float(p.mul(7)).mul(0.17);
    detail.addAssign(mix(grain, fuzz, hairy).mul(weight));
  });
  return detail;
});

/** 体の表面。毛の生えている所は、上に毛があるとき(under)は根元の暗い色、ないとき(遠景)は毛並みの平均の色にする。lift は毛並みの厚みのどこまで持ち上げるか。fine は、間引いていない細かい網目に使うとき */
export function bodyMaterial(tex: CatAssets['textures'], under: boolean, lift = 1, fine = false): SkinMaterial {
  const cat = perCat(), surface = texture(tex.surface), mask = texture(tex.mask), hairy = mask.z, a = cat.a(), b = cat.b();
  const m = new SkinMaterial(surface.z.mul(under ? 0.7 : 0.25));
  m.userData.softShadow = false;                                                                                                       // 舞台の影の標本を減らす合図（Light.ts）
  const band = a.xyz.mul(a.xyz), dark = b.xyz.mul(b.xyz), coat = under ? mix(dark, band, a.w.mul(0.45)).mul(band.y.mul(0.22).add(0.42)) : settled(mix(dark, band, a.w.mul(0.62)));
  // 耳の中は、奥ほど暗いくぼみで、細いうぶ毛に覆われて白っぽくくすむ
  const skin = texture(tex.skin).rgb, grey = luminance(skin), down = ss(0.42, 0.72, mask.x).mul(0.5), ear = mix(mix(vec3(grey), skin, 0.62).mul(surface.x.pow(1.5).mul(0.62).add(0.16)), vec3(0.42, 0.36, 0.31).mul(surface.x.mul(0.6).add(0.4)), down);
  const color = mix(mix(skin, ear, ss(0.01, 0.2, surface.z)).mul(mix(vec3(1), cat.skin, mix(float(0.93), float(0.62), surface.z))), coat.mul(mask.x.mul(2).pow(under ? 2.4 : 1.4)), ss(0.15, 0.6, hairy));
  m.colorNode = fine ? color.mul(muzzleDetail(hairy)) : color;
  m.roughnessNode = mix(surface.y, float(0.85), hairy);
  m.aoNode = surface.x.mul(belowBody(normalLocal, positionLocal.y));
  if (tex.normal) {                                                                                                                    // 軽量版は、面の向きのまま描く
    const bump = normalMap(texture(tex.normal), vec2(1, -1));
    m.normalNode = under ? bump : mix(bump, normalView, hairy.mul(0.4)).normalize();
  }
  // 涙の縁は瞬きに追従する皮膚の粗さと光沢で表す。眼球には重ねない。
  const wet = ss(0.3, 0.42, surface.y).mul(0.7).add(0.25);
  m.specularIntensityNode = mix(wet.mul(fine ? ss(0.15, 0.57, surface.x) : ss(0.35, 0.8, surface.x)), float(0.1), hairy);
  const { fat, high } = thickness(cat);
  m.positionNode = positionLocal.add(normalLocal.mul(fat.add(high.mul(lift))));
  return m;
}

/** 毛の層（中くらいの距離）。体を毛流れの向きへ少しずつふくらませて重ね、層ごとに毛の断面だけを残す。mask: 塗る標本を選べる（WebGPU） */
export function shellMaterial(tex: CatAssets['textures'], layers: number, mask: boolean): HairMaterial {
  const cat = perCat(), h = varying(float(T.instanceIndex).add(1).div(layers), 'shell'), { fat, high, lay } = thickness(cat);
  const way = varying(T.tangentLocal, 'vLay'), a = cat.a(), b = cat.b(), surface = texture(tex.surface), hairy = texture(tex.mask).z;
  // 毛筋の濃淡。毛流れに沿った細い筋で、面がのっぺりしない
  const grain = texture(tex.mask).x.mul(2).pow(1.5);
  const cell = uv().mul(520), id = cell.floor(), rnd = T.hash(id.x.add(id.y.mul(1031))), u2 = T.hash(id.y.add(id.x.mul(733)).add(17));
  const off = cell.fract().sub(vec2(rnd, u2).mul(0.5).add(0.25)).length(), tall = rnd.mul(0.55).add(0.45);
  // 毛の断面が画素より細かくなったら、模様を弱めて平均の濃さへ寄せる（ざらつかず、のっぺりもしない）
  const fine = mask ? ss(2.6, 1, T.fwidth(cell).length()).mul(0.6).add(0.4) : float(1), even = (x: N, mean: N) => mix(mean, x, fine);
  const m = new HairMaterial({
    tangent: cameraViewMatrix.transformDirection(modelWorldMatrix.transformDirection(way.add(normalLocal.mul(high.mul(0.6).add(1e-4))))).normalize(),
    key: ss(-0.3, 0.9, h).mul(0.7).add(0.3), ambient: surface.x.mul(h.mul(0.6).add(0.4)), depth: float(0.004).mul(h.oneMinus()), gloss: 0.3, isKey: () => true,
  });
  const band = a.xyz.mul(a.xyz), dark = b.xyz.mul(b.xyz), has = even(step(u2, a.w), a.w);
  const color = settled(mix(dark.mul(h.mul(0.45).add(0.7)), band, has.mul(ss(0.25, 0.55, h)).mul(ss(1.1, 0.9, h).mul(0.5).add(0.5)))).mul(even(rnd, float(0.5)).mul(0.5).add(0.6)).mul(grain.mul(0.85).add(0.15));
  const section = ss(0.62, 0.42, off.mul(cat.density).add(ss(tall.sub(0.35), tall, h).mul(0.62)));
  const alpha = even(ss(0.3, 0.5, section), mix(float(0.85), float(0.12), ss(0.15, 1, h))).mul(step(0.3, hairy));
  m.positionNode = positionLocal.add(normalLocal.mul(fat.add(high.mul(h).mul(1.45)))).add(T.tangentLocal.mul(lay).mul(h.pow(1.5)).mul(0.6));
  m.alphaToCoverage = !mask;
  if (mask) m.colorNode = Fn(() => { alpha.lessThan(0.05).discard(); cover(alpha.mul(cat.shells), T.hash(h.mul(977)).add(T.interleavedGradientNoise(T.screenCoordinate.xy))).toStack(); return color; })();
  else { m.colorNode = color; m.opacityNode = section.mul(step(0.3, hairy)); m.alphaTest = 0.4; }
  m.userData.softShadow = false;
  return m;
}

/** 素材のひげの根元の半径 (m) */
const WHISKER = 0.000118;
/** 小物の網目の中で、その種類なら 1。colors を渡すと種類ごとの色も選ぶ */
export function partsTable(kinds: Record<string, number>, colors: Record<string, N> = {}): { is: (k: string) => N; color: N } {
  const kind = attribute('extra', 'float'), is = (k: string) => step(kind.sub(kinds[k]).abs(), 0.5);
  return { is, color: Object.entries(colors).reduce((s, [k, c]) => s.add(c.mul(is(k))), vec3(0) as N) };
}
/** ひげ: 先ほど細い。画素より細い所は 1 画素弱に太らせて、そのぶん薄く塗る（途切れて見えない）。on はひげなら 1、bold は太さの倍率 */
export function whisker(on: N, bold = 1): { position: N; alpha: N } {
  const own = mix(WHISKER * 0.1, WHISKER, ss(0, 0.05, uv().y)), px = positionLocal.sub(modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz).length().mul(2).div(cameraProjectionMatrix.element(1).y.mul(screenSize.y)), slim = own.mul(0.68 * bold), wide = max(slim, px.mul(0.45));
  return { position: positionLocal.add(normalLocal.mul(wide.sub(own).mul(on))), alpha: mix(float(1), varying(slim.div(wide)).max(0.3), on) };
}
/** 爪・ひげ・歯・歯ぐき・舌を 1 つの網目で描く。材質は kind で選ぶ */
export function partsMaterial(kinds: Record<string, number>, mask: boolean): SkinMaterial {
  const cat = perCat(), v = uv().y.oneMinus(), { is } = partsTable(kinds);
  // 奥歯や舌の根元には、口の入り口からの光が届きにくい。閉口時の位置で奥行きを測る。
  const depth = T.positionGeometry.z, mouth = is('teeth').add(is('gums')).add(is('tongue'));
  const light = ss(0.254, 0.27, depth).mul(0.77).add(0.23);
  const tongue = mix(vec3(0.24, 0.038, 0.036), vec3(0.54, 0.135, 0.13), ss(0.5, 0.95, v));
  const table: [string, N, number][] = [
    ['claws', mix(vec3(0.42, 0.24, 0.19), vec3(0.72, 0.62, 0.52), ss(0.05, 0.35, v)), 0.28], ['whiskers', vec3(0.88, 0.86, 0.8), 0.34],
    ['teeth', vec3(0.59, 0.51, 0.39), 0.29], ['gums', vec3(0.32, 0.078, 0.07).mul(cat.skin), 0.4], ['tongue', tongue, 0.47],
  ];
  const m = new SkinMaterial(is('whiskers').mul(0.6).add(is('claws').mul(0.35)));
  m.colorNode = table.reduce((s, [k, c]) => s.add(c.mul(is(k))), vec3(0) as N).mul(mix(float(1), light, is('teeth').add(is('gums'))));
  m.aoNode = mix(float(1), light, mouth.mul(0.5));
  m.roughnessNode = table.reduce((s, [k, , r]) => s.add(is(k).mul(r)), float(0) as N);
  const w = whisker(is('whiskers'), 1.42);
  m.positionNode = w.position;
  if (mask) {
    const color = m.colorNode;
    m.colorNode = Fn(() => { cover(w.alpha, T.interleavedGradientNoise(T.screenCoordinate.xy)).toStack(); return color; })();
  }
  return m;
}

// ---------------------------------------------------------------- 目
/** 左右の眼球の軸（x=外, y=上, z=視軸。長さは半径）と中心。cat の座標 */
export class EyeFrame {
  readonly axes = [new Matrix3(), new Matrix3()];
  readonly centers = [new Vector3(), new Vector3()];
  readonly basis: N = uniformArray(this.axes, 'mat3');
  readonly center: N = uniformArray(this.centers, 'vec3');
}
/** 眼球の面。眼球の座標（視軸 z）の点 eyeP と、cat の座標・視点の座標への変換 */
export function eyeSurface(frame: EyeFrame): { B: N; C: N; eyeP: N; position: N; toView: (v: N) => N } {
  const local = attribute('extra', 'vec4'), side = local.w.lessThan(0), pick = (a: N) => select(side, a.element(1), a.element(0));
  const B = pick(frame.basis), C = pick(frame.center), toCat = (v: N) => B.mul(v);
  return { B, C, eyeP: varying(local.xyz), position: C.add(toCat(local.xyz)), toView: (v) => cameraViewMatrix.transformDirection(modelWorldMatrix.transformDirection(toCat(v))) };
}
/** 瞳孔の形。P=0 で上下のとがった細い縦長、1 で大きな丸。inside は 1 より小さければ瞳孔の中、edge はその向きでの瞳孔の縁の半径（輪部=1） */
export function pupilEdge(e: N, r: N, P: N): { inside: N; edge: N } {
  const mid = P.mul(P.oneMinus()), a = mix(float(0.062), float(0.8), P).add(mid.mul(0.115)), b = mix(float(0.727), float(0.8), P).sub(mid.mul(0.145)), pow = float(2).div(P.oneMinus().mul(0.35).add(1));
  const inside = e.x.abs().div(a).max(1e-4).pow(pow).add(e.y.div(b).pow(2)).toVar();
  return { inside, edge: float(1).div(sqrt(e.x.div(r.max(1e-3)).div(a).pow(2).add(e.y.div(r.max(1e-3)).div(b).pow(2)))) };
}
/**
 * 目。角膜の面で視線を曲げ、くぼんだ虹彩の面との交点を式で求めて色を塗る（虹彩は角膜の約 3mm 奥に見える）。
 * 瞳孔は細い縦長（上下がとがる）から大きな丸まで式で変わる。映り込みは環境と光源だけで、絵の光点は描かない。
 */
export function eyeMaterial(tex: CatAssets['textures'], look: LookUniforms, frame: EyeFrame, limbus: number): NodeMaterial {
  const { B, C, eyeP, position, toView } = eyeSurface(frame), cam = varying(modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz.sub(C).mul(B).div(B.element(0).dot(B.element(0))));
  const zl = Math.sqrt(1 - limbus * limbus);
  const bulge = float(0.0452);
  const m = new EyeMaterial();
  m.positionNode = position;
  const n = Fn(() => {
    // 角膜のふくらみ（中心ほど高い）を面の式から直に出す。網目の粗さが映り込みに出ない
    const r = eyeP.xy.length(), k = r.div(0.75).clamp(0, 1), slope = k.mul(k.oneMinus()).mul(6).mul(bulge).div(0.75);
    return vec3(eyeP.xy.add(eyeP.xy.div(r.max(1e-4)).mul(slope).mul(eyeP.z)), eyeP.z).normalize();
  })().toVar('eyeN');
  m.normalNode = toView(n).normalize();
  // 眼窩は外向き。虹彩の面は鼻側へ起こし、左右の瞳が同じ方を向くようにする。
  const angleIn = 6 * Math.PI / 180, cs = Math.cos(angleIn), sn = Math.sin(angleIn);
  const up = 2.6 * Math.PI / 180, cu = Math.cos(up), su = Math.sin(up);
  const toIris = (v: N) => {
    const z = v.z.mul(cs).sub(v.x.mul(sn));
    return vec3(v.x.mul(cs).add(v.z.mul(sn)), v.y.mul(cu).sub(z.mul(su)), z.mul(cu).add(v.y.mul(su)));
  };
  const iris = Fn(() => {
    const d = toIris(refract(eyeP.sub(cam).normalize(), n, 1 / 1.376)).toVar();
    // くぼんだ虹彩の面 z = z0 + k r^2 との交点（3 回の繰り返しで足りる）
    const z0 = float(zl - 0.1), k = float(0.085 / (limbus * limbus)), q = toIris(eyeP).toVar();
    for (let i = 0; i < 3; i++) q.addAssign(d.mul(z0.add(k.mul(q.xy.dot(q.xy))).sub(q.z).div(d.z.min(-0.05))));
    const e = q.xy.div(limbus), r = e.length().toVar();
    const { inside, edge } = pupilEdge(e, r, look.pupil), rr = r.sub(edge).div(edge.oneMinus().max(0.05)).clamp(0, 1);
    const angle = T.atan(e.y, e.x).div(Math.PI * 2), detail = texture(tex.iris, vec2(angle, rr.mul(0.96).add(0.02)));
    const s = rr.mul(11), i0 = s.floor().min(10), ramp = mix(look.iris.element(T.int(i0)), look.iris.element(T.int(i0.add(1))), s.sub(i0));
    const aa = T.fwidth(inside).clamp(1e-3, 0.5);
    // 瞳孔のすぐ外に淡い黄みを残し、虹彩の繊維に沿って少しずつ外縁の色へ。
    const shade = ramp.mul(detail.x.mul(2).pow(2.2)).mul(mix(vec3(0.565, 0.69, 0.65), vec3(0.58, 0.69, 0.68), ss(0, 0.55, rr))), color = mix(vec3(luminance(shade)), shade, 0.8).toVar();
    // 輪部の暗い輪と、その外の白目
    color.mulAssign(ss(0.985, 0.78, r).mul(0.95).add(0.05));
    color.mulAssign(mix(vec3(1), vec3(1.07, 1.05, 1), ss(0.05, -0.7, e.y)));
    const sclera = vec3(0.021, 0.017, 0.014).mul(ss(0.98, 1.18, r).mul(0.65).add(0.27));
    color.assign(mix(color, sclera, ss(0.985, 1.03, r)));
    color.assign(mix(vec3(0.0015), color, ss(float(1).sub(aa), float(1).add(aa), inside)));
    m.look.at = vec3(e, r);
    m.look.bump = detail.yz.sub(0.5).mul(ss(1, 0.95, r));
    return color;
  });
  m.colorNode = iris();
  // 上まぶたの落とす影（まつげと毛の厚み）
  const lid = ss(limbus * 0.85, limbus * -0.05, eyeP.y).mul(0.73).add(0.27);
  const corner = ss(-0.46, -0.89, eyeP.x).mul(ss(0.1, -0.32, eyeP.y));  // 目頭の陰
  m.look.lid = lid.mul(ss(1.02, 0.62, eyeP.x.abs()).mul(0.5).add(0.5)).mul(ss(-limbus, -limbus * 0.45, eyeP.y).mul(0.35).add(0.65)).mul(corner.mul(-0.92).add(1));
  m.look.toEye = (v: N) => toIris(v.mul(mat(B, modelWorldMatrix)));
  return m;
}
const mat = (B: N, world: N) => T.mat3(cameraViewMatrix).mul(T.mat3(world)).mul(B);

/** 虹彩は角膜で曲がった光で照らし、角膜の表面は鋭く映り込む */
class EyeLighting extends LightingModel {
  constructor(private readonly m: EyeMaterial) { super(); }
  override direct({ lightDirection: L, lightColor, reflectedLight }: N): void {
    const { at, bump, lid, toEye } = this.m.look, nl = dot(normalView, L).clamp(0, 1);
    const l = toEye(L).normalize().toVar(), inner = l.add(vec3(0, 0, 0.55)).normalize();
    const g = vec3(at.xy.mul(-0.34).add(bump.mul(0.9)), 1).normalize();
    // 角膜の縁から入った光は、反対側の虹彩に集まる
    const gather = at.xy.dot(l.xy).negate().mul(1.1).add(0.35).clamp(0, 1).mul(l.xy.length()).mul(1.3);
    const d = dot(g, inner).clamp(0, 1).mul(gather.add(0.75)).mul(ss(-0.15, 0.35, l.z));
    reflectedLight.directDiffuse.addAssign(lightColor.mul(diffuseColor.rgb).mul(d).mul(lid).mul(1 / Math.PI));
    // 主光は点ではなく面光源なので、目に映る光もその大きさに広げる
    reflectedLight.directSpecular.addAssign(lightColor.mul(nl).mul(BRDF_GGX({ lightDirection: L, f0: vec3(0.025), f90: float(1), roughness: float(0.165) })).mul(lid.mul(0.5).add(0.5)));
  }
  override indirect(builder: N): void {
    const { irradiance, radiance, reflectedLight } = builder.context, { lid } = this.m.look;
    const f = dot(normalView, positionViewDirection).clamp(0, 1).oneMinus().pow(5).mul(0.56).add(0.017);
    reflectedLight.indirectDiffuse.addAssign(irradiance.mul(diffuseColor.rgb).mul(lid).mul(1.32 / Math.PI));
    // 角膜はまぶたより手前に出るので、上側にも窓の映り込みを残す
    reflectedLight.indirectSpecular.addAssign(radiance.mul(f).mul(lid.mul(0.42).add(0.58)).mul(mix(float(1), float(3.1), ss(1.05, 3.6, radiance.g))));
  }
}
export class EyeMaterial extends MeshStandardNodeMaterial {
  readonly look: { at: N; bump: N; lid: N; toEye: (v: N) => N } = { at: null, bump: null, lid: null, toEye: (v) => v };
  static override get type(): string { return 'CatEyeMaterial'; }
  override setupVariants(): void { roughness.assign(0.085); }
  override setupLightingModel(): N { return new EyeLighting(this); }
}
