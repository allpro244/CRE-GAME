//! What a lender checks before it lends, the same for you, the firms and the private owners: the building's leases, whether it
//! covers the coverage it must keep, what the closing leaves the borrower in cash, and a rate cap at the day's price.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::{balloon, buy, heldviews, holderlife, liquid, lots, owners, playerloans, playerquote::StabView, pricing, quote, ratecap, streetloans, with_held};
use engine_rs::state::types::{AssetClass, CityLoanCap, GameState, LoanBench, LoanCap, ParcelRecord};
use engine_rs::state::JsNum;
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn look<R>(f: impl FnOnce(&mut GameState) -> R) -> R { with_held(|s| Ok(f(s))).unwrap() }
fn touch() { heldviews::new_hold(); actions::drop_copy(); }
fn act(name: &str, a: Value) -> Result<(), String> {
    let t = actions::act_held(name, &a.to_string()).unwrap();
    let h: Value = serde_json::from_str(t.split('\u{1}').next().unwrap()).unwrap();
    h["err"].as_str().map_or(Ok(()), |e| Err(e.to_string()))
}
fn month() { let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0); assert!(r.starts_with("{\"at\":null"), "{}", &r[..r.len().min(200)]); }
/// The saved town in its tenth year: one building, with a First Harbor loan on it.
fn town() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    touch();
}
const DEED: &str = "1002870008";
/// The town's listed buildings, with what each would ask.
fn listed(s: &GameState) -> Vec<(ParcelRecord, f64)> {
    lots::with_parcels(|p| {
        let mut snap = lots::TownSnap::new(s, p);
        s.listings.iter().filter_map(|l| lots::resolve_rec(p, s, &mut snap, &l.bbl).map(|r| (r, l.ask.0))).filter(|x| x.0.class != AssetClass::Land && x.0.bldgArea.0 > 0.0).collect()
    })
}
fn bridge() -> quote::Product { quote::products().find(|p| p.bridge).unwrap() }
fn agency() -> quote::Product { quote::products().find(liquid::asks).unwrap() }

/// The leases took a little off your loan and nobody else's, and off yours only once the seller had shown them to you.
#[cfg_attr(test, test)]
fn the_leases_are_read_for_every_borrower() {
    town();
    look(|s| {
        s.cash = JsNum(9e8);
        let (mut cut, mut quoted) = (0, 0);
        for (rec, ask) in listed(s) {
            let read = balloon::read_of(s, &rec, Some("standard"));
            if !(read.kept < 1.0) { continue; }
            cut += 1;
            let pr = quote::product_by_id("harbor").unwrap();
            let lent = |r: quote::Reading| quote::street_quote(s, &pr, ask, ask * 0.07, Some(rec.class.as_str()), None, r).0;
            let (all, less) = (lent(Some("standard").into()), lent(read));
            assert!(all > 0.0 && (less - all * read.kept).abs() < 2.0, "{}: a firm is lent {less} of {all}, you are lent {}", rec.address, read.kept);
            // the same answer with the roll in your hands and without it
            let q = |s: &GameState| lots::with_parcels(|p| buy::buy_quote(&mut s.clone(), p, &rec.bbl, ask, "harbor", 1.0));
            let mut hidden = s.clone();
            hidden.approaches.remove(&rec.bbl);
            for l in hidden.listings.iter_mut().filter(|l| l.bbl == rec.bbl) { (l.roll, l.occ, l.cond, l.condIdx) = (None, None, None, None); }
            let q = q(&hidden);
            if q.principal > 0.0 { quoted += 1; assert!(q.hair < 1.0, "{}: the lender takes your word for the leases", rec.address); }
        }
        assert!(cut > 3 && quoted > 0, "{cut} buildings with leases worth a cut, {quoted} quoted");
    });
}

