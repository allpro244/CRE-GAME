//! ARCHED SETBACK TOWER, after 520 Fifth Avenue, New York, 2026: warm cream stone in which every window has a shallow arch, in
//! upright strips two and three windows wide with raised ribs and a deep bronze joint between two strips. The strips end at
//! different heights, so the tower narrows in shoulders like one of the 1920s, up to a crown of tall thin arches. Shapes:
//! three steps of shoulders; a sheer shaft with its shoulders at the top; street corners that end first, a cross above them.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const GH: f64 = 5.0;
const FL: f64 = 3.45;
/// about so wide is a window with its share of the wall, the joint between two strips, and how deep that is
const PITCH: f64 = 2.5;
const JOINT: f64 = 0.72;
const BACK: f64 = 0.56;
/// how far a terrace reaches under the wall behind it, whose joints stand further back
const UNDER: f64 = 0.60;
/// how far the ribs at the edges of a strip stand out, and how high the wall goes on over the last floor of a strip
const OUT: f64 = 0.17;
const PAR: f64 = 0.92;
/// how far the walls stand inside the lot, and how far the street floors stand out of them
const SIDE: f64 = 0.44;
const FOOT: f64 = 0.16;

/// One strip of a wall: where it is on it, how many windows wide, which strip of the lowest wall it goes on from, and its floors.
#[derive(Clone, Copy, Debug)]
struct Strip { u: V2, n: usize, from: i32, to: i32 }
/// One way across the lot: how long the walls are, their strips, a window's share, and how far in each tier stands.
struct Axis { l: f64, strips: Vec<V2>, p: f64, ins: Vec<f64> }
/// Some floors that stand on the same walls: up to which floor its highest strips go, and how many fewer the corners and
/// their neighbours have.
#[derive(Clone, Copy, Debug)]
struct Tier { to: i32, less: [i32; 2] }

/// a step that takes the whole strip off the corner
const WHOLE: usize = 99;
impl Axis {
    fn new(l: f64, pick: &[usize]) -> Axis {
        let (ends, mid) = if l < 8.0 { ((l / 2.2).round().max(2.0) as usize, None) } else { let e = if l >= 34.0 { 3 } else { 2 }; (e, Some(((l - 2.0 * e as f64 * PITCH - JOINT) / (2.0 * PITCH + JOINT)).round().max(0.0) as usize)) };
        let Some(mid) = mid else { let mut a = Axis { l, strips: vec![[0.0, l]], p: l / ends as f64, ins: vec![] }; a.steps(pick, &[0.0]); return a };
        let p = (l - (mid + 1) as f64 * JOINT) / (2 * (ends + mid)) as f64;
        let mut strips = vec![[0.0, ends as f64 * p]];
        for i in 0..=mid { let a = strips[i][1] + JOINT; strips.push([a, a + p * if i == mid { ends } else { 2 } as f64]) }
        // (a step takes a whole window off the corner, or a whole strip)
        let whole = ends as f64 * p + JOINT;
        let mut at: Vec<f64> = (0..ends).map(|i| i as f64 * p).collect();
        for i in 0..mid / 2 { at.extend([whole + i as f64 * (2.0 * p + JOINT), whole + p + i as f64 * (2.0 * p + JOINT)]) }
        let mut a = Axis { l, strips, p, ins: vec![] };
        a.steps(pick, &at);
        a
    }
    fn steps(&mut self, pick: &[usize], at: &[f64]) {
        let least = (self.l * 0.40).max(5.0);
        for i in pick {
            let was = self.ins.last().copied();
            let next = if *i == WHOLE { self.strips.get(1).map(|s| s[0]) } else { at.get(*i).copied() }.filter(|a| self.l - 2.0 * a >= least && was.is_none_or(|w| a - w > 0.59));
            self.ins.push(next.unwrap_or(was.map_or(0.0, |w| w + 0.6)));
        }
    }
    /// the strips of a tier's wall: (where, windows, which)
    fn cut(&self, t: usize) -> Vec<(V2, usize, usize)> {
        let (i, end) = (self.ins[t], self.l - self.ins[t]);
        let mut v: Vec<(V2, usize, usize)> = self.strips.iter().enumerate().filter_map(|(j, s)| { let (a, b) = (s[0].max(i), s[1].min(end)); (b - a > 1.15).then(|| ([a - i, b - i], ((b - a) / self.p + 0.05).round().max(1.0) as usize, j)) }).collect();
        if v.is_empty() { v.push(([0.0, end - i], 2, 0)) }
        v[0].0[0] = 0.0;
        let k = v.len() - 1;
        v[k].0[1] = end - i;
        v
    }
    /// how many floors fewer each strip of a tier has; one that the next tier does not stand behind all along is as low as
    /// the corner, or it would be a wall with nothing at its back
    fn less(&self, t: usize, less: [i32; 2]) -> Vec<(usize, i32)> {
        let c = self.cut(t);
        let (n, l) = (c.len(), self.l - 2.0 * self.ins[t]);
        let next = self.ins.get(t + 1).map_or(0.0, |i| i - self.ins[t]) - 0.05;
        c.iter().enumerate().map(|(i, c)| (c.2, match i.min(n - 1 - i) { 0 => less[0], _ if c.0[0] < next || c.0[1] > l - next => less[0], 1 if n > 4 => less[1], _ => 0 })).collect()
    }
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (w, d, n) = (lot.w - 2.0 * SIDE, lot.d - 2.0 * SIDE, lot.floors as i32);
    let slim = w.min(d);
    let base = if n >= 8 { 2 } else { 1 };
    k.foot(base);
    let over = n - base;
    let (mut tiers, mut pick): (Vec<Tier>, Vec<usize>) = (vec![], vec![0]);
    let part = |t: f64| (n as f64 * t).round() as i32;
    // the floors of the crown: tall thin arches
    let crown = if lot.under || over < 4 { 0 } else if n >= 20 { 3 } else if n >= 9 { 2 } else { 1 };
    let cross = lot.shape == 3 && n >= 14 && slim > 19.0 && !lot.step();
    let end = n - crown;
    if crown == 0 { tiers.push(Tier { to: n, less: [0, 0] }) }
    else if cross {
        tiers.push(Tier { to: end - if n >= 24 { 3 } else { 1 }, less: [end - part(0.56), 0] });
        pick.push(WHOLE);
    } else if lot.shape == 2 || lot.raised || slim < 7.0 || n < 14 {
        // the shoulders are all near the top
        let two = n >= 18 && slim > 8.0 && !lot.raised;
        let a = if two { end - if n >= 30 { 4 } else { 3 } } else { end };
        tiers.push(Tier { to: a, less: if a - base >= 8 { [2, 1] } else if a - base >= 4 { [1, 0] } else { [0, 0] } });
        if two { tiers.push(Tier { to: end, less: [1, 0] }); pick.push(1) }
        pick.push(if two { 2 } else { 1 });
    } else {
        let tall = n >= 24 && slim > 11.0;
        let to = if tall { vec![part(0.48), part(0.72), end] } else { vec![part(0.62), end] };
        let mut was = base;
        for (i, t) in to.iter().enumerate() { let h = t - was; tiers.push(Tier { to: *t, less: if h >= 7 { [2, 1] } else if h >= 4 { [1, 0] } else { [0, 0] } }); if i > 0 { pick.push(i) } was = *t }
        pick.push(3);
    }
    if crown > 0 { tiers.push(Tier { to: n, less: [0, 0] }) }
    let ax = [Axis::new(w, &pick), Axis::new(d, &pick)];
    let last = tiers.len() - 1;
    let most = |t: usize| ax.iter().map(|a| a.cut(t).len()).max().unwrap_or(1);
    for t in 0..tiers.len() { if most(t) < 3 { tiers[t].less = [0, 0] } }

