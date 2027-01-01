//! Seating a design on a lot: the largest rectangle the lot holds, square to one of its sides, turned so that the
//! design's two best fronts (south, then east) look onto the lot's streets. Lots are rings in the town's metres
//! (east, north).
use crate::mesh::V2;
use std::collections::HashMap;
use std::f64::consts::PI;

pub fn area(p: &[V2]) -> f64 { (0..p.len()).map(|i| { let (a, b) = (p[i], p[(i + 1) % p.len()]); a[0] * b[1] - a[1] * b[0] }).sum::<f64>() / 2.0 }
pub fn inside(p: &[V2], q: V2) -> bool {
    let mut c = false;
    for i in 0..p.len() {
        let (a, b) = (p[i], p[(i + 1) % p.len()]);
        if (a[1] > q[1]) != (b[1] > q[1]) && q[0] < (b[0] - a[0]) * (q[1] - a[1]) / (b[1] - a[1]) + a[0] { c = !c }
    }
    c
}

/// A side of a lot that looks onto a street: its middle, the way it looks (radians), its length.
#[derive(Clone, Copy, Debug)]
pub struct Front { pub mid: V2, pub out: f64, pub l: f64 }
/// Where a design stands: its width and depth, its centre, its turn; the share of the lot it covers; and how much of
/// each of its four sides (south, east, north, west) is street.
#[derive(Clone, Copy, Debug, Default)]
pub struct Seat {
    pub w: f64, pub d: f64, pub x: f64, pub y: f64, pub rot: f64, pub fill: f64, pub street: [f64; 4],
    /// the plot it fills: its corners from the design's south west, counter-clockwise. Few lots are square: a design is
    /// drawn as if they were and its plan then bent to these four corners (out.rs Place::quad)
    pub quad: [V2; 4],
}

/// Every lot of a town, so that a lot's sides can be asked what is across them.
#[derive(Default)]
pub struct Lots { rings: Vec<Vec<V2>>, ids: HashMap<String, usize>, grid: HashMap<(i32, i32), Vec<usize>> }
const CELL: f64 = 40.0;

impl Lots {
    pub fn add(&mut self, id: &str, ring: &[V2]) {
        let mut r = ring.to_vec();
        if r.len() < 3 { return }
        if area(&r) < 0.0 { r.reverse() }
        let n = self.rings.len();
        let (lo, hi) = bounds(&r);
        for i in (lo[0] / CELL).floor() as i32..=(hi[0] / CELL).floor() as i32 { for j in (lo[1] / CELL).floor() as i32..=(hi[1] / CELL).floor() as i32 { self.grid.entry((i, j)).or_default().push(n) } }
        self.rings.push(r);
        self.ids.insert(id.to_string(), n);
    }
    fn taken(&self, q: V2, but: &[usize]) -> bool {
        self.grid.get(&((q[0] / CELL).floor() as i32, (q[1] / CELL).floor() as i32)).is_some_and(|v| v.iter().any(|&k| !but.contains(&k) && inside(&self.rings[k], q)))
    }
    /// The sides of a lot with no other lot against them.
    pub fn fronts(&self, id: &str) -> Vec<Front> {
        let Some(&n) = self.ids.get(id) else { return vec![] };
        self.free(&self.rings[n], &[n])
    }
    /// The same for a site put together from several lots: `ring` is its outline, and the lots inside it are its own.
    pub fn fronts_of(&self, ring: &[V2]) -> Vec<Front> {
        let mut r = ring.to_vec();
        if area(&r) < 0.0 { r.reverse() }
        let own: Vec<usize> = (0..self.rings.len()).filter(|&k| { let q = &self.rings[k]; inside(&r, middle(q)) }).collect();
        self.free(&r, &own)
    }
    fn free(&self, r: &[V2], own: &[usize]) -> Vec<Front> {
        (0..r.len()).filter_map(|i| {
            let (a, b) = (r[i], r[(i + 1) % r.len()]);
            let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
            let l = dx.hypot(dy);
            if l < 2.5 { return None }
            let o = [dy / l, -dx / l];
            let free = [0.2, 0.5, 0.8].iter().filter(|t| !self.taken([a[0] + dx * **t + o[0] * 2.2, a[1] + dy * **t + o[1] * 2.2], own)).count();
            (free >= 2).then(|| Front { mid: [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0], out: o[1].atan2(o[0]), l })
        }).collect()
    }
    pub fn ring(&self, id: &str) -> Option<&[V2]> { self.ids.get(id).map(|n| self.rings[*n].as_slice()) }
}
/// Somewhere inside a ring: the middle of its first triangle that lies in it (its corners' mean when that does).
fn middle(r: &[V2]) -> V2 {
    let n = r.len() as f64;
    let c = r.iter().fold([0.0, 0.0], |a, p| [a[0] + p[0] / n, a[1] + p[1] / n]);
    if inside(r, c) { return c }
    (0..r.len()).map(|i| { let (a, b, c) = (r[i], r[(i + 1) % r.len()], r[(i + 2) % r.len()]); [(a[0] + b[0] + c[0]) / 3.0, (a[1] + b[1] + c[1]) / 3.0] }).find(|m| inside(r, *m)).unwrap_or(c)
}
fn bounds(r: &[V2]) -> (V2, V2) {
    r.iter().fold(([f64::MAX; 2], [f64::MIN; 2]), |(a, b), p| ([a[0].min(p[0]), a[1].min(p[1])], [b[0].max(p[0]), b[1].max(p[1])]))
}

