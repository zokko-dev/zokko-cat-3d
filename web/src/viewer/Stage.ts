/** 無地のスタジオと、試すための置き物。動きの側が問い合わせる World を満たす。 */
import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ease } from '../cat/CatMath';
import { T, type N } from '../cat/tsl';
import type { Ground, World } from '../cat/types';
import { BLOCK_STEPS, CARTON, DISHES, FILL, FOOT, HIGH, LANDING, LOW, PLATFORMS, POST, PushBox, RAMP, SOLIDS, SPOTS, STAIRS, TRAY, blocked, collide, fitDishes, ground, type Solid } from './Solids';
import { floorRadiance, type Light } from './Light';

const { Fn, If, Loop, atan, float, fog, int, vec2, vec3, max, min, mix, rangeFogFactor, smoothstep, texture, time, transformNormalToView, uniform, uniformArray, uv, cameraPosition, positionWorld, positionWorldDirection, positionGeometry, normalWorld, normalLocal, mx_noise_float, mx_fractal_noise_float } = T;

/** 影を付ける猫の太い所（骨ごとのカプセル）の最大数 */
export const CAPSULES = 48;
/** 器を除いた置き物。器の中は空いているので、中の詰まった柱としては陰らせない */
const BLOCKS = SOLIDS.filter((s) => s.surface !== 'dish');
/** 足もとの陰りの絵の一辺（画素）と、写す範囲 (m) */
const SHADE = 640, SHADE_SPAN = 1.5;
/** 置き物どうしの陰りを調べる、面からの高さ (m) と効き。REACH は陰りの届く距離：高さ h の点で h より近い物だけが効くので、いちばん高い所の 2 倍と少し */
const PROBES = [[0.02, 5], [0.06, 2.6], [0.14, 1.1], [0.28, 0.5]] as const, REACH = 0.62;

export class Stage implements World {
  readonly group = new THREE.Group();
  readonly viewer = new THREE.Vector3(0, 0.4, 2);
  spots: World['spots'] = [];
  /** xyz と半径 / xyz と、足先なら 1 */
  readonly capA = Array.from({ length: CAPSULES }, () => new THREE.Vector4(0, -9, 0, 0));
  readonly capB = Array.from({ length: CAPSULES }, () => new THREE.Vector4(0, -9, 0, 0));
  readonly capCount = uniform(0, 'int');
  /** 猫の胴が置き物に隠れている度合い (0-1)。隠れたときだけ、手前の置き物を透かす */
  private readonly veil = uniform(0);
  readonly center = uniform(new THREE.Vector3());

  /** 置き物の網目。絵画調では StagePaint.ts が材質を取り替える */
  readonly props = new THREE.Group();
  /** 当たり判定の実演用。床の段ボールと形・材質を共有する。 */
  readonly box = new PushBox();
  private carton!: THREE.Mesh;
  private readonly shown = uniform(1);
  /** 材質の名前 → それを使う置き物 */
  private readonly made = new Map<string, Solid[]>();
  /** 砂に掘った穴。世界の x, z と深さ (m)。負なら盛り上がり */
  readonly hole = uniform(new THREE.Vector3(TRAY.x, TRAY.z, 0));
  /** 水を舐めている間の、水面の波の強さ (0-1) */
  readonly ripple = uniform(0);
  /** 器の大きさ。子猫では、体に合わせて小さくする */
  private readonly dishes: THREE.Object3D[] = [];
  private readonly dishSize = uniform(1);
  private readonly a = uniformArray(this.capA, 'vec4');
  private readonly b = uniformArray(this.capB, 'vec4');
  readonly floor: THREE.Mesh;
  /** 奥の壁の色 */
  readonly back = uniform(new THREE.Color());
  /** 猫の足もとの陰り。床の全画素で計算すると重いので、猫のまわりだけを小さな絵に描いて引く */
  private readonly shade = new THREE.RenderTarget(SHADE, SHADE, { depthBuffer: false, type: THREE.HalfFloatType, format: THREE.RedFormat });
  private readonly shader = new THREE.QuadMesh(new THREE.NodeMaterial());

