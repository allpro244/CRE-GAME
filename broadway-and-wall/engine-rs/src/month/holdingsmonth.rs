//! The player's deeds, one month (sim.ts `holdingsMonth`), and the debt that follows them (sim.ts `debtClaims`):
//! each building's renovation finished, its income, its loans (debt.ts tickLoan, playerloans.rs), the books, the
//! income statement's revenue line, the lease-up reserve, a JV partner's share (jv.ts splitMonthCf), the quarter's
//! report on the asset, and the month's cash into the account; then the facility, the line covering the account,
//! and the line's one notice.
use crate::fmt::to_fixed;
use crate::jsnum::round;
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::holding::{self, HoldView};
use super::lots::{self, TownSnap};
use super::streetmonth::DeskViews;
use super::{credit, devmonth, facility, fund, loc, monthclose, playerloans, pricing, signing};

/// Holding.noi12's length (debt.ts COVENANT_TRAIL_M)
pub(super) const COVENANT_TRAIL_M: usize = 12;

fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}

/// books.ts stampPnlDeed
fn stamp_pnl_deed(s: &mut GameState, bbl: &str, noi_month: f64, egi_yr: Option<f64>) {
    let h = s.holdings.get(bbl).unwrap();
    if credit::fund_purse(s, Some(h)) { return; }
    let share = monthclose::outside_share(s, h);
    fund::pnl_add(s, "rev", match egi_yr { None => noi_month, Some(e) => e / 12.0 });
    if share > 0.0 { fund::pnl_add(s, "jv", noi_month * share); }
}

/// jv.ts splitMonthCf: the partner's share of the month's cash leaves (or is called); what stays with the owner
fn split_month_cf(s: &mut GameState, bbl: &str, cf: f64) -> f64 {
    let share = s.holdings.get(bbl).and_then(|h| h.jv.as_ref()).map_or(0.0, |j| j.share.0);
    if !(share > 0.0) || cf == 0.0 { return cf; }
    let part = round(cf * share);
    if part > 0.0 { fund::log_books_deed(s, "lpDistributed", part, bbl, false); }
    else if part < 0.0 { fund::log_books_deed(s, "lpCalled", -part, bbl, false); }
    cf - part
}

