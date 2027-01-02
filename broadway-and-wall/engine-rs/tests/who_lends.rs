//! Who makes the loan. A borrower weighs all that a loan costs it: signing for it, and paying it down with money it has a
//! better use for. And the apartment agency lends no more in a year than its regulator lets it.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::{aptcap, dealview, heldviews, lenderfile, lenders, pricing, quote, rivaldebt, streetloans, tables as T, with_held};
use engine_rs::state::types::{CityLoanStatus, GameState, Lender, StreetLoanStatus};
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::io::Read;

const AGENCY: &str = "Keystone Agency Finance";
const HARBOR: &str = "First Harbor Bank";

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
/// The saved town in its tenth year, from before the agency's year was kept.
fn town() {
    town_at(include_bytes!("../regress/conserve-550991-m120.state.json.gz"));
}
fn town_at(saved: &[u8]) {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(saved)), "");
    heldviews::new_hold(); actions::drop_copy();
}
fn ask(name: &str, a: Value) -> Value {
    let t = actions::call_held(name, &a.to_string(), true).unwrap();
    serde_json::from_str(t.split('\u{1}').nth(1).unwrap()).unwrap()
}
fn of<'a>(s: &'a GameState, name: &str) -> &'a Lender { s.lenders.as_ref().unwrap().iter().find(|l| l.name == name).unwrap() }
fn of_mut<'a>(s: &'a mut GameState, name: &str) -> &'a mut Lender { s.lenders.as_mut().unwrap().iter_mut().find(|l| l.name == name).unwrap() }
fn month(s: &mut GameState) { lenders::tick_lenders(s); s.month = JsNum(s.month.0 + 1.0); }
fn year(s: &GameState) -> (f64, f64, f64) { let y = of(s, AGENCY).yearCap.as_ref().unwrap(); (y.cap.0, y.made.0, y.town.0) }
fn signed(id: &str) -> bool { ["harbor", "savings", "savings25", "harborFloat", "savingsFloat", "land", "tideLand"].contains(&id) }
fn p(id: &str) -> quote::Product { quote::product_by_id(id).unwrap() }

/// A loan you sign for costs you what its own lender expects to lose on it, and one you do not costs you nothing for it. So
/// the bank that wins a small loan loses a large one to a lender that asks for no signature.
#[cfg_attr(test, test)]
fn signing_costs_what_the_lender_expects_to_lose() {
    town();
    look(|s| {
        month(s);
        let v = 2e7;
        let cost = |s: &GameState, id: &str, ltv: f64, klass: &str| quote::guarantee_of(s, &p(id), ltv * v, v, Some(klass));
        for pr in quote::products().filter(|x| !x.mezz) {
            let klass = if pr.classes == "multifamily" { "multifamily" } else { "office" };
            for ltv in [0.4, 0.57, 0.7] {
                let (g, lost) = (cost(s, pr.id, ltv, klass), quote::loan_el(s, &pr, ltv, Some(klass), 0.0));
                if !signed(pr.id) { assert_eq!(g, 0.0, "{} has no guarantee", pr.id); continue; }
                if let Some(lost) = lost { assert!((g - lost).abs() < 1e-12, "{} at {ltv}: {g} where the bank expects to lose {lost}", pr.id); } else { assert!(g > 0.0, "{}", pr.id); }
            }
        }
        for id in ["harbor", "savings", "savings25"] { assert!(cost(s, id, 0.7, "office") > cost(s, id, 0.57, "office") && cost(s, id, 0.57, "office") > cost(s, id, 0.4, "office"), "{id}"); }
        // the same building and borrower, First Harbor's loan a fifth of a point cheaper than the best without a signature
        let mut who = |ltv: f64| {
            let usual = quote::Keeper::usual(&s.econ);
            let offers = |s: &GameState| quote::desk_quotes_for(s, v, v * 0.09, Some("office"), None, Some("good"), &usual, ltv * v);
            let bare = |s: &GameState, q: &quote::DeskQuote| q.rate_pct - s.econ.indexRate.0 + q.over - q.signed;
            let free = offers(s).iter().filter(|q| !signed(q.product) && quote::product_by_id(q.product).is_some_and(|x| !x.floating)).map(|q| bare(s, q)).fold(f64::INFINITY, f64::min);
            let bank = offers(s).iter().find(|q| q.product == "harbor").map(|q| bare(s, q)).unwrap();
            let px = s.econ.deskPx.as_mut().unwrap().get_mut(HARBOR).unwrap();
            px.opex = JsNum(px.opex.0 + free - 0.2 - bank);
            offers(s).into_iter().find(|q| q.product == "harbor" || !signed(q.product) && !p(q.product).floating).unwrap().product
        };
        assert_eq!(who(0.3), "harbor", "a small loan");
        assert_ne!(who(0.65), "harbor", "a large one");
    });
}

