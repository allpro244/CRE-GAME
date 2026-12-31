//! SWEEPING BASE OFFICE, after the W. R. Grace Building, 1114 Avenue of the Americas, New York, 1974: the wall stands far out at
//! the street and rises in one smooth curve to a straight shaft, stone ribs with dark strips of glass between them all the way
//! up, plain end walls with a few upright strips of windows, two dark floors of machines behind the ribs and a band of stone
//! over them. The front always sweeps. Shapes: front and back sweep; only the front does, further out; a gentler sweep on all
//! four sides.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const GH: f64 = 6.8;
const FL: f64 = 3.85;
/// the clear glass of a floor: from, to
const SILL: f64 = 0.80;
const HEAD: f64 = 3.05;
/// from rib to rib, how wide a rib is in front and at the glass, how far that stands behind, and the stone at a corner
const PITCH: f64 = 3.0;
const RIB: f64 = 0.96;
const FOOT: f64 = 1.40;
const DEEP: f64 = 0.95;
const END: f64 = 1.55;
/// the strips of windows in an end wall: how wide, from one to the next, how deep, and the stone at a corner
const SLOT: f64 = 2.60;
const NEXT: f64 = 5.20;
const SET: f64 = 0.75;
const EDGE: f64 = 1.10;
/// the shadow gap under the band at the top: how high, how deep; how far the band stands out
const GAP: f64 = 0.42;
const BACK: f64 = 0.50;
const PROUD: f64 = 0.12;
/// the stone over the openings of the street level
const HEADER: f64 = 1.05;
/// a floor and a window of the game's glass
const ROOM: f64 = 3.55;
const CELL: f64 = 1.6;