/// sim.ts holdingsMonth
pub fn holdings_month(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) {
    let mut month_cf = 0.0;
    let keys: Vec<String> = s.holdings.0.iter().map(|(k, _)| k.clone()).collect();
    for key in keys {
        // Object.values is read once: a deed gone since is still walked (none leaves before its own turn)
        let Some(h0) = s.holdings.get(&key) else { continue };
        let bbl = h0.bbl.clone();
        let Some(rec) = lots::resolve_rec(p, s, snap, &bbl) else { continue };
        if s.holdings.get(&key).unwrap().renovatingUntilM.is_some_and(|m| s.month.0 >= m.0) {
            devmonth::finish_renovation(s, &key, &bbl, &rec);
        }
        // value.ts ownedMonthlyNoi resolves the record again: after a renovation it reads the new spec, where
        // everything below reads the record resolved above (RUST_PORT_PLAN.md, TRAP)
        let noi_q = {
            let h = s.holdings.get(&key).unwrap();
            let yr = match lots::resolve_rec(p, s, snap, &h.bbl) { Some(r) => credit::owned_holding_noi_yr_from_rec(s, &r, h), None => 0.0 };
            yr / 12.0
        };
        {
            let h = s.holdings.get_mut(&key).unwrap();
            let n = h.noi12.get_or_insert_with(Vec::new);
            n.push(JsNum(round(noi_q)));
            if n.len() > COVENANT_TRAIL_M { n.remove(0); }
        }
        let mut swept = 0.0;
        let debt_cash = playerloans::tick_loan(s, dv, p, snap, Some(&rec), &bbl, noi_q, &mut swept);
        fund::log_books_deed(s, "noi", noi_q, &bbl, false);
        let egi = {
            let h = s.holdings.get(&key).unwrap();
            if h.groundLeased == Some(true) { None } else { Some(holding::operating_statement(&rec, &s.econ, &HoldView::of(h), s.month.0).egi) }
        };
        stamp_pnl_deed(s, &bbl, noi_q, egi);
        fund::log_books_deed(s, "debtSvc", debt_cash - swept, &bbl, false);
        playerloans::log_principal(s, -swept, &bbl);
        if s.holdings.get(&bbl).is_none() { continue; }
        let mut cf = noi_q - debt_cash;
        {
            let h = s.holdings.get_mut(&key).unwrap();
            h.cfHistory.push(JsNum(round(cf)));
            if h.cfHistory.len() > 40 { h.cfHistory.remove(0); }
        }
        let (room, shell) = {
            let h = s.holdings.get(&key).unwrap();
            (h.loan.val().and_then(|l| l.leaseUpRoom).map(|v| v.0), h.shellSf.is_some())
        };
        // `h.loan?.leaseUpRoom` is truthy: not 0, not NaN
        if let Some(left) = room.filter(|r| *r != 0.0 && !r.is_nan()) {
            if cf < 0.0 { cf += signing::draw_lease_up_reserve_to(s, &bbl, -cf, false); }
            else if !shell {
                s.holdings.get_mut(&key).unwrap().loan.val_mut().unwrap().leaseUpRoom = None;
                news(s, NewsItemKind::Info, format!("Lease-up reserve closed · {}: leased and covering debt service. {} undrawn.", rec.address, super::demand::money(left)));
            }
        }
        month_cf += split_month_cf(s, &bbl, cf);

        let h = s.holdings.get(&key).unwrap();
        let gl = h.groundLeased == Some(true);
        if s.month.0 % 3.0 == 0.0 && (rec.bldgArea.0 > 0.0 || gl) {
            let hv = HoldView::of(h);
            let occ_now = if gl { 1.0 } else { holding::physical_occ(&rec, &hv) };
            let os = if gl { None } else { Some(holding::operating_statement(&rec, &s.econ, &hv, s.month.0)) };
            let let_sf = occ_now * rec.bldgArea.0;
            let rent_psf = if gl { 0.0 } else { match &os { Some(o) if let_sf > 0.0 => (o.base_rent + o.free_rent) / let_sf, _ => 0.0 } };
            let row = vec![s.month, JsNum(round(occ_now * 1000.0)), JsNum(round(rent_psf * 100.0)), JsNum(round(noi_q * 12.0))];
            let hm = s.holdings.get_mut(&key).unwrap();
            let hist = hm.hist.get_or_insert_with(Vec::new);
            hist.push(row);
            if hist.len() > 400 { hist.remove(0); }
        }
    }
    s.cash = JsNum(s.cash.0 + month_cf);
}

/// sim.ts debtClaims: the facility's month, the line covering the account, the line's one notice
pub fn debt_claims(s: &mut GameState, dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap, drawn_at_open: f64) {
    let fac = facility::tick_facility(s, dv, p, snap);
    if fac != 0.0 { fund::log_books(s, "debtSvc", fac); }
    credit::cover_cash_shortfall(s, dv, p, snap);
    let line_drew = s.loc.drawnTotal.0 - drawn_at_open;
    if line_drew > 0.0 && loc::monthly_debt_service(s) > 0.0 {
        if s.loc.payingNotes != Some(true) {
            s.loc.payingNotes = Some(true);
            let text = format!("Operating cash exhausted. Your line of credit drew ${}K to keep loans current. It will keep paying while it has available credit, at {}%.",
                crate::fmt::to_locale_string(round(line_drew / 1000.0)), to_fixed(pricing::loc_rate(s), 2));
            news(s, NewsItemKind::Info, text);
        }
    } else if s.loc.payingNotes == Some(true) && s.cash.0 > 0.0 {
        s.loc.payingNotes = None;
    }
}
