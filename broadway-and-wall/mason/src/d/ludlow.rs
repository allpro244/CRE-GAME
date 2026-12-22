//! STEEL WINDOW HOTEL, after the new brick hotels of the Lower East Side, 2014: dark brick piers, in every bay one very large
//! steel window of many small panes, corbelled courses every few floors, limestone sills, a tall base of steel shopfronts.
//! Shapes: a corbelled parapet that stands higher at the corners; a glasshouse set back on the roof; brick corners that frame a steel front.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const GH: f64 = 5.2;
const FL: f64 = 3.5;
/// how far the piers stand out of the wall, and the street level under them
const OUT: f64 = 0.28;
const FOOT: f64 = 0.42;
/// how far the brick parts of the third shape stand out, and the corners of its back with them
const BOLD: f64 = OUT + 0.08;
/// how far the great windows stand behind the wall
const DEEP: f64 = 0.26;

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - 0.6, lot.d / 2.0 - 0.6, lot.floors as i32);
    let up = if lot.shape == 2 { 1 + (n >= 8) as i32 + (n >= 18) as i32 + (n >= 30) as i32 } else { 0 };
    let main = n - up;
    let base = if main < 5 { 1 } else if n < 20 { 2 } else { 3 };
    k.foot(base);
    let ss = sides(&block([-hw, -hd, hw, hd], 0.0));
    let runs: Vec<Run> = (0..4).flat_map(|i| runs(&ss, i, lot.shape)).collect();
    let c = Crown::over(k.z(main), main);

    // (one rise for all arches of the house, so that those of both streets start at the same height on the corner)
    let rise = runs.iter().filter(|r| !r.closed()).map(|r| r.wide() / 2.0).fold(1.5, f64::min);
    for r in &runs { ground(&mut k, r, lot.ground, base, rise) }
    let z = k.steps(&ss, "Stone", k.z(base) - 0.24, 0.0, &[[0.22, FOOT + 0.05], [0.16, FOOT + 0.17], [0.16, FOOT + 0.30]]);
    for r in &runs { front(&mut k, r, [z, c.z], base..main) }
    for f in belts(base, main) { let z = k.z(f); belt(&mut k, &ss, &runs, z) }
    let over = |w: f64| block([-hw - w, -hd - w, hw + w, hd + w], 0.0);
    c.corbels(&mut k, &ss);
    k.roof(&over(c.out), c.z, 0.8 * c.g, "Pier", "Stone", "Roof", up > 0);
    k.area(&over(0.0), main);
    match lot.shape {
        1 => for r in &runs { c.steps(&mut k, r) },
        2 => glasshouse(&mut k, &over(-cl(lot.w.min(lot.d) * 0.11, 1.3, 2.6)), c.z, main, n),
        // the brick parts rise over the steel between them
        _ => for s in &ss { for u in bricks(s.l) { c.tooth(&mut k, s, [if u[0] < 0.01 { s.u0(c.out) } else { u[0] }, if u[1] > s.l - 0.01 { s.u1(c.out) } else { u[1] }], 0.0, 1.25) } },
    }
    // (the door of the house before those of the shops)
    let way = runs[0].s.p(runs[0].s.l / 2.0, 0.0);
    if let Some(i) = (0..k.info.doors.len()).min_by_key(|i| { let d = k.info.doors[*i]; ((d[0] - way[0]).hypot(d[1] - way[1]) * 100.0) as i64 }) { k.info.doors.swap(0, i) }
    k.info
}

