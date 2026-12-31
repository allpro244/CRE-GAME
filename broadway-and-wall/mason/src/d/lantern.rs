//! TEMPLE TOP TOWER, after the Consolidated Edison tower on Irving Place, 1928, and 48 Wall Street, 1929: a pale limestone tower
//! on tall round arches, single and paired windows between slim piers that run up unbroken, two small steps back with urns on
//! their corners, a square temple of open columns round a dark core, and on its stepped roof a lantern of bronze and glass under
//! a small dome. Shapes: temple and lantern; a round colonnade in two tiers under a dome; an arcade, a low storey that stands
//! back over it, an attic, and steps of stone up to an eight-sided cupola.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot, Tray};
use std::ops::Range;

const GH: f64 = 5.6;
const FL: f64 = 3.6;
/// a bay of windows; how far the piers stand out, and how wide the slim ones between two bays are
const PITCH: f64 = 3.55;
const OUT: f64 = 0.16;
const SLIM: f64 = 0.62;
const BASE: f64 = 0.28;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    for s in ["Shaft", "Round"] { k.m.soft.push(s.into()) }
    let (hw, hd, n) = (lot.w / 2.0 - 0.55, lot.d / 2.0 - 0.55, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let base = if n >= 13 { 3 } else { 2 };
    k.foot(base);
    let q = [-hw, -hd, hw, hd];
    let z = foot(&mut k, q, lot.ground, base);
    // how high all that stands on the last floor is
    let zn = k.z(n);
    let top = (slim * if lot.shape == 3 { 0.80 } else { 0.92 }).min(zn * if lot.shape == 3 { 0.27 } else { 0.31 });
    if lot.shape == 3 {
        // (the last floor or two stand back over the arcade, so that the cupola grows out of the shaft)
        let up = if lot.step() || slim < 9.5 { 0 } else if n >= 24 { 2 } else { 1 };
        let f2 = n - up;
        let f1 = f2 - if n >= 20 { 2 } else { 1 };
        let ss = sides(&block(q, 0.0));
        shaft(&mut k, &ss, z, base..f1);
        arcade(&mut k, &ss, f1..f2);
        k.area(&block(q, 0.0), f2);
        let mut r = q;
        if up > 0 {
            r = grow(q, -cl(slim * 0.095, 0.95, 2.7));
            terrace(&mut k, q, r, f2, slim * 1.15, false);
            let ring = block(r, 0.0);
            shaft(&mut k, &sides(&ring), k_z(f2), f2..n);
            k.area(&ring, up);
        }
        cupola(&mut k, r, zn, top, slim, up == 0);
    } else {
        // the last floors stand back twice (once on a narrow lot), so that the temple grows out of the shaft
        // (a step of the player's own has the temple straight on it)
        let steps = if lot.step() { 0 } else if slim < 12.5 || n < 13 { 1 } else { 2 };
        let each = |share: f64, most: i32| ((n as f64 * share).round() as i32).clamp(1, most);
        let (kb, ka) = (if steps > 0 { each(0.085, 4) } else { 0 }, if steps > 1 { each(0.115, 5) } else { 0 });
        let tops = [n - ka - kb, n - kb, n];
        let set = if steps > 1 { cl(slim * 0.075, 1.15, 2.7) } else { cl(slim * 0.10, 0.95, 2.2) };
        let mut r = q;
        let mut from = (base, z);
        for (i, f) in tops.iter().enumerate() {
            if i == 0 && kb == 0 || i == 1 && ka == 0 { continue }
            let last = i == 2;
            let ring = block(r, 0.0);
            let ss = sides(&ring);
            shaft(&mut k, &ss, from.1, from.0..*f);
            k.area(&ring, *f - if from.0 == base { 0 } else { from.0 });
            let on = if last { r } else {
                let mut on = grow(r, -set);
                // (on a long lot the last step is a square over the middle)
                if i == 1 || ka == 0 { on = middle(on, 1.22) }
                on
            };
            let y = terrace(&mut k, r, on, *f, slim, last);
            from = (*f, k.z(*f));
            if last { if lot.shape == 2 { drums(&mut k, r, y, top) } else { temple(&mut k, r, y, top) } }
            r = on;
        }
    }
    k.info.eaves = k.z(n);
    k.info
}
/// `Kit::z`, where the kit is busy.
fn k_z(f: i32) -> f64 { if f <= 0 { 0.0 } else { GH + FL * (f - 1) as f64 } }
/// The middle of a rectangle, at most `long` times as long as it is wide.
fn middle(q: [f64; 4], long: f64) -> [f64; 4] {
    let (w, d) = (q[2] - q[0], q[3] - q[1]);
    let (x, y) = (w.min(d * long) / 2.0, d.min(w * long) / 2.0);
    let c = [(q[0] + q[2]) / 2.0, (q[1] + q[3]) / 2.0];
    [c[0] - x, c[1] - y, c[0] + x, c[1] + y]
}
fn square(c: V2, h: f64) -> [f64; 4] { [c[0] - h, c[1] - h, c[0] + h, c[1] + h] }

