/** 見た目の設定: 毛色の表、目の色、画質の段階。値だけを置き、計算はほかのファイルでする。 */
import type { CatLook, CoatId, Quality } from './types';

export type RGB = readonly [number, number, number];
/** scripts/coat.py の C と同じ名前の色（リニア） */
export type Palette = Record<'root' | 'body' | 'black' | 'tip' | 'tan' | 'ochre' | 'pale' | 'rust' | 'w_root' | 'w', RGB>;

const srgb = (r: number, g: number, b: number): RGB => [r, g, b].map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) as unknown as RGB;

const BLACK: Partial<Palette> = {
  root: srgb(66, 60, 57), body: srgb(33, 28, 26), black: srgb(23, 20, 19), tip: srgb(20, 17, 16),
  tan: srgb(46, 37, 32), ochre: srgb(48, 37, 30), pale: srgb(54, 46, 41), rust: srgb(56, 38, 29),
};
const ORANGE: Partial<Palette> = {
  root: srgb(208, 176, 144), body: srgb(186, 110, 58), black: srgb(150, 72, 30), tip: srgb(146, 74, 36),
  tan: srgb(224, 162, 98), ochre: srgb(216, 140, 74), pale: srgb(240, 208, 168), rust: srgb(190, 98, 46),
};

export interface Coat {
  ja: string;
  /** 省いた色は素材（coat.json）の茶トラ白の値 */
  base: Partial<Palette>;
  /** 三毛の茶の斑に使う色 */
  second?: Partial<Palette>;
  /** 白の出どころの重み: キジ白の白 / ハチワレ / 三毛の地 / 全身 */
  white: readonly [kiji: number, hachi: number, patch: number, all: number];
  /** 縞の濃さの倍率。0 で縞なし */
  stripe: number;
  /** 鼻・肉球の色にかける色 */
  skin: RGB;
  furLength?: number;
  furDensity?: number;
}

const PINK: RGB = [1, 1, 1], DARK: RGB = [0.05, 0.05, 0.055], BRICK: RGB = [0.8, 0.66, 0.62];
export const COATS: Record<CoatId, Coat> = {
  kijishiro: { ja: 'キジ白', base: {}, white: [1, 0, 0, 0], stripe: 1, skin: PINK },
  kijitora: { ja: 'キジトラ', base: {}, white: [0, 0, 0, 0], stripe: 1, skin: BRICK },
  black: { ja: '黒', base: BLACK, white: [0, 0, 0, 0], stripe: 0.55, skin: DARK },
  white: { ja: '白', base: {}, white: [0, 0, 0, 1], stripe: 0, skin: [1.12, 1.04, 1.02] },
  chatora: { ja: '茶トラ', base: ORANGE, white: [0, 0, 0, 0], stripe: 1, skin: [1.1, 0.98, 0.94] },
  mike: { ja: '三毛', base: BLACK, second: ORANGE, white: [0, 0, 1, 0], stripe: 0.9, skin: PINK },
  hachiware: { ja: 'ハチワレ', base: BLACK, white: [0, 1, 0, 0], stripe: 0.3, skin: [0.9, 0.84, 0.84] },
  mainecoon: { ja: 'メインクーン', base: {}, white: [0.0, 0, 0, 0], stripe: 0.92, skin: BRICK, furLength: 3.8, furDensity: 1 },
};

/** 虹彩の色: 瞳孔のまわり → 中ほど → 外周。null は素材の絵の色 */
export const EYES: Record<CatLook['eye'], { ja: string; ramp: readonly [RGB, RGB, RGB] | null }> = {
  amber: { ja: '琥珀', ramp: null },
  green: { ja: '緑', ramp: [srgb(190, 182, 111), srgb(155, 166, 106), srgb(95, 119, 82)] },
  copper: { ja: '銅', ramp: [srgb(206, 138, 58), srgb(184, 98, 34), srgb(128, 60, 22)] },
  blue: { ja: '青', ramp: [srgb(170, 200, 214), srgb(112, 160, 198), srgb(58, 98, 146)] },
  yellow: { ja: '黄', ramp: [srgb(198, 180, 113), srgb(187, 164, 93), srgb(135, 119, 71)] },
};

/** 素材の「長毛での伸びやすさ」1 にあたる倍率（tools/coats.py の LONG と同じ値）。1 を超える所（えり巻き・頬）は、胴より長く、外へ立つ */
export const LONG = 2.6;

/** 毛を長くすると、毛並みの厚みは長さのこの乗で増える（長い毛ほど寝る） */
export const RISE = 0.72;

/** 脚と耳の赤茶の効き。毛どうしの散乱を式で近似しているぶん赤が濃く出るので、Blender の見本に合わせて引く */
export const RUST = 0.62;

