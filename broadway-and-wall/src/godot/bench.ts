// THE PC BENCHMARK, the page's half (owner, 2026-12-16; godot/bench.gd is the other half, tools/bench.ps1 runs it).
// On only when Godot opens the page with ?bench=1 ("Broadway and Wall.exe" -- --pcbench). It plays a fixed script:
//   1. a new game (b-size, b-dev, b-seed; the economy's own seed pinned by b-runseed) timed from "Break ground"
//      to playing and to Godot having built the city;
//   2. camera passes Godot flies at each graphics quality, and the same passes with one system switched off at a
//      time (what each costs);
//   3. at each checkpoint year (b-years): Advance 1 mo (x3), 1 yr and Skip, timed from the click to the new month,
//      with the engine's own eng-month times and whether either side froze meanwhile; then Portfolio, Market,
//      Leasing, Capital, City and a property file opened twice each, timed to the last change on screen;
//   4. everything to Godot ({t:"bench-save"}), which writes one JSON file next to the game.
// THE ONE THE PLAYER GETS (Benchmark.cmd, owner 2026-12-21: "only 1 bench mark I can click on and walk away from") is
// --pcbench-cam=one: start-up, the camera at every quality and what each system costs at Ultra, three years of months,
// then the clicks, in one game. The camera flies first: month 0, its hour, weather and window pinned (bench.gd _part), so
// runs compare. Each part has its own time limit and error, and is saved as it goes. The rest is for developers.
// Page→Godot messages are counted by type and size, and the bridge's own work on each store change is timed by
// part (benchTime in bridge.ts), so a slow click can be traced to the message rebuilt on it.
// Nothing here changes a rule or a number: it only presses the game's own buttons.
import { godotMessage } from "./message";
import { useStore } from "@/state/store";
import { newsWaiting } from "@/state/newsAway";
import { riseNow, riseSubscribe } from "@/state/cityRise";
import { DECIDE, runClicks } from "./benchClicks";
import { ifaceTotals } from "@/iface/runtime";
import { deleteSave, hasCuts } from "@/state/saves";

const P = typeof location !== "undefined" ? new URLSearchParams(location.search) : new URLSearchParams();
export const BENCH = P.get("bench") === "1";
const num = (k: string, d: number) => { const v = Number(P.get(k)); return Number.isFinite(v) && v > 0 ? v : d; };
/** the economy's seed for a benchmark run (store.ts startRun): the same months every run */
export const benchRunSeed = (): number | undefined => (BENCH ? num("brunseed", 777) >>> 0 : undefined);

type Agg = Record<string, { n: number; kb: number; ms: number; max: number }>;
const add = (a: Agg, k: string, kb: number, ms: number) => {
  const r = a[k] ?? (a[k] = { n: 0, kb: 0, ms: 0, max: 0 });
  r.n++; r.kb += kb; r.ms += ms; r.max = Math.max(r.max, ms);
};
const round = (a: Agg) => Object.fromEntries(Object.entries(a).map(([k, r]) =>
  [k, { n: r.n, kb: Math.round(r.kb * 10) / 10, ms: Math.round(r.ms * 100) / 100, max_ms: Math.round(r.max * 100) / 100 }]));
let segOut: Agg = {}, segFn: Agg = {};
const allOut: Agg = {}, allFn: Agg = {};
const engLines: Record<string, unknown>[] = [];
// each month the engine was asked to run: when it was asked and when its answer came
const asked = new Map<number, number>();
const engRuns: { s: number; e: number }[] = [];
// and each time the page asked for a whole state (the month's, or the one played ahead) until its last piece was in
const askedState = new Map<number, number>(), stateParts = new Map<number, number>();
const stateRuns: { s: number; e: number }[] = [];
const stateIn = (id: number) => { stateRuns.push({ s: askedState.get(id)!, e: performance.now() }); askedState.delete(id); stateParts.delete(id); };

