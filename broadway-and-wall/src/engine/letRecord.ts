// THE LEASING RECORD AND THE EDGE IT EARNS (competitor rebuild step 9, PR
// 9.07; design step9-final §6). A firm's leasing team was a constant: every
// mind founded with edge.leaseMonths = 1 and edge.leaseRent = 1. Now each
// firm keeps a record of its own lettings against the market's, and its edge
// is what that record shows, credibility-weighted against everyone's:
//
//   commercial  each new letting of a firm's space (streetRolls.ts signAt; not
//               the opening roll, not a renewal): the months the space stood
//               dark over the market's months to let (x_ms), and the rent
//               signed over the building's market rent (x_rent)
//   flats       each month's allocation (streetRolls.ts, the street's lettings
//               when the households are not modelled): the firm's intake over
//               its vacant feet against the class's (x_fl, a speed: >1 lets
//               faster than the street)
//   kept        per measure, the count, Σx and Σx², decayed with the beliefs'
//               memory weight each quarter [D: beliefs.ts ALPHA, half the
//               weight on the last year]
//   the edge    each quarter, per measure, Bühlmann-Straub across the firms
//               (credibility.ts): edge = (x̄_all + Z_f (x̄_f − x̄_all)) / x̄_all,
//               the prior the collective mean of all lettings [D]. A firm with
//               no lettings, or a street whose firms do not differ beyond their
//               noise (â ≤ 0), reads 1. leaseMonths is the months edge, and for
//               a firm that also lets flats the count-weighted blend with the
//               flats' speed inverted [D: months to let are the inverse of the
//               pace]; leaseRent the rent edge.
//
// The edge is a record, not a cause: it does not feed the letting draw
// (rivals.ts leaseW, 2026-12-11; it did, which made a quarter's luck pull
// more tenants). Where firms let alike, â → 0 and every edge reads 1: no
// phantom edges. A real cause of a faster letting (a leasing team, its
// spend) is FIRM_CHARACTER_PLAN's, for both sides. buildCost waits for step 7.
//
// No RNG.
import type { GameState, Rival } from "./types";
import { BELIEF_ALPHA } from "./beliefs";
import { credibilityFromSums, type CredSums } from "./credibility";
import { foundMind } from "./firmMind";

type Sums = [number, number, number];
/** A firm's leasing record: the month last decayed to, and per measure [n, Σx, Σx²]. */
export interface LetRecord { m: number; ms?: Sums; rent?: Sums; fl?: Sums }
type Measure = "ms" | "rent" | "fl";

/** Decay the record's sums to month `m`: (1 − ALPHA) a quarter. */
function decayTo(rec: LetRecord, m: number): void {
  if (m <= rec.m) return;
  const f = Math.pow(1 - BELIEF_ALPHA, (m - rec.m) / 3);
  for (const k of ["ms", "rent", "fl"] as Measure[]) { const t = rec[k]; if (t) { t[0] *= f; t[1] *= f; t[2] *= f; } }
  rec.m = m;
}

/** One letting's measure, on the firm's record. */
export function noteLet(s: GameState, r: Rival, what: Measure, x: number): void {
  if (!Number.isFinite(x) || x < 0) return;
  const rec = (r.letRec ??= { m: s.month });
  decayTo(rec, s.month);
  const t = (rec[what] ??= [0, 0, 0]);
  t[0] += 1; t[1] += x; t[2] += x * x;
}

/** The edges on every living firm's mind, per measure (see the head). */
function edges(rs: Rival[], what: Measure): Map<Rival, { e: number; n: number }> {
  const out = new Map<Rival, { e: number; n: number }>();
  const sums: CredSums[] = rs.map((r) => { const t = r.letRec?.[what]; return t ? { n: t[0], sx: t[1], sxx: t[2] } : { n: 0, sx: 0, sxx: 0 }; });
  let n = 0, sx = 0;
  for (const g of sums) { n += g.n; sx += g.sx; }
  const all = n > 0 ? sx / n : NaN;
  if (!(all > 0)) return out;
  const c = credibilityFromSums(sums);
  rs.forEach((r, i) => {
    const g = sums[i];
    if (!(g.n > 0)) return;
    out.set(r, { e: (all + c.Z[i] * (g.sx / g.n - all)) / all, n: g.n });
  });
  return out;
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** ONCE A QUARTER: every living firm's leasing edge, from its record against everyone's. */
export function tickLetEdges(s: GameState): void {
  if (s.month % 3 !== 0) return;
  const rs = (s.rivals ?? []).filter((r) => r.failedM === undefined && r.retiredM === undefined);
  for (const r of rs) if (r.letRec) decayTo(r.letRec, s.month);
  const ms = edges(rs, "ms"), rent = edges(rs, "rent"), fl = edges(rs, "fl");
  for (const r of rs) {
    const a = ms.get(r), b = fl.get(r), c = rent.get(r);
    if (!a && !b && !c && !r.mind) continue;
    const mind = (r.mind ??= foundMind(s, r));
    // months: the commercial edge and the flats' pace inverted, by count
    const parts: [number, number][] = [];
    if (a) parts.push([a.e, a.n]);
    if (b && b.e > 0) parts.push([1 / b.e, b.n]);
    const wn = parts.reduce((t, p) => t + p[1], 0);
    mind.edge = {
      ...mind.edge,
      leaseMonths: wn > 0 ? r3(parts.reduce((t, p) => t + p[0] * p[1], 0) / wn) : 1,
      leaseRent: c ? r3(c.e) : 1,
    };
  }
}
