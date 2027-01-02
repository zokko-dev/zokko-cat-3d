"""60fps に落とした時の一コマだけの折れを、肉球の接点を拘束してならす。"""

import numpy as np
from catpose import NAMES, PAR, H, T
from lm import SCALE

idx = NAMES.index


def skew(v):
    """ベクトルの外積を表す行列。"""
    return np.cross(v[..., None, :], np.eye(3)).swapaxes(-1, -2)


def turn(v):
    a = np.linalg.norm(v, axis=-1)[..., None, None]
    k = skew(v)
    return np.eye(3) + np.sinc(a / np.pi) * k + 0.5 * np.sinc(a / (2 * np.pi)) ** 2 * (k @ k)


def unit(a):
    return a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-10)


def sample_jump(frames, rise):
    """120 Hz の軌跡から 60 fps のキーを採る。急な踏み切りと壁を掻く瞬間だけ細かく採る。"""
    planted = np.array([f['planted'] for f in frames])
    ticks = np.arange(len(frames))
    duration = np.ones(len(frames))
    if rise > 1:
        # 蹴りのある二段の跳躍。離地とその約 90ms 後の手の接触に合計約 6 コマ割く。
        off = np.flatnonzero(~planted.any(axis=1))[0]
        for center in (off, off + 11):
            duration += 0.56 * np.exp(-0.5 * ((ticks - center) / 4) ** 2)
    time = (np.cumsum(duration) - 1) / 2
    t = np.interp(np.arange(int(time[-1]) + 1), time, ticks)
    j = np.minimum(t.astype(int), len(frames) - 2)
    u = t - j

    def mix(x):
        w = u.reshape((-1,) + (1,) * (x.ndim - 1))
        return x[j] + w * (x[j + 1] - x[j])

    # 平行移動は親の座標系で補間する。世界位置を直接混ぜると速い回転で骨が縮む。
    p = np.array([f['p'] for f in frames])
    q = np.array([f['q'] for f in frames])
    q[1:] *= np.cumprod(np.where((q[:-1] * q[1:]).sum(axis=2, keepdims=True) < 0, -1.0, 1.0), axis=0)
    r = matrices(q)
    P, R = mix(p), matrices(mix(q))
    for k, name in enumerate(NAMES):
        if not PAR[name]:
            continue
        parent = idx(PAR[name])
        local = np.einsum('nji,nj->ni', r[:, parent], p[:, k] - p[:, parent])
        P[:, k] = P[:, parent] + np.einsum('nij,nj->ni', R[:, parent], mix(local))
    # 先に各時刻の接地点を採っておく。骨を補間した後に求めると踏み切りで指が沈む。
    pads = {}
    for bone in ('foot_l', 'foot_r', 'hand_l', 'hand_r'):
        k = idx(bone)
        pads[bone] = mix(p[:, k] + r[:, k] @ (T[bone] - H[bone]))
    contacts = planted[np.rint(t).astype(int)]
    morphs = [mix(np.array([f[k] for f in frames])) for k in ('breathe', 'pupil_dilate', 'puff')]
    return P, R, contacts, morphs, pads


def matrices(q):
    # Three.js の xyzw。正規化して外積の行列から回転に戻す。
    q = unit(q)
    k = skew(q[..., :3])
    return np.eye(3) + 2 * (q[..., 3, None, None] * k + k @ k)


def spread(R):
    # ワールド回転で前後の中間へ向ける微小回転。四元数の符号反転の影響を受けない。
    mean = 0.5 * (R[:-2] + R[2:])
    return np.pad(0.5 * np.cross(R[1:-1], mean, axis=-2).sum(axis=-1), ((1, 1), (0, 0), (0, 0)))