/// A bridge lender lent two thirds of the value once let on buildings with nothing left to let, and tested what it could not cover.
#[cfg_attr(test, test)]
fn a_bridge_loan_is_carried_by_the_plan_it_is_lent_on() {
    town();
    look(|s| {
        let p = bridge();
        let need = quote::required_dscr(s, &p, Some("standard"));
        for y in [0.03, 0.045, 0.06, 0.08] {
            let noi = 1e7 * y;
            let lent = |stab: Option<StabView>| quote::street_quote(s, &p, 1e7, noi, Some("office"), stab, Some("standard"));
            let (as_is, _) = lent(None);
            assert_eq!(lent(Some(StabView { noi_yr: noi, value: 1.3e7 })).0, as_is, "a plan that earns no more is no plan");
            let (planned, rate) = lent(Some(StabView { noi_yr: noi * 1.3, value: 1.3e7 }));
            assert!(planned >= as_is);
            let covers = noi * 1.3 / (planned * rate / 100.0);
            assert!(planned == 0.0 || covers >= need - 0.01, "{planned} at {rate}% on a plan that covers it {covers} times, {need} asked");
        }
        for p in quote::products().filter(|p| !p.mezz) {
            let (keeps, _) = playerloans::coverage_test(s, &p, 1.25, 1.1);
            assert!(keeps <= 1.1, "{} closes a loan at 1.10x and asks {keeps} of it from then on", p.id);
            for closed in [1.046, 0.867] {
                let (keeps, _) = playerloans::coverage_test(s, &p, 1.25, closed);
                assert!(keeps <= closed, "{} closes a loan at {closed}x and asks {keeps} of it from then on", p.id);
            }
        }
    });
}

/// A $10M apartment loan closed with $1,000 left in the bank.
#[cfg_attr(test, test)]
fn the_agency_asks_for_nine_months_of_payments_in_hand() {
    town();
    let id = agency().id;
    let quote_at = |b: &str, px: f64| look(|s| lots::with_parcels(|p| buy::buy_quote(&mut s.clone(), p, b, px, id, 1.0)));
    look(|s| { s.cash = JsNum(9e8); s.fund = None; });
    let found = look(|s| listed(s)).into_iter().find_map(|(r, px)| { let q = quote_at(&r.bbl, px); (q.principal > 0.0).then_some((r.bbl, px, q)) });
    let (b, px, q) = found.expect("an apartment building the agency lends on");
    // the cash that leaves `left` in hand and undrawn after this closing (what your bank lends moves with your cash)
    let cash_for = |left: f64| look(|s| lots::with_parcels(|p| (0..40).fold(q.equity, |cash, _| {
        let mut c = s.clone();
        c.cash = JsNum(cash);
        let mut snap = lots::TownSnap::new(&c, p);
        let mut dv = engine_rs::month::streetmonth::DeskViews::new(p);
        cash + (q.equity + left - engine_rs::month::credit::fundable_now(&mut c, &mut dv, p, &mut snap, true)) / 2.0
    })));
    let nine = 9.0 * quote::monthly_payment(q.principal, q.rate_pct, agency().amort_years);
    let (poorly, enough) = (cash_for(nine * 0.4), cash_for(nine * 1.1));
    look(|s| s.cash = JsNum(poorly)); touch();
    let poor = quote_at(&b, px);
    assert_eq!((poor.principal, poor.bind), (0.0, "cash"));
    assert!((poor.cash_short - nine * 0.6).abs() < nine * 0.1, "{} short of {nine}, with {} of it", poor.cash_short, nine * 0.4);
    let why = act("executePurchase", json!([b, px, id, true, 1])).unwrap_err();
    assert!(why.contains("9 months of debt service") && why.contains('$'), "{why}");
    look(|s| s.cash = JsNum(enough)); touch();
    assert!(quote_at(&b, px).principal > 0.0, "nine months in hand and no loan: {:?}", quote_at(&b, px).bind);
    // a private owner, and a firm with nothing to draw on
    look(|s| {
        let who = s.holderCash.as_ref().unwrap().keys().next().unwrap().to_string();
        let lends = |s: &GameState| streetloans::shop_offers(s, &who, &quote::Keeper::usual(&s.econ), 1e7, 7.5e5, 4e6, Some("multifamily"), Some("standard").into(), None).iter().find(|o| o.product == id).unwrap().principal;
        s.holderCash.as_mut().unwrap().set(&who, JsNum(1e6));
        assert!(lends(s) >= 4e6);
        s.holderCash.as_mut().unwrap().set(&who, JsNum(1000.0));
        assert_eq!(lends(s), 0.0, "an owner with $1,000");
        let r = s.rivals.iter_mut().find(|r| r.failedM.is_none()).unwrap();
        (r.cash, r.uncalled, r.distributed, r.debt) = (JsNum(1e6), None, None, JsNum(1e12));
        let who = r.id.clone();
        assert_eq!(liquid::to_firm(s, &who, &agency(), 4e6, 6.0, 4.0e6), 4e6);
        s.rivals.iter_mut().find(|r| r.id == who).unwrap().cash = JsNum(1000.0);
        assert_eq!(liquid::to_firm(s, &who, &agency(), 4e6, 6.0, 4.0e6), 0.0, "a firm with $1,000");
    });
}

