//! WOVEN BRICK OFFICE, after 515 Seventh Avenue, New York (Kohn Pedersen Fox, shown 2025): slim brick ribs from the street to
//! the roof, and between them bands of three brick courses that stand a floor higher in every other bay, so that the wall is
//! woven like a basket. The panes are large low down and get finer on the way up, one bay after another: a new rib starts on
//! a band wherever it halves a bay. A row of dark slots between ribs ends it.
//! Shapes: a sheer block; two steps at the top, each a bay in; a cut street corner.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const GH: f64 = 5.7;
const FL: f64 = 3.85;
/// a rib, one of the slim ribs that halve a bay near the top, how far each stands out in front of the glass, and how far the
/// bands do (between slim ribs, less)
const RIB: f64 = 0.50;
const SLIM: f64 = 0.24;
const OUT: f64 = 0.50;
const SOFT: f64 = 0.26;
const BAND: f64 = 0.36;
const THIN_BAND: f64 = 0.20;
/// a band reaches from so far under a floor to so far over it
const UNDER: f64 = 0.72;
const OVER: f64 = 0.34;
/// where in the wall the glass stands: 0 is the sheet its frames are cut from
const GLASS: f64 = 0.02;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.28 - OUT, lot.d / 2.0 - 0.28 - OUT, lot.floors as i32);
    let slim = lot.w.min(lot.d);
    let base = if lot.ground == 3 && n >= 4 { 2 } else { 1 };
    k.foot(base);
    let q = [-hw, -hd, hw, hd];
    let cut = if lot.shape == 3 && slim > 9.0 { (slim * 0.15).clamp(1.9, 4.6) } else { 0.0 };
    // the steps of the top, each as wide as a bay where the block has the room for it
    let (nx, ny) = (bays(2.0 * hw), bays(2.0 * hd));
    let most = if lot.shape != 2 || slim < 9.5 || n < 5 { 0 } else if n >= 14 && slim > 19.0 { 2 } else { 1 };
    let each = if n >= 32 { 4 } else if n >= 18 { 3 } else if n >= 10 { 2 } else { 1 };
    let whole = nx >= 6 && ny >= 6;
    let step = |l: f64, n: usize| if whole { (l - RIB) / n as f64 } else { (slim * 0.10).clamp(1.2, 2.2) };
    let (sx, sy) = (step(2.0 * hw, nx), step(2.0 * hd, ny));
    let main = n - most * each;
    // the ribs that halve the wide bays start from floor `a` on, the slim ones from floor `c` on, over `late` pairs of floors
    let up = n - base;
    let a = if lot.raised || up < 4 { 0 } else { base + ((up as f64 * 0.17).round() as i32).max(1) };
    let c = if lot.under || up < 6 { i32::MAX } else { n - ((up as f64 * 0.42).round() as i32).max(3) };
    let weave = Weave { a, c, late: (up / 7).clamp(0, 5) as usize };

    let ring = block(q, cut);
    let ss = sides(&ring);
    foot(&mut k, &ss, lot.ground, base);
    let z = k.z(base) - UNDER;
    let z = belt(&mut k, &ss, z, UNDER + OVER);
    walls(&mut k, &ss, z, base, main, weave, None);
    top(&mut k, &ring, &ss, main, most == 0 && !lot.under, most == 0);
    k.area(&ring, main);
    for i in 1..=most {
        let t = i as f64;
        let ring = rect(-hw + sx * t, -hd + sy * t, hw - sx * t, hd - sy * t);
        let ss = sides(&ring);
        let f = main + (i - 1) * each;
        let own = whole.then(|| [nx - 2 * i as usize, ny - 2 * i as usize]);
        let z = k.z(f);
        walls(&mut k, &ss, z, f, f + each, weave, own);
        top(&mut k, &ring, &ss, f + each, i == most && !lot.under, i == most);
        k.area(&ring, each);
    }
    k.info
}
#[derive(Clone, Copy)]
struct Weave { a: i32, c: i32, late: usize }
/// How many bays of the middle weave a wall `l` long has: an even number, so that the wide weave takes them in pairs.
fn bays(l: f64) -> usize { if l < 4.8 { 1 } else { 2 * round_even(l / 6.3).max(1.0) as usize } }
/// The lines the ribs of a wall stand on, `n` bays of them.
fn lines(s: &Side, n: usize) -> Vec<f64> { let e = RIB / 2.0; (0..=n).map(|i| e + (s.l - 2.0 * e) * i as f64 / n as f64).collect() }
/// One wall's weave, counted in halves of a bay (cells): the lines of its ribs, how many cells stand before it round the
/// block, and the floor each rib starts from.
struct Cloth { x: Vec<f64>, start: Vec<i32> , before: usize }
impl Cloth {
    fn new(s: &Side, n: usize, before: usize, w: Weave) -> Cloth {
        let x = lines(s, 2 * n);
        // (a rib starts on a band of the bay it halves: every second floor has one there)
        let from = |low: i32, i: usize| { if low == i32::MAX { return low } let f = low + 2 * ([1, 3, 0, 2][i % 4] * w.late / 4) as i32; f + (f + i as i32) % 2 };
        let first = |j: usize| if w.a > 0 { from(w.a, (before + j) / 4) } else { i32::MIN };
        let start = (0..x.len()).map(|j| {
            if j == 0 || j == 2 * n || j % 4 == 0 { i32::MIN }
            else if j % 2 == 0 { first(j) }
            else { let mut f = from(w.c, (before + j) / 2); let own = if n > 1 { first(j / 4 * 4 + 2) } else { i32::MIN }; while f != i32::MAX && f <= own { f += 2 } f }
        }).collect();
        Cloth { x, start, before }
    }
    /// the bays of floor `f`: the lines of the ribs on both sides of each. From afar the slim ribs are left out.
    fn bays(&self, f: i32, slim: bool) -> Vec<[usize; 2]> { let l: Vec<usize> = (0..self.x.len()).filter(|j| self.start[*j] <= f && (slim || j % 2 == 0)).collect(); l.windows(2).map(|w| [w[0], w[1]]).collect() }
    /// does this bay have a band at the foot of floor `f`? Every second floor, and the bay beside it on the floors between.
    fn tied(&self, f: i32, b: [usize; 2]) -> bool { (f as usize + (self.before + b[0]) / (b[1] - b[0])) % 2 == 0 }
    /// the rib on line `j`: the two at the ends turn the corner
    fn rib(&self, s: &Side, j: usize) -> V2 {
        let h = if j % 2 == 1 { SLIM } else { RIB } / 2.0;
        if j == 0 { [s.u0(OUT), RIB] } else if j + 1 == self.x.len() { [s.l - RIB, s.u1(OUT)] } else { [self.x[j] - h, self.x[j] + h] }
    }
    fn gap(&self, s: &Side, b: [usize; 2]) -> V2 { [self.rib(s, b[0])[1], self.rib(s, b[1])[0]] }
}
/// A course all round, in front of the ribs: three of brick, `h` high. Returns its top. (From further off it is one.)
fn belt(k: &mut Kit, ss: &[Side], z: f64, h: f64) -> f64 {
    let (e, c) = (OUT + 0.10, (h - 0.28) / 3.0);
    if !k.m.near() { return k.ledge(ss, "BandM", z, 0.0, &[[h, e]]) }
    k.ledge(ss, "Band", z, 0.0, &[[c, e], [0.14, e - 0.14], [c, e], [0.14, e - 0.14], [c, e]])
}
/// One band between two ribs: three courses of brick in front of a darker one.
fn band(k: &mut Kit, s: &Side, u: V2, z: f64, out: f64, street: bool) {
    let (y0, y1) = (z - UNDER, z + OVER);
    match k.m.l {
        0 if street || k.lean < 2 => {
            let (c, gap) = (0.27, (y1 - y0 - 3.0 * 0.27) / 2.0);
            k.quad(s, "Joint", u, [y0 + 0.02, y1 - 0.02], out * 0.5);
            for i in 0..3 { let y = y0 + (c + gap) * i as f64; k.bx(s, "Band", u, [0.0, out], [y, y + c], if z > 45.0 || !street { "klrb" } else { "klr" }) }
        }
        1 if !street => k.quad(s, "BackM", u, [y0, y1 + 0.34], out),
        0 | 1 => k.bx(s, if k.m.l == 1 && street { "BandM" } else { "Band" }, u, [0.0, out], [y0, y1], if k.m.near() && z < 45.0 { "klr" } else { "klrb" }),
        _ => {}
    }
}
/// The woven walls of one block from floor `f0` to `f1`. `own`: how many bays its two pairs of walls have.
fn walls(k: &mut Kit, ss: &[Side], z0: f64, f0: i32, f1: i32, w: Weave, own: Option<[usize; 2]>) {
    let z = [z0, k.z(f1) - UNDER];
    let mut before = 0;
    for (j, s) in ss.iter().enumerate() {
        let n = own.map_or(bays(s.l), |o| o[j % 2]);
        let street = s.street();
        let c = Cloth::new(s, n, before, w);
        before += 2 * n;
        let slim = k.m.l < 2;
        // the glass and its frames
        if k.m.near() {
            k.quad(s, "Frame", [0.0, s.l], z, 0.0);
            for f in f0..f1 {
                let under = c.bays(f - 1, true);
                for b in c.bays(f, true) {
                    let u = c.gap(s, b);
                    let foot = f > f0 && under.iter().any(|p| p[0] <= b[0] && p[1] >= b[1] && c.tied(f, *p));
                    let (lo, hi) = (if foot { OVER + 0.05 } else { 0.10 }, if f + 1 == f1 || c.tied(f + 1, b) { UNDER + 0.05 } else { 0.16 });
                    let lights = ((u[1] - u[0]) / 2.7).round().max(1.0) as usize;
                    for p in split(&[[u[0] + 0.07, u[1] - 0.07]], lights, 0.08) { k.next(); k.pane(s, "Glass", p, [(k.z(f) + lo).max(z[0]), (k.z(f + 1) - hi).min(z[1])], GLASS, 0.0) }
                }
            }
        } else {
            k.glazing(s, "Glass", [0.0, s.l], z, 0.0, (c.x[2] - c.x[0]).min(3.2));
            if k.m.l == 1 { for f in f0 + 1..f1 { k.quad(s, "Frame", [0.0, s.l], [k.z(f) - 0.16, k.z(f) + 0.10], GLASS) } }
        }
        // the bands
        for f in f0 + 1..f1 {
            // (the backs from afar: one right along, not so high)
            if !slim && !street { k.quad(s, "BackF", [0.0, s.l], [k.z(f) - UNDER * 0.6, k.z(f) + OVER * 0.6], BAND * 0.5); continue }
            // (where slim ribs are left out from afar, the bands are so much higher)
            if !slim { for b in c.bays(f - 1, false) { if c.tied(f, b) { let fine = b[1] - b[0] == 2 && c.start[b[0] + 1] < f; let by = if fine { 0.32 } else { 0.0 }; k.quad(s, "BandF", c.gap(s, b), [k.z(f) - UNDER - 0.04 - by, k.z(f) + OVER + 0.16 + by], BAND) } } continue }
            for b in c.bays(f - 1, true) { if c.tied(f, b) { band(k, s, c.gap(s, b), k.z(f), if b[1] - b[0] == 1 { THIN_BAND } else { BAND }, street) } }
        }
        // the ribs in front of it all (flat from afar, and as much wider as one sees of their sides)
        for j in 0..c.x.len() {
            if c.start[j] >= f1 || !slim && j % 2 == 1 { continue }
            let late = c.start[j] > f0;
            let y = [if late { k.z(c.start[j]) + if slim { OVER } else { 0.0 } } else { z[0] }, z[1]];
            let u = c.rib(s, j);
            let end = j == 0 || j + 1 == c.x.len();
            if !slim { let by = if end { 0.0 } else { 0.08 }; k.quad(s, "WallF", [u[0] - by, u[1] + by], y, OUT) }
            else if j % 2 == 0 { k.bx(s, "Wall", u, [0.0, OUT], y, if late { "kt" } else { "kbt" }) }
            else if k.m.near() { k.bx(s, "Wall", u, [0.0, SOFT], y, "kt") }
            else { k.quad(s, "RibM", u, y, SOFT) }
        }
        if !slim { k.cheeks(s, "WallF", [RIB, s.l - RIB], [0.0, OUT], z) }
    }
}
/// The top of a block: a belt, then a row of dark slots between the ribs, which go on, and a last belt under a flat stone.
/// `last`: the roof; else a terrace with a low parapet.
fn top(k: &mut Kit, ring: &[V2], ss: &[Side], f: i32, high: bool, last: bool) {
    let z = k.z(f);
    let y = belt(k, ss, z - UNDER, UNDER + OVER);
    if !high {
        k.roof(ring, z, 0.95 + y - z, "Wall", "Cap", "Roof", !last);
        return;
    }
    let least = ss.iter().map(|s| s.l).fold(f64::MAX, f64::min).max(k.n as f64 * 0.4);
    let h = (k.n as f64 * 0.16).clamp(0.9, 2.8).min(least * 0.24);
    for s in ss {
        let x = lines(s, 2 * bays(s.l));
        let last = x.len() - 1;
        k.quad(s, "Slot", s.span(0.02), [y, y + h], 0.02);
        for j in 0..=last {
            let end = j == 0 || j == last;
            if j % 2 == 1 { if k.m.near() { k.bx(s, "Wall", [x[j] - SLIM / 2.0, x[j] + SLIM / 2.0], [0.0, SOFT], [y, y + h], "kbt") } else if k.m.l == 1 { k.quad(s, "RibM", [x[j] - SLIM / 2.0, x[j] + SLIM / 2.0], [y, y + h], SOFT) } continue }
            let u = if j == 0 { [s.u0(OUT), RIB] } else if end { [s.l - RIB, s.u1(OUT)] } else { [x[j] - RIB / 2.0, x[j] + RIB / 2.0] };
            if k.m.l < 2 { k.bx(s, "Wall", u, [0.0, OUT], [y, y + h], "kbt") } else { let by = if end { 0.0 } else { 0.14 }; k.quad(s, "WallF", [u[0] - by, u[1] + by], [y, y + h], OUT) }
        }
        if k.m.l == 2 { k.cheeks(s, "WallF", [RIB, s.l - RIB], [0.0, OUT], [y, y + h]) }
    }
    let t = belt(k, ss, y + h, UNDER + OVER);
    k.steps(ss, "Cap", t, 0.0, &[[0.14, OUT + 0.18]]);
    // (the roof lies high behind the slots, so that its parapet is a low one)
    let deck = (t - 1.55).max(z);
    k.roof(ring, deck, t + 0.02 - deck, "Wall", "Cap", "Roof", false);
}
/// The street floors: brick piers on dark stone with tall glass between them. 1: a lobby; 2: shops; 3: showrooms two floors
/// tall.
fn foot(k: &mut Kit, ss: &[Side], ground: u8, base: i32) {
    let top = k.z(base) - UNDER;
    let two = ground == 3 && base > 1;
    for s in ss {
        let n = (bays(s.l) / 2).max(1);
        let x = lines(s, n);
        let wide = 0.92;
        let pier = |i: usize, o: f64, by: f64| -> V2 { if i == 0 { [s.u0(o), RIB + 0.30 + by] } else if i == n { [s.l - RIB - 0.30 - by, s.u1(o)] } else { [x[i] - wide / 2.0 - by, x[i] + wide / 2.0 + by] } };
        let cols: Vec<V2> = (0..n).map(|i| [pier(i, 0.0, 0.0)[1], pier(i + 1, 0.0, 0.0)[0]]).collect();
        let u = s.span(0.0);
        let mid = if s.main() { n / 2 } else { usize::MAX };
        if !s.street() {
            let c = split(&cols, 2, 0.5);
            let rows = [vec![[1.2, GH - 1.3]], k.rows(1, base, 0.5, FL - 0.9)].concat();
            k.windows(s, &Grid { mat: "Wall", u, z: [0.0, top], cols: &c, rows: &rows, win: &Win { panes: Panes::One, deep: 0.25, ..WIN }, ..GRID });
        } else {
            let head = top - 0.12;
            let holes: Vec<Hole> = cols.iter().enumerate().map(|(i, c)| hole(*c, if ground == 1 && i != mid { 0.45 } else { 0.0 }, head)).collect();
            k.panel(s, "Band", u, [0.0, top], 0.0, &holes);
            // (from afar the parts of a window draw no jambs of their own)
            if k.m.l == 2 { for h in &holes { k.cheeks(s, "Band", h.u, [-0.38, 0.0], h.z) } }
            // (the door of the house comes first in the list of doors)
            let mut order: Vec<usize> = (0..n).collect();
            order.sort_by_key(|i| *i != mid);
            for i in order {
                let h = &holes[i];
                if h.z[0] > 0.0 && k.m.mid() { k.bx(s, "Granite", h.u, [0.0, 0.10], [0.0, h.z[0]], "kb") }
                if i == mid { door(k, s, h, two) }
                else if ground == 1 { k.win(s, h, 0.0, "Band", &Win { panes: Panes::Tee(((h.w() / 1.5).round() as u8).max(1)), glass: "Lobby", frame: "Metal", deep: 0.35, bar: 0.09, sill: "Granite", ..WIN }) }
                else {
                    let low = if two { GH - 0.55 } else { head };
                    k.shop(s, &hole(h.u, 0.0, low), 0.0, "Band", &Shop { frame: "Metal", foot: "Granite", board: "Board", deep: 0.35, pane: 1.5, awning: if ground == 2 { "Awning" } else { "" }, ..SHOP }, Some(if h.w() < 2.6 { 0.5 } else if i % 2 == 0 { 0.22 } else { 0.78 }));
                    if two { upper(k, s, h, low) }
                }
            }
        }
        if k.m.l == 2 { k.cheeks(s, "WallF", [RIB + 0.30, s.l - RIB - 0.30], [0.0, OUT], [0.0, top]) }
        // the piers: brick with a groove up the middle, on a foot of dark stone
        for i in 0..=n {
            k.pier(s, if k.m.l < 2 { "Wall" } else { "WallF" }, pier(i, OUT, 0.0), [0.0, OUT], [0.75, top], false);
            let o = OUT + 0.06;
            if k.m.l < 2 { k.pier(s, "Granite", pier(i, o, 0.05), [0.0, o], [0.0, 0.75], true) } else { k.quad(s, "Granite", pier(i, o, 0.05), [0.0, 0.75], o) }
            if k.m.near() && s.street() && i > 0 && i < n { k.quad(s, "Joint", [x[i] - 0.07, x[i] + 0.07], [0.75, top], OUT + 0.006) }
        }
    }
}
/// the upper floor of a showroom: its own sheets of glass over a panel of metal
fn upper(k: &mut Kit, s: &Side, h: &Hole, low: f64) {
    let at = GH + 0.25;
    k.quad(s, "Metal", h.u, [low, at], -0.14);
    if k.m.mid() { k.strip(s, "Metal", Some(h.u), -0.36, -0.14, at, true); k.cheeks(s, "Band", h.u, [-0.40, 0.0], [low, h.z[1]]); k.strip(s, "Band", Some(h.u), -0.40, 0.0, h.z[1], false) }
    k.win(s, &hole(h.u, at, h.z[1]), -0.04, "Band", &Win { panes: Panes::Leaves(((h.w() / 1.5).round() as u8).max(1)), frame: "Metal", deep: 0.31, bar: 0.09, ..WIN });
}
/// The entrance of the house: a portal of metal with glass beside the doors, under a flat canopy.
fn door(k: &mut Kit, s: &Side, h: &Hole, two: bool) {
    let c = h.mid();
    let half = (h.w() / 2.0).min(1.7);
    let y = if two { GH - 0.55 } else { h.z[1] };
    for u in [[h.u[0], c - half], [c + half, h.u[1]]] { if u[1] - u[0] > 0.25 { k.win(s, &hole(u, 0.0, y), 0.0, "Band", &Win { panes: Panes::Tee(1), glass: "Lobby", frame: "Metal", deep: 0.35, bar: 0.09, ..WIN }) } }
    k.entrance(s, &hole([c - half, c + half], 0.0, y), 0.0, "Metal", &Entry { frame: "Metal", cover: Cover::Metal("Metal"), ..ENTRY });
    if !k.m.near() { k.cheeks(s, "Metal", [c - half, c + half], [-0.3, 0.0], [0.0, y]) }
    if two { upper(k, s, h, y) }
}
