//! ONE LENDING RULEBOOK FOR BUILDING, THE CREDIT LINE, THE SECOND LOAN AND THE COMPANY BOUGHT WITH ITS DEBT: a loan is priced
//! on whoever borrows it, on the rate it floats over, and by losses weighed for how few the town's loans are; a bank keeps
//! what its limit on one borrower allows and sells the rest; the line has that limit too; a second loan needs the income to
//! carry both; and whoever buys a firm pays its loans off on their terms.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::{credit, devdesk, firmbills, heldviews, lenders, loc, lots, playerloans, pricing, quote, rivaldebt, streetmonth::DeskViews, with_held};
use engine_rs::state::{types::{CityLoanStatus, CreditRecord, GameState}, JsMap, JsNum};
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn touch() { heldviews::new_hold(); actions::drop_copy(); }
fn ask(name: &str, a: Value) -> Value {
    let t = actions::call_held(name, &a.to_string(), true).unwrap();
    serde_json::from_str(t.split('\u{1}').nth(1).unwrap()).unwrap()
}
fn act(name: &str, a: Value) -> Result<(), String> {
    let t = actions::act_held(name, &a.to_string()).unwrap();
    let h: Value = serde_json::from_str(t.split('\u{1}').next().unwrap()).unwrap();
    h["err"].as_str().map_or(Ok(()), |e| Err(e.to_string()))
}
fn f(v: &Value, k: &str) -> f64 { v[k].as_f64().unwrap_or(f64::NAN) }
fn town() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    touch();
}
fn offices() -> JsMap<JsNum> { let mut m = JsMap::new(); m.set("office", JsNum(1.0)); m }
/// One of the town's listed buildings, bought on `desk`'s loan.
fn buy(desk: &str) -> String {
    look(|s| { s.cash = JsNum(9e7); s.sponsor.events.clear(); s.facility = None; });
    touch();
    let l: Vec<(String, f64)> = look(|s| s.listings.iter().filter(|l| l.roll.as_ref().is_some_and(|r| !r.is_empty())).map(|l| (l.bbl.clone(), l.ask.0)).collect());
    for (b, px) in l {
        if desk != "cash" && !(f(&ask("buyQuote", json!([b, px, desk, 1])), "principal") > 0.0) { continue; }
        if act("executePurchase", json!([b, px, desk, true, 1])).is_ok() { return b; }
    }
    panic!("nothing bought on {desk}");
}

/// Every competitor's construction loan was priced on YOUR record.
#[cfg_attr(test, test)]
fn a_firms_construction_loan_is_priced_on_its_own_record() {
    town();
    look(|s| {
        let i = s.rivals.iter().position(|r| r.failedM.is_none() && !r.bbls.is_empty()).unwrap();
        let id = s.rivals[i].id.clone();
        let rates = |s: &GameState, by: &str| devdesk::construction_quotes(s, &devdesk::asker(s, Some(by)), &offices(), 5e6).iter().map(|q| q.rate_pct).collect::<Vec<_>>();
        let rec = |d: f64| Some(CreditRecord { loans: JsNum(20.0), defaults: JsNum(d) });
        (s.creditRec, s.rivals[i].creditRec) = (rec(0.0), rec(0.0));
        let (firm, you) = (rates(s, &id), rates(s, devdesk::YOU));
        assert_eq!(firm, you, "one record, two prices");
        s.creditRec = rec(10.0);
        assert_eq!(rates(s, &id), firm, "your record moved a competitor's rate");
        assert!(rates(s, devdesk::YOU).iter().zip(&you).all(|(a, b)| a > b), "and not yours");
        s.rivals[i].creditRec = rec(10.0);
        assert!(rates(s, &id).iter().zip(&firm).all(|(a, b)| a > b), "its own record does not move it");
    });
}

/// One job gone bad took every construction loan in town from 10% to 18%: a handful of loans read as if they were the nation's.
#[cfg_attr(test, test)]
fn a_few_loans_do_not_speak_for_all() {
    town();
    look(|s| {
        for l in s.lenders.as_mut().unwrap().iter_mut() { (l.lossYr, l.balYr) = (None, None); }
        let l = &mut s.lenders.as_mut().unwrap()[0];
        let book = |c: f64, i: f64| { let mut m = JsMap::new(); m.set("construction", JsNum(c)); m.set("income", JsNum(i)); Some(m) };
        (l.lossYr, l.balYr) = (book(1e6, 0.0), book(5e6, 495e6));
        let few = pricing::written_off_yr(s, "construction");
        // (20% of $5M lost, 1% of all the loans in town: 6% of the way to 20%, off a long run under 2%)
        assert!(few > 0.5 && few < 4.0, "$1M lost on $5M of $500M reads {few:.1}%");
        let l = &mut s.lenders.as_mut().unwrap()[0];
        (l.lossYr, l.balYr) = (book(1e8, 0.0), book(5e8, 0.0));
        let many = pricing::written_off_yr(s, "construction");
        assert!(many > 10.0, "a year when a town full of them loses 20% reads {many:.1}%");
    });
}

