//! BLACK GRANITE PIERS, after a tower on the Avenue of the Americas, New York, 1965: dark granite piers with a slanting face to
//! either side, and between them windows as wide as they are, from the pavement to the roof without a break. The light
//! takes one side of every pier and leaves the other: that is the whole ornament. Shapes: sheer; two set-backs; cut corners.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const GH: f64 = 5.4;
const FL: f64 = 3.7;
/// how far a pier's edge stands in front of the wall, and how far to the side of it its faces run
const OUT: f64 = 0.55;
const RUN: f64 = 0.76;
/// the flat nose of the broad piers: at the corners and between the parts of a long front
const NOSE: f64 = 0.9;
const PAR: f64 = 0.95;
const ATTIC: f64 = 1.70;

/// A wall and its openings.
struct Front { s: Side, cols: Vec<V2> }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - OUT - 0.05, lot.d / 2.0 - OUT - 0.05, lot.floors as i32);
    let slim = 2.0 * hw.min(hd);
    let cut = if lot.shape == 3 { cl(slim * 0.2, 1.5, 6.5) } else { 0.0 };
    // a tall building has a hall of two floors, unless there are shops
    let hall = if n > 11 && lot.ground != 2 { 2 } else { 1 };
    k.foot(hall);
    // the last floor of each tier
    let ends = match (lot.shape, n) { (2, 10..) => vec![n - 2 * (n / 5), n - n / 5, n], (2, _) => vec![n - n / 3, n], _ => vec![n] };
    let (mut r, mut from) = ([-hw, -hd, hw, hd], 0);
    for (i, &to) in ends.iter().enumerate() {
        let ring = octagon(r, cut);
        let f: Vec<Front> = sides(&ring).into_iter().map(|s| Front { cols: slots(&k, s.l), s }).collect();
        let last = to == n;
        // (the top floor is a taller one)
        let z1 = k.z(to) + if last { if n > 11 { 1.5 } else { 0.8 } } else { 0.0 };
        let z0 = if i == 0 { ground(&mut k, &f, lot.ground, hall, cl(slim * 0.14, 1.5, 2.6)); k.z(hall) } else { k.z(from) };
        let mut rows = k.rows(from.max(hall), to, 0.50, 3.20);
        if last { let e = rows.len() - 1; rows[e] = [k.z(n - 1) + 0.35, z1 - 0.25] }
        let win = Win { panes: Panes::One, deep: 0.20, bar: 0.08, ..WIN };
        for a in &f {
            // (the backs of a very large building are drawn as from further off)
            let was = k.m.l;
            if k.lean == 2 && !a.s.street() { k.m.l = was.max(1) }
            k.grid(&a.s, &Grid { mat: "Panel", u: a.s.span(0.0), z: [z0, z1], cols: &a.cols, rows: &rows, win: &win, ..GRID });
            k.m.l = was;
        }
        let up = short(&f, lot.ground);
        let par = if last { ATTIC } else { PAR };
        piers(&mut k, &f, |a, j| if i > 0 { z0 } else if up[a].contains(&j) { SHOP_TOP + 0.7 } else { 0.0 }, z1 + par);
        k.roof(&ring, z1, par + if last { 0.66 } else { -0.13 }, if last { "Panel" } else { "Wall" }, "Cap", "Roof", !last);
        if last { k.steps(&sides(&ring), "Cap", z1 + par, 0.0, &[[0.16, OUT - 0.10], [0.62, OUT + 0.12]]); }
        k.area(&ring, to - from);
        from = to;
        let step = |l: f64| cl(l * 0.12, 1.2, 3.05);
        let (x, y) = (step(2.0 * hw), step(2.0 * hd));
        r = [r[0] + x, r[1] + y, r[2] - x, r[3] - y];
    }
    k.info
}
/// A rectangle with all its corners cut off.
fn octagon(r: [f64; 4], c: f64) -> Vec<V2> {
    let [x0, y0, x1, y1] = r;
    if c < 0.05 { return rect(x0, y0, x1, y1) }
    vec![[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]]
}
/// The openings of a front `l` long, as wide as the piers between them. A long front has three parts and more, with a broad pier between two.
fn slots(k: &Kit, l: f64) -> Vec<V2> {
    let end = RUN + 0.2;
    let pitch = if k.lean == 2 { 3.4 } else { 3.05 };
    let parts = if l < 40.0 { 1 } else { 2 * (l / 44.0).round() as usize + 1 };
    let free = l - 2.0 * end - (parts - 1) as f64 * NOSE;
    let n = round_even(free / pitch + 0.5).max(parts as f64) as usize;
    let b = free / (n as f64 - 0.5);
    // (the middle part takes what is over)
    let mut size = vec![n / parts; parts];
    let mut rest = n % parts;
    if rest % 2 == 1 { size[parts / 2] += 1; rest -= 1 }
    for i in 0..rest / 2 { size[i] += 1; size[parts - 1 - i] += 1 }
    let mut u = end;
    let mut cols = vec![];
    for q in size { for _ in 0..q { cols.push([u, u + b / 2.0]); u += b } u += NOSE }
    cols
}
/// The piers round an outline, each from its own foot (`foot`: which wall, which pier of it) up to `top`.
fn piers(k: &mut Kit, f: &[Front], foot: impl Fn(usize, usize) -> f64, top: f64) {
    for (i, a) in f.iter().enumerate() {
        let b = &f[(i + 1) % f.len()];
        let n = a.cols.len();
        for j in 1..=n {
            let u = a.cols[j - 1][1];
            // (its foot a finger inside the wall, or one sees through the joint)
            let mut p = vec![a.s.p(u - 0.015, -0.012)];
            if j < n {
                let v = a.cols[j][0];
                let run = RUN.min((v - u) / 2.0);
                p.push(a.s.p(u + run, OUT));
                if v - u - 2.0 * run > 0.02 { p.push(a.s.p(v - run, OUT)) }
                p.push(a.s.p(v + 0.015, -0.012));
            } else {
                let v = b.cols[0][0];
                p.extend([a.s.p(u + RUN, OUT), b.s.p(v - RUN, OUT), b.s.p(v + 0.015, -0.012)]);
            }
            let z0 = foot(i, if j < n { j } else { 0 });
            let mut x = 0.0;
            for q in p.windows(2) {
                let l = (q[1][0] - q[0][0]).hypot(q[1][1] - q[0][1]);
                k.m.quad_uv("Wall", at(q[0], z0), at(q[1], z0), at(q[1], top), at(q[0], top), [[x, z0], [x + l, z0], [x + l, top], [x, top]], [0.0; 2]);
                x += l;
            }
            let lid: Vec<V3> = p.iter().map(|q| at(*q, top)).collect();
            k.m.poly("Cap", &lid);
        }
    }
}
/// The openings in the middle of the main front that are doors: two of an even number, else one, or three of a long front. A
/// narrow front with a shop has its door beside it.
fn doors(a: &Front, kind: u8) -> std::ops::Range<usize> {
    let n = a.cols.len();
    if !a.s.main() { return n..n }
    if n == 2 && kind == 2 { return 0..1 }
    let m = if n % 2 == 0 { 2 } else if n >= 7 { 3 } else { 1 };
    (n - m) / 2..(n + m) / 2
}
/// The shops of a front: two openings each, counted from its corners, one where a broad pier or the doors leave no more.
fn shops(a: &Front) -> Vec<[usize; 2]> {
    let (n, way) = (a.cols.len(), doors(a, 2));
    let near = |i: usize| a.cols[i + 1][0] - a.cols[i][1] < 2.0 * RUN + 0.3;
    let mut v = vec![];
    let mut i = 0;
    while i < way.start { let two = i + 1 < way.start && near(i); v.push([i, i + two as usize]); i += 1 + two as usize }
    let mut j = n;
    while j > way.end { let two = j - 1 > way.end && near(j - 2); v.push([j - 1 - two as usize, j - 1]); j -= 1 + two as usize }
    v
}
/// Which piers stop over a shop.
fn short(f: &[Front], kind: u8) -> Vec<Vec<usize>> { f.iter().map(|a| if kind == 2 && a.s.street() { shops(a).iter().filter(|q| q[1] > q[0]).map(|q| q[1]).collect() } else { vec![] }).collect() }

