//! Every design on lots of every size the game offers it (prototypes/street-block/godot/mason.gd FITS, TOWERS): it is drawn at each
//! level, keeps to its lot, has all its materials, stands as tall as it should, has nothing see-through in it close up, and
//! is lighter from afar. A design that stops here would leave a whole block of the city without its buildings.
use mason::{building, fit, out, pyrand::Rand, Lot, Spec, Step, DESIGNS};
#[path = "../src/look.rs"]
#[allow(dead_code)]
mod look;

/// What a design can stand on: its least side and its most, from how many floors to how many, how many times its least side it
/// may be tall, how deep it is at least, and for a signature tower how many times as long as wide, and its least floors for
/// each metre of its middle side.
struct Range { key: String, least: f64, most: f64, low: f64, tall: f64, long: f64, slim: f64, deep: f64, stout: f64 }
impl Range {
    fn holds(&self, w: f64, d: f64, floors: f64) -> bool {
        w.max(d) <= w.min(d) * self.long && d >= self.deep && floors * 3.6 <= self.slim * w.min(d) && floors >= self.stout * (w * d).sqrt()
    }
    fn tower(&self) -> bool { self.stout > 0.0 }
}
fn ranges() -> Vec<Range> {
    let gd = include_str!("../../prototypes/street-block/godot/mason.gd");
    let rows = |name: &str| -> Vec<(String, Vec<f64>)> {
        let table = gd.split(&format!("const {name} := {{")).nth(1).expect(name).split("\n}").next().unwrap();
        table.split(']').filter_map(|e| {
            let (key, nums) = e.split_once(": [")?;
            Some((key.split('"').nth(1)?.to_string(), nums.split(',').filter_map(|n| n.trim().parse().ok()).collect()))
        }).collect()
    };
    let mut all: Vec<Range> = rows("FITS").into_iter().map(|(key, v)| Range { key, least: v[0], most: LONGEST, low: v[1], tall: v[2], long: 99.0, slim: *v.get(3).unwrap_or(&99.0), deep: *v.get(4).unwrap_or(&0.0), stout: 0.0 }).collect();
    all.extend(rows("TOWERS").into_iter().map(|(key, v)| Range { key, least: v[0], most: v[1], low: v[3], tall: v[4], long: v[2], slim: v[6] * 3.6, deep: 0.0, stout: v[5] }));
    all
}

const LONGEST: f64 = 190.0; // mason.gd: the longest lot there is
const USUAL: f64 = 50.0; // most lots of a town are shorter than this

