/** 体の作りから見た検査：脚のたたみ方、足の幅、背骨の折れ、膝の向き、瞬き、目配り。qa/check_anatomy.py と同じ測り方 */
import { Quaternion, Vector3 } from 'three';
import { describe, expect, test } from 'vitest';
import type { Cat } from '../src/cat/Cat.ts';
import { type Ctl, K, KS, SCALE } from '../src/cat/CatSkeleton.ts';
import { Ground3, makeCat } from './rig.ts';

const MM = SCALE * 1000,
  DEG = 180 / Math.PI,
  u = new Vector3(),
  v = new Vector3(),
  q = new Quaternion();
/** 解く前の制御値 */
const ctl = (cat: Cat) => (cat as unknown as { c: Ctl }).c;
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
function corr(a: number[], b: number[]) {
  const x = mean(a),
    y = mean(b);
  return mean(a.map((k, i) => (k - x) * (b[i] - y))) / Math.sqrt(mean(a.map((k) => (k - x) ** 2)) * mean(b.map((k) => (k - y) ** 2)));
}
/** b で折れる角度（度。180 = まっすぐ） */
function bend(cat: Cat, a: string, b: string, c: string) {
  const { P, id } = cat.solver;
  return u.subVectors(P[id[a]], P[id[b]]).angleTo(v.subVectors(P[id[c]], P[id[b]])) * DEG;
}
/** 背骨 1 関節の、いちばん大きい横折れ（度） */
function side(cat: Cat) {
  const { Q, id } = cat.solver,
    chain = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'chest'];
  return Math.max(
    ...chain.slice(1).map((b, i) => {
      const { x, y, z, w } = q.copy(Q[id[chain[i]]]).conjugate().multiply(Q[id[b]]);
      return Math.abs(Math.atan2(-2 * (x * y - z * w), 1 - 2 * (x * x + z * z))) * DEG;
    }),
  );
}
/** 向き yaw（度）へ進ませる */
const head = (cat: Cat, yaw: number, speed: number) => cat.move(Math.sin(yaw / DEG), Math.cos(yaw / DEG), speed);

describe('後脚の遊脚', () => {
  for (const [name, speed] of [
    ['忍び', 0.22],
    ['歩き', 0.48],
    ['小走り', 0.95],
    ['走り', 3.2],
    ['疾走', 4.7],
  ] as const)
    test(`${name}：膝が曲がるとき飛節も一緒に曲がる`, () => {
      const { cat } = makeCat();
      cat.move(0, 1, speed);
      cat.debug.step(360);
      const hock: number[] = [],
        same: number[] = [],
        knee: number[] = [];
      for (const s of [0, 1]) {
        const t = s ? '_r' : '_l',
          f = cat.debug.feet[s];
        let a: number[] = [],
          b: number[] = [],
          whole = false;
        for (let n = 0; n < 480; n++) {
          cat.debug.step(1);
          if (!f.planted) {
            a.push(bend(cat, 'thigh' + t, 'calf' + t, 'foot' + t));
            b.push(bend(cat, 'calf' + t, 'foot' + t, 'toes' + t));
          } else if (a.length) {
            if (whole) {
              const i = a.indexOf(Math.min(...a));
              knee.push(a[i]);
              hock.push(b[i]);
              same.push(corr(a, b));
            }
            whole = true;
            a = [];
            b = [];
          }
        }
      }
      console.log(`${name}: 膝が最も曲がるとき 膝 ${mean(knee).toFixed(0)}度 飛節 ${mean(hock).toFixed(0)}度（最大 ${Math.max(...hock).toFixed(0)}） 動きの相関 最小 ${Math.min(...same).toFixed(2)}`);
      expect(hock.length).toBeGreaterThan(3);
      expect(Math.max(...hock)).toBeLessThan(130);
      expect(Math.min(...same)).toBeGreaterThan(0.5);
      expect(Math.min(...knee)).toBeGreaterThan(38);
    });
});

test('歩きと小走りは、後足のほうを狭く、ほぼ 1 本の線の上に置く', () => {
  for (const speed of [0.48, 0.95]) {
    const { cat } = makeCat(),
      w: number[][] = [[], []];
    cat.move(0, 1, speed);
    cat.debug.step(300);
    for (let n = 0; n < 480; n++) {
      cat.debug.step(1);
      cat.debug.feet.forEach((f, i) => f.planted && w[i > 1 ? 0 : 1].push(Math.abs(f.x) * 2000));
    }
    const [front, hind] = w.map(mean);
    console.log(`${speed}m/s: 足の左右の幅 前 ${front.toFixed(1)}mm 後 ${hind.toFixed(1)}mm`);
    expect(Math.abs(front - 35)).toBeLessThan(5);
    expect(Math.abs(hind - 26)).toBeLessThan(5);
    expect(hind).toBeLessThan(front);
  }
});

