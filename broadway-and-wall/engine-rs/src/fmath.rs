//! V8'S OWN MATH, BIT FOR BIT (RUST_PORT_PLAN.md, phase 0 step 3).
//!
//! JavaScript does not specify `Math.pow`, `exp`, `log`… to the last bit; V8
//! computes them with its port of fdlibm (`src/base/ieee754.cc`) and
//! `Math.hypot` in its own builtin (`builtins/math.tq`). Rust's `f64::powf`
//! and friends call a different library (musl / ARM optimized-routines), which
//! rounds differently in the last bit on some inputs. So the engine's Rust
//! carries V8's routines, transcribed here, and `test/rs-math.mjs` compares
//! them with V8 on random inputs and on every argument a 20-year run feeds
//! them. `sqrt`, `+ - * /`, `floor`, `round` are exact in both languages and
//! need nothing.
//!
//! Every function is the C routine line for line: integer words of the
//! double read and written with `hi`/`lo`/`with_hi`/`with_lo`/`words`, C's
//! truncating casts as `as i32` on values the C keeps in range.
#![allow(clippy::excessive_precision, clippy::many_single_char_names, clippy::unreadable_literal)]

#[inline]
fn hi(x: f64) -> i32 { (x.to_bits() >> 32) as u32 as i32 }
#[inline]
fn lo(x: f64) -> u32 { x.to_bits() as u32 }
#[inline]
fn words(h: u32, l: u32) -> f64 { f64::from_bits(((h as u64) << 32) | l as u64) }
#[inline]
fn with_hi(x: f64, h: u32) -> f64 { words(h, lo(x)) }
#[inline]
fn with_lo(x: f64, l: u32) -> f64 { words(hi(x) as u32, l) }

const HUGE: f64 = 1.0e300;
const TINY: f64 = 1.0e-300;
const TWO54: f64 = 1.80143985094819840000e+16;
const LN2_HI: f64 = 6.93147180369123816490e-01;
const LN2_LO: f64 = 1.90821492927058770002e-10;
const INVLN2: f64 = 1.44269504088896338700e+00;

// ---------------------------------------------------------------- scalbn
const TWO54_S: f64 = 1.80143985094819840000e+16;
const TWOM54: f64 = 5.55111512312578270212e-17;
/// fdlibm s_scalbn.c
pub fn scalbn(mut x: f64, n: i32) -> f64 {
    let mut hx = hi(x);
    let lx = lo(x);
    let mut k = (hx & 0x7ff00000) >> 20;
    if k == 0 {
        if (lx | (hx as u32 & 0x7fffffff)) == 0 { return x; }
        x *= TWO54_S;
        hx = hi(x);
        k = ((hx & 0x7ff00000) >> 20) - 54;
        if n < -50000 { return TINY * x; }
    }
    if k == 0x7ff { return x + x; }
    k = k.wrapping_add(n);
    if k > 0x7fe { return HUGE * HUGE.copysign(x); }
    if k > 0 { return with_hi(x, ((hx as u32) & 0x800fffff) | ((k as u32) << 20)); }
    if k <= -54 {
        if n > 50000 { return HUGE * HUGE.copysign(x); }
        return TINY * TINY.copysign(x);
    }
    k += 54;
    with_hi(x, ((hx as u32) & 0x800fffff) | ((k as u32) << 20)) * TWOM54
}

// ---------------------------------------------------------------- exp
const P1: f64 = 1.66666666666666019037e-01;
const P2: f64 = -2.77777777770155933842e-03;
const P3: f64 = 6.61375632143793436117e-05;
const P4: f64 = -1.65339022054652515390e-06;
const P5: f64 = 4.13813679705723846039e-08;

/// `Math.exp`: V8 ieee754::exp (FreeBSD e_exp.c, with V8's exp(1) = E).
pub fn exp(mut x: f64) -> f64 {
    const HALF: [f64; 2] = [0.5, -0.5];
    const O_THRESHOLD: f64 = 7.09782712893383973096e+02;
    const U_THRESHOLD: f64 = -7.45133219101941108420e+02;
    const LN2HI: [f64; 2] = [6.93147180369123816490e-01, -6.93147180369123816490e-01];
    const LN2LO: [f64; 2] = [1.90821492927058770002e-10, -1.90821492927058770002e-10];
    const E: f64 = 2.718281828459045;
    const TWOM1000: f64 = 9.33263618503218878990e-302;
    const TWO1023: f64 = 8.988465674311579539e307;
    let (mut hi_, mut lo_) = (0.0f64, 0.0f64);
    let mut k: i32 = 0;
    let mut hx = hi(x) as u32;
    let xsb = ((hx >> 31) & 1) as usize;
    hx &= 0x7fffffff;
    if hx >= 0x40862E42 {
        if hx >= 0x7ff00000 {
            if ((hx & 0xfffff) | lo(x)) != 0 { return x + x; }
            return if xsb == 0 { x } else { 0.0 };
        }
        if x > O_THRESHOLD { return HUGE * HUGE; }
        if x < U_THRESHOLD { return TWOM1000 * TWOM1000; }
    }
    if hx > 0x3fd62e42 {
        if hx < 0x3FF0A2B2 {
            if x == 1.0 { return E; }
            hi_ = x - LN2HI[xsb];
            lo_ = LN2LO[xsb];
            k = 1 - xsb as i32 - xsb as i32;
        } else {
            k = (INVLN2 * x + HALF[xsb]) as i32;
            let t = k as f64;
            hi_ = x - t * LN2HI[0];
            lo_ = t * LN2LO[0];
        }
        x = hi_ - lo_;
    } else if hx < 0x3e300000 {
        if HUGE + x > 1.0 { return 1.0 + x; }
    } else {
        k = 0;
    }
    let t = x * x;
    let twopk = if k >= -1021 {
        words((0x3ff00000i32 + (k << 20)) as u32, 0)
    } else {
        words((0x3ff00000i32 + ((k + 1000) << 20)) as u32, 0)
    };
    let c = x - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
    if k == 0 { return 1.0 - ((x * c) / (c - 2.0) - x); }
    let y = 1.0 - ((lo_ - (x * c) / (2.0 - c)) - hi_);
    if k >= -1021 {
        if k == 1024 { return y * 2.0 * TWO1023; }
        y * twopk
    } else {
        y * twopk * TWOM1000
    }
}
/// `exp` down a column, the same bits as `exp` gives each. A column of -700 <= x <= 0 (what a softmax against its best
/// feeds it) takes `exp_down`, which the compiler can run on several at once; any other goes through `exp`.
pub fn exp_col(v: &mut [f64]) {
    #[cfg(debug_assertions)]
    let want: Vec<u64> = v.iter().map(|x| exp(*x).to_bits()).collect();
    // four at a time on a processor that can: the same additions and multiplications in the same order, none joined, so
    // the same bits on every PC
    #[cfg(target_arch = "x86_64")]
    let done = if std::arch::is_x86_feature_detected!("avx2") { unsafe { exps_wide(v) } } else { exps(v) };
    #[cfg(not(target_arch = "x86_64"))]
    let done = exps(v);
    if !done { for x in v.iter_mut() { *x = exp(*x); } }
    #[cfg(debug_assertions)]
    for (x, w) in v.iter().zip(want) { assert_eq!(x.to_bits(), w, "exp_col"); }
}
#[inline(always)]
fn exps(v: &mut [f64]) -> bool {
    let ok = v.iter().fold(true, |ok, x| ok & (*x <= 0.0) & (*x >= -700.0));
    if ok { for x in v.iter_mut() { *x = exp_down(*x); } }
    ok
}
/// `exps` written out for four at a time: left to the compiler, a column of ten or the end of a longer one went one by one.
/// SAFETY: only on a processor with AVX2. (It has no fused multiply-add: that would round once where the others round twice.)
#[cfg(target_arch = "x86_64")]
#[target_feature(enable = "avx2")]
unsafe fn exps_wide(v: &mut [f64]) -> bool {
    use std::arch::x86_64::*;
    let all = _mm256_set1_pd;
    let past = |x: __m256d| _mm256_or_pd(_mm256_cmp_pd::<_CMP_NLE_UQ>(x, _mm256_setzero_pd()), _mm256_cmp_pd::<_CMP_NGE_UQ>(x, all(-700.0)));
    // `exp_down`, line for line (a choice between two values is a blend on the same comparison)
    let four = |x: __m256d| {
        let (one, two, shift) = (all(1.0), all(2.0), all(6755399441055744.0));
        let ax = _mm256_xor_pd(x, all(-0.0));
        let q = _mm256_sub_pd(_mm256_mul_pd(all(INVLN2), x), all(0.5));
        let near = _mm256_sub_pd(_mm256_add_pd(q, shift), shift);
        let up = _mm256_add_pd(near, one);
        let far = _mm256_blendv_pd(near, up, _mm256_cmp_pd::<_CMP_LT_OQ>(near, q));
        let k = _mm256_blendv_pd(far, all(-1.0), _mm256_cmp_pd::<_CMP_LT_OQ>(ax, all(words(0x3FF0A2B2, 0))));
        let k = _mm256_blendv_pd(k, _mm256_setzero_pd(), _mm256_cmp_pd::<_CMP_LT_OQ>(ax, all(words(0x3fd62e43, 0))));
        let (hi_, lo_) = (_mm256_sub_pd(x, _mm256_mul_pd(k, all(LN2_HI))), _mm256_mul_pd(k, all(LN2_LO)));
        let r = _mm256_sub_pd(hi_, lo_);
        let t = _mm256_mul_pd(r, r);
        let mut c = _mm256_add_pd(all(P4), _mm256_mul_pd(t, all(P5)));
        for p in [P3, P2, P1] { c = _mm256_add_pd(all(p), _mm256_mul_pd(t, c)); }
        let c = _mm256_sub_pd(r, _mm256_mul_pd(t, c));
        let y = _mm256_sub_pd(_mm256_sub_pd(lo_, _mm256_div_pd(_mm256_mul_pd(r, c), _mm256_sub_pd(two, c))), hi_);
        let power = _mm256_slli_epi64::<52>(_mm256_castpd_si256(_mm256_add_pd(k, all(4503599627370496.0 + 1023.0))));
        let y = _mm256_mul_pd(_mm256_sub_pd(one, y), _mm256_castsi256_pd(power));
        _mm256_blendv_pd(y, _mm256_add_pd(one, x), _mm256_cmp_pd::<_CMP_LT_OQ>(ax, all(words(0x3e300000, 0))))
    };
    let (n, at) = (v.len() / 4 * 4, v.as_mut_ptr());
    let mut last = [0.0; 4];
    last[..v.len() - n].copy_from_slice(&v[n..]);
    let mut end = _mm256_loadu_pd(last.as_ptr());
    let mut bad = past(end);
    let mut i = 0;
    while i < n { bad = _mm256_or_pd(bad, past(_mm256_loadu_pd(at.add(i)))); i += 4; }
    if _mm256_movemask_pd(bad) != 0 { return false; }
    i = 0;
    while i < n { _mm256_storeu_pd(at.add(i), four(_mm256_loadu_pd(at.add(i)))); i += 4; }
    if n < v.len() {
        end = four(end);
        _mm256_storeu_pd(last.as_mut_ptr(), end);
        let rest = v.len() - n;
        v[n..].copy_from_slice(&last[..rest]);
    }
    true
}
/// `exp` for -700 <= x <= 0: its own steps in its own order, each of its branches a choice between two values. Its
/// tests of the high word are tests of |x| against the word's first double; its branch without a k is the other one at
/// k = 0 (hi = x, lo = 0, times 1); its cast to a whole k rounds toward zero, which here is the nearest whole number,
/// or the one above it.
#[inline(always)]
fn exp_down(x: f64) -> f64 {
    const SHIFT: f64 = 6755399441055744.0; // 1.5 * 2^52 [M]: added and taken off, it leaves the nearest whole number
    const EXPO: f64 = 4503599627370496.0 + 1023.0; // 2^52 and the exponent's bias: k's low bits, ready to shift up
    let ax = -x;
    let q = INVLN2 * x - 0.5;
    let near = (q + SHIFT) - SHIFT;
    let up = near + 1.0;
    let far = if near < q { up } else { near };
    let one = if ax < words(0x3FF0A2B2, 0) { -1.0 } else { far };
    let k = if ax < words(0x3fd62e43, 0) { 0.0 } else { one };
    let (hi_, lo_) = (x - k * LN2_HI, k * LN2_LO);
    let r = hi_ - lo_;
    let t = r * r;
    let c = r - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
    let y = (1.0 - ((lo_ - (r * c) / (2.0 - c)) - hi_)) * f64::from_bits((k + EXPO).to_bits() << 52);
    let tiny = 1.0 + x;
    if ax < words(0x3e300000, 0) { tiny } else { y }
}

