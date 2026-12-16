// the Build desk in the Godot window with no map layer anywhere: a big lot's Build tab, its
// scheme's 3D model (viewerCity), the form cards and landmarks (deskShapes), the fits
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
  const bbl = await store("Object.keys(s.game.holdings).sort((a, b) => (s.parcels[b]?.lotArea ?? 0) - (s.parcels[a]?.lotArea ?? 0))[0]");
  // the viewers' models with no map anywhere: a street building alone (streetModel), a scheme (schemeModel)
  const models = await page.evaluate((b) => {
    const c = window.__viewerCity();
    const count = (m) => { if (!m) return null; let n = 0; m.group.traverse((o) => { if (o.isMesh) n++; }); return { meshes: n, height: Math.round(m.height), neighbours: m.neighbours.length }; };
    return { street: count(c?.standingModel(b)), scheme: count(c?.schemeModel({ bbl: b, cls: "office", heightM: 40, floors: 11, construction: false, cov: 0.8, year: 2005 })) };
  }, bbl);
  log.push(`HARNESS models ${JSON.stringify(models)}`);
  await page.evaluate((b) => window.__bw.getState().openProperty(b, "summary"), bbl);
  await wait(3000);
  const todo = page.getByText("To do", { exact: false }).first();
  if (await todo.count()) await todo.click();
  await wait(15000);
  log.push(`HARNESS canvases ${await page.evaluate(() => document.querySelectorAll("canvas").length)}`);
  await shot("property_3d");
  await page.evaluate((b) => window.__bw.getState().setDesignPreview({ bbl: b, use: "office", floors: 30, cov: 0.8, design: {} }), bbl);
  await wait(3000);
  log.push(`HARNESS three ${await page.evaluate(() => typeof window.__three)} fits ${JSON.stringify(await store("s.designSigFits"))}`);
  log.push(`HARNESS forms ${await page.evaluate((b) => window.__desk.formsOn(b, 12, 0.85, "office", 2005).length, bbl)}`);
};
