/**
 * 軽量版の猫。毛を絵に焼き込んだ体・ひげや爪・目だけを描く。骨・補正シェイプ・毛色・体格・目の動きは写実の版と同じで、違うのは、毛が 1 本ずつではないこと。
 * 素材（lite*）は約 0.6 MB で、毛 1 本ずつの計算もしないので、通信の遅い所や GPU の弱い機器に向く。
 */
import { Color, DetachedBindMode, Group, Matrix4, Mesh, SkinnedMesh, type BufferGeometry, type Material, type Scene, type Skeleton } from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import type { CatAssets } from './CatAssets';
import { COATS } from './CatConfig';
import { eyeballs, skinned, small, warm } from './CatGeometry';
import { CoatBake, bodyMaterial, eyeMaterial, partsMaterial, type EyeFrame, type LookUniforms, type PerCat } from './CatMaterials';
import type { CatLook } from './types';

/** 何匹でも共有する網目と材質 */
interface Shared { near: BufferGeometry; far: BufferGeometry; parts: BufferGeometry; eye: BufferGeometry; fur: Material; bits: Material }
const sharedOf = new WeakMap<CatAssets, Shared>();
function share(assets: CatAssets, webgpu: boolean): Shared {
  let s = sharedOf.get(assets);
  if (!s) sharedOf.set(assets, (s = { near: skinned(assets, 'body.index', true), far: skinned(assets, 'body.index2', false), parts: small(assets, 'parts', 1), eye: eyeballs(), fur: bodyMaterial(assets.textures, false), bits: partsMaterial(assets.mesh.meta.kinds, webgpu) }));
  return s;
}

export interface LiteHost { assets: CatAssets; look: LookUniforms; eyes: EyeFrame; skeleton: Skeleton; weights: number[]; webgpu: boolean }

export class CatLite {
  readonly group = new Group();
  /** 子猫の目を大きくするか。まぶたを広げる計算が無いので、しない */
  readonly close = false;
  private readonly bake: CoatBake;
  private readonly perCat: PerCat;
  private readonly near: SkinnedMesh;
  private readonly far: SkinnedMesh;
  private readonly parts: SkinnedMesh;
  private readonly eye: Mesh;
  private fresh = false;

  constructor({ assets, look, eyes, skeleton, weights, webgpu }: LiteHost) {
    const s = share(assets, webgpu), skin = (g: BufferGeometry, m: Material) => { const o = new SkinnedMesh(g, m); o.bindMode = DetachedBindMode; o.bind(skeleton, new Matrix4()); if (g.morphAttributes.position) o.morphTargetInfluences = weights; return o; };
    this.bake = new CoatBake(assets.textures, look);
    this.perCat = { bake: this.bake, skin: new Color(), furLength: 1, density: 1, fat: 0, shells: 1 };
    this.near = skin(s.near, s.fur);
    this.far = skin(s.far, s.fur);
    this.parts = skin(s.parts, s.bits);
    this.eye = new Mesh(s.eye, eyeMaterial(assets.textures, look, eyes, assets.skeleton.eye.limbus));
    for (const o of this.all) {
      o.userData.cat = this.perCat;
      o.frustumCulled = false;
      o.receiveShadow = true;
      this.group.add(o);
    }
    this.near.castShadow = this.far.castShadow = true;
    this.show(0);
  }
  private get all(): Mesh[] { return [this.near, this.far, this.parts, this.eye]; }

  /** fat はふくらみ (m) */
  setLook(look: CatLook, furLength: number, fat: number, repaint = true): void {
    this.perCat.skin.setRGB(...COATS[look.coat].skin);
    this.perCat.furLength = furLength;
    this.perCat.fat = fat;
    if (repaint) this.fresh = false;
  }

  /** 距離の段階。もともと軽いので、描画品質を下げても、近くでは粗くしない（CatModel.updateLod） */
  show(distance: number): void {
    this.far.visible = distance >= 3;
    this.near.visible = this.parts.visible = !this.far.visible;
  }

  update(renderer: WebGPURenderer): void {
    if (this.fresh) return;
    this.bake.render(renderer);
    this.fresh = true;
  }

  /** すべての段階の材質を先に作っておく */
  async compile(renderer: WebGPURenderer, scene: Scene): Promise<void> {
    this.update(renderer);
    await warm(renderer, this.group, this.all, scene);
  }

  stats(): { triangles: number; drawCalls: number } {
    const on = this.all.filter((o) => o.visible);
    return { triangles: on.reduce((n, o) => n + o.geometry.index!.count / 3, 0), drawCalls: on.length };
  }

  dispose(): void {
    this.bake.dispose();
    (this.eye.material as Material).dispose();
  }
}
