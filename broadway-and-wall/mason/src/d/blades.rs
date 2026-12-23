//! GLASS CROWN, after One Bryant Park (New York, 2009): one tower of dark glass between slim fins that rise unbroken from a
//! stone base to the sky, and over its roof a crown of pale glass.
//! SHAPE 1 folded crown (the corners are cut and folded inwards; each face runs on past the roof and leans in, low at the
//! folds), 2 slanted crown (square corners; the glass top is one slope, low over the street and high at the back), 3 cut
//! corners (a low top of flat facets, as a stone is cut, with the roof on its table).
//! GROUND 1 glass hall (the corner of the stone base is the tower's own glass, down to the pavement), 2 shops, 3 corner arcade.
//! All of them stand under the same ledge, so every shape goes with every one.
//! ONE GRID: the tower's bays run through base, shaft and crown; cut corners are whole bays, steps whole floors.
use crate::mesh::*;
use crate::{Board, Info, Lot, Tray};

const FL: f64 = 3.55;
const REC: f64 = 0.55; // the glass lies this far behind the face of the fins
const PAR: f64 = 1.15; // parapet, with its coping
const COP: f64 = 0.34;
const WIDE: f64 = 1.7; // a pier that breaks a long front

type R4 = [f64; 4];
fn ro(x: f64) -> i64 { round_even(x) as i64 }
fn inset(r: R4, k: f64) -> R4 { [r[0] + k, r[1] + k, r[2] - k, r[3] - k] }
fn ring(r: R4) -> Vec<V2> { rect(r[0], r[1], r[2], r[3]) }
/// a point of wall s: u along it, o in front of it, z up
fn on(s: &Edge, u: f64, o: f64, z: f64) -> V3 { [s.a[0] + s.d[0] * u + s.o[0] * o, s.a[1] + s.d[1] * u + s.o[1] * o, z] }
fn on2(s: &Edge, u: f64, o: f64) -> V2 { [s.a[0] + s.d[0] * u + s.o[0] * o, s.a[1] + s.d[1] * u + s.o[1] * o] }
fn edge(a: V2, b: V2) -> Edge { let l = (b[0] - a[0]).hypot(b[1] - a[1]).max(1e-6); let d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; Edge { a, d, o: [d[1], -d[0]], l } }
fn area(p: &[V2]) -> f64 { (0..p.len()).map(|i| { let (a, b) = (p[i], p[(i + 1) % p.len()]); a[0] * b[1] - b[0] * a[1] }).sum::<f64>() / 2.0 }
/// a ring drawn in by k all round, its corners mitred
fn shrink(p: &[V2], k: f64) -> Vec<V2> {
    let n = p.len();
    (0..n).map(|i| {
        let (e, f) = (edge(p[(i + n - 1) % n], p[i]), edge(p[i], p[(i + 1) % n]));
        let c = 1.0 + e.o[0] * f.o[0] + e.o[1] * f.o[1];
        [p[i][0] - (e.o[0] + f.o[0]) * k / c, p[i][1] - (e.o[1] + f.o[1]) * k / c]
    }).collect()
}
/// the same for a line with two ends
fn offset(p: &[V2], k: f64) -> Vec<V2> {
    let (n, mut o) = (p.len(), shrink(p, k));
    for (i, e) in [(0, edge(p[0], p[1])), (n - 1, edge(p[n - 2], p[n - 1]))] { o[i] = [p[i][0] - e.o[0] * k, p[i][1] - e.o[1] * k] }
    o
}
fn between(a: &[V2], b: &[V2], t: f64) -> Vec<V2> { a.iter().zip(b).map(|(a, b)| lerp2(*a, *b, t)).collect() }
/// The bay lines of a long front (n bays, l metres) that carry a pier: they set off its two ends and the bays over the door.
fn strong(n: i64, l: f64) -> Vec<i64> {
    if l < 38.0 || n < 9 { return vec![] }
    let (e, m) = (ro(n as f64 * 0.17).max(2), ro(n as f64 * 0.07).max(1) * 2 + n % 2);
    vec![e, (n - m) / 2, (n + m) / 2, n - e]
}

/// One upright volume on the grid: its outline and the bays of each side (0: a cut corner, which has bands in place of fins).
struct Tier { ring: Vec<V2>, bays: Vec<usize>, z0: f64, roof: f64 }

struct B<'a> {
    m: &'a mut Mesh, w: f64, d: f64, n: i64, ground: u8,
    fb: i64, bz: f64, pz: f64,          // floors and height of the base, the paving
    b: R4, t: R4,                       // the base, and the tower's grid on it
    nx: i64, ny: i64, bx: f64, by: f64, // its bays
    fw: f64, gr: i64,                   // a fin's width; how many floors the windows are grouped by
    big: [Vec<f64>; 2],                 // the x and the y of the lines that carry a pier from the pavement to the crown
    area: f64,
    /// another step of a player's own building stands on this one: a flat top
    under: bool,
    info: Info,
}

