//! YOUR PURCHASE (actions.ts executePurchase): a deed bought at a price, all cash or on a desk's loan, from a firm,
//! a desk's REO book, a private holder or the register; the fund's share and your own, the paper that comes with it
//! (its roll, or one drawn), the 1031 it completes, a half-built job taken over, and the tape. Refused where the
//! vehicle's GP advance would pass its LPA's cap (fund.ts withinAdvanceCap).
use serde_json::Value;
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use crate::month::tables as T;
use crate::month::lots::{self, TownSnap};
use crate::month::streetmonth::DeskViews;
use crate::month::{buy, credit, fund, quote as qt, playerquote as pq, takeover};
use super::{advance_cap_refusal, Outcome};

fn arg_str(a: &[Value], i: usize) -> &str { a.get(i).and_then(Value::as_str).unwrap_or("") }
fn arg_num(a: &[Value], i: usize) -> Option<f64> { a.get(i).and_then(Value::as_f64) }
fn arg_bool(a: &[Value], i: usize) -> bool { a.get(i).and_then(Value::as_bool).unwrap_or(false) }
fn arg_obj(a: &[Value], i: usize) -> &Value { a.get(i).unwrap_or(&Value::Null) }

fn money(x: f64) -> String { crate::month::demand::money(x) }
fn pct(x: f64) -> String { crate::fmt::number_to_string(round(x * 100.0)) }
fn owner_of(s: &GameState, bbl: &str) -> Option<usize> { crate::state::firm_of(&s.rivals, bbl) }
fn cond_grade(idx: f64) -> &'static str { for &(g, lo) in T::COND_BANDS { if idx >= lo { return g; } } "obsolete" }
pub(super) fn fundable(s: &mut GameState, p: &JsMap<ParcelRecord>) -> f64 {
    let mut dv = DeskViews::new(p);
    let mut snap = TownSnap::new(s, p);
    credit::fundable_now(s, &mut dv, p, &mut snap, true)
}

/// executePurchase's entity-deal terms (takeprivate.ts, portfoliosale.ts).
#[derive(Clone, Debug, Default)]
pub struct Opts { pub entity: bool, pub no_exchange: bool, pub receiver_for: Option<String>,
    /// Priced, not paid: what the owner lacks is left as cash below zero, on a copy that is thrown away (takeprivate.rs
    /// counts what a closing takes this way). Its lenders read a net worth that is no richer for it.
    pub unfunded: bool }

