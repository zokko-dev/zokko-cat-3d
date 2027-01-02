/** 猫と画面の間の約束。長さは実寸 m、Y が上、猫は +Z を向く、+X が猫の左。 */
import type { Camera, DirectionalLight, Object3D, Scene, Skeleton } from 'three';
import type { WebGPURenderer } from 'three/webgpu';

export type Quality = 'ultra' | 'high' | 'medium' | 'low';
export type Emotion = 'calm' | 'happy' | 'curious' | 'alert' | 'irritated' | 'hunting' | 'startled' | 'sleepy';
export type CoatId = 'kijishiro' | 'kijitora' | 'black' | 'white' | 'chatora' | 'mike' | 'hachiware' | 'mainecoon';

/** 画風。real = 毛を 1 本ずつ描く写実、paint = 手で塗った絵のような絵画調、lite = 毛を絵に焼き込んだ軽量版 */
export type Style = 'real' | 'paint' | 'lite';

/** 毛色・模様・体格・毛の長さ・目の色は互いに独立して変えられる */
export interface CatLook {
  /** 初めて選んだ画風は、そこで素材を読む。読み終わるまでは前の画風のまま描く（待つには CatModel.prepare） */
  style: Style;
  coat: CoatId;
  /** 0-1。模様の濃さ */
  pattern: number;
  /** 1 = 短毛種の標準。3.8 で長毛 */
  furLength: number;
  furDensity: number;
  /** 0 = 細身, .5 = 標準, 1 = がっしり */
  build: number;
  /** 0 = 成猫, 1 = 子猫（頭と目が大きく、脚と尾が短い） */
  kitten: number;
  eye: 'amber' | 'green' | 'copper' | 'blue' | 'yellow';
  /** 黒目の大きさ 0-1。自動のとき、いちばん明るい所での瞳孔の開き。暗さと感情の分は、ここから 1 へ向けて開く。0 = 本物と同じで、日なたでは細い縦線 */
  pupilBase: number;
  /** 0-1 で固定。null = 明るさと感情から自動 */
  pupil: number | null;
}

/** 物理の刻み(120Hz)ごとに作る姿勢。並びは public/cat/skeleton.json の bones と同じ */
export interface Pose {
  /** 骨ごとに 親から見た 位置3 + 四元数4(xyzw) */
  local: Float32Array;
  /** cat 全体の位置3 + 四元数4 */
  root: Float32Array;
  /** モーフ名 → 重み。pupil_dilate, breathe, blink_fix_*, cor_*, … */
  morphs: Record<string, number>;
}

/** 写実のほかの画風（CatPaint.ts, CatLite.ts）が満たす形。骨・補正シェイプ・見た目の値は CatModel の物を使い、網目と材質だけを替える */
export interface Drawn {
  readonly style: Style;
  readonly group: Object3D;
  /** 子猫の目を大きくしてよいか（まぶたの広がりが無い網目では、しない） */
  readonly close: boolean;
  /** 頭と目の骨の大きさに掛ける倍率 */
  readonly headSize: number;
  readonly eyeSize: number;
  /** 主光を知らせる。陰影を主光で分ける画風だけが使う */
  setLight?(l: DirectionalLight | null): void;
  /** fat はふくらみ (m)、eyeGrow は子猫の目の足し分。repaint なら毛色を塗り直す */
  setLook(look: CatLook, furLength: number, fat: number, eyeGrow: number, repaint?: boolean): void;
  /** 描く網目を選ぶ。lod は距離だけで決めた段階、tier は描画品質の上限も入れた段階 */
  show(tier: number, lod: number): void;
  update(renderer: WebGPURenderer): void;
  /** すべての段階の材質を先に作っておく */
  compile(renderer: WebGPURenderer, scene: Scene): Promise<void>;
  stats(): { triangles: number; drawCalls: number };
  dispose(): void;
}

/** 描画側（CatModel.ts）が満たす形 */
export interface CatModelApi {
  readonly group: Object3D;
  readonly skeleton: Skeleton;
  readonly look: Readonly<CatLook>;
  /** 成猫を 1 とした、体全体の大きさと、そのうえでの頭の大きさ（子猫は体が小さく、頭が大きい） */
  readonly scale: number;
  readonly headSize: number;
  /** 姿勢か見た目が変わるたびに増える。一時停止中の再描画の判定に使う。 */
  readonly visualVersion: number;
  /** a→b を t(0-1) で補間した姿勢を骨へ書く。毎フレームのメモリ確保はしない */
  applyPose(a: Pose, b: Pose, t: number): void;
  setLook(look: Partial<CatLook>): void;
  /** その画風の素材と材質を用意し、描き始められたら返す。画面は止めない */
  prepare(style: Style, onProgress?: (ratio: number) => void): Promise<void>;
  setQuality(q: Quality): void | Promise<void>;
  /** 距離と画面の大きさで段階を選ぶ。見えないときは毛を止める */
  updateLod(camera: Camera, viewportHeight: number): void;
  /** 描かずに時間だけ進めるときは simulateOnly で毛の揺れだけを更新する */
  updateVisual(dt: number, time: number, simulateOnly?: boolean): void;
  /** 段階の切り替えを、待たずに終わらせる（撮影のため） */
  settle(): void;
  compile(): Promise<void>;
  stats(): { strands: number; triangles: number; lod: number; drawCalls: number };
  dispose(): void;
}