// ------------------------------------------------------------------------------------------------------------ the shaft
/// The pier at each end of a wall, as wide as the wall can bear; and that of the base under it.
fn end(l: f64) -> f64 { cl(l * 0.055, 0.70, 1.55) }
fn end_low(l: f64) -> f64 { cl(l * 0.082, 0.95, 2.3) }
/// The windows of a wall: by twos, and a single one beside each corner pier of a broad one. True: a pair.
fn openings(s: &Side) -> Vec<(V2, bool)> {
    let e = end(s.l) + 0.35;
    let l = s.l - 2.0 * e;
    // (a bay with one window is narrower)
    let n = if l < 8.6 { (l / PITCH).round().max(1.0) as usize } else { ((l - 2.0 * 2.45) / PITCH).round().max(1.0) as usize + 2 };
    let ends = l >= 8.6;
    let b = if ends { l / (n as f64 - 2.0 + 2.0 * 2.45 / PITCH) } else { l / n as f64 };
    let mut u = e;
    (0..n).map(|i| {
        let one = ends && (i == 0 || i + 1 == n);
        let w = if one { b * 2.45 / PITCH } else { b };
        let half = if one { 0.62 } else { (w / 2.0 - 0.50).min(1.30) };
        let c = u + w / 2.0;
        u += w;
        ([c - half, c + half], !one && half > 0.85)
    }).collect()
}
/// Floors of windows between slim piers that no course breaks.
fn shaft(k: &mut Kit, ss: &[Side], z0: f64, f: Range<i32>) {
    let end = k.z(f.end) - 0.10;
    for s in ss { walls(k, s, [z0, end], f.clone()) }
}
fn walls(k: &mut Kit, s: &Side, z: V2, f: Range<i32>) {
    let o = openings(s);
    // (from far away the mullion between two windows is part of the wall beside them: as much glass, fewer faces)
    let slim = if k.m.l == 2 { 0.17 } else { 0.0 };
    let cols: Vec<V2> = o.iter().map(|(c, two)| if *two { [c[0] + slim, c[1] - slim] } else { *c }).collect();
    let rows = k.rows(f.start, f.end, 0.88, 2.92);
    let win = Win { panes: Panes::Sash(1, 1), frame: "Frame", deep: 0.19, bar: k.m.pick(0.07, 0.07, 0.0), ..WIN };
    k.windows(s, &Grid { u: s.span(0.0), z, cols: &cols, rows: &rows, win: &win, apron: "Spandrel", ..GRID });
    let e = end(s.l);
    for u in [[s.u0(OUT), e], [s.l - e, s.u1(OUT)]] { k.pier(s, "Wall", u, [0.0, OUT], z, false) }
    if k.m.l == 2 { k.cheeks(s, "Wall", [e, s.l - e], [0.0, OUT], z) }
    if k.m.mid() {
        for c in o.windows(2) { let m = (c[0].0[1] + c[1].0[0]) / 2.0; let h = (SLIM / 2.0).min((c[1].0[0] - c[0].0[1]) * 0.36); k.pier(s, "Wall", [m - h, m + h], [0.0, OUT], z, false) }
        for (c, two) in &o { if *two { let m = (c[0] + c[1]) / 2.0; k.pier(s, "Spandrel", [m - 0.15, m + 0.15], [-0.19, 0.03], z, false) } }
    }
    if k.m.near() && k.lean < 2 { for r in &rows { for c in &cols { k.quad(s, "Stone", *c, [r[0] - 0.17, r[0]], 0.07); k.strip(s, "Stone", Some(*c), 0.0, 0.07, r[0], true) } } }
    // (a little further off one course a floor, that the piers stand in front of)
    else if k.m.l == 1 { let u = [cols[0][0], cols[cols.len() - 1][1]]; for r in &rows { k.quad(s, "Stone", u, [r[0] - 0.17, r[0]], 0.07); k.strip(s, "Stone", Some(u), 0.0, 0.07, r[0], true) } }
}
/// The last floors of the third shape: a tall round arch to every bay.
fn arcade(k: &mut Kit, ss: &[Side], f: Range<i32>) {
    let y = k.ledge(ss, "Stone", k.z(f.start) - 0.10, 0.0, &[[0.16, OUT + 0.10], [0.22, OUT + 0.24]]);
    let z = [y, k.z(f.end) - 0.10];
    for s in ss {
        let holes: Vec<Hole> = openings(s).iter().map(|(c, _)| Hole { u: *c, z: [z[0] + 0.55, z[1] - 0.55], arch: (c[1] - c[0]) / 2.0 }).collect();
        let win = Win { panes: Panes::Leaves(if holes[holes.len() / 2].w() > 1.7 { 3 } else { 2 }), frame: "Frame", bar: 0.08, over: Over::Ring("Stone", 0.24), ..WIN };
        let rows = k.rows(f.start, f.end, 0.90, 3.10);
        k.tall(s, &Tall { mat: "Wall", back: "Panel", u: s.span(0.0), z, w: 0.0, deep: 0.42, low: 0.0, win: &win }, &holes, &rows);
        let e = end(s.l);
        for u in [[s.u0(OUT), e], [s.l - e, s.u1(OUT)]] { k.pier(s, "Wall", u, [0.0, OUT], z, false) }
        if k.m.l == 2 { k.cheeks(s, "Wall", [e, s.l - e], [0.0, OUT], z) }
    }
}

