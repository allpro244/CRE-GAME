//! The player's fund vehicle, as the interface works it (fund.ts): putting a fund on the road (`raiseFund`, with
//! the quote it is refused on, `fundRaiseQuote`), calling LP capital (`callFundCapital`), distributing the
//! vehicle's cash through the waterfall (`distributeFund`), and the fund's share of the next purchase
//! (`fundSplitOf`, read only). The raise's close is the month's (fundraise.rs `tick_fund_raise`).
use serde_json::Value;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::JsNum;
use crate::month::demand::money;
use crate::month::econ::month_label;
use super::{num, Outcome};

/// fund.ts FUND_GP_COINVEST; rivals.ts RAISE_M, SUCCESSOR_DRY_SHARE
const FUND_GP_COINVEST: f64 = 0.03;
const RAISE_M: f64 = 14.0;
const SUCCESSOR_DRY_SHARE: f64 = 0.25;

fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}
fn live_fund(s: &GameState) -> Option<&PlayerFund> { s.fund.as_ref().and_then(|f| f.val()).filter(|f| f.settled != Some(true)) }
/// investors.ts SOURCE_LABEL
fn source_label(id: &str) -> &'static str {
    match id { "ff" => "Friends and family", "local" => "Local private investors", "family" => "Family offices and platforms",
        "endowment" => "Endowments and smaller pensions", "pension" => "Large pensions, insurers and sovereign funds", _ => "" }
}
/// investors.ts raiseLegalCost: fund counsel, the larger of a floor in today's dollars and a point of the target
fn raise_legal_cost(s: &GameState, target: f64) -> f64 {
    let level = s.econ.priceLevel.map_or(1.0, |v| v.0) * s.econ.cpi.map_or(1.0, |v| v.0);
    round(max(25_000.0 * level, 0.01 * target))
}

/// fund.ts successorBar: a live fund holds its successor until it is mostly invested or its period ends.
fn successor_bar(f: &PlayerFund, month: f64) -> Option<String> {
    if f.settled == Some(true) || month > f.investEndM.0 { return None; }
    let fl = |k: &str| f.flows.as_ref().and_then(|m| m.get(k)).map_or(0.0, |v| v.0);
    let deployed = max(0.0, -fl("purchase") - fl("build") + f.deedInvested.map_or(0.0, |v| v.0));
    let unmeasured = f.deployUnmeasured == Some(true);
    if !unmeasured && deployed >= (1.0 - SUCCESSOR_DRY_SHARE) * f.size.0 { return None; }
    let need = round((1.0 - SUCCESSOR_DRY_SHARE) * 100.0);
    Some(format!("Your fund's agreement holds a successor until it is {}% invested or its investment period ends ({}){} Every competitor's fund signs the same clause.",
        crate::fmt::number_to_string(need), month_label(f.investEndM.0),
        if unmeasured { ".".to_string() } else { format!(" — it has {} of {} in buildings ({}%).", money(deployed), money(f.size.0),
            crate::fmt::number_to_string((100.0 * deployed / max(1.0, f.size.0)).floor())) }))
}

