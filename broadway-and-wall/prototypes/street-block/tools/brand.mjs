// The program's icon and opening picture, drawn from their two vector files:
//   node tools/brand.mjs      (needs the browser the tests use)
// godot/brand/mark.svg -> icon.png (256, the window and the taskbar) and icon.ico (16 to 256, the .exe)
// godot/brand/splash.svg -> splash.png (the screen before the first page). Run it after changing either.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright");
const dir = join(dirname(fileURLToPath(import.meta.url)), "../godot/brand");
const browser = await chromium.launch();
async function draw(file, w, h) {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  const svg = readFileSync(join(dir, file), "utf8").replace(/ width="\d+" height="\d+">/, ` width="${w}" height="${h}">`);
  await page.setContent(`<body style="margin:0">${svg.replace("<svg ", '<svg style="display:block" ')}`);
  const png = await page.screenshot({ omitBackground: true });
  await page.close();
  return png;
}
const sizes = [256, 128, 64, 48, 32, 24, 16];
const icons = [];
for (const n of sizes) icons.push(await draw("mark.svg", n, n));
writeFileSync(join(dir, "icon.png"), icons[0]);
// an .ico is a list of pictures: 6 bytes, 16 for each, then the PNGs
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let at = head.length;
sizes.forEach((n, i) => {
  const o = 6 + 16 * i;
  head[o] = head[o + 1] = n % 256;
  head.writeUInt16LE(1, o + 4);
  head.writeUInt16LE(32, o + 6);
  head.writeUInt32LE(icons[i].length, o + 8);
  head.writeUInt32LE(at, o + 12);
  at += icons[i].length;
});
writeFileSync(join(dir, "icon.ico"), Buffer.concat([head, ...icons]));
writeFileSync(join(dir, "splash.png"), await draw("splash.svg", 2560, 1440));
await browser.close();