/// The largest rectangle in a ring, square to one of its sides: (area, width along the angle, depth, angle, centre).
/// It keeps clear of the plots in `taken`.
fn inscribed(r: &[V2], taken: &[[V2; 4]], worth: impl Fn(f64, f64) -> f64) -> Option<(f64, f64, f64, f64, V2)> {
    let mut best: Option<(f64, f64, f64, f64, V2)> = None;
    let mut tried: Vec<f64> = vec![];
    for i in 0..r.len() {
        let (p, q) = (r[i], r[(i + 1) % r.len()]);
        if (q[0] - p[0]).hypot(q[1] - p[1]) < 5.0 { continue }
        let a = (q[1] - p[1]).atan2(q[0] - p[0]).rem_euclid(PI / 2.0);
        if tried.iter().any(|t| (t - a).abs() < 0.004) { continue }
        tried.push(a);
        let (c, s) = (a.cos(), a.sin());
        let turned = |p: &V2| [c * p[0] + s * p[1], -s * p[0] + c * p[1]];
        let t: Vec<V2> = r.iter().map(turned).collect();
        let gone: Vec<[V2; 4]> = taken.iter().map(|q| q.map(|p| turned(&p))).collect();
        let (lo, hi) = bounds(&t);
        let step = ((hi[0] - lo[0]).max(hi[1] - lo[1]) / 96.0).max(0.4);
        let (nx, ny) = (((hi[0] - lo[0]) / step) as usize, ((hi[1] - lo[1]) / step) as usize);
        if nx < 6 || ny < 6 { continue }
        // a hair inside, so that a lot's own edge counts as in
        let at = |i: usize, n: usize, k: usize| { let v = lo[k] + i as f64 * step; if i == 0 { v + 0.02 } else if i == n { v - 0.02 } else { v } };
        let g: Vec<bool> = (0..=ny).flat_map(|j| (0..=nx).map(move |i| (i, j))).map(|(i, j)| { let p = [at(i, nx, 0), at(j, ny, 1)]; inside(&t, p) && !gone.iter().any(|q| inside(q, p)) }).collect();
        let cell = |i: usize, j: usize| g[j * (nx + 1) + i] && g[j * (nx + 1) + i + 1] && g[(j + 1) * (nx + 1) + i] && g[(j + 1) * (nx + 1) + i + 1];
        let mut h = vec![0usize; nx];
        for j in 0..ny {
            for (i, v) in h.iter_mut().enumerate() { *v = if cell(i, j) { *v + 1 } else { 0 } }
            let mut st: Vec<(usize, usize)> = vec![];
            for i in 0..=nx {
                let v = if i < nx { h[i] } else { 0 };
                let mut s0 = i;
                while let Some(&(k, hh)) = st.last() {
                    if hh < v { break }
                    st.pop();
                    s0 = k;
                    let ar = worth((i - k) as f64 * step, hh as f64 * step);
                    if best.is_none_or(|b| ar > b.0 + 1.0) {
                        let m = [lo[0] + (k + i) as f64 / 2.0 * step, lo[1] + ((j + 1) as f64 - hh as f64 / 2.0) * step];
                        best = Some((ar, (i - k) as f64 * step, hh as f64 * step, a, [c * m[0] - s * m[1], s * m[0] + c * m[1]]));
                    }
                }
                st.push((s0, v));
            }
        }
    }
    best
}

/// How far a corner may be from square, as the cosine of its angle: a building bends with its lot, a signature tower does not.
const LEAN: f64 = 0.47;
const UPRIGHT: f64 = 0.14;

/// The corners of a ring that is a plot with four corners already, but for points along its sides; none past 62 to 118 degrees.
/// Most lots and roofs are: nothing has to be looked for there.
fn plain(ring: &[V2], lean: f64) -> Option<[V2; 4]> {
    let mut r = ring.to_vec();
    while r.len() > 4 {
        // the point nearest to the line between its neighbours
        let off = |i: usize| { let (a, p, b) = (r[(i + r.len() - 1) % r.len()], r[i], r[(i + 1) % r.len()]); let (dx, dy) = (b[0] - a[0], b[1] - a[1]); (dx * (p[1] - a[1]) - dy * (p[0] - a[0])).abs() / dx.hypot(dy).max(1e-9) };
        let i = (0..r.len()).min_by(|a, b| off(*a).total_cmp(&off(*b)))?;
        if off(i) > 0.12 { return None }
        r.remove(i);
    }
    let q: [V2; 4] = r.try_into().ok()?;
    (0..4).all(|i| square(&q, i, lean)).then_some(q)
}
/// Is corner `i` of a plot (counter-clockwise) between 62 and 118 degrees, and the side after it no stub?
fn square(q: &[V2; 4], i: usize, lean: f64) -> bool {
    let (a, b, c) = (q[(i + 3) % 4], q[i], q[(i + 1) % 4]);
    let (u, v) = ([a[0] - b[0], a[1] - b[1]], [c[0] - b[0], c[1] - b[1]]);
    let (lu, lv) = (u[0].hypot(u[1]), v[0].hypot(v[1]));
    lv >= 4.0 && ((u[0] * v[0] + u[1] * v[1]) / (lu * lv).max(1e-9)).abs() <= lean && v[0] * u[1] - v[1] * u[0] > 0.0
}