/// fund.ts fundRaiseQuote: (ok, size, reason)
pub fn fund_raise_quote(s: &mut GameState) -> (bool, f64, String) {
    if let Some(r) = s.fundRaise.as_ref() {
        return (false, 0.0, format!("Your fund is on the road: a {} target, closing {} at what its investors have to commit then.", money(r.target.0), month_label(r.m.0 + RAISE_M)));
    }
    if let Some(bar) = live_fund(s).and_then(|f| successor_bar(f, s.month.0)) { return (false, 0.0, bar); }
    let street = crate::month::firmentry::firm_entry_pitch(s);
    if !(street.product > 0.0 && street.pitch > 0.0) {
        return (false, 0.0, if street.product > 0.0 {
            "Nobody is raising real estate funds here right now: the coupon is over what buildings return, and distress money is not yet in. Competitors cannot raise either."
        } else { "Nothing has traded here in the last year to put a fund's money into. Competitors cannot raise either." }.into());
    }
    let band = crate::month::fundraise::player_band(s);
    let sources = crate::month::fundraise::player_sources(s);
    let size = crate::month::fundraise::fund_size_now(s);
    if !(size > 0.0) {
        return (false, 0.0, if sources.is_empty() { format!("Nobody backs a blind pool from a sponsor the street reads as {band}.") } else {
            format!("The investors who would back you ({}) have nothing left to put to work this year. Next year's money opens in January.",
                sources.iter().map(|x| source_label(x.0).to_lowercase()).collect::<Vec<_>>().join(", "))
        });
    }
    let prev = s.fund.as_ref().and_then(|f| f.val()).filter(|f| f.settled == Some(true) && f.failed != Some(true)).cloned();
    let prev_dpi = prev.as_ref().map_or(0.0, |p| if p.called.0 > 0.0 { p.distributed.0 / p.called.0 } else { 0.0 });
    let settled = s.fund.as_ref().and_then(|f| f.val()).is_some_and(|f| f.settled == Some(true));
    let nth = s.fundsRaised.map_or(if settled { 1.0 } else { 0.0 }, |v| v.0) + 1.0;
    let gp_need = round(size * FUND_GP_COINVEST);
    let legal = raise_legal_cost(s, size);
    if s.cash.0 < gp_need + legal {
        return (false, size, format!("LPs would back a {} fund, but the GP co-invest is {} and fund counsel {}, in cash — the line cannot fund a ten-year commitment — and you hold {}.",
            money(size), money(gp_need), money(legal), money(max(0.0, s.cash.0))));
    }
    let road = format!(" It goes on the road for {} months (counsel {} now) and closes about {} at what these investors have to commit then, up to {}.",
        crate::fmt::number_to_string(RAISE_M), money(legal), month_label(s.month.0 + RAISE_M), money(size));
    (true, size, if prev.is_some() {
        format!("Fund {}: your last vehicle returned {}x, and investors would back {} today.{road}", crate::fmt::number_to_string(nth), crate::fmt::to_fixed(prev_dpi, 2), money(size))
    } else { format!("Investors would back a {} fund today.{road}", money(size)) })
}

/// fund.ts raiseFund: the fund on the road, its counsel paid now.
fn raise_fund(s: &mut GameState) -> Outcome {
    let (ok, size, reason) = fund_raise_quote(s);
    if !ok { return Outcome::err(reason); }
    let legal = raise_legal_cost(s, size);
    if legal > 0.0 { s.cash = JsNum(s.cash.0 - legal); crate::month::fund::log_books(s, "ga", legal); }
    let month = s.month;
    s.fundRaise = Some(GameStateFundRaise { m: month, target: JsNum(size) });
    let settled = s.fund.as_ref().and_then(|f| f.val()).is_some_and(|f| f.settled == Some(true));
    let nth = s.fundsRaised.map_or(if settled { 1.0 } else { 0.0 }, |v| v.0) + 1.0;
    news(s, NewsItemKind::Event, format!("You are on the road raising your Fund {}, a {} target. It closes in {} at what your investors have to commit then.",
        crate::fmt::number_to_string(nth), money(size), month_label(month.0 + RAISE_M)));
    Outcome::default()
}

/// fund.ts callFundCapital: LP capital called into the vehicle.
fn call_fund_capital(s: &mut GameState, amount: f64) -> Outcome {
    let Some(f) = live_fund(s) else { return Outcome::err("No fund.") };
    let want = round(min(amount, f.uncalled.0));
    if want <= 0.0 { return Outcome::err("Nothing left to call."); }
    let f = s.fund.as_mut().and_then(|f| f.val_mut()).unwrap();
    f.uncalled = JsNum(f.uncalled.0 - want);
    crate::month::fund::move_fund_cash(f, want, "call");
    f.called = JsNum(f.called.0 + want);
    crate::month::fund::log_books(s, "lpCalled", want);
    Outcome::default()
}

/// fund.ts distributeFund: the vehicle's cash out through the waterfall.
fn distribute_fund(s: &mut GameState, amount: f64) -> Outcome {
    let Some(f) = live_fund(s) else { return Outcome::err("No fund.") };
    let want = round(min(amount, f.cash.0));
    if want <= 0.0 { return Outcome::err("The vehicle has no cash to distribute."); }
    crate::month::fund::apply_distribute(s, want);
    Outcome::default()
}

