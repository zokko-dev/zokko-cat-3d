/** 絵画調のときの舞台。床・壁・置き物を、同じ形と同じ光のまま、少しだけ絵の具の塗りへ寄せる。初めて絵画調を選んだときに読み込む。 */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { PaintMaterial } from '../cat/CatPaint';
import type { Light } from './Light';
import type { Stage } from './Stage';
import { CARTON, POST } from './Solids';

// biome-ignore lint: TSL の型は組み合わせが深く、ここでは any で受ける
type N = any;
const { Fn, float, vec3, max, mix, smoothstep, positionWorld, positionGeometry, normalLocal, normalWorld, mx_noise_float } = TSL as unknown as Record<string, N>;

/** 階調を丸め始める明るさと、いちばん明るい所（リニア。sRGB で 197 と 237） */
const KNEE = 0.56, TOP = 0.85;
/** 床の見えの明るさと、それより暗い所を締める強さ（Light.ts が時間帯から決める） */
const floorTone = TSL.uniform(0.5) as N, depth = TSL.uniform(0) as N;
/** 境目から上を TOP へなめらかに近づける。1 - exp(-x) は x=0 で傾き 1 */
const knee = (c: N): N => mix(c, float(KNEE).add(c.sub(KNEE).max(0).div(TOP - KNEE).negate().exp().oneMinus().mul(TOP - KNEE)), TSL.step(float(KNEE) as never, c as never) as N);
/** 階調。塗った色をそのまま見せ、明るすぎる所だけを丸める（フィルム調の階調を通すと、色が薄くなる）。白い毛も TOP の手前で止まり、筆の跡が残る */
export const flat: N = Fn(([color, exposure]: N[]) => {
  const c = color.mul(exposure).toVar();
  c.mulAssign((TSL.luminance(c) as N).div(floorTone).clamp(1e-4, 1).pow(depth));
  // 色ごとに丸めると、夕方の白が黄色へ転ぶ。明るさだけを丸めたものと半分ずつ混ぜる
  const top = max(c.x, c.y, c.z).max(1e-4).toVar();
  return mix(knee(c), c.mul(knee(top).div(top)), 0.5).clamp(0, 1);
});

/** 筆の跡。向きのある細長いむらを、やわらかい段にまとめる。-1〜1 */
const strokes = (p: N): N => {
  const a = mx_noise_float(p), b = mx_noise_float(p.mul(vec3(2.1, 2.3, 2.7)).add(7));
  return smoothstep(-0.25, 0.25, a).mul(1.2).add(smoothstep(-0.15, 0.3, b).mul(0.8)).sub(1);
};

interface Skin { floor: THREE.Material; props: Map<string, THREE.Material>; wall: N }

export class StagePaint {
  private readonly skin: Skin;
  private readonly real: { floor: THREE.Material; props: THREE.Material[]; wall: N };
  private readonly meshes: THREE.Mesh[];

  constructor(private readonly stage: Stage) {
    this.meshes = stage.props.children as THREE.Mesh[];
    this.real = { floor: stage.floor.material as THREE.Material, props: this.meshes.map((m) => m.material as THREE.Material), wall: (stage.scene as N).backgroundNode };
    this.skin = { floor: this.floor(), props: this.props(), wall: this.wall(TSL.positionWorldDirection as N) };
  }

  /** 材質を先に作っておく。画面は止めない */
  async compile(renderer: THREE.WebGPURenderer): Promise<void> {
    const { stage } = this, camera = new THREE.PerspectiveCamera(40, 1.5, 0.05, 50), group = new THREE.Group();
    camera.position.set(0, 0.5, 2);
    camera.updateMatrixWorld();
    for (const [o, m] of [[stage.floor, this.skin.floor], ...this.meshes.map((o, i) => [o, this.paintOf(i)])] as [THREE.Mesh, THREE.Material][]) {
      const copy = new THREE.Mesh(o.geometry, m);
      copy.receiveShadow = true;
      copy.frustumCulled = false;
      group.add(copy);
    }
    await renderer.compileAsync(group, camera, stage.scene);
  }
  /** 時間帯に合わせて階調を決める */
  grade(light: Light): void {
    floorTone.value = light.paintFloor;
    depth.value = light.paintDepth;
  }
  private paintOf(i: number): THREE.Material { return this.skin.props.get(this.real.props[i].name)!; }

  set(on: boolean): void {
    const { stage, real, skin } = this;
    stage.floor.material = on ? skin.floor : real.floor;
    this.meshes.forEach((m, i) => (m.material = on ? this.paintOf(i) : real.props[i]));
    (stage.scene as N).backgroundNode = on ? skin.wall : real.wall;
  }

  /** 床。広い筆のむらを淡く残し、影は青紫へ寄せる */
  private floor(): THREE.Material {
    const { stage } = this, { light } = stage, m = new THREE.MeshBasicNodeMaterial(), p = positionWorld as N, ao = stage.floorShade(p).toVar();
    const wash = strokes(vec3(p.x.mul(1.7).add(p.z.mul(0.6)), p.z.mul(3.4).sub(p.x.mul(1.1)), 2)).mul(0.016).add(strokes(vec3(p.x.mul(6).add(p.z.mul(2.4)), p.z.mul(15).sub(p.x.mul(5)), 5)).mul(0.012)).add(1);
    const lit = smoothstep(0.12, 0.88, light.keyShadow), cool = mix(vec3(0.93, 0.92, 1.12), vec3(1), lit.mul(ao));
    const around = vec3(light.floorEnv).add(light.floorRim).mul(ao.pow(1.2)).mul(cool), sun = vec3(light.floorKey).mul(lit).mul(ao.pow(0.6));
    const far = smoothstep(1.2, 6, p.xz.sub(stage.center.xz).length());
    m.colorNode = mix(around.add(sun).mul(vec3(0.99, 1.005, 0.94)).mul(wash), this.horizon(), far);
    (m as N).receivedShadowPositionNode = p.sub(vec3(0, 0.0045, 0));
    return m;
  }
  /** 床の果てと壁の下の端の色 */
  private horizon(): N { return vec3(this.stage.back).mul(vec3(0.97, 1.0, 0.98)); }

