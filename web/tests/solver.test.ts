import { readFileSync } from 'node:fs';
import { Quaternion, Vector3 } from 'three';
import { expect, test } from 'vitest';
import { CTL_SIZE, CatSolver, Limb, channel, restCtl } from '../src/cat/CatSkeleton.ts';
import { motionJson } from './rig.ts';

const S = new CatSolver(motionJson.rig),
  flat = Array.from({ length: 4 }, () => ({ z: 0, n: new Vector3(0, 0, 1) }));

Limb.margin = 0.03; // numpy 側と同じ値で比べる
test('静止姿勢を解くと、ほぼ静止姿勢のまま（首だけは伸びきる手前で 2mm 縮む）', () => {
  S.solve(restCtl(motionJson.rig), flat);
  for (const [i, n] of S.rig.names.entries())
    if (!n.startsWith('tail')) {
      expect(S.P[i].distanceTo(S.H[i]), n).toBeLessThan(2.2e-3);
      expect(2 * Math.acos(Math.min(1, Math.abs(S.Q[i].w))) * 57.3, n).toBeLessThan(2.6);
    }
});

/** solved.json は tools/clips.py が動きの素材と同時に書く、scripts/catpose.py の solve() の答え */
interface Solved {
  clip: string;
  t: number;
  ctl: number[];
  P: [number, number, number][];
  Q: [number, number, number, number][];
}
const solved = JSON.parse(readFileSync(new URL('./solved.json', import.meta.url), 'utf8')) as Solved[];
test('scripts/catpose.py のソルバーと、骨の位置が 0.5mm 以内でそろう', () => {
  const S = new CatSolver(motionJson.rig),
    p = new Vector3(),
    q = new Quaternion(),
    worst: Record<string, { mm: number; deg: number; at: string }> = {};
  for (const r of solved) {
    const c = new Float64Array(CTL_SIZE);
    let i = 0;
    for (const [k, n] of motionJson.channels) {
      const o = channel(k);
      if (o !== undefined) c.set(r.ctl.slice(i, i + n), o);
      i += n;
    }
    S.solve(c, flat);
    const w = (worst[r.clip] ??= { mm: 0, deg: 0, at: '' });
    for (const [b, n] of S.rig.names.entries()) {
      if (/^(tail|fur)/.test(n)) continue; // 尾は CatTailPhysics が床に当てる
      const mm = S.P[b].distanceTo(p.fromArray(r.P[b])) * 1e3,
        deg = 2 * Math.acos(Math.min(1, Math.abs(S.Q[b].dot(q.fromArray(r.Q[b]).normalize())))) * 57.3;
      if (mm > w.mm) Object.assign(w, { mm, at: `${n} ${r.t}` });
      w.deg = Math.max(w.deg, deg);
    }
  }
  console.table(worst);
  for (const [k, w] of Object.entries(worst)) {
    expect(w.mm, `${k} ${w.at}`).toBeLessThan(0.5);
    expect(w.deg, k).toBeLessThan(1);
  }
});