/// fund.ts fundSplitOf: the fund's share of the next purchase, 0 outside a live fund's investment period.
pub fn fund_split_of(s: &GameState) -> f64 {
    let Some(f) = live_fund(s) else { return 0.0 };
    if s.month.0 > f.investEndM.0 { return 0.0; }
    let v = s.fundSplit.map(|v| v.0).unwrap_or(if s.fundPay == Some(true) { 1.0 } else { 0.0 });
    if v.is_finite() { max(0.0, min(1.0, v)) } else { 0.0 }
}

fn ans(v: Value) -> Outcome { Outcome { ret: Some(v), ..Default::default() } }
fn n(x: f64) -> Value { serde_json::Number::from_f64(x).map_or(Value::Null, Value::Number) }
/// a fund argument, as the interface passes `game.fund` (undefined or null: none)
fn fund_arg(args: &[Value], i: usize) -> Option<PlayerFund> { args.get(i).filter(|v| !v.is_null()).and_then(|v| serde_json::from_value(v.clone()).ok()) }
const FUND_BORROW_CAP: f64 = 0.15;

/// The fund actions this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    Some(match name {
        "raiseFund" => raise_fund(s),
        "callFundCapital" => call_fund_capital(s, num(args, 0)),
        "distributeFund" => distribute_fund(s, num(args, 0)),
        // read only
        "fundRaiseQuote" => { let (ok, size, reason) = fund_raise_quote(s); Outcome { ret: Some(serde_json::json!({ "ok": ok, "size": size, "reason": reason })), ..Default::default() } }
        "fundSplitOf" => Outcome { ret: Some(serde_json::json!(fund_split_of(s))), ..Default::default() },
        // read only: the vehicle's reads the interface imports (a fund passed as the interface passes it, `game.fund`)
        "fundAdvanceCap" => { let size = super::arg(args, 0).get("size").and_then(|v| v.as_f64()).unwrap_or(f64::NAN); ans(n(round(FUND_BORROW_CAP * size))) }
        "fundCanBuy" => ans(Value::Bool(s.fund.as_ref().and_then(|f| f.val()).is_some_and(|f| f.settled != Some(true) && s.month.0 <= f.investEndM.0 && f.cash.0 + f.uncalled.0 > 0.0))),
        "fundDeployment" => {
            let Some(f) = fund_arg(args, 0) else { return Some(ans(Value::Null)) };
            let month = num(args, 1);
            let fl = |k: &str| f.flows.as_ref().and_then(|m| m.get(k)).map_or(0.0, |v| v.0);
            let deployed = max(0.0, -fl("purchase") - fl("build") + f.deedInvested.map_or(0.0, |v| v.0));
            let elapsed = month - f.raisedM.0;
            let period = max(1.0, f.investEndM.0 - f.raisedM.0);
            let behind = elapsed - period * deployed / max(1.0, f.size.0);
            let next = f.raisedM.0 + 12.0 * ((max(0.0, elapsed) / 12.0).floor() + 1.0);
            ans(serde_json::json!({ "deployed": n(deployed), "behindM": n(behind), "nextReviewM": n(next) }))
        }
        "fundReserve" => ans(n(crate::month::fund::fund_reserve(s))),
        "gpInterestInFund" => { let nav = num(args, 1); ans(n(fund_arg(args, 0).map_or(0.0, |f| crate::month::fund::gp_interest_in_fund(&f, nav)))) }
        "lpWouldEndPeriod" => { let m = num(args, 1); ans(Value::Bool(fund_arg(args, 0).is_some_and(|f| crate::month::fund::lp_would_end_period(&f, m)))) }
        "splitCheques" => {
            let c = crate::month::buy::split_cheques(s, num(args, 0), num(args, 1), num(args, 2));
            ans(serde_json::json!({ "fundPart": n(c.fund_part), "fromFundCash": n(c.from_fund_cash), "fundCall": n(c.fund_call), "sponsorPart": n(c.sponsor_part),
                "fundShort": c.fund_short, "sponsorShort": c.sponsor_short, "entitled": n(c.entitled) }))
        }
        "waterfall" => {
            let Some(f) = fund_arg(args, 0) else { return Some(ans(Value::Null)) };
            let w = crate::month::fund::waterfall(&f, num(args, 1));
            ans(serde_json::json!({ "pref": n(w.pref), "capital": n(w.capital), "split": n(w.split), "promote": n(w.promote), "toGpCoinvest": n(w.to_gp), "toLp": n(w.to_lp) }))
        }
        _ => return None,
    })
}
