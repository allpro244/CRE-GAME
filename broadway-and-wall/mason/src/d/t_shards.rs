//! TAPERED GLASS, after One Vanderbilt, East 42nd Street, New York (KPF, 2020): one glass tower whose four sides lean in a
//! little, a band of pale terracotta at every floor, a top like a wedge with its ridge near the back, and on a tall one the
//! same slant once more lower down in front. The slants are the wall itself, bent. On the street a high glass hall under a
//! terracotta soffit that rises to the corner. One shape, one street level; as a wing (`Lot::under`) the same hall and the
//! same wall, straight up to a flat roof.
use crate::kit::*;
use crate::mesh::*;
use crate::{Info, Lot};

const GH: f64 = 5.4;
const FL: f64 = 3.55;
/// the floors the hall on the street is high: the same in the smallest and the tallest, and in a wing
const HALL: i32 = 3;
/// the terracotta band of a floor: from how far under it to how far over it
const BAND: V2 = [-0.34, 0.34];
/// how far the hall's glass stands back
const BACK: f64 = 1.0;

/// The body: half its plan at the foot, how far each side leans in from `zb` to `zh`, and its front and its back as seen from
/// the side: how far north they stand at each height, slants and all. The two meet in the ridge.
struct Body { x: f64, y: f64, lean: f64, zb: f64, zh: f64, front: Vec<V2>, back: Vec<V2> }
/// where a line of (height, place) pairs is at this height
fn along(line: &[V2], z: f64) -> f64 {
    for q in line.windows(2) { if z <= q[1][0] + 1e-9 { return q[0][1] + (q[1][1] - q[0][1]) * (z - q[0][0]) / (q[1][0] - q[0][0]).max(1e-9) } }
    line[line.len() - 1][1]
}
impl Body {
    fn inn(&self, z: f64) -> f64 { self.lean * (z - self.zb) / (self.zh - self.zb) }
    fn x(&self, z: f64) -> f64 { self.x - self.inn(z) }
    fn y(&self, z: f64) -> f64 { self.y - self.inn(z) }
    fn south(&self, z: f64) -> f64 { along(&self.front, z) }
    fn north(&self, z: f64) -> f64 { along(&self.back, z) }
}
/// One face: which way it looks (0 south, 1 east, 2 north, 3 west), its panes across, and the number of its first one. The
/// south and the north one go on over the slants; the other two are cut off along them.
#[derive(Clone, Copy)]
struct Face { side: usize, n: usize, first: usize }
impl Face {
    /// the line that this face follows, for the south and the north one
    fn line<'a>(&self, b: &'a Body) -> Option<&'a [V2]> { match self.side { 0 => Some(&b.front), 2 => Some(&b.back), _ => None } }
    /// its two ends at a height, left and right as seen from outside; `whole`: an east or west one without the slants
    fn ends(&self, b: &Body, z: f64, whole: bool) -> [V2; 2] {
        let (x, y, s, n) = (b.x(z), b.y(z), b.south(z), b.north(z));
        let (s, n) = if whole { (-y, y) } else { (s, n) };
        match self.side { 0 => [[-x, b.south(z)], [x, b.south(z)]], 1 => [[x, s], [x, n]], 2 => [[x, b.north(z)], [-x, b.north(z)]], _ => [[-x, n], [-x, s]] }
    }
    /// which way it looks at a height: out, and up on a slant
    fn o(&self, b: &Body, z: f64) -> V3 {
        let o = [[0.0, -1.0], [1.0, 0.0], [0.0, 1.0], [-1.0, 0.0]][self.side];
        let Some(l) = self.line(b) else { return [o[0], o[1], 0.0] };
        let (i, z) = (l.len() - 2, z + 1e-6);
        let q = l.windows(2).find(|q| z <= q[1][0]).unwrap_or(&l[i..]);
        let (up, run) = (q[1][0] - q[0][0], (q[1][1] - q[0][1]).abs());
        let s = up / up.hypot(run);
        // (a wall that only leans in a little looks straight out)
        if s > 0.99 { [o[0], o[1], 0.0] } else { [o[0] * s, o[1] * s, run / up.hypot(run)] }
    }
    fn at(&self, b: &Body, t: f64, z: f64, out: f64) -> V3 { self.by(b, t, z, out, self.o(b, z)) }
    fn by(&self, b: &Body, t: f64, z: f64, out: f64, o: V3) -> V3 { let e = self.ends(b, z, true); let p = lerp2(e[0], e[1], t); [p[0] + o[0] * out, p[1] + o[1] * out, z + o[2] * out] }
    /// how far along the whole face its two ends are at a height (0 to 1)
    fn cut(&self, b: &Body, z: f64) -> V2 {
        let (w, e) = (self.ends(b, z, true), self.ends(b, z, false));
        let l = (w[1][0] - w[0][0]).hypot(w[1][1] - w[0][1]);
        let f = |p: V2| (p[0] - w[0][0]).hypot(p[1] - w[0][1]) / l;
        [f(e[0]), f(e[1])]
    }
    /// up to where the upright at `t` goes: on an east or west face until it meets a slant
    fn top(&self, b: &Body, t: f64, hi: f64) -> f64 {
        if self.line(b).is_some() { return hi }
        let mut zs: Vec<f64> = b.front.iter().chain(&b.back).map(|q| q[0]).filter(|z| *z < hi - 1e-6).collect();
        zs.push(hi);
        zs.sort_by(|a, b| a.total_cmp(b));
        // (the slant in front and the one at the back each for itself, the lower counts)
        let mut top = hi;
        for end in 0..2 {
            let g = |z: f64| { let c = self.cut(b, z); if end == 0 { t - c[0] } else { c[1] - t } };
            for q in zs.windows(2) { let (g0, g1) = (g(q[0]), g(q[1])); if g1 < -1e-6 { top = top.min(if g0 <= 0.0 { q[0] } else { q[0] + (q[1] - q[0]) * g0 / (g0 - g1) }); break } }
        }
        top
    }
}

