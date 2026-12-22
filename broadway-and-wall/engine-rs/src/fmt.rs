//! THE ENGINE'S NUMBER FORMATTERS, AS JAVASCRIPT WRITES THEM (RUST_PORT_PLAN.md, phase 0 step 5).
//!
//! The engine writes numbers into text with `String(x)` (and template
//! literals), `x.toFixed(d)` (860 sites) and `x.toLocaleString()` (125;
//! always en-US: the 11 that name a locale name "en-US", and the rest run
//! where the default locale is en-US: Node, and the sim worker in an en-US
//! browser). `test/rs-parity.mjs fmt` compares each with JavaScript's output.

/// The shortest decimal digits that read back as `x` (x finite, > 0), and the
/// exponent `n` with x = 0.d1d2… × 10^n — ECMA-262 Number::toString's k and n.
fn shortest(x: f64) -> (Vec<u8>, i32) {
    // Rust's `{:e}` prints the shortest round-trip digits, nearest to x; on an
    // exact tie between two shortest candidates it does not pick the even
    // one, which ECMA-262 asks for, so a tie is checked exactly and the even
    // neighbour taken (only possible when the last digit is odd)
    let s = format!("{x:e}");
    let (mant, exp) = s.split_once('e').unwrap();
    let mut digits: Vec<u8> = mant.bytes().filter(|b| b.is_ascii_digit()).collect();
    let mut n: i32 = exp.parse::<i32>().unwrap() + 1;
    if digits.len() <= 17 && digits.last().is_some_and(|d| (d - b'0') % 2 == 1) {
        let mut lower = digits.clone();
        *lower.last_mut().unwrap() -= 1;
        if is_midpoint(x, &lower, n) {
            digits = lower;
            while digits.len() > 1 && digits.last() == Some(&b'0') { digits.pop(); }
        } else if is_midpoint(x, &digits, n) {
            // the upper neighbour: d + 1 in the last place, with carry
            let mut i = digits.len();
            loop {
                i -= 1;
                if digits[i] == b'9' { digits[i] = b'0'; if i == 0 { digits.insert(0, b'1'); n += 1; break; } } else { digits[i] += 1; break; }
            }
            while digits.len() > 1 && digits.last() == Some(&b'0') { digits.pop(); }
        }
    }
    (digits, n)
}

/// Is x exactly 0.(lo)5 × 10^n — halfway between the k-digit decimal `lo` and the next one up?
fn is_midpoint(x: f64, lo: &[u8], n: i32) -> bool {
    let bits = x.to_bits();
    let exp = ((bits >> 52) & 0x7ff) as i32;
    let frac = bits & ((1u64 << 52) - 1);
    let (m, e) = if exp == 0 { (frac, -1074) } else { (frac | (1u64 << 52), exp - 1075) };
    // the midpoint as an integer L5 times 10^p
    let mut l5: u64 = 0;
    for d in lo { l5 = l5 * 10 + (d - b'0') as u64; }
    l5 = l5 * 10 + 5;
    let p = n - lo.len() as i32 - 1;
    let mut lhs = Big::from_u64(m);
    let mut rhs = Big::from_u64(l5);
    if e >= 0 { lhs.shl(e as u32); } else { rhs.shl((-e) as u32); }
    if p >= 0 { rhs.mul_pow10(p as u32); } else { lhs.mul_pow10((-p) as u32); }
    lhs.trim();
    rhs.trim();
    lhs.0 == rhs.0
}

