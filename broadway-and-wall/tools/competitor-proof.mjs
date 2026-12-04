// HOW WE PROVE THE COMPETITORS ARE SMART AND HARD TO BEAT
// (COMPETITORS_REBUILD_PLAN.md §15). Measured, not asserted.
//
// Sections, each added by the step that makes it measurable:
//   variety    (step 4) in each sale's room: how many firms bid, how many
//              kinds of money, how many distinct plans, the spread of their
//              limits, and how often the two best bidders priced different plans;
//   headroom   (step 4) each bid against its bidder's limit, by kind of sale
//              (sealed rounds tight; negotiated sales with room, step 5);
//   month      (step 6) every living firm every month: where it stands
//              (rivals.ts positionOf: reserve, deployable, leverage against
//              its mandate), its dates and the slack on each, and the team
//              its plan needs (teamOf) against today's dealsPerYear;
//   build      (step 7) every living firm whose mind builds, every month: its
//              development team (devTeam.ts devTeamOf: months a slot is held,
//              one scheme's equity, what its money and its deal flow carry,
//              managers, slots against the schemes it holds, looks a month),
//              and the town's looks today (one a builder firm) against them;
//   selection  (step 9) the firm's record and what capital does with it, on
//              today's proxy (tools/firm-record-proxy.mjs; design §11): the
//              spread of 10-year returns against a shuffled-label placebo,
//              persistence block to block, capital- against equal-weighted
//              street return, P(raise) and the hazard of failure by return
//              quartile, survivors against exits by decade of birth, and the
//              first half's return against the second's. Long runs:
//              SECTIONS=selection SIZES=town MONTHS=300,600,900,1200;
//              MIND_FLAT=1 for the placebo of minds (firmMind.ts mindFlat);
//              also learning (each firm-class's forecast weight λ against
//              its next year's accuracy over the street's, forecastRecord.ts)
//              and the record's safety-net closes (firmRecord.ts "net").
//              VERDICT=path writes the items' verdicts as JSON for
//              tools/selection-signoff.mjs (step 9.18, the century job);
//   negotiation, exploits, discipline — steps 5 and 6.
//
// Read only: it advances the towns with the engine as it is and asks.
//   node tools/competitor-proof.mjs            (SIZES=town,city CITIES=2 MONTHS=24,60)
//   SECTIONS=month                             only some sections (default variety,headroom,month,build)
//   OUT=tools/out/competitor-proof.md
//   WHERE=0  the old harness path: newGame without the map's size (test/city.mjs
//            appWhere). The default opens each town as the game does.
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const E = await import(process.env.ENGINE ? join(process.cwd(), process.env.ENGINE) : join(ROOT, "test", ".engine.mjs"));
const { loadCity, appWhere } = await import(join(ROOT, "test", "city.mjs"));
const MONTHS = (process.env.MONTHS ?? "24,60").split(",").map(Number);
const CITIES = Number(process.env.CITIES ?? 2);
const SIZES = (process.env.SIZES ?? "town,city").split(",");
const OUT = process.env.OUT ?? join(ROOT, "tools", "out", "competitor-proof.md");
const SECTIONS = new Set((process.env.SECTIONS ?? "variety,headroom,month,build").split(","));
const ROOMS = SECTIONS.has("variety") || SECTIONS.has("headroom");
const SEL = SECTIONS.has("selection");
const RP = SEL ? await import(join(ROOT, "tools", "firm-record-proxy.mjs")) : null;
if (process.env.MIND_FLAT === "1") E.mindFlat.on = true;
const SPREADS = [], SELS = [], LEARN = [], NETS = [];
const VERDICT = process.env.VERDICT ?? "";

/**
 * LEARNING (design §11 item 9): each January, every living firm's weight λ on
 * its own view in each class it is scored in, paired with the next year's
 * accuracy of its own view over the street's — the squared errors scored in
 * that year (the exponentially weighted sums less their decayed past, the
 * decay read off the weight N: N1 = d·N0 + (1 − d)/α) [M] — street less own.
 */