/// Grows a plot inside a lot to the largest one with four corners: each corner moves on its own.
fn grow(ring: &[V2], taken: &[[V2; 4]], mut q: [V2; 4], lean: f64) -> [V2; 4] {
    let size = |q: &[V2; 4]| area(q);
    // inside with a hand's width to spare, so that a side can lie along the lot's own
    let near = |p: V2| (0..ring.len()).any(|i| {
        let (a, b) = (ring[i], ring[(i + 1) % ring.len()]);
        let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
        let t = (((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy).max(1e-9)).clamp(0.0, 1.0);
        (p[0] - a[0] - t * dx).hypot(p[1] - a[1] - t * dy) < 0.12
    });
    let ok = |q: &[V2; 4]| {
        for i in 0..4 {
            if !square(q, i, lean) { return false }
            let (b, c) = (q[i], q[(i + 1) % 4]);
            let v = [c[0] - b[0], c[1] - b[1]];
            let n = (v[0].hypot(v[1]) / 1.6).ceil() as usize;
            for k in 0..=n {
                let t = k as f64 / n as f64;
                let p = [b[0] + v[0] * t, b[1] + v[1] * t];
                if !inside(ring, p) && !near(p) || taken.iter().any(|t| inside(t, p)) { return false }
            }
        }
        // no notch of the lot reaches into it
        !ring.iter().any(|p| inside(q, *p) && !(0..4).any(|i| {
            let (a, b) = (q[i], q[(i + 1) % 4]);
            let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
            (dx * (p[1] - a[1]) - dy * (p[0] - a[0])).abs() / dx.hypot(dy) < 0.12
        }))
    };
    for step in [4.0, 2.0, 1.0, 0.5, 0.25, 0.12] {
        for _ in 0..40 {
            let mut moved = false;
            for i in 0..4 {
                let mut best = (size(&q) + 0.05 * step, q);
                for k in 0..16 {
                    let a = k as f64 * PI / 8.0;
                    let mut t = q;
                    t[i] = [q[i][0] + step * a.cos(), q[i][1] + step * a.sin()];
                    if size(&t) > best.0 && ok(&t) { best = (size(&t), t) }
                }
                // or a whole side along with its two corners
                for k in 0..16 {
                    let a = k as f64 * PI / 8.0;
                    let mut t = q;
                    for j in [i, (i + 1) % 4] { t[j] = [q[j][0] + step * a.cos(), q[j][1] + step * a.sin()] }
                    if size(&t) > best.0 && ok(&t) { best = (size(&t), t) }
                }
                if best.1 != q { q = best.1; moved = true }
            }
            if !moved { break }
        }
    }
    q
}

/// Four corners with every side drawn in by `by`.
fn shrink(q: [V2; 4], by: f64) -> [V2; 4] { inner(q, [by; 4]) }
/// The same with a measure for each side.
fn inner(q: [V2; 4], by: [f64; 4]) -> [V2; 4] {
    let side = |i: usize| { let (a, b, by) = (q[i % 4], q[(i + 1) % 4], by[i % 4]); let l = (b[0] - a[0]).hypot(b[1] - a[1]).max(1e-9); let e = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; ([a[0] - e[1] * by, a[1] + e[0] * by], e) };
    std::array::from_fn(|i| {
        let ((p, u), (r, v)) = (side(i + 3), side(i));
        let k = u[0] * v[1] - u[1] * v[0];
        if k.abs() < 1e-6 { return r }
        let t = ((r[0] - p[0]) * v[1] - (r[1] - p[1]) * v[0]) / k;
        [p[0] + u[0] * t, p[1] + u[1] * t]
    })
}

/// Seats a design in `ring` (a lot, or the player's own footprint) facing the streets `fronts`, `inset` metres from its sides.
pub fn seat(ring: &[V2], fronts: &[Front], inset: f64) -> Option<Seat> { seats(ring, fronts, inset, 1, 0.0).pop() }

/// The same for up to `most` pieces, the largest first: an L or a U is taken up by its wings. A piece after the first
/// covers at least `least` of the ring.
pub fn seats(ring: &[V2], fronts: &[Front], inset: f64, most: usize, least: f64) -> Vec<Seat> {
    let mut ring = ring.to_vec();
    if ring.len() < 3 { return vec![] }
    if area(&ring) < 0.0 { ring.reverse() }
    let whole = area(&ring);
    let (mut taken, mut out): (Vec<[V2; 4]>, Vec<Seat>) = (vec![], vec![]);
    while out.len() < most {
        let known = if taken.is_empty() { plain(&ring, LEAN) } else { None };
        let g = match known {
            Some(q) => q,
            None => {
                let Some((_, w, d, a, m)) = inscribed(&ring, &taken, |w, d| w * d) else { break };
                if !taken.is_empty() && w * d < least * whole { break }
                grow(&ring, &taken, turned(w, d, a, m), LEAN)
            }
        };
        let Some(s) = face(g, fronts, inset, area(&g) / whole) else { break };
        out.push(s);
        taken.push(g);
        if known.is_some() || taken.iter().map(|q| area(q)).sum::<f64>() > whole * (1.0 - least) { break }
    }
    out
}

/// A rectangle of w by d metres about m, its first side turned by a.
fn turned(w: f64, d: f64, a: f64, m: V2) -> [V2; 4] {
    let (c, s) = (a.cos(), a.sin());
    [[-w, -d], [w, -d], [w, d], [-w, d]].map(|[x, y]| [m[0] + (c * x - s * y) / 2.0, m[1] + (s * x + c * y) / 2.0])
}

/// What is left beside a tower on its lot is built on from this many metres on.
const STRIP: f64 = 2.8;

/// The seat of a signature tower, which stands upright on any lot: its corners are within 8 degrees of square, it is `most`
/// metres long at the most and `ratio` times as long as it is wide. On a larger lot its front stays on the street, at the
/// corner where there is one, and low wings of it stand on the rest (`wings`). A strip too thin for one goes to the tower.
pub fn tower(ring: &[V2], fronts: &[Front], inset: f64, most: f64, ratio: f64) -> Option<Seat> {
    let mut ring = ring.to_vec();
    if ring.len() < 3 { return None }
    if area(&ring) < 0.0 { ring.reverse() }
    let cut = |w: f64, d: f64| { let (w, d) = (w.min(most), d.min(most)); (w.min(d * ratio), d.min(w * ratio)) };
    let g = plain(&ring, UPRIGHT).or_else(|| {
        let (_, w, d, a, m) = inscribed(&ring, &[], |w, d| { let (w, d) = cut(w, d); w * d })?;
        Some(grow(&ring, &[], turned(w, d, a, m), UPRIGHT))
    })?;
    let mut s = face(g, fronts, inset, area(&g) / area(&ring))?;
    let (w, d) = cut(s.w, s.d);
    let whole = |cut: f64, all: f64| if all - cut < STRIP { all } else { cut };
    let (w, d) = (whole(w, s.w), whole(d, s.d));
    if w < s.w || d < s.d {
        let (q, u, v) = (s.quad, w / s.w, d / s.d);
        // (between two neighbours it stands in the middle where a wing fits on either side of it, else at one end)
        let x = if s.street[1] > 4.0 { 1.0 - u } else if s.w - w < 2.0 * STRIP { 0.0 } else { (1.0 - u) / 2.0 };
        let at = |x: f64, y: f64| -> V2 { std::array::from_fn(|k| (q[0][k] * (1.0 - x) + q[1][k] * x) * (1.0 - y) + (q[3][k] * (1.0 - x) + q[2][k] * x) * y) };
        s.quad = [at(x, 0.0), at(x + u, 0.0), at(x + u, v), at(x, v)];
        let m = at(x + u / 2.0, v / 2.0);
        s = Seat { w, d, x: m[0], y: m[1], fill: area(&s.quad) / area(&ring), ..s };
    }
    Some(s)
}

/// What a plot leaves free of its ring, in pieces of `least` m2 and more, each `slim` metres wide or more. The first side
/// of a piece lies along the plot.
pub fn rest(ring: &[V2], q: &[V2; 4], least: f64, slim: f64) -> Vec<Vec<V2>> { rest_by(ring, q, least, slim, [0, 1, 2, 3]) }
/// The same with the plot's sides in another order: what lies past two of them goes to the first.
fn rest_by(ring: &[V2], q: &[V2; 4], least: f64, slim: f64, order: [usize; 4]) -> Vec<Vec<V2>> {
    let mut ring = ring.to_vec();
    if ring.len() < 3 { return vec![] }
    if area(&ring) < 0.0 { ring.reverse() }
    let side = |i: usize| { let (a, b) = (q[i], q[(i + 1) % 4]); let l = (b[0] - a[0]).hypot(b[1] - a[1]).max(1e-9); let n = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; (n, a[0] * n[0] + a[1] * n[1]) };
    let mut out = vec![];
    for i in 0..4 {
        // past side i, and not past the sides before it
        let (n, c) = side(order[i]);
        let mut p = half(&ring, [-n[0], -n[1]], -c);
        for j in 0..i { let (n, c) = side(order[j]); p = half(&p, n, c) }
        for mut p in bulging(p, 3) {
            let off = |k: usize| { let (a, b) = (p[k], p[(k + 1) % p.len()]); ((a[0] + b[0]) / 2.0 * n[0] + (a[1] + b[1]) / 2.0 * n[1] - c).abs() };
            if let Some(k) = (0..p.len()).min_by(|a, b| off(*a).total_cmp(&off(*b))) { p.rotate_left(k) }
            if p.len() > 2 && area(&p) >= least && width(&p) >= slim { out.push(p) }
        }
    }
    out
}
/// A leg of an L, a T or a U that the design builds on too (wing.rs): its corners in the town, the first two on the side of the
/// plot it stands against, and which of its other sides is its front.
#[derive(Clone, Copy, Debug)]
pub struct Wing { pub quad: [V2; 4], pub front: usize }
/// The narrowest leg that is built on, along the plot, and the least one stands out of it, in metres; and how much of its piece
/// of the lot it has to cover: a pointed corner makes no part of a building and is planted.
const LEG: f64 = 6.8;
const OUT: f64 = 2.5;
const WHOLE: f64 = 0.7;

/// What a plot leaves free of its ring: the legs that are built on, each `inset` in from the lot's sides, and the rest of it
/// in pieces, which is planted (see `rest`).
pub fn wings(ring: &[V2], q: &[V2; 4], fronts: &[Front], inset: f64) -> (Vec<Wing>, Vec<Vec<V2>>) {
    let cut = |order: [usize; 4]| {
        let (mut out, mut yards) = (vec![], vec![]);
        for p in rest_by(ring, q, 10.0, 1.6, order) {
            match leg(&p, fronts, inset) {
                Some(w) => { yards.extend(rest(&p, &w.quad, 16.0, 2.6)); out.push(w) }
                None => if area(&p) >= 16.0 && width(&p) >= 2.6 { yards.push(p) }
            }
        }
        (out, yards)
    };
    let first = cut([0, 1, 2, 3]);
    if first.0.iter().all(|w| w.along(q) > BESIDE) { return first }
    // A leg that stands mostly past the end of the plot has little to stand against: the corners go to other sides then, as
    // leaves the most ground to legs along the plot, or along one of those.
    let stood = |(legs, _): &(Vec<Wing>, Vec<Vec<V2>>)| {
        let main: Vec<bool> = legs.iter().map(|w| w.along(q) > BESIDE).collect();
        (0..legs.len()).filter(|i| main[*i] || (0..legs.len()).any(|k| main[k] && legs[*i].along(&legs[k].quad) > BESIDE - 0.1)).map(|i| area(&legs[i].quad)).sum::<f64>()
    };
    let mut best = (stood(&first), first);
    for n in 1..24usize {
        let (mut left, mut n) = (vec![0, 1, 2, 3], n);
        let order: [usize; 4] = std::array::from_fn(|i| { let k = n % (4 - i); n /= 4 - i; left.remove(k) });
        let other = cut(order);
        let m2 = stood(&other);
        if m2 > best.0 + 1.0 { best = (m2, other) }
    }
    best.1
}
/// How much of its first side a leg has along the plot, so that it is one building with it.
const BESIDE: f64 = 0.6;
impl Wing {
    /// How much of the line it stands on runs along a side of this plot.
    pub fn along(&self, q: &[V2; 4]) -> f64 {
        let (a, b) = (self.quad[0], self.quad[1]);
        let l = (b[0] - a[0]).hypot(b[1] - a[1]).max(1e-9);
        let u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
        let on = q.map(|p| { let v = [p[0] - a[0], p[1] - a[1]]; [v[0] * u[0] + v[1] * u[1], v[0] * u[1] - v[1] * u[0]] });
        (0..4).map(|i| { let (a, b) = (on[i], on[(i + 1) % 4]); if a[1].abs().max(b[1].abs()) < 1.5 { (a[0].max(b[0]).min(l) - a[0].min(b[0]).max(0.0)).max(0.0) / l } else { 0.0 } }).fold(0.0, f64::max)
    }
}
/// The largest plot with four corners in a piece that bulges everywhere and has its first side along the main plot, if there
/// is room for a leg in it.
fn leg(p: &[V2], fronts: &[Front], inset: f64) -> Option<Wing> {
    let (a, b) = (p[0], p[1]);
    let l = (b[0] - a[0]).hypot(b[1] - a[1]);
    if l < LEG { return None }
    let u = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    let on = |q: V2| [(q[0] - a[0]) * u[0] + (q[1] - a[1]) * u[1], (q[1] - a[1]) * u[0] - (q[0] - a[0]) * u[1]];
    let back = |q: V2| [a[0] + q[0] * u[0] - q[1] * u[1], a[1] + q[0] * u[1] + q[1] * u[0]];
    let t: Vec<V2> = p.iter().map(|q| on(*q)).collect();
    // how far it reaches from the plot at `s` metres along it
    let deep = |s: f64| (0..t.len()).filter_map(|i| { let (a, b) = (t[i], t[(i + 1) % t.len()]); ((a[0] - s) * (b[0] - s) <= 0.0 && (a[0] - b[0]).abs() > 1e-9).then(|| a[1] + (b[1] - a[1]) * (s - a[0]) / (b[0] - a[0])) }).fold(0.0, f64::max);
    let mut best = (0.0, [[0.0; 2]; 4]);
    let whole = tidy(t.clone());
    if whole.len() == 4 {
        let i = (0..4).min_by(|i, j| (whole[*i][1].abs() + whole[(i + 1) % 4][1].abs()).total_cmp(&(whole[*j][1].abs() + whole[(j + 1) % 4][1].abs()))).unwrap();
        let q: [V2; 4] = std::array::from_fn(|k| whole[(i + k) % 4]);
        let lean = |i: usize| { let (a, b, c) = (q[(i + 3) % 4], q[i], q[(i + 1) % 4]); let (u, v) = ([a[0] - b[0], a[1] - b[1]], [c[0] - b[0], c[1] - b[1]]); ((u[0] * v[0] + u[1] * v[1]) / (u[0].hypot(u[1]) * v[0].hypot(v[1])).max(1e-9)).abs() };
        if (0..4).all(|i| lean(i) <= LEAN) { best = (area(&q), q) }
    }
    if best.0 == 0.0 {
        const N: usize = 40;
        let at = |k: usize| 0.01 + (l - 0.02) * k as f64 / N as f64;
        let d: Vec<f64> = (0..=N).map(|k| deep(at(k))).collect();
        for i in 0..N { for j in i + 1..=N {
            let w = at(j) - at(i);
            if w < LEG { continue }
            // (its far side leans no more than a design does)
            let (x, y) = (d[i].min(d[j] + 0.5 * w), d[j].min(d[i] + 0.5 * w));
            let ar = w * (x + y) / 2.0;
            if ar > best.0 + 0.5 { best = (ar, [[at(i), 0.0], [at(j), 0.0], [at(j), y], [at(i), x]]) }
        } }
        let q = best.1;
        if best.0 > 0.0 && q[2][1].min(q[3][1]) >= 4.0 { let g = grow(&t, &[], q, LEAN); if g[0][1].abs().max(g[1][1].abs()) < 0.3 { best.1 = g } }
    }
    let q = best.1;
    if best.0 < WHOLE * area(p) || (q[2][1] + q[3][1]) / 2.0 < OUT || q[2][1].min(q[3][1]) < 1.5 || q[1][0] - q[0][0] < LEG { return None }
    let q = inner(q.map(back), [0.0, inset, inset, inset]);
    if q.iter().any(|p| !p[0].is_finite()) { return None }
    let sees = |i: usize| { let (p, r) = (q[i % 4], q[(i + 1) % 4]); let ang = (-(r[0] - p[0])).atan2(r[1] - p[1]); if i % 4 == 0 { 0.0 } else { fronts.iter().map(|f| f.l * (f.out - ang).cos().max(0.0).powi(4)).sum::<f64>() } };
    // (away from the plot where no side of it is a street)
    let worth = |i: usize| sees(i) + 0.4 * sees(i + 1) + if i == 2 { 0.02 } else { 0.0 };
    Some(Wing { quad: q, front: (1..4).max_by(|i, j| worth(*i).total_cmp(&worth(*j))).unwrap() })
}
/// The part of an outline on the near side of a line: where p . n <= c.
fn half(p: &[V2], n: V2, c: f64) -> Vec<V2> {
    let at = |q: V2| q[0] * n[0] + q[1] * n[1] - c;
    let mut out: Vec<V2> = vec![];
    for i in 0..p.len() {
        let (a, b) = (p[i], p[(i + 1) % p.len()]);
        let (u, v) = (at(a), at(b));
        if u <= 0.0 { out.push(a) }
        if (u < 0.0 && v > 0.0) || (u > 0.0 && v < 0.0) { let t = u / (u - v); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]) }
    }
    out
}
/// An outline in pieces that bulge everywhere: cut at the corner that reaches in most, along the line of one of its two
/// sides (the one that leaves the largest piece), and each half again.
fn bulging(p: Vec<V2>, deep: u8) -> Vec<Vec<V2>> {
    let p = tidy(p);
    if p.len() < 3 { return vec![] }
    let k = p.len();
    let dent = |i: usize| { let (a, b, c) = (p[(i + k - 1) % k], p[i], p[(i + 1) % k]); ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])) / (c[0] - a[0]).hypot(c[1] - a[1]).max(1e-9) };
    let i = (0..k).max_by(|a, b| dent(*a).total_cmp(&dent(*b))).unwrap();
    if dent(i) < 0.3 { return vec![p] }
    if deep == 0 { return vec![] }
    let cut = |a: V2, b: V2| {
        let l = (b[0] - a[0]).hypot(b[1] - a[1]).max(1e-9);
        let n = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
        let c = p[i][0] * n[0] + p[i][1] * n[1];
        let mut out = bulging(half(&p, n, c), deep - 1);
        out.extend(bulging(half(&p, [-n[0], -n[1]], -c), deep - 1));
        out
    };
    let most = |v: &Vec<Vec<V2>>| v.iter().map(|q| area(q)).fold(0.0, f64::max);
    let (a, b) = (cut(p[(i + k - 1) % k], p[i]), cut(p[i], p[(i + 1) % k]));
    if most(&a) >= most(&b) { a } else { b }
}
/// Without the points that lie on top of the next one or along its sides.
fn tidy(mut p: Vec<V2>) -> Vec<V2> {
    let mut i = 0;
    while p.len() > 3 && i < p.len() {
        let (a, b, c) = (p[(i + p.len() - 1) % p.len()], p[i], p[(i + 1) % p.len()]);
        let l = (c[0] - a[0]).hypot(c[1] - a[1]).max(1e-9);
        if (b[0] - a[0]).hypot(b[1] - a[1]) < 0.15 || ((c[0] - a[0]) * (b[1] - a[1]) - (c[1] - a[1]) * (b[0] - a[0])).abs() / l < 0.05 { p.remove(i); i = 0 } else { i += 1 }
    }
    p
}
/// The least distance between two parallels that hold an outline.
fn width(p: &[V2]) -> f64 {
    (0..p.len()).map(|i| {
        let (a, b) = (p[i], p[(i + 1) % p.len()]);
        let l = (b[0] - a[0]).hypot(b[1] - a[1]).max(1e-9);
        let n = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
        let d = p.iter().map(|q| (q[0] - a[0]) * n[0] + (q[1] - a[1]) * n[1]);
        d.clone().fold(f64::MIN, f64::max) - d.fold(f64::MAX, f64::min)
    }).fold(f64::MAX, f64::min)
}
/// A plot's seat: which way round a design stands on it.
fn face(g: [V2; 4], fronts: &[Front], inset: f64, fill: f64) -> Option<Seat> {
    let a = (g[1][1] - g[0][1]).atan2(g[1][0] - g[0][0]);
    let g = shrink(g, inset);
    if g.iter().any(|p| !p[0].is_finite()) || area(&g) < 20.0 { return None }
    let len = |i: usize| (g[(i + 1) % 4][0] - g[i][0]).hypot(g[(i + 1) % 4][1] - g[i][1]);
    let (w, d) = ((len(0) + len(2)) / 2.0, (len(1) + len(3)) / 2.0);
    let m = [(g[0][0] + g[1][0] + g[2][0] + g[3][0]) / 4.0, (g[0][1] + g[1][1] + g[2][1] + g[3][1]) / 4.0];
    // the way each side really looks
    let out = |i: usize| { let (p, q) = (g[i % 4], g[(i + 1) % 4]); (-(q[0] - p[0])).atan2(q[1] - p[1]) };
    // how squarely a side that looks towards `ang` meets the streets
    let sees = |ang: f64| fronts.iter().map(|f| f.l * (f.out - ang).cos().max(0.0).powi(4)).sum::<f64>();
    let mut best = (f64::MIN, Seat::default());
    for q in 0..4 {
        let rot = a + q as f64 * PI / 2.0;
        let (ww, dd) = if q % 2 == 0 { (w, d) } else { (d, w) };
        let st = [sees(out(q)), sees(out(q + 1)), sees(out(q + 2)), sees(out(q + 3))];
        let s = st[0] + 0.72 * st[1] - 0.05 * (st[2] + st[3]);
        if s > best.0 + 0.01 { best = (s, Seat { w: ww, d: dd, x: m[0], y: m[1], rot, fill, street: st, quad: [g[q], g[(q + 1) % 4], g[(q + 2) % 4], g[(q + 3) % 4]] }) }
    }
    Some(best.1)
}

