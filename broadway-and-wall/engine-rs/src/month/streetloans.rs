//! THE PRIVATE OWNERS' MORTGAGES (streetLoans.ts), ported bottom-up
//! (RUST_PORT_PLAN.md phase 3). This file starts with the note a private deed
//! carries on the first day (openingNote), which ownership.ts deedNote reads
//! on a state the street's loans have not been seeded on yet.

use crate::fmath::pow;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use super::holderlife as hl;
use super::{quote, rivaldebt};

/// streetLoans.ts LAND_ADVANCE: the most a lender advances on a vacant lot. [S~ land loans 25-35% LTV, lender term sheets]
const LAND_ADVANCE: f64 = 0.35;

/// streetLoans.ts amortised: what a note of `principal` has come to `k` months into an `n`-month schedule.
pub fn amortised(principal: f64, rate_pct: f64, n: f64, k: f64) -> f64 {
    let i = rate_pct / 100.0 / 12.0;
    if k <= 0.0 { return principal; }
    if i <= 0.0 { return principal * max(0.0, 1.0 - k / n); }
    let g = pow(1.0 + i, n);
    max(0.0, principal * (g - pow(1.0 + i, k)) / (g - 1.0))
}

/// streetLoans.ts buyerAdvance: the leverage a holder buys with (its kind of money's target; a lot at most LAND_ADVANCE).
pub fn buyer_advance(s: &GameState, h: &Holder, dirt: bool) -> f64 {
    if h.kind == SellerKind::Lender { return 0.0; }
    let aim = hl::holder_mind(s, h).ltv_target;
    if dirt { min(aim, LAND_ADVANCE) } else { aim }
}

/// The deed openingNote reads: its value, its NOI, whether it is dirt, its class and condition.
pub struct OpenDeed<'a> { pub bbl: &'a str, pub v: f64, pub noi: f64, pub dirt: bool, pub klass: &'a str, pub condition: Option<&'a str> }

/// streetLoans.ts openingNote: the note a private deed carries on the first day, and how many months into its term it is.
pub fn opening_note(s: &GameState, h: &Holder, d: &OpenDeed) -> Option<(f64, f64)> {
    let aim = buyer_advance(s, h, d.dirt);
    if !(aim > 0.0) || !(d.v > 0.0) { return None; }
    let q = quote::desk_quotes(s, d.v, d.noi, Some(d.klass), None, d.condition).into_iter().next()?;
    let p = quote::product_by_id(q.product);
    let n = max(12.0, p.map_or(25.0, |p| p.amort_years) * 12.0);
    let term_m = max(1.0, q.term_m);
    let age = max(0.0, s.month.0 - hl::holder_basis_month(s, h, d.bbl));
    let into = age % term_m;
    let rolled_at = age - into;
    let first = min(aim * d.v, q.principal);
    let rolled = if rolled_at > 0.0 { amortised(first, q.rate_pct, n, rolled_at) } else { first };
    let mut amount = rolled;
    let take = first - rolled;
    if rolled_at > 0.0 && take > 0.0 && !d.dirt && hl::estate_death_m(s, h).is_none() {
        let spread = d.noi / d.v - q.rate_pct / 100.0;
        let cost = rivaldebt::product_cost(Some(q.product), take, first);
        if spread > 0.0 && spread * take * term_m / 12.0 > cost { amount = first; }
    }
    let amount = round(amount);
    if amount >= 1.0 { Some((amount, into)) } else { None }
}
