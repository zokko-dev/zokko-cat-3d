/** 空中の立ち直り。頭を先に起こし、前脚を縮めて胸を返す。次に前脚を伸ばし、
 *  後脚を背骨に沿わせて腰を追い付かせる。重心の軌道と接地点は Flight が決める。 */
import { Quaternion, Vector3 } from 'three';
import type { Body, Flight } from './CatJump.ts';
import { Follow, bump, euler, lerp, rotX, smooth, track } from './CatMath.ts';
import { K, KS, QUATS, SCALARS, SCALE, type Ctl } from './CatSkeleton.ts';

const q = new Quaternion(), r = new Quaternion(), head = new Quaternion(),
  point = new Vector3(), old = new Vector3();

/** 成猫で 65 cm まではまっすぐ降り、130 cm でひねりを最大にする。 */
export const twistForDrop = (height: number) => smooth(0.65, 1.3, height * SCALE);

/** 1 回の落下の中だけ慣性を引き継ぐ。実際に接地する位置と重心には遅れを加えない。 */
export class Flex {
  chest = new Follow();
  pelvis = new Follow();
  curve = new Follow();
  wrist = new Follow();
  ankle = new Follow();
}

/** 腰の回転中は下へ払い、後脚を出すころに後方へ伸ばす。着地では先だけが背中側へ返る。 */
export function landingTail(flight: Flight, u: number, i: number, rest: number) {
  const { t1, t2, end, plan } = flight, span = t2 - t1, tip = i / 7, lag = tip * 0.04;
  return track(u, [
    t1, plan.inverted ? -20 - 18 * tip : rest,
    t1 + 0.2 * span + lag, 47 + 15 * tip,
    t1 + 0.46 * span + lag, (flight.lowers ? -33 : -61) - 13 * tip,
    t1 + 0.82 * span + lag, 83 + 10 * tip,
    t2 - 0.01, 82 + 59 * tip ** 2,
    t2 + 0.155 + lag, -22 - 23 * tip,
    t2 + 0.33 + lag, -18 + 18 * tip,
    end, rest,
  ]);
}

