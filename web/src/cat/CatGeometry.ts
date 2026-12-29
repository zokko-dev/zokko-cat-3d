/** 素材の配列から描画の網目を作る。写実の版（CatModel）と絵画調の版（CatPaint）の両方が使う。 */
import { BufferAttribute, BufferGeometry, Sphere, Vector3 } from 'three';
import type { CatAssets } from './CatAssets';

export const attr = (a: Float32Array | Uint8Array | Int16Array | Uint16Array, n: number, norm = false) => new BufferAttribute(a, n, norm);

/** 段階の網目: 使う頂点だけを抜き出し、骨・補正シェイプ・毛の値を付ける */
export function skinned(assets: CatAssets, indexName: string, morphs: boolean): BufferGeometry {
  const m = assets.mesh, index = m.get<Uint32Array>(indexName), vid = m.get<Uint32Array>('body.vid'), uv = m.get<Uint16Array>('body.uv'), used = [...new Set(index)], at = new Map(used.map((v, i) => [v, i])), n = used.length;
  const pick = <A extends Float32Array | Uint8Array | Int16Array>(a: A, size: number): A => { const o = new (a.constructor as new (n: number) => A)(n * size); used.forEach((v, i) => { for (let k = 0; k < size; k++) o[i * size + k] = a[vid[v] * size + k]; }); return o; };
  const g = new BufferGeometry(), pos = m.get('body.pos'), tri = m.get<Uint32Array>('body.tri'), full = new BufferGeometry();
  full.setAttribute('position', attr(pos, 3)).setIndex(new BufferAttribute(tri, 1)).computeVertexNormals();
  // 毛の寝る向きは tangent に入れて、骨と一緒に回す。coat = [体格でふくらむ割合, 毛並みの厚み, 寝る長さ, 長毛での伸びやすさ]
  const lay = pick(m.get('body.lay'), 3), fat = pick(m.get('body.fat'), 1), high = pick(m.get('body.high'), 1), long = pick(m.get('body.long'), 1), tangent = new Float32Array(n * 4), coat = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { const l = Math.hypot(lay[i * 3], lay[i * 3 + 1], lay[i * 3 + 2]); for (let k = 0; k < 3; k++) tangent[i * 4 + k] = l ? lay[i * 3 + k] / l : +(k === 2); tangent[i * 4 + 3] = 1; coat.set([fat[i], high[i], l, long[i]], i * 4); }
  const uvs = new Uint16Array(n * 2);
  used.forEach((v, i) => uvs.set(uv.subarray(v * 2, v * 2 + 2), i * 2));
  g.setIndex(Array.from(index, (v) => at.get(v)!));
  g.setAttribute('position', attr(pick(pos, 3), 3)).setAttribute('normal', attr(pick(full.getAttribute('normal').array as Float32Array, 3), 3)).setAttribute('tangent', attr(tangent, 4)).setAttribute('uv', attr(uvs, 2, true));
  g.setAttribute('skinIndex', attr(pick(m.get<Uint8Array>('body.joint'), 4), 4)).setAttribute('skinWeight', attr(pick(m.get<Uint8Array>('body.weight'), 4), 4, true));
  g.setAttribute('coat', attr(coat, 4));
  if (morphs) {
    const start = m.get<Uint32Array>('body.morphStart'), data = m.get<Int16Array>('body.morph'), k = m.meta.morphScale / 32767, list = m.meta.morphs.map(() => new Float32Array(n * 3));
    used.forEach((v, i) => { for (let j = start[vid[v]]; j < start[vid[v] + 1]; j++) list[data[j * 4]].set([data[j * 4 + 1] * k, data[j * 4 + 2] * k, data[j * 4 + 3] * k], i * 3); });
    g.morphAttributes.position = list.map((a) => attr(a, 3));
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
