//! WHAT RUNNING ITS OWN BUILDINGS COSTS AN OWNER (FIRM_CHARACTER_PLAN.md step 2). Every building pays the market's
//! management fee (tables.rs MGMT_FEE), which is what an appraiser, a lender and any other buyer read. An owner with many
//! feet in one district runs them for less than that, and keeps the difference: its overhead is lower by it. One rule for
//! your firm (monthclose.rs firm_overhead_monthly) and for every competitor (firmbills.rs office_cost_monthly), and a
//! competitor pays more for a building where it already runs others (firmplans.rs `own`).
use crate::jsnum::max;
use crate::state::types::{ParcelRecord, Rival};
use crate::state::{JsMap, JsNum};

/// How much less a foot costs to manage as the feet under one management grow: (rentable feet, share of the cost of a
/// small one). [S: J. Goodman, "Determinants of Operating Costs of Multifamily Rental Housing", Harvard JCHS W04-7, 2004,
/// exhibit 8: 1,950 and 2,129 US apartment properties, with rent, age and city held equal.] Against properties under 200
/// flats, management fees and administrative costs a flat were lower by (log points) 4.0 and 24.6 at 200 to 299 flats, 4.6
/// and 27.8 at 300 to 399, 6.9 and 41.4 at 400 to 499, 4.3 and 44.2 at 500 to 699, and 5.9 and 54.3 at 700 or more. The two
/// are one job, done in the building or bought in, so they are added at their weights in the National Apartment
/// Association's survey, $395 and $272 a flat a year, and the two middle sizes, level but for noise, are taken together.
/// A flat is its 931 rentable feet; the 4% fee here stands for both lines (2.8% and 1.9% of rents there).
/// https://www.jchs.harvard.edu/sites/default/files/media/imp/w04-7.pdf
/// https://naahq.org/sites/default/files/naa-documents/about-membership/ies_executive_summary_2017.pdf
/// JUDGEMENT: the study is of flats on one site. A district's buildings are taken to share an office the same way, and shops,
/// offices and sheds to follow flats. Its on-site staff, 6% to 15% cheaper too, is left out: that is one building's staff.
/// The fall is drawn between the middles of the sizes, from 100 flats, the middle of the smallest.
const COST: [(f64, f64); 5] = [(93_100.0, 1.0), (232_750.0, 0.888), (325_850.0, 0.874), (488_775.0, 0.826), (651_700.0, 0.795)];

/// The share of the market's fee an owner keeps on buildings it runs in a district of this many rentable feet.
pub fn kept(sf: f64) -> f64 {
    /*TRIAL*/ thread_local!(static OFF: bool = super::syndicators::off("mgmt")); if OFF.with(|x| *x) { return 0.0; }
    if sf <= COST[0].0 { return 0.0; }
    for w in COST.windows(2) {
        let ((a, ca), (b, cb)) = (w[0], w[1]);
        if sf <= b { return 1.0 - (ca + (cb - ca) * (sf - a) / (b - a)); }
    }
    1.0 - COST[COST.len() - 1].1
}

/// What an owner runs, by district: rentable feet, and the market's management fee on them, $ a year.
pub type Run = JsMap<(JsNum, JsNum)>;
pub fn note(run: &mut Run, district: &str, sf: f64, fee: f64) {
    let (f, m) = run.get(district).map_or((0.0, 0.0), |x| (x.0 .0, x.1 .0));
    run.set(district, (JsNum(f + sf), JsNum(m + max(0.0, fee))));
}
/// What the owner keeps of the fees its buildings pay, $ a year.
pub fn kept_yr(run: Option<&Run>) -> f64 { run.map_or(0.0, |r| r.0.iter().fold(0.0, |a, (_, x)| a + x.1 .0 * kept(x.0 .0))) }
/// What one building adds to that: its own fee's share, and the others' in its district now that there is more to run. For a
/// building the owner has (`owned`), what it would lose without it.
pub fn adds_yr(run: Option<&Run>, rec: &ParcelRecord, fee: f64, owned: bool) -> f64 {
    let sf = super::lots::rentable_sf(rec);
    let (f, m) = run.and_then(|r| r.get(&rec.district)).map_or((0.0, 0.0), |x| (x.0 .0, x.1 .0));
    let (f, m) = if owned { (max(0.0, f - sf), max(0.0, m - fee)) } else { (f, m) };
    (m + max(0.0, fee)) * kept(f + sf) - m * kept(f)
}
/// A competitor's: as its book was last marked.
pub fn firm_kept_yr(r: &Rival) -> f64 { kept_yr(r.run.as_ref()) }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn the_fall_is_goodmans() {
        assert_eq!(kept(20_000.0), 0.0);
        assert!((kept(232_750.0) - 0.112).abs() < 1e-9 && (kept(5e6) - 0.205).abs() < 1e-9);
        let xs: Vec<f64> = (0..200).map(|i| kept(i as f64 * 5_000.0)).collect();
        assert!(xs.windows(2).all(|w| w[0] <= w[1]));
        // published figures, put together again
        let at = |f: f64, a: f64| (395.0 * (f / 100.0f64).exp() + 272.0 * (a / 100.0f64).exp()) / 667.0;
        for (i, want) in [(1, at(-4.0, -24.6)), (2, at(-4.6, -27.8)), (3, (at(-6.9, -41.4) + at(-4.3, -44.2)) / 2.0), (4, at(-5.9, -54.3))] { assert!((COST[i].1 - want).abs() < 0.001, "{i}: {want}"); }
    }
}
