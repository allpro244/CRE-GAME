//! A WALL OF GLASS, hung in front of the floors: what the glass designs share. A design says how wide its panes are, what is
//! between the glass of two floors, and which metal stands in front (`Skin`), how its block ends (`tiers`, `crown`) and what
//! stands on the street (`Foot`). The glass itself is glass by name (mats.rs COATS, BEHIND).
use crate::kit::*;
use crate::mesh::*;
use crate::Lot;

/// a floor of the game's glass, up, and a pane of it, across (walls.gdshader curtain_wall)
const ROOM: f64 = 3.55;
const CELL: f64 = 1.6;

/// One front: a wall, how many panes it has, and how many the fronts before it had.
#[derive(Clone, Copy, Debug)]
pub struct Front { pub s: Side, pub n: usize, pub first: usize }
impl Front {
    pub fn u(&self, i: usize) -> f64 { self.s.l * i as f64 / self.n as f64 }
    pub fn pane(&self) -> f64 { self.s.l / self.n as f64 }
    /// it is a piece of a rounded corner, or meets one
    pub fn bend(&self) -> bool { soft(self.s.e[0]) || soft(self.s.e[1]) }
}
/// a turn of a rounded corner (Side::e)
fn soft(e: f64) -> bool { e > 0.0 && e < 0.3 }
/// The fronts of an outline with panes about `pane` wide; `even`: always in twos, so that every other line can be a strong one.
pub fn fronts(ring: &[V2], pane: f64, even: bool) -> Vec<Front> {
    let mut first = 0;
    sides(ring).iter().map(|s| {
        let n = if s.l < 2.0 { 1 } else if even { 2 * (s.l / (2.0 * pane)).round().max(1.0) as usize } else { (s.l / pane).round().max(1.0) as usize };
        first += n;
        Front { s: *s, n, first: first - n }
    }).collect()
}

/// How a wall of glass is made up.
#[derive(Clone, Copy)]
pub struct Skin<'a> {
    pub glass: &'a str,
    /// what is between the glass of two floors: opaque glass or metal
    pub span: &'a str,
    /// the thin lines round the glass; the uprights in front, where they are something else ("": the same)
    pub metal: &'a str, pub post: &'a str,
    /// the clear glass of a floor: from, to
    pub low: f64, pub high: f64,
    /// each upright: half as wide, how far it stands out
    pub bar: V2,
    /// every so many panes a stronger one (0: none), half as wide, how far out
    pub strong: usize, pub fin: V2,
    /// a ledge along every floor: its paint ("": none), from how far over the floor, how high, how far out
    pub ledge: &'a str, pub at: f64, pub line: V2,
    /// a bar across the clear glass, so high over the floor (0: none), and with it every so many panes one that opens
    pub rail: f64, pub opens: usize,
    /// other glass some panes have in stripes up the wall, and what is between two floors of it
    pub mix: &'a [[&'a str; 2]],
    /// what is between two floors of all of it, seen from far away
    pub far: &'a str,
}
pub const SKIN: Skin = Skin { glass: "Glass", span: "Span", metal: "Metal", post: "", low: 0.8, high: 3.3, bar: [0.035, 0.08], strong: 0, fin: [0.06, 0.25], ledge: "", at: 0.0, line: [0.1, 0.1], rail: 0.0, opens: 0, mix: &[], far: "" };

/// how far from the wall what stands out is drawn from far away, where it is a flat piece with nothing behind it
pub const FLAT: f64 = 0.03;
/// how far behind the metal's back the glass stands
const BACK: f64 = -0.06;

