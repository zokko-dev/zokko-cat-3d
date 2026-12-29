"""ほかの毛色のための、根元ごとの模様の値。基本の縞・白・色味は scripts/coat.py が決め、ここでは足りない分だけを足す。
どれも 0-1 で、.5 が境目。境目の硬さと使うかどうかは描画側（CatConfig.ts の毛色の表）が決める。"""
import numpy as np, coat, lm
from coat import ss, fbm


LONG = 2.6          # 「長毛での伸びやすさ」の上限。1 = 胴と同じだけ伸びる。えり巻きと頬はそれより長い。src/cat/CatConfig.ts の LONG と同じ値


def extra(p, n, r):
    """p,n: 作業空間の点と法線, r: coat.regions → 辞書。patch=三毛の色の付く所, hue=三毛の茶(1)と黒(0), hachi=ハチワレの白, long=長毛になったときの伸びやすさ"""
    x, y, z = r['x'], p[:, 1], p[:, 2]
    hx, hy, hz = r['h'].T
    head, tail, fl, hl = r['head'], r['tail'], r['fleg'], r['hleg']
    legs = np.maximum(fl, hl)
    wob = fbm(p, 24, 61)
    # 三毛: 背と頭と尾に大きな斑、腹・脚・口元は白
    core = p * (1 - tail)[:, None] + np.c_[0 * x, .3 + .55 * r['tail_s'], 0 * x + .4] * tail[:, None]          # 尾は輪切りに染まる（縦に割れない）
    big = fbm(core + [.031, .012, 0], 4.2, 62, 2) + .35 * fbm(core + [.3, .1, .2], 11, 66, 2)
    up = ss(-.55, .45, r['nz']) * ss(.20, .30, z)
    patch = .30 + .62 * big + .34 * up - .70 * legs + .34 * tail + .10 * wob
    face = 1.35 - ss(.050, .012, np.abs(p[:, 0] - .006)) * ss(.575, .545, hz) * 1.3 - 1.4 * ss(.520, .500, hz)
    patch = patch * (1 - head) + np.clip(face * .72 + .30 * big, 0, 1) * head
    hue = .56 + .75 * fbm(core + [.13, .05, .21], 4.6, 63, 2) + .35 * fbm(core + [.7, .2, .4], 13, 67, 2) + .30 * np.sign(p[:, 0]) * head
    # ハチワレ: 額から左右へ八の字に開く白、胸・腹・足先も白
    w = np.interp(hz, [.500, .512, .525, .540, .556, .572], [.060, .040, .0235, .0125, .0050, -.004]) + .0022 * wob
    mask = ss(-.0035, .0035, w - hx) * ss(-.402, -.425, hy)
    W = np.interp(z, [.24, .30, .35, .40, .45, .50], [.040, .046, .050, .048, .046, .046])
    chest = ss(1.10, .92, x / W + .14 * wob) * ss(-.05, .22, r['fwd']) * ss(-.150, -.185, y)
    belly = ss(-.05, -.35, r['nz'] + .14 * wob) * ss(.330, .295, z)
    sock = fl * ss(.008, -.008, z - .105 - .012 * wob) + hl * ss(.008, -.008, z - .120 - .014 * wob)
    chin = ss(.482, .474, hz + .003 * wob) * head
    hachi = np.maximum.reduce([mask * head, chin, chest * (1 - head), belly * (1 - head), sock]) * (1 - tail)
    # 長毛: 首のえり巻き・頬・胸・腹・ももの後ろ・尾がよく伸び、目鼻のまわりと脚は短いまま
    side = ss(.75, .10, r['nz'])                                            # 首の背側は寝かせ、横と前をふくらませる
    long = .55 + (.45 + .62 * side) * r['neck'] + .35 * ss(.1, .6, r['fwd']) * (1 - head) + .30 * ss(-.2, -.7, r['nz']) + .35 * r['thigh'] * ss(.1, .7, r['ny'])
    long = long * (1 - legs * .72)
    cheek = ss(-.452, -.408, hy) * ss(.566, .528, hz)                    # 頬ひげ: 目尻の下から後ろ、あごの角へかけて
    jaw = ss(-.470, -.440, hy) * ss(-.15, -.65, r['nz']) * ss(.500, .478, hz)      # あごの下
    nape = ss(-.405, -.360, hy)                                            # 耳の後ろから首へ
    long = long * (1 - head) + head * np.maximum.reduce([.06 + 1.85 * cheek, .06 + 1.40 * jaw, .06 + .90 * nape + .55 * nape * side])
    long = long * (1 - tail) + tail
    long = long * (1 - r['ear']) + .12 * r['ear']
    return {k: np.clip(v, 0, 1) for k, v in dict(patch=patch, hue=hue, hachi=hachi, long=np.clip(long, 0, LONG) / LONG).items()}


def under_white(g, p, n, r):
    """白で隠れている所にも縞の値を入れておく（白のない毛色で使う）。左右の反対側の値を写す"""
    m = coat.pattern(p * [-1, 1, 1], n * [-1, 1, 1])
    w = ss(.3, .8, g['white'])
    dark = g['dark'] * (1 - w) + np.where(m['white'] < .5, m['dark'], g['dark']) * w
    limb = np.maximum(r['fleg'], r['hleg'])
    return dark, np.maximum(g['lite'], w * (1 - limb) * .85)
