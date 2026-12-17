// THE PLAYER'S ACTIONS IN RUST (RUST_PORT_PLAN.md phase 4): each action the interface calls, run in
// TypeScript and in Rust (engine-rs actions/, action_json) on the same states with the same arguments, and
// the whole state after it, the error, the message and whatever else it returns compared.
//
//   node tools/engine-rs.mjs --typed-state <dir>
//   node test/rs-action.mjs --typed <dir> [--months 6] [--seeds 550991,12007] [--actions drawLoc,...] [--fuzz 3] [--shard i/n] [--cases N] [--held]
//
// The states are a game's months in which the player bought buildings with loans (so a debt action has
// something to act on), each also jittered `--fuzz` times; on odd copies an action's PREP shapes the state
// for its rarer branches. Every action must have changed a state somewhere and refused somewhere, or the
// replay proves nothing about it (the run fails naming it).
import { createRequire } from "node:module";
import { ACTIONS, E, EARLIER, appWhere, bbls, adjacency, city, parcels, rand, replacer, reseed, reviver } from "./rs-action/common.mjs";

// a non-finite number as Rust's answer writes it (actions/mod.rs jn): a marked string where JSON would write null
const FIN = (_k, v) => typeof v === "number" && !Number.isFinite(v) ? `\u0000${v}` : v;
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const TYPED = arg("--typed");
const HELD = process.argv.includes("--held");
if (!TYPED) { console.error("rs-action: --typed <dir> (node tools/engine-rs.mjs --typed-state <dir>)"); process.exit(2); }
const rs = createRequire(import.meta.url)(`${TYPED}/engine_rs.js`);
const MONTHS = Number(arg("--months", 6));
const SEEDS = arg("--seeds", "550991,12007").split(",").map(Number);
const FUZZ = Number(arg("--fuzz", 3));
const CASES = Number(arg("--cases", 0));

{ const n = rs.parcels_load(JSON.stringify(parcels)); if (String(n).startsWith("error")) { console.error(`rs-action: parcels_load: ${n}`); process.exit(1); } }
{ const n = rs.adjacency_load(JSON.stringify(adjacency ?? null)); if (String(n).startsWith("error")) { console.error(`rs-action: adjacency_load: ${n}`); process.exit(1); } }

// the modules' actions (test/rs-action/<module>.mjs, one per engine-rs actions module), merged in alphabetical order:
// an action runs on its own seed, so the order moves nothing but which part of a --shard run takes it
const MODULES = [
  "acquire",
  "assembly",
  "buy",
  "buybox",
  "buying",
  "city",
  "comps",
  "creation",
  "credit",
  "debt",
  "debtreads",
  "deskreads",
  "dev",
  "filings",
  "firmreads",
  "fund",
  "groundlease",
  "jv",
  "leasehold",
  "leasereads",
  "leasing",
  "lendersreads",
  "loanbook",
  "mix",
  "offmarket",
  "opening",
  "owners",
  "paper",
  "peers",
  "portfolio",
  "purchase",
  "queries",
  "reads",
  "recap",
  "renovation",
  "sell",
  "settings",
  "sitegeo",
  "standing",
  "stories",
  "storyline",
  "street",
  "study",
  "takeprivate",
  "valuereads",
  "views",
  "zoning",
];
for (const m of MODULES) Object.assign(ACTIONS, (await import(`./rs-action/${m}.mjs`)).default);

function jitter(o, depth) {
  if (!o || typeof o !== "object" || o.__ta) return;
  for (const k of Object.keys(o)) {
    const v = o[k];
    if (typeof v === "number" && Number.isFinite(v)) o[k] = rand() < 0.15 ? v : v * (rand() * 4 - 1) + (v === 0 && rand() < 0.3 ? rand() - 0.5 : 0);
    else if (depth > 0) jitter(v, depth - 1);
  }
}
const noNegZero = (_k, v) => (Object.is(v, -0) ? 0 : v);
function diff(a, b, path, out, max = 12) {
  if (out.length >= max) return;
  if (typeof a === "number" && typeof b === "number") { if (!Object.is(a, b)) out.push(`${path}: ${a} (TypeScript) vs ${b} (Rust)`); return; }
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") { if (a !== b) out.push(`${path}: ${JSON.stringify(a)?.slice(0, 80)} vs ${JSON.stringify(b)?.slice(0, 80)}`); return; }
  if (Array.isArray(a) !== Array.isArray(b)) { out.push(`${path}: array vs object`); return; }
  if (Array.isArray(a)) {
    if (a.length !== b.length) { out.push(`${path}: length ${a.length} vs ${b.length}`); return; }
    for (let i = 0; i < a.length; i++) diff(a[i], b[i], `${path}[${i}]`, out, max);
    return;
  }
  for (const k of Object.keys(a)) { if (!(k in b)) out.push(`${path}.${k}: only in TypeScript`); else diff(a[k], b[k], `${path}.${k}`, out, max); }
  for (const k of Object.keys(b)) if (!(k in a)) out.push(`${path}.${k}: only in Rust`);
}