pub fn build(m: &mut Mesh, lot: Lot) -> Info {
    let n = (lot.floors as i32).max(HALL.min(lot.floors as i32)).max(2);
    let mut k = Kit::new(m, lot, GH, FL);
    k.n = n;
    let (x, y) = (lot.w / 2.0 - 0.5, lot.d / 2.0 - 0.5);
    let zb = k.z(HALL.min(n));
    k.foot(HALL.min(n));
    k.info.eaves = k.z(n);
    let ring = rect(-x, -y, x, y);
    if lot.under {
        hall(&mut k, &ring, zb, [GH - 0.3; 4], 1.5);
        let zh = k.z(n) + 1.0;
        let up = |y: f64| vec![[zb, y], [zh.max(zb + 1.0), y]];
        let b = Body { x, y, lean: 0.0, zb, zh: zh.max(zb + 1.0), front: up(-y), back: up(y) };
        faces(&mut k, &b, zh);
        let top = k.z(n);
        k.roof(&ring, top, 1.0, "Ceramic", "Ceramic", "Roof", false);
        k.area(&ring, n);
        return k.info;
    }
    let (w, h) = (2.0 * x.min(y), k.z(n));
    let slim = h / w;
    // the wedge on top: it rises to a ridge near the back, two thirds as high as the tower is wide, never much of a low one,
    // and falls from there in a short steep slope. Both start where a floor does
    let share = cl(0.06 * slim - 0.02, 0.14, 0.37).min(1.0 - 8.4 / w).max(0.05);
    let lean = share * w / 2.0;
    let rise = cl(1.05 * (2.0 * y - 2.0 * lean), 0.45 * w, 0.78 * w).min(0.155 * h);
    let rows = (rise / FL).round().max(2.0);
    let zl = h + 0.6;
    let zh = zl + rows * FL;
    let mut b = Body { x, y, lean, zb, zh, front: vec![], back: vec![] };
    let ridge = b.y(zh) - cl(0.16 * w, 2.2, 5.0);
    let zr = zh - rows.min(3.0) * FL;
    b.back = vec![[zb, y], [zr, b.y(zr)], [zh, ridge]];
    // the same cut once more, lower down in front, on a tall one: three floors high
    b.front = if n >= 50 && w > 17.0 {
        let step = cl(0.15 * w, 3.5, 6.5).min(0.24 * 2.0 * y);
        let za = k.z(n - (cl(0.95 * w / FL + 3.0, 9.0, 0.26 * n as f64).round() as i32)) + 0.6;
        let zc = za + 3.0 * FL;
        vec![[zb, -y], [za, -b.y(za)], [zc, step - b.y(zc)], [zl, step - b.y(zl)], [zh, ridge]]
    } else { vec![[zb, -y], [zl, -b.y(zl)], [zh, ridge]] };
    // the soffit of the hall rises to the street corner
    let (low, high) = (GH - 0.3, zb - cl(0.05 * w, 1.3, 2.2));
    hall(&mut k, &ring, zb, [low, high, low + (high - low) * 0.35, low], 3.0);
    faces(&mut k, &b, zh);
    // the ridge
    k.beam([-b.x(zh) - 0.1, ridge, zh], [b.x(zh) + 0.1, ridge, zh], 0.25, "Ceramic");
    // its floors, a plate each
    for f in 0..n { let z = k.z(f); let (z, w) = (z.max(zb), f < HALL); k.info.area += if w { 4.0 * x * y } else { 2.0 * b.x(z) * (b.y(z) - b.south(z)) } }
    k.info
}

