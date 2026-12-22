//! What an estate with a tax bill takes for a building, and for a lot (month/holderfloor.rs, month/listings.rs).
#![cfg(feature = "typed-state")]

use engine_rs::month::negotiation::{seller_answer, SellerBook, StandingBid};
use engine_rs::month::{holderfloor as hf, land, listings, lots, owners, tapetalk, value, with_held};
use engine_rs::state::types::{AssetClass, GameState, Holder, HolderLifeState, ParcelRecord, SellerKind};
use engine_rs::state::{JsMap, JsNum};
use std::io::Read;

fn inflate(bytes: &[u8]) -> String {
    let mut text = String::new();
    flate2::read::GzDecoder::new(bytes).read_to_string(&mut text).unwrap();
    text
}

fn town(run: impl FnOnce(&mut GameState, &JsMap<ParcelRecord>)) {
    let parcels: JsMap<ParcelRecord> = serde_json::from_str(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).unwrap();
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| { run(s, &parcels); Ok(()) }).unwrap();
}

/// The deeds no firm, player or city holds whose record passes `want`.
fn private_deeds(s: &GameState, p: &JsMap<ParcelRecord>, want: impl Fn(&ParcelRecord) -> bool) -> Vec<String> {
    p.keys().filter(|b| {
        !s.listings.iter().any(|l| l.bbl == **b)
            && lots::resolve_rec_only(p, s, b).is_some_and(|r| want(&r) && owners::holder_of_rec(s, p, b, &r).is_some())
    }).map(String::from).collect()
}

const ESTATE: &str = "testEstate";

/// An estate holding `deeds` with nothing in the bank: a tax bill of `owed` left to pay out of twice that, due in `due_in` months.
/// `settled`: the executors distributed ten months after the death and the bill is still owed.
fn estate_on(s: &mut GameState, p: &JsMap<ParcelRecord>, deeds: &[String], owed: f64, due_in: f64, settled: bool) -> Holder {
    let mut h = owners::register(s, p).into_iter().find(|h| h.kind == SellerKind::Estate).expect("an estate on the register");
    h.id = ESTATE.into();
    s.retiredHolders.get_or_insert_with(Vec::new).push(h.clone());
    let (due, died) = (s.month.0 + due_in, s.month.0 + due_in - 21.0);
    for b in deeds {
        s.deedHolder.get_or_insert_with(JsMap::new).set(b, serde_json::from_value(serde_json::json!({ "id": ESTATE, "m": s.month.0 })).unwrap());
    }
    let mut life: HolderLifeState = serde_json::from_value(serde_json::json!({
        "gen": 0,
        "estate": { "diedM": died, "lettersM": died + 3.0, "taxDueM": died + 9.0, "distM": due + 60.0, "reason": "estate" },
        "levy": { "m": died, "taxUsd": 2.0 * owed, "nyUsd": 0, "commissionUsd": 0, "borrowed": 0, "sold": 0, "extendedM": due },
        "needs": [{ "dueM": due, "usd": owed, "ratePct": 0, "sinceM": due, "what": "estateTax", "to": "the treasury" }],
    })).unwrap();
    if settled {
        life.estate.as_mut().unwrap().doneM = Some(JsNum(died + 10.0));
        s.holderExit.get_or_insert_with(JsMap::new).set(ESTATE, JsNum(died + 10.0));
    }
    s.holderLife.get_or_insert_with(JsMap::new).set(ESTATE, life);
    s.holderCash.get_or_insert_with(JsMap::new).set(ESTATE, JsNum(0.0));
    h
}

fn floor_of(s: &GameState, p: &JsMap<ParcelRecord>, h: &Holder, bbl: &str) -> hf::Floor {
    let mk = land::market_of(&s.econ);
    let lp = value::LandPx::new(&s.econ, mk.as_ref());
    let mut snap = lots::TownSnap::new(s, p);
    let rec = lots::resolve_rec(p, s, &mut snap, bbl).unwrap();
    let (view, v) = hf::holder_view(s, &lp, &rec, bbl, Some(&h.id)).unwrap();
    hf::holder_floor(s, p, &mut snap, &lp, h, &rec, bbl, &view, v, None).unwrap()
}

