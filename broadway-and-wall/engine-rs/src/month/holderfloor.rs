//! A private holder's read of its own deed and what it sells for
//! (RUST_PORT_PLAN.md phase 3, the private owners' mortgages): holderFloor.ts
//! `holderView` (on leasing.ts `conveyedDeed` / `ownerDisclosure` and plans.ts
//! `ownRead` through the street's reader), `holderKeep`, `revealedPremium`,
//! `revealPremium`, `holderFloor` and `holderSaleTax`; ownership.ts
//! `holderAccounts`; owners.ts `holdingsOf`; debt.ts `prepayPenalty` and
//! `streetPrepayPenalty`; negotiation.ts `tapeHazard`. Each is the TypeScript
//! function of the same name, line for line, its operations in the same order.

use std::cell::OnceCell;
use std::sync::OnceLock;
use crate::fmath::pow;
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::dealview::{self, Bidder, DealView};
use super::holderbooks as hb;
use super::holderlife as hl;
use super::holdertax as ht;
use super::tables as T;
use super::value::LandPx;
use super::streetloans as sl;
use super::{appraise, firmplans, flats, holding, lots, owners, quote, value};

/// holderView: the deal on the roll the holder holds, struck at its own read of what the market pays,
/// and that read (the conveyed value where it reads nothing). None where the deed conveys nothing or is dirt.
pub fn holder_view(s: &GameState, lp: &LandPx, rec: &ParcelRecord, bbl: &str, holder_id: Option<&str>) -> Option<(DealView, f64)> {
    let (value, vessel) = appraise::conveyed_deed(s, lp, rec, false, None);
    if !(value > 0.0) { return None; }
    let own = || if holding::disclosure_for(s, bbl).is_some() { None } else { appraise::owner_disclosure(rec, &vessel, None) };
    // v0 is read for its income only (ownRead): no desk is asked (dealView noLoan)
    let v0 = dealview::deal_view_own(s, lp, rec, bbl, value, None, None, false, false, own(), true, false)?;
    let reader = firmplans::street_reader(&holder_id.map_or_else(|| "street".to_string(), |id| format!("holder:{id}")), None);
    let read = super::seller::seller_read(s, lp, rec, &v0, firmplans::own_read(s, &reader, rec, Some(&v0)));
    let view = if read > 0.0 { dealview::deal_view_own(s, lp, rec, bbl, read, None, None, false, false, own(), false, false).unwrap_or(v0) } else { v0 };
    Some((view, if read > 0.0 { read } else { value }))
}

// ------------------------------------------------------------- the note's terms

/// debt.ts prepayPenalty: what retiring a loan inside its prepayment window costs (stepdown or yield maintenance).
#[allow(clippy::too_many_arguments)]
pub fn prepay_penalty(prepay: &str, prepay_until_m: f64, balance: f64, rate_pct: f64, floating: bool, month: f64, e: &Econ) -> f64 {
    let left = max(0.0, prepay_until_m - month);
    if prepay == "open" || left <= 0.0 { return 0.0; }
    if prepay == "stepdown" {
        let years_left = (left / 12.0).ceil();
        return round(balance * min(0.05, 0.01 * years_left));
    }
    let short = e.shortIndex.map(|v| v.0).filter(|v| !v.is_nan());
    let reinvest = max(0.0, (if floating { short.unwrap_or(e.indexRate.0) } else { e.indexRate.0 }) / 100.0);
    let lost_mo = (balance * max(0.0, rate_pct / 100.0 - reinvest)) / 12.0;
    let r = reinvest / 12.0;
    let annuity = if r > 0.0 { (1.0 - pow(1.0 + r, -left)) / r } else { left };
    round(max(balance * T::YM_FLOOR, lost_mo * annuity))
}

