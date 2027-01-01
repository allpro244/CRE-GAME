//! The player's fund vehicle, as the interface works it (fund.ts): putting a fund on the road (`raiseFund`, with
//! the quote it is refused on, `fundRaiseQuote`), calling LP capital (`callFundCapital`), distributing the
//! vehicle's cash through the waterfall (`distributeFund`), and the fund's share of the next purchase
//! (`fundSplitOf`, read only). The raise's close is the month's (fundraise.rs `tick_fund_raise`).
use crate::month::fundraise::fund_step;
use serde_json::Value;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use crate::month::{credit, fund, lots, streetmonth};
use crate::month::demand::money;
use crate::month::econ::month_label;
use super::{debt::with_town, num, Outcome};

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
    let now = if unmeasured { String::new() } else { format!(", now {}%", crate::fmt::number_to_string((100.0 * deployed / max(1.0, f.size.0)).floor())) };
    Some(format!("Next fund once this one is {}% invested{now}, or from {}.", crate::fmt::number_to_string(need), month_label(f.investEndM.0 + 1.0)))
}

/// The smallest target worth raising: under a quarter of the last fund it closes without one (fundraise.rs close_fund_raise).
fn least_fund(s: &GameState) -> f64 {
    let prior = s.fundHistory.as_ref().and_then(|h| h.last()).map_or(0.0, |f| f.size.0);
    max(fund_step(), (0.25 * prior / fund_step()).ceil() * fund_step())
}
/// The largest target your cash and line of credit cover today: your own part at closing and the lawyers now.
fn cash_covers(s: &mut GameState) -> f64 {
    let have = crate::month::fundraise::own_money(s);
    let s = &*s;
    let fits = |size: f64| round(size * FUND_GP_COINVEST) + raise_legal_cost(s, size) <= have;
    // (the lawyers are a point of the target or a floor, so the smaller of the two answers, then down past the rounding)
    let most = min(have / (FUND_GP_COINVEST + 0.01), (have - raise_legal_cost(s, 0.0)) / FUND_GP_COINVEST);
    let mut size = max(0.0, (most / fund_step()).floor() * fund_step());
    while size > 0.0 && !fits(size) { size -= fund_step(); }
    size
}

