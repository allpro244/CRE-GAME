//! PINSTRIPE TOWER, after a tower on the Avenue of the Americas, New York, 1971: limestone piers from the pavement to the roof
//! in front of dark glass and bronze, the windows in pairs between them; a tall hall below, louvres under a plain stone edge
//! above. Shapes: sheer; a tower that stands back on a broad base; corners left open in glass.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const GH: f64 = 5.2;
const FL: f64 = 3.7;
/// how far the piers stand in front of the glass, and how wide they are
const OUT: f64 = 0.42;
const PIER: f64 = 1.3;
/// a pier and the pair of windows beside it
const PITCH: f64 = 4.0;
/// how much wider the piers between the parts of a long front are
const BROAD: f64 = 1.2;
const PAR: f64 = 0.9;

/// A wall, its pairs of windows, and how much of it is open glass at each corner.
struct Front { s: Side, cols: Vec<V2>, open: f64 }

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut k = Kit::new(m, lot, GH, FL);
    let (hw, hd, n) = (lot.w / 2.0 - OUT - 0.1, lot.d / 2.0 - OUT - 0.1, lot.floors as i32);
    let hall = if n > 7 && lot.ground != 2 { 2 } else { 1 };
    k.foot(hall);
    // (the last floor of each tier: a tower on its base, or all in one)
    let ends = if lot.shape == 2 { vec![n - (n * 35 / 100).max(1), n] } else { vec![n] };
    let (mut r, mut from) = ([-hw, -hd, hw, hd], 0);
    for (i, &to) in ends.iter().enumerate() {
        let ring = block(r, 0.0);
        let f: Vec<Front> = sides(&ring).into_iter().map(|s| front(s, lot.shape == 3)).collect();
        let last = to == n;
        let z1 = k.z(to) + if last { 0.7 } else { 0.0 };
        let z0 = if i == 0 { ground(&mut k, &f, lot.ground, hall); k.z(hall) } else { k.z(from) };
        let edge = z1 - 0.40;
        // the floors of windows, and louvres in place of the last one
        let glass = Win { panes: Panes::One, deep: 0.14, bar: 0.08, ..WIN };
        let slats = Win { panes: Panes::Steel(1, 8), glass: "Louvre", ..glass };
        let grid = to - last as i32;
        for a in &f {
            let was = k.m.l;
            // (the backs of a very large building are drawn as from further off)
            if k.lean == 2 && !a.s.street() { k.m.l = was.max(1) }
            let (rows, top) = (k.rows(from.max(hall), grid, 0.55, 3.15), [[k.z(grid) + 0.35, edge]]);
            let mut wall = |s: &Side, u: V2, cols: &[V2], deep: f64| {
                k.grid(s, &Grid { mat: "Panel", u, z: [z0, k.z(grid)], cols, rows: &rows, win: &Win { deep, ..glass }, ..GRID });
                if last { k.grid(s, &Grid { mat: "Panel", u, z: [k.z(grid), z1], cols, rows: &top, win: &Win { deep, ..slats }, ..GRID }) }
            };
            wall(&a.s, [a.open, a.s.l - a.open], &a.cols, 0.14);
            // (the glass of an open corner lies flush, or its floors would show as teeth against the sky)
            for u in a.corners() { let c = a.s.part(u[0], u[1]); wall(&c, c.span(0.0), &split(&[[0.0, c.l]], 2, 0.0), 0.04) }
            // (from further off nothing else closes the edge of the wall beside it)
            if !k.m.near() { for (u, w) in a.corners().iter().zip([[-0.06, 0.0], [0.0, -0.06]]) { let x = if w[0] < 0.0 { u[1] } else { u[0] }; k.m.quad("Panel", a.s.at(x, w[0], z0), a.s.at(x, w[1], z0), a.s.at(x, w[1], z1), a.s.at(x, w[0], z1)) } }
            k.m.l = was;
        }
        let foot = if i == 0 { 0.0 } else { z0 };
        let low = if i == 0 { short(&f, lot.ground) } else { vec![vec![]; 4] };
        piers(&mut k, &f, [foot, edge], z0, &low);
        // the plain edge that closes the stripes
        let o = block([r[0] - OUT, r[1] - OUT, r[2] + OUT, r[3] + OUT], 0.0);
        for s in &sides(&o) { k.quad(s, "Wall", s.span(0.0), [edge, z1], 0.0); k.strip(s, "Wall", None, -OUT, 0.0, edge, false) }
        k.roof(&o, z1, PAR, "Wall", "Cap", "Roof", !last);
        k.area(&ring, to - from);
        from = to;
        let step = |l: f64| cl(l * 0.15, 1.6, PITCH);
        let (x, y) = (step(2.0 * hw), step(2.0 * hd));
        r = [r[0] + x, r[1] + y, r[2] - x, r[3] - y];
    }
    k.info
}
impl Front {
    /// its open corners
    fn corners(&self) -> Vec<V2> { if self.open > 0.0 { vec![[0.0, self.open], [self.s.l - self.open, self.s.l]] } else { vec![] } }
}
fn front(s: Side, open: bool) -> Front {
    let open = if open { cl(s.l * 0.17, 1.4, 3.2) } else { 0.0 };
    let (a, end) = if open > 0.0 { (open, PIER) } else { (0.0, PIER - OUT) };
    let l = s.l - 2.0 * a;
    let parts = if l < 44.0 { 1 } else { 2 * (l / 50.0).round() as usize + 1 };
    let free = l - 2.0 * end - (parts - 1) as f64 * BROAD;
    let n = round_even((free + PIER) / PITCH).max(parts as f64) as usize;
    let g = (free - (n - 1) as f64 * PIER) / n as f64;
    // (the middle part takes what is over)
    let mut size = vec![n / parts; parts];
    let mut rest = n % parts;
    if rest % 2 == 1 { size[parts / 2] += 1; rest -= 1 }
    for i in 0..rest / 2 { size[i] += 1; size[parts - 1 - i] += 1 }
    let mut u = a + end;
    let mut cols = vec![];
    for q in size { for _ in 0..q { cols.push([u, u + g]); u += g + PIER } u += BROAD }
    Front { s, cols, open }
}
/// The stone piers of an outline, and the bronze fin between the two windows of a pair.
fn piers(k: &mut Kit, f: &[Front], z: V2, hall: f64, short: &[Vec<usize>]) {
    for (i, a) in f.iter().enumerate() {
        let (b, n) = (&f[(i + 1) % f.len()], a.cols.len());
        for j in 0..=n {
            let u = if j > 0 { a.cols[j - 1][1] } else { a.open };
            if j == 0 && a.open == 0.0 { continue }
            if j < n || a.open > 0.0 { let v = if j < n { a.cols[j][0] } else { a.s.l - a.open }; k.pier(&a.s, "Wall", [u, v], [0.0, OUT], [if short[i].contains(&j) { hall } else { z[0] }, z[1]], false); continue }
            // round the corner
            let (v, end) = (b.cols[0][0], a.s.u1(OUT));
            k.quad(&a.s, "Wall", [u, end], z, OUT);
            k.quad(&b.s, "Wall", [b.s.u0(OUT), v], z, OUT);
            let q = |s: &Side, u: f64, w: f64, z: f64| s.at(u, w, z);
            k.m.quad("Wall", q(&a.s, u, 0.0, z[0]), q(&a.s, u, OUT, z[0]), q(&a.s, u, OUT, z[1]), q(&a.s, u, 0.0, z[1]));
            k.m.quad("Wall", q(&b.s, v, OUT, z[0]), q(&b.s, v, 0.0, z[0]), q(&b.s, v, 0.0, z[1]), q(&b.s, v, OUT, z[1]));
        }
        if k.m.mid() { for c in &a.cols { let m = (c[0] + c[1]) / 2.0; k.bx(&a.s, "Metal", [m - 0.10, m + 0.10], [-0.14, 0.12], [hall, z[1]], "bkt") } }
    }
}
/// The bays in the middle of the main front that are doors: two of an even number, else one, or three of a long front. A
/// narrow front with a shop has its door beside it.
fn doors(a: &Front, kind: u8) -> std::ops::Range<usize> {
    let n = a.cols.len();
    if !a.s.main() { return n..n }
    if n == 2 && kind == 2 { return 0..1 }
    let m = if n % 2 == 0 { 2 } else if n >= 9 { 3 } else { 1 };
    (n - m) / 2..(n + m) / 2
}
/// The doors, and then the other bays by twos under one beam, counted from the corners: one alone where a broad pier or the
/// doors leave no more.
fn wide(a: &Front) -> Vec<[usize; 2]> {
    let (n, way) = (a.cols.len(), doors(a, 3));
    let near = |i: usize| a.cols[i + 1][0] - a.cols[i][1] < PIER + 0.1;
    let mut v = if way.is_empty() { vec![] } else { vec![[way.start, way.end - 1]] };
    let mut i = 0;
    while i < way.start { let two = i + 1 < way.start && near(i); v.push([i, i + two as usize]); i += 1 + two as usize }
    let mut j = n;
    while j > way.end { let two = j - 1 > way.end && near(j - 2); v.push([j - 1 - two as usize, j - 1]); j -= 1 + two as usize }
    v
}
/// Which piers stop over the hall.
fn short(f: &[Front], kind: u8) -> Vec<Vec<usize>> {
    f.iter().map(|a| if kind == 3 && a.s.street() { wide(a).iter().flat_map(|q| q[0] + 1..q[1] + 1).collect() } else { vec![] }).collect()
}
fn ground(k: &mut Kit, f: &[Front], kind: u8, hall: i32) {
    let up = k.z(hall);
    let head = if kind == 2 { GH - 0.70 } else if kind == 3 { up - 1.15 } else { up - 0.55 };
    let door = Entry { frame: "Metal", wide: 2.6, ..ENTRY };
    let shop = Shop { frame: "Metal", awning: "Awning", deep: 0.35, ..SHOP };
    let rear = Win { panes: Panes::One, deep: 0.14, bar: 0.08, ..WIN };
    // the hall's glass stands back behind the piers
    let tall = Win { panes: Panes::Tee(2), deep: 0.45, bar: 0.09, jamb: "Panel", frame: "Metal", glass: "Shop", ..WIN };
    let tall = if kind == 3 { Win { panes: Panes::Tee(4), deep: 0.85, bar: 0.13, jamb: "Wall", ..tall } } else { tall };
    let open = Win { panes: Panes::Tee(2), deep: 0.06, bar: 0.09, glass: "Shop", ..WIN };
    // (the doors of the house first: the game takes the first for the main one)
    let mut order: Vec<&Front> = f.iter().collect();
    order.sort_by_key(|a| !a.s.main());
    for a in order {
        let (s, way, l) = (&a.s, doors(a, kind), a.s.l);
        for u in a.corners() {
            let c = s.part(u[0], u[1]);
            let h = hole(if u[0] == 0.0 { [0.0, u[1] - 0.12] } else { [0.12, c.l] }, 0.35, head);
            k.panel(&c, "Panel", c.span(0.0), [0.0, up], 0.0, &[h]);
            k.win(&c, &h, 0.0, "Panel", &open);
        }
        let part = [a.open, l - a.open];
        if !s.street() {
            let mut rows = vec![[1.2, GH - 0.9]];
            rows.extend(k.rows(1, hall, 0.55, 3.15));
            k.grid(s, &Grid { mat: "Panel", u: part, z: [0.0, up], cols: &a.cols, rows: &rows, win: &rear, ..GRID });
            continue;
        }
        let couples = kind == 3;
        let row: Vec<[usize; 2]> = if couples { wide(a) } else { way.clone().chain((0..a.cols.len()).filter(|i| !way.contains(i))).map(|i| [i, i]).collect() };
        let ways = if couples { !way.is_empty() as usize } else { way.len() };
        let holes: Vec<Hole> = row.iter().map(|q| hole([a.cols[q[0]][0], a.cols[q[1]][1]], 0.0, head)).collect();
        k.panel(s, "Panel", part, [0.0, up], 0.0, &holes);
        for (i, h) in holes.iter().enumerate() {
            if i < ways { k.entrance(s, h, 0.0, if couples { "Wall" } else { "Panel" }, &door) } else if kind == 2 { k.shop(s, h, 0.0, "Panel", &shop, Some(if i % 2 == 0 { 0.2 } else { 0.8 })) } else {
                k.win(s, h, 0.0, "Wall", &tall);
                k.bx(s, "Foot", h.u, [-tall.deep, 0.15 - tall.deep], [0.0, 0.40], "kb");
            }
        }
        // the beam that carries the piers that stop over the hall
        if couples {
            k.quad(s, "Wall", if a.open > 0.0 { part } else { s.span(OUT) }, [head, up], OUT);
            k.strip(s, "Wall", Some(part), 0.0, OUT, head, false);
            k.strip(s, "Wall", Some(part), 0.0, OUT, up, true);
        }
        if way.is_empty() { continue }
        let u = [(a.cols[way.start][0] - PIER * 0.6).max(0.0), (a.cols[way.end - 1][1] + PIER * 0.6).min(l)];
        k.marquee(s, u, 0.0, 3.15, OUT + 0.95, 0.34, "Metal");
    }
}