/** every page→Godot message (bridge.ts send): its type and size */
export function benchTap(m: { t?: string }, bytes: number): void {
  if (!BENCH) return;
  const t = String(m.t ?? "?");
  add(segOut, t, bytes / 1024, 0); add(allOut, t, bytes / 1024, 0);
  if (t === "eng-month") engLines.push({ ...(m as object), at: Math.round(performance.now()) });
  if (t === "eng") { const c = m as { id: number; call?: string }; if (c.call === "month_run_held") asked.set(c.id, performance.now()); else if (c.call === "state_held" || c.call === "state_release" || c.call === "state_pass") askedState.set(c.id, performance.now()); }
}
/** the bridge's work on a store change, by part */
export function benchTime<T>(name: string, fn: () => T): T {
  if (!BENCH) return fn();
  const t0 = performance.now();
  try { return fn(); } finally { const d = performance.now() - t0; add(segFn, name, 0, d); add(allFn, name, 0, d); }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** the next frame; a page Windows is not showing gets none, so not for ever */
const frame = () => new Promise<void>((r) => { requestAnimationFrame(() => r()); setTimeout(r, 1000); });
async function until(f: () => boolean, maxMs: number, step = 100): Promise<boolean> {
  const t0 = performance.now();
  while (!f()) { if (performance.now() - t0 > maxMs) return false; await sleep(step); }
  return true;
}

// Godot's answers
type Msg = { t?: string; id?: number; name?: string; stats?: unknown; ms?: number; at?: number; path?: string; absent?: boolean };
const waiters: { f: (m: Msg) => boolean; r: (m: Msg | null) => void }[] = [];
function onGodot(ev: Event): void {
  const m: Msg | null = godotMessage(ev);
  if (m?.t === "eng-r" && asked.has(m.id!)) { engRuns.push({ s: asked.get(m.id!)!, e: performance.now() }); asked.delete(m.id!); }
  if (m?.t === "eng-r" && askedState.has(m.id!)) stateIn(m.id!);
  if (m?.t === "eng-part" && askedState.has(m.id!)) {
    const got = (stateParts.get(m.id!) ?? 0) + 1;
    if (got >= (m as { of?: number }).of!) stateIn(m.id!); else stateParts.set(m.id!, got);
  }
  if (!m?.t?.startsWith("bench-")) return;
  for (const w of waiters.splice(0)) { if (w.f(m)) w.r(m); else waiters.push(w); }
}
function waitFor(f: (m: Msg) => boolean, maxMs: number): Promise<Msg | null> {
  return new Promise((r) => {
    const w = { f, r };
    waiters.push(w);
    setTimeout(() => { const i = waiters.indexOf(w); if (i >= 0) { waiters.splice(i, 1); r(null); } }, maxMs);
  });
}

// the page's own frames and long tasks: is the panel layer frozen?
let rafLast = 0, rafMax = 0, rafN = 0;
/** [K] What is kept of the long game's time for saving it and opening it: a year-30 Great City takes 7 s of the two in the cloud. */
const WAITS_MS = 20000;
/** The save the benchmark makes and deletes again: a name no player has given one. */
const BENCH_SLOT = "Benchmark (temporary)";
const longTasks: { s: number; d: number }[] = [];
function watchPage(): void {
  const tick = () => { const n = performance.now(); if (rafLast) rafMax = Math.max(rafMax, n - rafLast); rafLast = n; rafN++; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) longTasks.push({ s: e.startTime, d: e.duration }); })
      .observe({ type: "longtask", buffered: true });
  } catch { /* no long-task timing */ }
}
type Window0 = { t0: number; raf0: number };
const open = (): Window0 => { rafMax = 0; rafN = 0; segOut = {}; segFn = {}; return { t0: performance.now(), raf0: rafN }; };
function close(w: Window0) {
  const t1 = performance.now();
  const lt = longTasks.filter((x) => x.s + x.d >= w.t0 && x.s <= t1);
  return {
    page_frames: rafN, page_max_gap_ms: Math.round(rafMax), page_fps: Math.round((rafN / Math.max(1, t1 - w.t0)) * 10000) / 10,
    long_tasks: lt.length, long_task_ms: Math.round(lt.reduce((a, x) => a + x.d, 0)), longest_task_ms: Math.round(Math.max(0, ...lt.map((x) => x.d))),
    sent: round(segOut), bridge_work: round(segFn),
  };
}
const heap = () => {
  const m = (performance as unknown as { memory?: { usedJSHeapSize: number; totalJSHeapSize: number } }).memory;
  return m ? { js_heap_mb: Math.round(m.usedJSHeapSize / 1048576), js_heap_total_mb: Math.round(m.totalJSHeapSize / 1048576) } : {};
};
// the panel is up when the page has stopped changing for a while (the desks render in a transition)
async function settled(quietMs: number, maxMs: number, t0: number): Promise<number> {
  let last = performance.now();
  const mo = new MutationObserver(() => { last = performance.now(); });
  mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  await until(() => performance.now() - last > quietMs, maxMs, 25);
  mo.disconnect();
  return Math.round(last - t0);
}

// THE GAME'S POP-UPS STAY OUT OF A BENCHMARK (owner, 2026-12-17: "pop ups ruin it"): the cards, toasts, the
// year review, milestone flashes, the primer offer and the chips over buildings would cover the city mid-pass
// and land in the frame times. Hidden for the run only; the desks being timed are not touched.
const QUIET = [".milestone-flash", ".delivery-ceremony", ".primer-offer", ".lease-toasts",
  ".toast-stack", ".map-pop", ".godot-hover-tip", ".alert-back", ".modal-layer-default"];