test('曲がるとき、背骨が 1 か所で折れない', () => {
  for (const [rate, speed] of [
    [45, 0.48],
    [90, 0.48],
    [130, 0.48],
    [170, 0.48],
    [170, 0.95],
    [85, 3.2],
  ]) {
    const { cat } = makeCat();
    let worst = 0;
    for (let n = 0; n < 960; n++) {
      head(cat, (rate * n) / 120, speed);
      cat.debug.step(1);
      worst = Math.max(worst, side(cat));
    }
    console.log(`旋回 ${rate}度/秒 ${speed}m/s: 1 関節の横折れ ${worst.toFixed(1)}度`);
    expect(worst).toBeLessThan(20);
  }
});

/** 右の数は、骨の計算を直す前の版（コミット 0ac7893）を同じ種・同じ入力で測った、1m あたりの足滑り (mm) */
test('でたらめに向きを変えても、足滑りは増えず、背骨は折れない', () => {
  for (const [speeds, slip] of [
    [[0.48], 4.75],
    [[0.48, 0.95], 2.2],
    [[0.48, 0.95, 3.2], 1.38],
  ] as const) {
    let sum = 0,
      go = 0,
      top = 0,
      worst = 0;
    for (let seed = 1; seed <= 16; seed++) {
      const { cat } = makeCat();
      let s = seed * 7919,
        next = 0;
      const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
      for (let n = 0; n < 7200; n++) {
        if (n / 120 >= next) {
          next = n / 120 + 0.4 + 1.6 * r();
          head(cat, r() * 360, r() < 0.15 ? 0 : speeds[Math.floor(r() * speeds.length)]);
        }
        cat.debug.step(1);
        go += cat.debug.speed / 120;
        worst = Math.max(worst, side(cat));
        for (const f of cat.debug.feet)
          if (f.planted) {
            sum += (f.slip / 120) * 1000;
            top = Math.max(top, (f.slip / 120) * 1000);
          }
      }
    }
    console.log(`${speeds.join('・')}m/s: ${go.toFixed(0)}m 進んで、足滑り 1m あたり ${(sum / go).toFixed(2)}mm（1 刻みの最大 ${top.toFixed(1)}mm） 背骨の横折れ ${worst.toFixed(1)}度`);
    expect(sum / go).toBeLessThan(slip);
    expect(worst).toBeLessThan(21);
  }
});

test('座る・伏せる・香箱では、膝が股関節より外にある', () => {
  for (const pose of ['Sit', 'LieDown', 'Loaf']) {
    const { cat } = makeCat(),
      { P, Q, id } = cat.solver;
    cat.play(pose);
    cat.debug.step(1200);
    let out = 99;
    for (let n = 0; n < 240; n++) {
      cat.debug.step(1);
      q.copy(Q[id.pelvis]).conjugate();
      for (const s of [0, 1]) {
        const t = s ? '_r' : '_l';
        out = Math.min(out, u.subVectors(P[id['calf' + t]], P[id['thigh' + t]]).applyQuaternion(q).x * (s ? -MM : MM));
      }
    }
    console.log(`${pose}: 膝は股関節より ${out.toFixed(1)}mm 外`);
    expect(out).toBeGreaterThan(0);
  }
});

test('忍び足は、目が肩甲骨の上端より低く、胴の揺れが小さい', () => {
  const run = (speed: number) => {
    const { cat } = makeCat(),
      { H, P, Q, id, rig } = cat.solver,
      eye = new Vector3().fromArray(rig.eye_c).setX(0).sub(H[id.head]),
      turn: number[] = [],
      gap: number[] = [];
    cat.move(0, 1, speed);
    cat.debug.step(360);
    for (let n = 0; n < 480; n++) {
      cat.debug.step(1);
      const blade = Math.max(P[id.clavicle_l].z, P[id.clavicle_r].z);
      gap.push((blade - v.copy(eye).applyQuaternion(Q[id.head]).add(P[id.head]).z) * MM);
      v.set(0, -1, 0).applyQuaternion(Q[id.pelvis]);
      turn.push(Math.atan2(v.x, -v.y) * DEG);
    }
    return { low: Math.min(...gap), swing: Math.max(...turn) - Math.min(...turn) };
  };
  const stalk = run(0.22),
    walk = run(0.48);
  console.log(`忍び足: 目は肩甲骨より ${stalk.low.toFixed(0)}mm 以上低い  骨盤の振り ${stalk.swing.toFixed(1)}度（歩き ${walk.swing.toFixed(1)}度）`);
  expect(stalk.low).toBeGreaterThan(5);
  expect(stalk.swing).toBeLessThan(walk.swing * 0.6);
});

