/** ほかのプロジェクトで猫だけを使う最小の例。src/cat と public/cat だけに頼る（http://127.0.0.1:5293/dev/minimal.html） */
import * as THREE from 'three/webgpu';
import { Cat } from '../src/cat/Cat';
import { CatModel } from '../src/cat/CatModel';
import type { World } from '../src/cat/types';

const renderer = new THREE.WebGPURenderer({ antialias: true }); // antialias は必須。毛先の薄さを 4 つの標本で表す
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.AgXToneMapping;
document.body.append(renderer.domElement);
await renderer.init();

const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 0.02, 50);
scene.background = new THREE.Color(0xb9c0c4);
const sun = new THREE.DirectionalLight(0xfff1dd, 4);
sun.position.set(1.5, 3, 2);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(2048);
Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2, near: 0.5, far: 8 });
const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20).rotateX(-Math.PI / 2), new THREE.MeshStandardNodeMaterial({ color: 0x8b9a78, roughness: 1 }));
floor.receiveShadow = true;
scene.add(sun, new THREE.HemisphereLight(0xdfeaf5, 0x8b8272, 2.2), floor);

/** 地面と物の問い合わせ。平らな床だけなら、これで足りる */
const world: World = {
  ground: (_x, _z, _from, out) => { Object.assign(out, { y: 0, nx: 0, ny: 1, nz: 0, surface: 'grass' }); return true; },
  collide: () => false,
  spots: [],
  lux: () => 5000,
  viewer: camera.position,
};

const model = await CatModel.load('/cat/', renderer);
model.keyLight = sun;
const cat = await Cat.create(model, world, '/cat/');
cat.setCoat('chatora');
scene.add(model.group);
await model.compile();
cat.move(1, 0.6, 0.55); // 向き (x, z) と速さ m/s。止めるときは move(0, 0, 0)
setTimeout(() => { cat.move(0, 0, 0); cat.sit(); }, 4000);

let last = 0;
await renderer.setAnimationLoop((now: number) => {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  const w = innerWidth, h = innerHeight, size = renderer.getSize(new THREE.Vector2());
  if (size.x !== w || size.y !== h) { renderer.setPixelRatio(Math.max(1.5, devicePixelRatio)); renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  cat.update(dt);
  const p = model.group.position;
  camera.position.set(p.x + 0.9, 0.45, p.z + 1.3);
  camera.lookAt(p.x, 0.15, p.z);
  camera.updateMatrixWorld();
  model.updateLod(camera, renderer.domElement.height); // 高さは実際に描く画素の数
  model.updateVisual(dt, now / 1000); // 毛の計算。render の直前に 1 回
  renderer.render(scene, camera);
});
