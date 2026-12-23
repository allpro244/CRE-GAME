// The slop check itself: clean today, and it catches each kind of thing it is for, in a panel and in the engine.
import fs from "node:fs";
import { spawnSync } from "node:child_process";
const run = () => spawnSync(process.execPath, ["tools/ui-slop.mjs"], { encoding: "utf8" });
const panel = "src/ui/zz-slop-probe.tsx", rust = "engine-rs/src/zz_slop_probe.rs";
const first = run();
if (first.status !== 0) { process.stderr.write(first.stderr); process.exit(1); }
const bad = [
  [panel, `export const a = <p>Rent is up — again</p>;`, "dash"],
  [panel, `export const a = <p>\u{1f3e2} Buildings</p>;`, "glyph"],
  [panel, `export const a = <p>A robust plan</p>;`, `phrase "robust"`],
  [panel, `export const a = "Target the ZQX before closing";`, "acronym ZQX"],
  [rust, `fn a() -> String { format!("{} sold — cheap", 1) }`, "dash"],
];
const good = [
  [panel, `// a comment — with a dash\nexport const a = <p>DSCR 1.18x, min 1.25x</p>;`],
  [rust, `// a comment — with a dash\nfn a() -> &'static str { "DSCR below minimum" }`],
];
let fails = 0;
const tryOne = (file, text, want) => {
  fs.writeFileSync(file, text + "\n");
  try {
    const r = run();
    const ok = want ? r.status === 1 && r.stderr.includes(want) : r.status === 0;
    if (!ok) { fails++; console.error(`ui-slop test: ${want ?? "clean text"} in ${file}: exit ${r.status}\n${r.stderr}`); }
  } finally { fs.rmSync(file, { force: true }); }
};
for (const b of bad) tryOne(...b);
for (const g of good) tryOne(...g);
if (fails) process.exit(1);
console.log(`${first.stdout.trim()}; catches ${bad.length} of ${bad.length}, passes ${good.length} clean`);
