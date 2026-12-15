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
    let r = x.ceil();
    if r - 0.5 > x { r - 1.0 } else { r }
}
/// `+x.toFixed(d)`.
pub fn fixed(x: f64, d: u32) -> f64 {
    // n / 10^d in one division when both are exact doubles (n <= 2^53, d <= 22): IEEE division rounds the exact
    // quotient correctly, which is what reading the decimal string does. "-0.00" reads as -0, as here.
    const P10: [f64; 23] = [1e0, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15, 1e16, 1e17, 1e18, 1e19, 1e20, 1e21, 1e22];
    if d <= 22 {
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
}
