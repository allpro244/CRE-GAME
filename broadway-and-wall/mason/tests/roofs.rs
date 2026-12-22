//! Every rooftop on roofs of every size: it is drawn at each level, stays on its roof, has all its materials, and is
//! light from afar. A rooftop that stops here would leave a whole block of the city without its rooftops.
use mason::{out, pyrand::Rand, roofs};

/// What is wrong with a rooftop, and its triangles at each level.
fn check(w: f64, d: f64, roof: &str, bad: &mut Vec<String>) -> [usize; 3] {
    let mut n = [0; 3];
    for l in 0..3u8 {
        let at = format!("{roof} on {w} x {d} m, level {l}");
        let Ok(m) = std::panic::catch_unwind(|| roofs::layout(w, d, roof, l)) else { bad.push(format!("{at}: stopped")); continue };
        let mut o = out::Out::default();
        o.put(&m, "roof", 1, out::Place::default());
        if !o.missing.is_empty() { bad.push(format!("{at}: no material for {:?}", o.missing)) }
        if m.pts.iter().flatten().any(|v| !v.is_finite()) { bad.push(format!("{at}: a corner is no number")) }
        // (a tree may lean a little over the parapet)
        let over = m.pts.iter().fold(0f64, |o, p| o.max(p[0].abs() - w / 2.0).max(p[1].abs() - d / 2.0));
        if over > 1.6 { bad.push(format!("{at}: {over:.1} m off the roof")) }
        let (low, high) = m.pts.iter().fold((0f64, 0f64), |(a, b), p| (a.min(p[2]), b.max(p[2])));
        if low < -0.5 || high > 18.0 { bad.push(format!("{at}: from {low:.1} to {high:.1} m")) }
        n[l as usize] = o.triangles();
    }
    n
}

#[test]
fn every_rooftop_fits_every_roof() {
    let mut r = Rand::new(7);
    let mut sum = [0usize; 3];
    let mut many = 0;
    let mut bad = Vec::new();
    for recipe in roofs::RECIPES {
        for i in 0..90 {
            let mut side = || (5.5 * (62.0f64 / 5.5).powf(r.random()) * 20.0).round() / 20.0;
            let (w, d) = (side(), side());
            let n = check(w, d, &format!("{recipe}:{}", i * 7919 + 13), &mut bad);
            for l in 0..3 { sum[l] += n[l] }
            many += 1;
        }
    }
    assert!(bad.is_empty(), "{} faults:\n{}", bad.len(), bad.join("\n"));
    println!("{many} rooftops, triangles on average: {} {} {}", sum[0] / many, sum[1] / many, sum[2] / many);
    assert!(sum[1] < sum[0] * 6 / 10 && sum[2] < many * 420, "the middle and far versions are too heavy: {sum:?} for {many}");
}

#[test]
fn a_player_gets_the_plan_they_picked() {
    for (recipe, plans) in roofs::PLANS {
        let mut bad = Vec::new();
        let mut seen = std::collections::HashSet::new();
        for k in 0..plans {
            let m = roofs::layout(24.0, 34.0, &format!("{recipe}:4711:{k}"), 0);
            seen.insert(m.pts.len());
            check(24.0, 34.0, &format!("{recipe}:4711:{k}"), &mut bad);
        }
        assert!(bad.is_empty(), "{bad:?}");
        assert_eq!(seen.len(), plans, "{recipe}: two plans are the same");
    }
}
