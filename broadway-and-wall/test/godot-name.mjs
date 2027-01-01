// THE PLAYER'S SAVES STAY WHERE THEY ARE. Every save is in the web view's store under Godot's folder for this program,
// and Godot names that folder after the program. The program has a new name since December 2026; the folder keeps the
// first one. This makes the project file the export makes (its own two commands) and reads the folder from it.
// And every file the export copies by name is in the repository: a picture that git ignored was on the machine that drew it
// and nowhere else, and the Windows build stopped there.
//   node test/godot-name.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const kit = "prototypes/street-block", script = readFileSync(`${kit}/tools/export-shell-godot.sh`, "utf8");
const from = script.indexOf('NAME="'), to = script.indexOf('> "$P/project.godot"');
assert(from > 0 && to > from, "the export script no longer makes the project file the way this test reads it");
const out = mkdtempSync(join(tmpdir(), "bw-name-"));
try {
  execFileSync("bash", ["-euc", `${script.slice(from, to)}> "$P/project.godot"`], { env: { ...process.env, G: `${kit}/godot`, P: out } });
  const project = readFileSync(join(out, "project.godot"), "utf8"), preset = readFileSync(join(out, "export_presets.cfg"), "utf8");
  const value = (key) => project.match(new RegExp(`^${key.replace(/\./g, "\\.")}=(.*)$`, "m"))?.[1];
  assert.equal(value("config/use_custom_user_dir"), "true");
  assert.equal(value("config/custom_user_dir_name"), '"Godot/app_userdata/Broadway & Wall (Godot city, game panels)"', "a renamed folder hides every save");
  assert.equal(value("config/name"), '"Broadway & Wall"');
  assert.equal(value("config/icon"), '"res://brand/icon.png"');
  assert.equal(value("boot_splash/image"), '"res://brand/splash.png"');
  assert.match(preset, /^application\/modify_resources=true$/m);
  assert.match(preset, /^application\/product_name="Broadway & Wall"$/m);
  assert.match(preset, /^export_path="\.\.\/windows\/Broadway and Wall\.exe"$/m);
  const copied = [...script.matchAll(/"\$(G|HERE\/tools)\/([\w./-]+)"/g)].map((m) => `${kit}/${m[1] === "G" ? "godot" : "tools"}/${m[2]}`);
  assert(copied.length > 8, "the export script no longer names what it copies the way this test reads it");
  const kept = new Set(execFileSync("git", ["ls-files", kit], { encoding: "utf8" }).split("\n"));
  assert.deepEqual([...new Set(copied)].filter((f) => !kept.has(f)), [], "the export copies files that are not in the repository (is one ignored?)");
  // the files that start the program or stand beside it name it as it is called
  for (const f of [`${kit}/tools/Benchmark.cmd`, `${kit}/tools/bench.ps1`, `${kit}/godot/export/READ_ME_SHELL.txt`, "../.github/workflows/windows-build.yml"])
    assert.match(readFileSync(f, "utf8"), /Broadway and Wall\.exe/, f);
  console.log("godot-name: ok, the program has its name and the saves keep their folder");
} finally { rmSync(out, { recursive: true, force: true }); }
