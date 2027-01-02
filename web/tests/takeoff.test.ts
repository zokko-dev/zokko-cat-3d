/** 溜めない跳躍と跳び降りの踏み切り：もたつかないこと、勢いを殺さないこと、脚で跳んだように見えること */
import { Vector3 } from 'three';
import { describe, expect, test } from 'vitest';
import { SCALE } from '../src/cat/CatSkeleton.ts';
import { HIGH, LANDING, PLATFORMS, type Solid } from '../src/viewer/Solids.ts';
import { Lab, StageWorld } from './lab.ts';

const lab = new Lab(new StageWorld(), { skin: 5 }),
  [SHELF, CHEST, TALLER] = HIGH,
  [LOW, MID] = PLATFORMS;

interface Scene {
  /** 始まりの (x, z, yaw, y) */ at: [number, number, number, number?];
  /** 押し続ける向きと速さ */ go?: [number, number, number];
  /** 跳ぶキーを 0.1 秒だけ押す時刻。無ければ、縁へ歩いて降りる */ tap?: number;
}
/** 踏み切るまでと、踏み切りの形を測る */
function leap(name: string, { at: [x, z, yaw, y = 0], go, tap }: Scene) {
  const { cat } = lab,
    { P, id } = cat.solver,
    com = new Vector3(),
    was = new Vector3(),
    thigh = new Vector3(),
    shin = new Vector3(),
    r = { /** 押してから、または縁に気づいてから離れるまで */ wait: 0, /** そのうち、体がほぼ止まっていた長さ */ dead: 0, /** 踏み切るまでの、いちばん遅い前向きの速さ */ slow: 9, /** 離れるときの膝の角度 */ knee: 0, /** 蹴る間に、腰がしゃがみの高さより沈んだ量 (mm) */ sag: 0, tall: y };
  let from = tap ?? -1,
    still = 0,
    off = 0,
    seat = 9,
    hips = 9;
  lab.place(x, z, yaw, y);
  lab.run(tap === undefined ? 4.5 : tap + 2.6, (t) => {
    const flying = cat.debug.feet.every((f) => !f.planted) && cat.debug.action === 'Jump';
    if (go) cat.move(go[0], go[1], off ? 0 : go[2]);
    if (tap !== undefined && Math.abs(t - tap) < 0.004) cat.charge(true);
    if (tap !== undefined && Math.abs(t - tap - 0.1) < 0.004) cat.charge(false);
    com.addVectors(P[id.pelvis], P[id.chest]).multiplyScalar(SCALE / 2);
    const v = was.distanceTo(com) * 120,
      ahead = Math.hypot(com.x - was.x, com.y - was.y) * 120;
    was.copy(com);
    if (from < 0 && cat.debug.action === 'Jump') from = t - 0.35; // 縁では、しゃがみ始めの少し前から数える
    if (from < 0 || t < from || off) return;
    still = v < 0.05 ? still + 1 / 120 : 0;
    r.dead = Math.max(r.dead, still);
    if (t > from + 0.05) r.slow = Math.min(r.slow, ahead);
    const hip = P[id.pelvis].z * SCALE,
      toes = Math.max(P[id.toes_l].z, P[id.toes_r].z) * SCALE - y;
    if (cat.debug.action === 'Jump') {
      if (hip < hips) seat = hips = hip;
      else if (hip > hips + 0.004) r.sag = Math.max(r.sag, (seat - hip) * 1000);
    }
    // 踏み替えで足がそろって浮く間は除く。降りるときは腰が上がらず、先に手が台より下へ出る。
    const reaching = cat.debug.feet.slice(2).every((f) => f.y < y - 0.04);
    if (flying && toes > 0.022 && (hip > hips + 0.03 || hip < y || reaching)) {
      off = t;
      r.wait = t - from;
      for (const s of ['_l', '_r']) r.knee = Math.max(r.knee, (thigh.subVectors(P[id['thigh' + s]], P[id['calf' + s]]).angleTo(shin.subVectors(P[id['foot' + s]], P[id['calf' + s]])) * 180) / Math.PI);
    }
  });
  r.tall = lab.where[1];
  console.log(`${name.padEnd(16)} 離れるまで ${r.wait.toFixed(2)}s  止まり ${r.dead.toFixed(2)}s  最も遅い ${r.slow.toFixed(2)}m/s  膝 ${r.knee.toFixed(0)}度\n   ${lab.line('')}`);
  expect(off, '跳ばなかった').toBeGreaterThan(0);
  expect(r.dead, '踏み切る前に止まっている').toBeLessThan(0.07);
  expect(lab.peak.pen.value, lab.peak.pen.at).toBeLessThan(8);
  expect(lab.peak.slip.value, lab.peak.slip.at).toBeLessThan(1.5);
  return r;
}