/** A purse that buys a few let buildings with a bank's loan, so the months carry the player's debt. */
function buyWithLoans(g) {
  const lots = g.listings.map((l) => ({ l, rec: E.resolveRec(parcels, g, l.bbl) }))
    .filter((x) => x.rec && x.rec.class !== "land" && x.rec.bldgArea > 4000 && x.l.ask > 600_000 && x.l.ask < g.cash * 0.25);
  let n = 0;
  for (const x of lots) {
    if (n >= 3) break;
    for (const prod of ["harbor", "savings", "cordage"]) {
      const r = E.executePurchase(g, parcels, x.l.bbl, x.l.ask, prod, false, 1);
      if (!r.err && r.s.holdings[x.l.bbl]) { g = r.s; n++; break; }
    }
  }
  return g;
}

// --shard i/n: every n-th action from the i-th (CI runs the actions in parts)
const SHARD = (arg("--shard") ?? "0/1").split("/").map(Number);
const STEPS = (arg("--actions") ?? Object.keys(ACTIONS).filter((k) => ACTIONS[k].ts).join(",")).split(",").filter((_, i) => i % SHARD[1] === SHARD[0]);
let checked = 0, bad = 0;
const moved = {}, refused = {}, why = {};
for (const seed of SEEDS) {
  let g = E.firstListings(E.newGame(seed, parcels, 40_000_000, undefined, appWhere(city)), parcels, bbls);
  for (let m = 0; m <= MONTHS; m++) {
    if (m > 0) g = E.advanceMonth(g, parcels, bbls, adjacency);
    if (g.gameOver) g = { ...g, gameOver: null };
    if (m > 0 && Object.keys(g.holdings).length < 3) g = buyWithLoans(g);
    const base = JSON.stringify(g, replacer);
    if (m === 0) EARLIER.first = base;
    for (let f = 0; f <= FUZZ; f++) {
      let text = base;
      { let h = 0x811c9dc5; for (const c of `jitter|${seed}|${g.month}|${f}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0; reseed(h); }
      if (f > 0) { const x = JSON.parse(base); const { month, seed: sd } = x; jitter(x, 0); jitter(x.econ, 1); jitter(x.loc, 0); x.month = month; x.seed = sd; text = JSON.stringify(x); }
      for (const name of STEPS) {
        const A = ACTIONS[name];
        // each action's prep and picks from its own seed (FNV-1a of the action, the seed, the month and the copy), so
        // which actions run beside it (--actions, --shard) does not move its states
        { let h = 0x811c9dc5; for (const c of `${name}|${seed}|${g.month}|${f}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0; reseed(h); }
        // `copies`: a read whose branches turn on the state alone (a goal, a year closed) takes several prepped copies
        const texts = f % 2 === 1 && A.prep ? Array.from({ length: A.copies ?? 1 }, () => { const x = JSON.parse(text); A.prep(x); return JSON.stringify(x); }) : [text];
        for (const text1 of texts) {
          // a read-only query reads one copy of the state for all its cases, and checks Rust's state whole once:
          // every later case must hand back the same text
          const shared = A.read ? JSON.parse(text1, reviver) : null;
          let st0 = null;
          let cs = A.cases(shared ?? JSON.parse(text1, reviver));
          // --cases N: at most N of them on this state (CI), picked by the harness's sequence
          if (CASES && cs.length > CASES) { const keep = []; while (keep.length < CASES) keep.push(cs.splice(Math.floor(rand() * cs.length), 1)[0]); cs = keep; }
          for (const args of cs) {
            const ts = shared ?? JSON.parse(text1, reviver);
            let r;
            try { r = A.ts(ts, args); } catch (err) { if (!f) throw err; continue; }
            // a read-only quote returns a plain object: the state must come back as it went in, and "refused" is a why
            // (or what its `refused` says)
            const { s: after, err, msg, ...rest } = A.read ? { s: st0 ? null : JSON.parse(text1, reviver), err: (A.refused ? A.refused(r) : r?.why) ? (r?.why ?? "refused") : undefined, read: r } : r;
            // --held: the interface's call (src/iface) on the state held in Rust, the month's own slot: an action held
            // per case and its after-state read back (state_held); a read held once for all its cases, each answered on a
            // copy, so every case must find the held state as the first did
            let got;
            if (HELD) {
              if (!A.read || st0 === null) { const h = rs.state_hold(text1); if (h) { console.error(`FAIL  seed ${seed} month ${g.month} fuzz ${f} ${name}: hold: ${h}`); process.exit(1); } }
              const c = rs.iface_call(name, JSON.stringify(args, replacer), !!A.read);
              // an action's third part is its after-state ("" when unchanged): the harness reads the held state whole
              got = c.startsWith("error: ") ? c : `${rs.state_held()}\u0001${c.split("\u0001").slice(0, 2).join("\u0001")}`;
            } else got = rs.action_json(name, JSON.stringify(args, replacer), text1);
            if (got.startsWith("error: ")) { console.error(`FAIL  seed ${seed} month ${g.month} fuzz ${f} ${name}(${JSON.stringify(args)}): ${got}`); process.exit(1); }
            const [st, head, ret] = got.split("\u0001");
            const out = [];
            if (!A.read || st0 === null) { diff(JSON.parse(JSON.stringify(after, replacer)), JSON.parse(st), "$", out); if (A.read) st0 = st; }
            else if (st !== st0) out.push("the state Rust handed back differs from the first case's");
          // `order`: maps whose key ORDER the game reads (a use mix: its first largest share is its dominant use), as
          // paths into the state; each must hold its keys in TypeScript's order
          if (A.order && !out.length && after) {
            const rsS = JSON.parse(st);
            for (const path of A.order(after, args)) {
              const at = (o) => path.reduce((x, k) => x?.[k], o);
              const a = at(after), b = at(rsS);
              if (a && b && Object.keys(a).join() !== Object.keys(b).join()) out.push(`${path.join(".")}: keys ${Object.keys(a).join()} vs ${Object.keys(b).join()}`);
            }
          }
            const h = JSON.parse(head);
            if (!A.read && (err ?? null) !== (h.err ?? null)) out.push(`err: ${JSON.stringify(err)} vs ${JSON.stringify(h.err)}`);
            if ((msg ?? null) !== (h.msg ?? null)) out.push(`msg: ${JSON.stringify(msg)} vs ${JSON.stringify(h.msg)}`);
            if (A.read) diff(JSON.parse(JSON.stringify(rest.read, FIN) ?? "null"), JSON.parse(ret, noNegZero), "return", out);
            else if (Object.keys(rest).length || ret !== "null") diff(JSON.parse(JSON.stringify(Object.keys(rest).length ? rest : null, FIN)), JSON.parse(ret, noNegZero), "return", out);
            checked++;
            // refused: an err, or (an action that returns the state alone) the state as it was handed
            const same = !A.read && !err && JSON.stringify({ ...after, monthReserve: undefined }, replacer) === JSON.stringify({ ...JSON.parse(text1, reviver), monthReserve: undefined }, replacer);
            if (err || same) refused[name] = (refused[name] ?? 0) + 1; else moved[name] = (moved[name] ?? 0) + 1;
            // which refusal (its first words, and whether the standing note rides on it): the branches a replay reached
            { const k = A.tag ? `${name}: ${A.tag(rest.read, args)}` : `${name}: ${same ? "unchanged" : err ? err.slice(0, 28) + (/ The bank cut| standing/.test(err) ? " +standing" : "") : `done${msg ? ` · ${msg.replace(/[\d$,.]+/g, "#").slice(0, 34)}` : ""}`}`; why[k] = (why[k] ?? 0) + 1; }
            // a list of docket items: which kinds the replay reached (the key's first word; a balloon by its kind)
            if (A.kinds && Array.isArray(rest.read)) for (const it of rest.read) { const ks = String(it.key).split(":"); const k = `${name}: kind ${ks[0] === "balloon" ? `balloon:${ks[ks.length - 1]}` : ks[0]}${it.critical ? " (critical)" : it.soft ? " (soft)" : ""}`; why[k] = (why[k] ?? 0) + 1; }
            if (out.length) { bad++; console.error(`FAIL  seed ${seed} month ${g.month} fuzz ${f} ${name}(${JSON.stringify(args).slice(0, 80)}):\n        ${out.join("\n        ")}`); }
          }
        }
      }
    }
    EARLIER.prev = base;
  }
  EARLIER.first = EARLIER.prev = null;
  console.log(`ok    seed ${seed}: ${STEPS.length} action(s) on ${MONTHS + 1} states, each also ${FUZZ} times jittered`);
}
for (const [k, n] of Object.entries(why).sort()) console.log(`      ${k}: ${n}`);
for (const name of STEPS) {
  console.log(`      ${name}: done ${moved[name] ?? 0}, refused ${refused[name] ?? 0}`);
  // (a sampled run, --cases, cannot promise both sides of every action: there it is a note, and the full run is the proof)
  if (!moved[name] || (!refused[name] && !ACTIONS[name].oneSided && !ACTIONS[name].noWhy)) {
    if (CASES) console.log(`note  ${name} was never ${moved[name] ? "refused" : "done"} in this sample`);
    else { console.error(`FAIL  ${name} was never ${moved[name] ? "refused" : "done"}: the replay proves nothing about that side`); bad++; }
  }
}
console.log(bad ? `rs-action: ${bad} of ${checked} replays differ` : `rs-action: ${STEPS.join(", ")} in Rust leave every value as TypeScript does (${checked} replays)`);
process.exit(bad ? 1 : 0);
