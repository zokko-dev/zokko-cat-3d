"""ブラウザ版の頭の仕上げ。UV と毛根（三角形の番号と重心座標）はそのまま使う。"""
import numpy as np
import lm
from lm import ss

# Web の軸（横・上・前）。変位は実寸 mm で指定する。
EYE = lm.EYE_C[[0, 2, 1]] * [1, 1, -1] * lm.SCALE * 1000
DROP = 1.8


def lids(points):
    """まぶたを眼球に沿わせたまま目尻と目頭の高低差をやわらげる。"""
    mirror = np.ones_like(points)
    mirror[:, 0] = np.sign(points[:, 0])
    v = points * mirror * 1000 - EYE
    axis = lm.EYE_AX[[0, 2, 1]] * [1, 1, -1]
    weight = ss(18, 11, np.linalg.norm(v, axis=1)) * ss(-2, 3, v @ axis) * ss(.002, .007, abs(points[:, 0]))
    angle = np.radians(-4.6) * weight[:, None]
    tangent = np.cross(axis, v)
    return (np.sin(angle) * tangent + (1 - np.cos(angle)) * np.cross(axis, tangent)) * mirror * .001


def collar(points):
    """首の付け根から顎下へ斜めに走る軸に沿って、首周りだけを選ぶ。"""
    x, y, z = (points - lm.HEAD_W[[0, 2, 1]] * [1, 1, -1] * lm.SCALE).T * 1000
    along = .8 * z + .6 * y
    throat = .6 * z - .8 * y
    band = ss(-77, -19, along) * ss(37, 1, along) * ss(67, 43, abs(throat)) * ss(65, 43, abs(x))
    return band, throat