// ------------------------------------------------------------------------------------------------------------ steps back
/// A cornice, and on it a balustrade with an urn on each corner, round the roof on which the next tier stands (`on`).
/// Returns how high that roof lies.
fn terrace(k: &mut Kit, q: [f64; 4], on: [f64; 4], f: i32, slim: f64, last: bool) -> f64 {
    let ss = sides(&block(q, 0.0));
    let z = k.z(f);
    let g = cl(slim / 26.0, 0.55, 1.1) * if last { 0.8 } else { 1.0 };
    let y = cornice(k, &ss, z - 0.10, 0.62 * g, 0.62 * g, 0.55);
    k.m.poly("Roof", &block(q, 0.0).iter().map(|p| at(*p, z)).collect::<Vec<_>>());
    for s in &ss { let a = s.span(-0.55); k.m.quad("Wall", s.at(a[1], -0.55, z), s.at(a[0], -0.55, z), s.at(a[0], -0.55, y), s.at(a[1], -0.55, y)) }
    balustrade(k, &ss, y, 1.05 * cl(g, 0.75, 1.0));
    let u = cl(slim * 0.060, 0.75, 1.75) * if last { 0.72 } else { 1.0 };
    let i = 0.30f64.max(u * 0.34);
    for p in [[q[0] + i, q[1] + i], [q[2] - i, q[1] + i], [q[2] - i, q[3] - i], [q[0] + i, q[3] - i]] { urn(k, p, y, u) }
    // the free roof beside what stands on it
    let i = 0.75;
    let mut free = vec![[q[0] + i, q[1] + i, on[0] - 0.4, q[3] - i], [on[2] + 0.4, q[1] + i, q[2] - i, q[3] - i], [q[0] + i, on[3] + 0.4, q[2] - i, q[3] - i]];
    free.sort_by(|a, b| ((b[2] - b[0]) * (b[3] - b[1])).total_cmp(&((a[2] - a[0]) * (a[3] - a[1]))));
    for t in free { if !last && t[2] - t[0] > 3.0 && t[3] - t[1] > 3.0 { k.info.trays.push(Tray { x0: t[0], y0: t[1], x1: t[2], y1: t[3], z: z + 0.02 }) } }
    z
}
/// A cornice round `ss`: `h` high, `out` from the wall, with dentils. Closed on top as far as `back` behind the wall.
fn cornice(k: &mut Kit, ss: &[Side], z: f64, h: f64, out: f64, back: f64) -> f64 {
    if k.m.l == 2 {
        let t = z + h;
        for s in ss { k.quad(s, "Stone", s.span(0.0), [z, z + h * 0.5], 0.0); k.quad(s, "Stone", s.span(out * 0.9), [z + h * 0.45, t], out * 0.9); k.strip(s, "Stone", None, -back, out * 0.9, t, true) }
        return t;
    }
    let y = k.ledge(ss, "Stone", z, 0.0, &[[h * 0.30, out * 0.14], [h * 0.22, out * 0.34]]);
    if k.m.near() && h > 0.4 { for s in ss.iter().filter(|s| s.l > 2.0) {
        let a = s.span(out * 0.30);
        let c = ((a[1] - a[0]) / (1.25 * h).max(0.5)).round().max(2.0) as usize;
        let at: Vec<f64> = (0..c).map(|i| a[0] + (i as f64 + 0.5) * (a[1] - a[0]) / c as f64).collect();
        k.row(s, "Stone", &at, out * 0.30, y - h * 0.20, [(h * 0.58).max(0.22), h * 0.20, out * 0.36]);
    } }
    let t = k.ledge(ss, "Stone", y, 0.0, &[[h * 0.22, out * 0.82], [h * 0.26, out]]);
    if back > 0.0 { for s in ss { k.strip(s, "Stone", None, -back, 0.0, t, true) } }
    t
}
/// A balustrade of stone: posts, small balusters between them and a rail. From further off a wall of their average tone.
fn balustrade(k: &mut Kit, ss: &[Side], z: f64, h: f64) {
    let t = 0.30;
    for s in ss {
        if k.m.near() {
            for (w, y) in [(t + 0.06, [z, z + h * 0.18]), (t + 0.10, [z + h * 0.82, z + h])] {
                let (o, i) = ((w - t) / 2.0, -(w + t) / 2.0);
                k.quad(s, "Stone", s.span(o), y, o);
                let a = s.span(i);
                k.m.quad("Stone", s.at(a[1], i, y[0]), s.at(a[0], i, y[0]), s.at(a[0], i, y[1]), s.at(a[1], i, y[1]));
                k.strip(s, "Stone", None, i, o, y[1], true);
                if y[0] > z { k.strip(s, "Stone", None, i, o, y[0], false) }
            }
            let n = (s.l / 3.4).round().max(1.0) as usize;
            let one = s.l / n as f64;
            for j in 0..n {
                let u = one * j as f64;
                if j > 0 { k.bx(s, "Stone", [u - 0.24, u + 0.24], [-t, 0.02], [z, z + h], "bt") }
                let (a, b) = (u + 0.24 + if j == 0 { 0.2 } else { 0.0 }, u + one - 0.24 - if j + 1 == n { 0.2 } else { 0.0 });
                let c = ((b - a) / [0.42, 0.60, 0.70][k.lean as usize]).round().max(1.0) as usize;
                for i in 0..c { let v = a + (i as f64 + 0.5) * (b - a) / c as f64; let (p, q, y0, y1) = (v - 0.10, v + 0.10, z + h * 0.18, z + h * 0.82); k.quad(s, "Stone", [p, q], [y0, y1], -0.12); k.m.quad("Stone", s.at(q, -0.12, y0), s.at(p, -0.12, y0), s.at(p, -0.12, y1), s.at(q, -0.12, y1)) }
            }
        } else {
            k.quad(s, "Rail~", s.span(0.0), [z, z + h], 0.0);
            let a = s.span(-t);
            k.m.quad("Rail~", s.at(a[1], -t, z), s.at(a[0], -t, z), s.at(a[0], -t, z + h), s.at(a[1], -t, z + h));
            k.strip(s, "Stone", None, -t, 0.0, z + h, true);
        }
    }
}
/// An urn of stone on a square block, `h` its height without the block.
fn urn(k: &mut Kit, p: V2, z: f64, h: f64) {
    let (b, y) = (h * 0.34, z + h * 0.72);
    if k.m.l == 2 { if b > 0.24 { let t = [p[0], p[1], z + h * 1.45]; let r = ngon(p[0], p[1], b * 1.7, 4, 0.5); for i in 0..4 { k.m.poly("Stone", &[at(r[i], z), at(r[(i + 1) % 4], z), t]) } } return }
    k.m.bx("Stone", p[0] - b, p[1] - b, z, p[0] + b, p[1] + b, y, "b");
    if k.m.near() { let c = b * 1.14; k.m.bx("Stone", p[0] - c, p[1] - c, y - h * 0.09, p[0] + c, p[1] + c, y, "") }
    let prof: &[V2] = if k.m.near() { &[[0.20, 0.0], [0.11, 0.12], [0.20, 0.26], [0.33, 0.50], [0.32, 0.60], [0.23, 0.68], [0.13, 0.88], [0.02, 1.0]] } else { &[[0.15, 0.0], [0.33, 0.52], [0.24, 0.70], [0.02, 1.0]] };
    turned(k, "Shaft", p, k.m.pick(8, 6, 4), y, &prof.iter().map(|q| [q[0] * h, q[1] * h]).collect::<Vec<_>>());
}
/// A shape turned round an upright line at `c`: its half widths and heights over `z`.
fn turned(k: &mut Kit, mat: &str, c: V2, n: usize, z: f64, prof: &[V2]) {
    for p in prof.windows(2) {
        let (a, b) = (ngon(c[0], c[1], p[0][0].max(0.004), n, 0.5), ngon(c[0], c[1], p[1][0].max(0.004), n, 0.5));
        k.m.loft(mat, &a, &b, z + p[0][1], z + p[1][1]);
    }
}