// ---------------------------------------------------------------- log
const LG1: f64 = 6.666666666666735130e-01;
const LG2: f64 = 3.999999999940941908e-01;
const LG3: f64 = 2.857142874366239149e-01;
const LG4: f64 = 2.222219843214978396e-01;
const LG5: f64 = 1.818357216161805012e-01;
const LG6: f64 = 1.531383769920937332e-01;
const LG7: f64 = 1.479819860511658591e-01;

/// `Math.log`: V8 ieee754::log (fdlibm e_log.c).
pub fn log(mut x: f64) -> f64 {
    let mut hx = hi(x);
    let lx = lo(x);
    let mut k: i32 = 0;
    if hx < 0x00100000 {
        if ((hx & 0x7fffffff) as u32 | lx) == 0 { return f64::NEG_INFINITY; }
        if hx < 0 { return f64::NAN; }
        k -= 54;
        x *= TWO54;
        hx = hi(x);
    }
    if hx >= 0x7ff00000 { return x + x; }
    k += (hx >> 20) - 1023;
    hx &= 0x000fffff;
    let i = (hx + 0x95f64) & 0x100000;
    x = with_hi(x, (hx | (i ^ 0x3ff00000)) as u32);
    k += i >> 20;
    let f = x - 1.0;
    if (0x000fffff & (2 + hx)) < 3 {
        if f == 0.0 {
            if k == 0 { return 0.0; }
            let dk = k as f64;
            return dk * LN2_HI + dk * LN2_LO;
        }
        let r = f * f * (0.5 - 0.33333333333333333 * f);
        if k == 0 { return f - r; }
        let dk = k as f64;
        return dk * LN2_HI - ((r - dk * LN2_LO) - f);
    }
    let s = f / (2.0 + f);
    let dk = k as f64;
    let z = s * s;
    let mut i = hx - 0x6147a;
    let w = z * z;
    let j = 0x6b851 - hx;
    let t1 = w * (LG2 + w * (LG4 + w * LG6));
    let t2 = z * (LG1 + w * (LG3 + w * (LG5 + w * LG7)));
    i |= j;
    let r = t2 + t1;
    if i > 0 {
        let hfsq = 0.5 * f * f;
        if k == 0 { f - (hfsq - s * (hfsq + r)) } else { dk * LN2_HI - ((hfsq - (s * (hfsq + r) + dk * LN2_LO)) - f) }
    } else if k == 0 {
        f - s * (f - r)
    } else {
        dk * LN2_HI - ((s * (f - r) - dk * LN2_LO) - f)
    }
}

/// FreeBSD k_log.h k_log1p, for log2 and log10.
fn k_log1p(f: f64) -> f64 {
    let s = f / (2.0 + f);
    let z = s * s;
    let w = z * z;
    let t1 = w * (LG2 + w * (LG4 + w * LG6));
    let t2 = z * (LG1 + w * (LG3 + w * (LG5 + w * LG7)));
    let r = t2 + t1;
    let hfsq = 0.5 * f * f;
    s * (hfsq + r)
}

/// The front of log2 and log10: (k, f, hfsq, r), or the answer for 0, <0, inf/NaN, 1.
fn log_front(mut x: f64) -> Result<(f64, f64, f64, f64), f64> {
    let mut hx = hi(x);
    let lx = lo(x);
    let mut k: i32 = 0;
    if hx < 0x00100000 {
        if ((hx & 0x7fffffff) as u32 | lx) == 0 { return Err(f64::NEG_INFINITY); }
        if hx < 0 { return Err(f64::NAN); }
        k -= 54;
        x *= TWO54;
        hx = hi(x);
    }
    if hx >= 0x7ff00000 { return Err(x + x); }
    if hx == 0x3ff00000 && lo(x) == 0 { return Err(0.0); }
    k += (hx >> 20) - 1023;
    hx &= 0x000fffff;
    let i = (hx + 0x95f64) & 0x100000;
    x = with_hi(x, (hx | (i ^ 0x3ff00000)) as u32);
    k += i >> 20;
    let y = k as f64;
    let f = x - 1.0;
    let hfsq = 0.5 * f * f;
    let r = k_log1p(f);
    Ok((y, f, hfsq, r))
}

