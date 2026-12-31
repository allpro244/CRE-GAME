/**
 * THE TOWN'S OWN MATHS: THE SAME BITS IN EVERY BROWSER.
 *
 * JavaScript fixes + - * / and the square root to the last bit, but not Math.sin, exp, log, pow, atan2 and the rest: each
 * version of a browser may round their last digit its own way, and they do. Chromium 159 and Node 22 (V8 12.4) disagree
 * on every one of them (exp on one answer in ten, atan2 on one in six). A town is a million of those answers feeding
 * each other, so one seed cut different lots in each (FINDINGS_NEW_BREAKAGES.md, finding 1). The Windows app draws its
 * page in the system's web view, which updates itself.
 *
 * So the generator calls these. They are fdlibm's routines, line for line as engine-rs/src/fmath.rs has them (the engine
 * met the same problem first), built only of exactly defined steps. test/same-town.mjs holds both to it.
 *
 * TOWNS FROM BEFORE (plan 23 and older) were cut with the browser's own Math, and a save must open on the town it was
 * played in. Those are still cut that way, and while they are, every answer that is not fdlibm's is noted: which call,
 * and by how much. That list goes in the save (state/townKeep.ts), and a later browser cuts the same town, streets and
 * all, from fdlibm plus the list.
 * IT COUNTS CALLS: a change that adds, drops or reorders a call here for a plan-23 town makes every such list wrong.
 * test/same-town.mjs replays a stored one and goes red. Put the change behind the plan.
 */
const F = new Float64Array(1), W = new Int32Array(F.buffer), HI = 1, LO = 0;   // little-endian, as every PC this runs on is
const G = new Float64Array(1), GW = new Int32Array(G.buffer);
const hi = (x) => { F[0] = x; return W[HI]; };
const words = (h, l) => { W[HI] = h; W[LO] = l; return F[0]; };
/** x with its low word cleared */
const head = (x) => { F[0] = x; W[LO] = 0; return F[0]; };

const HUGE = 1.0e300, TINY = 1.0e-300, TWO54 = 1.80143985094819840000e+16, TWOM54 = 5.55111512312578270212e-17;
const LN2_HI = 6.93147180369123816490e-01, LN2_LO = 1.90821492927058770002e-10, INVLN2 = 1.44269504088896338700e+00;
const P1 = 1.66666666666666019037e-01, P2 = -2.77777777770155933842e-03, P3 = 6.61375632143793436117e-05,
  P4 = -1.65339022054652515390e-06, P5 = 4.13813679705723846039e-08;

function scalbn(x, n) {
  let hx = hi(x);
  const lx = W[LO];
  let k = (hx & 0x7ff00000) >> 20;
  if (k === 0) {
    if ((lx | (hx & 0x7fffffff)) === 0) return x;
    x *= TWO54; hx = hi(x); k = ((hx & 0x7ff00000) >> 20) - 54;
    if (n < -50000) return TINY * x;
  }
  if (k === 0x7ff) return x + x;
  k += n;
  const sign = hx < 0 ? -1 : 1;
  if (k > 0x7fe) return HUGE * HUGE * sign;
  if (k > 0) { F[0] = x; W[HI] = (hx & 0x800fffff) | (k << 20); return F[0]; }
  if (k <= -54) return n > 50000 ? HUGE * HUGE * sign : TINY * TINY * sign;
  k += 54;
  F[0] = x; W[HI] = (hx & 0x800fffff) | (k << 20);
  return F[0] * TWOM54;
}