    let z0 = foot(&mut k, &ax, lot, base);
    for t in 0..=last {
        let (ix, iy) = (ax[0].ins[t], ax[1].ins[t]);
        let r = [-w / 2.0 + ix, -d / 2.0 + iy, w / 2.0 - ix, d / 2.0 - iy];
        let ring = block(r, 0.0);
        let tier = tiers[t];
        let arms = cross && t == 0;
        for (i, s) in sides(&ring).iter().enumerate() {
            let (a, o) = (&ax[i % 2], &ax[1 - i % 2]);
            let tops = a.less(t, tier.less);
            let was = if t > 0 { a.less(t - 1, tiers[t - 1].less) } else { vec![] };
            let cuts = a.cut(t);
            let strips: Vec<Strip> = cuts.iter().zip(&tops).enumerate().map(|(q, (c, top))| {
                // (it starts on the roof of the strip in front of it; at a corner on the lowest)
                let from = if t == 0 { base } else { let p = tiers[t - 1]; if cross { p.to } else if q == 0 || q + 1 == cuts.len() { p.to - p.less[0] } else { p.to - was.iter().find(|w| w.0 == c.2).map_or(0, |w| w.1) } };
                Strip { u: c.0, n: c.1, from, to: tier.to - top.1 }
            }).collect();
            // how far behind it the next tier stands, on this side and round the corner
            let deep = if t < last { [o.ins[t + 1] - o.ins[t], a.ins[t + 1] - a.ins[t]] } else { [BACK, BACK] };
            wall(&mut k, s, &strips, &Wall { z0: if t == 0 { z0 } else { 0.0 }, deep, crown: if t == last { crown } else { 0 }, roof: t == last, own: i % 2 == 0, arms });
        }
        k.area(&ring, if t == 0 { tier.to } else { tier.to - tiers[t - 1].to });
        if arms { notches(&mut k, r, [ax[0].ins[1], ax[1].ins[1]], [tier.to - tier.less[0], tier.to]) }
        if t == last {
            let z = k.z(n);
            k.roof(&block(grow(r, -BACK), 0.0), z, PAR - 0.1, "Wall", "Cap", "Roof", false);
        }
    }
    k.info
}

/// The openings of a strip `n` windows wide.
fn columns(u: V2, n: usize) -> Vec<V2> { let e = 0.40; split(&[[u[0] + e, u[1] - e]], n, 0.42) }
/// The line of a flat arch over `c` whose crown is at `z`: `n` pieces from left to right.
fn arc(c: V2, z: f64, rise: f64, n: usize) -> Vec<V2> {
    let (h, m) = ((c[1] - c[0]) / 2.0, (c[0] + c[1]) / 2.0);
    let big = (h * h + rise * rise) / (2.0 * rise);
    let t = (h / big).min(1.0).asin();
    (0..=n).map(|i| { let q = -t + 2.0 * t * i as f64 / n as f64; [m + big * q.sin(), z - big + big * q.cos()] }).collect()
}
/// how much of its width an arch rises
const RISE: f64 = 0.24;
/// a window, from and to over its floor
const ROW: V2 = [0.40, 3.06];
const DEEP: f64 = 0.36;
const WIN_: Win = Win { panes: Panes::Part(0.62), frame: "Frame", deep: DEEP, bar: 0.07, ..WIN };