/// `String(x)` for a number (ECMA-262 Number::toString, radix 10).
pub fn number_to_string(x: f64) -> String {
    if x.is_nan() { return "NaN".into(); }
    if x == 0.0 { return "0".into(); }
    if x.is_infinite() { return if x > 0.0 { "Infinity".into() } else { "-Infinity".into() }; }
    // a whole number below 2^53 is its own shortest digits (its neighbours are at most 1 away), written whole
    if x.abs() < 9_007_199_254_740_992.0 && x.trunc() == x { return (x as i64).to_string(); }
    by_digits(x)
}
/// number_to_string's rule for any finite x but 0.
fn by_digits(x: f64) -> String {
    let mut out = String::new();
    if x < 0.0 { out.push('-'); }
    let (d, n) = shortest(x.abs());
    let k = d.len() as i32;
    let ds = |a: usize, b: usize| std::str::from_utf8(&d[a..b]).unwrap().to_string();
    if k <= n && n <= 21 {
        out += &ds(0, d.len());
        for _ in 0..(n - k) { out.push('0'); }
    } else if 0 < n && n <= 21 {
        out += &ds(0, n as usize);
        out.push('.');
        out += &ds(n as usize, d.len());
    } else if -6 < n && n <= 0 {
        out += "0.";
        for _ in 0..(-n) { out.push('0'); }
        out += &ds(0, d.len());
    } else {
        out += &ds(0, 1);
        if k > 1 { out.push('.'); out += &ds(1, d.len()); }
        out.push('e');
        let e = n - 1;
        out.push(if e >= 0 { '+' } else { '-' });
        out += &e.abs().to_string();
    }
    out
}

/// A small unsigned big integer, little-endian 32-bit limbs: enough for toFixed's exact arithmetic.
#[derive(Clone)]
struct Big(Vec<u32>);
impl Big {
    fn from_u64(v: u64) -> Big { let mut b = Big(vec![v as u32, (v >> 32) as u32]); b.trim(); b }
    fn trim(&mut self) { while self.0.len() > 1 && *self.0.last().unwrap() == 0 { self.0.pop(); } }
    fn mul_small(&mut self, m: u32) {
        let mut carry = 0u64;
        for l in self.0.iter_mut() { let v = *l as u64 * m as u64 + carry; *l = v as u32; carry = v >> 32; }
        if carry > 0 { self.0.push(carry as u32); }
    }
    fn mul_pow10(&mut self, mut f: u32) {
        while f >= 9 { self.mul_small(1_000_000_000); f -= 9; }
        if f > 0 { self.mul_small(10u32.pow(f)); }
    }
    fn shl(&mut self, bits: u32) {
        let (w, b) = ((bits / 32) as usize, bits % 32);
        if b > 0 {
            let mut carry = 0u32;
            for l in self.0.iter_mut() { let v = (*l as u64) << b; *l = v as u32 | carry; carry = (v >> 32) as u32; }
            if carry > 0 { self.0.push(carry); }
        }
        if w > 0 { let mut v = vec![0u32; w]; v.extend_from_slice(&self.0); self.0 = v; }
    }
    fn shr(&mut self, bits: u32) {
        let (w, b) = ((bits / 32) as usize, bits % 32);
        if w >= self.0.len() { self.0 = vec![0]; return; }
        self.0.drain(..w);
        if b > 0 {
            let n = self.0.len();
            for i in 0..n {
                let hi = if i + 1 < n { (self.0[i + 1] as u64) << 32 } else { 0 };
                self.0[i] = ((hi | self.0[i] as u64) >> b) as u32;
            }
        }
        self.trim();
    }
    fn add_pow2(&mut self, bit: u32) {
        let w = (bit / 32) as usize;
        while self.0.len() <= w { self.0.push(0); }
        let mut carry = 1u64 << (bit % 32);
        let mut i = w;
        while carry > 0 {
            if i == self.0.len() { self.0.push(0); }
            let v = self.0[i] as u64 + carry;
            self.0[i] = v as u32;
            carry = v >> 32;
            i += 1;
        }
    }
    fn to_decimal(&self) -> String {
        let mut limbs = self.0.clone();
        let mut chunks = Vec::new();
        loop {
            let mut rem = 0u64;
            for l in limbs.iter_mut().rev() { let v = (rem << 32) | *l as u64; *l = (v / 1_000_000_000) as u32; rem = v % 1_000_000_000; }
            chunks.push(rem as u32);
            while limbs.len() > 1 && *limbs.last().unwrap() == 0 { limbs.pop(); }
            if limbs.len() == 1 && limbs[0] == 0 { break; }
        }
        let mut s = chunks.pop().unwrap().to_string();
        for c in chunks.iter().rev() { s += &format!("{c:09}"); }
        s
    }
}