  /** 壁。床の色から、上へ行くほど淡い空の色へ */
  private wall(dir: N): N {
    const y = dir.y, brush = strokes(vec3(dir.x.mul(2.2).add(y.mul(1.5)), y.mul(7).sub(dir.x), dir.z.mul(2.2))).mul(0.014).add(1);
    return mix(this.horizon(), vec3(this.stage.back).mul(vec3(0.7, 0.92, 1.2)), smoothstep(0.0, 0.4, y)).mul(brush);
  }

  private prop(color: N): THREE.Material {
    const { stage } = this, cat = stage.catOcclusion(positionWorld, normalWorld), ao = stage.propOcclusion(positionWorld, normalWorld).mul(cat.pow(1.2));
    const m = new PaintMaterial({ ao, wet: float(0), rim: float(0.35), isKey: (l) => l === stage.light.key });
    m.colorNode = color;
    m.alphaToCoverage = true;
    m.opacityNode = stage.cutaway(positionWorld);
    m.receivedShadowNode = Fn(([lit]: N[]) => lit.mul(mix(1, cat, 0.4)));
    return m;
  }
  /** 置き物。木目や繊維の細かい雑音をやめ、板の向きに沿った筆の色むらにする */
  private props(): Map<string, THREE.Material> {
    const l = positionGeometry as N, n = (normalLocal as N).abs(), up = smoothstep(0.6, 0.9, (normalLocal as N).y);
    const plank = strokes(vec3(l.x.mul(1.5), l.y.mul(9), l.z.mul(9)).add((positionWorld as N).x.floor().mul(0.37))).mul(mix(1, 0.35, smoothstep(0.7, 0.9, n.x)));      // 切り口（x の面）では、むらを弱める
    const wood = mix(vec3(0.54, 0.425, 0.315), vec3(0.61, 0.5, 0.385), plank.mul(0.5).add(0.5));
    const ply = mix(wood, mix(vec3(0.56, 0.44, 0.33), vec3(0.45, 0.335, 0.24), smoothstep(0.3, 0.7, l.y.mul(420).sin().mul(0.5).add(0.5))), smoothstep(0.7, 0.9, max(n.x, n.z)));
    const paper = mix(vec3(0.49, 0.345, 0.225), vec3(0.54, 0.39, 0.265), strokes(vec3(l.x.mul(3), l.y.mul(8), l.z.mul(3))).mul(0.5).add(0.5)), tape = smoothstep(0.0265, 0.0255, l.z.abs()).mul(max(smoothstep(0.7, 0.9, n.y), smoothstep(0.7, 0.9, n.x).mul(smoothstep(CARTON.y1 / 2 - 0.07, CARTON.y1 / 2 - 0.068, l.y))));
    const a = (TSL.atan as N)(l.z, l.x), worn = smoothstep(0.22, 0.34, l.y).mul(smoothstep(0.66, 0.5, l.y)).mul(smoothstep(-0.35, 0.5, l.z.div(POST.hx)));
    const bark = mix(vec3(0.42, 0.295, 0.2), vec3(0.54, 0.4, 0.28), strokes(vec3(a.mul(5), l.y.mul(2), 0)).mul(0.5).add(0.5)).mul(mix(1, 1.2, worn)), rings = smoothstep(0.35, 0.65, l.xz.length().mul(260).sin().mul(0.5).add(0.5));
    const { stage } = this, sand = this.prop(stage.grains(vec3(0.64, 0.56, 0.45), vec3(0.54, 0.46, 0.36))), water = this.prop(mix(vec3(0.62, 0.7, 0.72), vec3(0.42, 0.55, 0.62), smoothstep(0.045, 0.01, l.xz.length())));
    stage.dig(sand);
    const china = mix(vec3(0.82, 0.81, 0.77), vec3(0.32, 0.42, 0.5), smoothstep(0.0006, 0, l.y.sub(0.0285).abs().sub(0.0011)).mul(smoothstep(0.047, 0.049, l.xz.length())));
    const kibble = mix(vec3(0.36, 0.2, 0.11), vec3(0.52, 0.33, 0.19), mx_noise_float(l.mul(170)).mul(0.5).add(0.5));
    return new Map([['china', this.prop(china)], ['kibble', this.prop(kibble)], ['water', water], ['tray', this.prop(vec3(0.44, 0.52, 0.55))], ['sand', sand], ['wood', this.prop(wood)], ['plywood', this.prop(ply)], ['cardboard', this.prop(mix(paper, vec3(0.62, 0.48, 0.34), tape.mul(0.8)))], ['log', this.prop(mix(bark, mix(vec3(0.64, 0.45, 0.27), vec3(0.48, 0.31, 0.18), rings), up))]]);
  }
}
