//! A firm's money for one more deal, and the record its investors read
//! (RUST_PORT_PLAN.md phase 3, the bid round's pieces): reputation.ts
//! `rivalBand` (the record it is scored on), rivals.ts `sponsorShareOf`,
//! `dealLtvCap`, `dealCallable`, `callForShort`, plans.ts `buildEquityOf` and
//! dev.ts `openConstructionDesks`. Each is the TypeScript function of the same
//! name, line for line, its operations in the same order. Read only.

use crate::fmath::{cbrt, log2};
use crate::jsnum::{max, min};
use crate::state::types::*;
use super::tables as T;
use super::{bidder, lenders, mind};

// reputation.ts's clock (not exported there): a positive record holds for QUIET_M, fades over FADE_M,
// and drops at DROP_M; a negative one fades over NEG_FADE_M, misconduct over MISCONDUCT_FADE_M
const QUIET_M: f64 = 84.0;
const FADE_M: f64 = 120.0;
const DROP_M: f64 = 360.0;
const NEG_FADE_M: f64 = 120.0;

/// One piece of evidence on a firm's record (reputation.ts Evidence): its month, weight, size and whether
/// investors were in it.
struct Ev { m: f64, ev: f64, size: f64, investor: bool }

/// reputation.ts priceLevel.
fn price_level(e: &Econ) -> f64 { e.priceLevel.map_or(1.0, |v| v.0) * e.cpi.map_or(1.0, |v| v.0) }

/// reputation.ts outcomeEvidence.
fn outcome_evidence(actual: Option<f64>, pitch: Option<f64>, multiple: f64) -> f64 {
    if multiple < 0.4 { return -60.0; }
    if multiple < 0.7 { return -45.0; }
    if multiple < 0.9 { return -30.0; }
    if multiple < 1.0 { return -20.0; }
    let (Some(a), Some(p)) = (actual, pitch) else { return 4.0 };
    if !a.is_finite() || !p.is_finite() { return 4.0; }
    let d = a - p;
    if d >= 0.05 && multiple >= 1.8 { return 8.0; }
    if d >= 0.02 { return 6.0; }
    if d > -0.02 { return 4.0; }
    if d > -0.05 { return -8.0; }
    -15.0
}

/// reputation.ts ownMoneyEvidence.
fn own_money_evidence(multiple: f64) -> f64 {
    if multiple < 1.0 { return outcome_evidence(None, None, multiple); }
    if multiple >= 2.5 { return 8.0; }
    if multiple >= 1.6 { return 6.0; }
    4.0
}

/// reputation.ts sizeWeight.
fn size_weight(equity: f64, level: f64) -> f64 {
    if equity > 0.0 { cbrt(equity / (T::REF_EQUITY * max(1e-6, level))) } else { 0.0 }
}

/// reputation.ts concentration.
fn concentration(share: f64, promised: bool) -> f64 {
    let c = 0.6 + 1.4 * min(1.0, max(0.0, share));
    if promised { max(1.0, c) } else { c }
}

/// reputation.ts marketIndex: office rent over office cap at month m (the last history point by then).
fn market_index(s: &GameState, m: f64) -> Option<f64> {
    let mut best: Option<&EconHistoryPoint> = None;
    for p in &s.econ.history { if p.q.0 <= m { best = Some(p); } else { break; } }
    let b = best?;
    if !(b.capOffice.0 > 0.0) || !(b.rentOffice.0 > 0.0) { return None; }
    Some(b.rentOffice.0 / b.capOffice.0)
}

/// reputation.ts faultMult.
fn fault_mult(s: &GameState, from_m: f64, to_m: f64) -> f64 {
    match (market_index(s, from_m), market_index(s, to_m)) {
        (Some(a), Some(b)) if a != 0.0 && b != 0.0 && b / a <= 0.9 => 0.5,
        _ => 1.0,
    }
}

