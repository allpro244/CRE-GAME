//! A letter of intent signed at one of the player's buildings (leasing.ts signLoi) and what it moves: the
//! fit-out, walls and commission paid (or the commission owed), the deposit, a new building's lease-up reserve,
//! a JV partner's share, the tenant on the roll (or the sitting tenant renewed or grown), the comps, the book's
//! ask, the town's pool, the news. And the letters whose space has gone (withdrawDeadLetters).
use crate::fmt::{number_to_string, to_fixed, to_locale_string};
use crate::jsnum::{fixed, max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::leasedesk::{self as ld, bump_of, recovery_of, suite_fit};
use super::leasereads as lr;
use super::tables as T;
use super::{credit, econ, flats, fund, holding, lots, rent, subject, tenantmkt as tm, value};

pub const TENANT_REP_FEE: f64 = 0.04;
pub const RENEWAL_SELF_FEE: f64 = 0.02;
pub const EXCLUSIVE_FEE: f64 = 0.06;
/// history.ts PROPERTY_HISTORY_CAP
const PROPERTY_HISTORY_CAP: usize = 24;

fn clamp(v: f64, a: f64, b: f64) -> f64 { max(a, min(b, v)) }
fn kind(l: &LOI) -> &'static str { l.kind.as_str() }
fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}
fn tu(u: &str) -> TenantUse { serde_json::from_value(serde_json::Value::String(u.into())).expect("a use") }
fn bc(u: &str) -> BuiltClass { serde_json::from_value(serde_json::Value::String(u.into())).expect("a class") }

