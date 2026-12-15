//! The player's paper: the notes it buys, sells, restructures and forecloses on (notes.ts `buyNote`, `sellNote`,
//! `modifyNote`, `fileOnNote`), the loan requests firms bring it and the private quotes it is offered
//! (privateCredit.ts `fundPrivateAsk`, `declinePrivateAsk`, `acceptPrivateBorrowQuote`, `declinePrivateBorrowQuote`).
//!
//! What the screens read beside them: `noteBid` (the street's bid for a note, the one rule every desk's paper is
//! sold by: paper.rs `paper_buyers`, `best_paper_buyer`), here; `noteFairPct` and `noteAskPct` are paper.rs's.
//!
//! credit.ts's line memo (`_locAvailCache`) is keyed by the state object in TypeScript: an action reads the line on
//! the state it is handed, then on its clone, where the memo is empty. Each arm clears it where TypeScript clones.
use serde_json::Value;
use crate::fmt::{number_to_string, to_fixed};
use crate::jsnum::{fixed, max, round};
use crate::state::types::*;
use crate::state::{JsMap, JsNum, Nullable};
use super::super::demand::money;
use super::super::econ::month_label;
use super::super::lots::{self, TownSnap};
use super::super::maturities::Town;
use super::super::privatecredit::{self as pc, firm_short};
use super::super::streetmonth::DeskViews;
use super::super::{credit, facility, fund, loc, nation, paper, playerloans, playernotes, rivaldebt, sale};
use super::{arg_str, Answer};

/// notes.ts FILE_COST, FILE_MIN_M, FILE_MAX_M
const FILE_COST: f64 = 0.02;
const FILE_MIN_M: f64 = 9.0;
const FILE_MAX_M: f64 = 17.0;

fn news(s: &mut GameState, kind: NewsItemKind, text: String) {
    s.news.insert(0, NewsItem { q: s.month, kind, text, bbl: None, why: None, lease: None });
}
/// market.ts rrange on its default stream ("econ")
fn rrange(s: &mut GameState, a: f64, b: f64) -> f64 { a + (b - a) * nation::draw(s, "econ") }
fn note_ix(s: &GameState, id: &str) -> Option<usize> { s.notes.as_deref().unwrap_or(&[]).iter().position(|n| n.id == id) }
fn rival_ix(s: &GameState, id: &str) -> Option<usize> { s.rivals.iter().position(|r| r.id == id) }
/// "N" + (nextNoteId = (nextNoteId ?? 1) + 1)
fn next_note_id(s: &mut GameState) -> String {
    let id = s.nextNoteId.map_or(1.0, |v| v.0) + 1.0;
    s.nextNoteId = Some(JsNum(id));
    format!("N{}", number_to_string(id))
}

/// notes.ts noteBid: what a note is worth to the street today (fair less a spread), and who would write the cheque
/// (by index: TypeScript names it, and sellNote finds the firm by that name).
pub fn note_bid(s: &GameState, p: &JsMap<ParcelRecord>, n: &Note) -> (f64, Option<usize>) {
    let town = Town::new(s, p);
    let Some(rec) = town.rec(s, &n.bbl) else { return (0.0, None) };
    let performing = n.perf == NotePerf::Performing;
    let r = rival_ix(s, &n.obligorId).map(|i| &s.rivals[i]);
    let px = round(n.face.0 * paper::note_fair_pct(s, &rec, r, n.face.0, performing) * 0.94);
    let pool = paper::paper_buyers(s, &town, px, performing, Some(&n.obligorId), Some(&rec));
    let buyer = paper::best_paper_buyer(s, &town, &rec, &n.bbl, &n.obligorId, n.face.0, performing, n.ratePct.0, n.maturityM.0, px, &pool);
    (px, buyer)
}

/// The refusal with the state as it was handed (the arm has not written yet).
fn no(e: impl Into<String>) -> Option<Answer> { Some(Answer::err(e)) }

