//! CORNER BANK, after the Greenwich Savings Bank on Broadway, 1924: a stone temple block. Giant columns on the streets, square
//! piers behind, tall bronze windows between them, a heavy entablature and a parapet. A tall one stands on a floor of its own.
//! Shapes: columns along the streets; a pediment over the main front; a cut corner with the door in it and a low dome.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot, Tray};

const GH: f64 = 5.4;
const FL: f64 = 3.7;

/// What every front of one bank shares: the order's radius, how far it stands out, its feet and heads, its floors.
struct Order { r: f64, out: f64, z0: f64, z1: f64, first: i32, n: i32, ground: u8, shape: u8, step: bool }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    k.foot(1);
    let (n, slim) = (lot.floors as i32, lot.w.min(lot.d));
    let first = (n >= 5) as i32;
    let roof = k.z(n);
    let (z0, z1) = (if first > 0 { GH + 0.45 } else { 0.0 }, roof - 0.75);
    let r = cl((z1 - z0) * 0.052, 0.30, 0.78).min(slim * 0.042).max(0.26);
    let out = 1.75 * r + 0.32;
    let o = Order { r, out, z0, z1, first, n, ground: lot.ground, shape: lot.shape as u8, step: lot.step() };
    let (hw, hd) = (lot.w / 2.0 - 0.35 - out, lot.d / 2.0 - 0.35 - out);
    let cut = if lot.shape == 3 { cl(slim * 0.30, 3.2, 8.0) } else { 0.0 };
    let ring = block([-hw, -hd, hw, hd], (cut - out * (2.0 - 2f64.sqrt())).max(0.0));
    let ss = sides(&ring);
    let at_w = |w: f64| -> Vec<V2> { ss.iter().map(|s| s.p(s.u0(w), w)).collect() };
    // a tall one's street level: rusticated stone, as deep as the columns over it
    if first > 0 {
        let shop = Shop { awning: "Awning", ..SHOP };
        let bronze = Win { panes: Panes::Leaves(3), frame: "Bronze", bar: 0.08, deep: 0.30, ..WIN };
        let door = Entry { wide: 2.8, head: 1.1, frame: "Bronze", stone: "Stone", cover: Cover::None, lamps: true, ..ENTRY };
        let g = match lot.ground {
            1 => Street { bay: 0.0, entry: door, win: &bronze, win_wide: 1.9, back: 3.9, head: 1.0, end: 1.2, ..STREET },
            2 => Street { bay: 4.8, pier: 1.1, end: 1.1, shop: &shop, entry: door, win: &bronze, ..STREET },
            _ => Street { bay: 4.4, pier: 1.3, end: 1.2, arch: 0.5, head: 0.75, entry: door, win: &bronze, ..STREET },
        };
        let foot = sides(&at_w(out));
        k.street(&foot, &g, GH, 0.0);
        k.steps(&foot, "Stone", GH, 0.0, &[[0.20, 0.10], [0.25, 0.26]]);
        for s in &ss { k.strip(s, "Stone", None, 0.0, out, z0, true) }
    }
    for s in &ss { front(&mut k, s, &o) }
    // the entablature lies on the columns all the way round
    let f = cl((z1 - z0) / 8.0, 0.75, 1.3);
    for s in &ss { k.strip(s, "Stone", None, 0.0, out, z1, false) }
    let low = k.steps(&ss, "Stone", z1, out, &[[0.36 * f, 0.0], [0.10 * f, 0.08], [0.44 * f, 0.0], [0.24 * f, 0.10]]);
    if !k.m.mid() { for s in &ss { k.quad(s, "Stone", s.span(out), [z1, low], out) } }
    if k.m.mid() {
        let step = k.m.pick(0.42, 1.1, 1.0) * f;
        for s in &ss { if s.street() { let a = s.span(out); let c = ((a[1] - a[0]) / step).round() as usize; let at: Vec<f64> = (0..c).map(|i| a[0] + (i as f64 + 0.5) * (a[1] - a[0]) / c as f64).collect(); k.row(s, "Stone", &at, out + 0.08, low - 0.20 * f, [step * 0.5, 0.20 * f, 0.22]) } }
    }
    let top = k.steps(&ss, "Stone", low, out, &[[0.14 * f, 0.42], [0.20 * f, 0.62], [0.10 * f, 0.70]]);
    // the parapet over it, a little back; the roof lies inside
    let (back, ring) = (out - 0.30, at_w(out - 0.30));
    for s in &ss { k.strip(s, "Stone", None, back - 0.05, out, top, true) }
    let high = if lot.shape == 2 { 0.50 } else { cl((z1 - z0) * 0.09 + 0.55, 0.95, 1.7) };
    let wall = top - roof + high;
    k.area(&at_w(out * 0.5), n);
    let [x0, y0, x1, y1] = [-lot.w / 2.0 + 0.95, -lot.d / 2.0 + 0.95, lot.w / 2.0 - 0.95, lot.d / 2.0 - 0.95];
    match lot.shape {
        2 => {
            k.roof(&ring, roof, wall, "Wall", "Stone", "Roof", true);
            let deep = pediment(&mut k, &ss[0], out, top, roof, lot.d);
            if y1 - (y0 + deep) > 2.5 { k.info.trays.push(Tray { x0, y0: y0 + deep, x1, y1, z: roof + 0.02 }) }
        }
        3 => {
            k.roof(&ring, roof, wall, "Wall", "Stone", "Roof", true);
            // the clock over the corner door
            if let Some(s) = ss.iter().find(|s| s.cut()) {
                let (c, h) = (s.l / 2.0, high + cl(s.l * 0.22, 0.9, 1.9));
                let half = cl(s.l * 0.22, 0.9, 1.9);
                k.bx(s, "Stone", [c - half, c + half], [back - 0.75, back + 0.10], [top, top + h], "b");
                k.bx(s, "Stone", [c - half - 0.16, c + half + 0.16], [back - 0.90, back + 0.26], [top + h, top + h + 0.24], "");
                disc(&mut k, s, c, back + 0.13, top + h * 0.52, h * 0.34, "Bronze");
                disc(&mut k, s, c, back + 0.16, top + h * 0.52, h * 0.28, "Dial");
            }
            // the dome behind it
            let rad = cl(slim * 0.24, 2.0, 7.0);
            let q = ((cut + 2f64.sqrt() * (rad + out + 1.3)) / 2.0).max(rad + out + 1.3);
            let c = [lot.w / 2.0 - q, -lot.d / 2.0 + q];
            dome(&mut k, c, rad, roof, top + high * 0.7 + 0.4);
            let e = rad + 0.5;
            let rest = if lot.d >= lot.w { [x0, c[1] + e, x1, y1] } else { [x0, y0, c[0] - e, y1] };
            if rest[2] - rest[0] > 2.0 && rest[3] - rest[1] > 2.0 { k.info.trays.push(Tray { x0: rest[0], y0: rest[1], x1: rest[2], y1: rest[3], z: roof + 0.02 }) }
        }
        _ => k.roof(&ring, roof, wall, "Wall", "Stone", "Roof", false),
    }
    k.info
}
/// One side: its wall with a tall window in every bay, solid piers at its corners, and the order in front of it.
fn front(k: &mut Kit, s: &Side, o: &Order) {
    let shops = o.ground == 2 && o.first == 0 && s.street();
    let door = o.first == 0 && if o.shape == 3 { s.cut() } else { s.main() };
    let end = if s.cut() { cl(s.l * 0.10, 0.25, 0.8) } else { cl(s.l * 0.07, 0.7, 1.7).max(o.r * 1.4) };
    let room = s.l - 2.0 * end;
    // (a narrow street front still has two columns and a door between them)
    let want = cl((o.z1 - o.z0) * 0.44, 3.2, 5.2).max(4.4 * o.r + 1.3).min(if s.street() { (room / 3.0).max(2.5) } else { 9.0 });
    let mut n = (room / want + 0.01).round().max(1.0) as usize;
    if s.cut() { n = 1 }
    // (a door in the middle wants a bay there)
    if s.main() && o.shape != 3 && n % 2 == 0 { n = if room / (n + 1) as f64 > want * 0.82 { n + 1 } else { n - 1 } }
    let bay = room / n as f64;
    let wide = cl(bay - 2.0 * o.r - 0.7, 0.9, if shops { 4.6 } else { 3.5 }).min((bay - 0.3).max(0.6));
    let mid = |i: usize| end + bay * (i as f64 + 0.5);
    let cols: Vec<V2> = (0..n).map(|i| [mid(i) - wide / 2.0, mid(i) + wide / 2.0]).collect();
    let pod = if o.first > 0 || shops { 0.0 } else { 0.85 };
    // the floors' windows: bronze from the foot of the wall to under the entablature
    let win = Win { panes: Panes::Steel(3, 2), frame: "Bronze", bar: 0.09, deep: 0.28, ..WIN };
    let top = |f: i32| if f + 1 >= o.n { o.z1 - 0.40 } else { k.z(f + 1) - 0.50 };
    let mut rows: Vec<V2> = (o.first..o.n).map(|f| [if f == 0 { pod + 0.45 } else if f == o.first { k.z(f) + 0.95 } else { k.z(f) + 0.30 }, top(f)]).collect();
    // tall arches: the first two floors are one hall
    let arched = o.ground == 3 && o.first == 0 && s.street();
    let span = s.span(0.0);
    let mut from = o.z0;
    if arched || shops || door {
        let hall = if arched && o.n >= 2 { 2 } else { 1 };
        let up = if hall as i32 == o.n { o.z1 } else { k.z(hall as i32) };
        let holes: Vec<(Hole, u8)> = cols.iter().enumerate().flat_map(|(i, c)| {
            if door && i == n / 2 {
                let w = wide.min(3.0) / 2.0;
                let (u, head) = ([mid(i) - w, mid(i) + w], (up - 0.5).min(4.1));
                // (where the hall is two floors high there is a window over the door)
                let over = up - 0.45 - (head + 1.15);
                return if over > 1.6 { vec![(hole(u, 0.0, head), 2), (Hole { u, z: [head + 1.15, up - 0.45], arch: w.min(over * 0.6) }, 3)] } else { vec![(hole(u, 0.0, head), 2)] };
            }
            if shops { return vec![(hole(*c, 0.0, up - 0.45), 1)] }
            if arched { return vec![(Hole { u: *c, z: [pod + 0.45, up - 0.45], arch: wide / 2.0 }, 3)] }
            vec![(hole(*c, rows[0][0], rows[0][1]), 0)]
        }).collect();
        let only: Vec<Hole> = holes.iter().map(|h| h.0).collect();
        k.panel(s, "Wall", span, [0.0, up], 0.0, &only);
        let shop = Shop { frame: "Bronze", awning: "Awning", ..SHOP };
        for (i, (h, kind)) in holes.iter().enumerate() {
            match kind {
                1 => k.shop(s, h, 0.0, "Wall", &shop, Some(if i % 2 == 0 { 0.2 } else { 0.8 })),
                2 => k.entrance(s, h, 0.0, "Wall", &Entry { wide, frame: "Bronze", stone: "Stone", lamps: true, ..ENTRY }),
                3 => k.win(s, h, 0.0, "Wall", &Win { panes: Panes::Steel(4, 5), over: Over::Ring("Stone", 0.34), ..win }),
                _ => k.win(s, h, 0.0, "Wall", &win),
            }
        }
        from = up;
        rows.drain(..(hall as i32 - o.first) as usize);
    }
    if !rows.is_empty() { k.grid(s, &Grid { mat: "Wall", u: span, z: [from, o.z1], w: 0.0, cols: &cols, rows: &rows, win: &win, apron: "Bronze", ..GRID }) }
    // the foot under the columns, open where the door is
    if pod > 0.0 {
        let w = o.out + 0.10;
        let gap = if door { let h = wide.min(3.0) / 2.0 + 0.72; Some([mid(n / 2) - h, mid(n / 2) + h]) } else { None };
        let a = s.span(w);
        for u in match gap { Some(g) => vec![[a[0], g[0]], [g[1], a[1]]], None => vec![a] } { if u[1] - u[0] > 0.05 { k.bx(s, "Base", u, [0.0, w], [0.0, pod], "kb") } }
    }
    // the corners, solid from the foot up
    let foot = o.z0 + pod;
    let e = s.span(o.out);
    if !s.cut() { for (u, skip) in [([e[0], end], "kbtl"), ([s.l - end, e[1]], "kbtr")] { k.bx(s, "Wall", u, [0.0, o.out], [foot, o.z1], skip) } }
    else { for u in [[e[0], end], [s.l - end, e[1]]] { k.bx(s, "Wall", u, [0.0, o.out], [foot, o.z1], "kbt") } }
    // and the order between the bays
    for i in 1..n { let u = end + bay * i as f64; if s.street() { column(k, s, u, o, foot) } else { k.pier(s, "Stone", [u - o.r * 0.9, u + o.r * 0.9], [0.0, o.out - 0.06], [foot, o.z1], false) } }
}
/// A giant column: its plinth, its shaft and a capital that spreads.
fn column(k: &mut Kit, s: &Side, u: f64, o: &Order, z: f64) {
    let (r, w) = (o.r, o.out - o.r * 1.18);
    if k.m.l == 2 { k.pier(s, "Stone", [u - r * 0.92, u + r * 0.92], [0.0, w + r * 0.8], [z, o.z1], false); return }
    let p = s.p(u, w);
    // (a player's own steps have an order each, and slim columns)
    let n = k.m.pick(if k.lean > 1 || o.step { 10 } else { 14 }, if o.step { 6 } else { 8 }, 6);
    let (base, cap) = (if z < 0.1 { 0.9 } else { r * 0.55 }, r * 1.9);
    let sq = |a: f64| ([u - a, u + a], [w - a, w + a]);
    let (a, b) = sq(r * 1.16);
    k.bx(s, "Stone", a, b, [z, z + base], "b");
    let turned = |k: &mut Kit, q: f64, z0: f64, z1: f64, top: bool| k.m.prism("Shaft", &ngon(p[0], p[1], q, n, 0.5), z0, z1, if top { Some("Shaft") } else { None }, None);
    let (lo, hi) = (z + base, o.z1 - cap);
    if k.m.near() { turned(k, r * 1.10, lo, lo + r * 0.32, true) }
    turned(k, r, lo, hi, false);
    // the capital: two rings of leaves and the slab on them
    if k.m.near() {
        let rings: &[(f64, f64)] = if o.step { &[(1.05, 0.0), (1.18, 0.62), (0.0, 1.50)] } else { &[(1.10, 0.0), (1.03, 0.10), (1.16, 0.55), (1.06, 0.62), (1.20, 1.10), (0.0, 1.50)] };
        for v in rings.windows(2) { k.m.prism("Shaft", &ngon(p[0], p[1], r * v[0].0, n, 0.5), hi + r * v[0].1, hi + r * v[1].1, None, Some("Shaft")) }
    } else { k.m.prism("Shaft", &ngon(p[0], p[1], r * 1.10, n, 0.5), hi, hi + r * 1.5, None, None) }
    let (a, b) = sq(r * 1.18);
    k.bx(s, "Stone", a, b, [hi + r * 1.5, o.z1], "t");
}
/// The gable over the main front: over all of a narrow one, over the middle of a wide one. Returns how deep it lies on the roof.
fn pediment(k: &mut Kit, s: &Side, out: f64, z: f64, roof: f64, depth: f64) -> f64 {
    let a = s.span(out + 0.62);
    let (c, half) = ((a[0] + a[1]) / 2.0, ((a[1] - a[0]) / 2.0).min(13.0));
    let h = cl(half * 0.27, 1.2, 3.4);
    let deep = cl(depth * 0.30, 2.5, 8.0);
    let t = 0.30;
    // the face with its medallion
    let w = out + 0.04;
    let tri = |w: f64| [s.at(c - half, w, z), s.at(c + half, w, z), s.at(c, w, z + h)];
    k.m.poly("Wall", &tri(w));
    if k.m.mid() { disc(k, s, c, w + 0.08, z + h * 0.40, h * 0.24, "Stone"); disc(k, s, c, w + 0.12, z + h * 0.40, h * 0.17, "Bronze") }
    // its slopes: a moulding along the edge, and the copper roof behind
    let (co, si) = { let l = half.hypot(h); (half / l, h / l) };
    let len = half.hypot(h) + 0.05;
    let from = out - deep;
    for g in [1.0, -1.0] {
        // (g 1: rises to the right)
        let ax = [s.d[0] * co, s.d[1] * co, si * g];
        let az = [-s.d[0] * si * g, -s.d[1] * si * g, co];
        let m = s.at(c - g * half / 2.0, (from + out + 0.68) / 2.0, z + h / 2.0);
        k.m.obox("Dome", m, ax, [-s.o[0], -s.o[1], 0.0], az, len, out + 0.68 - from, 0.10, "b");
        let m = s.at(c - g * half / 2.0, out + 0.36, z + h / 2.0 - t * 0.55);
        k.m.obox("Stone", m, ax, [-s.o[0], -s.o[1], 0.0], az, len, 0.72, t, "t");
    }
    let q = tri(from + 0.05);
    k.m.poly("Wall", &[q[1], q[0], q[2]]);
    // the walls it stands on, down to the roof
    for u in [c - half + 0.02, c + half - 0.32] { k.bx(s, "Wall", [u, u + 0.30], [from + 0.05, out - 0.64], [roof, z + 0.05], "tb") }
    k.bx(s, "Wall", [c - half + 0.32, c + half - 0.32], [from + 0.05, from + 0.35], [roof, z + 0.05], "tblr");
    deep + 0.6
}
/// A flat round plate on a wall.
fn disc(k: &mut Kit, s: &Side, u: f64, w: f64, z: f64, r: f64, mat: &str) {
    let n = k.m.pick(20, 12, 8);
    let p: Vec<V3> = (0..n).map(|i| { let a = 2.0 * std::f64::consts::PI * i as f64 / n as f64; s.at(u + a.cos() * r, w, z + a.sin() * r) }).collect();
    k.m.poly(mat, &p);
}
/// A low dome on a drum: stone up to `z1`, copper over it, a lantern on top.
fn dome(k: &mut Kit, c: V2, r: f64, z0: f64, z1: f64) {
    let (n, m) = (k.m.pick(28, 16, 10), k.m.pick(7, 4, 2));
    if !k.m.soft.iter().any(|x| x == "Copper") { k.m.soft.push("Copper".into()) }
    k.m.prism("Stone", &ngon(c[0], c[1], r, n, 0.5), z0, z1, None, None);
    k.m.prism("Stone", &ngon(c[0], c[1], r + 0.22, n, 0.5), z1, z1 + 0.26, Some("Stone"), Some("Stone"));
    let (q, h, z) = (r * 0.97, r * 0.52, z1 + 0.26);
    let ring = |j: usize| -> (f64, f64) { let a = std::f64::consts::FRAC_PI_2 * j as f64 / m as f64; (q * a.cos(), z + h * a.sin()) };
    for j in 0..m {
        let ((r0, a), (r1, b)) = (ring(j), ring(j + 1));
        let (p, t) = (ngon(c[0], c[1], r0, n, 0.5), ngon(c[0], c[1], r1.max(0.001), n, 0.5));
        for i in 0..n { let l = (i + 1) % n; if j + 1 == m { k.m.poly("Copper", &[at(p[i], a), at(p[l], a), [c[0], c[1], b]]) } else { k.m.quad("Copper", at(p[i], a), at(p[l], a), at(t[l], b), at(t[i], b)) } }
    }
    if k.m.mid() {
        let l = r * 0.13;
        k.m.prism("Stone", &ngon(c[0], c[1], l, 8, 0.5), z + h * 0.94, z + h + l * 2.2, Some("Stone"), None);
        let (rim, tip) = (ngon(c[0], c[1], l * 1.25, 8, 0.5), [c[0], c[1], z + h + l * 3.6]);
        for i in 0..8 { k.m.poly("Copper", &[at(rim[i], z + h + l * 2.2), at(rim[(i + 1) % 8], z + h + l * 2.2), tip]) }
    }
}
