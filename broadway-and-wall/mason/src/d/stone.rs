//! LIMESTONE APARTMENT HOUSE, after 15 Central Park West, New York (Robert A.M. Stern, 2008). Stacks of bow windows, big
//! stone frames with paired windows between them, round corner bays, and a top that breaks up into terraces, copper roofs,
//! chimneys and a colonnade. One grid of bays: a shape is only a height, in floors, for every bay of the plan, so every
//! step and slot falls on the wall's own lines.
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};
use std::f64::consts::PI;

const FL: f64 = 3.55;
/// above this nobody in the street makes out the underside of a sill
const HIGH: f64 = 18.0;
/// the stone of the street floors
const B0: &str = "Base";
type Cell = (i32, i32);
/// a point of a curved front: where it is, and the way it looks
type P4 = [f64; 4];

fn or<T>(c: bool, a: T, b: T) -> T { if c { a } else { b } }
fn rnd(x: f64) -> i32 { round_even(x) as i32 }
fn cells(a: i32, b: i32, c: i32, d: i32) -> impl Iterator<Item = Cell> { (a..c).flat_map(move |i| (b..d).map(move |j| (i, j))) }
/// a point of a curved front, pushed out by w
fn off(p: P4, w: f64, z: f64) -> V3 { [p[0] + p[2] * w, p[1] + p[3] * w, z] }
/// part of a circle, degrees from east, counter-clockwise
fn arc(cx: f64, cy: f64, r: f64, a0: f64, a1: f64, k: usize) -> Vec<P4> {
    (0..=k).map(|q| { let t = (a0 + (a1 - a0) * q as f64 / k as f64).to_radians(); [cx + r * t.cos(), cy + r * t.sin(), t.cos(), t.sin()] }).collect()
}

/// up to so many floors the far level still draws each of them
const LOW: i32 = 16;

/// A straight wall: a start, d along, o out, l length, k bays of b; s0 s1 its ends: 1 an outer corner, -1 an inner one, 0
/// runs on. Places on it are [u along, w out, z up].
#[derive(Clone)]
struct Run {
    a: V2, d: V2, o: V2, l: f64, k: i32, b: f64, s0: i32, s1: i32, t0: f64, t1: f64, lab: char,
    cells: Vec<Cell>, outs: Vec<Cell>, side: char, pl: char, nl: char, r0: bool, r1: bool, kind: Vec<char>,
}
impl Run {
    fn new(a: V2, d: V2, l: f64, k: i32, s0: i32, s1: i32, lab: char) -> Run {
        let side = if d[0] > 0.5 { 'S' } else if d[1] > 0.5 { 'E' } else if d[0] < -0.5 { 'N' } else { 'W' };
        Run { a, d, o: [d[1], -d[0]], l, k, b: l / k.max(1) as f64, s0, s1, t0: 0.0, t1: 0.0, lab, cells: vec![], outs: vec![], side, pl: ' ', nl: ' ', r0: false, r1: false, kind: vec![] }
    }
    fn p(&self, u: f64, w: f64, z: f64) -> V3 { [self.a[0] + self.d[0] * u + self.o[0] * w, self.a[1] + self.d[1] * u + self.o[1] * w, z] }
    fn u0(&self, w: f64) -> f64 { self.t0 - self.s0 as f64 * w }
    fn u1(&self, w: f64) -> f64 { self.l - self.t1 + self.s1 as f64 * w }
    /// a point of a rail or a curve on this wall, looking (nu along, nw out)
    fn n(&self, u: f64, w: f64, nu: f64, nw: f64) -> P4 { let p = self.p(u, w, 0.0); [p[0], p[1], self.d[0] * nu + self.o[0] * nw, self.d[1] * nu + self.o[1] * nw] }
}

/// floors f0 to f1 in groups of two and three, so the fronts read in big pieces; on a tower of n floors larger ones
fn groups(f0: i32, f1: i32, n: i32) -> Vec<(i32, i32)> {
    let k = f1 - f0;
    let t = if n < 38 { 3 } else if n < 60 { 4 } else { 5 };
    if t > 3 && k > 3 { let mut v = split(f0, f1, t as f64); v.push(f1); return v.windows(2).map(|q| (q[0], q[1])).collect() }
    let g: Vec<i32> = match k { 1 => vec![1], 2 => vec![2], 3 => vec![3], 4 => vec![2, 2], 5 => vec![3, 2], 6 => vec![3, 3], 7 => vec![2, 3, 2], 8 => vec![2, 3, 3], _ => { let mut v = vec![3; (k / 3) as usize]; match k % 3 { 1 => { v[0] = 2; v.push(2) } 2 => v.insert(0, 2), _ => {} } v } };
    let mut f = f0;
    g.into_iter().map(|q| { f += q; (f - q, f) }).collect()
}
/// what stands in each bay of a front: C corner, B bow window, D part of a wide bow over two or three bays, P window in a big frame.
/// Counted from the round corner: a bow every third bay from the far end, so that pairs of windows stand between them.
/// `turrets`: a turret at both ends, plain wall beside it, and wide bows in the middle
fn kinds(n: i32, turrets: bool) -> Vec<char> {
    let l = n as usize;
    let mut k = vec!['P'; l];
    k[0] = 'C'; k[l - 1] = 'C';
    if !turrets { let mut i = l - 2; while i > 1 || (l == 3 && i == 1) { k[i] = 'B'; if i < 4 { break } i -= 3 } return k }
    if l == 5 { k[2] = 'B' }
    for (a, b) in fronts(n) { for i in a..b { k[i as usize] = 'D' } }
    k
}
/// the wide bows between two turrets: first bay, and the one after the last
fn fronts(n: i32) -> Vec<(i32, i32)> {
    match n { 4 | 6 | 8 => vec![(n / 2 - 1, n / 2 + 1)], 7 | 9 => vec![(n / 2 - 1, n / 2 + 2)], 10.. => vec![(2, 4), (n - 4, n - 2)], _ => vec![] }
}
fn split(a: i32, b: i32, t: f64) -> Vec<i32> {
    if b <= a { return vec![] }
    let k = rnd((b - a) as f64 / t).max(1);
    (0..k).map(|q| a + rnd((b - a) as f64 * q as f64 / k as f64)).collect()
}

/// how many bays the bow that starts in bay q takes
fn wide(r: &Run, q: i32) -> i32 { r.kind[q as usize..].iter().take_while(|k| **k == 'D').count().max(1) as i32 - (r.r1 && *r.kind.last().unwrap() == 'D') as i32 }
/// half the width of a bow over so many bays, how far it stands out, and its sides at a coarser level
fn bowsize(b: f64, bays: i32) -> (f64, f64, usize) { if bays > 1 { (bays as f64 * b / 2.0 - 0.3, 1.0, 2 * bays as usize) } else { ((b / 2.0 - 0.2).min(1.56), 0.88, 3) } }

struct S {
    m: Mesh, info: Info, n: i32, sh: u8, gr: u8, front: f64,
    lx0: f64, lx1: f64, ly0: f64, ly1: f64, x0: f64, x1: f64, y0: f64,
    nx: i32, ny: i32, bx: f64, by: f64, bm: f64,
    /// floors of the street base, and its height
    bf: i32, hb: f64,
    /// floors of one step of the top
    st: i32,
    /// floors of every bay, [i][j]
    h: Vec<Vec<i32>>,
    /// the free roof: bays a, b to c, d at floor f
    tray: [i32; 5],
    /// copper roofs, the same way
    hips: Vec<[i32; 5]>,
    /// near level: how much of a big house's shaft is drawn in the simpler way of the middle level (0 none, 1 the shaft, 2 all but its foot)
    big: i32,
    round: Vec<(Cell, &'static str)>, tur: bool, court: Option<[i32; 4]>, chim: Vec<(i32, i32, f64, f64)>,
    /// top of the colonnade, and its lowest floor
    log: i32, lg: i32, l0: i32,
    /// floors up to the open temples on the corner turrets
    tt: i32,
    /// floors where a string course runs round the house (the far level draws several tiers as one)
    lines: Vec<i32>,
    /// and floors where one window group ends and the next starts between them
    joins: Vec<i32>, tiers: Vec<(i32, i32)>, kx: Vec<char>, ky: Vec<char>,
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let mut s = S::plan(std::mem::take(m), lot);
    s.m.soft = vec!["Leaf".into()];
    s.roofs();
    for (a, b) in s.tiers.clone() { s.tier(a, b) }
    s.top();
    s.garden_court();
    s.street();
    s.tell();
    *m = s.m;
    s.info
}

impl S {
    // ------------------------------------------------------------------ plan: bays, and the floors of each
    fn plan(m: Mesh, lot: Lot) -> S {
        let (w, d, n, sh, gr) = (lot.w, lot.d, lot.floors.max(2) as i32, lot.shape, lot.ground);
        // front gardens push the house back from the two streets
        let front = or(gr == 3, 2.75, 1.1);
        let (lx0, lx1, ly0, ly1) = (-w / 2.0, w / 2.0, -d / 2.0, d / 2.0);
        let (x0, x1, y0, y1) = (lx0 + 0.95, lx1 - front, ly0 + front, ly1 - 0.95);
        let (nx, ny) = (rnd((x1 - x0) / 3.55).max(3), rnd((y1 - y0) / 3.55).max(3));
        let (bx, by) = ((x1 - x0) / nx as f64, (y1 - y0) / ny as f64);
        let bf = if n >= 34 { 3 } else if n >= 4 { 2 } else { 1 };
        let st = if n >= 32 { rnd(n as f64 / 13.0).max(3) } else if n >= 14 { 2 } else { 1 };
        let st = or(sh == 3, st.min(4), st);
        let load = 2 * (nx + ny) * n;
        let mut s = S {
            m, info: Info::default(), n, sh, gr, front, lx0, lx1, ly0, ly1, x0, x1, y0, nx, ny, bx, by, bm: bx.min(by), bf, hb: bf as f64 * FL, st,
            h: vec![vec![0; ny as usize]; nx as usize], tray: [0; 5], hips: vec![], round: vec![], tur: false, court: None, chim: vec![],
            log: -1, lg: 0, l0: bf, tt: n, lines: vec![], joins: vec![], tiers: vec![], kx: or(sh == 3, kinds(nx, true), kinds(nx, false).into_iter().rev().collect()), ky: kinds(ny, sh == 3), big: if load > 1700 { 2 } else if load > 1000 { 1 } else { 0 },
        };
        let lv = |k: i32| (bf + 1).max(n - k * st);
        let (e, q) = (nx - 1, ny - 1);
        match sh {
            1 => {
                // the crown stands on bays a to e, c0 to b; narrow lots have no step on the west, shallow ones none on the north
                let (a, back) = (or(nx >= 5, 1, 0), ny >= 6);
                let (b, c0) = (or(back, q, ny), if ny >= 8 { 3 } else if ny >= 5 { 2 } else { 1 });
                s.put(0, 0, nx, ny, lv(2)); s.put(a, c0, e, b, lv(0));
                if back { s.put(a, q, e, ny, lv(1)) }
                if c0 > 1 {
                    s.put(a, c0 - 1, e, c0, lv(1)); s.put(0, 0, nx, 1, lv(4)); s.put(or(nx >= 5, nx - 2, e), 0, nx, 1, lv(5)); s.put(0, 1, nx - 1, c0 - 1, or(c0 == 3, lv(3), lv(2))); s.put(e, 1, nx, 2, lv(5)); s.put(e, 2, nx, c0 + 1, lv(3));
                } else { s.put(e, 0, nx, 1, lv(4)); s.put(e, 1, nx, 2, or(ny > 3, lv(3), lv(2))) }
                s.put(e, c0 + 1, nx, b, lv(1));
                if back { s.put(e, q, nx, ny, lv(3)) }
                if a == 1 { s.put(0, 1, 1, c0, lv(3)); s.put(0, 0, 1, 1, lv(4)); s.put(0, c0, 1, c0 + 2, lv(1)); s.put(0, c0 + 2, 1, ny, lv(2)) }
                s.tray = [a, c0, e, b, lv(0)]; s.log = lv(0); s.round = vec![((e, 0), "SE")];
                let h0 = (c0 + 1).max(b - 2);
                if h0 < b { s.hips = vec![[e, h0, nx, b, lv(1)]] }
                // no chimney so close to another that they read as one
                if (b - c0) as f64 * by > 7.5 { s.chim.push((a, c0, 1.0, 1.0)) }
                s.chim.push((e, b, -1.0, -1.0)); s.chim.push((a, b, 1.0, -1.0));
            }
            2 => {
                // a house of hr bays to the street, a court of cr, and the tower behind; a tower too thin for its height takes the court, then the house
                let mut hr = rnd(ny as f64 * 0.34).max(or(ny > 5, 2, 1));
                let mut cr = or(ny - hr >= 5, 2, or(ny > 4, 1, 0));
                let thin = |hr: i32, cr: i32| ((ny - hr - cr) as f64) * by < (n as f64 * FL / 10.0).min(18.0) && (ny - hr - cr) * 2 < ny + 1;
                if cr > 1 && thin(hr, cr) { cr = 1 }
                while hr > 2 && thin(hr, cr) { hr -= 1 }
                if hr > 1 && thin(hr, cr) { hr = 1 }
                if thin(hr, cr) { cr = 0 }
                let t0 = hr + cr;
                let a = or(nx >= 5, 1, 0);
                let hf = if n >= 32 { rnd(n as f64 * 0.27).max(10).min(or(cr > 0, rnd(hr as f64 * by * 6.0 / FL).max(8), 18)).min(18) } else if n >= 18 { rnd(n as f64 * 0.4).max(8).min(10) } else { (bf + 1).max((n - 2).min(rnd(n as f64 * 0.45))) };
                s.put(0, 0, nx, hr, hf); s.put(0, hr, nx, t0, bf); s.put(0, t0, nx, ny, lv(3)); s.put(a, t0, e, ny, lv(0)); s.put(a, t0, e, t0 + 1, lv(1)); if a == 1 { s.put(0, t0, 1, t0 + 1, lv(4)) }
                s.put(e, t0, nx, t0 + 1, lv(5).max(hf)); s.put(e, t0 + 1, nx, ny, lv(2)); if ny - t0 > 2 { s.put(e, ny - 1, nx, ny, lv(4).max(hf)) }
                let cut = hr >= 2 && nx >= 5 && cr > 0;
                if cut { s.put(e, hr - 1, nx, hr, bf) }
                if cr > 0 { s.court = Some([0, hr, nx, t0]) }
                // (the free roof stays clear of the round corner)
                s.tray = [0, 0, e, hr, hf]; s.hips = vec![[a, t0 + 1, e, ny, lv(0)]]; s.log = lv(0); s.round = vec![((e, 0), "SE")];
                if cr > 0 { s.round.push(((e, t0), "SE")) }
            }
            _ => {
                s.tur = true;
                if nx.min(ny) == 3 {
                    // too narrow for a block between the turrets: they stand round a flat roof, and are slimmer
                    s.bm = s.bm.min(2.75);
                    let f = n - st.min(2);
                    s.put(0, 0, nx, ny, f); s.tray = if nx == ny { [0, 1, nx, ny, f] } else if ny > 3 { [0, 1, nx, q, f] } else { [1, 0, e, ny, f] };
                } else {
                    let two = nx.min(ny) >= 8 && n >= 40;
                    s.put(0, 0, nx, ny, or(two, lv(2), lv(1))); s.put(1, 1, e, q, or(two, lv(1), lv(0))); s.tray = [1, 1, e, q, lv(0)];
                    if two { s.tt = lv(1); s.put(2, 2, e - 1, q - 1, lv(0)); s.tray = [2, 2, e - 1, q - 1, lv(0)] }
                    let up = or(two, lv(1), n);
                    // the wide bows rise through the terrace between the turrets and end under copper roofs of their own
                    if n > bf + 2 {
                        if nx > 5 { for (a, c) in fronts(nx) { for j in [0, q] { s.put(a, j, c, j + 1, up); s.hips.push([a, j, c, j + 1, up]) } } }
                        if ny > 5 { for (b, d) in fronts(ny) { for i in [0, e] { s.put(i, b, i + 1, d, up); s.hips.push([i, b, i + 1, d, up]) } } }
                    }
                }
                s.round = vec![((0, 0), "SW"), ((e, 0), "SE"), ((e, q), "NE"), ((0, q), "NW")];
                // four on the smallest lot would leave no house between them: two to the street
                if nx == 3 && ny == 3 { s.round.truncate(2) }
            }
        }
        // where the first step falls
        s.l0 = s.h.iter().flatten().copied().filter(|h| *h > bf).min().unwrap_or(bf);
        // (the colonnade is no more than three floors high, however large the steps are)
        s.lg = s.log - st.min(3);
        let mut lv: Vec<i32> = s.h.iter().flatten().copied().chain([bf]).chain(or(s.log > 0 && s.lg > bf, Some(s.lg), None)).collect();
        lv.sort(); lv.dedup();
        // the wall is ruled into tiers of whole window groups: a first one over the base, a long calm shaft, one below the
        // cornice, and short ones between the steps; from far off only the steps count
        let foot = rnd(n as f64 / 11.0).clamp(3, 6);
        for v in lv.windows(2) {
            let long = v[1] - v[0];
            let mut q = if v[1] > s.l0 { split(v[0], v[1], or(long > 7, 9.0, 4.0)) } else if long < foot + 5 { vec![v[0]] } else {
                let last = or(sh == 3 && long > 2 * foot + 5, v[1] - foot, v[1]);
                let mut q = vec![v[0]];
                q.extend(split(v[0] + foot, last, or(n > 40, 13.0, 11.0)));
                if last < v[1] { q.push(last) }
                q
            };
            q.push(v[1]);
            if s.m.l == 2 {
                for t in q.windows(2) { s.joins.extend(groups(t[0], t[1], n)[1..].iter().map(|g| g.0)) }
                s.lines.extend(&q[1..]);
                q = vec![v[0], v[1]];
            } s.tiers.extend(q.windows(2).map(|t| (t[0], t[1])));
        }
        s
    }
    fn put(&mut self, a: i32, b: i32, c: i32, d: i32, f: i32) { for (i, j) in cells(a.max(0), b.max(0), c.min(self.nx), d.min(self.ny)) { self.h[i as usize][j as usize] = f } }
    /// floors of a bay; none outside the house
    fn hh(&self, c: Cell) -> i32 { if c.0 < 0 || c.1 < 0 || c.0 >= self.nx || c.1 >= self.ny { 0 } else { self.h[c.0 as usize][c.1 as usize] } }
    fn gx(&self, i: i32) -> f64 { self.x0 + i as f64 * self.bx }
    fn gy(&self, j: i32) -> f64 { self.y0 + j as f64 * self.by }
    fn all(&self) -> Vec<Cell> { cells(0, 0, self.nx, self.ny).collect() }
    fn hipped(&self, c: Cell, f: i32) -> bool { self.hips.iter().any(|h| h[4] == f && c.0 >= h[0] && c.0 < h[2] && c.1 >= h[1] && c.1 < h[3]) }
    fn in_tray(&self, c: Cell) -> bool { let t = self.tray; c.0 >= t[0] && c.0 < t[2] && c.1 >= t[1] && c.1 < t[3] }
    fn rounded(&self, c: Cell) -> Option<&'static str> { self.round.iter().find(|r| r.0 == c).map(|r| r.1) }

