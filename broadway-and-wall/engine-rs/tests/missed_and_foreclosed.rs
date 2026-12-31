//! MISSED PAYMENTS, DEFAULT INTEREST AND FORECLOSURE, BY ONE RULEBOOK (month/rivaldebt.rs `mark_payments`, month/auction.rs,
//! month/maturities.rs `sold_for_debt` and `shortfall`, month/playerloans.rs `default_interest`): what a firm misses stays
//! owed on the loan and is paid once; one lender's late loan never holds up another's; a building goes for its debt to the
//! best bidder or to its lender, yours and a firm's alike; and a guarantee costs the same however the building goes.
#![cfg(feature = "typed-state")]

use engine_rs::actions::debt;
use engine_rs::month::{auction, firmbills, lots, playerloans, playerworkout, rivaldebt, sale, streetloans, streetmonth::DeskViews, tables as T, with_held, workout};
use engine_rs::state::{types::*, JsMap, JsNum};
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
