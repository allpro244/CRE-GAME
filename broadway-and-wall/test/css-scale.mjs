// The spacing check itself: clean today, and it catches each kind of thing it is for.
import fs from "node:fs";
import { spawnSync } from "node:child_process";
const probe = "src/ui/zz-scale-probe.css";
const run = () => spawnSync(process.execPath, ["tools/css-scale.mjs"], { encoding: "utf8" });
const first = run();
if (first.status !== 0) { process.stderr.write(first.stderr); process.exit(1); }
const cases = [
  [".a { padding: 7px 12px; }", "7px"], [".a { margin: 0 -10px; }", "10px"], [".a { gap: 6px; }", "6px"], [".a { border-radius: 8px; }", "corner"],
  [".a { border: 3px solid red; }", "line 3px"], [".a { color: var(--no-such-name); }", "never set"],
  [".a { color: var(--no-such-name, red); } .b { color: var(--no-such-name); }", "never set"], [".a { color: var(--no-such-name); } /* --no-such-name: red */", "never set"],
  [".a { padding: 4px 8px; margin: 0 -16px; border-radius: 50%; border: 1px solid var(--border); } /* padding: 7px */", null],
  [".a { width: 12px; margin-left: -6px; }", null], [".a { width: 20px; margin-left: -6px; }", "6px"],
  [".a { line-height: 20px; margin: 0 -10px; }", "10px"], [".a { height: 12px; margin-left: -6px; }", "6px"], [".a { width: 18px; height: 18px; margin: -9px 0 0 -9px; }", null],
  [".a { padding: 7px; } /* scale-ok: a probe */", null], [".a { padding-left: 230px; }", null],
];
let fails = 0;
try {
  for (const [css, want] of cases) {
    fs.writeFileSync(probe, css);
    const r = run(), ok = want ? r.status === 1 && r.stderr.includes("zz-scale-probe") && r.stderr.includes(want) : r.status === 0;
    if (!ok) { fails++; console.log(`FAIL  ${css}\n${r.stderr}`); }
  }
} finally { fs.rmSync(probe, { force: true }); }
console.log(fails ? `css-scale test: ${fails} FAILED` : "css-scale test: ok");
process.exit(fails ? 1 : 0);
