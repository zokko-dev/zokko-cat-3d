/** 素材の読み込み。何匹いても 1 度だけ読み、形・毛・絵を共有する。 */
import { ClampToEdgeWrapping, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, SRGBColorSpace, Texture, type ColorSpace, type Wrapping } from 'three';
import type { Palette, RGB } from './CatConfig';
import { unpack, type Squeezed } from './unpack';

export interface BoneInfo { name: string; parent: number; p: number[]; head: number[]; tail: number[]; axes: number[] }
/** 骨の角度から補正シェイプの効き具合を求める式。bones は [骨, 軸, 全開の角度(度)] */
export interface Corrective { morph: string; bones: [number, number, number][]; power: number; fall?: number; rise?: number; product?: boolean }
export interface SkeletonFile {
  bones: BoneInfo[]; morphs: string[]; correctives: Corrective[];
  lid: { axis: number[]; up: number; lo: number }; soles: { f: number[][]; h: number[][] };
  eye: { c: number[]; r: number; axis: number[]; up: number[]; side: number[]; limbus: number }; mouth: number[];
}
type Arr = Float32Array | Uint32Array | Uint16Array | Uint8Array | Int16Array;
/** step があれば、整数で入っている（軽量版）。値 = 整数 × step + from */
type Entry = [type: string, size: number, count: number, offset: number, step?: number, from?: number[]];
const TYPES = { f4: Float32Array, u4: Uint32Array, u2: Uint16Array, u1: Uint8Array, i2: Int16Array } as const;

/** 目次つきのひとまとまりのファイル（tools/build_assets.py の Pack） */
export class Pack<M> {
  constructor(readonly meta: M & { arrays: Record<string, Entry> }, readonly data: ArrayBuffer) {}
  get<T extends Arr = Float32Array>(name: string): T {
    const e = this.meta.arrays[name];
    if (!e) throw new Error(`${name} is missing from the assets. Run npm run assets`);
    const [type, size, count, at, step, from] = e, a = new TYPES[type as keyof typeof TYPES](this.data, at, size * count);
    return (step ? Float32Array.from(a, (v, i) => v * step + from![i % size]) : a) as T;
  }
  has(name: string): boolean { return name in this.meta.arrays; }
}
export interface MeshMeta { morphs: string[]; /** 軽量版には無い */ morphScale?: number; kinds: Record<string, number> }
export interface FurMeta { count: number; first: number; clumps: number; geoWords: number; colWords: number; maxLength: number; maxWidth: number; maxHigh: number; sink: number }
/** 復号済みの毛。Worker で GPU が読む順にまとめ、ファイル順の大きな配列は残さない。 */
export interface FurData { meta: FurMeta; geo: Uint32Array; col: Uint32Array; clump: Uint32Array }
export type TextureName = 'coat0' | 'coat1' | 'coat2' | 'surface' | 'mask' | 'skin' | 'normal' | 'iris';
const TEXTURES: Record<TextureName, ColorSpace> = {
  coat0: NoColorSpace, coat1: NoColorSpace, coat2: NoColorSpace, surface: NoColorSpace, mask: NoColorSpace, skin: SRGBColorSpace, normal: NoColorSpace, iris: NoColorSpace,
};

/** 絵画調と写実で共有する体と模様。 */
export interface BodyAssets {
  skeleton: SkeletonFile;
  mesh: Pack<MeshMeta>;
  palette: Palette;
  iris: RGB[];
  textures: Record<'coat1' | 'coat2', Texture>;
}
export interface CatAssets extends BodyAssets {
  kit: Kit;
  /** 毛 1 本ずつの素材。WebGPU の無い環境では使わないので読まない。絵画調で始めたときは、写実に替えたときに loadFur で足す。軽量版には無い */
  fur: FurData | null;
  /** normal は、軽量版には無い */
  textures: Record<Exclude<TextureName, 'normal'>, Texture> & { normal?: Texture };
}
/** 素材の組。full = 写実が使う全部、bald = 毛 1 本ずつの分を除いた全部、lite = 軽量版（約 0.6 MB。tools/lite.ts と lite_textures.py） */
export type Kit = 'full' | 'bald' | 'lite';

const bodies = new Map<string, Promise<BodyAssets>>();
export function loadBody(base: string, onProgress?: (ratio: number) => void): Promise<BodyAssets> {
  let p = bodies.get(base);
  if (!p) {
    p = readBody(base, false, onProgress);
    bodies.set(base, p);
    p.catch(() => bodies.delete(base));
  }
  return p;
}

const cache = new Map<string, Promise<CatAssets>>();
export function loadAssets(base: string, onProgress?: (ratio: number) => void, kit: Kit = 'full'): Promise<CatAssets> {
  const key = base + (kit === 'lite' ? ' lite' : ' real');
  let p = cache.get(key);
  if (!p) {
    p = read(base, kit, onProgress);
    cache.set(key, p);
    p.catch(() => cache.delete(key));
  }
  // 中・低で作った体を再利用し、高・撮影用で足りない毛だけを足す。
  return kit === 'full' ? p.then(async (assets) => {
    if (assets.kit === 'bald') await loadFur(base, assets);
    return assets;
  }) : p;
}