/// actions.ts executePurchase: refused, the state is as it was handed (with what reading it wrote, as TS's).
#[allow(clippy::too_many_arguments)]
pub fn execute_purchase(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, price: f64, product: &str, off_market: bool, lev: f64, o: &Opts) -> Result<(), String> {
    let next = uncapped(s, p, bbl, price, product, off_market, lev, o)?;
    if let Some(why) = advance_cap_refusal(s, &next) { return Err(why); }
    *s = next;
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn uncapped(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, price: f64, product: &str, off_market: bool, lev: f64, o: &Opts) -> Result<GameState, String> {
    if !price.is_finite() || price <= 0.0 { return Err("Enter a positive purchase price.".into()); }
    let financing = if product == "cash" { None } else {
        let Some(prod) = qt::product_by_id(product) else { return Err("Choose an available lender.".into()) };
        if prod.mezz { return Err("A mezzanine loan comes after the mortgage. Close first, then use Place mezz.".into()); }
        Some(prod)
    };
    let entity = o.entity;
    if s.cityGroundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some()) { return Err("That land is under a ground lease. Not for sale fee simple.".into()); }
    if crate::month::listings::is_civic_land(s, bbl) { return Err("The city took that lot for a public project. Not for sale.".into()); }
    let Some(rec) = ({ let mut snap = TownSnap::new(s, p); lots::resolve_rec(p, s, &mut snap, bbl) }) else { return Err("Unknown parcel.".into()) };
    if s.holdings.get(bbl).is_some() { return Err("You already own it.".into()); }
    if s.merged.as_ref().is_some_and(|m| m.get(bbl).is_some()) { return Err("That lot is part of a larger site now. Not for sale on its own.".into()); }
    if s.cityJobs.iter().flatten().any(|j| j.bbl == bbl && j.orphaned != Some(true)) {
        return Err("Another owner is building here. Not for sale until the job completes or goes to a receiver.".into());
    }
    // (a sale the owner does not choose, its lender's or a court's, ends the contract)
    if !s.listings.iter().any(|l| l.bbl == bbl && (l.distress == Some(true) || l.receiverFor.is_some())) && o.receiver_for.is_none() {
        if let Some(pl) = crate::month::firmreview::under_contract(s, bbl) { return Err(crate::month::firmreview::contract_answer(s, pl)); }
    }
    // (a price you agreed before its owner was sold stands, and so does a court's or a lender's sale)
    if !entity && o.receiver_for.is_none() && !s.talks.as_ref().and_then(|t| t.get(bbl)).is_some_and(|t| t.agreed == Some(true)) {
        if let Some(why) = crate::month::takeovers::sold_answer(s, bbl) { return Err(why); }
    }
    if let Some(why) = crate::month::winddown::not_back_to_you(s, bbl, price).filter(|_| !entity) { return Err(why); }
    let bq = buy::buy_quote(s, p, bbl, price, product, lev);
    let split = if entity { 0.0 } else { buy::fund_split_of(s, p, bbl, price) };
    let from_fund = split >= 1.0;
    let co_share = if split > 0.0 && split < 1.0 { split } else { 0.0 };
    if let Some(prod) = financing.filter(|_| !(bq.principal > 0.0)) {
        if bq.cash_short > 0.0 { return Err(format!("{} Pay all cash or try another lender.", crate::month::liquid::words(&prod, bq.cash_short))); }
        let mn = qt::loan_min(s, &prod);
        let why = if mn > 0.0 && price * pq::stated_ltv(s, &prod, None, None, qt::LossAt::default(), 1.0) < mn {
            format!("Their minimum loan is {}; this building is too small. ", money(mn))
        } else if !qt::window_open(s, &prod) { "They are not lending this month. ".to_string() } else { "The building does not meet their lending terms. ".to_string() };
        // (some months a bank has nothing left to lend on any building: blamed on the building, it sent the player to look for another)
        let short = Some(bq.bind).filter(|b| matches!(*b, "capital" | "borrower" | "year")).and_then(|_| pq::concentration_room_why(s, &prod, Some(rec.class.as_str()), None).3);
        let why = short.map_or(why, |(_, w)| format!("{w}. "));
        return Err(format!("{} will not lend on this deal. {why}Pay all cash or try another lender.", prod.lender));
    }
    let raise = if from_fund { 0.0 } else { fundable(s, p) };
    let mut sq = buy::split_cheques(s, bq.equity, split, raise);
    if let Some(why) = crate::month::fundlimits::buy_refusal(s, p, &rec, sq.fund_part) { return Err(why); }
    // (a deal its limits keep the fund out of is no conflict)
    if crate::month::fundlimits::buy_refusal(s, p, &rec, bq.equity).is_some() { sq.entitled = 0.0; }
    if sq.fund_short {
        return Err(if co_share != 0.0 { format!("The fund's {}% of this deal is {}, more than its cash and uncalled commitments.", pct(co_share), money(sq.fund_part)) }
            else { format!("This deal needs {} from the fund, more than its cash and uncalled commitments.", money(bq.equity)) });
    }
    if sq.sponsor_short && !o.unfunded {
        let purse = fundable(s, p);
        return Err(if co_share != 0.0 { format!("Your {}% of this deal is {} and you can raise {} from cash and your line of credit.", pct(1.0 - co_share), money(sq.sponsor_part), money(purse)) }
            else { format!("This deal needs {} {} and you can raise {} from cash and your line of credit.", money(bq.equity), if product == "cash" { "in cash" } else { "of equity" }, money(purse)) });
    }
    let mut next = s.clone();
    // actions.ts clone: a clone carries none of the month's noted reserves (GameState.monthReserve; types.ts cloneStateRaw)
    next.monthReserve = None;
    let n = &mut next;
    if sq.fund_part > 0.0 && n.fund.as_ref().and_then(|f| f.val()).is_some() {
        let m = n.month;
        let f = n.fund.as_mut().unwrap().val_mut().unwrap();
        let call = max(0.0, min(f.uncalled.0, sq.fund_part - f.cash.0));
        if call > 0.0 {
            fund::call_lp(f, call, m, Some(bbl));
            fund::log_books(n, "lpCalled", call);
        }
        fund::move_fund_cash(n.fund.as_mut().unwrap().val_mut().unwrap(), -sq.fund_part, "purchase");
    }
    if o.unfunded { n.cash.0 -= sq.sponsor_part.ceil(); }
    else if !from_fund { let mut dv = DeskViews::new(p); let mut snap = TownSnap::new(n, p); credit::fund_cash_need(n, &mut dv, p, &mut snap, sq.sponsor_part, true); }
    // (what the loan costs: its points and, on a floating one, its rate cap)
    let points_fee = bq.points_fee + bq.cap_premium;
    if co_share != 0.0 {
        let fund_pts = round(points_fee * co_share);
        fund::log_books_deed(n, "bought", sq.fund_part - fund_pts, bbl, true);
        fund::log_books_deed(n, "bought", sq.sponsor_part + bq.deposits - (points_fee - fund_pts), bbl, false);
        if !entity { buy::credit_broker_fee(n, bbl); }
        if fund_pts > 0.0 { fund::log_books_deed(n, "debtSvc", fund_pts, bbl, true); }
        if points_fee - fund_pts > 0.0 { fund::log_books_deed(n, "debtSvc", points_fee - fund_pts, bbl, false); }
    } else {
        fund::log_books_deed(n, "bought", bq.equity + bq.deposits - points_fee, bbl, from_fund);
        if !entity { buy::credit_broker_fee(n, bbl); }
        if points_fee > 0.0 { fund::log_books_deed(n, "debtSvc", points_fee, bbl, from_fund); }
    }
    if from_fund && bq.deposits > 0.0 {
        if let Some(f) = n.fund.as_mut().and_then(|f| f.val_mut()) { f.deedSettled = Some(JsNum(f.deedSettled.map_or(0.0, |v| v.0) - bq.deposits)); }
    }
    {
        let seller = owner_of(n, bbl);
        let desk_took = o.receiver_for.is_some() && seller.is_some_and(|i| n.rivals[i].failedM.is_some());
        if desk_took {
            let i = seller.unwrap();
            let mut r = n.rivals[i].clone();
            r.bbls.retain(|b| b != bbl);
            crate::month::firmops::forget_deed(Some(n), &mut r, bbl);
            n.rivals[i] = r;
        }
        if let Some(i) = seller.filter(|_| !desk_took) {
            let town = crate::month::maturities::Town::new(n, p);
            let mut memo = crate::month::firmend::StreetMemo::new();
            crate::month::transfer::firm_sells(n, &town, i, bbl, price, false, Some(&rec), &mut memo);
        } else if o.receiver_for.is_some() || n.listings.iter().any(|l| l.bbl == bbl && l.receiverFor.is_some()) {
        } else {
            crate::month::transfer::owner_sells(n, p, bbl, price);
        }
    }
    crate::month::orphans::release_frame(n, bbl, 0.0);
    crate::month::playernotes::clear_rival_claims(n, bbl);
    if let Some(i) = owner_of(s, bbl) { let id = s.rivals[i].id.clone(); takeover::tie(n, &id).deals.0 += 1.0; }
    if let Some(d) = n.deedCond.as_mut() { d.remove(bbl); }
    if let Some(d) = n.deedWorks.as_mut() { d.remove(bbl); }
    let grade0 = crate::month::flats::grade_of(s, &rec);
    let cond_idx0 = crate::month::holding::deed_idx(s, &rec);
    let ops = s.opsPolicy.as_ref();
    let mut hj = serde_json::json!({
        "bbl": bbl, "boughtM": n.month.0, "costBasis": price + crate::month::closingcost::paid(&n, price), "assessed": price, "loan": null,
        "condition": grade0, "condIdx": cond_idx0,
        "service": ops.map_or(0.0, |o| o.service.0), "stance": ops.and_then(|o| o.stance).map_or(0.0, |v| v.0), "plan": ops.map_or(1.0, |o| o.plan.0),
        "svcIdx": crate::month::leasedesk::SVC_START, "tenants": [], "cfHistory": [],
    });
    if crate::month::playernotes::auto_lease_on_close(s) { hj["autoLease"] = Value::Bool(true); }
    if let Some(m) = s.minLeaseDefault.filter(|v| v.0 != 0.0 && !v.0.is_nan()) { hj["minLeaseSf"] = serde_json::json!(m.0); }
    if from_fund { hj["fundOwned"] = Value::Bool(true); }
    if co_share != 0.0 { hj["fundShare"] = serde_json::json!(co_share); }
    if s.landmarks.as_ref().is_some_and(|l| l.get(bbl).is_some()) { hj["landmarked"] = Value::Bool(true); }
    let mut holding: Holding = serde_json::from_value(hj).expect("a holding");
    // the numbers on the struct, not through JSON (a NaN stays a number, as TypeScript keeps it)
    holding.condIdx = Some(JsNum(cond_idx0));
    holding.costBasis = JsNum(price + crate::month::closingcost::paid(&n, price));
    holding.assessed = Some(JsNum(price + crate::month::appraise::ground_on(n, &rec).pv));
    if let Some(prod) = financing {
        // THE LOAN QUOTED IS THE LOAN SIGNED. It was sized again here, after the sale had moved the seller's books, its
        // lenders' and yours: a seller's bank that took a loss at this very table then refused you the loan it had quoted,
        // and a rate could move by a few hundredths.
        let grade = buy::conveyed_grade(s, &rec, bbl);
        let loan = crate::month::balloon::write_note(n, &prod, bq.uw_basis, bq.uw_noi, Some(grade), Some(rec.class.as_str()), bq.principal, bq.rate_pct, &bq.offers);
        crate::month::lenderfile::note_borrowed(n, prod.lender, loan.balance.0);
        holding.loan = crate::state::Nullable::Val(loan);
    }
    if !entity && !from_fund && !o.no_exchange {
        let px = if co_share != 0.0 { round(price * (1.0 - co_share)) } else { price };
        let mut h2 = holding.clone();
        apply_exchange_with(n, &mut h2, px, &rec.address);
        holding = h2;
    }
    let was_listing = s.listings.iter().find(|l| l.bbl == bbl).cloned();
    let was_distress = was_listing.as_ref().is_some_and(|l| l.distress == Some(true));
    if was_distress && rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 {
        let ci = max(0.30, holding.condIdx.map_or(0.7, |v| v.0) - 0.10);
        holding.condIdx = Some(JsNum(ci));
        holding.condition = serde_json::from_value(serde_json::json!(cond_grade(ci))).expect("a grade");
    }
    {
        let held = { let mut snap = TownSnap::new(n, p); crate::month::owners::named_on(n, p, &mut snap, bbl) };
        if let Some(h) = held.filter(|h| h.kind != SellerKind::Lender) { takeover::credit_holder(n, &h.id); }
    }
    // the paper: the listing's disclosed roll, else an approach the owner did not refuse
    enum Paper { L(Listing), A(Approach) }
    let paper = match &was_listing {
        Some(l) if l.roll.is_some() || l.occ.is_some() => Some(Paper::L(l.clone())),
        _ => n.approaches.get(bbl).filter(|a| !a.refused && (a.roll.is_some() || a.occ.is_some())).cloned().map(Paper::A),
    };
    if let Some(pp) = &paper {
        let (roll, occ, res, cond, ci) = match pp {
            Paper::L(l) => (l.roll.clone(), l.occ, l.resRentPsf, l.cond, l.condIdx),
            Paper::A(a) => (a.roll.clone(), a.occ, a.resRentPsf, a.cond, a.condIdx),
        };
        // (whoever is there on the day of the closing, not on the day the roll was handed over)
        holding.tenants = crate::month::leasingmonth::current_roll(n, &rec).map(|mut t| { t.retain(|t| t.endM.0 >= n.month.0); t }).or(roll).unwrap_or_default();
        if let Some(o) = occ { holding.occ = Some(o); }
        if let Some(r) = res { holding.resRentPsf = Some(r); }
        if let Some(c) = cond {
            holding.condition = serde_json::from_value(serde_json::json!(c.as_str())).expect("a grade");
            holding.condIdx = Some(ci.unwrap_or_else(|| JsNum(crate::month::rent::initial_cond_idx(&rec, n.month.0, Some(c.as_str())))));
        }
        let extra = crate::month::deedexit::deposits_on(&holding) - bq.deposits;
        if from_fund && n.fund.as_ref().and_then(|f| f.val()).is_some() {
            if extra >= 0.0 { fund::move_fund_cash(n.fund.as_mut().unwrap().val_mut().unwrap(), extra, "deposit"); } else { crate::month::signing::vehicle_pay(n, -extra, "deposit"); }
        } else { n.cash.0 += extra; }
        crate::month::playernotes::take_street_listing_of(n, &rec, &mut holding);
    } else {
        crate::month::playernotes::settled_roll(n, &rec, &mut holding, was_distress);
    }
    // (space the last owner could not let has been empty since it went empty, whoever holds the deed)
    if holding.askVac.is_none() { holding.askVac = crate::month::holding::street_vac(&n.econ, bbl).cloned(); }
    holding.groundRentOut = crate::month::deedexit::take_land_lease(n, bbl);
    n.holdings.set(bbl, holding.clone());
    let sold_li = n.listings.iter().find(|l| l.bbl == bbl).cloned();
    let half_built = sold_li.as_ref().and_then(|l| l.halfBuilt.clone());
    if !entity {
        if let Some(li) = sold_li.as_ref() {
            crate::month::portfolios::settle_reo_sale(n, bbl, li.receiverFor.as_deref(), li.reoBook.map(|v| v.0), li.reoLoss.map(|v| v.0), li.reoShare.map(|v| v.0), price);
            crate::month::portfolios::settle_reo_surplus(n, bbl, li.reoSurplus.as_ref(), price);
        }
    }
    n.listings.retain(|l| l.bbl != bbl);
    n.approaches.remove(bbl);
    if !entity {
        let loan_txt = match holding.loan.val() {
            Some(l) => format!(" with a ${}M {} loan at {}%", crate::fmt::to_fixed(l.principal.0 / 1e6, 1),
                qt::product_by_id(&l.product).map_or("", |p| p.lender), crate::fmt::number_to_string(l.ratePct.0)),
            None => ", all cash".into(),
        };
        let text = format!("{} acquired {} for {}{loan_txt}{}.", buy::firm_name(s), rec.address, money(price), if off_market { ", off market" } else { "" });
        n.news.insert(0, NewsItem { q: n.month, kind: NewsItemKind::Deal, text, bbl: None, why: None, lease: None });
    }
    {
        let noi = credit::owned_holding_noi_yr_from_rec(n, &rec, &holding);
        if let Some(l) = n.deedCf.as_mut().and_then(|c| c.get_mut(bbl)) { if noi > 0.0 && price > 0.0 { l.plan = Some(DeedLedgerPlan { irr: JsNum(noi / price) }); } }
    }
    if let Some(half) = half_built {
        let need = takeover::takeover_equity_need(n, p, bbl, &half);
        let have = fundable(n, p) - buy::held_by_raises(n, None);
        if !entity && need > have {
            return Err(format!("This half-built site needs {} of equity to finish. You could raise {} after the purchase.", money(need), money(max(0.0, have))));
        }
        takeover::takeover_development(n, p, bbl, &half);
    }
    if !entity { n.fundSplit = None; n.fundPay = None; }
    buy::drop_pick(n, bbl);
    if !entity { buy::record_allocation(n, bbl, &rec.address, bq.equity, split, sq.entitled); }
    if !entity {
        // (a private owner by name, as its deed is recorded: it is not back for the building under this price, sales.rs sold_to_you)
        let lender = o.receiver_for.clone().or_else(|| s.listings.iter().find(|l| l.bbl == bbl).and_then(|l| l.receiverFor.clone()));
        let private = || if lender.is_some() { lender.clone() } else {
            s.streetDeedHolder.as_ref().and_then(|d| d.get(bbl)).and_then(|id| crate::month::owners::holder_by_id(s, p, id)).or_else(|| crate::month::owners::kept_by(s, bbl).cloned()).map(|h| h.name)
        };
        let seller = owner_of(s, bbl).map(|i| s.rivals[i].name.clone()).or_else(private).unwrap_or_else(|| (if off_market { "a private owner" } else { "a listed seller" }).to_string());
        let distress = s.listings.iter().find(|l| l.bbl == bbl).is_some_and(|l| l.distress == Some(true));
        let cond = holding.condition.as_str();
        let short = crate::month::privatecredit::firm_short(s);
        // the tape reads the deed as yours now (rawMarketAppraisal: ownedValueParts), as playernotes.rs take_deed does
        let own_mv = if rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 {
            let h = n.holdings.get(bbl).unwrap().clone();
            let mut dv = DeskViews::new(p);
            Some(credit::owned_value(n, &mut dv, &rec, &h))
        } else { None };
        crate::month::comps::record_comp_own(n, &rec, price, &short, &seller, distress, Some(cond), off_market, None, own_mv);
    }
    Ok(next)
}