/** fdlibm e_exp.c, with V8's exp(1) = E */
function expF(x) {
  let hx = hi(x);
  const lx = W[LO], neg = hx < 0;
  hx &= 0x7fffffff;
  if (hx >= 0x40862E42) {
    if (hx >= 0x7ff00000) { if (((hx & 0xfffff) | lx) !== 0) return x + x; return neg ? 0 : x; }
    if (x > 7.09782712893383973096e+02) return HUGE * HUGE;
    if (x < -7.45133219101941108420e+02) return 0;
  }
  let h = 0, l = 0, k = 0;
  if (hx > 0x3fd62e42) {
    if (hx < 0x3FF0A2B2) {
      if (x === 1) return 2.718281828459045;
      h = neg ? x + LN2_HI : x - LN2_HI; l = neg ? -LN2_LO : LN2_LO; k = neg ? -1 : 1;
    } else {
      k = (INVLN2 * x + (neg ? -0.5 : 0.5)) | 0;
      h = x - k * LN2_HI; l = k * LN2_LO;
    }
    x = h - l;
  } else if (hx < 0x3e300000) return 1 + x;
  const t = x * x;
  const c = x - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
  if (k === 0) return 1 - ((x * c) / (c - 2) - x);
  const y = 1 - ((l - (x * c) / (2 - c)) - h);
  if (k >= -1021) return k === 1024 ? y * 2 * 8.98846567431157953865e+307 : y * words(0x3ff00000 + (k << 20), 0);
  return y * words(0x3ff00000 + ((k + 1000) << 20), 0) * 9.33263618503218878990e-302;
}

/** fdlibm e_log.c */
function logF(x) {
  let hx = hi(x), k = 0;
  const lx = W[LO];
  if (hx < 0x00100000) {
    if (((hx & 0x7fffffff) | lx) === 0) return -Infinity;
    if (hx < 0) return NaN;
    k -= 54; x *= TWO54; hx = hi(x);
  }
  if (hx >= 0x7ff00000) return x + x;
  k += (hx >> 20) - 1023;
  hx &= 0x000fffff;
  let i = (hx + 0x95f64) & 0x100000;
  F[0] = x; W[HI] = hx | (i ^ 0x3ff00000); x = F[0];
  k += i >> 20;
  const f = x - 1;
  if ((0x000fffff & (2 + hx)) < 3) {
    if (f === 0) return k === 0 ? 0 : k * LN2_HI + k * LN2_LO;
    const r = f * f * (0.5 - 0.33333333333333333 * f);
    return k === 0 ? f - r : k * LN2_HI - ((r - k * LN2_LO) - f);
  }
  const s = f / (2 + f), z = s * s, w = z * z;
  i = (hx - 0x6147a) | (0x6b851 - hx);
  const t1 = w * (3.999999999940941908e-01 + w * (2.222219843214978396e-01 + w * 1.531383769920937332e-01));
  const t2 = z * (6.666666666666735130e-01 + w * (2.857142874366239149e-01 + w * (1.818357216161805012e-01 + w * 1.479819860511658591e-01)));
  const r = t2 + t1;
  if (i > 0) {
    const hfsq = 0.5 * f * f;
    return k === 0 ? f - (hfsq - s * (hfsq + r)) : k * LN2_HI - ((hfsq - (s * (hfsq + r) + k * LN2_LO)) - f);
  }
  return k === 0 ? f - s * (f - r) : k * LN2_HI - ((s * (f - r) - k * LN2_LO) - f);
}