#[cfg_attr(test, test)]
fn a_building_is_charged_only_the_interest_its_own_sale_stops() {
    town(|s, p| {
        let deeds: Vec<String> = private_deeds(s, p, |r| r.class == AssetClass::Office && r.bldgArea.0 > 0.0).into_iter().take(6).collect();
        assert_eq!(deeds.len(), 6, "too few offices to test an estate's book");
        // a thin market: three offices sold in the year with many listed, so the next is years away
        let month = s.month.0;
        let comps = s.comps.as_mut().unwrap();
        let mut one = comps[0].clone();
        comps.retain(|c| c.cls != "office" || c.m.0 <= month - 12.0);
        one.cls = "office".into();
        one.m = JsNum(month);
        comps.extend([one.clone(), one.clone(), one]);

        let h = estate_on(s, p, &deeds, 1.0, 10.0, false);
        let worth: f64 = deeds.iter().map(|b| floor_of(s, p, &h, b).k).sum();
        let owed = 0.5 * worth;
        for (due_in, settled) in [(10.0, false), (-6.0, false), (10.0, true), (-6.0, true)] {
            let h = estate_on(s, p, &deeds, owed, due_in, settled);
            for b in &deeds {
                let f = floor_of(s, p, &h, b);
                let e = f.estate.unwrap();
                assert!(e.months_to_sell > 24.0, "{} months to sell an office: not a thin market", e.months_to_sell);
                let note = s.streetLoans.as_ref().and_then(|l| l.get(b)).filter(|x| x.holderId == h.id).map_or(0.0, |x| x.balance.0);
                let months = if due_in > 0.0 { due_in } else { e.months_to_sell };
                let stops = owed.min(f.k - note) * e.rate_pct / 100.0 * months / 12.0;
                // the bill's charge against this building: what the floor nets under the keep value
                let charged = f.k + f.prepay - f.f * (1.0 - f.c);
                assert!(stops > 0.0 && stops < f.k && (charged - stops).abs() < 1.0, "{b}, worth {:.0}, due in {due_in} months, settled {settled}: charged {charged:.0} where its sale would stop {stops:.0} of interest", f.k);
                assert_eq!(e.tax.round(), owed.round(), "{b}: the floor reads a bill of {:.0} where {owed:.0} is left to pay", e.tax);
            }
        }
    });
}

#[cfg_attr(test, test)]
fn an_estate_lot_is_held_at_its_owners_own_belief() {
    town(|s, p| {
        let lots_: Vec<String> = private_deeds(s, p, |r| r.class == AssetClass::Land && r.lotArea.0 > 0.0).into_iter().take(12).collect();
        assert_eq!(lots_.len(), 12, "too few vacant lots to test");
        s.holderPend = Some(vec![serde_json::from_value(serde_json::json!({ "id": ESTATE, "m": s.month.0, "bbls": lots_, "distress": false, "kind": "estate" })).unwrap()]);
        listings::list_holder_exit(s, p);
        let mk = land::market_of(&s.econ);
        let lp = value::LandPx::new(&s.econ, mk.as_ref());
        let mut snap = lots::TownSnap::new(s, p);
        for b in &lots_ {
            let li = s.listings.iter().find(|l| l.bbl == *b).expect("the lot is listed");
            let rec = lots::resolve_rec(p, s, &mut snap, b).unwrap();
            let f = tapetalk::listing_reserve(li);
            let belief = listings::owner_ask_psf(&lp, &rec, s) * rec.lotArea.0;
            assert!((f - belief).abs() <= 500.0 && li.ask.0 >= f, "{b}: asks {}, takes {f}, and believes the lot is worth {belief:.0}", li.ask.0);
            // the listing's last month, when a seller with no floor takes whatever is bid
            let t_end = li.expiresM.0 - 1.0;
            let book = SellerBook { a0: li.ask.0, t0: li.listedM.0, t_end, f, rho: li.ask.0 };
            let answer = |price: f64| seller_answer(&book, t_end, &[StandingBid { id: "x".into(), price, ..Default::default() }]).0.iter().any(|m| m.kind == "accept");
            assert!(!answer(li.ask.0 * 0.1), "{b}: a tenth of the ask is taken in the last month");
            assert!(answer(li.ask.0), "{b}: the ask is refused");
        }
    });
}

#[cfg(not(test))]
fn main() {
    a_building_is_charged_only_the_interest_its_own_sale_stops();
    an_estate_lot_is_held_at_its_owners_own_belief();
}
