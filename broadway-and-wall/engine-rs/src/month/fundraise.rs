//! THE PLAYER'S FUND RAISE at the month's close (fund.ts `tickFundRaise`, `closeFundRaise`), and what it reads:
//! rivals.ts `firmEntryPitch` (the street's test for any fund raise, a competitor's too), syndicate.ts
//! `ffAvailable` and reputation.ts `playerTerms`.

use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::JsNum;

/// rivals.ts RATE_SPREAD, SPREAD_FULL, DISTRESS_PITCH, DEPLOY_YR.
const RATE_SPREAD: f64 = 1.9;
const SPREAD_FULL: f64 = 3.5;
const DISTRESS_PITCH: f64 = 0.3;
const DEPLOY_YR: f64 = 2.0;

/// rivals.ts livingRivals: the firms not failed, in the roster's order.
pub fn living_rivals(s: &GameState) -> impl Iterator<Item = &Rival> { s.rivals.iter().filter(|r| r.failedM.is_none()) }

/// rivals.ts firmEntryPitch: the street's appetite for a new fund (leverage × product × thin).
pub struct EntryPitch { pub leverage: f64, pub product: f64, pub thin: f64, pub pitch: f64, pub traded: f64, pub firms: f64, pub slots: f64, pub distress: bool }
pub(super) fn firm_entry_pitch(s: &GameState) -> EntryPitch {
    let c = |k: &str| s.econ.capRate.get(k).map_or(f64::NAN, |v| v.0);
    let cap = (c("office") + c("retail") + c("multifamily") + c("industrial")) / 4.0;
    let spread = cap + super::dealview::underwritten_growth_pct(&s.econ) - (s.econ.indexRate.0 + RATE_SPREAD);
    let leverage = if spread <= 0.0 { 0.0 } else { min(1.0, spread / SPREAD_FULL) };
    let distress = !(leverage > 0.0);
    let m = s.month.0;
    let mut traded = 0.0;
    for (_, v) in s.lastTradeM.as_ref().map_or(&[][..], |x| &x.0[..]) { if m - v.0 < 12.0 { traded += 1.0; } }
    for j in s.cityJobs.as_deref().unwrap_or(&[]) { if m - j.startM.0 < 12.0 { traded += 1.0; } }
    let firms = living_rivals(s).filter(|r| r.builderProf.is_none()).count() as f64;
    let product = min(1.0, traded / max(1.0, firms) / DEPLOY_YR);
    let thin = min(1.5, 1.0 / max(0.2, super::firmdeals::market_appetite(s)));
    let pitch = min(1.0, (if distress { DISTRESS_PITCH } else { leverage }) * product * thin);
    let slots = max(0.0, traded / DEPLOY_YR - firms);
    EntryPitch { leverage, product, thin, pitch, traded, firms, slots, distress }
}

/// The month a raise on the road is shelved if no building sells or starts before then: a year after the last one did
/// (`firm_entry_pitch` counts a year's trades, and with none a fund would have nothing to buy). Dear loans alone never
/// shelve one: they leave it the investors who buy in distress.
pub(crate) fn shelved_m(s: &GameState) -> f64 {
    let sold = s.lastTradeM.iter().flat_map(|t| t.0.iter()).map(|(_, m)| m.0);
    let started = s.cityJobs.iter().flatten().map(|j| j.startM.0);
    sold.chain(started).fold(f64::NEG_INFINITY, max) + 12.0
}

/// syndicate.ts ffAvailable: what the friends-and-family network has not committed to live deals or a live fund.
pub fn ff_available(s: &GameState) -> f64 {
    let cap = s.ffNetwork.as_ref().map_or_else(|| max(0.0, round(s.nwHistory.first().map_or(0.0, |v| v.0))), |n| n.cap.0);
    let mut committed = 0.0;
    for (_, w) in s.syndications.as_ref().map_or(&[][..], |x| &x.0[..]) {
        let ff = match &w.sources { Some(src) => src.get("ff").map_or(0.0, |v| v.0) / max(1.0, w.lpCommit.0), None => 1.0 };
        committed += ff * max(0.0, w.lpCommit.0 - w.lpDist.0);
    }
    if let Some(f) = s.fund.as_ref().and_then(|f| f.val()) { if f.settled != Some(true) { committed += f.ffCommit.map_or(0.0, |v| v.0); } }
    max(0.0, cap - committed)
}

/// reputation.ts playerTerms(s).band: the band the player raises on today.
pub fn player_band(s: &GameState) -> &'static str { s.reputation.as_ref().map_or("Unknown", |r| r.band.as_str()) }

/// fund.ts FUND_GP_COINVEST, FUND_LIFE_M; rivals.ts RAISE_M.
pub(crate) const FUND_GP_COINVEST: f64 = 0.03;
pub(crate) const FUND_LIFE_M: f64 = 120.0;
/// The part of the investors' money called the day the fund closes.
pub(crate) const FIRST_CALL: f64 = 0.25;
pub(crate) const RAISE_M: f64 = 14.0;

fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}
/// reputation.ts scaleMult: the player's reach by its place on the street by equity.
fn scale_mult(s: &GameState) -> f64 {
    let rep = s.reputation.as_ref();
    super::investors::scale_at(rep.and_then(|r| r.sizeRank).map(|v| v.0), rep.map_or(0.0, |r| r.of.0))
}
/// investors.ts openSources(s, playerTerms(s).band, ffAvailable(s)), reach at the player's scale.
pub(crate) fn player_sources(s: &mut GameState) -> Vec<(&'static str, f64)> {
    let band = player_band(s);
    let ff = ff_available(s);
    let reach = scale_mult(s);
    super::investors::open_sources(s, band, ff, reach)
}
/// A fund's target goes by this step, here and at the desk (actions/fund.rs).
pub(crate) fn fund_step() -> f64 { 100_000.0 }
/// fund.ts fundSizeNow(...).size: what the open sources would commit today, the co-invest on top, to $100K.
pub(crate) fn fund_size_now(s: &mut GameState) -> f64 {
    let open = player_sources(s).iter().fold(0.0, |a, x| a + x.1);
    (open / (1.0 - FUND_GP_COINVEST) / fund_step()).floor() * fund_step()
}

/// fund.ts tickFundRaise: a raise on the road is shelved with the window, or closes RAISE_M months on.
pub fn tick_fund_raise(s: &mut GameState) {
    let Some(r) = s.fundRaise.clone() else { return };
    let street = firm_entry_pitch(s);
    if !(street.product > 0.0 && street.pitch > 0.0) {
        s.fundRaise = None;
        news(s, NewsItemKind::Warn, "Your fund raise is shelved. No building has sold or started here in a year, so investors see nothing to buy. The legal fee is not refunded.".into());
        return;
    }
    if s.month.0 - r.m.0 < RAISE_M { return; }
    if s.fund.as_ref().and_then(|f| f.val()).is_some_and(|f| f.settled != Some(true)) { return; }
    close_fund_raise(s);
}

/// fund.ts closeFundRaise: commitments, the GP co-invest cheque, the uncalled reserve.
fn close_fund_raise(s: &mut GameState) {
    use super::demand::money;
    use crate::fmt::to_fixed;
    let target = s.fundRaise.take().unwrap().target.0;
    let prior = s.fundHistory.as_ref().and_then(|h| h.last()).map_or(target, |f| f.size.0);
    let size = min(target, fund_size_now(s));
    let gp_commit = round(size * FUND_GP_COINVEST);
    if !(size > 0.0) || size < 0.25 * prior {
        news(s, NewsItemKind::Warn, format!("You came off the road without a fund: your investors had committed elsewhere ({} against a {} target).", money(max(0.0, size)), money(target)));
        return;
    }
    if s.cash.0 < gp_commit {
        news(s, NewsItemKind::Warn, format!("Your fund did not close. You had to put in {} of your own cash and had {}.", money(gp_commit), money(max(0.0, s.cash.0))));
        return;
    }
    let lp_commit = size - gp_commit;
    let lp_called0 = round(lp_commit * FIRST_CALL);
    let gp_called0 = gp_commit;
    s.cash = JsNum(s.cash.0 - gp_called0);
    super::fund::log_books(s, "lpCalled", lp_called0);
    let fund_cash = lp_called0 + gp_called0;
    let was_settled = s.fund.as_ref().and_then(|f| f.val()).is_some_and(|f| f.settled == Some(true));
    let m = s.month.0;
    let f: PlayerFund = serde_json::from_value(serde_json::json!({
        "terms": 1, "mgmtFee": super::tables::FUND_MGMT_FEE, "raisedM": m, "size": size, "uncalled": lp_commit - lp_called0, "cash": fund_cash,
        "flows": { "call": fund_cash }, "deedTagged": 0, "deedSettled": 0, "deedInvested": 0, "called": lp_called0 + gp_called0,
        "gpCapReturned": 0, "gpPrefAccrued": 0, "lpDistributed": 0,
        "distributed": 0, "promotePaid": 0, "prefAccrued": 0, "investEndM": m + super::tables::FUND_INVEST_M, "lifeEndM": m + FUND_LIFE_M,
        "pref": super::tables::FUND_PREF, "promote": super::tables::FUND_PROMOTE, "gpCommit": gp_commit, "moves": [{ "m": m, "amt": fund_cash, "you": gp_called0 }],
    })).unwrap();
    s.fund = Some(crate::state::Nullable::Val(f));
    s.fundsRaised = Some(JsNum(s.fundsRaised.map_or(if was_settled { 1.0 } else { 0.0 }, |v| v.0) + 1.0));
    {
        super::investors::investor_pool(s);
        let sources = player_sources(s);
        let mut rest = lp_commit;
        let mut ff = 0.0;
        for (id, left) in sources {
            if rest <= 0.0 { break; }
            let take = min(rest, left.floor());
            if take <= 0.0 { continue; }
            if id == "ff" { ff = take; } else {
                let city = min(take, super::investors::pool_left(super::investors::investor_pool(s), id));
                let pool = super::investors::investor_pool(s);
                let used = pool.used.get(id).map_or(0.0, |v| v.0);
                pool.used.set(id, JsNum(used + city));
                if id == "local" { super::investors::commit_local(s, city); }
            }
            rest -= take;
        }
        if let Some(crate::state::Nullable::Val(f)) = s.fund.as_mut() { f.ffCommit = Some(JsNum(ff)); }
    }
    s.fundSplit = None;
    s.fundPicks = None;
    s.fundPay = None;
    let short = if size < target { format!(", short of its {} target", money(target)) } else { String::new() };
    let text = format!("You have closed a {} fund in {}{short}. It has {} in cash now and can call {} more from its investors. You earn {}% of the profit (the promote) after they get {}% a year (the pref).",
        money(size), super::econ::month_label(m), money(fund_cash), money(lp_commit - lp_called0),
        to_fixed(super::tables::FUND_PROMOTE * 100.0, 0), to_fixed(super::tables::FUND_PREF * 100.0, 0));
    news(s, NewsItemKind::Event, text);
}