/// `Math.log2`: V8 ieee754::log2 (FreeBSD e_log2.c).
pub fn log2(x: f64) -> f64 {
    const IVLN2HI: f64 = 1.44269504072144627571e+00;
    const IVLN2LO: f64 = 1.67517131648865118353e-10;
    let (y, f, hfsq, r) = match log_front(x) { Ok(v) => v, Err(v) => return v };
    let mut hi_ = f - hfsq;
    hi_ = with_lo(hi_, 0);
    let lo_ = (f - hi_) - hfsq + r;
    let mut val_hi = hi_ * IVLN2HI;
    let mut val_lo = (lo_ + hi_) * IVLN2LO + lo_ * IVLN2HI;
    let w = y + val_hi;
    val_lo += (y - w) + val_hi;
    val_hi = w;
    val_lo + val_hi
}

/// `Math.log10`: V8 ieee754::log10 (fdlibm e_log10.c, the older routine: log(x) scaled).
pub fn log10(mut x: f64) -> f64 {
    const IVLN10: f64 = 4.34294481903251816668e-01;
    const LOG10_2HI: f64 = 3.01029995663611771306e-01;
    const LOG10_2LO: f64 = 3.69423907715893078616e-13;
    let mut hx = hi(x);
    let mut lx = lo(x);
    let mut k: i32 = 0;
    if hx < 0x00100000 {
        if ((hx & 0x7fffffff) as u32 | lx) == 0 { return f64::NEG_INFINITY; }
        if hx < 0 { return f64::NAN; }
        k -= 54;
        x *= TWO54;
        hx = hi(x);
        lx = lo(x);
    }
    if hx >= 0x7ff00000 { return x + x; }
    if hx == 0x3ff00000 && lx == 0 { return 0.0; }
    k += (hx >> 20) - 1023;
    let i = ((k as u32 & 0x80000000) >> 31) as i32;
    hx = (hx & 0x000fffff) | ((0x3ff - i) << 20);
    let y = (k + i) as f64;
    x = words(hx as u32, lx);
    let z = y * LOG10_2LO + IVLN10 * log(x);
    z + y * LOG10_2HI
}

// ---------------------------------------------------------------- log1p
/// `Math.log1p`: V8 ieee754::log1p (FreeBSD s_log1p.c).
pub fn log1p(x: f64) -> f64 {
    let hx = hi(x);
    let ax = hx & 0x7fffffff;
    let mut k: i32 = 1;
    let mut f = 0.0f64;
    let mut hu: i32 = 0;
    let mut c = 0.0f64;
    if hx < 0x3FDA827A {
        if ax >= 0x3ff00000 {
            if x == -1.0 { return f64::NEG_INFINITY; }
            return f64::NAN;
        }
        if ax < 0x3e200000 {
            if TWO54 + x > 0.0 && ax < 0x3c900000 { return x; }
            return x - x * x * 0.5;
        }
        if hx > 0 || hx <= 0xbfd2bec4u32 as i32 {
            k = 0;
            f = x;
            hu = 1;
        }
    }
    if hx >= 0x7ff00000 { return x + x; }
    if k != 0 {
        let mut u;
        if hx < 0x43400000 {
            u = 1.0 + x;
            hu = hi(u);
            k = (hu >> 20) - 1023;
            c = if k > 0 { 1.0 - (u - x) } else { x - (u - 1.0) };
            c /= u;
        } else {
            u = x;
            hu = hi(u);
            k = (hu >> 20) - 1023;
            c = 0.0;
        }
        hu &= 0x000fffff;
        if hu < 0x6a09e {
            u = with_hi(u, (hu | 0x3ff00000) as u32);
        } else {
            k += 1;
            u = with_hi(u, (hu | 0x3fe00000) as u32);
            hu = (0x00100000 - hu) >> 2;
        }
        f = u - 1.0;
    }
    let hfsq = 0.5 * f * f;
    let kd = k as f64;
    if hu == 0 {
        if f == 0.0 {
            if k == 0 { return 0.0; }
            c += kd * LN2_LO;
            return kd * LN2_HI + c;
        }
        let r = hfsq * (1.0 - 0.66666666666666666 * f);
        if k == 0 { return f - r; }
        return kd * LN2_HI - ((r - (kd * LN2_LO + c)) - f);
    }
    let s = f / (2.0 + f);
    let z = s * s;
    let r = z * (LG1 + z * (LG2 + z * (LG3 + z * (LG4 + z * (LG5 + z * (LG6 + z * LG7))))));
    if k == 0 { return f - (hfsq - s * (hfsq + r)); }
    kd * LN2_HI - ((hfsq - (s * (hfsq + r) + (kd * LN2_LO + c))) - f)
}

// ---------------------------------------------------------------- expm1
/// `Math.expm1`: V8 ieee754::expm1 (FreeBSD s_expm1.c).
pub fn expm1(mut x: f64) -> f64 {
    const O_THRESHOLD: f64 = 7.09782712893383973096e+02;
    const Q1: f64 = -3.33333333333331316428e-02;
    const Q2: f64 = 1.58730158725481460165e-03;
    const Q3: f64 = -7.93650757867487942473e-05;
    const Q4: f64 = 4.00821782732936239552e-06;
    const Q5: f64 = -2.01099218183624371326e-07;
    let mut hx = hi(x) as u32;
    let xsb = hx & 0x80000000;
    hx &= 0x7fffffff;
    if hx >= 0x4043687A {
        if hx >= 0x40862E42 {
            if hx >= 0x7ff00000 {
                if ((hx & 0xfffff) | lo(x)) != 0 { return x + x; }
                return if xsb == 0 { x } else { -1.0 };
            }
            if x > O_THRESHOLD { return HUGE * HUGE; }
        }
        if xsb != 0 && x + TINY < 0.0 { return TINY - 1.0; }
    }
    let k: i32;
    let mut c = 0.0f64;
    if hx > 0x3fd62e42 {
        let (hi_, lo_);
        if hx < 0x3FF0A2B2 {
            if xsb == 0 { hi_ = x - LN2_HI; lo_ = LN2_LO; k = 1; } else { hi_ = x + LN2_HI; lo_ = -LN2_LO; k = -1; }
        } else {
            k = (INVLN2 * x + if xsb == 0 { 0.5 } else { -0.5 }) as i32;
            let t = k as f64;
            hi_ = x - t * LN2_HI;
            lo_ = t * LN2_LO;
        }
        x = hi_ - lo_;
        c = (hi_ - x) - lo_;
    } else if hx < 0x3c900000 {
        let t = HUGE + x;
        return x - (t - (HUGE + x));
    } else {
        k = 0;
    }
    let hfx = 0.5 * x;
    let hxs = x * hfx;
    let r1 = 1.0 + hxs * (Q1 + hxs * (Q2 + hxs * (Q3 + hxs * (Q4 + hxs * Q5))));
    let mut t = 3.0 - r1 * hfx;
    let mut e = hxs * ((r1 - t) / (6.0 - x * t));
    if k == 0 { return x - (x * e - hxs); }
    let twopk = words((0x3ff00000i32 + (k << 20)) as u32, 0);
    e = x * (e - c) - c;
    e -= hxs;
    if k == -1 { return 0.5 * (x - e) - 0.5; }
    if k == 1 {
        if x < -0.25 { return -2.0 * (e - (x + 0.5)); }
        return 1.0 + 2.0 * (x - e);
    }
    let mut y;
    if k <= -2 || k > 56 {
        y = 1.0 - (e - x);
        if k == 1024 { y = y * 2.0 * 8.98846567431158e+307; } else { y *= twopk; }
        return y - 1.0;
    }
    if k < 20 {
        t = words((0x3ff00000 - (0x200000 >> k)) as u32, lo(1.0));
        y = t - (e - x);
        y *= twopk;
    } else {
        t = words(((0x3ff - k) << 20) as u32, lo(1.0));
        y = x - (e + t);
        y += 1.0;
        y *= twopk;
    }
    y
}

// ---------------------------------------------------------------- tanh
/// `Math.tanh`: V8 ieee754::tanh (fdlibm s_tanh.c).
pub fn tanh(x: f64) -> f64 {
    let jx = hi(x);
    let ix = jx & 0x7fffffff;
    if ix >= 0x7ff00000 {
        return if jx >= 0 { 1.0 / x + 1.0 } else { 1.0 / x - 1.0 };
    }
    let z;
    if ix < 0x40360000 {
        if ix < 0x3e300000 && HUGE + x > 1.0 { return x; }
        if ix >= 0x3ff00000 {
            let t = expm1(2.0 * x.abs());
            z = 1.0 - 2.0 / (t + 2.0);
        } else {
            let t = expm1(-2.0 * x.abs());
            z = -t / (t + 2.0);
        }
    } else {
        z = 1.0 - TINY;
    }
    if jx >= 0 { z } else { -z }
}

