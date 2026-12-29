/**
 * 軽量版の形: 毛を絵に焼いて描くので、mesh.bin より三角形を減らし、値を粗く丸めた lite.{json,bin} を作る。node tools/lite.ts public/cat
 * 目次の形は mesh と同じ（読むのは src/cat/CatAssets.ts の Pack）。口の中と補正シェイプは残す。あくび・威嚇で口が抜けず、座る・丸まるで関節がつぶれない。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

/** 目次の 1 行。steps があれば、整数 × 刻み + 始まり が値になる */
type Entry = [type: string, size: number, count: number, offset: number, step?: number, from?: number[]];
type Ints = Uint8Array | Uint16Array | Int16Array;
const TYPES = { f4: Float32Array, u4: Uint32Array, u2: Uint16Array, u1: Uint8Array, i2: Int16Array } as const;
const dir = process.argv[2], meta = JSON.parse(readFileSync(`${dir}/mesh.json`, 'utf8')) as { morphs: string[]; morphScale: number; kinds: Record<string, number>; arrays: Record<string, Entry> };
const file = readFileSync(`${dir}/mesh.bin`), bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
const get = (n: string): ArrayLike<number> => { const [type, size, count, at] = meta.arrays[n]; return new TYPES[type as keyof typeof TYPES](bytes, at, size * count); };
await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready]);

/** 近く用と遠く用の三角形の数、ひげ以外の小物を残す割合 */
const NEAR = 14000, FAR = 3500, SMALL = 0.3;
/** 位置と補正シェイプの刻み (m)。FAINT より小さい補正は捨てる */
const STEP = 1e-4, MORPH = 2.5e-4, FAINT = 4e-4;
/** 絵の座標の刻みの数と、骨の重みの刻み（255 段階のうち） */
const UV = 4096, SHARE = 5;
/** 耳だけに付いた頂点の、毛並みの厚みの上限 (m) */
const EAR_HIGH = 1.2e-3;
/** ひげ 1 本の輪の数と、輪の角の数 */
const RINGS = 5, SIDES = 3;

const arrays: Record<string, Entry> = {}, chunks: Uint8Array[] = [];
let end = 0;
function add(name: string, a: Ints, size: number, step?: number, from?: number[]): void {
  const pad = (8 - (a.byteLength % 8)) % 8, type = a instanceof Uint8Array ? 'u1' : a instanceof Uint16Array ? 'u2' : 'i2';
  arrays[name] = [type, size, a.length / size, end, ...(step ? [step, from ?? Array<number>(size).fill(0)] : [])] as Entry;
  chunks.push(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), new Uint8Array(pad));
  end += a.byteLength + pad;
}
const groups = <K>(a: Iterable<number>, by: (v: number) => K): Map<K, number[]> => { const m = new Map<K, number[]>(); for (const v of a) m.set(by(v), [...(m.get(by(v)) ?? []), v]); return m; };
const row = (a: ArrayLike<number>, i: number, n: number) => Array.from({ length: n }, (_, k) => a[i * n + k]);
/** 骨の重みを SHARE の倍数に丸め、合計を 255 に保つ。使わない所は、いちばん重い骨で埋めると縮みやすい */
function skin(joint: ArrayLike<number>, weight: ArrayLike<number>, i: number): { bone: number[]; share: number[] } {
  const list = row(joint, i, 4).map((b, k) => [b, weight[i * 4 + k]] as const).sort((a, b) => b[1] - a[1]), share = list.map(([, w]) => Math.round(w / SHARE) * SHARE);
  share[0] = 255 - share[1] - share[2] - share[3];
  return { bone: list.map(([b], k) => (share[k] ? b : list[0][0])), share };
}
const place = (name: string, points: number[][]) => {
  const from = [0, 1, 2].map((k) => +points.reduce((m, p) => Math.min(m, p[k]), Infinity).toFixed(4));
  add(name, Uint16Array.from(points.flatMap((p) => p.map((v, k) => Math.max(0, Math.round((v - from[k]) / STEP))))), 3, STEP, from);
};

