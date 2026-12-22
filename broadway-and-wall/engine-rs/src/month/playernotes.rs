//! The notes the player owns, a month of them (notes.ts `serviceNotes`): the collateral sold
//! out from under the note (repaid out of the proceeds), the coupon, a maturity repaid by the
//! firm's refinancing (dealView's sizing) and its cash and line, a note going bad (`goBad`), arrears
//! piling up, a reinstatement or a payoff when the building and the firm can fund one, and the keys
//! offered by a borrower under water. privateCredit.ts `clearPrivateOrigination`.
//!
//! Taking the deed (`takeDeed`: a deed in lieu here, the auction's foreclosure) with its wrecked roll, and
//! rivals.ts `clearRivalClaims`.
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::demand::money;
use super::lots::{self, TownSnap};
use super::networth::collateral_as_is;
use super::privatecredit::firm_short;
use super::value::LandPx;
use super::{dealview, fund, land, mark, rivaldebt, workout};

/// notes.ts FILE_COST
pub const FILE_COST: f64 = 0.02;

fn cl(lo: f64, hi: f64, x: f64) -> f64 { max(lo, min(hi, x)) }
fn or(x: Option<JsNum>, d: f64) -> f64 { x.map_or(d, |v| v.0) }
fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}
/// notes.ts ownerOcc
pub fn owner_occ(r: Option<&Rival>) -> f64 { match r { Some(r) => cl(0.15, 0.95, or(r.occ, 0.6)), None => 0.35 } }
fn rival_ix(s: &GameState, id: &str) -> Option<usize> { s.rivals.iter().position(|r| r.id == id) }
fn note_mut<'a>(s: &'a mut GameState, i: usize) -> &'a mut Note { &mut s.notes.as_mut().unwrap()[i] }

/// privateCredit.ts clearPrivateOrigination
pub fn clear_private_origination(s: &mut GameState, n: &Note) {
    if n.privateOriginated != Some(true) { return; }
    let ri = rival_ix(s, &n.obligorId);
    let me = firm_short(s);
    if s.cityLoans.as_ref().and_then(|c| c.get(&n.bbl)).is_some_and(|row| row.lender == me) {
        s.cityLoans.as_mut().unwrap().remove(&n.bbl);
    }
    if let Some(i) = ri { rivaldebt::sync_debt(s, i); }
}
/// notes.ts goBad: it stopped paying, said once
fn go_bad(s: &mut GameState, i: usize, what: String) {
    let month = s.month;
    let n = note_mut(s, i);
    n.perf = NotePerf::Nonperforming;
    if n.toldM.is_some() { return; }
    n.toldM = Some(month);
    let text = format!("{what}. You are owed {} on a loan that cost you {}. You can {}.", money(n.face.0), money(n.basis.0),
        if n.mods.0 >= 1.0 { "foreclose or sell it" } else { "extend it once, foreclose, or sell it" });
    news(s, NewsItemKind::Warn, text);
}

