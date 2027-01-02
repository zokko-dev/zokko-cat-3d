/** 猫の体を、骨ごとのカプセルで大まかに表す。床の陰り・当たり・クリックの判定に使う。皮膚の重みから自動で作る。 */
import * as THREE from 'three/webgpu';
import { CAPSULES, type Stage } from './Stage';

interface Capsule { bone: THREE.Bone; a: THREE.Vector3; b: THREE.Vector3; r: number; low: boolean }

/** 頂点を、いちばん強く付いている骨ごとに分ける */
function byBone(m: THREE.SkinnedMesh, bones: number): number[][] {
  const index = m.geometry.getAttribute('skinIndex'), weight = m.geometry.getAttribute('skinWeight'), out: number[][] = Array.from({ length: bones }, () => []);
  for (let i = 0; i < index.count; i++) {
    let best = 0;
    for (let k = 1; k < 4; k++) if (weight.getComponent(i, k) > weight.getComponent(i, best)) best = k;
    out[index.getComponent(i, best)]?.push(i);
  }
  return out;
}

export class CatProxy {
  readonly capsules: Capsule[] = [];
  private readonly p = new THREE.Vector3();
  private readonly q = new THREE.Vector3();

  /** 体の皮膚。いちばん多くの骨に付いている網目を選ぶ */
  readonly skin: THREE.SkinnedMesh | null = null;

  constructor(group: THREE.Object3D, skeleton: THREE.Skeleton) {
    let most: number[][] = [], bones = 0;
    const seen = new Set<unknown>();
    group.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isSkinnedMesh || !m.geometry.getAttribute('skinWeight')) return;
      // 同じ頂点を使う網目（体と毛の層）は、1 度だけ調べる
      const points = m.geometry.getAttribute('skinIndex');
      if (seen.has(points)) return;
      seen.add(points);
      const list = byBone(m, skeleton.bones.length), n = list.filter((l) => l.length).length;
      if (n <= bones) return;
      bones = n;
      most = list;
      (this as { skin: THREE.SkinnedMesh }).skin = m;
    });
    if (this.skin) this.fit(this.skin, skeleton, most);
  }

  private fit(skin: THREE.SkinnedMesh, skeleton: THREE.Skeleton, groups: number[][]): void {
    const pos = skin.geometry.getAttribute('position');
    const at = (i: number, bone: number) => this.p.fromBufferAttribute(pos, i).applyMatrix4(skin.bindMatrix).applyMatrix4(skeleton.boneInverses[bone]);
    const mid = new THREE.Vector3(), axis = new THREE.Vector3(), sum = new THREE.Vector3();
    const share = (list: number[], k: number) => list.sort((x, y) => x - y)[Math.floor(list.length * k)];
    groups.forEach((list, bone) => {
      if (list.length < 12) return;
      const points = list.map((i) => at(i, bone).clone());
      mid.setScalar(0);
      for (const p of points) mid.addScaledVector(p, 1 / points.length);
      for (const p of points) p.sub(mid);
      // いちばん長い向き（分散の主軸）をべき乗法で求める
      axis.set(0.3, 0.5, 0.8);
      for (let n = 0; n < 24; n++) {
        sum.setScalar(0);
        for (const p of points) sum.addScaledVector(p, p.dot(axis));
        axis.copy(sum).normalize();
      }
      const along = points.map((p) => p.dot(axis)), r = share(points.map((p, i) => Math.sqrt(Math.max(0, p.lengthSq() - along[i] ** 2))), 0.7);
      const half = Math.max(0.0005, share(along.map(Math.abs), 0.92) - r * 0.8);
      if (r < 0.003) return;
      const a = mid.clone().addScaledVector(axis, -half), b = mid.clone().addScaledVector(axis, half), rest = skeleton.boneInverses[bone].clone().invert();
      const low = Math.min(sum.copy(a).applyMatrix4(rest).y, sum.copy(b).applyMatrix4(rest).y) - r < 0.01;
      this.capsules.push({ bone: skeleton.bones[bone], a, b, r, low });
    });
    // 数を超えたら小さい物から捨てる。床に触れる所は、小さくても残す
    const size = (c: Capsule) => (c.low ? 1 : 0) + c.r * c.r * (c.a.distanceTo(c.b) + c.r * 1.3);
    this.capsules.sort((x, y) => size(y) - size(x)).length = Math.min(this.capsules.length, CAPSULES);
  }

  update(stage: Stage): void {
    stage.capCount.value = this.capsules.length;
    this.capsules.forEach((c, i) => {
      const m = c.bone.matrixWorld, r = c.r * m.getMaxScaleOnAxis();
      this.p.copy(c.a).applyMatrix4(m);
      stage.capA[i].set(this.p.x, this.p.y, this.p.z, r);
      this.p.copy(c.b).applyMatrix4(m);
      stage.capB[i].set(this.p.x, this.p.y, this.p.z, +c.low);
    });
  }

  /** 光線が体に当たるか。毛の厚みを足して判定する */
  hit(ray: THREE.Ray): boolean {
    for (const c of this.capsules) {
      this.p.copy(c.a).applyMatrix4(c.bone.matrixWorld);
      this.q.copy(c.b).applyMatrix4(c.bone.matrixWorld);
      if (ray.distanceSqToSegment(this.p, this.q) < (c.r + 0.012) ** 2) return true;
    }
    return false;
  }
}