/// A construction loan floats over the short rate while it builds, and is over the ten-year once the building opens.
#[cfg_attr(test, test)]
fn a_building_loan_follows_the_short_rate() {
    town();
    look(|s| {
        let q = |s: &GameState| devdesk::construction_quotes(s, &devdesk::asker(s, None), &offices(), 5e6);
        let was = q(s);
        s.econ.indexRate.0 += 2.0;
        assert!(q(s).iter().zip(&was).all(|(a, b)| a.rate_pct == b.rate_pct), "the ten-year moved a loan on a building going up");
        let short = pricing::short_index_of(&s.econ);
        s.econ.shortIndex = Some(JsNum(short + 2.0));
        for (a, b) in q(s).iter().zip(&was) { assert!((a.rate_pct - b.rate_pct - 2.0).abs() < 0.011, "{}: {} and then {}", a.lender, b.rate_pct, a.rate_pct); }
        // the lender's own price for a building that stands, and not one number for all of them
        let open: Vec<f64> = was.iter().map(|q| q.open_spread).collect();
        assert!(open.iter().any(|x| (x - open[0]).abs() > 0.01), "every lender the same once it opens: {open:?}");
    });
}

/// A builder that names no lender takes the one its money costs least with, what a lender leaves it short of counted too.
#[cfg_attr(test, test)]
fn a_builder_takes_the_cheapest_quote() {
    town();
    look(|s| {
        let qs = devdesk::construction_quotes(s, &devdesk::asker(s, None), &offices(), 5e6);
        let b = qs[devdesk::best(s, &qs, None)].clone();
        let list = |qs: &[devdesk::Quote]| qs.iter().map(|q| format!("{} {:.2}% on {:.0}%", q.lender, q.all_in(), 100.0 * q.ltc_max)).collect::<Vec<_>>().join(", ");
        assert!(b.open && qs.iter().filter(|q| q.open && q.ltc_max >= b.ltc_max).all(|q| q.all_in() >= b.all_in()), "{} is taken of {}", b.lender, list(&qs));
        // asked for a loan they all write, the cheapest writes it
        let c = &qs[devdesk::best(s, &qs, Some(0.3))];
        assert!(qs.iter().filter(|q| q.open && q.ltc_max >= 0.3).all(|q| q.all_in() >= c.all_in()), "{} is taken for a small loan of {}", c.lender, list(&qs));
        // the same bank, lending half of what it did
        let mut less = qs.clone();
        for q in less.iter_mut().filter(|q| q.lender == b.lender) { q.ltc_max /= 2.0; }
        assert_ne!(less[devdesk::best(s, &less, None)].lender, b.lender, "it is taken of {}", list(&less));
    });
}

/// A local bank writes a loan over its limit on one borrower, keeps what the limit allows, and sells the rest: whoever borrows.
#[cfg_attr(test, test)]
fn a_bank_keeps_what_its_limit_allows() {
    town();
    let start = look(|s| s.clone());
    let (firm, owner) = look(|s| (s.rivals.iter().find(|r| r.failedM.is_none()).unwrap().id.clone(), s.streetLoans.as_ref().unwrap().0.iter().next().unwrap().1.holderId.clone()));
    for who in [rivaldebt::Borrower::You, rivaldebt::Borrower::Firm(&firm), rivaldebt::Borrower::Owner(&owner)] {
        look(|s| {
            *s = start.clone();
            // (a bank with room: nothing lent, and capital to spare)
            let l = s.lenders.as_mut().unwrap().iter_mut().find(|l| l.name == "First Harbor Bank").unwrap();
            l.book = JsNum(0.0);
            let l = s.lenders.as_ref().unwrap().iter().find(|l| l.name == "First Harbor Bank").unwrap();
            let limit = rivaldebt::name_limit(s, l);
            assert!(limit.is_finite());
            let small = rivaldebt::lead(s, "First Harbor Bank", who, "no such lot", 100_000.0, 0.0);
            let big = rivaldebt::lead(s, "First Harbor Bank", who, "no such lot", 4.0 * limit, 0.0);
            let keeps = rivaldebt::kept(4.0 * limit, big);
            assert!(big.is_some() && keeps <= limit + 1.0, "keeps {keeps:.0} of a loan of four times its limit of {limit:.0}");
            assert!(rivaldebt::kept(100_000.0, small) >= rivaldebt::kept(1.0, big) * 100_000.0);
            // a lender with a parent behind it asks the parent
            assert_eq!(rivaldebt::lead(s, "Pelican Life Insurance", who, "no such lot", 4.0 * limit, 0.0), None);
        });
    }
}

