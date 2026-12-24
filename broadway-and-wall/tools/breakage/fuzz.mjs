// Random play that checks itself after every move (FINDINGS_BREAKAGES.md). Test script only.
//   RS_QA=<dir> SEED=1 MONTHS=240 HOSTILE=0 MONEY=5e6 RELOADS=3 node tools/breakage/fuzz.mjs
// Prints each kind of fault once with the move that caused it, and saves the state before it into OUT.
process.env.BW_SIZE ??= "hamlet";
import { writeFileSync, mkdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { qaEngine } from "../../test/qa-engine.mjs";
import { rsEngine, reviver, replacer } from "../../test/rs-engine.mjs";
import { loadCity, appWhere } from "../../test/city.mjs";
import { makeCity, PROCEDURAL, CITY_PLAN } from "../../src/citygen/index.mjs";
import { checkInvariants } from "../../test/state-checks.mjs";
import { playOn } from "../../test/play-on.mjs";
import { rng, makePlayer, cashSide, gap, split, faults, show, onSwallowed } from "./lib.mjs";

Error.stackTraceLimit = 60;
const SEED = Number(process.env.SEED ?? 1), MONTHS = Number(process.env.MONTHS ?? 240), HOSTILE = Number(process.env.HOSTILE ?? 0);
const MONEY = Number(process.env.MONEY ?? 5e6), ACTS = Number(process.env.ACTS ?? 8), RELOADS = Number(process.env.RELOADS ?? 3);
const OUT = process.env.OUT ?? "/tmp/breakage"; mkdirSync(OUT, { recursive: true });
process.env.BW_SEED ??= String(20261200 + SEED);
// with no QA build (RS_QA) the state checks are left out and the rest runs on the stock typed build
const QA = !!process.env.RS_QA, DIR = process.env.RS_QA ?? process.env.RS_TYPED;
const E = QA ? await qaEngine() : await rsEngine(DIR);
const city = loadCity(0, E.normalizeParcels), { parcels: P, bbls: B, adjacency: A } = city;
let g = E.firstListings(E.newGame(SEED, P, MONEY, process.env.SETUP_JSON ? JSON.parse(process.env.SETUP_JSON) : undefined, appWhere(city)), P, B);
g = { ...g, cityIsland: city.city, citySeed: city.seed, citySize: city.size, cityDev: "established", cityPlan: CITY_PLAN, cityParks: "medium", cityStreets: "natural", cityLots: B.length };
E.loadTown(P, A);
const r = rng(SEED * 7919), player = makePlayer(E, P, A, r, { hostile: HOSTILE });
const kinds = new Map(), log = [], did = {}, no = {};
const norm = (x) => String(x).replace(/\d[\d,.]*/g, "#").slice(0, 90);
function note(code, where, detail, before, why) {
  const k = kinds.get(code); if (k) { k.n++; return; }
  const f = `${OUT}/s${SEED}${HOSTILE ? "h" : ""}-m${g.month}-${code.replace(/\W+/g, "_").slice(0, 50)}.json`;
  kinds.set(code, { n: 1 });
  console.log(`FAULT seed ${SEED} M${g.month} [${code}] ${where} ${String(detail).slice(0, +(process.env.WIDE ?? 260))}\n      after: ${why}\n      recent: ${log.slice(-6).join(" ; ")}\n      this lot: ${where && /\d{9}/.test(where) ? log.filter((x) => x.includes(String(where).match(/\d{9,}/)[0])).slice(-14).join(" ; ") : ""}\n      state: ${f}.gz`);
  if (before) writeFileSync(f + ".gz", gzipSync(JSON.stringify(before, replacer)));
}
let known = new Set(faults(g, P).map((x) => x.code + x.where));
let inv = new Set();
function look(prev, why, month) {
  const now = new Set();
  for (const x of faults(g, P, month ? prev : null)) { const k = x.code + x.where; now.add(k); if (!known.has(k)) note(x.code, x.where, x.detail, prev, why); }
  known = now;
}
function invariants(prev, why) {
  if (!QA) return;
  const now = new Set();
  let vs; try { vs = checkInvariants(E, structuredClone(g), P, prev); } catch (e) { note("state check threw: " + norm(e.message), "", String(e.stack).slice(0, 2500), prev, why); return; }
  for (const v of vs) { const k = v.code + v.where + norm(v.detail); now.add(k); if (!inv.has(k)) note(`state ${v.code}: ${norm(v.detail)}`, v.where, v.detail, prev, why); }
  inv = now;
}
function depMoved(a, b) { const dep = (g, x) => (g.holdings[x]?.tenants ?? []).reduce((n, t) => n + (t.deposit ?? 0), 0); return Object.keys(a.holdings).filter((x) => dep(a, x) > dep(b, x)).join(" ") || "player"; }
onSwallowed((what, e, g) => note(`a read threw: ${what.replace(/ .*/, "")}`, what, String(e.stack).replace(/\(wasm:[^\n]*/g, "").replace(/\[[0-9a-f]+\]/g, "").slice(0, 6000), g, "read"));
const plain = (t) => JSON.stringify(JSON.parse(t));
/** One month then the random moves. Used for the live game and its reloaded twin. */
function month(E, g, P, B, A, player, r, onAct) {
  g = E.advanceMonth(g, P, B, A);
  if (g.gameOver) return g;
  const n = Math.floor(r() * ACTS * 2);
  for (let i = 0; i < n && !g.gameOver; i++) {
    const c = player.choose(g); if (!c) continue;
    const before = g; let out;
    try { out = player.send(g, c[0], c[1]); } catch (e) { onAct?.(before, null, c, e); E.touched(g); continue; }
    if (out.s && out.s.econ) { if (!out.err || out.s !== g) g = out.s; }
    onAct?.(before, out, c, null, g);
  }
  return g;
}
const reloadAt = new Set(); while (reloadAt.size < Math.min(RELOADS, MONTHS - 13)) reloadAt.add(1 + Math.floor(rng(SEED * 31 + reloadAt.size * 977)() * (MONTHS - 13)) + reloadAt.size);
let shadow = null, broke = 0, reloads = [], sizes = [];
const t0 = Date.now();
for (let m = 1; m <= (+process.env.STOP || MONTHS); m++) {
  if (process.env.MEM && m % 12 === 0) console.log("mem", m, Math.round(process.memoryUsage().rss / 1e6), "rss MB, engine", Math.round((E.rs.__wasm?.memory?.buffer?.byteLength ?? 0) / 1e6), "MB");
  const prev = g, side0 = cashSide(g);
  let first = true;
  const nowRng = r.get();
  let stepPrev = null;
  g = (() => {
    let s;
    try {
      s = month(E, g, P, B, A, player, r, (before, out, c, e, after) => {
        if (first) { first = false; g = before; const d = gap(side0, cashSide(g)); if (Math.abs(d) >= 0.01) note("month moved cash with no ledger entry", depMoved(prev, g), `$${d.toFixed(2)} ${JSON.stringify(split(side0, cashSide(g)))}`, prev, "month"); look(prev, "month", true); invariants(prev, "month"); }
        const why = show(c[0], c[1]); g = before;
        if (e) { log.push("M" + g.month + " " + why + " THREW"); note(`threw in ${c[0]}: ${norm(e.message)}`, "", e.message, before, why); return; }
        if (out.err) { no[`${c[0]}: ${norm(out.err)}`] = (no[`${c[0]}: ${norm(out.err)}`] ?? 0) + 1; if (/undefined|NaN|\bnull\b|panic|unreachable|error:/.test(out.err)) note(`odd refusal text ${c[0]}`, "", out.err, before, why); }
        else did[c[0]] = (did[c[0]] ?? 0) + 1;
        if (after === before) return;
        log.push("M" + g.month + " " + why + (out.err ? " (refused)" : ""));
        const a = cashSide(before), b = cashSide(after), d = gap(a, b);
        g = after;
        if (Math.abs(d) >= 0.01) note(`${c[0]} moved cash with no ledger entry`, "player", `$${d.toFixed(2)} ${JSON.stringify(split(a, b))}`, before, why);
        if (out.err && Math.abs(b.cash - a.cash) > 0.01) note(`${c[0]} refused but moved cash`, "", out.err, before, why);
        if (before.cash >= 0 && after.cash < -0.01) note(`${c[0]} took cash below zero`, "", `${before.cash.toFixed(2)} to ${after.cash.toFixed(2)}`, before, why);
        let w0, w1; try { w0 = E.netWorth(before, P); w1 = E.netWorth(after, P); } catch (x) { note("net worth threw", "", x.message, before, why); }
        if (Number.isFinite(w0) && !Number.isFinite(w1)) note(`net worth not finite after ${c[0]}`, "", w1, before, why);
        const jump = w1 - w0; if ((jump > Math.max(5e4, 0.02 * Math.abs(w0)) || jump < -Math.max(5e4, 0.15 * Math.abs(w0)))) note(`net worth jumped after ${c[0]} ${jump > 0 ? "up" : "down"}`, "", `${Math.round(w0)} to ${Math.round(w1)}, cash ${Math.round(before.cash)} to ${Math.round(after.cash)}`, before, why);
        if (out.msg && /undefined|NaN|null\b/.test(out.msg)) note(`odd message ${c[0]}`, "", out.msg, before, why);
        look(before, why); invariants(before, why);
      });
    } catch (e) { note("month threw: " + norm(e.message), "", e.stack, prev, "month"); throw e; }
    return s;
  })();
  if (first) { const d = gap(side0, cashSide(g)); if (Math.abs(d) >= 0.01) note("month moved cash with no ledger entry", depMoved(prev, g), `$${d.toFixed(2)} ${JSON.stringify(split(side0, cashSide(g)))}`, prev, "month"); look(prev, "month", true); invariants(prev, "month"); }
  for (const n of g.news ?? []) if (n.q === g.month && /undefined|NaN|\bnull\b|Infinity/.test(n.text)) note("odd news text: " + norm(n.text).slice(0, 60), "", n.text, prev, "month");
  if (shadow) {
    shadow.r.set(nowRng === undefined ? shadow.r.get() : shadow.r.get());
    try { shadow.g = month(shadow.E, shadow.g, shadow.P, shadow.B, shadow.A, shadow.player, shadow.r); } catch (e) { note("reloaded game threw", "", e.message, prev, "reload M" + shadow.at); shadow = null; }
    if (shadow) {
      const a = plain(E.checkpoint(g)), b = plain(shadow.E.checkpoint(shadow.g));
      if (a !== b) { const x = JSON.parse(a), y = JSON.parse(b); const ks = [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => JSON.stringify(x[k]) !== JSON.stringify(y[k])); note("a reloaded save plays on differently", ks.join(","), `saved M${shadow.at}, differs M${g.month}`, shadow.saved, "reload"); reloads.push(`M${shadow.at}:DIFF@${g.month}`); shadow = null; }
      else if (--shadow.left === 0 || g.gameOver) { reloads.push(`M${shadow.at}(${shadow.tag}):same ${12 - shadow.left}m`); shadow = null; }
    }
  }
  if (g.gameOver) { broke++; console.log(`seed ${SEED} M${g.month} over: ${JSON.stringify(g.gameOver).slice(0, 160)}`); g = playOn(g, MONEY); known = new Set(faults(g, P).map((x) => x.code + x.where)); }
  if (!shadow && [...reloadAt].some((x) => x <= m) && m < MONTHS - 12) {
    for (const x of [...reloadAt]) if (x <= m) { reloadAt.delete(x); break; }
    const text = E.checkpoint(g), made = makeCity(PROCEDURAL, g.citySeed, { planV: g.cityPlan, size: g.citySize, streets: g.cityStreets });
    const R = await rsEngine(DIR, { copy: true }); R.normalizeParcels(made.parcels);
    const bb = Object.keys(made.parcels);
    const s = JSON.parse(text, reviver); R.reloadTown(made.parcels, made.adjacency);
    if (s.cutOrder?.length || s.splits?.length) {
      R.rs.creation_json("restoreCuts", "[]", JSON.stringify(s, replacer));
      const got = R.rs.creation_json("parcelsDump", "[]", "null"), cut = JSON.parse(JSON.parse(got.slice(got.indexOf("\u0001") + 1)));
      for (const [b, x] of Object.entries(cut)) if (!made.parcels[b]) { made.parcels[b] = x; bb.push(b); }
      for (const sp of s.splits ?? []) if (cut[sp.parent]) made.parcels[sp.parent] = cut[sp.parent];
      R.reloadTown(made.parcels, made.adjacency);
    }
    const q = R.prepareSaveForResume(s);
    if (!q.ok) note("own save refused", "", q.reason, g, "save");
    else {
      const r2 = rng(0); r2.set(r.get()); const pl = makePlayer(R, made.parcels, made.adjacency, r2, { hostile: HOSTILE }); pl.focus.set(player.focus.get());
      const tag = [Object.keys(g.developments ?? {}).length && "building", Object.keys(g.talks ?? {}).length && "talks", g.fund && "fund", Object.keys(g.workouts ?? {}).length && "default", g.cash < 1e5 && "broke", Object.keys(g.holdings).length + " deeds"].filter(Boolean).join("+");
      shadow = { E: R, g: q.state, P: made.parcels, B: bb, A: made.adjacency, r: r2, player: pl, at: g.month, left: 12, tag, saved: g };
    }
  }
}
console.log(`DONE seed ${SEED} hostile ${HOSTILE} months ${MONTHS} in ${Math.round((Date.now() - t0) / 1000)}s broke ${broke} deeds ${Object.keys(g.holdings).length} faults ${kinds.size} ${JSON.stringify([...kinds].map(([k, v]) => [k, v.n]))}`);
console.log("reloads", reloads.join(" ; "));
console.log("did", JSON.stringify(did), "\nnever worked", player.names.filter((n) => !did[n]).join(","));
if (process.env.NO) console.log("refusals", JSON.stringify(Object.entries(no).sort((a, b) => b[1] - a[1]).slice(0, 80)));
