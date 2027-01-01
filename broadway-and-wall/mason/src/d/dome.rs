//! COPPER DOME TOWER, after CitySpire, 150 West 56th Street (1987), and the domed towers of old Broadway, New York: a slender tower
//! with well cut corners, in pale stone with a band of windows to every floor and three-sided bays in an even rhythm right round
//! it, calm set-backs, and on top, as wide as the shaft under it, a ribbed copper dome on a drum of round-headed windows. Shapes:
//! eight sides and a full dome; a flatter dome behind a parapet; a square tower with a dome of four curved sides.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 5.4;
const FL: f64 = 3.3;
/// a three-sided bay, how far it stands out, and about so far from one to the next
const BAY: f64 = 3.5;
const JUT: f64 = 0.80;
const PITCH: f64 = 5.9;

/// A rectangle with all four corners cut, `c` along each side (0: square).
fn oct(r: [f64; 4], c: f64) -> Vec<V2> { if c < 0.05 { return block(r, 0.0) } let [x0, y0, x1, y1] = r; vec![[x0 + c, y0], [x1 - c, y0], [x1, y0 + c], [x1, y1 - c], [x1 - c, y1], [x0 + c, y1], [x0, y1 - c], [x0, y0 + c]] }
fn k_z(f: i32) -> f64 { if f <= 0 { 0.0 } else { GH + FL * (f - 1) as f64 } }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    k.lean = 2;
    let n = lot.floors as i32;
    let e = 0.25 + if lot.w.min(lot.d) < 11.0 { 0.45 } else { JUT };
    let (hw, hd) = (lot.w / 2.0 - e, lot.d / 2.0 - e);
    let slim = 2.0 * hw.min(hd);
    let q = [-hw, -hd, hw, hd];
    let square = lot.shape == 3 || lot.under;
    let cut = if square { 0.0 } else { slim * if lot.shape == 2 { 0.18 } else { 0.235 } };
    let base = if n >= 22 && slim > 16.0 { 3 } else if n >= 7 { 2 } else { 1 };
    k.foot(base);
    // the drum, the tiers over the main one and how far they stand back: all from the width
    let whole = !lot.under && n >= 8;
    // (one that is low for its width is a calm block: no steps, a drum of one floor and a flatter dome)
    let tall = k_z(n) / slim;
    let drum = if !whole || lot.shape == 2 { 0 } else if tall < 2.5 { 1 } else { ((slim * 0.19 / FL).round() as i32).clamp(1, 3) };
    let steps = if !whole || slim < 12.0 || tall < 2.5 { 0 } else if lot.shape != 1 || n < 16 || tall < 3.0 { 1 } else { 2 };
    let set = cl(slim * 0.072, 0.85, 2.6);
    let rest = n - drum;
    let share = |t: f64| ((slim * t / FL).round() as i32).clamp(1, (rest as f64 * 0.17).max(1.0) as i32);
    let up: Vec<i32> = match steps { 0 => vec![], 1 => vec![share(0.60)], _ => vec![share(0.66), share(0.50)] };
    let mut f = rest - up.iter().sum::<i32>();
    let ring = oct(q, cut);
    let ss = sides(&ring);
    let z = foot(&mut k, &ss, lot.ground, base);
    tier(&mut k, &ss, z, base..f);
    k.area(&ring, f);
    if !whole {
        let top = cornice(&mut k, &ss, k_z(f), 0.40);
        k.roof(&ring, k_z(f), top - k_z(f) + 0.75, "Wall", "Stone", "Roof", false);
        return k.info;
    }
    let (mut last, mut c) = (ring, cut);
    let mut r = q;
    for u in &up {
        terrace(&mut k, &last, k_z(f));
        r = grow(r, -set);
        c = if square { 0.0 } else { cut * (r[2] - r[0]).min(r[3] - r[1]) / slim };
        last = oct(r, c);
        let ss = sides(&last);
        tier(&mut k, &ss, k_z(f), f..f + u);
        k.area(&last, *u);
        f += u;
    }
    // what the dome stands on
    let ss = sides(&last);
    let mut y = cornice(&mut k, &ss, k_z(f), 0.62);
    let low = lot.shape == 2;
    let half = (r[2] - r[0]).min(r[3] - r[1]) / 2.0;
    if low {
        balustrade(&mut k, &last, k_z(f), y, half);
        r = grow(r, -cl(half * 0.10, 0.7, 1.6));
    } else {
        k.m.poly("Stone", &last.iter().map(|p| at(*p, y - 0.02)).collect::<Vec<_>>());
        r = grow(r, -0.42);
        let ring = oct(r, c);
        let ss = sides(&ring);
        for s in &ss { heads(&mut k, s, [y - 0.05, k_z(n) - 0.05], f..n) }
        k.area(&ring, drum);
        y = cornice(&mut k, &ss, k_z(n), 0.50);
    }
    let half = (r[2] - r[0]).min(r[3] - r[1]) / 2.0;
    let full = cl((tall - 2.4) / 0.9, 0.0, 1.0);
    let flat = 0.67 + 0.07 * cl(tall - 1.6, 0.0, 1.0);
    let rise = match lot.shape { 2 => flat - 0.12 + 0.12 * full, 3 => flat + 0.42 * full, _ => flat + 0.50 * full };
    if low { let p = oct(r, c * 0.94); k.m.prism("Stone", &p, k_z(f), y + 0.5, None, None); y += 0.5 }
    dome(&mut k, grow(r, 0.16), if low { c * 0.94 } else { c }, y - 0.04, (half + 0.16) * rise, square);
    k.info.eaves = k_z(n);
    k.info
}