#[test]
fn every_design_fits_every_lot_it_is_offered() {
    let fits = ranges();
    let mut bad = Vec::new();
    for d in DESIGNS {
        let f = fits.iter().find(|f| f.key == d.key).unwrap_or_else(|| panic!("{} is not in mason.gd FITS or TOWERS", d.key));
        let mut r = Rand::new(11);
        let (mut n, mut usual, mut sum) = (0, 0, [0usize; 3]);
        while n < 60 {
            // (three of four of the usual size, every fourth one long)
            let long = n % 4 == 3 && !f.tower();
            let mut side = |a: f64, b: f64| (a * (b / a).powf(r.random()) * 20.0).round() / 20.0;
            let (a, b) = if long { (side(f.least, USUAL), side(USUAL, f.most)) } else { (side(f.least, f.most.min(USUAL)), side(f.least, f.most.min(USUAL))) };
            let (w, dp) = if long && n % 8 == 3 { (b, a) } else { (a, b) };
            let floors = (f.low * ((f.tall + 0.99) / f.low).powf(r.random())).floor();
            if !f.holds(w, dp, floors) { continue }
            let lot = Lot { w, d: dp, floors: floors as u32, shape: 1 + (n % 3) as u8, ground: 1 + (n / 3 % 3) as u8, ..Lot::default() };
            for l in 0..3u8 {
                let at = format!("{} on {w} x {dp} m, {floors} floors, shape {} street {}, level {l}", d.key, lot.shape, lot.ground);
                let Ok(Some((m, _))) = std::panic::catch_unwind(|| building(d.key, lot, "", l)) else { bad.push(format!("{at}: stopped")); continue };
                let mut o = out::Out::default();
                o.put(&m, d.key, 1 + n / 9 % 6, out::Place::default());
                if !o.missing.is_empty() { bad.push(format!("{at}: no material for {:?}", o.missing)) }
                if m.pts.iter().flatten().any(|v| !v.is_finite()) { bad.push(format!("{at}: a corner is no number")) }
                let over = m.pts.iter().fold(0f64, |a, p| a.max(p[0].abs() - w / 2.0).max(p[1].abs() - dp / 2.0));
                if over > 1.75 { bad.push(format!("{at}: {over:.1} m over the lot line")) }
                let high = m.pts.iter().fold(0f64, |a, p| a.max(p[2]));
                if high < floors * 2.6 { bad.push(format!("{at}: only {high:.1} m tall")) }
                if l == 0 && n % 5 == 0 {
                    let h = look::holes(&o, &look::Cam { dist: 150.0, yaw: [40.0, 220.0][n / 5 % 2], pitch: 40.0, zoom: 1.0, size: 0, screen: 2560.0, eye: None }).0;
                    if h > 0.004 { bad.push(format!("{at}: {:.1}% of it is see-through", h * 100.0)) }
                }
                if !long { sum[l as usize] += o.triangles() }
            }
            n += 1;
            usual += !long as usize;
        }
        let n = usual;
        println!("{}: triangles on average {} {} {}", d.key, sum[0] / n, sum[1] / n, sum[2] / n);
        // (what a whole city of it costs: the most the middle and far versions have on average, and that each is the lighter one)
        // (a town has one of each signature tower)
        let most = if f.tower() { [30_000, 6_000] } else { [16_000, 3_500] };
        // (one that is light from close by has less to leave out)
        if sum[1] > most[0] * n || sum[2] > most[1] * n || sum[1] * 3 > sum[0] * 2 || sum[2] * 4 > sum[0] && sum[2] > 2_000 * n { bad.push(format!("{}: the middle and far versions are too heavy: {sum:?} for {n}", d.key)) }
    }
    assert!(bad.is_empty(), "{} faults:\n{}", bad.len(), bad.join("\n"));
}

