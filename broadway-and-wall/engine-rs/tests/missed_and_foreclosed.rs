//! MISSED PAYMENTS, DEFAULT INTEREST AND FORECLOSURE, BY ONE RULEBOOK (month/rivaldebt.rs `mark_payments`, month/auction.rs,
//! month/maturities.rs `sold_for_debt` and `shortfall`, month/playerloans.rs `default_interest`): what a firm misses stays
//! owed on the loan and is paid once; one lender's late loan never holds up another's; a building goes for its debt to the
//! best bidder or to its lender, yours and a firm's alike; and a guarantee costs the same however the building goes.
#![cfg(feature = "typed-state")]

use engine_rs::actions::debt;
use engine_rs::month::{auction, facility, firmbills, ledgerbook, lots, maturities, paper, playerloans, playerworkout, rivaldebt, sale, streetloans, streetmonth::DeskViews, stress, tables as T, with_held, workout};
use engine_rs::state::{types::*, JsMap, JsNum, Nullable};
use serde_json::json;
use std::io::Read;

const DEED: &str = "1002870008";
const BANK: &str = "First Harbor Bank";

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
/// The saved town in its tenth year.
fn town(f: impl FnOnce(&mut GameState)) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| { f(s); Ok(()) }).unwrap();
}
fn row<'a>(s: &'a GameState, b: &str) -> &'a CityLoan { s.cityLoans.as_ref().unwrap().get(b).unwrap() }
fn row_mut<'a>(s: &'a mut GameState, b: &str) -> &'a mut CityLoan { s.cityLoans.as_mut().unwrap().get_mut(b).unwrap() }
/// The bank loans on buildings of firms that are current: (deed, firm).
fn sound(s: &GameState) -> Vec<(String, usize)> {
    s.cityLoans.as_ref().unwrap().0.iter().filter_map(|(b, x)| {
        let i = s.rivals.iter().position(|r| r.id == x.obligorId && r.failedM.is_none() && r.bbls.iter().any(|d| d == b))?;
        (x.klass != "land" && x.heldBy.is_none() && x.arrearsMs.is_none_or(|v| v.0 == 0.0) && x.maturityM.0 > s.month.0 + 24.0 && x.balance.0 > 100_000.0 && !s.listings.iter().any(|l| l.bbl == *b)).then(|| (b.clone(), i))
    }).collect()
}
fn owes(s: &GameState, i: usize) -> f64 { s.rivals[i].debt.0 }

/// A firm short of a payment used to have it taken anyway, below zero, and to be charged again to stop the foreclosure.
#[cfg_attr(test, test)]
fn a_missed_payment_stays_owed_and_is_paid_once() {
    town(|s| {
        // (a firm with another loan due by then would owe default interest on that one too)
        let due_soon = |s: &GameState, i: usize| s.cityLoans.as_ref().unwrap().0.iter().any(|(_, x)| x.obligorId == s.rivals[i].id && x.maturityM.0 <= s.month.0 + 3.0);
        let (b, i) = sound(s).into_iter().find(|x| !due_soon(s, x.1)).unwrap();
        rivaldebt::sync_debt(s, i);
        let (bal, debt, m) = (row(s, &b).balance.0, owes(s, i), s.month.0);
        let by = firmbills::monthly_service(s, &s.rivals[i]).2;
        let due = by.iter().find(|x| x.0 == b).unwrap().1;
        // this building earns nothing, the firm's others cover themselves
        let noi = |x: &str| if x == b { 0.0 } else { 1e9 };
        let (mut owed, mut interest) = (0.0, 0.0);
        for k in 1..=3 {
            s.month = JsNum(m + k as f64);
            // the payment and 100,000 of other bills it could not pay
            let was = -due.round() - 100_000.0;
            s.rivals[i].cash = JsNum(was);
            let on = row(s, &b).balance.0;
            rivaldebt::mark_payments(s, i, -was, &by, &noi, &|_| false);
            assert_eq!(s.rivals[i].cash.0, -100_000.0, "month {k}: the payment it did not make is still gone from its account");
            owed += due.round();
            if k == 3 { interest = playerloans::default_interest(on); }
        }
        let x = row(s, &b);
        assert_eq!((x.arrearsMs.unwrap().0, x.pastDue.unwrap().0), (3.0, owed + interest));
        assert!(interest > 0.0 && (x.balance.0 - bal - owed - interest).abs() < 1.0 && (owes(s, i) - debt - owed - interest).abs() < 2.0, "{} owed on a loan of {bal}", x.balance.0);
        // the money comes: all of it is paid, once
        s.rivals[i].cash = JsNum(1e9);
        rivaldebt::mark_payments(s, i, 0.0, &by, &noi, &|_| false);
        assert!((1e9 - s.rivals[i].cash.0 - owed - interest).abs() < 1.0);
        let x = row(s, &b);
        assert!(x.pastDue.is_none() && x.arrearsMs.unwrap().0 == 0.0 && (x.balance.0 - bal).abs() < 1.0);
    });
}