describe('立ったまま短く押す', () => {
  for (const [name, at, top, most] of [
    ['前へ', [-4, -4, 90], 0, 0.4],
    ['34cm の台へ', [LOW.x, -1.45, 0], LOW.y1, 0.42],
    ['64cm の台へ', [MID.x, -1.65, 0], MID.y1, 0.46],
    ['1.0m から下へ', [SHELF.x, SHELF.z, 180, SHELF.y1], 0, 0.5],
    ['1.75m から下へ', [CHEST.x, CHEST.z, 180, CHEST.y1], 0, 0.55],
  ] as [string, Scene['at'], number, number][])
    test(name, () => {
      const r = leap(name, { at, tap: 0.5 });
      expect(r.wait).toBeLessThan(most);
      expect(r.tall).toBeCloseTo(top, 1);
      // 上や前へは、後ろ脚が伸びきって離れる
      if (top >= (at[3] ?? 0)) {
        expect(r.knee).toBeGreaterThan(135);
        expect(r.sag).toBeLessThan(10);
      }
    });
});

describe('進みながら短く押すと、止まらずに踏み切る', () => {
  for (const [name, at, speed, tap, top, slow] of [
    ['歩いて前へ', [-4, -4, 90], 0.48, 1.6, 0, 0.12],
    ['小走りで前へ', [-4, -4, 90], 0.95, 1.6, 0, 0.25],
    ['歩いて台へ', [0, -0.45, 90], 0.48, 1.8, LOW.y1, 0.1],
    ['小走りで台へ', [-0.6, -0.45, 90], 0.95, 1.6, LOW.y1, 0.2],
    ['走って台へ', [-1.6, -0.45, 90], 3.2, 1.1, LOW.y1, 0.4],
  ] as [string, Scene['at'], number, number, number, number][])
    test(name, () => {
      const r = leap(name, { at, go: [1, 0, speed], tap });
      expect(r.wait).toBeLessThan(0.7);
      expect(r.slow).toBeGreaterThan(slow);
      expect(r.tall).toBeCloseTo(top, 1);
    });
});

describe('縁へ歩き続けると、立ち止まらずに降りる', () => {
  for (const [name, at, speed] of [
    ['44cm', [LANDING.x, LANDING.z, 180, LANDING.y1], 0.48],
    ['44cm 小走り', [LANDING.x, LANDING.z + 0.2, 180, LANDING.y1], 0.95],
    ['1.0m', [SHELF.x, SHELF.z + 0.1, 180, SHELF.y1], 0.48],
    ['1.4m', [TALLER.x, TALLER.z + 0.1, 180, TALLER.y1], 0.48],
  ] as [string, Scene['at'], number][])
    test(name, () => {
      expect(leap(name, { at, go: [0, -1, speed] }).tall).toBeCloseTo(0, 1);
    });
  test('押すのをやめれば、縁で止まって降りない', () => {
    lab.place(LANDING.x, LANDING.z, 180, LANDING.y1);
    lab.run(3, (t) => lab.cat.move(0, -1, t < 0.18 ? 0.48 : 0));
    expect(lab.where[1]).toBeCloseTo(LANDING.y1, 2);
  });
});

describe('台へは縁のすぐ奥に手を着き、前脚で支えながら腰を引き上げる', () => {
  for (const [height, yaw, charged] of [[0.34, 0, false], [0.64, -0.2, false], [1, 0, true]] as const) {
    test(`${height}m の台`, () => {
      const box = { x: 0, z: 0.32, hx: 0.4, hz: 0.32, y1: height, yaw, surface: 'wood' },
        lab = new Lab(new StageWorld([box])),
        { cat } = lab,
        { P, id } = cat.solver,
        inset = (x: number, z: number) => x * Math.sin(yaw) + (z - box.z) * Math.cos(yaw) + box.hz;
      lab.place(0, -0.45, 0);
      lab.run(0.3);
      if (charged) {
        cat.charge(true);
        lab.run(1);
        cat.charge(false);
      } else cat.jump(0, height, 0.23);
      let off = 0, front = 0, back = 0, hips = 0;
      const paws = new Set<string>();
      lab.run(2.4, (t) => {
        if (cat.debug.action !== 'Jump' || back) return;
        const [a, b, l, r] = cat.debug.feet,
          pelvis = P[id.pelvis].z * SCALE;
        if (!off && cat.debug.feet.every((f) => !f.planted)) off = t;
        if (!off) return;
        for (const f of [l, r]) {
          if (!f.planted || paws.has(f.name)) continue;
          expect(Math.abs(f.y - height)).toBeLessThan(0.003);
          expect(inset(f.x, f.z)).toBeGreaterThan(0.025);
          expect(inset(f.x, f.z)).toBeLessThan(0.11);
          paws.add(f.name);
          if (!front) {
            front = t;
            hips = pelvis;
            expect(P[id.chest].z * SCALE - hips).toBeGreaterThan(0.07);
            if (height >= 0.64) expect(hips).toBeLessThan(height);
          }
        }
        if (!front) return;
        expect(l.planted || r.planted).toBe(true);
        if (a.planted || b.planted) {
          back = t;
          expect(pelvis - hips).toBeGreaterThan(0.055);
        }
      });
      expect(paws.size).toBe(2);
      expect(front - off).toBeLessThan(0.3);
      expect(back - front).toBeGreaterThan(0.14);
      expect(back - front).toBeLessThan(0.26);
      expect(lab.peak.slip.value, lab.peak.slip.at).toBeLessThan(1.5);
      expect(lab.peak.pen.value, lab.peak.pen.at).toBeLessThan(8);
      expect(lab.where[1]).toBeCloseTo(height, 2);
    });
  }
});

