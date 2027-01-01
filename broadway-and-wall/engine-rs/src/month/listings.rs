//! THE MONTH'S TAPE (sim.ts refreshListings), piece by piece on the typed state:
//! `landSales` (the land tape: a private owner's dirt listed at its review when a
//! builder or a land fund would clear its reservation), with `deedBasisMonth`,
//! value.ts `ownerAskPsf` and rivals.ts `landFundBid`. Each is the TypeScript
//! function of the same name, line for line, its operations in the same order.
use std::cell::RefCell;
use std::collections::HashSet;
use crate::fmath::exp;
use crate::jsnum::{max, round};
use crate::state::types::{AssetClass, CapitalSource, Condition, GameState, Holder, Holding, Listing, ListingReason, ParcelRecord, PlanKind, Rival, StreetLoan, TargetBasis, Tenant};
use crate::state::{JsMap, JsNum};
use super::{bidder, firmplans, holderlife, land, lanes, lots, mind, owners, room, value};
use super::firmplans::BankerView;
use super::firmreview::FxSet;
use super::tables as T;

/// rivals.ts LISTING_TERM_M: a listing agreement's term.
const LISTING_TERM_M: f64 = super::firmops::LISTING_TERM;

fn truthy(x: Option<JsNum>) -> bool { x.is_some_and(|v| v.0 != 0.0 && !v.0.is_nan()) }
/// value.ts condGrade
fn cond_grade(idx: f64) -> &'static str {
    for &(g, lo) in T::COND_BANDS { if idx >= lo { return g; } }
    "obsolete"
}
/// A listing's numbers set on the struct, not through JSON: JSON writes NaN as null, which reads back as no key,
/// where TypeScript keeps the key (a NaN ask or reserve on a jittered state).
fn put_nums(li: &mut Listing, ask: f64, listed_m: f64, expires_m: f64, reserve: Option<f64>) {
    li.ask = JsNum(ask); li.listedM = JsNum(listed_m); li.expiresM = JsNum(expires_m);
    if let Some(r) = reserve { li.reserve = Some(JsNum(r)); }
}
fn mod12(x: f64) -> f64 { ((x % 12.0) + 12.0) % 12.0 }
fn owned_by_firm(s: &GameState, bbl: &str) -> bool { crate::state::firm_of(&s.rivals, bbl).is_some() }
/// demand.ts isCivicLand
pub fn is_civic_land(s: &GameState, bbl: &str) -> bool { s.civicLand.as_ref().is_some_and(|c| c.get(bbl).is_some()) }

/// sim.ts deedBasisMonth: the month the deed last traded, else its holder's basis month (holderLife.ts).
pub fn deed_basis_month(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbl: &str) -> Option<f64> {
    if let Some(t) = s.lastTradeM.as_ref().and_then(|m| m.get(bbl)) { return Some(t.0); }
    let h = owners::holder_of(s, p, snap, bbl)?;
    Some(holderlife::holder_basis_month(s, &h, bbl))
}

/// value.ts ownerAskPsf: what the owner believes its dirt is worth, $/sf.
pub fn owner_ask_psf(lp: &value::LandPx, rec: &ParcelRecord, s: &GameState) -> f64 {
    let e = &s.econ;
    let belief = match (e.landMkt, e.landBelief) { (Some(m), Some(b)) if m.0 != 0.0 && !m.0.is_nan() && b.0 != 0.0 && !b.0.is_nan() => b.0 / m.0, _ => 1.0 };
    lp.psf(rec) * belief * exp(0.15 * super::tenant::hash_normal(&rec.bbl))
}

/// rivals.ts landFundBid: the best a land fund on the street would pay to hold the lot (bankerHoldValue).
pub fn land_fund_bid(s: &GameState, recs: room::Recs, mk: Option<&crate::land::market::Market>, rec: &ParcelRecord) -> f64 {
    let mut best = 0.0;
    let lot = mk.and_then(|m| firmplans::lot_of(s, rec, m));
    for r in s.rivals.iter() {
        if r.failedM.is_some() { continue; }
        let m = mind::mind_of(s, r);
        let banker = m.r#box.land.as_str() == "to_bank";
        let builds = serde_json::to_value(m.build).unwrap().as_str() != Some("none");
        if !banker || builds || truthy(r.stressMs) { continue; }
        if !(r.cash.0 - room::contracted_equity(s, recs, r, None) > 0.0) { continue; }
        let b = bidder::bidder_of(s, r);
        let bv = BankerView { id: &r.id, lean: b.lean, eq_prem: b.eq_prem, ltv_cap: b.ltv_cap, file_spread: b.file_spread, own: None };
        let v = match lot.as_ref() { Some(l) => firmplans::hold_value_for(s, &bv, rec, l, false), None => f64::NAN };
        best = max(best, v);
    }
    best
}

/// sim.ts landSales: each private owner's vacant lot, at its review, comes to market when a builder's residual
/// wins its read (ripe) or a land fund would clear its reservation. `listed` is the tape as refreshListings left it.
pub fn land_sales(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let listed: FxSet<&str> = s.listings.iter().map(|l| l.bbl.as_str()).collect();
    let jobs = live_jobs(s);
    let signed = super::firmreview::all_under_contract(s);
    let mut vacant: Vec<&str> = Vec::new();
    // the firms' deeds, once (owned_by_firm walked every firm's deeds for every lot in the town)
    let firm_deeds: FxSet<&str> = s.rivals.iter().flat_map(|r| r.bbls.iter().map(|b| b.as_str())).collect();
    for (bbl, on_file) in &p.0 {
        let bbl = bbl.as_str();
        if lots::class_now(s, on_file) != AssetClass::Land { continue; }
        // (a lot folded into another's site has no ground of its own)
        if !(lots::lot_area_now(p, s, bbl, on_file) > 0.0) { continue; }
        if listed.contains(bbl) || s.holdings.get(bbl).is_some() || s.cityGroundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some()) || is_civic_land(s, bbl) { continue; }
        if jobs.contains(bbl) || signed.contains(bbl) || firm_deeds.contains(bbl) { continue; }
        if let Some(t) = s.lastTradeM.as_ref().and_then(|m| m.get(bbl)) { if s.month.0 - t.0 < 24.0 { continue; } }
        vacant.push(bbl);
    }
    if vacant.is_empty() { return; }
    let mk = land::market_of(&s.econ);
    let mut puts: Vec<Listing> = Vec::new();
    {
        // no lot's review reads another's, and none is written until all are read: shared out over the cores
        let st: &GameState = s;
        let (lp, sn, m) = (value::LandPx::new(&st.econ, mk.as_ref()), RefCell::new(lots::TownSnap::new(st, p)), mk.as_ref());
        let read = lanes::read(st, &lp, &|b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b), vacant.len(), 32, |lp, recs, i| {
            let bbl = vacant[i];
            let basis_m = deed_basis_month(st, p, &mut lots::TownSnap::new(st, p), bbl)?;
            if mod12(st.month.0 - basis_m) != 0.0 { return None; }
            let rec = recs(bbl)?;
            // landRead's winner is "builder" only where the lot is ripe, which needs a builder's residual over 0
            let ripe = lp.read(&rec).is_some_and(|x| x.1 == 0);
            if !ripe {
                let reservation = max(lp.value(&rec), owner_ask_psf(lp, &rec, st) * rec.lotArea.0);
                if !(reservation > 0.0) || land_fund_bid(st, recs, m, &rec) < super::closingcost::all_in(st, reservation) { return None; }
            }
            // put
            let belief = owner_ask_psf(lp, &rec, st) * rec.lotArea.0;
            let v = max(lp.value(&rec), belief);
            if !(v > 0.0) { return None; }
            let ask = round(v / 1000.0) * 1000.0;
            let mut li: Listing = serde_json::from_value(serde_json::json!({ "bbl": bbl, "ask": 0, "listedM": 0, "expiresM": 0 })).expect("listing");
            put_nums(&mut li, ask, st.month.0, st.month.0 + LISTING_TERM_M, Some(round(belief / 1000.0) * 1000.0));
            Some(Box::new(li))
        });
        puts.extend(read.into_iter().flatten().map(|li| *li));
    }
    s.listings.extend(puts);
}

