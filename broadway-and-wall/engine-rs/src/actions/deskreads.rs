//! READS FROM THE SALE DESK AND THE MONTH BAR (actions.ts, sim.ts): what a quiet listing pays its broker
//! (quietFeeRate) and what a sale pays (saleFeeRate), the chance an owner who named a number takes your counter
//! (counterTakeOdds), whether opportunities stop the clock (opportunitiesStop), the month's cash on the Advance toast
//! (monthCashBit), the book's own health beside the city's phase (firmBookStress), and the 1031 a sale opens
//! (saleExchangeLadder). Each runs the Rust port on the
//! state as handed, leaves it untouched, and answers the function's return value (`ret`). Proved by
//! test/rs-action/deskreads.mjs (`read: true`).
use serde_json::{json, Value};
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::month::sale;
use super::{arg, num, text, Outcome};

fn ans(v: Value) -> Outcome { Outcome { ret: Some(v), ..Default::default() } }
fn n(x: f64) -> Value { serde_json::to_value(x).unwrap_or(Value::Null) }
fn n2s(x: f64) -> String { crate::fmt::number_to_string(x) }

/// actions.ts counterTakeOdds(_s, _adjacency, _bbl, a, px): an owner's ask (and whether it named it) and your counter.
fn counter_take_odds(a: &Value, px: f64) -> f64 {
    let ask = a.get("ask").and_then(Value::as_f64).unwrap_or(0.0);
    if !(ask != 0.0 && !ask.is_nan()) { return 0.0; }
    if px >= ask { return 1.0; }
    let room = crate::month::tables::OWNER_ROOM;
    // the room that puts the floor at px
    let need = ask / max(1.0, px) - 1.0;
    if a.get("named").and_then(Value::as_bool).unwrap_or(false) { return if need <= room + 1e-9 { 1.0 } else { 0.0 }; }
    max(0.0, min(1.0, (2.0 * room - need) / room))
}

/// sim.ts monthCashBit(dCash): the month's cash movement on the Advance toast, at the screen's grain.
fn month_cash_bit(d: f64) -> String {
    if !d.is_finite() { return String::new(); }
    let abs_m = d.abs() / 1e6;
    if abs_m < 0.01 { return String::new(); }
    let amt = if abs_m < 1.0 { format!("${}K", n2s(round(d.abs() / 1000.0))) } else { format!("${}M", crate::fmt::to_fixed(abs_m, 2)) };
    if d > 0.0 { format!(" · +{amt}") } else { format!(" · −{amt}") }
}

/// sim.ts firmBookStress(s): the firm's own book, beside the city's phase (`{ label, bad, title }`).
fn firm_book_stress(s: &GameState) -> Value {
    let phase = s.econ.phase.as_str();
    let out = |label: String, bad: bool, title: String| json!({ "label": label, "bad": bad, "title": title });
    let workouts = s.workouts.as_ref().map_or(0, |w| w.len());
    let ins = s.insolventMs.0;
    if ins > 0.0 { return out("insolvent".into(), true, format!("Insolvency month {} of 6 — the city cycle is still {phase}; your book is not.", n2s(ins))); }
    if workouts > 0 {
        let w = workouts as f64;
        return out(if workouts == 1 { "workout".into() } else { format!("{} workouts", n2s(w)) }, true,
            format!("{} deed{} in workout. City phase: {phase}.", n2s(w), if workouts == 1 { "" } else { "s" }));
    }
    let over = s.locOverMs.map_or(0.0, |v| v.0);
    if over >= 3.0 { return out("over line".into(), true, format!("Credit line over-advanced {} months; default risk. City phase: {phase}.", n2s(over))); }
    if over > 0.0 { return out("watch".into(), true, format!("Credit line over-advanced. Pay it down before it becomes a default. City phase: {phase}.")); }
    if s.cash.0 < 0.0 { return out("short".into(), true, format!("Cash is negative — the insolvency clock starts if the line cannot cover it. City phase: {phase}.")); }
    // the sponsor's own debt service: a fund deed's is the vehicle's (vehicles.ts purseOf)
    let mut debt = 0.0;
    for (_, h) in s.holdings.0.iter() {
        if sale::purse_is_fund(s, h) { continue; }
        debt = debt + h.loan.val().map_or(0.0, |l| l.monthlyPmt.0) + h.mezz.as_ref().and_then(|m| m.val()).map_or(0.0, |l| l.monthlyPmt.0);
    }
    let debt = debt + s.facility.as_ref().map_or(0.0, |f| f.monthlyPmt.0) + (s.loc.balance.0 * (s.econ.indexRate.0 + 4.0)) / 100.0 / 12.0;
    if debt > 0.0 && s.cash.0 < debt * 3.0 { return out("thin cash".into(), true, format!("Cash covers less than three months of debt service. City phase: {phase}.")); }
    out("steady".into(), false, format!("All loans current. City cycle: {phase} (market, not your firm)."))
}

