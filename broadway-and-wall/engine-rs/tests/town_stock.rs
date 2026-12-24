//! A town's stock is what stands in it (creation/mod.rs stock_from_parcels), a class it has little of included.
#![cfg(feature = "typed-state")]

use engine_rs::creation::stock_from_parcels;
use engine_rs::state::{types::ParcelRecord, JsMap, PARCELS};
use std::io::Read;

#[cfg_attr(test, test)]
fn a_thin_class_is_counted_not_topped_up() {
    assert_eq!(1, 2, "broken on purpose: proof that engine-tests goes red, removed before merging");
    let mut table = String::new();
    flate2::read::GzDecoder::new(&include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz")[..]).read_to_string(&mut table).unwrap();
    assert!(engine_rs::parcels_load(&table).parse::<usize>().unwrap() > 0);
    let town: JsMap<ParcelRecord> = PARCELS.with(|p| p.borrow().clone()).expect("no parcels");
    // the same town with a handful of its sheds left
    let (mut sheds, mut thin) = (JsMap::new(), JsMap::new());
    for (b, r) in town.0.iter() {
        let has = r.class.as_str() == "industrial" || r.mix.as_ref().is_some_and(|m| m.get("industrial").is_some_and(|v| v.0 > 0.0));
        if has {
            if r.class.as_str() != "industrial" || r.mix.is_some() || sheds.0.len() >= 14 { continue; }
            sheds.set(b, r.clone());
        }
        thin.set(b, r.clone());
    }
    let get = |m: &JsMap<ParcelRecord>, k: &str| stock_from_parcels(m).get(k).unwrap().0;
    let (stand, counted) = (get(&sheds, "industrial"), get(&thin, "industrial"));
    let all: f64 = ["office", "retail", "multifamily", "industrial"].iter().map(|k| get(&thin, k)).sum();
    println!("{} sheds of {stand:.0} sf, counted as {counted:.0} in a town of {all:.0}", sheds.0.len());
    assert!(stand > 150_000.0 && stand < 0.06 * all, "the test town has {stand:.0} sf of sheds in {all:.0}");
    assert_eq!(counted, stand);
}

#[cfg(not(test))]
fn main() {
    a_thin_class_is_counted_not_topped_up();
}