/// The building a listing will convey: its condition, and what it is assessed at.
struct Conveys { cond: &'static str, idx: f64, assessed: f64 }
/// What the listing will convey (a firm's building at its grade); None for land, or where the listing says it already.
fn conveys(s: &GameState, lp: &value::LandPx, rec: &ParcelRecord, li: &Listing, grade: Option<&'static str>) -> Option<Conveys> {
    if rec.class == AssetClass::Land || !truthy(Some(rec.bldgArea)) || li.roll.is_some() { return None; }
    let distress = li.distress.unwrap_or(false);
    let idx = max(0.30, super::holding::cond_idx_for_grade(s, rec, grade) - if distress { 0.10 } else { 0.0 });
    let cond: &'static str = match grade { Some(g) if !distress => g, _ => cond_grade(idx) };
    Some(Conveys { cond, idx, assessed: value::freehold_value(lp, rec, &s.econ, cond, None) })
}
/// leasing.ts stampListing: the roll the deed will convey, written on the listing (a firm's at its grade). The listing
/// is the caller's (TypeScript stamps a new listing before it is on the tape).
pub fn stamp_li(s: &mut GameState, rec: &ParcelRecord, li: &mut Listing, grade: Option<&'static str>) {
    let c = { let mk = land::market_kept(&s.econ); conveys(s, &value::LandPx::new(&s.econ, mk.as_deref()), rec, li, grade) };
    if let Some(c) = c { stamp_as(s, rec, li, c); }
}
fn stamp_as(s: &mut GameState, rec: &ParcelRecord, li: &mut Listing, Conveys { cond, idx, assessed }: Conveys) {
    let distress = li.distress.unwrap_or(false);
    // every vessel is this one, but for its lot, its price and its condition
    static VESSEL: std::sync::OnceLock<Holding> = std::sync::OnceLock::new();
    let one = VESSEL.get_or_init(|| serde_json::from_str(
        r#"{"bbl":"","boughtM":0,"costBasis":0,"assessed":0,"loan":null,"condition":"good","condIdx":0,"tenants":[],"cfHistory":[]}"#).expect("vessel"));
    let vessel = Holding { bbl: li.bbl.clone(), boughtM: s.month, costBasis: li.ask, assessed: Some(JsNum(assessed)),
        condition: Condition::from_js(cond).expect("cond"), condIdx: Some(JsNum(idx)), ..one.clone() };
    let roll = super::leasingmonth::gen_rent_roll_unsettled(s, rec, &vessel, distress);
    li.cond = Some(serde_json::from_value(serde_json::Value::String(cond.into())).expect("cond"));
    li.condIdx = Some(JsNum(idx));
    li.resRentPsf = roll.res_rent_psf.map(JsNum);
    li.roll = Some(roll.tenants);
    if let Some(o) = roll.occ { li.occ = Some(JsNum(o)); }
}
/// sim.ts holderFloorOn: a private holder's floor on a building it lists, as the whole-dollar reserve, and who it is.
pub fn holder_floor_on(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, lp: &value::LandPx, rec: &ParcelRecord, bbl: &str, value: f64,
    book: Option<&[String]>) -> Option<(f64, String, Option<f64>)> { holder_floor_read(s, p, snap, lp, rec, bbl, value, book).map(|(f, id)| told(f, id)) }
/// A floor as holder_floor_on tells it.
fn told(f: super::holderfloor::Floor, id: String) -> (f64, String, Option<f64>) { (round(f.f / 1000.0) * 1000.0, id, f.estate.map(|e| e.due_m)) }
/// holder_floor_on's floor, whole, and who holds the deed.
#[allow(clippy::too_many_arguments)]
fn holder_floor_read(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, lp: &value::LandPx, rec: &ParcelRecord, bbl: &str, value: f64,
    book: Option<&[String]>) -> Option<(super::holderfloor::Floor, String)> {
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) || !(value > 0.0) { return None; }
    let h = owners::holder_of(s, p, snap, bbl)?;
    if h.kind == crate::state::types::SellerKind::Lender { return None; }
    let own = if super::holding::disclosure_for(s, bbl).is_some() { None } else { super::appraise::owner_disclosure(rec, &super::appraise::conveyed_vessel(s, rec, false, None), None) };
    let v = super::dealview::deal_view_own(s, lp, rec, bbl, value, None, None, false, false, own, true, false)?;
    let f = super::holderfloor::holder_floor(s, p, snap, lp, &h, rec, bbl, &v, value, book)?;
    Some((f, h.id.clone()))
}

/// A firm short of cash has rung you alone, at a price and until a date (maturities.rs list_under_duress): the price it named
/// stands until then. It went from $821K to $939K with the answer still open, as the firm's broker had called round again (come_down).
fn offered_to_you(li: &Listing, month: f64) -> bool { li.quietFrom.is_some() && li.earlyUntilM.is_some_and(|e| month < e.0) }

/// An owner selling on its plan reads its building again when a tenant has come or gone or it signs for another month, and plans the rest of the listing on
/// that, as it did the day it listed: one that let an empty building went on coming down from the empty building's
/// price while the appraisal rose fivefold. An owner in talks stands by the price it has named, and so does a firm that has
/// offered you a building alone (`offered_to_you`).
fn asks_again(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &lots::TownSnap, deeds: &[Option<(ParcelRecord, f64)>], relet: &[usize], mk: Option<&crate::land::market::Market>) -> HashSet<usize> {
    if relet.is_empty() { return HashSet::new(); }
    let month = s.month.0;
    let asks: Vec<Option<(f64, f64)>> = {
        let st: &GameState = s;
        let (lp, sn) = (value::LandPx::new(&st.econ, mk), RefCell::new(snap.clone()));
        let _books = room::scope_on(st);
        lanes::read(st, &lp, &|b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b), relet.len(), 1, |lp, recs, k| {
            let (li, rec) = (&st.listings[relet[k]], &deeds[relet[k]].as_ref()?.0);
            if li.read.is_none() || !super::tapetalk::sells_on_plan(li, rec.bldgArea.0 > 0.0) || st.talks.as_ref().is_some_and(|t| t.get(&li.bbl).is_some()) || offered_to_you(li, month) { return None; }
            let read = super::sellerread::seller_read_of(st, lp, p, rec, &li.bbl, li.ask.0, li.holder.as_deref());
            if !(read > 0.0) { return None; }
            let mut li = li.clone();
            super::tapetalk::ask_on_plan(&mut li, month, read, anchored_ask(st, rec, read));
            // (where that is less than it asks now, no less than its broker's opinion, as when it listed: price_new)
            if li.ask.0 >= st.listings[relet[k]].ask.0 { return Some((li.read?.0, li.ask.0)); }
            let lot = mk.and_then(|m| firmplans::lot_of(st, rec, m));
            let says = round(super::bidround::building_opinion(st, lp, recs, rec, li.ask.0, lot.as_ref()) / 1000.0) * 1000.0;
            Some((li.read?.0, max(li.ask.0, says)))
        })
    };
    let mut again = HashSet::new();
    for (&i, x) in relet.iter().zip(asks) { if let Some((read, ask)) = x { (s.listings[i].read, s.listings[i].ask) = (Some(JsNum(read)), JsNum(ask)); again.insert(i); } }
    again
}

/// A listed building that has come down is the lot it stood on from that month: what was said of the building goes, and it
/// is asked at what a lot would be, its owner's own belief of it where that is more (put, above). It kept asking the
/// building's price.
fn lots_left(s: &mut GameState, deeds: &[Option<(ParcelRecord, f64)>], mk: Option<&crate::land::market::Market>) {
    let asks: Vec<Option<f64>> = {
        let st: &GameState = s;
        let lp = value::LandPx::new(&st.econ, mk);
        st.listings.iter().zip(deeds).map(|(li, deed)| {
            let (rec, v) = deed.as_ref().filter(|(r, _)| li.cond.is_some() && li.halfBuilt.is_none() && !(r.bldgArea.0 > 0.0))?;
            Some(max(*v, if li.distress == Some(true) { 0.0 } else { owner_ask_psf(&lp, rec, st) * rec.lotArea.0 }))
        }).collect()
    };
    for (li, v) in s.listings.iter_mut().zip(asks) {
        let Some(v) = v else { continue };
        (li.cond, li.condIdx, li.roll, li.occ, li.resRentPsf, li.askFactor) = (None, None, None, None, None, None);
        li.ask = JsNum(max(1.0, if v < 33_334.0 { round(v) } else { round(v / 1000.0) * 1000.0 }));
        li.reserve = li.reserve.map(|r| JsNum(crate::jsnum::min(r.0, li.ask.0)));
    }
}

/// WHAT PAYS OFF THE LOAN, WHILE THE PROPERTY IS WORTH MORE THAN IS OWED ON IT: then the lender loses nothing by waiting for a
/// buyer with the money, so it neither sells for less than its debt nor lets the owner do so (a sale for less than is owed
/// needs its consent, for it must release the mortgage). None once the interest it has gone without has eaten the
/// difference: from then on each month costs it, and it takes what a buyer will pay. A lot worth six times its debt was
/// asked at 38% of the debt, because no builder in town had more in the bank.
fn covered(s: &GameState, li: &Listing, land: bool, balance: Option<f64>, v: f64) -> Option<f64> {
    if li.sellerId.is_some() { return None; }
    let owed = match (&li.receiverFor, li.loanBasis) {
        (Some(lender), Some(basis)) => {
            let rate = super::holderbooks::desk_coupon_pct(s, lender, land);
            (basis.0, basis.0 * crate::fmath::pow(1.0 + max(0.0, rate) / 100.0, (s.month.0 - li.listedM.0) / 12.0))
        }
        (None, _) => (balance?, balance?),
        _ => return None,
    };
    secured(s, owed.0, owed.1, v)
}
/// The price that pays a loan of `lent` off with the cost of the sale, where a sale at `v` would cover the `owed` it has grown to.
fn secured(s: &GameState, lent: f64, owed: f64, v: f64) -> Option<f64> {
    let keeps = 1.0 - firmplans::street_sale_cost(1_000_000.0, s) / 1_000_000.0;
    (lent > 0.0 && owed <= v * keeps).then(|| lent / keeps)
}

/// A LENDER, OR AN OWNER IN DEFAULT, COMES DOWN TO WHAT BUYERS WILL PAY. Its lowest price was worked out from the appraisal:
/// what a court would get for the building if a buyer paid the appraisal. No court does. In a bad year the best buyer in town
/// stood 20% under half of these floors, or could not raise the money, and the listings piled up while fewer sold. So
/// each month a forced sale stands unsold its broker calls the buyers again, and it asks the best that one of them would
/// bid and can pay (bidround.rs forced_sale_ask). Those who sell the housing agency's foreclosures have a broker price
/// each one when it is listed "and every 30 days thereafter" (GAO-13-542, page 36). A lender takes that price: a bank must
/// be rid of what it took back "at the earliest time that prudent judgment dictates" (12 CFR 34.82). An owner in default takes what the
/// court would net from that same price (holderbooks.rs default_floor). Where nobody would bid, the ask goes on being cut.
/// https://www.gao.gov/assets/gao-13-542.pdf https://www.law.cornell.edu/cfr/text/12/34.82
fn come_down(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &lots::TownSnap, deeds: &[Option<(ParcelRecord, f64)>], mk: Option<&crate::land::market::Market>) {
    let month = s.month.0;
    // a private owner selling ahead of its balloon is out of time once a sale begun today would close too late
    let late: Vec<usize> = s.listings.iter().enumerate().filter(|(_, li)| li.reason == Some(ListingReason::Maturity) && li.sellerId.is_none() && li.distress != Some(true)
        && !s.talks.as_ref().is_some_and(|t| t.get(&li.bbl).is_some())
        && s.streetLoans.as_ref().and_then(|l| l.get(&li.bbl)).is_some_and(|x| x.maturityM.0 - month <= super::position::exec_sell_m())).map(|(i, _)| i).collect();
    for i in late { s.listings[i].distress = Some(true); }
    let due: Vec<usize> = s.listings.iter().enumerate().filter(|(_, li)| {
        li.distress == Some(true) && li.halfBuilt.is_none() && !offered_to_you(li, month)
            && month > li.listedM.0 && !s.talks.as_ref().is_some_and(|t| t.get(&li.bbl).is_some())
    }).map(|(i, _)| i).collect();
    if due.is_empty() { return; }
    let told: Vec<Option<(f64, Option<f64>)>> = {
        let st: &GameState = s;
        let (lp, sn) = (value::LandPx::new(&st.econ, mk), RefCell::new(snap.clone()));
        let _books = room::room_memo_scope();
        lanes::read(st, &lp, &|b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b), due.len(), 1, |lp, recs, k| {
            let li = &st.listings[due[k]];
            let (rec, v) = deeds[due[k]].as_ref().filter(|d| d.1 > 0.0)?;
            let lot = mk.and_then(|m| firmplans::lot_of(st, rec, m));
            let heard = super::bidround::forced_sale_ask(st, lp, recs, rec, &li.bbl, *v, lot.as_ref());
            let loan = st.streetLoans.as_ref().and_then(|l| l.get(&li.bbl));
            if let Some(clears) = covered(st, li, rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0), loan.map(|x| x.balance.0), *v) { return Some((heard, Some(clears))); }
            if !(heard > 0.0) { return (li.receiverFor.is_some() && li.sellerId.is_none()).then_some((heard, None)); }
            // (a firm, or the receiver of one that failed, has struck its own lowest price: only its ask is this month's. One stood
            // at $148,000 for fifteen months with a builder in town that would pay $380,000)
            if li.sellerId.is_some() { return Some((heard, None)); }
            if li.receiverFor.is_some() { return Some((heard, Some(heard))); }
            // (an estate or a settlement takes what pays its loan off: only its ask is this month's)
            let Some(loan) = loan.filter(|_| li.reason != Some(ListingReason::Estate)) else { return Some((heard, None)) };
            let built = rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0;
            let noi = if built { super::dealview::deal_view(st, lp, rec, &li.bbl, *v, None, None, false, false, true, false).map(|v| v.income_pre()) } else { None };
            Some((heard, Some(super::holderbooks::default_floor(st, Some(loan.ratePct.0), rec, heard, noi))))
        })
    };
    let sell_cost = firmplans::street_sale_cost(1_000_000.0, s) / 1_000_000.0;
    let tick = |x: f64| if x < 33_334.0 { max(1.0, round(x)) } else { round(x / 1000.0) * 1000.0 };
    for (i, t) in due.into_iter().zip(told) {
        let (Some((heard, least)), li) = (t, &mut s.listings[i]) else { continue };
        // (the broker's price is this month's, up or down. It only ever fell: a lot listed in a month nobody had money went on
        // asking $4,714 with a builder in town that would pay $118,000, and could. A lender still takes what pays off its loan.)
        let waits = least.is_some_and(|x| heard < x) || heard <= 0.0 && li.receiverFor.is_some() && li.sellerId.is_none();
        if let Some(least) = least {
            let clears = li.loanBasis.filter(|_| li.receiverFor.is_some()).map_or(f64::INFINITY, |b| tick(b.0 / (1.0 - sell_cost)));
            li.reserve = Some(JsNum(crate::jsnum::min(tick(least), clears)));
        }
        // WHERE NOBODY WOULD PAY WHAT THE LENDER WAITS FOR, no buyer has named a price and it asks what the building is worth this month, less
        // the cuts of the months it has stood unsold. It asked exactly what paid its loan off: a $4.7M building went to $2.3M a month
        // after it was listed and stood there for eight, and one that filled up with tenants was still asked at the price of an empty one.
        let worth = |v: f64| (0..max(0.0, month - li.listedM.0 - 4.0) as usize).fold(tick(v), |a, _| cut_ask(a));
        let asks = if waits { deeds[i].as_ref().map_or(li.ask.0, |d| worth(d.1)) } else if heard > 0.0 { tick(heard) } else { li.ask.0 };
        li.ask = JsNum(max(asks, li.reserve.map_or(0.0, |r| r.0)));
    }
}

const ASK_FLOOR: f64 = 0.70;
/// Keep the usual thousand-dollar quote on larger deals. On inexpensive
/// parcels, rounding to thousands can erase the floor or even the entire ask.
fn minimum_ask(value: f64) -> f64 {
    let floor = value * ASK_FLOOR;
    if floor < 10000.0 { floor.ceil() } else { round(floor / 1000.0) * 1000.0 }
}

/// The month's price cut on a listing that has not sold, 1.5%, quoted to the thousand. Under $33,334 the thousand
/// swallows the cut whole (a lot asked $33,000 for ten years), so there it is quoted to the dollar.
fn cut_ask(ask: f64) -> f64 {
    let cut = round(ask * 0.985 / 1000.0) * 1000.0;
    // (and one asked at a few dollars, a shed worth less than clearing it, never comes down to nothing)
    if cut > 0.0 && cut < ask { cut } else { max(crate::jsnum::min(ask, 1.0), round(ask * 0.985)) }
}

/// A project can finish while the deed is on the market. Deliver it before
/// striking asks and reserves so the buyer sees this month's building.
fn deliver_holder_works(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap) {
    let month = s.month.0;
    // a holder's works deliver the month they are done
    let works: Vec<String> = s.deedWorks.iter().flat_map(|w| w.keys()).map(String::from).collect();
    for bbl in works {
        let w = s.deedWorks.as_ref().unwrap().get(&bbl).unwrap().clone();
        if month < w.doneM.0 { continue; }
        s.deedWorks.as_mut().unwrap().remove(&bbl);
        if let Some(rec) = lots::resolve_rec(p, s, snap, &bbl) {
            let q = crate::jsnum::min(super::rent::cond_ceiling(&rec, month), w.q.0);
            s.deedCond.get_or_insert_with(JsMap::new).set(&bbl, serde_json::from_value(serde_json::json!({ "q": JsNum(q), "m": month })).expect("deed cond"));
            // Keep the advertised leases and negotiated terms. Only the physical
            // condition changed. Apply the same distress haircut as stamp_li.
            for li in s.listings.iter_mut().filter(|li| li.bbl == bbl && li.roll.is_some()) {
                let idx = max(0.30, q - if li.distress.unwrap_or(false) { 0.10 } else { 0.0 });
                li.condIdx = Some(JsNum(idx));
                li.cond = Some(serde_json::from_value(serde_json::Value::String(cond_grade(idx).into())).expect("cond"));
            }
        }
    }
}

