//! GRAND MANSARD, after the Ansonia (1904) and the Dorilton (1902), Broadway, New York: a stone base, a calm middle with
//! stacks of bay windows and iron balconies, and a top that spends all the money. One plan of bays runs from the shop
//! windows to the dormers: every pier, court, turret and pavilion falls on it.
//!
//! How it is put together: `plan` lays out the walls as `Side`s (a straight stretch with its bays), the roofs as
//! rectangles (`Mass`), the courts and the turrets; then each is drawn in its turn, at the three levels of detail.
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};
use std::f64::consts::PI;

const FL: f64 = 3.45;
const GH: f64 = 4.9; // the ground floor
const REC: f64 = 0.26; // how deep windows sit
const PAVE: f64 = 0.10;
const CP: f64 = 0.72; // the quoined strip at a corner
/// a turret has nine panels of 40 degrees; its middle stands this share of its radius inside both walls, so that just five
/// of them show below the eaves
const TIN: f64 = 0.5736;
const Z: V3 = [0.0, 0.0, 1.0];

/// Chance for one piece, seeded by where it stands: a piece that one level of detail leaves out never moves another.
struct Dice(u64);
impl Dice {
    fn at(p: V3) -> Dice { let mut d = Dice(p.iter().fold(9, |h, v| (h ^ ((v * 50.0).round() as i64 as u64)).wrapping_mul(0x0000_0100_0000_01b3).rotate_left(23))); d.f(); d }
    fn f(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let v = (self.0 ^ (self.0 >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        let v = (v ^ (v >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        ((v ^ (v >> 31)) >> 11) as f64 / (1u64 << 53) as f64
    }
    fn u(&mut self, a: f64, b: f64) -> f64 { a + (b - a) * self.f() }
    fn n(&mut self, k: usize) -> usize { ((self.f() * k as f64) as usize).min(k.max(1) - 1) }
}

/// A wall in its own measures: u along it, o out of it, z up.
#[derive(Clone, Copy, Debug)]
struct Wall { a: V2, d: V2, o: V2 }
impl Wall {
    fn of(a: V2, b: V2) -> (Wall, f64) { let l = (b[0] - a[0]).hypot(b[1] - a[1]); let d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; (Wall { a, d, o: [d[1], -d[0]] }, l) }
    fn at(&self, u: f64, o: f64, z: f64) -> V3 { let p = self.p(u, o); [p[0], p[1], z] }
    fn p(&self, u: f64, o: f64) -> V2 { [self.a[0] + self.d[0] * u + self.o[0] * o, self.a[1] + self.d[1] * u + self.o[1] * o] }
    fn along(&self, u: f64) -> Wall { Wall { a: self.p(u, 0.0), ..*self } }
    fn out(&self, o: f64) -> Wall { Wall { a: self.p(0.0, o), ..*self } }
    fn face(&self) -> f64 { self.o[1].atan2(self.o[0]) }
}
/// W: a window; B: a stack of bay windows
#[derive(Clone, Copy, PartialEq, Debug)]
enum Kind { W, B }
#[derive(Clone, Copy, Debug)]
struct Bay { u0: f64, u1: f64, k: Kind, /** counted from the nearer end of its stretch */ s: usize }
impl Bay {
    fn mid(&self) -> f64 { (self.u0 + self.u1) / 2.0 }
    fn w(&self) -> f64 { self.u1 - self.u0 }
    /// half the width of its window
    fn half(&self) -> f64 { cl(self.w() * 0.235, 0.46, 0.80) }
}
/// Who looks at a wall: a street, the back, a light court.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Rank { Street, Back, Court }
/// A straight stretch of wall: its bays, and the solid strips between them (with quoins, or plain).
#[derive(Clone, Debug)]
struct Side { w: Wall, l: f64, bays: Vec<Bay>, strips: Vec<(f64, f64, bool)>, rank: Rank }
/// A piece of roof: x0, y0, x1, y1, and where its walls end.
#[derive(Clone, Copy, Debug)]
struct Mass { r: [f64; 4], z: f64, h: f64 }
/// A light court: its mouth as a wall (u from 0 to `w`), its depth.
#[derive(Clone, Copy, Debug)]
struct Court { m: Wall, w: f64, d: f64 }
#[derive(Clone, Copy, Debug)]
struct Turret { c: V2, r: f64, /** the way it looks, degrees */ a: f64 }

struct B<'a> {
    m: &'a mut Mesh, info: Info, ways: Vec<(u8, V2)>, lot: Lot,
    x0: f64, y0: f64, x1: f64, y1: f64,
    /// floors with walls, floors of the base, floors in the roof, floors of the wings (shape 3)
    nw: usize, nb: usize, mf: usize, wing: usize,
    /// height of the mansard, how far it leans in, height of its lower storey
    mh: f64, lean: f64, hb: f64, bend: f64,
    low: Vec<Side>, up: Vec<(Side, usize, usize)>,
    ring_low: Vec<V2>, ring: Vec<V2>, inner: Vec<bool>,
    mass: Vec<Mass>, links: Vec<[f64; 4]>, courts: Vec<Court>, turrets: Vec<Turret>, terr: Vec<[f64; 4]>,
    seed: f64, mode: usize,
    /// how many windows it has, about: big buildings get plainer ones; and whether the present piece is a plain one
    many: f64, cheap: bool,
    /// one water tank a house
    tanked: bool,
    /// how far the main cornice stands out
    eave: f64,
}

fn zf(f: usize) -> f64 { if f == 0 { 0.0 } else { GH + (f - 1) as f64 * FL } }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut b = B::plan(m, lot);
    for s in ["Green", "Green2", "Bloom", "Dome"] { b.m.soft.push(s.into()) }
    b.walls();
    b.belts();
    b.roofs();
    for t in b.turrets.clone() { b.turret(t) }
    for c in b.courts.clone() { b.court(c) }
    b.terraces();
    b.ground();
    b.ways.sort_by_key(|w| w.0);
    b.info.doors = b.ways.iter().map(|w| w.1).collect();
    b.info.pave = PAVE;
    b.info
}

/// A line moved outward by o (per piece: o times `k`), corners mitred.
fn offset(p: &[V2], closed: bool, o: f64, k: &dyn Fn(usize) -> f64) -> Vec<V2> {
    let n = p.len();
    let out = |i: usize| { let (a, b) = (p[i], p[(i + 1) % n]); let l = (b[0] - a[0]).hypot(b[1] - a[1]).max(1e-9); let e = o * k(i); ([(b[1] - a[1]) / l, -(b[0] - a[0]) / l], e) };
    (0..n).map(|i| {
        let prev = if i > 0 { Some(out(i - 1)) } else if closed { Some(out(n - 1)) } else { None };
        let next = if i + 1 < n || closed { Some(out(i)) } else { None };
        let (a, b) = match (prev, next) { (Some(a), Some(b)) => (a, b), (Some(a), None) | (None, Some(a)) => (a, a), _ => return p[i] };
        let c = a.0[0] * b.0[0] + a.0[1] * b.0[1];
        if c.abs() < 0.02 { return [p[i][0] + a.0[0] * a.1 + b.0[0] * b.1, p[i][1] + a.0[1] * a.1 + b.0[1] * b.1] }
        let e = (a.1 + b.1) / 2.0 / (1.0 + c).max(0.2);
        [p[i][0] + (a.0[0] + b.0[0]) * e, p[i][1] + (a.0[1] + b.0[1]) * e]
    }).collect()
}
fn rect_of(r: [f64; 4]) -> Vec<V2> { rect(r[0], r[1], r[2], r[3]) }

// ==================================================================== the plan
impl<'a> B<'a> {
    fn plan(m: &'a mut Mesh, lot: Lot) -> B<'a> {
        let (w, d, n) = (lot.w, lot.d, lot.floors.max(3) as usize);
        let small = w.min(d) < 11.5;
        let r = cl(w.min(d) * 0.13, 1.45, 2.6);
        let e = if small { 0.75 } else { 1.0f64.max(if lot.shape == 1 { r * 0.43 + 0.08 } else { 0.0 }) };
        let bk = if small { 0.45 } else { 0.6 };
        // the winter garden stands before the south front
        let es = if lot.ground == 3 { e + cl(d * 0.105, 1.3, 2.6) } else { e };
        let (x0, y0, x1, y1) = (-w / 2.0 + bk, -d / 2.0 + es, w / 2.0 - e, d / 2.0 - bk);
        let mf = if n <= 4 { 1 } else if n < 13 { 2 } else { 3 };
        let nw = n - mf;
        let nb = if nw <= 4 { 1 } else if nw <= 10 { 2 } else { 3 };
        let seed = w * 1.37 + d * 2.11 + n as f64 * 0.7 + lot.shape as f64;
        let mut t = Dice::at([seed, 1.0, 0.0]);
        let mh = match mf { 1 => 4.3, 2 => 6.3, _ => 9.0 };
        let mut b = B {
            m, info: Info::default(), ways: vec![], lot, x0, y0, x1, y1, nw, nb, mf, wing: nw,
            mh, lean: cl((x1 - x0).min(y1 - y0) * 0.11, 0.9, 1.65), hb: if mf == 1 { 3.1 } else { 3.45 }, bend: t.u(1.6, 2.6),
            low: vec![], up: vec![], ring_low: vec![], ring: vec![], inner: vec![], mass: vec![], links: vec![], courts: vec![], turrets: vec![], terr: vec![],
            seed, mode: t.n(3), many: 2.0 * (x1 - x0 + y1 - y0) / 2.7 * (nw + 1) as f64, cheap: false, tanked: false, eave: if small { 0.55 } else { 0.76 },
        };
        match lot.shape { 1 => b.with_turrets(r), 2 => b.with_courts(), _ => b.with_pavilion() }
        b
    }
    /// The bays of a stretch: symmetrical, whole, about 2.7 m wide, a stack of bay windows wider.
    fn lay(&self, l: f64, cl0: f64, cr0: f64, rank: Rank) -> (Vec<Bay>, Vec<(f64, f64, bool)>) {
        let (mut bays, mut strips) = (vec![], vec![]);
        let net = l - cl0 - cr0;
        let parts: Vec<f64> = if net < 19.0 { vec![1.0] } else if net < 34.0 { vec![0.31, 0.38, 0.31] } else { vec![0.2; 5] };
        let gap = 1.0;
        let run = net - gap * (parts.len() - 1) as f64;
        if cl0 > 0.0 { strips.push((0.0, cl0, true)) }
        let mut u = cl0;
        for (i, p) in parts.iter().enumerate() {
            let len = run * p;
            let pat = self.pattern(len, rank);
            let unit = len / pat.iter().map(|k| if *k == Kind::B { 1.35 } else { 1.0 }).sum::<f64>().max(0.1);
            let n = pat.len();
            for (j, k) in pat.iter().enumerate() { let v = u + unit * if *k == Kind::B { 1.35 } else { 1.0 }; bays.push(Bay { u0: u, u1: v, k: *k, s: j.min(n - 1 - j) }); u = v }
            if i + 1 < parts.len() { strips.push((u, u + gap, true)); u += gap }
        }
        if cr0 > 0.0 { strips.push((l - cr0, l, true)) }
        (bays, strips)
    }
    fn pattern(&self, len: f64, rank: Rank) -> Vec<Kind> {
        let all: &[&str] = if rank == Rank::Street { &["B", "WW", "WBW", "BWB", "WBWBW", "WWBWW", "BWWB", "WBWWBW", "WWWW", "BWBWB", "WWBWBWW"] } else { &["W", "WW", "WWW", "WWWW", "WWWWW", "WWWWWW", "WWWWWWW"] };
        let mut t = Dice::at([self.seed, len, 2.0]);
        let mut best = (f64::MAX, "W");
        for p in all {
            let (nb, nn) = (p.matches('B').count() as f64, p.len() as f64);
            let u = len / (nn + 0.35 * nb);
            if u < if nb > 0.0 { 2.0 } else { 1.7 } { continue }
            let s = (u - if rank == Rank::Street { 2.5 } else { 2.9 }).abs() + t.u(0.0, 0.45) + if nb == 0.0 && rank == Rank::Street { 0.6 } else { 0.0 };
            if s < best.0 { best = (s, p) }
        }
        best.1.chars().map(|c| if c == 'B' { Kind::B } else { Kind::W }).collect()
    }
    fn side(&self, a: V2, b: V2, ends: (bool, bool), rank: Rank) -> Side {
        let (w, l) = Wall::of(a, b);
        let c = if l < 4.2 { cl(l * 0.14, 0.2, CP) } else { CP };
        let (mut bays, mut strips) = self.lay(l, if ends.0 { c } else { c * 0.6 }, if ends.1 { c } else { c * 0.6 }, rank);
        if l < 1.75 { bays.clear(); strips = vec![(0.0, l, false)] }
        let n = strips.len();
        if n > 0 && !ends.0 { strips[0].2 = false }
        if n > 0 && !ends.1 { strips[n - 1].2 = false }
        Side { w, l, bays, strips, rank }
    }
    fn with_turrets(&mut self, r: f64) {
        let (x0, y0, x1, y1) = (self.x0, self.y0, self.x1, self.y1);
        let (w, d) = (x1 - x0, y1 - y0);
        let has = [w >= 11.0, true, d >= 11.0, w >= 19.0 && d >= 19.0]; // SW SE NE NW
        let c = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
        let ins = [[1.0, 1.0], [-1.0, 1.0], [-1.0, -1.0], [1.0, -1.0]];
        for i in 0..4 { if has[i] { self.turrets.push(Turret { c: [c[i][0] + ins[i][0] * r * TIN, c[i][1] + ins[i][1] * r * TIN], r, a: [225.0, 315.0, 45.0, 135.0][i] }) } }
        let cut = r * (TIN + (1.0 - TIN * TIN).sqrt());
        for i in 0..4 {
            let j = (i + 1) % 4;
            let (wa, l) = Wall::of(c[i], c[j]);
            let (a, b) = (if has[i] { cut } else { 0.0 }, l - if has[j] { cut } else { 0.0 });
            let s = self.side(wa.p(a, 0.0), wa.p(b, 0.0), (!has[i], !has[j]), if i < 2 { Rank::Street } else { Rank::Back });
            self.low.push(s.clone());
            self.up.push((s, self.nb, self.nw));
        }
        self.ring = rect(x0, y0, x1, y1);
        self.ring_low = self.ring.clone();
        self.inner = vec![false; 4];
        // a long narrow house has three roofs in a row, parted over the quoins, the middle one higher: not one endless ridge
        let (z, h, long) = (zf(self.nw), self.mh, if w > d { 0 } else { 1 });
        let front = &self.low[long];
        let at0 = front.w.a[long] - [x0, y0][long];
        let cuts: Vec<f64> = front.strips.iter().filter(|q| q.0 > 0.5 && q.1 < front.l - 0.5).map(|q| at0 + (q.0 + q.1) / 2.0).collect();
        let (l, c) = (w.max(d), w.min(d));
        let (p, q) = (cuts.iter().copied().filter(|c| *c < l / 2.0).fold(0.0, f64::max), cuts.iter().copied().filter(|c| *c > l / 2.0).fold(l, f64::min));
        if c < 13.0 && l > c * 2.2 && p > 5.0 && q < l - 5.0 {
            for (a, b, up) in [(0.0, p, 0.0), (p, q, 1.5), (q, l, 0.0)] { self.mass.push(Mass { r: if long == 0 { [x0 + a, y0, x0 + b, y1] } else { [x0, y0 + a, x1, y0 + b] }, z, h: h + up }) }
            for a in [p, q] { self.links.push(if long == 0 { [x0 + a - 1.0, y0, x0 + a + 1.0, y1] } else { [x0, y0 + a - 1.0, x1, y0 + a + 1.0] }) }
        } else { self.mass.push(Mass { r: [x0, y0, x1, y1], z, h }) }
        self.info.area = w * d * (self.nw as f64 + 0.82 * self.mf as f64);
    }
    /// One street front with light courts (start, width, depth) and the places where one roof meets the next.
    fn front(&mut self, a: V2, b: V2, courts: &[(f64, f64, f64)], cuts: &[f64], rank: Rank) {
        let (w, l) = Wall::of(a, b);
        let mut ends: Vec<(f64, Option<(f64, f64)>)> = courts.iter().map(|c| (c.0, Some((c.1, c.2)))).chain(cuts.iter().map(|c| (*c, None))).collect();
        ends.sort_by(|a, b| a.0.total_cmp(&b.0));
        ends.push((l, None));
        let mut low = Side { w, l, bays: vec![], strips: vec![], rank };
        let mut s = 0.0;
        for (e, court) in ends {
            let q = self.side(w.p(s, 0.0), w.p(e, 0.0), (true, true), rank);
            low.bays.extend(q.bays.iter().map(|b| Bay { u0: b.u0 + s, u1: b.u1 + s, ..*b }));
            low.strips.extend(q.strips.iter().map(|b| (b.0 + s, b.1 + s, b.2)));
            self.up.push((q, self.nb, self.nw));
            self.ring.push(w.p(s, 0.0)); self.inner.push(false);
            s = e;
            if let Some((cw, cd)) = court {
                for (p, q) in [((e, 0.0), (e, -cd)), ((e, -cd), (e + cw, -cd)), ((e + cw, -cd), (e + cw, 0.0))] {
                    let q = self.side(w.p(p.0, p.1), w.p(q.0, q.1), (false, false), Rank::Court);
                    self.up.push((q, self.nb, self.nw));
                    self.ring.push(w.p(p.0, p.1)); self.inner.push(true);
                }
                let n = if cw > 4.4 { 2 } else { 1 };
                for i in 0..n { low.bays.push(Bay { u0: e + cw * i as f64 / n as f64, u1: e + cw * (i + 1) as f64 / n as f64, k: Kind::W, s: 0 }) }
                self.courts.push(Court { m: w.along(e), w: cw, d: cd });
                s = e + cw;
            }
        }
        self.low.push(low);
    }
    fn with_courts(&mut self) {
        let (x0, y0, x1, y1) = (self.x0, self.y0, self.x1, self.y1);
        let (w, d) = (x1 - x0, y1 - y0);
        let (z, h) = (zf(self.nw), self.mh);
        let ns = if w < 9.6 && d >= 13.0 { 0 } else if w < 27.0 { 1 } else { 2 };
        let cw = if ns == 1 { cl(w * 0.24, 2.0, 5.2) } else { cl(w * 0.15, 3.4, 5.6) };
        let cd = if ns == 0 { 0.0 } else { cl(d * 0.36, 2.0, 9.5) };
        let pw = (w - cw * ns as f64) / (ns + 1) as f64;
        let s: Vec<(f64, f64, f64)> = (0..ns).map(|i| (pw + i as f64 * (pw + cw), cw, cd)).collect();
        let yc = y0 + cd;
        let back = d - cd;
        let ne = if ns == 0 { if d > 32.0 { 2 } else { 1 } } else if back < 14.5 { 0 } else if back < 32.0 { 1 } else { 2 };
        let ew = cl(back * 0.17, 2.4, 4.6);
        let ed = cl(w * 0.3, 2.0, 6.5);
        let ep = (back - ew * ne as f64) / (ne + 1) as f64;
        let ec: Vec<(f64, f64, f64)> = (0..ne).map(|i| (cd + ep + i as f64 * (ep + ew), ew, ed)).collect();
        self.front([x0, y0], [x1, y0], &s, &[], Rank::Street);
        self.front([x1, y0], [x1, y1], &ec, &vec![cd][..(ns > 0) as usize], Rank::Street);
        self.front([x1, y1], [x0, y1], &[], &[], Rank::Back);
        self.front([x0, y1], [x0, y0], &[], &vec![back][..(ns > 0) as usize], Rank::Back);
        self.ring_low = rect(x0, y0, x1, y1);
        for i in 0..=ns { if ns > 0 { let a = x0 + i as f64 * (pw + cw); self.mass.push(Mass { r: [a, y0, a + pw, yc], z, h }); self.links.push([a, yc - 1.0, a + pw, yc + 1.0]) } }
        if ne == 0 { self.mass.push(Mass { r: [x0, yc, x1, y1], z, h }) }
        else if ns == 0 { // a narrow house: pavilions as wide as the lot, a lower neck between them
            let xe = x1 - ed;
            for i in 0..=ne { let a = y0 + i as f64 * (ep + ew); self.mass.push(Mass { r: [x0, a, x1, a + ep], z, h }); if i < ne { self.links.push([x0, a + ep - 1.0, xe, a + ep + ew + 1.0]) } }
        } else {
            let xe = x1 - ed;
            self.mass.push(Mass { r: [x0, yc, xe, y1], z, h });
            for i in 0..=ne { let a = yc + i as f64 * (ep + ew); self.mass.push(Mass { r: [xe, a, x1, a + ep], z, h }); self.links.push([xe - 1.0, a, xe + 1.0, a + ep]) }
        }
        let open: f64 = self.courts.iter().map(|c| c.w * c.d).sum();
        self.info.area = w * d * self.nb as f64 + (w * d - open) * ((self.nw - self.nb) as f64 + 0.75 * self.mf as f64);
    }
    /// The middle of the longer side stands forward and rises; the wings end in roof gardens.
    fn with_pavilion(&mut self) {
        let (x0, y0, x1, y1) = (self.x0, self.y0, self.x1, self.y1);
        let (w, d) = (x1 - x0, y1 - y0);
        self.wing = (self.nw - if self.nw >= 9 { 2 } else { 1 }).max(self.nb + 1).min(self.nw);
        let deep = d >= w * 0.92;
        let l = if deep { d } else { w };
        // a short lot has one wing, on the street
        let two = l >= 13.5;
        let ml = if two { cl(l * 0.42, 5.4, 17.0) } else { l - cl(l * 0.36, 2.4, 4.6) };
        let a = if two { (l - ml) / 2.0 } else if deep { l - ml } else { 0.0 };
        let j = if w.min(d) < 9.0 { 0.25 } else if w.min(d) < 13.0 { 0.5 } else { 0.85 }; // the wings stand back by this
        // in the frame (s along the longer side, t across): corners as [x, y]
        let p = |s: f64, t: f64| if deep { [x0 + t, y0 + s] } else { [x0 + s, y0 + t] };
        let c = if deep { w } else { d };
        let (b, e) = (a + ml, l);
        let mut ring: Vec<V2> = vec![];
        if deep {
            if a > 0.0 { ring.extend([p(0.0, j), p(0.0, c - j), p(a, c - j)]) }
            ring.extend([p(a, c), p(b, c)]);
            if two { ring.extend([p(b, c - j), p(e, c - j), p(e, j), p(b, j)]) }
            ring.extend([p(b, 0.0), p(a, 0.0)]);
            if a > 0.0 { ring.push(p(a, j)) }
        } else {
            if a > 0.0 { ring.extend([p(0.0, j), p(a, j)]) }
            ring.extend([p(a, 0.0), p(b, 0.0), p(b, j), p(e, j), p(e, c - j), p(b, c - j), p(b, c), p(a, c)]);
            if a > 0.0 { ring.extend([p(a, c - j), p(0.0, c - j)]) }
        }
        let mid = if deep { [x0, y0 + a, x1, y0 + b] } else { [x0 + a, y0, x0 + b, y1] };
        for g in edges(&ring) {
            let q = [g.a[0] + g.d[0] * g.l, g.a[1] + g.d[1] * g.l];
            let c = [(g.a[0] + q[0]) / 2.0, (g.a[1] + q[1]) / 2.0];
            let rank = if g.o[1] < -0.5 || g.o[0] > 0.5 { Rank::Street } else { Rank::Back };
            let s = self.side(g.a, q, (true, true), rank);
            let high = c[0] > mid[0] - 0.01 && c[0] < mid[2] + 0.01 && c[1] > mid[1] - 0.01 && c[1] < mid[3] + 0.01 && g.l > 1.0;
            self.low.push(s.clone());
            self.up.push((s, self.nb, if high { self.nw } else { self.wing }));
        }
        // the middle's walls over the wings
        let mr = rect_of(mid);
        for (i, on) in [(0usize, deep && a > 0.0), (1, !deep), (2, deep && two), (3, !deep && a > 0.0)] {
            if on { let s = self.side(mr[i], mr[(i + 1) % 4], (true, true), if i < 2 { Rank::Street } else { Rank::Back }); self.up.push((s, self.wing, self.nw)) }
        }
        self.inner = vec![false; ring.len()];
        self.ring = ring.clone();
        self.ring_low = ring;
        let wide = (mid[2] - mid[0]).min(mid[3] - mid[1]);
        self.lean = cl(wide * 0.25, 1.0, 2.6);
        self.mh += cl(wide * 0.2, 0.6, 2.2);
        self.mass.push(Mass { r: mid, z: zf(self.nw), h: self.mh });
        if deep { if a > 0.0 { self.terr.push([x0 + j, y0, x1 - j, y0 + a]) } if two { self.terr.push([x0 + j, y0 + b, x1 - j, y1]) } }
        else { self.terr.push([x0 + b, y0 + j, x1, y1 - j]); if a > 0.0 { self.terr.push([x0, y0 + j, x0 + a, y1 - j]) } }
        self.info.area = w * d * self.wing as f64 + ml * c * ((self.nw - self.wing) as f64 + 0.72 * self.mf as f64);
    }
}

// ==================================================================== pieces
impl B<'_> {
    #[allow(clippy::too_many_arguments)]
    fn bx(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, skip: &str) {
        self.m.obox(mat, w.at((u0 + u1) / 2.0, (o0 + o1) / 2.0, z0), [w.d[0], w.d[1], 0.0], [-w.o[0], -w.o[1], 0.0], Z, u1 - u0, o1 - o0, z1 - z0, skip)
    }
    #[allow(clippy::too_many_arguments)]
    fn q(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        if u1 - u0 < 1e-3 || z1 - z0 < 1e-3 { return }
        self.m.quad_uv(mat, w.at(u0, o, z0), w.at(u1, o, z0), w.at(u1, o, z1), w.at(u0, o, z1), [[u0, z0], [u1, z0], [u1, z1], [u0, z1]], [0.0; 2])
    }
    /// glass whose measures keep the game's own floor line and mullions under ours
    #[allow(clippy::too_many_arguments)]
    fn gl(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) {
        self.m.quad_uv(mat, w.at(u0, o, z0), w.at(u1, o, z0), w.at(u1, o, z1), w.at(u0, o, z1), [[0.1, 0.8], [1.4, 0.8], [1.4, 3.5], [0.1, 3.5]], [1.5, 99.0])
    }
    fn glp(&mut self, mat: &str, p: &[V3]) { let uv: Vec<V2> = p.iter().enumerate().map(|(i, _)| [0.2 + (i % 3) as f64 * 0.4, 0.9 + (i % 4) as f64 * 0.6]).collect(); self.m.poly_uv(mat, p, &uv, [1.5, 99.0]) }
    /// the inside faces of an opening
    #[allow(clippy::too_many_arguments)]
    fn jamb(&mut self, w: &Wall, mat: &str, a: f64, b: f64, dp: f64, z0: f64, z1: f64, sill: bool) {
        let p = |u: f64, o: f64, z: f64| w.at(u, o, z);
        self.m.quad(mat, p(a, 0.0, z0), p(a, -dp, z0), p(a, -dp, z1), p(a, 0.0, z1));
        self.m.quad(mat, p(b, -dp, z0), p(b, 0.0, z0), p(b, 0.0, z1), p(b, -dp, z1));
        if self.m.near() { self.m.quad(mat, p(a, -dp, z1), p(b, -dp, z1), p(b, 0.0, z1), p(a, 0.0, z1)) }
        if sill { self.m.quad(mat, p(a, 0.0, z0), p(b, 0.0, z0), p(b, -dp, z0), p(a, -dp, z0)) }
    }
    /// A moulding along a line: `prof` runs (out, height) from its foot up and back to the wall.
    fn mould(&mut self, mat: &str, path: &[V2], closed: bool, prof: &[V2], k: &dyn Fn(usize) -> f64) { self.mould_lid(mat, mat, path, closed, prof, k) }
    /// the same with another material on top
    fn mould_lid(&mut self, mat: &str, lid: &str, path: &[V2], closed: bool, prof: &[V2], k: &dyn Fn(usize) -> f64) {
        let n = path.len();
        let rings: Vec<Vec<V2>> = prof.iter().map(|p| offset(path, closed, p[0], k)).collect();
        for (i, w) in rings.windows(2).enumerate() {
            let (za, zb) = (prof[i][1], prof[i + 1][1]);
            let mat = if i + 2 == prof.len() { lid } else { mat };
            for a in 0..if closed { n } else { n - 1 } {
                let b = (a + 1) % n;
                let l = (path[b][0] - path[a][0]).hypot(path[b][1] - path[a][1]);
                self.m.quad_uv(mat, at(w[0][a], za), at(w[0][b], za), at(w[1][b], zb), at(w[1][a], zb), [[0.0, za], [l, za], [l, zb], [0.0, zb]], [0.0; 2]);
            }
        }
    }
    fn revolve(&mut self, mat: &str, c: V2, prof: &[V2], n: usize, turn: f64) {
        for w in prof.windows(2) {
            let r = |q: V2, i: usize| { let a = 2.0 * PI * (i as f64 + turn) / n as f64; [c[0] + a.cos() * q[0], c[1] + a.sin() * q[0], q[1]] };
            for i in 0..n {
                if w[1][0] < 1e-3 { self.m.poly(mat, &[r(w[0], i), r(w[0], i + 1), r(w[1], i)]) }
                else if w[0][0] < 1e-3 { self.m.poly(mat, &[r(w[0], i), r(w[1], i + 1), r(w[1], i)]) }
                else { self.m.quad(mat, r(w[0], i), r(w[0], i + 1), r(w[1], i + 1), r(w[1], i)) }
            }
        }
    }
    /// a square bar from p to q
    fn bar(&mut self, mat: &str, p: V3, q: V3, t: f64) {
        let d = sub(q, p);
        let l = dot(d, d).sqrt();
        if l < 1e-3 { return }
        let z = norm(d);
        let x = norm(if z[2].abs() > 0.95 { [1.0, 0.0, 0.0] } else { cross([0.0, 0.0, 1.0], z) });
        let y = cross(z, x);
        self.m.obox(mat, p, x, y, z, t, t, l, "b");
    }
    fn flat(&mut self, mat: &str, r: [f64; 4], z: f64) { self.m.quad_uv(mat, [r[0], r[1], z], [r[2], r[1], z], [r[2], r[3], z], [r[0], r[3], z], [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]], [0.0; 2]) }
    /// a clipped ball, a cone or a shrub of leaves: rings (share of r, share of h)
    #[allow(clippy::too_many_arguments)]
    fn leaves(&mut self, mat: &str, c: V3, r: f64, h: f64, rings: &[V2], rough: f64) {
        let (n, mut t) = (self.m.pick(if r < 0.6 { 6 } else { 7 }, 5, 4), Dice::at(c));
        let rings: Vec<V2> = if self.m.near() { rings.to_vec() } else { vec![rings[0], rings[rings.len() / 2], rings[rings.len() - 1]] };
        let g = if self.m.near() { 1.0 } else { 1.08 };
        let ring: Vec<Vec<V3>> = rings.iter().enumerate().map(|(k, q)| (0..n).map(|i| {
            let _ = k; let a = 2.0 * PI * i as f64 / n as f64;
            let f = r * q[0] * g * t.u(1.0 - rough, 1.0 + rough);
            [c[0] + a.cos() * f, c[1] + a.sin() * f, c[2] + h * q[1]]
        }).collect()).collect();
        for p in ring.windows(2) { for i in 0..n { let j = (i + 1) % n; self.m.quad(mat, p[0][i], p[0][j], p[1][j], p[1][i]) } }
        self.m.poly(mat, &ring[ring.len() - 1]);
        if self.m.near() && (r >= 0.5 || mat == "Green") && rough < 0.14 { let r: Vec<V3> = ring[0].iter().rev().copied().collect(); self.m.poly(mat, &r) }
    }
    /// close enough for every edge of a window: not at the back, not high up on a big building
    fn rich(&self) -> bool { self.m.near() && !self.cheap }
    /// windows drawn flat on the wall
    fn flush(&self) -> bool { self.m.l == 1 && (self.many > 330.0 || self.cheap) }
    /// a stone or iron rail between two points of a wall frame
    #[allow(clippy::too_many_arguments)]
    fn balustrade(&mut self, w: &Wall, u0: f64, u1: f64, o: f64, z: f64, h: f64) {
        let l = u1 - u0;
        if l < 0.3 { return }
        if !self.m.near() { self.bx(w, "Trim", u0, u1, o - 0.11, o + 0.11, z, z + h, "b"); return }
        self.bx(w, "Trim", u0, u1, o - 0.13, o + 0.13, z, z + 0.16, "b");
        self.bx(w, "Trim", u0, u1, o - 0.15, o + 0.15, z + h - 0.16, z + h, "");
        let k = (l / 2.6).round().max(1.0) as usize;
        for i in 0..k {
            let (a, b) = (u0 + l * i as f64 / k as f64, u0 + l * (i + 1) as f64 / k as f64);
            self.bx(w, "Trim", a + 0.01, a + 0.4, o - 0.125, o + 0.125, z + 0.16, z + h - 0.16, "bt");
            if i + 1 == k { self.bx(w, "Trim", b - 0.4, b - 0.01, o - 0.125, o + 0.125, z + 0.16, z + h - 0.16, "bt") }
            let (p, q) = (a + 0.4, if i + 1 == k { b - 0.4 } else { b });
            let (step, e) = if z > 12.0 { (0.42, 0.085) } else { (0.32, 0.07) };
            let n = ((q - p) / step).floor().max(0.0) as usize;
            for j in 0..n { let u = p + (q - p) * (j as f64 + 0.5) / n as f64; self.bx(w, "Trim", u - e, u + e, o - 0.07, o + 0.07, z + 0.16, z + h - 0.16, "bt") }
        }
    }
    /// An iron rail along a line of points, looking outward on its right hand. From afar one face in the colour of bars and gaps.
    fn iron(&mut self, path: &[V2], z: f64, h: f64) {
        for p in path.windows(2) {
            let (w, l) = Wall::of(p[0], p[1]);
            if !self.m.near() { self.q(&w, "Veil", 0.0, l, 0.0, z, z + h); let v = Wall::of(p[1], p[0]).0; self.q(&v, "Veil", 0.0, l, 0.0, z, z + h); continue }
            let round = path.len() > 6;
            self.bx(&w, "Iron", -0.02, l + 0.02, -0.04, 0.04, z + h - 0.09, z + h, if round { "bklr" } else { "b" });
            if self.many < 900.0 { self.bx(&w, "Iron", 0.0, l, -0.03, 0.03, z + 0.04, z + 0.12, if round { "bklr" } else { "bk" }) }
            let n = (l / if self.many > 900.0 { 0.62 } else if self.many > 330.0 { 0.42 } else { 0.24 }).round().max(1.0) as usize;
            for i in 0..n { let u = l * (i as f64 + 0.5) / n as f64; let e = if self.many > 330.0 { 0.05 } else { 0.033 }; self.q(&w, "Iron", u - e, u + e, 0.0, z + 0.12, z + h - 0.09) }
            // (the ornament only where somebody can come near it)
            if self.many > 480.0 && z > 14.0 { continue }
            self.m.close_up(|m| {
                let mut b = |u0: f64, u1: f64, z0: f64, z1: f64| m.quad("Iron", w.at(u0, 0.012, z0), w.at(u1, 0.012, z0), w.at(u1, 0.012, z1), w.at(u0, 0.012, z1));
                b(0.0, l, z + h * 0.62, z + h * 0.62 + 0.05);
                let k = (l / 0.46).round().max(1.0) as usize;
                for i in 0..k { let u = l * (i as f64 + 0.5) / k as f64; b(u - 0.14, u + 0.14, z + h * 0.34, z + h * 0.34 + 0.06) }
            });
        }
    }
}

// ==================================================================== walls
/// how a window is dressed
#[derive(Clone, Copy, PartialEq)]
enum Dress { Bare, Plain, Noble, Attic, Base }

impl B<'_> {
    /// the first floor of the top storey between belt and cornice, if the wall is high enough to have one
    fn attic(&self, f1: usize) -> usize { if f1 >= self.nb + 3 { f1 - 1 } else { f1 } }
    fn balcony(&self, b: &Bay, f: usize, top: usize) -> bool {
        let n = top - self.nb.min(top);
        // (a high wall gets them in rows, three storeys apart: a rhythm, not a net)
        match self.mode { 0 if n <= 6 => b.s == 0, 0 | 1 => (f - self.nb) % if n <= 6 { 2 } else { 3 } == 0, _ => f == self.nb || f + 1 == top }
    }
    fn walls(&mut self) {
        for s in self.low.clone() { if self.nb > 1 { self.stretch(&s, 1, self.nb, "Base") } }
        for (s, f0, f1) in self.up.clone() {
            // (the middle of shape 3 has its top storey under its own eaves, the wings under theirs)
            let fa = self.attic(f1);
            if fa > f0 { self.stretch(&s, f0, fa, "Wall") }
            if f1 > fa { self.stretch(&s, fa.max(f0), f1, "Base") }
        }
    }
    fn stretch(&mut self, s: &Side, f0: usize, f1: usize, mat: &str) {
        let (w, z0, z1) = (s.w, zf(f0), zf(f1));
        let attic = mat == "Base" && f0 >= self.nb;
        if self.m.l == 2 { self.q(&w, mat, 0.0, s.l, 0.0, z0, z1) }
        let street = s.rank == Rank::Street;
        self.cheap = !street || (self.many > 330.0 && f0 >= self.nb);
        for (a, b, quoins) in s.strips.clone() {
            if self.m.mid() { self.q(&w, mat, a, b, 0.0, z0, z1) }
            if f0 < self.nb && street { self.joints(&w, a, b, z0 + 0.2, z1 - 0.3) }
            if quoins && s.rank != Rank::Court { self.quoins(&w, a, b, z0, z1, mat == "Base", a < 0.01, b > s.l - 0.01) }
        }
        for b in s.bays.clone() {
            let c = b.mid();
            if b.k == Kind::B && mat == "Wall" && f1 > f0 {
                if self.m.mid() { self.q(&w, mat, b.u0, b.u1, 0.0, z0, z1) }
                self.oriel(&w, &b, f0, f1);
                continue;
            }
            let hw = if b.k == Kind::B { cl(b.w() * 0.31, 0.8, 1.25) } else { b.half() };
            if self.m.l == 2 {
                let (a, k) = (zf(f0) + 0.6, if attic { 0.62 } else { 0.35 });
                self.q(&w, if mat == "Base" { "WinFar2" } else if s.rank == Rank::Street { if w.o[0] > 0.9 { "WinSide" } else { "WinFar" } } else { "WinBack" }, c - hw - 0.22, c + hw + 0.22, 0.05, a, z1 - k);
                continue;
            }
            let flush = self.flush();
            if flush { self.q(&w, mat, b.u0, b.u1, 0.0, z0, z1) } else { self.q(&w, mat, b.u0, c - hw, 0.0, z0, z1); self.q(&w, mat, c + hw, b.u1, 0.0, z0, z1) }
            if f0 < self.nb && street { self.joints(&w, b.u0, c - hw, z0 + 0.2, z1 - 0.3); self.joints(&w, c + hw, b.u1, z0 + 0.2, z1 - 0.3) }
            let mut z = z0;
            for f in f0..f1 {
                let bal = street && mat == "Wall" && self.balcony(&b, f, f1);
                let base = zf(f);
                let (a, t) = (base + if bal { 0.16 } else if attic { 0.95 } else { 0.8 }, base + if attic { 2.55 } else { 2.85 });
                if !flush { self.q(&w, mat, c - hw, c + hw, 0.0, z, a) }
                let d = if !street { Dress::Bare } else if attic { Dress::Attic } else if mat == "Base" { Dress::Base } else if f == f0 && f1 - f0 > 2 { Dress::Noble } else { Dress::Plain };
                self.window(&w, c, hw, a, t, d, mat);
                if bal { self.small_balcony(&w, c, hw + 0.42, base + 0.12, 0.62) }
                z = t;
            }
            if !flush { self.q(&w, mat, c - hw, c + hw, 0.0, z, z1) }
        }
        self.cheap = false;
    }
    /// What fills an opening and what frames it.
    #[allow(clippy::too_many_arguments)]
    fn window(&mut self, w: &Wall, c: f64, hw: f64, z0: f64, z1: f64, d: Dress, mat: &str) {
        let (a, b) = (c - hw, c + hw);
        let near = self.rich();
        let k = if near { "k" } else { "klrb" };
        if self.flush() {
            self.gl(w, "Glass", a + 0.13, b - 0.13, 0.03, z0 + 0.14, z1 - 0.1);
            let mut t = Dice::at([w.at(a, 0.0, 0.0)[0], w.at(a, 0.0, 0.0)[1], z0]);
            if t.f() < 0.42 { let k = (z1 - z0) * t.u(0.14, 0.42) * 0.8; self.q(w, "Blind", a + 0.14, b - 0.14, 0.045, z1 - k, z1 - 0.1) }
            let z = z0 + (z1 - z0) * 0.56; self.q(w, "Sash", a + 0.13, b - 0.13, 0.055, z - 0.09, z + 0.09);
            self.q(w, "Trim", a - 0.15, b + 0.15, 0.06, z1 + 0.05, z1 + 0.27);
            return;
        }
        self.jamb(w, mat, a, b, REC, z0, z1, !near);
        if !near && self.many > 480.0 {
            self.gl(w, "Glass", a, b, -REC, z0, z1);
            let z = z0 + (z1 - z0) * 0.56; self.q(w, "Sash", a, b, 0.03 - REC, z - 0.07, z + 0.07);
            self.q(w, "Trim", a - 0.15, b + 0.15, 0.06, z1, z1 + 0.32);
            return;
        }
        self.sash(w, a, b, -REC, z0, z1);
        if near || d == Dress::Noble { self.bx(w, "Trim", a - 0.16, b + 0.16, -REC, 0.13, z0 - 0.15, z0, if near { "k" } else { "klr" }) } else if self.m.l == 1 { self.q(w, "Trim", a - 0.2, b + 0.2, 0.1, z0 - 0.26, z0 + 0.02) }
        if d == Dress::Bare { self.bx(w, "Trim", a - 0.1, b + 0.1, 0.0, 0.06, z1, z1 + 0.28, k); return }
        // jambs, lintel and keystone
        let (j, p) = if d == Dress::Base { (0.0, 0.08) } else { (0.2, 0.09) };
        if j > 0.0 { let g = if near { 0.0 } else { 0.08 }; for (u, v) in [(a - j - g, a), (b, b + j + g)] { self.bx(w, "Trim", u, v, 0.0, p, z0 - g, z1, if near { "kbt" } else { "klrbt" }) } }
        let lh = 0.34;
        self.bx(w, "Trim", a - j - 0.06, b + j + 0.06, 0.0, p + 0.03, z1, z1 + lh, if near { "klr" } else { k });
        if near && d != Dress::Plain { self.bx(w, "Trim", c - 0.13, c + 0.13, 0.0, p + 0.12, z1 - 0.05, z1 + lh + 0.08, "k") }
        if d == Dress::Noble { // a hood on two brackets
            self.bx(w, "Trim", a - j - 0.2, b + j + 0.2, 0.0, 0.42, z1 + lh, z1 + lh + 0.16, "k");
            if near { for u in [a - j / 2.0, b + j / 2.0] { self.bx(w, "Trim", u - 0.1, u + 0.1, 0.0, 0.32, z1 + 0.02, z1 + lh, "kt") } }
            let g = [w.at(a - j - 0.1, 0.3, z1 + lh + 0.16), w.at(b + j + 0.1, 0.3, z1 + lh + 0.16), w.at(c, 0.3, z1 + lh + 0.52)];
            self.m.poly("Trim", &g);
            let r = [w.at(a - j - 0.1, 0.0, z1 + lh + 0.16), w.at(b + j + 0.1, 0.0, z1 + lh + 0.16), w.at(c, 0.0, z1 + lh + 0.52)];
            self.m.quad("Trim", g[2], g[1], r[1], r[2]);
            self.m.quad("Trim", g[0], g[2], r[2], r[0]);
        }
    }
    /// Glass, blind and sash bars between a and b, `o` out of the wall.
    fn sash(&mut self, w: &Wall, a: f64, b: f64, o: f64, z0: f64, z1: f64) {
        self.gl(w, "Glass", a, b, o, z0, z1);
        let mut t = Dice::at([w.at(a, 0.0, 0.0)[0], w.at(a, 0.0, 0.0)[1], z0]);
        let h = z1 - z0;
        if t.f() < 0.42 { let k = h * t.u(0.14, 0.42); self.q(w, "Blind", a, b, o + 0.012, z1 - k, z1) }
        let (f, near) = (if self.rich() { 0.075 } else if self.m.near() { 0.1 } else { 0.16 }, self.rich());
        let o = o + 0.03;
        if near || b - a > 1.1 { self.q(w, "Sash", a, a + f, o, z0, z1); self.q(w, "Sash", b - f, b, o, z0, z1) }
        if near { self.q(w, "Sash", a + f, b - f, o, z0, z0 + 0.1); self.q(w, "Sash", a + f, b - f, o, z1 - f, z1) }
        let n = ((b - a) / 0.95).round().max(1.0) as usize;
        for i in 1..n { let u = a + (b - a) * i as f64 / n as f64; self.q(w, "Sash", u - 0.05, u + 0.05, o + 0.005, z0, z1) }
        let z = z0 + h * 0.56;
        if near { self.bx(w, "Sash", a + f, b - f, o - 0.02, o + 0.04, z - 0.045, z + 0.045, "klr") } else { self.q(w, "Sash", a + f, b - f, o, z - 0.07, z + 0.07); self.q(w, "Sash", a + f, b - f, o, z0, z0 + 0.13) }
    }
    fn small_balcony(&mut self, w: &Wall, c: f64, h: f64, z: f64, dp: f64) {
        self.bx(w, "Trim", c - h, c + h, 0.0, dp, z - 0.2, z, if self.rich() { "k" } else { "kb" });
        if self.rich() { for u in [c - h + 0.28, c + h - 0.28] { self.bx(w, "Trim", u - 0.09, u + 0.09, 0.0, dp - 0.18, z - 0.52, z - 0.2, "kt") } }
        let i = 0.06;
        if self.m.mid() { self.iron(&[w.p(c - h + i, 0.0), w.p(c - h + i, dp - i), w.p(c + h - i, dp - i), w.p(c + h - i, 0.0)], z, 0.92) }
    }
    /// long and short blocks at a corner or beside a break
    #[allow(clippy::too_many_arguments)]
    fn quoins(&mut self, w: &Wall, a: f64, b: f64, z0: f64, z1: f64, base: bool, l: bool, r: bool) {
        if self.m.l == 2 { if !base { let k = (b - a) * 0.2; self.q(w, "Trim", a + if l { 0.0 } else { k }, b - if r { 0.0 } else { k }, 0.05, z0, z1) } return }
        if self.flush() { if !base { self.q(w, "Trim", if l { a } else { a + (b - a) * 0.17 }, if r { b } else { b - (b - a) * 0.17 }, 0.05, z0, z1) } return }
        let n = ((z1 - z0) / if self.many > 900.0 { 1.2 } else if self.many > 330.0 { 0.86 } else { FL / 5.0 }).round().max(2.0) as usize;
        let hh = (z1 - z0) / n as f64;
        let near = self.rich();
        if base && f64::abs(z0 - GH) < 0.01 && z0 < zf(self.nb) - 0.1 { return }
        // (the storey under the eaves has a plain pilaster where the wall below has quoins)
        if base { if near { self.bx(w, "Trim", if l { a - 0.08 } else { a + (b - a) * 0.17 }, if r { b + 0.08 } else { b - (b - a) * 0.17 }, 0.0, 0.08, z0 + 0.16, z1 - 0.6, if l { "klb" } else { "kb" }) } return }
        let p = 0.09;
        let g = if near { 0.05 } else { 0.0 };
        for i in 0..n {
            let k = if i % 2 == 0 { 0.0 } else { (b - a) * 0.34 };
            let (u, v) = (if l { a - p } else { a + k }, if r { b + p } else { b - k });
            let (za, zb) = (z0 + hh * i as f64 + g / 2.0, z0 + hh * (i + 1) as f64 - g / 2.0);
            if near { self.bx(w, "Trim", u, v, 0.0, p, za, zb, if l { "kl" } else if r || za < 11.0 { "k" } else { "kb" }) } else { self.bx(w, "Trim", u, v, 0.0, p, za, zb, "ktb") }
        }
    }
    /// A stack of bay windows in metal, from floor f0 up to f1.
    fn oriel(&mut self, w: &Wall, b: &Bay, f0: usize, f1: usize) {
        let (c, h) = (b.mid(), (b.w() / 2.0 - 0.32).min(1.55));
        let (pr, s) = (0.78, h * 0.42);
        let pts = [[c - h, 0.0], [c - h + s, pr], [c + h - s, pr], [c + h, 0.0]];
        let path: Vec<V2> = pts.iter().map(|p| w.p(p[0], p[1])).collect();
        let (z0, z1) = (zf(f0) + 0.18, zf(f1) - 0.12);
        let near = self.rich();
        // stone jambs beside it
        for (u, v) in [(c - h - 0.24, c - h), (c + h, c + h + 0.24)] { if self.m.l == 2 { self.q(w, "Trim", u, v, 0.1, z0, z1) } else { self.bx(w, "Trim", u, v, 0.0, 0.1, z0, z1, if near { "kb" } else { "klrb" }) } }
        for i in 0..3 {
            let (f, l) = Wall::of(path[i], path[i + 1]);
            if self.m.l == 2 { self.q(&f, if w.o[0] > 0.9 { "BaySide" } else { "BayFar" }, 0.0, l, 0.0, z0, z1); continue }
            self.q(&f, "Metal", 0.0, l, 0.0, z0, zf(f0) + 0.72);
            for k in f0..f1 {
                let (a, t) = (zf(k) + 0.72, zf(k) + 2.92);
                let top = if k + 1 < f1 { zf(k + 1) + 0.72 } else { z1 };
                self.q(&f, "Metal", 0.0, l, 0.0, t, top);
                let e = if i == 1 { 0.11 } else { 0.08 };
                if near {
                    self.gl(&f, "Glass", 0.0, l, -0.07, a, t);
                    for (u, v) in [(0.0, e), (l - e, l)] { self.bx(&f, "Metal", u, v, -0.07, 0.03, a, t, "kbt") }
                    let n = (l / 0.72).round().max(1.0) as usize;
                    for j in 1..n { let u = l * j as f64 / n as f64; self.bx(&f, "Metal", u - 0.04, u + 0.04, -0.07, 0.02, a, t, "kbt") }
                    self.bx(&f, "Metal", e, l - e, -0.07, 0.0, a + 1.55, a + 1.63, "klr");
                    // a panel under the windows
                    self.bx(&f, "Metal2", 0.14, l - 0.14, 0.0, 0.035, if k + 1 < f1 { t + 0.36 } else { t }, if k + 1 < f1 { top - 0.18 } else { t }, "k");
                    let mut q = Dice::at(f.at(0.0, 0.0, a));
                    if q.f() < 0.35 { let h = q.u(0.3, 0.8); self.q(&f, "Blind", e, l - e, -0.055, t - h, t) }
                } else { self.q(&f, "Metal", 0.0, e + 0.02, 0.0, a, t); self.q(&f, "Metal", l - e - 0.02, l, 0.0, a, t); self.gl(&f, "Glass", e + 0.02, l - e - 0.02, 0.0, a, t) }
            }
        }
        if near { for k in f0..f1 { let t = zf(k) + 2.92; self.mould("Metal", &path, false, &[[0.0, t], [0.1, t + 0.06], [0.1, t + 0.18], [0.0, t + 0.24]], &|_| 1.0); let a = zf(k) + 0.72; self.mould("Metal", &path, false, &[[0.0, a - 0.1], [0.07, a - 0.1], [0.07, a], [-0.07, a]], &|_| 1.0) } }
        // foot and lid
        let foot: Vec<V3> = path.iter().rev().map(|p| at(*p, z0)).collect();
        if near { self.m.poly("Metal", &foot) }
        let lid: Vec<V3> = path.iter().map(|p| at(*p, z1)).collect();
        self.m.poly("Metal", &lid);
    }
    // ---------------------------------------------------------------- belts and cornices
    /// The lines a moulding follows round the building: whole, or in pieces between the turrets.
    fn runs(&self, low: bool) -> Vec<(Vec<V2>, bool)> {
        if self.turrets.is_empty() { return vec![(if low { self.ring_low.clone() } else { self.ring.clone() }, true)] }
        let mut out = vec![];
        let mut cur: Vec<V2> = vec![];
        let c = [[self.x1, self.y0], [self.x1, self.y1], [self.x0, self.y1], [self.x0, self.y0]];
        for (i, k) in [1usize, 2, 3, 0].into_iter().enumerate() {
            let s = &self.low[k];
            if cur.is_empty() { cur.push(s.w.p(-0.3, 0.0)) }
            let end = c[(i + 1) % 4];
            if self.turrets.iter().any(|t| (t.c[0] - end[0]).hypot(t.c[1] - end[1]) < t.r) { cur.push(s.w.p(s.l + 0.3, 0.0)); out.push((std::mem::take(&mut cur), false)) } else { cur.push(end) }
        }
        out
    }
    fn arc(t: &Turret, r: f64, from: f64, to: f64, n: usize) -> Vec<V2> { (0..=n).map(|i| { let a = (from + (to - from) * i as f64 / n as f64).to_radians(); [t.c[0] + a.cos() * r, t.c[1] + a.sin() * r] }).collect() }
    fn belts(&mut self) {
        let cut = |i: &[bool], c: bool| { let v = i.to_vec(); move |k: usize| if c && *v.get(k).unwrap_or(&false) { 0.4 } else { 1.0 } };
        let (z, za, zc) = (zf(self.nb), zf(self.nw - 1), zf(self.nw));
        for (p, c) in self.runs(true) {
            let prof = self.belt(z, 0.46);
            self.mould("Trim", &p, c, &prof, &|_| 1.0);
            // over the ground floor
            if self.nb > 1 && self.m.mid() { let q = self.belt(GH - 0.06, 0.2); self.mould("Trim", &p, c, &q, &|_| 1.0) }
        }
        let k = cut(&self.inner, true);
        if self.wing < self.nw {
            let q = self.cornice(zf(self.wing), self.eave * 0.8);
            let ring = self.ring.clone();
            self.mould("Trim", &ring, true, &q, &|_| 1.0);
            if self.attic(self.wing) < self.wing { let q = self.belt(zf(self.wing - 1), 0.5); self.mould("Trim", &ring, true, &q, &|_| 1.0) }
            let r = rect_of(self.mass[0].r);
            let q = self.cornice(zc, self.eave);
            self.mould_lid("Trim", "Trim", &r, true, &q, &|_| 1.0);
            if self.attic(self.nw) < self.nw && self.nw - 1 > self.wing { let q = self.belt(za, 0.42); self.mould("Trim", &r, true, &q, &|_| 1.0) }
        } else {
            for (p, c) in self.runs(false) {
                let q = self.cornice(zc, self.eave);
                self.mould_lid("Trim", "Trim", &p, c, &q, &|i| if c { k(i) } else { 1.0 });
                if self.attic(self.nw) < self.nw { let q = self.belt(za, 0.72); self.mould("Trim", &p, c, &q, &|i| if c { k(i) } else { 1.0 }) }
            }
        }
        if self.m.l == 1 && self.wing == self.nw {
            for (s, _, f1) in self.up.clone() {
                let fa = self.attic(f1);
                if s.rank == Rank::Street && s.l >= 1.75 && fa < f1 { let q = [s.w.p(0.1, 0.62), s.w.p(s.l - 0.1, 0.62)]; self.iron(&q, zf(fa) + 0.16, 0.8) }
            }
        }
        if !self.m.near() { return }
        // brackets under the cornice, consoles and an iron rail at the belt below it
        for (s, _, f1) in self.up.clone() {
            if s.rank == Rank::Court || s.l < 1.75 { continue }
            let (top, reach) = (zf(f1), if f1 == self.nw { self.eave * 0.72 } else { self.eave * 0.54 });
            if s.rank == Rank::Street || (f1 == self.nw && self.many < 330.0) {
                let n = (s.l / if self.many > 330.0 { 1.35 } else { 0.95 }).round().max(1.0) as usize;
                for i in 0..n { let u = s.l * (i as f64 + 0.5) / n as f64; self.bx(&s.w, "Trim", u - 0.12, u + 0.12, 0.08, reach, top - 0.62, top - 0.28, "kt") }
            }
            let fa = self.attic(f1);
            if s.rank == Rank::Street && fa < f1 && self.wing == self.nw {
                let n = s.bays.len();
                for i in 0..=n { let u = if i == 0 { s.bays[0].u0 } else { s.bays[i - 1].u1 }; self.bx(&s.w, "Trim", u - 0.14, u + 0.14, 0.0, 0.5, zf(fa) - 0.75, zf(fa) - 0.12, "kt") }
                let q = [s.w.p(0.1, 0.62), s.w.p(s.l - 0.1, 0.62)];
                self.iron(&q, zf(fa) + 0.16, 0.8);
            }
        }
    }
    /// the same for a turret, where every step counts eighteen times
    fn hoop(&self, z: f64, o: f64, cornice: bool) -> Vec<V2> {
        if cornice { self.m.pick(vec![[0.0, z - 0.85], [0.09, z - 0.6], [0.09, z - 0.3], [o * 0.86, z - 0.22], [o, z + 0.0], [o, z + 0.12], [-0.3, z + 0.24]], vec![[0.0, z - 0.7], [o * 0.9, z - 0.25], [o, z + 0.12], [-0.3, z + 0.24]], vec![[0.0, z - 0.7], [o, z + 0.02], [-0.3, z + 0.24]]) }
        else { self.m.pick(vec![[0.0, z - 0.3], [o * 0.8, z - 0.06], [o, z + 0.0], [o, z + 0.12], [-0.02, z + 0.18]], vec![[0.0, z - 0.26], [o, z], [o, z + 0.12], [-0.02, z + 0.18]], vec![[0.0, z - 0.26], [o, z + 0.02], [-0.02, z + 0.18]]) }
    }
    fn belt(&self, z: f64, o: f64) -> Vec<V2> {
        self.m.pick(vec![[0.0, z - 0.34], [0.08, z - 0.34], [0.1, z - 0.16], [o * 0.75, z - 0.06], [o, z - 0.02], [o, z + 0.12], [-0.02, z + 0.18]], vec![[0.0, z - 0.3], [o, z - 0.04], [o, z + 0.12], [-0.02, z + 0.18]], vec![[0.0, z - 0.26], [o, z + 0.02], [-0.02, z + 0.18]])
    }
    fn cornice(&self, z: f64, o: f64) -> Vec<V2> {
        self.m.pick(vec![[0.0, z - 0.85], [0.1, z - 0.85], [0.1, z - 0.64], [0.06, z - 0.62], [0.06, z - 0.32], [o * 0.82, z - 0.27], [o * 0.86, z - 0.08], [o, z + 0.02], [o, z + 0.12], [-0.3, z + 0.24]],
            vec![[0.0, z - 0.8], [0.1, z - 0.62], [0.1, z - 0.32], [o * 0.84, z - 0.27], [o, z + 0.02], [o, z + 0.12], [-0.3, z + 0.24]], vec![[0.0, z - 0.7], [o * 0.9, z - 0.27], [o, z + 0.12], [-0.3, z + 0.24]])
    }
}