/// THE FAST PATH OF `toFixed` (2026-12-15): the same integer `to_fixed` computes with `Big` below, the double's
/// exact value times 10^digits rounded half up, in 128 bits where it fits. A profile of appraiseAll spent a fifth of
/// its time building `Big`s here. None where it does not fit (then `Big`), and for NaN, infinities and |x| >= 1e21.
/// `(negative, n)`: the answer is n / 10^digits, with the sign `to_fixed` writes (x < 0).
pub fn fixed_int(x: f64, digits: u32) -> Option<(bool, u128)> {
    if digits > 25 || !x.is_finite() || x.abs() >= 1e21 { return None; }
    let neg = x < 0.0;
    let bits = x.abs().to_bits();
    let exp = ((bits >> 52) & 0x7ff) as i32;
    let frac = bits & ((1u64 << 52) - 1);
    let (m, e) = if exp == 0 { (frac, -1074) } else { (frac | (1u64 << 52), exp - 1075) };
    // m * 2^e * 10^d = (m * 5^d) * 2^(e + d); m < 2^53 and 5^25 < 2^59, so m * 5^d < 2^112
    let big = (m as u128) * 5u128.pow(digits);
    let k = e + digits as i32;
    if k >= 0 {
        if k >= big.leading_zeros() as i32 { return None; }
        return Some((neg, big << k));
    }
    let sh = (-k) as u32;
    // half up: (big + 2^(sh-1)) >> sh; past 112 bits of shift the value is under a half, so 0
    if sh >= 113 { return Some((neg, 0)); }
    Some((neg, (big + (1u128 << (sh - 1))) >> sh))
}

/// `x.toFixed(digits)` (ECMA-262 Number.prototype.toFixed), digits 0..=100:
/// the exact value of the double, rounded half up (the larger n on a tie).
pub fn to_fixed(x: f64, digits: u32) -> String {
    assert!(digits <= 100, "toFixed: digits out of range");
    if x.is_nan() { return "NaN".into(); }
    if x.abs() >= 1e21 { return number_to_string(x); }
    if let Some((neg, n)) = fixed_int(x, digits) {
        let mut s = n.to_string();
        if digits > 0 {
            let f = digits as usize;
            if s.len() <= f { s = "0".repeat(f + 1 - s.len()) + &s; }
            let at = s.len() - f;
            s.insert(at, '.');
        }
        if neg { s.insert(0, '-'); }
        return s;
    }
    to_fixed_big(x, digits)
}

/// `to_fixed` by arbitrary precision, for what the 128-bit path cannot hold (and the reference it is tested against).
fn to_fixed_big(x: f64, digits: u32) -> String {
    let neg = x < 0.0;
    let a = x.abs();
    let bits = a.to_bits();
    let exp = ((bits >> 52) & 0x7ff) as i32;
    let frac = bits & ((1u64 << 52) - 1);
    let (m, e) = if exp == 0 { (frac, -1074) } else { (frac | (1u64 << 52), exp - 1075) };
    let mut n = Big::from_u64(m);
    n.mul_pow10(digits);
    if e >= 0 {
        n.shl(e as u32);
    } else {
        let sh = (-e) as u32;
        n.add_pow2(sh - 1);
        n.shr(sh);
    }
    let mut s = n.to_decimal();
    if digits > 0 {
        let f = digits as usize;
        if s.len() <= f { s = "0".repeat(f + 1 - s.len()) + &s; }
        let at = s.len() - f;
        s.insert(at, '.');
    }
    if neg { s.insert(0, '-'); }
    s
}

/// The exact decimal value of a finite non-negative double: its digits (no
/// leading zeros; "0" for zero) and how many of them are after the point.
fn exact_decimal(a: f64) -> (Vec<u8>, usize) {
    let bits = a.to_bits();
    let exp = ((bits >> 52) & 0x7ff) as i32;
    let frac = bits & ((1u64 << 52) - 1);
    let (m, e) = if exp == 0 { (frac, -1074) } else { (frac | (1u64 << 52), exp - 1075) };
    let mut n = Big::from_u64(m);
    let after = if e >= 0 { n.shl(e as u32); 0 } else {
        // m * 2^e = m * 5^-e / 10^-e, and m * 10^k >> k = m * 5^k exactly
        let k = (-e) as u32;
        n.mul_pow10(k);
        n.shr(k);
        k as usize
    };
    let d = n.to_decimal().into_bytes();
    let lead = d.iter().take_while(|&&c| c == b'0').count().min(d.len() - 1);
    (d[lead..].to_vec(), after)
}

