/** 動きの確認台：毛のない体だけを描き、決めた時刻のコマを 1 枚に並べる。window.sheet(...) を tools/motion.mjs が呼ぶ。 */
import * as THREE from 'three';
import type { CatModelApi, Ground, Pose, World } from '../src/cat/types.ts';
import { loadAssets } from '../src/cat/CatAssets.ts';
import { Cat, TICK } from '../src/cat/Cat.ts';
import { collide } from '../src/viewer/Solids.ts';

const A = await loadAssets('../cat/'),
  bones = A.skeleton.bones.map((b) => {
    const o = new THREE.Bone();
    o.name = b.name;
    o.position.fromArray(b.p);
    return o;
  });
A.skeleton.bones.forEach((b, i) => b.parent >= 0 && bones[b.parent].add(bones[i]));
const group = new THREE.Group();
group.add(bones[0]);
group.updateMatrixWorld(true);
const skeleton = new THREE.Skeleton(bones),
  mat = new THREE.MeshStandardMaterial({ color: 0xb9a48e, roughness: 0.75 }),
  dark = new THREE.MeshStandardMaterial({ color: 0x3a3230, roughness: 0.4 });
function skin(p: string, index: string, m: THREE.Material) {
  const g = new THREE.BufferGeometry(),
    s = A.mesh,
    w = s.get<Uint8Array>(`${p}.weight`);
  g.setAttribute('position', new THREE.BufferAttribute(s.get(`${p}.pos`), 3));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(s.get<Uint8Array>(`${p}.joint`), 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4, true));
  g.setIndex(new THREE.BufferAttribute(s.get<Uint32Array>(index), 1));
  g.computeVertexNormals();
  const o = new THREE.SkinnedMesh(g, m);
  o.frustumCulled = false;
  group.add(o);
  o.bind(skeleton, new THREE.Matrix4());
  return o;
}
skin('body', 'body.tri', mat);
if (A.mesh.has('parts.pos')) skin('parts', 'parts.index', dark);
for (const s of [0, 1]) {
  const e = new THREE.Mesh(new THREE.SphereGeometry(A.skeleton.eye.r * 0.97, 20, 14), new THREE.MeshStandardMaterial({ color: 0xc98a2a, roughness: 0.2 })),
    p = new THREE.Mesh(new THREE.SphereGeometry(A.skeleton.eye.r * 0.45, 12, 8), new THREE.MeshBasicMaterial({ color: 0x111111 }));
  p.position.z = A.skeleton.eye.r * 0.62;
  e.add(p);
  bones[A.skeleton.bones.findIndex((b) => b.name === (s ? 'eye_r' : 'eye_l'))].add(e);
}
const qa = new THREE.Quaternion(),
  qb = new THREE.Quaternion();
const model = {
  group,
  skeleton,
  look: { pupilBase: 0, pupil: null },
  applyPose(a: Pose, b: Pose, t: number) {
    for (let i = 0; i < bones.length; i++) {
      const o = i * 7;
      for (let k = 0; k < 3; k++) bones[i].position.setComponent(k, a.local[o + k] + (b.local[o + k] - a.local[o + k]) * t);
      bones[i].quaternion.copy(qa.fromArray(a.local, o + 3).slerp(qb.fromArray(b.local, o + 3), t));
    }
    for (let k = 0; k < 3; k++) group.position.setComponent(k, a.root[k] + (b.root[k] - a.root[k]) * t);
    group.quaternion.copy(qa.fromArray(a.root, 3).slerp(qb.fromArray(b.root, 3), t));
  },
} as unknown as CatModelApi;

/** 段・坂・台の世界 */
interface Box {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  tilt?: number;
}
const boxes: Box[] = [],
  scene = new THREE.Scene();