// ------------------------------------------------------------------------------------------------------------ the tops
/// A free column on its square foot under its square head.
fn column(k: &mut Kit, p: V2, r: f64, z: V2) {
    let sq = |k: &mut Kit, e: f64, z0: f64, z1: f64, skip: &str| k.m.bx("Stone", p[0] - e, p[1] - e, z0, p[0] + e, p[1] + e, z1, skip);
    if k.m.l == 2 { let e = r * 0.84; let q = rect(p[0] - e, p[1] - e, p[0] + e, p[1] + e); k.m.prism("Shaft~", &q, z[0], z[1], None, None); return }
    let h = z[1] - z[0];
    if k.m.l == 1 { turned(k, "Shaft", p, 6, z[0], &[[r * 1.02, 0.0], [r * 0.92, h]]); return }
    let e = r * 1.26;
    sq(k, e, z[0], z[0] + r * 0.5, "b");
    let top = h - r * 0.42;
    if k.lean > 0 { turned(k, "Shaft", p, 9, z[0], &[[r * 1.18, r * 0.5], [r, r * 0.95], [r * 0.87, top - r * 1.2], [r * 1.22, top]]) }
    else { turned(k, "Shaft", p, 12, z[0], &[[r * 1.20, r * 0.5], [r, r * 0.85], [r * 0.86, top - r * 1.45], [r * 1.0, top - r * 1.30], [r * 0.90, top - r * 1.15], [r * 1.22, top]]) }
    sq(k, e, z[0] + top, z[1], "t");
}
/// The square temple: steps of stone, columns between strong corners round a dark core, an entablature; then a low stepped
/// roof and the lantern on it. `h`: from the roof to the tip of the dome.
fn temple(k: &mut Kit, q: [f64; 4], z: f64, h: f64) {
    let c = [(q[0] + q[2]) / 2.0, (q[1] + q[3]) / 2.0];
    let half = (q[2] - q[0]).min(q[3] - q[1]) / 2.0;
    let s = (half * 0.80).min(h * 0.40).max(half * 0.62);
    // the block it stands on, as high as the balustrade
    let z = solid(k, square(c, s + (half - s) * 0.42), z, h * 0.085);
    let z = solid(k, square(c, s + 0.030 * h), z, h * 0.026);
    let (z0, z1) = (z, z + h * 0.385);
    let r = cl((z1 - z0) * 0.070, 0.16, 0.78);
    let ring = block(square(c, s), 0.0);
    let ss = sides(&ring);
    // the core, with a tall opening between every two columns
    let core = s - (s * 0.17).max(r * 2.5);
    let cs = sides(&block(square(c, core), 0.0));
    let pier = (r * 2.05).min(s * 0.31);
    let room = 2.0 * s - 2.0 * pier;
    let n = (room / (r * 4.0)).round().max(2.0) as usize;
    let bay = room / n as f64;
    for (f, g) in ss.iter().zip(&cs) {
        k.quad(g, "Core", g.span(0.0), [z0, z1], 0.0);
        for j in 0..n { let m = g.l / 2.0 + (j as f64 + 0.5 - n as f64 / 2.0) * bay; let w = bay * 0.27; if m - w > 0.1 && m + w < g.l - 0.1 { k.pane(g, "Glass", [m - w, m + w], [z0 + (z1 - z0) * 0.08, z1 - (z1 - z0) * 0.14], 0.03, 0.0); if k.m.near() { for e in [m - w, m + w] { k.quad(g, "Bronze", [e - 0.07, e + 0.07], [z0, z1 - (z1 - z0) * 0.12], 0.05) } let y = z0 + (z1 - z0) * 0.62; k.quad(g, "Bronze", [m - w, m + w], [y, y + 0.16], 0.05) } } }
        for j in 1..n { column(k, f.p(pier + bay * j as f64, -r * 1.3), r, [z0, z1]) }
        // (from below one sees the underside of what lies on the columns)
        if k.m.mid() { k.strip(f, "Stone", None, core - s, 0.0, z1, false) }
    }
    for (x, y) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] { let (a, b) = (c[0] + x * (s - pier / 2.0), c[1] + y * (s - pier / 2.0)); let e = pier / 2.0; k.m.bx("Stone", a - e, b - e, z0, a + e, b + e, z1, "tb") }
    // the entablature
    let e = h * 0.072;
    let y = k.ledge(&ss, "Stone", z1, 0.0, &[[e * 0.42, 0.0], [e * 0.10, 0.05]]);
    if k.m.l == 2 { for f in &ss { k.quad(f, "Stone", f.span(0.0), [z1, y], 0.0) } }
    let y = cornice(k, &ss, y, e * 0.62, e * 0.60, 0.0);
    // blocks on its corners, and the stepped roof
    let b = s * 0.12;
    k.m.poly("Stone", &ring.iter().map(|p| at(*p, y)).collect::<Vec<_>>());
    for (x, w) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] { let p = [c[0] + x * (s - b * 1.1), c[1] + w * (s - b * 1.1)]; urn(k, p, y, s * 0.24) }
    let lamp = (s * 0.46).min(h * 0.135);
    let mut y = y;
    let (from, steps) = (s * 0.86, 4);
    for i in 0..steps { let e = from + (lamp * 1.24 - from) * i as f64 / (steps - 1) as f64; y = solid(k, square(c, e), y, h * 0.025) }
    lantern(k, c, y, lamp, h * 0.30);
}
/// A square step of stone with a small lip. Returns its top.
fn solid(k: &mut Kit, q: [f64; 4], z: f64, h: f64) -> f64 {
    let ss = sides(&block(q, 0.0));
    let lip = if k.m.near() { (h * 0.22).min(0.16) } else { 0.0 };
    for s in &ss {
        k.quad(s, "Stone", s.span(0.0), [z, z + h - lip], 0.0);
        if lip > 0.0 { k.strip(s, "Stone", None, 0.0, lip * 0.6, z + h - lip, false); k.quad(s, "Stone", s.span(lip * 0.6), [z + h - lip, z + h], lip * 0.6) }
    }
    k.m.poly("Stone", &block(grow(q, lip * 0.6), 0.0).iter().map(|p| at(*p, z + h)).collect::<Vec<_>>());
    z + h
}
/// The eight-sided lantern: a stone foot, glass between bronze posts, a cornice and a small ribbed dome.
fn lantern(k: &mut Kit, c: V2, z: f64, r: f64, h: f64) {
    let ring = |r: f64| ngon(c[0], c[1], r, 8, 0.5);
    let (a, b) = (z + h * 0.10, z + h * 0.56);
    k.m.prism("Stone", &ring(r * 1.10), z, a, Some("Stone"), None);
    k.m.prism("Lamp", &ring(r * 0.86), a, b, None, None);
    let fs = sides(&ring(r * 0.90));
    let t = (r * 0.13).max(0.07);
    for s in &fs {
        // posts at the corners, a bar up each pane and two across
        for u in [[s.u0(0.05), t], [s.l - t, s.u1(0.05)]] { if k.m.mid() { k.bx(s, "Bronze", u, [-0.10, 0.05], [a, b], "tbk") } else if t > 0.12 { k.quad(s, "Bronze", u, [a, b], 0.02) } }
        for v in [0.22, 0.80] { let y = a + (b - a) * v; let e = (r * 0.05).max(0.04); if k.m.mid() { k.quad(s, "Bronze", [0.0, s.l], [y - e, y + e], 0.0) } }
        if k.m.near() { let m = s.l / 2.0; k.quad(s, "Bronze", [m - 0.05, m + 0.05], [a, b], -0.01) }
    }
    let o = sides(&ring(r));
    let y = k.ledge(&o, "Bronze", b, 0.0, &[[h * 0.035, 0.0], [h * 0.025, r * 0.12]]);
    for s in &o { k.strip(s, "Bronze", None, -r * 0.3, 0.0, b, false) }
    dome(k, "Dome", c, r * 1.02, y, h * 0.27, 8);
    // a small ball on it
    let y = y + h * 0.265;
    turned(k, "Bronze", c, k.m.pick(8, 6, 4), y, &[[r * 0.20, 0.0], [r * 0.10, h * 0.035], [r * 0.15, h * 0.065], [r * 0.05, h * 0.10], [0.0, h * 0.13]]);
}
/// A dome with ribs on its corners, `r` wide and `h` high.
fn dome(k: &mut Kit, mat: &str, c: V2, r: f64, z: f64, h: f64, n: usize) {
    let m = k.m.pick(7, 4, 3);
    let prof: Vec<V2> = (0..=m).map(|i| { let a = std::f64::consts::FRAC_PI_2 * i as f64 / m as f64; [r * a.cos(), h * a.sin()] }).collect();
    turned(k, mat, c, n, z, &prof);
    if k.m.near() && n <= 12 && r > 0.8 { for w in prof.windows(2) { let (a, b) = (ngon(c[0], c[1], w[0][0].max(0.03), n, 0.5), ngon(c[0], c[1], w[1][0].max(0.03), n, 0.5)); for i in 0..n { k.beam(at(a[i], z + w[0][1]), at(b[i], z + w[1][1]), (r * 0.055).max(0.07), mat) } } }
}
/// The round top: a colonnade on a square block, a second smaller one, a dome with a small lantern.
fn drums(k: &mut Kit, q: [f64; 4], z: f64, h: f64) {
    let c = [(q[0] + q[2]) / 2.0, (q[1] + q[3]) / 2.0];
    let half = (q[2] - q[0]).min(q[3] - q[1]) / 2.0;
    let s = (half * 0.74).min(h * 0.33).max(half * 0.60);
    let z = solid(k, square(c, s + (half - s) * 0.45), z, h * 0.075);
    let i = s * 0.86 + (half - s) * 0.20;
    for p in [[-i, -i], [i, -i], [i, i], [-i, i]] { urn(k, [c[0] + p[0], c[1] + p[1]], z, s * 0.24) }
    let z = drum(k, c, s, z, h * 0.375, 16);
    let z = stair(k, c, s * 0.80, z, h * 0.026);
    let z = drum(k, c, s * 0.64, z, h * 0.245, 10);
    let r = s * 0.56;
    let z = stair(k, c, r, z, h * 0.022);
    dome(k, "Dome", c, r * 0.95, z, h * 0.145, k.m.pick(20, 12, 8));
    lantern(k, c, z + h * 0.137, r * 0.26, h * 0.115);
}
fn stair(k: &mut Kit, c: V2, r: f64, z: f64, h: f64) -> f64 { let n = k.m.pick(28, 16, 8); k.m.prism("Round", &ngon(c[0], c[1], r, n, 0.5), z, z + h, None, None); k.m.poly("Stone", &ngon(c[0], c[1], r, n, 0.5).iter().map(|p| at(*p, z + h)).collect::<Vec<_>>()); z + h }
/// A round tier: a step, `n` columns round a dark core with tall openings, and an entablature. Returns its top.
fn drum(k: &mut Kit, c: V2, s: f64, z: f64, h: f64, n: usize) -> f64 {
    let z0 = stair(k, c, s * 1.03, z, h * 0.06);
    let z1 = z + h * 0.80;
    let r = cl((z1 - z0) * 0.062, 0.11, 0.60).min(s * std::f64::consts::PI / n as f64 / 2.5);
    let core = s * 0.74;
    let cs = sides(&ngon(c[0], c[1], core / (std::f64::consts::PI / n as f64).cos(), n, 0.0));
    for g in &cs {
        k.quad(g, "Core", g.span(0.0), [z0, z1], 0.0);
        let (m, w) = (g.l / 2.0, g.l * 0.30);
        k.pane(g, "Glass", [m - w, m + w], [z0 + (z1 - z0) * 0.08, z1 - (z1 - z0) * 0.16], 0.03, 0.0);
        if k.m.near() { for e in [m - w, m + w] { k.quad(g, "Bronze", [e - 0.06, e + 0.06], [z0, z1 - (z1 - z0) * 0.14], 0.05) } }
    }
    // (a column in front of every corner of the core)
    for p in ngon(c[0], c[1], s - r * 1.3, n, 0.0) { column(k, p, r, [z0, z1]) }
    let ring = ngon(c[0], c[1], s, k.m.pick(28, 16, 8), 0.5);
    let ss = sides(&ring);
    if k.m.mid() { for f in &ss { k.strip(f, "Stone", None, core - s, 0.0, z1, false) } }
    let e = z + h - z1;
    for f in &ss { k.quad(f, "Round", f.span(0.0), [z1, z1 + e * 0.5], 0.0) }
    let y = z1 + e * 0.5;
    for (a, b, w) in [(0.0, 0.20, 0.14), (0.20, 0.50, 0.40)] {
        if k.m.l == 2 && b < 0.2 { continue }
        let w = w * e;
        for f in &ss { let a = if k.m.l == 2 { 0.0 } else { a }; k.quad(f, "Round", f.span(w), [y + e * a, y + e * b], w); k.strip(f, "Stone", None, 0.0, w, y + e * b, true); if k.m.mid() { k.strip(f, "Stone", None, 0.0, w, y + e * a, false) } }
    }
    k.m.poly("Stone", &ring.iter().map(|p| at(*p, z + h)).collect::<Vec<_>>());
    z + h
}
/// The third top: a balustrade round the roof, an attic of stone, and the eight-sided cupola: a drum with an arch in every
/// side, a cornice, a dome and a small lantern. `wide`: it stands on the shaft itself.
fn cupola(k: &mut Kit, q: [f64; 4], z: f64, h: f64, slim: f64, wide: bool) {
    let ss = sides(&block(q, 0.0));
    let m = middle(q, 1.25);
    let half = (m[2] - m[0]).min(m[3] - m[1]) / 2.0;
    let on = grow(m, -half * if wide { 0.30 } else { 0.17 });
    let g = cl(slim / 26.0, 0.55, 1.15);
    let y = cornice(k, &ss, z - 0.10, 1.05 * g, 0.95 * g, 0.55);
    k.m.poly("Roof", &block(q, 0.0).iter().map(|p| at(*p, z)).collect::<Vec<_>>());
    for s in &ss { let a = s.span(-0.55); k.m.quad("Wall", s.at(a[1], -0.55, z), s.at(a[0], -0.55, z), s.at(a[0], -0.55, y), s.at(a[1], -0.55, y)) }
    balustrade(k, &ss, y, 1.05 * cl(g, 0.75, 1.0));
    let u = cl(slim * 0.055, 0.7, 1.6);
    let i = u * 0.36;
    for p in [[q[0] + i, q[1] + i], [q[2] - i, q[1] + i], [q[2] - i, q[3] - i], [q[0] + i, q[3] - i]] { urn(k, p, y, u) }
    let i = 0.75;
    let mut free = vec![[q[0] + i, q[1] + i, on[0] - 0.4, q[3] - i], [on[2] + 0.4, q[1] + i, q[2] - i, q[3] - i], [q[0] + i, on[3] + 0.4, q[2] - i, q[3] - i]];
    free.sort_by(|a, b| ((b[2] - b[0]) * (b[3] - b[1])).total_cmp(&((a[2] - a[0]) * (a[3] - a[1]))));
    for t in free { if t[2] - t[0] > 3.0 && t[3] - t[1] > 3.0 { k.info.trays.push(Tray { x0: t[0], y0: t[1], x1: t[2], y1: t[3], z: z + 0.02 }) } }
    // the attic: a low block with windows, stepping in
    let c = [(q[0] + q[2]) / 2.0, (q[1] + q[3]) / 2.0];
    let a = sides(&block(on, 0.0));
    let ha = h * 0.18;
    for s in &a {
        k.quad(s, "Wall", s.span(0.0), [z, z + ha], 0.0);
        if k.m.mid() { let n = (s.l / 3.0).round().max(1.0) as usize; let b = s.l / n as f64; for j in 0..n { let m = b * (j as f64 + 0.5); let w = (b * 0.26).min(0.8); k.pane(s, "Glass", [m - w, m + w], [z + ha * 0.42, z + ha * 0.84], 0.03, 0.0); if k.m.near() { for e in [m - w, m + w] { k.quad(s, "Stone", [e - 0.09, e + 0.09], [z + ha * 0.38, z + ha * 0.88], 0.06) } } } }
    }
    let y = cornice(k, &a, z + ha, 0.055 * h, 0.05 * h, 0.0);
    // steps of stone up to the foot of the cupola
    let r = (half * if wide { 0.42 } else { 0.50 }).min(h * 0.29);
    let foot = r * 1.20;
    let from = [on[2] - on[0], on[3] - on[1]].map(|v| v / 2.0 - h * 0.012);
    let rise = ((from[0].min(from[1]) - foot).max(0.1) * 0.62).min(h * 0.155);
    let steps = 4;
    let mut y = y;
    for i in 0..steps { let t = i as f64 / (steps - 1) as f64; let e = [0, 1].map(|j| from[j] + (foot - from[j]) * t); y = solid(k, [c[0] - e[0], c[1] - e[1], c[0] + e[0], c[1] + e[1]], y - if i == 0 { 0.02 } else { 0.0 }, rise / steps as f64) }
    // the drum
    let ring = |r: f64| ngon(c[0], c[1], r, 8, 0.5);
    let (z0, z1) = (y, y + h * 0.31);
    let fs = sides(&ring(r));
    for s in &fs {
        let w = s.l * 0.27;
        let m = s.l / 2.0;
        let hole = Hole { u: [m - w, m + w], z: [z0 + (z1 - z0) * 0.12, z1 - (z1 - z0) * 0.10], arch: w };
        let win = Win { panes: if k.m.near() { Panes::Steel(2, 4) } else { Panes::One }, frame: "Bronze", deep: 0.30f64.min(r * 0.09), bar: if k.m.near() { (r * 0.024).clamp(0.05, 0.1) } else { 0.0 }, over: Over::Ring("Stone", (r * 0.06).max(0.1)), glass: "Glass", ..WIN };
        if k.m.mid() { k.panel(s, "Wall", s.span(0.0), [z0, z1], 0.0, &[hole]); k.win(s, &hole, 0.0, "Wall", &win) }
        else { k.quad(s, "Wall", s.span(0.0), [z0, z1], 0.0); k.pane(s, "Glass", hole.u, [hole.z[0], hole.z[1] - w * 0.4], 0.04, 0.0) }
        // a flat pier at each corner
        let t = s.l * 0.13;
        if k.m.mid() { for u in [[s.u0(0.12), t], [s.l - t, s.u1(0.12)]] { k.bx(s, "Stone", u, [0.0, 0.12], [z0, z1], "tbk") } }
    }
    let y = cornice(k, &fs, z1, h * 0.05, h * 0.034, r * 0.4);
    let y = { k.m.prism("Stone", &ring(r * 0.95), y, y + h * 0.035, Some("Stone"), None); y + h * 0.035 };
    dome(k, "Dome", c, r * 0.92, y, h * 0.23, 8);
    lantern(k, c, y + h * 0.217, r * 0.25, h * 0.16);
}