/// One late loan on a lot, or one under $600,000, stopped every lender in town; and stopping a sale cost 8% of the loan.
#[cfg_attr(test, test)]
fn each_lender_acts_on_its_own_late_loans() {
    town(|s| {
        s.bankFcls = None;
        let mut picked: Vec<(String, usize)> = Vec::new();
        for (b, i) in sound(s) { if picked.iter().all(|x| x.1 != i && row(s, &x.0).lender != row(s, &b).lender) { picked.push((b, i)); } }
        assert!(picked.len() >= 2, "one lender in town");
        let m = s.month;
        for (b, i) in &picked {
            s.rivals[*i].cash = JsNum(0.0);
            let x = row_mut(s, b);
            // worth far more than it owes, and changed too lately to be changed again: its lender files
            (x.balance, x.pastDue, x.arrearsMs, x.modM) = (JsNum(150_000.0), Some(JsNum(4_000.0)), Some(JsNum(5.0)), Some(m));
        }
        // a lot of each of those lenders is further behind still
        let lots_of: Vec<String> = s.cityLoans.as_ref().unwrap().0.iter().filter(|(b, x)| x.klass == "land" && x.heldBy.is_none() && s.rivals.iter().any(|r| r.id == x.obligorId && r.failedM.is_none() && r.bbls.contains(b))).map(|x| x.0.clone()).collect();
        assert!(!lots_of.is_empty(), "no loan on a lot");
        let lenders: Vec<String> = picked.iter().map(|x| row(s, &x.0).lender.clone()).collect();
        for (b, who) in lots_of.iter().zip(&lenders) { let x = row_mut(s, b); (x.lender, x.arrearsMs, x.pastDue) = (who.clone(), Some(JsNum(9.0)), Some(JsNum(9_000.0))); }
        lots::with_parcels(|p| auction::tick_bank_foreclosures(s, p));
        let filed: Vec<String> = s.bankFcls.iter().flatten().map(|f| f.bbl.clone()).collect();
        for (b, _) in &picked { assert!(filed.contains(b), "{} did not file on {b}: {filed:?}", row(s, b).lender); }
        // what was missed stops it, and no more
        let (b, i) = picked[0].clone();
        s.rivals[i].cash = JsNum(1e6);
        lots::with_parcels(|p| auction::tick_bank_foreclosures(s, p));
        assert_eq!((s.rivals[i].cash.0, row(s, &b).balance.0), (996_000.0, 146_000.0));
        assert!(row(s, &b).pastDue.is_none() && !s.bankFcls.iter().flatten().any(|f| f.bbl == b), "paid, and the sale still stands");
    });
}

