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
use super::{arg, num, Outcome};

type P = JsMap<ParcelRecord>;
fn money(x: f64) -> String { tp::money(x) }
fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}
/// acquire.ts NEVER_INSULTING_SHARE
const NEVER_INSULTING_SHARE: f64 = 0.90;

/// takeprivate.ts takePrivateQuote on the state as it stands (None: no such firm).
fn quote(s: &GameState, p: &P, firm_id: &str) -> Option<Quote> {
    let r = s.rivals.iter().find(|x| x.id == firm_id)?;
    let mk = crate::month::land::market_of(&s.econ);
    let lp = crate::month::value::LandPx::new(&s.econ, mk.as_ref());
    let snap = std::cell::RefCell::new(TownSnap::new(s, p));
    let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
    Some(tp::take_private_quote(s, &lp, &recs, mk.as_ref(), r))
}

/// One deed's share of the closing (takeprivate.ts TakePrivateLeg).
struct Leg { bbl: String, address: String, price: f64, transfer_tax: f64, product: String, principal: f64, equity: f64 }
/// What a closing costs, as runClose reports it (takeprivate.ts TakePrivateTerms).
struct Terms { price: f64, premium: f64, real_estate: f64, closing: f64, tt: f64, loans: f64, deposits: f64, need: f64, purse: f64, short: f64, legs: Vec<Leg> }
impl Terms {
    fn json(&self) -> Value {
        let legs: Vec<Value> = self.legs.iter().map(|l| serde_json::json!({ "bbl": l.bbl, "address": l.address, "price": n(l.price), "transferTax": n(l.transfer_tax),
            "product": l.product, "principal": n(l.principal), "equity": n(l.equity) })).collect();
        serde_json::json!({ "price": n(self.price), "premium": n(self.premium), "realEstatePrice": n(self.real_estate), "closingCosts": n(self.closing),
            "transferTax": n(self.tt), "loans": n(self.loans), "deposits": n(self.deposits), "need": n(self.need), "purse": n(self.purse), "short": n(self.short), "legs": legs })
    }
}
/// A number as JSON.stringify writes it (NaN and Infinity read null).
fn n(x: f64) -> Value { serde_json::to_value(x).unwrap_or(Value::Null) }

