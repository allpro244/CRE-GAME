//! DEEP FRAME APARTMENTS, after 147-27 Archer Avenue, Jamaica, New York, 2024: a chunky block whose brick is a grid a metre
//! deep. Every opening of it is two floors tall and three windows wide, with one great round upper corner in the face of the
//! brick and one slanted side that leads in to the glass, on a dark base of shopfronts and brown slats. Shapes: a wide front
//! whose middle lies a little back; one step near the top; a cut street corner.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const GH: f64 = 4.8;
const FL: f64 = 3.25;
/// how deep the brick is and how far behind its face the fin between two windows stands, a frame from pier to pier, the pier
/// between two frames, the fin, the beam between two rows, the round corner, and how far the base stands out
const DEEP: f64 = 1.10;
const BACK: f64 = 0.60;
const FRAME: f64 = 8.5;
const PIER: f64 = 1.50;
const FIN: f64 = 0.30;
const BEAM: f64 = 1.04;
const ROUND: f64 = 1.90;
const OUT: f64 = 0.34;
/// how far the middle of a wide front lies behind the rest
const SET: f64 = 0.24;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    for s in ["Curve", "BaseCurve", "Round"] { k.m.soft.push(s.into()) }
    let (hw, hd, n) = (lot.w / 2.0 - 0.32 - OUT, lot.d / 2.0 - 0.32 - OUT, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let q = [-hw, -hd, hw, hd];
    // the rows are two floors tall: the base takes what is left over
    let base = if lot.raised || n < 4 || n % 2 == 1 && n < 8 { 1 } else if n % 2 == 0 { 2 } else { 3 };
    let up = if lot.shape == 2 && !lot.step() && n - base >= 4 && slim > 8.5 { if n >= 22 { 4 } else { 2 } } else { 0 };
    let main = n - up;
    let r = (slim * 0.05).clamp(0.7, 1.4);
    let set = r.max(1.0) + if slim > 16.0 { 0.6 } else { 0.0 };
    let cut = if lot.shape == 3 { (slim * 0.19).clamp(2.1, 5.4) } else { 0.0 };
    k.foot(base);
    let p = Plan::new(&k, q, r, cut);
    let low = Plan::new(&k, grow(q, OUT), r + OUT, if cut > 0.0 { cut + OUT * 0.59 } else { 0.0 });
    foot(&mut k, &low, lot.ground, base);
    let y = k.z(base) - 0.34;
    let z = k.ledge(&low.ss, "Base", y, 0.0, &[[0.34, 0.06]]);
    k.m.poly("Base", &low.ring.iter().map(|p| at(*p, z)).collect::<Vec<_>>());
    grid(&mut k, &p, z, base, main, lot.shape == 1, 0.0);
    crown(&mut k, &p, main, up == 0);
    k.area(&p.ring, main);
    if up > 0 {
        let p = Plan::new(&k, grow(q, -set), r, 0.0);
        let z = k.z(main);
        grid(&mut k, &p, z, main, n, false, 2.0 * set);
        crown(&mut k, &p, n, true);
        k.area(&p.ring, up);
    }
    k.info
}

