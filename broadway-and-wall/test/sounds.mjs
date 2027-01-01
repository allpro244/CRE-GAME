// EVERY SOUND THE GAME ASKS FOR SHIPS, AND ITS MAKER IS NAMED. The page names the short ones (src/ui/Sounds.tsx), Godot the
// town's and the music (sound.gd); the files and where they come from are in godot/sound (tools/make-sounds.py). Only
// licenses that let the game be sold, and a CC BY piece has its line in the Credits.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), read = (p) => fs.readFileSync(path.join(app, p), "utf8");
const dir = "prototypes/street-block/godot/sound", bad = [];
const ships = new Set(fs.readdirSync(path.join(app, dir)).filter((f) => f.endsWith(".ogg")).map((f) => f.slice(0, -4)));
const quoted = (s) => [...s.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
const gd = read("prototypes/street-block/godot/sound.gd"), page = read("src/ui/Sounds.tsx");
const shorts = quoted(page.match(/export type Short = ([^;]+);/)[1]);
const beds = quoted(gd.match(/const BEDS := \[([^\]]+)\]/)[1]), music = [...gd.match(/const MUSIC := \{([\s\S]+?)\}/)[1].matchAll(/\[([^\]]+)\]/g)].flatMap((m) => quoted(m[1]));
if (shorts.length < 10 || beds.length < 5 || music.length < 8) bad.push("the lists of sounds could not be read");
const asked = new Set([...shorts, ...beds, ...music]);
for (const n of asked) if (!ships.has(n)) bad.push(`${n}: asked for, and there is no ${n}.ogg`);
for (const n of ships) if (!asked.has(n)) bad.push(`${n}.ogg ships, and nothing plays it`);
const ahead = quoted(gd.match(/const SHORT := \[([^\]]+)\]/)[1]);
if ([...ahead].sort().join() !== [...shorts].sort().join()) bad.push("sound.gd loads other short sounds ahead than the page sends");
for (const n of quoted(gd.match(/const BIG := \[([^\]]+)\]/)[1])) if (!shorts.includes(n)) bad.push(`sound.gd waits for "${n}", which the page never sends`);

const credits = read("src/ui/TitlePage.tsx"), full = read("src/ui/title/licenses.txt");
for (const s of JSON.parse(read(`${dir}/sources.json`))) {
  if (!["CC0 1.0", "CC BY 4.0"].includes(s.license)) bad.push(`${s.title}: ${s.license} is not a license this check knows lets us sell the game`);
  const maker = s.by.replace(/ \(.*/, "");
  if (!credits.includes(maker) || !full.includes(s.title)) bad.push(`${s.title} by ${s.by}: not in the Credits (TitlePage.tsx MADE_WITH, tools/licenses.mjs)`);
  if (s.license === "CC BY 4.0" && !credits.includes(s.title)) bad.push(`${s.title}: its license asks for its name in the Credits`);
}
if (bad.length) { console.error(`sounds: ${bad.length} wrong\n${bad.join("\n")}`); process.exit(1); }
console.log(`sounds: ok, ${ships.size} files, each asked for and each maker named`);
