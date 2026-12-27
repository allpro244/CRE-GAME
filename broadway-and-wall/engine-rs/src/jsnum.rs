//! JavaScript's number conversions, exactly as the spec (and V8) does them.

/// ToInt32 (ECMA-262 7.1.6): `x | 0`.
pub fn to_int32(x: f64) -> i32 {
    to_uint32(x) as i32
}

/// ToUint32 (ECMA-262 7.1.7): `x >>> 0`.
pub fn to_uint32(x: f64) -> u32 {
    if !x.is_finite() || x == 0.0 { return 0; }
    let t = x.trunc();
    // t mod 2^32, exact: |t| < 2^53 fits an i64; above, the low 32 bits of an integer-valued double are 0 beyond 2^84
    if t.abs() < 9007199254740992.0 {
        return (t as i64) as u32;
    }
    let r = t % 4294967296.0;
    let r = if r < 0.0 { r + 4294967296.0 } else { r };
    r as u64 as u32
}

/// `Math.imul`.
#[inline]
pub fn imul(a: i32, b: i32) -> i32 { a.wrapping_mul(b) }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn int32() {
        assert_eq!(to_int32(4294967295.0), -1);
        assert_eq!(to_int32(2147483648.0), -2147483648);
        assert_eq!(to_int32(-1.5), -1);
        assert_eq!(to_int32(f64::NAN), 0);
        assert_eq!(to_uint32(-1.0), 4294967295);
        assert_eq!(to_uint32(1e20), (1e20f64 % 4294967296.0) as u32);
    }
}

/// Math.max(a, b): NaN if either is NaN, and +0 above -0.
#[inline]
pub fn max(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() { return f64::NAN; }
    if a > b { a } else if b > a { b } else if a == 0.0 && a.is_sign_negative() { b } else { a }
}
/// Math.min(a, b): NaN if either is NaN, and -0 below +0.
#[inline]
pub fn min(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() { return f64::NAN; }
    if a < b { a } else if b < a { b } else if a == 0.0 && a.is_sign_positive() { b } else { a }
}
/// Math.round: halves go up (toward +Infinity), -0 and NaN kept.
#[inline]
pub fn round(x: f64) -> f64 {
    let r = ceil(x);
    if r - 0.5 > x { r - 1.0 } else { r }
}
/// `x.ceil()`: on a processor without a rounding instruction (the plain build's) it is a call, and a month rounds millions
/// of times. A cast there and back drops the fraction; what it can't hold, or would lose the sign of (-1 to -0), is left to the call.
#[inline]
pub fn ceil(x: f64) -> f64 {
    #[cfg(all(target_arch = "x86_64", not(target_feature = "sse4.1")))]
    if (x > 0.0 && x < 2251799813685248.0) || (x <= -1.0 && x > -2251799813685248.0) {
        let whole = x as i64 as f64;
        return if whole < x { whole + 1.0 } else { whole };
    }
    x.ceil()
}
/// `+x.toFixed(d)`.
pub fn fixed(x: f64, d: u32) -> f64 {
    // n / 10^d in one division when both are exact doubles (n <= 2^53, d <= 22): IEEE division rounds the exact
    // quotient correctly, which is what reading the decimal string does. "-0.00" reads as -0, as here.
    const P10: [f64; 23] = [1e0, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15, 1e16, 1e17, 1e18, 1e19, 1e20, 1e21, 1e22];
    if d <= 22 {
        // x * 10^d as a double is off the exact product by under a part in 2^52. Where that can't carry it over a half, it
        // rounds to the same whole number (`fixed_int`'s, half up), and nothing longer is worked out.
        let y = x.abs() * P10[d as usize];
        if y < 2251799813685248.0 {   // 2^51
            let n = y as i64 as f64;
            let past = y - n - 0.5;
            if past.abs() > y * (2.0 * f64::EPSILON) {
                let v = (if past > 0.0 { n + 1.0 } else { n }) / P10[d as usize];
                return if x < 0.0 { -v } else { v };
            }
        }
        if let Some((neg, n)) = crate::fmt::fixed_int(x, d) {
            if n <= (1u128 << 53) {
                let v = n as f64 / P10[d as usize];
                return if neg { -v } else { v };
            }
        }
    }
    crate::fmt::to_fixed(x, d).parse::<f64>().unwrap_or(f64::NAN)
}

#[cfg(test)]
mod js_tests {
    use super::*;
    #[test]
    fn ceil_is_ceil() {
        let mut seed = 5u64;
        let mut u = || { seed ^= seed << 13; seed ^= seed >> 7; seed ^= seed << 17; seed };
        for i in 0..400_000u64 {
            let near = (u() >> (12 + u() % 52)) as f64;
            let x = match i % 3 { 0 => f64::from_bits(u()), 1 => u() as f64 / 1e15, _ => f64::from_bits((near.to_bits() + u() % 5).saturating_sub(2)) };
            for x in [x, -x] { assert_eq!(ceil(x).to_bits(), x.ceil().to_bits(), "{x:e}"); }
        }
        for x in [0.0, -0.0, 0.5, -0.5, 1.0, -1.0, f64::NAN, f64::INFINITY, f64::NEG_INFINITY, 5e-324, -5e-324, 2251799813685247.5, 2251799813685248.0, -2251799813685247.5] { assert_eq!(ceil(x).to_bits(), x.ceil().to_bits(), "{x}"); }
    }
    #[test]
    fn round_like_js() {
        assert_eq!(round(0.49999999999999994), 0.0);
        assert_eq!(round(2.5), 3.0);
        assert_eq!(round(-2.5), -2.0);
        assert!(round(-0.4).is_sign_negative());
        assert!(max(-0.0, 0.0).is_sign_positive());
        assert!(min(0.0, -0.0).is_sign_negative());
        assert!(max(1.0, f64::NAN).is_nan());
        assert_eq!(fixed(0.123456, 4), 0.1235);
    }
    /// `fixed` is the number its decimal string reads as, on numbers of every size, on halves and on the doubles beside them.
    #[test]
    fn fixed_like_js() {
        let mut seed = 11u64;
        let mut u = || { seed ^= seed << 13; seed ^= seed >> 7; seed ^= seed << 17; seed };
        for i in 0..400_000u64 {
            let d = (u() % 9) as u32;
            let whole = (u() >> (12 + u() % 50)) as f64;
            let half = (whole + 0.5) / 10f64.powi(d as i32);
            let x = match i % 4 {
                0 => f64::from_bits(u()),
                1 => (u() as f64 / u64::MAX as f64) * 10f64.powi((u() % 14) as i32 - 4),
                2 => half,
                _ => f64::from_bits((half.to_bits() + u() % 9).saturating_sub(4)),
            };
            for x in [x, -x] {
                let want = crate::fmt::to_fixed(x, d).parse::<f64>().unwrap_or(f64::NAN);
                assert_eq!(fixed(x, d).to_bits(), want.to_bits(), "{x:e} to {d} places");
            }
        }
        for x in [0.0, -0.0, f64::INFINITY, f64::NEG_INFINITY, f64::MIN_POSITIVE, 5e-324, 0.5, 1.5, 2.5, 1.005, 8.345] {
            assert_eq!(fixed(x, 2).to_bits(), crate::fmt::to_fixed(x, 2).parse::<f64>().unwrap_or(f64::NAN).to_bits(), "{x}");
        }
    }
}
