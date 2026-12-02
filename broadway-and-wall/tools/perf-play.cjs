// MONTHS GET SLOWER AS A *PLAYED* GAME AGES? A busy player, in a real browser.
//
// tools/perf-years.cjs runs a player who owns nothing. This one plays: the
// conserve bot (test/conserve-bot.mjs: buys, leases, borrows, builds) runs
// inside the page against the live store, fast-forwarding on the page's own
// engine, and at each checkpoint the script times single months the way the
// Play button runs them (store.advance, 330 ms start to start).
//
//   pnpm dev --host 0.0.0.0 --port 5173
//   node tools/perf-play.cjs [--at 1,10,20] [--months 12] [--query host=unreal]
//
// Per checkpoint: holdings, month median/worst, page-thread long tasks, the
// worker's time, and the top page-thread functions over those months.
const { chromium } = require("playwright");
const argv = process.argv.slice(2);
const flag = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
const AT = flag("at", "1,10,20").split(",").map(Number);
const MONTHS = Number(flag("months", 12));
const BASE = flag("url", "http://localhost:5173/");
const Q = flag("query", "");
const PROFILE = argv.includes("--profile");
const BUYER = !argv.includes("--small"); // --small: the conserve bot alone (a one- or two-building firm)

(async () => {
  const browser = await chromium.launch({ args: ["--js-flags=--max-old-space-size=8192"] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  page.on("pageerror", (e) => console.log("pageerror:", String(e).slice(0, 200)));
  await page.addInitScript(() => {
    window.__perf = { long: 0 };
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__perf.long += e.duration; }).observe({ type: "longtask" });
  });
  await page.goto(BASE + (Q ? "?" + Q : ""));
  await page.waitForFunction(() => !!window.__store && [...document.querySelectorAll("button")].some((b) => b.textContent.includes("Break ground")), null, { timeout: 180000, polling: 500 });
  await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Break ground")).click());
  await page.waitForFunction(() => window.__store.getState().phase === "playing", null, { timeout: 300000, polling: 500 });
  await page.evaluate(async () => {
    window.__E = await import("/test/.entry.ts");
    const { makeConserveBot } = await import("/test/conserve-bot.mjs");
    const g = window.__store.getState().game;
    window.__bot = makeConserveBot(window.__E, { seed: g.seed, START: g.cash });
  });
  console.log("started; bot loaded");
  const cdp = PROFILE ? await page.context().newCDPSession(page) : null;
  for (const year of AT) {
    // fast-forward on the page's thread, the bot acting every month
    const ff = await page.evaluate(async ([target, BUY]) => {
      const S = window.__store, E = window.__E, bot = window.__bot;
      const { parcels, bbls, adjacency } = S.getState();
      let g = S.getState().game; const t0 = performance.now();
      while (g.month < target * 12) {
        if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
        g = bot.step(g, parcels, g.month);
        // A BIG FIRM (timing only, not a strategy): money topped up and a
        // building bought most months, so by year 20 the book is as large
        // as a real player's — what grows with it is what this measures.
        if (BUY) {
          if (g.cash < 15e6) g = { ...g, cash: 25e6 };
          for (const li of [...g.listings].slice(0, 12)) {
            const rec = E.resolveRec(parcels, g, li.bbl);
            if (!rec || g.holdings[li.bbl] || rec.class === "land") continue;
            const r = E.executePurchase(g, parcels, li.bbl, li.ask, "harbor", false, 0.6);
            if (!r.err) { g = r.s; break; }
          }
        }
        // build again once the last job is done, so the firm keeps growing
        if (!Object.keys(g.developments ?? {}).length) bot.built = false;
        g = E.advanceMonth(g, parcels, bbls, adjacency);
        if (g.month % 6 === 0) await new Promise((r) => setTimeout(r, 0));
      }
      S.setState({ game: g });
      return { s: (performance.now() - t0) / 1000, m: g.month };
    }, [year, BUYER]);
    await page.waitForTimeout(4000);
    if (cdp) { await cdp.send("Profiler.enable"); await cdp.send("Profiler.setSamplingInterval", { interval: 1000 }); await cdp.send("Profiler.start"); }
    const r = await page.evaluate(async (n) => {
      const S = window.__store, st = () => S.getState();
      window.__perf.long = 0;
      const each = [], wait = []; const t0 = performance.now();
      for (let i = 0; i < n; i++) {
        if (st().game.gameOver) S.setState({ game: { ...st().game, gameOver: null, cash: 6e6 } });
        const a = performance.now();
        await st().advance({ quiet: true });
        each.push(performance.now() - a); wait.push(window.__sim.waited());
        await new Promise((r) => setTimeout(r, Math.max(60, 330 - each[each.length - 1])));
      }
      const g = st().game;
      const sorted = [...each].sort((a, b) => a - b);
      return {
        total: (performance.now() - t0) / 1000, med: sorted[n >> 1], max: sorted[n - 1], long: window.__perf.long / 1000,
        worker: wait.reduce((a, b) => a + b, 0) / n,
        holdings: Object.keys(g.holdings).length, tenants: Object.values(g.holdings).reduce((a, h) => a + h.tenants.length, 0),
        loans: Object.values(g.holdings).filter((h) => h.loan).length, mb: JSON.stringify(g).length / 1e6, month: g.month,
      };
    }, MONTHS);
    // WHAT THE MAP ASKS OF THE GPU, per frame, and the page's memory: hardware-independent counts
    const gfx = await page.evaluate(() => new Promise((res) => {
      const L = window.__three, R = L && L.renderer;
      const mem = () => (performance.memory ? performance.memory.usedJSHeapSize / 1e6 : 0);
      if (!R) return res({ heap: mem() });
      R.info.autoReset = false; R.info.reset();
      let frames = 0; const t0 = performance.now();
      const f = () => { frames++; L.map && L.map.triggerRepaint(); if (performance.now() - t0 < 4000) requestAnimationFrame(f); else {
        const i = R.info; res({ frames, calls: i.render.calls / frames, tri: i.render.triangles / frames, geo: i.memory.geometries, tex: i.memory.textures, progs: (i.programs || []).length, heap: mem(), objs: (() => { let n = 0; L.scene.traverse(() => n++); return n; })() });
        R.info.autoReset = true; } };
      requestAnimationFrame(f);
    }));
    console.log(`  map: ${gfx.calls !== undefined ? `${gfx.calls.toFixed(0)} draw calls/frame, ${(gfx.tri / 1e6).toFixed(2)}M triangles/frame, ${gfx.objs} scene objects, ${gfx.geo} geometries, ${gfx.tex} textures, ${gfx.progs} shaders` : "none"}; JS heap ${gfx.heap.toFixed(0)} MB`);
    console.log(`year ${year} (ff ${ff.s.toFixed(0)} s): ${r.holdings} holdings, ${r.tenants} leases, ${r.loans} loans, state ${r.mb.toFixed(1)} MB | ${MONTHS} months in ${r.total.toFixed(1)} s, month median ${Math.round(r.med)} ms worst ${Math.round(r.max)} ms, engine wait ${Math.round(r.worker)} ms/mo, page blocked ${r.long.toFixed(1)} s`);
    if (cdp) {
      const { profile } = await cdp.send("Profiler.stop");
      require("node:fs").writeFileSync(`perf-play-y${year}.cpuprofile`, JSON.stringify(profile));
    }
  }
  await browser.close();
})();
