// the person dragged from the map's bar onto a street and onto a building, "Walk here", and back to the same map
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
  await wait(2000);
  const s = page.viewportSize(), cx = s.width * 0.55, cy = s.height * 0.5;
  const note = async (what) => log.push(`HARNESS ${what}: ${await page.evaluate(() => (document.querySelector(".walk-drop")?.className ?? "nobody") + " | " + (document.querySelector(".walk-drop-name")?.textContent ?? ""))}`);
  const lift = async () => {
    const b = await page.locator(".walker-btn").boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
  };
  await page.mouse.move(cx, cy);
  for (let i = 0; i < 9; i++) await page.mouse.wheel(0, -100);
  await wait(6000);   // (the opening flight over the town)
  await shot("0_map");
  // over the water: nobody stands there; back on the bar's far side, Escape puts them back
  await lift();
  await page.mouse.move(s.width - 40, s.height - 160, { steps: 6 }); await wait(1500); await note("far corner");
  await page.keyboard.press("Escape"); await page.mouse.up(); await wait(300); await note("after Escape");
  // held, over the middle of the town, with the wheel turned meanwhile
  await lift();
  await page.mouse.move(cx, cy, { steps: 8 });
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -100);
  await wait(2500); await note("held");
  await shot("1_held");
  await page.mouse.up();
  await wait(300); await shot("2_flying");
  await until(async () => page.evaluate(() => document.documentElement.classList.contains("walk-held")), 8000);
  await wait(5000); await shot("3_landed");
  await page.keyboard.press("Escape"); await wait(600); await page.keyboard.press("Escape");
  await wait(6000); await shot("4_map_again");
  // pressed and let go: they stay on the pointer, and a click puts them down
  await lift(); await page.mouse.up(); await wait(200);
  await page.mouse.move(cx + 120, cy + 60, { steps: 6 }); await wait(1500); await note("carried");
  await page.mouse.down(); await page.mouse.up();
  await wait(6000); await shot("5_clicked_down");
  // "Walk here" on a building's card, then E opens what is looked at
  await page.keyboard.press("Escape"); await wait(600); await page.keyboard.press("Escape"); await wait(3000);
  const here = page.getByRole("button", { name: "Walk here" });
  for (const [x, y] of [[0, 0], [40, 30], [-50, 40], [60, -50], [-70, -40]]) {     // (the first may be a street)
    await page.mouse.move(cx + x, cy + y); await wait(500); await page.mouse.click(cx + x, cy + y);
    if (await until(async () => (await here.count()) > 0, 4000)) break;
  }
  if (!await here.count()) throw new Error("no Walk here on the card");
  const asked = await store("s.selectedBBL");
  await shot("6_card");
  await here.first().click(); await wait(6000); await shot("7_in_front");
  await page.keyboard.press("KeyE");
  await until(async () => (await store("s.selectedBBL")) !== null, 6000);
  log.push(`HARNESS asked ${asked}, opened ${await store("s.selectedBBL")}`); await shot("8_panel");
  log.push(`HARNESS walking ${await page.evaluate(() => document.documentElement.classList.contains("walk-held"))}`);
};