def shape(points):
    """両目の中心を基準に、左右対称に頭を彫る。口の中も皮膚と同じように動かす。"""
    p = np.asarray(points, float).copy()
    # 首の筋肉から肩、顎下へ連続させる。頭や耳の付け根、脚には広げない。
    band, throat = collar(p)
    radial = 4.8 * ss(1, 33, throat) - 2.8 * ss(0, -26, throat)
    p[:, 0] *= 1 + .105 * band
    p[:, 1] -= .0008 * radial * band
    p[:, 2] += .0006 * radial * band
    head = (p[:, 1] > .22) & (p[:, 2] > .16)
    x, y, z = (p[head] * 1000 - [0, EYE[1], EYE[2]]).T
    s, x = np.sign(x), np.abs(x)
    # まぶたは瞬きの補正を含め眼球に沿っているので、周囲ごと残す
    eye = np.sqrt((x - EYE[0])**2 + y*y + z*z)
    free = ss(lm.EYE_R * lm.SCALE * 1000 + 1.4, 18, eye)
    def bell(v, width):
        return np.exp(-(v / width)**2)

    # こめかみから頬骨弓へ。眼窩の下縁で面が変わり、弓の下は細い下顎骨に沿う。
    cheek = ss(16, 34, x) * ss(-54, -28, z) * ss(15, -6, z)
    dx = cheek * (2.35 * bell(y - 13, 10) - 1.45 * bell(y + 9, 8) - 4.15 * bell(y + 22, 14))
    dx -= 3.45 * ss(13, 29, x) * bell(y + 31, 9) * bell(z + 17, 21)
    dz = bell(x - 27, 13) * bell(z, 22) * (3.1 * bell(y + 5, 10) - 1.1 * bell(y + 23, 9))
    dy = -2.4 * bell(x - 18, 13) * bell(y + 34, 9) * bell(z - 5, 20)
    dy += 1.5 * bell(x - 38, 12) * bell(y + 22, 13) * bell(z + 14, 24)
    dy -= DROP * ss(-3, -19, y) * ss(-24, 10, z)
    dy += 1.5 * ss(-30, -38, y) * bell(z + 10, 14)

    # 目の高さでは額を立て、その下から短い鼻筋が始まる。
    bridge = bell(x, 11) * ss(1, 13, z)
    dz += bridge * (2.4 * bell(y - 8, 7) - 2.0 * bell(y + 4, 8))
    muzzle = ss(-9, 27, z) * ss(5, -17, y) * ss(33, 17, x)
    nose = ss(10, 4, x) * ss(-26, -21, y) * ss(16, 25, z)
    dz -= muzzle * (7.1 + 1.9 * ss(-19, -25, y))
    dy += muzzle * (.8 + .35 * ss(-22, -29, y)) * ss(-36, -29, y)
    dx += x * nose * (.105 - .335 * ss(-19, -24, y))
    dy += muzzle * ss(-7, -20, y) * ss(-39, -30, y) * 1.15
    dy -= nose * .78 * bell(x, 2.4) * ss(-19, -23, y)
    dz += nose * (.32 * bell(y + 16.1, 1.4) - .34 * bell(y + 18.8, 1.35) + .60 * bell(y + 21.4, 1.45))
    # 鼻鏡の下は内側ほど深く下がる。鼻孔は外側へ向かって細く上がる。
    wing = ss(15, 25, z) * ss(-12, -19, y) * ss(-26, -22, y)
    dy += wing * (.92 * bell(x - 5, 2.3) - 1.45 * bell(x, 3.1))
    dy += nose * (.4 * bell(x, 3.2) - .2) * bell(y + 16, 2.8)
    dy -= .57 * bell(x, 1.6) * bell(y + 23, 2.2) * muzzle
    dx += wing * .61 * ss(0, 1.5, x) * ss(5.8, 1.6, x)
    dz -= wing * .45 * bell(x, .75)

    # 鼻先、ひげ袋、あごの順に奥へ。口角を包むように上唇を丸める。
    pad = muzzle * bell(y + 24, 7)
    dx += 2.0 * pad * ss(3, 14, x)
    dy -= .54 * pad * bell(x - 9, 4)
    dz += pad * (1.08 * bell(x - 7, 5) - .85 * bell(x, 2) - 2.7 * ss(8, 17, x))
    dz -= muzzle * ss(3, 7, x) * (.64 * bell(y + 20, 2.8) + .82 * bell(y + 29, 2.1))
    dy += muzzle * bell(y + 30, 5) * (-.05 * bell(x, 2.3) - .60 * bell(x - 7, 3.9) + .60 * bell(x - 11, 2.8))
    # 人中の左右にひげ袋が寄り、中央の割れ目だけが奥へ引っ込む。
    seam = muzzle * bell(y + 27, 4.7)
    dy += seam * (1.1 * bell(x, 3.4) - .48 * bell(x - 6, 3))
    dz += seam * (1.55 * bell(x - 3.75, 3.1) - 1.05 * bell(x, 1.1))
    dx -= 6.4 * bell(y + 30, 7) * ss(7, 22, x) * bell(z - 6, 12)
    chin = ss(-26, -34, y) * ss(-1, 25, z)
    dz -= 3.4 * chin
    dy -= chin * bell(y + 36, 5) * 1.65

    # 耳先を少し外へ。耳の裏から後頭部にかけての丸みを残す
    pinna = ss(20, 59, y) * ss(11, 31, x)
    dx += 2.3 * pinna
    dy += 6.3 * pinna
    dz -= 1.5 * pinna
    dy += .8 * bell(x, 24) * bell(y - 33, 15) * bell(z + 14, 34)
    weight = free * ss(-90, -56, z) * ss(-62, -44, y)
    shift = np.stack([s * dx, dy, dz], 1) * weight[:, None]
    p[head] += shift * ss(.01, .05, np.linalg.norm(shift, axis=1))[:, None] * .001
    return p


def nose(points, rings):
    """鼻孔の下縁を鼻腔側に巻く。外側の鼻翼は残す。"""
    x, y, z = (points * 1000 - [0, EYE[1] - DROP, EYE[2]]).T
    s, x = np.sign(x), abs(x)
    bottom = ss(-18.3, -19.9, y) * ss(1.5, 3.4, x) * (1 - .47 * ss(3.5, 4.6, x))
    inner = ss(1, 3, rings) * ss(6, 4, rings)
    step = ss(3, 5, rings)
    return .001 * np.stack([s * (.14 * inner - .12 * bottom * inner),
                            inner * (.56 * bottom + .22 * ss(2.9, 1.6, x)),
                            -.64 * bottom * inner - .36 * step], 1)


