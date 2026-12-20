//! Exercise the saved and founded paths on a real firm, including a live read across eviction.
#![cfg(feature = "typed-state")]

use engine_rs::month::{mind::{found_mind, mind_of}, with_held};
use std::io::Read;

#[cfg_attr(test, test)]
fn read_through_eviction() {
    let save = include_bytes!("../regress/conserve-550991-m000.state.json.gz");
    let mut json = String::new();
    flate2::read::GzDecoder::new(&save[..]).read_to_string(&mut json).unwrap();
    assert_eq!(engine_rs::state_hold(&json), "");
    with_held(|s| {
        let mut firm = s.rivals[0].clone();
        firm.mind = None;
        let expected = serde_json::to_vec(&found_mind(s, &firm)).unwrap();
        {
            let first = mind_of(s, &firm);
            assert!(std::ptr::eq(&*first, &*mind_of(s, &firm)));
            let mut other = firm.clone();
            for i in 0..4100 {
                other.id = format!("test-firm-{i}");
                let _ = mind_of(s, &other);
            }
            let fresh = mind_of(s, &firm);
            assert!(!std::ptr::eq(&*first, &*fresh));
            assert_eq!(serde_json::to_vec(&*first).unwrap(), expected);
            assert_eq!(serde_json::to_vec(&*fresh).unwrap(), expected);
        }
        firm.targetLtv.0 += 0.01;
        assert_eq!(serde_json::to_vec(&*mind_of(s, &firm)).unwrap(),
                   serde_json::to_vec(&found_mind(s, &firm)).unwrap());
        firm.mind = Some(found_mind(s, &firm));
        firm.mind.as_mut().unwrap().ltvMax.0 = 0.375;
        assert!(std::ptr::eq(&*mind_of(s, &firm), firm.mind.as_ref().unwrap()));
        Ok(())
    }).unwrap();
}

#[cfg(not(test))]
fn main() { read_through_eviction(); }