/// A bank short of capital sells the new loan, and no more of the old ones than the part it keeps of it needs.
#[cfg_attr(test, test)]
fn a_bank_short_of_capital_keeps_its_old_loans() {
    town();
    look(|s| {
        let bank = "First Harbor Bank";
        let firm = s.cityLoans.as_ref().unwrap().0.iter().next().unwrap().1.obligorId.clone();
        for j in s.cityJobs.iter_mut().flatten() { if j.firmId.as_deref() == Some(&firm) { j.lender = None; } }
        for r in s.rivals.iter_mut().filter(|r| r.id == firm) { r.lineBal = None; }
        let limit = rivaldebt::name_limit(s, s.lenders.as_ref().unwrap().iter().find(|l| l.name == bank).unwrap());
        let mut old = None;
        for (_, x) in s.cityLoans.as_mut().unwrap().0.iter_mut().filter(|(_, x)| x.obligorId == firm) {
            (x.lender, x.heldBy, x.share) = ("Pelican Life Insurance".into(), None, None);
            if old.is_none() { (x.lender, x.balance, x.status) = (bank.into(), JsNum(0.8 * limit), CityLoanStatus::Current); old = Some(x.bbl.clone()); }
        }
        let l = s.lenders.as_mut().unwrap().iter_mut().find(|l| l.name == bank).unwrap();
        (l.promised, l.book) = (None, JsNum(l.capital.0 / rivaldebt::target_capital(bank) - 0.1 * limit));
        let new = rivaldebt::kept(4.0 * limit, rivaldebt::lead(s, bank, rivaldebt::Borrower::Firm(&firm), "no such lot", 4.0 * limit, 0.0));
        assert!((new / limit - 0.1).abs() < 0.001, "it has the capital for a tenth of its limit, and keeps {:.3} of it", new / limit);
        let x = s.cityLoans.as_ref().unwrap().0.iter().map(|(_, x)| x).find(|x| Some(&x.bbl) == old.as_ref() && x.obligorId == firm).unwrap();
        assert!(rivaldebt::kept(1.0, x.share) > 0.999, "{:?} of the old loan is left", x.share);
    });
}
/// Two loans a bank signed the same month were each held to all the capital it had when the month began; and a loan paid off
/// frees what it took, for a firm and a private owner alike.
#[cfg_attr(test, test)]
fn two_loans_the_same_month_share_one_banks_capital() {
    town();
    const BANK: &str = "First Harbor Bank";
    let start = look(|s| { lenders::tick_lenders(s); s.clone() });
    let (firm, owner) = look(|s| (s.rivals.iter().find(|r| r.failedM.is_none()).unwrap().id.clone(), s.streetLoans.as_ref().unwrap().0.iter().next().unwrap().1.holderId.clone()));
    let at = |s: &GameState| s.lenders.as_ref().unwrap().iter().position(|l| l.name == BANK).unwrap();
    for first in [rivaldebt::Borrower::Firm(&firm), rivaldebt::Borrower::Owner(&owner), rivaldebt::Borrower::You] { look(|s| {
        *s = start.clone();
        let k = at(s);
        let limit = rivaldebt::name_limit(s, &s.lenders.as_ref().unwrap()[k]);
        // room for one loan of a third of its limit, and none of these has anything there yet
        let loan = (limit / 3.0).round();
        s.cityLoans.as_mut().unwrap().0.iter_mut().for_each(|(_, x)| x.lender = "Pelican Life Insurance".into());
        s.streetLoans.as_mut().unwrap().0.iter_mut().for_each(|(_, x)| x.lender = "Pelican Life Insurance".into());
        for j in s.cityJobs.iter_mut().flatten() { j.lender = None; }
        for r in s.rivals.iter_mut() { r.lineBal = None; }
        (s.loc.balance, s.facility) = (JsNum(0.0), None);
        for (_, h) in s.holdings.0.iter_mut() { h.loan = engine_rs::state::Nullable::Null; }
        let l = &mut s.lenders.as_mut().unwrap()[k];
        (l.promised, l.wrote, l.yours, l.youAt) = (None, None, JsNum(0.0), Some(JsNum(0.0)));
        let out = (l.capital.0 / rivaldebt::target_capital(BANK) - loan).floor();
        l.book = JsNum(out);
        let x = &mut s.streetLoans.as_mut().unwrap().0.iter_mut().rfind(|(_, x)| x.holderId != owner).unwrap().1;
        (x.lender, x.balance, x.share) = (BANK.into(), JsNum(out), None);
        assert_eq!(rivaldebt::lead(s, BANK, first, "lot one", loan, 0.0), None, "the first is kept whole");
        // (yours is on its building the moment it closes)
        if let rivaldebt::Borrower::You = first {
            let b = s.holdings.0[0].0.clone();
            let mut x: engine_rs::state::types::Loan = serde_json::from_value(json!({ "product": "harbor", "balance": loan, "principal": loan, "ratePct": 6, "originM": s.month, "maturityM": s.month.0 + 60.0, "ioUntilM": 0, "amortYears": 25, "monthlyPmt": 1, "minDSCR": 0, "maxLTV": 9, "recourse": true, "sweep": false })).unwrap();
            x.share = None;
            s.holdings.get_mut(&b).unwrap().loan = engine_rs::state::Nullable::Val(x);
        }
        // (what you sign in your turn is counted for everyone before anybody else borrows)
        if let rivaldebt::Borrower::You = first { lenders::recount(s); }
        for next in [rivaldebt::Borrower::Firm(&firm), rivaldebt::Borrower::Owner(&owner), rivaldebt::Borrower::You] {
            let mut t = s.clone();
            let keeps = rivaldebt::kept(loan, rivaldebt::lead(&mut t, BANK, next, "lot two", loan, 0.0));
            assert!(keeps < loan * 0.01, "it keeps {keeps:.0} of a second loan of {loan}, with nothing left to lend");
        }
        if matches!(first, rivaldebt::Borrower::You) { return; }
        // paid off by a new one of the same size, the first leaves it where it was
        assert_eq!(rivaldebt::lead(s, BANK, first, "lot one", loan, loan), None);
        assert_eq!(s.lenders.as_ref().unwrap()[k].wrote, Some(JsNum(loan)));
    }); }
}