// ------------------------------------------------------------------------------------------------------------ the plan of a front
#[derive(Clone, Copy, PartialEq)]
enum Kind { Rear, Bays, Brick, Steel }
/// A stretch of a wall with one rhythm: `end` is the brick at its ends, `pier` a pier, `bays` the clear spaces between them,
/// `door` whether the entrance of the house is in its middle, `back` whether the back of the house begins at its start or end.
struct Run { s: Side, kind: Kind, end: f64, pier: f64, door: bool, back: [bool; 2], out: f64, bays: Vec<V2> }
fn runs(ss: &[Side], i: usize, shape: u8) -> Vec<Run> {
    let (s, back) = (&ss[i], [!ss[(i + 3) % 4].street(), !ss[(i + 1) % 4].street()]);
    let run = |s: Side, kind: Kind, end: f64, pier: f64, bay: f64, door: bool| {
        let all = s.l - 2.0 * end + pier;
        // (an odd number of bays where the entrance is: it has the middle)
        let n = if door && all / bay > 2.5 { 2.0 * ((all / bay - 1.0) / 2.0).round() + 1.0 } else { (all / bay).round().max(1.0) };
        let b = all / n;
        let out = if shape == 3 && kind != Kind::Steel { BOLD } else { OUT };
        Run { s, kind, end, pier, door, back: [back[0] && s.e[0] > 0.0, back[1] && s.e[1] > 0.0], out, bays: (0..n as usize).map(|i| { let u = end + b * i as f64; [u, u + b - pier] }).collect() }
    };
    if !s.street() { return vec![run(*s, Kind::Rear, 1.05, 0.8, 4.2, false)] }
    if shape != 3 { return vec![run(*s, Kind::Bays, 1.05, 0.8, 4.2, s.main())] }
    let (b, mut v) = (bricks(s.l), vec![]);
    for (i, u) in b.iter().enumerate() {
        v.push(run(s.part(u[0], u[1]), Kind::Brick, 0.8, 0.8, 9.0, s.main() && b.len() > 2 && i == b.len() / 2));
        if let Some(next) = b.get(i + 1) { v.push(run(s.part(u[1], next[0]), Kind::Steel, 0.2, 0.42, 3.6, s.main() && b.len() == 2)) }
    }
    v
}
/// The brick parts of a front `l` long in the third shape: its corners, on a long one the middle too, on a very long one three between them.
fn bricks(l: f64) -> Vec<V2> {
    let (w, n) = (cl(l * 0.2, 2.5, 6.0), if l < 64.0 { 1 } else if l < 115.0 { 2 } else { 4 });
    (0..=n).map(|i| { let u = (l - w) * i as f64 / n as f64; [u, u + w] }).collect()
}
impl Run {
    fn wide(&self) -> f64 { self.bays[0][1] - self.bays[0][0] }
    /// its piers, the corners of the house with them
    fn piers(&self, w: f64) -> Vec<V2> {
        let n = self.bays.len();
        (0..=n).map(|i| [if i == 0 { self.s.u0(w) } else { self.bays[i - 1][1] }, if i == n { self.s.u1(w) } else { self.bays[i][0] }]).collect()
    }
    /// The same at street level, each wider by `by`: there a brick part has the whole of the pier between it and the steel,
    /// and where the back begins they end at its wall.
    fn feet(&self, w: f64, by: f64) -> Vec<V2> {
        let mut v: Vec<V2> = self.piers(w).into_iter().map(|p| [p[0] - by, p[1] + by]).collect();
        let n = v.len() - 1;
        if self.back[0] { v[0][0] = self.s.u0(FOOT) }
        if self.back[1] { v[n][1] = self.s.u1(FOOT) }
        match self.kind {
            Kind::Brick => { if self.s.e[0] <= 0.0 { v[0][0] -= 0.2 } if self.s.e[1] <= 0.0 { v[n][1] += 0.2 } }
            Kind::Steel => { v.pop(); v.remove(0); }
            _ => {}
        }
        v
    }
    /// has it only small windows at street level: the back, and a brick part too narrow for a shop
    fn closed(&self) -> bool { self.kind == Kind::Rear || self.kind == Kind::Brick && self.wide() < 1.8 }
    /// is this bay a strong one: the ends of a long front, its middle, and on a very long one halfway between them
    fn strong(&self, i: usize) -> bool {
        let n = self.bays.len();
        self.kind == Kind::Bays && n >= 9 && (i == 0 || i + 1 == n || self.middle(i, (n >= 13) as usize) || n >= 17 && i == n / 2 || n >= 25 && (i == n / 4 || i + 1 + n / 4 == n))
    }
    /// at most `far` bays from the entrance of the house
    fn middle(&self, i: usize, far: usize) -> bool { self.door && i.abs_diff(self.bays.len() / 2) <= far }
}
/// The floors with a corbelled course under them: one to every four to six floors, and one under the last two.
fn belts(base: i32, main: i32) -> Vec<i32> {
    let r = main - base;
    let shaft = r - if r >= 6 { 2 } else if r >= 4 { 1 } else { 0 };
    let n = (shaft as f64 / if main > 28 { 6.0 } else if main > 16 { 5.0 } else { 4.0 }).round().max(1.0) as i32;
    (1..=n).map(|i| base + (shaft * i + n / 2) / n).filter(|f| *f < main).collect()
}

