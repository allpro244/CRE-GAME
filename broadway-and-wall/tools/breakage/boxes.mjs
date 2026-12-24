// Every box a player can type in, with zero, negative, huge, blank, decimal, pasted and nonsense values. Test script only.
import { openUi, newGame, month, quiet, later } from "./ui.mjs"; import { cashSide, gap } from "./lib.mjs";
const T = ["0", "-1", "-5000000", "999999999999999999", "", "0.0001", "abc", "1e9", "$4,250,000.75", "12m", "NaN", "٣", "50%", "Infinity", "1 000 000", "2k"];
const u = await openUi(), p = u.page; await newGame(u, { opts: ["Hamlet", "4 buildings", "$20M"], seed: 7 }); await month(u, 3);
await p.evaluate(() => { window.__toasts = []; window.__store.subscribe((s, o) => { if (s.toast && s.toast !== o.toast) window.__toasts.push(s.toast.text); }); });
await p.evaluate(() => { const s = window.__store.getState(); s.setPopupsOff(true); s.setAlertsOff(true); });
const G = () => p.evaluate(() => { const g = window.__store.getState().game; return JSON.parse(JSON.stringify(g, (k, v) => ArrayBuffer.isView(v) || k === "households" || k === "economy" ? undefined : v)); });
const seen = new Set();
async function sweep(where) {
  await p.waitForTimeout(500); await later(u);
  const S = "input:visible:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range])", k = await p.locator(S).count();
  for (let i = 0; i < k; i++) {
    const el = p.locator(S).nth(i), label = `${where} [${await el.getAttribute("aria-label").catch(() => "") ?? ""}|${await el.getAttribute("placeholder").catch(() => "") ?? ""}|${await el.getAttribute("class").catch(() => "")}]`; if (seen.has(label)) continue; seen.add(label);
    const out = []; const a = await G(), start = await el.inputValue().catch(() => "?");
    for (const v of T) {
      try { await el.click({ timeout: 700 }); await p.keyboard.press("Control+a"); if (v) await p.keyboard.insertText(v); else await p.keyboard.press("Delete"); await p.keyboard.press("Tab"); await p.waitForTimeout(60); } catch { out.push(`${v}: gone`); break; }
      const now = await el.inputValue({ timeout: 500 }).catch(() => "?"); const bad = await p.evaluate(() => (document.body.innerText.match(/.{0,40}(\bNaN\b|\bundefined\b|\[object|Infinity|∞).{0,40}/) ?? [])[0]); out.push(`"${v}"→${now}${bad ? " !!" + bad : ""}`);
    }
    const b = await G(), d = gap(cashSide(a), cashSide(b)), t = await p.evaluate(() => window.__toasts.splice(0)); console.log(`${label} was ${start}: ${out.join("  ")}${Math.abs(b.cash - a.cash) > 1 ? " CASH MOVED " + (b.cash - a.cash) : ""}${Math.abs(d) > 0.01 ? " LEDGER " + d : ""}${t.length ? " toasts " + t.join("/").slice(0, 200) : ""}${u.errors.length ? " ERR " + u.errors.splice(0).join(";").slice(0, 300) : ""}`);
  }
}
const own = await p.evaluate(() => Object.keys(window.__store.getState().game.holdings));
const lists = await p.evaluate(() => { const s = window.__store.getState(); return s.game.listings.slice(0, 40).map((l) => [l.bbl, s.parcels[l.bbl].class, l.ask]).sort((a, b) => a[2] - b[2]); });
const land = lists.find((x) => x[1] === "land"), bld = lists.find((x) => x[1] !== "land" && x[2] < 1e7);
const open = (b, t) => p.evaluate(([b, t]) => { const s = window.__store.getState(); s.setPage("none"); s.openProperty(b, t); }, [b, t]);
const part = process.env.PART ?? "pages";
if (part === "pages") for (const pg of (process.env.PAGES ?? "").split(",")) { await p.evaluate((x) => window.__store.getState().setPage(x), pg).catch(() => {}); await sweep("page " + pg); for (const t of await p.locator("[role=tab]:visible").allInnerTexts().catch(() => [])) { await p.locator("[role=tab]:visible", { hasText: t }).first().click({ timeout: 600 }).catch(() => {}); await sweep(`page ${pg}/${t}`); } }
if (part === "own") for (const t of (process.env.TABS ?? "").split(",")) { await open(own[0], t); await sweep("own " + t); }
if (part === "buy") { if (bld) { await open(bld[0], "summary"); await sweep("listed building"); } if (land) { await open(land[0], "summary"); await sweep("listed lot"); await p.evaluate(async ([b, ask]) => { await window.__store.getState().buy(b, "cash", 1, ask); }, [land[0], land[2]]); await quiet(u); for (const t of (process.env.TABS ?? "").split(",")) { await open(land[0], t); await sweep("own lot " + t); } } }
await p.screenshot({ path: `/tmp/boxes-${part}.png` }); console.log("done", part); await u.close(); process.exit(0);
