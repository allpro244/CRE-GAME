//! MORE PARTS OF ORDINARY NEW YORK BUILDINGS, made of the ones in kit.rs: openings several floors tall under one arch, rows of
//! arched windows, bays that stand out of a wall and take the corner with them, setbacks, columns, gables, battlements, steep
//! roofs with dormers, long iron balconies and tall doorways. Each knows its three levels of detail.
use super::*;

pub fn grow(r: [f64; 4], d: f64) -> [f64; 4] { [r[0] - d, r[1] - d, r[2] + d, r[3] + d] }

// ------------------------------------------------------------------------------------------------------------ plans
/// What a wall of an outline with bays is: the wall between them, a bay that stands out, or the short wall where one begins.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Bit { Plain, Bay, Turn }
/// The outline of a block whose walls stand on `r` and whose bays stand `out` metres in front of them. `marks` says where along
/// a wall its bays are; one at the end of two streets takes the corner with it. From afar they lie in the wall.
pub fn bayed(r: [f64; 4], out: f64, marks: impl Fn(&Side) -> Vec<V2>) -> (Vec<V2>, Vec<Bit>) {
    let ss = sides(&block(r, 0.0));
    let all: Vec<Vec<V2>> = ss.iter().map(&marks).collect();
    let (mut p, mut kind) = (vec![], vec![]);
    let mut put = |q: V2, b: Bit| if out > 0.01 || b != Bit::Turn { p.push(q); kind.push(b) };
    for (i, s) in ss.iter().enumerate() {
        let (was, last) = (&ss[(i + 3) % 4], all[(i + 3) % 4].last().copied());
        let before = last.is_some_and(|m| m[1] > was.l - 0.01);
        let first = all[i].first().is_some_and(|m| m[0] < 0.01);
        match (before, first) {
            (true, true) => put(s.p(-out, out), Bit::Bay),
            (false, true) => { put(s.p(0.0, 0.0), Bit::Turn); put(s.p(0.0, out), Bit::Bay) }
            (true, false) => { put(was.p(was.l, out), Bit::Turn); put(s.p(0.0, 0.0), Bit::Plain) }
            _ => put(s.p(0.0, 0.0), Bit::Plain),
        }
        for (j, m) in all[i].iter().enumerate() {
            if j > 0 || !first { put(s.p(m[0], 0.0), Bit::Turn); put(s.p(m[0], out), Bit::Bay) }
            if m[1] < s.l - 0.01 { put(s.p(m[1], out), Bit::Turn); put(s.p(m[1], 0.0), Bit::Plain) }
        }
    }
    (p, kind)
}
/// The floors of a building that steps back: `[from, to, how far inside the lot]` for each tier, the first one the block itself.
/// `low`: the share of the floors in the block; `each`: floors to a step; `set`: how far a step stands back; `least`: how narrow
/// the last may be.
pub fn setbacks(n: i32, slim: f64, low: f64, each: i32, set: f64, least: f64) -> Vec<(i32, i32, f64)> {
    let most = ((slim - least) / (2.0 * set)).floor().max(0.0) as i32;
    let over = n - (n as f64 * low).round() as i32;
    let k = (over as f64 / each as f64).round().clamp(0.0, most.min(6) as f64) as i32;
    if k == 0 { return vec![(0, n, 0.0)] }
    // (what is left over goes to the last one: the tower on top)
    let one = (over / k).min(each).max(1);
    let main = n - if over / k > each { over } else { one * k };
    let mut v = vec![(0, main, 0.0)];
    for i in 1..=k { let f = main + one * (i - 1); v.push((f, if i == k { n } else { f + one }, set * i as f64)) }
    v
}

// ------------------------------------------------------------------------------------------------------------ openings
/// A wall with openings several floors tall: what the wall and the panels between the floors are made of, how far behind the
/// wall the windows stand, and from where up they are drawn (what is under that is a shop's or a door's).
#[derive(Clone, Copy)]
pub struct Tall<'a> { pub mat: &'a str, pub back: &'a str, pub u: V2, pub z: V2, pub w: f64, pub deep: f64, pub low: f64, pub win: &'a Win<'a> }