// ------------------------------------------------------------------------------------------------------------ its floors
fn front(k: &mut Kit, r: &Run, z: V2, f: std::ops::Range<i32>) {
    let (s, n) = (&r.s, r.bays.len());
    let rows = |a: f64, b: f64| -> Vec<V2> { (f.start..f.end).map(|i| { let y = GH + FL * (i - 1) as f64; [y + a, y + b] }).collect() };
    match r.kind {
        Kind::Rear => {
            let w = (r.wide() - 0.5).min(2.2) / 2.0;
            let cols: Vec<V2> = r.bays.iter().map(|u| { let c = (u[0] + u[1]) / 2.0; [c - w, c + w] }).collect();
            let panes = if k.lean < 2 { Panes::Steel(4, 3) } else { Panes::Leaves(2) };
            k.grid(s, &Grid { u: s.span(0.0), z, cols: &cols, rows: &rows(0.85, 2.85), win: &Win { panes, deep: 0.16, ..WIN }, ..GRID });
            sills(k, s, &cols, &rows(0.85, 2.85), 0.0);
            for i in [0, n] { k.pier(s, "Pier", r.piers(r.out)[i], [0.0, r.out], z, false) }
        }
        Kind::Brick => {
            let w = r.out;
            let win = Win { panes: Panes::Steel(2, 4), deep: 0.24, sill: "Stone", over: Over::Lintel("Stone", 0.22), ..WIN };
            k.grid(s, &Grid { mat: "Pier", u: s.span(w), z, w, cols: &spread(s.l, 0.55, 2.3, 1.2), rows: &rows(0.75, 2.75), win: &win, ..GRID });
            // (its cheeks beside the steel)
            for (a, b, e) in [(0.0, [0.0, w], s.e[0]), (s.l, [w, 0.0], s.e[1])] { if e <= 0.0 { k.m.quad("Pier", s.at(a, b[0], z[0]), s.at(a, b[1], z[0]), s.at(a, b[1], z[1]), s.at(a, b[0], z[1])) } }
        }
        Kind::Steel => {
            let cols: Vec<V2> = r.bays.iter().map(|u| [u[0] + 0.04, u[1] - 0.04]).collect();
            k.grid(s, &Grid { u: s.span(0.0), z, cols: &cols, rows: &rows(0.45, 3.05), win: &Win { jamb: "Panel", ..steel(&cols) }, apron: "Panel", ..GRID });
            for p in r.piers(OUT) { k.pier(s, "Pier", p, [0.0, OUT], z, false) }
        }
        Kind::Bays => {
            // from strong bay to strong bay: a wide window in each plain one, a pair of narrow ones in each strong one
            let mut i = 0;
            while i < n {
                let firm = r.strong(i);
                let j = (i..n).find(|j| r.strong(*j) != firm).unwrap_or(n);
                let u = [if i == 0 { 0.0 } else { r.bays[i][0] - r.pier / 2.0 }, if j == n { s.l } else { r.bays[j - 1][1] + r.pier / 2.0 }];
                let mut cols: Vec<V2> = r.bays[i..j].iter().map(|u| [u[0] + 0.15, u[1] - 0.15]).collect();
                if firm { for c in &cols { let c = (c[0] + c[1]) / 2.0; k.pier(s, "Pier", [c - 0.25, c + 0.25], [0.0, 0.14], z, false) } cols = split(&cols, 2, 0.5) }
                k.grid(s, &Grid { u, z, cols: &cols, rows: &rows(0.62, 3.10), win: &steel(&cols), ..GRID });
                i = j;
            }
            // a stone sill under every window: one ledge a floor, which the piers cut up
            for r in rows(0.62, 3.10) {
                let u = [0.1, s.l - 0.1];
                if k.m.mid() { k.strip(s, "Stone", Some(u), -DEEP, 0.08, r[0] + 0.006, true); k.strip(s, "Stone", Some(u), 0.0, 0.08, r[0] - 0.14, false) }
                k.quad(s, "Stone", u, [r[0] - k.m.pick(0.14, 0.16, 0.26), r[0] + 0.006], 0.08);
            }
            for (i, p) in r.piers(OUT).into_iter().enumerate() { k.pier(s, "Pier", p, [0.0, if i > 0 && r.strong(i - 1) || i < n && r.strong(i) { OUT + 0.10 } else { OUT }], z, false) }
        }
    }
}
/// The stone sills of the back, flat on its wall.
fn sills(k: &mut Kit, s: &Side, cols: &[V2], rows: &[V2], w: f64) {
    if k.m.mid() { for r in rows { for c in cols { k.quad(s, "Stone", [c[0] - 0.08, c[1] + 0.08], [r[0] - 0.15, r[0]], w + 0.02) } } }
}
/// The great window: panes about half a metre wide, by twos in a stronger frame.
fn steel(cols: &[V2]) -> Win<'static> {
    let wide = cols[0][1] - cols[0][0];
    Win { panes: Panes::Steel(if wide < 1.8 { 3 } else if wide < 2.3 { 4 } else { 6 }, 4), deep: DEEP, bar: 0.085, ..WIN }
}
/// Between two groups of floors: consoles of brick under a course that covers the piers, and a stone ledge on it.
fn belt(k: &mut Kit, ss: &[Side], runs: &[Run], z: f64) {
    let few = [4, 3, 0][k.lean as usize];
    if k.m.near() { for r in runs.iter().filter(|r| r.kind == Kind::Bays) { let at: Vec<f64> = r.bays.iter().flat_map(|u| (0..few).map(move |i| u[0] + (u[1] - u[0]) * (i as f64 + 0.5) / few as f64)).collect(); k.row(&r.s, "Pier", &at, 0.0, z - 0.40, [0.30, 0.32, 0.22]) } }
    let t = k.steps(ss, "Pier", z - 0.08, 0.0, &[[0.10, 0.24], [0.32, OUT + 0.05]]);
    k.steps(ss, "Stone", t, 0.0, &[[0.16, OUT + 0.18]]);
}

