// the camera through the real game: a book of four; "show book on map" fits them all; then a
// lot is focused and the flight leaves the notes panel its side (the lot lands in the open part)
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
  await page.evaluate(() => window.__bw.getState().showBookOnMap());
  await wait(3000);
  log.push(`HARNESS fit sent: ${log.some((l) => l.startsWith('PAGE> {"t":"fit"'))}`);
  const first = await store("Object.keys(s.game.holdings)[0]");
  await page.evaluate((b) => window.__bw.getState().focus(b, true), first);
  await wait(60000);   // (the software renderer here draws a few frames a second at best)
  log.push(`HARNESS fly ${log.filter((l) => l.startsWith('PAGE> {"t":"fly"')).pop()}`);
  await shot("panel_offset");
};