/** 地面と物。ビューワー(Stage.ts)が用意し、動きの側が問い合わせる。surface が 'dish' の所（器）は、またぐだけで足を置かない */
export interface Ground { y: number; nx: number; ny: number; nz: number; surface: string }
export interface World {
  /** (x,z) の真下で、fromY より下にある一番高い面 */
  ground(x: number, z: number, fromY: number, out: Ground): boolean;
  /** 体の球を押し戻す。position を書き換え、当たったら true */
  collide(position: { x: number; y: number; z: number }, radius: number): boolean;
  /** 飛び乗れる・爪をとげる・登れる場所と、ご飯・水の器、トイレ。器は x, z が中心、nx, nz が猫の立つ側。radius は柱と器の半径 */
  spots: ReadonlyArray<{ kind: 'perch' | 'scratch' | 'climb' | 'food' | 'water' | 'toilet'; x: number; y: number; z: number; nx: number; nz: number; height: number; radius?: number; /** 溜めないと届かない台。普通のジャンプでは狙わない */ charge?: boolean; /** 階段の一つ下の踏み面の高さ (m) */ stepFrom?: number }>;
  /** 目元の明るさ (lux)。瞳孔に使う */
  lux(x: number, y: number, z: number): number;
  /** 見ている人の目（カメラ）の位置。毎フレーム書き換わる。待機中にときどき目を合わせるのに使える */
  readonly viewer?: Readonly<{ x: number; y: number; z: number }>;
}

export interface CatInput {
  /** 世界座標の進みたい向きと強さ(0-1) */
  moveX: number; moveZ: number;
  run: boolean; stalk: boolean; jump: boolean;
}
/** 溜めている間の、跳ぶ先の印。climb は、前足が縁に掛かってよじ登る所。charge は溜まり具合 0-1 */
export interface CatAim {
  x: number; y: number; z: number;
  kind: 'leap' | 'climb';
  charge: number;
}
/** 1 回の動作の名前（Idle, Sit, Loaf, Sleep, Groom, …） */
export type ActionName = string;

/** ゲームから使う入口（Cat.ts） */
export interface CatApi {
  readonly model: CatModelApi;
  move(dirX: number, dirZ: number, speed: number): void;
  jump(targetX?: number, targetY?: number, targetZ?: number): boolean;
  /** 今いる場所の上空で逆さに構え、身をひねって四つ足で着地する */
  righting(): boolean;
  /** 衝突で受ける水平速度 (世界の X, Z、m/s)。勢いで高い縁を越え、下に着地できるときだけ true */
  push(vx: number, vz: number): boolean;
  /** 押している間（true）は体を沈めて溜め、離す（false）と、溜めた分だけ高く跳ぶ。0.18 秒より短ければ jump() と同じ。届かない高さでも、前足が縁に掛かればよじ登る。溜めている間の move() は、狙う向きだけを変える */
  charge(on: boolean): void;
  /** 溜めるのをやめて立つ */
  cancelCharge(): void;
  /** 溜めている間の、跳ぶ先。届く所が無ければ null */
  readonly aim: Readonly<CatAim> | null;
  sit(): void; loaf(): void; lie(): void; sleep(): void; stand(): void;
  /** 仰向けでくつろぐ。胸を撫でると目を細め、お腹を触ると前足で払う */
  bellyUp(): void; rubChest(): void; bellyRub(): void;
  meow(): void; purr(): void; hiss(): void; groom(): void; scratch(): void; stretch(): void;
  /** 前足で軽く叩く。後ろ足で立ち上がっている間は、続けて呼ぶほど手数が増える（1 発 → 3 発 → 7 発） */
  swat(): void;
  /** 片手の大きな猫パンチ。true で振りかぶったまま溜め、false で振り下ろす（2 発）。叩いている間にもう一度呼ぶと、同じ手で続ける */
  slap(on?: boolean): void;
  /** 大きな猫パンチの最中。この間の slap(true) は、同じ手の続きになる */
  readonly slapping: boolean;
  /** 近くの器まで歩いて行き、しゃがんで食べる・飲む。器が無ければ、その場で行う */
  eat(): void; drink(): void;
  /** 近くのトイレへ行き、掘って用を足し、向き直って砂をかける。無ければ、その場でしゃがむ */
  toilet(): void;
  /** 近くの柱へ行って、頬をこすりつける。柱が無ければ、尾を立てて震わせる */
  rub(): void;
  /** 後ろ足で立ち上がり、両方の前足を胸の前に上げる。stand() か move() で下りる */
  rear(): void;
  play(action: ActionName): boolean;
  lookAt(target: { x: number; y: number; z: number } | null): void;
  hear(x: number, y: number, z: number, loudness: number): void;
  setEmotion(e: Emotion): void;
  setCoat(c: CoatId): void;
  /** 尾の表情だけを感情と別に決める。null で感情に合わせる */
  setTail(e: Emotion | null): void;
  /** その場所へ置き直し、姿勢・速度・行動・乱数を始めの状態に戻す（撮影と再現のため）。yaw 0 で +Z を向く */
  place(x: number, y: number, z: number, yaw: number): void;
  /** 可変の dt を受け取り、内部で固定 120Hz に刻む */
  update(dt: number): void;
  /** デバッグ表示用。読み取り専用 */
  readonly debug: CatDebug;
}
export interface CatDebug {
  action: string; /** 流しているクリップ。歩いているときなどは空 */ clip: string; gait: string; speed: number; emotion: Emotion; pupil: number; phase: number;
  feet: ReadonlyArray<{ name: string; x: number; y: number; z: number; planted: boolean; tx: number; ty: number; tz: number; slip: number; load: number }>;
  timeScale: number; paused: boolean;
  /** 止めているときに 1/120 秒だけ進める */
  step(frames?: number): void;
}
