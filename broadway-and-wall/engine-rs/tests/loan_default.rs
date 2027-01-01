//! What a loan in default costs (month/playerloans.rs, month/playerworkout.rs, actions/debt.rs): a missed payment is owed
//! once, every way of paying the loan off costs what the default notice asks for, and a covenant cure is what passes
//! the test.
#![cfg(feature = "typed-state")]

use engine_rs::actions::debt;
use engine_rs::jsnum::round;
use engine_rs::month::{auction, loantest, lots, playerloans, playerquote, playerworkout, quote, refi, streetmonth::DeskViews, with_held};
use engine_rs::state::types::{GameState, Loan, Workout};
use engine_rs::state::{JsMap, JsNum};
use serde_json::json;
use std::io::Read;

const DEED: &str = "1002870008";
const BANK: &str = "First Harbor Bank";

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
/// The saved town in its tenth year: one building, with a bank loan on it.
fn town(f: impl FnOnce(&mut GameState)) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| { f(s); Ok(()) }).unwrap();
}
fn loan(s: &GameState) -> &Loan { s.holdings.get(DEED).unwrap().loan.val().expect("the loan is gone") }
fn loan_mut(s: &mut GameState) -> &mut Loan { s.holdings.get_mut(DEED).unwrap().loan.val_mut().unwrap() }
fn file(s: &GameState) -> Option<&Workout> { s.workouts.as_ref().and_then(|w| w.get(DEED)) }
/// One month of the building's debt, on a building that earns `noi` a month: what left the account.
fn pay(s: &mut GameState, noi: f64) -> f64 {
    s.month.0 += 1.0;
    lots::with_parcels(|p| {
        let (mut snap, mut dv) = (lots::TownSnap::new(s, p), DeskViews::new(p));
        let rec = lots::resolve_rec(p, s, &mut snap, DEED);
        let was = s.cash.0;
        let out = playerloans::tick_loan(s, &mut dv, p, &mut snap, rec.as_ref(), DEED, noi, &mut 0.0);
        out + was - s.cash.0
    })
}
fn files(s: &mut GameState) {
    lots::with_parcels(|p| playerworkout::tick_workouts(s, &mut DeskViews::new(p), p, &mut lots::TownSnap::new(s, p)));
}
fn act(s: &mut GameState, name: &str, args: serde_json::Value) -> Result<String, String> {
    let o = debt::run(name, s, args.as_array().unwrap()).unwrap();
    match o.err { Some(e) => Err(e), None => Ok(o.msg.unwrap_or_default()) }
}
/// The next payment is on the loan as it stands: it covers at least the interest on it.
fn covers(s: &GameState) {
    let l = loan(s);
    let interest = l.balance.0 * l.ratePct.0 / 1200.0;
    assert!(l.monthlyPmt.0 >= interest - 1.0, "a payment of ${:.0} does not cover ${interest:.0} of interest", l.monthlyPmt.0);
}
/// No covenant to muddy the sums, and a loan with years to run that can be repaid without a penalty.
fn plain(s: &mut GameState) {
    let m = s.month.0;
    let l = loan_mut(s);
    (l.minDSCR, l.maxLTV) = (JsNum(0.0), JsNum(9.0));
    (l.maturityM, l.prepayUntilM) = (JsNum(m + 60.0), Some(JsNum(m - 1.0)));
}
/// Out of money, with nothing left on the line; and in money again.
fn broke(s: &mut GameState) { (s.cash, s.loc.balance) = (JsNum(-5e6), JsNum(1e9)); }
fn flush(s: &mut GameState) { (s.cash, s.loc.balance) = (JsNum(5e6), JsNum(0.0)); }
fn open(s: &mut GameState, cause: &str, stage: &str, accrued: f64) {
    let m = s.month.0;
    s.workouts.get_or_insert_with(JsMap::new).set(DEED, serde_json::from_value(json!({ "bbl": DEED, "lender": BANK, "startM": m - 1.0, "stage": stage,
        "cause": cause, "cure": 0, "decideM": m + 5.0, "asks": 0, "missedMs": 0, "accrued": accrued })).unwrap());
}

