"""虹彩の画像（琥珀色）。反射光・まぶたの影は描かない（光はエンジンに任せる）。中心=瞳孔、半径 RL=角膜輪部。
uv run --quiet --python 3.12 --with numpy --with scipy --with pillow python scripts/62_eye.py [大きさ=2048] [輪部の半径=0.40] → textures/T_Kiji_Eye.png, T_Kiji_Eye_Normal.png"""
import sys, os, numpy as np; from PIL import Image; from scipy.ndimage import gaussian_filter as G, map_coordinates
H = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, H); from coat import srgb, to_srgb, ss
S = int(sys.argv[1]) if len(sys.argv) > 1 else 2048; RL = float(sys.argv[2]) if len(sys.argv) > 2 else .40; r = np.random.default_rng(12); y, x = np.mgrid[0:S, 0:S]; u, v = (x+.5)/S-.5, .5-(y+.5)/S; R = np.hypot(u, v)/RL; A = np.arctan2(v, u)
def fib(na, nr, s, wob):
    """放射状の繊維。角度の向きに細かく、半径の向きに長い"""
    g = G(r.normal(0, 1, (nr, na)), s, mode='wrap'); g /= g.std(); a = (A/(2*np.pi)+.5)*na+wob*np.sin(R*9+A*5); return map_coordinates(g, [np.clip(R, 0, 1.3)/1.3*(nr-1), a], order=1, mode='wrap')
f1, f2, f3 = fib(1500, 26, (3, 1.1), 5), fib(520, 18, (2, 1.2), 4), fib(120, 12, (1.6, 1.4), 1.5); f = .50*f1+.45*f2+.35*f3; cr = G(r.normal(0, 1, (S//8, S//8)), 2.2); cr = np.asarray(Image.fromarray((cr/cr.std()).astype('f4')).resize((S, S), Image.BICUBIC))
m = lambda a, b, w: a+(b-a)*np.asarray(w)[..., None]; c = m(srgb(214, 176, 92), srgb(206, 148, 52), ss(.25, .55, R+.03*f3)); c = m(c, srgb(168, 104, 34), ss(.55, .92, R+.035*f2)); c = m(c, srgb(178, 172, 96), .40*ss(.46, .28, R+.04*f2))        # 瞳孔のまわりはわずかに緑がかる
c = c*(1+.20*f+.07*cr*ss(.3, .6, R))[..., None]; c = c*(1+.28*np.exp(-((R-.43-.02*f3)/.035)**2))[..., None]; c = c*(1-.86*ss(.86, 1.0, R+.012*f2))[..., None]; sc = srgb(150, 132, 120)*(1-.55*ss(1.10, 1.0, R))[..., None]; c = m(c, sc, ss(.995, 1.045, R)); PU = .17/.40; c = c*(1-.55*ss(PU+.05, PU, R))[..., None]; c = np.clip(c, .004, .9); c = m(c, np.array([.0008]*3), ss(PU+.004, PU-.006, R))      # 瞳孔の縁より内側（穴の中）は黒
Image.fromarray((to_srgb(c)*255+.5).astype('u1')).save(H+'/../textures/T_Kiji_Eye.png'); h = G((f*.8+.5*cr)*ss(1.0, .9, R), 1.2)*S/2048*1.6; gy, gx = np.gradient(h); n = np.stack([-gx, gy, np.ones_like(h)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True); Image.fromarray(((n*.5+.5)*255+.5).astype('u1')).save(H+'/../textures/T_Kiji_Eye_Normal.png')
