//! WHAT THE BUTTON WILL DO, ASKED BEFORE IT IS PRESSED. `closingCheck(action, args)` runs the action itself on a copy of the
//! state and says why it would be refused, or the loan it signs: one body for what the page promises and what the closing
//! does, so the two cannot differ. `loanSinceAgreed(bbl, product)` says what has moved a lender's loan since a price was agreed.
use serde_json::{json, Value};
use crate::state::types::GameState;
use super::{jn, text, Outcome};

/// The closings a page may ask about; no other action runs from a read.
const CLOSINGS: [&str; 14] = ["executePurchase", "closeDeal", "buyOffMarket", "refinance", "placeMezz", "startDevelopment", "startAdaptiveReuse", "clearAndDemolish", "clearAndConvert", "assembleLots", "clearAndBuild", "offerGroundLease", "openFacility", "acceptPrivateBorrowQuote"];

fn check(s: &GameState, name: &str, args: &str) -> Value {
    let mut c = s.clone();
    let mut bbl = String::new();
    let second = name.ends_with("Mezz");
    crate::month::credit::loc_memo_clear();
    let out = super::with_raw_args(args, |a| { bbl = super::arg(a, 0).get(0).and_then(Value::as_str).map_or_else(|| text(a, 0), String::from); super::RUNS.iter().find_map(|run| run(name, &mut c, a)) });
    crate::month::credit::loc_memo_clear();
    let Some(o) = out else { return json!({ "err": null }) };
    // (a refusal the action answers in words, an owner who holds out, is no fault of the loan's)
    if let Some(e) = o.err { return json!({ "err": e }); }
    let loan = c.holdings.get(&bbl).and_then(|h| if second { h.mezz.as_ref().and_then(|m| m.val()) } else { h.loan.val() });
    let old = s.holdings.get(&bbl).and_then(|h| h.loan.val());
    let mut v = json!({ "err": null });
    // what it takes from your cash and credit line today (a fund building is paid for by the fund, in more ways than one)
    if s.holdings.get(&bbl).is_some_and(|h| h.fundOwned != Some(true)) { v["spent"] = jn(s.cash.0 - s.loc.balance.0 - c.cash.0 + c.loc.balance.0); }
    if let Some(l) = loan.filter(|l| second || old != Some(*l)) {
        v["principal"] = jn(l.principal.0);
        v["ratePct"] = jn(l.ratePct.0);
        if let Some(pr) = crate::month::quote::product_by_id(&l.product) {
            let kind = crate::month::lots::with_parcels(|p| crate::month::lots::resolve_rec_only(p, s, &bbl)).map(|r| r.class.as_str());
            let over = crate::month::quote::over_usual(s, &pr, l.ratePct.0, l.principal.0, l.origValue.map_or(0.0, |v| v.0), kind);
            v["allInPct"] = jn(crate::month::buy::all_in_of(s, pr.id, l.ratePct.0, &over));
            v["over"] = super::quotes::over_json(s, pr.id, &over);
        }
    }
    // the new loan counts against the credit line's limit the moment it closes
    if c.loc.balance.0 > 0.0 {
        let limit = super::debt::with_town(&mut c, |c, dv, p, snap| crate::month::credit::line_sizing(c, dv, p, snap).limit);
        v["line"] = json!({ "drawn": jn(c.loc.balance.0), "limit": jn(limit) });
    }
    v
}

pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    let ret = |v: Value| Some(Outcome { ret: Some(v), ..Default::default() });
    match name {
        "closingCheck" => {
            let (what, args) = (text(a, 0), text(a, 1));
            if !CLOSINGS.contains(&what.as_str()) { return ret(json!({ "err": null })); }
            ret(check(s, &what, &args))
        }
        "loanSinceAgreed" => {
            let (bbl, product) = (text(a, 0), text(a, 1));
            let said = crate::month::lots::with_parcels(|p| super::on_copy(s, |c| crate::month::buy::loan_since_agreed(c, p, &bbl, &product)));
            ret(said.map_or(Value::Null, Value::String))
        }
        _ => None,
    }
}