// ------------------------------------------------------------------------------------------------------------ the crown
/// The parapet on its brackets: its foot, how large it is (1 at twelve floors), and how far it stands out of the wall.
struct Crown { z: f64, g: f64, out: f64 }
impl Crown {
    /// over a ceiling at `z`: the brackets have their place between the last windows and the roof
    fn over(z: f64, floors: i32) -> Crown { let g = cl(0.72 + floors as f64 * 0.024, 0.80, 1.60); Crown { z: z + 0.75 * g - 0.16, g, out: 0.46 + 0.46 * g } }
    /// Brackets of brick in three steps, a solid one at each corner, and the course they carry.
    fn corbels(&self, k: &mut Kit, ss: &[Side]) {
        for s in ss {
            if !s.street() || !k.m.mid() { continue }
            let n = (s.l / (0.5 + 0.45 * self.g)).round();
            let at: Vec<f64> = (1..n as usize).map(|i| s.l * i as f64 / n).collect();
            for (i, out) in [0.50, 0.70, 0.91].into_iter().enumerate() {
                if !k.m.near() && i == 0 { continue }
                let (out, h) = (out * self.out, 0.25 * self.g);
                let y = self.z - 0.20 - h * (3 - i) as f64;
                k.row(s, "Pier", &at, 0.0, y, [0.18 + 0.24 * self.g, h, out]);
                for u in [[-out, 0.22], [s.l - 0.22, s.l + out]] { k.bx(s, "Pier", u, [0.0, out], [y, y + h], "t") }
            }
        }
        k.steps(ss, "Pier", self.z - 0.20, 0.0, &[[0.20, self.out]]);
        k.steps(ss, "Stone", self.z, self.out, &[[0.14, 0.09]]);
    }
    /// A piece of the parapet that stands up, with its stone: `up` how far over the parapet it starts, `h` how high it is.
    fn tooth(&self, k: &mut Kit, s: &Side, u: V2, up: f64, h: f64) {
        let (w, z) = ([self.out - 0.50, self.out + 0.02], self.z + 0.8 * self.g + 0.13 + up);
        // (from afar the stone is only its top)
        let (y, cap) = (z + h * self.g, 0.15);
        k.bx(s, "Pier", u, w, [z, if k.m.mid() { y } else { y + cap }], "bt");
        k.bx(s, "Stone", [u[0] - 0.07, u[1] + 0.07], [w[0] - 0.07, w[1] + 0.07], [y, y + cap], if k.m.mid() { "b" } else { "bfklr" });
    }
    /// The plain parapet of the first shape: it stands a step higher over the bays at the corners, on a long front over the
    /// middle one too.
    fn steps(&self, k: &mut Kit, r: &Run) {
        let (s, b, n) = (&r.s, &r.bays, r.bays.len());
        let (u0, u1) = (s.u0(self.out), s.u1(self.out));
        if n < 4 { return self.tooth(k, s, [u0, u1], 0.0, 0.55) }
        self.tooth(k, s, [u0, b[0][1] + r.pier], 0.0, 0.55);
        self.tooth(k, s, [b[n - 1][0] - r.pier, u1], 0.0, 0.55);
        if n > 6 { self.tooth(k, s, [b[(n - 1) / 2][0] - r.pier, b[n / 2][1] + r.pier], 0.0, 0.55) }
    }
}