/// The lenders' rates and room are worked out once and kept (month/lendtape.rs) for as long as what they were worked out of
/// stands. What a lender had lent since its month was struck was not on that list: each core went on with the answers it had,
/// and one game played twice on a busy computer came apart after nine months.
#[cfg_attr(test, test)]
fn what_a_lender_has_lent_is_read_at_once() {
    town();
    look(|s| {
        lenders::tick_lenders(s);
        let was = quote::going_rate_pct(s, 0.5);
        for l in s.lenders.iter_mut().flatten() { l.wrote = Some(JsNum(1e12)); }
        let s: &GameState = s;
        let afresh = std::thread::scope(|t| t.spawn(|| quote::going_rate_pct(s, 0.5)).join().unwrap());
        assert!(afresh != was, "every lender is full, and the rate is still {was}");
        assert_eq!(quote::going_rate_pct(s, 0.5), afresh);
    });
}

/// What a firm signs, draws, pays down and pays off moves its bank's count by as much as adding its loans up again does. A
/// building finished was counted twice, its new loan beside the construction loan it paid off.
#[cfg_attr(test, test)]
fn every_loan_signed_or_repaid_moves_its_banks_count() {
    town();
    look(|s| {
        const BANK: &str = "First Harbor Bank";
        lenders::tick_lenders(s);
        let m = s.month.0;
        let (b, i) = s.cityLoans.as_ref().unwrap().0.iter().find_map(|(b, x)| {
            let i = s.rivals.iter().position(|r| r.id == x.obligorId && r.failedM.is_none() && r.lineBal.is_some_and(|v| v.0 > 2e6))?;
            (x.klass != "land" && x.heldBy.is_none() && x.status == CityLoanStatus::Current && x.balance.0 > 2e6).then(|| (b.clone(), i))
        }).expect("a firm with a line drawn and a loan on a building");
        let (firm, bal) = (s.rivals[i].id.clone(), s.cityLoans.as_ref().unwrap().get(&b).unwrap().balance.0);
        s.cityJobs.get_or_insert_with(Vec::new).push(serde_json::from_value(json!({ "bbl": "a lot", "use": "office", "sf": 1e5, "floors": 9, "startM": m - 12.0, "deliverM": m, "firmId": firm, "lender": BANK, "commitment": 9e6, "debt": 8e6 })).unwrap());
        lenders::recount(s);
        let start = s.clone();
        let did: [(&str, Box<dyn Fn(&mut GameState)>); 8] = [
            ("drew on its line", Box::new(|s| rivaldebt::draw_line(s, i, 1_500_000.0))),
            ("owed more on its line", Box::new(|s| rivaldebt::add_to_line(s, i, 700_000.0))),
            ("paid its line down", Box::new(|s| { rivaldebt::pay_down(s, i, 1_000_000.0); })),
            ("paid its line and some loans off", Box::new(|s| { rivaldebt::pay_down(s, i, 1e9); })),
            ("lost a building", Box::new(|s| { rivaldebt::drop_deed(s, i, &b); })),
            ("sold one", Box::new(|s| { rivaldebt::settle_sale(s, i, &b, bal * 1.3, 0.0); })),
            ("sold one short", Box::new(|s| { rivaldebt::settle_sale(s, i, &b, (bal * 0.7).round(), 0.0); })),
            ("finished a building", Box::new(|s| {
                let j = s.cityJobs.as_mut().unwrap().last_mut().unwrap();
                let job = j.clone();
                (j.debt, j.commitment) = (Some(JsNum(0.0)), None);
                rivaldebt::takeout_row(s, i, "a lot", 8e6, &job, 1.5e7, 1.1e6, rivaldebt::Ask { klass: Some("office"), ..Default::default() });
                assert!(s.cityLoans.as_ref().unwrap().get("a lot").is_some());
            })),
        ];
        for (what, act) in &did {
            *s = start.clone();
            act(s);
            let read = |s: &GameState| s.lenders.as_ref().unwrap().iter().map(|l| (l.name.clone(), l.wrote.map_or(0.0, |v| v.0))).collect::<Vec<_>>();
            let (kept, _) = (read(s), lenders::recount(s));
            assert!(read(s) != read(&start), "{what}: no bank's count moved");
            for (a, b) in kept.iter().zip(read(s)) { assert!((a.1 - b.1).abs() <= 5.0, "{what}: {} counted {:.0} more out, and has {:.0}", a.0, a.1, b.1); }
        }
        *s = start.clone();
    });
}