function quietPopups(): void {
  const st = document.createElement("style");
  st.id = "bench-quiet";
  st.textContent = `${QUIET.join(", ")} { display: none !important; }`;
  document.head.appendChild(st);
}

/** the one line over the game while it tests itself: the launcher's own window is behind it */
function banner(text: string): void {
  const id = "bench-banner";
  const el = document.getElementById(id) ?? document.body.appendChild(Object.assign(document.createElement("div"), { id }));
  el.style.cssText = "position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:2147483647;pointer-events:none;padding:8px 18px;border-radius:6px;background:rgba(10,14,20,.88);color:#fff;font:600 16px system-ui,sans-serif;white-space:nowrap";
  el.textContent = text;
}
/** the one benchmark's parts in order: what each is called, and the minutes after which it stops itself (bench.ps1 stops the game a little later) */
const ONE: Record<string, { title: string; min: number }> = {
  start: { title: "opening the city", min: 5 }, graphics: { title: "graphics, Low to Ultra", min: 15 },
  months: { title: "three years of months", min: 8 }, clicks: { title: "click delay", min: 10.5 },
  long: { title: "a long game", min: 7 },
  tour: { title: "a second, bigger town", min: 5 },   // in a game of its own, after everything else (bench.ps1)
};

// (not while months are being timed, as in every benchmark so far)
let keepCards = false;
function dismissCards(): void {
  if (keepCards) return;
  for (let n = 40; n > 0; n--) {
    const s = useStore.getState();
    if (!newsWaiting(s.game, s.newsAway).length || s.ticking || s.advancing) return;
    s.dismissAlert();
  }
}

export function runBench(send: (m: object) => void): void {
  if (!BENCH) return;
  quietPopups();
  // cards no setting silences (the central bank moving, a swan) are dismissed as they arrive: between months only, as
  // the game refuses it while one turns and says so in a toast, which would bring us straight back here
  useStore.subscribe((s) => { if (newsWaiting(s.game, s.newsAway).length && !s.ticking && !s.advancing) setTimeout(dismissCards, 0); });
  document.addEventListener("message", onGodot);
  watchPage();
  void script(send).catch((e) => {
    console.error("bench failed", e);
    // Keep completed passes even if a later segment throws.
    const partial = (window as unknown as { __bench?: object }).__bench;
    send({ t: "bench-save", page: { ...partial, error: String((e as Error)?.stack ?? e) } });
  });
}

