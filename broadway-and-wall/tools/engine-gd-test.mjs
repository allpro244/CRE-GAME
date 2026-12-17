#!/usr/bin/env node
// THE ENGINE IN GODOT, HEADLESS (RUST_PORT_PLAN.md phase 6, PRs 1-2): builds engine-gd (engine-rs as a GDExtension),
// makes a throwaway Godot project around it with shell.gd's engine_link.gd, and has headless Godot send the interface
// switch's calls as the page sends them ({t:"eng"}) and run a stretch of
// the month on the engine thread, on a real state (the test town, seed 550991, a few months in). Every answer must be
// byte for byte what the WebAssembly build answers to the same calls: native Rust is the same engine.
//
//   BW_GODOT=<godot 4.8 binary> node tools/engine-gd-test.mjs --typed <typed wasm dir> [--months 2] [--no-build]
//   BW_GODOT=<Godot_v4.8-stable_win64_console.exe> ...   the Windows build of the extension (cross-built from Linux,
//     x86_64-pc-windows-gnu) in Windows Godot under Wine: the nearest check of the owner's platform without Windows
// (Godot: https://github.com/godotengine/godot/releases/download/4.8-stable/Godot_v4.8-stable_linux.x86_64.zip)
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const GODOT = process.env.BW_GODOT, TYPED = arg("--typed");
if (!GODOT || !existsSync(GODOT) || !TYPED) { console.error("engine-gd-test: BW_GODOT=<godot 4.8> and --typed <dir> (node tools/engine-rs.mjs --typed-state <dir>)"); process.exit(2); }
const fail = (m) => { console.error(`FAIL  ${m}`); process.exit(1); };

// 1. the extension (Windows: cross-built with mingw; Godot runs under Wine)
const WIN = GODOT.endsWith(".exe");
if (!process.argv.includes("--no-build")) {
  const b = spawnSync("cargo", ["build", "--release", "--manifest-path", join(APP, "engine-gd", "Cargo.toml"), ...(WIN ? ["--target", "x86_64-pc-windows-gnu"] : [])],
    { stdio: "inherit", env: { ...process.env, ...(WIN ? { CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER: "x86_64-w64-mingw32-gcc" } : {}) } });
  if (b.status) fail("cargo build of engine-gd");
}
const LIB = WIN ? "engine_gd.dll" : "libengine_gd.so";
const SO = WIN ? join(APP, "engine-gd", "target", "x86_64-pc-windows-gnu", "release", LIB) : join(APP, "engine-gd", "target", "release", LIB);
if (!existsSync(SO)) fail(`no ${SO}`);

// 2. a real state: the test town, a few months in
const E = await import(join(APP, "test", ".engine.mjs"));
const { loadCity, appWhere } = await import(join(APP, "test", "city.mjs"));
const { replacer } = await import(join(APP, "test", "rs-action", "common.mjs"));
const city = loadCity(0, E.normalizeParcels);
let g = E.firstListings(E.newGame(550991, city.parcels, 40_000_000, undefined, appWhere(city)), city.parcels, city.bbls);
for (let m = 0; m < Number(arg("--months", 2)); m++) g = E.advanceMonth(g, city.parcels, city.bbls, city.adjacency);
const state = JSON.stringify(g, replacer), parcels = JSON.stringify(city.parcels), adj = JSON.stringify(city.adjacency ?? null);
const bbls = [...Object.keys(g.holdings), ...g.listings.map((l) => l.bbl)].slice(0, 6);
const rs = createRequire(import.meta.url)(join(TYPED, "engine_rs.js"));
const table = JSON.parse(rs.month_table());
const from = table.findIndex((e) => e[0] === "monthSetup") + 1;
// the calls, in order: [call, a, b, n, read]
const CALLS = [
  ["parcels_load", "@parcels", "", 0, false], ["adjacency_load", "@adj", "", 0, false], ["state_hold", "@state", "", 0, false],
  ...bbls.flatMap((b) => [["iface_call", "useSf", JSON.stringify([b, "office"]), 0, true], ["iface_call", "scoreParts", JSON.stringify([b]), 0, true], ["iface_call", "inPlace", JSON.stringify([b, 1e6]), 0, true]]),
  ["iface_call", "locRate", "[]", 0, true],
  ["month_run_held", "{}", "", from, false],
  ["state_held", "", "", 0, false],
  // lane 1, the second engine thread (the month ahead, CPU_USE_REPORT.md fix 2): its own town and state, the same month
  ["parcels_load", "@parcels", "", 0, false, 1], ["adjacency_load", "@adj", "", 0, false, 1], ["state_hold", "@state", "", 0, false, 1],
  ["month_run_held", "{}", "", from, false, 1],
  ["state_held", "", "", 0, false, 1],
];