/** fdlibm e_pow.c for a base of zero or more, which is all the generator raises (a square may be of anything). */
function powF(x, y) {
  if (y === 2) return x * x;
  if (y === 0) return 1;
  if (y === 1) return x;
  if (x !== x || y !== y) return NaN;
  if (x === 1) return 1;
  if (y === 0.5) return Math.sqrt(x);
  if (x === 0) return y > 0 ? 0 : Infinity;
  if (!(x > 0) || x === Infinity || Math.abs(y) > 1e6) throw new Error(`town maths: ${x} to the power ${y} is not worked out here`);
  let ax = x, ix = hi(x), n = 0;
  if (ix < 0x00100000) { ax *= 9007199254740992; n -= 53; ix = hi(ax); }
  n += (ix >> 20) - 0x3ff;
  const m = ix & 0x000fffff;
  ix = m | 0x3ff00000;
  let k = 0;
  if (m > 0x3988E) { if (m < 0xBB67A) k = 1; else { n += 1; ix -= 0x00100000; } }
  F[0] = ax; W[HI] = ix; ax = F[0];
  const bp = k ? 1.5 : 1, dpH = k ? 5.84962487220764160156e-01 : 0, dpL = k ? 1.35003920212974897128e-08 : 0;
  let u = ax - bp, v = 1 / (ax + bp);
  const ss = u * v, sH = head(ss);
  let tH = words(((ix >> 1) | 0x20000000) + 0x00080000 + (k << 18), 0), tL = ax - (tH - bp);
  const sL = v * ((u - sH * tH) - sH * tL);
  let s2 = ss * ss;
  let r = s2 * s2 * (5.99999999999994648725e-01 + s2 * (4.28571428578550184252e-01 + s2 * (3.33333329818377432918e-01
    + s2 * (2.72728123808534006489e-01 + s2 * (2.30660745775561754067e-01 + s2 * 2.06975017800338417784e-01)))));
  r += sL * (sH + ss);
  s2 = sH * sH;
  tH = head(3 + s2 + r);
  tL = r - ((tH - 3) - s2);
  u = sH * tH; v = sL * tH + tL * ss;
  let pH = head(u + v), pL = v - (pH - u);
  const zH = 9.61796700954437255859e-01 * pH, zL = -7.02846165095275826516e-09 * pH + pL * 9.61796693925975554329e-01 + dpL;
  const t1 = head(((zH + zL) + dpH) + n), t2 = zL - (((t1 - n) - dpH) - zH);
  const y1 = head(y);
  pL = (y - y1) * t1 + y * t2;
  pH = y1 * t1;
  let z = pL + pH;
  const j = hi(z), i = W[LO];
  if (j >= 0x40900000) {
    if (((j - 0x40900000) | i) !== 0 || pL + 8.0085662595372944372e-17 > z - pH) return Infinity;
  } else if ((j & 0x7fffffff) >= 0x4090cc00) {
    if (((j - (0xc090cc00 | 0)) | i) !== 0 || pL <= z - pH) return 0;
  }
  const ij = j & 0x7fffffff;
  k = (ij >> 20) - 0x3ff; n = 0;
  if (ij > 0x3fe00000) {
    n = j + (0x00100000 >> (k + 1));
    k = ((n & 0x7fffffff) >> 20) - 0x3ff;
    const t = words(n & ~(0x000fffff >> k), 0);
    n = ((n & 0x000fffff) | 0x00100000) >> (20 - k);
    if (j < 0) n = -n;
    pH -= t;
  }
  let t = head(pL + pH);
  u = t * 6.93147182464599609375e-01; v = (pL - (t - pH)) * 6.93147180559945286227e-01 + t * -1.90465429995776804525e-09;
  z = u + v;
  const w = v - (z - u);
  t = z * z;
  const q = z - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
  r = (z * q) / ((q - 2) - (w + z * w));
  z = 1 - (r - z);
  const e = (hi(z) + (n << 20)) | 0;
  if ((e >> 20) <= 0) return scalbn(z, n);
  F[0] = z; W[HI] = e;
  return F[0];
}

/** V8's Math.hypot for two numbers (builtins/math.tq): each over the larger, squared, summed, and back. */
function hypotF(a, b) {
  a = Math.abs(a); b = Math.abs(b);
  if (a === Infinity || b === Infinity) return Infinity;
  const m = a > b ? a : b;
  if (m === 0) return 0;
  if (m !== m || a !== a) return NaN;
  const p = a / m, q = b / m;
  return Math.sqrt(p * p + q * q) * m;
}

