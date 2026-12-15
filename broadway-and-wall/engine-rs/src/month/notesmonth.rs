//! The player's paper, a month of it (notes.ts `tickNotes`): the notes serviced (playernotes.rs service_notes), the
//! firms' loan-to-own notes taking their deeds (take_rival_notes), the street's bids on the offer sheet
//! (`loanToOwnBids`, the loans session's), the offers the player let lapse taken by somebody else (`expireOffers`),
//! and new paper on the sheet (`bringPaperToMarket`, the loans session's).
use crate::jsnum::{max, min, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum};
use super::lots::{self, TownSnap};
use super::maturities::Town;
use super::streetmonth::DeskViews;
use super::nation::draw;
use super::{paper, playernotes, rivaldebt};

/// notes.ts FILE_MIN_M, FILE_MAX_M: the months a loan-to-own buyer's file takes
const FILE_MIN_M: f64 = 9.0;
const FILE_MAX_M: f64 = 17.0;

// market.ts rrange on its default stream (econ), inlined above
fn news(s: &mut GameState, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind: NewsItemKind::Event, text, bbl: None, why: None, lease: None });
}

// ---- the loans session's pieces (paper.rs), not yet on main: these stubs carry their final signatures, and go
// when theirs land (`use super::paper::{best_paper_buyer, loan_to_own_bids, bring_paper_to_market}`)
#[allow(clippy::too_many_arguments)]
fn best_paper_buyer(_s: &GameState, _town: &Town, _rec: &ParcelRecord, _bbl: &str, _obligor_id: &str, _face: f64, _performing: bool,
    _rate_pct: f64, _maturity_m: f64, _px: f64, _pool: &[usize]) -> Option<usize> { todo!("best_paper_buyer — loans") }
fn loan_to_own_bids(_s: &mut GameState, _p: &JsMap<ParcelRecord>) { todo!("loan_to_own_bids — loans") }
fn bring_paper_to_market(_s: &mut GameState, _p: &JsMap<ParcelRecord>) { todo!("bring_paper_to_market — loans") }

/// notes.ts expireOffers: an offer the player let lapse goes to the firm that values it most at the ask, if any:
/// a performing loan as a bond (the borrower keeps the deed), a defaulted one loan-to-own (the deed in about a year)
pub fn expire_offers(s: &mut GameState, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) {
    let mut i = s.noteOffers.as_ref().map_or(0, |v| v.len());
    while i > 0 {
        i -= 1;
        if s.month.0 < s.noteOffers.as_ref().unwrap()[i].expiresM.0 { continue; }
        let o = s.noteOffers.as_mut().unwrap().remove(i);
        let px = round(o.face.0 * o.askPct.0);
        let town = Town::new(s, p);
        let rec = lots::resolve_rec(p, s, snap, &o.bbl);
        if o.perf == NotePerf::Performing {
            let Some(rec) = rec else { continue };
            let pool = paper::paper_buyers(s, &town, px, true, Some(&o.obligorId), None);
            let Some(bi) = best_paper_buyer(s, &town, &rec, &o.bbl, &o.obligorId, o.face.0, true, o.ratePct.0, o.maturityM.0, px, &pool) else { continue };
            paper::fund_cheque(s, &town, bi, px);
            s.rivals[bi].cash = JsNum(s.rivals[bi].cash.0 - px);
            let (id, name) = (s.rivals[bi].id.clone(), s.rivals[bi].name.clone());
            paper::hold_paper(s, &o.bbl, &id);
            news(s, format!("{name} bought the performing loan on {} off {} at {} cents. {} keeps the deed.",
                o.address, o.lender, crate::fmt::to_fixed(100.0 * o.askPct.0, 0), o.obligor));
            continue;
        }
        let Some(rec) = rec else { continue };
        let pool = paper::paper_buyers(s, &town, px, false, Some(&o.obligorId), Some(&rec));
        let Some(bi) = best_paper_buyer(s, &town, &rec, &o.bbl, &o.obligorId, o.face.0, false, o.ratePct.0, o.maturityM.0, px, &pool) else { continue };
        let equity = min(max(0.0, s.rivals[bi].cash.0), round(px * 0.35));
        s.rivals[bi].cash = JsNum(s.rivals[bi].cash.0 - equity);
        let (id, name) = (s.rivals[bi].id.clone(), s.rivals[bi].name.clone());
        paper::hold_paper(s, &o.bbl, &id);
        rivaldebt::add_to_line(s, bi, px - equity);
        let take_m = s.month.0 + round(FILE_MIN_M + (FILE_MAX_M - FILE_MIN_M) * draw(s, "econ"));
        s.rivalNotes.get_or_insert_with(Vec::new).push(GameStateRivalNotesItem { bbl: o.bbl.clone(), firmId: id, firm: name.clone(), takeM: JsNum(take_m), face: o.face });
        news(s, format!("{name} bought the loan on {} off {} at {} cents. Loan-to-own; {} has about a year to repay.",
            o.address, o.lender, crate::fmt::to_fixed(100.0 * o.askPct.0, 0), o.obligor));
    }
}

/// notes.ts tickNotes
pub fn tick_notes(s: &mut GameState, _dv: &mut DeskViews, p: &JsMap<ParcelRecord>, snap: &mut TownSnap) {
    if s.notes.is_none() { s.notes = Some(Vec::new()); }
    if s.noteOffers.is_none() { s.noteOffers = Some(Vec::new()); }
    playernotes::service_notes(s, p, snap);
    playernotes::take_rival_notes(s, p);
    loan_to_own_bids(s, p);
    expire_offers(s, p, snap);
    bring_paper_to_market(s, p);
}