    // ------------------------------------------------------------------ faces on a straight wall
    /// draws `f` only close up if its second-largest side is that small, and not at all where nobody could see it
    fn thin(&mut self, a: f64, b: f64, c: f64, f: impl FnOnce(&mut S)) {
        let mut s = [a.abs(), b.abs(), c.abs()];
        s.sort_by(|a, b| a.total_cmp(b));
        if s[1] < THIN[self.m.l as usize] { return }
        let was = self.m.fine;
        self.m.fine = was || (self.m.l == 0 && s[1] < FINE);
        f(self);
        self.m.fine = was;
    }
    fn q(&mut self, r: &Run, m: &str, a: V3, b: V3, c: V3, e: V3) {
        let p = |t: V3| r.p(t[0], t[1], t[2]);
        self.m.quad_uv(m, p(a), p(b), p(c), p(e), [a, b, c, e].map(|t| [t[0], t[2]]), [0.0; 2]);
    }
    /// a flat piece of the front
    fn f(&mut self, r: &Run, m: &str, a: f64, b: f64, w: f64, z0: f64, z1: f64) {
        if b - a > 0.005 && z1 - z0 > 0.005 { self.q(r, m, [a, w, z0], [b, w, z0], [b, w, z1], [a, w, z1]) }
    }
    fn glass(&mut self, r: &Run, m: &str, a: f64, b: f64, w: f64, z0: f64, z1: f64) {
        self.m.quad_uv(m, r.p(a, w, z0), r.p(b, w, z0), r.p(b, w, z1), r.p(a, w, z1), [[a, z0], [b, z0], [b, z1], [a, z1]], [b - a, self.n as f64 * FL * 1.02]);
    }
    /// a course along the whole wall, mitred at its corners, or from a to b; skip: b its underside, t its top; i adds the inner face
    #[allow(clippy::too_many_arguments)]
    fn band(&mut self, r: &Run, m: &str, w0: f64, w1: f64, z0: f64, z1: f64, how: &str, a: Option<f64>, b: Option<f64>) {
        let u0 = |w: f64| a.unwrap_or_else(|| r.u0(w));
        let u1 = |w: f64| b.unwrap_or_else(|| r.u1(w));
        self.q(r, m, [u0(w1), w1, z0], [u1(w1), w1, z0], [u1(w1), w1, z1], [u0(w1), w1, z1]);
        if !how.contains('t') { self.q(r, m, [u0(w1), w1, z1], [u1(w1), w1, z1], [u1(w0), w0, z1], [u0(w0), w0, z1]) }
        if !how.contains('b') { self.q(r, m, [u0(w0), w0, z0], [u1(w0), w0, z0], [u1(w1), w1, z0], [u0(w1), w1, z0]) }
        if how.contains('i') { self.q(r, m, [u1(w0), w0, z0], [u0(w0), w0, z0], [u0(w0), w0, z1], [u1(w0), w0, z1]) }
        if a.is_some() || r.s0 == 0 { self.q(r, m, [u0(w0), w0, z0], [u0(w1), w1, z0], [u0(w1), w1, z1], [u0(w0), w0, z1]) }
        if b.is_some() || r.s1 == 0 { self.q(r, m, [u1(w1), w1, z0], [u1(w0), w0, z0], [u1(w0), w0, z1], [u1(w1), w1, z1]) }
    }
    /// a box on the wall; skip: t top, e both ends, b underside, k back
    #[allow(clippy::too_many_arguments)]
    fn bar(&mut self, r: &Run, m: &str, a: f64, b: f64, w0: f64, w1: f64, z0: f64, z1: f64, skip: &str) {
        self.thin(b - a, w1 - w0, z1 - z0, |s| {
            s.f(r, m, a, b, w1, z0, z1);
            if !skip.contains('t') { s.q(r, m, [a, w1, z1], [b, w1, z1], [b, w0, z1], [a, w0, z1]) }
            if !skip.contains('e') { s.q(r, m, [b, w1, z0], [b, w0, z0], [b, w0, z1], [b, w1, z1]); s.q(r, m, [a, w0, z0], [a, w1, z0], [a, w1, z1], [a, w0, z1]) }
            if !skip.contains('b') { s.q(r, m, [a, w0, z0], [b, w0, z0], [b, w1, z0], [a, w1, z0]) }
            if !skip.contains('k') { s.q(r, m, [b, w0, z0], [a, w0, z0], [a, w0, z1], [b, w0, z1]) }
        });
    }

    /// The outline of a set of bays as straight walls, broken where `lab` (bay, bay outside) changes.
    fn runs(&self, set: &[Cell], lab: &dyn Fn(Cell, Cell) -> char, rnd: bool) -> Vec<Run> {
        type U = (Cell, Cell, Cell, char, Cell, Cell);
        let (nx, ny) = (self.nx, self.ny);
        let mut has = vec![false; (nx * ny) as usize];
        for c in set { has[(c.0 * ny + c.1) as usize] = true }
        let isin = |c: Cell| c.0 >= 0 && c.1 >= 0 && c.0 < nx && c.1 < ny && has[(c.0 * ny + c.1) as usize];
        let mut us: Vec<Option<U>> = vec![];
        let mut from: std::collections::HashMap<Cell, Vec<usize>> = Default::default();
        for &(i, j) in set {
            for (a, b, d, out) in [((i, j), (i + 1, j), (1, 0), (i, j - 1)), ((i + 1, j), (i + 1, j + 1), (0, 1), (i + 1, j)), ((i + 1, j + 1), (i, j + 1), (-1, 0), (i, j + 1)), ((i, j + 1), (i, j), (0, -1), (i - 1, j))] {
                if !isin(out) { from.entry(a).or_default().push(us.len()); us.push(Some((a, b, d, lab((i, j), out), (i, j), out))) }
            }
        }
        let cr = |a: Cell, b: Cell| a.0 * b.1 - a.1 * b.0;
        let mut res = vec![];
        for start in 0..us.len() {
            let mut lp: Vec<U> = vec![];
            let mut at = Some(start);
            while let Some(u) = at.and_then(|k| us[k].take()) {
                lp.push(u);
                at = from.get(&u.1).and_then(|v| v.iter().copied().filter(|k| us[*k].is_some()).max_by_key(|k| cr(u.2, us[*k].unwrap().2)));
            }
            if lp.is_empty() { continue }
            let mut g: Vec<Vec<U>> = vec![];
            for u in lp {
                match g.last_mut() { Some(v) if v[0].2 == u.2 && v[0].3 == u.3 => v.push(u), _ => g.push(vec![u]) }
            }
            if g.len() > 1 && g[0][0].2 == g[g.len() - 1][0].2 && g[0][0].3 == g[g.len() - 1][0].3 { let mut t = g.pop().unwrap(); t.append(&mut g[0]); g[0] = t }
            for q in 0..g.len() {
                let (pv, nx_, v) = (*g[(q + g.len() - 1) % g.len()].last().unwrap(), g[(q + 1) % g.len()][0], &g[q]);
                let d = v[0].2;
                let (a, b) = (v[0].0, v[v.len() - 1].1);
                let (pa, pb) = ([self.gx(a.0), self.gy(a.1)], [self.gx(b.0), self.gy(b.1)]);
                let mut r = Run::new(pa, [d.0 as f64, d.1 as f64], (pb[0] - pa[0]).abs() + (pb[1] - pa[1]).abs(), v.len() as i32, cr(pv.2, d), cr(d, nx_.2), v[0].3);
                r.cells = v.iter().map(|x| x.4).collect(); r.outs = v.iter().map(|x| x.5).collect();
                r.pl = pv.3; r.nl = nx_.3;
                let ck = match r.side { 'S' => ("SW", "SE"), 'E' => ("SE", "NE"), 'N' => ("NE", "NW"), _ => ("NW", "SW") };
                // (a turret stands out: the courses run on into it)
                let t = self.bm - or(self.tur, 0.3, 0.0);
                if rnd && r.s0 == 1 && self.rounded(r.cells[0]) == Some(ck.0) { r.s0 = 0; r.t0 = t; r.r0 = true }
                if rnd && r.s1 == 1 && self.rounded(r.cells[r.cells.len() - 1]) == Some(ck.1) { r.s1 = 0; r.t1 = t; r.r1 = true }
                r.kind = r.cells.iter().map(|c| if matches!(r.side, 'S' | 'N') { self.kx[c.0 as usize] } else { self.ky[c.1 as usize] }).collect();
                res.push(r);
            }
        }
        res
    }