const ATANHI = [4.63647609000806093515e-01, 7.85398163397448278999e-01, 9.82793723247329054082e-01, 1.57079632679489655800e+00];
const ATANLO = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17];
/** fdlibm s_atan.c */
function atanF(x) {
  const hx = hi(x), ix = hx & 0x7fffffff;
  if (x !== x) return x;
  if (ix >= 0x44100000) return hx > 0 ? ATANHI[3] + ATANLO[3] : -ATANHI[3] - ATANLO[3];
  let id = -1;
  if (ix < 0x3fdc0000) { if (ix < 0x3e400000) return x; }
  else {
    x = Math.abs(x);
    if (ix < 0x3ff30000) {
      if (ix < 0x3fe60000) { id = 0; x = (2 * x - 1) / (2 + x); } else { id = 1; x = (x - 1) / (x + 1); }
    } else if (ix < 0x40038000) { id = 2; x = (x - 1.5) / (1 + 1.5 * x); } else { id = 3; x = -1 / x; }
  }
  const z = x * x, w = z * z;
  const s1 = z * (3.33333333333329318027e-01 + w * (1.42857142725034663711e-01 + w * (9.09088713343650656196e-02
    + w * (6.66107313738753120669e-02 + w * (4.97687799461593236017e-02 + w * 1.62858201153657823623e-02)))));
  const s2 = w * (-1.99999999998764832476e-01 + w * (-1.11111104054623557880e-01 + w * (-7.69187620504482999495e-02
    + w * (-5.83357013379057348645e-02 + w * -3.65315727442169155270e-02))));
  if (id < 0) return x - x * (s1 + s2);
  const y = ATANHI[id] - ((x * (s1 + s2) - ATANLO[id]) - x);
  return hx < 0 ? -y : y;
}
/** fdlibm e_atan2.c */
function atan2F(y, x) {
  if (x !== x || y !== y) return x + y;
  const hx = hi(x), lx = W[LO], ix = hx & 0x7fffffff, hy = hi(y), ly = W[LO], iy = hy & 0x7fffffff;
  if (x === 1) return atanF(y);
  const m = ((hy >> 31) & 1) | ((hx >> 30) & 2);
  if ((iy | ly) === 0) return m < 2 ? y : m === 2 ? Math.PI : -Math.PI;
  if ((ix | lx) === 0) return hy < 0 ? -Math.PI / 2 : Math.PI / 2;
  if (ix === 0x7ff00000) {
    if (iy === 0x7ff00000) return [Math.PI / 4, -Math.PI / 4, 3 * (Math.PI / 4), -3 * (Math.PI / 4)][m];
    return [0, -0, Math.PI, -Math.PI][m];
  }
  if (iy === 0x7ff00000) return hy < 0 ? -Math.PI / 2 : Math.PI / 2;
  const PI_LO = 1.2246467991473531772E-16;
  const k = (iy - ix) >> 20;
  let z, q = m;
  if (k > 60) { z = Math.PI / 2 + 0.5 * PI_LO; q &= 1; } else if (hx < 0 && k < -60) z = 0; else z = atanF(Math.abs(y / x));
  return q === 0 ? z : q === 1 ? -z : q === 2 ? Math.PI - (z - PI_LO) : (z - PI_LO) - Math.PI;
}
/** fdlibm e_acos.c */
function acosF(x) {
  const hx = hi(x), ix = hx & 0x7fffffff;
  if (!(x >= -1 && x <= 1)) return NaN;
  const PIO2_LO = 6.12323399573676603587e-17;
  if (ix >= 0x3ff00000) return hx > 0 ? 0 : Math.PI + 2 * PIO2_LO;
  if (ix <= 0x3c600000) return Math.PI / 2 + PIO2_LO;
  const small = ix < 0x3fe00000;
  const z = small ? x * x : hx < 0 ? (1 + x) * 0.5 : (1 - x) * 0.5;
  const p = z * (1.66666666666666657415e-01 + z * (-3.25565818622400915405e-01 + z * (2.01212532134862925881e-01
    + z * (-4.00555345006794114027e-02 + z * (7.91534994289814532176e-04 + z * 3.47933107596021167570e-05)))));
  const q = 1 + z * (-2.40339491173441421878e+00 + z * (2.02094576023350569471e+00 + z * (-6.88283971605453293030e-01 + z * 7.70381505559019352791e-02)));
  if (small) return Math.PI / 2 - (x - (PIO2_LO - x * (p / q)));
  const s = Math.sqrt(z), r = p / q;
  if (hx < 0) return Math.PI - 2 * (s + (r * s - PIO2_LO));
  const df = head(s), c = (z - df * df) / (s + df);
  return 2 * (df + (r * s + c));
}

