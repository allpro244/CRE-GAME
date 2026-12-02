// SECONDS PER GAME YEAR, in a real browser.
//
// Opens the game (the playable file or a dev server), breaks ground, then
// presses "a year" over and over and prints, per year:
//   wall    seconds from the click until the year has landed and the page is idle
//   worker  seconds the sim worker spent on the 12 months (post -> reply)
//   main    seconds of long tasks on the page's own thread during that year
//   state   size of the campaign as JSON, MB
//
//   pnpm -s package:onefile
//   node tools/perf-years.cjs dist/broadway-and-wall.html --years 12
//   node tools/perf-years.cjs http://localhost:5173/ --years 12
//
// Do not edit src/ while it runs against a dev server: a Vite reload kills it.
const { chromium } = require("playwright");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");

const argv = process.argv.slice(2);
const flag = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
let url = argv[0] && !argv[0].startsWith("--") ? argv[0] : "dist/broadway-and-wall.html";
if (!/^https?:|^file:/.test(url)) url = pathToFileURL(resolve(url)).href;
const extra = flag("query", "");
if (extra) url += (url.includes("?") ? "&" : "?") + extra;
const YEARS = Number(flag("years", 10));
const CITY = flag("city", "");
const PLAY = Number(flag("play", 0)); // also time this many single months (Play at 2x: 330 ms start to start) at year 1 and at the end
const PROFILE = Number(flag("profile", 0)); // CPU-profile the page thread during this year -> perf-year<N>.cpuprofile