function learnRead(g, prev) {
  const A = E.BELIEF_ALPHA, now = new Map();
  for (const r of E.livingRivals(g)) for (const k of E.BUILT_CLASSES ?? ["office", "retail", "multifamily", "industrial"]) {
    const e = r.fc?.e?.[k];
    if (!e || !(e[2] > 0)) continue;
    const key = `${r.id}|${k}`;
    now.set(key, { lam: E.forecastLambda(r, k), e: [...e] });
    const p = prev.get(key);
    if (!p) continue;
    const d = Math.abs(p.e[2] - 1 / A) > 1e-9 ? (e[2] - 1 / A) / (p.e[2] - 1 / A) : 1;
    const nOwn = e[0] - d * p.e[0], nSt = e[1] - d * p.e[1];
    if (e[2] - d * p.e[2] > 0.5) LEARN.push({ lam: p.lam, gain: nSt - nOwn });
  }
  return now;
}

const q = (a, p) => { const b = [...a].filter(Number.isFinite).sort((x, y) => x - y); return b.length ? b[Math.floor(p * (b.length - 1))] : NaN; };
const f2 = (x) => Number.isFinite(x) ? x.toFixed(2) : "—";
const trip = (a, d = f2) => `${d(q(a, 0.1))} / ${d(q(a, 0.5))} / ${d(q(a, 0.9))}`;
const push = (o, k, v) => { (o[k] ??= []).push(v); };
const inc = (o, k, v = 1) => { o[k] = (o[k] ?? 0) + v; };

// the plan a bid was priced on, read off its label (plans.ts label: one phrase per plan)
const PLAN_OF = [[/^hold/, "hold"], [/^let the empty/, "lease_up_hold"], [/^lease up and sell/, "lease_up_sell"], [/^reposition/, "reposition"],
  [/^convert/, "convert"], [/^tear down/, "redevelop"], [/^move its own/, "occupy"], [/^bank the land/, "land_bank"]];
const planKind = (label) => label ? (PLAN_OF.find(([re]) => re.test(label))?.[1] ?? "other") : "?";

// month: per kind of money, every firm-month; the dates by kind; a sample of firms at each checkpoint
const MO = { byCap: {}, staff: { team: 0, am: 0, aumHeads: 0, fm: 0 }, dates: {}, late: {}, samples: [] };
const $M = (x) => Number.isFinite(x) ? (x / 1e6).toFixed(1) : "—";
const pc = (x) => Number.isFinite(x) ? Math.round(100 * x) + "%" : "—";
/** AUM per head of all staff at real estate managers: about EUR 73M [S~: INREV Fund Manager Survey], a cross-check only. */
const AUM_PER_HEAD = 73e6;
function monthRead(g, P, checkpoint, town) {
  const rows = [];
  for (const r of E.livingRivals(g)) {
    const p = E.positionOf(g, P, r), t = p.team, cap = E.mindOf(g, r).capital;
    const o = (MO.byCap[cap] ??= { n: 0, acq: [], N: [], slots: [], L: [], am: [], dpy: [], oldSlots: [], lev: [], tgt: [], max: [], reserve: [], deploy: [], slack: [], noDates: 0 });
    o.n++;
    o.acq.push(t.acq); o.N.push(t.N); o.slots.push(t.slots); o.L.push(t.L); o.am.push(t.am);
    if (r.sheet) { const d = E.dealsPerYear(r.sheet); o.dpy.push(d); o.oldSlots.push(Math.ceil(d * E.DEAL_WORK_M / 12)); }
    o.lev.push(p.lev); o.tgt.push(p.ltvTarget); o.max.push(p.ltvMax);
    o.reserve.push(p.reserve); o.deploy.push(p.deployable);
    if (p.deadlines.length) o.slack.push(p.deadlines[0].slack); else o.noDates++;
    MO.staff.team += t.acq; MO.staff.am += t.am; MO.staff.aumHeads += (r.aum ?? 0) / AUM_PER_HEAD; MO.staff.fm++;
    for (const d of p.deadlines) { push(MO.dates, d.kind, d.slack); if (d.slack <= 0) inc(MO.late, d.kind); }
    if (checkpoint) rows.push({ r, p, cap });
  }
  if (!checkpoint) return;
  // the sample: each kind of money's largest firm by book, at this checkpoint
  const best = {};
  for (const x of rows) if (!best[x.cap] || (x.r.aum ?? 0) > (best[x.cap].r.aum ?? 0)) best[x.cap] = x;
  MO.samples.push({ town, m: g.month, rows: Object.values(best).sort((a, b) => (b.r.aum ?? 0) - (a.r.aum ?? 0)) });
}