/// A lender's listing that ran out unsold goes back on the market on this month's appraisal: never above the ask that
/// did not sell, and with the floor read again on what the property is worth now. A bank keeps watch on the value of
/// each parcel it took back (12 CFR 34.85) and carries it at no more than that value less the cost of selling (ASC
/// 360-10), so it has no old price to hold out for; the floor struck once, at the foreclosure, kept lots at three to
/// five times their worth on the market for ten years. A deal being talked over is left as it is.
fn relist_reo(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, i: usize) {
    let li = &s.listings[i];
    if s.talks.as_ref().is_some_and(|t| t.get(&li.bbl).is_some()) { return; }
    let Some(rec) = lots::resolve_rec(p, s, snap, &li.bbl) else { return };
    let mk = land::market_of(&s.econ);
    let lp = value::LandPx::new(&s.econ, mk.as_ref());
    let v = super::appraise::conveyed_value(s, &lp, &rec, true, None);
    if !(v > 0.0) { return; }
    let ask = crate::jsnum::min(li.ask.0, super::streetloans::reo_ask(v));
    let lender = li.receiverFor.as_deref().unwrap_or("");
    // a firm's receiver sells for the desk that lent on the building (deadfirm.rs)
    let desk = match li.sellerId.as_deref().and_then(|id| s.rivals.iter().find(|r| r.id == id)) { Some(r) => super::workout::desk_for(s, r, &li.bbl), None => lender.to_string() };
    let reserve = li.loanBasis.filter(|b| b.0 > 0.0).map(|b| super::holderbooks::reo_reserve(s, &lp, &rec, &li.bbl, &desk, b.0, v, ask));
    let li = &mut s.listings[i];
    li.ask = JsNum(ask);
    li.reserve = reserve.map(JsNum).or(li.reserve.map(|r| JsNum(crate::jsnum::min(r.0, ask))));
    if li.mark.is_some() { li.mark = Some(JsNum(round(v))); }
}

/// An owner that need not sell does not let its listing run out on a buyer: with a firm's offer over its lowest price
/// still on the table it signs for another month, as it already did with yours. The offer stands until the firm walks,
/// buys elsewhere or stops chasing (reviewtape.rs). The deeds whose listing is up and that have one.
fn bid_on(s: &GameState, month: f64) -> HashSet<String> {
    let mut ending: crate::fxhash::FxMap<&str, f64> = Default::default();
    for l in s.listings.iter().filter(|l| l.expiresM.0 <= month && l.clock.is_none() && super::tapetalk::sells_on_plan(l, l.roll.is_some())) {
        let least = super::tapetalk::listing_reserve(l);
        ending.entry(&l.bbl).and_modify(|x| *x = x.min(least)).or_insert(least);
    }
    s.negs.iter().flat_map(|m| &m.0).filter(|(_, n)| ending.contains_key(n.bbl.as_str()) && n.state == crate::state::types::NegotiationState::Open && n.via == crate::state::types::NegotiationVia::Listing && super::tapetalk::party_k(&n.buyer) == "firm")
        .filter(|(_, n)| n.offers.iter().rev().find(|o| o.by == super::tapetalk::by_buyer()).map(|o| o.price.0).is_some_and(|px| ending.get(n.bbl.as_str()).is_some_and(|least| px >= *least)))
        .map(|(_, n)| n.bbl.clone()).collect()
}

/// refreshListings' reprice: a lot under a live job comes off the tape, and so does one bought into a neighbour's
/// site; each roll ages (an unstamped listing is stamped); each ask is struck, cut, floored at 70% of what the deed conveys or withdrawn under 85%, and held to
/// its holder's reserve; a desk's REO that ran out is renewed; a listing that ran out lapses into a lead.
/// The same leases on both, whatever floors they are drawn on.
fn same_tenants(a: &[Tenant], b: &[Tenant]) -> bool {
    a.len() == b.len() && a.iter().zip(b).all(|(x, y)| x.fid == y.fid && x.name == y.name && x.startM == y.startM && x.endM == y.endM && x.sf == y.sf && x.rentPsf == y.rentPsf)
}
pub fn reprice_tape(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let month = s.month.0;
    // (a ground tenant's job is the tenant's: the land under it stays for sale)
    let live: HashSet<String> = s.cityJobs.iter().flatten().filter(|j| j.orphaned != Some(true) && j.groundLease != Some(true)).map(|j| j.bbl.clone()).collect();
    if !live.is_empty() && s.listings.iter().any(|l| live.contains(&l.bbl) && l.halfBuilt.is_none()) {
        s.listings.retain(|l| !live.contains(&l.bbl) || l.halfBuilt.is_some());
    }
    if let Some(m) = &s.merged { s.listings.retain(|l| m.get(&l.bbl).is_none()); }
    cured_owners_keep(s);
    let mut snap = lots::TownSnap::new(s, p);
    deliver_holder_works(s, p, &mut snap);
    let mut bare: Vec<usize> = Vec::new();
    // the roll a listing discloses is who is there now: a tenant that left since it was listed is off it, one that came is on it
    // (and so is the roll an owner handed over when it was called)
    let fresh = |bbl: &str, old: Option<&Vec<Tenant>>| -> Option<Vec<Tenant>> {
        if same_tenants(old?, &s.econ.streetRolls.as_ref()?.get(bbl)?.t) { return None; }
        super::leasingmonth::current_roll(s, &lots::resolve_rec_only(p, s, bbl)?)
    };
    let listed: Vec<_> = s.listings.iter().map(|li| fresh(&li.bbl, li.roll.as_ref())).collect();
    let called: Vec<_> = s.approaches.0.iter().map(|(b, a)| fresh(b, a.roll.as_ref())).collect();
    // (and an owner about to sign for another month, `bid_on`, reads its building again: one signed on month by month
    // for a year at $740,000, while its building's appraisal went from $823,000 to $1.48M)
    let signs_on = bid_on(s, month);
    let relet: Vec<usize> = listed.iter().enumerate().filter(|(i, x)| x.is_some() || s.listings[*i].expiresM.0 <= month && signs_on.contains(&s.listings[*i].bbl)).map(|(i, _)| i).collect();
    for (li, roll) in s.listings.iter_mut().zip(listed) { if roll.is_some() { li.roll = roll; } }
    for ((_, a), roll) in s.approaches.0.iter_mut().zip(called) { if roll.is_some() { a.roll = roll; } }
    for (i, li) in s.listings.iter_mut().enumerate() {
        let Some(roll) = li.roll.as_mut() else { bare.push(i); continue };
        if roll.iter().any(|t| t.endM.0 < month) { roll.retain(|t| t.endM.0 >= month); }
    }
    // what each unstamped listing conveys, shared out (no stamp is read by another's), then stamped in the tape's order
    let found = {
        let st: &GameState = s;
        let (mk, sn) = (land::market_kept(&st.econ), RefCell::new(snap.clone()));
        lanes::read(st, &value::LandPx::new(&st.econ, mk.as_deref()), &|b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b), bare.len(), 4, |lp, recs, j| {
            let li = &st.listings[bare[j]];
            let rec = recs(&li.bbl)?;
            let grade = if li.sellerId.as_deref().is_some_and(|x| !x.is_empty()) { Some(super::flats::grade_of(st, &rec)) } else { None };
            conveys(st, lp, &rec, li, grade).map(|c| (rec, c))
        })
    };
    for (i, x) in bare.into_iter().zip(found) {
        let Some((rec, c)) = x else { continue };
        let mut li = s.listings[i].clone();
        stamp_as(s, &rec, &mut li, c);
        s.listings[i] = li;
    }

    const WITHDRAW_AT: f64 = 0.85;
    let mk = land::market_of(&s.econ);
    // what each deed conveys, read before the first is re-struck: the pass writes only asks and reserves, and no deed's
    // lot or conveyed value reads either
    let deeds: Vec<Option<(ParcelRecord, f64)>> = {
        let st: &GameState = s;
        let (lp, sn) = (value::LandPx::new(&st.econ, mk.as_ref()), RefCell::new(snap.clone()));
        lanes::read(st, &lp, &|b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b), st.listings.len(), 2, |lp, recs, i| {
            let li = &st.listings[i];
            let r = recs(&li.bbl)?;
            let v = super::appraise::conveyed_value(st, lp, &r, li.distress.unwrap_or(false), None);
            Some((r, v))
        })
    };
    lots_left(s, &deeds, mk.as_ref());
    let again = asks_again(s, p, &snap, &deeds, &relet, mk.as_ref());
    come_down(s, p, &snap, &deeds, mk.as_ref());
    // each listing's ask as it is struck or cut, and whether it is withdrawn: its own numbers alone say
    let cuts: Vec<(f64, bool)> = deeds.iter().enumerate().map(|(i, deed)| {
        let v = deed.as_ref().map_or(0.0, |d| d.1);
        {
            let st: &GameState = s;
            let li = &st.listings[i];
            if offered_to_you(li, month) { return (li.ask.0, false); }
            let distress = li.distress.unwrap_or(false);
            // (a lender, or an owner that must sell, has no such floor: it comes down until somebody buys)
            let floor = if distress { 0.0 } else { minimum_ask(v) };
            let mut ask = li.ask.0;
            if truthy(li.askFactor) && li.listedM.0 == month && v > 0.0 { ask = round((v * li.askFactor.unwrap().0) / 1000.0) * 1000.0; }
            // an owner that sells on its own plan comes down it a month at a time, to its last price in its last month: its own
            // lowest price ends it, not the appraisal
            let built = deed.as_ref().is_some_and(|(r, _)| r.class != AssetClass::Land && r.bldgArea.0 > 0.0);
            let planned = li.read.is_some() && super::tapetalk::sells_on_plan(li, built);
            if planned {
                let (last, left) = (super::tapetalk::comes_down_to(li, true), li.expiresM.0 - 1.0 - month);
                if month > li.listedM.0 && !again.contains(&i) && last < ask { ask = if left > 0.0 { crate::jsnum::min(ask, super::negotiation::tick_up(ask + (last - ask) / (left + 1.0))) } else { super::negotiation::tick_up(last) }; }
            } else if month - li.listedM.0 >= 4.0 { ask = cut_ask(ask); }
            let talking = st.talks.as_ref().is_some_and(|t| t.get(&li.bbl).is_some());
            if !planned && v > 0.0 && !distress && ask < v * WITHDRAW_AT && !talking { (ask, true) } else {
                // (and an appraisal that has gone up since holds the ask of an owner on its plan where it stands: it does not raise it)
                if floor > 0.0 && ask < floor { ask = if planned { crate::jsnum::max(ask, crate::jsnum::min(floor, li.ask.0)) } else { floor }; }
                (ask, false)
            }
        }
    }).collect();
    // the floor of each holder whose listing stays, shared out: all it reads of the tape that the pass below writes is the
    // other listings' asks (an exchange into a replacement), which on_tape reads again at the listing's own turn
    let floors: Vec<Option<(super::holderfloor::Floor, String)>> = {
        let st: &GameState = s;
        let (lp, sn) = (value::LandPx::new(&st.econ, mk.as_ref()), RefCell::new(snap.clone()));
        lanes::read(st, &lp, &|b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b), deeds.len(), 2, |lp, _, i| {
            let (li, (r, v)) = (&st.listings[i], deeds[i].as_ref()?);
            if li.holder.is_none() || cuts[i].1 || !(*v > 0.0) || must_sell(li.distress, li.reason) { return None; }
            holder_floor_read(st, p, &mut lots::TownSnap::new(st, p), lp, r, &li.bbl, *v, None)
        })
    };
    // one listing at a time, each written before the next looks for its replacement: the earlier ones already re-struck
    let mut pulled: HashSet<String> = HashSet::new();
    for (i, (&(ask, withdraw), floor)) in cuts.iter().zip(floors).enumerate() {
        s.listings[i].ask = JsNum(ask);
        if withdraw { pulled.insert(s.listings[i].bbl.clone()); continue; }
        if offered_to_you(&s.listings[i], month) { continue; }
        let mut reserve = s.listings[i].reserve;
        if let Some((f, hid)) = floor {
            let li = &s.listings[i];
            let (res, hid, _) = told(f.on_tape(s, &li.bbl), hid);
            debug_assert!({
                let (lp, (r, v)) = (value::LandPx::new(&s.econ, mk.as_ref()), deeds[i].as_ref().unwrap());
                v.to_bits() == super::appraise::conveyed_value(s, &lp, r, li.distress.unwrap_or(false), None).to_bits()
                    && holder_floor_on(s, p, &mut snap, &lp, r, &li.bbl, *v, None).is_some_and(|x| x.0.to_bits() == res.to_bits() && x.1 == hid)
            });
            if li.holder.as_deref() == Some(hid.as_str()) { reserve = Some(JsNum(res)); }
        }
        s.listings[i].reserve = reserve;
        if let Some(r) = reserve { if ask < r.0 { s.listings[i].ask = r; } }
    }
    if !pulled.is_empty() {
        let wd = s.withdrawn.get_or_insert_with(JsMap::new);
        for l in s.listings.iter() {
            if pulled.contains(&l.bbl) { wd.set(&l.bbl, crate::state::types::GameStateWithdrawnEntry { m: JsNum(month), ask: l.ask }); }
        }
        s.listings.retain(|l| !pulled.contains(&l.bbl));
    }
    for i in 0..s.listings.len() {
        let l = &s.listings[i];
        if let Some(lender) = l.receiverFor.as_deref().filter(|x| !x.is_empty()) {
            if l.expiresM.0 <= month && s.holdings.get(&l.bbl).is_none() && !is_civic_land(s, &l.bbl) {
                let t = super::firmops::reo_term(s, lender);
                relist_reo(s, p, &mut snap, i);
                s.listings[i].expiresM = JsNum(month + t);
            }
        }
    }
    let offered = bid_on(s, month);
    for l in s.listings.iter_mut().filter(|l| l.expiresM.0 <= month && offered.contains(&l.bbl)) { l.expiresM = JsNum(month + 1.0); }
    let mut keep: Vec<bool> = Vec::with_capacity(s.listings.len());
    for l in s.listings.iter() {
        let held = s.holdings.get(&l.bbl).is_some();
        let talking = s.talks.as_ref().is_some_and(|t| t.get(&l.bbl).is_some());
        keep.push((l.expiresM.0 > month || talking) && !held && !is_civic_land(s, &l.bbl));
    }
    for (l, k) in s.listings.iter().zip(keep.iter()) {
        if !*k && s.holdings.get(&l.bbl).is_none() && l.expiresM.0 <= month {
            s.withdrawn.get_or_insert_with(JsMap::new).set(&l.bbl, crate::state::types::GameStateWithdrawnEntry { m: JsNum(month), ask: l.ask });
        }
    }
    let mut it = keep.into_iter();
    s.listings.retain(|_| it.next().unwrap());
}