/// Three payments are missed and then paid: three payments leave the account, not six, and the loan ends where it was.
#[cfg_attr(test, test)]
fn a_missed_payment_is_paid_once() {
    town(|s| {
        plain(s);
        broke(s);
        let (bal, mut taken, mut due) = (loan(s).balance.0, 0.0, 0.0);
        for _ in 0..3 { due += loan(s).monthlyPmt.0; taken += pay(s, 0.0); covers(s); }
        assert!(file(s).is_some(), "three payments were missed and no file is open");
        let asked = file(s).unwrap().cure.0;
        flush(s);
        act(s, "cureWorkout", json!([DEED])).unwrap();
        taken += 5e6 - s.cash.0;
        assert!((taken - due).abs() <= 2.0, "three payments of about ${:.0} were due and ${taken:.0} was taken", due / 3.0);
        assert!((asked - due).abs() <= 2.0, "the notice asked for ${asked:.0}, and ${due:.0} was missed");
        assert!(file(s).is_none() && loan(s).balance.0 <= bal && loan(s).balance.0 > bal - due);
    });
}
/// One month short, then money again: the missed payment is paid with the next, with no file and nothing more.
#[cfg_attr(test, test)]
fn a_payment_missed_once_is_made_up() {
    town(|s| {
        plain(s);
        broke(s);
        let bal = loan(s).balance.0;
        let missed = loan(s).monthlyPmt.0;
        assert_eq!(pay(s, 0.0), 0.0, "the payment was missed, and taken");
        assert!(loan(s).balance.0 > bal, "a month's interest went unpaid and the loan did not grow");
        flush(s);
        let got = pay(s, 0.0);
        assert!((got - missed - loan(s).monthlyPmt.0).abs() <= 30.0, "${got:.0} was paid for two payments of ${missed:.0}");
        assert!(loan(s).arrearsMs.unwrap().0 == 0.0 && loan(s).balance.0 <= bal);
    });
}
/// A borrower who pays each other month stays behind: the third payment he misses is a default.
#[cfg_attr(test, test)]
fn paying_one_month_does_not_forgive_the_last() {
    town(|s| {
        plain(s);
        broke(s);
        for _ in 0..2 { pay(s, 0.0); }
        // the building covers this month's payment, and nothing covers the two before
        pay(s, 20_000.0);
        assert_eq!(loan(s).arrearsMs.unwrap().0, 2.0, "two payments are still owed");
        pay(s, 0.0);
        assert!(file(s).is_some(), "three payments behind, and no default file");
    });
}

/// A year of paying at the default rate closes the file: what was missed joins the loan, and the loan says so.
#[cfg_attr(test, test)]
fn a_year_of_payments_puts_what_was_missed_on_the_loan() {
    town(|s| {
        plain(s);
        s.noAutoCure = Some(true);
        let bal = loan(s).balance.0;
        loan_mut(s).principal = JsNum(bal);
        broke(s);
        for _ in 0..3 { pay(s, 0.0); }
        let behind = loan(s).pastDue.unwrap().0;
        assert!(loan(s).balance.0 > bal && loan(s).balance.0 - behind <= bal);
        flush(s);
        act(s, "serviceWorkout", json!([DEED, true])).unwrap();
        for _ in 0..12 { assert!(file(s).is_some()); flush(s); pay(s, 0.0); files(s); }
        let l = loan(s);
        assert!(file(s).is_none() && l.pastDue.is_none(), "a year of payments and the file is still open");
        assert!(l.balance.0 > bal && l.principal.0 >= l.balance.0, "${:.0} is owed on a loan of ${:.0}", l.balance.0, l.principal.0);
    });
}

