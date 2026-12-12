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
