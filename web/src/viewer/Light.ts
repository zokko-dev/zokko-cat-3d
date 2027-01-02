/** 光。時間帯と光の向きから、環境（面光源と空の計算）・主光・逆光・露出をまとめて決める。 */
import * as THREE from 'three/webgpu';
import type { RGB } from '../cat/CatConfig';
import { RAD } from '../cat/CatMath';
import { T, type N } from '../cat/tsl';
import type { Quality } from '../cat/types';

const { Fn, If, Loop, float, int, vec2, vec3, uniform, texture, textureLoad, interleavedGradientNoise, vogelDiskSample, screenCoordinate, shadow } = T;

export type TimeId = 'studio' | 'morning' | 'noon' | 'evening' | 'night';
export type RigId = 'soft' | 'side' | 'back' | 'flat' | 'sun';

/** up/side は空と壁の明るさ、key/rim は床に垂直な面での放射照度、shown は床の見えの明るさ */
interface Time { up: RGB; side: RGB; key: RGB; elevation: number; rim: RGB; lux: number; shown: number; window: boolean }
interface Rig { azimuth: number; elevation: number | null; soft: number; key: number; env: number; rim: number }

export const TIMES: Record<TimeId, Time> = {
  studio: { up: [0.62, 0.64, 0.66], side: [0.3, 0.304, 0.312], key: [5, 4.8, 4.5], elevation: 46, rim: [2.4, 2.45, 2.6], lux: 900, shown: 1.12, window: false },
  morning: { up: [0.42, 0.5, 0.62], side: [0.34, 0.37, 0.43], key: [6.4, 5.1, 3.6], elevation: 25, rim: [1.4, 1.6, 2], lux: 2500, shown: 1.2, window: true },
  noon: { up: [0.6, 0.76, 1.02], side: [0.44, 0.5, 0.58], key: [8, 7.6, 6.8], elevation: 62, rim: [1.4, 1.6, 2], lux: 12000, shown: 1.5, window: true },
  evening: { up: [0.23, 0.225, 0.25], side: [0.33, 0.255, 0.2], key: [6.2, 3.9, 2], elevation: 15, rim: [1.1, 1.1, 1.3], lux: 280, shown: 0.7, window: true },
  night: { up: [0.02, 0.027, 0.046], side: [0.02, 0.023, 0.034], key: [0.24, 0.29, 0.39], elevation: 40, rim: [0.34, 0.24, 0.14], lux: 4, shown: 0.32, window: true },
};
export const RIGS: Record<RigId, Rig> = {
  soft: { azimuth: 42, elevation: null, soft: 5, key: 1, env: 1, rim: 1 },
  side: { azimuth: 96, elevation: 26, soft: 4, key: 1.25, env: 0.65, rim: 0.7 },
  back: { azimuth: 158, elevation: 30, soft: 3.5, key: 1.35, env: 0.6, rim: 1.1 },
  flat: { azimuth: 42, elevation: 60, soft: 14, key: 0.28, env: 1.3, rim: 0.3 },
  sun: { azimuth: 55, elevation: null, soft: 0.8, key: 1.5, env: 0.8, rim: 0.4 },
};
const SHADOW: Record<Quality, { size: number; search: number; taps: number; rim: boolean }> = {
  ultra: { size: 4096, search: 16, taps: 40, rim: true },
  high: { size: 3072, search: 10, taps: 22, rim: true },
  medium: { size: 2048, search: 6, taps: 12, rim: false },
  low: { size: 1024, search: 4, taps: 6, rim: false },
};
/** 床の拡散反射率 */
const ALBEDO = 0.58;
/** 影を描く範囲（一辺）と奥行き。m */
const SPAN = 6.4, DEPTH = 14;
const W = 1024, H = 512;
/** 主光のうち、環境側の面光源として配る割合。目と鼻に映り込む窓になる */
const PANEL = 0.24;

export class Light {
  readonly key = new THREE.DirectionalLight(0xffffff, 1);
  readonly rim = new THREE.DirectionalLight(0xffffff, 1);
  readonly keyShadow: N;
  /** 床の放射輝度の内訳（反射率を掛けた後）。床の材質が影と組み合わせる */
  readonly floorEnv = uniform(new THREE.Color());
  readonly floorKey = uniform(new THREE.Color());
  readonly floorRim = uniform(new THREE.Color());
  /** 影のない床の色。背景にも使う */
  readonly floorColor = new THREE.Color();
  lux = 900;
  exposure = 1;
  /** 絵画調の階調（StagePaint.ts の flat）で、床が同じ明るさに見える露出 */
  paintExposure = 1;
  /** 同じく、床の見えの明るさ（リニア）と、それより暗い所を締める強さ。写実の階調は暗い時間ほど暗部が締まるので、それにならう */
  paintFloor = 0.5;
  paintDepth = 0;