/// A player's own steps: every design stands in them as one building of the same height, on its lot, whole, with a gold line,
/// and not much heavier than its plain block. Even steps, a low base, and a small top on nearly all of it.
#[test]
fn every_design_takes_the_players_steps() {
    let mut bad = Vec::new();
    for f in ranges().iter().filter(|f| !f.tower()) { for (w, d) in [(24.0f64, 34.0f64), (51.0, 15.6)] {
        let key = f.key.as_str();
        let floors = (f.tall.min(f.slim * w.min(d) / 3.6).min(16.0) as u32).max(2);
        // (its plain block in the shape its steps have)
        let lot = Lot { w, d, floors, shape: mason::design(key).unwrap().step.shape, ground: 1 + (floors % 3) as u8, ..Lot::default() };
        let deep = (w.min(d) - 7.2) / 2.0;
        let n = floors.min(5);
        let even = (1..=n).map(|i| Step::inset(lot, floors * i / n, deep * (i - 1) as f64 / (n - 1) as f64)).collect();
        for (name, steps) in [("even", even), ("base", vec![Step::inset(lot, 1, 0.0), Step::inset(lot, floors, deep)]), ("top", vec![Step::inset(lot, floors - 1, 0.0), Step::inset(lot, floors, deep)])] {
            let plain = Spec { key: key.into(), lot, ..Spec::default() };
            let own = Spec { steps, ..plain.clone() };
            let mut sum = [0; 3];
            for l in 0..3u8 {
                let at = format!("{key} on {w} x {d} m, {floors} floors, {name} steps, level {l}");
                let Ok(Some((m, _))) = std::panic::catch_unwind(|| own.made("", l)) else { bad.push(format!("{at}: stopped")); continue };
                let was = plain.made("", l).unwrap().0;
                let mut o = out::Out::default();
                o.put(&m, key, 1, out::Place::default());
                sum[l as usize] = o.triangles();
                if !o.missing.is_empty() { bad.push(format!("{at}: no material for {:?}", o.missing)) }
                let size = |m: &mason::mesh::Mesh| m.pts.iter().fold([0f64; 3], |a, p| [a[0].max(p[0].abs()), a[1].max(p[1].abs()), a[2].max(p[2])]);
                let (a, b) = (size(&m), size(&was));
                if a.iter().any(|v| !v.is_finite()) || a[0] > w / 2.0 + 1.75 || a[1] > d / 2.0 + 1.75 { bad.push(format!("{at}: over the lot line, {a:.1?}")) }
                // (a small top has a small crown)
                if (a[2] / b[2] - 1.0).abs() > 0.2 { bad.push(format!("{at}: {:.1} m tall, its plain block {:.1}", a[2], b[2])) }
                if l == 0 {
                    let mut plain = out::Out::default();
                    plain.put(&was, key, 1, out::Place::default());
                    // (more walls and more roofs: up to 2.2 times a light block, 1.6 times one that is heavy already)
                    let p = plain.triangles();
                    if o.triangles() > (p * 16 / 10).max((p * 22 / 10).min(40_000)).max(12_000) { bad.push(format!("{at}: {} triangles, its plain block {}", o.triangles(), plain.triangles())) }
                    for yaw in [40.0, 220.0] {
                        let h = look::holes(&o, &look::Cam { dist: 150.0, yaw, pitch: 40.0, zoom: 1.0, size: 0, screen: 2560.0, eye: None }).0;
                        if h > 0.004 { bad.push(format!("{at}: {:.1}% of it is see-through", h * 100.0)) }
                    }
                }
                if l == 2 && mason::crest::crest(&m, w, d).is_empty() { bad.push(format!("{at}: no gold line")) }
            }
            println!("{key} {w} x {d}, {floors} floors, {name}: {sum:?}");
        }
    } }
    assert!(bad.is_empty(), "{} faults:\n{}", bad.len(), bad.join("\n"));
}