/// Paying a loan down costs what the same payments cost against a loan that only pays interest, at the owner's own return.
#[cfg_attr(test, test)]
fn paying_down_costs_what_the_money_would_earn() {
    town();
    look(|s| {
        let prem = [None, Some(3.0), Some(14.0)];
        for pr in quote::products().filter(|x| !x.mezz) { for hold in [3.0, 10.0] { for prem in prem {
            let rate = 6.5;
            let own = (1.0 + (dealview::equity_base(&s.econ) + prem.unwrap_or(9.0)) / 100.0).powf(1.0 / 12.0) - 1.0;
            let n = (f64::min(hold, pr.term_m / 12.0) * 12.0) as usize;
            // month by month: what it pays over the interest-only loan's, and what it then does not owe
            let level = quote::monthly_payment(1.0, rate, pr.amort_years);
            let (mut owed, mut cost, mut at, mut a_year) = (1.0, 0.0, 1.0, 0.0);
            for m in 0..n {
                let interest = owed * rate / 1200.0;
                let pays = if (m as f64) < pr.io_m { interest } else { level };
                at /= 1.0 + own;
                cost += (pays - rate / 1200.0) * at;
                a_year += at / 12.0;
                owed += interest - pays;
            }
            cost = 100.0 * (cost - (1.0 - owed) * at) / a_year;
            let said = quote::over_of(s, &pr, rate, &quote::Keeper::of(&s.econ, hold, prem), 0.0);
            assert!((said.principal - cost).abs() < 1e-6, "{} kept {hold} years: {} where the payments say {cost}", pr.id, said.principal);
            if n as f64 <= pr.io_m { assert_eq!(said.principal, 0.0, "{}", pr.id); } else { assert!(said.principal > 0.0, "{}", pr.id); }
        } } }
        // money that earns no more than the loan charges loses nothing in it
        let even = quote::over_of(s, &p("harbor"), 6.5, &quote::Keeper::of(&s.econ, 10.0, Some(100.0 * ((1.0 + 0.065f64 / 12.0).powi(12) - 1.0) - dealview::equity_base(&s.econ))), 0.0);
        assert!(even.principal.abs() < 1e-9, "{}", even.principal);
    });
}

/// You, a firm and a private owner are weighed by the same sum, and the page that quotes a loan shows its parts.
#[cfg_attr(test, test)]
fn the_page_and_the_street_weigh_a_loan_alike() {
    town();
    let all = look(|s| {
        s.cash = JsNum(9e8); s.fund = None;
        let who = quote::Keeper::of(&s.econ, T::DIRECT_HOLD_Y, Some(8.0));
        for o in streetloans::shop_offers(s, "s1", &who, 1e7, 8.5e5, 5e6, Some("office"), Some("good").into(), None) {
            let g = quote::guarantee_of(s, &p(o.product), f64::min(5e6, o.principal), 1e7, Some("office"));
            assert!((o.over - quote::over_of(s, &p(o.product), o.rate_pct, &who, g).all()).abs() < 1e-3, "{}", o.product);
        }
        s.listings.iter().map(|l| (l.bbl.clone(), l.ask.0)).collect::<Vec<_>>()
    });
    heldviews::new_hold(); actions::drop_copy();
    let (ten, short) = look(|s| (s.econ.indexRate.0, pricing::short_index_of(&s.econ)));
    let (mut n, mut with) = (0, 0);
    for (b, px) in all { for id in ["harbor", "harborFloat", "savings", "pelican", "conduit", "agencyFixed"] {
        let q = ask("buyQuote", json!([b, px, id, 1]));
        if !(q["principal"].as_f64().unwrap_or(0.0) > 0.0) { continue; }
        n += 1;
        let part = |k: &str| q["over"][k].as_f64().unwrap();
        let sum = q["ratePct"].as_f64().unwrap() + part("fees") + part("principal") + part("guarantee") + part("floating");
        assert!((q["allInPct"].as_f64().unwrap() - sum).abs() < 0.006, "{b} {id}: {} all in, its parts come to {sum}", q["allInPct"]);
        assert_eq!(part("guarantee") > 0.0, signed(id), "{b} {id}");
        with += signed(id) as usize;
        // what the page ranks loans on is what the town ranks them on: the spread over the loan's own benchmark and what it costs besides
        let base = if p(id).floating { short } else { ten };
        assert!((q["allInPct"].as_f64().unwrap() - ten - (q["ratePct"].as_f64().unwrap() - base) - part("fees") - part("principal") - part("guarantee")).abs() < 0.006, "{b} {id}");
    } }
    assert!(n > 5 && with > 2, "{n} loans, {with} signed for");
}