  constructor(readonly scene: THREE.Scene, readonly light: Light) {
    const at = uv().sub(0.5).mul(SHADE_SPAN);
    (this.shader.material as N).fragmentNode = this.catOcclusion(vec3(this.center.x.add(at.x), 0, this.center.z.add(at.y)), vec3(0, 1, 0));
    this.floor = this.makeFloor();
    this.makeProps();
    this.group.add(this.floor, this.props);
    scene.add(this.group);
    // 奥の壁は、上へ行くほど少しだけ暗い
    (scene as N).backgroundNode = this.back.mul(mix(1, 0.86, smoothstep(0, 0.75, positionWorldDirection.y)));
    // 遠く離れた置き物は、影の範囲から出る前に壁へ溶かす
    (scene as N).fogNode = fog(this.back, rangeFogFactor(5, 11));
    this.showProps(true);
  }

  refresh(): void {
    this.back.value.copy(this.light.floorColor);
  }

  showProps(on: boolean): void {
    this.props.visible = on;
    this.shown.value = on ? 1 : 0;
    this.spots = on ? SPOTS : [];
  }
  get solids(): readonly Solid[] {
    return this.props.visible ? SOLIDS : [];
  }

  /** 猫のいる所へ床と影の範囲を寄せる */
  follow(p: THREE.Vector3): void {
    this.center.value.copy(p);
    this.floor.position.set(p.x, 0, p.z);
    this.light.follow(p);
  }

  /** 胴が隠れたかを見て、透かす度合いをなめらかに変える。置き物の横に張り付いているだけのときは透かさない */
  unveil(eye: THREE.Vector3, dt: number): void {
    if (!this.props.visible) { this.veil.value = 0; return; }
    let all = 0, lost = 0;
    for (let i = 0; i < this.capCount.value; i++) {
      const a = this.capA[i], b = this.capB[i], weight = a.w * a.w;
      if (a.w < 0.02) continue;
      all += weight;
      if (blocked(this.solids, eye, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2)) lost += weight;
    }
    const want = all && lost / all > 0.35 ? 1 : 0;
    this.veil.value = dt > 0 ? this.veil.value + (want - this.veil.value) * ease(dt, 0.08) : want;
    if (this.veil.value < 1e-4) this.veil.value = 0;
  }

  /** 画面の点から見える場所。猫以外 */
  pick(ray: THREE.Raycaster, out: THREE.Vector3): boolean {
    const hit = this.props.visible ? ray.intersectObject(this.props, true)[0] : undefined;
    const onFloor = ray.ray.intersectPlane(FLOOR, out);
    if (hit && (!onFloor || hit.distance < ray.ray.origin.distanceTo(out))) out.copy(hit.point);
    return !!hit || (!!onFloor && out.distanceTo(ray.ray.origin) < 12);
  }

  /** 本体を描く前に毎フレーム */
  render(renderer: THREE.WebGPURenderer): void {
    renderer.setRenderTarget(this.shade);
    this.shader.render(renderer);
    renderer.setRenderTarget(null);
  }

  // --- World ---------------------------------------------------------------

  ground(x: number, z: number, fromY: number, out: Ground): boolean {
    return ground(this.solids, x, z, fromY, out);
  }
  collide(position: { x: number; y: number; z: number }, radius: number): boolean {
    return collide(this.solids, position, radius);
  }

  lux(): number {
    return this.light.lux;
  }

  // --- 陰り ----------------------------------------------------------------

  /** 猫の体が空をさえぎる量。カプセルごとの解析式 */
  private catOcclusion(p: N, n: N): N {
    return Fn(() => {
      const out = float(1).toVar();
      If(p.sub(this.center).length().lessThan(SHADE_SPAN / 2), () => {
        Loop({ start: int(0), end: this.capCount, type: 'int' }, ({ i }: N) => {
          const a = this.a.element(i), b = this.b.element(i);
          const ba = b.xyz.sub(a.xyz), pa = p.sub(a.xyz);
          const h = pa.dot(ba).div(ba.dot(ba).max(1e-6)).clamp(0, 1), r = a.w.add(b.w.mul(0.005));                                    // 足先は、毛の厚みも床に触れる
          const d = ba.mul(h).sub(pa).toVar(), l = d.length().max(r).toVar();
          const o = float(1).sub(max(d.dot(n).div(l), 0).mul(r.mul(r)).div(l.mul(l)).min(0.96));
          out.mulAssign(o);
        });
      });
      return out;
    })();
  }

