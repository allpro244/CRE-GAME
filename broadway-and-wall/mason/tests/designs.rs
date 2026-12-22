//! Every design on lots of every size the game offers it (prototypes/street-block/godot/mason.gd FITS): it is drawn at each
//! level, keeps to its lot, has all its materials, stands as tall as it should, has nothing see-through in it close up, and
//! is lighter from afar. A design that stops here would leave a whole block of the city without its buildings.
use mason::{building, fit, out, parts, pyrand::Rand, Lot, Spec, DESIGNS};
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

const SLIM: f64 = 5.0; // mason.gd: the most a design is as long as it is wide

#[test]
fn every_design_fits_every_lot_it_is_offered() {
    let fits = ranges();
    let mut bad = Vec::new();
    for d in DESIGNS {
        let (_, [least, most, low, tall, slim]) = fits.iter().find(|f| f.0 == d.key).unwrap_or_else(|| panic!("{} is not in mason.gd FITS", d.key));
        let mut r = Rand::new(11);
        let (mut n, mut sum) = (0, [0usize; 3]);
        while n < 60 {
            let mut side = || (least * (most / least).powf(r.random()) * 20.0).round() / 20.0;
            let (w, dp) = (side(), side());
            let floors = (low * ((tall + 0.99) / low).powf(r.random())).floor();
            if w / dp > SLIM || dp / w > SLIM || floors * 3.6 > slim * w.min(dp) { continue }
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
        // (what a whole city of it costs: the most the middle and far versions have on average, and that each is the lighter one)
        if sum[1] > 16_000 * n || sum[2] > 3_500 * n || sum[1] * 3 > sum[0] * 2 || sum[2] * 4 > sum[0] { bad.push(format!("{}: the middle and far versions are too heavy: {sum:?} for {n}", d.key)) }
    }
    assert!(bad.is_empty(), "{} faults:\n{}", bad.len(), bad.join("\n"));
}

/// Wedges, long lots and an L, in metres: what a design leaves free of each is planted, and a long one has several of it.
#[test]
fn odd_lots_are_filled() {
    let lots: [(&str, &[[f64; 2]], usize); 6] = [
        ("a triangle", &[[0.0, 0.0], [38.0, 2.0], [9.0, 33.0]], 1), ("a wedge", &[[0.0, 0.0], [46.0, 0.0], [46.0, 9.0], [0.0, 30.0]], 1),
        ("a leaning lot", &[[0.0, 0.0], [24.0, 0.0], [35.0, 28.0], [11.0, 28.0]], 1), ("an L", &[[0.0, 0.0], [44.0, 0.0], [44.0, 15.0], [16.0, 15.0], [16.0, 24.0], [0.0, 24.0]], 1),
        ("a long lot", &[[0.0, 0.0], [130.0, 0.0], [130.0, 22.0], [0.0, 22.0]], 2), ("a whole block", &[[0.0, 0.0], [105.0, 0.0], [105.0, 78.0], [0.0, 78.0]], 2),
    ];
    let mut bad = Vec::new();
    for (key, [_, most, low, tall, slim]) in ranges() {
        if mason::design(&key).is_none() { continue }
        for (name, ring, several) in lots {
            let s = fit::seat(ring, &[], 0.15).unwrap();
            let yards = fit::rest(ring, &s.quad, 16.0, 2.6);
            let n = parts(s.w, s.d, most.min(s.w.min(s.d) * SLIM));
            let floors = low.max(tall.min(6.0)).min((slim * s.w.min(s.d) / 3.6 / n[1] as f64).max(low)) as u32;
            let spec = Spec { key: key.clone(), lot: Lot { w: s.w, d: s.d, floors, shape: 2, ground: 1 }, parts: n, yards: yards.clone(), at: out::Place { quad: Some((s.w, s.d, s.quad)), ..Default::default() }, ..Default::default() };
            let at = format!("{key} on {name}");
            if n[0] * n[1] < several { bad.push(format!("{at}: {n:?} buildings")) }
            let left = 1.0 - s.fill - yards.iter().map(|y| fit::area(y)).sum::<f64>() / fit::area(ring);
            if s.fill < 0.6 || left > 0.05 { bad.push(format!("{at}: covers {:.2}, {left:.2} is left bare", s.fill)) }
            let mut was = usize::MAX;
            for l in 0..3u8 {
                let o = mason::draw(std::slice::from_ref(&spec), l);
                if !o.missing.is_empty() { bad.push(format!("{at}: no material for {:?}", o.missing)) }
                let far = o.solid.v.iter().map(|v| { let q = [v[0] as f64, -v[2] as f64]; if fit::inside(ring, q) { 0.0 } else { (0..ring.len()).map(|i| { let (a, b) = (ring[i], ring[(i + 1) % ring.len()]); let (x, y) = (b[0] - a[0], b[1] - a[1]); let t = (((q[0] - a[0]) * x + (q[1] - a[1]) * y) / (x * x + y * y)).clamp(0.0, 1.0); (q[0] - a[0] - t * x).hypot(q[1] - a[1] - t * y) }).fold(f64::MAX, f64::min) } }).fold(0.0, f64::max);
                if !(far <= 2.2) { bad.push(format!("{at}, level {l}: {far:.1} m over the lot line")) }
                if o.triangles() >= was { bad.push(format!("{at}, level {l}: no lighter than from closer by")) }
                was = o.triangles();
            }
        }
    }
    assert!(bad.is_empty(), "{} faults:\n{}", bad.len(), bad.join("\n"));
}

/// Every design has a gold line that goes round most of it, on its walls and not in the air: round a tower that steps back,
/// on the tops of its larger parts.
#[test]
fn the_gold_line_follows_the_walls() {
    let mut bad = Vec::new();
    for (key, [_, _, low, tall, _]) in ranges() {
        if mason::design(&key).is_none() { continue }
        for floors in [low.max(2.0), tall.min(24.0)] { for (shape, ground) in [(1, 1), (2, 2), (3, 3)] {
            let (w, d) = (23.4, 33.4);
            let (m, _) = building(&key, Lot { w, d, floors: floors as u32, shape, ground }, "", 2).unwrap();
            let top = m.pts.iter().fold(0.0f64, |a, p| a.max(p[2]));
            let runs = mason::crest::crest(&m, w, d);
            let long: f64 = runs.iter().flat_map(|r| r.windows(2)).map(|s| (s[1][0] - s[0][0]).hypot(s[1][1] - s[0][1])).sum();
            let (round, corners) = (long / (2.0 * (w + d)), runs.iter().map(|r| r.len()).sum::<usize>());
            let at = format!("{key} shape {shape}, {floors} floors");
            println!("{at}: {:.0}% round, {} runs, {corners} points, lowest {:.0} m of {top:.0}", round * 100.0, runs.len(), runs.iter().flatten().fold(f64::MAX, |a, p| a.min(p[2])));
            if round < if floors > 10.0 { 0.3 } else { 0.6 } || corners > 400 { bad.push(format!("{at}: {:.0}% round, {corners} points", round * 100.0)) }
            if runs.iter().flatten().any(|p| p[2] < 1.7 || p[2] > top + 0.01 || p[0].abs() > w / 2.0 + 0.6 || p[1].abs() > d / 2.0 + 0.6) { bad.push(format!("{at}: off its walls")) }
        } }
    }
    assert!(bad.is_empty(), "{}", bad.join("\n"));
}
