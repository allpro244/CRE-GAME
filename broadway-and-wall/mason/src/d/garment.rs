//! GARMENT LOFT, after the Garment Center Capitol, Seventh Avenue, New York, 1921: buff brick piers from the street to the
//! first setback, three wide steel windows between each two, then the steps the zoning of 1916 asked for, each with its own
//! parapet of stone. Shapes: the full stair of setbacks; a sheer block with a tall attic; a cut street corner under two steps.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 5.2;
const FL: f64 = 3.7;
/// a bay with its three windows, the brick pier between two bays, and how far that stands out
const PITCH: f64 = 5.5;
const PIER: f64 = 1.05;
const OUT: f64 = 0.28;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.32 - OUT, lot.d / 2.0 - 0.32 - OUT, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let set = (slim * 0.085).clamp(1.3, 2.6);
    let cut = if lot.shape == 3 && slim > 9.0 { (slim * 0.17).clamp(2.2, 4.2) } else { 0.0 };
    let tiers = match lot.shape {
        1 => setbacks(n, slim, if n >= 24 { 0.56 } else { 0.62 }, if n >= 28 { 4 } else if n >= 13 { 2 } else { 1 }, set, 7.0),
        2 => vec![(0, n, 0.0)],
        _ => setbacks(n, slim, 0.82, if n >= 28 { 4 } else if n >= 13 { 2 } else { 1 }, set, 7.0).into_iter().take(3).collect(),
    };
    let base = if tiers[0].1 >= 12 { 3 } else if tiers[0].1 >= 5 { 2 } else { 1 };
    k.foot(base);
    let last = tiers.len() - 1;
    for (i, &(f0, f1, d)) in tiers.iter().enumerate() {
        let f1 = if i == last { n } else { f1 };
        let ring = block(grow([-hw, -hd, hw, hd], -d), if cut > 0.0 { cut.min(cut * 0.9 + d * 0.1) } else { 0.0 });
        let ss = sides(&ring);
        let mut z = k.z(f0);
        let mut from = f0;
        if i == 0 {
            foot(&mut k, &ss, lot.ground, base);
            z = k.ledge(&ss, "Stone", k.z(base) - 0.34, 0.0, &[[0.22, 0.34], [0.16, 0.46], [0.18, 0.56]]);
            from = base;
        }
        // on a sheer block the last two floors are one tall row between stone lines
        let attic = if i == last && f1 - from >= 5 { if lot.shape == 2 && n >= 9 { 2 } else { 1 } } else { 0 };
        for s in &ss { shaft(&mut k, s, z, from..f1 - attic, false) }
        if attic > 0 {
            let y = k.ledge(&ss, "Stone", k.z(f1 - attic) - 0.14, 0.0, &[[0.18, 0.32], [0.16, 0.40]]);
            for s in &ss { shaft(&mut k, s, y, f1 - attic..f1, true) }
        }
        top(&mut k, &ring, &ss, f1, i == last);
        k.area(&ring, f1 - f0);
    }
    k.info
}
/// The bays of a wall: how many, how wide, and the solid brick at its ends.
fn bays(s: &Side) -> (usize, f64, f64) {
    let e = PIER * 0.62;
    let n = round_even((s.l - 2.0 * e) / PITCH).max(1.0) as usize;
    (n, (s.l - 2.0 * e) / n as f64, e)
}
fn piers(s: &Side) -> Vec<V2> {
    let (n, b, e) = bays(s);
    let h = PIER / 2.0;
    (0..=n).map(|i| { let u = e + b * i as f64; if i == 0 { [s.u0(OUT), e + h] } else if i == n { [s.l - e - h, s.u1(OUT)] } else { [u - h, u + h] } }).collect()
}
fn openings(s: &Side) -> Vec<V2> { let (n, b, e) = bays(s); (0..n).map(|i| { let u = e + b * i as f64; [u + PIER / 2.0 + 0.10, u + b - PIER / 2.0 - 0.10] }).collect() }
/// so many windows in a bay this wide
fn lights(w: f64) -> usize { ((w + 0.24) / 1.45).round().clamp(1.0, 4.0) as usize }
const STEEL: Win = Win { panes: Panes::Steel(3, 4), frame: "Frame", deep: 0.26, bar: 0.06, sill: "Stone", ..WIN };

