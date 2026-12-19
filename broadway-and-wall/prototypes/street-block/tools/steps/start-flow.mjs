// the start flow through the real menus: setup -> play -> New city -> menu -> another town -> reload -> Continue
export default async ({ page, shot, store, until, wait, log }) => {
  const built = () => log.filter((l) => l.startsWith("WORLD built")).length;
  const playing = () => until(async () => (await store("s.phase")) === "playing", 240000, 1000);
  const dismissPrimer = async () => { const b = page.getByRole("button", { name: "I know this" }); if (await b.count()) await b.first().click(); };
  await until(async () => (await store("s.phase")) === "menu", 60000, 500);
  await page.getByRole("radio", { name: "Hamlet" }).click();
  await page.getByLabel("Seed", { exact: true }).fill("4242");
  const firm = page.getByLabel("Firm name");
  if (!await until(async () => !!await firm.getAttribute("placeholder")
    && await page.locator("#setup-mix").evaluateAll(nodes => /^[1-9]/.test(nodes[0]?.textContent ?? "")), 15000))
    throw new Error("Setup never received the opening firms or the generated name");
  const expected = await firm.getAttribute("placeholder");
  await shot("1_setup");
  let n0 = built();
  await page.getByRole("button", { name: /Break ground/ }).click();
  if (!(await playing())) throw new Error("no play after Break ground");
  await until(async () => built() > n0, 180000, 1000);
  if (await store("s.game.firm.name") !== expected) throw new Error("Firm changed between setup and play");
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
  if (!await until(async () => await store("s.game.month > 0 && s.autosave.month === s.game.month"), 120000))
    throw new Error("Second town did not advance and autosave");
  const identity = "JSON.stringify([s.game.citySeed, s.game.month, s.game.cash, s.game.firm.name, Object.keys(s.game.holdings)])";
  const saved = await store(identity);
  await shot("4_second_town");
  // the app restarted: reload, Continue
  await page.reload();
  await until(async () => (await store("s.phase")) === "menu", 60000, 500);
  await shot("5_menu_after_reload");
  n0 = built();
  await page.getByRole("button", { name: /Continue/ }).first().click();
  if (!(await playing())) throw new Error("no play after Continue");
  await until(async () => built() > n0, 180000, 1000);
  if (await store(identity) !== saved) throw new Error("Continue changed the saved campaign");
  await wait(3000);
  await shot("6_continued");
};