  /** 置き物の壁が、足もとの床の空をさえぎる量 */
  private floorOcclusion(p: N): N {
    return Fn(() => {
      const out = float(1).toVar();
      If(this.shown.greaterThan(0), () => {
        for (const s of SOLIDS) {
          const size = s.surface === 'dish' ? this.dishSize : float(1);
          const q = local(p, s), h = s.y2 === undefined ? float(s.y1).mul(size) : heightAt(s, q.x.clamp(-s.hx, s.hx));
          const e = s.round ? null : vec2(q.x.abs().sub(s.hx), q.z.abs().sub(s.hz));
          const d = (e ? max(e, 0).length() : q.xz.length().sub(size.mul(s.hx))).max(1e-4);
          // 無限に長い壁の立体角に、壁の幅で頭打ちをかける
          const wide = Math.min(s.hx, s.hz) * 2;
          out.mulAssign(float(1).sub(float(0.5).mul(float(1).sub(d.div(d.mul(d).add(h.mul(h)).sqrt()))).mul(float(wide).div(d.add(wide)))));
        }
      });
      return out;
    })();
  }

  /** 置き物どうしの陰り。距離の関数を法線の向きへ 4 回たどる。name は、陰らせる材質の名前 */
  private propOcclusion(name: string, p: N, n: N): N {
    return Fn(() => {
      const near = this.around(name), out = float(1).toVar(), field = Fn(([q]: N[]) => {
        const d = q.y.toVar();
        for (const s of near) d.assign(min(d, distance(q, s)));
        return d;
      });
      for (const [h, k] of PROBES)
        out.subAssign(float(h).sub(field(p.add(n.mul(h + 0.004)))).max(0).mul(k));
      return out.clamp(0.15, 1);
    })();
  }

  /** その材質の置き物に、陰りの届くことがある置き物（自分も含む）。遠くの物まで全画素で調べずに済ませる */
  private around(name: string): Solid[] {
    const size = (s: Solid) => Math.hypot(s.hx, s.hz), own = this.made.get(name) ?? [];
    return BLOCKS.filter((s) => own.some((o) => Math.hypot(o.x - s.x, o.z - s.z) < size(o) + size(s) + REACH));
  }

  // --- 形と材質 ------------------------------------------------------------

  /** 床の上の点が、猫と置き物に空をさえぎられる量。猫の分は、先に描いた小さな絵から読む */
  floorShade(p: N): N {
    const spot = p.xz.sub(this.center.xz).div(SHADE_SPAN).add(0.5), rim = spot.sub(0.5).abs();
    const cat = mix(texture(this.shade.texture, spot).r, float(1), smoothstep(0.42, 0.5, max(rim.x, rim.y)));
    return cat.mul(this.floorOcclusion(p));
  }

