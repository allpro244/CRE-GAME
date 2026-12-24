// A player who clicks anything on the real screens and types nonsense in the boxes. Test script only.
//   BW_NATIVE=<bw_native> SEED=1 CLICKS=400 node tools/breakage/monkey.mjs
import { openUi, newGame } from "./ui.mjs"; import { rng, cashSide, gap, split, faults } from "./lib.mjs"; import { mkdirSync } from "node:fs";
const SEED = +(process.env.SEED ?? 1), CLICKS = +(process.env.CLICKS ?? 300), OUT = process.env.OUT ?? "/tmp/monkey"; mkdirSync(OUT, { recursive: true });
const r = rng(SEED * 104729), pick = (a) => a[Math.floor(r() * a.length)], cash = ["$2.5M", "$20M", "$10M", "$5M"][SEED % 4];
const u = await openUi({ slow: SEED % 3 === 0 ? 150 : 0 }), p = u.page; const log = []; const seen = new Set();
if (process.env.LIVE) { const q = log.push.bind(log); log.push = (x) => { console.log(`[${((Date.now()) % 1e6) / 1000}] ${x}`); return q(x); }; }
const T = ["0", "-1", "-5000000", "999999999999999999", "", "1.5", "0.0001", "abc", "1e9", "$4,250,000", "12m", "  ", "NaN", "1,2,3", "٣", "50%", "--5", "1000000"];
const SKIP = /new game|leave|quit|exit|delete|import|export|^photo|^walk|video settings|randomize|fullscreen|load$|open save|restart|continue|resume|ironman|sandbox|hide panel|add \$100m|main menu|copy|download/i;
await newGame(u, { opts: ["Hamlet", ...(SEED % 2 ? ["4 buildings"] : []), cash], seed: 100 + SEED });
await p.evaluate(() => { window.confirm = () => true; window.__store.getState().setPopupsOff(true); });
const grab = () => p.evaluate(() => window.__store.getState().game && JSON.parse(JSON.stringify(window.__store.getState().game, (k, v) => ArrayBuffer.isView(v) || k === "households" || k === "economy" ? undefined : v)));
const parcels = await p.evaluate(() => window.__store.getState().parcels);
console.log("started"); let g0 = await grab(), side = cashSide(g0), known = new Set(faults(g0, parcels).map((x) => x.code + x.where)), n = 0, bad = 0;
const note = async (code, detail) => { if (seen.has(code)) return; seen.add(code); bad++; const f = `${OUT}/s${SEED}-${bad}.png`; await p.screenshot({ path: f }).catch(() => {}); console.log(`UI FAULT seed ${SEED} M${g0.month} [${code}] ${String(detail).slice(0, 500)}\n   recent: ${log.slice(-9).join(" > ")}\n   ${f}`); };
const t0 = Date.now(), LIMIT = +(process.env.SECS ?? 100) * 1000;
while (n < CLICKS && Date.now() - t0 < LIMIT) {
  n++;
  const roll = r();
  try {
    if (roll < 0.07) { const b = await p.evaluate(([x]) => { const s = window.__store.getState(), g = s.game, own = Object.keys(g.holdings), ls = g.listings.map((l) => l.bbl), all = Object.keys(s.parcels); const from = x < 0.55 && own.length ? own : x < 0.9 && ls.length ? ls : all; const b = from[Math.floor(x * 9973) % from.length]; s.select(b); s.openProperty?.(b, "overview"); return b; }, [r()]); log.push("select " + b); }
    else if (roll < 0.12) { log.push("+1 mo"); await p.evaluate(() => { void window.__store.getState().advance({ quiet: true }); }); }
    else if (roll < 0.24) {
      const inputs = p.locator("input:visible:not([type=checkbox]):not([type=radio]):not([type=file])"), k = await inputs.count(); if (!k) continue;
      const el = inputs.nth(Math.floor(r() * k)), type = await el.getAttribute("type"), label = await el.getAttribute("aria-label") ?? await el.getAttribute("placeholder") ?? "?";
      if (type === "range") { await el.focus({ timeout: 800 }); await p.keyboard.press(pick(["Home", "End", "ArrowLeft", "ArrowRight", "PageUp"])); log.push(`slide [${label}]`); }
      else { const v = pick(T); await el.click({ timeout: 800 }); await p.keyboard.press("Control+a"); if (v) await p.keyboard.type(v, { delay: 0 }); else await p.keyboard.press("Delete"); await p.keyboard.press(pick(["Enter", "Tab"])); log.push(`type [${label}] "${v}"`); }
    } else {
      const got = await p.evaluate(([x, skip]) => { const re = new RegExp(skip, "i"); const top = (e) => { const b = e.getBoundingClientRect(); if (!b.width || b.bottom < 0 || b.top > innerHeight) { e.scrollIntoView({ block: "center" }); } const c = e.getBoundingClientRect(); const h = document.elementFromPoint(c.left + c.width / 2, c.top + c.height / 2); return h && (h === e || e.contains(h)); };
        const all = [...document.querySelectorAll("button:not(:disabled), [role=button], [role=tab], input[type=checkbox], input[type=radio], select")].filter((b) => b.offsetParent && !re.test((b.textContent || b.getAttribute("aria-label") || "").trim())); if (!all.length) return null;
        // buttons that do something with money are pressed more often
        const hot = all.filter((b) => /accept|sign|buy|offer|close|list|refi|borrow|pay|repay|demolish|develop|start|build|convert|counter|confirm|yes|approach|sell|raise|call|distribute|join|assemble|lease|grant|draw/i.test(b.textContent)); const from = x[1] < 0.6 && hot.length ? hot : all;
        const b = from[Math.floor(x[0] * from.length)]; const ok = top(b); document.querySelectorAll("[data-mk]").forEach((e) => e.removeAttribute("data-mk")); b.setAttribute("data-mk", "1"); return { t: (b.getAttribute("aria-label") || b.textContent || b.name || "").trim().slice(0, 50), ok }; }, [[r(), r()], SKIP.source]);
      if (!got || !got.ok) { if (r() < 0.2) await p.keyboard.press("Escape"); continue; }
      const mode = r(), el = p.locator("[data-mk]").first();
      if (mode < 0.2) { await el.dblclick({ timeout: 800, delay: 0 }); log.push(`DOUBLE "${got.t}"`); }
      else if (mode < 0.3) { await p.evaluate(() => { const e = document.querySelector("[data-mk]"); void window.__store.getState().advance({ quiet: true }); e?.click(); e?.click(); }); log.push(`MONTH+CLICKx2 "${got.t}"`); }
      else { await el.click({ timeout: 800 }); log.push(`"${got.t}"`); }
    }
  } catch (e) { if (/closed|crash/i.test(String(e))) { console.log("page gone", String(e).slice(0, 200)); break; } if (!/Timeout/.test(String(e))) log.push("(" + String(e).slice(0, 60) + ")"); }
  if (u.gone) { console.log("GONE", u.gone, log.slice(-6).join(" > "), u.errors); break; }
  await p.waitForTimeout(40).catch(() => {});
  if (u.errors.length) { for (const e of u.errors.splice(0)) await note("page error: " + e.slice(0, 80), e); }
  if (u.panics.length) { for (const e of u.panics.splice(0)) await note("engine panic: " + e.slice(0, 80), e); }
  const txt = await p.evaluate(() => { const t = document.body.innerText; const m = t.match(/.{0,50}(\bNaN\b|\bundefined\b|\[object|Infinity|∞).{0,50}/); return { m: m?.[0], len: t.length, phase: window.__store.getState().phase }; }).catch(() => ({}));
  if (txt.m && !/Saved as/.test(txt.m)) await note("nonsense on screen: " + txt.m.replace(/\d+/g, "#").slice(0, 60), txt.m);
  if (txt.len < 60) await note("blank screen", txt.len);
  if (n % 6 === 0) {
    const ok = await p.waitForFunction(() => { const s = window.__store.getState(); return !s.ticking && !s.advancing; }, null, { timeout: 15000 }).then(() => true, () => false);
    if (!ok) { await note("clock stuck running for 15 s", ""); continue; }
    const g = await grab(); if (!g) { await note("no game", ""); break; }
    const s2 = cashSide(g), d = gap(side, s2);
    if (g.month < g0.month) await note("month went back", `${g0.month} to ${g.month}`);
    else if (Math.abs(d) >= 0.01) await note("cash with no ledger entry", `$${d.toFixed(2)} ${JSON.stringify(split(side, s2))}`);
    side = s2; const now = new Set(); for (const x of faults(g, parcels)) { now.add(x.code + x.where); if (!known.has(x.code + x.where)) await note(x.code, x.where + " " + x.detail); } known = now; g0 = g;
    if (g.gameOver) { console.log("game over M" + g.month, JSON.stringify(g.gameOver).slice(0, 120)); break; }
  }
}
if (!u.gone) await p.screenshot({ path: `${OUT}/s${SEED}-end.png` }).catch(() => {});
console.log(`UI DONE seed ${SEED} moves ${n} month ${g0.month} cash ${Math.round(g0.cash)} deeds ${Object.keys(g0.holdings).length} jobs ${Object.keys(g0.developments ?? {}).length} faults ${bad}`);
if (process.env.LOG) console.log(log.join(" > "));
await u.close(); process.exit(0);