/// A firm's building at foreclosure: a bidder pays for one worth more than its debt, and its lender takes one worth less for
/// what it is worth. The firm owes the rest where it guaranteed the loan, and its lender writes it off where it did not.
#[cfg_attr(test, test)]
fn a_firms_building_goes_to_the_best_bid_or_its_lender() {
    town(|s| {
        let (mut bought, mut kept) = (0, 0);
        for (b, i) in sound(s).into_iter().take(12) {
            for (times, product) in [(0.2, "harbor"), (3.0, "harbor"), (3.0, "conduit")] {
                let mut t = s.clone();
                let (m, id, name) = (t.month.0, t.rivals[i].id.clone(), t.rivals[i].name.clone());
                let owed = (row(&t, &b).origValue.0 * times).round();
                { let x = row_mut(&mut t, &b); (x.balance, x.product, x.share) = (JsNum(owed), Some(product.into()), None); }
                (t.rivals[i].cash, t.rivals[i].lineBal) = (JsNum(1e9), Some(JsNum(0.0)));
                let who = row(&t, &b).lender.clone();
                t.bankFcls = Some(vec![BankForeclosure { bbl: b.clone(), lender: who.clone(), firmId: id.clone(), firm: name, debt: JsNum(owed), noticedM: JsNum(m - 9.0), saleM: JsNum(m - 1.0) }]);
                let lost = |s: &GameState| s.lenders.as_ref().unwrap().iter().find(|l| l.name == who).map_or(0.0, |l| l.chargeOffsTotal.0);
                let before = lost(&t);
                lots::with_parcels(|p| auction::settle_foreclosures(&mut t, p));
                assert!(!t.rivals[i].bbls.contains(&b) && t.cityLoans.as_ref().unwrap().get(&b).is_none_or(|x| x.obligorId != id), "{b} was not sold");
                let (paid, lost) = (1e9 - t.rivals[i].cash.0, lost(&t) - before);
                match t.listings.iter().find(|l| l.bbl == b) {
                    None => {
                        bought += 1;
                        assert!(t.rivals.iter().any(|r| r.id != id && r.bbls.contains(&b)), "nobody has {b}");
                        if times < 1.0 { assert!(paid <= 0.0 && lost == 0.0, "sold over its debt, and {paid} was charged and {lost} lost"); }
                    }
                    Some(l) => {
                        kept += 1;
                        let mark = l.mark.unwrap().0;
                        let bid = mark.min(owed).round();
                        let short = (owed + bid - sale::auction_net(bid, &t) - mark).round().max(0.0);
                        assert_eq!(l.ask.0, streetloans::reo_ask(mark));
                        let x = l.reoSurplus.as_ref().unwrap();
                        assert_eq!(x.owner, format!("firm:{id}"));
                        if product == "harbor" {
                            assert!((paid - short).abs() <= 2.0 && lost == 0.0, "{paid} paid on a guarantee of {short}, {lost} lost");
                            // (what it paid is not collected again when the building is resold)
                            assert!((x.claim.0 - (owed + bid - sale::auction_net(bid, &t) - short)).abs() <= 2.0, "a claim of {} on {mark}", x.claim.0);
                        } else { assert!(paid == 0.0 && lost > 0.0, "{paid} paid on a loan nobody guaranteed"); }
                    }
                }
            }
        }
        assert!(bought > 0 && kept > 0, "{bought} bought, {kept} kept: too few to test anything");
    });
}

fn mine(s: &mut GameState, times: f64, signed: bool) -> f64 {
    let m = s.month.0;
    let h = s.holdings.get_mut(DEED).unwrap();
    h.mezz = None;
    // the January appraisal, kept
    (h.yrApprV, h.yrApprY) = (Some(JsNum(4e6)), Some(JsNum((m / 12.0).floor())));
    let l = h.loan.val_mut().unwrap();
    (l.balance, l.principal, l.recourse, l.holder, l.holderFirmId) = (JsNum(4e6 * times), JsNum(4e6 * times), Some(signed), Some(BANK.into()), None);
    s.cash = JsNum(5e7);
    s.loc.balance = JsNum(0.0);
    s.workouts.get_or_insert_with(JsMap::new).set(DEED, serde_json::from_value(json!({ "bbl": DEED, "lender": BANK, "startM": m - 9.0, "stage": "foreclosure",
        "cause": "arrears", "cure": 1, "decideM": m - 1.0, "saleM": m - 1.0, "asks": 0, "missedMs": 9 })).unwrap());
    4e6 * times
}

