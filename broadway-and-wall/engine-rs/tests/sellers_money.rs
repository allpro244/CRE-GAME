//! WHO HAS TO SELL, WHO MAY BUY, AND WHAT EACH CAN WAIT FOR (docs/many-players, package W15): a fund past its buying years buys
//! nothing, a sale its owners have no wish to stop asks what a buyer pays, a lender that is covered waits for its money, a
//! building that lets asks a full building's price, and a firm goes by the debt it aims at.
#![cfg(feature = "typed-state")]

use engine_rs::actions;
use engine_rs::month::{appraise, bidder, bidround, firmplans, firmbills, holderlife, land, listings, lots, maturities, mind, owners, payout, room, stance, tapetalk, value, with_held};
use engine_rs::state::types::*;
use engine_rs::state::{JsNum, Nullable};
use serde_json::{json, Value};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
const YEAR_10: &[u8] = include_bytes!("../regress/conserve-550991-m120.state.json.gz");
fn town() -> GameState {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(YEAR_10)), "");
    with_held(|s| Ok(s.clone())).unwrap()
}
/// What a deed for sale is worth, and what the best buyer in town would pay for it today.
fn heard(s: &GameState, bbl: &str) -> (f64, f64) {
    lots::with_parcels(|p| {
        let mk = land::market_of(&s.econ).unwrap();
        let snap = std::cell::RefCell::new(lots::TownSnap::new(s, p));
        let lp = value::LandPx::new(&s.econ, Some(&mk));
        let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
        let rec = recs(bbl).unwrap();
        let mark = appraise::conveyed_value(s, &lp, &rec, true, None);
        let _books = room::room_memo_scope();
        (mark, bidround::forced_sale_ask(s, &lp, &recs, &rec, bbl, mark, firmplans::lot_of(s, &rec, &mk).as_ref()))
    })
}
fn reprice(s: &mut GameState) { lots::with_parcels(|p| listings::reprice_tape(s, p)) }
fn listing<'a>(s: &'a GameState, bbl: &str) -> &'a Listing { s.listings.iter().find(|l| l.bbl == bbl).expect("still for sale") }
/// Buildings private owners have for sale by choice, with tenants in them.
fn chosen(s: &GameState) -> Vec<String> {
    s.listings.iter().filter(|l| l.receiverFor.is_none() && l.sellerId.is_none() && l.halfBuilt.is_none() && l.distress != Some(true) && l.read.is_some() && l.roll.as_ref().is_some_and(|r| !r.is_empty())).map(|l| l.bbl.clone()).collect()
}

#[test]
fn a_fund_past_its_buying_years_buys_nothing() {
    let mut s = town();
    let funds: Vec<usize> = (0..s.rivals.len()).filter(|&i| s.rivals[i].failedM.is_none() && s.rivals[i].runOffM.is_none() && bidder::invest_end_m(&s, &s.rivals[i]).is_some()).collect();
    assert!(!funds.is_empty());
    let (mut open, mut closes) = (0, 0);
    for i in funds {
        s.rivals[i].fundEndM = None;
        let end = bidder::invest_end_m(&s, &s.rivals[i]).unwrap();
        s.month = JsNum(end - 1.0);
        if room::deal_room(&s, &s.rivals[i], None, None) > 0.0 { open += 1; }
        s.month = JsNum(end);
        assert_eq!(room::deal_room(&s, &s.rivals[i], None, None), 0.0, "{} still has room for a deal", s.rivals[i].name);
        assert!(!room::package_room(&s, &s.rivals[i], 1.0));
        // what it signed for before then it still closes on
        let mut t = s.clone();
        let (b, mut n) = (t.listings[0].bbl.clone(), json!({ "id": "x", "bbl": "", "via": "listing", "buyer": { "k": "firm", "id": s.rivals[i].id }, "seller": { "k": "holder", "id": "h" }, "openedM": end, "t0": end, "T": end, "clock": "listing", "A0": 1, "offers": [], "state": "psa" }));
        // (under the name the game gives a firm's talk on a deed)
        let id = tapetalk::firm_neg_id(&b, &s.rivals[i].id);
        (n["id"], n["bbl"]) = (json!(id), json!(b));
        t.negs.get_or_insert_with(engine_rs::state::JsMap::new).set(&id, serde_json::from_value(n).unwrap());
        if room::deal_room(&t, &t.rivals[i], Some(&b), None) > 0.0 { closes += 1; }
    }
    assert!(open > 0, "none could buy the month before either");
    assert!(closes > 0, "none could close on what it had signed for");
}