// ==================================================================== roofs
impl B<'_> {
    /// how far the mansard has leaned in at height z over the eaves
    fn ins(&self, z: f64) -> f64 { 0.14 + (self.lean - 0.14) * (z / self.mh).clamp(0.0, 1.0).powf(self.bend) }
    fn slope(&mut self, r: [f64; 4], z: f64, h: f64, hips: bool) {
        let ts: Vec<f64> = self.m.pick(vec![0.0, 0.3, 0.55, 0.78, 1.0], vec![0.0, 0.3, 0.55, 1.0], vec![0.0, 0.62, 1.0]);
        let ring = |b: &B, t: f64| { let i = b.ins(h * t); rect(r[0] + i, r[1] + i, r[2] - i, r[3] - i) };
        for w in ts.windows(2) { let (a, b) = (ring(self, w[0]), ring(self, w[1])); let (za, zb) = (z + 0.2 + (h - 0.2) * w[0], z + 0.2 + (h - 0.2) * w[1]); self.m.loft(if self.m.mid() && w[0] > 0.29 && w[1] < 0.6 { "Roof2" } else { "Roof" }, &a, &b, za, zb);
            if hips && self.m.mid() { for k in 0..4 { self.bar("Metal", at(a[k], za), at(b[k], zb), 0.3) } } }
        if self.m.near() { // courses of darker slate, one band between the storeys
            let t = self.hb / self.mh;
            if self.mf > 1 && h > self.hb + 0.5 { let i = self.ins(self.hb); let q = rect(r[0] + i, r[1] + i, r[2] - i, r[3] - i); let zz = z + 0.2 + (h - 0.2) * t; self.mould("Metal", &q, true, &[[-0.05, zz - 0.1], [0.1, zz - 0.06], [0.1, zz + 0.06], [-0.1, zz + 0.12]], &|_| 1.0) }
        }
    }
    fn roofs(&mut self) {
        let two = self.mf > 1;
        for q in self.links.clone() {
            // the lower storey runs on between two pavilions
            let r = if self.mass.len() == self.links.len() + 1 && self.lot.shape == 2 && q[3] - q[1] > 2.1 && self.courts.iter().all(|c| c.m.d[0] < 0.5) { [q[0], q[1] - 0.8, q[2], q[3] + 0.8] } else if q[3] - q[1] < 2.1 && q[3] - q[1] > 1.9 { [q[0], q[1] - 0.8, q[2], q[3] + 0.8] } else { [q[0] - 0.8, q[1], q[2] + 0.8, q[3]] };
            let z = zf(self.nw);
            let hb = if two { self.hb } else { self.mh * 0.62 };
            self.slope(r, z, hb, false);
            let i = self.ins(hb);
            self.flat("Lead", [r[0] + i, r[1] + i, r[2] - i, r[3] - i], z + hb);
        }
        for k in self.mass.clone() { self.crown(k) }
        let stacks: Vec<(f64, f64, f64, f64)> = self.mass.iter().flat_map(|k| self.stacks(*k).1).collect();
        if two && self.lot.shape == 2 && self.m.mid() { for k in self.mass.clone() {
            let p = rect_of(k.r);
            for i in 0..2 { // (south and east)
                let (w, l) = Wall::of(p[i], p[(i + 1) % 4]);
                let c = w.p(l / 2.0, 0.6);
                if c[0] > self.x1 || c[1] < self.y0 { continue }
                let t = self.ins(self.mh * 0.8) + 1.3;
                let n = ((l - 2.0 * t) / 3.0).round().max(0.0) as usize;
                let hid = |b: &B, u: f64| { let q = w.p(u, 1.0); b.courts.iter().any(|c| { let o = [q[0] - c.m.a[0], q[1] - c.m.a[1]]; let (u, v) = (o[0] * c.m.d[0] + o[1] * c.m.d[1], o[0] * c.m.o[0] + o[1] * c.m.o[1]); u > -0.6 && u < c.w + 0.6 && v < 0.0 && v > -c.d - 1.5 }) };
                for j in 0..n { let u = t + (l - 2.0 * t) * (j as f64 + 0.5) / n as f64; if hid(self, u) || self.shaft(&stacks, &w, u, 0.75) { continue } let b = Bay { u0: u - 1.2, u1: u + 1.2, k: Kind::W, s: 0 }; self.oval(&w, &b, self.mh - 1.25) }
            }
        } }
        // dormers, in line with the windows below, but where a chimney stands
        for (s, _, f1) in self.up.clone() {
            if f1 != self.nw || s.l < 1.75 { continue }
            let court = s.rank == Rank::Court;
            if court && self.courts.iter().any(|c| c.w < 3.4 && c.d.min(c.w) < 3.4) && s.l > 3.4 { continue }
            for (j, b) in s.bays.clone().into_iter().enumerate() {
                let c = b.mid();
                // over the middle of a front the stone runs up through two storeys
                let tall = two && s.rank == Rank::Street && self.lot.shape != 2 && s.bays.len() > 2 && j * 2 + 1 == s.bays.len() && (c - s.l / 2.0).abs() < 0.1;
                if !tall && self.shaft(&stacks, &s.w, c, 0.55) { continue }
                self.cheap = s.rank != Rank::Street || self.many > 330.0;
                self.dormer(&s.w, c, if tall { cl(b.w() * 0.3, 0.75, 1.15) } else if b.k == Kind::B { cl(b.w() * 0.27, 0.7, 1.05) } else { b.half().min(0.66) }, b.k == Kind::B || tall, tall, s.rank);
                self.cheap = false;
                if tall { continue }
                let t = self.ins(self.mh * 0.8);
                if two && !court && c > t + 0.95 && c < s.l - t - 0.95 { self.upper(&s, &b) }
            }
        }
    }
    /// A stone dormer that stands on the cornice; the ones over the bay windows are wider and have a round head.
    #[allow(clippy::too_many_arguments)]
    fn dormer(&mut self, w: &Wall, c: f64, hw: f64, grand: bool, tall: bool, rank: Rank) {
        let z = zf(self.nw) + 0.2;
        let (o, z0, z1) = (0.1, z + 0.62, z + if tall { 4.75 } else if self.mf == 1 { 2.45 } else { 2.5 });
        let back = -self.ins(z1 + 1.2 - z) - 0.4;
        let j = if tall { 0.36 } else { 0.24 };
        if tall && self.m.mid() { for (u, v) in [(c - hw - j - 0.5, c - hw - j), (c + hw + j, c + hw + j + 0.5)] { self.bx(w, "Trim", u, v, -1.3, o - 0.06, z, z + 2.35, "kb"); self.bx(w, "Trim", u - 0.06, v + 0.06, -1.3, o + 0.02, z + 2.35, z + 2.55, "k"); if self.m.near() { let p = w.p((u + v) / 2.0, o - 0.3); self.finial("Trim", p, z + 2.55, 0.22, 0.95) } } }
        let (a, b) = (c - hw - j, c + hw + j);
        let zt = z1 + 0.24;
        let mat = "Trim";
        if self.m.l == 2 { self.bx(w, mat, a, b, back, o, z, zt - 0.1, if rank == Rank::Street { "kbt" } else { "kbtlr" }); self.bx(w, "Metal", a - 0.05, b + 0.05, back, o + 0.05, zt - 0.1, zt + 0.35, "kb"); self.q(w, "WinFar2", c - hw, c + hw, o + 0.05, z0, z1); return }
        let f = w.out(o);
        // front
        self.q(&f, mat, a, b, 0.0, z, z0);
        self.q(&f, mat, a, c - hw, 0.0, z0, zt); self.q(&f, mat, c + hw, b, 0.0, z0, zt); self.q(&f, mat, c - hw, c + hw, 0.0, z1, zt);
        for (za, zb) in if tall { vec![(z0, z + 2.6), (z + 3.25, z1)] } else { vec![(z0, z1)] } { self.jamb(&f, mat, c - hw, c + hw, 0.13, za, zb, true); self.sash(&f, c - hw, c + hw, -0.13, za, zb) }
        if tall { self.q(&f, mat, c - hw, c + hw, 0.0, z + 2.6, z + 3.25); if self.m.near() { self.bx(w, mat, a - 0.05, b + 0.05, o, o + 0.14, z + 2.72, z + 2.9, "k"); self.bx(w, "Metal2", c - hw + 0.1, c + hw - 0.1, o, o + 0.05, z + 2.96, z + 3.18, "k") } }
        // cheeks
        let (p, q) = (|u: f64, z: f64| w.at(u, o, z), |u: f64, z: f64| w.at(u, back, z));
        self.m.quad("Metal", q(a, z), p(a, z), p(a, zt), q(a, zt));
        self.m.quad("Metal", p(b, z), q(b, z), q(b, zt), p(b, zt));
        // head: a round one, or a gable
        let near = self.rich();
        let e = 0.14;
        let rise = if grand { hw * 0.62 } else { hw * 0.52 };
        let n = if grand { self.m.pick(8, 4, 2) } else { 2 };
        let top: Vec<V2> = (0..=n).map(|i| { let t = i as f64 / n as f64; let u = a - e + (b - a + 2.0 * e) * t; let s = 2.0 * t - 1.0; [u, zt + 0.12 + if n == 2 { rise * (1.0 - s.abs()) } else { rise * (1.0 - s * s).max(0.0).sqrt() }] }).collect();
        let mut face: Vec<V3> = vec![w.at(a - e, o + 0.12, zt), w.at(b + e, o + 0.12, zt)];
        face.extend(top.iter().rev().map(|t| w.at(t[0], o + 0.12, t[1])));
        self.m.poly(mat, &face);
        for t in top.windows(2) { self.m.quad("Metal", w.at(t[0][0], o + 0.12, t[0][1]), w.at(t[1][0], o + 0.12, t[1][1]), w.at(t[1][0], back, t[1][1]), w.at(t[0][0], back, t[0][1])) }
        for (u, r) in [(a - e, false), (b + e, true)] { let k = [w.at(u, o + 0.12, zt), w.at(u, back, zt), w.at(u, back, zt + 0.12), w.at(u, o + 0.12, zt + 0.12)]; if r { self.m.poly(mat, &k) } else { self.m.poly(mat, &[k[1], k[0], k[3], k[2]]) } }
        if near {
            self.m.quad(mat, w.at(a - e, o, zt), w.at(b + e, o, zt), w.at(b + e, o + 0.12, zt), w.at(a - e, o + 0.12, zt));
            if rank == Rank::Street {
                for u in [a + 0.02, b - 0.2] { self.bx(w, mat, u, u + 0.18, o, o + 0.08, z0, z1, "kb") }
                if grand { self.bx(w, mat, c - 0.2, c + 0.2, o + 0.12, o + 0.2, zt + 0.05, zt + rise + 0.32, "k") } else { self.disc(w, c, o + 0.13, zt + 0.12 + rise * 0.36, rise * 0.26, 6, mat) }
                self.bx(w, mat, c - hw - 0.1, c + hw + 0.1, o, o + 0.14, z0 - 0.12, z0, "k");
            }
        }
    }
    fn disc(&mut self, w: &Wall, u: f64, o: f64, z: f64, r: f64, n: usize, mat: &str) {
        let p: Vec<V3> = (0..n).map(|i| { let a = 2.0 * PI * i as f64 / n as f64; w.at(u + a.cos() * r, o, z + a.sin() * r) }).collect();
        if mat == "Glass" { self.glp(mat, &p) } else { self.m.poly(mat, &p) }
    }
    /// The upper storeys: round windows in copper rings, over a row of small dormers if there are three.
    fn upper(&mut self, s: &Side, b: &Bay) {
        let z = zf(self.nw) + 0.2;
        let tall = self.mf == 3;
        if self.m.l == 2 {
            if s.rank != Rank::Street { return }
            let h = if tall { self.hb + 2.3 } else { self.hb + 1.2 };
            let o = -self.ins(h - 0.6) + 0.25;
            self.bx(&s.w, "Metal", b.mid() - 0.6, b.mid() + 0.6, -self.ins(h) - 0.4, o, z + h - 1.5, z + h, "kb");
            return;
        }
        let near = self.m.near();
        if tall {
            let (c, hw) = (b.mid(), 0.52);
            let (z0, z1) = (z + self.hb + 0.35, z + self.hb + 2.05);
            let o = -self.ins(z0 - z) + 0.1;
            let back = -self.ins(z1 + 0.5 - z) - 0.4;
            let f = s.w.out(o);
            let e = 0.16;
            self.bx(&s.w, "Metal", c - hw - e, c + hw + e, back, o, z0 - 0.2, z1 + 0.16, "kbt");
            self.gl(&f, "Glass", c - hw, c + hw, 0.02, z0, z1);
            if near { for (u, v) in [(c - hw - 0.02, c - hw + 0.07), (c + hw - 0.07, c + hw + 0.02), (c - 0.035, c + 0.035)] { self.q(&f, "Sash", u, v, 0.04, z0, z1) } self.q(&f, "Sash", c - hw, c + hw, 0.045, (z0 + z1) / 2.0 - 0.04, (z0 + z1) / 2.0 + 0.04) }
            let (za, zb) = (z1 + 0.16, z1 + 0.62);
            let g = 0.1;
            let q = |u: f64, o: f64, z: f64| s.w.at(u, o, z);
            self.m.poly("Metal", &[q(c - hw - e - g, o + 0.1, za), q(c + hw + e + g, o + 0.1, za), q(c, o + 0.1, zb)]);
            self.m.quad("Metal", q(c, o + 0.1, zb), q(c + hw + e + g, o + 0.1, za), q(c + hw + e + g, back, za), q(c, back, zb));
            self.m.quad("Metal", q(c - hw - e - g, o + 0.1, za), q(c, o + 0.1, zb), q(c, back, zb), q(c - hw - e - g, back, za));
        }
        // the round window
        self.oval(&s.w, b, if tall { self.hb * 2.0 - 0.15 } else { self.hb + if self.lot.shape == 3 { 1.7 } else { 1.15 } });
    }
    /// a round window in a copper ring, h over the eaves
    fn oval(&mut self, w: &Wall, b: &Bay, h: f64) {
        let (z, near, w) = (zf(self.nw) + 0.2, self.m.near(), *w);
        if h + 0.75 > self.mh { return }
        let (r, n) = (if self.lot.shape == 3 { 0.74 } else if b.k == Kind::B { 0.66 } else { 0.56 }, if self.many > 330.0 { 8 } else { self.m.pick(12, 8, 6) });
        let o = -self.ins(h - r) + 0.16;
        let back = -self.ins(h + r) - 0.3;
        let zc = z + h;
        let ring = |r: f64, o: f64| -> Vec<V3> { (0..n).map(|i| { let a = 2.0 * PI * (i as f64 + 0.5) / n as f64; w.at(b.mid() + a.cos() * r, o, zc + a.sin() * r) }).collect() };
        let (inn, front, tail) = (ring(r * 0.74, o), ring(r, o), ring(r, back));
        self.disc(&w, b.mid(), o - 0.06, zc, r * 0.76, n, if near { "Glass" } else { "WinFar2" });
        for i in 0..n { let j = (i + 1) % n; self.m.quad("Metal", front[i], front[j], inn[j], inn[i]); if front[i][2].max(front[j][2]) > zc - r * 0.5 { self.m.quad("Metal", front[j], front[i], tail[i], tail[j]) } }
        if near { let i2 = ring(r * 0.74, o - 0.06); for i in 0..n { let j = (i + 1) % n; self.m.quad("Metal", inn[i], inn[j], i2[j], i2[i]) }
            let c = b.mid(); self.q(&w, "Sash", c - 0.03, c + 0.03, o - 0.045, zc - r * 0.72, zc + r * 0.72); self.q(&w, "Sash", c - r * 0.72, c + r * 0.72, o - 0.04, zc - 0.03, zc + 0.03) }
    }
    /// One mansard with its curb, cresting, chimneys and deck.
    fn crown(&mut self, k: Mass) {
        self.slope(k.r, k.z, k.h, true);
        let i = self.ins(k.h);
        let r = [k.r[0] + i, k.r[1] + i, k.r[2] - i, k.r[3] - i];
        let (z, ring) = (k.z + k.h, rect_of(r));
        self.mould("Metal", &ring, true, &self.m.pick(vec![[-0.02, z - 0.16], [0.2, z - 0.1], [0.24, z + 0.12], [0.08, z + 0.2], [-0.26, z + 0.2], [-0.26, z - 0.12]], vec![[-0.02, z - 0.1], [0.24, z + 0.06], [0.06, z + 0.2], [-0.26, z + 0.2], [-0.26, z - 0.12]], vec![[-0.02, z - 0.1], [0.2, z + 0.2], [-0.26, z + 0.2], [-0.26, z - 0.12]]), &|_| 1.0);
        let d = [r[0] + 0.25, r[1] + 0.25, r[2] - 0.25, r[3] - 0.25];
        self.flat("Lead", d, z - 0.1);
        self.cresting(&ring, z + 0.2);
        let (dx, dy) = (d[2] - d[0], d[3] - d[1]);
        // the main roofs are the game's own; the turrets stand in their corners
        let clear = |b: &B, t: [f64; 4]| b.turrets.iter().all(|q| { let (a, c) = (cl(q.c[0], t[0], t[2]), cl(q.c[1], t[1], t[3])); (a - q.c[0]).hypot(c - q.c[1]) > q.r + 0.55 });
        let mut t = [d[0] + 0.35, d[1] + 0.35, d[2] - 0.35, d[3] - 0.35];
        if !self.turrets.is_empty() && dx.min(dy) > 5.0 {
            let mut best = (0.0, t);
            for turn in 0..2 { let mut q = t; for _ in 0..40 { if clear(self, q) { break } if turn == 0 { if self.turrets.iter().any(|t| t.c[1] < 0.0 && (t.c[1] + t.r + 0.55) > q[1] && t.c[1] < (d[1] + d[3]) / 2.0) { q[1] += 0.15 } if self.turrets.iter().any(|t| t.c[1] > (d[1] + d[3]) / 2.0 && t.c[1] - t.r - 0.55 < q[3]) { q[3] -= 0.15 } }
                else { if self.turrets.iter().any(|t| t.c[0] < (d[0] + d[2]) / 2.0 && t.c[0] + t.r + 0.55 > q[0]) { q[0] += 0.15 } if self.turrets.iter().any(|t| t.c[0] > (d[0] + d[2]) / 2.0 && t.c[0] - t.r - 0.55 < q[2]) { q[2] -= 0.15 } } }
                let a = (q[2] - q[0]).min(q[3] - q[1]).min(9.0) * 1000.0 + (q[2] - q[0]) * (q[3] - q[1]); if clear(self, q) && a > best.0 { best = (a, q) } }
            t = best.1;
        }
        if t[2] - t[0] >= 9.0 && t[3] - t[1] >= 9.0 { self.info.trays.push(Tray { x0: t[0], y0: t[1], x1: t[2], y1: t[3], z: z - 0.09 }); }
        else { self.leads(d, t, z - 0.1) }
        self.chimneys(k);
    }
    /// Copper cresting: a rail with a row of pointed leaves, a finial at each corner.
    fn cresting(&mut self, ring: &[V2], z: f64) {
        if (ring[2][0] - ring[0][0]).min(ring[2][1] - ring[0][1]) < 1.7 { // too small for a crown of leaves: one tall spike
            if self.m.mid() { self.finial("Metal", [(ring[0][0] + ring[2][0]) / 2.0, (ring[0][1] + ring[2][1]) / 2.0], z - 0.3, 0.34, 2.0) }
            return
        }
        let ring = offset(ring, true, -0.08, &|_| 1.0);
        for i in 0..4 {
            let (w, l) = Wall::of(ring[i], ring[(i + 1) % 4]);
            let skip = |b: &B, u: f64| { let p = w.p(u, 0.0); b.turrets.iter().any(|t| (t.c[0] - p[0]).hypot(t.c[1] - p[1]) < t.r + 0.1) };
            if self.m.near() {
                let n = (l / 0.95).round().max(1.0) as usize;
                for j in 0..n {
                    let u = l * (j as f64 + 0.5) / n as f64;
                    if skip(self, u) { continue }
                    let g = if j % 4 == 2 { 1.3 } else { 1.0 };
                    let p = [[u - 0.26, z], [u + 0.26, z], [u + 0.36, z + 0.32 * g], [u, z + 0.74 * g], [u - 0.36, z + 0.32 * g]];
                    let a: Vec<V3> = p.iter().map(|p| w.at(p[0], 0.0, p[1])).collect();
                    let b: Vec<V3> = p.iter().rev().map(|p| w.at(p[0], 0.0, p[1])).collect();
                    self.m.poly("Metal", &a); self.m.poly("Metal", &b);
                }
            } else { self.q(&w, "Metal", 0.0, l, 0.0, z, z + 0.4); let (a, b) = (w.at(0.0, 0.0, z), w.at(l, 0.0, z)); self.m.quad("Metal", b, a, add(a, [0.0, 0.0, 0.4]), add(b, [0.0, 0.0, 0.4])) }
            if self.m.mid() && !skip(self, 0.0) { let c = ring[i]; self.finial("Metal", c, z - 0.02, 0.2, 1.25) }
        }
    }
    fn finial(&mut self, mat: &str, c: V2, z: f64, r: f64, h: f64) {
        let n = self.m.pick(6, 4, 4);
        self.revolve(mat, c, &self.m.pick(vec![[r * 0.8, z], [r * 0.5, z + h * 0.22], [r, z + h * 0.36], [r * 0.9, z + h * 0.5], [r * 0.3, z + h * 0.62], [0.0, z + h]], vec![[r * 0.9, z], [r, z + h * 0.4], [0.0, z + h]], vec![[r * 1.2, z], [0.0, z + h]]), n, 0.5)
    }
    /// Where the chimneys of a roof stand (middle, half sides) and how high: each takes the place of one dormer.
    fn stacks(&self, k: Mass) -> (f64, Vec<(f64, f64, f64, f64)>) {
        let (w, d) = (k.r[2] - k.r[0], k.r[3] - k.r[1]);
        let mut t = Dice::at([k.r[0], k.r[1], self.seed]);
        let i = self.ins(k.h);
        let (h, th) = (k.z + k.h + t.u(1.9, 2.7), 0.85);
        // the middle of the bay nearest to a point on a wall that looks along `n`
        let bay = |x: f64, y: f64, n: V2| -> V2 {
            let mut best = (3.0, [x, y]);
            for (s, _, f1) in &self.up { if *f1 == self.nw && s.w.o[0] * n[0] + s.w.o[1] * n[1] > 0.9 { for b in &s.bays { let q = s.w.p(b.mid(), 0.0); let (off, e) = if n[0] != 0.0 { ((q[0] - x).abs(), (q[1] - y).abs()) } else { ((q[1] - y).abs(), (q[0] - x).abs()) }; if off < 2.0 && e < best.0 { best = (e, if n[0] != 0.0 { [x, q[1]] } else { [q[0], y] }) } } } }
            best.1
        };
        let len = |l: f64| cl(l * 0.17, 1.2, 2.6);
        let mut put: Vec<(f64, f64, f64, f64)> = vec![]; // middle, half sides
        let e = 0.25 + i * 0.5;
        match self.lot.shape {
            1 => { // on the back walls, and over the breaks of a long front
                let l = len(d);
                if d > 15.0 { for s in [0.3, 0.72] { let q = bay(k.r[0] + e, k.r[1] + d * s, [-1.0, 0.0]); put.push((q[0], q[1], th / 2.0, l / 2.0)) } } else { let q = bay(k.r[0] + e, k.r[1] + d * t.u(0.45, 0.6), [-1.0, 0.0]); put.push((q[0], q[1], th / 2.0, l / 2.0)) }
                if w > 11.0 { let l = len(w); let q = bay(k.r[0] + w * t.u(0.42, 0.58), k.r[3] - e, [0.0, 1.0]); put.push((q[0], q[1], l / 2.0, th / 2.0)) }
            }
            2 => { // back to back, where a pavilion meets the next
                let l = len(w.min(d));
                if k.r[1] <= self.y0 + 0.01 && w < self.x1 - self.x0 - 0.5 { let left = k.r[0] <= self.x0 + 0.01; let x = if left { k.r[2] - e } else { k.r[0] + e }; put.push((x, k.r[3] - d * 0.32, th / 2.0, l / 2.0)) }
                else if k.r[0] <= self.x0 + 0.01 { let q = bay(k.r[0] + e, k.r[1] + d * 0.5, [-1.0, 0.0]); put.push((q[0], q[1], th / 2.0, l / 2.0)); if w > 9.0 { let q = bay(k.r[0] + w * 0.5, k.r[3] - e, [0.0, 1.0]); put.push((q[0], q[1], l / 2.0, th / 2.0)) } }
                else { put.push((k.r[0] + w * 0.35, k.r[3] - e, l / 2.0, th / 2.0)) }
            }
            _ => { // a pair at the ends of the high roof, behind its middle
                let l = len(d);
                for (x, n) in [(k.r[0] + e, -1.0), (k.r[2] - e, 1.0)] { let q = bay(x, k.r[3] - d * 0.2, [n, 0.0]); put.push((q[0], q[1], th / 2.0, l / 2.0)) }
            }
        }
        (h, put)
    }
    /// does a chimney rise through the slope at u along this wall?
    fn shaft(&self, stacks: &[(f64, f64, f64, f64)], w: &Wall, c: f64, room: f64) -> bool {
        stacks.iter().any(|k| { let q = [k.0 - w.a[0], k.1 - w.a[1]]; let (u, v) = (q[0] * w.d[0] + q[1] * w.d[1], -q[0] * w.o[0] - q[1] * w.o[1]); let e = k.2 * w.d[0].abs() + k.3 * w.d[1].abs(); v > 0.0 && v < 1.4 && (u - c).abs() < e + room })
    }
    fn chimneys(&mut self, k: Mass) {
        let (h, put) = self.stacks(k);
        for (x, y, a, b) in put {
            let z0 = k.z + 0.3;
            self.m.bx("Wall", x - a, y - b, z0, x + a, y + b, h, "bt");
            if self.m.mid() { self.m.bx("Trim", x - a - 0.06, y - b - 0.06, h - 0.95, x + a + 0.06, y + b + 0.06, h - 0.72, "") }
            self.m.bx("Trim", x - a - 0.14, y - b - 0.14, h - 0.12, x + a + 0.14, y + b + 0.14, h + 0.2, "");
            if self.m.l == 1 { self.m.bx("Pot", x - (a - 0.14).min(a * 0.9).min(if a > b { 9.0 } else { 0.11 }), y - (b * 0.9).min(if a > b { 0.11 } else { 9.0 }), h + 0.2, x + (a - 0.14).min(a * 0.9).min(if a > b { 9.0 } else { 0.11 }), y + (b * 0.9).min(if a > b { 0.11 } else { 9.0 }), h + 0.72, "b") }
            if self.m.near() {
                let n = ((a.max(b) * 2.0) / 0.5).floor().max(1.0) as usize;
                for i in 0..n { let s = (i as f64 + 0.5) / n as f64 * 2.0 - 1.0; let c = if a > b { [x + a * s * 0.9, y] } else { [x, y + b * s * 0.9] }; self.revolve("Pot", c, &[[0.15, h + 0.2], [0.12, h + 0.7], [0.17, h + 0.74], [0.17, h + 0.84], [0.0, h + 0.84]], 6, 0.0) }
            }
        }
    }
    /// A deck too small for the game's rooftops: standing seams, a skylight, a hatch, a tank or a few tubs.
    fn leads(&mut self, d: [f64; 4], t: [f64; 4], z: f64) {
        let (w, l) = (t[2] - t[0], t[3] - t[1]);
        let mut q = Dice::at([d[0], d[1], 5.0]);
        if self.m.near() { let k = ((d[2] - d[0]) / 0.9).round().max(1.0) as usize; for i in 1..k { let x = d[0] + (d[2] - d[0]) * i as f64 / k as f64; self.m.bx("Lead", x - 0.035, d[1], z, x + 0.035, d[3], z + 0.06, "bfk") } }
        if w < 2.2 || l < 2.2 { return }
        let (cx, cy) = ((t[0] + t[2]) / 2.0, (t[1] + t[3]) / 2.0);
        // a glass lantern over the stairs
        let deep = l > w;
        let (a, b) = { let s = cl(w.min(l) * 0.24, 0.6, 1.3); let g = cl(w.max(l) * 0.17, 0.8, 2.2); if deep { (s, g) } else { (g, s) } };
        let off = if w.max(l) > 6.0 { w.max(l) * 0.2 } else { 0.0 } * if q.f() < 0.5 { -1.0 } else { 1.0 };
        let (sx, sy) = if deep { (cx, cy + off) } else { (cx + off, cy) };
        self.m.bx("Metal", sx - a, sy - b, z, sx + a, sy + b, z + 0.5, "b");
        let (p, r) = (rect(sx - a, sy - b, sx + a, sy + b), if deep { rect(sx - 0.08, sy - b + a * 0.8, sx + 0.08, sy + b - a * 0.8) } else { rect(sx - a + b * 0.8, sy - 0.08, sx + a - b * 0.8, sy + 0.08) });
        let zr = z + 0.5 + a.min(b) * 0.75;
        for i in 0..4 { let j = (i + 1) % 4; self.glp("Glass", &[at(p[i], z + 0.5), at(p[j], z + 0.5), at(r[j], zr), at(r[i], zr)]); if self.m.near() { self.bar("Sash", at(p[i], z + 0.5), at(r[i], zr), 0.09) } }
        self.m.poly("Metal", &r.iter().map(|p| at(*p, zr)).collect::<Vec<_>>());
        if off == 0.0 { return }
        let (hx, hy) = if deep { (cx, cy - off * 1.25) } else { (cx - off * 1.25, cy) };
        if q.f() < 0.6 && w.min(l) > 3.2 && w.max(l) > 8.0 && !self.tanked { self.tanked = true; self.tank(hx, hy, z, cl(w.min(l) * 0.26, 0.9, 1.35)) } else { self.tubs(&[[hx - 0.7, hy], [hx + 0.7, hy]], z) }
    }
    /// a wooden water tank on iron legs
    fn tank(&mut self, x: f64, y: f64, z: f64, r: f64) {
        let n = self.m.pick(12, 8, 6);
        let (a, h) = (1.5, r * 1.9);
        if self.m.mid() { for (sx, sy) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] { self.m.bx("Iron", x + sx * r * 0.62 - 0.1, y + sy * r * 0.62 - 0.1, z, x + sx * r * 0.62 + 0.1, y + sy * r * 0.62 + 0.1, z + a, "bt") } }
        self.m.bx("Iron", x - r * 0.85, y - r * 0.85, z + a - 0.2, x + r * 0.85, y + r * 0.85, z + a, "");
        self.revolve("Tank", [x, y], &[[r, z + a], [r * 0.95, z + a + h]], n, 0.0);
        self.revolve("Lead", [x, y], &[[r * 1.08, z + a + h - 0.05], [0.0, z + a + h + r * 0.6]], n, 0.0);
        if self.m.near() { for t in [0.15, 0.4, 0.68] { let k = r * (1.01 - 0.05 * t); self.revolve("Iron", [x, y], &[[k, z + a + h * t], [k, z + a + h * t + 0.05]], n, 0.0) } }
    }
    /// clipped trees in tubs
    fn tubs(&mut self, at_: &[V2], z: f64) {
        for p in at_ {
            let mut t = Dice::at([p[0], p[1], z]);
            let s = t.u(0.9, 1.12);
            if self.m.l == 2 { self.m.bx("GreenFar", p[0] - 0.4 * s, p[1] - 0.4 * s, z, p[0] + 0.4 * s, p[1] + 0.4 * s, z + 1.75 * s, "b"); continue }
            self.m.bx("Tub", p[0] - 0.29, p[1] - 0.29, z, p[0] + 0.29, p[1] + 0.29, z + 0.52, "b");
            if self.m.near() { self.m.bx("Tub", p[0] - 0.33, p[1] - 0.33, z + 0.44, p[0] + 0.33, p[1] + 0.33, z + 0.54, "b"); self.m.bx("Wood", p[0] - 0.04, p[1] - 0.04, z + 0.54, p[0] + 0.04, p[1] + 0.04, z + 1.2, "bt") }
            self.leaves("Green", [p[0], p[1], z + if self.m.near() { 1.05 } else { 0.8 }], 0.52 * s, 1.02 * s, &[[0.35, 0.0], [0.86, 0.2], [1.0, 0.5], [0.8, 0.82], [0.3, 1.0]], 0.04);
        }
    }
}