/// debt.ts streetPrepayPenalty: a private holder's note paid off before its time, on its product's terms.
pub fn street_prepay_penalty(x: &StreetLoan, month: f64, e: &Econ) -> f64 {
    let Some(p) = quote::product_by_id(&x.product) else { return 0.0 };
    let prepay = T::get(T::PRODUCT_PREPAY, p.id).unwrap_or("open");
    let prepay_m = T::get(T::PRODUCT_PREPAY_M, p.id).unwrap_or(0.0);
    if prepay == "open" || !(prepay_m > 0.0) || !(x.balance.0 > 0.0) { return 0.0; }
    prepay_penalty(prepay, min(x.originM.0 + prepay_m, x.maturityM.0 - T::OPEN_BEFORE_MATURITY_M), x.balance.0, x.ratePct.0,
        x.spread.is_some() || p.floating, month, e)
}

/// negotiation.ts tapeHazard: the month's chance a listing of class `k` sells, off the year's tape.
pub fn tape_hazard(comps: &[Comp2], listing_classes: &[&str], k: &str, month: f64) -> f64 {
    let recent: Vec<&Comp2> = comps.iter().filter(|c| c.m.0 > month - 12.0 && c.m.0 <= month && c.cls != "land").collect();
    let rate = |sold: usize, live: usize| if sold > 0 && live > 0 { Some(sold as f64 / 12.0 / live as f64) } else { None };
    if let Some(own) = rate(recent.iter().filter(|c| c.cls == k).count(), listing_classes.iter().filter(|c| **c == k).count()) { return own; }
    rate(recent.len(), listing_classes.iter().filter(|c| **c != "land").count()).unwrap_or(0.0)
}

// ------------------------------------------------------------- the holder's accounts

/// owners.ts holdingsOf: the deeds the register puts with this holder, in the table's order.
///
/// The register asks a lot's class and its sizes, which are the table's own but on a lot built on or merged: only
/// those are resolved (every lot in town was, for one holder's list). Every block's skyline is still read, a firm's
/// lots with it, as resolving them all read it: the month's first read of a block fixes it (heldviews::cornice).
pub fn holdings_of(s: &GameState, p: &JsMap<ParcelRecord>, _snap: &mut lots::TownSnap, id: &str) -> Vec<String> {
    let sites: std::collections::HashSet<&str> = s.merged.iter().flat_map(|m| &m.0).filter(|(_, site)| !site.is_empty()).flat_map(|(b, site)| [b.as_str(), site.as_str()]).collect();
    // (most lots are another holder's on the register's last read, and need no more asked)
    let others = (!p.0.is_empty()).then(|| owners::Others::than(s, p, id));
    let mut block: Option<&str> = None;
    let out: Vec<String> = p.0.iter().filter(|(b, rec)| {
        if block != Some(rec.block.as_str()) { lots::cornice_datum(s, p, &rec.block); block = Some(&rec.block); }
        if others.as_ref().is_some_and(|o| o.holds(b)) { return false; }
        let changed = s.built.get(b).is_some() || sites.contains(b.as_str());
        let holder = if owners::firm_owned(s, b) { None } else if changed { lots::resolve_rec_only(p, s, b).and_then(|r| owners::holder_of_unowned(s, p, b, &r)) } else { owners::holder_of_unowned(s, p, b, rec) };
        holder.is_some_and(|h| h.id == id)
    }).map(|(b, _)| b.clone()).collect();
    debug_assert_eq!(out, p.keys().filter(|b| owners::holder_of(s, p, _snap, b).is_some_and(|h| h.id == id)).collect::<Vec<_>>());
    out
}

/// ownership.ts holderAccounts' sheet: its assets, debt and cash (rounded), and its year's NOI and net.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Accounts { pub assets: f64, pub debt: f64, pub cash: f64, pub noi: f64, pub net: f64,
    /// the statement's lines before rounding, and the sheet's assets and debt unrounded (ownership.ts's owner card)
    pub raw: RawAccounts }
/// holderAccounts' sums as it adds them: the owner card's statement rounds each, and its LTV and equity read them whole.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct RawAccounts { pub assets: f64, pub debt: f64, pub noi: f64, pub leasing: f64, pub capex: f64, pub ga: f64, pub interest: f64, pub amort: f64 }

