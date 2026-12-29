/**
 * 毛の素材（fur.bin、約 0.8 MB）を、元の 14 MB の並びに戻す。まとめる側は tools/fur_pack.ts。Web Worker の中で動く（furWorker.ts）。
 *
 * しくみ: 毛は scripts/70_groom.py が numpy の乱数（PCG64、種は固定）で植えている。そこで同じ乱数を再生し、毛の生え方を
 * もう一度計算して値を予測する。ファイルに入っているのは予測との差だけで、適応型の 2 値 rANS で詰めてある。
 * 予測が外れても差が大きくなるだけで、値は必ず元に戻る。使う計算は + - * / と平方根だけ（どのブラウザでも同じ結果になる）。
 */
export interface Surface { pos: ArrayLike<number>; tri: ArrayLike<number> }      // mesh.bin の body.pos（xyz）と body.tri
/** 2 値の符号器の口。復号では v を無視して読んだ値を返し、圧縮（tools/fur_pack.ts）では v を書いてそのまま返す */
export interface Coder { bit(c: number, v: number): number }

const TWO32 = 4294967296, MASK = (1n << 128n) - 1n, MUL = 0x2360ED051FC65DA44385DF649FCCF645n;

// ---------------------------------------------------------------- 決まった結果になる初等関数
function exp(x: number): number { const y = x / 1024; let s = 1, t = 1; for (let i = 1; i < 9; i++) s += t *= y / i; for (let i = 0; i < 10; i++) s *= s; return s; }
function log(y: number): number { let x = 0; for (let i = 0; i < 60; i++) { const e = exp(x), d = 2 * (y - e) / (y + e); x += d; if (Math.abs(d) < 1e-15) break; } return x; }
const sq = (x: number) => x * x;
const pow = (a: number, b: number) => a > 0 ? exp(b * log(a)) : 0;
/** |x| < 1.7 で誤差 1e-9 */
const sin = (x: number) => { const q = x * x; return x * (1 - q / 6 * (1 - q / 20 * (1 - q / 42 * (1 - q / 72 * (1 - q / 110 * (1 - q / 156)))))); };
const cos = (x: number) => { const q = x * x; return 1 - q / 2 * (1 - q / 12 * (1 - q / 30 * (1 - q / 56 * (1 - q / 90 * (1 - q / 132 * (1 - q / 182)))))); };
const acos = (x: number) => { const a = Math.abs(x), y = Math.sqrt(1 - Math.min(1, a)) * (1.5707963050 + a * (-.2145988016 + a * (.0889789874 + a * (-.0501743046 + a * (.0308918810 + a * (-.0170881256 + a * (.0066700901 - a * .0012624911))))))); return x < 0 ? 3.141592653589793 - y : y; };
const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** 0..top に丸める */
const fit = (x: number, top: number) => x < 0 ? 0 : x > top ? top : x + .5 | 0, u8 = (x: number) => fit(x * 255, 255);

// ---------------------------------------------------------------- numpy の default_rng（PCG64）
const ZR = 3.654152885361009, ZV = 0.004928673233974655;                // ziggurat 256 段の右端と、1 段の面積
const ZIG = (() => {
  const K = new Float64Array(256), W = new Float64Array(256), Y = new Float64Array(257), T = 4503599627370496, f = exp(-.5 * ZR * ZR); let x = ZR;
  K[0] = x * f / ZV * T; W[0] = ZV / f / T; W[255] = x / T; Y[255] = f; Y[0] = 1;
  for (let i = 254; i > 0; i--) { const p = x; x = Math.sqrt(-2 * log(ZV / p + Y[i + 1])); K[i + 1] = x / p * T; W[i] = x / T; Y[i] = exp(-.5 * x * x); }
  return { K, W, Y };
})();
export class Rng {
  private half = -1; s: bigint; private readonly inc: bigint;
  constructor(s: bigint, inc: bigint) { this.s = s; this.inc = inc; }
  /** 状態を n 回進めたときの倍率と足し算 */
  private jump(n: number): [bigint, bigint] { let a = 1n, c = 0n; for (let m = MUL, p = this.inc; n > 0; n = Math.floor(n / 2)) { if (n % 2) { a = a * m & MASK; c = c * m + p & MASK; } p = (m + 1n) * p & MASK; m = m * m & MASK; } return [a, c]; }
  skip(n: number): void { const [a, c] = this.jump(n); this.s = this.s * a + c & MASK; }
  /** これから出る 64 bit の乱数 n 個を [下位, 上位, …] で返す（状態は進めない）。4 本を交互に計算して速くする */
  raw(n: number): Uint32Array {
    const out = new Uint32Array(2 * n), L = new Float64Array(16), [m, c4] = this.jump(4), w = (x: bigint, i: number, b = 32) => Number(x >> BigInt(b * i) & (1n << BigInt(b)) - 1n), H = 1 / 65536, S = 1 / TWO32;
    for (let l = 0; l < 4; l++) { const [a, c] = this.jump(l + 1), s = this.s * a + c & MASK; for (let i = 0; i < 4; i++) L[4 * l + i] = w(s, i); }
    const m0 = w(m, 0, 16), m1 = w(m, 1, 16), m2 = w(m, 2, 16), m3 = w(m, 3, 16), m4 = w(m, 4, 16), m5 = w(m, 5, 16), m6 = w(m, 6, 16), m7 = w(m, 7, 16), i0 = w(c4, 0), i1 = w(c4, 1), i2 = w(c4, 2), i3 = w(c4, 3);
    for (let k = 0; k < n; k++) {
      const l = (k & 3) << 2, a = L[l], b = L[l + 1], c = L[l + 2], d = L[l + 3];
      const x = a ^ c, y = b ^ d, r = d >>> 26, u = r & 32 ? y : x, v = r & 32 ? x : y, z = r & 31;
      out[2 * k] = z ? u >>> z | v << 32 - z : u; out[2 * k + 1] = z ? v >>> z | u << 32 - z : v;
      let q = a * m1, t = a * m0 + (q & 65535) * 65536 + i0, e = Math.floor(t * S) + Math.floor(q * H); L[l] = t >>> 0;
      q = a * m3 + b * m1; t = a * m2 + b * m0 + (q & 65535) * 65536 + i1 + e; e = Math.floor(t * S) + Math.floor(q * H); L[l + 1] = t >>> 0;
      q = a * m5 + b * m3 + c * m1; t = a * m4 + b * m2 + c * m0 + (q & 65535) * 65536 + i2 + e; e = Math.floor(t * S) + Math.floor(q * H); L[l + 2] = t >>> 0;
      q = a * m7 + b * m5 + c * m3 + d * m1; L[l + 3] = (a * m6 + b * m4 + c * m2 + d * m0 + (q & 65535) * 65536 + i3 + e) >>> 0;
    }
    return out;
  }
  uniform<T extends Float64Array | Float32Array>(o: T, lo = 0, hi = 1): T {
    const n = o.length, r = this.raw(n), w = (hi - lo) / 9007199254740992; this.skip(n);
    for (let i = 0; i < n; i++) o[i] = lo + w * (r[2 * i + 1] * 2097152 + (r[2 * i] >>> 11));
    return o;
  }
  normal(n: number): Float32Array {
    const { K, W, Y } = ZIG, o = new Float32Array(n), r = this.raw(Math.ceil(n * 1.03) + 99); let p = 0; const one = () => { const x = (r[p + 1] * 2097152 + (r[p] >>> 11)) / 9007199254740992; p += 2; return x; };
    for (let i = 0; i < n;) {
      const lo = r[p], m = (r[p + 1] & 0x1fffffff) * 8388608 + (lo >>> 9), k = lo & 255; let x = m * W[k]; p += 2;
      if (m >= K[k]) {
        if (k) { if ((Y[k - 1] - Y[k]) * one() + Y[k] >= exp(-.5 * x * x)) continue; }
        else { let a = 0, b = 0; do { a = -log(1 - one()) / ZR; b = -log(1 - one()); } while (b + b <= a * a); o[i++] = lo >>> 17 & 1 ? -ZR - a : ZR + a; continue; }
      }
      o[i++] = lo & 256 ? -x : x;
    }
    this.skip(p / 2); return o;
  }
  /** 0..n-1 を後ろから m 個ぶん混ぜる。mask は shuffle、そうでなければ choice の引き方 */
  shuffle(n: number, m: number, mask: boolean): Uint32Array {
    const a = new Uint32Array(n), r = this.raw(m + 99); let p = 0, h = this.half; for (let i = 0; i < n; i++) a[i] = i;
    const next = () => { if (h >= 0) { const x = h; h = -1; return x; } p += 2; h = r[p - 1]; return r[p - 2]; };
    for (let i = n - 1, e = Math.max(1, n - m); i >= e; i--) {
      let j = 0;
      if (mask) { const k = (1 << 32 - Math.clz32(i)) - 1; do j = next() & k; while (j > i); }
      else { let q = 0; do q = next() * (i + 1); while (q % TWO32 < (TWO32 - 1 - i) % (i + 1)); j = Math.floor(q / TWO32); }
      const x = a[i]; a[i] = a[j]; a[j] = x;
    }
    this.half = h; this.skip(p / 2); return a;
  }
}