/// 1.25% of any loan, whatever the strike, the term and the rates.
#[cfg_attr(test, test)]
fn a_rate_cap_is_priced_from_rates() {
    town();
    look(|s| {
        s.econ.shortIndex = Some(JsNum(4.0));
        s.econ.indexRate = JsNum(4.0);
        let flat = ratecap::share(&s.econ, 5.0, 36.0);
        assert!(flat > 0.002 && flat < 0.02, "{flat}");
        assert!(ratecap::share(&s.econ, 4.0, 36.0) > flat && ratecap::share(&s.econ, 5.0, 12.0) < flat / 2.0);
        s.econ.indexRate = JsNum(6.0);
        assert!(ratecap::share(&s.econ, 5.0, 36.0) > flat * 1.5, "rates headed up");
        s.econ.indexRate = JsNum(4.0);
        // ten years in which the short rate moved four points a year
        for (i, h) in s.econ.history.iter_mut().enumerate() { h.policy = Some(JsNum(if i / 12 % 2 == 0 { 2.0 } else { 6.0 })); }
        assert!(ratecap::share(&s.econ, 5.0, 36.0) > flat * 1.5, "rates that move more");
    });
}

/// An owner whose loan falls due and who cannot pay for the new one's cap: the cap goes on the loan, as a firm's costs do, and no
/// more than the cap.
#[cfg_attr(test, test)]
fn an_owner_short_of_cash_has_its_cap_put_on_the_loan() {
    town();
    look(|s| {
        let m = s.month.0;
        // only the debt fund, which floats, is lending
        for l in s.lenders.as_mut().unwrap().iter_mut().filter(|l| l.name != bridge().lender) { l.failedM = Some(JsNum(m - 1.0)); }
        let found: Vec<_> = s.streetLoans.as_ref().unwrap().0.iter().map(|x| x.1.clone()).filter(|x| x.klass != "land" && x.balance.0 > 1e6 && x.arrearsMs.0 == 0.0 && x.balloonM.is_none() && x.share.is_none()).collect();
        let mut seen = 0;
        for mut x in found {
            let mut c = s.clone();
            // (it owes as much as it means to: one that owes less borrows more at the renewal, and pays for the cap out of that)
            let Some(aim) = lots::with_parcels(|p| owners::holder_by_id(&c, p, &x.holderId).map(|h| holderlife::holder_mind(&c, &h).ltv_target)) else { continue };
            if !(aim > 0.0) { continue; }
            (x.maturityM, x.balance) = (JsNum(m), JsNum((x.value.0 * aim).round()));
            c.holderCash.as_mut().unwrap().set(&x.holderId, JsNum(0.0));
            c.streetLoans.as_mut().unwrap().set(&x.bbl, x.clone());
            lots::with_parcels(|p| {
                let mut snap = lots::TownSnap::new(&c, p);
                let (econ, mk) = (c.econ.clone(), engine_rs::month::land::market_of(&c.econ));
                streetloans::roll_balloon(&mut c, p, &mut snap, &engine_rs::month::value::LandPx::new(&econ, mk.as_ref()), x.clone());
            });
            let now = c.streetLoans.as_ref().unwrap().get(&x.bbl).unwrap();
            if now.product != bridge().id || now.maturityM.0 <= m + 1.0 { continue; }
            seen += 1;
            let cost = ratecap::cost(&c.econ, x.balance.0, now.maturityM.0 - m);
            let cash = c.holderCash.as_ref().unwrap().get(&x.holderId).unwrap().0;
            assert!(cost > 0.0 && now.cap.is_some());
            assert!(cash > 0.0 || now.balance.0 == x.balance.0 + cost, "{} owed, {} after, a cap of {cost}", x.balance.0, now.balance.0);
            assert!(cash >= 0.0);
        }
        assert!(seen > 0, "no owner's loan was rolled by the debt fund");
    });
}