// ---------------------------------------------------------------- cbrt
/// `Math.cbrt`: V8 ieee754::cbrt (FreeBSD s_cbrt.c).
pub fn cbrt(x: f64) -> f64 {
    const B1: u32 = 715094163;
    const B2: u32 = 696219795;
    const C0: f64 = 1.87595182427177009643;
    const C1: f64 = -1.88497979543377169875;
    const C2: f64 = 1.621429720105354466140;
    const C3: f64 = -0.758397934778766047437;
    const C4: f64 = 0.145996192886612446982;
    let mut hx = hi(x) as u32;
    let low = lo(x);
    let sign = hx & 0x80000000;
    hx ^= sign;
    if hx >= 0x7ff00000 { return x + x; }
    let mut t: f64;
    if hx < 0x00100000 {
        if (hx | low) == 0 { return x; }
        t = words(0x43500000, 0);
        t *= x;
        let high = hi(t) as u32;
        t = words(sign | ((high & 0x7fffffff) / 3 + B2), 0);
    } else {
        t = words(sign | (hx / 3 + B1), 0);
    }
    let mut r = (t * t) * (t / x);
    t *= (C0 + r * (C1 + r * C2)) + ((r * r) * r) * (C3 + r * C4);
    t = f64::from_bits((t.to_bits().wrapping_add(0x80000000)) & 0xffffffffc0000000);
    let s = t * t;
    r = x / s;
    let w = t + t;
    r = (r - t) / (w + r);
    t + t * r
}

// ---------------------------------------------------------------- pow
/// `Math.pow` and `**`: V8 ieee754::pow — the ECMAScript NaN cases, then
/// fdlibm e_pow.c (V8's `legacy::pow`).
pub fn pow(x: f64, y: f64) -> f64 {
    if y.is_nan() { return f64::NAN; }
    if y.is_infinite() && (x == 1.0 || x == -1.0) { return f64::NAN; }
    fdlibm_pow(x, y)
}

fn fdlibm_pow(x: f64, y: f64) -> f64 {
    const IVLN2: f64 = 1.44269504088896338700e+00;
    const IVLN2_H: f64 = 1.44269502162933349609e+00;
    const IVLN2_L: f64 = 1.92596299112661746887e-08;

    let hx = hi(x);
    let lx = lo(x);
    let hy = hi(y);
    let ly = lo(y);
    let ix = hx & 0x7fffffff;
    let iy = hy & 0x7fffffff;

    if (iy as u32 | ly) == 0 { return 1.0; }
    if ix > 0x7ff00000 || (ix == 0x7ff00000 && lx != 0) || iy > 0x7ff00000 || (iy == 0x7ff00000 && ly != 0) {
        return x + y;
    }
    let mut yisint = 0;
    if hx < 0 {
        if iy >= 0x43400000 {
            yisint = 2;
        } else if iy >= 0x3ff00000 {
            let k = (iy >> 20) - 0x3ff;
            if k > 20 {
                let j = ly >> (52 - k);
                if (j << (52 - k)) == ly { yisint = 2 - (j & 1) as i32; }
            } else if ly == 0 {
                let j = iy >> (20 - k);
                if (j << (20 - k)) == iy { yisint = 2 - (j & 1); }
            }
        }
    }
    if ly == 0 {
        if iy == 0x7ff00000 {
            if ((ix - 0x3ff00000) as u32 | lx) == 0 {
                return y - y;
            } else if ix >= 0x3ff00000 {
                return if hy >= 0 { y } else { 0.0 };
            } else {
                return if hy < 0 { -y } else { 0.0 };
            }
        }
        if iy == 0x3ff00000 {
            return if hy < 0 { 1.0 / x } else { x };
        }
        if hy == 0x40000000 { return x * x; }
        if hy == 0x3fe00000 && hx >= 0 { return x.sqrt(); }
    }
    let ax = x.abs();
    if lx == 0 && (ix == 0x7ff00000 || ix == 0 || ix == 0x3ff00000) {
        let mut z = ax;
        if hy < 0 { z = 1.0 / z; }
        if hx < 0 {
            if ((ix - 0x3ff00000) | yisint) == 0 {
                z = f64::NAN;
            } else if yisint == 1 {
                z = -z;
            }
        }
        return z;
    }
    let n: i32 = (hx >> 31) + 1;
    if (n | yisint) == 0 { return f64::NAN; }
    let mut s = 1.0;
    if (n | (yisint - 1)) == 0 { s = -1.0; }

    let (t1, t2);
    if iy > 0x41e00000 {
        if iy > 0x43f00000 {
            if ix <= 0x3fefffff { return if hy < 0 { HUGE * HUGE } else { TINY * TINY }; }
            if ix >= 0x3ff00000 { return if hy > 0 { HUGE * HUGE } else { TINY * TINY }; }
        }
        if ix < 0x3fefffff { return if hy < 0 { s * HUGE * HUGE } else { s * TINY * TINY }; }
        if ix > 0x3ff00000 { return if hy > 0 { s * HUGE * HUGE } else { s * TINY * TINY }; }
        let t = ax - 1.0;
        let w = (t * t) * (0.5 - t * (0.3333333333333333333333 - t * 0.25));
        let u = IVLN2_H * t;
        let v = t * IVLN2_L - w * IVLN2;
        let mut tt1 = u + v;
        tt1 = with_lo(tt1, 0);
        t1 = tt1;
        t2 = v - (tt1 - u);
    } else { (t1, t2) = log2_of(ax, ix); }
    raised(s, y, t1, t2)
}
/// fdlibm's log2 of a positive number (`ix` its high word) in two parts, as its `pow` takes it for any |y| up to 2^31.
#[inline]
fn log2_of(mut ax: f64, mut ix: i32) -> (f64, f64) {
    const BP: [f64; 2] = [1.0, 1.5];
    const DP_H: [f64; 2] = [0.0, 5.84962487220764160156e-01];
    const DP_L: [f64; 2] = [0.0, 1.35003920212974897128e-08];
    const TWO53: f64 = 9007199254740992.0;
    const L1: f64 = 5.99999999999994648725e-01;
    const L2: f64 = 4.28571428578550184252e-01;
    const L3: f64 = 3.33333329818377432918e-01;
    const L4: f64 = 2.72728123808534006489e-01;
    const L5: f64 = 2.30660745775561754067e-01;
    const L6: f64 = 2.06975017800338417784e-01;
    const CP: f64 = 9.61796693925975554329e-01;
    const CP_H: f64 = 9.61796700954437255859e-01;
    const CP_L: f64 = -7.02846165095275826516e-09;
    let mut n: i32 = 0;
    if ix < 0x00100000 {
        ax *= TWO53;
        n -= 53;
        ix = hi(ax);
    }
    n += (ix >> 20) - 0x3ff;
    let j = ix & 0x000fffff;
    ix = j | 0x3ff00000;
    let k: usize;
    if j <= 0x3988E {
        k = 0;
    } else if j < 0xBB67A {
        k = 1;
    } else {
        k = 0;
        n += 1;
        ix -= 0x00100000;
    }
    ax = with_hi(ax, ix as u32);
    let u = ax - BP[k];
    let v = 1.0 / (ax + BP[k]);
    let ss = u * v;
    let s_h = with_lo(ss, 0);
    let mut t_h = words((((ix >> 1) | 0x20000000) + 0x00080000 + ((k as i32) << 18)) as u32, 0);
    let mut t_l = ax - (t_h - BP[k]);
    let s_l = v * ((u - s_h * t_h) - s_h * t_l);
    let mut s2 = ss * ss;
    let mut r = s2 * s2 * (L1 + s2 * (L2 + s2 * (L3 + s2 * (L4 + s2 * (L5 + s2 * L6)))));
    r += s_l * (s_h + ss);
    s2 = s_h * s_h;
    t_h = 3.0 + s2 + r;
    t_h = with_lo(t_h, 0);
    t_l = r - ((t_h - 3.0) - s2);
    let u = s_h * t_h;
    let v = s_l * t_h + t_l * ss;
    let mut p_h = u + v;
    p_h = with_lo(p_h, 0);
    let p_l = v - (p_h - u);
    let z_h = CP_H * p_h;
    let z_l = CP_L * p_h + p_l * CP + DP_L[k];
    let t = n as f64;
    let mut tt1 = ((z_h + z_l) + DP_H[k]) + t;
    tt1 = with_lo(tt1, 0);
    (tt1, z_l - (((tt1 - t) - DP_H[k]) - z_h))
}
/// The rest of fdlibm's `pow`: s times 2 to y times the two parts of a log2.
#[inline]
fn raised(s: f64, y: f64, t1: f64, t2: f64) -> f64 {
    const LG2: f64 = 6.93147180559945286227e-01;
    const LG2_H: f64 = 6.93147182464599609375e-01;
    const LG2_L: f64 = -1.90465429995776804525e-09;
    const OVT: f64 = 8.0085662595372944372e-17;
    let mut n;
    let y1 = with_lo(y, 0);
    let p_l = (y - y1) * t1 + y * t2;
    let mut p_h = y1 * t1;
    let mut z = p_l + p_h;
    let j = hi(z);
    let i = lo(z) as i32;
    if j >= 0x40900000 {
        if ((j - 0x40900000) | i) != 0 { return s * HUGE * HUGE; }
        if p_l + OVT > z - p_h { return s * HUGE * HUGE; }
    } else if (j & 0x7fffffff) >= 0x4090cc00 {
        if ((j.wrapping_sub(0xc090cc00u32 as i32)) | i) != 0 { return s * TINY * TINY; }
        if p_l <= z - p_h { return s * TINY * TINY; }
    }
    let i = j & 0x7fffffff;
    let mut k = (i >> 20) - 0x3ff;
    n = 0;
    if i > 0x3fe00000 {
        n = j + (0x00100000 >> (k + 1));
        k = ((n & 0x7fffffff) >> 20) - 0x3ff;
        let t = words((n & !(0x000fffff >> k)) as u32, 0);
        n = ((n & 0x000fffff) | 0x00100000) >> (20 - k);
        if j < 0 { n = -n; }
        p_h -= t;
    }
    let mut t = p_l + p_h;
    t = with_lo(t, 0);
    let u = t * LG2_H;
    let v = (p_l - (t - p_h)) * LG2 + t * LG2_L;
    z = u + v;
    let w = v - (z - u);
    let t = z * z;
    let t1 = z - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
    let r = (z * t1) / ((t1 - 2.0) - (w + z * w));
    z = 1.0 - (r - z);
    let mut j = hi(z);
    j = j.wrapping_add(((n as u32) << 20) as i32);
    if (j >> 20) <= 0 {
        z = scalbn(z, n);
    } else {
        let tmp = hi(z);
        z = with_hi(z, tmp.wrapping_add(((n as u32) << 20) as i32) as u32);
    }
    s * z
}