  private readonly pixels = new Uint16Array(W * H * 4);
  private readonly sky = new THREE.DataTexture(this.pixels, W, H, THREE.RGBAFormat, THREE.HalfFloatType, THREE.EquirectangularReflectionMapping);
  private readonly tan = uniform(0.09);
  private readonly search = uniform(10, 'int');
  private readonly taps = uniform(22, 'int');
  private readonly toKey = new THREE.Vector3();
  private readonly toRim = new THREE.Vector3();
  private readonly at = new THREE.Vector3();

  constructor(private readonly scene: THREE.Scene) {
    this.sky.magFilter = this.sky.minFilter = THREE.LinearFilter;
    this.sky.wrapS = THREE.RepeatWrapping;
    scene.environment = this.sky;
    for (const [light, bias] of [[this.key, 0.003], [this.rim, 0.006]] as const) {
      light.castShadow = true;
      light.shadow.normalBias = bias;
      const c = light.shadow.camera;
      c.left = c.bottom = -SPAN / 2;
      c.right = c.top = SPAN / 2;
      c.near = 0;
      c.far = DEPTH;
      scene.add(light, light.target);
    }
    this.key.shadow.bias = -0.0015 / DEPTH;
    this.rim.shadow.bias = -0.003 / DEPTH;
    this.rim.shadow.radius = 5;
    this.key.name = 'key';
    this.rim.name = 'rim';
    (this.key.shadow as N).filterNode = this.softFilter();
    this.keyShadow = shadow(this.key);
    (this.key.shadow as N).shadowNode = this.keyShadow;
    this.setQuality('high');
  }

  setQuality(q: Quality): void {
    const s = SHADOW[q];
    this.key.shadow.mapSize.setScalar(s.size);
    this.rim.shadow.mapSize.setScalar(s.size / 2);
    this.rim.shadow.intensity = s.rim ? 1 : 0;
    this.rim.shadow.autoUpdate = s.rim;
    this.search.value = s.search;
    this.taps.value = s.taps;
  }

  private lastSky?: { time: TimeId; rig: RigId; turn: number };
  /** 明るさだけの変更は露出と照度に反映し、環境の絵と反射用の畳み込みは使い回す。 */
  set(time: TimeId, rig: RigId, turn: number, brightness: number): void {
    const t = TIMES[time], last = this.lastSky;
    if (!last || last.time !== time || last.rig !== rig || last.turn !== turn) {
      this.illuminate(t, RIGS[rig], turn);
      this.lastSky = { time, rig, turn };
    }
    const y = this.floorColor.r * 0.2126 + this.floorColor.g * 0.7152 + this.floorColor.b * 0.0722;
    this.exposure = (t.shown / y) * brightness;
    this.paintFloor = 0.53 * t.shown ** 0.72 * brightness;
    this.paintDepth = 0.46 * (1 - THREE.MathUtils.smoothstep(t.shown, 0.3, 1));
    this.paintExposure = this.paintFloor / y;
    this.lux = t.lux * brightness;
  }

  private illuminate(t: Time, r: Rig, turn: number): void {
    const az = (r.azimuth + turn) * RAD, el = (r.elevation ?? t.elevation) * RAD;
    this.toKey.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    const back = az + Math.PI * 0.86, up = 38 * RAD;
    this.toRim.set(Math.sin(back) * Math.cos(up), Math.sin(up), Math.cos(back) * Math.cos(up));
    const key = t.key.map((v) => v * r.key), rim = t.rim.map((v) => v * r.rim);
    this.tan.value = Math.tan(r.soft * RAD);

    const env = this.paint(t, r.env, key, this.toKey, r.soft, this.toRim, rim);
    this.sky.needsUpdate = true;
    // 画素だけが変わった時も PMREM を作り直させる
    (this.sky as N).pmremVersion = ((this.sky as N).pmremVersion ?? 0) + 1;

    this.apply(this.key, key, 1 - PANEL);
    this.apply(this.rim, rim, 1);
    const k = ALBEDO / Math.PI;
    this.floorEnv.value.setRGB(env[0] * k, env[1] * k, env[2] * k);
    this.floorKey.value.copy(this.key.color).multiplyScalar(this.key.intensity * k * this.toKey.y);
    this.floorRim.value.copy(this.rim.color).multiplyScalar(this.rim.intensity * k * this.toRim.y);
    this.floorColor.copy(this.floorEnv.value).add(this.floorKey.value).add(this.floorRim.value);
  }

  private apply(light: THREE.DirectionalLight, c: number[], share: number): void {
    const m = Math.max(...c, 1e-6);
    light.color.setRGB(c[0] / m, c[1] / m, c[2] / m);
    light.intensity = m * share;
  }