// build: per kind of money, every firm-month of a firm that builds; per town-month, today's looks against the teams'
const BU = { byCap: {}, town: { looksNow: [], looksTeam: [], over: 0, fm: 0, top: [] }, src: {}, dev: { asked: 0, found: 0, agree: 0, indNotWinner: 0, assembled: 0, use: {} } };
function buildRead(g, P, adj) {
  let looksTeam = 0, street = 0, top = 0;
  for (const r of E.livingRivals(g)) {
    street += Math.max(0, r.aum ?? 0); top = Math.max(top, Math.max(0, r.aum ?? 0));
    const t = E.devTeamOf(g, P, r);
    if (!t) continue;
    const cap = E.mindOf(g, r).capital;
    const o = (BU.byCap[cap] ??= { n: 0, D: [], E: [], money: [], pencils: [], P: [], slots: [], used: [], fill: [], L: [] });
    o.n++; o.D.push(t.D); o.E.push(t.E); o.money.push(t.moneyCap); o.pencils.push(t.pencils12); o.P.push(t.P);
    o.slots.push(t.slots); o.used.push(t.used); o.fill.push(t.used / t.slots); o.L.push(t.L);
    inc(BU.src, `D ${t.srcD} · E ${t.srcE}`);
    BU.town.fm++; if (t.used > t.slots) BU.town.over++;
    looksTeam += t.L;
  }
  // THE FIRM'S OWN SCHEME (plans.ts devScheme, step 7 PR 7.08, read only), once
  // a year: on the first vacant lots the builder wins, what each building
  // firm would build there against the market's winning use.
  if (adj !== undefined && g.month % 12 === 0) {
    const lots = Object.keys(P).sort().filter((b) => { const rec = E.resolveRec(P, g, b); return rec?.class === "land" && rec.lotArea > 0 && !g.holdings[b] && !E.ownerOf(g, b) && E.landRead(rec, g.econ).winner === "builder"; }).slice(0, 20);
    for (const r of E.livingRivals(g)) {
      if (E.mindOf(g, r).build === "none") continue;
      for (const b of lots) {
        const rec = E.resolveRec(P, g, b);
        const d = E.devScheme(g, r, rec, { parcels: P, adjacency: adj });
        const DS = BU.dev;
        DS.asked++;
        if (!d) continue;
        DS.found++;
        inc(DS.use, d.use);
        if (d.use === d.winner) DS.agree++;
        else if (d.use === "industrial") DS.indNotWinner++;
        if (d.kids.length) DS.assembled++;
      }
    }
  }
  BU.town.looksNow.push(Math.max(1, (g.rivals ?? []).filter((r) => r.builderProf && r.failedM === undefined && r.retiredM === undefined).length));
  BU.town.looksTeam.push(looksTeam);
  BU.town.top.push(street > 0 ? top / street : NaN);
}

const V = { rooms: { building: [], land: [] }, kinds: { building: [], land: [] }, plans: { building: [], land: [] }, spread: { building: [], land: [] },
  topDiffers: { building: [0, 0], land: [0, 0] }, kindsIn: {}, head: {}, mixByClass: {} };