async function script(send: (m: object) => void): Promise<void> {
  const cfg = {
    town: P.get("btown") || "somewhere", size: P.get("bsize") ?? "giant", dev: P.get("bdev") ?? "metropolis", seed: num("bseed", 20261216) >>> 0,
    cam: P.get("bcam") ?? "full", secs: num("bsecs", 30), years: (P.get("byears") ?? "1,10,20").split(",").map(Number).filter((y) => y > 0),
    runSeed: benchRunSeed(), maxMin: num("bmax", 240), rust: P.get("rust") !== "off",
    qs: (P.get("bq") ?? "").split(",").filter(Boolean),   // only these qualities (the last one for the parts and the hero)
  };
  const one = cfg.cam === "one";
  if (one || cfg.cam === "clicks") cfg.years = [];
  const out: Record<string, unknown> & { log: string[] } = { cfg, log: [], errors: [] as string[] };
  (window as unknown as { __bench?: unknown }).__bench = out;   // the run so far (F12: __bench.log)
  const T = performance.now();
  const say = (s: string) => { out.log.push(`${Math.round((performance.now() - T) / 1000)}s ${s}`); console.log("BENCH", s); };
  window.addEventListener("error", (e) => (out.errors as string[]).push(String(e.message)));
  const overBudget = () => (performance.now() - T) / 60000 > cfg.maxMin;
  // SAVED AS IT GOES (the owner's first PC run stopped in year 1 and left no file): at most every 20 s, between
  // two measured stretches, so the writing never lands in one
  let lastSave = performance.now(), whole = false;
  const saveSoFar = (now = false) => {
    // (one queued as the last stretch ended would land after the whole file and mark it unfinished)
    if (whole || (!now && performance.now() - lastSave < 20000)) return;
    lastSave = performance.now();
    out.total_min = Math.round((performance.now() - T) / 6000) / 10;
    send({ t: "bench-save", page: out, partial: true });
  };
  const st = () => useStore.getState();
  let segId = 0;
  const seg = async (name: string, body: () => Promise<Record<string, unknown>>) => {
    const w = open();
    send({ t: "bench-seg", name, on: true });
    const r = await body();
    const done = waitFor((m) => m.t === "bench-seg-done" && m.name === name, 60000);
    send({ t: "bench-seg", name, on: false });
    const g = await done;
    if (!g) say(`no frames from Godot for ${name}`);
    say(`${name}: ${JSON.stringify(r).slice(0, 160)}`);
    const res = { name, ...r, page: close(w), godot: g?.stats ?? null, ...heap() };
    setTimeout(saveSoFar, 0);
    return res;
  };
  const cam = async (pass: string, q: string, secs: number, off: string[] = [], cost = false) => {
    calm();
    await sleep(300);
    const id = ++segId;
    const w = open();
    const done = waitFor((m) => m.t === "bench-done" && m.id === id, (secs + 60) * 1000);
    send({ t: "bench-cam", id, pass, q, secs, off, cost });
    const g = await done;
    const res = { pass, q, secs, off, page: close(w), godot: g?.stats ?? null, ...(g?.absent ? { absent: true } : {}) };
    setTimeout(saveSoFar, 0);
    return res;
  };
  // nothing over the city: no desk, no card, no clock running (the city pauses its life under a desk)
  const calm = () => {
    const s = st();
    if (s.page !== "none") s.setPage("none");
    if (s.autoplay) s.setAutoplay(0);
    useStore.setState({ yearReviewY: null, yearReviewOpen: false, deliveryCeremony: null, deliveriesWaiting: [], milestoneFlash: null });
  };

  // one part of the one benchmark: what stops it is written down, and the next one runs
  const parts: Record<string, unknown>[] = [];
  if (one) out.parts = parts;
  // `after`: what is measured once the part itself is, and counts in the file, whatever comes of it: a page that dies in it
  // leaves a part that is done.
  const part = async (name: string, body: (until: number) => Promise<void>, after?: (end: number) => Promise<void>) => {
    if (!one) return body(Infinity);
    const names = Object.keys(ONE).slice(0, num("bof", 5)), left = names.length - names.indexOf(name) - 1;
    send({ t: "bench-part", name });
    banner(`Benchmark, part ${names.length - left} of ${names.length}: ${ONE[name].title}. ${left ? `${left} left after this.` : "The last one."} You can walk away.`);
    const t0 = performance.now(), rec: Record<string, unknown> = { name, at_ms: Math.round(t0 - T) };
    parts.push(rec);
    try { await body(t0 + ONE[name].min * 60000); } catch (e) { rec.error = String((e as Error)?.message ?? e); say(`${name}: ${rec.error}`); }
    keepCards = false;
    rec.secs = Math.round((performance.now() - t0) / 1000);
    saveSoFar(true);
    if (after && !rec.error) {
      try { await after(t0 + ONE[name].min * 60000); } catch (e) { say(`after ${name}: ${String((e as Error)?.message ?? e)}`); }
      saveSoFar(true);
    }
    await sleep(500);
  };

  // ---------------------------------------------------------------- 1. start-up
  await part("start", async () => {
    await until(() => st().phase !== "boot", 60000, 10);
    out.menu = { page_opened_unix: Math.round(performance.timeOrigin), menu_unix: Math.round(performance.timeOrigin + performance.now()) };
    await sleep(1500);
    say(`start: ${cfg.town} / ${cfg.size} / ${cfg.dev}, seed ${cfg.seed}, run seed ${cfg.runSeed}, rust ${cfg.rust}`);
    const startup = await seg("startup", async () => {
      const t0 = performance.now();
      let tCity = 0, tDealt = 0, tBuilt = 0;
      const built = waitFor((m) => m.t === "bench-built", 30 * 60000).then((m) => { tBuilt = performance.now() - t0; return m; });
      const unsub = riseSubscribe(() => { if (!tCity && riseNow().cut) tCity = performance.now() - t0; if (!tDealt && riseNow().dealt === 1) tDealt = performance.now() - t0; });
      // (the click test buys fifty buildings: a sandbox firm with the cash for them, in the same town and economy)
      const rich = one || cfg.cam === "clicks";
      await st().startRun(cfg.town, cfg.size as never, cfg.dev as never, rich ? 5_000_000_000 : undefined, rich ? { sandbox: true } : {}, cfg.seed);
      const tPlaying = performance.now() - t0;
      // (a town the game does not have opens as the usual one: the results must not carry the other's name)
      const opened = st().game?.cityIsland;
      if (opened !== undefined && opened !== cfg.town) throw Error(`asked for the town "${cfg.town}" and got "${opened}"`);
      if (!st().game) return { load_error: st().loadError, break_ground_to_playable_ms: null };   // it never opened: nothing to wait for
      const b = await built;
      unsub();
      // playable: the city drawn and 60 frames on the page since
      for (let i = 0; i < 60; i++) await frame();
      const g = st().game;
      return {
        break_ground_to_town_ms: Math.round(tCity), break_ground_to_dealt_ms: Math.round(tDealt), break_ground_to_playing_ms: Math.round(tPlaying),
        break_ground_to_city_built_ms: Math.round(tBuilt), godot_city_build_ms: b?.ms ?? null,
        break_ground_to_playable_ms: Math.round(performance.now() - t0), load_error: st().loadError,
        lots: st().parcels ? Object.keys(st().parcels!).length : 0, start_month: g?.month ?? null,
        // Native months use no page workers. Do not query the retired
        // TypeScript helper pool or count this as native engine threads.
        page_cores: navigator.hardwareConcurrency ?? null,
        sim_helpers: 0,
        page_wasm_fetches: performance.getEntriesByType("resource").filter((e) => e.name.includes("engine_rs_bg.wasm")).length,
      };
    });
    out.startup = startup;
    say(`playable in ${(startup as unknown as { break_ground_to_playable_ms: number }).break_ground_to_playable_ms} ms`);
    if (!st().game) throw Error(`the city did not open: ${st().loadError ?? "no reason given"}`);
    void deleteSave(BENCH_SLOT).catch(() => {});   // (left by a run that was stopped)
    // no cards for the run (a new game turns them back on: store.ts startRun)
    st().setAlertsOff(true);
    calm();
    await sleep(4000);
    if (!one) out.idle = await seg("idle-city", async () => { await sleep(10000); return {}; });
  });
  if (!st().game || parts[0]?.error) { whole = true; send({ t: "bench-save", page: out }); return; }

  const monthsSince = (n: number) => engLines.slice(n);
  const span = async (kind: "year" | "skip") => {
    const g0 = st().game;
    const e0 = engLines.length;
    const t0 = performance.now();
    if (kind === "year") st().advanceYear(); else st().advanceUntil();
    await until(() => st().advancing, 2000, 5);
    await until(() => !st().advancing, 60 * 60000, 20);
    return { wall_ms: Math.round(performance.now() - t0), months: st().game!.month - g0!.month, eng: monthsSince(e0) };
  };

  // ---------------------------------------------------------------- the one benchmark's months
  // Three years a month at a time with no pause between, as the Play button closes them, then one Skip. Each month is
  // from asking for it to the page's frame with it in: the engine's share is from the page's call to its answer.
  // `into`: where its rows go; `ready`: what is opened first; `asFar`: running out of time is no failure, it plays as far as it gets.
  type Months = { count?: number; skip?: boolean; into?: "months" | "desk" | "long"; ready?: () => Promise<void>; asFar?: boolean };
  const playMonths = async (until: number, { count = 36, skip = true, into = "months", ready, asFar }: Months = {}) => {
    type Row = Record<string, number | null> & { t0: number; t1: number };
    const rows: Row[] = [], years: unknown[] = [];
    Object.assign(out, { [into]: rows, [into === "months" ? "month_years" : `${into}_years`]: years });
    const engineIn = (a: number, b: number, runs = engRuns) => runs.reduce((t, r) => t + Math.max(0, Math.min(b, r.e) - Math.max(a, r.s)), 0);
    send({ t: "graphics", q: "high" });
    calm(); await ready?.(); await sleep(3000);
    let stop = "";
    for (let y = 1; y <= Math.ceil(count / 12) && !stop; y++) {
      dismissCards(); keepCards = true;
      years.push(await seg(`${into}:year ${y}`, async () => {
        for (let i = 0; i < 12 && rows.length < count && !stop; i++) {
          if (performance.now() > until) { if (asFar) { count = rows.length; break; } stop = `time ran out after ${rows.length} of ${count} months`; break; }
          const was = st().game!.month, t0 = performance.now();
          rafMax = 0;
          await st().advance({ quiet: true });
          await frame();
          const t1 = performance.now(), engine = engineIn(t0, t1);
          if (st().game!.month === was) { stop = `month ${rows.length + 1} did not advance`; break; }
          rows.push({ year: y, month: st().game!.month, wall_ms: Math.round(t1 - t0), engine_ms: Math.round(engine), rest_ms: Math.round(t1 - t0 - engine),
            state_ms: Math.round(engineIn(t0, t1, stateRuns)),   // of the rest: waiting for the state, asked for to all there; what is left is the page's
            ahead: engLines[engLines.length - 1]?.ahead ? 1 : 0,   // played before it was asked for, as the player read
            page_gap_ms: Math.round(rafMax), js_heap_mb: heap().js_heap_mb ?? null, t0: Math.round(t0), t1: Math.round(t1) });
        }
        keepCards = false;
        return { year: y, months: rows.filter((r) => r.year === y).length };
      }));
      // how long the page itself was busy in each (its long tasks are reported a moment later)
      for (const r of rows) r.page_busy_ms ??= Math.round(longTasks.reduce((t, x) => t + Math.max(0, Math.min(r.t1, x.s + x.d) - Math.max(r.t0, x.s)), 0));
    }
    if (stop) throw Error(stop);
    if (into !== "months") say(`${into}: ${rows.length} months to month ${st().game!.month}, ${Math.round(rows.reduce((t, r) => t + r.wall_ms!, 0) / Math.max(1, rows.length))} ms each`);
    if (!skip) return;
    // a Skip plays up to 36 months and cannot be stopped: only with the time for them
    const month = rows.reduce((t, r) => t + r.wall_ms!, 0) / rows.length;
    if (performance.now() + month * 36 > until) throw Error("no time left for the Skip");
    calm(); await sleep(1000);
    out.skip = await seg("months:skip", async () => {
      const n = engRuns.length, r = await span("skip");
      return { ...r, engine_ms: Math.round(engRuns.slice(n).reduce((t, x) => t + x.e - x.s, 0)) };
    });
    if (!(out.skip as { months: number }).months) throw Error("the Skip advanced no months");
  };

  // The clicks' game played on, fifty buildings owned: a year with the Build desk open on an empty lot, then as far
  // towards year 40 as the time goes. Its average is the one the speed of a long game is judged by.
  const playLong = async (until: number) => {
    until -= WAITS_MS;   // (the last of its time is for saving and opening that game: the part is no longer for it)
    const empty = () => Object.keys(st().game?.holdings ?? {}).find((b) => st().parcels?.[b]?.class === "land" && !st().game?.developments[b]);
    const ready = async () => {
      if (!empty()) {
        const l = [...(st().game?.listings ?? [])].filter((x) => st().parcels?.[x.bbl]?.class === "land").sort((a, b) => a.ask - b.ask)[0];
        if (l) await (st().buy(l.bbl, "cash", 0, Math.round(l.ask * 1.5)) as unknown as Promise<void>);
      }
      const lot = empty();
      if (lot) st().openProperty(lot, "build");
      for (let k = 0; k < 40 && !document.querySelector(".pf-usepick-card"); k++) await sleep(100);
      document.querySelector<HTMLElement>(".pf-usepick-card")?.click();
      await sleep(2000);
      out.desk_open = !!document.querySelector(".pf-studio:not(.pf-usepick)");
      if (!out.desk_open) say("the Build desk did not open");
    };
    await playMonths(until, { count: 12, skip: false, into: "desk", ready, asFar: true });
    await playMonths(until, { count: Math.max(12, 480 - st().game!.month), skip: false, into: "long", asFar: true });
  };
  // Saving the long game under a name, and opening it again over itself, from the call to the frame with its line in.
  // The save's share of the page is in its `page`, and what the city's frames did meanwhile in its `godot`.
  // Neither can cost the benchmark anything: each has a time after which it is left, one that fails says why, and what is
  // measured is in the file before each, with "it never came back" for one that takes the page down.
  const waits = async (end: number) => {
    const inTime = async (ms: number, body: () => Promise<Record<string, unknown>>): Promise<Record<string, unknown>> => {
      let t: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<Record<string, unknown>>((r) => { t = setTimeout(() => r({ error: `not done after ${Math.round(ms / 1000)} s` }), ms); });
      try { return await Promise.race([body(), late]); } catch (e) { return { error: String((e as Error)?.message ?? e) }; } finally { clearTimeout(t); }
    };
    const measure = async (into: "save" | "load", ms: number, body: () => Promise<Record<string, unknown>>) => {
      const month = st().game?.month;
      out[into] = { month, error: "it never came back" };
      saveSoFar(true);
      await sleep(500);
      const r: Record<string, unknown> = await seg(into, () => inTime(ms, body));
      out[into] = { month, ...r };
      return !r.error;
    };
    const said = () => st().toast?.text ?? "no reason given";
    const saved = await measure("save", 12000, async () => {
      const t0 = performance.now(), ok = await st().saveTo(BENCH_SLOT);
      await frame();
      return ok ? { ms: Math.round(performance.now() - t0) } : { error: said() };
    });
    // (a game that has cut lots opens on a page of its own, which would end the benchmark: store.ts loadFrom)
    if (saved && hasCuts(st().game)) out.load = { month: st().game?.month, error: "the game had cut lots, and opens on a new page" };
    else if (saved) await measure("load", Math.max(10000, end - performance.now()), async () => {
      const t0 = performance.now(), was = st().game;
      await st().loadFrom(BENCH_SLOT);
      await frame();
      return st().game !== was ? { ms: Math.round(performance.now() - t0) } : { error: said() };
    });
    await inTime(3000, async () => { await deleteSave(BENCH_SLOT); return {}; });
  };

  // ---------------------------------------------------------------- 2. the camera
  const QS = ["low", "medium", "high", "max", "extreme", "ultra"];
  const PASSES = ["pan", "zoom", "orbit", "flylow"];
  const PARTS = ["life", "traffic", "flow", "people", "signs", "marks", "labels", "shadows", "props", "streets", "trees", "furniture", "ground", "wear", "buildings", "webview",
    "sites", "farprops", "carshade", "blockshade", "trimshade", "lampgroups", "lightcopies", "leaves", "thinshadows",
    "sdfgi", "volfog", "ssil", "ssr", "ssao", "glow"];   // the last six: the lighting effects (atmosphere.gd set_tier)
  const cams: unknown[] = [];
  out.camera = cams;
  if (one) {
    const wanted = (P.get("bparts") ?? "graphics,months,clicks,long").split(",");
    // one whole camera move of each kind at each quality, the low flight half its loop: 58 s a quality, and one move at the
    // two lightest. Then what each system costs at Ultra, at street level and from above: the same 8 seconds with one thing
    // switched off at a time, the full picture before, between and after them for the noise.
    if (wanted.includes("graphics")) await part("graphics", async (until) => {
      const secs: Record<string, number> = { pan: 16, zoom: 12, orbit: 15, flylow: 15 };
      const plan: [string, string, number, string[], boolean][] = QS.flatMap((q) =>
        (q === "low" || q === "medium" ? ["orbit"] : PASSES).map((pass): [string, string, number, string[], boolean] => [pass, q, secs[pass], [], false]));
      // (the screen effects need no switch: Godot times each render pass by itself, bench.gd _passes)
      const off = ["", "fsr2native", "fsr2detail", "scale100", "shadows", "", "reflection", "taa", "buildings", "streets", "sites",
        "photo", "photolight", "photoair", "photoshadows", "", "photoglass", "photosea", "photoshore", "photolots", "life", ""];   // (photo: the city's look before, then each part of the new one: godot/photo_look.gd)
      for (const q of ["low", "medium", "high", "max"]) for (const x of ["", "photo"]) plan.push(["orbit", q, 6, x ? [x] : [], true]);   // (these may take no longer with the new look)
      for (const pass of ["flylow", "orbit"]) for (const x of off) plan.push([pass, "ultra", 8, x ? [x] : [], true]);
      for (const x of ["", "photo"]) plan.push(["pan", "ultra", 8, x ? [x] : [], true]);   // and from 600 m up
      for (const [pass, q, s, without, cost] of plan) {
        if (performance.now() + (s + 2) * 1000 > until) throw Error(`time ran out after ${cams.length} of ${plan.length} camera passes`);
        const r = await cam(pass, q, s, without, cost);
        if (r.absent) { out.absent = [...new Set([...((out.absent as string[]) ?? []), ...without])]; continue; }   // not in this build
        if (!r.godot) throw Error(`no frames came back for ${pass} at ${q}${without.length ? ` without ${without[0]}` : ""}`);
        cams.push({ ...r, cost });
      }
    });
    if (wanted.includes("months")) await part("months", (until) => playMonths(until));
    // the second town: one orbit at High and at Ultra, then six months
    if (wanted.includes("tour")) await part("tour", async (until) => {
      for (const q of ["high", "ultra"]) {
        const r = await cam("orbit", q, 15);
        if (!r.godot) throw Error(`no frames came back for orbit at ${q}`);
        cams.push(r); saveSoFar(true);
      }
      await playMonths(until, { count: 6, skip: false });
    });
    if (wanted.includes("clicks")) await part("clicks", async (until) => {
      await runClicks({ send, seg, calm, say, only: ["10 owned", DECIDE, "50 owned", "a month running", "a year running"], until, save: saveSoFar });
    });
    if (wanted.includes("long")) await part("long", playLong, waits);
    banner("Benchmark: finished. Writing the results.");
  } else if (cfg.cam === "clicks") {
    await runClicks({ send, seg, calm, say, only: cfg.qs, until: Infinity, save: saveSoFar });
    // whose engine answered the screens' reads: the page's own (iface/page.ts) or Godot's, by message
    const reads = ifaceTotals();
    out.screens = { by: reads.engine ? "page" : "godot", calls: reads.calls, state_crossings: reads.crossings, ms: Math.round(reads.rsMs) };
  } else if (cfg.cam !== "none") {
    const quick = cfg.cam === "quick";
    const secs = quick ? Math.min(cfg.secs, 15) : cfg.secs;
    const qs = cfg.qs.length ? cfg.qs : quick ? ["high", "ultra"] : QS;
    const top = qs[qs.length - 1];
    for (const q of qs) {
      for (const p of PASSES) { say(`camera ${p} at ${q}`); cams.push(await cam(p, q, secs)); }
    }
    // what each system costs: the same pass with it off (and the full picture before and after, for the noise)
    const half = Math.max(8, Math.round(secs / 2));
    let sets = quick ? [["ultra", "flylow"]] : [["ultra", "flylow"], ["ultra", "pan"], ["high", "flylow"]];
    if (cfg.qs.length) sets = quick ? [[top, "flylow"]] : [[top, "flylow"], [top, "pan"]];
    for (const [q, p] of sets) {
      cams.push(await cam(p, q, half));
      const lighting = q === "medium" ? ["fsr2"] : ["max", "extreme", "ultra"].includes(q) ? ["cloudvolume", "exposure"] : [];
      for (const part of [...PARTS, ...lighting]) { say(`camera ${p} at ${q} without ${part}`); cams.push(await cam(p, q, half, [part])); }
      cams.push(await cam(p, q, half));
    }
    for (const q of cfg.qs.length ? [top] : quick ? ["ultra"] : ["high", "ultra"]) { say(`hero at ${q}`); cams.push(await cam("hero", q, secs)); }
  }

  // ---------------------------------------------------------------- 3. months and panels, year by year
  const m0 = st().game!.month;
  const yearOf = () => Math.floor((st().game!.month - m0) / 12) + 1;
  const checkpoints: unknown[] = [];
  out.checkpoints = checkpoints;
  const progress: unknown[] = [];
  out.progress = progress;
  const PAGES: [string, () => void][] = [
    ["portfolio", () => st().setPage("portfolio")], ["market", () => st().setPage("market")],
    ["leasing", () => st().setPage("leasing")], ["capital", () => st().setPage("debt")],
    ["city", () => st().setPage("economy")],
    ["property", () => {
      const s = st();
      const own = Object.keys(s.game?.holdings ?? {})[0];
      let bbl = own;
      if (!bbl && s.parcels) {
        let best = -1;
        for (const [b, p] of Object.entries(s.parcels)) {
          const v = Number((p as { assessed?: number }).assessed ?? 0);
          if (v > best) { best = v; bbl = b; }
        }
      }
      if (bbl) s.openProperty(bbl, "summary");
    }],
  ];
  const checkpoint = async (target: number) => {
    const label = `y${yearOf()}`;
    say(`checkpoint ${label}`);
    const r: Record<string, unknown> = { year: yearOf(), month: st().game!.month, firms: st().game!.rivals?.length ?? null,
      holdings: Object.keys(st().game!.holdings ?? {}).length, target_year: target, ...heap() };
    checkpoints.push(r);   // in the file from the start, filled as it runs
    const months: unknown[] = [];
    r.months = months;
    for (let i = 0; i < 3; i++) {
      calm(); await sleep(1000);
      months.push(await seg(`month:1mo:${label}`, async () => {
        const e0 = engLines.length;
        const t0 = performance.now();
        await st().advance();
        return { kind: "1mo", wall_ms: Math.round(performance.now() - t0), eng: monthsSince(e0) };
      }));
    }
    calm(); await sleep(1000);
    months.push(await seg(`month:1yr:${label}`, async () => ({ kind: "1yr", ...(await span("year")) })));
    calm(); await sleep(1000);
    months.push(await seg(`month:skip:${label}`, async () => ({ kind: "skip", ...(await span("skip")) })));
    const panels: unknown[] = [];
    r.panels = panels;
    for (const pass of ["cold", "warm"]) {
      for (const [name, go] of PAGES) {
        calm(); await sleep(800);
        panels.push(await seg(`panel:${name}:${label}:${pass}`, async () => {
          const t0 = performance.now();
          go();
          const ms = await settled(400, 30000, t0);
          return { panel: name, pass, open_ms: ms, page_now: st().page };
        }));
      }
    }
    calm();
    if (cfg.cam !== "none" && checkpoints.length > 1) {
      // the same city later on: is it heavier to draw?
      const secs = Math.max(8, Math.round(cfg.secs / 2));
      r.camera = [await cam("pan", "high", secs), await cam("flylow", "high", secs), await cam("flylow", "ultra", secs)];
    }
  };
  let stuck = 0;
  for (const y of cfg.years) {
    while (yearOf() < y && !overBudget() && !st().game!.gameOver && stuck < 5) {
      calm();
      const g = await span("year");
      progress.push({ year: yearOf(), ...g, eng: undefined, eng_ms: (g.eng as { ms?: number }[]).map((e) => e.ms ?? null) });
      if (g.months === 0) { stuck++; say("a year advanced no months"); await sleep(1000); } else stuck = 0;
    }
    if (stuck >= 5) { say(`stuck before year ${y}`); break; }
    if (overBudget()) { say(`out of time before year ${y}`); break; }
    await checkpoint(y);
  }

  // ---------------------------------------------------------------- 4. the file
  out.sent_total = round(allOut);
  out.bridge_work_total = round(allFn);
  out.eng_month_lines = engLines.length;
  out.total_min = Math.round((performance.now() - T) / 6000) / 10;
  say("done");
  const saved = waitFor((m) => m.t === "bench-saved", 60000);
  whole = true;
  send({ t: "bench-save", page: out });
  await saved;
}