// ==================================================================== turrets, courts, gardens
impl B<'_> {
    fn turret(&mut self, t: Turret) {
        let (nw, nb, r) = (self.nw, self.nb, t.r);
        let ze = zf(nw);
        let street = t.a != 135.0;
        let p = |a: f64, r: f64| { let a = a.to_radians(); [t.c[0] + a.cos() * r, t.c[1] + a.sin() * r] };
        // the drum climbs beside the mansard, storey by storey, so that the dome stands clear over the roof
        let hs = if self.mf == 1 { 3.3 } else { 2.95 };
        let zd = ze + 0.2 + hs * self.mf as f64;
        let mf = self.mf;
        let g0 = self.lot.ground;
        self.cheap = self.many > 330.0 || t.a == 135.0;
        for k in -4i32..=4 {
            let open = k.abs() <= 2;
            let a = t.a + 40.0 * k as f64;
            let zs: Vec<(f64, f64, &str, Vec<V2>)> = {
                let mut v = vec![];
                if open {
                    if nb > 1 { v.push((GH, zf(nb), "Base", (1..nb).map(|f| [zf(f) + 0.8, zf(f) + 2.85]).collect())) }
                    v.push((zf(nb), ze, "Trim", (nb..nw).map(|f| [zf(f) + 0.78, zf(f) + 2.88]).collect()));
                }
                v.push((ze, zd, "Trim", (0..mf).map(|i| { let z = ze + 0.2 + hs * i as f64; [z + 0.6, z + hs - 0.62] }).collect()));
                v
            };
            if self.m.l == 2 {
                let (w, l) = Wall::of(p(a - 20.0, r * 1.02), p(a + 20.0, r * 1.02));
                for (z0, z1, mat, op) in zs { self.q(&w, mat, 0.0, l, 0.0, z0, z1); self.q(&w, "WinFar2", l * 0.24, l * 0.76, 0.05, op[0][0], op[op.len() - 1][1]) }
                continue;
            }
            let (w, l) = Wall::of(p(a - 11.0, r), p(a + 11.0, r));
            let (v, lv) = Wall::of(p(a + 11.0, r), p(a + if open && k == 2 { 22.0 } else { 29.0 }, r));
            let first = if open && k == -2 { Some(Wall::of(p(a - 22.0, r), p(a - 11.0, r))) } else { None };
            for (z0, z1, mat, op) in zs {
                let whole = z0 >= ze;
                let last = !whole && k == 2;
                let (v, lv) = if last || !whole { (v, lv) } else { Wall::of(p(a + 11.0, r), p(a + 29.0, r)) };
                self.q(&v, mat, 0.0, lv, 0.0, z0, z1);
                if let (Some((f, lf)), false) = (first, whole) { self.q(&f, mat, 0.0, lf, 0.0, z0, z1) }
                let sp = mat; // (stone all through: the turret reads as one shaft against the brick)
                let mut z = z0;
                for o in op {
                    if self.flush() { self.q(&w, sp, 0.0, l, 0.0, z, o[0]); let o = [o[0], o[1] - 0.12]; self.q(&w, "Sash", 0.0, l, 0.0, o[0], o[0] + 0.14); self.gl(&w, "Glass", 0.0, l, 0.0, o[0] + 0.14, o[1]); let h = o[0] + (o[1] - o[0]) * 0.56; self.q(&w, "Sash", 0.0, l, 0.03, h - 0.09, h + 0.09); z = o[1]; continue }
                    self.q(&w, sp, 0.0, l, 0.0, z, o[0]);
                    self.jamb(&w, mat, 0.0, l, 0.16, o[0], o[1], false);
                    self.gl(&w, "Glass", 0.0, l, -0.16, o[0], o[1]);
                    let h = o[0] + (o[1] - o[0]) * 0.56;
                    for (a, b) in [(h - 0.05, h + 0.05), (o[0], o[0] + 0.1), (o[1] - if Dice::at(w.at(0.0, 0.0, o[0])).f() < 0.3 { 0.62 } else { 0.08 }, o[1])] { if self.m.near() || a > o[0] + 0.5 { self.q(&w, "Sash", 0.0, l, -0.13, a, b) } }
                    self.bx(&w, "Trim", 0.0, l, -0.16, 0.08, o[0] - 0.14, o[0], "klrb");
                    if self.rich() { self.bx(&w, "Trim", -0.03, l + 0.03, 0.0, 0.09, o[1], o[1] + 0.26, "klr") }
                    z = o[1];
                }
                self.q(&w, sp, 0.0, l, 0.0, z, z1);
            }
        }
        self.cheap = false;
        // rings: as the belts of the walls, all round where it stands free
        let (n, m) = (self.m.pick(18, 9, 7), self.m.pick(10, 6, 5));
        let low = |r: f64| B::arc(&t, r, t.a - 104.0, t.a + 104.0, m);
        if self.m.near() && nb > 1 { let q = self.hoop(GH - 0.06, 0.2, false); let a = low(r); self.mould("Trim", &a, false, &q, &|_| 1.0) }
        let q = self.hoop(zf(nb), 0.46, false); let a = low(r); self.mould("Trim", &a, false, &q, &|_| 1.0);
        if self.attic(nw) < nw && self.m.mid() { let q = self.hoop(zf(nw - 1), 0.46, false); let a = low(r); self.mould("Trim", &a, false, &q, &|_| 1.0) }
        let round = |r: f64| { let mut v = B::arc(&t, r, t.a, t.a + 360.0, n); v.pop(); v };
        let q = self.hoop(ze, 0.62, true);
        self.mould("Trim", &round(r), true, &q, &|_| 1.0);
        if self.m.mid() && street { let a = B::arc(&t, r + 0.48, t.a - 130.0, t.a + 130.0, self.m.pick(13, 8, 6)); self.iron(&a, ze + 0.16, 0.85) }
        if self.m.mid() { for i in 1..mf { let q = self.hoop(ze + 0.2 + hs * i as f64, 0.2, false); self.mould("Trim", &round(r), true, &q, &|_| 1.0) } }
        let q = self.hoop(zd, 0.42, true);
        self.mould_lid("Trim", "Gutter", &round(r), true, &q, &|_| 1.0);
        // the dome: a bell, its ribs, a lantern
        let z = zd + 0.22;
        let rd = r + 0.06;
        let prof: Vec<V2> = self.m.pick(vec![[1.0, 0.0], [1.0, 0.16], [0.965, 0.42], [0.88, 0.68], [0.74, 0.92], [0.55, 1.1], [0.36, 1.21], [0.24, 1.3]], vec![[1.0, 0.0], [0.98, 0.36], [0.8, 0.84], [0.5, 1.13], [0.24, 1.3]], vec![[1.0, 0.0], [0.86, 0.74], [0.2, 1.3]]).iter().map(|q: &V2| [q[0] * rd, z + q[1] * rd]).collect();
        self.revolve("Dome", t.c, &prof, self.m.pick(18, 9, 7), t.a / 360.0 * self.m.pick(18.0, 9.0, 7.0) + 0.5);
        if self.m.near() {
            for i in 0..9 {
                let a = t.a + 20.0 + 40.0 * i as f64;
                for q in prof.windows(2) { let e = |q: V2, s: f64, o: f64| { let b = p(a + s * 3.2 * rd / q[0].max(0.5), q[0] + o); [b[0], b[1], q[1] + o * 0.6] }; self.m.quad("Metal", e(q[0], -1.0, 0.05), e(q[0], 1.0, 0.05), e(q[1], 1.0, 0.05), e(q[1], -1.0, 0.05));
                }
            }
        }
        let zt = z + 1.3 * rd;
        let rl = rd * 0.31;
        let n = self.m.pick(9, 6, 4);
        let h = rd * 0.56;
        self.revolve("Trim", t.c, &[[rl * 1.25, zt - 0.12], [rl * 1.25, zt + 0.06], [rl * 0.86, zt + 0.1], [rl * 0.86, zt + h]], n, 0.0);
        if self.m.near() { for i in 0..n { let a = 360.0 * (i as f64 + 0.5) / n as f64; let (w, l) = { let s = 180.0 / n as f64 * 0.55; Wall::of(p(a - s, rl * 0.87), p(a + s, rl * 0.87)) }; self.gl(&w, "Glass", 0.0, l, 0.0, zt + 0.18, zt + h - 0.08) } }
        self.revolve("Metal", t.c, &[[rl * 1.2, zt + h - 0.04], [rl * 1.2, zt + h + 0.08], [rl * 0.7, zt + h + rl * 0.8], [0.09, zt + h + rl * 1.15], [0.05, zt + h + rl * 1.2 + 0.9], [0.0, zt + h + rl * 1.2 + 1.0]], n, 0.0);
        let _ = g0;
    }
    /// A light court: a garden with a glass roof light on the base, a rail at its mouth, a great arch at the top.
    fn court(&mut self, c: Court) {
        let (w, z) = (c.m, zf(self.nb) + 0.14);
        let mut q = Dice::at([w.a[0], w.a[1], 3.0]);
        let p = |u: f64, o: f64, z: f64| w.at(u, o, z);
        self.m.quad("Deck", p(0.0, 0.0, z), p(c.w, 0.0, z), p(c.w, -c.d, z), p(0.0, -c.d, z));
        self.balustrade(&w, 0.02, c.w - 0.02, 0.1, z, 0.95);
        // beds along both walls, a tree at the end, the roof light of the hall in the middle
        let bw = cl(c.w * 0.2, 0.4, 0.8);
        for (a, b) in [(0.06, bw), (c.w - bw, c.w - 0.06)] {
            self.bx(&w, "Trim", a, b, -c.d + 0.1, -0.5, z, z + 0.42, "b");
            let n = ((c.d - 0.8) / 0.85).round().max(1.0) as usize;
            if self.m.mid() { for i in 0..n { let o = -0.7 - (c.d - 1.1) * (i as f64 + 0.5) / n as f64; let e = w.at((a + b) / 2.0, o, z + 0.4); self.leaves(if q.f() < 0.3 { "Green2" } else { "Green" }, e, 0.44, q.u(0.45, 0.8), &[[0.8, 0.0], [1.0, 0.4], [0.6, 0.95]], 0.14) } }
        }
        if c.w - 2.0 * bw > 1.0 && c.d > 3.0 {
            let (a, b, o0, o1) = (bw + 0.25, c.w - bw - 0.25, -c.d * 0.62, -c.d * 0.24);
            self.bx(&w, "Metal", a, b, o0, o1, z, z + 0.35, "b");
            let (m, zr) = ((a + b) / 2.0, z + 0.35 + (b - a) * 0.32);
            self.glp("Glass", &[p(b, o1, z + 0.35), p(b, o0, z + 0.35), p(m, o0, zr), p(m, o1, zr)]);
            self.glp("Glass", &[p(a, o0, z + 0.35), p(a, o1, z + 0.35), p(m, o1, zr), p(m, o0, zr)]);
            self.glp("Glass", &[p(a, o1, z + 0.35), p(b, o1, z + 0.35), p(m, o1, zr)]);
            self.glp("Glass", &[p(b, o0, z + 0.35), p(a, o0, z + 0.35), p(m, o0, zr)]);
            let e = p(c.w / 2.0, -c.d * 0.84, 0.0);
            self.tree(e[0], e[1], z, 0.8);
        }
        // the arch
        let ze = zf(self.nw);
        let (f, b) = (-0.35, -1.55f64.min(c.d - 0.3));
        let rise = (c.w / 2.0 - 0.02).min(2.3);
        let zt = ze + 0.24;
        let zs = ze - 1.5 - rise;
        let n = self.m.pick(12, 6, 4);
        let arc: Vec<V2> = (0..=n).map(|i| { let a = PI * i as f64 / n as f64; [c.w / 2.0 - a.cos() * c.w / 2.0, zs + a.sin() * rise] }).collect();
        let mut face: Vec<V3> = arc.iter().map(|q| p(q[0], f, q[1])).collect();
        face.extend([p(c.w, f, zt), p(0.0, f, zt)]);
        self.m.poly("Base", &face);
        let mut rear: Vec<V3> = arc.iter().rev().map(|q| p(q[0], b, q[1])).collect();
        rear.extend([p(0.0, b, zt), p(c.w, b, zt)]);
        self.m.poly("Base", &rear);
        for q in arc.windows(2) { self.m.quad("Trim", p(q[0][0], b, q[0][1]), p(q[1][0], b, q[1][1]), p(q[1][0], f, q[1][1]), p(q[0][0], f, q[0][1])) }
        self.m.quad("Deck", p(0.0, f, zt), p(c.w, f, zt), p(c.w, b, zt), p(0.0, b, zt));
        if self.m.mid() { // the ring of the arch and its keystone
            let m = n / 2;
            let up: Vec<V2> = (0..=n).map(|i| { let a = PI * i as f64 / n as f64; [c.w / 2.0 - a.cos() * (c.w / 2.0 - 0.02), zs + a.sin() * (rise + 0.42)] }).collect();
            for i in 0..n { let (a, b, d, e) = (arc[i], arc[i + 1], up[i + 1], up[i]); let h = f + 0.12; self.m.quad("Trim", p(a[0], h, a[1]), p(b[0], h, b[1]), p(d[0], h, d[1]), p(e[0], h, e[1])); self.m.quad("Trim", p(b[0], h, b[1]), p(a[0], h, a[1]), p(a[0], f, a[1]), p(b[0], f, b[1])) }
            let _ = m;
            self.bx(&w, "Trim", c.w / 2.0 - 0.28, c.w / 2.0 + 0.28, f, f + 0.32, zs + rise - 0.1, zs + rise + 0.75, "k");
        }
        let mut prof = self.cornice(ze, self.eave);
        prof[0][0] = f; let l = prof.len(); prof[l - 1] = [f - 0.1, ze + 0.25];
        self.mould("Trim", &[w.p(0.0, 0.0), w.p(c.w, 0.0)], false, &prof, &|_| 1.0);
        // the arch carries a stone gable with a round head and a round window, the piece that ties the two roofs together
        let g = cl(c.w * 0.26, 0.0, 1.05);
        if g > 0.62 {
            let (o, i) = (f + 0.05, f - 0.75);
            let (a, e, k) = (c.w / 2.0 - g, c.w / 2.0 + g, 1.25);
            if self.m.l < 2 { self.balustrade(&w, 0.0, a, f - 0.25, zt, 0.95); self.balustrade(&w, e, c.w, f - 0.25, zt, 0.95) } else { self.balustrade(&w, 0.0, c.w, f - 0.25, zt, 0.95) }
            let n = self.m.pick(10, 6, 4);
            let head: Vec<V2> = (0..=n).map(|j| { let t = PI * j as f64 / n as f64; [c.w / 2.0 + t.cos() * g, zt + k + t.sin() * g] }).collect();
            let mut face = vec![p(a, o, zt), p(e, o, zt)]; face.extend(head.iter().map(|q| p(q[0], o, q[1])));
            self.m.poly("Trim", &face);
            let mut rear = vec![p(e, i, zt), p(a, i, zt)]; rear.extend(head.iter().rev().map(|q| p(q[0], i, q[1])));
            self.m.poly("Trim", &rear);
            self.m.quad("Trim", p(a, i, zt), p(a, o, zt), p(a, o, zt + k), p(a, i, zt + k));
            self.m.quad("Trim", p(e, o, zt), p(e, i, zt), p(e, i, zt + k), p(e, o, zt + k));
            // its hood, a hand wider all round
            for q in head.windows(2) {
                let up = |q: V2| [c.w / 2.0 + (q[0] - c.w / 2.0) * 1.13, zt + k + (q[1] - zt - k) * 1.13];
                let (a, b) = (up(q[0]), up(q[1]));
                self.m.quad("Metal", p(a[0], o + 0.14, a[1]), p(a[0], i - 0.08, a[1]), p(b[0], i - 0.08, b[1]), p(b[0], o + 0.14, b[1]));
                if self.m.mid() { self.m.quad("Trim", p(q[0][0] * 0.9 + c.w * 0.05, o + 0.14, (q[0][1] - zt - k) * 0.9 + zt + k), p(a[0], o + 0.14, a[1]), p(b[0], o + 0.14, b[1]), p(q[1][0] * 0.9 + c.w * 0.05, o + 0.14, (q[1][1] - zt - k) * 0.9 + zt + k)); self.m.quad("Trim", p(b[0], i - 0.08, b[1]), p(a[0], i - 0.08, a[1]), p(q[0][0], i - 0.08, q[0][1]), p(q[1][0], i - 0.08, q[1][1])) }
            }
            if self.m.mid() { self.disc(&w, c.w / 2.0, o + 0.03, zt + k, g * 0.56, self.m.pick(12, 8, 6), "Metal"); self.disc(&w, c.w / 2.0, o + 0.06, zt + k, g * 0.42, self.m.pick(12, 8, 6), "Glass"); self.bx(&w, "Trim", a - 0.12, e + 0.12, o, o + 0.12, zt + 0.02, zt + 0.3, "kb") }
        } else { self.balustrade(&w, 0.0, c.w, f - 0.25, zt, 0.95) }
        for u in [0.45, c.w - 0.45] { if self.m.mid() && c.w > 2.6 && g < 0.7 { self.finial("Trim", w.p(u, f - 0.25), zt + 0.95, 0.3, 1.1) } }
    }
    fn tree(&mut self, x: f64, y: f64, z: f64, s: f64) {
        let mut t = Dice::at([x, y, z]);
        let mat = if t.f() < 0.35 { "Green2" } else { "Green" };
        if self.m.near() { self.m.bx("Wood", x - 0.08, y - 0.08, z, x + 0.08, y + 0.08, z + 1.5 * s, "bt") }
        let g = [[0.34, 0.0], [0.92, 0.22], [1.0, 0.55], [0.55, 0.92]];
        self.leaves(mat, [x, y, z + 1.15 * s], 1.25 * s, 2.1 * s, &g, 0.1);
        if self.m.near() { let a = t.u(0.0, 6.0); self.leaves(mat, [x + a.cos() * 0.75 * s, y + a.sin() * 0.75 * s, z + 1.0 * s], 0.8 * s, 1.4 * s, &g, 0.1) }
    }
    /// The gardens on the wings of shape 3.
    fn terraces(&mut self) {
        let z = zf(self.wing) + 0.24;
        for r in self.terr.clone() {
            self.flat("Deck", r, z);
            let p = rect_of(r);
            let mid = self.mass[0].r;
            for i in 0..4 {
                let (w, l) = Wall::of(p[i], p[(i + 1) % 4]);
                let c = w.p(l / 2.0, 0.3);
                if c[0] > mid[0] - 0.05 && c[0] < mid[2] + 0.05 && c[1] > mid[1] - 0.05 && c[1] < mid[3] + 0.05 { continue }
                self.balustrade(&w, 0.0, l, 0.12, z, 0.95);
                if self.m.mid() { for u in [0.12, l - 0.12] { if u < 1.0 || i % 2 == 0 { let c = w.p(u, 0.12); self.finial("Trim", c, z + 0.95, 0.26, 0.85) } } }
            }
            let (x0, y0, x1, y1) = (r[0] + 0.25, r[1] + 0.25, r[2] - 0.25, r[3] - 0.25);
            let bw = cl((x1 - x0).min(y1 - y0) * 0.2, 0.55, 1.1);
            // hedged beds along the rail
            let south = r[1] < mid[1] - 0.1 && r[3] <= mid[1] + 0.1;
            let north = r[1] >= mid[3] - 0.1;
            let east = !south && !north && r[0] >= mid[2] - 0.1;
            let mut beds: Vec<[f64; 4]> = vec![];
            if !north { beds.push([x0, y0, x1, y0 + bw]) }
            if !south { beds.push([x0, y1 - bw, x1, y1]) }
            let (ya, yb) = (if north { y0 } else { y0 + bw }, if south { y1 } else { y1 - bw });
            if !east { beds.push([x0, ya, x0 + bw, yb]) }
            if east || south || north { beds.push([x1 - bw, ya, x1, yb]) }
            for (i, b) in beds.iter().enumerate() { self.bed(*b, z, i) }
            let t = [if east { x0 } else { x0 + bw } + 0.15, ya + 0.15, if east || south || north { x1 - bw } else { x1 } - 0.15, yb - 0.15];
            let (w, d) = (t[2] - t[0], t[3] - t[1]);
            if w >= 9.0 && d >= 9.0 { self.info.trays.push(Tray { x0: t[0], y0: t[1], x1: t[2], y1: t[3], z: z + 0.01 }); continue }
            self.garden(t, z);
        }
    }
    fn bed(&mut self, b: [f64; 4], z: f64, i: usize) {
        let mut q = Dice::at([b[0], b[1], i as f64]);
        self.m.bx("Trim", b[0], b[1], z, b[2], b[3], z + 0.4, "bt");
        let (w, d) = (b[2] - b[0], b[3] - b[1]);
        self.flat("Soil", b, z + 0.36);
        let long = w > d;
        let (l, s) = (w.max(d), w.min(d));
        let e = 0.1;
        if self.m.l == 2 { self.m.bx("GreenFar", b[0] + e, b[1] + e, z + 0.36, b[2] - e, b[3] - e, z + 0.85, "b"); return }
        let n = (l / (s * 0.95)).round().max(1.0) as usize;
        for i in 0..n {
            let t = l * (i as f64 + 0.5) / n as f64;
            let c = if long { [b[0] + t, b[1] + d / 2.0] } else { [b[0] + w / 2.0, b[1] + t] };
            let f = q.f();
            if f < 0.14 && s > 0.7 { self.tree(c[0], c[1], z + 0.3, q.u(0.5, 0.72)) }
            else { self.leaves(if f < 0.4 { "Green2" } else if f < 0.58 { "Bloom" } else { "Green" }, [c[0], c[1], z + 0.34], s * 0.56, q.u(0.4, 0.75), &[[0.85, 0.0], [1.0, 0.4], [0.55, 0.95]], 0.14) }
        }
    }
    /// lawn or paving with a pergola, a table under a parasol, trees in tubs
    fn garden(&mut self, t: [f64; 4], z: f64) {
        let (w, d) = (t[2] - t[0], t[3] - t[1]);
        if w < 1.4 || d < 1.4 { return }
        let mut q = Dice::at([t[0], t[1], 8.0]);
        let long = w > d;
        let l = w.max(d);
        let p = |s: f64, c: f64| if long { [t[0] + w * s, t[1] + d * c] } else { [t[0] + w * c, t[1] + d * s] };
        let flip = q.f() < 0.5;
        let s = |v: f64| if flip { 1.0 - v } else { v };
        if l > 6.0 { // a lawn in the middle, the pergola at one end, the table at the other
            let (a, b) = (p(0.36, 0.14), p(0.66, 0.86));
            let r = if flip { let (a, b) = (p(0.34, 0.14), p(0.64, 0.86)); [a[0], a[1], b[0], b[1]] } else { [a[0], a[1], b[0], b[1]] };
            self.flat("Lawn", r, z + 0.05);
            if self.m.near() { let ring = rect_of(r); self.mould("Trim", &ring, true, &[[0.1, z], [0.1, z + 0.09], [0.0, z + 0.09]], &|_| 1.0) }
            let (a, b) = (p(s(0.06).min(s(0.27)), 0.1), p(s(0.06).max(s(0.27)), 0.9));
            self.pergola([a[0], a[1], b[0], b[1]], z);
            let c = p(s(0.83), 0.5);
            self.table(c, z, true);
            if d.min(w) > 3.0 { let c = p(0.5, 0.5); self.tree(c[0], c[1], z, 0.72) }
        } else if l > 2.6 { let c = p(s(0.3), 0.5); self.table(c, z, w.min(d) > 1.9); let c = p(s(0.85), 0.5); self.tubs(&[c], z) } else { let c = p(0.5, 0.5); self.tubs(&[c], z) }
    }
    fn pergola(&mut self, r: [f64; 4], z: f64) {
        let h = 2.4;
        for (x, y) in [(r[0], r[1]), (r[2], r[1]), (r[2], r[3]), (r[0], r[3])] { if self.m.mid() { self.m.bx("Sash", x - 0.1, y - 0.1, z, x + 0.1, y + 0.1, z + h, "bt") } }
        let wide = r[2] - r[0] > r[3] - r[1];
        if !self.m.near() {
            let (l, n) = (if wide { r[2] - r[0] } else { r[3] - r[1] } + 0.3, self.m.pick(5, 5, 3));
            for i in 0..n { let (u, v) = (l * (i as f64 + 0.28) / n as f64 - 0.15, l * (i as f64 + 0.72) / n as f64 - 0.15); let q = if wide { [r[0] + u, r[1] - 0.2, r[0] + v, r[3] + 0.2] } else { [r[0] - 0.2, r[1] + u, r[2] + 0.2, r[1] + v] }; self.m.bx("PergFar", q[0], q[1], z + h, q[2], q[3], z + h + 0.18, "") }
            if self.m.mid() { let mut q = Dice::at([r[0], r[3], z]); for _ in 0..3 { let c = [q.u(r[0], r[2]), q.u(r[1], r[3]), z + h + 0.2]; self.leaves("Green2", c, q.u(0.5, 0.8), 0.4, &[[0.9, 0.0], [1.0, 0.4], [0.5, 0.95]], 0.2) } }
            return
        }
        if wide { for y in [r[1], r[3]] { self.m.bx("Sash", r[0] - 0.2, y - 0.08, z + h, r[2] + 0.2, y + 0.08, z + h + 0.2, "") } } else { for x in [r[0], r[2]] { self.m.bx("Sash", x - 0.08, r[1] - 0.2, z + h, x + 0.08, r[3] + 0.2, z + h + 0.2, "") } }
        let l = if wide { r[2] - r[0] } else { r[3] - r[1] };
        let n = (l / 0.42).round().max(2.0) as usize;
        for i in 0..=n { let t = l * i as f64 / n as f64; if wide { self.m.bx("Sash", r[0] + t - 0.06, r[1] - 0.25, z + h + 0.2, r[0] + t + 0.06, r[3] + 0.25, z + h + 0.34, "b") } else { self.m.bx("Sash", r[0] - 0.25, r[1] + t - 0.06, z + h + 0.2, r[2] + 0.25, r[1] + t + 0.06, z + h + 0.34, "b") } }
        let mut q = Dice::at([r[0], r[3], z]);
        for _ in 0..3 { let c = [q.u(r[0], r[2]), q.u(r[1], r[3]), z + h + 0.2]; self.leaves("Green2", c, q.u(0.5, 0.8), 0.4, &[[0.9, 0.0], [1.0, 0.4], [0.5, 0.95]], 0.2) }
    }
    fn table(&mut self, c: V2, z: f64, shade: bool) {
        if self.m.near() {
            self.revolve("Trim", c, &[[0.4, z + 0.7], [0.4, z + 0.75], [0.0, z + 0.75]], 10, 0.0);
            self.m.bx("Iron", c[0] - 0.04, c[1] - 0.04, z, c[0] + 0.04, c[1] + 0.04, z + 0.7, "bt");
            for k in 0..3 { let a = 2.1 * k as f64 + 0.6; self.chair([c[0] + a.cos() * 0.78, c[1] + a.sin() * 0.78], z, a) }
        }
        if shade {
            if self.m.near() { self.m.bx("Sash", c[0] - 0.03, c[1] - 0.03, z + 0.75, c[0] + 0.03, c[1] + 0.03, z + 2.6, "bt") }
            let n = self.m.pick(8, 8, 6);
            self.revolve("Cloth", c, &[[1.3, z + 2.12], [0.0, z + 2.72]], n, 0.0);
            if self.m.near() { let p = [[0.0, z + 2.68], [1.3, z + 2.1]]; self.revolve("Cloth", c, &p, n, 0.0); self.revolve("Cloth", c, &[[1.3, z + 1.98], [1.3, z + 2.12]], n, 0.0) }
        }
    }
    fn chair(&mut self, c: V2, z: f64, a: f64) {
        let (x, y) = ([a.cos(), a.sin(), 0.0], [-a.sin(), a.cos(), 0.0]);
        self.m.obox("Iron", [c[0], c[1], z + 0.42], x, y, Z, 0.4, 0.4, 0.05, "");
        self.m.obox("Iron", [c[0] + x[0] * 0.19, c[1] + x[1] * 0.19, z + 0.47], x, y, Z, 0.04, 0.4, 0.42, "b");
        for (i, j) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] { self.m.obox("Iron", [c[0] + (x[0] * i + y[0] * j) * 0.17, c[1] + (x[1] * i + y[1] * j) * 0.17, z], x, y, Z, 0.035, 0.035, 0.42, "bt") }
    }
}

