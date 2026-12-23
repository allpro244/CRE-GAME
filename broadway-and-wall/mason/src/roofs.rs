//! ROOFTOPS: a whole layout for a flat roof of any size, made to be read from above. z = 0 is the roof surface, the
//! free tray is w by d. The players look from the south east, so the lift house stands somewhere along the back (north)
//! edge; what is left is one main area, that carries the plan, and smaller ones beside it.
//!
//! NO TWO ALIKE. A recipe carries a number, "pool:4711" (the city gives each building its own); "pool" alone is number 0.
//! The number draws, each on its own (`Look`): one of the recipe's plans (`PLANS`), which way it is mirrored and turned,
//! the palette (mats/roof.txt), the lift house's form, cladding and place, the floor, the planting along the edges, the
//! trees. The same number gives the same look on a roof of any size.
//!
//! HOW A PLAN IS DRAWN. In a frame of its own (`set`): the middle of its area is 0,0 and its longer side runs along x, so
//! a plan is written once and mirrored or turned by the frame. Chance comes from `dice(a, b)`, seeded by where a piece
//! stands: a piece one level of detail leaves out never moves another. Leaves seen from afar wear their "~" tone.
//! What an ordinary roof has is in roofs/plain.rs.
mod plain;
mod yard;
pub use yard::yard;
use crate::mesh::*;
use crate::pyrand::Rand;
use std::f64::consts::PI;

pub const RECIPES: [&str; 13] = ["garden", "pool", "court", "farm", "solar", "cafe", "plant", "lights", "old", "mid", "late", "works", "home"];
/// How many plans each special recipe has.
pub const PLANS: [(&str, usize); 6] = [("garden", 8), ("pool", 8), ("court", 7), ("farm", 7), ("solar", 7), ("cafe", 7)];
const Z: f64 = 0.06;
type Box4 = [f64; 4]; // x0, y0, x1, y1

struct R { m: Mesh, rnd: Rand, seed: u64, x0: f64, y0: f64, x1: f64, y1: f64, w: f64, d: f64, s: f64, small: bool, core: Box4, look: Look }

/// What the number decides for the whole roof, whatever its size.
#[derive(Clone, Copy, Default)]
struct Look { plan: usize, turn: usize, place: usize, house: usize, clad: usize, lid: usize, edge: usize, rim: usize, tree: usize, tree2: usize, floor: usize, shade: usize, accent: f64 }

fn mix(v: u64) -> u64 {
    let v = v.wrapping_add(0x9e37_79b9_7f4a_7c15);
    let v = (v ^ (v >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    let v = (v ^ (v >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    v ^ (v >> 31)
}
/// A small stream of chance for one piece.
struct Dice(u64);
impl Dice {
    fn f(&mut self) -> f64 { self.0 = mix(self.0); (self.0 >> 11) as f64 / (1u64 << 53) as f64 }
    fn u(&mut self, a: f64, b: f64) -> f64 { a + (b - a) * self.f() }
    fn n(&mut self, k: usize) -> usize { ((self.f() * k as f64) as usize).min(k.max(1) - 1) }
    fn of<T: Copy>(&mut self, s: &[T]) -> T { s[self.n(s.len())] }
}

pub fn layout(w: f64, d: f64, recipe: &str, level: u8) -> Mesh {
    let (recipe, seed) = recipe.split_once(':').unwrap_or((recipe, "0"));
    // "pool:4711:2" asks for plan 2 whatever the number says
    let (seed, plan) = seed.split_once(':').map_or((seed, None), |(s, p)| (s, p.parse::<usize>().ok()));
    let (mut r, pal) = begin(w, d, seed.parse().unwrap_or(0), plan, level);
    if r.w > 1.2 && r.d > 1.2 { r.build(recipe) }
    done(r, pal, level)
}
/// What a step of a player's building leaves of the roof it stands on: `out`, the outline inside the parapet, and `on`, the
/// plan of the next step. Paving in the palette of the rooftop's recipe; along the parapet low planters with a way past them
/// where it is wide enough, and here and there a small tree. Without a recipe only the paving.
pub fn terrace(out: &[V2], on: Box4, recipe: &str, level: u8) -> Mesh {
    let seed = recipe.split(':').nth(1).and_then(|n| n.parse().ok()).unwrap_or(0);
    let b = out.iter().fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |b, p| [b[0].min(p[0]), b[1].min(p[1]), b[2].max(p[0]), b[3].max(p[1])]);
    let (mut r, pal) = begin(b[2] - b[0], b[3] - b[1], seed, None, level);
    r.flat(or(r.far(), "Paver~", "Paver"), out, 0.0);
    if !recipe.is_empty() { r.strips(out, b, on) }
    done(r, pal, level)
}
/// An empty board w by d for number `seed`, and the number of its palette.
fn begin(w: f64, d: f64, seed: u64, plan: Option<usize>, level: u8) -> (R, usize) {
    let mg = 0.3;
    let mut q = Dice(mix(seed ^ 0x5eed));
    let pal = q.n(crate::mats::roof().len());
    let look = Look {
        plan: { let k = q.n(840); plan.unwrap_or(k) }, turn: q.n(8), place: q.n(3), house: q.n(7), clad: q.n(4), lid: q.n(4), edge: q.n(6), rim: q.n(4),
        tree: q.n(5), tree2: q.n(6), floor: q.n(840), shade: q.n(4), accent: q.of(&[0.12, 0.25, 0.5]),
    };
    let mut r = R {
        m: Mesh::new(level), rnd: Rand::new((w * 7.0 + d * 3.0) as i64 + (seed % 1_000_003) as i64 * 977), seed, look,
        x0: -w / 2.0 + mg, x1: w / 2.0 - mg, y0: -d / 2.0 + mg, y1: d / 2.0 - mg, w: w - 2.0 * mg, d: d - 2.0 * mg, s: 0.0, small: false, core: [0.0; 4],
    };
    r.s = r.w.min(r.d);
    r.small = r.s < 6.6 || r.w * r.d < 62.0;
    r.core = [r.x0, r.y1, r.x0, r.y1];
    (r, pal)
}
fn done(mut r: R, pal: usize, level: u8) -> Mesh {
    // Layers a finger apart could flicker from afar: there the lowest hand's breadth is drawn three times as high, and
    // what stands above it a little shorter, so that the order of everything stays as it is and the tops stay in place.
    if level == 2 { for p in r.m.pts.iter_mut() { p[2] = stretch(p[2]) } }
    for n in ["Green", "Green2", "Green3", "Pine", "Grass", "Crop", "Crop2", "Crop3", "Flower", "Flower2", "Sedum2"] { r.m.soft.push(n.into()); r.m.soft.push(format!("{n}~")); r.m.soft.push(format!("{n}=")); r.m.soft.push(format!("{n}-")); r.m.soft.push(format!("{n}+")) }
    // the names carry "r<palette>:" so that a rooftop's Green is never the building's own
    for n in r.m.mats.iter_mut().chain(r.m.soft.iter_mut()) { *n = format!("r{pal}:{n}") }
    r.m
}
fn stretch(z: f64) -> f64 {
    const T: [(f64, f64); 5] = [(0.0, 0.0), (0.16, 0.40), (0.6, 0.80), (3.0, 3.0), (99.0, 99.0)];
    if z <= 0.0 { return z }
    let i = T.iter().position(|t| z <= t.0).unwrap_or(4).max(1);
    let ((a, b), (c, d)) = (T[i - 1], T[i]);
    b + (z - a) / (c - a) * (d - b)
}
fn or<'a>(c: bool, a: &'a str, b: &'a str) -> &'a str { if c { a } else { b } }
/// The tone of a leafy thing seen from afar (mats/roof.txt): "~" for a clump or a tree with its own shadows, "=" for a row.
fn afar(m: &str) -> &'static str {
    const T: [(&str, &str); 13] = [("Green", "Green~"), ("Green2", "Green2~"), ("Green3", "Green3~"), ("Pine", "Pine~"), ("Grass", "Grass~"), ("Flower", "Flower~"), ("Flower2", "Flower2~"), ("Crop", "Crop="), ("Crop2", "Crop2="), ("Crop3", "Crop3="), ("Sedum2", "Sedum2"), ("Sedum", "Sedum~"), ("Lawn", "Lawn~")];
    T.iter().find(|t| t.0 == m).map_or("Green~", |t| t.1)
}
/// The tone of a leafy wall on a timber frame, from afar.
fn vine(m: &str) -> &'static str {
    const T: [(&str, &str); 5] = [("Green", "Green+"), ("Crop", "Crop+"), ("Green2", "Green2+"), ("Crop3", "Crop3+"), ("Green3", "Green3+")];
    T.iter().find(|t| t.0 == m).map_or("Green+", |t| t.1)
}
/// The tone of a clump at the middle level, that has less shade in it than the near one.
fn midway(m: &str) -> &'static str {
    const T: [(&str, &str); 11] = [("Green", "Green-"), ("Green2", "Green2-"), ("Green3", "Green3-"), ("Grass", "Grass-"), ("Flower", "Flower-"), ("Flower2", "Flower2-"), ("Crop", "Crop-"), ("Crop2", "Crop2-"), ("Crop3", "Crop3-"), ("Sedum2", "Sedum2"), ("Pine", "Pine")];
    T.iter().find(|t| t.0 == m).map_or("Green-", |t| t.1)
}
fn row(m: &str) -> &'static str {
    const T: [(&str, &str); 10] = [("Green", "Green="), ("Green2", "Green2="), ("Green3", "Green3="), ("Grass", "Grass="), ("Flower", "Flower="), ("Flower2", "Flower2="), ("Crop", "Crop="), ("Crop2", "Crop2="), ("Crop3", "Crop3="), ("Pine", "Pine~")];
    T.iter().find(|t| t.0 == m).map_or("Green=", |t| t.1)
}
// ---------------------------------------------------------------------- outlines (counter-clockwise rings)
/// An oval of n corners as large as the round one (few corners would shrink it); `k` turns it by steps.
fn oval(x: f64, y: f64, rx: f64, ry: f64, n: usize, k: f64) -> Vec<V2> {
    let g = (2.0 * PI / (n as f64 * (2.0 * PI / n as f64).sin())).sqrt();
    (0..n).map(|i| { let t = 2.0 * PI * (i as f64 + k) / n as f64; [x + t.cos() * rx * g, y + t.sin() * ry * g] }).collect()
}
/// A rectangle with rounded corners, k steps to a corner (few steps cut off as much as many would).
fn pill(x: f64, y: f64, hx: f64, hy: f64, r: f64, k: usize) -> Vec<V2> {
    let r = r.min(hx * 0.98).min(hy * 0.98) * (0.2146 / (1.0 - k as f64 / 2.0 * (PI / 2.0 / k as f64).sin())).sqrt();
    (0..4).flat_map(|c| (0..=k).map(move |i| {
        let t = PI / 2.0 * (c as f64 - 1.0 + (i as f64) / k as f64) + PI / 2.0 * 0.0;
        let (sx, sy) = ([1.0, 1.0, -1.0, -1.0][c], [-1.0, 1.0, 1.0, -1.0][c]);
        [x + sx * (hx - r) + t.cos() * r, y + sy * (hy - r) + t.sin() * r]
    })).collect()
}
/// A soft irregular outline.
fn blob(x: f64, y: f64, rx: f64, ry: f64, wild: f64, q: &mut Dice, n: usize) -> Vec<V2> {
    let (a, b, c) = (q.u(0.0, 6.28), q.u(0.0, 6.28), q.u(0.6, 1.0) * wild);
    oval(0.0, 0.0, 1.0, 1.0, n, 0.0).iter().map(|p| { let t = p[1].atan2(p[0]); let r = 1.0 + c * (0.17 * (2.0 * t + a).cos() + 0.12 * (3.0 * t + b).cos()); [x + p[0] * r * rx, y + p[1] * r * ry] }).collect()
}
/// A ring with every side moved out by d (in, if d < 0).
fn offset(p: &[V2], d: f64) -> Vec<V2> {
    let n = p.len();
    let u = |a: V2, b: V2| { let l = (b[0] - a[0]).hypot(b[1] - a[1]).max(1e-9); [(b[1] - a[1]) / l, -(b[0] - a[0]) / l] };
    (0..n).map(|i| {
        let (a, b, c) = (p[(i + n - 1) % n], p[i], p[(i + 1) % n]);
        let (s, t) = (u(a, b), u(b, c));
        let k = d / (1.0 + s[0] * t[0] + s[1] * t[1]).max(0.5);
        [b[0] + (s[0] + t[0]) * k, b[1] + (s[1] + t[1]) * k]
    }).collect()
}
/// What of a convex outline lies on the side of a line where p . n <= c.
fn cut(p: &[V2], n: V2, c: f64) -> Vec<V2> {
    let at = |q: V2| q[0] * n[0] + q[1] * n[1] - c;
    let mut out = vec![];
    for i in 0..p.len() {
        let (a, b) = (p[i], p[(i + 1) % p.len()]);
        let (s, t) = (at(a), at(b));
        if s <= 0.0 { out.push(a) }
        if (s < 0.0 && t > 0.0) || (s > 0.0 && t < 0.0) { out.push(lerp2(a, b, s / (s - t))) }
    }
    out
}
fn along(a: V2, b: V2) -> (V2, f64) { let l = (b[0] - a[0]).hypot(b[1] - a[1]).max(1e-9); ([(b[0] - a[0]) / l, (b[1] - a[1]) / l], l) }
fn area(p: &[V2]) -> f64 { (0..p.len()).map(|i| { let (a, b) = (p[i], p[(i + 1) % p.len()]); a[0] * b[1] - a[1] * b[0] }).sum::<f64>() / 2.0 }
/// 1 or more pieces of about `step` in `l`
fn count(l: f64, step: f64) -> usize { ((l / step).round() as i64).max(1) as usize }