#[cfg(test)]
mod tests {
    use super::*;
    /// How far a point stands outside a ring, in metres.
    fn off(r: &[V2], p: V2) -> f64 {
        if inside(r, p) { return 0.0 }
        (0..r.len()).map(|i| {
            let (a, b) = (r[i], r[(i + 1) % r.len()]);
            let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
            let t = (((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)).clamp(0.0, 1.0);
            (p[0] - a[0] - dx * t).hypot(p[1] - a[1] - dy * t)
        }).fold(f64::MAX, f64::min)
    }
    #[test]
    fn a_corner_lot_faces_both_streets() {
        // two lots side by side in a block: the left one has street to the south, west and north
        let mut l = Lots::default();
        l.add("a", &[[0.0, 0.0], [20.0, 0.0], [20.0, 30.0], [0.0, 30.0]]);
        l.add("b", &[[20.0, 0.0], [40.0, 0.0], [40.0, 30.0], [20.0, 30.0]]);
        assert_eq!(l.fronts("a").len(), 3);
        let s = seat(l.ring("a").unwrap(), &l.fronts("a"), 0.0).unwrap();
        assert!((s.w * s.d - 600.0).abs() < 25.0 && s.fill > 0.95, "{s:?}");
        // its south side (-y of the design) and its east side (+x) are streets
        assert!(s.street[0] > 15.0 && s.street[1] > 15.0, "{s:?}");
    }
    #[test]
    fn a_skewed_lot_is_filled_to_its_sides() {
        let lot = [[0.0, 0.0], [24.0, 3.0], [27.0, 34.0], [2.0, 30.0]];
        let t = std::time::Instant::now();
        let s = seat(&lot, &[], 0.0).unwrap();
        println!("{s:?} {:?}", t.elapsed());
        assert!(s.fill > 0.97, "{s:?}");
    }
    #[test]
    fn an_odd_lot_holds_a_smaller_block() {
        let s = seat(&[[0.0, 0.0], [30.0, 0.0], [0.0, 30.0]], &[], 0.0).unwrap();
        assert!(s.fill > 0.50 && s.fill < 0.80, "{s:?}");
    }
    #[test]
    fn a_tower_stands_upright_on_the_street() {
        // on a lot of its own size it fills it
        let s = tower(&[[0.0, 0.0], [30.0, 0.0], [30.0, 40.0], [0.0, 40.0]], &[], 0.0, 56.0, 2.6).unwrap();
        assert!(s.fill > 0.99 && (s.w - 30.0).abs() + (s.d - 40.0).abs() < 0.1, "{s:?}");
        // on a long block it is as long as it can be, at the corner, and its front stays on the street
        let mut l = Lots::default();
        l.add("a", &[[0.0, 0.0], [120.0, 0.0], [120.0, 40.0], [0.0, 40.0]]);
        l.add("b", &[[0.0, 40.0], [120.0, 40.0], [120.0, 80.0], [0.0, 80.0]]);
        l.add("c", &[[-40.0, 0.0], [0.0, 0.0], [0.0, 40.0], [-40.0, 40.0]]);
        let s = tower(l.ring("a").unwrap(), &l.fronts("a"), 0.0, 56.0, 2.6).unwrap();
        assert!(s.w <= 56.01 && s.d <= 56.01, "{s:?}");
        assert!(s.quad.iter().any(|p| p[0] > 119.9 && p[1] < 0.1), "{s:?}");
        // on an L it takes the squarer part, and nowhere does it lean
        let s = tower(&[[0.0, 0.0], [90.0, 0.0], [90.0, 14.0], [30.0, 14.0], [30.0, 32.0], [0.0, 32.0]], &[], 0.0, 56.0, 2.6).unwrap();
        assert!(s.w.min(s.d) > 28.0, "{s:?}");
        for lot in [vec![[0.0, 0.0], [24.0, 0.0], [38.0, 30.0], [14.0, 30.0]], vec![[0.0, 0.0], [40.0, 0.0], [20.0, 36.0]], vec![[0.0, 0.0], [46.0, 4.0], [40.0, 34.0], [-6.0, 28.0]]] {
            let s = tower(&lot, &[], 0.0, 56.0, 2.6).unwrap();
            assert!((0..4).all(|i| square(&s.quad, i, 0.16)), "it leans: {s:?}");
            assert!(s.quad.iter().all(|p| off(&lot, *p) < 0.3), "it stands past its lot: {s:?}");
            assert!(s.fill > 0.4, "{s:?}");
        }
    }
    #[test]
    fn a_roof_with_wings_is_taken_up_by_them() {
        // an L of 30 x 40 m whose wings are 12 m deep, and a U round a court
        let l = seats(&[[0.0, 0.0], [30.0, 0.0], [30.0, 12.0], [12.0, 12.0], [12.0, 40.0], [0.0, 40.0]], &[], 0.0, 3, 0.10);
        assert_eq!(l.len(), 2, "{l:?}");
        assert!(l.iter().map(|s| s.fill).sum::<f64>() > 0.97, "{l:?}");
        let u = seats(&[[0.0, 0.0], [40.0, 0.0], [40.0, 30.0], [28.0, 30.0], [28.0, 12.0], [12.0, 12.0], [12.0, 30.0], [0.0, 30.0]], &[], 0.0, 3, 0.10);
        assert_eq!(u.len(), 3, "{u:?}");
        assert!(u.iter().map(|s| s.fill).sum::<f64>() > 0.97, "{u:?}");
        // and a plain one by one piece
        assert_eq!(seats(&[[0.0, 0.0], [30.0, 0.0], [30.0, 6.0], [30.0, 12.0], [0.0, 12.0]], &[], 0.0, 3, 0.10).len(), 1);
    }
    #[test]
    fn an_assembled_site_has_no_side_against_its_own_lots() {
        let mut l = Lots::default();
        for (id, x) in [("a", 0.0), ("b", 10.0), ("c", 20.0)] { l.add(id, &[[x, 0.0], [x + 10.0, 0.0], [x + 10.0, 30.0], [x, 30.0]]) }
        let f = l.fronts_of(&[[0.0, 0.0], [20.0, 0.0], [20.0, 30.0], [0.0, 30.0]]);
        assert_eq!(f.len(), 3, "the street, the back and the west side are free; lot c is against the east side");
    }
}
