/** 猫 1 匹の描画。姿勢を骨へ書き、距離に応じて 毛(ストランド) / 毛の層 / 遠景 を切り替える。素材と材質はできるだけ共有する。 */
import { Bone, Color, Frustum, Group, InstancedBufferGeometry, Matrix4, Mesh, PerspectiveCamera, Quaternion, Skeleton, SkinnedMesh, Sphere, Vector3, type BufferGeometry, type Camera, type DirectionalLight, type Material, type Object3D, type Scene } from 'three';
import type { NodeMaterial, WebGPURenderer } from 'three/webgpu';
import { loadAssets, loadBody, loadFur, type BodyAssets, type CatAssets, type SkeletonFile } from './CatAssets';
import { COATS, DEFAULT_LOOK, LOD_PIXELS, ORDER, PAINT_EYE, PAINT_HEAD, TIERS, dilate, strandCount } from './CatConfig';
import { CatFur, type FurLevel, type FurState } from './CatFur';
import { skinFor, skinned, small, warm } from './CatGeometry';
import { CatLite } from './CatLite';
import { CoatBake, EyeFrame, LookUniforms, bodyMaterial, eyeMaterial, partsMaterial, shellMaterial, type PerCat } from './CatMaterials';
import type { CatPaint, PaintHost } from './CatPaint';
import type { CatLook, CatModelApi, Pose, Quality, Style } from './types';

/** 骨の行列は applyPose がまとめて作る。cat の座標なので、描画のたびの更新は要らない */
class CatSkeleton extends Skeleton { override update(): void {} }

/** 何匹でも共有する網目と材質 */
interface Shared {
  geometry: Record<'near' | 'far' | 'parts' | 'eye', BufferGeometry> & { shells: InstancedBufferGeometry };
  material: Record<'far' | 'bed' | 'shells' | 'parts', Material>;
}
const sharedOf = new WeakMap<CatAssets, Shared>();

