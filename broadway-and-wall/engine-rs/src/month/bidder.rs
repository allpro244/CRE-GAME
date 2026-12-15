//! A firm as a bidder (propmarket.ts bidderOf): its read of the trend
//! (extrapolation), its leasing edge, the loan it puts on a deal (dealLtvCap),
//! the premium its money asks less what an LP review about to end its
//! investment period takes off it (deployDiscountPp, deployRamp), and what
//! its credit record does to its coupon (recordSpreadOf, debt.ts
//! recordSpread with bookLgd).
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::{CreditRecord, GameState, Rival};
use super::dealview::Bidder;
use super::mind;
use super::tables as T;

/// fundVintageM
pub fn fund_vintage_m(s: &GameState, r: &Rival) -> f64 {
    [r.fundM.map_or(f64::NAN, |x| x.0), r.bornM.0, r.mind.as_ref().map_or(f64::NAN, |m| m.foundedM.0), s.month.0].into_iter().find(|x| !x.is_nan()).unwrap_or(f64::NAN)
}
/// horizonOf(s, r).investEndM, None for money with no end
pub fn invest_end_m(s: &GameState, r: &Rival) -> Option<f64> {
    let capital = match &r.mind { Some(m) => serde_json::to_value(m.capital).unwrap().as_str().unwrap().to_string(), None => mind::source_of(r) };
    let life = T::get(T::CAPITAL_LIFE, &capital).unwrap();
    if life.is_empty() { return None; }
    Some(fund_vintage_m(s, r) + round(12.0 * life[0]))
}
/// rivalPeriodOpen: a fund still inside its investment period.
pub fn period_open(s: &GameState, r: &Rival) -> bool {
    if r.uncalled.is_none() || r.fundEndM.is_some() { return false; }
    s.month.0 < invest_end_m(s, r).unwrap_or_else(|| fund_vintage_m(s, r) + T::FUND_INVEST_M)
}
/// rivalPeriodEndM: a closed-end fund's investment period's end, while it is open.
pub fn period_end_m(s: &GameState, r: &Rival) -> Option<f64> {
    if !period_open(s, r) { return None; }
    invest_end_m(s, r)
}
/// fund.ts deploymentPace: (behindM, nextReviewM)
pub(crate) fn deployment_pace(raised: f64, end: f64, size: f64, deployed: f64, month: f64) -> (f64, f64) {
    let elapsed = month - raised;
    let period = max(1.0, end - raised);
    (elapsed - period * deployed / max(1.0, size), raised + T::FUND_LP_REVIEW_M * ((max(0.0, elapsed) / T::FUND_LP_REVIEW_M).floor() + 1.0))
}
pub fn lp_would_end_pace(raised: f64, end: f64, size: f64, deployed: f64, month: f64) -> bool {
    if month >= end { return false; }
    deployment_pace(raised, end, size, deployed, month).0 >= T::FUND_LP_REVIEW_M
}
/// deployRamp: how close the review that would end the period is, 0..1.
pub fn deploy_ramp(s: &GameState, r: &Rival) -> f64 {
    let Some(end) = period_end_m(s, r) else { return 0.0 };
    let (Some(dep), size) = (r.fundDeployed.map(|v| v.0), r.fundSize.map_or(0.0, |v| v.0)) else { return 0.0 };
    if !(size > 0.0) { return 0.0; }
    let f0 = fund_vintage_m(s, r);
    let (_, next) = deployment_pace(f0, end, size, dep, s.month.0);
    if !lp_would_end_pace(f0, end, size, dep, next) { return 0.0; }
    max(0.0, 1.0 - (next - s.month.0) / T::FUND_LP_REVIEW_M)
}
/// debt.ts bookLgd
fn book_lgd(s: &GameState) -> f64 {
    let Some(b) = s.creditBook.as_ref() else { return T::LGD_PRIOR };
    if !(b.resolved.0 > 0.0) || !(b.ead.0 > 0.0) { return T::LGD_PRIOR; }
    let avg = b.ead.0 / b.resolved.0;
    (b.loss.0 + T::CREDIT_PSEUDO * T::LGD_PRIOR * avg) / (b.ead.0 + T::CREDIT_PSEUDO * avg)
}
/// debt.ts recordSpread: the record's price, points a year.
pub fn record_spread(s: &GameState, rec: Option<&CreditRecord>) -> f64 {
    let (Some(rec), Some(b)) = (rec, s.creditBook.as_ref()) else { return 0.0 };
    if !(rec.loans.0 > 0.0) || !(b.loans.0 > 0.0) { return 0.0; }
    let pd_bar = b.defaults.0 / b.loans.0;
    let pd = (rec.defaults.0 + T::CREDIT_PSEUDO * pd_bar) / (rec.loans.0 + T::CREDIT_PSEUDO);
    let t = b.termM.0 / b.loans.0 / 12.0;
    fixed(100.0 * (pd - pd_bar) * book_lgd(s) / max(1.0 / 12.0, t), 4)
}
/// bidderOf
pub fn bidder_of(s: &GameState, r: &Rival) -> Bidder {
    let m = mind::mind_of(s, r);
    let built = serde_json::to_value(m.build).unwrap();
    Bidder {
        lean: m.outlook.extrapolation.0,
        lease: 1.0 / max(0.25, m.edge.leaseMonths.0),
        ltv_cap: max(0.0, min(m.ltvTarget.0, m.ltvMax.0)),
        eq_prem: m.premiumPp.0 - 100.0 * T::FUND_MGMT_FEE * deploy_ramp(s, r),
        file_spread: record_spread(s, r.creditRec.as_ref()),
        builds: built.as_str() != Some("none"),
    }
}
