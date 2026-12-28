// BUILD THE RUST ENGINE INTO THE GAME (RUST_PORT_PLAN.md, phase 0).
//
//   pnpm engine:rs            build engine-rs/ to WebAssembly and write src/engine-rs/pkg/
//   pnpm engine:rs --check    no build: fail if src/engine-rs/pkg/ is older than engine-rs/'s sources
//   pnpm engine:rs --verify   build, and fail if the bytes differ from the committed ones
//
// The built WebAssembly and its glue are COMMITTED (src/engine-rs/pkg/), like
// the generated wrappers: the game, the harness bundle (test/.engine.mjs) and the
// one-file HTML import them as plain modules, so nothing but this script needs
// a Rust toolchain. The WebAssembly goes in as base64 text (wasm.ts) so the one
// file inlines it the way it inlines the sim worker. STAMP is a hash of the
// crate's sources and the toolchain: --check compares it (CI smoke, no Rust),
// --verify rebuilds and compares the bytes (CI rust job).
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const CRATE = join(APP, "engine-rs");
const PKG = join(APP, "src", "engine-rs", "pkg");
const NAME = "engine_rs";
const WASM_BINDGEN = "0.2.100";
const argv = process.argv.slice(2);

/**
 * Every source file of the build the game ships, in a fixed order. A module
 * lib.rs declares under the typed-state feature (src/month, src/state,
 * src/actions, ...) is never compiled into the pkg, and neither are the
 * binaries (src/bin), so they are left out: a port of a month step or an
 * action does not touch the stamp, and parallel ports stop conflicting on it
 * (2026-12-15). The examples (timing tools) are left out for the same reason. Read off lib.rs, so a new gated module is left out too.
 */
const GATED = new Set(["src/bin", "tests", "examples"]);   // never in the shipped build (tests/: cargo test alone)
for (const m of readFileSync(join(CRATE, "src", "lib.rs"), "utf8").matchAll(/#\[cfg\(feature = "typed-state"\)\]\s*pub mod (\w+);/g)) { GATED.add(`src/${m[1]}`); GATED.add(`src/${m[1]}.rs`); }   // (a module is a folder or one file: attention.rs)
function sources(dir = CRATE) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (e.name === "target" || e.name.startsWith(".")) continue;
    const p = join(dir, e.name);
    if (GATED.has(relative(CRATE, p).replaceAll("\\", "/"))) continue;
    if (e.isDirectory()) out.push(...sources(p));
    else if (/\.(rs|toml|lock)$/.test(e.name)) out.push(p);
  }
  return out;
}
function stampOf() {
  const h = createHash("sha256");
  h.update(`wasm-bindgen ${WASM_BINDGEN}\n`);
  for (const f of sources()) h.update(relative(CRATE, f).replaceAll("\\", "/") + "\n").update(readFileSync(f));
  return h.digest("hex").slice(0, 16);
}
const committedStamp = () => existsSync(join(PKG, "STAMP")) ? readFileSync(join(PKG, "STAMP"), "utf8").trim() : "";

if (argv.includes("--check")) {
  const want = stampOf(), have = committedStamp();
  if (want !== have) {
    console.error(`engine-rs: src/engine-rs/pkg/ was built from other sources (stamp ${have || "none"}, sources ${want}): run pnpm engine:rs and commit it`);
    process.exit(1);
  }
  console.log(`engine-rs: pkg matches the crate (${want})`);
  process.exit(0);
}