impl B<'_> {
    fn x(&self, i: i64) -> f64 { self.t[0] + self.bx * i as f64 }
    fn y(&self, j: i64) -> f64 { self.t[1] + self.by * j as f64 }
    /// does this point of wall s stand on such a line
    fn heavy(&self, s: &Edge, u: f64) -> bool { let k = (s.d[0].abs() < 0.5) as usize; let p = on2(s, u, 0.0)[k]; self.big[k].iter().any(|b| (b - p).abs() < 0.2) }
    // ------------------------------------------------------------------------------------------------------ tools
    /// the boxes that `f` draws stay at every level, thin as they are: they are the outline
    fn keep(&mut self, f: impl FnOnce(&mut Self)) { let l = std::mem::replace(&mut self.m.l, 0); f(self); self.m.l = l }
    #[allow(clippy::too_many_arguments)]
    fn bar(&mut self, s: &Edge, mat: &str, u0: f64, u1: f64, o0: f64, o1: f64, z0: f64, z1: f64, skip: &str) {
        if u1 - u0 < 0.02 || z1 - z0 < 0.02 { return }
        self.m.obox(mat, on(s, (u0 + u1) / 2.0, (o0 + o1) / 2.0, z0), [s.d[0], s.d[1], 0.0], [-s.o[0], -s.o[1], 0.0], [0.0, 0.0, 1.0], u1 - u0, o1 - o0, z1 - z0, skip)
    }
    #[allow(clippy::too_many_arguments)]
    fn sq(&mut self, s: &Edge, mat: &str, u0: f64, u1: f64, o: f64, z0: f64, z1: f64) { self.m.quad_uv(mat, on(s, u0, o, z0), on(s, u1, o, z0), on(s, u1, o, z1), on(s, u0, o, z1), [[u0, z0], [u1, z0], [u1, z1], [u0, z1]], [s.l, z1]) }
    fn flat(&mut self, mat: &str, p: &[V2], z: f64) { let q: Vec<V3> = p.iter().map(|p| at(*p, z)).collect(); self.m.poly_uv(mat, &q, p, [0.0; 2]) }
    fn under(&mut self, mat: &str, p: &[V2], z: f64) { let r: Vec<V2> = p.iter().rev().copied().collect(); self.flat(mat, &r, z) }
    /// a bar from p to q, w broad and h deep, its back towards -out
    #[allow(clippy::too_many_arguments)]
    fn beam(&mut self, mat: &str, p: V3, q: V3, out: V3, w: f64, h: f64, skip: &str) {
        let v = sub(q, p);
        if dot(v, v) < 0.01 { return }
        let t = norm(v);
        let o = norm(sub(out, mul(t, dot(out, t))));
        self.m.obox(mat, p, cross(t, o), mul(o, -1.0), t, w, h, dot(v, v).sqrt(), skip)
    }
    /// A metal edge of the crown: it stays at every level, for it draws the folds. Further off without its ends and its back.
    fn rim(&mut self, p: V3, q: V3, out: V3, w: f64) { let skip = self.m.pick("", "bt", "btk"); self.keep(|s| s.beam("Edge", p, q, out, w, w, skip)) }
    /// the level top between two rings
    fn lid(&mut self, mat: &str, a: &[V2], b: &[V2], z: f64) { for i in 0..a.len() { let j = (i + 1) % a.len(); self.m.quad(mat, at(a[i], z), at(a[j], z), at(b[j], z), at(b[i], z)) } }
    /// A band between two rings, or two lines with ends, with a height at every corner: its outer face, its top, its inner face
    /// and from close by its underside.
    #[allow(clippy::too_many_arguments)]
    fn strip(&mut self, mat: &str, a: &[V2], b: &[V2], z0: &[f64], z1: &[f64], inner: &str, closed: bool) {
        let n = a.len();
        if !closed { for (i, p, q) in [(0, b[0], a[0]), (n - 1, a[n - 1], b[n - 1])] { self.m.quad(mat, at(p, z0[i]), at(q, z0[i]), at(q, z1[i]), at(p, z1[i])) } }
        for i in 0..if closed { n } else { n - 1 } {
            let j = (i + 1) % n;
            self.m.quad(mat, at(a[i], z0[i]), at(a[j], z0[j]), at(a[j], z1[j]), at(a[i], z1[i]));
            self.m.quad(mat, at(a[i], z1[i]), at(a[j], z1[j]), at(b[j], z1[j]), at(b[i], z1[i]));
            if self.m.near() { let (p, q) = (lerp2(a[i], b[i], 0.4), lerp2(a[j], b[j], 0.4)); self.m.quad(mat, at(p, z0[i]), at(q, z0[j]), at(a[j], z0[j]), at(a[i], z0[i])) }
            if !inner.is_empty() { self.m.quad(inner, at(b[j], z0[j]), at(b[i], z0[i]), at(b[i], z1[i]), at(b[j], z1[j])) }
        }
    }
    /// a clipped hedge in a stone trough between two rings
    fn hedge(&mut self, a: &[V2], b: &[V2], z: f64) {
        let n = a.len();
        if self.m.l == 2 { return self.lid("Green", a, b, z + 0.8) } // its sides stand behind the parapet
        self.strip("Stone", a, b, &vec![z; n], &vec![z + 0.4; n], "Stone", true);
        let (a, b) = (between(a, b, 0.12), between(a, b, 0.88));
        self.strip("Green", &a, &b, &vec![z + 0.3; n], &vec![z + 0.95; n], "Green", true);
    }
    // ---------------------------------------------------------------------------------------------------- the wall
    /// The walls of a tier: dark glass up to its roof and pale glass over it, up to `top` of that point of the plan. A face
    /// has fins on its bay lines, a cut corner has broad level bands, one to a floor: that tells the two apart from afar.
    fn walls(&mut self, t: &Tier, top: &dyn Fn(V2) -> f64) {
        let n = t.ring.len();
        let (gl, es) = (shrink(&t.ring, REC), (0..n).map(|i| edge(t.ring[i], t.ring[(i + 1) % n])).collect::<Vec<_>>());
        for i in 0..n {
            let (j, s, k) = ((i + 1) % n, es[i], t.bays[i]);
            let (before, after) = (t.bays[(i + n - 1) % n], t.bays[j]);
            if k == 0 { self.bands(&s, before > 0, after > 0, t.z0, top(s.a)); continue }
            self.panes(&s, [gl[i], gl[j]], t.z0, t.roof, [top(gl[i]), top(gl[j])]);
            let p = s.l / k as f64;
            if self.m.mid() { for q in 0..k { // a slim bar in the middle of each bay
                let u = p * (q as f64 + 0.5);
                let zt = top(on2(&s, u, -REC)) - 0.1;
                if self.m.near() { self.bar(&s, "Fin", u - 0.07, u + 0.07, -REC, -REC + 0.22, t.z0, zt, "bkt") } else { self.sq(&s, "Fin", u - 0.1, u + 0.1, -REC + 0.2, t.z0, zt) }
            } }
            for q in 1..k {
                let (u, (h, o)) = (p * q as f64, if self.heavy(&s, p * q as f64) { (0.8, 0.3) } else { (self.fw * 0.5, 0.0) });
                let zt = top(on2(&s, u, 0.0)) - 0.05;
                self.keep(|b| b.bar(&s, "Fin", u - h, u + h, -REC, o, t.z0, zt, "bkt"));
            }
            let c = self.fw * 1.25;
            for (cut, u) in [(before == 0, 0.0), (after == 0, s.l - c)] { if cut { let zt = top(s.a) - 0.05; self.keep(|b| b.bar(&s, "Fin", u, u + c, -REC, 0.1, t.z0, zt, "bkt")) } }
            if before > 0 { // the post on a square corner
                let (e, c) = (es[(i + n - 1) % n], (self.fw * 1.3).max(REC + 0.04));
                let q = [on2(&e, e.l - c, -REC), on2(&e, e.l - c, 0.0), s.a, on2(&s, c, 0.0), on2(&s, c, -REC)];
                for q in q.windows(2) { self.m.quad("Fin", at(q[0], t.z0), at(q[1], t.z0), at(q[1], top(q[1]) - 0.05), at(q[0], top(q[0]) - 0.05)) }
            }
        }
    }
    /// One sheet of glass from a to b with its floors, a pale band between two groups of them and a dim one at the others; the
    /// top storey and what stands over the roof is pale.
    fn panes(&mut self, s: &Edge, [a, b]: [V2; 2], z: f64, roof: f64, [ta, tb]: V2) {
        let q = |p: V2, o: f64, h: f64| [p[0] + s.o[0] * o, p[1] + s.o[1] * o, h];
        let (fl, l) = (self.m.mid(), roof - FL + 0.5);
        self.m.quad_uv(if fl { "Glass" } else { "Bay~" }, at(a, z), at(b, z), at(b, roof), at(a, roof), [[0.0, z], [s.l, z], [s.l, roof], [0.0, roof]], [s.l, roof]);
        self.m.quad("Blade", q(a, 0.1, l), q(b, 0.1, l), q(b, 0.1, tb), q(a, 0.1, ta));
        if !fl { return }
        for f in (z / FL).round() as i64 + 1..self.n {
            let big = (self.n - f).rem_euclid(self.gr) == 0;
            let (h, k) = (f as f64 * FL, if big { 0.62 } else { 0.3 });
            if h + k < l { self.m.quad(if big { "Span" } else { "Floor" }, q(a, 0.07, h - k), q(b, 0.07, h - k), q(b, 0.07, h + k), q(a, 0.07, h + k)) }
        }
    }
    /// a cut corner; its bands stand out, but not past a face beside it
    fn bands(&mut self, s: &Edge, first: bool, last: bool, z0: f64, z1: f64) {
        if self.m.l == 2 { // two sided: seen along its face it is one pixel wide, and nothing behind it may show through
            self.sq(s, "Fold~", 0.0, s.l, 0.0, z0, z1);
            let q = edge(on2(s, s.l, 0.0), s.a);
            return self.sq(&q, "Fold~", 0.0, s.l, 0.0, z0, z1)
        }
        self.sq(s, "Glass", 0.0, s.l, 0.0, z0, z1);
        let (u, v) = (if first { 0.12 } else { 0.0 }, s.l - if last { 0.12 } else { 0.0 });
        let mut h = z0;
        while h < z1 - 0.2 {
            let t = if h + FL * 1.5 > z1 { z1 - 0.1 } else { h + 1.35 }; // (the last one closes the parapet too)
            let skip = self.m.pick("k", "bklr", "");
            self.bar(s, "Blade", u, v, 0.0, 0.16, h, t, skip);
            h += FL;
        }
    }
    /// a parapet round a flat roof: its cap, its outer edge and its inner face
    fn coping(&mut self, p: &[V2], z: f64) {
        let (o, q, k, zt) = (shrink(p, -0.14), shrink(p, REC + 0.07), p.len(), z + PAR);
        self.strip("Edge", &o, &q, &vec![zt - COP; k], &vec![zt; k], "", true);
        let q = shrink(p, REC + 0.05);
        for i in 0..k { let e = edge(q[(i + 1) % k], q[i]); self.sq(&e, "Inner", 0.0, e.l, 0.0, z, zt) }
    }
    // -------------------------------------------------------------------------------------------------- the shapes
    /// The plan over the bays r of the grid, drawn in by s, with corners cut k bays wide (0: square), `fold` of their length inwards.
    fn plan(&self, r: [i64; 4], k: i64, fold: f64, s: f64) -> (Vec<V2>, Vec<usize>) {
        let t = [self.x(r[0]) + s, self.y(r[1]) + s, self.x(r[2]) - s, self.y(r[3]) - s];
        let (kx, ky) = (self.bx * k as f64, self.by * k as f64);
        let (mut o, mut bays) = (vec![], vec![]);
        for i in 0..4 {
            let (p, q) = (ring(t)[i], ring(t)[(i + 1) % 4]);
            let (a, b) = if i % 2 == 0 { (kx, ky) } else { (ky, kx) };
            let e = edge(p, q);
            o.push(on2(&e, if k > 0 { a } else { 0.0 }, 0.0));
            bays.push((if i % 2 == 0 { r[2] - r[0] } else { r[3] - r[1] } - 2 * k) as usize);
            if k == 0 { continue }
            o.push(on2(&e, e.l - a, 0.0));
            bays.push(0);
            if fold > 0.0 {
                let f = edge(on2(&e, e.l - a, 0.0), on2(&e, e.l, -b));
                o.push(on2(&f, f.l / 2.0, -fold * f.l));
                bays.push(0);
            }
        }
        (o, bays)
    }
    fn tier(&mut self, plan: (Vec<V2>, Vec<usize>), fa: i64, fe: i64) -> Tier {
        self.area += (fe - fa) as f64 * area(&plan.0);
        Tier { ring: plan.0, bays: plan.1, z0: fa as f64 * FL, roof: fe as f64 * FL }
    }
    /// how high a crown may be on a tower this tall, `most` of its shorter side
    fn rise(&self, k: f64, most: f64) -> f64 { cl(self.n as f64 * FL * k, 3.6, (self.t[2] - self.t[0]).min(self.t[3] - self.t[1]) * most) }
    /// FOLDED CROWN. A shaft with folded corners; a tall one draws in all round by a bay, once or twice, high up.
    fn folded(&mut self) {
        let k = self.cut();
        let mut steps = vec![(self.fb, [0, 0, self.nx, self.ny], 0.0)];
        for (least, share) in [(30, 0.6), (56, 0.8)] {
            let (_, r, s) = steps[steps.len() - 1];
            if self.n < least { break }
            let f = self.n - self.gr * ro(self.n as f64 * (1.0 - share) / self.gr as f64);
            if (r[2] - r[0]).min(r[3] - r[1]) >= 2 * k + 4 { steps.push((f, [r[0] + 1, r[1] + 1, r[2] - 1, r[3] - 1], s)) }
            else if steps.len() == 1 { steps.push((f, r, cl(self.w.min(self.d) * 0.055, 0.8, 1.5))) } // (too narrow for a bay)
        }
        let plans: Vec<_> = steps.iter().map(|(_, r, s)| self.plan(*r, k, 0.18, *s)).collect();
        for (i, p) in plans.iter().enumerate() {
            let fe = steps.get(i + 1).map_or(self.n, |s| s.0);
            let t = self.tier(p.clone(), steps[i].0, fe);
            let z = t.roof;
            self.walls(&t, &|_| z + PAR);
            let next = plans.get(i + 1);
            if next.is_none() && !self.under { return self.petals(&t) }
            self.coping(&t.ring, z);
            let Some((up, _)) = next else {
                let (r, q) = (&t.ring, REC + 0.1);
                self.flat("Pave", &shrink(r, REC), z + 0.02);
                return self.info.trays.push(Tray { x0: r[8][0] + q, y0: r[2][1] + q, x1: r[2][0] - q, y1: r[8][1] - q, z: z + 0.04 })
            };
            self.lid("Pave", &shrink(&t.ring, REC), &shrink(up, REC + 0.1), z + 0.02);
            let a = shrink(&t.ring, REC + 0.1);
            self.hedge(&a, &between(&a, up, 0.34), z);
        }
    }
    /// Every face of the tower runs on past the roof and leans in, high along its middle and low at the folds: four sheets
    /// of glass round a flat roof. On a long face the head runs level between its two shoulders.
    fn petals(&mut self, t: &Tier) {
        let (r, z) = (&t.ring, t.roof);
        let f = self.bx.min(self.by) * self.cut() as f64 * 0.5; // the breadth of a fold, seen from in front
        let h = self.rise(0.1, 0.42).min(0.5 * (r[2][0] - r[8][0]).min(r[8][1] - r[2][1]) + 1.0);
        let (z0, lean, kerb) = (z + PAR, h * 0.2, 0.9);
        let (q, i) = (shrink(r, -0.04), shrink(r, kerb));
        self.flat("Pave", &shrink(r, 0.3), z + 0.02);
        self.lid("Edge", &q, &i, z0 + 0.04);
        for k in 0..12 { let e = edge(i[(k + 1) % 12], i[k]); self.sq(&e, "Inner", 0.0, e.l, 0.0, z, z0 + 0.04) }
        for v in [0, 3, 6, 9] {
            let e = edge(q[v], q[v + 1]);
            let run = cl((e.l * 0.5 - f) / 2.0, 0.0, h); // its head is half as broad as the side or more: a screen, never a spike
            let (m, n) = (at(e.a, z0), at(q[v + 1], z0));
            self.petal([at(q[(v + 11) % 12], z0), m, n, at(q[v + 2], z0)], [on(&e, run, -lean, z0 + h), on(&e, e.l - run, -lean, z0 + h)], t.bays[v]);
        }
        self.free(inset([r[8][0], r[2][1], r[2][0], r[8][1]], kerb + 0.3 + lean * 0.5), z);
    }
    /// One face of the crown and the folds beside it, which follow it a third of the way up; b: its foot, from fold to fold, p: its head.
    fn petal(&mut self, [a, m, n, b]: [V3; 4], [p, q]: [V3; 2], bays: usize) {
        const SIDE: f64 = 0.34;
        let (a1, b1) = (add(a, mul(sub(p, m), SIDE)), add(b, mul(sub(q, n), SIDE)));
        self.m.poly("Blade", &[a, m, p, a1]);
        self.pane("Blade", [m, n, q, p], bays);
        self.m.poly("Blade", &[n, b, b1, q]);
        self.m.quad("Inner", b, a, a1, b1);
        self.m.quad("Inner", b1, a1, p, q);
        let out = sub(lerp(m, n, 0.5), lerp(a, b, 0.5));
        for (u, v, o) in [(m, p, add(out, sub(m, n))), (n, q, add(out, sub(n, m))), (p, q, out), (a1, p, out), (b1, q, out)] { self.rim(u, v, o, 0.46) }
        if self.m.near() { for (a, a1, m, p) in [(a, a1, m, p), (b, b1, n, q)] { self.beam("Edge", a, a1, out, 0.26, 0.3, ""); self.beam("Edge", lerp(a, a1, 0.9), lerp(m, p, 0.34), out, 0.12, 0.12, "") } }
    }
    /// A plane of glass from its foot a-b up to its head d-c, with a rib on each of its bay lines and, near by, level bars.
    fn pane(&mut self, mat: &str, [a, b, c, d]: [V3; 4], bays: usize) {
        self.m.quad(mat, a, b, c, d);
        if !self.m.mid() { return }
        let (v, w) = (sub(b, a), sub(d, a));
        let l = dot(v, v).sqrt();
        let (u, o) = (mul(v, 1.0 / l), norm(cross(v, w)));
        let (ud, uc) = (dot(w, u), dot(sub(c, a), u));
        let up = sub(w, mul(u, ud)); // straight up the plane, foot to head
        self.keep(|s| for i in 1..bays {
            let x = l * i as f64 / bays as f64;
            let t = if x < ud { x / ud } else if x > uc { (l - x) / (l - uc) } else { 1.0 };
            let p = add(a, mul(u, x));
            s.beam("Edge", p, add(p, mul(up, t)), o, 0.28, 0.3, "bt");
        });
        if !self.m.near() { return }
        let n = ro(dot(up, up).sqrt() / 2.4).max(1);
        for i in 1..n { let t = i as f64 / n as f64; self.beam("Edge", lerp(a, d, t), lerp(b, c, t), o, 0.12, 0.14, "b") }
    }
    /// SLANTED CROWN. A plain shaft with square corners whose whole top is one plane of glass across its shorter side: low over
    /// the front the players see, high at the back.
    fn slanted(&mut self) {
        let plan = self.plan([0, 0, self.nx, self.ny], 0, 0.0, 0.0);
        let t = self.tier(plan, self.fb, self.n);
        let low = (self.d > self.w) as usize; // its eaves: the south front, on a deep lot the east one
        let e = edge(t.ring[low], t.ring[low + 1]);
        let deep = if low == 0 { self.t[3] - self.t[1] } else { self.t[2] - self.t[0] };
        let (z, h) = (t.roof + PAR, self.rise(0.16, 0.5));
        let top = |p: V2| z - h * ((p[0] - e.a[0]) * e.o[0] + (p[1] - e.a[1]) * e.o[1]) / deep;
        self.walls(&t, &top);
        let c = |i: usize| { let p = t.ring[(low + i) % 4]; at(p, top(p)) };
        self.pane("Slope", [c(0), c(1), c(2), c(3)], t.bays[low]);
        // the metal round it reaches down over the uneven heads of the fins
        let (o, i) = (shrink(&t.ring, -0.14), shrink(&t.ring, 0.45));
        let hs = |k: f64| o.iter().map(|p| top(*p) + k).collect::<Vec<_>>();
        self.strip("Edge", &o, &i, &hs(-COP - 0.9 * h / deep), &hs(0.16), "", true);
    }
    /// CUT CORNERS. A plain shaft with its corners cut off; over the roof flat facets of glass lean in to a level table, those
    /// over the cut corners in a point, as a stone is cut.
    fn faceted(&mut self) {
        let k = self.cut();
        let plan = self.plan([0, 0, self.nx, self.ny], k, 0.0, 0.0);
        let t = self.tier(plan, self.fb, self.n);
        let (z, h) = (t.roof + PAR, self.rise(0.065, 0.3));
        self.walls(&t, &|_| z);
        let run = (h * 0.62).max(k as f64 * self.bx.max(self.by) * 0.72);
        let (r, q) = (shrink(&t.ring, 0.2), inset(self.t, run));
        self.strip("Edge", &shrink(&t.ring, -0.14), &shrink(&t.ring, 0.35), &[z - COP; 8], &[z + 0.02; 8], "", true);
        let (f, g) = (ring(q), z + h);
        for i in 0..4 {
            let (a, b, c, d) = (at(r[2 * i], z), at(r[2 * i + 1], z), at(f[(i + 1) % 4], g), at(f[i], g));
            self.pane("Slope", [a, b, c, d], t.bays[2 * i]);
            let e = at(r[(2 * i + 2) % 8], z);
            self.m.poly("Slope", &[b, e, c]);
            let o = sub(lerp(b, e, 0.5), at([(q[0] + q[2]) / 2.0, (q[1] + q[3]) / 2.0], z));
            for p in [b, e] { self.rim(p, c, o, 0.4) }
        }
        self.strip("Edge", &shrink(&f, -0.2), &shrink(&f, 0.35), &[g - 0.4; 4], &[g + 0.12; 4], "", true);
        for i in 0..4 { let p = shrink(&f, 0.33); let e = edge(p[(i + 1) % 4], p[i]); self.sq(&e, "Inner", 0.0, e.l, 0.0, g - 1.1, g) }
        self.flat("Pave", &shrink(&f, 0.3), g - 1.08);
        self.free(inset(q, 0.4), g - 1.1);
    }
    /// how many bays of each side a cut or folded corner takes
    fn cut(&self) -> i64 { ro(self.nx.min(self.ny) as f64 * 0.13).max(1) }
    /// a flat roof: the game's own rooftop where there is room for one, else a low plant room
    fn free(&mut self, q: R4, z: f64) {
        let (w, d) = (q[2] - q[0], q[3] - q[1]);
        if w.min(d) >= 8.0 { return self.info.trays.push(Tray { x0: q[0], y0: q[1], x1: q[2], y1: q[3], z: z + 0.04 }) }
        if w.min(d) < 2.0 { return }
        let (a, c) = (w.min(d) * 0.3, [(q[0] + q[2]) / 2.0, (q[1] + q[3]) / 2.0]);
        let (a, b) = if w > d { (a * 2.2, a) } else { (a, a * 2.2) };
        self.m.bx("Metal", c[0] - a, c[1] - b, z, c[0] + a, c[1] + b, z + 2.0, "b");
    }
    // -------------------------------------------------------------------------------------------------- the ground
    fn base(&mut self) {
        let (x, y, pz, bz, b, g) = (self.w / 2.0, self.d / 2.0, self.pz, self.bz, self.b, self.ground);
        self.m.bx("Pave", -x, -y, 0.0, x, y, pz, "b");
        // the corner the players see has whole bays of its own, some third of each side: the glass hall, or the arcade
        let c = |n: i64, p: f64| ro(n as f64 * 0.36).clamp(1, n - 1).min(ro(11.0 / p)).max(1);
        let (xk, yk) = (self.x(self.nx - c(self.nx, self.bx)) + 0.5, self.y(c(self.ny, self.by)) - 0.5);
        let (xs, ys): (Vec<f64>, Vec<f64>) = ((1..self.nx).map(|i| self.x(i)).collect(), (1..self.ny).map(|j| self.y(j)).collect());
        let corner = self.t[0] - b[0] + 0.55; // a corner pier: from the edge of the base to the tower's own corner
        let on = |a: f64, v: &[f64], back: bool| if back { v.iter().rev().map(|q| a - q).collect::<Vec<_>>() } else { v.iter().map(|q| q - a).collect() };
        let south = edge([b[0], b[1]], [if g == 1 { xk } else { b[2] }, b[1]]);
        let east = edge([b[2], if g == 1 { yk } else { b[1] }], [b[2], b[3]]);
        let keep = |v: Vec<f64>, l: f64| v.into_iter().filter(|u| *u > 1.0 && *u < l - 1.0).collect::<Vec<_>>();
        self.front(&south, &keep(on(b[0], &xs, false), south.l), [corner, if g == 1 { 1.0 } else { corner }], 0, if g == 3 { [xk - b[0], 1e9] } else { [1e9; 2] });
        self.front(&east, &keep(on(east.a[1], &ys, false), east.l), [if g == 1 { 1.0 } else { corner }, corner], 1, if g == 3 { [-1.0, yk - b[1]] } else { [1e9; 2] });
        self.front(&edge([b[2], b[3]], [b[0], b[3]]), &on(b[2], &xs, true), [corner; 2], 2, [1e9; 2]);
        self.front(&edge([b[0], b[3]], [b[0], b[1]]), &on(b[3], &ys, true), [corner; 2], 3, [1e9; 2]);
        // the ledge over it: a stone parapet with a moulding, and a clipped hedge behind it at the foot of the tower
        let r = ring(b);
        let line = if g == 1 { vec![[b[2], yk], r[2], r[3], r[0], [xk, b[1]]] } else { r.clone() };
        for (o, i, z0, z1) in [(-0.1, 0.42, bz - 0.5, bz + 0.95), (-0.34, 0.0, bz - 0.06, bz + 0.24)] {
            if o < -0.2 && self.m.l == 2 { continue }
            let (p, q) = if g == 1 { (offset(&line, o), offset(&line, i)) } else { (shrink(&line, o), shrink(&line, i)) };
            self.strip("Stone", &p, &q, &vec![z0; p.len()], &vec![z1; p.len()], if i > 0.0 { "Stone" } else { "" }, g != 1);
        }
        if g == 1 { self.glass_hall([xk, b[1], b[2], yk]) }
        if g == 3 { self.arcade([xk - 0.1, b[1], b[2], yk + 0.1]) } // (its walls start behind the piers)
        self.flat("Pave", &shrink(&r, 0.3), bz + 0.02);
        let k = self.t[0] - b[0];
        if k > 1.05 { let a = shrink(&r, 0.45); self.hedge(&a, &shrink(&r, 0.45 + (k - 0.6).min(0.8)), bz) }
    }
    /// One side of the base: stone piers under the fins of the tower, a deep opening between each two, a stone head over all.
    /// Between `open` the openings have no glass: the arcade is behind them.
    fn front(&mut self, s: &Edge, lines: &[f64], ends: V2, k: usize, open: V2) {
        let (pz, bz) = (self.pz, self.bz);
        let (deep, half) = (1.0, 0.45 + cl((self.n as f64 - 30.0) * 0.004, 0.0, 0.16));
        let zt = self.head();
        let shops = self.ground == 2 && k < 2;
        let heavy: Vec<bool> = lines.iter().map(|u| self.heavy(s, *u)).collect();
        let mut piers: Vec<V2> = vec![[0.0, ends[0]]];
        let mut from = 0; // (a shop is two bays wide, or three where one is left over)
        for i in 1..=lines.len() {
            let left = (i..=lines.len()).find(|q| *q > lines.len() - 1 || heavy[*q]).unwrap_or(i) + 1 - i;
            if !shops || heavy[i - 1] || (i - from >= 2 && left >= 2) { let (u, h) = (lines[i - 1], if heavy[i - 1] { WIDE / 2.0 } else { half }); piers.push([u - h, u + h]); from = i }
        }
        piers.push([s.l - ends[1], s.l]);
        piers.dedup_by(|b, a| b[0] < a[1] + 0.8 && b[1] < s.l - 0.01);
        let n = piers.len() - 1;
        let proud = |q: &V2| if q[0] > 0.1 && q[1] < s.l - 0.1 && q[1] - q[0] > WIDE - 0.1 { 0.3 } else { 0.0 };
        let is_open = |q: &[V2]| q[0][1] > open[0] - 1.2 && q[1][0] < open[1] + 1.2;
        if self.m.l == 2 {
            self.sq(s, "Stone", 0.0, s.l, 0.0, pz, bz);
            // (of a narrow opening the deep stone beside it hides a good part)
            for q in piers.windows(2) { let k = 0.1 + cl(2.6 - (q[1][0] - q[0][1]), 0.0, 1.0) * 0.5; self.sq(s, if is_open(q) { "Dark" } else { "Open~" }, q[0][1] + k, q[1][0], 0.03, pz, zt) }
        } else {
            for (i, q) in piers.iter().enumerate() {
                let back = i > 0 && is_open(&piers[i - 1..=i]) || i < n && is_open(&piers[i..=i + 1]);
                let o = proud(q);
                self.bar(s, "Stone", q[0], q[1], -deep, o, pz, if o > 0.0 { bz + 1.2 } else { zt }, match (back, i) { _ if o > 0.0 => "b", (true, _) => "bt", (_, 0) => "btkl", (_, i) if i == n => "btkr", _ => "btk" });
                if !self.m.near() { continue }
                // its foot and its head, round the corner of the building too (not where the glass hall begins)
                let (a, b) = (if i > 0 { q[0] - 0.09 } else if ends[0] > 1.1 { -0.1 } else { 0.0 }, if i < n { q[1] + 0.09 } else if ends[1] > 1.1 { s.l + 0.1 } else { s.l });
                for (z0, z1) in [(pz, pz + 0.7), (zt - 0.32, zt)] { self.bar(s, "Stone", a, b, o, o + 0.1, z0, z1, "k") }
            }
            self.bar(s, "Stone", 0.0, s.l, -deep, 0.0, zt, bz - 0.5, "tklr");
        }
        // between its two middle piers a long front has a higher parapet
        let h: Vec<f64> = piers.iter().filter(|q| proud(q) > 0.0).map(|q| (q[0] + q[1]) / 2.0).collect();
        if let [.., a, b, _] = h[..] { if h.len() > 2 { for (o, z0, z1) in [(0.12, bz + 0.3, bz + 2.0), (0.36, bz + 1.75, bz + 2.05)] { self.keep(|q| q.bar(s, "Stone", a, b, -0.5, o, z0, z1, "b")) } } }
        let mid = n / 2;
        for (i, q) in piers.windows(2).enumerate() {
            if is_open(q) { continue }
            let (u0, u1) = (q[0][1], q[1][0]);
            let way = i == mid && k == 0 && (shops || n > 4 && self.ground == 1 || n > 9);
            if way { self.entrance(s, u0, u1, zt, k, self.ground == 2) } else if shops { self.shop(s, u0, u1, zt, k, i) } else { self.hall(s, u0, u1, zt, k) }
        }
        if k < 2 && self.m.near() { for q in &piers[1..n.max(1)] { // lamps on the piers
            let (u, o) = ((q[0] + q[1]) / 2.0, proud(q));
            self.bar(s, "Metal", u - 0.13, u + 0.13, o, o + 0.22, pz + 2.5, pz + 3.5, "k");
            self.bar(s, "Lamp", u - 0.09, u + 0.09, o + 0.2, o + 0.26, pz + 2.62, pz + 3.38, "")
        } }
    }
    /// the underside of the stone over the openings
    fn head(&self) -> f64 { self.bz - if self.fb > 3 { 1.5 } else { 1.2 } }
    /// THE GLASS HALL. At the corner the stone of the base is left out, and the tower's own glass and fins come down to the
    /// pavement: a lit hall with doors to both streets, a canopy round the corner, and over it a rail of the crown's pale glass.
    fn glass_hall(&mut self, r: R4) {
        let (z, bz, g) = (self.pz, self.bz, -0.55);
        let c = [r[2], r[1]];
        let (s, e) = (edge([r[0], r[1]], c), edge(c, [r[2], r[3]]));
        let i = [r[2] + g, r[1] - g]; // where the two sheets of glass meet
        let lines = [(1..self.nx).map(|i| self.x(i) - r[0]).filter(|u| *u > 1.0).collect::<Vec<_>>(), (1..self.ny).map(|j| self.y(j) - r[1]).filter(|u| *u < e.l - 1.0).collect()];
        for (k, s) in [s, e].iter().enumerate() {
            let (p, q) = if k == 0 { (on2(s, 0.0, g), i) } else { (i, on2(s, s.l, g)) };
            let t = edge(p, q);
            let out = -g; // of the face of the base, seen from the glass
            self.sq(&t, "Lobby", 0.0, t.l, 0.0, z, z + 4.1);
            self.sq(&t, if self.m.mid() { "Glass" } else { "Bay~" }, 0.0, t.l, 0.0, z + 4.1, bz);
            // the stone ends in a clean return
            let (u, d) = if k == 0 { (0.0, 1.0) } else { (s.l, -1.0) };
            let (a, b) = if d > 0.0 { (on(s, u, 0.0, z), on(s, u, g, z)) } else { (on(s, u, g, z), on(s, u, 0.0, z)) };
            self.m.quad("Stone", a, b, [b[0], b[1], bz + 0.2], [a[0], a[1], bz + 0.2]);
            for f in 2..self.fb { let h = f as f64 * FL; if self.m.mid() { self.sq(&t, "Span", 0.0, t.l, 0.08, h - 0.4, h + 0.4) } }
            // fins on the lines of the tower, a bar between each two
            let off = if k == 0 { 0.0 } else { -g }; // (the glass on the east starts that much further on)
            let w = self.fw * 0.5;
            let mut l = vec![0.0];
            l.extend(&lines[k]);
            l.push(s.l);
            for u in &lines[k] { self.keep(|b| b.bar(&t, "Fin", u - off - w, u - off + w, 0.0, out, z, bz - 0.95, "bkt")) }
            // the doors stand next to the corner, one to each street
            let (a, b) = if k == 0 { (l[l.len() - 2] + w, s.l - 0.8) } else { (0.8, l[1] - w) };
            let c = (a + b) / 2.0;
            if self.m.near() {
                for q in l.windows(2) { let u = (q[0] + q[1]) / 2.0; if u - q[0] > 0.8 { self.bar(&t, "Metal", u - off - 0.05, u - off + 0.05, 0.0, 0.14, if (u - c).abs() < 1.2 { z + 4.1 } else { z }, bz, "bkt") } }
                self.door(s, c, g);
            }
            let d = on(s, c, 0.0, 0.0);
            if k == 0 { self.info.doors.insert(0, [d[0], d[1]]) } else { self.info.doors.push([d[0], d[1]]) }
        }
        let k = 0.8; // the corner post
        self.keep(|b| b.m.bx("Fin", r[2] - k, r[1], z, r[2], r[1] + k, bz - 0.95, "bt"));
        let p = [[r[0], r[1]], c, [r[2], r[3]]];
        self.strip("Blade", &offset(&p, -0.08), &offset(&p, 0.5), &[bz - 1.0; 3], &[bz + 0.75; 3], "Inner", false);
        self.strip("Edge", &offset(&p, -0.2), &offset(&p, 0.6), &[bz + 0.75; 3], &[bz + 1.1; 3], "Edge", false);
        // the canopy, one plate round the corner
        let (o, zc) = (1.45, z + 4.1);
        self.keep(|b| {
            b.m.bx("Metal", r[0] + 0.1, r[1] - o, zc, r[2] + o, r[1] + 0.3, zc + 0.42, "");
            b.m.bx("Metal", r[2] - 0.3, r[1] + 0.3, zc, r[2] + o, r[3] - 0.1, zc + 0.42, "f");
        });
        if self.m.near() {
            self.m.bx("Lamp", r[0] + 0.5, r[1] - o + 0.35, zc - 0.04, r[2] + o - 0.35, r[1] - 0.3, zc + 0.02, "t");
            self.m.bx("Lamp", r[2] + 0.3, r[1], zc - 0.04, r[2] + o - 0.35, r[3] - 0.5, zc + 0.02, "t");
        }
    }
    /// a tall window of the hall on a stone sill
    fn hall(&mut self, s: &Edge, u0: f64, u1: f64, zt: f64, k: usize) {
        if self.m.l == 2 { return }
        let (z, g) = (self.pz, -1.0);
        if self.m.near() { self.bar(s, "Stone", u0, u1, g, -0.5, z, z + 0.7, "bklr") } else { self.sq(s, "Stone", u0, u1, -0.5, z, z + 0.7) }
        self.upper(s, u0, u1, z + 0.6, zt);
        if self.m.near() { self.bar(s, "Metal", u0, u1, g, g + 0.3, z + 4.1, z + 4.45, "klr") } else if k < 2 { self.sq(s, "Metal", u0, u1, g + 0.3, z + 4.1, z + 4.45) }
    }
    /// glass with slim bars, and a band where a floor goes across
    fn upper(&mut self, s: &Edge, u0: f64, u1: f64, z0: f64, zt: f64) {
        let g = -1.0;
        self.sq(s, "Glass", u0, u1, g, z0, zt);
        let n = ro((u1 - u0) / 1.7).max(1);
        if self.m.near() { for t in 1..n { let u = u0 + (u1 - u0) * t as f64 / n as f64; self.bar(s, "Metal", u - 0.06, u + 0.06, g, g + 0.18, z0, zt, "bkt") } }
        for f in 2..self.fb { let h = f as f64 * FL; if h > z0 + 1.0 && h < zt - 1.0 { if self.m.near() { self.bar(s, "Metal", u0, u1, g, g + 0.12, h - 0.3, h + 0.3, "klr") } else { self.sq(s, "Metal", u0, u1, g + 0.1, h - 0.3, h + 0.3) } } }
    }
    /// a pair of glass doors in a metal frame, before a pane that lies at g
    fn door(&mut self, s: &Edge, c: f64, g: f64) {
        let z = self.pz;
        self.sq(s, "Glass", c - 0.95, c + 0.95, g + 0.2, z + 0.06, z + 2.7);
        for (a, b) in [(-1.07, -0.95), (0.95, 1.07)] { self.bar(s, "Metal", c + a, c + b, g, g + 0.3, z, z + 2.82, "bk") }
        self.bar(s, "Metal", c - 1.07, c + 1.07, g, g + 0.3, z + 2.7, z + 2.85, "k");
        self.bar(s, "Metal", c - 0.05, c + 0.05, g + 0.18, g + 0.28, z, z + 2.7, "bkt");
        self.bar(s, "Stone", c - 1.15, c + 1.15, g + 0.1, g + 0.9, z, z + 0.05, "bk");
        for t in [-0.2, 0.2] { self.bar(s, "Edge", c + t - 0.03, c + t + 0.03, g + 0.24, g + 0.36, z + 0.8, z + 1.8, "") }
    }
    /// The way in: a lit hall seen through the opening, doors, and over them, between shops, a canopy.
    fn entrance(&mut self, s: &Edge, u0: f64, u1: f64, zt: f64, k: usize, canopy: bool) {
        let (z, g, c) = (self.pz, -1.0, (u0 + u1) / 2.0);
        let d = on(s, c, -0.5, 0.0);
        if k == 0 { self.info.doors.insert(0, [d[0], d[1]]) } else { self.info.doors.push([d[0], d[1]]) }
        if self.m.l == 2 {
            self.sq(s, "Lobby", u0 + 0.1, u1 - 0.1, 0.06, z, z + 3.4);
            if canopy { self.keep(|b| b.bar(s, "Metal", u0 + 0.05, u1 - 0.05, 0.06, 1.4, z + 3.4, z + 3.75, "k")) }
            return
        }
        self.sq(s, "Lobby", u0, u1, g, z, z + 4.1);
        self.upper(s, u0, u1, z + 4.4, zt);
        self.bar(s, "Metal", u0, u1, g, g + 0.3, z + 4.1, z + 4.45, "klr");
        let n = ro((u1 - u0) / 1.3).max(2);
        if self.m.near() {
            for t in 0..=n { let u = u0 + (u1 - u0) * t as f64 / n as f64; if (u - c).abs() > 1.1 { self.bar(s, "Metal", u - 0.05, u + 0.05, g, g + 0.16, z, z + 4.1, "bkt") } }
            self.door(s, c, g);
        }
        if canopy { self.bar(s, "Metal", u0 + 0.05, u1 - 0.05, g, 1.4, z + 3.4, z + 3.75, "k"); if self.m.near() { self.bar(s, "Lamp", u0 + 0.4, u1 - 0.4, 0.2, 1.1, z + 3.36, z + 3.41, "t") } }
    }
    /// A shop between two piers: stall riser, panes, a recessed door, a sloping awning with the name board over it.
    fn shop(&mut self, s: &Edge, u0: f64, u1: f64, zt: f64, k: usize, i: usize) {
        let (z, g, w) = (self.pz, -0.85, u1 - u0);
        let c = if w < 3.4 { (u0 + u1) / 2.0 } else if (i + k) % 2 == 0 { u0 + 1.35 } else { u1 - 1.35 };
        let d = on(s, c, g + 0.4, 0.0);
        self.info.doors.push([d[0], d[1]]);
        let (a, b, zb) = (u0 + 0.15, u1 - 0.15, z + 3.65);
        if b - a > 1.6 { let q = on(s, (a + b) / 2.0, 0.06, zb + 0.45); self.info.boards.push(Board { x: q[0], y: q[1], z: q[2], face: s.o[1].atan2(s.o[0]), w: b - a, h: 0.8 }) }
        let awn = if (i + k + self.n as usize) % 3 == 0 { "AwnB" } else { "AwnA" };
        let (za, zf, out) = (z + 3.55, z + 2.95, 1.25);
        if self.m.l < 2 {
            self.sq(s, "Glass", u0, u1, g, z + 0.5, zb);
            self.bar(s, "Metal", u0, u1, g - 0.05, g + 0.14, z, z + 0.5, "bklr");
            let n = ro(w / 1.6).max(2);
            if self.m.near() {
                for t in 1..n { let u = u0 + w * t as f64 / n as f64; if (u - c).abs() > 1.15 { self.bar(s, "Metal", u - 0.05, u + 0.05, g, g + 0.14, z + 0.5, zb, "bkt") } }
                self.sq(s, "Lobby", c - 0.95, c + 0.95, g + 0.15, z, z + 2.7);
                self.door(s, c, g);
            }
            self.bar(s, "Metal", u0, u1, -1.0, -0.08, zb, zb + 0.95, "klr");
            self.upper(s, u0, u1, zb + 0.95, zt);
        }
        let skip = self.m.pick("bk", "bk", "bklr"); self.keep(|q| q.bar(s, "Board", a, b, -0.09, 0.05, zb + 0.05, zb + 0.87, skip));
        // cloth on a frame: its upper side, its lower side and its cheeks
        let (p, q) = (on(s, a, 0.04, za), on(s, b, 0.04, za));
        let (e, f) = (on(s, a, out, zf), on(s, b, out, zf));
        self.m.quad(awn, e, f, q, p);
        if self.m.l == 2 { return }
        let dn = [0.0, 0.0, -0.05];
        self.m.quad(awn, add(p, dn), add(q, dn), add(f, dn), add(e, dn));
        let low = [0.0, 0.0, -0.28];
        self.m.quad(awn, add(e, low), add(f, low), f, e);
        self.m.quad(awn, add(f, low), add(e, low), e, f);
        for (a, b) in [(e, p), (p, e), (q, f), (f, q)] { self.m.poly(awn, &[a, b, if a[2] > b[2] { [a[0], a[1], zf] } else { [b[0], b[1], zf] }]) }
    }
    /// THE CORNER ARCADE. The piers of the base stand on round the corner without glass between them; behind them runs a covered
    /// walk as deep as a bay, with the lit hall and its doors along it.
    fn arcade(&mut self, r: R4) {
        let (z, zt, dp) = (self.pz, self.head(), 1.0 + cl(self.bx.min(self.by), 2.2, 3.8));
        self.under("Soffit", &ring([r[0], r[1] + 1.0, r[2] - 1.0, r[3]]), zt + 0.3);
        let (a, e) = ([r[0], r[1] + 0.9], [r[2] - 0.9, r[3]]);
        // where the corner is small the walk takes all of it
        let p = if r[2] - dp - r[0] < 2.6 || r[3] - r[1] - dp < 2.6 { vec![a, [r[0], r[3]], e] } else { vec![a, [r[0], r[1] + dp], [r[2] - dp, r[1] + dp], [r[2] - dp, r[3]], e] };
        for (i, q) in p.windows(2).enumerate() {
            let s = edge(q[0], q[1]);
            let end = i == 0 || i + 2 == p.len(); // (the short returns)
            if end && p.len() > 3 { self.sq(&s, "Stone", 0.0, s.l, 0.0, z, zt + 0.3); continue }
            self.sq(&s, "Lobby", 0.0, s.l, 0.0, z, z + 4.1);
            self.sq(&s, if self.m.mid() { "Glass" } else { "Dark" }, 0.0, s.l, 0.0, z + 4.1, zt + 0.3);
            let c = s.l * 0.5;
            let d = on(&s, c, 0.4, 0.0);
            self.info.doors.insert(if self.info.doors.is_empty() || s.o[1] < -0.5 { 0 } else { 1 }, [d[0], d[1]]);
            if !self.m.mid() { continue }
            self.bar(&s, "Metal", 0.0, s.l, 0.0, 0.3, z + 4.1, z + 4.5, "klr");
            let n = ro(s.l / 1.6).max(2);
            if !self.m.near() { continue }
            for t in 0..=n { let u = s.l * t as f64 / n as f64; if (u - c).abs() > 1.15 { self.bar(&s, "Metal", u - 0.06, u + 0.06, 0.0, 0.16, z, zt + 0.3, "bkt") } else { self.bar(&s, "Metal", u - 0.06, u + 0.06, 0.0, 0.16, z + 4.1, zt + 0.3, "bkt") } }
            self.door(&s, c, 0.0);
        }
        if self.m.near() { for (x0, y0, x1, y1) in [(r[0] + 0.8, r[1] + dp * 0.5 + 0.3, r[2] - 1.4, r[1] + dp * 0.5 + 0.7), (r[2] - dp * 0.5 - 0.7, r[1] + dp * 0.5 + 1.0, r[2] - dp * 0.5 - 0.3, r[3] - 0.8)] { if x1 > x0 && y1 > y0 { self.under("Lamp", &ring([x0, y0, x1, y1]), zt + 0.27) } } }
    }
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let (w, d, n) = (lot.w, lot.d, lot.floors as i64);
    m.soft = vec!["Green".into()];
    let fb = if n < 8 { 2 } else if n < 20 { 3 } else if n < 36 { 4 } else if n < 60 { 5 } else { 7 }.min(n - 2).max(1);
    let s = w.min(d);
    let b = [-w / 2.0 + 0.45, -d / 2.0 + 0.45, w / 2.0 - 0.45, d / 2.0 - 0.45];
    // (a step of a player's own building that stands on another has no base)
    let t = inset(b, if lot.raised { 0.0 } else { cl(s * 0.052, 0.8, 1.9) });
    let aim = 3.1 + cl((s - 18.0) * 0.022, 0.0, 0.7) + cl((n as f64 - 32.0) * 0.014, 0.0, 0.6);
    let (tw, td) = (t[2] - t[0], t[3] - t[1]);
    let (nx, ny) = (ro(tw / aim).max(3), ro(td / aim).max(3));
    let mut b = B {
        m, w, d, n, ground: lot.ground, fb, bz: fb as f64 * FL, pz: 0.15, b, t, nx, ny, bx: tw / nx as f64, by: td / ny as f64,
        big: Default::default(), fw: 0.46 + cl((s - 20.0) * 0.006, 0.0, 0.14), gr: if n < 18 { 2 } else if n < 44 { 3 } else if n < 64 { 4 } else { 5 }, area: 0.0, under: lot.under, info: Info::default(),
    };
    let c = if lot.shape == 2 { 0 } else { b.cut() };
    b.big = [strong(nx - 2 * c, tw).iter().map(|i| b.x(i + c)).collect(), strong(ny - 2 * c, td).iter().map(|i| b.y(i + c)).collect()];
    match lot.shape { 1 => b.folded(), 2 => b.slanted(), _ => b.faceted() }
    if !lot.raised { b.base() }
    b.info.area = b.area + fb as f64 * (b.b[2] - b.b[0]) * (b.b[3] - b.b[1]);
    b.info.pave = b.pz;
    b.info.foot = crate::Foot { floors: b.fb as u32, z: b.bz, each: FL };
    b.info.eaves = n as f64 * FL;
    b.info
}