/// Wedges, long lots and an L, in metres: what a design leaves free of each is planted.
#[test]
fn odd_lots_are_filled() {
    let lots: [(&str, &[[f64; 2]]); 6] = [
        ("a triangle", &[[0.0, 0.0], [38.0, 2.0], [9.0, 33.0]]), ("a wedge", &[[0.0, 0.0], [46.0, 0.0], [46.0, 9.0], [0.0, 30.0]]),
        ("a leaning lot", &[[0.0, 0.0], [24.0, 0.0], [35.0, 28.0], [11.0, 28.0]]), ("an L", &[[0.0, 0.0], [44.0, 0.0], [44.0, 15.0], [16.0, 15.0], [16.0, 24.0], [0.0, 24.0]]),
        ("a long lot", &[[0.0, 0.0], [130.0, 0.0], [130.0, 22.0], [0.0, 22.0]]), ("a whole block", &[[0.0, 0.0], [105.0, 0.0], [105.0, 78.0], [0.0, 78.0]]),
    ];
    let mut bad = Vec::new();
    for f in ranges() {
        let key = &f.key;
        if mason::design(key).is_none() { continue }
        for (name, ring) in lots {
            // (a signature tower stands upright, once, with low wings on the rest)
            let s = if f.tower() { fit::tower(ring, &[], 0.15, f.most, f.long) } else { fit::seat(ring, &[], 0.15) }.unwrap();
            if f.tower() && (s.w.min(s.d) < f.least || s.fill < 0.2) { continue } // (mason.gd SHAFT asks for more than that)
            let (wings, yards) = fit::wings(ring, &s.quad, &[], 0.15);
            let floors = if f.tower() { f.low.max(f.stout * (s.w * s.d).sqrt()).ceil() } else { f.low.max(f.tall.min(6.0)).min((f.slim * s.w.min(s.d) / 3.6).max(f.low)) } as u32;
            let spec = Spec { key: key.clone(), lot: Lot { w: s.w, d: s.d, floors, shape: 2, ground: 1, ..Lot::default() }, yards: yards.clone(), wings: wings.clone(), at: out::Place { quad: Some((s.w, s.d, s.quad)), ..Default::default() }, ..Default::default() };
            let at = format!("{key} on {name}");
            let left = 1.0 - s.fill - wings.iter().map(|w| fit::area(&w.quad)).sum::<f64>() / fit::area(ring) - yards.iter().map(|y| fit::area(y)).sum::<f64>() / fit::area(ring);
            if s.fill < if f.tower() { 0.2 } else { 0.6 } || left > 0.07 { bad.push(format!("{at}: covers {:.2}, {left:.2} is left bare", s.fill)) }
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

/// The owner, 2026-12-31, of a tower on an L with bushes on its leg: "Very annoying, most build shapes do this". Every design
/// stands on the legs of an L, a T, a U and a leaning L too, as one whole building: as high as the leg is to be, on its lot,
/// with no hole in it where they meet.
#[test]
fn the_legs_of_an_odd_lot_are_built() {
    let lots: [(&str, usize, &[[f64; 2]]); 5] = [
        ("an L", 1, &[[0.0, 0.0], [44.0, 0.0], [44.0, 17.0], [18.0, 17.0], [18.0, 36.0], [0.0, 36.0]]),
        ("a T", 1, &[[0.0, 0.0], [48.0, 0.0], [48.0, 19.0], [32.0, 19.0], [32.0, 34.0], [14.0, 34.0], [14.0, 19.0], [0.0, 19.0]]),
        ("a U", 2, &[[0.0, 0.0], [52.0, 0.0], [52.0, 34.0], [38.0, 34.0], [38.0, 18.0], [13.0, 18.0], [13.0, 34.0], [0.0, 34.0]]),
        ("a leaning L", 1, &[[0.0, 0.0], [45.0, 4.0], [43.0, 22.0], [20.0, 20.0], [17.0, 40.0], [-3.0, 38.0]]),
        ("a large L", 1, &[[0.0, 0.0], [70.0, 0.0], [70.0, 30.0], [30.0, 30.0], [30.0, 62.0], [0.0, 62.0]]),
    ];
    let mut bad = Vec::new();
    for (n, f) in ranges().iter().enumerate() {
        let key = &f.key;
        if mason::design(key).is_none() { continue }
        // (each design on one of the lots, at two heights: `MASON_TURN` 1 to 4 has it on the others)
        let turn = std::env::var("MASON_TURN").ok().and_then(|v| v.parse::<usize>().ok()).unwrap_or(0);
        for (i, (name, legs, ring)) in lots.into_iter().enumerate().filter(|(i, _)| *i == (n + turn) % 5) {
            let Some(s) = (if f.tower() { fit::tower(ring, &[], 0.15, f.most, f.long) } else { fit::seat(ring, &[], 0.15) }) else { continue };
            if f.tower() && (s.fill < 0.42) || !f.tower() && s.w.min(s.d) < f.least { continue } // (mason.gd PLAZA)
            let (wings, yards) = fit::wings(ring, &s.quad, &[], 0.15);
            let area: f64 = s.fill + wings.iter().map(|w| fit::area(&w.quad)).sum::<f64>() / fit::area(ring);
            let low = f.low.max(f.stout * (s.w * s.d).sqrt()).ceil();
            let tall = f.tall.min(if f.tower() { f.slim * s.w.min(s.d) } else { f.slim * s.w.min(s.d) / 3.6 }).floor().max(low);
            for (j, floors) in [low, (low + 2.0 * tall) / 3.0].into_iter().enumerate() {
                let floors = floors as u32;
                let shape = if f.tower() { 1 } else { 1 + ((n + i + j) % 3) as u8 };
                let spec = Spec { key: key.clone(), lot: Lot { w: s.w, d: s.d, floors, shape, ground: 1 + ((i + j) % 3) as u8, ..Lot::default() }, yards: yards.clone(), wings: wings.clone(), at: out::Place { quad: Some((s.w, s.d, s.quad)), ..Default::default() }, ..Default::default() };
                let at = format!("{key} on {name}, {floors} floors, shape {shape}");
                if wings.len() < legs || area < 0.93 && !f.tower() { bad.push(format!("{at}: {} legs, covers {area:.2}", wings.len())) }
                let Ok(built) = std::panic::catch_unwind(|| spec.legs(0)) else { bad.push(format!("{at}: stopped")); continue };
                if built.len() < wings.len() { bad.push(format!("{at}: only {} of {} legs stand", built.len(), wings.len())) }
                for b in &built { if b.top < (floors.min(2) as f64) * 2.6 { bad.push(format!("{at}: a leg only {:.1} m tall", b.top)) } }
                for l in 0..2u8 {
                    let o = mason::draw(std::slice::from_ref(&spec), l);
                    if !o.missing.is_empty() { bad.push(format!("{at}: no material for {:?}", o.missing)) }
                    for yaw in if l == 0 { [40.0, 220.0] } else { [130.0, 310.0] } {
                        let h = look::holes(&o, &look::Cam { dist: 190.0, yaw, pitch: 40.0, zoom: 1.0, size: 0, screen: 2560.0, eye: None }).0;
                        // (a slit behind a parapet where a pitched roof meets the other part is as much as there is)
                        if h > 0.009 { bad.push(format!("{at}, level {l}, from {yaw}: {:.1}% of it is see-through", h * 100.0)) }
                    }
                }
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
    for f in ranges() {
        let (key, low, tall) = (&f.key, f.low.max(f.stout * 28.0).ceil(), f.tall);
        if mason::design(key).is_none() { continue }
        for floors in [low.max(2.0), tall.min(if f.tower() { 45.0 } else { 24.0 })] { for (shape, ground) in [(1, 1), (2, 2), (3, 3)] {
            let (w, d) = (23.4, 33.4);
            let (m, _) = building(&key, Lot { w, d, floors: floors as u32, shape, ground, ..Lot::default() }, "", 2).unwrap();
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

/// The owner's rule (2026-12-31): a front has one wall. Bays, corners, stair towers and balconies wear its brick or its stone;
/// another colour runs across a building or is the same thin line at every window, never a strip up the front.
/// Houses and shops of seven floors at most may stand in a row of colours.
#[test]
fn no_front_has_a_strip_of_another_colour() {
    // (what stands beside what in these is not a wall and a strip on it: a frame of rods, gardens up the front, a service
    // tower beside the glass, two wide fields of glass between stone piers, pale fins before dark glass)
    const OTHER: [&str; 6] = ["rods", "spiral", "bronze", "ford", "copper", "blades"];
    let mut bad = Vec::new();
    for f in ranges().iter().filter(|f| !f.tower() && f.tall > 7.0 && !OTHER.contains(&f.key.as_str())) {
        for (w, d, floors) in [(26.0f64, 28.0f64, 18.0f64), (46.0, 20.0, 14.0)] { for shape in 1..=3 {
            let floors = floors.min(f.tall).min(f.slim * w.min(d) / 3.6).max(f.low).floor();
            let (m, _) = building(&f.key, Lot { w, d, floors: floors as u32, shape, ..Lot::default() }, "", 1).unwrap();
            // (how far off its colour is, times how much of the front's height it covers: the old bronze bays came to 12 to 22)
            for s in look::strips(&m, &f.key, floors * 3.4).iter().filter(|s| s.share > 0.15 && s.off * s.share > 8.8) {
                bad.push(format!("{} on {w} x {d} m, shape {shape}, finish {}, side {}: a strip from {:.1} to {:.1} m, {:.0} off", f.key, s.finish, s.side, s.from, s.to, s.off));
            }
        } }
    }
    assert!(bad.is_empty(), "{} strips of another colour:\n{}", bad.len(), bad.join("\n"));
}

/// The shader's table of surfaces holds so many rows (mason.gdshader `kinds`).
#[test]
fn the_surfaces_fit_the_shaders_table() {
    let n = mason::mats::kinds().len();
    println!("surfaces: {n} of {}", mason::mats::MOST_KINDS);
    assert!(n <= mason::mats::MOST_KINDS);
}

/// A later finish says only what it changes of the first: a name the first one lacks is a slip of the pen, and nothing wears it.
#[test]
fn every_finish_changes_materials_the_first_one_has() {
    for d in DESIGNS {
        let all = mason::mats::of(d.key).unwrap();
        for (i, f) in all.iter().enumerate().skip(1) {
            let odd: Vec<_> = f.keys().filter(|n| !all[0].contains_key(*n)).collect();
            assert!(odd.is_empty(), "mats/{}.txt, finish {}: {odd:?}", d.key, i + 1);
        }
    }
}

/// The property file lays the leases on a design's own floors (lease_skin.gd FLOORS): those are the design's.
#[test]
fn the_lease_view_knows_the_floors() {
    let gd = include_str!("../../prototypes/street-block/godot/lease_skin.gd");
    let table = gd.split("const FLOORS := {").nth(1).expect("FLOORS").split("\n}").next().unwrap();
    let mut bad = Vec::new();
    for d in DESIGNS {
        let src = std::fs::read_to_string(format!("{}/src/d/{}.rs", env!("CARGO_MANIFEST_DIR"), d.key)).unwrap();
        let of = |name: &str| src.split(&format!("const {name}: f64 = ")).nth(1).and_then(|s| s.split(';').next()?.trim().parse::<f64>().ok());
        let each = of("FL").unwrap_or(3.55);
        let ground = of("GH").or(of("G1")).unwrap_or(each);
        let said: Vec<f64> = table.split(&format!("\"{}\": [", d.key)).nth(1).map_or(vec![3.55, 3.55], |s| s.split(']').next().unwrap().split(',').filter_map(|n| n.trim().parse().ok()).collect());
        if said[0] == 0.0 {
            // (the lines between its floors, counted down from the roof, leave a ground floor of a floor's height, on a stoop at most)
            for n in 0..54u32 {
                let lot = Lot { w: 7.4, d: 23.4, floors: 2 + n / 9, shape: 1 + (n % 3) as u8, ground: 1 + (n / 3 % 3) as u8, ..Lot::default() };
                let left = building(d.key, lot, "", 2).unwrap().1.eaves - said[1] * (lot.floors - 1) as f64;
                if !(2.9..6.6).contains(&left) { bad.push(format!("{} of {} floors, shape {} street {}: {left:.2} m is left for the ground floor", d.key, lot.floors, lot.shape, lot.ground)) }
            }
            continue;
        }
        if said != [ground, each] { bad.push(format!("{}: the ground floor is {ground} m and each above it {each}, lease_skin.gd has {said:?}", d.key)) }
    }
    assert!(bad.is_empty(), "{}", bad.join("\n"));
}

/// Glass by name (`mats::COATS`, `mats::BEHIND`) goes to the wall shader as numbers: the ones facades.gd and the shader know.
#[test]
fn glass_by_name_is_the_shaders_glass() {
    let gd = include_str!("../../prototypes/street-block/godot/facades.gd");
    let table = gd.split("const GLAZING := {").nth(1).unwrap().split("\n}").next().unwrap();
    let names: Vec<&str> = table.lines().filter_map(|l| l.split_once(": [")?.0.trim().strip_prefix('"')?.strip_suffix('"')).collect();
    assert_eq!(names, mason::mats::COATS);
    let shader = include_str!("../../prototypes/street-block/godot/walls.gdshader");
    for (i, back) in mason::mats::BEHIND.iter().enumerate() {
        assert!(shader.contains(&format!("BACK_{} = {i};", back.to_uppercase())), "walls.gdshader has no BACK_{} = {i}", back.to_uppercase());
    }
}
