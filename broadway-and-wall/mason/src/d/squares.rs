//! TALL STONE GRID, after 415 Madison Avenue, New York (Skidmore, Owings & Merrill, shown 2021): a smooth frame of equal stone
//! posts and beams, every opening a square two floors tall with a sheet of glass far behind it and one dark line at the floor
//! between. It stands on an open arcade, and ends in a row of open squares under a band of stone. Shapes: a sheer block, a tall
//! one with a terrace behind the middle squares of one row two thirds of the way up; a low terrace one bay wide whose corner is
//! an open court in the frame; two steps at the top, half a bay each.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const GH: f64 = 5.0;
const FL: f64 = 3.85;
/// from post to post, a post, a post on a corner, and how far behind the stone the glass stands
const PITCH: f64 = 7.6;
const POST: f64 = 1.20;
const CORNER: f64 = 1.45;
const DEEP: f64 = 1.0;
/// a beam reaches from so far under a floor to so far over it; the dark line between two floors likewise
const UNDER: f64 = 0.62;
const OVER: f64 = 0.40;
const LINE: V2 = [0.28, 0.08];
/// the slanted edge of an opening
const EDGE: f64 = 0.13;
const PAVE: f64 = 0.04;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.30, lot.d / 2.0 - 0.30, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let base = if n >= 4 { 2 } else { 1 };
    k.foot(base);
    let (nx, ny) = (bays(2.0 * hw), bays(2.0 * hd));
    let (px, py) = (pitch(2.0 * hw, nx), pitch(2.0 * hd, ny));
    // the rows of squares, two floors each; a floor left over goes to the last row, which is half open
    let rows = (n - base) / 2;
    let whole = rect(-hw, -hd, hw, hd);
    let mut tiers = vec![Tier { ring: whole.clone(), own: None, to: n, left: vec![] }];
    let at = |r: i32| base + 2 * r;
    if lot.shape == 2 && rows >= 3 && slim > 11.0 {
        let one = 1;
        let low = ((rows as f64 * 0.18).round() as i32).max(1);
        if nx >= 3 || ny >= 3 {
            // a row of bays ends low down, and in its last row of squares the one on the corner is an open court
            let (x, y) = (hw - px, -hd + py);
            let bite = vec![[-hw, -hd], [x, -hd], [x, y], [hw, y], [hw, hd], [-hw, hd]];
            let rest = if nx >= 3 { rect(-hw, -hd, x, hd) } else { rect(-hw, y, hw, hd) };
            let left = if nx >= 3 { [x, y, hw, hd] } else { [-hw, -hd, x, y] };
            tiers = vec![Tier { ring: whole, own: None, to: at(low), left: vec![[x, -hd, hw, y]] }];
            if (nx.min(ny) > 1) && rows - low - one >= 1 { tiers.push(Tier { ring: bite, own: None, to: at(low + one), left: vec![left] }); tiers.push(Tier { ring: rest, own: None, to: n, left: vec![] }) }
            else { tiers = vec![Tier { ring: rect(-hw, -hd, hw, hd), own: None, to: n, left: vec![] }] }
        } else {
            let by = (slim * 0.09).clamp(1.2, 2.2);
            tiers = vec![Tier { ring: whole, own: None, to: at(low + 1), left: vec![[hw - by, -hd, hw, hd], [-hw, -hd, hw - by, -hd + by]] }, Tier { ring: rect(-hw, -hd + by, hw - by, hd), own: Some([nx, ny]), to: n, left: vec![] }];
        }
    }
    if lot.shape == 3 && rows >= 3 && slim > 11.0 {
        // half a bay in on every side: a bay fewer, and every square stays as large
        let half = nx >= 2 && ny >= 2;
        let most = if half && nx.min(ny) >= 4 && rows >= 7 { 2 } else { 1 };
        let one = if rows >= 16 { 2 } else { 1 };
        let last = one + if rows >= 10 { 1 } else { 0 };
        let by = |i: usize| if half { [px / 2.0 * i as f64, py / 2.0 * i as f64] } else { [(slim * 0.09).clamp(1.2, 2.2); 2] };
        let plan = |i: usize| { let b = by(i); [-hw + b[0], -hd + b[1], hw - b[0], hd - b[1]] };
        tiers.clear();
        for i in 0..=most {
            let (p, over) = (plan(i), most - i);
            let to = if over == 0 { n } else { at(rows - last - one * (over as i32 - 1)) };
            let left = if over == 0 { vec![] } else { let q = plan(i + 1); vec![[p[0], p[1], p[2], q[1]], [p[0], q[3], p[2], p[3]], [p[0], q[1], q[0], q[3]], [q[2], q[1], p[2], q[3]]] };
            tiers.push(Tier { ring: rect(p[0], p[1], p[2], p[3]), own: Some(if half { [nx - i, ny - i] } else { [nx, ny] }), to, left });
        }
    }

    // the row with a terrace in it, of a tall block
    let sky = if tiers.len() == 1 && rows >= 9 && slim > 15.0 && !lot.raised && !lot.under { at((rows as f64 * 0.62).round() as i32) } else { i32::MIN };
    let court = lot.shape == 2 && tiers.len() == 3;

    let ss = sides(&tiers[0].ring);
    foot(&mut k, &ss, lot.ground, base, slim);
    let mut from = base;
    let last = tiers.len() - 1;
    for (i, t) in tiers.iter().enumerate() {
        let ss = sides(&t.ring);
        let top = i == last;
        frame(&mut k, &ss, t.own, from, t.to, top && !lot.under, sky);
        if top && !lot.under { crown(&mut k, &t.ring, &ss, t.own, from, t.to) } else if top { let z = k.z(n); for s in &ss { k.quad(s, "Wall", s.span(0.0), [z - UNDER, z], 0.0) } k.roof(&t.ring, z, 0.95, "Wall", "Wall", "Roof", false) } else {
            let open = court && i == 0;
            terrace(&mut k, t, &sides(&tiers[i + 1].ring), if open { OVER } else { 0.95 });
            if open { let z = [k.z(t.to), k.z(tiers[1].to)]; corner(&mut k, t.left[0], z) }
        }
        k.area(&t.ring, t.to - if i == 0 { 0 } else { from });
        from = t.to;
    }
    k.info.pave = if lot.ground == 2 { 0.0 } else { PAVE };
    k.info
}
/// Some floors on one plan: its outline, how many bays its two pairs of walls have (none: as many as fit), the floor over its
/// last, and what of its roof the next one leaves free [x0, y0, x1, y1].
struct Tier { ring: Vec<V2>, own: Option<[usize; 2]>, to: i32, left: Vec<[f64; 4]> }