// ------------------------------------------------------------------------------------------------------------ the street
fn ground(k: &mut Kit, r: &Run, kind: u8, base: i32, rise: f64) {
    let (s, b, top) = (&r.s, r.wide() + r.pier, k.z(base));
    if r.closed() {
        let rear = r.kind == Kind::Rear;
        let cols: Vec<V2> = if rear { r.bays.iter().map(|u| { let c = (u[0] + u[1]) / 2.0; [c - 0.9, c + 0.9] }).collect() } else { spread(s.l, 0.55, 2.3, 1.1) };
        let rows: Vec<V2> = (0..base).map(|f| [k.z(f) + 1.3, k.z(f) + 3.1]).collect();
        k.grid(s, &Grid { mat: "Base", u: s.span(FOOT), z: [0.0, top], w: FOOT, cols: &cols, rows: &rows, win: &Win { panes: Panes::Steel(if rear { 4 } else { 2 }, 3), sill: if rear { "" } else { "Stone" }, ..WIN }, ..GRID });
        if rear { sills(k, s, &cols, &rows, FOOT) } else if k.m.mid() { let p = r.feet(FOOT + 0.10, 0.0); k.bx(s, "Stone", [p[0][0], p[p.len() - 1][1]], [FOOT, FOOT + 0.10], [0.0, 0.95], "kb") }
        return;
    }
    let door = Entry { wide: 2.3, head: 1.17, stone: "Stone", cover: Cover::Metal("Iron"), lamps: true, ..ENTRY };
    let shop = Shop { awning: if kind == 2 { "Awning" } else { "" }, deep: 0.40, pane: 1.5, ..SHOP };
    let win = Win { panes: Panes::Steel(6, 4), deep: 0.34, bar: 0.09, ..WIN };
    if kind == 3 { return arcade(k, r, base, rise, &shop, &door) }
    let g = Street { bay: b, pier: r.pier, end: r.end, head: 0.60, shop: &shop, entry: Entry { wide: if r.door { door.wide } else { 0.0 }, ..door }, win: &win, ..STREET };
    k.street(&[*s], &if kind == 1 { Street { bay: 0.0, end: r.end - r.pier / 2.0, back: b, win_wide: r.wide(), sill: 0.95, ..g } } else { g }, GH, FOOT);
    // the small panes over the shop windows
    if k.m.near() && kind == 2 { for (i, u) in r.bays.iter().enumerate() { if !r.middle(i, 0) { for j in 1..7 { let c = u[0] + (u[1] - u[0]) * j as f64 / 7.0; k.quad(s, "Frame", [c - 0.02, c + 0.02], [3.19, 3.91], FOOT - 0.36) } } } }
    // the floors over it belong to it: the same openings, and from pier to pier a steel beam between the two
    if base > 1 { k.grid(s, &Grid { mat: "Base", u: s.span(FOOT), z: [GH, top], w: FOOT, cols: &r.bays, rows: &k.rows(1, base, 0.55, FL - 0.55), win: &win, apron: "Iron", ..GRID }) }
    let beam = [GH - 0.60, if base > 1 { GH + 0.55 } else { GH - 0.24 }];
    for u in &r.bays {
        k.bx(s, "Iron", *u, [FOOT - 0.02, FOOT + 0.04], beam, "k");
        if k.m.near() { for y in [beam[0], beam[1] - 0.10] { k.bx(s, "Iron", *u, [FOOT, FOOT + 0.12], [y, y + 0.10], "klr") } }
    }
    if !k.m.mid() { return }
    for p in r.feet(FOOT + 0.14, 0.0) { k.pier(s, "Base", p, [FOOT, FOOT + 0.14], [0.0, top - 0.24], false) }
    for p in r.feet(FOOT + 0.14, 0.03) { k.bx(s, "Stone", p, [FOOT, FOOT + 0.19], [0.0, 0.95], "kb") }
}
/// Arches of brick as high as the base, a shop in each, and over a steel beam the window of the floor above.
fn arcade(k: &mut Kit, r: &Run, base: i32, rise: f64, shop: &Shop, door: &Entry) {
    let (s, top) = (&r.s, k.z(base));
    let head = top - 0.80;
    let low = (GH - 0.55).min(head - rise);
    let holes: Vec<Hole> = r.bays.iter().map(|u| Hole { u: *u, z: [0.0, head], arch: rise }).collect();
    k.panel(s, "Base", s.span(FOOT), [0.0, top], FOOT, &holes);
    for (i, h) in holes.iter().enumerate() {
        if r.middle(i, 0) {
            let c = h.mid();
            let d = hole([c - door.wide / 2.0, c + door.wide / 2.0], 0.0, low - 0.60);
            k.panel(s, "Stone", h.u, [0.0, low], FOOT, &[d]);
            k.entrance(s, &d, FOOT, "Stone", &Entry { stone: "", ..*door });
        } else { k.shop(s, &hole(h.u, 0.0, low), FOOT, "Base", shop, Some(if i % 2 == 0 { 0.2 } else { 0.8 })) }
        // (a high one has a floor behind it, and a beam before that too)
        let win = Win { panes: Panes::Steel(6, 4), deep: 0.40, bar: 0.09, ..WIN };
        let last = if base > 2 { k.z(2) } else { low };
        if last > low { k.win(s, &hole(h.u, low, last), FOOT, "Base", &win) }
        k.win(s, &Hole { z: [last, head], ..*h }, FOOT, "Base", &Win { over: Over::Ring("Stone", 0.34), ..win });
        for y in if last > low { vec![low, last] } else { vec![low] } { k.bx(s, "Iron", h.u, [FOOT - 0.42, FOOT + 0.03], [y - 0.10, y + 0.38], "klr") }
    }
    // stones at the foot of the piers and where the arches start
    if k.m.mid() { for p in r.feet(FOOT + 0.10, 0.02) { k.bx(s, "Stone", p, [FOOT, FOOT + 0.10], [0.0, 0.95], "kb"); k.bx(s, "Stone", p, [FOOT, FOOT + 0.10], [head - rise - 0.32, head - rise], "k") } }
}