  private makeFloor(): THREE.Mesh {
    const m = new THREE.MeshBasicNodeMaterial(), p = positionWorld, ao = this.floorShade(p);
    // 紙のような、ごく弱いむら。動いたことが分かる手がかりにもなる
    const mottle = mx_noise_float(vec3(p.x, p.z, 0).mul(2.3)).mul(0.012).add(mx_noise_float(vec3(p.x, p.z, 3).mul(38)).mul(0.012)).add(mx_noise_float(vec3(p.x, p.z, 7).mul(210)).mul(0.016)).add(1);
    // 遠くは壁の色へ溶かし、水平線を出さない
    const far = smoothstep(1.6, 6, p.xz.sub(this.center.xz).length());
    m.colorNode = mix(floorRadiance(this.light, ao).mul(mottle), this.back, far);
    // 床は影を落とさないので、自分の影を避ける余裕は要らない。その分を戻し、足の際まで影をつなげる
    (m as N).receivedShadowPositionNode = p.sub(vec3(0, 0.0045, 0));
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(40, 64).rotateX(-Math.PI / 2), m);
    mesh.name = 'floor';
    mesh.receiveShadow = true;
    mesh.renderOrder = -1;
    return mesh;
  }

  private makeProps(): void {
    const wood = this.wood(false), ply = this.wood(true), carton = this.cardboard();
    const add = (s: Solid, geometry: THREE.BufferGeometry, material: THREE.Material, y = 0) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(s.x, y, s.z);
      mesh.rotation.y = s.yaw;
      mesh.castShadow = mesh.receiveShadow = true;
      this.props.add(mesh);
      this.made.set(material.name, [...(this.made.get(material.name) ?? []), s]);
      return mesh;
    };
    const block = (s: Solid) => new RoundedBoxGeometry(s.hx * 2, s.y1, s.hz * 2, 3, Math.min(0.006, s.y1 * 0.2));
    for (const s of [...STAIRS, LANDING, ...PLATFORMS, ...BLOCK_STEPS]) add(s, block(s), wood, s.y1 / 2);
    for (const s of [LOW, FOOT]) add(s, block(s), ply, s.y1 / 2);
    this.carton = add(CARTON, block(CARTON), carton, CARTON.y1 / 2).clone();
    this.carton.scale.setScalar(this.box.scale);
    this.carton.rotation.y = 0;
    this.carton.position.set(this.box.x, this.box.shelf.y1 + this.box.height / 2, this.box.shelf.z);
    this.props.add(this.carton);
    // ご飯と水。器・中身とも、中心の床を原点に作る
    const china = this.prop('china', mix(vec3(0.74, 0.73, 0.7), vec3(0.2, 0.27, 0.34), marks().band), float(0.22));
    for (const [i, [body, stuff]] of ([[bowl(), [kibble(), this.kibble()]], [bowl(), [pond(), this.water()]]] as const).entries()) {
      const s = DISHES[i], inside = stuff as [THREE.BufferGeometry, THREE.Material];
      add(s, body, china);
      add(s, ...inside);
      this.dishes.push(...this.props.children.slice(-2));
    }
    add(TRAY, trayGeometry(TRAY), this.prop('tray', vec3(0.36, 0.42, 0.44), float(0.5)));
    add(TRAY, sandGeometry(TRAY), this.sand());
    add(RAMP, rampGeometry(RAMP), wood);
    add(POST, postGeometry(POST), this.log());
    // 高い家具。前板で、引き出しと扉に見せる
    for (const [i, [rows, cols]] of ([[2, 2], [5, 1], [3, 1], [4, 2]] as const).entries()) add(HIGH[i], cabinet(HIGH[i], rows, cols), wood, HIGH[i].y1 / 2);
  }

  /** 器を、猫の大きさに合わせる */
  fit(scale: number): void {
    this.carton.position.x = this.box.x;
    if (this.dishSize.value === scale) return;
    this.dishSize.value = scale;
    fitDishes(scale);
    for (const o of this.dishes) o.scale.setScalar(scale);
  }

  private kibble(): THREE.Material {
    return this.prop('kibble', mix(vec3(0.2, 0.085, 0.035), vec3(0.36, 0.19, 0.085), marks().grain).mul(mx_noise_float(positionGeometry.mul(900)).mul(0.18).add(1)), float(0.82));
  }
  /** 水面。底の色が透け、舐めている間は輪が広がる */
  private water(): THREE.Material {
    const m = this.prop('water', mix(vec3(0.5, 0.54, 0.54), vec3(0.34, 0.4, 0.42), marks().deep), float(0.04)) as N;
    m.normalNode = this.waves(positionGeometry);
    return m;
  }
  /** 舌の触れる所から広がる輪の傾き */
  waves(l: N): N {
    const c = l.xz.sub(vec2(0, 0.012)), d = c.length().max(0.002), slope = d.mul(620).sub(time.mul(22)).sin().mul(0.16).mul(this.ripple).mul(smoothstep(0.05, 0.004, d));
    return transformNormalToView(vec3(c.x.div(d).mul(slope), 1, c.y.div(d).mul(slope)).normalize());
  }
  /** 砂。粒の色むらに、掘った穴と、縁に盛り上がった砂 */
  private sand(): THREE.Material {
    const m = this.prop('sand', this.grains(vec3(0.56, 0.49, 0.39), vec3(0.42, 0.355, 0.27)), float(0.93)) as N;
    this.dig(m);
    return m;
  }
  grains(light: N, dark: N): N {
    const l = positionGeometry, fine = mx_noise_float(vec3(l.x.mul(900), l.z.mul(900), 1)).mul(0.5).add(0.5), drift = mx_noise_float(vec3(l.x.mul(26), l.z.mul(26), 4)).mul(0.5).add(0.5);
    return mix(dark, light, fine.mul(0.55).add(drift.mul(0.45))).mul(float(1).sub(this.pit(positionWorld).max(0).mul(34)));
  }
  /** 穴の深さ (m)。縁では負（盛り上がり） */
  private pit(p: N): N {
    const d = p.xz.sub(this.hole.xy).length();
    return this.hole.z.mul(d.div(0.045).pow(2).negate().exp().sub(d.sub(0.075).div(0.02).pow(2).negate().exp().mul(0.35)));
  }
  dig(m: N): void {
    const l = positionGeometry, c = Math.cos(TRAY.yaw), n = Math.sin(TRAY.yaw), at = (q: N) => vec3(q.x.mul(c).add(q.z.mul(n)).add(TRAY.x), 0, q.z.mul(c).sub(q.x.mul(n)).add(TRAY.z)), h = (q: N) => this.pit(at(q)), e = 0.004;
    m.positionNode = l.sub(vec3(0, h(l), 0));
    m.normalNode = transformNormalToView(normalLocal.add(vec3(h(l.add(vec3(e, 0, 0))).sub(h(l)).div(e), 0, h(l.add(vec3(0, 0, e))).sub(h(l)).div(e))).normalize());
  }

  private prop(name: string, color: N, roughness: N): THREE.Material {
    const m = new THREE.MeshStandardNodeMaterial();
    m.name = name;
    m.colorNode = color;
    m.roughnessNode = roughness;
    m.metalness = 0;
    const { ao, apply } = this.nearby(name, 1.35);
    m.aoNode = ao;
    return apply(m);
  }
  /** 置き物の材質に共通の、まわりの物との関わり。ao は空をさえぎられる量（power は、猫の体による陰りの濃さ）。apply は、隠れた猫の前を透かし、体のすぐ近くの主光を弱める */
  nearby(name: string, power: number): { ao: N; apply<M extends THREE.NodeMaterial>(m: M): M } {
    const cat = this.catOcclusion(positionWorld, normalWorld);
    return {
      ao: this.propOcclusion(name, positionWorld, normalWorld).mul(cat.pow(power)),
      apply: (m) => {
        m.alphaToCoverage = true;
        m.opacityNode = this.cutaway(positionWorld);
        // 床と同じく、体が触れるほど近い所は主光の面も隠れる
        m.receivedShadowNode = Fn(([lit]: N[]) => lit.mul(mix(1, cat, 0.4))) as never;
        return m;
      },
    };
  }

  /** 猫を隠す所だけを、体の形に沿って抜く。カメラから見て、その点の奥に体のカプセルがあるかで決める。影はそのまま残る */
  private cutaway(p: N): N {
    return Fn(() => {
      const hide = float(0).toVar();
      // 猫が家具に隠れたときだけ、画素ごとに体の各部との距離を調べる。
      If(this.veil.greaterThan(0), () => {
        const ray = p.sub(cameraPosition).toVar(), here = ray.length().toVar();
        ray.divAssign(here);
        Loop({ start: int(0), end: this.capCount, type: 'int' }, ({ i }: N) => {
          const a = this.a.element(i).toVar(), b = this.b.element(i).toVar(), pa = a.xyz.sub(cameraPosition).toVar(), pb = b.xyz.sub(cameraPosition).toVar(), da = pa.dot(ray).toVar(), db = pb.dot(ray).toVar();
          // 視線に直角な面へ写して、線分までの距離を測る
          pa.subAssign(ray.mul(da));
          pb.subAssign(ray.mul(db).add(pa));
          const h = pa.dot(pb).negate().div(pb.dot(pb).max(1e-6)).clamp(0, 1).toVar();
          const near = smoothstep(0.011, 0.002, pa.add(pb.mul(h)).length().sub(a.w)), behind = smoothstep(0.02, 0.05, mix(da, db, h).sub(a.w).sub(here));
          // 足先のカプセル（b.w = 1）では、足を載せている台の縁を抜かない
          hide.assign(max(hide, near.mul(behind).mul(mix(1, smoothstep(0.035, 0.06, p.y.sub(mix(a.y, b.y, h)).add(a.w)), b.w))));
        });
      });
      return hide.mul(this.veil).oneMinus();
    })();
  }

  /** 白樺。薄い板の側面には、合板の層を見せる */
  private wood(layered: boolean): THREE.Material {
    const l = positionGeometry, n = normalLocal.abs();
    const along = vec3(l.x.mul(1.1), l.y.mul(7), l.z.mul(7)).add(positionWorld.x.floor().mul(0.37));
    const ring = mx_fractal_noise_float(along, 3).mul(3.2).fract();
    const grain = mx_noise_float(vec3(l.x.mul(14), l.y.mul(420), l.z.mul(420)));
    const face = mix(vec3(0.62, 0.49, 0.35), vec3(0.54, 0.405, 0.27), smoothstep(0.1, 1, ring).mul(0.5)).mul(grain.mul(0.08).add(1));
    const edge = mix(vec3(0.56, 0.43, 0.3), vec3(0.4, 0.29, 0.19), smoothstep(0.3, 0.7, l.y.mul(900).sin().mul(0.5).add(0.5)).mul(0.6));
    const color = layered ? mix(face, edge, smoothstep(0.7, 0.9, max(n.x, n.z))) : face;
    return this.prop(layered ? 'plywood' : 'wood', color, float(0.62).add(grain.mul(0.1)));
  }

  private cardboard(): THREE.Material {
    const l = positionGeometry, n = normalLocal.abs();
    const fibre = mx_noise_float(l.mul(vec3(90, 260, 90))).mul(0.06).add(mx_noise_float(l.mul(11)).mul(0.07)).add(1);
    const flute = l.x.add(l.z).mul(1150).sin().mul(0.012).mul(float(1).sub(n.y));
    const seam = smoothstep(0.7, 0.9, n.y).mul(float(1).sub(smoothstep(0.0008, 0.0022, l.z.abs()))).mul(0.6), { tape } = marks();
    const base = vec3(0.47, 0.305, 0.17).mul(fibre.add(flute));
    return this.prop('cardboard', mix(base.mul(float(1).sub(seam)), vec3(0.52, 0.36, 0.21), tape.mul(0.7)), mix(float(0.85), float(0.38), tape));
  }

  /** 皮をむいた丸太。上は年輪、胴の中ほどは爪の跡で白い */
  private log(): THREE.Material {
    const l = positionGeometry, { worn, cut } = marks(), a = atan(l.z, l.x);
    const fibre = mx_noise_float(vec3(a.mul(26), l.y.mul(5), 0)).mul(0.5).add(mx_noise_float(vec3(a.mul(9), l.y.mul(1.6), 4)).mul(0.5));
    const side = mix(vec3(0.4, 0.255, 0.145), vec3(0.55, 0.38, 0.23), fibre.mul(0.5).add(0.5)).mul(mix(1, 1.22, worn));
    const rings = l.xz.length().add(mx_noise_float(l.mul(18)).mul(0.004)).mul(620).sin().mul(0.5).add(0.5);
    return this.prop('log', mix(side, mix(vec3(0.6, 0.42, 0.25), vec3(0.42, 0.27, 0.15), rings.mul(0.6)), cut), float(0.78));
  }
}

