//! HOW FAR A NEW GAME'S OPENING HAS GOT, for the start screen (engine-gd `opening_dealt`). The opening writes it and
//! any thread may read it; nothing in the simulation reads it back.
use std::sync::atomic::{AtomicI32, Ordering::Relaxed};

/// What each long step takes of the whole, in thousandths: Great City's opening by the clock, 2026-12-22
/// (CPU_SCALING_PLAN.md). The other steps take next to nothing.
const SHARES: [(&str, i32); 6] = [("syncStreetRolls", 480), ("growOpeningHouseholds", 325), ("seedOpeningPipeline", 75),
    ("markOpeningBooks", 15), ("openingFirmReviews", 55), ("refreshListingsOpening", 50)];

/// Told each step as it begins (month-bench times them).
pub static TOLD: std::sync::OnceLock<fn(&str)> = std::sync::OnceLock::new();
static NOW: AtomicI32 = AtomicI32::new(-1);
static FROM: AtomicI32 = AtomicI32::new(0);
static SPAN: AtomicI32 = AtomicI32::new(0);

/// In thousandths; -1 when no opening is being dealt.
pub fn now() -> i32 { NOW.load(Relaxed) }

/// While it lives an opening is being dealt.
pub struct Dealing(());
impl Dealing {
    pub fn start() -> Dealing { SPAN.store(0, Relaxed); FROM.store(0, Relaxed); NOW.store(0, Relaxed); Dealing(()) }
    /// `name` begins, so all before it is done.
    pub fn step(&self, name: &str) {
        if let Some(f) = TOLD.get() { f(name); }
        let from = FROM.load(Relaxed) + SPAN.load(Relaxed);
        FROM.store(from, Relaxed);
        SPAN.store(SHARES.iter().find(|s| s.0 == name).map_or(0, |s| s.1), Relaxed);
        NOW.store(from, Relaxed);
    }
}
impl Drop for Dealing { fn drop(&mut self) { NOW.store(-1, Relaxed); } }

/// `done` of the `of` months the step now running plays are played.
pub fn months(done: i32, of: i32) {
    if now() >= 0 { NOW.store(FROM.load(Relaxed) + SPAN.load(Relaxed) * done / of, Relaxed); }
}

#[cfg(test)]
mod tests {
    #[test]
    fn an_opening_is_told_from_nothing_to_all_of_it() {
        assert_eq!(super::SHARES.iter().map(|s| s.1).sum::<i32>(), 1000);
        let d = super::Dealing::start();
        d.step("migrateHolderIds");
        assert_eq!(super::now(), 0);
        d.step("syncStreetRolls");
        super::months(72, 144);
        assert_eq!(super::now(), 240);
        d.step("growOpeningHouseholds");
        assert_eq!(super::now(), 480);
        for name in ["seedOpeningPipeline", "markOpeningBooks", "openingFirmReviews", "refreshListingsOpening", "end"] { d.step(name); }
        assert_eq!(super::now(), 1000);
        drop(d);
        super::months(1, 2);
        assert_eq!(super::now(), -1);
    }
}
