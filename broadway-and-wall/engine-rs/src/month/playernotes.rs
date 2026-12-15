//! The notes the player owns, a month of them (notes.ts `serviceNotes`): the collateral sold
//! out from under the note (repaid out of the proceeds), the coupon, a maturity repaid by the
//! firm's refinancing (dealView's sizing) and its cash and line, a note going bad (`goBad`), arrears
//! piling up, a reinstatement or a payoff when the building and the firm can fund one, and the keys
//! offered by a borrower under water. privateCredit.ts `clearPrivateOrigination`.
//!
//! Not ported: taking the deed (`takeDeed`: a deed in lieu here) needs value.ts `recordComp`
//! and rivals.ts `clearRivalClaims`; it stops with a named panic.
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
    let text = format!("{what}. Your note: {} face, {} basis. Options: extend once, foreclose or sell the note.", money(n.face.0), money(n.basis.0));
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
                news(s, if got >= n.basis.0 { NewsItemKind::Deal } else { NewsItemKind::Warn }, format!("Note repaid on sale · {} · {} vs {} face; your basis {}. {}",
                    n.address, money(got), money(n.face.0), money(n.basis.0), if got >= n.basis.0 { "Repaid in full." } else { "Sale proceeds fell short; no recovery." }));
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
                    news(s, NewsItemKind::Deal, format!("Note repaid at maturity · {} · {} · {} vs {} basis, {} interest collected.", n.address, n.obligor, money(n.face.0), money(n.basis.0), money(collected)));
                    s.notes.as_mut().unwrap().remove(i);
                    continue;
                }
                go_bad(s, i, format!("{} could not repay the loan on {} at maturity", n.obligor, n.address));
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
                news(s, NewsItemKind::Deal, format!("Loan reinstated · {} · {} paid {} of arrears{}; loan current. {}", n.address, n.obligor, money(reinstate),
                    if legal != 0.0 { " and legal costs" } else { "" }, if legal != 0.0 { "Foreclosure withdrawn." } else { "" }));
                continue;
            }
            let px = round(n.face.0 * 1.02 + arrears);
            take_out(s, px);
            if let Some(k) = ri { rivaldebt::drop_deed(s, k, &n.bbl); }
            s.cash = JsNum(s.cash.0 + px);
            fund::log_books(s, "sold", px);
            clear_private_origination(s, &n);
            news(s, NewsItemKind::Deal, format!("Note paid off · {} · {} · {} incl. arrears vs {} basis.", n.address, n.obligor, money(px), money(n.basis.0)));
            s.notes.as_mut().unwrap().remove(i);
            continue;
        }
        if !dead && mk.as_ref().unwrap().v < owed && noi_mo < cpn {
            panic!("serviceNotes: taking the deed (takeDeed) is not ported yet");
        }
    }
}
