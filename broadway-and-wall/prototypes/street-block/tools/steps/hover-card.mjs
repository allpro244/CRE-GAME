// the hover card through the real game: new game, then the pointer over the city (the X cursor
// for Godot's pick, the page's own pointer for the card) on a few spots till one is a lot
import { execFileSync } from "node:child_process";
export default async ({ page, shot, store, until, wait, log }) => {
  const built = () => log.filter((l) => l.startsWith("WORLD built")).length;
  await until(async () => (await store("s.phase")) === "menu", 60000, 500);
  const n0 = built();
  await page.getByRole("button", { name: /Break ground/ }).click();
  await until(async () => (await store("s.phase")) === "playing", 240000, 1000);
  await until(async () => built() > n0, 180000, 1000);
  const primer = page.getByRole("button", { name: "I know this" });
  if (await primer.count()) await primer.first().click();
  await wait(3000);
  for (const [x, y] of [[760, 380], [700, 420], [820, 330], [640, 300], [900, 450]]) {
    execFileSync("xdotool", ["mousemove", String(x), String(y)]);
    await page.mouse.move(x, y);
    const ok = await until(async () => !!(await store("s.hoveredBBL")), 15000, 500);
    if (ok) { await page.mouse.move(x + 1, y); log.push(`HARNESS hover ${await store("s.hoveredBBL")} at ${x},${y}`); break; }
  }
  await shot("hover");
  // the Stats toggle off: no card
  await page.evaluate(() => window.__bw.getState().setHoverCard?.(false));
  await shot("hover_off");
};