    // ------------------------------------------------------------------ curved parts: p counter-clockwise
    /// a course along a curve; how as `band`
    #[allow(clippy::too_many_arguments)]
    fn strip(&mut self, m: &str, p: &[P4], w0: f64, w1: f64, z0: f64, z1: f64, how: &str) {
        let mut u = 0.0;
        for t in p.windows(2) {
            let (a, b) = (t[0], t[1]);
            let l = (b[0] - a[0]).hypot(b[1] - a[1]);
            self.m.quad_uv(m, off(a, w1, z0), off(b, w1, z0), off(b, w1, z1), off(a, w1, z1), [[u, z0], [u + l, z0], [u + l, z1], [u, z1]], [0.0; 2]);
            if !how.contains('t') { self.m.quad(m, off(a, w1, z1), off(b, w1, z1), off(b, w0, z1), off(a, w0, z1)) }
            if !how.contains('b') { self.m.quad(m, off(a, w0, z0), off(b, w0, z0), off(b, w1, z0), off(a, w1, z0)) }
            if how.contains('i') { self.m.quad(m, off(b, w0, z0), off(a, w0, z0), off(a, w0, z1), off(b, w0, z1)) }
            u += l;
        }
    }
    fn cglass(&mut self, p: &[P4], w: f64, z0: f64, z1: f64, m: &str) {
        let mut u = 0.0;
        for t in p.windows(2) {
            let (a, b) = (t[0], t[1]);
            let l = (b[0] - a[0]).hypot(b[1] - a[1]);
            self.m.quad_uv(m, off(a, w, z0), off(b, w, z0), off(b, w, z1), off(a, w, z1), [[u, z0], [u + l, z0], [u + l, z1], [u, z1]], [l * (p.len() - 1) as f64, self.n as f64 * FL * 1.02]);
            u += l;
        }
    }
    #[allow(clippy::too_many_arguments)]
    fn post(&mut self, m: &str, p: P4, wd: f64, w0: f64, w1: f64, z0: f64, z1: f64, skip: &str) {
        let c = (w0 + w1) / 2.0;
        self.m.obox(m, [p[0] + p[2] * c, p[1] + p[3] * c, z0], [-p[3], p[2], 0.0], [-p[2], -p[3], 0.0], [0.0, 0.0, 1.0], wd, w1 - w0, z1 - z0, skip);
    }
    /// a bow window's front: c its middle on the wall, hw half its width, pr how far it stands out
    fn bowp(&self, r: &Run, c: f64, hw: f64, pr: f64, k: usize) -> Vec<P4> {
        let q = (hw * hw + pr * pr) / (2.0 * pr);
        let t = (hw / q).min(1.0).asin();
        (0..=k).map(|i| { let a = -t + 2.0 * t * i as f64 / k as f64; r.n(c + q * a.sin(), q * a.cos() - (q - pr), a.sin(), a.cos()) }).collect()
    }
    /// curved glazed bay from floor f0 to floor f1: sill walls every floor, posts all the way up
    fn stack(&mut self, p: &[P4], posts: &[usize], f0: i32, f1: i32, z: (f64, f64), k: &Stack) {
        let (gi, low) = (k.gi, 0.62);
        let (z0, z1) = z;
        self.cglass(p, -gi, z0, z1, "Glass");
        self.strip(k.sill, p, -gi, 0.0, z0, f0 as f64 * FL + low, "b");
        // (close up a ledge has its top: one looks down on it)
        let far = k.plain && self.m.l > 0;
        let up = |z: f64| or(z > HIGH, "b", "");
        let g = groups(f0, f1, self.n);
        for f in f0 + 1..f1 {
            let zf = f as f64 * FL;
            if !k.pair.is_empty() && !g.iter().any(|q| q.0 == f) { self.strip(k.pair, p, -gi, -0.16, zf - 0.42, zf + low - 0.04, or(self.tur, or(zf > HIGH, "tb", "t"), up(zf))) }
            else { self.strip(k.sill, p, -gi, 0.0, zf - 0.38, zf + low, or(far && k.pair.is_empty(), "tb", or(k.plain, "b", up(zf)))) }
        }
        self.strip(k.sill, p, -gi, 0.0, z1 - 0.47, z1, "t");
        // (the posts at the ends close the bay against the wall; a turret, eight posts, is seen from the side all round)
        for (j, i) in posts.iter().enumerate() { self.post(k.post, p[*i], k.pw, -gi, 0.07, z0, z1, if !k.plain || posts.len() == 8 { "bkt" } else if j > 0 && j + 1 < posts.len() { "bktlr" } else { "bt" }) }
    }
    /// thin metal rail along a line of points
    fn rail(&mut self, p: &[P4], z: f64, h: f64, bal: f64) {
        if self.m.l == 2 { return }
        if self.m.l == 1 { self.strip("Bronze", p, -0.07, 0.0, z + h - 0.12, z + h, "b"); return }
        self.strip("Bronze", p, -0.07, 0.0, z + h - 0.07, z + h, ""); self.strip("Bronze", p, -0.05, -0.02, z + 0.10, z + 0.15, "b");
        for t in p.windows(2) {
            let (a, b) = (t[0], t[1]);
            let l = (b[0] - a[0]).hypot(b[1] - a[1]);
            let k = rnd(l / or(self.big > 1, 0.9, bal)).max(1);
            let d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
            let o = [d[1], -d[0]];
            for q in 0..=k {
                let t = q as f64 / k as f64;
                let (x, y) = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
                let hw = or(q == 0 || q == k, 0.045, 0.022);
                let (e, f) = ([x - d[0] * hw - o[0] * 0.03, y - d[1] * hw - o[1] * 0.03], [x + d[0] * hw - o[0] * 0.03, y + d[1] * hw - o[1] * 0.03]);
                let zt = z + h - 0.07;
                self.m.quad("Bronze", at(e, z), at(f, z), at(f, zt), at(e, zt));
                if q == 0 || q == k { self.m.quad("Bronze", at(f, z), at(e, z), at(e, zt), at(f, zt)) }
            }
        }
    }
    /// rail round a balcony on a straight wall
    fn rrail(&mut self, r: &Run, a: f64, b: f64, w0: f64, w1: f64, z: f64) {
        self.rail(&[r.n(a, w1, 0.0, 1.0), r.n(b, w1, 0.0, 1.0)], z, 1.02, 0.34); self.rail(&[r.n(b, w1, 1.0, 0.0), r.n(b, w0, 1.0, 0.0)], z, 1.02, 0.34); self.rail(&[r.n(a, w0, -1.0, 0.0), r.n(a, w1, -1.0, 0.0)], z, 1.02, 0.34);
    }
    /// middle and radius of a corner turret
    fn turret(&self, c: Cell, kind: &str) -> (f64, f64, f64) {
        let (sx, sy) = (kind.ends_with('E'), kind.starts_with('N'));
        let (p, bm) = (0.85, self.bm);
        let q = (bm + p) - ((bm + p) * (bm + p) - bm * bm + p * p).sqrt();
        (self.gx(c.0 + sx as i32) - or(sx, q, -q), self.gy(c.1 + sy as i32) - or(sy, q, -q), q + p)
    }
    /// the round corner of a bay: a flush quarter circle, or a turret that stands out; and where its posts are
    fn arcof(&self, c: Cell, kind: &str, coarse: bool) -> (Vec<P4>, Vec<usize>) {
        let coarse = coarse || self.m.l > 0;
        let (sx, sy) = (kind.ends_with('E'), kind.starts_with('N'));
        let a = match kind { "SW" => 180.0, "SE" => 270.0, "NE" => 0.0, _ => 90.0 };
        let bm = self.bm;
        if !self.tur { return (arc(self.gx(c.0 + sx as i32) - or(sx, bm, -bm), self.gy(c.1 + sy as i32) - or(sy, bm, -bm), bm, a, a + 90.0, or(coarse, 3, 6)), or(coarse, vec![0, 1, 2, 3], vec![0, 2, 4, 6])) }
        let (x, y, r) = self.turret(c, kind);
        let t = ((r - 0.85) / r).acos().to_degrees();
        if !coarse { return (arc(x, y, r, a - t, a + 90.0 + t, 10), vec![0, 2, 4, 6, 8, 10]) }
        // (fewer sides, and a bit more at both ends to go into the wall)
        let mut p = arc(x, y, r, a - t - 14.0, a - t, 1);
        p.extend(&arc(x, y, r, a - t, a + 90.0 + t, 5)[1..]); p.push(arc(x, y, r, a + 90.0 + t, a + 104.0 + t, 1)[1]);
        (p, (0..8).collect())
    }

    // ------------------------------------------------------------------ planting and small things
    fn ball(&mut self, x: f64, y: f64, z: f64, r: f64) {
        if self.m.l > 0 && r < or(self.m.l == 1, 0.3, 0.8) { return }
        let (h, k) = (1.8 * r, self.m.pick(7, 5, 4));
        let ring = |g: usize, f: f64, t: f64| -> Vec<V3> { (0..k).map(|q| { let a = 2.0 * PI * (q as f64 + 0.5 * (g % 2) as f64) / k as f64; [x + a.cos() * r * f, y + a.sin() * r * f, z + h * t] }).collect() };
        let p = if self.m.l == 0 { vec![ring(0, 0.50, 0.0), ring(1, 0.95, 0.30), ring(2, 0.92, 0.62), ring(3, 0.50, 0.92)] } else { vec![ring(0, 0.62, 0.0), ring(1, 1.04, 0.45), ring(2, 0.55, 0.94)] };
        for w in p.windows(2) { for q in 0..k { let s = (q + 1) % k; self.m.quad("Leaf", w[0][q], w[0][s], w[1][s], w[1][q]) } }
        self.m.poly("Leaf", &p[p.len() - 1]);
        let u: Vec<V3> = p[0].iter().rev().copied().collect();
        self.m.poly("Leaf", &u);
    }
    fn tree(&mut self, x: f64, y: f64, z: f64, r: f64, t: f64) { self.m.bx("Bronze", x - 0.07, y - 0.07, z, x + 0.07, y + 0.07, z + t + 0.3, "bt"); self.ball(x, y, z + t, r) }
    fn tub(&mut self, x: f64, y: f64, z: f64, r: f64, two: bool) {
        if self.m.l > 0 { if self.m.l == 1 { self.m.bx("Plinth", x - 0.3, y - 0.3, z, x + 0.3, y + 0.3, z + 0.55, "b"); self.ball(x, y, z + 1.0, r + 0.05) } return }
        let (a, b) = (ngon(x, y, 0.30, 6, 0.5), ngon(x, y, 0.36, 6, 0.5));
        self.m.loft("Plinth", &a, &b, z, z + 0.55);
        let t: Vec<V3> = b.iter().map(|p| at(*p, z + 0.55)).collect();
        self.m.poly("Green", &t);
        self.m.bx("Bronze", x - 0.04, y - 0.04, z + 0.5, x + 0.04, y + 0.04, z + 1.2, "bt"); self.ball(x, y, z + 1.0, r);
        if two { self.ball(x, y, z + 1.0 + 1.7 * r, r * 0.66) }
    }
    #[allow(clippy::too_many_arguments)]
    fn column(&mut self, m: &str, x: f64, y: f64, z0: f64, z1: f64, r: f64, k: usize) {
        if self.m.l > 0 { self.m.bx(m, x - r, y - r, z0, x + r, y + r, z1, "bt"); return }
        self.m.bx("Trim", x - r * 1.35, y - r * 1.35, z0, x + r * 1.35, y + r * 1.35, z0 + 0.35, "b");
        self.m.loft(m, &ngon(x, y, r, k, 0.5), &ngon(x, y, r * 0.86, k, 0.5), z0 + 0.35, z1 - 0.3);
        self.m.bx("Trim", x - r * 1.4, y - r * 1.4, z1 - 0.3, x + r * 1.4, y + r * 1.4, z1, "t");
    }
    fn dome(&mut self, x: f64, y: f64, z: f64, r: f64, k: usize) {
        let h = r * 0.95;
        let a: &[V2] = if self.m.l < 2 { &[[1.0, 0.0], [0.94, 0.30], [0.76, 0.62], [0.46, 0.87], [0.14, 1.0]] } else { &[[1.0, 0.0], [0.80, 0.60], [0.10, 1.0]] };
        let ring = |q: f64| ngon(x, y, q * r, k, 0.5);
        for w in a.windows(2) { self.m.loft("Roof", &ring(w[0][0]), &ring(w[1][0]), z + w[0][1] * h, z + w[1][1] * h) }
        if self.m.l == 2 { return }
        self.m.loft("Trim", &ring(0.13), &ring(0.11), z + h, z + h + 0.5); self.m.loft("Roof", &ring(0.17), &ring(0.012), z + h + 0.5, z + h + 1.5);
        let c: Vec<V3> = ring(0.17).iter().rev().map(|p| at(*p, z + h + 0.5)).collect();
        self.m.poly("Trim", &c);
        if self.m.l == 1 { return }
        for t in (0..k).step_by(2) {
            let g = 2.0 * PI * (t as f64 + 0.5) / k as f64;
            let p = |q: f64, b: f64, u: f64| [x + g.cos() * (q * r + 0.05) - g.sin() * u, y + g.sin() * (q * r + 0.05) + g.cos() * u, z + b * h + 0.03];
            for w in a.windows(2) { let ([q, b], [c, d]) = (w[0], w[1]); self.m.quad("Trim", p(q, b, -0.06), p(q, b, 0.06), p(c, d, 0.06), p(c, d, -0.06)) }
        }
    }
    /// round open temple: columns, ring beam, copper dome
    fn pavilion(&mut self, x: f64, y: f64, z: f64, r: f64, h: f64) {
        let n = self.m.pick(16, 12, 8);
        let circ = |q: f64| arc(x, y, q, 0.0, 360.0, n);
        let lid = |q: f64, z: f64| -> Vec<V3> { circ(q)[..n].iter().map(|p| [p[0], p[1], z]).collect() };
        self.strip("Trim", &circ(r + 0.12), -r, 0.0, z, z + 0.3, "tb"); self.m.poly("Pave", &lid(r + 0.12, z + 0.3));
        if self.m.l == 2 { self.strip("FarCol", &circ(r - 0.25), 0.0, 0.0, z + 0.3, z + h, "tb") }
        else { for t in 0..8 { let a = 2.0 * PI * (t as f64 + 0.5) / 8.0; self.column("Trim", x + a.cos() * (r - 0.3), y + a.sin() * (r - 0.3), z + 0.3, z + h, 0.19, 6) } }
        self.strip("Trim", &circ(r), -0.62, 0.0, z + h, z + h + 0.55, or(self.m.l < 2, "i", "")); if self.m.l < 2 { self.strip("Trim", &circ(r), -0.2, 0.2, z + h + 0.55, z + h + 0.72, "") }
        let mut c = lid(r - 0.6, z + h + 0.3);
        c.reverse();
        if self.m.l < 2 { self.m.poly("Trim", &c) }
        self.dome(x, y, z + h + or(self.m.l < 2, 0.70, 0.55), r + 0.02, self.m.pick(16, 12, 8));
    }
    fn chimney(&mut self, x: f64, y: f64, z0: f64, z1: f64, w: f64, d: f64) {
        let (a, b) = (w / 2.0, d / 2.0);
        let mut bx = |m: &str, e: f64, z0: f64, z1: f64, skip: &str| self.m.bx(m, x - a - e, y - b - e, z0, x + a + e, y + b + e, z1, skip);
        bx("Wall", 0.0, z0, z1 - 0.5, "b"); bx("Trim", 0.12, z1 - 0.5, z1 - 0.22, ""); bx("Trim", 0.02, z1 - 0.22, z1, "b"); bx("Trim", 0.08, z1 - 1.7, z1 - 1.5, "");
        if self.m.l == 2 { return }
        for q in 0..3 {
            let t = (q as f64 + 0.5) / 3.0 - 0.5;
            let (a, b) = if w >= d { (x + t * w, y) } else { (x, y + t * d) };
            let c = ngon(a, b, 0.13, 6, 0.0);
            if self.m.l == 1 { self.m.bx("Plinth", a - 0.15, b - 0.15, z1, a + 0.15, b + 0.15, z1 + 0.75, "b"); continue }
            self.m.loft("Plinth", &ngon(a, b, 0.17, 6, 0.0), &c, z1, z1 + 0.75);
            let c: Vec<V3> = c.iter().map(|p| at(*p, z1 + 0.74)).collect();
            self.m.poly("Bronze", &c);
        }
    }
    /// A copper roof with standing seams over bays a, b to c, d. Over one bay a small cap; over a tower a steep roof with
    /// dormers that ends in a ridge, or, where the tower is wide, in a parapet round a flat roof: gives that free roof.
    fn hip(&mut self, a: i32, b: i32, c: i32, d: i32, z: f64) -> Option<Tray> {
        let (x0, x1, y0, y1, over) = (self.gx(a), self.gx(c), self.gy(b), self.gy(d), 0.28);
        let g = (x1 - x0).min(y1 - y0) / 2.0;
        let (cap, open) = (g < 2.6, g > 5.6);
        let (h, k) = if cap { ((g * 1.05).min(3.4), g * 0.72) } else if open { (4.1, 2.5) } else { ((g * 1.2).min(5.6), g * 0.88) };
        let grow = |e: f64| rect(x0 - e, y0 - e, x1 + e, y1 + e);
        self.m.prism("Trim", &grow(0.06), z, z + 0.22, None, None); self.m.prism("Trim", &grow(over), z + 0.22, z + 0.46, Some("Trim"), None);
        { let (p, q) = (grow(over), grow(0.0)); for i in 0..4 { let j = (i + 1) % 4; self.m.quad("Trim", at(q[i], z + 0.22), at(q[j], z + 0.22), at(p[j], z + 0.22), at(p[i], z + 0.22)) } }
        let (pa, pb) = (grow(over - 0.1), grow(-k));
        let (za, zb) = (z + 0.46, z + 0.46 + h);
        self.m.loft("Roof", &pa, &pb, za, zb);
        let mut tray = None;
        if open {
            // the roof ends in a coping and a low parapet
            let (p, q) = (grow(0.10 - k), grow(-0.36 - k));
            self.m.prism("Trim", &p, zb - 0.05, zb + 0.85, None, None); self.m.poly("Pave", &q.iter().map(|p| at(*p, zb)).collect::<Vec<V3>>());
            for i in 0..4 { let j = (i + 1) % 4; self.m.quad("Trim", at(p[i], zb + 0.85), at(p[j], zb + 0.85), at(q[j], zb + 0.85), at(q[i], zb + 0.85)); self.m.quad("Trim", at(q[j], zb), at(q[i], zb), at(q[i], zb + 0.85), at(q[j], zb + 0.85)) }
            tray = Some(Tray { x0: x0 + k + 0.45, y0: y0 + k + 0.45, x1: x1 - k - 0.45, y1: y1 - k - 0.45, z: zb + 0.01 });
        } else {
            self.m.prism("Trim", &grow(0.08 - k), zb - 0.02, zb + 0.16, Some("Roof"), None);
            if !cap && self.m.l < 2 {
                // a crest along the ridge, with a ball at both ends
                let e = grow(-k - 0.02);
                let (xm, ym, wide) = ((x0 + x1) / 2.0, (y0 + y1) / 2.0, x1 - x0 >= y1 - y0);
                if wide { self.m.bx("Trim", e[0][0], ym - 0.12, zb + 0.16, e[1][0], ym + 0.12, zb + 0.5, "b") } else { self.m.bx("Trim", xm - 0.12, e[0][1], zb + 0.16, xm + 0.12, e[2][1], zb + 0.5, "b") }
                for s in 0..2 { let p = if wide { [e[s][0], ym] } else { [xm, e[s * 2][1]] }; self.m.loft("Trim", &ngon(p[0], p[1], 0.30, 6, 0.5), &ngon(p[0], p[1], 0.24, 6, 0.5), zb + 0.1, zb + 0.9); self.m.loft("Roof", &ngon(p[0], p[1], 0.36, 6, 0.5), &ngon(p[0], p[1], 0.02, 6, 0.5), zb + 0.9, zb + 2.1) }
            }
        }
        for q in 0..4 {
            let (p, p2, e, e2) = (pa[q], pa[(q + 1) % 4], pb[q], pb[(q + 1) % 4]);
            let l = (p2[0] - p[0]).hypot(p2[1] - p[1]);
            let dd = [(p2[0] - p[0]) / l, (p2[1] - p[1]) / l];
            let bays = or(q % 2 == 0, c - a, d - b);
            let s = (l - (e2[0] - e[0]).hypot(e2[1] - e[1])) / 2.0;
            let oo = [dd[1], -dd[0]];
            let dep = ((e[0] - p[0]) * oo[0] + (e[1] - p[1]) * oo[1]).abs();
            // dormers over the middle bays
            let r = Run::new(p, dd, l, bays, 0, 0, ' ');
            let bay = (l - 2.0 * (over - 0.1)) / bays as f64;
            let mut taken: Vec<f64> = vec![];
            if !cap && self.m.l < 2 {
                for i in 0..bays {
                    let u = over - 0.1 + (i as f64 + 0.5) * bay;
                    if u - 1.0 < s * 0.45 || u + 1.0 > l - s * 0.45 { continue }
                    taken.push(u); self.dormer(&r, u, za, h / dep);
                }
            }
            if self.m.l > 0 { continue }
            let kk = rnd(l / 1.18).max(2);
            for g in 1..kk {
                let u = l * g as f64 / kk as f64;
                let t = if s <= u && u <= l - s { 1.0 } else if u < s { u / s } else { (l - u) / s };
                if t < 0.12 || taken.iter().any(|d| (d - u).abs() < 0.85) { continue }
                let up = 0.07;
                // (along the eaves, out of the slope, up the slope)
                let v = |x: f64, o: f64, t: f64| [p[0] + dd[0] * (u + x) + oo[0] * (o - dep * t), p[1] + dd[1] * (u + x) + oo[1] * (o - dep * t), za + h * t + o];
                self.m.quad("Roof", v(-0.05, up, 0.0), v(0.05, up, 0.0), v(0.05, up, t), v(-0.05, up, t));
                self.m.quad("Roof", v(-0.05, 0.0, 0.0), v(-0.05, up, 0.0), v(-0.05, up, t), v(-0.05, 0.0, t));
                self.m.quad("Roof", v(0.05, 0.0, t), v(0.05, up, t), v(0.05, up, 0.0), v(0.05, 0.0, 0.0));
            }
        }
        tray
    }
    /// a stone dormer with a copper gable on a slope that rises `sl` a metre inwards from the eaves of r
    fn dormer(&mut self, r: &Run, u: f64, z: f64, sl: f64) {
        let (w, f, z1, zg) = (0.72, -0.42, z + 2.0, z + 2.65);
        // where the slope is as high as a line of the dormer
        let back = |h: f64| -(h - z) / sl;
        let zf = z - f * sl;
        for s in [-1.0, 1.0] {
            let q = [[u + s * w, f, zf], [u + s * w, back(z1), z1], [u + s * w, f, z1]];
            let p: Vec<V3> = (if s > 0.0 { [q[0], q[1], q[2]] } else { [q[0], q[2], q[1]] }).iter().map(|t| r.p(t[0], t[1], t[2])).collect();
            self.m.poly("Trim", &p);
            let e = [[u + s * (w + 0.16), f + 0.14, z1 - 0.10], [u + s * (w + 0.16), back(z1 - 0.10), z1 - 0.10], [u, back(zg), zg], [u, f + 0.14, zg]];
            if s > 0.0 { self.q(r, "Roof", e[0], e[1], e[2], e[3]) } else { self.q(r, "Roof", e[1], e[0], e[3], e[2]) }
        }
        self.f(r, "Trim", u - w, u + w, f, zf - 0.05, z1);
        self.m.poly("Trim", &[r.p(u - w - 0.16, f + 0.14, z1 - 0.10), r.p(u + w + 0.16, f + 0.14, z1 - 0.10), r.p(u, f + 0.14, zg)]);
        self.q(r, "Trim", [u - w - 0.16, f, z1 - 0.10], [u + w + 0.16, f, z1 - 0.10], [u + w + 0.16, f + 0.14, z1 - 0.10], [u - w - 0.16, f + 0.14, z1 - 0.10]);
        self.glass(r, "Glass", u - 0.48, u + 0.48, f + 0.03, zf + 0.12, z1 - 0.22); self.bar(r, "Bronze", u - 0.04, u + 0.04, f + 0.03, f + 0.08, zf + 0.12, z1 - 0.22, "btk");
    }