/// A sheet of the game's glass over panes `i` to `j` of a front, `v` floors up, as high as `z`.
#[allow(clippy::too_many_arguments)]
pub fn sheet(k: &mut Kit, f: &Front, mat: &str, [i, j]: [usize; 2], z: V2, v: V2, w: f64) {
    let s = &f.s;
    let (a, b) = (if i == 0 { s.u0(w) } else { f.u(i) }, if j == f.n { s.u1(w) } else { f.u(j) });
    if b - a < 1e-4 || z[1] - z[0] < 1e-4 { return }
    let (x0, x1) = (CELL * (f.first + i + 1) as f64, CELL * (f.first + j + 1) as f64);
    // (100 cells at least: 98 are a single window in a wall, kit.rs ROOMS, and the shader draws it as one)
    let long = CELL * (f.first + f.n + 99) as f64;
    k.m.quad_uv(mat, s.at(a, w, z[0]), s.at(b, w, z[0]), s.at(b, w, z[1]), s.at(a, w, z[1]), [[x0, v[0]], [x1, v[0]], [x1, v[1]], [x0, v[1]]], [long, ROOM * (k.n + 6) as f64]);
}
/// which glass stripe pane `i` of a front has: runs of one to three panes, alike on every floor
fn stripe(i: usize, kinds: usize) -> usize { let h = |x: usize| (x.wrapping_mul(2_654_435_761) >> 7) % 97; (h(i / 2 + 11) + h(i / 3 + 5)) % kinds }

/// A sheet the whole length of a front: the clear glass (`part` 0) or what is between two floors (1), in its stripes.
fn striped(k: &mut Kit, f: &Front, g: &Skin, part: usize, z: V2, v: V2, w: f64) {
    let all = [g.glass, g.span][part];
    let all = if k.m.l == 2 && part == 1 && !g.far.is_empty() { g.far } else { all };
    if g.mix.is_empty() || k.m.l == 2 && part == 1 { sheet(k, f, all, [0, f.n], z, v, w); return }
    let kinds = g.mix.len() + 1;
    let mut a = 0;
    while a < f.n {
        let c = stripe(f.first + a, kinds);
        let mut b = a + 1;
        while b < f.n && stripe(f.first + b, kinds) == c { b += 1 }
        sheet(k, f, if c == 0 { all } else { g.mix[c - 1][part] }, [a, b], z, v, w);
        a = b;
    }
}