// ---------------------------------------------------------------- the broker who calls you first (broker.ts)

/// broker.ts EARLY_FEES and EARLY_WINDOW_M.
const EARLY_FEES: f64 = 3.0;
const EARLY_WINDOW_M: f64 = 2.0;
const FADE_M: f64 = 72.0;
const FIRSTS: [&str; 8] = ["Marsh", "Calloway", "Whitfield", "Ostrander", "Vail", "Kerrigan", "Boland", "Ashe"];
const SECONDS: [&str; 8] = ["Reade", "Colton", "Fenwick", "Drummond", "Hale", "Quinn", "Marsden", "Voss"];
fn seed_str(s: &GameState) -> String { crate::fmt::number_to_string(s.seed.0) }

/// broker.ts houseBrokerName
pub fn house_broker_name(s: &GameState, i: f64) -> String {
    let i = crate::fmt::number_to_string(i);
    let a = FIRSTS[(super::demand::hash01(&format!("bk:{}:{i}:a", seed_str(s))) * 8.0).floor() as usize];
    let b = SECONDS[(super::demand::hash01(&format!("bk:{}:{i}:b", seed_str(s))) * 8.0).floor() as usize];
    if a == b { format!("{a} & Partners") } else { format!("{a} {b}") }
}
/// broker.ts brokerScore
pub fn broker_score(s: &GameState, id: &str) -> f64 {
    let Some(rel) = s.brokerRel.as_ref().and_then(|r| r.get(id)) else { return 0.0 };
    // (the fees are all there is to it: a first look you passed on is no mark against you, `look_odds`)
    let raw = rel.fees.0;
    if s.month.0 - rel.lastFeeM.0 > FADE_M { raw * 0.5 } else { raw }
}
/// HOW OFTEN A SHOP THAT KNOWS YOU RINGS ABOUT A CLASS OF BUILDING. It gives its first call to whoever is likely to act,
/// and what it knows of that is what you did with the ones it gave you: the share you took up, by the rule of succession
/// (Laplace, 1774), which is even odds before the first and never quite none or all after. A look you passed on makes the
/// next of that class less likely and touches nothing else. A record left alone for FADE_M is forgotten.
///
/// The ones it has out with you and has not heard about count as shown. A record was written only when a look lapsed, so
/// until the first two months were up every new listing was even odds: 28 first calls in one month, from shops that had
/// not had an answer to the last.
pub fn look_odds(s: &GameState, id: &str, class: &str) -> f64 {
    let l = s.brokerRel.as_ref().and_then(|r| r.get(id)).and_then(|r| r.looks.as_ref()).and_then(|l| l.get(class)).filter(|l| s.month.0 - l.m.0 <= FADE_M);
    let (shown, taken) = l.map_or((0.0, 0.0), |l| (l.shown.0, l.taken.0));
    look_odds_of(shown + looks_out(s, id), taken)
}
fn look_odds_of(shown: f64, taken: f64) -> f64 { (taken + 1.0) / (shown + 2.0) }
/// The first looks a shop has out with you that you have neither opened talks on nor let lapse.
fn looks_out(s: &GameState, id: &str) -> f64 {
    s.listings.iter().filter(|l| l.via.as_deref() == Some(id) && l.earlyUntilM.is_some() && s.talks.as_ref().is_none_or(|t| t.get(&l.bbl).is_none())).count() as f64
}
/// A first look of that class acted on or passed, or a deal closed through the shop.
pub(super) fn note_look(s: &mut GameState, id: &str, class: &str, acted: bool) {
    let m = s.month;
    let Some(rel) = s.brokerRel.as_mut().and_then(|r| r.get_mut(id)) else { return };
    let looks = rel.looks.get_or_insert_with(JsMap::new);
    let (shown, taken) = looks.get(class).filter(|l| m.0 - l.m.0 <= FADE_M).map_or((0.0, 0.0), |l| (l.shown.0, l.taken.0));
    looks.set(class, crate::state::types::GameStateBrokerRelLooksEntry { shown: JsNum(shown + 1.0), taken: JsNum(taken + if acted { 1.0 } else { 0.0 }), m });
}
/// brokerLooks(s, id): the classes the shop has a record of you on, and how often it rings about each.
pub(crate) fn broker_looks(s: &GameState, id: &str) -> serde_json::Value {
    let looks = s.brokerRel.as_ref().and_then(|r| r.get(id)).and_then(|r| r.looks.as_ref());
    serde_json::Value::Array(looks.into_iter().flat_map(|l| l.keys()).map(|c| serde_json::json!({ "class": c, "odds": look_odds(s, id, c) })).collect())
}
/// broker.ts relFor: the shop's record of you, opened on first use; its name.
pub(super) fn rel_for(s: &mut GameState, id: &str) -> String {
    let n: f64 = id.get(1..).and_then(|x| x.parse::<f64>().ok()).filter(|v| *v != 0.0 && !v.is_nan()).unwrap_or(0.0);
    let name = house_broker_name(s, n);
    let month = s.month;
    let rels = s.brokerRel.get_or_insert_with(JsMap::new);
    if rels.get(id).is_none() { rels.set(id, crate::state::types::GameStateBrokerRelEntry { name, fees: JsNum(0.0), lastFeeM: month, ignores: JsNum(0.0), looks: None }); }
    rels.get(id).unwrap().name.clone()
}
/// broker.ts maybeEarlyLook: a known shop rings before the tape (listing `i`).
pub fn maybe_early_look(s: &mut GameState, i: usize, address: &str, class: &str) {
    if s.brokersOff.unwrap_or(false) { return; }
    let bbl = s.listings[i].bbl.clone();
    let id = super::beliefs::broker_id_for(s, &bbl);
    if broker_score(s, &id) < EARLY_FEES { return; }
    let listed_m = crate::fmt::number_to_string(s.listings[i].listedM.0);
    // A FIRST LOOK GOES TO ONE BUYER. The shop has other clients (beliefs.rs shop_of: the firms that hear of its listings
    // first), and each is as likely to act as you were before it had any record of you. Asked about you alone, three shops
    // rang one small firm about half of everything a city put up for sale.
    let yours = look_odds(s, &id, class);
    let others = super::bidround::clients_for(s, &id, &bbl, class == "land") * look_odds_of(0.0, 0.0);
    if super::demand::hash01(&format!("look:{}:{bbl}:{listed_m}", seed_str(s))) >= yours / (yours + others) { return; }
    let name = rel_for(s, &id);
    let month = s.month.0;
    let li = &mut s.listings[i];
    li.earlyUntilM = Some(JsNum(month + EARLY_WINDOW_M));
    li.via = Some(id);
    let text = format!("{name} called you first: {address} is coming to market at {}. You have the first look for {} months.", super::demand::money(li.ask.0), crate::fmt::number_to_string(EARLY_WINDOW_M));
    s.news.insert(0, crate::state::types::NewsItem { q: s.month, kind: crate::state::types::NewsItemKind::Deal, text, bbl: Some(bbl), why: None, lease: None });
}

// ---------------------------------------------------------------- the defaults

/// The building's address as the news prints it.
fn address(rec: &ParcelRecord) -> String { rec.address.clone() }

/// refreshListings' blocked: on the tape, yours, merged, ground-leased, the city's, or a live job's site.
fn blocked(s: &GameState, listed: &HashSet<String>, bbl: &str) -> bool {
    held_back(s, listed, bbl) || s.cityJobs.iter().flatten().any(|j| j.bbl == bbl && !j.orphaned.unwrap_or(false))
        || super::firmreview::under_contract(s, bbl).is_some()
}
/// `blocked`, less the live jobs and the lots under contract.
fn held_back(s: &GameState, listed: &HashSet<String>, bbl: &str) -> bool {
    listed.contains(bbl) || s.holdings.get(bbl).is_some() || s.merged.as_ref().is_some_and(|m| m.get(bbl).is_some())
        || s.cityGroundLeases.as_ref().is_some_and(|g| g.get(bbl).is_some()) || is_civic_land(s, bbl)
}
/// The sites of the live jobs.
fn live_jobs(s: &GameState) -> FxSet<&str> { s.cityJobs.iter().flatten().filter(|j| !j.orphaned.unwrap_or(false)).map(|j| j.bbl.as_str()).collect() }

/// Whether a private owner's loan is in default as the town's loan books count one: a balloon unpaid, or payments ninety days
/// behind (DEFAULT_DPD_M). One missed month put the building on the market at what a buyer would pay that day.
fn in_default(x: &StreetLoan) -> bool { x.balloonM.is_some() || x.arrearsMs.0 >= T::DEFAULT_DPD_M }
/// An owner that sold because it was behind and has caught up takes the building off the market: nothing makes it sell any
/// more, and it was asking a forced seller's price. (Your own talks with it are heard out, as with any listing withdrawn.)
fn cured_owners_keep(s: &mut GameState) {
    let kept: HashSet<String> = s.listings.iter().filter(|l| l.distress == Some(true) && l.reason.is_none() && l.sellerId.is_none() && l.receiverFor.is_none() && l.loanBasis.is_none() && l.halfBuilt.is_none()
        && !s.talks.as_ref().is_some_and(|t| t.get(&l.bbl).is_some())
        && s.streetLoans.as_ref().and_then(|x| x.get(&l.bbl)).is_some_and(|x| x.balloonM.is_none() && x.arrearsMs.0 == 0.0)).map(|l| l.bbl.clone()).collect();
    if !kept.is_empty() { s.listings.retain(|l| !kept.contains(&l.bbl)); }
}