impl R {
    fn dice(&self, a: f64, b: f64) -> Dice { Dice(mix(mix(self.seed ^ ((a * 500.0).round() as i64 as u64)) ^ ((b * 500.0).round() as i64 as u64).wrapping_mul(0x9e37_79b9))) }
    fn far(&self) -> bool { self.m.l == 2 }
    /// ground whose painted lines are left out from afar is that much lighter there
    fn paint<'a>(&self, m: &'a str) -> &'a str { if self.far() { match m { "CourtOut" => "CourtOut~", "CourtIn" => "CourtIn~", "Track" => "Track~", "Turf" => "Turf~", _ => m } } else { m } }
    // ------------------------------------------------------------------ frames
    /// Draws `f(self, l, b)` in the frame of area r: its middle is 0,0, its longer side runs along x and is l long. `turn`:
    /// 1 mirrors it end to end, 2 side to side, 4 lays a nearly square one the other way round.
    fn set(&mut self, r: Box4, turn: usize, f: impl FnOnce(&mut R, f64, f64)) {
        let (w, d) = (r[2] - r[0], r[3] - r[1]);
        let up = if w.min(d) / w.max(d) > 0.78 { turn & 4 != 0 } else { d > w };
        let (sx, sy) = (if turn & 1 != 0 { -1.0 } else { 1.0 }, if turn & 2 != 0 { -1.0 } else { 1.0 });
        let (cx, cy) = ((r[0] + r[2]) / 2.0, (r[1] + r[3]) / 2.0);
        let was = (self.m.pts.len(), self.m.polys.len());
        if up { f(self, d, w) } else { f(self, w, d) }
        self.shift(was, |p| { let (x, y) = (p[0] * sx, p[1] * sy); if up { [cx - y, cy + x, p[2]] } else { [cx + x, cy + y, p[2]] } }, sx * sy < 0.0);
    }
    /// Draws `f` in a frame whose 0,0,0 is at x, y, z, turned by a (radians).
    fn at(&mut self, x: f64, y: f64, z: f64, a: f64, f: impl FnOnce(&mut R)) {
        let was = (self.m.pts.len(), self.m.polys.len());
        f(self);
        let (c, s) = (a.cos(), a.sin());
        self.shift(was, |p| [x + p[0] * c - p[1] * s, y + p[0] * s + p[1] * c, z + p[2]], false);
    }
    fn shift(&mut self, was: (usize, usize), f: impl Fn(V3) -> V3, mirrored: bool) {
        for p in self.m.pts[was.0..].iter_mut() { *p = f(*p) }
        if mirrored { for i in was.1..self.m.polys.len() { let p = self.m.polys[i]; let k = p.first as usize..(p.first + p.n) as usize; self.m.pts[k.clone()].reverse(); self.m.uv[k].reverse() } }
    }
    // ------------------------------------------------------------------ flat pieces
    fn slab(&mut self, mat: &str, a: f64, b: f64, c: f64, e: f64, z: f64) {
        if c - a > 0.02 && e - b > 0.02 { let z = Z + z; self.m.quad(mat, [a, b, z], [c, b, z], [c, e, z], [a, e, z]) }
    }
    /// thin markings: paving joints, painted lines, plank stripes (gone at the far level)
    fn line(&mut self, mat: &str, a: f64, b: f64, c: f64, e: f64, z: f64) { if self.m.mid() { self.slab(mat, a, b, c, e, z) } }
    /// any flat outline at height z
    fn flat(&mut self, mat: &str, p: &[V2], z: f64) { if p.len() > 2 { let q: Vec<V3> = p.iter().map(|q| at(*q, Z + z)).collect(); self.m.poly(mat, &q) } }
    /// a flat band between two rings of as many corners
    fn band(&mut self, mat: &str, outer: &[V2], inner: &[V2], z: f64) {
        let n = outer.len();
        for i in 0..n { let j = (i + 1) % n; self.m.quad(mat, at(outer[i], Z + z), at(outer[j], Z + z), at(inner[j], Z + z), at(inner[i], Z + z)) }
    }
    /// a flat ribbon w wide along a line of points
    fn ribbon(&mut self, mat: &str, p: &[V2], w: f64, z: f64) {
        let side = |i: usize| { let (d, _) = along(p[i.saturating_sub(1)], p[(i + 1).min(p.len() - 1)]); [d[1] * w / 2.0, -d[0] * w / 2.0] };
        for i in 0..p.len().saturating_sub(1) {
            let (s, t) = (side(i), side(i + 1));
            self.m.quad(mat, at([p[i][0] + s[0], p[i][1] + s[1]], Z + z), at([p[i + 1][0] + t[0], p[i + 1][1] + t[1]], Z + z), at([p[i + 1][0] - t[0], p[i + 1][1] - t[1]], Z + z), at([p[i][0] - s[0], p[i][1] - s[1]], Z + z));
        }
    }
    /// something with walls and a flat top; seen from afar only its top, unless it is as high as a person
    fn block(&mut self, side: &str, top: &str, p: &[V2], z: f64, h: f64) {
        if !self.far() || h > 0.8 { self.m.prism(side, p, Z + z, Z + z + h, None, None) }
        self.flat(top, p, z + h);
    }
    fn disc(&mut self, mat: &str, x: f64, y: f64, r: f64, z: f64, h: f64, n: usize) {
        let p = ngon(x, y, r, n, 0.0);
        if h != 0.0 { self.m.prism(mat, &p, Z + z, Z + z + h, Some(mat), None) } else { self.flat(mat, &p, z) }
    }
    fn bx(&mut self, mat: &str, a: f64, b: f64, z0: f64, c: f64, e: f64, z1: f64, skip: &str) { self.m.bx(mat, a, b, z0, c, e, z1, skip) }
    /// stripes `w` wide every `step` across area r, running at angle a
    fn stripes(&mut self, mat: &str, r: Box4, a: f64, w: f64, step: f64, z: f64) {
        let n = [-a.sin(), a.cos()];
        let p = rect(r[0], r[1], r[2], r[3]);
        let t: Vec<f64> = p.iter().map(|q| q[0] * n[0] + q[1] * n[1]).collect();
        let (lo, hi) = (t.iter().cloned().fold(f64::MAX, f64::min), t.iter().cloned().fold(f64::MIN, f64::max));
        let k = count(hi - lo, step);
        let s = (hi - lo) / k as f64;
        for i in 0..k { let c = lo + (i as f64 + 0.5) * s; let q = cut(&cut(&p, n, c + w / 2.0), [-n[0], -n[1]], w / 2.0 - c); if q.len() > 2 && area(&q) > 0.05 { self.flat(mat, &q, z) } }
    }
    fn pave(&mut self, a: f64, b: f64, c: f64, e: f64, m1: &str, m2: &str, step: f64, z: f64) {
        self.slab(m1, a, b, c, e, z);
        let (n, k) = (((c - a) / step) as i64, ((e - b) / step) as i64);
        for i in 1..=n { let x = a + (c - a) * i as f64 / (n + 1) as f64; self.line(m2, x - 0.07, b, x + 0.07, e, z + 0.015) }
        for i in 1..=k { let y = b + (e - b) * i as f64 / (k + 1) as f64; self.line(m2, a, y - 0.07, c, y + 0.07, z + 0.015) }
    }
    fn boards(&mut self, r: Box4, step: f64, ang: f64, z: f64) {
        self.slab(or(self.m.near(), "Deck", "Deck~"), r[0], r[1], r[2], r[3], z);
        if self.m.near() { self.stripes("Deck2", r, ang, step, step * 2.0, z + 0.015) }
    }
    /// A floor. Stone: 0 large slabs, 1 broad bands, 2 chequered, 3 bands laid slantwise, 4 a framed field. Timber: 5 planks
    /// along x, 6 along y, 7 slantwise, 8 square mats. 9 gravel with a few slabs' worth of path.
    fn floor(&mut self, r: Box4, kind: usize, z: f64) {
        let [a, b, c, e] = r;
        let (w, d) = (c - a, e - b);
        if w < 0.1 || d < 0.1 { return }
        if self.far() && matches!(kind, 1..=3 | 5..=8) { self.slab(if kind < 5 { "Paver~" } else { "Deck~" }, a, b, c, e, z); return }
        match kind {
            1 => { self.slab("Paver", a, b, c, e, z); self.stripes("Paver2", r, if w > d { PI / 2.0 } else { 0.0 }, 1.5, 3.0, z + 0.02) }
            2 | 8 => {
                let (m1, m2) = if kind == 2 { ("Paver", "Paver2") } else { ("Deck", "Deck2") };
                self.slab(m1, a, b, c, e, z);
                let s = (w.max(d) / 13.0).max(if kind == 2 { 2.2 } else { 2.0 });
                let (n, k) = (count(w, s), count(d, s));
                for i in 0..n { for j in 0..k { if (i + j) % 2 == 0 { self.slab(m2, a + w * i as f64 / n as f64, b + d * j as f64 / k as f64, a + w * (i + 1) as f64 / n as f64, b + d * (j + 1) as f64 / k as f64, z + 0.02) } } }
            }
            3 => { self.slab("Paver", a, b, c, e, z); self.stripes("Paver2", r, PI / 4.0, 1.2, 2.4, z + 0.02) }
            4 => {
                self.slab("Paver2", a, b, c, e, z);
                let t = (w.min(d) * 0.09).max(0.5);
                self.pave(a + t, b + t, c - t, e - t, "Paver", "Paver2", 2.8, z + 0.02);
            }
            5 => self.boards(r, 0.55, 0.0, z),
            6 => self.boards(r, 0.55, PI / 2.0, z),
            7 => self.boards(r, 0.7, PI / 4.0, z),
            9 => self.slab("Gravel", a, b, c, e, z),
            _ => self.pave(a, b, c, e, "Paver", "Paver2", 2.2, z),
        }
    }
    // ------------------------------------------------------------------ planting
    /// A soft clump rx by ry wide and h high; a small one is simpler, at the middle level blunt, from afar a low point in
    /// its far tone.
    fn clump(&mut self, m: &str, x: f64, y: f64, z: f64, rx: f64, ry: f64, h: f64) {
        let small = rx.max(ry) < 0.62;
        if self.far() || (small && !self.m.near()) {
            if self.far() && rx.min(ry) < 0.5 { return }
            let p = oval(x, y, rx, ry, 4, 0.5);
            let m = if self.far() { afar(m) } else { midway(m) };
            let low = z + h * if small { 0.1 } else { 0.3 };
            for i in 0..4 { self.m.poly(m, &[at(p[i], low), at(p[(i + 1) % 4], low), [x, y, z + h]]) }
            return;
        }
        let m = if self.m.near() { m } else { midway(m) };
        let mut q = self.dice(x * 7.1 + rx, y * 3.3 + z);
        let n = self.m.pick(if small { 5 } else { 6 }, if h > 1.0 { 5 } else { 4 }, 4);
        let form: &[V2] = if small { &[[0.98, 0.0], [0.66, 0.86]] } else { self.m.pick(&[[0.86, 0.0], [1.05, 0.42], [0.62, 0.90]], &[[0.86, 0.0], [0.98, 0.50]], &[]) };
        let turn = if n == 4 { 0.5 } else { 0.0 };
        let rings: Vec<Vec<V3>> = form.iter().enumerate().map(|(k, f)| oval(0.0, 0.0, 1.0, 1.0, n, turn + k as f64 * if n == 4 { 0.0 } else { 0.45 }).iter().map(|p| {
            let j = q.u(0.86, 1.14);
            [x + p[0] * rx * f[0] * j, y + p[1] * ry * f[0] * j, z + h * f[1]]
        }).collect()).collect();
        for w in rings.windows(2) { for i in 0..n { let j = (i + 1) % n; self.m.quad(m, w[0][i], w[0][j], w[1][j], w[1][i]) } }
        let top = &rings[rings.len() - 1];
        if self.m.near() { self.m.poly(m, top) } else { for i in 0..n { self.m.poly(m, &[top[i], top[(i + 1) % n], [x, y, z + h]]) } }
    }
    fn bush(&mut self, x: f64, y: f64, z: f64, r: f64, h: f64, mat: &str, _n: usize) { self.clump(mat, x, y, z, r, r, h) }
    /// A long hump of leaves along a line of points: a hedge, a row of crops. `rough` 0 is clipped straight.
    fn ridge(&mut self, m: &str, p: &[V2], w: f64, z: f64, h: f64, rough: f64) {
        if self.far() && (h < 1.0 || m.starts_with("Bed")) { self.ribbon(if m.ends_with('~') { m } else { row(m) }, p, w * 0.94, z - Z + h * 0.8); return }
        let step = if rough == 0.0 { self.m.pick(4.0, 9.0, 99.0) } else { self.m.pick(0.6, 2.4, 99.0) };
        let mut path: Vec<V2> = vec![p[0]];
        for s in p.windows(2) { let (_, l) = along(s[0], s[1]); let k = (l / step).ceil().max(1.0) as usize; path.extend((1..=k).map(|i| lerp2(s[0], s[1], i as f64 / k as f64))) }
        let mut q = self.dice(p[0][0] * 1.7 + w, p[0][1] * 2.3 + z);
        let last = path.len() - 1;
        let top = if rough == 0.0 { 0.88 } else { 0.62 };
        let closed = last > 2 && along(path[0], path[last]).1 < 1e-6;
        let sect: Vec<[V3; 4]> = (0..=last).map(|i| {
            let (a, b) = if closed { (path[if i == 0 { last - 1 } else { i - 1 }], path[if i == last { 1 } else { i + 1 }]) } else { (path[i.saturating_sub(1)], path[(i + 1).min(last)]) };
            let (d, _) = along(a, b);
            let j = if self.far() || (closed && (i == 0 || i == last)) { 0.0 } else { rough };
            let (l, r, hh) = (w / 2.0 * (1.0 + j * q.u(-0.2, 0.2)), w / 2.0 * (1.0 + j * q.u(-0.2, 0.2)), h * (1.0 + j * q.u(-0.3, 0.25)));
            let e = if !closed && (i == 0 || i == last) { 0.8 } else { 1.0 };
            let at = |s: f64, v: f64| [path[i][0] + d[1] * s, path[i][1] - d[0] * s, z + v];
            [at(r, 0.0), at(r * top * e, hh * e), at(-l * top * e, hh * e * if j > 0.0 { 0.92 } else { 1.0 }), at(-l, 0.0)]
        }).collect();
        let m = if self.far() && !m.ends_with(['~', '+']) { row(m) } else if self.m.l == 1 && rough > 0.0 { midway(m) } else { m };
        for s in sect.windows(2) { for k in 0..3 { self.m.quad(m, s[0][k], s[1][k], s[1][k + 1], s[0][k + 1]) } }
        if !closed && !self.far() { let (a, b) = (sect[0], sect[last]); self.m.quad(m, a[0], a[1], a[2], a[3]); self.m.quad(m, b[3], b[2], b[1], b[0]) }
    }
    /// what is planted in a bed: 0 mixed, 1 clipped, 2 grasses, 3 flowers, 4 silver and low
    fn plants(&mut self, r: Box4, z: f64, kind: usize, tall: f64) {
        let [a, b, c, e] = r;
        let (l, w, up) = if c - a >= e - b { (c - a, e - b, false) } else { (e - b, c - a, true) };
        if w < 0.3 { return }
        let p = |u: f64, v: f64| if up { [a + w * v, b + u] } else { [a + u, b + w * v] };
        let mut q = self.dice(a + l, b + w);
        if kind == 1 { self.ridge("Green", &[p(0.0, 0.5), p(l, 0.5)], w * 0.96, z, 0.45 + tall * 0.5, 0.0); return }
        let sorts: &[&str] = match kind { 2 => &["Grass", "Grass", "Green2", "Grass", "Flower2"], 3 => &["Flower", "Green2", "Flower2", "Flower", "Green"], 4 => &["Green2", "Sedum2", "Green3", "Grass"], _ => &["Green", "Green", "Green2", "Green", "Green3", "Green2", "Flower"] };
        let rows = count(w, 0.95);
        let parts = count(l, 2.0);
        for j in 0..rows {
            let v = (j as f64 + 0.5) / rows as f64;
            // from afar one hump a row, in the commonest leaf
            if self.far() { self.ridge(["Bed0~", "Bed0~", "Bed2~", "Bed3~", "Bed4~"][kind.min(4)], &[p(0.0, v), p(l, v)], w / rows as f64, z, 0.36 + tall * 0.55, 0.0); continue }
            for i in 0..parts {
                // the sort changes every couple of metres; further off such a stretch is one long low clump
                let m = sorts[q.n(sorts.len())];
                let mut g2 = Dice(q.0);
                let (h, u0, u1) = ((0.42 + tall * q.u(0.15, 0.95)) * if m == "Grass" { 1.2 } else { 1.0 }, l * i as f64 / parts as f64, l * (i + 1) as f64 / parts as f64);
                let k = self.m.pick(count(u1 - u0, if w < 0.9 { 0.95 } else { 0.8 }), 1, 1);
                for g in 0..k {
                    let u = u0 + (u1 - u0) * (g as f64 + 0.5) / k as f64;
                    let (ru, rv) = ((u1 - u0) / k as f64 * self.m.pick(0.60, 0.52, 0.5), w / rows as f64 * self.m.pick(0.56, 0.50, 0.5));
                    let c = p(u, v);
                    self.clump(m, c[0], c[1], z, if up { rv } else { ru }, if up { ru } else { rv }, h * if self.m.near() { g2.u(0.8, 1.2) } else { 1.0 });
                }
            }
        }
    }
    /// a planter with a clear edge, filled (`plants`)
    fn planter(&mut self, r: Box4, kind: usize, tall: f64, h: f64) {
        let [a, b, c, e] = r;
        if c - a < 0.45 || e - b < 0.45 { return }
        let t = 0.13f64.min((c - a).min(e - b) * 0.18);
        if !self.far() { self.m.prism(or(self.look.shade % 2 == 0, "Planter", "Planter2"), &rect(a, b, c, e), Z, Z + h, None, None); let m = or(self.look.shade % 2 == 0, "Planter", "Planter2"); self.kerb_top(m, r, t, h); self.slab("Soil", a + t, b + t, c - t, e - t, h - 0.06) }
        if self.far() { self.slab(or(self.look.shade % 2 == 0, "Planter", "Planter2"), a, b, c, e, h * 0.5) }
        self.plants([a + t, b + t, c - t, e - t], Z + if self.far() { h * 0.5 } else { h - 0.08 }, kind, tall + if self.far() { h * 0.7 } else { 0.0 });
    }
    fn kerb_top(&mut self, m: &str, r: Box4, t: f64, h: f64) { let [a, b, c, e] = r; self.band(m, &rect(a, b, c, e), &rect(a + t, b + t, c - t, e - t), h) }
    /// a leaf colour for a tree: mostly the palette's two greens, now and then its accent
    fn leaf(&self, q: &mut Dice) -> &'static str { let f = q.f(); if f < self.look.accent { "Green3" } else if f < 0.66 { "Green" } else { "Green2" } }
    fn tree(&mut self, x: f64, y: f64, s: f64, z: f64) { self.wood(self.look.tree, x, y, z, s) }
    /// A tree: 0 round, 1 upright (birch, hornbeam), 2 a pillar (cypress), 3 pine, 4 a wide low crown, 5 palm, 6 several stems.
    /// z is the ground it stands on above the roof, s its size (1 = some 3.2 m tall).
    fn wood(&mut self, kind: usize, x: f64, y: f64, z: f64, s: f64) {
        let mut q = self.dice(x * 3.1 + s, y * 5.7);
        let (z, s) = (Z + z, s * q.u(0.92, 1.1));
        let m = self.leaf(&mut q);
        let a = q.u(0.0, 6.28);
        let near = self.m.near();
        let one = |me: &mut R, r: f64, z0: f64, h: f64| me.clump(m, x, y, z + z0 * s, r * s, r * s, h * s);
        if near && kind != 6 { let (t, h) = (if kind == 1 { 0.07 } else { 0.1 }, [1.5, 1.2, 0.3, 0.5, 2.1, 3.3, 0.0][kind.min(6)] * s); self.bx(or(kind == 1, "Trim", "Wood"), x - t, y - t, z, x + t, y + t, z + h, "b") }
        match kind {
            1 => if near { one(self, 0.78, 0.9, 1.9); self.clump(m, x + 0.12 * a.cos(), y + 0.12 * a.sin(), z + 2.2 * s, 0.56 * s, 0.56 * s, 1.5 * s) } else { one(self, self.m.pick(0.8, 0.80, 0.86), 0.8, 2.8) },
            2 => if near { let m = "Pine"; self.clump(m, x, y, z + 0.1, 0.5 * s, 0.5 * s, 2.1 * s); self.clump(m, x, y, z + 1.5 * s, 0.36 * s, 0.36 * s, 1.9 * s) } else { self.clump("Pine", x, y, z, 0.62 * s, 0.62 * s, 3.2 * s) },
            3 => {
                let t: &[[f64; 3]] = self.m.pick(&[[1.25, 0.4, 1.5], [0.98, 1.25, 1.4], [0.66, 2.1, 1.4]], &[[1.25, 0.4, 1.8], [0.8, 1.5, 2.0]], &[[1.2, 0.3, 3.0]]);
                let n = self.m.pick(8, 5, 4);
                for (k, t) in t.iter().enumerate() {
                    let p = oval(x, y, t[0] * s, t[0] * s, n, k as f64 * 0.5 + a);
                    for i in 0..n { self.m.poly(or(self.far(), "Pine~", "Pine"), &[at(p[i], z + t[1] * s), at(p[(i + 1) % n], z + t[1] * s), [x, y, z + (t[1] + t[2]) * s]]) }
                }
            }
            4 => {
                if near { for i in 0..3 { let t = a + i as f64 * 2.1; self.clump(m, x + t.cos() * 0.8 * s, y + t.sin() * 0.8 * s, z + (1.9 + 0.18 * i as f64) * s, 1.05 * s, 1.05 * s, 0.85 * s) } }
                else if self.m.l == 1 { for i in 0..3 { let t = a + i as f64 * 2.1; self.clump(m, x + t.cos() * 0.8 * s, y + t.sin() * 0.8 * s, z + (1.9 + 0.18 * i as f64) * s, s, s, 0.85 * s) } }
                else { one(self, 1.56, 1.8, 1.2) }
            }
            5 => {
                let n = self.m.pick(9, 7, 4);
                for i in 0..n {
                    let t = a + 2.0 * PI * i as f64 / n as f64;
                    let (c, w) = ([t.cos(), t.sin()], self.m.pick(0.26, 0.28, 0.64) * s);
                    let p = |r: f64, v: f64, h: f64| [x + c[0] * r * s - c[1] * v, y + c[1] * r * s + c[0] * v, z + h * s];
                    let g = if self.far() { "Green=" } else { let g = or(i % 3 == 0, "Green2", "Green"); if near { g } else { midway(g) } };
                    self.m.poly(g, &[p(0.05, 0.0, 3.3), p(0.9, -w, 3.5), p(1.75, 0.0, 3.05), p(0.9, w, 3.5)]);
                }
            }
            6 => if near { for i in 0..4 { let t = a + i as f64 * 1.6; let r = q.u(0.55, 0.8) * s; self.clump(m, x + t.cos() * 0.62 * s, y + t.sin() * 0.62 * s, z + 0.1, r, r, q.u(0.9, 1.6) * s) } } else { one(self, self.m.pick(1.2, 1.12, 1.06), 0.0, 1.7) },
            _ => {
                if near { one(self, 1.18, 1.1, 1.8); for i in 0..2 { let t = a + i as f64 * 2.6; self.clump(m, x + t.cos() * 0.75 * s, y + t.sin() * 0.75 * s, z + (1.05 + 0.35 * i as f64) * s, 0.74 * s, 0.74 * s, 1.1 * s) } }
                else if self.m.l == 1 { let (u, v) = (a.cos() + (a + 2.6).cos(), a.sin() + (a + 2.6).sin()); self.clump(m, x, y, z + 1.0 * s, 1.18 * s, 1.18 * s, 1.95 * s); self.clump(m, x + u * 0.55 * s, y + v * 0.55 * s, z + 1.1 * s, 0.98 * s, 0.98 * s, 1.35 * s) }
                else { let (u, v) = (a.cos() + (a + 2.6).cos(), a.sin() + (a + 2.6).sin()); let t = 0.2 * s; self.clump(m, x + u * t, y + v * t, z + 0.95 * s, 1.38 * s, 1.38 * s, 2.0 * s) }
            }
        }
    }
    /// loose low plants scattered over an outline `inside(x, y)` allows: `n` of them, of these sorts
    fn scatter(&mut self, r: Box4, n: usize, sorts: &[&str], z: f64, size: V2, inside: impl Fn(f64, f64) -> bool) {
        let mut q = self.dice(r[0] + n as f64, r[1] + r[2]);
        for _ in 0..n {
            let (x, y, s, m, g) = (q.u(r[0] + 0.4, r[2] - 0.4), q.u(r[1] + 0.4, r[3] - 0.4), q.u(size[0], size[1]), q.of(sorts), q.u(0.7, 1.3));
            let up = q.u(0.7, 1.2);
            if self.far() || !inside(x, y) { continue }
            self.clump(m, x, y, Z + z - 0.04, s * g, s / g, s * up);
        }
    }
    fn rock(&mut self, x: f64, y: f64, s: f64) {
        if self.far() { return }
        let mut q = self.dice(x * 9.0, y * 11.0);
        let p: Vec<V2> = oval(x, y, s, s * 0.7, 5, q.f()).iter().map(|p| [p[0] + q.u(-0.15, 0.15) * s, p[1] + q.u(-0.15, 0.15) * s]).collect();
        let t: Vec<V2> = p.iter().map(|p| lerp2(*p, [x, y], 0.45)).collect();
        self.m.loft("Stone", &p, &t, Z, Z + s * 0.6);
        self.flat("Stone", &t, s * 0.6);
    }
    // ------------------------------------------------------------------ furniture
    /// A frame of posts and beams with slats over area r. `kind` 0 timber slats, 1 timber with vines, 2 white louvres, 3 strips of cloth.
    fn arbor(&mut self, r: Box4, kind: usize) {
        let [a, b, c, e] = r;
        let h = 2.6;
        if c - a < 1.6 || e - b < 1.4 { return }
        let frame = or(kind >= 2, "White", "Wood");
        let (step, w) = [(0.62, 0.15), (0.7, 0.15), (0.45, 0.2), (1.5, 1.05)][kind.min(3)];
        let n = count(c - a, step);
        let share = w * n as f64 / (c - a);
        // further off fewer, broader slats that shade as much of the floor
        let k = self.m.pick(n, if kind == 3 { n } else { n.div_ceil(2) }, count(c - a, 3.0));
        let share = share * if self.m.near() || kind == 3 { 1.0 } else if kind == 2 { self.m.pick(1.0, 1.3, 1.6) } else { self.m.pick(1.0, 1.45, 1.9) };
        for i in 0..k {
            let x = a + (c - a) * (i as f64 + 0.5) / k as f64;
            let v = (c - a) * share / k as f64 / 2.0;
            let m = if kind == 3 { if self.far() { "Canvas~" } else { ["Canvas", "Canvas2"][i % 2] } } else if self.m.near() { frame } else { ["Frame~", "Frame~", "White~"][kind.min(2)] };
            if self.m.near() && kind != 3 { self.bx(m, x - v, b - 0.15, Z + h, x + v, e + 0.15, Z + h + 0.16, "b") } else { self.slab(m, x - v, b - 0.1, x + v, e + 0.1, h + 0.14) }
        }
        let rows = if e - b > 6.0 { 3 } else { 2 };
        for j in 0..rows {
            let y = b + 0.12 + (e - b - 0.24) * j as f64 / (rows - 1) as f64;
            if self.m.mid() { self.bx(frame, a - 0.12, y - 0.1, Z + h - 0.2, c + 0.12, y + 0.1, Z + h, "") }
            let k = count(c - a, 3.2);
            if self.m.near() { for i in 0..=k { let x = a + 0.1 + (c - a - 0.2) * i as f64 / k as f64; self.bx(frame, x - 0.09, y - 0.09, Z, x + 0.09, y + 0.09, Z + h - 0.2, "b") } }
        }
        if kind == 1 { let y = [b + 0.3, e - 0.3]; for y in y { let k = count(c - a, 2.6); let mut q = self.dice(a, y); for i in 0..k { let (x, m) = (a + (c - a) * (i as f64 + q.u(0.2, 0.8)) / k as f64, q.of(&["Green", "Green2", "Flower"])); self.clump(m, x, y, Z + h + 0.1, 0.85, 0.55, 0.42) } } }
    }
    /// a parasol in two cloths; `square` has four sides and one cloth
    fn shade(&mut self, x: f64, y: f64, r: f64, a: &str, b: &str, square: bool) {
        let h = 2.2;
        self.bx("White", x - 0.04, y - 0.04, Z, x + 0.04, y + 0.04, Z + h + 0.4, "b");
        let n = if square { 4 } else { self.m.pick(8, 8, 4) };
        let p = oval(x, y, r, r, n, 0.5);
        for i in 0..n {
            let (p, q) = (p[i], p[(i + 1) % n]);
            self.m.poly(if i % 2 == 1 { a } else { b }, &[at(p, Z + h), at(q, Z + h), [x, y, Z + h + r * 0.40]]);
        }
    }
    fn parasol(&mut self, x: f64, y: f64, r: f64, a: &str, b: &str) { self.shade(x, y, r, a, b, false) }
    /// the roof's own kind of parasol: `i` counts them
    fn sun(&mut self, x: f64, y: f64, r: f64, i: usize) {
        match self.look.shade {
            0 => self.shade(x, y, r, "Canvas", "Canvas2", false),
            1 => self.shade(x, y, r, "Canvas2", "Canvas2", true),
            2 => { let m = or(i % 3 == 1, "Canvas3", "Canvas"); self.shade(x, y, r, m, m, true) }
            _ => { let m = or(i % 2 == 1, "Canvas3", "Canvas"); self.shade(x, y, r, m, "Canvas2", false) }
        }
    }
    fn table(&mut self, x: f64, y: f64, sun: bool, a: &str, b: &str) { self.seats(x, y); if sun { self.parasol(x, y, 1.45, a, b) } }
    /// a round table and four chairs
    fn seats(&mut self, x: f64, y: f64) {
        if self.far() { self.slab("Table~", x - 0.66, y - 0.66, x + 0.66, y + 0.66, 0.6); return }
        if self.m.l == 1 { self.flat("White", &oval(x, y, 0.53, 0.53, 4, 0.0), 0.74); for i in 0..4 { let t = PI / 4.0 + i as f64 * PI / 2.0; let (px, py) = (x + t.cos(), y + t.sin()); self.slab("Wood", px - 0.22, py - 0.22, px + 0.22, py + 0.22, 0.45) } return }
        self.disc("White", x, y, 0.55, 0.68, 0.06, 7);
        for i in 0..4 { let t = PI / 4.0 + i as f64 * PI / 2.0; let (px, py) = (x + t.cos() * 1.0, y + t.sin() * 1.0); self.bx("Wood", px - 0.21, py - 0.21, Z, px + 0.21, py + 0.21, Z + 0.45, "b") }
    }
    /// a table, under a parasol if `sun`
    fn place(&mut self, x: f64, y: f64, sun: bool, r: f64, i: usize) { if self.m.mid() || !sun { self.seats(x, y) } if sun { self.sun(x, y, r, i) } }
    fn tables(&mut self, r: Box4, step: f64, every: usize) {
        let [a, b, c, e] = r;
        if c - a < 1.8 || e - b < 1.8 { return }
        let (n, k) = (1.max(((c - a) / step) as i64) as usize, 1.max(((e - b) / step) as i64) as usize);
        for i in 0..n { for j in 0..k {
            let (x, y) = (a + (c - a) * (i as f64 + 0.5) / n as f64, b + (e - b) * (j as f64 + 0.5) / k as f64);
            self.place(x, y, (i + j) % every == 0 && !(n * k > 8 && (i * 2 + j * 3) % 7 == 1), 1.45f64.min(step * 0.46), i + j);
        } }
    }
    /// a long table with benches, l long along x
    fn board(&mut self, x: f64, y: f64, l: f64) {
        if self.far() { self.slab("Wood~", x - l / 2.0, y - 0.75, x + l / 2.0, y + 0.75, 0.5); return }
        if self.m.l == 1 { self.slab("Wood", x - l / 2.0, y - 0.42, x + l / 2.0, y + 0.42, 0.74); for s in [-0.8, 0.8] { self.slab("Wood", x - l / 2.0, y + s - 0.17, x + l / 2.0, y + s + 0.17, 0.44) } return }
        self.bx("Wood", x - l / 2.0, y - 0.4, Z + 0.68, x + l / 2.0, y + 0.4, Z + 0.75, "b");
        for s in [-0.8, 0.8] { self.bx("Wood", x - l / 2.0, y + s - 0.15, Z + 0.38, x + l / 2.0, y + s + 0.15, Z + 0.45, "b") }
        for s in [-0.42, 0.42] { self.bx("Metal", x + s * l - 0.05, y - 0.85, Z, x + s * l + 0.05, y + 0.85, Z + 0.4, "b") }
    }
    fn bench(&mut self, a: f64, b: f64, l: f64) {
        self.bx("Wood", a, b, Z + 0.3, a + l, b + 0.5, Z + 0.45, "b");
        for t in [0.1, 0.9] { self.bx("Metal", a + l * t - 0.08, b + 0.05, Z, a + l * t + 0.08, b + 0.45, Z + 0.3, "b") }
    }
    /// a sun bed whose head points along angle a
    fn sunbed(&mut self, x: f64, y: f64, a: f64) {
        if self.far() { return }
        self.at(x, y, 0.0, a, |r| {
            if r.m.l == 1 { r.slab("Canvas2", -0.95, -0.33, 0.95, 0.33, 0.44); return }
            r.bx("White", -0.95, -0.33, Z + 0.24, 0.95, 0.33, Z + 0.36, "b");
            r.bx("Canvas2", -0.9, -0.29, Z + 0.36, 0.5, 0.29, Z + 0.45, "b");
            r.m.quad("Canvas2", [0.5, -0.29, Z + 0.45], [0.95, -0.29, Z + 0.78], [0.95, 0.29, Z + 0.78], [0.5, 0.29, Z + 0.45]);
            r.slab("Canvas", 0.68, -0.29, 0.92, 0.29, 0.80);
        });
    }
    /// a row of sun beds from p to q, heads along angle a, a parasol at every `sun`th gap (0 none)
    fn sunbeds(&mut self, p: V2, q: V2, a: f64, sun: usize) {
        let (_, l) = along(p, q);
        let n = 1.max((l / 1.5) as i64) as usize;
        // from afar one strip as wide as the cushions together
        if self.far() { let k = 1.9 * 0.66 * n as f64 / l.max(0.1); self.ribbon("Bed~", &[p, q], k, 0.3) }
        for i in 0..n {
            let c = lerp2(p, q, (i as f64 + 0.5) / n as f64);
            self.sunbed(c[0], c[1], a);
            if sun > 0 && i % sun == sun / 2 && i + 1 < n { let c = lerp2(p, q, (i as f64 + 1.0) / n as f64); self.sun(c[0] + a.cos() * 0.6, c[1] + a.sin() * 0.6, 1.2, i / sun) }
        }
    }
    /// sofas round a fire bowl, or round a low table under one square of cloth
    fn lounge(&mut self, x: f64, y: f64, a: f64) {
        self.at(x, y, 0.0, a, |r| {
            if r.far() { r.slab("Bed~", -1.8, 1.0, 1.8, 1.9, 0.4); r.slab("Bed~", -1.8, -1.2, -0.95, 1.0, 0.4); r.slab("Planter2", -0.3, -0.5, 0.8, 0.5, 0.3); return }
            for (a, b, c, e) in [(-1.8, 1.0, 1.8, 1.85), (-1.8, -1.2, -0.95, 1.0)] { r.bx("Canvas2", a, b, Z + 0.1, c, e, Z + 0.45, "b") }
            r.bx("Canvas2", -1.8, 1.62, Z + 0.45, 1.8, 1.85, Z + 0.8, "b"); r.bx("Canvas2", -1.8, -1.2, Z + 0.45, -1.57, 1.62, Z + 0.8, "b");
            if r.m.near() { for x in [-1.2, 0.2, 1.3] { r.bx("Canvas", x, 1.35, Z + 0.45, x + 0.4, 1.6, Z + 0.72, "b") } }
            r.disc("Planter2", 0.2, -0.1, 0.55, 0.0, 0.4, r.m.pick(9, 5, 4)); r.flat("Lamp", &ngon(0.2, -0.1, 0.3, 5, 0.0), 0.42);
        });
    }
    /// a timber water tank on legs, r wide
    fn barrel(&mut self, x: f64, y: f64, z: f64, r: f64) {
        let (h, leg, z) = (r * 1.9, 1.1, Z + z);
        for t in 0..4 { let a = PI / 4.0 + t as f64 * PI / 2.0; let (px, py) = (x + a.cos() * r * 0.75, y + a.sin() * r * 0.75); self.bx("Metal", px - 0.09, py - 0.09, z, px + 0.09, py + 0.09, z + leg, "b") }
        let n = self.m.pick(12, 8, 6);
        let p = ngon(x, y, r, n, 0.0);
        self.m.prism("CoreWood", &p, z + leg, z + leg + h, None, if self.m.near() { Some("Dark") } else { None });
        let q = ngon(x, y, r * 1.1, n, 0.0);
        for i in 0..n { let (a, b) = (q[i], q[(i + 1) % n]); self.m.poly("Zinc", &[at(a, z + leg + h), at(b, z + leg + h), [x, y, z + leg + h + r * 0.6]]) }
        if self.m.near() { for t in [0.2, 0.5, 0.8] { for g in edges(&ngon(x, y, r + 0.03, 12, 0.0)) {
            let (p, q) = (g.a, [g.a[0] + g.d[0] * g.l, g.a[1] + g.d[1] * g.l]);
            self.m.quad("Metal", at(p, z + leg + h * t), at(q, z + leg + h * t), at(q, z + leg + h * t + 0.08), at(p, z + leg + h * t + 0.08));
        } } }
    }
    // ------------------------------------------------------------------ the lift and stair house
    /// the lid of a small roof house: planted, sun panels, boards with a rail, or seamed metal
    fn cover(&mut self, a: f64, b: f64, c: f64, e: f64, z: f64, kind: &str) {
        if self.m.mid() { self.bx("Zinc", a - 0.16, b - 0.16, z, c + 0.16, e + 0.16, z + 0.26, if self.m.near() { "" } else { "b" }) } else { self.slab("Zinc", a - 0.16, b - 0.16, c + 0.16, e + 0.16, z + 0.2) }
        let z = z + 0.27 - Z;
        match kind {
            "green" => {
                self.slab(or(self.far(), "Sedum~", "Sedum"), a + 0.06, b + 0.06, c - 0.06, e - 0.06, z);
                self.scatter([a - 0.1, b - 0.1, c + 0.1, e + 0.1], 4.max(((c - a) * (e - b) / 1.6) as usize), &["Sedum2", "Green2", "Flower", "Green2", "Grass"], z, [0.3, 0.5], |_, _| true);
            }
            "solar" => { let k = count(e - b, 1.9); for i in 0..k { let y = b + 0.15 + (e - b - 0.3) * i as f64 / k as f64; let g = (e - b - 0.3) / k as f64 - 0.35; self.panel([a + 0.2, y, c - 0.2, y + g], z + 0.1, 0.4) } }
            "deck" => { self.slab("Deck~", a + 0.1, b + 0.1, c - 0.1, e - 0.1, z); let r = [a + 0.3, e - 1.0, c - 0.3, e - 0.3]; self.at(0.0, 0.0, z, 0.0, |m| m.planter(r, 2, 0.5, 0.35)) }
            _ => { let k = count(c - a, 0.6); for i in 1..k { let x = a + (c - a) * i as f64 / k as f64; self.bx("Zinc2", x - 0.04, b - 0.1, Z + z, x + 0.04, e + 0.1, Z + z + 0.09, "b") } }
        }
    }
    /// The lift house as the number has it, against the back edge: `core` is the floor it takes.
    fn house(&mut self) {
        let (w, d, k) = (self.w, self.d, self.look);
        if self.small {
            let x = if k.place == 1 { self.x1 - 1.4 } else { self.x0 + 0.1 };
            self.bx("Zinc", x + 0.1, self.y1 - 1.3, Z, x + 1.2, self.y1 - 0.2, Z + 0.55, "b");
            self.core = [x, self.y1 - 1.5, x + 1.3, self.y1];
            return;
        }
        let form = if w.min(d) < 9.0 && k.house == 2 { 0 } else { k.house };
        let (cw, cd) = match form {
            1 => (cl(w * 0.36, 2.8, 7.4), cl(d * 0.14, 2.5, 3.8)),
            2 => { let r = cl(self.s * 0.26, 3.0, 5.2); (r, r) }
            4 => (cl(w * 0.30, 2.6, 6.2), cl(d * 0.16, 2.6, 4.6)),
            _ => (cl(w * 0.26, 2.5, 4.6), cl(d * 0.19, 2.7, 5.4)),
        };
        let deep = d >= w * 0.95;
        let t = [0.0, 1.0, if deep { 0.5 } else if k.turn & 1 == 0 { 0.36 } else { 0.64 }][k.place];
        let a = self.x0 + 0.1 + (w - cw - 0.2) * t;
        let (b, c, e, h) = (self.y1 - 0.1 - cd, a + cw, self.y1 - 0.1, 2.9);
        self.core = [a, b, c, e];
        let clad = ["CoreWood", "CoreBrick", "Core", "CoreStone"][k.clad];
        let lid = ["green", "solar", "zinc", "deck"][k.lid];
        let (mx, my) = ((a + c) / 2.0, (b + e) / 2.0);
        match form {
            // a long stair house with the taller lift shaft standing in it
            1 => {
                self.bx(clad, a, b, Z, c, e, Z + 2.6, "b");
                self.cover(a, b, c, e, Z + 2.6, lid);
                let x = if k.place == 1 { c - 2.5 } else { a };
                self.bx(or(k.clad == 2, "CoreStone", "Core"), x, b + 0.35, Z, x + 2.5, e, Z + 4.3, "b");
                self.slab("Zinc", x + 0.1, b + 0.45, x + 2.4, e - 0.1, 4.3);
            }
            // a drum
            2 => {
                let (r, n) = (cw / 2.0, self.m.pick(20, 10, 7));
                let p = oval(mx, my, r, r, n, 0.0);
                self.m.prism(clad, &p, Z, Z + 3.2, None, None);
                self.m.prism("Zinc", &offset(&p, 0.14), Z + 3.1, Z + 3.35, Some("Zinc"), None);
                self.flat(or(k.lid < 2, or(self.far(), "Sedum~", "Sedum"), "Zinc2"), &offset(&p, -0.15), 3.38);
                self.block("Rail", "Rail", &oval(mx, my, r * 0.42, r * 0.42, self.m.pick(10, 6, 4), 0.0), 3.35, 0.7);
            }
            // a small house with a gable
            3 => {
                self.bx(clad, a, b, Z, c, e, Z + 2.5, "bt");
                let (g, top, o) = (2.5 + cw * 0.32, 2.5, 0.22);
                for (y, s) in [(b, false), (e, true)] { let mut t = vec![[a, y, Z + top], [c, y, Z + top], [mx, y, Z + g]]; if s { t.reverse() } self.m.poly(clad, &t) }
                let lo = top - o * 0.64;
                self.m.quad("Zinc", [a - o, e + 0.1, Z + lo + 0.12], [a - o, b - o, Z + lo + 0.12], [mx, b - o, Z + g + 0.12], [mx, e + 0.1, Z + g + 0.12]);
                self.m.quad("Zinc", [c + o, b - o, Z + lo + 0.12], [c + o, e + 0.1, Z + lo + 0.12], [mx, e + 0.1, Z + g + 0.12], [mx, b - o, Z + g + 0.12]);
                self.m.quad("Zinc2", [a - o, b - o, Z + lo], [mx, b - o, Z + g], [mx, b - o, Z + g + 0.12], [a - o, b - o, Z + lo + 0.12]);
                self.m.quad("Zinc2", [mx, b - o, Z + g], [c + o, b - o, Z + lo], [c + o, b - o, Z + lo + 0.12], [mx, b - o, Z + g + 0.12]);
                self.bx("Zinc2", mx - 0.12, b - o, Z + g + 0.08, mx + 0.12, e + 0.1, Z + g + 0.2, "b");
                if k.lid == 1 { let f = |t: f64, y: f64| [c + o - t * (c + o - mx), y, Z + lo + 0.18 + t * (g - lo)]; self.m.quad("Solar", f(0.12, b + 0.2), f(0.12, e - 0.4), f(0.85, e - 0.4), f(0.85, b + 0.2)) }
            }
            // a glass lantern under a floating roof
            4 => {
                let i = 0.7;
                self.bx("CoreStone", a + cw * 0.3, my - 0.1, Z, c - cw * 0.2, e, Z + 3.0, "b");
                self.bx("Rail", a + i * 0.3, b + i, Z, c - i * 0.3, e, Z + 2.9, "bt");
                let n = count(cw - 0.4, 1.3);
                if self.m.near() { for j in 0..=n { let x = a + 0.2 + (cw - 0.4) * j as f64 / n as f64; self.bx("Dark", x - 0.05, b + i - 0.06, Z, x + 0.05, b + i, Z + 2.9, "b") } }
                self.bx("White", a, b, Z + 2.9, c, e, Z + 3.2, if self.m.near() { "" } else { "b" });
                self.slab(or(k.lid == 0, or(self.far(), "Sedum~", "Sedum"), "Membrane"), a + 0.25, b + 0.25, c - 0.25, e - 0.25, 3.2);
                if k.lid == 1 { self.panel([a + 0.5, b + 0.5, c - 0.5, e - 0.5], 3.3, 0.5) }
            }
            // a mono-pitch roof, its high side to the back
            6 => {
                let (l, g) = (2.4, 4.0);
                for (x, s) in [(a, true), (c, false)] { let mut t = vec![[x, b, Z], [x, e, Z], [x, e, Z + g], [x, b, Z + l]]; if s { t.reverse() } self.m.poly(clad, &t) }
                self.m.quad(clad, [a, b, Z], [c, b, Z], [c, b, Z + l], [a, b, Z + l]);
                self.m.quad(clad, [c, e, Z], [a, e, Z], [a, e, Z + g], [c, e, Z + g]);
                let o = 0.2;
                self.m.quad("Zinc", [a - o, b - o, Z + l], [c + o, b - o, Z + l], [c + o, e, Z + g + 0.1], [a - o, e, Z + g + 0.1]);
                self.m.quad("Zinc2", [c + o, b - o, Z + l - 0.15], [c + o, e, Z + g - 0.05], [c + o, e, Z + g + 0.1], [c + o, b - o, Z + l]);
                self.m.quad("Zinc2", [a - o, b - o, Z + l - 0.15], [c + o, b - o, Z + l - 0.15], [c + o, b - o, Z + l], [a - o, b - o, Z + l]);
                let f = |x: f64, t: f64| [x, b - o + t * (cd + o), Z + l + t * (g + 0.1 - l) + 0.07];
                if k.lid == 1 { let n = count(cw, 1.2); for i in 0..n { let (p, q) = (a + cw * i as f64 / n as f64 + 0.06, a + cw * (i + 1) as f64 / n as f64 - 0.06); self.m.quad("Solar", f(p, 0.1), f(q, 0.1), f(q, 0.9), f(p, 0.9)) } }
                else if self.m.near() { let n = count(cw, 0.55); for i in 1..n { let x = a + cw * i as f64 / n as f64; self.m.quad("Zinc2", f(x - 0.04, 0.0), f(x + 0.04, 0.0), f(x + 0.04, 0.99), f(x - 0.04, 0.99)) } }
            }
            // a plain box: slatted if it is timber; or with a water tank on it
            _ => {
                self.bx(clad, a, b, Z, c, e, Z + h, "b");
                self.cover(a, b, c, e, Z + h, if form == 5 { "zinc" } else { lid });
                if form == 5 { self.barrel(mx, my, h + 0.2, (cw.min(cd) * 0.40).min(1.5)) }
                let n = (cw / 0.45) as i64;
                if self.m.near() && k.clad == 0 { for i in 0..n { let x = a + cw * (i as f64 + 0.5) / n as f64; if (x - mx).abs() > 0.7 { self.bx("Wood", x - 0.12, b - 0.05, Z + 0.05, x + 0.12, b, Z + h - 0.1, "b") } } }
            }
        }
        if form != 2 && form != 4 {
            self.bx("Dark", mx - 0.55, b - 0.04, Z, mx + 0.55, b, Z + 2.2, "bk");
            self.bx("Zinc", mx - 1.0, b - 0.9, Z + 2.32, mx + 1.0, b, Z + 2.42, if self.m.near() { "" } else { "b" });
        }
        if self.m.near() && form != 4 && form != 2 { let n = count(cd, 1.6); for i in 0..n { let y = b + cd * (i as f64 + 0.5) / n as f64; self.bx("Dark", c, y - 0.35, Z + 0.95, c + 0.04, y + 0.35, Z + 2.05, "bl") } }
    }
    // ------------------------------------------------------------------ bigger pieces
    /// a sheet of sun panels over area r, its low side at y0, rising by `rise`
    fn panel(&mut self, r: Box4, z: f64, rise: f64) {
        let [a, b, c, e] = r;
        if c - a < 0.4 || e - b < 0.4 { return }
        let (near, level) = (self.m.near(), self.m.l);
        let mut f = |a: f64, c: f64, s: f64, t: f64, m: &str, up: f64| { let p = |x: f64, t: f64| [x, b + (e - b) * t, Z + z + rise * t + up]; self.m.quad(m, p(a, s), p(c, s), p(c, t), p(a, t)) };
        if level == 2 { f(a, c, 0.0, 1.0, "Solar~", 0.0); return }
        f(a, c, 0.0, 1.0, "Zinc2", 0.0);
        let (n, k, g) = (count(c - a, 1.15), count(e - b, 2.0), 0.045);
        // at the middle level a column is one strip, the gaps across it lines
        for i in 0..n { for j in 0..if near { k } else { 1 } {
            let (x0, x1) = (a + (c - a) * i as f64 / n as f64 + g, a + (c - a) * (i + 1) as f64 / n as f64 - g);
            let (t0, t1) = if near { (j as f64 / k as f64 + g / (e - b), (j + 1) as f64 / k as f64 - g / (e - b)) } else { (g / (e - b), 1.0 - g / (e - b)) };
            f(x0, x1, t0, t1, if !near { "Solar=" } else { or((i * 3 + j) % 7 == 0, "Solar2", "Solar") }, 0.03);
        } }
        if !near { for j in 1..k { let t = j as f64 / k as f64; f(a, c, t - g / (e - b), t + g / (e - b), "Zinc2", 0.05) } }
    }
    /// the same on a frame with legs
    fn rack(&mut self, r: Box4, z: f64, rise: f64) {
        self.panel(r, z, rise);
        if !self.m.near() { return }
        let k = count(r[2] - r[0], 3.4);
        for i in 0..=k { let x = r[0] + 0.1 + (r[2] - r[0] - 0.2) * i as f64 / k as f64; self.bx("Metal", x - 0.05, r[3] - 0.15, Z, x + 0.05, r[3] - 0.05, Z + z + rise - 0.03, "bt") }
        self.bx("Metal", r[0], r[3] - 0.12, Z + z + rise - 0.22, r[2], r[3] - 0.04, Z + z + rise - 0.1, "b");
    }
    /// A pool of any outline: a stone edge, a light shelf `shelf` wide round the inside (0 none), deep water.
    fn basin(&mut self, p: &[V2], edge: f64, z: f64, shelf: f64) {
        let (o, h) = (offset(p, edge), z + 0.16);
        let w = if self.m.near() {
            self.m.prism("Stone", &o, Z + z, Z + h, None, None);
            self.band("Stone", &o, p, h);
            let r: Vec<V2> = p.iter().rev().copied().collect();
            self.m.prism("Tile", &r, Z + h - 0.12, Z + h, None, None);
            h - 0.12
        } else { self.flat("Stone", &o, h); h + 0.03 };
        self.flat(if shelf > 0.0 { "Water2" } else { "Water" }, p, w);
        if shelf > 0.0 { self.flat("Water", &offset(p, -shelf), w + 0.02) }
    }
    /// a straight pool: steps and a shallow end at x0, lanes if it is for swimming
    fn lap(&mut self, r: Box4, z: f64, lanes: bool) {
        let [a, b, c, e] = r;
        self.basin(&rect(a, b, c, e), 0.42, z, 0.0);
        let w = z + if self.m.near() { 0.04 } else { 0.19 };
        let l = c - a;
        self.slab("Water2", a, b, a + l * 0.16, e, w + 0.02);
        self.slab("Water3", a, b, a + (l * 0.05).max(0.4), e, w + 0.035);
        if lanes && l > 7.0 { let n = count(e - b, 1.7); for i in 0..n { let y = b + (e - b) * (i as f64 + 0.5) / n as f64; self.line("Tile", a + l * 0.2, y - 0.09, c - 0.7, y + 0.09, w + 0.02) } }
    }
    fn tub(&mut self, x: f64, y: f64, r: f64) {
        let n = self.m.pick(14, 8, 6);
        self.block("Deck2", "Deck2", &oval(x, y, r + 0.55, r + 0.55, n, 0.0), 0.0, 0.42);
        self.flat("Stone", &oval(x, y, r + 0.14, r + 0.14, n, 0.0), 0.45);
        self.flat("Water2", &oval(x, y, r, r, n, 0.0), 0.47);
        self.flat("Water3", &oval(x, y, r * 0.5, r * 0.5, self.m.pick(14, 8, 4), 0.0), 0.485)
    }
    fn cabanas(&mut self, r: Box4) {
        let t = self.look.turn;
        self.set(r, t, |r, l, b| {
            let k = 1.max((l / 3.6) as i64);
            let s = 2.8f64.min(b - 0.4).min(l / k as f64 - 0.5);
            if s < 1.4 { return }
            for i in 0..k {
                let (x, q) = (l * ((i as f64 + 0.5) / k as f64 - 0.5), s / 2.0);
                if r.far() { r.slab("Deck2", x - q, -q, x + q, q, 0.22) } else { r.bx("Deck2", x - q, -q, Z, x + q, q, Z + 0.22, "b") }
                if !r.m.near() { r.slab("Canvas2", x - q * 0.75, -q * 0.7, x + q * 0.75, q * 0.5, 0.6) }
                if r.m.near() {
                    for sx in [-1.0, 1.0] { for sy in [-1.0, 1.0] { let (px, py) = (x + sx * (q - 0.06), sy * (q - 0.06)); r.bx("White", px - 0.06, py - 0.06, Z, px + 0.06, py + 0.06, Z + 2.4, "b") } }
                    r.bx("Canvas2", x - q * 0.75, -q * 0.7, Z + 0.22, x + q * 0.75, q * 0.5, Z + 0.6, "b");
                    r.bx("Canvas", x - q * 0.7, q * 0.2, Z + 0.6, x + q * 0.7, q * 0.48, Z + 0.78, "b");
                }
                let m = if r.look.shade == 1 { "Canvas2" } else { ["Canvas", "Canvas3"][(i % 2) as usize * (r.look.shade % 2)] };
                // a low four-sided roof of cloth
                let (p, top) = (rect(x - q - 0.1, -q - 0.1, x + q + 0.1, q + 0.1), [x, 0.0, Z + 3.0]);
                for j in 0..4 { r.m.poly(m, &[at(p[j], Z + 2.4), at(p[(j + 1) % 4], Z + 2.4), top]) }
                if r.m.near() { let m = or(r.look.shade == 1, "Canvas", "Canvas2"); r.m.prism(m, &p, Z + 2.14, Z + 2.4, None, None) }
            }
        });
    }
    /// a lawn of any outline, a little raised, mown in stripes if it is a plain one
    fn lawn_of(&mut self, p: &[V2], h: f64) {
        if self.m.mid() { self.m.prism("Stone", p, Z, Z + h, None, None) }
        self.flat("Stone", p, h);
        self.flat(or(self.far(), "Lawn~", "Lawn"), &offset(p, -0.16), h + 0.02);
    }
    /// a bar l long along x: counter, back shelf, stools on its south side
    fn bar(&mut self, x: f64, y: f64, l: f64) {
        self.bx("CoreWood", x - l / 2.0, y - 0.35, Z, x + l / 2.0, y + 0.35, Z + 1.08, "b");
        self.slab("Stone", x - l / 2.0 - 0.08, y - 0.45, x + l / 2.0 + 0.08, y + 0.4, 1.1);
        self.bx("CoreWood", x - l / 2.0, y + 1.3, Z, x + l / 2.0, y + 1.75, Z + 1.5, "b");
        if self.m.near() { let n = count(l, 0.85); for i in 0..n { let x = x - l / 2.0 + l * (i as f64 + 0.5) / n as f64; self.disc("Canvas", x, y - 0.95, 0.2, 0.68, 0.08, 6); self.bx("Metal", x - 0.03, y - 0.98, Z, x + 0.03, y - 0.92, Z + 0.68, "bt") } }
    }
    /// strings of lamps between points p and q, hanging a little
    fn string(&mut self, p: V3, q: V3) {
        if self.far() { return }
        let (d, l) = along([p[0], p[1]], [q[0], q[1]]);
        let n = if self.m.near() { count(l, 1.1) } else { 3 };
        let f = |t: f64| { let v = lerp(p, q, t); [v[0], v[1], v[2] - 1.6 * t * (1.0 - t)] };
        for i in 0..n {
            let (a, b) = (f(i as f64 / n as f64), f((i + 1) as f64 / n as f64));
            let s = [d[1] * 0.02, -d[0] * 0.02, 0.0];
            self.m.quad("Dark", add(a, s), add(b, s), sub(b, s), sub(a, s));
            if i > 0 && self.m.near() { self.bx("Lamp", a[0] - 0.09, a[1] - 0.09, a[2] - 0.16, a[0] + 0.09, a[1] + 0.09, a[2], "b") }
        }
    }
    /// posts and rails round an area, h high
    fn cage(&mut self, hx: f64, hy: f64, h: f64) {
        if !self.m.near() { return }
        for (n, x) in [(count(hx * 2.0, 3.2), true), (count(hy * 2.0, 3.2), false)] { for i in 0..=n { for s in [-1.0, 1.0] {
            let t = -1.0 + 2.0 * i as f64 / n as f64;
            if !x && (i == 0 || i == n) { continue }
            let q = if x { [t * hx, s * hy] } else { [s * hx, t * hy] };
            self.bx("Metal", q[0] - 0.05, q[1] - 0.05, Z, q[0] + 0.05, q[1] + 0.05, Z + h, "b");
        } } }
        for z in [1.0, h - 0.05] { for s in [-1.0, 1.0] {
            self.bx("Metal", -hx, s * hy - 0.03, Z + z, hx, s * hy + 0.03, Z + z + 0.07, "");
            self.bx("Metal", s * hx - 0.03, -hy, Z + z, s * hx + 0.03, hy, Z + z + 0.07, "");
        } }
    }
    /// a painted line t wide along a run of points
    fn mark(&mut self, p: &[V2], t: f64, z: f64) { if self.m.mid() { self.ribbon("White", p, t, z) } }
    fn mark_box(&mut self, hx: f64, hy: f64, t: f64, z: f64) { if self.m.mid() { let p = rect(-hx, -hy, hx, hy); self.band("White", &p, &offset(&p, -t), z) } }
    fn arc(x: f64, y: f64, r: f64, a: f64, b: f64, n: usize) -> Vec<V2> { (0..=n).map(|i| { let t = a + (b - a) * i as f64 / n as f64; [x + t.cos() * r, y + t.sin() * r] }).collect() }
    /// a glasshouse l by b: a gabled one, or a round hoop of film
    fn glasshouse(&mut self, l: f64, b: f64, hoop: bool) {
        let (q, s) = (l / 2.0, b / 2.0);
        let (hz, rz) = (2.2, 2.2 + b * 0.26);
        let form: Vec<V2> = if hoop { let n = self.m.pick(8, 5, 5); (0..=n).map(|i| { let t = PI * i as f64 / n as f64; [-t.cos() * s, t.sin() * s.min(2.9) * 1.05] }).collect() } else { vec![[-s, 0.0], [-s, hz], [0.0, rz], [s, hz], [s, 0.0]] };
        let skin = or(hoop, "Membrane", or(self.far(), "House~", "Rail"));
        let near = self.m.near();
        for w in form.windows(2) {
            let (p, r) = (w[0], w[1]);
            let skin = if self.far() && !hoop && p[0] == r[0] { "Rail" } else { skin };
            self.m.quad(skin, [-q, p[0], Z + p[1]], [q, p[0], Z + p[1]], [q, r[0], Z + r[1]], [-q, r[0], Z + r[1]]);
        }
        let skin = or(hoop, "Membrane", "Rail");
        for x in [q, -q] { let mut t: Vec<V3> = form.iter().map(|p| [x, p[0], Z + p[1]]).collect(); if x > 0.0 { t.reverse() } self.m.poly(skin, &t) }
        if self.far() { return }
        // the green inside, seen through the panes of the roof; then the ribs
        if !hoop { if self.m.mid() { for (a, b) in [(-s + 0.35, -0.35), (0.35, s - 0.35)] { let z = |y: f64| Z + rz - y.abs() / s * (rz - hz) + 0.02; let n = count(l, 2.4); for i in 0..n { let (x0, x1) = (-q + l * i as f64 / n as f64 + 0.25, -q + l * (i + 1) as f64 / n as f64 - 0.25); self.m.quad("Rail~", [x0, a, z(a)], [x1, a, z(a)], [x1, b, z(b)], [x0, b, z(b)]) } } } }
        let n = count(l, 1.2);
        let t = 0.05;
        for i in 0..=n { let x = -q + l * i as f64 / n as f64; let x = x.clamp(-q + t, q - t); for w in form.windows(2) { if !near && !hoop && w[0][0] == w[1][0] { continue } let (p, r) = (w[0], w[1]); let nz = { let (d, _) = along(p, r); [-d[1] * 0.04, d[0] * 0.04] }; self.m.quad("White", [x - t, p[0] + nz[0], Z + p[1] + nz[1]], [x + t, p[0] + nz[0], Z + p[1] + nz[1]], [x + t, r[0] + nz[0], Z + r[1] + nz[1]], [x - t, r[0] + nz[0], Z + r[1] + nz[1]]) } }
        if !hoop { for (y, z) in [(0.0, rz), (-s, hz), (s, hz)] { self.bx("White", -q - 0.05, y - 0.07, Z + z - 0.04, q + 0.05, y + 0.07, Z + z + 0.07, "b") } }
        self.bx("Dark", q, -0.5, Z, q + 0.04, 0.5, Z + 2.0, "bl");
    }
    /// a glass room under a planted roof, open to the terrace on its south side
    fn pavilion(&mut self, r: Box4) {
        let [a, b, c, e] = [r[0] + 0.5, r[1] + 0.9, r[2] - 0.5, r[3] - 0.2];
        if c - a < 2.4 || e - b < 2.0 { return }
        let h = 2.9;
        self.bx("Rail", a, b, Z, c, e, Z + h, "bt");
        let (n, k) = (count(c - a, 2.1), count(e - b, 2.1));
        if self.m.near() {
            for i in 0..=n { let x = a + (c - a) * i as f64 / n as f64; for y in [b, e] { self.bx("Wood", x - 0.09, y - 0.09, Z, x + 0.09, y + 0.09, Z + h, "bt") } }
            for i in 1..k { let y = b + (e - b) * i as f64 / k as f64; for x in [a, c] { self.bx("Wood", x - 0.09, y - 0.09, Z, x + 0.09, y + 0.09, Z + h, "bt") } }
        }
        let o = [a - 0.45, b - 0.9, c + 0.45, e + 0.15];
        if self.m.mid() { self.bx("Wood", o[0], o[1], Z + h, o[2], o[3], Z + h + 0.28, if self.m.near() { "" } else { "b" }) }
        self.slab(or(self.far(), "Sedum~", "Sedum"), o[0] + 0.2, o[1] + 0.2, o[2] - 0.2, o[3] - 0.2, h + 0.30);
        self.scatter(o, ((c - a) * (e - b) * 0.55) as usize, &["Sedum2", "Green2", "Flower", "Grass"], h + 0.3, [0.3, 0.5], |_, _| true);
        let m = count(c - a, 4.0);
        for i in 0..m { let p = oval(a + (c - a) * (i as f64 + 0.5) / m as f64, (b + e) / 2.0, 0.8, 0.8, self.m.pick(9, 6, 4), 0.0); self.block("Zinc", "Rail", &p, h + 0.28, 0.45) }
    }
    /// a tight field of raised beds: k crops in rows across area l by b
    fn crops(&mut self, l: f64, b: f64) {
        let mut q = self.dice(l, b);
        let (k, nx) = (count(b, 2.0), count(l, 6.0));
        let first = q.n(6);
        let sorts = [("Green2", 0.35), ("Crop", 0.5), ("Green", 0.8), ("Crop2", 0.4), ("Crop3", 0.6), ("Flower", 0.5)];
        for i in 0..k { for j in 0..nx {
            let (x0, x1) = (l * (j as f64 / nx as f64 - 0.5) + 0.35, l * ((j + 1) as f64 / nx as f64 - 0.5) - 0.35);
            let y = b * ((i as f64 + 0.5) / k as f64 - 0.5);
            let hw = (b / k as f64 * 0.5 - 0.34).min(0.75);
            let (m, h) = sorts[(first + i + j * 2) % 6];
            let r = [x0, y - hw, x1, y + hw];
            if self.far() { self.slab(row(m), r[0], r[1], r[2], r[3], 0.35 + h * 0.6); continue }
            self.m.prism("Wood", &rect(r[0], r[1], r[2], r[3]), Z, Z + 0.42, None, None);
            self.kerb_top("Wood", r, 0.1, 0.42);
            self.slab("Soil", r[0] + 0.1, r[1] + 0.1, r[2] - 0.1, r[3] - 0.1, 0.36);
            for v in self.m.pick(vec![-0.42, 0.42], vec![0.0], vec![]) { self.ridge(m, &[[x0 + 0.15, y + v * hw], [x1 - 0.15, y + v * hw]], hw * self.m.pick(0.86, 1.75, 1.0), Z + 0.34, h, 0.9) }
        } }
    }
    // ------------------------------------------------------------------ setting out
    /// planting along the roof's edges, as the number has it; gives back how far in it reaches: south, east, north, west
    fn edging(&mut self, k: usize) -> [f64; 4] {
        let bw = cl(self.s * 0.065, 0.55, 1.2);
        let (x0, y0, x1, y1, c) = (self.x0, self.y0, self.x1, self.y1, self.core);
        let rim = self.look.rim;
        let sides = [true, true, rim & 1 == 0 && self.d > 9.0 && k < 4, rim & 2 == 0 && self.w > 9.0 && k < 4];
        let all = [[x0, y0, x1, y0 + bw], [x1 - bw, y0 + bw, x1, y1], [x0, y1 - bw * 0.85, x1 - bw, y1], [x0, y0 + bw, x0 + bw * 0.85, if sides[2] { y1 - bw * 0.85 } else { y1 }]];
        let mut out = [0.0; 4];
        for i in 0..4 {
            if !sides[i] || k == 5 { continue }
            let r = all[i];
            out[i] = if i < 2 { bw } else { bw * 0.85 };
            // it stops short of the lift house
            let up = i % 2 == 1;
            let meets = c[2] > r[0] - 0.4 && c[0] < r[2] + 0.4 && c[3] > r[1] - 0.4 && c[1] < r[3] + 0.4;
            let parts: Vec<Box4> = if !meets { vec![r] } else if up { vec![[r[0], r[1], r[2], c[1] - 1.1]] } else { vec![[r[0], r[1], c[0] - 0.5, r[3]], [c[2] + 0.5, r[1], r[2], r[3]]] };
            for r in parts {
                let l = if up { r[3] - r[1] } else { r[2] - r[0] };
                if l < 0.9 { continue }
                match k {
                    // tubs with upright plants, some way apart
                    3 => { let n = count(l, 3.0); for j in 0..n { let t = (j as f64 + 0.5) / n as f64; let (x, y) = if up { ((r[0] + r[2]) / 2.0, r[1] + l * t) } else { (r[0] + l * t, (r[1] + r[3]) / 2.0) }; let q = bw * 0.48; self.block("Planter2", "Soil", &rect(x - q, y - q, x + q, y + q), 0.0, 0.55); self.wood([2, 6, 1][self.look.tree2 % 3], x, y, 0.45, [0.8, 0.62, 0.8][self.look.tree2 % 3]) } }
                    // a sheet of glass on a low kerb
                    4 => { let t = 0.16; let q = if up { [r[2] - t, r[1], r[2], r[3]] } else { [r[0], if i == 0 { r[1] } else { r[3] - t }, r[2], if i == 0 { r[1] + t } else { r[3] }] }; self.bx("Trim", q[0], q[1], Z, q[2], q[3], Z + 0.25, "b"); self.bx("Rail", q[0] + 0.05, q[1] + 0.05, Z + self.m.pick(0.25, 0.0, 0.0), q[2] - 0.05, q[3] - 0.05, Z + 1.15, "b"); out[i] = 0.3 }
                    _ => self.planter(r, k, 0.55, 0.5),
                }
            }
        }
        out
    }
    /// The free areas round the lift house inside the planting, the largest first; none much longer than `most` or more
    /// than about twice as long as wide.
    fn parts(&self, e: [f64; 4], gap: f64, most: V2) -> Vec<Box4> {
        let (i, c) = ([self.x0 + e[3] + gap, self.y0 + e[0] + gap, self.x1 - e[1] - gap, self.y1 - e[2] - gap * 0.7], self.core);
        let (l, r) = ([i[0], c[1], c[0] - 0.8, i[3]], [c[2] + 0.8, c[1], i[2], i[3]]); // beside the house
        let mut v: Vec<Box4> = vec![];
        if self.small { v.push([i[0], i[1], i[2], c[1] - 0.1]) }
        else if self.d >= self.w * 0.95 { v.push([i[0], i[1], i[2], c[1] - 1.3]); v.push(l); v.push(r) }
        else {
            // a wide roof: areas run from front to back beside the house, and one lies before it
            v.push([i[0], i[1], c[0] - 0.8, i[3]]); v.push([c[2] + 0.8, i[1], i[2], i[3]]); v.push([c[0].max(i[0]) - 0.1, i[1], c[2].min(i[2]) + 0.1, c[1] - 1.3]);
        }
        let mut out: Vec<Box4> = vec![];
        while let Some(q) = v.pop() {
            let (w, d) = (q[2] - q[0], q[3] - q[1]);
            if w < 1.5 || d < 1.5 { continue }
            let (l, b) = (w.max(d), w.min(d));
            let most = if w >= d { most } else { [most[1].max(most[0]), most[0].min(most[1])] };
            let cap = most[0].min((b * 2.05).max(7.0));
            // cut a long one: most of it stays whole, the rest is its own area
            if l > cap + 2.4 { let t = cap.max(l * if l > cap * 1.8 { 0.36 } else { 0.55 }); let g = 0.9; if w >= d { v.push([q[0], q[1], q[0] + t, q[3]]); v.push([q[0] + t + g, q[1], q[2], q[3]]) } else { v.push([q[0], q[1], q[2], q[1] + t]); v.push([q[0], q[1] + t + g, q[2], q[3]]) } continue }
            if b > most[1] + 3.0 { let t = (b * 0.6).min(most[1]); if w >= d { v.push([q[0], q[1], q[2], q[1] + t]); v.push([q[0], q[1] + t + 0.9, q[2], q[3]]) } else { v.push([q[2] - t, q[1], q[2], q[3]]); v.push([q[0], q[1], q[2] - t - 0.9, q[3]]) } continue }
            out.push(q);
        }
        let ar = |r: &Box4| (r[2] - r[0]) * (r[3] - r[1]);
        out.sort_by(|a, b| ar(b).partial_cmp(&ar(a)).unwrap());
        out
    }
    /// a smaller area beside the plan: what it holds is counted by k
    fn extra(&mut self, r: Box4, k: usize) {
        let t = self.look.turn ^ k;
        self.set(r, t, |r, l, b| {
            let (hl, hb) = (l / 2.0, b / 2.0);
            if b < 2.1 || l < 2.4 { if b > 1.0 { r.planter([-hl + 0.1, -hb.min(0.8), hl - 0.1, hb.min(0.8)], [0, 2, 3][k % 3], 0.6, 0.5) } return }
            match k % 8 {
                // dining: a frame overhead and tables in the sun
                0 => { let m = if l > 6.0 { l * 0.05 } else { hl }; r.arbor([-hl + 0.2, -hb + 0.3, m - 0.2, hb - 0.3], [1, 0, 2, 3][r.look.shade]); r.tables([m + 0.3, -hb + 0.1, hl, hb - 0.1], 3.2, 1); if l > 6.0 { r.board((m - hl) / 2.0, 0.0, (l * 0.4).min(3.4)) } }
                1 => { let p = pill(0.0, 0.0, hl - 0.2, hb - 0.2, 0.9, r.m.pick(4, 2, 1)); r.lawn_of(&p, 0.2); for i in 0..count(l, 6.5) { let s = if i % 2 == 0 { 1.0 } else { -1.0 }; r.tree(s * (hl - 1.1) * (1.0 - 0.5 * (i / 2) as f64), s * (hb - 1.0), 0.85, 0.15) } }
                2 => { let q = [-hl + 0.1, -hb + 0.1, hl - 0.1, hb - 0.1]; r.block("Planter", or(r.far(), "Sedum~", "Sedum"), &rect(q[0], q[1], q[2], q[3]), 0.0, 0.45); let n = count(l, 3.0); for i in 0..n { let (x, y) = (l * ((i as f64 + 0.5) / n as f64 - 0.5), b * 0.16 * if i % 2 == 0 { 1.0 } else { -1.0 }); r.wood(if i % 2 == 0 { r.look.tree } else { r.look.tree2 }, x, y, 0.4, 0.9) } r.scatter(q, (l * b * 0.5) as usize, &["Grass", "Flower", "Green2", "Sedum2"], 0.42, [0.32, 0.6], |_, _| true) }
                3 => { r.boards([-hl + 0.1, -hb + 0.1, hl - 0.1, hb - 0.1], 0.5, 0.0, 0.05); let n = count(l - 0.6, 5.0); for i in 0..n { let x = (l - 0.6) * ((i as f64 + 0.5) / n as f64 - 0.5); if b > 4.0 { r.lounge(x, 0.0, if i % 2 == 0 { 0.0 } else { PI }); } else { r.board(x, 0.0, 2.6) } r.sun(x + 0.3, 0.2, 1.5f64.min(hb), i) } }
                4 => r.cabanas([-hl, -hb, hl, hb]),
                5 => { let n = count(l, 1.7); for i in 0..n { let x = l * (i as f64 / n as f64 - 0.5); r.planter([x + 0.18, -hb + 0.1, x + l / n as f64 - 0.18, hb - 0.1], [2, 3, 0, 4][i % 4], 0.6, 0.45) } }
                6 => { r.tub(-hl + 1.9f64.min(hl), 0.0, 1.2f64.min(hb - 0.7)); if l > 6.0 { r.sunbeds([-hl + 4.2, 0.0], [hl - 0.2, 0.0], PI / 2.0, 2) } }
                _ => { let n = count(l - 0.4, 3.4); for i in 0..n { let x = (l - 0.4) * ((i as f64 + 0.5) / n as f64 - 0.5); let q = (hb - 0.4).min(1.25); r.planter([x - q, -q, x + q, q], [3, 4, 0][i % 3], 0.35, 0.6); r.wood(if i % 2 == 0 { 0 } else { 6 }, x, 0.0, 0.5, 0.8) } }
            }
        });
    }
    // ------------------------------------------------------------------ the plans: k picks one, l along x, b across
    fn garden(&mut self, k: usize, l: f64, b: f64) {
        let mut q = self.dice(l, b);
        let (hl, hb) = (l / 2.0, b / 2.0);
        let n = self.m.pick(26, 14, 8);
        match k {
            // a big lawn, its trees round the edge, a bench or two
            0 => {
                let p = match q.n(3) { 0 => oval(0.0, 0.0, hl - 0.5, hb - 0.5, n, 0.5), 1 => pill(0.0, 0.0, hl - 0.4, hb - 0.4, b * 0.3, self.m.pick(6, 3, 1)), _ => blob(0.0, 0.0, hl * 0.86, hb * 0.86, 0.8, &mut q, n) };
                self.lawn_of(&p, 0.18);
                let a = q.u(0.2, 1.2);
                if self.m.mid() { let i = [-hl * 0.66, -hb * 0.66, hl * 0.66, hb * 0.66]; self.stripes("Lawn2", i, a, 1.2, 2.4, 0.22) }
                let m = count(l + b, 4.6).max(3);
                for i in 0..m {
                    let t = 2.0 * PI * (i as f64 + q.u(0.1, 0.6)) / m as f64;
                    let (x, y) = ((t.cos() * hl * 1.08).clamp(-hl + 0.9, hl - 0.9), (t.sin() * hb * 1.08).clamp(-hb + 0.9, hb - 0.9));
                    self.wood(if q.f() < 0.75 { self.look.tree } else { self.look.tree2 }, x, y, 0.1, q.u(0.9, 1.35));
                    self.clump(q.of(&["Flower", "Grass", "Green2"]), x + 0.7, y - 0.5, Z + 0.1, 0.6, 0.5, 0.5);
                }
                self.scatter([-hl, -hb, hl, hb], (l * b * 0.12) as usize, &["Flower", "Green2", "Grass", "Flower2"], 0.0, [0.3, 0.5], |x, y| (x / hl).powi(2) + (y / hb).powi(2) > 1.18);
                if b > 7.0 { self.bench(-1.1, -hb + 0.05, 2.2); self.bench(1.5, hb - 0.55, 2.0) }
            }
            // a formal garden: clipped squares of flowers round a basin
            1 => {
                let (nx, ny) = ((count(l, 8.0) + 1) / 2 * 2, 2usize);
                let (cw, ch, g) = (l / nx as f64, b / ny as f64, cl(b * 0.045, 0.45, 0.8));
                let r0 = cl(b * 0.12, 0.7, 2.2);
                for i in 0..nx { for j in 0..ny {
                    let (x, y) = (-hl + cw * i as f64, -hb + ch * j as f64);
                    // paths between the squares; those at the middle stand back from the basin
                    let c = g.max(r0 * 0.62 + 0.3);
                    let gx = |k: usize| if k == 0 || k == nx { 0.0 } else if k * 2 == nx { c } else { g };
                    let gy = |k: usize| if k == 1 { c.min(ch * 0.3) } else { 0.0 };
                    let r = [x + gx(i), y + gy(j), x + cw - gx(i + 1), y + ch - gy(j + 1)];
                    let m = [["Flower", "Flower2"], ["Grass", "Flower"]][(self.look.shade) / 2][(i + j) % 2];
                    self.slab(if self.far() { row(m) } else { "Soil" }, r[0], r[1], r[2], r[3], 0.05);
                    let t = 0.55;
                    let c = [[r[0] + t / 2.0, r[1] + t / 2.0], [r[2] - t / 2.0, r[1] + t / 2.0], [r[2] - t / 2.0, r[3] - t / 2.0], [r[0] + t / 2.0, r[3] - t / 2.0]];
                    self.ridge("Green", &[c[0], c[1], c[2], c[3], c[0]], t, Z, 0.6, 0.0);
                    let rows = count(r[3] - r[1] - 1.2, 1.0);
                    if self.m.mid() { for v in 0..rows { let y = r[1] + 0.75 + (r[3] - r[1] - 1.5) * (v as f64 + 0.5) / rows as f64; self.ridge(m, &[[r[0] + 0.75, y], [r[2] - 0.75, y]], (r[3] - r[1] - 1.3) / rows as f64 * 1.0, Z, 0.36, 0.5) } }
                    let (x, y) = ((r[0] + r[2]) / 2.0, (r[1] + r[3]) / 2.0);
                    if cw > 4.0 { self.wood([2, 0, 3][self.look.tree2 % 3], x, y, 0.0, 0.95) }
                } }
                let p = oval(0.0, 0.0, r0 + 1.1, r0 + 1.1, n, 0.0);
                self.flat("Stone", &p, 0.07);
                if self.m.mid() { self.band("Paver2", &offset(&p, -0.15), &offset(&p, -0.4), 0.09) }
                self.basin(&oval(0.0, 0.0, r0, r0, n, 0.0), 0.32, 0.25, 0.0);
                self.block("Stone", "Stone", &oval(0.0, 0.0, 0.3, 0.3, 6, 0.0), 0.2, 0.7);
            }
            // a wild meadow, a boardwalk winding through it
            2 => {
                self.block("Planter", or(self.far(), "Sedum~", "Sedum"), &rect(-hl, -hb, hl, hb), 0.0, 0.28);
                let sorts = ["Grass", "Flower", "Green2", "Flower2", "Sedum2", "Flower"];
                let c: Vec<([f64; 4], &str)> = (0..count(l * b, 26.0)).map(|i| ([q.u(-hl, hl) * 0.86, q.u(-hb, hb) * 0.82, q.u(1.3, 2.9), q.u(1.0, 2.1)], sorts[i % 6])).collect();
                let (amp, w0, s) = (hb * 0.42, 2.0 * PI / l * if l > 16.0 { 1.4 } else { 1.0 }, q.u(0.0, 6.28));
                let way = move |x: f64| amp * (x * w0 + s).sin();
                for (r, m) in &c { let p = blob(r[0].clamp(-hl + r[2], (hl - r[2]).max(-hl + r[2])), r[1].clamp(-hb + r[3], (hb - r[3]).max(-hb + r[3])), r[2] * 0.95, r[3] * 0.95, 0.8, &mut self.dice(r[0], r[1]), self.m.pick(12, 8, 5)); self.flat(or(self.far(), afar(m), m), &p, 0.30 + r[2] * 0.01) }
                for (r, m) in &c {
                    let t = [r[0] - r[2], r[1] - r[3], r[0] + r[2], r[1] + r[3]];
                    let (rx, ry) = (r[2], r[3]);
                    self.scatter([t[0].max(-hl), t[1].max(-hb), t[2].min(hl), t[3].min(hb)], (rx * ry * 2.6) as usize, &[m, m, "Green2"], 0.28, [0.28, 0.5], |x, y| ((x - r[0]) / rx).powi(2) + ((y - r[1]) / ry).powi(2) < 1.0 && (y - way(x)).abs() > 1.2);
                }
                let k = self.m.pick(28, 14, 7);
                let p: Vec<V2> = (0..=k).map(|i| { let x = -hl + l * i as f64 / k as f64; [x, way(x)] }).collect();
                self.ribbon("Stone", &p, 1.6, 0.42);
                if self.m.near() { for i in 0..(l / 1.1) as usize { let x = -hl + 0.5 + i as f64 * 1.1; let d = amp * w0 * (x * w0 + s).cos(); let n = 0.5 / (1.0 + d * d).sqrt(); self.ribbon("Paver2", &[[x, way(x)], [x + n * 0.5, way(x + n * 0.5)]], 1.6, 0.435) } }
                for x in [-hl * 0.45, hl * 0.5] { if b > 6.0 { let y = way(x) + if way(x) > 0.0 { -1.7 } else { 1.7 }; self.flat("Stone", &oval(x, y, 1.6, 1.6, self.m.pick(16, 10, 6), 0.0), 0.44); self.at(0.0, 0.0, 0.42, 0.0, |r| r.bench(x - 0.9, y - 0.25, 1.8)) } }
                for i in 0..count(l * b, 44.0) { let (x, y) = (q.u(-hl + 1.2, hl - 1.2), q.u(-hb + 1.2, (hb - 1.2).max(-hb + 1.3))); let y = if (y - way(x)).abs() < 2.0 { way(x) + 2.1 * (y - way(x)).signum() } else { y }; if y.abs() < hb - 0.5 { self.wood([3, 1, 6, 0][(self.look.tree2 + i / 3) % 4], x, y, 0.25, q.u(0.8, 1.25)) } }
                for _ in 0..count(l * b, 60.0) { let (x, y) = (q.u(-hl + 0.8, hl - 0.8), q.u(-hb + 0.8, hb - 0.8)); if (y - way(x)).abs() > 1.4 { self.at(0.0, 0.0, 0.25, 0.0, |r| r.rock(x, y, 0.6)) } }
            }
            // a grove: upright trees on a grid in pale gravel, long benches between
            3 => {
                self.slab("Gravel2", -hl, -hb, hl, hb, 0.05);
                let s = cl(b / 5.0, 2.9, 3.9);
                let (nx, ny) = (count(l, s), count(b, s));
                let rill = ny >= 3;
                let kind = [1, 1, 0, 6][self.look.tree2 % 4];
                for i in 0..nx { for j in 0..ny {
                    let (x, y) = (l * ((i as f64 + 0.5) / nx as f64 - 0.5), b * ((j as f64 + 0.5) / ny as f64 - 0.5));
                    if rill && j == ny / 2 { continue }
                    let t = 0.72;
                    if self.m.mid() { self.flat("Stone", &rect(x - t - 0.12, y - t - 0.12, x + t + 0.12, y + t + 0.12), 0.08) }
                    if self.far() { self.slab("Green2~", x - t, y - t, x + t, y + t, 0.4) } else { self.m.bx("Green2", x - t, y - t, Z, x + t, y + t, Z + 0.4, "b") }
                    self.wood(kind, x, y, 0.3, q.u(0.85, 1.1));
                } }
                if rill { let y = b * ((ny / 2) as f64 + 0.5) / ny as f64 - hb; self.basin(&rect(-hl + 1.0, y - 0.55, hl - 1.0, y + 0.55), 0.3, 0.1, 0.0); if s > 3.0 { for i in 0..nx - 1 { let x = l * ((i as f64 + 1.0) / nx as f64 - 0.5); if i % 2 == 0 { self.bench(x - 0.9, y + 1.0, 1.8) } } } }
            }
            // broad timber steps climbing to a corner, planting on every one
            4 => {
                let m = cl((b / 2.6).floor(), 2.0, 5.0) as usize;
                let (dx, dy) = (l * 0.8 / m as f64, b * 0.8 / m as f64);
                self.floor([-hl, -hb, hl, hb], [0, 9, 1, 4][self.look.floor % 4], 0.02);
                for i in 0..m {
                    let (x, y, h) = (-hl + l * 0.16 + dx * i as f64, -hb + b * 0.16 + dy * i as f64, 0.42);
                    let z = h * i as f64;
                    let near = self.m.near();
                    self.bx("Deck2", x, y, Z + z * near as u8 as f64, hl, hb, Z + z + h, "bt");
                    self.boards([x, y, hl, hb], 0.55, if i % 2 == 0 { 0.0 } else { PI / 2.0 }, z + h);
                    // the planted strip along the edge of the step
                    let w = (dx.min(dy) * 0.42).min(1.3);
                    let kind = [2, 3, 0, 4][(i + self.look.tree) % 4];
                    if i + 1 < m || m < 3 {
                        let long = hl - x - dx - w;
                        self.at(0.0, 0.0, z + h, 0.0, |r| { r.planter([x + 0.15, y + 0.12, x + 0.15 + w, hb - 0.2], kind, 0.45, 0.22); r.planter([x + w + 0.9, y + 0.12, x + w + 0.9 + long.max(0.6), y + 0.12 + w], kind, 0.45, 0.22) });
                        if dx > 2.4 { let (tx, ty) = (x + 0.15 + w / 2.0, y + (hb - y) * q.u(0.3, 0.7)); self.wood(self.look.tree, tx, ty, z + h + 0.2, 0.9) }
                    }
                }
                let z = 0.42 * m as f64;
                let (x, y) = (hl - dx * 0.75, hb - dy * 0.75);
                self.at(0.0, 0.0, z, 0.0, |r| { if dx.min(dy) > 2.4 { r.lounge(x, y, 0.0); r.sun(x + 0.4, y, 1.6, 0) } else { r.wood(r.look.tree, x, y, 0.0, 1.0) } });
            }
            // an orchard: square planters each with its tree, set in grass or paving
            5 => {
                let s = cl(b / 4.0, 3.1, 4.4);
                let (nx, ny) = (count(l, s), count(b, s));
                let grass = self.look.shade % 2 == 0;
                if grass { let p = rect(-hl, -hb, hl, hb); self.lawn_of(&p, 0.12); for i in 1..nx { let x = l * (i as f64 / nx as f64 - 0.5); self.slab("Stone", x - 0.4, -hb, x + 0.4, hb, 0.16) } for j in 1..ny { let y = b * (j as f64 / ny as f64 - 0.5); self.slab("Stone", -hl, y - 0.4, hl, y + 0.4, 0.165) } }
                for i in 0..nx { for j in 0..ny {
                    let (x, y, t) = (l * ((i as f64 + 0.5) / nx as f64 - 0.5), b * ((j as f64 + 0.5) / ny as f64 - 0.5), 1.0);
                    if nx > 3 && ny > 2 && i == nx / 2 && j == ny / 2 { self.lounge(x, y, 0.0); continue }
                    let under = ["Flower", "Grass", "Green2"][(i + j) % 3];
                    self.block("Planter", if self.far() { row(under) } else { "Soil" }, &rect(x - t, y - t, x + t, y + t), 0.0, 0.7);
                    if self.m.mid() { self.ridge(under, &[[x - t * 0.7, y - t * 0.7], [x + t * 0.7, y - t * 0.7], [x + t * 0.7, y + t * 0.7], [x - t * 0.7, y + t * 0.7], [x - t * 0.7, y - t * 0.7]], 0.55, Z + 0.6, 0.35, 0.4) }
                    self.wood([0, 0, 4, 6][self.look.tree2 % 4], x, y, 0.55, q.u(0.95, 1.1) * s / 3.7);
                } }
            }
            // raked gravel round islands of moss, stone and pine
            6 => {
                self.block("Planter2", "Gravel2", &rect(-hl, -hb, hl, hb), 0.0, 0.14);
                if self.m.near() { let k = (b / 0.7) as i64; for i in 0..k { let y = -hb + b * (i as f64 + 0.5) / k as f64; self.slab("Stone", -hl + 0.2, y - 0.05, hl - 0.2, y + 0.05, 0.155) } }
                let m = count(l * b, 75.0).max(2);
                for i in 0..m {
                    let x = l * ((i as f64 + 0.5) / m as f64 - 0.5) + q.u(-0.6, 0.6);
                    let y = hb * [0.42, -0.46, 0.05, 0.5, -0.4][(i + self.look.tree) % 5];
                    let r = (b * q.u(0.16, 0.26)).min(l / m as f64 * 0.62).max(0.8);
                    let (x, y) = (x.clamp(-hl + r * 1.4, (hl - r * 1.4).max(-hl + r * 1.4)), y.clamp(-hb + r * 1.1, (hb - r * 1.1).max(-hb + r * 1.1)));
                    let p = blob(x, y, r * 1.2, r * 0.86, 0.8, &mut q, self.m.pick(18, 10, 6));
                    if self.m.near() { for (i, g) in [1.35, 1.25, 0.95, 0.85, 0.55, 0.45].iter().enumerate() { let c: Vec<V2> = offset(&p, *g).iter().map(|v| [v[0].clamp(-hl + 0.2, hl - 0.2), v[1].clamp(-hb + 0.2, hb - 0.2)]).collect(); self.flat(or(i % 2 == 0, "Stone", "Gravel2"), &c, 0.165 + i as f64 * 0.012) } }
                    self.block("Green2", or(self.far(), "Green2~", "Green2"), &p, 0.1, 0.2);
                    match (i + self.look.tree2) % 3 { 0 => self.wood(3, x - r * 0.45, y + r * 0.2, 0.25, 0.8 + r * 0.12), 1 => self.wood(4, x - r * 0.3, y + r * 0.15, 0.25, 0.75 + r * 0.1), _ => { self.wood(6, x - r * 0.5, y + r * 0.1, 0.25, 0.7); self.wood(3, x + r * 0.3, y + r * 0.35, 0.25, 0.7) } }
                    for (dx, dy, s) in [(0.45, -0.35, 1.05), (0.9, 0.0, 0.7), (-0.25, -0.65, 0.7)] { self.at(0.0, 0.0, 0.2, 0.0, |g| g.rock(x + dx * r, y + dy * r, s * (r / 2.0).min(1.0))) }
                }
                // a timber deck to sit on, stepping stones to it
                let (w, t) = ((l * 0.24).min(5.0), (b * 0.3).min(3.4));
                self.block("Deck2", "Deck~", &rect(-hl, -hb, -hl + w, -hb + t), 0.1, 0.35);
                if b > 7.0 { self.at(0.0, 0.0, 0.4, 0.0, |r| r.arbor([-hl + 0.1, -hb + 0.2, -hl + w - 0.1, -hb + t - 0.2], 0)) }
                if self.m.mid() { for i in 0..((l - w) / 1.1) as usize { let x = -hl + w + 0.7 + i as f64 * 1.1; self.flat("Stone", &oval(x, -hb + t * 0.5 + (x * 0.7).sin() * 0.5, 0.42, 0.36, 6, x), 0.22) } }
            }
            // ribbons: grass, lavender, stone and leaves in long bands laid slantwise
            _ => {
                let a: f64 = q.of(&[0.32, 0.55, -0.42, 0.0]);
                let nv = [-a.sin(), a.cos()];
                let p = rect(-hl, -hb, hl, hb);
                let hi = p.iter().map(|v| v[0] * nv[0] + v[1] * nv[1]).fold(f64::MIN, f64::max);
                let kinds: [(&str, f64); 6] = [("Lawn", 2.6), ("Flower", 1.2), ("Stone", 1.1), ("Grass", 1.7), ("Lawn", 1.9), ("Green", 1.0)];
                let (mut t, mut i) = (-hi, q.n(6));
                while t < hi - 0.2 {
                    let (m, w) = kinds[i % 6];
                    let w = w * cl(b / 11.0, 0.8, 1.5) * q.u(0.85, 1.25);
                    let g = cut(&cut(&p, nv, (t + w).min(hi)), [-nv[0], -nv[1]], -t);
                    if g.len() > 2 && area(&g) > 0.3 {
                        let leafy = matches!(m, "Flower" | "Grass" | "Green");
                        self.flat(if self.far() && m != "Stone" { afar(m) } else if leafy { "Soil" } else { m }, &g, 0.10);
                        if leafy && self.m.mid() {
                            // rows of plants, as long as the band is at that place
                            let rows = count(w, 0.95);
                            for j in 0..rows {
                                let c = t + w * (j as f64 + 0.5) / rows as f64;
                                let s = cut(&cut(&p, nv, c + 0.05), [-nv[0], -nv[1]], 0.05 - c);
                                let d = [nv[1], -nv[0]];
                                let u: Vec<f64> = s.iter().map(|v| v[0] * d[0] + v[1] * d[1]).collect();
                                let (lo, up) = (u.iter().cloned().fold(f64::MAX, f64::min) + 0.35, u.iter().cloned().fold(f64::MIN, f64::max) - 0.35);
                                if up - lo > 0.8 { let at = |u: f64| [d[0] * u + nv[0] * c, d[1] * u + nv[1] * c]; self.ridge(m, &[at(lo), at(up)], w / rows as f64 * 1.05, Z + 0.05, match m { "Grass" => 0.75, "Green" => 0.8, _ => 0.5 }, if m == "Green" { 0.0 } else { 0.9 }) }
                            }
                        }
                        if m == "Lawn" { let d = [nv[1], -nv[0]]; let c = t + w / 2.0; for u in 0..2 { let s = q.u(-0.42, 0.42) * l; let v = [d[0] * s + nv[0] * c, d[1] * s + nv[1] * c]; if u < 1 + (l > 14.0) as usize && v[0].abs() < hl - 1.0 && v[1].abs() < hb - 1.0 { self.wood(if u == 0 { self.look.tree } else { self.look.tree2 }, v[0], v[1], 0.1, q.u(0.9, 1.2)) } } }
                    }
                    t += w; i += 1;
                }
            }
        }
    }
    fn pools(&mut self, k: usize, l: f64, b: f64) {
        let mut q = self.dice(l, b);
        let (hl, hb) = (l / 2.0, b / 2.0);
        let n = self.m.pick(30, 16, 9);
        match k {
            // lanes along one side, a row of beds, then grass, a frame or cabanas
            0 => {
                let (pw, pl) = (cl(b * 0.32, 1.8, 7.2), (l - 1.4).min(26.0));
                self.lap([-pl / 2.0, -hb + 0.6, pl / 2.0, -hb + 0.6 + pw], 0.0, true);
                let y = -hb + pw + 1.3;
                if hb - y > 2.0 { self.sunbeds([-pl / 2.0, y + 1.1], [pl / 2.0, y + 1.1], PI / 2.0, 3) }
                let y = y + 3.2;
                if hb - y > 2.4 { match q.n(3) {
                    0 => { self.lawn_of(&rect(-hl + 0.3, y, hl - 0.3, hb - 0.2), 0.16); let k = count(l, 5.0); for i in 0..k { self.tree(l * ((i as f64 + 0.5) / k as f64 - 0.5), (y + hb) / 2.0 + 0.4 * if i % 2 == 0 { 1.0 } else { -1.0 }, 1.05, 0.1) } }
                    1 => { self.floor([-hl, y, hl, hb], [6, 8, 1][self.look.shade % 3], 0.02); let t = hb.min(y + 3.4); self.cabanas([-hl + 0.2, y + 0.2, hl - 0.2, t]); if hb - t > 2.2 { self.tables([-hl, t, hl, hb], 3.4, 1) } }
                    _ => { self.arbor([-hl + 0.3, y + 0.3, hl * 0.1, hb - 0.3], [0, 1, 2, 3][self.look.shade]); self.tables([hl * 0.14, y, hl, hb], 3.3, 1) }
                } }
            }
            // a pool round two sides of a raised sun deck
            1 => {
                let (w, x, y) = (cl(b * 0.25, 1.7, 5.6), hl.min(15.0) - 0.6, hb - 0.6);
                let p = [[-x, -y], [x, -y], [x, -y + w], [-x + w, -y + w], [-x + w, y], [-x, y]];
                self.basin(&p, 0.42, 0.0, 0.0);
                let z = if self.m.near() { 0.06 } else { 0.21 };
                self.slab("Water2", -x, y - (y * 0.5).min(3.0), -x + w, y, z);
                self.slab("Water2", x - (x * 0.3).min(3.5), -y, x, -y + w, z);
                self.line("Water3", x - 0.9, -y, x, -y + w, z + 0.015);
                let r = [-x + w + 0.7, -y + w + 0.7, x, y];
                if r[3] - r[1] > 1.6 {
                    self.bx("Deck2", r[0], r[1], Z, r[2], r[3], Z + 0.4, "bt");
                    self.boards(r, 0.5, if q.f() < 0.5 { 0.0 } else { PI / 4.0 }, 0.4);
                    let rows = 1.max(((r[3] - r[1] - 0.6) / 3.1) as i64);
                    let tail = if r[2] - r[0] > 7.0 { 3.0 } else { 0.0 };
                    self.at(0.0, 0.0, 0.4, 0.0, |m| {
                        for i in 0..rows { let v = r[1] + 1.5 + 3.1 * i as f64; if v + 0.8 < r[3] { m.sunbeds([r[0] + 0.4, v], [r[2] - 0.4 - tail, v], PI / 2.0, 2 + (i % 2) as usize) } }
                        if tail > 0.0 { m.planter([r[2] - 2.4, r[1] + 0.3, r[2] - 0.3, r[3] - 0.3], 2, 0.5, 0.4); let k = count(r[3] - r[1], 4.0); for i in 0..k { m.tree(r[2] - 1.35, r[1] + (r[3] - r[1]) * (i as f64 + 0.5) / k as f64, 1.0, 0.4) } }
                    });
                }
            }
            // a freeform pool in a lawn, an island in it
            2 => {
                let fine = blob(0.0, 0.0, (hl * 0.60).min(10.5), (hb * 0.56).min(8.0), 1.0, &mut Dice(q.0), 36);
                let p = blob(0.0, 0.0, (hl * 0.60).min(10.5), (hb * 0.56).min(8.0), 1.0, &mut q, n);
                self.lawn_of(&pill(0.0, 0.0, hl - 0.1, hb - 0.1, 1.2, self.m.pick(4, 2, 1)), 0.10);
                self.flat("Paver", &offset(&p, cl(b * 0.12, 0.9, 2.3)), 0.14);
                self.basin(&p, 0.4, 0.13, cl(b * 0.05, 0.3, 0.9));
                if hb > 5.0 { let (x, y, r) = (hl * 0.16, hb * 0.06, (hb * 0.14).min(1.5)); self.block("Stone", "Stone", &blob(x, y, r + 0.25, r * 0.85 + 0.25, 0.6, &mut q, self.m.pick(12, 8, 6)), 0.1, 0.35); self.flat("Green2~", &oval(x, y, r, r * 0.8, self.m.pick(10, 6, 5), 0.0), 0.47); self.wood([5, 4, 6][self.look.tree2 % 3], x, y, 0.4, 1.0); self.at(0.0, 0.0, 0.3, 0.0, |m| { m.rock(x + r, y - r * 0.4, 0.6); m.rock(x - r * 0.8, y + r * 0.7, 0.45) }) }
                let m = count(l + b, 3.4);
                for i in 0..m {
                    let t = 2.0 * PI * (i as f64 + 0.5) / m as f64;
                    let g = fine.iter().min_by(|a, c| { let f = |v: &V2| ((v[1].atan2(v[0]) - t + 3.0 * PI).rem_euclid(2.0 * PI) - PI).abs(); f(a).partial_cmp(&f(c)).unwrap() }).copied().unwrap_or([0.0; 2]);
                    let e = 1.0 + 1.7 / g[0].hypot(g[1]).max(0.5);
                    let (x, y) = (g[0] * e, g[1] * e);
                    if x.abs() > hl - 0.9 || y.abs() > hb - 0.9 { continue }
                    if i % 4 == 3 { self.sun(x * 1.03, y * 1.03, 1.3, i / 4) } else { self.sunbed(x, y, y.atan2(x)); if self.far() { self.flat("Canvas2", &oval(x, y, 0.6, 0.6, 4, 0.5), 0.3) } }
                }
                for (i, (sx, sy)) in [(-1.0, 1.0), (1.0, 1.0), (1.0, -1.0), (-1.0, -1.0)].iter().enumerate() {
                    if b < 6.0 && i % 2 == 0 { continue }
                    self.wood(if i % 2 == 0 { self.look.tree } else { self.look.tree2 }, sx * (hl - 1.2), sy * (hb - 1.2), 0.1, 1.2);
                    self.scatter([sx * (hl - 1.6) - 1.4, sy * (hb - 1.5) - 1.3, sx * (hl - 1.6) + 1.4, sy * (hb - 1.5) + 1.3], 7, &["Flower", "Grass", "Green2"], 0.1, [0.35, 0.6], |_, _| true);
                }
            }
            // a round pool in rings of two stones, beds like the hours of a clock
            3 => {
                let r = cl(b * 0.27, 1.5, 7.0);
                let x = if l > b * 1.3 { -(l - b) * 0.42 } else { 0.0 };
                let eight = self.look.shade == 1;
                let m = if eight { 8 } else { self.m.pick(32, 16, 10) };
                let kt = if eight { 0.5 } else { 0.0 };
                let step = cl(b * 0.055, 0.6, 1.1);
                let rings = ((hb - r - 0.7) / step) as i64;
                for i in (0..rings.max(1)).rev() { let g = r + 0.6 + step * (i + 1) as f64; if g < hb { self.flat(or(i % 2 == 0, "Paver2", "Stone"), &oval(x, 0.0, g, g, m, kt), 0.04 + 0.02 * (rings - i) as f64) } }
                self.basin(&oval(x, 0.0, r, r, m, kt), 0.45, 0.18, if r > 2.5 { 0.8 } else { 0.0 });
                let g = r + 2.0;
                if g + 1.0 < hb + 0.3 {
                    let c = (2.0 * PI * g / 1.9) as usize;
                    for i in 0..c { let t = 2.0 * PI * (i as f64 + 0.5) / c as f64; let (px, py) = (x + t.cos() * g, t.sin() * g); if i % 4 == 3 { self.sun(x + t.cos() * (g + 0.3), t.sin() * (g + 0.3), 1.25, i / 4) } else { self.sunbed(px, py, t); if self.far() { self.flat("Canvas2", &oval(px, py, 0.6, 0.6, 4, 0.5), 0.35) } } }
                }
                // planting in the corners the circle leaves
                for (sx, sy) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] {
                    let (cx, w) = (if sx < 0.0 { -hl } else { (x + hb).min(hl) }, hb * 0.40);
                    let mut p = vec![[cx, sy * hb], [cx - sx * w, sy * hb], [cx - sx * w * 0.36, sy * (hb - w * 0.36)], [cx, sy * (hb - w)]];
                    if area(&p) < 0.0 { p.reverse() }
                    if w > 1.2 { self.block("Planter", or(self.far(), "Green2~", "Soil"), &p, 0.0, 0.45); self.scatter([cx.min(cx - sx * w * 0.8), (sy * hb).min(sy * (hb - w * 0.8)), cx.max(cx - sx * w * 0.8), (sy * hb).max(sy * (hb - w * 0.8))], (w * w * 1.1) as usize, &["Green2", "Flower", "Grass", "Green"], 0.42, [0.4, 0.65], |x, y| (x - cx).abs() + (y - sy * hb).abs() < w * 0.95); self.wood(self.look.tree, cx - sx * w * 0.32, sy * (hb - w * 0.32), 0.4, 0.95) }
                }
                let rest = hl - (x + hb);
                if rest > 2.4 { let c = x + hb + rest / 2.0; let r = (rest / 2.0 - 0.8).min(hb - 1.0).min(1.7); self.tub(c, -hb * 0.45, r.max(0.8)); if b > 6.0 { self.lounge(c, hb * 0.45, 0.0); self.sun(c + 0.3, hb * 0.45, 1.5, 1) } }
            }
            // two pools on two levels, water falling from one to the other, a bridge
            4 => {
                let (h, xm) = (0.95, -l * 0.04);
                self.bx("Stone", -hl, -hb, Z, xm, hb, Z + h, "bt");
                self.floor([-hl, -hb, xm, hb], [5, 0, 7, 6][self.look.floor % 4], h);
                let (w, w2) = (cl(b * 0.30, 1.6, 5.5), cl(b * 0.42, 2.0, 8.0));
                let y = -hb + 0.8 + w2 / 2.0;
                let u = [(-hl + 1.0).max(xm - 10.0), y - w / 2.0, xm - 0.05, y + w / 2.0];
                self.at(0.0, 0.0, h, 0.0, |r| r.lap(u, 0.0, false));
                let low = [xm + 0.12, y - w2 / 2.0, (hl - 1.0).min(xm + 13.0), y + w2 / 2.0];
                self.basin(&rect(low[0], low[1], low[2], low[3]), 0.42, 0.0, 0.0);
                let z = if self.m.near() { 0.06 } else { 0.21 };
                self.slab("Water2", low[2] - (low[2] - low[0]) * 0.2, low[1], low[2], low[3], z);
                self.slab("Water3", low[0], u[1] + 0.2, low[0] + 0.7, u[3] - 0.2, z + 0.015);
                self.m.quad("Water3", [xm + 0.02, u[1] + 0.2, Z], [xm + 0.02, u[3] - 0.2, Z], [xm + 0.02, u[3] - 0.2, Z + h + 0.1], [xm + 0.02, u[1] + 0.2, Z + h + 0.1]);
                // the bridge over the lower pool, steps between the levels
                let x = low[0] + (low[2] - low[0]) * 0.52;
                self.bx("Deck", x - 0.8, low[1] - 0.7, Z + 0.35, x + 0.8, low[3] + 0.7, Z + 0.5, "");
                for s in [-0.75, 0.75] { self.bx("Wood", x + s - 0.05, low[1] - 0.6, Z + 1.2, x + s + 0.05, low[3] + 0.6, Z + 1.32, ""); if self.m.near() { let k = count(w2 + 1.2, 1.4); for i in 0..=k { let v = low[1] - 0.6 + (w2 + 1.2) * i as f64 / k as f64; self.bx("Wood", x + s - 0.04, v - 0.04, Z + 0.5, x + s + 0.04, v + 0.04, Z + 1.2, "b") } } }
                let v = low[3] + 1.2;
                if hb - v > 1.2 { let t = (v + 2.4).min(hb); for i in 0..2 { self.bx("Stone", xm, v, Z, xm + 0.42 * (2 - i) as f64, t, Z + h * (i + 1) as f64 / 3.0, "bl") } }
                let v = u[3] + 1.2;
                if hb - v > 1.8 { self.at(0.0, 0.0, h, 0.0, |r| { r.sunbeds([-hl + 0.8, v + 0.9], [xm - 0.5, v + 0.9], PI / 2.0, 3); if hb - v > 4.4 { r.cabanas([-hl + 0.3, v + 2.4, xm - 0.4, (v + 5.6).min(hb)]) } }) }
                let v = low[3] + 1.2;
                if hb - v > 1.8 { self.sunbeds([xm + 1.6, v + 0.9], [hl - 0.4, v + 0.9], PI / 2.0, 3); if hb - v > 4.6 { let r = [xm + 0.6, v + 2.5, hl, hb]; let p = rect(r[0], r[1], r[2], r[3]); self.lawn_of(&p, 0.16); let k = count(r[2] - r[0], 4.5); for i in 0..k { self.tree(r[0] + (r[2] - r[0]) * (i as f64 + 0.5) / k as f64, (r[1] + r[3]) / 2.0, 1.1, 0.1) } } }
            }
            // a chequer of grass and stone; the pool takes a block of its squares
            5 => {
                let s = cl(b / 5.0, 1.9, 3.5);
                let (nx, ny) = (count(l, s).max(3), count(b, s).max(3));
                let (pi, pj) = (((nx as f64 * 0.6) as usize).max(1), ((ny as f64 * 0.42) as usize).max(1));
                let (i0, j0) = (q.n(nx - pi + 1).clamp((nx - pi).min(1), nx - pi), q.n(ny - pj + 1).clamp((ny - pj).min(1), ny - pj));
                let (cw, ch) = (l / nx as f64, b / ny as f64);
                for i in 0..nx { for j in 0..ny {
                    if i >= i0 && i < i0 + pi && j >= j0 && j < j0 + pj { continue }
                    let (x, y) = (-hl + cw * i as f64, -hb + ch * j as f64);
                    let g = 0.1;
                    let r = [x + g, y + g, x + cw - g, y + ch - g];
                    let (cx, cy) = (x + cw / 2.0, y + ch / 2.0);
                    if (i + j) % 2 == 0 {
                        match (i * 5 + j * 3 + self.look.tree) % 4 {
                            0 => { self.planter(r, [2, 3, 0][(i + j / 2) % 3], 0.5, 0.4); if s > 2.3 { self.wood(self.look.tree, cx, cy, 0.4, 0.95) } }
                            _ => { let p = rect(r[0], r[1], r[2], r[3]); self.lawn_of(&p, 0.2) }
                        }
                    } else {
                        self.slab(or(self.look.shade % 2 == 0, "Stone", "Deck~"), r[0], r[1], r[2], r[3], 0.05);
                        if s > 2.3 && (i * 2 + j) % 3 != 0 { self.sunbeds([r[0], cy], [r[2], cy], if j >= j0 { PI / 2.0 } else { -PI / 2.0 }, 0); if (i + j) % 4 == 1 { self.sun(cx, cy, 1.2, i) } }
                    }
                } }
                let r = [-hl + cw * i0 as f64 + 0.45, -hb + ch * j0 as f64 + 0.45, -hl + cw * (i0 + pi) as f64 - 0.45, -hb + ch * (j0 + pj) as f64 - 0.45];
                self.lap(r, 0.05, false);
            }
            // a formal pool with round ends between grass and pillars of green
            6 => {
                let (w, x) = (cl(b * 0.27, 1.6, 6.0), (hl - 0.8).min(12.0));
                let e = w * 0.30;
                let m = self.m.pick(9, 5, 3);
                let mut p = vec![[-x + e, -w / 2.0], [x - e, -w / 2.0]];
                p.extend(Self::arc(x - e, 0.0, w * 0.36, -PI / 2.0, PI / 2.0, m)); p.extend([[x - e, w / 2.0], [-x + e, w / 2.0]]);
                p.extend(Self::arc(-x + e, 0.0, w * 0.36, PI / 2.0, PI * 1.5, m));
                self.flat("Stone", &rect(-hl, -w / 2.0 - 1.5, hl, w / 2.0 + 1.5), 0.04);
                self.basin(&p, 0.4, 0.02, cl(w * 0.1, 0.25, 0.6));
                for s in [-1.0f64, 1.0] {
                    let (y0, y1) = (w / 2.0 + 1.7, hb - 0.1);
                    if y1 - y0 < 1.0 { continue }
                    let y = [(s * y0).min(s * y1), (s * y0).max(s * y1)];
                    let beds = y1 - y0 > 4.2;
                    let r = if beds { [y[0] + if s > 0.0 { 2.4 } else { 0.0 }, y[1] - if s < 0.0 { 2.4 } else { 0.0 }] } else { y };
                    if beds { self.sunbeds([-x, s * (y0 + 1.1)], [x, s * (y0 + 1.1)], s * PI / 2.0, 4) }
                    self.lawn_of(&rect(-hl + 0.2, r[0], hl - 0.2, r[1]), 0.18);
                    let k = count(l, 2.9);
                    for i in 0..k { let u = l * ((i as f64 + 0.5) / k as f64 - 0.5); self.wood([2, 2, 1][self.look.tree2 % 3], u, s * (r[1] - r[0]).min(1.6) * -0.5 + if s > 0.0 { r[1] } else { r[0] }, 0.15, 0.95) }
                    if r[1] - r[0] > 3.6 { self.ridge("Green", &[[-hl + 0.6, if s > 0.0 { r[0] + 0.5 } else { r[1] - 0.5 }], [hl - 0.6, if s > 0.0 { r[0] + 0.5 } else { r[1] - 0.5 }]], 0.6, Z + 0.15, 0.6, 0.0) }
                }
            }
            // a pool cut slantwise between a green corner and a timber one
            _ => {
                let a = q.u(0.42, 0.72) * if b > l * 0.7 { 1.0 } else { 0.72 };
                let (nv, dv) = ([-a.sin(), a.cos()], [a.cos(), a.sin()]);
                let w = cl(b * 0.30, 1.8, 6.5);
                let (all, inner) = (rect(-hl, -hb, hl, hb), rect(-hl + 0.7, -hb + 0.7, hl - 0.7, hb - 0.7));
                let neg = [-nv[0], -nv[1]];
                let green = cut(&all, neg, -(w / 2.0 + 0.9));
                if green.len() > 2 { self.lawn_of(&green, 0.16) }
                let deck = cut(&all, nv, -(w / 2.0 + 0.7));
                if deck.len() > 2 { self.block("Deck2", "Deck~", &deck, 0.0, 0.18); if self.m.near() { let k = count(hl + hb, 1.1); for i in 0..k { let c = w / 2.0 + 0.7 + i as f64 * 1.1; let s = cut(&cut(&deck, nv, -c), neg, c + 0.55); if s.len() > 2 && area(&s) > 0.05 { self.flat("Deck2", &s, 0.195) } } } }
                let p = cut(&cut(&inner, nv, w / 2.0), neg, w / 2.0);
                self.basin(&p, 0.42, 0.05, 0.0);
                let z = if self.m.near() { 0.12 } else { 0.27 };
                let end = cut(&p, [-dv[0], -dv[1]], -(l * 0.26));
                if end.len() > 2 { self.flat("Water2", &end, z) }
                let row = |c: f64| { let s = cut(&cut(&inner, nv, c + 0.02), neg, 0.02 - c); let u: Vec<f64> = s.iter().map(|v| v[0] * dv[0] + v[1] * dv[1]).collect(); (u.iter().cloned().fold(f64::MAX, f64::min) + 0.9, u.iter().cloned().fold(f64::MIN, f64::max) - 0.9) };
                for i in 0..2 { let c = -(w / 2.0 + 2.0 + 2.9 * i as f64); let (lo, hi) = row(c); if hi - lo > 1.5 { let at = |u: f64| [dv[0] * u + nv[0] * c, dv[1] * u + nv[1] * c]; self.at(0.0, 0.0, 0.18, 0.0, |r| r.sunbeds(at(lo), at(hi), a - PI / 2.0, 3)) } }
                for i in 0..3 { let c = w / 2.0 + 2.4 + 2.9 * i as f64; let (lo, hi) = row(c); if hi - lo < 1.0 { continue } let k = count(hi - lo, 3.6); for j in 0..k { let u = lo + (hi - lo) * (j as f64 + 0.5) / k as f64; self.wood(if (i + j) % 3 == 2 { self.look.tree2 } else { self.look.tree }, dv[0] * u + nv[0] * c, dv[1] * u + nv[1] * c, 0.12, q.u(0.95, 1.25)) } }
            }
        }
    }
    fn courts(&mut self, k: usize, l: f64, b: f64) {
        let mut q = self.dice(l, b);
        let (hl, hb) = (l / 2.0, b / 2.0);
        match k {
            0 => self.hoops(l, b),
            // tennis on a big roof, else pickleball courts side by side
            1 => {
                let tennis = l > 25.0 && b > 12.5;
                let (cl_, cw) = if tennis { (23.8, 11.0) } else { (13.4, 6.1) };
                let g = if tennis { 1.6 } else { 1.1 };
                // courts lie across the roof when more of them fit so
                let fit = |l: f64, b: f64| ((l / (cl_ + 2.4)).floor().max(1.0), (b / (cw + g)).floor().max(1.0));
                let (one, two) = (fit(l, b), fit(b, l));
                let turn = two.0 * two.1 > one.0 * one.1 && b > cl_ * 0.8;
                let ((nx, ny), (l, b)) = if turn { (two, (b, l)) } else { (one, (l, b)) };
                let (nx, ny) = if tennis { (1.0, ny.min(2.0)) } else { (nx.min(2.0), ny.min(4.0)) };
                self.at(0.0, 0.0, 0.0, if turn { PI / 2.0 } else { 0.0 }, |r| {
                    let (hl, hb) = (l / 2.0, b / 2.0);
                    r.slab(r.paint("CourtOut"), -hl, -hb, hl, hb, 0.03);
                    let sc = (l / nx / (cl_ + 1.6)).min(b / ny / (cw + 0.8)).min(1.15);
                    for i in 0..nx as usize { for j in 0..ny as usize {
                        let (x, y) = (l * ((i as f64 + 0.5) / nx - 0.5), b * ((j as f64 + 0.5) / ny - 0.5));
                        r.at(x, y, 0.0, 0.0, |r| {
                            let (hx, hy, t) = (cl_ / 2.0 * sc, cw / 2.0 * sc, 0.1 * sc.max(0.8));
                            r.slab(r.paint("CourtIn"), -hx, -hy, hx, hy, 0.06);
                            r.mark_box(hx, hy, t, 0.08);
                            if tennis { let s = 8.23 / 2.0 * sc; for v in [-s, s] { r.mark(&[[-hx, v], [hx, v]], t, 0.08) } for v in [-6.4 * sc, 6.4 * sc] { r.mark(&[[v, -s], [v, s]], t, 0.08) } r.mark(&[[-6.4 * sc, 0.0], [6.4 * sc, 0.0]], t, 0.08) }
                            else { let u = 2.13 * sc; r.slab("CourtOut", -u, -hy + t, u, hy - t, 0.07); for v in [-u, u] { r.mark(&[[v, -hy], [v, hy]], t, 0.08); r.mark(&[[v, 0.0], [v.signum() * hx, 0.0]], t, 0.08) } }
                            r.bx("White", -0.04, -hy - 0.25, Z + 0.78, 0.04, hy + 0.25, Z + 0.93, "b");
                            for (s, x) in [(1.0, 0.02), (-1.0, -0.02)] { { let y = (hy + 0.25) * s; r.m.quad("Metal", [x, -y, Z + 0.1], [x, y, Z + 0.1], [x, y, Z + 0.78], [x, -y, Z + 0.78]) } }
                            for s in [-1.0, 1.0] { r.bx("Metal", -0.06, s * (hy + 0.3) - 0.06, Z, 0.06, s * (hy + 0.3) + 0.06, Z + 1.0, "b") }
                        });
                    } }
                    r.cage(hl, hb, 3.0);
                });
            }
            // a running track round a lawn with a frame to train on
            2 => {
                let (w, n) = (cl(b * 0.17, 1.4, 3.6), self.m.pick(8, 4, 2));
                let r = (b * 0.36).min(9.0);
                let o = pill(0.0, 0.0, hl - 0.05, hb - 0.05, r, n);
                let i = pill(0.0, 0.0, hl - w, hb - w, (r - w).max(0.4), n);
                self.flat(self.paint("Track"), &o, 0.03);
                let lanes = (w / 1.1).round().max(2.0);
                if self.m.mid() { for j in 0..=lanes as usize { let d = 0.12 + (w - 0.24) * j as f64 / lanes; let p = pill(0.0, 0.0, hl - d, hb - d, (r - d).max(0.4), n); self.band("White", &p, &offset(&p, -0.08), 0.05) } self.slab("White", 0.0, -hb + 0.1, 0.25, -hb + w, 0.055) }
                self.flat(self.paint("Turf"), &i, 0.06);
                let (ix, iy) = (hl - w - 0.3, hb - w - 0.3);
                if self.m.mid() { let t = [-ix * 0.98 + r * 0.25, -iy + r * 0.2, ix * 0.98 - r * 0.25, iy - r * 0.2]; self.stripes("Lawn", t, PI / 2.0, 1.4, 2.8, 0.08) }
                if ix > 2.0 && iy > 1.2 {
                    // the frame: rings, bars and a net over a rubber floor
                    let (fw, fd) = ((ix * 0.62).min(5.0), (iy * 0.62).min(2.4));
                    let x = -ix + fw + 0.6;
                    self.slab("Play3", x - fw, -fd, x + fw, fd, 0.10);
                    let k = count(fw * 2.0, 2.2);
                    if self.m.mid() { for i in 0..=k { let u = x - fw + 0.3 + (fw * 2.0 - 0.6) * i as f64 / k as f64; for v in [-fd + 0.3, fd - 0.3] { self.bx("Canvas3", u - 0.1, v - 0.1, Z, u + 0.1, v + 0.1, Z + 2.7, "b") } self.bx("Canvas3", u - 0.1, -fd + 0.3, Z + 2.6, u + 0.1, fd - 0.3, Z + 2.8, "") } for v in [-fd + 0.3, fd - 0.3] { self.bx("Canvas3", x - fw + 0.3, v - 0.1, Z + 2.6, x + fw - 0.3, v + 0.1, Z + 2.8, "") } }
                    let x2 = x + fw + 1.6;
                    if ix - x2 > 1.6 { let m = q.of(&["Sand", "Play", "Play2"]); let p = oval((x2 + ix) / 2.0, 0.0, (ix - x2) / 2.0 - 0.2, iy * 0.62, self.m.pick(20, 12, 7), 0.0); self.flat("Stone", &offset(&p, 0.18), 0.11); self.flat(m, &p, 0.13); for i in 0..3 { let t = i as f64 * 2.1 + 0.4; self.block("Canvas", "Canvas", &oval((x2 + ix) / 2.0 + t.cos() * (ix - x2) * 0.2, t.sin() * iy * 0.3, 0.45, 0.45, self.m.pick(8, 5, 4), 0.0), 0.12, 0.5) } }
                }
            }
            // bocce and shuffleboard lanes, a lounge beside them
            3 => {
                let side = if b > 9.0 { b * 0.36 } else { 0.0 };
                let (y0, y1) = (-hb + 0.2, hb - side - 0.2);
                let n = count(y1 - y0, 2.7).max(1);
                let w = (y1 - y0) / n as f64;
                let x = hl.min(12.0) - 0.3;
                for i in 0..n {
                    let y = y0 + w * (i as f64 + 0.5);
                    let h = w * 0.5 - 0.28;
                    if (i + self.look.shade) % 2 == 0 {
                        self.block("Wood", "Wood", &rect(-x, y - h, x, y + h), 0.0, 0.24);
                        self.slab("Sand", -x + 0.18, y - h + 0.18, x - 0.18, y + h - 0.18, 0.26);
                        if self.m.near() { let mut d = self.dice(y, x); for m in ["Canvas", "Canvas", "Canvas3", "Canvas3", "White"] { let (u, v) = (d.u(-0.7, 0.7) * x, d.u(-0.6, 0.6) * h); self.disc(m, u, v + y, 0.13, 0.26, 0.2, 6) } }
                    } else {
                        self.slab("CourtOut", -x, y - h, x, y + h, 0.05);
                        self.slab("CourtIn", -x + 1.0, y - h * 0.55, x - 1.0, y + h * 0.55, 0.075);
                        for s in [-1.0, 1.0] {
                            // the scoring triangle at each end
                            let t = |f: f64, g: f64| [s * (x - 1.3 - f * 3.0), y + g * h * 0.5];
                            let mut p = vec![t(1.0, 0.0), t(0.0, -1.0), t(0.0, 1.0)];
                            if area(&p) < 0.0 { p.reverse() }
                            if self.m.mid() { self.flat("White", &p, 0.09); let c = [s * (x - 1.3 - 1.0), y]; let i: Vec<V2> = p.iter().map(|v| lerp2(*v, c, 0.24)).collect(); self.flat("CourtOut", &i, 0.105) }
                        }
                        self.mark(&[[0.0, y - h * 0.55], [0.0, y + h * 0.55]], 0.1, 0.09);
                    }
                }
                if side > 0.0 {
                    let y = hb - side + 0.3;
                    self.boards([-hl, y, hl, hb], 0.5, 0.0, 0.05);
                    self.arbor([-hl + 0.3, y + 0.3, -hl * 0.08, hb - 0.2], [3, 0, 2, 1][self.look.shade]);
                    if side > 3.4 { self.lounge(-hl * 0.55, (y + hb) / 2.0, 0.0) }
                    self.tables([hl * 0.02, y, hl, hb], 3.1, 1);
                }
            }
            // a small football pitch in a cage
            4 => {
                let (l, b) = (l.min(b * 1.75), b.min(l * 0.8));
                let (hl, hb) = (l / 2.0, b / 2.0);
                self.slab("Turf", -hl, -hb, hl, hb, 0.04);
                self.stripes("Lawn", [-hl, -hb, hl, hb], PI / 2.0, l / 10.0, l / 5.0, 0.06);
                let t = 0.11;
                self.at(0.0, 0.0, 0.0, 0.0, |r| {
                    let (x, y) = (hl - 0.5, hb - 0.4);
                    r.mark_box(x, y, t, 0.085);
                    r.mark(&[[0.0, -y], [0.0, y]], t, 0.085);
                    let n = r.m.pick(18, 10, 6);
                    let c = Self::arc(0.0, 0.0, (b * 0.17).min(3.0), 0.0, 2.0 * PI, n);
                    r.mark(&c, t, 0.085);
                    for s in [-1.0, 1.0] {
                        let a = Self::arc(s * x, 0.0, b * 0.27, PI / 2.0 + if s > 0.0 { 0.0 } else { PI }, PI * 1.5 + if s > 0.0 { 0.0 } else { PI }, n / 2);
                        r.mark(&a, t, 0.085);
                        let g = (b * 0.13).clamp(0.9, 1.8);
                        for v in [-g, g] { r.bx("White", s * x - 0.07, v - 0.07, Z, s * x + 0.07, v + 0.07, Z + 2.0, "b") }
                        r.bx("White", s * x - 0.07, -g, Z + 1.93, s * x + 0.07, g, Z + 2.07, "");
                        let e = s * (hl - 0.02);
                        if r.m.near() { for i in 0..=6 { let v = -g + g * i as f64 / 3.0; r.bx("White", (s * x).min(e), v - 0.02, Z + 1.0, (s * x).max(e), v + 0.02, Z + 1.05, "") } }
                    }
                });
                self.cage(hl, hb, 3.6);
                if self.m.near() { for s in [-1.0, 1.0] { for v in [-1.0, 1.0] { let (x, y) = (s * hl * 0.5, v * hb); self.bx("Metal", x - 0.08, y - 0.08, Z, x + 0.08, y + 0.08, Z + 5.2, "b"); self.bx("Lamp", x - 0.45, y - 0.18 - v * 0.2, Z + 5.1, x + 0.45, y + 0.18 - v * 0.2, Z + 5.3, "") } } }
            }
            // a playground on soft ground in big coloured shapes
            5 => {
                let (r0, n) = ([-hl, -hb, hl, hb], self.m.pick(24, 14, 8));
                self.flat("Play", &pill(0.0, 0.0, hl, hb, 1.2, self.m.pick(5, 2, 1)), 0.03);
                for (i, (x, y, rx, ry, m)) in [(-0.42, 0.30, 0.44, 0.50, "Play2"), (0.46, -0.28, 0.42, 0.52, "Play3"), (0.40, 0.52, 0.26, 0.30, "Canvas2"), (-0.52, -0.55, 0.26, 0.28, "Play3")].iter().enumerate() {
                    let g = blob(x * hl, y * hb, rx * hl * 0.94, (ry * hb * 0.94).min(rx * hl * 1.4), 0.55, &mut q, n);
                    let p = rect(r0[0] + 0.1, r0[1] + 0.1, r0[2] - 0.1, r0[3] - 0.1);
                    let g = g.iter().map(|v| [v[0].clamp(p[0][0], p[1][0]), v[1].clamp(p[0][1], p[2][1])]).collect::<Vec<V2>>();
                    self.flat(m, &g, 0.05 + 0.015 * i as f64);
                }
                let u = cl(b / 14.0, 0.5, 1.15);
                // a tower with a tent roof and a slide
                self.at(-0.42 * hl, 0.30 * hb, 0.0, q.u(-0.4, 0.4), |r| {
                    let s = 1.15 * u;
                    if r.m.near() { for (x, y) in [(-s, -s), (s, -s), (s, s), (-s, s)] { r.bx("Wood", x - 0.09, y - 0.09, Z, x + 0.09, y + 0.09, Z + 3.0, "b") } }
                    r.bx("Wood", -s, -s, Z + 1.4, s, s, Z + 1.55, ""); if r.m.near() { for v in [-s, s] { r.bx("Canvas3", -s, v - 0.04, Z + 1.55, s, v + 0.04, Z + 2.2, "b") } }
                    let p = rect(-s - 0.25, -s - 0.25, s + 0.25, s + 0.25);
                    for i in 0..4 { r.m.poly(or(i % 2 == 0, "Canvas", "Canvas3"), &[at(p[i], Z + 3.0), at(p[(i + 1) % 4], Z + 3.0), [0.0, 0.0, Z + 3.0 + s * 0.62]]) }
                    if r.m.mid() { r.m.quad("Canvas", [s + 2.8 * u, -0.4, Z + 0.25], [s + 2.8 * u, 0.4, Z + 0.25], [s, 0.4, Z + 1.55], [s, -0.4, Z + 1.55]); r.m.quad("White", [s + 2.8 * u, -0.5, Z + 0.22], [s + 2.8 * u, 0.5, Z + 0.22], [s, 0.5, Z + 1.52], [s, -0.5, Z + 1.52]) }
                });
                // a dome of ropes, swings, a sand pit, springs
                if b > 6.0 {
                    let (x, y, r) = (0.46 * hl, -0.26 * hb, 1.7 * u);
                    if self.m.near() { let n = 8; for w in [[(1.0, 0.0), (0.82, 0.58)], [(0.82, 0.58), (0.42, 0.92)], [(0.42, 0.92), (0.0, 1.02)]] { for i in 0..n { for (d, e) in [(0.0, 0.5), (0.0, -0.5)] { let f = |k: f64, w: (f64, f64)| { let t = 2.0 * PI * (i as f64 + k) / n as f64; [x + t.cos() * r * w.0, y + t.sin() * r * w.0, Z + r * w.1] }; let (p, q) = (f(d, w[0]), f(e, w[1])); let ax = norm(sub(q, p)); let nz = norm(cross(ax, [0.0, 0.0, 1.0])); self.m.obox("Canvas3", p, nz, cross(ax, nz), ax, 0.08, 0.08, dot(sub(q, p), sub(q, p)).sqrt(), "b") } } } }
                    else if self.m.l == 1 { self.flat("Canvas3", &oval(x, y, r * 0.55, r * 0.55, 6, 0.0), r * 0.9) }
                    let (x, y) = (0.42 * hl, 0.55 * hb);
                    self.block("Wood", "Wood", &oval(x, y, 1.55 * u, 1.55 * u, self.m.pick(6, 6, 6), 0.0), 0.05, 0.3); self.flat("Sand", &oval(x, y, 1.3 * u, 1.3 * u, 6, 0.0), 0.37);
                    let (x, y) = (-0.5 * hl, -0.55 * hb);
                    if self.m.near() { for s in [-1.7 * u, 1.7 * u] { for v in [-0.7, 0.7] { let (p, q) = ([x + s, y + v, Z], [x + s, y, Z + 2.3]); let ax = norm(sub(q, p)); self.m.obox("Canvas", p, [1.0, 0.0, 0.0], cross(ax, [1.0, 0.0, 0.0]), ax, 0.1, 0.1, 2.4, "b") } } for s in [-0.8 * u, 0.8 * u] { self.bx("Dark", x + s - 0.3, y - 0.15, Z + 0.55, x + s + 0.3, y + 0.15, Z + 0.62, ""); for e in [-0.27, 0.27] { self.bx("Metal", x + s + e - 0.02, y - 0.02, Z + 0.6, x + s + e + 0.02, y + 0.02, Z + 2.3, "bt") } } }
                    if self.m.mid() { self.bx("Canvas", x - 1.8 * u, y - 0.11, Z + 2.25, x + 1.8 * u, y + 0.11, Z + 2.4, "") }
                }
                for (x, y) in [(0.02, 0.78), (0.06, -0.82), (0.86, 0.86), (-0.90, 0.88)] { if l > 9.0 { self.wood(self.look.tree, x * hl, y * hb, 0.0, 0.95) } }
                if b > 7.0 { self.bench(-1.0, 0.05 * hb, 1.9) }
            }
            // sand, a net, beds and palms: a beach
            _ => {
                self.boards([-hl, -hb, hl, hb], 0.55, 0.0, 0.02);
                let (sl, sb) = ((l - 1.0).min(b * 1.7).min(20.0), (b * if b > 8.0 { 0.74 } else { 0.9 }).min(12.0));
                let y = -hb + 0.5 + sb / 2.0;
                let p = blob(0.0, y, sl / 2.0, sb / 2.0, 0.2, &mut q, self.m.pick(26, 14, 8));
                let p: Vec<V2> = p.iter().map(|v| [v[0].clamp(-hl + 0.2, hl - 0.2), v[1].max(-hb + 0.2)]).collect();
                self.block("Wood", "Wood", &offset(&p, 0.12), 0.02, 0.24);
                self.flat("Sand", &p, 0.28);
                let (x, v) = (sl * 0.36, sb * 0.36);
                if self.m.mid() { let c = rect(-x, y - v, x, y + v); self.band("Canvas3", &c, &offset(&c, -0.13), 0.31) }
                for s in [-1.0, 1.0] { self.bx("Wood", -0.09, y + s * (v + 0.4) - 0.09, Z, 0.09, y + s * (v + 0.4) + 0.09, Z + 2.6, "b") }
                self.bx("Canvas2", -0.03, y - v - 0.4, Z + 1.7, 0.03, y + v + 0.4, Z + 2.5, "b");
                if self.m.l == 1 { self.bx("Canvas2", -0.1, y - v - 0.4, Z + 1.7, 0.1, y + v + 0.4, Z + 2.5, "b") }
                for (s, t) in [(-0.94, 0.9), (0.94, 0.9), (-0.94, -0.88), (0.94, -0.88)] { self.wood(if t > 0.0 || b < 8.0 { 5 } else { self.look.tree }, s * (hl - 0.4), t * (hb - 0.3), 0.0, 1.15) }
                let y = y + sb / 2.0 + 0.5;
                if hb - y > 1.8 { self.sunbeds([-hl + 2.0, y + 1.0], [hl - 2.0, y + 1.0], PI / 2.0, 3) }
            }
        }
    }
    /// basketball: a full court where it fits, else half of one
    fn hoops(&mut self, l: f64, b: f64) {
        let full = l >= 13.0 && b >= 7.0;
        let cl_ = (l - 0.2).min(26.0);
        let cb = if full { (b - 0.2).min(14.5).min(cl_ * 0.62) } else { (b - 0.2).min(cl_ * 1.1) };
        let (hu, hv) = (cl_ / 2.0, cb / 2.0);
        self.slab(self.paint("CourtOut"), -hu, -hv, hu, hv, 0.03);
        let (iu, iv) = (hu - (cl_ * 0.055).max(0.5), hv - (cb * 0.075).max(0.4));
        self.slab(self.paint("CourtIn"), -iu, -iv, iu, iv, 0.05);
        let t = 0.13;
        self.mark_box(iu, iv, t, 0.085);
        let (n, z) = (self.m.pick(14, 7, 4), 0.085);
        for &s in if full { &[-1.0, 1.0][..] } else { &[1.0][..] } {
            let (kw, f) = (iv * 0.40, if full { iu * 0.40 } else { iu * 0.80 });
            let (x0, x1) = ((s * iu).min(s * (iu - f)), (s * iu).max(s * (iu - f)));
            self.slab("CourtOut", x0, -kw, x1, kw, 0.07);
            for v in [-kw, kw] { self.mark(&[[x0, v], [x1, v]], t, z) }
            self.mark(&[[s * (iu - f), -kw], [s * (iu - f), kw]], t, z);
            let turn = if s > 0.0 { PI / 2.0 } else { -PI / 2.0 };
            self.mark(&Self::arc(s * (iu - f), 0.0, kw, turn, turn + PI, n), t, z);
            // the three-point line
            let r = iv * 0.88;
            let c = s * (iu - f * 0.28);
            if full { self.mark(&[[s * iu, r], [c, r]], t, z); self.mark(&[[s * iu, -r], [c, -r]], t, z); self.mark(&Self::arc(c, 0.0, r, turn, turn + PI, n + 4), t, z) }
            self.bx("Metal", s * (iu + 0.2) - 0.09, -0.09, Z, s * (iu + 0.2) + 0.09, 0.09, Z + 3.3, "b");
            self.bx("White", s * (iu - 0.2) - 0.05, -0.92, Z + 2.8, s * (iu - 0.2) + 0.05, 0.92, Z + 3.85, "");
            self.disc("Canvas", s * (iu - 0.65), 0.0, 0.28, 2.95, 0.06, 8);
        }
        if full { self.mark(&[[0.0, -iv], [0.0, iv]], t, z); self.flat("CourtOut", &oval(0.0, 0.0, iv * 0.3, iv * 0.3, self.m.pick(20, 10, 6), 0.0), 0.065); self.mark(&Self::arc(0.0, 0.0, iv * 0.3, 0.0, 2.0 * PI, n + 6), t, z) }
        self.cage(hu, hv, 3.2);
    }
    fn farm(&mut self, k: usize, l: f64, b: f64) {
        let mut q = self.dice(l, b);
        let (hl, hb) = (l / 2.0, b / 2.0);
        let sorts = [("Crop", 0.45), ("Green2", 0.35), ("Crop3", 0.6), ("Crop2", 0.35), ("Green", 0.7), ("Flower", 0.5), ("Grass", 0.7)];
        match k {
            0 => { self.floor([-hl, -hb, hl, hb], 9, 0.0); self.crops(l, b) }
            // a field: long rows in open soil, a path through the middle
            1 => {
                self.block("Planter2", "Soil", &rect(-hl, -hb, hl, hb), 0.0, 0.3);
                let n = count(b, 1.35);
                let split = if l > 12.0 { q.u(-0.2, 0.2) * l } else { hl };
                let first = q.n(7);
                for i in 0..n {
                    let y = b * ((i as f64 + 0.5) / n as f64 - 0.5);
                    for (j, (x0, x1)) in [(-hl, split - 0.8), (split + 0.8, hl)].iter().enumerate() {
                        let (m, h) = sorts[(first + i / 2 + j * 3) % 7];
                        if x1 - x0 > 1.0 { self.ridge(m, &[[x0 + 0.3, y], [x1 - 0.3, y]], b / n as f64 * 0.74, Z + 0.26, h, 1.0) }
                    }
                }
                if split < hl - 1.0 { self.slab("Gravel2", split - 0.55, -hb, split + 0.55, hb, 0.33) }
                if self.m.near() && b > 6.0 { let x = split.min(hl - 1.5); self.bx("Wood", x - 0.05, -0.05, Z, x + 0.05, 0.05, Z + 2.3, "b"); self.bx("Canvas", x - 0.7, -0.08, Z + 1.5, x + 0.7, 0.08, Z + 1.95, ""); self.clump("Grass", x, 0.0, Z + 2.0, 0.28, 0.28, 0.45) }
            }
            // big glasshouses side by side, beds before them
            2 | 3 => {
                let hoop = k == 3;
                let gl = if l > 12.0 { l * 0.68 } else { l - 0.2 };
                let n = count(b, 6.2);
                let w = b / n as f64;
                let x = -hl + gl / 2.0;
                self.floor([-hl, -hb, hl, hb], [9, 0, 5, 9][self.look.floor % 4], 0.0);
                for i in 0..n { let y = b * ((i as f64 + 0.5) / n as f64 - 0.5); self.at(x, y, 0.0, 0.0, |r| r.glasshouse(gl, (w - 0.9).min(6.4), hoop)) }
                let r = [-hl + gl + 0.9, -hb, hl, hb];
                if r[2] - r[0] > 1.6 { let t = r[2] - r[0]; self.at((r[0] + r[2]) / 2.0, 0.0, 0.0, PI / 2.0, |m| m.crops(b, t)) }
            }
            // fruit trees in round tubs over a meadow, hives along one side
            4 => {
                self.block("Planter", or(self.far(), "Sedum~", "Sedum"), &rect(-hl, -hb, hl, hb), 0.0, 0.2);
                let s = cl(b / 4.0, 2.9, 4.2);
                let (nx, ny) = (count(l, s), count(b, s));
                let (cw, ch) = (l / nx as f64, b / ny as f64);
                for i in 1..nx { let x = -hl + cw * i as f64; if i % 2 == 0 || nx < 4 { self.slab("Gravel2", x - 0.4, -hb, x + 0.4, hb, 0.23) } }
                self.scatter([-hl, -hb, hl, hb], (l * b * 0.5) as usize, &["Flower", "Grass", "Flower2", "Green2"], 0.2, [0.25, 0.45], |_, _| true);
                for i in 0..nx { for j in 0..ny {
                    let (x, y) = (-hl + cw * (i as f64 + 0.5), -hb + ch * (j as f64 + 0.5) + if i % 2 == 0 { 0.3 } else { -0.3 });
                    if j == ny - 1 && b > 5.0 {
                        // two hives on a stand
                        for (d, m) in [(-0.5, "Hive"), (0.45, ["Canvas3", "White", "Canvas"][i % 3])] { if self.far() { self.slab(m, x + d - 0.42, y - 0.6, x + d + 0.42, y + 0.42, 1.3); continue } self.bx(m, x + d - 0.36, y - 0.36, Z + 0.45, x + d + 0.36, y + 0.36, Z + 1.35, "b"); if self.m.mid() { self.bx("Zinc2", x + d - 0.42, y - 0.42, Z + 1.35, x + d + 0.42, y + 0.42, Z + 1.45, "b") } }
                        if self.m.mid() { self.bx("Wood", x - 1.0, y - 0.4, Z + 0.2, x + 1.0, y + 0.4, Z + 0.45, "b") }
                        continue;
                    }
                    let n = self.m.pick(10, 7, 5);
                    if self.m.mid() { self.block("Wood", "Soil", &oval(x, y, 0.95, 0.95, n, 0.0), 0.15, 0.75) }
                    if self.m.near() { self.clump("Green2", x, y, Z + 0.8, 0.8, 0.8, 0.3) }
                    self.wood(if (i + j) % 3 == 2 { 6 } else { 0 }, x, y, 0.7, 0.95);
                } }
            }
            // tall trellises: hops, beans and vines on wires
            5 => {
                self.floor([-hl, -hb, hl, hb], 9, 0.0);
                let n = count(b, 2.3);
                let parts = count(l, 10.0);
                let first = q.n(5);
                for i in 0..n { for j in 0..parts {
                    let y = b * ((i as f64 + 0.5) / n as f64 - 0.5);
                    let (x0, x1) = (l * (j as f64 / parts as f64 - 0.5) + 0.4, l * ((j + 1) as f64 / parts as f64 - 0.5) - 0.4);
                    let m = ["Green", "Crop", "Green2", "Crop3", "Green3"][(first + i / 2 + j) % 5];
                    if self.m.mid() { self.block("Wood", "Soil", &rect(x0, y - 0.42, x1, y + 0.42), 0.0, 0.4) }
                    self.ridge(if self.far() { vine(m) } else { m }, &[[x0 + 0.15, y], [x1 - 0.15, y]], 0.7, Z + 0.35, 2.0, 0.55);
                    if self.m.l == 1 { self.slab("Wood", x0, y - 0.06, x1, y + 0.06, 2.7) }
                    if self.m.near() { let k = count(x1 - x0, 2.6); for u in 0..=k { let x = x0 + 0.1 + (x1 - x0 - 0.2) * u as f64 / k as f64; self.bx("Wood", x - 0.05, y - 0.05, Z, x + 0.05, y + 0.05, Z + 2.75, "b") } self.bx("Wood", x0, y - 0.04, Z + 2.65, x1, y + 0.04, Z + 2.75, ""); if m == "Crop3" || m == "Green" { for u in 0..count(x1 - x0, 1.4) { let x = q.u(x0 + 0.4, x1 - 0.4); self.clump("Flower", x, y + 0.2, Z + q.u(1.3, 2.2), 0.26, 0.26, 0.3); let _ = u; } } }
                } }
            }
            // a wheel of curved beds round a small tree
            _ => {
                self.floor([-hl, -hb, hl, hb], [9, 9, 0, 4][self.look.floor % 4], 0.0);
                let n = self.m.pick(5, 3, 2); // steps to a quarter
                let wheels = if l > b * 1.5 { 2 } else { 1 };
                for w in 0..wheels {
                    let x = if wheels == 1 { 0.0 } else { l * (w as f64 * 0.5 - 0.25) };
                    let rmax = (l / wheels as f64 / 2.0).min(hb) - 0.2;
                    let rings = ((rmax - 1.0) / 1.95).floor().max(1.0) as usize;
                    let step = (rmax - 1.0) / rings as f64;
                    for i in 0..rings {
                        let (r0, r1) = (1.0 + step * i as f64 + 0.55, 1.0 + step * (i + 1) as f64);
                        for c in 0..4 {
                            let g = 0.45 / r0;
                            let (a0, a1) = (PI / 2.0 * c as f64 + g + PI / 4.0 * w as f64, PI / 2.0 * (c + 1) as f64 - g + PI / 4.0 * w as f64);
                            let (m, h) = sorts[(c + i * 2 + self.look.tree) % 7];
                            let (p, mut i2) = (Self::arc(x, 0.0, r1, a0, a1, n), Self::arc(x, 0.0, r0, a0, a1, n));
                            i2.reverse();
                            let mut o = p.clone(); o.extend(i2);
                            if self.m.mid() { self.block("Wood", "Soil", &o, 0.0, 0.42) }
                            let mid = Self::arc(x, 0.0, (r0 + r1) / 2.0, a0 + g * 0.5, a1 - g * 0.5, n);
                            self.ridge(m, &mid, (r1 - r0) * 0.88, Z + 0.36, h, 0.8);
                        }
                    }
                    self.block("Stone", "Stone", &oval(x, 0.0, 0.95, 0.95, self.m.pick(12, 7, 5), 0.0), 0.0, 0.4);
                    self.wood([6, 0, 3][self.look.tree2 % 3], x, 0.0, 0.4, 0.9);
                    if w == 0 && wheels == 1 && l > b + 1.0 { let e = (hl - hb - 0.4).min(1.6); for s in [-1.0, 1.0] { self.at(s * (hl - e / 2.0), 0.0, 0.0, PI / 2.0, |r| r.planter([-hb + 0.2, -e / 2.0, hb - 0.2, e / 2.0], 3, 0.4, 0.45)) } }
                    else if b > 7.0 && wheels == 1 { for (s, t) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] { self.wood(self.look.tree, s * (hl - 1.0), t * (hb - 1.0), 0.0, 0.95) } }
                }
            }
        }
    }
    fn suns(&mut self, k: usize, l: f64, b: f64) {
        let mut q = self.dice(l, b);
        let (hl, hb) = (l / 2.0, b / 2.0);
        let mat = ["Gravel2", "Sedum", "Gravel", "Membrane"][self.look.shade];
        let base = or(self.far(), if mat == "Sedum" { "Sedum~" } else { mat }, mat);
        match k {
            // tilted rows, the classic
            0 => {
                self.slab(base, -hl, -hb, hl, hb, 0.02);
                let two = self.look.tree % 2 == 0; // two sheets high, fewer rows
                let n = count(b, if two { 4.6 } else { 2.7 });
                let parts = count(l, 10.5);
                let w = b / n as f64;
                for i in 0..n { for j in 0..parts { let (y, x0, x1) = (-hb + w * i as f64 + 0.15, l * (j as f64 / parts as f64 - 0.5) + 0.35, l * ((j + 1) as f64 / parts as f64 - 0.5) - 0.35); self.rack([x0, y, x1, y + w * 0.70], 0.35, (w * 0.7 * 0.34).min(1.25)) } }
                if mat == "Sedum" { self.scatter([-hl, -hb, hl, hb], (l * b * 0.22) as usize, &["Sedum2", "Flower", "Grass"], 0.02, [0.25, 0.4], move |_, y| { let t = ((y + hb) / w).fract(); t > 0.80 }) }
            }
            // one great canopy of panels over a terrace
            1 => {
                self.floor([-hl, -hb, hl, hb], self.look.floor % 9, 0.02);
                let (x, y, h) = (hl - cl(l * 0.10, 0.5, 2.2), hb - cl(b * 0.12, 0.4, 2.2), 3.1);
                let (n, m) = (count(x * 2.0, 5.6), count(y * 2.0, 4.6));
                let rise = (y * 0.12).min(0.9);
                for i in 0..n { for j in 0..m {
                    if n * m > 5 && (i * 3 + j * 5 + self.look.tree) % 7 == 0 { continue }
                    let f = |i: usize, n: usize, h: f64| h * (2.0 * i as f64 / n as f64 - 1.0);
                    self.panel([f(i, n, x) + 0.12, f(j, m, y) + 0.12, f(i + 1, n, x) - 0.12, f(j + 1, m, y) - 0.12], h + rise * j as f64 / m as f64, rise / m as f64);
                } }
                for j in 0..=m { let v = y * (2.0 * j as f64 / m as f64 - 1.0); let z = Z + h + rise * j as f64 / m as f64; if self.far() { self.slab("White", -x - 0.1, v - 0.16, x + 0.1, v + 0.16, z - Z + 0.06); continue } self.bx("White", -x - 0.1, v - 0.11, z - 0.3, x + 0.1, v + 0.11, z - 0.04, ""); if self.m.near() { for i in 0..=n { let u = x * (2.0 * i as f64 / n as f64 - 1.0); self.bx("White", u - 0.1, v - 0.1, Z, u + 0.1, v + 0.1, z - 0.3, "b") } } }
                let r = 1.4;
                for i in 0..count(l, 4.4) { let u = l * ((i as f64 + 0.5) / count(l, 4.4) as f64 - 0.5); self.seats(u, -hb + 0.9); if b > 9.0 { self.seats(u + 1.0, 0.0) } }
                if hl - x > 1.2 { self.planter([x + 0.4, -hb + r, hl - 0.1, hb - r], 2, 0.5, 0.5); self.planter([-hl + 0.1, -hb + r, -x - 0.4, hb - r], 0, 0.5, 0.5) }
            }
            // small groups of panels, each its own way round, in a carpet of sedum
            2 => {
                self.block("Planter", or(self.far(), "Sedum~", "Sedum"), &rect(-hl, -hb, hl, hb), 0.0, 0.16);
                for (i, m) in ["Sedum2", "Grass", "Flower2", "Green2", "Flower"].iter().cycle().take(count(l * b, 30.0)).enumerate() { let p = blob(q.u(-0.8, 0.8) * hl, q.u(-0.75, 0.75) * hb, q.u(1.2, 2.4), q.u(0.9, 1.7), 0.8, &mut Dice(i as u64), self.m.pick(11, 7, 5)); let p: Vec<V2> = p.iter().map(|v| [v[0].clamp(-hl + 0.1, hl - 0.1), v[1].clamp(-hb + 0.1, hb - 0.1)]).collect(); self.flat(or(self.far(), afar(m), m), &p, 0.18 + i as f64 * 0.004) }
                let s = cl(b / 3.0, 4.2, 6.0);
                let (nx, ny) = (count(l, s * 1.1), count(b, s));
                for i in 0..nx { for j in 0..ny {
                    let (x, y) = (l * ((i as f64 + 0.5) / nx as f64 - 0.5), b * ((j as f64 + 0.5) / ny as f64 - 0.5));
                    let a = q.u(-0.35, 0.35) + if (i + j) % 3 == 0 { PI / 2.0 } else { 0.0 };
                    let (w, d) = ((l / nx as f64 * 0.36).min(2.2), (b / ny as f64 * 0.31).min(1.6));
                    if nx * ny > 4 && (i + j * 2 + self.look.tree) % 5 == 0 { self.wood(self.look.tree2, x, y, 0.1, 1.0); continue }
                    self.at(x, y, 0.0, a, |r| r.rack([-w, -d, w, d], 0.4, d * 0.62));
                } }
                self.scatter([-hl, -hb, hl, hb], (l * b * 0.35) as usize, &["Sedum2", "Flower", "Grass", "Green2"], 0.16, [0.25, 0.42], |_, _| true);
            }
            // panels in arcs round a small round place, like seats round a stage
            3 => {
                self.slab(base, -hl, -hb, hl, hb, 0.02);
                let c = [0.0, -hb + 0.4];
                let (r0, n) = (cl(b * 0.2, 1.4, 3.4), self.m.pick(18, 10, 6));
                let g: Vec<V2> = Self::arc(c[0], c[1], r0, 0.0, PI, n);
                self.flat("Stone", &g, 0.06);
                if self.m.mid() { self.flat("Deck~", &Self::arc(c[0], c[1] + 0.2, r0 - 0.5, 0.0, PI, n), 0.09) }
                if r0 > 2.0 { self.lounge(0.0, c[1] + r0 * 0.40, 0.0) }
                let step = 2.9;
                let mut r = r0 + 0.8;
                while r + 1.7 < (hl * hl + 4.0 * hb * hb).sqrt() {
                    let m = count(PI * (r + 0.9), 2.6);
                    for i in 0..m {
                        let t = PI * (i as f64 + 0.5) / m as f64;
                        let (x, y, hw) = (c[0] + t.cos() * (r + 0.95), c[1] + t.sin() * (r + 0.95), PI * r / m as f64 * 0.5 - 0.07);
                        let e = 0.95 + hw * 0.4;
                        if x.abs() + e > hl || y + e > hb || y - 0.95 < -hb { continue }
                        let up = 0.62;
                        let k = (r + 1.9) / r;
                        self.at(x, y, 0.0, t - PI / 2.0, |g| {
                            let p = |u: f64, v: f64, z: f64| [u * hw * if v > 0.0 { k } else { 1.0 }, v * 0.92, Z + z + 0.4 + up * (v + 1.0) / 2.0];
                            if g.m.mid() { g.m.quad("Zinc2", p(-1.0, -1.0, 0.0), p(1.0, -1.0, 0.0), p(1.0, 1.0, 0.0), p(-1.0, 1.0, 0.0)) }
                            let cols = g.m.pick(2, 1, 1);
                            for c in 0..cols { let (a, b) = (-0.97 + 1.94 * c as f64 / cols as f64 + 0.02, -0.97 + 1.94 * (c + 1) as f64 / cols as f64 - 0.02); g.m.quad(or(g.far(), "Solar~", or((i + c) % 5 == 0, "Solar2", "Solar")), p(a, -0.96, 0.03), p(b, -0.96, 0.03), p(b, 0.96, 0.03), p(a, 0.96, 0.03)) }
                        });
                    }
                    r += step;
                }
                if mat == "Sedum" { self.scatter([-hl, -hb, hl, hb], (l * b * 0.15) as usize, &["Sedum2", "Flower"], 0.02, [0.25, 0.4], |_, _| true) }
            }
            // squares of panels and squares of green, turn and turn about
            4 => {
                let s = cl(b / 5.0, 2.4, 3.6);
                let (nx, ny) = (count(l, s), count(b, s));
                let (cw, ch) = (l / nx as f64, b / ny as f64);
                self.slab("Gravel2", -hl, -hb, hl, hb, 0.02);
                for i in 0..nx { for j in 0..ny {
                    let (x, y) = (-hl + cw * i as f64, -hb + ch * j as f64);
                    let r = [x + 0.12, y + 0.12, x + cw - 0.12, y + ch - 0.12];
                    if (i + j) % 2 == 0 { self.panel(r, 0.3, 0.25); continue }
                    match (i * 3 + j + self.look.tree) % 6 {
                        0 => { self.slab("Stone", r[0], r[1], r[2], r[3], 0.05); self.seats(x + cw / 2.0, y + ch / 2.0); self.sun(x + cw / 2.0, y + ch / 2.0, 1.2, i) }
                        3 => { self.planter(r, 2, 0.6, 0.3) }
                        g => { let m = ["Sedum", "Sedum", "Lawn", "Sedum", "Flower2", "Sedum2"][g]; self.block("Trim", or(self.far(), afar(m), m), &rect(r[0], r[1], r[2], r[3]), 0.0, 0.22); if m != "Lawn" { self.scatter(r, 7, &["Sedum2", "Grass", "Flower"], 0.22, [0.25, 0.42], |_, _| true) } }
                    }
                } }
            }
            // low tents of panels, back to back, a walk between the blocks
            5 => {
                self.slab(base, -hl, -hb, hl, hb, 0.02);
                let (nx, ny) = (count(l, 9.5), count(b, 9.0));
                let (bw, bh) = (l / nx as f64, b / ny as f64);
                for i in 0..nx { for j in 0..ny {
                    let (x0, x1, y0, y1) = (-hl + bw * i as f64 + 0.4, -hl + bw * (i + 1) as f64 - 0.4, -hb + bh * j as f64 + 0.4, -hb + bh * (j + 1) as f64 - 0.4);
                    let n = count(x1 - x0, 2.7);
                    let w = (x1 - x0) / n as f64;
                    for t in 0..n {
                        let x = x0 + w * (t as f64 + 0.5);
                        for s in [0.0, PI] { self.at(x, (y0 + y1) / 2.0, 0.0, PI / 2.0 + s, |r| { let h = (y1 - y0) / 2.0; r.panel([-h, 0.03, h, w / 2.0 - 0.06], 0.75, -0.42) }) }
                        if self.m.near() { for y in [y0, y1] { let s = if y == y0 { -1.0 } else { 1.0 }; let mut p = vec![[x - w / 2.0, y, Z + 0.3], [x + w / 2.0, y, Z + 0.3], [x, y, Z + 0.72]]; if s > 0.0 { p.reverse() } self.m.poly("Zinc2", &p) } }
                    }
                } }
            }
            // a square walk roofed with panels round a garden
            _ => {
                let w = cl(b * 0.2, 1.6, 3.6);
                self.floor([-hl, -hb, hl, hb], [0, 5, 1, 4][self.look.floor % 4], 0.02);
                let (x, y) = (hl - w, hb - w);
                let h = 2.7;
                for (l, d, a, b) in [(hl, -hb + w, 0.0, 0.0), (hb, hl - w, PI / 2.0, 0.0), (hl, -hb + w, PI, 0.0), (hb, hl - w, -PI / 2.0, 0.0)].iter().map(|t| (t.0, t.1.abs(), t.2, t.3)) {
                    let _ = b;
                    // each side leans in to the court; the corners are left open
                    self.at(0.0, 0.0, 0.0, a, |r| {
                        let n = count(l * 2.0 - w * 2.0, 4.0);
                        for i in 0..n { let u = l - w; let (p, q) = (u * (2.0 * i as f64 / n as f64 - 1.0) + 0.08, u * (2.0 * (i + 1) as f64 / n as f64 - 1.0) - 0.08); r.panel([p, -d - w + 0.1, q, -d - 0.05], h + 0.4, -0.4); if r.m.near() { for v in [-d - w + 0.25, -d - 0.2] { r.bx("White", p, v - 0.08, Z, p + 0.16, v + 0.08, Z + h - 0.05, "b") } } }
                        let c = l - w / 2.0; r.at(-c, -d - w / 2.0, 0.0, 0.0, |g| { let t = (w * 0.36).min(0.9); g.planter([-t, -t, t, t], 0, 0.4, 0.6); g.wood(g.look.tree2, 0.0, 0.0, 0.5, 0.85) });
                    });
                }
                let (x, y) = (x - 0.7, y - 0.7);
                if x > 1.0 && y > 1.0 {
                    if q.f() < 0.5 { self.lawn_of(&rect(-x, -y, x, y), 0.16); if self.m.mid() { self.stripes("Lawn2", [-x + 0.2, -y + 0.2, x - 0.2, y - 0.2], PI / 2.0, 1.2, 2.4, 0.2) } let r = (y * 0.35).min(1.8); self.basin(&oval(0.0, 0.0, r, r, self.m.pick(18, 10, 6), 0.0), 0.3, 0.2, 0.0) }
                    else { self.block("Planter", or(self.far(), "Sedum~", "Sedum"), &rect(-x, -y, x, y), 0.0, 0.3); self.scatter([-x, -y, x, y], (x * y * 2.2) as usize, &["Grass", "Flower", "Green2", "Flower2"], 0.28, [0.35, 0.6], |_, _| true) }
                    for (s, t) in [(-0.6, 0.55), (0.62, -0.5)] { self.wood(self.look.tree, s * x, t * y, 0.2, 1.1) }
                }
            }
        }
    }
    fn cafes(&mut self, k: usize, l: f64, b: f64) {
        let mut q = self.dice(l, b);
        let (hl, hb) = (l / 2.0, b / 2.0);
        match k {
            // a terrace full of parasols, its tables on squares or in a quincunx
            0 => {
                let s = 3.3;
                let (nx, ny) = (count(l, s), count(b, s));
                let odd = q.n(2);
                for i in 0..nx { for j in 0..ny {
                    let (x, y) = (l * ((i as f64 + 0.5) / nx as f64 - 0.5), b * ((j as f64 + if odd == 1 && i % 2 == 1 { 0.75 } else if odd == 1 { 0.3 } else { 0.5 }) / ny as f64 - 0.5));
                    if (i * 3 + j * 5 + self.look.tree) % 9 == 8 { self.block("Planter", "Soil", &rect(x - 0.7, y - 0.7, x + 0.7, y + 0.7), 0.0, 0.6); self.wood(self.look.tree, x, y, 0.5, 0.95); continue }
                    self.place(x, y, (i + j * 2 + odd) % 4 != 3, 1.42, i + j);
                } }
                let r = [-hl, -hb, hl, hb];
                if self.m.mid() { for t in [-0.33, 0.33] { self.string([r[0], b * t, Z + 3.2], [r[2], b * t, Z + 3.2]) } }
            }
            // a long bar under a frame, high tables, a row of sofas
            1 => {
                let d = cl(b * 0.40, 2.8, 5.6);
                let (y0, bl) = (hb - d, l * 0.72);
                self.boards([-hl, y0, hl, hb], 0.5, 0.0, 0.04);
                self.bar(-l * 0.06, y0 + d * 0.42, bl);
                self.arbor([-hl + 0.3, y0 + 0.1, hl - 0.3, hb - 0.1], [2, 0, 3, 1][self.look.shade]);
                let r = [-hl + 0.2, -hb + 0.2, hl - 0.2, y0 - 0.5];
                if r[3] - r[1] > 6.4 { let m = r[1] + (r[3] - r[1]) * 0.5; self.tables([r[0], m, r[2], r[3]], 3.2, 2); let n = count(l, 5.2); for i in 0..n { let x = l * ((i as f64 + 0.5) / n as f64 - 0.5); let y = (r[1] + m) / 2.0; self.lounge(x, y, 0.0); if i % 2 == 0 { self.sun(x + 0.3, y, 1.6, i) } } }
                else { self.tables(r, 3.0, 1) }
            }
            // sails of cloth stretched between masts
            2 => {
                let n = count(l, 7.2);
                let m = count(b, 7.0);
                let w = l / n as f64;
                for i in 0..n { for j in 0..m {
                    let (x, y) = (-hl + w * (i as f64 + 0.5), b * ((j as f64 + 0.5) / m as f64 - 0.5));
                    let (sx, sy) = (w * 0.5 - 0.15, b / m as f64 * 0.5 - 0.15);
                    if n * m > 3 && (i + j * 2 + self.look.tree) % 5 == 4 { self.seats(x - 1.3, y); self.seats(x + 1.3, y + 0.8); self.block("Planter", "Soil", &rect(x - 0.6, y + sy - 1.6, x + 0.6, y + sy - 0.4), 0.0, 0.5); self.wood(self.look.tree, x, y + sy - 1.0, 0.4, 0.9); continue }
                    let flip = if (i + j) % 2 == 0 { 1.0 } else { -1.0 };
                    let c = or((i + j) % 2 == 0, "Canvas", or(self.look.shade < 2, "Canvas2", "Canvas3"));
                    if self.look.tree2 % 2 == 0 {
                        // a square twisted: two corners high, two low
                        let (lo, up) = (2.4, 2.4 + (sx.min(sy) * 0.62).min(2.0));
                        let p = [[x - sx, y - sy, lo], [x + sx, y - sy, up], [x + sx, y + sy, lo], [x - sx, y + sy, up]];
                        let k = self.m.pick(5, 3, 2);
                        let f = |u: usize, v: usize| { let (s, t) = (u as f64 / k as f64, v as f64 / k as f64); let e = |a: f64, b: f64| 0.13 * 4.0 * a * (1.0 - a) * (2.0 * b - 1.0); let (s2, t2) = (s - e(t, s), t - e(s, t)); let z = p[0][2] * (1.0 - s) * (1.0 - t) + p[1][2] * s * (1.0 - t) + p[2][2] * s * t + p[3][2] * (1.0 - s) * t; [x - sx + 2.0 * sx * s2, y - sy + 2.0 * sy * t2, Z + z] };
                        for u in 0..k { for v in 0..k { self.m.quad(c, f(u, v), f(u + 1, v), f(u + 1, v + 1), f(u, v + 1)) } }
                        if self.m.near() { for v in p { self.bx("White", v[0] - 0.07, v[1] - 0.07, Z, v[0] + 0.07, v[1] + 0.07, Z + v[2] + 0.1, "b") } }
                    } else {
                        // two triangles crossing at different heights
                        for (s, z, m) in [(1.0, 2.7, c), (-1.0, 3.3, "Canvas2")] {
                            let p = [[x - sx * flip * s, y - sy, z], [x + sx * flip * s, y - sy * 0.55, z + 0.5], [x + sx * flip * s * -0.1, y + sy, z + 0.2]];
                            let c = [(p[0][0] + p[1][0] + p[2][0]) / 3.0, (p[0][1] + p[1][1] + p[2][1]) / 3.0];
                            // its edges curve in between the masts
                            let mut g: Vec<V3> = vec![];
                            for e in 0..3 { let (a, b) = (p[e], p[(e + 1) % 3]); g.push(a); if self.m.mid() { let h = lerp(a, b, 0.5); g.push([h[0] + (c[0] - h[0]) * 0.2, h[1] + (c[1] - h[1]) * 0.2, h[2]]) } }
                            let v: Vec<V2> = g.iter().map(|p| [p[0], p[1]]).collect();
                            if area(&v) < 0.0 { g.reverse() }
                            let k = g.len();
                            let cz = p.iter().map(|p| p[2]).sum::<f64>() / 3.0;
                            for e in 0..k { self.m.poly(m, &[add(g[e], [0.0, 0.0, Z]), add(g[(e + 1) % k], [0.0, 0.0, Z]), [c[0], c[1], Z + cz]]) }
                            if self.m.near() { for v in p { self.bx("White", v[0] - 0.07, v[1] - 0.07, Z, v[0] + 0.07, v[1] + 0.07, Z + v[2] + 0.1, "b") } }
                        }
                    }
                    if (i + j + self.look.tree) % 2 == 0 { if sy > 1.9 { self.lounge(x, y - sy * 0.3, 0.0) } else { self.seats(x, y) } } else { self.seats(x - sx * 0.4, y - sy * 0.45); if sy > 2.4 { self.seats(x + sx * 0.4, y - sy * 0.3) } }
                } }
            }
            // a glass room under a planted roof, tables before it
            3 => {
                let d = cl(b * 0.48, 3.4, 9.0);
                self.pavilion([-hl, hb - d, hl.min(-hl + 20.0), hb]);
                self.tables([-hl + 0.2, -hb + 0.2, hl - 0.2, hb - d - 0.2], 3.3, 1);
                if self.m.mid() { let y = hb - d - 0.4; for s in 0..3 { let x = -hl + l * (s as f64 + 0.5) / 3.0; self.string([x, y, Z + 3.0], [x, -hb + 0.2, Z + 3.0]) } }
            }
            // steps to sit on before a screen
            4 => {
                let (w, d) = (hl.min(9.0), b.min(16.0));
                let y = hb - 0.8;
                self.bx("Dark", -w * 0.62, y, Z + 1.0, w * 0.62, y + 0.25, Z + 1.0 + w * 0.68, ""); // the screen, its back to the edge
                self.m.quad("White", [-w * 0.58, y - 0.02, Z + 1.12], [w * 0.58, y - 0.02, Z + 1.12], [w * 0.58, y - 0.02, Z + 0.88 + w * 0.68], [-w * 0.58, y - 0.02, Z + 0.88 + w * 0.68]);
                self.block("Deck2", "Deck~", &rect(-w * 0.7, y - 1.7, w * 0.7, y + 0.4), 0.0, 0.45);
                let n = cl(((d - 3.8) / 1.35).floor(), 1.0, 7.0) as usize;
                let round = self.look.tree % 2 == 0;
                let c = [0.0, y - 0.6];
                for i in 0..n {
                    let (h, r) = (0.38 * (i + 1) as f64, 3.2 + 1.35 * i as f64);
                    let g = self.m.pick(14, 7, 5);
                    let m = or(self.m.near() && i % 2 == 0, "Deck", "Deck~");
                    // each step runs back under the ones behind it only as far as its own seat
                    let back = r + 1.35;
                    if round {
                        let sweep = 1.02f64.min((w / back).min(0.999).asin().max(0.35));
                        let (a0, a1) = (-PI / 2.0 - sweep, -PI / 2.0 + sweep);
                        let (f, mut o) = (Self::arc(c[0], c[1], back, a0, a1, g), Self::arc(c[0], c[1], r, a0, a1, g));
                        o.reverse();
                        let mut p = f.clone(); p.extend(o);
                        self.block("Deck2", m, &p, 0.0, h);
                    } else { let y1 = c[1] - r; self.block("Deck2", m, &rect(-w + 0.2, y1 - 1.35, w - 0.2, y1), 0.0, h) }
                    // cushions here and there
                    if self.m.near() { let mut q = self.dice(i as f64, r); for _ in 0..4 { let s = q.u(-0.7, 0.7); let (x, y, a) = if round { let t = -PI / 2.0 + s * 0.8 * (w / back).min(0.9); (c[0] + t.cos() * (r + 0.55), c[1] + t.sin() * (r + 0.55), t + PI / 2.0) } else { (s * w, c[1] - r - 0.55, 0.0) }; let m = q.of(&["Canvas", "Canvas2", "Canvas3"]); self.at(x, y, h, a, |v| v.bx(m, -0.4, -0.35, Z, 0.4, 0.35, Z + 0.14, "b")) } }
                }
                let end = y - 0.6 - 3.2 - 1.35 * n as f64 - 0.6;
                if end + hb > 2.0 { let (m, t) = (end + hb, l * 0.5 - 0.2); if m > 5.0 { self.arbor([-t, -hb + 0.2, -t * 0.1, end - 0.3], [0, 1, 2, 3][self.look.shade]); self.board(-t * 0.55, (end - hb) / 2.0, 3.0); self.tables([0.0, -hb, t, end], 3.2, 1) } else { self.tables([-t, -hb, t, end], 3.2, 1) } }
                for s in [-1.0, 1.0] { let x = s * (w + (hl - w) / 2.0); if hl - w > 2.0 { self.tables([x - (hl - w) / 2.0 + 0.4, -hb, x + (hl - w) / 2.0, hb], 3.2, 1) } else { self.wood(self.look.tree, s * (hl - 0.9), hb - 1.2, 0.0, 1.1); self.wood(self.look.tree2, s * (hl - 0.9), -hb + 1.0, 0.0, 1.0) } }
            }
            // a beer garden: long tables in gravel, trees, strings of lamps, a hut
            5 => {
                self.slab("Gravel2", -hl, -hb, hl, hb, 0.03);
                let hut = l > 9.0;
                let x0 = if hut { -hl + 3.6 } else { -hl };
                if hut {
                    let r = [-hl + 0.4, -(hb - 0.6).min(3.4), -hl + 3.0, (hb - 0.6).min(3.4)];
                    self.bx("CoreWood", r[0], r[1], Z, r[2], r[3], Z + 2.4, "bt");
                    // a striped awning of a roof
                    let k = count(r[3] - r[1], self.m.pick(0.9, 0.9, 99.0));
                    for i in 0..k { let (a, b) = (r[1] - 0.3 + (r[3] - r[1] + 0.6) * i as f64 / k as f64, r[1] - 0.3 + (r[3] - r[1] + 0.6) * (i + 1) as f64 / k as f64); self.m.quad(if self.far() { "Canvas~" } else { ["Canvas", "Canvas2"][i % 2] }, [r[0] - 0.2, a, Z + 3.1], [r[2] + 0.9, a, Z + 2.35], [r[2] + 0.9, b, Z + 2.35], [r[0] - 0.2, b, Z + 3.1]) }
                    self.bx("Wood", r[2], r[1] + 0.2, Z + 0.95, r[2] + 0.45, r[3] - 0.2, Z + 1.05, "b");
                }
                let (nx, ny) = (count(hl - x0, 4.6), count(b, 2.7));
                for i in 0..nx { for j in 0..ny {
                    let (x, y) = (x0 + (hl - x0) * (i as f64 + 0.5) / nx as f64, b * ((j as f64 + 0.5) / ny as f64 - 0.5));
                    let w = (hl - x0) / nx as f64;
                    if j % 3 == 1 && (i + j / 3 + self.look.tree) % 2 == 0 { self.wood([0, 4, 0][self.look.tree2 % 3], x, y, 0.0, 1.25); if self.m.mid() { self.flat("Soil", &oval(x, y, 0.8, 0.8, 8, 0.0), 0.05) } if w > 4.0 { self.bench(x - 2.0, y - 0.25, 1.0) } continue }
                    self.board(x, y, (w - 1.3).min(3.6));
                } }
                let k = count(l, 3.6);
                for i in 0..k { let (x, u) = (-hl + 0.3 + (l - 0.6) * i as f64 / k as f64, -hl + 0.3 + (l - 0.6) * (i + 1) as f64 / k as f64); self.string([x, -hb + 0.1, Z + 3.5], [u, hb - 0.1, Z + 3.5]); if self.m.near() { for (x, y) in [(x, -hb + 0.1), (u, hb - 0.1)] { self.bx("Wood", x - 0.06, y - 0.06, Z, x + 0.06, y + 0.06, Z + 3.55, "b") } } }
            }
            // a round bar under a striped tent, floor and tables in rings about it
            _ => {
                let r = cl(b * 0.17, 1.2, 3.2);
                let x = if l > b * 1.35 { -(l - b) * 0.36 } else { 0.0 };
                let n = self.m.pick(24, 14, 9);
                let g = hb.min(hl - x.abs());
                for (f, m, z) in [(1.0, "Stone", 0.05), (0.80, "Paver2", 0.07), (0.56, "Stone", 0.09)] { if g * f > r + 0.8 && (self.m.mid() || f != 0.8) { self.flat(if self.far() && f == 1.0 { "Paver~" } else { m }, &oval(x, 0.0, g * f, g * f, n, 0.0), z) } }
                self.block("CoreWood", "Stone", &oval(x, 0.0, r, r, n, 0.0), 0.0, 1.1);
                if self.m.mid() { self.block("Core", "Core", &oval(x, 0.0, r * 0.4, r * 0.4, 8, 0.0), 0.0, 2.9) }
                let (rr, k) = (r + 0.9, self.m.pick(16, 16, 8));
                let p = oval(x, 0.0, rr, rr, k, 0.5);
                for i in 0..k { self.m.poly(["Canvas", "Canvas2"][i % 2], &[at(p[i], Z + 2.5), at(p[(i + 1) % k], Z + 2.5), [x, 0.0, Z + 2.5 + rr * 0.42]]) }
                if self.m.near() { for i in 0..count(2.0 * PI * (r + 0.7), 1.0) { let t = i as f64 / (r + 0.7); self.disc("Wood", x + t.cos() * (r + 0.7), t.sin() * (r + 0.7), 0.2, 0.0, 0.72, 6) } }
                // tables like the hours, then what is left of a long roof
                let mut t = r + 2.9;
                while t + 1.0 < g { let c = count(2.0 * PI * t, 3.5); for i in 0..c { let a = 2.0 * PI * (i as f64 + 0.5) / c as f64; let (u, v) = (x + a.cos() * t, a.sin() * t); self.place(u, v, i % 2 == 0, 1.35, i / 2); } t += 3.4 }
                for (sx, sy) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] { let cx = x + sx * (g - 1.0); if b > 7.0 { self.block("Planter", "Soil", &rect(cx - 0.75, sy * (hb - 1.0) - 0.75, cx + 0.75, sy * (hb - 1.0) + 0.75), 0.0, 0.55); self.wood(self.look.tree, cx, sy * (hb - 1.0), 0.45, 1.05) } }
                let e = x + g;
                if hl - e > 2.4 { let n = count(b, 5.0); for i in 0..n { let y = b * ((i as f64 + 0.5) / n as f64 - 0.5); self.lounge((e + hl) / 2.0, y, 0.0); self.sun((e + hl) / 2.0 + 0.3, y, 1.5, i) } }
            }
        }
    }
    /// a roof too small for a plan: one thing, well placed, in the area r
    fn tiny(&mut self, recipe: &str, r: Box4) {
        let t = self.look.turn;
        let k = self.look.plan;
        self.set(r, t, |r, l, b| {
            let (hl, hb) = (l / 2.0, b / 2.0);
            if b < 1.0 { return }
            let all = [-hl, -hb, hl, hb];
            match (recipe, k % 3) {
                ("garden", 0) => { r.lawn_of(&pill(0.0, 0.0, hl - 0.1, hb - 0.1, 0.8, r.m.pick(4, 2, 1)), 0.18); let n = count(l, 4.0); for i in 0..n { let s = if i % 2 == 0 { -1.0 } else { 1.0 }; r.tree(s * (hl - 0.9) * (1.0 - (i / 2) as f64 / ((n + 1) / 2) as f64), s * (hb - 0.9), 0.85, 0.1) } }
                ("garden", 1) => { let p = 1.0f64.min(b * 0.3); r.planter([-hl, -hb, hl * 0.35, -hb + p], 0, 0.5, 0.5); r.planter([-hl, hb - p, hl * 0.35, hb], 3, 0.5, 0.5); r.board(-hl * 0.3, 0.0, (l * 0.45).min(3.0)); r.planter([hl - 1.6, -hb, hl, hb], 2, 0.5, 0.5); r.tree(hl - 0.8, 0.0, 0.9, 0.45) }
                ("garden", _) => { r.block("Planter", or(r.far(), "Sedum~", "Sedum"), &rect(-hl, -hb, hl, hb), 0.0, 0.25); r.scatter(all, (l * b * 1.0) as usize, &["Grass", "Flower", "Green2", "Flower2"], 0.24, [0.28, 0.5], |_, y| y.abs() > 0.6); r.slab("Deck~", -hl, -0.55, hl, 0.55, 0.32); r.tree(hl * 0.4, hb - 0.8, 0.9, 0.2) }
                ("pool", 0) => { let w = (b * 0.42).max(1.2); r.lap([-hl + 0.5, -hb + 0.5, hl - 0.5, -hb + 0.5 + w], 0.0, false); r.sunbeds([-hl + 0.2, -hb + w + 2.1], [hl - 0.2, -hb + w + 2.1], PI / 2.0, 2) }
                ("pool", 1) => { let q = cl(b * 0.26, 0.7, 1.5); r.tub(-hl + q + 0.7, 0.0, q); r.sunbeds([-hl + 2.0 * q + 1.8, 0.0], [hl, 0.0], PI / 2.0, 2) }
                ("pool", _) => { let p = oval(0.0, 0.0, (hl * 0.62).min(4.0), hb * 0.58, r.m.pick(20, 12, 8), 0.0); r.flat("Paver", &offset(&p, 0.8f64.min(hb * 0.3)), 0.04); r.basin(&p, 0.32, 0.03, 0.3); for s in [-1.0, 1.0] { r.wood(r.look.tree2, s * (hl - 0.7), s * (hb - 0.6), 0.0, 0.7) } }
                ("court", 0) => r.hoops(l, b),
                ("court", 1) => { let n = count(b, 2.2); for i in 0..n { let y = b * ((i as f64 + 0.5) / n as f64 - 0.5); let h = b / n as f64 / 2.0 - 0.15; r.block("Wood", "Wood", &rect(-hl, y - h, hl, y + h), 0.0, 0.22); r.slab(["Sand", "CourtIn"][i % 2], -hl + 0.15, y - h + 0.15, hl - 0.15, y + h - 0.15, 0.25) } }
                ("court", _) => { r.flat("Play", &pill(0.0, 0.0, hl, hb, 0.9, r.m.pick(5, 2, 1)), 0.03); let n = r.m.pick(18, 10, 6); r.flat("Play2", &oval(-hl * 0.42, 0.0, hl * 0.42, hb * 0.7, n, 0.0), 0.05); r.flat("Play3", &oval(hl * 0.5, hb * 0.1, hl * 0.32, hb * 0.55, n, 0.0), 0.065); r.block("Wood", "Wood", &oval(hl * 0.5, hb * 0.1, 0.9, 0.9, 6, 0.0), 0.05, 0.3); r.flat("Sand", &oval(hl * 0.5, hb * 0.1, 0.72, 0.72, 6, 0.0), 0.37); r.bx("Canvas", -hl * 0.7, -0.1, Z + 2.1, -hl * 0.1, 0.1, Z + 2.3, ""); if r.m.near() { for x in [-hl * 0.68, -hl * 0.12] { r.bx("Canvas", x - 0.06, -0.5, Z, x + 0.06, 0.5, Z + 0.1, "b"); r.bx("Canvas", x - 0.05, -0.05, Z, x + 0.05, 0.05, Z + 2.1, "b") } } }
                ("farm", 0) => r.crops(l, b),
                ("farm", 1) if b > 2.6 => { let g = l * 0.55; r.at(-hl + g / 2.0, 0.0, 0.0, 0.0, |m| m.glasshouse(g - 0.2, (b - 0.3).min(4.4), m.look.shade == 0)); let w = l - g - 0.4; r.at(hl - w / 2.0, 0.0, 0.0, PI / 2.0, |m| m.crops(b, w)) }
                ("farm", _) => { let n = count(l, 2.5); for i in 0..n { let x = l * ((i as f64 + 0.5) / n as f64 - 0.5); let q = 0.95f64.min(hb - 0.1); r.block("Wood", "Soil", &oval(x, 0.0, q, q, r.m.pick(10, 7, 5), 0.0), 0.0, 0.7); r.wood([0, 6][i % 2], x, 0.0, 0.6, 0.9) } }
                ("solar", 0) => r.suns(0, l, b),
                ("solar", 1) => r.suns(4, l, b),
                ("solar", _) => { r.board(0.0, 0.0, (l * 0.6).min(3.4)); let (x, y) = (hl - 0.3, hb - 0.2); r.panel([-x, -y, x, y], 2.6, (y * 0.3).min(0.7)); if r.m.near() { for s in [-1.0, 1.0] { for t in [-1.0, 1.0] { r.bx("White", s * (x - 0.1) - 0.08, t * (y - 0.1) - 0.08, Z, s * (x - 0.1) + 0.08, t * (y - 0.1) + 0.08, Z + 2.6 + (y * 0.15) * (1.0 + t), "b") } } } }
                (_, 0) => r.tables(all, 2.7, 1),
                (_, 1) => { r.arbor([-hl + 0.15, -hb + 0.15, hl - 0.15, hb - 0.15], [0, 1, 2, 3][r.look.shade]); r.board(0.0, 0.0, (l * 0.6).min(3.6)) }
                _ => { r.lounge(0.0, 0.0, 0.0); r.sun(0.3, 0.1, 1.5f64.min(hb), 0); r.planter([-hl, -hb, -hl + 0.8, hb], 2, 0.5, 0.5) }
            }
        });
    }
    /// the planters of a terrace along the four sides of `o`, wherever they lie inside its outline
    fn strips(&mut self, out: &[V2], o: Box4, on: Box4) {
        let deep = [on[1] - o[1], o[2] - on[2], o[3] - on[3], on[0] - o[0]];
        let wide = deep.map(|d| if d < 1.5 { 0.0 } else { cl(d * 0.28, 0.5, 0.95) });
        let inside = |x: f64, y: f64| (0..out.len()).all(|i| { let (a, b) = (out[i], out[(i + 1) % out.len()]); (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) > 0.0 });
        for i in 0..4 {
            if wide[i] == 0.0 { continue }
            // (the front and the back row have the corners)
            let up = i % 2 == 1;
            let end = |k: usize| if up && wide[k] > 0.0 { wide[k] + 1.1 } else { 0.1 };
            let (a, b) = if up { (o[1] + end(0), o[3] - end(2)) } else { (o[0] + end(3), o[2] - end(1)) };
            let k = count(b - a, 3.9);
            let l = (b - a) / k as f64;
            for j in 0..k {
                let (u, v) = (a + l * j as f64 + if j > 0 { 0.5 } else { 0.0 }, a + l * (j + 1) as f64 - if j + 1 < k { 0.5 } else { 0.0 });
                let (s, t) = (0.08, 0.08 + wide[i]);
                let q = match i { 0 => [u, o[1] + s, v, o[1] + t], 1 => [o[2] - t, u, o[2] - s, v], 2 => [u, o[3] - t, v, o[3] - s], _ => [o[0] + s, u, o[0] + t, v] };
                if ![(q[0], q[1]), (q[2], q[1]), (q[2], q[3]), (q[0], q[3])].iter().all(|p| inside(p.0, p.1)) { continue }
                self.planter(q, [0, 2, 0, 3][(self.look.edge + i + j) % 4], 0.35, 0.42);
                if deep[i] > 2.8 && (j + i) % 3 == 1 { self.wood([0, 3, 6][self.look.tree % 3], (q[0] + q[2]) / 2.0, (q[1] + q[3]) / 2.0, 0.36, 0.62) }
            }
        }
    }
    /// a lower roof: a floor, planting along the edges players see, one or two things where there is room
    fn lower(&mut self) {
        let k = self.look;
        self.floor([self.x0, self.y0, self.x1, self.y1], [0, 5, 1, 6, 4, 2][k.floor % 6], 0.0);
        self.core = [self.x0, self.y1 + 1.0, self.x0, self.y1 + 1.0];
        let kind = [0, 2, 0, 3, 1, 0][k.edge];
        if self.s < 2.2 { self.planter([self.x0, self.y0, self.x1, self.y0 + 0.6f64.min(self.d * 0.5)], kind.min(2), 0.4, 0.45); return }
        self.look.rim = 3;
        let e = self.edging(kind);
        let r = [self.x0 + 0.2, self.y0 + e[0] + 0.3, self.x1 - e[1] - 0.3, self.y1 - 0.2];
        if (r[2] - r[0]).min(r[3] - r[1]) < 2.2 { return }
        self.small = true;
        self.core = [self.x0, self.y1 + 0.1, self.x0, self.y1 + 0.1];
        for (i, a) in self.parts([e[0], e[1], 0.0, 0.0], 0.3, [8.0, 6.0]).into_iter().enumerate().take(6) { self.extra(a, [0, 1, 3, 7, 2, 5][(k.plan + i * 2) % 6]) }
    }
    // ------------------------------------------------------------------ the whole roof
    fn build(&mut self, recipe: &str) {
        if matches!(recipe, "plant" | "lights" | "old" | "mid" | "late" | "works" | "home") { return self.plain(recipe) }
        let Some(&(_, n)) = PLANS.iter().find(|p| p.0 == recipe) else { return self.lower() };
        let (k, f, all) = (self.look.plan % n, self.look.floor, [self.x0, self.y0, self.x1, self.y1]);
        // the floor under it all, chosen to set the plan off
        let floor = match (recipe, k) {
            ("garden", 2 | 7) => [0, 9, 5, 4][f % 4],
            ("garden", 6) => [0, 5, 4, 7][f % 4],
            ("garden", _) => [0, 1, 4, 3, 2, 5, 8][f % 7],
            ("pool", 0 | 1 | 7) => [5, 6, 0, 1, 8, 4][f % 6],
            ("pool", 3 | 5 | 6) => [0, 4, 5, 9, 6][f % 5],
            ("pool", _) => [5, 7, 0, 6, 3, 4][f % 6],
            ("court" | "farm", _) => [9, 0, 9, 4][f % 4],
            ("solar", _) => [9, 0, 9][f % 3],
            _ => [5, 0, 7, 1, 6, 2, 3, 8][f % 8],
        };
        self.floor(all, floor, 0.0);
        self.house();
        if self.small {
            let bw = 0.6;
            let e = if self.look.edge < 4 && self.s > 4.6 { let r = [self.x0, self.y0, self.x1, self.y0 + bw]; self.planter(r, self.look.edge % 3, 0.4, 0.45); bw } else { 0.1 };
            return self.tiny(recipe, [self.x0 + 0.15, self.y0 + e + 0.15, self.x1 - 0.15, self.core[1] - 0.1]);
        }
        let edge = match (recipe, self.look.edge) { ("solar" | "court", 0 | 4) => 5, ("farm", 0) => 3, (_, e) => e };
        let e = self.edging(edge);
        let most = match recipe { "pool" => [28.0, 24.0], "court" => [30.0, 19.0], _ => [30.0, 24.0] };
        let gap = cl(self.s * 0.03, 0.2, 0.9);
        let turn = self.look.turn;
        for (i, r) in self.parts(e, gap, most).into_iter().enumerate() {
            let (w, d) = (r[2] - r[0], r[3] - r[1]);
            let big = w * d > 135.0 && w.min(d) > 7.5;
            // the plan; on a large roof other plans that suit it beside it; then smaller things
            let (what, j) = if i == 0 { (recipe, k) } else if big { match recipe { "pool" | "court" => (["garden", "cafe"][(i + k) % 2], k + i * 3), "solar" if i % 2 == 1 => ("garden", k + i), _ => (recipe, k + i * 3) } } else { ("", 0) };
            if what == "" {
                let kinds: [usize; 5] = match recipe { "garden" => [0, 7, 3, 5, 2], "pool" => [4, 0, 6, 2, 3], "court" => [0, 3, 2, 1, 7], "farm" => [7, 5, 0, 2, 5], "solar" => [2, 0, 5, 7, 3], _ => [2, 3, 0, 5, 1] };
                self.extra(r, kinds[(self.look.plan / 8 + i) % 5]);
                continue;
            }
            let turn = if what == "cafe" && matches!(j % 7, 1 | 3 | 4) { turn & 5 } else { turn ^ (i * 3) };
            self.set(r, turn, |m, l, b| match what {
                "garden" => m.garden(j % 8, l, b),
                "pool" => m.pools(j % 8, l, b),
                "court" => m.courts(j % 7, l, b),
                "farm" => m.farm(j % 7, l, b),
                "solar" => m.suns(j % 7, l, b),
                _ => m.cafes(j % 7, l, b),
            });
        }
    }
}