// ------------------------------------------------------------------------------------------------------------ the walls
/// The three-sided bays of a wall, evenly along it.
fn bays(s: &Side) -> Vec<V2> {
    let n = ((s.l - 1.2) / PITCH).round();
    let n = if n < 1.0 && s.l > BAY + 1.6 { 1.0 } else { n };
    if n < 1.0 { return vec![] }
    let one = s.l / n;
    let w = BAY.min(one - 1.7) / 2.0;
    (0..n as usize).map(|i| { let c = one * (i as f64 + 0.5); [c - w, c + w] }).collect()
}
/// the flat windows between them: one in each half gap at the ends, one or two between
fn flats(s: &Side, b: &[V2]) -> Vec<V2> {
    if b.is_empty() { return if s.l < 1.5 { vec![] } else { spread(s.l, 0.35, 2.6, 1.55) } }
    let mut v = vec![];
    let mut put = |a: f64, z: f64| { let l = z - a; if l < 1.35 { return } let w = (l - 0.85).min(1.75); v.push([(a + z - w) / 2.0, (a + z + w) / 2.0]) };
    put(0.10, b[0][0]);
    for w in b.windows(2) { put(w[0][1], w[1][0]) }
    put(b[b.len() - 1][1], s.l - 0.10);
    v
}
/// Floors of the tower: the flat wall and its windows, and the bays in front of it.
fn tier(k: &mut Kit, ss: &[Side], z0: f64, f: Range<i32>) {
    let z1 = k_z(f.end);
    // (further off the sill, which one looks down on, is a part of the panel under it)
    let rows = k.rows(f.start, f.end, k.m.pick(0.80, 0.80, 1.12), 2.72);
    let deep = 0.30;
    let any = f.end - f.start > 1 && ss.iter().any(|s| !bays(s).is_empty());
    for s in ss {
        let b = if f.end - f.start > 1 { bays(s) } else { vec![] };
        let win = Win { panes: Panes::Leaves(2), frame: "Frame", deep, bar: 0.085, ..WIN };
        let cols = flats(s, &b);
        if k.m.l == 2 {
            // (from afar one wall half way out, as wide windows where the bays are)
            let w = if any { JUT * 0.55 } else { 0.0 };
            let o = s.out(w);
            let e = s.u0(w);
            let mut all: Vec<V2> = b.iter().map(|b| [b[0] + 0.80 - e, b[1] - 0.80 - e]).chain(cols.iter().map(|c| [c[0] - e, c[1] - e])).collect();
            all.sort_by(|a, b| a[0].total_cmp(&b[0]));
            k.windows(&o, &Grid { mat: "WallF", u: o.span(0.0), z: [z0, z1], cols: &all, rows: &rows, win: &Win { bar: 0.0, ..win }, apron: "BandF", ..GRID });
            if w > 0.0 { k.strip(s, "WallF", None, -0.1, w, z1, true) }
            continue;
        }
        let top = z1 - 0.40;
        // the wall in stretches, open behind a bay
        let mut x = s.u0(0.0);
        if !k.m.near() { k.windows(s, &Grid { mat: "WallM", u: s.span(0.0), z: [z0, z1], cols: &cols, rows: &rows, win: &win, apron: "BandM", ..GRID }) }
        for i in 0..=b.len() {
            let to = b.get(i).map_or(s.u1(0.0), |b| b[0]);
            let own: Vec<V2> = cols.iter().filter(|c| c[0] > x && c[1] < to).copied().collect();
            if k.m.near() { k.windows(s, &Grid { u: [x, to], z: [z0, z1], cols: &own, rows: &rows, win: &win, apron: "Band", ..GRID }) }
            if let Some(b) = b.get(i) { bay(k, s, *b, [z0, top], z1, &rows, deep); x = b[1] }
        }
    }
}
/// One bay: a panel and a band of glass to each floor round its three sides, posts at its corners, a small roof in the colour of the wall.
fn bay(k: &mut Kit, s: &Side, u: V2, z: V2, wall: f64, rows: &[V2], deep: f64) {
    let out = JUT.min((u[1] - u[0]) * 0.24);
    let slant = out * 0.95;
    let three = jut(s, u, out, slant);
    let (mat, band) = k.m.pick(("Wall", "Band"), ("WallM", "BandM"), ("WallF", "BandF"));
    let near = k.m.near();
    let all = [rows[0][0], rows[rows.len() - 1][1]];
    let (deep, sill) = if near { (deep, 0.0) } else { (0.12, 0.24) };
    for t in &three {
        let g = t.span(-deep);
        // (a little further off its glass is one sheet a side)
        if !near { k.glazing(t, "Glass", g, [all[0] - 0.1, all[1] + 0.05], -deep, 1.6) }
        let mut y = z[0];
        for (i, r) in rows.iter().enumerate() {
            k.quad(t, if i > 0 { band } else { mat }, t.span(0.0), [y, r[0] + sill], 0.0);
            if near {
                k.strip(t, "Band", None, -deep, 0.0, r[0], true);
                k.strip(t, "Band", None, -deep, 0.0, r[1] + 0.006, false);
                k.next();
                k.pane(t, "Glass", [g[0] - 0.02, g[1] + 0.02], [r[0] - 0.05, r[1] + 0.05], -deep, 0.0);
            }
            y = r[1];
        }
        k.quad(t, mat, t.span(0.0), [y, z[1]], 0.0);
    }
    // posts of stone at the corners, and one up the middle of the front
    let (l, f, r) = (&three[0], &three[1], &three[2]);
    for (t, u) in [(l, [0.0, 0.20]), (l, [l.l - 0.13, l.l]), (f, [0.0, 0.17]), (f, [f.l - 0.17, f.l]), (r, [0.0, 0.13]), (r, [r.l - 0.20, r.l])] {
        // (its face runs to the edge of the next one)
        k.quad(t, mat, [if u[0] > 0.0 { u[0] } else { t.u0(0.012) }, if u[1] < t.l { u[1] } else { t.u1(0.012) }], all, 0.012);
        if near { k.cheeks_out(t, mat, [u[0] + 0.005, u[1] - 0.005], [-deep, 0.008], all) }
    }
    let c = f.l / 2.0;
    k.quad(f, mat, [c - 0.09, c + 0.09], all, -0.02);
    if near { k.cheeks_out(f, mat, [c - 0.085, c + 0.085], [-deep, -0.024], all) }
    // its roof: three slopes back to the wall
    let e = 0.10;
    let y = z[1];
    let p = [s.at(u[0] - e, 0.0, y), s.at(u[0] + slant - e * 0.4, out + e, y), s.at(u[1] - slant + e * 0.4, out + e, y), s.at(u[1] + e, 0.0, y)];
    let h = wall - y + 0.42;
    let q = [s.at(u[0] + slant * 0.55, 0.0, y + h), s.at(u[1] - slant * 0.55, 0.0, y + h)];
    k.m.poly(mat, &[p[0], p[1], q[0]]);
    k.m.quad(mat, p[1], p[2], q[1], q[0]);
    k.m.poly(mat, &[p[2], p[3], q[1]]);
    if k.m.near() { for t in &three { k.quad(t, mat, t.span(e), [y - 0.16, y + 0.02], e); k.strip(t, mat, None, 0.0, e, y - 0.16, false) } }
    // the wall behind the roof, over the bay
    k.quad(s, mat, u, [y, wall], 0.0);
}
trait Posts { fn cheeks_out(&mut self, s: &Side, mat: &str, u: V2, w: V2, z: V2); }
impl Posts for Kit<'_> {
    /// The two sides of a post that stands from `w[0]` to `w[1]`.
    fn cheeks_out(&mut self, s: &Side, mat: &str, u: V2, w: V2, z: V2) {
        if u[0] > 0.01 { self.m.quad(mat, s.at(u[0], w[0], z[0]), s.at(u[0], w[1], z[0]), s.at(u[0], w[1], z[1]), s.at(u[0], w[0], z[1])) }
        if u[1] < s.l - 0.01 { self.m.quad(mat, s.at(u[1], w[1], z[0]), s.at(u[1], w[0], z[0]), s.at(u[1], w[0], z[1]), s.at(u[1], w[1], z[1])) }
    }
}
/// The roof a set-back leaves, behind a low parapet with a course, under one thin line of copper right round.
fn terrace(k: &mut Kit, ring: &[V2], z: f64) {
    let ss = sides(ring);
    let y = k.ledge(&ss, "Stone", z + 0.02, 0.0, &[[0.16, 0.14], [0.16, 0.24]]);
    k.roof(ring, z, y - z + 0.62, "Wall", "Copper", "Roof", true);
}
/// Blocks under a cornice. Returns its top.
fn cornice(k: &mut Kit, ss: &[Side], z: f64, out: f64) -> f64 {
    let y = if k.m.l == 2 { z + 0.36 } else { k.ledge(ss, "Stone", z + 0.02, 0.0, &[[0.18, 0.12], [0.16, 0.24]]) };
    for s in ss { k.quad(s, "Stone", s.span(0.05), [z - 0.05, y + 0.32], 0.05) }
    if k.m.near() { for s in ss.iter().filter(|s| s.l > 1.6) {
        let n = ((s.l - 0.4) / 1.25).round().max(1.0) as usize;
        let at: Vec<f64> = (0..=n).map(|i| 0.2 + i as f64 * (s.l - 0.4) / n as f64).collect();
        k.row(s, "Stone", &at, 0.05, y, [0.30, 0.28, out * 0.75]);
    } }
    if k.m.l == 2 { return k.ledge(ss, "Stone", y + 0.28, 0.0, &[[0.36, out + 0.08]]) }
    k.ledge(ss, "Stone", y + 0.28, 0.0, &[[0.16, out], [0.20, out + 0.12]])
}
/// The drum: round-headed windows between flat piers.
fn heads(k: &mut Kit, s: &Side, z: V2, f: Range<i32>) {
    let l = s.l;
    if l < 1.6 { k.quad(s, "Stone", s.span(0.0), z, 0.0); return }
    let high = z[1] - z[0];
    let n = (l / (cl(high * 0.52, 2.0, 3.1) * k.m.pick(1.0, 1.0, 2.0))).round().max(1.0);
    let one = l / n;
    let w = (one * 0.31).min(high * 0.24);
    let holes: Vec<Hole> = (0..n as usize).map(|i| { let c = one * (i as f64 + 0.5); Hole { u: [c - w, c + w], z: [z[0] + 0.55, z[1] - 0.55], arch: k.m.pick(w, w, 0.0) } }).collect();
    let rows: Vec<V2> = f.map(|i| [k_z(i) + 0.7, k_z(i) + 3.0]).collect();
    let win = Win { panes: Panes::Leaves(2), frame: "Frame", bar: 0.09, sill: "Stone", over: Over::Ring("Stone", 0.20), ..WIN };
    k.tall(s, &Tall { mat: "Stone", back: "Frame", u: s.span(0.0), z, w: 0.0, deep: 0.45, low: 0.0, win: &win }, &holes, &rows);
    if k.m.mid() { for i in 0..=n as usize { let u = one * i as f64; let v = [if i == 0 { s.u0(0.16) } else { u - 0.26 }, if i == n as usize { s.u1(0.16) } else { u + 0.26 }]; k.pier(s, "Stone", v, [0.0, 0.16], [z[0], z[1]], false) } }
}
/// A stone parapet with openings between its posts, round a dome that stands behind it.
fn balustrade(k: &mut Kit, ring: &[V2], z: f64, y: f64, half: f64) {
    let h = cl(half * 0.12, 0.95, 1.7);
    let ss = sides(ring);
    k.m.poly_uv("Roof", &ring.iter().map(|p| at(*p, z)).collect::<Vec<_>>(), ring, [0.0; 2]);
    for s in &ss {
        let t = 0.34;
        k.quad(s, "Stone", s.span(0.05), [y - 0.02, y + h], 0.05);
        let a = s.span(-t);
        k.m.quad("Stone", s.at(a[1], -t, z), s.at(a[0], -t, z), s.at(a[0], -t, y + h), s.at(a[1], -t, y + h));
        k.strip(s, "Stone", None, -t, 0.05, y + h, true);
        if !k.m.mid() { continue }
        let n = (s.l / 2.9).round().max(1.0) as usize;
        let one = s.l / n as f64;
        for i in 0..=n { let u = one * i as f64; let v = [if i == 0 { s.u0(0.16) } else { u - 0.24 }, if i == n { s.u1(0.16) } else { u + 0.24 }]; k.bx(s, "Stone", v, [-t - 0.05, 0.16], [y, y + h * 1.35], "b") }
        if k.m.near() { for i in 0..n { let (a, b) = (one * i as f64 + 0.42, one * (i + 1) as f64 - 0.42); let m = ((b - a) / 0.42).floor().max(1.0) as usize; for j in 0..m { let u = a + (b - a) * (j as f64 + 0.5) / m as f64; k.quad(s, "Shade", [u - 0.10, u + 0.10], [y + 0.18, y + h - 0.22], 0.06) } } }
    }
}