/// sim.ts listDefaults: a firm's loan past its cure period is sold by its lender (at what clears the paper); a private
/// owner in default lists ahead of the court (at what its broker hears, not under the tape's floor or the court's).
pub fn list_defaults(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let mut listed: HashSet<String> = s.listings.iter().map(|l| l.bbl.clone()).collect();
    let mk = land::market_of(&s.econ);
    let mut snap = lots::TownSnap::new(s, p);
    // (bbl, the lender and the loan's balance and coupon where a desk sells)
    let mut todo: Vec<(String, Option<(String, f64, f64)>)> = Vec::new();
    for (bbl, cl) in s.cityLoans.iter().flat_map(|c| c.0.iter()) {
        if cl.status.as_str() != "workout" || cl.arrearsMs.map_or(0.0, |v| v.0) < T::NOTICE_M || cl.heldBy.as_deref().is_some_and(|x| !x.is_empty()) { continue; }
        todo.push((bbl.clone(), Some((cl.lender.clone(), cl.balance.0, cl.ratePct.0))));
    }
    let n_city = todo.len();
    // (what the town's buyers could pay is the same from one listing to the next: no book is written in between)
    let mut rooms = super::room::Carried::default();
    for (bbl, x) in s.streetLoans.iter().flat_map(|c| c.0.iter()) {
        // (an owner a month or two behind may yet catch up, and is not selling)
        if !in_default(x) { continue; }
        todo.push((bbl.clone(), None));
    }
    for (k, (bbl, lender)) in todo.into_iter().enumerate() {
        if blocked(s, &listed, &bbl) { continue; }
        if k >= n_city && owned_by_firm(s, &bbl) { continue; }
        let Some(rec) = lots::resolve_rec(p, s, &mut snap, &bbl) else { continue };
        let built = rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0;
        let listing = {
            let st: &GameState = s;
            let lp = value::LandPx::new(&st.econ, mk.as_ref());
            let value = super::appraise::conveyed_value(st, &lp, &rec, true, None);
            if !(value > 0.0) { continue; }
            let month = st.month.0;
            let mut j = serde_json::json!({ "bbl": bbl, "ask": 0, "listedM": 0, "expiresM": 0, "distress": true });
            let (n_ask, n_res, n_basis): (f64, f64, Option<f64>);
            match &lender {
                Some((name, balance, rate)) => {
                    let ask = super::streetloans::reo_ask(value);
                    let reserve = super::holderbooks::lender_reserve(st, &lp, &rec, &bbl, *balance, Some(*rate), value, ask);
                    j["reason"] = serde_json::json!("receiver");
                    j["receiverFor"] = serde_json::json!(name);
                    (n_ask, n_res, n_basis) = (ask, reserve, Some(crate::jsnum::min(value, max(0.0, *balance))));
                }
                None => {
                    let sn = RefCell::new(lots::TownSnap::new(st, p));
                    let recs = |b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b);
                    // the lot's own scheme: a building's buyers price its redevelopment and conversion on it too
                    let lot = mk.as_ref().and_then(|m| firmplans::lot_of(st, &rec, m));
                    let heard = rooms.on(|| super::bidround::forced_sale_ask(st, &lp, &recs, &rec, &bbl, value, lot.as_ref()));
                    let fetches = if heard > 0.0 { heard } else { value };
                    let mut ask = round(fetches / 1000.0) * 1000.0;
                    let reserve = match st.streetLoans.as_ref().and_then(|l| l.get(&bbl)) {
                        Some(loan) => {
                            let noi = if built { super::dealview::deal_view(st, &lp, &rec, &bbl, value, None, None, false, false, true, false).map(|v| v.income_pre()) } else { None };
                            let r = secured(st, loan.balance.0, loan.balance.0, value).unwrap_or_else(|| super::holderbooks::default_floor(st, Some(loan.ratePct.0), &rec, fetches, noi));
                            let r = round(r / 1000.0) * 1000.0;
                            ask = max(ask, r);
                            r
                        }
                        None => 0.0,
                    };
                    (n_ask, n_res, n_basis) = (ask, reserve, None);
                }
            }
            let mut li = serde_json::from_value::<Listing>(j).expect("listing");
            put_nums(&mut li, n_ask, month, month + LISTING_TERM_M, Some(n_res));
            if let Some(b) = n_basis { li.loanBasis = Some(JsNum(b)); }
            (li, value)
        };
        let (mut li, value) = listing;
        let ask = li.ask.0;
        if built { stamp_li(s, &rec, &mut li, None); }
        s.listings.push(li);
        let i = s.listings.len() - 1;
        listed.insert(bbl.clone());
        maybe_early_look(s, i, &address(&rec), rec.class.as_str());
        if super::econ::news_chance(s, &format!("motivated:{bbl}"), 0.6) {
            let gap = if value > 0.0 { (ask - value) / value } else { 0.0 };
            let vs = if gap.abs() < 0.005 { "at appraisal".to_string() } else {
                format!("{}% {} appraisal ({})", crate::fmt::number_to_string(round(gap.abs() * 100.0)), if gap < 0.0 { "under" } else { "over" }, super::demand::money(value))
            };
            let text = format!("Motivated seller: {} listed at {}, {vs}.", address(&rec), super::demand::money(ask));
            s.news.insert(0, crate::state::types::NewsItem { q: s.month, kind: crate::state::types::NewsItemKind::Event, text, bbl: None, why: None, lease: None });
        }
    }
}

// ---------------------------------------------------------------- the maturity window (streetLoans.ts)

/// streetLoans.ts REFI_LEAD_M: months before a balloon its owner works on the refinancing.
const REFI_LEAD_M: f64 = 12.0;

/// streetLoans.ts holderBorrow: a holder re-papers its buildings, biggest first, at the cheapest desk that writes more
/// and has room, to `ltv_cap` of each, at a coupon under `max_rate_pct`. Returns what it raised net of the table, and
/// the dearest coupon it paid.
#[allow(clippy::too_many_arguments)]
pub fn holder_borrow(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, holder_id: &str, bbls: &[String], want: f64, max_rate_pct: f64, ltv_cap: f64) -> (f64, f64) {
    if s.streetLoans.is_none() { s.streetLoans = Some(JsMap::new()); }
    if s.holderCash.is_none() { s.holderCash = Some(JsMap::new()); }
    let Some(h) = owners::holder_by_id(s, p, holder_id) else { return (0.0, 0.0) };
    if !(want > 0.0) { return (0.0, 0.0); }
    let mut extra: std::collections::HashMap<String, f64> = std::collections::HashMap::new();
    // (bbl, value, noi, class, what a lender reads of it)
    let mut deeds: Vec<(String, f64, f64, &'static str, super::quote::Reading<'static>)> = Vec::new();
    {
        let mk = land::market_of(&s.econ);
        let lp = value::LandPx::new(&s.econ, mk.as_ref());
        for bbl in bbls {
            let Some(rec) = lots::resolve_rec(p, s, snap, bbl) else { continue };
            if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { continue; }
            let grade = super::flats::grade_of(s, &rec);
            let v = s.streetDeedValue.as_ref().and_then(|d| d.get(bbl)).map_or_else(|| value::asset_value(&lp, &rec, &s.econ, grade, None), |x| x.0);
            if !(v > 0.0) { continue; }
            deeds.push((bbl.clone(), v, super::dealview::owners_noi_after_tax_yr(s, &rec, grade, v), rec.class.as_str(), super::balloon::read_of(s, &rec, Some(grade))));
        }
    }
    super::firmops::js_sort_by(&mut deeds, |a, b| b.1 - a.1);
    let (mut raised, mut rate) = (0.0, 0.0);
    let month = s.month.0;
    let who = super::holderlife::keeper_by_id(s, p, holder_id);
    for d in &deeds {
        if raised >= want { break; }
        let x = s.streetLoans.as_ref().unwrap().get(&d.0).cloned();
        if let Some(x) = &x { if x.status.as_str() == "default" || x.balloonM.is_some() || x.holderId != holder_id || x.share.is_some() { continue; } }
        let bal = x.as_ref().map_or(0.0, |x| x.balance.0);
        let qs: Vec<super::quote::DeskQuote> = super::streetloans::quotes_to(s, holder_id, &who, d.1, d.2, bal + (want - raised), Some(d.3), d.4).into_iter().filter(|q| s.econ.indexRate.0 + super::quote::spread_of(s, q.product, q.rate_pct) < max_rate_pct).collect();
        for q in qs {
            let Some(pr) = super::quote::product_by_id(q.product) else { continue };
            let head = super::liquid::writes(&s.econ, &pr, crate::jsnum::min(q.principal, ltv_cap * d.1), q.rate_pct, super::liquid::owner(s, holder_id, bal, f64::INFINITY)).0 - bal;
            if !(head > 0.0) { continue; }
            let cost0 = super::rivaldebt::product_cost(&s.econ, Some(q.product), 1.0, 0.0);
            let add = round(crate::jsnum::min(head, (want - raised) / max(0.5, 1.0 - cost0)));
            if !(add > 0.0) { continue; }
            let replacing = match &x { Some(x) if x.lender == q.lender => bal, _ => 0.0 };
            if bal + add < super::quote::product_by_id(q.product).map_or(0.0, |p| super::quote::loan_min(s, &p)) { continue; }
            if !super::streetloans::desk_has_room(s, q.lender, holder_id, bal + add, &extra, replacing, None) { continue; }
            let pen = x.as_ref().map_or(0.0, |x| super::holderfloor::street_prepay_penalty(x, month, &s.econ));
            // (the 1% and the cap are on the whole new loan, as yours are)
            let cost = super::rivaldebt::product_cost(&s.econ, Some(q.product), add, bal + add) + pen;
            if !(add > cost) { continue; }
            let floating = pr.floating;
            let cap: Option<crate::state::types::CityLoanCap> = floating.then(|| super::ratecap::bought(s, month + q.term_m).into());
            let spread = if floating { Some(JsNum(super::appr::js_num(&crate::fmt::to_fixed(q.rate_pct - super::pricing::short_index_of(&s.econ), 2)))) } else { None };
            let loan = match x.clone() {
                Some(mut x) => {
                    x.lender = q.lender.to_string(); x.product = q.product.to_string(); x.ratePct = JsNum(q.rate_pct);
                    x.originM = JsNum(month); x.maturityM = JsNum(month + q.term_m); x.extensions = Some(JsNum(0.0));
                    x.balance = JsNum(bal + add);
                    (x.spread, x.cap) = (spread, cap);
                    x.status = serde_json::from_value(serde_json::json!("current")).unwrap();
                    x
                }
                None => serde_json::from_value(serde_json::json!({
                    "bbl": d.0, "lender": q.lender, "holderId": holder_id, "holder": h.name, "balance": JsNum(add),
                    "ratePct": JsNum(q.rate_pct), "product": q.product, "originM": month, "maturityM": JsNum(month + q.term_m),
                    "klass": d.3, "status": "current", "arrearsMs": 0, "noiYr": JsNum(round(d.2)), "value": JsNum(round(d.1)),
                    "spread": spread, "cap": cap,
                })).expect("street loan"),
            };
            s.streetLoans.as_mut().unwrap().set(&d.0, loan);
            super::aptcap::lent(s, q.lender, bal + add);
            *extra.entry(q.lender.to_string()).or_insert(0.0) += add;
            let cash = s.holderCash.as_mut().unwrap();
            let c0 = cash.get(holder_id).map_or(0.0, |v| v.0);
            cash.set(holder_id, JsNum(round(c0 + add - cost)));
            raised += add - cost;
            rate = max(rate, q.rate_pct);
            break;
        }
    }
    (round(raised), rate)
}

/// streetLoans.ts maturityReviews: a year before its balloon each owner reads its takeout; a gap it can fund (its
/// cash, what its book clears by then, borrowing against its other buildings) is a review, one it cannot is a sale
/// ahead of the balloon (its note's key: TypeScript hands back the note itself, which a later holder's borrowing can
/// re-paper, so the caller reads it off the book when it lists). Marks each note's window (leadM) and its gap.
pub fn maturity_reviews(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap) -> (HashSet<String>, Vec<String>) {
    let mut review: HashSet<String> = HashSet::new();
    let mut duress: Vec<String> = Vec::new();
    let Some(l0) = s.streetLoans.as_ref() else { return (review, duress) };
    let keys: Vec<String> = l0.keys().map(String::from).collect();
    let none: std::collections::HashMap<String, f64> = std::collections::HashMap::new();
    // the debt service of each holder that borrows below, as it was before: its next loan is read against that
    let mut svc: crate::fxhash::FxMap<String, f64> = Default::default();
    let month = s.month.0;
    for bbl in keys {
        let Some(x) = s.streetLoans.as_ref().unwrap().get(&bbl) else { continue };
        let left = x.maturityM.0 - month;
        if left <= 0.0 || left > REFI_LEAD_M || x.status.as_str() == "default" || x.balloonM.is_some() { continue; }
        if x.leadM.is_some_and(|m| m.0 >= x.originM.0) { continue; }
        let x = x.clone();
        s.streetLoans.as_mut().unwrap().get_mut(&bbl).unwrap().leadM = Some(JsNum(month));
        if s.listings.iter().any(|l| l.bbl == bbl) || s.holdings.get(&bbl).is_some() { continue; }
        // what its holder owes each desk (exposureOf)
        let mut held: std::collections::HashMap<String, f64> = std::collections::HashMap::new();
        for (_, y) in s.streetLoans.as_ref().unwrap().0.iter().filter(|(_, y)| y.holderId == x.holderId) {
            let v = held.get(&y.lender).copied().unwrap_or(0.0);
            held.insert(y.lender.clone(), v + y.balance.0 * y.share.map_or(1.0, |v| v.0));
        }
        let mut takeout = 0.0;
        let read = super::streetloans::read_of(s, lots::resolve_rec(p, s, snap, &bbl).as_ref());
        for q in super::streetloans::shop_offers(s, &x.holderId, &super::holderlife::keeper_by_id(s, p, &x.holderId), x.value.0, x.noiYr.0, x.balance.0, Some(&x.klass), read, None) {
            let replacing = if q.lender == x.lender { x.balance.0 } else { 0.0 };
            let offer = crate::jsnum::min(q.principal, super::streetloans::room_left(s, q.lender, &x.holderId, &none, replacing, Some(&held)).floor());
            if crate::jsnum::min(offer, x.balance.0) >= super::quote::product_by_id(q.product).map_or(0.0, |p| super::quote::loan_min(s, &p)) { takeout = max(takeout, offer); }
        }
        let gap = round(x.balance.0 - takeout);
        let cash = super::streetloans::purse(s, &x.holderId);
        // (what no new lender covers, its own gives it time for: workout.rs)
        if gap <= 0.0 || x.arrearsMs.0 == 0.0 && super::workout::counts_on_time(s, &x.lender, x.noiYr.0, x.balance.0, x.ratePct.0, x.extensions, cash) { s.streetLoans.as_mut().unwrap().get_mut(&bbl).unwrap().gap = None; review.insert(bbl); continue; }
        s.streetLoans.as_mut().unwrap().get_mut(&bbl).unwrap().gap = Some(JsNum(gap));
        let service = svc.get(&x.holderId).copied().unwrap_or_else(|| s.streetLoans.as_ref().unwrap().0.iter().filter(|(_, y)| y.holderId == x.holderId)
            .fold(0.0, |t, (_, y)| { let (i, a) = super::streetloans::street_debt_service(s, y); t + i + a }));
        let net = s.holderCfads.as_ref().and_then(|c| c.get(&x.holderId)).map_or(0.0, |c| c.cfads.0) / 12.0 - service;
        let mut fund = cash + left * max(0.0, net);
        if fund < gap {
            let h = owners::holder_by_id(s, p, &x.holderId);
            if let Some(h) = h.filter(|h| h.kind != crate::state::types::SellerKind::Lender && holderlife::estate_death_m(s, h).is_none()) {
                let others: Vec<String> = s.streetDeedHolder.iter().flat_map(|d| &d.0).filter(|(b, id)| *id == h.id && *b != bbl && s.holdings.get(b).is_none()).map(|(b, _)| b.clone()).collect();
                svc.entry(x.holderId.clone()).or_insert(service);
                let hm = holderlife::holder_mind(s, &h);
                let (raised, _) = holder_borrow(s, p, snap, &h.id, &others, gap - fund, s.econ.indexRate.0 + hm.premium_pp, hm.ltv_target);
                fund += raised;
                // (kept for this loan from today: until the quarter's read counted the gap, it went home as money nobody needed)
                if let Some(cf) = s.holderCfads.as_mut().and_then(|c| c.get_mut(&h.id)) { cf.cap = JsNum(cf.cap.0 + round(crate::jsnum::min(raised, gap))); }
            }
        }
        if fund >= gap { review.insert(bbl); } else { duress.push(bbl); }
    }
    (review, duress)
}

