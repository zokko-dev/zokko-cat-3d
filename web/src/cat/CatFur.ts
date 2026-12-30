/**
 * 毛。体の皮膚を GPU で変形させ（骨＋補正シェイプ）、その三角形に植わった毛の曲線を毎フレーム組み立てて、カメラを向く細い帯として 1 回で描く。
 * 1 フレームの順: 皮膚 → 法線 → 毛束の揺れ → 毛の点 → 見える毛を選ぶ → 主光から見た奥行きの地図 → 点ごとの影 → （本体の描画）
 * 本体で描く本数は決めておき、見える毛が少ないほど 1 本を多くに分けて（寄るほど細く密に）描く。
 */
import { BufferAttribute, BufferGeometry, DepthTexture, DoubleSide, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, NearestFilter, OrthographicCamera, Scene, Sphere, Vector3, type DirectionalLight } from 'three';
import { IndirectStorageBufferAttribute, NodeMaterial, RenderTarget, StorageBufferAttribute, type WebGPURenderer } from 'three/webgpu';
import type { CatAssets } from './CatAssets';
import { LONG, RISE, RUST, TIERS, strandCount } from './CatConfig';
import { HairMaterial, belowBody, bodyMaterial, coatColor, type LookUniforms, type PerCat, type SkinMaterial } from './CatMaterials';
import { T, byte, cover, hash, ss, type N } from './tsl';

const { Fn, If, Loop, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, cameraWorldMatrix, cross, dot, exp, float, floatBitsToUint, instanceIndex, int, ivec2, max, min, mix, modelWorldMatrix, modelWorldMatrixInverse, packUnorm4x8, screenSize, select, sin, sqrt, storage, textureLoad, uint, uintBitsToFloat, uniform, uniformArray, unpackUnorm4x8, uvec4, varyingProperty, vec3, vec4, vertexIndex, vogelDiskSample } = T;

/** 実物の下毛は素材の 100 倍ほど密なので、下毛を太くして毛並みの奥を埋める。表の毛は細いまま */
const UNDER = 2.8, OVER = 1.5;
/** 見える毛 1 本を、まわりの毛の間を埋めるように最大いくつに分けるか */
const KIDS = 8;
/** 毛の下の皮膚を、毛並みの厚みのこの割合だけ持ち上げる（下毛の詰まった層の代わり） */
const BED = 0.3;
/** 描く 1 かたまりの本数。小さな実体を何十万も並べるより速い */
const BUNDLE = 64;
const SAMPLE_POINTS = 8; // 素材の色を照合する際の 1 本の点数
const ROW_BITS = 4; // 帯 1 本の頂点番号に下位 4 ビットを使う（最大 8 点 × 左右）
const HIGH_POINTS = TIERS.high.segments + 1;

const read = (a: Float32Array | Uint32Array, size: number, type: string): N => storage(new StorageBufferAttribute(a, size), type).toReadOnly();
/** 書き込める配列と、同じ物の読み取り専用の口 */
const buffer = (n: number, size: number, type: string, whole = false) => {
  const a = new StorageBufferAttribute(whole ? new Uint32Array(n * size) : new Float32Array(n * size), size);
  return { w: storage(a, type) as N, r: storage(a, type).toReadOnly() as N, a };
};
/** 毎回書き直す配列。画質を上げたときだけ拡張し、読み書きの両方を新しい配列へ向ける */
function reserve(b: ReturnType<typeof buffer>, count: number): void {
  if (count <= b.a.count) return;
  const old = b.a;
  b.a = b.w.value = b.r.value = new StorageBufferAttribute(new Uint32Array(count * old.itemSize), old.itemSize);
  old.dispose();
}