pub fn run(name: &str, a: &[Value], s: &mut GameState) -> Option<Option<Answer>> {
    let id = arg_str(a, 0).to_string();
    Some(match name {
        // privateCredit.ts declinePrivateAsk(s, id): passed; the firm does not ask again for a year
        "declinePrivateAsk" => {
            let Some(ask) = s.privateAsks.as_deref().unwrap_or(&[]).iter().find(|x| x.id == id).cloned() else { return Some(no("That loan request is no longer open.")) };
            s.privateAsks = Some(s.privateAsks.take().unwrap_or_default().into_iter().filter(|x| x.id != id).collect());
            let cool = s.month.0 + pc::PRIVATE_QUOTE_COOL_M;
            s.privateQuoteCool.get_or_insert_with(JsMap::new).set(&format!("ask:{}", ask.rivalId), JsNum(cool));
            let text = format!("{} declined {}'s loan request on {}.", firm_short(s), ask.rivalName, ask.address);
            news(s, NewsItemKind::Info, text);
            Some(Answer::msg("Passed."))
        }
        // privateCredit.ts declinePrivateBorrowQuote(s, id): passed; the deed is not quoted again for a year
        "declinePrivateBorrowQuote" => {
            let Some(q) = s.privateBorrowQuotes.as_deref().unwrap_or(&[]).iter().find(|x| x.id == id).cloned() else { return Some(no("That quote is no longer open.")) };
            s.privateBorrowQuotes = Some(s.privateBorrowQuotes.take().unwrap_or_default().into_iter().filter(|x| x.id != id).collect());
            let cool = s.month.0 + pc::PRIVATE_QUOTE_COOL_M;
            s.privateQuoteCool.get_or_insert_with(JsMap::new).set(&q.bbl, JsNum(cool));
            let text = format!("{} passed on {}'s private quote against {}. Remaining options: banks, Cordage, or a cure payment.", firm_short(s), q.lenderName, q.address);
            news(s, NewsItemKind::Info, text);
            Some(Answer::msg("Passed."))
        }
        "buyNote" => lots::with_parcels(|p| buy_note(s, p, &id)),
        "modifyNote" => modify_note(s, &id),
        "fileOnNote" => lots::with_parcels(|p| file_on_note(s, p, &id)),
        "sellNote" => lots::with_parcels(|p| sell_note(s, p, &id)),
        "fundPrivateAsk" => lots::with_parcels(|p| fund_private_ask(s, p, &id)),
        "acceptPrivateBorrowQuote" => lots::with_parcels(|p| accept_private_borrow_quote(s, p, &id)),
        _ => return None,
    })
}

/// notes.ts buyNote(s, parcels, id): the desk's ask paid from cash, then the line (no lender finances a note), inside
/// the credit book's limit; the record says the paper is the player's now.
fn buy_note(s: &mut GameState, p: &JsMap<ParcelRecord>, id: &str) -> Option<Answer> {
    credit::loc_memo_clear();
    let Some(o) = s.noteOffers.as_deref().unwrap_or(&[]).iter().find(|x| x.id == id).cloned() else { return no("That note is no longer offered.") };
    let px = round(o.face.0 * o.askPct.0);
    let mut snap = TownSnap::new(s, p);
    let mut dv = DeskViews::new(p);
    let (cash, line, total) = credit::spendable(s, &mut dv, p, &mut snap, true);
    if total < px {
        return no(format!("Costs {}; available {} — {} cash, {} on the line. Notes cannot be financed.", money(px), money(total), money(cash), money(line)));
    }
    let room = pc::credit_book_room(s, &mut dv, p, &mut snap);
    if px > room {
        return no(format!("Credit book limit: {} more (originated and purchased notes share one limit).", money(room)));
    }
    credit::loc_memo_clear();   // the clone
    credit::fund_and_book(s, &mut dv, p, &mut snap, px, "bought", true, None);
    s.noteOffers = Some(s.noteOffers.take().unwrap_or_default().into_iter().filter(|x| x.id != o.id).collect());
    paper::hold_paper(s, &o.bbl, "player");
    let nid = next_note_id(s);
    let month = s.month;
    s.notes.get_or_insert_with(Vec::new).push(Note {
        id: nid, bbl: o.bbl.clone(), address: o.address.clone(), originator: o.lender.clone(), obligorId: o.obligorId.clone(), obligor: o.obligor.clone(),
        face: o.face, ratePct: o.ratePct, maturityM: o.maturityM, perf: o.perf, boughtM: month, basis: JsNum(px), collected: JsNum(0.0), mods: JsNum(0.0),
        privateOriginated: None, arrears: None, filedM: None, saleM: None, toldM: None,
    });
    playerloans::bump_lender_rel(s, &o.lender, 3.0);
    let text = format!("{} has bought the loan on {} from {} — {} of face for {}. {} now owes you.",
        firm_short(s), o.address, o.lender, money(o.face.0), money(px), o.obligor);
    news(s, NewsItemKind::Deal, text);
    Some(Answer::msg(format!("Bought at {} cents.", to_fixed(100.0 * o.askPct.0, 0))))
}