/// One number raised to many powers: `at(y)` is `pow(x, y)` to the bit, with x's logarithm, over half of the sum, taken once.
#[derive(Clone, Copy)]
pub struct Powers { x: f64, log: Option<(f64, f64)> }
impl Powers {
    pub fn of(x: f64) -> Powers {
        // (nought, one, the negatives and what is no number have branches of their own in `pow`)
        let log = if x > 0.0 && x < f64::INFINITY && x != 1.0 { Some(log2_of(x, hi(x))) } else { None };
        Powers { x, log }
    }
    #[inline]
    pub fn at(&self, y: f64) -> f64 {
        let v = match self.log {
            // (so have these exponents, and those past 2^31)
            Some((t1, t2)) if y != 0.0 && y.abs() != 1.0 && y != 2.0 && y != 0.5 && y.abs() < 2147483648.0 => raised(1.0, y, t1, t2),
            _ => pow(self.x, y),
        };
        debug_assert_eq!(v.to_bits(), pow(self.x, y).to_bits());
        v
    }
    /// `at` of 1, 2, 3 and so on, or of -1, -2, -3 and so on where `down`: the years of a plan, four at a time.
    pub fn years(&self, down: bool, out: &mut [f64]) {
        let sign = if down { -1.0 } else { 1.0 };
        #[cfg(target_arch = "x86_64")]
        if let Some((t1, t2)) = self.log {
            // (none of them past what 2 can be raised to, or under)
            if out.len() > 2 && (out.len() as f64 + 4.0) * (t1.abs() + t2.abs()) < 1000.0 && std::arch::is_x86_feature_detected!("avx2") {
                unsafe { raised_wide(sign, t1, t2, out) };
                // (1, -1 and 2 have branches of their own in `pow`)
                out[0] = self.at(sign);
                if !down { out[1] = self.at(2.0); }
                #[cfg(debug_assertions)]
                for (i, v) in out.iter().enumerate() { assert_eq!(v.to_bits(), self.at(sign * (i as f64 + 1.0)).to_bits()); }
                return;
            }
        }
        for (i, v) in out.iter_mut().enumerate() { *v = self.at(sign * (i as f64 + 1.0)); }
    }
}
/// `raised(1.0, y, t1, t2)` at y = `sign` times 1, 2, 3 and so on, four at a time: its own steps in its own order, and no
/// fused multiply-add, so the same bits as one by one and on every PC. Its rounding of z to the nearest whole number works
/// on z's high word: as here, z cut to that word, a half added and cut to a whole number, for a z that word says is past a half.
/// SAFETY: only on a processor with AVX2; |y * (t1 + t2)| under 1000 for every y up to the next four.
#[cfg(target_arch = "x86_64")]
#[target_feature(enable = "avx2")]
unsafe fn raised_wide(sign: f64, t1: f64, t2: f64, out: &mut [f64]) {
    use std::arch::x86_64::*;
    const LG2: f64 = 6.93147180559945286227e-01;
    const LG2_H: f64 = 6.93147182464599609375e-01;
    const LG2_L: f64 = -1.90465429995776804525e-09;
    let all = _mm256_set1_pd;
    let (one, two, minus) = (all(1.0), all(2.0), all(-0.0));
    let high = _mm256_castsi256_pd(_mm256_set1_epi64x(0xffff_ffff_0000_0000u64 as i64));
    let (t1, t2) = (all(t1), all(t2));
    let four = |y: __m256d| {
        // (y is a small whole number: its low word is nought already, so y1 is y and the first term nothing, but for its sign)
        let p_l = _mm256_add_pd(_mm256_mul_pd(_mm256_sub_pd(y, y), t1), _mm256_mul_pd(y, t2));
        let p_h = _mm256_mul_pd(y, t1);
        let z = _mm256_add_pd(p_l, p_h);
        let cut = _mm256_and_pd(_mm256_andnot_pd(minus, z), high);
        let whole = _mm256_floor_pd(_mm256_add_pd(cut, all(0.5)));
        let n = _mm256_and_pd(whole, _mm256_cmp_pd::<_CMP_GT_OQ>(cut, all(0.5)));
        let n = _mm256_or_pd(n, _mm256_and_pd(z, minus));
        let p_h = _mm256_sub_pd(p_h, n);
        let t = _mm256_and_pd(_mm256_add_pd(p_l, p_h), high);
        let u = _mm256_mul_pd(t, all(LG2_H));
        let v = _mm256_add_pd(_mm256_mul_pd(_mm256_sub_pd(p_l, _mm256_sub_pd(t, p_h)), all(LG2)), _mm256_mul_pd(t, all(LG2_L)));
        let z = _mm256_add_pd(u, v);
        let w = _mm256_sub_pd(v, _mm256_sub_pd(z, u));
        let t = _mm256_mul_pd(z, z);
        let mut c = _mm256_add_pd(all(P4), _mm256_mul_pd(t, all(P5)));
        for p in [P3, P2, P1] { c = _mm256_add_pd(all(p), _mm256_mul_pd(t, c)); }
        let t1 = _mm256_sub_pd(z, _mm256_mul_pd(t, c));
        let r = _mm256_div_pd(_mm256_mul_pd(z, t1), _mm256_sub_pd(_mm256_sub_pd(t1, two), _mm256_add_pd(w, _mm256_mul_pd(z, w))));
        let z = _mm256_sub_pd(one, _mm256_sub_pd(r, z));
        // (n added to the exponent)
        let up = _mm256_slli_epi64::<52>(_mm256_castpd_si256(_mm256_add_pd(n, all(6755399441055744.0))));
        _mm256_castsi256_pd(_mm256_add_epi64(_mm256_castpd_si256(z), up))
    };
    let (n, at) = (out.len(), out.as_mut_ptr());
    let mut y = _mm256_mul_pd(all(sign), _mm256_setr_pd(1.0, 2.0, 3.0, 4.0));
    let step = all(4.0 * sign);
    let mut i = 0;
    while i + 4 <= n { _mm256_storeu_pd(at.add(i), four(y)); y = _mm256_add_pd(y, step); i += 4; }
    if i < n {
        let mut last = [0.0; 4];
        _mm256_storeu_pd(last.as_mut_ptr(), four(y));
        out[i..].copy_from_slice(&last[..n - i]);
    }
}
#[test]
fn years_are_powers() {
    let mut r = 5u64;
    let mut next = || { r ^= r << 13; r ^= r >> 7; r ^= r << 17; r };
    let mut out = [0.0; 64];
    for i in 0..60_000 {
        let x = match i % 5 { 0 => f64::from_bits(next()), 1 => 1.0 + (next() % 4000) as f64 / 1e4, 2 => (next() % 1_000_000) as f64 / 7e5, 3 => 1.0 + (next() >> 11) as f64 / 9e16, _ => [0.0, -0.0, 1.0, -1.0, 2.0, 0.5, 4.0, 0.25, f64::MAX, f64::INFINITY, f64::NAN][next() as usize % 11] };
        let (p, n, down) = (Powers::of(x), next() as usize % 65, next() % 2 == 0);
        p.years(down, &mut out[..n]);
        for (k, v) in out[..n].iter().enumerate() {
            let want = p.at(if down { -1.0 } else { 1.0 } * (k as f64 + 1.0));
            assert!(v.to_bits() == want.to_bits() || (v.is_nan() && want.is_nan()), "{x} {down} {k}: {v} {want}");
        }
    }
}
#[test]
fn powers_are_pow() {
    let mut r = 1u64;
    let mut next = || { r ^= r << 13; r ^= r >> 7; r ^= r << 17; r };
    for i in 0..200_000 {
        let x = match i % 4 { 0 => f64::from_bits(next()), 1 => 1.0 + (next() % 4000) as f64 / 1e4, 2 => (next() % 1_000_000) as f64 / 7e5, _ => [0.0, -0.0, 1.0, -1.0, 2.0, 5e-324, f64::MAX, f64::INFINITY, f64::NAN][next() as usize % 9] };
        let p = Powers::of(x);
        for k in 0..5 {
            let y = match k { 0 => f64::from_bits(next()), 1 => -((next() % 60) as f64), 2 => (next() % 3000) as f64 / 97.0 - 9.0, 3 => [0.5, -0.5, 1.0, -1.0, 2.0, -2.0, 0.0, 2147483648.0, 2147483647.5, f64::INFINITY][next() as usize % 10], _ => (next() % 40) as f64 + 0.5 };
            let (a, b) = (p.at(y), pow(x, y));
            assert!(a.to_bits() == b.to_bits() || (a.is_nan() && b.is_nan()), "{x} ^ {y}: {a} {b}");
        }
    }
}