/** 置き物の形に合わせた模様。どれも 0-1。色は画風ごとに付ける（絵画調は StagePaint.ts） */
export function marks() {
  const l = positionGeometry, n = normalLocal.abs(), d = l.xz.length(), face = (k: N) => smoothstep(0.7, 0.9, k);
  return {
    /** 器の外側を回る帯 */
    band: smoothstep(0.0006, 0, l.y.sub(0.0285).abs().sub(0.0011)).mul(smoothstep(0.047, 0.049, d)),
    /** 水の、底が見えるほど真ん中の所 */
    deep: smoothstep(0.045, 0.01, d),
    /** ご飯の粒ごとの色むら */
    grain: mx_noise_float(l.mul(170)).mul(0.5).add(0.5),
    /** 段ボールの口を留めるテープ。上の面と、左右の面の上の端 */
    tape: smoothstep(0.0265, 0.0255, l.z.abs()).mul(max(face(n.y), face(n.x).mul(smoothstep(CARTON.y1 / 2 - 0.07, CARTON.y1 / 2 - 0.068, l.y)))),
    /** 丸太の、爪の跡で白くなった所 */
    worn: smoothstep(0.22, 0.34, l.y).mul(smoothstep(0.66, 0.5, l.y)).mul(smoothstep(-0.35, 0.5, l.z.div(POST.hx))),
    /** 丸太の上の切り口 */
    cut: smoothstep(0.6, 0.9, normalLocal.y),
  };
}