/// Some floors of a front, from `z[0]` to `z[1]`.
pub fn wall(k: &mut Kit, f: &Front, g: &Skin, [f0, f1]: [i32; 2], z: V2) {
    if f1 <= f0 { k.quad(&f.s, g.metal, f.s.span(0.0), z, 0.0); return }
    let (s, rows) = (f.s, k.rows(f0, f1, g.low, g.high));
    let band = k.fl - (g.high - g.low);
    // the clear glass, a sheet a floor: a little past what is seen of it. From further off one sheet behind all the bands
    let past = 0.04;
    if !k.m.near() { striped(k, f, g, 0, [rows[0][0], rows[rows.len() - 1][1]], [f0 as f64 * ROOM + 0.80, (f1 - 1) as f64 * ROOM + 3.46], if k.m.l == 2 { -0.02 } else { BACK }) }
    for (i, r) in rows.iter().enumerate().filter(|_| k.m.l == 0).collect::<Vec<_>>() {
        let v = (f0 + i as i32) as f64 * ROOM;
        let (z, v) = ([r[0] - 0.16, r[1] + past], [v + 0.80, v + 3.46]);
        striped(k, f, g, 0, z, v, BACK);
        // the bar across it, and the light under it that opens
        if g.rail > 0.0 {
            let y = r[0] + g.rail;
            k.quad(&s, g.metal, s.span(BACK + 0.05), [y - 0.03, y + 0.03], BACK + 0.05);
            if g.opens > 0 && k.lean < 2 && f.s.street() { let every = g.opens * (1 + k.lean as usize); k.m.fine = true; for i in (0..f.n).filter(|i| (i + f.first) % every == every / 2) {
                let (a, b, o) = (f.u(i) + g.bar[0], f.u(i + 1) - g.bar[0], BACK + 0.04);
                for u in [[a, a + 0.05], [b - 0.05, b]] { k.quad(&s, g.metal, u, [r[0], y], o) }
                for q in [[r[0], r[0] + 0.05], [y - 0.08, y - 0.03]] { k.quad(&s, g.metal, [a, b], q, o + 0.004) }
            } k.m.fine = false }
        }
    }
    // what is between two floors
    for i in 0..=rows.len() {
        let q = [if i == 0 { z[0] } else { rows[i - 1][1] }, if i == rows.len() { z[1] } else { rows[i][0] }];
        let v = (f0 + i as i32) as f64 * ROOM;
        striped(k, f, g, 1, q, [v + 1.0, v + 1.0 + 2.2 * ((q[1] - q[0]) / band).clamp(0.1, 1.0)], 0.0);
        if k.m.near() { for y in [q[0], q[1] - 0.05] { if q[1] - q[0] > 0.3 { k.quad(&s, g.metal, s.span(0.012), [y, y + 0.05], 0.012) } } }
        if k.m.mid() && i < rows.len() { k.strip(&s, g.metal, None, BACK, 0.0, q[1], true) }
    }
    if !g.ledge.is_empty() { for i in f0..=f1 {
        let (a, b) = ((k.z(i) + g.at).max(z[0]), (k.z(i) + g.at + g.line[0]).min(z[1]));
        if b - a < 0.05 { continue }
        if k.m.l == 2 { k.quad(&s, g.ledge, s.span(FLAT - 0.01), [a, b], FLAT - 0.01) } else { k.steps(&[s], g.ledge, a, 0.0, &[[b - a, g.line[1]]]); }
    } }
    bars(k, f, g, z, true, false);
}
/// The uprights of a front: all of them, or only the strong ones; `end`: they end here, over the roof.
pub fn bars(k: &mut Kit, f: &Front, g: &Skin, z: V2, all: bool, end: bool) {
    let (s, skip) = (f.s, if end { "kb" } else { "kbt" });
    for i in 0..=f.n {
        // (round a rounded corner each piece has the line of its left end)
        if i == f.n && soft(s.e[1]) { continue }
        let strong = g.strong > 0 && (i % g.strong == 0 || i == f.n);
        if !strong && !all { continue }
        let [h, out] = if strong { g.fin } else { g.bar };
        let (u, last) = (f.u(i), i == 0 || i == f.n);
        // (at a corner the lines of two walls make one post, so they stand out alike)
        let deep = if s.street() || !strong || last || f.bend() { out } else { out.min(0.12) };
        let deep = if k.m.l == 2 { deep.min(FLAT) } else { deep };
        let u = if !last || f.bend() { [u - h, u + h] } else if i == 0 { [s.u0(deep).min(0.0), h * 1.6] } else { [s.l - h * 1.6, s.u1(deep).max(s.l)] };
        let mat = if g.post.is_empty() { g.metal } else { g.post };
        if k.m.near() { k.bx(&s, mat, u, [BACK, deep], z, skip) } else if k.m.l == 1 {
            // (thin lines are the game's own: it draws one between every two panes)
            // (the corner posts are whole ones: past a flat piece one sees out behind the glass)
            if deep > 0.16 || last { k.bx(&s, mat, u, [BACK, deep], z, skip) } else if h > 0.05 { k.quad(&s, mat, u, z, deep) }
        } else if last && !f.bend() || strong && (out > 0.16 || h > 0.09) && s.l > 3.0 { k.quad(&s, mat, if last { if i == 0 { [u[0], u[1].max(0.12)] } else { [u[0].min(s.l - 0.12), u[1]] } } else { [(u[0] + u[1]) / 2.0 - h.max(0.09), (u[0] + u[1]) / 2.0 + h.max(0.09)] }, z, deep) }
    }
}
/// The skin round an outline.
pub fn skin(k: &mut Kit, fs: &[Front], g: &Skin, f: [i32; 2], z: V2) { for f1 in fs { wall(k, f1, g, f, z) } }

/// Louvres before a floor of machines, or round the top.
pub fn louvres(k: &mut Kit, s: &Side, mat: &str, dark: &str, z: V2) {
    let w = k.m.pick(0.02, 0.05, FLAT + 0.01);
    k.quad(s, if k.m.near() { dark } else { mat }, s.span(w), z, w);
    if !k.m.near() || s.l < 0.5 { return }
    let n = ((z[1] - z[0]) / [0.34, 0.5, 0.8][k.lean as usize]).round().max(1.0) as usize;
    let each = (z[1] - z[0]) / n as f64;
    for i in 0..n { let y = z[0] + each * (i as f64 + 0.18); let o = 0.11; k.quad(s, mat, s.span(o), [y, y + each * 0.6], o); k.strip(s, mat, None, 0.02, o, y + each * 0.6, true) }
}