// ------------------------------------------------------------------------------------------------------------ the dome
/// The dome on the walls `q` (their corners cut by `c`): facets that curve in, a strong rib on every edge, slim ones between, and a
/// lantern on top; on a long tower a long dome with a ridge.
fn dome(k: &mut Kit, q: [f64; 4], c: f64, z: f64, high: f64, square: bool) {
    let half = (q[2] - q[0]).min(q[3] - q[1]) / 2.0;
    // (smaller on a flat dome and on a very wide one)
    let lamp = (half * 0.17).min(1.0 + half * 0.095) * cl(high / half, 0.80, 1.0);
    let n = k.m.pick(9, 6, 5);
    let end = (lamp / half).acos();
    let rings: Vec<(Vec<V2>, f64)> = (0..=n).map(|i| {
        let t = end * i as f64 / n as f64;
        let r = half * t.cos();
        (oct(grow(q, r - half), if c > 0.05 { (c * r / half).max(0.06) } else { 0.0 }), z + high * t.sin())
    }).collect();
    let skin = k.m.pick("Copper", "CopperF", "CopperF");
    for w in rings.windows(2) { k.m.loft(skin, &w[0].0, &w[1].0, w[0].1, w[1].1) }
    let m = rings[0].0.len();
    let first = sides(&rings[0].0);
    let thick = cl(half * 0.045, 0.24, 0.60);
    for j in 0..m {
        // the edge between two facets
        if k.m.mid() { for w in rings.windows(2) { k.beam(at(w[0].0[j], w[0].1), at(w[1].0[j], w[1].1), thick, "Rib") } }
        if !k.m.near() { continue }
        let b = (first[j].l / 1.7).round().max(1.0) as usize;
        for i in 1..b {
            let v = i as f64 / b as f64;
            // (between the edges they run out where they come too close)
            let strong = i % 2 == 0 || b < 4;
            for (a, w) in rings.windows(2).enumerate() {
                let wide = { let p = &w[1].0; (p[(j + 1) % m][0] - p[j][0]).hypot(p[(j + 1) % m][1] - p[j][1]) / b as f64 };
                if wide < if strong { 0.24 } else { 0.55 } && a > 0 { break }
                let p = |r: &(Vec<V2>, f64)| at(lerp2(r.0[j], r.0[(j + 1) % m], v), r.1);
                k.beam(p(&w[0]), p(&w[1]), 0.17, "Rib");
            }
        }
    }
    // a roll of copper at its foot
    let foot = sides(&rings[0].0);
    k.ledge(&foot, "Rib", z - 0.06, 0.0, &[[0.30, 0.26]]);
    // round windows low on the middle of the square dome's sides
    if square && k.m.mid() && half > 4.0 { for s in foot.iter() {
        let r = half * 0.13;
        for i in 0..((s.l / (half * 1.9)).floor().max(1.0) as usize) { let cnt = (s.l / (half * 1.9)).floor().max(1.0); eye(k, s, s.l / 2.0 + (i as f64 + 0.5 - cnt / 2.0) * half * 1.7, z + high * 0.20, r, half, high) }
    } }
    let (top, y) = (rings[n].0.clone(), rings[n].1);
    k.m.poly("Copper", &top.iter().map(|p| at(*p, y)).collect::<Vec<_>>());
    // on a long dome the lantern is long too, and a low railing runs along the ridge to a finial at each end
    let c = [(q[0] + q[2]) / 2.0, (q[1] + q[3]) / 2.0];
    let long = [((q[2] - q[0]) / 2.0 - half).max(0.0), ((q[3] - q[1]) / 2.0 - half).max(0.0)];
    let l = long[0].max(long[1]);
    let part = if l < 0.8 { 0.0 } else { 0.42 };
    lantern(k, c, y - 0.05, lamp * 1.08, [long[0] * part, long[1] * part]);
    if l < 3.0 { return }
    let d = [long[0] / l, long[1] / l];
    let from = l * part + lamp * 1.25;
    for v in [1.0, -1.0] {
        let p = |t: f64| [c[0] + d[0] * v * t, c[1] + d[1] * v * t];
        finial(k, p(l), y - 0.05, cl(lamp * 0.62, 0.45, 1.5));
        ridge(k, p(from), p(l - lamp * 0.3), y - 0.02, cl(lamp * 0.42, 0.55, 1.1));
    }
}
/// A round window in a copper frame that stands out of the dome.
fn eye(k: &mut Kit, s: &Side, u: f64, z: f64, r: f64, half: f64, high: f64) {
    let n = k.m.pick(14, 8, 6);
    // how far in the dome is at its foot and at its head
    let inn = |y: f64| { let t = ((y).max(0.0) / high).min(0.99).asin(); half * (1.0 - t.cos()) };
    let (w, back) = (-inn(high * 0.20 - r) + 0.10, -inn(high * 0.20 + r * 1.3) - 0.3);
    let p = |i: usize, r: f64, w: f64| { let a = std::f64::consts::TAU * i as f64 / n as f64; s.at(u + r * a.cos(), w, z + r * a.sin()) };
    let o = r * 1.32;
    for i in 0..n {
        k.m.quad("Rib", p(i, o, back), p(i + 1, o, back), p(i + 1, o, w), p(i, o, w));
        k.m.quad("Rib", p(i, o, w), p(i + 1, o, w), p(i + 1, r, w), p(i, r, w));
    }
    k.m.poly("Frame", &(0..n).map(|i| p(i, r + 0.02, w - 0.06)).collect::<Vec<_>>());
}
/// A low railing of copper along a ridge.
fn ridge(k: &mut Kit, a: V2, b: V2, z: f64, h: f64) {
    let l = (b[0] - a[0]).hypot(b[1] - a[1]);
    if l < 0.8 { return }
    if !k.m.near() { let t: f64 = k.m.pick(0.12, 0.20, 0.56); k.beam(at(a, z + h * 0.5), at(b, z + h * 0.5), t.max(h * 0.6), "Rib"); return }
    for y in [h * 0.35, h] { k.beam(at(a, z + y), at(b, z + y), 0.12, "Rib") }
    let n = (l / 0.95).round().max(1.0) as usize;
    for i in 0..=n { let p = lerp2(a, b, i as f64 / n as f64); k.beam(at(p, z), at(p, z + h * if i % 2 == 0 { 1.45 } else { 1.0 }), 0.11, "Rib") }
}
/// A foot, a ball and a point: where a ridge ends.
fn finial(k: &mut Kit, c: V2, z: f64, r: f64) {
    let n = k.m.pick(10, 6, 4);
    let prof = [[r, z], [r, z + r * 0.5], [r * 0.45, z + r * 0.8], [r * 0.45, z + r * 1.1], [r * 0.80, z + r * 1.6], [r * 0.42, z + r * 2.2], [0.03, z + r * 3.4]];
    let prof = if k.m.l == 2 { vec![prof[0], prof[1], prof[5], prof[6]] } else { prof.to_vec() };
    for w in prof.windows(2) { k.m.loft("Rib", &ngon(c[0], c[1], w[0][0], n, 0.5), &ngon(c[0], c[1], w[1][0], n, 0.5), w[0][1], w[1][1]) }
}
/// A small lantern: posts round a lamp, a little dome, a spike. `long`: how much longer it is, each way.
fn lantern(k: &mut Kit, c: V2, z: f64, r: f64, long: V2) {
    let n = k.m.pick(12, 8, 5);
    let round = long[0] + long[1] < 0.1;
    let ring = |r: f64| if round { ngon(c[0], c[1], r, n, 0.5) } else { oct([c[0] - long[0] - r, c[1] - long[1] - r, c[0] + long[0] + r, c[1] + long[1] + r], (r * 0.58).max(0.055)) };
    let y = z + r * 0.40;
    k.m.prism("Rib", &ring(r * 1.05), z, y, Some("Rib"), None);
    let h = r * 1.7;
    if k.m.mid() {
        k.m.prism("Lamp", &ring(r * 0.62), y, y + h, None, None);
        let posts = if round { ngon(c[0], c[1], r * 0.84, 8, 0.5) } else { sides(&ring(r * 0.84)).iter().flat_map(|s| { let n = (s.l / (r * 0.80)).round().max(1.0); (0..n as usize).map(|i| s.p(s.l * i as f64 / n, 0.0)).collect::<Vec<_>>() }).collect() };
        for p in posts { let w = r * 0.11; k.m.bx("Rib", p[0] - w, p[1] - w, y, p[0] + w, p[1] + w, y + h, "tb") }
    } else { k.m.prism("Rib", &ring(r * 0.82), y, y + h, None, None) }
    let y = y + h;
    let prof = [[r * 1.08, y], [r * 1.08, y + r * 0.22], [r * 0.92, y + r * 0.55], [r * 0.55, y + r * 0.95], [r * 0.14, y + r * 1.15]];
    k.m.poly("Rib", &ring(r * 1.08).iter().rev().map(|p| at(*p, y)).collect::<Vec<_>>());
    let prof = if k.m.l == 2 { vec![prof[0], prof[2], prof[4]] } else { prof.to_vec() };
    for w in prof.windows(2) { k.m.loft("Copper", &ring(w[0][0]), &ring(w[1][0]), w[0][1], w[1][1]) }
    if !round { k.m.poly("Copper", &ring(r * 0.14).iter().map(|p| at(*p, y + r * 1.15)).collect::<Vec<_>>()) }
    let ring = |r: f64| ngon(c[0], c[1], r, n, 0.5);
    k.m.loft("Gilt", &ring(r * 0.14), &ring(0.02), y + r * 1.13, y + r * 3.2);
}