function kCos(x, y) {
  const ix = hi(x) & 0x7fffffff;
  if (ix < 0x3e400000) return 1;
  const z = x * x;
  const r = z * (4.16666666666666019037e-02 + z * (-1.38888888888741095749e-03 + z * (2.48015872894767294178e-05
    + z * (-2.75573143513906633035e-07 + z * (2.08757232129817482790e-09 + z * -1.13596475577881948265e-11)))));
  if (ix < 0x3FD33333) return 1 - (0.5 * z - (z * r - x * y));
  const qx = ix > 0x3fe90000 ? 0.28125 : words(ix - 0x00200000, 0);
  const iz = 0.5 * z - qx;
  return (1 - qx) - (iz - (z * r - x * y));
}
function kSin(x, y, iy) {
  if ((hi(x) & 0x7fffffff) < 0x3e400000) return x;
  const S1 = -1.66666666666666324348e-01, z = x * x, v = z * x;
  const r = 8.33333333332248946124e-03 + z * (-1.98412698298579493134e-04 + z * (2.75573137070700676789e-06
    + z * (-2.50507602534068634195e-08 + z * 1.58969099521155010221e-10)));
  return iy === 0 ? x + v * (S1 + z * r) : x - ((z * (0.5 * y - v * r) - y) - v * S1);
}
const T = [3.33333333333334091986e-01, 1.33333333333201242699e-01, 5.39682539762260521377e-02, 2.18694882948595424599e-02,
  8.86323982359930005737e-03, 3.59207910759131235356e-03, 1.45620945432529025516e-03, 5.88041240820264096874e-04,
  2.46463134818469906812e-04, 7.81794442939557092300e-05, 7.14072491382608190305e-05, -1.85586374855275456654e-05, 2.59073051863633712884e-05];
/** fdlibm k_tan.c; iy is 1 for tan, -1 for -1/tan */
function kTan(x, y, iy) {
  const hx = hi(x), ix = hx & 0x7fffffff;
  if (ix < 0x3e300000) return iy === 1 ? x : -1 / x;
  const big = ix >= 0x3FE59428;
  if (big) {
    if (hx < 0) { x = -x; y = -y; }
    x = (7.85398163397448278999e-01 - x) + (3.06161699786838301793e-17 - y); y = 0;
  }
  let z = x * x;
  const w0 = z * z;
  let r = T[1] + w0 * (T[3] + w0 * (T[5] + w0 * (T[7] + w0 * (T[9] + w0 * T[11]))));
  let v = z * (T[2] + w0 * (T[4] + w0 * (T[6] + w0 * (T[8] + w0 * (T[10] + w0 * T[12])))));
  const s = z * x;
  r = y + z * (s * (r + v) + y);
  r += T[0] * s;
  const w = x + r;
  if (big) { v = iy; return (1 - ((hx >> 30) & 2)) * (v - 2 * (x - (w * w / (w + v) - r))); }
  if (iy === 1) return w;
  z = head(w); v = r - (z - x);
  const a = -1 / w, t = head(a), q = 1 + t * z;
  return t + a * (q + t * v);
}
/** the high words of n quarter turns, n = 1..32 */
const NPIO2_HW = [0x3FF921FB, 0x400921FB, 0x4012D97C, 0x401921FB, 0x401F6A7A, 0x4022D97C, 0x4025FDBB, 0x402921FB, 0x402C463A, 0x402F6A7A,
  0x4031475C, 0x4032D97C, 0x40346B9C, 0x4035FDBB, 0x40378FDB, 0x403921FB, 0x403AB41B, 0x403C463A, 0x403DD85A, 0x403F6A7A, 0x40407E4C,
  0x4041475C, 0x4042106C, 0x4042D97C, 0x4043A28C, 0x40446B9C, 0x404534AC, 0x4045FDBB, 0x4046C6CB, 0x40478FDB, 0x404858EB, 0x404921FB];