def whiskers(points):
    """31_parts.py のひげ（各断面 6 点）。節の長さを保ち、下側の列ほど弧を描く。"""
    strands = points.reshape(len(lm.WHISKERS + lm.BROW_WHISKERS) * 2, -1, 6, 3)
    path = strands.mean(2)
    steps = np.diff(path, axis=1)
    rows = np.repeat([r for r, *_ in lm.WHISKERS], 2)
    t = (np.arange(steps.shape[1]) + .5) / steps.shape[1]
    bend = np.zeros(steps.shape[:2])
    bend[:len(rows)] = (.36 + .13 * rows[:, None]) * t**1.6 - .095
    x, y = np.abs(steps[..., 0]), steps[..., 1].copy()
    steps[..., 0] = np.sign(steps[..., 0]) * (x * np.cos(bend) + y * np.sin(bend))
    steps[..., 1] = y * np.cos(bend) - x * np.sin(bend)
    arc = shape(path[:, 0])[:, None] + np.cumsum(np.pad(steps, ((0, 0), (1, 0), (0, 0))), axis=1)
    return (strands + (arc - path)[:, :, None]).reshape(-1, 3)


def trim(regions):
    """目頭と鼻鏡の境目にかぶさる差し毛を、口元よりも短くする。"""
    x, y, z = regions['h'].T
    front = regions['head'] * ss(-.435, -.470, y)
    nose = ss(.023, .008, x) * ss(.537, .511, z) * ss(.478, .492, z)
    return 1 - front * np.maximum(.55 * nose, .30 * ss(.012, .002, regions['eye']))


def markings(pat, roots, regions):
    """毛根ごとの色を調整する。白斑と縞は別々にし、毛色を変えても模様を残す。"""
    import coat
    i = (regions['head'] > .5) & (regions['h'][:, 1] < -.410)
    p = roots[i]
    x, y, z = regions['h'][i].T * 1000
    front = ss(-414, -454, y)
    grain = coat.fbm(p, 120, 105)
    # 下まぶたの明るい縁と、目頭から鼻筋に下がる濃い線
    d = regions['eye'][i] * 1000
    light = ss(1, 3, d) * ss(12, 6, d) * (.45 + .55 * ss(543, 533, z))
    tear = ss(4.8, .85, abs(x - 15 - .14 * (z - 523) + 1.3 * grain)) * ss(506, 523, z) * ss(538, 531, z)
    brow = ss(12, 3, np.hypot((x - 15) * .82, z - 544)) * ss(1, 4, d)
    light = np.maximum(light, .75 * brow)
    # 額の縞は眉間で細かく枝分かれする
    fork = ss(3.0, .6, abs(x - 6 - .13 * (z - 555) + 1.6 * grain)) * ss(541, 556, z) * ss(579, 563, z)
    dark = np.maximum(pat['dark'][i], front * np.maximum(.82 * tear, .68 * fork))
    dark *= 1 - .32 * front * brow
    dark = np.maximum(dark, .83 * ss(2.2, .85, d) * ss(-1.5, 0, d))
    # 白い頬をひげ袋の上端からあごへ。毛の流れで境界が少しずつ崩れる
    noise = 3.9 * coat.fbm(p, 52, 31) + 1.9 * grain
    edge = 505 + .095 * x - .013 * (x - 18)**2 - .19 * np.maximum(y + 467, 0)
    bib = ss(edge + 5, edge - 5, z + noise) * ss(53, 33, x + noise) * ss(-421, -453, y + noise)
    # 毛穴の列。白いひげの根元にも色素を残す
    q = p.copy()
    q[:, 0] = abs(q[:, 0])
    spot = np.maximum.reduce([ss(.0027, .0009, np.linalg.norm(q - w[2], axis=1)) for w in lm.WHISKERS])
    chin = ss(24, 12, x) * ss(480, 477, z) * ss(456, 468, z) * ss(-451, -473, y)
    shadow = ss(459, 467, z) * ss(477, 470, z) * ss(-484, -469, y) * ss(34, 23, x)
    cream = np.maximum(bib, chin)
    pat['dark'][i] = np.maximum.reduce([dark * (1 - .83 * cream), .61 * spot, .23 * shadow])
    pat['warm'][i] *= 1 - .9 * cream
    pat['rust'][i] *= 1 - .82 * cream
    pat['white'][i] = np.maximum(pat['white'][i], bib) * (1 - (.535 + .045 * coat.fbm(q, 120, 105)) * spot)
    pat['lite'][i] = np.maximum.reduce([pat['lite'][i], front * light, cream])