/** 進み具合をまとめて数えながら読む口。猫の素材と、絵画調の素材（CatPaint.ts）が使う */
export function reader(base: string, onProgress?: (ratio: number) => void) {
  let done = 0, total = 0;
  const fetchBuffer = async (name: string): Promise<ArrayBuffer> => {
    const r = await fetch(base + name);
    if (!r.ok || !r.body) throw new Error(`Could not load ${name} (${r.status})`);
    const size = Number(r.headers.get('content-length') ?? 0), chunks: Uint8Array[] = [];
    total += size;
    let n = 0;
    for (const reader = r.body.getReader(); ; ) {
      const { done: end, value } = await reader.read();
      if (end) break;
      chunks.push(value);
      n += value.length;
      done += value.length;
      onProgress?.(Math.min(0.99, done / Math.max(total, done)));
    }
    const out = new Uint8Array(n);
    let at = 0;
    for (const c of chunks) { out.set(c, at); at += c.length; }
    return out.buffer;
  };
  const json = async <T>(name: string) => JSON.parse(new TextDecoder().decode(await fetchBuffer(name))) as T;
  const pack = async <M>(name: string) => {
    const [meta, data] = await Promise.all([json<M & Squeezed & { arrays: Record<string, Entry> }>(`${name}.json`), fetchBuffer(`${name}.bin`)]);
    return new Pack<M>(meta, await unpack(data, meta));
  };
  const image = async <K extends string>(name: K, colorSpace: ColorSpace, wrapS: Wrapping = ClampToEdgeWrapping) => {
    const bitmap = await createImageBitmap(new Blob([await fetchBuffer(`${name}.avif`)], { type: 'image/avif' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const t = new Texture(bitmap);
    t.name = name;
    t.colorSpace = colorSpace;
    t.flipY = false;
    t.wrapS = wrapS;
    // 毛色の合成にしか使わない原画は等倍か拡大で読む。縮小画像は合成結果にだけ必要。
    const source = /^(?:lite_)?coat[012]$|^paint_(?:color|tone|mask)$/.test(name);
    t.generateMipmaps = !source;
    t.minFilter = source ? LinearFilter : LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.anisotropy = source ? 1 : 8;
    t.needsUpdate = true;
    return [name, t] as const;
  };
  return { json, pack, image };
}

/** 毛の素材を裏で元に戻す。中身は照合してあり、違っていれば失敗になる。生え方の計算に、体の形（mesh）を使う */
function grow(fur: Pack<FurMeta>, mesh: Pack<MeshMeta>): Promise<FurData> {
  return new Promise((done, fail) => {
    const worker = new Worker(new URL('./furWorker.ts', import.meta.url), { type: 'module' }), end = (f: () => void) => { worker.terminate(); f(); };
    worker.onmessage = ({ data }: MessageEvent<FurData>) => end(() => done(data));
    worker.onerror = (e) => end(() => fail(new Error(e.message || 'Could not unpack the fur')));
    const pos = mesh.get('body.pos').slice(), tri = mesh.get<Uint32Array>('body.tri').slice();
    worker.postMessage({ meta: fur.meta, bytes: new Uint8Array(fur.data), surface: { pos, tri } }, [fur.data, pos.buffer, tri.buffer]);
  });
}

/** 複数の猫が同時に「高」に切り替わっても、復元する Worker は 1 つ。失敗したら次回は再試行する。 */
const growing = new WeakMap<CatAssets, Promise<FurData | null>>();
export function loadFur(base: string, assets: CatAssets): Promise<FurData | null> {
  if (assets.fur) return Promise.resolve(assets.fur);
  let p = growing.get(assets);
  if (!p) {
    p = reader(base).pack<FurMeta>('fur').then((fur) => grow(fur, assets.mesh))
      .then((fur) => assets.fur = fur)
      .catch((e: unknown) => { console.error(e); return null; })
      .finally(() => growing.delete(assets));
    growing.set(assets, p);
  }
  return p;
}

async function readBody(base: string, lite: boolean, onProgress?: (ratio: number) => void): Promise<BodyAssets> {
  const { json, pack, image } = reader(base, onProgress), prefix = lite ? 'lite_' : '';
  const [skeleton, mesh, { iris, ...palette }, [, coat1], [, coat2]] = await Promise.all([
    json<SkeletonFile>('skeleton.json'), pack<MeshMeta>(lite ? 'lite' : 'mesh'), json<Palette & { iris: RGB[] }>('coat.json'),
    image(prefix + 'coat1', TEXTURES.coat1), image(prefix + 'coat2', TEXTURES.coat2),
  ]);
  return { skeleton, mesh, palette, iris, textures: { coat1, coat2 } };
}

async function read(base: string, kit: Kit, onProgress?: (ratio: number) => void): Promise<CatAssets> {
  const lite = kit === 'lite', progress = [0, 0], tell = (i: number) => (r: number) => {
    progress[i] = r;
    onProgress?.((progress[0] + progress[1]) / 2);
  };
  const { pack, image } = reader(base, tell(1)), body = lite ? readBody(base, true, tell(0)) : loadBody(base, tell(0));
  const names = (Object.keys(TEXTURES) as TextureName[]).filter((k) => k !== 'coat1' && k !== 'coat2' && (!lite || k !== 'normal'));
  // 毛が戻せなくても、毛の層で描ける
  const hairs = kit === 'full' ? Promise.all([pack<FurMeta>('fur'), body]).then(([fur, a]) => grow(fur, a.mesh)).catch((e: unknown) => { console.error(e); return null; }) : null;
  const [a, fur, ...images] = await Promise.all([body, hairs, ...names.map((k) => image(lite ? `lite_${k}` : k, TEXTURES[k], k === 'iris' ? RepeatWrapping : ClampToEdgeWrapping))]);
  onProgress?.(1);
  return { ...a, kit, fur, textures: { ...a.textures, ...Object.fromEntries(images.map(([, t], i) => [names[i], t])) } as CatAssets['textures'] };
}
