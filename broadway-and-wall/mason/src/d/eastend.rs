//! GREY BRICK APARTMENTS, after 40 East End Avenue, New York, 2019: charcoal brick, tall bronze casements in ones and twos,
//! limestone round the base and the top, and in thin belts right across. The wall is one brick everywhere: what frames its
//! windows is relief. Shapes: brick uprights and a belt every few floors up to a framed top; loggias on a terrace over single
//! frames of brick, one above the other; a corner that stands out of the wall with windows that turn it.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 4.8;
const FL: f64 = 3.4;
/// a casement: its sill and its head over the floor
const SILL: f64 = 0.42;
const HEAD: f64 = 2.88;
/// how wide the brick frame round a group of windows is
const FRAME: f64 = 0.36;

/// A front: the part of it that is brick, its bays (where the opening is, and whether it holds a pair of casements or a
/// single one), and the glazed corner of the third shape.
struct Front { s: Side, u: V2, b: Vec<(V2, bool)>, corner: Option<V2> }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.35, lot.d / 2.0 - 0.35, lot.floors as i32);
    let ring = block([-hw, -hd, hw, hd], 0.0);
    let ss = sides(&ring);
    let up = if lot.shape == 2 { if n >= 26 { 3 } else if n >= 9 { 2 } else { 1 } } else { 0 };
    let main = n - up;
    let base = if main >= 26 { 3 } else if main >= 6 { 2 } else { 1 };
    k.foot(base);
    let crown = if lot.shape != 1 { 0 } else if n >= 30 { 4 } else if n >= 18 { 3 } else if n >= 8 { 2 } else { 1 };
    let shaft = main - crown;
    let cor = if lot.shape == 3 { (lot.w.min(lot.d) * 0.3).clamp(3.0, 4.6) } else { 0.0 };
    let fronts: Vec<Front> = ss.iter().map(|s| bays(s, cor)).collect();
    let (z0, roof) = (k.z(base), k.z(main));
    for f in &fronts {
        foot(&mut k, f, lot.ground, base);
        wall(&mut k, f, z0, base..main);
        if !f.s.street() { continue }
        let pairs: Vec<V2> = f.b.iter().filter(|b| b.1).map(|b| b.0).collect();
        // (a long front is stronger at its ends and over the entrance)
        let mark = strong(pairs.len());
        for (i, c) in pairs.iter().enumerate() {
            match lot.shape {
                1 => if i % 2 == 0 || mark[i] { ladder(&mut k, &f.s, *c, base..shaft) },
                2 => if i % 2 == 0 || mark[i] { for g in (base..shaft - 1).step_by(2) { group(&mut k, &f.s, *c, g) } },
                _ => if mark[i] || pairs.len() >= 5 && i == pairs.len() / 2 || pairs.len() >= 7 && i == if f.s.main() { 0 } else { pairs.len() - 1 } { ladder(&mut k, &f.s, *c, base..shaft) },
            }
        }
    }
    // belts of stone from corner to corner: under the sills of every second to fourth floor, or a few broader ones up a plain wall
    let belts: Vec<f64> = if lot.shape == 1 { groups(base..shaft).iter().skip(1).map(|g| k.z(g.start) + SILL - 0.28).collect() } else {
        let n = (shaft - base) / if lot.shape == 3 { 5 } else { 8 };
        (1..n).map(|i| k.z(base + 2 * ((shaft - base) * i / n / 2)) - 0.10).collect()
    };
    let belt: &[V2] = if lot.shape == 1 { &[[0.28, 0.27]] } else { &[[0.34, 0.27], [0.14, 0.34]] };
    for z in &belts { k.steps(&ss, "Stone", *z, 0.0, belt); }
    k.steps(&ss, "Stone", z0, 0.0, &[[0.30, 0.42], [0.14, 0.50]]);
    let top = if crown > 0 { head(&mut k, &fronts, shaft, main) } else { k.steps(&ss, "Stone", roof - 0.34, 0.0, &[[0.30, 0.14], [0.16, 0.44], [0.18, 0.72], [0.14, 0.82]]) };
    k.roof(&ring, roof, top - roof + 0.55, "Stone", "Stone", "Roof", up > 0);
    k.area(&ring, main);
    if up == 0 {
        // and its parapet stands higher there
        for f in fronts.iter().filter(|f| f.s.street()) {
            let p: Vec<V2> = f.b.iter().filter(|b| b.1).map(|b| b.0).collect();
            let mark = strong(p.len());
            for run in runs(&mark) { if run.len() > 1 && (cor == 0.0 || !run.contains(&(if f.s.main() { p.len() - 1 } else { 0 }))) { rise(&mut k, &f.s, [p[run.start][0] - 0.7, p[run.end - 1][1] + 0.7], top) } }
        }
    }
    if cor > 0.0 { corner(&mut k, &fronts, base, main, top, &belts) }
    if up > 0 { loggia(&mut k, [hw, hd], main, n) }
    k.info
}
/// Pairs of casements and single ones in turn, with a pair in the middle of the front. The backs have single ones, further apart.
fn bays(s: &Side, cor: f64) -> Front {
    let (p, q, end) = (3.7, 2.5, 0.25);
    if !s.street() { return Front { s: *s, u: s.span(0.0), b: spread(s.l, 0.8, 4.1, 1.5).into_iter().map(|c| (c, false)).collect(), corner: None } }
    let l = s.l - cor - 2.0 * end;
    // (so many bays each side of the middle one)
    let long = |k: usize| p + 2.0 * (k / 2) as f64 * p + 2.0 * k.div_ceil(2) as f64 * q;
    let n = (0..60).min_by(|a, b| (l / long(*a)).ln().abs().total_cmp(&(l / long(*b)).ln().abs())).unwrap_or(0);
    let k = l / long(n);
    let from = if s.main() { 0.0 } else { cor };
    let mut x = from + end;
    let b = (0..=2 * n).map(|i| {
        let pair = (i + n) % 2 == 0;
        let w = k * if pair { p } else { q };
        let c = x + w / 2.0;
        x += w;
        let h = if pair { 1.25 } else { 0.58 };
        ([c - h, c + h], pair)
    }).collect();
    let u = if cor == 0.0 { s.span(0.0) } else if s.main() { [s.u0(0.0), s.l - cor] } else { [cor, s.u1(0.0)] };
    Front { s: *s, u, b, corner: if cor == 0.0 { None } else if s.main() { Some([s.l - cor, s.l]) } else { Some([0.0, cor]) } }
}
/// The brick with all its casements.
fn wall(k: &mut Kit, f: &Front, z0: f64, floors: Range<i32>) {
    let one = Win { panes: Panes::Leaves(2), frame: "Metal", deep: 0.24, bar: 0.08, sill: "Sill", ..WIN };
    let two = Win { panes: Panes::Leaves(4), ..one };
    let (rows, z) = (k.rows(floors.start, floors.end, SILL, HEAD), [z0, k.z(floors.end)]);
    if !k.m.near() {
        let cols: Vec<V2> = f.b.iter().map(|b| b.0).collect();
        k.grid(&f.s, &Grid { u: f.u, z, cols: &cols, rows: &rows, win: &two, ..GRID });
        return;
    }
    // (a pair and a single one are divided differently: each column its own strip of wall)
    let mut x = f.u[0];
    for (i, (c, pair)) in f.b.iter().enumerate() {
        let to = if i + 1 < f.b.len() { (c[1] + f.b[i + 1].0[0]) / 2.0 } else { f.u[1] };
        k.grid(&f.s, &Grid { u: [x, to], z, cols: &[*c], rows: &rows, win: if *pair { &two } else { &one }, ..GRID });
        x = to;
    }
}
/// Two floors of a bay in a frame of brick that stands out of the wall, with a balcony at the upper one.
fn group(k: &mut Kit, s: &Side, c: V2, f: i32) {
    let (z0, z1) = (k.z(f) + SILL, k.z(f + 1) + HEAD);
    for u in [[c[0] - FRAME, c[0]], [c[1], c[1] + FRAME]] { k.pier(s, "Wall", u, [0.0, 0.22], [z0, z1], false) }
    let u = [c[0] - FRAME, c[1] + FRAME];
    for z in [[z0 - 0.26, z0], [z1, z1 + 0.34]] { if k.m.near() { k.bx(s, "Wall", u, [0.0, 0.30], z, "k") } else { k.quad(s, "Wall", u, z, 0.24) } }
    balconies(k, s, c, f..f + 2);
}
/// The balconies of a bay: at every floor of a group but its lowest.
fn balconies(k: &mut Kit, s: &Side, c: V2, f: Range<i32>) { for i in f.start + 1..f.end { k.balcony(s, [c[0] - 0.1, c[1] + 0.1], 0.0, k.z(i) + 0.30, 0.62, "Wall", "solid", "Wall") } }
/// The floors a shaft is divided in between two belts: in twos, in threes and fours on a tall one.
fn groups(f: Range<i32>) -> Vec<Range<i32>> {
    let l = f.end - f.start;
    let n = (l / if l > 30 { 4 } else if l > 16 { 3 } else { 2 }).max(1);
    (0..n).map(|i| f.start + l * i / n..f.start + l * (i + 1) / n).collect()
}
/// Two uprights of brick beside a bay from the base to the top; the belts run over them.
fn ladder(k: &mut Kit, s: &Side, c: V2, floors: Range<i32>) {
    let z = [k.z(floors.start), k.z(floors.end)];
    for u in [[c[0] - FRAME, c[0]], [c[1], c[1] + FRAME]] { k.pier(s, "Wall", u, [0.0, 0.22], z, false) }
    for g in groups(floors) { balconies(k, s, c, g) }
}
/// The base: piers of limestone, and in each bay a shopfront or a window, a bronze panel and the window over it.
fn foot(k: &mut Kit, f: &Front, ground: u8, floors: i32) {
    let (s, w, top) = (&f.s, 0.30, k.z(floors));
    if !s.street() {
        let win = Win { frame: "Metal", sill: "Stone", panes: Panes::Leaves(2), ..WIN };
        let cols: Vec<V2> = f.b.iter().map(|b| b.0).collect();
        k.grid(s, &Grid { mat: "Base", u: s.span(w), z: [0.0, top], w, cols: &cols, rows: &(0..floors).map(|f| [k.z(f) + if f == 0 { 1.1 } else { SILL }, k.z(f) + if f == 0 { GH - 1.0 } else { HEAD }]).collect::<Vec<_>>(), win: &win, ..GRID });
        return;
    }
    let mid = if s.main() { f.b.len() / 2 } else { 99 };
    let mut open: Vec<V2> = f.b.iter().map(|(c, pair)| { let g = if *pair { 0.28 } else { 0.10 }; [c[0] - g, c[1] + g] }).collect();
    if let Some(c) = f.corner { open.push(if s.main() { [c[0] + 0.45, c[1] - 0.70] } else { [c[0] + 0.70, c[1] - 0.45] }) }
    // the ground floor: 0 a window, 1 a shop, 2 the entrance, 3 a front door up a stoop
    let head = GH - 0.55;
    let mut holes: Vec<(Hole, u8)> = vec![];
    for (i, u) in open.iter().enumerate() {
        if i == mid { holes.push((hole(*u, 0.0, head), 2)) }
        else if ground == 3 && u[1] - u[0] > 2.3 {
            let left = i > mid || mid == 99 && i % 4 < 2;
            let (d, r) = if left { ([u[0], u[0] + 1.15], [u[0] + 1.50, u[1]]) } else { ([u[1] - 1.15, u[1]], [u[0], u[1] - 1.50]) };
            holes.push((hole(d, STOOP, head), 3));
            holes.push((hole(r, 1.15, head), 0));
        }
        else { holes.push((hole(*u, [0.55, 0.0, 1.15][ground as usize - 1], head), (ground == 2) as u8)) }
    }
    let up: Vec<Hole> = (1..floors).flat_map(|f| { let z = [k.z(f) + 0.30, k.z(f) + HEAD]; open.iter().map(move |u| hole(*u, z[0], z[1])) }).collect();
    k.panel(s, "Base", s.span(w), [0.0, GH], w, &holes.iter().map(|h| h.0).collect::<Vec<_>>());
    if floors > 1 {
        k.panel_with(s, "Base", "Metal", s.span(w), [GH, top], w, &up);
        for u in &open { k.quad(s, "Metal", *u, [head + 0.02, k.z(1) + 0.30], w + 0.02) }
    }
    let win = Win { panes: Panes::Tee(4), frame: "Metal", deep: 0.40, bar: 0.09, ..WIN };
    let small = Win { panes: Panes::Tee(2), ..win };
    let shop = Shop { frame: "Metal", foot: "Metal", ..SHOP };
    let door = Entry { wide: 2.8, head: 0.55, frame: "Metal", cover: if ground == 3 { Cover::Cloth("Canopy") } else { Cover::Metal("Metal") }, lamps: true, ..ENTRY };
    for (i, (h, kind)) in holes.iter().enumerate() {
        match kind {
            1 => k.shop(s, h, w, "Base", &shop, if h.w() > 2.0 { Some(if i % 4 == 0 { 0.2 } else { 0.8 }) } else { None }),
            2 => k.entrance(s, h, w, "Base", &door),
            3 => stoop(k, s, h, w),
            _ => { k.win(s, h, w, "Base", if h.w() > 2.0 { &win } else { &small }); if ground == 3 { area(k, s, h.u, w) } }
        }
    }
    for h in &up { k.win(s, h, w, "Base", if h.w() > 2.0 { &win } else { &small }) }
}
/// how high the ground floor of the maisonettes lies
const STOOP: f64 = 0.66;
/// A front door of its own up three steps, with a rail on both sides.
fn stoop(k: &mut Kit, s: &Side, h: &Hole, w: f64) {
    let ([a, b], back) = (h.u, w - 0.45);
    let q = |u: f64, o: f64, z: f64| s.at(u, o, z);
    if k.m.mid() {
        k.m.quad("Base", q(a, w, STOOP), q(a, back, STOOP), q(a, back, h.z[1]), q(a, w, h.z[1]));
        k.m.quad("Base", q(b, back, STOOP), q(b, w, STOOP), q(b, w, h.z[1]), q(b, back, h.z[1]));
        k.m.quad("Base", q(a, back, h.z[1]), q(b, back, h.z[1]), q(b, w, h.z[1]), q(a, w, h.z[1]));
    }
    k.quad(s, "Door", h.u, [STOOP - 0.4, h.z[1] + 0.3], back);
    k.door(s, h.u, STOOP, STOOP + 2.35, back + 0.12, "Door", "Shop", 1);
    k.pane(s, "Shop", [a + 0.08, b - 0.08], [STOOP + 2.45, h.z[1] - 0.08], back + 0.02, 0.0);
    for i in 0..3 { k.bx(s, "Stone", [a - 0.16, b + 0.16], [w, w + 1.30 - 0.33 * i as f64], [0.22 * i as f64, 0.22 * (i + 1) as f64], "kb") }
    k.strip(s, "Stone", Some(h.u), back, w, STOOP, true);
    for u in [a - 0.09, b + 0.09] { k.rail(&[s.at(u, w + 1.24, 0.22), s.at(u, w + 0.60, STOOP), s.at(u, w, STOOP)], 0.92, "Iron") }
}
/// The area in front of a window: a hedge behind a railing.
fn area(k: &mut Kit, s: &Side, u: V2, w: f64) {
    let u = [u[0] - 0.05, u[1] + 0.05];
    k.bx(s, "Hedge", u, [w + 0.12, w + 0.82], [0.0, 0.80], "bk");
    k.rail(&[s.at(u[0], w, 0.0), s.at(u[0], w + 1.10, 0.0), s.at(u[1], w + 1.10, 0.0), s.at(u[1], w, 0.0)], 0.98, "Iron");
}
/// The stretches of a row that are marked.
fn runs(m: &[bool]) -> Vec<Range<usize>> {
    let mut v: Vec<Range<usize>> = vec![];
    for i in (0..m.len()).filter(|i| m[*i]) { match v.last_mut() { Some(r) if r.end == i => r.end = i + 1, _ => v.push(i..i + 1) } }
    v
}
/// a higher piece of parapet
fn rise(k: &mut Kit, s: &Side, u: V2, z: f64) {
    k.bx(s, "Stone", u, [-0.45, 0.10], [z, z + 1.35], "b");
    k.bx(s, "Stone", [u[0] - 0.12, u[1] + 0.12], [-0.57, 0.26], [z + 1.35, z + 1.57], "");
}
/// The top: stone piers the height of its floors between the bays, under a deep cornice. Returns the top of the cornice.
fn head(k: &mut Kit, fronts: &[Front], f0: i32, f1: i32) -> f64 {
    let ss: Vec<Side> = fronts.iter().map(|f| f.s).collect();
    let z = k.steps(&ss, "Stone", k.z(f0) - 0.12, 0.0, &[[0.24, 0.32], [0.14, 0.44]]);
    let roof = k.z(f1);
    for f in fronts {
        let s = &f.s;
        let mut at: Vec<V2> = vec![[s.u0(0.26), 0.62]];
        for q in f.b.windows(2) { let c = (q[0].0[1] + q[1].0[0]) / 2.0; at.push([c - 0.30, c + 0.30]) }
        at.push([s.l - 0.62, s.u1(0.26)]);
        for u in at { k.pier(s, "Stone", u, [0.0, 0.26], [z, roof], false) }
        if s.street() { for (c, _) in &f.b { for i in f0 + 1..f1 { k.quad(s, "Metal", *c, [k.z(i - 1) + HEAD, k.z(i) + SILL], 0.03) } } }
    }
    k.steps(&ss, "Stone", roof - 0.42, 0.0, &[[0.46, 0.30], [0.16, 0.60], [0.18, 0.90], [0.14, 1.0]])
}
/// The corner bay on both streets: it stands out of the wall in the same brick, with windows that go round the corner. The belts
/// and the cornice go round it too.
fn corner(k: &mut Kit, fronts: &[Front], base: i32, n: i32, top: f64, belts: &[f64]) {
    let out = 0.34;
    for f in fronts {
        let (s, Some(c)) = (&f.s, f.corner) else { continue };
        let main = s.main();
        let end = if main { [c[0], s.u1(out)] } else { [s.u0(out), c[1]] };
        let q = Side { a: s.p(end[0], out), l: end[1] - end[0], e: if main { [0.0, s.e[1]] } else { [s.e[0], 0.0] }, ..*s };
        let hole = if main { [0.42, q.l] } else { [0.0, q.l - 0.42] };
        let win = Win { panes: Panes::Leaves(3), frame: "Metal", deep: 0.40, bar: 0.08, sill: if k.m.l == 2 { "" } else { "Sill" }, ..WIN };
        let rows: Vec<V2> = (base..n).map(|f| [k.z(f) + SILL, k.z(f) + 2.92]).collect();
        let (z, high) = ([k.z(base), k.z(n) - 0.34], top + 1.1);
        k.grid(&q, &Grid { u: q.span(0.0), z, cols: &[hole], rows: &rows, win: &win, ..GRID });
        if !k.m.near() {
            // (from afar: the side of the opening, and sills as thin as those of the wall)
            let (a, b) = if main { (hole[0], [0.0, -win.deep]) } else { (hole[1], [-win.deep, 0.0]) };
            k.m.quad("Wall", q.at(a, b[0], rows[0][0]), q.at(a, b[1], rows[0][0]), q.at(a, b[1], z[1]), q.at(a, b[0], z[1]));
            if k.m.l == 2 { for r in &rows { k.quad(&q, "Sill", hole, [r[0] - 0.12, r[0]], 0.02) } }
        }
        // its side, where it stands out of the brick, and the stone parapet, which is higher here
        let x = if main { 0.0 } else { q.l };
        let side = |k: &mut Kit, mat: &str, w: V2, z: V2| { let p = [q.at(x, w[0], z[0]), q.at(x, w[1], z[0]), q.at(x, w[1], z[1]), q.at(x, w[0], z[1])]; if main { k.m.quad(mat, p[0], p[1], p[2], p[3]) } else { k.m.quad(mat, p[1], p[0], p[3], p[2]) } };
        side(k, "Wall", [-out, 0.0], z);
        side(k, "Stone", [-out, 0.0], [z[1], high]);
        k.quad(&q, "Stone", q.span(0.0), [z[1], high], 0.0);
        for y in belts { k.steps(&[q], "Stone", *y, 0.0, &[[0.34, 0.14], [0.14, 0.22]]); side(k, "Stone", [-0.1, 0.14], [*y, y + 0.34]); side(k, "Stone", [-0.1, 0.22], [y + 0.34, y + 0.48]) }
        k.bx(&q, "Stone", [0.0, q.l], [-0.7, 0.0], [top, high], "bf");
        k.steps(&[q], "Stone", high - 0.10, 0.0, &[[0.14, 0.12], [0.16, 0.30]]);
    }
}
/// Set back on the terrace: tall piers of stone in front of a wall of glass.
fn loggia(k: &mut Kit, h: V2, f0: i32, f1: i32) {
    let i = (h[0].min(h[1]) * 0.18).clamp(1.0, 2.4);
    let r = block([-h[0] + i, -h[1] + i, h[0] - i, h[1] - i], 0.0);
    let ss = sides(&r);
    let (z0, z1) = (k.z(f0), k.z(f1));
    for s in &ss {
        let deep = 1.1;
        let q = s.out(-deep);
        let cols = spread(q.l, 0.4, 3.1, 2.6);
        k.grid(&q, &Grid { mat: "Wall", u: q.span(0.0), z: [z0, z1], cols: &cols, rows: &k.rows(f0, f1, 0.10, 2.80), win: &Win { panes: Panes::Leaves(3), frame: "Metal", deep: 0.12, ..WIN }, apron: "Metal", ..GRID });
        let n = (s.l / 3.1).round().max(2.0);
        for j in 0..=n as i32 { let u = j as f64 * (s.l - 0.5) / n; k.bx(s, "Stone", [u, u + 0.5], [-0.5, 0.0], [z0, z1], "bt") }
        k.strip(s, "Stone", None, -deep, 0.0, z1 - 0.01, false);
    }
    k.steps(&ss, "Stone", z1, 0.0, &[[0.34, 0.10], [0.16, 0.38], [0.14, 0.48]]);
    k.roof(&r, z1 + 0.34, 0.60, "Stone", "Stone", "Roof", false);
    k.area(&r, f1 - f0);
}