let y0 = 0, y1 = 0;
/** fdlibm e_rem_pio2.c up to a million half turns: x as n quarter turns and y0 + y1 */
function rem(x) {
  const hx = hi(x), ix = hx & 0x7fffffff;
  if (!(ix <= 0x413921fb)) throw new Error(`town maths: an angle of ${x} is not worked out here`);
  const PIO2_1 = 1.57079632673412561417e+00, PIO2_1T = 6.07710050650619224932e-11, PIO2_2 = 6.07710050630396597660e-11,
    PIO2_2T = 2.02226624879595063154e-21, PIO2_3 = 2.02226624871116645580e-21, PIO2_3T = 8.47842766036889956997e-32;
  if (ix < 0x4002d97c) {
    const near = ix === 0x3ff921fb, neg = hx < 0;
    let z = neg ? x + PIO2_1 : x - PIO2_1;
    if (near) z = neg ? z + PIO2_2 : z - PIO2_2;
    const t = near ? PIO2_2T : PIO2_1T;
    y0 = neg ? z + t : z - t;
    y1 = neg ? (z - y0) + t : (z - y0) - t;
    return neg ? -1 : 1;
  }
  const t = Math.abs(x), n = (t * 6.36619772367581382433e-01 + 0.5) | 0;
  let r = t - n * PIO2_1, w = n * PIO2_1T;
  const j = ix >> 20;
  y0 = r - w;
  if (!(n < 32 && ix !== NPIO2_HW[n - 1]) && j - ((hi(y0) >> 20) & 0x7ff) > 16) {
    let u = r;
    w = n * PIO2_2; r = u - w; w = n * PIO2_2T - ((u - r) - w); y0 = r - w;
    if (j - ((hi(y0) >> 20) & 0x7ff) > 49) {
      u = r;
      w = n * PIO2_3; r = u - w; w = n * PIO2_3T - ((u - r) - w); y0 = r - w;
    }
  }
  y1 = (r - y0) - w;
  if (hx < 0) { y0 = -y0; y1 = -y1; return -n; }
  return n;
}
function sinF(x) {
  if (!(Math.abs(x) < Infinity)) return NaN;
  if ((hi(x) & 0x7fffffff) <= 0x3fe921fb) return kSin(x, 0, 0);
  switch (rem(x) & 3) { case 0: return kSin(y0, y1, 1); case 1: return kCos(y0, y1); case 2: return -kSin(y0, y1, 1); default: return -kCos(y0, y1); }
}
function cosF(x) {
  if (!(Math.abs(x) < Infinity)) return NaN;
  if ((hi(x) & 0x7fffffff) <= 0x3fe921fb) return kCos(x, 0);
  switch (rem(x) & 3) { case 0: return kCos(y0, y1); case 1: return -kSin(y0, y1, 1); case 2: return -kCos(y0, y1); default: return kSin(y0, y1, 1); }
}
function tanF(x) {
  if (!(Math.abs(x) < Infinity)) return NaN;
  if ((hi(x) & 0x7fffffff) <= 0x3fe921fb) return kTan(x, 0, 1);
  const n = rem(x);
  return kTan(y0, y1, 1 - ((n & 1) << 1));
}

/** fdlibm's answers: what every new town is cut with. */
export const FIXED = Object.freeze({ sin: sinF, cos: cosF, tan: tanF, exp: expF, log: logF, pow: powF, hypot: hypotF, atan2: atan2F, acos: acosF });
const NAMES = Object.keys(FIXED);

