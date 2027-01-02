"""GLB を読み戻し、60fps の全キーを Blender と共通の姿勢に照合する。
uv run --with numpy --with scipy python qa/check_jumps.py build web/public/cat/kijishiro.glb
"""

import json
import struct
import sys
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation


def check_pose(clip, rise, edge, name):
    """地面から縁までの接地順、壁での一蹴りと上を向く姿勢を確認する。"""
    names = clip['names'].tolist()
    root = clip['P'][:, names.index('root')] * 0.58
    inverted = name == 'Jump_Righting_150'
    np.testing.assert_allclose(root[[0, -1], 2], [1.5 if inverted else 0, rise], atol=0.002)
    pads = clip['plant'] * 0.58
    front, hind = pads[:, :2], pads[:, 2:]
    if inverted:
        up = clip['R'][:, [names.index(k) for k in ('head', 'chest', 'pelvis')], 2, 2]
        assert np.all(up[0] < -0.9) and np.all(up[-1] > 0.9)
        head, chest, pelvis = (up > 0).argmax(axis=0)
        assert head < chest < pelvis, '立ち直る順番'
    if rise < 0 or inverted:
        landing = np.flatnonzero(front[:, :, 2].min(axis=1) < rise + 0.02)[0]
        assert hind[landing, :, 2].min() > rise + 0.03, '前足より先に着地'
    if rise < 1:
        return
    hip = clip['P'][:, names.index('pelvis'), 2] * 0.58
    nose = -clip['R'][:, names.index('head'), 2, 1]
    for i in range(2):
        f, h = front[:, i], hind[:, i]
        top = np.flatnonzero((-f[:, 1] >= edge) & (f[:, 2] >= rise - 0.012))[0]
        assert hip[top] < rise
        ready, kicks = False, 0
        for j in range(top):
            gap, down = edge + h[j, 1], hip[j] - h[j, 2]
            if gap < 0.035 and down < 0.075:
                ready = True
            elif ready and gap > 0.10 and down > 0.13:
                ready = False
                kicks += 1
        assert kicks == int(rise > 1), ('後足の蹴り', i, kicks)
        if rise <= 1:
            continue
        touch = np.flatnonzero((edge + f[:top, 1] < 0.036) & (f[:top, 2] < rise - 0.25))
        z = f[touch, 2]
        assert z[0] < rise * 0.57 and np.max(np.maximum.accumulate(z) - z) > 0.018, '壁を掻く前足'
        close = (edge + h[:top, 1] < 0.03) & (abs(f[:top, 2] - h[:top, 2]) < 0.09)
        widths = np.abs(hind[:top, 0, 0] - hind[:top, 1, 0]) - np.abs(front[:top, 0, 0] - front[:top, 1, 0])
        assert np.any(close & (widths > 0.03) & (nose[:top] > 0.93)), '前足の幅・首の向き'


def check_glb(build, path):
    raw = path.read_bytes()
    size = struct.unpack_from('<I', raw, 12)[0]
    doc = json.loads(raw[20 : 20 + size])
    start = 28 + size

    def read(index):
        a = doc['accessors'][index]
        view = doc['bufferViews'][a['bufferView']]
        offset = start + view.get('byteOffset', 0) + a.get('byteOffset', 0)
        width = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}[a['type']]
        return np.frombuffer(
            raw, {5126: '<f4', 5122: '<i2'}[a['componentType']], a['count'] * width, offset
        ).reshape(-1, width)

    worst = 0
    anims = {a['name']: a for a in doc['animations']}
    assert len(anims) == len(doc['animations'])
    clips = [p for p in (build / 'clips').glob('*.npz') if not p.name.startswith('_')]
    assert set(anims) == {p.stem for p in clips}
    sk = json.loads((build / 'skeleton.json').read_text())
    names = list(sk)
    bones = doc['nodes'][: len(names)]
    assert [b['name'] for b in bones] == names
    checked = set()
    for path in clips:
        with np.load(path) as clip:
            if 'jump' not in clip:
                continue
            name = path.stem
            anim = anims[name]
            rise, edge = clip['jump']
            assert (rise, edge) == (anim['extras']['rise_m'], anim['extras']['edge_m'])
            check_pose(clip, rise, edge, name)
            ref = clip['P'][:, :, [0, 2, 1]] * [0.58, 0.58, -0.58]
            n = len(ref)
            P = np.tile([b['translation'] for b in bones], (n, 1, 1))
            R = np.tile(np.eye(3), (n, len(names), 1, 1))
            for channel in anim['channels']:
                key = channel['target']
                if key['path'] == 'weights':
                    continue
                b = key['node']
                s = anim['samplers'][channel['sampler']]
                np.testing.assert_allclose(read(s['input'])[:, 0] * 60, np.arange(n), atol=0.0001)
                values = read(s['output'])
                if key['path'] == 'translation':
                    P[:, b] = values
                else:
                    R[:, b] = Rotation.from_quat(values).as_matrix()
            for i, k in enumerate(names):
                parent = sk[k][0]
                if parent is None:
                    continue
                j = names.index(parent)
                P[:, i] = P[:, j] + np.einsum('nij,nj->ni', R[:, j], P[:, i])
                R[:, i] = R[:, j] @ R[:, i]
            err = np.linalg.norm(P - ref, axis=2).max() * 1000
            assert err < 0.25, (name, err)
            worst = max(worst, err)
            checked.add(name)
    assert {
        'Jump_Forward',
        'Jump_Up_34',
        'Jump_Up_64',
        'Jump_Climb_100',
        'Jump_Climb_140',
        'Jump_Climb_175',
        'Jump_Down_100',
        'Jump_Down_175',
        'Jump_Righting_150',
    } <= checked
    print(f'GLB 跳躍 {len(checked)} 本、{len(names)} 骨、最大位置誤差 {worst:.3f} mm')


if __name__ == '__main__':
    check_glb(Path(sys.argv[1]), Path(sys.argv[2]))
