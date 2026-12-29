/** three/tsl の入口。TSL の型は組み合わせが深く、式の途中では役に立たないので any で受ける。 */
import * as TSL from 'three/tsl';
import { Node, type NodeBuilder } from 'three/webgpu';

export type N = any;
export const T = TSL as unknown as Record<string, N>;
const { Fn, float, uint } = T;

/** 三次のなめらかな段。端の順が逆でもよい（WGSL の smoothstep は逆順を許さない） */
export const ss = (a: N, b: N, x: N): N => {
  const t = float(x).sub(a).div(float(b).sub(a)).clamp(0, 1);
  return t.mul(t).mul(float(3).sub(t.mul(2)));
};
/** u32 の中の 8 ビット → 0-1 */
export const byte = (w: N, i: number): N => float(w.shiftRight(uint(i * 8)).bitAnd(uint(255))).div(255);
/** 整数 → 0-1 の乱数 */
export const hash = Fn(([n]: N[]) => {
  const s = uint(n).mul(uint(747796405)).add(uint(2891336453)).toVar();
  s.assign(s.shiftRight(s.shiftRight(uint(28)).add(uint(4))).bitXor(s).mul(uint(277803737)));
  return float(s.shiftRight(uint(22)).bitXor(s).bitAnd(uint(0xffffff))).div(0xffffff);
});

/**
 * 薄い毛を、4 つの標本のうちいくつを塗るかで表す（WebGPU だけ）。alphaToCoverage は同じ薄さなら必ず同じ標本を選ぶので、
 * 薄い毛を何本重ねても向こうが透ける。turn (0-1) を毛ごと・画素ごとに変えて、塗る標本をばらけさせる。
 */
class CoverNode extends Node {
  constructor(private readonly alpha: N, private readonly turn: N) { super('void'); }
  override generate(builder: NodeBuilder): string {
    const b = builder as N, bit = (i: number) => T.select(T.fract(this.turn.add(i / 4)).lessThan(this.alpha), uint(1 << i), uint(0));
    b.addLineFlowCode(`output.${b.getBuiltin('sample_mask', 'cover', 'u32', 'output')} = ${bit(0).bitOr(bit(1)).bitOr(bit(2)).bitOr(bit(3)).build(b, 'u32')}`, this);
    return '';
  }
}
export const cover = (alpha: N, turn: N): N => T.nodeObject(new CoverNode(alpha, turn));
