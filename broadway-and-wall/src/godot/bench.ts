// THE PC BENCHMARK, the page's half (owner, 2026-12-16; godot/bench.gd is the other half, tools/bench.ps1 runs it).
// On only when Godot opens the page with ?bench=1 (GodotPanelsTest.exe -- --pcbench). It plays a fixed script:
//   1. a new game (b-size, b-dev, b-seed; the economy's own seed pinned by b-runseed) timed from "Break ground"
//      to playing and to Godot having built the city;
//   2. camera passes Godot flies at each graphics quality, and the same passes with one system switched off at a
//      time (what each costs);
//   3. at each checkpoint year (b-years): Advance 1 mo (x3), 1 yr and Skip, timed from the click to the new month,
//      with the engine's own eng-month times and whether either side froze meanwhile; then Portfolio, Market,
//      Leasing, Capital, City and a property file opened twice each, timed to the last change on screen;
//   4. everything to Godot ({t:"bench-save"}), which writes one JSON file next to the game.
// Page→Godot messages are counted by type and size, and the bridge's own work on each store change is timed by
// part (benchTime in bridge.ts), so a slow click can be traced to the message rebuilt on it.
// Nothing here changes a rule or a number: it only presses the game's own buttons.
import { godotMessage } from "./message";
import { useStore } from "@/state/store";
import { runClicks } from "./benchClicks";
import { ifaceTotals } from "@/iface/runtime";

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