// ==================================================================== the ground floor
/// what stands in a bay of the ground floor
#[derive(Clone, Copy, PartialEq)]
enum Use { Window, Main, Door, Shop { door: bool }, Garden, Glazed }

impl B<'_> {
    fn ground(&mut self) {
        let (hw, hd, g) = (self.lot.w / 2.0, self.lot.d / 2.0, self.lot.ground);
        self.m.bx("Pave", -hw, -hd, 0.0, hw, hd, PAVE, "b");
        self.setts();
        let low = self.low.clone();
        let south = |s: &Side| s.rank == Rank::Street && s.w.d[0] > 0.9;
        // the house door: in the bay nearest the middle of the south front
        let mut main = (f64::MAX, 0, 0);
        for (i, s) in low.iter().enumerate() { if south(s) { for (j, b) in s.bays.iter().enumerate() { let x = s.w.p(b.mid(), 0.0)[0]; let k = (x - (self.x0 + self.x1) / 2.0).abs() + if s.l < 1.75 { 99.0 } else { 0.0 }; if k < main.0 - 0.01 { main = (k, i, j) } } } }
        for (i, s) in low.iter().enumerate() {
            if s.bays.is_empty() { self.q(&s.w, "Base", 0.0, s.l, 0.0, 0.0, GH); continue }
            for (a, b, _) in &s.strips { self.solid(&s.w, *a, *b) }
            if s.rank == Rank::Back { self.rear(s, i == 2 || s.w.d[0] < -0.9); continue }
            let winter = g == 3 && south(s) && s.l > 2.6;
            let n = s.bays.len();
            for (j, b) in s.bays.iter().enumerate() {
                let here = i == main.1 && j == main.2;
                let u = match g {
                    _ if winter => Use::Garden,
                    _ if here => Use::Main,
                    2 => Use::Shop { door: if n == 1 { true } else { j % 3 == if south(s) && j < n / 2 { n / 2 % 3 + 2 } else { 1 } % 3 } },
                    3 => if n > 2 && j == n / 2 { Use::Door } else { Use::Glazed },
                    _ => if !south(s) && j == n / 2 && n > 1 { Use::Door } else { Use::Window },
                };
                self.street_bay(&s.w, b, u);
            }
            if winter { self.winter(s, if i == main.1 { Some(main.2) } else { None }) } else { self.dress(s, if i == main.1 { Some(main.2) } else { None }) }
        }
        for t in self.turrets.clone() { self.turret_foot(t) }
    }
    /// broad paving slabs, close up only
    fn setts(&mut self) {
        let (hw, hd) = (self.lot.w / 2.0, self.lot.d / 2.0);
        let (x1, y0) = (self.x1, self.y0);
        self.m.close_up(|m| {
            let mut line = |a: f64, b: f64, c: f64, d: f64| m.quad("Joint", [a, b, PAVE + 0.006], [c, b, PAVE + 0.006], [c, d, PAVE + 0.006], [a, d, PAVE + 0.006]);
            let n = (hw * 2.0 / 1.2).round() as usize;
            for i in 1..n { let x = -hw + 2.0 * hw * i as f64 / n as f64; line(x - 0.012, -hd, x + 0.012, y0) }
            let n = (hd * 2.0 / 1.2).round() as usize;
            for i in 1..n { let y = -hd + 2.0 * hd * i as f64 / n as f64; line(x1, y - 0.012, hw, y + 0.012) }
            line(-hw, -hd + 0.45, hw, -hd + 0.474); line(hw - 0.474, -hd, hw - 0.45, hd);
        });
    }
    /// a solid piece of the rusticated base, with its plinth and its joints
    fn solid(&mut self, w: &Wall, a: f64, b: f64) {
        if b - a < 0.01 { return }
        self.q(w, "Base", a, b, 0.0, 0.0, GH);
        if b - a > 0.12 { self.bx(w, "Trim", a, b, 0.0, 0.08, 0.0, 0.62, "kb"); self.joints(w, a, b, 0.62, GH - 0.4) }
    }
    fn joints(&mut self, w: &Wall, a: f64, b: f64, z0: f64, z1: f64) {
        let n = ((z1 - z0) / 0.5).round().max(1.0) as usize;
        self.m.close_up(|m| for i in 0..n { let z = z0 + (z1 - z0) * (i as f64 + 1.0) / n as f64; m.quad("Joint", w.at(a, 0.012, z - 0.03), w.at(b, 0.012, z - 0.03), w.at(b, 0.012, z + 0.03), w.at(a, 0.012, z + 0.03)) });
    }
    /// A wall with a round-headed opening: `zs` its sill, `sp` where the arch springs. Returns the outline of the opening from the
    /// left foot over the arch to the right one.
    #[allow(clippy::too_many_arguments)]
    fn arched(&mut self, w: &Wall, mat: &str, u0: f64, u1: f64, c: f64, hw: f64, o: f64, zs: f64, sp: f64, rise: f64, top: f64, dp: f64) -> Vec<V2> {
        let n = self.m.pick(8, 5, 4);
        let mut line = vec![[c - hw, zs]];
        line.extend((0..=n).map(|i| { let a = PI * i as f64 / n as f64; [c - a.cos() * hw, sp + a.sin() * rise] }));
        line.push([c + hw, zs]);
        let mut p = vec![[u0, zs]];
        p.extend(line.iter());
        p.extend([[u1, zs], [u1, top], [u0, top]]);
        self.m.poly(mat, &p.iter().map(|q| w.at(q[0], o, q[1])).collect::<Vec<_>>());
        for q in line.windows(2) { if (q[1][0] - q[0][0]).hypot(q[1][1] - q[0][1]) > 1e-4 { self.m.quad(mat, w.at(q[0][0], o - dp, q[0][1]), w.at(q[1][0], o - dp, q[1][1]), w.at(q[1][0], o, q[1][1]), w.at(q[0][0], o, q[0][1])) } }
        line
    }
    /// a pair of glazed doors between a and b
    fn leaves_of(&mut self, w: &Wall, a: f64, b: f64, o: f64, z1: f64) {
        self.gl(w, "Shop", a, b, o, PAVE, z1);
        let n = if b - a > 1.25 { 2 } else { 1 };
        if !self.m.near() { for i in 0..=n { let u = (a + (b - a) * i as f64 / n as f64).max(a + 0.08).min(b - 0.08); self.q(w, "Door", u - 0.09, u + 0.09, o + 0.05, PAVE, z1) } self.q(w, "Door", a, b, o + 0.05, PAVE, PAVE + 0.45); return }
        for i in 0..n {
            let (p, q) = (a + (b - a) * i as f64 / n as f64 + 0.015, a + (b - a) * (i + 1) as f64 / n as f64 - 0.015);
            for (u, v) in [(p, p + 0.14), (q - 0.14, q)] { self.bx(w, "Door", u, v, o, o + 0.08, PAVE, z1, "kb") }
            self.bx(w, "Door", p + 0.14, q - 0.14, o, o + 0.07, PAVE, PAVE + 0.55, "kblr"); self.bx(w, "Door", p + 0.14, q - 0.14, o, o + 0.07, z1 - 0.14, z1, "klr");
            let e = if n == 2 && i == 0 { q - 0.07 } else { p + 0.07 };
            self.bx(w, "Brass", e - 0.025, e + 0.025, o + 0.08, o + 0.15, PAVE + 0.8, PAVE + 1.35, "");
        }
    }
    fn way_in(&mut self, w: &Wall, u: f64, o: f64, rank: u8) { let p = w.p(u, o); self.ways.push((rank, p)) }
    fn street_bay(&mut self, w: &Wall, b: &Bay, k: Use) {
        let c = b.mid();
        let far = self.m.l == 2;
        let near = self.m.near();
        if far { self.q(w, "Base", b.u0, b.u1, 0.0, 0.0, GH) }
        match k {
            Use::Garden => { if !far { self.q(w, "Base", b.u0, b.u1, 0.0, 0.0, GH) } }
            Use::Shop { door } => {
                let hw = b.w() / 2.0 - 0.27;
                let (a, e, o, z1) = (c - hw, c + hw, -0.3, 3.42);
                if door { self.way_in(w, if hw > 1.0 { a + 0.62 } else { c }, 0.0, 2) }
                if far { self.q(w, "ShopFar", a, e, 0.05, 0.35, 2.7) } else {
                    self.solid(w, b.u0, a); self.solid(w, e, b.u1);
                    self.q(w, "Base", a, e, 0.0, z1, GH);
                    self.jamb(w, "Base", a, e, 0.3, PAVE, z1, false);
                    let (d0, d1) = if !door { (e, e) } else if hw > 1.0 { (a + 0.08, a + 1.16) } else { (c - 0.5, c + 0.5) };
                    self.gl(w, "Shop", a, e, o, PAVE, z1);
                    for (u, v) in if door { vec![(a, d0), (d1, e)] } else { vec![(a, e)] } {
                        if v - u < 0.05 { continue }
                        if v - u > 0.3 { self.bx(w, "Door", u, v, o, o + 0.16, 0.0, 0.62, if near { "kb" } else { "klrb" }) }
                        if !near { continue }
                        let n = ((v - u) / 1.0).round().max(1.0) as usize;
                        for i in 0..=n { let t = (u + (v - u) * i as f64 / n as f64).max(u + 0.035).min(v - 0.035); self.bx(w, "Door", t - 0.035, t + 0.035, o, o + 0.07, 0.62, z1, "kbt") }
                        if v - u > 0.7 { self.goods(w, u + 0.12, v - 0.12, o) }
                    }
                    self.bx(w, "Door", a, e, o, o + 0.09, 2.52, 2.62, "klr"); self.bx(w, "Door", a, e, o, o + 0.1, z1 - 0.12, z1, "klr");
                    if door { self.leaves_of(w, d0, d1, o + 0.03, 2.5); self.q(w, "Pave", d0, d1, 0.0, 0.0, PAVE) }
                }
                // the board over it, framed, and its awning
                let (za, zb) = (3.78, 4.32);
                let (p, q) = (c - hw - 0.02, c + hw + 0.02);
                self.bx(w, "Door", p - 0.07, q + 0.07, 0.0, 0.12, za - 0.08, zb + 0.08, if near { "k" } else { "klrb" });
                self.sign(w, c, q - p, za, zb, 0.135);
                let striped = Dice::at([self.seed, 6.0, 6.0]).f() < 0.7;
                self.awning(w, a - 0.05, e + 0.05, 3.62, 2.72, 1.25, if striped && !near { "ClothFar" } else { "Cloth" }, if striped && near { "Cloth2" } else { "" });
            }
            _ => {
                let main = k == Use::Main;
                let door = main || k == Use::Door;
                let glazed = k == Use::Glazed;
                let hw = if main { cl(b.w() * 0.38, 0.75, 1.3) } else if glazed { cl(b.w() * 0.38, 0.6, 1.35) } else { cl(b.w() * 0.29, 0.5, 0.95) };
                let (zs, sp) = (if door { PAVE } else if glazed { 0.5 } else { 1.05 }, if main { 2.85 } else { 2.7 });
                let rise = hw.min(1.12);
                if door { self.way_in(w, c, 0.0, if main { 0 } else { 1 }) }
                if far { self.q(w, "ShopFar", c - hw, c + hw, 0.05, zs + 0.1, sp + rise * 0.75); return }
                self.solid_low(w, b, c - hw, c + hw, zs);
                let line = self.arched(w, "Base", b.u0, b.u1, c, hw, 0.0, zs, sp, rise, GH, 0.4);
                self.joints(w, b.u0, c - hw, 0.62, sp); self.joints(w, c + hw, b.u1, 0.62, sp);
                // glass behind it
                let o = -0.4;
                let bars = if glazed { "Sash" } else { "Door" };
                self.glp(if door { "Shop" } else { "Glass" }, &line.iter().rev().map(|q| w.at(q[0], o, q[1])).collect::<Vec<_>>());
                if door { self.leaves_of(w, c - hw.min(0.85), c + hw.min(0.85), o + 0.02, sp - 0.3); if hw > 0.9 { for (u, v) in [(c - hw, c - 0.85), (c + 0.85, c + hw)] { self.q(w, "Door", u, v, o + 0.05, PAVE, 0.7) } } self.q(w, "Base", c - hw, c + hw, 0.0, 0.0, PAVE) }
                let n = if glazed { ((hw * 2.0) / 0.55).round().max(2.0) as usize } else { 2 };
                if near {
                    for i in 1..n { let u = c - hw + 2.0 * hw * i as f64 / n as f64; let t = sp + rise * (1.0 - ((u - c) / hw).powi(2)).max(0.0).sqrt(); self.bx(w, bars, u - 0.035, u + 0.035, o, o + 0.07, if door { sp } else { zs }, t, "kbt") }
                    self.bx(w, bars, c - hw, c + hw, o, o + 0.1, sp - 0.32, sp - 0.2, "klr");
                    for q in line.windows(2) { let (a, b) = (q[0], q[1]); if (b[0] - a[0]).hypot(b[1] - a[1]) < 1e-4 { continue } let k = |p: V2| [c + (p[0] - c) * 0.88, if p[1] > sp { sp + (p[1] - sp) * 0.88 } else { p[1] }]; let (d, e) = (k(b), k(a)); self.m.quad(bars, w.at(e[0], o + 0.05, e[1]), w.at(d[0], o + 0.05, d[1]), w.at(b[0], o + 0.05, b[1]), w.at(a[0], o + 0.05, a[1])) }
                } else { self.q(w, bars, c - hw, c + hw, o + 0.04, sp - 0.34, sp - 0.18); if glazed { for i in 0..=n { let u = (c - hw + 2.0 * hw * i as f64 / n as f64).max(c - hw + 0.05).min(c + hw - 0.05); self.q(w, bars, u - 0.05, u + 0.05, o + 0.04, zs, sp) } } }
                // the ring of stones, its keystone
                let ring = |g: f64| -> Vec<V2> { let n = self.m.pick(8, 5, 4); (0..=n).map(|i| { let a = PI * i as f64 / n as f64; [c - a.cos() * (hw + g), sp + a.sin() * (rise + g)] }).collect() };
                let (r0, r1) = (ring(0.0), ring(0.3));
                for i in 0..r0.len() - 1 { let (a, b, d, e) = (r0[i], r0[i + 1], r1[i + 1], r1[i]); let h = 0.08; self.m.quad("Trim", w.at(a[0], h, a[1]), w.at(b[0], h, b[1]), w.at(d[0], h, d[1]), w.at(e[0], h, e[1]));
                    if near { self.m.quad("Trim", w.at(e[0], h, e[1]), w.at(d[0], h, d[1]), w.at(d[0], 0.0, d[1]), w.at(e[0], 0.0, e[1])) } }
                self.bx(w, "Trim", c - 0.17, c + 0.17, 0.0, 0.24, sp + rise - 0.06, sp + rise + 0.5, if near { "k" } else { "klrb" });
                if !door && near { self.bx(w, "Trim", c - hw - 0.12, c + hw + 0.12, -0.4, 0.14, zs - 0.16, zs, "k") }
                if k == Use::Window { let p = [w.p(c - hw - 0.05, 0.02), w.p(c - hw - 0.05, 0.3), w.p(c + hw + 0.05, 0.3), w.p(c + hw + 0.05, 0.02)]; self.bx(w, "Trim", c - hw - 0.1, c + hw + 0.1, 0.0, 0.34, zs - 0.3, zs - 0.14, "k"); if near { self.iron(&p, zs - 0.14, 0.62) } }
            }
        }
    }
    /// the wall under a sill, with the plinth
    fn solid_low(&mut self, w: &Wall, b: &Bay, a: f64, e: f64, zs: f64) {
        for (u, v) in if zs < 0.3 { vec![(b.u0, a), (e, b.u1)] } else { vec![(b.u0, b.u1)] } { self.q(w, "Base", u, v, 0.0, 0.0, zs); self.bx(w, "Trim", u, v, 0.0, 0.08, 0.0, if zs > 0.3 { zs.min(0.62) } else { 0.62 }, "kb") }
    }
    /// what lies in a shop window
    fn goods(&mut self, w: &Wall, a: f64, b: f64, o: f64) {
        let mut q = Dice::at(w.at(a, 0.0, 4.0));
        let n = ((b - a) / 0.55).floor().max(1.0) as usize;
        for i in 0..n { if q.f() < 0.3 { continue } let u = a + (b - a) * (i as f64 + 0.5) / n as f64; let (h, k) = (q.u(0.25, 0.95), q.u(0.1, 0.2)); let mat = ["Glow", "Cloth2", "Bloom", "Brass"][q.n(4)]; self.m.close_up(|m| m.quad(mat, w.at(u - k, o + 0.02, 0.7), w.at(u + k, o + 0.02, 0.7), w.at(u + k * 0.8, o + 0.02, 0.7 + h), w.at(u - k * 0.8, o + 0.02, 0.7 + h))) }
    }
    fn sign(&mut self, w: &Wall, c: f64, l: f64, z0: f64, z1: f64, o: f64) {
        if self.m.mid() { self.q(w, "Sign", c - l / 2.0, c + l / 2.0, o, z0, z1) }
        if l < 1.6 { return }
        let p = w.at(c, o, (z0 + z1) / 2.0);
        self.info.boards.push(Board { x: p[0], y: p[1], z: p[2], face: w.face(), w: l, h: z1 - z0 });
    }
    #[allow(clippy::too_many_arguments)]
    fn awning(&mut self, w: &Wall, a: f64, b: f64, z1: f64, z0: f64, out: f64, mat: &str, stripe: &str) {
        let p = |u: f64, o: f64, z: f64| w.at(u, o, z);
        let n = if stripe.is_empty() { 1 } else { (((b - a) / 0.36).round() as usize) | 1 };
        for i in 0..n {
            let (u, v) = (a + (b - a) * i as f64 / n as f64, a + (b - a) * (i + 1) as f64 / n as f64);
            let m = if i % 2 == 1 { stripe } else { mat };
            self.m.quad(m, p(u, out, z0), p(v, out, z0), p(v, 0.03, z1), p(u, 0.03, z1));
            if self.m.mid() { self.m.quad(m, p(u, out, z0 - 0.24), p(v, out, z0 - 0.24), p(v, out, z0), p(u, out, z0)) }
        }
        if self.m.near() { self.m.quad(mat, p(a, 0.03, z1 - 0.03), p(b, 0.03, z1 - 0.03), p(b, out - 0.02, z0 - 0.03), p(a, out - 0.02, z0 - 0.03)); self.m.quad(mat, p(b, out - 0.02, z0 - 0.24), p(a, out - 0.02, z0 - 0.24), p(a, out - 0.02, z0), p(b, out - 0.02, z0)) }
        if self.m.mid() { self.m.poly(mat, &[p(b, out, z0), p(b, 0.03, z0), p(b, 0.03, z1)]); self.m.poly(mat, &[p(a, 0.03, z0), p(a, out, z0), p(a, 0.03, z1)]) }
    }
    /// the back: small windows and a door for the coal and the cook
    fn rear(&mut self, s: &Side, door: bool) {
        for (j, b) in s.bays.iter().enumerate() {
            let (c, hw) = (b.mid(), b.half() * 0.9);
            if self.m.l == 2 { self.q(&s.w, "Base", b.u0, b.u1, 0.0, 0.0, GH); self.q(&s.w, "WinFar2", c - hw, c + hw, 0.05, 1.2, 3.2); continue }
            let d = door && j == 0;
            let (z0, z1) = if d { (PAVE, 2.5) } else { (1.25, 3.2) };
            self.solid(&s.w, b.u0, c - hw); self.solid(&s.w, c + hw, b.u1);
            self.q(&s.w, "Base", c - hw, c + hw, 0.0, 0.0, z0); self.q(&s.w, "Base", c - hw, c + hw, 0.0, z1, GH);
            if d { self.jamb(&s.w, "Base", c - hw, c + hw, REC, z0, z1, false); self.q(&s.w, "Door", c - hw, c + hw, -REC, z0, z1); if self.m.near() { self.bx(&s.w, "Trim", c - hw - 0.2, c + hw + 0.2, 0.0, 0.5, z1 + 0.1, z1 + 0.22, "k") } }
            else { self.window(&s.w, c, hw, z0, z1, Dress::Bare, "Base") }
        }
    }
    /// What stands before a street front: the canopy and its lamps, clipped trees in tubs, planters under the windows.
    fn dress(&mut self, s: &Side, main: Option<usize>) {
        let (w, g) = (s.w, self.lot.ground);
        let room = if w.d[0] > 0.9 { self.lot.d / 2.0 + self.y0 } else { self.lot.w / 2.0 - self.x1 };
        let o = (room * 0.5).min(0.6);
        if let Some(j) = main {
            let b = s.bays[j];
            let c = b.mid();
            if g == 1 {
                self.canopy(&w, c, cl(b.w() * 0.5 + 0.35, 1.2, 1.95), 4.22);
                // a carpet to the kerb, two lamps
                if self.m.mid() { self.m.quad("Carpet", w.at(c - 0.75, 0.05, PAVE + 0.015), w.at(c - 0.75, room - 0.02, PAVE + 0.015), w.at(c + 0.75, room - 0.02, PAVE + 0.015), w.at(c + 0.75, 0.05, PAVE + 0.015)) }
                for t in [-1.0, 1.0] { let q = w.p(c + t * cl(b.w() * 0.5 + 0.1, 1.05, 1.7), o); self.lamp(q) }
            } else { // the house door between the shops: a stone hood on brackets
                self.bx(&w, "Trim", c - b.w() * 0.46, c + b.w() * 0.46, 0.0, 0.8, 4.12, 4.36, "k");
                if self.m.near() { for u in [c - b.w() * 0.4, c + b.w() * 0.4] { self.bx(&w, "Trim", u - 0.12, u + 0.12, 0.0, 0.55, 3.62, 4.12, "k") } self.wall_lamp(&w, c - b.w() * 0.4, 2.7); self.wall_lamp(&w, c + b.w() * 0.4, 2.7) }
            }
        }
        // tubs at the piers between the bays
        let n = s.bays.len();
        let mut at_: Vec<V2> = vec![];
        for i in 0..=n {
            if main.is_some_and(|j| i == j || i == j + 1) && g == 1 { continue }
            let (l, r) = (i > 0, i < n);
            let u = if l && r && (s.bays[i - 1].u1 - s.bays[i].u0).abs() > 0.1 { (s.bays[i - 1].u1 + s.bays[i].u0) / 2.0 } else if r { s.bays[i].u0 } else { s.bays[i - 1].u1 };
            let k = (i as i32 * 2 - n as i32).abs();
            if g == 2 && k % 4 != n as i32 % 4 { continue }
            at_.push(w.p(u, o));
        }
        self.tubs(&at_, PAVE);
        if g == 3 { for (j, b) in s.bays.iter().enumerate() { if (j + n) % 2 == 1 && self.m.mid() && n > 2 && j != n / 2 { let h = b.w() * 0.3; self.box_of(&w, b.mid() - h, b.mid() + h, 0.12, 0.55) } } }
    }
    /// a long planter with low leaves
    fn box_of(&mut self, w: &Wall, a: f64, b: f64, o0: f64, o1: f64) {
        self.bx(w, "Tub", a, b, o0, o1, PAVE, PAVE + 0.45, "b");
        let n = ((b - a) / 0.5).round().max(1.0) as usize;
        let mut q = Dice::at(w.at(a, o0, 1.0));
        for i in 0..n { let c = w.at(a + (b - a) * (i as f64 + 0.5) / n as f64, (o0 + o1) / 2.0, PAVE + 0.4); self.leaves(if q.f() < 0.3 { "Bloom" } else { "Green" }, c, 0.3, 0.42, &[[0.8, 0.0], [1.0, 0.4], [0.6, 0.95]], 0.12) }
    }
    fn lamp(&mut self, c: V2) {
        if !self.m.mid() { return }
        if self.m.near() { self.revolve("Iron", c, &[[0.18, PAVE], [0.16, PAVE + 0.25], [0.07, PAVE + 0.4], [0.05, 2.45], [0.13, 2.5], [0.13, 2.58]], 8, 0.0); for t in [-1.0, 1.0] { let e = [c[0] + t * 0.3, c[1]]; self.bar("Iron", [c[0], c[1], 2.2], [e[0], e[1], 2.3], 0.05); self.globe([e[0], e[1], 2.3], 0.13) } }
        self.globe([c[0], c[1], 2.56], 0.2);
    }
    fn globe(&mut self, c: V3, r: f64) { let n = self.m.pick(10, 6, 4); self.revolve("Glow", [c[0], c[1]], &[[r * 0.45, c[2]], [r * 0.95, c[2] + r * 0.6], [r * 0.95, c[2] + r * 1.3], [0.0, c[2] + r * 2.0]], n, 0.0) }
    fn wall_lamp(&mut self, w: &Wall, u: f64, z: f64) { self.bx(w, "Iron", u - 0.03, u + 0.03, 0.0, 0.26, z - 0.06, z, ""); let p = w.at(u, 0.24, z); self.globe(p, 0.14) }
    /// The canopy: a bowed fan of glass on an iron frame, hung from the wall.
    fn canopy(&mut self, w: &Wall, c: f64, h: f64, z: f64) {
        let out = 2.0;
        let n = self.m.pick(8, 6, 3);
        let front: Vec<V2> = (0..=n).map(|i| { let t = 2.0 * i as f64 / n as f64 - 1.0; [c + t * h, out - 0.55 * t * t] }).collect();
        let (lift, th) = (0.38, 0.16);
        // glass: high at the wall, low at the edge
        for (i, q) in front.windows(2).enumerate() {
            let (a, b) = (q[0], q[1]);
            let (ia, ib) = (c + (a[0] - c) * 0.62, c + (b[0] - c) * 0.62);
            let f = [w.at(a[0], a[1], z), w.at(b[0], b[1], z), w.at(ib, 0.02, z + lift), w.at(ia, 0.02, z + lift)];
            self.glp("Shop", &f);
            if self.m.near() { let r: Vec<V3> = f.iter().rev().map(|p| add(*p, [0.0, 0.0, -0.05])).collect(); self.glp("Shop", &r) }
            self.m.quad("Metal", w.at(a[0], a[1], z - th), w.at(b[0], b[1], z - th), w.at(b[0], b[1], z + 0.05), w.at(a[0], a[1], z + 0.05));
            if self.m.near() {
                self.m.quad("Metal", w.at(b[0], b[1] - 0.05, z - th), w.at(a[0], a[1] - 0.05, z - th), w.at(a[0], a[1] - 0.05, z + 0.05), w.at(b[0], b[1] - 0.05, z + 0.05));
                self.m.quad("Metal", w.at(a[0], a[1], z + 0.05), w.at(b[0], b[1], z + 0.05), w.at(b[0], b[1] - 0.05, z + 0.05), w.at(a[0], a[1] - 0.05, z + 0.05));
                if i > 0 { self.bar("Metal", w.at(a[0], a[1], z + 0.02), w.at(ia, 0.03, z + lift + 0.02), 0.07) }
                // a lit band of glass under the edge
                self.m.close_up(|m| { m.quad("Glow", w.at(a[0], a[1] - 0.02, z - th - 0.13), w.at(b[0], b[1] - 0.02, z - th - 0.13), w.at(b[0], b[1] - 0.02, z - th), w.at(a[0], a[1] - 0.02, z - th)); m.quad("Glow", w.at(b[0], b[1] - 0.03, z - th - 0.13), w.at(a[0], a[1] - 0.03, z - th - 0.13), w.at(a[0], a[1] - 0.03, z - th), w.at(b[0], b[1] - 0.03, z - th)) });
            } else if i > 0 && self.m.mid() { self.bar("Metal", w.at(a[0], a[1], z + 0.02), w.at(ia, 0.03, z + lift + 0.02), 0.2) }
        }
        // its cheeks
        for (q, t) in [(front[0], false), (front[n], true)] { let i = c + (q[0] - c) * 0.62; let p = [w.at(q[0], q[1], z - th), w.at(i, 0.02, z - th), w.at(i, 0.02, z + lift), w.at(q[0], q[1], z + 0.05)]; if t { self.m.poly("Metal", &p) } else { self.m.poly("Metal", &[p[1], p[0], p[3], p[2]]) } }
        if self.m.near() { for t in [-0.62, 0.62] { self.bar("Iron", w.at(c + t * h, out - 0.55 * 0.38 - 0.1, z), w.at(c + t * h * 0.8, 0.06, z + 1.75), 0.05); self.disc(w, c + t * h * 0.8, 0.09, z + 1.75, 0.16, 8, "Iron") } }
    }
    /// The winter garden: round arches of white iron and glass on a low wall, a curved glass roof against the house.
    fn winter(&mut self, s: &Side, main: Option<usize>) {
        let w = s.w;
        let room = -self.lot.d / 2.0 - w.a[1]; // (negative: how far the lot runs before this wall)
        let room = -room;
        let dp = (room - 1.4).max(room * 0.5);
        let (a, b) = (s.bays[0].u0 - 0.25, s.bays[s.bays.len() - 1].u1 + 0.25);
        let prof = [[dp, 3.42], [dp * 0.86, 3.88], [dp * 0.55, 4.26], [0.0, 4.46]];
        let f = w.out(dp);
        if self.m.l == 2 {
            self.q(&f, "WinterFar", a, b, 0.0, 0.0, 3.42); self.q(&f, "Sash", a, b, 0.06, 3.1, 3.5);
            self.m.quad("WinterRoof", w.at(a, dp, 3.42), w.at(b, dp, 3.42), w.at(b, 0.0, 4.46), w.at(a, 0.0, 4.46));
            self.m.poly("WinterFar", &[w.at(b, dp, 0.0), w.at(b, 0.0, 0.0), w.at(b, 0.0, 4.46), w.at(b, dp, 3.42)]);
            self.m.poly("WinterFar", &[w.at(a, 0.0, 0.0), w.at(a, dp, 0.0), w.at(a, dp, 3.42), w.at(a, 0.0, 4.46)]);
        }
        // arches: one a bay, two where the bay is wide
        let mut cut = vec![a];
        let mut door = usize::MAX;
        for (j, b0) in s.bays.iter().enumerate() {
            let (u0, u1) = (if j == 0 { a } else { b0.u0 }, if j + 1 == s.bays.len() { b } else { b0.u1 });
            if u0 > cut[cut.len() - 1] + 0.05 { cut.push(u0) } // (a strip between two stretches has a narrow arch of its own)
            if main == Some(j) { door = cut.len() - 1; cut.push(u1); continue }
            if u1 - u0 > 2.9 { cut.push((u0 + u1) / 2.0) }
            cut.push(u1);
        }
        let near = self.m.near();
        if door != usize::MAX { self.way_in(&w, (cut[door] + cut[door + 1]) / 2.0, dp, 0) }
        if self.m.mid() {
            for (i, q) in cut.windows(2).enumerate() {
                let (u0, u1) = (q[0], q[1]);
                let (c, hw) = ((u0 + u1) / 2.0, (u1 - u0) / 2.0 - 0.13);
                let way = i == door;
                let (zs, sp) = (if way { PAVE } else { 0.62 }, 3.02 - hw.min(0.95));
                if !way { self.bx(&f, "Trim", u0, u1, -0.12, 0.08, 0.0, zs, if near { "kb" } else { "klrb" }) } else { self.q(&f, "Trim", u0, u1, 0.0, 0.0, PAVE) }
                let line = self.arched(&f, "Sash", u0, u1, c, hw, 0.0, zs, sp, hw.min(0.95), 3.42, 0.08);
                self.glp("Shop", &line.iter().rev().map(|q| f.at(q[0], -0.08, q[1])).collect::<Vec<_>>());
                let n = ((hw * 2.0) / 0.58).round().max(2.0) as usize;
                let rise = hw.min(0.95);
                let t = if near { 0.028 } else { 0.05 };
                if way { let d = hw.min(0.8); self.leaves_of(&f, c - d, c + d, -0.05, 2.45); if !near { self.q(&f, "Sash", c - hw, c + hw, -0.03, 2.45, 2.62); for u in [c - d, c + d] { self.q(&f, "Sash", u - 0.08, u + 0.08, -0.035, PAVE, 2.9) } } if near { self.bx(&f, "Sash", c - hw, c + hw, -0.08, 0.0, 2.45, 2.56, "klr"); for u in [c - d, c + d] { self.bx(&f, "Sash", u - 0.04, u + 0.04, -0.08, 0.0, PAVE, 2.9, "kbt") } self.bx(&f, "Sash", c - 0.03, c + 0.03, -0.08, -0.02, 2.56, sp + rise, "kbt") } }
                else {
                    for i in 1..n { let u = c - hw + 2.0 * hw * i as f64 / n as f64; let zt = sp + rise * (1.0 - ((u - c) / hw).powi(2)).max(0.0).sqrt(); self.q(&f, "Sash", u - t, u + t, -0.04, zs, zt) }
                    for z in [zs + 0.75, sp] { self.q(&f, "Sash", c - hw, c + hw, -0.035, z - t, z + t) }
                }
                if near { self.bx(&f, "Sash", u0 - 0.09, u0 + 0.09, 0.0, 0.07, zs.max(0.62), 3.42, "kbt") }
            }
            if near { self.bx(&f, "Sash", b - 0.09, b + 0.09, 0.0, 0.07, 0.62, 3.42, "kbt") }
            self.bx(&f, "Sash", a - 0.1, b + 0.1, -0.14, 0.16, 3.4, 3.58, if near { "k" } else { "kb" });
            // the curved roof, its ribs over the posts
            for p in prof.windows(2) {
                for q in cut.windows(2) { let mut roof = |v: &[V3]| if near { self.glp("Glass", v) } else { self.m.poly("WinterTop", v) }; roof(&[w.at(q[0], p[0][0], p[0][1]), w.at(q[1], p[0][0], p[0][1]), w.at(q[1], p[1][0], p[1][1]), w.at(q[0], p[1][0], p[1][1])]) }
                let mut ribs: Vec<(f64, f64)> = cut.iter().map(|u| (*u, 0.14)).collect();
                if near { for q in cut.windows(2) { let n = ((q[1] - q[0]) / 0.7).round().max(1.0) as usize; for i in 1..n { ribs.push((q[0] + (q[1] - q[0]) * i as f64 / n as f64, 0.06)) } } }
                for (u, t) in ribs { let u = u.max(a + t / 2.0).min(b - t / 2.0); self.bar("Sash", w.at(u, p[0][0], p[0][1] + 0.02), w.at(u, p[1][0], p[1][1] + 0.02), if near { t } else { 0.26 }) }
                if near { self.bar("Sash", w.at(a, p[1][0], p[1][1] + 0.01), w.at(b, p[1][0], p[1][1] + 0.01), 0.06) }
            }
            // its ends
            for (u, right) in [(a, false), (b, true)] {
                let mut e: Vec<V3> = vec![w.at(u, dp, 0.0), w.at(u, 0.0, 0.0)];
                e.extend(prof.iter().rev().map(|p| w.at(u, p[0], p[1])));
                if !right { e.reverse() }
                self.glp("Shop", &e);
                let (e0, l) = if right { Wall::of(w.p(b, dp), w.p(b, 0.0)) } else { Wall::of(w.p(a, 0.0), w.p(a, dp)) };
                self.bx(&e0, "Trim", 0.0, l, -0.1, 0.06, 0.0, 0.62, "kb");
                self.q(&e0, "Sash", 0.0, l, 0.03, 3.3, 3.5);
                let n = (l / 0.8).round().max(1.0) as usize;
                for i in 0..=n { let v = (l * i as f64 / n as f64).max(0.05).min(l - 0.05); self.q(&e0, "Sash", v - 0.05, v + 0.05, 0.025, 0.62, if (i == 0) == right { 3.42 } else if i == 0 || i == n { 4.4 } else { 3.9 }) }
            }
        }
        // before it: palms in tubs, small tables
        let o = dp + (room - dp) * 0.55;
        let mut q = Dice::at([w.a[0], w.a[1], 12.0]);
        for (i, u) in cut.iter().enumerate() { if self.m.mid() && (i + if door == usize::MAX { 0 } else { door }) % 2 == 0 || i == door || (door != usize::MAX && i == door + 1) { let c = w.p(u.max(a + 0.3).min(b - 0.3), dp + 0.45); self.palm(c, q.u(0.9, 1.15)) } }
        for (i, p) in cut.windows(2).enumerate() { if i != door && p[1] - p[0] > 1.2 && room - dp > 1.1 { let c = w.p((p[0] + p[1]) / 2.0, o); let shade = (i + self.mode) % 2 == 0; if self.m.mid() || shade { self.small_table(c, PAVE, shade) } } }
    }
    fn small_table(&mut self, c: V2, z: f64, shade: bool) {
        if self.m.near() {
            self.revolve("Trim", c, &[[0.32, z + 0.7], [0.32, z + 0.74], [0.0, z + 0.74]], 10, 0.0);
            self.m.bx("Iron", c[0] - 0.035, c[1] - 0.035, z, c[0] + 0.035, c[1] + 0.035, z + 0.7, "bt");
            for a in [0.0, PI] { self.chair([c[0] + a.cos() * 0.62, c[1]], z, a) }
        }
        if self.m.l == 1 { self.m.bx("Veil", c[0] - 0.36, c[1] - 0.16, z, c[0] + 0.36, c[1] + 0.16, z + 0.4, "b") }
        if shade {
            let n = self.m.pick(8, 6, 4);
            if self.m.l == 1 { self.revolve("Cloth", c, &[[0.92, z + 1.95], [0.92, z + 2.1]], n, 0.0) }
            if self.m.near() { self.m.bx("Sash", c[0] - 0.025, c[1] - 0.025, z + 0.74, c[0] + 0.025, c[1] + 0.025, z + 2.5, "bt"); self.revolve("Cloth", c, &[[0.0, z + 2.46], [0.92, z + 2.08]], n, 0.0); self.revolve("Cloth", c, &[[0.92, z + 1.98], [0.92, z + 2.1]], n, 0.0) }
            self.revolve("Cloth", c, &[[0.92, z + 2.1], [0.0, z + 2.5]], n, 0.0);
        }
    }
    fn palm(&mut self, c: V2, s: f64) {
        let z = PAVE;
        if self.m.l == 2 { self.m.bx("GreenFar", c[0] - 0.42, c[1] - 0.42, z, c[0] + 0.42, c[1] + 0.42, z + 1.9 * s, "b"); return }
        self.revolve("Tub", c, &[[0.27, z], [0.34, z + 0.5], [0.0, z + 0.5]], self.m.pick(8, 5, 4), 0.0);
        let mut t = Dice::at([c[0], c[1], z]);
        let h = z + 0.5 + 0.95 * s;
        if !self.m.near() { if self.m.mid() { self.leaves("Green", [c[0], c[1], h - 0.1], 0.72 * s, 0.75 * s, &[[0.5, 0.0], [1.0, 0.5], [0.4, 1.0]], 0.1) } return }
        self.revolve("Wood", c, &[[0.07, z + 0.5], [0.05, h + 0.1]], 5, 0.0);
        let n = 10;
        for i in 0..n {
            let a = 2.0 * PI * (i as f64 + t.u(-0.2, 0.2)) / n as f64;
            let (d, e) = ([a.cos(), a.sin()], [-a.sin(), a.cos()]);
            let up = t.u(0.35, 0.75);
            let p = |r: f64, y: f64, k: f64| [c[0] + d[0] * r * s + e[0] * k, c[1] + d[1] * r * s + e[1] * k, h + y * s];
            let l = [p(0.0, 0.05, 0.05), p(0.0, 0.05, -0.05), p(0.45, up, 0.15), p(0.45, up, -0.15), p(0.95, up - 0.35, 0.02), p(0.95, up - 0.35, -0.02)];
            for (a, b, c, d) in [(1, 3, 2, 0), (3, 5, 4, 2)] { self.m.quad("Palm", l[a], l[b], l[c], l[d]); self.m.quad("Palm", l[d], l[c], l[b], l[a]) }
        }
    }
    /// The turret at the pavement: shop windows and a corner door, tall windows, or iron and glass.
    fn turret_foot(&mut self, t: Turret) {
        let g = self.lot.ground;
        let p = |a: f64, r: f64| { let a = a.to_radians(); [t.c[0] + a.cos() * r, t.c[1] + a.sin() * r] };
        let near = self.m.near();
        let street = t.a != 135.0;
        for k in -2i32..=2 {
            let a = t.a + 40.0 * k as f64;
            // (on a narrow front the turret also closes the back corner: plain windows there)
            let shop = g == 2 && street;
            let door = shop && k == 0 && t.a == 315.0;
            if self.m.l == 2 { let (w, l) = Wall::of(p(a - 20.0, t.r * 1.02), p(a + 20.0, t.r * 1.02)); self.q(&w, "Base", 0.0, l, 0.0, 0.0, GH); self.q(&w, "ShopFar", l * 0.2, l * 0.8, 0.05, 0.7, 3.5); if door { let q = w.p(l / 2.0, 0.0); self.ways.push((1, q)) } continue }
            let (w, l) = Wall::of(p(a - 11.0, t.r), p(a + 11.0, t.r));
            for (a0, a1) in [(if k == -2 { a - 22.0 } else { a - 11.0 }, a - 11.0), (a + 11.0, a + if k == 2 { 22.0 } else { 29.0 })] { if a1 - a0 > 1.0 { let (v, lv) = Wall::of(p(a0, t.r), p(a1, t.r)); self.solid(&v, 0.0, lv) } }
            let (z0, z1) = if door { (PAVE, 3.4) } else if shop { (0.62, 3.4) } else if g == 3 { (0.55, 3.75) } else { (1.0, 3.7) };
            self.q(&w, "Base", 0.0, l, 0.0, 0.0, z0); self.q(&w, "Base", 0.0, l, 0.0, z1, GH);
            self.jamb(&w, "Base", 0.0, l, 0.2, z0, z1, false);
            if door {
                self.leaves_of(&w, 0.0, l, -0.17, 2.5); self.gl(&w, "Shop", 0.0, l, -0.2, 2.5, z1);
                if near { self.bx(&w, "Door", 0.0, l, -0.2, -0.08, 2.46, 2.58, "klr") }
                let q = w.p(l / 2.0, 0.0); self.ways.push((1, q));
            } else if shop {
                self.gl(&w, "Shop", 0.0, l, -0.2, z0, z1);
                if near { for u in [0.035, l - 0.035] { self.bx(&w, "Door", u - 0.035, u + 0.035, -0.2, -0.12, z0, z1, "kbt") } self.bx(&w, "Door", 0.0, l, -0.2, -0.1, 2.5, 2.6, "klr"); self.goods(&w, 0.1, l - 0.1, -0.2) }
            } else { self.sash(&w, 0.0, l, -0.2, z0, z1); if near { self.bx(&w, "Trim", -0.02, l + 0.02, 0.0, 0.1, z0 - 0.14, z0, "k"); self.bx(&w, "Trim", l / 2.0 - 0.13, l / 2.0 + 0.13, 0.0, 0.16, z1 - 0.02, z1 + 0.5, "k") } }
        }
        if g == 2 && street { // an awning round the corner
            let n = self.m.pick(15, 10, 5);
            let (a0, a1) = (t.a - 84.0, t.a + 84.0);
            let striped = Dice::at([self.seed, 6.0, 6.0]).f() < 0.7;
            let (cloth, other) = (if striped && !near { "ClothFar" } else { "Cloth" }, "Cloth2");
            let striped = near && striped;
            let (ri, ro) = (B::arc(&t, t.r + 0.04, a0, a1, n), B::arc(&t, t.r + 1.0, a0, a1, n));
            for i in 0..n {
                let m = if striped && i % 2 == 1 { other } else { cloth };
                self.m.quad(m, at(ro[i], 2.76), at(ro[i + 1], 2.76), at(ri[i + 1], 3.6), at(ri[i], 3.6));
                if self.m.mid() { self.m.quad(m, at(ro[i], 2.54), at(ro[i + 1], 2.54), at(ro[i + 1], 2.76), at(ro[i], 2.76)) }
                if near { self.m.quad(m, at(ri[i], 3.57), at(ri[i + 1], 3.57), at(ro[i + 1], 2.73), at(ro[i], 2.73)); self.m.quad(m, at(ro[i + 1], 2.54), at(ro[i], 2.54), at(ro[i], 2.76), at(ro[i + 1], 2.76)) }
            }
            for (i, e) in [(0, false), (n, true)] { let p = [at(ro[i], 2.76), at(ri[i], 2.76), at(ri[i], 3.6)]; if e { self.m.poly(cloth, &p) } else { self.m.poly(cloth, &[p[1], p[0], p[2]]) } }
        }
    }
}
