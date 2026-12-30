/** 描画だけを確かめる頁。?view=side&coat=mike&q=ultra&clip=Walk&t=0.3 のように指定し、window.shot(...) からも変えられる。 */
import { AgXToneMapping, Color, Mesh, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, Scene, Vector3 } from 'three';
import { GPUTimer, MeshStandardNodeMaterial, WebGPURenderer } from 'three/webgpu';
import { CatModel } from '../src/cat/CatModel';
import type { CatLook, CoatId, Pose, Quality } from '../src/cat/types';
import { Light, type RigId, type TimeId } from '../src/viewer/Light';

interface Shot extends Partial<CatLook> { view?: string; q?: Quality; clip?: string; t?: number; time?: TimeId; rig?: RigId; turn?: number; wind?: number; puff?: number; dist?: number; bg?: number; crowd?: string }
interface Clips { clips: Record<string, { loop: boolean; speed: number; frames: number; offset: number }>; fps: number; moving: number[] }

/** [カメラ, 注視点, 画角]。猫は原点で +Z を向く。near の物は両目のまん中からのずれ */
const VIEWS: Record<string, [number[], number[], number]> = {
  side: [[1.55, 0.3, 0.02], [0, 0.17, -0.03], 22], quarter: [[0.85, 0.42, 1.2], [0, 0.16, 0.02], 22], front: [[0.05, 0.3, 1.5], [0, 0.17, 0], 20], back: [[-0.7, 0.5, -1.3], [0, 0.16, -0.05], 22],
  flank: [[0.55, 0.32, -0.02], [0, 0.22, -0.02], 24], paw: [[0.25, 0.1, 0.45], [0.04, 0.03, 0.18], 20], top: [[0.01, 1.7, 0.0], [0, 0.1, 0], 24], tail: [[0.7, 0.4, -0.7], [0, 0.22, -0.32], 24], far: [[3.2, 1.0, 3.2], [0, 0.15, 0], 26],
};
const NEAR: typeof VIEWS = {
  face: [[0.02, 0.02, 0.55], [0, -0.005, 0], 17], half: [[0.36, 0.05, 0.42], [0, -0.01, -0.02], 17], profile: [[0.6, 0.02, 0.03], [0, -0.01, -0.03], 17], eye: [[0.075, 0.01, 0.2], [0.02, 0, 0], 11], eyeside: [[0.2, 0.01, 0.06], [0.02, 0, 0], 11], nose: [[0.05, -0.01, 0.2], [0, -0.03, 0], 14], ear: [[0.12, 0.08, 0.3], [0.03, 0.055, -0.03], 15],
};
const params = new URLSearchParams(location.search), info = document.querySelector<HTMLElement>('#info')!;
const renderer = new WebGPURenderer({ antialias: true, forceWebGL: params.has('webgl') });
renderer.setPixelRatio(Number(params.get('dpr') ?? devicePixelRatio));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = AgXToneMapping;
renderer.shadowMap.enabled = true;
document.body.append(renderer.domElement);
await renderer.init();
renderer.frameAutoUpdate = false;

const scene = new Scene(), camera = new PerspectiveCamera(26, innerWidth / innerHeight, 0.03, 40), light = new Light(scene);
const floor = new Mesh(new PlaneGeometry(40, 40).rotateX(-Math.PI / 2), new MeshStandardNodeMaterial({ color: 0xcccccc, roughness: 0.95 }) as unknown as MeshStandardMaterial);
floor.receiveShadow = true;
scene.add(floor);

const [model, clips, frames] = await Promise.all([
  CatModel.load('/cat/', renderer),
  fetch('/dev/clips.json').then((r) => r.json() as Promise<Clips>),
  fetch('/dev/clips.bin').then((r) => r.arrayBuffer()),
]);
model.keyLight = light.key;
scene.add(model.group);