/// The guarantee was let go for nothing by handing the building back, and a sale by a weak lender billed up to 35% of the
/// debt on a building worth more than it owed, then collected it again when the building was resold.
#[cfg_attr(test, test)]
fn a_guarantee_costs_the_same_however_the_building_goes() {
    for (times, signed) in [(1.5, true), (1.5, false), (0.5, true)] {
        let mut out: Vec<(f64, f64)> = Vec::new();
        for back in [true, false] {
            town(|s| {
                let owed = mine(s, times, signed);
                let l = s.lenders.as_mut().unwrap().iter_mut().find(|l| l.name == BANK).unwrap();
                l.capital = JsNum(l.book.0 * 0.03);   // short of capital: no reason to bill anybody more
                let read = debt::run("workoutMood", &mut s.clone(), &[json!(BANK), json!(DEED)]).unwrap().ret.unwrap();
                let (taxes, said) = (s.taxesPaid.0, read["handBackOwed"].as_f64().unwrap());
                if back { debt::run("deedInLieu", s, &[json!(DEED)]).unwrap(); } else { lots::with_parcels(|p| auction::settle_foreclosures(s, p)); }
                assert!(s.holdings.get(DEED).is_none());
                let paid = 5e7 - s.cash.0 - (s.taxesPaid.0 - taxes);
                if let Some(l) = s.listings.iter().find(|l| l.bbl == DEED) {
                    let cost = 4e6f64.min(owed) - sale::auction_net(4e6f64.min(owed), s);
                    let short = (owed + cost - 4e6).max(0.0);
                    if signed { assert!((paid - said).abs() < 5e3 && (said - short).abs() <= 2.0, "{paid} paid, {said} printed, {short} short"); }
                    else { assert_eq!((said, paid.abs() < 5e3), (0.0, true)); }
                    // on resale the lender collects what it is still out, and never what you paid it
                    let claim = l.reoSurplus.as_ref().unwrap().claim.0;
                    assert!((claim - (owed + cost - if signed { short } else { 0.0 })).abs() <= 2.0, "a claim of {claim}");
                } else { assert!(!back && times < 1.0 && paid < 0.0, "a bidder took a building worth less than its debt, or left you nothing: {paid}"); }
                out.push((paid, s.month.0));
            });
        }
        if times > 1.0 { assert!((out[0].0 - out[1].0).abs() <= 2.0, "handed back {:.0}, sold {:.0}", out[0].0, out[1].0); }
    }
}

/// 2 points, 15% of the payment and 1% of the balance were three prices for one thing.
#[cfg_attr(test, test)]
fn default_interest_is_one_number() {
    assert_eq!(playerloans::default_interest(1.2e6), 4_000.0);
    town(|s| {
        let owed = mine(s, 0.5, true);
        let m = s.month.0;
        { let w = s.workouts.as_mut().unwrap().get_mut(DEED).unwrap(); (w.stage, w.decideM, w.saleM) = (WorkoutStage::Notice, JsNum(m + 5.0), None); }
        s.noAutoCure = Some(true);
        let monthly = debt::run("workoutHead", &mut s.clone(), &[json!(DEED)]).unwrap().ret.unwrap()["monthly"].as_f64().unwrap();
        let pmt = s.holdings.get(DEED).unwrap().loan.val().unwrap().monthlyPmt.0;
        assert!((monthly - pmt - playerloans::default_interest(owed)).abs() <= 1.0);
        lots::with_parcels(|p| playerworkout::tick_workouts(s, &mut DeskViews::new(p), p, &mut lots::TownSnap::new(s, p)));
        assert_eq!(s.workouts.as_ref().unwrap().get(DEED).unwrap().accrued.unwrap().0, playerloans::default_interest(owed));
        // past its date it is cleared by what is owed, with no point on top
        assert_eq!(playerloans::balloon_cure(owed, Some(JsNum(7.0))), owed + 7.0);
    });
}

