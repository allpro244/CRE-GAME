//! The design tool: `mason look` draws a building to a PNG in a fraction of a second, as the player's camera sees it;
//! `mason dump` lists its faces; `mason stats` counts them. No Godot, no Blender.
//!   mason look OUT.png KEY W D FLOORS SHAPE GROUND [finish=1] [roof=garden] [level=0] [dist=300] [yaw=40] [pitch=58] [zoom=1] [size=900] [steps=5x2.1 or 4@0,8@3.5]
//!   mason dump OUT.txt KEY W D FLOORS SHAPE GROUND [level=0]
//!   mason stats KEY W D FLOORS SHAPE GROUND [roof=garden]
//!   mason far KEY W D FLOORS SHAPE GROUND [roof=none] [finish=1,3]     are the middle and far levels the same building, where the player meets them?
//!   mason tones KEY W D FLOORS SHAPE GROUND [finish=1]     what colour should the parts have that only the middle and far levels draw?
//!   mason lot OUT.png KEY "x,y x,y x,y ..." FLOORS SHAPE GROUND [most=60] and the options of `look`     a lot of any outline (metres), as the city fits a design to it
//!   mason row OUT.png KEY W D FLOORS SHAPE GROUND [n=14] [seed=1] and the options of `look`     two rows of houses back to back, as a block of narrow lots; a SHAPE, a GROUND or a finish of 0 is mixed
//!   mason strips [KEY ...] [least=0.1]     which fronts have a strip of another colour, in every shape and finish, on three lots?
//!   mason fuzz KEY W0 W1 F0 F1 [n=300] [show=25] [deep=0] [long=6] [steps=7]     lots of every size from W0 to W1 metres and F0 to F1 floors: nothing may break, leave its lot or show a hole; steps: with steps drawn at random, down to so many metres
mod look;
use mason::*;
use std::io::Write;

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let opt = |k: &str, d: &str| a.iter().find_map(|x| x.strip_prefix(&format!("{k}="))).unwrap_or(d).to_string();
    let plain: Vec<&String> = a.iter().filter(|x| !x.contains('=')).collect();
    let cmd = plain.first().map(|s| s.as_str()).unwrap_or("");
    let skip = if matches!(cmd, "stats" | "far" | "fuzz" | "tones") { 1 } else { 2 };
    let get = |i: usize| plain.get(skip + i).map(|s| s.as_str()).unwrap_or("");
    let num = |i: usize| get(i).parse::<f64>().unwrap_or(0.0);
    let key = get(0);
    let lot = Lot { w: num(1), d: num(2), floors: num(3) as u32, shape: num(4).max(1.0) as u8, ground: num(5).max(1.0) as u8, ..Lot::default() };
    let level: u8 = opt("level", "0").parse().unwrap_or(0);
    let roof = opt("roof", if matches!(cmd, "dump" | "far" | "fuzz" | "tones") { "" } else { "garden" });
    let roof = if roof == "none" { String::new() } else { roof };
    // steps=5x2.1: five even ones, each 2.1 m inside the last; steps=4@0,8@3.5: up to floor 4 on the whole lot, up to 8 in by 3.5 m
    let word = opt("steps", "");
    let steps = |lot: Lot| -> Vec<Step> { if let Some((n, by)) = word.split_once('x') {
        let (n, by) = (n.parse::<u32>().unwrap_or(1), by.parse::<f64>().unwrap_or(0.0));
        (0..n).map(|i| Step::inset(lot, lot.floors * (i + 1) / n, by * i as f64)).collect()
    } else { word.split(',').filter_map(|t| { let (to, by) = t.split_once('@')?; Some(Step::inset(lot, to.parse().ok()?, by.parse().ok()?)) }).collect() } };
    let made = |level: u8| {
        if key == "roof" { let m = roofs::layout(lot.w, lot.d, &roof, level); return (m, Info::default()) }
        Spec { key: key.into(), lot, steps: steps(lot), ..Default::default() }.made(&roof, level).unwrap_or_else(|| { eprintln!("no design {key}; there are: {}", DESIGNS.iter().map(|d| d.key).collect::<Vec<_>>().join(" ")); std::process::exit(2) })
    };
    match cmd {
        "dump" => {
            let (m, info) = made(level);
            let mut f = std::io::BufWriter::new(std::fs::File::create(plain[1]).unwrap());
            for p in &m.polys {
                let _ = write!(f, "{}", m.mats[p.mat as usize]);
                for q in &m.pts[p.first as usize..(p.first + p.n) as usize] { let _ = write!(f, ";{:.4},{:.4},{:.4}", q[0], q[1], q[2]); }
                let _ = writeln!(f);
            }
            println!("{} faces, {} triangles, area {:.3}, trays {:?}", m.polys.len(), m.triangles(), info.area, info.trays);
        }
        "stats" => {
            for l in 0..3 {
                let t = std::time::Instant::now();
                let (m, info) = made(l);
                let mut o = out::Out::default();
                o.put(&m, key, 1, out::Place::default());
                println!("level {l}: {:6} triangles ({} fine, {} glass), {:.2} ms, area {:.0}, missing {:?}", o.triangles(), o.fine.i.len() / 3, o.glass.iter().map(|g| g.1.i.len() / 3).sum::<usize>(), t.elapsed().as_secs_f64() * 1e3, info.area, o.missing);
            }
        }
        // what it tells the game: floor area, free roofs, paving, doors and sign boards
        "info" => { let (_, i) = made(0); println!("area {:.1} m2, paving at {:.2} m\nfree roofs {:.2?}\ndoors {:.2?}", i.area, i.pave, i.trays, i.doors); for b in &i.boards { println!("{b:.2?}") } }
        "strips" => {
            let least: f64 = opt("least", "0.1").parse().unwrap_or(0.1);
            for d in DESIGNS.iter().filter(|d| plain.len() < 2 || plain[1..].iter().any(|k| *k == d.key)) { for (w, dp, floors) in [(26.0, 28.0, 16), (17.0, 19.0, 12), (46.0, 20.0, 14)] { for shape in 1..=3u8 {
                let (m, _) = building(d.key, Lot { w, d: dp, floors, shape, ground: 1, ..Lot::default() }, "", level).unwrap();
                for s in look::strips(&m, d.key, floors as f64 * 3.4).iter().filter(|s| s.share >= least) { println!("{} {w}x{dp} shape {shape} finish {} side {}: {:.1} to {:.1} m, {:.0} off, {:.0}% of the front", d.key, s.finish, s.side, s.from, s.to, s.off, s.share * 100.0) }
            } } }
        }
        "fuzz" => {
            let (w0, w1, f0, f1) = (num(1), num(2), num(3), num(4));
            let n: usize = opt("n", "300").parse().unwrap_or(300);
            let show: usize = opt("show", "25").parse().unwrap_or(25);
            let deep: f64 = opt("deep", "0").parse().unwrap_or(0.0);
            let long: f64 = opt("long", "6").parse().unwrap_or(6.0);
            // (a true gap keeps its share on a larger screen; a row of pixels along an edge loses it)
            let screen: f64 = opt("screen", "2560").parse().unwrap_or(2560.0);
            let mut r = pyrand::Rand::new(opt("seed", "1").parse().unwrap_or(1));
            let (mut bad, mut most, mut slow, mut sum) = (0, [0usize; 3], [0f64; 3], [0usize; 3]);
            let least: f64 = word.parse().unwrap_or(0.0);
            std::panic::set_hook(Box::new(|_| {}));
            for i in 0..n {
                // even in the logarithm: as many small lots as large ones; one in six at an end of the range
                let mut side = || { let t = if r.random() < 0.16 { (r.random() * 2.0).floor() } else { r.random() }; (w0 * (w1 / w0).powf(t) * 20.0).round() / 20.0 };
                let (w, d) = (side(), side());
                if w / d > long || d / w > long || d < deep { continue }
                let floors = (f0 * ((f1 + 0.99) / f0).powf(r.random())).floor().max(1.0) as u32;
                let lot = Lot { w, d, floors, shape: 1 + (i % 3) as u8, ground: 1 + (i / 3 % 3) as u8, ..Lot::default() };
                // (as a player may draw them: two to six, none nearer than 3 ft to the last)
                let (mut own, mut whole) = (vec![], w * d * floors as f64);
                if least > 0.0 {
                    let most = ((w.min(d) - least) / 2.0 / 0.92).floor().min(5.0).min(floors as f64 - 1.0);
                    if most < 1.0 { continue }
                    let k = 1 + (r.random() * most) as usize;
                    let (mut tops, mut cuts): (Vec<u32>, Vec<f64>) = (vec![floors], vec![]);
                    while tops.len() <= k { let t = 1 + (r.random() * (floors - 1) as f64) as u32; if !tops.contains(&t) { tops.push(t) } }
                    for _ in 0..k { cuts.push(r.random() * ((w.min(d) - least) / 2.0 - 0.92 * k as f64)) }
                    tops.sort(); cuts.sort_by(f64::total_cmp);
                    own = tops.iter().enumerate().map(|(i, t)| Step::inset(lot, *t, if i == 0 { 0.0 } else { cuts[i - 1] + 0.92 * i as f64 })).collect();
                    whole = own.iter().scan(0, |f, s| { let n = s.to - *f; *f = s.to; Some((s.plan[2] - s.plan[0]) * (s.plan[3] - s.plan[1]) * n as f64) }).sum();
                }
                let at = format!("{w} {d} {floors} {} {}{}", lot.shape, lot.ground, own.iter().enumerate().map(|(i, s)| format!("{}{}@{:.2}", if i == 0 { " steps=" } else { "," }, s.to, w / 2.0 - s.plan[2])).collect::<String>());
                let spec = Spec { key: key.into(), lot, steps: own, ..Default::default() };
                let mut say = |t: String| { bad += 1; if bad <= show { println!("  BAD {key} {at}: {t}") } };
                for l in 0..3u8 {
                    let t = std::time::Instant::now();
                    let made = std::panic::catch_unwind(|| spec.made(&roof, l));
                    let ms = t.elapsed().as_secs_f64() * 1e3;
                    let (m, info) = match made {
                        Ok(Some(q)) => q,
                        Ok(None) => { eprintln!("no design {key}"); std::process::exit(2) }
                        Err(e) => { say(format!("level {l} stops: {}", e.downcast_ref::<String>().cloned().or(e.downcast_ref::<&str>().map(|s| s.to_string())).unwrap_or_default())); continue }
                    };
                    let mut o = out::Out::default();
                    o.put(&m, key, 1, out::Place::default());
                    if !o.missing.is_empty() { say(format!("no material for {:?}", o.missing)) }
                    let (mut out_by, mut top, mut odd) = (0f64, 0f64, 0);
                    for p in &m.pts { if !(p[0].is_finite() && p[1].is_finite() && p[2].is_finite()) { odd += 1; continue } out_by = out_by.max(p[0].abs() - w / 2.0).max(p[1].abs() - d / 2.0); top = top.max(p[2]) }
                    if odd > 0 { say(format!("level {l}: {odd} corners are not numbers")) }
                    if out_by > 1.75 { say(format!("level {l}: {out_by:.2} m over the lot line")) }
                    if key != "roof" && top < floors as f64 * 2.6 { say(format!("level {l}: only {top:.1} m tall")) }
                    if l == 0 {
                        if key != "roof" && !(info.area > 0.05 * whole && info.area < 1.35 * whole) { say(format!("floor area {:.0} on a {:.0} m2 lot", info.area, w * d)) }
                        for t in &info.trays { if t.x1 <= t.x0 || t.y1 <= t.y0 || !(t.z > 0.0 && t.z < top + 0.1) { say(format!("a free roof turned inside out: {t:?}")) } }
                    }
                    let k = l as usize;
                    most[k] = most[k].max(o.triangles()); slow[k] = slow[k].max(ms); sum[k] += o.triangles();
                    if i % 4 == 0 { for (yaw, pitch) in [(40.0, 45.0), (220.0, 30.0), (130.0, 60.0), (310.0, 8.0), (75.0, 4.0)] {
                        let cam = look::Cam { dist: [150.0, 330.0, 900.0][k], yaw, pitch, zoom: 1.0, size: 0, screen, eye: None };
                        let (h, lim) = look::holes(&o, &cam);
                        let mut most = if pitch < 10.0 { [0.012, 0.02, 0.03] } else { [0.004, 0.01, 0.01] }[k];
                        // (what its plain block leaves open from afar, its steps may too)
                        if h > most && !spec.steps.is_empty() { let mut o = out::Out::default(); o.put(&mason::building(key, lot, &roof, l).unwrap().0, key, 1, out::Place::default()); most = look::holes(&o, &cam).0.max(most) * 1.2 }
                        if h > most { say(format!("level {l}: {:.1}% of it is see-through from yaw {yaw}, pitch {pitch}, seen between {:.1?} and {:.1?}", h * 100.0, lim[0], lim[1])) }
                    } }
                }
            }
            println!("{} {key}: {n} lots, {bad} faults; triangles near/middle/far: mean {} / {} / {}, most {} / {} / {}; slowest {:.0} / {:.0} / {:.0} ms", if bad == 0 { "GOOD" } else { "BAD " }, sum[0] / n, sum[1] / n, sum[2] / n, most[0], most[1], most[2], slow[0], slow[1], slow[2]);
            std::process::exit((bad > 0) as i32);
        }
        "far" => {
            // the switches on High, the nearest they come (mason.gd REACH): 330 m and 900 m, on a screen 1,920 wide
            let (mut bad, mut line) = (0, String::new());
            let put = |l: u8, finish: usize| { let (m, _) = made(l); let mut o = out::Out::default(); o.put(&m, key, finish, out::Place::default()); o };
            for finish in opt("finish", "1,3").split(',').filter_map(|f| f.parse::<usize>().ok()) {
                let near = put(0, finish);
                for (l, dist, most) in [(1u8, 330.0, [0.02f32, 4.0, 7.0]), (2, 900.0, [0.06, 7.0, 11.0])] {
                    for yaw in [40.0, 220.0] {
                        let d = look::differ(&near, &put(l, finish), &look::Cam { dist, yaw, pitch: if l == 1 { 58.0 } else { 40.0 }, zoom: 1.0, size: 0, screen: 1920.0, eye: None }, 1);
                        let ok = (0..3).all(|k| d[k] <= most[k]);
                        if !ok { bad += 1 }
                        if !ok || opt("all", "") == "1" { line += &format!("\n   level {l} at {dist} m, finish {finish}, {}: outline {:.1}% (most {:.1}), colour {:.1} (most {:.0}), detail {:.1} (most {:.0}){}", if yaw < 90.0 { "front" } else { "back" }, d[0] * 100.0, most[0] * 100.0, d[1], most[1], d[2], most[2], if ok { "" } else { "  <-- OFF" }) }
                    }
                }
            }
            let n: Vec<usize> = (0..3).map(|l| put(l, 1).triangles()).collect();
            println!("{} {key} {}x{}x{} shape {} ground {}: triangles {} / {} / {}{line}", if bad == 0 { "GOOD" } else { "OFF " }, lot.w, lot.d, lot.floors, lot.shape, lot.ground, n[0], n[1], n[2]);
            std::process::exit((bad > 0) as i32);
        }
        // the colours of the parts that only the middle and far levels have, so that they pass for what stands there close by
        "tones" => {
            let finish: usize = opt("finish", "1").parse().unwrap_or(1);
            let put = |m: &mesh::Mesh| { let mut o = out::Out::default(); o.put(m, key, finish, out::Place::default()); o };
            let light = |v: f64| if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) };
            let screen = |v: f64| if v <= 0.0031308 { v * 12.92 } else { 1.055 * v.powf(1.0 / 2.4) - 0.055 };
            let hex = |c: [u8; 3]| c.map(|v| format!("{v:02x}")).concat();
            let near = made(0).0;
            for (l, dist) in [(1u8, 330.0), (2, 900.0)] {
                let mut m = made(l).0;
                let far = put(&m);
                let own: Vec<(usize, [u8; 3])> = (0..m.mats.len()).filter(|i| !near.mats.contains(&m.mats[*i])).filter_map(|i| match mats::find(key, finish, &m.mats[i]) { Some(mats::Mat::Paint(c, _)) => Some((i, *c)), _ => None }).collect();
                let without: Vec<out::Out> = own.iter().map(|(i, _)| {
                    let name = std::mem::replace(&mut m.mats[*i], "-".into()); // (a name without a material is painted 255, 0, 255)
                    let mut o = put(&m);
                    m.mats[*i] = name;
                    for c in o.solid.c.iter_mut().filter(|c| **c == [255, 0, 255, 0]) { *c = [0; 4] }
                    o
                }).collect();
                let near = put(&near);
                let seen = [40.0, 220.0].map(|yaw| look::tones(&near, &far, &without, &look::Cam { dist, yaw, pitch: 40.0, zoom: 1.0, size: 0, screen: 2560.0, eye: None }));
                for (n, (i, was)) in own.iter().enumerate() {
                    let sum = |j: usize, k: usize| (seen[0][n][j][k] + seen[1][n][j][k]) as f64;
                    if sum(0, 1) < 0.5 { continue }
                    let to = [0, 1, 2].map(|k| (screen(light(was[k] as f64 / 255.0) * sum(1, k) / sum(0, k).max(1e-6)) * 255.0).round() as u8);
                    println!("{} level {l}: {} should be {} ({:.0} of light)", m.mats[*i], hex(*was), hex(to), sum(0, 1));
                }
            }
        }
        "look" | "lot" | "row" => {
            let finish = opt("finish", if cmd == "row" { "0" } else { "1" }).parse().unwrap_or(1);
            let mut o = out::Out::default();
            if cmd == "row" {
                let mut r = pyrand::Rand::new(opt("seed", "1").parse().unwrap_or(1));
                let mut pick = |given: usize, most: usize| if given > 0 { given } else { 1 + r.below(most) };
                let n: usize = opt("n", "14").parse().unwrap_or(14);
                for side in 0..2 {
                    let mut x = -(n as f64) * (lot.w + 0.3) / 2.0;
                    for i in 0..n {
                        // lots differ by centimetres, three neighbours in a row have one height, the next three another
                        let cm = |k: usize| k as f64 / 100.0;
                        let w = lot.w - 0.25 + cm(pick(0, 50));
                        let own = Lot { w, d: lot.d - 0.2 + cm(pick(0, 40)) - ((i / 4 + side) % 3) as f64 * 1.7, floors: (lot.floors + [0, 1, 0, 0][(i / 3 + side) % 4]).max(1) - [0, 0, 1, 0][(i / 5) % 4].min(lot.floors - 1),
                            shape: pick(num(4) as usize, 3) as u8, ground: pick(num(5) as usize, 3) as u8, ..Lot::default() };
                        let f = pick(finish, mats::of(key).map_or(1, |f| f.len()));
                        let t = 0.93 + cm(pick(0, 14));
                        let Some((m, _)) = building(key, own, &roof, level) else { std::process::exit(2) };
                        let away = own.d / 2.0 + 4.0;       // (gardens and yards back to back in the middle of the block)
                        o.put(&m, key, f, out::Place { x: if side == 0 { x + w / 2.0 } else { -x - w / 2.0 }, y: if side == 0 { -away } else { away }, rot: side as f64 * std::f64::consts::PI, tone: [t; 3], ..Default::default() });
                        x += w + 0.3;
                    }
                }
            } else if cmd == "look" { o.put(&made(level).0, key, finish, out::Place::default()) } else {
                let ring: Vec<mesh::V2> = get(1).split_whitespace().filter_map(|p| { let (x, y) = p.split_once(',')?; Some([x.parse().ok()?, y.parse().ok()?]) }).collect();
                let n = ring.len() as f64;
                let c = ring.iter().fold([0.0; 2], |a, p| [a[0] + p[0] / n, a[1] + p[1] / n]);
                let ring: Vec<mesh::V2> = ring.iter().map(|p| [p[0] - c[0], p[1] - c[1]]).collect();
                let mut lots = fit::Lots::default();
                lots.add("a", &ring);
                let tower = opt("tower", "").split_once(',').and_then(|(a, b)| Some((a.parse::<f64>().ok()?, b.parse::<f64>().ok()?)));
                let Some(s) = (match tower { Some((most, ratio)) => fit::tower(&ring, &lots.fronts("a"), 0.15, most, ratio), None => fit::seat(&ring, &lots.fronts("a"), 0.15) }) else { eprintln!("no room"); std::process::exit(1) };
                let (wings, yards) = fit::wings(&ring, &s.quad, &lots.fronts("a"), 0.15);
                println!("{:.1} x {:.1} m, fills {:.0}%, legs {:.0?}, yards {:.0?}", s.w, s.d, s.fill * 100.0, wings.iter().map(|w| fit::area(&w.quad)).collect::<Vec<_>>(), yards.iter().map(|y| fit::area(y)).collect::<Vec<_>>());
                let lot = Lot { w: s.w, d: s.d, floors: num(2) as u32, shape: num(3).max(1.0) as u8, ground: num(4).max(1.0) as u8, ..Lot::default() };
                o = draw(&[Spec { key: key.into(), lot, steps: steps(lot), finish: finish as u8, roof: roof.clone(), at: out::Place { quad: Some((s.w, s.d, s.quad)), ..Default::default() }, yards, wings }], level);
            }
            for n in &o.missing { eprintln!("no material: {n}") }
            let f = |k: &str, d: f64| opt(k, "").parse::<f64>().unwrap_or(d);
            let dist = f("dist", 300.0);
            let pitch = if dist < 200.0 { 50.0 } else if dist < 360.0 { 58.0 } else if dist < 500.0 { 60.5 } else { 62.0 };
            // eye=X,Y,Z to=X,Y,Z [lens=60] [w=1200] [h=800]: as somebody standing there sees it (metres east, north, up)
            let point = |k: &str| { let v: Vec<f64> = opt(k, "").split(',').filter_map(|t| t.parse().ok()).collect(); <[f64; 3]>::try_from(v).ok() };
            let eye = point("eye").zip(point("to")).map(|(at, to)| look::Eye { at, to, lens: f("lens", 60.0), w: f("w", 1200.0) as usize, h: f("h", 800.0) as usize });
            let px = look::view(&o, &look::Cam { eye, dist, yaw: f("yaw", 40.0), pitch: f("pitch", pitch), zoom: f("zoom", 1.0), size: f("size", 900.0) as usize, screen: f("screen", 2560.0) });
            std::fs::write(plain[1], look::png(px.0, px.1, &px.2)).unwrap();
            println!("{} {}x{}, {} triangles", plain[1], px.0, px.1, o.triangles());
        }
        _ => { eprintln!("mason look|dump|stats, see src/main.rs"); std::process::exit(2) }
    }
}