def skin(base, mask, orm, triangles, bary, vertices, faces, rings, zone, nostrils):
    """唇と鼻鏡の色。UV の島ごとに塗らず、元の皮膚上の位置を使う。"""
    def surface(pick):
        w = bary[pick]
        return np.einsum('ij,ijk->ik', np.c_[1 - w.sum(1), w], vertices[faces[triangles[pick]]])

    # 口の中の色を保ったまま、閉じたときの合わせ目を口角に向かって細くする。
    lip = (rings[faces] > 0).any(1) & (zone[faces] == 0).all(1)
    pick = (triangles >= 0) & lip[triangles]
    p = surface(pick)
    corner = ss(.13, .56, lm.mouth_a(p))
    # 口角の周りでは開閉で伸びる地肌の毛筋だけを弱める。
    fade = np.ones(triangles.shape, 'f4')
    fade[pick] -= .74 * ss(.22, .61, lm.mouth_a(p)) * ss(.011, .002, abs(lm.mouth_g(p)))
    dist = np.abs(lm.mouth_g(p))
    hair = .19 + .68 * corner + .42 * ss(.00012, .00085, dist)
    mask[pick, 2] = np.maximum(mask[pick, 2], hair)

    # 頬の裏の陰と唇の縁。犬歯より奥はえんじ色に沈む。
    inside = ((zone[faces] == 1) | (zone[faces] == 2)).any(1)
    pick = (triangles >= 0) & inside[triangles]
    p = surface(pick)
    edge = ss(.43, .98, lm.mouth_a(p)) * ss(.006, .013, abs(p[:, 0]))
    depth = ss(-.49, -.43, lm.w2h(p)[:, 1])
    # 上あごの浅い横ひだ。舌の奥に向かって光が弱くなる。
    x, y, z = lm.w2h(p).T * 1000
    ridge = np.cos(1.59 * (y - .024 * x*x)) * ss(14, 7, abs(x)) * ss(-489, -482, y) * ss(-448, -461, y) * ss(482, 487, z)
    shade = 1 - .1 * edge - .41 * depth + .09 * ridge
    # 口角は頬の内側へ折れ、赤い粘膜の手前に細い暗い縁がある。
    w = bary[pick]
    boundary = (np.c_[1 - w.sum(1), w] * (rings[faces[triangles[pick]]] == rings.max())).sum(1)
    inner_lip = np.maximum(ss(0, .85, boundary), .76 * edge * ss(-.476, -.492, lm.w2h(p)[:, 1]))
    base[pick] = np.maximum(base[pick], [.55, .22, .21]) * (shade * (1 - .62 * inner_lip))[:, None]
    mask[pick, 2] = np.maximum(mask[pick, 2], .85 * ss(.3, .75, lm.mouth_a(p)) * inner_lip)
    row, col = np.nonzero(pick)
    np.maximum.at(orm[..., 0], (row // 2, col // 2), (.72 - .47 * depth + .08 * ridge) * (1 - .53 * inner_lip))

    x, y, z = vertices.T
    near = (abs(x) < .032) & (y < -.466) & (abs(z - lm.NOSE[2]) < .026)
    pick = (triangles >= 0) & (near[faces].any(1) & (zone[faces] == 0).all(1))[triangles]
    p = surface(pick)
    p[:, 0] = abs(p[:, 0])
    # 鼻孔の入口は3周目。鼻腔の奥まで続く輪の番号を面の中でも補間する。
    w = bary[pick]
    ring = (np.c_[1 - w.sum(1), w] * nostrils[faces[triangles[pick]]]).sum(1)
    hole = ss(2.46, 3.12, ring)
    a, b, c = lm.w2h(p).T
    u = np.stack([a, c], 1)
    distance = np.full(len(u), np.inf)
    for start, end in zip(lm.NOSE_EDGE, lm.NOSE_EDGE[1:]):
        step = end - start
        t = np.clip((u - start) @ step / (step @ step), 0, 1)
        distance = np.minimum(distance, np.linalg.norm(u - start - t[:, None] * step, axis=1))
    rim = ss(.0014, .0002, distance) * ss(-.490, -.496, b)
    # 鼻先を二分する浅い溝を上唇まで通し、中心の合わせ目に陰をつける。
    cleft = ss(.00134, .00018, a) * ss(.505, .499, c) * ss(.478, .481, c) * ss(-.489, -.495, b)
    lip = ss(.0035, .0003, abs(lm.mouth_g(p))) * ss(.011, .002, a) * ss(-.489, -.495, b)
    leather = lm.nose_mask(p)
    base[pick] *= 1 + leather[:, None] * [.015, .058, -.065]
    base[pick] *= (1 - np.maximum.reduce([.957 * hole, .54 * rim, .56 * cleft, .42 * lip]))[:, None]
    mask[pick, 2] *= 1 - np.maximum.reduce([ss(1.95, 2.8, ring), rim, leather, .68 * cleft, .75 * lip])

    # 革の細かな凹凸と、ひげ袋の横に並ぶ小さな毛穴は毛束より細かい。
    import coat
    fine = coat.fbm(p, 1250, 62, 2)
    base[pick] *= (1 + .145 * fine * leather)[:, None]
    x, z = a * 1000, c * 1000
    pigment = np.zeros(triangles.shape, 'f4')
    dots = np.zeros(len(x))
    for row in range(3):
        for col in range(4):
            dx = x - (9 + 4.3 * col + row * 1.3)
            dy = z - (485 + 4.55 * row + .66 * col)
            dots = np.maximum(dots, ss(1.94, .61, np.hypot(dx * .77, dy) - .3 * fine))
    pigment[pick] = .51 * dots * ss(-.477, -.49, b)

    # 口角の毛は合わせ目のそばまで続く。中央は唇の山を残す。
    mouth = ss(-.484, -.494, b) * ss(.474, .48, c) * ss(.49, .484, c)
    tail = ss(.0025, .012, a) * mouth
    mask[pick, 2] = np.maximum(mask[pick, 2], tail)
    # 鼻孔の奥は光源が映り込まない。粗さと遮蔽の絵は肌の絵の半分の解像度
    row, col = np.nonzero(pick)
    cavity = np.zeros(orm.shape[:2])
    np.maximum.at(cavity, (row // 2, col // 2), np.maximum.reduce([hole, .7 * rim, .75 * cleft]))
    from scipy.ndimage import maximum_filter
    cavity = np.maximum(cavity, .72 * maximum_filter(cavity, size=3))
    orm[..., 0] *= 1 - .74 * cavity
    orm[..., 1] += (.96 - orm[..., 1]) * cavity
    return fade, pigment


PART, WIDE = 11., 38.


def lips(vertices, gap, rings, zone, faces, weights, index, pivot):
    """口の縁を上下別の曲線に沿わせ、ひげ袋とあごにはなだらかに伝える。"""
    from scipy.sparse import csr_matrix
    from scipy.interpolate import PchipInterpolator
    edge = rings == rings.max()
    lower = gap[edge] < 0
    angle = np.degrees(lm.mouth_a(vertices[edge]))
    side = np.sign(vertices[edge, 0])
    center = [0, EYE[1] - DROP, EYE[2]]
    p = shape(vertices[:, [0, 2, 1]] * [lm.SCALE, lm.SCALE, -lm.SCALE]) * 1000 - center
    # 隣接頂点の平均。唇の表裏は空間の距離が近くても混ざらないようにする。
    a, b = faces.ravel(), np.roll(faces, 1, axis=1).ravel()
    q = csr_matrix((np.ones(len(a)), (a, b)), shape=(len(p),) * 2)
    q = q.multiply(1 / q.sum(1)).tocsr()
    jaw, head = index['jaw'], index['head']
    names = [index[k + s] for s in 'lr' for k in ('lip_corner_', 'whisker_')]
    inside = (zone == 1) | (zone == 2)
    fade = np.maximum(ss(0, 7, rings), inside)
    for i in names:
        take = weights[:, i] * fade
        weights[:, i] -= take
        weights[:, head] += take
    w = weights[:, jaw].copy()
    w[edge] = np.where(lower, 1., 0.) * (1 - ss(27, 73, angle)) + .41 * ss(27, 73, angle)
    region = ss(10, 3, np.abs(p[:, 1] + 30)) * ss(32, 17, abs(p[:, 0])) * ss(-11, 2, p[:, 2])
    for _ in range(15):
        w += (q @ w - w) * .7 * region * ~edge
    floor = (zone == 2) * ss(13, 8, abs(p[:, 0])) * ss(-21, -4, p[:, 2])
    w += (1 - w) * floor
    # あごの裏は奥歯や舌の付け根と一緒に動く。
    x, y, z = p.T
    chin = (zone == 0) * ss(23, 10, abs(x)) * ss(-30, -34, y) * ss(-29, -7, z)
    w += (1 - w) * chin * ss(5, -3, z)
    w = np.minimum(w, weights[:, jaw] + weights[:, head])
    weights[:, head] = np.maximum(weights[:, head] + weights[:, jaw] - w, 0)
    weights[:, jaw] = w
    origin = pivot * 1000 - center
    def pose(degrees, upper, bottom):
        # 回転後の縁から、スキニング前に足すべき変位を逆算する。
        c, s = np.cos(np.radians(degrees)), np.sin(np.radians(degrees))
        rot = np.eye(3) + w[:, None, None] * np.array([[0, 0, 0], [0, c - 1, -s], [0, s, c - 1]])
        rest = np.einsum('ijk,ik->ij', rot, p - origin) + origin
        def curve(points):
            return PchipInterpolator([0, 8, 16, 24, 32, 44, 56, 66, 72], points)(angle)
        target = np.where(lower[:, None], curve(bottom), curve(upper))
        target[:, 0] *= side
        moved = rest.copy()
        moved[edge] = target
        for _ in range(50):
            delta = q @ (moved - rest) - (moved - rest)
            moved += .8 * delta * (region * ~edge)[:, None]
        fold = .175 * ss(6, 13, abs(x)) * ss(7, 1, z)
        if degrees == PART:
            fold += .095 * ss(4, 7, abs(x)) * ss(15, 11, z)
        moved[:, 0] *= 1 - inside * fold
        offset = np.linalg.solve(rot, (moved - rest)[..., None])[..., 0]
        offset[:, 1] -= (4.5 if degrees == WIDE else 1.7) * chin * ss(13, 3, z)
        return offset * .001

    part = pose(PART,
        [[0,-29.5,17], [3.4,-30.3,16.7], [5.7,-31.1,15.6], [7.1,-32.2,14], [7.7,-33.3,12], [7.75,-34.1,10], [7.5,-34.6,8.4], [7.2,-35,6.8], [7,-35.2,5]],
        [[0,-37.2,16.4], [3.5,-37.1,16.2], [5.6,-36.8,15.6], [6.8,-36.3,14], [7.25,-35.9,12.2], [7.45,-35.5,10.1], [7.45,-35.3,8.7], [7.2,-35.25,6.8], [7,-35.2,5]])
    wide = pose(WIDE,
        [[0,-26.8,17], [4,-27.4,16.6], [7.7,-28.4,15.1], [10,-29.7,13.6], [11.7,-31.5,11.9], [12.5,-33,10], [12.9,-35,7.5], [12.8,-37.3,5.5], [12.3,-40.6,4]],
        [[0,-55.2,6.1], [4,-54.9,6], [6.8,-54.2,5.6], [8.6,-53,5.2], [9.55,-52,4.8], [10.5,-50,4.2], [11.5,-47.3,3.9], [12,-44,3.8], [12.3,-40.6,4]])
    return part, wide


def inside(vertices, kind, lower):
    p = shape(vertices)
    x, y, z = (p * 1000 - [0, EYE[1], EYE[2]]).T
    if kind == 'tongue':
        # 舌根はのどに続き、犬歯の間から丸く薄い先がのぞく。
        root = ss(3, -9, z)
        tip = ss(2, 9, z)
        p[:, 0] *= .9 + .09 * root + .13 * tip
        p[:, 1] += .0004 + .0009 * root - .00037 * tip
        p[:, 2] += .0032 * tip - .006 * root + .0008 * tip * (x / 4)**2
    else:
        molar = ss(9, 5, z)
        p[:, 0] *= .93 - .16 * molar
        p[:, 1] += np.where(lower, -1., 1.) * (.00055 * ss(4, 7, abs(x)) + .00045 * molar) - .00125 * lower * ss(5, 3.5, abs(x))
        p[:, 2] -= .00075
    return p