/// fund.ts fundRaiseQuote: (ok, size, reason). `want`: the target you choose, up to what investors would back; none: all of it.
pub fn fund_raise_quote(s: &mut GameState, want: Option<f64>) -> (bool, f64, String) {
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
    if let Some(bar) = crate::month::fundraise::raise_bar(s) { return (false, 0.0, bar); }
    let sources = crate::month::fundraise::player_sources(s);
    let most = crate::month::fundraise::fund_size_now(s);
    let size = want.map_or(most, |w| min(most, max(min(least_fund(s), most), (w / fund_step()).round() * fund_step())));
    if !(size > 0.0) {
        return (false, 0.0, if sources.iter().all(|x| x.0 == "ff") {
            // (their part of your deals comes back; what a losing fund cost them does not)
            let theirs = |s: &GameState| s.ffNetwork.as_ref().map_or_else(|| s.nwHistory.first().map_or(0.0, |v| v.0), |n| n.cap.0);
            if theirs(s) - crate::month::fundraise::ff_available(s) >= fund_step() { "Your friends and family have their money in your deals already. It is free again as they are paid back.".into() }
            else { format!("Your friends and family have {} left to invest, too little for a fund, and no other investor backs a firm with your reputation yet.", money(crate::month::fundraise::ff_available(s))) }
        } else {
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
    let have = crate::month::fundraise::own_money(s);
    if have < gp_need + legal {
        return (false, size, format!("A {} fund takes {} of your own money and {} for lawyers. You have {} of cash and available credit.",
            money(size), money(gp_need), money(legal), money(have)));
    }
    let road = format!(" You pay {} for lawyers now, and up to {} of your own cash when it closes, about {}. Its final size depends on what investors can commit then.",
        money(legal), money(gp_need), month_label(s.month.0 + RAISE_M));
    (true, size, if prev.is_some() {
        format!("Fund {}: your last fund paid back {} times the money put in, and investors would back {} today.{road}", crate::fmt::number_to_string(nth), crate::fmt::to_fixed(prev_dpi, 2), money(most))
    } else { format!("Investors would back a {} fund today.{road}", money(most)) })
}

/// fund.ts raiseFund: the fund on the road, its counsel paid now.
fn raise_fund(s: &mut GameState, want: Option<f64>) -> Outcome {
    let (ok, size, reason) = fund_raise_quote(s, want);
    if !ok { return Outcome::err(reason); }
    let legal = raise_legal_cost(s, size);
    if legal > 0.0 { crate::month::fundraise::pay_own(s, legal); crate::month::fund::log_books(s, "ga", legal); }
    let month = s.month;
    s.fundRaise = Some(GameStateFundRaise { m: month, target: JsNum(size), legal: Some(JsNum(legal)) });
    let settled = s.fund.as_ref().and_then(|f| f.val()).is_some_and(|f| f.settled == Some(true));
    let nth = s.fundsRaised.map_or(if settled { 1.0 } else { 0.0 }, |v| v.0) + 1.0;
    // (a live fund holds it until it is wound up: fundraise.rs tick_fund_raise)
    let when = if live_fund(s).is_some() { format!("when Fund {} ends", crate::fmt::number_to_string(max(1.0, nth - 1.0))) } else { format!("in {}", month_label(month.0 + RAISE_M)) };
    news(s, NewsItemKind::Event, format!("You are raising your Fund {}, with a {} target. It closes {when} at what your investors have to commit then.",
        crate::fmt::number_to_string(nth), money(size)));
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

/// Whether you lend the fund what it is short, from now on. Saying yes pays the bills it has not, as far as your cash,
/// your line and its agreement's borrowing limit go.
fn lend_to_fund(s: &mut GameState, on: bool) -> Outcome {
    let Some(f) = live_fund(s) else { return Outcome::err("You have no fund.") };
    let owes = crate::month::fund::unpaid(f).ceil();
    let room = max(0.0, round(crate::month::tables::FUND_BORROW_CAP * f.size.0) - f.gpAdvance.map_or(0.0, |v| v.0));
    if on && owes > 0.0 {
        if owes > room { return Outcome::err(format!("The fund owes {}, and its agreement lets it borrow only {} more from you. Sell a building.", money(owes), money(room))); }
        let paid = with_town(s, |s, dv, p, snap| if credit::fundable_now(s, dv, p, snap, true) < owes { 0.0 } else { credit::fund_cash_need(s, dv, p, snap, owes, true) });
        if paid < owes { return Outcome::err(format!("The fund owes {}, more than your cash and line of credit.", money(owes))); }
        let f = s.fund.as_mut().and_then(|f| f.val_mut()).unwrap();
        crate::month::fund::move_fund_cash(f, owes, "advance");
        f.gpAdvance = Some(JsNum(f.gpAdvance.map_or(0.0, |v| v.0) + owes));
        f.shortM = None;
    }
    s.fund.as_mut().and_then(|f| f.val_mut()).unwrap().lend = Some(on);
    Outcome::default()
}
/// A job the fund cannot pay for: a receiver takes it as it stands (month/winddown.rs) and sells it, and what is over its loans
/// is the fund's.
fn stop_fund_job(s: &mut GameState, bbl: &str) -> Outcome {
    if live_fund(s).is_none() { return Outcome::err("You have no fund."); }
    if !s.holdings.get(bbl).is_some_and(|h| h.fundOwned == Some(true)) || s.developments.get(bbl).is_none() { return Outcome::err("The fund has no job here."); }
    let r = with_town(s, |s, dv, p, snap| crate::month::winddown::receiver_takes_job(s, dv, p, snap, bbl));
    news(s, NewsItemKind::Warn, format!("Job stopped · {} · taken as it stands at {}. {}", r.address, money(r.gross),
        if r.surplus > 0.0 { format!("{} to the fund after its loans.", money(r.surplus)) } else { "All of it went to its lender.".into() }));
    Outcome::default()
}

/// What buying a building from the fund takes, near its end: the appraisal, its loans, the equity you pay the fund, what
/// the closing costs you, your tax on your share of the gain; or why you may not.
struct FromFund { price: f64, debt: f64, equity: f64, cost: f64, tax: f64, why: Option<String>,
    /// only an offer to buyers stands in the way, and the month the one under way counts (sales.rs note_offered)
    offer: bool, offered_m: Option<f64> }
/// A fund's last two years, and its extension.
const FUND_END_M: f64 = 24.0;
/// How long a broker's offering stands as the market's answer.
pub(crate) const OFFERED_M: f64 = 12.0;
fn from_fund(s: &mut GameState, dv: &mut streetmonth::DeskViews, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str) -> Option<FromFund> {
    let end = live_fund(s)?.lifeEndM.0;
    let h = s.holdings.get(bbl).filter(|h| h.fundOwned == Some(true))?.clone();
    let price = round(credit::owned_holding_value(s, dv, p, snap, &h));
    let debt = h.loan.val().map_or(0.0, |l| l.balance.0) + h.mezz.as_ref().and_then(|m| m.val()).map_or(0.0, |m| m.balance.0);
    let equity = round(price - debt);
    let cost = round(crate::month::closingcost::cost(s, price) + price * crate::month::firmplans::transfer_tax_rate(s));
    let tax = max(0.0, crate::month::sale::sponsors_sale_tax(s, &h, price));
    let best = h.offered.as_ref().map_or(0.0, |o| max(o.best.0, crate::month::sales::best_now(&h)));
    let unshown = !h.offered.as_ref().is_some_and(|o| s.month.0 - o.m.0 <= OFFERED_M);
    let offered_m = h.sale.as_ref().filter(|x| x.mode == Some(HoldingSaleMode::Marketed)).map(|x| max(s.month.0 + 1.0, x.listedM.0 + crate::month::sales::MARKETING_M));
    let offer = unshown && s.month.0 >= end - FUND_END_M && s.developments.get(bbl).is_none();
    let why = if s.month.0 < end - FUND_END_M { Some(format!("You can buy from the fund in its last two years, from {}.", month_label(end - FUND_END_M))) }
        else if s.developments.get(bbl).is_some() { Some("Finish or stop the job first.".into()) }
        else if unshown { Some("A broker must offer it to buyers first.".into()) }
        else if best > price { Some(format!("A buyer offered {}, more than its appraisal.", money(best))) }
        else if h.sale.as_ref().and_then(|x| x.offer.as_ref()).is_some_and(|o| o.contract == Some(true)) { Some("It is under contract to a buyer.".into()) }
        else if !(equity > 0.0) { Some("It owes more than it is worth.".into()) }
        else if credit::fundable_now(s, dv, p, snap, true) < equity + cost + tax { Some(format!("You need {}, more than your cash and line of credit.", money(equity + cost + tax))) }
        else { None };
    Some(FromFund { price, debt, equity, cost, tax, why, offer, offered_m })
}
/// You buy the fund's building at its appraisal, its loans and leases with it: a sale for the fund, a purchase for you.
fn buy_from_fund(s: &mut GameState, bbl: &str) -> Outcome {
    with_town(s, |s, dv, p, snap| {
        let Some(q) = from_fund(s, dv, p, snap, bbl) else { return Outcome::err("The fund does not own this building.") };
        if let Some(why) = q.why { return Outcome::err(why); }
        let h = s.holdings.get(bbl).unwrap().clone();
        let rec = lots::resolve_rec(p, s, snap, bbl).unwrap();
        crate::month::deedexit::settle_deed_payables_at_exit(s, dv, p, snap, bbl);
        let due = q.equity + q.cost + q.tax;
        if credit::fund_cash_need(s, dv, p, snap, due, true) < due { return Outcome::err(format!("You need {}, more than your cash and line of credit.", money(due))); }
        // the fund's side: a sale at the appraisal, the buyer taking its loans, the tenants' deposits going with the deed
        fund::move_fund_cash(s.fund.as_mut().and_then(|f| f.val_mut()).unwrap(), q.equity, "sale");
        fund::log_books_deed(s, "sold", q.equity, bbl, true);
        let dep = crate::month::deedexit::deposits_on(s.holdings.get(bbl).unwrap());
        s.cash = JsNum(s.cash.0 + dep);
        crate::month::signing::vehicle_pay(s, dep, "deposit");
        let yours = crate::month::sale::sponsors_gain(s, &h, q.price);
        crate::month::sale::note_sale_tax(s, yours, q.tax);
        if q.tax > 0.0 { s.taxesPaid = JsNum(s.taxesPaid.0 + q.tax); fund::log_books(s, "taxes", q.tax); }
        let mut ex = Exit { bbl: bbl.into(), address: rec.address.clone(), boughtM: h.boughtM, soldM: s.month, price: JsNum(q.price), basis: h.costBasis,
            gain: JsNum(crate::month::sale::sale_gains(s, &h, q.price).0), forced: None, equityIn: None, equityOut: None, irr: None, planIrr: None, takenBy: None, takenCash: None, resold: None };
        crate::month::deedexit::close_deed_ledger(s, &mut ex);
        s.exits.push(ex);
        if s.exits.len() > 200 { s.exits.remove(0); }
        // yours: a purchase, at the price you paid
        let m = s.month;
        let kids: Vec<String> = s.merged.as_ref().map_or(Vec::new(), |k| k.0.iter().filter(|(_, par)| par.as_str() == bbl).map(|(c, _)| c.clone()).collect());
        for c in kids { if let Some(k) = s.holdings.get_mut(&c) { k.fundOwned = None; } }
        let h = s.holdings.get_mut(bbl).unwrap();
        h.fundOwned = None;
        h.offered = None;
        h.sale = None;
        h.boughtM = m;
        h.costBasis = JsNum(q.price + q.cost);
        h.swapGain = None;
        h.deprTaken = None;
        fund::log_books_deed(s, "bought", q.equity + q.cost, bbl, false);
        s.lastTradeM.get_or_insert_with(JsMap::new).set(bbl, m);
        crate::month::sale::note_register_buy(s, bbl, q.price, "player");
        news(s, NewsItemKind::Deal, format!("You bought {} from your fund at its appraisal, {}.", rec.address, money(q.price)));
        Outcome::default()
    })
}
/// The Funds page's own numbers: the limits and what is used of them, the promote you would give back, and near the end
/// what buying each building would take.
fn fund_state(s: &mut GameState) -> Value {
    use crate::month::fundlimits as L;
    let Some(f) = live_fund(s).cloned() else { return Value::Null };
    with_town(s, |s, dv, p, snap| {
        let limits = L::bound(s).is_some().then(|| {
            let (deal, jobs, land) = L::used(s, p);
            let (owed, worth) = L::loans(s, dv, p, snap);
            let of = |x: f64| x / max(1.0, f.size.0);
            serde_json::json!([["deal", of(deal), L::DEAL], ["jobs", of(jobs), L::JOBS], ["land", of(land), L::LAND], ["loans", if owed > 0.0 { owed / max(1.0, worth) } else { 0.0 }, L::LOANS]])
        });
        let deeds: Vec<String> = s.holdings.0.iter().filter(|(_, h)| h.fundOwned == Some(true)).map(|(_, h)| h.bbl.clone()).collect();
        let ending = s.month.0 >= f.lifeEndM.0 - FUND_END_M;
        let end: Vec<Value> = if !ending { Vec::new() } else { deeds.iter().filter_map(|b| from_fund(s, dv, p, snap, b).map(|q|
            serde_json::json!({ "bbl": b, "price": q.price, "debt": q.debt, "equity": q.equity, "cost": q.cost, "tax": q.tax, "why": q.why, "offer": q.offer, "offeredM": q.offered_m.filter(|_| q.offer) }))).collect() };
        let mut nav = 0.0;
        crate::month::monthclose::portfolio_mark_seen(s, p, &mut |t| if let crate::month::monthclose::Term::Fund(x) = t { nav = x });
        serde_json::json!({ "limits": limits, "lpNow": fund::lp_at_end(&f, nav), "giveBack": fund::give_back_due(&f), "unpaid": fund::unpaid(&f), "end": end })
    })
}

/// The fund actions this module answers; None for a name it does not know.
pub fn run(name: &str, s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    Some(match name {
        "raiseFund" => raise_fund(s, args.first().and_then(Value::as_f64)),
        "callFundCapital" => call_fund_capital(s, num(args, 0)),
        "distributeFund" => distribute_fund(s, num(args, 0)),
        "lendToFund" => lend_to_fund(s, args.first().and_then(Value::as_bool).unwrap_or(false)),
        "stopFundJob" => stop_fund_job(s, &super::text(args, 0)),
        "buyFromFund" => buy_from_fund(s, &super::text(args, 0)),
        // read only
        "fundState" => Outcome { ret: Some(crate::actions::on_copy(s, fund_state)), ..Default::default() },
        "fundRaiseQuote" => { let (ok, size, reason) = fund_raise_quote(s, args.first().and_then(Value::as_f64));
            // the terms of the fund it would close, from the constants the close uses
            let (own, legal) = if size > 0.0 { (round(size * FUND_GP_COINVEST), raise_legal_cost(s, size)) } else { (0.0, 0.0) };
            let open = if size > 0.0 { crate::month::fundraise::player_sources(s) } else { Vec::new() };
            let who: Vec<&str> = open.iter().map(|x| source_label(x.0)).collect();
            let backs: Vec<(&str, f64)> = open.iter().map(|x| (source_label(x.0), x.1)).collect();
            let (most, least, covers) = if size > 0.0 { (crate::month::fundraise::fund_size_now(s), least_fund(s), cash_covers(s)) } else { (0.0, 0.0, 0.0) };
            Outcome { ret: Some(serde_json::json!({ "ok": ok, "size": size, "reason": reason, "own": own, "legal": legal, "who": who, "backs": backs, "most": most, "least": least, "covers": covers, "band": crate::month::fundraise::player_band(s),
                "raiseM": RAISE_M, "buyM": crate::month::tables::FUND_INVEST_M, "lifeM": crate::month::fundraise::FUND_LIFE_M, "firstCall": crate::month::fundraise::FIRST_CALL })), ..Default::default() } }
        "fundSplitOf" => Outcome { ret: Some(serde_json::json!(crate::month::lots::with_parcels(|p| crate::month::buy::fund_split_of(s, p, &super::text(args, 0), num(args, 1))))), ..Default::default() },
        _ => return None,
    })
}
