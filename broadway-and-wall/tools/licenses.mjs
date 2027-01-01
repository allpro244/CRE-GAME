// EVERY LICENSE THAT SHIPS WITH THE GAME, in one text the Credits show (src/ui/title/licenses.txt). Run it when a font, a
// package or a crate that ships is added or taken out:
//   node tools/licenses.mjs            (needs node_modules, cargo's registry with the crates fetched, and `godot` on the path)
// The page's packages and the fonts come from their own license files, the crates from the lock files of what is linked
// into the game, and Godot's parts from Godot itself (Engine.get_copyright_info).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const app = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), at = (p) => path.join(app, p);
const read = (p) => fs.readFileSync(p, "utf8").replace(/\r/g, "").trim();
const texts = new Map(), missing = [];
const add = (name, text) => texts.set(text, [...(texts.get(text) ?? []), name]);
const licenseIn = (dir) => {
  const all = fs.readdirSync(dir).filter((f) => /^(licen[sc]e|copying|unlicense)/i.test(f));
  const f = all.find((x) => /mit/i.test(x)) ?? all.find((x) => /^licen[sc]e(\.\w+)?$/i.test(x)) ?? all[0];
  return f && path.join(dir, f);
};

add("Inter (typeface)", read(at("prototypes/street-block/godot/inter.LICENSE.txt")));
add("Public Sans (typeface)", read(at("src/ui/system/public-sans-LICENSE.txt")));
add("Source Serif 4 (typeface)", read(at("src/ui/system/source-serif-LICENSE.txt")));
add("Lucide (icons)", read(at("src/ui/kit/lucide-LICENSE.txt")));
add("Phosphor (icons)", read(at("src/ui/kit/phosphor-LICENSE.txt")));
for (const p of ["react", "react-dom", "zustand", "three", "earcut"]) add(p, read(licenseIn(at(`node_modules/${p}`))));
add("godot_wry", read(at("tools/licenses/godot_wry.txt")));
// the music's license asks for the piece, its maker, the license and what was changed; the sounds ask for nothing and are named
const sounds = JSON.parse(read(at("prototypes/street-block/godot/sound/sources.json")));
add("Music", sounds.filter((x) => x.license === "CC BY 4.0").map((x) => `"${x.title}" ${x.by}`).join("\n")
  + "\nLicensed under Creative Commons: By Attribution 4.0 License\nhttps://creativecommons.org/licenses/by/4.0/\nChanged: the level, and the file's format.");
add("Sounds", sounds.filter((x) => x.license === "CC0 1.0").map((x) => `"${x.title}" by ${x.by}, ${x.page}`).join("\n")
  + "\nCC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/");

const MPL = "Mozilla Public License 2.0; its text is under Godot Engine below. Used unchanged. Source: https://github.com/godot-rust/gdext";
const crates = new Set();
for (const lock of ["engine-rs/Cargo.lock", "mason/gd/Cargo.lock"])
  for (const m of read(at(lock)).matchAll(/name = "([^"]+)"\nversion = "([^"]+)"\nsource = /g)) crates.add(`${m[1]}-${m[2]}`);
const reg = path.join(os.homedir(), ".cargo/registry/src"), homes = fs.readdirSync(reg).map((d) => path.join(reg, d));
for (const c of [...crates].sort()) {
  const dir = homes.map((h) => path.join(h, c)).find((d) => fs.existsSync(d)), f = dir && licenseIn(dir);
  // (no license file in the crate itself: the family it is published with says it)
  const kin = homes.map((h) => path.join(h, c.replace("-derive", ""))).find((d) => d.endsWith(c) === false && fs.existsSync(d));
  if (f) add(c, read(f)); else if (/^(godot|gdextension)-/.test(c) && /license = "MPL-2\.0"/.test(read(path.join(dir, "Cargo.toml")))) add(c, MPL); else if (kin && licenseIn(kin)) add(c, read(licenseIn(kin))); else missing.push(c);
}

// Godot and what it is made of, as it says itself
const script = path.join(os.tmpdir(), "bw_licenses.gd");
fs.writeFileSync(script, `extends SceneTree
func _init() -> void:
	var out := PackedStringArray([Engine.get_license_text().strip_edges(), "", "What Godot is made of:"])
	for c: Dictionary in Engine.get_copyright_info():
		for p: Dictionary in c.parts:
			out.append("%s: %s. %s" % [c.name, "; ".join(p.copyright), p.license])
	var info := Engine.get_license_info()
	for k: String in info:
		out.append("\\n%s\\n%s" % [k, String(info[k]).strip_edges()])
	print("BEGIN\\n" + "\\n".join(out) + "\\nEND")
	quit()
`);
const said = execFileSync("godot", ["--headless", "--path", os.tmpdir(), "--script", script], { encoding: "utf8", maxBuffer: 1 << 26 });
add("Godot Engine", said.slice(said.indexOf("BEGIN\n") + 6, said.lastIndexOf("\nEND")).trim());

const out = [...texts].map(([text, names]) => `${names.join(", ")}\n\n${text}`).join(`\n\n${"=".repeat(72)}\n\n`);
fs.writeFileSync(at("src/ui/title/licenses.txt"), out + "\n");
console.log(`licenses: ${[...texts.values()].flat().length} parts, ${texts.size} texts, ${(out.length / 1024).toFixed(0)} KB${missing.length ? `; NOT FOUND: ${missing.join(", ")}` : ""}`);
process.exit(missing.length ? 1 : 0);
