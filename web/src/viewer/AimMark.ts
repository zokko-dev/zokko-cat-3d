/** 溜めている間の着地点の印。一気に乗れる所は細い輪と中央の点、よじ登る所は 2 つに割れた輪。溜まるほど輪が締まる。
 *  跳ぶ先が画面の外にあるときは、その向きの端に出す。 */
import * as THREE from 'three/webgpu';
import { ease } from '../cat/CatMath';
import type { CatAim } from '../cat/types';

const flat = (g: THREE.BufferGeometry) => g.rotateX(-Math.PI / 2);

export class AimMark {
  readonly group = new THREE.Group();
  private readonly ink = new THREE.MeshBasicNodeMaterial({ color: 0x24221f, transparent: true, depthWrite: false, depthTest: false, toneMapped: false });
  private readonly rim = new THREE.MeshBasicNodeMaterial({ color: 0xfffdf6, transparent: true, depthWrite: false, depthTest: false, toneMapped: false });
  private readonly leap = new THREE.Group();
  private readonly climb = new THREE.Group();
  private readonly at = new THREE.Vector3();
  private shown = 0;

  constructor() {
    const add = (to: THREE.Group, line: THREE.BufferGeometry, edge: THREE.BufferGeometry) => {
      const a = new THREE.Mesh(flat(edge), this.rim), b = new THREE.Mesh(flat(line), this.ink);
      a.renderOrder = 8;
      b.renderOrder = 9;
      to.add(a, b);
    };
    add(this.leap, new THREE.RingGeometry(0.9, 1, 56), new THREE.RingGeometry(0.86, 1.04, 56));
    add(this.leap, new THREE.CircleGeometry(0.13, 24), new THREE.CircleGeometry(0.17, 24));
    for (const from of [0, Math.PI]) add(this.climb, new THREE.RingGeometry(0.88, 1, 28, 1, from + 0.5, Math.PI - 1), new THREE.RingGeometry(0.84, 1.04, 28, 1, from + 0.46, Math.PI - 0.92));
    this.group.add(this.leap, this.climb);
    this.group.visible = false;
  }

  update(a: Readonly<CatAim> | null, dt: number, camera: THREE.PerspectiveCamera): void {
    this.shown += ((a ? 1 : 0) - this.shown) * ease(dt, a ? 0.09 : 0.12);
    this.group.visible = this.shown > 0.02;
    this.ink.opacity = 0.78 * this.shown;
    this.rim.opacity = 0.55 * this.shown;
    if (!a) return;
    const g = this.group;
    // 種類が変わらないうちは、滑らかに寄せる
    const now = this.climb.visible === (a.kind === 'climb') && this.shown > 0.1, k = now ? ease(dt, 0.06) : 1;
    this.leap.visible = a.kind === 'leap';
    this.climb.visible = a.kind === 'climb';
    this.at.lerp(TO.set(a.x, a.y + 0.004, a.z), k);
    TO.copy(this.at).project(camera);
    const out = Math.max(Math.abs(TO.x), Math.abs(TO.y) / 0.86) / 0.92;
    if (out > 1) g.position.set(TO.x / out, TO.y / out, 0.9).unproject(camera).sub(camera.position).setLength(1.6).add(camera.position);
    else g.position.copy(this.at);
    // 見下ろせる所の印は、手前の猫に隠す。見上げる高さの上面は、家具に隠れるので重ねて見せる
    this.ink.depthTest = this.rim.depthTest = out <= 1 && a.y < camera.position.y;
    // 離れて見ても小さすぎず、近くでも大きすぎない
    const far = camera.position.distanceTo(g.position);
    g.scale.setScalar((0.034 - 0.012 * a.charge) * Math.min(1.6, Math.max(0.7, far / 1.6)));
    // 上面が見えない低い所からも分かるよう、半分だけカメラへ起こす
    UP.copy(camera.position).sub(g.position).normalize().add(Y).normalize();
    g.quaternion.setFromUnitVectors(Y, UP);
  }
}
const Y = new THREE.Vector3(0, 1, 0), UP = new THREE.Vector3(), TO = new THREE.Vector3();