impl Kit<'_> {
    /// The end of one window's recess, `deep` behind the wall: at its left end or its right one.
    pub fn cheek(&mut self, s: &Side, mat: &str, u: f64, deep: f64, z: V2, left: bool) {
        let q = [s.at(u, 0.0, z[0]), s.at(u, -deep, z[0]), s.at(u, -deep, z[1]), s.at(u, 0.0, z[1])];
        if left { self.m.poly(mat, &q) } else { self.m.poly(mat, &[q[1], q[0], q[3], q[2]]) }
    }
    /// All the glass of one wall as a single sheet, a room to each floor and each `pitch` metres: for far levels, with bands in front.
    pub fn glazing(&mut self, s: &Side, glass: &str, u: V2, z: V2, w: f64, pitch: f64) { self.sheet(s, glass, u, z, w, pitch, u[0]) }
    /// `steps`, for a course of stone with a wall on it: no gap from afar. A thin one is left out there, and the wall above starts where it would have.
    pub fn ledge(&mut self, ss: &[Side], mat: &str, z: f64, w: f64, prof: &[V2]) -> f64 {
        let (high, most) = (prof.iter().map(|p| p[0]).sum::<f64>(), prof.iter().fold(0.0f64, |a, p| a.max(p[1])));
        if self.m.l < 2 { return self.steps(ss, mat, z, w, prof) }
        if high < 0.25 && most < 0.3 { return z }
        // (its broad upper part, closed on top, and the wall under it)
        let low = prof.iter().take_while(|p| p[1] < most * 0.55).map(|p| p[0]).sum::<f64>();
        for s in ss {
            self.quad(s, mat, s.span(w + most), [z + low, z + high], w + most);
            if most > 0.10 { self.strip(s, mat, None, w - 0.05, w + most, z + high, true) }
            if low > 0.04 { self.quad(s, mat, s.span(w), [z, z + low], w) }
        }
        z + high
    }
    /// `grid`, with the two ends of its glass shut from afar, so that nobody looks past them.
    pub fn windows(&mut self, s: &Side, g: &Grid) {
        // (from far above the ledge under a window hides the foot of its glass: it is a little wall more)
        let win = Win { deep: if self.m.l == 2 { g.win.deep.min(0.10) } else { g.win.deep }, ..*g.win };
        let up = g.win.deep * self.m.pick(0.0, 0.6, 0.7);
        let rows: Vec<V2> = g.rows.iter().map(|r| [r[0] + up.min((r[1] - r[0]) * 0.3), r[1]]).collect();
        // (`WallF`: brick with the lines of its sills and frames, as one colour: `mason tones`)
        let g = &Grid { rows: &rows, mat: if self.m.l == 2 && g.mat == "Wall" { "WallF" } else { g.mat }, win: &win, ..*g };
        self.grid(s, g);
        if self.m.near() || g.win.deep < 0.05 { return }
        if let (Some(a), Some(b), Some(r), Some(t)) = (g.cols.first(), g.cols.last(), g.rows.first(), g.rows.last()) { self.cheeks(s, g.mat, [a[0], b[1]], [g.w - g.win.deep, g.w], [r[0], t[1]]) }
    }
    /// the next window's own room behind its glass
    pub fn next(&mut self) { self.id += 1 }
    /// The sides of an opening between `w[0]` (behind) and `w[1]`.
    pub fn cheeks(&mut self, s: &Side, mat: &str, u: V2, w: V2, z: V2) {
        self.m.quad(mat, s.at(u[0], w[1], z[0]), s.at(u[0], w[0], z[0]), s.at(u[0], w[0], z[1]), s.at(u[0], w[1], z[1]));
        self.m.quad(mat, s.at(u[1], w[0], z[0]), s.at(u[1], w[1], z[0]), s.at(u[1], w[1], z[1]), s.at(u[1], w[0], z[1]));
    }
    /// how many straight pieces an arch of this width has
    fn pieces(&self, h: &Hole) -> usize { if !self.m.near() { if h.w() < 1.2 { 2 } else { 4 } } else if h.w() < 1.2 { 6 } else if h.w() < 2.6 { 8 } else { 12 } }
    /// `panel_with`, for arches of few pieces.
    fn arch_wall(&mut self, s: &Side, mat: &str, apron: &str, u: V2, z: V2, w: f64, holes: &[Hole]) {
        let square: Vec<Hole> = holes.iter().map(|h| Hole { arch: 0.0, ..*h }).collect();
        self.panel_with(s, mat, apron, u, z, w, &square);
        for h in holes.iter().filter(|h| h.arch > 0.0) {
            let c = h.curve(self.pieces(h), 0.0);
            let half = c.len() / 2;
            for (u, p) in [(h.u[0], &c[..=half]), (h.u[1], &c[half..])] {
                let mut q = vec![s.at(u, w, h.z[1])];
                q.extend(p.iter().map(|p| s.at(p[0], w, p[1])));
                self.m.poly(mat, &q);
            }
        }
    }
    /// the underside of an arch, from the wall's face `w` to `back`
    fn soffit(&mut self, s: &Side, mat: &str, h: &Hole, w: f64, back: f64) {
        for p in h.curve(self.pieces(h), 0.0).windows(2) { self.m.quad(mat, s.at(p[1][0], w, p[1][1]), s.at(p[0][0], w, p[0][1]), s.at(p[0][0], back, p[0][1]), s.at(p[1][0], back, p[1][1])) }
    }
    /// what is over an arch: its ring of stone, with a keystone in a wide one
    fn round(&mut self, s: &Side, h: &Hole, w: f64, k: &Win) {
        let Over::Ring(mat, t) = k.over else { return self.over(s, h, w, k) };
        if h.arch <= 0.0 { return }
        let n = self.pieces(h);
        let (i, o) = (h.curve(n, 0.0), h.curve(n, t));
        for j in 0..n { self.m.quad(mat, s.at(i[j][0], w + 0.03, i[j][1]), s.at(i[j + 1][0], w + 0.03, i[j + 1][1]), s.at(o[j + 1][0], w + 0.03, o[j + 1][1]), s.at(o[j][0], w + 0.03, o[j][1])) }
        if self.m.near() && h.w() > 1.9 { let c = h.mid(); self.bx(s, mat, [c - 0.14, c + 0.14], [w, w + 0.10], [h.z[1] - 0.05, h.z[1] + t + 0.08], "kb") }
    }
    /// A window under an arch, close up: the window behind it is square, and the arch hides its corners.
    fn arch_win(&mut self, s: &Side, h: &Hole, w: f64, wall: &str, k: &Win) {
        self.id += 1;
        let (back, end) = (w - k.deep, w - k.deep - 0.05);
        let jamb = if k.jamb.is_empty() { wall } else { k.jamb };
        self.cheeks(s, jamb, h.u, [end, w], [h.z[0], h.z[1] - h.arch.min(h.w() / 2.0)]);
        self.soffit(s, jamb, h, w, end);
        self.strip(s, if k.sill.is_empty() { jamb } else { k.sill }, Some(h.u), end, w, h.z[0], true);
        self.lights(s, &Hole { arch: 0.0, ..*h }, back, k);
        // the frame along the arch
        if self.lean == 0 { let n = self.pieces(h); let (o, i) = (h.curve(n, 0.01), h.curve(n, -k.bar)); for j in 0..n { self.m.quad(k.frame, s.at(i[j][0], back + 0.01, i[j][1]), s.at(i[j + 1][0], back + 0.01, i[j + 1][1]), s.at(o[j + 1][0], back + 0.01, o[j + 1][1]), s.at(o[j][0], back + 0.01, o[j][1])) } }
        if !k.sill.is_empty() { self.bx(s, k.sill, [h.u[0] - 0.08, h.u[1] + 0.08], [w, w + 0.07], [h.z[0] - 0.13, h.z[0]], if h.z[0] > 9.0 { "bk" } else { "k" }) }
        self.round(s, h, w, k);
    }
    /// Openings through several floors. `rows`: the windows of the floors, from the lowest up; the last goes on to the head.
    pub fn tall(&mut self, s: &Side, g: &Tall, holes: &[Hole], rows: &[V2]) {
        if holes.is_empty() || rows.is_empty() { self.quad(s, g.mat, g.u, g.z, g.w); return }
        let own = |h: &Hole| -> Vec<V2> { let n = rows.len(); (0..n).map(|i| [rows[i][0].max(h.z[0]), if i + 1 == n { h.z[1] } else { rows[i][1] }]).filter(|r| r[1] - r[0] > 0.4).collect() };
        let back = g.w - g.deep;
        if self.m.l == 2 {
            let (cols, mut r): (Vec<V2>, Vec<V2>) = (holes.iter().map(|h| h.u).collect(), own(&holes[0]));
            if let Some(q) = r.last_mut() { q[1] -= holes[0].arch * 0.40 }
            self.windows(s, &Grid { mat: g.mat, u: g.u, z: g.z, w: g.w, cols: &cols, rows: &r, apron: g.back, win: &Win { deep: g.deep.min(0.45), sill: "", jamb: "", ..*g.win } });
            return;
        }
        self.arch_wall(s, g.mat, g.mat, g.u, g.z, g.w, holes);
        let near = self.m.near();
        for h in holes {
            let (low, spring) = (h.z[0].max(g.low), h.z[1] - h.arch.min(h.w() / 2.0));
            self.cheeks(s, g.mat, h.u, [back, g.w], [low, spring]);
            if near && h.arch > 0.0 { self.soffit(s, g.mat, h, g.w, back) } else { self.strip(s, g.mat, Some(h.u), back, g.w, h.z[1], false) }
            if h.z[0] > 0.01 { self.strip(s, if g.win.sill.is_empty() { g.mat } else { g.win.sill }, Some(h.u), back, g.w, h.z[0], true) }
            // (behind an arch the back of the recess is square: the arch hides its corners)
            let r: Vec<Hole> = own(h).into_iter().filter(|r| r[0] > g.low - 0.01).map(|r| hole(h.u, r[0], r[1])).collect();
            if near {
                self.panel(s, g.back, h.u, [low, h.z[1]], back, &r);
                for q in &r { self.id += 1; self.lights(s, q, back, g.win) }
            } else {
                self.quad(s, g.back, h.u, [low, h.z[1]], back);
                for q in &r { self.id += 1; self.pane(s, g.win.glass, [h.u[0] + 0.05, h.u[1] - 0.05], q.z, back + 0.03, 0.0) }
            }
            self.round(s, h, g.w, g.win);
        }
    }
    /// A grid of windows under arches, each `arch` of its width high (0.5: round, 0.15: flat).
    pub fn arches(&mut self, s: &Side, g: &Grid, arch: f64) {
        if self.m.l == 2 || g.cols.is_empty() || g.rows.is_empty() || arch <= 0.0 {
            let rows: Vec<V2> = g.rows.iter().map(|r| [r[0], r[1] - if self.m.l == 2 && !g.cols.is_empty() { (g.cols[0][1] - g.cols[0][0]) * arch * 0.36 } else { 0.0 }]).collect();
            self.windows(s, &Grid { rows: &rows, ..*g });
            return;
        }
        let holes: Vec<Hole> = g.cols.iter().flat_map(|c| g.rows.iter().map(move |r| Hole { u: *c, z: *r, arch: (c[1] - c[0]) * arch })).collect();
        self.arch_wall(s, g.mat, if g.apron.is_empty() { g.mat } else { g.apron }, g.u, g.z, g.w, &holes);
        for h in &holes { if self.m.near() { self.arch_win(s, h, g.w, g.mat, g.win) } else { self.win(s, h, g.w, g.mat, g.win) } }
    }
    /// A tall doorway set in glass or in an arch: a metal frame that stands `out` from the glass at `w`, double doors, and a
    /// flat hood over them up to `z`.
    pub fn doorway(&mut self, s: &Side, c: f64, half: f64, w: f64, z: f64, out: f64, frame: &str) {
        self.bx(s, frame, [c - half, c + half], [w, w + out], [0.0, z - 0.25], "kb");
        self.bx(s, frame, [c - half - 0.18, c + half + 0.18], [w, w + out + 0.22], [z - 0.25, z], "k");
        self.door(s, [c - half + 0.28, c + half - 0.28], 0.0, (z - 0.55).min(2.9), w + out + 0.02, frame, "Lobby", 2);
        if self.m.near() && z > 3.5 { self.pane(s, "Lobby", [c - half + 0.32, c + half - 0.32], [3.02, z - 0.4], w + out + 0.012, 0.0) }
    }

    // -------------------------------------------------------------------------------------------------- what stands up
    /// A round column on a square foot under a square head.
    pub fn post(&mut self, mat: &str, p: V2, r: f64, z: V2) {
        if self.m.l == 2 { if r * 1.7 >= THIN[2] { self.m.bx(mat, p[0] - r * 0.85, p[1] - r * 0.85, z[0], p[0] + r * 0.85, p[1] + r * 0.85, z[1], "tb") } return }
        let (n, w) = (self.m.pick(if self.lean > 0 { 6 } else { 8 }, 4, 4), r * 1.25);
        if self.m.l == 1 { self.m.prism(mat, &ngon(p[0], p[1], r * 1.1, n, 0.5), z[0], z[1], None, None); return }
        let (lo, hi) = (z[0] + r * 1.1, z[1] - r * 1.5);
        self.m.bx(mat, p[0] - w, p[1] - w, z[0], p[0] + w, p[1] + w, lo, "b");
        self.m.loft(mat, &ngon(p[0], p[1], r, n, 0.5), &ngon(p[0], p[1], r * 0.88, n, 0.5), lo, hi);
        self.m.loft(mat, &ngon(p[0], p[1], r * 0.88, n, 0.5), &ngon(p[0], p[1], r * 1.2, n, 0.5), hi, hi + r * 0.8);
        self.m.bx(mat, p[0] - w, p[1] - w, hi + r * 0.8, p[0] + w, p[1] + w, z[1], "");
    }
    /// The stone along the top of an upright wall that follows `path` (along it, up): from `w[0]` to `w[1]`, `t` thick.
    pub fn coping(&mut self, s: &Side, mat: &str, path: &[V2], w: V2, t: f64) {
        for p in path.windows(2) {
            let (du, dz) = (p[1][0] - p[0][0], p[1][1] - p[0][1]);
            let l = du.hypot(dz);
            if l < 0.02 { continue }
            let n = [-dz / l * t, du / l * t];
            let [a, b, c, d] = [p[0], p[1], [p[1][0] + n[0], p[1][1] + n[1]], [p[0][0] + n[0], p[0][1] + n[1]]];
            let q = |v: V2, w: f64| s.at(v[0], w, v[1]);
            self.m.quad(mat, q(d, w[1]), q(c, w[1]), q(c, w[0]), q(d, w[0]));
            self.m.quad(mat, q(a, w[1]), q(b, w[1]), q(c, w[1]), q(d, w[1]));
            if self.m.mid() { self.m.quad(mat, q(b, w[0]), q(a, w[0]), q(d, w[0]), q(c, w[0])) }
            if self.m.near() { self.m.quad(mat, q(b, w[1]), q(a, w[1]), q(a, w[0]), q(b, w[0])) }
            for (x, y, on) in [(a, d, false), (b, c, true)] { if self.m.mid() { let f = [q(x, w[1]), q(x, w[0]), q(y, w[0]), q(y, w[1])]; if on { self.m.poly(mat, &f) } else { self.m.poly(mat, &[f[3], f[2], f[1], f[0]]) } } }
        }
    }
    /// An upright slab on a wall between `w[0]` and `w[1]` whose top follows `path` from its left end to its right, with a coping.
    pub fn gable(&mut self, s: &Side, mat: &str, cap: &str, z: f64, path: &[V2], w: V2) {
        let (a, b) = (path[0][0], path[path.len() - 1][0]);
        let mut p: Vec<V2> = vec![[a, z], [b, z]];
        p.extend(path.iter().rev());
        p.dedup_by(|a, b| (a[0] - b[0]).abs() < 1e-4 && (a[1] - b[1]).abs() < 1e-4);
        if (p[0][0] - p[p.len() - 1][0]).abs() < 1e-4 && (p[0][1] - p[p.len() - 1][1]).abs() < 1e-4 { p.pop(); }
        // (cut into upright strips: a stepped top bulges nowhere)
        for q in path.windows(2) {
            if q[1][0] - q[0][0] < 1e-4 { continue }
            for (o, front) in [(w[1], true), (w[0], false)] {
                let f = [s.at(q[0][0], o, z), s.at(q[1][0], o, z), s.at(q[1][0], o, q[1][1]), s.at(q[0][0], o, q[0][1])];
                let mut f: Vec<V3> = f.into_iter().collect();
                f.dedup_by(|a, b| dot(sub(*a, *b), sub(*a, *b)) < 1e-6);
                if f.len() > 3 && dot(sub(f[0], f[f.len() - 1]), sub(f[0], f[f.len() - 1])) < 1e-6 { f.pop(); }
                if f.len() < 3 { continue }
                if !front { f.reverse() }
                self.m.poly(mat, &f);
            }
        }
        for (u, y, left) in [(a, path[0][1], true), (b, path[path.len() - 1][1], false)] {
            if y - z < 0.02 { continue }
            let f = [s.at(u, w[1], z), s.at(u, w[0], z), s.at(u, w[0], y), s.at(u, w[1], y)];
            if left { self.m.poly(mat, &[f[1], f[0], f[3], f[2]]) } else { self.m.poly(mat, &f) }
        }
        // (the upright faces of a step)
        for q in path.windows(2) { if q[1][0] - q[0][0] < 1e-4 && (q[1][1] - q[0][1]).abs() > 0.02 {
            let (y0, y1, up) = (q[0][1].min(q[1][1]), q[0][1].max(q[1][1]), q[1][1] > q[0][1]);
            let f = [s.at(q[0][0], w[1], y0), s.at(q[0][0], w[0], y0), s.at(q[0][0], w[0], y1), s.at(q[0][0], w[1], y1)];
            if up { self.m.poly(mat, &[f[1], f[0], f[3], f[2]]) } else { self.m.poly(mat, &f) }
        } }
        let t = self.m.pick(0.16, 0.18, 0.24);
        let e = self.m.pick(0.08, 0.06, 0.0);
        self.coping(s, cap, path, [w[0] - e, w[1] + e], t);
    }
    /// The teeth of a battlement along a wall, `wide` metres each with as much air between, `h` high on a parapet at `z`.
    pub fn battlement(&mut self, s: &Side, mat: &str, cap: &str, z: f64, h: f64, wide: f64, thick: f64) {
        let n = ((s.l / wide - 1.0) / 2.0).round().max(1.0);
        let one = s.l / (2.0 * n + 1.0);
        if self.m.l == 2 { self.bx(s, mat, [0.0, s.l], [-thick, 0.0], [z, z + h * 0.5], "b"); return }
        for i in 0..=n as usize {
            // (the tooth at a corner belongs to both walls)
            let u = [one * 2.0 * i as f64, one * (2 * i + 1) as f64];
            let u = [if i == 0 && s.e[0] > 0.5 { thick } else { u[0] }, u[1]];
            self.bx(s, mat, u, [-thick, 0.0], [z, z + h], "bt");
            let e = self.m.pick(0.06, 0.0, 0.0);
            self.bx(s, cap, [u[0] - e, u[1] + e], [-thick - e, e], [z + h, z + h + 0.14], if self.m.near() { "" } else { "b" });
        }
    }
    /// A brick chimney with a cap.
    pub fn chimney(&mut self, mat: &str, cap: &str, p: V2, half: V2, z: V2) {
        self.m.bx(mat, p[0] - half[0], p[1] - half[1], z[0], p[0] + half[0], p[1] + half[1], z[1] - 0.25, "tb");
        let e = 0.10;
        self.m.bx(cap, p[0] - half[0] - e, p[1] - half[1] - e, z[1] - 0.25, p[0] + half[0] + e, p[1] + half[1] + e, z[1], "");
        if self.m.near() { let n = (half[0].max(half[1]) * 2.0 / 0.55).round().max(1.0) as usize; for i in 0..n { let t = (i as f64 + 0.5) / n as f64 * 2.0 - 1.0; let (x, y) = if half[0] > half[1] { (p[0] + t * half[0], p[1]) } else { (p[0], p[1] + t * half[1]) }; self.m.prism(mat, &ngon(x, y, 0.15, 6, 0.0), z[1], z[1] + 0.42, Some("Iron"), None) } }
    }

    // -------------------------------------------------------------------------------------------------- steep roofs
    /// A steep roof on the walls `r`: from `over` metres outside them at `z` to `run` metres inside them, `high` up, with ribs of
    /// `rib` about `gap` apart ("": none). Returns the plan of its flat top.
    #[allow(clippy::too_many_arguments)]
    pub fn hip(&mut self, r: [f64; 4], z: f64, over: f64, run: f64, high: f64, mat: &str, rib: &str, gap: f64) -> [f64; 4] {
        let half = (r[2] - r[0]).min(r[3] - r[1]) / 2.0;
        let run = run.min(half - 0.02);
        let (o, i) = (block(grow(r, over), 0.0), block(grow(r, -run), 0.0));
        self.m.loft(mat, &o, &i, z, z + high);
        if self.m.near() && !rib.is_empty() { for s in sides(&o) {
            let n = (s.l / gap).round() as usize;
            let (run, up) = (run + over, norm([-s.o[0] * (run + over), -s.o[1] * (run + over), high]));
            let ax = [s.d[0], s.d[1], 0.0];
            for j in 1..n {
                let u = s.l * j as f64 / n as f64;
                let len = (run * run + high * high).sqrt() * (u.min(s.l - u) / run).min(1.0);
                self.m.obox(rib, s.at(u, 0.0, z), ax, cross(up, ax), up, 0.07, 0.10, len, "tbk")
            }
        } }
        grow(r, -run)
    }
    /// A dormer on a slope that starts at the line of a wall at `z` and rises `slope` a metre: `c` along it, its front `from`
    /// metres in, `half` wide and `h` high to its eaves, under a small gable.
    #[allow(clippy::too_many_arguments)]
    pub fn dormer(&mut self, s: &Side, c: f64, z: f64, slope: f64, from: f64, half: f64, h: f64, face: &str, roof: &str) {
        let (z0, z1) = (z + from * slope, z + from * slope + h);
        let back = |y: f64| -(y - z) / slope;
        let v = |u: f64, w: f64, z: f64| s.at(u, w, z);
        let (a, b, tip) = (c - half, c + half, z1 + half * 0.75);
        self.m.poly(face, &[v(a, -from, z0), v(b, -from, z0), v(b, -from, z1), v(c, -from, tip), v(a, -from, z1)]);
        self.m.poly(face, &[v(a, back(z1), z1), v(a, -from, z0), v(a, -from, z1)]);
        self.m.poly(face, &[v(b, -from, z0), v(b, back(z1), z1), v(b, -from, z1)]);
        let (o, w, low) = (0.14, 0.16 - from, z1 - 0.14 * 0.75);
        self.m.quad(roof, v(a - o, w, low), v(c, w, tip + 0.06), v(c, back(tip), tip + 0.06), v(a - o, back(low), low));
        self.m.quad(roof, v(c, w, tip + 0.06), v(b + o, w, low), v(b + o, back(low), low), v(c, back(tip), tip + 0.06));
        if !self.m.mid() { self.pane(s, "Glass", [a + 0.22, b - 0.22], [z0 + 0.25, z1], 0.03 - from, 0.0); return }
        let win = Win { deep: 0.10, bar: 0.06, ..WIN };
        self.win(s, &hole([a + 0.22, b - 0.22], z0 + 0.25, z1 + 0.02), 0.12 - from, face, &win);
        if self.m.near() { for u in [[a, a + 0.22], [b - 0.22, b]] { self.bx(s, face, u, [-from, 0.12 - from], [z0, z1], "kb") } self.bx(s, face, [a, b], [-from, 0.12 - from], [z0, z0 + 0.25], "kb"); self.bx(s, face, [a, b], [-from, 0.12 - from], [z1 + 0.02, z1 + 0.16], "k") }
    }
    /// A long balcony of cast iron along a wall: a slab on brackets, a rail with pickets and a ring in every panel.
    pub fn ironwork(&mut self, s: &Side, u: V2, z: f64, out: f64, slab: &str, iron: &str) {
        let h = 0.92;
        if u[1] - u[0] < 0.6 { return }
        if self.m.l == 2 { self.quad(s, slab, u, [z - 0.14, z + 0.10], out * 0.6); return }
        self.bx(s, slab, u, [0.0, out], [z - 0.14, z], "k");
        // (flat bars, seen from both sides)
        let bar = |k: &mut Self, u: V2, z: V2| for (a, b) in [(u[0], u[1]), (u[1], u[0])] { k.m.quad(iron, s.at(a, out - 0.03, z[0]), s.at(b, out - 0.03, z[0]), s.at(b, out - 0.03, z[1]), s.at(a, out - 0.03, z[1])) };
        if self.m.l == 1 { return bar(self, u, [z + 0.30, z + h * 0.75]) }
        // the rails, posts on scrolled brackets, and a pattern of iron between them
        self.bx(s, iron, u, [out - 0.07, out], [z + h - 0.06, z + h], "");
        for x in u { self.beam(s.at(x, 0.0, z + h - 0.03), s.at(x, out, z + h - 0.03), 0.05, iron) }
        bar(self, u, [z + 0.07, z + 0.12]);
        let n = ((u[1] - u[0]) / [1.40, 1.7, 2.4][self.lean as usize]).round().max(1.0) as usize;
        let one = (u[1] - u[0]) / n as f64;
        for i in 0..=n {
            let x = (u[0] + one * i as f64).clamp(u[0] + 0.03, u[1] - 0.03);
            self.bx(s, iron, [x - 0.035, x + 0.035], [out - 0.05, out + 0.01], [z, z + h + 0.05], "b");
            self.bx(s, iron, [x - 0.05, x + 0.05], [0.0, out * 0.62], [z - 0.40, z - 0.14], "kt");
            if i == n { break }
            for v in [x + one * 0.30, x + one * 0.70] { bar(self, [v - 0.02, v + 0.02], [z + 0.12, z + h - 0.06]) }
            // (seen from the street alone)
            let was = std::mem::replace(&mut self.m.fine, true);
            let (c, r, y) = (x + one / 2.0, one * 0.19, z + 0.48);
            let q = |t: usize, r: f64| { let a = std::f64::consts::TAU * t as f64 / 8.0; s.at(c + a.cos() * r, out - 0.02, y + a.sin() * r) };
            for t in 0..8 { self.m.quad(iron, q(t, r - 0.045), q(t, r), q(t + 1, r), q(t + 1, r - 0.045)) }
            for v in [x + one * 0.10, x + one * 0.20, x + one * 0.80, x + one * 0.90] { bar(self, [v - 0.014, v + 0.014], [z + 0.12, z + h - 0.06]) }
            self.m.fine = was;
        }
    }
    /// Flat stone over the windows of a wall, cheaper than a lintel each: `past` them on both sides, `t` high.
    pub fn heads(&mut self, s: &Side, mat: &str, cols: &[V2], rows: &[V2], past: f64, t: f64) {
        if self.m.l == 2 { return }
        for r in rows { for c in cols { self.quad(s, mat, [c[0] - past, c[1] + past], [r[1], r[1] + t], 0.03) } }
    }
    /// One sill under every group of windows.
    pub fn sills(&mut self, s: &Side, mat: &str, cols: &[V2], rows: &[V2]) {
        if self.m.l == 2 { return }
        for r in rows { for c in cols { if self.m.near() { self.bx(s, mat, [c[0] - 0.08, c[1] + 0.08], [0.0, 0.08], [r[0] - 0.14, r[0]], "bk") } else { self.quad(s, mat, *c, [r[0] - 0.16, r[0]], 0.04) } } }
    }
    /// A window in a stone frame that stands `out` in front of a solid wall: in a gable, on a parapet.
    pub fn framed(&mut self, s: &Side, h: &Hole, out: f64, by: f64, mat: &str, win: &Win) {
        let (u, z) = ([h.u[0] - by, h.u[1] + by], [h.z[0] - by * 0.8, h.z[1] + by]);
        if !self.m.mid() { self.quad(s, mat, u, z, 0.05); self.pane(s, win.glass, h.u, [h.z[0], h.z[1] - h.arch * 0.4], 0.09, 0.0); return }
        self.panel(s, mat, u, z, out, &[*h]);
        for (x, l) in [(u[0], true), (u[1], false)] { let f = [s.at(x, out, z[0]), s.at(x, 0.0, z[0]), s.at(x, 0.0, z[1]), s.at(x, out, z[1])]; if l { self.m.poly(mat, &[f[1], f[0], f[3], f[2]]) } else { self.m.poly(mat, &f) } }
        self.strip(s, mat, Some(u), 0.0, out, z[1], true);
        self.win(s, h, out, mat, &Win { deep: out - 0.09, ..*win });
    }
}