/// What a bank could not sell of yours, a portfolio loan as much as a credit line, leaves it that much less of its limit.
#[cfg_attr(test, test)]
fn a_portfolio_loan_stays_with_its_bank() {
    town();
    look(|s| {
        const BANK: &str = "First Harbor Bank";
        lenders::tick_lenders(s);
        let (limit, m) = (rivaldebt::name_limit(s, s.lenders.as_ref().unwrap().iter().find(|l| l.name == BANK).unwrap()), s.month.0);
        s.lenders.as_mut().unwrap().iter_mut().find(|l| l.name == BANK).unwrap().book = JsNum(0.0);
        (s.loc.balance, s.facility) = (JsNum(0.0), None);
        for (_, h) in s.holdings.0.iter_mut() { h.loan = engine_rs::state::Nullable::Null; }
        let keeps = |s: &GameState| rivaldebt::kept(limit, rivaldebt::lead(&mut s.clone(), BANK, rivaldebt::Borrower::You, "no such lot", limit, 0.0));
        assert!(keeps(s) >= limit * 0.99 && rivaldebt::reach_you(s, BANK, 0.0, None) > 0.0);
        s.facility = Some(serde_json::from_value(json!({ "bbls": [], "balance": limit, "drawn": limit, "ratePct": 7, "lender": BANK, "productId": "x", "originM": m, "maturityM": m + 60.0,
            "ioUntilM": m, "amortYears": 25, "monthlyPmt": 1, "minDSCR": 0, "maxLTV": 9, "recourse": false })).unwrap());
        assert!(keeps(s) < limit * 0.01, "it keeps {:.0} more of yours, over its limit of {limit:.0}", keeps(s));
        assert_eq!(rivaldebt::reach_you(s, BANK, 0.0, None), 0.0);
    });
}

/// A loan in trouble stays whole with the bank that made it, so renewing it gives the bank that much of its limit back: for
/// you, a firm and a private owner alike. (A firm was turned away by its own bank.)
#[cfg_attr(test, test)]
fn a_bank_can_renew_the_loan_in_trouble_it_holds() {
    town();
    look(|s| {
        const BANK: &str = "First Harbor Bank";
        lenders::tick_lenders(s);
        let k = s.lenders.as_ref().unwrap().iter().position(|l| l.name == BANK).unwrap();
        s.lenders.as_mut().unwrap()[k].book = JsNum(0.0);
        let limit = rivaldebt::name_limit(s, &s.lenders.as_ref().unwrap()[k]).round();
        // an owner's
        let (b, owner) = { let x = &s.streetLoans.as_ref().unwrap().0.iter().next().unwrap().1; (x.bbl.clone(), x.holderId.clone()) };
        { let x = s.streetLoans.as_mut().unwrap().get_mut(&b).unwrap(); (x.lender, x.balance, x.share, x.status) = (BANK.into(), JsNum(limit), None, engine_rs::state::types::StreetLoanStatus::Watch); }
        let old = s.streetLoans.as_ref().unwrap().get(&b).cloned();
        let room = |s: &GameState, old| engine_rs::month::streetloans::room_of(s, BANK, &owner, old, None);
        assert_eq!((room(s, None), room(s, old.as_ref())), (0.0, f64::INFINITY));
        // yours
        (s.loc.balance, s.facility) = (JsNum(limit), None);
        s.loc.lender = Some(BANK.into());
        for (_, h) in s.holdings.0.iter_mut() { h.loan = engine_rs::state::Nullable::Null; }
        assert_eq!((rivaldebt::reach_you(s, BANK, 0.0, None), rivaldebt::reach_you(s, BANK, 0.0, Some((BANK, limit, limit)))), (0.0, f64::INFINITY));
        // a firm's, renewed where its bank is the cheapest by far
        let (i, b) = s.cityLoans.as_ref().unwrap().0.iter().find_map(|(b, x)| s.rivals.iter().position(|r| r.id == x.obligorId && r.failedM.is_none() && r.bbls.iter().any(|d| d == b)).filter(|_| x.klass != "land" && x.heldBy.is_none()).map(|i| (i, b.to_string()))).unwrap();
        let id = s.rivals[i].id.clone();
        for (_, x) in s.cityLoans.as_mut().unwrap().0.iter_mut().filter(|(_, x)| x.obligorId == id) { x.lender = "Pelican Life Insurance".into(); }
        for j in s.cityJobs.iter_mut().flatten() { if j.firmId.as_deref() == Some(&id) { j.lender = None; } }
        s.rivals[i].lineBal = None;
        { let x = s.cityLoans.as_mut().unwrap().get_mut(&b).unwrap(); (x.lender, x.balance, x.share, x.status) = (BANK.into(), JsNum(limit), None, CityLoanStatus::Watch); }
        s.econ.deskPx.as_mut().unwrap().get_mut(BANK).unwrap().fund = JsNum(-5.0);
        assert!(!rivaldebt::desk_rooms(s, &id, false)[k].is_sign_positive() || rivaldebt::desk_rooms(s, &id, false)[k] == 0.0);
        rivaldebt::renew_row(s, i, &b, limit, limit * 2.0, limit * 0.17, None, Some("good").into()).expect("somebody renews it");
        assert_eq!(s.cityLoans.as_ref().unwrap().get(&b).unwrap().lender, BANK);
    });
}