// ---------------------------------------------------------------- 体
const vid = get('body.vid'), uv = get('body.uv'), pos = get('body.pos'), joint = get('body.joint'), weight = get('body.weight'), N = vid.length;
const P = new Float32Array(N * 3), A = new Float32Array(N * 4);
for (let i = 0; i < N; i++) {
  P.set(row(pos, vid[i], 3), i * 3);
  A.set([uv[i * 2] / 65535, uv[i * 2 + 1] / 65535, weight[vid[i] * 4] / 255, joint[vid[i] * 4] / 97], i * 4);                           // tools/lod.ts と同じ見積もり方
}
const thin = (index: Uint32Array, count: number) => MeshoptSimplifier.simplifyWithAttributes(index, P, 3, A, 4, [0.4, 0.4, 0.08, 0.05], null, count * 3, 0.05, ['Prune']);
const [near, e1] = thin(Uint32Array.from(get('body.index')), NEAR), [far, e2] = thin(near, FAR);
/** 三角形を、隣どうしが続く順に並べる。頂点の番号は変えない */
const sorted = (index: Uint32Array): Uint32Array => { const a = index.slice(), [remap] = MeshoptEncoder.reorderMesh(a, true, true), back = new Map([...new Set(index)].map((v) => [remap[v], v])); return a.map((v) => back.get(v)!); };
const n1 = sorted(near), n2 = sorted(far), corners = [...new Set(n1)], points = [...new Set(corners.map((c) => vid[c]))];
const corner = new Map(corners.map((c, i) => [c, i])), point = new Map(points.map((p, i) => [p, i]));
add('body.index', Uint16Array.from(n1, (c) => corner.get(c)!), 1);
add('body.index2', Uint16Array.from(n2, (c) => corner.get(c)!), 1);
add('body.vid', Uint16Array.from(corners, (c) => point.get(vid[c])!), 1);
add('body.uv', Uint16Array.from(corners.flatMap((c) => row(uv, c, 2).map((v) => Math.min(65535, Math.round((v / 65535) * UV) * (65536 / UV))))), 2);
place('body.pos', points.map((p) => row(pos, p, 3)));
const bound = points.map((p) => skin(joint, weight, p));
add('body.joint', Uint8Array.from(bound.flatMap((b) => b.bone)), 4);
add('body.weight', Uint8Array.from(bound.flatMap((b) => b.share)), 4);
// 毛並みの厚みと伸びやすさ。1 枚の面で毛を表すので、隣と急に違うと、長毛で面が折れて突き出る。隣とならし、耳の付け根（写実では耳の中の長い毛がある所）は薄くする
const ears = (JSON.parse(readFileSync(`${dir}/skeleton.json`, 'utf8')) as { bones: { name: string }[] }).bones.map((b) => b.name.startsWith('ear_'));
const onEar = bound.map((b) => b.bone.reduce((s, j, k) => s + (ears[j] ? b.share[k] / 255 : 0), 0)), beside = points.map(() => new Set<number>());
for (let i = 0; i < n1.length; i++) { const a = point.get(vid[n1[i]])!, b = point.get(vid[n1[i % 3 === 2 ? i - 2 : i + 1]])!; beside[a].add(b); beside[b].add(a); }
for (const [k, times] of [['fat', 0], ['high', 2], ['long', 6]] as const) {
  const a = get(`body.${k}`);
  let v = points.map((p, i) => (k === 'fat' ? a[p] : Math.min(a[p], k === 'high' ? EAR_HIGH / Math.max(onEar[i], 1e-3) : 1) * (k === 'long' ? 1 - onEar[i] : 1)));
  for (let t = 0; t < times; t++) v = v.map((x, i) => (x + [...beside[i]].reduce((s, j) => s + v[j], 0) / beside[i].size) / 2);
  const top = v.reduce((m, x) => Math.max(m, x), 0);
  add(`body.${k}`, Uint8Array.from(v, (x) => Math.round((x / top) * 255)), 1, top / 255);
}
// 補正シェイプは、形ごとに頂点の番号の順で並べる（mesh.bin は頂点ごと）。隣の頂点と似た値が続くので、よく縮む
const start = get('body.morphStart'), morph = get('body.morph'), unit = meta.morphScale / 32767, moves = meta.morphs.map((): number[][] => []);
points.forEach((p, i) => {
  for (let j = start[p]; j < start[p + 1]; j++) {
    const d = [1, 2, 3].map((k) => morph[j * 4 + k] * unit);
    if (Math.hypot(...d) >= FAINT) moves[morph[j * 4]].push([i, ...d.map((v) => Math.round(v / MORPH))]);
  }
});
add('body.morphCount', Uint16Array.from(moves, (m) => m.length), 1);
add('body.morphAt', Uint16Array.from(moves.flat(), (m) => m[0]), 1);
add('body.morphBy', Int16Array.from(moves.flat().flatMap((m) => m.slice(1))), 3, MORPH);