/// The four walls of the body, up to `top`.
fn faces(k: &mut Kit, b: &Body, top: f64) {
    let count = |l: f64| 2 * (l / 3.0).round().max(1.0) as usize;
    let (nx, ny) = (count(2.0 * b.x), count(2.0 * b.y));
    for (side, n, first) in [(0, nx, 0), (1, ny, nx), (2, nx, nx + ny), (3, ny, 2 * nx + ny)] { skin(k, b, Face { side, n, first }, [b.zb, top]) }
}
/// The glass of one face with a terracotta band a floor and thin uprights, the same on its slants as on its walls.
fn skin(k: &mut Kit, b: &Body, f: Face, [lo, hi]: V2) {
    if hi - lo < 0.2 { return }
    let level = k.m.l;
    let v = |z: f64| 3.55 * if z < GH { z / GH } else { 1.0 + (z - GH) / FL };
    // heights at which the glass is cut into pieces: every floor close up, every few further off, and where the face bends
    let each = k.m.pick(1, 4, 8);
    let first = ((lo - GH) / FL).floor() as i32 + 2;
    let mut cuts: Vec<f64> = vec![lo, hi];
    let mut j = first;
    while GH + FL * (j - 1) as f64 + 0.05 < hi { let z = GH + FL * (j - 1) as f64; if z > lo + 0.05 && j % each == 0 { cuts.push(z) } j += 1 }
    // (where it bends)
    let bends: Vec<f64> = match f.line(b) { Some(l) => l.to_vec(), None => [&b.front[..], &b.back[..]].concat() }.iter().map(|q| q[0]).filter(|z| *z > lo + 0.01 && *z < hi - 0.01).collect();
    cuts.extend(&bends);
    cuts.sort_by(|a, b| a.total_cmp(b));
    cuts.dedup_by(|a, b| (*a - *b).abs() < 1e-6);
    let long = 1.6 * (f.first + f.n + 64) as f64;
    let over = 3.55 * (k.n + 20) as f64;
    let u = |t: f64| 1.6 * (f.first as f64 + 1.0 + t * f.n as f64);
    for q in cuts.windows(2) {
        if q[1] - q[0] < 1e-3 { continue }
        let (a, c) = (f.cut(b, q[0]), f.cut(b, q[1]));
        let p = [f.at(b, a[0], q[0], 0.0), f.at(b, a[1], q[0], 0.0), f.at(b, c[1], q[1], 0.0), f.at(b, c[0], q[1], 0.0)];
        k.m.quad_uv("Glass", p[0], p[1], p[2], p[3], [[u(a[0]), v(q[0])], [u(a[1]), v(q[0])], [u(c[1]), v(q[1])], [u(c[0]), v(q[1])]], [long, over]);
    }
    // a band of terracotta at every floor: its lower edge stands out, so that its face catches the sky
    let mut j = first - 1;
    loop {
        let z = GH + FL * (j - 1) as f64;
        // (as broad on a slant as on a wall)
        let s = { let o = f.o(b, z); o[0].hypot(o[1]) };
        let (y0, y1) = ((z + BAND[0] * s).max(lo), (z + BAND[1] * s).min(hi));
        j += 1;
        if z + BAND[0] > hi { break }
        if y1 - y0 < 0.15 * s { continue }
        let (a, c) = (f.cut(b, y0), f.cut(b, y1));
        if a[1] - a[0] < 0.01 { continue }
        let p = |t: f64, z: f64, e: f64| f.at(b, t, z, e);
        if level > 0 {
            let (e0, e1, mat) = if level == 1 { (0.20, 0.07, "CeramM") } else { (0.10, 0.10, "CeramF") };
            k.m.quad(mat, p(a[0], y0, e0), p(a[1], y0, e0), p(c[1], y1, e1), p(c[0], y1, e1));
            continue;
        }
        // (close up it is made of tiles, one or two panes long, each turned a little against the next)
        let each = if (f.n * k.n as usize) < 2600 { 1 } else { 2 };
        let out = |i: usize| if (i / each) % 2 == 0 { 0.27 } else { 0.13 };
        let l = |t: f64| t * f.n as f64;
        let mut i = (l(a[0]).floor() as usize / each) * each;
        while (i as f64) < l(a[1]) - 1e-6 {
            // its two ends below and above, as far as the face goes there
            let (t0, t1) = (i as f64 / f.n as f64, (i + each) as f64 / f.n as f64);
            let (q0, q1, r0, r1) = (t0.max(a[0]), t1.min(a[1]), t0.max(c[0]).min(c[1]), t1.min(c[1]).max(c[0]));
            let e = |t: f64| out(i) + (out(i + each) - out(i)) * cl((t - t0) / (t1 - t0), 0.0, 1.0);
            let q = [p(q0, y0, e(q0)), p(q1, y0, e(q1)), p(r1, y1, 0.07), p(r0, y1, 0.07)];
            k.m.poly("Ceramic", &[q[0], q[1], q[2]]);
            if r1 - r0 > 1e-6 { k.m.poly("Ceramic", &[q[0], q[2], q[3]]) }
            k.m.quad("Ceramic", p(q0, y0, 0.0), p(q1, y0, 0.0), q[1], q[0]);
            i += each;
        }
        k.m.quad("Ceramic", p(c[0], y1, 0.07), p(c[1], y1, 0.07), p(c[1], y1, 0.0), p(c[0], y1, 0.0));
    }
    // the uprights, a stronger one every fourth pane and at the ends, as high as the face is there; one piece a slant
    let l = if f.side % 2 == 0 { 2.0 * b.x } else { 2.0 * b.y };
    let mut legs = vec![lo];
    if f.line(b).is_some() { legs.extend(&bends) }
    legs.push(hi);
    for (j, leg) in legs.windows(2).enumerate() {
        let (z0, o) = (leg[0], f.o(b, leg[0] + 0.01));
        let slant = o[2] > 0.0;
        for i in 0..=f.n {
            let (t, last) = (i as f64 / f.n as f64, i == 0 || i == f.n);
            let strong = i % 4 == 0 || last;
            // (from the middle distance the three thin ones between two strong ones are one flat line, as broad as the three)
            let three = level == 1 && i % 4 == 2 && !last;
            if level > 0 && !strong && !three || level == 2 && !last { continue }
            // (along a slant the edge is a thin line)
            let (h, out) = if last { if slant { (0.05, 0.20) } else { (0.17, 0.27) } } else if strong { (0.07, 0.34) } else { (if three { 0.105 } else { 0.035 }, 0.12) };
            // (under a slant it ends just below the edge)
            let z1 = f.top(b, t, leg[1]);
            let z1 = if z1 < leg[1] - 0.01 { z1 - 0.2 } else { z1 };
            if z1 - z0 < 0.5 { continue }
            let (h, side, mat) = (h / l, if slant { 0.20 } else { 0.27 } / l, if last { "Ceramic" } else { "Metal" });
            let (t0, t1) = if i == 0 { (-side, h) } else if last { (1.0 - h, 1.0 + side) } else { (t - h, t + h) };
            let p = |t: f64, z: f64, e: f64| f.by(b, t, z, e, o);
            k.m.quad(mat, p(t0, z0, out), p(t1, z0, out), p(t1, z1, out), p(t0, z1, out));
            if three { continue }
            // (its ends, seen from the street and over a parapet)
            if b.lean == 0.0 || level == 0 && f.line(b).is_none() { k.m.quad(mat, p(t0, z1, out), p(t1, z1, out), p(t1, z1, 0.0), p(t0, z1, 0.0)) }
            if level == 0 && j == 0 { k.m.quad(mat, p(t0, z0, 0.0), p(t1, z0, 0.0), p(t1, z0, out), p(t0, z0, out)) }
            // (round a corner the next face's own closes the side; over a step and along a slant there is none)
            let back = if last && j > 0 { -0.25 } else { 0.0 };
            if i > 0 || j > 0 { k.m.quad(mat, p(t0, z0, back), p(t0, z0, out), p(t0, z1, out), p(t0, z1, back)) }
            if i < f.n || j > 0 { k.m.quad(mat, p(t1, z0, out), p(t1, z0, back), p(t1, z1, back), p(t1, z1, out)) }
        }
    }
}
/// The hall: glass set back under a soffit of terracotta, whose lower edge is `low` high at each corner (south west, south
/// east, north east, north west), an entrance twice `half` wide in the middle of both street fronts.
fn hall(k: &mut Kit, ring: &[V2], top: f64, low: [f64; 4], half: f64) {
    let ss = sides(ring);
    let r = ring[2];
    let inner = sides(&rect(BACK - r[0], BACK - r[1], r[0] - BACK, r[1] - BACK));
    let out = 0.16;
    for (i, s) in ss.iter().enumerate() {
        let (g, z0, z1) = (&inner[i], low[i], low[(i + 1) % 4]);
        let edge = |u: f64| z0 + (z1 - z0) * cl(u / s.l, 0.0, 1.0);
        // the glass, its bars and its piers
        let most = z0.max(z1) + 0.02;
        let half = half.min(g.l * 0.35);
        let n = (g.l / 1.9).round().max(2.0) as usize;
        let long = 1.6 * (n + 64) as f64;
        k.m.quad_uv("Lobby", g.at(0.0, 0.0, 0.0), g.at(g.l, 0.0, 0.0), g.at(g.l, 0.0, most), g.at(0.0, 0.0, most), [[1.6, 0.0], [1.6 * (n + 1) as f64, 0.0], [1.6 * (n + 1) as f64, most * FL / GH], [1.6, most * FL / GH]], [long, 3.55 * (k.n + 6) as f64]);
        let way = if s.street() { Some(g.l / 2.0) } else { None };
        for j in 0..=n {
            let u = g.l * j as f64 / n as f64;
            let pier = j % 4 == 0 || j == n;
            if !pier && !k.m.near() || way.is_some_and(|w| (u - w).abs() < half + 0.3) { continue }
            let h = if pier { 0.26 } else { 0.05 };
            let y = edge(u + BACK) + 0.02;
            if k.m.mid() { k.bx(g, if pier { "Pier" } else { "Metal" }, [(u - h).max(0.0), (u + h).min(g.l)], [0.0, if pier { 0.42 } else { 0.14 }], [0.0, y], "kbt") } else { k.quad(g, "Pier", [(u - h).max(0.0), (u + h).min(g.l)], [0.0, y], 0.05) }
        }
        if k.m.mid() { k.bx(g, "Metal", [0.0, g.l], [0.0, 0.10], [GH - 1.35, GH - 1.15], "kb"); k.bx(g, "Pier", [0.0, g.l], [0.0, 0.12], [0.0, 0.22], "kb") }
        if let Some(w) = way { gate(k, g, w, half) }
        // the terracotta over it: its face, with a joint a row, and its underside
        let (a, b) = (s.u0(out), s.u1(out));
        k.m.quad("Ceramic", s.at(a, out, z0), s.at(b, out, z1), s.at(b, out, top), s.at(a, out, top));
        k.m.quad("Ceramic", g.at(0.0, 0.0, z0), g.at(g.l, 0.0, z1), s.at(b, out, z1), s.at(a, out, z0));
        k.strip(s, "Ceramic", None, -0.05, out, top, true);
        if k.m.near() {
            let row = 0.78;
            let mut y = top - row;
            while y > z0.min(z1) + 0.12 {
                // (only as far as the slanted edge goes)
                let meet = if (z1 - z0).abs() < 0.01 { None } else { Some(cl((y - 0.06 - z0) / (z1 - z0), 0.0, 1.0) * s.l) };
                let c = match meet { None => [a, b], Some(u) => if z1 > z0 { [a, if u >= s.l { b } else { u }] } else { [if u <= 0.0 { a } else { u }, b] } };
                k.quad(s, "Joint", c, [y - 0.035, y + 0.035], out + 0.006);
                y -= row;
            }
            let n = (s.l / 3.0).round().max(1.0) as usize;
            for j in 1..n { let u = s.l * j as f64 / n as f64; k.quad(s, "Joint", [u - 0.02, u + 0.02], [edge(u) + 0.02, top], out + 0.006) }
        }
    }
}
/// The entrance: a metal frame 5 m high in front of the hall's glass, a row of doors under tall panes, and a flat canopy that
/// reaches over the pavement.
fn gate(k: &mut Kit, s: &Side, c: f64, half: f64) {
    let (a, b, top, door, t) = (c - half, c + half, GH - 0.42, 3.0, 0.26);
    let n = ((half - t) / 0.92).round().max(1.0) as usize;
    let one = 2.0 * (half - t) / n as f64;
    for u in [[a, a + t], [b - t, b]] { k.bx(s, "Metal", u, [0.0, 0.55], [0.0, top], "kbt") }
    k.bx(s, "Metal", [a, b], [0.0, 0.55], [top - 0.42, top], "k");
    k.door(s, [a + t, b - t], 0.0, door, 0.30, "Metal", "Lobby", 2 * n);
    k.quad(s, "Metal", [a + t, b - t], [door, top - 0.42], 0.26);
    for i in 0..n { let u = a + t + one * i as f64; k.pane(s, "Lobby", [u + 0.08, u + one - 0.08], [door + 0.14, top - 0.5], 0.28, 0.0) }
    let out = if half > 2.0 { 2.4 } else { 1.7 };
    k.bx(s, "Ceramic", [a - 0.45, b + 0.45], [0.0, out], [top - 0.32, top - 0.06], "k");
}
