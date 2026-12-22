//! `Math.pow`, remembered: the last answer for each place of a table read by the arguments' bits. The month raises the
//! same numbers again and again (a lot's demand to a class's exponent, a rate over a loan's months), and a hit is
//! exactly the answer the sum gives. One table a thread.
use crate::fmath;

pub fn pow(x: f64, y: f64) -> f64 {
    const N: usize = 4096;
    // the table: x's bits inverted (so an empty place is a NaN's, which is not kept), y's bits, the answer's
    thread_local! { static KEPT: std::cell::RefCell<Vec<[u64; 3]>> = const { std::cell::RefCell::new(Vec::new()) }; }
    if x.is_nan() { return fmath::pow(x, y); }
    let (a, b) = (!x.to_bits(), y.to_bits());
    let at = ((a ^ b.rotate_left(29)).wrapping_mul(0x9e37_79b9_7f4a_7c15) >> 52) as usize;
    KEPT.with(|t| {
        let mut t = t.borrow_mut();
        if t.is_empty() { t.resize(N, [0; 3]); }
        let e = &mut t[at];
        if e[0] != a || e[1] != b { *e = [a, b, fmath::pow(x, y).to_bits()]; }
        f64::from_bits(e[2])
    })
}
