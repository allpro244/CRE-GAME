// The months played ahead (state/simClient.ts, state/nativeMonth.ts MonthsAhead) against an engine of a few lines, whose
// months are quick, so that thousands of clicks, turns, decisions, loads and stops fall in every order there is: whatever
// the order, the game on screen is the one a single thread would have played, with the lots it cut, and no click waits
// for ever. The engine's threads answer in turn, late, and fail now and then. (On the real engine: month-chain.mjs.)
// Run with node test/months-ahead.mjs [first seed] [seeds].
import assert from "node:assert/strict";
import { build } from "esbuild";

const bundle = await build({
  stdin: { contents: 'export * from "@/state/simClient"; export {nativeHeld, nativeLaneTown, forgetLaneTown} from "@/state/nativeMonth"; export {sendState, passedAs, decodeNativeState} from "@/iface/runtime";', resolveDir: process.cwd() },
  alias: { "@": "./src" }, platform: "node", format: "esm", bundle: true, write: false,
  plugins: [{ name: "engine", setup(b) { b.onLoad({ filter: /godot.engineClient\.ts$/ }, () => ({ contents: "export const nativeEngine = globalThis.testEngine, engineLog = () => {};" })); } }],
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
let seed = 1;
const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;

// THE MONTH: what it was, the lots of the town it was played on, and every month before it, in one number
const hash = text => { let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h; };
// (a loan with a test ahead has a second question asked, which must read the same month as the first: a small test, which stops nothing)
const start = (month, of) => ({ month, path: hash(`${of}`), cash: 0, registerMix: {}, cutOrder: [], holdings: of.endsWith("7") ? {} : { lot: { bbl: "lot", loan: { balance: 1, minDSCR: 1, maxLTV: 0, maturityM: 1e9 } } }, a: 1, b: 2, c: 3, d: 4 });
function month(s, table) {
  const path = hash(`${s.path} ${s.month} ${s.cash} ${Object.keys(table).sort()}`), cut = path % 6 === 0, over = path % 61 === 0;
  if (cut) table[`cut${path}`] = { area: path % 100 };
  return { s: { ...s, month: s.month + 1, path, cutOrder: cut ? [...s.cutOrder, `cut${path}`] : s.cutOrder, ...(over ? { gameOver: { month: s.month + 1 } } : {}) }, cut, over };
}
const stops = s => s.gameOver ? { key: "over", label: "Over" } : Math.floor(s.path / 100) % 6 === 0 ? { key: `card${s.path}`, label: "A card" } : null;

let holds = 0;   // whole states sent as text
let halves = 0;   // months asked half their questions after the next was played
let lanes, waiting, dropped, most, failing, free, answers, late;
const reset = () => { lanes = [0, 1, 2].map(() => ({ held: null, table: null, tail: Promise.resolve(), runs: 0, towns: 0 })); waiting = new Map(); dropped = 0; most = 0; answers = Promise.resolve(); };
async function job(lane, name, a, b) {
  const L = lanes[lane], held = () => { assert.ok(L.held, `lane ${lane} holds nothing to ${name}`); return L.held; };
  await sleep(rand() < 0.3 ? rand() * 2 : 0);
  if (failing && lane && rand() < 0.01) { L.held = null; throw new Error("error: the engine stopped: on purpose"); }
  switch (name) {
    case "parcels_load": L.table = JSON.parse(a); L.towns++; return "";   // (a state it holds stays)
    case "adjacency_load": return "";
    case "month_table": return "[]";
    case "month_run_held": {
      const { guess } = JSON.parse(a), s = held();
      assert.equal(guess !== undefined, lane === 1);
      // (the lots are cut at its first step: dropped after it, the month leaves them in this thread's table)
      let r = null;
      for (let step = 0; step < 4; step++) {
        if (guess <= dropped) { L.held = null; return r?.cut ? "error: dropped, lots cut" : "error: dropped"; }
        r ??= month(s, L.table);
        await sleep(rand() * (rand() < 0.3 ? 12 : 2));
      }
      L.held = r.s; L.runs++;
      return JSON.stringify({ at: null, cut: r.cut, over: r.over });
    }
    case "state_hold": holds++; L.held = JSON.parse(a); return "";
    case "state_patch": {
      if (!L.held) return "error: no state held";
      const { keys, set } = JSON.parse(a);
      L.held = Object.fromEntries(keys.map(k => [k, k in set ? set[k] : L.held[k]]));
      return "";
    }
    case "state_lend":
      if (!L.held) return "error: no state held";
      if (b[0] === "+") waiting.delete(b.slice(1)); else waiting.clear();
      if (waiting.size > 13) waiting.delete(waiting.keys().next().value);
      waiting.set(a, L.held); most = Math.max(most, waiting.size);
      return "";
    case "state_take":
      if (!waiting.has(a)) return "error: no such state passed";
      L.held = waiting.get(a);
      waiting.delete(a);
      return "";
    case "pc_free_mb": return free;
    case "state_drop": L.held = null; return "";
    case "state_held":
      if (b) return waiting.has(b) ? JSON.stringify(waiting.get(b)) : "error: no such state passed";
      return JSON.stringify(held());
    case "iface_call": {
      const s = held(), [arg] = JSON.parse(b), stop = stops(s);
      if (a === "loanTestAhead") { L.asked = s.month; return "\u0001" + JSON.stringify(s.path % 3 ? { fails: { kind: "DSCR", testM: s.month + 6, need: 1, at: 1, limit: 2 } } : null); }
      if (a === "fundableNow") { if (s.month !== L.asked) halves++; return "\u00011000000"; }
      return "\u0001" + JSON.stringify(a === "stopRuleData" ? { seen: [], before: [], dueAtStart: [], swansBefore: [], from: s.month } : (assert.equal(a, "stopAt"), arg.from < s.month ? stop : null));
    }
    case "creation_json": return "\u0001" + JSON.stringify(JSON.stringify(L.table));
    default: throw new Error(`no call ${name}`);
  }
}
globalThis.testEngine = {
  ready: () => true,
  // each thread does its jobs in turn, and a drop goes past them; the page hears the answers in turn, some of them late
  call(name, a = "", b = "", n = 0, read = false, lane = 0) {
    if (name === "month_drop") { dropped = Math.max(dropped, Number(a)); return Promise.resolve(""); }
    const { tail } = lanes[lane], done = tail.then(() => job(lane, name, a, b));
    lanes[lane].tail = done.catch(() => {});
    return new Promise((yes, no) => done.then(r => () => yes(r), e => () => no(e)).then(tell => { answers = answers.then(async () => { await late; await sleep(rand() < 0.2 ? rand() * 4 : 0); tell(); }); }));
  },
};
const { primeAhead, dropNativeGuess, monthOffThread, spanOffThread, nativeHeld, nativeLaneTown, forgetLaneTown, sendState, passedAs, decodeNativeState } =
  await import("data:text/javascript;base64," + Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const lane0 = (c, a, b, n, read) => testEngine.call(c, a, b, n, read);

async function play(first) {
  seed = first * 7919 + 1; reset(); late = undefined;
  forgetLaneTown(0); forgetLaneTown(1);
  failing = first % 3 === 0;
  free = ["", "0.001", "64000"][first % 4] ?? "0.004";   // (how many months may wait goes by it: a month here is some 200 letters)
  let game, parcels, bbls, alone, table, busy = false, onLane = false, timer, filling = Promise.resolve(), what = "", run = 0;
  const count = { months: 0, turns: 0, ahead: 0 };
  const inTime = (p) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(`seed ${first}: ${what} waits for ever`)), 5000); })]).finally(() => clearTimeout(t)); };
  // state/store.ts and state/nativeReads.ts: what is on screen, the months after it a moment later, lane 0 for the screens
  const later = () => { clearTimeout(timer); timer = setTimeout(() => { if (!busy) primeAhead(game, parcels, null, []); }, rand() * 12); };
  const show = (next) => {
    game = next;
    dropNativeGuess(game, parcels);
    later();
    filling = filling.then(async () => {
      const s = game;
      if (onLane || nativeHeld.get() === s) return;
      await nativeLaneTown(parcels, null, s.cutOrder.length, lane0);
      const was = nativeHeld.get(), at = nativeHeld.revision();
      const r = await sendState(s, lane0, was);
      if (r === "" && nativeHeld.revision() === at && game === s) nativeHeld.set(s);
    });
  };
  const open = () => {
    const of = `${first} ${rand()}`;
    alone = start(Math.floor(rand() * 200), of); table = { [`lot${of}`]: { area: 1 } };
    parcels = structuredClone(table); bbls = Object.keys(parcels);
    dropNativeGuess();
    show(decodeNativeState(JSON.stringify(alone)));
  };
  const same = () => {
    assert.deepEqual(JSON.parse(JSON.stringify(game)), alone, `seed ${first}: ${what}: another state`);
    assert.deepEqual(parcels, table, `seed ${first}: ${what}: another town`);
    assert.deepEqual(bbls, Object.keys(table), `seed ${first}: ${what}: other lots`);
  };
  const act = async (f) => { busy = true; try { return await inTime(f()); } finally { busy = false; } };
  const hold = async (f) => { onLane = true; try { await filling; return await f(); } finally { onLane = false; } };
  open();
  for (let i = 0; i < 250; i++) {
    // now and then a run of clicks while the page is too busy to hear the engine
    if (!run && rand() < 0.08) { run = 4; await sleep(rand() * 60); late = sleep(rand() * 30); }
    const p = run ? 0.5 : rand();
    if (run) run--;
    if (alone.gameOver || p < 0.02) { what = "a load"; open(); }
    else if (p < 0.6) {
      what = `${i}: a month from ${game.month}`;
      const next = await act(() => monthOffThread(game, parcels, bbls, null, hold));
      alone = month(alone, table).s; count.months++;
      show(next); same();
    } else if (p < 0.7) {
      what = `${i}: a turn from ${game.month}`;
      const cap = 1 + Math.floor(rand() * 12), r = await act(() => hold(() => spanOffThread(game, parcels, bbls, null, cap, [])));
      let n = 0, card = null;
      while (n < cap && !card) { alone = month(alone, table).s; n++; card = stops(alone); }
      assert.deepEqual([r.months, r.key], [n, card?.key], `seed ${first}: ${what}: another stop`);
      count.turns++; count.ahead += r.ahead ?? 0;
      show(r.s); same();
    } else if (p < 0.75) { what = "a decision"; alone = { ...alone, cash: alone.cash + 1 }; show({ ...game, cash: game.cash + 1 }); }
    else await sleep(rand() * (rand() < 0.3 ? 250 : 25));
  }
  clearTimeout(timer);
  dropNativeGuess();
  await inTime(filling);
  assert.ok(most <= 13, "a turn's months and the one on screen wait at most");
  return { ...count, lane0: lanes[0].runs, lane1: lanes[1].runs, towns: lanes[1].towns };
}
// A MONTH'S OLD NEWS PUT AWAY AS IT LANDS, before lane 0 has the month: a state of the page's own, one field from one that
// waits in the engine and all but a few from the one lane 0 holds. It was written out whole, 59 MB twice in a long game.
{
  reset(); failing = false; free = ""; forgetLaneTown(0); forgetLaneTown(1);
  const parcels = { lot: { area: 1 } }, before = decodeNativeState(JSON.stringify(start(4, "news")));
  const landed = JSON.stringify({ ...start(5, "newer"), cash: 9, a: 5, b: 6, c: 7, d: 8, holdings: {}, alerts: [{ id: 1 }] });
  const on = decodeNativeState(landed);
  lanes[0].held = JSON.parse(JSON.stringify(before)); waiting.set("month5", JSON.parse(landed)); passedAs(on, "month5");
  const quiet = { ...on, alerts: [] };
  holds = 0;
  nativeHeld.set(null);                              // (the screens' reads put it on lane 0 ...)
  const put = sleep(20).then(() => sendState(quiet, lane0, before)).then((r) => { assert.equal(r, ""); nativeHeld.set(quiet); });
  await nativeLaneTown(parcels, null, 0, lane0);
  primeAhead(quiet, parcels, null, []);              // (... and the months after it start meanwhile)
  await put;
  assert.deepEqual(lanes[0].held, JSON.parse(JSON.stringify(quiet)), "lane 0 holds the month with its news put away");
  const next = await monthOffThread(quiet, parcels, ["lot"], null, (f) => f());
  assert.deepEqual(JSON.parse(JSON.stringify(next)), month(JSON.parse(JSON.stringify(quiet)), { lot: { area: 1 } }).s, "and the month after it is its own");
  assert.equal(holds, 0, "nothing was sent whole");
  dropNativeGuess();
}
const [from = 1, seeds = 24] = process.argv.slice(2).map(Number), all = [];
for (let s = from; s < from + seeds; s++) all.push(await play(s));
assert.equal(halves, 0, "a month was asked its second question on the state of the month after it");
const sum = k => all.reduce((t, x) => t + x[k], 0);
console.log(`${seeds} games, ${sum("months")} Month clicks and ${sum("turns")} turns among loads, decisions and failures: the same states, stops and lots as one thread's. Months: ${sum("lane0")} played on lane 0, ${sum("lane1")} on lane 1; turns began with ${sum("ahead")} months ready; lane 1 was given the town ${sum("towns")} times`);
process.exit(0);