/// Past its date with a file open, the loan costs the same to pay off by hand, with a new loan or by curing it.
#[cfg_attr(test, test)]
fn paying_off_a_default_costs_what_the_notice_asks() {
    for (cause, stage, accrued) in [("balloon", "notice", 0.0), ("balloon", "foreclosure", 21_000.0), ("arrears", "foreclosure", 21_000.0)] {
        town(|s| {
            plain(s);
            if cause == "balloon" { let m = s.month.0; loan_mut(s).maturityM = JsNum(m - 1.0); }
            open(s, cause, stage, accrued);
            s.noAutoCure = Some(true);
            broke(s); // nothing settles the file on its own
            files(s);
            flush(s);
            let was = s.clone();
            let bal = round(loan(s).balance.0);
            // (a month past its date and not filed on: a month of default interest)
            let owed = bal + accrued + if stage == "notice" { playerloans::default_interest(bal) } else { 0.0 };

            act(s, "payOffLoan", json!([DEED])).unwrap();
            let by_hand = 5e6 - s.cash.0;
            assert!((by_hand - owed).abs() <= 2.0, "{cause}: paid off by hand for ${by_hand:.0} with ${owed:.0} owed");
            assert!(s.news[0].text.contains("default charges"), "{}", s.news[0].text);

            // the page's own payoff figure is the same
            let l = serde_json::to_value(loan(&was)).unwrap();
            let read = debt::run("payOffDue", &mut was.clone(), &[l, json!(was.month.0), json!({})]).unwrap().ret.unwrap();
            assert_eq!(read["due"].as_f64().unwrap(), by_hand);

            // a new loan costs that much more than it would on the same loan with no file
            let cost = |s: &GameState| { let h = s.holdings.get(DEED).unwrap(); refi::refi_cost(s, h, &quote::product_by_id("harbor").unwrap(), 400_000.0).0 };
            let mut clean = was.clone();
            clean.workouts = None;
            playerloans::sync_file_due(&mut clean, DEED);
            assert!((cost(&was) - cost(&clean) - (owed - bal)).abs() <= 2.0, "{cause}: a new loan costs ${:.0} more, not ${:.0}", cost(&was) - cost(&clean), owed - bal);
        });
    }
}

/// Part of a loan past its date is paid off at the price the page shows for it, and all of a loan with a mezzanine loan behind it at the price of both.
#[cfg_attr(test, test)]
fn a_paydown_costs_what_the_page_says() {
    let says = |s: &GameState, amt: f64| { let r = debt::run("paydownDue", &mut s.clone(), &[json!(DEED), json!(amt)]).unwrap().ret.unwrap();
        ["balance", "penalty", "file", "due"].map(|k| r[k].as_f64().unwrap()) };
    for cause in ["balloon", "arrears", ""] {
        town(|s| {
            plain(s);
            if cause == "balloon" { let m = s.month.0; loan_mut(s).maturityM = JsNum(m); }
            if !cause.is_empty() { open(s, cause, "notice", 0.0); s.noAutoCure = Some(true); broke(s); files(s); }
            flush(s);
            let amt = round(loan(s).balance.0 * 0.4);
            let [balance, penalty, file, due] = says(s, amt);
            assert_eq!([balance, penalty, due], [amt, file, amt + file]);
            assert_eq!(file, 0.0, "{cause}");
            act(s, "paydownLoan", json!([DEED, amt])).unwrap();
            assert_eq!(5e6 - s.cash.0, due, "{cause}: the page said ${due:.0}");
        });
    }
    town(|s| {
        plain(s);
        flush(s);
        let senior = round(loan(s).balance.0);
        let mut mezz = loan(s).clone();
        mezz.balance = JsNum(90_000.0);
        s.holdings.get_mut(DEED).unwrap().mezz = Some(engine_rs::state::Nullable::Val(mezz));
        let [balance, _, _, due] = says(s, senior);
        assert_eq!(balance, senior + 90_000.0);
        act(s, "payOffLoan", json!([DEED])).unwrap();
        assert_eq!(5e6 - s.cash.0, due, "the page said ${due:.0}");
    });
}