// What the generator calls. They are swapped as a set for the length of one town (withMaths), and stand at FIXED
// whenever no town is being cut, so the shapes the page works out by itself are the same everywhere too.
export let { sin, cos, tan, exp, log, pow, hypot, atan2, acos } = FIXED;
/** fdlibm's answers and nobody counting: a call may be left out or made twice. False while a town's list is written or played back (calls are counted). */
export let plain = true;
function use(m) { ({ sin, cos, tan, exp, log, pow, hypot, atan2, acos } = m); plain = m === FIXED; }

/** The browser's own answers, with every one that is not fdlibm's written down: `list()` when the town is done. */
function noting() {
  let buf = new Uint8Array(65536), n = 0, since = 0;
  const byte = (b) => { if (n === buf.length) { const more = new Uint8Array(n * 2); more.set(buf); buf = more; } buf[n++] = b; };
  const note = (is, was) => {
    G[0] = is; F[0] = was;
    const up = (GW[HI] - W[HI]) * 4294967296 + ((GW[LO] >>> 0) - (W[LO] >>> 0));
    // the calls passed since the last one, and whether this is one step up (0), one down (1) or anything else (2, whole)
    let v = since * 3 + (up === 1 ? 0 : up === -1 ? 1 : 2);
    while (v > 127) { byte((v % 128) | 128); v = Math.floor(v / 128); }
    byte(v);
    if (up !== 1 && up !== -1) for (const b of new Uint8Array(G.slice().buffer)) byte(b);
    since = 0;
  };
  const maths = {};
  for (const k of NAMES) {
    const own = Math[k], ours = FIXED[k];
    maths[k] = (a, b) => {
      const is = b === undefined ? own(a) : own(a, b), was = ours(a, b);
      if (Object.is(is, was)) since++; else note(is, was);
      return is;
    };
  }
  return { maths, list: () => buf.slice(0, n) };
}
/** fdlibm's answers put right by such a list. */
function replaying(list) {
  let at = 0, left = -1, kind = 0;
  const next = () => {
    if (at >= list.length) { left = -1; return; }
    let v = 0, m = 1, b;
    do { b = list[at++]; v += (b & 127) * m; m *= 128; } while (b > 127 && at < list.length);
    kind = v % 3; left = (v - kind) / 3;
  };
  next();
  const put = (x) => {
    G[0] = x;
    if (kind === 2) { const b = new Uint8Array(8); b.set(list.subarray(at, at + 8)); at += 8; G[0] = new Float64Array(b.buffer)[0]; }
    else if (kind === 0) { if (++GW[LO] === 0) GW[HI]++; }
    else if (GW[LO]-- === 0) GW[HI]--;
    const y = G[0];
    next();
    return y;
  };
  const maths = {};
  for (const k of NAMES) {
    const ours = FIXED[k];
    maths[k] = (a, b) => { const x = ours(a, b); return left < 0 ? x : left-- === 0 ? put(x) : x; };
  }
  return maths;
}

/**
 * `list` in a new array, the lowest `key` first and equals as they stood. For any key that uses the maths above: a sort's
 * own comparisons come in an order JavaScript leaves open (two versions of Chromium's engine differ), so calls made inside one could not be
 * counted (see the head of this file). Here each key is worked out once, in the list's order.
 */
export function sortBy(list, key) {
  return list.map((x) => ({ x, k: key(x) })).sort((a, b) => a.k - b.k).map((e) => e.x);
}

/**
 * Cut a town (`cut`, in one go) with one set of maths: "fixed", "browser" (which hands back its list of differences), or
 * such a list, played back.
 */
export function withMaths(how, cut) {
  const noted = how === "browser" ? noting() : null;
  use(noted ? noted.maths : how === "fixed" ? FIXED : replaying(how));
  try { const town = cut(); return { town, diffs: noted?.list() }; } finally { use(FIXED); }
}