// ---------------------------------------------------------------- the owners' reviews

/// rivals.ts CONTRACT_CLOSE_M: months a contract takes to close.
const CONTRACT_CLOSE_M: f64 = 2.0;
/// propmarket.ts LOSS_AVERSION
const LOSS_AVERSION: f64 = 0.15;

/// propmarket.ts anchoredAsk: a building's seller asks over the value toward what it paid (loss aversion).
pub fn anchored_ask(s: &GameState, rec: &ParcelRecord, value: f64) -> f64 {
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { return value; }
    match super::holdertax::last_sale(s, &rec.bbl) { Some((basis, _)) if basis > value => value + LOSS_AVERSION * (basis - value), _ => value }
}

/// firmDeals.ts onSellerClock with an estate's due month: the listing runs no later than the seller must sell.
fn on_seller_clock_due(s: &GameState, li: &mut Listing, due_m: Option<f64>) {
    let Some(d) = due_m else { return super::firmops::on_seller_clock(s, li) };
    if li.receiverFor.as_deref().is_some_and(|x| !x.is_empty()) || !(d >= s.month.0) { return; }
    if d + 1.0 < li.expiresM.0 {
        li.expiresM = JsNum(max(s.month.0 + 1.0, d + 1.0));
        li.clock = Some(crate::state::types::ListingClock::Estate);
    }
}

/// sim.ts holderAsk: a holder asks from its own read of what the market pays, anchored, never under its reserve. The
/// listing is not on the tape yet (the read looks there for a disclosed roll). `read`: that read at the listing's ask,
/// where it has been made.
fn holder_ask(s: &GameState, p: &JsMap<ParcelRecord>, rec: &ParcelRecord, li: &mut Listing, read: Option<f64>) {
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { return; }
    let ask = {
        let now = || { let mk = land::market_kept(&s.econ); super::sellerread::seller_read_of(s, &value::LandPx::new(&s.econ, mk.as_deref()), p, rec, &li.bbl, li.ask.0, li.holder.as_deref()) };
        debug_assert!(read.is_none_or(|r| r.to_bits() == now().to_bits()));
        let read = read.unwrap_or_else(now);
        if !(read > 0.0) { return; }
        if super::tapetalk::sells_on_plan(li, true) { return super::tapetalk::ask_on_plan(li, s.month.0, read, anchored_ask(s, rec, read)); }
        max(round(anchored_ask(s, rec, read) / 1000.0) * 1000.0, li.reserve.map_or(0.0, |v| v.0))
    };
    li.ask = JsNum(ask);
}

/// holderEvents.ts eventReviews: the deeds whose holders review their books this month on an event.
pub fn event_reviews(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap) -> HashSet<String> {
    let mut out = HashSet::new();
    let ids: Vec<String> = s.holderLife.iter().flat_map(|l| l.0.iter()).filter(|(_, v)| v.reviewM.is_some_and(|m| m.0 == s.month.0)).map(|(k, _)| k.clone()).collect();
    if ids.is_empty() { return out; }
    match s.streetDeedHolder.as_ref() {
        None => { for id in &ids { for b in super::holderfloor::holdings_of(s, p, snap, id) { out.insert(b); } } }
        Some(seen) => {
            for (b, id) in seen.0.iter() { if ids.contains(id) && s.holdings.get(b).is_none() { out.insert(b.clone()); } }
        }
    }
    out
}

/// holderLife.ts holderKeepPlan: the holder's best plan for a deed it holds, on its own mind (plans.ts
/// holderPlanValues: the plan library through a firm with the holder's mind, as an owner). None for a lender.
pub fn holder_keep_plan(s: &GameState, h: &Holder, rec: &ParcelRecord, view: &super::dealview::DealView, bbl: &str) -> Option<firmplans::PlanValue> {
    if h.kind == crate::state::types::SellerKind::Lender { return None; }
    let mut hm = holderlife::holder_mind(s, h);
    if let Some(rev) = super::holderfloor::revealed_premium(s, &h.id, bbl) { hm.premium_pp = rev; }
    let basis = T::CAPITAL_BASIS.iter().find(|(k, _)| *k == hm.capital).map(|(_, b)| *b).unwrap();
    // every holder is this firm, but for its id, its name and its mind
    static HOLDER: std::sync::OnceLock<Rival> = std::sync::OnceLock::new();
    let mut r = HOLDER.get_or_init(|| serde_json::from_value(serde_json::json!({
        "id": "", "name": "", "cash": 0, "debt": 0, "bbls": [], "targetLtv": 0, "bornM": 0, "quirks": [],
        "mind": { "v": 1, "capital": "family_office", "basis": "unlevered", "premiumPp": 0, "ltvTarget": 0, "ltvMax": 0,
            "holdYears": null, "horizon": { "kind": "indefinite" }, "build": "none",
            "box": { "classes": null, "land": "never", "plans": [], "worn": true },
            "edge": { "buildCost": 1, "leaseMonths": 1, "leaseRent": 1 }, "outlook": { "optimism": 0, "extrapolation": 0 }, "people": [], "foundedM": 0 },
    })).expect("holder as a firm")).clone();
    (r.id, r.name) = (format!("holder:{}", h.id), h.id.clone());
    let m = r.mind.as_mut().unwrap();
    (m.capital, m.basis) = (CapitalSource::from_js(hm.capital).expect("a capital"), TargetBasis::from_js(basis).expect("a basis"));
    (m.premiumPp, m.ltvTarget, m.ltvMax) = (JsNum(hm.premium_pp), JsNum(hm.ltv_target), JsNum(hm.ltv_max));
    m.r#box.plans = hm.plans.iter().map(|k| PlanKind::from_js(k).expect("a plan")).collect();
    firmplans::plan_values(s, &r, rec, Some(view), &firmplans::PlanOpts { owner: true, ..Default::default() }, false, None).into_iter().next()
}

/// sim.ts holderWorks: a keeper whose building has worn below standard repositions it where that is its best plan.
fn holder_works(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, h: &Holder, rec: &ParcelRecord, bbl: &str, value: f64) {
    if s.deedWorks.as_ref().is_some_and(|w| w.get(bbl).is_some()) { return; }
    let g = super::flats::grade_of(s, rec);
    if !super::holderfloor::does_works(s, h, g) { return; }
    let (q, spend, months) = {
        let mk = land::market_kept(&s.econ);
        let lp = value::LandPx::new(&s.econ, mk.as_deref());
        let Some(view) = super::dealview::deal_view(s, &lp, rec, bbl, value, Some(g), None, false, false, false, false) else { return };
        let Some(holder) = owners::holder_of(s, p, snap, bbl) else { return };
        if holder.id != h.id { return; }
        let Some(best) = holder_keep_plan(s, &holder, rec, &view, bbl) else { return };
        if best.plan != "reposition" { return; }
        let Some(w) = best.inputs.works else { return };
        (w.cond_idx, round(w.cost), w.months)
    };
    let done = s.month.0 + max(1.0, months);
    s.deedWorks.get_or_insert_with(JsMap::new).set(bbl, crate::state::types::GameStateDeedWorksEntry { q: JsNum(q), doneM: JsNum(done), cost: JsNum(spend), holderId: h.id.clone() });
    let text = format!("{} is repositioning {}: {} of work, done in {} months.", h.name, rec.address, super::demand::money(spend), crate::fmt::number_to_string(max(1.0, months)));
    s.news.insert(0, crate::state::types::NewsItem { q: s.month, kind: crate::state::types::NewsItemKind::Info, text, bbl: Some(bbl.to_string()), why: None, lease: None });
}

/// holderFloor.ts revealHolding: what a holder's holding of a building reveals about its premium, at what it paid in
/// today's money (the in-service year's market for a deed with no sale on record).
fn reveal_holding(s: &mut GameState, h: &Holder, rec: &ParcelRecord, bbl: &str, view: &super::dealview::DealView, value: f64) {
    if super::holderfloor::revealed_premium(s, &h.id, bbl).is_some() || !(value > 0.0) { return; }
    let px = {
        let mk = land::market_of(&s.econ);
        let lp = value::LandPx::new(&s.econ, mk.as_ref());
        let bas = super::holdertax::holder_basis(s, &lp, rec, bbl, h.since.0, Some(&h.id), value);
        if bas.bought_m.is_none() && bas.in_service_y < T::START_YEAR { value * super::holdertax::real_cre_level(bas.in_service_y) } else { value }
    };
    if super::holderfloor::reveal_premium(s, h, rec, bbl, view, px).is_some() {
        if let Some(r) = s.holderPrem.as_mut().and_then(|m| m.get_mut(bbl)) { r.held = Some(true); }
    }
}

