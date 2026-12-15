// place names, seams, for-sale pins and the map filter through the real game:
// A, no lens: park/water names and the sale pins; B, Demand + one firm's book: the district
// names (once each), the dashed seams, the firm's pins, the rest dimmed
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
  await wait(20000);   // the opening fly-in
  // a wide view: fit the whole market (every listing) in frame
  const bbls = await store("s.game.listings.map((l) => l.bbl)");
  log.push(`HARNESS listings ${bbls.length}`);
  log.push(`HARNESS names ${await store("JSON.stringify(s.city.context.features.filter((f) => f.properties.kind === 'label').map((f) => f.properties.labelKind + ':' + f.properties.name))")}`);
  await page.evaluate((b) => window.__godotDev(JSON.stringify({ t: "fit", bbls: b, off: 0 })), bbls);
  await wait(45000);
  log.push(`HARNESS marks ${log.some((l) => l.startsWith('PAGE> {"t":"marks"'))} names ${log.some((l) => l.startsWith('PAGE> {"t":"names"'))}`);
  await shot("A_names_pins");
  const firm = await store("[...s.game.rivals].sort((a, b) => b.bbls.length - a.bbls.length)[0].id");
  await page.evaluate((id) => { const s = window.__bw.getState(); s.showFirmOnMap(id); window.__bw.getState().setLens("demand"); }, firm);
  await wait(4000);
  log.push(`HARNESS lens ${await store("s.lens")} filter ${await store("s.mapFilter")} firm ${firm}`);
  await page.evaluate((b) => window.__godotDev(JSON.stringify({ t: "fit", bbls: b, off: 0 })), bbls);
  await wait(45000);
  await shot("B_demand_firm");
};