/// A job that has stopped, and one whose lender failed and cancelled the rest of its loan, take only what was paid out of what
/// a bank may lend: nobody will draw the rest.
#[cfg_attr(test, test)]
fn a_promise_nobody_will_draw_takes_no_room() {
    town();
    look(|s| {
        const BANK: &str = "First Harbor Bank";
        lenders::tick_lenders(s);
        let firm = s.rivals.iter().find(|r| r.failedM.is_none()).unwrap().id.clone();
        for j in s.cityJobs.iter_mut().flatten() { j.lender = None; }
        // (its capital is no limit here: its limit on one borrower is)
        s.lenders.as_mut().unwrap().iter_mut().find(|l| l.name == BANK).unwrap().book = JsNum(-1e9);
        let m = s.month.0;
        let job = |over: Value| { let mut j = json!({ "bbl": "no such lot", "use": "office", "sf": 1e4, "floors": 4, "startM": m, "deliverM": m + 12.0, "firmId": firm, "lender": BANK, "commitment": 1e7, "debt": 2e6 });
            for (k, v) in over.as_object().unwrap() { j[k] = v.clone(); } serde_json::from_value(j).unwrap() };
        let mut read = |over: Value| {
            s.cityJobs.get_or_insert_with(Vec::new).push(job(over));
            let out = (rivaldebt::promised_by(s, BANK), rivaldebt::desk_room(s, s.lenders.as_ref().unwrap().iter().find(|l| l.name == BANK).unwrap(), &firm, false));
            s.cityJobs.as_mut().unwrap().pop();
            out
        };
        let (runs, stopped, cancelled) = (read(json!({})), read(json!({ "orphaned": true })), read(json!({ "repudiatedM": m })));
        assert_eq!((runs.0, stopped.0, cancelled.0), (8e6, 0.0, 0.0));
        assert!((stopped.1 - runs.1 - 8e6).abs() < 1.0 && (cancelled.1 - runs.1 - 8e6).abs() < 1.0);
    });
}

/// A firm that buys another is told what its own lenders will lend it on that one's buildings, and pays the rest in cash.
#[cfg_attr(test, test)]
fn a_buyer_counts_what_its_own_lenders_will_lend() {
    town();
    look(|s| lots::with_parcels(|p| {
        lenders::tick_lenders(s);
        let (q, r) = (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none() && !s.rivals[i].bbls.is_empty()).map(|i| engine_rs::month::corporate::quote_of(s, p, i)).filter(|q| q.owing.len() > 1)
            .map(|q| { let r = s.rivals.iter().find(|r| r.failedM.is_none() && r.id != q.id).unwrap().clone(); (q, r) }).next().unwrap();
        let owed = q.owing.iter().fold(0.0, |a, x| a + x.owed);
        let need = |s: &GameState| engine_rs::month::takeovers::bid_need(s, &q, &r, 1e8);
        let open = need(s);
        for l in s.lenders.as_mut().unwrap().iter_mut() { l.capital = JsNum(1.0); l.failedM = Some(s.month); }
        let shut = need(s);
        assert!(shut - open > owed * 0.3, "{:.0} more with no lender open, on {owed:.0} of loans", shut - open);
    }));
}

/// The credit line is charged, sized and counted at one rate, over the short rate.
#[cfg_attr(test, test)]
fn the_line_floats_over_the_short_rate() {
    town();
    look(|s| {
        let short = pricing::short_index_of(&s.econ);
        let r = pricing::loc_rate(s);
        s.loc.balance = JsNum(1_200_000.0);
        let due = |s: &GameState| loc::monthly_debt_service(s);
        let with = due(s);
        s.econ.indexRate = JsNum(short + 6.0);
        assert_eq!(pricing::loc_rate(s), r, "the ten-year sets the line's rate");
        assert_eq!(due(s), with, "and what it costs a month");
        let zero = { let mut t = s.clone(); t.loc.balance = JsNum(0.0); due(&t) };
        assert!((with - zero - 1_200_000.0 * r / 1200.0).abs() <= 1.0, "{:.0} a month at {r}%", with - zero);
        s.econ.shortIndex = Some(JsNum(short + 1.0));
        assert!((pricing::loc_rate(s) - r - 1.0).abs() < 0.011);
    });
}