/// takeprivate.ts bestProduct: the cheapest all-in term desk that will size a loan on the deed (land to the land
/// desks), else cash. (id, equity)
fn best_product(s: &mut GameState, p: &P, bbl: &str, price: f64, land: bool) -> (String, f64) {
    let cash = crate::month::buy::buy_quote(s, p, bbl, price, "cash", 1.0);
    let (mut id, mut equity, mut best) = ("cash".to_string(), cash.equity, f64::INFINITY);
    for pr in crate::month::quote::products() {
        if pr.mezz || pr.bridge { continue; }
        if if land { crate::month::quote::on_income(&pr) } else { !crate::month::quote::on_income(&pr) } { continue; }
        let q = crate::month::buy::buy_quote(s, p, bbl, price, pr.id, 1.0);
        if !(q.principal > 0.0) { continue; }
        let all_in = crate::month::buy::all_in_cost_pct(s, &crate::month::quote::product_by_id(pr.id).unwrap(), q.rate_pct);
        if all_in < best { best = all_in; id = pr.id.to_string(); equity = q.equity; }
    }
    (id, equity)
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

/// takeprivate.ts runClose: the closing on a copy of the state. Ok(the state after) or Err((why, terms)).
fn run_close(s: &GameState, p: &P, firm_id: &str, q: &Quote, price: f64, financing: &str) -> (Result<GameState, String>, Terms) {
    let px = max(0.0, round(price));
    let real_estate = max(0.0, px - q.cash + q.debt);
    let shares = allocate(q, real_estate);
    let set: Vec<&str> = q.deed_rows.iter().map(|d| d.0.as_str()).collect();
    let mut cur = s.clone();
    let purse = { let mut snap = TownSnap::new(&cur, p); let mut dv = DeskViews::new(p); crate::month::credit::fundable_now(&mut cur, &mut dv, p, &mut snap, true) };
    // prepared(cloneState(s), set): the firm's own marketing withdrawn (TypeScript's clone carries no monthReserve)
    cur.monthReserve = None;
    cur.listings.retain(|l| !set.contains(&l.bbl.as_str()));
    cur.approaches = JsMap::of(cur.approaches.0.iter().filter(|(b, _)| !set.contains(&b.as_str())).cloned().collect());
    cur.portfolios = Some(cur.portfolios.take().unwrap_or_default().into_iter().filter(|x| x.player == Some(true) || !x.bbls.iter().any(|b| set.contains(&b.as_str()))).collect());
    let cash0 = cur.cash.0;
    let loc0 = cur.loc.balance.0;
    let rate = crate::month::firmplans::transfer_tax_rate(s);
    let (mut loans, mut tt, mut closing, mut est_need) = (0.0, 0.0, 0.0, 0.0);
    let mut legs: Vec<Leg> = Vec::new();
    let mut err: Option<String> = None;
    for (i, (bbl, address, value, land)) in q.deed_rows.iter().enumerate() {
        let share = shares[i];
        let leg_tt = round(value * rate);
        tt += leg_tt;
        closing += round(share * crate::month::tables::BUY_CLOSING);
        if err.is_some() {
            let e = crate::month::buy::buy_quote(&mut cur, p, bbl, share, "cash", 1.0).equity;
            est_need += e + leg_tt;
            legs.push(Leg { bbl: bbl.clone(), address: address.clone(), price: share, transfer_tax: leg_tt, product: "cash".into(), principal: 0.0, equity: e });
            continue;
        }
        let (pick, pick_equity) = if financing == "cash" {
            ("cash".to_string(), crate::month::buy::buy_quote(&mut cur, p, bbl, share, "cash", 1.0).equity)
        } else { best_product(&mut cur, p, bbl, share, *land) };
        let o = super::purchase::Opts { entity: true, no_exchange: false, receiver_for: None };
        if let Err(e) = super::purchase::execute_purchase(&mut cur, p, bbl, share, &pick, true, 1.0, &o) {
            err = Some(format!("{address} could not be transferred ({e}). Nothing has closed."));
            est_need += pick_equity + leg_tt;
            legs.push(Leg { bbl: bbl.clone(), address: address.clone(), price: share, transfer_tax: leg_tt, product: pick, principal: 0.0, equity: pick_equity });
            continue;
        }
        if leg_tt > 0.0 {
            let paid = { let mut snap = TownSnap::new(&cur, p); let mut dv = DeskViews::new(p); crate::month::credit::fund_and_book(&mut cur, &mut dv, p, &mut snap, leg_tt, "bought", true, Some(bbl)) };
            if paid < leg_tt { err = Some(format!("You could not pay the transfer tax on {address}. Nothing has closed.")); }
            if let Some(h) = cur.holdings.get_mut(bbl) { h.costBasis = JsNum(h.costBasis.0 + leg_tt); }
        }
        let loan = cur.holdings.get(bbl).and_then(|h| h.loan.val());
        let principal = loan.map_or(0.0, |l| l.principal.0);
        let product = loan.map_or_else(|| "cash".to_string(), |l| l.product.clone());
        loans += principal;
        legs.push(Leg { bbl: bbl.clone(), address: address.clone(), price: share, transfer_tax: leg_tt, product, principal, equity: pick_equity });
    }
    let drawn = (cash0 - cur.cash.0) + (cur.loc.balance.0 - loc0) + q.deposits;
    let need = if err.is_some() { max(est_need + drawn, purse + 1.0) } else { drawn };
    let premium = if q.property_equity > 0.0 { (px - q.cash) / q.property_equity } else { 0.0 };
    let terms = Terms { price: px, premium, real_estate, closing, tt, loans, deposits: q.deposits, need, purse,
        short: if err.is_some() { max(1.0, need - purse) } else { 0.0 }, legs };
    if let Some(e) = err { return (Err(e), terms); }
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
    };
    let tpst = cur.takePrivate.get_or_insert_with(fresh_tp);
    tpst.done.get_or_insert_with(Vec::new).push(rec);
    if tpst.offer.as_ref().is_some_and(|o| o.firmId == firm_id) { tpst.offer = None; }
    let vs_nav = if q.property_equity > 0.0 { (premium - 1.0) * 100.0 } else { 0.0 };
    let n = q.deed_rows.len();
    let text = format!("{} is yours. {n} building{} appraised at {} came across in one closing: {} to the owners ({}% {} NAV, cash at par); {} of their debt repaid{}; {} closing costs and transfer tax.",
        q.name, if n == 1 { "" } else { "s" }, money(q.gross), money(px), crate::fmt::to_fixed(vs_nav.abs(), 0), if vs_nav >= 0.0 { "over" } else { "under" },
        money(q.debt), if loans > 0.0 { format!(", {} of new mortgages", money(loans)) } else { String::new() }, money(closing + tt));
    news(&mut cur, NewsItemKind::Deal, text);
    (Ok(cur), terms)
}
/// `s.takePrivate ??= {}`
fn fresh_tp() -> GameStateTakePrivate { GameStateTakePrivate { offer: None, lastApproachM: None, cool: None, done: None } }
fn situation_str(x: Situation) -> &'static str { match x { Situation::Distressed => "distressed", Situation::Strained => "strained", Situation::Healthy => "healthy" } }

