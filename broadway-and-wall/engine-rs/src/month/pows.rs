//! `Math.pow`, remembered: the last answer for each place of a table read by the arguments' bits. The month raises the
//! same numbers again and again (a lot's demand to a class's exponent, a rate over a loan's months), and a hit is
//! exactly the answer the sum gives. One table a thread.
use crate::fmath;
use std::cell::Cell;

const N: usize = 4096;
/// The table: x's bits inverted (so an empty place is a NaN's, which is not kept), y's bits, the answer's.
type Table = [[Cell<u64>; 3]; N];
/// The thread's table, made at its first power and given back with the thread.
struct Own(Cell<Option<Box<Table>>>);
impl Drop for Own { fn drop(&mut self) { let _ = AT.try_with(|a| a.set(std::ptr::null())); } }
thread_local! {
    static OWN: Own = const { Own(Cell::new(None)) };
    /// Where OWN's table is, read with no more than a load: millions of powers a month are found in it.
    static AT: Cell<*const Table> = const { Cell::new(std::ptr::null()) };
}
#[cold]
#[inline(never)]
fn table() -> *const Table {
    OWN.with(|o| {
        let t: Box<[[Cell<u64>; 3]]> = (0..N).map(|_| [const { Cell::new(0) }; 3]).collect();
        let t: Box<Table> = t.try_into().ok().expect("N places");
        let at: *const Table = &*t;
        o.0.set(Some(t));
        AT.set(at);
        at
    })
}

#[inline]
pub fn pow(x: f64, y: f64) -> f64 {
    if x.is_nan() { return fmath::pow(x, y); }
    let (a, b) = (!x.to_bits(), y.to_bits());
    let at = ((a ^ b.rotate_left(29)).wrapping_mul(0x9e37_79b9_7f4a_7c15) >> 52) as usize;
    let mut t = AT.get();
    if t.is_null() { t = table(); }
    // SAFETY: the table is this thread's own, in a box that stays put until the thread ends, which clears AT first.
    let e = unsafe { &(&*t)[at] };
    if e[0].get() == a && e[1].get() == b { return f64::from_bits(e[2].get()); }
    fresh(e, a, b, x, y)
}
#[cold]
#[inline(never)]
fn fresh(e: &[Cell<u64>; 3], a: u64, b: u64, x: f64, y: f64) -> f64 {
    let v = fmath::pow(x, y);
    e[0].set(a); e[1].set(b); e[2].set(v.to_bits());
    v
}