/** every page→Godot message (bridge.ts send): its type and size */
export function benchTap(m: { t?: string }, bytes: number): void {
  if (!BENCH) return;
  const t = String(m.t ?? "?");
  add(segOut, t, bytes / 1024, 0); add(allOut, t, bytes / 1024, 0);
  if (t === "eng-month") engLines.push({ ...(m as object), at: Math.round(performance.now()) });
}
/** the bridge's work on a store change, by part */
export function benchTime<T>(name: string, fn: () => T): T {
  if (!BENCH) return fn();
  const t0 = performance.now();
  try { return fn(); } finally { const d = performance.now() - t0; add(segFn, name, 0, d); add(allFn, name, 0, d); }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
async function until(f: () => boolean, maxMs: number, step = 100): Promise<boolean> {
  const t0 = performance.now();
  while (!f()) { if (performance.now() - t0 > maxMs) return false; await sleep(step); }
  return true;
}

// Godot's answers
type Msg = { t?: string; id?: number; name?: string; stats?: unknown; ms?: number; at?: number; path?: string };
const waiters: { f: (m: Msg) => boolean; r: (m: Msg | null) => void }[] = [];
function onGodot(ev: Event): void {
  const m: Msg | null = godotMessage(ev);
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
const QUIET = [".milestone-flash", ".delivery-ceremony", ".primer-offer", ".card-queue", ".lease-toasts", ".at-risk",
  ".toast-stack", ".map-pop", ".godot-hover-tip", ".alert-back", ".modal-layer-default"];
function quietPopups(): void {
  const st = document.createElement("style");
  st.id = "bench-quiet";
  st.textContent = `${QUIET.join(", ")} { display: none !important; }`;
  document.head.appendChild(st);
}

export function runBench(send: (m: object) => void): void {
  if (!BENCH) return;
  quietPopups();
  // cards no setting silences (the central bank moving, a swan) are dismissed as they arrive
  useStore.subscribe((s) => {
    if (s.game?.alerts?.length) setTimeout(() => { let n = 50; while (n-- && useStore.getState().game?.alerts?.length) useStore.getState().dismissAlert(); }, 0);
  });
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
    size: P.get("bsize") ?? "giant", dev: P.get("bdev") ?? "metropolis", seed: num("bseed", 20261216) >>> 0,
    cam: P.get("bcam") ?? "full", secs: num("bsecs", 30), years: (P.get("byears") ?? "1,10,20").split(",").map(Number).filter((y) => y > 0),
    runSeed: benchRunSeed(), maxMin: num("bmax", 240), rust: P.get("rust") !== "off",
    qs: (P.get("bq") ?? "").split(",").filter(Boolean),   // only these qualities (the last one for the parts and the hero)
  };
  if (cfg.cam === "graphics") {
    cfg.years = [];
    cfg.maxMin = 13.5;
    cfg.secs = 13; // paired diagnostics, main passes use one complete camera cycle each
  }
  if (cfg.cam === "clicks") cfg.years = [];
  const out: Record<string, unknown> & { log: string[] } = { cfg, log: [], errors: [] as string[] };
  (window as unknown as { __bench?: unknown }).__bench = out;   // the run so far (F12: __bench.log)
  const T = performance.now();
  const say = (s: string) => { out.log.push(`${Math.round((performance.now() - T) / 1000)}s ${s}`); console.log("BENCH", s); };
  window.addEventListener("error", (e) => (out.errors as string[]).push(String(e.message)));
  const overBudget = () => (performance.now() - T) / 60000 > cfg.maxMin;
  // SAVED AS IT GOES (the owner's first PC run stopped in year 1 and left no file): at most every 20 s, between
  // two measured stretches, so the writing never lands in one
  let lastSave = performance.now(), whole = false;
  const saveSoFar = () => {
    // (one queued as the last stretch ended would land after the whole file and mark it unfinished)
    if (whole || performance.now() - lastSave < 20000) return;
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
  const cam = async (pass: string, q: string, secs: number, off: string[] = []) => {
    calm();
    await sleep(300);
    const id = ++segId;
    const w = open();
    const done = waitFor((m) => m.t === "bench-done" && m.id === id, (secs + 60) * 1000);
    send({ t: "bench-cam", id, pass, q, secs, off });
    const g = await done;
    const res = { pass, q, secs, off, page: close(w), godot: g?.stats ?? null };
    setTimeout(saveSoFar, 0);
    return res;
  };
  // nothing over the city: no desk, no card, no clock running (the city pauses its life under a desk)
  const calm = () => {
    const s = st();
    if (s.page !== "none") s.setPage("none");
    if (s.autoplay) s.setAutoplay(0);
    useStore.setState({ yearReviewY: null, yearReviewOpen: false, deliveryCeremony: null, milestoneFlash: null });
  };

  // ---------------------------------------------------------------- 1. start-up
  await until(() => st().phase !== "boot", 60000);
  await sleep(1500);
  say(`start: ${cfg.size} / ${cfg.dev}, seed ${cfg.seed}, run seed ${cfg.runSeed}, rust ${cfg.rust}`);
  const startup = await seg("startup", async () => {
    const t0 = performance.now();
    const built = waitFor((m) => m.t === "bench-built", 30 * 60000);
    let tCity = 0;
    const unsub = useStore.subscribe((s) => { if (!tCity && s.city) tCity = performance.now() - t0; });
    // (the click test buys fifty buildings: a sandbox firm with the cash for them, in the same town and economy)
    const rich = cfg.cam === "clicks";
    await st().startRun("somewhere", cfg.size as never, cfg.dev as never, rich ? 5_000_000_000 : undefined, rich ? { sandbox: true } : {}, cfg.seed);
    const tPlaying = performance.now() - t0;
    const b = await built;
    const tBuilt = performance.now() - t0;
    unsub();
    // playable: the city drawn and 60 frames on the page since
    for (let i = 0; i < 60; i++) await frame();
    const g = st().game;
    return {
      break_ground_to_town_ms: Math.round(tCity), break_ground_to_playing_ms: Math.round(tPlaying),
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
  if (!st().game) { send({ t: "bench-save", page: out }); return; }
  // no cards for the run (a new game turns them back on: store.ts startRun)
  st().setAlertsOff(true);
  calm();
  await sleep(4000);
  out.idle = await seg("idle-city", async () => { await sleep(10000); return {}; });

  // ---------------------------------------------------------------- 2. the camera
  const QS = ["low", "medium", "high", "max", "extreme", "ultra"];
  const PASSES = ["pan", "zoom", "orbit", "flylow"];
  const PARTS = ["life", "traffic", "flow", "people", "signs", "marks", "labels", "shadows", "props", "streets", "trees", "furniture", "ground", "wear", "landmarks", "buildings", "webview",
    "sdfgi", "volfog", "ssil", "ssr", "ssao", "glow"];   // the last six: the lighting effects (atmosphere.gd set_tier)
  const cams: unknown[] = [];
  out.camera = cams;
  if (cfg.cam === "graphics") {
    // 438 seconds of full-quality cycles, then 156 seconds of comparisons.
    // The 15 minute launcher limit includes process startup, settling and saving.
    const plan: [string, string, number, string[]][] = [];
    for (const q of QS) {
      for (const [pass, seconds] of Object.entries({ pan: 16, zoom: 12, orbit: 15, flylow: 30 })) {
        plan.push([pass, q, seconds, []]);
      }
    }
    for (const [q, pass, ...parts] of [
      ["high", "flylow", "life"],
      ["ultra", "flylow", "shadows", "sdfgi"],
      ["ultra", "pan", "buildings", "streets", "shadows"],
    ]) {
      for (const part of ["", ...parts, ""]) plan.push([pass, q, cfg.secs, part ? [part] : []]);
    }
    out.planned_passes = plan.length;
    for (const [pass, q, seconds, off] of plan) {
      if (performance.now() - T + (seconds + 2) * 1000 > cfg.maxMin * 60000) {
        out.time_limited = true;
        say("Saving completed passes at the graphics time limit");
        break;
      }
      say("Camera " + (cams.length + 1) + "/" + plan.length + " " + pass + " " + q + (off.length ? " without " + off[0] : ""));
      const result = await cam(pass, q, seconds, off);
      if (!result.godot) throw Error("Missing camera measurements for " + pass + " " + q);
      cams.push(result);
    }
  } else if (cfg.cam === "clicks") {
    await runClicks({ send, seg, calm, say, only: cfg.qs });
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
