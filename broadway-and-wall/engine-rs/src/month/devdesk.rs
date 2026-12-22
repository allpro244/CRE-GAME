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
pub struct Quote { pub lender: &'static str, pub rate_pct: f64, pub ltc_max: f64, pub points: f64, pub open: bool, pub why: Option<String> }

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

/// dev.ts constructionQuotes: every desk's quote on a job of this mix and cost, with why a desk is shut.
pub fn construction_quotes(s: &GameState, mix: &crate::state::JsMap<JsNum>, cost_total: f64) -> Vec<Quote> {
    let rel = { let v = super::bidder::record_spread(s, s.creditRec.as_ref()); if v == 0.0 { 0.0 } else { -v } };
    DESKS.iter().map(|d| {
        let app = super::lenders::lender_appetite(s, d.0);
        let bank = s.lenders.as_deref().unwrap_or(&[]).iter().find(|l| l.name == d.0);
        let max_commit = match (d.5, bank) { (Some(h), Some(b)) => Some(b.book.0 * h), _ => None };
        let mc = max_commit.filter(|m| *m != 0.0 && !m.is_nan());
        // deskQuote
        let base = construction_ltc(mix, s.econ.creditIdx.0, app);
        let uncapped = min(d.4, base * d.3);
        let ltc = match mc { Some(m) if cost_total > 0.0 => min(uncapped, m / (cost_total * 1.1)), _ => uncapped };
        let rate = construction_rate_pct(&s.econ, d.0, rel);
        let open = app >= 0.12 && ltc > 0.02;
        let held = mc.is_some() && ltc < uncapped - 0.005;
        let ltc_max = fixed(max(0.0, ltc), 3);
        let why = if bank.is_some_and(|b| b.failedM.is_some()) { Some(format!("{} has failed.", d.0)) }
            else if app < 0.12 { Some(format!("{} has stopped new lending.", d.0)) }
            // the bank's own limit first: a small bank's limit, not the market, is what a big job runs into
            else if held && uncapped > 0.02 { Some(format!("{} lends {} at most.", d.0, super::demand::money(mc.unwrap()))) }
            else if ltc_max <= 0.02 { Some(format!("{} is not lending on buildings with no tenants signed right now.", d.0)) }
            else { None };
        Quote { lender: d.0, rate_pct: rate, ltc_max, points: d.2, open, why }
    }).collect()
}
