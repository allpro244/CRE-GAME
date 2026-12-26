// TWO THREADS OF A TOWN GOING UP SHARE NOTHING ONE OF THEM WRITES (prototypes/street-block/tools/check-lanes.py), and the
// check still sees what it is for: each fault below is put into a copy of the scripts, and the check must name it.
//   node test/lanes-share.mjs      (~5 s, needs python3)
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const from = join(dirname(fileURLToPath(import.meta.url)), "../prototypes/street-block");
const at = mkdtempSync(join(tmpdir(), "lanes-"));
mkdirSync(join(at, "tools")); mkdirSync(join(at, "godot"));
cpSync(join(from, "tools/check-lanes.py"), join(at, "tools/check-lanes.py"));
const FILES = [...readFileSync(join(from, "tools/check-lanes.py"), "utf8").match(/^FILES=\[(.*)\]/m)[1].matchAll(/'(\w+)'/g)].map((m) => m[1]);
let bad = 0;
/** The check over the scripts with `file`'s one `was` made `now`: it must pass (`names` null) or name what is at fault. */
function run(what, names, file, was, now) {
  for (const f of FILES) {
    let text = readFileSync(join(from, "godot", f + ".gd"), "utf8");
    if (f === file) { if (text.split(was).length !== 2) throw Error(`${file}.gd: not there once: ${was}`); text = text.replace(was, () => now); }
    writeFileSync(join(at, "godot", f + ".gd"), text);
  }
  const r = spawnSync("python3", [join(at, "tools/check-lanes.py")], { encoding: "utf8" });
  const ok = names === null ? r.status === 0 : r.status === 1 && r.stdout.includes("NOT LOOKED AT YET") && r.stdout.includes(names);
  console.log(`  ${ok ? "OK  " : "FAIL"}  ${what}${ok ? "" : `\n${r.stdout}${r.stderr}`}`);
  if (!ok) bad++;
}
run("the town as it is", null);
const WAIT = "\twhile not _threads.is_empty(): await get_tree().process_frame\n";
run("the crash #2061 mended: a deferred call goes through the balconies while a thread adds to them", "world.dyn_props", "world", WAIT, "");
run("the same, deferred by its own name", "world.dyn_props", "world", 'call_deferred("_dyn_props_refresh")', "_dyn_early.call_deferred()\n\nfunc _dyn_early() -> void:\n\tdyn_props.clear()");
run("the yards flushed while they are listed", "streets.yards", "streets", "\t_flush_queued = true       # one flush of them all below, none between the slices\n", "");
process.exit(bad ? 1 : 0);