const FLOOR = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

const heightAt = (s: Solid, x: N): N => x.add(s.hx).mul((s.y1 - s.y2!) / (2 * s.hx)).add(s.y2!);

/** 世界の点を置き物の座標へ */
function local(p: N, s: Solid): N {
  const c = Math.cos(s.yaw), n = Math.sin(s.yaw), dx = p.x.sub(s.x), dz = p.z.sub(s.z);
  return vec3(dx.mul(c).sub(dz.mul(n)), p.y, dx.mul(n).add(dz.mul(c)));
}
function distance(p: N, s: Solid): N {
  const q = local(p, s), h = s.y2 === undefined ? float(s.y1) : heightAt(s, q.x.clamp(-s.hx, s.hx));
  const lid = q.y.sub(h).mul(s.y2 === undefined ? 1 : Math.cos(Math.atan((s.y2 - s.y1) / (2 * s.hx))));
  const e = s.round ? vec2(q.xz.length().sub(s.hx), lid) : vec3(q.x.abs().sub(s.hx), lid, q.z.abs().sub(s.hz));
  const inside = s.round ? max(e.x, e.y) : max(e.x, max(e.y, e.z));
  return max(e, 0).length().add(min(inside, 0));
}

/** 正面（-z）に rows 段 cols 列の前板が付いた箱。1 つの形にまとめる */
function cabinet(s: Solid, rows: number, cols: number): THREE.BufferGeometry {
  const w = (s.hx * 2 - 0.05) / cols, h = (s.y1 - 0.07) / rows, parts: THREE.BufferGeometry[] = [new RoundedBoxGeometry(s.hx * 2, s.y1, s.hz * 2, 3, 0.006)];
  for (let k = 0; k < rows * cols; k++)
    parts.push(new RoundedBoxGeometry(w - 0.012, h - 0.012, 0.012, 2, 0.003).translate(((k % cols) - (cols - 1) / 2) * w, (Math.floor(k / cols) - (rows - 1) / 2) * h + 0.01, 0.003 - s.hz));
  return mergeGeometries(parts);
}

