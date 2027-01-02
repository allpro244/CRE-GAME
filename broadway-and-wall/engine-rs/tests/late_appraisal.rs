//! A stale January mark used to copy the entire city every time a buyer
//! asked about it. Check allocation volume, independent of CPU and CI load.
//! This test has its own executable and is its only test.
#![cfg(feature = "typed-state")]

use engine_rs::month::{self, credit, lots, mark, streetmonth::DeskViews, value::LandPx};
use std::alloc::{GlobalAlloc, Layout, System};
use std::io::Read;
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};

struct Meter;
static BYTES: AtomicUsize = AtomicUsize::new(0);
#[global_allocator]
static METER: Meter = Meter;

// SAFETY: both operations forward the caller's unchanged pointer and layout
// to the same system allocator. The counter itself performs no allocations.
unsafe impl GlobalAlloc for Meter {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        BYTES.fetch_add(layout.size(), Relaxed);
        unsafe { System.alloc(layout) }
    }
    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        unsafe { System.dealloc(ptr, layout) }
    }
}

fn fixture(bytes: &[u8]) -> String {
    let mut out = String::new();
    flate2::read::GzDecoder::new(bytes)
        .read_to_string(&mut out)
        .unwrap();
    out
}

#[test]
fn buyers_get_the_live_price_without_copying_the_city() {
    engine_rs::parcels_load(&fixture(include_bytes!(
        "../regress/town0.parcels-6a0d2a4c.json.gz"
    )));
    engine_rs::adjacency_load(&fixture(include_bytes!(
        "../regress/town0.adjacency.json.gz"
    )));
    month::hold_json(&fixture(include_bytes!(
        "../regress/conserve-550991-m239.state.json.gz"
    )))
    .unwrap();
    month::with_held(|s| {
        lots::with_parcels(|p| {
            let b = "1002850009";
            let rec = lots::resolve_rec(p, s, &mut lots::TownSnap::new(s, p), b).unwrap();
            s.month.0 = 240.0;
            assert_eq!(s.holdings.get(b).unwrap().yrApprY.unwrap().0, 19.0);
            for left in [13., 12., 1., 0.] {
                s.holdings.get_mut(b).unwrap().tenants[0].endM.0 = s.month.0 + left;
                let h = s.holdings.get(b).unwrap();
                let lp = LandPx::new(&s.econ, None);
                let start = BYTES.load(Relaxed);
                let mut copy = s.clone();
                let city = BYTES.load(Relaxed) - start;
                let full = credit::live_holding_value(&mut copy, &mut DeskViews::new(p), &rec, h);
                let start = BYTES.load(Relaxed);
                let read = mark::deed_value(s, &lp, &rec);
                let bytes = BYTES.load(Relaxed) - start;
                assert_eq!(
                    read.to_bits(),
                    full.to_bits(),
                    "lease with {left} months left"
                );
                // Debug builds deliberately double-check a fast read on a copy.
                if !cfg!(debug_assertions) && (left > 12. || left == 0.) {
                    assert!(
                        bytes < city / 2,
                        "one mark allocated {bytes} bytes vs a city of {city}"
                    );
                }
            }
            // Put a retail lease inside the renewal window. A low bid is limited by
            // price even if no tenant renews. A high one needs the real mark.
            s.holdings.get_mut(b).unwrap().tenants[0].endM.0 = 249.;
            let h = s.holdings.get(b).unwrap();
            let full = credit::live_holding_value(&mut s.clone(), &mut DeskViews::new(p), &rec, h);
            assert!(full > 0.);
            let id = s.rivals[0].id.clone();
            let start = BYTES.load(Relaxed);
            drop(std::hint::black_box(s.clone()));
            let city = BYTES.load(Relaxed) - start;
            for price in [full * 0.1, full * 0.99, full, full * 1.4] {
                let h = s.holdings.get_mut(b).unwrap();
                h.sale = Some(serde_json::from_value(serde_json::json!({
                    "ask": price, "listedM": 238,
                    "bids": [{"name":"Test", "firmId":id, "price":price, "credibility":1, "note":""}]
                })).unwrap());
                let cheque = |s: &engine_rs::state::types::GameState| {
                    month::room::contracted_equity(s, &|key| (key == b).then(|| rec.clone()), &s.rivals[0], None)
                };
                let start = BYTES.load(Relaxed);
                let fresh = cheque(s);
                let bytes = BYTES.load(Relaxed) - start;
                if !cfg!(debug_assertions) && price < full * 0.5 {
                    assert!(bytes < city / 2, "price-limited bid allocated {bytes} bytes");
                }
                let h = s.holdings.get_mut(b).unwrap();
                h.yrApprY.as_mut().unwrap().0 = 20.;
                h.yrApprV.as_mut().unwrap().0 = full;
                assert_eq!(fresh.to_bits(), cheque(s).to_bits(), "bid of {price} against {full}");
                if price > full {
                    // Check this buyer actually borrows against the appraisal.
                    // Always using the bid would change its cheque.
                    s.holdings.get_mut(b).unwrap().yrApprV.as_mut().unwrap().0 = price;
                    assert_ne!(fresh.to_bits(), cheque(s).to_bits());
                }
                s.holdings.get_mut(b).unwrap().yrApprY.as_mut().unwrap().0 = 19.;
            }
        });
        Ok(())
    })
    .unwrap();
}
