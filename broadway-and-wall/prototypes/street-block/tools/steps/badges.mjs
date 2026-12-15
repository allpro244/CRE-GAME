// the map's chips over the Godot city: a book of four buildings, a few months advanced; the
// shot right after an advance catches the event pops rising, with the badges in place
export default async ({ page, shot, store, until, wait, log }) => {
  const built = () => log.filter((l) => l.startsWith("WORLD built")).length;
  await until(async () => (await store("s.phase")) === "menu", 60000, 500);
  await page.getByRole("radio", { name: "4 buildings" }).first().click();
  const n0 = built();
  await page.getByRole("button", { name: /Break ground/ }).click();
  await until(async () => (await store("s.phase")) === "playing", 240000, 1000);
  await until(async () => built() > n0, 180000, 1000);
  const primer = page.getByRole("button", { name: "I know this" });
  if (await primer.count()) await primer.first().click();
  // fly to the book: the first holding, so its chips are on screen
  const first = await store("Object.keys(s.game.holdings)[0]");
  log.push(`HARNESS holdings ${await store("Object.keys(s.game.holdings).join(' ')")}`);
  await page.evaluate((b) => window.__bw.getState().focus(b, true), first);
  await wait(6000);
  await page.evaluate(() => window.__bw.getState().select(null));
  // years on until the book has something to pin (a loan coming due, a lease roll), then a month
  // more, so the pops rise as the shot is taken
  for (let y = 0; y < 8 && (await page.locator(".godot-chips .map-badge").count()) === 0; y++) {
    await page.evaluate(() => window.__bw.getState().advanceYear());
    await wait(4000);
  }
  // fly to the badged lot, so its chip stands clear of the panels
  const addr = ((await page.locator(".godot-chips .map-badge").first().getAttribute("aria-label")) ?? "").split(" — ")[0];
  const bb = await page.evaluate((a) => Object.values(window.__bw.getState().parcels).find((p) => p.address === a)?.bbl, addr);
  log.push(`HARNESS badge on ${addr} (${bb})`);
  if (bb) { await page.evaluate((b) => window.__bw.getState().focus(b, true), bb); await wait(8000); await page.evaluate(() => window.__bw.getState().select(null)); }
  await page.evaluate(() => window.__bw.getState().advance());
  await wait(800);
  // (a letter can open over the city after the month: put it off)
  const later = page.getByRole("button", { name: "Decide later" });
  if (await later.count()) await later.first().click();
  await wait(400);
  log.push(`HARNESS chip state ${await page.evaluate(() => JSON.stringify({ d: window.__godotProj?.d, n: Object.keys(window.__godotProj?.pts ?? {}).length, chips: [...document.querySelectorAll(".godot-chips .map-badge")].map((e) => [e.style.visibility, e.style.left, e.style.top]) }))}`);
  log.push(`HARNESS chips ${await page.locator(".godot-chips .map-badge").count()} badges, ${await page.locator(".godot-chips .map-pop").count()} pops`);
  await shot("chips");
};