/// sim.ts listReviews (the month's, not the opening's): the maturity window's sales ahead of the balloon; the
/// once, what each holder's holdings reveal of its premium; then each private owner's
/// annual review (or an event's, or the maturity window's), listing where its own read clears its floor, else
/// deciding what to do with what it keeps.
pub fn list_reviews(s: &mut GameState, p: &JsMap<ParcelRecord>) { list_reviews_at(s, p, false) }
/// listReviews with its `opening` flag: at the opening the reviews have a past, and a review that fell in the
/// LISTING_TERM_M - 1 months before it listed then.
pub fn list_reviews_at(s: &mut GameState, p: &JsMap<ParcelRecord>, opening: bool) {
    let bbls = lots::town_lots(p);
    let mut listed: HashSet<String> = s.listings.iter().map(|l| l.bbl.clone()).collect();
    let mut snap = lots::TownSnap::new(s, p);
    let mk = land::market_of(&s.econ);
    let month = s.month.0;
    let (mat_review, duress) = maturity_reviews(s, p, &mut snap);
    'sales: for bbl in duress {
        if blocked(s, &listed, &bbl) || owned_by_firm(s, &bbl) { continue; }
        let Some(x) = s.streetLoans.as_ref().and_then(|l| l.get(&bbl)).cloned() else { continue };
        let Some(rec) = lots::resolve_rec(p, s, &mut snap, &bbl) else { continue };
        let built = rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0;
        let li = 'terms: {
            let st: &GameState = s;
            let lp = value::LandPx::new(&st.econ, mk.as_ref());
            let value = super::appraise::conveyed_value(st, &lp, &rec, true, None);
            if !(value > 0.0) { continue 'sales; }
            let sn = RefCell::new(lots::TownSnap::new(st, p));
            let recs = |b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b);
            let lot = mk.as_ref().and_then(|m| firmplans::lot_of(st, &rec, m));
            let heard = super::bidround::forced_sale_ask(st, &lp, &recs, &rec, &bbl, value, lot.as_ref());
            let li = |ask: f64, reserve: f64, distress: bool| {
                let mut li = serde_json::from_value::<Listing>(serde_json::json!({ "bbl": bbl, "ask": 0, "listedM": 0, "expiresM": 0, "reason": "maturity", "holder": x.holderId })).expect("listing");
                if distress { li.distress = Some(true); }
                put_nums(&mut li, ask, month, max(month + 1.0, x.maturityM.0 - CONTRACT_CLOSE_M), Some(reserve));
                li
            };
            // WHILE THERE IS TIME FOR A SALE IT IS AN ORDINARY ONE, as a firm's is (firmdebt.rs maturity_window). The loan is
            // months from due and paid to date, so its owner asks what it believes the building brings and comes down month by
            // month, to what pays off the loan or what a buyer would pay today, if that is more. It used to ask, the month its
            // lender said no, what the best buyer in town had the money for: one owing $991,000 for nine more months asked
            // $471,000 for a site appraised at $1.57M. An appraisal is what a building brings when "a reasonable time is
            // allowed for exposure in the open market" (12 CFR 34.42), and this owner has that time. Once it has not, it asks
            // what a buyer pays today (come_down).
            // https://www.law.cornell.edu/cfr/text/12/34.42
            if x.maturityM.0 - month > super::position::exec_sell_m() {
                let own = super::appraise::conveyed_value(st, &lp, &rec, false, None);
                let read = if built { super::sellerread::seller_read_of(st, &lp, p, &rec, &bbl, own, Some(&x.holderId)) } else { own };
                let clears = clears_loan(st, &bbl);
                // (what it owes is more than it believes the market pays: no sale repays the lender, so it goes on paying and keeps
                // the building till the loan falls due, as a firm does. Such an owner asked $9,000 for a lot appraised at $55,000, a
                // year early, on a loan it was paying)
                if read < clears { continue 'sales; }
                break 'terms li(round(read / 1000.0) * 1000.0, max(clears, round(heard / 1000.0) * 1000.0), false);
            }
            let noi = if built { super::dealview::deal_view(st, &lp, &rec, &bbl, value, None, None, false, false, true, false).map(|v| v.income_pre()) } else { None };
            // (what a court would net from a buyer in town, not from the appraisal: come_down, above)
            let fetches = if heard > 0.0 { heard } else { value };
            let reserve = secured(st, x.balance.0, x.balance.0, value).unwrap_or_else(|| super::holderbooks::default_floor(st, Some(x.ratePct.0), &rec, fetches, noi));
            let reserve = round(reserve / 1000.0) * 1000.0;
            let ask = round(max(fetches, reserve) / 1000.0) * 1000.0;
            li(ask, reserve, true)
        };
        let mut li = li;
        if built { stamp_li(s, &rec, &mut li, None); }
        if li.distress != Some(true) { holder_ask(s, p, &rec, &mut li, None); }
        s.listings.push(li);
        let i = s.listings.len() - 1;
        listed.insert(bbl.clone());
        maybe_early_look(s, i, &rec.address, rec.class.as_str());
        let text = format!("{} has put {} up for sale before its loan from {} comes due: no lender will refinance the balance.", x.holder, rec.address, x.lender);
        s.news.insert(0, crate::state::types::NewsItem { q: s.month, kind: crate::state::types::NewsItemKind::Event, text, bbl: Some(bbl.clone()), why: None, lease: None });
    }
    let ev_review = event_reviews(s, p, &mut snap);
    // once, before the first review: what each private holder's holding of a building reveals about its premium
    if s.holdRevealM.is_none() {
        s.holdRevealM = Some(JsNum(month));
        for bbl in bbls.iter() {
            if s.holdings.get(bbl).is_some() || owned_by_firm(s, bbl) { continue; }
            let Some(h) = owners::holder_of(s, p, &mut snap, bbl) else { continue };
            if h.kind == crate::state::types::SellerKind::Lender { continue; }
            let Some(rec) = lots::resolve_rec(p, s, &mut snap, bbl) else { continue };
            if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { continue; }
            let hv = { let lp = value::LandPx::new(&s.econ, mk.as_ref()); super::holderfloor::holder_view(s, &lp, &rec, bbl, Some(&h.id)) };
            if let Some((view, value)) = hv { reveal_holding(s, &h, &rec, bbl, &view, value); }
        }
    }
    // Each deed whose review is due, as its holder reads it, on the state as it stands: a deed comes up once, and what the
    // reviews write (the other deeds' listings, the news, a broker's standing, a keeper's works) none of this reads, but
    // for the floor's exchange, which is looked for again at the deed's turn (on_tape). `floor` is None for an estate's,
    // which reads the tape whole and waits for its turn. `asked`: where the floor lets it list, the ask it starts from and
    // the seller's read at that. (The tape only grows meanwhile, so a floor only falls: what lists now lists then.)
    struct Review { ev: bool, age: f64, holder: Holder, rec: ParcelRecord, value: f64, anchored: f64, floor: Option<Option<(super::holderfloor::Floor, String)>>, asked: Option<(f64, f64)>, wanted: Option<bool> }
    let reviews: Vec<Option<Box<Review>>> = {
        let st: &GameState = s;
        let (jobs, signed) = (live_jobs(st), super::firmreview::all_under_contract(st));
        let (lp, sn) = (value::LandPx::new(&st.econ, mk.as_ref()), RefCell::new(snap.clone()));
        // (each buyer's money read once for all the buildings the brokers call about: the reviews only read)
        let _books = super::room::room_memo_scope();
        let recs = |b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b);
        let mut reads = lanes::read(st, &lp, &recs, bbls.len(), 64, |lp, recs, i| {
            let bbl = &bbls[i];
            let off = held_back(st, &listed, bbl) || jobs.contains(bbl.as_str()) || signed.contains(bbl.as_str());
            debug_assert_eq!(off, blocked(st, &listed, bbl));
            if off { return None; }
            let ev = ev_review.contains(bbl) || mat_review.contains(bbl);
            let (mut age, mut seen) = (0.0, None);
            if !ev {
                // deedBasisMonth, keeping the lot and the holder it reads
                let basis_m = match st.lastTradeM.as_ref().and_then(|m| m.get(bbl)) {
                    Some(t) => t.0,
                    None => {
                        let rec = recs(bbl)?;
                        let h = owners::holder_of_rec(st, p, bbl, &rec)?;
                        let m = holderlife::holder_basis_month(st, &h, bbl);
                        seen = Some((rec, h));
                        m
                    }
                };
                age = mod12(month - basis_m);
                if age != 0.0 && !(opening && age < LISTING_TERM_M) { return None; }
                if month - age - basis_m < 12.0 { return None; }
            }
            let (rec, holder) = match seen { Some(x) => x, None => { let rec = recs(bbl)?; let h = owners::holder_of_rec(st, p, bbl, &rec)?; (rec, h) } };
            if holder.kind == crate::state::types::SellerKind::Lender { return None; }
            if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { return None; }
            let conveyed = super::appraise::conveyed_value(st, lp, &rec, false, None);
            if conveyed <= 0.0 { return None; }
            let read = super::sellerread::seller_read_of(st, lp, p, &rec, bbl, conveyed, Some(&holder.id));
            let value = if read != 0.0 && !read.is_nan() { read } else { conveyed };
            let anchored = anchored_ask(st, &rec, value);
            let floor = if holderlife::tax_status_of(&holder) == "estate" { None } else { Some(holder_floor_read(st, p, &mut lots::TownSnap::new(st, p), lp, &rec, bbl, value, None)) };
            let asked = floor.iter().flatten().map(|(f, id)| told(f.clone(), id.clone())).find(|f| !(value < f.0)).map(|(reserve, id, _)| {
                let ask = max(round(anchored / 1000.0) * 1000.0, reserve);
                (ask, super::sellerread::seller_read_of(st, lp, p, &rec, bbl, ask, Some(&id)))
            });
            // (nobody in town would pay its lowest price: the broker does not take it on)
            let lowest = floor.iter().flatten().map(|(f, id)| told(f.clone(), id.clone()).0).find(|f| !(value < *f));
            let lot = lowest.and(mk.as_ref()).and_then(|m| firmplans::lot_of(st, &rec, m));
            Some((Box::new(Review { ev, age, holder, rec, value, anchored, floor, asked, wanted: None }), lowest, lot))
        });
        let calls: Vec<_> = reads.iter().flatten().filter_map(|(r, lowest, lot)| Some(super::bidround::Call { rec: &r.rec, own: r.value, lowest: (*lowest)?, lot: lot.as_ref() })).collect();
        let mut taken = super::bidround::brokers_take(st, &lp, &recs, &calls).into_iter();
        for (r, ..) in reads.iter_mut().flatten().filter(|x| x.1.is_some()) { r.wanted = taken.next(); }
        reads.into_iter().map(|x| x.map(|x| x.0)).collect()
    };
    for (bbl, review) in bbls.iter().zip(reviews) {
        let Some(review) = review else { continue };
        let Review { ev, age, holder, rec, value, anchored, floor, asked, wanted } = *review;
        let life = s.holderLife.as_ref().and_then(|l| l.get(&holder.id));
        let why = life.filter(|l| ev && l.reviewM.is_some_and(|m| m.0 == month)).and_then(|l| l.reviewWhy);
        // its floor on the tape as the reviews before it left it (an exchange into a replacement)
        let mut now = || holder_floor_on(s, p, &mut snap, &value::LandPx::new(&s.econ, mk.as_ref()), &rec, bbl, value, None);
        let fl = match floor { Some(f) => f.map(|(f, id)| told(f.on_tape(s, bbl), id)), None => now() };
        debug_assert_eq!(fl, now());
        let Some((reserve, fl_holder, due_m)) = fl.filter(|f| !(value < f.0) && wanted.unwrap_or_else(|| {
            let (st, sn) = (&*s, RefCell::new(lots::TownSnap::new(s, p)));
            let lot = mk.as_ref().and_then(|m| firmplans::lot_of(st, &rec, m));
            super::bidround::broker_takes(st, &value::LandPx::new(&st.econ, mk.as_ref()), &|b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b), &rec, value, f.0, lot.as_ref())
        })) else {
            if age == 0.0 { holder_works(s, p, &mut snap, &holder, &rec, bbl, value); }
            continue;
        };
        let listed_m = month - age;
        let ask = round(anchored / 1000.0) * 1000.0;
        let mut li: Listing = serde_json::from_value(serde_json::json!({
            "bbl": bbl, "ask": 0, "listedM": 0, "expiresM": 0, "holder": fl_holder,
            "reason": why.map_or_else(|| serde_json::json!("review"), |w| serde_json::to_value(w).unwrap()),
        })).expect("listing");
        put_nums(&mut li, max(ask, reserve), listed_m, listed_m + LISTING_TERM_M, Some(reserve));
        on_seller_clock_due(s, &mut li, due_m);
        stamp_li(s, &rec, &mut li, None);
        // (its floor may have fallen since, and the ask it starts from with it: then the read is made again)
        let read = asked.filter(|a| a.0.to_bits() == li.ask.0.to_bits()).map(|a| a.1);
        holder_ask(s, p, &rec, &mut li, read);
        s.listings.push(li);
        let i = s.listings.len() - 1;
        listed.insert(bbl.clone());
        maybe_early_look(s, i, &rec.address, rec.class.as_str());
    }
}

// ---------------------------------------------------------------- the denominator effect (holderAlloc.ts)

/// holderAlloc.ts ERP, ALLOC_RANGE, ALLOC_REVIEW_MONTH; investors.ts RE_ALLOC.
const ERP: f64 = 0.046;
pub(super) const ALLOC_RANGE: f64 = 0.03;
pub(super) const ALLOC_REVIEW_MONTH: f64 = 6.0;
pub(super) const RE_ALLOC: f64 = 0.108;

/// holderAlloc.ts eqIndex: the liquid book's level, off the town's own economy.
pub fn eq_index(e: &crate::state::types::Econ) -> f64 {
    let nominal = e.outputIdx.map_or(1.0, |v| v.0) * e.cpi.map_or(1.0, |v| v.0);
    let ey = max(0.01, e.indexRate.0 / 100.0 - e.inflExp.map_or(0.02, |v| v.0) + ERP);
    nominal / ey
}

/// holderAlloc.ts rebalanceSales: at the fiscal year's close, each institution whose real estate has run over its
/// policy range sells the excess, smallest deeds first that cover it. Writes each institution's books (holderAlloc).
pub fn rebalance_sales(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, bbls: &[String]) -> Vec<(String, String)> {
    if mod12(s.month.0) != ALLOC_REVIEW_MONTH { return Vec::new(); }
    let mut books: Vec<(String, JsMap<JsNum>)> = Vec::new();
    {
        let mk = land::market_of(&s.econ);
        let lp = value::LandPx::new(&s.econ, mk.as_ref());
        for bbl in bbls {
            if s.holdings.get(bbl).is_some() || owned_by_firm(s, bbl) { continue; }
            let Some(h) = owners::holder_of(s, p, snap, bbl) else { continue };
            if h.kind != crate::state::types::SellerKind::Institution { continue; }
            let Some(rec) = lots::resolve_rec(p, s, snap, bbl) else { continue };
            if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { continue; }
            let v = s.streetDeedValue.as_ref().and_then(|d| d.get(bbl)).map_or_else(|| value::asset_value(&lp, &rec, &s.econ, super::flats::grade_of(s, &rec), None), |x| x.0);
            if !(v > 0.0) { continue; }
            let at = match books.iter().position(|(id, _)| *id == h.id) { Some(i) => i, None => { books.push((h.id.clone(), JsMap::new())); books.len() - 1 } };
            books[at].1.set(bbl, JsNum(round(v)));
        }
    }
    let eq = eq_index(&s.econ);
    let mut a = s.holderAlloc.take().unwrap_or_else(JsMap::new);
    let gone: Vec<String> = a.keys().filter(|id| !books.iter().any(|(b, _)| b == id)).map(String::from).collect();
    for id in gone { a.remove(&id); }
    let mut out: Vec<(String, String)> = Vec::new();
    for (id, deeds) in books {
        let re = deeds.0.iter().fold(0.0, |acc, (_, x)| acc + x.0);
        let other = match a.get(&id) {
            None => re * (1.0 - RE_ALLOC) / RE_ALLOC,
            Some(prev) => {
                let (mut sold, mut bought) = (0.0, 0.0);
                for (k, v) in prev.book.0.iter() { if deeds.get(k).is_none() { sold += v.0; } }
                for (k, v) in deeds.0.iter() { if prev.book.get(k).is_none() { bought += v.0; } }
                max(0.0, prev.other.0 * eq / prev.eq.0 + sold - bought)
            }
        };
        a.set(&id, crate::state::types::GameStateHolderAllocEntry { eq: JsNum(eq), other: JsNum(round(other)), book: deeds.clone() });
        if !(re / (re + other) > RE_ALLOC + ALLOC_RANGE) { continue; }
        let mut excess = re - RE_ALLOC * (re + other);
        let mut left: Vec<(String, f64)> = deeds.0.iter().filter(|(b, _)| !s.listings.iter().any(|l| l.bbl == *b)).map(|(b, v)| (b.clone(), v.0)).collect();
        super::firmops::js_sort_by(&mut left, |x, y| { let d = x.1 - y.1; if d != 0.0 && !d.is_nan() { d } else if x.0 < y.0 { -1.0 } else { 1.0 } });
        while excess > 0.0 && !left.is_empty() {
            let i = left.iter().position(|(_, v)| *v >= excess).unwrap_or(left.len() - 1);
            let (bbl, v) = left.remove(i);
            out.push((bbl, id.clone()));
            excess -= v;
        }
    }
    s.holderAlloc = Some(a);
    out
}