// ---------------------------------------------------------------- 符号
class Decoder implements Coder {
  private readonly p = new Uint16Array(1 << 17).fill(16384); private readonly s: Int32Array; private readonly d: Uint16Array;      // p: 1 が出る確率（32768 分の）, s: [状態, 次に読む位置]
  constructor(d: Uint16Array) { this.d = d; this.s = Int32Array.of(d[0] << 16 | d[1], 2); }
  bit(c: number): number {
    const { p, s: S } = this, q = p[c], x = S[0], s = x & 32767, b = s < q ? 1 : 0; let y: number;
    if (b) { y = Math.imul(q, x >> 15) + s; p[c] = q + (32768 - q >> 5); } else { y = Math.imul(32768 - q, x >> 15) + s - q; p[c] = q - (q >> 5); }
    S[0] = y < 32768 ? y << 16 | this.d[S[1]++] : y;
    return b;
  }
}
/** 差 v を、0 か・符号・桁数・中身の順に書く。文脈 c ごとに 64 個の確率を使う */
export function sym(k: Coder, c: number, v: number): number {
  c *= 64;
  if (!k.bit(c, v ? 1 : 0)) return 0;
  const neg = k.bit(c + 1, v < 0 ? 1 : 0); let m = v < 0 ? -v : v, e = 0; const top = 31 - Math.clz32(m);
  while (k.bit(c + 2 + Math.min(e, 16), e < top ? 1 : 0)) e++;
  let r = 1; const g = c + 19 + Math.min(e, 14) * 3;
  for (let i = e - 1; i >= 0; i--) r = 2 * r + k.bit(i === e - 1 ? g : i === e - 2 ? g + 1 + (r & 1) : c + 63, m >>> i & 1);
  return neg ? -r : r;
}

// ---------------------------------------------------------------- 近い点を探すための格子
class Grid {
  /** around が見つけた点: 番号・座標・中心からの距離（近い順）。best は nearest が返した番号と距離の 2 乗（近い順） */
  readonly id = new Uint32Array(4096); readonly best = new Float64Array(8); readonly who = new Uint32Array(8);
  private readonly d = new Float64Array(4096); private readonly c = new Float64Array(3 * 4096); private count = 0; private x = 0; private y = 0; private z = 0;
  private readonly lo = [1e9, 1e9, 1e9]; private readonly n = [0, 0, 0]; private readonly start: Uint32Array; private readonly at: Uint32Array; private readonly q: Float64Array; private readonly cell: number; private readonly m: number;
  constructor(p: Float64Array, cell: number, m: number) {
    const count = p.length / 3, hi = [-1e9, -1e9, -1e9], { lo, n } = this; this.cell = cell; this.m = m; for (let i = 0; i < p.length; i++) { const a = i % 3; lo[a] = Math.min(lo[a], p[i]); hi[a] = Math.max(hi[a], p[i]); }
    for (let a = 0; a < 3; a++) n[a] = Math.floor((hi[a] - lo[a]) / cell) + 1;
    const at = (i: number) => (this.k(2, p[3 * i + 2]) * n[1] + this.k(1, p[3 * i + 1])) * n[0] + this.k(0, p[3 * i]), s = this.start = new Uint32Array(n[0] * n[1] * n[2] + 1); this.at = new Uint32Array(count); this.q = new Float64Array(3 * count);
    for (let i = 0; i < count; i++) s[at(i)]++; for (let i = 1; i < s.length; i++) s[i] += s[i - 1];
    for (let i = count - 1; i >= 0; i--) { const j = --s[at(i)]; this.at[j] = i; for (let a = 0; a < 3; a++) this.q[3 * j + a] = p[3 * i + a]; }
  }
  private k(a: number, x: number) { return Math.min(this.n[a] - 1, Math.max(0, Math.floor((x - this.lo[a]) / this.cell))); }
  /** 三角形 abc の中のどこから見ても、近い順に m 個の中へ入りうる点を全部集めておく */
  around(V: Float64Array, a: number, b: number, e: number): void {
    const { q, d, c, n, start, id, at, best, m } = this, x = this.x = (V[a] + V[b] + V[e]) / 3, y = this.y = (V[a + 1] + V[b + 1] + V[e + 1]) / 3, z = this.z = (V[a + 2] + V[b + 2] + V[e + 2]) / 3; let rho = 0; for (const v of [a, b, e]) rho = Math.max(rho, Math.sqrt(sq(V[v] - x) + sq(V[v + 1] - y) + sq(V[v + 2] - z)));
    for (let r = 2 * rho + this.cell * .6; ; r *= 1.5) {
      const x0 = this.k(0, x - r), x1 = this.k(0, x + r), y0 = this.k(1, y - r), y1 = this.k(1, y + r), z0 = this.k(2, z - r), z1 = this.k(2, z + r), r2 = r * r; let k = 0; best.fill(1e9);
      for (let w = z0; w <= z1; w++) for (let v = y0; v <= y1; v++) { const row = (w * n[1] + v) * n[0]; for (let j = start[row + x0], e = start[row + x1 + 1]; j < e; j++) {
        const X = q[3 * j] - x, Y = q[3 * j + 1] - y, Z = q[3 * j + 2] - z, D = X * X + Y * Y + Z * Z; if (D > r2) continue;
        id[k] = j; d[k++] = D; if (D < best[m - 1]) { let t = m - 1; for (; t > 0 && best[t - 1] > D; t--) best[t] = best[t - 1]; best[t] = D; }
      } }
      const R = Math.sqrt(best[m - 1]) + 2 * rho, R2 = R * R; if (R > r) continue;
      let o = 0; for (let j = 0; j < k; j++) if (d[j] <= R2) { const D = d[j], i = id[j]; let t = o++; for (; t > 0 && d[t - 1] > D; t--) { d[t] = d[t - 1]; id[t] = id[t - 1]; } d[t] = D; id[t] = i; }
      for (let j = 0; j < o; j++) { const i = id[j]; id[j] = at[i]; d[j] = Math.sqrt(d[j]); c[3 * j] = q[3 * i]; c[3 * j + 1] = q[3 * i + 1]; c[3 * j + 2] = q[3 * i + 2]; }
      this.count = o; return;
    }
  }
  /** 三角形の中の 1 点から近い m 個を、who と best に入れる */
  nearest(x: number, y: number, z: number): void {
    const { id, d, c, best, who, count } = this, m = this.m - 1, off = Math.sqrt(sq(x - this.x) + sq(y - this.y) + sq(z - this.z)); best.fill(1e9); let lim = 1e9;
    for (let q = 0; q < count && d[q] <= lim; q++) { const X = c[3 * q] - x, Y = c[3 * q + 1] - y, Z = c[3 * q + 2] - z, e = X * X + Y * Y + Z * Z; if (e < best[m]) { let j = m; for (; j > 0 && best[j - 1] > e; j--) { best[j] = best[j - 1]; who[j] = who[j - 1]; } best[j] = e; who[j] = id[q]; lim = Math.sqrt(best[m]) + off + 1e-9; } }
  }
}