/// takeprivate.ts offerTakePrivate(s, parcels, firmId, price, financing): the money checked first; at or over the
/// ask the board takes the ask; under it the board says no and will not take the call for a year (two if an insult).
fn offer_take_private(s: &mut GameState, p: &P, firm_id: &str, price: f64, financing: &str) -> Outcome {
    let Some(q) = quote(s, p, firm_id) else { return Outcome::err("No such firm.") };
    if !q.available { return Outcome::err(q.why.clone().unwrap_or_default()); }
    let offered = round(price);
    if !(offered > 0.0) { return Outcome::err("Name a price."); }
    let struck = min(offered, q.ask);
    let done = match run_close(s, p, firm_id, &q, struck, financing) {
        (Ok(next), _) => next,
        (Err(e), t) => return Outcome::err(if t.short > 0.0 {
            format!("The closing needs {} from cash and your line of credit and you can raise {}. You are {} short.", money(t.need), money(t.purse), money(t.short))
        } else { e }),
    };
    if struck < q.ask {
        // a clone of the state the offer was made on (TypeScript's cloneState: no monthReserve)
        s.monthReserve = None;
        let insult = struck < q.ask * NEVER_INSULTING_SHARE;
        let m = s.month.0;
        let t = s.takePrivate.get_or_insert_with(fresh_tp);
        t.cool.get_or_insert_with(JsMap::new).set(firm_id, JsNum(m + if insult { 24.0 } else { 12.0 }));
        if insult { let tie = crate::month::takeover::tie(s, firm_id); tie.insults = JsNum(tie.insults.0 + 1.0); }
        if let Some(t) = s.takePrivate.as_mut() { if t.offer.as_ref().is_some_and(|o| o.firmId == firm_id) { t.offer = None; } }
        let pn = tp::poss(&q.name);
        news(s, NewsItemKind::Info, if insult {
            format!("{pn} board rejected your {} bid as a lowball (ask {}).", money(struck), money(q.ask))
        } else { format!("{pn} board rejected {} (ask {}). No new talks for a year.", money(struck), money(q.ask)) });
        return Outcome {
            msg: Some(if insult { "Thrown out, and they will remember it." } else { "Refused. The board will not talk again for a year." }.into()),
            ret: Some(serde_json::json!({ "refused": true })), ..Default::default()
        };
    }
    *s = done;
    Outcome { msg: Some(format!("{} taken private: {} building{}, {} for the equity.", q.name, q.deed_rows.len(), if q.deed_rows.len() == 1 { "" } else { "s" }, money(struck))), ..Default::default() }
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
    let mut noi = 0.0;
    let deeds: Vec<Value> = q.deed_rows.iter().map(|(bbl, address, value, land)| {
        let rec = lots::resolve_rec(p, s, &mut snap, bbl).expect("a quoted deed resolves");
        let grade = crate::month::mark::asset_grade(r, &rec);
        let (_, vessel) = crate::month::appraise::conveyed_deed(s, &lp, &rec, false, Some(grade));
        let dn = if *land { 0.0 } else { round(crate::month::holding::holding_noi_yr(&rec, &s.econ, &vessel, s.month.0)) };
        let occ = if *land { 0.0 } else { crate::month::appraise::held_occupancy(&rec, &s.econ, &vessel) };
        let dep = vessel.tenants.iter().fold(0.0, |a, t| a + t.deposit.map_or(0.0, |v| v.0));
        noi += dn;
        let cls = if *land { Value::from("land") } else { serde_json::to_value(rec.class).unwrap_or(Value::Null) };
        serde_json::json!({ "bbl": bbl, "address": address, "cls": cls, "sf": if *land { n(0.0) } else { n(rec.bldgArea.0) }, "land": land,
            "value": n(*value), "noi": n(dn), "occ": n(occ), "deposits": n(dep) })
    }).collect();
    let premium = if q.property_equity > 0.0 { (q.ask - q.cash) / q.property_equity } else { 1.0 };
    let pct = |x: f64| format!("{}%", crate::fmt::to_fixed(x * 100.0, 0));
    let ask_why = if q.keep > q.nav && q.property_equity > 0.0 {
        format!("keeping the buildings is worth {} to it (its own plans for them, the tax on a sale and the cost of selling), {} over the equity at appraised value", money(q.reserve), pct(premium - 1.0))
    } else { match q.situation {
        Situation::Distressed => "in arrears: it would take the best bid for each building, but not less for the company than its buildings list at".into(),
        Situation::Strained => "near its limits: it must sell, and sells at NAV (the appraised values less the debt, plus the cash)".into(),
        Situation::Healthy => "its own plans for the buildings are worth no more than their appraised value: it sells at NAV".into(),
    } };
    let mut v = serde_json::json!({ "firmId": firm_id, "name": q.name, "capital": q.capital, "available": q.available, "situation": situation_str(q.situation),
        "situationWhy": q.situation_why, "deeds": deeds, "gross": n(q.gross), "bookMark": n(q.book_mark), "debt": n(q.debt), "cash": n(q.cash),
        "propertyEquity": n(q.property_equity), "nav": n(q.nav), "keep": n(q.keep), "premium": n(premium), "askWhy": [ask_why], "ask": n(q.ask),
        "noi": n(noi), "deposits": n(q.deposits) });
    if let Some(w) = &q.why { v["why"] = Value::from(w.clone()); }
    v
}