/// reputation.ts rivalEvidence.
fn rival_evidence(s: &GameState, r: &Rival) -> Vec<Ev> {
    let mut out: Vec<Ev> = Vec::new();
    let level = price_level(&s.econ);
    if r.bornM.0 <= 0.0 {
        let eq_now = max(0.0, r.aum.map_or(0.0, |v| v.0) - r.debt.0 + r.cash.0);
        let first_eq = max(0.0, match r.eqHist.as_ref() { Some(h) if !h.is_empty() => h[0].1 .0, _ => eq_now });
        let implied = if first_eq > T::REF_EQUITY * level { min(10.0, (2.0 * log2(first_eq / (T::REF_EQUITY * level))).floor()) } else { 0.0 };
        let size = size_weight(0.15 * first_eq, level);
        let mut i = 1.0;
        while i <= implied { out.push(Ev { m: -36.0 * i, ev: 4.0 * size, size, investor: false }); i += 1.0; }
    }
    let rows: &[RivalRealisedItem] = r.realised.as_deref().unwrap_or(&[]);
    let ledger_of = |d: &'_ RivalRealisedItem| -> Option<(f64, f64)> {
        if d.lp == Some(true) { return None; }
        let c = d.deedCf.as_ref()?;
        if c.trusted.is_some_and(|t| t.0 != 0.0 && !t.0.is_nan()) { Some((c.r#in.0, c.out.0)) } else { None }
    };
    let eq_of = |d: &RivalRealisedItem| ledger_of(d).map_or(d.eq.0, |l| l.0);
    let mut managed = 0.0;
    for d in rows { managed += eq_of(d); }
    for d in rows {
        let led = ledger_of(d);
        let lp = d.lp == Some(true);
        let size = size_weight(eq_of(d), level);
        let mut ev = match led {
            Some((i, o)) => {
                let e = own_money_evidence(o / i);
                if d.forced == Some(true) || d.mult.is_some_and(|m| m.0 == 0.0) { min(e, -8.0) } else { e }
            }
            None => match d.mult {
                Some(m) => outcome_evidence(d.irr.map(|x| x.0), d.pitch.map(|x| x.0), m.0),
                None => if d.forced == Some(true) { -8.0 } else { 4.0 },
            },
        };
        if ev > 0.0 { ev *= size; } else {
            if !lp { ev *= size; }
            ev *= fault_mult(s, d.m.0 - 36.0, d.m.0);
            ev *= concentration(eq_of(d) / max(1.0, managed), lp);
            if lp || led.is_some() { ev *= 0.85; }
        }
        ev *= if lp { 1.0 } else { T::OWN_WEIGHT };
        out.push(Ev { m: d.m.0, ev, size: if ev > 0.0 { size } else { 0.0 }, investor: lp });
    }
    for h in r.heritage.as_deref().unwrap_or(&[]) { out.push(Ev { m: h.m.0, ev: h.ev.0, size: h.size.0, investor: false }); }
    if r.stressMs.map_or(0.0, |v| v.0) >= 6.0 {
        out.push(Ev { m: s.month.0, ev: -15.0 * fault_mult(s, s.month.0 - 36.0, s.month.0), size: 0.0, investor: false });
    }
    out
}

/// reputation.ts scoreOf: (score, n, deals, investorDeals); no rival evidence is misconduct.
fn score_of(ev: &[Ev], now: f64) -> (f64, f64, f64, f64) {
    let live: Vec<&Ev> = ev.iter().filter(|e| now - e.m <= DROP_M).collect();
    let last_pos = live.iter().fold(f64::NEG_INFINITY, |a, e| if e.ev > 0.0 { max(a, e.m) } else { a });
    let quiet = now - last_pos;
    let pos_fade = if quiet <= QUIET_M { 1.0 } else { max(0.0, 1.0 - (quiet - QUIET_M) / FADE_M) };
    let (mut pos, mut neg, mut n, mut deals, mut inv) = (0.0, 0.0, 0.0, 0.0, 0.0);
    for e in &live {
        if e.ev > 0.0 { pos += e.ev * pos_fade; n += e.size * pos_fade; deals += 1.0; if e.investor { inv += 1.0; } }
        else if e.ev < 0.0 {
            let f = max(0.0, 1.0 - (now - e.m) / NEG_FADE_M);
            neg += e.ev * f;
        }
    }
    let shrunk = pos * (n / (n + T::SHRINK_K));
    (max(-100.0, min(100.0, shrunk + neg)), n, deals, inv)
}

/// reputation.ts floorBand (not a fund; no misconduct on a rival's record).
fn floor_band(score: f64, n: f64, deals: f64, inv: f64) -> &'static str {
    if score < -40.0 { return "Toxic"; }
    if score < -10.0 { return "Questioned"; }
    if score >= 40.0 && n >= 8.0 && deals >= 3.0 && (inv >= 1.0 || (n >= 12.0 && deals >= 6.0)) { return "Institutional"; }
    if score >= 25.0 && n >= 3.0 && deals >= 2.0 { return "Proven"; }
    if score >= 10.0 { return "Emerging"; }
    "Unknown"
}

/// reputation.ts rivalBand: its band at the last quarterly ranking, or the floor its own record allows.
pub fn rival_band(s: &GameState, r: &Rival) -> &'static str {
    if let Some(b) = s.reputation.as_ref().and_then(|x| x.street.as_ref()).and_then(|st| st.get(&r.id)) { return b.as_str(); }
    let (score, n, deals, inv) = score_of(&rival_evidence(s, r), s.month.0);
    floor_band(score, n, deals, inv)
}

