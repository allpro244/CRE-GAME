//! THE CONSTRUCTION DESKS' QUOTES (dev.ts `constructionQuotes`, proforma.ts
//! `deskQuote`, `constructionLtc`, `constructionRatePct`, `reserveFor`;
//! RUST_PORT_PLAN.md phase 3 item 5). Read by the player's jobs (a seized
//! lender's replacement, `tickRepudiation`), the build desk and the plans.
use crate::jsnum::{fixed, max, min};
use crate::state::types::*;
use crate::state::JsNum;
use super::tables as T;

/// proforma.ts constructionDesks: (name, spread, points, scale, cap, holdShare).
pub const DESKS: [(&str, f64, f64, f64, f64, Option<f64>); 4] = [
    ("First Harbor Bank", 2.15, 0.008, 0.92, 0.65, Some(0.064)),
    ("Alden Savings & Trust", 2.4, 0.010, 1.0, 0.70, None),
    ("Tidewater Community Bank", 2.05, 0.009, 1.0, 0.75, Some(0.20)),
    ("Cordage Debt Partners", 4.00, 0.020, 1.05, 0.75, None),
];

/// What a desk quotes a job (ConstructionQuote).
#[derive(Clone, Debug)]
pub struct Quote { pub lender: &'static str, pub rate_pct: f64, pub ltc_max: f64, pub points: f64, pub open: bool, pub why: Option<String>,
    /// the lender's own money left is what holds the loan down
    pub short: bool }

/// proforma.ts specShare.
pub fn spec_share(mix: &crate::state::JsMap<JsNum>) -> f64 {
    let g = |k: &str| mix.get(k).map_or(0.0, |v| v.0);
    g("office") + g("retail") + g("industrial")
}
/// proforma.ts constructionLtc.
pub fn construction_ltc(mix: &crate::state::JsMap<JsNum>, credit_idx: f64, appetite: f64) -> f64 {
    let spec = spec_share(mix);
    let base = 0.70 * spec + 0.70 * (1.0 - spec);
    let app = 0.5 + 0.5 * appetite;
    max(0.0, min(0.80, base * 1.0 * app * credit_idx))
}
/// proforma.ts reserveFor: the interest reserve a commitment needs over its months.
pub fn reserve_for(commitment: f64, rate_pct: f64, months: f64) -> f64 { commitment * 0.58 * (rate_pct / 100.0) * (months / 12.0) * 1.16 }
/// proforma.ts constructionRatePct(e, desk, rel) on the construction class.
pub fn construction_rate_pct(e: &Econ, name: &str, rel: f64) -> f64 {
    let d = DESKS.iter().find(|d| d.0 == name).or_else(|| DESKS.iter().find(|d| d.0 == T::CONSTRUCTION_LENDER)).unwrap();
    let spread = match e.deskPx.as_ref().and_then(|x| x.get(d.0)) { Some(px) => super::pricing::live_spread(px, "construction", None), None => d.1 };
    super::pricing::bank_rate_pct(e.indexRate.0, spread, 0.0, rel, 0.0)
}