/// actions.ts saleExchangeLadder(s, parcels, h, price): the 1031 a sale at `price` opens, as the screen's ladder: the
/// replacement it needs, the gain and tax it defers, the window, and what each purchase leaves due (§1031(b): the
/// shortfall is taxed first). None where the sale does not close into an exchange or there is nothing to defer.
fn sale_exchange_ladder(s: &mut GameState, h: &Holding, price: f64) -> Value {
    let tax = crate::month::lots::with_parcels(|p| {
        let mut snap = crate::month::lots::TownSnap::new(s, p);
        let mut dv = crate::month::streetmonth::DeskViews::new(p);
        sale::sale_proceeds_to_seller(s, &mut dv, p, &mut snap, h, price).tax
    });
    if !sale::sale_closes_into_exchange(s, h, tax) { return Value::Null; }
    let (pp, g) = (sale::exchange_min_price(s, h, price), max(0.0, sale::sale_gains(s, h, price).0));
    if !(g > 0.0) || !(pp > 0.0) { return Value::Null; }
    let due = |q: f64| round(tax * min(g, max(0.0, pp - q)) / g);
    let floor = max(0.0, pp - g);
    // [...new Set([0, floor, mid, P].map(round))].sort((a, b) => a - b)
    let mut buys: Vec<f64> = Vec::new();
    for x in [0.0, floor, round(floor + (pp - floor) / 2.0), pp].map(round) { if !buys.iter().any(|&y| y == x || (x.is_nan() && y.is_nan())) { buys.push(x); } }
    crate::month::firmops::js_sort_by(&mut buys, |a, b| a - b);
    json!({
        "minPrice": n(pp), "gain": n(g), "tax": n(tax), "byM": n(s.month.0 + crate::month::tables::EXCHANGE_WINDOW_M),
        "rows": buys.iter().map(|&b| json!({ "buy": n(b), "due": n(due(b)), "deferred": n(tax - due(b)) })).collect::<Vec<_>>(),
    })
}

/// The reads this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    Some(match name {
        // (s)
        "quietFeeRate" => ans(n(sale::quiet_fee_rate(s))),
        // (h, s?): the holding by its bbl, the state passed or not
        "saleFeeRate" => {
            let Some(h) = s.holdings.get(&text(args, 0)) else { return Some(ans(Value::Null)) };
            ans(n(if arg(args, 1).as_bool().unwrap_or(false) { sale::sale_fee_rate(h, s) } else if h.sale.as_ref().and_then(|x| x.mode).is_some_and(|m| m.as_str() == "marketed") { 0.025 } else { crate::month::tables::SALE_BROKERAGE }))
        }
        // (s, adjacency, bbl, a, px): the approach passed whole
        "counterTakeOdds" => ans(n(counter_take_odds(arg(args, 1), num(args, 2)))),
        // (s)
        "opportunitiesStop" => ans(Value::Bool(s.clockStops.is_some_and(|c| matches!(c.as_str(), "everything" | "opportunities")))),
        // (dCash)
        "monthCashBit" => ans(Value::String(month_cash_bit(num(args, 0)))),
        // (s)
        "firmBookStress" => ans(firm_book_stress(s)),
        // (s, parcels, h, price): the holding by its bbl
        "saleExchangeLadder" => {
            let Some(h) = s.holdings.get(&text(args, 0)).cloned() else { return Some(ans(Value::Null)) };
            ans(sale_exchange_ladder(s, &h, num(args, 1)))
        }
        _ => return None,
    })
}