/// The block: its plan on the ground, how far each side (south, east, north, west) stands further in once it is straight, and
/// the curve between: at which heights it bends, and how much of the way out it is there.
struct Body { q: [f64; 4], by: [f64; 4], bends: Vec<V2> }
impl Body {
    fn out(&self, z: f64) -> f64 {
        let b = &self.bends;
        if b.is_empty() || z >= b[b.len() - 1][0] { return 0.0 }
        if z <= b[0][0] { return 1.0 }
        let i = b.iter().position(|p| p[0] > z).unwrap();
        let (p, q) = (b[i - 1], b[i]);
        p[1] + (q[1] - p[1]) * (z - p[0]) / (q[0] - p[0])
    }
    fn plan(&self, z: f64) -> [f64; 4] { let s = 1.0 - self.out(z); [self.q[0] + self.by[3] * s, self.q[1] + self.by[0] * s, self.q[2] - self.by[1] * s, self.q[3] - self.by[2] * s] }
    fn side(&self, z: f64, i: usize) -> Side { sides(&block(self.plan(z), 0.0))[i] }
    /// the heights between which its walls are straight, from `z0` to `z1`
    fn parts(&self, z0: f64, z1: f64) -> Vec<V2> {
        let mut z = vec![z0];
        z.extend(self.bends.iter().map(|b| b[0]).filter(|b| *b > z0 + 0.01 && *b < z1 - 0.01));
        z.push(z1);
        z.windows(2).map(|w| [w[0], w[1]]).collect()
    }
}
/// A piece of a sweeping wall between two heights: `t` along it (0 to 1, at its foot and at its head), `w` out from it.
fn leaning(k: &mut Kit, b: &Body, i: usize, mat: &str, t: V2, z: V2, w: f64, uv: Option<([V2; 4], V2)>) {
    let (p, q) = (b.side(z[0], i), b.side(z[1], i));
    let c = [p.at(t[0] * p.l, w, z[0]), p.at(t[1] * p.l, w, z[0]), q.at(t[1] * q.l, w, z[1]), q.at(t[0] * q.l, w, z[1])];
    match uv { Some((u, s)) => k.m.quad_uv(mat, c[0], c[1], c[2], c[3], u, s), None => k.m.quad(mat, c[0], c[1], c[2], c[3]) }
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    k.foot(1);
    let (hw, hd, n) = (lot.w / 2.0 - 0.30, lot.d / 2.0 - 0.30, lot.floors as i32);
    let q = [-hw, -hd, hw, hd];
    // which sides sweep: front and back; the front; all of them. Never so far that the foot is wider than the front is
    let (mut by, ribbed) = match lot.shape {
        1 => { let b = cl((lot.d - 10.0) * 0.235, 1.3, 8.0).min(lot.w * 0.36 + 1.0); ([b, 0.0, b, 0.0], [true, false, true, false]) }
        2 => { let b = cl((lot.d - 10.0) * 0.36, 1.6, 10.5).min(lot.w * 0.45 + 1.0); ([b, 0.0, 0.0, 0.0], [true, false, true, false]) }
        _ => ([cl((lot.w.min(lot.d) - 9.0) * 0.16, 1.3, 4.8); 4], [true; 4]),
    };
    // how many floors the curve takes: by how far it goes, and never so many that the shaft is short
    let far = by.iter().fold(0.0f64, |a, b| a.max(*b));
    let up = if lot.raised { 0 } else { ((far * 5.4).clamp(21.0, 38.0) / FL).round().min((n as f64 * 0.45 - 1.0).floor()) as i32 };
    if up < 2 { by = [0.0; 4] } else { let most = up as f64 * FL * 0.34; for b in &mut by { *b = b.min(most) } }
    let mut bends = vec![];
    if up >= 2 {
        let (z0, z1) = (GH, k.z(1 + up) + SILL);
        let each = k.m.pick(1, 1, (up as f64 / 4.0).ceil() as i32);
        let mut z = vec![z0];
        for f in 1..=up { if (up - f + 1) % each == 0 { z.push(k.z(f) + SILL) } if k.m.near() { z.push(k.z(f) + HEAD) } }
        z.push(z1);
        bends = z.iter().map(|z| [*z, ((z1 - z) / (z1 - z0)).powf(2.35)]).collect();
    }
    let b = Body { q, by, bends };
    let slim = lot.w.min(lot.d);
    let crown = if lot.under { 0.0 } else if n >= 24 { cl(slim * 0.2, 4.0, 6.6) } else { cl(slim * 0.12, 2.4, 3.8) };
    let (roof, top) = (k.z(n), k.z(n) + crown);
    for i in 0..4 { if ribbed[i] { ribs(&mut k, &b, i, top) } else { plain(&mut k, &b, i, top) } }
    street(&mut k, &b, ribbed, lot.ground);
    // the flat top: a shadow gap, over it a band of the same stone all round, and the roof inside it
    let ring = block(b.plan(top), 0.0);
    let ss = sides(&ring);
    for (i, s) in ss.iter().enumerate() { if ribbed[i] { k.strip(s, "Wall", Some([0.0, s.l]), -DEEP, 0.0, top, false) } }
    if lot.under { k.roof(&ring, top, 1.1, "Wall", "Cap", "Roof", false) } else {
        let y = top + GAP;
        for s in &ss {
            if k.m.l == 2 { k.quad(s, "Slot", s.span(0.0), [top, y], 0.0); continue }
            k.strip(s, "Wall", None, -BACK, 0.0, top, true);
            k.quad(s, "Slot", s.span(-BACK), [top, y], -BACK);
            k.strip(s, "Wall", None, -BACK, PROUD, y, false);
        }
        k.roof(&block(grow(b.plan(top), k.m.pick(PROUD, PROUD, 0.0)), 0.0), y, cl(slim * 0.045, 1.25, 1.75), "Wall", "Cap", "Roof", false);
    }
    k.info.eaves = roof;
    k.area(&block(b.plan(1e4), 0.0), n - up.max(0));
    for f in 0..up.max(0) { let r = block(b.plan(k.z(f) + 1.0), 0.0); k.area(&r, 1) }
    k.info
}
/// The openings between the ribs of a wall `l` long, as shares of it.
fn bays(l: f64) -> Vec<V2> {
    let end = END.min(l * 0.14);
    let n = ((l - 2.0 * end + RIB) / PITCH).round().max(1.0);
    let p = (l - 2.0 * end + RIB) / n;
    (0..n as usize).map(|i| [(end + p * i as f64) / l, (end + p * (i + 1) as f64 - RIB) / l]).collect()
}
/// How the glass of a wall is measured, so that a window is a room and each floor has its own; `bars`: with lines of metal over
/// and under each window.
struct Lay { x0: f64, each: f64, i: usize, n: usize, top: f64, bars: bool }
impl Lay {
    fn uv(&self, t: V2, v: V2) -> ([V2; 4], V2) {
        let x = |t: f64| CELL * (1.0 + 40.0 * self.i as f64 + (t - self.x0) / self.each);
        ([[x(t[0]), v[0]], [x(t[1]), v[0]], [x(t[1]), v[1]], [x(t[0]), v[1]]], [CELL * (40 * self.i + self.n + 64) as f64, self.top])
    }
}
/// One floor after the other behind a wall: clear glass, and dark glass between two floors. From afar one sheet and the bands.
#[allow(clippy::too_many_arguments)]
fn strips(k: &mut Kit, b: &Body, i: usize, t: V2, z: V2, w: f64, lay: &Lay) {
    let n = k.n;
    let room = |f: i32| f as f64 * ROOM;
    let v = |z: f64| (1.0 + (z - GH) / FL) * ROOM;
    if !k.m.near() { for p in b.parts(z[0], z[1]) { leaning(k, b, i, "Glass", t, p, w, Some(lay.uv(t, [v(p[0]), v(p[1])]))) } }
    for f in 1..n {
        let (a, e) = (k.z(f) + SILL, k.z(f) + HEAD);
        if k.m.near() { leaning(k, b, i, "Glass", t, [a, e], w, Some(lay.uv(t, [room(f) + 0.8, room(f) + 3.46]))) }
        let band = [if f == 1 { z[0] } else { k.z(f - 1) + HEAD }, a];
        leaning(k, b, i, "Span", t, band, w + k.m.pick(0.0, 0.02, 0.04), Some(lay.uv(t, [room(f) + 1.0, room(f) + 2.6])));
        if k.m.near() && lay.bars { for y in [[a, a + 0.08], [e - 0.08, e]] { leaning(k, b, i, "Frame", t, y, w + 0.05, None) } leaning(k, b, i, "Frame", t, [k.z(f) - 0.03, k.z(f) + 0.03], w + 0.03, None) }
    }
    // the machines: louvres from the last window to the top
    let y = [k.z(n - 1) + HEAD, z[1]];
    if !k.m.near() { leaning(k, b, i, "Louvre", t, y, w + 0.04, None); return }
    leaning(k, b, i, "Slot", t, y, w, None);
    let m = ((y[1] - y[0]) / 0.42).round().max(1.0);
    let each = (y[1] - y[0]) / m;
    let s = b.side(y[1], i);
    for j in 0..m as usize { let y = y[0] + each * (j as f64 + 0.2); let u = [t[0] * s.l, t[1] * s.l]; k.quad(&s, "Louvre", u, [y, y + each * 0.6], w + 0.12); k.strip(&s, "Louvre", Some(u), w, w + 0.12, y + each * 0.6, true) }
}
/// A side with ribs, up to `top`.
fn ribs(k: &mut Kit, b: &Body, i: usize, top: f64) {
    let l = b.side(top, i).l;
    let c = bays(l);
    let (p, r) = ((c[0][1] - c[0][0]) + RIB / l, RIB / l);
    strips(k, b, i, [c[0][0] - 0.1 / l, c[c.len() - 1][1] + 0.1 / l], [GH, top], -DEEP, &Lay { x0: c[0][0] - r / 2.0, each: p, i, n: c.len(), top: ROOM * (k.n + 6) as f64, bars: true });
    let more = (FOOT - RIB) / 2.0 / l;
    // (the ledge at the foot of the strips, over the street level)
    let s = b.side(GH, i);
    k.strip(&s, "Wall", Some([c[0][0] * s.l - 0.2, c[c.len() - 1][1] * s.l + 0.2]), -DEEP - 0.02, 0.0, GH, true);
    // the joints of the stone, close up
    if k.m.near() { k.m.fine = true; for f in 1..k.n { let y = k.z(f) + 0.02; for j in 0..=c.len() { let t = [if j == 0 { 0.0 } else { c[j - 1][1] }, if j == c.len() { 1.0 } else { c[j][0] }]; leaning(k, b, i, "Joint", t, [y, y + 0.035], 0.006, None) } } k.m.fine = false }
    for z in b.parts(GH, top) {
        let (s, e) = (b.side(z[0], i), b.side(z[1], i));
        for j in 0..=c.len() {
            let t = [if j == 0 { 0.0 } else { c[j - 1][1] }, if j == c.len() { 1.0 } else { c[j][0] }];
            leaning(k, b, i, "Wall", t, z, 0.0, None);
            // its sides, a little wider at the glass
            let at = |s: &Side, t: f64, w: f64, z: f64| s.at(t * s.l, w, z);
            if j > 0 { let x = t[0] - more; k.m.quad("Wall", at(&s, x, -DEEP, z[0]), at(&s, t[0], 0.0, z[0]), at(&e, t[0], 0.0, z[1]), at(&e, x, -DEEP, z[1])) }
            if j < c.len() { let x = t[1] + more; k.m.quad("Wall", at(&s, t[1], 0.0, z[0]), at(&s, x, -DEEP, z[0]), at(&e, x, -DEEP, z[1]), at(&e, t[1], 0.0, z[1])) }
        }
        // a slim bar up the middle of each window
        if k.m.near() { for c in &c { let (m, h) = ((c[0] + c[1]) / 2.0, 0.035 / l); leaning(k, b, i, "Frame", [m - h, m + h], z, -DEEP + 0.06, None) } }
    }
}
/// An end wall: stone in the outline of the curve, and strips of windows evenly in its straight part.
fn plain(k: &mut Kit, b: &Body, i: usize, top: f64) {
    let s = b.side(top, i);
    let along = |p: V2| (p[0] - s.a[0]) * s.d[0] + (p[1] - s.a[1]) * s.d[1];
    for z in b.parts(GH, top) {
        let (p, q) = (b.side(z[0], i), b.side(z[1], i));
        let (a, e) = ([along(p.a), along(q.a)], [along(p.a) + p.l, along(q.a) + q.l]);
        if a[0] < -1e-3 { k.m.poly("Wall", &[s.at(a[0], 0.0, z[0]), s.at(0.0, 0.0, z[0]), s.at(0.0, 0.0, z[1]), s.at(a[1], 0.0, z[1])]) }
        if e[0] > s.l + 1e-3 { k.m.poly("Wall", &[s.at(s.l, 0.0, z[0]), s.at(e[0], 0.0, z[0]), s.at(e[1], 0.0, z[1]), s.at(s.l, 0.0, z[1])]) }
    }
    let c = slots(&s);
    let mut x = 0.0;
    for c in &c { k.quad(&s, "Wall", [x, c[0]], [GH, top], 0.0); x = c[1] }
    k.quad(&s, "Wall", [x, s.l], [GH, top], 0.0);
    if k.m.near() { k.m.fine = true; for f in 1..k.n { let y = k.z(f) + 0.02; let o = b.side(y + 0.035, i); let (mut x, e) = (along(o.a), along(o.a) + o.l); for c in c.iter().copied().chain([[e, e]]) { k.quad(&s, "Joint", [x, c[0]], [y, y + 0.035], 0.006); x = c[1] } } k.m.fine = false }
    let set = k.m.pick(SET, SET, 0.12);
    // (a block with straight walls, seen by the glass, which has its own bar up the middle of each strip)
    let g = Body { q: b.plan(1e4), by: [0.0; 4], bends: vec![] };
    let each = if c.len() > 1 { c[1][0] - c[0][0] } else { NEXT };
    let past = k.m.pick(0.03, 0.03, 0.3);
    let t = [c[0][0] - past, c[c.len() - 1][1] + past].map(|u| u / s.l);
    strips(k, &g, i, t, [GH, top], -set, &Lay { x0: (c[0][0] + c[0][1]) / 2.0 / s.l, each: each / s.l, i, n: c.len(), top: ROOM * (k.n + 6) as f64, bars: false });
    if k.m.mid() { for c in &c { k.cheeks(&s, "Wall", *c, [-set, 0.0], [GH, top]); k.strip(&s, "Wall", Some(*c), -set, 0.0, GH, true); k.strip(&s, "Wall", Some(*c), -set, 0.0, top, false) } }
}
/// The strips of windows of an end wall: as wide as the stone between them, or a little less.
fn slots(s: &Side) -> Vec<V2> {
    // (three at least, or a short wall has two dark lines instead of a rhythm)
    let room = s.l - 2.0 * EDGE;
    let each = room / (room / NEXT).round().max((room / 2.7).floor().clamp(1.0, 3.0));
    spread(s.l, EDGE, each, SLOT.min(each * 0.52))
}
/// The openings at the foot of an end wall: under every strip of windows, and with `more` on in the same steps under the curve.
fn feet(b: &Body, i: usize, more: bool) -> Vec<V2> {
    let (s, f) = (b.side(1e4, i), b.side(0.0, i));
    let off = (s.a[0] - f.a[0]) * f.d[0] + (s.a[1] - f.a[1]) * f.d[1];
    let mut c: Vec<V2> = slots(&s).iter().map(|c| [c[0] + off, c[1] + off]).collect();
    let each = if c.len() > 1 { c[1][0] - c[0][0] } else { NEXT };
    while more && c[0][0] - each > 1.3 { let u = c[0].map(|x| x - each); c.insert(0, u) }
    while more && c[c.len() - 1][1] + each < f.l - 1.3 { let u = c[c.len() - 1].map(|x| x + each); c.push(u) }
    c
}