/// The agency's year: a share of what the town lends on apartments in an ordinary one, raised when it lends more and never
/// cut, dearer as it runs short, and no loan past it. A new one starts in January.
#[cfg_attr(test, test)]
fn the_agency_lends_up_to_its_limit_and_no_further() {
    town();
    look(|s| {
        assert!(of(s, AGENCY).yearCap.is_none(), "an older save has no record of it");
        while s.month.0 % 12.0 != 3.0 { month(s); }
        month(s);
        let y = of(s, AGENCY).yearCap.clone().unwrap();
        let prices = s.econ.priceLevel.map_or(1.0, |v| v.0) * s.econ.cpi.map_or(1.0, |v| v.0);
        let usual = y.years.iter().map(|v| v.0).sum::<f64>() / y.years.len() as f64 * prices;
        assert!(usual > 0.0 && y.years.len() == 6);
        assert!((y.cap.0 - aptcap::SHARE * f64::max(usual, y.town.0)).abs() < 2.0, "{} on {usual} a year", y.cap.0);
        // a busier year than usual raises it, and a loan paid off does not bring it down
        of_mut(s, AGENCY).yearCap.as_mut().unwrap().town = JsNum(usual * 2.0);
        month(s);
        let raised = year(s).0;
        assert!((raised / (usual * 2.0 * aptcap::SHARE) - 1.0).abs() < 0.05, "{raised}");
        of_mut(s, AGENCY).yearCap.as_mut().unwrap().town = JsNum(0.0);
        month(s);
        assert_eq!(year(s).0, raised);
        // its rates: nothing on schedule, more as it gets ahead of the year
        let asks = |s: &GameState| pricing::live_spread(&pricing::desk_pricing(s, of(s, AGENCY)), "income", None);
        let at = |s: &mut GameState, used: f64| {
            let now = s.month.0;
            let y = of_mut(s, AGENCY).yearCap.as_mut().unwrap();
            y.made = JsNum(y.cap.0 * used);
            lenders::tick_lenders(s);
            assert_eq!(s.month.0, now);
            let near = of(s, AGENCY).yearCap.as_ref().unwrap().near.0;
            (asks(s), near)
        };
        let (slow, ahead, full) = (at(s, 0.2), at(s, 0.8), at(s, 1.0));
        assert_eq!(slow.1, 0.0);
        assert!(ahead.1 > 0.05 && ahead.1 < full.1, "{ahead:?} {full:?}");
        assert!((full.1 - 0.35).abs() < 1e-9 && (full.0 - slow.0 - 0.35).abs() < 0.02, "{slow:?} {full:?}");
        // no loan past it for a firm, a private owner or you
        let loan = 6e6;
        let firm = |s: &mut GameState| { let who = s.rivals[0].id.clone(); rivaldebt::pick_desk(s, &who, loan, 1.2e7, 9e5, rivaldebt::Ask { klass: Some("multifamily"), read: Some("good").into(), ..Default::default() }, None).unwrap().lender };
        let room = |s: &GameState| streetloans::room_of(s, AGENCY, "nobody", None, None);
        let yours = |s: &GameState| engine_rs::month::playerquote::concentration_room_why(s, &p("agencyFixed"), Some("multifamily"), None);
        assert!(aptcap::left(of(s, AGENCY)) == 0.0 && room(s) == 0.0);
        let (_, left, _, held) = yours(s);
        assert!(left == 0.0 && held.as_ref().is_some_and(|h| h.0 == "year" && h.1.contains("January")), "{held:?}");
        // (cheapest by far, and still not the lender)
        s.econ.deskPx.as_mut().unwrap().get_mut(AGENCY).unwrap().fund = JsNum(-1.0);
        of_mut(s, AGENCY).parentCall = None;
        assert_ne!(firm(s), AGENCY);
        assert!(of(s, AGENCY).parentCall.is_none(), "it asked its parent for money it may not lend");
        of_mut(s, AGENCY).yearCap.as_mut().unwrap().made = JsNum(0.0);
        of_mut(s, AGENCY).yearCap.as_mut().unwrap().cap = JsNum(1e9);
        assert_eq!(firm(s), AGENCY);
        // a loan it already has is no way round it: paid off, that is capital to lend again and none of the year's limit
        let renewed = |s: &mut GameState| {
            let (who, bbl) = (s.rivals[0].id.clone(), s.rivals[0].bbls[0].clone());
            let mut x = s.cityLoans.as_ref().unwrap().0.iter().next().unwrap().1.clone();
            (x.bbl, x.lender, x.obligorId, x.klass, x.product) = (bbl.clone(), AGENCY.into(), who, "multifamily".into(), Some("agencyFixed".into()));
            (x.balance, x.share, x.heldBy) = (JsNum(loan), None, None);
            s.cityLoans.as_mut().unwrap().set(&bbl, x);
            rivaldebt::renew_row(s, 0, &bbl, loan, 1.2e7, 9e5, None, Some("good").into()).expect("somebody renews it");
            s.cityLoans.as_ref().unwrap().get(&bbl).unwrap().lender.clone()
        };
        assert_eq!(renewed(s), AGENCY);
        let open = of(s, AGENCY).yearCap.clone();
        of_mut(s, AGENCY).yearCap.as_mut().unwrap().cap = JsNum(loan);
        assert!(aptcap::left(of(s, AGENCY)) == 0.0);
        assert_ne!(renewed(s), AGENCY);
        of_mut(s, AGENCY).yearCap = open;
        // (a loan that closes is off what is left at once, not at the month's end)
        let was = aptcap::left(of(s, AGENCY));
        lenderfile::note_borrowed(s, AGENCY, 1e7);
        assert_eq!(aptcap::left(of(s, AGENCY)), was - 1e7);
        // January: the year just closed joins the record, and the count starts again
        while s.month.0 % 12.0 != 0.0 { month(s); }
        let (was, town_lent) = (of(s, AGENCY).yearCap.as_ref().unwrap().years.clone(), year(s).2);
        month(s);
        let y = of(s, AGENCY).yearCap.clone().unwrap();
        assert!(y.made.0 == 0.0 && y.town.0 == 0.0 && y.near.0 == 0.0 && y.years.len() == 6 && y.years[..5] == was[1..]);
        assert!(y.years[5].0 * prices >= town_lent * 0.5, "{} closed with {town_lent} lent", y.years[5].0);
        // and it is kept in the save
        let text = serde_json::to_string(s).unwrap();
        assert_eq!(serde_json::from_str::<GameState>(&text).unwrap().lenders, s.lenders);
    });
    // A quiet decade can leave most of the cap unused. Check the same town
    // early in its growth as well, and enforce the limit in every full year.
    let mut most = 0.0;
    for saved in [&include_bytes!("../regress/conserve-550991-m120.state.json.gz")[..], &include_bytes!("../regress/conserve-550991-m012.state.json.gz")[..]] {
        town_at(saved);
        for m in 0..30 {
            assert!(engine_rs::month_run_held(r#"{"prologue":true}"#, 0).starts_with("{\"at\":null"));
            let used = look(|s| { let y = of(s, AGENCY).yearCap.as_ref().unwrap(); (y.made.0 + y.since.0) / y.cap.0 });
            // (the record starts inside a year that had no limit)
            if m < 12 { continue; }
            assert!(used <= 1.0 + 1e-6, "{used} of it, month {m}");
            most = f64::max(most, used);
        }
    }
    assert!(most > 0.5, "{most}");
}

/// A bank with next to nothing left writes no loan: with $3 left, First Harbor wrote a loan of $3. And an owner repays what
/// nobody will lend on again, as a firm does, if it has the money.
#[cfg_attr(test, test)]
fn no_loan_is_smaller_than_the_smallest() {
    town();
    let owes = 60_000.0;
    let due = look(|s| {
        lenders::tick_lenders(s);
        let (firm, owner) = (s.rivals.iter().find(|r| r.failedM.is_none()).unwrap().id.clone(), "nobody");
        let room = |s: &GameState| [rivaldebt::desk_rooms(s, &firm, false)[s.lenders.as_ref().unwrap().iter().position(|l| l.name == HARBOR).unwrap()], streetloans::room_of(s, HARBOR, owner, None, None), rivaldebt::reach_you(s, HARBOR, 1e9, None)];
        for (left, some) in [(3.0, false), (60_000.0, false), (5e6, true)] {
            let now = { let l = of(s, HARBOR); l.capital.0 / rivaldebt::target_capital(HARBOR) - l.promised.map_or(0.0, |v| v.0) };
            of_mut(s, HARBOR).book = JsNum(now - left);
            for (who, r) in ["a firm", "an owner", "you"].iter().zip(room(s)) { assert_eq!(r > 0.0, some, "${left} left, and {r} for {who}"); }
        }
        // two owners' loans falling due with a little still owed on a building that earns nothing, each its owner's only one
        let loans = &s.streetLoans.as_ref().unwrap().0;
        let due: Vec<(String, String)> = loans.iter().filter(|(_, x)| x.klass != "land" && x.arrearsMs.0 == 0.0 && x.value.0 > 1e6 && loans.iter().filter(|(_, y)| y.holderId == x.holderId).count() == 1)
            .take(2).map(|(b, x)| (b.to_string(), x.holderId.clone())).collect();
        assert_eq!(due.len(), 2);
        if s.month.0 % 3.0 == 0.0 { s.month = JsNum(s.month.0 + 1.0); }
        for l in s.lenders.as_mut().unwrap().iter_mut() { l.failedM = Some(s.month); }
        for (i, (bbl, who)) in due.iter().enumerate() {
            let x = s.streetLoans.as_mut().unwrap().get_mut(bbl).unwrap();
            (x.balance, x.maturityM, x.extensions) = (JsNum(owes), JsNum(s.month.0), Some(JsNum(2.0)));
            s.holderCash.as_mut().unwrap().set(who, JsNum(if i == 0 { 5e5 } else { 0.0 }));
            // (the reserve it keeps: nothing it has goes home this month)
            let f = s.holderCfads.as_mut().unwrap().get_mut(who).unwrap();
            (f.cfads, f.cap) = (JsNum(0.0), JsNum(1e6));
        }
        due
    });
    engine_rs::month::lots::with_parcels(|p| look(|s| {
        streetloans::tick_street_loans(s, p);
        let left = |b: &str| s.streetLoans.as_ref().unwrap().get(b).cloned();
        assert!(left(&due[0].0).is_none(), "an owner with $500,000 left ${owes} unpaid: {:?}", left(&due[0].0).map(|x| (x.lender, x.balance.0, x.balloonM.is_some())));
        let cash = s.holderCash.as_ref().unwrap().get(&due[0].1).unwrap().0;
        assert!((4.3e5..4.5e5).contains(&cash), "and has the rest: {cash}");
        let other = left(&due[1].0).expect("an owner without the money still owes it");
        assert!(other.balloonM.is_some() && other.balance.0 >= owes * 0.99, "in default: {} of {owes}", other.balance.0);
    }));
}

/// The loans the town opens with are their banks' own: a bank's capital is set from all it has lent, and only what is over
/// its limit on one borrower is with other banks. (First Harbor kept $1.6M of the $122M it had lent the private owners, and
/// opened with the capital of a bank that size.)
#[cfg_attr(test, test)]
fn a_bank_opens_with_the_loans_it_has_made() {
    town();
    look(|s| {
        s.streetLoans = None;
        for (_, x) in s.cityLoans.as_mut().unwrap().0.iter_mut() { x.share = None; }
        for l in s.lenders.as_mut().unwrap().iter_mut() { (l.namedOnly, l.failedM, l.capital, l.book) = (None, None, JsNum(2e6), JsNum(2e7)); }
    });
    engine_rs::month::lots::with_parcels(|p| look(|s| {
        streetloans::tick_street_loans(s, p);
        assert!(s.streetLoans.as_ref().unwrap().0.iter().all(|(_, x)| x.share.is_none()), "nothing is sold on a capital that is not set yet");
        lenders::tick_lenders(s);
        for name in [HARBOR, "Alden Savings & Trust"] {
            let (mut lent, mut kept) = (0.0, 0.0);
            // (a loan in trouble cannot be sold)
            let mut by: std::collections::BTreeMap<String, f64> = Default::default();
            for (_, x) in &s.streetLoans.as_ref().unwrap().0 { if x.lender == name { lent += x.balance.0; let k = rivaldebt::kept(x.balance.0, x.share); kept += k; if x.status == StreetLoanStatus::Current { *by.entry(x.holderId.clone()).or_default() += k; } } }
            for (_, x) in &s.cityLoans.as_ref().unwrap().0 { if x.lender == name && x.heldBy.is_none() { lent += x.balance.0; let k = rivaldebt::kept(x.balance.0, x.share); kept += k; if x.status == CityLoanStatus::Current { *by.entry(x.obligorId.clone()).or_default() += k; } } }
            let (l, limit) = (of(s, name), rivaldebt::name_limit(s, of(s, name)));
            assert!(lent > 2e7 && kept > lent * 0.5, "{name} lent {lent} and keeps {kept}");
            assert!(l.capital.0 > lent * 0.08, "{name}'s capital, {}, is that of a bank that lent {lent}", l.capital.0);
            for (who, k) in by { assert!(k <= limit * 1.01, "{name} holds {k} of {who}'s, and its limit is {limit}"); }
        }
    }));
}