const bones = model.skeleton.bones.length, blank = (): Pose => ({ local: new Float32Array(bones * 7), root: new Float32Array([0, 0, 0, 0, 0, 0, 1]), morphs: {} });
const a = blank(), b = blank(), rest = model.skeleton.bones.map((o) => o.position.toArray());
function sample(pose: Pose, name: string, frame: number): void {
  const c = clips.clips[name], q = new Int16Array(frames, c.offset, c.frames * bones * 4), n = clips.moving.length * 3 + 2, p = new Float32Array(frames.slice(c.offset + q.byteLength, c.offset + q.byteLength + c.frames * n * 4));
  for (let i = 0; i < bones; i++) {
    pose.local.set(rest[i], i * 7);
    for (let k = 0; k < 4; k++) pose.local[i * 7 + 3 + k] = q[(frame * bones + i) * 4 + k] / 32767;
  }
  clips.moving.forEach((i, k) => pose.local.set(p.subarray(frame * n + k * 3, frame * n + k * 3 + 3), i * 7));
  pose.morphs.breathe = p[frame * n + n - 2];
  pose.morphs.pupil_dilate = p[frame * n + n - 1];
}
const state: Shot = { view: 'quarter', q: 'ultra', clip: 'Idle', t: 0, time: 'studio', rig: 'soft', turn: 0 };
const look = new Vector3(), eyes = new Vector3(), from = new Vector3(), eyeBones = model.skeleton.bones.filter((o) => /^eye_/.test(o.name));
let clock = 0;
function pose(t: number): void {
  const c = clips.clips[state.clip!], f = c.loop ? (t * clips.fps) % (c.frames - 1) : Math.min(t * clips.fps, c.frames - 1.001), i = Math.floor(f);
  sample(a, state.clip!, i);
  sample(b, state.clip!, i + 1);
  a.morphs.puff = b.morphs.puff = state.puff ?? 0;
  model.applyPose(a, b, f - i);
}
function draw(dt: number): void {
  clock += dt;
  renderer.updateFrame(dt);
  const [at, to, fov] = VIEWS[state.view!] ?? NEAR[state.view!];
  camera.fov = fov;
  camera.position.fromArray(at);
  look.fromArray(to);
  if (state.view! in NEAR) { eyes.set(0, 0, 0); for (const o of eyeBones) eyes.addScaledVector(from.setFromMatrixPosition(o.matrixWorld), 0.5); camera.position.add(eyes); look.add(eyes); }
  if (state.dist) camera.position.sub(look).multiplyScalar(state.dist).add(look);
  camera.lookAt(look);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  light.follow(model.group.position);
  for (const m of [model, ...crowd]) { m.updateLod(camera, renderer.domElement.height); m.updateVisual(dt, clock); }
  renderer.render(scene, camera);
}
function apply(s: Shot): void {
  Object.assign(state, s);
  const { coat, pattern, furLength, furDensity, build, kitten, eye, pupil } = s, l = Object.fromEntries(Object.entries({ coat, pattern, furLength, furDensity, build, kitten, eye, pupil }).filter(([, v]) => v !== undefined));
  model.setLook({ pupilBase: 0, ...l }); // Blender の見本と同じ、本物の開き
  model.setQuality(state.q!);
  model.wind = state.wind ?? 0.25;
  light.set(state.time!, state.rig!, state.turn!, 1);
  renderer.toneMappingExposure = light.exposure;
  scene.background = state.bg === undefined ? light.floorColor : new Color(state.bg);
  floor.visible = state.bg === undefined;
}
/** まわりに別の毛色の猫を並べる（素材と材質の共有の確認） */
const crowd: CatModel[] = [];
async function gather(coats: string): Promise<void> {
  for (const c of crowd.splice(0)) c.dispose();
  for (const [i, coat] of coats.split(',').entries()) {
    const other = await CatModel.load('/cat/', renderer);
    other.setLook({ coat: coat as CoatId });
    a.root[0] = b.root[0] = ((i % 5) - 2) * 0.42; a.root[2] = b.root[2] = -0.9 - Math.floor(i / 5) * 0.8;
    other.applyPose(a, b, 0);
    a.root[0] = b.root[0] = a.root[2] = b.root[2] = 0;
    other.keyLight = light.key;
    scene.add(other.group);
    crowd.push(other);
  }
}
/** 撮影用: 指定の姿で止め、毛の揺れが落ち着くまで進めて 1 枚描く */
async function shot(s: Shot): Promise<object> {
  apply(s);
  if (s.crowd !== undefined) await gather(s.crowd);
  for (let i = 0; i < 6; i++) { pose(state.t!); draw(1 / 60); }
  await new Promise((r) => requestAnimationFrame(r));
  return crowd.length ? { ...model.stats(), crowd: crowd.map((m) => m.stats().lod).join('') } : model.stats();
}
/** GPU の時間 (ms)。n 枚の中央値 */
async function measure(s: Shot, n = 40): Promise<object> {
  await shot(s);
  const timer = new GPUTimer(renderer), out: number[] = [];
  for (let i = 0; i < n; i++) {
    pose(state.t! + i / 60);
    timer.begin();
    draw(1 / 60);
    // 計時の結果は、フレームを進めたときに読み戻される
    let r: { delta: number } | null | undefined;
    void timer.end().then((v) => (r = v as { delta: number } | null));
    for (let k = 0; r === undefined && k < 60; k++) { await new Promise((q) => requestAnimationFrame(q)); renderer.updateFrame(0); }
    if (r) out.push(r.delta);
  }
  out.sort((x, y) => x - y);
  return { ...model.stats(), gpu: out[out.length >> 1], worst: out.at(-1) };
}
const coatColors = async (n: number) => { await shot({ view: 'half', q: 'ultra' }); return model.readColors(n); };
Object.assign(window, { shot, measure, coatColors, model, renderer, scene });
const num = (k: string) => (params.has(k) ? Number(params.get(k)) : undefined);
apply(Object.fromEntries(Object.entries({ view: params.get('view') ?? undefined, q: params.get('q') ?? undefined, clip: params.get('clip') ?? undefined, coat: params.get('coat') ?? undefined, t: num('t') }).filter(([, v]) => v !== undefined)) as Shot);
pose(0);
await model.compile();
document.body.dataset.ready = '1';
if (params.has('play')) {
  let last = performance.now(), n = 0, since = last;
  renderer.setAnimationLoop((now: number) => {
    pose(clock);
    draw(Math.min(0.05, (now - last) / 1000));
    last = now;
    if (++n % 30 === 0) { info.textContent = `${((30 * 1000) / (now - since)).toFixed(0)} fps  ${JSON.stringify(model.stats())}`; since = now; }
  });
}
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; });