  /** 影の範囲を猫に付ける。影の地図の画素に合わせて動かし、歩いても縁がちらつかないようにする */
  follow(p: THREE.Vector3): void {
    for (const [light, dir] of [[this.key, this.toKey], [this.rim, this.toRim]] as const) {
      const step = (SPAN / light.shadow.mapSize.x) * 8;
      this.at.set(Math.round(p.x / step) * step, 0, Math.round(p.z / step) * step);
      light.target.position.copy(this.at);
      light.position.copy(this.at).addScaledVector(dir, DEPTH / 2);
      light.target.updateMatrixWorld();
      light.updateMatrixWorld();
    }
  }

  dispose(): void {
    this.sky.dispose();
    this.key.dispose();
    this.rim.dispose();
    this.scene.environment = null;
  }

  /**
   * 環境を正距円筒図に描き、床が上から受ける放射照度を返す。
   * 下半分は、光を受けた床の照り返し。
   */
  private paint(t: Time, gain: number, key: number[], kd: THREE.Vector3, soft: number, rd: THREE.Vector3, rim: number[]): RGB {
    // 主光の面光源。角の丸い四角で、窓のときは桟が入る
    const half = Math.max(0.2, Math.tan(soft * RAD) * 2.2);
    const solid = 4 * half * half * 0.92;
    const panel = (d: THREE.Vector3) => {
      const right = new THREE.Vector3(d.z, 0, -d.x).normalize();
      return { d, right, up: new THREE.Vector3().crossVectors(d, right) };
    };
    const main = panel(kd), edge = panel(rd);
    const fill = panel(new THREE.Vector3(-kd.x, 0.28, -kd.z).normalize());
    // 主光の反対側の小さな面。どちらを向いても、両方の目に光が入る
    const wink = panel(new THREE.Vector3(kd.z, 0, -kd.x).normalize().multiplyScalar(-0.86).addScaledVector(kd, 0.12).setY(0.5).normalize());
    const cover = (p: ReturnType<typeof panel>, x: number, y: number, z: number, hw: number, hh: number, blur: number, bars: boolean): number => {
      const f = x * p.d.x + y * p.d.y + z * p.d.z;
      if (f <= 0.05) return 0;
      const u = (x * p.right.x + y * p.right.y + z * p.right.z) / f, v = (x * p.up.x + y * p.up.y + z * p.up.z) / f;
      const qx = Math.abs(u) - hw * 0.85, qy = Math.abs(v) - hh * 0.85;
      const s = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - hw * 0.15;
      if (s >= blur) return 0;
      if (bars && (Math.abs(u) < hw * 0.045 || Math.abs(v - hh * 0.1) < hh * 0.045)) return 0.15;
      return s <= 0 ? 1 : 1 - s / blur;
    };
    const sum = [0, 0, 0], tmp = [0, 0, 0];
    const put = (i: number, c: number[]) => {
      for (let k = 0; k < 3; k++) this.pixels[i + k] = THREE.DataUtils.toHalfFloat(Math.min(c[k], 6e4));
      this.pixels[i + 3] = 15360;
    };
    const dA = ((Math.PI / H) * 2 * Math.PI) / W;
    const lon = Array.from({ length: W }, (_, i) => ((i + 0.5) / W - 0.5) * 2 * Math.PI), east = lon.map(Math.cos), south = lon.map(Math.sin);
    for (let j = H / 2; j < H; j++) {
      const lat = ((j + 0.5) / H - 0.5) * Math.PI, y = Math.sin(lat), c = Math.cos(lat);
      const m = Math.min(1, y * 1.5), blend = m * m * (3 - 2 * m);
      for (let i = 0; i < W; i++) {
        const x = east[i] * c, z = south[i] * c;
        const a = cover(main, x, y, z, half, half * 1.15, 0.02, t.window), b = cover(edge, x, y, z, 0.12, 0.7, 0.05, false), f = cover(fill, x, y, z, 0.9, 0.7, 0.5, false), w = cover(wink, x, y, z, 0.13, 0.17, 0.02, false);
        for (let k = 0; k < 3; k++) {
          const base = (t.side[k] + (t.up[k] - t.side[k]) * blend) * gain;
          tmp[k] = base * (1 + 0.45 * f) + (a * key[k] * PANEL) / solid + b * rim[k] * 0.9 + w * key[k] * 0.8;
          sum[k] += tmp[k] * y * c * dA;
        }
        put((j * W + i) * 4, tmp);
      }
    }
    // 照り返し。水平線の近くだけ壁の色へなだらかにつなぐ
    const bounce = [0, 1, 2].map((k) => (ALBEDO / Math.PI) * (sum[k] + key[k] * (1 - PANEL) * kd.y + rim[k] * rd.y));
    for (let j = 0; j < H / 2; j++) {
      const y = -Math.sin(((j + 0.5) / H - 0.5) * Math.PI), h = Math.min(1, y * 1.5);
      for (let k = 0; k < 3; k++) tmp[k] = t.side[k] * gain * (1 - h) + bounce[k] * h;
      // 1 行は同じ色。先頭の画素を行の終わりまで写す
      const row = j * W * 4;
      put(row, tmp);
      for (let n = 4; n < W * 4; n *= 2) this.pixels.copyWithin(row + n, row, row + Math.min(n, W * 4 - n));
    }
    return sum as unknown as RGB;
  }