/// notes.ts modifyNote(s, parcels, id): extend the borrower once, for 5% down and a cut coupon, if it can fund it.
fn modify_note(s: &mut GameState, id: &str) -> Option<Answer> {
    let Some(k) = note_ix(s, id) else { return no("You do not hold that note.") };
    let n = s.notes.as_ref().unwrap()[k].clone();
    if n.mods.0 >= 1.0 { return no("Already restructured once; no second extension."); }
    if n.filedM.is_some() { return no("Foreclosure already filed."); }
    let ri = rival_ix(s, &n.obligorId);
    s.notes.as_mut().unwrap()[k].mods = JsNum(1.0);
    let paydown = round(n.face.0 * 0.05);
    let can_pay = ri.is_some_and(|i| s.rivals[i].failedM.is_none() && s.rivals[i].cash.0 > paydown);
    if !can_pay {
        news(s, NewsItemKind::Warn, format!("{} could not fund the 5% paydown on {}. Restructuring failed.", n.obligor, n.address));
        return Some(Answer::msg("They could not fund it."));
    }
    let i = ri.unwrap();
    s.rivals[i].cash = JsNum(s.rivals[i].cash.0 - paydown);
    s.cash = JsNum(s.cash.0 + paydown);
    fund::log_books(s, "sold", paydown);
    let face = max(0.0, n.face.0 - paydown);
    s.notes.as_mut().unwrap()[k].face = JsNum(face);
    let rid = s.rivals[i].id.clone();
    if let Some(row) = s.cityLoans.as_mut().and_then(|c| c.get_mut(&n.bbl)).filter(|row| row.obligorId == rid) {
        row.balance = JsNum(max(0.0, row.balance.0 - paydown));
        rivaldebt::sync_debt(s, i);
    }
    let rate = fixed(max(1.0, n.ratePct.0 - 1.5), 2);
    let maturity = s.month.0 + round(rrange(s, 24.0, 36.0));
    {
        let nn = &mut s.notes.as_mut().unwrap()[k];
        nn.ratePct = JsNum(rate);
        nn.maturityM = JsNum(maturity);
        nn.perf = NotePerf::Performing;
        nn.toldM = None;
    }
    news(s, NewsItemKind::Info, format!("You extended {} on {} to {} — {} down, rate to {}%.",
        n.obligor, n.address, month_label(maturity), money(paydown), to_fixed(rate, 2)));
    Some(Answer::msg("Restructured."))
}

/// notes.ts fileOnNote(s, parcels, id): legal paid (cash, then the line), and the sale set for the county's July.
fn file_on_note(s: &mut GameState, p: &JsMap<ParcelRecord>, id: &str) -> Option<Answer> {
    credit::loc_memo_clear();
    let Some(k) = note_ix(s, id) else { return no("You do not hold that note.") };
    let n = s.notes.as_ref().unwrap()[k].clone();
    if n.perf == NotePerf::Performing { return no("Loan is current; cannot foreclose."); }
    if n.filedM.is_some() { return no("You have already filed."); }
    let cost = round(n.face.0 * FILE_COST);
    let mut snap = TownSnap::new(s, p);
    let mut dv = DeskViews::new(p);
    let (cash, line, total) = credit::spendable(s, &mut dv, p, &mut snap, true);
    if total < cost {
        return no(format!("Filing costs {} in legal; available {} ({} cash, {} on the line).", money(cost), money(total), money(cash), money(line)));
    }
    credit::loc_memo_clear();   // the clone
    credit::fund_and_book(s, &mut dv, p, &mut snap, cost, "ga", true, None);
    let month = s.month.0;
    let gap = round(rrange(s, FILE_MIN_M, FILE_MAX_M)) - 5.0;
    let sale_m = sale::next_july_after(month, gap);
    {
        let nn = &mut s.notes.as_mut().unwrap()[k];
        nn.filedM = Some(JsNum(month));
        nn.saleM = Some(JsNum(sale_m));
    }
    news(s, NewsItemKind::Warn, format!("Foreclosure filed · {} · auction {}. No interest until then; {} may reinstate before the sale. If outbid at auction, you are repaid and the bidder gets the building.",
        n.address, month_label(sale_m), n.obligor));
    Some(Answer::msg("Filed."))
}