// ------------------------------------------------------------------------------------------------------------ the street
/// The base of cut stone with tall round arches. 1: a lobby behind arches two floors high; 2: shops in them; 3: great arches
/// through all its floors, a hall behind them.
fn foot(k: &mut Kit, q: [f64; 4], ground: u8, base: i32) -> f64 {
    let ss = sides(&block(grow(q, BASE), 0.0));
    let all = ground == 3 && base > 2;
    let hall = if all { base } else { 2 };
    let two = k.z(hall) - 0.30;
    for s in &ss { arches(k, s, two, ground, hall) }
    let mut z = two;
    if hall < base {
        z = k.ledge(&ss, "Stone", two, 0.0, &[[0.16, 0.10], [0.18, 0.20]]);
        let top = k.z(base) - 0.30;
        for s in &ss {
            // (two over every arch)
            let cols: Vec<V2> = if s.street() { let a = bays(s, false); split(&a.iter().map(|a| [a[0] - a[1] * 0.92, a[0] + a[1] * 0.92]).collect::<Vec<_>>(), 2, 0.55) } else { openings(s).iter().map(|c| c.0).collect() };
            k.windows(s, &Grid { mat: "Base", u: s.span(0.0), z: [z, top], cols: &cols, rows: &k.rows(hall, base, 0.80, 2.75), win: &Win { panes: Panes::Leaves(if s.street() { 1 } else { 2 }), frame: "Bronze", deep: 0.30, bar: 0.08, ..WIN }, ..GRID });
        }
        z = top;
    }
    cornice(k, &ss, z, 0.70, 0.62, BASE + 0.1)
}
/// The arches of a front: the middle of each and half its width.
fn bays(s: &Side, grand: bool) -> Vec<V2> {
    let edge = end_low(s.l) + 0.15;
    let l = s.l - 2.0 * edge;
    let n = (l / if grand { 5.6 } else { 4.5 }).round().max(1.0) as usize;
    let b = l / n as f64;
    let half = (b / 2.0 - if grand { 0.75 } else { 0.62 }).clamp(0.55, if grand { 2.2 } else { 1.65 });
    (0..n).map(|i| [edge + b * (i as f64 + 0.5), half]).collect()
}
fn arches(k: &mut Kit, s: &Side, top: f64, ground: u8, hall: i32) {
    let u = s.span(0.0);
    let grand = hall > 2 || ground == 3;
    let a = bays(s, grand);
    let (n, half) = (a.len(), a[0][1]);
    let mid = |i: usize| a[i][0];
    let head = top - if grand { 0.85 } else { 0.62 };
    let deep = 0.62;
    let win = Win { panes: Panes::Leaves(if half > 1.0 { 3 } else { 2 }), frame: "Bronze", bar: 0.10, over: Over::Ring("Stone", 0.34), ..WIN };
    if !s.street() {
        let cols: Vec<V2> = openings(s).iter().map(|c| c.0).collect();
        let rows = [vec![[1.3, 4.2]], k.rows(1, hall, 0.80, 2.75)].concat();
        k.windows(s, &Grid { mat: "Base", u, z: [0.0, top], cols: &cols, rows: &rows, win: &Win { panes: Panes::Leaves(2), frame: "Bronze", deep: 0.26, ..WIN }, ..GRID });
        return;
    }
    let door = if s.main() { n / 2 } else { usize::MAX };
    let shops = ground == 2;
    let y = GH - 0.55;
    let holes: Vec<Hole> = (0..n).map(|i| Hole { u: [mid(i) - half, mid(i) + half], z: [if shops || i == door { 0.0 } else { 0.85 }, head], arch: half }).collect();
    // the glass between bronze: a tall one over the door or the shops, and the light in the arch
    let mut rows = vec![[if shops { y } else { 0.40 }, y - 0.15]];
    for f in 1..hall { let z = k.z(f); rows.push([z + 0.25, if f + 1 == hall { head } else { z + FL - 0.10 }]) }
    let r = &rows[if shops { 1 } else { 0 }..];
    k.tall(s, &Tall { mat: "Base", back: "Bronze", u, z: [0.0, top], w: 0.0, deep, low: if shops { y } else { 0.0 }, win: &win }, &holes, r);
    if shops && !k.m.mid() { for h in &holes { k.quad(s, "Shop", h.u, [0.0, y - 0.9], 0.02) } }
    for (i, h) in holes.iter().enumerate() {
        if i == door {
            if shops { k.cheeks(s, "Base", h.u, [-deep, 0.0], [0.0, y]); k.quad(s, "Bronze", h.u, [0.0, y], -deep) }
            k.doorway(s, h.mid(), 1.40f64.min(half - 0.06), -deep, 3.9, 0.30, "Bronze");
            if k.m.near() && half > 0.8 { k.lamps(s, &[h.u[0] - 0.40, h.u[1] + 0.40], 0.08, 2.5) }
            if grand && half > 1.2 { k.marquee(s, [h.u[0] + 0.05, h.u[1] - 0.05], 0.0, 4.15, 1.35, 0.36, "Bronze") }
        } else if shops { k.shop(s, &hole(h.u, 0.0, y), 0.0, "Base", &Shop { frame: "Bronze", foot: "Plinth", board: "Board", awning: "Awning", deep, ..SHOP }, Some(if i % 2 == 0 { 0.2 } else { 0.8 })) }
    }
    // the joints of the stone: courses that stand out a little, up to where the arches spring; the lowest is the plinth
    let spring = head - half;
    let mut x = s.u0(0.10);
    let last = s.u1(0.10);
    for g in holes.iter().filter(|h| h.z[0] < 0.1).map(|h| h.u).chain([[last; 2]]) { if k.m.mid() { k.bx(s, "Plinth", [x, g[0]], [0.0, 0.10], [0.0, 0.85], "kb") } else { k.quad(s, "Plinth", [x.max(s.u0(0.03)), g[0].min(s.u1(0.03))], [0.0, 0.85], 0.03) } x = g[1] }
    let mut x = f64::MIN;
    for h in holes.iter().map(|h| h.u).chain([[f64::MAX; 2]]) {
        let at = |o: f64| [if x == f64::MIN { s.u0(o) } else { x }, if h[0] == f64::MAX { s.u1(o) } else { h[0] }];
        if k.m.near() {
            let c = ((spring - 0.95) / 0.72).floor() as i32;
            let one = (spring - 0.95) / c as f64;
            for i in 0..c { let y = 0.95 + one * i as f64; k.bx(s, "Base", at(0.08), [0.0, 0.08], [y, y + one - 0.12], "k") }
        }
        x = h[1];
    }
}
