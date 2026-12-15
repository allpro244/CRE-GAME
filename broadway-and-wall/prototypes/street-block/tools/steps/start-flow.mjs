// the start flow through the real menus: setup -> play -> New city -> menu -> another town -> reload -> Continue
export default async ({ page, shot, store, until, wait, log }) => {
  const built = () => log.filter((l) => l.startsWith("WORLD built")).length;
  const playing = () => until(async () => (await store("s.phase")) === "playing", 240000, 1000);
  const dismissPrimer = async () => { const b = page.getByRole("button", { name: "I know this" }); if (await b.count()) await b.first().click(); };
  await until(async () => (await store("s.phase")) === "menu", 60000, 500);
  await shot("1_setup");
  let n0 = built();
  await page.getByRole("button", { name: /Break ground/ }).click();
  if (!(await playing())) throw new Error("no play after Break ground");
  await until(async () => built() > n0, 180000, 1000);
  await dismissPrimer();
  await page.getByRole("button", { name: /Advance/ }).first().click();
  await wait(4000);
  await shot("2_new_game");
  log.push(`HARNESS town 1: ${await store("s.city?.manifest?.city ?? s.city?.name ?? ''")}`);
  // back to the menu: New city (twice: it asks)
  await page.getByRole("button", { name: /New city/ }).click();
  await page.getByRole("button", { name: /Erase\?/ }).click();
  await until(async () => (await store("s.phase")) === "menu", 60000, 500);
  await shot("3_menu");
  // another town: the setup's New map gives a fresh seed
  const nm = page.getByRole("button", { name: "New game" });
  if (await nm.count()) await nm.first().click();
  await page.getByRole("button", { name: "New map" }).first().click();
  n0 = built();
  await page.getByRole("button", { name: /Break ground/ }).click();
  if (!(await playing())) throw new Error("no play for the second town");
  await until(async () => built() > n0, 180000, 1000);
  await dismissPrimer();
  await page.getByRole("button", { name: /Advance/ }).first().click();
  await wait(4000);
  await shot("4_second_town");
  // the app restarted: reload, Continue
  await page.reload();
  await until(async () => (await store("s.phase")) === "menu", 60000, 500);
  await shot("5_menu_after_reload");
  n0 = built();
  await page.getByRole("button", { name: /Continue/ }).first().click();
  if (!(await playing())) throw new Error("no play after Continue");
  await until(async () => built() > n0, 180000, 1000);
  await wait(3000);
  await shot("6_continued");
};