/// The portfolio loan started it a month after every other loan does.
#[cfg_attr(test, test)]
fn a_portfolio_loan_pays_it_from_the_third_missed_month_too() {
    town(|s| {
        let m = s.month.0;
        (s.workouts, s.fund, s.syndications) = (None, None, None);
        s.holdings.get_mut(DEED).unwrap().loan = Nullable::Null;
        s.facility = Some(serde_json::from_value(json!({ "bbls": [DEED], "balance": 1_000_000, "drawn": 1_000_000, "ratePct": 7, "lender": BANK, "productId": "x", "originM": m - 60.0, "maturityM": m + 60.0,
            "ioUntilM": m - 60.0, "amortYears": 25, "monthlyPmt": 8_000, "minDSCR": 0, "maxLTV": 9, "recourse": false })).unwrap());
        let mut missed = 0.0;
        for k in 1..=3 {
            (s.month, s.cash, s.loc.balance) = (JsNum(m + k as f64), JsNum(-5e6), JsNum(1e9));
            lots::with_parcels(|p| facility::tick_facility(s, &mut DeskViews::new(p), p, &mut lots::TownSnap::new(s, p)));
            let f = s.facility.as_ref().unwrap();
            // (the payment missed is a little under the next one, which is worked out with it on the loan)
            let (month, pmt) = (f.pastDue.unwrap().0 - missed, f.monthlyPmt.0);
            let more = if k == 3 { playerloans::default_interest(f.balance.0) } else { 0.0 };
            assert!((month - more - pmt).abs() < 0.02 * pmt, "month {k}: {month} more is owed on a payment of {pmt}");
            missed += month;
        }
    });
}

/// What a firm missed is in the balance its loan is sold for: it paid it to nobody on top, to a bank that had sold the loan.
#[cfg_attr(test, test)]
fn what_was_missed_goes_with_a_loan_that_is_sold() {
    town(|s| {
        let (b, i) = sound(s)[0].clone();
        { let x = row_mut(s, &b); (x.pastDue, x.arrearsMs) = (Some(JsNum(40_000.0)), Some(JsNum(4.0))); }
        rivaldebt::sync_debt(s, i);
        let bal = row(s, &b).balance.0;
        paper::hold_paper(s, &b, Some("player"), bal);
        assert_eq!(rivaldebt::past_due(s, &s.rivals[i].id), 0.0);
        s.rivals[i].cash = JsNum(1e6);
        let by = firmbills::monthly_service(s, &s.rivals[i]).2;
        rivaldebt::mark_payments(s, i, 0.0, &by, &|_| 1e9, &|_| false);
        assert_eq!((s.rivals[i].cash.0, row(s, &b).balance.0), (1e6, bal));
    });
}

fn lost(s: &GameState, who: &str) -> f64 { s.lenders.as_ref().unwrap().iter().find(|l| l.name == who).map_or(0.0, |l| l.chargeOffsTotal.0) }
fn settled(s: &GameState) -> (f64, f64) { s.creditBook.as_ref().map_or((0.0, 0.0), |b| (b.resolved.0, b.loss.0)) }
fn in_default(s: &mut GameState, b: &str) { let x = row_mut(s, b); (x.dflt, x.arrearsMs, x.share) = (Some(true), Some(JsNum(6.0)), None); }