// ------------------------------------------------------------------------------------------------------------ the glasshouse
/// Steel and glass on the roof from floor `f` on: its last floor leans in as the roof of a studio, over a low wall if it is the only one.
fn glasshouse(k: &mut Kit, ring: &[V2], z: f64, f: i32, n: i32) {
    let ss = sides(ring);
    let lift = z - k.z(f);
    let (eave, top) = (k.z(n - 1) + lift + if n - f > 1 { 0.0 } else { 1.0 }, k.z(n) + lift);
    let run = cl(ss[0].l.min(ss[1].l) * 0.20, 1.0, 2.6);
    let rows: Vec<V2> = if n - f > 1 { (f..n - 1).map(|i| [k.z(i) + lift + 0.25, k.z(i + 1) + lift - 0.18]).collect() } else { vec![[z + 0.25, eave - 0.18]] };
    for s in &ss {
        let cols = spread(s.l, 0.15, 3.0, 9.0).into_iter().map(|c| [c[0] - 0.10, c[1] + 0.10]).collect::<Vec<_>>();
        k.grid(s, &Grid { mat: "Frame", u: s.span(0.0), z: [z, eave], cols: &cols, rows: &rows, win: &Win { panes: if n - f > 1 { Panes::Steel(6, 4) } else { Panes::Leaves(3) }, deep: 0.10, bar: 0.09, ..WIN }, ..GRID });
        // the slope: a rib to every pane, cut off by the hips
        let count = (s.l / 1.15).round().max(2.0);
        let one = s.l / count;
        let uv = |u: f64, t: f64| [u / one * 1.6, 3.55 * n as f64 + 0.8 + 2.66 * t];
        k.m.poly_uv("Glass", &[s.at(0.0, 0.0, eave), s.at(s.l, 0.0, eave), s.at(s.l - run, -run, top), s.at(run, -run, top)], &[uv(0.0, 0.0), uv(s.l, 0.0), uv(s.l - run, 1.0), uv(run, 1.0)], [count * 1.6, 3.55 * (n + 5) as f64]);
        let on = |u: f64, t: f64| s.at(u, -run * t, eave + (top - eave) * t);
        if k.m.near() {
            for i in 1..count as usize { let u = one * i as f64; k.beam(on(u, 0.0), on(u, (u / run).min((s.l - u) / run).min(1.0)), 0.09, "Frame") }
            for t in [0.36, 0.70] { k.beam(on(run * t, t), on(s.l - run * t, t), 0.07, "Frame") }
        }
        k.beam(on(0.0, 0.0), on(run, 1.0), 0.24, "Frame");
        k.beam(on(0.0, 0.0), on(s.l, 0.0), 0.24, "Frame");
    }
    let r: Vec<V2> = (0..4).map(|i| ss[i].p(run, -run)).collect();
    k.roof(&r, top, 0.35, "Frame", "Frame", "Roof", false);
    k.area(ring, n - f);
}
