//! STONE PYRAMID TOWER, after the Bankers Trust Building, 14 Wall Street, New York, 1912: a pale granite tower on a base of
//! engaged columns, a plain shaft of narrow windows in pairs between flat piers, a colonnade three floors high right round the
//! top, and over its cornice a great stepped pyramid of the same stone. Shapes: sheer; one step
//! back under the colonnade; a square tower at the street corner of a full block of the same walls.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};
use std::ops::Range;

const GH: f64 = 5.8;
const FL: f64 = 3.7;
/// a pair of windows with the pier beside it; the pier and how far it stands out; from a corner to the first pier's middle
const PITCH: f64 = 3.85;
const PIER: f64 = 1.32;
const OUT: f64 = 0.16;
const END: f64 = 0.62;
/// how much further out the base stands, and how far behind their piers the walls of a colonnade lie
const BASE: f64 = 0.30;
const DEEP: f64 = 0.92;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    k.m.soft.push("Shaft".into());
    let (hw, hd, n) = (lot.w / 2.0 - 0.55, lot.d / 2.0 - 0.55, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let base = if n >= 16 { 4 } else { 3 };
    k.foot(base);
    let crown = if n >= 18 { 3 } else { 2 };
    let q = [-hw, -hd, hw, hd];
    let z = foot(&mut k, q, lot.ground, base);
    let set = cl(slim * 0.075, 1.1, 2.4);
    let mut top = q;
    let mut f0 = base;
    let mut z0 = z;
    match lot.shape {
        2 if slim > 12.5 && n - base - crown >= 4 => {
            // one step back, under the last floors of the shaft
            let f1 = n - crown - ((n - base - crown) as f64 * 0.24).round().max(1.0) as i32;
            shaft(&mut k, &sides(&block(q, 0.0)), z0, base..f1, true);
            top = grow(q, -set);
            terrace(&mut k, q, top, f1);
            k.area(&block(q, 0.0), f1);
            (f0, z0) = (f1, k.z(f1));
        }
        3 => {
            // the tower stands on whole bays at the street corner, flush with both fronts
            let t = corner(q, slim);
            if t != q {
                // (beside a long wing it is a smaller share of the building)
                let long = (q[2] - q[0]).max(q[3] - q[1]) > 1.6 * (slim - 1.1);
                let f1 = (cl((n as f64 * if long { 0.50 } else { 0.38 }).round(), 5.0, 14.0) as i32).max(base + 1);
                shaft(&mut k, &sides(&block(q, 0.0)), z0, base..f1, true);
                top = t;
                terrace(&mut k, q, top, f1);
                k.area(&block(q, 0.0), f1);
                (f0, z0) = (f1, k.z(f1));
            }
        }
        _ => {}
    }
    let ring = block(top, 0.0);
    let ss = sides(&ring);
    shaft(&mut k, &ss, z0, f0..n - crown, false);
    k.area(&ring, n - if f0 == base { 0 } else { f0 });
    crest(&mut k, top, n - crown..n);
    k.info.eaves = k.z(n);
    k.info
}
/// The bays of a wall: how many, how wide, and where the middle of the first pier is. `more`: how much further out than the
/// shaft this wall stands (its piers are in line with those of the shaft).
fn bays(s: &Side, more: f64) -> (usize, f64, f64) {
    let l = s.l - 2.0 * (END + more);
    let n = (l / PITCH).round().max(1.0) as usize;
    (n, l / n as f64, END + more)
}
fn openings(s: &Side, more: f64) -> Vec<V2> { let (n, b, e) = bays(s, more); let p = PIER.min(b * 0.42) / 2.0; (0..n).map(|i| [e + b * i as f64 + p, e + b * (i + 1) as f64 - p]).collect() }
/// A square of whole bays at the corner of the two streets.
fn corner(q: [f64; 4], slim: f64) -> [f64; 4] {
    let ss = sides(&block(q, 0.0));
    let one = |s: &Side, other: f64| {
        let (n, b, e) = bays(s, 0.0);
        // (a narrow lot gives its whole width to the tower)
        let want = if s.l < 15.0 { s.l } else { cl(slim * 0.76, 13.0, 34.0).max((s.l * 0.52).min(other * 1.7)) };
        let k = ((want - 2.0 * e) / b).round().clamp(1.0, n as f64) as usize;
        if n - k < 1 || s.l < 15.0 { s.l } else { 2.0 * e + b * k as f64 }
    };
    let (w, d) = (one(&ss[0], ss[1].l), one(&ss[1], ss[0].l));
    [q[2] - w, q[1], q[2], q[1] + d]
}
/// The floors between the base and the colonnade: windows by twos, with a slim mullion of stone, between flat piers that run
/// up unbroken.
fn shaft(k: &mut Kit, ss: &[Side], z0: f64, f: Range<i32>, under: bool) {
    let end = k.z(f.end) - if under { 0.0 } else { 0.30 };
    for s in ss { walls(k, s, [z0, end], f.clone()) }
}
fn walls(k: &mut Kit, s: &Side, z: V2, f: Range<i32>) {
    // (from far away the mullion between two windows is part of the piers beside them: as much glass, half the faces)
    let slim = if k.m.l == 2 { 0.17 } else { 0.0 };
    let cols: Vec<V2> = openings(s, 0.0).iter().map(|c| if c[1] - c[0] > 1.3 { [c[0] + slim, c[1] - slim] } else { *c }).collect();
    let rows = k.rows(f.start, f.end, 0.86, 2.98);
    let win = Win { panes: Panes::Sash(1, 1), frame: "Frame", deep: 0.17, bar: k.m.pick(0.07, 0.07, 0.0), ..WIN };
    k.windows(s, &Grid { u: s.span(0.0), z, cols: &cols, rows: &rows, win: &win, apron: "Spandrel", ..GRID });
    let mut x = s.u0(OUT);
    let last = s.u1(OUT);
    for c in cols.iter().chain([&[last, last]]) { k.pier(s, "Wall", [x, c[0].min(last)], [0.0, OUT], z, false); x = c[1] }
    if k.m.l == 2 { k.cheeks(s, "Wall", [cols[0][0], cols[cols.len() - 1][1]], [0.0, OUT], z) }
    if k.m.mid() { for c in &cols { if c[1] - c[0] > 1.3 { let m = (c[0] + c[1]) / 2.0; k.pier(s, "Wall", [m - 0.17, m + 0.17], [-0.17, 0.05], z, false) } } }
    // a sill of stone under each pair
    if k.m.near() && k.lean < 2 { for r in &rows { for c in &cols { k.quad(s, "Stone", *c, [r[0] - 0.17, r[0]], 0.06); k.strip(s, "Stone", Some(*c), 0.0, 0.06, r[0], true) } } }
    // (a little further off one course a floor, that the piers stand in front of)
    else if k.m.l == 1 { let u = [cols[0][0], cols[cols.len() - 1][1]]; for r in &rows { k.quad(s, "Stone", u, [r[0] - 0.17, r[0]], 0.06); k.strip(s, "Stone", Some(u), 0.0, 0.06, r[0], true) } }
}
/// A column three quarters out of the wall behind it: a square foot, a swelling, the shaft that tapers, a capital that
/// spreads under a square slab.
fn column(k: &mut Kit, s: &Side, u: f64, w: f64, r: f64, z: V2) {
    if k.m.l == 2 { k.quad(s, "Shaft~", [u - r * 0.95, u + r * 0.95], z, w + r * 0.8); k.cheeks(s, "Shaft~", [u + r * 0.95, u - r * 0.95], [w - r, w + r * 0.8], z); return }
    let p = s.p(u, w);
    let n = k.m.pick(if k.lean > 1 { 10 } else { 12 }, 6, 4);
    let turn = s.o[1].atan2(s.o[0]);
    // (only what stands out of the wall)
    let round = |k: &mut Kit, r0: f64, r1: f64, z0: f64, z1: f64| for i in 0..n {
        let a = |j: usize| turn - 2.0 + 4.0 * j as f64 / n as f64;
        let v = |j: usize, r: f64, z: f64| [p[0] + r * a(j).cos(), p[1] + r * a(j).sin(), z];
        k.m.quad("Shaft", v(i, r0, z0), v(i + 1, r0, z0), v(i + 1, r1, z1), v(i, r1, z1));
    };
    let (foot, cap) = (r * 0.55, r * 1.55);
    let (lo, hi) = (z[0] + foot, z[1] - cap);
    if k.m.near() {
        round(k, r * 1.16, r * 1.02, lo, lo + r * 0.34);
        round(k, r, r * 0.88, lo + r * 0.34, hi);
        // a ring round the neck, then an Ionic capital: a cushion that spreads, and a scroll that hangs out on either side
        round(k, r * 0.99, r * 0.90, hi, hi + r * 0.13);
        round(k, r * 0.86, r * 1.10, hi + r * 0.13, z[1] - r * 0.78);
        let (y, e, o) = (z[1] - r * 0.86, r * 0.45, r * 1.10);
        k.bx(s, "Stone", [u - r * 0.88, u + r * 0.88], [w, w + o * 0.94], [y + e * 0.05, z[1] - r * 0.40], "kt");
        for c in [u - r * 0.90, u + r * 0.90] {
            let ring = |e: f64, w: f64| -> Vec<V3> { (0..8).map(|i| { let a = std::f64::consts::TAU * (i as f64 + 0.5) / 8.0; s.at(c + e * a.cos(), w, y + e * a.sin()) }).collect() };
            let (f, b) = (ring(e, w + o), ring(e, w - r * 0.2));
            for i in 0..8 { let j = (i + 1) % 8; k.m.quad("Shaft", b[i], b[j], f[j], f[i]) }
            k.m.poly("Stone", &f);
            // (the turn of the scroll, on the columns people walk past)
            if z[0] < 9.0 { let (t, i) = (ring(e * 0.72, w + o + 0.012), ring(e * 0.46, w + o + 0.03)); k.m.poly("Base", &t); k.m.poly("Stone", &i) }
        }
    } else { round(k, r, r * 0.92, lo, z[1]) }
    let e = r * 1.22;
    k.bx(s, "Stone", [u - e, u + e], [w - r, w + e], [z[0], lo], "kb");
    k.bx(s, "Stone", [u - e, u + e], [w - r, w + e], [z[1] - r * 0.40, z[1]], "kt");
}
/// Several floors as a colonnade: strong corners, and between them a wall further back with a column in front of each pier.
/// `more`: how much further out than the shaft it stands. Returns where the wall between the corners begins and ends.
fn order(k: &mut Kit, s: &Side, z: V2, r: f64, more: f64, round: bool, foot: f64) -> V2 {
    let (n, b, e) = bays(s, more);
    let c = openings(s, more);
    let u = [c[0][0], c[c.len() - 1][1]];
    for v in [[s.u0(0.0), u[0]], [u[1], s.u1(0.0)]] { k.quad(s, "Ashlar", v, z, 0.0) }
    k.cheeks(s, "Ashlar", u, [-DEEP, 0.0], z);
    if foot < 0.1 { k.strip(s, "Stone", Some(u), -DEEP, 0.0, z[0], true) }
    if k.m.mid() { k.strip(s, "Stone", Some(u), -DEEP, 0.0, z[1], false) }
    for i in 1..n { let v = e + b * i as f64; if round { column(k, s, v, -r * 1.24 - 0.02, r, [z[0] + foot, z[1]]) } else { k.pier(s, "Ashlar", [v - r * 0.9, v + r * 0.9], [-DEEP, -0.10], z, false) } }
    u
}
/// What lies on a colonnade: a beam, a frieze, blocks, and a cornice that stands far out. `h`: about how high. Returns its top.
fn beam(k: &mut Kit, ss: &[Side], z: f64, h: f64, out: f64, back: f64) -> f64 {
    if k.m.l == 2 {
        let (y, t) = (z + h * 0.64, z + h);
        for s in ss { k.quad(s, "Stone", s.span(0.0), [z, y + 0.1], 0.0); k.quad(s, "Stone", s.span(out * 0.92), [y, t], out * 0.92); k.strip(s, "Stone", None, -back, out * 0.92, t, true) }
        return t;
    }
    let y = k.ledge(ss, "Stone", z, 0.0, &[[h * 0.20, 0.0], [h * 0.05, 0.05], [h * 0.26, 0.0], [h * 0.08, out * 0.16]]);
    for s in ss.iter().filter(|s| s.l > 2.0) {
        let a = s.span(out * 0.16);
        let c = ((a[1] - a[0]) / (k.m.pick(0.62, 1.4, 1.0) * h.max(0.7))).round().max(2.0) as usize;
        let at: Vec<f64> = (0..c).map(|i| a[0] + (i as f64 + 0.5) * (a[1] - a[0]) / c as f64).collect();
        k.row(s, "Stone", &at, out * 0.05, y, [0.30 * h, 0.17 * h, out * 0.52]);
        k.quad(s, "Stone", a, [y, y + 0.17 * h], out * 0.05);
    }
    let y = y + 0.17 * h;
    let t = k.ledge(ss, "Stone", y, 0.0, &[[h * 0.12, out * 0.78], [h * 0.12, out]]);
    if back > 0.0 { for s in ss { k.strip(s, "Stone", None, -back, 0.0, t, true) } }
    t
}
/// The roof that a tower standing back leaves, behind a parapet: only where the walls do not go on up.
fn terrace(k: &mut Kit, q: [f64; 4], on: [f64; 4], f: i32) {
    let z = k.z(f);
    let ss = sides(&block(q, 0.0));
    let y = k.ledge(&ss, "Stone", z - 0.10, 0.0, &[[0.14, OUT + 0.10], [0.20, OUT + 0.24]]);
    k.m.poly("Roof", &[at([q[0], q[1]], z), at([q[2], q[1]], z), at([q[2], q[3]], z), at([q[0], q[3]], z)]);
    let inside = [on[0] - q[0], on[1] - q[1], q[2] - on[2], q[3] - on[3]];
    let t = 0.40;
    for (i, s) in ss.iter().enumerate() {
        // (the walls to the south, the east, the north and the west of the tower)
        let (own, l, r) = ([inside[1], inside[2], inside[3], inside[0]][i], [inside[0], inside[1], inside[2], inside[3]][i], [inside[2], inside[3], inside[0], inside[1]][i]);
        let runs = if own > 0.5 { vec![[0.0, s.l]] } else { [[0.0, l], [s.l - r, s.l]].into_iter().filter(|u| u[1] - u[0] > 0.5).collect() };
        for u in runs {
            k.bx(s, "Wall", u, [-t, 0.0], [z, y + 0.72], "bt");
            k.bx(s, "Stone", [u[0] - 0.07, u[1] + 0.07], [-t - 0.07, 0.07], [y + 0.72, y + 0.72 + k.m.pick(0.17, 0.2, 0.0)], if k.m.near() { "" } else { "b" });
            if k.m.l == 2 { k.strip(s, "Stone", Some(u), -t, 0.0, y + 0.72, true) }
        }
    }
    // the free roof beside the tower, the larger piece first
    let i = t + 0.12;
    let mut free = vec![[q[0] + i, q[1] + i, on[0] - 0.4, q[3] - i], [on[0] - 0.4, on[3] + 0.4, q[2] - i, q[3] - i]];
    free.sort_by(|a, b| ((b[2] - b[0]) * (b[3] - b[1])).total_cmp(&((a[2] - a[0]) * (a[3] - a[1]))));
    for t in free { if t[2] - t[0] > 3.0 && t[3] - t[1] > 3.0 { k.info.trays.push(crate::Tray { x0: t[0], y0: t[1], x1: t[2], y1: t[3], z: z + 0.02 }) } }
}
/// The colonnade under the roof and the stepped pyramid over it.
fn crest(k: &mut Kit, q: [f64; 4], f: Range<i32>) {
    let ss = sides(&block(q, 0.0));
    let slim = (q[2] - q[0]).min(q[3] - q[1]);
    let big = cl(slim / 26.0, 0.55, 1.15);
    let (z0, z1) = (k.z(f.start), k.z(f.end));
    let y = k.ledge(&ss, "Stone", z0 - 0.30, 0.0, &[[0.18, OUT + 0.10], [0.16, OUT + 0.26], [0.22, OUT + 0.02]]);
    let z = [y, z1 - 0.70];
    // (stout columns with the slots between them narrower than they are: stone with dark lines in it, from afar too)
    let r = cl((z[1] - z[0]) * 0.072, 0.48, 0.77);
    let rows: Vec<V2> = (f.start..f.end).map(|g| [k.z(g) + 0.75, if g + 1 == f.end { z[1] - 0.35 } else { k.z(g) + 3.10 }]).collect();
    let win = Win { panes: Panes::Leaves(2), frame: "Frame", deep: 0.16, bar: k.m.pick(0.08, 0.08, 0.0), ..WIN };
    for s in &ss {
        let r = r.min(bays(s, 0.0).1 * 0.21);
        let u = order(k, s, z, r, 0.0, true, 0.0);
        let slots: Vec<V2> = openings(s, 0.0).iter().map(|c| { let i = ((c[1] - c[0]) * 0.12).min(0.32); [c[0] + i, c[1] - i] }).collect();
        k.windows(s, &Grid { mat: "Ashlar", u, z, w: -DEEP, cols: &slots, rows: &rows, win: &win, apron: "Panel", ..GRID });
    }
    let h = 1.9 * big;
    let top = beam(k, &ss, z[1], h, 1.05 * big, 1.2);
    // the attic the pyramid stands on, with a panel over each bay
    let a = grow(q, -0.45 * big);
    let high = 2.3 * big;
    let ra = sides(&block(a, 0.0));
    for s in &ra {
        k.quad(s, "Ashlar", s.span(0.0), [top, top + high], 0.0);
        if k.m.mid() && big > 0.7 { for c in openings(s, 0.0) { k.quad(s, "Panel", [c[0] + 0.15, c[1] - 0.15], [top + high * 0.30, top + high * 0.78], 0.02); if k.m.near() { let m = (c[0] + c[1]) / 2.0; for u in [[c[0] + 0.05, c[0] + 0.17], [c[1] - 0.17, c[1] - 0.05], [m - 0.06, m + 0.06]] { k.quad(s, "Stone", u, [top + high * 0.26, top + high * 0.82], 0.05) } } } }
    }
    let y = k.ledge(&ra, "Stone", top + high, 0.0, &[[0.16 * big, 0.14], [0.26 * big, 0.30 * big]]);
    // (along a long building the roof has a parapet of stone at its foot)
    let (w, d) = (a[2] - a[0], a[3] - a[1]);
    let long = w.max(d) > 1.45 * w.min(d) && slim > 8.0;
    let start = grow(a, if long { -1.25 } else { -0.55 } * big);
    for s in &ra { k.strip(s, "Stone", None, if long { -1.35 } else { -0.60 } * big, 0.0, y, true) }
    if long { parapet(k, &ra, y, 1.45 * big, 0.45 * big) }
    pyramid(k, start, y, z1);
}
/// A parapet of stone with a post before every second pier and a heavier block at each corner.
fn parapet(k: &mut Kit, ss: &[Side], z: f64, h: f64, t: f64) {
    for s in ss {
        let (n, b, e) = bays(s, 0.0);
        let post = 0.55 * t.max(0.35) / 0.35;
        k.quad(s, "Ashlar", s.span(0.0), [z, z + h * 0.80], 0.0);
        let i = s.span(-t);
        k.m.quad("Ashlar", s.at(i[1], -t, z), s.at(i[0], -t, z), s.at(i[0], -t, z + h), s.at(i[1], -t, z + h));
        let o = if k.m.l == 2 { 0.0 } else { 0.09 };
        k.quad(s, "Stone", s.span(o), [z + h * 0.80, z + h], o);
        if o > 0.0 { k.strip(s, "Stone", None, 0.0, o, z + h * 0.80, false) }
        k.strip(s, "Stone", None, -t, o, z + h, true);
        for j in (2..n).step_by(2) { let u = e + b * j as f64; k.bx(s, "Ashlar", [u - post, u + post], [-t - 0.05, 0.14], [z, z + h * 1.22], "kb") }
    }
    for s in ss { let (c, e) = (s.p(t * 1.1, -t * 1.1), t * 1.45); k.m.bx("Ashlar", c[0] - e, c[1] - e, z, c[0] + e, c[1] + e, z + h * 1.45, "b") }
}
/// Steps of stone, each a course set back on the last, up to a blunt block; along a long building a hipped roof of the same
/// steps with such a block at either end of its ridge.
fn pyramid(k: &mut Kit, q: [f64; 4], z: f64, under: f64) {
    let half = (q[2] - q[0]).min(q[3] - q[1]) / 2.0;
    let long = (q[2] - q[0]).max(q[3] - q[1]) / 2.0;
    // (over a very long block it stands on the middle)
    let most = (half * 3.4).max(half + 9.0);
    let q = if long > most * 1.12 {
        let (x, y) = (((q[2] - q[0]) / 2.0).min(most), ((q[3] - q[1]) / 2.0).min(most));
        let c = [(q[0] + q[2]) / 2.0, (q[1] + q[3]) / 2.0];
        k.roof(&block(q, 0.0), z, 0.95, "Ashlar", "Stone", "Roof", true);
        // (roofs left free at its two ends)
        let i = 0.5;
        let ends = if q[2] - q[0] > q[3] - q[1] { [[q[0] + i, q[1] + i, c[0] - x - i, q[3] - i], [c[0] + x + i, q[1] + i, q[2] - i, q[3] - i]] } else { [[q[0] + i, q[1] + i, q[2] - i, c[1] - y - i], [q[0] + i, c[1] + y + i, q[2] - i, q[3] - i]] };
        for t in ends { if t[2] - t[0] > 3.0 && t[3] - t[1] > 3.0 { k.info.trays.push(crate::Tray { x0: t[0], y0: t[1], x1: t[2], y1: t[3], z: z + 0.02 }) } }
        let e = 0.55; // (inside the parapet)
        if x < y { [c[0] - x + e, c[1] - y, c[0] + x - e, c[1] + y] } else { [c[0] - x, c[1] - y + e, c[0] + x, c[1] + y - e] }
    } else { q };
    let half = (q[2] - q[0]).min(q[3] - q[1]) / 2.0;
    let tip = cl(half * 0.13, 0.55, 1.7);
    let run = half - tip;
    let high = (run * 2.05).min(under * 0.205).max(run * 0.55);
    let n = cl((high / 1.65).round(), 6.0, 14.0) as usize;
    let (rise, tread) = (high / n as f64, run / n as f64);
    for i in 0..n {
        let ring = sides(&block(grow(q, -tread * i as f64), 0.0));
        let y = z + rise * i as f64;
        for s in &ring {
            let (lip, e) = (0.20 * rise, if k.m.near() { 0.09 } else { 0.0 });
            if e > 0.0 {
                k.quad(s, "Step", s.span(0.0), [y, y + rise - lip], 0.0);
                k.strip(s, "Step", None, 0.0, e, y + rise - lip, false);
                k.quad(s, "Step", s.span(e), [y + rise - lip, y + rise], e);
            } else { k.quad(s, "Step", s.span(0.0), [y, y + rise], 0.0) }
            k.strip(s, "Tread", None, -tread, e, y + rise, true);
        }
    }
    // the block at the top
    let t = grow(q, -run);
    let (w, d) = (t[2] - t[0], t[3] - t[1]);
    let y = z + high;
    let e = tip * 1.9;
    if w.max(d) < 10.0 * e { blunt(k, t, y, tip * 1.35, tip); return }
    // (a long ridge: a low course of stone, and a blunt block at both ends)
    blunt(k, t, y, tip * 0.55, tip * 0.8);
    let c = [(t[0] + t[2]) / 2.0, (t[1] + t[3]) / 2.0];
    for i in [-1.0, 1.0] {
        let p = if w > d { [c[0] + i * (w / 2.0 - tip), c[1]] } else { [c[0], c[1] + i * (d / 2.0 - tip)] };
        let b = [p[0] - e, p[1] - e, p[0] + e, p[1] + e];
        let low = y - rise * (((e - tip) / tread).ceil() + 1.0);
        for s in &sides(&block(b, 0.0)) { k.quad(s, "Step", s.span(0.0), [low, y], 0.0) }
        blunt(k, b, y, tip * 1.45, tip * 1.15);
    }
}
/// A block of stone, `h` high, closed by a small cornice and a low cap. `t`: the measure of these.
fn blunt(k: &mut Kit, q: [f64; 4], z: f64, h: f64, t: f64) {
    let ss = sides(&block(q, 0.0));
    for s in &ss { k.quad(s, "Stone", s.span(0.0), [z, z + h], 0.0) }
    let y = k.ledge(&ss, "Stone", z + h, 0.0, &[[t * 0.16, t * 0.12], [t * 0.24, t * 0.26]]);
    k.m.poly("Stone", &block(q, 0.0).iter().map(|p| at(*p, y)).collect::<Vec<_>>());
    let c = grow(q, -t * 0.30);
    k.m.bx("Stone", c[0], c[1], y, c[2], c[3], y + t * 0.45, "b");
}
/// The base: columns three floors tall on the streets under a strong cornice, a floor of square windows over them. 1: a
/// banking hall; 2: shops between the columns; 3: a floor of round arches in cut stone, and the columns on it.
/// Returns where the shaft begins.
fn foot(k: &mut Kit, q: [f64; 4], ground: u8, base: i32) -> f64 {
    let ss = sides(&block(grow(q, BASE), 0.0));
    let shaft = sides(&block(q, 0.0));
    let (lo, hi) = if ground == 3 { (1, base) } else { (0, 3.min(base)) };
    let mut z0 = 0.0;
    if ground == 3 { for s in &ss { arcade(k, s) } z0 = k.ledge(&ss, "Stone", GH - 0.20, 0.0, &[[0.20, 0.10], [0.22, 0.24]]) }
    let z = [z0, k.z(hi) - 0.72];
    let r = cl((z[1] - z[0]) * 0.050, 0.42, 0.60);
    for s in &ss { front(k, s, z, r, lo..hi, ground) }
    let mut y = beam(k, &ss, z[1], 1.75, 0.85, BASE + 0.1);
    if hi < base {
        for s in &shaft {
            let cols = openings(s, 0.0);
            k.windows(s, &Grid { mat: "Ashlar", u: s.span(0.0), z: [y, k.z(base) - 0.20], cols: &cols, rows: &k.rows(hi, base, 1.20, 2.98), win: &Win { panes: Panes::Leaves(2), frame: "Frame", deep: 0.26, bar: 0.08, ..WIN }, ..GRID });
            if k.m.mid() { for c in &cols { let m = (c[0] + c[1]) / 2.0; if c[1] - c[0] > 1.3 { k.pier(s, "Ashlar", [m - 0.17, m + 0.17], [-0.26, 0.05], [k.z(hi) + 1.2, k.z(hi) + 2.98], false) } } }
        }
        y = k.ledge(&shaft, "Stone", k.z(base) - 0.20, 0.0, &[[0.16, OUT + 0.10], [0.20, OUT + 0.24]]);
    }
    y
}
/// One front of the base with its columns.
fn front(k: &mut Kit, s: &Side, z: V2, r: f64, f: Range<i32>, ground: u8) {
    let street = s.street();
    let foot = if f.start == 0 { if ground == 2 { 0.95 } else { 1.15 } } else { 0.0 };
    let (w, c) = (-DEEP, openings(s, BASE));
    let u = order(k, s, z, r, BASE, street, foot);
    // tall windows with bronze between the floors
    let head = |g: i32| if g + 1 == f.end { z[1] - 0.32 } else { k_z(g) + if g == 0 { GH - 0.42 } else { 3.22 } };
    let win = Win { panes: Panes::Steel(3, 3), frame: "Bronze", deep: 0.18, bar: k.m.pick(0.09, 0.09, 0.0), ..WIN };
    let rows: Vec<V2> = f.clone().map(|g| [k_z(g) + if g == 0 { 1.55 } else if g == f.start { 0.85 } else { 0.12 }, head(g)]).collect();
    if !street || f.start > 0 { k.windows(s, &Grid { mat: "Ashlar", u, z, w, cols: &c, rows: &rows, win: &win, apron: "Bronze", ..GRID }); if foot > 0.0 { plinth(k, s, u, &[], foot) } return }
    // the ground floor: the door in the middle of the main front, windows or shops beside it
    let y = GH - 0.25;
    let mid = if s.main() { c.len() / 2 } else { usize::MAX };
    let holes: Vec<Hole> = c.iter().enumerate().map(|(i, c)| {
        let m = (c[0] + c[1]) / 2.0;
        if i == mid { let h = ((c[1] - c[0]) / 2.0 - 0.18).min(1.15); hole([m - h, m + h], 0.0, 4.1) } else if ground == 2 { hole(*c, 0.0, GH - 0.42) } else { hole(*c, 1.55, GH - 0.42) }
    }).collect();
    k.panel(s, "Ashlar", u, [0.0, y], w, &holes);
    let shop = Shop { frame: "Bronze", foot: "Base", board: "Board", awning: "Awning", deep: 0.24, pane: 1.25, ..SHOP };
    for (i, h) in holes.iter().enumerate() {
        if i == mid {
            // (a doorcase of stone that comes forward between the columns)
            let (o, y) = (w + 0.52, h.z[1]);
            k.entrance(s, h, o, "Stone", &Entry { frame: "Bronze", lamps: false, ..ENTRY });
            k.cheeks(s, "Stone", h.u, [w - 0.3, o], [0.0, y]);
            let e = 0.34;
            for v in [[h.u[0] - e, h.u[0]], [h.u[1], h.u[1] + e]] { k.bx(s, "Stone", v, [w, o], [0.0, y], "kbt") }
            k.bx(s, "Stone", [h.u[0] - e, h.u[1] + e], [w, o], [y, y + 0.44], "k");
            k.bx(s, "Stone", [h.u[0] - e - 0.12, h.u[1] + e + 0.12], [w, o + 0.20], [y + 0.44, y + 0.66], "k");
            if k.m.near() { k.lamps(s, &[h.u[0] - e * 0.5, h.u[1] + e * 0.5], o, 2.2) }
        } else if ground == 2 { k.shop(s, h, w, "Ashlar", &shop, Some(if i % 2 == 0 { 0.25 } else { 0.75 })) } else { k.win(s, h, w, "Ashlar", &win) }
    }
    if rows.len() > 1 { k.windows(s, &Grid { mat: "Ashlar", u, z: [y, z[1]], w, cols: &c, rows: &rows[1..], win: &win, apron: "Bronze", ..GRID }); if k.m.mid() { for (i, c) in c.iter().enumerate() { if i != mid { k.quad(s, "Bronze", *c, [GH - 0.42, rows[1][0]], w + 0.02) } } } }
    plinth(k, s, u, &if ground == 2 { c.clone() } else if mid < c.len() { vec![c[mid]] } else { vec![] }, foot);
}
/// `Kit::z`, where the kit is busy.
fn k_z(f: i32) -> f64 { if f <= 0 { 0.0 } else { GH + FL * (f - 1) as f64 } }
/// The foot of a front, dark stone, left out over `gaps`: what the columns stand on.
fn plinth(k: &mut Kit, s: &Side, u: V2, gaps: &[V2], h: f64) {
    let o = 0.07;
    let mut x = s.u0(o);
    let end = s.u1(o);
    for g in gaps.iter().chain([&[end, end]]) {
        if g[0] - x > 0.05 {
            // (in front of a corner it is a thin course; between the columns it fills the recess)
            let v = [x, g[0]];
            k.bx(s, "Base", v, [0.0, o], [0.0, h], "kb");
            let i = [v[0].max(u[0]), v[1].min(u[1])];
            if i[1] - i[0] > 0.05 { k.strip(s, "Base", Some(i), -DEEP, 0.0, h, true); if !gaps.is_empty() && k.m.mid() { k.cheeks(s, "Base", [i[1], i[0]], [-DEEP, 0.0], [0.0, h]) } if k.m.l == 2 { k.quad(s, "Base", i, [0.0, h], 0.0) } }
        }
        x = g[1];
    }
}
/// A ground floor of cut stone with a round arch in every bay, the door in the middle one.
fn arcade(k: &mut Kit, s: &Side) {
    let top = GH - 0.20;
    let c = openings(s, BASE);
    let u = s.span(0.0);
    let win = Win { panes: Panes::Leaves(3), frame: "Bronze", deep: 0.24, bar: 0.09, ..WIN };
    if !s.street() { k.windows(s, &Grid { mat: "Base", u, z: [0.0, top], cols: &c, rows: &[[1.3, 4.6]], win: &win, ..GRID }); return }
    let mid = if s.main() { c.len() / 2 } else { usize::MAX };
    let head = top - 0.42;
    let holes: Vec<Hole> = c.iter().enumerate().map(|(i, c)| Hole { u: *c, z: [if i == mid { 0.0 } else { 0.95 }, head], arch: (c[1] - c[0]) / 2.0 }).collect();
    let deep = 0.62;
    let r = (c[0][1] - c[0][0]) / 2.0;
    k.tall(s, &Tall { mat: "Base", back: "Bronze", u, z: [0.0, top], w: 0.0, deep, low: 0.0, win: &Win { over: Over::Ring("Stone", 0.30), ..win } }, &holes, &[[0.30, head - r - 0.12], [head - r + 0.10, head]]);
    if mid < c.len() { let h = &holes[mid]; k.doorway(s, h.mid(), (r - 0.08).min(1.25), -deep, (head - r).min(3.7), 0.24, "Bronze"); if k.m.near() && r > 0.9 { k.lamps(s, &[h.u[0] - 0.55, h.u[1] + 0.55], 0.0, 2.4) } }
    // the joints of the stone: courses that stand out a little between the arches
    if k.m.near() {
        let mut x = s.u0(0.05);
        let end = s.u1(0.05);
        for h in c.iter().chain([&[end, end]]) {
            let n = ((head - r) / 0.62).floor() as i32;
            for i in 0..n { let y = 0.62 * i as f64; let o = if i == 0 { 0.12 } else { 0.07 }; let v = [if x < 0.0 { s.u0(o) } else { x }, if h[0] > s.l { s.u1(o) } else { h[0] }]; k.bx(s, "Base", v, [0.0, o], [y, y + 0.50], "k") }
            x = h[1];
        }
    }
}
