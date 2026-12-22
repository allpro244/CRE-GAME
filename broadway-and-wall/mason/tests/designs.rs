//! Every design on lots of every size the game offers it (prototypes/street-block/godot/mason.gd FITS): it is drawn at each
//! level, keeps to its lot, has all its materials, stands as tall as it should, has nothing see-through in it close up, and
//! is lighter from afar. A design that stops here would leave a whole block of the city without its buildings.
use mason::{building, out, pyrand::Rand, Lot, DESIGNS};
#[path = "../src/look.rs"]
#[allow(dead_code)]
mod look;

/// (least side, most, floors from, to, how many times the least side it may be tall) of each design.
fn ranges() -> Vec<(String, [f64; 5])> {
    let gd = include_str!("../../prototypes/street-block/godot/mason.gd");
    let table = gd.split("const FITS := {").nth(1).expect("FITS").split("\n}").next().unwrap();
    table.split(']').filter_map(|e| {
        let (key, nums) = e.split_once(": [")?;
        let v: Vec<f64> = nums.split(',').map(|n| n.trim().parse().unwrap()).collect();
        Some((key.split('"').nth(1)?.to_string(), [v[0], v[1], v[2], v[3], *v.get(4).unwrap_or(&99.0)]))
    }).collect()
}

#[test]
fn every_design_fits_every_lot_it_is_offered() {
    let fits = ranges();
    let mut bad = Vec::new();
    for d in DESIGNS {
        let (_, [least, most, low, tall, slim]) = fits.iter().find(|f| f.0 == d.key).unwrap_or_else(|| panic!("{} is not in mason.gd FITS", d.key));
        let mut r = Rand::new(11);
        let (mut n, mut sum) = (0, [0usize; 3]);
        while n < 60 {
            let mut side = || (least * (most * 1.12 / least).powf(r.random()) * 20.0).round() / 20.0;
            let (w, dp) = (side(), side());
            let floors = (low * ((tall + 0.99) / low).powf(r.random())).floor();
            if w / dp > 6.0 || dp / w > 6.0 || floors * 3.6 > slim * w.min(dp) { continue }
            let lot = Lot { w, d: dp, floors: floors as u32, shape: 1 + (n % 3) as u8, ground: 1 + (n / 3 % 3) as u8 };
            for l in 0..3u8 {
                let at = format!("{} on {w} x {dp} m, {floors} floors, shape {} street {}, level {l}", d.key, lot.shape, lot.ground);
                let Ok(Some((m, _))) = std::panic::catch_unwind(|| building(d.key, lot, "", l)) else { bad.push(format!("{at}: stopped")); continue };
                let mut o = out::Out::default();
                o.put(&m, d.key, 1 + n % 3, out::Place::default());
                if !o.missing.is_empty() { bad.push(format!("{at}: no material for {:?}", o.missing)) }
                if m.pts.iter().flatten().any(|v| !v.is_finite()) { bad.push(format!("{at}: a corner is no number")) }
                let over = m.pts.iter().fold(0f64, |a, p| a.max(p[0].abs() - w / 2.0).max(p[1].abs() - dp / 2.0));
                if over > 1.75 { bad.push(format!("{at}: {over:.1} m over the lot line")) }
                let high = m.pts.iter().fold(0f64, |a, p| a.max(p[2]));
                if high < floors * 2.6 { bad.push(format!("{at}: only {high:.1} m tall")) }
                if l == 0 && n % 5 == 0 {
                    let h = look::holes(&o, &look::Cam { dist: 150.0, yaw: [40.0, 220.0][n / 5 % 2], pitch: 40.0, zoom: 1.0, size: 0, screen: 2560.0, eye: None });
                    if h > 0.004 { bad.push(format!("{at}: {:.1}% of it is see-through", h * 100.0)) }
                }
                sum[l as usize] += o.triangles();
            }
            n += 1;
        }
        println!("{}: triangles on average {} {} {}", d.key, sum[0] / n, sum[1] / n, sum[2] / n);
        if sum[1] > sum[0] / 2 || sum[2] > sum[0] / 5 { bad.push(format!("{}: the middle and far versions are too heavy: {sum:?} for {n}", d.key)) }
    }
    assert!(bad.is_empty(), "{} faults:\n{}", bad.len(), bad.join("\n"));
}