def limb(P, R, side, front, planted, rise, edge, pads):
    names = [b + side for b in (('upperarm', 'forearm', 'hand') if front else ('thigh', 'calf', 'foot'))]
    bones = [idx(k) for k in names]
    base = P[:, bones[0]]
    if front:
        ref = P[:, idx('clavicle' + side)] - base
        limits = [(25, 169), (19, 169)]
    else:
        ref = R[:, idx('pelvis')] @ (
            np.array([0.032 if side == '_l' else -0.032, 0.040, 0.408]) - H[names[0]]
        )
        limits = [(25, 171), (19, 173), (17, 174)]
    raw = R[:, bones]
    seg = np.array([T[k] - H[k] for k in names])

    def vectors(r):
        return np.einsum('nbij,bj->nbi', r, seg)

    pad = pads[names[-1]]
    # 接地と壁の掻きは強く拘束し、離れている間だけ足先の軌跡もならす。
    near = (
        (np.abs(-pad[:, 1] * SCALE - edge) < 0.042) & (pad[:, 2] * SCALE < max(0, rise) + 0.04) & (rise != 0)
    )
    locked = planted | near
    goal = pad.copy()
    goal[1:-1] += 0.33 * np.diff(pad, 2, axis=0)
    goal[locked] = pad[locked]
    weight = np.where(locked, 250.0, 7.0)[:, None, None]
    # 接地中は足先を寝かせて指が床の下へ回り込まないようにする。
    floor = pad[:, 2] * SCALE < min(rise, 0) + 0.020
    cur = raw.copy()
    for _ in range(16):
        delta = spread(cur) * 0.90 + 0.05 * np.cross(cur, raw, axis=-2).sum(axis=-1)
        delta[floor, 2] = 0.6 * np.cross(cur[floor, 2], raw[floor, 2], axis=-2).sum(axis=-1)
        v = vectors(cur)
        # 三つの骨を同時に微小回転。接点の移動は各回転と骨の外積の和。
        A = [-np.concatenate([skew(v[:, i]) for i in range(3)], axis=2) * weight]
        b = [(goal - base - v.sum(axis=1)) * weight[:, :, 0]]
        for i, (lo, hi) in enumerate(limits):
            a = unit(ref if i == 0 else -v[:, i - 1])
            z = unit(v[:, i])
            angle = np.arccos(np.clip((a * z).sum(axis=1), -1, 1))
            correction = np.clip(angle, *np.radians([lo, hi])) - angle
            axis = unit(np.cross(a, z))
            row = np.zeros_like(delta)
            row[:, i] = axis
            if i:
                row[:, i - 1] = -axis
            A.append((row.reshape(len(v), 1, 9) * (correction != 0)[:, None, None]) * 25.0)
            b.append(correction[:, None] * 25.0)
        J = np.concatenate(A, axis=1)
        JT = J.transpose(0, 2, 1)
        rhs = delta.reshape(len(v), 9, 1) + JT @ np.concatenate(b, axis=1)[..., None]
        rot = np.linalg.solve(np.eye(9) + JT @ J, rhs).reshape(delta.shape)
        cur = turn(0.65 * rot) @ cur
    error = np.linalg.norm(base + vectors(cur).sum(axis=1) - pad, axis=1)
    if error[locked].max(initial=0) * SCALE > 0.001:
        raise ValueError(f'{names[-1]} の接地位置が 1mm 以上動きました')
    R[:, bones] = cur
    P[:, bones[1:]] = base[:, None] + np.cumsum(vectors(cur), axis=1)[:, :2]


def filter_jump(P, R, planted, rise, edge, pads):
    P0, R0 = P.copy(), R.copy()
    for i, side in enumerate(('_l', '_r')):
        limb(P, R, side, False, planted[:, i], rise, edge, pads)
        limb(P, R, side, True, planted[:, i + 2], rise, edge, pads)
    # 首の先だけで曲げず、一つ下の関節に分ける。視線は保つ。
    head, neck = idx('head'), idx('neck_02')
    rel = R[:, head] @ R[:, neck].transpose(0, 2, 1)
    angle = np.arccos(np.clip((np.trace(rel, axis1=1, axis2=2) - 1) / 2, -1, 1))
    axis = unit(np.stack([rel[:, i, j] - rel[:, j, i] for i, j in [(2, 1), (0, 2), (1, 0)]], axis=1))
    R[:, neck] = turn(axis * np.maximum(0, angle - np.radians(68))[:, None]) @ R[:, neck]
    P[:, head] = P[:, neck] + R[:, neck] @ (H['head'] - H['neck_02'])
    # 指・爪・顔などの子は、元の親に対する位置と向きをそのまま使う。
    changed = {'head', 'hand_l', 'hand_r', 'foot_l', 'foot_r'}
    for j, k in enumerate(NAMES):
        if PAR[k] not in changed:
            continue
        i = idx(PAR[k])
        d = R[:, i] @ R0[:, i].transpose(0, 2, 1)
        P[:, j] = P[:, i] + np.einsum('nij,nj->ni', d, P0[:, j] - P0[:, i])
        # 足指は元の地面に対する向きを保つ。
        if not k.startswith('toes_'):
            R[:, j] = d @ R0[:, j]
        changed.add(k)