/// ownership.ts deedNote: the note against one deed today, its rate, and what it amortises in a year.
fn deed_note(s: &GameState, h: &Holder, bbl: &str, value: f64, dirt: bool, noi: f64, klass: &str, condition: Option<&str>) -> (f64, f64, f64) {
    // the street's loans are on the record: read the loan
    if let Some(loans) = s.streetLoans.as_ref() {
        return match loans.get(bbl) {
            Some(x) if x.holderId == h.id => (x.balance.0, x.ratePct.0, x.balance.0 / max(1.0, T::HOLDER_AMORT_M / 12.0)),
            _ => (0.0, 0.0, 0.0),
        };
    }
    // before they are seeded: the opening note (streetLoans.ts openingNote)
    let deed = sl::OpenDeed { bbl, v: value, noi, dirt, klass: if dirt { "land" } else { klass }, read: condition.into() };
    let Some((amount, into)) = (if value > 0.0 { sl::opening_note(s, h, &deed) } else { None }) else { return (0.0, 0.0, 0.0) };
    let rate_pct = fixed(s.econ.indexRate.0 + 1.6 + 1.6 * owners::hash01(&format!("{bbl}:cpn")), 2);
    let i = rate_pct / 100.0 / 12.0;
    let m = T::HOLDER_AMORT_M;
    let bal = |k: f64| {
        if i <= 0.0 { return amount * max(0.0, 1.0 - k / m); }
        let g = pow(1.0 + i, m);
        amount * (g - pow(1.0 + i, k)) / (g - 1.0)
    };
    let balance = max(0.0, bal(into));
    (balance, rate_pct, max(0.0, balance - max(0.0, bal(into + 12.0))))
}

/// ownership.ts holderAccounts: a private holder's accounts, derived from its deeds.
pub fn holder_accounts(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, lp: &LandPx, h: &Holder, book: &[String]) -> Accounts {
    let (mut assets, mut noi, mut debt, mut interest, mut amort, mut leasing, mut capex) = (0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0);
    for bbl in book {
        let Some(rec) = lots::resolve_rec(p, s, snap, bbl) else { continue };
        let grade = flats::grade_of(s, &rec);
        let v = value::asset_value(lp, &rec, &s.econ, grade, None);
        assets += v;
        let n = dealview::lot_noi_after_tax_yr(s, lp, &rec, grade, v);
        noi += n;
        let dirt = rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0);
        let up = hb::deed_upkeep(s, &rec, v, dirt, grade);
        leasing += up.leasing; capex += up.capex;
        let (balance, rate_pct, amort_yr) = deed_note(s, h, bbl, v, dirt, n, rec.class.as_str(), if dirt { None } else { Some(grade) });
        debt += balance;
        interest += balance * rate_pct / 100.0;
        amort += amort_yr;
    }
    let ga = hb::holder_overhead(s, book.len() as f64, assets);
    let net_raw = noi - leasing - capex - ga - interest - amort;
    let (inc_noi, inc_net) = (round(noi), round(net_raw));
    let cash = match s.holderCash.as_ref().and_then(|c| c.get(&h.id)) {
        Some(_) => round(super::privatebuyers::purse(s, &h.id)),
        None => round(hb::holder_reserve(inc_noi - inc_net, inc_noi, 0.0)),
    };
    Accounts { assets: round(assets), debt: round(debt), cash, noi: inc_noi, net: inc_net, raw: RawAccounts { assets, debt, noi, leasing, capex, ga, interest, amort } }
}

// ------------------------------------------------------------- the keep and the premium it reveals

/// holderKeep's result: the keep, its rate, the kind of money, the premium read, and whether it was revealed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Keep { pub k: f64, pub r: f64, pub capital: &'static str, pub premium_pp: f64, pub revealed: bool }

/// holderFloor.ts revealedPremium: the premium a holder revealed on a deed by buying it.
pub fn revealed_premium(s: &GameState, holder_id: &str, bbl: &str) -> Option<f64> {
    s.holderPrem.as_ref().and_then(|m| m.get(bbl)).filter(|r| r.holderId == holder_id).map(|r| r.pp.0)
}