/// A cap ran out and the loan floated bare: the next one is bought at that day's price, by whoever owes the loan.
#[cfg_attr(test, test)]
fn the_next_cap_is_bought_when_the_last_runs_out() {
    town();
    let (p, over) = (bridge(), 3.0);
    let set = |rich: bool| look(|s| {
        let (m, short) = (s.month.0, pricing::short_index_of(&s.econ));
        let (strike, ends) = (JsNum(short + 1.0), JsNum(m + 24.0));
        let l = s.holdings.get_mut(DEED).unwrap().loan.val_mut().unwrap();
        (l.product, l.floating, l.bench, l.spread, l.maturityM, l.cap) = (p.id.into(), Some(true), Some(LoanBench::Short), JsNum(over), ends, Some(LoanCap { strike, expiresM: JsNum(m) }));
        s.cash = JsNum(if rich { 5e7 } else { 0.0 });
        if !rich { s.holdings.get_mut(DEED).unwrap().loan.val_mut().unwrap().balance = JsNum(9e8); }
        let gone = || Some(CityLoanCap { strike, expiresM: JsNum(m) });
        let (firm, deed) = { let x = s.cityLoans.as_mut().unwrap().0.iter_mut().find(|x| x.1.balance.0 > 1e6 && x.1.maturityM.0 > m + 24.0).unwrap(); let x = &mut x.1;
            (x.product, x.spread, x.cap) = (Some(p.id.into()), Some(JsNum(over)), gone()); (x.obligorId.clone(), x.bbl.clone()) };
        let r = s.rivals.iter_mut().find(|r| r.id == firm).unwrap();
        r.cash = JsNum(if rich { 5e7 } else { -1e9 });
        let x = &mut s.streetLoans.as_mut().unwrap().0.iter_mut().find(|x| x.1.balance.0 > 1e6 && x.1.maturityM.0 > m + 24.0 && x.1.arrearsMs.0 == 0.0).unwrap().1;
        (x.product, x.spread, x.cap) = (p.id.into(), Some(JsNum(over)), gone());
        let (who, lot) = (x.holderId.clone(), x.bbl.clone());
        s.holderCash.as_mut().unwrap().set(&who, JsNum(if rich { 5e7 } else { 0.0 }));
        (m, deed, lot)
    });
    let caps = |deed: &str, lot: &str| look(|s| (s.holdings.get(DEED).and_then(|h| h.loan.val()).and_then(|l| l.cap.as_ref().map(|c| c.expiresM.0)),
        s.cityLoans.as_ref().unwrap().get(deed).and_then(|x| x.cap.as_ref().map(|c| c.expiresM.0)), s.streetLoans.as_ref().unwrap().get(lot).and_then(|x| x.cap.as_ref().map(|c| c.expiresM.0))));
    let (m, deed, lot) = set(true); touch();
    month();
    let (you, firm, owner) = caps(&deed, &lot);
    assert_eq!(you, Some(m + 24.0), "yours runs to the loan's end");
    assert!(firm.is_some_and(|x| x > m + 1.0) && owner.is_some_and(|x| x > m + 1.0), "the firm's to {firm:?}, the owner's to {owner:?}");
    let told = look(|s| s.news.iter().find(|n| n.text.starts_with("Rate cap renewed")).map(|n| n.text.clone())).expect("the renewal is in the news");
    assert!(told.contains('$'), "{told}");
    town();
    let (_, deed, lot) = set(false); touch();
    month();
    assert_eq!(caps(&deed, &lot), (None, None, None), "nobody can pay for the next one");
}