/// One block or part of it: its outline and its floors.
pub struct Tier { pub ring: Vec<V2>, pub f: [i32; 2] }
/// How the corners of a block are: `cut` metres off the street corner, or all of them rounded, `round` each, in so many `bits`.
#[derive(Clone, Copy, Default)]
pub struct Corner { pub cut: f64, pub round: f64, pub bits: usize }
pub fn cut(c: f64) -> Corner { Corner { cut: c, ..Corner::default() } }
pub fn round(m: &Mesh, r: f64) -> Corner { Corner { round: r, bits: m.pick(if r > 2.5 { 5 } else { 4 }, 3, 2), cut: 0.0 } }
pub fn outline(x: f64, y: f64, c: Corner) -> Vec<V2> {
    let most = x.min(y) * 0.7;
    if c.round > 0.05 { let r = c.round.min(most); rounded([-x, -y, x, y], [r; 4], c.bits) } else { block([-x, -y, x, y], c.cut.min(most)) }
}
/// The lot's block, `gap` inside its edge; with `back` its top quarter or so stands that much further in.
pub fn tiers(lot: &Lot, gap: f64, c: Corner, back: f64, pane: f64) -> Vec<Tier> {
    let (x, y, n) = (lot.w / 2.0 - gap, lot.d / 2.0 - gap, lot.floors as i32);
    let up = if back > 0.0 && n >= 4 && x.min(y) - back > 2.4 { ((n as f64 * 0.24).round() as i32).clamp(1, 14) } else { 0 };
    let mut t = vec![Tier { ring: outline(x, y, c), f: [0, n - up] }];
    // (a whole number of panes further in, so that the lines go on over those below)
    let by = |l: f64| { let p = 2.0 * l / (2.0 * l / pane).round().max(1.0); let i = p * (back / p).round().max(1.0); if i > 1.4 * back { back } else { i } };
    if up > 0 { t.push(Tier { ring: outline(x - by(x), y - by(y), Corner { cut: (c.cut - back * 0.3).max(0.0), round: (c.round - back * 0.3).max(0.0), ..c }), f: [n - up, n] }) }
    t
}
/// How far a set-back top stands in on this lot.
pub fn back(lot: &Lot) -> f64 { (lot.w.min(lot.d) * 0.085).clamp(1.2, 2.6) }

/// The top of a block over `z`: a screen of the wall's own glass past the roof, `h` high, with its lines going on, and a metal edge.
pub fn crown(k: &mut Kit, ring: &[V2], fs: &[Front], g: &Skin, z: f64, h: f64, under: bool) {
    k.roof(ring, z, h, "Edge", g.metal, "Roof", under);
    for f in fs {
        striped(k, f, g, 1, [z, z + h - 0.02], [ROOM * 40.0 + 1.0, ROOM * 40.0 + 3.2], k.m.pick(0.02, 0.04, 0.015));
        bars(k, f, g, [z, z + h], k.m.near(), true);
    }
}
/// A whole block but for its street level: each part of it in the skin from floor `base` up, its roofs, and for a tall one floors of
/// machines behind louvres (`belts`). Returns the fronts of each part.
pub fn raise(k: &mut Kit, ts: &[Tier], g: &Skin, pane: f64, even: bool, base: i32, high: f64, belts: bool) -> Vec<Vec<Front>> {
    let last = ts.len() - 1;
    ts.iter().enumerate().map(|(i, t)| {
        let fs = fronts(&t.ring, pane, even);
        let f = [t.f[0].max(base), t.f[1]];
        let z = [k.z(f[0]), k.z(f[1])];
        skin(k, &fs, g, f, z);
        let n = f[1] - f[0];
        let many = if !belts || n < 18 { 0 } else if n < 40 { 1 } else { 2 };
        for b in 1..=many { let y = k.z(f[0] + n * b / (many + 1)); for f in &fs { louvres(k, &f.s, "Louvre", "Slot", [y + g.low - 0.1, y + g.high + 0.1]) } }
        crown(k, &t.ring, &fs, g, z[1], if i == last { high } else { 1.15 }, i < last);
        k.area(&t.ring, t.f[1] - t.f[0]);
        fs
    }).collect()
}