scene.background = new THREE.Color(0xe9e7e2);
scene.add(group, new THREE.HemisphereLight(0xffffff, 0x9a938a, 1.6));
const sun = new THREE.DirectionalLight(0xffffff, 2.6);
sun.position.set(-1.5, 3, 1.2);
scene.add(sun);
const grid = new THREE.GridHelper(20, 200, 0x8f8a82, 0xc9c5bd);
scene.add(grid);
const props = new THREE.Group();
scene.add(props);
const top = (b: Box, z: number) => b.h + (b.tilt ? (z - b.z) * b.tilt : 0);
const world: World & { spots: World['spots'] } = {
  ground(x, z, from, out: Ground) {
    out.y = 0;
    out.nx = 0;
    out.ny = 1;
    out.nz = 0;
    out.surface = 'floor';
    for (const b of boxes)
      if (Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2) {
        const y = top(b, z);
        if (y <= from && y > out.y) {
          out.y = y;
          const l = Math.hypot(1, b.tilt ?? 0);
          out.nz = -(b.tilt ?? 0) / l;
          out.ny = 1 / l;
        }
      }
    return out.y <= from;
  },
  collide(p, r) {
    return collide(boxes.filter((b) => !b.tilt).map((b) => ({ x: b.x, z: b.z, yaw: 0, hx: b.w / 2, hz: b.d / 2, y1: b.h, surface: 'wood' })), p, r);
  },
  spots: [] as World['spots'],
  lux: () => 400,
};
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
document.body.append(renderer.domElement);
renderer.setScissorTest(true);
const cam = new THREE.PerspectiveCamera(24, 1, 0.05, 60),
  DIR: Record<string, [number, number, number]> = {
    side: [1, 0.06, 0],
    right: [-1, 0.06, 0],
    front: [0.02, 0.1, 1],
    q: [0.75, 0.3, 0.8],
    back: [-0.05, 0.35, -1],
    top: [0.01, 1, 0.02],
    low: [1, -0.01, 0.15],
    q2: [1, 0.12, -0.35],
    rq: [-0.8, 0.12, 0.75],
  };

let cat = await Cat.create(model, world, '../cat/');
export interface Shot {
  boxes?: Box[];
  spots?: World['spots'];
  cues: [number, (string | number)[]][];
  times: number[];
  views: string[];
  size?: number;
  h?: number;
  cols?: number;
  still?: boolean;
  up?: number;
}
/** 決めた時刻に命令を出しながら進め、times のコマを views の向きで並べて描く */
(window as unknown as { sheet: unknown }).sheet = (s: Shot) => {
  boxes.length = 0;
  boxes.push(...(s.boxes ?? []));
  world.spots = s.spots ?? [];
  props.clear();
  for (const b of boxes) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.tilt ? 0.004 : b.h, b.d * Math.hypot(1, b.tilt ?? 0)), new THREE.MeshStandardMaterial({ color: 0xcfc8bb }));
    m.position.set(b.x, b.tilt ? b.h - 0.002 : b.h / 2, b.z);
    m.rotation.x = -Math.atan(b.tilt ?? 0);
    props.add(m);
  }
  cat.place(0, 0, 0, 0);
  const px = s.size ?? 200,
    n = s.times.length,
    cols = s.cols ?? n,
    rows = Math.ceil(n / cols) * s.views.length,
    H = s.h ?? 0.62;
  renderer.setSize(cols * px, rows * px);
  let t = 0,
    q = 0;
  const cues = [...s.cues],
    any = cat as unknown as Record<string, (...a: unknown[]) => unknown>;
  for (const [i, at] of s.times.entries()) {
    while (t < at - 1e-6) {
      while (cues.length && cues[0][0] <= t + 1e-6) {
        const [, [f, ...a]] = cues.shift()!;
        any[f as string](...a);
      }
      cat.update(TICK);
      t += TICK;
      q++;
    }
    scene.updateMatrixWorld(true);
    for (const [k, v] of s.views.entries()) {
      const [cx, cy, cz] = DIR[v],
        c = new THREE.Vector3(group.position.x, group.position.y + (s.up ?? H * 0.24), group.position.z),
        d = new THREE.Vector3(cx, cy, cz).normalize().multiplyScalar(H / 2 / Math.tan(THREE.MathUtils.degToRad(12)));
      if (!s.still) d.applyAxisAngle(new THREE.Vector3(0, 1, 0), new THREE.Euler().setFromQuaternion(group.quaternion, 'YXZ').y);
      cam.position.copy(c).add(d);
      cam.lookAt(c);
      const x = (i % cols) * px,
        y = (rows - 1 - (Math.floor(i / cols) * s.views.length + k)) * px;
      renderer.setViewport(x, y, px, px);
      renderer.setScissor(x, y, px, px);
      renderer.render(scene, cam);
    }
  }
  return !renderer.getContext().isContextLost();
};
(window as unknown as { ready: boolean }).ready = true;