for (const size of SIZES) for (let ci = 0; ci < CITIES; ci++) {
  process.env.BW_SIZE = size;
  const c = loadCity(ci, E.normalizeParcels);
  const P = c.parcels;
  const proxy = SEL ? RP.recordProxy(E) : null;
  let g = E.firstListings(E.newGame(7919 + ci, P, undefined, undefined, appWhere(c)), P, c.bbls);
  let m = 0, learnPrev = new Map();
  for (const until of MONTHS) {
    for (; m < until; m++) {
      proxy?.before(g);
      g = E.advanceQuarter(g, P, c.bbls, c.adjacency);
      proxy?.after(g);
      if (SEL && g.month % 12 === 0) learnPrev = learnRead(g, learnPrev);
      if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
      if (SECTIONS.has("month")) monthRead(g, P, m + 1 === until, `${size} #${ci}`);
      if (SECTIONS.has("build")) buildRead(g, P, c.adjacency);
    }
    const lis = (g.listings ?? []).filter((li) => li.ask > 0 && !li.halfBuilt);
    console.error(`${size} #${ci} month ${g.month}: ${E.livingRivals(g).length} firms, ${lis.length} listings`);
    if (proxy) SPREADS.push({ town: `${size} #${ci}`, m: g.month, r: RP.spreadAt(proxy, g.month, 7919 + ci) });
    if (!ROOMS) continue;
    for (const li of lis) {
      const rec = E.resolveRec(P, g, li.bbl);
      if (!rec) continue;
      const land = rec.class === "land" || !(rec.bldgArea > 0);
      const kind = land ? "land" : "building";
      const round = land ? E.landBidRound(g, P, rec, li) : E.bidRound(g, P, rec, li);
      const bids = round.bids.filter((b) => b.max > 0);
      V.rooms[kind].push(bids.length);
      if (!bids.length) continue;
      const srcs = bids.map((b) => E.mindOf(g, b.r).capital);
      V.kinds[kind].push(new Set(srcs).size);
      const plans = bids.map((b) => planKind(b.plan));
      V.plans[kind].push(new Set(plans).size);
      const maxes = bids.map((b) => b.max);
      if (bids.length >= 3) V.spread[kind].push(q(maxes, 0.9) / Math.max(1, q(maxes, 0.1)));
      const byMax = [...bids].sort((a, b) => b.max - a.max);
      if (byMax.length >= 2) { V.topDiffers[kind][1]++; if (planKind(byMax[0].plan) !== planKind(byMax[1].plan)) V.topDiffers[kind][0]++; }
      for (const s of new Set(srcs)) inc(V.kindsIn, `${kind === "land" ? "land" : rec.class} · ${s}`);
      inc(V.mixByClass, kind === "land" ? "land" : rec.class);
      for (const b of bids) push(V.head, `${kind} · ${li.distress ? "distress" : "voluntary"} · ${li.open ? "open outcry" : "sealed"}`, b.bid / b.max);
    }
  }
  if (proxy) SELS.push(RP.selectionAt(proxy, `${size} #${ci}`));
  if (SEL) NETS.push({ town: `${size} #${ci}`, net: (g.rivals ?? []).filter((r) => r.record?.end?.why === "net").length, records: (g.rivals ?? []).filter((r) => r.record).length });
}