(async () => {
  const browser = await chromium.launch({ args: ["--js-flags=--max-old-space-size=8192"] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  page.on("pageerror", (e) => console.log("pageerror:", String(e).slice(0, 300)));
  await page.addInitScript(() => {
    // time every worker round trip (post -> first reply)
    const W = window.Worker;
    window.__perf = { worker: 0, long: 0 };
    window.Worker = class extends W {
      constructor(...a) {
        super(...a);
        this.__t = new Map();
        this.addEventListener("message", (e) => {
          const id = e.data && e.data.id;
          if (this.__t.has(id)) { window.__perf.tReply = performance.now(); window.__perf.worker += performance.now() - this.__t.get(id); this.__t.delete(id); }
        });
      }
      postMessage(m, t) {
        if (m && m.type === "span") { this.__t.set(m.id, performance.now()); window.__perf.tPost = performance.now(); }
        return super.postMessage(m, t);
      }
    };
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__perf.long += e.duration; }).observe({ type: "longtask", buffered: false });
  });
  await page.goto(url);
  for (let i = 0; i < 240; i++) {
    if (await page.evaluate(() => !!window.__store && [...document.querySelectorAll("button")].some((b) => b.textContent.includes("Break ground")))) break;
    await page.waitForTimeout(250);
  }
  if (CITY) await page.evaluate((c) => { const el = [...document.querySelectorAll("*")].filter((e) => e.childElementCount === 0 && e.textContent.trim() === c).pop(); el && el.click(); }, CITY);
  await page.waitForTimeout(300);
  await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Break ground")).click());
  const t0 = Date.now();
  while (await page.evaluate(() => window.__store.getState().phase) !== "playing") {
    if (Date.now() - t0 > 180000) { console.log("did not start"); process.exit(1); }
    await page.waitForTimeout(250);
  }
  console.log(`started in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  // how often the city itself is replaced (a plat, a split or a road drawn): each one re-sends the
  // map's sources and replants the whole 3D city
  await page.evaluate(() => {
    window.__perf.cities = 0; window.__perf.plants = 0;
    window.__store.subscribe((st, prev) => { if (st.city !== prev.city) window.__perf.cities++; });
    let last = window.__three;
    setInterval(() => { if (window.__three && window.__three !== last) { last = window.__three; window.__perf.plants++; } }, 200);
  });
  await page.waitForTimeout(3000);
  // time the map's rebuild of the new stock (RealCity.setPlayerBuildings), when there is a map
  await page.evaluate(() => {
    const L = window.__three; if (!L) return;
    const P = Object.getPrototypeOf(L);
    for (const k of ["setPlayerBuildings", "setCivicWorks", "setOwned", "setNotices", "setForSale"]) {
      const f = P[k]; if (typeof f !== "function") continue;
      P[k] = function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { window.__perf.map = (window.__perf.map || 0) + performance.now() - t; } };
    }
  });
  const play = async (label) => {
    if (!PLAY) return;
    const r = await page.evaluate(async (n) => {
      const st = () => window.__store.getState();
      window.__perf.long = 0; window.__perf.map = 0;
      const t0 = performance.now(), each = [];
      for (let i = 0; i < n; i++) {
        if (st().game.gameOver) window.__store.setState({ game: { ...st().game, gameOver: null, cash: 6e6 } });
        const a = performance.now();
        await st().advance({ quiet: true });
        const d = performance.now() - a; each.push(d);
        await new Promise((r) => setTimeout(r, Math.max(60, 330 - d)));
      }
      each.sort((a, b) => a - b);
      return { total: performance.now() - t0, med: each[each.length >> 1], max: each[each.length - 1], long: window.__perf.long, map: window.__perf.map || 0, where: window.__sim.where() };
    }, PLAY);
    console.log(`play ${label}: ${PLAY} months in ${(r.total / 1000).toFixed(1)} s (month median ${Math.round(r.med)} ms, worst ${Math.round(r.max)} ms); page thread blocked ${(r.long / 1000).toFixed(1)} s (map rebuilds ${(r.map / 1000).toFixed(1)} s); last month ran in ${r.where}`);
  };
  await play("year 0");
  console.log("year  month   wall  worker   main  stateMB");
  for (let y = 1; y <= YEARS; y++) {
    await page.evaluate(() => {
      const st = window.__store.getState();
      if (st.game.gameOver) window.__store.setState({ game: { ...st.game, gameOver: null, cash: 6e6 } });
      window.__perf.worker = 0; window.__perf.long = 0; window.__perf.map = 0; window.__perf.cities = 0; window.__perf.plants = 0; window.__perf.tClick = performance.now();
    });
    const m0 = await page.evaluate(() => window.__store.getState().game.month);
    if (y === PROFILE) await browser.startTracing(page, { path: `perf-year${y}.trace.json`, categories: ["devtools.timeline", "v8", "disabled-by-default-devtools.timeline", "blink", "toplevel", "gpu"] });
    let cdp = null;
    if (y === PROFILE) { cdp = await page.context().newCDPSession(page); await cdp.send("Profiler.enable"); await cdp.send("Profiler.setSamplingInterval", { interval: 500 }); await cdp.send("Profiler.start"); }
    const ts = Date.now();
    await page.evaluate(() => window.__store.getState().advanceYear());
    // landed: no longer advancing and the month moved; then wait for a quiet page
    for (;;) {
      await page.waitForTimeout(100);
      const s = await page.evaluate(() => { const st = window.__store.getState(); return { a: st.advancing, m: st.game.month, o: !!st.game.gameOver }; });
      if (!s.a && (s.m !== m0 || s.o)) break;
    }
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0)))));
    const wall = (Date.now() - ts) / 1000;
    if (y === PROFILE) await browser.stopTracing();
    if (cdp) { const { profile } = await cdp.send("Profiler.stop"); require("node:fs").writeFileSync(`perf-year${y}.cpuprofile`, JSON.stringify(profile)); }
    const gfx = await page.evaluate(() => new Promise((res) => {
      const L = window.__three, info = L && L.renderer && L.renderer.info;
      let n = 0; const t0 = performance.now();
      const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else res(info ? { fps: n / 2, calls: info.render.calls, tri: info.render.triangles, geo: info.memory.geometries, tex: info.memory.textures } : { fps: n / 2 }); };
      requestAnimationFrame(f);
    }));
    const r = await page.evaluate(() => ({ ...window.__perf, m: window.__store.getState().game.month, end: performance.now(), layers: window.__map ? (window.__map.getLayersOrder ? window.__map.getLayersOrder() : Object.keys(window.__map.style._layers)).filter((id) => id.startsWith('bw-three')).length : 0, built: Object.keys(window.__store.getState().game.built || {}).length, mb: JSON.stringify(window.__store.getState().game).length / 1e6 }));
    console.log(`${String(y).padStart(4)}  ${String(r.m).padStart(5)} ${wall.toFixed(1).padStart(6)} ${(r.worker / 1000).toFixed(1).padStart(7)} ${(r.long / 1000).toFixed(1).padStart(6)} ${r.mb.toFixed(1).padStart(8)}   post@${((r.tPost - r.tClick) / 1000).toFixed(1)} reply@${((r.tReply - r.tClick) / 1000).toFixed(1)} idle@${((r.end - r.tClick) / 1000).toFixed(1)}  city x${r.cities} replant x${r.plants} 3D-cities-on-map ${r.layers}  built ${r.built} mapJS ${((r.map || 0) / 1000).toFixed(2)}s  fps ${gfx.fps}${gfx.calls !== undefined ? ` calls ${gfx.calls} tri ${(gfx.tri / 1e6).toFixed(2)}M geo ${gfx.geo} tex ${gfx.tex}` : ""}`);
  }
  await play("end");
  const keys = await page.evaluate(() => {
    const g = window.__store.getState().game;
    return Object.entries(g).map(([k, v]) => [k, (JSON.stringify(v) || "").length]).sort((a, b) => b[1] - a[1]).slice(0, 25);
  });
  console.log("largest state keys, MB of JSON:\n" + keys.map(([k, n]) => `  ${(n / 1e6).toFixed(2).padStart(6)} ${k}`).join("\n"));
  await browser.close();
})();
