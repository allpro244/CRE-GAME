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
pub(crate) fn successor_bar(f: &PlayerFund, month: f64) -> Option<String> {
    if f.settled == Some(true) || month > f.investEndM.0 { return None; }
    let fl = |k: &str| f.flows.as_ref().and_then(|m| m.get(k)).map_or(0.0, |v| v.0);
    let deployed = max(0.0, -fl("purchase") - fl("build") + f.deedInvested.map_or(0.0, |v| v.0));
    let unmeasured = f.deployUnmeasured == Some(true);
    if !unmeasured && deployed >= (1.0 - SUCCESSOR_DRY_SHARE) * f.size.0 { return None; }
    let need = round((1.0 - SUCCESSOR_DRY_SHARE) * 100.0);
    Some(format!("You can raise your next fund once this one is {}% invested, or when its time to buy ends ({}){} Every competitor's fund has the same rule.",
        crate::fmt::number_to_string(need), month_label(f.investEndM.0),
        if unmeasured { ".".to_string() } else { format!(". It has invested {} of {} ({}%).", money(deployed), money(f.size.0),
            crate::fmt::number_to_string((100.0 * deployed / max(1.0, f.size.0)).floor())) }))
}

/// fund.ts fundRaiseQuote: (ok, size, reason)
pub fn fund_raise_quote(s: &mut GameState) -> (bool, f64, String) {
    if let Some(r) = s.fundRaise.as_ref() {
        return (false, 0.0, format!("You are raising a fund: {} target, closing {}. Its final size depends on what investors can commit then. You put in up to {} of your own cash.", money(r.target.0), month_label(r.m.0 + RAISE_M), money(round(r.target.0 * FUND_GP_COINVEST))));
    }
    if let Some(bar) = live_fund(s).and_then(|f| successor_bar(f, s.month.0)) { return (false, 0.0, bar); }
    let street = crate::month::firmentry::firm_entry_pitch(s);
    if !(street.product > 0.0 && street.pitch > 0.0) {
        return (false, 0.0, if street.product > 0.0 {
            "Nobody is raising property funds here now, because loans cost more than buildings earn. Competitors cannot raise either."
        } else { "No building has sold here in the last year, so a fund would have nothing to buy. Competitors cannot raise either." }.into());
    }
    let band = crate::month::fundraise::player_band(s);
    let sources = crate::month::fundraise::player_sources(s);
    let size = crate::month::fundraise::fund_size_now(s);
    if !(size > 0.0) {
        return (false, 0.0, if sources.is_empty() { format!("No investor backs a fund from a firm with your reputation ({band}).") } else {
            format!("The investors who would back you ({}) have no money left this year. They have more in January.",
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
        return (false, size, format!("Investors would back a {} fund, but you must put in {} of your own cash and pay {} for lawyers. You have {}, and the line of credit cannot be used for this.",
            money(size), money(gp_need), money(legal), money(max(0.0, s.cash.0))));
    }
    let road = format!(" You pay {} for lawyers now, and up to {} of your own cash when it closes, about {}. Its final size depends on what investors can commit then.",
        money(legal), money(gp_need), month_label(s.month.0 + RAISE_M));
    (true, size, if prev.is_some() {
        format!("Fund {}: your last fund paid back {} times the money put in, and investors would back {} today.{road}", crate::fmt::number_to_string(nth), crate::fmt::to_fixed(prev_dpi, 2), money(size))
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
    news(s, NewsItemKind::Event, format!("You are raising your Fund {}, with a {} target. It closes in {} at what your investors have to commit then.",
        crate::fmt::number_to_string(nth), money(size), month_label(month.0 + RAISE_M)));
    Outcome::default()
}

/// fund.ts callFundCapital: LP capital called into the vehicle.
fn call_fund_capital(s: &mut GameState, amount: f64) -> Outcome {
    let Some(f) = live_fund(s) else { return Outcome::err("You have no fund.") };
    let want = round(min(amount, f.uncalled.0));
    if want <= 0.0 { return Outcome::err("Nothing left to call."); }
    let m = s.month;
    let f = s.fund.as_mut().and_then(|f| f.val_mut()).unwrap();
    crate::month::fund::call_lp(f, want, m, None);
    crate::month::fund::log_books(s, "lpCalled", want);
    Outcome::default()
}

/// fund.ts distributeFund: the vehicle's cash out through the waterfall.
fn distribute_fund(s: &mut GameState, amount: f64) -> Outcome {
    let Some(f) = live_fund(s) else { return Outcome::err("You have no fund.") };
    let want = round(min(amount, f.cash.0));
    if want <= 0.0 { return Outcome::err("The fund has no cash to pay out."); }
    crate::month::fund::apply_distribute(s, want);
    Outcome::default()
}

/// The fund actions this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    Some(match name {
        "raiseFund" => raise_fund(s),
        "callFundCapital" => call_fund_capital(s, num(args, 0)),
        "distributeFund" => distribute_fund(s, num(args, 0)),
        // read only
        "fundRaiseQuote" => { let (ok, size, reason) = fund_raise_quote(s);
            // the terms of the fund it would close, from the constants the close uses
            let (own, legal) = if size > 0.0 { (round(size * FUND_GP_COINVEST), raise_legal_cost(s, size)) } else { (0.0, 0.0) };
            let who: Vec<&str> = if size > 0.0 { crate::month::fundraise::player_sources(s).iter().map(|x| source_label(x.0)).collect() } else { Vec::new() };
            Outcome { ret: Some(serde_json::json!({ "ok": ok, "size": size, "reason": reason, "own": own, "legal": legal, "who": who,
                "raiseM": RAISE_M, "buyM": crate::month::tables::FUND_INVEST_M, "lifeM": crate::month::fundraise::FUND_LIFE_M, "firstCall": crate::month::fundraise::FIRST_CALL })), ..Default::default() } }
        "fundSplitOf" => Outcome { ret: Some(serde_json::json!(crate::month::lots::with_parcels(|p| crate::month::buy::fund_split_of(s, p, &super::text(args, 0), num(args, 1))))), ..Default::default() },
        _ => return None,
    })
}
