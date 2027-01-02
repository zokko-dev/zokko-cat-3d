/** 素材の配列から描画の網目を作る。どの画風（CatModel, CatPaint, CatLite）も使う。 */
import { BufferAttribute, BufferGeometry, DetachedBindMode, InstancedBufferGeometry, Matrix4, PerspectiveCamera, SkinnedMesh, Sphere, Vector3, type Camera, type Material, type Object3D, type Scene, type Skeleton } from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import type { BodyAssets } from './CatAssets';

export const attr = (a: Float32Array | Uint8Array | Int16Array | Uint16Array, n: number, norm = false) => new BufferAttribute(a, n, norm);

/** 変形する頂点だけを補正シェイプ別にまとめる。体と絵画調の毛束は頂点順、軽量版は形順で届く。 */
interface Delta { at: Uint32Array; by: Float32Array }
const corrections = new WeakMap<BufferAttribute, Delta[]>();

export function setCorrections(g: BufferGeometry, slots: number, start: Uint32Array, data: Int16Array, scale: number, ids?: Uint32Array): void {
  const pos = g.getAttribute('position') as BufferAttribute, counts = new Uint32Array(slots);
  const each = (put: (slot: number, i: number, j: number) => void) => {
    for (let i = 0; i < pos.count; i++) {
      const v = ids ? ids[i] : i;
      for (let j = start[v]; j < start[v + 1]; j++) put(data[j * 4], i, j * 4);
    }
  };
  each((slot) => counts[slot]++);
  const list = Array.from(counts, (n) => ({ at: new Uint32Array(n), by: new Float32Array(n * 3) }));
  counts.fill(0);
  each((slot, i, j) => {
    const { at, by } = list[slot], k = counts[slot]++;
    at[k] = i * 3;
    for (let c = 0; c < 3; c++) by[k * 3 + c] = data[j + c + 1] * scale;
  });
  corrections.set(pos, list);
}

function bodyCorrections(g: BufferGeometry, m: BodyAssets['mesh'], ids: Uint32Array): void {
  const slots = m.meta.morphs.length;
  if (!m.has('body.morphAt')) return setCorrections(g, slots, m.get('body.morphStart'), m.get('body.morph'), m.meta.morphScale! / 32767, ids);

  // 軽量版。UV の継ぎ目では、同じ頂点から複数の描画頂点ができる。
  const count = m.get<Uint16Array>('body.morphCount'), at = m.get<Uint16Array>('body.morphAt'), by = m.get('body.morphBy');
  const map: number[][] = [];
  ids.forEach((v, i) => (map[v] ??= []).push(i * 3));
  let j = 0;
  const list = Array.from(count, (n) => {
    const offsets: number[] = [], moves: number[] = [];
    for (const end = j + n; j < end; j++) for (const i of map[at[j]] ?? []) {
      offsets.push(i);
      moves.push(by[j * 3], by[j * 3 + 1], by[j * 3 + 2]);
    }
    return { at: new Uint32Array(offsets), by: new Float32Array(moves) };
  });
  corrections.set(g.getAttribute('position') as BufferAttribute, list);
}

/** 1 匹ぶんの頂点位置。姿勢が変わったときだけ、効いている補正を足す。
 * 体と毛の層、影と本体で同じ結果を使う。骨による変形は従来どおり GPU が行う。 */
function corrected(rest: BufferAttribute, list: Delta[], weights: number[]) {
  // DynamicDrawUsage では影を描くたびに再転送される。書き換えたときだけ needsUpdate で送る。
  const pos = rest.clone(), out = pos.array as Float32Array;
  const last = new Float64Array(list.length);
  const update = () => {
    let dirty = false;
    for (let k = 0; k < list.length; k++) if (weights[k] !== last[k]) { dirty = true; break; }
    if (!dirty) return;
    last.set(weights);
    out.set(rest.array);
    for (let k = 0; k < list.length; k++) {
      const w = weights[k];
      if (!w) continue;
      const { at, by } = list[k];
      for (let j = 0; j < at.length; j++) {
        const i = at[j], p = j * 3;
        out[i] += by[p] * w;
        out[i + 1] += by[p + 1] * w;
        out[i + 2] += by[p + 2] * w;
      }
    }
    pos.needsUpdate = true;
  };
  return { pos, update };
}

