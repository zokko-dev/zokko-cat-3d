/** 素材の配列から描画の網目を作る。どの画風（CatModel, CatPaint, CatLite）も使う。 */
import { BufferAttribute, BufferGeometry, PerspectiveCamera, Sphere, Vector3, type Object3D, type Scene } from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import type { CatAssets } from './CatAssets';

export const attr = (a: Float32Array | Uint8Array | Int16Array | Uint16Array, n: number, norm = false) => new BufferAttribute(a, n, norm);

/** 補正シェイプの、頂点のずれ。写実の素材は頂点ごと、軽量版は形ごとに並んでいる。pick は、網目の頂点の順に並べ直す */
function morphsOf(m: CatAssets['mesh'], pick: (at: Float32Array) => Float32Array): Float32Array[] {
  const n = m.get('body.pos').length, list = m.meta.morphs.map(() => new Float32Array(n));
  if (m.has('body.morphAt')) {
    const count = m.get<Uint16Array>('body.morphCount'), at = m.get<Uint16Array>('body.morphAt'), by = m.get('body.morphBy');
    let j = 0;
    list.forEach((a, k) => { for (const end = j + count[k]; j < end; j++) a.set(by.subarray(j * 3, j * 3 + 3), at[j] * 3); });
  } else {
    const start = m.get<Uint32Array>('body.morphStart'), data = m.get<Int16Array>('body.morph'), k = m.meta.morphScale! / 32767;
    for (let v = 0; v < n / 3; v++) for (let j = start[v]; j < start[v + 1]; j++) list[data[j * 4]].set([data[j * 4 + 1] * k, data[j * 4 + 2] * k, data[j * 4 + 3] * k], v * 3);
  }
  return list.map(pick);
}

/** 段階の網目: 使う頂点だけを抜き出し、骨・補正シェイプ・毛の値を付ける */
export function skinned(assets: CatAssets, indexName: string, morphs: boolean): BufferGeometry {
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
  if (morphs) {
    g.morphAttributes.position = morphsOf(m, (at) => pick(at, 3)).map((a) => attr(a, 3));
    g.morphTargetsRelative = true;
  }
  g.boundingSphere = new Sphere(new Vector3(), 1);
  return g;
}
export function small(assets: CatAssets, name: 'parts' | 'eye' | 'tear', extra: 1 | 4): BufferGeometry {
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

/** 描く物の材質を、1 つずつ先に作っておく。まとめて作ると画面が止まるので、間に 1 コマ以上はさむ。見えるかどうかは変えない */
export async function warm(renderer: WebGPURenderer, group: Object3D, all: readonly Object3D[], scene: Scene): Promise<void> {
  const camera = new PerspectiveCamera(40, 1.5, 0.05, 50), seen = all.map((o) => o.visible), jobs: Promise<void>[] = [], shown = group.visible;
  for (const o of all) {
    all.forEach((x) => (x.visible = x === o));
    group.visible = true;
    jobs.push(renderer.compileAsync(group, camera, scene));                                         // 描く物の一覧は、呼んだ時点で決まる
    group.visible = shown;
    all.forEach((x, i) => (x.visible = seen[i]));
    await breath();
  }
  await Promise.all(jobs);
}
/** 次のコマまで待つ（裏のタブではコマが来ないので、時間でも進める） */
export const breath = (): Promise<void> => new Promise((r) => { const t = setTimeout(r, 60); requestAnimationFrame(() => { clearTimeout(t); r(); }); });