/// The 1% is on the loan that is written. A big old loan does not make a small new one dearer.
#[cfg_attr(test, test)]
fn the_refinance_fee_is_on_the_new_loan() {
    town(|s| {
        plain(s);
        let pr = quote::product_by_id("harbor").unwrap();
        let cost = |s: &GameState| refi::refi_cost(s, s.holdings.get(DEED).unwrap(), &pr, 200_000.0).0;
        let small = cost(s);
        loan_mut(s).balance = JsNum(9e6);
        assert_eq!(cost(s), small);
    });
}

/// A covenant default is cured by the paydown that passes the test, and by nothing where the loan passes it already.
#[cfg_attr(test, test)]
fn a_covenant_cure_is_what_passes_the_test() {
    town(|s| {
        plain(s);
        let bal = loan(s).balance.0;
        {
            let h = s.holdings.get_mut(DEED).unwrap();
            let m = s.month.0;
            h.apprV = Some(JsNum(1e6));
            h.apprM = Some(JsNum(m));
            let l = h.loan.val_mut().unwrap();
            l.maxLTV = JsNum((bal - 5_000.0) / 1e6);
            (l.sweep, l.breachMs) = (true, Some(JsNum(24.0)));
        }
        open(s, "covenant", "notice", 0.0);
        s.noAutoCure = Some(true);
        files(s);
        let ask = file(s).unwrap().cure.0;
        assert!((ask - 5_000.0).abs() <= 1.0, "$5,000 passes the test and the lender asks for ${ask:.0}");
        let was = s.cash.0;
        act(s, "cureWorkout", json!([DEED])).unwrap();
        assert!(file(s).is_none() && !loan(s).sweep);
        assert_eq!((was - s.cash.0, bal - loan(s).balance.0), (ask, ask));

        // back under its limit with the file still open: nothing is taken, and nothing is asked
        loan_mut(s).sweep = true;
        open(s, "covenant", "notice", 0.0);
        s.noAutoCure = None;
        let was = s.cash.0;
        files(s);
        assert!(s.cash.0 == was && file(s).unwrap().cure.0 == 0.0);

        // no income at all: no paydown passes, and the firm does not pay the whole loan off by itself
        loan_mut(s).minDSCR = JsNum(1.2);
        s.holdings.get_mut(DEED).unwrap().noi12 = Some(vec![JsNum(-100.0); 12]);
        flush(s);
        files(s);
        assert_eq!(file(s).unwrap().cure.0, round(loan(s).balance.0));
        assert_eq!(s.cash.0, 5e6);
    });
}

/// A loan to value test ahead: what it is warned to take is what it takes, and nothing on a building that loses money,
/// where no paydown passes and a cash sweep starts.
#[cfg_attr(test, test)]
fn a_test_ahead_of_a_building_that_loses_money_takes_nothing() {
    for noi in [30_000.0, -1_000.0] {
        town(|s| {
            plain(s);
            flush(s);
            s.noAutoCure = None;
            let (m, bal) = (s.month.0, loan(s).balance.0);
            {
                let h = s.holdings.get_mut(DEED).unwrap();
                (h.apprV, h.apprM, h.noi12) = (Some(JsNum(1e6)), Some(JsNum(m)), Some(vec![JsNum(noi); 12]));
                let l = h.loan.val_mut().unwrap();
                (l.minDSCR, l.maxLTV, l.holidayUntilM) = (JsNum(0.5), JsNum((bal - 50_000.0) / 1e6), Some(JsNum(m - 1.0)));
                (l.sweep, l.dscrFail) = (false, None);
            }
            assert!((m + 1.0) % 3.0 != 2.0, "a month with no coverage test");
            let next = lots::with_parcels(|p| {
                let (mut snap, mut dv) = (lots::TownSnap::new(s, p), DeskViews::new(p));
                let (rec, h) = (lots::resolve_rec(p, s, &mut snap, DEED).unwrap(), s.holdings.get(DEED).unwrap().clone());
                loantest::ahead(s, &mut dv, &rec, &h, 12.0, 0.0).fails.expect("it is over its limit")
            });
            assert_eq!((next.dscr, next.test_m), (false, m + 1.0));
            let regular = loan(s).monthlyPmt.0;
            let taken = pay(s, noi) - regular;
            assert!((taken - next.need).abs() <= 1.0, "warned of ${:.0}, took ${taken:.0}", next.need);
            assert_eq!(next.need > 0.0, noi > 0.0);
            assert_eq!(loan(s).sweep, noi < 0.0);
        });
    }
}

