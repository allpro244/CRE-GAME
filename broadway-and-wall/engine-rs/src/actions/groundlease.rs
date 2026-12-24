//! The player's ground leases (actions.ts): a lot offered for a ground lease (`offerGroundLease`), and what the
//! interface reads about one — the quote a ground tenant would sign (`groundLeaseQuote`), its cash flow
//! (`groundLeaseExpenseBreakdown`), whether the improvements revert free (`groundLeaseFreeReversion`). Each as
//! TypeScript does it; the reads answer a value and leave the state as it was.
use serde_json::{json, Value};
use crate::jsnum::{max, round};
use crate::state::types::*;
use crate::state::JsMap;
use crate::month::tables as T;
use crate::month::{groundlease, lots};
use super::{arg, num, text, Consent, Outcome};

fn ans(v: Value) -> Outcome { Outcome { ret: Some(v), ..Outcome::default() } }
fn msg(m: impl Into<String>) -> Outcome { Outcome { msg: Some(m.into()), ..Outcome::default() } }
fn n(x: f64) -> String { crate::fmt::number_to_string(x) }

/// actions.ts groundLeaseExpenseBreakdown: a ground lease's rent is net; the tenant carries everything else.
fn expense_breakdown(rent_yr: f64) -> Value {
    let r = max(0.0, round(rent_yr));
    json!({ "grossRentYr": r, "propertyTaxYr": 0, "insuranceYr": 0, "operatingYr": 0, "tiAtSigning": 0, "brokerageAtSigning": 0, "legalAtSigning": 0, "netRentYr": r })
}

/// actions.ts GROUND_REVIEW_LABEL.
fn review_label(r: &str) -> &'static str { match r { "fixed" => "Fixed increases", "cpi" => "CPI increases", "fmv" => "Market resets", _ => "undefined" } }

/// actions.ts groundLeaseQuote: what a ground tenant would sign for this lot, for this term and review, or null.
fn quote(s: &GameState, p: &JsMap<ParcelRecord>, bbl: &str, years: f64, review: &str) -> Value {
    let mut snap = lots::TownSnap::new(s, p);
    let Some(q) = groundlease::ground_lease_quote(s, p, &mut snap, bbl, years, review) else { return Value::Null };
    let pad = years < T::GROUND_TOWER_TERM_MIN;
    let tower = n(T::GROUND_TOWER_TERM_MIN);
    let cap: f64 = crate::fmt::to_fixed(q.cap_pct, 2).parse().unwrap_or(f64::NAN);
    json!({
        "land": q.land, "rentYr": q.rent_yr, "capPct": cap, "years": years, "review": review,
        "stepPct": q.step_pct, "stepEveryM": q.step_every_m, "takeMult": q.take_mult, "fmvCapPct": q.fmv_cap_pct,
        "padOnly": pad, "cashFlow": expense_breakdown(q.rent_yr),
        "reviewNote": match review {
            "fixed" => format!("+{}% every 10 yr. Preferred by lenders", n(q.step_pct)),
            "cpi" => "Annual CPI increase, 2% to 4%. Does not follow land value".to_string(),
            _ => "Reset to market value every 20 yr, capped at 3.5% a year".to_string(),
        },
        "termNote": if pad { format!("Under {tower} yr: small buildings only (retail, storage, car dealers), no towers. At expiration you pay for the building or it is removed.") }
            else { format!("{tower} yr or more: towers allowed. The building reverts to you with the land at expiration.") },
    })
}