/// Whether a private owner that keeps the building has work done on its parts: it has worn below standard, and
/// repositioning is among the owner's plans (listings.rs holder_works does the work).
pub fn does_works(s: &GameState, h: &Holder, cond: &str) -> bool {
    worn(cond) && repositions(s, h)
}
fn worn(cond: &str) -> bool { matches!(cond, "worn" | "obsolete") }
fn repositions(s: &GameState, h: &Holder) -> bool { hl::holder_mind(s, h).plans.contains(&"reposition") }
/// holderFloor.ts holderKeep: what keeping the building is worth to the holder, on the firm model. The jobs on its parts
/// that would pay are in it only where the owner does them: counted for every owner, one that never would held out for
/// what the work adds, and no buyer that has yet to pay for it could meet the price.
pub fn holder_keep(s: &GameState, h: &Holder, rec: &ParcelRecord, view: &DealView, bbl: Option<&str>, premium_override: Option<f64>) -> Keep {
    let capital = hl::holder_capital(s, h);
    let rev = bbl.and_then(|b| revealed_premium(s, &h.id, b));
    let premium_pp = premium_override.or(rev).unwrap_or_else(|| hl::holder_premium_pp(s, &h.id, capital));
    let kx = if premium_override.is_none() && rev.is_some() {
        s.holderPrem.as_ref().and_then(|m| m.get(bbl.unwrap())).and_then(|r| r.kx).map_or(1.0, |v| v.0)
    } else { 1.0 };
    let (k, r) = Reader { capital, premium_pp, kx, repositions: OnceLock::new(), until: OnceLock::new() }.keep(s, h, &Read::of(rec, view));
    Keep { k, r, capital, premium_pp, revealed: premium_override.is_none() && rev.is_some() }
}
/// An owner as it reads buildings: what it brings to each of them is worked out once, however many it reads.
pub(super) struct Reader {
    capital: &'static str, premium_pp: f64, kx: f64,
    /// whether repositioning is among its plans; the month it stops managing its own buildings
    repositions: OnceLock<bool>, until: OnceLock<Option<f64>>,
}
/// A building as its owners read it: what is the same for each of them is worked out once, however many read it.
pub(super) struct Read<'a> { rec: &'a ParcelRecord, view: &'a DealView, bare: OnceCell<DealView>, mgmt: OnceCell<f64> }
impl Read<'_> {
    pub fn of<'a>(rec: &'a ParcelRecord, view: &'a DealView) -> Read<'a> { Read { rec, view, bare: OnceCell::new(), mgmt: OnceCell::new() } }
}
impl Reader {
    /// An owner reading buildings it does not own (holder_keep with no deed and no premium given).
    pub fn of(s: &GameState, h: &Holder) -> Reader {
        let capital = hl::holder_capital(s, h);
        Reader { capital, premium_pp: hl::holder_premium_pp(s, &h.id, capital), kx: 1.0, repositions: OnceLock::new(), until: OnceLock::new() }
    }
    /// What keeping the building is worth to it, and the rate it reads it at.
    pub fn keep(&self, s: &GameState, h: &Holder, on: &Read) -> (f64, f64) {
        let (capital, view) = (self.capital, on.view);
        let basis = TargetBasis::from_js(T::get(T::CAPITAL_BASIS, capital).unwrap()).unwrap();
        let r_a = firmplans::asset_rate_of(s, capital, basis, self.premium_pp, &|| 0.0) - dealview::risk_ask(&s.econ) / 100.0 + firmplans::off_grade(capital, view.k, view.short_a);
        let eq_prem = r_a * 100.0 - dealview::equity_base(&s.econ);
        let works = || worn(view.cond) && *self.repositions.get_or_init(|| repositions(s, h));
        let view = if view.plant.is_none() || works() { view } else { on.bare.get_or_init(|| DealView { plant: None, ..view.clone() }) };
        let uw = dealview::value_to(&s.econ, view, &Bidder { lean: 0.0, lease: 1.0, ltv_cap: 0.0, eq_prem, file_spread: 0.0, builds: h.kind == SellerKind::Developer }, None);
        let mgmt = if h.kind == SellerKind::Local || h.kind == SellerKind::Partnership { *on.mgmt.get_or_init(|| value::noi_mgmt(on.rec, &s.econ, view.cond, false, Some(view.cond_idx))) } else { 0.0 };
        let own = if mgmt > 0.0 { hl::self_management_to(s, *self.until.get_or_init(|| hl::manages_until_m(s, h)), mgmt, uw.r) } else { 0.0 };
        (uw.v * self.kx + own, uw.r)
    }
}

