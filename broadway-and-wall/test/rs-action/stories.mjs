// THE PLAYER'S ACTIONS IN RUST, the run's story as the screens read it (engine-rs actions/stories.rs: goals.ts,
// why.ts, cycleDigest.ts and storyline.ts beatsBetween): this module's entries in test/rs-action.mjs's ACTIONS. All
// reads. A read of two months is handed the month before (the run's own), the opening month, and an earlier month
// made from this one so each branch fires: a firm that was not there, firms that had not failed, been taken over,
// retired or been taken private, a firm newly six months behind, a job of a firm's due this month, a deed of the
// player's still under construction.
import { bbls, E, EARLIER, parcels, pick, rand, replacer, reviver } from "./common.mjs";

const GOAL_IDS = ["street", "nw100", "builder", "landlord", "manager", "nw500", "developer"];
const clone = (x) => JSON.parse(JSON.stringify(x, replacer), reviver);

/** A player's development (dev.ts startDevelopment, on a lot the player is given a deed to), as a template; null when none starts. */
let DEV = undefined;
function devTemplate(s) {
  if (DEV !== undefined) return DEV;
  DEV = null;
  const h0 = Object.values(s.holdings ?? {})[0];
  if (!h0) { DEV = undefined; return null; }
  for (const b of bbls.filter((b) => parcels[b].class === "land" && parcels[b].lotArea > 5000).slice(0, 20)) {
    const g = { ...clone(s), cash: 5e8 };
    g.holdings[b] = { ...clone(h0), bbl: b, tenants: [] };
    for (const u of ["multifamily", "office", "retail"]) {
      const d = E.startDevelopment(g, parcels, b, u, 3, 0.6);
      if (!d.err && d.s.developments[b]) { DEV = clone(d.s.developments[b]); return DEV; }
    }
  }
  return DEV;
}
/** The months before this one: the run's, the opening, and one made from this so every beat and delivery fires. */
function earlier(s) {
  const out = [EARLIER.prev, EARLIER.first].filter(Boolean).map((t) => JSON.parse(t, reviver));
  const p = clone(s);
  for (const r of p.rivals ?? []) { delete r.failedM; delete r.takenOverBy; delete r.retiredM; delete r.takenPrivateM; if ((r.stressMs ?? 0) >= 6) r.stressMs = 2; }
  if (p.rivals?.length > 2) p.rivals.splice(Math.floor(rand() * p.rivals.length), 1);
  const firm = p.rivals?.[0];
  if (firm) p.cityJobs = [...(p.cityJobs ?? []), ...(p.cityJobs ?? []).slice(0, 3).map((j) => ({ ...clone(j), firmId: pick([firm.id, firm.id, "nobody", undefined]), deliverM: s.month, orphaned: rand() < 0.2 }))];
  const d = devTemplate(s);
  if (d) for (const h of Object.values(s.holdings ?? {})) if (h.deliveredM === s.month || rand() < 0.3) p.developments[h.bbl] = { ...clone(d), bbl: h.bbl };
  out.push(p);
  return out;
}
/** Firms failed, taken over, retired, taken private, six months behind; deeds delivered this month; the city's jobs built and gone. */
function prepStory(x) {
  const rs = x.rivals ?? [];
  for (const r of rs) {
    const v = rand();
    if (v < 0.1) r.failedM = x.month;
    else if (v < 0.15) { r.failedM = x.month; r.takenOverBy = pick(rs).id; }
    else if (v < 0.2) { r.failedM = x.month; r.retiredM = x.month; }
    else if (v < 0.25) { r.failedM = x.month; r.takenPrivateM = x.month; }
    else if (v < 0.35) r.stressMs = 6 + Math.floor(rand() * 3);
  }
  for (const h of Object.values(x.holdings ?? {})) if (rand() < 0.5) h.deliveredM = x.month;
  const jobs = x.cityJobs ?? [];
  if (jobs.length) {
    // some jobs left the pipeline: built (an override on the parcel) or not
    for (const j of jobs.splice(0, Math.min(jobs.length, 3))) if (rand() < 0.7) x.built[j.bbl] = { ...(Object.values(x.built)[0] ?? { class: "multifamily", bldgArea: j.sf, floors: 4, yearBuilt: 2026 }), bldgArea: rand() < 0.2 ? 0 : j.sf };
  }
  for (const h of Object.values(x.holdings ?? {})) if (h.loan && rand() < 0.5) { h.loan.maturityM = x.month + Math.floor(rand() * 20) - 3; if (rand() < 0.3) h.loan.floating = true; }
  if (rand() < 0.3) x.econ.rumoredPhase = pick(["expansion", "peak", "recession", x.econ.phase]);
}
/** A goal of each kind and state, met ones behind it, the record they read. */
function prepGoals(x) {
  x.pastGoals = GOAL_IDS.filter(() => rand() < 0.3).map((id) => ({ id, setM: 0, deadlineM: 200, ...(rand() < 0.6 ? { doneM: x.month - 1 } : { failedM: x.month - 1 }) }));
  if (!x.pastGoals.length) delete x.pastGoals;
  const id = pick(GOAL_IDS);
  x.goal = { id, setM: x.month - 5, deadlineM: x.month + 40, ...(rand() < 0.2 ? { doneM: x.month - 1 } : rand() < 0.2 ? { failedM: x.month - 1 } : {}) };
  if (rand() < 0.2) delete x.goal;
  x.delivered = pick([0, 3, 6, 20, undefined]);
  if (x.delivered === undefined) delete x.delivered;
  if (rand() < 0.3) x.nwHistory = [...x.nwHistory, pick([1.2e8, 6e8])];
  if (rand() < 0.3) x.yearMarks = [...(x.yearMarks ?? []), { y: 0, m: x.month, nw: 1e7, rank: pick([1, 3]), of: 20, medianRival: 5e6, holdings: 3 }];
}
/** The ledger's marks and monthly keys, with ids that exist and some that do not. */
const whyNames = (s) => [...Object.keys(s.why?.key ?? {}).filter((k) => k.startsWith("@")).map((k) => k.slice(1)), "nothing-here", ""];
const whyPrefixes = (s) => [...new Set(Object.keys(s.why?.key ?? {}).filter((k) => !k.startsWith("@") && /:\d+$/.test(k)).map((k) => k.replace(/:\d+$/, "")))].slice(0, 12).concat(["no-such-prefix"]);
const whyIds = (s) => { const ev = s.why?.ev ?? []; return [ev[0]?.id, ev.at(-1)?.id, ev[Math.floor(ev.length / 2)]?.id, (ev.at(-1)?.id ?? 0) + 5, 0, undefined, 1].concat(ev.filter((e) => e.c?.length).slice(-6).map((e) => e.id)); };
const prepWhy = (x) => { if (x.why && rand() < 0.5) { const L = x.why; const cut = Math.floor(L.ev.length * rand()); L.ev = L.ev.slice(cut); } if (rand() < 0.15) delete x.why; };