// ---------------------------------------------------------------- the cheque
/// leaseCosts: (ti, lc)
pub fn lease_costs(l: &LOI, fee_rate: Option<f64>) -> (f64, f64) {
    let ti = l.tiPsf.0 * l.sf.0;
    let rate = fee_rate.unwrap_or(if matches!(kind(l), "new" | "prelease") { TENANT_REP_FEE } else { RENEWAL_SELF_FEE });
    let lc = l.rentPsf.0 * l.sf.0 * (l.termM.0 / 12.0) * rate;
    (round(ti), round(lc))
}
/// loiSigningCost
pub fn loi_signing_cost(l: &LOI, fee_rate: Option<f64>) -> f64 { let (ti, lc) = lease_costs(l, fee_rate); ti + lc }
/// depositAtSigning
pub fn deposit_at_signing(l: &LOI) -> f64 {
    if !matches!(kind(l), "new" | "prelease") { return 0.0; }
    max(0.0, round((l.rentPsf.0 * l.sf.0) / 12.0 * super::street::deposit_months(l.credit.0)))
}
/// loiSigningCash
pub fn loi_signing_cash(l: &LOI) -> f64 {
    if kind(l) == "prelease" { return 0.0; }
    max(0.0, round(lease_costs(l, None).0) + max(0.0, round(l.demiseCost.map_or(0.0, |v| v.0))) - deposit_at_signing(l))
}
/// What signing a letter takes from the player's cash, line by line, as `sign_loi` charges it (a read for the
/// letter screens; the tests below sign the same letters and compare the cash).
#[derive(serde::Serialize, Debug, Clone, Copy, Default)]
#[serde(rename_all = "camelCase")]
pub struct SigningBill {
    /// fit-out the owner pays for
    pub fit_out: f64,
    /// the wall that divides the space off
    pub wall: f64,
    pub commission: f64,
    /// the deposit that comes in with it (less what the tenant has posted already)
    pub deposit: f64,
    /// paid by the construction lender's lease-up reserve, the deed's partner, or the fund: not the player's cash
    pub others: f64,
    /// of `others`, what the fund pays on a deed it owns part of
    pub fund_part: f64,
    /// what the player must find today, from cash and then the line, before the letter can be signed (`signing_need`)
    pub need: f64,
    /// the commission, when cash cannot cover it: owed and paid later
    pub later: f64,
    /// what leaves the player's cash on the day; below 0, cash comes in
    pub now: f64,
    /// the deed is the fund's, and its purse pays
    pub fund: bool,
}
/// What the deed's other owner puts into a signing's `leasing` and `wall` cheques, `reserve` of them drawn from the lender: a
/// partner its share, the fund its share as far as its money goes (the player lends it the rest: `fund::vehicle_reimburse`).
/// Below 0 the fund takes in more of the lender's draw than it pays. Each cheque is split in whole dollars, as the books split it (`partner_funds`, `fund::log_books_deed`).
fn co_owner_pays(s: &GameState, bbl: &str, leasing: f64, wall: f64, reserve: f64) -> (f64, bool) {
    let Some(h) = s.holdings.get(bbl) else { return (0.0, false) };
    if fund::co_share_on(s, h) > 0.0 {
        let Some((share, purse)) = credit::fund_side(s, bbl) else { return (0.0, false) };
        return (min(purse, round(leasing * share) + round(wall * share) - round(reserve * share)), true);
    }
    let share = h.jv.as_ref().map_or(0.0, |j| j.share.0);
    if !(share > 0.0) { return (0.0, false); }
    let first = min(leasing, reserve);
    (round(max(0.0, leasing - first) * share) + round(max(0.0, wall - (reserve - first)) * share), false)
}
/// WHAT SIGNING ASKS OF THE PLAYER TODAY: the fit-out and the wall, less the deposit and what the lender's reserve, a partner
/// or the fund pays of them. The commission is not in it (it can be owed). On the fund's own deed, what its purse cannot pay.
pub fn signing_need(s: &GameState, l: &LOI) -> f64 {
    let h = s.holdings.get(&l.bbl);
    let cost = loi_signing_cash(l);
    if vehicle_signs(s, h) { return max(0.0, cost - vehicle_purse(s)); }
    if kind(l) == "prelease" { return 0.0; }
    let (ti, wall) = (lease_costs(l, None).0, max(0.0, round(l.demiseCost.map_or(0.0, |v| v.0))));
    let reserve = min(lease_up_room(h), ti + wall);
    max(0.0, cost - reserve - co_owner_pays(s, &l.bbl, ti, wall, reserve).0)
}
pub fn signing_bill(s: &GameState, l: &LOI) -> SigningBill {
    let h = s.holdings.get(&l.bbl);
    let (fit_out, commission) = lease_costs(l, exclusive_fee_rate(h, Some(l)));
    let mut b = SigningBill { fit_out, commission, wall: max(0.0, round(l.demiseCost.map_or(0.0, |v| v.0))), ..Default::default() };
    // a building still going up signs now and pays at delivery
    if kind(l) == "prelease" { b.deposit = deposit_at_signing(l); return b; }
    let tenant = l.tenantIdx.and_then(|i| h.and_then(|h| h.tenants.get(i.0 as usize)));
    let held = tenant.map_or(0.0, |t| t.deposit.map_or(0.0, |v| v.0));
    b.deposit = match (kind(l), tenant) {
        ("expansion", Some(t)) => {
            let sf = t.sf.0 + l.sf.0;
            lr::deposit_for(fixed((t.rentPsf.0 * t.sf.0 + l.rentPsf.0 * l.sf.0) / sf, 2), sf, t.credit.0) - held
        }
        ("renewal", Some(t)) => lr::deposit_for(l.rentPsf.0, l.sf.0, t.credit.0) - held,
        _ => lr::deposit_for(l.rentPsf.0, l.sf.0, l.credit.0),
    };
    b.fund = vehicle_signs(s, h);
    b.need = signing_need(s, l);
    let work = fit_out + b.wall;
    let deposit_in = if kind(l) == "new" { deposit_at_signing(l) } else { 0.0 };
    let reserve = min(lease_up_room(h), work + commission);
    // `sign_loi` draws the reserve before it asks whether cash covers the commission
    if !b.fund && commission > 0.0 && s.cash.0 + reserve + co_owner_pays(s, &l.bbl, fit_out + commission, b.wall, reserve).0 - work + deposit_in < commission { b.later = commission; }
    if b.fund { b.others = work + commission; return b; }
    let paid = work + commission - b.later;
    let (part, funds) = co_owner_pays(s, &l.bbl, paid - b.wall, b.wall, reserve);
    if funds { b.fund_part = part; }
    b.others = reserve + part;
    b.now = paid - b.deposit - b.others;
    b
}
/// Whether a leasing broker brought this letter: it says what the broker's bargain opened at (`leasing_month`), or, for space
/// still being built, that one had the listing (devlease.rs)
pub fn brokered(l: &LOI) -> bool { l.broker == Some(true) || l.tourRead.as_ref().is_some_and(|r| r.bid.is_some()) }
/// exclusiveFeeRate. A listing agreement's tail: a letter the broker brought pays it, whether or not it still holds the building when it signs.
/// The tail ends with the letter: it lapses 3 months after it came, and one counter, toured for 2 at most, keeps it under 5 (`respond`).
pub fn exclusive_fee_rate(h: Option<&Holding>, l: Option<&LOI>) -> Option<f64> {
    if h.is_none_or(|h| h.broker != Some(true)) && !l.is_some_and(brokered) { return None; }
    if l.is_some_and(|l| !matches!(kind(l), "new" | "prelease")) { return None; }
    Some(EXCLUSIVE_FEE)
}
/// vehicleSigns
pub fn vehicle_signs(s: &GameState, h: Option<&Holding>) -> bool { credit::fund_purse(s, h) }
/// vehiclePurse
pub fn vehicle_purse(s: &GameState) -> f64 {
    match s.fund.as_ref().and_then(|f| f.val()) { Some(f) if f.settled != Some(true) => max(0.0, f.cash.0) + max(0.0, f.uncalled.0), _ => 0.0 }
}
/// leaseUpRoom
pub fn lease_up_room(h: Option<&Holding>) -> f64 {
    match h { Some(h) if h.fundOwned != Some(true) => max(0.0, h.loan.val().and_then(|l| l.leaseUpRoom).map_or(0.0, |v| v.0)), _ => 0.0 }
}
/// The balance is as of the end of `month`. The first cheque is due one
/// month after closing. IO months do not consume the quoted amortisation.
pub(crate) fn payment_window(month: f64, origin: f64, io_until: f64, years: f64) -> (bool, f64) {
    let paid = max(0.0, month - max(origin, io_until));
    (month < io_until, max(1.0, years - paid / 12.0))
}
/// The loan's payment, in whole dollars, if it owed `balance`.
pub(crate) fn payment_on(loan: &Loan, balance: f64, month: f64) -> f64 {
    let (io, years_left) = payment_window(month, loan.originM.0, loan.ioUntilM.0, loan.amortYears.0);
    if io { (balance * loan.ratePct.0 / 100.0 / 12.0).ceil() } else { round(super::quote::monthly_payment(balance, loan.ratePct.0, years_left)) }
}
/// The payment the month's coverage test reads, if the loan owed `balance`. The month bills the payment of the month
/// before (scheduled_principal), so the last interest-only month is still tested interest only.
pub(crate) fn tested_payment_on(loan: &Loan, balance: f64, month: f64) -> f64 {
    let last_io = loan.ioUntilM.0 > loan.originM.0 && month - 1.0 < loan.ioUntilM.0;
    payment_on(loan, balance, if last_io { month - 1.0 } else { month })
}
/// amortize.ts recastPayment
pub fn recast_payment(loan: &mut Loan, month: f64) -> f64 {
    loan.monthlyPmt = JsNum(payment_on(loan, loan.balance.0, month));
    loan.monthlyPmt.0
}
/// debt.ts drawLeaseUpReserve (to cash)
pub fn draw_lease_up_reserve(s: &mut GameState, bbl: &str, want: f64) -> f64 { draw_lease_up_reserve_to(s, bbl, want, true) }
/// debt.ts drawLeaseUpReserve; `to_cash` false: the caller carries the dollars into the month's cash flow
pub fn draw_lease_up_reserve_to(s: &mut GameState, bbl: &str, want: f64, to_cash: bool) -> f64 {
    let fund_deed = credit::fund_purse(s, s.holdings.get(bbl));
    let month = s.month.0;
    let Some(loan) = s.holdings.get_mut(bbl).and_then(|h| h.loan.val_mut()) else { return 0.0 };
    let room = loan.leaseUpRoom.map_or(0.0, |v| v.0);
    if !(room > 0.0) || !(want > 0.0) || fund_deed { return 0.0; }
    let draw = min(room, round(want));
    if draw <= 0.0 { return 0.0; }
    loan.leaseUpRoom = Some(JsNum(room - draw));
    if room - draw < 1.0 { loan.leaseUpRoom = None; }
    loan.balance = JsNum(loan.balance.0 + draw);
    loan.principal = JsNum(loan.principal.0 + draw);
    recast_payment(loan, month);
    if to_cash { s.cash = JsNum(s.cash.0 + draw); }
    fund::log_books_deed(s, "borrowed", draw, bbl, false);
    draw
}
/// jv.ts partnerFunds: the partner's share of an outlay, called in
pub fn partner_funds(s: &mut GameState, bbl: &str, paid: f64) {
    let share = s.holdings.get(bbl).and_then(|h| h.jv.as_ref()).map_or(0.0, |j| j.share.0);
    if !(share > 0.0) || !(paid > 0.0) { return; }
    let call = round(paid * share);
    if call <= 0.0 { return; }
    s.cash = JsNum(s.cash.0 + call);
    fund::log_books_deed(s, "lpCalled", call, bbl, false);
}
/// types.ts vehiclePay
pub fn vehicle_pay(s: &mut GameState, amt: f64, kind_: &str) -> f64 {
    let live = matches!(s.fund.as_ref().and_then(|f| f.val()), Some(f) if f.settled != Some(true));
    if !live || !(amt > 0.0) { return 0.0; }
    let (cash, uncalled) = { let f = s.fund.as_ref().unwrap().val().unwrap(); (f.cash.0, f.uncalled.0) };
    let short = amt - max(0.0, cash);
    if short > 0.0 && uncalled > 0.0 {
        let call = min(short, uncalled);
        let m = s.month;
        let f = s.fund.as_mut().unwrap().val_mut().unwrap();
        fund::call_lp(f, call, m, None);
        fund::log_books(s, "lpCalled", call);
    }
    let lends = fund::lends(s);
    let f = s.fund.as_mut().unwrap().val_mut().unwrap();
    let pay = if lends { min(amt, max(0.0, f.cash.0)) } else { amt };
    fund::move_fund_cash(f, -pay, kind_);
    let adv = amt - pay;
    if adv > 0.0 {
        f.gpAdvance = Some(JsNum(f.gpAdvance.map_or(0.0, |v| v.0) + adv));
        if matches!(kind_, "purchase" | "sale" | "build") { f.deedSettled = Some(JsNum(f.deedSettled.map_or(0.0, |v| v.0) - adv)); }
        s.cash = JsNum(s.cash.0 - adv);
    }
    adv
}
/// types.ts moveDeposit
pub fn move_deposit(s: &mut GameState, bbl: &str, amt: f64) {
    if amt == 0.0 || amt.is_nan() { return; }
    let fund_deed = s.holdings.get(bbl).is_some_and(|h| h.fundOwned == Some(true)) && matches!(s.fund.as_ref().and_then(|f| f.val()), Some(f) if f.settled != Some(true));
    if fund_deed {
        if amt > 0.0 { fund::move_fund_cash(s.fund.as_mut().unwrap().val_mut().unwrap(), amt, "deposit"); } else { vehicle_pay(s, -amt, "deposit"); }
    } else { s.cash = JsNum(s.cash.0 + amt); }
}