  /** 面光源の影。遮る物までの距離からぼけの幅を決める (PCSS)。userData.softShadow = false の材質は 5 標本、'even' は決まった幅のむらのない影（絵画調の猫） */
  private softFilter(): N {
    return Fn(({ depthTexture, shadowCoord, shadow: s }: N, builder: N) => {
      const size = T.reference('mapSize', 'vec2', s).setGroup(T.renderGroup);
      const phi = interleavedGradientNoise(screenCoordinate.xy).mul(Math.PI * 2);
      const lit = (uv: N, z: N) => texture(depthTexture, uv).compare(z);
      const here = shadowCoord.xyz.toVar();
      if (builder.material.userData.softShadow === 'even') {
        // 画素ごとに標本を回すと、平らな塗りの上では点々に見える。並びを決めておけば、縁はなめらかな帯になる
        const sum = float(0).toVar();
        for (let i = 0; i < 20; i++) sum.addAssign(lit(here.xy.add(vogelDiskSample(i, 20, float(0.6)).mul(0.011 / SPAN)), here.z));
        return sum.div(20);
      }
      if (builder.material.userData.softShadow === false || !builder.renderer.backend.isWebGPUBackend) {
        const r = float(3).div(size.x), sum = float(0).toVar();
        for (let i = 0; i < 5; i++) sum.addAssign(lit(here.xy.add(vogelDiskSample(i, 5, phi).mul(r)), here.z));
        return sum.div(5);
      }
      const reach = this.tan.mul(0.55 / SPAN).max(float(2).div(size.x)).toVar();
      const depth = float(0).toVar(), count = float(0).toVar();
      Loop({ start: int(0), end: this.search, type: 'int' }, ({ i }: N) => {
        const uv = here.xy.add(vogelDiskSample(i, this.search, phi).mul(reach));
        const d = textureLoad(depthTexture, uv.mul(size).clamp(vec2(0), size.sub(1)).toIVec2()).x;
        // 傾いた面が自分を遮らないよう、離れて読むほど余裕を持たせる
        If(d.lessThan(here.z.sub(uv.sub(here.xy).length().mul((SPAN / DEPTH) * 0.6))), () => {
          depth.addAssign(d);
          count.addAssign(1);
        });
      });
      const out = float(1).toVar();
      If(count.greaterThan(0), () => {
        const gap = here.z.sub(depth.div(count)).mul(DEPTH);
        const wide = gap.mul(this.tan).clamp(0, 0.4).div(SPAN).max(float(1.2).div(size.x)).toVar();
        const sum = float(0).toVar();
        Loop({ start: int(0), end: this.taps, type: 'int' }, ({ i }: N) => {
          const o = vogelDiskSample(i, this.taps, phi).mul(wide);
          sum.addAssign(lit(here.xy.add(o), here.z.sub(o.length().mul((SPAN / DEPTH) * 0.6))));
        });
        out.assign(sum.div(float(this.taps)));
      });
      // 影の範囲の端は、なだらかに消す
      const rim = here.xy.sub(0.5).abs().mul(2);
      return T.mix(out, float(1), T.smoothstep(0.85, 1, T.max(rim.x, rim.y)));
    });
  }
}

/** 階調。AgX のなだらかな白飛びのまま、眠くならないように締めて色を少し戻す */
export const film: N = Fn(([color, exposure]: N[]) => {
  const c = T.agxToneMapping(color, exposure).pow(1.32).mul(1.06).toVar();
  return T.mix(vec3(T.luminance(c)), c, float(1.1)).clamp(0, 1);
});

/** 床の放射輝度。影が落ちるのは主光だけ。逆光は大きな面とみなし、環境と同じ陰り方にする。接するほど近い所は、主光の面も体に隠れる */
export const floorRadiance = (l: Light, ao: N): N => vec3(l.floorEnv).add(l.floorRim).mul(ao.pow(1.35)).add(vec3(l.floorKey).mul(l.keyShadow).mul(ao.pow(0.75)));