/** 何匹でも共有する、変わらない配列 */
interface Shared {
  vertex: N; rest: N; morphStart: N; morph: N; tri: N; ringStart: N; ring: N; geo: N; col: N; clump: N;
  /** 頂点ごとの [毛並みの厚み (m), 長毛での伸びやすさ] */
  thick: N;
  vertices: number; body: BufferGeometry; ribbons: Map<number, BufferGeometry>;
}
const sharedOf = new WeakMap<CatAssets, Shared>();
function share(assets: CatAssets): Shared {
  const found = sharedOf.get(assets);
  if (found) return found;
  const { mesh } = assets, fur = assets.fur!, pos = mesh.get('body.pos'), n = pos.length / 3, tri = mesh.get<Uint32Array>('body.tri'), words = (k: string) => new Uint32Array(mesh.get<Uint8Array>(k).slice().buffer), joint = words('body.joint'), weight = words('body.weight'), fat = mesh.get('body.fat');
  const rest = new Float32Array(n * 4), vertex = new Uint32Array(n * 2);
  for (let i = 0; i < n; i++) { rest.set(pos.subarray(i * 3, i * 3 + 3), i * 4); rest[i * 4 + 3] = fat[i]; vertex[i * 2] = joint[i]; vertex[i * 2 + 1] = weight[i]; }
  // 語ごとに並んだファイル → 1 本ずつ
  const { count, first, geoWords, colWords } = fur.meta;
  const weave = (name: string, w: number) => {
    const out = new Uint32Array(count * w);
    [0, first].forEach((from, half) => { const a = fur.get<Uint32Array>(`${name}${half}`), m = a.length / w; for (let k = 0; k < w; k++) for (let i = 0; i < m; i++) out[(from + i) * w + k] = a[k * m + i]; });
    return out;
  };
  const body = new BufferGeometry(), vid = mesh.get<Uint32Array>('body.vid'), still = new Float32Array(vid.length * 3);
  vid.forEach((v, i) => still.set(pos.subarray(v * 3, v * 3 + 3), i * 3));
  body.setIndex(new BufferAttribute(mesh.get<Uint32Array>('body.index'), 1));
  body.setAttribute('position', new BufferAttribute(still, 3)).setAttribute('vid', new BufferAttribute(vid, 1)).setAttribute('uv', new BufferAttribute(mesh.get<Uint16Array>('body.uv'), 2, true));
  body.computeVertexNormals();
  body.boundingSphere = new Sphere(new Vector3(), 1);
  const highs = mesh.get('body.high'), longs = mesh.get('body.long');
  const s: Shared = {
    thick: read(Float32Array.from({ length: n * 2 }, (_, i) => (i & 1 ? longs : highs)[i >> 1]), 2, 'vec2'),
    rest: read(rest, 4, 'vec4'), vertex: read(vertex, 2, 'uvec2'), morphStart: read(mesh.get<Uint32Array>('body.morphStart'), 1, 'uint'), morph: read(new Uint32Array(mesh.get<Int16Array>('body.morph').slice().buffer), 2, 'uvec2'),
    tri: read(tri, 1, 'uint'), ringStart: read(mesh.get<Uint32Array>('body.ringStart'), 1, 'uint'), ring: read(mesh.get<Uint32Array>('body.ring'), 1, 'uint'),
    geo: read(weave('geo', geoWords), 1, 'uint'), col: read(weave('col', colWords), 1, 'uint'), clump: read(fur.get<Uint32Array>('clump'), 1, 'uint'),
    vertices: n, body, ribbons: new Map(),
  };
  sharedOf.set(assets, s);
  return s;
}
/** 帯の網目。頂点の中身は番号だけで、位置はシェーダーが毛の点から作る */
function ribbon(s: Shared, segments: number): BufferGeometry {
  let g = s.ribbons.get(segments);
  if (!g) {
    const row = 1 << ROW_BITS, index = new Uint16Array(BUNDLE * segments * 6);
    if ((segments + 1) * 2 > row) throw new RangeError('毛の帯の頂点数が上限を超えています');
    for (let i = 0, o = 0; i < BUNDLE; i++) for (let k = 0; k < segments; k++) { const a = i * row + k * 2; index.set([a, a + 1, a + 2, a + 2, a + 1, a + 3], o); o += 6; }
    g = new BufferGeometry();
    g.setIndex(new BufferAttribute(index, 1));
    s.ribbons.set(segments, g);
  }
  return g;
}
const instanced = (g: BufferGeometry, strands: number): InstancedBufferGeometry => {
  const i = new InstancedBufferGeometry(), none = new InstancedBufferAttribute(new Float32Array(Math.ceil(strands / BUNDLE) * 3), 3);
  i.setIndex(g.index).setAttribute('position', none).setAttribute('normal', none);                                                    // three が無いと警告するので、使わない値を置く
  i.instanceCount = 0;
  i.boundingSphere = new Sphere(new Vector3(), 1);
  return i;
};

export interface FurState {
  /** 毛の長さの倍率、体格のふくらみ (m)、逆立ち 0-1、目の大きさの足し分、風 0-1 */
  length: number; fat: number; puff: number; eyeGrow: number; wind: number;
}
/** strands: 動きを計算する毛の本数（体じゅう）。drawn: 本体で描く本数。soft: 毛束の中で色をならす割合。本数を減らして太く描くときほど要る */
export interface FurLevel { strands: number; drawn: number; segments: number; width: number; minPixels: number; shadow: number; soft: number }

export class CatFur {
  /** 毛の下の皮膚と、毛 */
  readonly body: Mesh<BufferGeometry, SkinMaterial>;
  readonly hair: Mesh<InstancedBufferGeometry, HairMaterial>;
  private readonly s: Shared;
  private readonly bones: StorageBufferAttribute;
  private readonly u = {
    K: uniform(HIGH_POINTS, 'uint'), width: uniform(1), minPixels: uniform(1), length: uniform(1), soft: uniform(0), fade: uniform(1), rust: uniform(RUST), drawn: uniform(1), clip: uniform(new Matrix4()), eye: uniform(new Vector3()), puff: uniform(0), fat: uniform(0), grow: uniform(0), wind: uniform(0), dt: uniform(0), time: uniform(0), start: uniform(1),
    world: uniform(new Matrix4()), toLight: uniform(new Matrix4()), range: uniform(1), span: uniform(1), texel: uniform(0.001), stage: uniform(new Matrix4()), stageSize: uniform(1), stageBias: uniform(0.0003),
  };
  private readonly kernels: Record<'skin' | 'normal' | 'spring' | 'points' | 'none' | 'split' | 'shade' | 'color', N>;
  private readonly shadow: { target: RenderTarget; scene: Scene; camera: OrthographicCamera; hair: Mesh<InstancedBufferGeometry, NodeMaterial>; body: Mesh };
  private readonly buffers: StorageBufferAttribute[];
  private readonly points: ReturnType<typeof buffer>;
  private readonly color: ReturnType<typeof buffer>;
  private readonly lit: ReturnType<typeof buffer>;
  private readonly frame: N[];
  private readonly simulation: N[];
  private readonly dir = new Vector3();
  private readonly bias = new Matrix4().set(0.5, 0, 0, 0.5, 0, -0.5, 0, 0.5, 0, 0, 1, 0, 0, 0, 0, 1);
  private readonly makeShade: (outer: DepthTexture | null) => N;
  private readonly mapSize: N;
  private outer: DepthTexture | null = null;
  private light: DirectionalLight | null = null;
  private colored = 0;

