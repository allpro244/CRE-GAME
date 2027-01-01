//! A firm taken private (takeprivate.ts): `offerTakePrivate`, the closing it runs (`runClose`: every deed conveyed
//! by executePurchase at its share of the real-estate price, on the desk the closing reaches it with, the transfer
//! tax on each; the firm's paper repaid at par and the firm retired from the street), and a board that says no.
//! Each as the TypeScript does it, its operations in the same order.
use serde_json::Value;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use crate::month::lots::{self, TownSnap};
use crate::month::streetmonth::DeskViews;
use crate::month::takeprivate::{self as tp, Quote, Situation};
use super::portfolio::NEVER_INSULTING_SHARE;
use super::{arg, num, Outcome};

type P = JsMap<ParcelRecord>;
fn money(x: f64) -> String { tp::money(x) }
/// An offer or a bid, in full: two that round alike can be thousands apart.
fn in_full(x: f64) -> String { format!("${}", crate::fmt::to_locale_string(round(x))) }
fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}

/// takeprivate.ts takePrivateQuote on the state as it stands (None: no such firm).
fn quote(s: &GameState, p: &P, firm_id: &str) -> Option<Quote> { tp::quote_now(s, p, firm_id) }

/// One deed's share of the closing (takeprivate.ts TakePrivateLeg).
struct Leg { bbl: String, address: String, price: f64, transfer_tax: f64, product: String, principal: f64, equity: f64 }
/// What a closing costs, as runClose reports it (takeprivate.ts TakePrivateTerms).
struct Terms { price: f64, premium: f64, real_estate: f64, closing: f64, tt: f64, loans: f64, /** paying its own loans off before their time */ early: f64, deposits: f64, need: f64, purse: f64, short: f64, legs: Vec<Leg>,
    /// the jobs that come with it, stopped ones too,, and the equity they ask of you as they are built (in `need`)
    jobs: usize, to_build: f64,
    /// what you have once it has closed: the cash, the balance on your line, and what the two would still raise with the new
    /// buildings behind the line (None where it does not close)
    after: Option<(f64, f64, f64)>,
    /// why the closing cannot go through: a deed nobody can convey, or a price its own cash covers
    blocked: Option<String> }
impl Terms {
    fn json(&self) -> Value {
        let legs: Vec<Value> = self.legs.iter().map(|l| serde_json::json!({ "bbl": l.bbl, "address": l.address, "price": n(l.price), "transferTax": n(l.transfer_tax),
            "product": l.product, "principal": n(l.principal), "equity": n(l.equity) })).collect();
        let mut v = serde_json::json!({ "price": n(self.price), "premium": n(self.premium), "realEstatePrice": n(self.real_estate), "closingCosts": n(self.closing),
            "transferTax": n(self.tt), "loans": n(self.loans), "prepay": n(self.early), "deposits": n(self.deposits), "need": n(self.need), "purse": n(self.purse), "short": n(self.short), "jobs": self.jobs, "toBuild": n(self.to_build), "legs": legs });
        if let Some((cash, line, left)) = self.after { v["after"] = serde_json::json!({ "cash": n(cash), "line": n(line), "left": n(left) }); }
        if let Some(why) = &self.blocked { v["blocked"] = Value::from(why.clone()); }
        v
    }
}
/// A number as JSON.stringify writes it (NaN and Infinity read null).
fn n(x: f64) -> Value { serde_json::to_value(x).unwrap_or(Value::Null) }

/// How a deed can be paid for, best first: the term desks that will size a loan on it (land at the land desks), the
/// cheapest all in first, and all cash last. (id, the equity it takes)
fn ways(s: &mut GameState, p: &P, bbl: &str, price: f64, land: bool, financing: &str) -> Vec<(String, f64)> {
    let mut loans: Vec<(f64, String, f64)> = Vec::new();
    if financing != "cash" {
        for pr in crate::month::quote::products() {
            if pr.mezz || pr.bridge { continue; }
            if if land { crate::month::quote::on_income(&pr) } else { !crate::month::quote::on_income(&pr) } { continue; }
            let q = crate::month::buy::buy_quote(s, p, bbl, price, pr.id, 1.0);
            if !(q.principal > 0.0) { continue; }
            let all_in = crate::month::buy::all_in_cost_pct(s, &crate::month::quote::product_by_id(pr.id).unwrap(), q.rate_pct);
            if all_in.is_finite() { loans.push((all_in, pr.id.to_string(), q.equity)); }
        }
    }
    loans.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut out: Vec<(String, f64)> = loans.into_iter().map(|x| (x.1, x.2)).collect();
    out.push(("cash".into(), crate::month::buy::buy_quote(s, p, bbl, price, "cash", 1.0).equity));
    out
}