const webgpu = (renderer: WebGPURenderer): boolean => (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true;
function share(assets: CatAssets, webgpu: boolean): Shared {
  let s = sharedOf.get(assets);
  if (!s) {
    const near = skinned(assets, 'body.index1', true), shells = new InstancedBufferGeometry(), layers = TIERS.medium.shells;
    shells.setIndex(near.index);
    for (const [k, a] of Object.entries(near.attributes)) shells.setAttribute(k, a);
    shells.boundingSphere = near.boundingSphere;
    shells.instanceCount = layers;
    s = {
      geometry: { near, far: skinned(assets, 'body.index2', true), shells, parts: small(assets, 'parts', 1), eye: small(assets, 'eye', 4) },
      material: { far: bodyMaterial(assets.textures, false), bed: bodyMaterial(assets.textures, true, 0.12), shells: shellMaterial(assets.textures, layers, webgpu), parts: partsMaterial(assets.mesh.meta.kinds, webgpu) },
    };
    sharedOf.set(assets, s);
  }
  return s;
}

type PaintKit = BodyAssets & { kit: 'paint'; create: (host: PaintHost) => CatPaint };

/** 写実の版が描く物 */
type Meshes = Record<'near' | 'far' | 'shells' | 'parts', SkinnedMesh> & { eye: Mesh };
interface Fix { slot: number; bones: { bone: number; axis: Vector3; full: number }[]; total: number; power: number; fall: number; rise: number; product: boolean }
const DEG = 180 / Math.PI, clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

export class CatModel implements CatModelApi {
  readonly group = new Group();
  readonly skeleton: Skeleton;
  /** 体全体の大きさ。子猫で小さくなる。歩幅と速さは、動きの側がこれを掛ける */
  scale = 1;
  /** 体に対する頭の大きさ。子猫と絵画調では大きい */
  get headSize(): number { return this.grow[this.skull] ?? 1; }
  private readonly skull: number;
  /** 0-1。毛を揺らす風の強さ */
  wind = 0.25;
  private readonly now: CatLook = { ...DEFAULT_LOOK };
  private readonly look_: LookUniforms;
  private readonly info: SkeletonFile;
  /** 写実の版の素材・材質・網目。軽量版で始めたときは、写実か絵画調に替えたときに作る（furnish） */
  private assets: CatAssets | null = null;
  private bake: CoatBake | null = null;
  private meshes: Meshes | null = null;
  private readonly perCat: Omit<PerCat, 'bake'> & { bake: CoatBake | null };
  private readonly bones: Bone[];
  private readonly parent: Int16Array;
  private readonly rest: Float32Array;
  private readonly at: Float64Array;
  private readonly turn: Quaternion[];
  private readonly size: Float64Array;
  /** 骨ごとの大きさ: 子へ受け継ぐ倍率、親からの長さの倍率、皮膚だけに効く太さ（x 横・y 縦・z 前後） */
  private readonly grow: Float64Array;
  private readonly reach: Float64Array;
  private readonly girth: Float64Array;
  private readonly fixes: Fix[];
  private readonly slot: Map<string, number>;
  private readonly weights: number[];
  private readonly skins: ReturnType<typeof skinFor>;
  private readonly eyes = new EyeFrame();
  private readonly eyeRest: { bone: number; axes: Vector3[]; center: Vector3 }[];
  /** 毛 1 本ずつの計算は WebGPU だけ。WebGL2 と、毛の素材を読めなかったときは、毛の層までにする */
  private strands = false;
  private readonly gpu: boolean;
  /** 近くで描くときに作る。点の配列は撮影用で広げる */
  private fur: CatFur | null = null;
  private readonly furState: FurState = { length: 1, fat: 0, puff: 0, eyeGrow: 0, wind: 0 };
  private readonly level: FurLevel = { strands: 0, drawn: 0, segments: 7, width: 1, minPixels: 1, shadow: 2048, soft: 0 };
  private readonly sphere = new Sphere(new Vector3(), 0.5);
  private readonly frustum = new Frustum();
  private readonly m = new Matrix4();
  private readonly w4 = new Matrix4();
  private readonly q = new Quaternion();
  private readonly v = new Vector3();
  private readonly w = new Vector3();
  private tier = -1;
  /** 毛 1 本ずつ (1) と毛の層 (0) の混ざり具合。切り替えは 0.3 秒かけて重ねる */
  private hairs = 1;
  private seen = true;
  private light: DirectionalLight | null = null;
  private baked = false;
  /** 絵画調と軽量版の猫。初めて選んだときに作る。other は、いま描いているほう（null は写実） */
  private paint: CatPaint | null = null;
  private lite: CatLite | null = null;
  private other: CatPaint | CatLite | null = null;
  private readonly preparing: Partial<Record<Style, Promise<void>>> = {};
  /** 用意が済んで、すぐに描ける画風。写実は、網目があっても材質の用意が終わるまで入れない（途中で見せると、目やひげが欠ける） */
  private readonly ready = new Set<Style>();
  /** dispose の後。読み込みの途中だった物を、作らずに捨てる */
  private gone = false;
  private version = 0;
  get visualVersion(): number { return this.version; }

  /** style: 始めの画風。軽量版で始めるなら軽量版の素材だけを読む。絵画調で始めるなら、写実の毛の素材は、写実に替えたときまで読まない */
  static async load(base: string, renderer: WebGPURenderer, onProgress?: (ratio: number) => void, style: Style = 'real', quality: Quality = 'ultra'): Promise<CatModel> {
    if (style === 'paint') {
      const progress = [0, 0], tell = (i: number) => (r: number) => {
        progress[i] = r;
        onProgress?.((progress[0] + progress[1]) / 2);
      };
      const [body, { CatPaint, paint }] = await Promise.all([
        loadBody(base, tell(0)),
        import('./CatPaint').then(async ({ CatPaint, loadPaint }) => ({ CatPaint, paint: await loadPaint(base, tell(1)) })),
      ]);
      onProgress?.(1);
      return new CatModel({ ...body, kit: 'paint', create: (host) => new CatPaint(host, paint) }, renderer, base, quality);
    }
    const full = style === 'real' && webgpu(renderer) && TIERS[quality].fur === 'strands';
    return new CatModel(await loadAssets(base, onProgress, style === 'lite' ? 'lite' : full ? 'full' : 'bald'), renderer, base, quality);
  }

  /** first は始めの画風の素材。base は素材の置き場で、ほかの画風の素材を後から読むのに使う */
  constructor(first: CatAssets | PaintKit, private readonly renderer: WebGPURenderer, private readonly base = './cat/', private quality: Quality = 'ultra') {
    this.gpu = webgpu(renderer);
    this.info = first.skeleton;
    const info = this.info.bones, n = info.length;
    this.parent = Int16Array.from(info, (b) => b.parent);
    this.rest = Float32Array.from(info.flatMap((b) => b.head));
    this.at = new Float64Array(n * 3);
    this.turn = info.map(() => new Quaternion());
    this.skull = this.info.bones.findIndex((b) => b.name === 'head');
    [this.size, this.grow, this.reach] = [0, 1, 2].map(() => new Float64Array(n).fill(1));
    this.girth = new Float64Array(n * 3).fill(1);
    this.bones = info.map((b) => { const o = new Bone(); o.name = b.name; o.position.fromArray(b.p); o.matrixAutoUpdate = o.matrixWorldAutoUpdate = false; return o; });
    info.forEach((b, i) => (b.parent < 0 ? this.group : this.bones[b.parent]).add(this.bones[i]));
    this.skeleton = new CatSkeleton(this.bones, info.map((b) => new Matrix4().makeTranslation(-b.head[0], -b.head[1], -b.head[2])));
    this.skeleton.computeBoneTexture();                                                                                              // boneMatrices の配列がここで差し替わる。先に済ませて、毛の計算と同じ配列を使う

    const names = first.mesh.meta.morphs, bone = (name: string) => info.findIndex((b) => b.name === name);
    this.slot = new Map(names.map((k, i) => [k, i]));
    this.weights = names.map(() => 0);
    this.skins = skinFor(this.skeleton, this.weights);
    this.fixes = this.info.correctives.filter((c) => this.slot.has(c.morph)).map((c) => ({
      slot: this.slot.get(c.morph)!, power: c.power, fall: c.fall ?? 0, rise: c.rise ?? 0, product: c.product ?? false, total: c.bones.reduce((t, b) => t + Math.abs(b[2]), 0),
      bones: c.bones.map(([b, a, full]) => ({ bone: b, full, axis: new Vector3().setComponent(a, 1).applyQuaternion(this.q.fromArray(info[b].axes)) })),
    }));
    const e = this.info.eye;
    this.eyeRest = [1, -1].map((k) => ({ bone: bone(k > 0 ? 'eye_l' : 'eye_r'), center: new Vector3(e.c[0] * k, e.c[1], e.c[2]), axes: [e.side, e.up, e.axis].map((a) => new Vector3(a[0] * k, a[1], a[2])) }));

    this.look_ = new LookUniforms(first);
    this.perCat = { bake: null, skin: new Color(), furLength: 1, density: 1, fat: 0, shells: 1 };
    if (first.kit === 'lite' || first.kit === 'paint') {
      this.now.style = first.kit;
      const other = first.kit === 'paint' ? (this.paint = first.create(this.host(first))) : (this.lite = new CatLite(this.host(first)));
      this.group.add(other.group);
    } else this.furnish(first);
    this.ready.add(this.now.style);
    this.setLook({});
  }

  /** 写実の版の材質と網目を作る */
  private furnish(assets: CatAssets): void {
    const s = share(assets, this.gpu), e = this.info.eye;
    this.assets = assets;
    this.strands = this.gpu && !!assets.fur && TIERS[this.quality].fur === 'strands';
    this.bake = this.perCat.bake = new CoatBake(assets.textures, this.look_);
    const { skin } = this.skins;
    const { geometry: g, material: m } = s;
    this.meshes = { near: skin(g.near, m.bed), far: skin(g.far, m.far), shells: skin(g.shells, m.shells), parts: skin(g.parts, m.parts), eye: new Mesh(g.eye, eyeMaterial(assets.textures, this.look_, this.eyes, e.limbus)) };
    for (const o of Object.values(this.meshes)) {
      o.userData.cat = this.perCat;
      o.frustumCulled = false;
      o.receiveShadow = true;
      o.visible = !this.other;
      this.group.add(o);
    }
    for (const o of [this.meshes.near, this.meshes.far]) o.castShadow = true;
    if (!this.other) this.show(this.strands ? 0 : 2);
  }
  private host<A extends BodyAssets>(assets: A) { return { assets, look: this.look_, eyes: this.eyes, skin: this.skins.skin, webgpu: this.gpu }; }

  get look(): Readonly<CatLook> { return this.now; }

  /** 毛の影を落とす主光。省くと、影つきでいちばん強い DirectionalLight を使う */
  set keyLight(l: DirectionalLight | null) { this.light = l; this.fur?.setLight(l); if (this.paint) this.paint.keyLight = l; }
  get keyLight(): DirectionalLight | null { return this.light; }

  // ---------------------------------------------------------------- 姿勢
  applyPose(a: Pose, b: Pose, t: number): void {
    this.version++;
    const { parent, at, turn, size, rest, q, v, w, bones, girth } = this, out = this.skeleton.boneMatrices as Float32Array, g = this.group;
    const near = (o: Quaternion, x: Float32Array, y: Float32Array, i: number) => {
      const s = x[i] * y[i] + x[i + 1] * y[i + 1] + x[i + 2] * y[i + 2] + x[i + 3] * y[i + 3] < 0 ? -t : t, r = 1 - t;
      return o.set(x[i] * r + y[i] * s, x[i + 1] * r + y[i + 1] * s, x[i + 2] * r + y[i + 2] * s, x[i + 3] * r + y[i + 3] * s).normalize();
    };
    const mixed = (x: Float32Array, y: Float32Array, i: number) => x[i] + (y[i] - x[i]) * t;
    g.position.set(mixed(a.root, b.root, 0), mixed(a.root, b.root, 1), mixed(a.root, b.root, 2));
    near(g.quaternion, a.root, b.root, 3);
    g.scale.setScalar(this.scale);
    g.updateWorldMatrix(true, false);
    for (let i = 0; i < bones.length; i++) {
      const p = parent[i], j = i * 7, k = this.reach[i], o = bones[i];
      near(q, a.local, b.local, j + 3);
      o.position.set(mixed(a.local, b.local, j) * k, mixed(a.local, b.local, j + 1) * k, mixed(a.local, b.local, j + 2) * k);
      o.quaternion.copy(q);
      o.scale.setScalar(this.grow[i]);
      if (p < 0) { v.copy(o.position); turn[i].copy(q); size[i] = this.grow[i]; }
      else { v.copy(o.position).multiplyScalar(size[p]).applyQuaternion(turn[p]); v.x += at[p * 3]; v.y += at[p * 3 + 1]; v.z += at[p * 3 + 2]; turn[i].multiplyQuaternions(turn[p], q); size[i] = size[p] * this.grow[i]; }
      at[i * 3] = v.x; at[i * 3 + 1] = v.y; at[i * 3 + 2] = v.z;
      this.m.compose(v, turn[i], w.setScalar(size[i]));
      o.matrix.compose(o.position, o.quaternion, o.scale);
      o.matrixWorld.multiplyMatrices(g.matrixWorld, this.m);
      // 皮膚の行列 = 骨の行列 × 太さ × 静止位置の引き算
      const e = this.m.elements, x = i * 16;
      for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) out[x + c * 4 + r] = e[c * 4 + r] * girth[i * 3 + c];
      for (let r = 0; r < 3; r++) out[x + 12 + r] = e[12 + r] - out[x + r] * rest[i * 3] - out[x + 4 + r] * rest[i * 3 + 1] - out[x + 8 + r] * rest[i * 3 + 2];
      out[x + 3] = out[x + 7] = out[x + 11] = 0; out[x + 15] = 1;
    }
    this.skeleton.boneTexture!.needsUpdate = true;
    this.correct();
    for (const [k, i] of this.slot) { const x = a.morphs[k], y = b.morphs[k]; if (x !== undefined || y !== undefined) this.weights[i] = (x ?? y) + ((y ?? x) - (x ?? y)) * t; }
    this.furState.puff = (a.morphs.puff ?? 0) + ((b.morphs.puff ?? 0) - (a.morphs.puff ?? 0)) * t;
    this.openPupils();
    this.placeEyes();
  }

  private openPupils(): void { this.look_.pupil.value = clamp01(dilate(this.now, this.weights[this.slot.get('pupil_dilate')!])); }

  /** 骨の角度 → 補正シェイプ（scripts/cordef.py と同じ式） */
  private correct(): void {
    for (const f of this.fixes) {
      let sum = 0, product = 1;
      for (const { bone, axis, full } of f.bones) {
        const r = this.bones[bone].quaternion;
        let deg = 2 * Math.atan2(r.x * axis.x + r.y * axis.y + r.z * axis.z, r.w) * DEG;
        if (deg > 180) deg -= 360; else if (deg <= -180) deg += 360;
        sum += deg * Math.sign(full);
        product *= clamp01(deg / full);
      }
      const x = sum / f.total;
      this.weights[f.slot] = f.product ? product : f.rise ? clamp01((x - f.rise) / (1 - f.rise)) : clamp01(x) ** f.power * (f.fall ? 1 - clamp01((x - 1) / (f.fall - 1)) : 1);
    }
  }

  private placeEyes(): void {
    const { r } = this.info.eye, m = this.skeleton.boneMatrices as Float32Array;
    const grow = 1 + ((this.other ? this.other.close : this.tier < 2 && this.fur) ? this.furState.eyeGrow : 0);
    this.eyeRest.forEach((e, i) => {
      this.m.fromArray(m, e.bone * 16);
      this.eyes.centers[i].copy(e.center).applyMatrix4(this.m);
      const o = this.eyes.axes[i].elements;
      e.axes.forEach((a, c) => { this.v.copy(a).multiplyScalar(r * grow); const x = this.m.elements; for (let k = 0; k < 3; k++) o[c * 3 + k] = x[k] * this.v.x + x[4 + k] * this.v.y + x[8 + k] * this.v.z; });
    });
  }

  // ---------------------------------------------------------------- 見た目
  setLook(look: Partial<CatLook>): void {
    this.version++;
    const before = this.now.coat, pattern = this.now.pattern, next = Object.assign(this.now, look), coat = COATS[next.coat], b = next.build * 2 - 1, k = next.kitten;
    const repaint = before !== next.coat || pattern !== next.pattern;
    // 長毛の種類を選んだら、毛の長さも合わせる（同時に指定があれば、それを使う）
    if (look.coat && look.coat !== before && look.furLength === undefined) next.furLength = coat.furLength ?? 1;
    const ready = this.ready.has(next.style), other = !ready ? this.other : next.style === 'real' ? null : this[next.style], paint = other !== null && other === this.paint;
    if (!ready) this.prepare(next.style).catch((e: unknown) => console.error(e));
    this.look_.set(next);
    this.openPupils();                                                                          // 一時停止中でも、変えた大きさがすぐ見える
    if (repaint) {
      this.baked = false;
      this.fur?.repaint();
    }
    this.perCat.skin.setRGB(...coat.skin);
    this.perCat.furLength = this.furState.length = next.furLength * (1 + 0.12 * k);
    this.perCat.density = next.furDensity;
    this.perCat.fat = this.furState.fat = b > 0 ? b * 0.0105 + k * 0.003 : b * 0.0055 + k * 0.003;
    this.furState.eyeGrow = 0.2 * k;
    this.scale = 1 - 0.45 * k;
    // 画風を準備している間にも毛色を変えられる。切り替え先の塗りは最新の値に合わせる。
    this.paint?.setLook(next, this.perCat.furLength, this.perCat.fat, this.furState.eyeGrow, repaint || (other !== this.other && paint));
    this.lite?.setLook(next, this.perCat.furLength, this.perCat.fat, repaint || (other !== this.other && other === this.lite));
    if (other !== this.other) this.swap(other);
    this.info.bones.forEach(({ name }, i) => {
      const is = (re: RegExp) => re.test(name), limb = is(/^(upperarm|forearm|thigh|calf)/), paw = is(/^(hand|finger|foot|toe)/);
      this.grow[i] = name === 'head' ? (1 + 0.34 * k) * (paint ? PAINT_HEAD : 1) : is(/^ear_01/) ? 1 + 0.1 * k : paint && is(/^(eye|lid_up|lid_lo)_[lr]$/) ? PAINT_EYE : 1;
      this.reach[i] = is(/^tail_0[2-9]/) ? 1 - 0.3 * k : 1;
      const wide = limb ? 1 + 0.07 * b + 0.1 * k : paw ? 1 + 0.03 * b + 0.12 * k : is(/^neck/) ? 1 + 0.05 * b : 1;
      this.girth.set(limb || paw ? [wide, 1, wide] : is(/^tail/) ? [1 + 0.05 * b, 1 + 0.05 * b, 1 - 0.3 * k] : [wide, wide, 1], i * 3);
    });
  }

  /** その画風の素材と材質を用意し、setLook で選んだ画風で描き始められたら返す。待つ間も、今の画風で動き続ける */
  async prepare(style: Style, onProgress?: (ratio: number) => void): Promise<void> {
    if (!this.ready.has(style))
      await (this.preparing[style] ??= this.make(style, onProgress)).catch((e: unknown) => {
        delete this.preparing[style];
        if (this.now.style === style) this.now.style = !this.other ? 'real' : this.other === this.paint ? 'paint' : 'lite';                // 待つ間に別の画風を選んでいたら、そちらを残す
        if (!this.other) void this.addHairs();
        throw e;
      });
    // 写実の体を準備済みでも、別の画風で画質を上げたときは毛だけが未取得のことがある。
    if (!this.gone && style === 'real' && this.other && !this.strands) await this.addHairs();
    if (!this.gone) this.setLook({});
  }
  private async make(style: Style, onProgress?: (ratio: number) => void): Promise<void> {
    const scene = this.scene() as Scene, tell = (from: number, to: number) => (r: number) => onProgress?.(from + (to - from) * r);
    if (!this.light) this.findLight();
    if (style === 'lite') {
      const assets = await loadAssets(this.base, tell(0, 0.9), 'lite');
      if (this.gone) return;
      const lite = new CatLite(this.host(assets));
      lite.setLook(this.now, this.perCat.furLength, this.perCat.fat);
      if (scene.isScene) await lite.compile(this.renderer, scene);
      if (this.gone) return lite.dispose();
      lite.group.visible = false;
      this.group.add(lite.group);
      this.lite = lite;
    } else if (style === 'paint') {
      await this.makePaint(scene, tell(0, 0.9));
    } else {
      const full = this.gpu && TIERS[this.quality].fur === 'strands';
      const assets = await loadAssets(this.base, tell(0, 0.9), full ? 'full' : 'bald');
      if (this.gone) return;
      if (!this.meshes) this.furnish(assets);
      if (scene.isScene) {
        this.bake!.render(this.renderer);
        await warm(this.renderer, this.group, Object.values(this.meshes!), scene);
      }
    }
    this.ready.add(style);
    onProgress?.(1);
  }
  private async makePaint(scene: Scene, onProgress: (ratio: number) => void): Promise<void> {
    const { CatPaint, loadPaint } = await import('./CatPaint');
    const [body, assets] = await Promise.all([this.assets ?? loadBody(this.base), loadPaint(this.base, onProgress)]);
    if (this.gone) return;
    const paint = new CatPaint(this.host(body), assets);
    paint.keyLight = this.light;
    paint.setLook(this.now, this.perCat.furLength, this.perCat.fat, this.furState.eyeGrow);
    if (scene.isScene) await paint.compile(this.renderer, scene);
    if (this.gone) return paint.dispose();
    paint.group.visible = false;
    this.group.add(paint.group);
    this.paint = paint;
  }
  /** 描く網目を、写実（null）・絵画調・軽量版の間で入れ替える */
  private swap(to: CatPaint | CatLite | null): void {
    if (this.other) this.other.group.visible = false;
    this.other = to;
    if (to) {
      for (const o of [...Object.values(this.meshes ?? {}), ...(this.fur ? [this.fur.body, this.fur.hair] : [])]) o.visible = false;
      to.group.visible = true;
      to.show(Math.max(this.tier, 0));
    } else {
      const tier = Math.max(this.tier, this.strands ? 0 : 2);
      this.meshes!.eye.visible = true;
      this.tier = -1;
      this.show(tier);
      void this.addHairs();
    }
    this.placeEyes();                                                                                                                // 子猫の目の大きさは画風で違う。一時停止中は applyPose が来ないので、ここで合わせる
  }
  /** 後回しにした毛を読む。届くまでは毛の層で描き、届いたら重ねて入れ替わる（updateLod と mix） */
  private async addHairs(): Promise<void> {
    if (!this.gpu || this.strands || !this.assets || TIERS[this.quality].fur !== 'strands') return;
    this.strands = !!(await loadFur(this.base, this.assets));
    this.version++;
  }

  setQuality(q: Quality): Promise<void> | void {
    const before = this.quality;
    this.quality = q;
    this.version++;
    if (!this.other && before !== q && TIERS[q].fur === 'strands' && !this.strands) return this.addHairs();
  }

  updateLod(camera: Camera, viewportHeight: number): void {
    const g = this.group, cam = camera as PerspectiveCamera;
    this.sphere.center.set(0, 0, 0);
    for (const name of [1, 5, 8]) this.sphere.center.add(this.v.setFromMatrixPosition(this.bones[name].matrixWorld));
    this.sphere.center.divideScalar(3);
    this.sphere.radius = 0.52 * this.scale;
    this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
    this.seen = this.frustum.intersectsSphere(this.sphere) && g.visible;
    // 1m が画面で何 px か。毛の太さは手前の面までの距離で決まる
    const d = this.v.setFromMatrixPosition(camera.matrixWorld).distanceTo(this.sphere.center), perMetre = (viewportHeight * cam.projectionMatrix.elements[5]) / 2;
    const tall = (perMetre / d) * 0.33 * this.scale, cap = ORDER.indexOf(this.quality), ease = (i: number) => (this.tier > i ? 1.15 : 1);
    let lod = 0;
    LOD_PIXELS.forEach((px, i) => { if (tall < px * ease(i)) lod = i + 1; });
    if (this.other) { this.tier = Math.max(lod, cap); return this.other.show(this.other === this.lite ? lod : this.tier); }
    this.show(Math.max(lod, cap, this.strands ? 0 : 2));
    const t = TIERS[ORDER[Math.min(this.tier, 1)]];
    if (!this.fur || !this.seen || (!this.fur.hair.visible && this.tier >= 2)) return;
    // 遠いほど本数を減らして 1 本を太くする。毛の量と影の濃さは変わらない
    const all = this.fur.available, close = perMetre / Math.max(d - 0.22 * this.scale, 0.12), hair = this.assets!.fur!.meta.maxWidth * 0.66 * this.scale * close, full = Math.min(t.strands, all), l = this.level;
    const share = Math.min(1, Math.max(0.3, (hair / t.minPixels) * 6));
    l.strands = strandCount(full * share, all);
    l.drawn = t.drawn * share * this.now.furDensity;
    l.width = Math.pow(all / l.strands, 0.92) * Math.pow(this.now.furDensity, 0.92);
    l.soft = Math.min(0.9, 0.6 + 0.2 * Math.log2(all / l.strands) + 0.2 * clamp01(1 - (2 * hair) / t.minPixels));                            // 1 本が画素より細いほど、束の色へ寄せる
    this.fur.look(this.m.multiply(g.matrixWorld), this.v.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(this.w4.copy(g.matrixWorld).invert()));
    l.segments = t.segments; l.minPixels = t.minPixels; l.shadow = t.shadow;
    this.fur.setLevel(l);
  }

  private show(tier: number): void {
    if (tier === this.tier) return;
    const before = this.tier;
    this.tier = tier;
    const m = this.meshes!, kind = TIERS[ORDER[tier]].fur, strands = kind === 'strands';
    if (strands && !this.fur) {
      this.fur = new CatFur(this.assets!, this.look_, this.skeleton.boneMatrices as Float32Array, this.weights, this.perCat as PerCat);
      this.fur.setLight(this.light);
      this.group.add(this.fur.body, this.fur.hair);
    }
    if (strands && !this.fur!.hair.visible) this.fur!.reset();
    if (before < 0 || kind === 'baked' || !this.strands) this.hairs = strands ? 1 : 0;
    this.mix(0);
    m.far.visible = kind === 'baked';
    m.parts.visible = kind !== 'baked';
  }

  /** 毛 1 本ずつと毛の層を、短い間だけ重ねて入れ替える */
  private mix(dt: number): void {
    const kind = TIERS[ORDER[this.tier]].fur, to = kind === 'strands' ? 1 : 0, m = this.meshes!, step = dt / 0.3;
    this.hairs = this.hairs < to ? Math.min(to, this.hairs + step) : Math.max(to, this.hairs - step);
    if (this.fur) {
      this.fur.fade = this.hairs;
      this.fur.body.visible = this.hairs > 0; // 画面外でも舞台に影を落とす
      this.fur.hair.visible = this.hairs > 0 && this.seen;
    }
    this.perCat.shells = this.strands ? 1 - this.hairs : 1;
    m.shells.visible = m.near.visible = kind !== 'baked' && this.hairs < 1;
  }

  /** 段階の切り替えを、待たずに終わらせる（撮影のため） */
  settle(): void { if (!this.other) this.mix(1); }

  updateVisual(dt: number, time: number, simulateOnly = false): void {
    if (this.other) {
      if (!simulateOnly) this.other.update(this.renderer);
      return;
    }
    this.mix(dt);
    if (!simulateOnly && !this.baked) { this.bake!.render(this.renderer); this.baked = true; }
    if (!this.seen || !this.fur?.hair.visible) return;
    if (!this.light) this.findLight();
    this.furState.wind = this.wind;
    this.fur.update(this.renderer, this.group.matrixWorld, this.sphere.center, this.sphere.radius + 0.06, this.furState, dt, time, simulateOnly);
  }

  private scene(): Object3D { let o: Object3D = this.group; while (o.parent) o = o.parent; return o; }
  private findLight(): void {
    let best: DirectionalLight | null = null;
    this.scene().traverse((o) => { const l = o as DirectionalLight; if (l.isDirectionalLight && l.castShadow && (!best || l.intensity > best.intensity)) best = l; });
    if (best) this.keyLight = best;
  }

  /** すべての段階の材質を先に作っておく。猫を scene に入れ、主光を決めた後に呼ぶ */
  async compile(): Promise<void> {
    if (!this.light) this.findLight();
    const scene = this.scene() as Scene, camera = new PerspectiveCamera(40, 1.5, 0.05, 50), tier = this.tier;
    camera.position.set(0.8, 0.5, 1.5);
    camera.lookAt(0, 0.2, 0);
    camera.updateMatrixWorld();
    this.updateLod(camera, 1080);
    if (this.other) return this.other.compile(this.renderer, scene);
    for (const i of this.strands ? [0, 2, 3] : [2, 3]) {
      this.show(i);
      this.updateVisual(1 / 60, 0);
      await this.renderer.compileAsync(scene, camera);
    }
    this.show(tier);
    this.settle();
  }

  stats(): { strands: number; triangles: number; lod: number; drawCalls: number } {
    if (this.other) return { strands: 0, lod: this.tier, ...this.other.stats() };
    const strands = this.fur?.hair.visible ? Math.round(this.level.drawn) : 0;
    let triangles = strands * this.level.segments * 2, drawCalls = strands ? 1 : 0;
    for (const o of [...Object.values(this.meshes!), ...(this.fur ? [this.fur.body] : [])] as Mesh[]) if (o.visible) { triangles += (o.geometry.index!.count / 3) * (o === this.meshes!.shells ? TIERS.medium.shells : 1); drawCalls++; }
    return { strands, triangles, lod: this.tier, drawCalls };
  }

  dispose(): void {
    this.gone = true;
    this.group.removeFromParent();
    // 共有の材質は、描いたことのある網目を覚えている。そこからこの猫の大きな配列へたどれないように、つながりを切る
    for (const o of [...this.group.children]) { o.removeFromParent(); o.userData = {}; }
    this.fur?.dispose();
    this.fur = null;
    this.paint?.dispose();
    this.lite?.dispose();
    this.paint = this.lite = this.other = null;
    this.bake?.dispose();
    this.skins.dispose();
    this.skeleton.dispose();
    if (this.meshes) (this.meshes.eye.material as NodeMaterial).dispose();
  }
}