    // ------------------------------------------------------------------ wall parts
    /// wall a..b with openings between ha and hb
    #[allow(clippy::too_many_arguments)]
    fn hole(&mut self, r: &Run, m: &str, a: f64, b: f64, ha: f64, hb: f64, w: f64, z0: f64, z1: f64, o: &[(f64, f64)]) {
        self.f(r, m, a, ha, w, z0, z1); self.f(r, m, hb, b, w, z0, z1);
        let mut z = z0;
        for (p, q) in o { self.f(r, m, ha, hb, w, z, *p); z = *q }
        self.f(r, m, ha, hb, w, z, z1);
    }
    /// one window group: reveals, panes in a metal frame, panels on the floor lines fl; plain: without what shows only close up
    #[allow(clippy::too_many_arguments)]
    fn win(&mut self, r: &Run, ha: f64, hb: f64, za: f64, zb: f64, w: f64, dep: f64, fl: std::ops::Range<i32>, m: &str, sill: bool, lights: i32, plain: bool) {
        // (one level down nobody looks at a window from below)
        let low = self.m.l > 0;
        let g = w - dep;
        self.q(r, m, [ha, w, za], [ha, g, za], [ha, g, zb], [ha, w, zb]); self.q(r, m, [hb, g, za], [hb, w, za], [hb, w, zb], [hb, g, zb]); if !low { self.q(r, m, [ha, g, zb], [hb, g, zb], [hb, w, zb], [ha, w, zb]) }
        let panel = |f: i32| (f as f64 * FL - 0.42, f as f64 * FL + 0.58);
        if plain {
            self.q(r, "Trim", [ha, w, za], [hb, w, za], [hb, g, za], [ha, g, za]);
            if sill { self.f(r, "Trim", ha - 0.12, hb + 0.12, w + 0.06, za - 0.16, za) }
            self.glass(r, "Glass", ha, hb, g, za, zb);
            for f in fl { let (p, q) = panel(f); self.f(r, "Panel", ha, hb, g + 0.12, p, q) }
            return;
        }
        if sill { self.bar(r, "Trim", ha - 0.12, hb + 0.12, or(za > HIGH, w, g), w + 0.12, za - 0.16, za, or(za > HIGH, "bk", "k")); if za > HIGH { self.q(r, "Trim", [ha, w, za], [hb, w, za], [hb, g, za], [ha, g, za]) } }
        else { self.q(r, "Trim", [ha, w, za], [hb, w, za], [hb, g, za], [ha, g, za]) }
        let mut z: Vec<f64> = vec![za];
        for f in fl { let (p, q) = panel(f); self.bar(r, "Panel", ha, hb, g, g + 0.22, p, q, "ek"); z.extend([p, q]) }
        z.push(zb);
        let (t, k) = (0.075, lights as f64);
        for z in z.chunks(2) {
            self.f(r, "Bronze", ha, hb, g, z[0], z[1]);
            for q in 0..lights {
                let u = |x: f64| ha + (hb - ha) * x / k;
                self.glass(r, "Glass", u(q as f64) + or(q == 0, t, 0.05), u(q as f64 + 1.0) - or(q == lights - 1, t, 0.05), g + 0.04, z[0] + t, z[1] - t);
            }
            if z[1] - z[0] > 1.9 { self.f(r, "Bronze", ha, hb, g + 0.07, z[1] - 0.74, z[1] - 0.66) }
        }
    }
    /// wall a..b from floor f0 to f1 with a column of window groups in each opening of `at`; floor: the lowest reach down to a
    /// terrace; plain: 1 without what shows only close up, 2 with the openings of a column run together behind its spandrels
    #[allow(clippy::too_many_arguments)]
    fn windows(&mut self, r: &Run, m: &str, a: f64, b: f64, at: &[V2], w: f64, f0: i32, f1: i32, z0: f64, z1: f64, floor: bool, dep: f64, lights: i32, plain: u8) {
        let g = groups(f0, f1, self.n);
        let o: Vec<(f64, f64)> = g.iter().map(|(fa, fb)| (*fa as f64 * FL + or(floor && *fa == f0, 0.12, 0.66), *fb as f64 * FL - or(*fb < f1, 0.42, 0.86))).collect();
        let mut u = a;
        for &[ha, hb] in at {
            self.f(r, m, u, ha, w, z0, z1);
            let mut z = z0;
            for (p, q) in o.iter().chain([&(z1, z1)]) { self.f(r, m, ha, hb, w, z, *p); z = *q }
            if plain > 1 {
                let (za, zb, i) = (o[0].0, o[o.len() - 1].1, w - dep);
                self.q(r, m, [ha, w, za], [ha, i, za], [ha, i, zb], [ha, w, zb]); self.q(r, m, [hb, i, za], [hb, w, za], [hb, w, zb], [hb, i, zb]);
                self.glass(r, "Glass", ha, hb, i, za, zb);
                if self.m.l == 0 { self.q(r, m, [ha, i, zb], [hb, i, zb], [hb, w, zb], [ha, w, zb]) }
                for ((fa, fb), (p, _)) in g.iter().zip(&o) {
                    self.q(r, "Trim", [ha, w + 0.02, *p], [hb, w + 0.02, *p], [hb, i, p + 0.05], [ha, i, p + 0.05]);
                    for f in fa + 1..*fb { self.f(r, "Panel", ha, hb, i + 0.12, f as f64 * FL - 0.42, f as f64 * FL + 0.58) }
                }
            } else { for ((fa, fb), (za, zb)) in g.iter().zip(&o) { self.win(r, ha, hb, *za, *zb, w, dep, fa + 1..*fb, m, !(floor && *fa == f0), lights, plain == 1) } }
            u = hb;
        }
        self.f(r, m, u, b, w, z0, z1);
    }
    fn balcony(&mut self, r: &Run, a: f64, b: f64, z: f64, pr: f64) {
        self.bar(r, "Trim", a, b, 0.0, pr, z - 0.22, z + 0.04, "k"); self.rrail(r, a + 0.05, b - 0.05, 0.0, pr - 0.06, z + 0.04);
        for u in [a + 0.35, b - 0.35] { self.bar(r, "Trim", u - 0.14, u + 0.14, 0.0, pr * 0.6, z - 0.62, z - 0.22, "k") }
    }
    /// how deep the house is behind a front, at height z
    fn behind(&self, r: &Run, z: f64) -> f64 {
        let (di, dj, b) = match r.side { 'S' => (0, 1, self.by), 'N' => (0, -1, self.by), 'E' => (-1, 0, self.bx), _ => (1, 0, self.bx) };
        let bays = |c: &Cell| (0..).take_while(|k| { let (i, j) = (c.0 + di * k, c.1 + dj * k); i >= 0 && j >= 0 && i < self.nx && j < self.ny && self.h[i as usize][j as usize] as f64 * FL > z - 0.5 }).count();
        r.cells.iter().map(bays).min().unwrap_or(1).max(1) as f64 * b
    }
    /// open colonnade in front of a glass wall
    fn loggia(&mut self, r: &Run, z0: f64, z1: f64, plain: bool) {
        // (a top of one narrow bay is a shallower gallery, or its front and back glass would pass each other)
        let fr = -(self.behind(r, z1) / 2.0 - 0.35).min(1.5);
        let k = r.k * 2;
        let b = r.l / k as f64;
        let (zt, far) = (z1 - 1.15, self.m.l == 2);
        self.q(r, "Pave", [r.u0(0.0), 0.0, z0 + 0.03], [r.u1(0.0), 0.0, z0 + 0.03], [r.u1(fr), fr, z0 + 0.03], [r.u0(fr), fr, z0 + 0.03]);
        if far {
            self.band(r, "Trim", -0.75, 0.32, zt, z1, "", None, None); self.f(r, "FarPane", r.u0(-0.4), r.u1(-0.4), -0.4, z0, zt);
            let w = 0.2 + 0.012 * (z1 - z0);
            for q in 1..k { let u = q as f64 * b; self.f(r, "Trim", u - w, u + w, -0.33, z0, zt) }
        } else {
            self.glass(r, "Glass", r.u0(fr), r.u1(fr), fr, z0, z1);
            for q in 1..k { let u = q as f64 * b; self.bar(r, "Bronze", u - 0.06, u + 0.06, fr, fr + 0.12, z0, z1, "btk") }
            for f in 1..rnd((z1 - z0) / FL) { self.band(r, "Bay", fr, fr + 0.2, z0 + f as f64 * FL - 0.35, z0 + f as f64 * FL + 0.35, "", None, None) }
            self.band(r, "Trim", -0.75, 0.0, zt, z1 - 0.3, "i", None, None); self.q(r, "Trim", [r.u0(fr), fr, zt + 0.3], [r.u1(fr), fr, zt + 0.3], [r.u1(-0.7), -0.7, zt + 0.3], [r.u0(-0.7), -0.7, zt + 0.3]);
            self.band(r, "Trim", -0.75, 0.32, z1 - 0.3, z1 - 0.04, "", None, None);
            // (columns as stout as they are tall)
            let big = 0.2 + 0.012 * (z1 - z0);
            for q in 1..k {
                let (c, w) = (r.p(q as f64 * b, -0.38, 0.0), or(q % 2 == 0, big, big * 0.82));
                if self.m.l == 1 { self.bar(r, "Trim", q as f64 * b - w * 0.9, q as f64 * b + w * 0.9, -0.38 - w, -0.38 + w * 0.8, z0 + 0.03, zt, "btk") }
                else { self.column("Trim", c[0], c[1], z0 + 0.03, zt, w, or(plain, 6, 8)) }
            }
        }
        // square corner piers: a front draws its own face and the inner side, the other two faces belong to the next front
        for (u, s) in [(0.0, 1.0), (r.l, -1.0)] {
            for (m, w, e, za, zb, cap) in [("Wall", 0.95, 0.0, z0, zt, false), ("Trim", 1.02, 0.07, zt - 0.32, zt - 0.02, true), ("Trim", 1.02, 0.07, z0 + 0.03, z0 + 0.42, true)] {
                let v = u + s * w;
                let (a, b) = ((u - s * e).min(v), (u - s * e).max(v));
                self.f(r, m, a, b, e, za, zb);
                // (the pier reaches back to the wall: the gallery stops there, and nobody looks through the corner)
                let i = or(cap, -w, fr);
                let q = [[v, e, za], [v, i, za], [v, i, zb], [v, e, zb]];
                if s > 0.0 { self.q(r, m, q[0], q[1], q[2], q[3]) } else { self.q(r, m, q[1], q[0], q[3], q[2]) }
                if cap && matches!(r.side, 'S' | 'N') { self.q(r, m, [a, -w, za], [b, -w, za], [b, e, za], [a, e, za]); self.q(r, m, [a, e, zb], [b, e, zb], [b, -w, zb], [a, -w, zb]) }
            }
        }
        self.rail(&[r.n(0.95, -0.06, 0.0, 1.0), r.n(r.l - 0.95, -0.06, 0.0, 1.0)], z0 + 0.03, 1.0, 0.40);
    }
    /// from far off a wall is flat: one face in the average colour of its stone and windows, and its bows as shape
    fn far_tier(&mut self, r: &Run, f0: i32, f1: i32) {
        let (z0, z1) = (f0 as f64 * FL, f1 as f64 * FL);
        let (mut a, l1) = (or(r.r0, self.bm, 0.0), r.l - or(r.r1, self.bm, 0.0));
        for q in 0..r.k {
            if !matches!(r.kind[q as usize], 'B' | 'D') || (r.r0 && q == 0) || (r.r1 && q == r.k - 1) { continue }
            if q > 0 && r.kind[q as usize] == 'D' && r.kind[q as usize - 1] == 'D' { continue }
            let bays = wide(r, q);
            let c = (q as f64 + bays as f64 / 2.0) * r.b;
            let (hw, pr, ks) = bowsize(r.b, bays);
            self.far_wall(r, "Wall", a, c - hw, z0, z1);
            let p = self.bowp(r, c, hw, pr, ks);
                        self.far_bay(&p, &(0..=ks).collect::<Vec<_>>(), 0.26, "Trim", (z0, z1), f0, f1);
            for f in self.lines.clone() { if f > f0 && f < f1 { self.strip("Trim", &p, 0.0, 0.2, f as f64 * FL - 0.5, f as f64 * FL + 0.1, "b") } }
            if self.hh(r.cells[q as usize]) == f1 { let t: Vec<V3> = p.iter().map(|p| off(*p, 0.1, z1)).collect(); self.m.poly("Roof", &t) }
            if f0 == self.bf { let t: Vec<V3> = p.iter().rev().map(|p| off(*p, 0.0, z0)).collect(); self.m.poly("Trim", &t) }
            a = c + hw;
        }
        self.far_wall(r, "Wall", a, l1, z0, z1);
        for f in self.joins.clone() { if f > f0 && f < f1 { let z = f as f64 * FL; self.f(r, "Wall", r.u0(0.06), r.u1(0.06), 0.06, z - 0.42, z + 0.62) } }
        for f in self.lines.clone() {
            if f <= f0 || f > f1 || (f == f1 && !r.cells.iter().any(|c| self.hh(*c) > f1)) { continue }
            let z = f as f64 * FL;
            self.f(r, "Trim", r.u0(0.3), r.u1(0.3), 0.3, z - 0.42, z + 0.06); self.q(r, "Trim", [r.u0(0.3), 0.3, z + 0.06], [r.u1(0.3), 0.3, z + 0.06], [r.u1(0.0), 0.0, z + 0.06], [r.u0(0.0), 0.0, z + 0.06]);
        }
    }
    /// the string courses round something curved
    fn far_courses(&mut self, p: &[P4], f0: i32, f1: i32, last: bool) {
        for f in self.joins.clone() { if f > f0 && f < f1 { self.strip("Trim", p, 0.0, 0.06, f as f64 * FL - 0.38, f as f64 * FL + 0.62, "tb") } }
        for f in self.lines.clone() { if f > f0 && (f < f1 || (last && f == f1)) { self.strip("Trim", p, 0.0, 0.2, f as f64 * FL - 0.5, f as f64 * FL + 0.1, "b") } }
    }
    /// something curved from far off: its average colour between its posts, and on a low house the floors
    fn far_bay(&mut self, p: &[P4], posts: &[usize], w: f64, m: &str, z: (f64, f64), f0: i32, f1: i32) {
        let bow = m == "Trim";
        if self.n > LOW {
            // side by side in one plane: the posts, folded round the corners of the curve, and between them glass and sills in one colour
            for i in 0..p.len() - 1 {
                let (a, b) = (p[i], p[i + 1]);
                let t = w / 2.0 / (b[0] - a[0]).hypot(b[1] - a[1]);
                let q = |t: f64| -> P4 { std::array::from_fn(|k| a[k] + (b[k] - a[k]) * t) };
                let (u, v) = (or(posts.contains(&i), t, 0.0), or(posts.contains(&(i + 1)), 1.0 - t, 1.0));
                for (n, x, y) in [(m, 0.0, u), (or(bow, "FarSill", "FarWin"), u, v), (m, v, 1.0)] { if y > x { self.strip(n, &[q(x), q(y)], 0.0, 0.0, z.0, z.1, "tb") } }
            }
            return;
        }
        self.strip(or(p.len() > 4 && bow, "FarPane", "FarLight"), p, 0.0, 0.0, z.0, z.1, "tb");
        for f in f0 + 1..f1 { let f = f as f64 * FL; self.strip("Bay", p, 0.0, 0.03, f - 0.42, f + 0.58, "tb") }
    }
    /// stone and window strips side by side, a pair a bay
    fn far_wall(&mut self, r: &Run, m: &str, a: f64, b: f64, z0: f64, z1: f64) {
        // (a tower's longer window groups show more glass, narrow bays less)
        let (mut u, w) = (a, or(self.n < 38 || self.nx.min(self.ny) < 4, 1.0, 1.09) * or(m == "Wall", cl((r.b - 1.55) / 2.0, 0.5, 1.0), 1.0));
        for q in 0..r.k {
            let c = (q as f64 + 0.5) * r.b;
            if c < a || c > b { continue }
            self.f(r, m, u, c - w, 0.0, z0, z1); self.f(r, or(self.n <= LOW, "FarPane", "FarWin"), c - w, c + w, 0.0, z0, z1);
            if self.n <= LOW { for f in rnd(z0 / FL) + 1..rnd(z1 / FL + 0.4) { let f = f as f64 * FL; self.f(r, "Panel", c - w, c + w, 0.03, f - 0.42, f + 0.58) } }
            u = c + w;
        }
        self.f(r, m, u, b, 0.0, z0, z1);
    }
    fn tier(&mut self, f0: i32, f1: i32) {
        let (z0, z1) = (f0 as f64 * FL, f1 as f64 * FL);
        let set: Vec<Cell> = self.all().into_iter().filter(|c| self.hh(*c) >= f1).collect();
        let up = f1 > self.l0;
        let plain: u8 = if self.m.l == 1 || (self.big == 2 && (f0 > self.bf || f1 - f0 > 7)) { 2 } else { (self.big == 1 && f0 > self.bf && !up) as u8 };
        // where every floor is a step, full courses would rule the top like a ladder
        let slim = up && self.st == 1;
        for r in self.runs(&set, &|_, _| ' ', true) {
            if f1 == self.log && f0 >= self.lg && r.cells.iter().all(|c| self.hipped(*c, f1) || (self.tray[4] == f1 && self.in_tray(*c))) { self.loggia(&r, z0, z1, plain > 0); continue }
            if self.m.l == 2 { self.far_tier(&r, f0, f1); continue }
            let mut q = 0;
            while q < r.k {
                let (a, b) = (q as f64 * r.b, (q + 1) as f64 * r.b);
                let c = (a + b) / 2.0;
                let terr = self.hh(r.outs[q as usize]) == f0;
                if (r.r0 && q == 0) || (r.r1 && q == r.k - 1) { self.f(&r, "Wall", or(q == 0, self.bm, a), or(q == 0, b, r.l - self.bm), 0.0, z0, z1); q += 1; continue }
                match r.kind[q as usize] {
                    'C' => { let e = (r.b - 1.5).min(1.9) / 2.0; self.windows(&r, "Wall", a, b, &[[c - e, c + e]], 0.0, f0, f1, z0, z1, terr, 0.42, 2, plain); q += 1 }
                    'B' | 'D' => { let k = wide(&r, q); self.bow(&r, q, k, f0, f1, plain); q += k }
                    _ => {
                        // neighbours share one big frame
                        let mut e = q;
                        while e < r.k && r.kind[e as usize] == 'P' && (self.hh(r.outs[e as usize]) == f0) == terr && !(r.r1 && e == r.k - 1) { e += 1 }
                        let k = e - q;
                        let (bb, fr, rc) = (e as f64 * r.b, 0.34, 0.26);
                        let (za, zb) = (z0 + or(terr, 0.10, 0.22), z1 - 0.56);
                        self.f(&r, "Wall", a, a + fr, 0.0, z0, z1); self.f(&r, "Wall", bb - fr, bb, 0.0, z0, z1); self.f(&r, "Wall", a + fr, bb - fr, 0.0, zb, z1); self.f(&r, "Wall", a + fr, bb - fr, 0.0, z0, za);
                        let (l, h) = (a + fr, bb - fr);
                        self.q(&r, "Trim", [l, 0.0, za], [l, -rc, za], [l, -rc, zb], [l, 0.0, zb]); self.q(&r, "Trim", [h, -rc, za], [h, 0.0, za], [h, 0.0, zb], [h, -rc, zb]);
                        self.q(&r, "Trim", [l, -rc, zb], [h, -rc, zb], [h, 0.0, zb], [l, 0.0, zb]); self.q(&r, "Trim", [l, 0.0, za], [h, 0.0, za], [h, -rc, za], [l, -rc, za]);
                        let at: Vec<V2> = (0..k).map(|g| {
                            let (x, y) = (l.max(a + g as f64 * r.b), h.min(a + (g + 1) as f64 * r.b));
                            let (c, e) = ((x + y) / 2.0, (y - x - 0.9).min(2.05) / 2.0);
                            [c - e, c + e]
                        }).collect();
                        self.windows(&r, "Wall", l, h, &at, -rc, f0, f1, za, zb, terr || (up && k > 1), 0.36, 2, plain);
                        if matches!(r.side, 'S' | 'E') && !terr && ((f0 == self.bf && r.side == 'S') || (up && r.side == 'S' && f1 == self.l0 + self.st)) && k > 1 { self.balcony(&r, a + 0.1, bb - 0.1, z0, 0.95) }
                        q = e;
                    }
                }
            }
            // string course under the next tier
            if r.cells.iter().any(|c| self.hh(*c) > f1) {
                if slim { self.band(&r, "Trim", 0.0, 0.16, z1 - 0.24, z1 + 0.06, "", None, None) }
                else if plain > 0 { self.band(&r, "Trim", 0.0, 0.30, z1 - 0.34, z1 + 0.06, or(self.m.l > 0, "b", ""), None, None) }
                else { self.band(&r, "Trim", 0.0, 0.20, z1 - 0.42, z1 - 0.12, "", None, None); self.band(&r, "Trim", 0.0, 0.34, z1 - 0.12, z1 + 0.06, "", None, None) }
            }
        }
        for (c, kind) in self.round.clone() {
            if self.hh(c) < f1 { continue }
            let (p, po) = self.arcof(c, kind, plain > 0);
            if self.m.l == 2 { let on = self.hh(c) > f1; self.far_courses(&p, f0, f1, on); let po: Vec<usize> = po[1..po.len() - 1].to_vec(); self.far_bay(&p, &po, 0.46, "Wall", (z0, z1), f0, f1); continue }
            self.stack(&p, &po, f0, f1, (z0, z1), &Stack { sill: "Trim", post: "Wall", pw: 0.46, gi: 0.26, pair: "Panel", plain: plain > 0 });
            if self.hh(c) > f1 {
                if slim { self.strip("Trim", &p, 0.0, 0.16, z1 - 0.24, z1 + 0.06, "") }
                else if plain > 0 { self.strip("Trim", &p, 0.0, 0.30, z1 - 0.34, z1 + 0.06, or(self.m.l > 0, "b", "")) }
                else { self.strip("Trim", &p, 0.0, 0.20, z1 - 0.42, z1 - 0.12, ""); self.strip("Trim", &p, 0.0, 0.34, z1 - 0.12, z1 + 0.06, "") }
            }
        }
    }
    /// a stack of bow windows in bay q
    fn bow(&mut self, r: &Run, q: i32, bays: i32, f0: i32, f1: i32, plain: u8) {
        let (z0, z1) = (f0 as f64 * FL, f1 as f64 * FL);
        let (a, b, two) = (q as f64 * r.b, (q + bays) as f64 * r.b, bays > 1);
        let c = (a + b) / 2.0;
        let cell = r.cells[q as usize];
        let end = self.hh(cell) == f1;
        let (hw, pr, ks) = bowsize(r.b, bays);
        // a tall stack that goes on ends a floor early, with a balcony on its head
        let fb = or(f1 - f0 >= 4 && !end, f1 - 1, f1);
        let zc = fb as f64 * FL;
        let kk = or(plain > 0, ks, or(two, 2 * ks, 4));
        let posts: Vec<usize> = if plain > 0 { (0..=kk).collect() } else if two { (0..=kk).step_by(2).collect() } else { vec![1, 2, 3] };
        let p = self.bowp(r, c, hw, pr, kk);
        self.f(r, "Wall", a, c - hw, 0.0, z0, z1); self.f(r, "Wall", c + hw, b, 0.0, z0, z1);
        self.stack(&p, &posts, f0, fb, (z0, zc - or(fb < f1, 0.30, 0.0)), &Stack { sill: "Bay", post: "Trim", pw: or(plain > 0, 0.26, 0.2), gi: 0.16, pair: "", plain: plain > 0 });
        for u in [c - hw, c + hw] { self.bar(r, "Bay", u - 0.13, u + 0.13, 0.0, 0.14, z0, z1, or(plain > 0, "tebk", "bk")) }
        let fan = |p: &[P4], w: f64, z: f64| -> Vec<V3> { p.iter().map(|p| off(*p, w, z)).collect() };
        if fb < f1 {
            self.strip("Trim", &p, -0.9, 0.16, zc - 0.30, zc + 0.02, "");
            let t = fan(&p, -0.1, zc + 0.03);
            self.m.poly("Pave", &t);
            let e: Vec<P4> = p.iter().map(|p| [p[0] + p[2] * 0.08, p[1] + p[3] * 0.08, p[2], p[3]]).collect();
            self.rail(&e, zc + 0.03, 1.02, 0.34);
            let w = 2.0 * hw / bays as f64;
            let at: Vec<V2> = (0..bays).map(|i| { let u = c - hw + i as f64 * w; [u + 0.35, u + w - 0.35] }).collect();
            self.windows(r, "Wall", c - hw, c + hw, &at, 0.0, fb, f1, zc, z1, true, 0.42, 3, plain);
        } else if end {
            // a copper lid that leans back to the wall
            self.strip("Trim", &p, -0.3, 0.18, z1 - 0.18, z1 + 0.06, "");
            let hp = self.hipped(cell, f1);
            let w0 = fan(&p, 0.12, z1 + 0.06);
            let mid = kk as f64 / 2.0;
            let t: Vec<V3> = (0..=kk).map(|x| r.p(c + (x as f64 - mid) * 2.0 / mid * hw * or(hp, 0.62, 0.17), or(hp, 0.27, 0.05), z1 + or(hp, 0.44, 0.91))).collect();
            for x in 0..kk { self.m.quad("Roof", w0[x], w0[x + 1], t[x + 1], t[x]) }
        } else { self.strip("Trim", &p, -0.16, 0.10, z1 - 0.2, z1 + 0.02, "") }
        if f0 == self.bf {
            // corbel under the stack: a cove as deep as the frieze, clear of the window head below
            let w0 = fan(&p, 0.0, z0 - 0.02);
            let mid = kk as f64 / 2.0;
            let t: Vec<V3> = (0..=kk).map(|x| r.p(c + (x as f64 - mid) / mid * hw * 0.80, 0.02, z0 - 0.70)).collect();
            let md: Vec<V3> = t.iter().zip(&w0).map(|(a, b)| { let q = lerp(*a, *b, 0.62); [q[0], q[1], z0 - 0.42] }).collect();
            for x in 0..kk { self.m.quad("Trim", t[x], t[x + 1], md[x + 1], md[x]); self.m.quad("Trim", md[x], md[x + 1], w0[x + 1], w0[x]) }
            self.strip("Trim", &p, -0.1, 0.12, z0 - 0.10, z0 + 0.12, "");
        } else if self.m.l == 0 {
            // the next stack starts over a balcony: its underside
            let t: Vec<V3> = p.iter().rev().map(|p| off(*p, 0.05, z0 + 0.01)).collect();
            self.m.poly("Trim", &t);
        }
    }