/// No bank has more out to you than its limit on one borrower, its line and its other loans together. What is drawn stays.
#[cfg_attr(test, test)]
fn the_line_stops_at_the_banks_limit() {
    town();
    look(|s| lots::with_parcels(|p| {
        const BANK: &str = "First Harbor Bank";
        (s.cash, s.loc.balance, s.loc.lender) = (JsNum(1e9), JsNum(1e5), Some(BANK.into()));
        for (_, h) in s.holdings.0.iter_mut() { h.loan = engine_rs::state::Nullable::Null; }
        let size = |s: &mut GameState| { let mut snap = lots::TownSnap::new(s, p); credit::line_sizing(s, &mut DeskViews::new(p), p, &mut snap) };
        let limit = |s: &GameState| rivaldebt::name_limit(s, s.lenders.as_ref().unwrap().iter().find(|l| l.name == BANK).unwrap());
        // what your buildings carry, then the same at a bank that may lend one borrower half of that
        let yours = size(s);
        assert!(yours.binding != "bank" && yours.limit > 4e5, "{} binds at {:.0}", yours.binding, yours.limit);
        let small = yours.limit / 2.0 / limit(s);
        s.lenders.as_mut().unwrap().iter_mut().find(|l| l.name == BANK).unwrap().capital.0 *= small;
        let z = size(s);
        assert_eq!(z.binding, "bank");
        assert!(z.limit > 0.0 && z.limit <= limit(s), "a line of {:.0} at a bank that lends one borrower {:.0}", z.limit, limit(s));
        // drawn over what the bank would now lend: no more to draw, and nothing called
        s.loc.balance = JsNum((0.8 * yours.limit).round());
        let z = size(s);
        assert!((z.limit - s.loc.balance.0).abs() < 1.0, "{:.0} drawn, and the bank's limit is {:.0}", s.loc.balance.0, z.limit);
    }));
}

/// An undrawn line is with the bank that has the most room for you; a drawn one stays where it is.
#[cfg_attr(test, test)]
fn an_undrawn_line_moves_to_the_bank_with_room() {
    town();
    let b = buy("harbor");
    look(|s| {
        (s.loc.balance, s.loc.lender) = (JsNum(0.0), None);
        let at = |s: &GameState| pricing::line_lender(s).unwrap().name.clone();
        let first = at(s);
        let limit = |s: &GameState, n: &str| rivaldebt::name_limit(s, s.lenders.as_ref().unwrap().iter().find(|l| l.name == n).unwrap());
        // the bank it is at now holds a loan of yours up to its limit
        let full = limit(s, &first);
        let l = s.holdings.get_mut(&b).unwrap().loan.val_mut().unwrap();
        (l.holder, l.balance, l.share) = (Some(first.clone()), JsNum(full), None);
        let next = at(s);
        assert_ne!(next, first, "{first} has no room left and still writes the line");
        assert!(limit(s, &next) - lenders::owed_by_you(s, &next) > 0.0);
        (s.loc.balance, s.loc.lender) = (JsNum(1e5), Some(first.clone()));
        assert_eq!(at(s), first, "a drawn line moved");
    });
}

/// A firm's line goes by the same rule as yours.
#[cfg_attr(test, test)]
fn a_firms_undrawn_line_moves_too() {
    town();
    look(|s| {
        let i = s.rivals.iter().position(|r| r.failedM.is_none() && r.bbls.len() > 2).unwrap();
        s.rivals[i].lineBal = None;
        let at = |s: &GameState| firmbills::line_bank_of(s, &s.rivals[i]).unwrap().name.clone();
        let first = at(s);
        s.rivals[i].lineBank = Some(first.clone());
        s.lenders.as_mut().unwrap().iter_mut().find(|l| l.name == first).unwrap().capital.0 /= 50.0;
        assert_ne!(at(s), first, "{first} has next to nothing to lend and still writes the line");
        s.rivals[i].lineBal = Some(JsNum(1e5));
        assert_eq!(at(s), first, "a drawn line moved");
    });
}

/// A bank that kept two fifths of your mortgage has two fifths of the building it takes back.
#[cfg_attr(test, test)]
fn a_building_taken_back_is_booked_at_the_banks_part() {
    town();
    let b = buy("harbor");
    look(|s| {
        let m = s.month.0;
        let l = s.holdings.get_mut(&b).unwrap().loan.val_mut().unwrap();
        (l.share, l.recourse) = (Some(JsNum(0.4)), Some(false));
        s.workouts.get_or_insert_with(JsMap::new).set(&b, serde_json::from_value(json!({ "bbl": b, "lender": "First Harbor Bank", "startM": m - 1.0, "stage": "foreclosure",
            "cause": "balloon", "cure": 0, "decideM": m + 5.0, "asks": 0, "missedMs": 0, "accrued": 0, "saleM": m - 1.0 })).unwrap());
        // (handed back: at a sale another firm may pay more than the bank bids)
        actions::debt::run("deedInLieu", s, &[json!(b)]).unwrap();
        let li = s.listings.iter().find(|l| l.bbl == b && l.receiverFor.is_some()).expect("the lender is not selling it");
        assert_eq!(li.reoShare.map(|v| v.0), Some(0.4));
    });
}