#[cfg(not(test))]
fn main() {}

fn worth(s: &mut GameState) -> f64 {
    lots::with_parcels(|p| {
        let (mut snap, mut dv) = (lots::TownSnap::new(s, p), DeskViews::new(p));
        let h = s.holdings.get(DEED).unwrap().clone();
        engine_rs::month::credit::owned_holding_value(s, &mut dv, p, &mut snap, &h)
    })
}
/// A loan past its date that no lender will replace, with the money in the bank: paid off by the firm where the building is
/// worth it, left to the player where more is owed than it is worth. His own payment goes through either way.
#[cfg_attr(test, test)]
fn the_firm_never_pays_more_for_a_building_than_it_is_worth() {
    for (of_worth, pays) in [(0.9, true), (1.5, false)] {
        town(|s| {
            plain(s);
            for l in s.lenders.as_mut().unwrap() { l.failedM = Some(s.month); }
            let bal = round(worth(s) * of_worth);
            let m = s.month.0;
            let l = loan_mut(s);
            (l.balance, l.principal, l.maturityM) = (JsNum(bal), JsNum(bal), JsNum(m - 1.0));
            open(s, "balloon", "notice", 0.0);
            s.noAutoCure = None;
            (s.cash, s.loc.balance) = (JsNum(bal * 3.0), JsNum(0.0));
            let was = s.cash.0;
            files(s);
            assert_eq!(file(s).is_none(), pays, "{of_worth} of its worth is owed");
            assert_eq!(s.cash.0 < was, pays);
            if pays { return; }
            act(s, "cureWorkout", json!([DEED])).unwrap();
            assert!(file(s).is_none() && s.holdings.get(DEED).unwrap().loan.val().is_none());
        });
    }
}

/// The mezzanine loan paid off alone: its balance and its own penalty leave the account, the first loan stays, and so does
/// a file on the first loan. A file on the mezzanine loan is closed by it.
#[cfg_attr(test, test)]
fn a_mezzanine_loan_is_paid_off_alone() {
    for junior in [false, true] {
        town(|s| {
            plain(s);
            flush(s);
            assert!(act(s, "payOffMezz", json!([DEED])).is_err(), "there is none yet");
            let m = s.month.0;
            let mut z = loan(s).clone();
            (z.product, z.holder, z.balance, z.principal) = ("mezz".into(), Some("Cordage Debt Partners".into()), JsNum(300_000.0), JsNum(300_000.0));
            (z.prepay, z.prepayUntilM) = (serde_json::from_value(json!("stepdown")).unwrap(), Some(JsNum(m + 24.0)));
            s.holdings.get_mut(DEED).unwrap().mezz = Some(engine_rs::state::Nullable::Val(z));
            open(s, "balloon", "notice", 0.0);
            s.workouts.as_mut().unwrap().get_mut(DEED).unwrap().junior = Some(junior);
            let (first, was) = (loan(s).balance.0, s.cash.0);
            act(s, "payOffMezz", json!([DEED])).unwrap();
            assert_eq!(was - s.cash.0, 306_000.0, "$300,000 and 1% for each year left");
            assert_eq!(loan(s).balance.0, first);
            assert!(s.holdings.get(DEED).unwrap().mezz.as_ref().unwrap().val().is_none());
            assert_eq!(file(s).is_none(), junior);
        });
    }
}