/// notes.ts serviceNotes
pub fn service_notes(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) {
    let len = s.notes.as_ref().map_or(0, |v| v.len());
    let mut i = len;
    while i > 0 {
        i -= 1;
        let n = s.notes.as_ref().unwrap()[i].clone();
        let Some(rec) = lots::resolve_rec(p, s, snap, &n.bbl) else { s.notes.as_mut().unwrap().remove(i); continue };
        let ri = rival_ix(s, &n.obligorId);
        let dead = ri.is_none_or(|k| s.rivals[k].failedM.is_some());

        if let Some(k) = ri {
            if !s.rivals[k].bbls.iter().any(|b| *b == n.bbl) {
                let got = if n.perf == NotePerf::Performing { n.face.0 } else {
                    min(n.face.0 + or(n.arrears, 0.0), round(collateral_as_is(&rec, &s.econ, owner_occ(Some(&s.rivals[k])))))
                };
                s.cash = JsNum(s.cash.0 + got);
                fund::log_books(s, "sold", got);
                clear_private_origination(s, &n);
                news(s, if got >= n.basis.0 { NewsItemKind::Deal } else { NewsItemKind::Warn }, format!("Loan repaid on sale · {} · {} against {} owed; it cost you {}. {}",
                    n.address, money(got), money(n.face.0), money(n.basis.0), if got >= n.basis.0 { "You got back at least what you paid." } else { "The sale fell short, and the rest is lost." }));
                s.notes.as_mut().unwrap().remove(i);
                continue;
            }
        }
        let cpn = round((n.face.0 * n.ratePct.0) / 100.0 / 12.0);
        let mk = if !dead {
            let m = land::market_of(&s.econ);
            let lp = LandPx::new(&s.econ, m.as_ref());
            Some(mark::mark_asset(s, &lp, &s.rivals[ri.unwrap()], &rec, false))
        } else { None };
        let noi_mo = mk.as_ref().map_or(0.0, |x| x.noi / 12.0);
        let funds = if !dead {
            let r = &s.rivals[ri.unwrap()];
            max(0.0, r.cash.0) + max(0.0, workout::line_room(s, r, or(r.aum, 0.0), or(r.markNoi, 0.0), or(r.markLand, 0.0)))
        } else { 0.0 };
        let refi_for = |s: &GameState| -> f64 {
            let Some(x) = mk.as_ref().filter(|x| x.v > 0.0) else { return 0.0 };
            let m = land::market_of(&s.econ);
            let lp = LandPx::new(&s.econ, m.as_ref());
            match dealview::deal_view(s, &lp, &rec, &n.bbl, x.v, None, None, false, false, false, false) { Some(v) => min(v.debt_a * x.v, v.debt_cap), None => 0.0 }
        };
        let take_out = |s: &mut GameState, amt: f64| {
            let Some(k) = ri else { return };
            let lent = min(amt, refi_for(s));
            let own = min(max(0.0, s.rivals[k].cash.0), amt - lent);
            s.rivals[k].cash = JsNum(s.rivals[k].cash.0 - own);
            rivaldebt::add_to_line(s, k, amt - own);
        };

        if n.perf == NotePerf::Performing && n.filedM.is_none() {
            s.cash = JsNum(s.cash.0 + cpn);
            note_mut(s, i).collected = JsNum(n.collected.0 + cpn);
            fund::log_books(s, "interest", cpn);
            if s.month.0 >= n.maturityM.0 {
                if !dead && refi_for(s) + funds >= n.face.0 {
                    s.cash = JsNum(s.cash.0 + n.face.0);
                    fund::log_books(s, "sold", n.face.0);
                    if let Some(k) = ri { take_out(s, n.face.0); rivaldebt::drop_deed(s, k, &n.bbl); }
                    clear_private_origination(s, &n);
                    let collected = n.collected.0 + cpn;
                    news(s, NewsItemKind::Deal, format!("Loan repaid when due · {} · {} · {} on a loan that cost you {}, plus {} of interest.", n.address, n.obligor, money(n.face.0), money(n.basis.0), money(collected)));
                    s.notes.as_mut().unwrap().remove(i);
                    continue;
                }
                go_bad(s, i, format!("{} could not repay the loan on {} when it came due", n.obligor, n.address));
                continue;
            }
            let short = cpn - noi_mo;
            if dead || (short > 0.0 && (mk.as_ref().unwrap().v <= n.face.0 || funds < short)) {
                go_bad(s, i, format!("{} has stopped paying on {}", n.obligor, n.address));
            }
            continue;
        }
        let arrears = min(cpn * 24.0, or(n.arrears, 0.0) + cpn);
        note_mut(s, i).arrears = Some(JsNum(arrears));
        let legal = if n.filedM.is_some() { round(n.face.0 * FILE_COST) } else { 0.0 };
        let reinstate = round(arrears * 1.05) + legal;
        let owed = n.face.0 + arrears;
        let refi_now = if !dead { refi_for(s) } else { 0.0 };
        let can_pay_off = !dead && refi_now + funds >= round(n.face.0 * 1.02 + arrears);
        let can_reinstate = !dead && noi_mo >= cpn && mk.as_ref().unwrap().v > owed + reinstate && funds >= reinstate;
        if can_reinstate || can_pay_off {
            if can_reinstate {
                let k = ri.unwrap();
                let own = min(max(0.0, s.rivals[k].cash.0), reinstate);
                s.rivals[k].cash = JsNum(s.rivals[k].cash.0 - own);
                rivaldebt::add_to_line(s, k, reinstate - own);
                s.cash = JsNum(s.cash.0 + reinstate);
                {
                    let nm = note_mut(s, i);
                    nm.collected = JsNum(nm.collected.0 + reinstate);
                }
                fund::log_books(s, "interest", reinstate);
                let nm = note_mut(s, i);
                nm.perf = NotePerf::Performing;
                nm.arrears = Some(JsNum(0.0));
                nm.filedM = None; nm.saleM = None; nm.toldM = None;
                news(s, NewsItemKind::Deal, format!("Loan caught up · {} · {} paid {} of missed payments{} and is paying on time again. {}", n.address, n.obligor, money(reinstate),
                    if legal != 0.0 { " and legal costs" } else { "" }, if legal != 0.0 { "Foreclosure withdrawn." } else { "" }));
                continue;
            }
            let px = round(n.face.0 * 1.02 + arrears);
            take_out(s, px);
            if let Some(k) = ri { rivaldebt::drop_deed(s, k, &n.bbl); }
            s.cash = JsNum(s.cash.0 + px);
            fund::log_books(s, "sold", px);
            clear_private_origination(s, &n);
            news(s, NewsItemKind::Deal, format!("Loan paid off · {} · {} · {} with the missed payments, on a loan that cost you {}.", n.address, n.obligor, money(px), money(n.basis.0)));
            s.notes.as_mut().unwrap().remove(i);
            continue;
        }
        if !dead && mk.as_ref().unwrap().v < owed && noi_mo < cpn {
            let mut dv = super::streetmonth::DeskViews::new(p);
            take_deed(s, &mut dv, p, snap, &n, DeedHow::Deed);
            s.notes.as_mut().unwrap().remove(i);
            continue;
        }
    }
}