/// vehicles.ts applyExchangeReplacement on the one deed being bought (it is not on the book yet).
fn apply_exchange_with(n: &mut GameState, h: &mut Holding, price: f64, what: &str) {
    n.holdings.set(&h.bbl, h.clone());
    crate::month::sale::apply_exchange_replacement(n, &[(h.bbl.clone(), price)], what);
    if let Some(after) = n.holdings.get(&h.bbl) { *h = after.clone(); }
    n.holdings.remove(&h.bbl);
}

/// The action: `executePurchase(s, parcels, bbl, price, product, offMarket, lev?, opts?)`.
pub fn run(name: &str, s: &mut GameState, a: &[Value]) -> Option<Outcome> {
    if name != "executePurchase" { return None; }
    let o = arg_obj(a, 5);
    let opts = Opts {
        entity: o.get("entity").and_then(Value::as_bool).unwrap_or(false),
        no_exchange: o.get("noExchange").and_then(Value::as_bool).unwrap_or(false),
        receiver_for: o.get("receiverFor").and_then(Value::as_str).map(String::from),
        unfunded: false,
    };
    let (bbl, price, product, off) = (arg_str(a, 0).to_string(), arg_num(a, 1).unwrap_or(f64::NAN), arg_str(a, 2).to_string(), arg_bool(a, 3));
    let lev = arg_num(a, 4).unwrap_or(1.0);
    let r = lots::with_parcels(|p| execute_purchase(s, p, &bbl, price, &product, off, lev, &opts));
    Some(match r { Ok(()) => Outcome::ok(), Err(e) => Outcome::err(e) })
}