describe('台から手を先に下ろし、前脚で受けてから腰を下ろす', () => {
  for (const height of [0.34, 0.44, 0.64, 1]) test(`${height}m の台`, () => {
    const lab = new Lab(new StageWorld([{ x: 0, z: -0.37, hx: 0.29, hz: 0.37, y1: height, yaw: 0, surface: 'wood' }])),
      { cat } = lab,
      { P, id } = cat.solver,
      air: number[] = [];
    let reach = 0, front = -1, back = -1, chestAtTouch = 0, chestLow = Infinity;
    lab.place(0, -0.36, 0, height);
    lab.run(2, (t) => {
      cat.move(0, 1, 0.48);
      if (cat.debug.action !== 'Jump') return;
      const [a, b, l, r] = cat.debug.feet,
        pelvis = P[id.pelvis].z * SCALE,
        chest = P[id.chest].z * SCALE;
      if (front < 0) {
        if (a.planted || b.planted) reach = Math.max(reach, height - Math.max(l.y, r.y));
        if (Math.min(l.y, r.y) < 0.002) {
          front = t;
          chestAtTouch = chest;
          expect(pelvis - chest).toBeGreaterThan(0.1);
          expect(Math.min(a.y, b.y)).toBeGreaterThan(0.15);
        } else if (!a.planted && !b.planted && Math.max(l.y, r.y) < height - 0.06) {
          air.push((pelvis + chest) / 2);
        }
      }
      if (front >= 0 && back < 0) {
        chestLow = Math.min(chestLow, chest);
        if (Math.min(a.y, b.y) < 0.002) back = t;
      }
    });
    expect(reach).toBeGreaterThan(0.1);
    expect(air.length).toBeGreaterThan(10);
    // 離れた時から下がり続け、宙では重力で加速する。
    for (let i = 1; i < air.length; i++) expect(air[i]).toBeLessThan(air[i - 1]);
    const n = air.length - 3,
      g = ((air[n] - air[n - 1] - (air[3] - air[2])) * 120 ** 2) / (n - 3);
    expect(g).toBeCloseTo(-9.8, 0);
    expect(front).toBeGreaterThan(0);
    expect(back - front).toBeGreaterThan(0.15);
    expect(back - front).toBeLessThan(0.24);
    expect(chestAtTouch - chestLow).toBeGreaterThan(0.06);
    expect(lab.peak.pen.value, lab.peak.pen.at).toBeLessThan(8);
    expect(lab.peak.slip.value, lab.peak.slip.at).toBeLessThan(1.5);
  });

  for (const mode of ['歩き続ける', '立ち止まる', '踏み替えの途中から歩く']) {
    test(`降りた後は前足を交互に運ぶ（${mode}）`, () => {
      const { cat } = lab, steps: string[] = [];
      let landed = -1, last = '', unsupported = 0;
      lab.place(1.2, LANDING.z - 0.01, 0, LANDING.y1);
      lab.run(2.3, (t) => {
        const [a, b, l, r] = cat.debug.feet;
        if (landed < 0 && Math.min(a.y, b.y) < 0.002) landed = t;
        const walk = landed < 0 || mode === '歩き続ける' || (mode === '踏み替えの途中から歩く' && t - landed > 0.28);
        cat.move(0, 1, walk ? 0.48 : 0);
        if (landed < 0) return;
        if ((!l.planted && !r.planted) || Math.min(l.y, r.y) > 0.003) unsupported++;
        const moving = !l.planted ? '左' : !r.planted ? '右' : '';
        if (moving && moving !== last) steps.push(moving);
        last = moving;
      });
      expect(landed).toBeGreaterThan(0);
      expect(unsupported, '両方の前足が床を離れたコマ数').toBe(0);
      expect(steps.slice(0, 3)).toEqual(mode === '立ち止まる' ? ['左', '右'] : ['左', '右', '左']);
    });
  }
});