/** 骨と材質を結び、補正のある網目だけ位置を猫ごとに持つ。 */
export function skinFor(skeleton: Skeleton, weights: number[]) {
  const positions = new Map<BufferAttribute, ReturnType<typeof corrected>>();
  const privateMeshes: BufferGeometry[] = [];
  const skin = (shared: BufferGeometry, material: Material) => {
    const rest = shared.getAttribute('position') as BufferAttribute, list = corrections.get(rest);
    let g = shared, update;
    if (list) {
      let local = positions.get(rest);
      if (!local) positions.set(rest, (local = corrected(rest, list, weights)));
      if (shared instanceof InstancedBufferGeometry) {
        const instances = new InstancedBufferGeometry();
        instances.instanceCount = shared.instanceCount;
        g = instances;
      } else g = new BufferGeometry();
      g.setIndex(shared.index);
      g.attributes = { ...shared.attributes, position: local.pos };
      g.boundingSphere = shared.boundingSphere;
      privateMeshes.push(g);
      update = local.update;
    }
    const o = new SkinnedMesh(g, material);
    o.bindMode = DetachedBindMode;
    o.bind(skeleton, new Matrix4());
    if (update) o.onBeforeRender = o.onBeforeShadow = update;
    return o;
  };
  const dispose = () => {
    // 同じ網目を使う別の猫の索引と属性は破棄しない。
    for (const g of privateMeshes) {
      g.setIndex(null);
      g.attributes = { position: g.getAttribute('position') };
      g.dispose();
    }
    privateMeshes.length = 0;
    positions.clear();
  };
  return { skin, dispose };
}

/** 段階の網目: 使う頂点だけを抜き出し、骨・補正シェイプ・毛の値を付ける */
export function skinned(assets: BodyAssets, indexName: string, morphs: boolean): BufferGeometry {
  const m = assets.mesh, index = m.get<Uint32Array>(indexName), vid = m.get<Uint32Array>('body.vid'), uv = m.get<Uint16Array>('body.uv'), used = [...new Set(index)], at = new Map(used.map((v, i) => [v, i])), n = used.length;
  const pick = <A extends Float32Array | Uint8Array | Int16Array>(a: A, size: number): A => { const o = new (a.constructor as new (n: number) => A)(n * size); used.forEach((v, i) => { for (let k = 0; k < size; k++) o[i * size + k] = a[vid[v] * size + k]; }); return o; };
  const g = new BufferGeometry(), pos = m.get('body.pos'), tri = m.has('body.tri') ? m.get<Uint32Array>('body.tri') : m.get<Uint16Array>('body.index').map((v) => vid[v]), full = new BufferGeometry();
  full.setAttribute('position', attr(pos, 3)).setIndex(new BufferAttribute(tri, 1)).computeVertexNormals();
  // 毛の寝る向きは tangent に入れて、骨と一緒に回す。coat = [体格でふくらむ割合, 毛並みの厚み, 寝る長さ, 長毛での伸びやすさ]
  const lay = m.has('body.lay') ? pick(m.get('body.lay'), 3) : new Float32Array(n * 3), fat = pick(m.get('body.fat'), 1), high = pick(m.get('body.high'), 1), long = pick(m.get('body.long'), 1), tangent = new Float32Array(n * 4), coat = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { const l = Math.hypot(lay[i * 3], lay[i * 3 + 1], lay[i * 3 + 2]); for (let k = 0; k < 3; k++) tangent[i * 4 + k] = l ? lay[i * 3 + k] / l : +(k === 2); tangent[i * 4 + 3] = 1; coat.set([fat[i], high[i], l, long[i]], i * 4); }
  const uvs = new Uint16Array(n * 2);
  used.forEach((v, i) => uvs.set(uv.subarray(v * 2, v * 2 + 2), i * 2));
  g.setIndex(Array.from(index, (v) => at.get(v)!));
  g.setAttribute('position', attr(pick(pos, 3), 3)).setAttribute('normal', attr(pick(full.getAttribute('normal').array as Float32Array, 3), 3)).setAttribute('tangent', attr(tangent, 4)).setAttribute('uv', attr(uvs, 2, true));
  g.setAttribute('skinIndex', attr(pick(m.get<Uint8Array>('body.joint'), 4), 4)).setAttribute('skinWeight', attr(pick(m.get<Uint8Array>('body.weight'), 4), 4, true));
  g.setAttribute('coat', attr(coat, 4));
  if (morphs) bodyCorrections(g, m, Uint32Array.from(used, (v) => vid[v]));
  g.boundingSphere = new Sphere(new Vector3(), 1);
  return g;
}
export function small(assets: BodyAssets, name: 'parts' | 'eye', extra: 1 | 4): BufferGeometry {
  const m = assets.mesh, g = new BufferGeometry(), get = <A extends Float32Array | Uint8Array | Int16Array | Uint16Array>(k: string) => m.get<A>(`${name}.${k}`);
  g.setIndex(new BufferAttribute(m.get<Uint32Array>(`${name}.index`), 1));
  g.setAttribute('position', attr(get('pos'), 3)).setAttribute('normal', attr(Float32Array.from(get<Int16Array>('normal'), (v) => v / 32767), 3)).setAttribute('uv', attr(get('uv'), 2, true));
  g.setAttribute('extra', attr(Float32Array.from(get<Uint8Array>('extra')), extra));
  if (name === 'parts') g.setAttribute('skinIndex', attr(get('joint'), 4)).setAttribute('skinWeight', attr(get('weight'), 4, true));
  g.boundingSphere = new Sphere(new Vector3(), 1);
  return g;
}