/// The walls of one tier, and which of them have windows: the round corners are solid.
struct Plan { ring: Vec<V2>, ss: Vec<Side>, open: Vec<bool> }
impl Plan {
    fn new(k: &Kit, b: [f64; 4], r: f64, cut: f64) -> Plan {
        let [x0, y0, x1, y1] = b;
        let c = [[x0 + r, y0 + r], [x1 - r, y0 + r], [x1 - r, y1 - r], [x0 + r, y1 - r]];
        let quarter = std::f64::consts::FRAC_PI_2;
        let (mut ring, mut open) = (vec![], vec![]);
        for (i, c) in c.iter().enumerate() {
            if cut > 0.0 && i == 1 { ring.extend([[x1 - cut, y0], [x1, y0 + cut]]); open.extend([true, true]); continue }
            let n = k.m.pick(if k.lean > 1 { 4 } else { 6 }, 3, 2);
            for j in 0..=n { let a = quarter * (i as f64 + 2.0 + j as f64 / n as f64); ring.push([c[0] + a.cos() * r, c[1] + a.sin() * r]); open.push(j == n) }
        }
        let ss = sides(&ring);
        Plan { ring, ss, open }
    }
}
/// The frames of a wall, from where to where each goes, piers and all. `less`: how much shorter this wall is than the one below,
/// whose number it keeps.
fn frames(s: &Side, less: f64) -> Vec<V2> {
    let n = if s.cut() { 1 } else { ((s.l + less) / FRAME + 0.15).round().max(1.0) as usize };
    let b = s.l / n as f64;
    (0..n).map(|i| [b * i as f64, b * (i + 1) as f64]).collect()
}
/// Which frames of a front are its middle, about a third of them, in the same brick a little back: none on a short one.
fn middle(n: usize) -> std::ops::Range<usize> { if n < 3 { return 0..0 } let odd = n % 2; let m = ((n as f64 / 3.0 - odd as f64) / 2.0).round() as usize * 2 + odd; let m = m.max(2 - odd); (n - m) / 2..(n + m) / 2 }
/// The windows of an opening `wide` metres wide, all alike.
fn cells(wide: f64) -> Vec<V2> {
    let n = if wide < 2.9 { 1 } else if wide < 5.6 { 2 } else if wide < 8.8 { 3 } else { 4 };
    let one = (wide - FIN * (n - 1) as f64) / n as f64;
    (0..n).map(|i| { let x = (one + FIN) * i as f64; [x, x + one] }).collect()
}
/// How large the round corner of an opening is, and how far its slanted side leans in.
fn corner(wide: f64, high: f64) -> V2 { let r = ROUND.min(wide * 0.42).min(high * 0.45); [r, (wide * 0.12).clamp(0.25, 0.85).min(r * 0.8)] }