// ------------------------------------------------------------------------------------------------------------ the street
/// The stone base. 1: tall round arches and a lobby; 2: shops in the arches; 3: a hotel's front, square openings under one long
/// marquee. Returns where the wall over it starts.
fn foot(k: &mut Kit, ss: &[Side], ground: u8, base: i32) -> f64 {
    let two = if base > 1 { k_z(2) + 0.30 } else { k_z(1) };
    let top = k_z(base);
    let low = GH - 0.8;
    let most = ss.iter().filter(|s| s.main()).fold(0.0f64, |a, s| a.max(s.l));
    for s in ss {
        let n = ((s.l - 0.8) / 4.3).round().max(1.0);
        let one = (s.l - 0.8) / n;
        let wide = (one - 1.15).clamp(0.8, 3.5);
        let cols: Vec<V2> = (0..n as usize).map(|i| { let c = 0.4 + one * (i as f64 + 0.5); [c - wide / 2.0, c + wide / 2.0] }).collect();
        let (u, street) = (s.span(0.0), s.street());
        let mid = if s.main() && s.l > most - 0.1 { cols.len() / 2 } else { usize::MAX };
        let head = two - 0.70;
        let shops = street && ground == 2;
        let arch = if ground == 3 || k.m.l == 2 { 0.0 } else { wide / 2.0 };
        let sill = if street { 0.0 } else { 1.0 };
        let holes: Vec<Hole> = cols.iter().map(|c| Hole { u: *c, z: [sill, head], arch }).collect();
        let deep = 0.70f64.min(cols[0][0] * 0.9);
        let win = Win { panes: Panes::Leaves(3), frame: "Bronze", bar: 0.10, sill: if street { "" } else { "Stone" }, over: if ground == 3 { Over::Key("Stone", 0.45) } else { Over::Ring("Stone", 0.36) }, ..WIN };
        let first = [if street { 0.45 } else { 1.0 }, low];
        let rows = if base > 1 { vec![first, [GH + 0.2, head]] } else { vec![[first[0], head]] };
        k.tall(s, &Tall { mat: "Base", back: "Bronze", u, z: [0.0, two], w: 0.0, deep, low: if shops { low } else { 0.0 }, win: &win }, &holes, &rows);
        if shops && !k.m.mid() { for h in &holes { k.quad(s, "Shop", h.u, [0.0, low - 0.4], -0.35) } }
        for (i, h) in holes.iter().enumerate().filter(|_| street) {
            if i == mid {
                if shops { k.cheeks(s, "Base", h.u, [-deep, 0.0], [0.0, low]); k.quad(s, "Bronze", h.u, [0.0, low], -deep) }
                k.doorway(s, h.mid(), 1.45f64.min(wide / 2.0 - 0.05), -deep, 3.9, 0.30, "Bronze");
                if k.m.near() { k.lamps(s, &[h.u[0] - 0.42, h.u[1] + 0.42], 0.0, 2.5) }
            } else if shops { k.shop(s, &hole(h.u, 0.0, low), 0.0, "Base", &Shop { frame: "Bronze", foot: "Foot", awning: "Awning", deep: deep - 0.10, pane: 1.5, ..SHOP }, Some(if i % 2 == 0 { 0.2 } else { 0.8 })) }
        }
        if ground == 3 && street && s.l > 5.0 { k.marquee(s, [0.5, s.l - 0.5], 0.0, GH - 0.75, 1.35, 0.36, "Bronze") }
        // a plinth, and stone where the arches spring
        if k.m.mid() { let mut x = s.u0(0.09); for h in holes.iter().filter(|_| street).map(|h| h.u).chain([[s.u1(0.09), 0.0]]) { k.bx(s, "Foot", [x, h[0]], [0.0, 0.09], [0.0, 0.85], "kb"); x = h[1] } }
    }
    let mut z = if k.m.l == 2 { k.ledge(ss, "Stone", two - 0.10, 0.0, &[[0.34, 0.2]]) } else { k.ledge(ss, "Stone", two - 0.10, 0.0, &[[0.18, 0.12], [0.16, 0.24]]) };
    if base > 2 {
        for s in ss {
            let cols = if s.l < 1.6 { vec![] } else { spread(s.l, 0.4, k.m.pick(2.15, 2.15, 4.4), k.m.pick(1.15, 1.15, 2.3)) };
            let rows: Vec<V2> = k.rows(2, base, 0.80, 2.72).into_iter().map(|r| [r[0].max(z + 0.3), r[1]]).filter(|r| r[1] - r[0] > 1.0).collect();
            k.windows(s, &Grid { mat: "Base", u: s.span(0.0), z: [z, top], cols: &cols, rows: &rows, win: &Win { panes: Panes::Sash(1, 1), frame: "Bronze", deep: 0.34, bar: 0.085, sill: "Stone", ..WIN }, ..GRID });
        }
        z = top;
    }
    // the cornice the bays stand on
    if k.m.l == 2 { return k.ledge(ss, "Stone", z, 0.0, &[[0.52, JUT + 0.08]]) }
    k.ledge(ss, "Stone", z, 0.0, &[[0.16, 0.24], [0.20, JUT + 0.02], [0.16, JUT + 0.14]])
}