// the build: paths remapped so the bytes do not depend on where the checkout is
// --typed-state <dir>: a build with the game state's types (cargo feature
// typed-state), for the state checks only (test/rs-state.mjs --typed): written
// to <dir> for Node, never committed; the build the game ships leaves it out.
const TYPED = argv.indexOf("--typed-state");
// --typed-web [dir]: the same typed build for the page (phase 4's switch-on, `?engine=rs`): wasm-bindgen's web glue
// and the WebAssembly, fetched by the sim worker at run time (src/engine-rs/typed.ts), never inlined and never
// committed. Default dir public/engine-rs-typed (git-ignored; vite.config.ts keeps public/ out of the build).
const TYPED_WEB = argv.indexOf("--typed-web");
const env = {
  ...process.env,
  RUSTFLAGS: [process.env.RUSTFLAGS ?? "", `--remap-path-prefix=${CRATE}=engine-rs`,
    `--remap-path-prefix=${process.env.CARGO_HOME ?? join(process.env.HOME ?? "", ".cargo")}=cargo`].join(" ").trim(),
};
if (TYPED >= 0 || TYPED_WEB >= 0) {
  const web = TYPED_WEB >= 0;
  const given = argv[(web ? TYPED_WEB : TYPED) + 1];
  const out = given && !given.startsWith("--") ? given : web ? join(APP, "public", "engine-rs-typed") : "";
  if (!out) throw new Error("engine-rs: --typed-state <dir>");
  const qa = argv.includes("--qa");
  const target = "wasm32-unknown-unknown";
  const build = ["build","--profile","typed","--locked","--lib","--features","typed-state","--target",target];
  const targetRoot=qa?join(CRATE,"target","observer"):join(CRATE,"target");
  const dir = join(targetRoot,target,"typed");
  let raw = join(dir, NAME + ".wasm");
  if (!qa) execFileSync("cargo", build, {cwd:CRATE,stdio:"inherit",env});
  else {
    // Use Cargo's exact artifacts, including the host-side proc macros. Do not
    // guess hashes from a target directory containing several Rust versions.
    // one fixed copy, updated in place: a second QA build with the engine unchanged only links test/qa.rs again
    const root=join(targetRoot,"source");
    mkdirSync(root,{recursive:true});
    const {prepareQA}=await import("./qa-observer.mjs");
    const cwd=prepareQA(APP,root);
    const output = execFileSync("cargo", [...build,"--target-dir",targetRoot,"--message-format=json-render-diagnostics"],
      {cwd,env,encoding:"utf8",maxBuffer:16*1024*1024});
    const libs = new Map();
    for (const line of output.trim().split("\n")) {
      const row = JSON.parse(line);
      for (const f of row.filenames ?? []) if (f.endsWith(".rlib") && f.startsWith(dir))
        libs.set(row.target.name, f);
    }
    raw = join(dir,"qa.wasm");
    const extern = ["engine_rs","wasm_bindgen","serde_json"].flatMap(name=>{
      if (!libs.has(name)) throw Error("missing Cargo artifact " + name);
      return ["--extern",name+"="+libs.get(name)];
    });
    execFileSync("rustc",["--target",target,"--edition","2021","--crate-type","cdylib",
      "-C","panic=abort","-C","opt-level=2","-L","dependency="+join(targetRoot,"typed/deps"),"-L","dependency="+join(dir,"deps"),
      ...extern,"../test/qa.rs","-o",raw],{cwd:CRATE,stdio:"inherit",env:{...env,
      CARGO_MANIFEST_DIR:CRATE,CARGO_PKG_NAME:"qa",CARGO_PKG_VERSION:"0.1.0"}});
  }
  mkdirSync(out, { recursive: true });
  execFileSync("wasm-bindgen", ["--target", web ? "web" : "nodejs", "--out-dir", out, "--out-name", NAME, raw], { stdio: "inherit" });
  if (!web) writeFileSync(join(out, "package.json"), JSON.stringify({ type: "commonjs" }) + "\n");
  const size = statSync(join(out, `${NAME}_bg.wasm`)).size;
  console.log(`engine-rs: the build with the typed state${web ? " for the page" : ""} (${size} bytes) -> ${out}`);
  process.exit(0);
}
execFileSync("cargo", ["build", "--release", "--locked", "--lib", "--target", "wasm32-unknown-unknown"], { cwd: CRATE, stdio: "inherit", env });
const raw = join(CRATE, "target", "wasm32-unknown-unknown", "release", `${NAME}.wasm`);
const tmp = mkdtempSync(join(tmpdir(), "engine-rs-"));
try {
  // without the "producers" note: it names the wasm-bindgen binary (a downloaded one adds its git hash, a cargo-installed
  // one does not), so the same code gave different bytes on different machines and --verify failed
  execFileSync("wasm-bindgen", ["--target", "web", "--remove-producers-section", "--out-dir", tmp, raw], { stdio: "inherit" });
  const bytes = readFileSync(join(tmp, `${NAME}_bg.wasm`));
  // the glue, with its default fetch of the .wasm beside it removed: the bridge
  // always hands it the bytes (src/engine-rs/index.ts), and a bundler that saw
  // `new URL("….wasm", import.meta.url)` would go looking for a file
  let glue = readFileSync(join(tmp, `${NAME}.js`), "utf8");
  const before = glue;
  glue = glue.replace(/module_or_path = new URL\([^)]*\);/, "throw new Error('engine-rs: pass the module bytes (src/engine-rs/index.ts)');");
  if (glue === before) throw new Error("engine-rs: wasm-bindgen's glue changed shape; update the fetch strip in tools/engine-rs.mjs");
  const files = {
    [`${NAME}.js`]: "/* eslint-disable */\n// @ts-nocheck\n// GENERATED by tools/engine-rs.mjs (wasm-bindgen) from engine-rs/. Do not edit.\n" + glue,
    [`${NAME}.d.ts`]: "// GENERATED by tools/engine-rs.mjs (wasm-bindgen) from engine-rs/. Do not edit.\n" + readFileSync(join(tmp, `${NAME}.d.ts`), "utf8"),
    "wasm.ts": `// GENERATED by tools/engine-rs.mjs from engine-rs/. Do not edit.\n// The engine's WebAssembly, ${bytes.length} bytes, as base64 so every bundle inlines it.\nexport const WASM_B64 =\n  "${bytes.toString("base64")}";\n`,
    STAMP: stampOf() + "\n",
  };
  if (argv.includes("--verify")) {
    const diff = Object.entries(files).filter(([f, t]) => !existsSync(join(PKG, f)) || readFileSync(join(PKG, f), "utf8") !== t).map(([f]) => f);
    if (diff.length) { console.error(`engine-rs: the committed build differs from a fresh one in ${diff.join(", ")}: run pnpm engine:rs and commit it`); process.exit(1); }
    console.log(`engine-rs: the committed build is this build (${bytes.length} bytes of WebAssembly, stamp ${files.STAMP.trim()})`);
  } else {
    mkdirSync(PKG, { recursive: true });
    for (const [f, t] of Object.entries(files)) {
      const p = join(PKG, f);
      if (!existsSync(p) || readFileSync(p, "utf8") !== t) writeFileSync(p, t);
    }
    console.log(`engine-rs: ${bytes.length} bytes of WebAssembly -> ${relative(APP, PKG)} (stamp ${files.STAMP.trim()})`);
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }
void statSync;