/// refreshListings' denominator-effect sales (the month's, not the opening's): each listed on the seller's own read,
/// its reserve the lesser of its floor and that read (an institution that must cut takes the broker's value).
pub fn list_rebalance(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let bbls = lots::town_lots(p);
    let mut listed: HashSet<String> = s.listings.iter().map(|l| l.bbl.clone()).collect();
    let mut snap = lots::TownSnap::new(s, p);
    let mk = land::market_of(&s.econ);
    let month = s.month.0;
    for (bbl, holder) in rebalance_sales(s, p, &mut snap, &bbls) {
        if blocked(s, &listed, &bbl) { continue; }
        let Some(rec) = lots::resolve_rec(p, s, &mut snap, &bbl) else { continue };
        let got = {
            let st: &GameState = s;
            let lp = value::LandPx::new(&st.econ, mk.as_ref());
            let conveyed = super::appraise::conveyed_value(st, &lp, &rec, false, None);
            if !(conveyed > 0.0) { continue; }
            let read = super::sellerread::seller_read_of(st, &lp, p, &rec, &bbl, conveyed, Some(&holder));
            let value = if read != 0.0 && !read.is_nan() { read } else { conveyed };
            let fl = holder_floor_on(st, p, &mut snap, &lp, &rec, &bbl, value, None);
            let reserve = round(crate::jsnum::min(fl.map_or(value, |f| f.0), value) / 1000.0) * 1000.0;
            (reserve, round(anchored_ask(st, &rec, value) / 1000.0) * 1000.0)
        };
        let (reserve, ask) = got;
        let mut li: Listing = serde_json::from_value(serde_json::json!({
            "bbl": bbl, "ask": 0, "listedM": 0, "expiresM": 0, "holder": holder, "reason": "rebalance",
        })).expect("listing");
        put_nums(&mut li, max(ask, reserve), month, month + LISTING_TERM_M, Some(reserve));
        stamp_li(s, &rec, &mut li, None);
        holder_ask(s, p, &rec, &mut li, None);
        s.listings.push(li);
        let i = s.listings.len() - 1;
        listed.insert(bbl.clone());
        maybe_early_look(s, i, &rec.address, rec.class.as_str());
    }
}

// ---------------------------------------------------------------- the register's own life

/// owners.ts tickHolders: an older save's pending exit, on its month (the first due), still the register's.
fn tick_holders(s: &mut GameState, p: &JsMap<ParcelRecord>) -> (Vec<String>, bool, Option<String>) {
    let month = s.month.0;
    let due = s.holderPend.as_ref().filter(|v| !v.is_empty()).and_then(|v| v.iter().position(|x| x.m.0 <= month));
    if let Some(i) = due {
        let pend = s.holderPend.as_mut().unwrap().remove(i);
        if s.holderPend.as_ref().unwrap().is_empty() { s.holderPend = None; }
        let mut snap = lots::TownSnap::new(s, p);
        let free: Vec<String> = pend.bbls.iter().filter(|b| !s.listings.iter().any(|l| &l.bbl == *b) && s.holdings.get(b).is_none() && !owned_by_firm(s, b)
            && lots::resolve_rec(p, s, &mut snap, b).is_some()).cloned().collect();
        if !free.is_empty() { return (free, pend.distress, Some(pend.kind)); }
    }
    (Vec::new(), false, None)
}

/// Whether an owner on the register is out of choices: a settlement, a partner's share or a loan nobody will refinance
/// has to be paid. (An estate is not: its tax can wait, and its floor counts what waiting costs.)
fn must_sell(distress: Option<bool>, reason: Option<ListingReason>) -> bool { reason == Some(ListingReason::Maturity) || distress == Some(true) }
/// The least an owner that must sell can take: what pays its own loan off the deed and the cost of the sale, and never
/// more than it asks. What keeping the building would be worth to it is not a price it can hold out for, since it cannot
/// keep it (The Dictionary of Real Estate Appraisal, Appraisal Institute, "liquidation value": the seller is under
/// extreme compulsion to sell).
fn must_sell_floor(s: &GameState, bbl: &str, ask: f64) -> f64 { crate::jsnum::min(ask, clears_loan(s, bbl)) }
/// The price that pays an owner's loan off the deed and the cost of the sale.
fn clears_loan(s: &GameState, bbl: &str) -> f64 {
    let owed = s.streetLoans.as_ref().and_then(|l| l.get(bbl)).map_or(0.0, |x| x.balance.0 + super::holderfloor::street_prepay_penalty(x, s.month.0, &s.econ));
    round(owed / (1.0 - firmplans::street_sale_cost(1_000_000.0, s) / 1_000_000.0) / 1000.0) * 1000.0
}

/// sim.ts listRegisterDeed: one deed of a register holder's sale, listed on the seller's terms.
fn list_register_deed(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, distress: bool, reason: &str, bbls: &[String]) {
    if s.listings.iter().any(|l| l.bbl == bbl) || s.holdings.get(bbl).is_some() || is_civic_land(s, bbl) { return; }
    if !distress && super::firmreview::under_contract(s, bbl).is_some() { return; }
    let Some(rec) = ({ let mut sn = lots::TownSnap::new(s, p); lots::resolve_rec(p, s, &mut sn, bbl) }) else { return };
    let mk = land::market_of(&s.econ);
    let (mut li, due_m) = {
        let st: &GameState = s;
        let lp = value::LandPx::new(&st.econ, mk.as_ref());
        let v = super::appraise::conveyed_value(st, &lp, &rec, distress, None);
        if v <= 0.0 { return; }
        let heard = if distress {
            let sn = RefCell::new(lots::TownSnap::new(st, p));
            let rs = |b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b);
            let lot = mk.as_ref().and_then(|m| firmplans::lot_of(st, &rec, m));
            super::bidround::forced_sale_ask(st, &lp, &rs, &rec, bbl, v, lot.as_ref())
        } else { 0.0 };
        let ask = round((if distress { if heard > 0.0 { heard } else { v } } else { anchored_ask(st, &rec, v) }) / 1000.0) * 1000.0;
        let mut sn = lots::TownSnap::new(st, p);
        let mut fl = holder_floor_on(st, p, &mut sn, &lp, &rec, bbl, v, Some(bbls));
        if let Some(f) = fl.as_mut().filter(|_| distress) { let owed = st.streetLoans.as_ref().and_then(|l| l.get(bbl)).map_or(0.0, |x| x.balance.0); f.0 = if secured(st, owed, owed, v).is_some() { clears_loan(st, bbl) } else { must_sell_floor(st, bbl, ask) }; }
        let mut li: Listing = serde_json::from_value(serde_json::json!({ "bbl": bbl, "ask": 0, "listedM": 0, "expiresM": 0, "reason": reason })).expect("listing");
        let month = st.month.0;
        put_nums(&mut li, match &fl { Some(f) => max(ask, f.0), None => ask }, month, month + LISTING_TERM_M, Some(fl.as_ref().map_or(0.0, |f| f.0)));
        if distress { li.distress = Some(true); }
        if let Some(f) = &fl { li.holder = Some(f.1.clone()); }
        (li, fl.and_then(|f| f.2))
    };
    on_seller_clock_due(s, &mut li, due_m);
    if rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 { stamp_li(s, &rec, &mut li, None); }
    if !distress { holder_ask(s, p, &rec, &mut li, None); }
    s.listings.push(li);
    let i = s.listings.len() - 1;
    maybe_early_look(s, i, &rec.address, rec.class.as_str());
}

/// sim.ts listHolderExit (the month's): the register's events (holderEvents.ts tickHolderLives) listed by the law the
/// holding is in, then an older save's pending exits (owners.ts tickHolders).
pub fn list_holder_exit(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let events = super::holderevents::tick_holder_lives(s, p);
    let mut groups: Vec<(&'static str, Vec<String>)> = Vec::new();
    for ev in &events { match groups.iter_mut().find(|(r, _)| *r == ev.reason) { Some(g) => g.1.push(ev.bbl.clone()), None => groups.push((ev.reason, vec![ev.bbl.clone()])) } }
    for ev in &events {
        let g = groups.iter().find(|(r, _)| *r == ev.reason).unwrap().1.clone();
        list_register_deed(s, p, &ev.bbl, ev.distress, ev.reason, &g);
    }
    let (bbls, distress, kind) = tick_holders(s, p);
    let reason = if kind.as_deref() == Some("estate") { "estate" } else { "voluntary" };
    for b in &bbls { list_register_deed(s, p, b, distress, reason, &bbls); }
}

/// The lots that came to market this month, whoever sells them, and the buildings whose owners chose to sell, each at no less
/// than its broker's opinion of what it would bring (bidround.rs lot_opinion, building_opinion). An owner asked its own read
/// of a building however far that was under what others would pay: its broker had called them and only said that they would
/// come to its lowest price. An owner that must sell, and a lender, are priced on the same calls already (forced_sale_ask). The appraisal is a year behind the sales it follows, and an owner that asked it sold
/// to the first caller at under what builders were paying. Its lowest price stays its own.
fn price_new(s: &mut GameState, p: &JsMap<ParcelRecord>, fresh: impl Fn(&Listing) -> bool) {
    let new: Vec<usize> = (0..s.listings.len()).filter(|&i| fresh(&s.listings[i]) && s.listings[i].halfBuilt.is_none()).collect();
    if new.is_empty() { return; }
    let asks = {
        let st: &GameState = s;
        let mk = land::market_of(&st.econ);
        let (lp, sn, m) = (value::LandPx::new(&st.econ, mk.as_ref()), RefCell::new(lots::TownSnap::new(st, p)), mk.as_ref());
        // (one scope for every building: a firm's room and reserve are the same whichever of them it is asked about)
        let _books = room::scope_on(st);
        lanes::read(st, &lp, &|b: &str| lots::resolve_rec(p, st, &mut sn.borrow_mut(), b), new.len(), 1, |lp, recs, k| {
            let li = &st.listings[new[k]];
            let rec = recs(&li.bbl)?;
            let bare = rec.class == AssetClass::Land || !truthy(Some(rec.bldgArea));
            if !bare && (must_sell(li.distress, li.reason) || li.distress == Some(true) || li.receiverFor.is_some()) { return None; }
            let lot = m.and_then(|m| firmplans::lot_of(st, &rec, m));
            let heard = if bare { super::bidround::lot_opinion } else { super::bidround::building_opinion };
            let says = round(heard(st, lp, recs, &rec, li.ask.0, lot.as_ref()) / 1000.0) * 1000.0;
            (says > li.ask.0).then_some(says)
        })
    };
    for (i, ask) in new.into_iter().zip(asks) { if let Some(a) = ask { s.listings[i].ask = JsNum(a); } }
}

/// sim.ts refreshListings, the month's (the opening's is `refresh_listings_opening`): the
/// register's exits, the tape re-read, the defaults, the owners' reviews, the denominator effect, the land tape.
pub fn refresh_listings(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    list_holder_exit(s, p);
    reprice_tape(s, p);
    list_defaults(s, p);
    list_reviews(s, p);
    list_rebalance(s, p);
    land_sales(s, p);
    let m = s.month.0;
    price_new(s, p, |l| l.listedM.0 == m);
    super::orphans::tag_frames(s, p);
}
/// sim.ts refreshListings(…, opening = true): the tape with a past. The register's exits replayed for the months a
/// listing lives, each dated the month it came up; the owners' reviews with theirs; no denominator effect.
pub fn refresh_listings_opening(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    list_holder_exit(s, p);
    let mut age = 1.0;
    while age < LISTING_TERM_M {
        let before: HashSet<String> = s.listings.iter().map(|l| l.bbl.clone()).collect();
        list_holder_exit(s, p);
        for l in s.listings.iter_mut() { if !before.contains(&l.bbl) { l.listedM = JsNum(l.listedM.0 - age); l.expiresM = JsNum(l.expiresM.0 - age); } }
        age += 1.0;
    }
    reprice_tape(s, p);
    list_defaults(s, p);
    list_reviews_at(s, p, true);
    land_sales(s, p);
    price_new(s, p, |_| true);
}

#[cfg(test)]
mod tests {
    use super::cut_ask;
    #[test]
    fn a_cut_never_reaches_nothing() {
        assert_eq!(cut_ask(1_000_000.0), 985_000.0);
        assert_eq!(cut_ask(33_000.0), 32_505.0);
        let mut ask = 499.0;
        for _ in 0..600 { ask = cut_ask(ask); assert!(ask >= 1.0, "{ask}"); }
    }
}