/// takeprivate.ts takePrivateTerms(s, parcels, q, price, financing), with the quote the screen holds read afresh
/// from the firm's id (the screen's quote is takePrivateQuote on this same state): the closing run on a copy.
fn terms_json(s: &GameState, p: &P, firm_id: &str, price: f64, financing: &str) -> Value {
    let Some(q) = quote(s, p, firm_id) else { return Value::Null };
    run_close(s, p, firm_id, &q, price, financing).1.json()
}

pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    Some(match name {
        "offerTakePrivate" => {
            let (id, px, fin) = (super::text(a, 0), num(a, 1), arg(a, 2).as_str().unwrap_or("cash").to_string());
            lots::with_parcels(|p| offer_take_private(s, p, &id, px, &fin))
        }
        "takePrivateQuote" => { let id = super::text(a, 0); let v = lots::with_parcels(|p| quote_json(s, p, &id)); Outcome { ret: Some(v), ..Default::default() } }
        "takePrivateTerms" => {
            let (id, px, fin) = (super::text(a, 0), num(a, 1), arg(a, 2).as_str().unwrap_or("cash").to_string());
            let v = lots::with_parcels(|p| terms_json(s, p, &id, px, &fin));
            Outcome { ret: Some(v), ..Default::default() }
        }
        _ => return None,
    })
}