// 3. the project and its script: submit every call in order, collect the answers, write them out
const DIR = mkdtempSync(join(tmpdir(), "engine-gd-"));
copyFileSync(SO, join(DIR, LIB));
for (const [k, v] of [["state", state], ["parcels", parcels], ["adj", adj]]) writeFileSync(join(DIR, `${k}.json`), v);
writeFileSync(join(DIR, "calls.json"), JSON.stringify(CALLS));
writeFileSync(join(DIR, "project.godot"), 'config_version=5\n\n[application]\nconfig/name="engine-gd-test"\n');
writeFileSync(join(DIR, "engine.gdextension"), `[configuration]\nentry_symbol = "gdext_rust_init"\ncompatibility_minimum = 4.1\nreloadable = false\n\n[libraries]\nlinux.debug.x86_64 = "res://libengine_gd.so"\nlinux.release.x86_64 = "res://libengine_gd.so"\nwindows.debug.x86_64 = "res://engine_gd.dll"\nwindows.release.x86_64 = "res://engine_gd.dll"\n`);
// a fresh project lists its extensions here (written on import; the test writes it, no import pass)
mkdirSync(join(DIR, ".godot"), { recursive: true });
writeFileSync(join(DIR, ".godot", "extension_list.cfg"), "res://engine.gdextension\n");
copyFileSync(join(APP, "prototypes", "street-block", "godot", "engine_link.gd"), join(DIR, "engine_link.gd"));
writeFileSync(join(DIR, "test.gd"), `extends SceneTree
# engine-gd-test: every call of calls.json as the page sends it ({t:"eng"}) through shell.gd's engine_link.gd and
# BwEngine's engine thread; the {t:"eng-r"} answers to answers.json. And the link off: no engine, the page told so.
var link
var sent := []
var n := 0
var t0 := 0
func _initialize():
	var off = load("res://engine_link.gd").new(func(m): sent.append(m), false)
	off.handle({"t": "eng", "id": 0, "call": "version"})
	if off.ready_message()["on"] != false or sent.size() != 1 or sent[0].get("err", "") != "no native engine":
		print("ENGINE-GD: the link off did not say so: %s" % [sent])
		quit(1)
		return
	sent.clear()
	# the app's path (CPU_USE_REPORT.md fix 4): each message as the page writes it, unparsed, to the engine thread,
	# and its answer as the whole message the engine thread wrote
	link = load("res://engine_link.gd").new(func(m): sent.append(m), true, func(s): sent.append(JSON.parse_string(s)))
	if link.ready_message()["on"] != true:
		print("ENGINE-GD: the link on found no BwEngine")
		quit(1)
		return
	var calls = JSON.parse_string(FileAccess.get_file_as_string("res://calls.json"))
	n = calls.size()
	t0 = Time.get_ticks_msec()
	for i in calls.size():
		var c = calls[i]
		var a = c[1]
		if a.begins_with("@"):
			a = FileAccess.get_file_as_string("res://%s.json" % a.substr(1))
		var msg := '{"t":"eng","id":%d,"lane":%d,"call":%s,"a":%s,"b":%s,"n":%d,"read":%s}' % [i + 1, c[5] if c.size() > 5 else 0, JSON.stringify(c[0]), JSON.stringify(a), JSON.stringify(c[2]), int(c[3]), "true" if c[4] else "false"]
		if not link.handle_raw(msg):
			print("ENGINE-GD: the link did not take the page's message unparsed")
			quit(1)
			return
func _process(_d):
	link.poll()
	if sent.size() == n:
		var out := []
		out.resize(n)
		for m in sent:
			out[int(m["id"]) - 1] = Marshalls.utf8_to_base64(str(m.get("out", "error: " + str(m.get("err", "")))))
		var f = FileAccess.open("res://answers.json", FileAccess.WRITE)
		f.store_string(JSON.stringify(out))
		f.close()
		print("ENGINE-GD: %d answers through engine_link.gd in %d ms; the link off says so" % [n, Time.get_ticks_msec() - t0])
		quit(0)
	return false
`);
const t = Date.now();
// under Wine the project's path is a Windows one (Wine maps / to Z:)
const r = WIN
  ? spawnSync("wine", [GODOT, "--headless", "--path", "Z:" + DIR.replaceAll("/", "\\"), "--script", "res://test.gd"], { encoding: "utf8", timeout: 900_000, env: { ...process.env, WINEDEBUG: "-all" } })
  : spawnSync(GODOT, ["--headless", "--path", DIR, "--script", "res://test.gd"], { encoding: "utf8", timeout: 600_000 });
const said = (r.stdout + r.stderr).split("\n").filter((l) => /ENGINE-GD|ERROR|error/.test(l)).slice(0, 8).join("\n      ");
if (r.status !== 0 || !existsSync(join(DIR, "answers.json"))) fail(`Godot exited ${r.status}: ${said}`);
// each answer base64 (an answer holds \u0001 separators, which Godot's JSON writes raw)
const got = JSON.parse(readFileSync(join(DIR, "answers.json"), "utf8")).map((x) => Buffer.from(x, "base64").toString("utf8"));

// 4. the same calls through the WebAssembly build
const want = CALLS.map(([c, a, b, n, read]) => {
  const A = a === "@parcels" ? parcels : a === "@adj" ? adj : a === "@state" ? state : a;
  switch (c) {
    case "parcels_load": return rs.parcels_load(A);
    case "adjacency_load": return rs.adjacency_load(A);
    case "state_hold": return rs.state_hold(A);
    case "iface_call": return rs.iface_call(A, b, read);
    case "month_run_held": return rs.month_run_held(A, n);
    case "state_held": return rs.state_held();
  }
  return null;
});
let bad = 0;
CALLS.forEach(([c, a], i) => {
  if (String(got[i]) !== String(want[i])) { bad++; console.error(`FAIL  ${c} ${a.startsWith("@") ? a : a.slice(0, 30)}: native ${String(got[i]).slice(0, 100)} where WebAssembly ${String(want[i]).slice(0, 100)}`); }
});
const ok = got.filter((x) => !String(x).startsWith("error")).length;
console.log(`      ${said}`);
console.log(`${bad ? "FAIL" : "ok  "}  engine-gd in headless Godot${WIN ? " for Windows, under Wine" : ""}: ${CALLS.length} calls on the engine thread (${ok} answered, ${(state.length / 1e6).toFixed(1)} MB state, a month stretch from ${table[from][0]}), ${bad} differ from WebAssembly; Godot ran ${((Date.now() - t) / 1000).toFixed(1)} s`);
process.exit(bad ? 1 : 0);