// ---------------------------------------------------------------- 本体。圧縮と復号で同じ関数を通る
/** 見出し（f8 の並び）の番号。Unit: 面を含むとき 1m を何等分した整数か（0 なら含まない）, M: 毛の数（0 なら圧縮せずに入れてある）, Seeds: 乱数の種 3 つの状態, Hash: 元のファイルの照合値 */
export const H = { Unit: 0, M: 1, N: 2, Kept: 3, Cores: 4, First: 5, Flat: 6, MaxLength: 7, BitsD: 8, StepL: 9, StepA: 10, Seeds: 11, Verts: 35, Tris: 36, Hash: 37, Size: 38 } as const;
/** words: fur.bin そのもの（u4 の並び）, kept: 毛ごとの乱数の番号, field: 頂点ごとの毛流れ */
export interface Data { words: Uint32Array; kept: Uint32Array; field: Int32Array }
const SCALE = .58, MM = 1e-3 / SCALE, RAD = 3.141592653589793 / 180, SMOOTH = 11;
const EAR = { B: [.044820000000000006, -.37996000144892006, .5320003260149947], F: [.39663579015636824, -.8656267117187014, -.3055657800312427], W: [.3970609747845615, -.13834257445445425, .9073058549334109], S: [.8276609404038391, .48119822116502275, -.2888349696235735], H: .0601116743163953 };
export const rngAt = (h: Float64Array, i: number) => { const w = (j: number) => [3, 2, 1, 0].reduce((s, q) => s << 32n | BigInt(h[H.Seeds + 8 * i + j + q]), 0n); return new Rng(w(0), w(4)); };