/// A piece of wall between two heights with rows of arched windows in it.
fn arched(k: &mut Kit, s: &Side, u: V2, z: V2, cols: &[V2], rows: &[V2]) {
    if z[1] - z[0] < 0.01 { return }
    if rows.is_empty() { k.quad(s, if k.m.l == 2 { "WallF" } else { "Wall" }, u, z, 0.0); return }
    if !k.m.near() {
        let low: Vec<V2> = rows.iter().map(|r| [r[0], r[1] - if k.m.l == 2 { (cols[0][1] - cols[0][0]) * RISE * 0.36 } else { 0.0 }]).collect();
        k.windows(s, &Grid { u, z, cols, rows: &low, win: &Win { bar: if k.m.l == 2 { 0.0 } else { WIN_.bar }, panes: if k.m.l == 2 { Panes::One } else { WIN_.panes }, ..WIN_ }, ..GRID });
        // (the corners the arches cut off, as one flat piece each)
        if k.m.l == 1 && s.street() && k.lean < 2 { for c in cols { for r in rows { let (w, h) = ((c[1] - c[0]) * 0.27, (c[1] - c[0]) * RISE); k.m.poly("Wall", &[s.at(c[0], 0.0, r[1]), s.at(c[0], 0.0, r[1] - h), s.at(c[0] + w, 0.0, r[1])]); k.m.poly("Wall", &[s.at(c[1], 0.0, r[1]), s.at(c[1] - w, 0.0, r[1]), s.at(c[1], 0.0, r[1] - h)]) } } }
        return;
    }
    let street = s.street();
    let mut x = u[0];
    for (i, c) in cols.iter().enumerate() {
        k.quad(s, "Wall", [x, c[0]], z, 0.0);
        x = c[1];
        let mut y = z[0];
        for r in rows {
            k.quad(s, "Wall", *c, [y, r[0]], 0.0);
            y = r[1];
            let rise = (c[1] - c[0]) * RISE;
            // (rounder where somebody in the street looks at it)
            let np = if !street { 3 } else if r[0] < 26.0 { if k.lean < 2 { 8 } else { 6 } } else if k.lean == 0 { 6 } else { 4 };
            let a = arc(*c, r[1], rise, np);
            // the wall in the corners over the arch
            let half = np / 2;
            for (u, p) in [(c[0], &a[..=half]), (c[1], &a[np - half..])] { let mut q = vec![s.at(u, 0.0, r[1])]; q.extend(p.iter().map(|p| s.at(p[0], 0.0, p[1]))); k.m.poly("Wall", &q) }
            if np % 2 == 1 { k.m.poly("Wall", &[s.at(a[half][0], 0.0, a[half][1]), s.at(a[half + 1][0], 0.0, a[half + 1][1]), s.at(c[1], 0.0, r[1]), s.at(c[0], 0.0, r[1])]) }
            // its underside, the sides and the sill
            let back = -DEEP;
            if street { for p in a.windows(2) { k.m.quad("Wall", s.at(p[1][0], 0.0, p[1][1]), s.at(p[0][0], 0.0, p[0][1]), s.at(p[0][0], back, p[0][1]), s.at(p[1][0], back, p[1][1])) } }
            k.cheeks(s, "Wall", *c, [back, 0.0], [r[0], r[1] - if street { rise } else { 0.0 }]);
            k.strip(s, "Wall", Some(*c), back, 0.0, r[0], true);
            // bronze and glass: the frame is one sheet behind the panes
            k.quad(s, "Frame", *c, [r[0], r[1] + if street { 0.0 } else { 0.35 }], back);
            let (g, b) = ([c[0] + 0.07, c[1] - 0.07], 0.05);
            let m = g[0] + (g[1] - g[0]) * if i % 2 == 0 { 0.64 } else { 0.36 };
            let zz = [r[0] + 0.09, r[1] - 0.07];
            k.next();
            if street && k.lean < 2 { k.pane(s, "Glass", [g[0], m - b / 2.0], zz, back + 0.03, 0.0); k.pane(s, "Glass", [m + b / 2.0, g[1]], zz, back + 0.03, 0.0) } else { k.pane(s, "Glass", g, zz, back + 0.03, 0.0) }
        }
        k.quad(s, "Wall", *c, [y, z[1]], 0.0);
    }
    k.quad(s, "Wall", [x, u[1]], z, 0.0);
}
struct Wall { /** the wall starts here on the street floors */ z0: f64, /** how far behind it the next tier stands, and round the corner */ deep: V2, crown: i32, roof: bool, /** the corners' roofs are its own */ own: bool, arms: bool }