/** seconds 秒のあいだに、両目が 6 割より閉じて、また開いた回数 */
function blinks(cat: Cat, seconds: number, each?: (n: number) => void) {
  const c = ctl(cat);
  let k = 0,
    shut = false;
  for (let n = 0; n < seconds * 120; n++) {
    each?.(n);
    cat.debug.step(1);
    const b = Math.min(c[KS.blink[0]], c[KS.blink[1]]);
    if (b > 0.62 && !shut) k++;
    shut = b > (shut ? 0.4 : 0.62);
  }
  return k;
}
test('瞬きは毎分 3〜7 回ほど（人の 4 分の 1）', () => {
  for (const [name, begin, speed] of [
    ['待機', 'Idle', 0],
    ['座り', 'Sit', 0],
    ['歩き', '', 0.48],
  ] as const) {
    const all: number[] = [];
    for (let seed = 1; seed <= 6; seed++) {
      const { cat } = makeCat(),
        inner = cat as unknown as { dice: { seed(s: number): void }; mind: { told(s: number): void } };
      inner.dice.seed(seed * 977);
      if (begin) cat.play(begin);
      cat.debug.step(600);
      all.push(
        blinks(cat, 120, (n) => {
          if (speed) cat.move(0, 1, speed);
          else if (n % 120 === 0) inner.mind.told(60); // 気ままに別の仕草を始めないようにする
        }) / 2,
      );
    }
    console.log(`${name}: 瞬き 毎分 ${all.join(' ')}  平均 ${mean(all).toFixed(1)}`);
    expect(Math.max(...all)).toBeLessThan(8);
    expect(mean(all)).toBeGreaterThan(3);
    expect(mean(all)).toBeLessThan(7);
  }
});
test('ゆっくりした瞬きは、半分閉じるのを 2 回はさんでから、0.5 秒より長く閉じる', () => {
  const { cat } = makeCat(),
    c = ctl(cat);
  cat.play('LieDown');
  cat.debug.step(1200);
  cat.purr();
  const b: number[] = [];
  for (let n = 0; n < 720; n++) {
    cat.debug.step(1);
    b.push(c[KS.blink[0]]);
  }
  const full = b.findIndex((x) => x > 0.95),
    half = b.slice(0, full).filter((x, i, a) => i > 0 && i < a.length - 1 && x > 0.4 && x >= a[i - 1] && x > a[i + 1]).length;
  expect(half).toBe(2);
  expect(b.filter((x) => x > 0.95).length / 120).toBeGreaterThan(0.5);
});

test('歩きながら、ときどきよそへ目をやる。目が先に、頭は遅れて 30 度ほどまで。走りと忍び足ではしない', () => {
  const look = (speed: number, spots = false) => {
    const w = new Ground3();
    if (spots) w.spots = Array.from({ length: 12 }, (_, i) => ({ kind: 'perch' as const, x: i % 2 ? 1.1 : -1, y: 0.35, z: 2.5 * i, nx: 0, nz: -1, height: 0.35 }));
    const { cat } = makeCat(w),
      { Q, id } = cat.solver,
      c = ctl(cat);
    let far = 0,
      times = 0,
      lag = 0,
      eyeAt = -1,
      out = false;
    for (let n = 0; n < 7200; n++) {
      cat.move(0, 1, speed);
      cat.debug.step(1);
      if (n < 240) continue;
      v.set(0, -1, 0).applyQuaternion(Q[id.head]);
      const a = Math.abs(Math.atan2(v.x, -v.y)) * DEG;
      far = Math.max(far, a);
      if (Math.abs(c[K.eye]) < 10 && a < 6) eyeAt = -1;
      else if (eyeAt < 0) eyeAt = n;
      if (a > 9 && !out) {
        times++;
        if (n - eyeAt < 60) lag += (n - eyeAt) / 120;
      }
      out = a > (out ? 5 : 9);
    }
    return { far, times, lag: lag / Math.max(1, times) };
  };
  const walk = look(0.48),
    near = look(0.48, true),
    trot = look(0.95),
    run = look(3.2),
    stalk = look(0.22);
  for (const [n, r] of Object.entries({ 歩き: walk, 物の間: near, 小走り: trot, 走り: run, 忍び: stalk })) console.log(`${n}: 58 秒で ${r.times} 回 頭の最大 ${r.far.toFixed(0)}度 頭の遅れ ${r.lag.toFixed(2)}秒`);
  for (const r of [walk, near]) {
    expect(r.times).toBeGreaterThan(6);
    expect(r.times).toBeLessThan(20);
    expect(r.far).toBeGreaterThan(18);
    expect(r.far).toBeLessThan(37);
    expect(r.lag).toBeGreaterThan(0.08);
  }
  expect(trot.far).toBeLessThan(20);
  expect(run.far).toBeLessThan(10);
  expect(stalk.far).toBeLessThan(10);
});