// ---------------------------------------------------------------- the roll
/// useUpShell
fn use_up_shell(h: &mut Holding, use_: &str, sf: f64) {
    let Some(sh) = h.shellSf.as_mut() else { return };
    let left = sh.get(use_).map(|v| v.0);
    if !left.is_some_and(|l| l > 0.0) || !(sf > 0.0) { return; }
    let rest = max(0.0, round(left.unwrap() - sf));
    if rest > 0.0 { sh.set(use_, JsNum(rest)); } else { sh.remove(use_); }
    if sh.is_empty() { h.shellSf = None; }
}
/// The feet a worker takes at today's rent, as a lease keeps it (none at the opening's).
fn spw_now(s: &mut GameState, use_: &str) -> Option<JsNum> { let x = super::street::rent_spw(&mut s.econ, use_); if x != 1.0 { Some(JsNum(x)) } else { None } }
/// setSuiteFit
pub(super) fn set_suite_fit(t: &mut Tenant, fit: f64) {
    // its people need the feet they needed before the lease was rewritten
    if let Some(h) = t.hcRef { t.hcRef = Some(JsNum(h.0 * suite_fit(t) / max(0.05, fit))); }
    t.staffSign = Some(JsNum(t.staff.map_or(1.0, |v| v.0) / max(0.05, fit)));
}
/// market.ts noteTenantSfChange: the town's looking pool moves on a named signing (not while the player's space is reconciled)
pub fn note_tenant_sf_change(s: &mut GameState, use_: &str, delta: f64) {
    if s.econ.playerNow.is_some() { return; }
    if !delta.is_finite() || delta.abs() < 2_000.0 { return; }
    if use_ == "multifamily" { return; }
    let e = &mut s.econ;
    if e.pool.is_none() {
        let mut p = JsMap::new();
        for k in ["office", "retail", "multifamily", "industrial"] { p.set(k, JsNum(0.0)); }
        e.pool = Some(p);
    }
    let housable = econ::housable_stock(e, use_);
    let cap = housable + econ::between_tenants_sf(e.occupied.get(use_).map_or(0.0, |v| v.0), use_, e);
    let occ = e.occupied.get(use_).map_or(0.0, |v| v.0);
    let was = e.pool.as_ref().unwrap().get(use_).map_or(occ, |v| v.0);
    e.pool.as_mut().unwrap().set(use_, JsNum(clamp(was + delta, occ * 0.85, cap)));
}
/// stopPsfNow: the expense level frozen into a base-year lease
pub fn stop_psf_now(rec: &ParcelRecord, e: &Econ, h: &Holding, use_: Option<&str>) -> f64 {
    let ab = match &h.taxAbate { Some(a) if e.m.map_or(0.0, |v| v.0) < a.untilM.0 => a.pct.0, _ => 0.0 };
    let tax = h.assessed.unwrap_or(h.costBasis).0 * value::tax_rate(e) * (1.0 - ab) / max(1.0, lots::rentable_sf(rec));
    let sys = holding::plant_save(rec, &holding::HoldView::of(h));
    let svc = h.service.map(|v| v.0);
    let op = match use_ {
        Some(u) => holding::managed_opex_psf(u, e, sys, svc) * value::loc_opex_mult(rec, e, u),
        None => value::blend_by(rec, |u| holding::managed_opex_psf(u, e, sys, svc) * value::loc_opex_mult(rec, e, u)),
    };
    op + tax
}
/// playerBookLet: the player's book learns from a letting
fn player_book_let(s: &mut GameState, rec: &ParcelRecord, bbl: &str, use_: &str, took: f64) {
    if use_ == "multifamily" { return; }
    let month = s.month.0;
    let h = s.holdings.get(bbl).unwrap();
    if !h.ask.as_ref().and_then(|a| a.get(use_)).is_some_and(|l| l.a.0 > 0.0) { return; }
    let left = max(0.0, lr::use_vacant_sf(rec, h, use_, Some(month)));
    let full = left < super::street::min_lettable_sf(rec, use_);
    let since = h.askVac.as_ref().and_then(|a| a.get(use_)).map(|v| v.0);
    let l = s.holdings.get_mut(bbl).unwrap().ask.as_mut().unwrap().get_mut(use_).unwrap();
    tm::note_letting(l, use_, since.map_or(0.0, |v| max(0.0, month - v)), if full { 1.0 } else { took / max(1.0, took + left) }, false);
}
/// streetRolls.ts seekerSigned: the firm leaves the pool and any street suite it held over in; what it carries
pub(super) fn seeker_signed(s: &mut GameState, fid: f64) -> Option<Tenant> {
    let at = s.econ.seekers.as_ref()?.iter().position(|k| k.fid.0 == fid)?;
    let firm = super::streetmonth::firm_of_seeker(s, at);
    let k = s.econ.seekers.as_mut().unwrap().remove(at);
    let month = s.month.0;
    if let (Some(from), Some(f)) = (k.from.as_ref(), firm.as_ref()) {
        if let Some(roll) = s.econ.streetRolls.as_mut().and_then(|r| r.get_mut(from)) {
            roll.t.retain(|t| t.fid.map(|x| x.0) != Some(fid));
            roll.ready.get_or_insert_with(Vec::new).push(StreetRollReadyItem { r#use: bc(k.r#use.as_str()), sf: f.sf, readyM: JsNum(month + lr::make_ready_months(k.r#use.as_str())) });
            let failed: EconStreetFailedItem = serde_json::from_value(serde_json::json!({ "m": month, "bbl": from, "name": f.name, "sf": f.sf.0, "use": k.r#use.as_str(), "why": "left" })).expect("a failure");
            let mut failed = failed;
            failed.fid = f.fid;
            s.econ.streetFailed.get_or_insert_with(Vec::new).push(failed);
        }
    }
    firm
}
/// plates.ts placeOnStack
pub(super) fn place_on_stack(rec: &ParcelRecord, tenants: &mut [Tenant], t: &mut Tenant, stack: &lots::PlateStack) -> bool {
    ld::assign_tenant_floors(rec, tenants);
    let n = stack.floors.max(0.0) as usize;
    let mut used = vec![0.0; n];
    let first = lots::uses(rec).into_iter().find(|u| lots::is_commercial_use(u)).unwrap_or_else(|| "office".into());
    for x in tenants.iter() {
        if x.r#use.map_or(first.as_str(), |u| u.as_str()) != stack.use_ { continue; }
        let (Some(lo), Some(hi)) = (x.floorLo, x.floorHi) else { continue };
        let span = max(1.0, hi.0 - lo.0 + 1.0);
        let per = x.sf.0 / span;
        let mut f = lo.0;
        while f <= hi.0 {
            let i = f - stack.floor_lo;
            if i >= 0.0 && (i as usize) < n && i.fract() == 0.0 { used[i as usize] += per; }
            f += 1.0;
        }
    }
    let mut remaining = t.sf.0;
    let mut start: i64 = -1;
    let mut take = 0usize;
    let mut i = 0usize;
    while i < n && remaining > 0.5 {
        let free = max(0.0, stack.plate_sf - used[i]);
        if free <= 0.5 { if start >= 0 { break; } i += 1; continue; }
        if start < 0 { start = i as i64; }
        let bite = min(free, remaining);
        take += 1;
        remaining -= bite;
        i += 1;
    }
    if start < 0 || remaining > 1.0 { return false; }
    t.r#use = Some(tu(&stack.use_));
    t.floorLo = Some(JsNum(stack.floor_lo + start as f64));
    t.floorHi = Some(JsNum(stack.floor_lo + start as f64 + take as f64 - 1.0));
    true
}
/// occupancyRead(...).lettableOcc: leased over lettable, flats included
pub fn lettable_occ(rec: &ParcelRecord, h: &Holding) -> f64 {
    let remainder = ld::unlettable_remainder_sf(rec, h, None);
    let lettable = max(1.0, lots::rentable_sf(rec) - remainder);
    let leased = h.tenants.iter().fold(0.0, |a, t| a + t.sf.0) + lots::use_rentable_sf(rec, "multifamily") * h.occ.map_or(0.0, |v| v.0);
    min(1.0, leased / lettable)
}
/// history.ts recordPropertyEvent
pub fn record_property_event(s: &mut GameState, bbl: &str, row: PropertyEvent) {
    if bbl.is_empty() { return; }
    let logm = s.propertyLog.get_or_insert_with(JsMap::new);
    let mut log = logm.get(bbl).cloned().unwrap_or_default();
    let same = |a: &Option<String>, b: &Option<String>| a == b;
    let dup = log.iter().any(|x| x.m.0 == row.m.0 && x.kind == row.kind && same(&x.party, &row.party) && same(&x.otherParty, &row.otherParty)
        && x.amount.map(|v| v.0) == row.amount.map(|v| v.0) && same(&x.outcome, &row.outcome));
    // (`x !== row`: the row just pushed, tracked by its place)
    let mut mine: Option<usize> = None;
    if !dup { log.push(row); mine = Some(log.len() - 1); }
    while log.len() > PROPERTY_HISTORY_CAP {
        let i = log.iter().enumerate().position(|(j, x)| x.kind.as_str() == "tenant-out" && Some(j) != mine).unwrap_or(0);
        log.remove(i);
        if let Some(m) = mine { if i < m { mine = Some(m - 1); } else if i == m { mine = None; } }
    }
    logm.set(bbl, log);
}

/// Tenants have left the building's roll, from these places on it: a letter one of them wrote goes with it, and the others'
/// letters follow their tenants to the places they hold now (`tenantIdx`).
pub(super) fn letters_follow(s: &mut GameState, bbl: &str, left: &[usize]) {
    s.lois.retain_mut(|l| {
        let Some(at) = l.tenantIdx.filter(|_| l.bbl == bbl).map(|i| i.0 as usize) else { return true };
        if left.contains(&at) { return false; }
        l.tenantIdx = Some(JsNum((at - left.iter().filter(|&&g| g < at).count()) as f64));
        true
    });
}
/// A save from before letters followed their tenants (`letters_follow`): each goes back to the tenant that wrote it, one whose
/// tenant has gone is dropped, and of two for one lease the later stays.
pub fn mend_letters(s: &mut GameState) {
    let GameState { lois, holdings, .. } = s;
    lois.retain_mut(|l| {
        let (Some(i), Some(h)) = (l.tenantIdx, holdings.get(&l.bbl)) else { return true };
        if h.tenants.get(i.0 as usize).is_some_and(|t| t.name == l.name) { return true; }
        let Some(at) = h.tenants.iter().position(|t| t.name == l.name) else { return false };
        l.tenantIdx = Some(JsNum(at as f64));
        true
    });
    let seats: Vec<_> = lois.iter().map(|l| (l.id.0, l.bbl.clone(), l.kind, l.tenantIdx.map(|i| i.0))).collect();
    lois.retain(|l| l.tenantIdx.is_none() || !seats.iter().any(|(id, b, k, i)| *id > l.id.0 && *b == l.bbl && *k == l.kind && *i == l.tenantIdx.map(|i| i.0)));
}

/// A renewal that came to nothing: the tenant that wrote for it gives notice, and why.
pub(super) fn no_renewal(s: &mut GameState, l: &LOI, why: &str) {
    if l.kind != LOIKind::Renewal { return; }
    let m = s.month;
    let Some(h) = s.holdings.get_mut(&l.bbl) else { return };
    let Some(t) = l.tenantIdx.and_then(|i| h.tenants.get_mut(i.0 as usize)).filter(|t| t.name == l.name) else { return };
    t.nonRenewM = Some(m);
    t.nonRenewWhy = Some(why.into());
}
/// The space held for a renewal that takes more room (`sign_loi`), let go: it starts, or the tenant is no more.
pub(super) fn release_held(h: &mut Holding, t: &Tenant) {
    let Some(v) = h.makeReady.as_mut() else { return };
    if let Some(i) = v.iter().position(|x| x.r#use == t.r#use && holding::held_for(t, x.sf.0, x.readyM.0)) { v.remove(i); }
    if v.is_empty() { h.makeReady = None; }
}
/// The renewals whose month has come (`Tenant.renewal`): the rent, the raise, the free months and the space are the new lease's
/// from here, and space given back is made ready to let.
pub(super) fn renewals_start(s: &mut GameState, rec: &ParcelRecord, bbl: &str) {
    let month = s.month.0;
    let dom = lr::dominant_use(rec);
    for i in 0..s.holdings.get(bbl).map_or(0, |h| h.tenants.len()) {
        let was = s.holdings.get(bbl).unwrap().tenants[i].clone();
        let Some(r) = was.renewal.clone().filter(|r| r.fromM.0 <= month) else { continue };
        let use_ = was.r#use.map_or(dom.clone(), |u| u.as_str().to_string());
        let h = s.holdings.get_mut(bbl).unwrap();
        release_held(h, &was);
        let free = max(0.0, lr::use_vacant_sf(rec, h, &use_, Some(month)));
        let sf = if r.sf.0 > was.sf.0 { was.sf.0 + min(r.sf.0 - was.sf.0, free) } else { r.sf.0 };
        if sf != was.sf.0 {
            let t = &mut h.tenants[i];
            t.sf = JsNum(sf);
            let f = min(suite_fit(t), if sf < was.sf.0 { 1.0 } else { 1.05 });
            set_suite_fit(t, f);
            if sf < was.sf.0 {
                let block = ld::block_id_for_sf(rec, h, &use_, was.sf.0 - sf);
                h.makeReady.get_or_insert_with(Vec::new).push(HoldingMakeReadyItem { sf: JsNum(was.sf.0 - sf), readyM: JsNum(month + lr::make_ready_months(&use_)), r#use: was.r#use, blockId: block.map(JsNum) });
            }
            note_tenant_sf_change(s, &use_, was.sf.0 - sf);
        }
        let stop = { let h = s.holdings.get(bbl).unwrap(); stop_psf_now(rec, &s.econ, h, was.r#use.map(|u| u.as_str())) };
        let t = &mut s.holdings.get_mut(bbl).unwrap().tenants[i];
        (t.rentPsf, t.bumpPct, t.rentM, t.renewal) = (r.rentPsf, Some(r.bumpPct), Some(r.fromM), None);
        t.freeUntilM = (r.freeM.0 > 0.0).then_some(JsNum(r.fromM.0 + r.freeM.0));
        if recovery_of(t) == "base" { t.baseStopPsf = Some(JsNum(fixed(stop, 2))); }
    }
}
/// A firm moves into one of the player's buildings on the lease it signed there with the last owner (streetmonth.rs
/// `move_in`), and brings its deposit. False where the building no longer holds the space for it.
pub(super) fn move_in(s: &mut GameState, p: &JsMap<ParcelRecord>, bbl: &str, mut t: Tenant, use_: &str, ready_m: f64) -> bool {
    let Some(rec) = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), bbl) else { return false };
    let Some(h) = s.holdings.get_mut(bbl) else { return false };
    let Some(i) = h.makeReady.as_ref().and_then(|x| x.iter().position(|x| x.r#use.is_some_and(|u| u.as_str() == use_) && x.sf == t.sf && x.readyM.0 == ready_m)) else { return false };
    h.makeReady.as_mut().unwrap().remove(i);
    if h.makeReady.as_ref().is_some_and(|x| x.is_empty()) { h.makeReady = None; }
    if let Some(stack) = lots::stack_for_use(&rec, use_) { place_on_stack(&rec, &mut h.tenants, &mut t, &stack); }
    let (sf, deposit) = (t.sf.0, t.deposit.map_or(0.0, |d| d.0));
    let text = format!("{} has moved into {}: {} sf at ${}/sf to {}, on a lease signed before you bought the building.", t.name, rec.address,
        to_locale_string(round(sf)), to_fixed(t.rentPsf.0, 2), econ::month_label(t.endM.0));
    h.tenants.push(t);
    ld::blocks_of(&rec, h);
    move_deposit(s, bbl, deposit);
    note_tenant_sf_change(s, use_, -sf);
    news(s, NewsItemKind::Deal, text);
    true
}

// ---------------------------------------------------------------- signing
/// signLoi: Err(why) where the space it was written against has gone (TS `_signFailed`)
pub fn sign_loi(s: &mut GameState, rec: &ParcelRecord, bbl: &str, l: &mut LOI, fee_rate: Option<f64>) -> Result<(), String> {
    let month = s.month.0;
    let mut paid = 0.0;
    let mut signed_sf = l.sf.0;
    // a renewal starts when the lease it follows ends
    let mut starts = month;
    let mut charge = |s: &mut GameState, l: &LOI, sf_signed: f64| {
        signed_sf = sf_signed;
        let scale = if l.sf.0 > 0.0 { max(0.0, min(1.0, sf_signed / l.sf.0)) } else { 1.0 };
        let full = round(loi_signing_cost(l, fee_rate) * scale);
        let demise = max(0.0, round(l.demiseCost.map_or(0.0, |v| v.0) * scale));
        let drawn = draw_lease_up_reserve(s, bbl, full + demise);
        let lc = round(lease_costs(l, fee_rate).1 * scale);
        let deposit_in = if kind(l) == "new" { round(deposit_at_signing(l) * scale) } else { 0.0 };
        // (the fund has its share of the draw already)
        let to_split = if s.holdings.get(bbl).is_some_and(|h| fund::co_share_on(s, h) > 0.0) { 0.0 } else { drawn };
        let owe = !vehicle_signs(s, s.holdings.get(bbl)) && lc > 0.0 && s.cash.0 + co_owner_pays(s, bbl, full, demise, to_split).0 - (full - lc) - demise + deposit_in < lc;
        let cost = if owe { full - lc } else { full };
        if owe { s.leasingPayables.get_or_insert_with(Vec::new).push(GameStateLeasingPayablesItem { bbl: bbl.into(), amount: JsNum(lc), m: s.month, accrued: None }); }
        let from_reserve = min(cost, drawn);
        paid = cost;
        s.cash = JsNum(s.cash.0 - cost);
        fund::log_books_deed(s, "leasing", cost, bbl, false);
        partner_funds(s, bbl, cost - from_reserve);
        if demise > 0.0 {
            s.cash = JsNum(s.cash.0 - demise);
            fund::log_books_deed(s, "capex", demise, bbl, false);
            partner_funds(s, bbl, demise - (drawn - from_reserve));
        }
    };
    let ti_idx = l.tenantIdx.map(|v| v.0 as usize).filter(|&i| s.holdings.get(bbl).is_some_and(|h| i < h.tenants.len()));
    let dom = lr::dominant_use(rec);
    if kind(l) == "expansion" && ti_idx.is_some() {
        let i = ti_idx.unwrap();
        let use_ = l.r#use.map(|u| u.as_str().to_string()).or_else(|| s.holdings.get(bbl).unwrap().tenants[i].r#use.map(|u| u.as_str().to_string())).unwrap_or_else(|| rec.class.as_str().to_string());
        let add = min(l.sf.0, max(0.0, lr::use_vacant_sf(rec, s.holdings.get(bbl).unwrap(), &use_, Some(month))));
        if add < min(l.sf.0, super::street::min_lettable_sf(rec, &use_)) {
            news(s, NewsItemKind::Warn, format!("{} lost the expansion space at {}: another LOI was signed first, and what is left is below the minimum size.", l.name, rec.address));
            return Err(format!("{} lost the expansion space: another LOI was signed first, and the {} sf left is below the minimum size.", l.name, to_locale_string(round(add))));
        }
        charge(s, l, add);
        let rent_now = { let t = &s.holdings.get(bbl).unwrap().tenants[i]; fixed(((t.rentPsf.0 * t.sf.0) + (l.rentPsf.0 * add)) / (t.sf.0 + add), 2) };
        {
            let h = s.holdings.get_mut(bbl).unwrap();
            let t = &mut h.tenants[i];
            t.rentPsf = JsNum(rent_now);
            t.sf = JsNum(t.sf.0 + add);
            use_up_shell(h, &use_, add);
            let t = &mut h.tenants[i];
            let f = min(suite_fit(t), 1.05);
            set_suite_fit(t, f);
            t.bumpPct = Some(JsNum(bump_of(l.bumpPct)));
        }
        note_tenant_sf_change(s, &use_, -add);
        let (rent_t, sf_t, cr_t, dep_t) = { let t = &s.holdings.get(bbl).unwrap().tenants[i]; (t.rentPsf.0, t.sf.0, t.credit.0, t.deposit.map_or(0.0, |v| v.0)) };
        let top = lr::deposit_for(rent_t, sf_t, cr_t) - dep_t;
        move_deposit(s, bbl, top);
        s.holdings.get_mut(bbl).unwrap().tenants[i].deposit = Some(JsNum(dep_t + top));
    } else if kind(l) == "renewal" && ti_idx.is_some() {
        let i = ti_idx.unwrap();
        let use_ = s.holdings.get(bbl).unwrap().tenants[i].r#use.map_or(dom.clone(), |u| u.as_str().to_string());
        {
            let h = s.holdings.get(bbl).unwrap();
            let others = h.tenants.iter().enumerate().fold(0.0, |a, (j, x)| a + if j != i && x.r#use.map_or(dom.as_str(), |u| u.as_str()) == use_ { x.sf.0 } else { 0.0 });
            let cap = max(super::street::min_lettable_sf(rec, &use_), lots::use_rentable_sf(rec, &use_) - others);
            if h.tenants[i].sf.0 > cap + 0.5 {
                s.holdings.get_mut(bbl).unwrap().tenants[i].sf = JsNum(round(cap));
                if l.sf.0 > cap { l.sf = JsNum(round(cap)); }
            }
        }
        let tsf = s.holdings.get(bbl).unwrap().tenants[i].sf.0;
        // more room is what is still empty today: another letter may have taken it since this one was written
        let add = max(0.0, min(l.sf.0 - tsf, max(0.0, lr::use_vacant_sf(rec, s.holdings.get(bbl).unwrap(), &use_, Some(month)))));
        if l.sf.0 > tsf { l.sf = JsNum(tsf + add); }
        charge(s, l, l.sf.0);
        let from = max(month, s.holdings.get(bbl).unwrap().tenants[i].endM.0);
        starts = from;
        // more room is fitted out now, on what was paid today, and held for it until then, as space signed for is
        if add > 0.0 { use_up_shell(s.holdings.get_mut(bbl).unwrap(), &use_, add); }
        if from > month && add > 0.0 {
            let h = s.holdings.get_mut(bbl).unwrap();
            let u = h.tenants[i].r#use;
            h.makeReady.get_or_insert_with(Vec::new).push(HoldingMakeReadyItem { sf: JsNum(add), readyM: JsNum(from + 1.0), r#use: u, blockId: None });
        }
        {
            let (lo, hi) = { let h = s.holdings.get(bbl).unwrap(); ld::ti_band_psf_yr(&s.econ, rec, h, &use_) };
            let full = ((lo + hi) / 2.0) * 0.5 * (l.termM.0 / 12.0);
            let share = if full > 0.0 { max(0.0, min(1.0, l.tiPsf.0 / full)) } else { 0.0 };
            let t = &mut s.holdings.get_mut(bbl).unwrap().tenants[i];
            let fit = t.fitM.unwrap_or(t.startM).0;
            if share > 0.0 { t.fitM = Some(JsNum(round(fit + (month - fit) * share))); }
        }
        let (cr_t, dep_t) = {
            let t = &mut s.holdings.get_mut(bbl).unwrap().tenants[i];
            t.endM = JsNum(from + l.termM.0 + max(0.0, l.freeM.0));
            t.renewal = Some(TenantRenewal { fromM: JsNum(from), rentPsf: l.rentPsf, sf: l.sf, freeM: JsNum(max(0.0, l.freeM.0)), bumpPct: JsNum(bump_of(l.bumpPct)) });
            (t.credit.0, t.deposit.map_or(0.0, |v| v.0))
        };
        let (rent_t, sf_t) = (l.rentPsf.0, l.sf.0);
        renewals_start(s, rec, bbl);
        let wanted = lr::deposit_for(rent_t, sf_t, cr_t);
        move_deposit(s, bbl, wanted - dep_t);
        s.holdings.get_mut(bbl).unwrap().tenants[i].deposit = Some(JsNum(wanted));
    } else {
        let use_ = l.r#use.map(|u| u.as_str().to_string()).or_else(|| ld::leasable_uses(rec).into_iter().next()).unwrap_or_else(|| "office".into());
        let sf = min(l.sf.0, max(0.0, lr::use_vacant_sf(rec, s.holdings.get(bbl).unwrap(), &use_, Some(month))));
        let floor_sf = super::street::min_lettable_sf(rec, &use_);
        if round(sf) < floor_sf {
            news(s, NewsItemKind::Warn, format!("{} lost the space at {}: another LOI was signed first, and the {} sf left is under the {} sf minimum.", l.name, rec.address, to_locale_string(round(sf)), to_locale_string(floor_sf)));
            return Err(format!("{} lost the space: another LOI was signed first, and the {} sf left is below the minimum size.", l.name, to_locale_string(round(sf))));
        }
        // a company of the town's is signed off the looking list, and one no longer on it has space already
        if l.fid.is_some_and(|f| !s.econ.seekers.iter().flatten().any(|k| k.fid.0 == f.0)) {
            return Err(format!("{} is no longer looking for space.", l.name));
        }
        charge(s, l, sf);
        {
            let h = s.holdings.get_mut(bbl).unwrap();
            let lu = l.r#use.map_or(rec.class.as_str(), |u| u.as_str());
            if kind(l) == "new" {
                if let Some(sp) = h.specSuites.as_mut() {
                    if sp.r#use.as_str() == lu && month >= sp.readyM.0 {
                        sp.sf = JsNum(sp.sf.0 - sf);
                        if sp.sf.0 < 800.0 { h.specSuites = None; }
                    }
                }
            }
        }
        let deposit = lr::deposit_for(l.rentPsf.0, sf, l.credit.0);
        move_deposit(s, bbl, deposit);
        let carried = match l.fid { Some(f) => seeker_signed(s, f.0), None => None };
        let recov = l.recovery.map_or(if l.net { "nnn" } else { "gross" }, |r| r.as_str());
        let (stop, exp) = {
            let h = s.holdings.get(bbl).unwrap();
            let stop = stop_psf_now(rec, &s.econ, h, Some(&use_));
            (fixed(stop, 2), fixed(super::street::tenant_expense_psf_yr(recov, stop, l.termM.0, &s.econ), 2))
        };
        let mut t: Tenant = serde_json::from_value(serde_json::json!({
            "name": l.name, "use": use_, "sector": l.sector.as_str(), "credit": l.credit.0, "sf": sf, "rentPsf": l.rentPsf.0,
            "bumpPct": bump_of(l.bumpPct), "net": l.net, "recovery": recov, "baseStopPsf": stop, "expPsf": exp,
            "startM": month, "endM": month + l.termM.0 + max(0.0, l.freeM.0), "deposit": deposit,
        })).expect("a tenant");
        // (set, not built through JSON: a NaN stop is kept as TypeScript keeps it, and saved as null)
        t.baseStopPsf = Some(JsNum(stop));
        t.expPsf = Some(JsNum(exp));
        if let Some(c) = carried.as_ref() {
            t.fid = c.fid; t.quality = c.quality; t.staff = c.staff; t.empRef = c.empRef; t.fin = c.fin.clone(); t.ind = c.ind; t.rentBud = c.rentBud;
            // the feet its people need come with it, and the feet a worker takes at today's rent, as on the street
            // (streetmonth.rs sign_at): `staffSign` is set to today's staff below
            if c.hcRef.is_some() { t.hcRef = Some(JsNum(super::street::firm_hc(c))); t.spw = spw_now(s, &use_); }
        }
        if l.ind.is_some() { t.ind = l.ind; }
        if l.quality.is_some() { t.quality = l.quality; }
        t.freeUntilM = if l.freeM.0 != 0.0 && !l.freeM.0.is_nan() { Some(JsNum(month + l.freeM.0)) } else { None };
        if l.tasteU.is_some() { t.tasteU = l.tasteU; }
        t.staffSign = Some(carried.as_ref().and_then(|c| c.staff).unwrap_or(JsNum(1.0)));
        {
            let h = s.holdings.get_mut(bbl).unwrap();
            if let Some(stack) = lots::stack_for_use(rec, &use_) { place_on_stack(rec, &mut h.tenants, &mut t, &stack); }
            h.tenants.push(t);
        }
        {
            let (cond, cidx) = { let h = s.holdings.get(bbl).unwrap(); (h.condition.as_str().to_string(), h.condIdx.map(|v| v.0)) };
            let mkt_here = rent::use_rent_psf_yr(rec, &s.econ, &cond, &use_, cidx);
            if use_ == "multifamily" { flats::record_deal(s, month, l.rentPsf.0 / max(0.01, mkt_here), sf, false); }
            else {
                let sc = rent::overall_score(rec, &s.econ, Some(&use_), cidx);
                let eff = l.rentPsf.0 * tm::paid_share(l.termM.0, l.freeM.0);
                let band = max(0.0, min(T::N_BANDS - 1.0, (sc / 10.0).floor()));
                let swing = rent::swing_of(&s.econ, rec, &use_, sc);
                let (lb, place) = (lr::loc_band_of(rec, &use_), rent::place_ln(&s.econ, rec, &use_));
                tm::record_lease(&mut s.econ, &use_, month, l.rentPsf.0, eff, mkt_here, sf, band, swing, kind(l) == "renewal", Some(lb), place);
                if kind(l) != "renewal" { subject::note_subject_rent(&mut s.econ, rec, &use_, month, eff, mkt_here); }
            }
        }
        {
            let h = s.holdings.get_mut(bbl).unwrap();
            use_up_shell(h, &use_, sf);
            ld::blocks_of(rec, h);
        }
        note_tenant_sf_change(s, &use_, -sf);
        player_book_let(s, rec, bbl, &use_, sf);
    }
    s.holdings.get_mut(bbl).unwrap().darkMs = Some(JsNum(0.0));
    let occ_pct = 100.0 * lettable_occ(rec, s.holdings.get(bbl).unwrap());
    let free_note = if l.freeM.0 != 0.0 && !l.freeM.0.is_nan() { format!(" Free rent through {}; not yet in NOI.", econ::month_label(starts + l.freeM.0)) } else { String::new() };
    let free_note = if starts > month { format!(" Starts {}, when the current lease ends.{free_note}", econ::month_label(starts)) } else { free_note };
    let text = format!("Signed: {}, {} sf at {}, ${}/sf, {} yrs, {}%/yr{}. Building {}% leased. TI and commission: {}.{}",
        l.name, to_locale_string(round(signed_sf)), rec.address, to_fixed(l.rentPsf.0, 0), to_fixed(l.termM.0 / 12.0, 0), to_fixed(bump_of(l.bumpPct), 2),
        if kind(l) == "renewal" { " (renewal)" } else { "" }, to_fixed(occ_pct, 0), super::demand::money(paid), free_note);
    news(s, NewsItemKind::Deal, text);
    if l.sf.0 >= max(25_000.0, rec.bldgArea.0 * 0.15) {
        let mv = s.tenantMoves.get_or_insert_with(Vec::new);
        mv.push(TenantMove { m: s.month, kind: TenantMoveKind::Sign, sf: l.sf, who: l.name.clone(), bbl: Some(l.bbl.clone()), to: None, pts: None });
        if mv.len() > 80 { mv.remove(0); }
        let ev: PropertyEvent = serde_json::from_value(serde_json::json!({
            "m": month, "kind": "major-lease", "party": l.name, "sf": l.sf.0, "amount": round(l.rentPsf.0 * l.sf.0),
            "outcome": format!("{}-year {}", number_to_string(round(l.termM.0 / 12.0)), kind(l)),
        })).expect("an event");
        let b = l.bbl.clone();
        record_property_event(s, &b, ev);
    }
    Ok(())
}

/// withdrawDeadLetters: a new letter needs a demisable suite, an expansion what it was written for (up to a suite). One still
/// open for more than another lease has left is for what is left, at the cost of that, as `sign_loi` would sign it.
pub fn withdraw_dead_letters(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut lots::TownSnap, q: f64, only_bbl: Option<&str>) {
    let mut gone: Vec<LOI> = Vec::new();
    let lois = std::mem::take(&mut s.lois);
    let mut keep = Vec::with_capacity(lois.len());
    for mut l in lois {
        let live = (|| {
            if kind(&l) == "prelease" { return true; }
            if only_bbl.is_some_and(|b| b != l.bbl) { return true; }
            let Some(rec) = lots::resolve_rec(p, s, snap, &l.bbl) else { return true };
            let Some(h) = s.holdings.get(&l.bbl) else { return true };
            let use_ = l.r#use.map(|u| u.as_str().to_string()).or_else(|| ld::leasable_uses(&rec).into_iter().next()).unwrap_or_else(|| "office".into());
            let left = lr::use_vacant_sf(&rec, h, &use_, Some(q));
            // a renewal keeps the feet its tenant has
            let has = if kind(&l) == "renewal" { l.tenantIdx.and_then(|i| h.tenants.get(i.0 as usize)).map_or(l.sf.0, |t| t.sf.0) } else { 0.0 };
            if kind(&l) != "renewal" {
                let mls = super::street::min_lettable_sf(&rec, &use_);
                if round(left) < if kind(&l) == "expansion" { min(l.sf.0, mls) } else { mls } { return false; }
            }
            if l.sf.0 > has + left + 0.5 {
                let (was, now) = (l.sf.0, has + left);
                let part = |v: Option<JsNum>| v.map(|v| JsNum(round(v.0 * now / was)));
                (l.sf, l.demiseSf, l.demiseCost) = (JsNum(now), part(l.demiseSf), part(l.demiseCost));
                s.news.insert(0, NewsItem { q: JsNum(q), kind: NewsItemKind::Info, text: format!("LOI cut to {} sf · {} · {}. It was for {} sf. Another tenant leased the rest.",
                    to_locale_string(round(now)), l.name, rec.address, to_locale_string(round(was))), bbl: None, why: None, lease: None });
            }
            true
        })();
        if live { keep.push(l); } else { gone.push(l); }
    }
    s.lois = keep;
    for l in gone {
        let addr = lots::resolve_rec(p, s, snap, &l.bbl).map_or("your building".to_string(), |r| r.address);
        s.news.insert(0, NewsItem { q: JsNum(q), kind: NewsItemKind::Info, text: format!("LOI withdrawn · {} · {}. Space leased to another tenant. Remainder is below the minimum suite.", l.name, addr), bbl: None, why: None, lease: None });
    }
}