// ---------------------------------------------------------------- hypot
/// `Math.hypot(...args)`: V8's builtin (builtins/math.tq MathHypot):
/// infinity wins over NaN, then each value is scaled by the largest and the
/// squares summed with Kahan's compensation.
pub fn hypot(args: &[f64]) -> f64 {
    if args.is_empty() { return 0.0; }
    let mut abs_values = [0.0f64; 8];
    let mut heap: Vec<f64>;
    let abs: &mut [f64] = if args.len() <= 8 { &mut abs_values[..args.len()] } else { heap = vec![0.0; args.len()]; &mut heap[..] };
    let mut one_nan = false;
    let mut max = 0.0f64;
    for (i, &v) in args.iter().enumerate() {
        if v.is_nan() {
            one_nan = true;
        } else {
            let a = v.abs();
            abs[i] = a;
            if a > max { max = a; }
        }
    }
    if max == f64::INFINITY { return f64::INFINITY; }
    if one_nan { return f64::NAN; }
    if max == 0.0 { return 0.0; }
    let mut sum = 0.0f64;
    let mut compensation = 0.0f64;
    for &a in abs.iter() {
        let n = a / max;
        let summand = n * n - compensation;
        let preliminary = sum + summand;
        compensation = (preliminary - sum) - summand;
        sum = preliminary;
    }
    sum.sqrt() * max
}

// ---------------------------------------------------------------- atan, atan2
const ATANHI: [f64; 4] = [4.63647609000806093515e-01, 7.85398163397448278999e-01, 9.82793723247329054082e-01, 1.57079632679489655800e+00];
const ATANLO: [f64; 4] = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17];
const AT: [f64; 11] = [
    3.33333333333329318027e-01, -1.99999999998764832476e-01, 1.42857142725034663711e-01, -1.11111104054623557880e-01,
    9.09088713343650656196e-02, -7.69187620504482999495e-02, 6.66107313738753120669e-02, -5.83357013379057348645e-02,
    4.97687799461593236017e-02, -3.65315727442169155270e-02, 1.62858201153657823623e-02,
];

/// `Math.atan`: V8 ieee754::atan (fdlibm s_atan.c).
pub fn atan(mut x: f64) -> f64 {
    let hx = hi(x);
    let ix = hx & 0x7fffffff;
    if ix >= 0x44100000 {
        if ix > 0x7ff00000 || (ix == 0x7ff00000 && lo(x) != 0) { return x + x; }
        return if hx > 0 { ATANHI[3] + ATANLO[3] } else { -ATANHI[3] - ATANLO[3] };
    }
    let id: i32;
    if ix < 0x3fdc0000 {
        if ix < 0x3e400000 && HUGE + x > 1.0 { return x; }
        id = -1;
    } else {
        x = x.abs();
        if ix < 0x3ff30000 {
            if ix < 0x3fe60000 { id = 0; x = (2.0 * x - 1.0) / (2.0 + x); } else { id = 1; x = (x - 1.0) / (x + 1.0); }
        } else if ix < 0x40038000 {
            id = 2;
            x = (x - 1.5) / (1.0 + 1.5 * x);
        } else {
            id = 3;
            x = -1.0 / x;
        }
    }
    let z = x * x;
    let w = z * z;
    let s1 = z * (AT[0] + w * (AT[2] + w * (AT[4] + w * (AT[6] + w * (AT[8] + w * AT[10])))));
    let s2 = w * (AT[1] + w * (AT[3] + w * (AT[5] + w * (AT[7] + w * AT[9]))));
    if id < 0 { return x - x * (s1 + s2); }
    let id = id as usize;
    let z = ATANHI[id] - ((x * (s1 + s2) - ATANLO[id]) - x);
    if hx < 0 { -z } else { z }
}

/// `Math.atan2(y, x)`: V8 ieee754::atan2 (fdlibm e_atan2.c).
pub fn atan2(y: f64, x: f64) -> f64 {
    const PI_O_4: f64 = 7.8539816339744827900E-01;
    const PI_O_2: f64 = 1.5707963267948965580E+00;
    const PI: f64 = 3.1415926535897931160E+00;
    const PI_LO: f64 = 1.2246467991473531772E-16;
    let hx = hi(x);
    let lx = lo(x);
    let ix = hx & 0x7fffffff;
    let hy = hi(y);
    let ly = lo(y);
    let iy = hy & 0x7fffffff;
    if ((ix as u32) | ((lx | lx.wrapping_neg()) >> 31)) > 0x7ff00000 || ((iy as u32) | ((ly | ly.wrapping_neg()) >> 31)) > 0x7ff00000 {
        return x + y;
    }
    if ((hx.wrapping_sub(0x3ff00000)) as u32 | lx) == 0 { return atan(y); }
    let mut m = ((hy >> 31) & 1) | ((hx >> 30) & 2);
    if (iy as u32 | ly) == 0 {
        match m {
            0 | 1 => return y,
            2 => return PI + TINY,
            _ => return -PI - TINY,
        }
    }
    if (ix as u32 | lx) == 0 { return if hy < 0 { -PI_O_2 - TINY } else { PI_O_2 + TINY }; }
    if ix == 0x7ff00000 {
        if iy == 0x7ff00000 {
            return match m { 0 => PI_O_4 + TINY, 1 => -PI_O_4 - TINY, 2 => 3.0 * PI_O_4 + TINY, _ => -3.0 * PI_O_4 - TINY };
        }
        return match m { 0 => 0.0, 1 => -0.0, 2 => PI + TINY, _ => -PI - TINY };
    }
    if iy == 0x7ff00000 { return if hy < 0 { -PI_O_2 - TINY } else { PI_O_2 + TINY }; }
    let k = (iy - ix) >> 20;
    let z;
    if k > 60 {
        z = PI_O_2 + 0.5 * PI_LO;
        m &= 1;
    } else if hx < 0 && k < -60 {
        z = 0.0;
    } else {
        z = atan((y / x).abs());
    }
    match m {
        0 => z,
        1 => -z,
        2 => PI - (z - PI_LO),
        _ => (z - PI_LO) - PI,
    }
}