fn bays(l: f64) -> usize { round_even(l / PITCH).max(1.0) as usize }
/// The openings of a wall. At an inner corner of the plan the post belongs to the wall that comes from there: the opening goes
/// on to the corner.
fn cells(s: &Side, own: Option<usize>) -> Vec<V2> {
    let (a, b) = (if s.e[0] < 0.0 { CORNER } else { 0.0 }, if s.e[1] < 0.0 { CORNER } else { 0.0 });
    let l = s.l + a + b;
    let n = own.unwrap_or(bays(l));
    let one = pitch(l, n);
    (0..n).map(|i| { let u = CORNER + one * i as f64 - a; [u, u + one - POST] }).collect()
}
/// from post to post on a wall `l` long with `n` openings
fn pitch(l: f64, n: usize) -> f64 { (l - 2.0 * CORNER + POST) / n as f64 }
fn own(o: Option<[usize; 2]>, j: usize) -> Option<usize> { o.map(|o| o[j % 2]) }

/// The rows of squares from floor `f0` to `f1`. `top`: a crown goes on them, which has the floor left over; else that is a low
/// row of its own. `sky`: the floor whose row is open.
fn frame(k: &mut Kit, ss: &[Side], o: Option<[usize; 2]>, f0: i32, f1: i32, top: bool, sky: i32) {
    let z = [k.z(f0) - if f0 <= 2 { 0.0 } else { UNDER }, k.z(f1) - UNDER];
    let mut rows: Vec<(i32, i32)> = (0..(f1 - f0) / 2).map(|i| (f0 + 2 * i, f0 + 2 * i + 2)).collect();
    let odd = (f1 - f0) % 2 == 1;
    if odd && !top { rows.push((f1 - 1, f1)) }
    let z = if odd && top { [z[0], k.z(f1 - 1) - UNDER] } else { z };
    let holes: Vec<V2> = rows.iter().map(|r| [k.z(r.0) + OVER, k.z(r.1) - UNDER]).collect();
    if holes.is_empty() { return }
    for (j, s) in ss.iter().enumerate() {
        let c = cells(s, own(o, j));
        let mids: Vec<Option<f64>> = rows.iter().map(|r| (r.1 - r.0 > 1).then(|| k.z(r.0 + 1))).collect();
        openings(k, s, &c, z, &holes, &mids, if c.len() > 3 { rows.iter().position(|r| r.0 == sky && r.1 - r.0 == 2) } else { None });
    }
}
/// The sides of the posts between openings `c`, `deep` metres back; a post on a corner of the building is as deep as wide.
fn jambs(k: &mut Kit, s: &Side, c: &[V2], w: f64, deep: f64, z: V2) {
    for (i, q) in c.iter().enumerate() {
        let (a, b) = (if i == 0 { CORNER } else { deep }, if i + 1 == c.len() { CORNER } else { deep });
        let f = |u: f64, w: f64, z: f64| s.at(u, w, z);
        k.m.quad("Wall", f(q[0], w, z[0]), f(q[0], -a, z[0]), f(q[0], -a, z[1]), f(q[0], w, z[1]));
        k.m.quad("Wall", f(q[1], -b, z[0]), f(q[1], w, z[0]), f(q[1], w, z[1]), f(q[1], -b, z[1]));
    }
}
/// The open part of a row, between its two corner bays: a terrace behind the posts, with a rail, and the glass far back.
/// `w`: where the edge of the stone ends.
fn walk(k: &mut Kit, s: &Side, c: &[V2], r: V2, mid: Option<f64>, w: f64) {
    let c = &c[1..c.len() - 1];
    let (u, back) = ([c[0][0], c[c.len() - 1][1]], 2.6);
    k.cheeks(s, "Hall", u, [-back, -DEEP], r);
    k.cheeks(s, "Wall", u, [-DEEP, w], r);
    k.strip(s, "Pave", Some(u), -back, w, r[0], true);
    k.strip(s, "Ceiling", Some(u), -back, w, r[1], false);
    for q in c.windows(2) {
        let (a, b) = (q[0][1], q[1][0]);
        k.cheeks(s, "Wall", [b, a], [w, -POST], r);
        let f = |u: f64, z: f64| s.at(u, -POST, z);
        k.m.quad("Wall", f(b, r[0]), f(a, r[0]), f(a, r[1]), f(b, r[1]));
    }
    let i = s.part(u[0], u[1]).out(-back);
    if k.m.near() { sheet(k, &i, [0.0, i.l], r, mid, 0.0); for q in c { k.guard(s, *q, -0.45, r[0], "Metal") } }
    else { k.glazing(&i, "Glass", [0.0, i.l], r, 0.0, 1.5); if let Some(m) = mid { k.quad(&i, "FrameM", [0.0, i.l], [m - LINE[0], m + LINE[1]], 0.05) } }
}
/// The court on the corner of the low terrace: the frame goes on round it, open to the sky, up to the parapet beside it.
fn corner(k: &mut Kit, r: [f64; 4], z: V2) {
    let ([x, y0, x1, y], t, up) = (r, 0.85, [z[1] - UNDER, z[1] + 0.95]);
    k.m.bx("Wall", x1 - CORNER, y0, z[0], x1, y0 + CORNER, up[1], "b");
    k.m.bx("Wall", x, y0, up[0], x1 - CORNER, y0 + t, up[1], "lr");
    k.m.bx("Wall", x1 - t, y0 + CORNER, up[0], x1, y, up[1], "fk");
    if k.m.near() {
        let s = sides(&rect(x, y0, x1, y));
        k.guard(&s[0], [0.0, s[0].l - CORNER], -0.30, z[0] + OVER - 0.25, "Metal");
        k.guard(&s[1], [CORNER, s[1].l], -0.30, z[0] + OVER - 0.25, "Metal");
    }
}
/// A wall of stone with openings `c` in the rows `holes`, the glass far behind them and the line of a floor across each.
fn openings(k: &mut Kit, s: &Side, c: &[V2], z: V2, holes: &[V2], mids: &[Option<f64>], sky: Option<usize>) {
    let l = [0.0, s.l];
    if !k.m.near() {
        // posts and beams as long as they come, a ledge along each row, one sheet of glass under the open row and one over it
        let mut x = 0.0;
        for q in c { k.quad(s, "Wall", [x, q[0]], z, 0.0); x = q[1] }
        k.quad(s, "Wall", [x, s.l], z, 0.0);
        let mut y = z[0];
        for r in holes { k.quad(s, "Wall", l, [y, r[0]], 0.0); k.strip(s, "Wall", Some([c[0][0], c[c.len() - 1][1]]), -DEEP, 0.0, r[0], true); y = r[1] }
        k.quad(s, "Wall", l, [y, z[1]], 0.0);
        let all = [s.u0(-DEEP).max(c[0][0] - 0.1), s.u1(-DEEP).min(c[c.len() - 1][1] + 0.1)];
        let lights = (c[0][1] - c[0][0]) / ((c[0][1] - c[0][0]) / 1.6).round().max(1.0);
        let n = holes.len();
        let mut parts = vec![(0..n, all, c)];
        if let Some(i) = sky { let e = c.len() - 1; parts = vec![(0..i, all, c), (i..i + 1, [all[0], c[0][1] + 0.1], &c[..1]), (i..i + 1, [c[e][0] - 0.1, all[1]], &c[e..]), (i + 1..n, all, c)] }
        for (p, g, c) in parts {
            if p.is_empty() { continue }
            let (z0, z1) = (holes[p.start][0], holes[p.end - 1][1]);
            for q in c { k.cheeks(s, "Wall", *q, [-DEEP, 0.0], [z0, z1]) }
            k.glazing(s, "Glass", g, [z0 - 0.1, z1 + 0.1], -DEEP, lights);
            for m in mids[p].iter().flatten() { k.quad(s, "FrameM", g, [m - LINE[0], m + LINE[1]], -DEEP + 0.06) }
        }
        if let Some(i) = sky { walk(k, s, c, holes[i], mids[i], 0.0) }
        return;
    }
    // the edge of an opening is cut back all round
    let wide = |q: &V2| [if q[0] > 0.01 { q[0] - EDGE } else { q[0] }, if q[1] < s.l - 0.01 { q[1] + EDGE } else { q[1] }];
    let cut: Vec<Hole> = c.iter().flat_map(|q| holes.iter().map(move |r| (q, r))).map(|(q, r)| hole(wide(q), r[0] - EDGE, r[1] + EDGE)).collect();
    k.panel(s, "Wall", l, z, 0.0, &cut);
    for (n, q) in c.iter().enumerate() {
        let w = wide(q);
        for (j, (r, mid)) in holes.iter().zip(mids).enumerate() {
            let (o, i) = ([r[0] - EDGE, r[1] + EDGE], *r);
            let p = |u: f64, w: f64, z: f64| s.at(u, w, z);
            k.m.quad("Edge", p(w[0], 0.0, o[0]), p(w[1], 0.0, o[0]), p(q[1], -EDGE, i[0]), p(q[0], -EDGE, i[0]));
            k.m.quad("Edge", p(q[0], -EDGE, i[1]), p(q[1], -EDGE, i[1]), p(w[1], 0.0, o[1]), p(w[0], 0.0, o[1]));
            k.m.quad("Edge", p(w[0], 0.0, o[0]), p(q[0], -EDGE, i[0]), p(q[0], -EDGE, i[1]), p(w[0], 0.0, o[1]));
            k.m.quad("Edge", p(q[1], -EDGE, i[0]), p(w[1], 0.0, o[0]), p(w[1], 0.0, o[1]), p(q[1], -EDGE, i[1]));
            if Some(j) == sky && n > 0 && n + 1 < c.len() { continue }
            k.cheeks(s, "Wall", *q, [-DEEP, -EDGE], i);
            k.strip(s, "Wall", Some(*q), -DEEP, -EDGE, i[0], true);
            k.strip(s, "Wall", Some(*q), -DEEP, -EDGE, i[1], false);
            sheet(k, s, *q, i, *mid, -DEEP);
        }
    }
    if let Some(i) = sky { walk(k, s, c, holes[i], mids[i], -EDGE) }
    // the joints between two pieces of the frame
    k.m.fine = true;
    let mut x = vec![0.0];
    for q in c { x.push(wide(q)[0]); x.push(wide(q)[1]) }
    x.push(s.l);
    for u in x.chunks(2) { if u[1] - u[0] > 0.2 { for r in holes { for y in [r[0] - EDGE, (r[0] + r[1]) / 2.0, r[1] + EDGE] { k.quad(s, "Joint", [u[0], u[1]], [y - 0.02, y + 0.02], 0.004) } } } }
    k.m.fine = false;
}
/// The glass of one opening: a dark frame, tall panes on each of its two floors, slim bars that stand out, and between the
/// floors a line of metal. `b`: how far out it stands.
fn sheet(k: &mut Kit, s: &Side, u: V2, z: V2, mid: Option<f64>, b: f64) {
    k.quad(s, "Frame", u, z, b);
    let n = ((u[1] - u[0]) / 1.55).round().max(1.0) as usize;
    let panes = split(&[[u[0] + 0.07, u[1] - 0.07]], n, 0.08);
    let floors: Vec<V2> = match mid { Some(m) => vec![[z[0] + 0.07, m - LINE[0]], [m + LINE[1], z[1] - 0.07]], None => vec![[z[0] + 0.07, z[1] - 0.07]] };
    for f in floors { for c in &panes { k.next(); k.pane(s, "Glass", *c, f, b + 0.02, 0.0) } }
    if k.lean < 2 { for p in panes.windows(2) { let c = (p[0][1] + p[1][0]) / 2.0; k.bx(s, "Frame", [c - 0.035, c + 0.035], [b, b + 0.14], z, "kbt") } }
    if let Some(m) = mid { k.bx(s, "Frame", u, [b, b + 0.17], [m - LINE[0], m + LINE[1]], if m > 40.0 { "klrb" } else { "klr" }) }
}
/// The upright edge of a terrace, `h` high, its paving, and the walls that go on over it: `next`.
fn terrace(k: &mut Kit, t: &Tier, next: &[Side], h: f64) {
    let z = k.z(t.to);
    for r in &t.left { let p = rect(r[0], r[1], r[2], r[3]); let q: Vec<V3> = p.iter().map(|q| at(*q, z)).collect(); k.m.poly_uv("Pave", &q, &p, [0.0; 2]) }
    let thick = 0.45;
    for s in sides(&t.ring) {
        // (only where nothing stands on this edge)
        let on = |u: f64| { let p = s.p(u, 0.0); next.iter().any(|n| { let d = [p[0] - n.a[0], p[1] - n.a[1]]; let (al, off) = (d[0] * n.d[0] + d[1] * n.d[1], d[0] * n.o[0] + d[1] * n.o[1]); off.abs() < 0.02 && al > -0.02 && al < n.l + 0.02 && n.o[0] * s.o[0] + n.o[1] * s.o[1] > 0.99 }) };
        let (a, b) = (on(0.05), on(s.l - 0.05));
        k.quad(&s, "Wall", [0.0, s.l], [z - UNDER, z + OVER], 0.0);
        if a && b { continue }
        // where the next wall begins or ends along this one
        let mut u = [0.0, s.l];
        if a || b { for n in next { for p in [n.a, n.p(n.l, 0.0)] { let d = [p[0] - s.a[0], p[1] - s.a[1]]; let (al, off) = (d[0] * s.d[0] + d[1] * s.d[1], d[0] * s.o[0] + d[1] * s.o[1]); if off.abs() < 0.02 && al > 0.05 && al < s.l - 0.05 { if a { u[0] = al } else { u[1] = al } } } } }
        let i = [if a { u[0] } else { u[0] + if s.e[0] > 0.0 { thick } else { -thick } }, if b { u[1] } else { u[1] - if s.e[1] > 0.0 { thick } else { -thick } }];
        k.quad(&s, "Wall", u, [z + OVER, z + h], 0.0);
        let q = |u: f64, w: f64, z: f64| s.at(u, w, z);
        k.m.quad("Wall", q(i[1], -thick, z), q(i[0], -thick, z), q(i[0], -thick, z + h), q(i[1], -thick, z + h));
        k.m.quad("Wall", q(u[0], 0.0, z + h), q(u[1], 0.0, z + h), q(i[1], -thick, z + h), q(i[0], -thick, z + h));
        // (its ends, where it meets the next wall)
        if h > OVER + 0.01 { for (x, on, left) in [(u[0], a, true), (u[1], b, false)] { if on { let f = [q(x, 0.0, z + OVER), q(x, -thick, z + OVER), q(x, -thick, z + h), q(x, 0.0, z + h)]; if left { k.m.poly("Wall", &[f[1], f[0], f[3], f[2]]) } else { k.m.poly("Wall", &f) } } } }
    }
}
/// The top: the frame goes on over the roof as a row of open squares, closed by a band of stone. Where a floor is left over it
/// stands in the lower half of them.
fn crown(k: &mut Kit, ring: &[V2], ss: &[Side], o: Option<[usize; 2]>, f0: i32, f1: i32) {
    let odd = (f1 - f0) % 2 == 1;
    let z = k.z(f1);
    let foot = if odd { k.z(f1 - 1) } else { z };
    let small = ss.iter().map(|s| s.l).fold(f64::MAX, f64::min);
    let high = (FL * (k.n as f64 / 13.0).clamp(0.55, 1.0)).min(small * 0.42);
    let (band, top) = (z + high - 0.30, z + high + 0.95);
    // (over a floor of its own the roof ends behind the posts)
    let i = if odd { 0.2 - DEEP } else { 0.0 };
    let deck: Vec<V2> = ss.iter().map(|s| s.p(s.u0(i), i)).collect();
    let p: Vec<V3> = deck.iter().map(|q| at(*q, z)).collect();
    k.m.poly_uv("Roof", &p, &deck, [0.0; 2]);
    for (j, s) in ss.iter().enumerate() {
        let c = cells(s, own(o, j));
        let l = [0.0, s.l];
        let thick = 0.80;
        let i = [thick, s.l - thick];
        let q = |u: f64, w: f64, z: f64| s.at(u, w, z);
        let inner = |k: &mut Kit, u: V2, z: V2| k.m.quad("Wall", q(u[1], -thick, z[0]), q(u[0], -thick, z[0]), q(u[0], -thick, z[1]), q(u[1], -thick, z[1]));
        // the beam under the row
        k.quad(s, "Wall", l, [foot - UNDER, foot + OVER], 0.0);
        k.strip(s, "Wall", Some([c[0][0], c[c.len() - 1][1]]), -DEEP, 0.0, foot + OVER, true);
        let sill = if odd {
            for c in &c { if k.m.near() { sheet(k, s, *c, [foot + OVER, z - UNDER], None, -DEEP); } }
            if !k.m.near() { k.glazing(s, "Glass", [DEEP, s.l - DEEP], [foot, z], -DEEP, 1.6) }
            // the edge of the roof behind the posts, in metal
            k.quad(s, "FrameM", [DEEP - 0.2, s.l - DEEP + 0.2], [z - UNDER, z + 0.75], -DEEP + 0.2);
            k.strip(s, "FrameM", Some([DEEP - 0.2, s.l - DEEP + 0.2]), -DEEP - 0.2, -DEEP + 0.2, z + 0.75, true);
            k.m.quad("FrameM", q(s.l - DEEP - 0.2, -DEEP - 0.2, z), q(DEEP + 0.2, -DEEP - 0.2, z), q(DEEP + 0.2, -DEEP - 0.2, z + 0.75), q(s.l - DEEP - 0.2, -DEEP - 0.2, z + 0.75));
            foot + OVER
        } else { inner(k, i, [z, z + OVER]); z + OVER };
        // the posts, all round
        let mut x = vec![0.0];
        for q in &c { x.push(q[0]); x.push(q[1]) }
        x.push(s.l);
        for u in x.chunks(2) {
            k.quad(s, "Wall", [u[0], u[1]], [sill, band], 0.0);
            let v = [u[0].max(thick), u[1].min(s.l - thick)];
            inner(k, v, [z, band]);
        }
        for u in &c { k.cheeks(s, "Wall", *u, [if odd { -DEEP - 0.05 } else { -thick }, 0.0], [sill, if odd { z } else { band }]); if odd { k.cheeks(s, "Wall", *u, [-thick, 0.0], [z, band]) } }
        // the band
        k.quad(s, "Wall", l, [band, top], 0.0);
        inner(k, i, [band, top]);
        k.strip(s, "Wall", None, -thick, 0.0, top, true);
        k.strip(s, "Wall", None, -thick, 0.0, band, false);
    }
    // the free roof inside
    let r = ring.iter().fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |r, p| [r[0].min(p[0]), r[1].min(p[1]), r[2].max(p[0]), r[3].max(p[1])]);
    let i = if odd { DEEP + 0.35 } else { 1.0 };
    if r[2] - r[0] > 2.0 * i + 2.0 && r[3] - r[1] > 2.0 * i + 2.0 { k.info.trays.push(crate::Tray { x0: r[0] + i, y0: r[1] + i, x1: r[2] - i, y1: r[3] - i, z: z + 0.02 }) }
}

