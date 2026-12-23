// the corner map, the big one, a click on it to go there, and a month closing while the player stands in the street
export default async ({ page, shot, store, until, wait, log }) => {
  await until(async () => (await store("s.phase")) === "menu", 60000, 500);
  await page.getByRole("radio", { name: process.env.TOWN ?? "Hamlet" }).click();
  await page.getByLabel("Seed", { exact: true }).fill("4242");
  await wait(1500);
  await page.getByRole("button", { name: /Break ground/ }).click();
  if (!await until(async () => (await store("s.phase")) === "playing", 240000, 1000)) throw new Error("no play after Break ground");
  await until(async () => log.some((l) => l.startsWith("WORLD built")), 240000, 1000);
  const primer = page.getByRole("button", { name: "I know this" });
  if (await primer.count()) await primer.first().click();
  await wait(8000);
  const held = () => page.evaluate(() => document.documentElement.classList.contains("walk-held"));
  const label = () => page.evaluate(() => document.querySelector(".walk-where")?.textContent ?? "");
  const s = page.viewportSize(), man = await page.locator(".walker-btn").boundingBox();
  await page.mouse.move(man.x + man.width / 2, man.y + man.height / 2); await page.mouse.down();
  await page.mouse.move(s.width * 0.5, s.height * 0.45, { steps: 6 }); await wait(2000); await page.mouse.up();
  if (!await until(held, 15000)) throw new Error("not walking");
  await until(async () => (await label()) !== "", 15000);
  await wait(4000);
  log.push(`HARNESS at ${await label()}`); await shot("1_corner");
  await page.keyboard.press("KeyM");
  await page.locator(".walk-big canvas").waitFor();
  await wait(800); log.push(`HARNESS map open, held ${await held()}`); await shot("2_big");
  const b = await page.locator(".walk-big canvas").boundingBox();
  await page.mouse.click(b.x + 3, b.y + 3); await wait(2500);       // the sea: the map stays
  log.push(`HARNESS sea: map open ${await page.locator(".walk-big").count()}`);
  await page.mouse.click(b.x + b.width * 0.3, b.y + b.height * 0.5);
  if (!await until(async () => (await page.locator(".walk-big").count()) === 0, 10000)) throw new Error("the click went nowhere");
  const said = () => log.filter((l) => l.includes('"walkAt"')).map((l) => JSON.parse(l.slice(l.indexOf("{")))).at(-1);
  if (!await until(async () => said().x < -60, 15000)) throw new Error(`the map does not follow the player: ${JSON.stringify(said())}`);
  await wait(6000); log.push(`HARNESS went to ${await label()}, held ${await held()}`); await shot("3_went");
  // two months close around them
  const month = await store("s.game.month");
  await page.keyboard.press("Escape"); await wait(600);
  for (let i = 0; i < 2; i++) { await page.getByRole("button", { name: /^Advance/ }).click(); await wait(5000); }
  log.push(`HARNESS month ${month} to ${await store("s.game.month")}, at ${await label()}, holdings ${await store("Object.keys(s.game.holdings ?? {}).length")}`);
  await shot("4_months");
};