/// notes.ts sellNote(s, parcels, id): sold to the street's best bid (noteBid); the claim moves, the debt stands.
fn sell_note(s: &mut GameState, p: &JsMap<ParcelRecord>, id: &str) -> Option<Answer> {
    credit::loc_memo_clear();
    let Some(k) = note_ix(s, id) else { return no("You do not hold that note.") };
    let n = s.notes.as_ref().unwrap()[k].clone();
    let (px, buyer) = note_bid(s, p, &n);
    let Some(bi) = buyer else { return no("No bid for the note this month.") };
    let buyer = s.rivals[bi].name.clone();
    // TypeScript finds the buyer again by its name: the first firm that carries it
    let b = s.rivals.iter().position(|x| x.name == buyer).unwrap();
    { let town = Town::new(s, p); paper::fund_cheque(s, &town, b, px); }
    s.rivals[b].cash = JsNum(s.rivals[b].cash.0 - px);
    s.cash = JsNum(s.cash.0 + px);
    fund::log_books(s, "sold", px);
    playernotes::release_private_street_record(s, &n, Some(&buyer));
    s.notes = Some(s.notes.take().unwrap().into_iter().filter(|x| x.id != id).collect());
    let g = px - n.basis.0;
    news(s, if g >= 0.0 { NewsItemKind::Deal } else { NewsItemKind::Warn }, format!("Note sold · {} · {} · {} — a {} of {} on a {} basis.",
        n.address, buyer, money(px), if g >= 0.0 { "gain" } else { "loss" }, money(g.abs()), money(n.basis.0)));
    Some(Answer::msg(format!("Sold at {}.", money(px))))
}