const L = [];
L.push(`# Competitor proof (sizes ${SIZES.join(", ")} x ${CITIES} towns, months ${MONTHS.join(", ")}${process.env.WHERE === "0" ? ", old harness path WHERE=0" : ""})`, "");
if (SECTIONS.has("variety")) {
L.push("## Variety: each sale's room", "", "| | bidders (p10 / median / p90) | kinds of money | distinct plans | limit spread, p90/p10 of the room (rooms of 3+) | two best limits on different plans |", "|---|---|---|---|---|---|");
for (const k of ["building", "land"]) {
  const td = V.topDiffers[k];
  L.push(`| ${k}s (${V.rooms[k].length} rooms) | ${trip(V.rooms[k], (x) => String(x ?? "—"))} | ${trip(V.kinds[k], (x) => String(x ?? "—"))} | ${trip(V.plans[k], (x) => String(x ?? "—"))} | ${trip(V.spread[k])} | ${td[1] ? Math.round(100 * td[0] / td[1]) + "%" : "—"} of ${td[1]} |`);
}
L.push("", "### Which kinds of money are in the rooms (share of a class's rooms each kind bids in)", "", "| class · kind of money | share of rooms |", "|---|---|");
for (const [k, n] of Object.entries(V.kindsIn).sort((a, b) => b[1] - a[1])) L.push(`| ${k} | ${Math.round(100 * n / V.mixByClass[k.split(" · ")[0]])}% |`);
L.push("");
}
if (SECTIONS.has("headroom")) {
L.push("## Headroom: each bid over its bidder's limit, by kind of sale", "", "| sale | bids | bid / limit (p10 / median / p90) |", "|---|---|---|");
for (const [k, a] of Object.entries(V.head).sort()) L.push(`| ${k} | ${a.length} | ${trip(a)} |`);
L.push("");
}
if (SECTIONS.has("month")) {
  const n0 = (x) => String(x ?? "—");
  L.push("## Month: the team each firm's plan needs (teamOf), every firm-month, p10 / median / p90", "",
    "Since step 6.08 a sheeted firm's team (Rival.team, staffed from teamOf at founding, each January and at a fund close) sizes its deal room. The old count, competitorTraits dealsPerYear, is shown for comparison (a firm with no sheet has none).", "",
    "| kind of money | firm-months | in acquisitions | closings a year (N) | at once (slots) | looks a month (L) | asset managers | today: deals a year | today: at once |", "|---|---|---|---|---|---|---|---|---|");
  const caps = Object.entries(MO.byCap).sort((a, b) => b[1].n - a[1].n);
  for (const [cap, o] of caps) L.push(`| ${cap} | ${o.n} | ${trip(o.acq, n0)} | ${trip(o.N, (x) => Number.isFinite(x) ? x.toFixed(1) : "—")} | ${trip(o.slots, n0)} | ${trip(o.L, n0)} | ${trip(o.am, n0)} | ${trip(o.dpy, n0)} | ${trip(o.oldSlots, n0)} |`);
  const st = MO.staff;
  L.push("", `Staff cross-check: ${(st.team / Math.max(1, st.fm)).toFixed(2)} in acquisitions and ${(st.am / Math.max(1, st.fm)).toFixed(2)} asset managers a firm-month, against ${(st.aumHeads / Math.max(1, st.fm)).toFixed(2)} total staff a firm at AUM / ${AUM_PER_HEAD / 1e6}M a head (INREV's euro figure read as dollars, all staff; it checks firms large enough to need more than the one person every team starts with).`);
  L.push("", "## Month: where they stand, every firm-month, p10 / median / p90", "",
    "| kind of money | leverage | its target | its ceiling | reserve $M | deployable $M | tightest slack, months | firm-months with no date |", "|---|---|---|---|---|---|---|---|");
  for (const [cap, o] of caps) L.push(`| ${cap} | ${trip(o.lev, pc)} | ${trip(o.tgt, pc)} | ${trip(o.max, pc)} | ${trip(o.reserve, $M)} | ${trip(o.deploy, $M)} | ${trip(o.slack, n0)} | ${pc(o.noDates / o.n)} |`);
  L.push("", "## Month: the dates (deadlines) by kind, every firm-month", "",
    "| kind | dates | slack, months (p10 / median / p90) | at or past due (slack <= 0) |", "|---|---|---|---|");
  for (const [k, a] of Object.entries(MO.dates).sort((x, y) => y[1].length - x[1].length)) L.push(`| ${k} | ${a.length} | ${trip(a, n0)} | ${pc((MO.late[k] ?? 0) / a.length)} |`);
  for (const smp of MO.samples) {
    L.push("", `### ${smp.town}, month ${smp.m}: each kind of money's largest firm`, "",
      "| firm | kind | deeds | AUM $M | cash $M | line $M | reserve $M | deployable $M | leverage (target / ceiling) | plan: equity a year $M · one deal's equity $M · sales a year | team: acq · N · slots · L · am | today: deals a year | dates | tightest: kind, month, exec, slack |", "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
    for (const { r, p, cap } of smp.rows) {
      const t = p.team, d = p.deadlines[0];
      L.push(`| ${r.name} | ${cap} | ${r.bbls.length} | ${$M(r.aum ?? 0)} | ${$M(p.cash)} | ${$M(p.line)} | ${$M(p.reserve)} | ${$M(p.deployable)} | ${pc(p.lev)} (${pc(p.ltvTarget)} / ${pc(p.ltvMax)}) | ${$M(t.equityYr)} · ${$M(t.dealEquity)} · ${t.sellsYr.toFixed(1)} | ${t.acq} · ${t.N.toFixed(1)} · ${t.slots} · ${t.L} · ${t.am} | ${r.sheet ? E.dealsPerYear(r.sheet) : "—"} | ${p.deadlines.length} | ${d ? `${d.kind}, ${d.hardM}, ${d.exec}, ${d.slack}${d.gap ? `, gap $${$M(d.gap)}M` : ""}` : "—"} |`);
    }
  }
  L.push("");
}
if (SECTIONS.has("build")) {
  const n0 = (x) => String(x ?? "—"), $ = (x) => Number.isFinite(x) ? (x / 1e6).toFixed(1) : "—", x1 = (x) => Number.isFinite(x) ? x.toFixed(1) : "—";
  L.push("## Build: the development team of each firm that builds (devTeamOf), every firm-month, p10 / median / p90", "",
    "Read only in step 7.02: nothing in the engine reads these yet. D: months a slot is held (lead + build). E: one scheme's own equity. Money carries (deployable + equity back within D) / E schemes; deal flow carries pencils12 x D / 12. Slots = managers x " + E.PROJECTS_PER_PM + "; held = its plans and jobs now.", "",
    "| kind of money | firm-months | D, months | E $M | money carries | pencils in 12 months | managers | slots | held | held / slots | looks a month (L_dev) |", "|---|---|---|---|---|---|---|---|---|---|---|");
  for (const [cap, o] of Object.entries(BU.byCap).sort((a, b) => b[1].n - a[1].n))
    L.push(`| ${cap} | ${o.n} | ${trip(o.D, x1)} | ${trip(o.E, $)} | ${trip(o.money, x1)} | ${trip(o.pencils, n0)} | ${trip(o.P, n0)} | ${trip(o.slots, n0)} | ${trip(o.used, n0)} | ${trip(o.fill, pc)} | ${trip(o.L, n0)} |`);
  const tw = BU.town;
  L.push("", `Town-months: looks a month today (one a living builder firm) ${trip(tw.looksNow, n0)} against the teams' sum of L_dev ${trip(tw.looksTeam, n0)}; firm-months holding more schemes than slots ${pc(tw.over / Math.max(1, tw.fm))} of ${tw.fm}; the largest owner's share of the street's book ${trip(tw.top, pc)}.`);
  L.push("", "Where D and E came from (firm-months): " + Object.entries(BU.src).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join("; ") + ".", "");
  const DS = BU.dev;
  L.push("## Build: the firm's own scheme (devScheme, read only in 7.08) on the first 20 vacant lots the builder wins, once a year", "",
    `Firm-lot asks ${DS.asked}; a scheme found ${DS.found} (${pc(DS.found / Math.max(1, DS.asked))}); the same use as the market's winner ${pc(DS.agree / Math.max(1, DS.found))}; industrial where another use won ${DS.indNotWinner}; with neighbours assembled ${DS.assembled}. Uses chosen: ` + Object.entries(DS.use).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(", ") + ".", "");
}
if (SEL) {
  L.push(...RP.selectionReport(SPREADS, SELS, E.mindFlat.on));
  const sp = RP.spearman(LEARN.map((x) => x.lam), LEARN.map((x) => x.gain));
  L.push("### 9. Learning: λ against the next year's accuracy over the street's (squared errors, street less own)", "",
    `${LEARN.length} firm-class-years: Spearman ${Number.isFinite(sp.rho) ? sp.rho.toFixed(2) : "—"}.`, "",
    "### 10. The record's safety-net closes (should be none)", "", "| town | records | safety-net closes |", "|---|---|---|",
    ...NETS.map((x) => `| ${x.town} | ${x.records} | ${x.net} |`), "");
  if (VERDICT) {
    mkdirSync(dirname(VERDICT), { recursive: true });
    writeFileSync(VERDICT, JSON.stringify({ flat: E.mindFlat.on, ...RP.selectionVerdict(SPREADS, SELS), learning: { n: LEARN.length, rho: sp.rho }, safetyNet: NETS.reduce((a, x) => a + x.net, 0) }, null, 1));
  }
}
const md = L.join("\n") + "\n";
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, md);
console.log(md);