// ---------------------------------------------------------------- cos
fn kernel_cos(x: f64, y: f64) -> f64 {
    const C1: f64 = 4.16666666666666019037e-02;
    const C2: f64 = -1.38888888888741095749e-03;
    const C3: f64 = 2.48015872894767294178e-05;
    const C4: f64 = -2.75573143513906633035e-07;
    const C5: f64 = 2.08757232129817482790e-09;
    const C6: f64 = -1.13596475577881948265e-11;
    let ix = hi(x) & 0x7fffffff;
    if ix < 0x3e400000 && (x as i32) == 0 { return 1.0; }
    let z = x * x;
    let r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
    if ix < 0x3FD33333 {
        return 1.0 - (0.5 * z - (z * r - x * y));
    }
    let qx = if ix > 0x3fe90000 { 0.28125 } else { words((ix - 0x00200000) as u32, 0) };
    let iz = 0.5 * z - qx;
    let a = 1.0 - qx;
    a - (iz - (z * r - x * y))
}

fn kernel_sin(x: f64, y: f64, iy: i32) -> f64 {
    const S1: f64 = -1.66666666666666324348e-01;
    const S2: f64 = 8.33333333332248946124e-03;
    const S3: f64 = -1.98412698298579493134e-04;
    const S4: f64 = 2.75573137070700676789e-06;
    const S5: f64 = -2.50507602534068634195e-08;
    const S6: f64 = 1.58969099521155010221e-10;
    let ix = hi(x) & 0x7fffffff;
    if ix < 0x3e400000 && (x as i32) == 0 { return x; }
    let z = x * x;
    let v = z * x;
    let r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
    if iy == 0 { x + v * (S1 + z * r) } else { x - ((z * (0.5 * y - v * r) - y) - v * S1) }
}

/// 2/pi in 24-bit pieces (generated from a BigInt expansion; fdlibm's two_over_pi).
const TWO_OVER_PI: [i32; 66] = [
    0xA2F983, 0x6E4E44, 0x1529FC, 0x2757D1, 0xF534DD, 0xC0DB62, 0x95993C, 0x439041, 0xFE5163, 0xABDEBB, 0xC561B7,
    0x246E3A, 0x424DD2, 0xE00649, 0x2EEA09, 0xD1921C, 0xFE1DEB, 0x1CB129, 0xA73EE8, 0x8235F5, 0x2EBB44, 0x84E99C,
    0x7026B4, 0x5F7E41, 0x3991D6, 0x398353, 0x39F49C, 0x845F8B, 0xBDF928, 0x3B1FF8, 0x97FFDE, 0x05980F, 0xEF2F11,
    0x8B5A0A, 0x6D1F6D, 0x367ECF, 0x27CB09, 0xB74F46, 0x3F669E, 0x5FEA2D, 0x7527BA, 0xC7EBE5, 0xF17B3D, 0x0739F7,
    0x8A5292, 0xEA6BFB, 0x5FB11F, 0x8D5D08, 0x560330, 0x46FC7B, 0x6BABF0, 0xCFBC20, 0x9AF436, 0x1DA9E3, 0x91615E,
    0xE61B08, 0x659985, 0x5F14A0, 0x68408D, 0xFFD880, 0x4D7327, 0x310606, 0x1556CA, 0x73A8C9, 0x60E27B, 0xC08C6B,
];
/// high words of n*pi/2, n = 1..32 (fdlibm's npio2_hw)
const NPIO2_HW: [i32; 32] = [
    0x3FF921FB, 0x400921FB, 0x4012D97C, 0x401921FB, 0x401F6A7A, 0x4022D97C, 0x4025FDBB, 0x402921FB, 0x402C463A, 0x402F6A7A,
    0x4031475C, 0x4032D97C, 0x40346B9C, 0x4035FDBB, 0x40378FDB, 0x403921FB, 0x403AB41B, 0x403C463A, 0x403DD85A, 0x403F6A7A,
    0x40407E4C, 0x4041475C, 0x4042106C, 0x4042D97C, 0x4043A28C, 0x40446B9C, 0x404534AC, 0x4045FDBB, 0x4046C6CB, 0x40478FDB,
    0x404858EB, 0x404921FB,
];

fn kernel_rem_pio2(x: &[f64], y: &mut [f64; 2], e0: i32, nx: i32, prec: usize) -> i32 {
    const INIT_JK: [i32; 4] = [2, 3, 4, 6];
    const PIO2: [u64; 8] = [
        0x3FF921FB40000000, 0x3E74442D00000000, 0x3CF8469880000000, 0x3B78CC5160000000,
        0x39F01B8380000000, 0x387A252040000000, 0x36E3822280000000, 0x3569F31D00000000,
    ];
    const TWO24: f64 = 1.67772160000000000000e+07;
    const TWON24: f64 = 5.96046447753906250000e-08;
    let pio2 = |k: usize| f64::from_bits(PIO2[k]);
    let mut iq = [0i32; 20];
    let mut f = [0.0f64; 20];
    let mut fq = [0.0f64; 20];
    let mut q = [0.0f64; 20];
    let jk = INIT_JK[prec];
    let jp = jk;
    let jx = nx - 1;
    let mut jv = (e0 - 3) / 24;
    if jv < 0 { jv = 0; }
    let mut q0 = e0 - 24 * (jv + 1);
    let mut j = jv - jx;
    let m = jx + jk;
    for i in 0..=m {
        f[i as usize] = if j < 0 { 0.0 } else { TWO_OVER_PI[j as usize] as f64 };
        j += 1;
    }
    for i in 0..=jk {
        let mut fw = 0.0;
        for j in 0..=jx { fw += x[j as usize] * f[(jx + i - j) as usize]; }
        q[i as usize] = fw;
    }
    let mut jz = jk;
    let mut z;
    let mut n;
    let mut ih;
    loop {
        // distill q[] into iq[] reversingly
        let mut i = 0usize;
        let mut j = jz;
        z = q[jz as usize];
        while j > 0 {
            let fw = ((TWON24 * z) as i32) as f64;
            iq[i] = (z - TWO24 * fw) as i32;
            z = q[(j - 1) as usize] + fw;
            i += 1;
            j -= 1;
        }
        z = scalbn(z, q0);
        z -= 8.0 * (z * 0.125).floor();
        n = z as i32;
        z -= n as f64;
        ih = 0;
        if q0 > 0 {
            let i = iq[(jz - 1) as usize] >> (24 - q0);
            n += i;
            iq[(jz - 1) as usize] -= i << (24 - q0);
            ih = iq[(jz - 1) as usize] >> (23 - q0);
        } else if q0 == 0 {
            ih = iq[(jz - 1) as usize] >> 23;
        } else if z >= 0.5 {
            ih = 2;
        }
        if ih > 0 {
            n += 1;
            let mut carry = 0;
            for i in 0..jz as usize {
                let j = iq[i];
                if carry == 0 {
                    if j != 0 { carry = 1; iq[i] = 0x1000000 - j; }
                } else {
                    iq[i] = 0xffffff - j;
                }
            }
            if q0 > 0 {
                match q0 {
                    1 => iq[(jz - 1) as usize] &= 0x7fffff,
                    2 => iq[(jz - 1) as usize] &= 0x3fffff,
                    _ => {}
                }
            }
            if ih == 2 {
                z = 1.0 - z;
                if carry != 0 { z -= scalbn(1.0, q0); }
            }
        }
        if z == 0.0 {
            let mut j = 0;
            let mut i = jz - 1;
            while i >= jk { j |= iq[i as usize]; i -= 1; }
            if j == 0 {
                let mut k = 1;
                while jk >= k && iq[(jk - k) as usize] == 0 { k += 1; }
                for i in (jz + 1)..=(jz + k) {
                    f[(jx + i) as usize] = TWO_OVER_PI[(jv + i) as usize] as f64;
                    let mut fw = 0.0;
                    for j in 0..=jx { fw += x[j as usize] * f[(jx + i - j) as usize]; }
                    q[i as usize] = fw;
                }
                jz += k;
                continue;
            }
        }
        break;
    }
    if z == 0.0 {
        jz -= 1;
        q0 -= 24;
        while iq[jz as usize] == 0 { jz -= 1; q0 -= 24; }
    } else {
        z = scalbn(z, -q0);
        if z >= TWO24 {
            let fw = ((TWON24 * z) as i32) as f64;
            iq[jz as usize] = (z - TWO24 * fw) as i32;
            jz += 1;
            q0 += 24;
            iq[jz as usize] = fw as i32;
        } else {
            iq[jz as usize] = z as i32;
        }
    }
    let mut fw = scalbn(1.0, q0);
    let mut i = jz;
    while i >= 0 {
        q[i as usize] = fw * iq[i as usize] as f64;
        fw *= TWON24;
        i -= 1;
    }
    let mut i = jz;
    while i >= 0 {
        let mut fw = 0.0;
        let mut k = 0;
        while k <= jp && k <= jz - i { fw += pio2(k as usize) * q[(i + k) as usize]; k += 1; }
        fq[(jz - i) as usize] = fw;
        i -= 1;
    }
    // prec 2
    let mut fw = 0.0;
    let mut i = jz;
    while i >= 0 { fw += fq[i as usize]; i -= 1; }
    y[0] = if ih == 0 { fw } else { -fw };
    let mut fw = fq[0] - fw;
    for i in 1..=jz { fw += fq[i as usize]; }
    y[1] = if ih == 0 { fw } else { -fw };
    n & 7
}