/// The street: the posts go down to the pavement, two floors high. 1: an open arcade before the glass of a lobby; 2: shops
/// between the posts, offices over them; 3: the arcade with shops behind it.
fn foot(k: &mut Kit, ss: &[Side], ground: u8, base: i32, slim: f64) {
    let top = k.z(base);
    // (the beam that carries the building is the strongest)
    let beam = top - UNDER - 0.25;
    let two = base > 1;
    let walk = ground != 2;
    let back = if walk { (if ground == 1 { 3.6f64 } else { 2.8 }).min(slim * 0.17) } else { 0.0 };
    for s in ss {
        let c = cells(s, None);
        let l = [0.0, s.l];
        if !s.street() {
            let hole = [[0.55, beam]];
            openings(k, s, &c, [0.0, top], &hole, &[two.then_some(GH)], None);
            continue;
        }
        // the posts and the beam they carry
        let mut x = vec![0.0];
        for q in &c { x.push(q[0]); x.push(q[1]) }
        x.push(s.l);
        k.quad(s, "Wall", l, [beam, top], 0.0);
        for (i, u) in x.chunks(2).enumerate() {
            let (u, end) = ([u[0], u[1]], i == 0 || i == c.len());
            k.quad(s, "Wall", u, [0.0, beam], 0.0);
            if k.m.near() { k.quad(s, "Joint", u, [GH - 0.02, GH + 0.02], 0.004); k.bx(s, "Base", [if i == 0 { s.u0(0.05) } else { u[0] - 0.05 }, if i == c.len() { s.u1(0.05) } else { u[1] + 0.05 }], [if end { 0.0 } else { -POST - 0.05 }, 0.05], [0.0, 0.42], if end { "kb" } else { "b" }) }
            // (behind: it stands free in an arcade)
            if walk && !end { let q = |u: f64, z: f64| s.at(u, -POST, z); k.m.quad("Wall", q(u[1], 0.0), q(u[0], 0.0), q(u[0], beam), q(u[1], beam)) }
        }
        let deep = if walk { POST } else { 0.30 };
        if walk { jambs(k, s, &c, 0.0, deep, [0.0, beam]) } else { for q in &c { k.cheeks(s, "Wall", *q, [-deep, 0.0], [0.0, beam]) } }
        if !walk {
            k.strip(s, "Wall", Some([c[0][0], c[c.len() - 1][1]]), -deep, 0.0, beam, false);
            fill(k, s, &c, ground, beam, two, -0.30);
            continue;
        }
        // the walk behind them: it turns the corner of the streets and ends at the posts of the two backs
        let a = if s.main() { Side { e: [0.0, 1.0], ..s.part(CORNER, s.l) } } else { Side { e: [1.0, 0.0], ..s.part(0.0, s.l - CORNER) } };
        k.strip(&a, "Ceiling", None, -back, 0.0, beam, false);
        k.strip(&a, "Pave", None, -back, 0.0, PAVE, true);
        let q = |w: f64, z: f64| if s.main() { s.at(CORNER, w, z) } else { s.at(s.l - CORNER, w, z) };
        let end = [q(0.0, 0.0), q(-back, 0.0), q(-back, beam), q(0.0, beam)];
        if s.main() { k.m.poly("Wall", &end) } else { k.m.poly("Wall", &[end[1], end[0], end[3], end[2]]) }
        let (i, from) = (a.out(-back), a.u0(-back) + if s.main() { CORNER } else { 0.0 });
        let inner: Vec<V2> = c.iter().map(|q| [(q[0] - from).max(0.12), (q[1] - from).min(i.l - 0.12)]).filter(|q| q[1] - q[0] > 1.4).collect();
        fill(k, &i, &inner, ground, beam, two, 0.0);
        if k.m.near() { for q in &c {
            // lamps in the ceiling, and a bench of stone between two posts
            let m = (q[0] + q[1]) / 2.0;
            for d in [-0.28, 0.28] { let u = m + d * (q[1] - q[0]); k.strip(s, "Glow", Some([u - 0.16, u + 0.16]), -back * 0.62, -back * 0.62 + 0.32, beam - 0.012, false) }
        } }
    }
}
/// What stands between the posts, or behind them: the glass of the lobby, shops, and the door of the house in the middle of the
/// main street. `w`: how far out it stands.
fn fill(k: &mut Kit, s: &Side, c: &[V2], ground: u8, beam: f64, two: bool, w: f64) {
    let hall = if ground == 2 { "Metal" } else { "Hall" };
    if c.is_empty() { k.quad(s, hall, [0.0, s.l], [0.0, beam], w); return }
    let mid = if s.main() { c.len() / 2 } else { usize::MAX };
    let low = if two { GH - 0.45 } else { beam };
    let lobby = ground == 1;
    let win = Win { panes: Panes::One, glass: "Lobby", frame: "Frame", deep: 0.22, bar: 0.09, ..WIN };
    // (behind an arcade the wall between two bays is stone of a darker kind)
    let mut holes: Vec<(Hole, u8)> = vec![];
    for (i, q) in c.iter().enumerate() {
        if i != mid { holes.push((hole(*q, 0.0, low), if lobby { 0 } else { 1 })); continue }
        let (m, h) = ((q[0] + q[1]) / 2.0, ((q[1] - q[0]) / 2.0).min(1.5));
        for (u, kind) in [([q[0], m - h - 0.12], 0), ([m - h, m + h], 2), ([m + h + 0.12, q[1]], 0)] { if u[1] - u[0] > 0.6 { holes.push((hole(u, 0.0, low), kind)) } }
    }
    let only: Vec<Hole> = holes.iter().map(|h| h.0).collect();
    k.panel(s, hall, [0.0, s.l], [0.0, if two { GH } else { beam }], w, &only);
    // (from afar the parts of a window draw no jambs of their own)
    if k.m.l == 2 { for h in &only { k.cheeks(s, hall, h.u, [w - 0.32, w], h.z) } }
    // (the door of the house comes first in the list of doors)
    let mut order: Vec<usize> = (0..holes.len()).collect();
    order.sort_by_key(|i| holes[*i].1 != 2);
    for i in order {
        let (h, kind) = &holes[i];
        match kind {
            2 => k.entrance(s, h, w, hall, &Entry { frame: "Frame", cover: Cover::Metal("Metal"), ..ENTRY }),
            1 => k.shop(s, h, w, hall, &Shop { frame: "Frame", foot: "Base", board: "Board", awning: "", deep: 0.30, pane: 1.5, ..SHOP }, Some(if i % 2 == 0 { 0.2 } else { 0.8 })),
            _ => { let n = ((h.w() / 1.5).round() as u8).max(1); k.win(s, &hole(h.u, 0.12, h.z[1]), w, hall, &Win { panes: Panes::Leaves(n), ..win }); if k.m.mid() { k.quad(s, "Base", h.u, [0.0, 0.12], w - 0.02) } }
        }
    }
    if !two { return }
    // the floor over it
    let up: Vec<Hole> = c.iter().map(|q| hole(*q, GH + 0.30, beam - 0.08)).collect();
    k.panel(s, hall, [0.0, s.l], [GH, beam], w, &up);
    for h in &up { let n = ((h.w() / 1.5).round() as u8).max(1); k.win(s, h, w, hall, &Win { panes: Panes::Leaves(n), glass: if lobby { "Lobby" } else { "Glass" }, ..win }) }
}