impl Wall {
    /// the step is too shallow for a terrace: the strips are stone to their tops
    fn solid(&self) -> bool { !self.roof && self.deep[0].min(self.deep[1]) < 1.1 }
}
/// how high the wall of a strip goes over its last floor
fn high(k: &Kit, v: &[Strip], i: usize, g: &Wall) -> f64 { let e = i.min(v.len() - 1 - i); k.z(v[i].to) + if !g.roof { PAR } else if e > 0 && (v.len() < 5 || e == v.len() / 2) { 2.1 } else { 1.5 } }
/// One wall of a tier: its strips, the joints between them, and the roofs of those that end.
fn wall(k: &mut Kit, s: &Side, v: &[Strip], g: &Wall) {
    if k.m.l == 2 { return afar(k, s, v, g) }
    let start = |k: &Kit, f: i32| if g.z0 > 0.0 { g.z0 } else { k.z(f) };
    for (i, q) in v.iter().enumerate() {
        let cols = columns(q.u, q.n);
        let (z0, zt, z1) = (start(k, q.from), k.z(q.to - g.crown), high(k, v, i, g));
        let rows = k.rows(q.from, q.to - g.crown, ROW[0], ROW[1]);
        arched(k, s, q.u, [z0, zt], &cols, &rows);
        if g.crown > 0 { tall(k, s, &[*q], [zt, z1], g.crown) } else { k.quad(s, "Wall", q.u, [zt, z1], 0.0) }
        // the ribs: strong ones at the edges, slim ones between the windows
        let (a, b) = (i == 0, i + 1 == v.len());
        for u in [[if a { s.u0(OUT) } else { q.u[0] }, q.u[0] + 0.26], [q.u[1] - 0.26, if b { s.u1(OUT) } else { q.u[1] }]] { k.pier(s, "Rib", u, [0.0, OUT], [z0, z1 - 0.16], false) }
        if k.m.near() && s.street() && k.lean < 2 { for c in cols.windows(2) { let m = (c[0][1] + c[1][0]) / 2.0; k.bx(s, "Rib", [m - 0.10, m + 0.10], [0.0, 0.11], [z0, if g.crown > 0 { zt } else { z1 - 0.16 }], "kbt") } }
        cap(k, s, q.u, [a, b], k.z(q.to), z1, g, [a || high(k, v, i - 1, g) < z1 - 0.01, b || high(k, v, i + 1, g) < z1 - 0.01]);
    }
    // the joints: their bronze ends at the roof of the lower strip
    let solid = g.solid();
    for (i, w) in v.windows(2).enumerate() {
        let u = [w[0].u[1], w[1].u[0]];
        let z0 = start(k, w[0].from).min(start(k, w[1].from));
        let tops = [high(k, v, i, g), high(k, v, i + 1, g)];
        let zt = if solid { tops[0].min(tops[1]) - 0.30 } else { k.z(w[0].to.min(w[1].to)) + 0.05 };
        k.quad(s, "Bronze", u, [z0, zt], -BACK);
        k.cheeks(s, "Wall", u, [-BACK, 0.0], [z0, zt]);
        if !g.roof { k.strip(s, if solid { "Cap" } else { "Deck" }, Some(u), -g.deep[0] - UNDER, -BACK, zt, true) }
        // a strip that is higher than its neighbour shows its side, the other one the end of its parapet
        for (j, (x, left)) in [(u[0], false), (u[1], true)].into_iter().enumerate() {
            let own = w[j].to > w[1 - j].to;
            if own && g.arms { continue }
            let back = if own || solid { g.deep[0] } else { 0.32 };
            k.cheek(s, "Wall", x, back, [zt, tops[j]], !left);
        }
    }
}
/// The same from far away: the floors all strips have as one wall, those only some have over it, and a stripe for each joint.
fn afar(k: &mut Kit, s: &Side, v: &[Strip], g: &Wall) {
    let (lo, hi) = (v.iter().map(|q| q.from).min().unwrap_or(0), v.iter().map(|q| q.to).min().unwrap_or(0) - g.crown);
    let z0 = if g.z0 > 0.0 { g.z0 } else { k.z(lo) };
    let cols = |v: &[Strip]| -> Vec<V2> { v.iter().flat_map(|q| columns(q.u, q.n)).collect() };
    let rows = k.rows(lo, hi, ROW[0], ROW[1]);
    if hi > lo { arched(k, s, s.span(0.0), [z0, k.z(hi)], &cols(v), &rows) }
    if g.crown > 0 { let z = [k.z(hi), k.z(hi + g.crown) + 1.5]; tall(k, s, v, z, g.crown) }
    let mut f = hi + g.crown;
    let end = v.iter().map(|q| q.to).max().unwrap_or(0);
    while f < end {
        let run: Vec<Strip> = v.iter().filter(|q| q.to > f).copied().collect();
        let to = run.iter().map(|q| q.to).min().unwrap_or(end);
        let rows = k.rows(f, to, ROW[0], ROW[1]);
        arched(k, s, [run[0].u[0], run[run.len() - 1].u[1]], [k.z(f), k.z(to)], &cols(&run), &rows);
        f = to;
    }
    for (i, q) in v.iter().enumerate() {
        let (a, b, z1) = (i == 0, i + 1 == v.len(), high(k, v, i, g));
        // (each takes half of the joint beside it, unless its neighbour is higher)
        let u = [if a { q.u[0] } else if v[i - 1].to > q.to { v[i - 1].u[1] } else if v[i - 1].to == q.to { (v[i - 1].u[1] + q.u[0]) / 2.0 } else { q.u[0] }, if b { q.u[1] } else if v[i + 1].to > q.to { v[i + 1].u[0] } else if v[i + 1].to == q.to { (v[i + 1].u[0] + q.u[1]) / 2.0 } else { q.u[1] }];
        let z = k.z(q.to) + if g.crown > 0 { 1.5 } else { 0.0 };
        k.quad(s, "WallF", u, [z, z1], 0.0);
        cap(k, s, u, [a, b], k.z(q.to), z1, g, [false; 2]);
        if g.arms { continue }
        for (x, o, left) in [(u[0], if a { None } else { v.get(i - 1) }, true), (u[1], v.get(i + 1), false)] { if let Some(o) = o { if o.to < q.to || (g.roof && z1 > k.z(q.to) + 1.6) { k.cheek(s, "Wall", x, g.deep[0], [k.z(o.to) + if g.roof { 1.5 } else { PAR }, z1], !left) } } }
    }
    for w in v.windows(2) { let t = k.z(w[0].to.min(w[1].to)) + if g.roof { 1.2 } else { PAR }; k.quad(s, "Joint", [w[0].u[1], w[1].u[0]], [z0, t], 0.04) }
}
/// The roof of a strip that ends: a parapet with a cap round a terrace, back to the next tier. `end`: it is at a corner of the building; `free`: that side of it stands clear.
#[allow(clippy::too_many_arguments)]
fn cap(k: &mut Kit, s: &Side, u: V2, end: [bool; 2], z: f64, z1: f64, g: &Wall, free: [bool; 2]) {
    let (deep, t, e) = (g.deep[0], 0.32, 0.06);
    // (where two walls meet, the front and the back take the whole corner)
    let own = |o: f64| [if end[0] { if g.own { 0.0 } else { g.deep[1].min(s.l) } } else { u[0] - o }, if end[1] { if g.own { s.l } else { s.l - g.deep[1] } } else { u[1] + o }];
    let line = |w: f64, o: f64| [if end[0] { s.u0(w) } else { u[0] - o }, if end[1] { s.u1(w) } else { u[1] + o }];
    let top = z1 + if k.m.mid() { 0.10 } else { 0.0 };
    if k.m.mid() {
        k.quad(s, "Cap", line(e + OUT, 0.0), [z1 - 0.16, top], e + OUT);
        k.strip(s, "Wall", Some(line(0.0, 0.0)), 0.0, e + OUT, z1 - 0.16, false);
        let (a, b) = (line(e + OUT, 0.0), line(-t, 0.0));
        k.m.poly("Cap", &[s.at(a[0], e + OUT, top), s.at(a[1], e + OUT, top), s.at(b[1], -t, top), s.at(b[0], -t, top)]);
        for (x, l, on) in [(u[0], true, !end[0]), (u[1], false, !end[1])] { if on { let f = [s.at(x, e + OUT, z1 - 0.16), s.at(x, -t, z1 - 0.16), s.at(x, -t, top), s.at(x, e + OUT, top)]; if l { k.m.poly("Cap", &[f[1], f[0], f[3], f[2]]) } else { k.m.poly("Cap", &f) } } }
    }
    // the last tier: the wall over the roof is as deep as the joint, and seen from behind too
    if g.roof {
        if k.m.mid() { k.strip(s, "Deck", Some([u[0], u[1]]), -deep - 0.05, -t + 0.05, z + 0.04, true); let b = line(-t, 0.0); k.m.quad("Wall", s.at(b[1], -t, z), s.at(b[0], -t, z), s.at(b[0], -t, top), s.at(b[1], -t, top)) } else { k.strip(s, "Cap", Some(line(0.0, 0.0)), -deep, 0.0, z1, true); let b = line(-deep, 0.0); k.m.quad("Wall", s.at(b[1], -deep, z), s.at(b[0], -deep, z), s.at(b[0], -deep, z1), s.at(b[1], -deep, z1)) }
        return;
    }
    if !k.m.mid() || g.solid() { let o = own(0.0); k.strip(s, if k.m.mid() || g.solid() { "Cap" } else { "Deck" }, Some(o), -deep - UNDER, 0.0, if k.m.mid() { top - 0.01 } else { z1 }, true); return }
    let b = line(-t, 0.0);
    let o = own(0.0);
    k.strip(s, "Deck", Some(o), -deep - UNDER, -t, z + 0.05, true);
    k.m.quad("Wall", s.at(b[1], -t, z), s.at(b[0], -t, z), s.at(b[0], -t, top), s.at(b[1], -t, top));
    // its free sides have a parapet too
    for (i, on) in free.iter().enumerate() {
        if !on || end[i] || g.arms { continue }
        let x = if i == 0 { [u[0], u[0] + t] } else { [u[1] - t, u[1]] };
        k.strip(s, "Cap", Some(x), -deep, -t, top, true);
        let q = if i == 0 { x[1] } else { x[0] };
        let f = [s.at(q, -t, z), s.at(q, -deep, z), s.at(q, -deep, top), s.at(q, -t, top)];
        if i == 0 { k.m.poly("Wall", &f) } else { k.m.poly("Wall", &[f[1], f[0], f[3], f[2]]) }
        let y = if i == 0 { u[0] } else { u[1] };
        let f = [s.at(y, -t, z1 - 0.16), s.at(y, -deep, z1 - 0.16), s.at(y, -deep, top), s.at(y, -t, top)];
        if i == 0 { k.m.poly("Cap", &[f[1], f[0], f[3], f[2]]) } else { k.m.poly("Cap", &f) }
    }
}
/// The top of some strips: thin openings some floors tall, under arches.
fn tall(k: &mut Kit, s: &Side, v: &[Strip], z: V2, floors: i32) {
    let cols: Vec<V2> = v.iter().flat_map(|q| { let w = q.u[1] - q.u[0]; split(&[[q.u[0] + 0.42, q.u[1] - 0.42]], ((w - 0.4) / 1.45).round().max(1.0) as usize, 0.36) }).collect();
    let (to, u) = (v[0].to, [v[0].u[0], v[v.len() - 1].u[1]]);
    let end = k.z(to) - 0.10;
    let holes: Vec<Hole> = cols.iter().map(|u| Hole { u: *u, z: [z[0] + 0.45, end], arch: (u[1] - u[0]) * 0.42 }).collect();
    let rows = k.rows(to - floors, to, 0.45, 3.0);
    let win = Win { panes: Panes::One, frame: "Frame", bar: if k.m.l == 2 { 0.0 } else { 0.06 }, ..WIN };
    k.tall(s, &Tall { mat: "Wall", back: "Bronze", u, z, w: 0.0, deep: 0.40, low: 0.0, win: &win }, &holes, &rows);
    if k.m.near() && s.street() { for c in cols.windows(2) { let m = (c[0][1] + c[1][0]) / 2.0; k.bx(s, "Rib", [m - 0.09, m + 0.09], [0.0, 0.11], [z[0], end + 0.35], "kb") } }
}
/// The walls of the four arms of the cross, over the corners that end first.
fn notches(k: &mut Kit, r: [f64; 4], c: V2, f: [i32; 2]) {
    let ([x0, y0, x1, y1], [a, b]) = (r, c);
    let ring = [[x0 + a, y0], [x1 - a, y0], [x1 - a, y0 + b], [x1, y0 + b], [x1, y1 - b], [x1 - a, y1 - b], [x1 - a, y1], [x0 + a, y1], [x0 + a, y1 - b], [x0, y1 - b], [x0, y0 + b], [x0 + a, y0 + b]];
    let ss = sides(&ring);
    let (z0, z, z1) = (k.z(f[0]), k.z(f[1]), k.z(f[1]) + PAR);
    for s in [1, 2, 4, 5, 7, 8, 10, 11].map(|i| ss[i]) {
        let n = (s.l / PITCH).round().max(1.0) as usize;
        let cols = columns([0.0, s.l], n);
        let rows = k.rows(f[0], f[1], ROW[0], ROW[1]);
        arched(k, &s, [0.0, s.l], [z0, z], &cols, &rows);
        k.quad(&s, if k.m.l == 2 { "WallF" } else { "Wall" }, [0.0, s.l], [z, z1], 0.0);
        if k.m.near() && s.street() { for c in cols.windows(2) { let m = (c[0][1] + c[1][0]) / 2.0; k.bx(&s, "Rib", [m - 0.10, m + 0.10], [0.0, 0.11], [z0, z1 - 0.16], "kb") } }
        let far = k.m.l == 2;
        if !far { for u in [[s.u0(OUT), 0.26], [s.l - 0.26, s.u1(OUT)]] { k.pier(&s, "Rib", u, [0.0, OUT], [z0, z1 - 0.16], false) } }
        let (t, e, top) = (0.32, 0.06 + OUT, z1 + if far { 0.0 } else { 0.10 });
        if !far { k.quad(&s, "Cap", s.span(e), [z1 - 0.16, top], e) }
        k.strip(&s, "Cap", None, -t, if far { 0.0 } else { e }, top, true);
        let q = s.span(-t);
        k.m.quad("Wall", s.at(q[1], -t, z), s.at(q[0], -t, z), s.at(q[0], -t, top), s.at(q[1], -t, top));
    }
}
/// The street floors: one block of stone with a wide flat arch under every strip. 1: a lobby; 2: shops; 3: an open arcade with
/// shops behind it. Returns the height the strips start from.
fn foot(k: &mut Kit, ax: &[Axis; 2], lot: Lot, base: i32) -> f64 {
    let (w, d) = (ax[0].l / 2.0, ax[1].l / 2.0);
    let ring = block([-w, -d, w, d], 0.0);
    let ss = sides(&ring);
    let zb = k.z(base) - 0.10;
    if lot.raised { return k.z(base) }
    let open = lot.ground == 3 && w.min(d) > 5.5;
    let top = zb - 0.70;
    let deep = 0.62;
    let mut arcade: Vec<(Side, Vec<Hole>)> = vec![];
    for (i, s) in ss.iter().enumerate() {
        let v = ax[i % 2].cut(0);
        let u = s.span(FOOT);
        if !s.street() {
            let cols: Vec<V2> = v.iter().flat_map(|q| columns(q.0, q.1)).collect();
            let rows = [vec![[1.4, GH - 0.9]], k.rows(1, base, 0.40, 2.9)].concat();
            k.windows(s, &Grid { mat: "Base", u, z: [0.0, zb], w: FOOT, cols: &cols, rows: &rows, win: &WIN_, ..GRID });
            continue;
        }
        // an opening under every strip; two where one strip is the whole front
        let mut c: Vec<V2> = v.iter().enumerate().map(|(i, q)| [q.0[0] + if i == 0 { 0.85 } else { 0.42 }, q.0[1] - if i + 1 == v.len() { 0.85 } else { 0.42 }]).collect();
        if c.len() == 1 && c[0][1] - c[0][0] > 3.6 { c = split(&c, 2, 1.0) }
        let mid = if s.main() { c.len() / 2 } else { usize::MAX };
        let sill = if lot.ground == 1 { k.m.pick(0.55, 0.55, 0.8) } else { 0.0 };
        let holes: Vec<Hole> = c.iter().enumerate().map(|(i, u)| Hole { u: *u, z: [if i == mid || open { 0.0 } else { sill }, top], arch: ((u[1] - u[0]) * 0.22).min(1.05) }).collect();
        let y = GH - 0.45;
        for (i, h) in holes.iter().enumerate() {
            let own = [if i == 0 { u[0] } else { (holes[i - 1].u[1] + h.u[0]) / 2.0 }, if i + 1 == holes.len() { u[1] } else { (h.u[1] + holes[i + 1].u[0]) / 2.0 }];
            if open && k.m.mid() { front(k, s, own, zb, h, deep); continue }
            let shop = lot.ground == 2 && i != mid && base > 1;
            let rows = if base > 1 { [vec![[if i == mid { 3.75 } else { 0.55 }, y + 0.12]], k.rows(1, base, 0.22, 3.0)].concat() } else { vec![[if i == mid { 3.7f64.min(top - 0.6) } else { 0.55 }, top]] };
            let glass = if lot.ground == 1 || i == mid { "Lobby" } else { "Shop" };
            let win = Win { panes: Panes::Leaves(((h.w() / 1.15).round() as u8).clamp(2, 5)), frame: "Bronze", bar: 0.08, sill: if lot.ground == 1 { "Base" } else { "" }, glass, ..WIN };
            k.tall(s, &Tall { mat: "Base", back: "Bronze", u: own, z: [0.0, zb], w: FOOT, deep, low: if shop { y } else { 0.0 }, win: &win }, &[*h], &rows);
            if shop {
                if !k.m.mid() { k.quad(s, "Shop", h.u, [0.0, y - 0.6], FOOT - 0.25) }
                k.shop(s, &hole(h.u, 0.0, y), FOOT, "Base", &Shop { frame: "Bronze", foot: "Foot", board: "Board", awning: "Awning", deep, pane: 1.35, ..SHOP }, Some(if h.w() < 3.4 { 0.5 } else if i % 2 == 0 { 0.2 } else { 0.8 }));
            } else if lot.ground == 2 && i != mid { k.door(s, [h.mid() - 0.6, h.mid() + 0.6], 0.0, 2.7, FOOT - deep + 0.14, "Bronze", "Shop", 1); k.bx(s, "Board", h.u, [FOOT - deep, FOOT - deep + 0.14], [2.95, 3.5], "klr") }
            if i == mid { door(k, s, h, FOOT - deep, FOOT) }
        }
        if open { arcade.push((*s, holes.clone())) }
        // the stones at the foot of the piers, and the line the arches spring from
        if k.m.mid() { let mut x = s.u0(FOOT); for h in holes.iter().map(|h| h.u).chain([[s.u1(FOOT), 0.0]]) { let e = |u: f64, o: f64| if u < 0.0 { s.u0(o) } else if u > s.l { s.u1(o) } else { u }; let o = FOOT + 0.07; k.bx(s, "Foot", [e(x, o), e(h[0], o)], [FOOT, o], [0.0, 0.70], "kb"); if h[1] == 0.0 { break } x = h[1] } }
    }
    if !arcade.is_empty() && k.m.mid() { gallery(k, [-w, -d, w, d], top, deep, &arcade) }
    let z = k.ledge(&ss, "Cap", zb, FOOT, &[[0.16, 0.12], [0.20, 0.26], [0.12, 0.34]]);
    // (it goes on into the joints)
    if k.m.mid() { for s in &ss { k.strip(s, "Cap", None, -BACK - 0.05, FOOT, z, true) } }
    z
}
/// The way in: a bronze doorway in the arch, a thin marquee and a pair of lamps.
fn door(k: &mut Kit, s: &Side, h: &Hole, back: f64, face: f64) {
    let half = (h.w() / 2.0 - 0.12).min(1.45);
    let z = 3.75f64.min(h.z[1] - h.arch - 0.05);
    k.doorway(s, h.mid(), half, back, z, 0.26, "Bronze");
    // (glass beside it down to the pavement)
    if k.m.mid() { for u in [[h.u[0] + 0.05, h.mid() - half - 0.05], [h.mid() + half + 0.05, h.u[1] - 0.05]] { if u[1] - u[0] > 0.3 { k.pane(s, "Lobby", u, [0.25, z - 0.1], back + 0.02, 0.0) } } }
    k.marquee(s, [h.u[0] - 0.25, h.u[1] + 0.25], face, z + 0.12, 1.45, 0.26, "Bronze");
    if k.m.near() { k.lamps(s, &[h.u[0] - 0.36, h.u[1] + 0.36], face, 2.2) }
}
/// A bay of the arcade's front: a wall with an open arch in it.
fn front(k: &mut Kit, s: &Side, u: V2, zb: f64, h: &Hole, deep: f64) {
    let (w, back) = (FOOT, FOOT - deep);
    let n = k.m.pick(10, 6, 4);
    let a = arc(h.u, h.z[1], h.arch, n);
    let spring = h.z[1] - h.arch;
    k.panel(s, "Base", u, [0.0, zb], w, &[hole(h.u, 0.0, h.z[1])]);
    for (x, p) in [(h.u[0], &a[..=n / 2]), (h.u[1], &a[n / 2..])] {
        let mut q = vec![s.at(x, w, h.z[1])];
        q.extend(p.iter().map(|p| s.at(p[0], w, p[1])));
        k.m.poly("Base", &q);
        let mut q = vec![s.at(x, back, h.z[1])];
        q.extend(p.iter().rev().map(|p| s.at(p[0], back, p[1])));
        k.m.poly("Base", &q);
    }
    for p in a.windows(2) { k.m.quad("Base", s.at(p[1][0], w, p[1][1]), s.at(p[0][0], w, p[0][1]), s.at(p[0][0], back, p[0][1]), s.at(p[1][0], back, p[1][1])) }
    k.cheeks(s, "Base", h.u, [back, w], [0.0, spring]);
    // the backs of the piers
    for (a, b) in [(u[0].max(s.u0(back)), h.u[0]), (h.u[1], u[1].min(s.u1(back)))] { if b > a { k.m.quad("Base", s.at(b, back, 0.0), s.at(a, back, 0.0), s.at(a, back, h.z[1]), s.at(b, back, h.z[1])) } }
}
/// What lies behind the arcade: paving, a ceiling with lamps, and shops on both sides of the way in.
fn gallery(k: &mut Kit, r: [f64; 4], top: f64, deep: f64, fronts: &[(Side, Vec<Hole>)]) {
    let far = 3.0;
    let [x0, y0, x1, y1] = r;
    let (inner, out) = (block([x0, y0 + far, x1 - far, y1], 0.0), FOOT - deep);
    let (o0, o1) = (y0 - out, x1 + out);
    // the pavement goes on under it, and a flat ceiling lies on the arches
    for p in [[x0, o0 - 0.62, o1 + 0.62, y0 + far], [x1 - far, y0 + far, o1 + 0.62, y1]] { let f = |z: f64| [[p[0], p[1], z], [p[2], p[1], z], [p[2], p[3], z], [p[0], p[3], z]]; k.m.poly("Paving", &f(0.04)); let q = f(top); k.m.poly("Cap", &[q[3], q[2], q[1], q[0]]) }
    // its two ends
    let (a, b) = (x0 + 0.5, y1 - 0.5);
    k.m.quad("Base", [a, o0, 0.0], [a, y0 + far, 0.0], [a, y0 + far, top], [a, o0, top]);
    k.m.quad("Base", [x1 - far, b, 0.0], [o1, b, 0.0], [o1, b, top], [x1 - far, b, top]);
    let ss = sides(&inner);
    for (i, (s, (_, holes))) in ss[..2].iter().zip(fronts).enumerate() {
        // (the shops stand in line with the arches)
        let by = if i == 0 { 0.0 } else { -far };
        let c: Vec<V2> = holes.iter().map(|h| [(h.u[0] + by).max(0.35), (h.u[1] + by).min(s.l - 0.35)]).collect();
        let mid = if i == 0 { c.len() / 2 } else { usize::MAX };
        let y = (GH + 0.9).min(top - 0.8);
        let hs: Vec<Hole> = c.iter().filter(|c| c[1] - c[0] > 1.3).map(|c| hole(*c, 0.0, y)).collect();
        k.panel(s, "Base", [0.0, s.l], [0.0, top], 0.0, &hs);
        for (j, h) in c.iter().enumerate() {
            if h[1] - h[0] <= 1.3 { continue }
            let h = hole(*h, 0.0, y);
            if j == mid { k.cheeks(s, "Base", h.u, [-0.35, 0.0], h.z); k.strip(s, "Base", Some(h.u), -0.35, 0.0, y, false); k.pane(s, "Lobby", h.u, h.z, -0.35, 0.05); k.doorway(s, h.mid(), (h.w() / 2.0 - 0.15).min(1.4), -0.35, 3.7, 0.26, "Bronze") }
            else { k.shop(s, &h, 0.0, "Base", &Shop { frame: "Bronze", foot: "Foot", board: "Board", awning: "", deep: 0.3, pane: 1.35, ..SHOP }, Some(if j % 2 == 0 { 0.25 } else { 0.75 })) }
            // (a lamp hangs in every bay)
            if k.m.near() { let p = s.p(h.mid(), far / 2.0 + 0.1); k.m.bx("Iron", p[0] - 0.03, p[1] - 0.03, top - 1.5, p[0] + 0.03, p[1] + 0.03, top, "tb"); k.m.bx("Glow", p[0] - 0.20, p[1] - 0.20, top - 2.1, p[0] + 0.20, p[1] + 0.20, top - 1.5, "") }
        }
    }
}
