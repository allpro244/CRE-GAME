// "Watch site" and the time-lapse, pressed in a running game: nine months on, the tallest building going up is selected and
// watched, the drag that ends it, and a building finished since is put up again from its delivery card
export default async ({ page, shot, store, until, wait, log }) => {
  const built = () => log.filter((l) => l.startsWith("WORLD built")).length;
  const say = (t) => { log.push(`HARNESS ${t}`); console.log(t); };
  await until(async () => (await store("s.phase")) === "menu", 60000, 500);
  await page.getByRole("radio", { name: "4 buildings" }).first().click();
  const n0 = built();
  await page.getByRole("button", { name: /Break ground/ }).click();
  await until(async () => (await store("s.phase")) === "playing", 240000, 1000);
  await until(async () => built() > n0, 180000, 1000);
  const primer = page.getByRole("button", { name: "I know this" });
  if (await primer.count()) await primer.first().click();
  await page.evaluate(() => window.__bw.setState({ popupsOff: true, alertsOff: true }));
  const jobs0 = await store("(s.game.cityJobs ?? []).map((j) => j.bbl)");
  for (let m = 1; m <= 9; m++) {
    page.evaluate(() => { window.__bw.getState().advance(); });
    await until(async () => (await store("s.game.month")) >= m, 60000, 300);
  }
  const jobs = await store("(s.game.cityJobs ?? []).filter((j) => j.shell === undefined).map((j) => ({ bbl: j.bbl, floors: j.floors ?? 0, start: j.startM, end: j.deliverM, m: s.game.month }))");
  say(`${jobs0.length} city jobs at the start, ${jobs.length} now`);
  const mid = (j) => { const p = (j.m - j.start) / (j.end - j.start); return p > 0.3 && p < 0.75; };
  const pick = [...jobs].sort((a, b) => (mid(b) - mid(a)) || b.floors - a.floors)[0];
  // (a letter or a card can open over the map after a month: put it off)
  const clear = async () => {
    for (let n = 0; n < 6; n++) {
      await wait(1500);
      const later = page.locator(".modal-backdrop, .delivery-ceremony").getByRole("button", { name: /^(Decide later|Close|Later)$/ });
      if (!(await later.count())) break;
      await later.first().click({ timeout: 5000 }).catch(() => {});
    }
  };
  await clear();
  await page.evaluate((b) => window.__bw.getState().focus(b, true), pick.bbl);
  await wait(3000);
  say(await store("JSON.stringify({ page: s.page, sel: s.selectedBBL, month: s.game.month })") + " " + JSON.stringify(await page.locator(".map-controls-watch").allInnerTexts()));
  // a click that a card can get in front of: clear and try again
  const press = async (name) => {
    for (let n = 0; n < 5; n++) {
      await clear();
      if (await page.getByRole("button", { name }).first().click({ timeout: 6000 }).then(() => true, () => false)) return;
    }
    throw new Error(`could not press ${name}`);
  };
  await press("Watch site");
  await wait(20000);
  say(`watching ${pick.bbl}: button says ${await page.locator(".map-controls-watch").allInnerTexts()}`);
  await clear();
  await shot("watch");
  await clear();
  await press("Stop watching");
  await wait(2500);
  say(`after stop: ${await page.getByRole("button", { name: "Watch site" }).count()} Watch site button`);
  const left = await store(`${JSON.stringify(jobs0)}.filter((b) => !(s.game.cityJobs ?? []).some((j) => j.bbl === b) && s.game.built?.[b])`);
  say(`${left.length} finished since`);
  await clear();
  if (left.length) {
    await page.evaluate((b) => window.__bw.setState({ page: "none", deliveryCeremony: { bbl: b, address: "A building finished since", use: "Office", sf: 100000, rival: false } }), left[0]);
    await wait(500);
    await wait(2500);
    say(`the card: ${await store("JSON.stringify([s.page, s.phase, s.yearReviewY, s.yearReviewOpen, !!s.goalCard, !!s.exitCard, !!s.deliveryCeremony])")} ${(await page.locator(".delivery-ceremony").allInnerTexts()).join().slice(0, 120)}`);
    await page.getByRole("button", { name: "Watch the time-lapse" }).click();
    await wait(12000);
    await wait(25000);
    await shot("lapse");
  }
};