  /** weights: 補正シェイプの効き具合。並びは mesh.json の morphs。中身は毎フレーム書き換わる */
  constructor(assets: CatAssets, look: LookUniforms, boneMatrices: Float32Array, weights: number[], cat: PerCat) {
    const s = (this.s = share(assets)), { meta } = assets.fur!, u = this.u, M = meta.count, one = uint(1);
    this.bones = new StorageBufferAttribute(boneMatrices, 4);
    const bones = storage(this.bones, 'vec4').toReadOnly(), weight = uniformArray(weights, 'float');
    const pos = buffer(s.vertices, 4, 'vec4'), nrm = buffer(s.vertices, 4, 'vec4'), spring = buffer(meta.clumps * 3, 4, 'vec4');
    const high = strandCount(TIERS.high.strands, M), capacity = high * HIGH_POINTS;
    const points = this.points = buffer(capacity, 4, 'uvec4', true), color = this.color = buffer(capacity, 1, 'uint', true), lit = this.lit = buffer(capacity, 1, 'uint', true);
    // 見える毛の番号と数、描く数（間接描画の引数）、[見える本数, 分ける数, 分ける割合, 幅の補正]
    const seen = buffer(M, 1, 'uint', true), counter = new StorageBufferAttribute(new Uint32Array(1), 1), found = storage(counter, 'uint').toAtomic() as N, call = new IndirectStorageBufferAttribute(new Uint32Array(5), 1), args = storage(call, 'uint') as N, split = buffer(4, 1, 'uint', true);
    this.buffers = [this.bones, pos.a, nrm.a, spring.a, seen.a, counter, call, split.a];
    const eye = assets.skeleton.eye, along = (k: N) => float(k).div(float(u.K.sub(one)));

    // ---- 皮膚: 補正シェイプ → 目の大きさ → 骨
    const skin = Fn(() => {
      const i = instanceIndex, r = s.rest.element(i).toVar(), p = r.xyz.toVar();
      const low = (w: N) => float(int(w.shiftLeft(uint(16))).shiftRight(uint(16))), high = (w: N) => float(int(w).shiftRight(uint(16)));
      Loop({ start: s.morphStart.element(i), end: s.morphStart.element(i.add(one)), type: 'uint', condition: '<' }, ({ i: j }: N) => {
        const m = s.morph.element(j).toVar();
        p.addAssign(vec3(high(m.x), low(m.y), high(m.y)).mul(assets.mesh.meta.morphScale! / 32767).mul(weight.element(m.x.bitAnd(uint(0xffff)))));
      });
      // 目のまわりを中心から押し広げる（まぶたも一緒に動く）
      for (const side of [1, -1]) {
        const d = p.sub(vec3(eye.c[0] * side, eye.c[1], eye.c[2])).toVar();
        p.addAssign(d.mul(u.grow).mul(ss(eye.r * 2.8, eye.r * 1.05, d.length())));
      }
      const w = s.vertex.element(i).toVar(), out = vec3(0).toVar();
      for (let k = 0; k < 4; k++) {
        const b = w.x.shiftRight(uint(k * 8)).bitAnd(uint(255)).mul(uint(4)).toVar(), col = (n: number) => bones.element(b.add(uint(n))).xyz;
        out.addAssign(col(0).mul(p.x).add(col(1).mul(p.y)).add(col(2).mul(p.z)).add(col(3)).mul(byte(w.y, k)));
      }
      pos.w.element(i).assign(vec4(out, r.w));
    });
    // ---- 法線: まわりの三角形の向きを面積で平均する
    const normal = Fn(() => {
      const i = instanceIndex, sum = vec3(0).toVar();
      Loop({ start: s.ringStart.element(i), end: s.ringStart.element(i.add(one)), type: 'uint', condition: '<' }, ({ i: j }: N) => {
        const t = s.ring.element(j).mul(uint(3)).toVar(), v = (k: number) => pos.r.element(s.tri.element(t.add(uint(k)))).xyz, a = v(0).toVar();
        sum.addAssign(cross(v(1).sub(a), v(2).sub(a)));
      });
      nrm.w.element(i).assign(vec4(sum.normalize(), 0));
    });
    /** 三角形の上の点と、その場の座標軸 */
    const onSkin = (triangle: N, bary: N) => {
      const t = triangle.mul(uint(3)).toVar(), b1 = float(bary.bitAnd(uint(0xffff))).div(65535).toVar(), b2 = float(bary.shiftRight(uint(16))).div(65535).toVar(), b0 = b1.add(b2).oneMinus().toVar();
      const [ia, ib, ic] = [0, 1, 2].map((k) => s.tri.element(t.add(uint(k))).toVar()), [a, b, c] = [ia, ib, ic].map((k) => pos.r.element(k).toVar()), [x, y, z] = [ia, ib, ic].map((k) => nrm.r.element(k).xyz);
      const n = x.mul(b0).add(y.mul(b1)).add(z.mul(b2)).normalize().toVar(), e = b.xyz.sub(a.xyz), tan = e.sub(n.mul(dot(e, n))).normalize().toVar(), at = a.mul(b0).add(b.mul(b1)).add(c.mul(b2)).toVar();
      return { root: at.xyz.add(n.mul(at.w.mul(u.fat))).toVar(), n, x: tan, y: cross(n, tan).toVar() };
    };
    // ---- 毛束の揺れ: 根元が動くと毛先は遅れ、ばねで戻る。束ごとに [ずれ][速さ][前の根元]（世界の向き）
    const swing = Fn(() => {
      const i = instanceIndex.mul(uint(3)).toVar(), f = onSkin(s.clump.element(i), s.clump.element(i.add(one)));
      const [so, sv, sp] = [0, 1, 2].map((k) => spring.w.element(i.add(uint(k)))), now = u.world.mul(vec4(f.root, 1)).xyz.toVar(), offset = so.xyz.toVar(), v = sv.xyz.toVar(), move = now.sub(sp.xyz).toVar();
      const L = float(s.clump.element(i.add(uint(2)))).div(65535).mul(meta.maxLength).mul(u.length).max(0.001).toVar(), h = u.dt.mul(0.5);
      // 置き直したとき（大きく跳んだとき）は揺らさない
      If(u.start.greaterThan(0.5).or(move.length().greaterThan(0.25)), () => { offset.assign(vec3(0)); v.assign(vec3(0)); move.assign(vec3(0)); });
      offset.subAssign(move.mul(0.55));
      const omega = float(62).mul(sqrt(float(0.012).div(L))).clamp(26, 130).toVar(), k = omega.mul(omega).toVar();                    // 短い毛ほど硬い
      const gust = sin(now.dot(vec3(7.3, 2.1, 5.7)).sub(u.time.mul(2.3))).mul(0.6).add(sin(now.dot(vec3(23, 11, 17)).add(u.time.mul(4.1))).mul(0.4)), wind = vec3(gust, gust.mul(0.12), gust.mul(0.5)).mul(u.wind.mul(0.16)).mul(L).mul(k).toVar();
      for (let q = 0; q < 2; q++) { v.assign(v.add(wind.sub(offset.mul(k)).mul(h)).mul(exp(omega.mul(-0.9).mul(h)))); offset.addAssign(v.mul(h)); }
      offset.mulAssign(min(float(1), L.mul(0.45).div(offset.length().max(1e-6))));
      so.assign(vec4(offset, 0)); sv.assign(vec4(v, 0)); sp.assign(vec4(now, 0));
    });
    // ---- 毛の点。w には 法線(8bit×3) と まわりの明るさ(8bit)
    const curve = Fn(() => {
      const i = instanceIndex, w = (k: number) => s.geo.element(i.mul(uint(meta.geoWords)).add(uint(k))).toVar(), w0 = w(0), w5 = w(5), w6 = w(6);
      const f = onSkin(w0.bitAnd(uint(0xffffff)), w(1)), L = byte(w5, 2).mul(meta.maxLength).toVar(), long = byte(w6, 2).mul(LONG).toVar(), ruff = long.sub(1).clamp(0, 1.4).toVar(), grow = mix(float(1), u.length, long).toVar(), rise = grow.pow(ruff.min(0.8).mul(0.26).add(RISE)).toVar();
      const ten = (v: N, k: number) => float(v.shiftRight(uint(k)).bitAnd(uint(1023))).div(1023).mul(2).sub(1), stand = u.puff.mul(ss(0.35, 0.8, long)).mul(0.62).max(ruff.mul(0.42).min(0.55).mul(ss(1.4, 3.4, u.length))).toVar();               // えり巻きと頬は、長毛のときに根元から外へ起きる
      const c = [2, 3, 4].map((k) => {
        const v = w(k), q = vec3(ten(v, 0), ten(v, 10), ten(v, 20)).mul(L.mul(1.25)).toVar(), l = q.length().toVar(), up = mix(q, vec3(0, 0, l), stand).toVar(), r = up.mul(l.div(up.length().max(1e-6)));
        return r.mul(vec3(grow, grow, rise)).toVar();
      });
      const local = (d: N) => vec3(u.world.element(0).xyz.dot(d), u.world.element(1).xyz.dot(d), u.world.element(2).xyz.dot(d)).div(u.world.element(0).xyz.dot(u.world.element(0).xyz));
      const off = local(spring.r.element(w5.bitAnd(uint(0xffff)).mul(uint(3))).xyz).mul(L.mul(grow).div(L.mul(u.length).max(1e-4)).clamp(0, 1)).toVar();
      const sag = local(vec3(0, -1, 0)).mul(L.mul(grow).pow(2).mul(ss(1, 3.4, grow)).mul(3.6).mul(ruff.min(1).mul(-0.6).add(1))).toVar();                                   // 長い毛は重みで垂れる
      const high = byte(w5, 3).mul(meta.maxHigh).max(4e-4).mul(rise).toVar(), ao = byte(w6, 1).mul(belowBody(f.n, f.root.y)).toVar(), n = packUnorm4x8(vec4(f.n.mul(0.5).add(0.5), 0)).bitAnd(uint(0xffffff)).toVar();
      Loop({ start: uint(0), end: u.K, type: 'uint', condition: '<' }, ({ i: k }: N) => {
        const t = along(k).toVar(), r = t.oneMinus().toVar();
        const q = vec3(0, 0, r.mul(r).mul(r).mul(-meta.sink)).add(c[0].mul(r.mul(r).mul(t).mul(3))).add(c[1].mul(r.mul(t).mul(t).mul(3))).add(c[2].mul(t.mul(t).mul(t))).toVar();
        const p = f.x.mul(q.x).add(f.y.mul(q.y)).add(f.n.mul(q.z)).add(off.mul(t.pow(1.5))).add(sag.mul(t.mul(t))).toVar(), h = dot(p, f.n).toVar(), floor = t.mul(0.0011).mul(L.mul(60).clamp(0, 1)).sub(meta.sink * 0.95).toVar();
        If(h.lessThan(floor), () => { p.addAssign(f.n.mul(floor.sub(h))); h.assign(floor); });
        const open = ao.mul(ss(-0.05, 1.05, h.div(high)).mul(0.86).add(0.14));
        points.w.element(i.mul(u.K).add(k)).assign(uvec4(floatBitsToUint(f.root.add(p)), n.bitOr(uint(open.clamp(0, 1).mul(255)).shiftLeft(uint(24)))));
      });
      // 画面に入り、こちらを向いている毛だけを選ぶ。長い毛は、向こう側に生えていても輪郭の外へ出る
      const here = points.w.element(i.mul(u.K)).toVar(), p = uintBitsToFloat(here.xyz).toVar(), tip = uintBitsToFloat(points.w.element(i.mul(u.K).add(u.K.sub(one))).xyz).toVar(), face = unpackUnorm4x8(here.w).xyz.mul(2).sub(1).normalize();
      const out = (q: N) => { const c = u.clip.mul(vec4(q, 1)).toVar(); return max(c.x.abs(), c.y.abs()).sub(c.w); };
      If(dot(face, u.eye.sub(p).normalize()).greaterThan(ss(0.012, 0.04, tip.sub(p).length()).mul(-0.35).sub(0.3)).and(min(out(p), out(tip)).lessThan(0.004)), () => { seen.w.element(T.atomicAdd(found.element(uint(0)), one)).assign(i); });
    });
    // ---- 毛の色（毛色を変えたときだけ計算する）。√ をかけて 8 ビットに。4 つめは太さ
    const paint = Fn(() => {
      const i = instanceIndex, w = (k: number) => s.col.element(i.mul(uint(meta.colWords)).add(uint(k))).toVar(), a = w(0), b = w(1), c = w(2), d = w(3), g = s.geo.element(i.mul(uint(meta.geoWords)).add(uint(6))).toVar();
      const even = u.soft.oneMinus().toVar(), signed = (x: N, k: number) => x.mul(2).sub(1).mul(even.mul(k));
      const pattern = { dark: byte(a, 0), white: byte(a, 1), warm: byte(a, 2), lite: byte(a, 3), patch: byte(b, 0), hue: byte(b, 1), hachi: byte(b, 2), rust: byte(b, 3).mul(u.rust) };
      const vary = { bright: signed(byte(c, 0), 0.5).mul(u.soft.mul(-0.6).add(1)), hue: signed(byte(c, 1), 0.4), u: byte(c, 2), pos: signed(byte(c, 3), 3), wid: signed(byte(d, 0), 3), und: byte(g, 3), edge: hash(i).mul(2).sub(1).toVar(), soft: u.soft };
      const inner = vec3(0.84, 0.72, 0.62).mul(hash(i.add(uint(77))).mul(0.3).add(0.75)).toVar();                                  // 耳の中の毛は毛色によらず淡い
      const wide = byte(g, 0).mul(mix(float(OVER / UNDER), float(1), byte(g, 3))).toVar();
      Loop({ start: uint(0), end: u.K, type: 'uint', condition: '<' }, ({ i: k }: N) => {
        color.w.element(i.mul(u.K).add(k)).assign(packUnorm4x8(vec4(sqrt(mix(coatColor(look, pattern, vary, along(k)), inner, byte(d, 2))), wide)));
      });
    });

    const divide = Fn(() => {
      const n = T.atomicLoad(found.element(uint(0))).toVar(), r = u.drawn.div(float(n).max(1)).clamp(1, KIDS).toVar(), kids = uint(r.ceil()).toVar();
      args.element(uint(0)).assign(u.K.sub(one).mul(uint(BUNDLE * 6)));
      args.element(one).assign(n.mul(kids).add(uint(BUNDLE - 1)).div(uint(BUNDLE)));
      // 幅の補正は全頂点で同じ。1 枚につき一度だけ求める。
      [n, kids, floatBitsToUint(r), floatBitsToUint(r.pow(-0.92))].forEach((v, k) => split.w.element(uint(k)).assign(v));
    });

    // ---- 帯: カメラを向き、画面上の幅は minPixels を下回らない（細すぎるぶんは被覆率で薄くする）
    const vAlong = varyingProperty('vec3', 'vAlong'), vNormal = varyingProperty('vec3', 'vNormal'), vColor = varyingProperty('vec4', 'vColor'), vLight = varyingProperty('vec2', 'vLight'), vSeed = varyingProperty('float', 'vSeed');
    const ribbonAt = (forShadow: boolean) => Fn(() => {
      // インデックスの下位 4 ビットは点番号と左右。区切りの数によらず同じ配置にする。
      const slot = instanceIndex.mul(uint(BUNDLE)).add(vertexIndex.shiftRight(uint(ROW_BITS))).toVar(), k = vertexIndex.shiftRight(one).bitAnd(uint((1 << (ROW_BITS - 1)) - 1)).toVar(), side = float(vertexIndex.bitAnd(one)).mul(2).sub(1), t = along(k);
      const kids = split.r.element(uint(1)), kid = slot.mod(kids).toVar(), nth = slot.div(kids).toVar(), many = uintBitsToFloat(split.r.element(uint(2)));
      const first = (forShadow ? slot : seen.r.element(nth)).mul(u.K).toVar(), here = points.r.element(first.add(k)).toVar(), p = uintBitsToFloat(here.xyz).toVar(), point = (n: N) => uintBitsToFloat(points.r.element(first.add(n)).xyz);
      const dir = point(min(k.add(one), u.K.sub(one))).sub(point(select(k.equal(uint(0)), k, k.sub(one)))).normalize().toVar(), c = unpackUnorm4x8(color.r.element(first.add(k))).toVar(), n = unpackUnorm4x8(here.w).toVar(), face = n.xyz.mul(2).sub(1).normalize().toVar();
      const taper = ss(-0.02, 0.2, t).mul(ss(1.06, 0.5, t)).toVar(), real = c.w.mul(meta.maxWidth * UNDER).mul(u.width).mul(taper).toVar();
      if (!forShadow) {
        // 分けた毛は、元の毛のまわりへ少しずらして植える。長い毛ほど間が広く、毛先ほど散る
        const r = (q: number) => hash(first.mul(uint(KIDS)).add(kid).add(uint(q * 0x9e37))).sub(0.5), root = point(uint(0)).toVar(), way = point(one).sub(root).normalize().toVar(), wide = mix(float(0.0005), float(0.0015), ss(0.003, 0.014, point(u.K.sub(one)).sub(root).length()));
        const move = cross(face, way).mul(r(0)).add(way.mul(r(1).mul(2.2))).add(face.mul(r(2).mul(t).mul(0.7))).mul(wide.mul(t.mul(0.9).add(0.8)));
        p.addAssign(move.mul(select(kid.equal(uint(0)), 0, 1)));
        // 本数の変わり目で、増える毛は幅 0 から太っていく
        real.mulAssign(uintBitsToFloat(split.r.element(uint(3))).mul(many.sub(float(kid)).clamp(0, 1)).mul(select(nth.lessThan(split.r.element(uint(0))), 1, 0)));
        c.xyz.mulAssign(r(3).mul(0.07).add(1));
      }
      const eyeward = (forShadow ? modelWorldMatrixInverse.mul(vec4(cameraWorldMatrix.element(2).xyz, 0)).xyz : modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz.sub(p)).toVar();
      const pixel = forShadow ? u.texel : eyeward.length().mul(2).div(cameraProjectionMatrix.element(1).y.mul(screenSize.y)), wide = max(real, pixel.mul(forShadow ? 1.2 : u.minPixels)).toVar(), edge = p.add(cross(dir, eyeward).normalize().mul(wide.mul(0.5).mul(side)));
      if (forShadow) return edge;
      const view = (d: N) => cameraViewMatrix.mul(modelWorldMatrix.mul(vec4(d, 0))).xyz.normalize();
      vAlong.assign(view(dir)); vNormal.assign(view(face)); vColor.assign(vec4(c.xyz.mul(c.xyz), real.div(wide))); vLight.assign(T.vec2(float(lit.r.element(nth.mul(u.K).add(k))).div(65535), n.w)); vSeed.assign(hash(first.add(kid)));
      return edge;
    })();
    const hair = new HairMaterial({ tangent: vAlong.normalize(), key: vLight.x, ambient: vLight.y, depth: vLight.y.oneMinus().mul(0.0035), gloss: 1, isKey: (l) => l === this.light });
    hair.positionNode = ribbonAt(false);
    hair.normalNode = vNormal.normalize();
    hair.alphaToCoverage = false;                                                                                                       // 薄さは cover が受け持つ
    hair.colorNode = Fn(() => {
      cover(vColor.w.mul(u.fade), vSeed.add(T.interleavedGradientNoise(T.screenCoordinate.xy))).toStack();
      return mix(vec3(dot(vColor.xyz, vec3(0.2126, 0.7152, 0.0722))), vColor.xyz, 0.86);                                               // 毛の中と毛どうしの散乱で色が濃く出るぶんを、先に引いておく
    })();
    hair.side = DoubleSide;
    this.hair = new Mesh(instanced(ribbon(s, HIGH_POINTS - 1), M), hair);
    this.hair.geometry.setIndirect(call);

    // ---- 毛の下の皮膚。舞台の影の地図には、毛の厚みだけふくらませて写す
    const vid = attribute('vid', 'uint');
    const thick = () => { const h = s.thick.element(vid).toVar(); return h.x.mul(mix(float(1), u.length, h.y.mul(LONG).min(1.15)).pow(RISE)); };
    const surface = (extra: N) => { const p = pos.r.element(vid).toVar(); return p.xyz.add(nrm.r.element(vid).xyz.mul(p.w.mul(u.fat).add(extra))); };
    const under = bodyMaterial(assets.textures, true, 1, true);
    under.positionNode = Fn(() => { T.normalLocal.assign(nrm.r.element(vid).xyz); return surface(thick().mul(BED)); })();
    (under as N).castShadowPositionNode = Fn(() => surface(thick().mul(0.75)))();
    this.body = new Mesh(s.body, under);
    this.body.userData.cat = cat;
    this.body.castShadow = this.body.receiveShadow = true;
    this.body.renderOrder = 1;                                                                                                          // 毛に隠れる所を塗らずに済むよう、毛の後に描く
    this.body.frustumCulled = this.hair.frustumCulled = false;

    // ---- 毛の影の地図: 主光から見た、いちばん手前の奥行き
    const depth = new DepthTexture(1, 1), target = new RenderTarget(1, 1, { count: 0, depthTexture: depth });
    depth.minFilter = depth.magFilter = NearestFilter;
    const depthOnly = (position: N) => { const m = new NodeMaterial(); m.positionNode = position; m.fragmentNode = vec4(0); m.side = DoubleSide; return m; };
    const scene = new Scene(), camera = new OrthographicCamera(-1, 1, 1, -1, 0, 2), hairDepth = new Mesh(instanced(ribbon(s, HIGH_POINTS - 1), M), depthOnly(ribbonAt(true))), bodyDepth = new Mesh(s.body, depthOnly(Fn(() => surface(thick().mul(BED * 0.5)))()));
    for (const m of [hairDepth, bodyDepth]) { m.frustumCulled = m.matrixWorldAutoUpdate = m.matrixAutoUpdate = false; scene.add(m); }
    this.shadow = { target, scene, camera, hair: hairDepth, body: bodyDepth };
    // 手前の毛からの距離で光が弱まる。毛束の間には光が残り、奥ほど暗い
    const map = T.texture(depth), size = uniform(1), fall = (q: N, turn: N) => {
      const sum = float(0).toVar();
      for (let k = 0; k < 5; k++) {
        const xy = q.xy.add(vogelDiskSample(k, 5, turn).mul(float(0.0024).div(u.span))).mul(size).clamp(0, size.sub(1));
        sum.addAssign(exp(q.z.sub(textureLoad(map, ivec2(xy)).x).mul(u.range).sub(0.0009).max(0).mul(-260)));
      }
      return sum.div(5);
    };
    this.mapSize = size;
    /** outer: 舞台の影の地図（箱や柱の影）。1 つ前のフレームの物を、毛並みの少し外の点で読む。毛の画素ごとに読むより、はるかに軽い */
    this.makeShade = (outer) => Fn(() => {
      const nth = instanceIndex.div(u.K).toVar();
      If(nth.greaterThanEqual(split.r.element(uint(0))), () => { T.Return(); });
      const strand = seen.r.element(nth).toVar(), i = strand.mul(u.K).add(instanceIndex.mod(u.K)).toVar();
      const here = points.r.element(i).toVar(), p = uintBitsToFloat(here.xyz).toVar(), turn = hash(strand).mul(Math.PI * 2).toVar(), light = fall(u.toLight.mul(vec4(p, 1)).xyz.toVar(), turn).toVar();
      if (outer) {
        const n = unpackUnorm4x8(here.w).xyz.mul(2).sub(1), q = u.stage.mul(u.world.mul(vec4(p.add(n.mul(0.012)), 1))).toVar(), wide = u.stageSize, open = float(0).toVar(), stage = T.texture(outer);
        for (let k = 0; k < 4; k++) {
          const xy = vec3(q.x, q.y.oneMinus(), 0).xy.mul(wide).add(vogelDiskSample(k, 4, turn).mul(2.5)).clamp(0, wide.sub(1));
          open.addAssign(T.step(q.z.sub(u.stageBias), textureLoad(stage, ivec2(xy)).x));
        }
        light.mulAssign(open.div(4));
      }
      lit.w.element(instanceIndex).assign(uint(light.mul(65535)));
    });
    const kernel = (f: N, count: number, name: string) => f().compute(count).setName(name);
    this.kernels = {
      skin: kernel(skin, s.vertices, '皮膚'), normal: kernel(normal, s.vertices, '法線'), spring: kernel(swing, meta.clumps, '毛束の揺れ'),
      points: kernel(curve, high, '毛の点'), none: kernel(Fn(() => { T.atomicStore(found.element(uint(0)), uint(0)); }), 1, '数え直し'), split: kernel(divide, 1, '分ける数'), shade: kernel(this.makeShade(null), capacity, '毛の影'), color: kernel(paint, high, '毛の色'),
    };
    this.simulation = [this.kernels.skin, this.kernels.normal, this.kernels.spring];
    this.frame = [...this.simulation, this.kernels.none, this.kernels.points, this.kernels.split];
  }