// ---------------------------------------------------------------- 小物（爪・歯・歯ぐき・舌・ひげ）と目
const kind = get('parts.extra'), at = get('parts.pos'), normal = get('parts.normal'), puv = get('parts.uv'), pj = get('parts.joint'), pw = get('parts.weight'), index = get('parts.index');
const tris = Array.from({ length: index.length / 3 }, (_, i) => row(index, i, 3)), where = Float32Array.from(at);
/** 残す頂点: 元の番号か、ひげの輪の角（位置, 向き, 縦の座標） */
const kept: { p: number[]; n: number[]; v: number; from: number }[] = [], faces: number[] = [];
for (const [name, k] of Object.entries(meta.kinds)) {
  const own = tris.filter((t) => kind[t[0]] === k);
  if (name !== 'whiskers') {
    const [out] = MeshoptSimplifier.simplify(Uint32Array.from(own.flat()), where, 3, Math.floor(own.length * SMALL) * 3, 0.1, ['Prune']), list = [...new Set(sorted(out))], to = new Map(list.map((v, i) => [v, kept.length + i]));
    faces.push(...Array.from(sorted(out), (v) => to.get(v)!));
    kept.push(...list.map((v) => ({ p: row(at, v, 3), n: row(normal, v, 3).map((x) => x / 32767), v: puv[v * 2 + 1], from: v })));
    continue;
  }
  // ひげは細い管。1 本ずつに分け、輪ごとの真ん中を通る、角の少ない管に張り直す
  const up = Int32Array.from({ length: kind.length }, (_, i) => i), top = (i: number): number => (up[i] === i ? i : (up[i] = top(up[i]))), spot = new Map<string, number>();
  for (const t of own) for (const v of t) { up[top(v)] = top(t[0]); const key = row(at, v, 3).join(); if (spot.has(key)) up[top(v)] = top(spot.get(key)!); else spot.set(key, v); }
  for (const all of groups(new Set(own.flat()), top).values()) {
    const rings = [...groups(all, (v) => puv[v * 2 + 1])].sort((a, b) => b[0] - a[0]), base = kept.length;
    for (let i = 0; i < RINGS; i++) {
      const [v, ring] = rings[Math.round((i / (RINGS - 1)) * (rings.length - 1))], c = [0, 1, 2].map((x) => ring.reduce((s, r) => s + at[r * 3 + x], 0) / ring.length), r = ring.reduce((s, q) => s + Math.hypot(...[0, 1, 2].map((x) => at[q * 3 + x] - c[x])), 0) / ring.length;
      for (let s = 0; s < SIDES; s++) { const q = row(normal, ring[Math.floor((s / SIDES) * ring.length)], 3).map((x) => x / 32767); kept.push({ p: c.map((x, j) => x + q[j] * r), n: q, v, from: ring[0] }); }
    }
    for (let i = 0; i < RINGS - 1; i++) for (let s = 0; s < SIDES; s++) { const a = base + i * SIDES + s, b = base + i * SIDES + ((s + 1) % SIDES); faces.push(a, b, a + SIDES, b, b + SIDES, a + SIDES); }
  }
}
add('parts.index', Uint16Array.from(faces), 1);
place('parts.pos', kept.map((k) => k.p));
add('parts.normal', Int16Array.from(kept.flatMap((k) => k.n.map((v) => Math.round(v * 24) * 1365))), 3);
add('parts.uv', Uint16Array.from(kept.flatMap((k) => [0, Math.min(65535, Math.round(k.v / 256) * 256)])), 2);
const hung = kept.map((k) => skin(pj, pw, k.from));
add('parts.joint', Uint8Array.from(hung.flatMap((b) => b.bone)), 4);
add('parts.weight', Uint8Array.from(hung.flatMap((b) => b.share)), 4);
add('parts.extra', Uint8Array.from(kept, (k) => kind[k.from]), 1);

writeFileSync(`${dir}/lite.bin`, Buffer.concat(chunks));
writeFileSync(`${dir}/lite.json`, JSON.stringify({ morphs: meta.morphs, kinds: meta.kinds, arrays }));
console.log(`軽量 三角形 近く ${near.length / 3} 遠く ${far.length / 3} 小物 ${faces.length / 3} 頂点 ${corners.length} 補正 ${moves.flat().length} 誤差 ${e1.toFixed(4)} ${e2.toFixed(4)}`);