/// Some floors of brick: piers the whole height, and three steel windows to a bay over a panel of darker brick. `rich`: the
/// attic, in stone.
fn shaft(k: &mut Kit, s: &Side, z0: f64, f: Range<i32>, rich: bool) {
    if f.is_empty() { return }
    let z = [z0, k.z(f.end)];
    let w = openings(s);
    let cols = split(&w, lights(w[0][1] - w[0][0]), 0.24);
    let rows = k.rows(f.start, f.end, 0.92, 3.06);
    let street = s.street();
    let win = Win { panes: if street { STEEL.panes } else { Panes::Sash(1, 1) }, sill: "", ..STEEL };
    k.windows(s, &Grid { mat: "Wall", u: s.span(0.0), z, cols: &cols, rows: &rows, win: &win, apron: if rich { "Panel" } else { "Inlay" }, ..GRID });
    k.sills(s, "Stone", &w, &rows);
    for u in piers(s) { k.pier(s, "Wall", u, [0.0, OUT], z, false) }
    if !street || !k.m.near() { return }
    // a diamond of pale brick on the panel under every bay
    if k.lean < 2 { for r in rows.iter().skip(1) { for c in &w { let (m, y) = ((c[0] + c[1]) / 2.0, r[0] - 0.66); let q = [s.at(m - 0.52, 0.014, y), s.at(m, 0.014, y - 0.26), s.at(m + 0.52, 0.014, y), s.at(m, 0.014, y + 0.26)]; k.m.poly("Stone", &q) } } }
}
/// The parapet of a step: a stone line, brick, and stone heads on the piers that stand up over it.
fn top(k: &mut Kit, ring: &[V2], ss: &[Side], f: i32, last: bool) {
    let z = k.z(f);
    let y = if last { k.ledge(ss, "Stone", z - 0.20, 0.0, &[[0.20, 0.34], [0.22, 0.48], [0.16, 0.58]]) } else { k.ledge(ss, "Stone", z - 0.12, 0.0, &[[0.20, 0.34], [0.16, 0.42]]) };
    let high = if last { 1.15 } else { 0.85 };
    k.roof(ring, z, y + high - z, "Wall", "Stone", "Roof", !last);
    if !k.m.mid() { return }
    let t = y + high + 0.10;
    for s in ss.iter().filter(|s| s.street()) { for u in piers(s) {
        let u = [u[0].max(if s.main() || s.cut() { 0.0 } else { 0.34 }), u[1].min(s.l)];
        if u[1] - u[0] < 0.3 { continue }
        let h = if last { 0.95 } else { 0.55 };
        k.bx(s, "Wall", u, [-0.36, OUT * 0.6], [y, t + h - 0.35], if k.m.near() { "b" } else { "b" });
        k.bx(s, "Stone", [u[0] + 0.10, u[1] - 0.10], [-0.30, OUT * 0.6 + 0.07], [t - 0.45, t + h], "b");
        k.bx(s, "Stone", [u[0] - 0.06, u[1] + 0.06], [-0.42, OUT * 0.6 + 0.06], [t + h - 0.35, t + h - 0.18], "");
    } }
}
/// The stone floors at the street: tall show windows, shops, or loading docks under an iron canopy.
fn foot(k: &mut Kit, ss: &[Side], ground: u8, base: i32) {
    let (w, top) = (0.14, k.z(base) - 0.34);
    let head = GH - 0.55;
    let shop = Shop { frame: "Door", foot: "Foot", awning: if ground == 2 { "Awning" } else { "" }, deep: 0.42, ..SHOP };
    let win = Win { panes: Panes::Tee(3), frame: "Door", deep: 0.36, bar: 0.08, sill: "Stone", ..WIN };
    let up = k.rows(1, base, 0.70, 3.05);
    for s in ss {
        let c = openings(s);
        let u = s.span(w);
        let mid = if s.main() { c.len() / 2 } else { usize::MAX };
        // the ground floor: a show window, a shop, a dock or the entrance to each bay
        let kind = |i: usize| if !s.street() { 0 } else if i == mid { 3 } else if ground == 1 { 0 } else if ground == 3 && !s.cut() { 2 } else { 1 };
        let holes: Vec<Hole> = c.iter().enumerate().map(|(i, c)| match kind(i) { 3 => { let m = (c[0] + c[1]) / 2.0; let h = ((c[1] - c[0]) / 2.0).min(1.6); hole([m - h, m + h], 0.0, head) } 0 if !s.street() => { let m = (c[0] + c[1]) / 2.0; hole([m - 1.0, m + 1.0], 1.2, head - 0.5) } 0 => hole(*c, 0.70, head), _ => hole(*c, 0.0, head) }).collect();
        k.panel(s, "Base", u, [0.0, GH], w, &holes);
        for (i, h) in holes.iter().enumerate() { match kind(i) {
            0 => k.win(s, h, w, "Base", &win),
            1 => k.shop(s, h, w, "Base", &shop, Some(if i % 2 == 0 { 0.2 } else { 0.8 })),
            2 => dock(k, s, h, w),
            _ => k.entrance(s, h, w, "Base", &Entry { frame: "Door", stone: "Stone", cover: Cover::Metal("Door"), lamps: true, ..ENTRY }),
        } }
        if base > 1 { k.windows(s, &Grid { mat: "Base", u, z: [GH, top], w, cols: &if s.street() { c.clone() } else { c.iter().map(|c| { let m = (c[0] + c[1]) / 2.0; [m - 1.0, m + 1.0] }).collect() }, rows: &up, win: &win, apron: "Panel", ..GRID }) }
        if ground == 3 && s.street() && !s.cut() { k.marquee(s, [0.3, s.l - 0.3], w, head - 0.62, 1.5, 0.24, "Door") }
        // the feet of the piers: broad, on a dark plinth
        for p in piers(s) {
            let (l, r) = (p[0] < 0.0, p[1] > s.l);
            let q = |o: f64, by: f64| [if l { s.u0(o) } else { p[0] - by }, if r { s.u1(o) } else { p[1] + by }];
            k.pier(s, "Stone", q(OUT + 0.10, 0.0), [w, OUT + 0.10], [0.0, top], false);
            if k.m.near() && s.street() { k.bx(s, "Foot", q(OUT + 0.16, 0.05), [w, OUT + 0.16], [0.0, 0.70], "kb"); k.bx(s, "Stone", q(OUT + 0.17, 0.06), [w, OUT + 0.17], [top - 0.50, top - 0.12], "k") }
        }
    }
}
/// A loading dock: a steel shutter over a low platform, with a small door beside it.
fn dock(k: &mut Kit, s: &Side, h: &Hole, w: f64) {
    let back = w - 0.42;
    k.cheeks(s, "Base", h.u, [back, w], h.z);
    k.strip(s, "Base", Some(h.u), back, w, h.z[1], false);
    k.quad(s, "Door", h.u, h.z, back);
    let wide = h.w() > 3.0;
    let a = [h.u[0] + 0.12, h.u[1] - if wide { 1.35 } else { 0.12 }];
    k.bx(s, "Foot", a, [back, w - 0.02], [0.0, 0.85], "kb");
    k.quad(s, "Shutter", a, [0.85, 3.5], back + 0.05);
    if k.m.near() { for j in 1..11 { let y = 0.85 + j as f64 * 0.24; k.quad(s, "Door", a, [y, y + 0.03], back + 0.056) } }
    let c = if k.m.mid() { split(&[[a[0], h.u[1] - 0.12]], 3, 0.10) } else { vec![[a[0], h.u[1] - 0.12]] };
    for c in c { k.pane(s, "Shop", c, [3.62, h.z[1] - 0.10], back + 0.03, 0.0) }
    if wide { k.door(s, [h.u[1] - 1.22, h.u[1] - 0.16], 0.0, 2.6, back + 0.10, "Door", "Shop", 1) } else { k.info.doors.push(s.p(h.mid(), 0.0)) }
}
