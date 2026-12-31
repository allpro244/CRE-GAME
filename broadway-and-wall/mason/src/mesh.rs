//! The drawing board every design builds on. Plan x, y in metres, z up; the players look from the south east, so a
//! design finishes its south (-y) and east (+x) fronts best.
//!
//! LEVELS OF DETAIL. A design is built three times: near (0), middle (1, from about 400 m) and far (2, from about
//! 1 km). Boxes and prisms leave by themselves once their second-largest side is under what a pixel can show at that
//! level (`THIN`). Anything else (surfaces, curves, repeated bars that would leave a hole) a design handles itself with
//! `m.l`. At level 0, pieces under `FINE` go to a list of their own that is drawn only close up and casts no shadow.
use std::f64::consts::PI;

pub type V2 = [f64; 2];
pub type V3 = [f64; 3];

/// Second-largest side, in metres, a box or prism needs to be drawn at each level.
pub const THIN: [f64; 3] = [0.0, 0.20, 0.55];
/// At the near level, pieces thinner than this are drawn only close up.
pub const FINE: f64 = 0.115;

pub fn add(a: V3, b: V3) -> V3 { [a[0] + b[0], a[1] + b[1], a[2] + b[2]] }
pub fn sub(a: V3, b: V3) -> V3 { [a[0] - b[0], a[1] - b[1], a[2] - b[2]] }
pub fn mul(a: V3, s: f64) -> V3 { [a[0] * s, a[1] * s, a[2] * s] }
pub fn dot(a: V3, b: V3) -> f64 { a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }
pub fn cross(a: V3, b: V3) -> V3 { [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] }
pub fn norm(a: V3) -> V3 { let l = dot(a, a).sqrt(); mul(a, 1.0 / if l == 0.0 { 1.0 } else { l }) }
pub fn lerp(a: V3, b: V3, t: f64) -> V3 { [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t] }
pub fn lerp2(a: V2, b: V2, t: f64) -> V2 { [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] }
pub fn smooth(t: f64) -> f64 { let t = t.clamp(0.0, 1.0); t * t * (3.0 - 2.0 * t) }
/// A clamp that never panics (f64::clamp does when lo > hi): max(lo, min(hi, v)), as the design notes write it.
pub fn cl(v: f64, lo: f64, hi: f64) -> f64 { lo.max(hi.min(v)) }
pub fn at(p: V2, z: f64) -> V3 { [p[0], p[1], z] }
/// Python's round(): halves go to the even neighbour.
pub fn round_even(x: f64) -> f64 { let r = x.round(); if (x - x.trunc()).abs() == 0.5 { 2.0 * (x / 2.0).round() } else { r } }

pub fn rect(x0: f64, y0: f64, x1: f64, y1: f64) -> Vec<V2> { vec![[x0, y0], [x1, y0], [x1, y1], [x0, y1]] }
/// One wall of a counter-clockwise ring: its start, its direction, its outward normal, its length.
#[derive(Clone, Copy, Debug)]
pub struct Edge { pub a: V2, pub d: V2, pub o: V2, pub l: f64 }
pub fn edges(pts: &[V2]) -> Vec<Edge> {
    let n = pts.len();
    (0..n).filter_map(|i| {
        let (a, b) = (pts[i], pts[(i + 1) % n]);
        let l = (b[0] - a[0]).hypot(b[1] - a[1]);
        if l < 1e-4 { return None; }
        let d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
        Some(Edge { a, d, o: [d[1], -d[0]], l })
    }).collect()
}
/// A regular ring of n points, turned by k steps.
pub fn ngon(x: f64, y: f64, r: f64, n: usize, k: f64) -> Vec<V2> {
    (0..n).map(|i| { let t = 2.0 * PI * (i as f64 + k) / n as f64; [x + t.cos() * r, y + t.sin() * r] }).collect()
}

/// One flat face: which material, which corners, and for glass the measures the game's own wall shader reads.
#[derive(Clone, Copy)]
pub struct Poly { pub mat: u8, pub fine: bool, pub first: u32, pub n: u32, pub uv2: [f32; 2] }