/// rivals.ts raisesByDeal: the firm's kind of money raises deal by deal.
fn raises_by_deal(r: &Rival) -> bool {
    let capital = match &r.mind { Some(m) => serde_json::to_value(m.capital).unwrap().as_str().unwrap().to_string(), None => mind::source_of(r) };
    T::get(T::CAPITAL_POOL, &capital) == Some("deal")
}

/// rivals.ts sponsorShareOf: the sponsor's own share of a deal's equity (1: no partners).
pub fn sponsor_share_of(s: &GameState, r: &Rival) -> f64 {
    if !raises_by_deal(r) { return 1.0; }
    if s.rivalDealTerms != Some(true) { return T::SPONSOR_COINVEST; }
    let per = T::get(T::BAND_PER_OWN, rival_band(s, r)).unwrap();
    if per > 0.0 { 1.0 / (1.0 + per) } else { 1.0 }
}

/// dev.ts openConstructionDesks: the construction desks open today (name, cap, appetite).
pub fn open_construction_desks(s: &GameState) -> Vec<(&'static str, f64, f64)> {
    T::CONSTRUCTION_DESK_CAP.iter().map(|&(n, cap)| (n, cap, lenders::lender_appetite(s, n))).filter(|d| d.2 >= 0.12).collect()
}

/// plans.ts buildEquityOf: a scheme's equity past the price, at the firm's own share.
pub fn build_equity_of(s: &GameState, r: &Rival, build: f64) -> f64 {
    if !(build > 0.0) { return 0.0; }
    let mut ltc = 0.0;
    for d in open_construction_desks(s) { ltc = max(ltc, d.1); }
    build * (1.0 - ltc) * sponsor_share_of(s, r)
}

/// rivals.ts dealLtvCap: the leverage the firm puts on a deal.
pub fn deal_ltv_cap(s: &GameState, r: &Rival) -> f64 {
    let m = mind::mind_of(s, r);
    max(0.0, min(m.ltvTarget.0, m.ltvMax.0))
}

/// rivals.ts dealCallable: its uncalled commitments, while its investment period runs.
pub fn deal_callable(s: &GameState, r: &Rival) -> f64 {
    match r.uncalled { Some(u) if u.0 > 0.0 && bidder::period_open(s, r) => u.0, _ => 0.0 }
}

/// rivals.ts callForShort: the capital call that covers a shortfall, at least a partnership's minimum.
pub fn call_for_short(s: &GameState, r: &Rival, short: f64) -> f64 {
    if !(short > 0.0) { return 0.0; }
    let c = min(deal_callable(s, r), max(short, 100_000.0));
    if c >= 100_000.0 { c } else { 0.0 }
}

// ── the room for one more closing ───────────────────────────────────────

/// A lot's record as the town resolves it (value.ts resolveRec), for the callers' own table.
pub type Recs<'a> = &'a dyn Fn(&str) -> Option<ParcelRecord>;

/// value.ts inPlace(rec, s, bbl, price).noi: the owner's roll, the disclosed roll, or the class's income.
pub fn in_place_noi(s: &GameState, rec: &ParcelRecord, bbl: &str, price: f64) -> f64 {
    use super::{dealview, holding};
    let e = &s.econ;
    let own = if dealview::hidden_from_street(s, bbl, false) { None } else { s.holdings.get(bbl) };
    if let Some(o) = own {
        let h = holding::HoldView::of(o);
        if h.ground_leased { return s.groundLeases.as_ref().and_then(|g| g.get(bbl)).map_or(0.0, |g| max(0.0, g.rentYr.0)); }
        return holding::contract_noi_yr(rec, e, &h, s.month.0);
    }
    if rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) {
        return dealview::noi_after_tax_yr(rec, e, "standard", price);
    }
    match holding::disclosure_for(s, bbl) {
        Some(d) => holding::contract_noi_yr(rec, e, &holding::as_if_owned(s, bbl, price, &d, rec), s.month.0),
        None => dealview::noi_after_tax_yr(rec, e, holding::initial_condition(rec), price),
    }
}

/// value.ts ownedHoldingValueFromRec: the year's appraisal of a deed of yours, held all year, or what it cost
/// until its first January. The live mark past that (liveHoldingValue, ownedValueParts) is not ported: a
/// deed that needs it stops the port here rather than be given another number.
fn owned_holding_value(s: &GameState, h: &Holding) -> f64 {
    let y = (s.month.0 / 12.0).floor();
    if h.yrApprY.is_some_and(|v| v.0 == y) { if let Some(v) = h.yrApprV { return v.0; } }
    if h.yrApprY.is_none() && h.costBasis.0 > 0.0 { return h.costBasis.0; }
    panic!("not ported: value.ts liveHoldingValue (a deed of yours with no appraisal this year and no cost)");
}

