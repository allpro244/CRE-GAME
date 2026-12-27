//! What a private owner holds out for and what it reads its building at (month/holderfloor.rs, month/seller.rs): the work
//! it would really do and no more, and its site at what a builder would pay, as the appraisal has it.
#![cfg(feature = "typed-state")]

use engine_rs::month::{holderfloor as hf, land, lots, owners, seller, value, with_held};
use engine_rs::state::types::{AssetClass, SellerKind};
use std::io::Read;

fn inflate(data: &[u8]) -> String {
    let mut s = String::new();
    flate2::read::GzDecoder::new(data).read_to_string(&mut s).unwrap();
    s
}

#[test]
fn an_owner_counts_the_work_it_does_and_its_site_as_appraised() {
    assert!(engine_rs::parcels_load(&inflate(include_bytes!("../regress/town0.parcels-6a0d2a4c.json.gz"))).parse::<usize>().unwrap() > 0);
    assert!(!engine_rs::adjacency_load(&inflate(include_bytes!("../regress/town0.adjacency.json.gz"))).starts_with("error"));
    assert_eq!(engine_rs::state_hold(&inflate(include_bytes!("../regress/conserve-550991-m060.state.json.gz"))), "");
    with_held(|s| {
        let s = &*s;
        let mk = land::market_of(&s.econ);
        let lp = value::LandPx::new(&s.econ, mk.as_ref());
        lots::with_parcels(|p| {
            let mut snap = lots::TownSnap::new(s, p);
            let (mut idle, mut would_pay, mut sites) = (0, 0, 0);
            for (b, _) in &p.0 {
                if s.holdings.get(b).is_some() || s.rivals.iter().any(|r| r.bbls.iter().any(|x| x == b)) { continue; }
                let Some(rec) = lots::resolve_rec(p, s, &mut snap, b) else { continue };
                if rec.class == AssetClass::Land || !(rec.bldgArea.0 > 0.0) { continue; }
                let Some(h) = owners::holder_of(s, p, &mut snap, b).filter(|h| h.kind != SellerKind::Lender) else { continue };
                let Some((view, read)) = hf::holder_view(s, &lp, &rec, b, Some(&h.id)) else { continue };
                // an owner that does no work on the building is worth no more keeping it for the work it leaves undone
                if !hf::does_works(s, &h, view.cond) {
                    let mut bare = view.clone();
                    bare.plant = None;
                    let (k, as_it_is) = (hf::holder_keep(s, &h, &rec, &view, Some(b), None).k, hf::holder_keep(s, &h, &rec, &bare, Some(b), None).k);
                    assert_eq!(k, as_it_is, "{b}: {} holds out for work it does not do", h.name);
                    idle += 1;
                    if !view.works(&s.econ).0.is_empty() { would_pay += 1; }
                }
                // the site under it, cleared, is worth no more than the lot's price or the builder's
                let mut lot = rec.clone();
                (lot.bldgArea.0, lot.class) = (0.0, AssetClass::Land);
                let site = value::land_appraisal_floor(&lp, &rec, &s.econ, 0.0, view.clearing);
                assert!(site <= lp.value(&rec).min(lp.builder(&lot)).max(0.0) + 1.0, "{b}");
                let standing = read.min(1.0);
                assert_eq!(seller::seller_read(s, &lp, &rec, &view, standing), if view.ground.pv > 0.0 { standing } else { site.max(standing) }, "{b}");
                if site > 0.0 && site < value::wreck_cost(rec.bldgArea.0, s.econ.costIdx.0).max(0.0) + lp.value(&rec) * 0.8 { sites += 1; }
            }
            // (it is a test of something: owners with work that would pay, and sites a builder pays less for than the lot's price)
            assert!(idle >= 50 && would_pay >= 20 && sites >= 5, "{idle} owners that do no work, {would_pay} with work that would pay, {sites} sites under the lot's price");
        });
        Ok(())
    }).unwrap();
}