/// A default sold at 60 cents was put down as cured the month after, and its bank lost nothing by the sale.
#[cfg_attr(test, test)]
fn a_default_sold_is_settled_at_what_its_bank_lost() {
    town(|s| {
        let (b, i) = sound(s)[0].clone();
        in_default(s, &b);
        let (bal, who) = (row(s, &b).balance.0, row(s, &b).lender.clone());
        let (was, out) = (settled(s), lost(s, &who));
        // (an offer still open is for what is owed today)
        let m = s.month.0;
        s.noteOffers = Some(vec![serde_json::from_value(json!({ "id": "NO1", "bbl": b, "address": "", "lender": who, "obligorId": s.rivals[i].id, "obligor": "", "face": bal - 5e4, "ratePct": 6, "maturityM": m + 40.0,
            "perf": "nonperforming", "askPct": 0.6, "cure": 0.5, "offeredM": m - 2.0, "expiresM": m + 2.0, "why": "" })).unwrap()]);
        paper::pull_dead_offers(s);
        assert_eq!(s.noteOffers.as_ref().unwrap()[0].face.0, bal);
        paper::hold_paper(s, &b, Some("player"), (bal * 0.6).round());
        let short = (bal - (bal * 0.6).round()).round();
        assert_eq!((lost(s, &who) - out, settled(s).0 - was.0, settled(s).1 - was.1), (short, 1.0, short));
        // and nothing is cured afterwards
        s.rivals[i].cash = JsNum(1e9);
        let by = firmbills::monthly_service(s, &s.rivals[i]).2;
        rivaldebt::mark_payments(s, i, 0.0, &by, &|_| 1e9, &|_| false);
        assert_eq!(settled(s).0 - was.0, 1.0);
    });
}

/// A firm went on paying interest on a loan whose buyer had it in default, to nobody.
#[cfg_attr(test, test)]
fn nothing_is_taken_for_a_loan_its_buyer_has_in_default() {
    town(|s| {
        let (b, i) = sound(s)[0].clone();
        let pays = |s: &GameState| firmbills::monthly_service(s, &s.rivals[i]).2.iter().filter(|x| x.0 == b).fold(0.0, |a, x| a + x.1);
        let bal = row(s, &b).balance.0;
        paper::hold_paper(s, &b, Some("somebody"), bal);
        assert!(pays(s) > 0.0, "a loan sold while it pays goes on paying");
        let m = s.month.0;
        s.rivalNotes = Some(vec![serde_json::from_value(json!({ "bbl": b, "firmId": "somebody", "firm": "", "takeM": m + 9.0, "face": bal })).unwrap()]);
        assert_eq!(pays(s), 0.0);
        engine_rs::month::rivalbook::amortize_rows(s, i);
        assert_eq!(row(s, &b).balance.0, bal);
    });
}

/// A loan a bank had sold came back to it the month after, with its loss taken and its buyer paid nothing.
#[cfg_attr(test, test)]
fn a_loan_a_bank_has_sold_stays_sold() {
    let month = |s: &mut GameState| lots::with_parcels(|p| ledgerbook::tick_ledger(s, p, &mut lots::TownSnap::new(s, p)));
    for by in [None, Some("a firm long gone")] { town(|s| {
        let (b, _) = sound(s)[0].clone();
        row_mut(s, &b).share = None;
        let (bal, who) = (row(s, &b).balance.0, row(s, &b).lender.clone());
        let out = lost(s, &who);
        paper::hold_paper(s, &b, by, (bal * 0.9).round());
        month(s);
        month(s);
        let x = row(s, &b);
        assert_eq!((&x.lender, x.balance.0, x.heldBy.as_deref(), rivaldebt::kept(x.balance.0, x.share)), (&who, bal, None, 0.0));
        assert_eq!(lost(s, &who) - out, (bal - (bal * 0.9).round()).round());
    }); }
}