  get available(): number { return this.s.col.value.count / 4; }
  /** 毛色が変わった。次の更新で塗り直す */
  repaint(): void { this.colored = 0; }
  /** 置き直した。次の更新では揺らさない */
  reset(): void { this.u.start.value = 1; }

  /** 毛の層との切り替え。1 = すべて見える */
  set fade(x: number) { this.u.fade.value = x; }

  /** 毛の影を落とす主光。変わると材質を作り直す */
  setLight(light: DirectionalLight | null): void {
    if (light === this.light) return;
    this.light = light;
    this.hair.material.needsUpdate = true;
  }

  /** 見る側。見える毛を選ぶのに使う。clip は 猫の座標 → 画面、eye は猫の座標での目の位置 */
  look(clip: Matrix4, eye: Vector3): void {
    this.u.clip.value.copy(clip);
    this.u.eye.value.copy(eye);
  }

  setLevel({ strands, drawn, segments, width, minPixels, shadow, soft }: FurLevel): void {
    const u = this.u, n = Math.floor(strands / BUNDLE), K = segments + 1;
    if (u.K.value !== K) {
      u.K.value = K;
      this.colored = 0;
      for (const m of [this.hair, this.shadow.hair]) m.geometry.setIndex(ribbon(this.s, segments).index);
    }
    if (Math.abs(u.soft.value - soft) > 0.04) { u.soft.value = soft; this.colored = 0; }
    u.width.value = width;
    u.minPixels.value = minPixels;
    u.drawn.value = drawn;
    this.hair.geometry.instanceCount = 1;                                                                                               // 数は間接描画の引数が決める。0 だと three が描画を飛ばす
    // 影の地図は半分の本数でも形が変わらない
    this.shadow.hair.geometry.instanceCount = Math.ceil(n * 0.5);
    this.kernels.points.count = n * BUNDLE;
    this.kernels.shade.count = n * BUNDLE * K;
    if (n * BUNDLE * K > this.points.a.count) {
      // 撮影用まで一度に広げ、カメラの移動で何度も確保し直さない
      const size = this.available * K;
      reserve(this.points, size);
      reserve(this.color, size);
      reserve(this.lit, size);
      this.colored = 0;
    }
    if (this.shadow.target.width !== shadow) { this.shadow.target.setSize(shadow, shadow); this.mapSize.value = shadow; }
  }

