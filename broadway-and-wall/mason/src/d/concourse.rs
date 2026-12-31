//! CONCOURSE FLATS, after the apartment houses of the Grand Concourse, the Bronx, 1937: buff brick with bands of dark brick from
//! window to window, steel casements that turn the building's corners, and over a fluted stone doorway a stack of piers in the
//! brick of the wall that breaks through the parapet, with the dark bands running on across them. Shapes: the banded block; its top floors set back behind rails; a rounded street corner.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const GH: f64 = 4.5;
const FL: f64 = 3.25;
/// a window from the floor: its sill and its head
const SILL: f64 = 0.72;
const HEAD: f64 = 2.70;
/// from one window to the next, and a window's width
const PITCH: f64 = 3.5;
const WIDE: f64 = 2.1;
/// how far the wall between two floors stands in front of the windows' band
const OUT: f64 = 0.12;
/// how far the piers of a stack stand out, and how wide they are
const PIER: V2 = [0.50, 0.46];
/// half the width of the doorway's stone
const GATE: f64 = 2.4;
/// the long canopy: its underside and its top
const SHELF: V2 = [3.55, 3.89];

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    k.foot(1);
    let (hw, hd, n) = (lot.w / 2.0, lot.d / 2.0, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    // (each floor steps back by `set`; the last is at least a room wide)
    let set = cl(slim * 0.09, 1.2, 2.2);
    let steps = if lot.shape == 2 && n >= 3 { (n / 4).clamp(1, 3).min(((slim - 4.4) / (2.0 * set)) as i32) } else { 0 };
    let main = n - steps;
    let b = [-hw + 0.35, -hd + 0.55, hw - 0.55, hd - 0.35];
    let r = if lot.shape == 3 { cl(slim * 0.22, 1.8, 5.0) } else { 0.0 };
    let bend = k.m.pick(6, 4, 3);
    let ring = rounded(b, [0.0, r, 0.0, 0.0], bend);
    let ss = sides(&ring);
    let corner = cl(slim * 0.11, 1.3, 2.4);
    // (under a rounded corner the street level is cut straight, with a door in the cut)
    let low = sides(&block(b, r));
    for s in &low { ground(&mut k, s, &lot) }
    if k.m.near() { for z in [GH - 0.56, GH - 0.32] { k.steps(&low, "Wall", z, 0.0, &[[0.11, 0.04]]); } }
    // (between the cut and the round over it: a soffit of stone; the long canopy goes back to the cut)
    if r > 0.0 {
        let arc = |y: f64| ring[1..=bend + 1].iter().map(|q| at(*q, y)).collect::<Vec<V3>>();
        let under = |y: f64| arc(y).into_iter().rev().collect::<Vec<V3>>();
        k.m.poly("Stone", &under(GH - 0.05));
        if lot.ground == 3 { k.m.poly("Metal", &under(SHELF[0])); k.m.poly("Metal", &arc(SHELF[1])) }
    }
    if lot.ground == 3 { shelf(&mut k, &ss, "Metal", SHELF, 1.25) }
    k.steps(&ss, "Stone", GH - 0.05, 0.0, &[[0.30, 0.26]]);
    for s in &ss { front(&mut k, s, corner, GH + 0.25, 1, main, true) }
    let roof = k.z(main);
    let top = crown(&mut k, &ss, roof);
    k.roof(&ring, roof, top - roof - 0.13, "Wall", "Stone", "Roof", steps > 0);
    k.area(&ring, main);
    for i in 1..=steps {
        let d = set * i as f64;
        let ring = rect(b[0] + d, b[1] + d, b[2] - d, b[3] - d);
        let ss = sides(&ring);
        let f = main + i - 1;
        let (z0, z) = (k.z(f), k.z(f + 1));
        for s in &ss { front(&mut k, s, corner, z0, f, f + 1, false) }
        k.steps(&ss, "Band", z - 0.35, 0.0, &[[0.22, 0.14]]);
        k.roof(&ring, z, 0.30, "Wall", "Stone", "Roof", i < steps);
        for s in &ss { rails(&mut k, s, z + 0.43) }
        k.area(&ring, 1);
    }
    k.info
}
/// Where the stacks of piers stand on a front: one in its middle, on a long front one more on each side for every 27 m; and half
/// their width.
fn stacks(s: &Side) -> (Vec<f64>, f64) {
    if !s.street() || s.l < 9.5 { return (vec![], 0.0) }
    let n = 1 + 2 * (s.l / 54.0).floor() as usize;
    ((0..n).map(|i| s.l * (i as f64 + 0.5) / n as f64).collect(), cl(s.l * 0.11, 1.45, GATE))
}
/// The windows of a piece of a front: at a corner of the building one that goes round it.
fn cols(s: &Side, u: V2, corner: f64) -> Vec<V2> {
    let at = [u[0] < 0.01 && s.e[0] > 0.0, u[1] > s.l - 0.01 && s.e[1] > 0.0];
    let gap = PITCH - WIDE;
    let (a, b) = (if at[0] { corner + gap / 2.0 } else { u[0] }, if at[1] { s.l - corner - gap / 2.0 } else { u[1] });
    let mut c = vec![];
    if at[0] { c.push([0.0, corner]) }
    if b - a > 1.5 { c.extend(spread(b - a, 0.0, PITCH, if s.street() { WIDE } else { 1.5 }).iter().map(|c| [c[0] + a, c[1] + a])) }
    if at[1] { c.push([s.l - corner, s.l]) }
    c
}
/// Some floors of a front: windows and dark bands in turn, plain brick between the floors, and the stacks.
fn front(k: &mut Kit, s: &Side, corner: f64, z0: f64, f0: i32, f1: i32, tall: bool) {
    let (rows, z1) = (k.rows(f0, f1, SILL, HEAD), k.z(f1));
    let steel = Win { panes: Panes::Steel(3, 4), bar: 0.07, deep: 0.16, ..WIN };
    let (at, half) = if tall { stacks(s) } else { (vec![], 0.0) };
    let mut from = 0.0;
    for i in 0..=at.len() {
        let to = if i < at.len() { at[i] - half } else { s.l };
        let u = [from, to];
        // (a front that is part of a curve is all window)
        let c = if s.l < 2.0 { vec![[0.0, s.l]] } else { cols(s, u, corner) };
        banded(k, s, u, [z0, z1], &c, &rows, &steel);
        if i < at.len() { stack(k, s, at[i], half, [z0, z1], &rows); from = at[i] + half }
    }
}
fn banded(k: &mut Kit, s: &Side, u: V2, z: V2, cols: &[V2], rows: &[V2], win: &Win) {
    let far = k.m.l == 2;
    // (from afar the bands and the brick between them are one paint; further off the brick has the light of its ledges in it)
    let (mat, plain) = (if k.m.near() || !s.street() { "Wall" } else { "Pier" }, if far { "Far" } else { "Wall" });
    if far { k.grid(s, &Grid { mat: if s.street() { mat } else { plain }, u, z, cols, rows: &[[rows[0][0], rows[rows.len() - 1][1]]], win: &Win { panes: Panes::One, bar: 0.0, deep: 0.03, ..*win }, ..GRID }) } else { k.grid(s, &Grid { mat, u, z, cols, rows, win, ..GRID }) }
    let part = s.part(u[0], u[1]);
    let mut y = z[0];
    for r in rows.iter().chain([&[z[1], z[1]]]) {
        if r[0] - y > 0.1 { if far { k.quad(&part, plain, part.span(0.02), [y, r[0]], 0.02) } else { k.steps(&[part], plain, y, 0.0, &[[r[0] - y, OUT]]); } }
        y = r[1];
    }
    if !k.m.near() || !s.street() { return }
    let mut x = u[0];
    for c in cols.iter().chain([&[u[1], u[1]]]) {
        if c[0] - x > 0.1 { for r in rows { let h = (r[1] - r[0]) / 7.0; for i in [1.0, 3.0, 5.0] { k.quad(s, "Band", [x, c[0]], [r[0] + h * i, r[0] + h * (i + 1.0)], 0.02) } } }
        x = c[1];
    }
}
/// A stack: narrow windows between piers of the wall's own brick with the wall's own bands, told apart by how far they stand out. Over the roof its wall stands up as a stepped gable with the piers in front.
fn stack(k: &mut Kit, s: &Side, c: f64, half: f64, z: V2, rows: &[V2]) {
    let plain = if k.m.l == 2 { "Far" } else { "Wall" };
    let n = ((2.0 * half - PIER[1]) / 1.45).round().max(1.0) as usize;
    let one = (2.0 * half - PIER[1]) / n as f64;
    let x = |i: usize| c - half + one * i as f64;
    let cols: Vec<V2> = (0..n).map(|i| [x(i) + PIER[1], x(i + 1)]).collect();
    k.grid(s, &Grid { mat: plain, u: [c - half, c + half], z, cols: &cols, rows, win: &Win { panes: Panes::Steel(2, 4), bar: 0.07, deep: 0.16, ..WIN }, ..GRID });
    // over the roof: how high the wall stands between two piers, and each pier a little higher than the wall beside it
    let wall = |i: usize| z[1] + 2.05 + 0.85 * i.min(n - 1 - i).min(1) as f64;
    for i in 0..n {
        let (t, u) = (wall(i), [x(i) + 0.05, x(i + 1) + PIER[1] - 0.05]);
        k.bx(s, plain, u, [-0.38, 0.20], [z[1], t], "b");
        k.bx(s, "Stone", u, [-0.43, 0.30], [t, t + 0.18], "b");
        if k.m.near() { for j in 0..3 { let v = cols[i][0] + (one - PIER[1]) * (j as f64 + 0.5) / 3.0; k.bx(s, "Wall", [v - 0.06, v + 0.06], [0.20, 0.27], [z[1] + 1.18, t], "kbt") } }
    }
    for i in 0..=n {
        let (a, t) = (x(i), wall(i.min(n - 1)).max(wall(i.max(1) - 1)) + 0.34);
        k.pier(s, plain, [a, a + PIER[1]], [0.0, PIER[0]], [z[0], t], true);
        // the bands of the wall beside go on round it
        for r in rows {
            let (h, u, w) = ((r[1] - r[0]) / 7.0, [a - 0.02, a + PIER[1] + 0.02], [0.0, PIER[0] + 0.02]);
            match k.m.l {
                0 => for j in [1.0, 3.0, 5.0] { k.bx(s, "Band", u, w, [r[0] + h * j, r[0] + h * (j + 1.0)], "kbt") },
                1 => k.bx(s, "Pier", u, w, *r, "kbt"),
                _ => k.quad(s, "Pier", u, *r, w[1] + 0.02),
            }
        }
        k.bx(s, "Stone", [a - 0.04, a + PIER[1] + 0.04], [-0.04, PIER[0] + 0.07], [t, t + 0.16], "b");
    }
}
/// Three bars on posts along a roof's edge, as on a ship.
fn rails(k: &mut Kit, s: &Side, z: f64) {
    let (w, h) = ([-0.20, -0.14], 0.28);
    if !k.m.near() { if k.m.mid() { k.bx(s, "Iron", s.span(w[1]), w, [z + 0.62, z + 0.84], "blr") } return }
    for i in 1..=3 { let y = z + h * i as f64; k.bx(s, "Iron", s.span(w[1]), w, [y - 0.05, y], "blr") }
    let n = (s.l / 2.4).round().max(1.0) as usize;
    for i in 0..n { let u = s.l * (i as f64 + 0.5) / n as f64; k.bx(s, "Iron", [u - 0.03, u + 0.03], w, [z, z + 3.0 * h - 0.05], "tb") }
}
/// Dark and light bands that step out under the coping. Returns its top.
fn crown(k: &mut Kit, ss: &[Side], z: f64) -> f64 {
    let mut y = z - 0.30;
    for (mat, h, out) in [("Band", 0.24, 0.18), ("Wall", 0.26, 0.16), ("Band", 0.24, 0.26), ("Wall", 0.26, 0.24), ("Band", 0.24, 0.34)] { y = k.steps(ss, mat, y, 0.0, &[[h, out]]) }
    k.steps(ss, "Stone", y, 0.0, &[[0.22, 0.42]])
}