#[derive(Default)]
pub struct Mesh {
    /// level of detail being built: 0 near, 1 middle, 2 far
    pub l: u8,
    pub mats: Vec<String>,
    pub polys: Vec<Poly>,
    pub pts: Vec<V3>,
    pub uv: Vec<V2>,
    /// everything added while this is true is drawn only close up (near level)
    pub fine: bool,
    /// materials whose faces are welded and shaded round (planting)
    pub soft: Vec<String>,
    /// glass with a shop (false) or a lobby (true) behind it (mats::halls), and how wide and deep the lot is
    halls: Vec<(String, bool)>,
    size: V2,
    hall: u32,
    last: (usize, u8),
}

impl Mesh {
    pub fn new(l: u8) -> Mesh { Mesh { l, last: (0, 255), ..Default::default() } }
    /// The mesh design `key` is built into on a lot this wide and deep.
    pub fn of(key: &str, l: u8, w: f64, d: f64) -> Mesh { Mesh { halls: crate::mats::halls(key), size: [w, d], ..Mesh::new(l) } }
    /// near level only / near and middle levels
    pub fn near(&self) -> bool { self.l == 0 }
    pub fn mid(&self) -> bool { self.l <= 1 }
    /// a number for each level, for counts of segments and the like
    pub fn pick<T>(&self, near: T, mid: T, far: T) -> T { match self.l { 0 => near, 1 => mid, _ => far } }
    /// the pieces `f` adds are drawn only close up; at the other levels they are left out
    pub fn close_up(&mut self, f: impl FnOnce(&mut Mesh)) {
        if self.l > 0 { return; }
        let was = std::mem::replace(&mut self.fine, true);
        f(self);
        self.fine = was;
    }
    pub fn mat(&mut self, name: &str) -> u8 {
        if self.last.0 == name.as_ptr() as usize && self.last.1 != 255 && self.mats[self.last.1 as usize] == name { return self.last.1; }
        let i = match self.mats.iter().position(|m| m == name) {
            Some(i) => i,
            None => { self.mats.push(name.to_string()); self.mats.len() - 1 }
        } as u8;
        self.last = (name.as_ptr() as usize, i);
        i
    }
    /// The measures of a sheet of glass with a shop or a lobby behind it, whoever draws it: metres along the room and up from
    /// its floor, and how long it is with 64 times its number and how high it is (walls.gdshader hall_pane). A shop is as wide as
    /// its window; the windows of one front of a lobby look into one hall. None for glass that lies flat.
    fn room(&mut self, pts: &[V3], lobby: bool) -> Option<(Vec<V2>, V2)> {
        let n = crate::out::normal(pts);
        if n[2].abs() > 0.5 { return None }
        let l = n[0].hypot(n[1]);
        let along = |p: &V3| (p[1] * n[0] - p[0] * n[1]) / l;
        let (mut u, mut z) = ([f64::MAX, f64::MIN], [f64::MAX, f64::MIN]);
        for p in pts { let a = along(p); u = [u[0].min(a), u[1].max(a)]; z = [z[0].min(p[2]), z[1].max(p[2])] }
        let floor = if z[0] < 3.0 { 0.0 } else { z[0] - 0.4 };
        let (from, long) = if lobby { (0.0, if n[0].abs() > n[1].abs() { self.size[1] } else { self.size[0] }) } else { (u[0], u[1] - u[0]) };
        if !lobby { self.hall += 1 }
        let room = if lobby { 1 } else { 2 + self.hall % 900 };
        Some((pts.iter().map(|p| [along(p) - from, p[2] - floor]).collect(), [long.max(0.6), 64.0 * room as f64 + (z[1] - floor + 0.1).clamp(3.0, 40.0)]))
    }
    fn face(&mut self, mat: &str, pts: &[V3], uv: Option<&[V2]>, uv2: V2, fine: bool) {
        if pts.len() < 3 { return; }
        let own;
        let (uv, uv2) = match self.halls.iter().find(|h| h.0 == mat).map(|h| h.1).and_then(|lobby| self.room(pts, lobby)) { Some((u, s)) => { own = u; (Some(&own[..]), s) } None => (uv, uv2) };
        let mat = self.mat(mat);
        self.polys.push(Poly { mat, fine: fine || self.fine, first: self.pts.len() as u32, n: pts.len() as u32, uv2: [uv2[0] as f32, uv2[1] as f32] });
        self.pts.extend_from_slice(pts);
        match uv { Some(u) => self.uv.extend_from_slice(u), None => self.uv.extend(pts.iter().map(|p| [p[0], p[2]])) }
    }
    /// A flat face, corners counter-clockwise seen from outside.
    pub fn poly(&mut self, mat: &str, pts: &[V3]) { self.face(mat, pts, None, [0.0; 2], false) }
    /// The same with its measures: uv in metres (along the wall, height), uv2 = (wall length, wall top).
    pub fn poly_uv(&mut self, mat: &str, pts: &[V3], uv: &[V2], uv2: V2) { self.face(mat, pts, Some(uv), uv2, false) }
    pub fn quad(&mut self, mat: &str, a: V3, b: V3, c: V3, d: V3) { self.face(mat, &[a, b, c, d], None, [0.0; 2], false) }
    pub fn quad_uv(&mut self, mat: &str, a: V3, b: V3, c: V3, d: V3, uv: [V2; 4], uv2: V2) { self.face(mat, &[a, b, c, d], Some(&uv), uv2, false) }
    /// Flat glass between plan points a and b (outside on the right hand going a to b), pushed in by `inset`.
    #[allow(clippy::too_many_arguments)]
    pub fn glass(&mut self, mat: &str, a: V2, b: V2, z0: f64, z1: f64, top: f64, inset: f64, u0: f64, length: Option<f64>) {
        let l = (b[0] - a[0]).hypot(b[1] - a[1]);
        let d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
        let o = [d[1], -d[0]];
        let (p, q) = ([a[0] - o[0] * inset, a[1] - o[1] * inset], [b[0] - o[0] * inset, b[1] - o[1] * inset]);
        self.quad_uv(mat, at(p, z0), at(q, z0), at(q, z1), at(p, z1), [[u0, z0], [u0 + l, z0], [u0 + l, z1], [u0, z1]], [length.filter(|x| *x != 0.0).unwrap_or(l), top]);
    }
    /// A box: o the centre of its bottom face; ax, ay, az unit axes (right handed); w along ax, d along ay, h along az.
    /// `skip` leaves faces out: b bottom, t top, l left, r right, f front (-ay), k back.
    #[allow(clippy::too_many_arguments)]
    pub fn obox(&mut self, mat: &str, o: V3, ax: V3, ay: V3, az: V3, w: f64, d: f64, h: f64, skip: &str) {
        let mut s = [w.abs(), d.abs(), h.abs()];
        s.sort_by(|a, b| a.partial_cmp(b).unwrap());
        if s[1] < THIN[self.l as usize] { return; }
        let fine = self.l == 0 && s[1] < FINE;
        let (x, y, z) = (mul(ax, w / 2.0), mul(ay, d / 2.0), mul(az, h));
        let (p, q, r, t) = (sub(sub(o, x), y), sub(add(o, x), y), add(add(o, x), y), add(sub(o, x), y));
        let (a, b, c, e) = (add(p, z), add(q, z), add(r, z), add(t, z));
        let has = |k: char| !skip.contains(k);
        let f = |m: &mut Mesh, k: [V3; 4], u: f64, v: f64| m.face(mat, &k, Some(&[[0.0, 0.0], [u, 0.0], [u, v], [0.0, v]]), [0.0; 2], fine);
        if has('f') { f(self, [p, q, b, a], w, h) }
        if has('r') { f(self, [q, r, c, b], d, h) }
        if has('k') { f(self, [r, t, e, c], w, h) }
        if has('l') { f(self, [t, p, a, e], d, h) }
        if has('t') { f(self, [a, b, c, e], w, d) }
        if has('b') { f(self, [t, r, q, p], w, d) }
    }
    /// An upright box between two corners. `skip` as obox ("b" leaves out the bottom, the usual choice).
    #[allow(clippy::too_many_arguments)]
    pub fn bx(&mut self, mat: &str, x0: f64, y0: f64, z0: f64, x1: f64, y1: f64, z1: f64, skip: &str) {
        self.obox(mat, [(x0 + x1) / 2.0, (y0 + y1) / 2.0, z0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0], x1 - x0, y1 - y0, z1 - z0, skip)
    }
    /// Walls round a counter-clockwise ring from z0 to z1, with a lid and a floor if named.
    pub fn prism(&mut self, mat: &str, pts: &[V2], z0: f64, z1: f64, top: Option<&str>, bottom: Option<&str>) { self.prism_u(mat, pts, z0, z1, top, bottom, 0.0, true) }
    #[allow(clippy::too_many_arguments)]
    pub fn prism_u(&mut self, mat: &str, pts: &[V2], z0: f64, z1: f64, top: Option<&str>, bottom: Option<&str>, u0: f64, wall: bool) {
        let mut fine = false;
        if top.is_some() || bottom.is_some() {
            let mut s = [span(pts, 0), span(pts, 1), (z1 - z0).abs()];
            s.sort_by(|a, b| a.partial_cmp(b).unwrap());
            if s[1] < THIN[self.l as usize] { return; }
            fine = self.l == 0 && s[1] < FINE;
        }
        let n = pts.len();
        let mut u = u0;
        for i in 0..n {
            let (a, b) = (pts[i], pts[(i + 1) % n]);
            let l = (b[0] - a[0]).hypot(b[1] - a[1]);
            if wall && l > 1e-4 { self.face(mat, &[at(a, z0), at(b, z0), at(b, z1), at(a, z1)], Some(&[[u, z0], [u + l, z0], [u + l, z1], [u, z1]]), [0.0; 2], fine) }
            u += l;
        }
        if let Some(t) = top { let p: Vec<V3> = pts.iter().map(|p| at(*p, z1)).collect(); self.face(t, &p, Some(pts), [0.0; 2], fine) }
        if let Some(t) = bottom { let r: Vec<V2> = pts.iter().rev().copied().collect(); let p: Vec<V3> = r.iter().map(|p| at(*p, z0)).collect(); self.face(t, &p, Some(&r), [0.0; 2], fine) }
    }
    /// Walls between two rings with the same number of points.
    pub fn loft(&mut self, mat: &str, a: &[V2], b: &[V2], za: f64, zb: f64) {
        let n = a.len();
        let mut u = 0.0;
        for i in 0..n {
            let j = (i + 1) % n;
            let l = (a[j][0] - a[i][0]).hypot(a[j][1] - a[i][1]);
            self.quad_uv(mat, at(a[i], za), at(a[j], za), at(b[j], zb), at(b[i], zb), [[u, za], [u + l, za], [u + l, zb], [u, zb]], [0.0; 2]);
            u += l;
        }
    }
    /// A section [(side, out)] swept along a path; `outs` is the outward normal at each point of it.
    pub fn sweep(&mut self, mat: &str, path: &[V3], sect: &[V2], outs: &[V3], cap: bool, scale: Option<&[f64]>) {
        let n = path.len();
        let rings: Vec<Vec<V3>> = (0..n).map(|i| {
            let t = norm(sub(path[(i + 1).min(n - 1)], path[i.saturating_sub(1)]));
            let o = norm(sub(outs[i], mul(t, dot(outs[i], t))));
            let r = cross(t, o);
            let k = scale.map_or(1.0, |s| s[i]);
            sect.iter().map(|q| add(path[i], add(mul(r, -q[0] * k), mul(o, q[1] * k)))).collect()
        }).collect();
        let k = sect.len();
        for w in rings.windows(2) {
            for i in 0..k { let j = (i + 1) % k; self.quad(mat, w[0][i], w[0][j], w[1][j], w[1][i]) }
        }
        if cap && n > 0 {
            let r: Vec<V3> = rings[0].iter().rev().copied().collect();
            self.poly(mat, &r);
            self.poly(mat, &rings[n - 1]);
        }
    }
    pub fn triangles(&self) -> usize { self.polys.iter().map(|p| p.n as usize - 2).sum() }
    /// Everything `other` holds, turned by `rot` (radians, about z) and moved, after what is here.
    pub fn join(&mut self, other: &Mesh, x: f64, y: f64, z: f64, rot: f64) {
        let map: Vec<u8> = other.mats.iter().map(|m| self.mat(m)).collect();
        let first = self.pts.len() as u32;
        let (c, s) = (rot.cos(), rot.sin());
        self.polys.extend(other.polys.iter().map(|p| Poly { mat: map[p.mat as usize], first: p.first + first, ..*p }));
        self.pts.extend(other.pts.iter().map(|p| [x + p[0] * c - p[1] * s, y + p[0] * s + p[1] * c, z + p[2]]));
        self.uv.extend_from_slice(&other.uv);
        for m in &other.soft { if !self.soft.contains(m) { self.soft.push(m.clone()) } }
    }
}

fn span(p: &[V2], k: usize) -> f64 {
    let (mut a, mut b) = (f64::INFINITY, f64::NEG_INFINITY);
    for q in p { a = a.min(q[k]); b = b.max(q[k]) }
    b - a
}
