//! The player's debt actions (credit.ts, debt.ts, facility.ts, notes.ts, workout.ts, privateCredit.ts).
use serde_json::Value;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::JsNum;
use crate::month::{credit, lots, streetmonth};
use super::{num, Outcome};

fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}

/// The debt actions this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    Some(match name {
        "drawLoc" => lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let mut dv = streetmonth::DeskViews::new(p);
            match credit::draw_loc(s, &mut dv, p, &mut snap, num(args, 0)) { Ok(()) => Outcome::ok(), Err(e) => Outcome::err(e) }
        }),
        "repayLoc" => repay_loc(s, num(args, 0)),
        _ => return None,
    })
}

/// credit.ts repayLoc: the line paid down from cash, never past the balance or the cash on hand.
pub fn repay_loc(s: &mut GameState, amount: f64) -> Outcome {
    if !(s.loc.balance.0 != 0.0 && !s.loc.balance.0.is_nan()) { return Outcome::err("Nothing drawn."); }
    let amt = min(min(round(amount), s.loc.balance.0), max(0.0, s.cash.0));
    if amt <= 0.0 { return Outcome::err("No cash to pay it down with."); }
    s.loc.balance = JsNum(s.loc.balance.0 - amt);
    s.cash = JsNum(s.cash.0 - amt);
    credit::park_cash(s, amt);
    let text = format!("Paid {} down on the line. Balance {}.", credit::loc_money(amt), credit::loc_money(s.loc.balance.0));
    news(s, NewsItemKind::Info, text);
    Outcome::ok()
}