/// A second loan leaves income of 1.10 times the payments on both, and is tested on it every quarter.
#[cfg_attr(test, test)]
fn a_second_loan_is_carried_by_the_income() {
    town();
    let start = look(|s| s.clone());
    let mut n = 0;
    for desk in ["harbor", "savings", "pelican"] {
        look(|s| *s = start.clone());
        touch();
        let b = buy(desk);
        let q = ask("mezzQuote", json!([b]));
        if q["available"].as_bool() != Some(true) { println!("{desk}: {}", q["why"]); continue; }
        n += 1;
        act("placeMezz", json!([b])).unwrap();
        look(|s| lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let rec = lots::resolve_rec(p, s, &mut snap, &b).unwrap();
            let h = s.holdings.get(&b).unwrap().clone();
            let on = engine_rs::month::balloon::debt_collateral(s, &mut DeskViews::new(p), p, &mut snap, &h, &rec);
            let (l, m) = (h.loan.val().unwrap().clone(), h.mezz.as_ref().unwrap().val().unwrap().clone());
            let due = actions::debt::service_30(l.balance.0, l.ratePct.0) + actions::debt::service_30(m.balance.0, m.ratePct.0);
            println!("{desk}: {:.0} behind {:.0}, income {:.2}x both", m.balance.0, l.balance.0, on.noi / due);
            assert!(on.noi >= 1.0999 * due, "{desk}: income of {:.0} against {due:.0}", on.noi);
            // the income halves: what is left after both payments goes to the second loan, and no default file is opened
            let test = (1..=3).map(|k| m.originM.0 + 12.0 + k as f64).find(|q| playerloans::covenant_test_month(*q)).unwrap();
            s.month = JsNum(test);
            s.holdings.get_mut(&b).unwrap().noi12 = Some(vec![JsNum(on.noi / 24.0); 12]);
            let (mut snap, mut swept) = (lots::TownSnap::new(s, p), 0.0);
            playerloans::service_mezz(s, &mut DeskViews::new(p), p, &mut snap, &rec, &b, 40_000.0, &mut swept);
            let after = s.holdings.get(&b).unwrap().mezz.as_ref().unwrap().val().unwrap().clone();
            assert!(after.sweep && swept > 0.0 && (m.balance.0 - after.balance.0 - swept).abs() < 1.0, "{desk}: no sweep, {swept:.0} paid down");
            assert!(s.workouts.as_ref().is_none_or(|w| w.get(&b).is_none()));
        }));
    }
    assert!(n > 0, "no second loan on any of them");
}

/// Whoever buys a firm pays its loans off, and pays what each one charges for that.
#[cfg_attr(test, test)]
fn buying_a_firm_pays_its_loans_off_on_their_terms() {
    town();
    look(|s| s.cash = JsNum(1e9));
    touch();
    let ids: Vec<String> = look(|s| s.rivals.iter().filter(|r| r.failedM.is_none() && !r.bbls.is_empty()).map(|r| r.id.clone()).collect());
    let q = ids.iter().map(|id| ask("takePrivateQuote", json!([id]))).filter(|q| q["available"] == true).max_by(|a, b| f(a, "prepay").total_cmp(&f(b, "prepay"))).unwrap();
    let id = q["firmId"].as_str().unwrap().to_string();
    let owed = look(|s| { let r = s.rivals.iter().find(|r| r.id == id).unwrap(); r.bbls.iter().map(|b| rivaldebt::exit_penalty(s, r, b)).sum::<f64>() });
    assert!(owed > 0.0 && (f(&q, "prepay") - owed).abs() <= 1.0, "the page says {}, its loans charge {owed:.0}", q["prepay"]);
    let t = ask("takePrivateTerms", json!([id, q["ask"], "cash"]));
    assert_eq!(f(&t, "prepay"), f(&q, "prepay"));
    let before = look(|s| s.cash.0 - s.loc.balance.0);
    act("offerTakePrivate", json!([id, q["ask"], "cash"])).unwrap();
    let paid = before - look(|s| s.cash.0 - s.loc.balance.0);
    let sum = f(&t, "realEstatePrice") + f(&t, "closingCosts") + f(&t, "transferTax") + owed - f(&t, "deposits");
    println!("{}: {paid:.0} paid, {owed:.0} of it to pay its loans early", q["name"]);
    assert!((paid - sum).abs() < 1_000.0, "paid {paid:.0}, and the page's lines come to {sum:.0}");
}

#[cfg(not(test))]
fn main() {
    two_loans_the_same_month_share_one_banks_capital();
    a_portfolio_loan_stays_with_its_bank();
    a_bank_can_renew_the_loan_in_trouble_it_holds();
    a_promise_nobody_will_draw_takes_no_room();
    a_buyer_counts_what_its_own_lenders_will_lend();
    a_bank_short_of_capital_keeps_its_old_loans();
    a_firms_construction_loan_is_priced_on_its_own_record();
    a_few_loans_do_not_speak_for_all();
    a_building_loan_follows_the_short_rate();
    a_builder_takes_the_cheapest_quote();
    a_bank_keeps_what_its_limit_allows();
    the_line_floats_over_the_short_rate();
    the_line_stops_at_the_banks_limit();
    an_undrawn_line_moves_to_the_bank_with_room();
    a_firms_undrawn_line_moves_too();
    a_building_taken_back_is_booked_at_the_banks_part();
    a_second_loan_is_carried_by_the_income();
    buying_a_firm_pays_its_loans_off_on_their_terms();
}