/// holderFloor.ts revealPremium: the highest premium in the row at which the keep still covers what the holder paid,
/// written on the deed's record (s.holderPrem). None for a lender or a price of nothing.
pub fn reveal_premium(s: &mut GameState, h: &Holder, rec: &ParcelRecord, bbl: &str, view: &DealView, px: f64) -> Option<RevealedPremium> {
    if h.kind == SellerKind::Lender || !(px > 0.0) { return None; }
    let row = T::get(T::CAPITAL_PREMIUM, hl::holder_capital(s, h)).unwrap();
    let (lo, hi) = (row[0], row[1]);
    let need = super::closingcost::all_in(s, px);
    let k = |p: f64| holder_keep(s, h, rec, view, None, Some(p)).k;
    let (mut overpaid, mut kx) = (false, None);
    let pp = if k(lo) < need {
        overpaid = true;
        let k0 = k(lo);
        if k0 > 0.0 { kx = Some(round(need / k0 * 1e4) / 1e4); }
        lo
    } else if k(hi) >= need { hi } else {
        let (mut a, mut b) = (lo, hi);
        for _ in 0..8 { let m = (a + b) / 2.0; if k(m) >= need { a = m; } else { b = m; } }
        a
    };
    let out = RevealedPremium {
        holderId: h.id.clone(), pp: JsNum(round(pp * 1e4) / 1e4), m: s.month, px: JsNum(round(px)),
        overpaid: if overpaid { Some(true) } else { None }, held: None, kx: kx.filter(|x| *x > 1.0).map(JsNum),
    };
    s.holderPrem.get_or_insert_with(JsMap::new).set(bbl, out.clone());
    Some(out)
}

// ------------------------------------------------------------- the floor

/// holderFloor.ts EstateRead.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct EstateRead {
    pub exit_m: f64, pub due_m: f64, pub extended: bool, pub taxable: f64, pub exclusion: f64, pub rate: f64, pub tax: f64, pub cash: f64,
    pub shortfall: f64, pub rate_pct: f64, pub months_to_sell: f64, pub carry: f64,
}
/// holderFloor.ts HolderFloor.
#[derive(Clone, Debug, PartialEq)]
pub struct Floor {
    pub status: &'static str, pub capital: &'static str, pub k: f64, pub r: f64, pub c: f64,
    pub b: f64, pub d: f64, pub ab: f64, pub bought_m: Option<f64>, pub years_held: f64, pub prepay: f64,
    pub tax_at_k: f64, pub t_def: f64, pub lambda_s: f64, pub lambda_d: f64, pub f_tax: f64, pub f_exch: Option<f64>, pub exchange: bool,
    pub estate: Option<EstateRead>, pub f: f64, pub route: &'static str,
}

impl Floor {
    /// The floor on the tape as it stands: a taxed holder takes less where another listing's ask makes its exchange a
    /// replacement. Nothing else in a floor reads an ask, so one read before the asks moved is right again after this
    /// (but an estate's, which reads how fast the tape's classes sell: it is right for the listings it was read on).
    pub(super) fn on_tape(self, s: &GameState, bbl: &str) -> Floor {
        let Some(f_exch) = self.f_exch else { return self };
        let need = f_exch * (1.0 - self.c);
        let exchange = s.listings.iter().any(|l| l.bbl != bbl && l.ask.0 >= need);
        let f = if exchange { min(self.f_tax, f_exch) } else { self.f_tax };
        Floor { exchange, f, route: if exchange && f_exch < self.f_tax { "exchange" } else { "tax" }, ..self }
    }
}