export function model(k: Coder, h: Float64Array, d: Data, V: Float64Array, F: Uint32Array): void {
  const M = h[H.M], N = h[H.N], nc = h[H.Cores], nv = V.length / 3, nt = F.length / 3, first = h[H.First], { words: W, kept, field } = d, at = order(h), base = 3 * nc + (nc & 1), triOf = new Uint32Array(M);
  /** 毛 i の最初の語の位置。語ごとに並ぶので、次の語は span だけ先 */
  const place = (i: number) => at[i] < first ? base + at[i] : base + 10 * first + at[i], span = (i: number) => at[i] < first ? first : M - first;
  let ctx = 0; const ctxs = (n: number) => { const c = ctx; ctx += n; return c; };
  // ---- 面: 法線と、頂点の隣
  const Nn = normals(V, F);
  const nb = Array.from({ length: nv }, () => [] as number[]); for (let i = 0; i < 3 * nt; i += 3) for (let j = 0; j < 3; j++) for (const b of [F[i + (j + 1) % 3], F[i + (j + 2) % 3]]) if (!nb[F[i + j]].includes(b)) nb[F[i + j]].push(b);
  const start = new Uint32Array(nv + 1); const gap2 = (a: number, b: number) => sq(V[3 * a] - V[3 * b]) + sq(V[3 * a + 1] - V[3 * b + 1]) + sq(V[3 * a + 2] - V[3 * b + 2]); nb.forEach((r, v) => { start[v + 1] = start[v] + r.length; r.sort((a, b) => gap2(v, a) - gap2(v, b)); }); const ring = Uint32Array.from(nb.flat()), near = new Float64Array(4 * ring.length); for (let v = 0; v < nv; v++) for (let i = start[v]; i < start[v + 1]; i++) { near[4 * i] = gap2(v, ring[i]) / 4; for (let a = 0; a < 3; a++) near[4 * i + 1 + a] = V[3 * ring[i] + a]; }

  // ---- 頂点ごとの毛流れ（向き・長さ mm・寝かせ角）。先に読んだ隣の平均からの差で入っている
  const FD = new Float64Array(5 * nv), cF = ctxs(9), shD = 32 - h[H.BitsD], stD = 2 * Math.PI / (1 << h[H.BitsD]); let last = [0, 0, 0];
  for (let v = 0; v < nv; v++) {
    const m = [0, 0, 0, 0, 0]; let W = 0; for (let q = start[v]; q < start[v + 1]; q++) { const u = ring[q]; if (u < v) { const x = V[3 * u] - V[3 * v], y = V[3 * u + 1] - V[3 * v + 1], z = V[3 * u + 2] - V[3 * v + 2], w = 1 / (x * x + y * y + z * z + 1e-7); W += w; for (let a = 0; a < 5; a++) m[a] += w * FD[5 * u + a]; } }
    if (!W) { W = 1; if (v) for (let a = 0; a < 5; a++) m[a] = FD[5 * v - 5 + a]; }
    const [t, b] = frame(Nn, v), dot = (p: number[]) => m[0] * p[0] + m[1] * p[1] + m[2] * p[2], r = Math.sqrt(sq(dot(t)) + sq(dot(b))) || 1, th = acos(dot(t) / r) * (dot(b) < 0 ? -1 : 1), c = last.map((x) => x < 6 ? 0 : x < 40 ? 1 : 2);
    const e = [field[3 * v] - Math.round(th / stD) << shD >> shD, field[3 * v + 1] - Math.round(m[3] / W / h[H.StepL]), field[3 * v + 2] - Math.round(m[4] / W / h[H.StepA])].map((x, j) => sym(k, cF + 3 * j + c[j], x)); last = e.map(Math.abs);
    field[3 * v] = e[0] + Math.round(th / stD) << shD >> shD; field[3 * v + 1] = e[1] + Math.round(m[3] / W / h[H.StepL]); field[3 * v + 2] = e[2] + Math.round(m[4] / W / h[H.StepA]);
    const a = field[3 * v] * stD / 4, S = 2 * sin(a) * cos(a), C = 1 - 2 * sq(sin(a)), s2 = 2 * S * C, c2 = 1 - 2 * S * S; for (let j = 0; j < 3; j++) FD[5 * v + j] = t[j] * c2 + b[j] * s2; FD[5 * v + 3] = field[3 * v + 1] * h[H.StepL]; FD[5 * v + 4] = field[3 * v + 2] * h[H.StepA];
  }

  // ---- 乱数の再生（scripts/70_groom.py が引く順）
  const R = rngAt(h, 0), f32 = () => new Float32Array(M), uni = (lo?: number, hi?: number) => R.uniform(f32(), lo, hi);
  R.skip(N); const ra = R.uniform(new Float64Array(N)), rb = R.uniform(new Float64Array(N)); R.skip(N);
  const rank = R.shuffle(h[H.Kept], h[H.Kept], true).subarray(0, M).sort(), rUnder = uni(), rL0 = uni(.5, .78), rL1 = uni(.86, 1.12), rTuft = uni(), rL2 = uni(8, 18), rL3 = uni(2, 4.2), rStray = uni(), rLift = uni(.65, 1.35), rTurn = R.normal(M);

  // ---- 1 周目: 根元の三角形と位置、毛の種類
  const cTri = ctxs(2 * 256), cKeep = ctxs(3), cGrp = ctxs(64), cTuft = ctxs(2), P = new Float64Array(3 * M), D = new Float32Array(3 * M), L = f32(), A = f32(), grp = new Uint8Array(M), tuft = new Uint8Array(M), grid = new Grid(V, .01, 6), bd = grid.best, bi = grid.who, nrm = [0, 0, 0];
  /** 毛 i の重心座標から、位置 P と法線 nrm */
  const root = (i: number) => {
    const t = 3 * triOf[i], a = Math.sqrt(ra[kept[i]]), b = rb[kept[i]], w0 = 1 - a, w1 = a * (1 - b), w2 = a * b, u = 3 * F[t], v = 3 * F[t + 1], w = 3 * F[t + 2], x = w0 * Nn[u] + w1 * Nn[v] + w2 * Nn[w], y = w0 * Nn[u + 1] + w1 * Nn[v + 1] + w2 * Nn[w + 1], z = w0 * Nn[u + 2] + w1 * Nn[v + 2] + w2 * Nn[w + 2], l = 1 / Math.sqrt(x * x + y * y + z * z);
    nrm[0] = x * l; nrm[1] = y * l; nrm[2] = z * l; for (let j = 0; j < 3; j++) P[3 * i + j] = w0 * V[u + j] + w1 * V[v + j] + w2 * V[w + j];
  };
  let tri = 0, cnt = 0, dens = 0, gap = 0, wasEar = 0, wasUnder = 0, wasTuft = 0, ears = 0, wMax = 0;
  for (let i = 0; i < M; i++) {
    // 三角形: 面積と毛の長さから、この三角形にあと何本ありそうかを文脈にする
    let step = 0; const p = place(i), to = W[p] & 0xffffff, g = W[p] >>> 24, mm = (W[p + 5 * span(i)] >>> 16 & 255) / 255 * h[H.MaxLength] * 1000;
    for (; ;) {
      if (cnt < 0) { const a = 3 * F[3 * tri], b = 3 * F[3 * tri + 1], c = 3 * F[3 * tri + 2], X = V[b] - V[a], Y = V[b + 1] - V[a + 1], Z = V[b + 2] - V[a + 2], x = V[c] - V[a], y = V[c + 1] - V[a + 1], z = V[c + 2] - V[a + 2], l = Math.max(2, (FD[5 * a / 3 + 3] + FD[5 * b / 3 + 3] + FD[5 * c / 3 + 3]) / 3); dens = Math.min(15, 31 - Math.clz32((sq(Y * z - Z * y) + sq(Z * x - X * z) + sq(X * y - Y * x)) / (l * l) * 4e12 + 1)); cnt = 0; }
      const go = k.bit((cTri + dens * 16 + Math.min(cnt, 15)) * 64, to > tri ? 1 : 0); if (!go) break; tri++; cnt = -1; step++;
    }
    cnt++;
    if (step) {
      const t = 3 * tri; grid.around(V, 3 * F[t], 3 * F[t + 1], 3 * F[t + 2]);
    }
    // 選ばれた根元の番号（重心座標はこの番号の乱数そのもの）
    const base = i ? kept[i - 1] + rank[i] - rank[i - 1] : rank[0]; gap = sym(k, cKeep + Math.min(gap, 2), kept[i] - base); kept[i] = base + gap; gap = Math.abs(gap); triOf[i] = tri; root(i);
    // 近い 6 頂点から、毛流れ・長さ・角度を補間する
    const x = P[3 * i], y = P[3 * i + 1], z = P[3 * i + 2], [nx, ny, nz] = nrm; grid.nearest(x, y, z);
    let sum = 0, X = 0, Y = 0, Z = 0, l = 0, a = 0; for (let j = 0; j < 6; j++) { const v = bi[j], e = Math.sqrt(bd[j]) + .0008, w = (Nn[3 * v] * nx + Nn[3 * v + 1] * ny + Nn[3 * v + 2] * nz > 0 ? 1 : 1e-6) / (e * e); sum += w; X += w * FD[5 * v]; Y += w * FD[5 * v + 1]; Z += w * FD[5 * v + 2]; l += w * FD[5 * v + 3]; a += w * FD[5 * v + 4]; }
    const m = 1 / Math.sqrt(X * X + Y * Y + Z * Z); D[3 * i] = X * m; D[3 * i + 1] = Y * m; D[3 * i + 2] = Z * m; L[i] = l / sum; A[i] = a / sum;
    // 種類: 0 下毛 1 上毛 2 短い毛 3 耳の中
    const short = L[i] < 7, r = rUnder[i] < (short ? .3 : .52) ? 1 : 0; let G = 3;
    wasEar = k.bit((cGrp + wasEar + (short ? 2 : 0)) * 64, g === 3 ? 1 : 0);
    if (wasEar) { ears++; if (rTuft[i] < .75) tuft[i] = wasTuft = k.bit((cTuft + wasTuft) * 64, Math.abs(mm - 1.2 * rL3[i]) > Math.abs(mm - .75 * rL2[i]) ? 1 : 0); }
    else { const u = k.bit((cGrp + 8 + 4 * r + (short ? 2 : 0) + wasUnder) * 64, g === 0 ? 1 : 0); if (r && short) wasUnder = u; G = u ? 0 : k.bit((cGrp + 16 + (short ? 1 : 0)) * 64, g === 2 ? 1 : 0) ? 2 : 1; }
    grp[i] = G; W[p] = tri + G * 16777216;
  }

  // ---- 残りの乱数
  const rEar = R.normal(3 * ears), core = R.shuffle(M, nc, false).slice(M - nc), rClump = uni(.45, 1.2), rPhase = uni(0, 6.28), rWidth = uni(.8, 1.2); R.normal(M);
  const rDark = R.normal(M), rWhite = R.normal(M), rBr = R.normal(M), rHue = R.normal(M), rBand = uni(), rPos = R.normal(M), rWid = R.normal(M), NT = rngAt(h, 2).uniform(new Float32Array(65536), -1, 1);
  /** coat.py の noise */
  const noise = (x: number, y: number, z: number, f: number, seed: number): number => {
    const o = seed * 17.31, a = x * f + o, b = y * f + o, c = z * f + o, i = Math.floor(a), j = Math.floor(b), l = Math.floor(c); let u = a - i, v = b - j, w = c - l; u *= u * (3 - 2 * u); v *= v * (3 - 2 * v); w *= w * (3 - 2 * w);
    const p = Math.imul(i, 73856093), q = Math.imul(j, 19349663), r = Math.imul(l, 83492791), s = Math.imul(seed, 2654435), P = p + 73856093, Q = q + 19349663, e = r ^ s, E = r + 83492791 ^ s;
    const p0 = NT[(p ^ q ^ e) & 65535], p1 = NT[(p ^ Q ^ e) & 65535], p2 = NT[(p ^ q ^ E) & 65535], p3 = NT[(p ^ Q ^ E) & 65535], x0 = p0 + (NT[(P ^ q ^ e) & 65535] - p0) * u, x1 = p1 + (NT[(P ^ Q ^ e) & 65535] - p1) * u, x2 = p2 + (NT[(P ^ q ^ E) & 65535] - p2) * u, x3 = p3 + (NT[(P ^ Q ^ E) & 65535] - p3) * u, y0 = x0 + (x1 - x0) * v;
    return 1.5 * (y0 + (x2 + (x3 - x2) * v - y0) * w);
  };
  const fbm = (x: number, y: number, z: number, f: number, seed: number) => (noise(x, y, z, f, seed) + .5 * noise(x, y, z, 2 * f, seed + 1)) / 1.4;
  // ---- 1 本を伸ばす（70_groom.py の「伸ばす」）。O[at..at+23] に、根元からの 8 点
  const tm = new Float64Array(8), tp = new Float64Array(8), c2 = new Float64Array(8), s2 = new Float64Array(8), tw = new Float64Array(8), earAt = new Int32Array(M); for (let i = 0, e = 0; i < M; i++) if (grp[i] === 3) earAt[i] = 3 * e++;
  const turnBy = (a: number) => { const x = a / 8; let s = sin(x), c = cos(x); for (let i = 0; i < 3; i++) [s, c] = [2 * s * c, 1 - 2 * s * s]; return [s, c]; };
  for (let j = 1; j < 8; j++) { tm[j] = (j - .5) / 7; tp[j] = pow(1 - tm[j], 1.15); [s2[j], c2[j]] = turnBy(j * 2.1); tw[j] = pow(j / 7, 1.6); }
  const grow = (i: number, O: Float64Array, at: number): void => {
    const o = 3 * i, x = P[o], y = P[o + 1], z = P[o + 2], G = grp[i], under = G === 0, ear = G === 3, FX = D[o], FY = D[o + 1], FZ = D[o + 2]; root(i); let [nx, ny, nz] = nrm, dx = FX, dy = FY, dz = FZ, l = L[i], a = A[i], m = 0;
    const stray = rStray[i] < .012 && l >= 7 && !ear;
    if (ear) {
      const s = x < 0 ? -1 : 1, t = tuft[i], q = earAt[i], f = t ? .55 : .1, e = t ? .75 : .2, { B, F: ef, W: ew, S } = EAR, v = [0, 1, 2].map((j) => ef[j] * f + ew[j] * .62 + S[j] * e + .2 * rEar[q + j]); m = 1 / Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]); dx = v[0] * m * s; dy = v[1] * m; dz = v[2] * m;
      l = t ? rL2[i] * (1 - .5 * Math.min(1, Math.max(0, ((s * x - B[0]) * ew[0] + (y - B[1]) * ew[1] + (z - B[2]) * ew[2]) / EAR.H))) : rL3[i]; a = t ? 42 : 12;
    } else {
      l *= (under ? rL0[i] : rL1[i]) * (1 + .1 * noise(x, y, z, 60, 31)) * (stray ? 1.22 : 1); a = a * rLift[i] + (under ? 6 : 0) + 5 * noise(x, y, z, 42, 32) + 4 * noise(x, y, z, 110, 36) + (stray ? 8 : 0);
      const t = rTurn[i] * (under ? .22 : .11) + .26 * noise(x, y, z, 30, 33) + .2 * noise(x, y, z, 95, 34); dx += (ny * FZ - nz * FY) * t; dy += (nz * FX - nx * FZ) * t; dz += (nx * FY - ny * FX) * t; m = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz); dx *= m; dy *= m; dz *= m;
    }
    const sx = ny * dz - nz * dy, sy = nz * dx - nx * dz, sz = nx * dy - ny * dx, cr = under ? .16 : .035, h2 = rPhase[i] / 4, sh = sin(h2), ch = cos(h2), sh2 = 2 * sh * ch, ch2 = 1 - 2 * sh * sh, sp = 2 * sh2 * ch2 * cr, cp = (1 - 2 * sh2 * sh2) * cr, st = l * MM / 7, gr = .05 * Math.min(1.4, l / 20), hm = .001 * Math.min(1, l / 14);
    let cx = x - nx * .0009, cy = y - ny * .0009, cz = z - nz * .0009, v0 = F[3 * triOf[i]]; O[at] = -nx * .0009; O[at + 1] = -ny * .0009; O[at + 2] = -nz * .0009;
    for (let j = 1; j < 8; j++) {
      const an = (a * tp[j] + 4.5) * RAD, ca = cos(an), sa = sin(an), cj = sp * c2[j] + cp * s2[j], u = dx * ca + nx * sa + sx * cj, v = dy * ca + ny * sa + sy * cj, w = dz * ca + nz * sa + sz * cj - gr * tm[j]; m = st / Math.sqrt(u * u + v * v + w * w); cx += u * m; cy += v * m; cz += w * m;
      // いちばん近い頂点へ、隣をたどって下りる
      let X = V[3 * v0] - cx, Y = V[3 * v0 + 1] - cy, Z = V[3 * v0 + 2] - cz, best = X * X + Y * Y + Z * Z;
      for (let from = -1; from !== v0;) { from = v0; const far = best; for (let q = 4 * start[from], e = 4 * start[from + 1]; q < e && near[q] < far; q += 4) { X = near[q + 1] - cx; Y = near[q + 2] - cy; Z = near[q + 3] - cz; const e2 = X * X + Y * Y + Z * Z; if (e2 < best) { best = e2; v0 = ring[q >> 2]; } } }
      const q = 3 * v0, qx = Nn[q], qy = Nn[q + 1], qz = Nn[q + 2], up = .00035 + hm * tm[j] - ((cx - V[q]) * qx + (cy - V[q + 1]) * qy + (cz - V[q + 2]) * qz); if (up > 0 && best < .0004) { cx += qx * up; cy += qy * up; cz += qz * up; }
      const k3 = at + 3 * j; O[k3] = cx - x; O[k3 + 1] = cy - y; O[k3 + 2] = cz - z;
      if (qx * nx + qy * ny + qz * nz > .1) { nx = nx * .4 + qx * .6; ny = ny * .4 + qy * .6; nz = nz * .4 + qz * .6; m = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz); nx *= m; ny *= m; nz *= m; }
      m = dx * nx + dy * ny + dz * nz; dx -= nx * m; dy -= ny * m; dz -= nz * m; m = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz); dx *= m; dy *= m; dz *= m;
      if ((j === 2 || j === 4) && !ear) {                                 // 毛流れを引き直す（近い 3 頂点）
        let d1 = 1e9, d2 = 1e9, b1 = v0, b2 = v0, ex = 0, ey = 0, ez = 0; for (let e = start[v0]; e < start[v0 + 1]; e++) { X = near[4 * e + 1] - cx; Y = near[4 * e + 2] - cy; Z = near[4 * e + 3] - cz; const e2 = X * X + Y * Y + Z * Z; if (e2 < d1) { d2 = d1; b2 = b1; d1 = e2; b1 = ring[e]; } else if (e2 < d2) { d2 = e2; b2 = ring[e]; } }
        X = V[q] - cx; Y = V[q + 1] - cy; Z = V[q + 2] - cz; let e2 = X * X + Y * Y + Z * Z; for (let r = 0, b = v0; r < 3; r++) { const e = Math.sqrt(e2) + .0008, w = (Nn[3 * b] * nx + Nn[3 * b + 1] * ny + Nn[3 * b + 2] * nz > 0 ? 1 : 1e-6) / (e * e); ex += w * FD[5 * b]; ey += w * FD[5 * b + 1]; ez += w * FD[5 * b + 2]; b = r ? b2 : b1; e2 = r ? d2 : d1; }
        m = 1 / Math.sqrt(ex * ex + ey * ey + ez * ez); ex *= m; ey *= m; ez *= m; if (ex * dx + ey * dy + ez * dz > -.2) { dx = dx * .72 + ex * .28; dy = dy * .72 + ey * .28; dz = dz * .72 + ez * .28; m = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz); dx *= m; dy *= m; dz *= m; }
        m = dx * nx + dy * ny + dz * nz; dx -= nx * m; dy -= ny * m; dz -= nz * m; m = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz); dx *= m; dy *= m; dz *= m;
      }
    }
  };
  const coreAt = new Int32Array(M).fill(-1), CO = new Float64Array(24 * nc), cp = new Float64Array(3 * nc); core.forEach((i, c) => { coreAt[i] = c; grow(i, CO, 24 * c); for (let a = 0; a < 3; a++) cp[3 * c + a] = P[3 * i + a]; });
  const cgrid = new Grid(cp, .01, 1);

  // ---- 2 周目: 曲線と、毛 1 本ごとの値
  const cCl = ctxs(3), cLen = ctxs(16), cMiss = ctxs(32), cP = ctxs(9 * 12), cX = ctxs(2), cS = ctxs(SMOOTH * 64), flat = h[H.Flat], LEN = h[H.MaxLength], O = new Float64Array(24), C = new Float64Array(24), plen = f32(), cOf = new Uint16Array(M), len8 = new Uint8Array(M), G9 = new Int32Array(9);
  const B0 = new Float64Array(8), B3 = new Float64Array(8), I1 = new Float64Array(8), I2 = new Float64Array(8), hs = new Float64Array(8), hp = new Float64Array(8); let a11 = 0, a12 = 0;
  for (let j = 0; j < 8; j++) { const t = j / 7, u = 1 - t; B0[j] = u * u * u; B3[j] = t * t * t; hs[j] = .0022 * sin(t * 1.9) / SCALE; hp[j] = pow(t, 1.3); if (j && j < 7) { a11 += sq(3 * t * u * u); a12 += 9 * t * t * t * u * u * u; } }
  for (let j = 1; j < 7; j++) { const t = j / 7, u = 1 - t, a = 3 * t * u * u, b = 3 * t * t * u, det = a11 * a11 - a12 * a12; I1[j] = (a11 * a - a12 * b) / det; I2[j] = (a11 * b - a12 * a) / det; }
  /** 束へ寄せた C を寝かせて刈る → 長さ。scale は刈る割合 */
  const T = new Float64Array(24), lay = (scale: number, fl: number, hem: number, z: number, nx: number, ny: number, nz: number): number => {
    let len = 0; const m = hem > 0 ? 1 / Math.sqrt(nx * nx + ny * ny) : 0, low = Math.max(z, 0) + .0002 / SCALE;
    for (let q = 0; q < 24; q += 3) {
      const up = C[q] * nx + C[q + 1] * ny + C[q + 2] * nz, f = up > 0 ? up * (1 - fl) : 0, t = up > 0 ? scale : 1; let a = (C[q] - f * nx) * t, b = (C[q + 1] - f * ny) * t, c = (C[q + 2] - f * nz) * t;
      if (hem > 0) { const j = q / 3; a += (nx * m * hs[j] - a * .65) * hem; b += (ny * m * hs[j] - b * .65) * hem; c -= (low * hp[j] + c) * hem; }
      T[q] = a; T[q + 1] = b; T[q + 2] = c; if (q) { a -= T[q - 3]; b -= T[q - 2]; c -= T[q - 1]; len += Math.sqrt(a * a + b * b + c * c); }
    }
    return len;
  };
  /** 予測がそのまま当たるはずの語（位置 a..d と値 A..D）。合っているかの 1 bit だけで済ませ、外れたら 1 バイトずつの差を書く */
  const put = (c: number, a: number, A: number, b: number, B: number, e = b, E = B, d = b, D = B): void => {
    if (!k.bit(c * 64, W[a] === A && W[b] === B && W[e] === E && W[d] === D ? 0 : 1)) { W[a] = A; W[b] = B; W[e] = E; W[d] = D; return; }
    const fix = (at: number, p: number) => { let r = 0; for (let s = 0; s < 32; s += 8) { const x = p >>> s & 255; r |= x + sym(k, c + 1, (W[at] >>> s & 255) - x) << s; } W[at] = r; }; fix(a, A); fix(b, B); if (e !== b) { fix(e, E); fix(d, D); }
  };
  for (let i = 0; i < M; i++) wMax = Math.max(wMax, (grp[i] === 0 ? .05 : grp[i] === 3 ? .042 : L[i] < 7 ? .06 : .078) * rWidth[i]);
  let miss = 0;
  /** 毛 i の束・長さ・曲線 */
  const curve = (i: number): void => {
    const p = place(i), n = span(i), G = grp[i], ear = G === 3, t = 3 * triOf[i], u = 3 * F[t], v = 3 * F[t + 1], x = P[3 * i], y = P[3 * i + 1], z = P[3 * i + 2], own = coreAt[i];
    // 束: いちばん近い芯
    if (!i || triOf[i] !== triOf[i - 1]) cgrid.around(V, u, v, 3 * F[t + 2]); cgrid.nearest(x, y, z); const cl = cgrid.who[0] + sym(k, cCl, (W[p + 5 * n] & 65535) - cgrid.who[0]); cOf[i] = cl;
    if (own < 0) grow(i, O, 0); else { root(i); for (let j = 0; j < 24; j++) O[j] = CO[24 * own + j]; }
    // 芯の毛へ、毛先ほど寄せる
    const nx = nrm[0], ny = nrm[1], nz = nrm[2], K = 24 * cl, X = cp[3 * cl] - x + CO[K] - O[0], Y = cp[3 * cl + 1] - y + CO[K + 1] - O[1], Z = cp[3 * cl + 2] - z + CO[K + 2] - O[2], short = L[i] < 7;
    const cw = cl !== own && X * X + Y * Y + Z * Z < 1.44e-4 ? (short || ear ? .24 : G ? .78 : .42) * rClump[i] * (rStray[i] < .012 && !short && !ear ? .2 : 1) : 0; let full = 0;
    for (let q = 0; q < 24; q += 3) {
      const a = O[0] + .45 * X + CO[K + q] - CO[K] - O[q], b = O[1] + .45 * Y + CO[K + q + 1] - CO[K + 1] - O[q + 1], c = O[2] + .45 * Z + CO[K + q + 2] - CO[K + 2] - O[q + 2], r = a * a + b * b + c * c < .0004 ? cw * tw[q / 3] : 0; C[q] = O[q] + a * r; C[q + 1] = O[q + 1] + b * r; C[q + 2] = O[q + 2] + c * r;
      if (q) { const a = C[q] - C[q - 3], b = C[q + 1] - C[q - 2], c = C[q + 2] - C[q - 1]; full += Math.sqrt(a * a + b * b + c * c); }
    }
    // 長さ。足先は短く刈ってあり、口元など式で分からない所は、読んだ長さに合わせて刈り直す
    full *= SCALE; const hz = z * SCALE, hem = ear ? 0 : ss(.013, .005, hz) * ss(-.75, -.35, nz) * ss(.75, .3, nz), crop = ear ? 0 : ss(.026, .016, hz), fl = ear ? 1 : flat; let cut = 1 + (Math.min(1, .002 / full + .15) - 1) * crop, len = lay(cut, fl, hem, z, nx, ny, nz) * SCALE;
    const l8 = u8(len / LEN), dl = sym(k, cLen + (miss ? 1 : 0) + (ear ? 2 : 0) + (hem > 0 ? 4 : 0), (W[p + 5 * n] >>> 16 & 255) - l8); len8[i] = l8 + dl;
    if (dl && !ear && !hem) for (let q = 0; q < 2; q++) { cut *= len8[i] / 255 * LEN / len; len = lay(cut, fl, hem, z, nx, ny, nz) * SCALE; }
    plen[i] = len;
    // 根元の三角形の座標で 3 次曲線をあてはめ、10 bit にする
    let tx = V[v] - V[u], ty = V[v + 1] - V[u + 1], tz = V[v + 2] - V[u + 2], m = tx * nx + ty * ny + tz * nz; tx -= m * nx; ty -= m * ny; tz -= m * nz; m = 1 / Math.sqrt(tx * tx + ty * ty + tz * tz); tx *= m; ty *= m; tz *= m;
    const s = 511.5 / 1.25 * SCALE / len; let any = 0;
    for (let a = 0; a < 3; a++) {
      const X = a === 0 ? tx : a === 1 ? ny * tz - nz * ty : nx, Y = a === 0 ? ty : a === 1 ? nz * tx - nx * tz : ny, Z = a === 0 ? tz : a === 1 ? nx * ty - ny * tx : nz, q0 = T[0] * X + T[1] * Y + T[2] * Z, q7 = T[21] * X + T[22] * Y + T[23] * Z; let g1 = 0, g2 = 0;
      for (let j = 1; j < 7; j++) { const q = T[3 * j] * X + T[3 * j + 1] * Y + T[3 * j + 2] * Z - B0[j] * q0 - B3[j] * q7; g1 += I1[j] * q; g2 += I2[j] * q; }
      G9[a] = fit(g1 * s + 511.5, 1023); G9[3 + a] = fit(g2 * s + 511.5, 1023); G9[6 + a] = fit(q7 * s + 511.5, 1023);
    }
    for (let c = 0; c < 3; c++) if ((G9[3 * c] | G9[3 * c + 1] << 10 | G9[3 * c + 2] << 20) !== W[p + (2 + c) * n]) any = 1;
    any = k.bit((cMiss + Math.min(miss, 3) + (dl ? 4 : 0) + (ear ? 8 : hem > 0 ? 16 : crop > 0 ? 24 : 0)) * 64, any); miss = miss >> 1 | any << 1;
    if (any) { let r = 0; for (let c = 0; c < 9; c++) { const e = sym(k, cP + 12 * c + Math.min(11, 32 - Math.clz32(r)), (W[p + (2 + (c / 3 | 0)) * n] >>> 10 * (c % 3) & 1023) - G9[c]); G9[c] += e; r = (c % 3 ? r : r >> 1) + 2 * Math.abs(e); } }
    for (let c = 0; c < 3; c++) W[p + (2 + c) * n] = G9[3 * c] | G9[3 * c + 1] << 10 | G9[3 * c + 2] << 20;
  };
  // なめらかな値（柄・毛並みの厚みなど 11 個）: 頂点ごとの値 val を学びながら重心座標で補間する。err は最近の外れ方、unc は頂点の値の不確かさ
  const val = new Float64Array(nv * SMOOTH), err = new Float64Array(nv * SMOOTH), unc = new Float64Array(nv).fill(-1), old = new Float64Array(SMOOTH), S8 = new Uint8Array(SMOOTH), known = new Float64Array(SMOOTH);
  /** 毛 i の、曲線のほかの値 */
  const values = (i: number): void => {
    const p = place(i), n = span(i), p5 = p + 5 * n, p6 = p5 + n, c0 = p6 + n, c1 = c0 + n, G = grp[i], ear = G === 3, t = 3 * triOf[i], v0 = F[t], v1 = F[t + 1], v2 = F[t + 2], x = P[3 * i], y = P[3 * i + 1], z = P[3 * i + 2], nx = nrm[0], nz = nrm[2], a = Math.sqrt(ra[kept[i]]), b = rb[kept[i]], w0 = 1 - a, w1 = a * (1 - b), w2 = a * b;
    if (unc[v0] < 0 || unc[v1] < 0 || unc[v2] < 0) {                      // 初めての頂点は、知っている頂点の値から始める
      const k0 = unc[v0] < 0 ? 0 : w0, k1 = unc[v1] < 0 ? 0 : w1, k2 = unc[v2] < 0 ? 0 : w2, w = k0 + k1 + k2, mix = (A: Float64Array, f: number) => (k0 * A[v0 * SMOOTH + f] + k1 * A[v1 * SMOOTH + f] + k2 * A[v2 * SMOOTH + f]) / w;
      for (let f = 0; f < SMOOTH; f++) { const s = w > .05 ? mix(val, f) : old[f], e = w > .05 ? Math.max(1, mix(err, f)) : 4; for (const q of [v0, v1, v2]) if (unc[q] < 0) { val[q * SMOOTH + f] = s; err[q * SMOOTH + f] = e; } }
      for (const q of [v0, v1, v2]) if (unc[q] < 0) unc[q] = 4;
    }
    const S = 1 + w0 * w0 * unc[v0] + w1 * w1 * unc[v1] + w2 * w2 * unc[v2], g0 = unc[v0] * w0 / S, g1 = unc[v1] * w1 / S, g2 = unc[v2] * w2 / S; unc[v0] += .3 - g0 * w0 * unc[v0]; unc[v1] += .3 - g1 * w1 * unc[v1]; unc[v2] += .3 - g2 * w2 * unc[v2];
    // 柄の式（coat.py の pattern と coats.py の extra）のうち簡単な所は計算で出し、残りだけを学ぶ
    const dv = Math.min(1, Math.max(0, (.425 - z) / .2)), leg = Math.max(ss(.262, .215, z) * ss(-.205, -.235, y), ss(.262, .205, z + .25 * (y - .06)) * ss(-.02, .02, y));
    known[2] = 255 * (.4 * fbm(x, y, z, 9, 25) + .35 * ss(.1, .9, dv)); known[3] = 255 * (.35 * ss(.1, -.5, nz) + .55 * leg * ss(.1, -.5, x < 0 ? -nx : nx)); known[5] = 255 * (.75 * fbm(x + .13, y + .05, z + .21, 4.6, 63) + .35 * fbm(x + .7, y + .2, z + .4, 13, 67)); known[7] = 76.5 * ss(.62, .95, dv);
    let q = W[c0]; S8[0] = q; S8[1] = q >>> 8; S8[2] = q >>> 16; S8[3] = q >>> 24; q = W[c1]; S8[4] = q; S8[5] = q >>> 8; S8[6] = q >>> 16; S8[7] = q >>> 24; S8[8] = W[p6] >>> 8; S8[9] = W[p6] >>> 16; S8[10] = W[p5] >>> 24;
    for (let f = 0, a = v0 * SMOOTH, b = v1 * SMOOTH, c = v2 * SMOOTH; f < SMOOTH; f++, a++, b++, c++) {
      let s = w0 * val[a] + w1 * val[b] + w2 * val[c] + known[f]; const e = w0 * err[a] + w1 * err[b] + w2 * err[c];
      if (f < 2) { const p = s / 255, t = p < .5 ? p / .12 : (1 - p) / .12; if (t > 0) s += (f ? 66.3 * rWhite[i] : 51 * rDark[i]) * (t < 1 ? t * t * (3 - 2 * t) : 1); }      // 縞と白は、境目だけ乱数でばらしてある
      const p = fit(s, 255), out = s < 0 || s > 255, r = sym(k, cS + 64 * f + 4 * Math.min(15, 31 - Math.clz32(e * e * 64 + 1)) + (out ? 3 : s - p < -.17 ? 0 : s - p > .17 ? 2 : 1), S8[f] - p); S8[f] = p + r; old[f] = p + r - known[f];
      const d = out && !r ? 0 : p + r - s, m = (Math.abs(d) - e) * .35; val[a] += g0 * d; val[b] += g1 * d; val[c] += g2 * d; err[a] += m * w0; err[b] += m * w1; err[c] += m * w2;
    }
    W[p5] = cOf[i] | len8[i] << 16 | S8[10] << 24; W[c0] = S8[0] | S8[1] << 8 | S8[2] << 16 | S8[3] << 24; W[c1] = S8[4] | S8[5] << 8 | S8[6] << 16 | S8[7] << 24;
    // 乱数だけで決まる語: 重心座標、太さと下毛の印、色の乱数 4 つ、帯の幅と耳の印
    put(cX, p + n, (Math.round(Math.fround(w1) * 65535) | Math.round(Math.fround(w2) * 65535) << 16) >>> 0, p6, (u8((G === 0 ? .05 : ear ? .042 : L[i] < 7 ? .06 : .078) * rWidth[i] / wMax) | S8[8] << 8 | S8[9] << 16 | (G ? 0 : 255 << 24)) >>> 0,
      c1 + n, (u8(.12 * rBr[i] + .1 * noise(x, y, z, 130, 35) + .5) | u8(rHue[i] * .125 + .5) << 8 | u8(rBand[i] * .72 + .28 * (.5 + .5 * noise(x, y, z, 150, 37))) << 16 | u8(rPos[i] / 6 + .5) << 24) >>> 0, c1 + 2 * n, (u8(rWid[i] / 6 + .5) | S8[8] << 8 | (ear ? 255 << 16 : 0) | S8[10] << 24) >>> 0);
  };
  for (let i = 0; i < M; i++) { curve(i); values(i); }

  // ---- 束の表: 束の根元の平均にいちばん近い毛と、その長さ
  const sum = new Float64Array(4 * nc), rep = new Int32Array(nc), dist = new Float64Array(nc).fill(1e9), cR = ctxs(3); for (let i = 0; i < M; i++) { const c = 4 * cOf[i]; for (let a = 0; a < 3; a++) sum[c + a] += P[3 * i + a]; sum[c + 3]++; }
  for (let i = 0; i < M; i++) { const c = cOf[i], n = sum[4 * c + 3]; let e = 0; for (let a = 0; a < 3; a++) e += sq(P[3 * i + a] - sum[4 * c + a] / n); if (e < dist[c]) { dist[c] = e; rep[c] = i; } }
  for (let c = 0; c < 3 * nc; c += 3) { const i = rep[c / 3], l = Math.floor(plen[i] / LEN * 65535); put(cR, c, triOf[i], c + 1, W[place(i) + span(i)]); W[c + 2] = l + sym(k, cR + 2, W[c + 2] - l); }
}
/** 頂点の法線（面の角の大きさで重みづけ。Blender と同じ） */
export function normals(V: Float64Array, F: Uint32Array): Float64Array {
  const nv = V.length / 3, nt = F.length / 3;
  const Nn = new Float64Array(3 * nv);
  for (let t = 0; t < 3 * nt; t += 3) {
    const P = [F[t] * 3, F[t + 1] * 3, F[t + 2] * 3], e = P.map((a, j) => { const b = P[(j + 1) % 3], x = V[b] - V[a], y = V[b + 1] - V[a + 1], z = V[b + 2] - V[a + 2], l = 1 / Math.sqrt(x * x + y * y + z * z); return [x * l, y * l, z * l]; });
    const [a, b] = e, nx = a[1] * b[2] - a[2] * b[1], ny = a[2] * b[0] - a[0] * b[2], nz = a[0] * b[1] - a[1] * b[0], l = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
    for (let j = 0; j < 3; j++) { const u = e[j], v = e[(j + 2) % 3], c = -(u[0] * v[0] + u[1] * v[1] + u[2] * v[2]), A = acos(c) * l; Nn[P[j]] += nx * A; Nn[P[j] + 1] += ny * A; Nn[P[j] + 2] += nz * A; }
  }
  for (let v = 0; v < 3 * nv; v += 3) { const l = 1 / Math.sqrt(sq(Nn[v]) + sq(Nn[v + 1]) + sq(Nn[v + 2])); Nn[v] *= l; Nn[v + 1] *= l; Nn[v + 2] *= l; }
  return Nn;
}

