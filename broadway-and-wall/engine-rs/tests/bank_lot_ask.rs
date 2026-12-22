//! What a lender lists a lot it took back at (month/streetloans.rs reo_ask): its worth, in whole dollars, never $0.
#![cfg(feature = "typed-state")]

use engine_rs::month::streetloans::reo_ask;

#[test]
fn a_lender_never_lists_a_lot_at_nothing() {
    for (worth, ask) in [(0.0, 1.0), (0.3, 1.0), (0.6, 1.0), (17.4, 17.0), (499.0, 499.0), (1_499.0, 1_000.0), (82_600.0, 83_000.0)] {
        assert_eq!(reo_ask(worth), ask, "a lot worth ${worth}");
    }
    assert!(reo_ask(f64::NAN).is_nan(), "a worth nobody could read stays unread");
}