    // ------------------------------------------------------------------ roofs, terraces
    fn hedge(&mut self, r: &Run, z: f64) {
        if r.l - r.t0 - r.t1 < 1.6 { return }
        let a = if r.s0 == -1 && r.pl == 't' { Some(0.0) } else { None };
        let b = if r.s1 == -1 && r.nl == 't' { Some(r.l) } else { None };
        if self.m.l == 2 { self.band(r, "Green", -1.35, -0.50, z, z + 1.10, "bi", a, b); return }
        self.band(r, "Trim", -1.35, -0.50, z, z + 0.42, or(self.m.l == 0, "bi", "b"), a, b); self.band(r, "Green", -1.27, -0.58, z + 0.42, z + 1.15, "bi", a.map(|a| a + 0.08), b.map(|b| b - 0.08));
    }
    fn roofs(&mut self) {
        let mut fs: Vec<i32> = self.h.iter().flatten().copied().collect();
        fs.sort(); fs.dedup();
        for f in fs {
            let z = f as f64 * FL;
            let of = |s: &S, c: Cell| if s.hipped(c, f) { 'h' } else if f == s.tray[4] && s.in_tray(c) { 't' } else { 'f' };
            let t: Vec<Cell> = self.all().into_iter().filter(|c| self.hh(*c) == f).collect();
            let set: Vec<Cell> = self.all().into_iter().filter(|c| self.hh(*c) >= f).collect();
            for &(i, j) in &t {
                if self.hipped((i, j), f) { continue }
                let (a, b, c, d) = (self.gx(i), self.gy(j), self.gx(i + 1), self.gy(j + 1));
                match self.rounded((i, j)) {
                    Some(kind) if !self.tur => {
                        let mut p: Vec<V3> = self.arcof((i, j), kind, false).0.iter().map(|p| [p[0], p[1], z]).collect();
                        p.extend([[c, d, z], [a, d, z], [a, b, z]]);
                        self.m.poly("Pave", &p);
                    }
                    _ => self.m.quad("Pave", [a, b, z], [c, b, z], [c, d, z], [a, d, z]),
                }
            }
            if f == self.bf && self.sh != 2 { continue }
            let rs = self.runs(&set, &|a, _| if self.hh(a) == f { of(self, a) } else { 'w' }, true);
            for r in &rs {
                if matches!(r.lab, 'f' | 't') {
                    let hi = z > self.hb + 0.1;
                    if self.m.l > 0 {
                        // one cornice, one wall
                        if hi { self.band(r, "Trim", 0.0, 0.44, z - 0.40, z + 0.10, "", None, None) }
                        if self.m.l == 1 { self.band(r, "Wall", -0.34, 0.0, z, z + 0.89, "bti", None, None); self.band(r, "Trim", -0.42, 0.10, z + 0.89, z + 1.05, "b", None, None) }
                        else { self.band(r, "Trim", -0.38, 0.04, z, z + 1.05, "bi", None, None) }
                    } else {
                        if hi { self.band(r, "Trim", 0.0, 0.30, z - 0.45, z - 0.12, "", None, None); self.band(r, "Trim", 0.0, 0.46, z - 0.12, z + 0.10, "", None, None) }
                        self.band(r, "Wall", -0.34, 0.0, z, z + 0.89, "bi", None, None); self.band(r, "Trim", -0.42, 0.10, z + 0.89, z + 1.05, "i", None, None);
                    }
                }
                if r.lab == 'f' { self.hedge(r, z) }
            }
            for (c, kind) in self.round.clone() {
                if self.hh(c) != f || self.tur { continue }
                let (p, _) = self.arcof(c, kind, false);
                if self.m.l > 0 { self.strip("Trim", &p, 0.0, 0.44, z - 0.40, z + 0.10, "") } else { self.strip("Trim", &p, 0.0, 0.30, z - 0.45, z - 0.12, ""); self.strip("Trim", &p, 0.0, 0.46, z - 0.12, z + 0.10, "") }
                if self.m.l == 2 { self.strip("Trim", &p, -0.38, 0.04, z, z + 1.05, "bi") } else { self.strip("Wall", &p, -0.34, 0.0, z, z + 0.89, "bi"); self.strip("Trim", &p, -0.42, 0.10, z + 0.89, z + 1.05, "i") }
                if of(self, c) != 't' { if self.m.l < 2 { self.strip("Trim", &p, -1.35, -0.5, z, z + 0.42, "bi") } self.strip("Green", &p, -1.27, -0.58, z + or(self.m.l < 2, 0.42, 0.0), z + 1.15, "bi") }
            }
            let tr: Vec<Cell> = t.iter().copied().filter(|c| of(self, *c) == 't').collect();
            if !tr.is_empty() && (self.tur || t.iter().any(|c| self.hipped(*c, f))) {
                // a kerb round the tray where a copper roof stands next to it
                for mut r in self.runs(&tr, &|_, b| if self.hh(b) == f { 'k' } else { 'n' }, false) {
                    if r.lab != 'k' { continue }
                    if r.s0 == 0 { r.s0 = 1 } if r.s1 == 0 { r.s1 = 1 }
                    self.band(&r, "Wall", -0.34, 0.0, z, z + 0.89, "bi", None, None); self.band(&r, "Trim", -0.42, 0.10, z + 0.89, z + 1.05, "i", None, None);
                }
            }
        }
        for ((i, j), _) in self.round.clone() {
            // the roof of the base shows in the corner beside a round bay that stands on it
            if self.sh == 2 && j > 0 { let (a, b, c, d, z) = (self.gx(i), self.gy(j), self.gx(i + 1), self.gy(j + 1), self.hb + 0.01); self.m.quad("Pave", [a, b, z], [c, b, z], [c, d, z], [a, d, z]) }
        }
        for h in self.hips.clone() { let t = self.hip(h[0], h[1], h[2], h[3], h[4] as f64 * FL); self.info.trays.extend(t) }
        if !self.tur { return }
        for (c, kind) in self.round.clone() {
            let (x, y, r) = self.turret(c, kind);
            let f = self.hh(c);
            let mut z = f as f64 * FL;
            let k = self.m.pick(16, 10, 10);
            let p = arc(x, y, r, 0.0, 360.0, k);
            self.strip("Trim", &p, -r + 0.1, 0.42, z - 0.35, z + 0.12, "");
            if f < self.tt {
                let zt = self.tt as f64 * FL + 0.45;
                let po: Vec<usize> = (0..k).step_by(or(k == 16, 2, 1)).collect();
                if self.m.l == 2 { self.strip("FarBow", &p, 0.0, 0.0, z, zt, "tb") } else { self.stack(&p, &po, f, self.tt, (z + 0.10, zt), &Stack { sill: "Trim", post: "Wall", pw: 0.42, gi: 0.26, pair: "Panel", plain: self.m.l == 1 }) }
                if self.m.l == 0 { self.strip("Trim", &p, 0.0, 0.30, zt - 0.45, zt - 0.12, "") } self.strip("Trim", &p, -r + 0.1, 0.46, zt - 0.12, zt + 0.10, "");
                z = zt;
            }
            self.pavilion(x, y, z + 0.1, r - 0.05, 3.3);
        }
    }
    /// chimneys, and a clipped tree at every corner of the terraces
    fn top(&mut self) {
        for (i, j, sx, sy) in self.chim.clone() { let z = self.n as f64 * FL; let k = 1.0 + 0.004 * z; self.chimney(self.gx(i) + sx * 0.42, self.gy(j) + sy * 1.6, z - 0.3, z + 3.9 * k, 0.92, 2.3) }
        for (i, j) in self.all() {
            let h = self.hh((i, j));
            if self.tur || h <= self.bf || self.in_tray((i, j)) || self.hipped((i, j), h) { continue }
            let lo: Vec<Cell> = [(1, 0), (-1, 0), (0, 1), (0, -1)].into_iter().filter(|(a, b)| self.hh((i + a, j + b)) < h).collect();
            if lo.len() >= 2 && lo[0].0 * lo[1].0 + lo[0].1 * lo[1].1 == 0 {
                let (sx, sy) = (lo.iter().map(|q| q.0).sum::<i32>() as f64, lo.iter().map(|q| q.1).sum::<i32>() as f64);
                let k = or(self.rounded((i, j)).is_some(), 1.9, 1.35);
                let r = or(self.st == 1, 0.72, 0.95);
                self.tree(self.gx(i) + self.bx / 2.0 + sx * (self.bx / 2.0 - k), self.gy(j) + self.by / 2.0 + sy * (self.by / 2.0 - k), h as f64 * FL + 0.4, r, 1.15 - 0.2 * (0.95 - r));
            }
        }
    }
    fn garden_court(&mut self) {
        let Some([a, b, c, d]) = self.court else { return };
        let (z, x0, x1, y0, y1) = (self.hb, self.gx(a), self.gx(c), self.gy(b), self.gy(d));
        let mut r = ((y1 - y0) / 2.0 - 1.0).min(2.45);
        if r > 1.4 { self.pavilion(x1 - r - 1.55, (y0 + y1) / 2.0, z, r, 3.1) } else { r = 0.0 }
        let w = x1 - x0 - or(r > 0.0, 2.0 * r + 2.2, 1.4) - 1.6;
        if w < 1.5 { return } // (a narrow court: the pavilion takes all of it)
        let k = rnd(w / 3.6).max(1);
        for q in 0..k {
            let x = x0 + 1.6 + w * (q as f64 + 0.5) / k as f64;
            let e = w / k as f64 / 2.0 - 0.45;
            self.m.bx("Trim", x - e, y0 + 1.0, z, x + e, y1 - 1.0, z + 0.30, "b"); self.m.bx("Green", x - e + 0.14, y0 + 1.14, z + 0.30, x + e - 0.14, y1 - 1.14, z + 0.42, "b");
            self.tree(x, (y0 + y1) / 2.0 + if y1 - y0 > 5.0 { or(q % 2 == 1, -0.9, 0.9) } else { 0.0 }, z + 0.4, 1.2, 1.6);
        }
    }