// ---------------------------------------------------------------- taking the deed

/// notes.ts takeDeed's `how`.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum DeedHow { Foreclosure, Deed }

/// types.ts autoLeaseOnClose: the house rule for a deed that closes, else whether any deed of yours auto-leases.
pub fn auto_lease_on_close(s: &GameState) -> bool {
    if let Some(v) = s.autoLeaseNew { return v; }
    s.holdings.0.iter().any(|(_, h)| h.autoLease == Some(true) && h.groundLeased != Some(true))
}

/// rivals.ts clearRivalClaims: every firm's book let go of a deed that left it.
pub fn clear_rival_claims(s: &mut GameState, bbl: &str) {
    for i in 0..s.rivals.len() {
        if !s.rivals[i].bbls.iter().any(|b| b == bbl) { continue; }
        let mut r = s.rivals[i].clone();
        r.bbls.retain(|b| b != bbl);
        super::firmops::forget_deed(Some(s), &mut r, bbl);
        s.rivals[i] = r;
    }
}

/// leasing.ts genRentRoll(s, rec, h, distressed) at a closing (settle): the roll, its tenants' deposits come across
/// on the settlement statement (types.ts moveDeposit on the deed, which is not on the book yet: the fund's for a
/// fund deed, else cash), and the street's listing with them (takeStreetListing).
pub(crate) fn settled_roll(s: &mut GameState, rec: &ParcelRecord, h: &mut Holding, distressed: bool) {
    let roll = super::leasingmonth::gen_rent_roll_unsettled(s, rec, h, distressed);
    if let Some(o) = roll.occ { h.occ = Some(JsNum(o)); }
    if let Some(r) = roll.res_rent_psf { h.resRentPsf = Some(JsNum(r)); }
    for t in &roll.tenants {
        let d = t.deposit.map_or(0.0, |v| v.0);
        if d != 0.0 && !d.is_nan() { move_deposit_of(s, h.fundOwned == Some(true), d); }
    }
    h.tenants.extend(roll.tenants);
    // takeStreetListing (a street roll's listing comes with it), then blocksOf (the vacant space, on the holding)
    if rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan() && lots::is_commercial(rec) {
        if let Some(street) = s.econ.streetRolls.as_ref().and_then(|r| r.get(&rec.bbl)).cloned() { take_street_listing(s, rec, h, street); }
        super::leasedesk::blocks_of(rec, h);
    }
}
/// types.ts moveDeposit on a deed by its vehicle (`fund_owned`): a live fund's deed's deposits are the fund's (a
/// refund it cannot pay is advanced, vehiclePay), every other deed's are cash. signing.rs move_deposit reads the
/// deed off the book; this one is handed it.
pub(crate) fn move_deposit_of(s: &mut GameState, fund_owned: bool, amt: f64) {
    if amt == 0.0 || amt.is_nan() { return; }
    let live = matches!(s.fund.as_ref().and_then(|f| f.val()), Some(f) if f.settled != Some(true));
    if fund_owned && live {
        if amt > 0.0 { fund::move_fund_cash(s.fund.as_mut().unwrap().val_mut().unwrap(), amt, "deposit"); } else { super::signing::vehicle_pay(s, -amt, "deposit"); }
    } else { s.cash = JsNum(s.cash.0 + amt); }
}
/// leasing.ts takeStreetListing: the street roll's ask, vacancy and make-ready come with the deed.
pub(crate) fn take_street_listing_of(s: &GameState, rec: &ParcelRecord, h: &mut Holding) {
    if let Some(street) = s.econ.streetRolls.as_ref().and_then(|r| r.get(&rec.bbl)).cloned() { take_street_listing(s, rec, h, street); }
}
fn take_street_listing(s: &GameState, rec: &ParcelRecord, h: &mut Holding, street: StreetRoll) {
    if let Some(a) = street.ask { h.ask = Some(a); }
    if let Some(v) = street.vac { h.askVac = Some(v); }
    if let Some(v) = street.vsf { h.askVsf = Some(v); }
    let month = s.month.0;
    let ready: Vec<StreetRollReadyItem> = street.ready.unwrap_or_default().into_iter().filter(|r| r.readyM.0 > month).collect();
    if !ready.is_empty() {
        let mut mr: Vec<HoldingMakeReadyItem> = h.makeReady.take().unwrap_or_default().into_iter().filter(|r| r.readyM.0 > month).collect();
        for r in ready {
            let block = super::leasedesk::block_id_for_sf(rec, h, r.r#use.as_str(), r.sf.0);
            mr.push(HoldingMakeReadyItem { sf: r.sf, readyM: r.readyM, r#use: Some(serde_json::from_value(serde_json::json!(r.r#use)).expect("a use")), blockId: block.map(JsNum) });
        }
        h.makeReady = Some(mr);
    }
}

/// notes.ts takeDeed: the deed is yours, worn, on the roll its obligor was running (wreckedRoll), off the firm's
/// book and the street's claims, printed on the tape as a distress sale at its mark.
pub fn take_deed(s: &mut GameState, dv: &mut super::streetmonth::DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, n: &Note, how: DeedHow) {
    let Some(rec) = lots::resolve_rec(p, s, snap, &n.bbl) else { return };
    let ri = rival_ix(s, &n.obligorId);
    let occ = owner_occ(ri.map(|i| &s.rivals[i]));
    let cost_basis = round(n.basis.0 + if how == DeedHow::Foreclosure { n.face.0 * FILE_COST } else { 0.0 });
    let assessed = round(collateral_as_is(&rec, &s.econ, occ));
    let mut j = serde_json::json!({ "bbl": n.bbl, "boughtM": 0, "costBasis": 0, "loan": null,
        "condition": "worn", "tenants": [], "cfHistory": [] });
    if s.landmarks.as_ref().is_some_and(|l| l.get(&n.bbl).is_some()) { j["landmarked"] = serde_json::json!(true); }
    if auto_lease_on_close(s) { j["autoLease"] = serde_json::json!(true); }
    let mut h: Holding = serde_json::from_value(j).expect("the deed taken");
    // set as numbers: a NaN is JSON's null, which the deed keeps as TypeScript does
    h.boughtM = s.month; h.costBasis = JsNum(cost_basis); h.assessed = Some(JsNum(assessed));
    // wreckedRoll: the market roll, culled to what the obligor was running; the deposits of those who left never came across
    settled_roll(s, &rec, &mut h, false);
    let total: f64 = h.tenants.iter().map(|t| t.sf.0).sum();
    let mut cur = total;
    let mut guard = 0;
    while !h.tenants.is_empty() && cur > total * occ && { let g = guard; guard += 1; g < 200 } {
        let k = (super::nation::draw(s, "econ") * h.tenants.len() as f64).floor() as usize;
        let gone = h.tenants.remove(k);
        cur -= gone.sf.0;
        let d = -gone.deposit.map_or(0.0, |v| v.0);
        if d != 0.0 && !d.is_nan() { s.cash = JsNum(s.cash.0 + d); }
    }
    if let Some(o) = h.occ { h.occ = Some(JsNum(min(o.0, occ))); }
    s.holdings.set(&n.bbl, h);
    if let Some(i) = ri {
        let mut r = s.rivals[i].clone();
        r.bbls.retain(|b| b != &n.bbl);
        super::firmops::note_lost(s, &mut r, &n.bbl);
        super::firmops::forget_deed(Some(s), &mut r, &n.bbl);
        s.rivals[i] = r;
        rivaldebt::drop_deed(s, i, &n.bbl);   // the debt went with the deed
    }
    clear_rival_claims(s, &n.bbl);
    super::orphans::release_frame(s, &n.bbl, 0.0);
    s.listings.retain(|l| l.bbl != n.bbl);
    s.approaches.remove(&n.bbl);
    if s.talks.as_ref().is_some_and(|t| t.get(&n.bbl).is_some()) {
        s.talks.as_mut().unwrap().remove(&n.bbl);
        if s.talks.as_ref().unwrap().is_empty() { s.talks = None; }
    }
    s.lastTradeM.get_or_insert_with(JsMap::new).set(&n.bbl, s.month);
    let mark = {
        let mk = land::market_of(&s.econ);
        let lp = LandPx::new(&s.econ, mk.as_ref());
        round(super::appraise::holding_value(&lp, &rec, &s.econ, &super::holding::HoldView::of(s.holdings.get(&n.bbl).unwrap()), Some(s.month.0)))
    };
    let me = firm_short(s);
    // the tape reads the deed as yours now (rawMarketAppraisal: ownedValueParts)
    let own_mv = if rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0 {
        let h = s.holdings.get(&n.bbl).unwrap().clone();
        Some(super::credit::owned_value(s, dv, &rec, &h))
    } else { None };
    super::comps::record_comp_own(s, &rec, mark, &me, &n.obligor, true, Some("worn"), false, None, own_mv);
    let h = s.holdings.get(&n.bbl).unwrap();
    let leased: f64 = h.tenants.iter().map(|t| t.sf.0).sum();
    let built = rec.bldgArea.0 > 0.0;
    let let_ = if built { format!("{}% leased", crate::fmt::number_to_string(round(100.0 * leased / max(1.0, rec.bldgArea.0)))) } else { "vacant site".to_string() };
    let text = match how {
        DeedHow::Deed => format!("Building handed to you instead of a foreclosure · {} from {}. Cost {}, worn condition, {}. Appraised at {}.", n.address, n.obligor, money(n.basis.0), let_, money(mark)),
        DeedHow::Foreclosure => format!("Won at foreclosure auction · {} · you bid your loan and nobody bid more. Cost {} in all, worn, {}, appraised at {}.", n.address, money(h.costBasis.0), let_, money(mark)),
    };
    news(s, NewsItemKind::Deal, text);
}

// ---------------------------------------------------------------- the paper the firms bought

/// The month on a loan a firm bought. It is paid as the bank was: the interest and principal the borrower pays, and
/// the balance when the building is sold or refinanced. A borrower who stops paying, or cannot repay at maturity, is
/// foreclosed on (the file takes its months); one who catches up is not. Returns whether the sale is due today.
fn rival_note_month(s: &mut GameState, p: &JsMap<ParcelRecord>, rn: &mut GameStateRivalNotesItem, to: usize) -> Option<bool> {
    let month = s.month.0;
    // (a save from before the loan was named: the one it bought was made before the longest file could have opened)
    let row = s.cityLoans.as_ref().and_then(|l| l.get(&rn.bbl)).filter(|x| rn.obligorId.as_ref().is_none_or(|o| x.obligorId == *o)
        && match rn.originM { Some(m) => x.originM.0 == m.0, None => rn.takeM.is_none_or(|t| x.originM.0 < t.0 - super::notesmonth::FILE_MAX_M) }).cloned();
    let Some(x) = row else {
        let ob = rn.obligorId.as_deref().and_then(|id| s.rivals.iter().position(|r| r.id == id));
        // a failed borrower's debts are its receiver's to settle: the lien takes the building on the file it has
        if ob.is_some_and(|i| s.rivals[i].failedM.is_some() && s.rivals[i].retiredM.is_none()) { return Some(file_due(s, rn)); }
        // sold, the loan is paid out of the price, which the building may not have fetched in full
        let sold = ob.is_some_and(|i| !s.rivals[i].bbls.contains(&rn.bbl));
        let got = if !sold { rn.face.0 } else {
            let town = super::maturities::Town::new(s, p);
            town.rec(s, &rn.bbl).map_or(rn.face.0, |rec| min(rn.face.0, round(collateral_as_is(&rec, &s.econ, owner_occ(ob.map(|i| &s.rivals[i]))))))
        };
        s.rivals[to].cash = JsNum(s.rivals[to].cash.0 + got);
        return None;
    };
    rn.obligorId = Some(x.obligorId.clone()); rn.originM = Some(x.originM);
    if x.arrearsMs.map_or(0.0, |v| v.0) == 0.0 {
        let paid = round(rn.face.0 * x.ratePct.0 / 100.0 / 12.0) + max(0.0, rn.face.0 - x.balance.0);
        s.rivals[to].cash = JsNum(s.rivals[to].cash.0 + paid);
    }
    rn.face = x.balance;
    if !(super::paper::in_default(&x) || month >= x.maturityM.0) { rn.takeM = None; return Some(false); }
    Some(file_due(s, rn))
}
/// The foreclosure on a loan a firm bought: filed the month its borrower defaults, on the steps when the file has run.
fn file_due(s: &GameState, rn: &mut GameStateRivalNotesItem) -> bool {
    use super::notesmonth::{FILE_MAX_M, FILE_MIN_M};
    let nts = crate::fmt::number_to_string;
    let due = rn.takeM.map_or_else(|| s.month.0 + FILE_MIN_M + (super::demand::hash01(&format!("{}:lto-file:{}:{}", nts(s.seed.0), rn.bbl, nts(s.month.0))) * (FILE_MAX_M - FILE_MIN_M + 1.0)).floor(), |t| t.0);
    rn.takeM = Some(JsNum(due));
    s.month.0 >= due
}

/// notes.ts takeRivalNotes: a firm that bought a defaulted loan forecloses when its file comes due. The sale is
/// on the steps (bidRound, open outcry, the face its credit bid): a bid over the face takes the deed, repays the
/// note and pays the old owner the surplus; else the note's buyer takes the deed on its credit bid.
pub fn take_rival_notes(s: &mut GameState, p: &JsMap<ParcelRecord>) {
    let n0 = s.rivalNotes.as_ref().map_or(0, |v| v.len());
    if n0 == 0 { return; }
    for k in (0..n0).rev() {
        let mut rn = s.rivalNotes.as_ref().unwrap()[k].clone();
        let to = s.rivals.iter().position(|x| x.id == rn.firmId);
        if let Some(to) = to.filter(|&i| s.rivals[i].failedM.is_none()) {
            match rival_note_month(s, p, &mut rn, to) {
                Some(false) => { s.rivalNotes.as_mut().unwrap()[k] = rn; continue; }
                Some(true) => {}
                None => { s.rivalNotes.as_mut().unwrap().remove(k); continue; }
            }
        }
        s.rivalNotes.as_mut().unwrap().remove(k);
        let town = super::maturities::Town::new(s, p);
        let rec = town.rec(s, &rn.bbl);
        let (Some(to), Some(rec)) = (to, rec) else { continue };
        if s.rivals[to].failedM.is_some() || s.holdings.get(&rn.bbl).is_some() { continue; }
        let Some(from) = crate::state::firm_of(&s.rivals, &rn.bbl) else { continue };
        if from == to { continue; }
        let face = rn.face.0;
        // the note buyer's credit bid (the face) is the floor a firm short of its own number must fund (bidRound)
        let li = super::bidround::RoundListing { bbl: rn.bbl.clone(), ask: face, distress: true, open: true, floor: Some(face), ..Default::default() };
        let bids = town.read(s, |lp, recs, lot_for| { let lot = lot_for(&rec); super::bidround::bid_round(s, lp, recs, &rec, &li, lot.as_ref(), None).0 });
        // the steps take a cheque, not a mortgage: nobody bids past what it can write that day (position.rs deployable)
        let mut room: Vec<(usize, f64)> = bids.iter().filter(|b| b.r != to && b.r != from && s.rivals[b.r].failedM.is_none())
            .map(|b| (b.r, min(b.bid, super::position::deployable(s, &town, &s.rivals[b.r])))).filter(|b| b.1 > face).collect();
        room.sort_by(|a, b| b.1.total_cmp(&a.1));
        // the owner's own listing comes down with its title
        s.listings.retain(|l| l.bbl != rn.bbl);
        let month = s.month;
        if let Some(&(t, bid)) = room.first() {
            let price = round(min(bid, max(face + 1000.0, room.get(1).map_or(0.0, |b| b.1))));
            super::paper::fund_cheque(s, &town, t, price);
            let mut fr = s.rivals[from].clone();
            fr.bbls.retain(|b| b != &rn.bbl);
            super::firmops::note_lost(s, &mut fr, &rn.bbl);
            super::firmops::forget_deed(Some(s), &mut fr, &rn.bbl);
            s.rivals[from] = fr;
            rivaldebt::drop_deed(s, from, &rn.bbl);
            {
                let tr = &mut s.rivals[t];
                tr.cash = JsNum(tr.cash.0 - price);
                super::cityjobs::note_deployed(tr, price);
                tr.bbls.push(rn.bbl.clone());
                tr.heldSince.get_or_insert_with(JsMap::new).set(&rn.bbl, month);
                super::transfer::note_deal(tr, &rn.bbl, month.0);
                tr.basis = Some(JsNum(round(tr.basis.map_or(0.0, |v| v.0) + price)));
            }
            s.rivals[to].cash = JsNum(s.rivals[to].cash.0 + face);   // the note is repaid in full
            let surplus = max(0.0, price - face);
            s.rivals[from].cash = JsNum(s.rivals[from].cash.0 + surplus);   // the surplus is the old owner's
            s.lastTradeM.get_or_insert_with(JsMap::new).set(&rn.bbl, month);
            let (tn, fname, toname) = (s.rivals[t].name.clone(), s.rivals[from].name.clone(), s.rivals[to].name.clone());
            super::comps::record_comp(s, &rec, price, &tn, &fname, true, Some("worn"), false, None);
            s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Event, bbl: None, why: None, lease: None,
                text: format!("{} took {} at the foreclosure auction for {}, more than the {} {} was owed on the loan it bought. {} is repaid; {} goes to {}.",
                    tn, rec.address, money(price), money(face), toname, toname, money(surplus), fname) });
            continue;
        }
        let mut fr = s.rivals[from].clone();
        fr.bbls.retain(|b| b != &rn.bbl);
        super::firmops::note_lost(s, &mut fr, &rn.bbl);
        super::firmops::forget_deed(Some(s), &mut fr, &rn.bbl);
        s.rivals[from] = fr;
        rivaldebt::drop_deed(s, from, &rn.bbl);
        {
            let tr = &mut s.rivals[to];
            tr.bbls.push(rn.bbl.clone());
            tr.heldSince.get_or_insert_with(JsMap::new).set(&rn.bbl, month);
            super::transfer::note_deal(tr, &rn.bbl, month.0);
            tr.basis = Some(JsNum(round(tr.basis.map_or(0.0, |v| v.0) + face * 0.7)));
        }
        s.lastTradeM.get_or_insert_with(JsMap::new).set(&rn.bbl, month);
        let (toname, fname) = (s.rivals[to].name.clone(), s.rivals[from].name.clone());
        s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Event, bbl: None, why: None, lease: None,
            text: format!("{} took {} from {} by foreclosing on the loan it bought: nobody at the auction bid more than the {} it was owed, so it took the building.",
                toname, rec.address, fname, money(face)) });
    }
}