/** 眼球の前の方の面を式で作る（軽量版）。extra = 眼球の座標（半径 1、視軸 z。角膜の分だけ前へふくらむ）と左右の印 */
export function eyeballs(rings = 14, around = 32): BufferGeometry {
  const extra: number[] = [], index: number[] = [];
  for (const side of [1, -1]) {
    const first = extra.length / 4;
    for (let i = 0; i <= rings; i++)
      for (let j = 0; j < around; j++) {
        const a = (i / rings) * 1.75, b = (j / around) * 2 * Math.PI, k = Math.min(1, Math.sin(a) / 0.75), r = a < Math.PI / 2 ? 1 + 0.063 * (1 - k * k * (3 - 2 * k)) : 1;
        extra.push(r * Math.sin(a) * Math.cos(b), r * Math.sin(a) * Math.sin(b), r * Math.cos(a), side);
      }
    for (let i = 0; i < rings; i++)
      for (let j = 0; j < around; j++) {
        const a = first + i * around + j, b = first + i * around + ((j + 1) % around), quad = [a, a + around, b, b, a + around, b + around];
        index.push(...(side > 0 ? quad : quad.reverse()));                                          // 右目は左右が逆なので、面の向きも逆にする
      }
  }
  const g = new BufferGeometry(), at = new Float32Array(extra);
  g.setIndex(index);
  g.setAttribute('extra', attr(at, 4)).setAttribute('position', attr(at.filter((_, i) => i % 4 < 3), 3));      // 場所は材質が extra から決める
  g.boundingSphere = new Sphere(new Vector3(), 1);
  return g;
}

/**
 * object の材質を、scene の光と霧の条件で先に作っておく。背景（奥の壁）は含めない。
 * three は頼まれるたびに背景も一緒に作るが、背景の材質は、初めて組み立てた後にもう一度作り直しになる。続けて頼むと作りかけの物が捨てられ、
 * WebGL 2 では、捨てた物が出来上がるのを永久に待ってしまう。
 */
export function precompile(renderer: WebGPURenderer, object: Object3D, camera: Camera, scene: Scene): Promise<void> {
  const s = scene as Scene & { backgroundNode?: unknown }, { background, backgroundNode } = s;
  s.background = s.backgroundNode = null;
  const job = renderer.compileAsync(object, camera, scene);                                          // 描く物の一覧は、呼んだ時点で決まる
  s.background = background;
  s.backgroundNode = backgroundNode;
  return job;
}
/** 描く物の材質を、1 つずつ先に作っておく。まとめて作ると画面が止まるので、間に 1 コマ以上はさむ。見えるかどうかは変えない */
export async function warm(renderer: WebGPURenderer, group: Object3D, all: readonly Object3D[], scene: Scene): Promise<void> {
  const camera = new PerspectiveCamera(40, 1.5, 0.05, 50), seen = all.map((o) => o.visible), jobs: Promise<void>[] = [], shown = group.visible;
  for (const o of all) {
    all.forEach((x) => (x.visible = x === o));
    group.visible = true;
    jobs.push(precompile(renderer, group, camera, scene));
    group.visible = shown;
    all.forEach((x, i) => (x.visible = seen[i]));
    await breath();
  }
  await Promise.all(jobs);
}
/** 次のコマまで待つ（裏のタブではコマが来ないので、時間でも進める） */
export const breath = (): Promise<void> => new Promise((r) => { const t = setTimeout(r, 60); requestAnimationFrame(() => { clearTimeout(t); r(); }); });