/// privateCredit.ts fundPrivateAsk(s, parcels, id): the player lends a firm the bridge it asked for, from cash over
/// the reserve, inside the sleeve and the single-borrower limit; points in at close, a note and the street's row.
fn fund_private_ask(s: &mut GameState, p: &JsMap<ParcelRecord>, id: &str) -> Option<Answer> {
    credit::loc_memo_clear();
    let Some(ask) = s.privateAsks.as_deref().unwrap_or(&[]).iter().find(|x| x.id == id).cloned() else { return no("That loan request is no longer open.") };
    if s.month.0 > ask.expiresM.0 { return no("That loan request has lapsed."); }
    let Some(ri) = rival_ix(s, &ask.rivalId).filter(|&i| s.rivals[i].failedM.is_none()) else { return no("The borrower is no longer a going concern.") };
    if !s.rivals[ri].bbls.iter().any(|b| *b == ask.bbl) { return no("They no longer own the collateral."); }
    if pc::deed_already_liens(s, &ask.bbl) { return no("There is already a lien on that deed."); }
    let face = ask.face.0;
    let points_cost = round(face * ask.points.0);
    let net_to_borrower = face - points_cost;
    let mut snap = TownSnap::new(s, p);
    let mut dv = DeskViews::new(p);
    let sleeve = pc::private_sleeve_capacity(s, &mut dv, p, &mut snap);
    if face > sleeve { return no(format!("Your private sleeve will only carry another {} of face.", money(sleeve))); }
    if s.cash.0 < face + pc::PRIVATE_CASH_RESERVE {
        return no(format!("Funding {} would leave you under the {} cash reserve.", money(face), money(pc::PRIVATE_CASH_RESERVE)));
    }
    let nw = max(0.0, super::super::networth::net_worth(s, &mut dv, p, &mut snap));
    let obligor_cap = max(0.0, nw * pc::PRIVATE_OBLIGOR_NW - pc::private_obligor_face(s, &ask.rivalId));
    if face > obligor_cap { return no(format!("Single-borrower limit on {}: {} left.", ask.rivalName, money(obligor_cap))); }
    credit::loc_memo_clear();   // the clone
    let Some(rec) = lots::resolve_rec(p, s, &mut snap, &ask.bbl) else { return no("The parcel is gone.") };
    s.cash = JsNum(s.cash.0 - face);
    fund::log_books(s, "bought", face);
    s.cash = JsNum(s.cash.0 + points_cost);
    fund::log_books(s, "interest", points_cost);
    {
        let r = &mut s.rivals[ri];
        r.cash = JsNum(r.cash.0 + net_to_borrower);
        if r.stressMs.map_or(0.0, |v| v.0) > 0.0 { r.stressMs = Some(JsNum(max(0.0, r.stressMs.unwrap().0 - 2.0))); }
    }
    let me = firm_short(s);
    let month = s.month.0;
    let (rid, rname) = (s.rivals[ri].id.clone(), s.rivals[ri].name.clone());
    s.cityLoans.get_or_insert_with(JsMap::new).set(&ask.bbl, CityLoan {
        modM: None, dflt: None, bbl: ask.bbl.clone(), lender: me.clone(), obligorId: rid.clone(), balance: ask.face, ratePct: ask.ratePct,
        originM: JsNum(month), maturityM: JsNum(month + ask.termM.0), origValue: ask.asIs, klass: rec.class.as_str().to_string(),
        status: CityLoanStatus::Current, product: None, arrearsMs: None, heldBy: Some("player".into()), spread: None, cap: None, whyId: None,
        covTrip: None, cleanQs: None, share: None,
    });
    rivaldebt::sync_debt(s, ri);
    let nid = next_note_id(s);
    s.notes.get_or_insert_with(Vec::new).push(Note {
        id: nid, bbl: ask.bbl.clone(), address: ask.address.clone(), originator: me.clone(), obligorId: rid, obligor: rname.clone(),
        face: ask.face, ratePct: ask.ratePct, maturityM: JsNum(month + ask.termM.0), perf: NotePerf::Performing, boughtM: JsNum(month),
        basis: ask.face, collected: JsNum(points_cost), mods: JsNum(0.0), privateOriginated: Some(true), arrears: None, filedM: None, saleM: None, toldM: None,
    });
    s.privateAsks = Some(s.privateAsks.take().unwrap_or_default().into_iter().filter(|x| x.id != ask.id).collect());
    news(s, NewsItemKind::Deal, format!("Private loan funded · {me} to {rname} · {} · {} — {}%, {} points, due {}. Net to borrower {}.",
        ask.address, money(face), to_fixed(ask.ratePct.0, 2), to_fixed(ask.points.0 * 100.0, 1), month_label(month + ask.termM.0), money(net_to_borrower)));
    Some(Answer::msg(format!("Funded {} · {} points in.", money(face), money(points_cost))))
}

/// privateCredit.ts buildPrivateLoan: the firm's bridge on the deed, interest only to its maturity.
fn build_private_loan(s: &GameState, q: &PrivateBorrowQuote) -> Loan {
    let month = s.month.0;
    Loan {
        dflt: None, renewedM: None, origValue: Some(JsNum(round(q.asIs.0))), product: "private".into(), floating: Some(true), bench: Some(LoanBench::Long),
        points: Some(q.points), recourse: Some(false), prepay: Some(LoanPrepay::Open), prepayUntilM: Some(JsNum(month)), kicker: None, extensions: None,
        principal: q.principal, balance: q.principal, ratePct: q.ratePct, spread: JsNum(fixed(q.ratePct.0 - s.econ.indexRate.0, 2)),
        ioUntilM: JsNum(month + q.termM.0), amortYears: JsNum(30.0), maturityM: JsNum(month + q.termM.0),
        monthlyPmt: JsNum(round((q.principal.0 * q.ratePct.0) / 100.0 / 12.0)), capPremium: None, minDSCR: JsNum(0.90), maxLTV: JsNum(0.92),
        sweep: false, cleanQs: JsNum(0.0), dscrFail: None, breachMs: None, curedPaid: None, arrearsMs: None, originM: JsNum(month),
        holidayUntilM: None, leaseUpRoom: None, holder: Some(q.lenderName.clone()), holderFirmId: None, cap: None,
    }
}