/** 絵画調の絵の具（sRGB 0-255）。陰 → 中 → 明 → 毛先。kiji は scripts/63_paint.py の PAL と同じ値 */
export type Paint = Record<'ground' | 'pale' | 'rust' | 'dark' | 'white', readonly [RGB, RGB, RGB, RGB]>;
const WHITE: Paint['white'] = [[184, 176, 191], [217, 209, 206], [237, 231, 221], [253, 249, 241]];
export const PAINTS = {
  kiji: {
    ground: [[78, 61, 57], [113, 89, 71], [144, 116, 91], [184, 155, 124]], pale: [[113, 94, 86], [150, 128, 105], [180, 160, 134], [214, 198, 174]],
    rust: [[88, 60, 53], [124, 85, 65], [154, 111, 83], [188, 147, 113]], dark: [[34, 27, 33], [47, 36, 38], [65, 49, 47], [94, 73, 65]], white: WHITE,
  },
  black: {
    ground: [[27, 24, 34], [38, 34, 43], [52, 46, 54], [82, 73, 78]], pale: [[34, 30, 40], [48, 42, 50], [64, 56, 62], [94, 83, 86]],
    rust: [[34, 28, 36], [49, 40, 46], [65, 52, 54], [94, 77, 74]], dark: [[20, 18, 27], [29, 26, 35], [40, 36, 43], [64, 57, 63]], white: WHITE,
  },
  orange: {
    ground: [[164, 94, 66], [206, 134, 80], [230, 166, 106], [247, 203, 150]], pale: [[192, 142, 114], [232, 190, 148], [246, 219, 183], [253, 238, 214]],
    rust: [[158, 86, 62], [198, 118, 74], [220, 146, 94], [239, 182, 132]], dark: [[122, 58, 46], [164, 82, 50], [190, 106, 64], [214, 140, 94]], white: WHITE,
  },
} as const satisfies Record<string, Paint>;
/** 毛色ごとの絵の具。second は三毛の茶の斑。白の出どころと縞の濃さは COATS の値を使う */
export const PAINT_COATS: Record<CoatId, { base: keyof typeof PAINTS; second?: keyof typeof PAINTS }> = {
  kijishiro: { base: 'kiji' }, kijitora: { base: 'kiji' }, mainecoon: { base: 'kiji' }, white: { base: 'kiji' }, black: { base: 'black' }, hachiware: { base: 'black' }, chatora: { base: 'orange' }, mike: { base: 'black', second: 'orange' },
};
/** 絵画調での骨の大きさ。頭と目をわずかに大きくする（目とまぶたは中心が同じなので、まばたきはそのまま合う） */
export const PAINT_HEAD = 1.07, PAINT_EYE = 1.08;

export const DEFAULT_LOOK: CatLook = { style: 'real', coat: 'kijishiro', pattern: 1, furLength: 1, furDensity: 1, build: 0.5, kitten: 0, eye: 'amber', pupilBase: 0.45, pupil: null };
/** 瞳孔の開き 0-1。auto は、明るさと感情から決まる本物の開き */
export const dilate = (look: Pick<CatLook, 'pupilBase' | 'pupil'>, auto: number): number => look.pupil ?? look.pupilBase + (1 - look.pupilBase) * auto;

export interface Tier {
  /** 毛の描き方 */
  fur: 'strands' | 'shells' | 'baked';
  /** 動きと影を計算する毛の本数（足りなければ素材の本数まで）、画面に描く本数、1 本の区切りの数 */
  strands: number;
  drawn: number;
  segments: number;
  /** 1 本の毛の画面上の最小の幅 (px)。遠いときは本数を減らして、この幅を守る */
  minPixels: number;
  /** 毛の影の地図の一辺。0 = なし */
  shadow: number;
  shells: number;
}
export const TIERS: Record<Quality, Tier> = {
  ultra: { fur: 'strands', strands: 320000, drawn: 280000, segments: 4, minPixels: 0.55, shadow: 2048, shells: 0 },
  high: { fur: 'strands', strands: 200000, drawn: 200000, segments: 3, minPixels: 0.7, shadow: 1024, shells: 0 },
  medium: { fur: 'shells', strands: 0, drawn: 0, segments: 0, minPixels: 1, shadow: 0, shells: 18 },
  low: { fur: 'baked', strands: 0, drawn: 0, segments: 0, minPixels: 1, shadow: 0, shells: 0 },
};
export const ORDER: readonly Quality[] = ['ultra', 'high', 'medium', 'low'];
/** 距離による毛の本数の変化をまとめる。作業用の配列の大きさもこの単位にそろえる。 */
export function strandCount(wanted: number, available: number): number {
  return Math.min(Math.round(wanted / 2048) * 2048, available);
}
/** 画面上の猫の高さ (px) がこれを下回ったら、次の段階へ落とす。戻すときは 1.15 倍 */
export const LOD_PIXELS: readonly [high: number, medium: number, low: number] = [420, 190, 56];
