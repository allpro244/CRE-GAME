//! A firm that keeps a building still owes the tax of the sale it puts off (month/seller.rs seller_terms_keeping), as a
//! private owner does (holderfloor.rs). So a gain raises the least it takes by less than the whole of today's tax.
#![cfg(feature = "typed-state")]

use engine_rs::month::lots::{self, TownSnap};
use engine_rs::month::seller::{gains_tax_on, seller_terms, SaleWhy};
use engine_rs::month::{appraise, land, value, with_held};
use engine_rs::state::types::AssetClass;
use engine_rs::state::JsNum;
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

#[cfg_attr(test, test)]
fn the_later_sale_owes_its_tax_too() {
    let table = inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"));
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m120.state.json.gz"))), "");
    with_held(|s| {
        let s = &*s;
        let mk = land::market_of(&s.econ);
        let lp = value::LandPx::new(&s.econ, mk.as_ref());
        let mut read = 0;
        lots::with_parcels(|p| {
            let snap = std::cell::RefCell::new(TownSnap::new(s, p));
            let recs = |b: &str| lots::resolve_rec(p, s, &mut snap.borrow_mut(), b);
            for r in s.rivals.iter().filter(|r| r.failedM.is_none()) {
                for bbl in r.bbls.iter().take(3) {
                    let Some(rec) = recs(bbl).filter(|x| x.class != AssetClass::Land && x.bldgArea.0 > 0.0) else { continue };
                    let mark = appraise::conveyed_value(s, &lp, &rec, false, None);
                    let least = |basis: f64| { let mut o = r.clone(); o.basis = Some(JsNum(basis)); let t = seller_terms(s, &lp, &recs, &o, &rec, bbl, mark, SaleWhy::Voluntary, None, None); (t, gains_tax_on(s, &lp, &o, bbl, Some(&rec), t.in_use)) };
                    // the same firm and building, with nothing to tax and with a large gain
                    let ((none, t0), (gain, t1)) = (least(1e12), least(1.0));
                    if t0 > 0.0 || !(t1 > 50_000.0) || !(none.reserve > 0.0) || none.reserve <= r.debt.0 { continue; }
                    let part = (gain.reserve - none.reserve) / t1;
                    assert!(part < 0.95, "{} counts {:.0}% of the tax on {} as if waiting ended it", r.name, part * 100.0, rec.address);
                    assert!(part > -0.05, "{}: a gain lowers what it takes for {}", r.name, rec.address);
                    read += 1;
                }
            }
        });
        println!("{read} buildings read");
        assert!(read >= 5, "only {read} buildings read");
        Ok(())
    })
    .unwrap();
}

#[cfg(not(test))]
fn main() {
    the_later_sale_owes_its_tax_too();
}