fn ground(k: &mut Kit, f: &[Front], kind: u8, hall: i32, deep: f64) {
    let up = k.z(hall);
    let head = up - 0.60;
    let tall = Win { panes: Panes::Tee(1), deep: 0.30, bar: 0.09, glass: "Shop", ..WIN };
    let door = Entry { frame: "Metal", ..ENTRY };
    let shop = Shop { frame: "Metal", awning: "", deep: 0.30, ..SHOP };
    // (the doors of the house first: the game takes the first for the main one)
    let mut order: Vec<&Front> = f.iter().collect();
    order.sort_by_key(|a| !a.s.main());
    for a in order {
        let (s, way) = (&a.s, doors(a, kind));
        let on = s.street();
        if on && kind == 3 && !s.cut() {
            let e = f.iter().position(|b| b.s.a == s.a).unwrap();
            let open = |b: &Front| b.s.street() && !b.s.cut();
            porch(k, a, &way, up, deep, [open(&f[(e + f.len() - 1) % f.len()]), open(&f[(e + 1) % f.len()])]);
            continue;
        }
        let row = if on && kind == 2 { shops(a) } else { vec![] };
        let mut holes: Vec<Hole> = way.clone().map(|i| hole(a.cols[i], 0.0, if kind == 2 { SHOP_TOP } else { head })).collect();
        holes.extend(row.iter().map(|q| hole([a.cols[q[0]][0], a.cols[q[1]][1]], 0.0, SHOP_TOP)));
        if row.is_empty() { holes.extend((0..a.cols.len()).filter(|i| !way.contains(i)).map(|i| hole(a.cols[i], if on { 0.30 } else { 1.3 }, head))) }
        k.panel(s, "Panel", s.span(0.0), [0.0, up], 0.0, &holes);
        for (i, h) in holes.iter().enumerate() {
            if i < way.len() { k.entrance(s, h, 0.0, "Metal", &door) } else if h.z[0] == 0.0 { k.shop(s, h, 0.0, "Panel", &shop, Some(if i % 2 == 0 { 0.2 } else { 0.8 })) } else { k.win(s, h, 0.0, "Panel", &tall) }
        }
        if !way.is_empty() { roof_over(k, a, &way) }
    }
    if kind == 2 {
        // the beam that carries the short piers
        let ring: Vec<V2> = f.iter().flat_map(|a| [a.s.p(a.cols[0][0] - RUN, OUT + 0.03), a.s.p(a.cols[a.cols.len() - 1][1] + RUN, OUT + 0.03)]).collect();
        k.m.prism("Wall", &ring, SHOP_TOP + 0.05, SHOP_TOP + 0.75, Some("Cap"), Some("Wall"));
    }
}
const SHOP_TOP: f64 = GH - 1.05;
/// One bronze roof over the doors, past the piers.
fn roof_over(k: &mut Kit, a: &Front, way: &std::ops::Range<usize>) {
    let u = [(a.cols[way.start][0] - RUN).max(0.1), (a.cols[way.end - 1][1] + RUN).min(a.s.l - 0.1)];
    k.marquee(&a.s, u, 0.0, 3.15, OUT + 0.95, 0.34, "Metal");
}
/// A porch behind the piers: they stand free, and the hall's glass is a few steps back. It goes round the street corner.
fn porch(k: &mut Kit, a: &Front, way: &std::ops::Range<usize>, up: f64, deep: f64, round: [bool; 2]) {
    let (s, n) = (&a.s, a.cols.len());
    let head = up - 0.60;
    let holes: Vec<Hole> = a.cols.iter().map(|c| hole(*c, 0.0, head)).collect();
    k.panel(s, "Panel", s.span(0.0), [0.0, up], 0.0, &holes);
    // the room: its floor, its ceiling, and its ends where it does not go on round the corner
    let u = [if round[0] { 0.0 } else { a.cols[0][0] }, if round[1] { s.l } else { a.cols[n - 1][1] }];
    let i = [if round[0] { deep } else { u[0] }, if round[1] { s.l - deep } else { u[1] }];
    let q = |u: f64, w: f64, z: f64| s.at(u, w, z);
    // (the corner itself belongs to the main front)
    let f = [if round[0] { deep } else { u[0] }, u[1]];
    k.m.quad("Foot", q(f[0], 0.0, 0.03), q(f[1], 0.0, 0.03), q(f[1], -deep, 0.03), q(f[0], -deep, 0.03));
    k.m.quad("Stone", q(f[0], -deep, head), q(f[1], -deep, head), q(f[1], 0.0, head), q(f[0], 0.0, head));
    if !round[0] { k.m.quad("Wall", q(u[0], 0.0, 0.0), q(u[0], -deep, 0.0), q(u[0], -deep, head), q(u[0], 0.0, head)) }
    if !round[1] { k.m.quad("Wall", q(u[1], -deep, 0.0), q(u[1], 0.0, 0.0), q(u[1], 0.0, head), q(u[1], -deep, head)) }
    if k.m.near() { for c in &a.cols { k.strip(s, "Glow", Some([c[0] + 0.3, c[1] - 0.3]), -deep * 0.5 - 0.1, -deep * 0.5 + 0.1, head - 0.01, false) } }
    let t = s.part(i[0], i[1]);
    let glass = Win { panes: Panes::Tee(2), deep: 0.12, frame: "Metal", bar: 0.09, glass: "Shop", ..WIN };
    let mut inner: Vec<(Hole, bool)> = vec![];
    for (j, c) in a.cols.iter().enumerate() {
        let door = way.contains(&j);
        let c = if door { *c } else { [(c[0] - 0.5).max(i[0] + 0.12), (c[1] + 0.5).min(i[1] - 0.12)] };
        if c[1] - c[0] > 0.7 { inner.push((hole([c[0] - i[0], c[1] - i[0]], if door { 0.0 } else { 0.25 }, head - 0.15), door)) }
    }
    let only: Vec<Hole> = inner.iter().map(|h| h.0).collect();
    k.panel(&t, "Stone", t.span(0.0), [0.0, head], -deep, &only);
    for (h, door) in &inner { if *door { k.entrance(&t, h, -deep, "Stone", &Entry { frame: "Metal", ..ENTRY }) } else { k.win(&t, h, -deep, "Stone", &glass) } }
}