/// privateCredit.ts acceptPrivateBorrowQuote(s, parcels, id): the firm's bridge takes out the whole stack (senior and
/// mezz, with their prepayment), its cheque funded from its cash, then its partners and its line.
fn accept_private_borrow_quote(s: &mut GameState, p: &JsMap<ParcelRecord>, id: &str) -> Option<Answer> {
    credit::loc_memo_clear();
    let Some(q) = s.privateBorrowQuotes.as_deref().unwrap_or(&[]).iter().find(|x| x.id == id).cloned() else { return no("That quote is no longer open.") };
    if s.month.0 > q.expiresM.0 { return no("That quote has lapsed."); }
    let mut snap = TownSnap::new(s, p);
    let mut dv = DeskViews::new(p);
    let Some(h) = s.holdings.get(&q.bbl).cloned() else { return no("You don't own that.") };
    if lots::resolve_rec(p, s, &mut snap, &q.bbl).is_none() { return no("You don't own that."); }
    if s.facility.as_ref().is_some_and(|f| f.bbls.iter().any(|b| *b == q.bbl)) { return no("This deed is pledged to your facility. Release it first."); }
    let Some(li) = rival_ix(s, &q.lenderId).filter(|&i| s.rivals[i].failedM.is_none()) else { return no("That lender is no longer lending.") };
    let can = { let town = Town::new(s, p); pc::rival_can_lend(s, &town, &s.rivals[li], q.principal.0) };
    if !can { return no(format!("{} lacks the capital to fund this.", s.rivals[li].name)); }
    let principal = q.principal.0;
    let points_fee = round(principal * q.points.0);
    let mezz = h.mezz.as_ref().and_then(|m| m.val());
    let senior_bal = h.loan.val().map_or(0.0, |l| l.balance.0);
    let mezz_bal = mezz.map_or(0.0, |l| l.balance.0);
    let old_bal = senior_bal + mezz_bal;
    let month = s.month.0;
    let penalty = h.loan.val().map_or(0.0, |l| facility::prepay_penalty(l, l.balance.0, month, &s.econ))
        + mezz.map_or(0.0, |l| facility::prepay_penalty(l, l.balance.0, month, &s.econ));
    let fee = points_fee + penalty;
    let need = max(0.0, old_bal + fee - principal);
    if need > 0.0 && credit::fundable_now(s, &mut dv, p, &mut snap, true) < need {
        return no(if penalty > 0.0 { format!("Proceeds don't cover the payoff after {} to break the old paper.", money(penalty)) }
            else if mezz_bal > 0.0 { "Proceeds don't cover the senior and the mezz — you're underwater on this bridge.".to_string() }
            else { "Proceeds don't cover the payoff — you're underwater on this bridge.".to_string() });
    }
    credit::loc_memo_clear();   // the clone
    let net_to_you = principal - points_fee;
    let net_draw = principal - old_bal;
    { let town = Town::new(s, p); paper::fund_cheque(s, &town, li, net_to_you); }
    s.rivals[li].cash = JsNum(s.rivals[li].cash.0 - net_to_you);
    s.cash = JsNum(s.cash.0 + (net_draw - fee));
    credit::cover_cash_shortfall(s, &mut dv, p, &mut snap);
    if fee > 0.0 { fund::log_books_deed(s, "debtSvc", fee, &q.bbl, false); }
    playerloans::log_principal(s, net_draw, &q.bbl);
    let loan = build_private_loan(s, &q);
    {
        let holding = s.holdings.get_mut(&q.bbl).unwrap();
        holding.loan = Nullable::Val(loan);
        holding.lastPrivateBridgeM = Some(JsNum(month));
        if holding.mezz.as_ref().is_some_and(|m| m.val().is_some()) { holding.mezz = Some(Nullable::Null); }
    }
    if let Some(w) = s.workouts.as_mut() { if w.get(&q.bbl).is_some() { w.remove(&q.bbl); } }
    s.privateBorrowQuotes = Some(s.privateBorrowQuotes.take().unwrap_or_default().into_iter().filter(|x| x.id != id).collect());
    news(s, NewsItemKind::Deal, format!("Private loan closed · {} · {} · {} — {}%, {} points, due {}. {}Net to you {} after payoff.",
        q.lenderName, q.address, money(principal), to_fixed(q.ratePct.0, 2), to_fixed(q.points.0 * 100.0, 1), month_label(month + q.termM.0),
        if penalty > 0.0 { format!("Prepayment {}. ", money(penalty)) } else { String::new() }, money(max(0.0, net_to_you - old_bal - penalty))));
    loc::sweep_loc_idle_cash(s, true);
    Some(Answer::msg(format!("Borrowed {} from {}.", money(principal), q.lenderName)))
}
