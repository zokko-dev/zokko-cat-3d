/** 間引きの準備。段階の網目（lod.ts）と軽量版（lite.ts）で、同じ見積もり方を使う */
import { readFileSync } from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer';
import { Pack } from '../src/cat/unpack.ts';

export interface MeshFile { morphs: string[]; morphScale: number; kinds: Record<string, number> }
export function readMesh(dir: string): Pack<MeshFile> {
  return new Pack<MeshFile>(JSON.parse(readFileSync(`${dir}/mesh.json`, 'utf8')), new Uint8Array(readFileSync(`${dir}/mesh.bin`)).buffer);
}

/** 体の三角形を count 枚まで減らす関数を作る。error は許す崩れ。戻り値は [残った番号, 崩れ] */
export async function thinner(mesh: Pack<MeshFile>): Promise<(index: Uint32Array, count: number, error: number) => [Uint32Array, number]> {
  await MeshoptSimplifier.ready;
  const vid = mesh.get<Uint32Array>('body.vid'), uv = mesh.get<Uint16Array>('body.uv'), pos = mesh.get('body.pos'), joint = mesh.get<Uint8Array>('body.joint'), weight = mesh.get<Uint8Array>('body.weight');
  const P = new Float32Array(vid.length * 3), A = new Float32Array(vid.length * 4);
  for (let i = 0; i < vid.length; i++) {
    const v = vid[i];
    P.set(pos.subarray(v * 3, v * 3 + 3), i * 3);
    // UV と、いちばん重い骨の重みを崩れの見積もりに入れる（関節の輪を残すため）
    A.set([uv[i * 2] / 65535, uv[i * 2 + 1] / 65535, weight[v * 4] / 255, joint[v * 4] / 97], i * 4);
  }
  return (index, count, error) => MeshoptSimplifier.simplifyWithAttributes(index, P, 3, A, 4, [0.4, 0.4, 0.08, 0.05], null, count * 3, error, ['Prune']);
}
