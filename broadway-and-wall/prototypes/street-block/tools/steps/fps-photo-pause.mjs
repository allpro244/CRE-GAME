// FPS readout, pause under a page, photo frame through the real game
export default async ({ page, shot, store, until, wait, log }) => {
  const built = () => log.filter((l) => l.startsWith("WORLD built")).length;
  await until(async () => (await store("s.phase")) === "menu", 60000, 500);
  const n0 = built();
  await page.getByRole("button", { name: /Break ground/ }).click();
  await until(async () => (await store("s.phase")) === "playing", 240000, 1000);
  await until(async () => built() > n0, 180000, 1000);
  const primer = page.getByRole("button", { name: "I know this" });
  if (await primer.count()) await primer.first().click();
  await page.evaluate(() => window.__bw.getState().setFpsOn(true));
  const fpsOk = await until(async () => (await store("s.fps")) > 0, 30000, 500);
  log.push(`HARNESS fps in the store: ${fpsOk ? await store("s.fps") : "none"}`);
  await page.evaluate(() => window.__bw.getState().setPage("portfolio"));
  await wait(3000);
  await page.evaluate(() => window.__bw.getState().setPage("none"));
  await wait(2000);
  await page.evaluate(() => window.__bw.getState().setPhotoFrame(true));
  await wait(20000);
  await shot("photo_frame");
};