/// takeprivate.ts allocate: the real-estate price across the deeds by value; the last takes the rounding.
fn allocate(q: &Quote, price: f64) -> Vec<f64> {
    let mut allocated = 0.0;
    let n = q.deed_rows.len();
    q.deed_rows.iter().enumerate().map(|(i, d)| {
        let share = if i == n - 1 { price - allocated } else { round(price * (d.2 / max(1.0, q.gross))) };
        allocated += share;
        share
    }).collect()
}

/// What stopped a closing: the money ran out, with this much raised in all by then, or it closes and leaves too little to
/// finish the jobs, with this much in all, or a deed nobody can convey, and why.
enum Stop { Short(f64), Equity(f64), Blocked(String) }
/// The deeds conveyed one after another on a copy of the state, each on the best loan its lender will really write, and in
/// cash where none will (a buyer with one loan refused pays that building off or borrows elsewhere; it does not lose the
/// firm). `drawn`: the cash and credit it took, the tenants' deposits that came with the deeds counted in.
struct Closing { cur: GameState, legs: Vec<Leg>, loans: f64, drawn: f64, stop: Option<Stop>,
    /// the equity its jobs under way ask of you once they are yours, after their new construction loans
    to_build: f64 }
fn close_deeds(mut cur: GameState, p: &P, q: &Quote, shares: &[f64], taxes: &[f64], jobs: &[GameStateCityJobsItem], financing: &str, unfunded: bool) -> Closing {
    let (cash0, loc0) = (cur.cash.0, cur.loc.balance.0);
    let drawn = |cur: &GameState| (cash0 - cur.cash.0) + (cur.loc.balance.0 - loc0);
    let raise = |cur: &mut GameState| { let mut snap = TownSnap::new(cur, p); let mut dv = DeskViews::new(p); crate::month::credit::fundable_now(cur, &mut dv, p, &mut snap, true) };
    let o = super::purchase::Opts { entity: true, no_exchange: false, receiver_for: None, unfunded };
    let (mut legs, mut loans, mut stop, mut to_build) = (Vec::new(), 0.0, None, 0.0);
    // its loans are paid off, on their own terms for paying early, as the seller of one building pays its own off
    if q.early > 0.0 {
        if unfunded { cur.cash.0 -= q.early; } else {
            let had = raise(&mut cur);
            let paid = { let mut snap = TownSnap::new(&cur, p); let mut dv = DeskViews::new(p); crate::month::credit::fund_and_book(&mut cur, &mut dv, p, &mut snap, q.early, "debtSvc", true, None) };
            if paid < q.early { return Closing { drawn: drawn(&cur), cur, legs, loans, stop: Some(Stop::Short(had)), to_build }; }
        }
    }
    'deeds: for (i, (bbl, address, _, land)) in q.deed_rows.iter().enumerate() {
        let (share, leg_tt) = (shares[i], taxes[i]);
        let mut refused = String::new();
        let mut paid = None;
        // (a site with a job on it is its new construction lender's to lend on)
        let job = jobs.iter().find(|j| j.bbl == *bbl);
        for (pick, equity) in ways(&mut cur, p, bbl, share, *land, if job.is_some() { "cash" } else { financing }) {
            // the tenants' deposits that come with the building are credited at the same table: a gap they cover is no gap
            let have = if unfunded { f64::INFINITY } else { raise(&mut cur) };
            let gap = max(0.0, equity - have).ceil();
            if gap > q.deposits { stop = Some(Stop::Short(drawn(&cur) + have)); break 'deeds; }
            let had = (gap > 0.0).then(|| (cur.clone(), drawn(&cur) + have));
            cur.cash.0 += gap;
            let r = super::purchase::execute_purchase(&mut cur, p, bbl, share, &pick, true, 1.0, &o);
            cur.cash.0 -= gap;
            match r {
                Ok(()) => {
                    if let Some((before, had)) = had.filter(|_| cur.cash.0 < 0.0) { cur = before; stop = Some(Stop::Short(had)); break 'deeds; }
                    paid = Some(equity);
                    break;
                }
                Err(e) => refused = e,
            }
        }
        let Some(equity) = paid else { stop = Some(Stop::Blocked(format!("{address} could not be transferred ({refused}). Nothing has closed."))); break };
        if leg_tt > 0.0 {
            if unfunded { cur.cash.0 -= leg_tt; } else {
                let had = drawn(&cur) + raise(&mut cur);
                let paid = { let mut snap = TownSnap::new(&cur, p); let mut dv = DeskViews::new(p); crate::month::credit::fund_and_book(&mut cur, &mut dv, p, &mut snap, leg_tt, "bought", true, Some(bbl)) };
                if paid < leg_tt { stop = Some(Stop::Short(had)); break; }
            }
            if let Some(h) = cur.holdings.get_mut(bbl) { h.costBasis = JsNum(h.costBasis.0 + leg_tt); }
        }
        if let Some(j) = job {
            match crate::month::takeover::assume_job(&mut cur, p, j) {
                Some(equity) => to_build += equity,
                // (a stopped one nobody will lend on is a site to clear)
                None if j.orphaned == Some(true) => {}
                None => { stop = Some(Stop::Blocked(format!("No lender will finance the rest of the job at {address}. Nothing has closed."))); break }
            }
        }
        let loan = cur.holdings.get(bbl).and_then(|h| h.loan.val());
        let principal = loan.map_or(0.0, |l| l.principal.0);
        let product = loan.map_or_else(|| "cash".to_string(), |l| l.product.clone());
        loans += principal;
        legs.push(Leg { bbl: bbl.clone(), address: address.clone(), price: share, transfer_tax: leg_tt, product, principal, equity });
    }
    let drawn = drawn(&cur);
    // no construction lender lends to a buyer that cannot put in its share (takeover.rs takeover_equity_need)
    if stop.is_none() && to_build > 0.0 && !unfunded {
        let have = max(0.0, raise(&mut cur) - crate::month::buy::held_by_raises(&cur, None));
        if have < to_build { stop = Some(Stop::Equity(drawn + have)); }
    }
    Closing { cur, legs, loans, drawn, stop, to_build }
}

/// takeprivate.ts runClose: the closing on a copy of the state. Ok(the state after) or Err((why, terms)). Short of money,
/// the same closing is run again unpaid, so the terms are what it takes, building by building, with its loans.
fn run_close(s: &GameState, p: &P, firm_id: &str, q: &Quote, price: f64, financing: &str) -> (Result<GameState, String>, Terms) {
    let px = max(0.0, round(price));
    let real_estate = max(0.0, px - q.cash + q.debt);
    if !(real_estate > 0.0) {
        let why = format!("That is less than the firm's {} of cash after its debt. Offer more than {}.", money(q.cash), in_full(q.cash - q.debt));
        let premium = if q.property_equity > 0.0 { (px - q.cash) / q.property_equity } else { 0.0 };
        let terms = Terms { price: px, premium, real_estate, closing: 0.0, tt: 0.0, loans: 0.0, early: 0.0, deposits: 0.0, need: 0.0, purse: 0.0, short: 0.0, to_build: 0.0, jobs: 0, legs: Vec::new(), after: None, blocked: Some(why.clone()) };
        return (Err(why), terms);
    }
    let shares = allocate(q, real_estate);
    let set: Vec<&str> = q.deed_rows.iter().map(|d| d.0.as_str()).collect();
    let mut cur = s.clone();
    let mut purse = { let mut snap = TownSnap::new(&cur, p); let mut dv = DeskViews::new(p); crate::month::credit::fundable_now(&mut cur, &mut dv, p, &mut snap, true) };
    // prepared(cloneState(s), set): the firm's own marketing withdrawn (TypeScript's clone carries no monthReserve)
    cur.monthReserve = None;
    cur.listings.retain(|l| !set.contains(&l.bbl.as_str()));
    cur.approaches = JsMap::of(cur.approaches.0.iter().filter(|(b, _)| !set.contains(&b.as_str())).cloned().collect());
    cur.portfolios = Some(cur.portfolios.take().unwrap_or_default().into_iter().filter(|x| x.player == Some(true) || !x.bbls.iter().any(|b| set.contains(&b.as_str()))).collect());
    // its construction loans are repaid with the rest of its debt, and its jobs become yours with their sites
    let mut jobs: Vec<GameStateCityJobsItem> = Vec::new();
    for j in cur.cityJobs.iter_mut().flatten().filter(|j| j.firmId.as_deref() == Some(firm_id) && set.contains(&j.bbl.as_str())) {
        jobs.push(j.clone());
        (j.debt, j.orphaned) = (Some(JsNum(0.0)), Some(true));
    }
    let rate = crate::month::firmplans::transfer_tax_rate(s);
    let taxes: Vec<f64> = q.deed_rows.iter().map(|d| round(d.2 * rate)).collect();
    let tt = taxes.iter().fold(0.0, |a, x| a + x);
    let closing = shares.iter().fold(0.0, |a, x| a + round(x * crate::month::tables::BUY_CLOSING));
    let before = cur.clone();
    let mut run = close_deeds(cur, p, q, &shares, &taxes, &jobs, financing, false);
    let mut short = 0.0;
    if let Some(Stop::Short(had) | Stop::Equity(had)) = run.stop {
        // (what the line lends moves as the loans and the buildings come on: the figure is what it was when the money ran out)
        // (and after a closing it counts what the buildings bought added)
        purse = if matches!(run.stop, Some(Stop::Equity(_))) { had } else { min(purse, had) };
        run = close_deeds(before, p, q, &shares, &taxes, &jobs, financing, true);
        if run.stop.is_none() { short = max(1.0, run.drawn + run.to_build - purse); }
    }
    let premium = if q.property_equity > 0.0 { (px - q.cash) / q.property_equity } else { 0.0 };
    let blocked = match run.stop { Some(Stop::Blocked(why)) => Some(why), _ => None };
    let (mut cur, loans, to_build) = (run.cur, run.loans, run.to_build);
    let mut terms = Terms { price: px, premium, real_estate, closing, tt, loans, early: q.early, deposits: q.deposits, need: run.drawn + to_build, purse, short, to_build, jobs: jobs.len(), legs: run.legs, after: None, blocked: blocked.clone() };
    if let Some(e) = blocked { return (Err(e), terms); }
    if short > 0.0 { return (Err("You cannot fund this closing. Nothing has closed.".into()), terms); }
    // the firm retired from the street: its deeds yours, its paper repaid at par, its shell cleared
    let ri = cur.rivals.iter().position(|x| x.id == firm_id).unwrap();
    cur.rivals[ri].bbls = Default::default();
    if let Some(cl) = cur.cityLoans.take() { cur.cityLoans = Some(JsMap::of(cl.0.into_iter().filter(|(_, x)| x.obligorId != firm_id).collect())); }
    cur.rivals[ri].lineBal = Some(JsNum(0.0));
    cur.rivals[ri].debt = JsNum(0.0);
    { let mut r = cur.rivals[ri].clone(); let v = r.cash.0; crate::month::firmend::close_record(&cur, &mut r, v, RecordEnd::TakenPrivate); cur.rivals[ri] = r; }
    { let mut r = cur.rivals[ri].clone(); let mut memo = crate::month::firmend::StreetMemo::new(); crate::month::firmend::spin_on_end(&mut cur, &mut r, &mut memo); cur.rivals[ri] = r; }
    let m = cur.month;
    {
        let r = &mut cur.rivals[ri];
        r.cash = JsNum(0.0); r.uncalled = Some(JsNum(0.0)); r.aum = Some(JsNum(0.0)); r.stressMs = Some(JsNum(0.0));
        r.heldSince = Some(JsMap::new());
        r.extendedTo = None; r.balloonSale = None; r.deliveredM = None;
        r.failedM = Some(m);
        r.endReason = Some(RivalEndReason::TakenPrivate);
        r.takenPrivateM = Some(m);
        r.epilogueM = Some(JsNum(-1.0));
    }
    let rec = TakePrivateRecord {
        m, firmId: firm_id.to_string(), name: q.name.clone(), capital: serde_json::from_value(Value::String(q.capital.clone())).ok(),
        deeds: JsNum(q.deed_rows.len() as f64), gross: JsNum(q.gross), debtRetired: JsNum(q.debt), cashAcquired: JsNum(q.cash), nav: JsNum(q.nav),
        premium: JsNum(premium), equityPrice: JsNum(px), realEstatePrice: JsNum(real_estate), closingCosts: JsNum(closing), transferTax: JsNum(tt),
        newLoans: JsNum(loans), situation: situation_str(q.situation).into(),
        bbls: Some(q.deed_rows.iter().map(|d| d.0.clone()).collect()),
    };
    let tpst = cur.takePrivate.get_or_insert_with(fresh_tp);
    tpst.done.get_or_insert_with(Vec::new).push(rec);
    if tpst.offer.as_ref().is_some_and(|o| o.firmId == firm_id) { tpst.offer = None; }
    for l in [&mut tpst.bids, &mut tpst.lapsed] { *l = l.take().map(|v| v.into_iter().filter(|b| b.firmId != firm_id).collect::<Vec<_>>()).filter(|v| !v.is_empty()); }
    let vs_nav = if q.property_equity > 0.0 { (premium - 1.0) * 100.0 } else { 0.0 };
    let n = q.deed_rows.len();
    let text = format!("{} is yours. {n} building{} appraised at {}, closed together: {} to the owners ({}% {} NAV, cash at par), {} of its debt repaid{}{}, {} closing costs and transfer tax.",
        q.name, if n == 1 { "" } else { "s" }, money(q.gross), money(px), crate::fmt::to_fixed(vs_nav.abs(), 0), if vs_nav >= 0.0 { "over" } else { "under" },
        money(q.debt), if q.early > 0.0 { format!(", {} in prepayment charges", money(q.early)) } else { String::new() }, if loans > 0.0 { format!(", {} of new mortgages", money(loans)) } else { String::new() }, money(closing + tt));
    news(&mut cur, NewsItemKind::Deal, text);
    let left = { let mut snap = TownSnap::new(&cur, p); let mut dv = DeskViews::new(p); crate::month::credit::fundable_now(&mut cur, &mut dv, p, &mut snap, true) };
    terms.after = Some((cur.cash.0, cur.loc.balance.0, left));
    (Ok(cur), terms)
}
/// `s.takePrivate ??= {}`
fn fresh_tp() -> GameStateTakePrivate { GameStateTakePrivate { offer: None, lastApproachM: None, cool: None, done: None, bids: None, lapsed: None } }
fn situation_str(x: Situation) -> &'static str { match x { Situation::Distressed => "distressed", Situation::Strained => "strained", Situation::Healthy => "healthy" } }

/// takeprivate.ts offerTakePrivate(s, parcels, firmId, price, financing): the money checked first; at or over the
/// ask the board takes the ask. Under it, it asks round first: a competitor that would pay more goes over you, by as little as
/// wins it, and closes next month unless you go over that. With nobody else, the board takes what beats its owners' other
/// choices (`Quote::keep`); under that it says no and hears nothing less than its ask for a year (two if an insult).
fn offer_take_private(s: &mut GameState, p: &P, firm_id: &str, price: f64, financing: &str) -> Outcome {
    let Some(q) = quote(s, p, firm_id) else { return Outcome::err("No such firm.") };
    if !q.available { return Outcome::err(q.why.clone().unwrap_or_default()); }
    let offered = round(price);
    if !(offered > 0.0) { return Outcome::err("Name a price."); }
    let struck = min(offered, q.ask);
    // (a board that turned you down still sells at its price: only less than that waits)
    if let Some(c) = q.cool.filter(|_| struck < q.ask) {
        return Outcome::err(format!("{} board turned you down. Below {}, no new talks before {}.", tp::poss(&q.name), in_full(q.ask), crate::month::econ::month_label(c)));
    }
    let standing = s.takePrivate.as_ref().and_then(|t| t.bids.as_ref()?.iter().find(|b| b.firmId == firm_id));
    if let Some(b) = standing.filter(|b| struck < q.ask && struck <= b.price.0) { return Outcome::err(format!("{} has bid {}. Offer more than that.", b.by, in_full(b.price.0))); }
    let done = match run_close(s, p, firm_id, &q, struck, financing) {
        (Ok(next), _) => Some(next),
        (Err(_), t) if t.short > 0.0 => return Outcome::err(format!("Closing needs {} from cash and your line of credit. You can raise {}, {} short.", money(t.need), money(t.purse), money(t.short))),
        // (a price under the cash the firm holds leaves nothing to pay for its buildings, so there is no such closing:
        // the board says no to it like any other under its ask)
        (Err(_), _) if struck < q.keep => None,
        (Err(e), _) => return Outcome::err(e),
    };
    if struck < q.ask {
        let ti = s.rivals.iter().position(|x| x.id == firm_id).unwrap();
        // (what the standing bidder keeps for its bid is there to raise it with)
        let stood = s.takePrivate.as_mut().and_then(|t| t.bids.take());
        if let (Some(t), Some(v)) = (s.takePrivate.as_mut(), stood.as_ref()) { t.bids = Some(v.iter().filter(|b| b.firmId != firm_id).cloned().collect()); }
        let others = crate::month::takeovers::most_others_pay(s, p, ti, &q);
        if stood.is_some() { s.takePrivate.as_mut().unwrap().bids = stood; }
        // it goes over you, over what the owners have without a sale, and over the next buyer's most, and no further
        let next = others.get(1).map_or(0.0, |x| x.1);
        let over = min(q.ask, (max(max(struck + 1.0, q.keep), next) / 1000.0).ceil() * 1000.0);
        if let Some(&(i, _)) = others.first().filter(|x| x.1 >= over) {
            s.monthReserve = None;
            let (m, by_id, by) = (s.month, s.rivals[i].id.clone(), s.rivals[i].name.clone());
            let need = crate::month::takeovers::bid_need(s, &q, over);
            let bid = GameStateTakePrivateBid { firmId: firm_id.to_string(), name: q.name.clone(), byId: by_id, by: by.clone(), price: JsNum(over), m, need: Some(JsNum(need)), why: None };
            crate::month::talklog::note_bid(s, &bid, "outbid", "overbid", Some(struck));
            let t = s.takePrivate.get_or_insert_with(fresh_tp);
            t.lapsed = t.lapsed.take().map(|v| v.into_iter().filter(|b| b.firmId != firm_id).collect::<Vec<_>>()).filter(|v| !v.is_empty());
            let bids = t.bids.get_or_insert_with(Vec::new);
            bids.retain(|b| b.firmId != firm_id);
            bids.push(bid);
            let text = format!("{by} bid {} for {}, over your {}. It closes next month unless you offer more.", in_full(over), q.name, in_full(struck));
            news(s, NewsItemKind::Info, text.clone());
            return Outcome { msg: Some(text), ret: Some(serde_json::json!({ "refused": true })), ..Default::default() };
        }
    }
    let Some(done) = done.filter(|_| struck >= q.keep) else {
        // a clone of the state the offer was made on (TypeScript's cloneState: no monthReserve)
        s.monthReserve = None;
        let insult = struck < q.ask * NEVER_INSULTING_SHARE;
        let m = s.month.0;
        let t = s.takePrivate.get_or_insert_with(fresh_tp);
        t.cool.get_or_insert_with(JsMap::new).set(firm_id, JsNum(m + if insult { 24.0 } else { 12.0 }));
        if insult { let tie = crate::month::takeover::tie(s, firm_id); tie.insults = JsNum(tie.insults.0 + 1.0); }
        if let Some(t) = s.takePrivate.as_mut() { if t.offer.as_ref().is_some_and(|o| o.firmId == firm_id) { t.offer = None; } }
        crate::month::talklog::note_talk(s, firm_id.to_string(), None, "shut", Some(struck), Some(q.ask), Some(m + if insult { 24.0 } else { 12.0 }));
        let pn = tp::poss(&q.name);
        // the board says what beats the offer
        let why = format!("Its owners would have {} {}.", in_full((q.keep / 1000.0).ceil() * 1000.0), if q.situation != Situation::Distressed { "without a sale" } else if s.rivals.iter().any(|r| r.id == firm_id && tp::time_to_sell(r)) { "from an ordinary sale of the buildings" } else { "from a quick sale of the buildings" });
        news(s, NewsItemKind::Info, format!("{pn} board rejected your {} offer. {why} No offer below its asking price for {}.", in_full(struck), if insult { "2 yr" } else { "1 yr" }));
        return Outcome {
            msg: Some(format!("Refused. {why} No offer below its asking price for {}.", if insult { "2 yr" } else { "1 yr" })),
            ret: Some(serde_json::json!({ "refused": true })), ..Default::default()
        };
    };
    *s = done;
    Outcome { msg: Some(format!("{} taken private: {} propert{}, {} for the equity.", q.name, q.deed_rows.len(), if q.deed_rows.len() == 1 { "y" } else { "ies" }, money(struck))), ..Default::default() }
}

/// takeprivate.ts takePrivateQuote(s, parcels, firmId), whole, as the screen reads it (null: no such firm). The
/// numbers are the month's quote (month/takeprivate.rs); each deed's rent, occupancy and deposits read off the
/// vessel it conveys on, as the TypeScript lists them; the ask's reason in its words.
fn quote_json(s: &GameState, p: &P, firm_id: &str) -> Value {
    let Some(r) = s.rivals.iter().find(|x| x.id == firm_id) else { return Value::Null };
    let Some(q) = quote(s, p, firm_id) else { return Value::Null };
    let mk = crate::month::land::market_of(&s.econ);
    let lp = crate::month::value::LandPx::new(&s.econ, mk.as_ref());
    let mut snap = TownSnap::new(s, p);
    let (mut noi, mut due) = (0.0, 0.0);
    let deeds: Vec<Value> = q.deed_rows.iter().map(|(bbl, address, value, land)| {
        let rec = lots::resolve_rec(p, s, &mut snap, bbl).expect("a quoted deed resolves");
        let grade = crate::month::mark::asset_grade(s, r, &rec);
        let (_, vessel) = crate::month::appraise::conveyed_deed(s, &lp, &rec, false, Some(grade));
        let dn = if *land { 0.0 } else { round(crate::month::holding::holding_noi_yr(&rec, &s.econ, &vessel, s.month.0)) };
        let occ = if *land { 0.0 } else { crate::month::appraise::held_occupancy(&rec, &s.econ, &vessel) };
        let dep = vessel.tenants.iter().fold(0.0, |a, t| a + t.deposit.map_or(0.0, |v| v.0));
        noi += dn;
        // parts past their life, at what replacing them costs: the appraisal allows for them, the closing does not pay for them
        if !*land { due += crate::month::devmonth::parts_past_due(s, &rec, &serde_json::from_value(serde_json::json!({ "bbl": bbl, "boughtM": s.month.0, "costBasis": 0, "loan": null, "condition": vessel.condition, "condIdx": vessel.cond_idx, "tenants": [], "cfHistory": [] })).expect("a building as it stands")).iter().fold(0.0, |a, x| a + x.1); }
        let job = tp::job_on(s, firm_id, bbl);
        let cls = if *land { Value::from("land") } else { serde_json::to_value(rec.class).unwrap_or(Value::Null) };
        serde_json::json!({ "bbl": bbl, "address": address, "cls": cls, "sf": if *land { n(0.0) } else { n(rec.bldgArea.0) }, "land": land,
            "work": job.map(|j| serde_json::json!({ "left": n(round(crate::month::orphans::to_finish(j))), "opensM": n(j.deliverM.0), "stopped": j.orphaned == Some(true),
                // what the town's builders would pay for it as it stands: most of what its owners ask over net worth
                "sells": n(q.deed_values.iter().find(|x| x.0 == *bbl).map_or(0.0, |x| x.1)) })),
            "value": n(*value), "noi": n(dn), "occ": n(occ), "deposits": n(dep) })
    }).collect();
    let premium = if q.property_equity > 0.0 { (q.ask - q.cash) / q.property_equity } else { 1.0 };
    let pct = |x: f64| format!("{}%", crate::fmt::to_fixed(x * 100.0, 0));
    let ask_why = if q.keep > q.nav && q.property_equity > 0.0 {
        format!("keeping the buildings, or selling them one by one, is worth {} to its owners, {} over equity at appraised value", money(q.reserve), pct(premium - 1.0))
    } else { match q.situation {
        Situation::Distressed => "in arrears: it asks appraised values less debt, plus cash".into(),
        Situation::Strained => "near its debt limits: it asks NAV (appraised values less debt, plus cash)".into(),
        Situation::Healthy => "its plans for the buildings are worth no more than appraised value: it asks NAV".into(),
    } };
    let mut v = serde_json::json!({ "firmId": firm_id, "name": q.name, "capital": q.capital, "available": q.available, "coolM": q.cool.map(n), "situation": situation_str(q.situation),
        "situationWhy": q.situation_why, "deeds": deeds, "gross": n(q.gross), "bookMark": n(q.book_mark), "debt": n(q.debt), "cash": n(q.cash),
        "propertyEquity": n(q.property_equity), "nav": n(q.nav), "keep": n(q.keep), "premium": n(premium), "askWhy": [ask_why], "ask": n(q.ask),
        "noi": n(noi), "deposits": n(q.deposits), "prepay": n(q.early), "apart": n(q.apart), "listed": q.on_sale, "listedAsk": n(q.on_sale_ask), "partsDue": n(due) });
    if let Some(w) = &q.why { v["why"] = Value::from(w.clone()); }
    v
}

/// takeprivate.ts takePrivateTerms(s, parcels, q, price, financing), with the quote the screen holds read afresh
/// from the firm's id (the screen's quote is takePrivateQuote on this same state): the closing run on a copy.
fn terms_json(s: &GameState, p: &P, firm_id: &str, price: f64, financing: &str) -> Value {
    let Some(q) = quote(s, p, firm_id) else { return Value::Null };
    run_close(s, p, firm_id, &q, price, financing).1.json()
}

/// WHAT THE PARTS WOULD FETCH: the firm bought on a copy by a buyer with the money, and a broker's listing priced on each
/// building as its new owner's (sales.rs best_bid_today, what the Sell page says of a building of yours), one at a time. A
/// project counts at what the town's builders would pay for it. The sum less selling costs, the debt and what paying it early costs, plus the cash, is
/// `net`. An appraisal is not a bid: 124 firms' best bids came to 75 to 82% of theirs (FINDINGS_DETAIL.md APPRAISAL-GAP-b).
fn parts_json(s: &GameState, p: &P, firm_id: &str) -> Value {
    let Some(q) = quote(s, p, firm_id) else { return Value::Null };
    let mut cur = s.clone();
    cur.cash = JsNum(max(0.0, cur.cash.0) + 10.0 * (q.gross + q.debt + max(0.0, q.cash)));
    let mut own = match run_close(&cur, p, firm_id, &q, q.ask, "cash") {
        (Ok(own), _) => own,
        (Err(why), _) => return serde_json::json!({ "bids": [], "net": 0, "why": why }),
    };
    let mut net = q.cash - q.debt - q.early;
    let bids: Vec<Value> = q.deed_rows.iter().map(|(bbl, _, value, _)| {
        let bid = if tp::job_on(s, firm_id, bbl).is_some() { q.deed_values.iter().find(|x| x.0 == *bbl).map_or(0.0, |x| x.1) } else {
            let rec = lots::resolve_rec(p, &own, &mut TownSnap::new(&own, p), bbl);
            rec.map_or(0.0, |rec| crate::month::sales::best_bid_today(&mut own, p, &rec, bbl, *value))
        };
        net += bid - crate::month::firmplans::street_sale_cost(bid, s);
        serde_json::json!({ "bbl": bbl, "bid": n(round(bid)) })
    }).collect();
    serde_json::json!({ "bids": bids, "net": n(round(net)) })
}

pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    Some(match name {
        "offerTakePrivate" => {
            let (id, px, fin) = (super::text(a, 0), num(a, 1), arg(a, 2).as_str().unwrap_or("cash").to_string());
            lots::with_parcels(|p| offer_take_private(s, p, &id, px, &fin))
        }
        "takePrivateQuote" => { let id = super::text(a, 0); let v = lots::with_parcels(|p| quote_json(s, p, &id)); Outcome { ret: Some(v), ..Default::default() } }
        "takePrivateParts" => { let id = super::text(a, 0); let v = lots::with_parcels(|p| parts_json(s, p, &id)); Outcome { ret: Some(v), ..Default::default() } }
        "takePrivateTerms" => {
            let (id, px, fin) = (super::text(a, 0), num(a, 1), arg(a, 2).as_str().unwrap_or("cash").to_string());
            let v = lots::with_parcels(|p| terms_json(s, p, &id, px, &fin));
            Outcome { ret: Some(v), ..Default::default() }
        }
        _ => return None,
    })
}
