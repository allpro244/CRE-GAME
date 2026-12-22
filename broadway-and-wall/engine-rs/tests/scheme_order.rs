//! A firm short of money takes the scheme that earns most on each dollar it puts in (month/firmreview.rs), not the
//! largest one.
#![cfg(feature = "typed-state")]

use engine_rs::month::firmreview::return_order;

#[cfg_attr(test, test)]
fn the_better_return_goes_first() {
    // $300k on $1M of equity against $600k on $6M: 30% against 10%
    let (small, large) = ((300_000.0, 1_000_000.0), (600_000.0, 6_000_000.0));
    assert!(return_order(small, large) < 0.0, "the scheme earning 30% on its equity was put behind the one earning 10%");
    assert!(return_order(large, small) > 0.0);
    // at the same equity the larger surplus wins, and a scheme needing no equity of the firm's own divides by a dollar
    assert!(return_order((400.0, 1_000.0), (300.0, 1_000.0)) < 0.0);
    assert!(return_order((1.0, 0.0), (1.0, 0.0)) == 0.0);
}

#[cfg(not(test))]
fn main() { the_better_return_goes_first(); }
