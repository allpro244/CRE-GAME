//! WHICH DEALS A FIRM GIVES ITS PEOPLE'S TIME TO (FIRM_CHARACTER_PLAN.md). A deal takes the same weeks of a professional's
//! work whatever its size (tables.rs CLOSES_PER_PRO), so a firm puts its few people on the deals that would earn it the most
//! dollars, not the best percentage: a tenth under its worth is $60,000 on a small building and $1,000,000 on a large one. One
//! that lined them up by yield worked through the small ones however large it grew. Every firm ranks this way, and a small
//! one's best deal is still a small one, since it looks only at what it can pay for.
//!
//! The first look is on the back of an envelope, from what any buyer can read of a building on the market: its income, the
//! empty space in it, its upkeep and taxes, at the firm's own rate and less what its own people cost it (staff.rs). The full
//! plan (firmplans.rs) is worked out only for the deals this lets through.
use crate::jsnum::max;
use crate::fmath::exp;
use crate::state::types::{GameState, ParcelRecord, Rival};
use super::dealview::{self, DealView};
use super::{closingcost, firmplans, mind, room, staff, value};
use super::tables as T;

/// What a firm reckons a deal by before it works out a plan.
pub struct Napkin { capital: &'static str, grade: Option<f64>, rate: f64, g: f64, staff_yr: f64, bill: f64, lev: room::Borrows, money: f64 }
impl Napkin {
    /// `money`: what the firm can put into a deal today (room.rs deployable).
    pub fn of(s: &GameState, r: &Rival, money: f64) -> Napkin {
        let m = mind::mind_of(s, r);
        Napkin { capital: m.capital.as_str(), grade: m.r#box.grade.map(|v| v.0), rate: firmplans::asset_rate(s, r, &m), g: dealview::underwritten_growth_pct(&s.econ) / 100.0,
            staff_yr: staff::one_building_yr(s, r, false), bill: closingcost::bill(s) + staff::next_closing(s, r), lev: room::borrows(s, r), money }
    }
    /// Whether it could close at this price.
    pub fn can(&self, s: &GameState, price: f64) -> bool { room::equity_on(s, price, self.lev.on_new(price), f64::INFINITY) <= self.money }
    /// What the building comes to: its settled income after upkeep at the firm's rate less growth, property tax on the price
    /// beside it (firmplans.rs Terminal::Keep), less what is lost until the space is let and the leases roll, and the ground's
    /// part where it stands on somebody else's.
    pub fn worth(&self, v: &DealView) -> f64 { self.worth_with(v, v.stab_pre, 0.0, v.short_a) }
    /// worth, settled at another income after a bill of works, and so many points short of Class A then.
    pub fn worth_with(&self, v: &DealView, stab: f64, works: f64, short_a: f64) -> f64 {
        let rate = self.rate + firmplans::off_grade(self.capital, self.grade, v.k, short_a);
        let cap = max(0.01, rate - self.g + v.tau + (v.prod + v.loc_prem) / 100.0);
        let empty = v.vac_gap.unwrap_or(0.0);
        let wait = empty * v.to_let_y.unwrap_or(0.0) + (v.stab_pre - v.noi_pre - empty) / (T::GAP_CLOSE_YR + rate);
        (stab - v.lease_cap - v.cx - self.staff_yr) / cap - wait - works - self.bill - v.ground.pv
    }
}

/// What a look at a deal is worth in dollars, where the buyer reckons it at `worth` and the seller asks `ask`: the gain it can
/// expect, its own first read being off by as much as an appraisal is (VALUATION_SD). A deal a little over its price still has
/// a chance; a large one's chance is worth more than a small one's.
pub fn gain(worth: f64, ask: f64) -> f64 {
    if !(ask > 0.0) || !worth.is_finite() { return 0.0; }
    let m = (worth - ask) / ask;
    let z = m / T::VALUATION_SD;
    ask * max(0.0, m * super::draws::phi(z) + T::VALUATION_SD * exp(-0.5 * z * z) / (2.0 * std::f64::consts::PI).sqrt())
}

/// What a lot comes to for whoever builds or banks: today's builder's price for it, or the appraisal where that is more.
pub fn lot_worth(lp: &value::LandPx, rec: &ParcelRecord) -> f64 { max(lp.builder(rec), lp.value(rec)) }
