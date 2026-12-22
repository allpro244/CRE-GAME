// THE PLAN SHAPES landmark towers are drawn from, in a local frame: u along
// the footprint's long side, v across. Shared by signature.ts, its later
// forms (signature-more-*.ts) and RealCity.signatureTower. No three.js.

export type P2 = [number, number];

// ---- plans, in a local frame: u along the footprint's long side, v across ----

/** An ellipse of n points, counter-clockwise. */
export function ellipse(n: number, a: number, b: number, rot = 0): P2[] {
  const out: P2[] = [];
  for (let i = 0; i < n; i++) { const t = rot + (i / n) * Math.PI * 2; out.push([Math.cos(t) * a, Math.sin(t) * b]); }
  return out;
}

/** An axis-aligned rectangle of half-extents a, b centred on (u, v), counter-clockwise. */
export function rect(a: number, b: number, u = 0, v = 0): P2[] {
  return [[u - a, v - b], [u + a, v - b], [u + a, v + b], [u - a, v + b]];
}

/** A square with its corners cut at 45° by c (an octagon), counter-clockwise. */
export function chamfered(a: number, b: number, c: number): P2[] {
  c = Math.min(c, a * 0.9, b * 0.9);
  return [[-a + c, -b], [a - c, -b], [a, -b + c], [a, b - c], [a - c, b], [-a + c, b], [-a, b - c], [-a, -b + c]];
}

/**
 * The eight-pointed star of two squares turned 45° on each other, with the
 * notches filled by arcs — the plan of the 1990s twin towers of the east.
 * 32 points; r is the outer radius.
 */
export function star8(r: number): P2[] {
  const out: P2[] = [];
  for (let i = 0; i < 32; i++) {
    const t = (i / 32) * Math.PI * 2;
    // points at every 45°, a shallow arc between them
    const ph = ((t / (Math.PI / 4)) % 1 + 1) % 1;
    const k = i % 4 === 0 ? 1 : 0.86 + 0.06 * Math.cos((ph - 0.5) * Math.PI * 2);
    out.push([Math.cos(t) * r * k, Math.sin(t) * r * k]);
  }
  return out;
}

/** A rounded triangle (three lobes), radius r at the lobes, n points. */
export function roundTri(n: number, r: number, rot = 0): P2[] {
  const out: P2[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const k = 0.84 + 0.16 * Math.cos(3 * t);
    out.push([Math.cos(t + rot) * r * k, Math.sin(t + rot) * r * k]);
  }
  return out;
}

/** Turn and scale a local plan about its origin. */
export function turn(r: P2[], a: number, s = 1, du = 0, dv = 0): P2[] {
  const c = Math.cos(a), si = Math.sin(a);
  return r.map(([u, v]) => [du + (u * c - v * si) * s, dv + (u * si + v * c) * s] as P2);
}

/**
 * WHERE A RETIRED FORM STOOD (signature.ts RETIRED_FORMS), as its outline alone. Nothing is drawn
 * from it: the city's draw still asks it (landmarks.ts), so every other landmark in a saved town
 * keeps its form. Only for the five forms the generated stock is old enough to have had.
 */
export function retiredFoot(key: string, A: number, B: number, H: number, turnDir: number): P2[][] | null {
  if (key === "gate") return [rect(A, B * 0.92)];
  if (key === "flatiron") {
    const a = A * 0.98 * turnDir, b = Math.min(B, A * 0.6) * 0.98 * turnDir;
    return [[[-a, -b], [a, 0], [-a, b]]];
  }
  if (key === "slabsetback") {
    const a = Math.min(A * 0.97, Math.max(H * 0.2, 18)), b = Math.min(B * 0.95, Math.max(a * 0.3, 8));
    return [rect(a, Math.min(B * 0.95, b * 2.1)), rect(a * 0.8, b * 0.35, 0, -b * 1.3)];
  }
  if (key === "twinslabs") {
    const s = Math.min(B * 0.92, A / 2.5, Math.max(H / 12, 12)), u = A * 0.98 - s, v = Math.max(0, B * 0.97 - s) * 0.8 * turnDir;
    return [rect(s, s, -u, -v), rect(s, s, u, v)];
  }
  if (key === "xbraced") {
    const a = Math.min(A * 0.94, B * 1.5, Math.max(H / 6.5, 16));
    return [rect(a, Math.min(B * 0.94, a * 0.66))];
  }
  return null;
}
