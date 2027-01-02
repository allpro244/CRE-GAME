//! The unitized walls keep one street entrance, even on a broad curved corner.
//! Finish changes ride on vertex colours. They must not split the glass batch
//! or move the floor lines the property view uses.
use mason::{building, mats, out, Lot};

const WALLS: [&str; 7] = ["radius", "champagne", "graphite", "porcelain", "stonegrid", "loggia", "pleats"];

#[test]
fn a_single_lobby_on_the_straight_front() {
    for key in WALLS {
        let lot = Lot { w: 38.0, d: 30.0, floors: 22, ..Lot::default() };
        for level in 0..3 {
            let (_, info) = building(key, lot, "", level).unwrap();
            assert_eq!(info.doors.len(), 1, "{key} at level {level}: {:?}", info.doors);
        }
    }
}

#[test]
fn one_glass_batch_through_the_height_range() {
    for key in WALLS {
        let finishes = mats::of(key).unwrap().len();
        assert_eq!(finishes, 6);
        for (w, d, floors, shape, ground) in [
            (12.0, 26.0, 4, 1, 2),
            (72.0, 27.0, 10, 3, 3),
            (38.0, 30.0, 22, 1, 1),
            (43.0, 31.0, 42, 2, 1),
            (36.0, 32.0, 68, 2, 2),
            (28.0, 28.0, 80, 3, 1),
        ] {
            let lot = Lot { w, d, floors, shape, ground, ..Lot::default() };
            let mut costs = [0; 3];
            for level in 0..3 {
                let (m, info) = building(key, lot, "", level).unwrap();
                assert_eq!(info.foot.floors, 1);
                assert_eq!(info.foot.z, 5.4);
                assert_eq!(info.foot.each, 3.65);
                for finish in 1..=finishes {
                    let mut out = out::Out::default();
                    out.put(&m, key, finish, out::Place::default());
                    let context = format!("{key} {floors} floors level {level} finish {finish}");
                    assert!(out.missing.is_empty(), "{context}: {:?}", out.missing);
                    assert_eq!(out.glass.len(), 1, "{context}");
                    if finish == 1 {
                        costs[level as usize] = out.triangles();
                    }
                    assert_eq!(out.triangles(), costs[level as usize], "{context}");
                }
            }
            assert!(costs[0] > costs[1] && costs[1] > costs[2], "{key} {floors} floors: {costs:?}");
        }
    }
}