/// holderFloor.ts holderFloor: the least the holder takes for the building. None for a lender.
#[allow(clippy::too_many_arguments)]
pub fn holder_floor(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, lp: &LandPx, h: &Holder, rec: &ParcelRecord, bbl: &str,
    view: &DealView, value: f64, book: Option<&[String]>) -> Option<Floor> {
    if h.kind == SellerKind::Lender { return None; }
    let y = ht::year_of_month(s.month.0);
    let status = hl::tax_status_of(h);
    let keep = holder_keep(s, h, rec, view, Some(bbl), None);
    let (k, r, capital) = (keep.k, keep.r, keep.capital);
    let c = firmplans::street_sale_cost(1_000_000.0, s) / 1_000_000.0;
    let bas = ht::holder_basis(s, lp, rec, bbl, h.since.0, Some(&h.id), value);
    let rates = ht::gain_rates(status, y);
    let pen = match s.streetLoans.as_ref().and_then(|l| l.get(bbl)) { Some(note) if note.holderId == h.id => street_prepay_penalty(note, s.month.0, &s.econ), _ => 0.0 };
    let base = Floor {
        status, capital, k, r, c, b: bas.b, d: bas.d, ab: bas.ab, bought_m: bas.bought_m, years_held: bas.years_held, prepay: pen,
        tax_at_k: 0.0, t_def: 0.0, lambda_s: 0.0, lambda_d: 0.0, f_tax: 0.0, f_exch: None, exchange: false, estate: None, f: 0.0, route: "exempt",
    };
    if status == "exempt" || status == "reit" || status == "partnership" {
        let f = (k + pen) / (1.0 - c);
        return Some(Floor { f_tax: f, f, route: "exempt", ..base });
    }
    if status == "estate" {
        let exit_m = hl::estate_death_m(s, h).or_else(|| s.holderExit.as_ref().and_then(|x| x.get(&h.id)).map(|v| v.0));
        let Some(exit_m) = exit_m else {
            let f = (k + pen) / (1.0 - c);
            return Some(Floor { f_tax: f, f, route: "estate", ..base });
        };
        let owned;
        let deeds = match book { Some(b) => b, None => { owned = holdings_of(s, p, snap, &h.id); &owned[..] } };
        let sheet = holder_accounts(s, p, snap, lp, h, deeds);
        let (exclusion, rate) = ht::estate_tax_law(ht::year_of_month(exit_m), s);
        let taxable = max(0.0, sheet.assets - sheet.debt + sheet.cash);
        let st = s.holderLife.as_ref().and_then(|m| m.get(&h.id));
        let tax = match st.and_then(|x| x.levy.as_ref()) {
            Some(l) => l.taxUsd.0,
            None => ht::estate_tax_on(taxable, exit_m, s, st.and_then(|x| x.dsue).map_or(0.0, |v| v.0), 0.0).total,
        };
        let shortfall = max(0.0, tax - max(0.0, sheet.cash));
        let extended = shortfall > 0.0;
        let due_m = exit_m + T::ESTATE_DUE_M + if extended { T::ESTATE_EXTENSION_M } else { 0.0 };
        let classes: Vec<&'static str> = s.listings.iter().map(|l| super::deskcalls::class_on(s, p, &l.bbl).map_or("land", |c| c.as_str())).collect();
        let hz = tape_hazard(s.comps.as_deref().unwrap_or(&[]), &classes, rec.class.as_str(), s.month.0);
        let months_to_sell = if hz > 0.0 { 1.0 / hz } else { T::ESTATE_EXTENSION_M };
        let rate_pct = ht::underpayment_rate_pct(s);
        let carry = shortfall * rate_pct / 100.0 * months_to_sell / 12.0;
        let f = (max(0.0, k - carry) + pen) / (1.0 - c);
        return Some(Floor {
            f_tax: f, f, route: "estate",
            estate: Some(EstateRead { exit_m, due_m, extended, taxable, exclusion, rate, tax, cash: sheet.cash, shortfall, rate_pct, months_to_sell, carry }),
            ..base
        });
    }
    let tax_at_k = ht::tax_on_gain(k * (1.0 - c) - bas.ab, bas.d, rates);
    let lambda_s = hl::lambda_sale();
    let share = if status == "individual" { hl::lock_in_share(s, h, r) } else { None };
    let t_def = tax_at_k * share.unwrap_or_else(|| lambda_s / max(1e-9, lambda_s + r));
    let lambda_d = match share { Some(sh) if sh > 0.0 => max(0.0, lambda_s / sh - lambda_s - r), _ => 0.0 };
    let f_tax = ht::price_for_net(k - t_def, c, bas.ab, bas.d, rates) + pen / (1.0 - c);
    let f_exch = (super::closingcost::all_in(s, k) + pen) / (1.0 - c);
    Some(Floor { tax_at_k, t_def, lambda_s, lambda_d, f_tax, f_exch: Some(f_exch), ..base }.on_tape(s, bbl))
}