function rampGeometry(s: Solid): THREE.BufferGeometry {
  const b = 0.004, shape = new THREE.Shape();
  shape.moveTo(-s.hx + b, b);
  shape.lineTo(s.hx - b * 2, b);
  shape.lineTo(-s.hx + b, s.y2! - b);
  shape.closePath();
  return new THREE.ExtrudeGeometry(shape, { depth: s.hz * 2 - b * 2, bevelSize: b, bevelThickness: b, bevelSegments: 2, steps: 1 }).translate(0, 0, -s.hz + b);
}

/** 口の広い低い器。縁は丸く、中は底まで空いている */
function bowl(): THREE.BufferGeometry {
  const { hx: r, y1: h } = DISHES[0], p: [number, number][] = [[0, 0.002], [0.034, 0.002], [0.0355, 0], [0.0385, 0], [0.0425, 0.0025], [r - 0.0016, h - 0.004], [r, h - 0.0016], [r - 0.0008, h - 0.0002], [r - 0.0026, h], [r - 0.0044, h - 0.0008], [r - 0.0056, h - 0.004], [0.0405, 0.0085], [0.036, 0.0055], [0, 0.0045]];
  return new THREE.LatheGeometry(p.map(([x, y]) => new THREE.Vector2(x, y)), 72);
}
/** 山に盛ったドライフード。同じ形の粒を、向きを変えて置く */
function kibble(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [], hash = (i: number) => ((Math.sin(i * 91.7) * 43758.5453) % 1 + 1) % 1, m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (let i = 0; i < 190; i++) {
    // ひまわりの種の並びで、中心から外へすき間なく
    const d = 0.0395 * Math.sqrt((i + 0.5) / 190), a = i * 2.39996 + hash(i) * 0.5, y = FILL.food - 0.0048 - 0.006 * (d / 0.0395) ** 2 + (hash(i + 500) - 0.5) * 0.0036;
    q.setFromEuler(e.set((hash(i + 100) - 0.5) * 1.3, hash(i + 200) * 6.3, (hash(i + 300) - 0.5) * 1.3));
    const s = 0.92 + 0.2 * hash(i + 400);
    parts.push(new THREE.SphereGeometry(0.0046, 9, 6).applyMatrix4(m.compose(new THREE.Vector3(d * Math.cos(a), y, d * Math.sin(a)), q, new THREE.Vector3(s, s * 0.62, s))));
  }
  return mergeGeometries([...parts, new THREE.CircleGeometry(0.0432, 40).rotateX(-Math.PI / 2).translate(0, 0.0165, 0)]);
}
const pond = (): THREE.BufferGeometry => new THREE.CircleGeometry(0.0492, 64).rotateX(-Math.PI / 2).translate(0, FILL.water, 0);
/** 縁の低い、浅い箱 */
function trayGeometry(s: Solid): THREE.BufferGeometry {
  const w = 0.014, h = s.y1 + 0.011, side = (hx: number, hz: number, x: number, z: number) => new RoundedBoxGeometry(hx * 2, h, hz * 2, 3, 0.005).translate(x, h / 2, z);
  return mergeGeometries([side(s.hx + w, w / 2, 0, s.hz + w / 2), side(s.hx + w, w / 2, 0, -s.hz - w / 2), side(w / 2, s.hz + w, s.hx + w / 2, 0), side(w / 2, s.hz + w, -s.hx - w / 2, 0)]);
}
/** 砂の面。ゆるい起伏をつける */
function sandGeometry(s: Solid): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(s.hx * 2, s.hz * 2, 100, 128).rotateX(-Math.PI / 2), p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    p.setY(i, s.y1 - 0.0012 + 0.0011 * (Math.sin(x * 47 + z * 23) + Math.sin(z * 61 - x * 31 + 1.7)) * 0.5);
  }
  g.computeVertexNormals();
  return g;
}

