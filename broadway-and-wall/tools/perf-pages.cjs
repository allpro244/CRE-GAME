// WHICH PAGE GETS SLOWER AS THE GAME AGES? Each desk page open, one month at a time, for a big firm.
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
  const ONLY = flag("pages", ""); // e.g. --pages portfolio,land
  const PAGES = ONLY ? ONLY.split(",") : ["none", "portfolio", "deals", "market", "buildings", "players", "economy", "books", "news", "leasing", "debt", "investors", "firm", "rankings", "banks", "industries", "land", "brokers", "notes"];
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
    await page.waitForTimeout(3000);
    console.log(`year ${year}: page            open ms   month ms   page-thread ms per month`);
    for (const p of PAGES) {
      const cdp = PROFILE ? await page.context().newCDPSession(page) : null;
      if (cdp) { await cdp.send("Profiler.enable"); await cdp.send("Profiler.setSamplingInterval", { interval: 500 }); await cdp.send("Profiler.start"); }
      const r = await page.evaluate(async ([p, n]) => {
        const S = window.__store, idle = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0))));
        const t0 = performance.now(); S.getState().setPage ? S.getState().setPage(p) : S.setState({ page: p }); await idle(); await idle();
        const open = performance.now() - t0;
        window.__perf.long = 0; let month = 0;
        for (let i = 0; i < n; i++) { const a = performance.now(); await S.getState().advance({ quiet: true }); await idle(); await idle(); month += performance.now() - a; await new Promise((r) => setTimeout(r, 400)); }
        return { open, month: month / n, long: window.__perf.long / n };
      }, [p, MONTHS]);
      if (cdp) { const { profile } = await cdp.send("Profiler.stop"); require("node:fs").writeFileSync(`perf-page-${p}-y${year}.cpuprofile`, JSON.stringify(profile)); }
      console.log(`  ${p.padEnd(12)} ${String(Math.round(r.open)).padStart(8)} ${String(Math.round(r.month)).padStart(10)} ${String(Math.round(r.long)).padStart(12)}`);
    }
  }
  await browser.close();
})();