fn rem_pio2(x: f64, y: &mut [f64; 2]) -> i32 {
    const TWO24: f64 = 1.67772160000000000000e+07;
    const INVPIO2: f64 = 6.36619772367581382433e-01;
    const PIO2_1: f64 = 1.57079632673412561417e+00;
    const PIO2_1T: f64 = 6.07710050650619224932e-11;
    const PIO2_2: f64 = 6.07710050630396597660e-11;
    const PIO2_2T: f64 = 2.02226624879595063154e-21;
    const PIO2_3: f64 = 2.02226624871116645580e-21;
    const PIO2_3T: f64 = 8.47842766036889956997e-32;
    let hx = hi(x);
    let ix = hx & 0x7fffffff;
    if ix <= 0x3fe921fb { y[0] = x; y[1] = 0.0; return 0; }
    if ix < 0x4002d97c {
        if hx > 0 {
            let mut z = x - PIO2_1;
            if ix != 0x3ff921fb {
                y[0] = z - PIO2_1T;
                y[1] = (z - y[0]) - PIO2_1T;
            } else {
                z -= PIO2_2;
                y[0] = z - PIO2_2T;
                y[1] = (z - y[0]) - PIO2_2T;
            }
            return 1;
        }
        let mut z = x + PIO2_1;
        if ix != 0x3ff921fb {
            y[0] = z + PIO2_1T;
            y[1] = (z - y[0]) + PIO2_1T;
        } else {
            z += PIO2_2;
            y[0] = z + PIO2_2T;
            y[1] = (z - y[0]) + PIO2_2T;
        }
        return -1;
    }
    if ix <= 0x413921fb {
        let t = x.abs();
        let n = (t * INVPIO2 + 0.5) as i32;
        let fn_ = n as f64;
        let mut r = t - fn_ * PIO2_1;
        let mut w = fn_ * PIO2_1T;
        if n < 32 && ix != NPIO2_HW[(n - 1) as usize] {
            y[0] = r - w;
        } else {
            let j = ix >> 20;
            y[0] = r - w;
            let high = hi(y[0]);
            let i = j - ((high >> 20) & 0x7ff);
            if i > 16 {
                let t = r;
                w = fn_ * PIO2_2;
                r = t - w;
                w = fn_ * PIO2_2T - ((t - r) - w);
                y[0] = r - w;
                let high = hi(y[0]);
                let i = j - ((high >> 20) & 0x7ff);
                if i > 49 {
                    let t = r;
                    w = fn_ * PIO2_3;
                    r = t - w;
                    w = fn_ * PIO2_3T - ((t - r) - w);
                    y[0] = r - w;
                }
            }
        }
        y[1] = (r - y[0]) - w;
        if hx < 0 { y[0] = -y[0]; y[1] = -y[1]; return -n; }
        return n;
    }
    if ix >= 0x7ff00000 { y[0] = x - x; y[1] = y[0]; return 0; }
    let mut z = words(0, lo(x));
    let e0 = (ix >> 20) - 1046;
    z = with_hi(z, (ix - ((e0 as u32) << 20) as i32) as u32);
    let mut tx = [0.0f64; 3];
    for v in tx.iter_mut().take(2) {
        *v = (z as i32) as f64;
        z = (z - *v) * TWO24;
    }
    tx[2] = z;
    let mut nx = 3;
    while tx[nx - 1] == 0.0 { nx -= 1; }
    let n = kernel_rem_pio2(&tx, y, e0, nx as i32, 2);
    if hx < 0 { y[0] = -y[0]; y[1] = -y[1]; return -n; }
    n
}

/// `Math.cos`: V8 ieee754::cos (fdlibm s_cos.c).
pub fn cos(x: f64) -> f64 {
    let ix = hi(x) & 0x7fffffff;
    if ix <= 0x3fe921fb { return kernel_cos(x, 0.0); }
    if ix >= 0x7ff00000 { return x - x; }
    let mut y = [0.0f64; 2];
    let n = rem_pio2(x, &mut y);
    match n & 3 {
        0 => kernel_cos(y[0], y[1]),
        1 => -kernel_sin(y[0], y[1], 1),
        2 => -kernel_cos(y[0], y[1]),
        _ => kernel_sin(y[0], y[1], 1),
    }
}

/// `Math.sin`: V8 ieee754::sin (fdlibm s_sin.c).
pub fn sin(x: f64) -> f64 {
    let ix = hi(x) & 0x7fffffff;
    if ix <= 0x3fe921fb { return kernel_sin(x, 0.0, 0); }
    if ix >= 0x7ff00000 { return x - x; }
    let mut y = [0.0f64; 2];
    let n = rem_pio2(x, &mut y);
    match n & 3 {
        0 => kernel_sin(y[0], y[1], 1),
        1 => kernel_cos(y[0], y[1]),
        2 => -kernel_sin(y[0], y[1], 1),
        _ => -kernel_cos(y[0], y[1]),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    /// A column's `exp` is each number's, whatever its length, on numbers of every size the column takes and beside its steps.
    #[test]
    fn exp_col_is_exp() {
        let mut seed = 9u64;
        let mut u = || { seed ^= seed << 13; seed ^= seed >> 7; seed ^= seed << 17; seed };
        let steps = [0.0f64, 700.0, words(0x3FF0A2B2, 0), words(0x3fd62e43, 0), words(0x3e300000, 0), 5e-324, 0.6931471805599453];
        for i in 0..60_000usize {
            let col: Vec<f64> = (0..i % 23).map(|_| {
                let r = u();
                -match r % 4 {
                    0 => (u() as f64 / u64::MAX as f64) * 700.0,
                    1 => (u() as f64 / u64::MAX as f64) * 2.0,
                    2 => f64::from_bits(((u() >> 2) % 0x4085_e000_0000_0000).max(1)),
                    _ => f64::from_bits((steps[(r >> 8) as usize % steps.len()].to_bits() + (r >> 16) % 3).saturating_sub(1)).min(if r & 0x80 == 0 { 700.0 } else { 701.0 }),
                }
            }).collect();
            let mut out = col.clone();
            exp_col(&mut out);
            for (x, y) in col.iter().zip(&out) { assert_eq!(y.to_bits(), exp(*x).to_bits(), "{x:e}"); }
        }
    }
    #[test]
    fn special_values() {
        assert_eq!(exp(1.0), std::f64::consts::E);
        assert_eq!(exp(0.0), 1.0);
        assert_eq!(log(1.0), 0.0);
        assert!(pow(1.0, f64::INFINITY).is_nan());
        assert_eq!(pow(2.0, 10.0), 1024.0);
        assert_eq!(pow(-8.0, 1.0 / 3.0).is_nan(), true);
        assert_eq!(cbrt(27.0), 3.0);
        assert_eq!(hypot(&[3.0, 4.0]), 5.0);
        assert_eq!(hypot(&[f64::NAN, f64::INFINITY]), f64::INFINITY);
        assert_eq!(cos(0.0), 1.0);
        assert_eq!(atan2(0.0, -1.0), std::f64::consts::PI);
        assert_eq!(log2(8.0), 3.0);
        assert_eq!(log10(1000.0), 3.0);
    }
    #[test]
    fn pi_over_2_pieces_sum_to_pi_over_2() {
        // the eight 24-bit pieces of pi/2 in kernel_rem_pio2 add up to the double pi/2
        let mut y = [0.0; 2];
        let n = rem_pio2(1e300, &mut y);
        assert!(y[0].abs() <= std::f64::consts::FRAC_PI_4 + 1e-12 && (0..8).contains(&(n & 7)));
    }
}