/// rivals.ts acquisitionLoan(s, parcels, rec, price)(r): the loan the desks write a firm on a deed of yours at
/// a price, on the lesser of the price and the appraisal.
fn acquisition_loan(s: &GameState, rec: &ParcelRecord, price: f64, r: &Rival) -> f64 {
    use super::{dealview, holding};
    let grade = holding::initial_condition(rec);
    // (marketAppraisal on a deed of yours: the year's appraisal)
    let appraised = match s.holdings.get(&rec.bbl) {
        Some(h) => owned_holding_value(s, h),
        None => panic!("not ported: value.ts rawMarketAppraisal (a deed in hand is always one of yours)"),
    };
    let uw_basis = if appraised > 0.0 { min(price, appraised) } else { price };
    let noi = in_place_noi(s, rec, &rec.bbl, uw_basis);
    let stab = dealview::stab_view_for(rec, &s.econ, grade, uw_basis, None);
    let p = dealview::street_refi_proceeds(s, uw_basis, noi, deal_ltv_cap(s, r), stab, None).principal;
    min(uw_basis, p)
}

/// rivals.ts contractCheque: the cheque a firm's closing on a deed of yours would write at `price`.
fn contract_cheque(s: &GameState, recs: Recs, r: &Rival, bbl: &str, price: f64) -> f64 {
    let debt = match recs(bbl) { Some(rec) => acquisition_loan(s, &rec, price, r), None => 0.0 };
    price - debt + crate::jsnum::round(price * T::BUY_CLOSING)
}

/// rivals.ts handPrice: a firm's highest live number on one of your buildings (0 for none).
fn hand_price(h: &Holding, id: &str) -> f64 {
    let sale = h.sale.as_ref();
    let mut price = match sale.and_then(|x| x.offer.as_ref()) { Some(o) if o.firmId.as_deref() == Some(id) => o.price.0, _ => 0.0 };
    for b in sale.and_then(|x| x.bids.as_deref()).unwrap_or(&[]) {
        if b.dropped != Some(true) && b.firmId.as_deref() == Some(id) { price = max(price, b.price.0); }
    }
    price
}

/// rivals.ts packageFinance(...).equity: one cheque for a whole book of yours, on its in-place income.
fn package_equity(s: &GameState, recs: Recs, r: &Rival, bbls: &[&str], price: f64) -> f64 {
    let mut noi = 0.0;
    for &b in bbls {
        let Some(rec) = recs(b) else { continue };
        if rec.class == AssetClass::Land || !(rec.bldgArea.0 != 0.0 && !rec.bldgArea.0.is_nan()) { continue; }
        noi += max(0.0, in_place_noi(s, &rec, b, price / max(1.0, bbls.len() as f64)));
    }
    let debt = min(price, super::dealview::street_refi_proceeds(s, price, noi, deal_ltv_cap(s, r), None, None).principal);
    price - debt
}

/// rivals.ts contractedEquity: the cheques the firm's offers, bids and contracts on your deeds hold, and an
/// indication on your book, other than on `except`.
pub fn contracted_equity(s: &GameState, recs: Recs, r: &Rival, except: Option<&str>) -> f64 {
    let mut held = 0.0;
    for (_, h) in s.holdings.0.iter() {
        if Some(h.bbl.as_str()) == except { continue; }
        let price = hand_price(h, &r.id);
        if price > 0.0 { held += contract_cheque(s, recs, r, &h.bbl, price); }
    }
    if let Some(ps) = s.portfolioSale.as_ref() {
        if let Some(pb) = ps.bids.iter().find(|b| b.firmId.as_deref() == Some(r.id.as_str()) && s.month.0 <= b.expiresM.0) {
            let live: Vec<&str> = ps.bbls.iter().map(|b| b.as_str()).filter(|b| s.holdings.get(b).is_some() && Some(*b) != except).collect();
            if !live.is_empty() { held += package_equity(s, recs, r, &live, pb.price.0); }
        }
    }
    held
}

/// rivals.ts reserveOf, read fresh (billsOf's reserve: what the firm keeps back).
pub fn reserve_of(s: &GameState, lp: &super::value::LandPx, recs: Recs, r: &Rival) -> f64 {
    super::firmbills::bills_of(s, lp, recs, r).reserve
}

/// propmarket.ts equityRoom: the equity the firm has for one more closing; may be negative.
pub fn equity_room(s: &GameState, lp: &super::value::LandPx, recs: Recs, r: &Rival, except: Option<&str>) -> f64 {
    let reserve = reserve_of(s, lp, recs, r);
    let room = max(0.0, super::workout::line_room(s, r, r.aum.map_or(0.0, |v| v.0), r.markNoi.map_or(0.0, |v| v.0), r.markLand.map_or(0.0, |v| v.0)));
    r.cash.0 - contracted_equity(s, recs, r, except) + deal_callable(s, r) + room - reserve
}
