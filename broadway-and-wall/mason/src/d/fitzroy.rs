//! GREEN TERRACOTTA, after The Fitzroy, West 24th Street, New York, 2019: bottle green glazed tiles, rounded piers in front of
//! pleated panels, wide copper casements, a base of copper and glass. Shapes: a block under a cornice of rolls; small
//! set-backs all round; a front that climbs in steps to its middle.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 4.8;
const FL: f64 = 3.5;
const SILL: f64 = 0.52;
const HEAD: f64 = 2.92;
/// about so wide is a bay, so far out stands a pier, so high is a parapet
const BAY: f64 = 3.9;
const OUT: f64 = 0.38;
const PARAPET: f64 = 1.2;
/// and so far over it the piers end
const OVER: f64 = 0.30;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.45, lot.d / 2.0 - 0.45, lot.floors as i32);
    let ring = block([-hw, -hd, hw, hd], 0.0);
    let across = count(2.0 * hw);
    // the set-backs: how many, and how many floors each
    let (steps, high) = match lot.shape {
        1 => (0, 0),
        2 => (if n >= 14 { 3 } else if n >= 6 { 2 } else { 1 }, if n >= 30 { 3 } else if n >= 16 { 2 } else { 1 }),
        _ => (if across >= 6 && n >= 5 { 2 } else if across >= 4 { 1 } else { 0 }, (n as f64 * 0.14).round().clamp(1.0, 5.0) as i32),
    };
    let (main, flat) = (n - steps * high, lot.shape == 1);
    let base = if main >= 5 { 2 } else { 1 };
    k.foot(base);
    for s in sides(&ring) { street(&mut k, &s, lot.ground, base) }
    let z0 = k.steps(&sides(&ring), "Copper", k.z(base) - 0.10, 0.0, &[[0.16, 0.40], [0.24, 0.66], [0.08, 0.74]]);
    // how many bays of the main front a step keeps: always so many left and right
    let keep = |i: i32| -> usize {
        if i == 0 { return across }
        if i > steps { return 0 }
        let w = (across as f64 * if steps == 1 { 0.5 } else { [0.66, 0.34][i as usize - 1] }).round().max(1.0) as usize;
        w + (w + across) % 2
    };
    let set = (lot.w.min(lot.d) * 0.08).clamp(1.0, 2.0);
    // (from the top down: the game's rooftop goes to the first roof)
    for i in (0..=steps).rev() {
        let f1 = main + i * high;
        let (f0, z) = if i == 0 { (base, z0) } else { (f1 - high, k.z(f1 - high)) };
        let q = set * i as f64;
        let x = if lot.shape == 3 { hw * keep(i) as f64 / across as f64 } else { hw - q };
        let y = if lot.shape == 3 { hd } else { hd - q };
        let r = block([-x, -y, x, y], 0.0);
        let on = if lot.shape == 3 { keep(i + 1) } else { 0 };
        for s in sides(&r) {
            let (bays, wide) = if lot.shape == 3 && s.o[1].abs() > 0.5 { (keep(i), on) } else { (count(s.l), 0) };
            front(&mut k, &s, bays, z, f0..f1, (bays - wide) / 2..(bays + wide) / 2, flat);
        }
        k.area(&r, f1 - if i == 0 { 0 } else { f0 });
        let top = k.z(f1);
        corners(&mut k, [x, y], [z, if flat { top } else { top + PARAPET + OVER }], !flat);
        if flat { crown(&mut k, &r, top) } else if on == 0 {
            k.roof(&r, top, PARAPET, "Glaze", "Copper", "Roof", i < steps);
            // (a front too narrow to climb has a stepped gable)
            if lot.shape == 3 && steps == 0 { gable(&mut k, &sides(&r)[0], top + PARAPET + 0.13) }
        } else {
            // what the next step leaves free, left and right
            let a = hw * on as f64 / across as f64;
            for r in [[-x, -y, -a, y], [a, -y, x, y]] { k.roof(&block(r, 0.0), top, PARAPET, "Glaze", "Copper", "Roof", false) }
        }
    }
    k.info
}
/// into how many bays a wall goes
fn count(l: f64) -> usize { (l / BAY).round().max(1.0) as usize }
/// A wall of `n` bays: casements, pleated panels between the floors, piers in front, and its parapet. The bays `on` go on
/// upwards as the wall of the next step. `flat`: the piers end under a cornice.
fn front(k: &mut Kit, s: &Side, n: usize, z0: f64, floors: Range<i32>, on: Range<usize>, flat: bool) {
    let b = s.l / n as f64;
    let wide = if s.street() { (b - 1.05).min(2.95) } else { 1.7 };
    let mid = |i: usize| (i as f64 + 0.5) * b;
    let cols: Vec<V2> = (0..n).map(|i| [mid(i) - wide / 2.0, mid(i) + wide / 2.0]).collect();
    let (rows, roof) = (k.rows(floors.start, floors.end, SILL, HEAD), k.z(floors.end));
    if !s.street() {
        let win = Win { panes: Panes::Leaves(2), frame: "Copper", sill: "Copper", ..WIN };
        k.grid(s, &Grid { mat: "Rear", u: s.span(0.0), z: [z0, roof], cols: &cols, rows: &rows, win: &win, ..GRID });
        return;
    }
    let win = Win { panes: Panes::Tee(3), frame: "Copper", sill: "Copper", deep: 0.26, bar: 0.10, ..WIN };
    k.grid(s, &Grid { mat: "Glaze", u: s.span(0.0), z: [z0, roof], cols: &cols, rows: &rows, win: &win, apron: "Flute", ..GRID });
    let up = roof + PARAPET;
    // (a long front has its end bays and those over the entrance in copper)
    let mark = strong(n);
    for (i, c) in cols.iter().enumerate() {
        for r in rows.windows(2) { pleats(k, s, if flat && mark[i] { "Copper" } else { "Flute" }, *c, [r[0][1] + 0.04, r[1][0] - 0.12], 0.0) }
        pleats(k, s, "Flute", *c, [roof - FL + HEAD + 0.12, if on.contains(&i) { roof + SILL - 0.12 } else if flat { roof } else { up - 0.10 }], 0.0);
    }
    for i in 1..n { if flat || i > on.start && i < on.end { pier(k, s, i as f64 * b, 0.40, [z0, roof], false) } else { pier(k, s, i as f64 * b, 0.40, [z0, up + OVER], true) } }
}
/// The corners of an outline: round piers, as `pier`.
fn corners(k: &mut Kit, h: V2, z: V2, cap: bool) {
    let (a, r, n) = (0.62, 0.62, k.m.pick(5, 3, 1));
    for (i, (x, y)) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)].into_iter().enumerate() {
        let (px, py) = ([x * h[0] - x * a, x * (h[0] + OUT)], [y * h[1] - y * a, y * (h[1] + OUT)]);
        let mut round = [0.0; 4];
        round[i] = r;
        let ring = rounded([px[0].min(px[1]), py[0].min(py[1]), px[0].max(px[1]), py[0].max(py[1])], round, n);
        k.m.prism("Glaze", &ring, z[0], z[1], Some(if cap { "Copper" } else { "Glaze" }), None);
        if cap && k.m.mid() { k.m.prism("Copper", &ring, z[1], z[1] + 0.12, Some("Copper"), None) }
    }
}
/// The top of the plain block: a cornice of rolls all round, and a pleated parapet on it, higher over the strong bays.
fn crown(k: &mut Kit, ring: &[V2], roof: f64) {
    let ss = sides(ring);
    let z = k.steps(&ss, "Glaze", roof - 0.34, 0.0, &[[0.30, 0.46], [0.10, 0.60], [0.30, 0.84], [0.12, 0.92]]);
    let up = z + 1.25;
    k.roof(ring, roof, up - roof, "Glaze", "Copper", "Roof", false);
    for s in ss.iter().filter(|s| s.street()) {
        pleats(k, s, "Flute", [0.0, s.l], [z, up - 0.05], 0.0);
        let n = count(s.l);
        let (b, mark) = (s.l / n as f64, strong(n));
        let mut i = 0;
        while i < n {
            if !mark[i] { i += 1; continue }
            let from = i;
            while i < n && mark[i] { i += 1 }
            let u = [(from as f64 * b).max(0.0), (i as f64 * b).min(s.l)];
            k.bx(s, "Glaze", u, [-0.46, 0.05], [up, up + 0.8], "b");
            pleats(k, s, "Flute", u, [up + 0.1, up + 0.75], 0.05);
            k.bx(s, "Copper", [u[0] - 0.08, u[1] + 0.08], [-0.54, 0.22], [up + 0.8, up + 0.94], "");
        }
    }
}
/// Two pieces of pleated wall over the middle of a parapet.
fn gable(k: &mut Kit, s: &Side, z: f64) {
    let mut y = z;
    for (part, h) in [(0.62, 1.15), (0.30, 1.0)] {
        let u = [s.l * (1.0 - part) / 2.0, s.l * (1.0 + part) / 2.0];
        k.bx(s, "Glaze", u, [-0.46, 0.05], [y, y + h], "b");
        pleats(k, s, "Flute", u, [y + 0.1, y + h - 0.05], 0.05);
        k.bx(s, "Copper", [u[0] - 0.08, u[1] + 0.08], [-0.54, 0.22], [y + h, y + h + 0.14], "");
        y += h + 0.14;
    }
}
/// Terracotta folded like a fan. From afar it is the flat panel behind it.
fn pleats(k: &mut Kit, s: &Side, mat: &str, u: V2, z: V2, w: f64) {
    if !k.m.near() { if z[1] - z[0] > 1.2 || mat == "Copper" { k.quad(s, mat, u, z, w + 0.03) } return }
    let n = ((u[1] - u[0]) / [0.37, 0.55, 0.74][k.lean as usize]).round().max(1.0) as usize;
    let p = (u[1] - u[0]) / n as f64;
    for i in 0..n {
        let (a, b) = (u[0] + p * i as f64, u[0] + p * (i + 1) as f64);
        let c = (a + b) / 2.0;
        for (x, y) in [((a, w + 0.01), (c, w + 0.13)), ((c, w + 0.13), (b, w + 0.01))] { k.m.quad(mat, s.at(x.0, x.1, z[0]), s.at(y.0, y.1, z[0]), s.at(y.0, y.1, z[1]), s.at(x.0, x.1, z[1])) }
    }
}
/// A rounded pier, `r` to each side of its middle. `cap`: it ends a little over the parapet, under copper.
fn pier(k: &mut Kit, s: &Side, c: f64, r: f64, z: V2, cap: bool) {
    // (from afar a flat stripe, a little darker for its shaded sides)
    if k.m.l == 2 { k.quad(s, "Rear", [c - r * 0.9, c + r * 0.9], z, OUT * 0.8) } else {
        let p: Vec<V2> = if k.m.near() { vec![[-1.0, 0.0], [-0.92, 0.45], [-0.62, 0.82], [0.0, 1.0], [0.62, 0.82], [0.92, 0.45], [1.0, 0.0]] } else { vec![[-1.0, 0.0], [-0.7, 0.85], [0.7, 0.85], [1.0, 0.0]] };
        for w in p.windows(2) { let [a, b] = [w[0], w[1]].map(|p| [c + p[0] * r, p[1] * OUT]); k.m.quad("Glaze", s.at(a[0], a[1], z[0]), s.at(b[0], b[1], z[0]), s.at(b[0], b[1], z[1]), s.at(a[0], a[1], z[1])) }
    }
    if cap && k.m.mid() {
        k.bx(s, "Glaze", [c - r, c + r], [-0.40, 0.0], [z[1] - 0.45, z[1]], "bf");
        k.bx(s, "Copper", [c - r - 0.04, c + r + 0.04], [-0.44, OUT + 0.06], [z[1], z[1] + 0.12], "");
    }
}
/// The base: thick piers, and between them copper and glass, a shopfront or a window and the wide window over it. The third
/// one is a colonnade: round columns, and the shops in the shade behind them.
fn street(k: &mut Kit, s: &Side, ground: u8, floors: i32) {
    let top = k.z(floors);
    let n = count(s.l);
    let b = s.l / n as f64;
    if !s.street() {
        let win = Win { panes: Panes::Leaves(2), frame: "Copper", sill: "Copper", ..WIN };
        let cols: Vec<V2> = (0..n).map(|i| { let c = (i as f64 + 0.5) * b; [c - 0.85, c + 0.85] }).collect();
        k.grid(s, &Grid { mat: "Rear", u: s.span(0.0), z: [0.0, top], cols: &cols, rows: &(0..floors).map(|f| if f == 0 { [1.2, GH - 0.9] } else { [k.z(f) + SILL, k.z(f) + HEAD] }).collect::<Vec<_>>(), win: &win, ..GRID });
        return;
    }
    let head = GH - 0.45;
    let half = (b / 2.0 - 0.48).min(1.8);
    let open: Vec<V2> = (0..n).map(|i| { let c = (i as f64 + 0.5) * b; [c - half, c + half] }).collect();
    let door = if s.main() { n / 2 } else { 99 };
    let win = Win { panes: Panes::Tee(4), frame: "Copper", deep: 0.34, bar: 0.12, ..WIN };
    let hall = ground == 3;
    // the wall of the ground floor: behind the columns it runs from the back wall to the corner of the two halls
    let skip = if hall && !s.main() { DEEP } else { 0.0 };
    let g = if hall { Side { a: s.p(skip, -DEEP), l: s.l - DEEP, e: if s.main() { [0.0, 1.0] } else { [1.0, 0.0] }, ..*s } } else { *s };
    let holes: Vec<Hole> = open.iter().enumerate().map(|(i, u)| hole(if hall { [(u[0] - skip).max(0.4), (u[1] - skip).min(g.l - 0.4)] } else { *u }, if ground == 1 && i != door { 0.75 } else { 0.0 }, head)).filter(|h| h.w() > 1.0).collect();
    k.panel(&g, "Glaze", g.span(0.0), [0.0, GH], 0.0, &holes);
    let shop = Shop { frame: "Copper", foot: "Copper", ..SHOP };
    let entry = Entry { wide: 2.6, head: 0.45, frame: "Copper", cover: if hall { Cover::None } else { Cover::Metal("Copper") }, lamps: true, ..ENTRY };
    for (i, h) in holes.iter().enumerate() {
        if i == door { k.entrance(&g, h, 0.0, "Glaze", &entry) } else if ground == 1 { k.win(&g, h, 0.0, "Glaze", &win) } else { k.shop(&g, h, 0.0, "Glaze", &shop, Some(if i % 2 == 0 { 0.2 } else { 0.8 })) }
    }
    let up: Vec<Hole> = (1..floors).flat_map(|f| { let z = [k.z(f) + 0.34, k.z(f) + HEAD]; open.iter().map(move |u| hole(*u, z[0], z[1])) }).collect();
    let from = if hall { GH - 0.75 } else { GH };
    if floors > 1 || hall {
        k.panel(s, "Glaze", s.span(0.0), [from, top.max(GH)], 0.0, &up);
        for u in &open { if floors > 1 { k.quad(s, "Copper", *u, [from.min(head + 0.02) + 0.06, k.z(1) + 0.34], 0.02) } }
    }
    for h in &up { k.win(s, h, 0.0, "Glaze", &win) }
    if hall {
        k.strip(s, "Flute", None, -DEEP, 0.0, from, false);
        k.strip(s, "Foot", None, -DEEP, OUT, 0.03, true);
        // the end of the hall: the inside of the back wall (behind the glass of its windows)
        let u = if s.main() { 0.30 } else { s.l - 0.30 };
        let (p, q) = if s.main() { (s.at(u, -DEEP, 0.0), s.at(u, 0.0, 0.0)) } else { (s.at(u, 0.0, 0.0), s.at(u, -DEEP, 0.0)) };
        k.m.quad("Rear", q, p, [p[0], p[1], from], [q[0], q[1], from]);
        for i in 0..=n {
            if i == 0 && !s.main() { continue }
            let u = (i as f64 * b).clamp(0.12, s.l - 0.12);
            let c = s.p(u, -0.14);
            if !k.m.mid() { k.m.prism("Glaze", &ngon(c[0], c[1], 0.56, 4, 0.5), 0.0, from, None, None); continue }
            // (somebody in the street sees a capital from below)
            for (mat, r, z, lid, under) in [("Foot", 0.62, [0.0, 0.5], true, false), ("Glaze", 0.48, [0.5, from - 0.35], false, false), ("Glaze", 0.62, [from - 0.35, from], true, true)] {
                k.m.prism(mat, &ngon(c[0], c[1], r, k.m.pick(12, 8, 8), 0.5), z[0], z[1], lid.then_some(mat), under.then_some(mat));
            }
        }
        return;
    }
    // the feet of the piers, on a plinth of dark stone (those at the corners with their backs: one sees them from behind)
    for i in 0..=n {
        let c = i as f64 * b;
        if i == 0 || i == n {
            let q = if i == 0 { [s.u0(OUT), 0.48] } else { [s.l - 0.48, s.u1(OUT)] };
            k.bx(s, "Glaze", q, [-0.02, OUT], [0.0, top], "bt");
            k.bx(s, "Foot", [q[0] - if i == 0 { 0.04 } else { 0.03 }, q[1] + if i == n { 0.04 } else { 0.03 }], [-0.04, OUT + 0.04], [0.0, 0.55], "b");
        } else {
            k.pier(s, "Glaze", [c - 0.46, c + 0.46], [0.0, OUT], [0.0, top], false);
            k.bx(s, "Foot", [c - 0.49, c + 0.49], [0.0, OUT + 0.04], [0.0, 0.55], "bk");
        }
    }
}
/// how far the shops stand behind the colonnade
const DEEP: f64 = 1.7;