#[test]
fn an_estate_nobody_wants_to_keep_asks_what_a_buyer_pays() {
    let s = town();
    let (mut seen, mut over) = (0, 0);
    for b in chosen(&s) {
        let mut t = s.clone();
        let m = t.month.0;
        let l = t.listings.iter_mut().find(|l| l.bbl == b).unwrap();
        (l.distress, l.reason, l.listedM, l.read, l.askFactor) = (Some(true), Some(ListingReason::Estate), JsNum(m - 1.0), None, None);
        (l.ask, l.reserve) = (JsNum(1e9), Some(JsNum(0.0)));
        if let Some(x) = t.streetLoans.as_mut() { x.remove(&b); }
        reprice(&mut t);
        let (mark, pays) = heard(&t, &b);
        if !(pays > 0.0) { continue; }
        let ask = listing(&t, &b).ask.0;
        assert!(ask <= pays + 1000.0, "{b}: an estate asks {ask} where a buyer pays {pays}");
        if ask > mark + 1000.0 { over += 1; }
        seen += 1;
    }
    assert!(seen >= 3 && over == 0, "{seen} estates, {over} over the appraisal");
}

#[test]
fn a_lender_that_is_covered_waits_for_its_money() {
    let mut s = town();
    // a town whose builders and landlords have nothing in the bank
    for r in &mut s.rivals { r.cash = JsNum(0.0); r.uncalled = None; r.debt = r.aum.unwrap_or(JsNum(0.0)); }
    let (mut seen, mut waited) = (0, 0);
    for b in chosen(&s) {
        let mut t = s.clone();
        let m = t.month.0;
        let (mark, _) = heard(&t, &b);
        let l = t.listings.iter_mut().find(|l| l.bbl == b).unwrap();
        (l.distress, l.receiverFor, l.reason, l.holder, l.read, l.askFactor) = (Some(true), Some("cordage".into()), None, None, None, None);
        (l.listedM, l.ask, l.reserve, l.loanBasis) = (JsNum(m - 6.0), JsNum(0.05 * mark), Some(JsNum(0.0)), Some(JsNum(0.4 * mark)));
        let late = { let mut t = t.clone(); let l = t.listings.iter_mut().find(|l| l.bbl == b).unwrap(); l.listedM = JsNum(m - 600.0); l.expiresM = JsNum(m + 6.0); t };
        reprice(&mut t);
        assert!(listing(&t, &b).ask.0 >= 0.4 * mark, "{b}: worth {mark}, owed {}, asked at {}", 0.4 * mark, listing(&t, &b).ask.0);
        // while it waits it asks what the building is worth, not what pays its loan off: the cuts of two months from the fourth, no more
        if heard(&t, &b).1 < 0.4 * mark { waited += 1; assert!(listing(&t, &b).ask.0 > 0.9 * mark, "{b}: worth {mark}, nobody with the money, asked at {}", listing(&t, &b).ask.0); }
        // with nobody bidding at all, it is not thrown away for the debt
        let mut none = t.clone();
        for r in &mut none.rivals { r.failedM = Some(JsNum(1.0)); }
        none.listings.iter_mut().find(|l| l.bbl == b).unwrap().ask = JsNum(mark);
        reprice(&mut none);
        assert!(listing(&none, &b).ask.0 > 0.9 * mark, "{b}: worth {mark}, nobody bidding, asked at {}", listing(&none, &b).ask.0);
        // fifty years of interest later it is not covered, and takes what it can get
        let mut late = late;
        reprice(&mut late);
        assert!(listing(&late, &b).ask.0 < 0.4 * mark, "{b}: still holding out at {}", listing(&late, &b).ask.0);
        seen += 1;
    }
    assert!(seen >= 3 && waited >= 3, "only {seen}, {waited} of them waiting");
}