/// Part of a matured loan is paid: the notice asks for the rest at once, not for what was owed before.
#[cfg_attr(test, test)]
fn a_paydown_lowers_what_the_notice_asks() {
    town(|s| {
        plain(s);
        flush(s);
        let m = s.month.0;
        loan_mut(s).maturityM = JsNum(m - 1.0);
        open(s, "balloon", "notice", 0.0);
        act(s, "paydownLoan", json!([DEED, 1000])).unwrap();
        let asked = file(s).unwrap().cure.0;
        act(s, "paydownLoan", json!([DEED, 50_000])).unwrap();
        let now = file(s).unwrap().cure.0;
        assert!(asked - now >= 50_000.0, "${asked:.0} was asked, $50,000 was paid, and the notice asks for ${now:.0}");
        flush(s);
        act(s, "cureWorkout", json!([DEED])).unwrap();
        assert!((5e6 - s.cash.0 - now).abs() <= 1.0, "the notice asked for ${now:.0} and ${:.0} was taken", 5e6 - s.cash.0);
    });
}
/// The lender takes the building on its own bid: a guarantee pays the transfer tax and the costs of the sale, and no broker.
#[cfg_attr(test, test)]
fn no_broker_is_paid_when_the_lender_bids_its_own_loan() {
    town(|s| {
        plain(s);
        flush(s);
        let m = s.month.0;
        loan_mut(s).recourse = Some(true);
        if let Some(h) = s.holdings.get_mut(DEED) { h.mezz = None; }
        open(s, "balloon", "foreclosure", 0.0);
        s.workouts.as_mut().unwrap().get_mut(DEED).unwrap().saleM = Some(JsNum(m - 1.0));
        let value = 4e6;
        { let h = s.holdings.get_mut(DEED).unwrap(); (h.yrApprV, h.yrApprY) = (Some(JsNum(value)), Some(JsNum((m / 12.0).floor()))); }
        let owed = 1.2 * value;
        loan_mut(s).balance = JsNum(owed);
        lots::with_parcels(|p| auction::settle_foreclosures(s, p));
        assert!(s.holdings.get(DEED).is_none(), "the auction did not take the building");
        let sold = s.exits.last().unwrap().price.0;
        let billed: f64 = s.sponsor.events.last().unwrap().amount.0;
        let short = owed + sold - engine_rs::month::sale::auction_net(sold, s) - sold.max(value);
        assert!((billed - short).abs() <= 2.0, "sold at ${sold:.0}: ${billed:.0} was charged to the guarantee, and ${short:.0} is short");
    });
}
/// A lender never says it lends up to more of the value than its own max LTV.
#[cfg_attr(test, test)]
fn the_limit_named_is_the_limit_lent() {
    town(|s| for id in ["cordage", "harbor", "savings", "conduit"] {
        let p = quote::product_by_id(id).unwrap();
        for cond in ["standard", "worn"] {
            let (ltv, why) = playerquote::stated_ltv_why(s, &p, Some("multifamily"), Some(cond), quote::LossAt::default(), 1.0);
            let said: f64 = why[0].trim_start_matches("lends up to ").split('%').next().unwrap().parse().unwrap();
            let off = why.iter().find(|w| w.contains("less for repairs")).map_or(0.0, |w| w.split(' ').next().unwrap().parse().unwrap());
            assert!((said - off - 100.0 * ltv).abs() <= 1.0, "{id}, {cond}: max LTV {:.0}%: {}", 100.0 * ltv, why.join(", "));
            // bought last month for less than it is worth: held to its cost, and the lender's own share of value is still the one named
            let (_, why) = playerquote::stated_ltv_why(s, &p, Some("multifamily"), Some(cond), quote::LossAt::default(), 1.5);
            assert!(why[0].ends_with("on apartments"), "{id}, {cond}: {}", why.join(", "));
        }
    });
}