/** 爪の跡を縦に彫った丸太 */
function postGeometry(s: Solid): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(s.hx, s.hx * 1.04, s.y1, 160, 90).translate(0, s.y1 / 2, 0);
  const p = g.getAttribute('position');
  const hash = (i: number) => ((Math.sin(i * 127.1) * 43758.5453) % 1 + 1) % 1;
  const cuts = Array.from({ length: 26 }, (_, k) => { const y0 = 0.3 + hash(k + 40) * 0.2; return { at: Math.PI / 2 + (hash(k) - 0.5) * 1.9, y0, y1: y0 + 0.06 + hash(k + 80) * 0.14 }; });
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, z);
    if (r < s.hx * 0.9) continue;
    const a = Math.atan2(z, x);
    let cut = 0.0016 * Math.sin(a * 3 + y * 4) + 0.0008 * Math.sin(a * 11 - y * 9);
    for (const { at, y0, y1 } of cuts) {
      if (y < y0 || y > y1) continue;
      const w = (a - at) / 0.03, t = (y - y0) / (y1 - y0);
      cut -= 0.0026 * Math.exp(-w * w) * Math.sin(Math.PI * t);
    }
    p.setXYZ(i, x * (1 + cut / r), y, z * (1 + cut / r));
  }
  g.computeVertexNormals();
  return g;
}