/// What stands on the street: piers with tall glass between them, shops, or a recess behind columns.
#[derive(Clone, Copy)]
pub struct Foot<'a> {
    /// the piers and the beam over the glass
    pub stone: &'a str, pub metal: &'a str,
    /// from pier to pier, a pier's width, the beam's height
    pub bay: f64, pub pier: f64, pub head: f64,
    pub door: Entry<'a>, pub shop: Shop<'a>,
    pub column: &'a str, /** half as wide; round ones, or square */ pub thick: f64, pub round: bool,
    pub ceiling: &'a str, pub pave: &'a str,
    /// what is between the glass of the two floors of a high one
    pub apron: &'a str,
}
pub const FOOT: Foot = Foot { stone: "Stone", metal: "Metal", bay: 4.6, pier: 0.5, head: 0.7, door: Entry { wide: 3.0, head: 1.4, frame: "Metal", glass: "Lobby", cover: Cover::Metal("Metal"), ..ENTRY },
    shop: Shop { frame: "Metal", foot: "Foot", awning: "", ..SHOP }, column: "Column", thick: 0.3, round: true, ceiling: "Ceiling", pave: "Foot", apron: "Span" };
/// The street level of a block, up to floor `base`, `w` out from its outline. `kind`: 1 a lobby, 2 shops, 3 open behind columns.
pub fn foot(k: &mut Kit, ring: &[V2], c: Corner, b: &Foot, kind: u8, base: i32, w: f64) {
    let top = k.z(base);
    k.foot(base);
    match kind {
        2 => { for s in sides(ring) { if s.street() && s.l > 2.6 { shops(k, &s, b, base, w) } else { hall(k, &s, b, base, w, false) } } }
        3 => open(k, ring, c, b, base, w),
        _ => { for s in sides(ring) { hall(k, &s, b, base, w, s.main()) } }
    }
    let ss = sides(ring);
    for s in &ss { k.strip(s, b.metal, None, -0.10, w, top, true) }
}
/// Tall glass between piers; `way`: with the entrance in its middle.
pub(crate) fn hall(k: &mut Kit, s: &Side, b: &Foot, base: i32, w: f64, way: bool) {
    let top = k.z(base);
    let win = Win { panes: Panes::One, deep: k.m.pick(0.28, 0.28, 0.12), frame: b.metal, bar: 0.07, glass: "Lobby", ..WIN };
    // (a piece of a rounded corner: one sheet between two posts)
    if s.l < 2.2 {
        let e = (s.l * 0.06).min(0.08);
        k.grid(s, &Grid { mat: b.metal, u: s.span(w), z: [0.0, top], w, cols: &[[e, s.l - e]], rows: &[[0.12, top - b.head]], win: &Win { bar: 0.03, ..win }, ..GRID });
        return;
    }
    let n = (s.l / b.bay).round().max(1.0) as usize;
    let n = if way && n % 2 == 0 && n > 2 && s.l / (n + 1) as f64 > 3.4 { n + 1 } else { n };
    let each = s.l / n as f64;
    let pier = b.pier.min(each * 0.3);
    // (at the corners a pier thick enough to hide the sides of the next window)
    let side = |end: bool| if end { pier.max(0.46) } else { pier / 2.0 };
    let cols: Vec<V2> = (0..n).map(|i| [each * i as f64 + side(i == 0), each * (i + 1) as f64 - side(i + 1 == n)]).collect();
    let high = top - b.head;
    let panes = Panes::Tee(((each - pier) / 1.5).round().clamp(1.0, 6.0) as u8);
    let win = Win { panes, ..win };
    if !way || k.m.l == 2 && !s.main() { k.grid(s, &Grid { mat: b.stone, u: s.span(w), z: [0.0, top], w, cols: &cols, rows: &[[0.12, high]], win: &win, ..GRID }); return }
    let mid = n / 2;
    let holes: Vec<Hole> = cols.iter().enumerate().map(|(i, c)| hole(*c, if i == mid { 0.0 } else { 0.12 }, high)).collect();
    k.panel(s, b.stone, s.span(w), [0.0, top], w, &holes);
    for (i, h) in holes.iter().enumerate() { if i == mid { k.entrance(s, h, w, b.stone, &b.door) } else { k.win(s, h, w, b.stone, &win) } }
}
/// Shops between piers, wide windows over them where the street level has two floors; the entrance in the middle of the main front.
fn shops(k: &mut Kit, s: &Side, b: &Foot, base: i32, w: f64) {
    let win = Win { panes: Panes::Leaves(2), deep: k.m.pick(0.28, 0.28, 0.12), frame: b.metal, bar: 0.07, glass: "Lobby", ..WIN };
    let g = Street { wall: b.stone, bay: b.bay * 1.12, pier: b.pier, end: b.pier, head: 0.55, shop: &b.shop, entry: Entry { head: 1.3, ..b.door }, win: &win, ..STREET };
    let gh = k.gh;
    k.street(&[*s], &g, gh, w);
    if base < 2 { return }
    let top = k.z(base);
    let n = ((s.l - b.pier) / g.bay).round().max(1.0) as usize;
    let each = (s.l - b.pier) / n as f64;
    let cols: Vec<V2> = (0..n).map(|i| [b.pier + each * i as f64, each * (i + 1) as f64]).collect();
    k.grid(s, &Grid { mat: b.stone, u: s.span(w), z: [gh, top], w, cols: &cols, rows: &[[gh + 0.45, top - 0.6]], win: &Win { glass: "Glass", panes: Panes::Leaves(3), ..win }, ..GRID });
}
/// The two street fronts stand back behind a row of columns, and the floors above run over them.
fn open(k: &mut Kit, ring: &[V2], c: Corner, b: &Foot, base: i32, w: f64) {
    let r = ring.iter().fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |r, p| [r[0].min(p[0]), r[1].min(p[1]), r[2].max(p[0]), r[3].max(p[1])]);
    let in_by = ((r[2] - r[0]).min(r[3] - r[1]) * 0.15).clamp(1.3, 3.0);
    let (top, beam) = (k.z(base), k.z(base) - b.head.min(0.8));
    let ss = sides(ring);
    for s in &ss {
        // the beam over the columns; the closed sides go down to the ground
        if s.street() || s.l < 2.2 { k.quad(s, b.stone, s.span(w), [beam, top], w); if k.m.mid() { let a = s.span(w - 0.35); k.m.quad(b.stone, s.at(a[1], w - 0.35, beam), s.at(a[0], w - 0.35, beam), s.at(a[0], w - 0.35, top), s.at(a[1], w - 0.35, top)) } }
    }
    let q: Vec<V3> = ring.iter().map(|p| at(*p, beam + 0.12)).rev().collect();
    k.m.poly(b.ceiling, &q);
    let q: Vec<V3> = ring.iter().map(|p| at(*p, 0.03)).collect();
    k.m.poly(b.pave, &q);
    // the hall inside
    // (round or cut where the block over it is, so that nothing stands out under that)
    let most = (r[2] - r[0]).min(r[3] - r[1]) / 2.0 * 0.7;
    let round = c.round.min(most);
    let (x1, y0, less) = (r[2] - in_by, r[1] + in_by, (round - in_by).max(0.0));
    let inner = if round > 0.05 { rounded([r[0], y0, x1, r[3]], [less, 0.0, less, round], c.bits) } else { block([r[0], y0, x1, r[3]], (c.cut.min(most) - in_by).max(0.0)) };
    for s in sides(&inner) {
        if s.street() { hall(k, &s, &Foot { door: Entry { cover: Cover::None, ..b.door }, ..*b }, base, 0.0, s.main()); continue }
        hall(k, &s, b, base, if s.o[1] > 0.5 { 0.0 } else { w.min(0.02) }, false);
    }
    // a pier closes each end of the recess
    let t = 0.45;
    for (x0, y0, x1, y1) in [(r[0], r[1] + round, r[0] + t, y0), (x1, r[3] - t, r[2] - round, r[3])] { if x1 - x0 < 0.1 || y1 - y0 < 0.1 { continue } k.m.bx(b.stone, x0, y0, 0.0, x1, y1, beam + 0.12, "b") }
    // columns under the strong lines
    let set = b.thick + 0.12;
    let mut feet: Vec<V2> = vec![];
    for s in ss.iter().filter(|s| s.street() && s.l > 2.2) {
        let n = (s.l / (b.bay * 1.25)).round().max(1.0) as usize;
        for i in 0..=n {
            let c = (s.l * i as f64 / n as f64).clamp(set, s.l - set);
            // (one at the corner; none where a pier stands)
            if s.main() && i == 0 || !s.main() && s.o[0] > 0.9 && i == n { continue }
            let p = s.p(c, -set);
            if feet.iter().all(|f| (f[0] - p[0]).hypot(f[1] - p[1]) > 1.2) { feet.push(p) }
        }
    }
    for p in feet {
        if b.round { let m = k.m.pick(14, 8, 4); k.m.prism(b.column, &ngon(p[0], p[1], b.thick, m, 0.5), 0.0, beam + 0.12, None, None) }
        else { k.m.bx(b.column, p[0] - b.thick, p[1] - b.thick, 0.0, p[0] + b.thick, p[1] + b.thick, beam + 0.12, "tb") }
    }
}
/// Which bays of `n` have the balconies: alike from both ends, never two stacks side by side but in the middle.
pub fn stacks(n: usize) -> Vec<usize> { let v: Vec<usize> = (0..n).filter(|i| (*i).min(n - 1 - i) % 3 == 1).collect(); if v.is_empty() { vec![n / 2] } else { v } }
/// Balconies up a front between floors `f`, on panes `i` to `j`: a slab, a rail and a sheet of clouded glass under it.
#[allow(clippy::too_many_arguments)]
pub fn balconies(k: &mut Kit, f: &Front, [i, j]: [usize; 2], [f0, f1]: [i32; 2], out: f64, slab: &str, metal: &str, glass: &str) {
    let s = f.s;
    let u = [f.u(i) + if i == 0 { 0.25 } else { 0.08 }, f.u(j) - if j == f.n { 0.25 } else { 0.08 }];
    if u[1] - u[0] < 1.4 { return }
    for y in f0..f1 {
        let z = k.z(y) + 0.02;
        if k.m.l == 2 {
            // (from far away a closed box, on a very large building a flat piece)
            if k.lean > 0 { k.quad(&s, glass, u, [z - 0.2, z + 0.95], FLAT + 0.02); continue }
            k.bx(&s, glass, u, [0.0, out], [z - 0.2, z + 0.95], "kbt");
            k.strip(&s, slab, Some(u), 0.0, out, z + 0.95, true);
            continue;
        }
        k.bx(&s, slab, u, [0.0, out], [z - 0.2, z], "k");
        let (a, e) = ([u[0] + 0.04, u[1] - 0.04], [out - 0.11, out - 0.05]);
        k.bx(&s, metal, a, e, [z + 0.95, z + 1.01], "b");
        for x in [[a[0], a[0] + 0.05], [a[1] - 0.05, a[1]]] {
            k.bx(&s, metal, x, [0.0, e[0]], [z + 0.95, z + 1.01], "bkf");
            if k.m.near() && k.lean == 0 { k.bx(&s, metal, x, e, [z, z + 0.95], "bt") }
        }
        let o = out - 0.075;
        // (both faces of the glass: from above you look at the inside of it)
        let (p, y) = ([u[0] + 0.06, u[1] - 0.06], [z + 0.02, z + 0.96]);
        k.quad(&s, glass, p, y, o);
        k.m.quad(glass, s.at(p[1], o - 0.02, y[0]), s.at(p[0], o - 0.02, y[0]), s.at(p[0], o - 0.02, y[1]), s.at(p[1], o - 0.02, y[1]));
        for (x, i) in [(p[0], 0.02), (p[1], -0.02)] {
            let (a, b) = if i > 0.0 { (0.0, o) } else { (o, 0.0) };
            k.m.quad(glass, s.at(x, a, y[0]), s.at(x, b, y[0]), s.at(x, b, y[1]), s.at(x, a, y[1]));
            k.m.quad(glass, s.at(x + i, b, y[0]), s.at(x + i, a, y[0]), s.at(x + i, a, y[1]), s.at(x + i, b, y[1]));
        }
    }
}