/// The bays of a front in groups with a pier between two: alike from both ends, the entrance's in the middle.
fn groups(n: usize) -> Vec<[usize; 2]> {
    let c = if n < 2 { n } else { 2 + n % 2 };
    let half = |m: usize| -> Vec<usize> { if m == 0 { vec![] } else if m % 2 == 0 { vec![2; m / 2] } else if m == 1 { vec![1] } else { [vec![3], vec![2; (m - 3) / 2]].concat() } };
    let h = half((n - c) / 2);
    let all = [h.clone(), vec![c], h.into_iter().rev().collect()].concat();
    all.iter().scan(0, |a, g| { let r = [*a, *a + g]; *a += g; Some(r) }).collect()
}
/// The street level, cut into the foot of the curve. 1: a tall hall of glass deep between the ribs, which come down to the
/// pavement; 2: shops; 3: a covered walk behind piers, with glass along it.
fn street(k: &mut Kit, b: &Body, ribbed: [bool; 4], ground: u8) {
    let shop = Shop { frame: "Frame", foot: "Foot", board: "Board", deep: 0.55, pane: 1.6, ..SHOP };
    let tall = Win { panes: Panes::Tee(2), frame: "Frame", deep: 0.55, bar: 0.08, glass: "Lobby", ..WIN };
    let ss = sides(&block(b.q, 0.0));
    for (i, s) in ss.iter().enumerate() {
        if !ribbed[i] {
            // an end wall: its strips of windows come down to the pavement; with shops or a walk a shopfront under each
            let shops = ground == 2 && s.street();
            let c: Vec<V2> = feet(b, i, ground != 1).iter().map(|c| if shops { [c[0] - 0.55, c[1] + 0.55] } else { *c }).collect();
            let holes: Vec<Hole> = c.iter().map(|c| hole(*c, if shops { 0.0 } else if s.street() { 0.12 } else { 1.0 }, if ground == 1 { GH - 0.004 } else { GH - HEADER })).collect();
            k.panel(s, "Wall", s.span(0.0), [0.0, GH], 0.0, &holes);
            for (j, h) in holes.iter().enumerate() { if shops { k.shop(s, h, 0.0, "Wall", &shop, Some(if j % 2 == 0 { 0.2 } else { 0.8 })) } else { k.win(s, h, 0.0, "Wall", &Win { deep: SET, ..tall }) } }
            continue;
        }
        let c = bays(b.side(1e4, i).l).into_iter().map(|c| [c[0] * s.l, c[1] * s.l]).collect::<Vec<_>>();
        let g = groups(c.len());
        let mid = g.len() / 2;
        if ground == 1 || !s.street() {
            let deep = if s.street() { 1.55 } else { 0.95 };
            let mut holes: Vec<(Hole, bool)> = vec![];
            for (j, [a, e]) in g.iter().enumerate() {
                if j == mid && s.main() { holes.push((hole([c[*a][0], c[e - 1][1]], 0.0, GH - HEADER), true)) } else { for c in &c[*a..*e] { holes.push((hole(*c, if s.street() { 0.12 } else { 1.0 }, GH - 0.004), false)) } }
            }
            k.panel(s, "Wall", s.span(0.0), [0.0, GH], 0.0, &holes.iter().map(|h| h.0).collect::<Vec<_>>());
            for (h, way) in &holes {
                k.win(s, h, 0.0, "Wall", &Win { panes: if *way { Panes::Tee(((h.w() / 1.5).round() as u8).max(2)) } else { Panes::Tee(1) }, deep, ..tall });
                if *way { portal(k, s, h.mid(), h.w(), deep) }
            }
            continue;
        }
        let head = GH - HEADER;
        let holes: Vec<Hole> = g.iter().map(|[a, e]| hole([c[*a][0], c[e - 1][1]], 0.0, head)).collect();
        k.panel(s, "Wall", s.span(0.0), [0.0, GH], 0.0, &holes);
        if ground == 2 { for (j, h) in holes.iter().enumerate() {
            if j == mid && s.main() { k.win(s, h, 0.0, "Wall", &Win { panes: Panes::Tee(((h.w() / 1.5).round() as u8).max(2)), deep: 0.9, ..tall }); portal(k, s, h.mid(), h.w(), 0.9) }
            else { k.shop(s, h, 0.0, "Wall", &shop, Some(if j % 2 == 0 { 0.2 } else { 0.8 })) }
        } } else { walk(k, s, &holes, head) }
    }
    if ground == 3 { return }
    let r = grow(b.q, -0.4);
    if k.m.near() { k.m.poly("Foot", &block(r, 0.0).iter().map(|p| at(*p, 0.03)).collect::<Vec<_>>()) }
}
/// The entrance: double doors in a frame of metal set in the glass, and a flat roof of metal over the pavement.
fn portal(k: &mut Kit, s: &Side, c: f64, wide: f64, deep: f64) {
    let half = (wide / 2.0 - 0.15).min(2.4);
    if half > 1.9 { for x in [-1.0, 1.0] { k.door(s, [c + x * 1.15 - 0.95, c + x * 1.15 + 0.95], 0.0, 2.75, -deep + 0.14, "Frame", "Lobby", 2) } }
    else { k.door(s, [c - half.min(1.1), c + half.min(1.1)], 0.0, 2.75, -deep + 0.14, "Frame", "Lobby", 2) }
    k.bx(s, "Frame", [c - wide / 2.0, c + wide / 2.0], [-deep, 1.25], [3.25, 3.62], "k");
    if k.m.near() { k.strip(s, "Glow", Some([c - wide / 2.0 + 0.25, c + wide / 2.0 - 0.25]), -deep + 0.3, 1.0, 3.244, false) }
}
/// A covered walk behind the piers: its ceiling with lights, and along it glass with doors.
fn walk(k: &mut Kit, s: &Side, holes: &[Hole], head: f64) {
    let (back, thick) = (-3.1, -1.05);
    let (a, e) = (holes[0].u[0], holes[holes.len() - 1].u[1]);
    if k.m.l == 2 { for h in holes { k.pane(s, "Lobby", [h.u[0] - 0.3, h.u[1] + 0.3], [-0.4, head + 0.3], -0.35, 0.0) } return }
    for h in holes { k.cheeks(s, "Wall", h.u, [thick, 0.0], [0.0, head]); k.strip(s, "Wall", Some(h.u), thick, 0.0, head, false) }
    // (the backs of the piers and of the wall over them, seen from the walk)
    if k.m.near() { for w in holes.windows(2) { let u = [w[0].u[1], w[1].u[0]]; k.m.quad("Wall", s.at(u[1], thick, 0.0), s.at(u[0], thick, 0.0), s.at(u[0], thick, head), s.at(u[1], thick, head)) } }
    k.cheeks(s, "Wall", [a, e], [back, thick], [0.0, head]);
    k.strip(s, "Ceiling", Some([a, e]), back, thick, head, false);
    k.strip(s, "Foot", Some([a, e]), back, 0.0, 0.03, true);
    if k.m.near() { k.strip(s, "Glow", Some([a + 0.4, e - 0.4]), -2.35, -2.15, head - 0.01, false) }
    let w = Win { panes: Panes::Tee(3), frame: "Frame", deep: 0.12, bar: 0.08, glass: "Lobby", ..WIN };
    let n = ((e - a) / 4.6).round().max(1.0);
    let each = (e - a) / n;
    for j in 0..n as usize {
        let u = [a + each * j as f64, a + each * (j + 1) as f64];
        let h = hole([u[0] + 0.12, u[1] - 0.12], 0.0, head);
        k.panel(s, "Frame", u, [0.0, head], back, &[h]);
        k.win(s, &h, back, "Frame", &w);
        if j == n as usize / 2 || j % 3 == 1 { let c = h.mid(); k.door(s, [c - 1.0, c + 1.0], 0.0, 2.75, back + 0.1, "Frame", "Lobby", 2) }
    }
}