const q = (ts, cases, extra = {}) => ({ read: true, noWhy: true, ts, cases, ...extra });
export default {
  goalDef: q((s, [id]) => E.goalDef(id), () => [...GOAL_IDS, "nope"].map((id) => [id])),
  newGoal: q((s, [id, m, withS]) => E.newGoal(id, m, withS ? s : undefined), (s) => [...GOAL_IDS, "nope"].flatMap((id) => [[id, s.month, true], [id, s.month + 7, false]]), { prep: prepGoals }),
  goalsOpen: q((s) => E.goalsOpen(s, parcels), () => [[]], { prep: prepGoals, copies: 6, tag: (r) => `${r.length} open` }),
  whyAt: q((s, [k]) => E.whyAt(s, k), (s) => whyNames(s).map((k) => [k]), { prep: prepWhy, tag: (r) => (r === undefined ? "none" : "found") }),
  whyLatest: q((s, [p, b]) => E.whyLatest(s, p, b), (s) => whyPrefixes(s).flatMap((p) => [[p, undefined], [p, 0], [p, 40]]), { prep: prepWhy, tag: (r) => (r === undefined ? "none" : "found") }),
  whyGet: q((s, [id]) => E.whyGet(s, id), (s) => whyIds(s).map((id) => [id]), { prep: prepWhy, tag: (r) => (r === undefined ? "none" : r.c ? "with causes" : "found") }),
  whyChain: q((s, [id, d]) => E.whyChain(s, id, d), (s) => whyIds(s).flatMap((id) => [[id, undefined], [id, 2]]), { prep: prepWhy, tag: (r) => `${Math.min(r.length, 3)}+ long` }),
  cycleDigest: q((s, [p]) => E.cycleDigest(s, p ?? null), (s) => [[undefined], ...earlier(s).map((p) => [p])], { prep: prepStory }),
  deliveriesThisMonth: q((s, [p]) => E.deliveriesThisMonth(p, s), (s) => earlier(s).map((p) => [p]), { prep: prepStory, tag: (r) => (r.length ? "some" : "none") }),
  cityDeliveriesThisMonth: q((s, [p]) => E.cityDeliveriesThisMonth(p, s), (s) => earlier(s).map((p) => [p]), { prep: prepStory, tag: (r) => (r.length ? "some" : "none") }),
  beatsBetween: q((s, [p]) => E.beatsBetween(p, s), (s) => earlier(s).map((p) => [p]), { prep: prepStory, copies: 3,
    tag: (r) => [...new Set(r.map((t) => t.replace(/^.*? (has raised|has wound|has bought|is yours|has gone under|is six months|has delivered).*$/, "$1")))].sort().join(" · ") || "none" }),
};