test('低い箱へは、近くからでも前足を頭より上げず、胸の下にたたんで跳び乗る', () => {
  const { P, id } = lab.cat.solver;
  for (const box of [LOW, MID])
    for (const away of [0.32, 0.45, 0.6, 0.7]) {
      let over = -9,
        at = '';
      lab.place(box.x, box.z - box.hz - away, 0);
      lab.run(3, (t) => {
        if (Math.abs(t - 0.5) < 0.004) lab.cat.charge(true);
        if (Math.abs(t - 0.6) < 0.004) lab.cat.charge(false);
        if (lab.cat.debug.action !== 'Jump') return;
        const up = (Math.max(P[id.hand_l].z, P[id.hand_r].z) - P[id.head].z) * SCALE;
        if (up > over) [over, at] = [up, t.toFixed(2)];
      });
      console.log(`${box.y1}m の箱へ ${away}m 手前から  前足は頭より ${(-over * 100).toFixed(1)}cm 下 (${at}s)  めり込み ${lab.peak.pen.value.toFixed(0)}mm (${lab.peak.pen.at})`);
      expect(over).toBeLessThan(0.01);
      expect(lab.peak.pen.value, lab.peak.pen.at).toBeLessThan(8);
      expect(lab.where[1]).toBeCloseTo(box.y1, 2);
    }
});

test('台の上で遠くの台を狙っても、間が切れ落ちていれば、その縁から降りる', () => {
  const r = leap('台の上から', { at: [LOW.x, LOW.z, 180, LOW.y1], tap: 0.5 });
  expect(r.tall).toBeCloseTo(0, 1);
});

describe('縁の下に細い段があっても、四つ足の収まる所へ降りる', () => {
  // 台の縁（z = 0）の先に、奥行き d の段がある
  const board = (from: number, to: number, y1: number): Solid => ({ x: 0, z: (from + to) / 2, yaw: 0, hx: 1, hz: (to - from) / 2, y1, surface: 'wood' });
  for (const [h, low] of [
    [0.45, 0.27],
    [0.6, 0.36],
    [1, 0.6],
  ])
    for (const d of [0.2, 0.3, 0.4, 0.55])
      test(`${h * 100}cm の台、高さ ${low * 100}cm・奥行き ${d * 100}cm の段`, () => {
        const lab = new Lab(new StageWorld([board(-3, 0, h), board(0, d, low)]), { skin: 11 }),
          { cat } = lab,
          { P, id } = cat.solver;
        for (const [speed, tap] of [
          [0.48, 0],
          [1.4, 0],
          [0, 0.3],
        ]) {
          let split = 0,
            tip = 0,
            onStep = false;
          lab.place(0, tap ? -0.4 : -1.1, 0, h);
          lab.run(tap ? 3 : 4.5, (t) => {
            cat.move(0, 1, speed);
            if (tap && Math.abs(t - tap) < 0.004) cat.charge(true);
            if (tap && Math.abs(t - tap - 0.1) < 0.004) cat.charge(false);
            const [a, b, l, r] = cat.debug.feet.map((f) => f.y),
              p = P[id.pelvis],
              c = P[id.chest];
            // 最初の跳躍と歩行中の前傾を測る。いったん段に乗り、そこから床へ手を伸ばす次の跳躍だけは別。
            if (cat.debug.action !== 'Jump') {
              onStep ||= Math.abs(lab.where[1] - low) < 0.02;
              split = Math.max(split, Math.abs(Math.max(a, b) - Math.max(l, r)));
            }
            if (!onStep || cat.debug.action !== 'Jump') tip = Math.max(tip, (Math.atan2(p.z - c.z, Math.hypot(p.x - c.x, p.y - c.y)) * 180) / Math.PI);
          });
          const name = `速さ ${speed}${tap ? ' 短く押す' : ''}`;
          expect(lab.where[1], `${name}: 降りていない`).toBeLessThan(h - 0.1);
          expect(split, `${name}: 前後の足の高さの差`).toBeLessThan(0.2);
          expect(tip, `${name}: 胴の前傾`).toBeLessThan(35);
          expect(lab.peak.pen.value, `${name}: ${lab.peak.pen.at}`).toBeLessThan(30);
        }
      });
});