    // ------------------------------------------------------------------ the street floors
    /// pier of big stone blocks with open joints; ea eb: this end is an outer corner
    fn rust(&mut self, r: &Run, a: f64, b: f64, z0: f64, z1: f64, ea: bool, eb: bool) {
        // beside the round corner bay: smooth stone, its post covers most of it
        if (r.r1 && (b - (r.k - 1) as f64 * r.b).abs() < 0.01) || (r.r0 && (a - r.b).abs() < 0.01) { self.f(r, B0, a, b, 0.0, z0, z1); return }
        let k = rnd((z1 - z0) / 1.1).max(1);
        let h = (z1 - z0) / k as f64;
        let w1 = 0.10;
        let (u0, u1) = (|q: f64| a - or(ea, q, 0.0), |q: f64| b + or(eb, q, 0.0));
        if self.m.l > 0 || matches!(r.side, 'N' | 'W') {
            self.f(r, B0, u0(w1), u1(w1), w1, z0, z1);
            if !ea { self.q(r, B0, [a, -0.05, z0], [a, w1, z0], [a, w1, z1], [a, -0.05, z1]) }
            if !eb { self.q(r, B0, [b, w1, z0], [b, -0.05, z0], [b, -0.05, z1], [b, w1, z1]) }
            return;
        }
        self.q(r, B0, [a, 0.0, z0], [b, 0.0, z0], [b, 0.0, z1], [a, 0.0, z1]);
        for q in 0..k {
            let (p0, p1) = (z0 + q as f64 * h + or(q > 0, 0.045, 0.0), z0 + (q + 1) as f64 * h - 0.045);
            self.q(r, B0, [u0(w1), w1, p0], [u1(w1), w1, p0], [u1(w1), w1, p1], [u0(w1), w1, p1]); self.q(r, B0, [u0(w1), w1, p1], [u1(w1), w1, p1], [b, 0.0, p1], [a, 0.0, p1]);
            if q > 0 && self.big < 2 { self.q(r, B0, [a, 0.0, p0], [b, 0.0, p0], [u1(w1), w1, p0], [u0(w1), w1, p0]) }
            if !ea { self.q(r, B0, [a, 0.0, p0], [a, w1, p0], [a, w1, p1], [a, 0.0, p1]) }
            if !eb { self.q(r, B0, [b, w1, p0], [b, 0.0, p0], [b, 0.0, p1], [b, w1, p1]) }
        }
    }
    fn plinth(&mut self, r: &Run, a: f64, b: f64, ea: bool, eb: bool, h: f64) {
        let w = 0.20;
        // on a bay line two halves meet, elsewhere the end laps the frame
        let on = |u: f64| (u / r.b - round_even(u / r.b)).abs() < 0.01;
        let (a, b) = (a - or(ea || on(a), 0.0, 0.03), b + or(eb || on(b), 0.0, 0.03));
        let (a1, b1) = (a - or(ea, w, 0.0), b + or(eb, w, 0.0));
        self.q(r, "Plinth", [a1, w, 0.0], [b1, w, 0.0], [b1, w, h], [a1, w, h]);
        if self.m.l > 0 { return }
        self.q(r, "Plinth", [a1, w, h], [b1, w, h], [b, 0.0, h], [a, 0.0, h]);
        if !ea { self.q(r, "Plinth", [a, 0.0, 0.0], [a, w, 0.0], [a, w, h], [a, 0.0, h]) }
        if !eb { self.q(r, "Plinth", [b, w, 0.0], [b, 0.0, 0.0], [b, 0.0, h], [b, w, h]) }
    }
    fn lantern(&mut self, r: &Run, u: f64, w: f64, z: f64) {
        self.bar(r, "Bronze", u - 0.05, u + 0.05, w, w + 0.30, z + 0.62, z + 0.70, ""); self.bar(r, "Glow", u - 0.13, u + 0.13, w + 0.14, w + 0.40, z + 0.05, z + 0.52, ""); self.bar(r, "Bronze", u - 0.17, u + 0.17, w + 0.10, w + 0.44, z + 0.52, z + 0.62, ""); self.bar(r, "Bronze", u - 0.15, u + 0.15, w + 0.12, w + 0.42, z - 0.03, z + 0.05, "");
    }
    /// leaves with glass panels, handles and a frame
    #[allow(clippy::too_many_arguments)]
    fn doors(&mut self, r: &Run, a: f64, b: f64, z0: f64, z1: f64, g: f64, k: i32, m: &str) {
        self.glass(r, "Lobby", a, b, g, z0, z1);
        let (t, w) = (0.10, (b - a) / k as f64);
        self.bar(r, m, a, b, g, g + 0.10, z1 - t, z1, "k");
        for q in 0..k {
            let x = a + q as f64 * w;
            self.bar(r, m, x + 0.01, x + t + 0.03, g, g + 0.09, z0, z1 - t, "btk"); self.bar(r, m, x + w - t - 0.03, x + w - 0.01, g, g + 0.09, z0, z1 - t, "btk"); self.bar(r, m, x + t, x + w - t, g, g + 0.085, z0, z0 + 0.55, "bk");
            let s = or(q % 2 == 0, x + w - 0.24, x + 0.24);
            self.bar(r, "Glow", s - 0.025, s + 0.025, g + 0.09, g + 0.16, z0 + 0.85, z0 + 1.45, "k");
        }
    }
    /// rusticated pier, tall framed window, panel, upper window
    fn basewin(&mut self, r: &Run, a: f64, b: f64, ea: bool, eb: bool) {
        let c = (a + b) / 2.0;
        let ww = (b - a - 1.15).min(2.3);
        let (ha, hb, zt, zp, zs) = (c - ww / 2.0, c + ww / 2.0, self.hb - 0.95, self.hb - 0.55, 0.95);
        self.rust(r, a, ha - 0.22, 0.0, zp, ea, false); self.rust(r, hb + 0.22, b, 0.0, zp, false, eb); self.plinth(r, a, ha - 0.22, ea, false, 0.55); self.plinth(r, hb + 0.22, b, false, eb, 0.55);
        self.f(r, B0, ha - 0.22, hb + 0.22, 0.0, 0.0, zs); self.f(r, B0, ha - 0.22, hb + 0.22, 0.0, zt, zp); self.bar(r, "Plinth", ha - 0.22, hb + 0.22, 0.0, 0.14, 0.0, 0.55, "ebk");
        for u in [ha - 0.22, hb] { self.bar(r, "Trim", u, u + 0.22, 0.0, 0.13, 0.55, zt + 0.22, "bk") }
        self.bar(r, "Trim", ha, hb, 0.0, 0.13, zt, zt + 0.22, "ek"); self.win(r, ha, hb, zs, zt, 0.0, 0.42, 1..self.bf, B0, true, 2, self.m.l > 0);
    }
    /// the main door: a deep stone portal, glazed doors under a fan of bars, and a canopy; gives the ends of the portal
    #[allow(clippy::too_many_arguments)]
    fn entrance(&mut self, r: &Run, a: f64, b: f64, portal: f64) -> V2 {
        let c = (a + b) / 2.0;
        let (hw, fr) = ((portal / 2.0).min((b - a) / 2.0 - 0.75), 0.55);
        let (ha, hb, zt, zp) = (c - hw, c + hw, (self.hb - 1.25).min(2.0 * FL - 1.25), self.hb - 0.55);
        self.rust(r, a, ha - fr, 0.0, zp, false, false); self.rust(r, hb + fr, b, 0.0, zp, false, false); self.plinth(r, a, ha - fr, false, false, 0.55); self.plinth(r, hb + fr, b, false, false, 0.55);
        for (x, y) in [(ha - fr, ha), (hb, hb + fr)] { self.bar(r, "Trim", x, y, 0.0, 0.28, 0.0, zt, "bk"); self.bar(r, "Plinth", x - 0.05, y + 0.05, 0.0, 0.36, 0.0, 0.5, "bk") }
        if self.bf > 2 {
            // a third floor over the portal has its own windows
            let (n, za, zb) = (or(hw > 1.5, 2, 1), 2.0 * FL + 0.75, self.hb - 0.95);
            let w = 2.0 * (hw + fr) / n as f64;
            for i in 0..n {
                let (x, y) = (ha - fr + i as f64 * w, ha - fr + (i + 1) as f64 * w);
                let (m, e) = ((x + y) / 2.0, (w / 2.0 - 0.4).min(0.95));
                self.hole(r, B0, x, y, m - e, m + e, 0.0, zt, zp, &[(za, zb)]); self.win(r, m - e, m + e, za, zb, 0.0, 0.42, 0..0, B0, true, 2, self.m.l > 0);
            }
        } else { self.f(r, B0, ha - fr, hb + fr, 0.0, zt, zp) }
        self.bar(r, "Trim", ha - fr, hb + fr, 0.0, 0.28, zt, zt + 0.55, "k"); self.bar(r, "Trim", ha - fr - 0.12, hb + fr + 0.12, 0.0, 0.48, zt + 0.55, zt + 0.72, "k");
        let g = -1.0;
        self.q(r, "Trim", [ha, 0.0, 0.0], [ha, g, 0.0], [ha, g, zt], [ha, 0.0, zt]); self.q(r, "Trim", [hb, g, 0.0], [hb, 0.0, 0.0], [hb, 0.0, zt], [hb, g, zt]);
        self.q(r, "Trim", [ha, g, zt], [hb, g, zt], [hb, 0.0, zt], [ha, 0.0, zt]); self.q(r, "Pave", [ha, 0.28, 0.06], [hb, 0.28, 0.06], [hb, g, 0.06], [ha, g, 0.06]); self.f(r, "Trim", ha, hb, 0.28, 0.0, 0.06);
        // side lights only where the doors between them stay wide enough
        let (sd, dz) = (or(hw > 1.45, 0.62, 0.0), 2.75);
        for (x, y) in [(ha, ha + sd), (hb - sd, hb)] {
            if sd == 0.0 { continue }
            self.glass(r, "Lobby", x, y, g + 0.02, 0.5, dz); self.bar(r, "Bronze", x, y, g, g + 0.12, 0.0, 0.5, "bk"); self.bar(r, "Bronze", x, x + 0.08, g, g + 0.12, 0.5, dz, "bk"); self.bar(r, "Bronze", y - 0.08, y, g, g + 0.12, 0.5, dz, "bk");
        }
        self.doors(r, ha + sd, hb - sd, 0.06, dz, g + 0.02, or(hb - ha - 2.0 * sd < 2.6, 2, 4), "Bronze"); self.bar(r, "Bronze", ha, hb, g, g + 0.22, dz, dz + 0.35, "k");
        self.glass(r, "Lobby", ha, hb, g + 0.02, dz + 0.35, zt);
        let k = rnd(2.0 * hw / 0.5).max(4);
        for q in 0..=k { let u = cl(ha + 2.0 * hw * q as f64 / k as f64, ha + 0.035, hb - 0.035); self.bar(r, "Bronze", u - 0.035, u + 0.035, g + 0.02, g + 0.10, dz + 0.35, zt, "btk") }
        let zm = (dz + 0.35 + zt) / 2.0;
        self.bar(r, "Bronze", ha, hb, g + 0.02, g + 0.12, zm - 0.05, zm + 0.05, "k");
        for u in [ha - fr / 2.0, hb + fr / 2.0] { self.lantern(r, u, 0.28, 2.35) }
        // iron and glass canopy on hangers
        let pr = or(self.gr != 3, self.front + 0.45, 2.3);
        let (ca, cb, zc) = (ha - 0.35, hb + 0.35, 3.55);
        for u in [ca, cb - 0.12] { self.bar(r, "Bronze", u, u + 0.12, 0.28, pr, zc, zc + 0.30, "k") }
        self.bar(r, "Bronze", ca, cb, pr - 0.12, pr, zc - 0.05, zc + 0.34, ""); self.bar(r, "Bronze", ca, cb, 0.28, 0.40, zc, zc + 0.30, "");
        let kk = rnd((cb - ca) / 0.9).max(3);
        for q in 1..kk { let u = ca + (cb - ca) * q as f64 / kk as f64; self.bar(r, "Bronze", u - 0.04, u + 0.04, 0.4, pr - 0.12, zc + 0.08, zc + 0.24, "k") }
        self.q(r, "Lobby", [ca + 0.12, pr - 0.12, zc + 0.16], [cb - 0.12, pr - 0.12, zc + 0.16], [cb - 0.12, 0.4, zc + 0.20], [ca + 0.12, 0.4, zc + 0.20]); self.q(r, "Lobby", [ca + 0.12, 0.4, zc + 0.14], [cb - 0.12, 0.4, zc + 0.14], [cb - 0.12, pr - 0.12, zc + 0.10], [ca + 0.12, pr - 0.12, zc + 0.10]);
        for u in [ca + 0.06, cb - 0.06] {
            let p = [r.p(u - 0.035, 0.28, zc + 1.75), r.p(u + 0.035, 0.28, zc + 1.75), r.p(u + 0.035, pr - 0.1, zc + 0.34), r.p(u - 0.035, pr - 0.1, zc + 0.34)];
            if self.m.l == 0 { self.m.quad("Bronze", p[3], p[2], p[1], p[0]); self.m.quad("Bronze", p[0], p[1], p[2], p[3]) }
        }
        let k = rnd((cb - ca) / 0.32).max(6);
        for q in 0..k { let u = ca + (cb - ca) * (q as f64 + 0.5) / k as f64; self.bar(r, "Glow", u - 0.05, u + 0.05, pr, pr + 0.03, zc + 0.08, zc + 0.18, "k") }
        let w = pr.min(self.front) - 0.05;
        self.q(r, "Accent", [ha + 0.5, w, 0.075], [hb - 0.5, w, 0.075], [hb - 0.5, g + 0.1, 0.075], [ha + 0.5, g + 0.1, 0.075]);
        [ha - fr, hb + fr]
    }
    #[allow(clippy::too_many_arguments)]
    fn awning(&mut self, r: &Run, a: f64, b: f64, z: f64, pr: f64, m: &str, h: f64, w: f64) {
        self.q(r, m, [a, pr, z], [b, pr, z], [b, w, z + h], [a, w, z + h]);
        if self.m.l == 2 { self.f(r, m, a, b, pr, z - 0.30, z); return }
        self.q(r, "Trim", [a, w, z + h - 0.05], [b, w, z + h - 0.05], [b, pr, z - 0.05], [a, pr, z - 0.05]); self.bar(r, m, a, b, pr - 0.03, pr, z - 0.30, z, "");
        for u in [a, b] {
            let q = [r.p(u, w, z + h), r.p(u, w, z - 0.02), r.p(u, pr, z - 0.02)];
            self.m.poly(m, &q); self.m.poly(m, &[q[2], q[1], q[0]]);
        }
    }
    /// stone framed shop window with stall riser, sign board, awning, and a window above
    #[allow(clippy::too_many_arguments)]
    fn shop(&mut self, r: &Run, a: f64, b: f64, ea: bool, eb: bool, q: i32, door: bool) {
        let c = (a + b) / 2.0;
        let ww = b - a - 0.95;
        let (ha, hb, zt, zp, g) = (c - ww / 2.0, c + ww / 2.0, self.hb - 1.0, self.hb - 0.55, -0.45);
        for (x, y, e, f) in [(a, ha, ea, false), (hb, b, false, eb)] { self.rust(r, x, y, 0.0, zp, e, f); self.plinth(r, x, y, e, f, 0.7) }
        self.f(r, B0, ha, hb, 0.0, zt, zp); self.q(r, B0, [ha, 0.0, 0.0], [ha, g, 0.0], [ha, g, zt], [ha, 0.0, zt]); self.q(r, B0, [hb, g, 0.0], [hb, 0.0, 0.0], [hb, 0.0, zt], [hb, g, zt]); self.q(r, B0, [ha, g, zt], [hb, g, zt], [hb, 0.0, zt], [ha, 0.0, zt]);
        let m = or((q / 2) % 2 == 0, "Accent", "Bronze");
        let zs = 3.55;
        self.glass(r, "Lobby", ha, hb, g, 0.0, zs); self.glass(r, "Glass", ha, hb, g, zs + 0.6, zt); self.bar(r, m, ha, hb, g, -0.02, zs, zs + 0.75, "ek"); self.bar(r, "Trim", ha + 0.25, hb - 0.25, -0.02, 0.05, zs + 0.16, zs + 0.58, "k");
        let mut open = vec![(ha, hb)];
        if door {
            let d0 = c - 0.55;
            self.doors(r, d0, d0 + 1.1, 0.04, 2.6, g + 0.04, 1, m); self.bar(r, m, d0 - 0.1, d0 + 1.2, g, g + 0.18, 2.6, 2.75, "k"); self.bar(r, "Trim", d0 - 0.1, d0 + 1.2, g, 0.25, 0.0, 0.04, "k");
            open = vec![(ha, d0 - 0.1), (d0 + 1.2, hb)];
        }
        for (x, y) in open {
            self.bar(r, m, x, y, g, g + 0.16, 0.0, 0.62, "bk");
            let k = rnd((y - x) / 1.1).max(1);
            for t in 0..=k { let u = x + (y - x) * t as f64 / k as f64; self.bar(r, m, u - or(t > 0, 0.05, 0.0), u + or(t < k, 0.05, 0.0) + or(t == 0, 0.05, 0.0), g, g + 0.10, 0.62, zs, "btk") }
        }
        for f in 2..self.bf { self.bar(r, "Panel", ha, hb, g, g + 0.26, f as f64 * FL - 0.42, f as f64 * FL + 0.58, "ek") }
        self.bar(r, m, ha, hb, g, g + 0.10, 2.62, 2.72, "ek");
        for t in [1.0, 2.0] { let u = ha + ww * t / 3.0; self.bar(r, "Bronze", u - 0.05, u + 0.05, g, g + 0.09, zs + 0.75, zt, "btk") }
        self.f(r, "Bronze", ha, hb, g + 0.05, zt - 0.08, zt); self.f(r, "Bronze", ha, hb, g + 0.05, zs + 0.75, zs + 0.85);
        self.awning(r, ha + 0.05, hb - 0.05, 2.72, self.front + 0.05, or(m == "Accent", m, "Canvas"), 0.82, -0.02);
    }
    fn stoop(&mut self, r: &Run, c: f64, z: f64) {
        let (w, pr, d) = (1.5, 2.0, 0.30);
        let k = rnd(z / 0.17).max(3);
        let land = pr - k as f64 * d;
        self.bar(r, "Trim", c - w / 2.0, c + w / 2.0, 0.0, land.max(0.4), 0.0, z, "bk");
        for q in 0..k { let q = q as f64; self.bar(r, "Trim", c - w / 2.0, c + w / 2.0, land + q * d - 0.02, land + (q + 1.0) * d, 0.0, z - (q + 1.0) * z / (k + 1) as f64, "bk") }
        let run = land + k as f64 * d * 0.62;
        for s in [-1.0, 1.0] {
            let (p, q) = (c + s * w / 2.0, c + s * (w / 2.0 + 0.28));
            let (a, b) = (p.min(q), p.max(q));
            self.bar(r, B0, a, b, 0.0, land, 0.0, z + 0.55, "bk"); self.bar(r, "Trim", a - 0.04, b + 0.04, 0.0, land + 0.05, z + 0.55, z + 0.67, "k"); self.bar(r, B0, a, b, land, run, 0.0, z * 0.62, "bk"); self.bar(r, "Trim", a - 0.04, b + 0.04, land, run + 0.04, z * 0.62, z * 0.62 + 0.12, "k");
            self.bar(r, B0, a - 0.05, b + 0.05, run + 0.04, run + 0.45, 0.0, 0.75, "bk"); self.bar(r, "Trim", a - 0.1, b + 0.1, run, run + 0.5, 0.75, 0.86, "k");
        }
    }
    /// a garden flat's own front door, up a stoop
    fn garden_flat(&mut self, r: &Run, a: f64, b: f64, ea: bool, eb: bool) {
        let c = (a + b) / 2.0;
        let (ha, hb, zf, zt, zp) = (c - 0.675, c + 0.675, 0.85, self.hb - 0.95, self.hb - 0.55);
        self.rust(r, a, ha - 0.3, 0.0, zp, ea, false); self.rust(r, hb + 0.3, b, 0.0, zp, false, eb); self.plinth(r, a, ha - 0.3, ea, false, 0.55); self.plinth(r, hb + 0.3, b, false, eb, 0.55);
        self.f(r, B0, ha - 0.3, hb + 0.3, 0.0, 0.0, zf); self.f(r, B0, ha - 0.3, hb + 0.3, 0.0, 3.35, FL + 0.75); self.f(r, B0, ha - 0.3, hb + 0.3, 0.0, zt, zp);
        for (x, y) in [(ha - 0.3, ha), (hb, hb + 0.3)] { self.bar(r, "Trim", x, y, 0.0, 0.18, zf, 3.3, "bk"); self.f(r, B0, x, y, 0.0, FL + 0.75, zt) }
        self.bar(r, "Trim", ha - 0.35, hb + 0.35, 0.0, 0.22, 3.3, 3.6, "k"); self.bar(r, "Trim", ha - 0.5, hb + 0.5, 0.0, 0.7, 3.6, 3.78, "k");
        let g = -0.5;
        self.q(r, "Trim", [ha, 0.0, zf], [ha, g, zf], [ha, g, 3.35], [ha, 0.0, 3.35]); self.q(r, "Trim", [hb, g, zf], [hb, 0.0, zf], [hb, 0.0, 3.35], [hb, g, 3.35]); self.q(r, "Trim", [ha, g, 3.35], [hb, g, 3.35], [hb, 0.0, 3.35], [ha, 0.0, 3.35]); self.q(r, "Trim", [ha, 0.0, zf], [hb, 0.0, zf], [hb, g, zf], [ha, g, zf]);
        self.f(r, "Accent", ha, hb, g + 0.02, zf, 2.95); self.bar(r, "Trim", ha, hb, g, g + 0.12, 2.95, 3.03, "k"); self.glass(r, "Lobby", ha, hb, g + 0.01, 3.03, 3.35);
        for x in [ha + 0.14, c + 0.06] { for (z, h) in [(zf + 0.15, 0.7), (zf + 1.0, 0.95)] { self.bar(r, "Accent", x, x + 0.47, g + 0.02, g + 0.07, z, z + h, "k") } }
        self.bar(r, "Glow", c - 0.03, c + 0.03, g + 0.07, g + 0.14, zf + 0.95, zf + 1.05, "k"); self.win(r, ha, hb, FL + 0.75, zt, 0.0, 0.42, 2..self.bf, B0, true, 2, self.m.l > 0); self.stoop(r, c, zf); self.lantern(r, hb + 0.42, 0.10, 2.1);
    }
    /// entrance bays in the middle of the south front: first and last
    fn mid(&self) -> (i32, i32) { let n = self.nx; (or(n % 2 == 0, n / 2 - 1, n / 2), n / 2) }
    /// what stands at the street in bay q of a front: R round corner, E main door, S shop, s shop with a door, D garden flat
    /// with a door, W window
    fn foot(&self, r: &Run, q: i32) -> char {
        if (r.r0 && q == 0) || (r.r1 && q == r.k - 1) { return 'R' }
        let mid = self.mid();
        match (self.gr, r.side) {
            (2, 'E') if q == r.k / 2 => 'E',
            (2, 'S' | 'E') => or(q % 2 == 1, 's', 'S'),
            (_, 'S') if q >= mid.0 && q <= mid.1 => 'E',
            (3, 'S') if q % 2 == 1 => 'D',
            (3, 'E') if q % 2 == 0 => 'D',
            _ => 'W',
        }
    }
    fn street(&mut self) {
        let (lx0, lx1, ly0, ly1) = (self.lx0, self.lx1, self.ly0, self.ly1);
        self.m.quad_uv("Pave", [lx0, ly0, 0.02], [lx1, ly0, 0.02], [lx1, ly1, 0.02], [lx0, ly1, 0.02], [[lx0, ly0], [lx1, ly0], [lx1, ly1], [lx0, ly1]], [0.0; 2]);
        for (a, b, c, d) in [(lx0, ly0, lx1, ly0 + 0.22), (lx1 - 0.22, ly0 + 0.22, lx1, ly1), (lx0, ly1 - 0.22, lx1 - 0.22, ly1), (lx0, ly0 + 0.22, lx0 + 0.22, ly1 - 0.22)] { self.m.bx("Plinth", a, b, 0.0, c, d, 0.05, "b") }
        let hb = self.hb;
        for r in self.runs(&self.all(), &|_, _| ' ', true) {
            let st = matches!(r.side, 'S' | 'E');
            let mut q = 0;
            if self.m.l == 2 {
                self.far_wall(&r, B0, or(r.r0, self.bm, 0.0), r.l - or(r.r1, self.bm, 0.0), 0.0, hb - 0.45); self.band(&r, "Trim", 0.0, 0.46, hb - 0.45, hb, "", None, None);
                for q in 0..r.k {
                    let (a, b, c) = (q as f64 * r.b, (q + 1) as f64 * r.b, self.foot(&r, q));
                    if matches!(c, 'S' | 's') { self.awning(&r, a + 0.5, b - 0.5, 2.72, self.front + 0.05, or((q / 2) % 2 == 0, "Accent", "Canvas"), 0.82, 0.02) }
                    if c == 'W' && st && self.gr == 1 { self.band(&r, "Green", 0.16, 0.72, 0.0, 0.88, "b", Some(a + 0.6), Some(b - 0.6)) }
                    if c == 'E' {
                        self.f(&r, "Lobby", a + 0.9, b - 0.9, 0.03, 0.0, 5.6);
                        if r.side == 'S' && q == self.mid().0 { let (c, w) = ((q + self.mid().1 + 1) as f64 * r.b / 2.0, 2.1f64.min(r.b * 0.7 + 0.4)); self.bar(&r, "Bronze", c - w, c + w, 0.0, or(self.gr != 3, self.front + 0.45, 2.3), 3.55, 3.85, "k") }
                    }
                }
                continue;
            }
            while q < r.k {
                let (a, b) = (q as f64 * r.b, (q + 1) as f64 * r.b);
                let (ea, eb, c) = (q == 0 && !r.r0, q == r.k - 1 && !r.r1, (a + b) / 2.0);
                match self.foot(&r, q) {
                    'R' => self.f(&r, B0, or(q == 0, self.bm, a), or(q == 0, b, r.l - self.bm), 0.0, 0.0, hb - 0.55),
                    'E' if r.side == 'S' => {
                        let mid = self.mid();
                        let e = self.entrance(&r, a, (mid.1 + 1) as f64 * r.b, 3.6);
                        let k = or(mid.0 == mid.1, 0.42, 0.75);
                        for u in [e[0] - k, e[1] + k] { let p = r.p(u, 0.62, 0.0); self.tub(p[0], p[1], 0.05, 0.40, true) }
                        q = mid.1;
                    }
                    'E' => { self.entrance(&r, a, b, 2.0); }
                    f @ ('S' | 's') => self.shop(&r, a, b, ea, eb, q, f == 's'),
                    'D' => self.garden_flat(&r, a, b, ea, eb),
                    _ => {
                        self.basewin(&r, a, b, ea, eb);
                        if st && self.gr == 1 { self.bar(&r, "Trim", c - 1.15, c + 1.15, 0.16, 0.72, 0.0, 0.45, "bk"); self.bar(&r, "Green", c - 1.08, c + 1.08, 0.20, 0.66, 0.45, 0.88, "bk") }
                    }
                }
                q += 1;
            }
            if self.m.l == 0 { self.band(&r, "Trim", 0.0, 0.24, hb - 0.55, hb - 0.28, "", None, None) }
            self.band(&r, "Trim", 0.0, 0.46, hb - or(self.m.l == 0, 0.28, 0.42), hb, "", None, None);
            if self.gr == 1 && r.side == 'E' { for q in (2..r.k).step_by(2) { let p = r.p(q as f64 * r.b, 0.62, 0.0); self.tub(p[0], p[1], 0.05, 0.38, false) } }
        }
        for (c, kind) in self.round.clone() { if !(self.sh == 2 && c.1 != 0) { self.street_corner(c, kind) } }
        if self.gr == 3 { self.front_gardens() }
    }
    /// the foot of a round corner
    fn street_corner(&mut self, c: Cell, kind: &str) {
        let (p, po) = self.arcof(c, kind, false);
        let (g, hb, z, st) = (0.40, self.hb, self.hb - 0.55, kind != "NW");
        if self.m.l == 2 {
            self.strip("FarBase", &p, 0.0, 0.0, 0.0, z + 0.1, "tb"); for i in &po { self.post(B0, p[*i], 0.62, 0.0, 0.17, 0.0, z, "bktlr") } self.strip("Trim", &p, 0.0, 0.46, hb - 0.45, hb, "");
            if self.gr == 2 && st { self.strip("Accent", &p, 0.0, or(self.tur, 0.68, 1.0), 2.45, 3.0, "b") } else if st { self.strip("Green", &p, 0.18, 0.6, 0.0, 0.85, "b") }
            return;
        }
        self.cglass(&p, -g, 0.0, z, or(self.gr == 2, "Lobby", "Glass"));
        for i in &po { self.post(B0, p[*i], 0.62, -g, 0.17, 0.0, z, "bk"); self.post("Plinth", p[*i], 0.74, -g, 0.27, 0.0, 0.6, "bk"); self.post("Trim", p[*i], 0.70, -g, 0.22, z - 0.5, z - 0.25, "k") }
        self.strip(B0, &p, -g, 0.0, hb - 1.0, z, "");
        if self.gr == 2 && st {
            self.strip("Accent", &p, -g, -0.04, 3.55, 4.25, ""); self.strip("Bronze", &p, -g, -0.22, 0.0, 0.62, "");
            let aw = or(self.tur, 0.68, 1.0);
            for i in 0..p.len() - 1 {
                let (x, y) = (p[i], p[i + 1]);
                self.m.quad("Accent", off(x, aw, 2.75), off(y, aw, 2.75), off(y, -0.03, 3.55), off(x, -0.03, 3.55)); self.m.quad("Trim", off(y, aw, 2.72), off(x, aw, 2.72), off(x, -0.03, 3.52), off(y, -0.03, 3.52)); self.m.quad("Accent", off(x, aw, 2.45), off(y, aw, 2.45), off(y, aw, 2.75), off(x, aw, 2.75));
            }
        } else { self.strip(B0, &p, -g, -0.02, 0.0, 0.95, ""); self.strip("Trim", &p, -g, 0.08, 0.95, 1.08, "") }
        for f in or(self.gr == 2 && st, 2, 1)..self.bf { self.strip("Bay", &p, -g, -0.16, f as f64 * FL - 0.42, f as f64 * FL + 0.58, "") }
        if self.m.l == 0 { for i in (1..p.len()).step_by(2) { self.post("Bronze", p[i], 0.10, -g, -g + 0.1, 0.0, z, "bk") } }
        self.strip("Trim", &p, 0.0, 0.24, hb - 0.55, hb - 0.28, ""); self.strip("Trim", &p, 0.0, 0.46, hb - 0.28, hb, "");
        if st && self.gr != 2 { let w = or(self.tur, 0.50, 0.62); self.strip("Trim", &p, 0.18, w, 0.0, 0.45, "i"); self.strip("Green", &p, 0.22, w - 0.04, 0.45, 0.85, "") }
    }
    /// low wall and railing along the lot line, open at the gates
    fn fence(&mut self, a: V2, b: V2, gates: &[V2], start: f64, p0: bool, p1: bool) {
        let l = (b[0] - a[0]).hypot(b[1] - a[1]);
        let r = Run::new(a, [(b[0] - a[0]) / l, (b[1] - a[1]) / l], l, 1, 0, 0, ' ');
        let mut g = gates.to_vec();
        g.sort_by(|a, b| a[0].total_cmp(&b[0]));
        g.push([l, l]);
        let mut u = start;
        for [g0, g1] in g {
            if g0 - u > 0.7 {
                self.bar(&r, B0, u, g0, -0.36, 0.0, 0.0, 0.50, ""); self.bar(&r, "Trim", u, g0, -0.42, 0.05, 0.50, 0.62, "");
                self.rail(&[r.n(u + 0.1, -0.14, 0.0, 1.0), r.n(g0 - 0.1, -0.14, 0.0, 1.0)], 0.62, 0.72, 0.24);
                for (x, ok) in [(u + 0.22, p0 || u > start), (g0 - 0.22, p1 || g0 < l)] { if ok { self.bar(&r, B0, x - 0.24, x + 0.24, -0.46, 0.08, 0.0, 1.35, "b"); self.bar(&r, "Trim", x - 0.30, x + 0.30, -0.52, 0.14, 1.35, 1.50, "") } }
                self.bar(&r, "Green", u + 0.5, g0 - 0.5, -0.95, -0.46, 0.02, 0.95, "b");
            }
            u = g1;
        }
    }
    fn front_gardens(&mut self) {
        let near = self.m.l < 2;
        let (lx0, lx1, ly0, ly1, bx, by) = (self.lx0, self.lx1, self.ly0, self.ly1, self.bx, self.by);
        let en = self.mid();
        let door = |i: i32| i >= en.0 && i <= en.1;
        let mut gs: Vec<V2> = (0..self.nx - 1).filter(|i| !door(*i) && i % 2 == 1).map(|i| { let u = self.gx(i) + bx / 2.0 - lx0; [u - 0.85, u + 0.85] }).collect();
        gs.push([self.gx(en.0) - lx0 + 0.6, self.gx(en.1 + 1) - lx0 - 0.6]);
        let ge: Vec<V2> = (1..self.ny).filter(|j| j % 2 == 0).map(|j| { let u = self.gy(j) + by / 2.0 - ly0; [u - 0.85, u + 0.85] }).collect();
        if near { self.fence([lx0, ly0 + 0.04], [lx1 - 0.04, ly0 + 0.04], &gs, 0.0, true, false); self.fence([lx1 - 0.04, ly0 + 0.04], [lx1 - 0.04, ly1], &ge, 0.44, false, true) }
        if !near {
            // a low wall and the hedge behind it
            for (m, e0, e1, h) in [("Trim", 0.0, 0.42, 0.62), ("Green", 0.42, 0.95, 0.95)] {
                let (a, b) = (rect(lx0, ly0 + e0, lx1 - e0, ly0 + e1), rect(lx1 - e1, ly0 + e1, lx1 - e0, ly1));
                for p in [a, b] { self.m.prism(m, &p, 0.0, h, Some(m), None) }
            }
        }
        // the corner pier with its pyramid
        self.m.bx(B0, lx1 - 0.58, ly0 - 0.02, 0.0, lx1 + 0.02, ly0 + 0.58, 1.45, "b"); self.m.bx("Trim", lx1 - 0.65, ly0 - 0.09, 1.45, lx1 + 0.09, ly0 + 0.65, 1.62, "");
        let c = rect(lx1 - 0.58, ly0 - 0.02, lx1 + 0.02, ly0 + 0.58);
        if near { for q in 0..4 { self.m.poly("Trim", &[at(c[q], 1.625), at(c[(q + 1) % 4], 1.625), [lx1 - 0.28, ly0 + 0.28, 1.95]]) } }
        for i in (0..self.nx - 1).step_by(2) { if !door(i) { let x = self.gx(i) + bx / 2.0; self.m.bx("Green", x - 1.2, ly0 + 1.05, 0.02, x + 1.2, self.y0 - 0.35, 0.28, "b"); self.tree(x, ly0 + 1.65, 0.2, 0.85, 1.5) } }
        for j in (1..self.ny).step_by(2) { let y = self.gy(j) + by / 2.0; self.m.bx("Green", self.x1 + 0.35, y - 1.2, 0.02, lx1 - 1.05, y + 1.2, 0.28, "b"); self.tree(lx1 - 1.65, y, 0.2, 0.85, 1.5) }
        self.tree(lx1 - 1.5, ly0 + 1.5, 0.02, 1.0, 1.7);
    }

