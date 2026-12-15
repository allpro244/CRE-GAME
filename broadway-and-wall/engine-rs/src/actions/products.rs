//! products.ts's reads the Build desk asks between months: layoutProduct, a product laid out on a lot (the site
//! plan the scheme picker filters products by). The arithmetic is the land path's (land/products.rs `layout`),
//! answered whole as a ProductSite.
//!
//! The product argument is the interface's PRODUCT_TYPES entry, passed whole; the arm reads its `key` and lays out
//! the table's own product (the interface passes no other). An unknown product answers null. Proved by
//! test/rs-action.mjs (test/rs-action/products.mjs, `read: true`).
use serde_json::{json, Value};
use crate::state::types::GameState;
use crate::land::products as P;
use super::{arg, num, Outcome};

/// The reads this module answers; None for a name it does not know.
pub fn run(name: &str, _s: &mut GameState, args: &[Value]) -> Option<Outcome> {
    Some(match name {
        // (p, lotSf, coverage?)
        "layoutProduct" => {
            let p = arg(args, 0).get("key").and_then(Value::as_str).and_then(P::index_of).map(|i| &P::PRODUCTS[i]);
            let site = p.and_then(|p| P::layout(p, num(args, 1), arg(args, 2).as_f64()));
            let ret = site.map_or(Value::Null, |x| json!({
                "gsf": x.gsf, "coverage": x.coverage, "pavedSf": x.paved_sf, "parkingSf": x.parking_sf, "courtSf": x.court_sf,
                "openSf": x.open_sf, "excessSf": x.excess_sf, "stalls": x.stalls, "doors": x.doors,
            }));
            Outcome { ret: Some(ret), ..Default::default() }
        }
        _ => return None,
    })
}