/// actions.ts offerGroundLease: the lot offered for a ground lease (a listing on the holding, not a deal).
fn offer(s: &mut GameState, bbl: &str, years: f64, review: &str) -> Outcome {
    let Some(h) = s.holdings.get(bbl) else { return Outcome::err("You don't own that.") };
    if let Some(why) = super::consent_for(s, Some(h), Consent::GroundLease) { return Outcome::err(why); }
    if h.groundRentOut.is_some() { return Outcome::err("You ground lease this land and do not own it."); }
    if s.groundLeases.as_ref().is_some_and(|m| m.get(bbl).is_some()) { return Outcome::err("Already ground leased."); }
    if h.groundOffer.is_some() { return Outcome::err("Already offered for ground lease."); }
    if h.btsOffer.is_some() || s.btsProspects.as_ref().is_some_and(|m| m.get(bbl).is_some()) {
        return Outcome::err("Marketed for a build-to-suit. Withdraw that first.");
    }
    if h.sale.is_some() { return Outcome::err("Listed for sale. Withdraw the listing first."); }
    if let Some(why) = super::portfolio::package_bar(s, bbl) { return Outcome::err(why); }
    if s.developments.get(bbl).is_some() { return Outcome::err("Construction is already under way."); }
    if s.merged.as_ref().is_some_and(|m| m.get(bbl).is_some()) { return Outcome::err("That lot is part of an assemblage. Ground-lease the whole site."); }
    let loan = h.loan.val().map(|l| l.balance.0);
    let mezz = h.mezz.as_ref().and_then(|m| m.val()).map(|m| m.balance.0);
    if loan.is_some() || mezz.unwrap_or(0.0) > 0.0 {
        let bal = round(loan.unwrap_or(0.0) + mezz.unwrap_or(0.0));
        return Outcome::err(format!("Pay off the mortgage first, ${} owed. No lender allows a ground lease on mortgaged land.", crate::fmt::to_locale_string(bal)));
    }
    if s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| b == bbl)) {
        return Outcome::err("Release this lot from the portfolio facility first. The facility does not lend on ground-leased land.");
    }
    let term = round(years);
    if term < T::GROUND_TERM_MIN { return Outcome::err(format!("Ground lease term too short, min {} years.", n(T::GROUND_TERM_MIN))); }
    let q = lots::with_parcels(|p| { let mut snap = lots::TownSnap::new(s, p); groundlease::ground_lease_quote(s, p, &mut snap, bbl, term, review).map(|q| q.rent_yr) });
    if !q.is_some_and(|r| r > 0.0) { return Outcome::err("No ground tenant demand for this site."); }
    let pad = term < T::GROUND_TOWER_TERM_MIN;
    s.holdings.get_mut(bbl).unwrap().groundOffer = Some(HoldingGroundOffer {
        years: crate::state::JsNum(term), sinceM: s.month, review: HoldingGroundOfferReview::from_js(review), takeAcc: None,
    });
    msg(format!("Offered {} {}-year ground lease ({}){}", if (80.0..90.0).contains(&term) { "an" } else { "a" }, n(term), review_label(review),
        if pad { format!(". Under {} yr, small buildings only. At expiration you pay for the building or it is removed.", n(T::GROUND_TOWER_TERM_MIN)) } else { ". Towers allowed. The building reverts to you with the land at expiration.".to_string() }))
}

/// The review asked for, TypeScript's default where none is named.
fn review_arg(a: &[Value], i: usize) -> String { a.get(i).and_then(Value::as_str).unwrap_or("fixed").to_string() }

pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    Some(match name {
        "groundLeaseExpenseBreakdown" => ans(expense_breakdown(num(a, 0))),
        "groundLeaseFreeReversion" => {
            let gl = arg(a, 0);
            let (sm, em) = (gl.get("startM").and_then(Value::as_f64).unwrap_or(f64::NAN), gl.get("endM").and_then(Value::as_f64).unwrap_or(f64::NAN));
            ans(json!((em - sm) / 12.0 + 1e-6 >= T::GROUND_TOWER_TERM_MIN))
        }
        "groundLeaseQuote" => ans(lots::with_parcels(|p| quote(s, p, &text(a, 0), num(a, 1), &review_arg(a, 2)))),
        "offerGroundLease" => offer(s, &text(a, 0), num(a, 1), &review_arg(a, 2)),
        _ => return None,
    })
}