/// `x.toPrecision(p)` (ECMA-262 Number.prototype.toPrecision), p 1..=100: the
/// exact value rounded to p significant digits, half up (the larger n on a
/// tie), in fixed notation unless the exponent is under -6 or at least p.
pub fn to_precision(x: f64, p: u32) -> String {
    assert!((1..=100).contains(&p), "toPrecision: precision out of range");
    if x.is_nan() { return "NaN".into(); }
    if x.is_infinite() { return if x < 0.0 { "-Infinity".into() } else { "Infinity".into() }; }
    let p = p as usize;
    let neg = x < 0.0;
    let (e, sig): (i32, Vec<u8>) = if x == 0.0 {
        (0, vec![b'0'; p])
    } else {
        let (d, after) = exact_decimal(x.abs());
        let mut e = d.len() as i32 - after as i32 - 1;
        let mut sig: Vec<u8> = d.iter().take(p).copied().collect();
        while sig.len() < p { sig.push(b'0'); }
        if d.len() > p && d[p] >= b'5' {
            let mut i = p;
            loop {
                if i == 0 { sig.insert(0, b'1'); sig.truncate(p); e += 1; break; }
                i -= 1;
                if sig[i] == b'9' { sig[i] = b'0'; } else { sig[i] += 1; break; }
            }
        }
        (e, sig)
    };
    let mut out = String::new();
    if neg { out.push('-'); }
    let sig = String::from_utf8(sig).unwrap();
    if e < -6 || e >= p as i32 {
        out.push_str(&sig[..1]);
        if p > 1 { out.push('.'); out.push_str(&sig[1..]); }
        out.push('e');
        out.push(if e >= 0 { '+' } else { '-' });
        out.push_str(&e.unsigned_abs().to_string());
    } else if e >= 0 {
        let k = e as usize + 1;
        out.push_str(&sig[..k]);
        if p > k { out.push('.'); out.push_str(&sig[k..]); }
    } else {
        out.push_str("0.");
        out.push_str(&"0".repeat((-e - 1) as usize));
        out.push_str(&sig);
    }
    out
}

/// `x.toLocaleString()` / `x.toLocaleString("en-US")`: ICU's en-US decimal
/// format — the shortest decimal that reads back as x, rounded half away
/// from zero to at most three decimals, grouped by thousands.
pub fn to_locale_string(x: f64) -> String {
    if x.is_nan() { return "NaN".into(); }
    let neg = x.is_sign_negative();
    if x.is_infinite() { return if neg { "-∞".into() } else { "∞".into() }; }
    let mut int_part: Vec<u8>;
    let mut frac_part: Vec<u8>;
    if x == 0.0 {
        int_part = vec![b'0'];
        frac_part = vec![];
    } else {
        let (d, n) = shortest(x.abs());
        // the digits as integer and fraction parts
        if n <= 0 {
            int_part = vec![b'0'];
            frac_part = std::iter::repeat_n(b'0', (-n) as usize).chain(d.iter().copied()).collect();
        } else if (n as usize) >= d.len() {
            int_part = d.clone();
            int_part.extend(std::iter::repeat_n(b'0', n as usize - d.len()));
            frac_part = vec![];
        } else {
            int_part = d[..n as usize].to_vec();
            frac_part = d[n as usize..].to_vec();
        }
        // round to three decimals, half away from zero
        if frac_part.len() > 3 {
            let up = frac_part[3] >= b'5';
            frac_part.truncate(3);
            if up {
                let mut i = frac_part.len();
                let mut carry = true;
                while carry && i > 0 {
                    i -= 1;
                    if frac_part[i] == b'9' { frac_part[i] = b'0'; } else { frac_part[i] += 1; carry = false; }
                }
                if carry {
                    let mut j = int_part.len();
                    while carry && j > 0 {
                        j -= 1;
                        if int_part[j] == b'9' { int_part[j] = b'0'; } else { int_part[j] += 1; carry = false; }
                    }
                    if carry { int_part.insert(0, b'1'); }
                }
            }
        }
        while frac_part.last() == Some(&b'0') { frac_part.pop(); }
    }
    let mut out = String::new();
    if neg { out.push('-'); }
    let l = int_part.len();
    for (i, c) in int_part.iter().enumerate() {
        if i > 0 && (l - i) % 3 == 0 { out.push(','); }
        out.push(*c as char);
    }
    if !frac_part.is_empty() {
        out.push('.');
        out += std::str::from_utf8(&frac_part).unwrap();
    }
    out
}