/// A fund that builds went on signing for other people's lots after its buying years, through its development team's own review.
#[test]
fn a_fund_past_its_buying_years_signs_for_no_lot() {
    let mut s = town();
    let m = s.month.0;
    let mut funds: Vec<(String, Vec<String>)> = Vec::new();
    for i in 0..s.rivals.len() {
        let r = &s.rivals[i];
        if r.failedM.is_some() || r.runOffM.is_some() || r.builderProf.is_some() { continue; }
        // a partnership with ten years to run, that builds and has the money
        let mut mind: FirmMind = (*mind::mind_of(&s, r)).clone();
        (mind.capital, mind.build) = (CapitalSource::OpportunityFund, BuildMode::ToSell);
        let r = &mut s.rivals[i];
        (r.mind, r.cash, r.debt, r.fundM, r.fundEndM, r.stressMs) = (Some(mind), JsNum(5e7), JsNum(0.0), Some(JsNum(m - 70.0)), Some(JsNum(m - 1.0)), None);
        funds.push((r.id.clone(), r.bbls.iter().cloned().collect()));
    }
    s.cityPlans = None;
    s.cash = JsNum(1e9);
    let year_10 = s;
    with_held(|s| { *s = year_10; Ok(()) }).unwrap();
    for _ in 0..4 {
        with_held(|s| { s.gameOver = Nullable::Null; Ok(()) }).unwrap();
        let r = engine_rs::month_run_held(r#"{"prologue":true}"#, 0);
        assert!(!r.starts_with("error"), "{}", &r[..r.len().min(200)]);
    }
    let s = with_held(|s| Ok(s.clone())).unwrap();
    assert!(funds.len() >= 5, "only {} funds", funds.len());
    let signed: Vec<String> = funds.iter().filter(|(id, had)| s.cityPlans.iter().flatten().any(|pl| pl.firmId.as_deref() == Some(id) && !had.contains(&pl.bbl))).map(|x| x.0.clone()).collect();
    assert!(signed.is_empty(), "{} of {} funds signed for a lot after their buying years: {signed:?}", signed.len(), funds.len());
}

#[test]
fn a_building_that_lets_while_it_is_for_sale_asks_a_full_buildings_price() {
    let s = town();
    let mut seen = 0;
    for b in chosen(&s) {
        let mut t = s.clone();
        reprice(&mut t);
        let Some(full) = t.listings.iter().find(|l| l.bbl == b).filter(|l| tapetalk::sells_on_plan(l, true)).map(|l| (l.ask.0, l.read.unwrap().0)) else { continue };
        // listed while it stood empty, at a third of the price; its tenants have signed since
        let mut t = s.clone();
        let l = t.listings.iter_mut().find(|l| l.bbl == b).unwrap();
        (l.roll, l.ask, l.read, l.reserve) = (Some(Vec::new()), JsNum((full.0 / 3.0).round()), Some(JsNum((full.1 / 3.0).round())), Some(JsNum((full.0 / 4.0).round())));
        reprice(&mut t);
        let l = listing(&t, &b);
        assert!(l.read.unwrap().0 > 0.8 * full.1 && l.ask.0 > 0.7 * full.0, "{b}: reads {} and asks {}, where full it reads {} and asks {}", l.read.unwrap().0, l.ask.0, full.1, full.0);
        seen += 1;
    }
    assert!(seen >= 3, "only {seen}");
}

/// A listing that is up runs on a month at a time while a firm's offer over the owner's lowest price stands. The owner reads the
/// building again each time: one signed on for a year at $740,000 while the appraisal went from $823,000 to $1.48M.
#[test]
fn an_owner_that_signs_on_for_another_month_asks_what_the_building_is_worth_then() {
    let s = town();
    let firm = s.rivals.iter().find(|r| r.failedM.is_none()).unwrap().id.clone();
    let mut seen = 0;
    for b in chosen(&s) {
        let mut t = s.clone();
        reprice(&mut t);
        let Some(now) = t.listings.iter().find(|l| l.bbl == b).filter(|l| tapetalk::sells_on_plan(l, true)).map(|l| (l.ask.0, l.read.unwrap().0)) else { continue };
        // its term is over, and what it read and asks is from when the building was worth a third as much
        let mut t = s.clone();
        let m = t.month;
        let l = t.listings.iter_mut().find(|l| l.bbl == b).unwrap();
        (l.expiresM, l.ask, l.read, l.reserve) = (m, JsNum((now.0 / 3.0).round()), Some(JsNum((now.1 / 3.0).round())), Some(JsNum((now.0 / 4.0).round())));
        l.listedM = JsNum(m.0 - 6.0);
        t.negs = None;
        let mut gone = t.clone();
        let n = json!({ "id": "x", "bbl": b, "via": "listing", "buyer": { "k": "firm", "id": firm }, "seller": { "k": "holder", "id": "h" }, "openedM": m.0, "t0": m.0, "T": m.0 + 2.0, "clock": "listing",
            "A0": now.0, "offers": [{ "m": m.0, "by": "buyer", "price": now.0 }], "state": "open", "priv": { "F": 0, "L": 0 } });
        t.negs.get_or_insert_with(engine_rs::state::JsMap::new).set("x", serde_json::from_value(n).unwrap());
        reprice(&mut t);
        let l = listing(&t, &b);
        assert_eq!(l.expiresM.0, m.0 + 1.0, "{b}: signs for one more month");
        assert!(l.read.unwrap().0 > 0.8 * now.1 && l.ask.0 > 0.6 * now.0, "{b}: reads {} and asks {}, where today it reads {} and asks {}", l.read.unwrap().0, l.ask.0, now.1, now.0);
        // with no offer it comes off the market
        reprice(&mut gone);
        assert!(!gone.listings.iter().any(|l| l.bbl == b), "{b}: still for sale with its term over and nobody bidding");
        seen += 1;
    }
    assert!(seen >= 3, "only {seen}");
}

#[test]
fn a_firm_in_arrears_wants_to_sell() {
    let s = town();
    let deeds: Vec<(usize, String)> = s.cityLoans.iter().flat_map(|x| &x.0).filter(|(_, x)| x.balance.0 > 0.0 && x.klass != "land" && x.klass != "construction")
        .filter_map(|(b, _)| Some((engine_rs::state::firm_of(&s.rivals, b)?, b.clone()))).filter(|(i, b)| s.rivals[*i].stressMs.is_none_or(|v| v.0 == 0.0) && !s.listings.iter().any(|l| &l.bbl == b)).take(60).collect();
    let ask = |s: &GameState, i: usize, b: &str| lots::with_parcels(|p| {
        let mk = land::market_of(&s.econ);
        let lp = value::LandPx::new(&s.econ, mk.as_ref());
        let rec = lots::resolve_rec_only(p, s, b).unwrap();
        stance::firm(s, &lp, &s.rivals[i], &rec, b, 1.3e7, 1e7)
    });
    let (mut seen, mut refused) = (0, 0);
    for (i, b) in deeds {
        let was = ask(&s, i, &b);
        let mut t = s.clone();
        let x = t.cityLoans.as_mut().unwrap().0.iter_mut().find(|x| x.0 == b).unwrap();
        (x.1.status, x.1.arrearsMs) = (CityLoanStatus::Workout, Some(JsNum(2.0)));
        let owed = x.1.balance.0;
        let now = ask(&t, i, &b);
        assert!(!now.why.refuses(), "{b}: behind on its loan and says {:?}", now.why);
        assert!(now.lowest <= 1e7_f64.max(owed * 1.2), "{b}: asks {} for what it reads at $10M, owing {owed}", now.lowest);
        if was.why.refuses() { refused += 1; }
        seen += 1;
    }
    assert!(seen >= 5 && refused > 0, "{seen} deeds, {refused} of them not for sale before");
}

#[test]
fn a_firm_buys_on_its_line_as_far_as_the_debt_it_aims_at() {
    let mut s = town();
    let mut some = 0;
    for i in 0..s.rivals.len() {
        let Some(aum) = s.rivals[i].aum.map(|x| x.0).filter(|x| *x > 0.0 && s.rivals[i].failedM.is_none()) else { continue };
        let aim = room::deal_ltv_cap(&s, &s.rivals[i]);
        assert!(room::room_of(&s, &s.rivals[i]) <= (aim * aum - s.rivals[i].debt.0).max(0.0) + 1.0, "{}", s.rivals[i].name);
        s.rivals[i].debt = JsNum(aum * (aim + 0.01));
        assert!(room::room_of(&s, &s.rivals[i]) <= 0.0, "{} at its target", s.rivals[i].name);
        s.rivals[i].debt = JsNum(0.0);
        if room::room_of(&s, &s.rivals[i]) > 0.0 { some += 1; }
    }
    assert!(some >= 3, "only {some} have a line at all");
}

#[test]
fn a_listed_company_cannot_live_on_bank_interest() {
    let mut s = town();
    // (the last month of a quarter, when firms pay out)
    s.month = JsNum(s.month.0 + 2.0);
    let i = (0..s.rivals.len()).find(|&i| s.rivals[i].failedM.is_none() && s.rivals[i].stressMs.is_none_or(|v| v.0 == 0.0) && s.rivals[i].extendedTo.is_none() && mind::mind_of(&s, &s.rivals[i]).capital.as_str() == "reit_listed"
        && s.month.0 - s.rivals[i].bornM.0 > 12.0 && !s.cityJobs.iter().flatten().any(|j| j.firmId.as_deref() == Some(s.rivals[i].id.as_str()))).expect("a listed company with nothing under way");
    let after = |cash: f64, born: f64| {
        let mut t = s.clone();
        (t.rivals[i].cash, t.rivals[i].bornM, t.rivals[i].ownRaisedM) = (JsNum(cash), JsNum(born), None);
        let aum = t.rivals[i].aum.unwrap().0;
        lots::with_parcels(|p| { let town = maturities::Town::new(&t, p); payout::rival_payout_month(&mut t, &town, i, aum) });
        t
    };
    let rents = s.rivals[i].markNoi.unwrap().0;
    let rich = after(40.0 * rents, s.rivals[i].bornM.0);
    let (left, paid) = (rich.rivals[i].cash.0, rich.rivals[i].distributed.map_or(0.0, |v| v.0) - s.rivals[i].distributed.map_or(0.0, |v| v.0));
    assert!(paid > 0.0 && 12.0 * firmbills::cash_interest_monthly(&rich, left) <= rents / 3.0 * 1.01, "{left} left in the bank beside {rents} of rent, {paid} paid out");
    // what it has only just raised it may still place
    assert!(after(40.0 * rents, s.month.0 - 3.0).rivals[i].cash.0 > 2.0 * left);
}

/// A death sets a new tax basis, and nobody bought anything.
#[test]
fn an_heir_did_not_just_buy_it() {
    let s = town();
    let (mut heirs, mut said) = (0, 0);
    lots::with_parcels(|p| {
        let mut sn = lots::TownSnap::new(&s, p);
        for b in p.0.iter().map(|x| x.0.clone()) {
            let Some(rec) = lots::resolve_rec(p, &s, &mut sn, &b) else { continue };
            let Some(h) = owners::holder_of(&s, p, &mut sn, &b).filter(|h| h.kind != SellerKind::Lender) else { continue };
            let held = s.month.0 - holderlife::owned_since_m(&s, &h, &rec, &b);
            if held > 36.0 && s.month.0 - holderlife::holder_basis_month(&s, &h, &b) < 36.0 { heirs += 1; }
        }
    });
    let act = |name: &str, args: Value| -> bool { let out = actions::act_held(name, &args.to_string()).unwrap(); let head: Value = serde_json::from_str(out.split('\u{1}').next().unwrap()).unwrap(); head["err"].is_null() };
    let lots: Vec<String> = lots::with_parcels(|p| p.0.iter().map(|x| x.0.clone()).collect());
    for b in lots.into_iter().filter(|b| engine_rs::state::firm_of(&s.rivals, b).is_none()).take(400) {
        if !act("approachOwner", json!([b])) { continue; }
        let a = with_held(|s| Ok(s.approaches.get(&b).cloned())).unwrap();
        if a.is_none_or(|a| a.no.as_deref() != Some("just_bought")) { continue; }
        said += 1;
        let held = with_held(|s| Ok(lots::with_parcels(|p| { let mut sn = lots::TownSnap::new(s, p); let rec = lots::resolve_rec(p, s, &mut sn, &b).unwrap(); let h = owners::holder_of(s, p, &mut sn, &b).unwrap(); s.month.0 - holderlife::owned_since_m(s, &h, &rec, &b) }))).unwrap();
        assert!(held < 36.0, "{b}: \"We only just bought it\", {held} months ago");
    }
    println!("{heirs} owners with a new tax date on an old building, {said} just bought");
}

/// Half the private owners said a flat no and kept back what would move them. One that only isn't looking to sell says it, to you
/// and to a competitor alike, at no less than before; a no with no price has a reason that holds it to the building.
#[test]
fn an_owner_not_looking_to_sell_says_what_it_would_take() {
    let s = town();
    let run = |t: &mut GameState, name: &str, args: Value| actions::offmarket::run(name, t, args.as_array().unwrap()).unwrap();
    let lots: Vec<String> = lots::with_parcels(|p| p.0.iter().map(|x| x.0.clone()).collect());
    let (mut priced, mut no, mut asked) = (Vec::new(), 0, 0);
    let mut t = s.clone();
    for b in lots {
        if run(&mut t, "approachOwner", json!([b])).err.is_some() { continue; }
        let a = t.approaches.get(&b).unwrap().clone();
        asked += 1;
        let Some(why) = a.no.clone() else { continue };
        let private = engine_rs::state::firm_of(&s.rivals, &b).is_none();
        if a.refused {
            assert!(["family", "just_bought", "mid_plan", "own_site"].contains(&why.as_str()), "{b}: a flat no, {why}");
            no += 1;
        } else {
            assert!(["content", "partners", "loss"].contains(&why.as_str()), "{b}: {why}");
            assert!(a.ask.is_some() && a.holds == Some(true), "{b}: {a:?}");
            // called again, its price still stands: it is no refusal
            assert!(run(&mut t, "approachOwner", json!([b])).err.unwrap().contains("still stands"), "{b}");
            priced.push((b, private));
        }
    }
    assert!(priced.len() >= 20 && no >= 10, "{asked} asked: {} say a price, {no} say no", priced.len());
    // a low counter costs nothing: it wasn't asking for one
    for (b, _) in priced.iter().take(10) {
        let was = t.approaches.get(b).unwrap().ask;
        assert!(run(&mut t, "counterOffMarket", json!([b, was.unwrap().0 * 0.5])).err.is_none());
        assert!(t.approaches.get(b).is_some_and(|a| !a.refused && a.ask == was), "{b}");
    }
    // a competitor who calls hears the same, but for what the owner adds for its hold on the block
    let told = t;
    let mut t = s.clone();
    lots::with_parcels(|p| for (b, _) in priced.iter().filter(|x| x.1).take(20) {
        let (rec, h) = { let mut sn = lots::TownSnap::new(&t, p); (lots::resolve_rec(p, &t, &mut sn, b).unwrap(), owners::holder_of(&t, p, &mut sn, b)) };
        let ans = engine_rs::month::deskcalls::owner_answers_call(&mut t, p, &rec, h.as_ref(), 0).unwrap();
        let yours = told.approaches.get(b).unwrap().reserve.unwrap().0 * (1.0 + stance::holdout(engine_rs::month::deskcalls::assemblage_pressure(&t, b, Some(0))));
        assert!(ans.ask.is_some() && (ans.reserve - yours).abs() <= 2000.0, "{b}: {ans:?}, and to you {yours}");
    });
}