/// What each construction lender has left to commit to a new job: its capital at its target, less its loans and half of
/// what it has promised and not yet paid out. (Half is how bank rules count a promise longer than a year, 12 CFR
/// 217.33(b); the debt fund is held to the same. A stalled job, or one whose lender walked away, draws nothing more.)
/// `but` is a job not to count: the one being asked about.
fn left_to_commit(s: &GameState, but: Option<&str>) -> [f64; DESKS.len()] {
    let mut promised = [0.0; DESKS.len()];
    let mut add = |lender: Option<&str>, undrawn: f64| {
        let name = lender.filter(|l| !l.is_empty()).unwrap_or(T::CONSTRUCTION_LENDER);
        if let Some(i) = DESKS.iter().position(|d| d.0 == name) { promised[i] += max(0.0, undrawn); }
    };
    for (_, d) in s.developments.0.iter().filter(|(b, d)| d.repudiatedM.is_none() && but != Some(b)) { add(d.lender.as_deref(), d.commitment.0 - d.drawn.0); }
    for j in s.cityJobs.iter().flatten().filter(|j| j.commitment.is_some() && j.orphaned != Some(true) && j.repudiatedM.is_none() && but != Some(j.bbl.as_str())) { add(j.lender.as_deref(), j.commitment.map_or(0.0, |v| v.0) - j.debt.map_or(0.0, |v| v.0)); }
    std::array::from_fn(|i| s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == DESKS[i].0).filter(|_| s.month.0 > 0.0)
        .map_or(f64::INFINITY, |l| max(0.0, l.capital.0 / max(0.01, super::rivaldebt::target_capital(&l.name)) - l.book.0 - T::PROMISE_WEIGHT * promised[i])))
}
/// The most of a job's whole cost (its land with it) this lender has the money to lend.
pub fn ltc_left(s: &GameState, lender: &str, bbl: &str, project_cost: f64) -> f64 {
    let left = left_to_commit(s, Some(bbl));
    DESKS.iter().position(|d| d.0 == lender).map_or(1.0, |i| if project_cost > 0.0 { left[i] / (project_cost * 1.12) } else { 0.0 })
}
/// The lender of a job with none named: the town's construction lender, unless it is short of money for it and another
/// would lend more.
pub fn pick_quote(qs: &[Quote]) -> &Quote {
    let home = qs.iter().find(|q| q.lender == T::CONSTRUCTION_LENDER).unwrap();
    if !home.short { return home; }
    qs.iter().filter(|q| q.open).fold(home, |a, q| if q.ltc_max > if a.open { a.ltc_max } else { 0.0 } { q } else { a })
}

/// dev.ts constructionQuotes: every desk's quote on a job of this mix and cost, with why a desk is shut.
pub fn construction_quotes(s: &GameState, mix: &crate::state::JsMap<JsNum>, cost_total: f64) -> Vec<Quote> {
    let rel = { let v = super::bidder::record_spread(s, s.creditRec.as_ref()); if v == 0.0 { 0.0 } else { -v } };
    let left = left_to_commit(s, None);
    DESKS.iter().zip(left).map(|(d, left)| {
        let app = super::lenders::lender_appetite(s, d.0);
        let bank = s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == d.0);
        let max_commit = match (d.5, bank) { (Some(h), Some(b)) => Some(b.book.0 * h), _ => None };
        let mc = max_commit.filter(|m| *m != 0.0 && !m.is_nan());
        // deskQuote
        let base = construction_ltc(mix, s.econ.creditIdx.0, app);
        let uncapped = min(d.4, base * d.3);
        let ltc = match mc { Some(m) if cost_total > 0.0 => min(uncapped, m / (cost_total * 1.1)), _ => uncapped };
        let short = cost_total > 0.0 && left / (cost_total * 1.12) < ltc;
        let ltc = if short { left / (cost_total * 1.12) } else { ltc };
        let rate = construction_rate_pct(&s.econ, d.0, rel);
        let open = app >= 0.12 && ltc > 0.02;
        let held = mc.is_some() && !short && ltc < uncapped - 0.005;
        let ltc_max = fixed(max(0.0, ltc), 3);
        let why = if bank.is_some_and(|b| b.failedM.is_some()) { Some(format!("{} has failed.", d.0)) }
            else if app < 0.12 { Some(format!("{} has stopped new lending.", d.0)) }
            // the bank's own limit first: a small bank's limit, not the market, is what a big job runs into
            else if held && uncapped > 0.02 { Some(format!("{} lends {} at most.", d.0, super::demand::money(mc.unwrap()))) }
            else if short && uncapped > 0.02 { Some(format!("{} has {} left to lend on new construction.", d.0, super::demand::money(left))) }
            else if ltc_max <= 0.02 { Some(format!("{} is not lending on buildings with no tenants signed right now.", d.0)) }
            else { None };
        Quote { lender: d.0, rate_pct: rate, ltc_max, points: d.2, open, why, short }
    }).collect()
}
