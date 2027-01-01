// The spacing check itself: clean today, and it catches each kind of thing it is for.
import fs from "node:fs";
import { spawnSync } from "node:child_process";
const probe = "src/ui/zz-scale-probe";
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
  [".a { font-size: 13px; }", "13px"], [".a { font: 600 12px var(--font-ui); }", "600 12px"], [".a { font-weight: 650; }", "650"], [".a { font-family: Georgia, serif; }", "Georgia"],
  [".a { font: var(--fw-strong) var(--fs-small)/1.3 var(--font-ui); } .b { font: inherit; font-size: var(--fs-note); font-weight: var(--fw); }", null],
  [".a { font: var(--fw-strong) var(--fs-page)/1.1 var(--font-head); }", null],
  ['const a = { fontSize: 13 };', "fontSize: 13", ".tsx"], ['const a = <text fontWeight={on ? 700 : undefined} />;', "700", ".tsx"], ['const a = { fontSize: "var(--fs-small)", fontWeight: x.id === 3 ? "var(--fw)" : undefined };', null, ".tsx"],
  ['const a = { marginTop: 10 };', "marginTop: 10", ".tsx"], ['const a = { padding: "6px 8px" };', "6px", ".tsx"], ['const a = { borderRadius: 8 };', "borderRadius", ".tsx"],
  ['const a = { margin: "0 auto 8px", gap: 12, paddingLeft: 230, borderRadius: "var(--radius)" }; interface P { gap: number }', null, ".tsx"],
  [".a { padding: 7px; } /* scale-ok: a probe */", null], [".a { padding-left: 230px; }", null],
];
let fails = 0;
try {
  for (const [css, want, kind = ".css"] of cases) {
    for (const k of [".css", ".tsx"]) fs.rmSync(probe + k, { force: true });
    fs.writeFileSync(probe + kind, css);
    const r = run(), ok = want ? r.status === 1 && r.stderr.includes("zz-scale-probe") && r.stderr.includes(want) : r.status === 0;
    if (!ok) { fails++; console.log(`FAIL  ${css}\n${r.stderr}`); }
  }
} finally { for (const k of [".css", ".tsx"]) fs.rmSync(probe + k, { force: true }); }
console.log(fails ? `css-scale test: ${fails} FAILED` : "css-scale test: ok");
process.exit(fails ? 1 : 0);
