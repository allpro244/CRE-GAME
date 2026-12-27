//! A firm that sells a building has to put the money somewhere (month/seller.rs `reinvests`). While it is meant to stay in
//! buildings, keeping one is weighed against another at the market's price, not against the return the firm asks of a new
//! deal. And any owner may do the work that pays on a building it keeps.
#![cfg(feature = "typed-state")]

use engine_rs::month::firmplans::{plan_values, PlanOpts};
use engine_rs::month::lots::{self, TownSnap};
use engine_rs::month::seller::{reinvests, seller_terms, SaleWhy};
use engine_rs::month::{appraise, dealview, land, mark, value, with_held};
use engine_rs::state::types::{AssetClass, PlanKind, Rival};
use engine_rs::state::{JsMap, JsNum, Nullable};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}
fn hold() {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
}

#[cfg_attr(test, test)]
fn what_it_asks_of_a_new_deal_does_not_make_it_sell() {
    hold();
    with_held(|s| {
        let s = &*s;
        let mk = land::market_of(&s.econ);
        let lp = value::LandPx::new(&s.econ, mk.as_ref());
        let (mut read, mut over, mut worse) = (0, 0, 0);
        lots::with_parcels(|p| {
            let snap = std::cell::RefCell::new(TownSnap::new(s, p));
            let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
            for r in s.rivals.iter().filter(|r| r.failedM.is_none() && r.mind.is_some() && r.homeBy.is_none() && r.sellByM.is_none()) {
                for bbl in r.bbls.iter().take(4) {
                    let Some(rec) = recs(bbl).filter(|x| x.class != AssetClass::Land && x.bldgArea.0 > 0.0) else { continue };
                    let v = appraise::conveyed_value(s, &lp, &rec, false, Some(mark::asset_grade(s, r, &rec)));
                    // the same firm with no debt and no gain, that `asks` more or less of a new deal, with a five year plan or none, `held` years in
                    let firm = |asks: f64, plan: bool, held: f64| {
                        let mut o = r.clone();
                        (o.debt, o.basis) = (JsNum(0.0), Some(JsNum(1e12)));
                        let m = o.mind.as_mut().unwrap();
                        m.premiumPp = JsNum(asks);
                        m.holdYears = if plan { Nullable::Val(JsNum(5.0)) } else { Nullable::Null };
                        o.deliveredM = None;
                        o.heldSince.get_or_insert_with(JsMap::new).set(bbl, JsNum(s.month.0 - 12.0 * held));
                        o
                    };
                    let least = |o: &Rival| { let t = seller_terms(s, &lp, &recs, o, &rec, bbl, v, SaleWhy::Voluntary, None, None); (t.reserve, t.in_use) };
                    for plan in [false, true] {
                        let (low, high) = (firm(4.0, plan, 1.0), firm(14.0, plan, 1.0));
                        assert!(reinvests(s, &low, bbl) && reinvests(s, &high, bbl));
                        let ((_, a), (_, b)) = (least(&low), least(&high));
                        if !(a > 0.0) { continue; }
                        // (what it would build on the site is still weighed at its own return, so a cleared site can be worth more to one)
                        assert!(b <= a * 1.001, "{}: asking more of new deals raised what {} is worth to it", r.name, rec.address);
                        if b > a * 0.98 { over += 1; }
                        read += 1;
                    }
                    // its plan up, the money goes back to its investors, and it sells for less
                    let (mid, up) = (firm(14.0, true, 1.0), firm(14.0, true, 5.0));
                    assert!(!reinvests(s, &up, bbl));
                    if least(&up).0 < least(&mid).0 { worse += 1; }
                }
            }
        });
        println!("{read} read, {over} worth the same whatever the firm asks, {worse} sold for less at the plan's end");
        assert!(read >= 40, "only {read} read");
        assert!(over as f64 >= 0.9 * read as f64, "{over} of {read} are worth the same to a firm that asks more of a new deal");
        assert!(worse as f64 >= 0.9 * read as f64 / 2.0, "{worse} of {} are sold for less once the plan is up", read / 2);
        Ok(())
    })
    .unwrap();
}

#[cfg_attr(test, test)]
fn an_owner_may_do_the_work_that_pays() {
    hold();
    with_held(|s| {
        let s = &*s;
        let mk = land::market_of(&s.econ);
        let lp = value::LandPx::new(&s.econ, mk.as_ref());
        let mut works = 0;
        lots::with_parcels(|p| {
            let mut snap = TownSnap::new(s, p);
            for r in s.rivals.iter().filter(|r| r.failedM.is_none()) {
                let Some(m) = &r.mind else { continue };
                if m.r#box.plans.contains(&PlanKind::Reposition) || !matches!(m.holdYears, Nullable::Null) { continue; }
                for bbl in r.bbls.iter() {
                    let Some(rec) = lots::resolve_rec(p, s, &mut snap, bbl).filter(|x| x.class != AssetClass::Land && x.bldgArea.0 > 0.0) else { continue };
                    let grade = mark::asset_grade(s, r, &rec);
                    let v = appraise::conveyed_value(s, &lp, &rec, false, Some(grade));
                    let Some(view) = dealview::deal_view(s, &lp, &rec, bbl, v, Some(grade), Some(mark::deed_cond_idx(s, r, &rec)), false, false, false, false) else { continue };
                    let has = |o: &PlanOpts| plan_values(s, r, &rec, Some(&view), o, false, None).iter().any(|x| x.plan == "reposition");
                    assert!(!has(&PlanOpts::default()), "{} buys {} to refit it, which is not what its money is for", r.name, rec.address);
                    if has(&PlanOpts { owner: true, reinvests: true, ..Default::default() }) { works += 1; }
                }
            }
        });
        println!("{works} buildings of owners that buy none to refit have work that pays");
        assert!(works >= 3, "{works}");
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    what_it_asks_of_a_new_deal_does_not_make_it_sell();
    an_owner_may_do_the_work_that_pays();
}