  /** center, radius: 世界の座標での体の包む球 */
  update(renderer: WebGPURenderer, world: Matrix4, center: Vector3, radius: number, f: FurState, dt: number, time: number, simulateOnly = false): void {
    const u = this.u, sh = this.shadow;
    this.bones.needsUpdate = true;
    u.world.value.copy(world);
    u.length.value = f.length; u.fat.value = f.fat; u.puff.value = f.puff; u.grow.value = f.eyeGrow; u.wind.value = f.wind;
    u.dt.value = Math.min(dt, 1 / 30);
    u.time.value = time;
    if (simulateOnly) {
      renderer.compute(this.simulation);
      u.start.value = 0;
      return;
    }
    // 色は、描く本数が増えたときと毛色を変えたときだけ
    const n = this.kernels.points.count as number;
    if (this.colored < n) {
      this.kernels.color.count = this.colored = Math.min(this.available, Math.floor(this.color.a.count / u.K.value), Math.max(n, 65536));
      renderer.compute(this.kernels.color);
    }
    renderer.compute(this.frame);
    u.start.value = 0;
    if (!this.light) return;
    const cam = sh.camera;
    this.dir.setFromMatrixPosition(this.light.matrixWorld).sub(sh.body.position.setFromMatrixPosition(this.light.target.matrixWorld)).normalize();
    cam.position.copy(center).addScaledVector(this.dir, radius);
    cam.up.set(0, Math.abs(this.dir.y) > 0.95 ? 0 : 1, Math.abs(this.dir.y) > 0.95 ? 1 : 0);
    cam.lookAt(center);
    cam.left = cam.bottom = -radius;
    cam.right = cam.top = radius;
    cam.far = radius * 2;
    cam.coordinateSystem = renderer.coordinateSystem;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    u.range.value = u.span.value = radius * 2;
    u.texel.value = (radius * 2) / sh.target.width;
    u.toLight.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).premultiply(this.bias).multiply(world);
    for (const m of [sh.hair, sh.body]) m.matrixWorld.copy(world);
    const before = renderer.getRenderTarget(), mrt = renderer.getMRT();
    renderer.setMRT(null);
    renderer.setRenderTarget(sh.target);
    renderer.render(sh.scene, cam);
    renderer.setRenderTarget(before);
    renderer.setMRT(mrt);
    this.readStage(this.light);
    renderer.compute(this.kernels.shade);
  }

  /** 舞台の影の地図ができた（作り直された）ら、それを読む計算に差し替える */
  private readStage(light: DirectionalLight): void {
    const map = light.shadow.map?.depthTexture ?? null, u = this.u, { near, far } = light.shadow.camera;
    if (map !== this.outer) {
      const count = this.kernels.shade.count;
      this.kernels.shade.dispose();
      this.kernels.shade = this.makeShade(this.outer = map)().compute(count).setName('毛の影');
    }
    u.stage.value.copy(light.shadow.matrix);
    u.stageSize.value = light.shadow.mapSize.x;
    u.stageBias.value = 0.004 / (far - near);
  }

  /** 確認用: はじめの n 点の色（√ をかけた rgb）。素材と同じ 1 本 8 点で、束の中でならす前の色 */
  async readColors(renderer: WebGPURenderer, n: number): Promise<number[]> {
    if (n === 0) return [];
    const { K, soft, rust } = this.u, before = [K.value, soft.value, rust.value];
    const count = Math.ceil(n / SAMPLE_POINTS);
    if (!Number.isInteger(n) || n < 0 || count > this.available) throw new RangeError('毛の点数が素材の範囲を超えています');
    reserve(this.color, count * SAMPLE_POINTS);
    this.kernels.color.count = count;
    try {
      K.value = SAMPLE_POINTS;
      soft.value = 0;
      rust.value = 1;
      renderer.compute(this.kernels.color);
    } finally {
      [K.value, soft.value, rust.value] = before;
      this.colored = 0;
    }
    const bytes = new Uint8Array(await renderer.getArrayBufferAsync(this.color.a, null, 0, n * 4));
    return Array.from({ length: n * 3 }, (_, i) => bytes[Math.floor(i / 3) * 4 + (i % 3)] / 255);
  }

  dispose(): void {
    this.shadow.target.dispose();
    for (const m of [this.hair, this.shadow.hair]) m.geometry.dispose();
    for (const m of [this.hair, this.body, this.shadow.hair, this.shadow.body]) (m.material as NodeMaterial).dispose();
    for (const k of Object.values(this.kernels)) k.dispose();
    for (const b of this.buffers) b.dispose();
    for (const b of [this.points, this.color, this.lit]) b.a.dispose();
  }
}