#[cfg(test)]
mod fixed_fast_tests {
    use super::*;
    /// The 128-bit toFixed is the arbitrary-precision one, digit for digit, on every kind of double.
    #[test]
    fn fast_to_fixed_is_big() {
        let mut z: u64 = 0x9e3779b97f4a7c15;
        let mut next = || { z ^= z << 13; z ^= z >> 7; z ^= z << 17; z };
        let mut n = 0;
        for i in 0..400_000u32 {
            let r = next();
            let x = match i % 5 {
                0 => f64::from_bits(r) ,                                   // any double
                1 => (r % 2_000_000_000) as f64 / 1000.0 - 1e6,            // money-like, three places
                2 => (r as f64 / u64::MAX as f64 - 0.5) * 1e6,             // uniform
                3 => ((r % 100_000) as f64 + 0.5) / 10f64.powi((r % 6) as i32), // near ties
                _ => (r % 4096) as f64 / 1024.0,                           // exact binary fractions (true ties)
            };
            if !x.is_finite() || x.abs() >= 1e21 { continue; }
            for d in [0u32, 1, 2, 3, 4, 6, 10, 20, 25] {
                assert_eq!(to_fixed(x, d), to_fixed_big(x, d), "x={x:e} d={d}");
                let want = to_fixed_big(x, d).parse::<f64>().unwrap();
                let got = crate::jsnum::fixed(x, d);
                assert!(got.to_bits() == want.to_bits(), "fixed x={x:e} d={d}: {got} vs {want}");
                n += 1;
            }
        }
        assert!(n > 2_000_000);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    /// A whole number written straight is the one the digits rule writes, up to the last double it is used for.
    #[test]
    fn whole_numbers_are_by_digits() {
        let mut z: u64 = 0x9e3779b97f4a7c15;
        let top = 9_007_199_254_740_991.0_f64;
        let mut see = |x: f64| for x in [x, -x] { if x != 0.0 { assert_eq!(number_to_string(x), by_digits(x), "{x:e}"); } };
        for i in 0..200_000u32 { see(i as f64); see(top - i as f64); }
        for i in 0..200_000u32 {
            z ^= z << 13; z ^= z >> 7; z ^= z << 17;
            see((z >> 11 >> (i % 53)) as f64);
        }
        for p in 0..16 { let t = 10f64.powi(p); for x in [t - 1.0, t, t + 1.0, 5.0 * t] { if x <= top { see(x); } } }
    }
    #[test]
    fn as_javascript_writes_them() {
        assert_eq!(number_to_string(0.1 + 0.2), "0.30000000000000004");
        assert_eq!(number_to_string(1e21), "1e+21");
        assert_eq!(number_to_string(123e-20), "1.23e-18");
        assert_eq!(number_to_string(0.000001), "0.000001");
        assert_eq!(number_to_string(1e-7), "1e-7");
        assert_eq!(number_to_string(-0.0), "0");
        assert_eq!(number_to_string(9.0024566650390625), "9.002456665039062");
        assert_eq!(number_to_string(608352508756135.25), "608352508756135.2");
        assert_eq!(to_fixed(1.005, 2), "1.00");
        assert_eq!(to_fixed(-0.0001, 2), "-0.00");
        assert_eq!(to_fixed(2.5, 0), "3");
        assert_eq!(to_fixed(1e21, 2), "1e+21");
        assert_eq!(to_fixed(0.5, 0), "1");
        assert_eq!(to_locale_string(1.0005), "1.001");
        assert_eq!(to_locale_string(-0.0), "-0");
        assert_eq!(to_locale_string(-0.0001), "-0");
        assert_eq!(to_locale_string(1234567.891234), "1,234,567.891");
        assert_eq!(to_locale_string(1e21), "1,000,000,000,000,000,000,000");
        assert_eq!(to_locale_string(0.9995), "1");
    }
}