/// A building sold while another firm had the loan on it: its bank was charged a second time and the loan's buyer paid nothing,
/// and it was then read as having the next owner's loan, on which nothing was paid.
#[cfg_attr(test, test)]
fn a_building_sold_pays_whoever_holds_its_loan() {
    town(|s| {
        let all = sound(s);
        let (b, i) = all[0].clone();
        let n = all.iter().find(|x| x.1 != i).unwrap().1;
        in_default(s, &b);
        let (bal, who, m) = (row(s, &b).balance.0, row(s, &b).lender.clone(), s.month.0);
        let by = s.rivals[n].id.clone();
        paper::hold_paper(s, &b, Some(&by), (bal * 0.6).round());
        s.rivalNotes = Some(vec![serde_json::from_value(json!({ "bbl": b, "firmId": by, "firm": "", "takeM": m + 9.0, "face": bal })).unwrap()]);
        let (was, out, had) = (settled(s), lost(s, &who), s.rivals[n].cash.0);
        let price = (bal * 0.7).round();
        rivaldebt::settle_sale(s, i, &b, price, 0.0);
        assert_eq!((settled(s), lost(s, &who), s.rivals[n].cash.0 - had, s.rivalNotes.as_ref().unwrap().len()), (was, out, price, 0));
    });
}

/// A firm that failed had a loan its bank had sold charged to every bank in town.
#[cfg_attr(test, test)]
fn a_failed_firms_sold_loan_costs_no_bank() {
    town(|s| {
        let (b, i) = sound(s)[0].clone();
        let (bal, id) = (row(s, &b).balance.0, s.rivals[i].id.clone());
        paper::hold_paper(s, &b, Some("somebody"), bal);
        // (the loan is all it owes)
        s.cityLoans.as_mut().unwrap().0.iter_mut().for_each(|(k, x)| if x.obligorId == id && *k != b { x.obligorId = "somebody else".into(); });
        for j in s.cityJobs.iter_mut().flatten() { if j.firmId.as_deref() == Some(&id) { j.debt = Some(JsNum(0.0)); } }
        (s.rivals[i].lineBal, s.rivals[i].cash, s.rivals[i].bbls) = (None, JsNum(0.0), Default::default());
        rivaldebt::sync_debt(s, i);
        assert_eq!(owes(s, i), bal.round());
        let out = |s: &GameState| s.lenders.as_ref().unwrap().iter().fold(0.0, |a, l| a + l.chargeOffsTotal.0);
        let was = out(s);
        lots::with_parcels(|p| { let town = maturities::Town::new(s, p); stress::charge_sponsor_failure(s, &town, i) });
        assert_eq!(out(s), was);
    });
}

/// A firm that guaranteed a loan and sold the building for less paid nothing, and its bank wrote the rest off. It owes it, as
/// it does on a building handed back or foreclosed on. A deed that moves for no price is no sale.
#[cfg_attr(test, test)]
fn a_short_sale_costs_a_firm_what_it_guaranteed() {
    town(|s| {
        let (b, i) = sound(s)[0].clone();
        s.rivals[i].cash = JsNum(1e9);
        for (product, price, signed) in [("harbor", 0.7, true), ("conduit", 0.7, false), ("harbor", 0.0, false)] {
            let mut t = s.clone();
            in_default(&mut t, &b);
            row_mut(&mut t, &b).product = Some(product.into());
            let (bal, who) = (row(&t, &b).balance.0, row(&t, &b).lender.clone());
            let price = (bal * price).round();
            let (was, out) = (settled(&t), lost(&t, &who));
            rivaldebt::settle_sale(&mut t, i, &b, price, 0.0);
            let (paid, off) = (1e9 - t.rivals[i].cash.0, lost(&t, &who) - out);
            let short = bal - price;
            assert_eq!((paid, off), if signed { (short, 0.0) } else { (0.0, short.round()) }, "{product} sold for {price} on {bal}");
            assert_eq!((settled(&t).0 - was.0, settled(&t).1 - was.1), (1.0, off));
        }
        // what the sale itself costs is not taken for the shortfall: that goes on its line
        in_default(s, &b);
        let (bal, keep) = (3e6, 200_000.0);
        (row_mut(s, &b).product, row_mut(s, &b).balance) = (Some("harbor".into()), JsNum(bal));
        (s.rivals[i].cash, s.rivals[i].lineBal) = (JsNum(500_000.0), None);
        rivaldebt::settle_sale(s, i, &b, 0.5 * bal, keep);
        assert_eq!((s.rivals[i].cash.0, s.rivals[i].lineBal.unwrap().0), (keep, 0.5 * bal - 300_000.0));
    });
}

