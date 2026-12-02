const { chromium } = require("playwright");
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => !!window.__store && [...document.querySelectorAll("button")].some((b) => b.textContent.includes("Break ground")), null, { timeout: 180000 });
  await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Break ground")).click());
  await page.waitForFunction(() => window.__store.getState().phase === "playing", null, { timeout: 240000 });
  await page.waitForTimeout(3000);
  for (let k = 0; k < 4; k++) { await page.keyboard.press("Escape"); await page.waitForTimeout(200); }
  const monthTimes = async (n) => page.evaluate(async (n) => {
    const out = [];
    for (let i = 0; i < n; i++) {
      const st = window.__store.getState(); const m0 = st.game.month; const t0 = performance.now();
      await st.advance();
      while (window.__store.getState().game.month === m0) await new Promise((r) => setTimeout(r, 5));
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      out.push(Math.round(performance.now() - t0));
      // close any card that popped
      document.querySelectorAll(".modal-backdrop [data-esc]").forEach((b) => b.click());
    }
    return out;
  }, n);
  console.log("year 1 months (ms):", (await monthTimes(4)).join(", "));
  for (let y = 0; y < 19; y++) {
    const t0 = Date.now();
    await page.evaluate(async () => {
      const st = window.__store.getState(); const m0 = st.game.month;
      st.advanceYear();
      while (window.__store.getState().game.month < m0 + 12 && !window.__store.getState().game.gameOver) {
        await new Promise((r) => setTimeout(r, 50));
        document.querySelectorAll(".modal-backdrop [data-esc]").forEach((b) => b.click());
        const s2 = window.__store.getState(); if (!s2.advancing && s2.game.month < m0 + 12) s2.advanceYear();
      }
      if (window.__store.getState().game.gameOver) window.__store.setState({ game: { ...window.__store.getState().game, gameOver: null, cash: 6e6 } });
    });
    const g = await page.evaluate(() => ({ m: window.__store.getState().game.month, heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : -1 }));
    console.log(`year ${Math.floor(g.m / 12)}: year took ${((Date.now() - t0) / 1000).toFixed(0)}s, heap ${g.heap}MB`);
  }
  console.log("year 20 months (ms):", (await monthTimes(4)).join(", "));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Profiler.enable"); await cdp.send("Profiler.setSamplingInterval", { interval: 500 }); await cdp.send("Profiler.start");
  await monthTimes(3);
  const { profile } = await cdp.send("Profiler.stop");
  require("fs").writeFileSync("/tmp/claude-0/ui20.cpuprofile", JSON.stringify(profile));
  await browser.close();
})();