/// The street level of a side.
fn ground(k: &mut Kit, s: &Side, lot: &Lot) {
    let win = Win { panes: Panes::Steel(3, 3), sill: "Stone", deep: 0.2, ..WIN };
    let shop = Shop { awning: if lot.ground == 2 { "Awning" } else { "" }, ..SHOP };
    let g = Street { wall: "Base", bay: if lot.ground == 1 { 0.0 } else { 4.6 }, pier: 0.8, end: 0.7, head: if lot.ground == 3 { 1.0 } else { 0.7 }, shop: &shop, entry: Entry { wide: 0.0, ..ENTRY }, win: &win, win_wide: 1.9, back: PITCH, sill: 1.3, ..STREET };
    if !s.main() { k.street(&[*s], &g, GH, 0.0); return }
    let (c, half) = (s.l / 2.0, GATE.min(s.l * 0.45));
    for u in [[0.0, c - half], [c + half, s.l]] {
        if u[1] - u[0] > 2.6 { k.street(&[s.part(u[0], u[1])], &g, GH, 0.0); if lot.ground == 1 { hedge(k, s, u) } } else { k.quad(s, "Base", u, [0.0, GH], 0.0) }
    }
    gate(k, s, c, half, lot.ground == 3);
}
/// A low hedge behind a stone kerb.
fn hedge(k: &mut Kit, s: &Side, u: V2) {
    let u = [u[0] + 0.3, u[1] - 0.5];
    k.bx(s, "Stone", u, [0.0, 0.52], [0.0, 0.28], "kb");
    k.bx(s, "Hedge", [u[0] + 0.08, u[1] - 0.08], [0.0, 0.44], [0.28, 0.95], "kb");
}
/// The doorway: cast stone in three frames that step in towards the door, ribs over it, a round lamp on each side.
fn gate(k: &mut Kit, s: &Side, c: f64, half: f64, low: bool) {
    let h = hole([c - 1.25, c + 1.25], 0.0, 3.1);
    k.panel(s, "Stone", [c - half, c + half], [0.0, GH], 0.0, &[h]);
    k.entrance(s, &h, 0.0, "Stone", &Entry { cover: Cover::None, ..ENTRY });
    if low { return }
    let n = if half > 2.2 { k.m.pick(3, 1, 1) } else { 1 };
    let t = (half - 1.4) / n as f64;
    for i in 0..n {
        let (a, out, top) = (half - t * i as f64, 0.46 - 0.13 * i as f64, 5.05 - t * i as f64);
        for u in [[c - a, c - a + t], [c + a - t, c + a]] { k.bx(s, "Stone", u, [0.0, out], [0.0, top], "kb") }
        k.bx(s, "Stone", [c - a + t, c + a - t], [0.0, out], [top - t, top], "k");
    }
    if !k.m.near() { return }
    for i in 0..11 { let u = c + (i as f64 - 5.0) * 0.23; k.bx(s, "Stone", [u - 0.06, u + 0.06], [0.0, 0.12], [3.22, 4.0], "kbt") }
    for u in [c - half - 0.34, c + half + 0.34] { globe(k, s, u, 0.24, 2.7, 0.21) }
}
/// A round lamp on a bracket.
fn globe(k: &mut Kit, s: &Side, u: f64, w: f64, z: f64, r: f64) {
    let p = s.p(u, w);
    let ring = |f: f64| ngon(p[0], p[1], r * f, 8, 0.5);
    k.bx(s, "Iron", [u - 0.05, u + 0.05], [0.0, w], [z - r - 0.10, z - r], "k");
    k.m.loft("Glow", &ring(0.45), &ring(1.0), z - r, z - r * 0.4);
    k.m.loft("Glow", &ring(1.0), &ring(1.0), z - r * 0.4, z + r * 0.4);
    k.m.loft("Glow", &ring(1.0), &ring(0.45), z + r * 0.4, z + r);
    k.m.poly("Glow", &ring(0.45).iter().map(|q| at(*q, z + r)).collect::<Vec<_>>());
}
/// A flat roof of metal over the pavement along the streets, round their corner, closed where a back begins.
fn shelf(k: &mut Kit, ss: &[Side], mat: &str, z: V2, out: f64) {
    let n = ss.len();
    for (i, s) in ss.iter().enumerate().filter(|s| s.1.street()) {
        let end = [!ss[(i + n - 1) % n].street(), !ss[(i + 1) % n].street()];
        let at = |w: f64| [if end[0] { 0.0 } else { s.u0(w) }, if end[1] { s.l } else { s.u1(w) }];
        let (a, b) = (at(0.0), at(out));
        let q = |u: f64, w: f64, z: f64| s.at(u, w, z);
        let [z, top] = z;
        k.quad(s, mat, b, [z, top], out);
        for (y, up) in [(top, true), (z, false)] {
            let p = [q(a[0], 0.0, y), q(b[0], out, y), q(b[1], out, y), q(a[1], 0.0, y)];
            if up { k.m.poly(mat, &p) } else if k.m.mid() { k.m.poly(mat, &[p[3], p[2], p[1], p[0]]) }
        }
        if end[0] { k.m.quad(mat, q(0.0, 0.0, z), q(0.0, out, z), q(0.0, out, top), q(0.0, 0.0, top)) }
        if end[1] { k.m.quad(mat, q(s.l, out, z), q(s.l, 0.0, z), q(s.l, 0.0, top), q(s.l, out, top)) }
        // a line of light under it
        if k.m.near() { let m = |w: f64| { let v = at(w); [v[0] + if end[0] { 0.3 } else { 0.0 }, v[1] - if end[1] { 0.3 } else { 0.0 }] }; let (a, b) = (m(out - 0.34), m(out - 0.14)); k.m.poly("Glow", &[q(a[1], out - 0.34, z - 0.006), q(b[1], out - 0.14, z - 0.006), q(b[0], out - 0.14, z - 0.006), q(a[0], out - 0.34, z - 0.006)]) }
    }
}