export function rightInAir(flight: Flight, body: Body, com: Vector3, c: Ctl, flex: Flex, h: number) {
  const { u, t1, t2, plan } = flight,
    pushed = plan.shove,
    righting = plan.inverted || !!pushed,
    // 足が縁を離れるのを待つ。低い段では今まで通り、胸からまっすぐ降りる。
    t = Math.max(0, (u - t1) / (t2 - t1)),
    weight = righting ? 1 - smooth(pushed ? 0.79 : 0.68, 0.9, t)
      : twistForDrop(-plan.rise) * smooth(0.3, 0.54, t) * (1 - smooth(0.58, 0.9, t));
  if (!weight) return;

  // 押された側を支えていた足が縁を離れてから横倒しになる。頭は腰より先に床を捉える。
  const { trunk: T } = body,
    tip = pushed ? pushed.side * smooth(-0.08, 0.3, t) : 0,
    front = pushed ? smooth(0.29, 0.69, t) : smooth(0.045, 0.54, t),
    back = pushed ? smooth(0.39, 0.81, t) : smooth(0.215, 0.68, t),
    // 逆さのときも前後を同じ向きに一斉に回さない。腰は一度だけ反対に振る。
    hips = pushed ? 130 * tip * (1 - back) : plan.inverted ? -180 * (1 - back) - 9 * bump(t, 0.17, 0.17) : -40 * bump(t, 0.48, 0.39),
    chest = pushed ? 108 * tip * (1 - front) : plan.inverted ? -180 * (1 - front) + 6 * bump(t, 0.55, 0.14) : 32 * bump(t, 0.41, 0.32),
    face = pushed ? 78 * tip * (1 - smooth(0.19, 0.55, t)) : plan.inverted ? -180 * (1 - smooth(0, 0.39, t)) : 8 * bump(t, 0.26, 0.27),
    pitch = righting ? 3 + 13 * smooth(0.09, 0.44, t) : 24,
    // 向き直る側の脇を一度縮め、腰が追い付くときに背を伸ばす。
    side = pushed?.side ?? (plan.inverted ? -1 : 1),
    curl = bump(t, pushed ? 0.42 : 0.29, 0.32),
    arch = flex.curve.step(12 + 38 * curl - 21 * bump(t, 0.61, 0.18) + 9 * bump(t, 0.79, 0.15), h, 7, 0.72, 0.35),
    sway = side * (16 * curl - 7 * bump(t, 0.67, 0.2)),
    hipRoll = flex.pelvis.step(hips, h, 7.5, 0.66, 0.4),
    ribRoll = flex.chest.step(chest, h, 9, 0.72, 0.5);
  T.qp.slerp(euler(q, pitch, -sway, hipRoll).multiply(rotX(r, -0.56 * arch)), weight);
  T.qc.slerp(euler(q, pitch, 0.8 * sway, ribRoll).multiply(rotX(r, 0.44 * arch)), weight);
  T.arc(com);
  T.pel.toArray(c, K.pel_p);
  T.che.toArray(c, K.che_p);
  T.qp.toArray(c, K.pel_q);
  T.qc.toArray(c, K.che_q);

  // 首の付け根は胸と一緒に回し、鼻先は早めに下を向ける。
  head.fromArray(c, K.hd_q).slerp(euler(q, 7 + 14 * front, 0, face), weight).toArray(c, K.hd_q);
  point.copy(body.nape).applyQuaternion(T.qc).add(T.che);
  old.subVectors(body.head, body.nape);
  old.z -= 0.018;
  point.add(old.applyQuaternion(q.copy(T.qc).slerp(head, 0.5)));
  old.fromArray(c, K.hd_p).lerp(point, weight).toArray(c, K.hd_p);

  const lag = pushed ? 0.09 : 0,
    wrist = flex.wrist.step(smooth(0, 0.17, t) * (1 - smooth(0.28 + lag, 0.52 + lag, t)), h, 8, 0.62, 0.2),
    ankle = flex.ankle.step(bump(t, 0.44 + lag, 0.25), h, 7, 0.68, 0.25);
  for (const s of [0, 1]) {
    const phase = t + (s ? 0.022 : -0.022) * side,
      fold = smooth(0, 0.19, phase) * (1 - smooth(0.31 + lag, 0.56 + lag, phase)),
      trail = smooth(0.15, 0.41 + lag, phase) * (1 - smooth(0.5 + lag, 0.69 + lag, phase)),
      tuck = smooth(0.48 + lag, 0.71 + lag, phase);
    const open = bump(phase, 0.58 + lag, 0.22);
    body.fromShoulder(point, s, 0.016 - 0.028 * fold + 0.034 * open, -0.105 + 0.062 * fold - 0.044 * open, -0.25 + 0.12 * fold + 0.04 * open);
    old.fromArray(c, KS.fp[s]).lerp(point, weight).toArray(c, KS.fp[s]);
    q.fromArray(c, KS.f_q[s]).slerp(rotX(r, 12 + 36 * fold).premultiply(T.qc), weight).toArray(c, KS.f_q[s]);
    c[KS.hp[s]] = lerp(c[KS.hp[s]], 5 + 17 * wrist, weight);
    c[KS.fcurl[s]] += 23 * wrist * weight;

    if (righting) body.fromHip(point, s, 0.056 - 0.037 * trail, 0.05 + 0.176 * trail - 0.101 * tuck, -0.256 + 0.157 * trail + 0.078 * tuck);
    else {
      // 縁へ足を戻さず、段を跳び越しているときは足先の高さも保つ。
      body.fromHip(point, s, 0.045, 0.055 + 0.065 * trail - 0.085 * tuck, -0.21);
      if (flight.lowers && plan.edge !== undefined) point.y = Math.min(point.y, -plan.edge - 0.095);
      else {
        point.y = Math.min(point.y, c[KS.bp[s] + 1]);
        point.z = Math.max(point.z, c[KS.bp[s] + 2]);
      }
    }
    old.fromArray(c, KS.bp[s]).lerp(point, weight).toArray(c, KS.bp[s]);
    q.fromArray(c, KS.b_q[s]).slerp(rotX(r, righting ? 12 + 55 * trail : 8).premultiply(T.qp), weight).toArray(c, KS.b_q[s]);
    c[KS.mp[s]] = lerp(c[KS.mp[s]], 6 + 17 * ankle - 20 * tuck, weight);
    c[KS.knee[s]] = lerp(c[KS.knee[s]], 12, weight);
    c[KS.ear[s]] -= 14 * weight;
  }
  c[K.abd] += weight * (0.4 + 0.6 * curl);
  for (let i = 0; i < 8; i++) {
    const reach = t - 0.009 * i;
    c[K.tail_a + i] += side * weight * ((32 + 4 * i) * bump(reach, 0.15, 0.34) - (18 + 3 * i) * bump(reach, 0.49, 0.31));
  }
  if (pushed && u < t1 + 0.06) {
    // 天板の上は四足で滑り、縁を越えるところで足を引き付ける。
    const k = smooth(Math.max(0, t1 - 0.065), t1 + 0.06, u);
    for (const i of SCALARS) c[i] = lerp(body.std[i], c[i], k);
    for (const i of QUATS) q.fromArray(body.std, i).slerp(r.fromArray(c, i), k).toArray(c, i);
    c[K.ground] = 0;
  }
}