/** 頂点 v の接平面の軸 2 本 */
export function frame(n: Float64Array, v: number): [number[], number[]] {
  const x = n[3 * v], y = n[3 * v + 1], z = n[3 * v + 2], a = Math.abs(x) < .8 ? [0, z, -y] : [-z, 0, x], l = 1 / Math.sqrt(sq(a[0]) + sq(a[1]) + sq(a[2])), t = a.map((q) => q * l);
  return [t, [y * t[2] - z * t[1], z * t[0] - x * t[2], x * t[1] - y * t[0]]];
}
/** 面の頂点（web の軸・実寸 m）を、毛を植えたときの座標（作業空間 m）へ */
export function working(pos: ArrayLike<number>): Float64Array { const V = new Float64Array(pos.length); for (let i = 0; i < V.length; i += 3) { V[i] = pos[i] / SCALE; V[i + 1] = -pos[i + 2] / SCALE; V[i + 2] = pos[i + 1] / SCALE; } return V; }
/** 全体の並び（三角形の順）の毛 i が、fur.bin の何本目に入っているか */
export function order(h: Float64Array): Uint32Array {
  const M = h[H.M], part = rngAt(h, 1).shuffle(M, M, true), at = new Uint32Array(33), pos = new Uint32Array(M);
  for (let i = 0; i < M; i++) at[part[i] % 32 + 1]++; for (let c = 0; c < 32; c++) at[c + 1] += at[c];
  for (let i = 0; i < M; i++) pos[i] = at[part[i] % 32]++;
  return pos;
}
/** 面をファイルに含めるときの読み書き。三角形は前の角との差、頂点は番号の小さい隣 2 つの平均との差 */
export function surfaceCode(k: Coder, pos: Int32Array, tri: Uint32Array): void {
  const c = 2000, near = new Int32Array(pos.length / 3 * 2).fill(-1);
  for (let i = 0; i < tri.length; i++) { const p = i % 3 ? tri[i - 1] : i ? tri[i - 3] : 0; tri[i] = p + sym(k, c + i % 3, tri[i] - p); }
  for (let i = 0; i < tri.length; i++) for (let j = 1; j < 3; j++) { const v = tri[i], u = tri[i - i % 3 + (i + j) % 3]; if (u < v && near[2 * v] !== u && near[2 * v + 1] !== u) { near[2 * v + 1] = near[2 * v]; near[2 * v] = u; } }
  for (let i = 0; i < pos.length; i++) { const v = (i / 3 | 0) * 2, a = near[v] < 0 ? Math.max(0, i - 3) : 3 * near[v] + i % 3, b = near[v + 1] < 0 ? a : 3 * near[v + 1] + i % 3, p = i < 3 ? 0 : pos[a] + pos[b] >> 1; pos[i] = p + sym(k, c + 3 + i % 3, pos[i] - p); }
}
export const hash = (w: Uint32Array): number => { let x = 0; for (let i = 0; i < w.length; i++) x = Math.imul(x ^ w[i], 0x01000193) + 1; return x; };
/** 圧縮した fur → 元の並び。surface は、面を含めずに圧縮したファイルでだけ要る（mesh.bin から渡す） */
export function decode(bytes: Uint8Array, surface?: Surface): ArrayBuffer {
  const h = new Float64Array(bytes.slice(0, 8 * H.Size).buffer), M = h[H.M], nc = h[H.Cores], unit = h[H.Unit], rest = bytes.slice(8 * H.Size).buffer; if (!M) return rest;
  const k = new Decoder(new Uint16Array(rest)), words = new Uint32Array(3 * nc + (nc & 1) + 11 * M); let pos = surface?.pos, tri = surface?.tri;
  if (unit) { const p = new Int32Array(3 * h[H.Verts]), t = new Uint32Array(3 * h[H.Tris]); surfaceCode(k, p, t); pos = Float64Array.from(p, (x) => x / unit); tri = t; }
  if (!pos || !tri) throw new Error('この fur の復号には、mesh.bin の body.pos と body.tri が要ります');
  model(k, h, { words, kept: new Uint32Array(M), field: new Int32Array(pos.length) }, working(pos), Uint32Array.from(tri));
  if (hash(words) !== h[H.Hash]) throw new Error('fur の復号の結果が元と違います');
  return words.buffer;
}