/// holderFloor.ts HolderSaleTax: the tax, the status, the route, the gain, the depreciation taken and the adjusted basis.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SaleTax { pub tax: f64, pub status: &'static str, pub route: &'static str, pub gain: f64, pub d: f64, pub ab: f64 }

/// holderFloor.ts holderSaleTax: the tax a private holder pays at its closing.
#[allow(clippy::too_many_arguments)]
pub fn holder_sale_tax(s: &GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, lp: &LandPx, h: &Holder, rec: &ParcelRecord, bbl: &str, price: f64) -> SaleTax {
    let status = hl::tax_status_of(h);
    let none = SaleTax { tax: 0.0, status, route: "none", gain: 0.0, d: 0.0, ab: 0.0 };
    if h.kind == SellerKind::Lender || status == "exempt" || status == "reit" || status == "partnership" { return none; }
    let px = max(0.0, price);
    let c = firmplans::street_sale_cost(1_000_000.0, s) / 1_000_000.0;
    let y = ht::year_of_month(s.month.0);
    let rates = ht::gain_rates(status, y);
    let conveyed = appraise::conveyed_value(s, lp, rec, false, None);
    let value = if conveyed > 0.0 { conveyed } else { s.streetDeedValue.as_ref().and_then(|m| m.get(bbl)).map_or(px, |v| v.0) };
    let building = rec.class != AssetClass::Land && rec.bldgArea.0 > 0.0;
    if status == "estate" {
        let death_m = hl::estate_death_m(s, h).or_else(|| s.holderExit.as_ref().and_then(|x| x.get(&h.id)).map(|v| v.0));
        let sale = ht::last_sale(s, bbl);
        if sale.is_none_or(|(_, m)| m < death_m.unwrap_or(0.0)) {
            let b = if death_m.is_some() { value } else { value / ht::town_inflation(s) };
            let years = max(0.0, y - ht::year_of_month(death_m.unwrap_or(0.0)));
            let dep = if building { ht::depreciable_basis(rec, lp, b, value) } else { 0.0 };
            let d = dep * min(1.0, years / ht::depr_life_yrs(rec.class.as_str()));
            let ab = b - d;
            let gain = px * (1.0 - c) - ab;
            return SaleTax { tax: round(ht::tax_on_gain(gain, d, rates)), status, route: "estate", gain, d, ab };
        }
    }
    if building && conveyed > 0.0 && status != "estate" {
        let f = dealview::deal_view(s, lp, rec, bbl, conveyed, None, None, false, false, false, false)
            .and_then(|view| holder_floor(s, p, snap, lp, h, rec, bbl, &view, conveyed, None));
        if f.is_some_and(|f| f.route == "exchange") {
            let bas = ht::holder_basis(s, lp, rec, bbl, h.since.0, Some(&h.id), value);
            return SaleTax { tax: 0.0, status, route: "exchange", gain: px * (1.0 - c) - bas.ab, d: bas.d, ab: bas.ab };
        }
    }
    let bas = ht::holder_basis(s, lp, rec, bbl, h.since.0, Some(&h.id), value);
    let gain = px * (1.0 - c) - bas.ab;
    SaleTax { tax: round(ht::tax_on_gain(gain, bas.d, rates)), status, route: "tax", gain, d: bas.d, ab: bas.ab }
}
