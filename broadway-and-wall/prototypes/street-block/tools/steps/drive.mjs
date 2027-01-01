// driving through the real page: to a parked car, F, off down the street, the seat, a look straight up, R, out again, and one out
// of the traffic.
// CAR=x,y,left is a parked car of that town: where it stands (metres east, north) and radians left of north to look at it from
// beside it. TAKE=x,y,left;... is where cars of the traffic wait at the lamps, to take one of them. Without CAR the run stops once the town is up and leaves it in CITY, for tools/check-drive.gd parts=where to find some.
import { writeFileSync } from "node:fs";
export default async ({ page, shot, store, until, wait, log }) => {
  await page.evaluate(() => {      // (the page's own line to Godot, to be set down by the car)
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (m) { if (String(m).includes('"t":"city"')) window.city = m; window.toGodot = (o) => send.call(this, JSON.stringify(o)); return send.call(this, m); };
  });
  await until(async () => (await store("s.phase")) === "menu", 60000, 500);
  await page.getByRole("radio", { name: process.env.TOWN ?? "Hamlet" }).click();
  await page.getByLabel("Seed", { exact: true }).fill("4242");
  await wait(1500);
  await page.getByRole("button", { name: /Break ground/ }).click();
  if (!await until(async () => (await store("s.phase")) === "playing", 240000, 1000)) throw new Error("no play after Break ground");
  await until(async () => log.some((l) => l.startsWith("WORLD built")), 240000, 1000);
  if (!process.env.CAR) { writeFileSync(process.env.CITY, JSON.stringify((({ city, ...m }) => city ?? m)(JSON.parse(await page.evaluate(() => window.city))))); return; }
  const [x, y, at] = process.env.CAR.split(",").map(Number);
  const primer = page.getByRole("button", { name: "I know this" }), walk = page.getByRole("button", { name: "Walk" });
  const inTown = async () => await page.locator(".walk-map-round").count() > 0;
  for (let i = 0; i < 30 && !await inTown(); i++) {      // (the first card of a game may come a moment later)
    if (await primer.count()) await primer.first().click().catch(() => {});
    else if (await walk.count()) await walk.first().click({ timeout: 2000 }).catch(() => {});
    await wait(1000);
  }
  await wait(3000);
  await page.evaluate(([x, y]) => window.toGodot({ t: "walkTo", x, y }), [x + Math.sin(at) * 2, y - Math.cos(at) * 2]);
  await wait(2500);
  const ask = async () => (await page.locator(".walk-ask").allInnerTexts()).join("").replace(/\s+/g, " ");
  for (let i = 0; i < 24 && !await ask(); i++) { await page.evaluate(() => window.toGodot({ t: "look", x: 0.3, y: 0 })); await wait(900); }
  log.push(`HARNESS asks "${await ask()}"`);
  await shot("1_ask");
  await page.keyboard.press("KeyF");
  const speed = async () => (await page.locator(".walk-speed").allInnerTexts()).join("");
  if (!await until(async () => await speed() !== "", 40000, 500)) throw new Error("never in the car");
  await shot("2_in");
  await page.keyboard.press("KeyR");
  await wait(1500);
  await page.keyboard.down("KeyW");
  let top = 0;
  for (let i = 0; i < 20; i++) { await wait(400); top = Math.max(top, parseInt(await speed()) || 0); }
  log.push(`HARNESS top ${top} mph, asks "${await ask()}"`);
  await shot("3_going");
  await page.keyboard.press("KeyV");
  await wait(1500);
  await shot("4_seat");
  await page.keyboard.press("KeyV");
  await page.evaluate(() => window.toGodot({ t: "look", x: 0, y: 1.3 }));
  await wait(1500);
  await shot("5_up");
  await page.keyboard.up("KeyW");
  await page.keyboard.press("KeyF");
  if (!await until(async () => await speed() === "", 60000, 500)) throw new Error("never out of the car");
  await wait(3000);
  log.push(`HARNESS out; asks "${await ask()}"`);
  await shot("6_out");
  // and one out of the traffic: he looks about until one comes by
  const takes = async () => (await ask()).includes("Take");
  const spots = process.env.TAKE?.split(";").map((t) => t.split(",").map(Number)) ?? [];
  for (let i = 0; i < 90 && !await takes(); i++) {
    if (spots.length && i % 15 === 0) { const [x, y, at] = spots[i / 15 % spots.length]; await page.evaluate(([x, y]) => window.toGodot({ t: "walkTo", x, y }), [x + Math.sin(at) * 2.2, y - Math.cos(at) * 2.2]); }
    await page.evaluate(() => window.toGodot({ t: "look", x: 0.5, y: 0 }));
    await wait(700);
  }
  log.push(`HARNESS asks "${await ask()}"`);
  await page.keyboard.press("KeyF");
  await wait(1500);
  await shot("7_hailed");
  if (!await until(async () => await speed() !== "", 60000, 500)) throw new Error("the car of the traffic was not taken");
  await wait(2000);
  await shot("8_taken");
  await page.keyboard.press("KeyF");
  if (!await until(async () => await speed() === "", 60000, 500)) throw new Error("never out of the car taken");
  await wait(2000);
  await page.keyboard.press("Escape"); await wait(600); await page.keyboard.press("Escape"); await wait(2000);
  await shot("9_map");
};