/// The brick over the base, from floor `f0` to `f1`, in rows of two floors (the lowest one alone where they are odd).
fn grid(k: &mut Kit, p: &Plan, z0: f64, f0: i32, f1: i32, deeper: bool, less: f64) {
    let top = k.z(f1);
    let mut rows: Vec<(i32, i32)> = vec![];
    let mut f = f0;
    while f < f1 { let t = f + if (f1 - f) % 2 == 1 { 1 } else { 2 }; rows.push((f, t)); f = t }
    let open: Vec<V2> = rows.iter().map(|r| [k.z(r.0) + BEAM * 0.42, k.z(r.1) - BEAM * 0.58]).collect();
    let far = k.m.l == 2;
    for (s, has) in p.ss.iter().zip(&p.open) {
        if !has { k.quad(s, "Curve", s.span(0.0), [z0, top], 0.0); continue }
        let all = frames(s, less);
        let last = all.len() - 1;
        let mid = if deeper { middle(all.len()) } else { 0..0 };
        // (at the round corners of the block half a pier is less: the corner is the other half)
        let ends = |i: usize| { let u = all[i]; let b = u[1] - u[0]; let h = (PIER / 2.0).min(b * 0.12); let e = if s.cut() { (s.l * 0.13).min(0.6) } else { h * 0.62 }; [u[0] + if i == 0 { e } else { h }, u[1] - if i == last { e } else { h }] };
        // (from afar the glass is one sheet: nobody looks past its ends)
        if far {
            let u = [ends(0)[0], ends(last)[1]];
            k.glazing(s, "Glass", s.span(-0.45), [(open[0][0] - 0.8).max(z0 - 0.3), top - 0.2], -0.45, 2.6);
            k.cheeks(s, "Wall", u, [-0.46, 0.0], [z0, top]);
            for (r, f) in open.iter().zip(&rows) {
                k.strip(s, "Sill", Some(u), -0.45, 0.0, r[0], true);
                if f.1 - f.0 == 2 { let y = k.z(f.0 + 1); k.quad(s, "Frame", u, [y - 0.42, y + 0.10], -0.38) }
            }
        }
        for (i, u) in all.iter().enumerate() {
            let d = mid.contains(&i);
            let w = if d && !far { -SET } else { 0.0 };
            let mat = "Wall";
            let run = ends(i);
            for q in [[u[0], run[0]], [run[1], u[1]]] { k.quad(s, mat, q, [z0, top], w) }
            // (where the middle begins the brick beside it has an edge, and the parapet over it an underside)
            if d && !far { k.strip(s, mat, Some(*u), w - 0.02, 0.0, top, false); if i == mid.start { k.cheeks(s, "Wall", [u[0], u[0]], [w, 0.0], [z0, top]) } if i + 1 == mid.end { k.cheeks(s, "Wall", [u[1], u[1]], [w, 0.0], [z0, top]) } }
            // (from afar the slanted sides over each other are one stripe behind the beams, and so are the fins)
            if far {
                let (wide, mat) = (run[1] - run[0], "ScoopF");
                k.quad(s, mat, [run[0], run[0] + corner(wide, 5.0)[1]], [z0, top], -0.10);
                for x in cells(wide).windows(2) { k.quad(s, mat, [run[0] + x[0][1] - 0.12, run[0] + x[1][0] + 0.12], [z0, top], -0.20) }
            }
            // (in the middle distance the glass behind them is one sheet)
            if k.m.l == 1 { k.glazing(s, "Glass", run, [open[0][0], open[open.len() - 1][1]], w - DEEP + 0.004, 2.6) }
            let mut y = z0;
            for r in open.iter().chain([&[top, top]]) { k.quad(s, mat, run, [y, r[0]], w); y = r[1] }
            for (r, f) in open.iter().zip(&rows) {
                let wide = run[1] - run[0];
                let [round, _] = corner(wide, r[1] - r[0]);
                // the brick in the round corner
                let n = k.m.pick(if k.lean > 0 { 7 } else { 9 }, 4, 2);
                let mut q = vec![s.at(run[0], w, r[1])];
                q.extend((0..=n).map(|j| { let a = std::f64::consts::FRAC_PI_2 * j as f64 / n as f64; s.at(run[0] + round * (1.0 - a.cos()), w, r[1] - round * (1.0 - a.sin())) }));
                k.m.poly(mat, &q);
                if far { continue }
                cell(k, s, run, *r, w, n, if f.1 - f.0 == 2 { Some(k.z(f.0 + 1)) } else { None });
            }
        }
    }
    // a dark joint in the brick at every beam, round the corners too
    if k.m.near() && k.lean < 2 { for r in open.iter().skip(1) { for s in &p.ss { k.quad(s, "Joint", s.span(0.0), [r[0] - 0.07, r[0] - 0.01], 0.008) } } }
}
/// One opening behind its hole in the brick: a slanted side that turns into its head in a quarter round, fins between the
/// windows, and the glass at its back. `n`: the pieces of the round corner.
#[allow(clippy::too_many_arguments)]
fn cell(k: &mut Kit, s: &Side, u: V2, z: V2, w: f64, n: usize, floor: Option<f64>) {
    let [mat, scoop, round] = ["Wall", "Scoop", "Round"];
    let near = k.m.near();
    let wide = u[1] - u[0];
    let [r, slant] = corner(wide, z[1] - z[0]);
    let back = w - DEEP;
    let v = |x: f64, o: f64, z: f64| s.at(u[0] + x, o, z);
    // the round corner: in the face of the brick, and at the window, where the slanted side has taken part of it
    let arc = |by: f64, t: f64| -> Vec<V2> { (0..=n).map(|i| { let a = std::f64::consts::FRAC_PI_2 * i as f64 / n as f64; [r - (r - by) * a.cos() + t * a.cos(), z[1] - r + (r - t) * a.sin()] }).collect() };
    let (front, inner) = (arc(0.0, 0.0), arc(slant, 0.0));
    k.m.poly(scoop, &[v(0.0, w, z[0]), v(slant, back, z[0]), v(slant, back, z[1] - r), v(0.0, w, z[1] - r)]);
    for i in 0..n { let (a, b, c, d) = (front[i], inner[i], inner[i + 1], front[i + 1]); k.m.poly(round, &[v(a[0], w, a[1]), v(b[0], back, b[1]), v(c[0], back, c[1])]); k.m.poly(round, &[v(a[0], w, a[1]), v(c[0], back, c[1]), v(d[0], w, d[1])]) }
    // (its head: nobody sees that from afar, where one looks down)
    if near { k.m.poly(mat, &[v(r, w, z[1]), v(r, back, z[1]), v(wide, back, z[1]), v(wide, w, z[1])]) }
    k.m.poly(mat, &[v(wide, back, z[0]), v(wide, w, z[0]), v(wide, w, z[1]), v(wide, back, z[1])]);
    k.m.poly("Sill", &[v(0.0, w, z[0]), v(wide, w, z[0]), v(wide, back, z[0]), v(slant, back, z[0])]);
    // the windows: a sheet to each floor, a panel of metal between them, and a frame that follows the round corner
    let c = cells(wide);
    let g = [u[0] + slant, u[1]];
    let floors = match floor { Some(f) => vec![[z[0], f - 0.30], [f - 0.04, z[1]]], None => vec![z] };
    if near { for (i, x) in c.iter().enumerate() { for p in &floors { k.next(); let a = [u[0] + if i == 0 { slant } else { x[0] - FIN / 2.0 }, u[0] + if i + 1 == c.len() { x[1] } else { x[1] + FIN / 2.0 }]; k.pane(s, "Glass", a, *p, back + 0.004, 0.0) } } }
    let fr = back + if near { 0.05 } else { 0.03 };
    if let Some(f) = floor { k.quad(s, "Frame", g, [f - 0.42, f + 0.08], fr) }
    // the fins, well behind the face of the brick
    for x in c.windows(2) { k.bx(s, scoop, [u[0] + x[0][1], u[0] + x[1][0]], [back, w - BACK], z, "kbt") }
    if !near { return }
    let t = 0.08;
    let bar = |k: &mut Kit, a: f64, b: f64, y: V2| k.quad(s, "Frame", [u[0] + a, u[0] + b], y, fr);
    bar(k, slant, slant + t, [z[0], z[1] - r]);
    bar(k, wide - t, wide, z);
    for x in c.windows(2) { bar(k, x[0][1] - t, x[0][1], z); bar(k, x[1][0], x[1][0] + t, z) }
    k.quad(s, "Frame", g, [z[0], z[0] + t], fr);
    bar(k, r, wide, [z[1] - t, z[1]]);
    let thin = arc(slant, t);
    for i in 0..n { let (a, b, c, d) = (thin[i], thin[i + 1], inner[i + 1], inner[i]); k.m.poly("Frame", &[v(a[0], fr, a[1]), v(b[0], fr, b[1]), v(c[0], fr, c[1]), v(d[0], fr, d[1])]) }
    // the bar over the low part that opens, on each floor; a wide one has an upright bar
    for y in std::iter::once(z[0]).chain(floor.map(|f| f + 0.08)) { if z[1] - y > 1.6 { k.quad(s, "Frame", g, [y + 0.80, y + 0.86], fr - 0.01) } }
    for (i, x) in c.iter().enumerate() { let a = if i == 0 { slant } else { x[0] }; if x[1] - a > 1.55 { let m = a + (x[1] - a) * if i == 0 { 0.62 } else { 0.38 }; bar(k, m - 0.035, m + 0.035, z) } }
}
/// The parapet of a tier: brick to a flat top, on the last one with a course of light brick under it and a heavy edge.
fn crown(k: &mut Kit, p: &Plan, f: i32, last: bool) {
    let z = k.z(f);
    let high = if last { 1.95 } else { 0.85 };
    k.roof(&p.ring, z, high, "Wall", "Stone", "Roof", !last);
    // (the round corners of the parapet, as smooth as the walls under it)
    for (s, _) in p.ss.iter().zip(&p.open).filter(|s| !*s.1) { k.quad(s, "Curve", s.span(0.006), [z, z + high - 0.02], 0.006) }
    if !last { return }
    k.ledge(&p.ss, "Stone", z + 0.12, 0.0, &[[0.26, 0.14]]);
    k.ledge(&p.ss, "Stone", z + high - 0.34, 0.0, &[[0.18, 0.14], [0.30, 0.24]]);
}
/// The bays of a street front under the frames of the brick, two to a wide one, and which of them has the door of the house: the
/// one in the middle, as wide as its frame, or on a narrow front one beside the shop.
fn bays(s: &Side) -> (Vec<V2>, usize) {
    let all = frames(s, 0.0);
    let (n, h) = (all.len(), (s.l * 0.10).min(0.42));
    let mut v: Vec<V2> = vec![];
    for (i, u) in all.iter().enumerate() {
        let w = u[1] - u[0];
        let door = s.main() && n >= 3 && n % 2 == 1 && i == n / 2;
        let cut: Vec<f64> = if door || s.cut() { vec![0.0, 1.0] } else if s.main() && n == 1 && (4.4..6.4).contains(&w) { vec![0.0, 0.42, 1.0] } else { let m = (w / 4.4).round().max(1.0) as usize; (0..=m).map(|j| j as f64 / m as f64).collect() };
        for c in cut.windows(2) { v.push([u[0] + w * c[0] + h, u[0] + w * c[1] - h]) }
    }
    let mid = if !s.main() { usize::MAX } else if n == 1 && v.len() == 2 { 0 } else { v.len() / 2 };
    (v, mid)
}
/// The dark floors at the street: a floor of tall glass under one or two of brown slats. 1: a lobby; 2: shops with awnings;
/// 3: shops behind a covered walk.
fn foot(k: &mut Kit, p: &Plan, ground: u8, base: i32) {
    let top = k.z(base) - 0.34;
    let head = GH - 0.80;
    // (a screen of slats to each floor over the shops)
    let ups: Vec<V2> = (1..base).map(|f| [k.z(f) + 0.10, if f + 1 == base { top - 0.50 } else { k.z(f + 1) - 0.62 }]).collect();
    // (from afar the walk is glass between its piers)
    let walk = ground == 3 && k.m.mid();
    let win = Win { panes: Panes::Leaves(2), frame: "Metal", deep: 0.40, bar: 0.08, ..WIN };
    let shop = Shop { frame: "Metal", foot: "Granite", board: "Board", awning: if ground == 2 { "Awning" } else { "" }, deep: 0.36, pane: 1.6, ..SHOP };
    for (s, open) in p.ss.iter().zip(&p.open) {
        let span = s.span(0.0);
        if !open { k.quad(s, "BaseCurve", span, [0.0, top], 0.0); continue }
        if !s.street() {
            let cols = spread(s.l, 0.9, 4.2, 2.0);
            let rows = [vec![[1.2, 3.7]], k.rows(1, base, 0.8, 2.6)].concat();
            k.windows(s, &Grid { mat: "Base", u: span, z: [0.0, top], cols: &cols, rows: &rows, win: &Win { deep: 0.30, ..win }, ..GRID });
            continue;
        }
        let (all, mid) = bays(s);
        let mut holes: Vec<Hole> = vec![];
        for (i, u) in all.iter().enumerate() {
            // (a single bay: the door beside the shop)
            holes.push(hole(*u, if ground == 1 && i != mid { 0.40 } else { 0.0 }, head));
            for z in &ups { holes.push(hole(*u, z[0], z[1])) }
        }
        k.panel(s, "Base", span, [0.0, top], 0.0, &holes);
        for (i, u) in all.iter().enumerate() {
            let h = hole(*u, if ground == 1 && i != mid { 0.40 } else { 0.0 }, head);
            let leaves = (h.w() / 1.5).round().clamp(1.0, 5.0) as u8;
            if walk { k.cheeks(s, "Base", *u, [-0.60, 0.0], [0.0, head]) } else if i == mid { door(k, s, &h) }
            else if ground == 1 { k.win(s, &h, 0.0, "Base", &Win { panes: Panes::Leaves(leaves), glass: "Lobby", sill: "Granite", ..win }) }
            else { k.shop(s, &h, 0.0, "Base", &shop, Some(if i % 2 == 0 { 0.2 } else { 0.8 })) }
            for z in &ups { slats(k, s, *u, *z) }
        }
    }
    if walk { arcade(k, p, head) }
}
/// The door of the house: glass behind a screen of slats on both sides, under a flat canopy of the same brown.
fn door(k: &mut Kit, s: &Side, h: &Hole) {
    k.entrance(s, h, 0.0, "Base", &Entry { frame: "Metal", cover: Cover::None, ..ENTRY });
    if !k.m.near() { k.cheeks(s, "Base", h.u, [-0.42, 0.0], h.z) }
    let c = h.mid();
    let side = 1.25;
    if k.m.near() { for (a, b) in [(h.u[0] + 0.10, c - side), (c + side, h.u[1] - 0.10)] {
        let n = ((b - a) / 0.30).floor().max(0.0) as usize;
        for i in 0..n { let u = a + (i as f64 + 0.5) * (b - a) / n as f64; k.bx(s, "Slat", [u - 0.045, u + 0.045], [-0.42, -0.24], [0.0, h.z[1]], "kbt") }
    } }
    let z = h.z[1] - 0.62;
    k.bx(s, "Slat", [h.u[0] - 0.25, h.u[1] + 0.25], [0.0, 1.45], [z, z + 0.36], "k");
    if k.m.near() { k.strip(s, "Glow", Some([h.u[0] + 0.2, h.u[1] - 0.2]), 0.35, 0.55, z - 0.006, false) }
}
/// A screen of upright slats in front of the windows of a floor.
fn slats(k: &mut Kit, s: &Side, u: V2, z: V2) {
    if !k.m.near() {
        let past = if k.m.mid() { 0.0 } else { 0.08 };
        k.quad(s, "SlatF", [u[0] - past, u[1] + past], [z[0] - past, z[1] + past], if k.m.mid() { -0.10 } else { 0.01 });
        if k.m.mid() { k.cheeks(s, "Base", u, [-0.12, 0.0], z); k.strip(s, "Base", Some(u), -0.12, 0.0, z[0], true) }
        return;
    }
    let n = ((u[1] - u[0]) / 1.6).round().clamp(1.0, 4.0) as u8;
    k.win(s, &hole(u, z[0], z[1]), 0.0, "Base", &Win { panes: Panes::Leaves(n), frame: "Slat", deep: 0.42, bar: 0.08, ..WIN });
    let m = ((u[1] - u[0]) / [0.24, 0.30, 0.45][k.lean as usize]).round().max(2.0) as usize;
    for i in 0..m { let x = u[0] + (i as f64 + 0.5) * (u[1] - u[0]) / m as f64; k.bx(s, "Slat", [x - 0.04, x + 0.04], [-0.24, -0.08], z, "kbt") }
    for y in [[z[0], z[0] + 0.10], [z[1] - 0.10, z[1]]] { k.bx(s, "Slat", u, [-0.26, -0.06], y, "klr") }
}
/// The covered walk: piers in front, and the shops and the door of the house on a line of glass behind them.
fn arcade(k: &mut Kit, p: &Plan, head: f64) {
    let r = p.ring.iter().fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |r, q| [r[0].min(q[0]), r[1].min(q[1]), r[2].max(q[0]), r[3].max(q[1])]);
    let back = ((r[2] - r[0]).min(r[3] - r[1]) * 0.085).clamp(1.2, 2.4);
    let ring = block([r[0] + 0.3, r[1] + back, r[2] - back, r[3] - 0.3], if p.ss.iter().any(|s| s.cut() && s.l > 2.0) { back * 0.9 } else { 0.0 });
    // (its ceiling, seen from the pavement)
    k.m.poly("Slat", &p.ring.iter().rev().map(|q| at(*q, head)).collect::<Vec<_>>());
    let shop = Shop { frame: "Metal", foot: "Granite", board: "Board", deep: 0.25, pane: 1.6, ..SHOP };
    // the piers have backs, and the walk a wall at each end
    {
        let turn = |k: &mut Kit, a: V2, b: V2| k.m.quad("Base", at(a, 0.0), at(b, 0.0), at(b, head), at(a, head));
        for (s, open) in p.ss.iter().zip(&p.open).filter(|s| *s.1 && s.0.street()) {
            let _ = open;
            let mut x = 0.0;
            for u in bays(s).0.into_iter().chain([[s.l, 0.0]]) { let e = [if x == 0.0 { s.u0(-0.60).max(0.0) } else { x }, if u[1] == 0.0 { s.u1(-0.60).min(s.l) } else { u[0] }]; if e[1] - e[0] > 0.02 { turn(k, s.p(e[1], -0.60), s.p(e[0], -0.60)) } x = u[1] }
            if s.main() { let x = s.a[0] + 0.2; turn(k, [x, r[1] + 0.05], [x, r[1] + back + 0.1]) }
            if s.o[0] > 0.9 { let y = s.a[1] + s.l - 0.2; turn(k, [r[2] - back - 0.1, y], [r[2] - 0.05, y]) }
        }
        // (the round street corner, from within)
        if !p.ss.iter().any(|s| s.cut() && s.l > 2.0) { let (a, b) = (p.ss.iter().find(|s| s.main() && s.l > 2.0).map_or(r[2], |s| s.a[0] + s.l), p.ss.iter().find(|s| s.o[0] > 0.99).map_or(r[1], |s| s.a[1])); let c = [r[2] - 0.60, r[1] + 0.60]; turn(k, c, [a - 0.01, c[1]]); turn(k, [c[0], b + 0.01], c) }
    }
    for s in sides(&ring).iter().filter(|s| s.street()) {
        k.street(&[*s], &Street { wall: "Base", bay: 5.0, pier: 0.35, end: 0.35, head: 0.12, shop: &shop, entry: Entry { wide: 3.2, head: 0.4, frame: "Metal", ..ENTRY }, ..STREET }, head, 0.0);
    }
}