/// A default file that closed after a year of payments, or on a cure of its failed tests, took the interest it had run up with it.
#[cfg_attr(test, test)]
fn interest_nobody_paid_stays_owed_when_the_file_closes() {
    let open = |s: &mut GameState, cause, stage| {
        mine(s, 0.5, true);
        s.noAutoCure = Some(true);
        let m = s.month.0;
        let l = s.holdings.get_mut(DEED).unwrap().loan.val_mut().unwrap();
        (l.arrearsMs, l.pastDue, l.maturityM) = (Some(JsNum(0.0)), None, JsNum(m + 60.0));
        let w = s.workouts.as_mut().unwrap().get_mut(DEED).unwrap();
        (w.cause, w.stage, w.decideM, w.saleM, w.accrued) = (cause, stage, JsNum(m + 5.0), None, Some(JsNum(50_000.0)));
    };
    let bal = |s: &GameState| s.holdings.get(DEED).unwrap().loan.val().unwrap().balance.0;
    town(|s| {
        open(s, WorkoutCause::Arrears, WorkoutStage::Notice);
        { let w = s.workouts.as_mut().unwrap().get_mut(DEED).unwrap(); (w.servicing, w.servicedMs) = (Some(true), Some(JsNum(11.0))); }
        let was = bal(s);
        lots::with_parcels(|p| playerworkout::tick_workouts(s, &mut DeskViews::new(p), p, &mut lots::TownSnap::new(s, p)));
        assert!(s.workouts.as_ref().unwrap().get(DEED).is_none(), "a year of payments and the file is open");
        assert_eq!(bal(s), was + 50_000.0);
    });
    town(|s| {
        open(s, WorkoutCause::Covenant, WorkoutStage::Notice);
        // a failed test alone costs the payment and no more
        let monthly = debt::run("workoutHead", &mut s.clone(), &[json!(DEED)]).unwrap().ret.unwrap()["monthly"].as_f64().unwrap();
        let l = s.holdings.get_mut(DEED).unwrap().loan.val_mut().unwrap();
        assert!((monthly - l.monthlyPmt.0).abs() <= 1.0, "{monthly} a month on a payment of {}", l.monthlyPmt.0);
        // its cure takes the interest and the paydown, and only the paydown comes off the loan
        (l.maxLTV, l.minDSCR, l.sweep) = (JsNum(0.4), JsNum(0.0), true);
        l.originM = JsNum(l.originM.0 - 120.0);
        let was = bal(s);
        let cash = s.cash.0;
        debt::run("cureWorkout", s, &[json!(DEED)]).unwrap();
        assert!(s.workouts.as_ref().unwrap().get(DEED).is_none());
        assert!((cash - s.cash.0 - (was - bal(s)) - 50_000.0).abs() <= 2.0 && bal(s) < was, "{} paid, {} off the loan", cash - s.cash.0, was - bal(s));
    });
}

/// A private owner weighs more debt at renewal as a firm does: the building's growth counts, not its yield alone.
#[cfg_attr(test, test)]
fn an_owner_counts_growth_as_a_firm_does() {
    town(|s| {
        let y = 0.055;
        let rec = lots::with_parcels(|p| lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), DEED)).unwrap();
        let g = workout::owners_growth(s, &rec, y);
        assert!(g > 0.0 && g < 0.1, "{g}");
        assert!(!workout::debt_pays(y, 0.0, 6.0, 1e6, 10.0, 1e4) && workout::debt_pays(y, g, 6.0, 1e6, 10.0, 1e4), "a building growing {g} a year at a yield of {y} takes no loan at 6%");
        assert!(T::DEFAULT_DPD_M == 3.0);
    });
}