    // ------------------------------------------------------------------ what the game is told
    fn tell(&mut self) {
        let t = self.tray;
        let floors: i32 = self.h.iter().flatten().sum();
        let cut: f64 = if self.tur { 0.0 } else { self.round.iter().map(|(c, _)| (1.0 - PI / 4.0) * self.bm * self.bm * self.hh(*c) as f64).sum() };
        self.info.area = floors as f64 * self.bx * self.by - cut;
        let side = or(self.chim.is_empty(), 0.45, 0.92);
        self.info.trays.insert(0, Tray { x0: self.gx(t[0]) + side, y0: self.gy(t[1]) + 0.45, x1: self.gx(t[2]) - side, y1: self.gy(t[3]) - 0.45, z: t[4] as f64 * FL + 0.01 });
        // the biggest free roof is the main one
        self.info.trays.sort_by(|a, b| b.area().total_cmp(&a.area()));
        self.info.pave = 0.05;
        for r in self.runs(&self.all(), &|_, _| ' ', true) {
            for q in 0..r.k {
                let mid = self.mid();
                let (c, k) = ((q as f64 + 0.5) * r.b, self.foot(&r, q));
                let mut door = |u: f64, w: f64, main: bool| { let p = r.p(u, w, 0.0); let i = or(main, 0, self.info.doors.len()); self.info.doors.insert(i, [p[0], p[1]]) };
                match k {
                    'E' if r.side == 'S' => if q == mid.0 { door((mid.0 + mid.1 + 1) as f64 * r.b / 2.0, -1.0, true) },
                    'E' => door(c, -1.0, true),
                    's' => door(c, -0.45, false),
                    'D' => door(c, -0.5, false),
                    _ => {}
                }
                if matches!(k, 'S' | 's') { let p = r.p(c, 0.05, 3.55 + 0.37); self.info.boards.push(Board { x: p[0], y: p[1], z: p[2], face: r.o[1].atan2(r.o[0]), w: r.b - 0.95 - 0.5, h: 0.42 }) }
            }
        }
    }
}
/// materials and measures of a curved glazed bay
struct Stack { sill: &'static str, post: &'static str, pw: f64, gi: f64, pair: &'static str, plain: bool }
